/**
 * **서버가 멈춘 구간 — 점검 예약** (2026-12-18 기획자, 규칙은 meta `maintenance.ts`)
 *
 * 표는 `outages`(`sql/schema.sql`) — 한 줄이 한 구간이다. 관리자 「시스템 · 점검」이 넣고(사유 · 감사 로그), 시작 전이면 지운다.
 * 시작한 구간은 지우지 않는다 — 계정을 읽는 순간의 정산(`syncAtServer`)이 「이 판의 가운데에 구간이 끼었나」를 이 목록으로 보므로,
 * 오래 안 들어온 사람의 판도 몇 주 뒤에 같은 판정을 받는다. 구간은 한 달에 몇 줄이라 통째로 읽는다.
 *
 * **정산은 동기 함수**라 목록을 메모리에 들고 있다 — 10초마다 다시 읽는다. 게임 API · 관리자 API 둘 다 켤 때 읽고 나서 요청을 받는다
 * (`loadOutages`) — 빈 목록으로 정산하면 점검으로 끊긴 판이 패배로 굳는다. 못 읽으면 앞의 목록을 쓴다.
 */
import { isOutage, nextMaintenance } from '@samchess/meta';
import type { Outage } from '@samchess/meta';
import type { PoolClient } from 'pg';
import { pool } from './db.ts';

const REFRESH_MS = 10_000;

/** 표의 한 줄 — 관리자 화면이 지울 때 `id`를 쓴다 */
export interface OutageRow extends Outage {
  id: string;
  note: string;
}

let rows: OutageRow[] = [];
let timer: ReturnType<typeof setInterval> | null = null;

async function readOutages(q: PoolClient | typeof pool = pool): Promise<OutageRow[]> {
  const r = await q.query<{ id: string; kind: string; start_at: Date; end_at: Date; note: string }>(
    'select id::text, kind, start_at, end_at, note from outages order by start_at');
  return r.rows
    .map((x) => ({ id: x.id, kind: x.kind, startAt: x.start_at.getTime(), endAt: x.end_at.getTime(), note: x.note }))
    .filter((x): x is OutageRow => isOutage(x));
}

/** 다시 읽는다 — 실패하면 앞의 목록을 그대로 둔다 */
export async function refreshOutages(): Promise<void> {
  try {
    rows = await readOutages();
  } catch (e) {
    console.warn('[outages] 점검 구간을 못 읽었다 — 앞의 목록을 쓴다', e instanceof Error ? e.message : e);
  }
}

/**
 * 켤 때 한 번 읽고, 그 뒤 10초마다. **요청을 받기 전에 기다린다** — 표가 없으면(마이그레이션 전) 던진다: 그 상태로 켜면 점검으로
 * 끊긴 판을 패배로 정산하므로 `db:migrate`가 먼저다(배포 체크리스트).
 */
export async function loadOutages(): Promise<void> {
  rows = await readOutages();
  timer ??= setInterval(() => { void refreshOutages(); }, REFRESH_MS);
  timer.unref?.();
}

/** 지금 아는 구간 전부 — 계정 정산(`syncAtServer`) · 새 판 막기(`maintenanceGate`)가 읽는다 */
export const outagesNow = (): readonly Outage[] => rows;

/** 관리자 화면이 보는 줄 */
export const outageRows = (): readonly OutageRow[] => rows;

/**
 * 화면에 실을 다가오는 점검 — **남은 ms**로(시계 어긋남, 전투 전선과 같은 규약). 접속 핑과 대전 서버가 읽는다. 없으면 `null`.
 */
export function maintenanceNotice(nowMs: number): { startInMs: number; endInMs: number } | null {
  const o = nextMaintenance(rows, nowMs);
  return o ? { startInMs: o.startAt - nowMs, endInMs: o.endAt - nowMs } : null;
}

/** 관리자 — 점검을 넣는다(감사 로그와 같은 트랜잭션에서 부른다) */
export async function insertMaintenance(tx: PoolClient, startAt: number, endAt: number, note: string): Promise<string> {
  const r = await tx.query<{ id: string }>(
    `insert into outages (kind, start_at, end_at, note) values ('maintenance', $1, $2, $3) returning id::text`,
    [new Date(startAt), new Date(endAt), note]);
  return r.rows[0]!.id;
}

/**
 * 관리자 — 아직 시작하지 않은 점검을 지운다. 시작한 것은 못 지운다(그 사이에 끊긴 판의 판정이 바뀐다). 지운 줄 · 없으면 `null`.
 * 시작 시각은 **DB 시계**로 본다(같은 트랜잭션).
 */
export async function deleteMaintenance(tx: PoolClient, id: string): Promise<Outage | null> {
  const r = await tx.query<{ kind: string; start_at: Date; end_at: Date }>(
    `delete from outages where id = $1::bigint and kind = 'maintenance' and start_at > now() returning kind, start_at, end_at`, [id]);
  const x = r.rows[0];
  return x ? { kind: 'maintenance', startAt: x.start_at.getTime(), endAt: x.end_at.getTime() } : null;
}
