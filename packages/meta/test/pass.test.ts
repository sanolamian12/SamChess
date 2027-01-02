/**
 * 출정록 (2026-12-26, `passScore.ts` · `pass.ts`) — 점수 · 상한 · 카드 칸의 장수 · 칸 받기 · 사기 · 의상 해금 · 되접기 · 장부.
 * 동시에 두 번 사기 · 받기를 막는 것은 DB의 행 잠금이라 `npm run smoke:pass`가 본다.
 */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { describe, it } from 'node:test';
import { COLLECTIONS, SEASON_ITEMS, itemById, officerById } from '@samchess/data';
import type { OfficerId } from '@samchess/rules';
import {
  ACTION_SOURCES, ERA_ROSTERS, PASS_BATTLE_ITEMS, PASS_COLLECTION_POINTS, PASS_GOLD, PASS_POINTS, PASS_SLOTS, SERVER_OWNED_FIELDS,
  addCard, applyBattleResult, claimMail, closePass, applyBuyMarketItem, buyPassWithGold, canBuyMarketItem, canBuyProduct, canClaimPass, claimPass, nextPassSlot,
  createProfile, freshPass, gainCard, grainCap, grantProduct, grantStatus, ledgerDelta, ledgerValues, marketCapacity, migrateProfile, passGrantActual,
  passGrantExpected, passRef, passRewardOf, passSlotPoints, poolSeatsFree, productById, scorePassBattle,
  scorePassCollection, scorePassHeld, scorePassRaid, scorePassUpgrade, seasonById, seasonShelf, seasonsOfYear, shelfOf, unexpectedIncreases,
} from '../src/index.ts';
import type { Mail, PassState, PlayerProfile } from '../src/index.ts';

const S = seasonById('2027-samguk')!;
const T = S.openAt + 3_600_000;
const DAY = 86_400_000;
const ERA = ERA_ROSTERS[3];
const HOST = [...ERA.S].slice(0, 3);
const OTHERS = [...ERA_ROSTERS[1].S].slice(0, 3);

const city = (over: Partial<PlayerProfile> = {}): PlayerProfile => ({ ...createProfile('출정록', 1), gold: 1000, ...over });
/** 넉넉한 도시 — 궁궐 · 장터가 최대 */
const big = (over: Partial<PlayerProfile> = {}): PlayerProfile => {
  const p = city(over);
  return { ...p, cityLevel: 9, buildings: { ...p.buildings, palace: 5, market: 5, barracks: 5 } };
};
const withPass = (p: PlayerProfile, over: Partial<PassState> = {}): PlayerProfile => ({ ...p, pass: { ...freshPass(S.id), ...over } });
const full = passSlotPoints(S, PASS_SLOTS);
const code = (r: ReturnType<typeof canClaimPass>): string | undefined => (r.ok ? undefined : r.code);
const fight = (p: PlayerProfile, over: Partial<Parameters<typeof scorePassBattle>[1]> = {}): PlayerProfile =>
  scorePassBattle(p, { at: T, kind: 'siege', won: false, officers: OTHERS, ...over });

