/**
 * **결제사 어댑터** (2026-12-20, 수익 모델 트랙 ③) — 결제사가 바뀌어도 주문 → 지급 흐름은 그대로이고, 바뀌는 것은 이 뒤의 어댑터와
 * 화면이 결제창으로 가는 주소뿐이다. 지금은 둘 — 가짜(`fake.ts`, 개발 · 회귀 · 스모크) · Stripe Checkout(`stripe.ts`, 웹).
 *
 * **어댑터는 결제사가 말한 사실만 돌려준다** — 지급할지는 `grant.ts`의 `settleOrder()`가 주문(서버가 표에서 정한 금액)과 맞춰 본 뒤 정한다.
 * 웹훅의 몸통도 믿지 않는다 — 서명을 확인하고 「어느 결제를 다시 물을지」만 꺼낸 뒤 `lookup()`으로 결제사에 직접 묻는다.
 *
 * 이 파일은 DB를 import하지 않는다 — 회귀가 어댑터를 그대로 부른다.
 */
import type { Given, PayOrderStatus, PayProviderId, ProductKind, Taken } from '@samchess/meta';

/** `payment_orders` 한 줄(쓰는 칸만) */
export interface OrderRow {
  order_id: string;
  uid: string;
  product_id: string;
  kind: ProductKind;
  gold: number;
  currency: string;
  amount: number;
  provider: PayProviderId;
  provider_tx_id: string | null;
  status: PayOrderStatus;
  fail_code: string | null;
  test: boolean;
  created_at: Date;
  granted_at: Date | null;
  /** 결제사의 결제 번호(Stripe `pi_…`) — 환불 · 지불 거절이 가리키는 것 */
  payment_id: string | null;
  given: Given | null;
  taken: Taken | null;
  refund_mode: 'unused' | 'exception' | null;
  refund_requested_at: Date | null;
  /** 안 쓴 만큼만 돌려준 몫 — `null`이면 전부 */
  refund_share: number | null;
}

/** 결제사가 말한 되돌림 — 이 결제의 환불 합과 지불 거절 전부 */
export interface Reversal {
  paymentId: string | null;
  /** 낸 돈 · 돌려준 돈(실패 · 취소된 환불은 뺀다) — 같은 통화 */
  charged: number;
  refunded: number;
  disputes: { id: string; status: string; amount: number; currency: string; openedAtMs: number }[];
}

/**
 * 결제사가 말한 결제 — `paid`(돈이 들어왔다) · `pending`(아직 — 창이 열려 있거나 늦게 확정되는 결제 수단) · `failed`(만료 · 실패).
 * `amount`는 **세금 · 할인 전** 상품 값(정수 최소 단위), `currency`는 결제사가 적은 그대로.
 */
export interface ProviderPayment {
  status: 'paid' | 'pending' | 'failed';
  /** 결제사가 기억하는 우리 주문 번호 — 결제를 만들 때 넣은 것 */
  orderId: string | null;
  currency: string;
  amount: number;
  /** `failed`일 때 까닭(`expired` · 결제사 코드) */
  failCode?: string;
  /**
   * **정산 통화로 들어온 금액** (2026-12-20, 수익 모델 결정 22) — 결제사가 이 결제를 우리 계좌 통화(AUD)로 바꾼 금액(정수 최소 단위, 수수료 전 · 결제사가 대신 걷는 세금은 뺀 값).
   * 결제한 순간의 환율로 결제사가 정한 값이라 그대로 적어 고정한다. 결제사가 아직 안 정했으면 없다(관리자 합에서 빠진다)
   */
  settle?: { currency: string; amount: number; rate?: number };
  /** 결제 번호(Stripe `pi_…`) */
  paymentId?: string;
  /** 결제사 응답 원문 — `payment_events`에 남긴다 */
  raw: unknown;
}

/** 웹훅에서 꺼낸 것 — 서명이 맞을 때만. `txId`가 `null`이면 결제와 무관한 사건(받기만 하고 넘긴다) */
export interface WebhookNotice {
  eventId: string | null;
  type: string;
  txId: string | null;
  /** 환불 · 지불 거절 사건이면 그 결제 번호 */
  paymentId?: string;
  body: unknown;
}

/**
 * 화면이 **게임 안에** 띄울 결제창 (2026-12-27 ③-4 — 그전에는 결제사 주소로 떠났다가 돌아왔다).
 * Stripe면 `clientSecret`(Stripe.js가 이것으로 창을 그린다), 가짜면 `frame`(iframe에 띄울 주소)
 */
export type CheckoutWindow = { clientSecret: string } | { frame: string };

export interface PaymentProvider {
  readonly id: PayProviderId;
  /** 시험 결제인가(가짜 · 시험 키) — 주문에 적어 매출 합에서 뺀다 */
  readonly test: boolean;
  /** 화면이 결제창을 그릴 때 쓰는 공개용 키(Stripe `pk_…`) — 비밀이 아니다. 필요 없는 결제사면 `null` */
  readonly publicKey: string | null;
  /** 결제창을 만든다 — 결제사의 증표(`txId`, Stripe면 Checkout 세션 id)와 화면이 띄울 것. `self`는 게임 API 자신의 주소(가짜 결제창이 붙는다) */
  checkout(order: OrderRow, self: string, locale: string | null): Promise<{ txId: string; window: CheckoutWindow }>;
  /** 결제사에 다시 묻는다 — 주문의 증표로 */
  lookup(order: OrderRow): Promise<ProviderPayment>;
  /** 열린 결제창을 닫는다 — 참이면 이 주문은 이제 결제될 수 없다. 거짓이면 이미 결제됐거나 처리 중이다(`lookup()`으로 본다) */
  close(order: OrderRow): Promise<boolean>;
  /** 이 결제의 환불 · 지불 거절을 다시 묻는다 — 결제사가 이 주문을 모르면 `null`(아무것도 안 바꾼다) */
  reversal(order: OrderRow): Promise<Reversal | null>;
  /** 환불한다 — `amount`는 낸 통화의 최소 단위, `null`이면 남은 전부. `key`가 같으면 두 번 불러도 한 번 — 거절이면 `ProviderRefused`, 못 닿으면 `ProviderUnavailable` */
  refund(order: OrderRow, amount: number | null, key: string): Promise<void>;
  /** 이 시각부터 생긴 환불 · 지불 거절의 결제 번호 — 놓친 웹훅 맞추기 */
  recentReversals(sinceMs: number): Promise<string[]>;
  /** 결제 번호 → 우리 증표(`txId`). 우리 결제가 아니면 `null` */
  txOf(paymentId: string): Promise<string | null>;
  /** 웹훅 — 서명이 틀리면 `null` */
  parseWebhook(headers: Record<string, string | string[] | undefined>, rawBody: string, nowMs: number): WebhookNotice | null;
}

/** 결제사가 잠깐 안 받는다 — 주문은 그대로 두고 화면에 「지금 결제할 수 없다」 */
export class ProviderUnavailable extends Error {}
/** 결제사가 또렷이 거절했다(4xx) — 다시 해도 같다 */
export class ProviderRefused extends ProviderUnavailable {}
