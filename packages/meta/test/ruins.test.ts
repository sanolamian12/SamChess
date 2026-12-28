import { test } from 'node:test';
import assert from 'node:assert/strict';
import { advanceTime, apply, createBattle, takeTurn } from '@samchess/rules';
import type { OfficerId, RosterEntry } from '@samchess/rules';
import { HEAL, HEAL_STAGES, healerTurn } from './ruinsHealer.ts';
import { RUINS_IDS, ruinsBarred, ruinsConfig, ruinsPiece, ruinsScore } from '@samchess/meta';

const hero = (o: string): RosterEntry => ({ officer: o as OfficerId, piece: 'Pawn', level: 9, statPicks: ['at', 'hp', 'at', 'hp', 'at', 'hp', 'at', 'at'], tactics: [] });
const wins = (id: string, h: RosterEntry | null, n: number, idle = false): number => {
  let w = 0;
  for (let i = 0; i < n; i++) {
    let s = createBattle(ruinsConfig(id, h, 7000 + i));
    for (let k = 0; k < 6000 && s.phase !== 'finished'; k++) s = (s.phase !== 'control' ? advanceTime(s) : idle && s.activeUnit === s.solo && !s.units[s.solo!]!.control ? apply(s, 'P2', { t: 'endTurn' }) : h?.tactics.includes(HEAL) && s.activeUnit === s.solo ? { state: healerTurn(s) } : takeTurn(s)).state;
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
    const able = (o: string): RosterEntry => ({ ...hero(o), tactics: HEAL_STAGES.has(id) ? [HEAL] : [] });
    assert.ok(wins(id, able('wi-sok'), 10) + wins(id, able('i-jeon'), ruinsBarred(id).has('i-jeon' as OfficerId) ? 0 : 10) >= 1, `${id}: 끼어도 못 뒤집는다`);
  }
});

test('옛 전장 — 가만히 선 Lv1은 못 이긴다 (낮은 장수일수록 점수가 높다) ★', () => {
  const idler: RosterEntry = { ...hero('wi-sok'), level: 1, statPicks: [] };
  for (const id of RUINS_IDS) assert.ok(wins(id, idler, 10, true) <= 2, `${id}: 가만히 있어도 이긴다`);
});

test('옛 전장 — 이릉: 촉군은 HP 절반으로 서고 첫 불에 모두 3이 되며, 저마다 회복으로 버틴다', () => {
  let s = createBattle(ruinsConfig('yuk-son', null, 1));
  const shu = () => Object.values(s.units).filter((u) => u.side === 'P2');
  assert.ok(shu().length === 5 && shu().every((u) => u.hp * 2 === u.maxHp && u.tactics.includes('hoe-bok' as never)));
  assert.ok(Object.values(s.units).filter((u) => u.side === 'P1').every((u) => u.hp === u.maxHp));
  while (shu().some((u) => u.hp === 5)) s = (s.phase === 'control' ? takeTurn(s) : advanceTime(s)).state;
  assert.deepEqual(shu().map((u) => u.hp), [3, 3, 3, 3, 3]);
  for (let k = 0; k < 6000 && s.phase !== 'finished'; k++) s = (s.phase === 'control' ? takeTurn(s) : advanceTime(s)).state;
  assert.equal(s.winner, 'P1');
  assert.ok(s.log.some((e) => e.e === 'tacticCast' && e.tactic === 'hoe-bok'));
});

test('옛 전장 — 점수는 이겼을 때만, 낮은 장수로 빨리 많이 살릴수록 높다', () => {
  const base = { won: true, alive: 2, allies: 4, days: 10.4, level: 9, grade: 'C' };
  assert.equal(ruinsScore({ ...base, won: false }), 0);
  assert.equal(ruinsScore(base), 100 + 20 + 20 + 0 + 30);
  for (const better of [{ alive: 3 }, { days: 5 }, { level: 8 }, { grade: 'D' }]) assert.ok(ruinsScore({ ...base, ...better }) > ruinsScore(base));
});
