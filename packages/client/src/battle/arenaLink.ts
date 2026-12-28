/**
 * 비무대의 방 — 대기실부터 연승전 끝까지 **소켓 하나** (2026-12-28, 서버는 `ArenaRoom`).
 *
 * 연승전은 싸움마다 판이 새로 선다. 전투 화면(재생기 · 씬)은 판 하나만 알므로, 오는 통을 **싸움마다 갈라** 판정 주체(`ArenaBout`) 하나씩으로 준다 —
 * 화면은 한 싸움이 끝나면 `next()`로 다음 것을 기다렸다 새로 띄운다. 연출이 늦어 다음 싸움의 통이 먼저 와도 그 싸움의 것으로 쌓인다.
 *
 * 리스너는 방에 붙자마자 한 번에 건다 — 늦게 걸면 놓친다. 들어오는 순간의 대기실 통은 그래도 놓칠 수 있어 `resync`로 다시 청한다.
 */
import { Client } from 'colyseus.js';
import type { Room } from 'colyseus.js';
import { applyWire } from '@samchess/rules';
import type { BattleState, Intent, OfficerId, ServerMsg, Side } from '@samchess/rules';
import type { ArenaLobbyView, ArenaOpened, ArenaRefusal } from '@samchess/meta';
import { getAccessToken } from '../meta/auth.ts';
import { serverUrl } from './online.ts';
import type { BattleTransport, RoomClose } from './transport.ts';

const ARENA_ROOM = 'arena';

/** 싸움 하나의 판정 주체 — 재생기를 닫아도 방은 안 떠난다 */
export class ArenaBout implements BattleTransport {
  readonly initial: BattleState;
  private inbox: ((msg: ServerMsg) => void) | null = null;
  private readonly early: { msg: ServerMsg; at: number }[] = [];

  readonly n: number;
  readonly humanSide: Side;
  private readonly room: Room;

  constructor(room: Room, humanSide: Side, first: ServerMsg) {
    this.room = room;
    this.humanSide = humanSide;
    this.n = first.state.arena!.n;
    this.initial = applyWire({ log: [] } as unknown as BattleState, first);
    this.push(first);
  }

  push(msg: ServerMsg): void {
    if (this.inbox) this.inbox(msg);
    else this.early.push({ msg, at: performance.now() });
  }

  open(inbox: (msg: ServerMsg) => void): void {
    this.inbox = inbox;
    // 화면이 뜨는 동안 기다린 만큼 마감을 깎는다 — 안 그러면 남은 시간이 서버보다 길게 보인다
    for (const { msg, at } of this.early.splice(0)) {
      inbox(msg.deadlineInMs === null ? msg : { ...msg, deadlineInMs: Math.max(0, msg.deadlineInMs - (performance.now() - at)) });
    }
  }

  send(intent: Intent): void { this.room.send('intent', { intent }); }
  ready(): void { /* 서버는 기다려 주지 않는다 */ }
  close(): void { this.inbox = null; }
}

export interface ArenaHooks {
  onLobby?: (view: ArenaLobbyView) => void;
  /** 시작을 거절당했다 — 대기실에 그대로 있다 */
  onRefused?: (why: ArenaRefusal) => void;
  /** 방이 닫혔거나 끊겼다 — `null`이면 그냥 끊긴 것이다. 싸우는 중이면 다시 붙어 본다 */
  onGone?: (why: ArenaRefusal | null) => void;
  /** 싸움이 시작됐다 */
  onOpened?: () => void;
}

export class ArenaLink {
  /** 지금 화면 — 화면이 바뀔 때마다 갈아 끼운다 */
  hooks: ArenaHooks = {};
  side: Side | null = null;
  foe: ArenaOpened['foe'] | null = null;
  /** 성립하지 않고 접혔다 */
  closed: RoomClose | null = null;

  private readonly room: Room;
  private bouts: ArenaBout[] = [];
  private waiting: (() => void)[] = [];
  private leaving = false;
  private why: ArenaRefusal | null = null;
  private readonly settled: Promise<number | null>;

  private constructor(room: Room) {
    this.room = room;
    room.onMessage('lobby', (v: ArenaLobbyView) => this.hooks.onLobby?.(v));
    room.onMessage('refused', (w: ArenaRefusal) => this.hooks.onRefused?.(w));
    room.onMessage('closed', (w: ArenaRefusal) => { this.why = w; });
    room.onMessage('opened', (o: ArenaOpened) => { this.begin(o.side, o.foe, o.first); this.hooks.onOpened?.(); });
    room.onMessage('sync', (m: ServerMsg) => this.sync(m));
    this.settled = new Promise((resolve) => room.onMessage('settled', (m: { merit: number | null }) => resolve(m.merit)));
    room.onLeave(() => {
      if (!this.leaving && !this.closed) this.hooks.onGone?.(this.why);
      this.wake();
    });
  }

