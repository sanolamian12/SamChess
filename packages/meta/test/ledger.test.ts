/**
 * 변화 장부 · 이상 징후 판정 회귀 (2026-11-12, `history/2026-11-12_이상징후_설계.md`).
 *
 * 여기서 고정하는 것.
 *  - 바뀐 만큼(`ledgerDelta`)이 칸마다 맞고, 안 바뀌면 `null`이다
 *  - 「늘릴 수 있는 길」 표(`ACTION_SOURCES`)가 **그 라우트가 부르는 meta 함수가 실제로 늘리는 것**과 맞는다 —
 *    대표 함수를 시험 계정에 돌려 본다. 표를 좁게 잡으면 운영에서 오탐으로, 넓게 잡으면 못 잡는 것으로만 보인다
 *  - 새 계정 판정 · 불변식은 **깨진 계정을 만들면 실제로 뜬다**(CLAUDE.md — 「검사를 넣었으면 실패하는 상태를 만든다」)
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { OfficerId } from '@samchess/rules';
import {
  ACTION_SOURCES, applyBattleResult, applyBuyGrain, applyLevelUp, buyGacha, cardsToLevelUp, createProfile,
  creationViolations, ledgerDelta, ledgerValues, profileInvariants, syncAllowed, unexpectedIncreases,
  grantActual, grantExpected, grantStatus,
} from '../src/index.ts';
import type { BattleOutcome, PlayerProfile, RosterPick } from '../src/index.ts';

const T0 = 1_800_000_000_000;
const fresh = (): PlayerProfile => createProfile('장부성', 7);

/** 그 라우트의 표로 `before → after`를 보면 늘 수 없는 묶음 */
const surprises = (route: string, before: PlayerProfile, after: PlayerProfile) =>
  unexpectedIncreases(ledgerDelta(ledgerValues(before), ledgerValues(after)) ?? {}, ACTION_SOURCES[route] ?? []);

describe('바뀐 만큼', () => {
  it('칸마다 after − before, 0은 빠지고 안 바뀌면 null', () => {
    const a = fresh();
    const officer = Object.keys(a.roster)[0]!;
    const b: PlayerProfile = { ...a, gold: a.gold + 300, cards: { ...a.cards, [officer]: 2 }, grain: a.grain - 1 };
    assert.deepEqual(ledgerDelta(ledgerValues(a), ledgerValues(b)), { gold: 300, [`cards.${officer}`]: 2, grain: -1 });
    assert.equal(ledgerDelta(ledgerValues(a), ledgerValues(structuredClone(a))), null);
  });

  it('새 계정(before = null)은 가진 것 전부가 늘어난 것이다', () => {
    const d = ledgerDelta(null, ledgerValues(fresh()))!;
    assert.ok(d['grain']! > 0);
    assert.equal(Object.keys(d).filter((k) => k.startsWith('pool.')).length, 5);
  });
});

