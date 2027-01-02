/**
 * **놓친 웹훅 맞추기** (2027-01-02, 수익 모델 ③-3) — 30분마다 결제사의 환불 · 지불 거절 목록을 읽어 주문을 맞춘다(`syncReversal`).
 * Managed Payments에서 Stripe가 스스로 돌린 환불도 여기서 걸린다.
 *
 * 묻는 것은 셋 — ① 마지막 성공 하루 전부터 생긴 것 ② 아직 안 끝난 지불 거절 · 결과를 못 받은 관리자 환불 ③ 되돌린 주문 몇 개(환불이 뒤늦게 실패했나).
 * **한 주문의 실패가 나머지를 막지 않는다** — 다음 회가 다시 묻는다. 결과는 `pay_reconcile_runs`에 남고 관리자 「결제」가 본다.
 */
import { pool } from '../db.ts';
import { withContext } from '../requestContext.ts';
import { activeProvider } from './config.ts';
import { readOrderByPayment, recordPayEvent } from './orders.ts';
import type { PaymentProvider } from './provider.ts';
import { syncReversal } from './reverse.ts';

const EVERY_MS = 30 * 60_000;
const DAY_MS = 86_400_000;
/** 이보다 옛 것은 목록으로 안 찾는다 */
const LOOKBACK_MS = 90 * DAY_MS;

export interface ReconcileRun { asked: number; changed: number; failed: number; error: string | null }

export const reconcile = (provider: PaymentProvider, nowMs = Date.now()): Promise<ReconcileRun> =>
  withContext('POST /pay/webhook/:provider', async () => {
    const run: ReconcileRun = { asked: 0, changed: 0, failed: 0, error: null };
    const fail = (e: unknown): void => { run.failed++; run.error ??= e instanceof Error ? e.message : String(e); };
    const ids = new Set<string>();
    try {
      const last = await pool.query<{ at: Date | null }>('select max(at) as at from pay_reconcile_runs where ok');
      const since = Math.max(nowMs - LOOKBACK_MS, (last.rows[0]!.at?.getTime() ?? 0) - DAY_MS);
      for (const paymentId of await provider.recentReversals(since)) {
        try {
          const order = await readOrderByPayment(provider, paymentId);
          if (order) ids.add(order.order_id);
        } catch (e) { fail(e); }
      }
    } catch (e) { fail(e); }
    const ours = await pool.query<{ order_id: string }>(
      `select order_id from payment_disputes where provider = $1 and state in ('open', 'none') and updated_at > now() - interval '180 days'
       union select order_id from payment_orders where provider = $1 and status = 'refunded' and refund_requested_at > now() - interval '1 day'
       union (select order_id from payment_orders where provider = $1 and status = 'refunded' and refunded_at > now() - interval '60 days' order by random() limit 10)`,
      [provider.id]);
    for (const r of ours.rows) ids.add(r.order_id);
    for (const id of ids) {
      run.asked++;
      try {
        const out = await syncReversal(id, provider, nowMs);
        if (out !== 'reversed' && out !== 'restored') continue;
        run.changed++;
        await recordPayEvent({ provider: provider.id, eventId: null, orderId: id, kind: 'reconcile', body: null, outcome: out });
      } catch (e) { fail(e); }
    }
    await pool.query('insert into pay_reconcile_runs (ok, asked, changed, failed, error) values ($1, $2, $3, $4, $5)',
      [run.failed === 0, run.asked, run.changed, run.failed, run.error]);
    await pool.query(`delete from pay_reconcile_runs where at < now() - interval '90 days'`);
    return run;
  });

/** 30분마다 — 켠 지 1분 뒤 처음. 가짜 결제사의 기억은 프로세스 안에만 있어 맞출 것이 없다 */
export function startReconcileTimer(busy: () => boolean): void {
  const provider = activeProvider();
  if (!provider || provider.id === 'fake') return;
  let running = false;
  const go = (): void => {
    if (running || busy()) return;
    running = true;
    void reconcile(provider)
      .then((r) => { if (r.changed || r.failed) console.log(`[pay] 환불 · 지불 거절 맞추기 — 물음 ${r.asked} · 바뀜 ${r.changed} · 실패 ${r.failed}`, r.error ?? ''); },
        (e: unknown) => console.error('[pay] 환불 · 지불 거절 맞추기 실패', e))
      .finally(() => { running = false; });
  };
  setTimeout(go, 60_000).unref();
  setInterval(go, EVERY_MS).unref();
}
