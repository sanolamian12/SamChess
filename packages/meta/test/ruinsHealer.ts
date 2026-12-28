/**
 * 옛 전장에서 **치료를 챙기는 주인공** — 이릉처럼 싸우기만 해서는 못 이기는 판의 난이도를 잰다 (2026-12-28).
 * 다친 대장부터, 그다음 HP가 적은 아군에게 다가가 「회복」이나 든 약을 쓰고, 고칠 사람이 없거나 MP가 떨어지면 기준 AI로 싸운다.
 * 시험(`ruins.test.ts`)과 도구(`tools/balance_ruins.ts`)가 함께 쓴다.
 */
import { apply, legalMovesFor, takeTurn, validate } from '@samchess/rules';
import type { BattleState, Intent, TacticId, UnitState, Vec2 } from '@samchess/rules';

/** 치료할 줄 알아야 뒤집히는 전장 — 여기서는 「Lv9 C급」이 회복을 배운 장수다 */
export const HEAL_STAGES: ReadonlySet<string> = new Set(['yuk-son']);
export const HEAL = 'hoe-bok' as TacticId;

const far = (a: Vec2, b: Vec2): number => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

export function healerTurn(s: BattleState): BattleState {
  const me = s.units[s.activeUnit!]!;
  if (me.control) return takeTurn(s).state;
  const hurt = Object.values(s.units)
    .filter((u) => u.side === me.side && u.alive && u.id !== me.id && u.hp <= u.maxHp * 0.6)
    .sort((a, b) => Number(b.piece === 'King') - Number(a.piece === 'King') || a.hp - b.hp);
  const heal = (at: BattleState): BattleState | null => {
    for (const u of hurt as UnitState[]) {
      for (const x of [{ t: 'useItem', target: u.id }, { t: 'castTactic', tactic: HEAL, target: u.id }] as Intent[]) {
        if (validate(at, me.side, x).ok) return apply(at, me.side, x).state;
      }
    }
    return null;
  };
  const now = heal(s);
  if (now) return now;
  const goal = hurt[0]?.pos;
  if (!goal || !me.tactics.includes(HEAL) || me.mp < 2) return takeTurn(s).state;
  const to = legalMovesFor(s, me.id).sort((a, b) => far(a, goal) - far(b, goal))[0];
  if (!to || far(to, goal) >= far(me.pos, goal) || !validate(s, me.side, { t: 'move', to }).ok) return takeTurn(s).state;
  const moved = apply(s, me.side, { t: 'move', to }).state;
  if (moved.phase !== 'control' || moved.activeUnit !== me.id) return moved;
  return heal(moved) ?? apply(moved, me.side, { t: 'endTurn' }).state;
}
