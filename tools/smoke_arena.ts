/**
 * 비무대 스모크 (2026-12-28) — 방 만들기 → 목록 → 들어가기 → 차례 · 준비 · 시작 → 1:1 연승전 → 정산. 진짜 Supabase · 진짜 소켓, 화면은 없다.
 *
 *   npm run smoke:arena      (다른 서버가 없어도 된다 — 게임 API와 대전 서버를 제 안에서, 빈 포트에 띄운다)
 */
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';

const API_PORT = 8898;
const WS_PORT = 2598;
process.env['SERVER_API_URL'] = `http://localhost:${API_PORT}`;
process.env['SAMCHESS_SERVER'] = `ws://localhost:${WS_PORT}`;
(await import('./devOnly.ts')).refuseProduction('smoke:arena');

const { createServer } = await import('node:http');
const Fastify = (await import('fastify')).default;
const { Server } = await import('@colyseus/core');
const { WebSocketTransport } = await import('@colyseus/ws-transport');
const { arenaResult, applyWire } = await import('@samchess/rules');
const { CAMP_SHELF, MERIT_PER_WIN, SORTIE_TUTORIALS, attackSquadOf, carryCampItem, createProfile, setCampTeam } = await import('@samchess/meta');
const { ArenaRoom } = await import('../packages/server/src/ArenaRoom.ts');
const { handleInternal } = await import('../packages/server/src/internalHttp.ts');
const { closeAllRooms } = await import('../packages/server/src/maintenance.ts');
const { ArenaLink, ArenaError } = await import('../packages/client/src/battle/arenaLink.ts');
const { registerRoutes } = await import('../packages/server-api/src/routes.ts');
const { attachRequestContext } = await import('../packages/server-api/src/requestContext.ts');
const { getProfile, saveProfileTrusted } = await import('../packages/server-api/src/profileStore.ts');
const { refundArenaOrphans } = await import('../packages/server-api/src/arena.ts');
const { nextIntent } = await import('./arenaPlay.ts');
const { loadOutages } = await import('../packages/server-api/src/maintenance.ts');
const { pool } = await import('../packages/server-api/src/db.ts');
const { withGarrisons } = await import('../packages/meta/test/fixtures.ts');
import type { ArenaLobbyView, ArenaRoomList, PlayerProfile } from '@samchess/meta';
import type { BattleState, OfficerId } from '@samchess/rules';
type Link = InstanceType<typeof ArenaLink>;

const URL_ = `ws://localhost:${WS_PORT}`;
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

interface Acct { uid: string; token: string; city: string; before: PlayerProfile }
const item = CAMP_SHELF[0]!.id;

async function account(tag: string, size: 3 | 5): Promise<Acct> {
  const email = `smoke-arena-${randomUUID()}@samchess.test`;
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
  const city = `비무${tag}${randomUUID().slice(0, 5)}`;
  let p = withGarrisons({ ...createProfile(city, 42), cityLevel: 3, grain: 20, tutorial: { done: [...SORTIE_TUTORIALS] } }, { attack: size });
  const picks = attackSquadOf(p)!.picks;
  p = setCampTeam({ ...p, jungwon: { merit: 0, items: { [item]: [1] } } }, picks);
  p = carryCampItem(p, picks[0]!.officer, item);
  await saveProfileTrusted(uid, p);
  return { uid, token, city, before: (await getProfile(uid))! };
}
const rooms = async (a: Acct): Promise<ArenaRoomList> => {
  await sleep(1_100); // 목록은 1초 묵는다
  const r = await fetch(`http://localhost:${API_PORT}/arena/rooms`, { headers: { Authorization: `Bearer ${a.token}` } });
  must(r.status === 200, `방 목록 ${r.status}`);
  return await r.json() as ArenaRoomList;
};
const refusedWith = async (p: Promise<Link>): Promise<string | undefined> => p.then((l) => { l.leave(); return '들어갔다'; }, (e: unknown) => (e instanceof ArenaError ? e.refusal.code : String(e)));

/** 화면 대신 — 대기실 통을 받아 두고, 싸움에서는 `nextIntent`가 둔다 */
function seat(link: Link): { link: Link; view: () => ArenaLobbyView | null; opened: () => boolean; gone: () => unknown } {
  let view: ArenaLobbyView | null = null;
  let opened = false;
  let gone: unknown = undefined;
  link.hooks = { onLobby: (v) => { view = v; }, onOpened: () => { opened = true; }, onGone: (w) => { gone = w ?? 'dropped'; } };
  link.resync();
  return { link, view: () => view, opened: () => opened, gone: () => gone };
}

