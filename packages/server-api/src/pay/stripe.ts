/**
 * **Stripe Checkout 어댑터** (2026-12-20) — Checkout(`mode=payment`)을 **게임 안에** 띄운다(2026-12-27 ③-4, `ui_mode=embedded_page` ·
 * `redirect_on_completion=never`). 그전에는 Stripe 주소로 보냈다가 돌아오게 했는데, 돌아오면 게임이 처음부터 다시 켜졌다(12-26 기획자).
 * 나갔다 와야만 하는 결제 수단은 `never`가 스스로 뺀다. 화면 쪽은 `client/src/meta/stripeJs.ts` · `screens/PayWindow.tsx`.
 *
 * 2026-12-20 Stripe 문서에서 확인한 것(다시 볼 때 여기를 고친다):
 * - 세션 만들기 `POST /v1/checkout/sessions`(form-encoded) — `mode` · `line_items` · `ui_mode` · `redirect_on_completion` · `client_reference_id`(200자) ·
 *   `metadata` · `expires_at`(만든 뒤 30분 ~ 24시간) · `locale`(`auto` 가능, 몽골어 `mn`은 목록에 없다 → `auto`).
 * - 다시 묻기 `GET /v1/checkout/sessions/{id}` — `status`(open · complete · expired) · `payment_status`(paid · unpaid · no_payment_required) ·
 *   `amount_subtotal` · `currency` · `client_reference_id`. `expand[]=payment_intent.latest_charge.balance_transaction`이면
 *   잔액 거래의 `amount` · `currency`(우리 계좌 통화 — AUD, 결제 순간 환율로 바꾼 금액, 수수료 전)가 따라온다 — 관리자 「누적 결제」의 AUD(결정 22).
 *   **2026-12-26 샌드박스 실측**: 펼쳐진다. 다만 웹훅(결제 1 ~ 2초 뒤)이 물을 때는 대개 아직 없다 — AUD를 비우고 지급하고, `lateAud.ts`가 5분마다 채운다.
 *   현지 통화(AU$)로 내도 세션 `currency` · `amount_subtotal`은 usd로 남는다(현지 금액은 `presentment_details`).
 * - 웹훅 서명 — 머리 `Stripe-Signature: t=…,v1=…`(v1이 여럿일 수 있다 — 비밀을 바꾸는 동안), 서명할 글은 `{t}.{몸통 원문}`,
 *   HMAC-SHA256(엔드포인트의 `whsec_…`), 시각 허용 5분, 상수 시간 비교. 같은 사건이 두 번 올 수 있고 순서도 보장하지 않는다.
 * - 지급은 웹훅 · 화면의 확정 둘 다에서 같은 함수를 부르고 멱등이어야 한다(`checkout.session.completed` ·
 *   `checkout.session.async_payment_succeeded` · `…_failed`). 화면이 닫힐 수도 있어 웹훅이 반드시 있어야 한다.
 * - Adaptive Pricing(나라 통화로 보여 주기)은 대시보드에서 켜고, 세션 · 결제의 금액은 원래 통화로 남는다 — 그래서 주문과 맞출 수 있다.
 * - Managed Payments(Stripe가 판매자) — API 버전 `2025-03-31.basil` 이상, 상품의 세금 코드가 「Managed Payments 가능」이어야 한다(`STRIPE_TAX_CODE`).
 *   **대시보드의 기본값이 「켬」이면 안 적은 세션도 켠 것이 된다** — 세금 코드가 없으면 세션 만들기가 400으로 거절된다(2026-12-26 샌드박스 실측).
 *   그래서 `managed_payments[enabled]`는 켜든 끄든 **언제나 적는다**. 세션에 바로 적은 가격(`price_data`)으로도 된다(실측) — `STRIPE_PRICES`는 없어도 된다.
 *   세금은 **값에 포함한다**(`tax_behavior=inclusive`, 2026-12-26 결정 36 — 안 적으면 위에 얹혀 호주에서 US$1.99가 2.19였다). 정산 금액에서는 세금 몫을 뺀다(`withoutTax`).
 *   `STRIPE_PRICES`로 미리 만든 가격을 쓰면 그 Price에 「세금 포함」을 대시보드에서 적어야 한다 — 세션이 못 덮는다.
 *
 * - **환불 · 지불 거절** (2027-01-02 문서) — 사건은 세션이 아니라 `payment_intent`를 가리킨다: `refund.created · updated · failed`(객체 refund) ·
 *   `charge.refunded`(객체 charge) · `charge.dispute.created · updated · closed · funds_withdrawn · funds_reinstated`(객체 dispute). 몸통은 안 믿고
 *   `reversal()`이 결제 · 환불 · 지불 거절을 다시 묻는다. 성공한 환불도 뒤에 실패할 수 있다(`refund.failed`). `warning_*`는 은행의 문의일 뿐이라 돈이 안 빠진다.
 *
 * 환경 변수(서버만, 운영 값은 `.env.production`): `STRIPE_SECRET_KEY`(sk_test_ · sk_live_ · rk_…) · `STRIPE_PUBLISHABLE_KEY`(pk_…, 화면에 내려간다) · `STRIPE_WEBHOOK_SECRET`(whsec_…) ·
 * `STRIPE_MANAGED_PAYMENTS=1` · `STRIPE_API_VERSION` · `STRIPE_PRICES`(JSON `{"gold35":"price_…"}`).
 *
 * 라이브러리(`stripe` 패키지) 없이 REST로 부른다 — 쓰는 길이 셋뿐이고, 의존성을 늘리지 않는다.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { OrderRow, PaymentProvider, ProviderPayment, WebhookNotice } from './provider.ts';
import { ProviderRefused, ProviderUnavailable } from './provider.ts';
import { PAY_CHECKOUT_MINUTES } from '@samchess/meta';

/** 스타트업 패키지의 결제창 이름 */
const PACK_LINE: Record<string, string> = { packHahu: 'Xiahou Brothers Pack', packSama: 'Sima Brothers Pack', packWonso: "Yuan Shao's Champions Pack" };

