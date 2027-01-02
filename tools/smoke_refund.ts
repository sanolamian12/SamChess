/**
 * 환불 · 지불 거절 스모크 — **진짜 Supabase Auth · 진짜 Postgres** + 가짜 결제사 (2027-01-02, 수익 모델 ③-3).
 *
 *   npm run db:migrate && npm run smoke:refund
 *
 * 핵심은 **같은 되돌림을 두 번 거두지 않는가**다 — 환불 웹훅 셋을 동시에 보내 금화가 한 번만 줄어드는지 본다. 그 밖에:
 * 강제 환불은 남은 만큼만 · 부분 환불은 그대로 · 은행의 문의는 안 센다 · 지불 거절의 판정(둘이 「까닭 없음」이면 결제만 막힘 · 알리는 우편 · 14일 뒤 빚 →
 * 다음 금화가 메우기 → 판정을 바꾸거나 이기면 되돌림) · 관리자 환불(안 쓴 만큼 비례 · 14일이 지난 까닭 · 다 썼으면 거절 · 예외는 빚 없이 · 결제사가 거절하면 되돌림) · 녹봉 우편 회수 · 패키지 장수 · 놓친 웹훅 맞추기 ·
 * 약관 동의 · 구매 동의. **끝나면 계정 · 주문 · 기록을 지운다.**
 */
import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import Fastify from 'fastify';
import { LEGAL_VERSIONS, createProfile, packOfficers, productById } from '@samchess/meta';
import type { PlayerProfile } from '@samchess/meta';
import { refuseProduction } from './devOnly.ts';
import { pool } from '../packages/server-api/src/db.ts';
import { mutateProfile, saveProfileTrusted } from '../packages/server-api/src/profileStore.ts';
import { registerRoutes } from '../packages/server-api/src/routes.ts';
import { attachRequestContext, withContext } from '../packages/server-api/src/requestContext.ts';
import { useProvider } from '../packages/server-api/src/pay/config.ts';
import { reconcile } from '../packages/server-api/src/pay/reconcile.ts';
import { syncReversal } from '../packages/server-api/src/pay/reverse.ts';
import { FAKE_WEBHOOK_SECRET, fakePaymentId, fakeProvider } from '../packages/server-api/src/pay/fake.ts';
import { signStripePayload } from '../packages/server-api/src/pay/stripe.ts';
import { debt, judge, listPayments, readPayment, refundPayment, unblockPay } from '../packages/server-api/src/admin/payments.ts';

refuseProduction('smoke:refund');
const SUPABASE_URL = process.env['SUPABASE_URL']!;
const ANON = process.env['SUPABASE_ANON_KEY']!;
const SECRET = process.env['SUPABASE_SECRET_KEY']!;
const adminHeaders = { apikey: SECRET, Authorization: `Bearer ${SECRET}`, 'Content-Type': 'application/json' };
const ok = (msg: string): void => console.log(`✓ ${msg}`);

const made: string[] = [];
async function makeUser(prefix = 'smoke-refund'): Promise<{ uid: string; token: string }> {
  const email = `${prefix}-${randomUUID()}@samchess.test`;
  const password = randomUUID();
  const c = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, { method: 'POST', headers: adminHeaders, body: JSON.stringify({ email, password, email_confirm: true }) });
  if (!c.ok) throw new Error(`계정 생성 실패 — ${c.status} ${await c.text()}`);
  const uid = ((await c.json()) as { id: string }).id;
  made.push(uid);
  const l = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST', headers: { apikey: ANON, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }),
  });
  return { uid, token: ((await l.json()) as { access_token: string }).access_token };
}
type User = Awaited<ReturnType<typeof makeUser>>;

const fake = fakeProvider();
useProvider(fake);
const app = Fastify();
attachRequestContext(app);
registerRoutes(app);
await app.ready();

