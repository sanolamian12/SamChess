/**
 * 영웅결집의 방 — 대기실부터 싸움 끝까지 **소켓 하나** (2026-12-28, 서버는 `RallyRoom`). 비무대(`arenaLink.ts`)와 같은 짜임이고 판이 하나뿐이다.
 *
 * 받는 통마다 `hands`(누구를 AI가 두는가 · 누가 경고를 받았는가)가 딸려 온다 — 판의 상태가 아니라 방의 사정이라 판정 주체와 따로 준다.
 */
import type { Room } from 'colyseus.js';
import { Client } from 'colyseus.js';
import { applyWire } from '@samchess/rules';
import type { BattleState, Intent, OfficerId, PieceType, ServerMsg, Side } from '@samchess/rules';
import type { ArenaRefusal, RallyHand, RallyLobbyView, RallyOpened } from '@samchess/meta';
import { fieldClient, toArenaError } from './arenaLink.ts';
import { serverUrl } from './online.ts';
import type { BattleTransport, RoomClose } from './transport.ts';

const RALLY_ROOM = 'rally';

/** 판정 주체 — 재생기를 닫아도 방은 안 떠난다 */
export class RallyFight implements BattleTransport {
  readonly initial: BattleState;
  readonly humanSide: Side;
  readonly skippedDeploy = true;
  readonly canQuit = true;
  private inbox: ((msg: ServerMsg) => void) | null = null;
  private readonly early: { msg: ServerMsg; at: number }[] = [];
  private readonly room: Room;
  private readonly quit: () => void;

  constructor(room: Room, first: ServerMsg, quit: () => void) {
    this.room = room;
    this.quit = quit;
    // 내 장수(`P1-King`)가 실려 온다 — 다시 붙었을 때도 어느 편인지 여기서 안다
    this.humanSide = first.state.solo!.slice(0, 2) as Side;
    this.initial = applyWire({ log: [] } as unknown as BattleState, first);
    this.push(first);
  }

  push(msg: ServerMsg): void {
    if (this.inbox) this.inbox(msg);
    else this.early.push({ msg, at: performance.now() });
  }

  open(inbox: (msg: ServerMsg) => void): void {
    this.inbox = inbox;
    // 화면이 뜨는 동안 기다린 만큼 마감을 깎는다
    for (const { msg, at } of this.early.splice(0)) {
      inbox(msg.deadlineInMs === null ? msg : { ...msg, deadlineInMs: Math.max(0, msg.deadlineInMs - (performance.now() - at)) });
    }
  }

  /** 항복은 없다 — 나가기는 「내가 방을 나간다」이고 그 장수는 AI가 잇는다 */
  send(intent: Intent): void { if (intent.t === 'surrender') this.quit(); else this.room.send('intent', { intent }); }
  ready(): void { /* 서버는 기다려 주지 않는다 */ }
  begin(): void { this.room.send('begin', {}); }
  close(): void { this.inbox = null; }
}

export interface RallyHooks {
  onLobby?: (view: RallyLobbyView) => void;
  /** 거절당했다 — 대기실에 그대로 있다 */
  onRefused?: (why: ArenaRefusal) => void;
  /** 방이 닫혔거나 끊겼다 — `null`이면 그냥 끊긴 것이다 */
  onGone?: (why: ArenaRefusal | null) => void;
  onOpened?: () => void;
  onHands?: (hands: readonly RallyHand[]) => void;
  /** 차례를 두 번 빼앗겨 퇴장당했다 */
  onKicked?: () => void;
  /** 스스로 나왔다 */
  onQuit?: () => void;
}

export class RallyLink {
  hooks: RallyHooks = {};
  fight: RallyFight | null = null;
  hands: readonly RallyHand[] = [];
  /** 성립하지 않고 접혔다 */
  closed: RoomClose | null = null;

  private readonly room: Room;
  /** 방을 떠나도 끊김이 아니다 — 내가 나왔거나 · 퇴장당했거나 · 판이 끝났다 */
  private done = false;
  private why: ArenaRefusal | null = null;
  private readonly settled: Promise<number | null>;

  private constructor(room: Room) {
    this.room = room;
    room.onMessage('lobby', (v: RallyLobbyView) => this.hooks.onLobby?.(v));
    room.onMessage('refused', (w: ArenaRefusal) => this.hooks.onRefused?.(w));
    room.onMessage('closed', (w: ArenaRefusal) => { this.why = w; });
    room.onMessage('opened', (o: RallyOpened) => { this.sync(o.first, o.hands); this.hooks.onOpened?.(); });
    room.onMessage('sync', (m: { msg: ServerMsg; hands: RallyHand[] }) => this.sync(m.msg, m.hands));
    room.onMessage('kicked', () => { this.done = true; this.hooks.onKicked?.(); });
    this.settled = new Promise((resolve) => room.onMessage('settled', (m: { merit: number | null }) => resolve(m.merit)));
    room.onLeave(() => { if (!this.done) this.hooks.onGone?.(this.why); });
  }

  static async create(title: string, url = serverUrl(), token?: string): Promise<RallyLink> {
    const c = await fieldClient(url, token);
    return new RallyLink(await c.create(RALLY_ROOM, { title }).catch(toArenaError));
  }

  static async join(id: string, url = serverUrl(), token?: string): Promise<RallyLink> {
    const c = await fieldClient(url, token);
    return new RallyLink(await c.joinById(id, {}).catch(toArenaError));
  }

  /** 끊긴 싸움에 다시 붙는다 — 지금 판의 스냅샷이 올 때까지 기다린다 */
  static async rejoin(key: string, url = serverUrl(), timeoutMs = 8_000): Promise<RallyLink> {
    const link = new RallyLink(await new Client(url).reconnect(key));
    link.resync();
    const until = performance.now() + timeoutMs;
    while (!link.fight && performance.now() < until) await new Promise((r) => setTimeout(r, 50));
    if (!link.fight) { link.leave(); throw new Error('판의 스냅샷이 안 온다'); }
    return link;
  }

  get reconnectionToken(): string { return this.room.reconnectionToken; }

  // ── 대기실 ──
  resync(): void { this.room.send('resync', {}); }
  move(side: Side, piece: PieceType): void { this.room.send('move', { side, piece }); }
  pick(officer: OfficerId): void { this.room.send('pick', { officer }); }
  ready(): void { this.room.send('ready', {}); }
  start(): void { this.room.send('start', {}); }
  kick(side: Side, piece: PieceType): void { this.room.send('kick', { side, piece }); }

  /** 정산으로 받은 전공 — 시간 안에 안 오면 `null` */
  waitForSettled(timeoutMs: number): Promise<number | null> {
    return Promise.race([this.settled, new Promise<null>((r) => setTimeout(() => r(null), timeoutMs))]);
  }

  leave(): void {
    this.done = true;
    this.hooks = {};
    // 퇴장당한 뒤에는 서버가 이미 끊었다 — 닫힌 소켓에 또 쓰지 않는다
    if (this.room.connection.isOpen) void this.room.leave().catch(() => { /* 이미 끊긴 방이다 */ });
  }

  private sync(m: ServerMsg, hands: RallyHand[]): void {
    if (m.close) this.closed = m.close;
    if (m.close || m.state.phase === 'finished') this.done = true;
    this.hands = hands;
    if (this.fight) this.fight.push(m);
    else this.fight = new RallyFight(this.room, m, () => { const { onQuit } = this.hooks; this.leave(); onQuit?.(); });
    this.hooks.onHands?.(hands);
  }
}
