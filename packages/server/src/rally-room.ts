/**
 * 영웅결집의 **싸움을 미는 층** (2026-12-28, `Design/중원_기획.md` §4-1) — 순수 함수. 시각은 인자로 받는다.
 *
 * 판은 보통의 대전 판 하나이고(`scenario: 'rally'`), 다른 것은 **한 편을 여러 사람이 장수 하나씩 나눠 둔다**는 것뿐이다.
 * 두 사람의 방(`room-logic.ts`)은 「진영 = 사람」이라 이탈이 곧 항복이다. 여기서는 한 사람 때문에 편이 지면 안 되므로 **떠난 사람의 장수를 AI가 잇는다**
 * — 그래서 항복도 유휴로 접기도 없다 (12-28 기획자).
 *
 * | 그 장수를 둘 사람이 | 어떻게 되나 |
 * |---|---|
 * | `CONTROL_MS`를 넘겼다 | 상대편 누구나 [차례 가져오기]로 그 차례를 끝낸다. 한 번이면 경고, `RALLY_STEALS`번이면 **퇴장** |
 * | 스스로 나갔다 · 퇴장당했다 | 곧바로, 끝까지 AI. 못 돌아오고 이겨도 전공이 없다 |
 * | 끊겼다 | `RECONNECT_GRACE_MS` 뒤부터 AI. 돌아오면 다시 제가 두고 전공도 받는다. 끊겨 있는 동안 빼앗긴 차례는 경고로 안 센다 |
 *
 * 아무도 안 가져오면 판이 멈추므로 `RALLY_STEAL_MS`를 더 기다린 뒤 방이 대신 가져온다 — 상대편이 모두 끊겨 가져올 사람이 없어도 같다 (12-28 기획자).
 * 모두 사라지면 접고 돌려준다.
 */
import {
  CONTROL_MS, RECONNECT_GRACE_MS, advanceTime, apply, controllingSide, createBattle, eventsFor, skippedScoutLimitMs, takeTurn, toWire, validate,
} from '@samchess/rules';
import { rosterPower } from '@samchess/meta';
import type { LiveRoomSummary, RallyHand } from '@samchess/meta';
import type { BattleEvent, BattlePhase, BattleState, Intent, RoomClose, RosterEntry, ServerMsg, Side, UnitId } from '@samchess/rules';

const SIDES: readonly Side[] = ['P1', 'P2'];
/** 차례를 이만큼 빼앗기면 퇴장이다 — 한 판 동안 센다 */
export const RALLY_STEALS = 2;
/** 20초를 넘긴 차례를 상대가 가져가기를 기다리는 시간 — 넘으면 방이 가져온다 */
export const RALLY_STEAL_MS = 30_000;
/** AI가 이어받은 장수의 차례를 이만큼 보여 준 뒤 둔다 — 곧바로 두면 여러 수가 한꺼번에 지나간다 */
export const RALLY_AI_MS = 1_500;
/** 사람이 낼 수 있는 의도 — 항복 · 판정 주체의 의도는 없다. 차례 가져오기는 상대편의 것이라 따로 본다 */
const HANDS: ReadonlySet<Intent['t']> = new Set(['move', 'undoMove', 'attack', 'castTactic', 'meditate', 'castUniqueSkill', 'useItem', 'endTurn']);

export interface RallyPlayer {
  readonly uid: string;
  readonly side: Side;
  readonly unit: UnitId;
  connected: boolean;
  goneAt: number | null;
  /** 스스로 나갔다(`left`) · 차례를 두 번 빼앗겨 퇴장했다(`kicked`) — 못 돌아온다 */
  out: 'left' | 'kicked' | null;
  /** 장수가 살아 있는데 나갔거나 퇴장당했다 — 이겨도 전공이 없다 */
  forfeit: boolean;
  /** 붙어 있으면서 빼앗긴 차례 */
  stolen: number;
}

export interface RallyRoom {
  battle: BattleState;
  players: RallyPlayer[];
  phaseAt: number;
  phaseNow: BattlePhase;
  begun: Set<string>;
  /** 관리자 화면이 보는 두 편의 명단 */
  lines: Record<Side, RosterEntry[]>;
  closed: RoomClose | null;
  /** 모두에게 마지막으로 알린 「누가 비웠나」 — 시간이 지나 AI가 이어받은 것도 그 순간 알린다 */
  told: string;
}

export type RallyEvent =
  | { t: 'joined'; uid: string }
  | { t: 'gone'; uid: string; left: boolean }
  | { t: 'intent'; uid: string; intent: Intent }
  | { t: 'begin'; uid: string }
  | { t: 'tick' }
  | { t: 'shutdown' };

export interface RallyOut { to: string; msg: ServerMsg; hands: RallyHand[] }
export interface RallyStep { room: RallyRoom; out: RallyOut[]; closed: RoomClose | null }

