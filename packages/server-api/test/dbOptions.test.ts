/** DB 풀의 값 · 기다림의 끝 (2026-12-17, `src/dbOptions.ts` · `src/checkout.ts`) — 진짜 `pg`의 풀로 잰다(DB에는 안 닿는다). */
import assert from 'node:assert/strict';
import { X509Certificate } from 'node:crypto';
import { createServer } from 'node:net';
import type { AddressInfo, Socket } from 'node:net';
import test from 'node:test';
import { Pool } from 'pg';
import { withCheckout } from '../src/checkout.ts';
import { DB_POOL_DEFAULT, dbConnection, isDbBusy, isStuck, poolOptions } from '../src/dbOptions.ts';

test('비우면 기본, 적으면 그 수, 틀리면 뜨지 않는다', () => {
  assert.equal(poolOptions({}).max, DB_POOL_DEFAULT);
  assert.equal(poolOptions({ SAMCHESS_DB_POOL: '' }).max, DB_POOL_DEFAULT);
  assert.equal(poolOptions({ SAMCHESS_DB_POOL: '24' }).max, 24);
  for (const v of ['0', '-1', '2.5', '많이', '1000']) assert.throws(() => poolOptions({ SAMCHESS_DB_POOL: v }), /SAMCHESS_DB_POOL/, v);
});

test('DB의 인증서를 확인한다 — 루트가 실려 있고, 주소로 끌 수 없다', () => {
  const { ssl } = dbConnection('postgresql://u:p@db.example:6543/postgres');
  assert.ok(ssl && typeof ssl === 'object' && ssl.rejectUnauthorized === true);
  const ca = new X509Certificate(ssl.ca as string);
  assert.ok(ca.ca && ca.checkIssued(ca), '루트 인증서');
  for (const q of ['sslmode=no-verify', 'sslmode=disable', 'ssl=0']) {
    assert.throws(() => dbConnection(`postgresql://u:p@db.example:6543/postgres?${q}`), /인증서/, q);
  }
});

test('기다림마다 끝이 있다 — 0(영원히)이 아니다', () => {
  const o = poolOptions({});
  assert.ok(o.connectionTimeoutMillis! > 0 && o.query_timeout! > 0);
  assert.ok(o.query_timeout! > 15_000, 'DB의 문장 제한보다 길어야 DB가 먼저 깨끗이 끊는다');
});

test('대답 없는 DB — 빈 연결을 기다리다 끝나고, 그것은 「바쁨」이다', async () => {
  // 받기만 하고 아무 말도 안 하는 서버 — 진짜 pg가 내는 오류 글자를 그대로 잰다(pg를 올려 글자가 바뀌면 여기가 깨진다)
  const socks: Socket[] = [];
  const mute = createServer((s) => { socks.push(s); s.on('error', () => {}); });
  await new Promise<void>((r) => { mute.listen(0, '127.0.0.1', r); });
  const pool = new Pool({ host: '127.0.0.1', port: (mute.address() as AddressInfo).port, user: 'x', ...poolOptions({ SAMCHESS_DB_POOL: '1' }), connectionTimeoutMillis: 80 });
  pool.on('error', () => {});
  try {
    const got = await Promise.allSettled([pool.query('select 1'), pool.query('select 1')]);
    for (const g of got) assert.ok(g.status === 'rejected' && isDbBusy(g.reason), String(g.status === 'rejected' && g.reason));
  } finally {
    await pool.end();
    for (const s of socks) s.destroy();
    mute.close();
  }
});

test('우리 코드의 오류는 「바쁨」이 아니다', () => {
  assert.equal(isDbBusy(Object.assign(new Error('duplicate key'), { code: '23505' })), false);
  assert.equal(isDbBusy(new TypeError('x is not a function')), false);
  assert.equal(isDbBusy(null), false);
  assert.equal(isDbBusy(Object.assign(new Error('canceling statement due to statement timeout'), { code: '57014' })), true);
});

test('답이 안 온 연결은 버리고, 평범한 오류면 돌려준다', async () => {
  const run = async (msg: string): Promise<unknown> => {
    let released: unknown = 'never';
    const client = { on: () => {}, off: () => {}, release: (e?: unknown) => { released = e; } };
    await assert.rejects(withCheckout(async () => client, '시험', async () => { throw new Error(msg); }));
    return released;
  };
  assert.ok(isStuck(await run('Query read timeout')));
  assert.equal(await run('duplicate key'), undefined);
});
