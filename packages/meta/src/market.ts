/**
 * 장터 아이템 — 진열 · 보유 · 지참 (2026-09-23, GDD §6.5 · 2026-11-28 대장간 연구 개편).
 *
 * ────────────────────────────────────────────────────────────────
 * 진열대는 둘이 모인다 ★
 * ────────────────────────────────────────────────────────────────
 *
 * 장터 자체 아이템(레벨마다 셋, 장터 Lv1부터 — 장터 레벨이 연다)과 **대장간이 연구한 병기**(`forgeShelf`,
 * 장터 레벨과 무관)가 같은 진열대에 오른다(`shelfOf`). 사고 나면 둘은 구별되지 않는다 — 전부 1회용이고
 * 같은 보관함(`marketOwned`, 상한 `marketCapacity`)에 낱개로 들고, 같은 길(`marketCarry`)로 들려 보낸다.
 * 옛 대장간의 자루 · 지급(`forgeOwned`)은 2026-11-28에 없어졌다.
 *
 * **1회용이라 총량에 천장이 없다** — 조이는 것은 **보유 총량**(`marketCapacity`) 하나다.
 * **자루가 아니라 개수다** — 같은 것이 여러 개라 **수량**으로 센다.
 *
 * ────────────────────────────────────────────────────────────────
 * 서버 것과 클라이언트 것이 갈린다
 * ────────────────────────────────────────────────────────────────
 *
 * | 필드 | 임자 | 왜 |
 * |---|---|---|
 * | `marketOwned` (보유 수량) | **서버** | 금화로 산다 |
 * | `marketCarry` (누가 들고 갈지) | **클라이언트** | 총량을 안 바꾼다 — 농지 파수꾼과 같은 결 |
 *
 * 장수 하나는 아이템 하나만 든다 — 가르는 자리는 `heldFor()` 하나이고 `toRosterEntries()`가 그것만 부른다.
 */

import { ALL_ITEMS, itemById, marketItemsForMarket, seasonItemsOf } from '@samchess/data';
import type { ItemData } from '@samchess/data';
import type { InjuryHit, OfficerId } from '@samchess/rules';
import { buildingLevel } from './city.ts';
import { forgeShelf, onForgeShelf, researchedWeapons } from './forge.ts';
import { cityWorks } from './stipend.ts';
import { seasonAt } from './season.ts';
import type { CarriedBattle, InPlayItem, MetaResult, PlayerProfile, ReasonParams } from './types.ts';

/** 아이템을 파는 최소 장터 레벨 — Lv1부터 판다 (2026-11-28 기획자 — 그 전에는 Lv2) */
export const MARKET_ITEM_MIN_LEVEL = 1;
/** 보관함 한 칸 — `장터 Lv × 12` (Lv1 12 · 24 · 36 · 48 · 60, 한 화면 3×4 — 2026-11-28 기획자) */
const CAPACITY_PER_LEVEL = 12;

const fail = (reason: string, code: string, params?: ReasonParams): MetaResult =>
  ({ ok: false, reason, code, ...(params ? { params } : {}) });

// ── 읽기 ───────────────────────────────────────────────────────

/** 이 도시의 시장 레벨 */
export const marketLevel = (profile: PlayerProfile): number => buildingLevel(profile, 'market');

/** 장터 자체 품목 중 지금 파는 것 — **누적이다.** Lv4 장터는 Lv1~3 것도 판다 */
export const marketItemsOf = (profile: PlayerProfile): ItemData[] =>
  marketItemsForMarket(marketLevel(profile));

/**
 * **진열대 전부** — 장터 자체 품목(장터 레벨) + 대장간이 연구하고 축하까지 본 병기(`forgeShelf`).
 * 장터가 없으면 아무것도 안 판다(병기도 장터에서 판다).
 */
export const shelfOf = (profile: PlayerProfile, nowMs: number): ItemData[] =>
  marketLevel(profile) < MARKET_ITEM_MIN_LEVEL ? [] : [...marketItemsOf(profile), ...forgeShelf(profile, nowMs)];

