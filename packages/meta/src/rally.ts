/**
 * 영웅결집의 **계정 몫**과 대기실에서 오가는 것 (2026-12-28, 중원 — `Design/중원_기획.md` §4-1). 대기실의 규칙은 대전 서버의 `rally-lobby.ts`,
 * 싸움은 `rally-room.ts`다.
 *
 * 한 사람이 장수 하나와 군량 3을 낸다. 낸 것은 비무대와 **같은 줄**(`jungwon.arena`)에 적고, 정산 · 무효도 `endArena()` 하나다 —
 * 그 함수는 판의 id만 본다. 대전 서버가 죽어 남은 줄을 돌려주는 일도 그래서 따로 없다.
 */
import { officerById } from '@samchess/data';
import type { OfficerId, PieceType, RosterEntry, ServerMsg, Side, UnitId } from '@samchess/rules';
import { campEntries, campSolo, takeCampItems } from './camp.ts';
import { jungwonOpen } from './jungwon.ts';
import { sumTally } from './records.ts';
import { sortieGate } from './tutorial.ts';
import type { ArenaOpen, MetaResult, PlayerProfile, ReasonParams } from './types.ts';

/** 한 사람이 내는 군량 — 1인 참가는 언제나 3이다 (12-26 기획자). 싸움이 시작될 때 나간다 */
export const RALLY_GRAIN = 3;

const no = (reason: string, code: string, params?: ReasonParams): Extract<MetaResult, { ok: false }> =>
  ({ ok: false, reason, code, ...(params ? { params } : {}) });

/** 방을 만들거나 들어갈 수 있는가 — 장수는 안 정해도 된다(대기실에서 고른다) */
export function canEnterRally(profile: PlayerProfile): MetaResult {
  if (!jungwonOpen(profile)) return no('아직 중원으로 나가실 수 없습니다', 'camp.closed');
  const gate = sortieGate(profile);
  if (!gate.ok) return gate;
  if (profile.grain < RALLY_GRAIN) return no(`군량이 모자랍니다 (${Math.floor(profile.grain)}/${RALLY_GRAIN})`, 'ruins.noGrain', { have: Math.floor(profile.grain), need: RALLY_GRAIN });
  return { ok: true };
}

/** 앉힌 장수 — 남의 카드를 눌러 볼 때 그리는 것까지 싣는다. `entry`의 기물은 앉은 자리가 정한다 */
export interface RallyHero { officer: OfficerId; level: number; entry: Omit<RosterEntry, 'piece'> }
/** 방에 앉는 데 필요한 것 — 게임 API가 계정에서 낸다. `hero`는 군막의 1인 출전 장수 */
export interface RallySeat { uid: string; cityName: string; cityLevel: number; wins: number; hero: RallyHero | null }

/** 이 장수로 앉는다 — 거느리지 않은 장수면 `null` */
export function rallyHero(profile: PlayerProfile, officer: OfficerId, nowMs: number): RallyHero | null {
  if (!profile.roster[officer] || !officerById.has(officer)) return null;
  const { piece: _seat, ...entry } = campEntries(profile, [{ piece: 'King', officer }], nowMs)[0]!;
  return { officer, level: entry.level, entry };
}

export function rallySeat(uid: string, profile: PlayerProfile, nowMs: number): RallySeat {
  const solo = campSolo(profile);
  return { uid, cityName: profile.cityName, cityLevel: profile.cityLevel, wins: sumTally(profile.record).wins, hero: solo && rallyHero(profile, solo, nowMs) };
}

/** 싸움이 시작된다 — 군량과 든 아이템을 내고 그 순간의 명단 한 줄을 낸다 */
export function startRally(profile: PlayerProfile, match: string, officer: OfficerId, piece: PieceType, nowMs: number):
  { ok: true; profile: PlayerProfile; entry: RosterEntry } | Extract<MetaResult, { ok: false }> {
  const can = canEnterRally(profile);
  if (!can.ok) return can;
  if (!profile.roster[officer]) return no('거느리지 않으신 장수입니다', 'market.noOfficer');
  const at = Math.floor(nowMs);
  const entry = campEntries(profile, [{ piece, officer }], at)[0]!;
  const taken = takeCampItems({ ...profile, grain: profile.grain - RALLY_GRAIN }, [entry]);
  const open: ArenaOpen = { match, at, grain: RALLY_GRAIN, ...(taken.items.length > 0 ? { items: taken.items } : {}) };
  const was = taken.profile.jungwon;
  return { ok: true, entry, profile: { ...taken.profile, jungwon: { ...was, merit: was?.merit ?? 0, arena: [...(was?.arena ?? []), open] } } };
}

// ── 방 목록 · 대기실 (대전 서버 ↔ 화면) ─────────────────────────

/** 방 목록 한 줄 — `GET /rally/rooms`. `title`이 비면 방장의 도시로 짓는다 */
export interface RallyRoomRow { id: string; title: string; cityName: string; south: number; north: number; open: number }
export interface RallyRoomList { rooms: RallyRoomRow[]; count: number; cap: number }

export interface RallySeatView {
  side: Side; piece: PieceType;
  cityName: string; cityLevel: number; wins: number;
  hero: RallyHero | null;
  ready: boolean;
  host: boolean;
  me: boolean;
}
/** 대기실 한 장면 — 받는 사람마다 `me`만 다르다 */
export interface RallyLobbyView {
  title: string;
  hostCity: string;
  seats: RallySeatView[];
  /** 앉은 장수들의 전투력 합 — 셋이 안 되면 `null`(그 눈금은 3 ~ 5명에만 있다) */
  power: Record<Side, number | null>;
  /** 방장이 [시작하기]를 누를 수 있다 */
  canStart: boolean;
  /** 혼자 준비를 안 한 사람을 세고 있다 — 0이면 방장이 내보낼 수 있다 */
  wait: { side: Side; piece: PieceType; leftMs: number } | null;
}

/** 싸우는 동안 사람 하나 — `ai`면 지금 그 장수를 AI가 둔다, `warned`면 차례를 한 번 빼앗겼다 */
export interface RallyHand { unit: UnitId; ai: boolean; warned?: boolean }
export interface RallyOpened { side: Side; unit: UnitId; first: ServerMsg; hands: RallyHand[] }