async function call(method: 'GET' | 'POST', url: string, token: string | null, body?: object) {
  const r = await app.inject({ method, url, ...(body ? { payload: body } : {}), headers: token ? { authorization: `Bearer ${token}` } : {} });
  return { status: r.statusCode, body: r.json() as Record<string, unknown> };
}
/** 결제사가 보낸 환불 · 지불 거절 사건 — 몸통은 결제 번호만 쓰인다 */
const webhook = (orderId: string, type: string, eventId = `evt_${randomUUID()}`) => {
  const raw = JSON.stringify({ id: eventId, type, data: { object: { id: 'x', object: 'x', payment_intent: fakePaymentId(orderId) } } });
  return app.inject({
    method: 'POST', url: '/pay/webhook/fake', payload: raw,
    headers: { 'content-type': 'application/json', 'stripe-signature': signStripePayload(raw, FAKE_WEBHOOK_SECRET, Date.now()) },
  });
};
const city = (uid: string): Promise<unknown> => saveProfileTrusted(uid, createProfile(`스모크환불${randomUUID().slice(0, 6)}`, 21));
const profileOf = async (uid: string): Promise<PlayerProfile> => (await pool.query<{ data: PlayerProfile }>('select data from profiles where uid = $1', [uid])).rows[0]!.data;
const edit = (uid: string, fn: (p: PlayerProfile) => PlayerProfile): Promise<null> =>
  withContext('POST /dev/grant', () => mutateProfile(uid, (p) => ({ next: fn(p!), value: null })));
const row = async (id: string) => (await pool.query<{ status: string; refund_mode: string | null; refunded_aud: string | null; aud: string | null; consent_version: string | null; refunded_amount: string | null }>(
  'select status, refund_mode, refunded_aud, aud, consent_version, refunded_amount from payment_orders where order_id = $1', [id])).rows[0]!;
const openDisputeAnomalies = async (uid: string): Promise<number> =>
  (await pool.query(`select 1 from anomalies where uid = $1 and kind = 'dispute' and status = 'open'`, [uid])).rowCount!;

async function buy(u: User, product: string): Promise<string> {
  const o = await call('POST', '/pay/order', u.token, { product, consent: LEGAL_VERSIONS.purchase });
  assert.equal(o.status, 200, JSON.stringify(o.body));
  const id = o.body['orderId'] as string;
  fake.pay(id);
  const c = await call('POST', '/pay/confirm', u.token, { order: id });
  assert.equal(c.body['status'], 'granted', JSON.stringify(c.body));
  return id;
}
const GOLD = productById('gold130')!;
const staff = { uid: randomUUID(), email: 'smoke-staff@samchess.test', role: 'admin' as const };

async function goldAndDebt(): Promise<void> {
  const u = await makeUser();
  await city(u.uid);
  const gold0 = (await profileOf(u.uid)).gold;
  const no = await call('POST', '/pay/order', u.token, { product: 'gold130' });
  assert.deepEqual([no.status, no.body['code']], [400, 'legal.stale'], '동의 없이는 주문을 안 만든다');
  const id = await buy(u, 'gold130');
  assert.equal((await row(id)).consent_version, LEGAL_VERSIONS.purchase);

  fake.setRefunded(id, 50);
  await webhook(id, 'refund.created');
  assert.deepEqual([(await row(id)).status, Number((await row(id)).refunded_amount), (await profileOf(u.uid)).gold], ['granted', 50, gold0 + GOLD.gold]);
  ok('구매 동의 없이는 주문이 안 되고, 부분 환불은 금액만 적는다');

  await edit(u.uid, (p) => ({ ...p, gold: 5 }));
  fake.setRefunded(id, GOLD.price.amount);
  const rs = await Promise.all([webhook(id, 'refund.created'), webhook(id, 'charge.refunded'), webhook(id, 'refund.updated')]);
  assert.deepEqual(rs.map((r) => r.statusCode), [200, 200, 200]);
  const r = await row(id);
  assert.deepEqual([r.status, r.refund_mode, r.refunded_aud], ['refunded', null, r.aud]);
  assert.equal((await profileOf(u.uid)).gold, 0, '남은 만큼만 거둔다 — 빚은 없다');
  const line = (await pool.query<{ source: string; ref: string; unexpected: string[] | null }>(
    `select source, ref, unexpected from account_ledger where uid = $1 and phase = 'action' order by id desc limit 1`, [u.uid])).rows[0]!;
  assert.deepEqual([line.source, line.ref, line.unexpected], ['POST /pay/webhook/:provider', `pay:${id}`, null]);
  assert.equal((await call('POST', '/pay/confirm', u.token, { order: id })).body['status'], 'failed', '환불된 주문은 다시 지급되지 않는다');
  ok('환불 웹훅 셋이 동시에 와도 남은 만큼만 한 번 거둔다(빚 없음) · 장부에 징후 없음');

  await edit(u.uid, (p) => ({ ...p, gold: p.gold + 10 }));
  fake.setRefunded(id, 0);
  await webhook(id, 'refund.failed');
  assert.deepEqual([(await row(id)).status, (await profileOf(u.uid)).gold], ['granted', 15]);
  ok('환불이 실패하면 거둔 그대로 돌려준다');
}

