/**
 * **결제로 계정이 바뀌는 유일한 자리**(금화 꾸러미 · 녹봉 · 스타트업 패키지 · 출정록 패스) (2026-12-20, 설계안 §6-3) — 확정 라우트(돌아온 화면) · 웹훅이 같은 `settleOrder()`를 부른다
 * (정산이 `syncAtServer()` 하나를 지나는 것과 같은 결).
 *
 * **한 트랜잭션** — 계정의 금화(`mutateProfile`의 `fn`)와 주문 상태(`onWrite`)를 함께 바꾼다. 주문 상태 바꾸기는
 * `status in ('created','failed')`인 줄만 고치는 **조건부 갱신**이고, 0줄이면(이미 지급됐다 — 확정과 웹훅이 동시에 왔다) 던져서
 * **금화까지 되감는다.** 두 번 지급은 미리 조회해서 막지 않고 DB의 행 잠금 + 조건이 막는다(도시 이름과 같은 결).
 * 회귀: `npm run smoke:pay`가 같은 주문을 동시에 확정해 금화가 한 번만 느는지 본다 — 이 조건을 지우면 떨어진다.
 *
 * 장부 줄에는 `ref = pay:{주문}`이 달린다(`ACTION_SOURCES`의 결제 길만 금화를 늘릴 수 있다).
 */
import { givenOf, grantProduct, paymentMismatch, productById } from '@samchess/meta';
import type { Given, PayOrderStatus, PlayerProfile, Product } from '@samchess/meta';
import { getProfile, mutateProfile } from '../profileStore.ts';
import { setContextRef } from '../requestContext.ts';
import { failOrder, fillAud, holdOrder, readOrder, refuseOrder } from './orders.ts';
import { insertPackMail } from './packMail.ts';
import type { OfficerId } from '@samchess/rules';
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
/** 결제는 됐는데 이 계정이 받을 수 없는 상품(`GrantResult`의 거절) — 계정은 안 바꾸고 주문을 `failed`로 */
class Refused extends Error {
  readonly code: string;
  constructor(code: string) { super(code); this.code = code; }
}

/** 주문이 받은 상품 — 주문을 만든 순간의 금화 그대로(상품 표가 바뀌어도) */
function productOfOrder(order: OrderRow): Product {
  const now = productById(order.product_id);
  return { id: order.product_id, kind: order.kind, gold: order.gold, price: now?.price ?? { currency: order.currency, amount: order.amount } };
}

/**
 * 결제 시점에 고정하는 **AUD**(정산 통화, 2026-12-20 결정 22) — 결제사가 이 결제를 우리 계좌 통화로 바꾼 금액(`ProviderPayment.settle`).
 * 그 값이 없으면(결제사가 아직 안 정했다) AUD 결제는 그 금액, 아니면 비운다 — 볼 때 오늘 환율로 다시 셈하지 않는다(2026-11-13 기획자)
 */
export function audOf(order: Pick<OrderRow, 'currency' | 'amount'>, paid: Pick<ProviderPayment, 'settle'> | null): number | null {
  if (paid?.settle && paid.settle.currency.toUpperCase() === 'AUD') return paid.settle.amount;
  return order.currency.toUpperCase() === 'AUD' ? order.amount : null;
}

/** 그 결제의 환율(결제 통화 1 = AUD 몇) — 결제사가 준 값만. 같은 통화면 `null` */
export const fxRateOf = (paid: Pick<ProviderPayment, 'settle'> | null): number | null =>
  paid?.settle && paid.settle.currency.toUpperCase() === 'AUD' && typeof paid.settle.rate === 'number' ? paid.settle.rate : null;

/** 지급된 주문의 빈 AUD를 결제사가 말한 결제로 채운다 — 채웠으면 참. 금화 · 상태는 안 건드린다 */
export async function fillLateAud(order: OrderRow, paid: ProviderPayment): Promise<boolean> {
  const aud = paid.status === 'paid' ? audOf(order, paid) : null;
  return aud !== null && fillAud(order.order_id, aud, fxRateOf(paid));
}

