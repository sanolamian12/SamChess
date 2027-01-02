/**
 * **가짜 결제사** (2026-12-20) — 개발 · 회귀 · 스모크용. 진짜 결제사처럼 「게임 안에 결제창이 뜨고, 끝나면 알린다」를 그대로 지나서,
 * 결제사 계정 없이도 흐름 전체(주문 → 결제창 → 끝 알림 → 확정 → 지급)를 끝까지 시험한다.
 *
 * 게임 API가 `GET /pay/fake/:orderId`에 단추 둘([결제하기] · [실패])짜리 결제창을 띄우고(`routes.ts`), 화면이 iframe에 담는다. 누르면 부모 창에 알린다(`FAKE_PAY_MESSAGE`).
 * 결제 상태는 **이 프로세스의 메모리에만** 있다 — 서버를 다시 띄우면 잊는다(개발용이라 그것으로 된다).
 * **운영(`SAMCHESS_ENV=production`)에서는 고르면 서버가 안 뜬다**(`environment.ts`의 `payProblems`).
 *
 * 금액을 바꿔 「결제한다」를 할 수 있다(`pay(…, amount)`) — 「1,000원 내고 5만 원 꾸러미」를 막는지 깨 보는 자리.
 */
import type { OrderRow, PaymentProvider, ProviderPayment, Reversal } from './provider.ts';
import { ProviderRefused } from './provider.ts';
import { stripeNotice, verifyStripeSignature } from './stripe.ts';

interface FakeSession {
  orderId: string;
  currency: string;
  amount: number;
  status: 'open' | 'paid' | 'failed';
  refunded: number;
  disputes: Reversal['disputes'];
}

/** 가짜 웹훅의 서명 비밀 — 진짜 Stripe와 같은 서명 방식으로 받는다(회귀 · 스모크가 위조 · 재전송을 깨 본다) */
export const FAKE_WEBHOOK_SECRET = 'whsec_fake_samchess_dev';

export interface FakeProvider extends PaymentProvider {
  /** 결제창의 단추 — 결제했다(금액을 바꿔 위조를 흉내 낼 수 있다) · 실패했다. 이미 끝난 창이면 거짓 */
  pay(orderId: string, amount?: number): boolean;
  fail(orderId: string): boolean;
  session(orderId: string): Readonly<FakeSession> | undefined;
  /** 결제사 쪽에서 돌렸다 — 금액을 바꿔 부분 환불을, 0으로 환불 실패를 흉내 낸다 */
  setRefunded(orderId: string, amount: number): void;
  /** 카드사에 취소를 청했다 — 같은 `id`면 상태만 바뀐다(Stripe의 글자 그대로) */
  setDispute(orderId: string, id: string, status: string): void;
  /** 다음 환불을 거절한다 */
  refuseRefund: boolean;
}

export const fakePaymentId = (orderId: string): string => `pi_fake_${orderId}`;

