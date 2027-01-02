/**
 * 결제 어댑터 — Stripe 웹훅 서명 · 세션 해석 · 결제창 몸통 · 부팅 검사 · 가짜 결제창 (2026-12-20, `src/pay/`).
 * DB가 필요한 것(두 번 지급 막기 · 한 트랜잭션)은 `npm run smoke:pay`가 진짜 Postgres로 본다.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createHmac } from 'node:crypto';
import {
  STRIPE_SIGNATURE_TOLERANCE_S, STRIPE_TAX_CODE, checkoutForm, sessionToPayment, signStripePayload, stripeConfigFrom, stripeLocale, stripeNotice, stripeProvider,
  verifyStripeSignature,
} from '../src/pay/stripe.ts';
import { payProblems, payProviderChoice } from '../src/pay/config.ts';
import { FAKE_WEBHOOK_SECRET, fakeProvider } from '../src/pay/fake.ts';
import { ProviderRefused, ProviderUnavailable } from '../src/pay/provider.ts';
import type { OrderRow } from '../src/pay/provider.ts';

const SECRET = 'whsec_test_secret';
const NOW = Date.UTC(2026, 11, 20, 0, 0, 0);
const BODY = JSON.stringify({ id: 'evt_1', type: 'checkout.session.completed', data: { object: { id: 'cs_test_1', object: 'checkout.session' } } });

const order = (over: Partial<OrderRow> = {}): OrderRow => ({
  order_id: 'sc_abc', uid: '00000000-0000-0000-0000-000000000000', product_id: 'gold130', kind: 'gold', gold: 130,
  currency: 'KRW', amount: 10_000, provider: 'stripe', provider_tx_id: 'cs_test_1', status: 'created', fail_code: null, test: true, created_at: new Date(NOW),
  granted_at: null, payment_id: null, given: null, taken: null, refund_mode: null, refund_requested_at: null, refund_share: null, ...over,
});

describe('Stripe 웹훅 서명', () => {
  it('맞는 서명은 받는다', () => {
    assert.equal(verifyStripeSignature(signStripePayload(BODY, SECRET, NOW), BODY, SECRET, NOW), true);
  });
  it('몸통이 한 글자라도 다르면 · 비밀이 다르면 거절', () => {
    const h = signStripePayload(BODY, SECRET, NOW);
    assert.equal(verifyStripeSignature(h, BODY.replace('cs_test_1', 'cs_test_2'), SECRET, NOW), false);
    assert.equal(verifyStripeSignature(h, BODY, 'whsec_other', NOW), false);
  });
  it('5분보다 오래된 서명(재전송 공격)은 거절, 5분 안은 받는다', () => {
    const h = signStripePayload(BODY, SECRET, NOW);
    assert.equal(verifyStripeSignature(h, BODY, SECRET, NOW + (STRIPE_SIGNATURE_TOLERANCE_S + 1) * 1000), false);
    assert.equal(verifyStripeSignature(h, BODY, SECRET, NOW + (STRIPE_SIGNATURE_TOLERANCE_S - 1) * 1000), true);
  });
  it('v1이 여럿이면(비밀을 바꾸는 중) 하나만 맞아도 · 칸 순서와 모르는 칸(v0)에 기대지 않는다', () => {
    const t = Math.floor(NOW / 1000);
    const good = createHmac('sha256', SECRET).update(`${t}.${BODY}`).digest('hex');
    assert.equal(verifyStripeSignature(`v0=dead,v1=${'0'.repeat(64)},v1=${good},t=${t}`, BODY, SECRET, NOW), true);
  });
  it('머리가 없거나 · t가 없거나 · v1이 없으면 거절', () => {
    assert.equal(verifyStripeSignature(undefined, BODY, SECRET, NOW), false);
    assert.equal(verifyStripeSignature('v1=abc', BODY, SECRET, NOW), false);
    assert.equal(verifyStripeSignature(`t=${Math.floor(NOW / 1000)}`, BODY, SECRET, NOW), false);
  });
  it('어댑터 — 서명이 틀리면 null, 맞으면 세션 id만 꺼낸다', () => {
    const p = stripeProvider(stripeConfigFrom({ STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_WEBHOOK_SECRET: SECRET })!);
    assert.equal(p.parseWebhook({ 'stripe-signature': 't=1,v1=00' }, BODY, NOW), null);
    const n = p.parseWebhook({ 'stripe-signature': signStripePayload(BODY, SECRET, NOW) }, BODY, NOW);
    assert.deepEqual({ eventId: n?.eventId, type: n?.type, txId: n?.txId }, { eventId: 'evt_1', type: 'checkout.session.completed', txId: 'cs_test_1' });
    // 결제와 무관한 사건은 받기만 한다
    assert.equal(stripeNotice(JSON.stringify({ id: 'evt_2', type: 'charge.refunded', data: { object: { id: 'ch_1', object: 'charge' } } })).txId, null);
  });
});

describe('Checkout 세션 → 결제', () => {
  it('complete + paid = 결제됨, 금액은 세금 전(amount_subtotal), 통화는 대문자로', () => {
    const p = sessionToPayment({ status: 'complete', payment_status: 'paid', amount_subtotal: 10_000, currency: 'krw', client_reference_id: 'sc_abc' });
    assert.deepEqual({ s: p.status, a: p.amount, c: p.currency, o: p.orderId }, { s: 'paid', a: 10_000, c: 'KRW', o: 'sc_abc' });
  });
  it('정산 금액(AUD) · 환율은 펼친 잔액 거래에서 — 결제 시점에 고정 (2026-12-20 결정 22)', () => {
    const bt = { amount: 1_074, currency: 'aud', exchange_rate: 1.5366, fee: 62, net: 1_012 };
    const p = sessionToPayment({
      status: 'complete', payment_status: 'paid', amount_subtotal: 699, currency: 'usd', client_reference_id: 'sc_abc',
      payment_intent: { id: 'pi_1', latest_charge: { id: 'ch_1', balance_transaction: bt } },
    });
    assert.deepEqual(p.settle, { currency: 'AUD', amount: 1_074, rate: 1.5366 });
    // Managed Payments — Stripe가 걷어 가는 세금은 우리 매출이 아니다(2026-12-26 진짜 왕복의 값)
    const taxed = sessionToPayment({
      status: 'complete', payment_status: 'paid', amount_subtotal: 199, amount_total: 219, total_details: { amount_tax: 20 }, currency: 'usd', client_reference_id: 'sc_abc',
      payment_intent: { id: 'pi_1', latest_charge: { id: 'ch_1', balance_transaction: { amount: 336, currency: 'aud', exchange_rate: 1.53322 } } },
    });
    assert.deepEqual([taxed.amount, taxed.settle], [199, { currency: 'AUD', amount: 305, rate: 1.53322 }]);
    // 같은 통화면 Stripe는 환율을 `null`로 준다 · 안 펼쳐졌으면(문자열 id) 정산 금액이 없다 — 지급은 그대로, 관리자 합에서만 빠진다
    const same = sessionToPayment({ status: 'complete', payment_status: 'paid', amount_subtotal: 999, currency: 'aud', client_reference_id: 'sc_abc',
      payment_intent: { latest_charge: { balance_transaction: { amount: 999, currency: 'aud', exchange_rate: null } } } });
    assert.deepEqual(same.settle, { currency: 'AUD', amount: 999 });
    const flat = sessionToPayment({ status: 'complete', payment_status: 'paid', amount_subtotal: 699, currency: 'usd', client_reference_id: 'sc_abc', payment_intent: 'pi_1' });
    assert.equal(flat.settle, undefined);
    assert.equal(flat.status, 'paid');
  });
  it('complete + unpaid(늦게 확정되는 결제 수단) · open = 아직', () => {
    assert.equal(sessionToPayment({ status: 'complete', payment_status: 'unpaid' }).status, 'pending');
    assert.equal(sessionToPayment({ status: 'open', payment_status: 'unpaid' }).status, 'pending');
  });
  it('expired = 실패(만료)', () => {
    const p = sessionToPayment({ status: 'expired', payment_status: 'unpaid' });
    assert.deepEqual([p.status, p.failCode], ['failed', 'expired']);
  });
});

describe('결제창 몸통', () => {
  it('금액 · 통화는 주문의 것, 주문 번호를 결제사에 맡긴다, 30분 넘게 열어 둔다', () => {
    const cfg = stripeConfigFrom({ STRIPE_SECRET_KEY: 'sk_test_x' })!;
    const f = checkoutForm(cfg, order(), 'ko', NOW);
    assert.equal(f.get('mode'), 'payment');
    // 게임 안에 띄운다 — 나갔다 돌아오는 주소가 없다(2026-12-27)
    assert.deepEqual([f.get('ui_mode'), f.get('redirect_on_completion'), f.get('success_url'), f.get('cancel_url')], ['embedded_page', 'never', null, null]);
    // 세금은 값에 포함(결정 36)
    assert.equal(f.get('line_items[0][price_data][tax_behavior]'), 'inclusive');
    assert.equal(f.get('line_items[0][price_data][currency]'), 'krw');
    assert.equal(f.get('line_items[0][price_data][unit_amount]'), '10000');
    assert.equal(f.get('client_reference_id'), 'sc_abc');
    assert.equal(f.get('locale'), 'ko');
    assert.ok(Number(f.get('expires_at')) - NOW / 1000 > 30 * 60);
    // 끌 때도 적는다 — 안 적으면 대시보드 기본값(켬)을 따라 세금 코드 없는 세션이 거절된다(2026-12-26 샌드박스 실측)
    assert.equal(f.get('managed_payments[enabled]'), 'false');
    assert.equal(f.get('line_items[0][price_data][product_data][tax_code]'), null);
  });
  it('Managed Payments · 세션에 바로 적은 가격 — 세금 코드가 있어야 받는다', () => {
    const cfg = stripeConfigFrom({ STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_MANAGED_PAYMENTS: '1' })!;
    const f = checkoutForm(cfg, order(), 'ko', NOW);
    assert.equal(f.get('managed_payments[enabled]'), 'true');
    assert.equal(f.get('line_items[0][price_data][unit_amount]'), '10000');
    assert.equal(f.get('line_items[0][price_data][product_data][tax_code]'), STRIPE_TAX_CODE);
  });
  it('Managed Payments · 미리 만든 Price id', () => {
    const cfg = stripeConfigFrom({ STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_MANAGED_PAYMENTS: '1', STRIPE_PRICES: '{"gold130":"price_123"}' })!;
    const f = checkoutForm(cfg, order(), 'mn', NOW);
    assert.equal(f.get('managed_payments[enabled]'), 'true');
    assert.equal(f.get('line_items[0][price]'), 'price_123');
    assert.equal(f.get('line_items[0][price_data][unit_amount]'), null);
    // 몽골어는 Stripe 목록에 없다 — 브라우저 언어로
    assert.equal(f.get('locale'), 'auto');
  });
  it('게임 언어 → 결제창 언어', () => {
    assert.deepEqual(['ko', 'pt_BR', 'zh_Hant', 'mn', null].map(stripeLocale), ['ko', 'pt-BR', 'zh-TW', 'auto', 'auto']);
  });
  it('시험 키면 시험 결제', () => {
    assert.equal(stripeProvider(stripeConfigFrom({ STRIPE_SECRET_KEY: 'sk_test_x' })!).test, true);
    assert.equal(stripeProvider(stripeConfigFrom({ STRIPE_SECRET_KEY: 'sk_live_x' })!).test, false);
    assert.equal(stripeProvider(stripeConfigFrom({ STRIPE_SECRET_KEY: 'rk_test_x' })!).test, true);
  });
});

describe('열린 결제창 닫기 (2026-12-26)', () => {
  const order = { order_id: 'sc_abc', provider_tx_id: 'cs_test_1', currency: 'USD', amount: 199 } as OrderRow;
  const answering = (expire: number, session: Record<string, unknown>) => {
    const seen: string[] = [];
    const f = (async (url: string | URL | Request, init?: RequestInit) => {
      seen.push(`${init?.method} ${new URL(String(url)).pathname}`);
      return String(url).endsWith('/expire') ? new Response('{}', { status: expire }) : new Response(JSON.stringify(session), { status: 200 });
    }) as typeof fetch;
    return { p: stripeProvider(stripeConfigFrom({ STRIPE_SECRET_KEY: 'sk_test_x' })!, f), seen };
  };
  it('열린 창은 닫힌다', async () => {
    const { p, seen } = answering(200, {});
    assert.equal(await p.close(order), true);
    assert.deepEqual(seen, ['POST /v1/checkout/sessions/cs_test_1/expire']);
  });
  it('Stripe가 못 닫는다면 — 이미 만료면 참, 그 사이 결제됐으면 거짓', async () => {
    assert.equal(await answering(400, { status: 'expired' }).p.close(order), true);
    assert.equal(await answering(400, { status: 'complete', payment_status: 'paid' }).p.close(order), false);
  });
});

describe('어느 결제사로 뜨나 · 운영에서 안 뜨는 설정', () => {
  it('비우면 개발은 가짜, 운영은 꺼짐', () => {
    assert.equal(payProviderChoice({}), 'fake');
    assert.equal(payProviderChoice({ SAMCHESS_ENV: 'production' }), 'off');
    assert.equal(payProviderChoice({ SAMCHESS_PAY_PROVIDER: 'toss' }), null);
  });
  it('운영에서 가짜 결제사면 안 뜬다', () => {
    assert.equal(payProblems({ SAMCHESS_ENV: 'production', SAMCHESS_PAY_PROVIDER: 'fake' }).length, 1);
    assert.deepEqual(payProblems({ SAMCHESS_PAY_PROVIDER: 'fake' }), []);
  });
  it('Stripe — 키 · 웹훅 비밀이 없으면 안 뜬다', () => {
    assert.equal(payProblems({ SAMCHESS_PAY_PROVIDER: 'stripe' }).length, 1);
    assert.equal(payProblems({ SAMCHESS_PAY_PROVIDER: 'stripe', STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_PUBLISHABLE_KEY: 'pk_test_x' }).length, 1);
    assert.deepEqual(payProblems({ SAMCHESS_PAY_PROVIDER: 'stripe', STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_PUBLISHABLE_KEY: 'pk_test_x', STRIPE_WEBHOOK_SECRET: SECRET }), []);
  });
  it('Stripe — 공개용 키가 없거나 비밀 키와 갈리면 안 뜬다. 까닭에 키 값이 없다', () => {
    const base = { SAMCHESS_PAY_PROVIDER: 'stripe', STRIPE_WEBHOOK_SECRET: SECRET };
    const none = payProblems({ ...base, STRIPE_SECRET_KEY: 'sk_test_x' });
    const mixed = payProblems({ ...base, STRIPE_SECRET_KEY: 'sk_live_x', STRIPE_PUBLISHABLE_KEY: 'pk_test_abc' });
    assert.deepEqual([none.length, mixed.length], [1, 1]);
    assert.doesNotMatch([...none, ...mixed].join(), /pk_test_abc|sk_live_x/);
    assert.equal(stripeProvider(stripeConfigFrom({ STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_PUBLISHABLE_KEY: 'pk_test_x' })!).publicKey, 'pk_test_x');
  });
  it('운영에서 Stripe 시험 키는 따로 허락해야 뜬다', () => {
    const base = { SAMCHESS_ENV: 'production', SAMCHESS_PAY_PROVIDER: 'stripe', STRIPE_WEBHOOK_SECRET: SECRET };
    assert.equal(payProblems({ ...base, STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_PUBLISHABLE_KEY: 'pk_test_x' }).length, 1);
    assert.deepEqual(payProblems({ ...base, STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_PUBLISHABLE_KEY: 'pk_test_x', SAMCHESS_PAY_TEST_OK: '1' }), []);
    assert.deepEqual(payProblems({ ...base, STRIPE_SECRET_KEY: 'sk_live_x', STRIPE_PUBLISHABLE_KEY: 'pk_live_x' }), []);
  });
});

describe('가짜 결제사', () => {
  it('결제창 → [결제하기] → 결제됨, 두 번은 못 누른다', async () => {
    const p = fakeProvider();
    const { window, txId } = await p.checkout(order({ provider: 'fake' }), 'http://api', null);
    assert.deepEqual(window, { frame: 'http://api/pay/fake/sc_abc' });
    assert.equal((await p.lookup(order({ provider: 'fake', provider_tx_id: txId }))).status, 'pending');
    assert.equal(p.pay('sc_abc'), true);
    assert.equal(p.pay('sc_abc'), false);
    const paid = await p.lookup(order({ provider: 'fake' }));
    assert.deepEqual([paid.status, paid.amount, paid.orderId], ['paid', 10_000, 'sc_abc']);
  });
  it('금액을 바꿔 결제(위조 흉내) · 실패', async () => {
    const p = fakeProvider();
    await p.checkout(order({ provider: 'fake' }), 'http://api', null);
    p.pay('sc_abc', 1_000);
    assert.equal((await p.lookup(order({ provider: 'fake' }))).amount, 1_000);
    const q = fakeProvider();
    await q.checkout(order({ provider: 'fake' }), 'http://api', null);
    assert.equal(q.fail('sc_abc'), true);
    assert.equal((await q.lookup(order({ provider: 'fake' }))).status, 'failed');
  });
  it('웹훅은 Stripe와 같은 서명으로', () => {
    const p = fakeProvider();
    assert.equal(p.parseWebhook({ 'stripe-signature': signStripePayload(BODY, SECRET, NOW) }, BODY, NOW), null);
    assert.equal(p.parseWebhook({ 'stripe-signature': signStripePayload(BODY, FAKE_WEBHOOK_SECRET, NOW) }, BODY, NOW)?.txId, 'cs_test_1');
  });
});

describe('환불 · 지불 거절 (2027-01-02)', () => {
  const CFG = { secretKey: 'sk_test_x', publishableKey: 'pk_test_x', webhookSecret: SECRET, managedPayments: false, apiVersion: null, prices: {} };
  const notice = (type: string, object: object) => stripeNotice(JSON.stringify({ id: 'evt', type, data: { object } }));
  /** 경로 → 답. 부른 것을 적는다 */
  const stripe = (answers: Record<string, unknown>, status = 200) => {
    const calls: { url: string; init: RequestInit }[] = [];
    const p = stripeProvider(CFG, (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      const key = Object.keys(answers).find((k) => url.includes(k));
      return new Response(JSON.stringify(key ? answers[key] : { data: [], has_more: false }), { status });
    }) as unknown as typeof fetch);
    return { p, calls };
  };

  it('사건은 결제 번호로 잇는다 — 글자든 펼친 객체든, 결제와 무관한 사건은 안 잇는다', () => {
    assert.equal(notice('refund.created', { id: 're_1', object: 'refund', payment_intent: 'pi_1' }).paymentId, 'pi_1');
    assert.equal(notice('charge.refunded', { id: 'ch_1', object: 'charge', payment_intent: 'pi_1' }).paymentId, 'pi_1');
    assert.equal(notice('charge.dispute.closed', { id: 'dp_1', object: 'dispute', payment_intent: { id: 'pi_1' } }).paymentId, 'pi_1');
    assert.equal(notice('charge.succeeded', { id: 'ch_1', object: 'charge', payment_intent: 'pi_1' }).paymentId, undefined);
  });
  it('되돌림 — 실패 · 취소된 환불은 빼고, 쪽을 넘기며 다 읽는다', async () => {
    const { p } = stripe({
      '/payment_intents/': { latest_charge: { amount: 199 } },
      'starting_after=re_2': { data: [{ id: 're_3', amount: 99, status: 'pending' }], has_more: false },
      '/refunds?': { data: [{ id: 're_1', amount: 100, status: 'succeeded' }, { id: 're_2', amount: 199, status: 'failed' }], has_more: true },
      '/disputes?': { data: [{ id: 'dp_1', status: 'won', amount: 199, currency: 'usd', created: 1 }], has_more: false },
    });
    assert.deepEqual(await p.reversal(order({ payment_id: 'pi_1' })), {
      paymentId: 'pi_1', charged: 199, refunded: 199, disputes: [{ id: 'dp_1', status: 'won', amount: 199, currency: 'USD', openedAtMs: 1000 }],
    });
  });
  it('환불 — 같은 열쇠를 머리에 싣고, 4xx는 거절 · 5xx는 못 닿음', async () => {
    const good = stripe({ '/refunds': { id: 're_1' } });
    await good.p.refund(order({ payment_id: 'pi_1' }), 65, 'refund-k');
    assert.equal(new URLSearchParams(String(good.calls[0]!.init.body)).get('amount'), '65');
    await good.p.refund(order({ payment_id: 'pi_1' }), null, 'k2');
    assert.equal(new URLSearchParams(String(good.calls[1]!.init.body)).get('amount'), null, '전부면 금액을 안 적는다');
    assert.equal((good.calls[0]!.init.headers as Record<string, string>)['Idempotency-Key'], 'refund-k');
    assert.match(String(good.calls[0]!.init.body), /payment_intent=pi_1/);
    await assert.rejects(stripe({}, 400).p.refund(order({ payment_id: 'pi_1' }), null, 'k'), ProviderRefused);
    await assert.rejects(stripe({}, 500).p.refund(order({ payment_id: 'pi_1' }), null, 'k'), (e) => e instanceof ProviderUnavailable && !(e instanceof ProviderRefused));
  });
});
