/**
 * 계정 삭제 스모크 (2027-01-02) — 진짜 Supabase Auth · 진짜 Postgres + 가짜 결제사. 게임 API는 제 안에서 띄운다.
 *
 *   npm run smoke:erase
 *
 * 본인만 · 확인 글자 · 사람과 하는 판 · 결제 중 · 방금 결제됨 · 운영 계정이면 안 지워지는가, 지우면 계정이 사라지고 결제 기록과 감사 줄은 남는가,
 * 같은 요청 둘이 동시에 와도 감사 줄이 하나인가, 그리고 **90일이 지난 사본만** 비워지는가(감사 줄의 날짜를 뒤로 밀어 본다).
 * 끝나면 만든 계정 · 주문 · 감사 줄을 지운다.
 */
import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import Fastify from 'fastify';
import { ERASED_COPY_DAYS, LEGAL_VERSIONS, createProfile } from '@samchess/meta';
import type { PlayerProfile } from '@samchess/meta';
import { refuseProduction } from './devOnly.ts';
import { pool } from '../packages/server-api/src/db.ts';
import { SELF_LABEL, erasedCopies, lastPurge, purgeErasedCopies } from '../packages/server-api/src/accountErase.ts';
import { deleteAccount, listAudit } from '../packages/server-api/src/admin/store.ts';
import { saveProfileTrusted } from '../packages/server-api/src/profileStore.ts';
import { registerRoutes } from '../packages/server-api/src/routes.ts';
import { attachRequestContext } from '../packages/server-api/src/requestContext.ts';
import { useProvider } from '../packages/server-api/src/pay/config.ts';
import { fakeProvider } from '../packages/server-api/src/pay/fake.ts';

refuseProduction('smoke:erase');

const URL_ = process.env['SUPABASE_URL']!;
const ANON = process.env['SUPABASE_ANON_KEY']!;
const SECRET = process.env['SUPABASE_SECRET_KEY']!;
const ok = (m: string): void => console.log(`✓ ${m}`);

