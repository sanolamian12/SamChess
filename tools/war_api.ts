/**
 * 야전 = 선전포고 — API 확인 (2026-12-01 부대 통합 4단계 ③, `meta/war.ts` · `server-api/src/war.ts`). 화면은 5단계라 게임 API만.
 *
 * 시험 계정 둘(A · B)에 공격대 · 수비대를 심고 둘 다 접속 핑을 보낸 채:
 *  1. A의 `GET /war/targets` — B가 보인다(인원 · 전투력 · 야전 전적 · King)
 *  2. A가 `POST /war/declare {defenderId}` → B의 핑이 그것을 싣고 온다(delivered) → 남은 시간은 건 순간부터 2분
 *  3. B가 `POST /war/:id/reply {accept: true}` → accepted · 받은 쪽 부대 = B의 공격대
 *  4. 대전 서버(2567)에 둘이 선전포고 id로 붙는다 — 두 공격대로 열린다(`opened`) · started · 선전포고 없는 방은 거절
 *  5. 다시 걸면 쿨다운 — 목록에서 B가 흐리게(`cooldownSec`), 걸기는 `war.cooldown`
 *  6. B가 다른 사람(C)의 선전포고를 거절 → declined, A가 건 것은 [취소] → cancelled
 * 끝나면 계정을 지운다.
 *
 *   node --experimental-strip-types --env-file=.env tools/war_api.ts   (게임 API 8787 · 대전 서버 2567 필요)
 */
import { randomUUID } from 'node:crypto';
import { Client } from 'colyseus.js';
import { SORTIE_TUTORIALS, WAR_ANSWER_MS, attackSquadOf, createProfile } from '@samchess/meta';
import type { FieldTarget, WarView } from '@samchess/meta';
import { getProfile, saveProfileTrusted } from '../packages/server-api/src/profileStore.ts';
import { withGarrisons } from '../packages/meta/test/fixtures.ts';

const API = process.env['SAMCHESS_API'] ?? 'http://localhost:8787';
const SUPABASE_URL = process.env['SUPABASE_URL']!;
const SECRET = process.env['SUPABASE_SECRET_KEY']!;
const ANON = process.env['SUPABASE_ANON_KEY']!;
const BATTLE_URL = process.env['SAMCHESS_SERVER'] ?? 'ws://localhost:2567';

function fail(m: string): never { throw new Error(`✗ ${m}`); }
const ok = (m: string) => console.log(`  ✓ ${m}`);
const step = (m: string) => console.log(`\n▶ ${m}`);

interface Acct { uid: string; token: string; name: string }
const made: string[] = [];

