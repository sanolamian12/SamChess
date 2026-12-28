/**
 * 영웅결집 스모크 (2026-12-28) — 방 둘을 한꺼번에 돌린다. 진짜 Supabase · 진짜 소켓, 화면은 없다. 3분쯤.
 *
 *   npm run smoke:rally      (다른 서버가 없어도 된다 — 게임 API와 대전 서버를 제 안에서, 빈 포트에 띄운다)
 *
 *   PART=lobby|fight     하나만
 *
 *   가  대기실 — 자리 옮기기 · 장수 바꾸기 · 준비 · 혼자 준비 안 한 사람 30초 뒤 내보내기 · 다시 못 들어오기 · 시작 · 점검 환불
 *   나  싸움   — 군량 · 아이템 · 턴 스틸 경고 → 퇴장 · 나가기 · 끊겼다 돌아오기 · 끝까지 두고 정산
 */
import { randomUUID } from 'node:crypto';

const API_PORT = 8896;
const WS_PORT = 2596;
process.env['SERVER_API_URL'] = `http://localhost:${API_PORT}`;
process.env['SAMCHESS_SERVER'] = `ws://localhost:${WS_PORT}`;
(await import('./devOnly.ts')).refuseProduction('smoke:rally');

const { createServer } = await import('node:http');
const Fastify = (await import('fastify')).default;
const { Server } = await import('@colyseus/core');
const { WebSocketTransport } = await import('@colyseus/ws-transport');
const { applyWire } = await import('@samchess/rules');
const { CAMP_SHELF, MERIT_PER_WIN, RALLY_GRAIN, SORTIE_TUTORIALS, carryCampItem, createProfile, setCampSolo } = await import('@samchess/meta');
const { ArenaRoom } = await import('../packages/server/src/ArenaRoom.ts');
const { RallyRoom } = await import('../packages/server/src/RallyRoom.ts');
const { handleInternal } = await import('../packages/server/src/internalHttp.ts');
const { closeAllRooms } = await import('../packages/server/src/maintenance.ts');
const { ArenaError, ArenaLink } = await import('../packages/client/src/battle/arenaLink.ts');
const { RallyLink } = await import('../packages/client/src/battle/rallyLink.ts');
const { registerRoutes } = await import('../packages/server-api/src/routes.ts');
const { attachRequestContext } = await import('../packages/server-api/src/requestContext.ts');
const { getProfile, saveProfileTrusted } = await import('../packages/server-api/src/profileStore.ts');
const { nextIntent } = await import('./arenaPlay.ts');
const { loadOutages } = await import('../packages/server-api/src/maintenance.ts');
const { pool } = await import('../packages/server-api/src/db.ts');
const { withGarrisons } = await import('../packages/meta/test/fixtures.ts');
import type { PlayerProfile, RallyHand, RallyLobbyView, RallyRoomList } from '@samchess/meta';
import type { BattleState, OfficerId, PieceType, Side } from '@samchess/rules';
type Link = InstanceType<typeof RallyLink>;

const WS = `ws://localhost:${WS_PORT}`;
const { SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SECRET_KEY } = process.env as Record<string, string>;
const uids: string[] = [];
let checks = 0;
const ok = (msg: string): void => { checks++; console.log(`✓ ${msg}`); };
const must: (cond: unknown, msg: string) => asserts cond = (cond, msg) => { if (!cond) throw new Error(msg); };
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
async function until<T>(what: string, f: () => T | Promise<T>, ms = 15_000): Promise<NonNullable<T>> {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(60)) { const v = await f(); if (v) return v as NonNullable<T>; }
  throw new Error(`기다려도 안 온다 — ${what}`);
}

interface Acct { uid: string; token: string; city: string; roster: OfficerId[]; before: PlayerProfile }
const item = CAMP_SHELF[0]!.id;
const PEOPLE = 13;