const uids: string[] = [];
const mails: string[] = [];
interface User { uid: string; email: string; token: string }
async function makeUser(name: string): Promise<User> {
  const email = `smoke-erase-${randomUUID()}@samchess.test`;
  const password = randomUUID();
  const c = await fetch(`${URL_}/auth/v1/admin/users`, {
    method: 'POST', headers: { apikey: SECRET, Authorization: `Bearer ${SECRET}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, email_confirm: true }),
  });
  if (!c.ok) throw new Error(`계정 생성 실패 — ${c.status} ${await c.text()}`);
  const uid = ((await c.json()) as { id: string }).id;
  uids.push(uid);
  const l = await fetch(`${URL_}/auth/v1/token?grant_type=password`, {
    method: 'POST', headers: { apikey: ANON, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }),
  });
  if (!l.ok) throw new Error(`로그인 실패 — ${l.status}`);
  await saveProfileTrusted(uid, createProfile(`${name}${randomUUID().slice(0, 5)}`, 7));
  return { uid, email, token: ((await l.json()) as { access_token: string }).access_token };
}

const fake = fakeProvider();
useProvider(fake);
const app = Fastify();
attachRequestContext(app);
registerRoutes(app);
await app.ready();

async function post(url: string, token: string | null, body: object): Promise<{ status: number; body: Record<string, unknown> }> {
  const r = await app.inject({ method: 'POST', url, payload: body, headers: token ? { authorization: `Bearer ${token}` } : {} });
  return { status: r.statusCode, body: r.json() as Record<string, unknown> };
}
const erase = (u: User, confirm = u.email) => post('/account/delete', u.token, { confirm });
const exists = async (uid: string): Promise<boolean> => (await pool.query('select 1 from auth.users where id = $1', [uid])).rowCount === 1;
const refused = async (u: User, code: string, status = 409): Promise<void> => {
  const r = await erase(u);
  assert.deepEqual([r.status, r.body['code']], [status, code]);
  assert.ok(await exists(u.uid), `${code}인데 계정이 지워졌다`);
};
const order = async (u: User): Promise<string> => {
  const r = await post('/pay/order', u.token, { product: goldId, consent: LEGAL_VERSIONS.purchase });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body['orderId'] as string;
};
const goldId = ((await app.inject({ method: 'GET', url: '/pay/config' })).json() as { products: string[] }).products.find((p) => p.startsWith('gold'))!;

try {
  const [fighter, payer, twice, staff, other] = await Promise.all(['싸움', '결제', '두번', '운영', '상대'].map(makeUser)) as [User, User, User, User, User];

  // ── 못 지우는 때 ──
  assert.equal((await post('/account/delete', null, { confirm: fighter.email })).status, 401);
  const wrong = await erase(fighter, other.email);
  assert.deepEqual([wrong.status, wrong.body['code']], [400, 'account.confirm']);
  assert.ok(await exists(fighter.uid) && await exists(other.uid));
  ok('로그인 없이는 401 · 남의 이메일을 적으면 400, 둘 다 그대로');

  await pool.query(`update auth.users set raw_app_meta_data = raw_app_meta_data || '{"role":"cs"}' where id = $1`, [staff.uid]);
  await refused(staff, 'account.staff');
  ok('운영 계정은 여기서 못 지운다');

  const war = (await pool.query<{ id: string }>(
    `insert into wars (attacker, defender, status, data, created_at) values ($1, $2, 'sent', '{}', now()) returning id`, [other.uid, fighter.uid])).rows[0]!.id;
  await refused(fighter, 'account.fighting');
  await pool.query(`update wars set status = 'started', ended_at = now() where id = $1`, [war]);
  await pool.query(`insert into war_fees (war_id, side, uid, officers) values ($1, 'P1', $2, '[]')`, [war, other.uid]);
  await refused(fighter, 'account.fighting');
  await pool.query(`update war_fees set settled_at = now(), how = 'result' where war_id = $1`, [war]);
  const room = (at: number) => pool.query(
    `update profiles set data = jsonb_set(data, '{jungwon}', $2::jsonb) where uid = $1`, [fighter.uid, JSON.stringify({ arena: [{ match: 'm', at }] })]);
  await room(Date.now());
  await refused(fighter, 'account.fighting');
  await room(Date.now() - 4 * 60 * 60_000);   // 사라진 방 — 막지 않는다
  ok('걸린 선전포고 · 싸우는 선전포고 · 중원의 방이 있으면 못 지운다');

  // ── 결제 ──
  const paid = await order(payer);
  assert.ok(fake.pay(paid), '가짜 결제가 안 됐다');
  const before = await pool.query<{ g: number }>(`select (data->>'gold')::int as g from profiles where uid = $1`, [payer.uid]);
  await refused(payer, 'account.justPaid');
  const after = await pool.query<{ g: number }>(`select (data->>'gold')::int as g from profiles where uid = $1`, [payer.uid]);
  assert.ok(after.rows[0]!.g > before.rows[0]!.g, '결제된 금화가 안 들어왔다');
  const left = await order(payer);
  useProvider(null as never);
  await refused(payer, 'account.paying');
  useProvider(fake);
  ok('방금 결제됐으면 지급하고 한 번 멈춘다 · 결제창을 못 닫으면 못 지운다');

  // ── 지운다 ── 계정 밖의 표에 줄을 심는다 — 사본에 그대로 담겨야 한다
  const SEED = '9007199254740993';   // 2^53 + 1 — JS 숫자로 지나가면 뭉개진다
  await pool.query(`insert into ruins_scores (uid, stage, score, officer, level) values ($1, 'smoke', 321, 'x', 3)`, [payer.uid]);
  const log = async (defender: string, attacker: string): Promise<string> => (await pool.query<{ id: string }>(
    `insert into defense_log (defender_id, attacker_id, attacker_city, seed, winner, reason, attacker_power, defender_power, defender_squad, replay, attacker_size)
     values ($1, $2, '스모크', $3, 'P2', 'settled', 1, 1, 'def', '{}', 3) returning id`, [defender, attacker, SEED])).rows[0]!.id;
  const [defended, attacked] = [await log(payer.uid, other.uid), await log(other.uid, payer.uid)];
  const ledgerRows = (await pool.query('select 1 from account_ledger where uid = $1', [payer.uid])).rowCount!;
  assert.ok(ledgerRows > 0, '장부 줄이 없으면 이 검사는 아무것도 안 본다');
  assert.deepEqual((await erase(payer)).body, { ok: true });
  assert.ok(!await exists(payer.uid));
  const orders = (await pool.query<{ order_id: string; status: string; fail_code: string | null }>(
    'select order_id, status, fail_code from payment_orders where uid = $1 order by created_at', [payer.uid])).rows;
  assert.deepEqual(orders.map((o) => [o.order_id, o.status, o.fail_code]), [[paid, 'granted', null], [left, 'failed', 'closed']]);
  assert.equal((await erase(payer)).status, 401, '지운 계정의 토큰이 아직 통한다');
  const row = (await listAudit({ targetUid: payer.uid, limit: 5 }))[0]!;
  assert.deepEqual([row.action, row.adminRole, row.adminEmail, (row.params as { email: string }).email], ['account.delete', 'self', SELF_LABEL, payer.email]);
  assert.ok((row.before as { profile: PlayerProfile }).profile.cityName.startsWith('결제'));
  assert.equal((await pool.query('select 1 from profiles where uid = $1', [payer.uid])).rowCount, 0);
  const kept = (await pool.query<{ score: string; ledger: number; log: string; seed: string; attacked: string }>(
    `select r.records->'ruins_scores'->0->>'score' as score, jsonb_array_length(r.records->'account_ledger') as ledger,
            (select string_agg(d.id::text, ',') from jsonb_populate_recordset(null::defense_log, r.records->'defense_log') d) as log,
            (select min(d.seed)::text from jsonb_populate_recordset(null::defense_log, r.records->'defense_log') d) as seed,
            r.records->'attacked'->>0 as attacked
       from erased_records r where r.audit_id = $1`, [row.id])).rows[0];
  assert.deepEqual(kept, { score: '321', ledger: ledgerRows, log: defended, seed: SEED, attacked });
  ok('계정 밖의 기록(옛 전장 점수 · 방어 기록 · 장부 · 내가 공격한 기록의 번호)이 사본에 그대로 담겼다');
  ok('지우면 계정 · 도시가 사라지고, 결제 기록과 감사 줄(자격 self)은 남는다 · 열어 둔 결제창은 닫힌다');

  assert.deepEqual((await erase(fighter)).body, { ok: true });
  const both = await Promise.all([erase(twice), erase(twice)]);
  assert.equal(both.filter((r) => r.status === 200).length, 1, JSON.stringify(both));
  assert.equal((await listAudit({ targetUid: twice.uid, limit: 5 })).length, 1);
  ok('동시에 두 번 눌러도 한 번 · 감사 줄 하나');

  // ── 90일 ── payer는 91일 전, twice는 89일 전에 지운 것으로 민다
  await pool.query(
    `insert into admin_audit_log (admin_uid, admin_email, target_uid, action, params, reason, before, after)
     values ($1, 'smoke@samchess.test', $2, 'adjust.gold', '{"delta":5}', '스모크', '{"gold":1}', '{"gold":6}')`, [staff.uid, payer.uid]);
  await pool.query(`update admin_audit_log set at = now() - make_interval(days => $2) where target_uid = $1`, [payer.uid, ERASED_COPY_DAYS + 1]);
  await pool.query(`update admin_audit_log set at = now() - make_interval(days => $2) where target_uid = $1`, [twice.uid, ERASED_COPY_DAYS - 1]);
  // 우편 — 전체 우편은 회수된 것으로 넣는다(다른 계정에 안 보이게)
  const mail = async (target: string | null): Promise<string> => {
    const id = (await pool.query<{ id: string }>(
      `insert into mail (expires_at, target_uid, title, body, sent_by, revoked_at)
       values (now() + interval '30 days', $1, '{"ko":"스모크"}', '{"ko":"스모크"}', 'smoke', now()) returning id`, [target])).rows[0]!.id;
    mails.push(id);
    return id;
  };
  const mailLeft = async (...ids: string[]): Promise<string[]> =>
    (await pool.query<{ id: string }>('select id from mail where id = any($1::bigint[]) order by id', [ids])).rows.map((m) => m.id);
  const [oldMail, youngMail, liveMail, allMail] = [await mail(payer.uid), await mail(twice.uid), await mail(other.uid), await mail(null)];
  const had = (await erasedCopies()).count;
  const purged = await purgeErasedCopies();
  assert.equal(purged, 1, `비운 계정 ${purged} — 기한이 지난 것은 하나여야 한다`);
  const old = await listAudit({ targetUid: payer.uid, limit: 5 });
  assert.equal(old.length, 2, '감사 줄 자체가 사라졌다');
  for (const r of old) assert.deepEqual([r.before, r.after], [null, null]);
  assert.ok(!JSON.stringify(old).includes(payer.email), '이메일이 남았다');
  const recordsOf = async (uid: string): Promise<number> => (await pool.query(
    'select 1 from erased_records r join admin_audit_log l on l.id = r.audit_id where l.target_uid = $1', [uid])).rowCount!;
  assert.deepEqual([await recordsOf(payer.uid), await recordsOf(twice.uid)], [0, 1], '기록 사본 — 91일 된 것만 사라져야 한다');
  assert.ok((old.find((r) => r.action === 'account.delete')!.params as { purgedAt?: string }).purgedAt);
  assert.equal((old.find((r) => r.action === 'adjust.gold')!.params as { delta: number }).delta, 5);
  const young = (await listAudit({ targetUid: twice.uid, limit: 5 }))[0]!;
  assert.ok((young.before as { email: string }).email === twice.email, '89일 된 사본이 벌써 비었다');
  assert.equal((await erasedCopies()).count, had - 1);
  assert.deepEqual(await mailLeft(oldMail, youngMail, liveMail, allMail), [youngMail, liveMail, allMail], '개인 우편 — 91일 된 계정 것만 사라져야 한다');
  // 이미 비운 계정에 남은(또는 늦게 온) 우편 · 관리자가 지운 계정
  const byAdmin = randomUUID();
  uids.push(byAdmin);
  await pool.query(
    `insert into admin_audit_log (at, admin_uid, admin_email, admin_role, target_uid, action, params, reason)
     values (now() - make_interval(days => $3), $1, 'smoke@samchess.test', 'admin', $2, 'account.delete', '{"purgedAt":"2026-01-01T00:00:00Z"}', '스모크')`,
    [staff.uid, byAdmin, ERASED_COPY_DAYS + 1]);
  const late = [await mail(payer.uid), await mail(byAdmin)];
  await pool.query(
    `insert into admin_audit_log (admin_uid, admin_email, target_uid, action, params, reason)
     values ($1, 'smoke@samchess.test', $2, 'mail.send', '{"mailId":1,"title":{"ko":"제목"},"body":{"ko":"본문"},"rewards":[]}', '스모크')`, [staff.uid, payer.uid]);
  assert.equal(await purgeErasedCopies(), 0, '두 번째에 또 비웠다');
  assert.deepEqual(await mailLeft(...late), [], '이미 비운 계정의 우편이 남았다');
  const sent = (await listAudit({ targetUid: payer.uid, limit: 5 })).find((r) => r.action === 'mail.send')!;
  assert.deepEqual(sent.params, { mailId: 1, rewards: [] }, '감사 줄에 우편의 글이 남았다');
  const run = await lastPurge();
  assert.ok(run?.okAt && run.error === null && Date.now() - Date.parse(run.okAt) < 60_000);
  ok('91일 된 사본만 비운다(줄은 남는다) · 89일 된 것은 그대로 · 마지막 실행이 적힌다');
  ok('개인 우편도 그때 지운다(본인 · 관리자가 지운 계정 · 이미 비운 계정) · 89일 된 계정 · 다른 계정 · 전체 우편은 그대로');
  // ── 관리자가 지워도 같은 사본 ──
  const del = await deleteAccount(other.uid, { uid: staff.uid, email: staff.email, role: 'admin' }, '스모크', { confirm: other.email });
  assert.ok(del.ok, JSON.stringify(del));
  assert.equal(await recordsOf(other.uid), 1);
  ok('관리자가 지운 계정도 기록 사본이 남는다');
  console.log('\n계정 삭제 스모크 통과');
} finally {
  await pool.query('delete from mail where id = any($1::bigint[])', [mails]);
  await pool.query('delete from payment_events where order_id in (select order_id from payment_orders where uid = any($1::uuid[]))', [uids]);
  await pool.query('delete from payment_orders where uid = any($1::uuid[])', [uids]);
  await pool.query('delete from admin_audit_log where target_uid = any($1::uuid[])', [uids]);
  await pool.query('delete from auth.users where id = any($1::uuid[])', [uids]);
  await app.close();
  await pool.end();
}
