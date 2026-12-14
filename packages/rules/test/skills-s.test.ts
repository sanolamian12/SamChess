/**
 * S급 고유기술 30종 회귀 테스트 (GDD §4.4, §12 A1~B7)
 *
 * 대부분은 Effect DSL로 접혔지만, **엔진 훅이 붙은 것**들이 진짜 위험 지점이다 —
 * 봉인·전향·즉사·반격·오라·지연 발동. 여기서는 그 훅들을 집중해서 본다.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { UNIQUE_SKILLS, officerById } from '@samchess/data';
import { advanceTime, apply, legalMovesFor, legalTargetsFor, validate } from '../src/battle.ts';
import { aurasOn, effectiveAt, findStatus, forecastAttack, uniqueSkillCost } from '../src/state.ts';
import { FORMULA, type BattleState, type UnitId, type Vec2 } from '../src/types.ts';
import { eventsFor, toWire } from '../src/wire.ts';
import { R, T, U, battle, castSkill, giveControl, place, running } from './fixtures.ts';

function holderOf(skillName: string): string {
  const skill = UNIQUE_SKILLS.find((k) => k.name === skillName);
  if (!skill?.holders.length) throw new Error(`보유자를 찾을 수 없다: ${skillName}`);
  return skill.holders[0]!;
}

/** 스킬 보유자를 P1-Rock에 세우고 SP를 채운 뒤 제어권을 준다. */
function ready(skillName: string, at: Record<string, Vec2> = {}, opts: { p2King?: string } = {}): BattleState {
  const holder = holderOf(skillName);
  const s = battle(1, {
    P1: [R('yu-bi', 'King'), R(holder, 'Rock'), R('jo-sik', 'Pawn')],
    P2: [R(opts.p2King ?? 'jo-jo', 'King'), R('jang-hap', 'Bishop'), R('heon-je', 'Queen')],
  });
  const t = structuredClone(giveControl(place(s, {
    'P1-King': { x: 3, y: 3 },
    'P1-Rock': { x: 10, y: 10 },
    'P1-Pawn': { x: 10, y: 11 },
    'P2-King': { x: 20, y: 2 },
    'P2-Bishop': { x: 11, y: 11 },
    'P2-Queen': { x: 21, y: 2 },
    ...at,
  }), U('P1-Rock')));
  t.sp = { P1: 15, P2: 15 };
  return t;
}

/**
 * 시전한다 — **지연이 걸린 기술이면 발동 시점까지 밀어 준다**(`castSkill`).
 * 이 파일의 회귀는 「효과가 무엇을 하는가」를 보므로 지연을 몰라도 되게 감싼다.
 * 지연 자체는 `skills-delay.test.ts`가 본다.
 */
const cast = (s: BattleState, target?: UnitId | Vec2) => castSkill(s, 'P1', target);

/** 시간만 흘린다 (제어권 없이). */
function elapse(s: BattleState, dt: number): BattleState {
  const t = structuredClone(s);
  t.phase = 'running';
  t.activeUnit = null;
  t.activeTurn = null;
  for (const u of Object.values(t.units)) u.wt = dt;
  return advanceTime(t).state;
}

// ── 오라 (A1) ──────────────────────────────────────────────────

test('단기도강(허저) — 반경 1칸 아군이 데미지 절반, 벗어나면 즉시 풀린다', () => {
  // 허저를 Rock에, 보호받을 조식(Pawn)을 인접에 둔다
  let s = ready('단기도강', { 'P1-Pawn': { x: 11, y: 10 }, 'P2-Bishop': { x: 12, y: 10 } });
  s = cast(s).state;
  assert.equal(s.units[U('P1-Rock')]!.statuses[0]!.status, 'auraIncomingHalf');

  // 장합(Bishop, 직교 1칸)이 조식을 친다 → AT 2가 절반
  s = apply(s, 'P1', { t: 'endTurn' }).state;
  s.sp.P2 = 14;   // 상한(15)이면 SP MAX 버프(AT +1, GDD §3.11)가 붙는다 — 이 검사는 감쇠만 본다
  const near = apply(giveControl(s, U('P2-Bishop')), 'P2', { t: 'attack', targets: [U('P1-Pawn')] });
  const hitNear = near.events.find((e) => e.e === 'attacked')!;
  assert.equal(hitNear.damage, hitNear.critical ? 2 : 1, '반경 안이라 절반');

  // 조식을 허저에게서 멀리 떼면 보호가 사라진다 — 오라는 매 순간 다시 잰다
  const far = structuredClone(s);
  far.units[U('P1-Pawn')]!.pos = { x: 20, y: 10 };
  far.units[U('P2-Bishop')]!.pos = { x: 21, y: 10 };
  const hitFar = apply(giveControl(far, U('P2-Bishop')), 'P2', { t: 'attack', targets: [U('P1-Pawn')] })
    .events.find((e) => e.e === 'attacked')!;
  assert.equal(hitFar.damage, hitFar.critical ? 4 : 2, '반경 밖이라 온전히 맞는다');
});

test('인중여포(여포) — 반경 2칸 적의 공격력이 절반, 맵 어디든 1회 이동', () => {
  let s = ready('인중여포 마중적토', { 'P2-Bishop': { x: 11, y: 10 } });
  s = cast(s).state;
  const statuses = s.units[U('P1-Rock')]!.statuses.map((x) => x.status).sort();
  assert.deepEqual(statuses, ['auraOutgoingHalf', 'freeMove']);

  // 자유이동 — Rock인데도 대각·원거리로 갈 수 있다
  const moved = apply(s, 'P1', { t: 'move', to: { x: 2, y: 13 } }).state;
  assert.deepEqual(moved.units[U('P1-Rock')]!.pos, { x: 2, y: 13 });

  // 여포 곁의 장합은 공격력이 절반 (제자리에서 확인)
  const t = apply(s, 'P1', { t: 'endTurn' }).state;
  const hit = apply(giveControl(t, U('P2-Bishop')), 'P2', { t: 'attack', targets: [U('P1-Rock')] })
    .events.find((e) => e.e === 'attacked')!;
  assert.equal(hit.damage, hit.critical ? 2 : 1);
});

test('인중여포의 자유이동은 딱 1회다 — 쓰고 나면 기물 마스크로 돌아온다', () => {
  let s = ready('인중여포 마중적토', { 'P2-Bishop': { x: 11, y: 10 } });
  s = cast(s).state;
  assert.equal(findStatus(s.units[U('P1-Rock')]!, 'freeMove')?.charges, 1);

  // 마스크 밖(대각선 먼 곳)으로 뛴다 → 횟수를 소모한다
  s = apply(s, 'P1', { t: 'move', to: { x: 2, y: 13 } }).state;
  assert.equal(findStatus(s.units[U('P1-Rock')]!, 'freeMove'), undefined, '1회로 끝난다');

  // 오라는 그대로 남는다 — 지속시간이 따로다 (time 290)
  assert.ok(findStatus(s.units[U('P1-Rock')]!, 'auraOutgoingHalf'), '오라는 그대로');

  // 다음 턴에는 Rock 마스크(십자 1~4칸)만 갈 수 있다
  const next = giveControl(apply(s, 'P1', { t: 'endTurn' }).state, U('P1-Rock'));
  const moves = legalMovesFor(next, U('P1-Rock'));
  assert.ok(moves.length > 0 && moves.length < 50, `맵 전체가 아니어야 한다 — ${moves.length}칸`);
  assert.ok(moves.every((p) => p.x === 2 || p.y === 13), '십자 이동만 남는다');
});

