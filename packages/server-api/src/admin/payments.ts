/**
 * 관리자 「결제」 — 주문 찾기 · 환불할 수 있나 · 환불 · 결제 막힘 풀기 · 매출(AUD) · 놓친 웹훅 맞추기의 마지막 실행 (2027-01-02, 수익 모델 ③-3).
 * 거두고 돌려주는 일은 게임 API와 같은 `pay/reverse.ts` 하나가 한다. 환불은 이 프로세스가 결제사를 직접 부른다 — 결제사 환경 변수가 여기도 있어야 한다.
 */
import { DISPUTE_NOTICE_DAYS, changedProfileFields, migrateProfile } from '@samchess/meta';
import type { DisputeVerdict, PlayerProfile } from '@samchess/meta';
import { pool } from '../db.ts';
import { joinFights, readFights } from '../fightLog.ts';
import { activeProvider } from '../pay/config.ts';
import { readOrder } from '../pay/orders.ts';
import { checkRefund, forgiveDisputes, payBlocked, refundOrder } from '../pay/reverse.ts';
import type { AdminRefund, RefundResult } from '../pay/reverse.ts';
import { chargeDebt, judgeDispute } from '../pay/disputes.ts';
import type { DebtResult, JudgeResult } from '../pay/disputes.ts';
import { insertAudit, isTestEmail, synced } from './store.ts';
import type {
  AdminPayDispute, AdminPayMonth, AdminPayOrder, AdminPayOrderDetail, AdminPayReconcile, AdminPaymentsQuery, AdminPaymentsResponse, AdminUser,
} from './types.ts';

const PAGE = 50;
const iso = (d: Date | null): string | null => d?.toISOString() ?? null;

const SELECT = `
  select o.order_id, o.created_at, o.granted_at, o.product_id, o.kind, o.gold, o.currency, o.amount::float8 as amount, o.aud::float8 as aud, o.fx_rate, o.provider,
         o.provider_tx_id, o.status, o.fail_code, o.refunded_at, o.refunded_aud::float8 as refunded_aud, o.test, o.uid, o.payment_id, o.refund_mode, o.refund_cause, o.refund_share,
         o.refunded_amount::float8 as refunded_amount, o.consent_at, o.consent_version, u.email, p.data->>'cityName' as city,
         (select d.state from payment_disputes d where d.order_id = o.order_id and d.state <> 'none' order by d.opened_at desc limit 1) as dispute
    from payment_orders o left join auth.users u on u.id = o.uid left join profiles p on p.uid = o.uid`;

type Row = {
  order_id: string; created_at: Date; granted_at: Date | null; product_id: string; kind: AdminPayOrder['kind']; gold: number; currency: string; amount: number;
  aud: number | null; fx_rate: number | null; provider: AdminPayOrder['provider']; provider_tx_id: string | null; status: AdminPayOrder['status']; fail_code: string | null;
  refunded_at: Date | null; refunded_aud: number | null; test: boolean; uid: string; payment_id: string | null; refund_mode: AdminPayOrder['refundMode'];
  refund_cause: AdminPayOrder['refundCause']; refund_share: number | null; refunded_amount: number | null; consent_at: Date | null; consent_version: string | null; email: string | null; city: string | null;
  dispute: AdminPayOrder['dispute'];
};

const view = (r: Row): AdminPayOrder => ({
  orderId: r.order_id, createdAt: r.created_at.toISOString(), paidAt: iso(r.granted_at), pack: r.product_id, gold: r.gold, kind: r.kind, currency: r.currency, amount: r.amount,
  aud: r.aud, fxRate: r.fx_rate, provider: r.provider, providerTxId: r.provider_tx_id, status: r.status, failCode: r.fail_code, refundedAt: iso(r.refunded_at),
  refundedAud: r.refunded_aud, test: r.test, uid: r.uid, email: r.email, cityName: r.city, testAccount: isTestEmail(r.email), paymentId: r.payment_id,
  refundMode: r.refund_mode, refundCause: r.refund_cause, refundShare: r.refund_share, refundedAmount: r.refunded_amount, dispute: r.dispute, consentAt: iso(r.consent_at), consentVersion: r.consent_version,
});