/** `i`마다 다른 장수를 1인 출전으로 세운다 — `same`이면 앞사람과 같은 장수 */
async function account(i: number): Promise<Acct> {
  const email = `smoke-rally-${randomUUID()}@samchess.test`;
  const password = randomUUID();
  const admin = { apikey: SUPABASE_SECRET_KEY!, Authorization: `Bearer ${SUPABASE_SECRET_KEY}`, 'Content-Type': 'application/json' };
  const made = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, { method: 'POST', headers: admin, body: JSON.stringify({ email, password, email_confirm: true }) });
  const { id: uid } = await made.json() as { id: string };
  must(uid, `계정을 못 만들었다 ${made.status}`);
  uids.push(uid);
  const login = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST', headers: { apikey: SUPABASE_ANON_KEY!, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }),
  });
  const { access_token: token } = await login.json() as { access_token: string };
  const city = `결집${i}${randomUUID().slice(0, 5)}`;
  let p = withGarrisons({ ...createProfile(city, 42), cityLevel: 3, grain: 20, tutorial: { done: [...SORTIE_TUTORIALS] } }, { attack: 5 });
  const roster = Object.keys(p.roster).sort() as OfficerId[];
  must(roster.length >= 6, `장수가 모자란다 ${roster.length}`);
  p = setCampSolo({ ...p, jungwon: { merit: 0, items: { [item]: [1] } } }, roster[i % 6]!);
  p = carryCampItem(p, roster[i % 6]!, item);
  await saveProfileTrusted(uid, p);
  return { uid, token, city, roster, before: (await getProfile(uid))! };
}
const rooms = async (a: Acct): Promise<RallyRoomList> => {
  await sleep(1_100); // 목록은 1초 묵는다
  const r = await fetch(`http://localhost:${API_PORT}/rally/rooms`, { headers: { Authorization: `Bearer ${a.token}` } });
  must(r.status === 200, `방 목록 ${r.status}`);
  return await r.json() as RallyRoomList;
};
const refusedWith = async (p: Promise<{ leave(): void }>): Promise<string | undefined> => p.then((l) => { l.leave(); return '들어갔다'; }, (e: unknown) => (e instanceof ArenaError ? e.refusal.code : String(e)));

interface Seat { a: Acct; link: Link; view: RallyLobbyView | null; opened: boolean; gone: unknown; kicked: boolean; refused: string | undefined; hands: readonly RallyHand[] }
function seat(a: Acct, link: Link): Seat {
  const s: Seat = { a, link, view: null, opened: false, gone: undefined, kicked: false, refused: undefined, hands: [] };
  link.hooks = {
    onLobby: (v) => { s.view = v; }, onOpened: () => { s.opened = true; }, onGone: (w) => { s.gone = w ?? 'dropped'; },
    onRefused: (w) => { s.refused = w.code; }, onKicked: () => { s.kicked = true; }, onHands: (h) => { s.hands = h; },
  };
  link.resync();
  return s;
}
const mine = (s: Seat): RallyLobbyView['seats'][number] => s.view!.seats.find((x) => x.me)!;

/** 방을 만들고 다섯이 들어간다 — 장수가 비었으면 남은 것으로 고른다 */
async function gather(who: Acct[], title: string): Promise<Seat[]> {
  const seats = [seat(who[0]!, await RallyLink.create(title, WS, who[0]!.token))];
  await until('방장의 대기실', () => seats[0]!.view);
  const row = (await rooms(who[0]!)).rooms.find((r) => r.cityName === who[0]!.city);
  must(row && row.title === title && row.south === 1 && row.north === 0 && row.open === 9, `목록의 방 ${JSON.stringify(row)}`);
  for (const a of who.slice(1)) { seats.push(seat(a, await RallyLink.join(row.id, WS, a.token))); await until('대기실', () => seats.at(-1)!.view); }
  await until('모두 보인다', () => seats.every((s) => s.view!.seats.length === who.length));
  return seats;
}

