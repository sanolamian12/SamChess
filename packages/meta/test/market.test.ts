/**
 * 시장 아이템 — 보유·하루 매물·지참·소모 (2026-09-23, GDD §6.5).
 *
 * 여기서 고정하는 것.
 *  - **하루 매물 = 시장 Lv − 해금 Lv + 1** — 다 나가면 오늘은 못 사고 **날이 바뀌면 찬다**
 *  - **보유 총량 = (시장 Lv − 1) × 20** — Lv1 시장은 아이템을 아예 안 판다
 *  - **병기와 같은 칸** — 아이템을 들면 병기 대신 아이템이 실리고, **지급은 안 지운다**
 *  - **소모는 판이 열릴 때** — 끝난 뒤에 빼면 같은 것을 여러 판에 쓴다
 *  - **성립하지 않은 판과 안 쓴 액티브만 돌아온다** — 패시브는 참전만으로 소모된다
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { marketItemById } from '@samchess/data';
import type { OfficerId } from '@samchess/rules';
import {
  GRAIN_BUY_MIN_ROOM, GRAIN_PACK, applyBattleResult, applyBuyGrain, applyBuyMarketBasket, applyBuyMarketItem, canBuyGrain,
  canBuyMarketBasket, marketBasketGold,
  applyAckForge, applyStartForgeResearch, collectForgeResearch, shelfOf,
  canBuyMarketItem, canCarryItem, carryItem, consumeCarried, createProfile,
  injuriesAfterShield, grainCap, grainPackCost, heldFor, isInjured, marketCapacity,
  marketHeldCount, marketOwnedCount, marketUnits, migrateProfile,
  fitCarry, refundItems, settleCarried, syncGrain, toRosterEntries, uncarryItem,
} from '../src/index.ts';
import type { PlayerProfile } from '../src/index.ts';

const DAY = 24 * 60 * 60 * 1000;
const T0 = Date.UTC(2026, 8, 23, 3, 0, 0);   // KST 정오 언저리 — 날 경계에서 멀다

/** 시장 Lv5 · 금화 넉넉 */
function shop(over: Partial<PlayerProfile> = {}): PlayerProfile {
  const p = createProfile('장터성', 5);
  return { ...p, gold: 1000, buildings: { ...p.buildings, market: 5, forge: 5 }, ...over };
}
const someone = (p: PlayerProfile): OfficerId => Object.keys(p.roster)[0] as OfficerId;

// 탕약 Lv2(하루 4개 @Lv5) · 영기 Lv5(하루 1개) · 적토마 Lv5 패시브
const TANG = 'tang-yak', YEONG = 'yeong-gi', TO = 'jeok-to-ma', NANG = 'cheong-nang-seo';

