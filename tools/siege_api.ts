/**
 * 공성전 — API 확인 (2026-12-01 부대 통합 4단계 ④, `defenses` · `defense_log`에서 `mode` 열을 걷은 뒤). 화면은 5단계라 게임 API만.
 *
 * 시험 계정 둘(A 공격 · D 수비)에 공격대 · 수비대를 심고(D는 접속 핑을 안 보낸다 — 접속 중인 도시는 못 친다):
 *  1. D의 수비군이 `defenses` 표에 한 줄 — 계정마다 한 줄
 *  2. A의 `GET /siege/targets` — D가 보인다
 *  3. `POST /siege/match` → `/battle/ai-start` → `/battle/ai-result`(항복) — 정산
 *  4. D의 `GET /defense` — 방어 기록 한 줄(막았다)
 * 끝나면 계정을 지운다.
 *
 *   node --experimental-strip-types --env-file=.env tools/siege_api.ts   (게임 API 8787 필요)
 */
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { SORTIE_TUTORIALS, attackSquadOf, createProfile } from '@samchess/meta';
import { dbConnection } from '../packages/server-api/src/dbOptions.ts';
import { getProfile, saveProfileTrusted } from '../packages/server-api/src/profileStore.ts';
import { withGarrisons } from '../packages/meta/test/fixtures.ts';

const API = process.env['SAMCHESS_API'] ?? 'http://localhost:8787';
const SUPABASE_URL = process.env['SUPABASE_URL']!;
const SECRET = process.env['SUPABASE_SECRET_KEY']!;
const ANON = process.env['SUPABASE_ANON_KEY']!;
const pool = new Pool(dbConnection(process.env['SUPABASE_DB_URL']!));

function fail(m: string): never { throw new Error(`✗ ${m}`); }
const ok = (m: string) => console.log(`  ✓ ${m}`);
const step = (m: string) => console.log(`\n▶ ${m}`);

interface Acct { uid: string; token: string; name: string }
const made: string[] = [];

async function call(a: Acct, method: string, path: string, body?: unknown) {
  const r = await fetch(`${API}${path}`, {
    method, headers: { Authorization: `Bearer ${a.token}`, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  return { status: r.status, body: await r.json().catch(() => null) as Record<string, unknown> | null };
}

async function account(tag: string): Promise<Acct> {
  const email = `siege-api-${tag}-${randomUUID()}@samchess.test`;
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
  const name = `공성${tag}${randomUUID().slice(0, 5)}`;
  const acct = { uid, token, name };
  const put = await call(acct, 'PUT', '/profile', createProfile(name, 42));
  if (put.status !== 200) fail(`${tag} PUT /profile → ${put.status}`);
  const p = (await getProfile(uid))!;
  await saveProfileTrusted(uid, withGarrisons({ ...p, grain: 20, tutorial: { done: [...SORTIE_TUTORIALS] } }, { attack: 4, defense: 5 }));
  return acct;
}

let code = 0;
try {
  step('0. 시험 계정 둘 — A(공격) · D(수비, 접속 핑 없음)');
  const A = await account('A');
  const D = await account('D');
  ok(`${A.name} · ${D.name}`);

  step('1. D의 수비군 — `defenses`에 한 줄(모드 없음)');
  const rows = (await pool.query<{ uid: string; power: number }>('select uid, power from defenses where uid = $1', [D.uid])).rows;
  if (rows.length !== 1) fail(`한 줄이어야 — ${rows.length}`);
  ok(`한 줄 · 전투력 ${rows[0]!.power}`);

  step('2. A의 도시 목록');
  const list = await call(A, 'GET', '/siege/targets?tab=recommended');
  const row = (list.body?.['rows'] as { defenderId: string; power: number; online: boolean }[] | undefined)?.find((r) => r.defenderId === D.uid);
  if (!row) fail(`D가 목록에 없다 — ${list.status} ${JSON.stringify(list.body).slice(0, 200)}`);
  ok(`D 보임 · 전투력 ${row!.power} · 접속 ${row!.online}`);

  step('3. 공성전 — 상대 정하기 → 시작 → 항복으로 정산');
  const a = (await getProfile(A.uid))!;
  const atk = attackSquadOf(a)!;
  const m = await call(A, 'POST', '/siege/match', { defenderId: D.uid, picks: atk.picks, squadId: atk.id });
  if (m.status !== 200) fail(`siege/match → ${m.status} ${JSON.stringify(m.body)}`);
  const s = await call(A, 'POST', '/battle/ai-start', {});
  if (s.status !== 200) fail(`ai-start → ${s.status} ${JSON.stringify(s.body)}`);
  const r = await call(A, 'POST', '/battle/ai-result', { humanIntents: [{ t: 'ready' }, { t: 'surrender' }] });
  if (r.status !== 200) fail(`ai-result → ${r.status} ${JSON.stringify(r.body)}`);
  ok('정산 통과');

  step('4. D의 방어 기록 — 한 줄(막았다)');
  const log = await call(D, 'GET', '/defense');
  const lrows = log.body?.['rows'] as { result: string; attackerCity: string }[] | undefined;
  if (!lrows || lrows.length !== 1 || lrows[0]!.result !== 'held' || lrows[0]!.attackerCity !== A.name) fail(`방어 기록 — ${JSON.stringify(log.body).slice(0, 300)}`);
  ok(`held · 공격한 도시 ${lrows[0]!.attackerCity}`);
  console.log('\n✓ 공성전 API 확인 끝');
} catch (e) {
  console.error(e);
  code = 1;
} finally {
  for (const uid of made) {
    await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${uid}`, { method: 'DELETE', headers: { apikey: SECRET, Authorization: `Bearer ${SECRET}` } });
  }
  await pool.end();
  process.exit(code);
}
