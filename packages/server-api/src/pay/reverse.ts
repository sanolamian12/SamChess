/**
 * **결제가 되돌아가는 유일한 자리** (2027-01-02, 수익 모델 ③-3 · 결정 43) — 웹훅 · 놓친 웹훅 맞추기 · 관리자의 [환불]이 함께 지난다.
 * 지급의 `grant.ts`와 짝이다.
 *
 * **사건을 세지 않고 상태를 맞춘다** — 「환불됐다」가 두 번 오든 순서가 뒤바뀌든, 결제사에 지금 상태를 다시 물어(`reversal()`) 주문을 거기 맞춘다.
 *
 * | 결제사가 말한 것 | 주문이 `granted` | 주문이 `refunded` |
 * |---|---|---|
 * | 돈이 나갔다(전부 환불 · 지불 거절이 열림 · 짐) | **거둔다**(남은 만큼 — 빚은 `disputes.ts`의 판정 뒤에만) | 그대로 |
 * | 돈이 우리에게 있다(지불 거절을 이김 · 환불이 실패) | 그대로 | **돌려준다** |
 *
 * 결제사가 일부만 돌려주면 금액만 적는다. 관리자의 「안 쓴 만큼」(`refund_share`)은 그 몫이 다 나갔으면 끝난 환불이다. 은행의 문의(`warning_*`)는 돈이 안 빠진 것이라 거두지도 세지도 않는다.
 *
 * **한 번만** — 계정과 주문 상태를 한 트랜잭션에서, 주문은 `status = 'granted'`인 줄만 바꾸는 조건부 갱신으로(0줄이면 계정까지 되감는다).
 * 계정이 이미 지워졌으면 주문만 적는다.
 */
import type { PoolClient } from 'pg';
import { DISPUTES_TO_BLOCK, disputeState, giveBack, reclaim, refundCheck, refundDue } from '@samchess/meta';
import type { MailFacts, PlayerProfile, RefundCheck, Taken } from '@samchess/meta';
import type { OfficerId } from '@samchess/rules';
import { raise } from '../anomaly.ts';
import { withCheckout } from '../checkout.ts';
import { pool } from '../db.ts';
import { mutateProfile } from '../profileStore.ts';
import { setContextRef } from '../requestContext.ts';
import { readOrder, recordPayEvent } from './orders.ts';
import { insertPackMail } from './packMail.ts';
import { ProviderRefused, ProviderUnavailable } from './provider.ts';
import type { OrderRow, PaymentProvider, Reversal } from './provider.ts';

type Db = Pick<PoolClient, 'query'>;
/** 계정 · 주문과 같은 트랜잭션에서 함께 적을 것 — 관리자의 감사 로그 */
type Extra = (tx: PoolClient, before: PlayerProfile | null, after: PlayerProfile | null) => Promise<void>;

/** `forced`의 `by` — 결제사가 스스로 환불했나(`provider`) · 카드사에 취소를 청했나(`dispute`). 주문의 `refund_cause`에 적는다 */
export type ClawMode = { kind: 'forced'; by: 'provider' | 'dispute' } | AdminRefund;
/** 관리자의 환불 — 안 쓴 만큼(`cause`가 있으면 게임 종료 · 영구 정지 · 바뀐 약관 거절이라 14일을 안 본다) · 약관의 예외 넷(전액) */
export type AdminRefund = { kind: 'unused'; cause?: string } | { kind: 'exception'; cause: string };

export class Moved extends Error {}
class MailMoved extends Error {}

/** 관리자의 환불은 거둔 뒤에 결제사를 부른다 — 이 사이에는 「결제사에 환불이 없다」를 실패로 읽지 않는다 */
const REFUND_SETTLE_MS = 10 * 60_000;

// ── 우편의 사정 ─────────────────────────────────────────────

interface Mails { facts: MailFacts; waiting: number[] }