describe('사기 — 금화 · 보유 총량 둘 (하루 매물은 2026-11-27에 걷었다)', () => {
  it('보관함은 장터 Lv × 12이고 Lv1부터 판다 — 장터가 없으면 안 판다 (2026-11-28)', () => {
    assert.equal(marketCapacity(shop()), 60);
    const lv1 = shop({ buildings: { ...shop().buildings, market: 1 } });
    assert.equal(marketCapacity(lv1), 12);
    assert.equal(canBuyMarketItem(lv1, TANG, T0).ok, true);

    const none = shop({ buildings: { ...shop().buildings, market: 0 } });
    const no = canBuyMarketItem(none, TANG, T0);
    assert.equal(no.ok === false && no.code, 'market.notBuilt');
  });

  it('병기는 대장간이 연구하고 축하를 본 뒤에만 판다 — 장터 레벨과 무관하다 (2026-11-28)', () => {
    const W = 'dae-gam-do';
    const p0 = shop({ buildings: { ...shop().buildings, market: 1, forge: 1 } });
    const no = canBuyMarketItem(p0, W, T0);
    assert.equal(no.ok === false && no.code, 'market.unresearched');
    const done = collectForgeResearch(applyStartForgeResearch(p0, [W], T0), T0 + 3_600_000);
    assert.equal(canBuyMarketItem(done, W, T0).ok, false, '축하를 보기 전에는 진열되지 않는다');
    assert.ok(!shelfOf(done, T0).some((e) => e.id === W));
    const seen = applyAckForge(done);
    assert.equal(canBuyMarketItem(seen, W, T0).ok, true);
    assert.ok(shelfOf(seen, T0).some((e) => e.id === W));
  });

  it('아직 안 열린 품목은 거부한다', () => {
    const lv2 = shop({ buildings: { ...shop().buildings, market: 2 } });
    const no = canBuyMarketItem(lv2, YEONG, T0);
    assert.equal(no.ok === false && no.code, 'market.locked');
  });

  it('금화가 모자라면 거부한다', () => {
    const broke = shop({ gold: 0 });   // 탕약이 1냥이다 (2026-11-28)
    const no = canBuyMarketItem(broke, TANG, T0);
    assert.equal(no.ok === false && no.code, 'market.notEnoughGold');
  });

  it('둘 곳이 없으면 거부한다', () => {
    const full = shop({ marketOwned: { [TANG]: marketCapacity(shop()) } });
    assert.equal(marketOwnedCount(full), 60);
    const no = canBuyMarketItem(full, TANG, T0);
    assert.equal(no.ok === false && no.code, 'market.full');
  });

  it('사면 금화가 나가고 보유가 는다', () => {
    const p = applyBuyMarketItem(shop(), TANG, T0);
    assert.equal(p.gold, 1000 - marketItemById.get(TANG)!.gold);
    assert.equal(marketHeldCount(p, TANG), 1);
  });

  it('★ 하루에 몇 개든 산다 — 재고가 없다, 막는 것은 보관함 상한뿐 (2026-11-27 기획자)', () => {
    // 영기는 옛 규칙으로 Lv5 시장에서 하루 1개였다
    let p = shop();
    for (let i = 0; i < 5; i++) {
      assert.ok(canBuyMarketItem(p, YEONG, T0).ok, `${i + 1}번째`);
      p = applyBuyMarketItem(p, YEONG, T0);
    }
    assert.equal(marketHeldCount(p, YEONG), 5);
    const full = shop({ marketOwned: { [YEONG]: marketCapacity(shop()) - 1 } });
    assert.ok(canBuyMarketItem(full, YEONG, T0).ok, '한 칸 남으면 산다');
    const no = canBuyMarketItem(applyBuyMarketItem(full, YEONG, T0), YEONG, T0);
    assert.equal(no.ok === false && no.code, 'market.full');
  });
});

describe('장바구니 — 전부 사거나 아무것도 안 산다 (2026-09-24, pptx 83쪽)', () => {
  it('합계 금화는 규칙이 낸다', () => {
    const g = marketItemById.get(TANG)!.gold * 2 + marketItemById.get(NANG)!.gold;
    assert.equal(marketBasketGold({ [TANG]: 2, [NANG]: 1, [YEONG]: 0 }), g);
  });

  it('산 만큼 보유가 늘고 금화가 나간다', () => {
    const basket = { [TANG]: 2, [NANG]: 1 };
    assert.ok(canBuyMarketBasket(shop(), basket, T0).ok);
    const p = applyBuyMarketBasket(shop(), basket, T0);
    assert.equal(marketHeldCount(p, TANG), 2);
    assert.equal(marketHeldCount(p, NANG), 1);
    assert.equal(p.gold, 1000 - marketBasketGold(basket));
  });

  it('하나하나는 되는데 **합치면** 금화가 모자라면 거부한다 ★', () => {
    const one = marketItemById.get(TANG)!.gold;
    const p = shop({ gold: one * 2 });
    assert.ok(canBuyMarketItem(p, TANG, T0).ok, '한 개는 된다');
    const no = canBuyMarketBasket(p, { [TANG]: 3 }, T0);
    assert.equal(no.ok === false && no.code, 'market.notEnoughGold');
  });

  it('보관함 자리를 넘기면 거부한다 — 합쳐서 센다', () => {
    const p = shop({ marketOwned: { [TANG]: marketCapacity(shop()) - 1 } });
    assert.ok(canBuyMarketBasket(p, { [YEONG]: 1 }, T0).ok);
    const no = canBuyMarketBasket(p, { [YEONG]: 2 }, T0);
    assert.equal(no.ok === false && no.code, 'market.full');
  });

  it('빈 장바구니와 이상한 개수는 거부한다', () => {
    const empty = canBuyMarketBasket(shop(), { [TANG]: 0 }, T0);
    assert.equal(empty.ok === false && empty.code, 'market.emptyBasket');
    const bad = canBuyMarketBasket(shop(), { [TANG]: 1.5 }, T0);
    assert.equal(bad.ok === false && bad.code, 'market.badCount');
  });
});

