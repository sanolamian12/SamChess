/**
 * **수성 성공의 출정록 점수** (2026-12-28 기획자 — 막아 낸 판마다 2점, meta `scorePassHeld`).
 *
 * 공격자의 정산은 방어자의 계정 행을 안 잡으므로(방어 기록만 덧붙인다, `siege.ts`) **방어자 본인이 닿은 순간**(`GET /profile` · 접속 핑)에 센다.
 * 이번 시즌이 열린 뒤 막은 판을 방어 기록에서 통째로 세고, 계정의 `pass.held`(이미 센 수)와의 차이만 얹는다 — 겹쳐 불러도 한 번이고
 * 새 표 · 칸이 없다. 「막아 냈다」는 병영의 수성 성공(`defenseSummary`)과 같은 `winner = 'P2'`라 공격대 인원은 안 가린다.
 */
import { passAt, scorePassHeld, seasonAt } from '@samchess/meta';
import type { PassState, PlayerProfile } from '@samchess/meta';
import { pool } from './db.ts';
import { mutateProfile } from './profileStore.ts';

/** 핑마다 표를 안 두드리게 — 접속 중인 도시는 공성전을 안 받아, 켜 둔 동안에는 들어오기 전에 시작된 판만 늘어난다 */
const RECHECK_MS = 10 * 60_000;
const seen = new Map<string, number>();

export async function deliverPassHeld(uid: string, nowMs: number): Promise<void> {
  if (nowMs - (seen.get(uid) ?? 0) < RECHECK_MS) return;
  await scoreHeldNow(uid, nowMs);
  seen.set(uid, nowMs);
}

/** 기억을 안 거치고 바로 — 들어올 때 부른다. 실패해도 다음에 다시 세므로 부른 쪽은 그대로 간다 */
export async function scoreHeldNow(uid: string, nowMs: number): Promise<void> {
  const season = seasonAt(nowMs);
  if (!season) return;
  try {
    // 잠그기 전에 가볍게 — 늘어난 것이 없으면 계정을 안 연다
    const r = await pool.query<{ pass: PassState | null; held: number }>(
      `select data->'pass' as pass,
              (select count(*)::int from defense_log where defender_id = $1 and winner = 'P2' and at >= $2 and at < $3) as held
         from profiles where uid = $1`, [uid, new Date(season.openAt), new Date(season.closeAt)]);
    const row = r.rows[0];
    if (!row || row.held <= (passAt({ pass: row.pass ?? undefined } as PlayerProfile, nowMs)?.held ?? 0)) return;
    await mutateProfile<null>(uid, (cur) => ({ next: cur ? scorePassHeld(cur, row.held, nowMs) : null, value: null }));
  } catch (e) {
    console.warn('수성 성공 점수 실패 — 다음에', e instanceof Error ? e.message : e);
  }
}
