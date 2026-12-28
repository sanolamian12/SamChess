/** 비무대의 1:1을 끝까지 두는 단순한 수 — `smoke_arena.ts` · `arena_ux.ts`가 함께 쓴다 (2026-12-28) */
import { legalMovesFor, legalTargetsFor, validate } from '@samchess/rules';
import type { BattleState, Intent, Vec2 } from '@samchess/rules';

/** 칠 수 있으면 치고, 아니면 칠 수 있는 칸 → 더 가까운 칸으로 간다 */
export function nextIntent(state: BattleState): Intent {
  const me = state.units[state.activeUnit!]!;
  const hits = (s: BattleState): Intent | null => {
    const target = legalTargetsFor(s, me.id)[0];
    const hit: Intent = { t: 'attack', targets: target ? [target] : [] };
    return target && validate(s, me.side, hit).ok ? hit : null;
  };
  const now = hits(state);
  if (now) return now;
  const foe = Object.values(state.units).find((u) => u.side !== me.side && u.alive)!;
  const far = (p: Vec2): number => Math.hypot(p.x - foe.pos.x, p.y - foe.pos.y);
  const canGo = legalMovesFor(state, me.id).filter((to) => validate(state, me.side, { t: 'move', to }).ok);
  const strike = canGo.find((to) => hits({ ...state, units: { ...state.units, [me.id]: { ...me, pos: to } } }));
  const to = strike ?? canGo.filter((p) => far(p) < far(me.pos)).sort((x, y) => far(x) - far(y))[0];
  return to ? { t: 'move', to } : { t: 'endTurn' };
}