test('마스크 안으로 한 칸 움직이는 것은 자유이동을 쓰지 않는다', () => {
  let s = ready('인중여포 마중적토', { 'P2-Bishop': { x: 11, y: 10 } });
  s = cast(s).state;
  // Rock은 (10,10)에 있다. 십자 1칸은 원래 갈 수 있는 자리다.
  s = apply(s, 'P1', { t: 'move', to: { x: 10, y: 9 } }).state;
  assert.equal(findStatus(s.units[U('P1-Rock')]!, 'freeMove')?.charges, 1,
    '원래도 갈 수 있던 칸이라 횟수가 그대로다 — 안 그러면 한 칸 움직인 죄로 스킬을 날린다');
});

test('오라는 영향받는 쪽에 흔적이 없다 — aurasOn()이 그걸 알려 준다 (화면용)', () => {
  let s = ready('인중여포 마중적토', { 'P2-Bishop': { x: 11, y: 10 } });
  s = cast(s).state;

  // 반경 2칸 안의 적 — 상태 배열은 비어 있는데 오라는 걸려 있다
  assert.deepEqual(s.units[U('P2-Bishop')]!.statuses, []);
  const on = aurasOn(s, U('P2-Bishop'));
  assert.equal(on.length, 1);
  assert.equal(on[0]!.status, 'auraOutgoingHalf');
  assert.equal(on[0]!.source, U('P1-Rock'));
  assert.equal(on[0]!.kind, 'debuff', '적이 켠 오라라 당하는 쪽에는 디버프다');
  assert.equal(on[0]!.radius, 2);

  // 시전자 자신과, 반경 밖의 적에게는 걸리지 않는다
  assert.deepEqual(aurasOn(s, U('P1-Rock')), []);
  assert.deepEqual(aurasOn(s, U('P2-King')), [], '멀리 있는 적은 대상이 아니다');

  // 벗어나면 곧바로 풀린다 — 매 순간 다시 잰다 (GDD §12 A1)
  const away = structuredClone(s);
  away.units[U('P2-Bishop')]!.pos = { x: 20, y: 10 };
  assert.deepEqual(aurasOn(away, U('P2-Bishop')), []);
});

test('단기도강(허저) — 허저 자신도 받는 피해가 절반이다(설명 「자신 포함」, 2026-10-24)', () => {
  let s = ready('단기도강', { 'P2-Bishop': { x: 11, y: 10 } });
  s = cast(s).state;
  assert.deepEqual(aurasOn(s, U('P1-Rock')).map((a) => [a.status, a.kind]), [['auraIncomingHalf', 'buff']]);
  // 장합(Bishop, 직교 1칸)이 허저를 친다 → AT 2가 절반
  s = apply(s, 'P1', { t: 'endTurn' }).state;
  const hit = apply(giveControl(s, U('P2-Bishop')), 'P2', { t: 'attack', targets: [U('P1-Rock')] })
    .events.find((e) => e.e === 'attacked')!;
  assert.equal(hit.damage, hit.critical ? 2 : 1, '시전자도 반경 안(거리 0)이다');
});

test('인중여포(여포)의 반경은 여포 자신에게 안 걸린다 — 적에게 거는 반경이다', () => {
  let s = ready('인중여포 마중적토', {});
  s = cast(s).state;
  assert.deepEqual(aurasOn(s, U('P1-Rock')), []);
});

test('단기도강의 오라는 아군에게 버프로 잡힌다', () => {
  let s = ready('단기도강', { 'P1-Pawn': { x: 11, y: 10 } });
  s = cast(s).state;
  const on = aurasOn(s, U('P1-Pawn'));
  assert.equal(on.length, 1);
  assert.equal(on[0]!.kind, 'buff', '아군이 켠 오라라 이롭다');
  assert.equal(on[0]!.status, 'auraIncomingHalf');
});

// ── 반격 (A4) ──────────────────────────────────────────────────

test('변화무쌍(장합) — 피격 시 반격하되, 반격이 반격을 부르지 않는다', () => {
  // Bishop 공격 마스크는 직교 1칸이라 (11,10)에 세운다
  let s = ready('변화무쌍', { 'P2-Bishop': { x: 11, y: 10 } });
  s = cast(s).state;
  assert.equal(s.units[U('P1-Rock')]!.statuses[0]!.status, 'counterattack');

  s = apply(s, 'P1', { t: 'endTurn' }).state;
  const r = apply(giveControl(s, U('P2-Bishop')), 'P2', { t: 'attack', targets: [U('P1-Rock')] });
  const hits = r.events.filter((e) => e.e === 'attacked');
  assert.equal(hits.length, 2, '원공격 + 반격 1회');
  assert.equal(hits[0]!.target, U('P1-Rock'));
  assert.equal(hits[1]!.target, U('P2-Bishop'), '반격이 공격자에게 돌아간다');
});

test('반격은 사거리를 무시한다 — 원거리에서 맞아도 되받는다', () => {
  // 황충의 「백보천양」으로 맵 반대편에서 때린 뒤, 장합이 반격하는지 본다
  let s = ready('변화무쌍', { 'P1-Rock': { x: 10, y: 10 }, 'P2-Queen': { x: 10, y: 11 } });
  s = cast(s).state;
  s = apply(s, 'P1', { t: 'endTurn' }).state;

  // 헌제(Queen, 상하 1칸)가 인접해서 친다 → 반격 성립
  const r = apply(giveControl(s, U('P2-Queen')), 'P2', { t: 'attack', targets: [U('P1-Rock')] });
  assert.equal(r.events.filter((e) => e.e === 'attacked').length, 2);
});

// ── 사거리 무시 공격 (B1) ──────────────────────────────────────

test('백보천양(황충) — 맵 어디든 저격, 확정 크리티컬', () => {
  let s = ready('백보천양');
  s = cast(s).state;
  const statuses = s.units[U('P1-Rock')]!.statuses.map((x) => x.status).sort();
  assert.deepEqual(statuses, ['attackAnywhere', 'critical100']);

  // (10,10)에서 (20,2)의 조조까지 — 원래 Rock 대각 1칸으론 불가능한 거리
  const targets = legalTargetsFor(s, U('P1-Rock'));
  assert.equal(targets.length, 3, '살아있는 적 전원이 후보');
  const r = apply(s, 'P1', { t: 'attack', targets: [U('P2-King')] });
  const hit = r.events.find((e) => e.e === 'attacked')!;
  assert.equal(hit.critical, true);
  assert.equal(hit.damage, 4);
});

// ── 데미지 대신받기 (B4) ───────────────────────────────────────

// 주유(P1-Rock, 대각 공격) · 짝 조식(P1-Pawn)은 대각 아래 · 장합(P2-Bishop, 직교 공격)은 대각 위 — 2026-11-10 기획자
const bondReady = (): BattleState => ready('고육지책', { 'P1-Pawn': { x: 11, y: 11 }, 'P2-Bishop': { x: 9, y: 9 } });
const JY = U('P1-Rock');
const PARTNER = U('P1-Pawn');

test('고육지책(주유) — 짝을 지정하면 주유는 짝도 칠 수 있다(적과 함께 후보 — 고르는 것은 화면의 물음) · 자기 자신은 짝이 못 된다', () => {
  const s0 = bondReady();
  assert.ok(legalTargetsFor(s0, JY).includes(U('P2-Bishop')), '시전 전에는 곁의 적을 친다');
  assert.equal(validate(s0, 'P1', { t: 'castUniqueSkill', target: JY }).ok, false, '자기 자신은 짝이 못 된다');
  const s = cast(s0, PARTNER).state;
  assert.equal(findStatus(s.units[JY]!, 'bitterBond')?.sourceUnit, PARTNER);
  assert.equal(findStatus(s.units[PARTNER]!, 'bitterPartner')?.sourceUnit, JY);
  assert.deepEqual([...legalTargetsFor(giveControl(s, JY), JY)].sort(), [PARTNER, U('P2-Bishop')].sort(), '짝과 곁의 장합 둘 다 후보');
  // 짝은 거리와 상관없이 칠 수 있다(2026-11-10 기획자)
  const far = structuredClone(s);
  far.units[PARTNER]!.pos = { x: 22, y: 3 };
  assert.ok(legalTargetsFor(giveControl(far, JY), JY).includes(PARTNER), '멀리 떨어진 짝도 후보');
});