describe('늘릴 수 있는 길 — 표가 meta 함수와 맞는가', () => {
  it('금화를 늘리는 길은 결제(확정 · 닫기 · 웹훅) · 우편 · 관리자 지급과 환불 · 개발용 지급뿐이다 — 전투는 금화를 안 준다', () => {
    const gold = Object.entries(ACTION_SOURCES).filter(([, g]) => g.includes('gold')).map(([r]) => r).sort();
    assert.deepEqual(gold, [
      // 지불 거절의 판정을 바꾸면 남긴 빚이 돌아온다(2027-01-02)
      'POST /admin/disputes/:id/judge',
      // 관리자 환불(2027-01-02) — 거뒀는데 결제사가 거절하면 그대로 되돌린다
      'POST /admin/payments/:orderId/refund',
      'POST /admin/users/:uid/adjust', 'POST /admin/users/:uid/adjust/batch', 'POST /dev/grant', 'POST /mail/:id/claim',
      // 결제 (2026-12-20, `server-api/src/pay/`) — 셋 다 같은 `grantOrder()`를 부른다. 닫기(2026-12-27)는 닫는 순간 이미 결제된 주문만 지급한다
      'POST /pay/close', 'POST /pay/confirm', 'POST /pay/webhook/:provider',
    ]);
  });

  it('가챠 — 금화를 내고 카드(· 풀)만 는다', () => {
    const a = { ...fresh(), gold: 100_000 };
    const b = buyGacha(a, 'five', 11, 0).profile;
    assert.ok(b.gold < a.gold, '금화를 냈다');
    assert.deepEqual(surprises('POST /market/gacha', a, b), []);
    // 표를 비우면 잡힌다 — 이 검사가 살아 있다
    // (뽑은 장수가 처음이면 풀로, 이미 있으면 카드로 간다 — 어느 쪽이든 잡혀야 한다)
    assert.ok(unexpectedIncreases(ledgerDelta(ledgerValues(a), ledgerValues(b))!, []).some((g) => g === 'cards' || g === 'pool'));
  });

  it('군량 구매 — 군량만 는다', () => {
    const a = { ...fresh(), gold: 100_000, grain: 0, grainAt: T0 };
    const b = applyBuyGrain(a, T0);
    assert.ok(b.grain > a.grain);
    assert.deepEqual(surprises('POST /market/grain', a, b), []);
  });

  it('레벨업 — 레벨만 는다(카드는 준다)', () => {
    const a = fresh();
    const officer = Object.keys(a.roster)[0]! as OfficerId;
    // 도시가 Lv1이면 장수도 Lv1까지다(`officerLevelCap`) — 한 단계 올린 도시에서 본다
    const ready: PlayerProfile = { ...a, cityLevel: 2, cards: { [officer]: cardsToLevelUp(1)! } };
    const b = applyLevelUp(ready, officer, 'hp', 'support');
    assert.equal(b.roster[officer]!.level, 2);
    assert.deepEqual(surprises('POST /officer/levelup', ready, b), []);
  });

  it('전투 정산 — 군량 · 재료 · 카드 · 풀만 는다, 금화는 아니다', () => {
    const a = fresh();
    const picks: RosterPick[] = Object.keys(a.roster).slice(0, 3)
      .map((officer, i) => ({ piece: (['King', 'Rock', 'Bishop'] as const)[i]!, officer: officer as OfficerId }));
    const outcome: BattleOutcome = { result: 'win', opponent: 'siege', picks, power: { mine: 700, theirs: 900 }, at: T0 };
    const b = applyBattleResult(a, outcome, 3).profile;
    assert.equal(b.gold, a.gold);
    assert.deepEqual(surprises('POST /battle/ai-result', a, b), []);
    // 이긴 판의 승점(전적)도 전투 정산으로는 늘어도 된다 — 저장(PUT)으로 들어왔다면 징후다(2026-11-12)
    assert.ok(Object.keys(ledgerDelta(ledgerValues(a), ledgerValues(b))!).some((k) => k.startsWith('record.')), '승점이 장부에 잡힌다');
    assert.ok(surprises('PUT /profile', a, b).includes('record'));
    // 같은 변화가 「조회」로 들어왔다면 징후다
    assert.ok(surprises('GET /profile', a, b).length > 0);
  });

  it('읽는 순간의 정산 — 군량은 언제나, 카드는 판이 정산됐을 때만', () => {
    const a = fresh();
    const officer = Object.keys(a.roster)[0]!;
    const b: PlayerProfile = { ...a, grain: a.grain + 5, cards: { [officer]: 1 } };
    const d = ledgerDelta(ledgerValues(a), ledgerValues(b))!;
    assert.deepEqual(unexpectedIncreases(d, syncAllowed(a, b)), ['cards']);
    const fighting = { ...a, aiBattle: { status: 'fighting' } } as unknown as PlayerProfile;
    const abandoned = { ...b, aiBattle: { status: 'abandoned' } } as unknown as PlayerProfile;
    assert.deepEqual(unexpectedIncreases(d, syncAllowed(fighting, abandoned)), []);
  });
});

describe('새 계정 — 시작 꾸러미', () => {
  it('createProfile 그대로면 정상, 시드가 달라도 정상', () => {
    assert.deepEqual(creationViolations(createProfile('갑', 1)), []);
    assert.deepEqual(creationViolations(createProfile('을', 99)), []);
  });

  it('금화 · 카드 · 레벨을 얹어 온 새 계정은 잡힌다', () => {
    const p = fresh();
    const officer = Object.keys(p.roster)[0]!;
    assert.deepEqual(creationViolations({ ...p, gold: 999_999 }), ['gold']);
    assert.deepEqual(creationViolations({ ...p, cards: { [officer]: 50 } }), [`cards.${officer}`]);
    const leveled = structuredClone(p);
    leveled.roster[officer as OfficerId]!.level = 9;
    assert.deepEqual(creationViolations(leveled), ['pool']);
  });
});

