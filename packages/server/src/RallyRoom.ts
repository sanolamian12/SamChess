/**
 * 영웅결집의 방 — **Colyseus 껍데기** (2026-12-28). 대기실의 규칙은 `rally-lobby.ts`, 싸움의 규칙은 `rally-room.ts`가 정하고 여기는 잇기만 한다.
 * 짜임은 비무대(`ArenaRoom.ts`)와 같고, 다른 것은 셋이다.
 *
 * - **사람이 열까지**다 — 정산도 한 사람씩 한다. 나가거나 퇴장한 사람은 그 자리에서 정산해(전공 없음) 곧바로 다른 방에 들어갈 수 있다.
 * - **끊긴 사람은 판이 끝날 때까지 돌아올 수 있다** — 1분 뒤부터 AI가 이을 뿐이다.
 * - 장수를 바꾸면 게임 API가 계정에서 다시 낸다 — 클라이언트는 장수의 id만 보낸다.
 */
import { randomUUID } from 'node:crypto';
import { Room, ServerError } from '@colyseus/core';
import type { Client, Deferred } from '@colyseus/core';
import { SQUAD_MAX } from '@samchess/rules';
import type { Intent, OfficerId, PieceType, Side } from '@samchess/rules';
import { roomTitle } from '@samchess/meta';
import type { ArenaEnd, ArenaRefusal, FieldRoomHealth, LiveRoomSummary, RallyOpened, RallyRoomList, RallySeat } from '@samchess/meta';
import { LOBBY_IDLE_MS } from './arena-lobby.ts';
import { canStartRally, emptyRally, joinRally, kickRally, leaveRally, moveRally, pickRally, rallyHost, readyRally, teamOf, viewOfRally, waitRally } from './rally-lobby.ts';
import type { RallyLobby, RallyMember } from './rally-lobby.ts';
import { openRally, rallyEnd, rallySummary, stepRally } from './rally-room.ts';
import type { RallyEvent, RallyPlayer, RallyRoom as Fight } from './rally-room.ts';
import { verifyAccessToken } from './auth.ts';
import { now } from './clock.ts';
import { countEvent } from './traffic.ts';
import { arenaCaps, endArenaMatch, heroForRally, seatInRally, startRallyMatch } from './economy.ts';
import { fieldHolders, inFieldRoom } from './fieldRooms.ts';

const TICK_MS = 250;
const LINGER_MS = 60_000;
const PEOPLE = SQUAD_MAX * 2;

const refuse = (r: ArenaRefusal): ServerError => new ServerError(409, JSON.stringify(r));

type Msg = { t: 'move'; side: Side; piece: PieceType } | { t: 'pick'; officer: OfficerId } | { t: 'ready' } | { t: 'start' }
  | { t: 'kick'; side: Side; piece: PieceType } | { t: 'intent'; intent: Intent } | { t: 'begin' } | { t: 'resync' };

export class RallyRoom extends Room {
  override maxClients = PEOPLE;

  private static readonly rooms = new Set<RallyRoom>();

  private title = '';
  private lobby: RallyLobby | null = null;
  private starting = false;
  private touchedAt = now();
  private battle: Fight | null = null;
  private cities = new Map<string, string>();
  private match = '';
  private openedAt = 0;
  /** 사람마다 한 번 — 정산을 부른 사람 */
  private readonly paid = new Map<string, Promise<void>>();
  private over = false;
  private readonly waiting = new Set<Deferred<Client>>();

  // ── 밖에서 묻는 것 ──

  static async list(): Promise<RallyRoomList> {
    const rooms = [...RallyRoom.rooms].flatMap((r) => {
      const l = r.lobby;
      if (!l || r.battle || r.starting || l.seats.length >= PEOPLE) return [];
      return [{ id: r.roomId, title: l.title, cityName: rallyHost(l)!.cityName, south: teamOf(l, 'P1').length, north: teamOf(l, 'P2').length, open: PEOPLE - l.seats.length }];
    });
    return { rooms, count: RallyRoom.rooms.size, cap: (await arenaCaps()).rally };
  }

  static async health(): Promise<FieldRoomHealth> {
    const all = [...RallyRoom.rooms];
    const fighting = all.filter((r) => r.battle).length;
    return { cap: (await arenaCaps()).rally, rooms: all.length, waiting: all.length - fighting, fighting };
  }

  static live(): LiveRoomSummary[] {
    return [...RallyRoom.rooms].flatMap((r) => (r.battle ? [rallySummary(r.battle, r.roomId, r.openedAt, (uid) => r.cities.get(uid) ?? '')] : []));
  }

  static async closeAll(): Promise<number> {
    const all = [...RallyRoom.rooms];
    await Promise.all(all.map((r) => r.closeForMaintenance().catch((e: unknown) => console.error(`[maintenance] 영웅결집 방 ${r.roomId}을 닫다 실패`, e))));
    return all.length;
  }

  static has(uid: string): boolean {
    return [...RallyRoom.rooms].some((r) => (r.battle
      ? !r.over && r.battle.players.some((p) => p.uid === uid && !p.out)
      : r.lobby?.seats.some((s) => s.uid === uid) === true));
  }