async function lobbyRoom(who: Acct[], late: Acct): Promise<Seat[]> {
  const s = await gather(who, '가 방');
  const [host, b, c] = s as [Seat, Seat, Seat];
  const roomId = (await rooms(host.a)).rooms.find((r) => r.cityName === host.a.city)!.id;
  must(await refusedWith(ArenaLink.create('', WS, b.a.token)) === 'arena.already', '영웅결집에 있는 사람이 비무대 방을 만들었다');
  must(!JSON.stringify(b.view).includes(host.a.uid), '대기실에 남의 계정 번호가 샌다');
  ok('가 — 여섯이 모이고, 비무대와 함께 있을 수 없다');

  // 자리 · 장수
  const from = mine(b);
  b.link.move(from.side, 'Pawn');
  await until('자리를 옮긴다', () => mine(b).piece === 'Pawn');
  b.link.move(mine(host).side, mine(host).piece);
  const taken = mine(host).hero!.officer;
  b.link.pick(taken);
  b.link.move(from.side, from.piece);
  await until('제자리로', () => mine(b).piece === from.piece);
  must(mine(b).hero?.officer !== taken, '이미 있는 장수를 앉혔다');
  ok('빈자리로 옮기고, 찬 자리 · 이미 있는 장수는 안 된다');

  // 한 사람만 준비를 안 한다
  for (const x of s.slice(1)) if (x !== c) x.link.ready();
  const wait = await until('30초를 센다', () => host.view!.wait);
  must(wait.side === mine(c).side && wait.piece === mine(c).piece && !host.view!.canStart, '엉뚱한 사람을 센다');
  must(b.view!.seats.filter((x) => x.ready).length === 4, '준비한 수');
  b.link.move(mine(b).side, 'Pawn');
  host.link.kick(wait.side, wait.piece);
  await sleep(400);
  must(host.view!.seats.length === 6 && mine(b).piece !== 'Pawn', '30초 전에 내보냈거나, 준비한 뒤에 움직였다');
  await sleep(Math.max(0, host.view!.wait!.leftMs - 400));
  await until('30초가 지나면 내보낸다', () => { host.link.kick(wait.side, wait.piece); return c.gone; }, 5_000);
  must((c.gone as { code?: string }).code === 'rally.sentOut', `내보낸 까닭 ${JSON.stringify(c.gone)}`);
  await until('자리가 빈다', () => host.view!.seats.length === 5);
  must(await refusedWith(RallyLink.join(roomId, WS, c.a.token)) === 'rally.banned', '내보낸 사람이 다시 들어왔다');
  ok('혼자 준비를 안 하면 30초 뒤에 내보내고, 그 사람은 다시 못 들어온다');

  // King이 비면 못 시작한다 — 새 사람은 앞자리부터라, 북군 King이 나간 경우를 본다
  const nk = s.find((x) => x !== c && mine(x).side === 'P2' && mine(x).piece === 'King')!;
  nk.link.leave();
  await until('대장이 나간다', () => host.view!.seats.length === 4);
  must(!host.view!.canStart && host.view!.seats.every((x) => x.host || x.ready), 'King 없이 시작할 수 있거나, 남은 사람의 준비가 풀렸다');
  const n = [late, nk.a].map(async (a) => seat(a, await RallyLink.join(roomId, WS, a.token)));
  const fresh: Seat[] = [];
  for (const p of n) { const x = await p; await until('대기실', () => x.view); fresh.push(x); }
  const all = [...s.filter((x) => x !== c && x !== nk), ...fresh];
  await until('다시 여섯', () => host.view!.seats.length === 6);
  if (!host.view!.seats.some((x) => x.side === 'P2' && x.piece === 'King')) fresh[0]!.link.move('P2', 'King');
  for (const x of fresh) if (!mine(x).hero) { x.link.pick(x.a.roster.find((o) => !host.view!.seats.some((y) => y.hero?.officer === o))!); await until('장수', () => mine(x).hero); }
  for (const x of all) if (x !== host) x.link.ready();
  await until('시작할 수 있다', () => host.view!.canStart);
  host.link.start();
  await until('싸움이 시작된다', () => all.every((x) => x.opened));
  ok('대장이 나가도 남은 사람의 준비는 그대로고, 다시 채우면 시작한다');
  return all;
}