/** 보유 총량 상한 — `장터 Lv × 12`. 장터가 없으면 0이다 */
export const marketCapacity = (profile: PlayerProfile): number =>
  Math.max(0, marketLevel(profile)) * CAPACITY_PER_LEVEL;

/** 지금 가진 아이템 수 (종류가 아니라 **낱개**를 센다) */
export const marketOwnedCount = (profile: PlayerProfile): number =>
  Object.values(profile.marketOwned ?? {}).reduce<number>((n, c) => n + Math.max(0, c ?? 0), 0);

/** 그 품목을 몇 개 가졌나 */
export const marketHeldCount = (profile: PlayerProfile, item: string): number =>
  Math.max(0, profile.marketOwned?.[item] ?? 0);

// ── 사기 ───────────────────────────────────────────────────────

/**
 * 살 수 있나 — **금화 · 보유 총량 둘**을 본다(하루 매물은 2026-11-27에 걷었다).
 *
 * 거부하는 말을 여기서 낸다 — 화면이 이유를 다시 짓지 않는다.
 */
export function canBuyMarketItem(
  profile: PlayerProfile, item: string, nowMs: number,
): MetaResult {
  const def = itemById.get(item);
  if (!def) return fail(`모르는 아이템이다 — ${item}`, 'market.unknownItem');

  const lv = marketLevel(profile);
  if (lv < MARKET_ITEM_MIN_LEVEL) {
    return fail(`시장 Lv${MARKET_ITEM_MIN_LEVEL}부터 아이템을 팝니다 (지금 Lv${lv})`,
      'market.notBuilt', { need: MARKET_ITEM_MIN_LEVEL, have: lv });
  }
  // 병기는 장터 레벨이 아니라 **대장간 연구 + 축하를 본 것**이 연다(2026-11-28 기획자)
  if (def.source === 'forge') {
    if (!cityWorks(profile, nowMs) && researchedWeapons(profile).has(item)) {
      return fail('녹봉이 없어 대장간이 쉬고 있습니다 — 병기를 팔지 않습니다', 'market.asleep');
    }
    if (!onForgeShelf(profile, item, nowMs)) {
      return fail(`대장간에서 연구한 병기만 팝니다 — ${def.name}`, 'market.unresearched', { equipment: item });
    }
  } else if (def.source === 'season') {
    // 시즌 아이템은 장터 레벨이 아니라 **지금 열린 시즌**이 연다 (2026-12-26, `season.ts`)
    const season = seasonAt(nowMs);
    if (!season || !seasonItemsOf(season.edition).some((x) => x.id === item)) {
      return fail(`지금 시즌에 파는 아이템이 아닙니다 — ${def.name}`, 'market.notSeason');
    }
  } else if (def.unlockLevel > lv) {
    return fail(`시장 Lv${def.unlockLevel}이 필요합니다 — 지금 Lv${lv}`,
      'market.locked', { need: def.unlockLevel, have: lv });
  }
  if (marketOwnedCount(profile) >= marketCapacity(profile)) {
    return fail(`더 둘 곳이 없다 (${marketOwnedCount(profile)}/${marketCapacity(profile)})`,
      'market.full', { have: marketOwnedCount(profile), max: marketCapacity(profile) });
  }
  if (profile.gold < def.gold) {
    return fail(`금화가 모자랍니다 (${profile.gold}/${def.gold})`,
      'market.notEnoughGold', { have: profile.gold, need: def.gold });
  }
  return { ok: true };
}

/**
 * 한 개 산다 — 금화를 빼고 보유를 늘리고 구매일을 적는다.
 *
 * 판정은 `canBuyMarketItem()`이 이미 했다고 보고 여기서는 계산만 한다
 * (`applyBuyMaterials()`와 같은 결). 부르는 쪽이 서버라 검사와 적용이 한 요청 안에 있다.
 */
