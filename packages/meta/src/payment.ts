/**
 * **결제 — 상품 표 · 지급 규칙** (2026-12-20, 수익 모델 트랙 ③ · `docs/수익모델/로드맵.md` · 설계 `Design/결제연동_설계안.html`).
 *
 * 금화는 **결제로만** 생긴다(관리자 조정 · 우편은 따로 감사 로그가 남는 예외). 결제로 계정이 바뀌는 자리는 서버의 `grantOrder()` 하나이고
 * (`server-api/src/pay/grant.ts`), 「상품을 받으면 계정이 어떻게 되나」는 여기 `grantProduct()`가 정한다 — 순수 함수라 `npm test`가 고정한다.
 *
 * **상품 표의 정본은 여기다** — 화면(장터 금화 충전 판)은 `id`에 그림 · 붓 획만 붙이고 가격 · 금화는 이 표에서 읽는다.
 * 서버가 주문을 만들 때도 이 표에서 금액을 정한다 — 화면이 보낸 금액은 안 믿는다. 옛 `economy.json`의 `goldPacks`(10 · 60 · 120냥)는 걷었다.
 *
 * 상품 종류는 다섯 — `gold`(금화 꾸러미) · `stipend`(녹봉 30일권, 로드맵 결정 13 · 24) · `starter`(스타트업 패키지 셋 — `packs.ts`, 2026-12-27이 명장 초빙을 갈음) · `pass`(시대 시즌 패스) ·
 * `skin`(의상). **지금 파는 것은 `gold` · `stipend` · `starter`(2026-12-20 ④⑤) · `pass`(2026-12-26 ⑥ — 시즌이 열린 동안만)**이고 `skin`은 자리만 있다 — 표에 줄이 없고 `grantProduct()`가 받지 않는다.
 *
 * **기준 통화는 USD 하나**(2026-12-20 결정 21) — 나라 통화로 보여 주는 것은 결제사(Stripe Adaptive Pricing)가 한다.
 *
 * 값은 리터럴로 적는다 — 관리자 화면이 `ProductKind` · `PayProviderId`를 타입으로 읽는다(`AdminPaymentRow`).
 */
import type { MetaResult, PlayerProfile } from './types.ts';
import { canOpenPass, openPass } from './pass.ts';
import { seasonAt } from './season.ts';
import type { OfficerId } from '@samchess/rules';
import { PACK_GOLD, canBuyPack, grantPack, isPackId, packTaken } from './packs.ts';
import { STIPEND_GOLD_NOW, STIPEND_RENEW_DAYS, grantStipend, stipendBuyable, stipendDaysLeft } from './stipend.ts';

/** 상품 종류 — 관리자 「과금」 탭의 「종류」 칸 */
export const PRODUCT_KINDS = ['gold', 'stipend', 'starter', 'pass', 'skin'] as const;
export type ProductKind = typeof PRODUCT_KINDS[number];

/** 지금 파는 종류 — 늘리면 `grantProduct()`에 그 갈래를 함께 적는다(안 적으면 회귀가 떨어진다) */
export const ON_SALE_KINDS: readonly ProductKind[] = ['gold', 'stipend', 'starter', 'pass'];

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
  /** 사는 순간 주는 금화 — 금화 꾸러미 · 녹봉(30) · 스타트업 패키지(50). 주문에 적혀 「몇 냥짜리 주문이었나」가 남는다 */
  gold: number;
  /**
   * 기준 가격 — **USD**(2026-12-20 결정 21 — 그전은 원화, 2026-12-07 기획자 값). 해외 손님에게는 결제사가 그 나라 통화로 바꿔 보여 준다
   * (Stripe Adaptive Pricing — 대시보드에서 켠다). 그때도 주문 · 결제사 응답의 금액은 이 기준 통화로 온다
   */
  price: Price;
}

