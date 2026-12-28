/** 영웅결집 — 대기실의 규칙과 여러 사람이 나눠 두는 싸움 (2026-12-28) */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeGradeOpponent } from '@samchess/meta';
import type { RallyHero, RallySeat } from '@samchess/meta';
import { CONTROL_MS, RECONNECT_GRACE_MS, SCOUT_MS, controllingSide } from '@samchess/rules';
import type { OfficerId, Side } from '@samchess/rules';
import { RALLY_SLOTS, RALLY_WAIT_MS, canKickRally, canStartRally, emptyRally, joinRally, kickRally, leaveRally, moveRally, pickRally, rallyHost, readyRally, teamOf, viewOfRally, waitRally } from '../src/rally-lobby.ts';
import type { RallyLobby } from '../src/rally-lobby.ts';
import { RALLY_AI_MS, RALLY_STEAL_MS, driverOf, openRally, rallyDeadline, rallyEnd, stepRally } from '../src/rally-room.ts';
import type { RallyRoom, RallyStep } from '../src/rally-room.ts';

// ── 대기실 ──
const hero = (o: string): RallyHero => ({ officer: o as OfficerId, level: 3, entry: { officer: 'yu-bi' as OfficerId, level: 3, statPicks: [], tactics: [] } });
const who = (uid: string, h: RallyHero | null = null): RallySeat => ({ uid, cityName: uid, cityLevel: 3, wins: 0, hero: h });
const fill = (n: number): RallyLobby => Array.from({ length: n }).reduce<RallyLobby>(
  (l, _, i) => joinRally(l, who(`u${i}`, hero(`h${i}`)))!, emptyRally(''));
const seat = (l: RallyLobby, uid: string) => l.seats.find((s) => s.uid === uid)!;

test('들어오면 사람이 적은 편의 앞자리에 앉고, 첫 사람이 남군 대장이자 방장이다', () => {
  const l = fill(4);
  assert.deepEqual(l.seats.map((s) => `${s.side}${s.piece}`), ['P1King', 'P2King', 'P1Queen', 'P2Queen']);
  assert.equal(rallyHost(l)!.uid, 'u0');
  assert.equal(joinRally(l, who('u1')), null, '두 번 앉았다');
  assert.equal(joinRally(fill(10), who('x')), null, '열한째가 앉았다');
  assert.equal(new Set(RALLY_SLOTS).size, 6);
});

test('한 방에 같은 장수는 하나 — 이미 있으면 장수 없이 앉고, 바꿀 때도 못 고른다', () => {
  const l = joinRally(fill(1), who('b', hero('h0')))!;
  assert.equal(seat(l, 'b').hero, null);
  assert.equal(readyRally(l, 'b'), l, '장수 없이 준비했다');
  assert.equal(pickRally(l, 'b', hero('h0')), l);
  assert.equal(seat(pickRally(l, 'b', hero('h9')), 'b').hero!.officer, 'h9');
});

test('빈자리로 옮긴다 — 찬 자리 · 준비한 뒤 · 다섯이 찬 편으로는 못 간다', () => {
  const l = fill(3);
  assert.equal(seat(moveRally(l, 'u2', 'P2', 'Pawn'), 'u2').side, 'P2');
  assert.equal(moveRally(l, 'u2', 'P2', 'King'), l);
  const r = readyRally(l, 'u2');
  assert.equal(moveRally(r, 'u2', 'P2', 'Pawn'), r);
  assert.equal(pickRally(r, 'u2', hero('h9')), r);
  let full = fill(8);
  full = moveRally(full, 'u1', 'P1', 'Pawn');
  assert.equal(teamOf(full, 'P1').length, 5);
  assert.equal(moveRally(full, 'u3', 'P1', 'Knight'), full, '여섯째가 들어갔다');
  assert.equal(seat(moveRally(full, 'u0', 'P1', 'Knight'), 'u0').piece, 'Knight', '다섯이 찬 편 안에서는 옮길 수 있다');
});

test('King이 비어도 준비할 수 있다 — King이 방을 나가도 준비는 그대로고 시작만 막힌다. 방장이나 새로 온 사람이 그 자리를 채운다', () => {
  let l = fill(6);
  for (const u of ['u2', 'u3', 'u4', 'u5']) l = readyRally(l, u);
  const gone = leaveRally(l, 'u1')!;
  assert.deepEqual(gone.seats.filter((s) => s.ready).map((s) => s.uid), ['u2', 'u3', 'u4', 'u5']);
  assert.equal(canStartRally(gone, 'u0'), false);
  assert.equal(seat(moveRally(gone, 'u0', 'P2', 'King'), 'u0').piece, 'King', '방장이 못 갔다');
  const came = joinRally(gone, who('n', hero('hn')))!;
  assert.equal(`${seat(came, 'n').side}${seat(came, 'n').piece}`, 'P2King');
  assert.equal(canStartRally(readyRally(came, 'n'), 'u0'), true);
  assert.equal(moveRally(l, 'u0', 'P1', 'Pawn').seats.filter((s) => s.ready).length, 4, '방장이 자리를 옮겼다고 풀렸다');
});