describe('점수', () => {
  it('공성전 10 + 15 · 야전 10 + 10 · 하루 첫 승리 30은 한 번', () => {
    let p = fight(city());
    assert.equal(p.pass!.points, 10);
    p = fight(p, { won: true });
    assert.equal(p.pass!.points, 10 + 25 + 30);
    p = fight(p, { kind: 'field' });
    assert.equal(p.pass!.points, 65 + 10);
    p = fight(p, { kind: 'field', won: true });
    assert.equal(p.pass!.points, 75 + 20);
  });

  it('시대 부대(명단 3명 이상)는 1.5배 — 2명이면 아니다', () => {
    assert.equal(fight(city(), { officers: HOST }).pass!.points, 15);
    assert.equal(fight(city(), { officers: [...HOST.slice(0, 2), OTHERS[0]!] }).pass!.points, 10);
  });

  it('판 점수는 하루 150에서 멈추고, UTC 날이 바뀌면 다시 선다', () => {
    let p = city();
    for (let i = 0; i < 30; i++) p = fight(p);
    assert.equal(p.pass!.dayPoints, PASS_POINTS.dailyCap);
    assert.equal(p.pass!.points, 150);
    const midnight = S.openAt + DAY;
    assert.equal(fight(p, { at: midnight - 1 }).pass!.points, 150);
    assert.equal(fight(p, { at: midnight }).pass!.points, 160);
    // 지난날의 늦은 정산이 오늘의 상한을 되돌리지 않는다
    const next = fight(p, { at: midnight });
    assert.equal(fight(next, { at: T }).pass!.day, next.pass!.day);
  });

  it('농지전은 하루 한 번 — 싸우면 20 · 막으면 20, 자동 전투는 막은 몫만 · 증축 100 · 컬렉션은 이번 시대만', () => {
    const raid = (q: PlayerProfile, won: boolean, direct: boolean, at = T) => scorePassRaid(q, { won, direct }, at);
    const p = raid(raid(city(), true, true), true, true);
    assert.equal(p.pass!.points, 40);
    assert.equal(raid(p, false, true, T + DAY).pass!.points, 60);
    assert.equal(raid(city(), true, false).pass!.points, 20);
    const none = city();
    assert.equal(raid(none, false, false), none);
    assert.equal(scorePassUpgrade(city(), T).pass!.points, 100);
    const own = COLLECTIONS.find((c) => c.era === 3)!, other = COLLECTIONS.find((c) => c.era === 4)!;
    assert.equal(scorePassCollection(city(), own, T).pass!.points, PASS_COLLECTION_POINTS[own.tier]);
    const q = city();
    assert.equal(scorePassCollection(q, other, T), q);
  });

  it('시즌 밖에서는 계정이 그대로 · 새 시즌이면 새로 시작한다 · 지난 시즌의 늦은 정산은 안 센다', () => {
    const p = city();
    assert.equal(fight(p, { at: S.openAt - 1 }), p);
    const next = seasonById('2027-britain')!;
    const old = withPass(p, { points: 900, free: [1], boughtAt: T, closed: true });
    const moved = fight(old, { at: next.openAt });
    assert.deepEqual([moved.pass!.season, moved.pass!.points, moved.pass!.free, moved.pass!.boughtAt], [next.id, 10, [], undefined]);
    assert.equal(fight(moved, { at: T }), moved);
  });

  it('수성 성공은 판마다 2점 — 같은 수를 다시 넣어도 한 번 · 하루 상한 밖 · 되접어도 남는다 · 새 시즌이면 처음부터', () => {
    let p = city();
    for (let i = 0; i < 30; i++) p = fight(p);
    p = scorePassHeld(p, 3, T);
    assert.deepEqual([p.pass!.points, p.pass!.dayPoints, p.pass!.held], [150 + 6, 150, 3]);
    p = migrateProfile(JSON.parse(JSON.stringify(p)))!;
    assert.equal(scorePassHeld(p, 3, T), p);
    assert.equal(scorePassHeld(p, 2, T), p);
    assert.equal(scorePassHeld(p, 5, T + DAY).pass!.points, 156 + 4);
    assert.equal(scorePassHeld(city(), 0, T).pass, undefined);
    assert.equal(scorePassHeld(p, 1, seasonById('2027-britain')!.openAt).pass!.points, 2);
  });

  it('정산이 부른다 — AI 상대도 제 갈래로 센다(전적은 안 센다)', () => {
    const p = city();
    const picks = Object.keys(p.roster).slice(0, 3).map((officer, i) => ({ piece: (['King', 'Rock', 'Pawn'] as const)[i]!, officer: officer as OfficerId }));
    const end = (over: object) => applyBattleResult(p, { opponent: 'ai', result: 'win', picks, power: { mine: 500, theirs: 500 }, at: T, ...over } as never, 1).profile;
    const points = (over: object) => end(over).pass!.points - 30;
    // 야전 AI가 공성전 점수를 받으면 쉬운 판으로 점수를 쌓는다
    assert.deepEqual([points({ board: 'field' }), points({ board: 'siege' }), points({}), points({ opponent: 'siege' }), points({ opponent: 'field' })], [20, 25, 20, 25, 20]);
    assert.deepEqual(end({ board: 'field' }).record, {});
  });
});