export interface RallyEnlist { uid: string; side: Side; entry: RosterEntry }

export function openRally(matchId: string, seed: number, people: readonly RallyEnlist[], nowMs: number): RallyRoom {
  const line = (side: Side): RosterEntry[] => people.filter((p) => p.side === side).map((p) => p.entry);
  let battle = createBattle({ matchId, seed, scenario: 'rally', rosters: { P1: line('P1'), P2: line('P2') } });
  for (const side of SIDES) battle = apply(battle, side, { t: 'ready' }).state;
  const room: RallyRoom = {
    battle, told: '', phaseAt: nowMs, phaseNow: battle.phase, begun: new Set(), closed: null, lines: { P1: line('P1'), P2: line('P2') },
    players: people.map(({ uid, side, entry }) => ({ uid, side, unit: `${side}-${entry.piece}` as UnitId, connected: true, goneAt: null, out: null, forfeit: false, stolen: 0 })),
  };
  room.told = JSON.stringify(handsOf(room, nowMs));
  return room;
}

/** 이 사람이 지금 자리에 없는가 — 그 장수는 AI가 둔다 */
export const awayRally = (p: RallyPlayer, nowMs: number): boolean => p.out !== null || (p.goneAt !== null && nowMs - p.goneAt >= RECONNECT_GRACE_MS);
const away = awayRally;

/** 지금 차례를 둘 사람 — 조종당한 장수의 차례는 **조종하는 장수의 임자**가 둔다 */
export function driverOf(room: RallyRoom): RallyPlayer | null {
  const u = room.battle.phase === 'control' && room.battle.activeUnit ? room.battle.units[room.battle.activeUnit] : undefined;
  return u ? room.players.find((p) => p.unit === (u.control?.by ?? u.id)) ?? null : null;
}

export function stepRally(room: RallyRoom, ev: RallyEvent, nowMs: number): RallyStep {
  if (room.closed) return { room, out: [], closed: null };
  const out: RallyOut[] = [];
  const say = (p: RallyPlayer, events: BattleEvent[], close?: RoomClose): void => {
    out.push({ to: p.uid, msg: { ...sync(room, p, events, nowMs), ...(close ? { close } : {}) }, hands: handsOf(room, nowMs) });
  };
  const run = (r: { state: BattleState; events: BattleEvent[] }): void => {
    // 장수가 바뀌면 단계가 같은 제어여도 20초를 새로 센다
    const turn = room.battle.activeUnit;
    room.battle = r.state;
    if (r.state.phase !== room.phaseNow || r.state.activeUnit !== turn) {
      room.phaseNow = r.state.phase;
      room.phaseAt = nowMs;
      if (r.state.phase === 'control') room.battle.controlStartedAtMs = nowMs;
    }
    for (const p of room.players) say(p, r.events);
  };
  const close = (reason: RoomClose['reason']): RallyStep => {
    room.closed = { reason, refund: ['P1', 'P2'] };
    for (const p of room.players) say(p, [], room.closed);
    return { room, out, closed: room.closed };
  };
  if (ev.t === 'shutdown') return room.battle.phase === 'finished' ? { room, out, closed: null } : close('maintenance');

  const me = 'uid' in ev ? room.players.find((p) => p.uid === ev.uid) : undefined;
  if (me && ev.t === 'gone') {
    if (me.connected) { me.connected = false; me.goneAt = nowMs; }
    if (ev.left && !me.out) { me.out = 'left'; me.forfeit = room.battle.units[me.unit]!.alive; }
  }
  if (me && ev.t === 'joined' && !me.out) {
    Object.assign(me, { connected: true, goneAt: null });
    say(me, []);
  }
  if (me && ev.t === 'intent' && !me.out) {
    if (ev.intent.t === 'forceSkipTurn') {
      const who = driverOf(room);
      if (who && who.side !== me.side && !away(who, nowMs) && nowMs - room.phaseAt >= CONTROL_MS) steal(room, who, run);
    } else if (driverOf(room) === me && HANDS.has(ev.intent.t)) {
      const side = controllingSide(room.battle, room.battle.units[room.battle.activeUnit!]!);
      if (validate(room.battle, side, ev.intent).ok) run(apply(room.battle, side, ev.intent));
    }
  }
  if (me && ev.t === 'begin' && room.battle.phase === 'scout' && !room.begun.has(me.uid)) {
    room.begun.add(me.uid);
    say(me, []);
  }

  drive(room, nowMs, run);
  if (room.battle.phase !== 'finished' && room.players.every((p) => away(p, nowMs))) return close('left');
  // 누가 자리를 비웠거나 돌아왔다 — 이번 걸음에 아무 통도 안 나갔으면 그것만 알린다
  const hands = JSON.stringify(handsOf(room, nowMs));
  if (out.length < room.players.length && hands !== room.told) for (const p of room.players) if (!out.some((o) => o.to === p.uid)) say(p, []);
  room.told = hands;
  return { room, out, closed: null };
}