test('고육지책 — 짝을 치면 평타 한 대(크리 · 반격 · 난수 없음), 맞은 짝은 1일 동안 크리 100% · 적의 공격 대상 안 됨', () => {
  let s = giveControl(cast(bondReady(), PARTNER).state, JY);
  s.units[JY]!.statuses.push({ status: 'critical100', origin: 'skill' });   // 주유가 크리 확정이어도 짝에게는 평타다
  s.units[PARTNER]!.statuses.push({ status: 'counterattack', origin: 'skill' });   // 짝이 반격 상태여도 주유를 되치지 않는다
  const cursor = s.rngCursor;
  const hp = s.units[PARTNER]!.hp;
  const jyHp = s.units[JY]!.hp;
  const r = apply(s, 'P1', { t: 'attack', targets: [PARTNER] });
  const hit = r.events.find((e) => e.e === 'attacked')!;
  assert.equal(hit.critical, false, '평타');
  assert.equal(hit.target, PARTNER);
  assert.equal(r.state.units[PARTNER]!.hp, hp - hit.damage);
  assert.equal(r.state.units[JY]!.hp, jyHp, '반격이 없다');
  assert.equal(r.state.rngCursor, cursor, '난수를 안 쓴다');
  const p = r.state.units[PARTNER]!;
  assert.equal(findStatus(p, 'critical100')?.expiresAt, s.time + 100);
  assert.equal(findStatus(p, 'untargetable')?.expiresAt, s.time + 100);

  // 곁에 온 적도 짝을 못 노린다 — 1일이 지나면 다시 노린다
  const foe = structuredClone(r.state);
  foe.units[U('P2-Bishop')]!.pos = { x: 12, y: 11 };
  assert.ok(!legalTargetsFor(giveControl(foe, U('P2-Bishop')), U('P2-Bishop')).includes(PARTNER), '1일 동안 지정 불가');
  const later = elapse(foe, 100);
  assert.ok(legalTargetsFor(giveControl(later, U('P2-Bishop')), U('P2-Bishop')).includes(PARTNER), '1일이 지나면 풀린다');
});

test('고육지책 — 주유가 짝을 쓰러뜨릴 수 있다 · 그 뒤엔 짝이 후보에서 빠진다 · 주유가 쓰러져도 걸린 1일은 남는다', () => {
  const s = giveControl(cast(bondReady(), PARTNER).state, JY);
  const weak = structuredClone(s);
  weak.units[PARTNER]!.hp = 1;
  const killed = apply(weak, 'P1', { t: 'attack', targets: [PARTNER] }).state;
  assert.equal(killed.units[PARTNER]!.alive, false, '주유가 짝을 쓰러뜨릴 수 있다');
  assert.deepEqual(legalTargetsFor(giveControl(killed, JY), JY), [U('P2-Bishop')], '짝이 쓰러지면 적만');

  const hit = apply(s, 'P1', { t: 'attack', targets: [PARTNER] }).state;
  const gone = structuredClone(hit);
  gone.units[JY]!.alive = false;
  gone.units[JY]!.hp = 0;
  assert.ok(findStatus(gone.units[PARTNER]!, 'untargetable'), '주유가 쓰러져도 걸린 1일은 그대로');
  const after = elapse(gone, 100);
  assert.equal(findStatus(after.units[PARTNER]!, 'untargetable'), undefined, '1일이 지나면 풀리고 다시 걸 사람이 없다');
});

// ── AT 누적 (B5) ───────────────────────────────────────────────

test('구벌중원(강유) — 공격마다 AT +1, 최대 +9', () => {
  let s = ready('구벌중원', { 'P2-Bishop': { x: 11, y: 11 } });
  const baseAt = s.units[U('P1-Rock')]!.at;
  s = cast(s).state;
  assert.equal(effectiveAt(s.units[U('P1-Rock')]!), baseAt, '시전 직후엔 그대로');

  // 12번 때려도 +9에서 멈춘다
  for (let i = 0; i < 12; i++) {
    const t = structuredClone(giveControl(s, U('P1-Rock')));
    t.units[U('P2-Bishop')]!.hp = 99;
    t.units[U('P2-Bishop')]!.maxHp = 99;
    s = apply(t, 'P1', { t: 'attack', targets: [U('P2-Bishop')] }).state;
  }
  assert.equal(effectiveAt(s.units[U('P1-Rock')]!), baseAt + 9);
});

// ── 광역 공격 (장료지제) ───────────────────────────────────────

test('장료지제(장료) — 즉시 전 적군을 한 번씩, 무적 대상에게도 들어간다', () => {
  let s = ready('장료지제');
  const t = structuredClone(s);
  // 헌제가 「황제옹립」으로 무적이어도 광역은 통과한다 (GDD §12 A2)
  t.units[U('P2-Queen')]!.statuses.push({ status: 'untargetable', expiresAt: 9999 });

  const r = cast(t);
  const hits = r.events.filter((e) => e.e === 'attacked');
  assert.equal(hits.length, 3, '적 3명 전부');
  assert.ok(hits.some((h) => h.target === U('P2-Queen')), '무적이어도 맞는다');
  // 정산 순서는 WT 오름차순으로 결정적이어야 한다
  const order = hits.map((h) => t.units[h.target]!.wt);
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
});

// ── 즉사 (A5) ──────────────────────────────────────────────────

test('온주참화웅(관우) — 첫 대상은 즉사, King이면 그대로 승리다 (A5, 2026-10-16 개정)', () => {
  let s = ready('온주참화웅', { 'P2-Bishop': { x: 11, y: 11 } });
  s = cast(s).state;
  assert.equal(s.units[U('P1-Rock')]!.statuses[0]!.status, 'instantKillNext');

  // King도 즉사한다 — King이 쓰러지면 그 자리에서 승부가 난다
  const onKing = structuredClone(s);
  onKing.units[U('P2-King')]!.pos = { x: 11, y: 9 };
  onKing.units[U('P2-King')]!.hp = 99;
  onKing.units[U('P2-King')]!.maxHp = 99;
  const fc = forecastAttack(onKing, U('P1-Rock'), U('P2-King'));
  assert.equal(fc?.execute, true, '확인창도 즉사로 보여 준다');
  const kr = apply(onKing, 'P1', { t: 'attack', targets: [U('P2-King')] });
  assert.equal(kr.state.units[U('P2-King')]!.alive, false, 'King도 즉사한다');
  assert.equal(kr.state.winner, 'P1');
  assert.equal(kr.state.outcome, 'kingDown');

  // 일반 유닛은 HP가 얼마든 즉사
  const tough = structuredClone(s);
  tough.units[U('P2-Bishop')]!.hp = 99;
  tough.units[U('P2-Bishop')]!.maxHp = 99;
  const r = apply(tough, 'P1', { t: 'attack', targets: [U('P2-Bishop')] });
  assert.equal(r.state.units[U('P2-Bishop')]!.alive, false);
  assert.equal(r.state.units[U('P1-Rock')]!.statuses.length, 0, '1회 쓰면 사라진다');
});

