/**
 * 영웅결집 **대기실의 규칙** (2026-12-28, `Design/중원_기획.md` §4-1) — 순수 함수. 소켓 · 시계 · 게임 API를 모른다.
 *
 * - 한 편에 자리 여섯 — **기물마다 하나**. 한 사람이 자리 하나에 장수 하나를 앉힌다. 한 편은 다섯까지라 한 칸은 늘 빈다.
 * - 빈자리를 누르면 그 자리로 간다(남군 ↔ 북군도). 한 방에 같은 장수는 하나다 — 정해 둔 장수가 이미 있으면 장수 없이 앉아서 고른다.
 * - 참가자가 [준비]하면 자리도 장수도 굳는다. King이 비어 있어도 준비할 수 있고, 시작만 못 한다 (12-28 기획자).
 *   King이 방을 나가면 그 편의 준비가 풀린다 — 모두 굳은 채로는 아무도 King 자리로 갈 수 없다.
 * - 시작은 언제나 방장이 누른다. 방장이 나가면 가장 먼저 들어온 사람이 방장이다(`seats`의 차례가 곧 들어온 차례).
 * - **한 사람만 준비를 안 했으면** 그 사람의 자리에서 30초를 세고(`waitRally`), 다 되면 방장이 내보낼 수 있다. 내보낸 사람은 그 방에 다시 못 들어온다.
 */
import { SQUAD_MAX, SQUAD_MIN } from '@samchess/rules';
import type { OfficerId, PieceType, Side } from '@samchess/rules';
import { rosterPower } from '@samchess/meta';
import type { RallyHero, RallyLobbyView, RallySeat } from '@samchess/meta';

const SIDES: readonly Side[] = ['P1', 'P2'];
/** 자리의 차례 — 기물 여섯, 대장이 첫 자리다 */
export const RALLY_SLOTS: readonly PieceType[] = ['King', 'Queen', 'Rock', 'Bishop', 'Knight', 'Pawn'];

export interface RallyMember { uid: string; cityName: string; cityLevel: number; wins: number; side: Side; piece: PieceType; hero: RallyHero | null; ready: boolean }
export interface RallyLobby {
  title: string;
  seats: readonly RallyMember[];
  /** 혼자 준비를 안 한 사람과 세기 시작한 시각 */
  wait: { uid: string; since: number } | null;
  /** 방장이 내보낸 사람 */
  banned: readonly string[];
}
/** 혼자 준비를 안 한 사람을 기다려 주는 시간 (12-28 기획자) */
export const RALLY_WAIT_MS = 30_000;
export const emptyRally = (title: string): RallyLobby => ({ title, seats: [], wait: null, banned: [] });

export const teamOf = (l: RallyLobby, side: Side): RallyMember[] => l.seats.filter((s) => s.side === side);
export const rallyHost = (l: RallyLobby): RallyMember | undefined => l.seats[0];
const at = (l: RallyLobby, side: Side, piece: PieceType): RallyMember | undefined => l.seats.find((s) => s.side === side && s.piece === piece);
const seatOf = (l: RallyLobby, uid: string): RallyMember | undefined => l.seats.find((s) => s.uid === uid);
const put = (l: RallyLobby, uid: string, over: Partial<RallyMember>): RallyLobby => ({ ...l, seats: l.seats.map((s) => (s.uid === uid ? { ...s, ...over } : s)) });
const taken = (l: RallyLobby, officer: OfficerId, but = ''): boolean => l.seats.some((s) => s.uid !== but && s.hero?.officer === officer);

/** 들어온다 — 사람이 적은 편(같으면 남군)의 앞자리부터. 첫 사람은 남군 대장이고 방장이다. 꽉 찼거나 이미 앉았거나 내보내진 사람이면 `null` */
export function joinRally(l: RallyLobby, who: RallySeat): RallyLobby | null {
  if (seatOf(l, who.uid) || l.banned.includes(who.uid)) return null;
  const side: Side = teamOf(l, 'P1').length <= teamOf(l, 'P2').length ? 'P1' : 'P2';
  if (teamOf(l, side).length >= SQUAD_MAX) return null;
  const piece = RALLY_SLOTS.find((p) => !at(l, side, p))!;
  const hero = who.hero && !taken(l, who.hero.officer) ? who.hero : null;
  return { ...l, seats: [...l.seats, { ...who, side, piece, hero, ready: false }] };
}

