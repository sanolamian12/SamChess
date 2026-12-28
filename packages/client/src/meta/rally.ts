/** 영웅결집의 방 목록과 **끊긴 싸움에 다시 붙는 표** (2026-12-28) — 비무대(`arena.ts`)와 같은 결이다. 정본은 서버의 방이다 */
import type { RallyRoomList } from '@samchess/meta';
import { authedFetch } from './storage.ts';

/** 못 닿으면 `null` */
export async function rallyRooms(): Promise<RallyRoomList | null> {
  try {
    const res = await authedFetch('/rally/rooms', {});
    return res.ok ? (await res.json()) as RallyRoomList : null;
  } catch { return null; }
}

const KEY = 'samchess.rally.resume';
export interface RallyResume { uid: string; token: string }

export function saveRallyResume(r: RallyResume): void {
  try { localStorage.setItem(KEY, JSON.stringify(r)); } catch { /* 저장소가 막혔다 — 다시 붙기만 못 한다 */ }
}
export function readRallyResume(): RallyResume | null {
  try {
    const r = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<RallyResume> | null;
    return r && typeof r.uid === 'string' && typeof r.token === 'string' ? r as RallyResume : null;
  } catch { return null; }
}
export function clearRallyResume(): void {
  try { localStorage.removeItem(KEY); } catch { /* 없다 */ }
}
