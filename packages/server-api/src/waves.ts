/**
 * 배수진의 서버 몫 — 시작 · 달마다의 순위 (2026-12-28, 규칙은 meta `wavesRun.ts`).
 *
 * 싸우는 동안과 정산은 AI 대전의 길 그대로다(`/battle/ai-intents` · `/battle/ai-result`). 순위는 `waves_scores` 표 — 달마다 계정당 한 줄이고,
 * **계정을 쓰는 트랜잭션이** 그달 기록이 바뀐 것을 보고 적는다(`profileStore.ts`). 정산 라우트가 아니라 거기인 까닭: 끊긴 채 시간이 지난 판은
 * 계정을 읽는 순간 정산된다. 지난 달의 줄도 남는다 — 홈페이지가 읽을 자리다.
 */
import { randomInt } from 'node:crypto';
import type { PoolClient } from 'pg';
import { startWavesRun, waveMonth } from '@samchess/meta';
import type { AiBattleState, PlayerProfile, WavesRankRow, WavesRanking } from '@samchess/meta';
import type { AiAction } from './aiBattle.ts';
import { pool } from './db.ts';
import { mutateProfile } from './profileStore.ts';
import { sameJson } from './sameJson.ts';

type Started = AiAction<{ profile: PlayerProfile; ai: AiBattleState }>;

/** 싸우기 시작한다 — 시드는 서버가 뽑는다. 부대는 군막에 저장된 것이라 받을 값이 없다 */
export async function startWavesAction(uid: string): Promise<Started> {
  const now = Date.now();
  const seed = randomInt(0, 2 ** 31);
  return mutateProfile<Started>(uid, (profile) => {
    if (!profile) return { next: null, value: { ok: false, status: 404, reason: 'no profile' } };
    const r = startWavesRun(profile, seed, now);
    if (!r.ok) return { next: null, value: { ok: false, status: 409, reason: r.reason, ...(r.code ? { code: r.code } : {}), ...(r.params ? { params: r.params } : {}) } };
    return { next: r.profile, value: { ok: true, profile: r.profile, ai: r.ai } };
  });
}

/** 그달 기록이 바뀌었으면 순위 표에 적는다 — 더 나은 기록만 받는다 */
export async function syncWavesScore(tx: PoolClient, uid: string, before: PlayerProfile | null, after: PlayerProfile): Promise<void> {
  const w = after.jungwon?.waves;
  if (!w || sameJson(w, before?.jungwon?.waves ?? null)) return;
  await tx.query(
    `insert into waves_scores (month, uid, waves, time, at) values ($1, $2, $3, $4, to_timestamp($5 / 1000.0))
     on conflict (month, uid) do update set waves = excluded.waves, time = excluded.time, at = excluded.at
      where (excluded.waves, -excluded.time) > (waves_scores.waves, -waves_scores.time)`,
    [w.month, uid, w.now.waves, w.now.time, w.now.at]);
}

/** 순위에 보이는 줄 수 */
const WAVES_TOP = 50;

/** 이달의 순위 — 앞에서 쉰 줄과 내 줄. 도시 이름은 순위 점수 표에서 온다(계정을 통째로 안 읽는다) */
export async function wavesRanking(uid: string): Promise<WavesRanking> {
  const month = waveMonth(Date.now());
  const r = await pool.query<WavesRankRow & { uid: string }>(
    `select * from (
       select w.uid, s.city_name as "cityName", w.waves, w.time, (row_number() over (order by w.waves desc, w.time, w.at, w.uid))::int as rank
         from waves_scores w join rank_scores s on s.uid = w.uid where w.month = $1) x
      where rank <= $2 or uid = $3 order by rank`, [month, WAVES_TOP, uid]);
  const row = ({ rank, cityName, waves, time }: WavesRankRow): WavesRankRow => ({ rank, cityName, waves, time });
  const mine = r.rows.find((x) => x.uid === uid);
  return { month, rows: r.rows.filter((x) => x.rank <= WAVES_TOP).map(row), mine: mine ? row(mine) : null };
}