export function applyBuyMarketItem(
  profile: PlayerProfile, item: string, nowMs: number,
): PlayerProfile {
  const def = itemById.get(item);
  if (!def) throw new Error(`모르는 아이템이다: ${item}`);
  return putInStore({ ...profile, gold: profile.gold - def.gold }, item, nowMs);
}

/** 보관함에 낱개 하나를 넣는다 — 자리는 부르는 쪽이 이미 봤다(사기 · 출정록 칸) */
export const putInStore = (profile: PlayerProfile, item: string, nowMs: number): PlayerProfile => ({
  ...profile,
  marketOwned: { ...profile.marketOwned, [item]: marketHeldCount(profile, item) + 1 },
  marketBoughtAt: { ...profile.marketBoughtAt, [item]: [...(profile.marketBoughtAt?.[item] ?? []), nowMs] },
});

/** 지금 장터에서 파는 시즌 아이템 — 단 차례. 쉼이거나 장터가 없으면 비어 있다. 하루 첫 승리 후보(`shelfOf`)에는 안 든다 */
export function seasonShelf(profile: PlayerProfile, nowMs: number): ItemData[] {
  const season = seasonAt(nowMs);
  if (!season || marketLevel(profile) < MARKET_ITEM_MIN_LEVEL) return [];
  return [...seasonItemsOf(season.edition)];
}

// ── 한 번에 여럿 사기 — 장바구니 (2026-09-24, pptx 82·83쪽) ──────────────

/** 품목 → 개수. 0이나 빈 칸은 「안 산다」 */
export type MarketBasket = Partial<Record<string, number>>;

/** 장바구니의 금화 합 — 주문 확인 창이 이 값을 띄운다(화면이 다시 더하지 않는다) */
export function marketBasketGold(basket: MarketBasket): number {
  let gold = 0;
  for (const [item, n] of Object.entries(basket)) {
    if (n) gold += (itemById.get(item)?.gold ?? 0) * n;
  }
  return gold;
}

/**
 * 장바구니를 **통째로** 살 수 있나 — 한 개씩 `canBuyMarketItem()`을 지나며 앞의 것을
 * 적용한 상태에서 다음을 본다. 그래서 「하나하나는 되는데 합치면 금화·자리가 모자란다」도
 * 잡는다. **하나라도 안 되면 아무것도 안 산다** — 반만 사면 화면이 보여 준 주문서와
 * 실제 결과가 달라진다.
 */
export function canBuyMarketBasket(
  profile: PlayerProfile, basket: MarketBasket, nowMs: number,
): MetaResult {
  let p = profile;
  let any = false;
  for (const [item, n] of Object.entries(basket)) {
    if (n === undefined || n === 0) continue;
    if (!Number.isInteger(n) || n < 0) return fail(`개수가 이상하다 — ${n}`, 'market.badCount');
    for (let i = 0; i < n; i++) {
      const can = canBuyMarketItem(p, item, nowMs);
      if (!can.ok) return can;
      p = applyBuyMarketItem(p, item, nowMs);
    }
    any = true;
  }
  if (!any) return fail('고르신 아이템이 없습니다', 'market.emptyBasket');
  return { ok: true };
}

/** 장바구니를 산다 — 판정은 `canBuyMarketBasket()`이 이미 했다고 본다(서버가 한 요청 안에서 부른다) */
export function applyBuyMarketBasket(
  profile: PlayerProfile, basket: MarketBasket, nowMs: number,
): PlayerProfile {
  let p = profile;
  for (const [item, n] of Object.entries(basket)) {
    for (let i = 0; i < (n ?? 0); i++) p = applyBuyMarketItem(p, item, nowMs);
  }
  return p;
}

// ── 들려 보내기 ────────────────────────────────────────────────

