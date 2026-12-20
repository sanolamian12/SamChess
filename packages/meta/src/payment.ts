/**
 * **결제 — 상품 표 · 지급 규칙** (2026-12-20, 수익 모델 트랙 ③ · `docs/수익모델/로드맵.md` · 설계 `Design/결제연동_설계안.html`).
 *
 * 금화는 **결제로만** 생긴다(관리자 조정 · 우편은 따로 감사 로그가 남는 예외). 결제로 계정이 바뀌는 자리는 서버의 `grantOrder()` 하나이고
 * (`server-api/src/pay/grant.ts`), 「상품을 받으면 계정이 어떻게 되나」는 여기 `grantProduct()`가 정한다 — 순수 함수라 `npm test`가 고정한다.
 *
 * **상품 표의 정본은 여기다** — 화면(장터 금화 충전 판)은 `id`에 그림 · 붓 획만 붙이고 가격 · 금화는 이 표에서 읽는다.
 * 서버가 주문을 만들 때도 이 표에서 금액을 정한다 — 화면이 보낸 금액은 안 믿는다. 옛 `economy.json`의 `goldPacks`(10 · 60 · 120냥)는 걷었다.
 *
 * 상품 종류는 다섯 — `gold`(금화 꾸러미) · `stipend`(녹봉 30일권, 로드맵 결정 13) · `starter`(명장 초빙 묶음, 결정 11) · `pass`(시대 시즌 패스) ·
 * `skin`(의상). **지금 파는 것은 `gold`뿐**이고 나머지는 자리만 있다 — 표에 줄이 없고 `grantProduct()`가 받지 않는다.
 *
 * 값은 리터럴로 적는다 — 관리자 화면이 `ProductKind` · `PayProviderId`를 타입으로 읽는다(`AdminPaymentRow`).
 */
import type { PlayerProfile } from './types.ts';

/** 상품 종류 — 관리자 「과금」 탭의 「종류」 칸 */
export const PRODUCT_KINDS = ['gold', 'stipend', 'starter', 'pass', 'skin'] as const;
export type ProductKind = typeof PRODUCT_KINDS[number];

/** 지금 파는 종류 — 늘리면 `grantProduct()`에 그 갈래를 함께 적는다(안 적으면 회귀가 떨어진다) */
export const ON_SALE_KINDS: readonly ProductKind[] = ['gold'];

/**
 * 결제사 — `fake`는 개발 · 회귀용 가짜 결제창(운영에서는 서버가 안 뜬다), `stripe`는 Stripe Checkout(웹).
 * 스토어 인앱결제(`google` · `apple`)는 앱을 낼 때 더한다.
 */
export const PAY_PROVIDERS = ['fake', 'stripe'] as const;
export type PayProviderId = typeof PAY_PROVIDERS[number];

/** 가격 — `amount`는 그 통화의 **정수 최소 단위**(원 · 센트). 부동소수 금지 */
export interface Price { currency: string; amount: number }

export interface Product {
  /** 주문 · 장부 · 관리자 화면에 남는 이름 — 한 번 판 id는 바꾸지 않는다(옛 주문이 가리킨다) */
  id: string;
  kind: ProductKind;
  /** 주는 금화 (`gold` 상품) */
  gold: number;
  /**
   * 기준 가격 — 지금은 원화(2026-12-07 기획자 값). 해외 손님에게는 결제사가 그 나라 통화로 바꿔 보여 준다(Stripe Adaptive Pricing —
   * 대시보드에서 켠다). 그때도 주문 · 결제사 응답의 금액은 이 기준 통화로 온다. 기준 통화를 USD로 바꿀지는 기획자 물음(로드맵 §5)
   */
  price: Price;
}

/**
 * 금화 꾸러미 여섯 — 싼 것부터 (값은 2026-12-07 기획자, 그때는 화면 `MarketScreen.tsx`의 `GOLD_SHOP`에 임시로 있었다).
 * 「보너스 +N%」 글자는 안 넣는다(설계안 §11-⑥ 추천).
 */