/** 이 주문이 보낸 우편 — 녹봉의 매일 금화(그 30일 구간) · 궁궐이 차서 못 든 장수(지급과 같은 트랜잭션이라 시각이 같다) */
export async function mailsOf(db: Db, order: OrderRow): Promise<Mails> {
  const st = order.given?.stipend;
  const r = await db.query<{ id: string; sent_by: string; claimed: boolean; live: boolean; gold: number }>(
    `select m.id, m.sent_by, c.mail_id is not null as claimed, m.expires_at > now() as live,
            coalesce((select sum((e->>'delta')::int) from jsonb_array_elements(m.rewards) e where e->>'kind' = 'gold'), 0)::int as gold
       from mail m left join mail_claims c on c.mail_id = m.id and c.uid = $1
      where m.target_uid = $1 and m.revoked_at is null and (
        (m.sent_by = 'daily:stipend' and -- 시작은 서버의 시계, 우편은 DB의 시계다 — 5분까지 어긋나도 산 뒤의 것이면 센다
          m.sent_at >= greatest(to_timestamp($2::float8 / 1000) - interval '5 minutes', (select granted_at from payment_orders where order_id = $4)) and m.sent_at < to_timestamp($3::float8 / 1000))
        or (m.sent_by = 'pay:pack' and m.sent_at = (select granted_at from payment_orders where order_id = $4)))
      order by m.id`, [order.uid, st?.from ?? 0, st?.until ?? 0, order.order_id]);
  const daily = r.rows.filter((m) => m.sent_by === 'daily:stipend');
  const sum = (rows: typeof daily): number => rows.reduce((n, m) => n + m.gold, 0);
  return {
    facts: {
      dailyClaimed: sum(daily.filter((m) => m.claimed)),
      dailyWaiting: sum(daily.filter((m) => !m.claimed && m.live)),
      packClaimed: r.rows.some((m) => m.sent_by === 'pay:pack' && m.claimed),
    },
    waiting: r.rows.filter((m) => !m.claimed && m.live).map((m) => Number(m.id)),
  };
}

/** 사람이 청하는 환불을 할 수 있나 — 관리자 화면이 그대로 보인다 */
export async function checkRefund(order: OrderRow, profile: PlayerProfile, nowMs: number): Promise<RefundCheck> {
  const { facts } = await mailsOf(pool, order);
  return refundCheck(profile, { kind: order.kind, grantedAt: order.granted_at?.getTime() ?? 0, given: order.given }, facts, nowMs);
}

// ── 거두기 ──────────────────────────────────────────────────

export const inTx = <T>(fn: (tx: PoolClient) => Promise<T>): Promise<T> => withCheckout(() => pool.connect(), '결제 트랜잭션', async (tx) => {
  try {
    await tx.query('begin');
    const v = await fn(tx);
    await tx.query('commit');
    return v;
  } catch (e) {
    await tx.query('rollback').catch(() => {});
    throw e;
  }
});

async function markRefunded(tx: Db, order: OrderRow, mode: ClawMode, taken: Taken | null, share: number | null): Promise<void> {
  const r = await tx.query(
    // 되돌아간 AUD는 들어올 때 고정한 그 값 — 오늘 환율로 다시 셈하지 않는다(결정 22)
    `update payment_orders set status = 'refunded', refunded_at = now(), refunded_aud = round((aud * coalesce($7::float8, 1))::numeric), refund_share = $7, taken = $3, refund_mode = $4, refund_cause = $5,
            refund_requested_at = case when $6 then now() end
      where order_id = $1 and status = $2`,
    [order.order_id, order.status, taken && JSON.stringify(taken), mode.kind === 'forced' ? null : mode.kind, mode.kind === 'forced' ? mode.by : mode.cause ?? null,
      mode.kind !== 'forced', share]);
  if (r.rowCount !== 1) throw new Moved();
}

export type ClawResult = { kind: 'reversed' } | { kind: 'moved' } | { kind: 'blocked'; check: RefundCheck };

