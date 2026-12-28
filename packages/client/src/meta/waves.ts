/** 배수진의 서버 왕복 (2026-12-28) — 시작 · 정산 · 이달의 순위. 옛 전장과 같은 길(`postField`)이라 못 닿으면 물러나지 않고 말한다 */
import type { AiBattleState, PlayerProfile, WavesRanking, WavesReport } from '@samchess/meta';
import type { Intent } from '@samchess/rules';
import { postField } from './ruins.ts';
import { authedFetch } from './storage.ts';

export const startWavesOnServer = (): Promise<{ profile: PlayerProfile; ai?: AiBattleState }> => postField('/waves/start', {});

export const settleWavesOnServer = (humanIntents: readonly Intent[]): Promise<{ profile: PlayerProfile; waves?: WavesReport }> =>
  postField('/battle/ai-result', { humanIntents });

/** 이달의 순위 — 못 닿으면 `null` */
export async function wavesRanking(): Promise<WavesRanking | null> {
  try {
    const res = await authedFetch('/waves/ranking', {});
    return res.ok ? (await res.json()) as WavesRanking : null;
  } catch { return null; }
}