export const PRODUCTS = [
  { id: 'gold35', kind: 'gold', gold: 35, price: { currency: 'KRW', amount: 3_000 } },
  { id: 'gold60', kind: 'gold', gold: 60, price: { currency: 'KRW', amount: 5_000 } },
  { id: 'gold130', kind: 'gold', gold: 130, price: { currency: 'KRW', amount: 10_000 } },
  { id: 'gold280', kind: 'gold', gold: 280, price: { currency: 'KRW', amount: 20_000 } },
  { id: 'gold450', kind: 'gold', gold: 450, price: { currency: 'KRW', amount: 30_000 } },
  { id: 'gold800', kind: 'gold', gold: 800, price: { currency: 'KRW', amount: 50_000 } },
] as const satisfies readonly Product[];

export type ProductId = typeof PRODUCTS[number]['id'];

const BY_ID: ReadonlyMap<string, Product> = new Map(PRODUCTS.map((p) => [p.id, p]));

/** 상품 — 모르는 id면 `undefined` */
export const productById = (id: string): Product | undefined => BY_ID.get(id);

/** 지금 살 수 있는 상품인가 — 표에 있고 파는 종류 */
export const onSale = (p: Product | undefined): p is Product => p !== undefined && ON_SALE_KINDS.includes(p.kind);

/**
 * 한 계정이 **확정하지 않은 주문**을 한 시간에 몇 개까지 만들 수 있나 — 주문만 만들고 결제창을 닫는 것을 되풀이해 표를 채우지 못하게.
 * 넘으면 `pay.tooMany`
 */
export const PAY_OPEN_ORDERS_PER_HOUR = 10;

/**
 * 결제창의 유효 시간(분) — 이 안에 결제하지 않으면 결제사가 창을 닫고 주문은 `failed(expired)`가 된다.
 * Stripe Checkout은 30분 ~ 24시간을 받는다(2026-12-20 문서 확인)
 */
export const PAY_CHECKOUT_MINUTES = 30;

/**
 * **상품을 계정에 넣는다** — 결제가 확정된 주문 하나에 한 번. 순수 함수다(같은 트랜잭션의 주문 상태는 서버가 바꾼다).
 * 파는 종류가 아니면 던진다 — 표에 없는 상품이 결제됐다는 것은 서버 쪽 잘못이고, 던지면 지급이 되감겨 주문이 그대로 남는다(관리자가 본다).
 */
export function grantProduct(profile: PlayerProfile, product: Product): PlayerProfile {
  switch (product.kind) {
    case 'gold':
      return { ...profile, gold: profile.gold + product.gold };
    default:
      throw new Error(`아직 팔지 않는 상품 종류다 — ${product.kind} (${product.id})`);
  }
}

/**
 * 결제사가 말한 결제가 **이 주문의 것인가** — 금액 · 통화 · 주문 번호를 주문(서버가 표에서 정한 값)과 맞춘다.
 * 맞으면 `null`, 아니면 어긋난 칸. 어긋나면 지급하지 않고 주문을 보류한다(관리자가 본다) — 「1,000원 내고 5만 원 꾸러미」를 막는 자리다.
 * 금액은 **세금 · 할인 전**(Stripe의 `amount_subtotal`)으로 견준다 — 결제사가 나라 세금을 얹어도 상품 값은 같다.
 */
export function paymentMismatch(
  order: { orderId: string; currency: string; amount: number },
  paid: { orderId: string | null; currency: string; amount: number },
): 'orderId' | 'currency' | 'amount' | null {
  if (paid.orderId !== order.orderId) return 'orderId';
  if (paid.currency.toUpperCase() !== order.currency.toUpperCase()) return 'currency';
  if (paid.amount !== order.amount) return 'amount';
  return null;
}

/** 주문 상태 — `paid`는 DB에 머무는 상태가 아니다(관리자 화면이 「증표는 있는데 아직 `created`」를 그렇게 보여 준다) */
export const PAY_ORDER_STATUSES = ['created', 'granted', 'refunded', 'failed'] as const;
export type PayOrderStatus = typeof PAY_ORDER_STATUSES[number];
