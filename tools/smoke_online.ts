/**
 * 온라인 대전 스모크 — **진짜 서버 · 진짜 방 · 진짜 재생기**로 한 판을 지난다.
 *
 *   npm run smoke:online          (게임 API 8787이 떠 있어야 한다 — 대전 서버는 이 스모크가 제 안에서 띄운다)
 *
 * ```
 * [게임 API] 선전포고 → 수락
 *      │  (방이 열 때 /internal/war/:id/open — 두 명단 · 배치를 계정에서 낸다)
 * [Server + BattleRoom]  ◀── ws ──▶  OnlineTransport × 2  ──▶  Playback × 2
 * ```
 *
 * ────────────────────────────────────────────────────────────────
 * 왜 브라우저를 안 띄우나 ★
 * ────────────────────────────────────────────────────────────────
 *
 * 여기서 확인할 것은 **화면이 아니라 이음매**다 — 방에 붙는 것 · 진영이 갈리는 것 ·
 * 통이 오가는 것 · 로그가 되만들어지는 것 · 이탈이 판정되는 것. Phaser는 그 어느
 * 것도 안 하고, 브라우저를 띄우면 **왜 깨졌는지가 흐려진다.** 화면으로 보는 것은 `npm run look:online`.
 *
 * `room-logic.test.ts`가 규칙을 가짜 시계로 잡고, 여기서는 **정말 소켓을 지나는지**를
 * 본다 — 겹치지 않는다. 회귀가 잡을 수 없는 것들: Colyseus 버전 짝 · 메시지 이름 ·
 * `enlist`가 둘 다 도착해야 방이 열리는 것 · `onLeave`가 유예를 재는 것.
 *
 * ────────────────────────────────────────────────────────────────
 * 2026-12-11 — 대기열 대신 **선전포고** (부대 통합 4단계 ④가 대기열을 걷었다)
 * ────────────────────────────────────────────────────────────────
 *
 * 대전 방은 이제 **수락된 선전포고의 방뿐**이다(`BattleRoom`의 `war` 옵션). 방을 만들며 게임 API가 두 사람의 공격대를
 * 계정에서 내므로 — 클라이언트가 보낸 편성은 안 쓴다 — **게임 API가 떠 있어야 한다.** 계정은 자리마다 진짜 Supabase
 * 계정이고(`onAuth`가 토큰을 검증한다), 공격대 · 수비대를 심는다(`withGarrisons`, 공격대 5명 — 일기토를 거는 Knight가 있다).
 * 옛 대기열 검사(짝짓기 · 확인 · 좌석 예약 · 거절)는 그 방과 함께 없어졌다.
 */

import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import type { Room } from 'colyseus.js';
import { Server } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { DEPLOY_MS, SCOUT_MS, challengeTargets, legalMovesFor } from '@samchess/rules';
import type { BattleState, Side } from '@samchess/rules';
import { SORTIE_TUTORIALS, createProfile } from '@samchess/meta';
import type { WarView } from '@samchess/meta';
import { BattleRoom } from '@samchess/server';
import { connectWarBattle, reconnectBattle } from '../packages/client/src/battle/online.ts';
import { Playback } from '../packages/client/src/battle/playback.ts';
import { getProfile, saveProfileTrusted } from '../packages/server-api/src/profileStore.ts';
import { pool } from '../packages/server-api/src/db.ts';
import { withGarrisons } from '../packages/meta/test/fixtures.ts';

const PORT = 2599;
const URL = `ws://localhost:${PORT}`;
const API = process.env['SAMCHESS_API'] ?? 'http://localhost:8787';

const createdUids: string[] = [];
let server: Server | null = null;

/** 실패하면 계정 · 서버를 치우고 끝낸다 — 시험 계정이 쌓이지 않게 */
async function fail(msg: string): Promise<never> {
  console.error(`✗ ${msg}`);
  await teardown();
  process.exit(1);
}
const ok = (msg: string): void => console.log(`✓ ${msg}`);
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

const SUPABASE_URL = process.env['SUPABASE_URL'];
const SUPABASE_ANON_KEY = process.env['SUPABASE_ANON_KEY'];
const SUPABASE_SECRET_KEY = process.env['SUPABASE_SECRET_KEY'];
if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SECRET_KEY) {
  console.error('✗ SUPABASE_URL/SUPABASE_ANON_KEY/SUPABASE_SECRET_KEY가 없다 — .env를 확인할 것');
  process.exit(1);
}