test('혼자 준비를 안 한 사람만 30초를 세고, 다 세면 방장이 내보낸다 — 다시 못 들어온다', () => {
  let l = fill(6);
  for (const u of ['u1', 'u2', 'u3']) l = readyRally(l, u);
  assert.equal(waitRally(l, 0).wait, null, '두 사람이 남았는데 셌다');
  l = waitRally(readyRally(l, 'u4'), 1_000);
  assert.deepEqual(l.wait, { uid: 'u5', since: 1_000 });
  assert.equal(viewOfRally(moveRally(l, 'u5', 'P2', 'Pawn'), 'u5', 11_000).wait!.leftMs, 20_000);
  assert.equal(waitRally(moveRally(l, 'u5', 'P2', 'Pawn'), 11_000).wait!.since, 1_000, '자리를 옮겼다고 다시 셌다');
  assert.equal(canKickRally(l, 'u0', 'u5', 1_000 + RALLY_WAIT_MS - 1), false);
  assert.equal(canKickRally(l, 'u1', 'u5', 1_000 + RALLY_WAIT_MS), false, '방장이 아니다');
  assert.equal(canKickRally(l, 'u0', 'u4', 1_000 + RALLY_WAIT_MS), false, '준비한 사람이다');
  const out = kickRally(l, 'u0', 'u5', 1_000 + RALLY_WAIT_MS);
  assert.equal(out.seats.length, 5);
  assert.equal(out.wait, null);
  assert.equal(joinRally(out, who('u5')), null);
  assert.equal(waitRally(joinRally(l, who('u6'))!, 2_000).wait, null, '새 사람이 와 둘이 남았다');
  assert.equal(waitRally(fill(2), 0).wait, null, '둘뿐인 방에서 셌다');
});

test('시작은 방장만 — 모두 준비 · 양쪽 셋 이상 · 양쪽 King', () => {
  let l = fill(6);
  for (const u of ['u1', 'u2', 'u3', 'u4']) l = readyRally(l, u);
  assert.equal(canStartRally(l, 'u0'), false, '한 사람이 준비를 안 했다');
  l = readyRally(l, 'u5');
  assert.equal(canStartRally(l, 'u0'), true);
  assert.equal(canStartRally(l, 'u1'), false);
  assert.equal(canStartRally(moveRally(l, 'u0', 'P1', 'Pawn'), 'u0'), false, 'King이 없다');
  let two = fill(5);
  for (const u of ['u1', 'u2', 'u3', 'u4']) two = readyRally(two, u);
  assert.equal(canStartRally(two, 'u0'), false, '3 : 2로 시작했다');
  const next = leaveRally(l, 'u0')!;
  assert.equal(rallyHost(next)!.uid, 'u1');
  assert.equal(rallyHost(next)!.ready, false);
  assert.equal(leaveRally(fill(1), 'u0'), null);
});

// ── 싸움 ──
/** 3 : 4 — `P1-0`은 남군의 첫 사람 */
function room(seed = 7): RallyRoom {
  const line = (side: Side, n: number) => makeGradeOpponent(n, 'C', 5, seed + (side === 'P1' ? 0 : 99)).entries.map((entry, i) => ({ uid: `${side}-${i}`, side, entry }));
  return openRally('m', seed, [...line('P1', 3), ...line('P2', 4)], 0);
}
/** 모두 [전투 시작]을 눌러 첫 차례까지 */
const toFight = (r: RallyRoom, now = 0): RallyStep => r.players.map((p) => stepRally(r, { t: 'begin', uid: p.uid }, now)).at(-1)!;

test('정찰 — 모두 눌러야 곧장 시작하고, 아니면 59초가 지나 시작한다', () => {
  const a = room();
  for (const p of a.players.slice(1)) stepRally(a, { t: 'begin', uid: p.uid }, 10);
  assert.equal(a.battle.phase, 'scout');
  stepRally(a, { t: 'begin', uid: a.players[0]!.uid }, 20);
  assert.equal(a.battle.phase, 'control');
  const b = room();
  stepRally(b, { t: 'tick' }, SCOUT_MS - 1);
  assert.equal(b.battle.phase, 'scout');
  stepRally(b, { t: 'tick' }, SCOUT_MS + 60_000);
  assert.equal(b.battle.phase, 'control');
});

