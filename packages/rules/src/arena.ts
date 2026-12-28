/**
 * 비무대의 1:1 연승전 (2026-12-28, 중원 — `Design/중원_기획.md` §4-2)
 *
 * 싸움 하나가 판 하나다(`scenario: 'arena'`, 양쪽 한 명씩). 진 장수가 내려가고 **이긴 장수는 남아** 다음 상대와 싸운다 —
 * `nextBout()`이 끝난 판에서 다음 판을 만든다. 한쪽이 다 내려가면 끝이다.
 *
 * - **이어지는 것** — 남은 장수의 HP · MP · 쓴 아이템 · **고유기술 남은 횟수**(배수진과 다르다) · 한 번 버틴 것, 두 진영의 SP, 흐른 날짜(`arena.before`).
 * - **새로 서는 것** — 자리 · WT. 걸려 있던 상태는 걷힌다.
 * - **대장(King)은 언제나 맨 나중에 나온다.** 그래서 King이 쓰러지면 지는 것이 곧 다 내려간 것이다.
 * - 한 싸움이 30일(`ARENA_TIME_LIMIT`)을 채우면 남은 HP가 적은 쪽이 내려간다. 똑같으면 **둘 다** 내려간다.
 *
 * ★ **차례는 판에 싣지 않는다.** 상대가 누구를 언제 내보내는지는 나올 때까지 비밀이라, 명단은 판정 주체만 들고 판에는 남은 수(`left`)만 있다.
 */
import { createBattle } from './battle.ts';
import { carryUnit, lineupBonuses } from './waves.ts';
import type { BattleConfig, BattleState, RosterEntry, Side, UnitId } from './types.ts';

export const ARENA_FIELD = { board: { x: 9, y: 9 }, y: { P1: 7, P2: 1 } } as const;

/** 싸움이 끝나고 다음 장수가 나오기까지 — 쓰러지는 장면과 「다음 상대」 장면이 도는 동안. 서버가 재고 화면이 같은 값을 쓴다 */
export const ARENA_BREAK_MS = 5_000;

/** 두 사람이 정한 차례 — 앞에서부터 나온다. 맨 끝은 King이다 */
export type ArenaLines = Readonly<Record<Side, readonly RosterEntry[]>>;

/** King을 맨 끝으로 — 나머지는 온 차례 그대로 */
export const kingLast = <T extends { piece: string }>(line: readonly T[]): T[] =>
  [...line.filter((e) => e.piece !== 'King'), ...line.filter((e) => e.piece === 'King')];

/** 끝난 싸움에서 내려가는 쪽 */
const falls = (state: BattleState, side: Side): boolean => state.winner !== side;

/** 이 싸움까지 끝낸 뒤 양쪽에 남은 장수 수(지금 싸우는 장수도 센다) */
export function arenaLeft(state: BattleState): Record<Side, number> {
  const a = state.arena!;
  const over = state.phase === 'finished';
  return { P1: a.left.P1 - (over && falls(state, 'P1') ? 1 : 0), P2: a.left.P2 - (over && falls(state, 'P2') ? 1 : 0) };
}

/** 연승전이 끝났는가 — 항복은 남은 장수와 무관하게 끝이다. `winner`가 `null`이면 무승부 */
export function arenaResult(state: BattleState): { winner: Side | null } | null {
  if (state.phase !== 'finished') return null;
  if (state.outcome === 'surrender') return { winner: state.winner };
  const left = arenaLeft(state);
  if (left.P1 > 0 && left.P2 > 0) return null;
  return { winner: left.P1 > 0 ? 'P1' : left.P2 > 0 ? 'P2' : null };
}

/** 첫 싸움부터 흐른 시간 */
export const arenaTime = (state: BattleState): number => (state.arena?.before ?? 0) + state.time;

export function openArena(input: Pick<BattleConfig, 'matchId' | 'seed'> & { lines: ArenaLines }): BattleState {
  const { lines } = input;
  for (const side of ['P1', 'P2'] as const) {
    if (lines[side].at(-1)?.piece !== 'King') throw new Error(`${side}: 비무대의 마지막 차례는 King이다`);
  }
  return stage(input.matchId, input.seed, lines, { P1: 0, P2: 0 }, { n: 1, before: 0, left: { P1: lines.P1.length, P2: lines.P2.length } });
}

/** 다음 싸움 — 이긴 장수는 이어 서고, 내려간 쪽은 차례의 다음 장수가 나온다 */
export function nextBout(state: BattleState, lines: ArenaLines): BattleState {
  if (!state.arena || state.phase !== 'finished' || arenaResult(state)) throw new Error('다음 싸움이 없다');
  const left = arenaLeft(state);
  const n = state.arena.n + 1;
  const next = stage(state.matchId, (state.seed + n * 7919) >>> 0, lines,
    { P1: lines.P1.length - left.P1, P2: lines.P2.length - left.P2 }, { n, before: arenaTime(state), left });
  for (const side of ['P1', 'P2'] as const) {
    if (!falls(state, side)) {
      const was = Object.values(state.units).find((u) => u.side === side)!;
      const now = next.units[was.id]!;
      carryUnit(was, now);
      now.uniqueSkillUses = was.uniqueSkillUses;
    }
    next.sp[side] = Math.min(state.sp[side], next.spCap[side]);
  }
  return next;
}

function stage(
  matchId: string, seed: number, lines: ArenaLines, at: Record<Side, number>, arena: NonNullable<BattleState['arena']>,
): BattleState {
  const one = (side: Side): RosterEntry[] => [lineupBonuses(lines[side][at[side]]!, lines[side])];
  const rosters = { P1: one('P1'), P2: one('P2') };
  const state = createBattle({ matchId, seed, scenario: 'arena', rosters });
  const { board, y } = ARENA_FIELD;
  for (const side of ['P1', 'P2'] as const) {
    state.units[`${side}-${rosters[side][0]!.piece}` as UnitId]!.pos = { x: Math.floor(board.x / 2), y: y[side] };
  }
  return { ...state, boardSize: { ...board }, phase: 'running', ready: { P1: true, P2: true }, arena };
}
