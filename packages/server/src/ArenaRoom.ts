/**
 * 비무대의 방 — **Colyseus 껍데기** (2026-12-28). 대기실의 규칙은 `arena-lobby.ts`, 싸움의 규칙은 `room-logic.ts`가 정하고 여기는 잇기만 한다.
 *
 * ```
 *  방장이 만든다 ─▶ [대기실] 차례 · 준비 ─ 시작 ─▶ [싸움] 1:1 연승전 ─▶ 정산하고 접는다
 *      (`create`)     참가자는 목록에서 `joinById`         `openArenaRoom` + `step()`
 * ```
 *
 * - **장수 · 전투력 · 군량은 전부 게임 API가 계정에서 낸다** — 클라이언트가 보내는 것은 방 제목 · 차례 · 의도뿐이다.
 * - 대기실에서 끊긴 사람은 기다리지 않고 나간 것으로 본다(낸 것이 없다). 싸우는 동안은 선전포고 방처럼 1분을 기다린다.
 * - 진영은 시작할 때 정한다 — 방장이 남군(P1), 참가자가 북군(P2).
 * - **방 수는 이 프로세스의 방을 센다**(`rooms`) — 대전 서버는 한 대라는 전제다(`main.ts`).
 */
import { randomUUID } from 'node:crypto';
import { Room, ServerError } from '@colyseus/core';
import type { Client } from '@colyseus/core';
import { RECONNECT_GRACE_MS, arenaResult } from '@samchess/rules';
import type { Intent, OfficerId, Side } from '@samchess/rules';
import { roomTitle } from '@samchess/meta';
import type { ArenaEnd, ArenaOpened, ArenaRefusal, ArenaRoomList, ArenaSeat, FieldRoomHealth, LiveRoomSummary } from '@samchess/meta';
import { LOBBY_IDLE_MS, canStart, joinLobby, leaveLobby, openLobby, reorder, setReady, viewOf } from './arena-lobby.ts';
import type { Lobby } from './arena-lobby.ts';
import { openArenaRoom, roomOver, roomSummary, step } from './room-logic.ts';
import type { RoomState, StepResult } from './room-logic.ts';
import { verifyAccessToken } from './auth.ts';
import { now } from './clock.ts';
import { countEvent } from './traffic.ts';
import { arenaCaps, endArenaMatch, seatInArena, startArenaMatch } from './economy.ts';
import type { Enlist } from './protocol.ts';
import { fieldHolders, inFieldRoom } from './fieldRooms.ts';

const TICK_MS = 250;
/** 정산을 알린 뒤에도 안 나간 사람을 내보내는 때 */
const LINGER_MS = 60_000;
const SIDES: readonly Side[] = ['P1', 'P2'];

/** 거절을 화면까지 나른다 — Colyseus는 오류에 글 하나만 싣는다 */
const refuse = (r: ArenaRefusal): ServerError => new ServerError(409, JSON.stringify(r));

type Msg = { t: 'order'; order: OfficerId[] } | { t: 'ready' } | { t: 'start' } | { t: 'intent'; intent: Intent } | { t: 'resync' };

export class ArenaRoom extends Room {
  override maxClients = 2;

  /** 살아 있는 비무대 방 전부 — 대기실도 싸우는 방도 */
  private static readonly rooms = new Set<ArenaRoom>();

  private title = '';
  private lobby: Lobby | null = null;
  /** 시작을 눌러 게임 API가 군량과 아이템을 빼는 중 */
  private starting = false;
  private touchedAt = now();
  private battle: RoomState | null = null;
  private match = '';
  private openedAt = 0;
  private settling: Promise<void> | null = null;

  // ── 밖에서 묻는 것 ──

  /** 들어갈 수 있는 방과 방 수 — 게임 API의 `GET /arena/rooms`가 묻는다 */
  static async list(): Promise<ArenaRoomList> {
    const rooms = [...ArenaRoom.rooms].flatMap((r) => {
      const l = r.lobby;
      return l && !l.guest && !r.battle ? [{ id: r.roomId, title: l.title, cityName: l.host.cityName, size: l.host.members.length, power: l.host.power }] : [];
    });
    return { rooms, count: ArenaRoom.rooms.size, cap: (await arenaCaps()).arena };
  }

  static async health(): Promise<FieldRoomHealth> {
    const all = [...ArenaRoom.rooms];
    const fighting = all.filter((r) => r.battle).length;
    return { cap: (await arenaCaps()).arena, rooms: all.length, waiting: all.length - fighting, fighting };
  }

  static live(): LiveRoomSummary[] {
    return [...ArenaRoom.rooms].flatMap((r) => (r.battle ? [roomSummary(r.battle, r.roomId, null, r.openedAt)] : []));
  }

  /** 점검 — 대기실은 닫고, 싸우던 판은 접고 돌려준다. 닫은 방 수 */
  static async closeAll(): Promise<number> {
    const all = [...ArenaRoom.rooms];
    await Promise.all(all.map((r) => r.closeForMaintenance().catch((e: unknown) => console.error(`[maintenance] 비무대 방 ${r.roomId}을 닫다 실패`, e))));
    return all.length;
  }