/**
 * 금화 꾸러미 여섯 — 싼 것부터 (금화 양은 2026-12-07 기획자, 값은 2026-12-20 결정 21의 USD). 녹봉(결정 24) · 스타트업 패키지 셋(2026-12-27).
 * 카드의 「+N%」는 `goldBonusPct()`가 낸다(2026-12-27 기획자 — 설계안 §11-⑥의 「안 넣는다」를 뒤집음). 녹봉 · 패키지의 나머지 내용은 `stipend.ts` · `packs.ts`의 상수다.
 */
export const PRODUCTS = [
  { id: 'gold35', kind: 'gold', gold: 35, price: { currency: 'USD', amount: 199 } },
  { id: 'gold60', kind: 'gold', gold: 60, price: { currency: 'USD', amount: 329 } },
  { id: 'gold130', kind: 'gold', gold: 130, price: { currency: 'USD', amount: 699 } },
  { id: 'gold280', kind: 'gold', gold: 280, price: { currency: 'USD', amount: 1_399 } },
  { id: 'gold450', kind: 'gold', gold: 450, price: { currency: 'USD', amount: 2_099 } },
  { id: 'gold800', kind: 'gold', gold: 800, price: { currency: 'USD', amount: 3_499 } },
  { id: 'stipend30', kind: 'stipend', gold: STIPEND_GOLD_NOW, price: { currency: 'USD', amount: 499 } },
  { id: 'packHahu', kind: 'starter', gold: PACK_GOLD, price: { currency: 'USD', amount: 399 } },
  { id: 'packSama', kind: 'starter', gold: PACK_GOLD, price: { currency: 'USD', amount: 299 } },
  { id: 'packWonso', kind: 'starter', gold: PACK_GOLD, price: { currency: 'USD', amount: 299 } },
  // 출정록 패스(2026-12-26, 결정 17) — 이번 시즌 하나. 금화로는 `PASS_GOLD`(`pass.ts`)
  { id: 'pass', kind: 'pass', gold: 0, price: { currency: 'USD', amount: 699 } },
] as const satisfies readonly Product[];

export type ProductId = typeof PRODUCTS[number]['id'];

const BY_ID: ReadonlyMap<string, Product> = new Map(PRODUCTS.map((p) => [p.id, p]));

/** 상품 — 모르는 id면 `undefined` */
export const productById = (id: string): Product | undefined => BY_ID.get(id);

/**
 * 가장 작은 금화 꾸러미보다 같은 돈에 몇 % 더 주나 — 카드의 「+N%」. 내림이라 부풀리지 않는다. 가장 작은 것 · 금화 꾸러미가 아닌 것은 0
 */
export function goldBonusPct(p: Product): number {
  if (p.kind !== 'gold') return 0;
  const base = PRODUCTS.filter((x) => x.kind === 'gold').reduce((a, b) => (b.gold < a.gold ? b : a));
  return Math.max(0, Math.floor((p.gold * base.price.amount * 100) / (p.price.amount * base.gold) - 100));
}

/** 지금 살 수 있는 상품인가 — 표에 있고 파는 종류 */
export const onSale = (p: Product | undefined): p is Product => p !== undefined && ON_SALE_KINDS.includes(p.kind);

/**
 * **이 계정이 이 상품을 지금 살 수 있나** — 주문을 만들 때 서버가 본다(`POST /pay/order`, 보조 — 30분 안에 연 패키지 주문은 서버가 표에서 본다).
 * 스타트업 패키지는 묶음마다 계정당 한 번 · 새 장수가 들 궁궐 빈자리가 있어야. 결제창이 둘 열려 둘 다 결제되면 두 번째 지급을 `grantProduct()`가 거절한다(주문은 `failed` + `once` — 환불 대상).
 * 녹봉은 **끝나기 3일 전부터** 다시 산다(2026-12-28 기획자, `stipendBuyable`) — 산 30일은 지금 녹봉 뒤에 이어진다. 결제창 둘이 다 결제돼도 돈을 받았으므로 똑같이 이어 붙인다(`grantStipend`).
 * 패스는 시즌마다 한 번 — **결제창이 닫힐 때까지 시즌이 열려 있어야** 받는다(닫힌 뒤에 결제가 끝나면 줄 것이 없어 환불해야 한다).
 */
