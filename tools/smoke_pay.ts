/**
 * 결제 스모크 — **진짜 Supabase Auth · 진짜 Postgres** + 가짜 결제사로 주문 → 결제창 → 확정 · 웹훅 → 지급 한 바퀴 (2026-12-20, 수익 모델 트랙 ③).
 *
 *   npm run db:migrate   # payment_orders · payment_events가 없으면 먼저
 *   npm run smoke:pay
 *
 * 핵심은 **같은 주문을 두 번 지급하지 않는가**다 — 확정 둘 · 웹훅 하나를 **동시에** 보내 금화가 한 번만 느는지 본다.
 * 막는 것은 `pay/grant.ts`의 조건부 갱신(`status = any(GRANTABLE_FROM)`) + 행 잠금이다. 그 조건을 지우면 이 스모크가 떨어진다
 * (2026-12-20에 지워 보고 떨어지는 것을 확인했다 — `history/2026-12-20_결제기반_Stripe.md`).
 * 그 밖에: 금액 위조 → 보류 · 남의 주문 → 404 · 서명이 틀린 웹훅 → 400 · 실패한 결제 → 지급 없음 · 장부 줄의 `ref = pay:{주문}`.
 *
 * **녹봉 · 스타트업 패키지**(2026-12-20 ④⑤ · 12-27 ③-4): 녹봉 주문을 동시에 셋이 확정해도 +30일 한 번 · 산 순간 군량이 상한(2026-12-25 결정 32) · 핑이 그날 녹봉 우편을 한 통만 넣는다 ·
 * 같은 패키지 주문 둘이 둘 다 결제되어 **동시에** 확정되면 하나만 지급되고 다른 하나는 `failed once`(막는 것은 `grantProduct`의
 * `packs` 검사 — 행 잠금 안) · 받은 뒤 새 주문은 `pay.once` · 다른 패키지는 산다 · 결제하는 사이에 궁궐이 찼으면 못 든 장수는 우편.
 * **결제창 닫기**(`/pay/close`): 닫으면 `failed closed` · 닫힌 창은 결제가 안 된다 · 이미 결제됐으면 그 자리에서 지급 · 남의 주문은 404.
 * 금액은 USD 센트, 관리자 합은 가짜 결제사의 고정 환율(USD 1 = AUD 1.5)로 고정한 AUD.
 * **끝나면 계정 · 주문 · 사건 줄을 지운다.**
 */
import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import Fastify from 'fastify';
import { OFFICERS } from '@samchess/data';
import { LEGAL_VERSIONS, STIPEND_MS, createProfile, grainCap, newInstance, packOfficers, poolCap } from '@samchess/meta';
import type { PlayerProfile } from '@samchess/meta';
import type { OfficerId } from '@samchess/rules';
import { refuseProduction } from './devOnly.ts';
import { pool } from '../packages/server-api/src/db.ts';
import { saveProfileTrusted } from '../packages/server-api/src/profileStore.ts';
import { registerRoutes } from '../packages/server-api/src/routes.ts';
import { attachRequestContext } from '../packages/server-api/src/requestContext.ts';
import { useProvider } from '../packages/server-api/src/pay/config.ts';
import { recheckOrder } from '../packages/server-api/src/pay/routes.ts';
import { fillMissingAud } from '../packages/server-api/src/pay/lateAud.ts';
import { FAKE_WEBHOOK_SECRET, fakeProvider } from '../packages/server-api/src/pay/fake.ts';
import { signStripePayload } from '../packages/server-api/src/pay/stripe.ts';
import { readUser } from '../packages/server-api/src/admin/store.ts';

refuseProduction('smoke:pay');

const SUPABASE_URL = process.env['SUPABASE_URL']!;
const ANON = process.env['SUPABASE_ANON_KEY']!;
const SECRET = process.env['SUPABASE_SECRET_KEY']!;
if (!SUPABASE_URL || !ANON || !SECRET) throw new Error('SUPABASE_URL/SUPABASE_ANON_KEY/SUPABASE_SECRET_KEY가 없다');