/**
 * 결제사가 말한 결제로 주문을 마무리한다. `paid`는 **결제사에 직접 물은 값**이어야 한다(웹훅 몸통 · 화면이 보낸 값이 아니라).
 */
export async function settleOrder(order: OrderRow, paid: ProviderPayment): Promise<SettleOutcome> {
  if (order.status === 'granted') {
    // 지급할 때 결제사가 정산 금액을 아직 안 정했으면 지금 채운다 — 지급은 다시 안 한다
    await fillLateAud(order, paid);
    return { kind: 'already', profile: await getProfile(order.uid), gold: order.gold };
  }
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
  return grantOrder(order, paid);
}

/** 금화 지급 + 주문 상태 — 한 트랜잭션. 결제가 확인된 뒤에만 부른다(`settleOrder`) */
export async function grantOrder(order: OrderRow, paid: ProviderPayment | null = null): Promise<SettleOutcome> {
  setContextRef(`pay:${order.order_id}`);
  const product = productOfOrder(order);
  /** 결제하는 사이 궁궐이 차서 못 든 장수 — 같은 트랜잭션에서 우편으로 */
  let mailed: readonly OfficerId[] = [];
  /** 준 것 — 되돌릴 때 이만큼만 거둔다(`reverse.ts`) */
  let given: Given | null = null;
  try {
    const profile = await mutateProfile<PlayerProfile | null>(order.uid, (cur) => {
      if (!cur) return { next: null, value: null };
      // 녹봉은 지금부터(또는 남은 끝에) 30일 — `mutateProfile`이 이 순간까지 군량을 먼저 정산했다(요율이 바뀌는 순간)
      // 그 패키지를 이미 샀으면 거절 — 이 행 잠금 안에서 보므로 동시에 확정된 두 주문 중 뒤의 것이 여기 온다
      const got = grantProduct(cur, product, Date.now(), { orderedAt: order.created_at.getTime() });
      if (!got.ok) throw new Refused(got.code);
      mailed = got.mailed ?? [];
      given = givenOf(cur, got.profile, product, mailed);
      return { next: got.profile, value: got.profile };
    }, {
      onWrite: async (tx) => {
        const r = await tx.query(
          `update payment_orders set status = 'granted', granted_at = now(), aud = $2, fx_rate = $4, fail_code = null, given = $5, payment_id = coalesce(payment_id, $6)
            where order_id = $1 and status = any($3::text[])`,
          [order.order_id, audOf(order, paid), GRANTABLE_FROM, fxRateOf(paid), JSON.stringify(given), paid?.paymentId ?? null],
        );
        // 0줄 — 다른 요청(웹훅 · 다시 누른 확정)이 먼저 지급했다. 던져서 이 금화를 되감는다
        if (r.rowCount !== 1) throw new AlreadySettled();
        if (mailed.length > 0) await insertPackMail(tx, order.uid, mailed);
      },
    });
    if (!profile) {
      console.error(`[pay] 주문 ${order.order_id} — 결제는 됐는데 계정(도시)이 없다. 주문을 그대로 둔다`);
      return { kind: 'noProfile' };
    }
    return { kind: 'granted', profile, gold: order.gold };
  } catch (e) {
    if (e instanceof AlreadySettled) return { kind: 'already', profile: await getProfile(order.uid), gold: order.gold };
    if (e instanceof Refused) {
      // 이 주문이 바로 그 「이미 받은」 것일 수 있다 — 같은 주문의 웹훅이 먼저 지급하고 커밋한 뒤 이 확정이 잠금을 얻었다.
      // 그러면 거절이 아니라 「이미 지급」이다(2026-12-20 smoke:pay가 잡았다). 다른 주문 때문에 거절된 것이면 이 주문은 앞으로도 지급될 수 없다
      const now = await readOrder(order.order_id);
      if (now?.status === 'granted') return { kind: 'already', profile: await getProfile(order.uid), gold: order.gold };
      await refuseOrder(order.order_id, e.code);
      console.error(`[pay] 주문 ${order.order_id} — 결제는 됐는데 이 계정은 받을 수 없다(${e.code}). failed로 둔다 — 환불 대상`);
      return { kind: 'failed', code: e.code };
    }
    throw e;
  }
}
