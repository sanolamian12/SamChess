/** 비무대의 계정 몫 — 시작 · 정산 · 무효 · 되접기 (2026-12-28) */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { OfficerId } from '@samchess/rules';
import {
  CAMP_SHELF, MERIT_DAILY_CAP, MERIT_PER_WIN, arenaSeat, attackSquadOf, campTeam, canEnterArena, carryCampItem, createProfile, endArena, meritOf, migrateProfile,
  roomTitle, setCampTeam, startArena,
} from '../src/index.ts';
import type { PlayerProfile } from '../src/index.ts';
import { withGarrisons } from './fixtures.ts';

const NOW = Date.UTC(2026, 11, 28, 3);
const item = CAMP_SHELF[0]!.id;

function account(): PlayerProfile {
  let p = withGarrisons({ ...createProfile('비무성', 7), cityLevel: 3, grain: 10 });
  p = { ...p, tutorial: { done: ['basic-1', 'basic-2', 'basic-3', 'basic-duel', 'basic-debate'] }, jungwon: { merit: 3, items: { [item]: [9, 5] } } };
  const picks = attackSquadOf(p)!.picks;
  return carryCampItem(setCampTeam(p, picks), picks[0]!.officer, item);
}
const orderOf = (p: PlayerProfile): OfficerId[] => arenaSeat('u', p, NOW).members.map((m) => m.officer);
const began = (p = account()): PlayerProfile => {
  const r = startArena(p, 'm1', orderOf(p), NOW);
  assert.ok(r.ok, JSON.stringify(r));
  return r.profile;
};

test('앉을 때는 아무것도 안 빠지고 King이 맨 뒤다', () => {
  const p = account();
  assert.equal(canEnterArena(p).ok, true);
  assert.equal(arenaSeat('u', p, NOW).members.at(-1)!.piece, 'King');
  assert.equal(canEnterArena({ ...p, grain: 2 }).ok, false);
});

test('시작하면 군량과 든 아이템이 빠지고, 명단은 정한 차례로 나온다', () => {
  const p = account();
  const [a, b, ...rest] = orderOf(p);
  const order = [b!, a!, ...rest];
  const r = startArena(p, 'm1', order, NOW);
  assert.ok(r.ok);
  assert.deepEqual(r.entries.map((e) => e.officer), order);
  assert.equal(r.profile.grain, 10 - order.length);
  assert.equal(r.profile.jungwon!.items![item]!.length, 1);
  assert.equal(r.entries.filter((e) => e.held === item).length, 1);
});

test('그새 군막의 부대가 바뀌었거나 차례가 엉뚱하면 거절한다', () => {
  const p = account();
  const order = orderOf(p);
  for (const bad of [order.slice(1), [order[0]!, order[0]!, ...order.slice(2)], [...order, 'gwan-u' as OfficerId]]) {
    const r = startArena(p, 'm1', bad, NOW);
    assert.equal(!r.ok && r.code, 'arena.teamChanged');
  }
  assert.equal(campTeam(p).length, order.length);
});

test('이기면 전공 10, 지면 없다 — 두 번 와도 한 번이다', () => {
  const p = began();
  const won = endArena(p, 'm1', 'win', NOW);
  assert.equal(won.merit, MERIT_PER_WIN);
  assert.equal(meritOf(won.profile), 3 + MERIT_PER_WIN);
  assert.equal(won.profile.jungwon!.arena, undefined);
  assert.equal(endArena(won.profile, 'm1', 'win', NOW).profile, won.profile);
  const lost = endArena(p, 'm1', 'lose', NOW);
  assert.equal(meritOf(lost.profile), 3);
  assert.equal(lost.profile.grain, p.grain);
  assert.equal(endArena(p, '다른 판', 'win', NOW).profile, p);
  const full = { ...p, jungwon: { ...p.jungwon!, day: '2026-12-28', earned: MERIT_DAILY_CAP - 4 } };
  assert.equal(endArena(full, 'm1', 'win', NOW).merit, 4, '하루 상한');
});

test('무효면 군량과 아이템이 산 시각까지 돌아온다', () => {
  const before = account();
  const r = endArena(began(before), 'm1', 'void', NOW).profile;
  assert.equal(r.grain, before.grain);
  assert.deepEqual([...r.jungwon!.items![item]!].sort(), [5, 9]);
  assert.equal(meritOf(r), 3);
});

test('열린 판이 저장을 지나도 남는다', () => {
  const p = began();
  assert.deepEqual(migrateProfile(JSON.parse(JSON.stringify(p)))!.jungwon, p.jungwon);
  const bad = { ...p, jungwon: { ...p.jungwon!, arena: [{ match: 1 }, null, ...p.jungwon!.arena!] } };
  assert.equal(migrateProfile(JSON.parse(JSON.stringify(bad)))!.jungwon!.arena!.length, 1);
});

test('방 제목 — 열두 자, 빈칸 다듬기', () => {
  assert.equal(roomTitle('  선봉은\n 누구냐 '), '선봉은 누구냐');
  assert.equal(roomTitle('가나다라마바사아자차카타파하'), '가나다라마바사아자차카타');
  assert.equal(roomTitle(undefined), '');
});