async function fightRoom(who: Acct[]): Promise<void> {
  const s = await gather(who, '나 방');
  const host = s[0]!;
  for (const x of s.slice(1)) x.link.ready();
  await until('시작할 수 있다', () => host.view!.canStart);
  host.link.start();
  await until('싸움이 시작된다', () => s.every((x) => x.opened));
  must(!(await rooms(host.a)).rooms.some((r) => r.cityName === host.a.city), '싸우는 방이 목록에 있다');
  const paid = (await Promise.all(who.map((a) => getProfile(a.uid)))).map((p) => p!);
  must(paid.every((p, i) => p.grain < who[i]!.before.grain - RALLY_GRAIN + 1 && !p.jungwon!.items && p.jungwon!.arena?.length === 1), `군량 · 아이템 ${paid.map((p) => p.grain)}`);
  ok('나 — 시작하면 군량 3과 든 아이템이 빠진다');

  const side = (x: Seat): Side => x.link.fight!.humanSide;
  const unit = (x: Seat): string => x.link.fight!.initial.solo!;
  const piece = (x: Seat): PieceType => x.link.fight!.initial.units[x.link.fight!.initial.solo!]!.piece;
  must(new Set(s.map(unit)).size === 6, '한 장수에 임자가 둘이다');
  // 남군의 병사 하나는 손을 놓고, 북군의 병사 하나는 나가고, 또 하나는 끊겼다 돌아온다
  const lazy = s.find((x) => side(x) === 'P1' && piece(x) !== 'King')!;
  const quits = s.find((x) => side(x) === 'P2' && piece(x) !== 'King')!;
  const drops = s.find((x) => side(x) === 'P2' && piece(x) !== 'King' && x !== quits)!;
  const state = new Map<Seat, BattleState>();
  let steals = 0;
  const ended = new Map<Seat, BattleState>();
  const open = (x: Seat): void => {
    const f = x.link.fight!;
    state.set(x, f.initial);
    let at = 0;
    f.open((msg) => {
      const b = applyWire(state.get(x)!, msg);
      state.set(x, b);
      if (b.phase === 'finished') { ended.set(x, b); return; }
      if (b.phase === 'scout' && !at) { at = 1; f.begin(); }
      if (b.phase !== 'control') return;
      const u = b.units[b.activeUnit!]!;
      if ((u.control?.by ?? u.id) === b.solo) { if (x !== lazy) f.send(nextIntent(b)); return; }
      // 상대편 대장만 가져간다 — 마감이 지나는 순간
      if (x.link.fight!.humanSide !== u.side && piece(x) === 'King' && u.id === unit(lazy)) {
        const turn = b.time;
        setTimeout(() => { if (state.get(x)!.time === turn && state.get(x)!.phase === 'control') { steals++; f.send({ t: 'forceSkipTurn' }); } }, (msg.deadlineInMs ?? 0) + 150);
      }
    });
  };
  s.forEach(open);

  // 끊겼다 돌아온다
  await until('싸움이 흐른다', () => state.get(host)!.phase === 'control', 90_000);
  const key = drops.link.reconnectionToken;
  (drops.link as unknown as { room: { connection: { close(): void } } }).room.connection.close();
  await until('끊긴 것을 안다', () => drops.gone);
  drops.link = await RallyLink.rejoin(key, WS);
  must(unit(drops).startsWith('P2-') && drops.link.fight!.humanSide === 'P2', '다른 자리에 붙었다');
  open(drops);
  ok('끊겨도 같은 자리로 돌아온다');

  // 나간다 — 그 자리에서 정산되고 곧바로 다른 방에 들어갈 수 있다
  quits.link.fight!.send({ t: 'surrender' });
  await until('AI가 이어받는다', () => host.hands.find((h) => h.unit === unit(quits))?.ai);
  await until('바로 정산된다', async () => !(await getProfile(quits.a.uid))!.jungwon?.arena);
  const other = await RallyLink.create('', WS, quits.a.token);
  other.leave();
  ok('나가면 AI가 이어받고, 나간 사람은 곧바로 다른 방을 만든다');

  // 손을 놓은 사람 — 경고, 그다음 퇴장
  await until('경고', () => host.hands.find((h) => h.unit === unit(lazy))?.warned || ended.size, 120_000);
  if (!ended.size) {
    must(steals >= 1 && !lazy.kicked, `가져간 횟수 ${steals}`);
    ok('20초를 넘긴 차례를 상대가 가져가면 경고가 선다');
    await until('퇴장', () => lazy.kicked || ended.size, 150_000);
  }
  if (lazy.kicked) {
    must(await lazy.link.waitForSettled(10_000) === 0, '퇴장한 사람이 전공을 받았다');
    ok('두 번 빼앗기면 퇴장하고 전공이 없다');
  } else console.log('  (이번 판은 퇴장 전에 끝났다 — 퇴장은 단위 시험이 고정한다)');

  const stay = s.filter((x) => x !== quits && !x.kicked);
  await until('끝난다', () => stay.every((x) => ended.has(x)), 300_000);
  const won = ended.get(host)!.winner;
  for (const x of stay) {
    const merit = await x.link.waitForSettled(15_000);
    must(merit === (won === side(x) ? MERIT_PER_WIN : 0), `전공 ${merit} — ${unit(x)} (이긴 쪽 ${won})`);
    const p = (await getProfile(x.a.uid))!;
    must((p.jungwon?.merit ?? 0) === merit && !p.jungwon?.arena, '계정에 안 남았다');
    x.link.leave();
  }
  must(((await getProfile(quits.a.uid))!.jungwon?.merit ?? 0) === 0, '나간 사람이 전공을 받았다');
  ok(`끝까지 — ${won ?? '무승부'} · 남아 있던 이긴 편만 전공 ${MERIT_PER_WIN}`);
}