// ── 전향 (B7 / A5) ─────────────────────────────────────────────

test('삼고초려(유비) — 3회 때린 적을 게임 끝까지 조종한다 (「초선」의 영구판)', () => {
  let s = battle(1, {
    P1: [R('gwan-u', 'King'), R('yu-bi', 'Rock'), R('jo-sik', 'Pawn')],
    P2: [R('jo-jo', 'King'), R('jang-hap', 'Bishop'), R('heon-je', 'Queen')],
  });
  s = structuredClone(giveControl(place(s, {
    'P1-Rock': { x: 10, y: 10 }, 'P2-Bishop': { x: 11, y: 11 },
    'P1-King': { x: 3, y: 3 }, 'P1-Pawn': { x: 3, y: 4 },
    'P2-King': { x: 20, y: 2 }, 'P2-Queen': { x: 21, y: 2 },
  }), U('P1-Rock')));
  s.sp = { P1: 15, P2: 15 };
  s.units[U('P2-Bishop')]!.hp = 99;
  s.units[U('P2-Bishop')]!.maxHp = 99;

  s = cast(s).state;
  assert.equal(s.units[U('P1-Rock')]!.statuses[0]!.status, 'convertOnHit');

  for (let i = 1; i <= 3; i++) {
    s = apply(giveControl(s, U('P1-Rock')), 'P1', { t: 'attack', targets: [U('P2-Bishop')] }).state;
    if (i < 3) {
      assert.equal(s.units[U('P2-Bishop')]!.control, undefined, `${i}회차에는 아직`);
      assert.equal(s.units[U('P2-Bishop')]!.statuses.find((x) => x.status === 'convertProgress')?.magnitude, i);
    }
  }

  const puppet = s.units[U('P2-Bishop')]!;
  assert.deepEqual(puppet.control, { by: U('P1-Rock'), mode: 'moveAndAttack', uses: null, origin: 'skill' });
  assert.equal(puppet.side, 'P2', '진영은 그대로 — 지휘권만 넘어간다');
  assert.equal(puppet.statuses.length, 0, '표식은 사라진다');

  // 이제 옛 아군을 공격 대상으로 삼고, 지시는 P1이 내린다
  const now = place(giveControl(s, U('P2-Bishop')), { 'P2-Bishop': { x: 21, y: 3 } });
  assert.deepEqual(legalTargetsFor(now, U('P2-Bishop')), [U('P2-Queen')]);
  assert.equal(validate(now, 'P1', { t: 'attack', targets: [U('P2-Queen')] }).ok, true, 'P1이 지시한다');
  assert.equal(validate(now, 'P2', { t: 'attack', targets: [U('P2-Queen')] }).ok, false, '원래 주인은 못 쓴다');

  // 「초선」과 달리 턴을 써도 풀리지 않는다
  const after = apply(now, 'P1', { t: 'endTurn' }).state;
  assert.deepEqual(after.units[U('P2-Bishop')]!.control, { by: U('P1-Rock'), mode: 'moveAndAttack', uses: null, origin: 'skill' });
});

test('삼고초려는 King에게도 통한다 — 조종당한 King은 살아 있어 승부는 안 난다 (A5, 2026-10-16 개정)', () => {
  let s = battle(1, {
    P1: [R('gwan-u', 'King'), R('yu-bi', 'Rock'), R('jo-sik', 'Pawn')],
    P2: [R('jo-jo', 'King'), R('jang-hap', 'Bishop'), R('heon-je', 'Queen')],
  });
  s = structuredClone(giveControl(place(s, {
    'P1-Rock': { x: 10, y: 10 }, 'P2-King': { x: 11, y: 11 },
    'P1-King': { x: 3, y: 3 }, 'P1-Pawn': { x: 3, y: 4 },
    'P2-Bishop': { x: 20, y: 2 }, 'P2-Queen': { x: 21, y: 2 },
  }), U('P1-Rock')));
  s.sp = { P1: 15, P2: 15 };
  s.units[U('P2-King')]!.hp = 99;
  s.units[U('P2-King')]!.maxHp = 99;
  s = cast(s).state;

  for (let i = 1; i <= 3; i++) {
    s = apply(giveControl(s, U('P1-Rock')), 'P1', { t: 'attack', targets: [U('P2-King')] }).state;
  }
  const king = s.units[U('P2-King')]!;
  assert.deepEqual(king.control, { by: U('P1-Rock'), mode: 'moveAndAttack', uses: null, origin: 'skill' });
  assert.equal(king.side, 'P2', '소속은 그대로');
  assert.ok(king.alive);
  assert.equal(s.winner, null, 'King이 살아 있으므로 승부는 나지 않는다');

  // 조종당한 King은 P1이 지시하고, 옛 아군을 친다
  const now = place(giveControl(s, U('P2-King')), { 'P2-King': { x: 20, y: 3 } });
  assert.ok(legalTargetsFor(now, U('P2-King')).includes(U('P2-Bishop')));
  assert.equal(validate(now, 'P1', { t: 'attack', targets: [U('P2-Bishop')] }).ok, true, 'P1이 지시한다');
  assert.equal(validate(now, 'P2', { t: 'attack', targets: [U('P2-Bishop')] }).ok, false, '원래 주인은 못 쓴다');
});

test('삼고초려 — 적이 King만 남았는데 그 King이 넘어오면 그 자리에서 이긴다 (2026-11-10 기획자)', () => {
  const base = (): BattleState => {
    let s = battle(1, {
      P1: [R('gwan-u', 'King'), R('yu-bi', 'Rock'), R('jo-sik', 'Pawn')],
      P2: [R('jo-jo', 'King'), R('jang-hap', 'Bishop'), R('heon-je', 'Queen')],
    });
    s = structuredClone(giveControl(place(s, {
      'P1-Rock': { x: 10, y: 10 }, 'P2-King': { x: 11, y: 11 },
      'P1-King': { x: 3, y: 3 }, 'P1-Pawn': { x: 3, y: 4 },
      'P2-Bishop': { x: 20, y: 2 }, 'P2-Queen': { x: 21, y: 2 },
    }), U('P1-Rock')));
    s.sp = { P1: 15, P2: 15 };
    s.units[U('P2-King')]!.hp = 99;
    s.units[U('P2-King')]!.maxHp = 99;
    return cast(s).state;
  };
  const convert = (s: BattleState): BattleState => {
    for (let i = 1; i <= 3 && s.phase !== 'finished'; i++) {
      s = apply(giveControl(s, U('P1-Rock')), 'P1', { t: 'attack', targets: [U('P2-King')] }).state;
    }
    return s;
  };

  // King만 남았다 — 넘어오는 순간 끝
  const alone = base();
  alone.units[U('P2-Bishop')]!.alive = false;
  alone.units[U('P2-Queen')]!.alive = false;
  const won = convert(alone);
  assert.equal(won.winner, 'P1');
  assert.equal(won.outcome, 'kingDown');
  assert.ok(won.units[U('P2-King')]!.alive, 'King은 쓰러진 게 아니라 넘어왔다');

  // 다른 장수가 남아 있으면 이어 간다 — 그 장수가 쓰러지는 순간 끝난다
  const going = convert(base());
  assert.equal(going.winner, null);
  going.units[U('P2-Queen')]!.alive = false;
  const after = structuredClone(going);
  after.units[U('P2-Bishop')]!.hp = 1;
  after.units[U('P1-Pawn')]!.pos = { x: 20, y: 4 };
  const last = apply(giveControl(after, U('P1-Pawn')), 'P1', { t: 'attack', targets: [U('P2-Bishop')] }).state;
  assert.equal(last.units[U('P2-Bishop')]!.alive, false);
  assert.equal(last.winner, 'P1');
  assert.equal(last.outcome, 'kingDown');
});