async function disputes(): Promise<void> {
  const u = await makeUser();
  await city(u.uid);
  const [a, b] = [await buy(u, 'gold130'), await buy(u, 'gold130')];
  const full = (await profileOf(u.uid)).gold;
  const can = async () => (await call('POST', '/pay/order', u.token, { product: 'gold130', consent: LEGAL_VERSIONS.purchase })).body['code'];
  fake.setDispute(a, 'dp_q', 'warning_needs_response');
  await webhook(a, 'charge.dispute.created');
  assert.deepEqual([(await row(a)).status, (await profileOf(u.uid)).gold], ['granted', full], '은행의 문의는 안 거둔다');
  fake.setDispute(a, 'dp_a', 'needs_response');
  await webhook(a, 'charge.dispute.created');
  assert.deepEqual([(await row(a)).status, (await profileOf(u.uid)).gold, await can()], ['refunded', full - GOLD.gold, undefined], '하나는 안 막는다');
  await edit(u.uid, (p) => ({ ...p, gold: 5 }));
  fake.setDispute(b, 'dp_b', 'needs_response');
  await Promise.all([webhook(b, 'charge.dispute.created'), webhook(b, 'charge.dispute.funds_withdrawn')]);
  assert.deepEqual([await can(), (await profileOf(u.uid)).gold, await openDisputeAnomalies(u.uid)], [undefined, 0, 1], '판정 전에는 빚도 막힘도 없다');
  ok('은행의 문의는 안 센다 · 판정 전의 지불 거절은 남은 만큼만 거두고, 판정하라는 징후 하나');

  const verdict = async (id: string, v: 'justified' | 'unjustified') => (await judge(id, v, staff, '스모크')).result;
  const notices = async () => (await pool.query(`select 1 from mail where target_uid = $1 and sent_by = 'pay:notice'`, [u.uid])).rowCount;
  assert.deepEqual([await verdict('dp_a', 'justified'), await verdict('dp_b', 'unjustified'), await can(), await notices()], ['ok', 'ok', undefined, 1]);
  assert.deepEqual((await Promise.all([verdict('dp_a', 'unjustified'), verdict('dp_a', 'unjustified')])).filter((r) => r === 'ok').length, 1, '동시에 둘이 판정해도 한 번');
  assert.deepEqual([await can(), await notices()], ['pay.blocked', 2]);
  assert.equal((await call('GET', '/profile', u.token)).status, 200, '게임은 그대로');
  ok('「정당한 까닭이 없다」가 둘이면 결제만 막히고, 판정마다 알리는 우편이 한 통');

  assert.equal((await debt('dp_b', staff, '스모크')).kind, 'early');
  const later = Date.now() + 15 * 86_400_000;
  const two = await Promise.all([debt('dp_b', staff, '스모크', later), debt('dp_b', staff, '스모크', later)]);
  assert.equal(two.filter((r) => r.kind === 'ok').length, 1, JSON.stringify(two));
  assert.equal((await profileOf(u.uid)).gold, 5 - GOLD.gold);
  await edit(u.uid, (p) => ({ ...p, gold: p.gold + 10 }));
  assert.equal((await profileOf(u.uid)).gold, 15 - GOLD.gold, '저장을 지나도 빚이 남고 얻은 금화가 메운다');
  assert.notEqual((await call('POST', '/market/gacha', u.token, { count: 1 })).status, 200, '빚이 있으면 금화를 못 쓴다');
  assert.equal((await debt('dp_a', staff, '스모크', later)).kind, 'nothing', '모두 거둔 주문에는 남길 빚이 없다');
  ok('알린 뒤 14일 전에는 빚을 못 남긴다 · 지나면 모자란 만큼 한 번만 · 얻는 금화가 메우고 그동안 못 쓴다');

  assert.equal(await verdict('dp_b', 'justified'), 'ok');
  assert.deepEqual([(await profileOf(u.uid)).gold, (await profileOf(u.uid)).payDebt, await can()], [10, undefined, undefined], '판정을 바꾸면 빚과 막힘이 풀린다');
  await verdict('dp_b', 'unjustified');
  await debt('dp_b', staff, '스모크', later);
  fake.setDispute(b, 'dp_b', 'won');
  await webhook(b, 'charge.dispute.closed');
  assert.deepEqual([(await row(b)).status, (await profileOf(u.uid)).gold, (await profileOf(u.uid)).payDebt, await can()], ['granted', 15, undefined, undefined]);
  assert.equal(await verdict('dp_b', 'justified'), 'closed');
  ok('판정을 바꾸면 빚과 막힘이 풀리고, 이기면 거둔 것과 빚을 모두 돌려준다');

  fake.setDispute(b, 'dp_b2', 'lost');
  await webhook(b, 'charge.dispute.closed');
  await verdict('dp_b2', 'unjustified');
  assert.equal(await can(), 'pay.blocked');
  assert.equal(await unblockPay(u.uid, staff, '스모크'), 2);
  assert.equal(await can(), undefined);
  await webhook(b, 'charge.dispute.updated');
  assert.equal(await can(), undefined, '풀어 준 것은 다시 물어도 안 센다');
  ok('관리자가 풀면 지난 것은 더 안 센다');
}