describe('칸 표', () => {
  const name = (r: ReturnType<typeof passRewardOf>) => (r.kind === 'officer' ? officerById.get(r.officer)!.name : r.kind);
  const CARDS = [['free', 2], ['free', 7], ['free', 12], ['free', 17], ['paid', 2], ['paid', 7], ['paid', 12], ['paid', 17], ['paid', 20]] as const;
  it('2027 ③ — 유료 12 장료 · 17 곽가 · 20 관우, B · A도 정해져 있고 패키지로 파는 안량 · 문추는 아니다', () => {
    assert.deepEqual(CARDS.map(([track, slot]) => name(passRewardOf(S, slot, track))),
      ['허유', '원소', '곽도', '저수', '심배', '전풍', '장료', '곽가', '관우']);
  });
  it('여덟 해의 모든 시즌 — 등급이 맞고, 한 시즌에 같은 장수가 두 번 없고, 유료 17은 끝 칸을 뺀 S 가운데 지력이 으뜸', () => {
    for (const s of [2027, 2028, 2029, 2030, 2031, 2032, 2033, 2034].flatMap(seasonsOfYear)) {
      const got = CARDS.map(([track, slot]) => { const r = passRewardOf(s, slot, track); return r.kind === 'officer' ? officerById.get(r.officer)! : assert.fail(r.kind); });
      assert.equal(new Set(got.map((o) => o.id)).size, got.length, `${s.id} ${got.map((o) => o.name).join(' ')}`);
      assert.equal(got.slice(0, 8).map((o) => o.grade).join(''), 'DCBABASS', s.id);
      assert.equal(got[8]!.id, s.finale);
      const rest = ERA_ROSTERS[s.era].S.filter((o) => o !== s.finale).map((o) => officerById.get(o)!.intellect);
      assert.equal(got[7]!.intellect, Math.max(...rest), s.id);
    }
  });
  it('밸런타인의 고정 칸 — 무료 7 이명 · 유료 2 축융', () => {
    const v = seasonById('2028-valentine')!;
    assert.deepEqual([name(passRewardOf(v, 7, 'free')), name(passRewardOf(v, 2, 'paid'))], ['이명', '축융']);
  });
  it('합계 — 자재 무료 6 · 유료 12, 철조망 5, 유료 전투 아이템 4(후보 18), 시즌 아이템 4 + 7', () => {
    const sum = (track: 'free' | 'paid', kind: string) => Array.from({ length: PASS_SLOTS }, (_, i) => passRewardOf(S, i + 1, track))
      .filter((r) => r.kind === kind).reduce((n, r) => n + ('count' in r ? r.count : 1), 0);
    assert.deepEqual([sum('free', 'materials'), sum('paid', 'materials'), sum('free', 'wire'), sum('paid', 'battleItem')], [6, 12, 5, 4]);
    assert.deepEqual([sum('free', 'seasonItem'), sum('paid', 'seasonItem'), sum('free', 'grainMax')], [4, 7, 4]);
    assert.equal(PASS_BATTLE_ITEMS.length, 18);
  });
});

