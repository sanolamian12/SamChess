/** 비무대의 방 — 싸움이 이어지는 동안의 이탈 · 유휴 · 점검을 가짜 시계로 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { ARENA_BREAK_MS, CONTROL_MS, RECONNECT_GRACE_MS, ROOM_IDLE_MS, arenaResult, takeTurn } from '@samchess/rules';
import type { BattleState, OfficerId, Side } from '@samchess/rules';
import { makeAiOpponent } from '@samchess/meta';
import { openArenaRoom, roomOver, step } from '../src/room-logic.ts';
import type { RoomState } from '../src/room-logic.ts';
import type { Enlist } from '../src/protocol.ts';

const seat = (id: string, seed: number, not: OfficerId[] = []): Enlist => ({ playerId: id, entries: makeAiOpponent(3, 800, seed, not).entries, squadName: id, power: 800, deploy: null });
function room(seed = 5): RoomState {
  const a = seat('alice', seed);
  return openArenaRoom('a', seed, { P1: a, P2: seat('bob', seed + 1000, a.entries.map((e) => e.officer)) }, 0);
}
/** 차례인 쪽을 AI의 결과로 밀어 이 싸움을 끝낸다 */
function finishBout(r: RoomState, at: number): number {
  let t = at;
  for (let i = 0; i < 3000 && r.battle.phase !== 'finished'; i++) {
    t += 100;
    if (r.battle.phase === 'control') r.battle = takeTurn(r.battle).state as BattleState;
    r.aliveAt = t;
    step(r, { t: 'tick' }, t);
  }
  assert.equal(r.battle.phase, 'finished');
  return t;
}

test('첫 싸움부터 곧장 시작하고, 싸움이 끝나면 잠시 뒤 다음 장수가 나온다', () => {
  const r = room();
  step(r, { t: 'tick' }, 0);
  assert.equal(r.battle.phase, 'control');
  const t = finishBout(r, 0);
  assert.equal(roomOver(r), false);
  assert.equal(step(r, { t: 'tick' }, r.phaseAt + ARENA_BREAK_MS - 1).room.battle.arena!.n, 1);
  const res = step(r, { t: 'tick' }, t + ARENA_BREAK_MS);
  assert.equal(r.battle.arena!.n, 2);
  assert.equal(r.battle.phase, 'control');
  assert.ok(res.out.some((o) => o.to === 'P1') && res.out.some((o) => o.to === 'P2'));
  assert.equal(r.battle.controlStartedAtMs, t + ARENA_BREAK_MS, '제어 시간은 다음 싸움이 선 때부터 센다');
});

test('끝까지 가면 방의 승부가 나고 더는 이어지지 않는다', () => {
  const r = room();
  let t = 0;
  for (let i = 0; i < 6 && !(r.battle.phase === 'finished' && roomOver(r)); i++) { t = finishBout(r, t); if (!roomOver(r)) { t += ARENA_BREAK_MS; step(r, { t: 'tick' }, t); } }
  assert.ok(roomOver(r));
  assert.ok(arenaResult(r.battle));
  const n = r.battle.arena!.n;
  step(r, { t: 'tick' }, t + ARENA_BREAK_MS * 3);
  assert.equal(r.battle.arena!.n, n);
});

test('싸움 사이에 끊긴 채 유예가 지나면, 다음 싸움이 선 순간 항복이 된다', () => {
  const r = room();
  const t = finishBout(r, 0);
  step(r, { t: 'gone', side: 'P2' }, t - RECONNECT_GRACE_MS);
  step(r, { t: 'tick' }, t + 1);
  assert.equal(r.battle.arena!.n, 1, '사이에는 판정하지 않는다');
  step(r, { t: 'tick' }, t + ARENA_BREAK_MS);
  assert.equal(r.battle.outcome, 'surrender');
  assert.deepEqual(arenaResult(r.battle), { winner: 'P1' });
  assert.ok(roomOver(r));
});

test('싸움 사이의 점검 · 둘 다 사라짐 · 유휴는 양쪽에 돌려주고 접는다', () => {
  const both: Side[] = ['P1', 'P2'];
  const a = room(); finishBout(a, 0);
  assert.deepEqual(step(a, { t: 'shutdown' }, 1).closed, { reason: 'maintenance', refund: both });
  const b = room();
  for (const side of both) step(b, { t: 'gone', side }, 0);
  assert.deepEqual(step(b, { t: 'tick' }, RECONNECT_GRACE_MS).closed, { reason: 'left', refund: both });
  const c = room();
  assert.deepEqual(step(c, { t: 'tick' }, ROOM_IDLE_MS).closed, { reason: 'idle', refund: both });
});

test('제어 시간이 지나야 상대가 차례를 넘길 수 있다 — 대전과 같다', () => {
  const r = room();
  step(r, { t: 'tick' }, 0);
  const foe: Side = r.battle.units[r.battle.activeUnit!]!.side === 'P1' ? 'P2' : 'P1';
  assert.equal(step(r, { t: 'intent', side: foe, intent: { t: 'forceSkipTurn' } }, CONTROL_MS - 1).out.length, 0);
  assert.ok(step(r, { t: 'intent', side: foe, intent: { t: 'forceSkipTurn' } }, CONTROL_MS).out.length > 0);
});