/** 20초를 넘긴 차례를 끝낸다 — 붙어 있는 사람이면 한 번 센다. 「누가 넘겼나」는 그 차례의 상대편이다 */
function steal(room: RallyRoom, who: RallyPlayer, run: (r: { state: BattleState; events: BattleEvent[] }) => void): void {
  if (who.connected && ++who.stolen >= RALLY_STEALS) { who.out = 'kicked'; who.forfeit = true; }
  run(apply(room.battle, who.side === 'P1' ? 'P2' : 'P1', { t: 'forceSkipTurn' }));
}

function drive(room: RallyRoom, nowMs: number, run: (r: { state: BattleState; events: BattleEvent[] }) => void): void {
  for (let guard = 0; guard < 8; guard++) {
    const b = room.battle;
    const waited = nowMs - room.phaseAt;
    if (b.phase === 'scout') {
      const all = room.players.every((p) => room.begun.has(p.uid) || away(p, nowMs));
      if (!all && waited < skippedScoutLimitMs(b)) return;
      run(advanceTime(b));
    } else if (b.phase === 'running') {
      run(advanceTime(b));
    } else if (b.phase === 'control') {
      const who = driverOf(room);
      const idle = !who || away(who, nowMs);
      if (!idle) {
        if (waited < CONTROL_MS + RALLY_STEAL_MS) return;
        steal(room, who, run);
        continue;
      }
      if (waited < RALLY_AI_MS) return;
      // 기본 AI다 — 게임용 공격형은 싸움을 두고 적 군량고로 달려, 빈자리 하나가 편의 승부를 정해 버린다(3 : 5에서 셋이 65% 이겼다)
      run(takeTurn(b));
    } else return;
  }
}

const handsOf = (room: RallyRoom, nowMs: number): RallyHand[] => room.players.map((p) => ({ unit: p.unit, ai: away(p, nowMs), ...(p.stolen > 0 && !p.out ? { warned: true } : {}) }));

export function rallyDeadline(room: RallyRoom, nowMs: number): number | null {
  const left = (span: number): number => Math.max(0, span - (nowMs - room.phaseAt));
  if (room.battle.phase === 'scout') return left(skippedScoutLimitMs(room.battle));
  const who = driverOf(room);
  return who && !away(who, nowMs) ? left(CONTROL_MS) : null;
}

function sync(room: RallyRoom, p: RallyPlayer, events: BattleEvent[], nowMs: number): ServerMsg {
  return {
    // 받는 사람의 장수를 `solo`로 — 화면은 옛 전장처럼 그 장수의 차례만 제 것으로 본다(`playedBy`). 권위 판에는 없다
    t: 'sync', state: { ...toWire(room.battle, p.side), solo: p.unit }, events: eventsFor(room.battle, events, p.side), deadlineInMs: rallyDeadline(room, nowMs),
    ...(room.battle.phase === 'scout' && room.begun.has(p.uid) ? { begun: true } : {}),
  };
}

/**
 * 끝난 판에서 이 사람의 몫 — 이긴 편이라도 **제 장수를 AI가 두고 있으면** 전공이 없다.
 * 장수가 쓰러진 뒤에 나간 사람은 AI가 이어받을 것이 없으니 받는다.
 */
export function rallyEnd(room: RallyRoom, p: RallyPlayer, nowMs: number): 'win' | 'lose' | 'draw' {
  const w = room.battle.winner;
  if (w === null) return 'draw';
  if (w !== p.side) return 'lose';
  return p.forfeit || (away(p, nowMs) && room.battle.units[p.unit]!.alive) ? 'lose' : 'win';
}

/** 관리자 「전투」 화면의 한 줄 — 편마다 King의 임자가 대표이고 나머지는 `mates`다 */
export function rallySummary(room: RallyRoom, roomId: string, openedAt: number, city: (uid: string) => string): LiveRoomSummary {
  const seat = (side: Side) => {
    const line = room.players.filter((p) => p.side === side);
    const king = line.find((p) => room.battle.units[p.unit]!.piece === 'King')!;
    const units = Object.values(room.battle.units).filter((u) => u.side === side);
    return {
      uid: king.uid, squadName: city(king.uid), power: rosterPower(room.lines[side]), connected: line.some((p) => p.connected && !p.out),
      officers: room.lines[side].map((e) => e.officer), alive: units.filter((u) => u.hp > 0).length, total: units.length,
      mates: line.filter((p) => p !== king).map((p) => p.uid),
    };
  };
  return {
    roomId, war: null, rally: true, openedAt, phase: room.battle.phase, time: room.battle.time, winner: room.battle.winner, seats: { P1: seat('P1'), P2: seat('P2') },
  };
}