  // ── 들고 나기 ──

  static override async onAuth(token: string): Promise<RallySeat | null> {
    const user = await verifyAccessToken(token);
    if (!user) return null;
    if (inFieldRoom(user.uid)) throw refuse({ reason: '이미 다른 방에 계십니다', code: 'arena.already' });
    const r = await seatInRally(user.uid);
    if ('refused' in r) throw refuse(r.refused);
    return r.seat;
  }

  override async onCreate(options: { title?: unknown }): Promise<void> {
    this.title = roomTitle(options.title);
    RallyRoom.rooms.add(this);
    const cap = (await arenaCaps()).rally;
    if (RallyRoom.rooms.size > cap) {
      RallyRoom.rooms.delete(this);
      throw refuse({ reason: '방이 가득 찼습니다', code: 'arena.full' });
    }
    this.onMessage('*', (client, type, payload) => void this.hear(this.uidOf(client), { t: type, ...(payload as object) } as Msg));
    this.setSimulationInterval(() => this.tick(), TICK_MS);
  }

  override onJoin(client: Client, _options: unknown, seat: RallySeat): void {
    // 두 곳에 한꺼번에 붙으면 `onAuth`를 둘 다 지난다 — 앉는 순간 한 번 더 본다
    if (inFieldRoom(seat.uid)) throw refuse({ reason: '이미 다른 방에 계십니다', code: 'arena.already' });
    if (this.lobby?.banned.includes(seat.uid)) throw refuse({ reason: '방장이 내보낸 방입니다', code: 'rally.banned' });
    const next = this.battle || this.starting || (!this.lobby && this.clients.length > 1) ? null : joinRally(this.lobby ?? emptyRally(this.title), seat);
    if (!next) throw refuse({ reason: '이미 찬 방입니다', code: 'arena.taken' });
    client.userData = { uid: seat.uid };
    this.change(next);
  }

  override async onLeave(client: Client, consented?: boolean): Promise<void> {
    const uid = this.uidOf(client);
    if (!uid) return;
    if (!this.battle) {
      if (this.lobby?.seats.some((s) => s.uid === uid)) this.change(leaveRally(this.lobby, uid));
      return;
    }
    const p = this.battle.players.find((x) => x.uid === uid);
    if (!p || p.out) return;
    this.push({ t: 'gone', uid, left: consented === true });
    countEvent(consented ? 'seat.leave' : 'seat.drop');
    if (consented || this.over) return;
    const back = this.allowReconnection(client, 'manual');
    this.waiting.add(back);
    try {
      const c = await back;
      c.userData = { uid };
      countEvent('seat.back');
      this.push({ t: 'joined', uid });
    } catch {
      countEvent('seat.lost');
    } finally { this.waiting.delete(back); }
  }

  override async onDispose(): Promise<void> {
    RallyRoom.rooms.delete(this);
    if (this.battle) await this.payAll((p) => (p.out ? 'lose' : 'void'));
  }

  // ── 듣기 ──

  private async hear(uid: string, msg: Msg): Promise<void> {
    if (!uid) return;
    if (this.battle) {
      if (msg.t === 'intent') this.push({ t: 'intent', uid, intent: msg.intent });
      if (msg.t === 'begin') this.push({ t: 'begin', uid });
      if (msg.t === 'resync') this.push({ t: 'joined', uid });
      return;
    }
    if (!this.lobby || this.starting) return;
    if (msg.t === 'resync') { this.show(); return; }
    this.touchedAt = now();
    if (msg.t === 'move') this.change(moveRally(this.lobby, uid, msg.side, msg.piece));
    if (msg.t === 'ready') this.change(readyRally(this.lobby, uid));
    if (msg.t === 'kick') this.kick(uid, msg.side, msg.piece);
    if (msg.t === 'start' && canStartRally(this.lobby, uid)) await this.start();
    if (msg.t === 'pick' && typeof msg.officer === 'string') {
      const r = await heroForRally(uid, msg.officer);
      if ('refused' in r) { this.clientOf(uid)?.send('refused', r.refused); return; }
      // 묻는 사이에 시작했거나 나갔으면 버린다
      if (this.lobby && !this.starting && !this.battle) this.change(pickRally(this.lobby, uid, r.hero));
    }
  }

  private kick(by: string, side: Side, piece: PieceType): void {
    const who = this.lobby!.seats.find((s) => s.side === side && s.piece === piece);
    const next = who && kickRally(this.lobby!, by, who.uid, now());
    if (!next || next === this.lobby) return;
    const c = this.clientOf(who.uid);
    this.change(next);
    c?.send('closed', { reason: '방장이 방에서 내보냈습니다', code: 'rally.sentOut' } satisfies ArenaRefusal);
    c?.leave();
  }

  private tick(): void {
    if (this.battle) {
      if (!this.over) this.push({ t: 'tick' });
    } else if (!this.starting && now() - this.touchedAt >= LOBBY_IDLE_MS) void this.shut({ reason: '오래 비어 있어 방을 닫았습니다', code: 'arena.idle' });
  }

  // ── 시작 ──