async function byAdmin(): Promise<void> {
  const u = await makeUser();
  await city(u.uid);
  const gold0 = (await profileOf(u.uid)).gold;
  const unused = { kind: 'unused' } as const;
  const id = await buy(u, 'gold130');
  assert.equal((await readPayment(id))!.check!.ok, true);
  fake.refuseRefund = true;
  assert.equal((await refundPayment(id, staff, unused, '스모크')).kind, 'refused');
  fake.refuseRefund = false;
  assert.deepEqual([(await row(id)).status, (await profileOf(u.uid)).gold], ['granted', gold0 + GOLD.gold], '결제사가 거절하면 되돌린다');
  const two = await Promise.all([refundPayment(id, staff, unused, '스모크'), refundPayment(id, staff, unused, '스모크')]);
  assert.deepEqual(two.map((r) => r.kind).sort(), ['already', 'refunded']);
  await webhook(id, 'refund.created');
  assert.deepEqual([(await row(id)).status, (await row(id)).refund_mode, (await profileOf(u.uid)).gold], ['refunded', 'unused', gold0], '뒤따른 웹훅이 또 거두지 않는다');
  const audit = await pool.query(`select 1 from admin_audit_log where target_uid = $1 and action = 'pay.refund'`, [u.uid]);
  assert.equal(audit.rowCount, 2, '거절된 것과 된 것');
  ok('관리자 환불 — 동시에 둘이어도 한 번 · 결제사가 거절하면 되돌림 · 감사 로그');

  const id2 = await buy(u, 'gold130');
  await edit(u.uid, (p) => ({ ...p, gold: GOLD.gold / 2 }));
  assert.equal((await readPayment(id2))!.check!.share, 0.5);
  assert.equal((await refundPayment(id2, staff, unused, '스모크')).kind, 'refunded');
  const half = Math.round(GOLD.price.amount / 2);
  await webhook(id2, 'refund.created');
  const h = await row(id2);
  assert.deepEqual([h.status, Number(h.refunded_amount), Number(h.refunded_aud), (await profileOf(u.uid)).gold], ['refunded', half, Math.round(Number(h.aud) / 2), 0]);
  assert.equal(await syncReversal(id2, fake, Date.now() + 11 * 60_000), 'same', '일부만 나간 환불이 끝난 환불로 남는다');
  ok('조금 쓴 금화는 남은 만큼 비례해서 돌려주고, 맞추기가 되살리지 않는다');
  fake.setRefunded(id2, 0);
  assert.equal(await syncReversal(id2, fake, Date.now() + 11 * 60_000), 'restored');

  await pool.query(`update payment_orders set granted_at = now() - interval '40 days' where order_id = $1`, [id2]);
  const late = await refundPayment(id2, staff, unused, '스모크');
  assert.ok(late.kind === 'blocked' && late.check.blocks.join() === 'late');
  assert.equal((await refundPayment(id2, staff, { kind: 'unused', cause: 'closing' }, '스모크')).kind, 'refunded');
  assert.equal(Number((await pool.query('select refund_share from payment_orders where order_id = $1', [id2])).rows[0].refund_share), 0.5);
  fake.setRefunded(id2, 0);
  await syncReversal(id2, fake, Date.now() + 11 * 60_000);
  ok('14일이 지나면 안 되고, 게임 종료 같은 까닭이면 안 쓴 만큼 된다');

  await edit(u.uid, (p) => ({ ...p, gold: 0 }));
  const no = await refundPayment(id2, staff, unused, '스모크');
  assert.ok(no.kind === 'blocked' && no.check.blocks.includes('goldSpent'));
  await edit(u.uid, (p) => ({ ...p, gold: 7 }));
  assert.equal((await refundPayment(id2, staff, { kind: 'exception', cause: 'notMine' }, '스모크')).kind, 'refunded');
  assert.equal((await profileOf(u.uid)).gold, 0, '예외는 빚 없이 남은 만큼만');
  ok('다 썼으면 안 쓴 환불이 거절되고, 예외 환불은 빚을 안 남긴다');

  // 답을 못 받은 환불 — 방금이면 기다리고, 10분이 지나도 결제사에 환불이 없으면 되돌린다
  fake.setRefunded(id2, 0);
  assert.equal(await syncReversal(id2, fake), 'waiting');
  assert.equal(await syncReversal(id2, fake, Date.now() + 11 * 60_000), 'restored');
  assert.equal((await profileOf(u.uid)).gold, 7);
  const list = await listPayments({ q: id2, test: true }, true);
  assert.deepEqual([list.rows.length, list.rows[0]!.orderId, (list.months?.length ?? 0) > 0], [1, id2, true]);
  ok('결제사에 환불이 없으면 10분 뒤 되돌린다 · 주문 찾기 · 달마다의 매출');
}