  private static async client(url: string, token?: string): Promise<Client> {
    const c = new Client(url);
    const auth = token ?? await getAccessToken();
    if (auth) c.auth.token = auth;
    return c;
  }

  /** 방을 만든다. 거절되면 `ArenaError` */
  static async create(title: string, url = serverUrl(), token?: string): Promise<ArenaLink> {
    const c = await ArenaLink.client(url, token);
    return new ArenaLink(await c.create(ARENA_ROOM, { title }).catch(toArenaError));
  }

  static async join(id: string, url = serverUrl(), token?: string): Promise<ArenaLink> {
    const c = await ArenaLink.client(url, token);
    return new ArenaLink(await c.joinById(id, {}).catch(toArenaError));
  }

  /** 끊긴 싸움에 다시 붙는다 — 지금 판의 스냅샷이 올 때까지 기다린다 */
  static async rejoin(key: string, side: Side, foe: ArenaOpened['foe'], url = serverUrl(), timeoutMs = 8_000): Promise<ArenaLink> {
    const link = new ArenaLink(await new Client(url).reconnect(key));
    link.side = side;
    link.foe = foe;
    link.resync();
    const late = new Promise<'late'>((r) => setTimeout(() => r('late'), timeoutMs));
    if (await Promise.race([link.next(0), late]) === 'late' || link.bouts.length === 0) { link.leave(); throw new Error('판의 스냅샷이 안 온다'); }
    return link;
  }

  get reconnectionToken(): string { return this.room.reconnectionToken; }

  // ── 대기실 ──
  resync(): void { this.room.send('resync', {}); }
  order(order: OfficerId[]): void { this.room.send('order', { order }); }
  ready(): void { this.room.send('ready', {}); }
  start(): void { this.room.send('start', {}); }

  // ── 싸움 ──
  /** 지금 싸움 — 다시 붙었으면 몇째부터일 수 있다 */
  get current(): ArenaBout | null { return this.bouts.at(-1) ?? null; }

  /** `n`째 다음 싸움이 설 때까지 기다린다. 더 없으면(접혔다 · 끊겼다) `null` */
  async next(n: number): Promise<ArenaBout | null> {
    for (;;) {
      const b = this.bouts.find((x) => x.n > n);
      if (b) return b;
      if (this.closed || !this.room.connection.isOpen) return null;
      await new Promise<void>((r) => this.waiting.push(r));
    }
  }

  /** 정산으로 받은 전공 — 시간 안에 안 오면 `null`(계정은 서버가 고쳤거나 고칠 것이다) */
  waitForSettled(timeoutMs: number): Promise<number | null> {
    return Promise.race([this.settled, new Promise<null>((r) => setTimeout(() => r(null), timeoutMs))]);
  }

  leave(): void {
    this.leaving = true;
    this.hooks = {};
    this.wake();
    void this.room.leave().catch(() => { /* 이미 끊긴 방이다 */ });
  }

  private begin(side: Side, foe: ArenaOpened['foe'], first: ServerMsg): void {
    this.side = side;
    this.foe = foe;
    this.sync(first);
  }

  private sync(m: ServerMsg): void {
    if (!this.side || !m.state.arena) return;
    if (m.close) this.closed = m.close;
    const n = m.state.arena.n;
    const had = this.bouts.find((b) => b.n === n);
    if (had) had.push(m);
    else if (n > (this.current?.n ?? 0)) this.bouts = [...this.bouts.slice(-1), new ArenaBout(this.room, this.side, m)];
    this.wake();
  }

  private wake(): void { for (const w of this.waiting.splice(0)) w(); }
}

/** 서버의 거절 — 코드가 있으면 화면이 그 말로 옮긴다 */
export class ArenaError extends Error {
  readonly refusal: ArenaRefusal;
  constructor(refusal: ArenaRefusal) { super(refusal.reason); this.refusal = refusal; }
}

/** Colyseus는 오류에 글 하나만 싣는다 — 우리 거절(JSON)이 아니면 방이 사라졌거나 서버에 못 닿은 것이다 */
function toArenaError(e: unknown): never {
  const msg = e instanceof Error ? e.message : '';
  try {
    const r = JSON.parse(msg) as ArenaRefusal;
    if (typeof r.reason === 'string') throw new ArenaError(r);
  } catch (x) { if (x instanceof ArenaError) throw x; }
  // 정지된 계정 등 다른 말은 부르는 쪽이 본다
  if (/locked|not found|already full|seat reservation/i.test(msg)) throw new ArenaError({ reason: '이미 찼거나 사라진 방입니다', code: 'arena.taken' });
  throw new ArenaError({ reason: '서버에 닿지 못했습니다. 잠시 뒤에 다시 해 주십시오', code: 'arena.unreachable' });
}