  static has(uid: string): boolean {
    return [...ArenaRoom.rooms].some((r) => (r.battle
      ? !roomOver(r.battle) && SIDES.some((s) => r.battle!.seats[s].enlist.playerId === uid)
      : r.lobby?.host.uid === uid || r.lobby?.guest?.uid === uid));
  }

  // ── 들고 나기 ──

  /** 누구인가 + **앉을 수 있는가** — 방을 만들거나 들어가기 전에 돌아서, 거절된 사람의 빈 방이 안 생긴다 */
  static override async onAuth(token: string): Promise<ArenaSeat | null> {
    const user = await verifyAccessToken(token);
    if (!user) return null;
    if (inFieldRoom(user.uid)) throw refuse({ reason: '이미 다른 방에 계십니다', code: 'arena.already' });
    const r = await seatInArena(user.uid);
    if ('refused' in r) throw refuse(r.refused);
    return r.seat;
  }

  override async onCreate(options: { title?: unknown }): Promise<void> {
    this.title = roomTitle(options.title);
    // 먼저 자리를 잡고 센다 — 둘이 함께 만들어도 상한을 안 넘는다
    ArenaRoom.rooms.add(this);
    const cap = (await arenaCaps()).arena;
    if (ArenaRoom.rooms.size > cap) {
      ArenaRoom.rooms.delete(this);
      throw refuse({ reason: '방이 가득 찼습니다', code: 'arena.full' });
    }
    this.onMessage('*', (client, type, payload) => this.hear(this.uidOf(client), { t: type, ...(payload as object) } as Msg));
    this.setSimulationInterval(() => this.tick(), TICK_MS);
  }

  override onJoin(client: Client, _options: unknown, seat: ArenaSeat): void {
    const next = this.battle || this.starting || (!this.lobby && this.clients.length > 1) ? null
      : this.lobby ? joinLobby(this.lobby, seat) : openLobby(this.title, seat);
    if (!next) throw refuse({ reason: '이미 찬 방입니다', code: 'arena.taken' });
    client.userData = { uid: seat.uid };
    this.lobby = next;
    this.touchedAt = now();
    this.show();
  }

  override async onLeave(client: Client, consented?: boolean): Promise<void> {
    const uid = this.uidOf(client);
    if (!uid) return;
    if (!this.battle) {
      // 시작하는 중에 나갔으면 `start()`가 사람이 모자란 것을 보고 되돌린다
      this.lobby = this.lobby && leaveLobby(this.lobby, uid);
      this.touchedAt = now();
      this.show();
      return;
    }
    const side = this.sideOf(uid);
    if (!side) return;
    void this.dispatch(step(this.battle, { t: 'gone', side }, now()));
    countEvent(consented ? 'seat.leave' : 'seat.drop');
    if (consented || roomOver(this.battle)) return;
    try {
      const back = await this.allowReconnection(client, RECONNECT_GRACE_MS / 1000);
      back.userData = { uid };
      countEvent('seat.back');
      void this.dispatch(step(this.battle, { t: 'joined', side }, now()));
    } catch {
      countEvent('seat.lost');
    }
  }

  /** 방이 사라진다 — 둘 다 나가 버려 승부가 안 난 판이면 돌려준다 */
  override async onDispose(): Promise<void> {
    ArenaRoom.rooms.delete(this);
    await this.settling;
    if (this.battle && !this.battle.closed && !roomOver(this.battle)) await this.endBoth(() => 'void');
  }

  // ── 듣기 ──

  private hear(uid: string, msg: Msg): void {
    if (this.battle) {
      const side = this.sideOf(uid);
      if (!side) return;
      if (msg.t === 'intent') void this.dispatch(step(this.battle, { t: 'intent', side, intent: msg.intent }, now()));
      if (msg.t === 'resync') void this.dispatch(step(this.battle, { t: 'joined', side }, now()));
      return;
    }
    if (!this.lobby || this.starting) return;
    // 화면이 리스너를 건 뒤 청한다 — 들어오는 순간의 통은 놓칠 수 있다
    if (msg.t === 'resync') { this.show(); return; }
    this.touchedAt = now();
    if (msg.t === 'order' && Array.isArray(msg.order)) this.lobby = reorder(this.lobby, uid, msg.order);
    if (msg.t === 'ready') this.lobby = setReady(this.lobby, uid);
    if (msg.t === 'start' && canStart(this.lobby, uid)) { void this.start(); return; }
    this.show();
  }

  private tick(): void {
    if (this.battle) {
      if (!this.battle.closed) void this.dispatch(step(this.battle, { t: 'tick' }, now()));
    } else if (!this.starting && now() - this.touchedAt >= LOBBY_IDLE_MS) this.shut({ reason: '오래 비어 있어 방을 닫았습니다', code: 'arena.idle' });
  }

