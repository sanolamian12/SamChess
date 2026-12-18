/**
 * 입장 자리와 대기열 — API 확인 (2026-12-18 기획자, `server-api/src/entry.ts`). 게임 API만.
 *
 * 시험 계정 셋으로 문턱을 1로 두고 — 먼저 온 사람은 앉고 · 뒤의 둘은 1번 · 2번 · 앞사람이 나가면 줄이 당겨진다 · 핑이 자리를 지킨다 ·
 * 3분 넘게 끊긴 뒤의 핑은 자리를 잃었다고 말한다 · 싸우던 판이 있는 사람은 줄을 안 선다. 끝나면 문턱을 되돌리고 계정을 지운다.
 * 다른 사람이 같은 개발 DB로 들어와 있으면 수가 어긋난다 — 앉은 수를 재서 문턱을 「지금 앉은 수 + 1」로 둔다.
 *
 *   node --experimental-strip-types --env-file=.env tools/entry_check.ts   (게임 API 필요, 주소는 SAMCHESS_API)
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { pool } from '../packages/server-api/src/db.ts';

const API = process.env['SAMCHESS_API'] ?? 'http://localhost:8787';
const SUPABASE_URL = process.env['SUPABASE_URL']!;
const SECRET = process.env['SUPABASE_SECRET_KEY']!;
const ANON = process.env['SUPABASE_ANON_KEY']!;
const ok = (m: string) => console.log(`  ✓ ${m}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface User { uid: string; token: string }
const users: User[] = [];
async function makeUser(): Promise<User> {
  const email = `entry-${randomUUID()}@samchess.test`;
  const password = randomUUID();
  const created = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
    method: 'POST', headers: { apikey: SECRET, Authorization: `Bearer ${SECRET}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, email_confirm: true }),
  });
  const uid = (await created.json() as { id: string }).id;
  const login = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST', headers: { apikey: ANON, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }),
  });
  const u = { uid, token: (await login.json() as { access_token: string }).access_token };
  users.push(u);
  return u;
}
const call = async (u: User, path: string, body?: unknown) => {
  const r = await fetch(`${API}${path}`, {
    method: 'POST', headers: { Authorization: `Bearer ${u.token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: r.status, body: await r.json().catch(() => null) as Record<string, unknown> };
};
const enter = (u: User) => call(u, '/enter').then((r) => r.body);

const before = (await pool.query<{ value: unknown }>(`select value from game_settings where key = 'seat_cap'`)).rows[0]?.value ?? null;
const setCap = (cap: number | null) => (cap === null
  ? pool.query(`delete from game_settings where key = 'seat_cap'`)
  : pool.query(`insert into game_settings (key, value) values ('seat_cap', $1::jsonb) on conflict (key) do update set value = excluded.value`, [JSON.stringify(cap)]));
/** 게임 API는 문턱을 10초 · 앉은 수를 1초 받아 둔다 */
const settle = () => sleep(11_000);

try {
  const [a, b, c] = [await makeUser(), await makeUser(), await makeUser()];
  const seatedNow = (await pool.query<{ n: number }>(
    `select count(*)::int as n from presence where seat_at is not null and last_seen_at > now() - interval '3 minutes'`)).rows[0]!.n;
  const cap = seatedNow + 1;
  await setCap(cap);
  console.log(`문턱 ${cap}(지금 앉은 ${seatedNow} + 1) — 게임 API가 읽기를 기다린다`);
  await settle();

  assert.deepEqual(await enter(a), { seated: true }, '빈자리가 하나 있었는데 못 앉았다');
  ok('먼저 온 사람은 앉는다');
  await sleep(1_200);
  assert.deepEqual(await enter(b), { seated: false, position: 1 });
  assert.deepEqual(await enter(c), { seated: false, position: 2 });
  ok('다 찬 뒤에 온 둘은 1번 · 2번');
  assert.deepEqual(await enter(a), { seated: true }, '앉은 사람이 다시 물었는데 줄에 섰다');
  ok('앉은 사람이 다시 물어도 그대로 앉아 있다');

  const ping = await call(a, '/presence', { busy: false });
  assert.equal(ping.body['seated'], true, '핑이 자리를 지키지 못했다');
  ok('핑은 자리를 지킨다(seated: true)');

  assert.equal((await call(a, '/leave')).status, 200);
  await sleep(1_500);
  assert.deepEqual(await enter(c), { seated: false, position: 2 }, 'C가 B를 건너뛰었다');
  assert.deepEqual(await enter(b), { seated: true }, '앞사람이 나갔는데 1번이 못 앉았다');
  await sleep(1_500);
  assert.deepEqual(await enter(c), { seated: false, position: 1 });
  ok('앞사람이 나가면 줄의 앞사람부터 앉고 뒷사람이 당겨진다(건너뛰지 않는다)');

  // B의 마지막 핑을 4분 전으로 — 자리 유예(3분)가 지났다
  await pool.query(`update presence set last_seen_at = now() - interval '4 minutes' where uid = $1`, [b.uid]);
  const lost = await call(b, '/presence', { busy: false });
  assert.equal(lost.body['seated'], false, '3분 넘게 끊겼는데 자리가 남았다');
  ok('3분 넘게 끊긴 뒤의 핑은 자리를 잃었다고 말한다(seated: false)');
  await sleep(1_500);
  assert.deepEqual(await enter(c), { seated: true }, 'B가 자리를 잃었는데 줄의 C가 못 앉았다');
  ok('잃은 자리는 줄의 사람이 받는다');

  // 싸우던 판으로 돌아오는 사람 — 다 찼어도 줄을 안 선다
  await pool.query(`insert into profiles (uid, data) values ($1, '{"aiBattle": {"status": "fighting"}}'::jsonb) on conflict (uid) do update set data = excluded.data`, [a.uid]);
  await sleep(1_500);
  assert.deepEqual(await enter(a), { seated: true }, '싸우던 판이 있는데 줄에 섰다');
  ok('싸우던 판(AI 대전)이 있는 사람은 다 찼어도 곧장 앉는다');
  await pool.query(`delete from profiles where uid = $1`, [a.uid]);

  await setCap(0);
  await settle();
  const d = await makeUser();
  assert.deepEqual(await enter(d), { seated: false, position: 1 });
  ok('문턱 0 — 아무도 새로 못 들어온다');

  await setCap(null);
  await settle();
  assert.deepEqual(await enter(d), { seated: true });
  ok('문턱이 없으면 줄에 섰던 사람도 곧장 앉는다');
  console.log('입장 확인 끝');
} finally {
  await setCap(before as number | null).catch(() => {});
  for (const u of users) {
    await pool.query(`delete from entry_queue where uid = $1`, [u.uid]).catch(() => {});
    await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${u.uid}`, { method: 'DELETE', headers: { apikey: SECRET, Authorization: `Bearer ${SECRET}` } });
  }
  await pool.end();
}
