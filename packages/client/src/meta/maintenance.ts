/**
 * **점검 알림 — 화면 쪽** (2026-12-18 기획자, 규칙은 meta `maintenance.ts` · 예약은 서버의 `outages` 표)
 *
 * 접속 핑이 다가오는 점검을 **남은 ms**로 실어 온다 — 받은 순간 이 기기의 시계로 바꿔 기기에 적는다(시계가 어긋나도 같은 순간을 본다).
 * 적어 두는 까닭은 **점검 중에는 서버가 꺼져 있어서**다 — 서버에 묻지 않고 적어 둔 시각만으로 「점검 중입니다 — ○시까지」를 띄운다.
 *
 * 알고 남긴 것: 공지가 나간 뒤 한 번도 안 들어온 사람은 적어 둔 것이 없어 점검 중에 들어오면 「서버에 닿지 못했다」를 본다.
 * 점검이 예정보다 길어지면 끝 시각 뒤로도 그렇다. 배포 때 정적 호스팅에 공지 파일을 두면 둘 다 풀린다(배포 체크리스트).
 */
const KEY = 'samchess.maintenance';

/** 이 기기의 시계로 바꾼 점검 시각 */
export interface MaintenancePlan { startAt: number; endAt: number }

/** 핑의 답을 적는다 — `null`이면 예약이 없다(취소됐다) */
export function rememberMaintenance(m: { startInMs: number; endInMs: number } | null, nowMs: number): MaintenancePlan | null {
  const plan = m && Number.isFinite(m.startInMs) && Number.isFinite(m.endInMs) && m.endInMs > 0
    ? { startAt: nowMs + m.startInMs, endAt: nowMs + m.endInMs } : null;
  try {
    if (plan) localStorage.setItem(KEY, JSON.stringify(plan));
    else localStorage.removeItem(KEY);
  } catch { /* 적지 못하면 이 창에서만 안다 */ }
  return plan;
}

export function readMaintenance(): MaintenancePlan | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<MaintenancePlan>;
    return typeof v.startAt === 'number' && typeof v.endAt === 'number' && v.endAt > v.startAt ? { startAt: v.startAt, endAt: v.endAt } : null;
  } catch {
    return null;
  }
}

/** 「14:30」 — 24시간제, 이 기기의 시간대 */
export function clockText(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