/**
 * **이 장수가 이번 판에 들고 갈 것** — 들려 보낸 아이템(병기 포함). 없으면 `undefined`.
 *
 * 가르는 자리는 여기 하나다. `toRosterEntries()`가 이것만 부르고, 엔진 쪽에서 효과를 읽는 것은
 * `rules`의 `heldEffectOf()` · `usableItemOf()`다.
 */
export function heldFor(profile: PlayerProfile, officer: OfficerId): string | undefined {
  const carried = profile.marketCarry?.[officer];
  return carried && itemById.has(carried) ? carried : undefined;
}

/** `heldFor()`의 데이터 — 장수 일람 · 부대 · 농지의 「아이템」 칸이 그린다 */
export function heldItemOf(profile: PlayerProfile, officer: OfficerId): ItemData | undefined {
  const id = heldFor(profile, officer);
  return id ? itemById.get(id) : undefined;
}

/** 지금 아이템을 들려 보낸 장수 수 — 보유보다 많이 들려 보낼 수 없다 */
export const carriedCount = (profile: PlayerProfile, item: string): number =>
  Object.values(profile.marketCarry ?? {}).filter((id) => id === item).length;

/**
 * 들려 보낼 수 있나 — **보유한 만큼만.** 한 장수는 하나다(덮어쓴다).
 *
 * 「한 판에 1인 1개」가 여기서 구조로 선다 — `marketCarry`가 장수 하나에 값
 * 하나인 표라 두 개를 들 자리가 없다.
 */
export function canCarryItem(
  profile: PlayerProfile, officer: OfficerId, item: string,
): MetaResult {
  if (!itemById.has(item)) return fail(`모르는 아이템이다 — ${item}`, 'market.unknownItem');
  if (!profile.roster[officer]) return fail('거느리지 않으신 장수입니다', 'market.noOfficer');
  const already = profile.marketCarry?.[officer] === item ? 1 : 0;
  if (carriedCount(profile, item) - already >= marketHeldCount(profile, item)) {
    return fail(`가진 만큼만 들려 보낼 수 있다 (${marketHeldCount(profile, item)}개)`,
      'market.noneLeft', { have: marketHeldCount(profile, item) });
  }
  return { ok: true };
}

/** 들려 보낸다 — 한 장수에 하나라 이전 것은 자동으로 내려놓는다 */
export function carryItem(
  profile: PlayerProfile, officer: OfficerId, item: string,
  /** 보관함에서 누른 낱개의 구매 시각 — 그 카드에 배지가 붙는다(`marketCarryAt`). 없으면 꼬리표를 뗀다 */
  boughtAt?: number,
): PlayerProfile {
  const { [officer]: _old, ...hints } = profile.marketCarryAt ?? {};
  const carryAt = boughtAt === undefined ? hints : { ...hints, [officer]: boughtAt };
  const { marketCarryAt: _drop, ...rest } = profile;
  return {
    ...rest,
    marketCarry: { ...profile.marketCarry, [officer]: item },
    ...(Object.keys(carryAt).length > 0 ? { marketCarryAt: carryAt } : {}),
  };
}

/**
 * **보유보다 많이 들려 보낸 것을 걷어 낸다** (2026-11-12, 구멍 막기). `marketCarry`는 클라이언트 것이라 `PUT /profile`로
 * 「산 적 없는 탕약을 관우가 든다」를 올릴 수 있었다 — 그러면 판에 그 아이템이 실리고(`heldFor`), 판이 성립하지 않으면
 * 환불(`settleCarried`)이 **없던 것을 보유로** 돌려줬다. 화면(`canCarryItem`)은 가진 만큼만 들려 보내지만 서버는 안 셌다.
 *
 * 품목마다 가진 수만큼만 남기고, 남길 장수는 **장수 id 순**으로 고른다(같은 입력이면 같은 결과). 걷을 것이 없으면
 * **같은 객체**를 돌려준다 — 부르는 쪽이 `!==`로 「걷어 냈나」를 안다.
 */