/** `q` — 주문 번호 · 결제사 번호(`cs_` · `pi_`) · 계정 uid는 그대로, 그 밖은 이메일 · 도시 이름의 일부 */
export async function listPayments(q: AdminPaymentsQuery, withRevenue: boolean): Promise<AdminPaymentsResponse> {
  const like = q.q ? `%${q.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
  const rows = (await pool.query<Row>(
    `${SELECT}
      where ($1::text is null or o.order_id = $1 or o.provider_tx_id = $1 or o.payment_id = $1 or o.uid::text = $1 or u.email ilike $2 or p.data->>'cityName' ilike $2)
        and ($3::text is null or ($3 = 'dispute' and exists (select 1 from payment_disputes d where d.order_id = o.order_id and d.state <> 'none')) or o.status = $3)
        and ($4 or not o.test) and ($5::timestamptz is null or o.created_at < $5)
      order by o.created_at desc limit $6`, [q.q ?? null, like, q.status ?? null, q.test === true, q.before ?? null, PAGE + 1])).rows;
  const last = (await pool.query<{ at: Date; ok: boolean; asked: number; changed: number; failed: number; error: string | null }>(
    'select at, ok, asked, changed, failed, error from pay_reconcile_runs order by id desc limit 1')).rows[0];
  const lastOk = (await pool.query<{ at: Date | null }>('select max(at) as at from pay_reconcile_runs where ok')).rows[0]!.at;
  const reconcile: AdminPayReconcile | null = last
    ? { at: last.at.toISOString(), ok: last.ok, asked: last.asked, changed: last.changed, failed: last.failed, error: last.error, lastOkAt: iso(lastOk) } : null;
  return { rows: rows.slice(0, PAGE).map(view), more: rows.length > PAGE, months: withRevenue ? await revenue(q.test === true) : null, reconcile, provider: activeProvider()?.id ?? null };
}

/** 달마다(UTC) — 들어온 것은 결제된 달, 돌려준 것은 돌려준 달에 센다. AUD는 결제한 순간에 고정한 값 */
async function revenue(test: boolean): Promise<AdminPayMonth[]> {
  const r = await pool.query<{ month: string; count: number; aud: number; refunds: number; refunded: number; unknown: number }>(
    `select month, sum(c)::int as count, sum(a)::float8 as aud, sum(rc)::int as refunds, sum(ra)::float8 as refunded, sum(un)::int as unknown from (
       select to_char(granted_at at time zone 'UTC', 'YYYY-MM') as month, 1 as c, coalesce(aud, 0) as a, 0 as rc, 0 as ra, (aud is null)::int as un
         from payment_orders where granted_at is not null and test = $1
       union all
       select to_char(refunded_at at time zone 'UTC', 'YYYY-MM'), 0, 0, 1, coalesce(refunded_aud, 0), 0
         from payment_orders where refunded_at is not null and granted_at is not null and test = $1) x
     group by month order by month desc limit 12`, [test]);
  return r.rows.map((m) => ({ month: m.month, count: m.count, aud: m.aud, refunds: m.refunds, refundedAud: m.refunded, audUnknown: m.unknown }));
}

export async function readPayment(orderId: string): Promise<AdminPayOrderDetail | null> {
  const [row, order] = await Promise.all([pool.query<Row>(`${SELECT} where o.order_id = $1`, [orderId]), readOrder(orderId)]);
  if (!row.rows[0] || !order) return null;
  const [profile, disputes, events, blocked] = await Promise.all([
    // 들여다본 것만으로 계정을 바꾸지 않는다 — 정산은 메모리에서만(`store.ts` 머리말)
    pool.query<{ data: unknown }>('select data from profiles where uid = $1', [order.uid]).then(async (r) =>
      (r.rows[0] ? synced(joinFights(r.rows[0].data, (await readFights(pool, [order.uid])).get(order.uid) ?? []), Date.now()) : null)),
    pool.query<{ dispute_id: string; order_id: string; status: string; state: AdminPayDispute['state']; amount: number; currency: string; opened_at: Date; updated_at: Date; forgiven_at: Date | null; verdict: DisputeVerdict | null; judged_at: Date | null; debt: number | null }>(
      `select d.dispute_id, d.order_id, d.status, d.state, d.amount::float8 as amount, d.currency, d.opened_at, d.updated_at, d.forgiven_at, d.verdict, d.judged_at, (o.taken->>'debt')::int as debt
         from payment_disputes d join payment_orders o on o.order_id = d.order_id where d.uid = $1 order by d.opened_at desc`, [order.uid]),
    pool.query<{ at: Date; kind: string; outcome: string | null; type: string | null }>(
      `select at, kind, outcome, body->>'type' as type from payment_events where order_id = $1 order by id desc limit 50`, [orderId]),
    payBlocked(order.uid),
  ]);
  return {
    order: view(row.rows[0]), given: order.given, taken: order.taken,
    check: profile && order.status === 'granted' ? await checkRefund(order, profile, Date.now()) : null,
    goldNow: profile?.gold ?? null, blocked,
    disputes: disputes.rows.map((d) => ({
      id: d.dispute_id, orderId: d.order_id, status: d.status, state: d.state, amount: d.amount, currency: d.currency,
      openedAt: d.opened_at.toISOString(), updatedAt: d.updated_at.toISOString(), forgivenAt: iso(d.forgiven_at),
      verdict: d.verdict, judgedAt: iso(d.judged_at), debt: d.debt,
      debtFrom: d.verdict === 'unjustified' && d.judged_at ? new Date(d.judged_at.getTime() + DISPUTE_NOTICE_DAYS * 86_400_000).toISOString() : null,
    })),
    events: events.rows.map((e) => ({ at: e.at.toISOString(), kind: e.kind, type: e.type, outcome: e.outcome })),
  };
}

const changes = (prev: PlayerProfile | null, next: PlayerProfile | null) => {
  const before = prev && migrateProfile(prev);
  return before && next ? changedProfileFields(before, next) : { before: null, after: null };
};

export type RefundActionResult = RefundResult | { kind: 'noOrder' } | { kind: 'noProvider' };

export async function refundPayment(orderId: string, admin: AdminUser, mode: AdminRefund, reason: string): Promise<RefundActionResult> {
  const order = await readOrder(orderId);
  if (!order) return { kind: 'noOrder' };
  const provider = activeProvider();
  if (!provider || provider.id !== order.provider) return { kind: 'noProvider' };
  return refundOrder(order, mode, provider, async (tx, prev, next) => {
    const diff = changes(prev, next);
    await insertAudit(tx, admin, {
      targetUid: order.uid, action: 'pay.refund', reason, before: diff.before, after: diff.after,
      params: { orderId, product: order.product_id, currency: order.currency, amount: order.amount, mode: mode.kind, ...(mode.cause ? { cause: mode.cause } : {}) },
    });
  });
}

/** 지불 거절을 더 세지 않는다(`only`면 그 하나) — 그래서 둘 밑이 되면 결제가 풀린다. 세지 않게 한 수를 돌려준다 */
export const unblockPay = (uid: string, admin: AdminUser, reason: string, only: string | null = null): Promise<number> =>
  forgiveDisputes(uid, only, async (tx, n) => {
    await insertAudit(tx, admin, { targetUid: uid, action: 'pay.unblock', params: { disputes: n, ...(only ? { disputeId: only } : {}) }, reason, before: null, after: null });
  });

/** 지불 거절에 정당한 까닭이 있었나 — 「없다」면 손님에게 알리는 우편이 간다 */
export async function judge(id: string, verdict: DisputeVerdict, admin: AdminUser, reason: string): Promise<{ result: JudgeResult; gold: number }> {
  let back = 0;
  const result = await judgeDispute(id, verdict, async (tx, d, prev, next, gold) => {
    back = gold;
    await insertAudit(tx, admin, { targetUid: d.uid, action: 'pay.judge', params: { orderId: d.order_id, disputeId: id, verdict, gold }, reason, ...changes(prev, next) });
  });
  return { result, gold: back };
}

/** 모자란 금화를 빚으로 남긴다 */
export const debt = (id: string, admin: AdminUser, reason: string, nowMs = Date.now()): Promise<DebtResult> => chargeDebt(id, nowMs, async (tx, d, prev, next, gold) => {
  await insertAudit(tx, admin, { targetUid: d.uid, action: 'pay.debt', params: { orderId: d.order_id, disputeId: id, gold }, reason, ...changes(prev, next) });
});