describe('들려 보내기 — 병기와 같은 칸', () => {
  it('가진 만큼만 들려 보낸다', () => {
    const p = shop({ marketOwned: { [TANG]: 1 } });
    const [a, b] = Object.keys(p.roster) as OfficerId[];
    const one = carryItem(p, a!, TANG);
    assert.equal(canCarryItem(one, a!, TANG).ok, true, '같은 장수를 다시 골라도 된다');
    const no = canCarryItem(one, b!, TANG);
    assert.equal(no.ok === false && no.code, 'market.noneLeft');
  });

  it('병기도 아이템처럼 들려 보낸다 — 한 장수에 하나, 내려놓으면 아무것도 안 든다 (2026-11-28)', () => {
    const p0 = shop({ marketOwned: { 'dae-gam-do': 1, [TO]: 1 } });
    const who = someone(p0);
    assert.equal(heldFor(p0, who), undefined);
    const armed = carryItem(p0, who, 'dae-gam-do');
    assert.equal(heldFor(armed, who), 'dae-gam-do');
    const swapped = carryItem(armed, who, TO);
    assert.equal(heldFor(swapped, who), TO, '덮어쓴다');
    assert.equal(heldFor(uncarryItem(swapped, who), who), undefined);
  });

  it('전투 로스터에 그대로 실린다', () => {
    const p = carryItem(shop({ marketOwned: { [TO]: 1 } }), someone(shop()), TO);
    const entries = toRosterEntries(p, [{ piece: 'King', officer: someone(p) }]);
    assert.equal(entries[0]!.held, TO);
  });
});

describe('소모와 환불', () => {
  const carried = (): { p: PlayerProfile; who: OfficerId } => {
    const base = shop({ marketOwned: { [TANG]: 2, [TO]: 1 } });
    const who = someone(base);
    return { p: carryItem(base, who, TANG), who };
  };

  it('★ 판이 열리면 그 자리에서 빠지고 들려 보낸 것도 내려놓는다', () => {
    const { p, who } = carried();
    const after = consumeCarried(p, [who], 'ai');
    assert.equal(marketHeldCount(after, TANG), 1, '한 개 빠진다');
    assert.equal(after.marketCarry?.[who], undefined, '다음 판에 또 실리면 안 된다');
  });

  it('출전하지 않은 장수의 것은 안 빠진다', () => {
    const { p, who } = carried();
    const other = (Object.keys(p.roster) as OfficerId[]).find((o) => o !== who)!;
    const after = consumeCarried(p, [other], 'ai');
    assert.equal(marketHeldCount(after, TANG), 2, '그대로다');
  });

  it('마지막 한 개를 쓰면 키째로 사라진다 — 0을 남기면 「가졌는데 없다」가 뜬다', () => {
    const base = shop({ marketOwned: { [TANG]: 1 } });
    const who = someone(base);
    const after = consumeCarried(carryItem(base, who, TANG), [who], 'ai');
    assert.equal(after.marketOwned?.[TANG], undefined);
  });

  it('★ 소모한 것을 서버가 기억한다 — 안 기억하면 환불을 할 수 없다', () => {
    const { p, who } = carried();
    const after = consumeCarried(p, [who], 'ai');
    assert.deepEqual(after.marketInPlay, [{ officer: who, item: TANG, battle: 'ai' }]);
    assert.equal(after.marketCarry?.[who], undefined, '들려 보낸 자리는 비었다');
  });

  it('성립하지 않은 판은 그대로 돌아오고 기억이 비워진다', () => {
    const { p, who } = carried();
    const back = settleCarried(consumeCarried(p, [who], 'ai'), false, 'ai');
    assert.equal(marketHeldCount(back, TANG), 2, '빠지기 전으로 돌아온다');
    assert.equal(back.marketInPlay, undefined, '기억은 비운다 — 다음 판에 섞이면 안 된다');
  });

  it('★ 성립한 판에서는 액티브도 패시브도 안 돌아온다 (2026-09-23 확정)', () => {
    const base = shop({ marketOwned: { [TANG]: 1, [TO]: 1 } });
    const [a, b] = Object.keys(base.roster) as OfficerId[];
    const out = consumeCarried(carryItem(carryItem(base, a!, TANG), b!, TO), [a!, b!], 'ai');
    assert.equal(marketHeldCount(out, TANG), 0);
    assert.equal(marketHeldCount(out, TO), 0);

    const done = settleCarried(out, true, 'ai');
    assert.equal(marketHeldCount(done, TANG), 0, '안 썼어도 액티브는 안 돌아온다 — 참전이 곧 소모다');
    assert.equal(marketHeldCount(done, TO), 0, '패시브는 참전만으로 소모된다');
    assert.equal(done.marketInPlay, undefined);
  });

  it('★ 실린 것이 없어도 판마다 기억을 비운다', () => {
    const stale = { ...shop(), marketInPlay: [{ officer: 'x' as OfficerId, item: TANG, battle: 'ai' as const }] };
    assert.equal(settleCarried(stale, true, 'ai').marketInPlay, undefined);
  });

  it('환불은 보유를 되돌린다', () => {
    const p = refundItems(shop({ marketOwned: { [TANG]: 1 } }), [TANG, TO]);
    assert.equal(marketHeldCount(p, TANG), 2);
    assert.equal(marketHeldCount(p, TO), 1);
  });
});

