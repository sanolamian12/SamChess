/**
 * **지불 거절의 판정** (2027-01-02 기획자 — 결정 43 ② · ③을 바꿈) — 카드사에 청한 취소에 정당한 까닭이 있었는지는 관리자가 건마다 정한다.
 *
 * | 판정 | 그 뒤 |
 * |---|---|
 * | 아직 · 정당한 까닭이 있다 | 남은 것만 거둔 채로 둔다 — 빚도 없고 막는 횟수에도 안 센다 |
 * | 정당한 까닭이 없다 | 그 순간 알리는 우편이 가고 횟수에 센다(둘이면 새 결제를 막는다). **알린 뒤 14일**이 지나면 관리자가 모자란 금화를 빚으로 남길 수 있다 |
 *
 * 빚은 저절로 남기지 않는다 — 그동안 온 말을 사람이 읽고 정한다. 판정을 「있다」로 바꾸면 남긴 빚도 되돌린다.
 */
import type { PoolClient } from 'pg';
import { DISPUTE_NOTICE_DAYS, MAIL_LANGS, MAIL_TTL_MS, SUPPORT_MAIL, forgiveDebt, leaveDebt, shortfall } from '@samchess/meta';
import type { DisputeVerdict, MailText, PlayerProfile, Taken } from '@samchess/meta';
import { pool } from '../db.ts';
import { mutateProfile } from '../profileStore.ts';
import { setContextRef } from '../requestContext.ts';
import { readOrder } from './orders.ts';
import type { OrderRow } from './provider.ts';
import { Moved, inTx, mailsOf } from './reverse.ts';

/** 아직 번역하지 않는 법률 글이라 한국어가 아니면 영어다(`client/i18n/legalText.ts`와 같다) */
const inAll = (ko: string, en: string): MailText => Object.fromEntries(MAIL_LANGS.map((l) => [l, l === 'ko' ? ko : en])) as MailText;
export const NOTICE_TITLE = inAll('결제 취소에 대한 안내', 'About Your Payment Reversal');
export const noticeBody = (day: string): MailText => inAll(
  `${day}(UTC)에 결제하신 상품의 돈이 카드사를 거쳐 돌아갔습니다. 살펴보았으나 정당한 까닭을 찾지 못했습니다.\n\n` +
  `산 금화를 이미 쓰셨다면 ${DISPUTE_NOTICE_DAYS}일 뒤에 모자란 만큼 금화가 0 아래로 내려갈 수 있습니다. 이런 취소가 두 번이면 새 결제를 막습니다. 게임은 계속하실 수 있습니다.\n\n` +
  `다르게 생각하시면 ${SUPPORT_MAIL}로 알려 주십시오. 다시 살펴보겠습니다.`,
  `The payment you made on ${day} (UTC) was returned through your card company. We reviewed it and did not find a valid reason.\n\n` +
  `If you already spent the gold you bought, your gold may go below zero by the missing amount after ${DISPUTE_NOTICE_DAYS} days. After two reversals like this, we block new payments. You can keep playing.\n\n` +
  `If you disagree, write to ${SUPPORT_MAIL} and we will look at it again.`);

interface DisputeRow { dispute_id: string; order_id: string; uid: string; state: 'none' | 'open' | 'won' | 'lost'; verdict: DisputeVerdict | null; judged_at: Date | null }
type Extra = (tx: PoolClient, dispute: DisputeRow, before: PlayerProfile | null, after: PlayerProfile | null, gold: number) => Promise<void>;
export type JudgeResult = 'ok' | 'notFound' | 'closed' | 'same' | 'moved';
export type DebtResult = { kind: 'ok'; gold: number } | { kind: 'notFound' | 'notJudged' | 'early' | 'nothing' | 'moved' };

const read = async (id: string): Promise<DisputeRow | null> =>
  (await pool.query<DisputeRow>('select dispute_id, order_id, uid, state, verdict, judged_at from payment_disputes where dispute_id = $1', [id])).rows[0] ?? null;

/** 그 사이 주문이 되살아났거나 다른 관리자가 빚을 건드렸으면 0줄이다 */
async function setTaken(tx: PoolClient, order: OrderRow, taken: Taken): Promise<void> {
  const r = await tx.query(`update payment_orders set taken = $2 where order_id = $1 and status = 'refunded' and taken = $3::jsonb`,
    [order.order_id, JSON.stringify(taken), JSON.stringify(order.taken)]);
  if (r.rowCount !== 1) throw new Moved();
}