/** 나간다 — 아무도 없으면 `null` */
export function leaveRally(l: RallyLobby, uid: string): RallyLobby | null {
  const me = seatOf(l, uid);
  const seats = l.seats.filter((s) => s.uid !== uid);
  if (seats.length === 0) return null;
  // 새 방장은 준비가 없다 — [시작]이 그의 준비다. King이 떠난 편은 누가 그 자리로 갈 수 있게 준비를 푼다
  return { ...l, seats: seats.map((s, i) => (i === 0 || (me?.piece === 'King' && s.side === me.side) ? { ...s, ready: false } : s)) };
}

/** 빈자리로 옮긴다 — 준비한 사람 · 찬 자리 · 다섯이 찬 편으로는 못 간다. 안 되면 그대로다 */
export function moveRally(l: RallyLobby, uid: string, side: Side, piece: PieceType): RallyLobby {
  const me = seatOf(l, uid);
  if (!me || me.ready || !SIDES.includes(side) || !RALLY_SLOTS.includes(piece) || at(l, side, piece)) return l;
  if (me.side !== side && teamOf(l, side).length >= SQUAD_MAX) return l;
  return put(l, uid, { side, piece });
}

/** 장수를 앉힌다 · 바꾼다 — 이 방에 이미 있는 장수는 안 된다 */
export function pickRally(l: RallyLobby, uid: string, hero: RallyHero): RallyLobby {
  const me = seatOf(l, uid);
  return !me || me.ready || taken(l, hero.officer, uid) ? l : put(l, uid, { hero });
}

export function readyRally(l: RallyLobby, uid: string): RallyLobby {
  const me = seatOf(l, uid);
  return !me || me === rallyHost(l) || !me.hero ? l : put(l, uid, { ready: true });
}

/** 시작할 수 있는가 — 양쪽 3 ~ 5명 · 양쪽 King · 방장 말고 모두 준비 · 방장도 장수가 있다 */
export const canStartRally = (l: RallyLobby, uid: string): boolean =>
  rallyHost(l)?.uid === uid
  && l.seats.every((s, i) => s.hero !== null && (i === 0 || s.ready))
  && enough(l) && SIDES.every((s) => at(l, s, 'King') !== undefined);

/** 양쪽 인원이 찼는가 */
const enough = (l: RallyLobby): boolean => SIDES.every((s) => { const n = teamOf(l, s).length; return n >= SQUAD_MIN && n <= SQUAD_MAX; });

/**
 * 방장 말고 **한 사람만** 준비를 안 했으면 그때부터 센다 — 대기실이 바뀔 때마다 부른다. 양쪽 인원이 찬 뒤에만 센다
 * (둘이 모인 방에서 막 들어온 사람을 세지 않는다). 같은 사람이면 이어서 센다.
 */
export function waitRally(l: RallyLobby, nowMs: number): RallyLobby {
  const late = l.seats.slice(1).filter((s) => !s.ready);
  const uid = enough(l) && late.length === 1 ? late[0]!.uid : null;
  if (uid === (l.wait?.uid ?? null)) return l;
  return { ...l, wait: uid ? { uid, since: nowMs } : null };
}

/** 방장이 내보낼 수 있는가 — 30초를 다 센 그 사람만 */
export const canKickRally = (l: RallyLobby, by: string, uid: string, nowMs: number): boolean =>
  rallyHost(l)?.uid === by && l.wait?.uid === uid && nowMs - l.wait.since >= RALLY_WAIT_MS;

export function kickRally(l: RallyLobby, by: string, uid: string, nowMs: number): RallyLobby {
  if (!canKickRally(l, by, uid, nowMs)) return l;
  const next = leaveRally(l, uid)!;
  return waitRally({ ...next, banned: [...l.banned, uid] }, nowMs);
}

/** 한 사람에게 보이는 대기실 — uid는 안 싣는다 */
export function viewOfRally(l: RallyLobby, uid: string, nowMs: number): RallyLobbyView {
  const host = rallyHost(l)!;
  const power = (side: Side): number | null => {
    const line = teamOf(l, side).flatMap((s) => (s.hero ? [s.hero.entry] : []));
    return line.length >= SQUAD_MIN ? rosterPower(line) : null;
  };
  const late = l.wait && seatOf(l, l.wait.uid);
  return {
    title: l.title, hostCity: host.cityName,
    seats: l.seats.map(({ uid: who, ...s }) => ({ ...s, host: who === host.uid, me: who === uid })),
    power: { P1: power('P1'), P2: power('P2') },
    canStart: canStartRally(l, host.uid),
    wait: late ? { side: late.side, piece: late.piece, leftMs: Math.max(0, RALLY_WAIT_MS - (nowMs - l.wait!.since)) } : null,
  };
}
