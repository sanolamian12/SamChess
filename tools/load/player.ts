/**
 * 부하 시험의 「사람」 (2026-12-17) — 한 판을 사람처럼 두며 낸 의도를 적는다. 서버 재생(`replay.ts`의 `drive`)과 같은 걸음이라
 * 적은 의도를 올리면 서버에서 같은 판이 선다. 대결은 거절한다(서버의 공개 왕복이 없는 길).
 */
import { advanceTime, apply, controllingSide, duelAiIntent, findAttackingSpot, legalMovesFor, nearestEnemy, pickTargets, stepToward, takeTurn } from '@samchess/rules';
import type { BattleState, Intent } from '@samchess/rules';
import { aiBattleState } from '@samchess/meta';
import type { AiBattleState } from '@samchess/meta';

const aiStep = (s: BattleState): BattleState | null => {
  if (s.phase === 'deploy' && !s.ready.P2) return apply(s, 'P2', { t: 'ready' }).state;
  if (s.phase === 'scout' || s.phase === 'running') return advanceTime(s).state;
  if (s.phase === 'control' && s.activeUnit && controllingSide(s, s.units[s.activeUnit]!) !== 'P1') return takeTurn(s, { duels: true }).state;
  if (s.phase === 'duel') { const d = duelAiIntent(s, 'P2'); if (d) return apply(s, 'P2', d).state; }
  return null;
};

export function choose(s: BattleState): Intent {
  if (s.phase === 'deploy') return { t: 'ready' };
  if (s.phase === 'duel') return s.duel?.step === 'offer' ? { t: 'answerChallenge', accept: false } : { t: 'duelFlee' };
  const me = s.activeUnit!;
  const targets = pickTargets(s, me);
  if (targets.length) return { t: 'attack', targets };
  if (!s.activeTurn?.moved && s.units[me]!.piece !== 'King' && legalMovesFor(s, me).length) {
    const to = findAttackingSpot(s, me) ?? stepToward(s, me, nearestEnemy(s, me)?.pos);
    if (to) return { t: 'move', to };
  }
  return { t: 'endTurn' };
}

/** 차례대로 한 수씩 — 판이 끝나면 멈춘다 */
export function* play(ai: AiBattleState): Generator<Intent, BattleState> {
  const first = aiBattleState({ ...ai, intents: [] });
  if (!first.ok) throw new Error(first.reason);
  let s = first.state;
  for (let i = 0; i < 100_000; i++) {
    if (s.phase === 'finished') return s;
    const next = aiStep(s);
    if (next) { s = next; continue; }
    const intent = choose(s);
    s = apply(s, 'P1', intent).state;
    yield intent;
  }
  throw new Error('판이 안 끝났다');
}
