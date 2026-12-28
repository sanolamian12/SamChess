/**
 * 비무대의 방 목록과 **끊긴 싸움에 다시 붙는 표** (2026-12-28). 방 자체는 대전 서버와의 소켓이다(`battle/arenaLink.ts`).
 *
 * 표는 온라인 대전(`onlineResume.ts`)과 같은 결이다 — 정본은 서버의 방이고 여기 적는 것은 「어느 자리였나」뿐이라 고쳐도 얻는 것이 없다.
 */
import type { ArenaOpened, ArenaRoomList } from '@samchess/meta';
import type { Side } from '@samchess/rules';
import { authedFetch } from './storage.ts';

/** 못 닿으면 `null` */
export async function arenaRooms(): Promise<ArenaRoomList | null> {
  try {
    const res = await authedFetch('/arena/rooms', {});
    return res.ok ? (await res.json()) as ArenaRoomList : null;
  } catch { return null; }
}

const KEY = 'samchess.arena.resume';
export interface ArenaResume { uid: string; token: string; side: Side; foe: ArenaOpened['foe']; aliveAt: number }

export function saveArenaResume(r: ArenaResume): void {
  try { localStorage.setItem(KEY, JSON.stringify(r)); } catch { /* 저장소가 막혔다 — 다시 붙기만 못 한다 */ }
}
export function readArenaResume(): ArenaResume | null {
  try {
    const r = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<ArenaResume> | null;
    return r && typeof r.uid === 'string' && typeof r.token === 'string' && typeof r.aliveAt === 'number' && r.foe && (r.side === 'P1' || r.side === 'P2')
      ? r as ArenaResume : null;
  } catch { return null; }
}
export function touchArenaResume(nowMs: number): void {
  const r = readArenaResume();
  if (r) saveArenaResume({ ...r, aliveAt: nowMs });
}
export function clearArenaResume(): void {
  try { localStorage.removeItem(KEY); } catch { /* 없다 */ }
}
