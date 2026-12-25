/**
 * **Stripe Checkout 어댑터** (2026-12-20) — 결제사가 띄우는 결제창(Checkout, `mode=payment`)으로 보냈다가 돌아오게 한다.
 * 임베드 화면을 안 쓰는 까닭은 설계안 §4 — 이 게임은 어느 화면에도 스크롤이 없고 글자 하한 · 열 언어 규칙이 있어 남의 UI를 판 안에 못 넣는다.
 *
 * 2026-12-20 Stripe 문서에서 확인한 것(다시 볼 때 여기를 고친다):
 * - 세션 만들기 `POST /v1/checkout/sessions`(form-encoded) — `mode` · `line_items` · `success_url` · `cancel_url` · `client_reference_id`(200자) ·
 *   `metadata` · `expires_at`(만든 뒤 30분 ~ 24시간) · `locale`(`auto` 가능, 몽골어 `mn`은 목록에 없다 → `auto`).
 * - 다시 묻기 `GET /v1/checkout/sessions/{id}` — `status`(open · complete · expired) · `payment_status`(paid · unpaid · no_payment_required) ·
 *   `amount_subtotal` · `currency` · `client_reference_id`. `expand[]=payment_intent.latest_charge.balance_transaction`이면
 *   잔액 거래의 `amount` · `currency`(우리 계좌 통화 — AUD, 결제 순간 환율로 바꾼 금액, 수수료 전)가 따라온다 — 관리자 「누적 결제」의 AUD(결정 22).
 *   잔액 거래는 결제 직후 잠깐 비어 있을 수 있다(그때는 AUD를 비우고 지급한다). ※ 2026-12-20 문서 확인이 아니라 API 모양에서 짠 것 — 시험 키로 확인할 것
 * - 웹훅 서명 — 머리 `Stripe-Signature: t=…,v1=…`(v1이 여럿일 수 있다 — 비밀을 바꾸는 동안), 서명할 글은 `{t}.{몸통 원문}`,
 *   HMAC-SHA256(엔드포인트의 `whsec_…`), 시각 허용 5분, 상수 시간 비교. 같은 사건이 두 번 올 수 있고 순서도 보장하지 않는다.
 * - 지급은 웹훅 · 돌아온 화면 둘 다에서 같은 함수를 부르고 멱등이어야 한다(`checkout.session.completed` ·
 *   `checkout.session.async_payment_succeeded` · `…_failed`). 돌아오는 화면은 안 열릴 수도 있어 웹훅이 반드시 있어야 한다.
 * - Adaptive Pricing(나라 통화로 보여 주기)은 대시보드에서 켜고, 세션 · 결제의 금액은 원래 통화로 남는다 — 그래서 주문과 맞출 수 있다.
 * - Managed Payments(Stripe가 판매자) — 세션에 `managed_payments[enabled]=true`, API 버전 `2025-03-31.basil` 이상, 대시보드 활성화,
 *   상품의 세금 코드가 「Managed Payments 가능」이어야 한다. 예시는 미리 만든 Price id를 쓴다 → `STRIPE_PRICES`로 상품마다 Price id를 줄 수 있다.
 *   세금은 가격 위에 얹힐 수 있어 금액은 `amount_subtotal`(세금 전)로 맞춘다.
 *
 * 환경 변수(서버만, 운영 값은 `.env.production`): `STRIPE_SECRET_KEY`(sk_test_ · sk_live_ · rk_…) · `STRIPE_WEBHOOK_SECRET`(whsec_…) ·
 * `STRIPE_MANAGED_PAYMENTS=1` · `STRIPE_API_VERSION` · `STRIPE_PRICES`(JSON `{"gold35":"price_…"}`).
 *
 * 라이브러리(`stripe` 패키지) 없이 REST로 부른다 — 쓰는 길이 셋뿐이고, 의존성을 늘리지 않는다.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { CheckoutUrls, OrderRow, PaymentProvider, ProviderPayment, WebhookNotice } from './provider.ts';
import { ProviderUnavailable } from './provider.ts';
import { PAY_CHECKOUT_MINUTES } from '@samchess/meta';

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
  payment_intent?: unknown;
}): ProviderPayment {
  const paid = s.status === 'complete' && (s.payment_status === 'paid' || s.payment_status === 'no_payment_required');
  const failed = s.status === 'expired';
  const settle = paid ? settleOf(s.payment_intent) : null;
  return {
    status: paid ? 'paid' : failed ? 'failed' : 'pending',
    orderId: s.client_reference_id ?? null,
    currency: (s.currency ?? '').toUpperCase(),
    amount: typeof s.amount_subtotal === 'number' ? s.amount_subtotal : -1,
    ...(failed ? { failCode: 'expired' } : {}),
    ...(settle ? { settle } : {}),
    raw: s,
  };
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

/** 이 게임의 언어 → Stripe 결제창 언어. 목록에 없으면 `auto`(브라우저 언어) */
const LOCALES: Record<string, string> = {
  ko: 'ko', en: 'en', ja: 'ja', it: 'it', es_419: 'es-419', pt_BR: 'pt-BR', pt_PT: 'pt', zh_Hans: 'zh', zh_Hant: 'zh-TW',
};
export const stripeLocale = (lang: string | null): string => (lang && LOCALES[lang]) || 'auto';