export function fitCarry(profile: PlayerProfile): PlayerProfile {
  const carry = profile.marketCarry;
  if (!carry) return profile;
  const kept: Partial<Record<OfficerId, string>> = {};
  const used: Record<string, number> = {};
  let dropped = false;
  for (const officer of (Object.keys(carry) as OfficerId[]).sort()) {
    const item = carry[officer];
    if (!item) continue;
    if ((used[item] ?? 0) >= marketHeldCount(profile, item)) { dropped = true; continue; }
    used[item] = (used[item] ?? 0) + 1;
    kept[officer] = item;
  }
  if (!dropped) return profile;
  if (Object.keys(kept).length > 0) return { ...profile, marketCarry: kept };
  const { marketCarry: _drop, ...rest } = profile;
  return rest;
}

/** 내려놓는다. 안 들고 있었으면 그대로 돌려준다 */
export function uncarryItem(profile: PlayerProfile, officer: OfficerId): PlayerProfile {
  if (!profile.marketCarry?.[officer]) return profile;
  const carry = { ...profile.marketCarry };
  delete carry[officer];
  const { [officer]: _old, ...hints } = profile.marketCarryAt ?? {};
  const { marketCarryAt: _drop, ...rest } = profile;
  return { ...rest, marketCarry: carry, ...(Object.keys(hints).length > 0 ? { marketCarryAt: hints } : {}) };
}

// ── 보관함 — 한 개에 한 줄 (2026-09-24) ─────────────────────────

/** 보관함의 한 줄 — 낱개 하나. `holder`가 있으면 그 장수에게 들려 보낸 것이다 */
export interface MarketUnit {
  item: string;
  /** 구매 시각 — 없으면 모른다(옛 계정 · 날짜 없이 들어온 것) */
  boughtAt?: number;
  holder: OfficerId | null;
}

/**
 * 보관함을 **낱개로** 편다 — 대장간 지급 관리처럼 한 개에 한 줄 (2026-09-24 기획자 지정).
 *
 * 같은 품목의 낱개는 서로 구별되지 않는다(`marketOwned`는 수량이다). 보관함에서 고른 낱개(`marketCarryAt`, 2026-11-28)가 있으면 그 장수는 그 낱개에, 그 밖의 들려 보낸
 * 장수를 **가장 오래된 것부터** 짝지어 준다 — 소모할 때 빠지는 것도 가장 오래된 것이라
 * (`consumeCarried`) 화면의 「이 줄이 나갔다」와 실제로 빠지는 구매일이 같아진다.
 * 품목은 데이터의 번호 순, 한 품목 안에서는 오래된 것부터다.
 *
 * 들려 보낸 장수가 보유보다 많으면(있을 수 없지만) 남는 장수는 줄을 못 받는다 —
 * 보유가 정본이다.
 */
export function marketUnits(profile: PlayerProfile): MarketUnit[] {
  const out: MarketUnit[] = [];
  for (const def of ALL_ITEMS) {
    const n = marketHeldCount(profile, def.id);
    if (n === 0) continue;
    const dates = [...(profile.marketBoughtAt?.[def.id] ?? [])].sort((a, b) => a - b);
    const holders = (Object.entries(profile.marketCarry ?? {}) as [OfficerId, string][])
      .filter(([, item]) => item === def.id)
      .map(([officer]) => officer)
      .sort();
    // 날짜가 모자라면 **앞(오래된 쪽)**이 빈다 — 모르는 것은 산 시각이 더 이르다.
    // 남으면 **최근 것**만 쓴다 — 빠져나간 것은 오래된 쪽부터다
    const missing = Math.max(0, n - dates.length);
    const skip = Math.max(0, dates.length - n);
    const units: MarketUnit[] = [];
    for (let i = 0; i < n; i++) {
      const at = i < missing ? undefined : dates[skip + i - missing];
      units.push({ item: def.id, ...(at === undefined ? {} : { boughtAt: at }), holder: null });
    }
    // 보관함에서 고른 낱개(`marketCarryAt`)가 있는 장수부터 그 낱개에 — 누른 카드에 배지가 붙는다(2026-11-28).
    // 나머지 장수는 남은 낱개의 오래된 것부터(예전 규칙)
    const rest: OfficerId[] = [];
    for (const officer of holders) {
      const hint = profile.marketCarryAt?.[officer];
      const unit = hint === undefined ? undefined : units.find((u) => u.holder === null && u.boughtAt === hint);
      if (unit) unit.holder = officer; else rest.push(officer);
    }
    for (const officer of rest) {
      const unit = units.find((u) => u.holder === null);
      if (unit) unit.holder = officer;
    }
    out.push(...units);
  }
  return out;
}