describe('되접기', () => {
  it('모르는 아이템·0 이하·빠진 장수는 버린다', () => {
    const base = shop();
    const who = someone(base);
    const p = migrateProfile({
      ...base,
      marketOwned: { [TANG]: 2, '없는물건': 5, [TO]: 0 },
      marketCarry: { [who]: TANG, 'eobs-neun-jangsu': TANG, [someone(base)]: TANG },
    })!;
    assert.deepEqual(p.marketOwned, { [TANG]: 2 });
    assert.deepEqual(p.marketCarry, { [who]: TANG });
  });

  it('판이 도는 중인 기록도 모르는 아이템·빠진 장수를 버린다', () => {
    const base = shop();
    const who = someone(base);
    const p = migrateProfile({
      ...base,
      marketInPlay: [
        { officer: who, item: TANG },
        { officer: who, item: '없는물건' },
        { officer: 'eobs-neun-jangsu', item: TANG },
        '쓰레기',
      ],
    })!;
    assert.deepEqual(p.marketInPlay, [{ officer: who, item: TANG, battle: 'online' }], '판 표시가 없는 옛 줄 — 도는 판이 없으면 온라인으로 본다');
  });

  it('옛 「오늘 산 수」(marketTaken)는 버린다 — 재고를 걷었다 (2026-11-27)', () => {
    const p = migrateProfile({ ...shop(), marketTaken: { day: '2026-09-23', counts: { [TANG]: 3 } } })!;
    assert.equal('marketTaken' in p, false);
  });

  it('없는 계정은 키째로 없다 — 빈 표를 지어내지 않는다', () => {
    const p = migrateProfile({ ...createProfile('빈성', 3) })!;
    assert.equal(p.marketOwned, undefined);
    assert.equal(p.marketCarry, undefined);
  });
});

