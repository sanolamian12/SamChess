/**
 * **결제** (2026-12-20, 수익 모델 트랙 ③ · 서버 `server-api/src/pay/`) — 장터의 금화 충전 판이 부른다.
 *
 * 화면이 보내는 것은 「이 상품」과 「내 주문 어떻게 됐나」뿐이다 — 금액 · 성공 여부는 서버가 상품 표 · 결제사에서 정한다.
 * **결제에는 로컬 폴백이 없다** — 서버에 못 닿으면 아무것도 안 바뀐 것이고, 화면은 말하고 멈춘다.
 *
 * 흐름: [금화 카드] → `createOrder()` → 결제사 결제창으로 이동(페이지를 떠난다) → 결제창이 `/?pay=ok&order=…`로 되돌려 보낸다
 * → 앱이 처음부터 다시 뜨고 `takePayReturn()`이 그 인자를 집어 주소에서 지운다 → 장터 금화 판이 `confirmOrder()` → 축하.
 * 돌아오는 화면이 안 열려도(창을 닫았다) 결제사의 웹훅이 서버에서 지급한다.
 */
import { migrateProfile } from '@samchess/meta';
import type { PlayerProfile } from '@samchess/meta';
import { authedFetch } from './storage.ts';
import { send } from './city.ts';
import { currentLang } from '../i18n/index.ts';

export interface PayConfig { enabled: boolean; provider: string | null; test: boolean }

/** 결제를 받는가 — 못 닿으면 「안 받는다」(금화 카드가 꺼질 뿐이다) */
export async function payConfig(): Promise<PayConfig> {
  try {
    const res = await authedFetch('/pay/config');
    if (!res.ok) return { enabled: false, provider: null, test: false };
    const b = (await res.json()) as Partial<PayConfig>;
    return { enabled: b.enabled === true, provider: b.provider ?? null, test: b.test === true };
  } catch {
    return { enabled: false, provider: null, test: false };
  }
}

/** 주문을 만들고 결제창 주소를 받는다 — 서버가 거절하면 던진다(말할 이유가 들어 있다), 못 닿으면 `null` */
export async function createOrder(productId: string): Promise<{ orderId: string; url: string } | null> {
  const raw = (await send('/pay/order', { product: productId, locale: currentLang() })) as { orderId?: unknown; url?: unknown } | null;
  if (!raw || typeof raw.orderId !== 'string' || typeof raw.url !== 'string') return null;
  return { orderId: raw.orderId, url: raw.url };
}

export type ConfirmResult =
  | { status: 'granted'; gold: number; profile: PlayerProfile | null }
  | { status: 'pending' | 'failed' | 'held' };

/** 내 주문이 어떻게 됐나 — 결제됐으면 서버가 그 자리에서 지급하고 새 계정을 준다. 못 닿으면 `null` */
export async function confirmOrder(orderId: string): Promise<ConfirmResult | null> {
  const raw = (await send('/pay/confirm', { order: orderId })) as { status?: unknown; gold?: unknown; profile?: unknown } | null;
  if (!raw) return null;
  if (raw.status === 'granted') {
    return { status: 'granted', gold: typeof raw.gold === 'number' ? raw.gold : 0, profile: raw.profile ? migrateProfile(raw.profile) : null };
  }
  return { status: raw.status === 'failed' ? 'failed' : raw.status === 'held' ? 'held' : 'pending' };
}

/** 결제창에서 돌아온 길 — 앱이 켜질 때 한 번 집는다 */
export interface PayReturn { orderId: string; ok: boolean }

let taken: PayReturn | null | undefined;

/**
 * 주소의 `?pay=ok|cancel&order=…`를 집고 **곧바로 주소에서 지운다**(새로고침해도 다시 확정하지 않게 — 다시 해도 서버가 멱등이지만).
 * 처음 부를 때만 읽고, 그 뒤로는 같은 값을 준다. 장터가 다 쓰면 `clearPayReturn()`.
 */
export function takePayReturn(): PayReturn | null {
  if (taken !== undefined) return taken;
  taken = null;
  if (typeof window === 'undefined') return null;
  const url = new URL(window.location.href);
  const pay = url.searchParams.get('pay');
  const orderId = url.searchParams.get('order');
  if ((pay === 'ok' || pay === 'cancel') && orderId) {
    taken = { orderId, ok: pay === 'ok' };
    url.searchParams.delete('pay');
    url.searchParams.delete('order');
    window.history.replaceState(window.history.state, '', url.pathname + (url.search === '?' ? '' : url.search) + url.hash);
  }
  return taken;
}

export const clearPayReturn = (): void => { taken = null; };

/**
 * 결제창으로 떠나기 전에 「이 주문은 어느 화면의 것인가」를 적는다 — 돌아온 주소에는 주문 번호뿐이라, 출정록에서 산 것이 장터로 돌아가지 않게
 * (2026-12-26). 적은 것이 없으면 장터다. 고쳐도 얻는 것이 없는 값이라 기기에 둔다.
 */
const PAY_FOR_KEY = 'samchess.payFor';
export function rememberPayFor(orderId: string, screen: 'pass'): void {
  try { localStorage.setItem(PAY_FOR_KEY, JSON.stringify({ orderId, screen })); } catch { /* 장터로 돌아갈 뿐이다 */ }
}
export function payReturnScreen(back: PayReturn): 'pass' | 'market' {
  try {
    const v = JSON.parse(localStorage.getItem(PAY_FOR_KEY) ?? 'null') as { orderId?: unknown; screen?: unknown } | null;
    return v?.orderId === back.orderId && v.screen === 'pass' ? 'pass' : 'market';
  } catch { return 'market'; }
}
