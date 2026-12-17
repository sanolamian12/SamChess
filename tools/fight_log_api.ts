/**
 * 싸우는 판의 기록 표(`fight_log`) — API 확인 (2026-12-17, `server-api/src/fightLog.ts`). 게임 API만.
 *
 * 시험 계정 하나로 AI 대전 · 도적떼를 두며 **한 수마다 계정의 행이 안 바뀌는가**(`xmin`)를 진짜 DB에서 본다. 이어서
 * 다시 들어오기(의도가 붙어 온다) · 겹친 요청 · 어긋난 요청 · 정산(줄이 지워진다, 두 번은 안 된다) · 방치 60분 · 읽기만 하면 안 쓰는가 · 도시 삭제.
 * 끝나면 계정을 지운다.
 *
 *   node --experimental-strip-types --env-file=.env tools/fight_log_api.ts   (게임 API 필요, 주소는 SAMCHESS_API)
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { AI_ABANDON_MS, SORTIE_TUTORIALS, aiBattleState, createProfile, initialBuildings, newInstance, raidDay, resumeRaidState } from '@samchess/meta';
import type { PlayerProfile } from '@samchess/meta';
import type { BattleState, Intent, OfficerId } from '@samchess/rules';
import { OFFICERS } from '@samchess/data';
import { getProfile, saveProfileTrusted } from '../packages/server-api/src/profileStore.ts';
import { pool } from '../packages/server-api/src/db.ts';
import { withGarrisons } from '../packages/meta/test/fixtures.ts';

const API = process.env['SAMCHESS_API'] ?? 'http://localhost:8787';
const SUPABASE_URL = process.env['SUPABASE_URL']!;
const SECRET = process.env['SUPABASE_SECRET_KEY']!;
const ANON = process.env['SUPABASE_ANON_KEY']!;
const ok = (m: string) => console.log(`  ✓ ${m}`);
const O = (id: string): OfficerId => id as OfficerId;

const email = `fight-log-${randomUUID()}@samchess.test`;
const password = randomUUID();
const created = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
  method: 'POST', headers: { apikey: SECRET, Authorization: `Bearer ${SECRET}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ email, password, email_confirm: true }),
});
const uid = (await created.json() as { id: string }).id;
try {
  const login = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST', headers: { apikey: ANON, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }),
  });
  const token = (await login.json() as { access_token: string }).access_token;
  const call = async (method: string, path: string, body?: unknown) => {
    const r = await fetch(`${API}${path}`, {
      method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: r.status, body: await r.json().catch(() => null) as Record<string, unknown> };
  };
  /** 계정 행의 판 번호 — 한 번이라도 쓰면 바뀐다 */
  const xmin = async () => (await pool.query<{ x: string }>('select xmin::text as x from profiles where uid = $1', [uid])).rows[0]!.x;
  const line = async (kind: string) => (await pool.query<{ n: number; setup: number; log: number }>(
    'select jsonb_array_length(intents) as n, length(setup::text) as setup, length(intents::text) as log from fight_log where uid = $1 and kind = $2', [uid, kind])).rows[0];
  const inData = async () => (await pool.query<{ a: boolean; r: boolean; len: number }>(
    `select data->'aiBattle' ? 'intents' as a, data->'raid'->'battle' ? 'intents' as r, length(data::text) as len from profiles where uid = $1`, [uid])).rows[0]!;

  // ── 큰 계정 하나 ──
  const base = createProfile(`기록${randomUUID().slice(0, 6)}`, 42);
  const roster = { ...base.roster };
  for (const o of OFFICERS.slice(0, 60)) roster[O(o.id)] = newInstance(O(o.id));
  for (const id of ['yu-bi', 'gwan-u', 'jang-bi']) roster[O(id)] = newInstance(O(id));
  await saveProfileTrusted(uid, withGarrisons({
    ...base, roster, grain: 20, grainAt: Date.now(), tutorial: { done: [...SORTIE_TUTORIALS] }, buildings: { ...initialBuildings(), barracks: 5, farm: 2 },
    raid: { day: raidDay(Date.now()), bandits: 2, spawnedAt: Date.now() - 1000, grainAtSpawn: 20, status: 'surrendered', loot: 0, settledAt: Date.now() },
  }));

  // ── 읽기만 하면 안 쓴다 ──
  await call('GET', '/profile');
  const still = await xmin();
  for (let i = 0; i < 3; i++) assert.equal((await call('GET', '/profile')).status, 200);
  assert.equal(await xmin(), still, '읽기만 했는데 계정을 다시 썼다');
  ok('읽기 세 번 — 계정의 행이 안 바뀐다');

  // ── AI 대전 ──
  const open = await call('POST', '/ladder/open', {});
  assert.equal(open.status, 200, JSON.stringify(open.body));
  const start = async () => {
    await call('POST', '/ladder/open', {});
    const m = await call('POST', '/ladder/match', { kind: 'field', stage: 1 });
    assert.equal(m.status, 200, JSON.stringify(m.body));
    const s = await call('POST', '/battle/ai-start', {});
    assert.equal(s.status, 200, JSON.stringify(s.body));
    return (s.body['profile'] as PlayerProfile).aiBattle!;
  };
  const ai = await start();
  const next = (st: BattleState): Intent => (st.phase === 'deploy' ? { t: 'ready' } : { t: 'endTurn' });
  const before = await xmin();
  const log: Intent[] = [];
  for (let i = 0; i < 8; i++) {
    const st = aiBattleState({ ...ai, intents: log });
    assert.ok(st.ok);
    const r = await call('POST', '/battle/ai-intents', { from: log.length, intents: [next(st.state)] });
    log.push(next(st.state));
    assert.deepEqual([r.status, r.body['have']], [200, log.length], JSON.stringify(r.body));
  }
  assert.equal(await xmin(), before, '한 수에 계정을 다시 썼다');
  const l = (await line('ai'))!;
  const d = await inData();
  assert.equal(l.n, 8);
  assert.equal(d.a, false);
  ok(`AI 대전 여덟 수 — 계정의 행이 안 바뀌고 표에 ${l.n}수. 한 수에 읽는 양 ${d.len + l.log}자 → ${l.setup + l.log}자`);

  // 겹친 요청 다섯 — 같은 다음 수를 동시에. 한 번만 붙는다
  const st8 = aiBattleState({ ...ai, intents: log });
  assert.ok(st8.ok);
  const same = await Promise.all(Array.from({ length: 5 }, () => call('POST', '/battle/ai-intents', { from: 8, intents: [next(st8.state)] })));
  log.push(next(st8.state));
  assert.ok(same.every((r) => r.status === 200 && r.body['have'] === 9), JSON.stringify(same));
  assert.equal((await line('ai'))!.n, 9);
  ok('같은 수를 동시에 다섯 번 — 한 번만 붙는다');
  const gap = await call('POST', '/battle/ai-intents', { from: 99, intents: [{ t: 'endTurn' }] });
  assert.deepEqual([gap.status, gap.body['code']], [409, 'ai.intentsGap']);
  const back = (await call('GET', '/profile')).body as unknown as PlayerProfile;
  assert.deepEqual(back.aiBattle!.intents, log);
  ok('어긋난 수는 거절 · 다시 들어오면 아홉 수가 붙어 온다');

  // 싸우는 동안의 다른 저장 — 의도가 안 사라진다
  assert.equal((await call('PUT', '/profile', { ...back, aiBattle: undefined })).status, 200);
  assert.equal((await line('ai'))!.n, 9);
  const badEnd = await call('POST', '/battle/ai-result', { humanIntents: [{ t: 'surrender' }] });
  assert.equal(badEnd.body['code'], 'ai.intentsGap', '되돌린 기록이 정산됐다');
  const end = await call('POST', '/battle/ai-result', { humanIntents: [...log, { t: 'surrender' }] });
  assert.equal(end.status, 200, JSON.stringify(end.body));
  assert.equal(await line('ai'), undefined);
  const twice = await call('POST', '/battle/ai-result', { humanIntents: [...log, { t: 'surrender' }] });
  assert.deepEqual([twice.status, twice.body['code']], [409, 'ai.notFighting']);
  const late = await call('POST', '/battle/ai-intents', { from: 9, intents: [{ t: 'endTurn' }] });
  assert.deepEqual([late.status, late.body['code']], [409, 'ai.notFighting']);
  ok('계정 저장이 끼어도 그대로 · 되돌린 기록은 거절 · 정산하면 줄이 지워지고 두 번은 안 된다');

  // ── 방치 60분 ──
  await start();
  await call('POST', '/battle/ai-intents', { from: 0, intents: [{ t: 'ready' }] });
  const p1 = (await getProfile(uid))!;
  await saveProfileTrusted(uid, { ...p1, aiBattle: { ...p1.aiBattle!, startedAt: Date.now() - AI_ABANDON_MS - 1000 } });
  assert.equal((await line('ai'))!.n, 1);
  const dead = await call('POST', '/battle/ai-intents', { from: 1, intents: [{ t: 'endTurn' }] });
  assert.deepEqual([dead.status, dead.body['code']], [409, 'ai.notFighting']);
  const gone = (await call('GET', '/profile')).body as unknown as PlayerProfile;
  assert.equal(gone.aiBattle!.status, 'abandoned');
  assert.equal(gone.aiBattle!.intents!.length, 1, '정산이 표의 수를 못 봤다');
  assert.equal(await line('ai'), undefined);
  ok('60분이 지난 판 — 덧붙이기는 거절, 다음에 읽을 때 패배로 정산되고 줄이 지워진다');

  // ── 도적떼 ──
  const p2 = (await getProfile(uid))!;
  const { aiBattle: _a, ...rest } = p2;
  await saveProfileTrusted(uid, {
    ...rest, squads: [], farmGuards: [{ piece: 'King', officer: O('yu-bi') }, { piece: 'Rock', officer: O('gwan-u') }],
    raid: { day: raidDay(Date.now()), bandits: 2, spawnedAt: Date.now() - 1000, grainAtSpawn: 20, status: 'pending' },
  });
  const rs = await call('POST', '/raid/start', {});
  assert.equal(rs.status, 200, JSON.stringify(rs.body));
  const rp = rs.body as unknown as PlayerProfile;
  const rBefore = await xmin();
  const rlog: Intent[] = [];
  for (let i = 0; i < 5; i++) {
    const st = resumeRaidState(rp, rlog);
    assert.ok(st.ok);
    rlog.push(next(st.state));
    const r = await call('POST', '/raid/intents', { from: i, intents: [rlog[i]] });
    assert.deepEqual([r.status, r.body['have']], [200, i + 1], JSON.stringify(r.body));
  }
  assert.equal(await xmin(), rBefore);
  assert.equal((await inData()).r, false);
  assert.deepEqual(((await call('GET', '/profile')).body as unknown as PlayerProfile).raid!.battle!.intents, rlog);
  const re = await call('POST', '/raid/result', { humanIntents: [...rlog, { t: 'surrender' }] });
  assert.equal(re.status, 200, JSON.stringify(re.body));
  assert.equal(await line('raid'), undefined);
  ok('도적떼 다섯 수 — 계정의 행이 안 바뀌고, 다시 들어오면 붙어 오고, 정산하면 지워진다');

  // ── 싸우는 중에 도시를 지운다 ──
  const p3 = (await getProfile(uid))!;
  await saveProfileTrusted(uid, withGarrisons({ ...p3, grain: 20, squads: [], farmGuards: [] }));
  await start();
  assert.ok(await line('ai'));
  assert.ok([200, 204].includes((await call('DELETE', '/profile')).status));
  assert.equal(await line('ai'), undefined);
  ok('싸우는 중에 도시를 지우면 줄도 함께 지워진다');
  console.log('\n✓ 싸우는 판의 기록 표 통과');
} finally {
  await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${uid}`, { method: 'DELETE', headers: { apikey: SECRET, Authorization: `Bearer ${SECRET}` } });
  await pool.end();
}
