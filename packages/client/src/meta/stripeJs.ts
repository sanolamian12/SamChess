/**
 * **Stripe.js** (2026-12-27, 수익 모델 ③-4) — 게임 안 결제창을 그리는 Stripe의 스크립트. **js.stripe.com에서 바로 받는다**(Stripe의 조건 — 번들에
 * 넣거나 우리 서버에 두지 않는다). 처음 결제를 누를 때만 받는다. 카드 칸은 Stripe의 iframe 안이라 게임은 카드 번호를 못 본다.
 *
 * 판(`endive`)은 Stripe.js의 큰 버전 이름이다 — 올리면 `createEmbeddedCheckoutPage`가 그대로인지 보고 `tools/pay_ux.ts`를 다시 돌린다.
 */
const SRC = 'https://js.stripe.com/endive/stripe.js';

export interface EmbeddedCheckout { mount(at: HTMLElement): void; destroy(): void }
interface StripeApi {
  createEmbeddedCheckoutPage(o: { fetchClientSecret: () => Promise<string>; onComplete: () => void }): Promise<EmbeddedCheckout>;
}
type StripeFactory = (publicKey: string) => StripeApi;

let loading: Promise<StripeFactory> | null = null;

function load(): Promise<StripeFactory> {
  loading ??= new Promise<StripeFactory>((resolve, reject) => {
    const el = document.createElement('script');
    el.src = SRC;
    el.async = true;
    el.onload = () => {
      const f = (window as { Stripe?: StripeFactory }).Stripe;
      if (f) resolve(f); else reject(new Error('Stripe.js가 비어 있다'));
    };
    el.onerror = () => { el.remove(); reject(new Error('Stripe.js를 못 받았다')); };
    document.head.append(el);
  }).catch((e: unknown) => { loading = null; throw e; });   // 다음 누름에 다시 받는다
  return loading;
}

/** 결제창 하나를 만든다. 다 쓰면 반드시 `destroy()` — 남아 있으면 다음 창이 안 만들어진다 */
export async function openCheckout(publicKey: string, clientSecret: string, onComplete: () => void): Promise<EmbeddedCheckout> {
  const stripe = (await load())(publicKey);
  return stripe.createEmbeddedCheckoutPage({ fetchClientSecret: () => Promise.resolve(clientSecret), onComplete });
}