/** 결제사가 다룰 이름 — 결제창에 보인다(언어와 무관하게 같은 꼴) */
const lineName = (order: OrderRow): string => (order.kind === 'gold' ? `SamChess Gold ×${order.gold}` : order.kind === 'stipend' ? 'SamChess Stipend (30 days)' : order.kind === 'starter' ? 'SamChess Starter Pack' : order.kind === 'pass' ? 'SamChess Season Pass' : `SamChess ${order.product_id}`);

export interface StripeConfig {
  secretKey: string;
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
    webhookSecret: env['STRIPE_WEBHOOK_SECRET'] ?? '',
    managedPayments: env['STRIPE_MANAGED_PAYMENTS'] === '1',
    apiVersion: env['STRIPE_API_VERSION'] || null,
    prices,
  };
}

/** 세션을 만드는 몸통 — 순수 함수(회귀가 본다) */
export function checkoutForm(cfg: StripeConfig, order: OrderRow, urls: CheckoutUrls, locale: string | null, nowMs: number): URLSearchParams {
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
  }
  f.set('success_url', urls.success);
  f.set('cancel_url', urls.cancel);
  f.set('client_reference_id', order.order_id);
  f.set('metadata[order_id]', order.order_id);
  f.set('metadata[product_id]', order.product_id);
  f.set('payment_intent_data[metadata][order_id]', order.order_id);
  // 최소 30분 — 시계 어긋남에 걸리지 않게 1분 더
  f.set('expires_at', String(Math.floor(nowMs / 1000) + (PAY_CHECKOUT_MINUTES + 1) * 60));
  f.set('locale', stripeLocale(locale));
  if (cfg.managedPayments) f.set('managed_payments[enabled]', 'true');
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
      throw new ProviderUnavailable(`Stripe ${res.status} ${err.code ?? ''} ${err.message ?? ''}`.trim());
    }
    return body;
  };
  return {
    id: 'stripe',
    test: /^(sk|rk)_test_/.test(cfg.secretKey),
    async checkout(order, urls, locale) {
      const s = await call('/checkout/sessions', {
        method: 'POST',
        // 같은 주문으로 두 번 부르면(재시도) 같은 세션 — 결제창이 둘 생기지 않는다
        headers: headers({ 'Content-Type': 'application/x-www-form-urlencoded', 'Idempotency-Key': `checkout-${order.order_id}` }),
        body: checkoutForm(cfg, order, urls, locale, Date.now()).toString(),
      });
      if (typeof s['id'] !== 'string' || typeof s['url'] !== 'string') throw new ProviderUnavailable('Stripe가 세션 id · 주소를 안 줬다');
      return { txId: s['id'], url: s['url'] };
    },
    async lookup(order) {
      if (!order.provider_tx_id) return { status: 'pending', orderId: order.order_id, currency: order.currency, amount: order.amount, raw: null };
      const s = await call(`/checkout/sessions/${encodeURIComponent(order.provider_tx_id)}?expand[]=payment_intent.latest_charge.balance_transaction`,
        { method: 'GET', headers: headers() });
      return sessionToPayment(s as Parameters<typeof sessionToPayment>[0]);
    },
    parseWebhook(h, rawBody, nowMs) {
      const sig = h['stripe-signature'];
      if (!verifyStripeSignature(Array.isArray(sig) ? sig[0] : sig, rawBody, cfg.webhookSecret, nowMs)) return null;
      return stripeNotice(rawBody);
    },
  };
}

/** 서명이 맞은 몸통 → 다시 물을 결제. Checkout 세션 사건만 결제와 잇는다 */
export function stripeNotice(rawBody: string): WebhookNotice {
  const ev = JSON.parse(rawBody) as { id?: string; type?: string; data?: { object?: { id?: string; object?: string } } };
  const obj = ev.data?.object;
  const type = ev.type ?? '';
  const txId = type.startsWith('checkout.session.') && obj?.object === 'checkout.session' && typeof obj.id === 'string' ? obj.id : null;
  return { eventId: ev.id ?? null, type, txId, body: ev };
}