// ── 봉인 (영웅론, 2026-09-25 — 옛 「화용도」 부활을 갈아 끼웠다) ──────────

/** 조조를 P1-Rock에, 관우를 P2 King에 둔다 — 관우의 「온주참화웅」은 시전 지연(30)이 있다. */
const readySeal = (): BattleState => ready('영웅론', {}, { p2King: 'gwan-u' });

test('영웅론(조조) — 지정한 적은 게임이 끝날 때까지 고유기술을 못 쓴다', () => {
  const r = cast(readySeal(), U('P2-Bishop'));
  const hap = r.state.units[U('P2-Bishop')]!;
  assert.ok(findStatus(hap, 'skillSealed'), '봉인이 걸린다');
  assert.equal(findStatus(hap, 'skillSealed')!.expiresAt, undefined, '만료가 없다 — 게임 끝까지');
  assert.equal(hap.uniqueSkillUses, 1, '횟수는 건드리지 않는다');

  const t = giveControl(r.state, U('P2-Bishop'));
  const v = validate(t, 'P2', { t: 'castUniqueSkill' });
  assert.equal(v.ok, false);
  assert.match(v.ok ? '' : v.reason, /봉인/);

  // 「차동풍」으로 횟수를 더 받아도 막힌다 — 봉인은 횟수가 아니라 상태다
  t.units[U('P2-Bishop')]!.uniqueSkillUses = 2;
  assert.equal(validate(t, 'P2', { t: 'castUniqueSkill' }).ok, false);
});

test('영웅론 — 고유기술이 남은 적만 겨눈다 (이미 쓴 적 · 이미 봉인된 적 · 아군은 안 된다)', () => {
  const s = readySeal();
  const aim = (st: BattleState, id: string): boolean =>
    validate(st, 'P1', { t: 'castUniqueSkill', target: U(id) }).ok;

  assert.equal(aim(s, 'P2-Bishop'), true, '아직 안 쓴 적');
  assert.equal(aim(s, 'P1-Pawn'), false, '아군은 대상이 아니다');

  const used = structuredClone(s);
  used.units[U('P2-Bishop')]!.uniqueSkillUses = 0;
  assert.equal(aim(used, 'P2-Bishop'), false, '이미 쓴 적 — 봉인해도 아무 일이 없다');

  const sealed = cast(s, U('P2-Bishop')).state;
  const again = giveControl(sealed, U('P1-Rock'));
  again.units[U('P1-Rock')]!.uniqueSkillUses = 1;
  assert.equal(aim(again, 'P2-Bishop'), false, '이미 봉인된 적');
  assert.equal(aim(again, 'P2-Queen'), true, '다른 적은 여전히 된다');
});

test('영웅론 — 시전 중인 적은 횟수가 0이어도 겨눌 수 있고, 그 시전은 무산된다', () => {
  // 관우가 먼저 「온주참화웅」을 건다 — 턴이 끝나고 0.3일 뒤에 발동할 참이다
  let s = readySeal();
  s = apply(giveControl(s, U('P2-King')), 'P2', { t: 'castUniqueSkill' }).state;
  const gw = s.units[U('P2-King')]!;
  assert.equal(gw.casting, 'on-ju-cham-hwa-ung');
  assert.equal(gw.uniqueSkillUses, 0);
  const spAfterCast = s.sp.P2;

  // 그 사이 조조가 관우를 봉인한다
  const r = apply(giveControl(s, U('P1-Rock')), 'P1', { t: 'castUniqueSkill', target: U('P2-King') });
  const after = r.state.units[U('P2-King')]!;
  assert.equal(after.casting, undefined, '시전이 무산된다');
  assert.ok(findStatus(after, 'skillSealed'));
  const fizzled = r.events.find((e) => e.e === 'uniqueSkillFizzled');
  assert.deepEqual(fizzled, { e: 'uniqueSkillFizzled', unit: U('P2-King'), skill: 'on-ju-cham-hwa-ung', cause: 'sealed' });
  assert.equal(r.state.sp.P2, spAfterCast, 'SP는 돌려주지 않는다(쓰러져 무산될 때와 같다)');

  // 관우의 차례가 와도 발동하지 않는다
  const next = advanceTime(apply(r.state, 'P1', { t: 'endTurn' }).state);
  assert.ok(!next.events.some((e) => e.e === 'uniqueSkillResolved'));
  assert.equal(findStatus(next.state.units[U('P2-King')]!, 'instantKillNext'), undefined);
});

// ── 지연 발동 (유언계책) ───────────────────────────────────────

/** 곽가(P1-Rock)를 장합(P2-Bishop)이 쓰러뜨린다 */
function killGwakGa(s: BattleState) {
  const t = structuredClone(s);
  t.units[U('P1-Rock')]!.hp = 1;
  t.units[U('P2-Bishop')]!.pos = { x: 11, y: 10 };
  return apply(giveControl(t, U('P2-Bishop')), 'P2', { t: 'attack', targets: [U('P1-Rock')] });
}

test('유언계책(곽가) — 지정한 적에게 표식, 곽가가 쓰러지고 time 290 뒤에 그 적이 죽는다', () => {
  const s0 = ready('유언계책');
  assert.equal(validate(s0, 'P1', { t: 'castUniqueSkill' }).ok, false, '대상을 골라야 한다');
  assert.equal(validate(s0, 'P1', { t: 'castUniqueSkill', target: U('P2-King') }).ok, false, '군주는 못 고른다');

  const s = cast(s0, U('P2-Queen')).state;
  assert.ok(findStatus(s.units[U('P1-Rock')]!, 'deathCurse'), '곽가 쪽 — 썼다는 것은 양쪽이 안다');
  assert.equal(findStatus(s.units[U('P2-Queen')]!, 'deathMark')?.sourceUnit, U('P1-Rock'), '표식은 고른 적에게');

  const dead = killGwakGa(s);
  assert.equal(dead.state.units[U('P1-Rock')]!.alive, false);
  assert.deepEqual(dead.state.pending.map((p) => [p.target, p.at]), [[U('P2-Queen'), dead.state.time - 1 + 290]]);

  const early = elapse(dead.state, 100);
  assert.equal(early.units[U('P2-Queen')]!.alive, true, '290이 지나기 전에는 안 죽는다');

  const late = elapse(dead.state, 400);
  assert.equal(late.units[U('P2-Queen')]!.alive, false, '표식 붙은 적이 죽는다');
  assert.equal(late.units[U('P2-Bishop')]!.alive, true, '다른 적은 그대로');
  assert.equal(late.pending.length, 0, '예약은 소진된다');
});

test('유언계책 — 표식 붙은 적이 곽가보다 먼저 죽으면 버린 것이다', () => {
  const s = structuredClone(cast(ready('유언계책'), U('P2-Queen')).state);
  s.units[U('P2-Queen')]!.alive = false;
  s.units[U('P2-Queen')]!.hp = 0;
  assert.equal(killGwakGa(s).state.pending.length, 0);
});

test('유언계책 — 삼고초려로 우리가 조종 중인 적도 소속은 적이라 그대로 죽는다', () => {
  const s = structuredClone(cast(ready('유언계책'), U('P2-Queen')).state);
  s.units[U('P2-Queen')]!.control = { by: U('P1-King'), mode: 'moveAndAttack', uses: null, origin: 'skill' };
  const late = elapse(killGwakGa(s).state, 400);
  assert.equal(late.units[U('P2-Queen')]!.alive, false);
});

