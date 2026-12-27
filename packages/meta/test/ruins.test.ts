import { test } from 'node:test';
import assert from 'node:assert/strict';
import { advanceTime, createBattle, takeTurn } from '@samchess/rules';
import type { OfficerId, RosterEntry } from '@samchess/rules';
import { RUINS_IDS, ruinsBarred, ruinsConfig, ruinsPiece, ruinsScore } from '@samchess/meta';

const hero = (o: string): RosterEntry => ({ officer: o as OfficerId, piece: 'Pawn', level: 9, statPicks: ['at', 'hp', 'at', 'hp', 'at', 'hp', 'at', 'at'], tactics: [] });
const wins = (id: string, h: RosterEntry | null, n: number): number => {
  let w = 0;
  for (let i = 0; i < n; i++) {
    let s = createBattle(ruinsConfig(id, h, 7000 + i));
    for (let k = 0; k < 6000 && s.phase !== 'finished'; k++) s = (s.phase === 'control' ? takeTurn(s) : advanceTime(s)).state;
    if (s.winner === 'P2') w++;
  }
  return w;
};

test('옛 전장 — 내 장수는 역사의 반대편에, 비어 있는 기물로 선다', () => {
  for (const id of RUINS_IDS) {
    assert.ok(!ruinsBarred(id).has('wi-sok' as OfficerId), id);
    const s = createBattle(ruinsConfig(id, hero('wi-sok'), 1));
    const me = Object.values(s.units).filter((u) => u.officer === 'wi-sok');
    assert.equal(me.length, 1, id);
    assert.equal(me[0]!.side, 'P2');
    assert.equal(me[0]!.piece, ruinsPiece(id));
  }
});

test('옛 전장 — 그냥 두면 역사대로 되고, 장수 한 명이 끼면 뒤집힌다 ★', () => {
  for (const id of RUINS_IDS) {
    assert.ok(wins(id, null, 10) <= 1, `${id}: 그냥 두었는데 뒤집혔다`);
    assert.ok(wins(id, hero('wi-sok'), 10) + wins(id, hero('i-jeon'), ruinsBarred(id).has('i-jeon' as OfficerId) ? 0 : 10) >= 1, `${id}: 끼어도 못 뒤집는다`);
  }
});

test('옛 전장 — 점수는 이겼을 때만, 낮은 장수로 빨리 많이 살릴수록 높다', () => {
  const base = { won: true, alive: 2, allies: 4, days: 10.4, level: 9, grade: 'C' };
  assert.equal(ruinsScore({ ...base, won: false }), 0);
  assert.equal(ruinsScore(base), 100 + 20 + 20 + 0 + 30);
  for (const better of [{ alive: 3 }, { days: 5 }, { level: 8 }, { grade: 'D' }]) assert.ok(ruinsScore({ ...base, ...better }) > ruinsScore(base));
});
