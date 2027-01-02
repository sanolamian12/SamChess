/**
 * **Stripe 샌드박스 — 진짜 환불 · 지불 거절 왕복** (2027-01-02, 수익 모델 ③-3)
 *
 *   npm run trip:refund                 # `.env`의 시험 키 · Stripe CLI(로그인됨) 필요. 게임 API · `stripe listen`은 제 안에서 띄운다 (8797)
 *   MANAGED=1 npm run trip:refund       # 결제창(Checkout · Managed Payments)에 시험 카드를 넣어 결제한 것을 환불한다
 *
 * 기본: 시험 카드로 곧바로 결제한 셋을 주문에 잇는다(세션 묻기 하나만 바꿔 끼운다) — ① 관리자 환불 → `refund.*`가 와도 한 번 ② 대시보드에서 한 것처럼
 * 결제사 쪽 환불 → 웹훅이 거둔다 ③ 지불 거절 카드 → 거둠 → 이기는 증거 → 돌려줌. 결제창이 아니라 API로 하는 것이라 사람이 카드를 안 넣는다.
 * **시험 키가 아니면 멈춘다. 키는 찍지 않는다.** 끝나면 계정 · 주문을 지운다(샌드박스의 결제는 남는다).
 */
import { strict as assert } from 'node:assert';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import Fastify from 'fastify';
import { LEGAL_VERSIONS, createProfile, productById } from '@samchess/meta';
import { refuseProduction } from './devOnly.ts';
import { cleanupUsers, madeUsers, makeUser } from './adminLook.ts';
import { pool } from '../packages/server-api/src/db.ts';
import { saveProfileTrusted } from '../packages/server-api/src/profileStore.ts';
import { registerRoutes } from '../packages/server-api/src/routes.ts';
import { attachRequestContext } from '../packages/server-api/src/requestContext.ts';
import { useProvider } from '../packages/server-api/src/pay/config.ts';
import { stripeConfigFrom, stripeProvider } from '../packages/server-api/src/pay/stripe.ts';
import type { PaymentProvider, OrderRow } from '../packages/server-api/src/pay/provider.ts';
import { reconcile } from '../packages/server-api/src/pay/reconcile.ts';
import { syncReversal } from '../packages/server-api/src/pay/reverse.ts';
import { refundPayment } from '../packages/server-api/src/admin/payments.ts';

refuseProduction('trip:refund');
const KEY = process.env['STRIPE_SECRET_KEY'] ?? '';
if (!/^(sk|rk)_test_/.test(KEY)) throw new Error('Stripe 시험 키가 아니다');
const PORT = 8797, MANAGED = process.env['MANAGED'] === '1';
const GOLD = productById('gold130')!;
const api = async (path: string, form?: Record<string, string>): Promise<Record<string, unknown>> => {
  const r = await fetch(`https://api.stripe.com/v1${path}`, {
    method: form ? 'POST' : 'GET', headers: { Authorization: `Bearer ${KEY}` }, ...(form ? { body: new URLSearchParams(form) } : {}),
  });
  const b = (await r.json()) as Record<string, unknown>;
  if (!r.ok) throw new Error(`Stripe ${r.status} ${JSON.stringify((b['error'] as Record<string, unknown>)?.['message'])}`);
  return b;
};
const EVENTS = ['checkout.session.completed', 'refund.created', 'refund.updated', 'refund.failed', 'charge.refunded', 'charge.dispute.created', 'charge.dispute.updated',
  'charge.dispute.closed', 'charge.dispute.funds_withdrawn', 'charge.dispute.funds_reinstated'];

// CLI의 서명 비밀은 이 로그인에 하나다 — 찍지 않고 그대로 쓴다
const secret = await new Promise<string>((ok, no) => {
  const c = spawn('stripe', ['listen', '--print-secret', '--api-key', KEY]);
  let out = ''; c.stdout.on('data', (d: Buffer) => { out += d.toString(); });
  c.on('close', () => { const m = out.match(/whsec_\w+/); if (m) ok(m[0]); else no(new Error('stripe listen의 비밀을 못 받았다')); });
});
const cfg = { ...stripeConfigFrom(process.env)!, webhookSecret: secret, managedPayments: MANAGED };
const real = stripeProvider(cfg);
/** 주문 → 이미 된 결제(API로 바로 결제한 것) */
const direct = new Map<string, string>();
const wired = {
  ...real,
  lookup: async (o: OrderRow) => (direct.has(o.order_id)
    ? { status: 'paid', orderId: o.order_id, currency: o.currency, amount: o.amount, paymentId: direct.get(o.order_id)!, raw: null } : real.lookup(o)),
} satisfies PaymentProvider;
useProvider(wired);
const app = Fastify();
attachRequestContext(app);
registerRoutes(app);
await app.listen({ port: PORT });
const listen = spawn('stripe', ['listen', '--api-key', KEY, '--events', EVENTS.join(','), '--forward-to', `localhost:${PORT}/pay/webhook/stripe`]);
const heard: string[] = [];
const ready = new Promise<void>((ok) => {
  const on = (d: Buffer): void => {
    const s = d.toString();
    if (s.includes('Ready!')) ok();
    for (const m of s.matchAll(/--> (\S+) |<--\s+\[(\d+)\]/g)) heard.push(m[1] ?? `[${m[2]}]`);
  };
  listen.stdout.on('data', on); listen.stderr.on('data', on);
});

