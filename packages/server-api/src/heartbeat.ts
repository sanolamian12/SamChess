/**
 * **서버의 「살아 있음」 — 갑자기 꺼진 구간을 적는다** (2026-12-18 기획자, 규칙은 meta `maintenance.ts`의 `crashGap`)
 *
 * 게임 API가 10초마다 `server_beats`에 지금 시각을 적는다. 적기 전에 앞의 기록을 보고, 그 사이가 5분(`CRASH_GAP_MS`)을 넘으면
 * 그 사이를 `outages`의 `crash`로 적는다 — 그러면 그동안 진행 중이던 AI 대전 · 공성전 · 단계전 · 도적떼가 점검과 같이 무효 + 환불이 된다
 * (계정을 읽는 순간의 정산, `syncAtServer`). 짧은 끊김(자동 재시작)은 적지 않는다 — 판은 그대로 이어 둔다.
 *
 * 프로세스가 죽었다 뜬 것만이 아니라 **DB에 못 닿은 동안 · 프로세스가 멈춘 동안**도 같은 셈으로 잡힌다(다음 기록이 앞의 기록을 본다).
 * 시각은 전부 **DB 시계**다(같은 트랜잭션) — 서버가 여럿이어도 한 시계로 잰다. 게임 API가 여럿이면 한 줄을 함께 쓴다(하나라도 살아 있으면 끊긴 게 아니다).
 */
import { crashGap } from '@samchess/meta';
import { pool } from './db.ts';
import { outagesNow, refreshOutages } from './maintenance.ts';

const BEAT_MS = 10_000;
const NAME = 'game-api';

let timer: ReturnType<typeof setInterval> | null = null;

/** 한 번 적는다 — 끊긴 구간이 있었으면 그것도 적고 `true` */
export async function beat(): Promise<boolean> {
  const c = await pool.connect();
  try {
    await c.query('begin');
    const r = await c.query<{ last: Date | null; now: Date }>(
      'select (select beat_at from server_beats where name = $1 for update) as last, now() as now', [NAME]);
    const { last, now } = r.rows[0]!;
    const gap = last ? crashGap(last.getTime(), now.getTime(), outagesNow()) : null;
    if (gap) {
      const min = Math.round((gap.endAt - gap.startAt) / 60_000);
      await c.query(`insert into outages (kind, start_at, end_at, note) values ('crash', $1, $2, $3)`,
        [new Date(gap.startAt), new Date(gap.endAt), `자동 기록 — 약 ${min}분 동안 서버가 꺼져 있었다`]);
      console.warn(`[heartbeat] 서버가 약 ${min}분 꺼져 있었다 — 그동안 진행 중이던 판은 무효 + 환불로 정산된다`);
    }
    await c.query(`insert into server_beats (name, beat_at) values ($1, now())
      on conflict (name) do update set beat_at = excluded.beat_at`, [NAME]);
    await c.query('commit');
    if (gap) await refreshOutages();
    return gap !== null;
  } catch (e) {
    await c.query('rollback').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

/**
 * 켤 때 한 번(요청을 받기 전에 — 끊긴 구간을 먼저 알아야 그 판을 패배로 정산하지 않는다), 그 뒤 10초마다. `loadOutages()` 뒤에 부른다
 * (점검으로 내린 사이를 「갑자기 꺼짐」으로 적지 않으려면 점검 목록이 있어야 한다). 켤 때 표가 없으면 던진다 — `db:migrate`가 먼저다.
 */
export async function startHeartbeat(): Promise<void> {
  await beat();
  timer ??= setInterval(() => {
    beat().catch((e) => console.warn('[heartbeat] 못 적었다', e instanceof Error ? e.message : e));
  }, BEAT_MS);
  timer.unref?.();
}