describe('불변식', () => {
  it('새 계정은 깨진 것이 없다', () => {
    assert.deepEqual(profileInvariants(fresh()), []);
  });

  it('깨진 계정은 칸마다 잡힌다', () => {
    const p = structuredClone(fresh());
    const officer = Object.keys(p.roster)[0]! as OfficerId;
    p.gold = -5;
    p.roster[officer]!.level = 3; // 성장 스택은 비어 있다 — 짝이 안 맞는다. 도시 Lv1의 상한도 넘는다
    p.cards['nobody' as OfficerId] = 1;
    p.buildings.barracks = 99;
    p.marketOwned = { 'no-such-item': 1 };
    const codes = profileInvariants(p).map((b) => `${b.code}:${b.key}`).sort();
    assert.deepEqual(codes, [
      `growth:level.${officer}`, `levelCap:level.${officer}`, 'buildingLevel:buildings.barracks', 'negative:gold',
      'unknownId:cards.nobody', 'unknownId:market.no-such-item',
    ].sort());
  });
});

describe('지급 대조 — 약속한 양과 실제로 바뀐 양 (2026-11-12)', () => {
  it('칸을 접는다 — 풀에 든 장수 본체는 카드 한 장, 옛 병기 자루는 그 병기', () => {
    assert.deepEqual(grantActual({ 'pool.jo-un': 1, 'cards.jo-un': 2, 'forge.dae-gam-do#3': 1, 'forge.dae-gam-do#4': 1, 'level.jo-un': 1, gold: -5 }),
      { 'cards.jo-un': 3, 'forge.dae-gam-do': 2, gold: -5 });
    assert.deepEqual(grantExpected([{ kind: 'cards', officer: 'jo-un', delta: 3 }, { kind: 'equipmentGrant', equipmentId: 'dae-gam-do', count: 2 }, { kind: 'gold', delta: -5 }]),
      { 'cards.jo-un': 3, 'market.dae-gam-do': 2, gold: -5 });
  });

  it('같으면 ok, 군량만 덜 들어갔으면 capped, 장부가 없으면 missing, 다르면 mismatch', () => {
    const e = grantExpected([{ kind: 'item', item: 'tang-yak', delta: 2 }, { kind: 'grain', delta: 100 }]);
    assert.equal(grantStatus(e, { 'market.tang-yak': 2, grain: 100 }), 'ok');
    assert.equal(grantStatus(e, { 'market.tang-yak': 2, grain: 40 }), 'capped');
    assert.equal(grantStatus(e, null), 'missing');
    assert.equal(grantStatus(e, { 'market.tang-yak': 3, grain: 100 }), 'mismatch', '더 들어갔다');
    assert.equal(grantStatus(e, { 'market.tang-yak': 2, grain: 100, gold: 10 }), 'mismatch', '약속에 없는 칸이 바뀌었다');
  });

  it('철조망도 지급 대조에 든다 — 안내의 첫 도적떼 선물(우편) (2026-12-17)', () => {
    const e = grantExpected([{ kind: 'wire', delta: 3 }]);
    assert.equal(grantStatus(e, grantActual({ wire: 3 })), 'ok');
    assert.equal(grantStatus(e, grantActual({ wire: 2 })), 'mismatch');
  });

  it('병기 지급도 보관함의 낱개다 — 회수는 아이템의 음수 (2026-11-28)', () => {
    const e = grantExpected([{ kind: 'equipmentGrant', equipmentId: 'dae-gam-do', count: 2 }]);
    assert.equal(grantStatus(e, grantActual({ 'market.dae-gam-do': 2 })), 'ok');
    const r = grantExpected([{ kind: 'item', item: 'dae-gam-do', delta: -1 }]);
    assert.equal(grantStatus(r, grantActual({ 'market.dae-gam-do': -1 })), 'ok');
  });
});