const API = 'https://api.stripe.com/v1';

/** 서명 시각 허용 — Stripe 공식 라이브러리의 기본값 */
export const STRIPE_SIGNATURE_TOLERANCE_S = 300;

/**
 * **웹훅 서명 확인** — 맞으면 참. 순수 함수다(시각은 밖에서).
 * 서명 머리의 칸 순서에 기대지 않고, 모르는 칸(v0 · 디버그 칸)은 무시하고, v1 중 하나라도 맞으면 된다.
 */
export function verifyStripeSignature(header: string | undefined, rawBody: string, secret: string, nowMs: number): boolean {
  if (!header || !secret) return false;
  let t: number | null = null;
  const v1: string[] = [];
  for (const part of header.split(',')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (k === 't' && /^\d+$/.test(v)) t = Number(v);
    else if (k === 'v1') v1.push(v);
  }
  if (t === null || v1.length === 0) return false;
  if (Math.abs(nowMs / 1000 - t) > STRIPE_SIGNATURE_TOLERANCE_S) return false;
  const expected = createHmac('sha256', secret).update(`${t}.${rawBody}`, 'utf8').digest();
  return v1.some((sig) => {
    if (!/^[0-9a-f]+$/i.test(sig)) return false;
    const got = Buffer.from(sig, 'hex');
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
}

/** 회귀 · 스모크가 진짜 Stripe처럼 서명한 머리를 만든다 */
export function signStripePayload(rawBody: string, secret: string, nowMs: number): string {
  const t = Math.floor(nowMs / 1000);
  return `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${rawBody}`, 'utf8').digest('hex')}`;
}

/** Checkout 세션 → 결제사가 말한 결제. 순수 함수 */
export function sessionToPayment(s: {
  status?: string; payment_status?: string; amount_subtotal?: number | null; currency?: string | null; client_reference_id?: string | null;
  payment_intent?: unknown; amount_total?: number | null; total_details?: { amount_tax?: number | null } | null;
}): ProviderPayment {
  const paid = s.status === 'complete' && (s.payment_status === 'paid' || s.payment_status === 'no_payment_required');
  const failed = s.status === 'expired';
  const settle = paid ? withoutTax(settleOf(s.payment_intent), s.amount_total, s.total_details?.amount_tax) : null;
  return {
    status: paid ? 'paid' : failed ? 'failed' : 'pending',
    orderId: s.client_reference_id ?? null,
    currency: (s.currency ?? '').toUpperCase(),
    amount: typeof s.amount_subtotal === 'number' ? s.amount_subtotal : -1,
    ...(failed ? { failCode: 'expired' } : {}),
    ...(settle ? { settle } : {}),
    ...(paymentIdOf(s.payment_intent) ? { paymentId: paymentIdOf(s.payment_intent)! } : {}),
    raw: s,
  };
}

/** `pi_…` — 펼쳤으면 객체, 아니면 글자다 */
const paymentIdOf = (pi: unknown): string | null => {
  const id = typeof pi === 'string' ? pi : (pi as { id?: unknown } | null | undefined)?.id;
  return typeof id === 'string' ? id : null;
};

/**
 * 정산 금액에서 세금 몫을 뺀다 — Managed Payments면 잔액 거래에 **Stripe가 대신 걷어 내는 세금**까지 들어 있다(그 몫은 수수료 칸으로 빠져 우리에게
 * 안 온다). 2026-12-26 실측: US$1.99 + GST 0.20 → 잔액 거래 A$3.36, 세금 없이 산 같은 상품은 A$3.05. 세금이 없으면 그대로
 */
function withoutTax<T extends { amount: number }>(settle: T | null, total: number | null | undefined, tax: number | null | undefined): T | null {
  if (!settle || !total || !tax || tax <= 0 || tax >= total) return settle;
  return { ...settle, amount: Math.round(settle.amount * (total - tax) / total) };
}

/** 펼친 결제 의도 → 잔액 거래의 금액 · 통화. 안 펼쳐졌거나(문자열 id) 아직 없으면 `null` */
function settleOf(pi: unknown): { currency: string; amount: number; rate?: number } | null {
  const charge = (pi as { latest_charge?: unknown } | null | undefined)?.latest_charge;
  const bt = (charge as { balance_transaction?: unknown } | null | undefined)?.balance_transaction as
    { amount?: unknown; currency?: unknown; exchange_rate?: unknown } | null | undefined;
  if (!bt || typeof bt !== 'object' || typeof bt.amount !== 'number' || typeof bt.currency !== 'string') return null;
  // 환율 — 결제 통화와 정산 통화가 같으면 Stripe가 `null`을 준다
  const rate = typeof bt.exchange_rate === 'number' && bt.exchange_rate > 0 ? bt.exchange_rate : undefined;
  return { currency: bt.currency.toUpperCase(), amount: bt.amount, ...(rate !== undefined ? { rate } : {}) };
}

/**
 * 상품의 세금 코드 — 「Video Games - downloaded - non subscription - with permanent rights」. Managed Payments일 때만 세션에 적는다.
 * 게임 안 재화 전용 코드는 Managed Payments 목록에 없어 게임 코드를 골랐다(2026-12-26 — 운영에서 켜기 전에 기획자가 확인할 값)
 */
export const STRIPE_TAX_CODE = 'txcd_10201000';

/** 이 게임의 언어 → Stripe 결제창 언어. 목록에 없으면 `auto`(브라우저 언어) */
const LOCALES: Record<string, string> = {
  ko: 'ko', en: 'en', ja: 'ja', it: 'it', es_419: 'es-419', pt_BR: 'pt-BR', pt_PT: 'pt', zh_Hans: 'zh', zh_Hant: 'zh-TW',
};
export const stripeLocale = (lang: string | null): string => (lang && LOCALES[lang]) || 'auto';

/** 결제사가 다룰 이름 — 결제창에 보인다(언어와 무관하게 같은 꼴) */
const lineName = (order: OrderRow): string => (order.kind === 'gold' ? `SamChess Gold ×${order.gold}` : order.kind === 'stipend' ? 'SamChess Stipend (30 days)' : order.kind === 'starter' ? `SamChess ${PACK_LINE[order.product_id] ?? 'Starter Pack'}` : order.kind === 'pass' ? 'SamChess Season Pass' : `SamChess ${order.product_id}`);

export interface StripeConfig {
  secretKey: string;
  /** 공개용 키(`pk_…`) — `/pay/config`에 실려 화면이 결제창을 그린다 */
  publishableKey: string;
  webhookSecret: string;
  managedPayments: boolean;
  apiVersion: string | null;
  /** 상품 id → 미리 만든 Price id(Managed Payments용). 없으면 가격을 세션에 바로 적는다(`price_data`) */
  prices: Record<string, string>;
}

/** 환경 변수 → 설정. 키가 없으면 `null` */
export function stripeConfigFrom(env: Record<string, string | undefined>): StripeConfig | null {
  const secretKey = env['STRIPE_SECRET_KEY'] ?? '';
  if (!secretKey) return null;
  let prices: Record<string, string> = {};
  if (env['STRIPE_PRICES']) {
    const parsed = JSON.parse(env['STRIPE_PRICES']) as unknown;
    if (!parsed || typeof parsed !== 'object' || Object.values(parsed).some((v) => typeof v !== 'string')) {
      throw new Error('STRIPE_PRICES는 {"상품 id": "price_…"} 꼴의 JSON이다');
    }
    prices = parsed as Record<string, string>;
  }
  return {
    secretKey,
    publishableKey: env['STRIPE_PUBLISHABLE_KEY'] ?? '',
    webhookSecret: env['STRIPE_WEBHOOK_SECRET'] ?? '',
    managedPayments: env['STRIPE_MANAGED_PAYMENTS'] === '1',
    apiVersion: env['STRIPE_API_VERSION'] || null,
    prices,
  };
}

/** 세션을 만드는 몸통 — 순수 함수(회귀가 본다) */
export function checkoutForm(cfg: StripeConfig, order: OrderRow, locale: string | null, nowMs: number): URLSearchParams {
  const f = new URLSearchParams();
  f.set('mode', 'payment');
  f.set('line_items[0][quantity]', '1');
  const price = cfg.prices[order.product_id];
  if (price) {
    f.set('line_items[0][price]', price);
  } else {
    f.set('line_items[0][price_data][currency]', order.currency.toLowerCase());
    f.set('line_items[0][price_data][unit_amount]', String(order.amount));
    f.set('line_items[0][price_data][product_data][name]', lineName(order));
    // 게임에 적힌 값이 곧 내는 값(결정 36) — 세금은 그 안에서 뗀다
    f.set('line_items[0][price_data][tax_behavior]', 'inclusive');
    if (cfg.managedPayments) f.set('line_items[0][price_data][product_data][tax_code]', STRIPE_TAX_CODE);
  }
  f.set('ui_mode', 'embedded_page');
  f.set('redirect_on_completion', 'never');
  f.set('client_reference_id', order.order_id);
  f.set('metadata[order_id]', order.order_id);
  f.set('metadata[product_id]', order.product_id);
  f.set('payment_intent_data[metadata][order_id]', order.order_id);
  // 최소 30분 — 시계 어긋남에 걸리지 않게 1분 더
  f.set('expires_at', String(Math.floor(nowMs / 1000) + (PAY_CHECKOUT_MINUTES + 1) * 60));
  f.set('locale', stripeLocale(locale));
  // 끌 때도 적는다 — 안 적으면 대시보드의 기본값을 따른다(머리말)
  f.set('managed_payments[enabled]', String(cfg.managedPayments));
  return f;
}

export function stripeProvider(cfg: StripeConfig, fetchFn: typeof fetch = fetch): PaymentProvider {
  const headers = (extra: Record<string, string> = {}): Record<string, string> => ({
    Authorization: `Bearer ${cfg.secretKey}`,
    ...(cfg.apiVersion ? { 'Stripe-Version': cfg.apiVersion } : {}),
    ...extra,
  });
  const call = async (path: string, init: RequestInit): Promise<Record<string, unknown>> => {
    let res: Response;
    try {
      res = await fetchFn(`${API}${path}`, init);
    } catch (e) {
      throw new ProviderUnavailable(`Stripe에 못 닿았다 — ${(e as Error).message}`);
    }
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const err = (body['error'] as { message?: string; code?: string } | undefined) ?? {};
      // 5xx · 429는 잠깐의 일, 4xx는 우리 잘못(키 · 몸통) — 둘 다 이 주문은 지금 못 한다
      const Kind = res.status >= 500 || res.status === 429 || res.status === 409 ? ProviderUnavailable : ProviderRefused;
      throw new Kind(`Stripe ${res.status} ${err.code ?? ''} ${err.message ?? ''}`.trim());
    }
    return body;
  };
  const get = (path: string): Promise<Record<string, unknown>> => call(path, { method: 'GET', headers: headers() });
  /** 목록 한 벌 — 100개씩, 아무리 많아도 `pages`쪽 */
  const list = async (path: string, pages = 20): Promise<Record<string, unknown>[]> => {
    const out: Record<string, unknown>[] = [];
    for (let i = 0; i < pages; i++) {
      const last = out.at(-1)?.['id'];
      const r = await get(`${path}&limit=100${typeof last === 'string' ? `&starting_after=${encodeURIComponent(last)}` : ''}`);
      out.push(...(r['data'] as Record<string, unknown>[] ?? []));
      if (r['has_more'] !== true) return out;
    }
    // 잘린 목록을 「다 봤다」로 넘기지 않는다 — 부르는 쪽이 실패로 적는다
    throw new ProviderUnavailable(`Stripe 목록이 너무 길다 — ${path.split('?')[0]}`);
  };
  const paymentOf = async (order: OrderRow): Promise<string | null> => {
    if (order.payment_id) return order.payment_id;
    if (!order.provider_tx_id) return null;
    return paymentIdOf((await get(`/checkout/sessions/${encodeURIComponent(order.provider_tx_id)}`))['payment_intent']);
  };
  return {
    id: 'stripe',
    test: /^(sk|rk)_test_/.test(cfg.secretKey),
    publicKey: cfg.publishableKey || null,
    async checkout(order, _self, locale) {
      const s = await call('/checkout/sessions', {
        method: 'POST',
        // 같은 주문으로 두 번 부르면(재시도) 같은 세션 — 결제창이 둘 생기지 않는다
        headers: headers({ 'Content-Type': 'application/x-www-form-urlencoded', 'Idempotency-Key': `checkout-${order.order_id}` }),
        body: checkoutForm(cfg, order, locale, Date.now()).toString(),
      });
      if (typeof s['id'] !== 'string' || typeof s['client_secret'] !== 'string') throw new ProviderUnavailable('Stripe가 세션 id · client_secret을 안 줬다');
      return { txId: s['id'], window: { clientSecret: s['client_secret'] } };
    },
    async lookup(order) {
      if (!order.provider_tx_id) return { status: 'pending', orderId: order.order_id, currency: order.currency, amount: order.amount, raw: null };
      const s = await call(`/checkout/sessions/${encodeURIComponent(order.provider_tx_id)}?expand[]=payment_intent.latest_charge.balance_transaction`,
        { method: 'GET', headers: headers() });
      return sessionToPayment(s as Parameters<typeof sessionToPayment>[0]);
    },
    async close(order) {
      if (!order.provider_tx_id) return false;
      try {
        await call(`/checkout/sessions/${encodeURIComponent(order.provider_tx_id)}/expire`, { method: 'POST', headers: headers() });
        return true;
      } catch (e) {
        if (!(e instanceof ProviderUnavailable)) throw e;
        // 열려 있는 세션만 닫힌다 — 이미 만료됐나, 그 사이 결제됐나는 다시 물어 가른다(못 닿으면 여기서 던진다)
        return (await this.lookup(order)).status === 'failed';
      }
    },
    async reversal(order) {
      const pi = await paymentOf(order);
      if (!pi) return null;
      const q = `payment_intent=${encodeURIComponent(pi)}`;
      const [intent, refunds, disputes] = await Promise.all([
        get(`/payment_intents/${encodeURIComponent(pi)}?expand[]=latest_charge`), list(`/refunds?${q}`), list(`/disputes?${q}`),
      ]);
      const charged = (intent['latest_charge'] as { amount?: unknown } | null)?.amount;
      if (typeof charged !== 'number') return null;
      return {
        paymentId: pi, charged,
        refunded: refunds.reduce((n, r) => (r['status'] === 'failed' || r['status'] === 'canceled' ? n : n + Number(r['amount'])), 0),
        disputes: disputes.map((d) => ({
          id: String(d['id']), status: String(d['status']), amount: Number(d['amount']), currency: String(d['currency']).toUpperCase(), openedAtMs: Number(d['created']) * 1000,
        })),
      };
    },
    async refund(order, amount, key) {
      const pi = await paymentOf(order);
      if (!pi) throw new ProviderRefused('결제사에 이 주문의 결제가 없다');
      const f = new URLSearchParams({ payment_intent: pi, reason: 'requested_by_customer', 'metadata[order_id]': order.order_id, ...(amount === null ? {} : { amount: String(amount) }) });
      await call('/refunds', { method: 'POST', headers: headers({ 'Content-Type': 'application/x-www-form-urlencoded', 'Idempotency-Key': key }), body: f.toString() });
    },
    async recentReversals(sinceMs) {
      const q = `created[gte]=${Math.floor(sinceMs / 1000)}`;
      const rows = (await Promise.all([list(`/refunds?${q}`), list(`/disputes?${q}`)])).flat();
      return [...new Set(rows.map((r) => paymentIdOf(r['payment_intent'])).filter((x) => x !== null))];
    },
    async txOf(paymentId) {
      const s = (await get(`/checkout/sessions?payment_intent=${encodeURIComponent(paymentId)}`))['data'] as { id?: unknown }[] | undefined;
      return typeof s?.[0]?.id === 'string' ? s[0].id : null;
    },
    parseWebhook(h, rawBody, nowMs) {
      const sig = h['stripe-signature'];
      if (!verifyStripeSignature(Array.isArray(sig) ? sig[0] : sig, rawBody, cfg.webhookSecret, nowMs)) return null;
      return stripeNotice(rawBody);
    },
  };
}

/** 서명이 맞은 몸통 → 다시 물을 결제. Checkout 세션 사건은 증표로, 환불 · 지불 거절 사건은 결제 번호로 잇는다 */
export function stripeNotice(rawBody: string): WebhookNotice {
  const ev = JSON.parse(rawBody) as { id?: string; type?: string; data?: { object?: { id?: string; object?: string; payment_intent?: unknown } } };
  const obj = ev.data?.object;
  const type = ev.type ?? '';
  const txId = type.startsWith('checkout.session.') && obj?.object === 'checkout.session' && typeof obj.id === 'string' ? obj.id : null;
  const back = type === 'charge.refunded' || type.startsWith('refund.') || type.startsWith('charge.refund.') || type.startsWith('charge.dispute.');
  const paymentId = back ? paymentIdOf(obj?.payment_intent) : null;
  return { eventId: ev.id ?? null, type, txId, ...(paymentId ? { paymentId } : {}), body: ev };
}