// ── 소모와 환불 ────────────────────────────────────────────────

/** 판에 실제로 실린 아이템 — `{장수: 아이템}`. 안 든 장수는 안 들어온다 */
export function carriedFor(
  profile: PlayerProfile, officers: readonly OfficerId[],
): Partial<Record<OfficerId, string>> {
  const out: Partial<Record<OfficerId, string>> = {};
  for (const officer of officers) {
    const item = profile.marketCarry?.[officer];
    if (item && itemById.has(item)) out[officer] = item;
  }
  return out;
}

/**
 * **판이 열리는 순간 차감한다** — 참가비(군량)와 같은 자리다 (GDD §6.5).
 *
 * ★ **판이 끝난 뒤에 차감하면 같은 아이템을 여러 판에 쓸 수 있다** — 온라인 한
 * 판을 열어 둔 채 다른 탭에서 도적떼 방어전에 같은 탕약을 다시 들려 보낸다.
 *
 * 들려 보낸 것은 **함께 내려놓고**(`marketCarry`) 판이 도는 동안 **`marketInPlay`에
 * 옮겨 둔다.**
 *
 * ★ **옮겨 두지 않으면 환불을 할 수 없다.** 판이 끝났을 때 `marketCarry`는 이미
 * 비어 있고, 「내가 무엇을 들었다」를 클라이언트에게 물으면 **아이템을 찍어 낼 수
 * 있다**(환불은 보유를 늘린다). 그래서 서버가 기억한다 — `hospitalBusy`와 같은 자리의 서버 소유 필드다.
 *
 * **이미 도는 판이 있으면 덮어쓰지 않는다** — 두 판이 겹치면 앞 판의 환불이
 * 사라진다. 그래서 줄마다 **어느 판의 것인지**(`battle`) 적고 다른 판의 줄은 건드리지
 * 않는다(2026-10-21). 부르는 쪽이 판 하나에 한 번만 부른다.
 */
export function consumeCarried(
  profile: PlayerProfile, officers: readonly OfficerId[], battle: CarriedBattle,
): PlayerProfile {
  const carried = carriedFor(profile, officers);
  const entries = Object.entries(carried) as [OfficerId, string][];
  if (entries.length === 0) return profile;

  const owned = { ...profile.marketOwned };
  const carry = { ...profile.marketCarry };
  const carryAt = { ...profile.marketCarryAt };
  const bought = { ...profile.marketBoughtAt };
  const inPlay = [...(profile.marketInPlay ?? [])];
  for (const [officer, item] of entries) {
    // **가진 것만 나간다** — 없는 것을 판에 실으면 환불이 그것을 찍어 낸다(`fitCarry`). 걷어 낸 뒤라 정상이면 안 걸린다
    if ((owned[item] ?? 0) <= 0) { delete carry[officer]; delete carryAt[officer]; continue; }
    const left = (owned[item] ?? 0) - 1;
    if (left > 0) owned[item] = left; else delete owned[item];
    delete carry[officer];
    delete carryAt[officer];
    // 구매 시각도 함께 나간다 — 보관함에서 고른 낱개(`marketCarryAt`)가 있으면 그것, 없으면 **가장 오래된 것**. 돌아오면 그 시각으로 되돌린다
    const dates = bought[item] ?? [];
    const hint = profile.marketCarryAt?.[officer];
    const at = hint !== undefined && dates.includes(hint) ? dates.indexOf(hint) : 0;
    const taken = dates[at];
    const rest = dates.filter((_, i) => i !== at);
    if (rest.length > 0) bought[item] = rest; else delete bought[item];
    inPlay.push(taken === undefined ? { officer, item, battle } : { officer, item, boughtAt: taken, battle });
  }
  // 빈 표는 키째로 뺀다 — 가진 것이 없어 아무것도 안 나간 판에 `[]` · `{}`를 지어내지 않는다
  const { marketOwned: _o, marketCarry: _c, marketCarryAt: _ca, marketInPlay: _p, ...rest } = profile;
  return withBoughtAt({
    ...rest,
    ...(Object.keys(owned).length > 0 || profile.marketOwned ? { marketOwned: owned } : {}),
    ...(Object.keys(carry).length > 0 ? { marketCarry: carry } : {}),
    ...(Object.keys(carryAt).length > 0 ? { marketCarryAt: carryAt } : {}),
    ...(inPlay.length > 0 ? { marketInPlay: inPlay } : {}),
  }, bought);
}

