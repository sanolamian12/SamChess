/**
 * 비무대의 **계정 몫** — 들어갈 수 있는가 · 시작 · 정산 (2026-12-28, 중원 — `Design/중원_기획.md` §4-2). 싸움은 엔진의 `arena.ts`.
 *
 * 판은 대전 서버의 방에 있고 계정은 게임 API에 있다. 그래서 싸움이 시작될 때 **무엇을 냈는가**를 계정에 한 줄(`jungwon.arena`) 적고, 끝날 때 그 줄을 지우며 정산한다 —
 * 줄이 없으면 아무 일도 안 한다(같은 정산이 두 번 와도 전공이 한 번이다). 대전 서버가 갑자기 죽으면 남은 줄이 곧 돌려줄 것이다.
 *
 * - **시작** — 군막의 단체 출전 부대 그대로. 군량은 장수 수만큼, 군막에서 들려 보낸 아이템은 그 판에서 소모된다.
 * - **정산** — 이기면 전공 10(하루 상한 안에서). 지거나 비기면 없다. 다치지 않고, 승점 · 랭킹 · 전적에도 안 센다.
 * - **무효** — 양쪽이 사라졌거나 점검으로 접힌 판은 군량과 아이템을 돌려준다.
 *
 * 순수 함수다 — 시각은 인자로 받는다.
 */
import { itemById } from '@samchess/data';
import type { OfficerId, RosterEntry, ServerMsg, Side } from '@samchess/rules';
import { MERIT_PER_WIN, campEntries, campTeam, gainMerit, giveCampItems, takeCampItems } from './camp.ts';
import { grainCap } from './city.ts';
import { rosterPower } from './power.ts';
import type { ArenaOpen, MetaResult, PlayerProfile, ReasonParams } from './types.ts';
import { canStartWaves } from './wavesRun.ts';

/** 중원의 방을 두는 곳 — 최대 방 수를 따로 센다 */
export const FIELD_ROOM_PLACES = ['arena', 'rally'] as const;
export type FieldRoomPlace = (typeof FIELD_ROOM_PLACES)[number];
/** 관리자가 정하지 않았을 때의 최대 방 수 (12-28 기획자) */
export const FIELD_ROOMS_DEFAULT = 50;
/** 관리자가 넣을 수 있는 끝 */
export const FIELD_ROOMS_MAX = 1000;
/** 관리자 화면이 제 값을 묶는 리터럴 타입 */
export type FieldRoomsMax = typeof FIELD_ROOMS_MAX;
export const validRoomCap = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= FIELD_ROOMS_MAX;

export const ROOM_TITLE_MAX = 12;
/** 방 제목을 다듬는다 — 비면 빈 글이고, 화면이 「○○의 방」으로 적는다(보는 사람의 언어로) */
export const roomTitle = (raw: unknown): string =>
  [...(typeof raw === 'string' ? raw : '').replace(/[\p{C}\s]+/gu, ' ').trim()].slice(0, ROOM_TITLE_MAX).join('').trim();

/**
 * 전투력이 이만큼 벌어지면 방장의 시작을 막는다 — **`null`이면 안 막는다.** 사람들의 판단으로 모자라면 200으로 켠다 (12-27 기획자)
 */
export const ARENA_POWER_GAP: number | null = null;
export const powerGapBlocks = (a: number, b: number, limit: number | null = ARENA_POWER_GAP): boolean => limit !== null && Math.abs(a - b) >= limit;

/** 방 목록 한 줄 — `GET /arena/rooms`. `title`이 비면 도시 이름으로 짓는다 */
export interface ArenaRoomRow { id: string; title: string; cityName: string; size: number; power: number }
/** 들어갈 수 있는 방과, 싸우는 방까지 센 수. `rooms`가 비어도 `count`는 상한일 수 있다 */
export interface ArenaRoomList { rooms: ArenaRoomRow[]; count: number; cap: number }

/** 방에 앉는 데 필요한 것 — 게임 API가 계정에서 내고 대전 서버가 든다. 차례는 처음에 군막에 적힌 순서(King은 맨 뒤) */
export interface ArenaSeat { uid: string; cityName: string; members: ArenaMember[]; power: number }
export interface ArenaMember { officer: OfficerId; piece: RosterEntry['piece']; level: number }

/** 방을 만들거나 들어갈 수 있는가 — 배수진과 같은 부대 · 같은 군량이라 같은 판정이다. 화면과 서버가 함께 본다 */
export const canEnterArena = (profile: PlayerProfile): MetaResult => canStartWaves(profile);

export function arenaSeat(uid: string, profile: PlayerProfile, nowMs: number): ArenaSeat {
  const picks = campTeam(profile);
  const members = [...picks.filter((p) => p.piece !== 'King'), ...picks.filter((p) => p.piece === 'King')]
    .map(({ officer, piece }) => ({ officer, piece, level: profile.roster[officer]!.level }));
  return { uid, cityName: profile.cityName, members, power: rosterPower(campEntries(profile, picks, nowMs)) };
}