  private async start(): Promise<void> {
    const people: readonly RallyMember[] = this.lobby!.seats;
    this.starting = true;
    this.match = randomUUID();
    const r = await startRallyMatch(this.match, people.map((s) => ({ uid: s.uid, officer: s.hero!.officer, piece: s.piece })));
    this.starting = false;
    if ('refused' in r) {
      // 누구 탓인지는 그 사람에게만 말하고, 그의 준비만 푼다
      if (this.lobby) this.lobby = { ...this.lobby, seats: this.lobby.seats.map((s) => (s.uid === r.uid ? { ...s, ready: false } : s)) };
      for (const c of this.clients) {
        c.send('refused', r.uid === null || r.uid === this.uidOf(c) ? r.refused : { reason: '지금은 싸울 수 없는 분이 있습니다', code: 'rally.someRefused' });
      }
      if (this.lobby) this.change(this.lobby);
      return;
    }
    // 빼는 사이에 누가 나갔다 — 시작하지 않은 것으로 하고 돌려준다
    if (this.lobby?.seats.length !== people.length || !people.every((p) => this.lobby!.seats.some((s) => s.uid === p.uid))) {
      await Promise.all(people.map((p) => endArenaMatch(this.match, p.uid, 'void')));
      this.show();
      return;
    }
    await this.lock();
    this.openedAt = now();
    this.cities = new Map(people.map((p) => [p.uid, p.cityName]));
    this.battle = openRally(this.match, Math.floor(Math.random() * 1_000_000), people.map((p, i) => ({ uid: p.uid, side: p.side, entry: r.entries[i]! })), now());
    countEvent('room.open');
    for (const p of this.battle.players) {
      const first = stepRally(this.battle, { t: 'joined', uid: p.uid }, now()).out.filter((o) => o.to === p.uid).at(-1)!;
      this.clientOf(p.uid)?.send('opened', { side: p.side, unit: p.unit, first: first.msg, hands: first.hands } satisfies RallyOpened);
    }
  }

  // ── 싸움 ──

  private push(ev: RallyEvent): void {
    const fight = this.battle!;
    if (this.over && ev.t !== 'joined') return;
    const res = stepRally(fight, ev, now());
    for (const o of res.out) this.clientOf(o.to)?.send('sync', { msg: o.msg, hands: o.hands });
    // 나갔거나 퇴장한 사람은 그 자리에서 끝난다 — 쓰러진 뒤에 나간 사람은 승부를 기다린다
    for (const p of fight.players) {
      if (!p.forfeit || this.paid.has(p.uid)) continue;
      const c = this.clientOf(p.uid);
      if (p.out === 'kicked') c?.send('kicked', {});
      // 정산을 들려준 뒤에 내보낸다 — 먼저 끊으면 화면이 오지 않을 소식을 기다린다
      void this.pay(p, 'lose').then(() => { if (p.out === 'kicked') c?.leave(); });
    }
    if (this.over) return;
    if (res.closed) {
      this.over = true;
      void this.payAll((p) => (p.out ? 'lose' : 'void')).then(() => this.disconnect());
    } else if (fight.battle.phase === 'finished') {
      this.over = true;
      const at = now();
      void this.payAll((p) => rallyEnd(fight, p, at));
      this.dropWaiting();
      this.clock.setTimeout(() => void this.disconnect(), LINGER_MS);
    }
  }

  private pay(p: RallyPlayer, how: ArenaEnd): Promise<void> {
    const had = this.paid.get(p.uid);
    if (had) return had;
    const done = endArenaMatch(this.match, p.uid, how).then((merit) => { this.clientOf(p.uid)?.send('settled', { merit }); });
    this.paid.set(p.uid, done);
    return done;
  }
  private async payAll(how: (p: RallyPlayer) => ArenaEnd): Promise<void> {
    await Promise.all(this.battle!.players.map((p) => this.pay(p, how(p))));
  }

  private async closeForMaintenance(): Promise<void> {
    if (!this.battle) { await this.shut({ reason: '점검이 시작되어 방을 닫았습니다', code: 'arena.maintenance' }); return; }
    if (!this.over) this.push({ t: 'shutdown' });
    await Promise.all(this.paid.values());
  }

  // ── 잔일 ──

  private change(next: RallyLobby | null): void {
    this.lobby = next && waitRally(next, now());
    this.touchedAt = now();
    this.show();
  }

  private async shut(why: ArenaRefusal): Promise<void> {
    this.lobby = null;
    this.broadcast('closed', why);
    await this.disconnect();
  }

  /** 기다리던 자리를 놓는다 — 안 놓으면 방이 안 사라진다 */
  private dropWaiting(): void { for (const w of this.waiting) w.reject(new Error('over')); }

  private show(): void {
    if (this.lobby) for (const s of this.lobby.seats) this.clientOf(s.uid)?.send('lobby', viewOfRally(this.lobby, s.uid, now()));
  }

  private uidOf(client: Client): string { return (client.userData as { uid?: string } | undefined)?.uid ?? ''; }
  private clientOf(uid: string): Client | undefined { return this.clients.find((c) => this.uidOf(c) === uid); }
}
fieldHolders.push((uid) => RallyRoom.has(uid));