const skip = (r: RallyRoom, uid: string, at: number): RallyStep => stepRally(r, { t: 'intent', uid, intent: { t: 'forceSkipTurn' } }, at);
/** 다른 사람은 곧바로 넘기고 `me`의 차례가 올 때까지 */
function until(r: RallyRoom, unit: string, from: number): number {
  let now = from;
  for (let k = 0; k < 500 && driverOf(r)?.unit !== unit; k++) {
    now = r.phaseAt + RALLY_AI_MS;
    const d = driverOf(r)!;
    stepRally(r, d.out ? { t: 'tick' } : { t: 'intent', uid: d.uid, intent: { t: 'endTurn' } }, now);
  }
  assert.equal(driverOf(r)?.unit, unit);
  return now;
}

test('제 장수의 차례만 둔다 — 같은 편도, 항복도 안 된다', () => {
  const r = room();
  toFight(r);
  const me = driverOf(r)!, turn = r.battle.activeUnit;
  const mate = r.players.find((p) => p.side === me.side && p !== me)!;
  stepRally(r, { t: 'intent', uid: mate.uid, intent: { t: 'endTurn' } }, 100);
  stepRally(r, { t: 'intent', uid: me.uid, intent: { t: 'surrender' } }, 100);
  assert.equal(r.battle.activeUnit, turn);
  assert.equal(r.battle.phase, 'control');
  const s = stepRally(r, { t: 'intent', uid: me.uid, intent: { t: 'endTurn' } }, 200);
  assert.notEqual(r.battle.activeUnit, turn);
  assert.equal(new Set(s.out.map((o) => o.to)).size, 7, '모두에게 안 갔다');
  for (const o of s.out) assert.equal(o.msg.state.solo, r.players.find((p) => p.uid === o.to)!.unit);
  assert.equal(r.battle.solo, undefined, '권위 판에 남았다');
});

test('20초를 넘기면 상대편 누구나 차례를 가져간다 — 한 번은 경고, 두 번이면 퇴장하고 못 돌아온다', () => {
  const r = room();
  toFight(r);
  const me = driverOf(r)!;
  const foe = r.players.find((p) => p.side !== me.side)!, mate = r.players.find((p) => p.side === me.side && p !== me)!;
  const turn = r.battle.activeUnit;
  skip(r, foe.uid, r.phaseAt + CONTROL_MS - 1);
  skip(r, mate.uid, r.phaseAt + CONTROL_MS);
  assert.equal(r.battle.activeUnit, turn, '20초 전이거나 같은 편이 가져갔다');
  const hand = (s: RallyStep) => s.out[0]!.hands.find((h) => h.unit === me.unit)!;
  const one = skip(r, foe.uid, r.phaseAt + CONTROL_MS);
  assert.notEqual(r.battle.activeUnit, turn);
  assert.deepEqual(hand(one), { unit: me.unit, ai: false, warned: true });

  const now = until(r, me.unit, r.phaseAt);
  const two = skip(r, foe.uid, now + CONTROL_MS);
  assert.equal(me.out, 'kicked');
  assert.deepEqual(hand(two), { unit: me.unit, ai: true });
  stepRally(r, { t: 'joined', uid: me.uid }, r.phaseAt);
  assert.equal(me.out, 'kicked', '퇴장한 사람이 돌아왔다');
  until(r, me.unit, r.phaseAt);
  const t2 = r.battle.activeUnit;
  stepRally(r, { t: 'intent', uid: me.uid, intent: { t: 'endTurn' } }, r.phaseAt + 10);
  assert.equal(r.battle.activeUnit, t2, '퇴장한 사람이 뒀다');
  stepRally(r, { t: 'tick' }, r.phaseAt + RALLY_AI_MS);
  assert.notEqual(r.battle.activeUnit, t2, 'AI가 안 이었다');
});

test('아무도 안 가져가면 30초 뒤 방이 대신 가져간다 — 상대편이 모두 나갔어도 같다. 여러 번 가져가도 편은 안 진다', () => {
  const r = room();
  toFight(r);
  const me = driverOf(r)!, turn = r.battle.activeUnit;
  stepRally(r, { t: 'tick' }, r.phaseAt + CONTROL_MS + RALLY_STEAL_MS - 1);
  assert.equal(r.battle.activeUnit, turn);
  stepRally(r, { t: 'tick' }, r.phaseAt + CONTROL_MS + RALLY_STEAL_MS);
  assert.equal(me.stolen, 1);
  until(r, me.unit, r.phaseAt);
  for (const p of r.players) if (p.side !== me.side) stepRally(r, { t: 'gone', uid: p.uid, left: true }, r.phaseAt);
  stepRally(r, { t: 'tick' }, r.phaseAt + CONTROL_MS + RALLY_STEAL_MS - 1);
  assert.equal(me.out, null);
  stepRally(r, { t: 'tick' }, r.phaseAt + CONTROL_MS + RALLY_STEAL_MS);
  assert.equal(me.out, 'kicked');

  const many = room();
  toFight(many);
  many.battle.skips.P2 = 5;
  const d = until(many, 'P1-King', 0);
  skip(many, many.players.find((p) => p.side === 'P2')!.uid, d + CONTROL_MS);
  assert.notEqual(many.battle.phase, 'finished');
});

