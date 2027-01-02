/**
 * **결제 주문 표** (2026-12-20, `sql/schema.sql`의 `payment_orders` · `payment_events`) — 읽고 쓰는 일만. 지급은 `grant.ts`.
 *
 * 주문은 **서버가 상품 표(meta `PRODUCTS`)에서** 금액 · 금화를 정해 적는다 — 그 뒤 상품 표가 바뀌어도 이 주문은 적힌 값 그대로다.
 */
import { randomBytes } from 'node:crypto';
import { PAY_OPEN_ORDERS_PER_HOUR } from '@samchess/meta';
import type { Product } from '@samchess/meta';
import { pool } from '../db.ts';
import type { OrderRow, PaymentProvider } from './provider.ts';

const COLS = 'order_id, uid, product_id, kind, gold, currency, amount::float8 as amount, provider, provider_tx_id, status, fail_code, test, created_at, granted_at, payment_id, given, taken, refund_mode, refund_requested_at, refund_share';

/** 주문 번호 — `sc_` + 24자. 결제사 규칙(영숫자 · `_`, 6 ~ 64자) 안 */
export const newOrderId = (): string => `sc_${randomBytes(12).toString('hex')}`;

/** 주문을 만든다 — 한 시간에 확정 안 된 주문이 너무 많으면 `null` */
export async function insertOrder(uid: string, product: Product, provider: PaymentProvider, consentVersion: string): Promise<OrderRow | null> {
  const open = await pool.query<{ n: string }>(
    `select count(*) as n from payment_orders where uid = $1 and status = 'created' and created_at > now() - interval '1 hour'`, [uid]);
  if (Number(open.rows[0]!.n) >= PAY_OPEN_ORDERS_PER_HOUR) return null;
  const r = await pool.query<OrderRow>(
    `insert into payment_orders (order_id, uid, product_id, kind, gold, currency, amount, provider, status, test, consent_at, consent_version)
     values ($1, $2, $3, $4, $5, $6, $7, $8, 'created', $9, now(), $10) returning ${COLS}`,
    [newOrderId(), uid, product.id, product.kind, product.gold, product.price.currency, product.price.amount, provider.id, provider.test, consentVersion],
  );
  return r.rows[0]!;
}

export async function readOrder(orderId: string): Promise<OrderRow | null> {
  const r = await pool.query<OrderRow>(`select ${COLS} from payment_orders where order_id = $1`, [orderId]);
  return r.rows[0] ?? null;
}

export async function readOrderByTx(provider: string, txId: string): Promise<OrderRow | null> {
  const r = await pool.query<OrderRow>(`select ${COLS} from payment_orders where provider = $1 and provider_tx_id = $2`, [provider, txId]);
  return r.rows[0] ?? null;
}

/** 결제 번호로 — 아직 안 적힌 주문이면 결제사에 물어 증표로 찾는다 */
export async function readOrderByPayment(provider: PaymentProvider, paymentId: string): Promise<OrderRow | null> {
  const r = await pool.query<OrderRow>(`select ${COLS} from payment_orders where provider = $1 and payment_id = $2`, [provider.id, paymentId]);
  if (r.rows[0]) return r.rows[0];
  const tx = await provider.txOf(paymentId);
  return tx ? readOrderByTx(provider.id, tx) : null;
}

/** 결제사의 증표를 단다 — 한 증표는 한 주문에만(고유 인덱스가 거절한다) */
export async function setTxId(orderId: string, txId: string): Promise<void> {
  await pool.query(`update payment_orders set provider_tx_id = $2 where order_id = $1 and provider_tx_id is null`, [orderId, txId]);
}

/** 이 계정이 지난 `minutes`분 안에 연(아직 안 끝난) 같은 종류의 주문들(`kind`가 `null`이면 전부 — 계정 삭제) — 한 번만 사는 상품의 결제창 둘 열기를 막는다(`openOrders.ts`) */
export async function openOrders(uid: string, kind: string | null, minutes: number): Promise<OrderRow[]> {
  const r = await pool.query<OrderRow>(
    `select ${COLS} from payment_orders where uid = $1 and ($2::text is null or kind = $2) and status = 'created'
       and created_at > now() - make_interval(mins => $3) order by created_at`, [uid, kind, minutes]);
  return r.rows;
}

/**
 * **결제는 됐는데 이 계정이 받을 수 없다** — 그 패키지를 이미 샀다(`once`) · 이번 시즌 패스가 이미 있다(`passOnce`) · 주문한 시즌이 닫혔다(`passClosed`). 주문을 `failed`로 두고 까닭을 적는다(환불 대상 — 관리자 「과금」 탭).
 * 만료로 `failed`였다가 늦게 결제된 주문도 같다
 */
export async function refuseOrder(orderId: string, code: string): Promise<void> {
  await pool.query(`update payment_orders set status = 'failed', fail_code = $2 where order_id = $1 and status in ('created', 'failed')`, [orderId, code]);
}

/** 실패 · 만료 — 아직 `created`인 주문만. 늦게 온 승인은 `failed`에서도 지급된다(`grant.ts`) */
export async function failOrder(orderId: string, code: string): Promise<void> {
  await pool.query(`update payment_orders set status = 'failed', fail_code = $2 where order_id = $1 and status = 'created'`, [orderId, code]);
}

/** 보류 — 결제사가 말한 금액 · 통화가 주문과 다르다. 상태는 그대로 두고 까닭만 적는다(관리자가 본다) */
export async function holdOrder(orderId: string, code: string): Promise<void> {
  await pool.query(`update payment_orders set fail_code = $2 where order_id = $1 and status in ('created', 'failed')`, [orderId, code]);
}

/**
 * 지급할 때 비어 있던 **AUD · 환율**을 채운다 — 잔액 거래가 결제 직후에는 아직 없을 수 있다(`grant.ts`의 `settleOrder`).
 * 이미 적힌 값은 안 건드린다(결제 시점에 고정 — 결정 22). 채웠으면 참
 */
export async function fillAud(orderId: string, aud: number, fxRate: number | null): Promise<boolean> {
  const r = await pool.query(
    `update payment_orders set aud = $2::bigint, fx_rate = $3, refunded_aud = case when status = 'refunded' then round(($2::bigint * coalesce(refund_share, 1))::numeric) end
      where order_id = $1 and status in ('granted', 'refunded') and aud is null`, [orderId, aud, fxRate]);
  return r.rowCount === 1;
}

/**
 * 결제사가 보낸 것 · 우리가 물은 것을 남긴다 — 덧붙이기만. 같은 웹훅 사건(`event_id`)은 한 줄만(재전송).
 * **실패해도 결제 흐름을 막지 않는다** — 기록은 사람이 보려는 것이고, 지급의 한 번만은 주문 상태가 지킨다.
 */
export async function recordPayEvent(e: {
  provider: string; eventId: string | null; orderId: string | null; kind: 'webhook' | 'confirm' | 'checkout' | 'reconcile' | 'refund'; body: unknown; outcome: string;
}): Promise<void> {
  try {
    await pool.query(
      `insert into payment_events (provider, event_id, order_id, kind, body, outcome) values ($1, $2, $3, $4, $5, $6)
       on conflict do nothing`,
      [e.provider, e.eventId, e.orderId, e.kind, JSON.stringify(e.body ?? null), e.outcome],
    );
  } catch (err) {
    console.error(`[pay] 사건 기록 실패 — ${e.kind} ${e.orderId ?? ''}`, err);
  }
}
