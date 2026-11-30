/**
 * 여러 회귀가 함께 쓰는 계정 준비물.
 */

import type { OfficerId, PieceType } from '@samchess/rules';
import { officerById, officersByGrade } from '@samchess/data';
import { addSquad, newInstance, officerDuty, squadAt } from '../src/index.ts';
import type { PlayerProfile, RosterPick, SquadRole } from '../src/index.ts';

const PIECES: readonly PieceType[] = ['King', 'Rock', 'Bishop', 'Knight', 'Queen'];

/**
 * **칸 둘을 채운다**(공격대 · 수비대, 2026-11-30 부대 통합) — 수비군이 서서 [출정하기]가 열리고(`sortieGate`)
 * 공격대로 출정할 수 있다. **한 장수는 한 부대에만 선다** — 두 부대는 서로 다른 장수다.
 * 아직 어디에도 안 선 보유 장수의 앞에서부터 쓰고, 헌제(E)는 King에 세우지 않는다. 모자라면 D급 장수를 계정에 더한다.
 * 이미 찬 칸은 건너뛴다. 인원은 칸마다 3(기본) ~ 5.
 */
export function withGarrisons(
  profile: PlayerProfile, size: Partial<Record<SquadRole, number>> = {},
): PlayerProfile {
  let p = profile;
  for (const role of ['attack', 'defense'] as const) {
    if (squadAt(p, role)) continue;
    const n = size[role] ?? 3;
    const free = (): OfficerId[] => (Object.keys(p.roster) as OfficerId[]).filter((id) => officerDuty(p, id) === null);
    const spare = officersByGrade('D').map((o) => o.id as OfficerId).filter((id) => !p.roster[id]);
    while (free().length < n) {
      const id = spare.shift();
      if (!id) throw new Error('부대를 짤 장수가 모자란다');
      p = { ...p, roster: { ...p.roster, [id]: newInstance(id) } };
    }
    const ids = free();
    const king = ids.find((id) => officerById.get(id)?.grade !== 'E');
    if (!king) throw new Error('King에 세울 장수가 없다');
    const rest = ids.filter((id) => id !== king);
    const picks: RosterPick[] = [king, ...rest.slice(0, n - 1)].map((officer, i) => ({ piece: PIECES[i]!, officer }));
    p = addSquad(p, { role, picks }).profile;
  }
  return p;
}