test('끊긴 사람은 1분 뒤부터 AI가 잇고 돌아오면 다시 제가 둔다 — 그동안 빼앗긴 차례는 안 센다. 스스로 나가면 곧바로, 끝까지 AI다', () => {
  const r = room();
  toFight(r);
  const me = driverOf(r)!, foe = r.players.find((p) => p.side !== me.side)!;
  stepRally(r, { t: 'gone', uid: me.uid, left: false }, 0);
  assert.equal(rallyDeadline(r, 0), CONTROL_MS, '끊기자마자 AI에게 넘겼다');
  skip(r, foe.uid, CONTROL_MS);
  assert.equal(me.stolen, 0, '끊긴 사람에게 경고했다');
  const ai = (s: RallyStep) => s.out[0]!.hands.find((h) => h.unit === me.unit)!.ai;
  assert.equal(ai(stepRally(r, { t: 'tick' }, RECONNECT_GRACE_MS)), true, 'AI가 이어받은 것을 그 순간 안 알렸다');
  assert.equal(ai(stepRally(r, { t: 'joined', uid: me.uid }, RECONNECT_GRACE_MS + 10)), false);
  stepRally(r, { t: 'gone', uid: me.uid, left: true }, RECONNECT_GRACE_MS + 20);
  stepRally(r, { t: 'joined', uid: me.uid }, RECONNECT_GRACE_MS + 30);
  assert.equal(me.out, 'left', '나간 사람이 돌아왔다');
});

test('모두 사라져야 접는다 — 한 편이 다 나가도 AI가 이어 둔다', () => {
  const r = room();
  toFight(r);
  for (const p of r.players.filter((x) => x.side === 'P1')) stepRally(r, { t: 'gone', uid: p.uid, left: true }, 10);
  assert.equal(r.closed, null);
  for (const p of r.players.filter((x) => x.side === 'P2')) stepRally(r, { t: 'gone', uid: p.uid, left: false }, 10);
  assert.equal(stepRally(r, { t: 'tick' }, 9 + RECONNECT_GRACE_MS).closed, null);
  assert.deepEqual(stepRally(r, { t: 'tick' }, 10 + RECONNECT_GRACE_MS).closed, { reason: 'left', refund: ['P1', 'P2'] });
  assert.equal(stepRally(room(), { t: 'shutdown' }, 0).closed!.reason, 'maintenance');
});

test('끝까지 — 손을 놓은 판도 승부가 나고, 비운 채 이긴 사람은 전공이 없다(쓰러진 뒤 나간 사람은 받는다)', () => {
  for (const seed of [3, 11, 19]) {
    const r = room(seed);
    toFight(r);
    const [quit, late] = r.players;
    stepRally(r, { t: 'gone', uid: quit!.uid, left: true }, 0);
    // 나머지는 끊겨 AI가 둔다. 두 사람만 붙어 있고, 차례를 빼앗겨도 퇴장하지 않게 되돌린다
    const stay = r.players.at(-1)!;
    for (const p of r.players) if (p !== quit && p !== late && p !== stay) p.goneAt = -RECONNECT_GRACE_MS;
    let fell = false;
    let now = 0;
    for (let k = 0; k < 20_000 && r.battle.phase !== 'finished'; k++) {
      now += 500;
      late!.stolen = stay.stolen = 0;
      stepRally(r, { t: 'tick' }, now);
      if (!fell && !late!.out && !r.battle.units[late!.unit]!.alive) { fell = true; stepRally(r, { t: 'gone', uid: late!.uid, left: true }, now); }
      if (r.battle.phase === 'control') assert.ok(driverOf(r), `둘 사람이 없다 — ${r.battle.activeUnit}`);
    }
    assert.equal(r.battle.phase, 'finished', `seed ${seed}`);
    const w = r.battle.winner;
    for (const p of [quit!, late!, stay]) {
      // 나간 뒤 쓰러져도 못 받고, 쓰러진 뒤 나갔으면 받는다
      assert.equal(rallyEnd(r, p, now), w === null ? 'draw' : w !== p.side || p === quit ? 'lose' : 'win');
    }
  }
});

test('조종당한 장수의 차례는 조종하는 장수의 임자가 둔다', () => {
  const r = room();
  toFight(r);
  const u = r.battle.units[r.battle.activeUnit!]!;
  const foe = r.players.find((p) => p.side !== u.side)!;
  u.control = { by: foe.unit, mode: 'moveOnly', uses: 1 };
  assert.equal(driverOf(r), foe);
  assert.equal(controllingSide(r.battle, u), foe.side);
});