/** 준 것을 거두고 주문을 `refunded`로. 지급된 적이 없는 주문이면 주문만 */
export async function clawback(order: OrderRow, mode: ClawMode, extra?: Extra): Promise<ClawResult> {
  setContextRef(`pay:${order.order_id}`);
  const orderOnly = async (): Promise<ClawResult> => {
    await inTx(async (tx) => { await markRefunded(tx, order, mode, null, null); await extra?.(tx, null, null); });
    return { kind: 'reversed' };
  };
  try {
    if (order.status !== 'granted') return await orderOnly();
    for (let i = 0; ; i++) {
      const mails = await mailsOf(pool, order);
      let taken: Taken | null = null;
      let share: number | null = null;
      try {
        const out = await mutateProfile<ClawResult | null>(order.uid, (cur) => {
          if (!cur) return { next: null, value: null };
          const now = Date.now();
          if (mode.kind === 'unused') {
            const check = refundCheck(cur, { kind: order.kind, grantedAt: order.granted_at?.getTime() ?? 0, given: order.given }, mails.facts, now, mode.cause !== undefined);
            if (!check.ok) return { next: null, value: { kind: 'blocked', check } };
            share = check.share < 1 ? check.share : null;
          }
          const got = reclaim(cur, { productId: order.product_id, given: order.given ?? { gold: order.gold } }, mails.facts, { again: mode.kind !== 'forced' }, now);
          taken = got.taken;
          return { next: got.profile, value: { kind: 'reversed' } };
        }, {
          onWrite: async (tx, prev, next) => {
            // 우편은 계정 잠금 밖에서 읽었다 — 그 사이 받았으면 셈이 다르니 처음부터
            if (JSON.stringify(await mailsOf(tx, order)) !== JSON.stringify(mails)) throw new MailMoved();
            await markRefunded(tx, order, mode, taken, share);
            if (mails.waiting.length) await tx.query('update mail set revoked_at = now() where id = any($1::bigint[])', [mails.waiting]);
            await extra?.(tx, prev as PlayerProfile | null, next);
          },
        });
        // 동시에 온 다른 환불이 먼저 거둬 금화가 없는 것이면 「썼다」가 아니다
        if (out?.kind === 'blocked' && (await readOrder(order.order_id))?.status !== 'granted') return { kind: 'moved' };
        return out ?? await orderOnly();
      } catch (e) {
        if (!(e instanceof MailMoved) || i >= 4) throw e;
      }
    }
  } catch (e) {
    if (e instanceof Moved) return { kind: 'moved' };
    throw e;
  }
}

/** 돌려준다 — 거둔 것 그대로. 주문은 지급됐던 것이면 `granted`, 아니면 `failed`로 돌아간다 */
export async function restore(order: OrderRow): Promise<'restored' | 'moved' | 'stuck'> {
  setContextRef(`pay:${order.order_id}`);
  const back = async (tx: Db): Promise<void> => {
    const r = await tx.query(
      `update payment_orders set status = case when granted_at is null then 'failed' else 'granted' end, refunded_at = null, refunded_aud = null, taken = null,
              refund_mode = null, refund_cause = null, refund_requested_at = null, refund_share = null
        where order_id = $1 and status = 'refunded'`, [order.order_id]);
    if (r.rowCount !== 1) throw new Moved();
  };
  try {
    const taken = order.taken;
    let mailed: OfficerId[] = [];
    const done = taken && await mutateProfile<boolean>(order.uid, (cur) => {
      if (!cur) return { next: null, value: false };
      const got = giveBack(cur, order.product_id, taken, Date.now());
      mailed = got.mailed;
      return { next: got.profile, value: true };
    }, { onWrite: async (tx) => { await back(tx); if (mailed.length) await insertPackMail(tx, order.uid, mailed); } });
    if (!done) await inTx(back);
    return 'restored';
  } catch (e) {
    if (e instanceof Moved) return 'moved';
    // 그 사이 같은 묶음을 다시 샀다(고유 인덱스) — 두 번 줄 수 없다. 사람이 본다
    if ((e as { code?: string }).code === '23505') {
      console.error(`[pay] 주문 ${order.order_id} — 되돌림이 풀렸는데 같은 묶음을 이미 다시 샀다. 그대로 둔다`);
      return 'stuck';
    }
    throw e;
  }
}

// ── 결제사의 상태에 맞추기 ─────────────────────────────────────