export async function judgeDispute(id: string, verdict: DisputeVerdict, extra: Extra): Promise<JudgeResult> {
  const d = await read(id);
  if (!d) return 'notFound';
  if (d.state !== 'open' && d.state !== 'lost') return 'closed';
  if (d.verdict === verdict) return 'same';
  const order = (await readOrder(d.order_id))!;
  setContextRef(`pay:${d.order_id}`);
  const write = async (tx: PoolClient, before: PlayerProfile | null, after: PlayerProfile | null, gold: number): Promise<void> => {
    const r = await tx.query(
      `update payment_disputes set verdict = $2, judged_at = now() where dispute_id = $1 and state in ('open', 'lost') and verdict is not distinct from $3`, [id, verdict, d.verdict]);
    if (r.rowCount !== 1) throw new Moved();
    if (verdict === 'unjustified' && (await tx.query('select 1 from auth.users where id = $1', [d.uid])).rowCount) {
      const day = (order.granted_at ?? order.created_at).toISOString().slice(0, 10);
      await tx.query(
        `insert into mail (sent_at, expires_at, target_uid, title, body, rewards, sent_by)
         values (now(), now() + make_interval(secs => $1::double precision / 1000), $2, $3, $4, '[]', 'pay:notice')`,
        [MAIL_TTL_MS, d.uid, JSON.stringify(NOTICE_TITLE), JSON.stringify(noticeBody(day))]);
    }
    await extra(tx, d, before, after, gold);
  };
  try {
    const taken = order.taken;
    let done = false;
    if (verdict === 'justified' && taken?.debt) {
      let next: Taken;
      done = await mutateProfile<boolean>(d.uid, (cur) => {
        if (!cur) return { next: null, value: false };
        const got = forgiveDebt(cur, taken);
        next = got.taken;
        return { next: got.profile, value: true };
      }, { onWrite: async (tx, prev, now) => { await setTaken(tx, order, next); await write(tx, prev as PlayerProfile | null, now, taken.debt!); } });
    }
    if (!done) await inTx((tx) => write(tx, null, null, 0));
    return 'ok';
  } catch (e) {
    if (e instanceof Moved) return 'moved';
    throw e;
  }
}

/** 모자란 금화를 빚으로 남긴다 — 「정당한 까닭이 없다」고 알린 뒤 14일이 지났을 때만 */
export async function chargeDebt(id: string, nowMs: number, extra: Extra): Promise<DebtResult> {
  const d = await read(id);
  if (!d) return { kind: 'notFound' };
  if (d.verdict !== 'unjustified' || !d.judged_at || (d.state !== 'open' && d.state !== 'lost')) return { kind: 'notJudged' };
  if (nowMs < d.judged_at.getTime() + DISPUTE_NOTICE_DAYS * 86_400_000) return { kind: 'early' };
  const order = (await readOrder(d.order_id))!;
  const { given, taken } = order;
  if (order.status !== 'refunded' || !given || !taken || taken.debt) return { kind: 'nothing' };
  const short = shortfall(given, (await mailsOf(pool, order)).facts, taken);
  if (short === 0) return { kind: 'nothing' };
  setContextRef(`pay:${d.order_id}`);
  try {
    let next: Taken;
    const done = await mutateProfile<boolean>(d.uid, (cur) => {
      if (!cur) return { next: null, value: false };
      const got = leaveDebt(cur, taken, short);
      next = got.taken;
      return { next: got.profile, value: true };
    }, {
      onWrite: async (tx, prev, now) => {
        // 그 사이 판정이 바뀌지 않았는지 함께 잠근다
        const still = await tx.query(`select 1 from payment_disputes where dispute_id = $1 and verdict = 'unjustified' and state in ('open', 'lost') for update`, [id]);
        if (!still.rowCount) throw new Moved();
        await setTaken(tx, order, next);
        await extra(tx, d, prev as PlayerProfile | null, now, short);
      },
    });
    return done ? { kind: 'ok', gold: short } : { kind: 'nothing' };
  } catch (e) {
    if (e instanceof Moved) return { kind: 'moved' };
    throw e;
  }
}