describe('칸 받기', () => {
  it('점수가 닿아야 · 한 번만 · 유료는 산 사람만 · 시즌 안에서만', () => {
    const p = withPass(big(), { points: 199 });
    assert.equal(code(canClaimPass(p, 1, 'free', T)), 'pass.notReached');
    const q = withPass(big({ grain: 0 }), { points: 200 });
    assert.equal(code(canClaimPass(q, 1, 'paid', T)), 'pass.notBought');
    const r = claimPass(q, 1, 'free', T);
    assert.equal(r.profile.grain, grainCap(q));
    assert.equal(r.got.grain, grainCap(q));
    assert.equal(code(canClaimPass(r.profile, 1, 'free', T)), 'pass.claimed');
    assert.throws(() => claimPass(r.profile, 1, 'free', T));
    assert.equal(code(canClaimPass(q, 1, 'free', S.closeAt)), 'pass.closed');
    for (const bad of [0, 21, 1.5]) assert.equal(code(canClaimPass(q, bad, 'free', T)), 'pass.unknownSlot');
  });

  it('군량 MAX는 상한을 넘긴 군량을 깎지 않는다', () => {
    const p = withPass(big(), { points: full });
    const over = { ...p, grain: grainCap(p) + 50 };
    assert.equal(claimPass(over, 1, 'free', T).profile.grain, over.grain);
  });

  it('보관함이 찼으면 아이템 칸을 미루고, 자리가 나면 받는다', () => {
    const p = withPass(big(), { points: full });
    const packed = { ...p, marketOwned: { 'geum-chang-yak': marketCapacity(p) } };
    const at5 = (q: PlayerProfile) => ({ ...q, pass: { ...q.pass!, free: [1, 2, 3, 4] } });
    assert.equal(code(canClaimPass(at5(packed), 5, 'free', T)), 'pass.storeFull');
    assert.equal(code(canClaimPass(at5(packed), 6, 'free', T)), 'pass.order', '비울 때까지 뒤 칸도 기다린다');
    assert.equal(canClaimPass({ ...packed, pass: { ...packed.pass!, free: [1, 2] } }, 3, 'free', T).ok, true, '자재 칸은 된다');
    const got = claimPass(at5(p), 5, 'free', T);
    assert.equal(got.profile.marketOwned![got.got.item!], 1);
    assert.equal(itemById.get(got.got.item!)!.source, 'season');
  });

  it('궁궐이 만석이면 새 장수 칸을 미룬다 — 이미 거느린 장수면 받는다', () => {
    let p = withPass(city(), { points: full });
    for (const o of officerById.values()) {
      if (poolSeatsFree(p) <= 0) break;
      if (!p.roster[o.id as OfficerId] && o.id !== ERA.D[0] && o.id !== ERA.C[0]) p = addCard(p, o.id as OfficerId);
    }
    p = { ...p, pass: { ...p.pass!, free: [1] } };
    const full2 = canClaimPass(p, 2, 'free', T);
    assert.ok(!full2.ok && full2.code === 'pass.noSeat' && full2.params!['used'] === full2.params!['cap']);
    const swap = Object.keys(p.roster).at(-1) as OfficerId;
    const { [swap]: _out, ...rest } = p.roster;
    const owned = addCard({ ...p, roster: rest }, ERA.D[0]!);
    assert.equal(canClaimPass(owned, 2, 'free', T).ok, true);
  });

  it('길마다 앞에서부터 차례로 — 다음 한 칸만 열린다, 건너뛰어 받은 옛 계정은 빠진 칸부터 (2027-01-02 기획자)', () => {
    const p = withPass(big(), { points: passSlotPoints(S, 6), boughtAt: T, free: [1, 2], paid: [1, 4] });
    const open = (track: 'free' | 'paid') => Array.from({ length: PASS_SLOTS }, (_, i) => i + 1).filter((s) => canClaimPass(p, s, track, T).ok);
    assert.deepEqual([open('free'), open('paid')], [[3], [2]]);
    assert.deepEqual(canClaimPass(p, 6, 'free', T), { ok: false, reason: '앞 칸부터 차례로 받습니다 — 3번 칸', code: 'pass.order', params: { slot: 3 } });
    assert.equal(code(canClaimPass(p, 7, 'free', T)), 'pass.notReached', '점수가 안 닿은 칸은 점수를 말한다');
    const q = claimPass(claimPass(p, 2, 'paid', T).profile, 3, 'paid', T).profile;
    assert.deepEqual([q.pass!.paid, nextPassSlot(q.pass!, 'paid')], [[1, 2, 3, 4], 5]);
  });

  it('유료 전투 아이템 넷은 시즌마다 정해져 있다 — Lv3 · 4 · 4 · 5, 한 시즌에 같은 것이 없고 여섯 시즌이면 열여덟이 다 나온다 (결정 35)', () => {
    const four = (s: typeof S) => [4, 9, 14, 19].map((slot) => { const r = passRewardOf(s, slot, 'paid'); return r.kind === 'battleItem' ? r.item : ''; });
    assert.deepEqual(four(S), ['cheong-nang-seo', 'yeong-gi', 'cheong-gang-geom', 'jeok-to-ma']);
    const all = [2027, 2028, 2029, 2030, 2031, 2032, 2033, 2034].flatMap(seasonsOfYear);
    for (const s of all) {
      assert.deepEqual(four(s).map((id) => itemById.get(id)!.unlockLevel), [3, 4, 4, 5], s.id);
      assert.equal(new Set(four(s)).size, 4, s.id);
    }
    for (let i = 0; i + 6 <= all.length; i++) assert.equal(new Set(all.slice(i, i + 6).flatMap(four)).size, PASS_BATTLE_ITEMS.length);
    const p = withPass(big(), { points: full, boughtAt: T });
    assert.equal(claimPass({ ...p, pass: { ...p.pass!, paid: [1, 2, 3] } }, 4, 'paid', T).got.item, 'cheong-nang-seo');
  });
});

