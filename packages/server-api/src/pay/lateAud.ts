/**
 * **늦게 정해지는 AUD를 채운다** (2026-12-26, Stripe 진짜 왕복에서 나왔다).
 *
 * 웹훅은 결제 1 ~ 2초 만에 오는데 Stripe의 잔액 거래(AUD 정산액 · 환율)는 그 **뒤에** 생긴다 — 지급하는 순간에는 대개 비어 있다(네 번 중 세 번).
 * 돌아온 화면의 `/pay/confirm`도 이미 지급된 주문이면 결제사에 안 묻는다. 그래서 서버가 5분마다 빈 주문만 다시 묻는다.
 * 금화 · 주문 상태는 안 건드린다(`fillLateAud`). 여러 대가 함께 돌아도 `fillAud`의 조건(`aud is null`)이 한 번만 적는다.
 */
import { pool } from '../db.ts';
import { activeProvider } from './config.ts';
import { fillLateAud } from './grant.ts';
import { readOrder } from './orders.ts';

const EVERY_MS = 5 * 60_000;
/** 한 번에 묻는 주문 수 */
const BATCH = 50;
/** 이만큼 지난 주문은 더 안 묻는다 — 그래도 비면 `recheckOrder()`로 사람이 */
const GIVE_UP_DAYS = 7;

/** 지급됐는데 AUD가 빈 주문을 결제사에 다시 묻는다. 한 주문의 실패가 나머지를 막지 않는다 */
export async function fillMissingAud(): Promise<{ asked: number; filled: number; failed: number }> {
  const out = { asked: 0, filled: 0, failed: 0 };
  const provider = activeProvider();
  if (!provider) return out;
  // 최근 것부터 — 끝내 안 채워지는 주문이 쌓여도 새 주문이 밀리지 않는다
  const r = await pool.query<{ order_id: string }>(
    `select order_id from payment_orders where status in ('granted', 'refunded') and aud is null and provider = $1
       and granted_at > now() - make_interval(days => $2) order by granted_at desc limit $3`, [provider.id, GIVE_UP_DAYS, BATCH]);
  for (const { order_id } of r.rows) {
    out.asked++;
    try {
      const order = await readOrder(order_id);
      if (order && await fillLateAud(order, await provider.lookup(order))) out.filled++;
    } catch (e) {
      out.failed++;
      console.warn(`[pay] AUD를 못 채웠다 — ${order_id}`, e instanceof Error ? e.message : e);
    }
  }
  return out;
}

/** 5분마다. `busy`면 그 회는 건너뛴다(급한 일이 아니다) */
export function startLateAudTimer(busy: () => boolean): void {
  let running = false;
  setInterval(() => {
    if (running || busy()) return;
    running = true;
    void fillMissingAud()
      .then((r) => { if (r.asked > 0) console.log(`[pay] 늦은 AUD — 물음 ${r.asked} · 채움 ${r.filled} · 실패 ${r.failed}`); },
        (e: unknown) => console.error('[pay] 늦은 AUD 점검 실패', e))
      .finally(() => { running = false; });
  }, EVERY_MS).unref();
}
