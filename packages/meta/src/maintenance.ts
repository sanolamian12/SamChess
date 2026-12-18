/**
 * **서버가 멈춘 구간 — 점검 · 갑자기 죽음** (2026-12-18 기획자, `docs/운영준비_인수인계.md` §2)
 *
 * 점검은 **미리 알린다** — 시작 30분 전(`MAINTENANCE_LEAD_MS`)부터 새 판을 막고(`maintenanceGate`), 시작 시각에 아직 진행 중이던
 * 판은 **살리지 않고 참가비를 돌려준다.** 그대로 두면 AI 대전은 시작 + 60분에 패배로, 도적떼는 자동 항복으로 정산된다 —
 * 정산 시각이 「시작 + 60분」이라 그동안 서버가 꺼져 있어도 결과가 같아 **점검이 패배를 만든다.**
 *
 * 구간은 서버의 `outages` 표 한 줄씩이고, 계정을 읽는 순간의 정산(`syncAiBattle` · `syncRaid`)이 그 목록을 받아 「이 판의 시작과
 * 정산 사이에 멈춘 구간이 끼었나」를 본다(`cutAt`). **판을 끊는 시각은 구간의 시작**이다 — 정산 시각을 「지금」으로 찍지 않는 것은
 * 군량 · 60분 방치와 같은 결이다(언제 들러도 같은 값). 끼었으면 그 판은 무효 + 환불(`voidAiBattle` · `raid.ts`의 `withdrawRaid`).
 *
 * `crash`(미리 알리지 못한 재시작)도 같은 표에 선다 (2026-12-18 기획자 — 「5분 넘게 꺼졌으면 무효 + 환불」). 게임 API가 10초마다
 * DB에 「살아 있음」을 적고, 마지막 기록과 지금 사이가 `CRASH_GAP_MS`를 넘으면 그 사이를 구간으로 적는다(`crashGap`). 새 판 막기는
 * 없고(미리 알 수 없다) 끊긴 판의 판정만 같은 함수로 선다. 짧은 끊김은 적지 않는다 — 판은 그대로 이어 둔다.
 *
 * meta는 시계를 안 읽는다 — 지금 시각과 구간 목록은 인자로 받는다.
 */
import type { MetaResult } from './types.ts';

/** 점검 시작 몇 분 전부터 새 판을 막나 (기획자 확정 30분) */
export const MAINTENANCE_LEAD_MS = 30 * 60_000;

/** 점검 몇 시간 전부터 화면 위에 알리나 — 그 전에는 조용하다(화면이 읽는 값, 2026-12-18) */
export const MAINTENANCE_NOTICE_MS = 3 * 60 * 60_000;

/** 한 번의 점검 길이 상한 — 관리자가 넣을 때 본다(그보다 길면 잘못 넣은 것으로 본다) */
export const MAINTENANCE_MAX_MS = 24 * 60 * 60_000;

/** 이보다 길게 꺼졌으면 「갑자기 꺼진 구간」으로 적는다 — 짧은 끊김(자동 재시작)은 판을 그대로 이어 둔다 (기획자 확정 5분) */
export const CRASH_GAP_MS = 5 * 60_000;

export type OutageKind = 'maintenance' | 'crash';

/** 서버가 멈춘(멈출) 구간 한 줄 — 서버의 `outages` 표 */
export interface Outage {
  kind: OutageKind;
  startAt: number;
  /** 끝(예정) 시각 — 화면의 「○시까지」. 판정에는 시작만 쓴다 */
  endAt: number;
}

/** 이 구간이 판을 끊기 시작하는 순간 — 점검은 새 판을 막는 30분 전, 갑자기 죽은 것은 그 시각 */
const blockFrom = (o: Outage): number => (o.kind === 'maintenance' ? o.startAt - MAINTENANCE_LEAD_MS : o.startAt);

/**
 * **지금 새 판을 막는 점검** — 시작 30분 전부터 끝날 때까지. 없으면 `null`. 여럿이면 먼저 시작하는 것.
 */
export function maintenanceBlocking(outages: readonly Outage[], nowMs: number): Outage | null {
  let hit: Outage | null = null;
  for (const o of outages) {
    if (o.kind !== 'maintenance' || nowMs < blockFrom(o) || nowMs >= o.endAt) continue;
    if (!hit || o.startAt < hit.startAt) hit = o;
  }
  return hit;
}

/** 아직 끝나지 않은 점검 중 가장 먼저 오는 것 — 화면의 알림이 띄운다. 없으면 `null` */
export function nextMaintenance(outages: readonly Outage[], nowMs: number): Outage | null {
  let hit: Outage | null = null;
  for (const o of outages) {
    if (o.kind !== 'maintenance' || nowMs >= o.endAt) continue;
    if (!hit || o.startAt < hit.startAt) hit = o;
  }
  return hit;
}

