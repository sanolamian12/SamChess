/**
 * **게임 안 결제창** (2026-12-27 기획자, 수익 모델 ③-4) — 장터 · 출정록이 함께 쓴다. 결제 길은 이것 하나다.
 *
 * ```
 * [어둠]  ┌ 상품 이름 ········ 값 ┐
 *         │  결제사의 결제창(iframe)  │   ← Stripe가 그린다. 가짜 결제사면 서버의 시험용 창
 *         └ [닫기] ────────┘
 * ```
 *
 * `usePay()`가 걸음을 쥔다 — `buy(상품)` → 동의(`PayConsentModal`) → 주문 → 창 → (끝) → 확정될 때까지 몇 번 묻기 → `onGranted`. 말할 것은 `say`로(내관).
 * **어둠을 눌러도 안 닫힌다** — 카드 번호를 치다 잘못 눌러 날리지 않게. [닫기]는 창을 곧바로 걷고 정리는 뒤에서 한다(가리개 없음).
 * 화면을 떠나면(언마운트) 열린 창을 정리한다.
 */
import { useEffect, useRef, useState } from 'react';
import type { PlayerProfile } from '@samchess/meta';
import { t } from '../i18n/index.ts';
import { errorText } from '../i18n/reason.ts';
import { offlineSay } from '../meta/storage.ts';
import { FAKE_PAY_MESSAGE, closeOrder, confirmOrder, createOrder, payConfig } from '../meta/pay.ts';
import type { ConfirmResult, PayConfig, PayOrder } from '../meta/pay.ts';
import { openCheckout } from '../meta/stripeJs.ts';
import type { EmbeddedCheckout } from '../meta/stripeJs.ts';
import { Layer } from './market/parts.tsx';
import { PayConsentModal } from './Consent.tsx';

export interface PayItem { id: string; name: React.ReactNode; price: string }
export interface PayGranted { product: string; gold: number; profile: PlayerProfile | null }

/** 확정을 다시 묻는 횟수 · 사이 — 그래도 아직이면 「확인 중」이라고 말한다(웹훅이 뒤에 지급한다) */
const CONFIRM_TRIES = 5;
const CONFIRM_GAP_MS = 2_000;

