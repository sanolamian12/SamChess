/** 배수진 — Wave 이어 붙이기와 적의 명단 (2026-12-28) */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { advanceTime, apply, replayLocalMatch, replayPrefix, takeTurn, waveCleared, wavesCleared, wavesTime } from '@samchess/rules';
import type { BattleState, Intent, RosterEntry, UnitId } from '@samchess/rules';
import { WAVE_CURVE, followWave, makeGradeOpponent, rosterPower, startWaves, waveFoes, wavePower, waveSize } from '../src/index.ts';

const MONTH = '2027-03';
const team = (seed = 3): RosterEntry[] => makeGradeOpponent(5, 'A', 9, seed).entries;

/** 기준 AI가 내 편을 두어 다음 Wave의 문턱까지 */
function clear(s: BattleState): BattleState {
  for (let i = 0; i < 9000 && s.phase !== 'finished'; i++) s = (s.phase === 'control' ? takeTurn(s) : advanceTime(s)).state;
  assert.ok(waveCleared(s), '넘겨야 하는 Wave다');
  return s;
}

test('적은 한 명 · 두 명 · 세 명에서 시작해 다섯까지 늘고, 같은 달이면 모두에게 같다', () => {
  assert.deepEqual([1, 2, 3, WAVE_CURVE.four, WAVE_CURVE.five, 40].map(waveSize), [1, 2, 3, 4, 5, 5]);
  assert.deepEqual(waveFoes(MONTH, 8, []), waveFoes(MONTH, 8, []));
  assert.notDeepEqual(waveFoes(MONTH, 8, []), waveFoes('2027-04', 8, []));
  for (let n = 1; n <= 20; n++) assert.equal(waveFoes(MONTH, n, []).length, waveSize(n));
});

test('내 부대에 든 장수는 적으로 안 나온다', () => {
  const all = waveFoes(MONTH, 10, []).map((e) => e.officer);
  const again = waveFoes(MONTH, 10, all).map((e) => e.officer);
  assert.equal(again.length, 5);
  assert.ok(again.every((o) => !all.includes(o)));
});

test('전투력이 목표를 따라 오르고, 가장 센 부대를 넘으면 HP가 붙는다', () => {
  for (const n of [3, 5, 8, 12]) assert.ok(Math.abs(rosterPower(waveFoes(MONTH, n, [])) - wavePower(n)) <= 25, `Wave ${n}`);
  assert.ok(!waveFoes(MONTH, 10, [])[0]!.bonuses);
  const hp = (n: number): number => (waveFoes(MONTH, n, [])[0]!.bonuses?.[0] as { value: number }).value;
  assert.ok(hp(40) > hp(30) && hp(30) > 0);
});

test('HP · MP · SP · 쓴 아이템 · 날짜가 이어지고, 적은 SP 0 · 내 고유기술은 다시 찬다', () => {
  const mine = team();
  const ended = structuredClone(clear(startWaves(MONTH, 11, mine)));
  const king = ended.units['P1-King' as UnitId]!;
  king.hp = 3; king.mp = 1; king.itemUsed = true; king.uniqueSkillUses = 0;
  king.statuses = [{ status: 'silence' } as never];
  const gone = Object.values(ended.units).find((u) => u.side === 'P1' && u.piece !== 'King')!;
  gone.alive = false; gone.hp = 0;
  ended.sp = { P1: 9, P2: 6 };
  const next = followWave(MONTH, ended, mine)!;
  const now = next.units[king.id]!;
  assert.deepEqual([now.hp, now.mp, now.itemUsed, now.statuses.length], [3, 1, true, 0]);
  const fresh = startWaves(MONTH, 11, mine).units[king.id]!.uniqueSkillUses;
  assert.ok(fresh > 0, '고유기술이 있는 장수로 봐야 한다');
  assert.equal(now.uniqueSkillUses, fresh);
  assert.equal(next.units[gone.id], undefined, '쓰러진 장수는 안 돌아온다');
  assert.deepEqual(next.sp, { P1: 9, P2: 0 });
  assert.deepEqual(next.wave, { n: 2, before: ended.time });
  assert.equal(next.phase, 'running');
  // 둘째 Wave를 넘긴 뒤에도 앞서 빠진 장수 때문에 멈추지 않는다
  now.hp = now.maxHp;
  const third = followWave(MONTH, clear(next), mine)!;
  assert.equal(third.wave!.n, 3);
  assert.equal(wavesCleared(third), 2);
});