describe('사기', () => {
  it('금화 130 — 유료 길만 열린다(칸은 하나씩 받는다), 두 번은 못 산다', () => {
    const p = withPass(big(), { points: passSlotPoints(S, 7) });
    const q = buyPassWithGold(p, T);
    assert.equal(q.gold, p.gold - PASS_GOLD);
    assert.deepEqual([q.pass!.boughtAt, q.pass!.paid], [T, []]);
    assert.deepEqual(claimPass(q, 1, 'paid', T).profile.pass!.paid, [1]);
    assert.throws(() => buyPassWithGold(q, T), (e: { code?: string }) => e.code === 'pass.owned');
    assert.throws(() => buyPassWithGold({ ...p, gold: 129 }, T), (e: { code?: string }) => e.code === 'market.notEnoughGold');
    assert.throws(() => buyPassWithGold(p, S.closeAt), (e: { code?: string }) => e.code === 'pass.closed');
  });

  it('달러 — 주문한 시즌에만, 이미 있으면 거절(환불 대상), 닫히기 직전에는 주문을 안 받는다', () => {
    const pass = productById('pass')!;
    const p = withPass(big(), { points: 200 });
    const got = grantProduct(p, pass, T, { orderedAt: T });
    assert.ok(got.ok && got.profile.pass!.boughtAt === T && got.profile.pass!.paid.length === 0 && got.profile.gold === p.gold);
    assert.deepEqual(grantProduct(got.ok ? got.profile : p, pass, T, { orderedAt: T }), { ok: false, code: 'passOnce' });
    assert.deepEqual(grantProduct(p, pass, S.closeAt, { orderedAt: T }), { ok: false, code: 'passClosed' });
    const next = seasonById('2027-britain')!;
    assert.deepEqual(grantProduct(p, pass, next.openAt, { orderedAt: T }), { ok: false, code: 'passClosed' });
    assert.equal(canBuyProduct(p, pass, T).ok, true);
    const late = canBuyProduct(p, pass, S.closeAt - 60_000);
    assert.equal(!late.ok && late.code, 'pay.passClosing');
    const shut = canBuyProduct(p, pass, S.openAt - 1);
    assert.equal(!shut.ok && shut.code, 'pass.closed');
  });
});