/** 구매 시각 표를 싣는다 — 비었으면 **키째로 뺀다**(빈 표를 지어내지 않는다, `migrateProfile`과 같은 결) */
function withBoughtAt(
  profile: PlayerProfile, bought: Partial<Record<string, number[]>>,
): PlayerProfile {
  const { marketBoughtAt: _drop, ...rest } = profile;
  return Object.keys(bought).length > 0 ? { ...rest, marketBoughtAt: bought } : rest;
}

/**
 * 판이 끝났다 — **돌려줄 것만 돌려주고 기억을 비운다.**
 *
 * - `settled === false`(성립하지 않은 판) → 실린 것 **전부**
 * - `settled === true` → **하나도 안 돌려준다**
 *
 * ★ **참전하면 소모된다 — 액티브도 마찬가지다** (2026-09-23 기획자 확정,
 * 「안 쓴 액티브는 돌려준다」를 뒤집음). 안 쓴 것을 돌려주려면 **「누가 썼나」를
 * 정산에 날라야 하는데**, 무승부 택1은 판정 주체가 이미 사라진 뒤에 오는 경로라
 * (`/battle/draw-result`) 서버가 그 값을 검증할 길이 없다 — 「안 썼다」고 대면
 * 쓴 것을 돌려받는다. 돌려주지 않으면 그 자리가 통째로 없어지고, 규칙도
 * 「들고 나가면 없어진다」 한 줄로 줄어든다.
 *
 * **성립하지 않은 판은 그대로 전부 돌려준다** — 거기는 **참전한 적이 없다**
 * (양쪽 이탈 · 양쪽 유휴). 참가비 환불과 같은 자리다.
 *
 * **실린 것이 없어도 기억은 비운다** — 안 비우면 다음 판에 앞 판의 것이 섞인다.
 *
 * ★ **`battle` 판의 줄만 본다** (2026-10-21) — 다른 판은 아직 돌고 있을 수 있다. 모두 비우면
 * 그 판의 청낭서 보호가 사라지고, 성립하지 않은 온라인 판이 도적떼에 든 것까지 돌려준다(복제).
 */
export function settleCarried(profile: PlayerProfile, settled: boolean, battle: CarriedBattle): PlayerProfile {
  const inPlay = profile.marketInPlay ?? [];
  const mine = inPlay.filter((x) => x.battle === battle);
  if (mine.length === 0) return profile;
  const others = inPlay.filter((x) => x.battle !== battle);
  const next = settled ? profile : restoreBoughtAt(refundItems(profile, mine.map((x) => x.item)), mine);
  const { marketInPlay: _drop, ...rest } = next;
  return others.length > 0 ? { ...rest, marketInPlay: others } : rest;
}

