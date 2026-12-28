/**
 * **스타트업 패키지 셋** (2026-12-27 기획자, 수익 모델 ③-4) — 장수 둘이 고정된 묶음. 옛 「명장 초빙」(A급 지정권 2, 결정 25)을 갈음한다 —
 * 고르는 길(지정권)은 없앴다.
 *
 * | 묶음 | 장수 | 함께 주는 것 |
 * |---|---|---|
 * | 하후 형제 | 하후돈(S) · 하후연(A) | 금화 50 · 자재 30 |
 * | 사마 형제 | 사마사(A) · 사마소(A) | 같다 |
 * | 원소의 팔 | 안량(A) · 문추(A) | 같다 |
 *
 * **묶음마다 계정당 한 번.** 값은 상품 표(`payment.ts`의 `PRODUCTS`)에 있다. 이미 거느린 장수면 카드 한 장(Lv9면 잉여 카드)이다 — 다른 길과 같다(`gainCard`).
 *
 * **궁궐 빈자리** — 새 장수가 들 자리가 모자라면 결제창을 열기 **전에** 막는다(`canBuyPack`). 결제하는 사이에 자리가 찼으면 돈은 이미 나갔으므로
 * 거절하지 않고, 못 든 장수는 `mailed`로 돌려준다 — 서버가 같은 트랜잭션에서 우편으로 보낸다(`server-api/src/pay/packMail.ts`).
 *
 * 순수 함수다 — 시각은 밖에서 받는다.
 */
import type { OfficerId } from '@samchess/rules';
import { gainCard, poolSeatsFree } from './profile.ts';
import type { MetaResult, PlayerProfile } from './types.ts';

export const PACK_GOLD = 50;
export const PACK_MATERIALS = 30;

/** 묶음 id(= 상품 id) → 고정된 장수 둘. 한 번 판 id는 바꾸지 않는다(계정 · 옛 주문이 가리킨다) */
export const PACK_OFFICERS = {
  packHahu: ['ha-hu-don', 'ha-hu-yeon'],
  packSama: ['sa-ma-sa', 'sa-ma-so'],
  packWonso: ['an-ryang', 'mun-chu'],
} as const satisfies Record<string, readonly [string, string]>;
export type PackId = keyof typeof PACK_OFFICERS;
export const PACK_IDS = Object.keys(PACK_OFFICERS) as PackId[];
export const isPackId = (v: unknown): v is PackId => typeof v === 'string' && Object.hasOwn(PACK_OFFICERS, v);

export const packOfficers = (id: PackId): readonly OfficerId[] => PACK_OFFICERS[id] as readonly string[] as readonly OfficerId[];

/** 이 묶음을 이미 샀나 */
export const packTaken = (profile: PlayerProfile, id: PackId): boolean => typeof profile.packs?.[id] === 'number';

/** 지금 살 수 있나 — 한 번 · 궁궐 빈자리. 화면 · 서버(주문을 만들 때)가 같은 것을 본다 */
export function canBuyPack(profile: PlayerProfile, id: PackId): MetaResult {
  if (packTaken(profile, id)) return { ok: false, reason: '이미 구매한 패키지입니다', code: 'pay.once' };
  const need = packOfficers(id).filter((o) => !profile.roster[o]).length;
  const free = poolSeatsFree(profile);
  if (free < need) return { ok: false, reason: `궁궐에 빈자리가 모자랍니다 — ${free}/${need}석`, code: 'market.recruit.noSeat', params: { free, need } };
  return { ok: true };
}

/** 묶음을 넣는다 — 이미 샀는지는 부르는 쪽(`grantProduct`)이 먼저 본다. `mailed`는 자리가 없어 못 든 장수 */
export function grantPack(profile: PlayerProfile, id: PackId, nowMs: number): { profile: PlayerProfile; mailed: OfficerId[] } {
  if (packTaken(profile, id)) throw new Error(`묶음은 계정당 한 번이다 — ${id}`);
  let next: PlayerProfile = {
    ...profile,
    packs: { ...profile.packs, [id]: Math.floor(nowMs) },
    gold: profile.gold + PACK_GOLD,
    materials: profile.materials + PACK_MATERIALS,
  };
  const mailed: OfficerId[] = [];
  for (const officer of packOfficers(id)) {
    if (next.roster[officer] || poolSeatsFree(next) > 0) next = gainCard(next, officer, 1, nowMs);
    else mailed.push(officer);
  }
  return { profile: next, mailed };
}
