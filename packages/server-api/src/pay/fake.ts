/**
 * **가짜 결제사** (2026-12-20) — 개발 · 회귀 · 스모크용. 진짜 결제사처럼 「결제창으로 갔다가 돌아온다」를 그대로 지나서,
 * 결제사 계정 없이도 흐름 전체(주문 → 결제창 → 돌아옴 → 확정 → 지급)를 끝까지 시험한다.
 *
 * 게임 API가 `GET /pay/fake/:orderId`에 단추 셋([결제하기] · [실패] · [창 닫기])짜리 결제창을 띄운다(`routes.ts`).
 * 결제 상태는 **이 프로세스의 메모리에만** 있다 — 서버를 다시 띄우면 잊는다(개발용이라 그것으로 된다).
 * **운영(`SAMCHESS_ENV=production`)에서는 고르면 서버가 안 뜬다**(`environment.ts`의 `payProblems`).
 *
 * 금액을 바꿔 「결제한다」를 할 수 있다(`pay(…, amount)`) — 「1,000원 내고 5만 원 꾸러미」를 막는지 깨 보는 자리.
 */
import type { CheckoutUrls, OrderRow, PaymentProvider, ProviderPayment } from './provider.ts';
import { stripeNotice, verifyStripeSignature } from './stripe.ts';

interface FakeSession {
  orderId: string;
  currency: string;
  amount: number;
  status: 'open' | 'paid' | 'failed';
  urls: CheckoutUrls;
}

/** 가짜 웹훅의 서명 비밀 — 진짜 Stripe와 같은 서명 방식으로 받는다(회귀 · 스모크가 위조 · 재전송을 깨 본다) */
export const FAKE_WEBHOOK_SECRET = 'whsec_fake_samchess_dev';

export interface FakeProvider extends PaymentProvider {
  /** 결제창의 단추 — 결제했다(금액을 바꿔 위조를 흉내 낼 수 있다) · 실패했다. 돌아갈 주소를 돌려준다 */
  pay(orderId: string, amount?: number): string | null;
  fail(orderId: string): string | null;
  /** 창 닫기 — 돌아갈 주소만 */
  cancelUrl(orderId: string): string | null;
  session(orderId: string): Readonly<FakeSession> | undefined;
}

export function fakeProvider(): FakeProvider {
  const sessions = new Map<string, FakeSession>();
  const txOf = (orderId: string): string => `fake_${orderId}`;
  return {
    id: 'fake',
    test: true,
    async checkout(order: OrderRow, urls: CheckoutUrls) {
      sessions.set(order.order_id, { orderId: order.order_id, currency: order.currency, amount: order.amount, status: 'open', urls });
      return { txId: txOf(order.order_id), url: `${urls.self}/pay/fake/${encodeURIComponent(order.order_id)}` };
    },
    async lookup(order: OrderRow): Promise<ProviderPayment> {
      const s = sessions.get(order.order_id);
      if (!s) return { status: 'pending', orderId: order.order_id, currency: order.currency, amount: order.amount, raw: null };
      return {
        status: s.status === 'paid' ? 'paid' : s.status === 'failed' ? 'failed' : 'pending',
        orderId: s.orderId, currency: s.currency, amount: s.amount,
        ...(s.status === 'failed' ? { failCode: 'fake_declined' } : {}),
        ...(s.status === 'paid' ? { settle: fakeSettle(s.currency, s.amount) } : {}),
        raw: { ...s, urls: undefined },
      };
    },
    async close(order: OrderRow) {
      const s = sessions.get(order.order_id);
      if (s?.status === 'paid') return false;
      if (s) s.status = 'failed';
      return true;
    },
    parseWebhook(h, rawBody, nowMs) {
      const sig = h['stripe-signature'];
      if (!verifyStripeSignature(Array.isArray(sig) ? sig[0] : sig, rawBody, FAKE_WEBHOOK_SECRET, nowMs)) return null;
      // 가짜 세션 id는 `fake_{주문}` — Stripe 꼴의 사건(`checkout.session.*`)을 그대로 받는다
      return stripeNotice(rawBody);
    },
    pay(orderId, amount) {
      const s = sessions.get(orderId);
      if (!s || s.status !== 'open') return null;
      s.status = 'paid';
      if (amount !== undefined) s.amount = amount;
      return s.urls.success;
    },
    fail(orderId) {
      const s = sessions.get(orderId);
      if (!s || s.status !== 'open') return null;
      s.status = 'failed';
      return s.urls.cancel;
    },
    cancelUrl: (orderId) => sessions.get(orderId)?.urls.cancel ?? null,
    session: (orderId) => sessions.get(orderId),
  };
}

/**
 * 가짜 정산 금액 — AUD로 바꾼 척(고정 환율, 개발용). 진짜는 Stripe의 잔액 거래(`balance_transaction`)가 정한다.
 * 스모크가 「결제 시점에 고정한 AUD」가 주문에 적히는지 본다
 */
export const FAKE_AUD_PER: Readonly<Record<string, number>> = { AUD: 1, USD: 1.5, KRW: 0.11 };
export function fakeSettle(currency: string, amount: number): { currency: string; amount: number; rate?: number } {
  const c = currency.toUpperCase();
  const rate = FAKE_AUD_PER[c] ?? 1;
  return { currency: 'AUD', amount: Math.round(amount * rate), ...(c !== 'AUD' ? { rate } : {}) };
}

/** 가짜 결제창 — 단추 셋. 한국어만(개발용) */
export function fakeCheckoutPage(orderId: string, s: Readonly<FakeSession>): string {
  const esc = (v: string): string => v.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  return `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>가짜 결제창</title><style>body{font:16px system-ui;background:#f4f1ea;display:grid;place-items:center;min-height:100vh;margin:0}
main{background:#fff;padding:24px 28px;border-radius:12px;box-shadow:0 2px 12px #0002;min-width:280px}h1{font-size:18px;margin:0 0 8px}
p{margin:6px 0}.row{display:flex;gap:8px;margin-top:16px}button{flex:1;padding:10px;font:inherit;font-weight:700;border-radius:8px;border:1px solid #888;cursor:pointer}
#pay{background:#2b6;color:#fff;border-color:#2b6}</style></head><body><main>
<h1>가짜 결제창 <small>(개발용 — 돈이 안 나간다)</small></h1>
<p>주문 <code>${esc(orderId)}</code></p><p>금액 <b data-amount="${s.amount}">${esc(s.currency)} ${s.currency.toUpperCase() === 'KRW' ? s.amount.toLocaleString('en-US') : (s.amount / 100).toFixed(2)}</b></p>
<div class="row"><button id="pay" data-action="fakePay">결제하기</button><button id="fail" data-action="fakeFail">실패</button><button id="close" data-action="fakeClose">창 닫기</button></div>
</main><script>
const go=async(action)=>{const r=await fetch(location.pathname,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action})});
const b=await r.json();if(b.redirect)location.href=b.redirect;else alert(b.error||'?');};
document.getElementById('pay').onclick=()=>go('pay');document.getElementById('fail').onclick=()=>go('fail');document.getElementById('close').onclick=()=>go('close');
</script></body></html>`;
}