test('유언계책 — 차동풍으로 두 번 쓰면 표식이 둘이고 둘 다 죽는다. 같은 적은 두 번 못 고른다', () => {
  const once = structuredClone(cast(ready('유언계책'), U('P2-Queen')).state);
  const again = giveControl(once, U('P1-Rock'));
  again.units[U('P1-Rock')]!.uniqueSkillUses = 1;     // 차동풍이 돌려준 것
  again.sp.P1 = 15;
  assert.equal(validate(again, 'P1', { t: 'castUniqueSkill', target: U('P2-Queen') }).ok, false, '이미 표식');
  const twice = cast(again, U('P2-Bishop')).state;

  const late = elapse(killGwakGa(twice).state, 400);
  assert.equal(late.units[U('P2-Queen')]!.alive, false);
  assert.equal(late.units[U('P2-Bishop')]!.alive, false);
  assert.equal(late.units[U('P2-King')]!.alive, true);
});

test('유언계책 — 소패왕전이 먼저 서 있으면 묶인 적은 못 고르고, 표식이 먼저면 막지 않는다', () => {
  // 적 장합이 누군가와 일기토 중(태사자 본인이든 태사자가 지목한 쪽이든 `mustTarget`이 붙는다)
  const duel = structuredClone(ready('유언계책'));
  duel.units[U('P2-Bishop')]!.statuses.push({ status: 'mustTarget', sourceUnit: U('P1-Pawn'), origin: 'skill' });
  assert.equal(validate(duel, 'P1', { t: 'castUniqueSkill', target: U('P2-Bishop') }).ok, false);
  assert.equal(validate(duel, 'P1', { t: 'castUniqueSkill', target: U('P2-Queen') }).ok, true);

  // 순서가 반대 — 표식이 먼저 붙고 그 뒤에 일기토가 서도 곽가가 쓰러지면 죽는다
  const marked = structuredClone(cast(ready('유언계책'), U('P2-Queen')).state);
  marked.units[U('P2-Queen')]!.statuses.push({ status: 'mustTarget', sourceUnit: U('P1-Pawn'), origin: 'skill' });
  marked.units[U('P1-Pawn')]!.statuses.push({ status: 'mustTarget', sourceUnit: U('P2-Queen'), origin: 'skill' });
  const late = elapse(killGwakGa(marked).state, 400);
  assert.equal(late.units[U('P2-Queen')]!.alive, false);
  assert.equal(findStatus(late.units[U('P1-Pawn')]!, 'mustTarget'), undefined, '짝이 죽으면 일기토가 풀린다');
});

test('유언계책 — 표식은 표식 붙은 쪽의 전선에서 떼어진다 (상태 · 예약 · 이벤트)', () => {
  const r = cast(ready('유언계책'), U('P2-Queen'));
  const mine = toWire(r.state, 'P1');
  const theirs = toWire(r.state, 'P2');
  assert.ok(findStatus(mine.units[U('P2-Queen')]!, 'deathMark'), '곽가 편은 본다');
  assert.equal(findStatus(theirs.units[U('P2-Queen')]!, 'deathMark'), undefined, '상대는 못 본다');
  assert.ok(findStatus(theirs.units[U('P1-Rock')]!, 'deathCurse'), '썼다는 것은 상대도 안다');

  const evMine = eventsFor(r.state, r.events, 'P1');
  const evTheirs = eventsFor(r.state, r.events, 'P2');
  assert.deepEqual(evMine, r.events);
  assert.ok(!evTheirs.some((e) => e.e === 'statusApplied' && e.status === 'deathMark'));
  const castEv = evTheirs.find((e) => e.e === 'uniqueSkillCast');
  assert.ok(castEv && !('target' in castEv), '시전은 남고 겨눈 장수만 빠진다');

  const dead = killGwakGa(r.state).state;
  assert.equal(toWire(dead, 'P1').pending.length, 1);
  assert.equal(toWire(dead, 'P2').pending.length, 0, '쓰러진 뒤의 예약도 대상이 실려 있어 뗀다');
});

// ── 스크립트 2종 ───────────────────────────────────────────────

test('소패왕전(태사자) — 지정한 둘은 서로만 공격할 수 있다', () => {
  let s = ready('소패왕전', { 'P2-Bishop': { x: 11, y: 11 }, 'P2-Queen': { x: 9, y: 9 } });
  s = cast(s, U('P2-Bishop')).state;

  const taesa = s.units[U('P1-Rock')]!;
  const foe = s.units[U('P2-Bishop')]!;
  assert.equal(taesa.statuses.find((x) => x.status === 'mustTarget')?.sourceUnit, U('P2-Bishop'));
  assert.equal(foe.statuses.find((x) => x.status === 'mustTarget')?.sourceUnit, U('P1-Rock'));

  // 태사자는 다른 적을 겨눌 수 없다
  assert.deepEqual(legalTargetsFor(s, U('P1-Rock')), [U('P2-Bishop')]);

  // 짝이 쓰러지면 살아남은 쪽의 지정 강제가 풀린다 (2026-10-26 — 예전엔 남아 아무도 못 쳤다)
  const t = structuredClone(s);
  t.units[U('P2-Bishop')]!.hp = 1;
  t.units[U('P2-Queen')]!.pos = { x: 11, y: 11 };
  const won = apply(t, 'P1', { t: 'attack', targets: [U('P2-Bishop')] }).state;
  assert.equal(won.units[U('P2-Bishop')]!.alive, false);
  assert.equal(findStatus(won.units[U('P1-Rock')]!, 'mustTarget'), undefined);
  assert.ok(legalTargetsFor(won, U('P1-Rock')).includes(U('P2-Queen')), '다른 적을 다시 칠 수 있다');
});

test('차동풍(제갈량) — 써버린 아군 스킬만 되살리고, 본인은 영구 비활성화', () => {
  let s = ready('차동풍');
  const t = structuredClone(s);
  t.units[U('P1-King')]!.uniqueSkillUses = 0;   // 유비는 이미 썼다
  t.units[U('P1-Pawn')]!.uniqueSkillUses = 1;   // 조식은 아직 안 썼다

  const r = cast(t);
  assert.equal(r.state.units[U('P1-King')]!.uniqueSkillUses, 1, '써버린 스킬이 되살아난다');
  assert.equal(r.state.units[U('P1-Pawn')]!.uniqueSkillUses, 1, '안 쓴 쪽은 2회가 되지 않는다');
  assert.equal(r.state.units[U('P1-Rock')]!.uniqueSkillUses, 0, '제갈량 본인은 비활성화');
  assert.ok(r.events.some((e) => e.e === 'uniqueSkillRestored' && e.unit === U('P1-King')));

  // 다시 차례가 와도 본인은 못 쓴다
  const again = giveControl(r.state, U('P1-Rock'));
  assert.equal(validate(again, 'P1', { t: 'castUniqueSkill' }).ok, false);

  // 되살린 기술은 SP 0으로 다시 쓴다 (2026-11-25 기획자) — 안 쓴 쪽은 그대로 6
  assert.equal(uniqueSkillCost(r.state.units[U('P1-King')]!), 0, '되살린 기술은 공짜');
  assert.equal(uniqueSkillCost(r.state.units[U('P1-Pawn')]!), uniqueSkillCost(t.units[U('P1-Pawn')]!), '안 쓴 쪽은 그대로');
  assert.ok(uniqueSkillCost(t.units[U('P1-Pawn')]!)! > 0);
  const broke = giveControl(r.state, U('P1-King'));
  broke.sp.P1 = 0;
  assert.ok(validate(broke, 'P1', { t: 'castUniqueSkill' }).ok, 'SP가 0이어도 쓸 수 있다');
  const recast = apply(broke, 'P1', { t: 'castUniqueSkill' }).state;
  assert.equal(recast.sp.P1, 0, 'SP가 안 나간다');
  assert.equal(recast.units[U('P1-King')]!.freeUniqueSkill, undefined, '공짜는 한 번뿐');
});