async function stipendAndPack(): Promise<void> {
  const u = await makeUser();
  await city(u.uid);
  const gold0 = (await profileOf(u.uid)).gold;
  const id = await buy(u, 'stipend30');
  await pool.query(`update profiles set data = jsonb_set(data, '{stipend,goldDay}', '"2020-01-01"') where uid = $1`, [u.uid]);
  await pool.query(
    `insert into mail (sent_at, expires_at, target_uid, title, body, rewards, sent_by)
     select now(), now() + interval '7 days', $1, '{"ko":"ㄱ"}', '{"ko":"ㄴ"}', '[{"kind":"gold","delta":3}]', 'daily:stipend' from generate_series(1, 2)`, [u.uid]);
  const mails = (await pool.query<{ id: string }>(`select id from mail where target_uid = $1 and sent_by = 'daily:stipend' order by id`, [u.uid])).rows;
  assert.equal((await call('POST', `/mail/${mails[0]!.id}/claim`, u.token, {})).status, 200);
  const r = await refundPayment(id, staff, { kind: 'unused' }, '스모크');
  assert.equal(r.kind, 'refunded', JSON.stringify(r));
  const p = await profileOf(u.uid);
  assert.equal(p.gold, gold0, '산 순간의 금화와 받은 매일 금화');
  assert.ok(p.stipend!.until <= Date.now());
  assert.equal((await call('POST', `/mail/${mails[1]!.id}/claim`, u.token, {})).status, 404, '안 받은 매일 금화는 회수됐다');
  ok('녹봉 — 받은 금화 · 남은 날 · 안 받은 우편까지 거둔다');

  const pack = await buy(u, 'packHahu');
  const before = await profileOf(u.uid);
  fake.setDispute(pack, 'dp_p', 'needs_response');
  await webhook(pack, 'charge.dispute.created');
  const off = await profileOf(u.uid);
  for (const o of packOfficers('packHahu')) assert.equal(off.roster[o], undefined);
  assert.equal((await call('POST', '/pay/order', u.token, { product: 'packHahu', consent: LEGAL_VERSIONS.purchase })).body['code'], 'pay.once', '강제로 돌린 묶음은 다시 못 산다');
  fake.setDispute(pack, 'dp_p', 'won');
  const run = await reconcile(fake);
  assert.ok(run.changed >= 1 && run.failed === 0, JSON.stringify(run));
  const back = await profileOf(u.uid);
  assert.deepEqual([back.gold, back.materials, Object.keys(back.roster).sort()], [before.gold, before.materials, Object.keys(before.roster).sort()]);
  ok('패키지 — 장수까지 거두고, 이긴 웹훅을 놓쳐도 맞추기 작업이 돌려준다');
}

