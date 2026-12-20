/**
 * **금화가 결제로 늘어나는 유일한 자리** (2026-12-20, 설계안 §6-3) — 확정 라우트(돌아온 화면) · 웹훅이 같은 `settleOrder()`를 부른다
 * (정산이 `syncAtServer()` 하나를 지나는 것과 같은 결).
 *
 * **한 트랜잭션** — 계정의 금화(`mutateProfile`의 `fn`)와 주문 상태(`onWrite`)를 함께 바꾼다. 주문 상태 바꾸기는
 * `status in ('created','failed')`인 줄만 고치는 **조건부 갱신**이고, 0줄이면(이미 지급됐다 — 확정과 웹훅이 동시에 왔다) 던져서
 * **금화까지 되감는다.** 두 번 지급은 미리 조회해서 막지 않고 DB의 행 잠금 + 조건이 막는다(도시 이름과 같은 결).
 * 회귀: `npm run smoke:pay`가 같은 주문을 동시에 확정해 금화가 한 번만 느는지 본다 — 이 조건을 지우면 떨어진다.
 *
 * 장부 줄에는 `ref = pay:{주문}`이 달린다(`ACTION_SOURCES`의 결제 길만 금화를 늘릴 수 있다).
 */
import { grantProduct, paymentMismatch, productById } from '@samchess/meta';
import type { PayOrderStatus, PlayerProfile, Product } from '@samchess/meta';
import { getProfile, mutateProfile } from '../profileStore.ts';
import { setContextRef } from '../requestContext.ts';
import { failOrder, holdOrder } from './orders.ts';
import type { OrderRow, ProviderPayment } from './provider.ts';

/** 지급할 수 있는 주문 상태 — `failed`에서도(만료로 적었는데 결제사가 늦게 승인을 알려 왔다) */
export const GRANTABLE_FROM: readonly PayOrderStatus[] = ['created', 'failed'];

export type SettleOutcome =
  | { kind: 'granted'; profile: PlayerProfile; gold: number }
  /** 이미 지급된 주문 — 같은 응답(멱등) */
  | { kind: 'already'; profile: PlayerProfile | null; gold: number }
  /** 아직 결제가 안 끝났다(창이 열려 있다 · 늦게 확정되는 결제 수단) */
  | { kind: 'pending' }
  | { kind: 'failed'; code: string }
  /** 결제사가 말한 금액 · 통화 · 주문이 주문과 다르다 — 지급하지 않고 보류(관리자가 본다) */
  | { kind: 'held'; field: string }
  /** 계정(도시)이 없다 — 돈은 들어왔는데 줄 곳이 없다. 주문은 그대로(관리자가 본다) */
  | { kind: 'noProfile' };

class AlreadySettled extends Error {}

/** 주문이 받은 상품 — 주문을 만든 순간의 금화 그대로(상품 표가 바뀌어도) */
function productOfOrder(order: OrderRow): Product {
  const now = productById(order.product_id);
  return { id: order.product_id, kind: order.kind, gold: order.gold, price: now?.price ?? { currency: order.currency, amount: order.amount } };
}

/** 결제 시점에 고정하는 KRW — 원화 결제면 그 금액, 다른 통화면 아직 비운다(기준 통화는 기획자 물음, 로드맵 §5) */
const krwOf = (order: OrderRow): number | null => (order.currency.toUpperCase() === 'KRW' ? order.amount : null);

/**
 * 결제사가 말한 결제로 주문을 마무리한다. `paid`는 **결제사에 직접 물은 값**이어야 한다(웹훅 몸통 · 화면이 보낸 값이 아니라).
 */
export async function settleOrder(order: OrderRow, paid: ProviderPayment): Promise<SettleOutcome> {
  if (order.status === 'granted') return { kind: 'already', profile: await getProfile(order.uid), gold: order.gold };
  if (order.status === 'refunded') return { kind: 'failed', code: 'refunded' };
  if (paid.status === 'pending') return { kind: 'pending' };
  if (paid.status === 'failed') {
    const code = paid.failCode ?? 'failed';
    await failOrder(order.order_id, code);
    return { kind: 'failed', code };
  }
  const bad = paymentMismatch(
    { orderId: order.order_id, currency: order.currency, amount: order.amount },
    { orderId: paid.orderId, currency: paid.currency, amount: paid.amount },
  );
  if (bad) {
    await holdOrder(order.order_id, `mismatch:${bad}`);
    console.error(`[pay] 주문 ${order.order_id} — 결제사가 말한 ${bad}가 주문과 다르다. 지급하지 않고 보류한다`, { paid: paid.raw });
    return { kind: 'held', field: bad };
  }
  return grantOrder(order);
}

/** 금화 지급 + 주문 상태 — 한 트랜잭션. 결제가 확인된 뒤에만 부른다(`settleOrder`) */
export async function grantOrder(order: OrderRow): Promise<SettleOutcome> {
  setContextRef(`pay:${order.order_id}`);
  const product = productOfOrder(order);
  try {
    const profile = await mutateProfile<PlayerProfile | null>(order.uid, (cur) => {
      if (!cur) return { next: null, value: null };
      const next = grantProduct(cur, product);
      return { next, value: next };
    }, {
      onWrite: async (tx) => {
        const r = await tx.query(
          `update payment_orders set status = 'granted', granted_at = now(), krw = $2, fail_code = null
            where order_id = $1 and status = any($3::text[])`,
          [order.order_id, krwOf(order), GRANTABLE_FROM],
        );
        // 0줄 — 다른 요청(웹훅 · 다시 누른 확정)이 먼저 지급했다. 던져서 이 금화를 되감는다
        if (r.rowCount !== 1) throw new AlreadySettled();
      },
    });
    if (!profile) {
      console.error(`[pay] 주문 ${order.order_id} — 결제는 됐는데 계정(도시)이 없다. 주문을 그대로 둔다`);
      return { kind: 'noProfile' };
    }
    return { kind: 'granted', profile, gold: order.gold };
  } catch (e) {
    if (e instanceof AlreadySettled) return { kind: 'already', profile: await getProfile(order.uid), gold: order.gold };
    throw e;
  }
}