const post = async (url: string, token: string, payload: object) => (await app.inject({ method: 'POST', url, payload, headers: { authorization: `Bearer ${token}` } })).json() as Record<string, string>;
const order = async (id: string) => (await pool.query<{ status: string; refund_mode: string | null; refund_cause: string | null; payment_id: string | null }>(
  'select status, refund_mode, refund_cause, payment_id from payment_orders where order_id = $1', [id])).rows[0]!;
const gold = async (uid: string): Promise<number> => (await pool.query<{ g: number }>(`select (data->>'gold')::int as g from profiles where uid = $1`, [uid])).rows[0]!.g;
const until = async (what: string, ok: () => Promise<boolean>, ms = 60_000): Promise<void> => {
  const end = Date.now() + ms;
  while (!(await ok())) { if (Date.now() > end) throw new Error(`기다리다 그만둔다 — ${what} · 온 사건 ${heard.join(' ')}`); await new Promise((r) => setTimeout(r, 1000)); }
};
const staff = { uid: randomUUID(), email: 'trip-staff@samchess.test', role: 'admin' as const };

async function buyer(tag: string) {
  const u = await makeUser('trip-refund', tag);
  await saveProfileTrusted(u.uid, { ...createProfile(`왕복성${randomUUID().slice(0, 5)}`, 21), gold: 0 });
  return u;
}
async function paid(tag: string, card: string): Promise<{ uid: string; id: string; pi: string }> {
  const u = await buyer(tag);
  const id = (await post('/pay/order', u.token, { product: GOLD.id, consent: LEGAL_VERSIONS.purchase }))['orderId']!;
  const pi = await api('/payment_intents', {
    amount: String(GOLD.price.amount), currency: GOLD.price.currency.toLowerCase(), payment_method: card, confirm: 'true',
    'automatic_payment_methods[enabled]': 'true', 'automatic_payment_methods[allow_redirects]': 'never', 'metadata[order_id]': id,
  });
  assert.equal(pi['status'], 'succeeded');
  direct.set(id, pi['id'] as string);
  assert.equal((await post('/pay/confirm', u.token, { order: id }))['status'], 'granted');
  return { uid: u.uid, id, pi: pi['id'] as string };
}

async function byAdmin(): Promise<void> {
  const p = await paid('admin', 'pm_card_visa');
  const r = await refundPayment(p.id, staff, { kind: 'unused' }, '샌드박스 왕복');
  assert.equal(r.kind, 'refunded', JSON.stringify(r));
  const re = (await api(`/refunds?payment_intent=${p.pi}`))['data'] as { amount: number; status: string }[];
  assert.deepEqual([re.length, re[0]!.amount, (await order(p.id)).status, await gold(p.uid)], [1, GOLD.price.amount, 'refunded', 0]);
  await new Promise((x) => setTimeout(x, 5000));
  assert.equal(await gold(p.uid), 0, '뒤따른 웹훅이 또 거두지 않는다');
  console.log('✓ 관리자 환불 — Stripe에 환불 하나 · 금화는 한 번만 거둔다');
}
async function partial(): Promise<void> {
  const p = await paid('half', 'pm_card_visa');
  await pool.query(`update profiles set data = jsonb_set(data, '{gold}', to_jsonb($2::int)) where uid = $1`, [p.uid, GOLD.gold / 2]);
  const r = await refundPayment(p.id, staff, { kind: 'unused' }, '샌드박스 왕복');
  assert.equal(r.kind, 'refunded', JSON.stringify(r));
  const re = (await api(`/refunds?payment_intent=${p.pi}`))['data'] as { amount: number }[];
  assert.deepEqual(re.map((x) => x.amount), [Math.round(GOLD.price.amount / 2)]);
  await new Promise((x) => setTimeout(x, 5000));
  assert.equal(await syncReversal(p.id, wired, Date.now() + 11 * 60_000), 'same');
  assert.deepEqual([(await order(p.id)).status, await gold(p.uid)], ['refunded', 0]);
  console.log('✓ 반을 쓴 금화 — Stripe에 반값 환불 하나, 맞추기가 되살리지 않는다');
}
async function byProvider(): Promise<void> {
  const p = await paid('dash', 'pm_card_visa');
  await pool.query(`update profiles set data = jsonb_set(data, '{gold}', '5') where uid = $1`, [p.uid]);
  await api('/refunds', { payment_intent: p.pi });
  await until('결제사 환불', async () => (await order(p.id)).status === 'refunded');
  assert.deepEqual([(await order(p.id)).refund_cause, await gold(p.uid)], ['provider', 0]);
  console.log('✓ 결제사 쪽 환불 — 웹훅이 남은 만큼 거둔다(빚 없음)');
}
async function dispute(): Promise<void> {
  const p = await paid('dispute', 'pm_card_createDispute');
  // 지불 거절 카드는 결제하자마자 사건이 와서, 주문에 결제 번호가 적히기 전이면 짝을 못 찾는다 — 맞추기 작업(운영은 30분마다)이 메운다
  await new Promise((x) => setTimeout(x, 4000));
  if ((await order(p.id)).status === 'granted') { await reconcile(wired); console.log('  (사건이 지급보다 먼저 왔다 — 맞추기 작업이 거둔다)'); }
  await until('지불 거절', async () => (await order(p.id)).status === 'refunded');
  assert.deepEqual([(await order(p.id)).refund_cause, await gold(p.uid)], ['dispute', 0]);
  const d = (await pool.query<{ dispute_id: string; state: string }>('select dispute_id, state from payment_disputes where order_id = $1', [p.id])).rows[0]!;
  assert.equal(d.state, 'open');
  await api(`/disputes/${d.dispute_id}`, { 'evidence[uncategorized_text]': 'winning_evidence', submit: 'true' });
  await until('이김', async () => (await order(p.id)).status === 'granted');
  assert.equal(await gold(p.uid), GOLD.gold);
  console.log('✓ 지불 거절 — 거두고, 이기면 그대로 돌려준다');
}

