/**
 * 비무대 **대기실의 규칙** (2026-12-28, `Design/중원_기획.md` §4-2) — 순수 함수. 소켓 · 시계 · 게임 API를 모른다.
 *
 * - 방장이 방을 만들고 참가자 한 사람이 들어온다. 둘 다 제 **차례**를 정한다 — King은 언제나 맨 나중이라 자리를 못 옮긴다.
 * - 참가자가 [준비]하면 차례가 굳는다. 방장의 차례는 시작할 때까지 바꿀 수 있다. **시작은 언제나 방장이 누른다.**
 * - 방장이 나가면 남은 사람이 방장이 된다(준비는 풀린다). 아무도 없으면 방이 사라진다.
 * - 상대에게는 누가 있는지만 보인다 — 차례도, 누가 King인지도 안 보낸다(`viewOf`).
 */
import { kingLast } from '@samchess/rules';
import type { OfficerId } from '@samchess/rules';
import { powerGapBlocks } from '@samchess/meta';
import type { ArenaLobbyView, ArenaSeat } from '@samchess/meta';

/** 아무도 손대지 않은 대기실을 접는 때 — 잊고 켜 둔 방이 자리를 차지하지 않게 */
export const LOBBY_IDLE_MS = 15 * 60_000;

export interface Lobby {
  title: string;
  host: ArenaSeat;
  guest: ArenaSeat | null;
  /** 참가자가 준비했다 */
  ready: boolean;
}

const seated = (s: ArenaSeat): ArenaSeat => ({ ...s, members: kingLast(s.members) });

export const openLobby = (title: string, host: ArenaSeat): Lobby => ({ title, host: seated(host), guest: null, ready: false });

/** 들어온다 — 자리가 찼거나 이미 앉은 사람이면 `null` */
export const joinLobby = (l: Lobby, guest: ArenaSeat): Lobby | null =>
  (l.guest || l.host.uid === guest.uid ? null : { ...l, guest: seated(guest), ready: false });

/** 나간다 — 남은 사람이 방장이 된다. 아무도 없으면 `null` */
export function leaveLobby(l: Lobby, uid: string): Lobby | null {
  if (l.guest?.uid === uid) return { ...l, guest: null, ready: false };
  if (l.host.uid !== uid) return l;
  return l.guest ? { ...l, host: l.guest, guest: null, ready: false } : null;
}

/** 차례를 바꾼다 — 가진 장수 그대로에 King이 맨 끝이어야 한다. 준비한 참가자는 못 바꾼다. 안 되면 그대로다 */
export function reorder(l: Lobby, uid: string, order: readonly OfficerId[]): Lobby {
  const mine = l.host.uid === uid ? 'host' : l.guest?.uid === uid && !l.ready ? 'guest' : null;
  if (!mine) return l;
  const seat = l[mine]!;
  const members = order.map((o) => seat.members.find((m) => m.officer === o));
  if (members.length !== seat.members.length || new Set(order).size !== order.length || !members.every((m) => m !== undefined)) return l;
  if (members.at(-1)!.piece !== 'King') return l;
  return { ...l, [mine]: { ...seat, members } };
}

export const setReady = (l: Lobby, uid: string): Lobby => (l.guest?.uid === uid ? { ...l, ready: true } : l);

const gap = (l: Lobby): boolean => l.guest !== null && powerGapBlocks(l.host.power, l.guest.power);

export const canStart = (l: Lobby, uid: string): boolean => l.host.uid === uid && l.guest !== null && l.ready && !gap(l);

export function viewOf(l: Lobby, uid: string): ArenaLobbyView {
  const host = l.host.uid === uid;
  const { uid: _me, ...mine } = host ? l.host : l.guest!;
  const foe = host ? l.guest : l.host;
  return {
    title: l.title, host, hostCity: l.host.cityName, mine, ready: l.ready, gap: gap(l),
    foe: foe && {
      cityName: foe.cityName, power: foe.power,
      members: foe.members.map(({ officer, level }) => ({ officer, level })).sort((a, b) => (a.officer < b.officer ? -1 : 1)),
    },
  };
}