export type SyncOutcome = 'reversed' | 'restored' | 'same' | 'partial' | 'unknown' | 'waiting' | 'stuck';

/** 같은 주문을 동시에 맞추지 않는다 — 먼저 물은 낡은 답이 나중에 적히지 않게. 서버가 여럿이면 못 막고, 맞추기 작업이 바로잡는다 */
const busy = new Map<string, Promise<unknown>>();

export function syncReversal(orderId: string, provider: PaymentProvider, nowMs = Date.now()): Promise<SyncOutcome> {
  const run = (busy.get(orderId) ?? Promise.resolve()).catch(() => {}).then(() => syncNow(orderId, provider, nowMs));
  busy.set(orderId, run);
  void run.catch(() => {}).finally(() => { if (busy.get(orderId) === run) busy.delete(orderId); });
  return run;
}

async function syncNow(orderId: string, provider: PaymentProvider, nowMs: number): Promise<SyncOutcome> {
  const order = await readOrder(orderId);
  if (!order || order.provider !== provider.id) return 'unknown';
  const rev = await provider.reversal(order);
  if (!rev) return 'unknown';
  await saveDisputes(order, rev);
  const full = rev.charged > 0 && rev.refunded >= rev.charged;
  const disputed = rev.disputes.some((d) => ['open', 'lost'].includes(disputeState(d.status)));
  if (full || disputed) {
    if (order.status === 'refunded') return 'same';
    return (await clawback(order, { kind: 'forced', by: disputed ? 'dispute' : 'provider' })).kind === 'reversed' ? 'reversed' : 'same';
  }
  if (order.status === 'refunded') {
    // 안 쓴 만큼만 돌려준 환불 — 그 몫이 나갔으면 끝난 것이다
    if (order.refund_mode && rev.refunded >= refundDue(rev.charged, order.refund_share)) return 'same';
    if (order.refund_requested_at && nowMs - order.refund_requested_at.getTime() < REFUND_SETTLE_MS) return 'waiting';
    const r = await restore(order);
    return r === 'moved' ? 'same' : r;
  }
  return rev.refunded > 0 ? 'partial' : 'same';
}

const LIVE = `state in ('open', 'lost') and forgiven_at is null`;
const COUNTED = `${LIVE} and verdict = 'unjustified'`;

/** 지불 거절을 적는다. 판정할 것이 새로 생기면 같은 트랜잭션에서 징후를 연다 — 이미 있던 것을 다시 물을 때는 안 연다 */
async function saveDisputes(order: OrderRow, rev: Reversal): Promise<void> {
  await inTx(async (tx) => {
    await tx.query('update payment_orders set payment_id = coalesce(payment_id, $2), refunded_amount = nullif($3::bigint, 0) where order_id = $1',
      [order.order_id, rev.paymentId, rev.refunded]);
    if (rev.disputes.length === 0) return;
    // 같은 사건 둘이 동시에 와도 새로 생긴 것은 한 번만 센다
    await tx.query('select pg_advisory_xact_lock(hashtext($1))', [`dispute:${order.uid}`]);
    const before = await countDisputes(tx, order.uid, TO_JUDGE);
    for (const d of rev.disputes) {
      await tx.query(
        `insert into payment_disputes (provider, dispute_id, order_id, uid, status, state, amount, currency, opened_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, to_timestamp($9::float8 / 1000))
         on conflict (provider, dispute_id) do update set status = excluded.status, state = excluded.state, amount = excluded.amount,
           updated_at = case when payment_disputes.status = excluded.status then payment_disputes.updated_at else now() end`,
        [order.provider, d.id, order.order_id, order.uid, d.status, disputeState(d.status), d.amount, d.currency, d.openedAtMs]);
    }
    const now = await countDisputes(tx, order.uid, TO_JUDGE);
    if (now <= before) return;
    // 징후는 계정에 걸린다 — 지운 계정이면 열 곳이 없다
    const alive = await tx.query('select 1 from auth.users where id = $1', [order.uid]);
    if (alive.rowCount) await raise(tx, order.uid, 'dispute', 'pay.judge', { disputes: now, orderId: order.order_id });
  });
}

