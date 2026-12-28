/**
 * 비무대의 서버 몫 — 방에 앉기 · 시작 · 정산 · 방 목록 · 최대 방 수 (2026-12-28, 규칙은 meta `arena.ts`).
 *
 * 방은 대전 서버(`packages/server`의 `ArenaRoom`)에 있고, 계정을 고치는 것은 전부 여기다 — 대전 서버가 `/internal/arena/*`로 부른다.
 * 싸움이 시작될 때 낸 것은 계정의 `jungwon.arena`에 한 줄로 남고 정산이 그 줄을 지운다. 대전 서버가 신호 없이 죽어 남은 줄은
 * 다시 뜰 때 돌려준다(`refundArenaOrphans`) — 선전포고의 `war_fees`와 같은 일을 표 없이 한다.
 */
import { FIELD_ROOMS_DEFAULT, FIELD_ROOM_PLACES, arenaSeat, canEnterArena, endArena, startArena, validRoomCap } from '@samchess/meta';
import type { ArenaEnd, ArenaRoomList, ArenaSeat, FieldRoomPlace, PlayerProfile } from '@samchess/meta';
import type { OfficerId, RosterEntry, Side } from '@samchess/rules';
import type { AiAction } from './aiBattle.ts';
import { pool } from './db.ts';
import { getProfile, mutateProfile } from './profileStore.ts';

const NO_PROFILE = { ok: false, status: 404, reason: 'no profile' } as const;

// ── 최대 방 수 ────────────────────────────────────────

/** `game_settings`의 열쇠 — 줄이 없으면 `FIELD_ROOMS_DEFAULT` */
export const roomCapKey = (place: FieldRoomPlace): string => `room_cap_${place}`;

/** 지금의 최대 방 수 — 대전 서버가 10초마다 묻는다 */
export async function roomCaps(): Promise<Record<FieldRoomPlace, number>> {
  const r = await pool.query<{ key: string; value: unknown }>('select key, value from game_settings where key = any($1)', [FIELD_ROOM_PLACES.map(roomCapKey)]);
  const of = (place: FieldRoomPlace): number => {
    const v = r.rows.find((x) => x.key === roomCapKey(place))?.value;
    return validRoomCap(v) ? v : FIELD_ROOMS_DEFAULT;
  };
  return { arena: of('arena'), rally: of('rally') };
}

// ── 방 목록 ──────────────────────────────────────────

const ROOMS_URL = `${(process.env['SAMCHESS_SERVER'] ?? 'ws://localhost:2567').replace(/^ws/, 'http').replace(/\/$/, '')}/internal/arena/rooms`;
/** 여럿이 목록을 보고 있어도 대전 서버에는 1초에 한 번만 묻는다 */
const LIST_MS = 1_000;
let listed: { at: number; value: Promise<ArenaRoomList | null> } | null = null;

async function fetchRooms(): Promise<ArenaRoomList | null> {
  try {
    const res = await fetch(ROOMS_URL, { headers: { 'x-internal-secret': process.env['INTERNAL_API_SECRET'] ?? '' }, signal: AbortSignal.timeout(3_000) });
    return res.ok ? (await res.json()) as ArenaRoomList : null;
  } catch { return null; }
}

/** 들어갈 수 있는 방 — 대전 서버에 못 닿으면 `null` */
export function arenaRooms(): Promise<ArenaRoomList | null> {
  if (!listed || Date.now() - listed.at >= LIST_MS) listed = { at: Date.now(), value: fetchRooms() };
  return listed.value;
}

// ── 앉기 · 시작 · 정산 ─────────────────────────────────

/** 방에 앉을 수 있는가 — 읽기만 한다. 낸 것은 싸움이 시작될 때 빠진다 */
export async function arenaSeatAction(uid: string): Promise<AiAction<{ seat: ArenaSeat }>> {
  const profile = await getProfile(uid, { spawnRaid: true });
  if (!profile) return NO_PROFILE;
  const can = canEnterArena(profile);
  if (!can.ok) return { status: 409, ...can };
  return { ok: true, seat: arenaSeat(uid, profile, Date.now()) };
}

export interface ArenaStartSeat { uid: string; order: OfficerId[] }

/**
 * 싸움을 시작한다 — 두 계정에서 군량과 아이템을 빼고 그 순간의 명단을 낸다. 한쪽이 거절되면 다른 쪽도 되돌린다.
 * `side`는 거절된 쪽이다 — 방이 누구 탓인지 말한다.
 */
export async function arenaStartAction(match: string, seats: Record<Side, ArenaStartSeat>):
  Promise<{ ok: true; entries: Record<Side, RosterEntry[]> } | { ok: false; side: Side; reason: string; code?: string; params?: object }> {
  const now = Date.now();
  const one = ({ uid, order }: ArenaStartSeat): Promise<AiAction<{ entries: RosterEntry[] }>> =>
    mutateProfile<AiAction<{ entries: RosterEntry[] }>>(uid, (profile: PlayerProfile | null) => {
      if (!profile) return { next: null, value: NO_PROFILE };
      const r = startArena(profile, match, order, now);
      return r.ok ? { next: r.profile, value: { ok: true, entries: r.entries } } : { next: null, value: { status: 409, ...r } };
    });
  const p1 = await one(seats.P1);
  if (!p1.ok) return { side: 'P1', ...p1 };
  const p2 = await one(seats.P2).catch(async (e: unknown) => { await arenaEndAction(match, seats.P1.uid, 'void'); throw e; });
  if (!p2.ok) {
    await arenaEndAction(match, seats.P1.uid, 'void');
    return { side: 'P2', ...p2 };
  }
  return { ok: true, entries: { P1: p1.entries, P2: p2.entries } };
}

/** 끝난 판을 한 사람에게 반영한다 — 받은 전공. 같은 판을 두 번 불러도 한 번만 바뀐다 */
export async function arenaEndAction(match: string, uid: string, how: ArenaEnd): Promise<number> {
  const now = Date.now();
  return mutateProfile<number>(uid, (profile) => {
    if (!profile) return { next: null, value: 0 };
    const r = endArena(profile, match, how, now);
    return { next: r.profile === profile ? null : r.profile, value: r.merit };
  });
}

/** 대전 서버가 켤 때 — 그 시각보다 먼저 시작해 남아 있는 판은 살아 있는 방이 없다. 돌려준 사람 수 */
export async function refundArenaOrphans(beforeMs: number): Promise<number> {
  const r = await pool.query<{ uid: string }>(`select uid::text from profiles where data->'jungwon' ? 'arena'`);
  let done = 0;
  for (const { uid } of r.rows) {
    try {
      const n = await mutateProfile<number>(uid, (profile) => {
        const old = (profile?.jungwon?.arena ?? []).filter((a) => a.at < beforeMs);
        if (!profile || old.length === 0) return { next: null, value: 0 };
        return { next: old.reduce((p, a) => endArena(p, a.match, 'void', beforeMs).profile, profile), value: 1 };
      });
      done += n;
    } catch (e) {
      console.error(`[arena] 돌려주지 못했다 — uid=${uid}`, e instanceof Error ? e.message : e);
    }
  }
  if (done > 0) console.warn(`[arena] 사라진 비무대 방 — ${done}명에게 군량 · 아이템을 돌려줬다`);
  return done;
}