/** 이 판에 들고 나가 아직 정산되지 않은 것 — 관리자 정리 · 화면이 판별로 묶어 볼 때 */
export const inPlayOf = (profile: PlayerProfile, battle: CarriedBattle): InPlayItem[] =>
  (profile.marketInPlay ?? []).filter((x) => x.battle === battle);

/** 판 종류 셋 — 되접기 · 관리자 요청이 모르는 값을 거를 때 쓴다 */
export const CARRIED_BATTLES: readonly CarriedBattle[] = ['ai', 'raid', 'online'];
export const isCarriedBattle = (v: unknown): v is CarriedBattle =>
  typeof v === 'string' && (CARRIED_BATTLES as readonly string[]).includes(v);

/** 돌아온 것의 구매 시각을 되돌린다 — 소모할 때 떼어 둔 값(`marketInPlay[].boughtAt`)이다 */
function restoreBoughtAt(
  profile: PlayerProfile, back: readonly { item: string; boughtAt?: number }[],
): PlayerProfile {
  const bought = { ...profile.marketBoughtAt };
  for (const { item, boughtAt } of back) {
    if (boughtAt === undefined || !itemById.has(item)) continue;
    bought[item] = [...(bought[item] ?? []), boughtAt].sort((a, b) => a - b);
  }
  return withBoughtAt(profile, bought);
}

/**
 * 돌려준다 — **성립하지 않은 판**(양쪽 이탈 · 양쪽 유휴)뿐이다.
 *
 * ★ **성립한 판에서는 아무것도 안 돌아온다** — 쓰든 안 쓰든, 항복이든 패배든
 * 참전 자체가 소모다(2026-09-23 확정).
 */
export function refundItems(
  profile: PlayerProfile, items: readonly string[],
): PlayerProfile {
  if (items.length === 0) return profile;
  const owned = { ...profile.marketOwned };
  for (const item of items) {
    if (!itemById.has(item)) continue;
    owned[item] = (owned[item] ?? 0) + 1;
  }
  return { ...profile, marketOwned: owned };
}

/**
 * **이 판에서 부상을 면제받는가** — 청낭서를 **이 판(`battle`)에** 누군가 들고 나갔으면 **아군 전원**이 면제된다
 * (2026-11-28 기획자 — 그 전에는 든 장수 한 명만). 다른 판에 든 청낭서는 이 판을 지키지 않는다 — 같은 장수가
 * 도적떼와 온라인에 함께 설 수 있다.
 *
 * 출처는 `marketInPlay`다 — **판이 열릴 때 무엇이 나갔는지**를 서버가 적어 둔
 * 그 값이고, 정산 순간까지 살아 있다(`settleCarried()`가 그 뒤에 비운다).
 * `marketCarry`를 보면 안 된다: 소모할 때 이미 비워졌고, 판이 도는 동안 사람이
 * 다음 판의 지참을 고쳤을 수도 있다.
 *
 * **거르는 자리는 `applyInjuries()`를 부르는 쪽**이다 — 그 함수 안에서 거르면
 * 병원 시험용 강제 부상(`/dev/grant`)까지 면제된다.
 */
export function injuryShielded(profile: PlayerProfile, battle: CarriedBattle): boolean {
  return inPlayOf(profile, battle).some(({ item }) => itemById.get(item)?.passive?.noInjury);
}

/** 부상을 입을 장수만 남긴다 — 이 판에 청낭서가 나갔으면 아무도 안 다친다 */
export const injuriesAfterShield = (
  profile: PlayerProfile, battle: CarriedBattle, hits: readonly InjuryHit[],
): InjuryHit[] => (injuryShielded(profile, battle) ? [] : [...hits]);

/** 데이터에 있는 모든 아이템 id(장터 품목 + 병기 + 시즌 아이템) — 되접기가 모르는 키를 거를 때 쓴다 */
export const MARKET_ITEM_IDS: ReadonlySet<string> = new Set(ALL_ITEMS.map((m) => m.id));