  // ── 시작 ──

  private async start(): Promise<void> {
    const l = this.lobby!;
    this.starting = true;
    this.match = randomUUID();
    const seats = { P1: l.host, P2: l.guest! };
    const order = (s: ArenaSeat): { uid: string; order: OfficerId[] } => ({ uid: s.uid, order: s.members.map((m) => m.officer) });
    const r = await startArenaMatch(this.match, { P1: order(seats.P1), P2: order(seats.P2) });
    this.starting = false;

    if ('refused' in r) {
      // 준비를 풀고 양쪽에 말한다 — 거절된 쪽이 아니면 「상대가 시작할 수 없다」다
      if (this.lobby) this.lobby = { ...this.lobby, ready: false };
      for (const c of this.clients) {
        const mine = r.side === null || seats[r.side].uid === this.uidOf(c);
        c.send('refused', mine ? r.refused : { reason: '상대가 지금은 싸울 수 없습니다', code: 'arena.foeRefused' });
      }
      this.show();
      return;
    }
    // 빼는 사이에 누가 나갔다 — 시작하지 않은 것으로 하고 돌려준다
    if (this.lobby?.host.uid !== seats.P1.uid || this.lobby.guest?.uid !== seats.P2.uid) {
      await Promise.all(SIDES.map((s) => endArenaMatch(this.match, seats[s].uid, 'void')));
      this.show();
      return;
    }

    await this.lock();
    const enlist = (s: Side): Enlist => ({ playerId: seats[s].uid, entries: r.entries[s], squadName: seats[s].cityName, squadId: null, power: seats[s].power, deploy: null });
    this.openedAt = now();
    this.battle = openArenaRoom(this.match, Math.floor(Math.random() * 1_000_000), { P1: enlist('P1'), P2: enlist('P2') }, now(), Math.floor(Math.random() * 2 ** 31));
    countEvent('room.open');
    for (const c of this.clients) {
      const side = this.sideOf(this.uidOf(c))!;
      const foe = seats[side === 'P1' ? 'P2' : 'P1'];
      const res = step(this.battle, { t: 'joined', side }, now());
      this.battle = res.room;
      const opened: ArenaOpened = { side, foe: { cityName: foe.cityName, power: foe.power }, first: res.out.filter((o) => o.to === side).at(-1)!.msg };
      c.send('opened', opened);
    }
  }

  // ── 싸움 ──

  private dispatch(res: StepResult): Promise<void> {
    this.battle = res.room;
    for (const o of res.out) this.clientOf(o.to)?.send('sync', o.msg);
    if (res.closed) {
      this.settling = this.endBoth(() => 'void');
      const done = this.settling;
      void this.disconnect();
      return done;
    }
    const over = !this.settling && roomOver(this.battle) ? arenaResult(this.battle.battle) : null;
    if (over) {
      this.settling = this.endBoth((side) => (over.winner === null ? 'draw' : over.winner === side ? 'win' : 'lose'));
      this.clock.setTimeout(() => void this.disconnect(), LINGER_MS);
    }
    return this.settling ?? Promise.resolve();
  }

  /** 양쪽을 정산하고 받은 전공을 알린다 — 자리를 비운 사람도 정산한다 */
  private async endBoth(how: (side: Side) => ArenaEnd): Promise<void> {
    const seats = this.battle!.seats;
    await Promise.all(SIDES.map(async (side) => {
      const merit = await endArenaMatch(this.match, seats[side].enlist.playerId, how(side));
      this.clientOf(side)?.send('settled', { merit });
    }));
  }

  private async closeForMaintenance(): Promise<void> {
    if (!this.battle) { await this.shut({ reason: '점검이 시작되어 방을 닫았습니다', code: 'arena.maintenance' }); return; }
    await this.dispatch(step(this.battle, { t: 'shutdown' }, now()));
    await this.settling;
  }

  // ── 잔일 ──

  /** 대기실을 닫는다 — 낸 것이 없으니 말만 하고 끝난다 */
  private async shut(why: ArenaRefusal): Promise<void> {
    this.lobby = null;
    this.broadcast('closed', why);
    await this.disconnect();
  }

  private show(): void {
    if (this.lobby) for (const c of this.clients) if (this.seated(this.uidOf(c))) c.send('lobby', viewOf(this.lobby, this.uidOf(c)));
  }

  private seated(uid: string): boolean { return uid !== '' && (this.lobby?.host.uid === uid || this.lobby?.guest?.uid === uid); }
  private uidOf(client: Client): string { return (client.userData as { uid?: string } | undefined)?.uid ?? ''; }
  private sideOf(uid: string): Side | undefined { return SIDES.find((s) => this.battle?.seats[s].enlist.playerId === uid); }
  private clientOf(side: Side): Client | undefined { return this.clients.find((c) => this.sideOf(this.uidOf(c)) === side); }
}
fieldHolders.push((uid) => ArenaRoom.has(uid));