export function canBuyProduct(profile: PlayerProfile, p: Product, nowMs: number): MetaResult {
  if (p.kind === 'starter') return isPackId(p.id) ? canBuyPack(profile, p.id) : { ok: false, reason: '지금은 팔지 않는 상품입니다', code: 'pay.notOnSale' };
  if (p.kind === 'stipend' && !stipendBuyable(profile, nowMs)) {
    const n = stipendDaysLeft(profile, nowMs);
    return { ok: false, reason: `녹봉이 아직 ${n}일 남아 있습니다`, code: 'pay.stipendActive', params: { n, d: STIPEND_RENEW_DAYS } };
  }
  if (p.kind === 'pass') {
    const can = canOpenPass(profile, nowMs);
    if (!can.ok) return can;
    if (seasonAt(nowMs)?.id !== seasonAt(nowMs + PAY_CHECKOUT_MINUTES * 60_000)?.id) {
      return { ok: false, reason: '시즌이 곧 닫혀 지금은 결제할 수 없습니다', code: 'pay.passClosing' };
    }
  }
  return { ok: true };
}

/** 한 번만 받는 상품(스타트업 패키지 · 패스)의 주문을 연 뒤 이만큼은 같은 계정의 같은 종류 주문을 받지 않는다(결제창 유효 시간과 같다) */
export const STARTER_ORDER_HOLD_MINUTES = 30;

/** 지급의 결과 — 받았거나, 이 계정은 받을 수 없다(`once` — 그 패키지를 이미 샀다 · `passOnce` — 이번 시즌 패스가 이미 있다 · `passClosed` — 주문한 시즌이 닫혔다). 거절이면 계정은 그대로이고 주문은 `failed`.
 * `mailed` — 결제하는 사이 궁궐이 차서 못 든 장수. 서버가 같은 트랜잭션에서 우편으로 보낸다 */
export type GrantResult = { ok: true; profile: PlayerProfile; mailed?: OfficerId[] } | { ok: false; code: 'once' | 'passOnce' | 'passClosed' };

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
 * `orderedAt`은 주문을 만든 시각 — 패스는 **그때의 시즌**에만 준다.
 */
export function grantProduct(
  profile: PlayerProfile, product: Product, nowMs: number, order: { orderedAt: number },
): GrantResult {
  switch (product.kind) {
    case 'gold':
      return { ok: true, profile: { ...profile, gold: profile.gold + product.gold } };
    // 녹봉 · 패키지의 금화는 상품 표(= 주문)의 `gold`가 아니라 규칙의 상수 — 둘은 같은 값이고 회귀가 맞춘다
    case 'stipend':
      return { ok: true, profile: grantStipend(profile, nowMs) };
    case 'starter':
      // 묶음마다 계정당 한 번 — 서버는 이것을 `mutateProfile`의 행 잠금 안에서 부른다(동시에 확정된 두 주문 중 뒤의 것이 여기서 거절된다)
      if (!isPackId(product.id)) throw new Error(`모르는 스타트업 패키지다 — ${product.id}`);
      if (packTaken(profile, product.id)) return { ok: false, code: 'once' };
      return { ok: true, ...grantPack(profile, product.id, nowMs) };
    case 'pass': {
      const season = seasonAt(nowMs);
      if (!season || seasonAt(order.orderedAt)?.id !== season.id) return { ok: false, code: 'passClosed' };
      if (!canOpenPass(profile, nowMs).ok) return { ok: false, code: 'passOnce' };
      return { ok: true, profile: openPass(profile, nowMs).profile };
    }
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