describe('의상 해금 — 카드가 들어오는 자리', () => {
  it('시즌 중에만 · 옷이 있는 사람만 · 두 번 안 적는다', () => {
    const p = big();
    const a = gainCard(p, ERA.S[0]!, 1, T);
    assert.deepEqual(a.skins, { owned: { [ERA.S[0]!]: ['samguk'] } });
    assert.deepEqual(gainCard(a, ERA.S[0]!, 1, T).skins, a.skins);
    assert.equal(gainCard(p, ERA.S[0]!, 1, S.openAt - 1).skins, undefined);
    assert.equal(gainCard(p, ERA_ROSTERS[4].C[0]!, 1, T).skins, undefined, '명단 밖 C급');
    assert.equal(addCard(p, ERA.S[0]!).skins, undefined);
  });
  it('소스에서 addCard를 바로 부르는 곳은 gainCard 하나다 — 그 밖의 길은 의상이 안 열린다', () => {
    const calls: string[] = [];
    for (const pkg of ['meta', 'server-api', 'server']) {
      const dir = new URL(`../../${pkg}/src/`, import.meta.url);
      for (const f of readdirSync(dir, { recursive: true }) as string[]) {
        if (!f.endsWith('.ts')) continue;
        const src = readFileSync(new URL(f.replaceAll('\\', '/'), dir), 'utf8');
        for (const m of src.matchAll(/(?<!function )\baddCard\(/g)) calls.push(`${pkg}/${f}:${src.slice(0, m.index).split('\n').length}`);
      }
    }
    assert.equal(calls.length, 1, calls.join(' · '));
    assert.match(calls[0]!, /^meta\/profile\.ts/);
  });
});

describe('시즌 아이템 사기', () => {
  it('그 시즌에만 · 장터 레벨과 무관 · 하루 첫 승리 후보(진열대)에는 안 든다', () => {
    const p = city({ gold: 100 });
    const lv1 = { ...p, buildings: { ...p.buildings, market: 1 } };
    const x = SEASON_ITEMS.find((i) => i.season === 'samguk' && i.tier === 4)!;
    assert.equal(canBuyMarketItem(lv1, x.id, T).ok, true);
    assert.equal(applyBuyMarketItem(lv1, x.id, T).gold, 92);
    const off = canBuyMarketItem(lv1, x.id, S.closeAt);
    assert.equal(!off.ok && off.code, 'market.notSeason');
    assert.equal(seasonShelf(lv1, T).length, 4);
    assert.equal(seasonShelf(lv1, S.closeAt).length, 0);
    assert.ok(!shelfOf(big(), 0).some((i) => i.source === 'season'));
  });
});

describe('저장 · 장부', () => {
  it('되접기를 지나도 남는다(JSON 왕복) · 서버 소유다', () => {
    let p = withPass(big(), { points: full });
    p = buyPassWithGold(fight(p, { won: true, officers: HOST }), T);
    p = scorePassRaid(claimPass(claimPass(p, 1, 'free', T).profile, 1, 'paid', T).profile, { won: true, direct: true }, T);
    const back = migrateProfile(JSON.parse(JSON.stringify(p)))!;
    assert.deepEqual([back.pass, back.skins], [p.pass, p.skins]);
    assert.deepEqual(back.marketOwned, p.marketOwned, '시즌 아이템이 안 버려진다');
    for (const k of ['pass', 'skins'] as const) assert.ok(SERVER_OWNED_FIELDS.includes(k));
  });
  it('망가진 값은 다듬는다 · 걷은 지정권(`passTickets`)은 버린다', () => {
    const raw = { ...JSON.parse(JSON.stringify(big())), pass: { season: S.id, points: -5, free: [1, 1, 99, 'x'], paid: null }, passTickets: [{ season: S.id, grade: 'S' }], skins: { owned: { nobody: ['samguk'] } } };
    const back = migrateProfile(raw)!;
    assert.deepEqual([back.pass!.points, back.pass!.free, back.pass!.paid, 'passTickets' in back, back.skins], [0, [1], [], false, undefined]);
  });

  it('지급 대조 — 칸이 약속한 양 = 장부가 바꾼 양(모든 칸 · 두 길), 양이 다르면 알아본다', () => {
    const start = withPass(big({ grain: 0 }), { points: full, boughtAt: T });
    for (let slot = 1; slot <= PASS_SLOTS; slot++) {
      for (const track of ['free', 'paid'] as const) {
        const before = Array.from({ length: slot - 1 }, (_, i) => i + 1);
        const next = claimPass({ ...start, pass: { ...start.pass!, [track]: before } }, slot, track, T).profile;
        const delta = ledgerDelta(ledgerValues(start), ledgerValues(next)) ?? {};
        assert.equal(grantStatus(passGrantExpected(passRef(S.id, [slot], track), false)!, passGrantActual(delta)), 'ok', `${slot} ${track}`);
        assert.deepEqual(unexpectedIncreases(delta, ACTION_SOURCES['POST /pass/claim']!), []);
      }
    }
    const p = withPass(big(), { points: full });
    const b = buyPassWithGold(p, T);
    const delta = ledgerDelta(ledgerValues(p), ledgerValues(b))!;
    const want = passGrantExpected(passRef(S.id, [], 'paid'), true)!;
    assert.equal(grantStatus(want, passGrantActual(delta)), 'ok');
    assert.equal(grantStatus(want, passGrantActual({ ...delta, materials: 99 })), 'mismatch');
    assert.deepEqual(unexpectedIncreases(delta, ACTION_SOURCES['POST /pass/buy']!), []);
    assert.equal(passGrantExpected('pass:엉뚱:1:free', false), null);
  });
});

describe('시즌이 닫힌 뒤 — 못 받은 유료 칸은 우편으로 (결정 35)', () => {
  const after = S.closeAt + 1;
  const paid = (p: PlayerProfile, over: Partial<PassState> = {}): PlayerProfile => withPass(p, { points: full, boughtAt: T, ...over });

  it('안 샀거나 아직 안 닫혔으면 아무 일도 없다', () => {
    assert.equal(closePass(paid(big()), S.closeAt - 1), null);
    assert.equal(closePass(withPass(big(), { points: full }), after), null);
  });

  it('우편 셋(장수 · 아이템 · 물자) — 다 받으면 시즌 안에 다 받은 것과 같다', () => {
    const rich = { ...big(), grain: 0 };
    let inTime = paid(rich);
    for (let slot = 1; slot <= PASS_SLOTS; slot++) inTime = claimPass(inTime, slot, 'paid', T).profile;
    const r = closePass(paid(rich), after)!;
    assert.equal(r.mails.length, 3);
    let late = r.profile;
    r.mails.forEach((rewards, i) => {
      const mail: Mail = { id: i + 1, sentAt: after, expiresAt: after + DAY, targetUid: null, title: { ko: '' }, body: { ko: '' }, rewards, revokedAt: null };
      const got = claimMail(late, mail, after);
      assert.ok(got.ok, JSON.stringify(got));
      late = got.profile;
    });
    assert.deepEqual(ledgerValues(late), ledgerValues(inTime));
  });

  it('닿지 않은 칸 · 이미 받은 칸은 안 보낸다 · 두 번은 없다 · 되접기를 지나도', () => {
    const p = paid(big(), { points: passSlotPoints(S, 3), paid: [1, 2] });
    const r = closePass(p, after)!;
    assert.deepEqual(r.mails, [[{ kind: 'materials', delta: 2 }]]);
    const back = migrateProfile(JSON.parse(JSON.stringify(r.profile)))!;
    assert.equal(back.pass!.closed, true);
    assert.equal(closePass(back, after), null);
  });

  it('마무리 전에는 새 시즌의 점수가 지난 패스를 덮지 않는다', () => {
    const next = seasonById('2027-britain')!;
    const p = paid(big());
    assert.equal(fight(p, { at: next.openAt + 1 }), p);
    assert.equal(fight(closePass(p, next.openAt)!.profile, { at: next.openAt + 1 }).pass!.season, next.id);
  });
});