export function usePay({ say, onGranted }: {
  say: (text: string | null) => void;
  onGranted: (got: PayGranted) => void;
}): { open: boolean; paying: boolean; showing: boolean; buy: (item: PayItem) => void; node: React.JSX.Element | null } {
  const [config, setConfig] = useState<PayConfig | null>(null);
  const [paying, setPaying] = useState(false);
  const [shown, setShown] = useState<{ item: PayItem; order: PayOrder } | null>(null);
  /** 결제 전의 확인 — 동의해야 주문을 만든다 */
  const [asking, setAsking] = useState<PayItem | null>(null);
  const alive = useRef(true);
  const live = useRef<PayOrder | null>(null);
  live.current = shown?.order ?? null;
  useEffect(() => {
    alive.current = true;
    void payConfig().then((c) => { if (alive.current) setConfig(c); });
    return () => {
      alive.current = false;
      // 창을 연 채 화면을 떠났다 — 주문을 정리한다. 못 해도 결제사가 30분 뒤 닫는다
      if (live.current) void closeOrder(live.current.orderId).catch(() => null);
    };
  }, []);

  /** 끝난 주문 — 지급이면 참. 닫은 것은 말하지 않는다(빤한 것) */
  const settle = (product: string, r: ConfirmResult): boolean => {
    if (r.status === 'granted') { onGranted({ product, gold: r.gold, profile: r.profile }); return true; }
    if (r.status === 'pending') return false;
    if (r.status === 'failed' && r.code === 'closed') return true;
    say(t(r.status === 'failed' ? 'say.pay.failed' : 'say.pay.held'));
    return true;
  };

  const buy = (item: PayItem): void => {
    if (paying || shown || asking || !config?.enabled) return;
    say(null);
    setAsking(item);
  };

  const order = (item: PayItem): void => {
    setAsking(null);
    setPaying(true);
    void createOrder(item.id).then((order) => {
      if (!alive.current) { if (order) void closeOrder(order.orderId).catch(() => null); return; }
      if (order) setShown({ item, order }); else say(offlineSay());
    }, (e: unknown) => { if (alive.current) say(errorText(e)); }).finally(() => { if (alive.current) setPaying(false); });
  };

  const finish = (): void => {
    if (!shown) return;
    const { item, order } = shown;
    setShown(null);
    setPaying(true);
    void (async () => {
      for (let i = 0; i < CONFIRM_TRIES; i++) {
        const r = await confirmOrder(order.orderId);
        if (!alive.current) return;
        if (!r) { say(offlineSay()); return; }
        if (settle(item.id, r)) return;
        await new Promise((res) => setTimeout(res, CONFIRM_GAP_MS));
      }
      if (alive.current) say(t('say.pay.pending'));
    })().catch((e: unknown) => { if (alive.current) say(errorText(e)); }).finally(() => { if (alive.current) setPaying(false); });
  };

  /** 창을 걷고 뒤에서 정리한다 — 닫는 순간 이미 결제됐으면 그대로 받는다 */
  const close = (why?: string): void => {
    if (!shown) return;
    const { item, order } = shown;
    setShown(null);
    if (why) say(why);
    void closeOrder(order.orderId).then((r) => {
      if (alive.current && r && !settle(item.id, r)) say(t('say.pay.pending'));
    }, () => null);
  };

  return {
    open: config?.enabled === true,
    paying,
    showing: shown !== null || asking !== null,
    buy,
    node: asking ? (
      <Layer><PayConsentModal name={asking.name} price={asking.price} onPay={() => order(asking)} onClose={() => setAsking(null)} /></Layer>
    ) : shown && (
      <PayWindow key={shown.order.orderId} item={shown.item} order={shown.order} publicKey={config?.publicKey ?? null}
        onDone={finish} onClose={() => close()} onBroken={() => close(t('reason.pay.unavailable'))} />
    ),
  };
}

function PayWindow({ item, order, publicKey, onDone, onClose, onBroken }: {
  item: PayItem; order: PayOrder; publicKey: string | null;
  onDone: () => void; onClose: () => void;
  /** 결제창을 못 그렸다(스크립트를 못 받음 · 키 없음) */
  onBroken: () => void;
}): React.JSX.Element {
  const at = useRef<HTMLDivElement | null>(null);
  const cb = useRef({ onDone, onBroken });
  cb.current = { onDone, onBroken };
  const frame = 'frame' in order ? order.frame : null;

  useEffect(() => {
    if (!('clientSecret' in order)) return undefined;
    if (!publicKey) { cb.current.onBroken(); return undefined; }
    let gone = false;
    let made: EmbeddedCheckout | null = null;
    void openCheckout(publicKey, order.clientSecret, () => { if (!gone) cb.current.onDone(); }).then((c) => {
      if (gone || !at.current) { c.destroy(); return; }
      made = c;
      c.mount(at.current);
    }).catch(() => { if (!gone) cb.current.onBroken(); });
    return () => { gone = true; made?.destroy(); };
  }, []);

  useEffect(() => {
    if (!frame) return undefined;
    const origin = new URL(frame).origin;
    const hear = (e: MessageEvent): void => { if (e.origin === origin && e.data === FAKE_PAY_MESSAGE) cb.current.onDone(); };
    window.addEventListener('message', hear);
    return () => window.removeEventListener('message', hear);
  }, [frame]);

  return (
    <Layer>
      <div className="modal-back pay-back" data-modal="pay" data-order={order.orderId}>
        <div className="modal mkt-confirm pay-window">
          <p className="pay-head"><b className="pay-name">{item.name}</b><b className="pay-price">{item.price}</b></p>
          <div className="pay-body" ref={at} data-field="payBody">
            {frame && <iframe className="pay-frame" src={frame} title="pay" />}
          </div>
          <button type="button" className="btn wide" data-action="payClose" onClick={onClose}><span className="lbl">{t('pay.close')}</span></button>
        </div>
      </div>
    </Layer>
  );
}
