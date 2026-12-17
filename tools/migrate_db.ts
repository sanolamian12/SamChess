/**
 * `packages/server-api/sql/schema.sql`을 그대로 실행한다. 몇 번을 다시 돌려도
 * 안전하다(스키마가 전부 `IF NOT EXISTS`). `npm run db:migrate`.
 *
 * 스키마 뒤에 **수비군 줄이 없는 계정을 채운다** (2026-10-27, `defenses`) — 그 표는 계정을 쓸 때마다 맞춰지는데,
 * 표가 생기기 전부터 있던 계정은 다음에 무언가 바뀔 때까지 줄이 없다. 줄이 이미 있는 계정은 건드리지 않으므로
 * 다시 돌려도 안전하다.
 *
 * 그 뒤 **표의 전투력을 지금 계수로 다시 잰다** (2026-11-11, `remeasureDefensePower`) — 계수를 다시 재도 수비군이 그대로인
 * 계정은 줄이 안 바뀌어 옛 값이 남는다. 야전 목록의 공격대 전투력(`attack_power`, 2026-12-17)도 같은 까닭으로 함께 맞춘다.
 * 순위 점수(`rank_scores`, 2026-12-17)도 여기서 채운다 — 도시화 가중치 · 컬렉션 점수를 고쳤을 때도 돌린다. 그래서 `SQUAD_POWER_MODEL`을 고쳤으면 개발 · 운영 모두 이 명령을 돌린다.
 */
import { readFileSync } from 'node:fs';
import { Pool } from 'pg';
import { migrateProfile } from '@samchess/meta';
import { refreshAttackPower } from '../packages/server-api/src/attackPower.ts';
import { dbConnection } from '../packages/server-api/src/dbOptions.ts';
import { refreshRankScores } from '../packages/server-api/src/rankScores.ts';
import { remeasureDefensePower, syncDefenses } from '../packages/server-api/src/defenses.ts';

const connectionString = process.env['SUPABASE_DB_URL'];
if (!connectionString) throw new Error('SUPABASE_DB_URL이 없다 — .env를 확인할 것');

const sql = readFileSync(new URL('../packages/server-api/sql/schema.sql', import.meta.url), 'utf8');

const pool = new Pool(dbConnection(connectionString));
await pool.query(sql);
console.log('✓ 스키마 적용 완료');

const missing = (await pool.query<{ uid: string; data: unknown }>(
  'select uid, data from profiles where uid not in (select uid from defenses)')).rows;
let filled = 0;
for (const row of missing) {
  const profile = migrateProfile(row.data);
  if (!profile) continue;
  const client = await pool.connect();
  try {
    await client.query('begin');
    await syncDefenses(client, row.uid, null, profile, { force: true });
    await client.query('commit');
    filled += 1;
  } catch (e) {
    await client.query('rollback').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}
const rows = (await pool.query<{ n: string }>('select count(*) as n from defenses')).rows[0]!.n;
console.log(`✓ 수비군 줄 — 줄이 없던 계정 ${missing.length}개를 훑어 ${filled}개 맞춤 · 표에 ${rows}줄`);
const power = await remeasureDefensePower(pool);
console.log(`✓ 수비군 전투력 — ${power.scanned}줄을 지금 계수로 재어 ${power.fixed}줄 고침`);
const attack = await refreshAttackPower(pool);
console.log(`✓ 공격대 전투력 — 계정 ${attack.scanned}개를 재어 ${attack.fixed}줄 맞춤`);
const ranks = await refreshRankScores(pool);
console.log(`✓ 순위 점수 — 계정 ${ranks.scanned}개를 재어 ${ranks.fixed}줄 맞춤`);
await pool.end();
