import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ARENA_TIME_LIMIT, advanceTime, apply, arenaLeft, arenaResult, arenaTime, createBattle, duelRulesOn, kingLast, nextBout, openArena, supplyDepotOf, takeTurn, toWire } from '../src/index.ts';
import type { ArenaLines, BattleState, RosterEntry, Side } from '../src/index.ts';
import { OFFICERS } from '@samchess/data';

const P = ['Pawn', 'Knight', 'Rock', 'Queen'] as const;
const team = (from: number, n: number): RosterEntry[] => [...P.slice(0, n - 1), 'King' as const].map((piece, i) => ({ officer: OFFICERS[from + i]!.id, piece, level: 1, statPicks: [], tactics: [] }) as unknown as RosterEntry);
const lines: ArenaLines = { P1: team(0, 3), P2: team(20, 5) };
const step = (s: BattleState): BattleState => (s.phase === 'control' ? takeTurn(s) : advanceTime(s)).state;
const bout = (s: BattleState): BattleState => { for (let i = 0; i < 9000 && s.phase !== 'finished'; i++) s = step(s); return s; };
const open = (seed = 3): BattleState => openArena({ matchId: 't', seed, lines });

test('비무대 — 한 명씩 마주 서고, 인원이 달라도 되며, 군량고와 대결이 없다', () => {
  const s = open();
  assert.equal(Object.keys(s.units).length, 2);
  assert.deepEqual(s.arena, { n: 1, before: 0, left: { P1: 3, P2: 5 } });
  assert.equal(supplyDepotOf(s, 'P1'), null);
  assert.equal(duelRulesOn(s), false);
  assert.throws(() => createBattle({ matchId: 't', seed: 1, scenario: 'arena', rosters: lines as never }));
});

test('이긴 장수가 남고 HP · SP · 날짜가 이어진다 · 진 쪽은 차례의 다음 장수가 온전하게 나온다', () => {
  const end = bout(open());
  const win = end.winner!, lose: Side = win === 'P1' ? 'P2' : 'P1';
  const next = nextBout(end, lines);
  const kept = Object.values(end.units).find((u) => u.side === win)!;
  assert.equal(next.units[kept.id]!.hp, kept.hp);
  assert.equal(next.units[kept.id]!.mp, kept.mp);
  // 고유기술은 다시 차지 않는다 — 쓴 채로 이긴 판을 만들어 본다
  const used = structuredClone(end); used.units[kept.id]!.uniqueSkillUses = 0;
  assert.equal(nextBout(used, lines).units[kept.id]!.uniqueSkillUses, 0);
  assert.equal(next.sp.P1, end.sp.P1);
  assert.equal(next.sp.P2, end.sp.P2);
  assert.equal(arenaTime(next), end.time);
  const fresh = Object.values(next.units).find((u) => u.side === lose)!;
  assert.equal(fresh.officer, lines[lose][1]!.officer);
  assert.equal(fresh.hp, fresh.maxHp);
  assert.equal(next.arena!.left[lose], lines[lose].length - 1);
  assert.equal(next.arena!.left[win], lines[win].length);
});

test('한쪽이 다 내려갈 때까지 이어진다', () => {
  for (const seed of [1, 2, 3, 4]) {
    let s = bout(open(seed));
    let n = 1;
    while (!arenaResult(s)) { s = bout(nextBout(s, lines)); n++; }
    const left = arenaLeft(s), { winner } = arenaResult(s)!;
    assert.ok(n >= 3 && n <= 7, `${n}번`);
    assert.equal(winner && left[winner === 'P1' ? 'P2' : 'P1'], 0);
    assert.throws(() => nextBout(s, lines));
  }
});

test('항복하면 남은 장수가 있어도 끝난다 · HP가 같은 채 날짜가 차면 둘 다 내려간다', () => {
  let s = open();
  while (s.phase !== 'control') s = step(s);
  const gone = apply(s, 'P1', { t: 'surrender' }).state;
  assert.deepEqual(arenaResult(gone), { winner: 'P2' });
  const even: BattleState = { ...s, phase: 'finished', winner: null, outcome: 'draw' };
  assert.deepEqual(arenaLeft(even), { P1: 2, P2: 4 });
  assert.equal(arenaResult(even), null);
  const last: BattleState = { ...even, arena: { n: 5, before: 0, left: { P1: 1, P2: 1 } } };
  assert.deepEqual(arenaResult(last), { winner: null });
});

test('King은 맨 나중에 나온다 — 쓰러지면 그것으로 진다', () => {
  assert.deepEqual(kingLast([{ piece: 'King' }, { piece: 'Pawn' }, { piece: 'Rock' }]).map((e) => e.piece), ['Pawn', 'Rock', 'King']);
  assert.throws(() => openArena({ matchId: 't', seed: 1, lines: { ...lines, P1: [...lines.P1].reverse() } }));
  let s = open(); let kings = 0;
  for (const seed of [1, 2, 3, 4]) {
    s = bout(open(seed));
    while (!arenaResult(s)) {
      assert.ok(Object.values(s.units).every((u) => u.piece !== 'King' || s.arena!.left[u.side] === 1));
      s = bout(nextBout(s, lines));
    }
    if (Object.values(s.units).some((u) => u.piece === 'King' && !u.alive)) kings++;
  }
  assert.ok(kings > 0, 'King이 쓰러진 판이 없어 확인한 것이 없다');
});

test('한 싸움은 30일까지 — HP가 적은 쪽이 내려간다', () => {
  let s = open();
  while (s.phase !== 'control') s = step(s);
  const foe = Object.values(s.units).find((u) => u.side === 'P2')!;
  s = { ...s, time: ARENA_TIME_LIMIT - 1, units: { ...s.units, [foe.id]: { ...foe, hp: 1 } } };
  s = apply(s, s.units[s.activeUnit!]!.side, { t: 'endTurn' }).state;
  if (s.phase !== 'finished') s = advanceTime(s).state;
  assert.equal(s.outcome, 'timeLimit');
  assert.equal(s.winner, 'P1');
});

test('★ 전선에 실리는 판에는 아직 안 나온 장수가 없다', () => {
  let s = open();
  for (let n = 0; n < 2; n++) {
    const wire = JSON.stringify(toWire(s, 'P1'));
    const out = new Set(Object.values(s.units).map((u) => u.officer));
    for (const e of lines.P2) if (!out.has(e.officer)) assert.ok(!wire.includes(`"${e.officer}"`), e.officer);
    s = bout(s);
    if (arenaResult(s)) break;
    s = nextBout(s, lines);
  }
});
