/**
 * 배수진의 Wave 이어 붙이기 (2026-12-28, 중원 — `Design/중원_기획.md` §4-3)
 *
 * 한 Wave가 판 하나다(`scenario: 'waves'`). 적을 **모두** 쓰러뜨리면 그 판이 P1의 승리로 끝나고, `nextWave()`가 끝난 판에서 다음 판을 만든다.
 *
 * - **이어지는 것** — HP · MP · 진영 SP · 쓴 아이템 · 한 번 버틴 것(적로) · 흐른 날짜(`wave.before`). 쓰러진 장수는 안 돌아온다.
 * - **새로 서는 것** — 자리 · WT · 고유기술 횟수. 걸려 있던 상태는 걷힌다. SP가 이어지는데 고유기술이 판 내내 한 번이면 이어진 SP를 쓸 데가 없다.
 * - 적은 언제나 SP 0에서 시작한다.
 *
 * 적의 명단은 밖에서 받는다 — 얼마나 센 부대가 오는가는 계정 쪽(`@samchess/meta`의 `waves.ts`)이 정한다.
 */
import { createBattle } from './battle.ts';
import type { BattleConfig, BattleState, RosterEntry, UnitId, UnitState } from './types.ts';

/** 물에 갇힌 진 — 대전 판(25 × 15)보다 좁다. 넓으면 서로 다가가는 데만 차례를 쓴다 */
export const WAVE_FIELD = { board: { x: 13, y: 11 }, mineY: 8, foeY: 2 };

/** 다음 Wave로 갈 수 있는 판인가 — 적을 다 쓰러뜨리고 끝난 배수진 */
export const waveCleared = (state: BattleState): boolean =>
  state.scenario === 'waves' && state.phase === 'finished' && state.winner === 'P1';

/** 판이 시작된 뒤 흐른 시간 전부 — 앞 Wave들의 것까지 */
export const wavesTime = (state: BattleState): number => (state.wave?.before ?? 0) + state.time;

/** 넘긴 Wave의 수 — 지금 막 넘긴 것까지 */
export const wavesCleared = (state: BattleState): number => (state.wave ? state.wave.n - (waveCleared(state) ? 0 : 1) : 0);

/** 첫 Wave */
export function openWaves(input: Pick<BattleConfig, 'matchId' | 'seed'> & { mine: RosterEntry[]; foes: RosterEntry[] }): BattleState {
  return stage(input.matchId, input.seed, input.mine, input.foes, 1, 0);
}

/**
 * 다음 Wave — `mine`은 **처음 나선 명단 전체**다. 살아 있는 장수만 다시 세우되, 「함께 나서면」 켜지는 컬렉션은 처음 명단으로 판정한다
 * (판이 시작될 때 켜져 판 내내 간다).
 */
export function nextWave(state: BattleState, mine: readonly RosterEntry[], foes: RosterEntry[]): BattleState {
  if (!waveCleared(state) || !state.wave) throw new Error('아직 넘기지 않은 Wave다');
  // 앞 Wave에서 쓰러진 장수는 그 뒤의 판에 아예 없다
  const old = (e: RosterEntry): UnitState | undefined => state.units[`P1-${e.piece}` as UnitId];
  const alive = mine.filter((e) => old(e)?.alive).map((e) => lineupBonuses(e, mine));
  const n = state.wave.n + 1;
  const next = stage(state.matchId, (state.seed + n * 7919) >>> 0, alive, foes, n, wavesTime(state));
  for (const e of alive) {
    const was = old(e)!;
    carryUnit(was, next.units[was.id]!);
  }
  next.sp.P1 = Math.min(state.sp.P1, next.spCap.P1);
  return next;
}

/** 「함께 나서면」 켜지는 컬렉션을 **처음 나선 명단**으로 굳힌다 — 뒤의 판에는 그 장수가 없어도 판 내내 간다 */
export function lineupBonuses(e: RosterEntry, lineup: readonly RosterEntry[]): RosterEntry {
  if (!e.bonuses) return e;
  const here = new Set(lineup.map((r) => r.officer));
  return {
    ...e,
    bonuses: e.bonuses
      .filter((b) => !b.with || b.with.filter((o) => here.has(o)).length >= (b.min ?? b.with.length))
      .map(({ with: _w, min: _m, ...b }) => b as NonNullable<RosterEntry['bonuses']>[number]),
  };
}

/** 앞 판에서 이어지는 장수의 몫 — HP · MP · 쓴 아이템 · 한 번 버틴 것 */
export function carryUnit(was: UnitState, now: UnitState): void {
  now.hp = Math.min(was.hp, now.maxHp);
  now.mp = Math.min(was.mp, now.maxMp);
  if (was.itemUsed) now.itemUsed = true;
  if (was.survivedOnce) now.survivedOnce = true;
}

/** 배치 · 정찰 없이 곧장 시간이 흐른다 — 부대는 군막에서 꾸리고 들어온다 */
function stage(matchId: string, seed: number, mine: RosterEntry[], foes: RosterEntry[], n: number, before: number): BattleState {
  const state = createBattle({ matchId, seed, scenario: 'waves', rosters: { P1: mine, P2: foes }, ai: { P2: 'raid' } });
  const { board } = WAVE_FIELD;
  for (const [side, rows, y] of [['P1', mine, WAVE_FIELD.mineY], ['P2', foes, WAVE_FIELD.foeY]] as const) {
    rows.forEach((e, i) => { state.units[`${side}-${e.piece}` as UnitId]!.pos = { x: Math.round((board.x / rows.length) * (i + 0.5) - 0.5), y }; });
  }
  return { ...state, boardSize: { ...board }, phase: 'running', ready: { P1: true, P2: true }, wave: { n, before }, sp: { ...state.sp, P2: 0 } };
}