/** 결제창에 시험 카드를 넣는다 — Managed Payments로 산 것도 환불 사건이 오는가 */
async function managed(): Promise<void> {
  const { chromium } = await import('playwright');
  const u = await buyer('managed');
  const o = await post('/pay/order', u.token, { product: GOLD.id, consent: LEGAL_VERSIONS.purchase, locale: 'en' });
  assert.ok(o['clientSecret'], JSON.stringify({ ...o, clientSecret: undefined }));
  const b = await chromium.launch();
  try {
    const page = await b.newPage({ viewport: { width: 700, height: 1100 } });
    page.setDefaultTimeout(30_000);
    await page.route(`http://localhost:${PORT}/trip`, (r) => r.fulfill({ contentType: 'text/html', body: '<div id="c"></div><script src="https://js.stripe.com/basil/stripe.js"></script>' }));
    await page.goto(`http://localhost:${PORT}/trip`);
    await page.evaluate(async ([pk, cs]) => {
      const s = (window as unknown as { Stripe: (k: string) => { initEmbeddedCheckout: (x: object) => Promise<{ mount: (q: string) => void }> } }).Stripe(pk!);
      (await s.initEmbeddedCheckout({ clientSecret: cs })).mount('#c');
    }, [cfg.publishableKey, o['clientSecret']]);
    const f = page.frameLocator('iframe[name="embedded-checkout"]');
    await f.locator('#email').fill('trip@example.com').catch(() => null);
    const card = f.locator('[data-testid="card-accordion-item-button"]');
    if (await card.count()) await card.first().click({ force: true });
    await f.locator('#cardNumber').fill('4242424242424242');
    await f.locator('#cardExpiry').fill('12/34');
    await f.locator('#cardCvc').fill('123');
    await f.locator('#billingName').fill('Trip Test').catch(() => null);
    await f.locator('#billingCountry').selectOption('AU').catch(() => null);
    await f.locator('#billingPostalCode').fill('2000', { timeout: 3000 }).catch(() => null);
    await f.locator('#enableStripePass').uncheck({ timeout: 3000 }).catch(() => null);
    await f.locator('[data-testid="hosted-payment-submit-button"]').click();
    await until('결제', async () => { await post('/pay/confirm', u.token, { order: o['orderId']! }); return (await order(o['orderId']!)).status === 'granted'; }).catch(async (e) => {
      await page.screenshot({ path: `${process.env['SHOTS'] ?? '.'}/managed.png`, fullPage: true }); throw e;
    });
  } finally { await b.close(); }
  const id = o['orderId']!;
  console.log('✓ 결제창에서 시험 카드로 결제', JSON.stringify(await order(id)));
  const pi = (await order(id)).payment_id!;
  await api('/refunds', { payment_intent: pi });
  await until('환불 사건', async () => (await order(id)).status === 'refunded');
  assert.equal(await gold(u.uid), 0);
  console.log('✓ Managed Payments로 산 것도 결제사 환불 사건이 와서 거둔다');
}

try {
  await ready;
  const all = await Promise.allSettled(MANAGED ? [managed()] : [byAdmin(), partial(), byProvider(), dispute()]);
  for (const r of all) if (r.status === 'rejected') { console.log('✗', r.reason); process.exitCode = 1; }
  console.log('온 사건:', heard.join(' '));
} finally {
  // 마지막 사건을 아직 처리하는 중이면 지운 주문에 걸린다
  await new Promise((r) => setTimeout(r, 4000));
  listen.kill();
  await app.close();
  await pool.query('delete from payment_events where order_id in (select order_id from payment_orders where uid = any($1::uuid[]))', [madeUsers]);
  await pool.query('delete from payment_disputes where uid = any($1::uuid[])', [madeUsers]);
  await pool.query('delete from payment_orders where uid = any($1::uuid[])', [madeUsers]);
  await cleanupUsers();
  await pool.end();
}