test('적 King이 쓰러져도 남은 적이 있으면 안 끝나고, 내 King이 쓰러지면 끝난다', () => {
  const s = startWaves(MONTH, 11, team());
  let two = followWave(MONTH, clear(s), team())!;
  two = structuredClone(two);
  const foe = two.units['P2-King' as UnitId]!;
  foe.alive = false; foe.hp = 0;
  const on = advanceTime(two).state;
  assert.notEqual(on.phase, 'finished');
  const lost = apply(on, 'P1', { t: 'surrender' }).state;
  assert.equal(lost.winner, 'P2');
  assert.equal(followWave(MONTH, lost, team()), null);
  assert.equal(wavesCleared(lost), 1);
});

test('의도만으로 처음부터 다시 두면 Wave를 넘어 같은 판이 나온다', () => {
  const mine = team();
  const input = (humanIntents: readonly Intent[]) => ({
    matchId: `waves-${MONTH}-77`, seed: 77, humanSide: 'P1' as const, rosters: { P1: mine, P2: [] }, deploy: null, humanIntents,
    chain: { open: () => startWaves(MONTH, 77, mine), next: (s: BattleState) => followWave(MONTH, s, mine) },
  });
  const log: Intent[] = [];
  let s = startWaves(MONTH, 77, mine);
  for (let i = 0; i < 9000; i++) {
    if (s.phase === 'finished') { const n = followWave(MONTH, s, mine); if (!n) break; s = n; continue; }
    if (s.phase !== 'control') { s = advanceTime(s).state; continue; }
    const u = s.units[s.activeUnit!]!;
    if (u.side === 'P2') { s = takeTurn(s).state; continue; }
    // 셋째 Wave에서 물러난다. 그전에는 칠 수 있으면 치고 아니면 넘긴다
    const intent: Intent = s.wave!.n === 3 ? { t: 'surrender' } : pick(s);
    log.push(intent);
    s = apply(s, 'P1', intent).state;
  }
  assert.equal(s.phase, 'finished');
  assert.ok(s.wave!.n >= 2, 'Wave를 넘어 봐야 이어 붙이기를 본 것이다');
  const r = replayLocalMatch(input(log));
  assert.ok(r.ok, r.ok ? '' : r.reason);
  assert.deepEqual(r.ok && [wavesCleared(r.state), wavesTime(r.state), r.state.units], [wavesCleared(s), wavesTime(s), s.units]);
  const cut = replayPrefix(input(log.slice(0, -1)));
  assert.ok(cut.ok && cut.state.phase === 'control' && cut.state.wave!.n === s.wave!.n, '끊긴 자리는 그 Wave의 내 차례다');
  assert.equal(replayLocalMatch(input(log.slice(0, -1))).ok, false);
});

/** 기준 AI가 고른 수 가운데 첫 공격만 — 없으면 넘긴다. 이동은 안 한다(적이 다가온다) */
function pick(s: BattleState): Intent {
  const side = s.units[s.activeUnit!]!;
  for (const foe of Object.values(s.units)) {
    if (foe.side !== 'P2' || !foe.alive) continue;
    const intent: Intent = { t: 'attack', targets: [foe.id] };
    try { apply(s, side.side, intent); return intent; } catch { /* 못 친다 */ }
  }
  return { t: 'endTurn' };
}
