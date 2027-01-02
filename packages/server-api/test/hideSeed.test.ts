/**
 * 모집 시드는 게임 API의 어느 응답에도 없다 (`hideSeed.ts`, 2027-01-02)
 *
 * 진짜 `registerRoutes`를 지난 앱에 시험 라우트를 얹어 본다 — 라우트를 붙이는 자리가 가리개를 거는지까지 확인한다.
 * 진짜 계정 · 진짜 라우트는 `npm run look:gacha`가 본다.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import { createProfile, drawGacha, guardServerOwned, migrateProfile } from '@samchess/meta';

// DB · 인증 모듈이 주소를 읽는다 — 연결은 안 한다
process.env['SUPABASE_DB_URL'] ??= 'postgres://u:p@localhost:1/db';
process.env['SUPABASE_URL'] ??= 'http://localhost:1';
process.env['SUPABASE_ANON_KEY'] ??= 'x';
process.env['SUPABASE_SECRET_KEY'] ??= 'x';
process.env['INTERNAL_API_SECRET'] ??= 'x';
const { registerRoutes } = await import('../src/routes.ts');

const SEED = 1_234_567_891;
const drawn = drawGacha(createProfile('시드성', 1), 3, SEED).profile;

test('어느 응답에도 시드가 없다 — 맨 위 · profile 안 · 더 깊은 곳 · 오류 응답', async () => {
  const app = Fastify();
  registerRoutes(app);
  app.get('/t/top', async () => drawn);
  app.get('/t/nested', async () => ({ profile: drawn, drawn: ['x'] }));
  app.get('/t/deep', async () => ({ list: [{ a: { profile: drawn } }] }));
  app.get('/t/error', async (_req, reply) => reply.code(409).send({ error: 'no', profile: drawn }));
  for (const url of ['/t/top', '/t/nested', '/t/deep', '/t/error']) {
    const r = await app.inject({ method: 'GET', url });
    assert.ok(r.body.includes('시드성'), `${url} — 계정이 실려야 한다`);
    assert.ok(!r.body.includes('gachaPool') && !r.body.includes(String(SEED)), `${url} — 시드가 샜다`);
    assert.match(String(r.headers['content-type']), /application\/json/);
  }
  await app.close();
});

test('저장된 시드는 남는다 — 응답은 원본을 안 건드리고, 시드 없이 올린 저장도 서버 값을 지킨다', () => {
  assert.deepEqual(drawn.gachaPool, { seed: SEED, drawn: 3 });
  const fromDevice = migrateProfile(JSON.parse(JSON.stringify({ ...drawn, gachaPool: undefined })))!;
  assert.equal(fromDevice.gachaPool, undefined);
  assert.deepEqual(guardServerOwned(fromDevice, drawn).gachaPool, { seed: SEED, drawn: 3 });
});