// ── 데이터로 접힌 것들 (표본) ──────────────────────────────────

test('화소연영(육손) — 적 군주 줄 ±2 가로 전체에 불 4.9일, 붙을 때 2 · 1일마다 2 · 아군도 탄다 (2026-11-09)', () => {
  // 적 군주 (20,2) → 0~4줄. 성지 칸은 못 덮고, 화계 칸은 덮는다
  const t = ready('화소연영', { 'P1-Pawn': { x: 5, y: 4 } });
  for (const id of ['P2-King', 'P2-Queen', 'P1-Pawn']) { t.units[U(id)]!.maxHp = 30; t.units[U(id)]!.hp = 30; }
  t.terrain.push({ pos: { x: 0, y: 3 }, terrain: 'holy', lastTickedAt: 0 }, { pos: { x: 1, y: 3 }, terrain: 'fire', lastTickedAt: 0 });
  const s = cast(t).state;
  const fire = s.terrain.filter((x) => x.terrain === 'fire');
  assert.equal(fire.length, 5 * 25 - 1, '다섯 줄 × 25칸 − 성지 1칸');
  assert.ok(fire.every((x) => x.pos.y >= 0 && x.pos.y <= 4 && x.expiresAt === s.time + 490), '4.9일 뒤 꺼진다 — 덮은 화계 칸도');
  assert.equal(s.terrain.find((x) => x.pos.x === 0 && x.pos.y === 3)?.terrain, 'holy', '성지는 그대로');
  assert.equal(s.units[U('P2-King')]!.hp, 28, '붙는 순간 2');
  assert.equal(s.units[U('P2-Queen')]!.hp, 28);
  assert.equal(s.units[U('P1-Pawn')]!.hp, 28, '아군도 탄다');
  assert.equal(s.units[U('P2-Bishop')]!.hp, t.units[U('P2-Bishop')]!.hp, '불 밖은 멀쩡하다');

  assert.equal(elapse(s, 100).units[U('P2-King')]!.hp, 26, '+100에 2');
  const t400 = elapse(s, 400);
  assert.equal(t400.units[U('P2-King')]!.hp, 20, '+100 · +200 · +300 · +400 — 다섯 번에 10');
  const t600 = elapse(s, 600);
  assert.equal(t600.units[U('P2-King')]!.hp, 20, '4.9일에 꺼져 더 깎이지 않는다');
  assert.equal(t600.terrain.filter((x) => x.terrain === 'fire').length, 0, '불이 다 꺼졌다');
});

test('화소연영(육손) — Lv1 군주(HP 10)가 불 위에서 5번을 다 맞으면 쓰러진다', () => {
  const s = cast(ready('화소연영')).state;
  assert.equal(s.units[U('P2-King')]!.hp, 8);
  const end = elapse(s, 400);
  assert.equal(end.units[U('P2-King')]!.alive, false);
  assert.equal(end.winner, 'P1');
});

test('식소사번(사마의) — time 110마다, 결계로 지워지지 않는다', () => {
  let s = ready('식소사번');
  s = cast(s, U('P2-Bishop')).state;
  const dot = s.units[U('P2-Bishop')]!.statuses.find((x) => x.status === 'dot')!;
  assert.equal(dot.period, 110);
  assert.equal(dot.cleansable, false);
  assert.equal(dot.expiresAt, undefined, '게임이 끝날 때까지');

  const after = elapse(s, 220);
  assert.equal(after.units[U('P2-Bishop')]!.hp, 8, '110/220 두 번');
});

test('지곤상증(노숙) · 장판하뢰(장비)', () => {
  // 노숙 — 아군 전원 최대 체력의 50% 회복 (2026-10-28, 옛 30%)
  let heal = ready('지곤상증');
  for (const id of ['P1-King', 'P1-Rock', 'P1-Pawn']) heal.units[U(id)]!.hp = 2;
  assert.equal(heal.units[U('P1-King')]!.maxHp, 10, '표본: 최대 체력 10');
  assert.equal(cast(heal).state.units[U('P1-King')]!.hp, 7);

  // 장비 — 적 전체 WT +150 (한 턴 쉬는 효과)
  const wt = ready('장판하뢰');
  const before = wt.units[U('P2-Bishop')]!.wt;
  assert.equal(cast(wt).state.units[U('P2-Bishop')]!.wt, before + 150);
});

test('신재조영 심재촉(서서) — 서서 자신과 적 전체가 게임 끝까지 책략을 못 쓴다 (2026-11-02, 옛 「적 전체 MP 0」)', () => {
  const s = cast(ready('신재조영 심재촉')).state;
  for (const id of ['P1-Rock', 'P2-King', 'P2-Bishop', 'P2-Queen']) {
    const st = findStatus(s.units[U(id)]!, 'silence');
    assert.ok(st, `${id}: 침묵`);
    assert.equal(st!.expiresAt, undefined, `${id}: 만료가 없다 — 게임 끝까지`);
    assert.equal(st!.cleansable, false, `${id}: 결계로 못 지운다`);
  }
  for (const id of ['P1-King', 'P1-Pawn']) assert.equal(findStatus(s.units[U(id)]!, 'silence'), undefined, `${id}: 다른 아군은 그대로`);
  for (const id of ['P2-King', 'P2-Bishop', 'P2-Queen']) assert.ok(s.units[U(id)]!.mp > 0, 'MP는 건드리지 않는다');

  // MP가 넉넉해도 막힌다 — 명상으로 되모으는 길이 없다
  const t = structuredClone(giveControl(s, U('P2-Bishop')));
  const fear = T('공포');
  t.units[U('P2-Bishop')] = { ...t.units[U('P2-Bishop')]!, tactics: [fear], mp: 20, maxMp: 20 };
  const v = validate(t, 'P2', { t: 'castTactic', tactic: fear, target: U('P1-Rock') });
  assert.equal(v.ok, false);
  assert.match(v.ok ? '' : v.reason, /침묵/);

  // 삼고초려로 데려와도 따라온다 — 상태는 장수에 붙는다
  t.units[U('P2-Bishop')]!.control = { by: U('P1-King'), mode: 'moveAndAttack', uses: null };
  assert.ok(findStatus(t.units[U('P2-Bishop')]!, 'silence'));
});

test('연환계(방통) · 구호탄랑(순욱) — 적 조종', () => {
  const all = cast(ready('연환계')).state;
  for (const id of ['P2-King', 'P2-Bishop', 'P2-Queen']) {
    assert.equal(all.units[U(id)]!.control?.mode, 'moveOnly', id);
  }

  // 순욱 — 차례가 가장 가까운 2명만
  const two = cast(ready('구호탄랑')).state;
  const controlled = Object.values(two.units).filter((u) => u.control);
  assert.equal(controlled.length, 2);
  assert.ok(controlled.every((u) => u.control!.mode === 'withTactics'), '「책략까지」 조종 (2026-11-09)');
  const wts = Object.values(two.units).filter((u) => u.side === 'P2').sort((a, b) => a.wt - b.wt);
  assert.deepEqual(controlled.map((u) => u.id).sort(), wts.slice(0, 2).map((u) => u.id).sort());
});

