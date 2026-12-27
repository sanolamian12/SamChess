/**
 * 옛 전장의 서버 몫 — 시작 · 순위 (2026-12-28, 규칙은 meta `ruinsRun.ts`).
 *
 * 싸우는 동안과 정산은 AI 대전의 길 그대로다(`/battle/ai-intents` · `/battle/ai-result`). 순위는 `ruins_scores` 표 —
 * 전장마다 계정당 한 줄이고, 정산이 최고점을 넘은 **같은 트랜잭션에서** 적는다(`aiBattle.ts`). 계정을 통째로 읽어 줄 세우지 않는다.
 */
import { randomInt } from 'node:crypto';
import type { PoolClient } from 'pg';
import { startRuins } from '@samchess/meta';
import type { AiBattleState, PlayerProfile, RuinsBest } from '@samchess/meta';
import type { OfficerId } from '@samchess/rules';
import type { AiAction } from './aiBattle.ts';
import { pool } from './db.ts';
import { mutateProfile } from './profileStore.ts';

type Started = AiAction<{ profile: PlayerProfile; ai: AiBattleState }>;

/** 싸우기 시작한다 — 시드는 서버가 뽑는다. 도적떼는 여기서 출몰시키지 않는다(이미 와 있으면 막힌다) */
export async function startRuinsAction(uid: string, id: string, officer: OfficerId): Promise<Started> {
  const now = Date.now();
  const seed = randomInt(0, 2 ** 31);
  return mutateProfile<Started>(uid, (profile) => {
    if (!profile) return { next: null, value: { ok: false, status: 404, reason: 'no profile' } };
    const r = startRuins(profile, id, officer, seed, now);
    if (!r.ok) return { next: null, value: { ok: false, status: 409, reason: r.reason, ...(r.code ? { code: r.code } : {}), ...(r.params ? { params: r.params } : {}) } };
    return { next: r.profile, value: { ok: true, profile: r.profile, ai: r.ai } };
  });
}

/** 최고점을 적는다 — 더 높을 때만 바뀐다 */
export async function saveRuinsScore(tx: PoolClient, uid: string, id: string, best: RuinsBest): Promise<void> {
  await tx.query(
    `insert into ruins_scores (uid, stage, score, officer, level, at) values ($1, $2, $3, $4, $5, to_timestamp($6 / 1000.0))
     on conflict (uid, stage) do update set score = excluded.score, officer = excluded.officer, level = excluded.level, at = excluded.at
      where ruins_scores.score < excluded.score`,
    [uid, id, best.score, best.officer, best.level, best.at]);
}

/** 전장마다 내 순위 — 기록이 없는 전장은 빠진다. 같은 점수면 먼저 세운 쪽이 앞이다 */
export async function myRuinsRanks(uid: string): Promise<Record<string, number>> {
  const r = await pool.query<{ stage: string; rank: number }>(
    `select me.stage, (select count(*)::int + 1 from ruins_scores s
        where s.stage = me.stage and (s.score > me.score or (s.score = me.score and s.at < me.at))) as rank
       from ruins_scores me where me.uid = $1`, [uid]);
  return Object.fromEntries(r.rows.map((x) => [x.stage, x.rank]));
}