const app = Fastify();
const server = new Server({ transport: new WebSocketTransport({ server: createServer(handleInternal) }) });
let failed = false;
try {
  await loadOutages();
  attachRequestContext(app);
  registerRoutes(app);
  await app.listen({ port: API_PORT });
  server.define('arena', ArenaRoom);
  server.define('rally', RallyRoom);
  await server.listen(WS_PORT);
  const who = await Promise.all(Array.from({ length: PEOPLE }, (_, i) => account(i)));
  const part = process.env['PART'];
  const [left] = await Promise.all([part === 'fight' ? [] : lobbyRoom(who.slice(0, 6), who[12]!), part === 'lobby' ? null : fightRoom(who.slice(6, 12))]);

  const grain = await Promise.all(left.map(async (x) => (await getProfile(x.a.uid))!.grain));
  must(await closeAllRooms() >= (left.length ? 1 : 0), '닫은 방 수');
  await until('접혔다', () => left.every((x) => x.link.closed?.reason === 'maintenance'));
  const back = (await Promise.all(left.map((x) => getProfile(x.a.uid)))).map((p) => p!);
  must(back.every((p, i) => p.grain > grain[i]! + 2 && !p.jungwon?.arena), `환불 ${grain} → ${back.map((p) => p.grain)}`);
  ok('점검으로 접히면 여섯 모두 군량이 돌아온다');

  const { rows } = await pool.query('select source, unexpected from account_ledger where uid = any($1::uuid[]) and unexpected is not null', [uids]);
  must(rows.filter((r: { source: string }) => /rally|arena/.test(r.source)).length === 0, `장부에 징후 ${JSON.stringify(rows)}`);
  ok('변화 장부에 징후가 없다');
  console.log(`\n영웅결집 스모크 통과 — ${checks}개`);
} catch (e) {
  failed = true;
  console.error('✗', e instanceof Error ? e.stack : e);
} finally {
  await server.gracefullyShutdown(false).catch(() => {});
  await app.close().catch(() => {});
  await Promise.all(uids.map((uid) => fetch(`${SUPABASE_URL}/auth/v1/admin/users/${uid}`, {
    method: 'DELETE', headers: { apikey: SUPABASE_SECRET_KEY!, Authorization: `Bearer ${SUPABASE_SECRET_KEY}` },
  }).catch(() => {})));
  console.log(`시험 계정 ${uids.length}개 정리`);
  await pool.end().catch(() => {});
}
process.exit(failed ? 1 : 0);