export function fakeProvider(): FakeProvider {
  const sessions = new Map<string, FakeSession>();
  const txOf = (orderId: string): string => `fake_${orderId}`;
  return {
    id: 'fake',
    test: true,
    publicKey: null,
    async checkout(order: OrderRow, self: string) {
      sessions.set(order.order_id, { orderId: order.order_id, currency: order.currency, amount: order.amount, status: 'open', refunded: 0, disputes: [] });
      return { txId: txOf(order.order_id), window: { frame: `${self}/pay/fake/${encodeURIComponent(order.order_id)}` } };
    },
    async lookup(order: OrderRow): Promise<ProviderPayment> {
      const s = sessions.get(order.order_id);
      if (!s) return { status: 'pending', orderId: order.order_id, currency: order.currency, amount: order.amount, raw: null };
      return {
        status: s.status === 'paid' ? 'paid' : s.status === 'failed' ? 'failed' : 'pending',
        orderId: s.orderId, currency: s.currency, amount: s.amount,
        ...(s.status === 'failed' ? { failCode: 'fake_declined' } : {}),
        ...(s.status === 'paid' ? { settle: fakeSettle(s.currency, s.amount), paymentId: fakePaymentId(s.orderId) } : {}),
        raw: { ...s },
      };
    },
    async close(order: OrderRow) {
      const s = sessions.get(order.order_id);
      if (s?.status === 'paid') return false;
      if (s) s.status = 'failed';
      return true;
    },
    refuseRefund: false,
    // 기억이 없으면(서버를 다시 띄웠다 · 관리자 API의 프로세스) 「모른다」 — 그러면 아무것도 안 바뀐다
    async reversal(order: OrderRow) {
      const s = sessions.get(order.order_id);
      return s ? { paymentId: fakePaymentId(s.orderId), charged: s.amount, refunded: s.refunded, disputes: s.disputes.map((d) => ({ ...d })) } : null;
    },
    async refund(order: OrderRow, amount: number | null) {
      if (this.refuseRefund) throw new ProviderRefused('가짜 결제사가 환불을 거절했다');
      const s = sessions.get(order.order_id);
      if (s) s.refunded = amount === null ? s.amount : s.refunded + amount;
    },
    async recentReversals() {
      return [...sessions.values()].filter((s) => s.refunded > 0 || s.disputes.length > 0).map((s) => fakePaymentId(s.orderId));
    },
    async txOf(paymentId: string) {
      const id = paymentId.replace('pi_fake_', '');
      return sessions.has(id) ? txOf(id) : null;
    },
    setRefunded(orderId, amount) { sessions.get(orderId)!.refunded = amount; },
    setDispute(orderId, id, status) {
      const s = sessions.get(orderId)!;
      const d = s.disputes.find((x) => x.id === id);
      if (d) d.status = status;
      else s.disputes.push({ id, status, amount: s.amount, currency: s.currency, openedAtMs: Date.now() });
    },
    parseWebhook(h, rawBody, nowMs) {
      const sig = h['stripe-signature'];
      if (!verifyStripeSignature(Array.isArray(sig) ? sig[0] : sig, rawBody, FAKE_WEBHOOK_SECRET, nowMs)) return null;
      // 가짜 세션 id는 `fake_{주문}` — Stripe 꼴의 사건(`checkout.session.*`)을 그대로 받는다
      return stripeNotice(rawBody);
    },
    pay(orderId, amount) {
      const s = sessions.get(orderId);
      if (!s || s.status !== 'open') return false;
      s.status = 'paid';
      if (amount !== undefined) s.amount = amount;
      return true;
    },
    fail(orderId) {
      const s = sessions.get(orderId);
      if (!s || s.status !== 'open') return false;
      s.status = 'failed';
      return true;
    },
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

/** 가짜 결제창이 끝났을 때 부모 창에 보내는 말 — 화면(`client/src/meta/pay.ts`)이 같은 글자를 듣는다 */
export const FAKE_PAY_MESSAGE = 'samchess-fake-pay';

/** 가짜 결제창 — 단추 둘. 한국어만(개발용). 닫기는 게임의 판이 한다 */
export function fakeCheckoutPage(orderId: string, s: Readonly<FakeSession>): string {
  const esc = (v: string): string => v.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  return `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>가짜 결제창</title><style>body{font:16px system-ui;background:#f4f1ea;display:grid;place-items:center;min-height:100vh;margin:0}
main{background:#fff;padding:24px 28px;border-radius:12px;box-shadow:0 2px 12px #0002;min-width:280px}h1{font-size:18px;margin:0 0 8px}
p{margin:6px 0}.row{display:flex;gap:8px;margin-top:16px}button{flex:1;padding:10px;font:inherit;font-weight:700;border-radius:8px;border:1px solid #888;cursor:pointer}
#pay{background:#2b6;color:#fff;border-color:#2b6}</style></head><body><main>
<h1>가짜 결제창 <small>(개발용 — 돈이 안 나간다)</small></h1>
<p>주문 <code>${esc(orderId)}</code></p><p>금액 <b data-amount="${s.amount}">${esc(s.currency)} ${s.currency.toUpperCase() === 'KRW' ? s.amount.toLocaleString('en-US') : (s.amount / 100).toFixed(2)}</b></p>
<div class="row"><button id="pay" data-action="fakePay">결제하기</button><button id="fail" data-action="fakeFail">실패</button></div>
</main><script>
const go=async(action)=>{const r=await fetch(location.pathname,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action})});
const b=await r.json();if(b.done)parent.postMessage('${FAKE_PAY_MESSAGE}','*');else alert(b.error||'?');};
document.getElementById('pay').onclick=()=>go('pay');document.getElementById('fail').onclick=()=>go('fail');
</script></body></html>`;
}