test('세한지송백(방덕) — 자신의 HP만 전부 회복한다, 최대 HP는 그대로 (2026-11-09)', () => {
  const t = ready('세한지송백');
  t.units[U('P1-Rock')]!.hp = 2;
  t.units[U('P1-Pawn')]!.hp = 2;
  const max = t.units[U('P1-Rock')]!.maxHp;
  const r = cast(t).state;
  assert.equal(r.units[U('P1-Rock')]!.hp, max);
  assert.equal(r.units[U('P1-Rock')]!.maxHp, max, '1.5배는 없어졌다');
  assert.equal(r.units[U('P1-Pawn')]!.hp, 2, '아군에게는 안 걸린다');
});

test('병귀신속(서황) — 3턴 동안 WT −50', () => {
  let s = ready('병귀신속');
  const base = s.units[U('P1-Rock')]!.wtBase;
  s = cast(s).state;
  assert.deepEqual(s.units[U('P1-Rock')]!.wtModifiers, [{ delta: -50, turnsLeft: 3 }]);

  for (let i = 3; i >= 1; i--) {
    s = apply(giveControl(s, U('P1-Rock')), 'P1', { t: 'endTurn' }).state;
    assert.equal(s.units[U('P1-Rock')]!.wt, base - 50, `${4 - i}턴째`);
  }
  s = apply(giveControl(s, U('P1-Rock')), 'P1', { t: 'endTurn' }).state;
  assert.equal(s.units[U('P1-Rock')]!.wt, base, '4턴째부터는 원래대로');
});

test('수성지주(손권) — 자신을 중심으로 3×3 성채를 세운다', () => {
  // 손권은 `ready()`가 P1-Rock에 세운다 — (10,10).
  const r = cast(ready('수성지주')).state;
  assert.equal(r.terrain.length, 9);
  assert.ok(r.terrain.every((t) => t.terrain === 'holy'));
  const cells = r.terrain.map((t) => `${t.pos.x},${t.pos.y}`).sort();
  const want: string[] = [];
  for (let y = 9; y <= 11; y++) for (let x = 9; x <= 11; x++) want.push(`${x},${y}`);
  assert.deepEqual(cells, want.sort());

  // 조각 정보 — 중심에서의 상대 위치와 진영. 화면이 어느 그림을 그릴지 이걸로 정한다.
  const keep = r.terrain.find((t) => t.pos.x === 10 && t.pos.y === 10)!;
  assert.deepEqual(keep.fort, { side: 'P1', dx: 0, dy: 0 });
  const northWest = r.terrain.find((t) => t.pos.x === 9 && t.pos.y === 9)!;
  assert.deepEqual(northWest.fort, { side: 'P1', dx: -1, dy: -1 });
});

test('수성지주(손권) — 조준이 없다. 손권이 움직이면 성채도 따라 선다', () => {
  const s = ready('수성지주', { 'P1-Rock': { x: 4, y: 7 } });
  // 「대상 없이 시전」이 통과해야 화면이 물음창 [예] 하나로 쏠 수 있다.
  assert.equal(validate(s, 'P1', { t: 'castUniqueSkill' }).ok, true);
  const r = cast(s).state;
  assert.equal(r.terrain.length, 9);
  assert.ok(r.terrain.every((t) => Math.abs(t.pos.x - 4) <= 1 && Math.abs(t.pos.y - 7) <= 1));
});

test('수성지주(손권) — 판 구석에서는 그릴 수 있는 만큼만 짓는다', () => {
  const r = cast(ready('수성지주', { 'P1-Rock': { x: 0, y: 0 } })).state;
  // 왼쪽 위 구석이라 4칸만 남는다. 막지 않는다 — 구석에 섰다고 기술을 통째로
  // 못 쓰게 하면 화면에 이유가 안 뜬다.
  assert.equal(r.terrain.length, 4);
  assert.deepEqual(
    r.terrain.map((t) => `${t.pos.x},${t.pos.y}`).sort(),
    ['0,0', '0,1', '1,0', '1,1'],
  );
});

test('수성지주(손권) — 3×3 안에 화계·수계가 하나라도 있으면 못 쓴다', () => {
  // 발밑이 아니라 **모서리**에 놓는다 — 중심만 보던 옛 검사는 이걸 통과시킨다.
  for (const terrain of ['fire', 'water'] as const) {
    const s = ready('수성지주');
    const corner = { x: 11, y: 9 };
    const blocked = { ...s, terrain: [{ pos: corner, terrain, lastTickedAt: s.time }] };
    assert.equal(validate(blocked, 'P1', { t: 'castUniqueSkill' }).ok, false,
      `${terrain}가 범위 안에 있으면 성채를 못 세운다`);

    // 한 칸 더 밀어 범위 밖으로 빼면 다시 쓸 수 있다 — 판이 아니라 3×3만 본다.
    const away = { ...s, terrain: [{ pos: { x: 12, y: 9 }, terrain, lastTickedAt: s.time }] };
    assert.equal(validate(away, 'P1', { t: 'castUniqueSkill' }).ok, true,
      `${terrain}가 범위 밖이면 상관없다`);
  }
});

test('수성지주(손권) — 3×3 안에 군량고가 들면 못 쓴다, 어느 진영 것이든 (2026-10-20 기획자 확정)', () => {
  // 군량고 칸만 빼고 여덟 칸에 짓는 안은 기각했다 — 그 자리에서는 통째로 못 쓰고, 한 칸 물러나면 쓴다
  for (const [at, away] of [[{ x: 13, y: 1 }, { x: 13, y: 2 }], [{ x: 11, y: 13 }, { x: 11, y: 12 }]] as const) {
    const near = ready('수성지주', { 'P1-Rock': at });
    assert.equal(validate(near, 'P1', { t: 'castUniqueSkill' }).ok, false, `(${at.x}, ${at.y})에서 군량고를 품은 성채가 섰다`);
    const off = ready('수성지주', { 'P1-Rock': away });
    assert.equal(validate(off, 'P1', { t: 'castUniqueSkill' }).ok, true, `(${away.x}, ${away.y})는 군량고 밖인데 막혔다`);
  }
});

test('수성지주(손권) — 성채 아홉 칸 어디에 서도 회복한다', () => {
  let s = cast(ready('수성지주')).state;
  // 성채의 북서쪽 모서리(9,9)에 손권을 세우고 HP를 깎아 둔다.
  s = structuredClone(s);
  s.units[U('P1-Rock')]!.pos = { x: 9, y: 9 };
  s.units[U('P1-Rock')]!.hp = 1;
  const healed = elapse(s, FORMULA.terrainPeriod).units[U('P1-Rock')]!.hp;
  assert.equal(healed, 2, '중심이 아니어도 성지는 성지다');
});

test('성채는 그 진영만 회복한다 — 쳐들어온 적은 안 찬다, 진영 없는 성지는 누구든 (2026-12-14 기획자)', () => {
  let s = cast(ready('수성지주')).state;   // P1 손권의 성채 (9..11, 9..11)
  s = structuredClone(s);
  const enemy = Object.values(s.units).find((u) => u.side === 'P2' && u.alive)!;
  enemy.pos = { x: 11, y: 11 };
  enemy.hp = 1;
  const after = elapse(s, FORMULA.terrainPeriod * 3);
  assert.equal(after.units[enemy.id]!.hp, 1, '적 성채 안의 적군이 회복했다');
  assert.ok(!after.log.some((e) => e.e === 'hpChanged' && e.unit === enemy.id && e.reason === 'terrain:holy'));

  // 진영이 안 적힌 성지(판에 깔린 것)는 그대로 누구든 회복한다
  const plain = structuredClone(s);
  for (const t of plain.terrain) delete t.fort;
  assert.equal(elapse(plain, FORMULA.terrainPeriod).units[enemy.id]!.hp, 2);
});
