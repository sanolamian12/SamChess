/**
 * 이동 되돌리기 (2026-12-16 기획자) — 이동 확정을 묻지 않는 대신 이동 직후에 한 번 물릴 수 있다.
 *
 *  - 이동이 **자리 말고 아무것도 안 바꿨고** 그 뒤로 아무것도 안 했을 때만이다
 *  - 되돌리면 이동 전의 차례 그대로다 — 다시 움직여도, 제자리에서 쳐도 처음부터 그렇게 둔 것과 같은 판이다
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { apply, legalMovesFor, validate } from '../src/battle.ts';
import { commandsFor } from '../src/commands.ts';
import type { BattleState } from '../src/types.ts';
import { U, battle, giveControl, place } from './fixtures.ts';

const ROCK = U('P1-Rock');
const open = (): BattleState => giveControl(place(battle(), { 'P1-Rock': { x: 14, y: 8 }, 'P2-Bishop': { x: 3, y: 3 } }), ROCK);

test('이동 전에는 되돌릴 것이 없고, 이동하면 되돌릴 수 있다', () => {
  const s = open();
  assert.equal(commandsFor(s, 'P1')!.undoMove, false);
  assert.equal(validate(s, 'P1', { t: 'undoMove' }).ok, false);
  const moved = apply(s, 'P1', { t: 'move', to: { x: 14, y: 6 } }).state;
  assert.equal(commandsFor(moved, 'P1')!.undoMove, true);
  assert.equal(validate(moved, 'P2', { t: 'undoMove' }).ok, false, '남의 이동은 못 되돌린다');
});

test('되돌리면 이동 전의 차례 그대로다 — 다시 다른 칸으로 갈 수 있고, 그 이동도 되돌릴 수 있다', () => {
  const s = open();
  const back = apply(apply(s, 'P1', { t: 'move', to: { x: 14, y: 6 } }).state, 'P1', { t: 'undoMove' });
  assert.deepEqual(back.events, [{ e: 'moved', unit: ROCK, from: { x: 14, y: 6 }, to: { x: 14, y: 8 }, undo: true }]);
  // 기록만 두 줄 늘었다 — 나머지는 한 글자도 안 다르다(난수 · 시각 · 상태)
  assert.deepEqual({ ...back.state, log: [] }, { ...s, log: [] });
  assert.deepEqual(legalMovesFor(back.state, ROCK), legalMovesFor(s, ROCK));
  const again = apply(back.state, 'P1', { t: 'move', to: { x: 12, y: 8 } }).state;
  assert.deepEqual(again.units[ROCK]!.pos, { x: 12, y: 8 });
  assert.equal(commandsFor(again, 'P1')!.undoMove, true);
});

test('두 번 되돌릴 수 없다 · 차례를 마치면 되돌릴 수 없다', () => {
  const moved = apply(open(), 'P1', { t: 'move', to: { x: 14, y: 6 } }).state;
  assert.equal(validate(apply(moved, 'P1', { t: 'undoMove' }).state, 'P1', { t: 'undoMove' }).ok, false);
  assert.equal(validate(apply(moved, 'P1', { t: 'endTurn' }).state, 'P1', { t: 'undoMove' }).ok, false);
});

test('군량고에 들어가 이긴 이동은 되돌릴 수 없다', () => {
  const s = giveControl(place(battle(), { 'P1-Rock': { x: 12, y: 4 }, 'P2-Bishop': { x: 3, y: 3 }, 'P2-Queen': { x: 18, y: 1 } }), ROCK);
  const won = apply(s, 'P1', { t: 'move', to: { x: 12, y: 0 } }).state;
  assert.equal(won.phase, 'finished');
  assert.equal(validate(won, 'P1', { t: 'undoMove' }).ok, false);
});