/** 싸움들을 끝까지 둔다 — 지나온 판과 마지막 판. `stopAt`째 싸움이 서면 거기서 돌아온다 */
async function play(link: Link, stopAt = Infinity): Promise<{ last: BattleState; bouts: number[] }> {
  const bouts: number[] = [];
  for (let bout = link.current; bout;) {
    bouts.push(bout.n);
    const b = bout;
    if (b.n >= stopAt) return { last: b.initial, bouts };
    let state = b.initial;
    const done = await new Promise<BattleState>((resolve) => {
      b.open((msg) => {
        state = applyWire(state, msg);
        if (state.phase === 'finished') { resolve(state); return; }
        if (state.phase !== 'control' || state.units[state.activeUnit!]?.side !== b.humanSide) return;
        b.send(nextIntent(state));
      });
    });
    if (arenaResult(done)) return { last: done, bouts };
    bout = await link.next(b.n);
  }
  throw new Error('싸움이 이어지지 않았다');
}

const app = Fastify();
const http = createServer(handleInternal);
const server = new Server({ transport: new WebSocketTransport({ server: http }) });
let failed = false;
try {
  await loadOutages();
  attachRequestContext(app);
  registerRoutes(app);
  await app.listen({ port: API_PORT });
  server.define('arena', ArenaRoom);
  await server.listen(WS_PORT);
  must((app.server.address() as AddressInfo).port === API_PORT, '게임 API 포트');

  const [a, b, c] = await Promise.all([account('갑', 3), account('을', 5), account('병', 3)]);

  // ── 방 만들기 · 목록 · 들어가기 ──
  const host = seat(await ArenaLink.create('  선봉은   누구냐 ', URL_, a.token));
  await until('방장의 대기실', host.view);
  const list = await rooms(b);
  const row = list.rooms.find((r) => r.cityName === a.city);
  must(row && row.title === '선봉은 누구냐' && row.size === 3 && row.power > 0, `목록의 방 ${JSON.stringify(list)}`);
  must(list.cap === 50 || list.cap > 0, '최대 방 수');
  ok(`방 목록 — 「${row.title}」 ${row.size}명 · ${list.count} / ${list.cap}`);
  must(await refusedWith(ArenaLink.create('', URL_, a.token)) === 'arena.already', '한 사람이 방 둘을 만들었다');
  ok('방에 있는 사람은 다른 방을 못 만든다');

  const guest = seat(await ArenaLink.join(row.id, URL_, b.token));
  await until('참가자의 대기실', () => guest.view()?.foe);
  await until('방장에게 상대', () => host.view()?.foe);
  must(host.view()!.host && !guest.view()!.host, '방장이 뒤바뀌었다');
  must(!/piece|King/.test(JSON.stringify(host.view()!.foe)), '상대의 기물이 샌다');
  must(!(await rooms(c)).rooms.some((r) => r.id === row.id), '찬 방이 목록에 있다');
  must(await refusedWith(ArenaLink.join(row.id, URL_, c.token)) === 'arena.taken', '셋째가 들어갔다');
  ok('들어가면 서로 보이고, 찬 방은 목록에서 빠진다');

  // ── 차례 · 준비 ──
  const mine = guest.view()!.mine.members;
  must(mine.at(-1)!.piece === 'King', 'King이 맨 뒤가 아니다');
  const flipped: OfficerId[] = [mine[1]!, mine[0]!, ...mine.slice(2)].map((m) => m.officer);
  guest.link.order(flipped);
  await until('차례가 바뀐다', () => guest.view()!.mine.members[0]!.officer === flipped[0]);
  host.link.start();
  guest.link.ready();
  await until('준비', () => host.view()!.ready);
  guest.link.order(mine.map((m) => m.officer));
  await sleep(300);
  must(guest.view()!.mine.members[0]!.officer === flipped[0], '준비한 뒤에 차례가 바뀌었다');
  must(!host.opened(), '준비 전에 시작됐다');
  ok('차례를 바꾸고, 준비하면 굳는다 · 준비 전의 시작은 안 먹는다');

  // ── 싸움 ──
  host.link.start();
  await until('싸움이 시작된다', () => host.opened() && guest.opened());
  const [pa, pb] = await Promise.all([getProfile(a.uid), getProfile(b.uid)]);
  must(pa!.grain < a.before.grain - 2 && pb!.grain < b.before.grain - 4, `군량 ${pa!.grain} · ${pb!.grain}`);
  must(!pa!.jungwon!.items && pa!.jungwon!.arena?.length === 1, '아이템 · 열린 판');
  must(host.link.side === 'P1' && guest.link.side === 'P2', '진영');
  must(Object.values(guest.link.current!.initial.units).find((u) => u.side === 'P2')!.officer === flipped[0], '정한 차례로 안 나왔다');
  must(await refusedWith(ArenaLink.create('', URL_, a.token)) === 'arena.already', '싸우는 사람이 방을 만들었다');
  ok('시작하면 군량 · 아이템이 빠지고, 정한 차례로 나온다');

  const [ra, rb] = await Promise.all([play(host.link), play(guest.link)]);
  const won = arenaResult(ra.last)!.winner;
  must(ra.bouts.length >= 3 && ra.bouts.join() === rb.bouts.join(), `싸움 수 ${ra.bouts} / ${rb.bouts}`);
  const [ma, mb] = await Promise.all([host.link.waitForSettled(15_000), guest.link.waitForSettled(15_000)]);
  must(ma === (won === 'P1' ? MERIT_PER_WIN : 0) && mb === (won === 'P2' ? MERIT_PER_WIN : 0), `전공 ${ma} · ${mb} (이긴 쪽 ${won})`);
  const [qa, qb] = await Promise.all([getProfile(a.uid), getProfile(b.uid)]);
  must((qa!.jungwon?.merit ?? 0) === ma && (qb!.jungwon?.merit ?? 0) === mb && !qa!.jungwon?.arena && !qb!.jungwon?.arena, '계정에 안 남았다');
  ok(`연승전 ${ra.bouts.length}번 — ${won ?? '무승부'} · 전공 ${ma} / ${mb}`);
  host.link.leave(); guest.link.leave();
  await until('방이 사라진다', async () => (await rooms(a)).count === 0);
  ok('끝나면 방이 사라진다');

  // ── 끊겼다 다시 붙기 · 점검 ──
  const h2 = seat(await ArenaLink.create('', URL_, a.token));
  await until('방', h2.view);
  const g2 = seat(await ArenaLink.join((await rooms(c)).rooms[0]!.id, URL_, c.token));
  await until('상대', () => h2.view()?.foe);
  g2.link.ready();
  await until('준비', () => h2.view()!.ready);
  h2.link.start();
  await until('시작', () => h2.opened() && g2.opened());
  const key = g2.link.reconnectionToken;
  (g2.link as unknown as { room: { connection: { close(): void } } }).room.connection.close();
  await until('끊긴 것을 안다', g2.gone);
  const back = await ArenaLink.rejoin(key, 'P2', g2.link.foe!, URL_);
  must(back.current!.n === 1, '다시 붙은 싸움');
  ok('끊겨도 열쇠로 같은 싸움에 다시 붙는다');
  const grain = (await getProfile(c.uid))!.grain;
  must(await closeAllRooms() === 1, '닫은 방 수');
  await until('접혔다', () => back.closed);
  const pc = (await getProfile(c.uid))!;
  must(back.closed!.reason === 'maintenance' && pc.grain > grain + 2 && !pc.jungwon!.arena && pc.jungwon!.items![item]!.length === 1, `환불 ${grain} → ${pc.grain}`);
  ok('점검으로 접히면 군량과 아이템이 돌아온다');

  // ── 방장이 나간다 · 신호 없이 죽은 방 ──
  const h3 = seat(await ArenaLink.create('', URL_, a.token));
  await until('방', h3.view);
  const g3 = seat(await ArenaLink.join((await rooms(c)).rooms[0]!.id, URL_, c.token));
  await until('상대', () => h3.view()?.foe);
  h3.link.leave();
  await until('방장이 넘어온다', () => g3.view()!.host && !g3.view()!.foe);
  g3.link.leave();
  ok('방장이 나가면 참가자가 방장이 된다');
  const lost = (await getProfile(a.uid))!;
  await saveProfileTrusted(a.uid, { ...lost, grain: 2, jungwon: { ...lost.jungwon!, arena: [{ match: 'x', at: Date.now() - 1000, grain: 3 }] } });
  must(await refundArenaOrphans(Date.now()) >= 1, '사라진 방을 못 찾았다');
  const found = (await getProfile(a.uid))!;
  must(found.grain >= 5 && !found.jungwon?.arena, `돌려받지 못했다 ${found.grain}`);
  ok('대전 서버가 갑자기 죽은 판도 다시 뜰 때 돌려받는다');

  const { rows } = await pool.query<{ source: string; unexpected: unknown }>('select source, unexpected from account_ledger where uid = any($1::uuid[]) and unexpected is not null', [uids]);
  must(rows.filter((r) => r.source.includes('arena')).length === 0, `장부에 징후 ${JSON.stringify(rows)}`);
  ok('변화 장부에 징후가 없다');
  console.log(`\n비무대 스모크 통과 — ${checks}개`);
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