describe('청낭서 — 부상 면제 (2026-09-23)', () => {
  it('★ 들고 나간 장수만 빠진다 — 출처는 `marketInPlay`다', () => {
    const base = shop({ marketOwned: { [NANG]: 1 } });
    const [a, b] = Object.keys(base.roster) as OfficerId[];
    const out = consumeCarried(carryItem(base, a!, NANG), [a!, b!], 'ai');

    assert.deepEqual(injuriesAfterShield(out, 'ai', [{ officer: a!, wounds: { overkill: true } }, { officer: b!, wounds: { overkill: true } }]).map((h) => h.officer), [], '청낭서가 나갔으면 아군 전원이 빠진다 (2026-11-28)');
    assert.deepEqual(injuriesAfterShield(base, 'ai', [{ officer: a!, wounds: { overkill: true } }, { officer: b!, wounds: { overkill: true } }]).map((h) => h.officer), [a!, b!], '안 들었으면 아무도 안 빠진다');
  });

  it('`marketCarry`를 보지 않는다 — 소모할 때 이미 비워졌다', () => {
    const base = shop({ marketOwned: { [NANG]: 1 } });
    const who = someone(base);
    const carried = carryItem(base, who, NANG);
    assert.deepEqual(injuriesAfterShield(carried, 'ai', [{ officer: who, wounds: { overkill: true } }]).map((h) => h.officer), [who],
      '아직 판이 안 열렸으면 면제가 아니다');
  });

  it('전투 정산이 실제로 부상을 안 매긴다', () => {
    const base = shop({ marketOwned: { [NANG]: 1 } });
    const who = someone(base);
    const out = consumeCarried(carryItem(base, who, NANG), [who], 'ai');
    const after = applyBattleResult(out, {
      result: 'lose', opponent: 'ai', picks: [{ piece: 'King', officer: who }],
      kills: {}, injuries: [{ officer: who, wounds: { overkill: true } }], power: { mine: 1, theirs: 1 }, at: T0,
      opponentId: null, mySquad: null, theirSquad: null,
    }, 1).profile;
    assert.equal(isInjured(after.roster[who]!, T0), false, '청낭서를 들었으면 안 다친다');

    const bare = applyBattleResult(shop(), {
      result: 'lose', opponent: 'ai', picks: [{ piece: 'King', officer: who }],
      kills: {}, injuries: [{ officer: who, wounds: { overkill: true } }], power: { mine: 1, theirs: 1 }, at: T0,
      opponentId: null, mySquad: null, theirSquad: null,
    }, 1).profile;
    assert.equal(isInjured(bare.roster[who]!, T0), true, '안 들었으면 다친다');
  });
});

describe('군량 구매 (2026-09-23, GDD §6.2)', () => {
  const thirsty = (over: Partial<PlayerProfile> = {}): PlayerProfile =>
    ({ ...shop(), grain: 0, grainAt: T0, ...over });

  it('금화를 내고 군량을 받는다', () => {
    const p = applyBuyGrain(thirsty(), T0);
    assert.equal(p.gold, 1000 - grainPackCost());
    assert.equal(p.grain, Math.min(grainCap(p), GRAIN_PACK));
  });

  it('★ 빈자리가 16보다 적으면 막고, 넘치는 분은 상한에서 잘린다 (2026-09-25)', () => {
    assert.ok(GRAIN_BUY_MIN_ROOM < GRAIN_PACK, '문턱이 묶음보다 작아야 「조금 넘침」 갈래가 있다');
    const cap = grainCap(shop());

    const full = thirsty({ grain: cap });
    const no = canBuyGrain(full, T0);
    assert.equal(no.ok === false && no.code, 'market.grainFull');

    // 한 칸 모자라게 비었으면 막는다 — 예전 규칙(가득일 때만)이면 통과했다
    const short = thirsty({ grain: cap - GRAIN_BUY_MIN_ROOM + 1 });
    assert.equal(canBuyGrain(short, T0).ok, false);

    // 딱 문턱만큼 비었으면 사고, 넘치는 분은 잘려 상한에 닿는다
    const edge = thirsty({ grain: cap - GRAIN_BUY_MIN_ROOM });
    assert.equal(canBuyGrain(edge, T0).ok, true);
    assert.equal(applyBuyGrain(edge, T0).grain, cap);
  });

  it('금화가 모자라면 거부한다', () => {
    const no = canBuyGrain(thirsty({ gold: 0 }), T0);
    assert.equal(no.ok === false && no.code, 'market.notEnoughGold');
  });

  it('★ 먼저 정산한다 — 시간 몫이 사라지지 않는다', () => {
    // ★ **창고를 키워야 이 검사가 무언가를 본다.** 병영 Lv1의 상한(20)은 묶음
    // 크기와 같아서, 정산을 통째로 빼도 `min(상한, …)`이 같은 값으로 잘라 내
    // **정산을 안 해도 통과했다**(변이로 확인). 상한이 묶음보다 넉넉해야
    // 「시간 몫이 더해졌나」가 드러난다.
    const later = T0 + 60 * 60 * 1000;
    const p = thirsty({ buildings: { ...shop().buildings, barracks: 5, farm: 5 } });
    assert.ok(grainCap(p) > GRAIN_PACK * 2, `상한 ${grainCap(p)}이 묶음보다 넉넉해야 한다`);
    const timed = syncGrain(p, later).grain;
    assert.ok(timed > 0, '한 시간이면 시간 몫이 들어온다');
    assert.equal(applyBuyGrain(p, later).grain, Math.min(grainCap(p), timed + GRAIN_PACK));
  });
});