async function account(tag: string, size: number): Promise<Acct> {
  const email = `war-api-${tag}-${randomUUID()}@samchess.test`;
  const password = randomUUID();
  const c = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
    method: 'POST', headers: { apikey: SECRET, Authorization: `Bearer ${SECRET}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, email_confirm: true }),
  });
  const uid = (await c.json() as { id: string }).id;
  made.push(uid);
  const login = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST', headers: { apikey: ANON, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }),
  });
  const token = (await login.json() as { access_token: string }).access_token;
  const name = `야전${tag}${randomUUID().slice(0, 5)}`;
  const put = await call({ uid, token, name }, 'PUT', '/profile', createProfile(name, 42));
  if (put.status !== 200) fail(`${tag} PUT /profile → ${put.status}`);
  const p = (await getProfile(uid))!;
  await saveProfileTrusted(uid, withGarrisons({ ...p, grain: 20, tutorial: { done: [...SORTIE_TUTORIALS] } }, { attack: size }));
  return { uid, token, name };
}

async function call(a: Acct, method: string, path: string, body?: unknown) {
  const r = await fetch(`${API}${path}`, {
    method, headers: { Authorization: `Bearer ${a.token}`, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  return { status: r.status, body: await r.json().catch(() => null) as Record<string, unknown> | null };
}
const ping = async (a: Acct) => (await call(a, 'POST', '/presence', { busy: false })).body?.['war'] as WarView | null;
const targets = async (a: Acct) => (await call(a, 'GET', '/war/targets')).body as { myPower: number; rows: FieldTarget[] };

let code = 0;
try {
  step('0. 시험 계정 셋 — A(공격대 4명) · B(5명) · C(3명), 모두 접속 핑');
  const A = await account('A', 4);
  const B = await account('B', 5);
  const C = await account('C', 3);
  for (const x of [A, B, C]) await ping(x);
  ok(`${A.name} · ${B.name} · ${C.name}`);

  step('1. A의 야전 목록 — B · C가 보인다');
  const t1 = await targets(A);
  const rowB = t1.rows.find((r) => r.uid === B.uid);
  if (!rowB) fail(`B가 목록에 없다 — ${JSON.stringify(t1)}`);
  const bp = (await getProfile(B.uid))!;
  const bKing = attackSquadOf(bp)!.picks.find((p) => p.piece === 'King')!.officer;
  if (rowB!.size !== 5 || rowB!.king !== bKing || rowB!.cityName !== B.name || rowB!.cooldownSec !== null) fail(`B 줄 — ${JSON.stringify(rowB)}`);
  if (t1.rows.some((r) => r.uid === A.uid)) fail('내가 목록에 있다');
  const sorted = t1.rows.map((r) => Math.abs(r.power - t1.myPower));
  if (sorted.join() !== [...sorted].sort((x, y) => x - y).join()) fail('가까운 차례가 아니다');
  ok(`${t1.rows.length}줄 · B: ${rowB!.size}명 · 전투력 ${rowB!.power} · 야전 ${rowB!.wins}/${rowB!.plays} · King ${rowB!.king} · 내 전투력 ${t1.myPower}`);

  step('2. A가 B에게 — B의 핑이 싣고 온다');
  const d = await call(A, 'POST', '/war/declare', { defenderId: B.uid });
  if (d.status !== 200) fail(`declare → ${d.status} ${JSON.stringify(d.body)}`);
  const war = d.body!['war'] as WarView;
  if (war.status !== 'sent' || (war.remainingMs ?? 0) < WAR_ANSWER_MS - 5_000) fail(`sent · 2분 — ${JSON.stringify(war)}`);
  const got = await ping(B);
  if (got?.id !== war.id || got.status !== 'delivered' || got.role !== 'defender') fail(`B의 핑 — ${JSON.stringify(got)}`);
  if (got.attackerSquad.entries.length !== 4) fail('A의 공격대(4명)가 실려야 한다');
  ok(`delivered · 남은 ${Math.round((got.remainingMs ?? 0) / 1000)}초 · A의 부대 ${got.attackerSquad.entries.length}명 ${got.attackerSquad.power}`);
  const tBusy = await targets(C);
  if (tBusy.rows.some((r) => r.uid === A.uid || r.uid === B.uid)) fail('선전포고 중인 A · B는 다른 사람의 목록에서 빠져야 한다');
  ok('선전포고 중인 둘은 C의 목록에서 빠진다');

  step('3. B가 수락 — B의 공격대로 선다');
  const acc = await call(B, 'POST', `/war/${war.id}/reply`, { accept: true });
  if (acc.status !== 200) fail(`reply → ${acc.status} ${JSON.stringify(acc.body)}`);
  const w3 = acc.body!['war'] as WarView;
  if (w3.status !== 'accepted' || w3.defenderSquad?.squadId !== 'atk' || w3.defenderSquad.entries.length !== 5) fail(`accepted — ${JSON.stringify(w3)}`);
  const seenByA = (await call(A, 'GET', `/war/${war.id}`)).body!['war'] as WarView;
  if (seenByA.status !== 'accepted') fail('A가 묻는 자리에도 accepted');
  ok('accepted · B의 공격대 5명 · A도 본다');

  step('4. 대전 서버의 방 — 둘이 선전포고 id로 붙으면 두 공격대로 열린다 · 선전포고 없는 방은 못 만든다');
  const join = async (x: Acct) => {
    const c = new Client(BATTLE_URL);
    c.auth.token = x.token;
    for (let i = 0; ; i++) {
      try { return await c.joinOrCreate('battle', { war: war.id }); } catch (e) { if (i >= 5) throw e; await new Promise((r) => setTimeout(r, 1500)); }
    }
  };
  const [ra, rb] = await Promise.all([join(A), join(B)]);
  const opened = (room: typeof ra) => new Promise<{ side: string; opponent: { id: string; entries: unknown[] } }>((res, rej) => {
    room.onMessage('opened', (m) => res(m));
    room.onMessage('*', () => {});
    setTimeout(() => rej(new Error('opened가 안 왔다')), 20_000);
    room.send('enlist', { enlist: { playerId: '', entries: [], squadName: null, power: 0, deploy: null } });
  });
  const [oa, ob] = await Promise.all([opened(ra), opened(rb)]);
  if (oa.side !== 'P1' || ob.side !== 'P2' || oa.opponent.id !== B.uid || oa.opponent.entries.length !== 5 || ob.opponent.entries.length !== 4) {
    fail(`opened — A ${oa.side} 상대 ${oa.opponent.entries.length}명 · B ${ob.side} 상대 ${ob.opponent.entries.length}명`);
  }
  const started = (await call(A, 'GET', `/war/${war.id}`)).body!['war'] as WarView;
  if (started.status !== 'started') fail(`started — ${started.status}`);
  const grainA = (await getProfile(A.uid))!.grain;
  ok(`A = P1(상대 B 5명) · B = P2(상대 A 4명) · started · A의 군량 ${grainA}(참가비 4)`);
  await Promise.all([ra.leave(), rb.leave()]);
  const bare = new Client(BATTLE_URL);
  bare.auth.token = C.token;
  const refused = await bare.joinOrCreate('battle', {}).then(() => false, () => true);
  if (!refused) fail('선전포고 없는 방이 만들어졌다');
  ok('선전포고 없는 방은 거절');

  step('5. 다시 걸면 5분 쿨다운 — 목록에서 흐리게');
  for (const x of [A, B, C]) await ping(x);
  const t5 = await targets(A);
  const cool = t5.rows.find((r) => r.uid === B.uid);
  if (!cool || cool.cooldownSec === null || cool.cooldownSec < 280) fail(`B가 흐리게 남아야 — ${JSON.stringify(cool)}`);
  const again = await call(A, 'POST', '/war/declare', { defenderId: B.uid });
  if (again.status !== 409 || again.body!['code'] !== 'war.cooldown') fail(`war.cooldown이어야 — ${again.status} ${JSON.stringify(again.body)}`);
  ok(`B는 목록에 남고 남은 ${cool.cooldownSec}초 · 걸기는 war.cooldown`);

  step('6. 거절 · 취소');
  const dc = await call(C, 'POST', '/war/declare', { defenderId: B.uid });
  if (dc.status !== 200) fail(`C → B ${dc.status} ${JSON.stringify(dc.body)}`);
  const wc = dc.body!['war'] as WarView;
  await ping(B);
  const no = await call(B, 'POST', `/war/${wc.id}/reply`, { accept: false });
  if ((no.body!['war'] as WarView).status !== 'declined') fail('declined이어야');
  const da = await call(A, 'POST', '/war/declare', { defenderId: C.uid });
  if (da.status !== 200) fail(`A → C ${da.status} ${JSON.stringify(da.body)}`);
  const cancel = await call(A, 'POST', `/war/${(da.body!['war'] as WarView).id}/cancel`, {});
  if ((cancel.body!['war'] as WarView).status !== 'cancelled') fail('cancelled이어야');
  const late = await call(C, 'POST', `/war/${(da.body!['war'] as WarView).id}/reply`, { accept: true });
  if (late.status !== 409 && late.status !== 404) fail(`취소된 것에 답하면 막혀야 — ${late.status}`);
  ok('B의 거절 → declined · A의 취소 → cancelled · 취소된 것에는 못 답한다');

  console.log('\n✓ 야전 선전포고 API 확인 끝');
} catch (e) {
  console.error(e);
  code = 1;
} finally {
  for (const uid of made) {
    await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${uid}`, { method: 'DELETE', headers: { apikey: SECRET, Authorization: `Bearer ${SECRET}` } });
  }
  process.exit(code);
}
