/** 비무대 대기실의 규칙 (2026-12-28) */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { powerGapBlocks } from '@samchess/meta';
import type { ArenaSeat } from '@samchess/meta';
import type { OfficerId } from '@samchess/rules';
import { canStart, joinLobby, leaveLobby, openLobby, reorder, setReady, viewOf } from '../src/arena-lobby.ts';

const seat = (uid: string, ids: string[]): ArenaSeat => ({
  uid, cityName: `${uid}성`, power: 500,
  members: ids.map((o, i) => ({ officer: o as OfficerId, piece: (['King', 'Rock', 'Pawn', 'Queen', 'Bishop'] as const)[i]!, level: i + 1 })),
});
const A = seat('a', ['wang', 'cha', 'jol']);
const B = seat('b', ['zwang', 'acha', 'mjol', 'hu']);
const ids = (s: { members: { officer: string }[] }): string[] => s.members.map((m) => m.officer);

test('King은 온 순서와 무관하게 맨 나중이고 자리를 못 옮긴다', () => {
  const l = openLobby('', A);
  assert.deepEqual(ids(l.host), ['cha', 'jol', 'wang']);
  assert.deepEqual(ids(reorder(l, 'a', ['jol', 'cha', 'wang'] as OfficerId[]).host), ['jol', 'cha', 'wang']);
  for (const bad of [['wang', 'cha', 'jol'], ['cha', 'wang'], ['cha', 'cha', 'wang'], ['cha', 'nam', 'wang']]) {
    assert.equal(reorder(l, 'a', bad as OfficerId[]), l, bad.join());
  }
  assert.equal(reorder(l, 'x', ['jol', 'cha', 'wang'] as OfficerId[]), l, '남이 바꿨다');
});

test('준비한 참가자는 차례를 못 바꾸고, 방장은 바꿀 수 있다 — 시작은 방장만', () => {
  let l = joinLobby(openLobby('선봉', A), B)!;
  assert.equal(joinLobby(l, seat('c', ['q', 'w', 'e'])), null, '셋째가 앉았다');
  assert.equal(canStart(l, 'a'), false, '준비 전에 시작했다');
  assert.equal(setReady(l, 'a'), l, '방장은 준비가 없다');
  l = setReady(l, 'b');
  assert.equal(canStart(l, 'a'), true);
  assert.equal(canStart(l, 'b'), false, '참가자가 시작했다');
  assert.equal(reorder(l, 'b', ['mjol', 'acha', 'hu', 'zwang'] as OfficerId[]), l);
  assert.deepEqual(ids(reorder(l, 'a', ['jol', 'cha', 'wang'] as OfficerId[]).host), ['jol', 'cha', 'wang']);
});

test('방장이 나가면 참가자가 방장이 되고 준비가 풀린다', () => {
  const l = setReady(joinLobby(openLobby('', A), B)!, 'b');
  const left = leaveLobby(l, 'a')!;
  assert.equal(left.host.uid, 'b');
  assert.equal(left.guest, null);
  assert.equal(left.ready, false);
  assert.equal(leaveLobby(left, 'b'), null);
  assert.equal(leaveLobby(l, 'b')!.ready, false);
});

test('상대에게 차례와 기물이 새지 않는다', () => {
  let l = joinLobby(openLobby('', A), B)!;
  const before = JSON.stringify(viewOf(l, 'a').foe);
  l = reorder(l, 'b', ['hu', 'mjol', 'acha', 'zwang'] as OfficerId[]);
  assert.deepEqual(ids(viewOf(l, 'b').mine), ['hu', 'mjol', 'acha', 'zwang']);
  assert.equal(JSON.stringify(viewOf(l, 'a').foe), before, '차례를 바꾼 것이 상대에게 보인다');
  assert.ok(!/piece|King|uid/.test(before), before);
});

test('전투력 차 막기는 꺼져 있고, 켜면 200부터 막는다', () => {
  assert.equal(powerGapBlocks(100, 900), false);
  assert.equal(powerGapBlocks(500, 700, 200), true);
  assert.equal(powerGapBlocks(500, 699, 200), false);
});