describe('보관함 — 한 개에 한 줄 · 구매일 (2026-09-24)', () => {
  it('산 시각이 낱개마다 남고, 줄은 품목 번호 순 · 오래된 것부터다', () => {
    let p = shop();
    p = applyBuyMarketItem(p, TANG, T0 + 2000);
    p = applyBuyMarketItem(p, YEONG, T0 + 1000);
    p = applyBuyMarketItem(p, TANG, T0 + 3000);
    const rows = marketUnits(p);
    assert.deepEqual(rows.map((r) => [r.item, r.boughtAt, r.holder]), [
      [TANG, T0 + 2000, null], [TANG, T0 + 3000, null], [YEONG, T0 + 1000, null],
    ]);
  });

  it('들려 보낸 장수는 **가장 오래된 것**부터 짝지어진다', () => {
    let p = shop();
    p = applyBuyMarketItem(applyBuyMarketItem(p, TANG, T0), TANG, T0 + 1000);
    const who = someone(p);
    p = carryItem(p, who, TANG);
    const rows = marketUnits(p);
    assert.equal(rows[0]!.holder, who);
    assert.equal(rows[0]!.boughtAt, T0);
    assert.equal(rows[1]!.holder, null);
  });

  it('★ 소모되면 그 줄(가장 오래된 것)이 빠지고, 성립하지 않은 판이면 같은 구매일로 돌아온다', () => {
    let p = shop();
    p = applyBuyMarketItem(applyBuyMarketItem(p, TANG, T0), TANG, T0 + 1000);
    const who = someone(p);
    p = consumeCarried(carryItem(p, who, TANG), [who], 'ai');
    assert.deepEqual(marketUnits(p).map((r) => r.boughtAt), [T0 + 1000]);
    assert.equal(p.marketInPlay?.[0]?.boughtAt, T0);
    const back = settleCarried(p, false, 'ai');
    assert.deepEqual(marketUnits(back).map((r) => r.boughtAt), [T0, T0 + 1000]);
    const gone = settleCarried(p, true, 'ai');
    assert.deepEqual(marketUnits(gone).map((r) => r.boughtAt), [T0 + 1000]);
  });

  it('구매일을 모르는 낱개는 비워 둔다 — 지어내지 않는다', () => {
    const p = shop({ marketOwned: { [TANG]: 2 }, marketBoughtAt: { [TANG]: [T0] } });
    assert.deepEqual(marketUnits(p).map((r) => r.boughtAt), [undefined, T0]);
  });

  it('되접기 — 보유 없는 품목의 날짜는 버리고, 넘치면 최근 것만 남긴다', () => {
    const raw = { ...shop(), marketOwned: { [TANG]: 1 }, marketBoughtAt: { [TANG]: [T0 + 5, T0, 'x'], [YEONG]: [T0] } };
    const m = migrateProfile(JSON.parse(JSON.stringify(raw)));
    assert.deepEqual(m?.marketBoughtAt, { [TANG]: [T0 + 5] });
  });
});

