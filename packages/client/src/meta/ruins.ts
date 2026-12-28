/**
 * 옛 전장의 서버 왕복 (2026-12-28) — 시작 · 순위 · 정산. 싸우는 동안은 AI 대전의 덧붙이기(`/battle/ai-intents`) 그대로다.
 *
 * 전공 · 군량 · 판이 모두 서버 소유라 **못 닿으면 물러나지 않고 말한다**(도적떼와 같은 결).
 */
import { migrateProfile } from '@samchess/meta';
import type { AiBattleState, PlayerProfile, ReasonParams, RuinsReport, WavesReport } from '@samchess/meta';
import type { Intent, OfficerId } from '@samchess/rules';
import { t } from '../i18n/index.ts';
import { reasonText } from '../i18n/reason.ts';
import { authedFetch, pendingSave } from './storage.ts';

/** 중원의 싸움터가 함께 쓴다 — 배수진은 `meta/waves.ts` */
export async function postField(path: string, body: unknown): Promise<{ profile: PlayerProfile; ai?: AiBattleState; ruins?: RuinsReport; waves?: WavesReport }> {
  // 방금 군막에서 들려 보낸 것이 먼저 닿아야 한다 — 서버는 그 순간의 계정으로 판을 굳힌다
  await pendingSave();
  let res: Response;
  try {
    res = await authedFetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    throw new Error(t('raid.unreachable'));
  }
  const json = (await res.json().catch(() => ({}))) as
    { error?: string; reason?: string; code?: string; params?: ReasonParams; profile?: unknown; ai?: AiBattleState; ruins?: RuinsReport; waves?: WavesReport };
  const profile = res.ok ? migrateProfile(json.profile) : null;
  if (!profile) {
    throw new Error(reasonText({
      reason: json.reason ?? json.error ?? `${path} → ${res.status}`, ...(json.code ? { code: json.code } : {}), ...(json.params ? { params: json.params } : {}),
    }));
  }
  return { profile, ...(json.ai ? { ai: json.ai } : {}), ...(json.ruins ? { ruins: json.ruins } : {}), ...(json.waves ? { waves: json.waves } : {}) };
}

export const startRuinsOnServer = (id: string, officer: OfficerId): Promise<{ profile: PlayerProfile; ai?: AiBattleState }> => postField('/ruins/start', { id, officer });

export const settleRuinsOnServer = (humanIntents: readonly Intent[]): Promise<{ profile: PlayerProfile; ruins?: RuinsReport }> =>
  postField('/battle/ai-result', { humanIntents });

/** 전장마다 내 순위 — 못 닿으면 빈 표(순위 글만 안 선다) */
export async function ruinsRanks(): Promise<Partial<Record<string, number>>> {
  try {
    const res = await authedFetch('/ruins/ranks', {});
    return res.ok ? ((await res.json()) as { ranks: Record<string, number> }).ranks : {};
  } catch { return {}; }
}