/**
 * **새 판을 시작해도 되나** — AI 대전 · 공성전 · 단계전 · 도적떼 [지금 전투] · 선전포고 걸기 · 수락이 함께 본다.
 * 막히면 `maintenance.soon`(시작까지 남은 분 `min`, 이미 시작했으면 0).
 */
export function maintenanceGate(outages: readonly Outage[], nowMs: number): MetaResult {
  const o = maintenanceBlocking(outages, nowMs);
  if (!o) return { ok: true };
  const min = Math.max(0, Math.ceil((o.startAt - nowMs) / 60_000));
  return { ok: false, code: 'maintenance.soon', reason: '곧 점검이 있어 새 전투를 시작할 수 없습니다', params: { min } };
}

/** 판을 끊은 것 — 언제 · 무엇이(화면이 「점검으로」 · 「서버 문제로」를 가른다) */
export interface Cut {
  at: number;
  kind: OutageKind;
}

/**
 * **`from`에 시작해 `until`에 정산될 판을 끊은 구간** — `from < 끊는 시각 < until`이고 이미 지났으면(`<= nowMs`) 그 시각과 갈래,
 * 없으면 `null`. 여럿이면 가장 먼저.
 *
 * - 싸우는 판(`fighting`)은 구간의 **시작**에 끊긴다(`ahead = false`) — 30분 동안은 하던 판을 계속 둔다.
 * - 기다리는 도적떼(`pending`)는 **새 판을 막는 순간**에 끊긴다(`ahead = true`) — 그때부터 [지금 전투]를 못 누르므로
 *   마감까지 기다리면 싸울 길 없이 약탈당한다.
 * - `until`과 같은 시각이면 끊지 않는다 — 정산이 먼저다(그 판은 이미 제 시각에 끝났다).
 */
export function cutAt(
  outages: readonly Outage[], from: number, until: number, nowMs: number, ahead = false,
): Cut | null {
  let hit: Cut | null = null;
  for (const o of outages) {
    const at = ahead ? blockFrom(o) : o.startAt;
    if (at <= from || at >= until || at > nowMs) continue;
    if (hit === null || at < hit.at) hit = { at, kind: o.kind };
  }
  return hit;
}

/**
 * **갑자기 꺼진 구간** — 마지막 「살아 있음」(`lastBeatMs`)과 지금 사이가 `CRASH_GAP_MS`를 넘으면 그 사이, 아니면 `null`.
 * 점검이 그 사이에 걸쳐 있으면 적지 않는다 — 점검으로 내린 것이고, 끊긴 판은 점검 구간이 이미 다룬다.
 */
export function crashGap(lastBeatMs: number, nowMs: number, outages: readonly Outage[]): Outage | null {
  if (nowMs - lastBeatMs <= CRASH_GAP_MS) return null;
  const planned = outages.some((o) => o.kind === 'maintenance' && blockFrom(o) <= nowMs && o.endAt >= lastBeatMs);
  return planned ? null : { kind: 'crash', startAt: lastBeatMs, endAt: nowMs };
}

/**
 * 화면이 보이는 걸음 — `notice` 「○시부터 점검이 있습니다」(3시간 전부터) · `soon` 「새 전투를 시작할 수 없습니다」(30분 전부터) ·
 * `during` 점검 중(서버에 안 닿아도 화면이 「점검 중」을 띄운다) · `none`. 시각은 화면의 시계로 바꾼 값이다.
 */
export type MaintenancePhase = 'none' | 'notice' | 'soon' | 'during';

export function maintenancePhase(startAt: number, endAt: number, nowMs: number): MaintenancePhase {
  if (nowMs >= endAt) return 'none';
  if (nowMs >= startAt) return 'during';
  if (nowMs >= startAt - MAINTENANCE_LEAD_MS) return 'soon';
  if (nowMs >= startAt - MAINTENANCE_NOTICE_MS) return 'notice';
  return 'none';
}

/** 표에서 읽은 줄을 거른다 — 모르는 값은 버린다(서버 · 화면이 함께 쓴다) */
export function isOutage(v: unknown): v is Outage {
  if (!v || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  return (o['kind'] === 'maintenance' || o['kind'] === 'crash')
    && typeof o['startAt'] === 'number' && Number.isFinite(o['startAt'])
    && typeof o['endAt'] === 'number' && Number.isFinite(o['endAt']) && (o['endAt'] as number) > (o['startAt'] as number);
}
