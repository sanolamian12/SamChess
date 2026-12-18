/**
 * 버거울 때의 버리는 순서 — 확인 (2026-12-18 기획자, `server-api/src/overload.ts`). 서버 · DB 필요 없음(풀은 열지 않는다).
 *
 * 작은 Fastify에 같은 훅(`attachOverload`)을 걸고, 이벤트 루프를 0.7초 붙잡아 버거움 3단계를 만든 뒤 — 우편(층 1)은 503 + `Retry-After` ·
 * 싸우는 판의 수(층 4)는 받는다 · 랭킹(층 0)은 받아 둔 값이 있으면 그것을, 없으면 503. 버거움이 가라앉으면 다시 다 받는다.
 *
 *   node --experimental-strip-types --env-file=.env tools/overload_check.ts
 */
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { BUSY, attachOverload, busyReply, currentLoad, staleWhenBusy } from '../packages/server-api/src/overload.ts';
import { pool } from '../packages/server-api/src/db.ts';

const ok = (m: string) => console.log(`  ✓ ${m}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const app = Fastify();
attachOverload(app);
let computed = 0;
app.get('/ranking', async (req, reply) => {
  const q = (req.query as { q?: string }).q ?? '';
  const r = await staleWhenBusy(`rank:${q}`, async () => ({ n: ++computed }));
  return r === BUSY ? busyReply(reply) : r;
});
app.get('/mail', async () => ({ mail: [] }));
app.post('/battle/ai-intents', async () => ({ have: 1 }));
await app.listen({ port: 0 });
const base = `http://localhost:${(app.server.address() as { port: number }).port}`;
const get = (p: string) => fetch(`${base}${p}`);

try {
  assert.equal(currentLoad(), 0);
  assert.deepEqual(await (await get('/ranking?q=a')).json(), { n: 1 });
  ok('여유 — 랭킹을 새로 세고 받아 둔다');

  // 이벤트 루프를 0.7초 붙잡는다 — 다음 눈금이 늦은 만큼을 잰다
  const t0 = Date.now();
  while (Date.now() - t0 < 700) { /* 붙잡는다 */ }
  await sleep(80);
  const level = currentLoad();
  assert.ok(level >= 3, `버거움 ${level}단계 — 3 이상이어야 한다`);
  ok(`이벤트 루프 0.7초 막힘 → 버거움 ${level}단계`);

  const mail = await get('/mail');
  assert.equal(mail.status, 503);
  assert.ok(Number(mail.headers.get('retry-after')) > 0, 'Retry-After가 없다');
  assert.equal(((await mail.json()) as { code: string }).code, 'server.busy');
  ok(`우편(층 1)은 돌려보낸다 — 503 · Retry-After ${mail.headers.get('retry-after')}초`);

  const move = await fetch(`${base}/battle/ai-intents`, { method: 'POST' });
  assert.equal(move.status, 200);
  ok('싸우는 판의 수(층 4)는 받는다');

  assert.deepEqual(await (await get('/ranking?q=a')).json(), { n: 1 });
  assert.equal(computed, 1, '버거운데 랭킹을 새로 셌다');
  ok('랭킹(층 0)은 받아 둔 값을 준다 — 새로 세지 않는다');
  assert.equal((await get('/ranking?q=b')).status, 503);
  ok('받아 둔 값이 없는 랭킹은 돌려보낸다');

  await sleep(1_200);
  assert.equal(currentLoad(), 0);
  assert.equal((await get('/mail')).status, 200);
  assert.deepEqual(await (await get('/ranking?q=a')).json(), { n: 2 });
  ok('가라앉으면 다시 다 받고, 랭킹도 새로 센다');
  console.log('버리는 순서 확인 끝');
} finally {
  await app.close();
  await pool.end();
}