async function consent(): Promise<void> {
  const [u, tool] = await Promise.all([makeUser('consent'), makeUser()]);
  const needed = async (x: User) => (await call('GET', '/legal/consent', x.token)).body['needed'];
  assert.deepEqual([await needed(u), await needed(tool)], [true, false]);
  const { terms, privacy } = LEGAL_VERSIONS;
  assert.equal((await call('POST', '/legal/consent', u.token, { terms, privacy })).status, 409, '나이 확인 없이는 안 적는다');
  assert.equal((await call('POST', '/legal/consent', u.token, { terms: '2000-01-01', privacy, age: true })).status, 409);
  assert.equal((await call('POST', '/legal/consent', u.token, { terms, privacy, age: true })).status, 200);
  assert.equal(await needed(u), false);
  await pool.query(`update account_consents set terms = '2000-01-01' where uid = $1`, [u.uid]);
  assert.equal(await needed(u), true, '약관이 바뀌면 다시 묻는다');
  ok('약관 동의 — 도시가 없어도 적히고, 나이 확인이 있어야 하고, 버전이 바뀌면 다시 묻는다');
}

const startedAt = Date.now();
try {
  const all = await Promise.allSettled([goldAndDebt(), disputes(), byAdmin().then(stipendAndPack), consent()]);
  const bad = all.filter((r) => r.status === 'rejected');
  for (const r of bad) console.error('✗', (r as PromiseRejectedResult).reason);
  if (bad.length) process.exitCode = 1;
  else console.log(`\n환불 스모크 통과 (${Math.round((Date.now() - startedAt) / 1000)}초)`);
} finally {
  const of = 'order_id in (select order_id from payment_orders where uid = any($1::uuid[]))';
  await pool.query(`delete from payment_events where ${of}`, [made]);
  await pool.query('delete from payment_disputes where uid = any($1::uuid[])', [made]);
  await pool.query('delete from payment_orders where uid = any($1::uuid[])', [made]);
  await pool.query('delete from mail where target_uid = any($1::uuid[])', [made]);
  await pool.query('delete from admin_audit_log where target_uid = any($1::uuid[]) and admin_uid = $2', [made, staff.uid]);
  await pool.query('delete from pay_reconcile_runs where at >= to_timestamp($1::float8 / 1000)', [startedAt]);
  for (const uid of made) await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${uid}`, { method: 'DELETE', headers: adminHeaders });
  await app.close();
  await pool.end();
}