interface Acct { uid: string; token: string; city: string }

async function call(a: Acct, method: string, path: string, body?: unknown): Promise<{ status: number; body: Record<string, unknown> | null }> {
  const r = await fetch(`${API}${path}`, {
    method, headers: { Authorization: `Bearer ${a.token}`, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  return { status: r.status, body: await r.json().catch(() => null) as Record<string, unknown> | null };
}

/**
 * 자리 하나 — 진짜 Supabase 계정(Admin API, `email_confirm`) · 비밀번호 로그인 토큰 · 도시(`PUT /profile`) ·
 * 출정 튜토리얼 전부 · 공격대 5명과 수비대(선전포고는 공격대로 건다 · 받는다)
 */
async function newAccount(tag: string): Promise<Acct> {
  const email = `smoke-online-${tag}-${randomUUID()}@samchess.test`;
  const password = randomUUID();
  const createRes = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
    method: 'POST',
    headers: { apikey: SUPABASE_SECRET_KEY!, Authorization: `Bearer ${SUPABASE_SECRET_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, email_confirm: true }),
  });
  if (!createRes.ok) return fail(`「${tag}」 테스트 계정 생성 실패 — ${createRes.status} ${await createRes.text()}`);
  const { id: uid } = await createRes.json() as { id: string };
  createdUids.push(uid);
  const loginRes = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST', headers: { apikey: SUPABASE_ANON_KEY!, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }),
  });
  if (!loginRes.ok) return fail(`「${tag}」 로그인 실패 — ${loginRes.status} ${await loginRes.text()}`);
  const { access_token: token } = await loginRes.json() as { access_token: string };
  const city = `스모크${tag}${randomUUID().slice(0, 5)}`;
  const acct = { uid, token, city };
  const put = await call(acct, 'PUT', '/profile', createProfile(city, 42));
  if (put.status !== 200) return fail(`「${tag}」 도시 만들기 PUT /profile → ${put.status}`);
  const p = (await getProfile(uid))!;
  await saveProfileTrusted(uid, withGarrisons({ ...p, grain: 30, tutorial: { done: [...SORTIE_TUTORIALS] } }, { attack: 5 }));
  return acct;
}

/** 건 쪽 → 받는 쪽 선전포고, 받는 쪽이 수락 — 둘 다 접속 핑을 먼저 보낸다(접속 중인 도시에만 건다) */
async function declare(atk: Acct, def: Acct): Promise<string> {
  for (const x of [atk, def]) await call(x, 'POST', '/presence', { busy: false });
  const d = await call(atk, 'POST', '/war/declare', { defenderId: def.uid });
  if (d.status !== 200) return fail(`선전포고 → ${d.status} ${JSON.stringify(d.body)}`);
  const war = d.body!['war'] as WarView;
  // 받는 쪽은 핑이 싣고 와야 받은 것이다(`sent` → `delivered`) — 받기 전의 선전포고에는 답할 수 없다
  const got = (await call(def, 'POST', '/presence', { busy: false })).body?.['war'] as WarView | null;
  if (got?.id !== war.id || got.status !== 'delivered') return fail(`받는 쪽 핑에 선전포고가 안 실렸다 — ${JSON.stringify(got)}`);
  const acc = await call(def, 'POST', `/war/${war.id}/reply`, { accept: true });
  if (acc.status !== 200) return fail(`수락 → ${acc.status} ${JSON.stringify(acc.body)}`);
  return war.id;
}

/** 선전포고 방에 둘이 붙는다 — 방이 계정에서 명단을 내므로 여기서 보내는 편성은 모양뿐이다 */
const enlistShape = { playerId: '', entries: [], squadName: null, power: 0, deploy: null };
const joinWar = (warId: string, a: Acct, b: Acct) => Promise.all([
  connectWarBattle(warId, enlistShape, URL, a.token),
  connectWarBattle(warId, enlistShape, URL, b.token),
]);

async function teardown(): Promise<void> {
  if (server) { await server.gracefullyShutdown(false).catch(() => {}); server = null; }
  await Promise.all(createdUids.map((uid) => fetch(`${SUPABASE_URL}/auth/v1/admin/users/${uid}`, {
    method: 'DELETE', headers: { apikey: SUPABASE_SECRET_KEY!, Authorization: `Bearer ${SUPABASE_SECRET_KEY}` },
  }).catch(() => {})));
  if (createdUids.length) console.log(`✓ 테스트 계정 ${createdUids.length}개 정리`);
  createdUids.length = 0;
  await pool.end().catch(() => {});
}

// ── 게임 API가 떠 있는가 — 없으면 방이 안 열린다(`openWar`) ─────────
if (!await fetch(`${API}/war/targets`).then(() => true, () => false)) {
  console.error(`✗ 게임 API(${API})에 닿지 않는다 — npm run server-api 를 먼저 띄울 것(선전포고 방은 방을 열며 게임 API를 부른다)`);
  process.exit(1);
}

server = new Server({ transport: new WebSocketTransport() });
server.define('battle', BattleRoom).filterBy(['war']);
await server.listen(PORT);
ok(`대전 서버 — ${URL}`);

// ── 두 사람이 선전포고로 방에 붙는다 ─────────────────────────────
const [alice, bob] = await Promise.all([newAccount('A'), newAccount('B')]);
const warId = await declare(alice, bob);
ok(`선전포고 — ${alice.city} → ${bob.city} · 수락`);

/**
 * 두 사람이 **같은 선전포고 id로** 붙어야 방이 열린다 — 한쪽만으로는 `opened`가 안 온다.
 * 그 자체가 검사다: 먼저 온 사람이 기다리지 않으면 판이 절반만 만들어진다.
 */
const [one, two] = await joinWar(warId, alice, bob);
ok('방이 열렸다 — 둘의 `enlist`가 다 와야 열린다');

if (one.transport.humanSide !== 'P1' || two.transport.humanSide !== 'P2') {
  await fail(`건 쪽이 남군 · 받은 쪽이 북군이어야 한다: ${one.transport.humanSide} / ${two.transport.humanSide}`);
}
// 남에게 보이는 부대 이름은 도시 이름이다(2026-11-30)
if (one.opponent.squadName !== bob.city || two.opponent.squadName !== alice.city) {
  await fail(`상대를 값으로 못 받았다: ${one.opponent.squadName} / ${two.opponent.squadName}`);
}
if (one.opponent.kind !== 'online') await fail('상대가 온라인으로 안 찍혔다');
if (one.opponent.entries.length !== 5) await fail(`상대 명단이 공격대 5명이 아니다: ${one.opponent.entries.length}`);
ok(`진영이 갈렸다 (건 쪽 ${one.transport.humanSide} / 받은 쪽 ${two.transport.humanSide}) · 상대가 값으로 왔다(도시 이름 · 5명)`);

// ── 재생기 둘을 붙인다 — 화면이 하던 일 그대로 ─────────────────
interface Seat { name: string; play: Playback; side: Side; changes: number }

const seat = (name: string, t: typeof one.transport): Seat => {
  const s = { name, side: t.humanSide, changes: 0 } as Seat;
  s.play = new Playback(t, {
    onChange: () => { s.changes += 1; },
    onTick: () => {},
  });
  s.play.start();
  return s;
};
const seats: Seat[] = [seat('A', one.transport), seat('B', two.transport)];
/** A의 판정 주체 — 재접속하면 새것으로 바뀐다 */
let oneT = one.transport;

/** 실제 프레임처럼 재생기를 민다. 통은 그 사이에 소켓으로 들어온다 */
async function pump(ms: number, stepMs = 40): Promise<void> {
  for (let t = 0; t < ms; t += stepMs) {
    for (const s of seats) s.play.update(stepMs);
    await sleep(5);
  }
}

await pump(400);
if (seats.some((s) => s.changes === 0)) await fail('첫 통이 안 왔다');
if (seats.some((s) => s.play.phase !== 'deploying')) {
  await fail(`배치 단계가 아니다: ${seats.map((s) => s.play.phase).join(' / ')}`);
}
ok('첫 통이 왔다 — 양쪽 다 배치 단계');

// ── `waiting` — 준비를 마친 쪽만의 걸음 ─────────────────────────
seats[0]!.play.submitReady();
await pump(400);
// 기다림은 배치 단계 안의 걸음이다 — 재생기는 `deploying`, 대기는 `state.ready`가 가른다(2026-10-07,
// 예전엔 `aiThinking`이라 배치 판이 비고 화면이 「상대 차례」를 그렸다)
if (seats[0]!.play.phase !== 'deploying' || !seats[0]!.play.state.ready[seats[0]!.side]) {
  await fail(`준비를 마친 쪽이 배치 단계 안에서 기다리지 않는다: ${seats[0]!.play.phase}`);
}
if (seats[1]!.play.phase !== 'deploying') await fail(`아직 배치 중인 쪽이 끌려갔다: ${seats[1]!.play.phase}`);
if (seats[0]!.play.state.phase !== 'waiting') await fail(`전선의 phase가 관점을 안 실었다: ${seats[0]!.play.state.phase}`);
if (seats[1]!.play.state.phase !== 'deploy') await fail('아직 배치 중인 쪽에 waiting이 갔다');
ok('`waiting` — 전선의 phase는 받는 사람의 걸음이다');

// 마감도 갈린다 — 준비를 마친 쪽은 상대 대기, 아닌 쪽은 배치 잔여
const leftReady = seats[0]!.play.remainingSec ?? 0;
const leftDeploy = seats[1]!.play.remainingSec ?? 0;
if (leftReady <= DEPLOY_MS / 1000) await fail(`준비를 마친 쪽의 마감이 배치 잔여다: ${leftReady}초`);
if (leftDeploy > DEPLOY_MS / 1000) await fail(`배치 중인 쪽의 마감이 이상하다: ${leftDeploy}초`);
ok(`마감이 진영마다 다르다 — 대기 ${leftReady}초 / 배치 ${leftDeploy}초`);

seats[1]!.play.submitReady();
await pump(600);
if (seats.some((s) => s.play.phase !== 'scouting')) {
  await fail(`정찰로 안 넘어갔다: ${seats.map((s) => s.play.phase).join(' / ')}`);
}
ok('둘 다 준비를 마쳐 정찰로 넘어갔다');

// ── 정찰 마감은 **서버가 잰다** — 클라가 건너뛰라고 해도 서버 시계다 ──
const scoutStart = Date.now();
while (seats.some((s) => s.play.phase === 'scouting') && Date.now() - scoutStart < SCOUT_MS + 5_000) {
  await pump(500);
}
if (seats.some((s) => s.play.phase === 'scouting')) await fail('정찰이 안 끝났다');
const scoutTook = Date.now() - scoutStart;
if (scoutTook < SCOUT_MS - 2_000) await fail(`정찰이 너무 빨리 끝났다: ${scoutTook}ms — 서버가 안 쟀다`);
ok(`정찰 ${Math.round(scoutTook / 1000)}초를 서버가 쟀다`);

// ── 끊겼다가 열쇠로 다시 붙는다 (2026-10-15) — 서버는 이미 60초를 기다려 주고 있었고 클라에 길이 없었다 ──
{
  const token = oneT.reconnectionToken;
  if (!token) await fail('재접속 열쇠가 없다');
  let dropped = false;
  oneT.onDrop(() => { dropped = true; });
  // 소켓만 끊는다 — 「나간다」(`leave`)가 아니라 망이 끊긴 것이다. 서버는 동의 없는 이탈로 보고 기다린다
  (oneT as unknown as { room: Room }).room.connection.close();
  await pump(600);
  if (!dropped) await fail('끊겼는데 `onDrop`이 안 불렸다 — 화면이 다시 붙을 때를 모른다');
  const before = seats[1]!.play.state.time;
  const back = await reconnectBattle(token!, seats[0]!.side, URL);
  if (back.humanSide !== seats[0]!.side) await fail('다시 붙었는데 진영이 바뀌었다');
  if (back.initial.time < before) await fail(`다시 붙은 판이 끊기기 전보다 앞이다: ${back.initial.time} < ${before}`);
  seats[0] = seat('A', back);
  oneT = back;
  await pump(600);
  if (seats[0]!.changes === 0) await fail('다시 붙었는데 첫 통이 화면에 안 왔다');
  ok(`끊김 → onDrop → 열쇠로 다시 붙었다 — 같은 진영 ${back.humanSide} · 판 시각 ${back.initial.time}`);
}

// ── 일기토 한 번 → 항복으로 판을 끝낸다 ───────────────────────────
const turnOwner = (state: BattleState): Side | null => {
  const unit = state.activeUnit ? state.units[state.activeUnit] : undefined;
  if (!unit) return null;
  return unit.control ? state.units[unit.control.by]?.side ?? unit.side : unit.side;
};

/*
 * **일기토 한 번을 진짜 소켓으로 지난다** (GDD §3.11, 설계서 §8 단계 4). 일기토는 Knight만, 4방향으로 붙은 적에게 건다 —
 * 판이 15 × 25라 둘의 Knight가 멀어, **Knight만** 상대 Knight 쪽으로 걷고 나머지 차례는 [대기]다.
 * 붙으면 건다 → 받는 쪽이 [수락] → 건 쪽만 패를 낸다(받는 쪽 패는 방이 채운다 — 첫 합은 준비 장면 17초 + 첫 카운트 뒤) →
 * 첫 합이 열리면 받는 쪽이 [도망]. 그 사이 **받는 쪽 전선에 건 쪽 패가 안 실렸는지** 본다.
 * 그 뒤 제 차례인 쪽이 [항복] — 판을 시간 끝까지 돌리면 몇 분이 걸린다(옛 3v3 판은 [대기]만으로 끝났다).
 */
const duel = { challenger: null as Side | null, picked: false, peeked: false, fled: false, rounds: 0, surrendered: null as Side | null };
const foeKnight = (state: BattleState, side: Side) =>
  Object.values(state.units).find((u) => u.alive && u.side !== side && u.piece === 'Knight');
const dist = (p: { x: number; y: number }, q: { x: number; y: number }): number => Math.abs(p.x - q.x) + Math.abs(p.y - q.y);

let turns = 0;
const started = Date.now();
while (seats.some((s) => s.play.phase !== 'finished') && Date.now() - started < 300_000) {
  for (const s of seats) {
    const st = s.play.state;
    if (s.play.phase === 'answering') { s.play.submit({ t: 'answerChallenge', accept: true }); continue; }
    if (s.play.phase === 'dueling' && st.duel) {
      if (s.side === duel.challenger && !duel.picked && s.play.submit({ t: 'duelPick', pick: 'rock' })) duel.picked = true;
      if (s.side !== duel.challenger) {
        if (duel.picked && st.duel.history.length === 0 && st.duel.picks[duel.challenger!] !== undefined) {
          await fail('받는 쪽 전선에 건 쪽의 패가 공개 전에 실렸다 — 손댄 클라이언트가 보고 낸다');
        }
        if (duel.picked && st.duel.history.length === 0) duel.peeked = true;
        if (st.duel.history.length > 0 && !duel.fled && s.play.submit({ t: 'duelFlee' })) {
          duel.fled = true;
          duel.rounds = st.duel.history.length;
        }
      }
      continue;
    }
    if (s.play.phase !== 'awaitingInput') continue;
    if (turnOwner(st) !== s.side) continue;
    // 대결이 끝났다 — 제 차례인 쪽이 항복해 판을 닫는다
    if (duel.fled && !st.duel) {
      if (duel.surrendered === null && s.play.submit({ t: 'surrender' })) duel.surrendered = s.side;
      continue;
    }
    const unit = st.units[st.activeUnit!]!;
    if (duel.challenger === null && !unit.control && unit.piece === 'Knight') {
      const target = challengeTargets(st, s.side, 'duel')[0];
      if (target && s.play.submit({ t: 'challenge', kind: 'duel', target })) { duel.challenger = s.side; continue; }
      // 아직 안 붙었다 — 상대 Knight 쪽으로 한 걸음 (이동한 차례는 대기로 닫는다)
      const foe = foeKnight(st, s.side);
      if (foe && !st.activeTurn?.moved) {
        const here = dist(unit.pos, foe.pos);
        const best = legalMovesFor(st, unit.id).map((to) => ({ to, d: dist(to, foe.pos) })).sort((x, y) => x.d - y.d)[0];
        if (best && best.d < here) { s.play.submit({ t: 'move', to: best.to }); continue; }
      }
    }
    if (s.play.submit({ t: 'endTurn' })) turns += 1;
  }
  await pump(120);
  if (turns > 2400) break;
}
if (duel.challenger === null) await fail(`일기토를 걸 자리가 안 났다(${turns}턴) — 검사가 안 돌았다`);
if (!duel.peeked) await fail('받는 쪽이 공개 전 대결 상태를 한 번도 못 봤다 — 패 가리기를 검사하지 못했다');
if (!duel.fled) await fail('대결의 첫 합이 안 열렸다 — 방이 카운트 마감을 안 넘긴다');
for (const s of seats) {
  const round = s.play.state.log.find((e) => e.e === 'duelRound');
  const foe: Side = duel.challenger === 'P1' ? 'P2' : 'P1';
  if (round?.e !== 'duelRound') await fail(`${s.name}의 로그에 합이 없다`);
  else if (round.picks[duel.challenger!] !== 'rock') await fail(`${s.name}: 건 쪽이 낸 패가 덮였다 (${String(round.picks[duel.challenger!])})`);
  else if (!['rock', 'paper', 'scissors'].includes(String(round.picks[foe]))) await fail(`${s.name}: 안 낸 쪽 패를 방이 안 채웠다`);
  if (!s.play.state.log.some((e) => e.e === 'duelFled')) await fail(`${s.name}의 로그에 도망이 없다`);
}
ok(`일기토 — ${duel.challenger} 쪽이 걸고 수락 → ${duel.rounds}합(받는 쪽 패는 방이 채움) → 도망 · 공개 전 패는 전선에 없었다`);
if (seats.some((s) => s.play.phase !== 'finished')) {
  await fail(`판이 안 끝났다 (${turns}턴): ${seats.map((s) => s.play.phase).join(' / ')}`);
}
const loser = duel.surrendered;
if (!loser || seats[0]!.play.state.winner !== (loser === 'P1' ? 'P2' : 'P1')) {
  await fail(`항복한 쪽(${loser})의 상대가 이기지 않았다: ${seats[0]!.play.state.winner}`);
}
ok(`판이 끝났다 — ${turns}턴 뒤 ${loser} 항복`);

// ── 양쪽이 **정확히 같은 것**을 봤는가 ──────────────────────────
const [x, y] = seats as [Seat, Seat];
if (x.play.state.winner !== y.play.state.winner) await fail('승자가 서로 다르다');
if (x.play.state.time !== y.play.state.time) await fail('절대시각이 서로 다르다');
if (x.play.state.rngCursor !== y.play.state.rngCursor) await fail('난수 소비가 서로 다르다');
// A는 중간에 다시 붙었다 — 재접속은 「로그를 뺀 스냅샷 한 통」이라 A의 로그는 그때부터다.
// 그래서 A의 로그는 B의 로그 **꼬리**와 같아야 한다
if (x.play.state.log.length === 0 || x.play.state.log.length >= y.play.state.log.length) {
  await fail(`다시 붙은 쪽 로그 길이가 이상하다: ${x.play.state.log.length} vs ${y.play.state.log.length}`);
}
assert.deepEqual(x.play.state.log, y.play.state.log.slice(-x.play.state.log.length), '다시 붙은 뒤의 로그가 상대의 꼬리와 다르다');
ok(`양쪽이 같은 판을 봤다 — 승자 ${x.play.state.winner} · rngCursor ${x.play.state.rngCursor}`);
for (const s of seats) if (s.play.state.log.length === 0) await fail(`${s.name}의 로그가 비었다`);
ok('로그가 이벤트로 되만들어졌다 (전선에는 안 실렸다)');

oneT.close();
two.transport.close();

// ═══════════════════════════════════════════════════════════════
// 이탈 — **한쪽이 정말로 사라진다**
// ═══════════════════════════════════════════════════════════════

/*
 * 유예(60초)를 다 기다릴 수는 없으므로 **여기서 보는 것은 「끊긴 것이 서버에
 * 닿는가」**까지다. 「닿은 뒤에 무엇이 되는가」는 `room-logic.test.ts`가 가짜
 * 시계로 네 줄 전부 잡는다 — **겹치지 않게 가른 자리**다. 같은 둘은 5분 쿨다운이라 새 둘로 건다.
 */
const [carol, dave] = await Promise.all([newAccount('C'), newAccount('D')]);
const warId2 = await declare(carol, dave);
const [c, d] = await joinWar(warId2, carol, dave);
const left: BattleState[] = [];
const survivor = new Playback(d.transport, { onChange: (s) => { left.push(s); }, onTick: () => {} });
survivor.start();
await sleep(200);
c.transport.close();                     // 한 사람이 사라진다
await sleep(600);
survivor.update(16);
if (survivor.close) await fail('유예도 안 지났는데 방이 접혔다 — 잠깐 끊긴 것은 이탈이 아니다');
ok('한쪽이 끊겨도 유예 안에는 방이 그대로다 (판정은 회귀가 본다)');
d.transport.close();

await teardown();
console.log('\n온라인 스모크 통과 — 선전포고 방 · 진영 · waiting · 마감 · 재접속 · 일기토 · 항복 · 로그 동일성 · 이탈 유예');
process.exit(0);