const ok = (msg: string): void => console.log(`✓ ${msg}`);
const adminHeaders = { apikey: SECRET, Authorization: `Bearer ${SECRET}`, 'Content-Type': 'application/json' };

async function makeUser(): Promise<{ uid: string; token: string }> {
  const email = `smoke-pay-${randomUUID()}@samchess.test`;
  const password = randomUUID();
  const c = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
    method: 'POST', headers: adminHeaders, body: JSON.stringify({ email, password, email_confirm: true }),
  });
  if (!c.ok) throw new Error(`계정 생성 실패 — ${c.status} ${await c.text()}`);
  const uid = ((await c.json()) as { id: string }).id;
  const l = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST', headers: { apikey: ANON, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }),
  });
  if (!l.ok) throw new Error(`로그인 실패 — ${l.status}`);
  return { uid, token: ((await l.json()) as { access_token: string }).access_token };
}

const fake = fakeProvider();
useProvider(fake);
const app = Fastify();
attachRequestContext(app);
registerRoutes(app);
await app.ready();

const ORIGIN = 'http://localhost:5173';
async function call(method: 'GET' | 'POST', url: string, token: string | null, body?: unknown, headers: Record<string, string> = {}) {
  const r = await app.inject({
    method, url, ...(body !== undefined ? { payload: body as object } : {}),
    headers: { origin: ORIGIN, ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
  });
  return { status: r.statusCode, body: (r.headers['content-type'] ?? '').includes('json') ? r.json() as Record<string, unknown> : {}, text: r.body };
}
const webhook = (txId: string, secret = FAKE_WEBHOOK_SECRET, eventId = `evt_${randomUUID()}`) => {
  const raw = JSON.stringify({ id: eventId, type: 'checkout.session.completed', data: { object: { id: txId, object: 'checkout.session' } } });
  return app.inject({
    method: 'POST', url: '/pay/webhook/fake', payload: raw,
    headers: { 'content-type': 'application/json', 'stripe-signature': signStripePayload(raw, secret, Date.now()) },
  });
};
const goldOf = async (uid: string): Promise<number> =>
  ((await pool.query<{ data: PlayerProfile }>('select data from profiles where uid = $1', [uid])).rows[0]!.data).gold;
const orderRow = async (id: string) =>
  (await pool.query<{ status: string; fail_code: string | null; aud: string | null; fx_rate: number | null; provider_tx_id: string; test: boolean }>(
    'select status, fail_code, aud, fx_rate, provider_tx_id, test from payment_orders where order_id = $1', [id])).rows[0]!;
const profileOf = async (uid: string): Promise<PlayerProfile> =>
  (await pool.query<{ data: PlayerProfile }>('select data from profiles where uid = $1', [uid])).rows[0]!.data;

const made: string[] = [];
try {
  const buyer = await makeUser();
  const other = await makeUser();
  made.push(buyer.uid, other.uid);
  await saveProfileTrusted(buyer.uid, createProfile(`스모크결제${randomUUID().slice(0, 6)}`, 21));
  const gold0 = await goldOf(buyer.uid);

  const cfg = await call('GET', '/pay/config', null);
  assert.deepEqual([cfg.body['enabled'], cfg.body['provider'], cfg.body['test'], cfg.body['publicKey']], [true, 'fake', true, null]);
  ok('결제 설정 — 가짜 결제사 · 시험');

  // ── 주문 → 결제창 ──
  const bad = await call('POST', '/pay/order', buyer.token, { product: 'gold999', consent: LEGAL_VERSIONS.purchase });
  assert.deepEqual([bad.status, bad.body['code']], [400, 'pay.notOnSale']);
  const o1 = await call('POST', '/pay/order', buyer.token, { product: 'gold130', consent: LEGAL_VERSIONS.purchase, locale: 'ko' });
  assert.equal(o1.status, 200, JSON.stringify(o1.body));
  const id1 = o1.body['orderId'] as string;
  const page = await call('GET', new URL(o1.body['frame'] as string).pathname, null);
  assert.equal(page.status, 200);
  assert.match(page.text, /data-amount="699"/, '결제창의 금액은 서버 상품 표의 것(USD 센트)');
  const row1 = await orderRow(id1);
  assert.deepEqual([row1.status, row1.test, row1.provider_tx_id], ['created', true, `fake_${id1}`]);
  ok('주문 — 금액은 상품 표에서, 결제사 증표가 달린다 · 모르는 상품은 거절');

  // 아직 안 냈다 — 확정해도 지급 없음
  const early = await call('POST', '/pay/confirm', buyer.token, { order: id1 });
  assert.equal(early.body['status'], 'pending');
  assert.equal(await goldOf(buyer.uid), gold0);
  ok('결제 전 확정 → 확인 중, 금화 그대로');

  // ── 결제 → 확정 둘 + 웹훅 하나를 동시에 ──
  const pay = await call('POST', `/pay/fake/${id1}`, null, { action: 'pay' });
  assert.equal(pay.body['done'], true);
  const [c1, c2, w1] = await Promise.all([
    call('POST', '/pay/confirm', buyer.token, { order: id1 }),
    call('POST', '/pay/confirm', buyer.token, { order: id1 }),
    webhook(`fake_${id1}`),
  ]);
  assert.deepEqual([c1.body['status'], c2.body['status']], ['granted', 'granted']);
  assert.equal(w1.statusCode, 200, w1.body);
  assert.equal(await goldOf(buyer.uid), gold0 + 130, '같은 주문을 동시에 셋이 확정해도 금화는 한 번');
  const granted = await orderRow(id1);
  assert.deepEqual([granted.status, Number(granted.aud), granted.fx_rate], ['granted', 1_049, 1.5]);
  ok('확정 둘 + 웹훅 하나를 동시에 → 금화 +130 한 번 · 주문 granted · AUD 고정(US$6.99 → A$10.49, 환율 1.5)');

  // 다시 확정 · 웹훅 재전송 — 그대로
  const again = await call('POST', '/pay/confirm', buyer.token, { order: id1 });
  assert.deepEqual([again.body['status'], again.body['already']], ['granted', true]);
  const w2 = await webhook(`fake_${id1}`);
  assert.equal(w2.statusCode, 200);
  assert.equal(await goldOf(buyer.uid), gold0 + 130);
  ok('다시 확정 · 웹훅 재전송 → 같은 응답, 금화 그대로');

  // 지급할 때 정산 금액이 아직 없었던 주문 — 다시 물으면 AUD · 환율만 채우고, 적힌 값은 안 건드린다 (2026-12-26 ③-2)
  await pool.query('update payment_orders set aud = null, fx_rate = null where order_id = $1', [id1]);
  await webhook(`fake_${id1}`);
  const filled = await orderRow(id1);
  assert.deepEqual([filled.status, Number(filled.aud), filled.fx_rate], ['granted', 1_049, 1.5]);
  await pool.query('update payment_orders set aud = 1 where order_id = $1', [id1]);
  assert.equal((await recheckOrder(id1))?.kind, 'already');
  assert.equal(Number((await orderRow(id1)).aud), 1, '적힌 AUD는 고정');
  // 서버가 5분마다 도는 길 — 웹훅이 다시 안 와도 채워진다
  await pool.query('update payment_orders set aud = null, fx_rate = null where order_id = $1', [id1]);
  assert.ok((await fillMissingAud()).filled >= 1);
  const swept = await orderRow(id1);
  assert.deepEqual([swept.status, Number(swept.aud), swept.fx_rate], ['granted', 1_049, 1.5], '주기 점검이 채운 AUD');
  assert.equal(await goldOf(buyer.uid), gold0 + 130);
  ok('비어 있던 AUD — 다시 물으면 · 주기 점검이 채운다 · 적힌 값은 그대로 · 금화 그대로');

  // 장부 — 결제 길의 줄 하나, ref = pay:{주문}
  const lines = (await pool.query<{ source: string; delta: Record<string, number>; ref: string | null; unexpected: string[] | null }>(
    `select source, delta, ref, unexpected from account_ledger where uid = $1 and phase = 'action' and ref = $2`, [buyer.uid, `pay:${id1}`])).rows;
  assert.equal(lines.length, 1, '장부 줄 하나');
  assert.ok(['POST /pay/confirm', 'POST /pay/webhook/:provider'].includes(lines[0]!.source), lines[0]!.source);
  assert.deepEqual([lines[0]!.delta, lines[0]!.unexpected], [{ gold: 130 }, null]);
  ok(`장부 — ${lines[0]!.source} · ref pay:${id1} · 징후 없음`);

  // ── 남의 주문 ──
  const stolen = await call('POST', '/pay/confirm', other.token, { order: id1 });
  assert.equal(stolen.status, 404);
  ok('남의 주문 확정 → 404');

  // ── 금액 위조 — 800냥 꾸러미를 US$1로 ──
  const o2 = await call('POST', '/pay/order', buyer.token, { product: 'gold800', consent: LEGAL_VERSIONS.purchase });
  const id2 = o2.body['orderId'] as string;
  await call('POST', `/pay/fake/${id2}`, null, { action: 'pay', amount: 100 });
  const forged = await call('POST', '/pay/confirm', buyer.token, { order: id2 });
  assert.equal(forged.body['status'], 'held');
  const w3 = await webhook(`fake_${id2}`);
  assert.equal(w3.statusCode, 200);
  assert.equal(await goldOf(buyer.uid), gold0 + 130, '위조한 결제는 지급 없음');
  assert.deepEqual([(await orderRow(id2)).status, (await orderRow(id2)).fail_code], ['created', 'mismatch:amount']);
  ok('금액 위조(US$1로 800냥) → 보류 · 지급 없음 · 까닭이 주문에');

  // ── 서명이 틀린 웹훅 ──
  const o3 = await call('POST', '/pay/order', buyer.token, { product: 'gold35', consent: LEGAL_VERSIONS.purchase });
  const id3 = o3.body['orderId'] as string;
  await call('POST', `/pay/fake/${id3}`, null, { action: 'pay' });
  const forgedHook = await webhook(`fake_${id3}`, 'whsec_wrong');
  assert.equal(forgedHook.statusCode, 400);
  assert.equal((await orderRow(id3)).status, 'created');
  // 진짜 웹훅이 오면 화면 없이도 지급된다(창을 닫고 떠난 사람)
  const realHook = await webhook(`fake_${id3}`);
  assert.equal(realHook.statusCode, 200);
  assert.equal(await goldOf(buyer.uid), gold0 + 130 + 35);
  ok('서명이 틀린 웹훅 → 400, 지급 없음 · 맞는 웹훅 → 화면 없이도 지급');

  // ── 실패한 결제 ──
  const o4 = await call('POST', '/pay/order', buyer.token, { product: 'gold60', consent: LEGAL_VERSIONS.purchase });
  const id4 = o4.body['orderId'] as string;
  await call('POST', `/pay/fake/${id4}`, null, { action: 'fail' });
  const failed = await call('POST', '/pay/confirm', buyer.token, { order: id4 });
  assert.equal(failed.body['status'], 'failed');
  assert.equal((await orderRow(id4)).status, 'failed');
  assert.equal(await goldOf(buyer.uid), gold0 + 165);
  ok('실패한 결제 → 주문 failed · 지급 없음');

  const events = (await pool.query<{ n: string }>(
    'select count(*) as n from payment_events where order_id = any($1::text[])', [[id1, id2, id3, id4]])).rows[0]!;
  assert.ok(Number(events.n) >= 8, `사건 기록 ${events.n}줄`);
  ok(`결제 사건 기록 ${events.n}줄`);
  // ── 관리자 「과금」 탭 — 같은 주문 표를 읽는다 ──
  const tab = (await readUser(buyer.uid))!.payments!;
  assert.deepEqual([tab.count, tab.aud, tab.testCount], [0, 0, 2], '시험 결제는 합에서 빼고 시험 확정으로 센다');
  assert.equal(tab.recent.length, 4);
  const byId = new Map(tab.recent.map((r) => [r.orderId, r]));
  assert.deepEqual([byId.get(id1)!.status, byId.get(id1)!.kind, byId.get(id1)!.aud, byId.get(id1)!.provider], ['granted', 'gold', 1_049, 'fake']);
  assert.deepEqual([byId.get(id2)!.status, byId.get(id2)!.failCode], ['created', 'mismatch:amount']);
  assert.deepEqual([byId.get(id4)!.status, byId.get(id4)!.failCode], ['failed', 'fake_declined']);
  ok('관리자 「과금」 — 시험 2건은 합에서 빼고 · 표 4줄(지급 · 보류 · 지급 · 실패) · 종류 · 까닭');

  // ── 녹봉 — 동시에 셋이 확정해도 +30일 한 번 · 산 순간 군량을 상한까지(결정 32) ──
  await saveProfileTrusted(buyer.uid, { ...(await profileOf(buyer.uid)), grain: 0 });   // 채움이 보이게 비운다
  const before5 = await profileOf(buyer.uid);
  assert.ok(before5.grain < grainCap(before5), `군량이 상한보다 적은 데서 시작한다 (${before5.grain}/${grainCap(before5)})`);
  const o5 = await call('POST', '/pay/order', buyer.token, { product: 'stipend30', consent: LEGAL_VERSIONS.purchase });
  assert.equal(o5.status, 200, JSON.stringify(o5.body));
  const id5 = o5.body['orderId'] as string;
  await call('POST', `/pay/fake/${id5}`, null, { action: 'pay' });
  const t5 = Date.now();
  const r5 = await Promise.all([
    call('POST', '/pay/confirm', buyer.token, { order: id5 }),
    call('POST', '/pay/confirm', buyer.token, { order: id5 }),
    webhook(`fake_${id5}`),
  ]);
  assert.equal(r5[2].statusCode, 200);
  const after5 = await profileOf(buyer.uid);
  assert.equal(after5.gold, before5.gold + 30, '녹봉 금화 30 한 번');
  assert.equal(after5.stipend?.passes, 1, '30일권 한 장');
  const until = after5.stipend!.until;
  assert.ok(Math.abs(until - (t5 + STIPEND_MS)) < 60_000, `끝 시각 = 지금 + 30일 (${new Date(until).toISOString()})`);
  assert.equal(Number((await orderRow(id5)).aud), 749, 'US$4.99 → A$7.49');
  assert.equal(after5.grain, grainCap(after5), `산 순간 군량이 상한 (${after5.grain}/${grainCap(after5)})`);
  const line5 = (await pool.query<{ delta: Record<string, number>; unexpected: string[] | null }>(
    `select delta, unexpected from account_ledger where uid = $1 and phase = 'action' and ref = $2`, [buyer.uid, `pay:${id5}`])).rows;
  assert.equal(line5.length, 1, '녹봉 장부 줄 하나');
  assert.ok((line5[0]!.delta['grain'] ?? 0) > 0 && line5[0]!.unexpected === null, `녹봉 장부 — 군량이 늘고 징후 없음 ${JSON.stringify(line5[0])}`);
  ok(`녹봉 — 확정 둘 + 웹훅 하나를 동시에 → 금화 +30 · 30일 한 번 · 군량 ${before5.grain} → 상한 ${after5.grain} 한 번 · 장부 징후 없음 · AUD 고정`);

  const again5 = await call('POST', '/pay/order', buyer.token, { product: 'stipend30', consent: LEGAL_VERSIONS.purchase });
  assert.deepEqual([again5.status, again5.body['code']], [400, 'pay.stipendActive']);
  ok('녹봉 — 끝나기 3일 전까지 새 주문은 pay.stipendActive');

  // 이틀 남았으면 미리 산다 — 산 30일은 지금 녹봉이 끝나는 시각 뒤에 이어진다 (2026-12-28 기획자)
  const soonUntil = Date.now() + 2 * 86_400_000;
  await saveProfileTrusted(buyer.uid, { ...after5, stipend: { ...after5.stipend!, until: soonUntil } });
  const o5b = await call('POST', '/pay/order', buyer.token, { product: 'stipend30', consent: LEGAL_VERSIONS.purchase });
  assert.equal(o5b.status, 200, JSON.stringify(o5b.body));
  await call('POST', `/pay/fake/${o5b.body['orderId'] as string}`, null, { action: 'pay' });
  await call('POST', '/pay/confirm', buyer.token, { order: o5b.body['orderId'] });
  assert.equal((await profileOf(buyer.uid)).stipend?.until, soonUntil + STIPEND_MS, '지금 녹봉 뒤에 30일');
  await saveProfileTrusted(buyer.uid, after5);
  ok('녹봉 — 이틀 남기고 미리 사면 지금 녹봉이 끝난 뒤에 30일');

  // 핑이 그날 녹봉 우편을 한 통 — 두 번 핑해도 한 통, 금화는 우편 받기에서
  const mails = async (): Promise<Array<{ id: string; rewards: unknown }>> => (await pool.query<{ id: string; rewards: unknown }>(
    `select id, rewards from mail where target_uid = $1 and sent_by = 'daily:stipend'`, [buyer.uid])).rows;
  await Promise.all([call('POST', '/presence', buyer.token, {}), call('POST', '/presence', buyer.token, {})]);
  await call('POST', '/presence', buyer.token, {});
  const sm = await mails();
  assert.equal(sm.length, 1, '녹봉 우편은 하루 한 통');
  assert.deepEqual(sm[0]!.rewards, [{ kind: 'gold', delta: 3 }]);
  assert.equal((await profileOf(buyer.uid)).gold, after5.gold, '핑은 금화를 안 늘린다');
  const claim = await call('POST', `/mail/${sm[0]!.id}/claim`, buyer.token, {});
  assert.equal(claim.status, 200, JSON.stringify(claim.body));
  assert.equal((await profileOf(buyer.uid)).gold, after5.gold + 3);
  ok('녹봉 매일 금화 — 핑 셋 → 우편 한 통(금화 3) · 받으면 +3');

  // ── 스타트업 패키지 — 결제창 둘이 둘 다 결제되어 동시에 확정 → 하나 지급 · 하나 failed once ──
  // 산 장수를 아직 안 거느린 · 자리가 넉넉한 계정에서 시작한다
  const hahu = packOfficers('packHahu'), sama = packOfficers('packSama');
  {
    const p = await profileOf(buyer.uid);
    const roster = Object.fromEntries(Object.entries(p.roster).filter(([o]) => ![...hahu, ...sama].includes(o as OfficerId)).slice(0, 3)) as PlayerProfile['roster'];
    await saveProfileTrusted(buyer.uid, { ...p, cityLevel: 5, buildings: { ...p.buildings, palace: 5 }, roster, squads: [] });
  }
  const before6 = await profileOf(buyer.uid);
  const o6 = await call('POST', '/pay/order', buyer.token, { product: 'packHahu', consent: LEGAL_VERSIONS.purchase });
  assert.equal(o6.status, 200, JSON.stringify(o6.body));
  const id6 = o6.body['orderId'] as string;
  // 창을 닫고 온 사람 — 앞 결제창을 닫고 새로 연다. 닫힌 창으로는 결제가 안 된다
  const o6b = await call('POST', '/pay/order', buyer.token, { product: 'packHahu', consent: LEGAL_VERSIONS.purchase });
  assert.equal(o6b.status, 200, JSON.stringify(o6b.body));
  const id6b = o6b.body['orderId'] as string;
  assert.notEqual(id6b, id6);
  const shut = await orderRow(id6);
  assert.deepEqual([shut.status, shut.fail_code], ['failed', 'closed'], '앞 주문은 닫힌다');
  assert.equal((await call('POST', `/pay/fake/${id6}`, null, { action: 'pay' })).status, 409, '닫힌 결제창으로는 결제가 안 된다');
  ok('스타트업 패키지 — 결제창을 닫고 다시 누르면 앞 창을 닫고 새로 연다');
  // 보조 막음을 지나간 것처럼 — 열린 주문을 31분 전에 연 것으로 돌리고 둘째를 연다
  await pool.query(`update payment_orders set created_at = now() - interval '31 minutes' where order_id = $1`, [id6b]);
  const o7 = await call('POST', '/pay/order', buyer.token, { product: 'packHahu', consent: LEGAL_VERSIONS.purchase });
  assert.equal(o7.status, 200, JSON.stringify(o7.body));
  const id7 = o7.body['orderId'] as string;
  await call('POST', `/pay/fake/${id6b}`, null, { action: 'pay' });
  await call('POST', `/pay/fake/${id7}`, null, { action: 'pay' });
  const [c6, c7, w6, w7] = await Promise.all([
    call('POST', '/pay/confirm', buyer.token, { order: id6b }),
    call('POST', '/pay/confirm', buyer.token, { order: id7 }),
    webhook(`fake_${id6b}`),
    webhook(`fake_${id7}`),
  ]);
  assert.deepEqual([w6.statusCode, w7.statusCode], [200, 200]);
  const st = [c6.body['status'], c7.body['status']].sort();
  assert.deepEqual(st, ['failed', 'granted'], `스타트업 패키지 둘 — ${JSON.stringify([c6.body, c7.body])}`);
  const rows = [await orderRow(id6b), await orderRow(id7)];
  const lost = rows.find((r) => r.status === 'failed')!;
  assert.equal(lost.fail_code, 'once', '거절된 주문의 까닭 — 환불 대상');
  assert.equal(rows.filter((r) => r.status === 'granted').length, 1);
  const after6 = await profileOf(buyer.uid);
  assert.equal(after6.gold, before6.gold + 50, '금화 50 한 번');
  assert.equal(after6.materials, before6.materials + 30, '자재 30 한 번');
  for (const o of hahu) assert.equal(after6.roster[o]?.level, 1, `${o}가 궁궐에 들었다`);
  assert.deepEqual(Object.keys(after6.packs ?? {}), ['packHahu']);
  const line6 = (await pool.query<{ unexpected: string[] | null }>(
    `select unexpected from account_ledger where uid = $1 and phase = 'action' and source like 'POST /pay/%' order by id desc limit 1`, [buyer.uid])).rows[0]!;
  assert.equal(line6.unexpected, null, '패키지 장부 — 징후 없음');
  const again6 = await call('POST', '/pay/order', buyer.token, { product: 'packHahu', consent: LEGAL_VERSIONS.purchase });
  assert.deepEqual([again6.status, again6.body['code']], [400, 'pay.once']);
  ok('스타트업 패키지 — 결제 둘을 동시에 확정 → 하나 지급(금화 50 · 자재 30 · 장수 둘) · 하나 failed once · 받은 뒤 새 주문은 pay.once');

  // ── 다른 패키지 — 산다. 결제하는 사이에 궁궐이 차면 못 든 장수는 우편으로 ──
  const o8 = await call('POST', '/pay/order', buyer.token, { product: 'packSama', consent: LEGAL_VERSIONS.purchase });
  assert.equal(o8.status, 200, JSON.stringify(o8.body));
  const id8 = o8.body['orderId'] as string;
  {
    const q = await profileOf(buyer.uid);
    const p: PlayerProfile = { ...q, buildings: { ...q.buildings, palace: 2 } };   // 궁궐 Lv5는 260명이 다 든다
    const roster: PlayerProfile['roster'] = { ...p.roster };
    for (const o of OFFICERS) {
      if (Object.keys(roster).length >= poolCap(p) - 1) break;
      if (![...sama, ...packOfficers('packWonso')].includes(o.id as OfficerId)) roster[o.id as OfficerId] ??= newInstance(o.id as OfficerId);
    }
    await saveProfileTrusted(buyer.uid, { ...p, roster });
  }
  await call('POST', `/pay/fake/${id8}`, null, { action: 'pay' });
  const r8 = await Promise.all([call('POST', '/pay/confirm', buyer.token, { order: id8 }), webhook(`fake_${id8}`)]);
  assert.equal(r8[0].body['status'], 'granted', JSON.stringify(r8[0].body));
  const after8 = await profileOf(buyer.uid);
  assert.deepEqual(sama.map((o) => Boolean(after8.roster[o])), [true, false], '한 자리에는 첫 장수만');
  const pm = (await pool.query<{ rewards: unknown }>(`select rewards from mail where target_uid = $1 and sent_by = 'pay:pack'`, [buyer.uid])).rows;
  assert.equal(pm.length, 1, '못 든 장수의 우편 한 통');
  assert.match(JSON.stringify(pm[0]!.rewards), new RegExp(sama[1]!));
  ok('둘째 패키지도 산다 · 그 사이 궁궐이 찼으면 못 든 장수는 우편 한 통');
  const no9 = await call('POST', '/pay/order', buyer.token, { product: 'packWonso', consent: LEGAL_VERSIONS.purchase });
  assert.deepEqual([no9.status, no9.body['code']], [400, 'market.recruit.noSeat'], '자리가 없으면 결제창을 안 연다');
  ok('궁궐이 가득이면 패키지 주문은 결제 전에 거절');

  // ── 결제창 닫기 ──
  const id10 = (await call('POST', '/pay/order', buyer.token, { product: 'gold35', consent: LEGAL_VERSIONS.purchase })).body['orderId'] as string;
  assert.equal((await call('POST', '/pay/close', other.token, { order: id10 })).status, 404, '남의 결제창은 못 닫는다');
  const shut10 = await call('POST', '/pay/close', buyer.token, { order: id10 });
  assert.deepEqual([shut10.body['status'], shut10.body['code']], ['failed', 'closed'], JSON.stringify(shut10.body));
  assert.equal((await call('POST', `/pay/fake/${id10}`, null, { action: 'pay' })).status, 409);
  const id11 = (await call('POST', '/pay/order', buyer.token, { product: 'gold35', consent: LEGAL_VERSIONS.purchase })).body['orderId'] as string;
  const g11 = await goldOf(buyer.uid);
  await call('POST', `/pay/fake/${id11}`, null, { action: 'pay' });
  const [x1, x2] = await Promise.all([call('POST', '/pay/close', buyer.token, { order: id11 }), webhook(`fake_${id11}`)]);
  assert.deepEqual([x1.body['status'], x2.statusCode], ['granted', 200], JSON.stringify(x1.body));
  assert.equal(await goldOf(buyer.uid), g11 + 35, '닫는 순간 이미 결제됐으면 한 번 지급');
  ok('결제창 닫기 — 닫힘(closed) · 닫힌 창은 결제가 안 된다 · 이미 결제됐으면 한 번 지급 · 남의 것은 404');
  console.log('\n결제 스모크 통과');
} finally {
  for (const uid of made) {
    await pool.query('delete from payment_events where order_id in (select order_id from payment_orders where uid = $1)', [uid]);
    await pool.query('delete from payment_orders where uid = $1', [uid]);
    await pool.query('delete from mail where target_uid = $1', [uid]);
    await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${uid}`, { method: 'DELETE', headers: adminHeaders });
  }
  await app.close();
  await pool.end();
}
