/** 배수진을 사람 대신 둔다 — 칠 수 있으면 치고 아니면 넘긴다. 시험과 눈 확인 도구(`tools/waves_ux.ts`)가 함께 쓴다 */
import { advanceTime, apply, takeTurn, wavesCleared } from '@samchess/rules';
import type { BattleState, Intent, OfficerId } from '@samchess/rules';
import { followWave, startWaves, tacticChoices } from '../src/index.ts';
import type { AiBattleState, PlayerProfile } from '../src/index.ts';

function pick(s: BattleState): Intent {
  for (const foe of Object.values(s.units)) {
    if (foe.side !== 'P2' || !foe.alive) continue;
    const intent: Intent = { t: 'attack', targets: [foe.id] };
    try { apply(s, 'P1', intent); return intent; } catch { /* 못 친다 */ }
  }
  return { t: 'endTurn' };
}

/** 그 Wave에 들어서면(또는 판이 끝나면) 멈춘다. `cuts[n]`은 `n`째 Wave에 들어섰을 때까지 낸 수의 수 */
export function playWaves(ai: AiBattleState, stopAt: number): { log: Intent[]; state: BattleState; cuts: Record<number, number> } {
  const { month } = ai.waves!;
  const mine = ai.entries!;
  const log: Intent[] = [];
  const cuts: Record<number, number> = {};
  let s = startWaves(month, ai.seed, mine);
  for (let i = 0; i < 9000; i++) {
    if (s.phase === 'finished') {
      const n = followWave(month, s, mine);
      if (!n) break;
      s = n;
      cuts[wavesCleared(s) + 1] = log.length;
      if (wavesCleared(s) + 1 >= stopAt) break;
      continue;
    }
    if (s.phase !== 'control') { s = advanceTime(s).state; continue; }
    if (s.units[s.activeUnit!]!.side === 'P2') { s = takeTurn(s).state; continue; }
    const intent = pick(s);
    log.push(intent);
    s = apply(s, 'P1', intent).state;
  }
  return { log, state: s, cuts };
}

/** 그 장수들을 `level`까지 키운다 — 능력은 HP · AT를 번갈아, 책략은 공격 쪽 */
export function grown(p: PlayerProfile, officers: readonly OfficerId[], level: number): PlayerProfile {
  const growth = Array.from({ length: level - 1 }, (_, i) => ({ stat: i % 2 ? 'at' as const : 'hp' as const, tactics: [...Object.values(tacticChoices(i + 2))[0]!] }));
  return { ...p, roster: { ...p.roster, ...Object.fromEntries(officers.map((o) => [o, { ...p.roster[o]!, level, growth }])) } };
}
