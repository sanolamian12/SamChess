/** 부하 시험의 계정을 심는다 (2026-12-17) — **부하 시험용 DB에만.** `node … seed.ts <수> [시작 번호]` */
import { saveProfileTrusted } from '../../packages/server-api/src/profileStore.ts';
import { pool } from '../../packages/server-api/src/db.ts';
import { makeAccount } from './accounts.ts';
import { sidOf, uidOf } from './common.ts';

if (process.env['LOAD_TEST'] !== '1') throw new Error('LOAD_TEST=1인 시험용 DB에서만 돈다');
const n = Number(process.argv[2] ?? 1000); const from = Number(process.argv[3] ?? 0);
const t = Date.now();
let next = from;
await Promise.all(Array.from({ length: 8 }, async () => {
  for (let i = next++; i < from + n; i = next++) {
    await pool.query('insert into auth.users (id, email) values ($1, $2) on conflict do nothing', [uidOf(i), `load-${i}@samchess.test`]);
    await pool.query('insert into auth.sessions (id, user_id) values ($1, $2) on conflict do nothing', [sidOf(i), uidOf(i)]);
    await saveProfileTrusted(uidOf(i), makeAccount(i));
  }
}));
const size = (await pool.query(`select count(*)::int as n, round(avg(length(data::text)))::int as avg, max(length(data::text)) as max from profiles`)).rows[0];
console.log(`심음 ${n} — ${((Date.now() - t) / 1000).toFixed(0)}초 · 전체 ${JSON.stringify(size)}`);
await pool.end();
