/**
 * **결제** (2026-12-20, 수익 모델 트랙 ③ · 서버 `server-api/src/pay/`) — 장터의 금화 충전 판과 출정록이 `screens/PayWindow.tsx`를 거쳐 부른다.
 *
 * 화면이 보내는 것은 「이 상품」 · 「내 주문 어떻게 됐나」 · 「창을 닫는다」뿐이다 — 금액 · 성공 여부는 서버가 상품 표 · 결제사에서 정한다.
 * **결제에는 로컬 폴백이 없다** — 서버에 못 닿으면 아무것도 안 바뀐 것이고, 화면은 말하고 멈춘다.
 *
 * 흐름(2026-12-27부터 **게임 안에서** — 페이지를 안 떠난다): [상품] → `createOrder()` → 판 위에 결제창 → 끝나면 `confirmOrder()` → 축하.
 * [닫기]는 `closeOrder()` — 결제사에서 창을 닫아 곧바로 다시 살 수 있다. 게임이 꺼져도 결제사의 웹훅이 서버에서 지급한다.
 */
import { LEGAL_VERSIONS, migrateProfile } from '@samchess/meta';
import type { PlayerProfile } from '@samchess/meta';
import { authedFetch } from './storage.ts';
import { send } from './city.ts';
import { currentLang } from '../i18n/index.ts';

export interface PayConfig { enabled: boolean; provider: string | null; test: boolean; publicKey: string | null }
const OFF: PayConfig = { enabled: false, provider: null, test: false, publicKey: null };

/** 결제를 받는가 — 못 닿으면 「안 받는다」(금화 카드가 꺼질 뿐이다) */
export async function payConfig(): Promise<PayConfig> {
  try {
    const res = await authedFetch('/pay/config');
    if (!res.ok) return OFF;
    const b = (await res.json()) as Partial<PayConfig>;
    return { enabled: b.enabled === true, provider: b.provider ?? null, test: b.test === true, publicKey: typeof b.publicKey === 'string' ? b.publicKey : null };
  } catch {
    return OFF;
  }
}

/** 띄울 결제창 — Stripe면 `clientSecret`, 가짜 결제사면 iframe 주소 `frame` */
export type PayOrder = { orderId: string } & ({ clientSecret: string } | { frame: string });

/** 주문을 만든다(동의한 구매 글의 버전과 함께 — 부르기 전에 `PayConsentModal`을 지난다) — 서버가 거절하면 던진다(말할 이유가 들어 있다), 못 닿으면 `null` */
export async function createOrder(productId: string): Promise<PayOrder | null> {
  const raw = (await send('/pay/order', { product: productId, locale: currentLang(), consent: LEGAL_VERSIONS.purchase })) as { orderId?: unknown; clientSecret?: unknown; frame?: unknown } | null;
  if (!raw || typeof raw.orderId !== 'string') return null;
  if (typeof raw.clientSecret === 'string') return { orderId: raw.orderId, clientSecret: raw.clientSecret };
  if (typeof raw.frame === 'string') return { orderId: raw.orderId, frame: raw.frame };
  return null;
}

export type ConfirmResult =
  | { status: 'granted'; gold: number; profile: PlayerProfile | null }
  | { status: 'failed'; code: string }
  | { status: 'pending' | 'held' };

function readResult(raw: unknown): ConfirmResult | null {
  const r = raw as { status?: unknown; gold?: unknown; profile?: unknown; code?: unknown } | null;
  if (!r) return null;
  if (r.status === 'granted') {
    return { status: 'granted', gold: typeof r.gold === 'number' ? r.gold : 0, profile: r.profile ? migrateProfile(r.profile) : null };
  }
  if (r.status === 'failed') return { status: 'failed', code: typeof r.code === 'string' ? r.code : 'failed' };
  return { status: r.status === 'held' ? 'held' : 'pending' };
}

/** 내 주문이 어떻게 됐나 — 결제됐으면 서버가 그 자리에서 지급하고 새 계정을 준다. 못 닿으면 `null` */
export const confirmOrder = async (orderId: string): Promise<ConfirmResult | null> => readResult(await send('/pay/confirm', { order: orderId }));

/** 결제창을 닫는다 — 닫혔으면 `failed closed`, 그 순간 이미 결제됐으면 `granted`. 못 닿으면 `null`(결제사가 30분 뒤 스스로 닫는다) */
export const closeOrder = async (orderId: string): Promise<ConfirmResult | null> => readResult(await send('/pay/close', { order: orderId }));

/** 가짜 결제창(개발)이 끝났을 때 보내는 말 — 서버 `pay/fake.ts`의 `FAKE_PAY_MESSAGE`와 같은 글자 */
export const FAKE_PAY_MESSAGE = 'samchess-fake-pay';