/** 아직 판정하지 않은 것 */
const TO_JUDGE = `${LIVE} and verdict is null`;

async function countDisputes(db: Db, uid: string, which: string): Promise<number> {
  const r = await db.query<{ n: number }>(`select count(*)::int as n from payment_disputes where uid = $1 and ${which}`, [uid]);
  return r.rows[0]!.n;
}

/** 이 계정의 새 결제를 막나 — 정당한 까닭이 없다고 판정한 지불 거절이 둘(이긴 것 · 관리자가 푼 것은 뺀다). 게임은 그대로 한다 */
export const payBlocked = async (uid: string): Promise<boolean> => await countDisputes(pool, uid, COUNTED) >= DISPUTES_TO_BLOCK;

/** 막힘을 푼다 — 지금까지의 지불 거절(`only`면 그 하나)을 더 세지 않는다. 푼 수를 돌려준다 */
export const forgiveDisputes = (uid: string, only: string | null, extra: (tx: PoolClient, n: number) => Promise<void>): Promise<number> => inTx(async (tx) => {
  const r = await tx.query(`update payment_disputes set forgiven_at = now() where uid = $1 and ($2::text is null or dispute_id = $2) and ${COUNTED}`, [uid, only]);
  const n = r.rowCount ?? 0;
  if (n > 0) await extra(tx, n);
  return n;
});

// ── 관리자의 환불 ────────────────────────────────────────────

export type RefundResult =
  /** `pending` — 거뒀는데 결제사의 답을 못 받았다. 맞추기 작업이 확인해, 환불이 없으면 되돌린다 */
  | { kind: 'refunded'; pending: boolean }
  | { kind: 'blocked'; check: RefundCheck }
  | { kind: 'already' }
  | { kind: 'unpaid' }
  | { kind: 'refused'; message: string };

/**
 * **먼저 거두고 그다음 돌려준다** — 반대로 하면 환불이 되는 사이에 그 금화를 쓸 수 있다. 결제사가 거절하면 그 자리에서 되돌린다.
 * 지급되지 않은 주문(결제는 됐는데 못 받은 것)은 결제사에 「돈이 들어왔나」부터 묻는다.
 */
export async function refundOrder(order: OrderRow, mode: AdminRefund, provider: PaymentProvider, extra: Extra): Promise<RefundResult> {
  if (order.status === 'refunded') return { kind: 'already' };
  if (order.status !== 'granted' && (mode.kind === 'unused' || (await provider.lookup(order)).status !== 'paid')) return { kind: 'unpaid' };
  const claw = await clawback(order, mode, extra);
  if (claw.kind === 'blocked') return claw;
  if (claw.kind === 'moved') return { kind: 'already' };
  const now = (await readOrder(order.order_id))!;
  const note = (outcome: string, body: unknown = null): Promise<void> =>
    recordPayEvent({ provider: provider.id, eventId: null, orderId: order.order_id, kind: 'refund', body, outcome });
  try {
    let amount: number | null = null;
    if (now.refund_share !== null) {
      // 낸 통화(Adaptive Pricing이면 달러가 아닐 수 있다)의 금액은 결제사가 안다. 이미 일부 돌려준 것은 뺀다
      const rev = await provider.reversal(order);
      if (!rev) throw new ProviderRefused('결제사에 이 주문의 결제가 없다');
      amount = refundDue(rev.charged, now.refund_share) - rev.refunded;
    }
    if (amount === null || amount > 0) await provider.refund(order, amount, `refund-${order.order_id}-${now.refund_requested_at!.getTime()}`);
    await note('refunded', { mode, amount });
    return { kind: 'refunded', pending: false };
  } catch (e) {
    if (!(e instanceof ProviderUnavailable)) throw e;
    if (!(e instanceof ProviderRefused)) { await note('pending', { error: e.message }); return { kind: 'refunded', pending: true }; }
    const back = await restore(now);
    await note(`refused:${back}`, { error: e.message });
    return { kind: 'refused', message: e.message };
  }
}