describe('★ 산 적 없는 아이템은 못 들려 보낸다 — 구멍 막기 (2026-11-12)', () => {
  // `marketCarry`는 클라이언트 것이라 `PUT`으로 「보유 0인 탕약을 든다」를 올릴 수 있었다. 판에 실리고, 판이 무르면 환불이 찍어 냈다
  const forged = (owned: number) => {
    const base = shop(owned > 0 ? { marketOwned: { [TANG]: owned } } : {});
    const [a, b] = Object.keys(base.roster) as OfficerId[];
    return { p: { ...base, marketCarry: { [a!]: TANG, [b!]: TANG } }, a: a!, b: b! };
  };

  it('fitCarry — 가진 만큼만 남기고 장수 id 순으로 고른다, 걷을 것이 없으면 같은 객체', () => {
    const { p, a, b } = forged(1);
    const fit = fitCarry(p);
    const first = [a, b].sort()[0]!;
    assert.deepEqual(fit.marketCarry, { [first]: TANG });
    const none = fitCarry(forged(0).p);
    assert.equal(none.marketCarry, undefined, '하나도 없으면 키째로 빠진다');
    assert.equal(fitCarry(fit), fit, '맞는 것은 그대로');
  });

  it('되접기가 걷는다 — 서버가 읽는 자리마다 판에 실릴 것(heldFor)이 가진 만큼이다', () => {
    const { p, a, b } = forged(0);
    const read = migrateProfile(JSON.parse(JSON.stringify(p)))!;
    assert.equal(read.marketCarry, undefined);
    assert.notEqual(heldFor(read, a), TANG);
    assert.notEqual(heldFor(read, b), TANG);
  });

  it('★ 가진 것이 없으면 판이 열려도 안 빠지고, 무른 판의 환불이 찍어 내지 않는다', () => {
    const { p, a, b } = forged(0);   // 되접기를 안 지난 모양 그대로 — 소모가 스스로 막는다
    const started = consumeCarried(p, [a, b], 'online');
    assert.equal(started.marketInPlay, undefined, '판에 나간 것이 없다');
    assert.equal(started.marketCarry, undefined, '들려 보낸 것은 내려놓는다');
    const back = settleCarried(started, false, 'online');
    assert.equal(marketHeldCount(back, TANG), 0, '없던 탕약이 생기면 안 된다');
  });

  it('하나 가졌는데 둘에게 들려 보냈으면 하나만 나가고 하나만 돌아온다', () => {
    const { p, a, b } = forged(1);
    const started = consumeCarried(p, [a, b], 'online');
    assert.equal(started.marketInPlay?.length, 1);
    assert.equal(marketHeldCount(settleCarried(started, false, 'online'), TANG), 1);
  });
});

describe('보관함에서 고른 낱개에 배지가 붙는다 — marketCarryAt (2026-11-28)', () => {
  // 탕약 셋을 세 시각에 샀다 — 가장 최근 것(T0 + 2일)을 눌러 준다
  const bought = (): PlayerProfile => shop({
    marketOwned: { [TANG]: 3 },
    marketBoughtAt: { [TANG]: [T0, T0 + DAY, T0 + 2 * DAY] },
  });

  it('누른 낱개의 구매 시각을 적으면 그 낱개에 장수가 붙는다 — 없으면 예전처럼 가장 오래된 것', () => {
    const base = bought();
    const who = someone(base);
    const hinted = marketUnits(carryItem(base, who, TANG, T0 + 2 * DAY));
    assert.equal(hinted.find((u) => u.holder === who)?.boughtAt, T0 + 2 * DAY);
    const plain = marketUnits(carryItem(base, who, TANG));
    assert.equal(plain.find((u) => u.holder === who)?.boughtAt, T0);
  });

  it('없는 시각이면 무시하고 오래된 것부터 — 꼬리표는 표시만 돕는다', () => {
    const base = bought();
    const who = someone(base);
    assert.equal(marketUnits(carryItem(base, who, TANG, 12345)).find((u) => u.holder === who)?.boughtAt, T0);
  });

  it('회수하면 꼬리표도 떼고, 되접기(JSON 왕복)를 지나도 남는다', () => {
    const base = bought();
    const who = someone(base);
    const given = carryItem(base, who, TANG, T0 + DAY);
    const back = migrateProfile(JSON.parse(JSON.stringify(given)))!;
    assert.equal(back.marketCarryAt?.[who], T0 + DAY);
    assert.equal(uncarryItem(given, who).marketCarryAt, undefined);
    // 들고 있지 않은 장수의 꼬리표는 되접기가 버린다
    const stray = migrateProfile(JSON.parse(JSON.stringify({ ...base, marketCarryAt: { [who]: T0 } })))!;
    assert.equal(stray.marketCarryAt, undefined);
  });

  it('판에 들고 나가면 그 낱개의 구매 시각이 빠지고, 무른 판이면 그 시각으로 돌아온다', () => {
    const base = bought();
    const who = someone(base);
    const started = consumeCarried(carryItem(base, who, TANG, T0 + DAY), [who], 'ai');
    assert.deepEqual(started.marketBoughtAt?.[TANG], [T0, T0 + 2 * DAY]);
    assert.equal(started.marketInPlay?.[0]?.boughtAt, T0 + DAY);
    assert.equal(started.marketCarryAt, undefined);
    assert.deepEqual(settleCarried(started, false, 'ai').marketBoughtAt?.[TANG], [T0, T0 + DAY, T0 + 2 * DAY]);
  });
});
