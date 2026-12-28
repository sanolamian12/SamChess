/**
 * **닫고 온 결제창을 치운다** (2026-12-26, Stripe 진짜 왕복에서 나왔다).
 *
 * 한 번만 사는 상품(스타트업 패키지 · 출정록)은 결제창 둘을 열어 둘 다 내는 것을 막으려고, 30분 안에 연 주문이 있으면 새 주문을 거절했다.
 * 그런데 결제창을 **그냥 닫고 온 사람**도 주문이 열린 채라 30분 동안 못 샀다. 이제 앞 결제창을 결제사에서 닫고 새로 연다 —
 * 닫힌 창으로는 결제가 안 되므로 두 번 내는 것은 그대로 막힌다. 닫으려는 순간 이미 결제됐으면 그 결제를 지급한다.
 */
import { STARTER_ORDER_HOLD_MINUTES } from '@samchess/meta';
import { settleOrder } from './grant.ts';
import { failOrder, openOrders, recordPayEvent } from './orders.ts';
import { ProviderUnavailable } from './provider.ts';
import type { SettleOutcome } from './grant.ts';
import type { OrderRow, PaymentProvider } from './provider.ts';

/**
 * 이 계정이 열어 둔 같은 종류의 주문을 다 정리한다. 참 = 결제될 수 있는 창이 안 남았다(새로 열어도 된다).
 * 정리하다 지급됐을 수 있다 — 부르는 쪽은 살 수 있는지를 **다시** 본다. 거짓 = 결제가 처리 중이거나 결제사에 못 닿았다
 */
export async function clearOpenOrders(uid: string, kind: string, provider: PaymentProvider | null): Promise<boolean> {
  for (const order of await openOrders(uid, kind, STARTER_ORDER_HOLD_MINUTES)) {
    const out = await closeOrder(order, provider);
    if (out.kind === 'pending' || out.kind === 'held' || out.kind === 'noProfile') return false;
  }
  return true;
}

/**
 * 주문 하나의 결제창을 닫는다 (2026-12-27 — 게임 안 결제창의 [닫기]도 이것을 부른다). 닫혔으면 `failed closed`,
 * 닫으려는 순간 이미 결제됐으면 그 자리에서 지급한다. `pending`은 결제가 처리 중이거나 결제사에 못 닿은 것 — 웹훅이 뒤에 마무리한다
 */
export async function closeOrder(order: OrderRow, provider: PaymentProvider | null): Promise<SettleOutcome> {
  // 다른 결제사의 주문이거나 결제창을 만드는 중이다(증표가 아직 없다) — 닫을 수 없다
  if (!provider || provider.id !== order.provider || !order.provider_tx_id) return { kind: 'pending' };
  try {
    if (await provider.close(order)) {
      await failOrder(order.order_id, 'closed');
      await recordPayEvent({ provider: provider.id, eventId: null, orderId: order.order_id, kind: 'checkout', body: { closed: order.provider_tx_id }, outcome: 'closed' });
      return { kind: 'failed', code: 'closed' };
    }
    const paid = await provider.lookup(order);
    const out = await settleOrder(order, paid);
    await recordPayEvent({ provider: provider.id, eventId: null, orderId: order.order_id, kind: 'confirm', body: paid.raw, outcome: out.kind });
    return out;
  } catch (e) {
    if (!(e instanceof ProviderUnavailable)) throw e;
    return { kind: 'pending' };
  }
}