/** 싸움이 시작된다 — 방에서 정한 차례(`order`)로 명단을 낸다. 그새 군막의 부대가 바뀌었으면 거절한다 */
export function startArena(profile: PlayerProfile, match: string, order: readonly OfficerId[], nowMs: number):
  { ok: true; profile: PlayerProfile; entries: RosterEntry[] } | Extract<MetaResult, { ok: false }> {
  const can = canEnterArena(profile);
  if (!can.ok) return can;
  const team = campTeam(profile);
  const picks = order.map((o) => team.find((p) => p.officer === o));
  if (picks.length !== team.length || new Set(order).size !== order.length || !picks.every((p) => p !== undefined)) {
    return { ok: false, reason: '군막의 부대가 바뀌었습니다. 방에 다시 들어가 주십시오', code: 'arena.teamChanged' };
  }
  const at = Math.floor(nowMs);
  const entries = campEntries(profile, picks, at);
  const taken = takeCampItems({ ...profile, grain: profile.grain - picks.length }, entries);
  const open: ArenaOpen = { match, at, grain: picks.length, ...(taken.items.length > 0 ? { items: taken.items } : {}) };
  return { ok: true, entries, profile: withOpen(taken.profile, [...(profile.jungwon?.arena ?? []), open]) };
}

export type ArenaEnd = 'win' | 'lose' | 'draw' | 'void';

/** 끝난 판을 계정에 반영한다 — 그 판의 줄이 없으면 아무것도 안 바뀐다. `merit`은 실제로 받은 전공 */
export function endArena(profile: PlayerProfile, match: string, how: ArenaEnd, nowMs: number): { profile: PlayerProfile; merit: number } {
  const open = profile.jungwon?.arena?.find((a) => a.match === match);
  if (!open) return { profile, merit: 0 };
  const closed = withOpen(profile, profile.jungwon!.arena!.filter((a) => a !== open));
  if (how === 'win') { const r = gainMerit(closed, MERIT_PER_WIN, nowMs); return { profile: r.profile, merit: r.got }; }
  if (how !== 'void') return { profile: closed, merit: 0 };
  const grain = Math.max(closed.grain, Math.min(closed.grain + open.grain, grainCap(closed)));
  return { profile: giveCampItems({ ...closed, grain }, open.items ?? []), merit: 0 };
}

function withOpen(profile: PlayerProfile, arena: ArenaOpen[]): PlayerProfile {
  const { arena: _was, ...rest } = profile.jungwon ?? { merit: 0 };
  return { ...profile, jungwon: { ...rest, merit: rest.merit ?? 0, ...(arena.length > 0 ? { arena } : {}) } };
}

/** 저장된 열린 판 — 깨진 줄은 버린다. `readJungwon`이 부른다 */
export function readArenaOpen(raw: unknown): ArenaOpen[] | undefined {
  const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  const out = (Array.isArray(raw) ? raw : []).filter((a) => typeof a?.match === 'string' && num(a.at) && num(a.grain) && a.grain >= 0).map((a): ArenaOpen => {
    const items = (Array.isArray(a.items) ? a.items : []).filter((x: { id?: unknown; at?: unknown }) => typeof x?.id === 'string' && itemById.has(x.id) && num(x.at))
      .map(({ id, at }: { id: string; at: number }) => ({ id, at }));
    return { match: a.match, at: a.at, grain: a.grain, ...(items.length > 0 ? { items } : {}) };
  });
  return out.length > 0 ? out : undefined;
}

// ── 대기실에서 오가는 것 (대전 서버 ↔ 화면) ─────────────────────

/** 상대에게 보이는 장수 — **기물도 차례도 안 싣는다.** King이 누구인지 알면 맨 나중이 누구인지 안다 */
export interface ArenaFoeMember { officer: OfficerId; level: number }

/** 대기실 한 장면 — 받는 사람마다 다르다. 상대의 장수는 차례와 무관한 순서(id 순)로 온다 */
export interface ArenaLobbyView {
  title: string;
  /** 내가 방장인가 — 방장은 [시작하기], 참가자는 [준비] */
  host: boolean;
  /** 방장의 도시 — 제목이 비었을 때 방 이름을 짓는다 */
  hostCity: string;
  /** 내 줄 — `members`의 순서가 곧 차례다(맨 끝은 King) */
  mine: Omit<ArenaSeat, 'uid'>;
  foe: { cityName: string; power: number; members: ArenaFoeMember[] } | null;
  /** 참가자가 준비했다 — 그 뒤로 참가자는 차례를 못 바꾼다 */
  ready: boolean;
  /** 전투력이 너무 벌어져 시작이 막혔다(`ARENA_POWER_GAP`) */
  gap: boolean;
}

/** 싸움이 시작됐다 — 상대의 명단은 안 온다 */
export interface ArenaOpened { side: Side; foe: { cityName: string; power: number }; first: ServerMsg }
/** 대기실이 닫혔다 · 시작을 거절당했다 — 화면이 그 말을 한다 */
export interface ArenaRefusal { reason: string; code?: string; params?: ReasonParams }
