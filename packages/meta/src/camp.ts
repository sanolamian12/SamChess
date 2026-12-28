/**
 * 군막 — 중원의 화폐(전공) · 상점 · 보관함 · 부대 (2026-12-27 기획자, `Design/중원_기획.md` §4-5 · §5).
 *
 * **궁성의 장터와 완전히 끊는다.** 같은 아이템 데이터를 쓰지만 보관함도 화폐도 따로라 어느 쪽으로도 오가지 않는다 —
 * `marketOwned`(장터) ↔ `jungwon.items`(중원)를 옮기는 함수를 만들지 않는다. 장터 레벨 · 대장간 연구도 안 본다.
 *
 * | 필드 | 임자 | 왜 |
 * |---|---|---|
 * | `jungwon` — 전공 · 하루에 얻은 양 · 아이템 | **서버** | 전공은 싸워서만 는다. 클라이언트가 적으면 찍어 낸다 |
 * | `jungwonParty` — 1인 출전 · 단체 출전 · 누가 무엇을 드는가 | **클라이언트** | 총량을 안 바꾼다(`farmGuards` · `marketCarry`와 같은 결) |
 *
 * 중원 부대는 병영의 공격대 · 수비대와 따로다 — 같은 장수가 양쪽에 있어도 된다. 그래서 `releaseOfficers`를 안 지난다.
 */
import { MARKET_ITEMS, itemById, marketItemById } from '@samchess/data';
import type { ItemData } from '@samchess/data';
import type { OfficerId, RosterEntry } from '@samchess/rules';
import { readArenaOpen } from './arena.ts';
import { gameDay } from './day.ts';
import { jungwonOpen } from './jungwon.ts';
import { toRosterEntries } from './roster.ts';
import { readRuins } from './ruinsRun.ts';
import { validateSquad, validateSquadShape } from './squads.ts';
import type { MetaResult, PlayerProfile, ReasonParams, RosterPick } from './types.ts';
import { readWaves } from './wavesRun.ts';

/** 전공 값 = 장터 금화 값 × 10 — 탕약 10 · 손자병법서 100 (제안, 기획자 확인 전) */
export const CAMP_PRICE_PER_GOLD = 10;
/** 한 판 이기면 받는 전공 (제안) */
export const MERIT_PER_WIN = 10;
/** 배수진 — 넘긴 Wave마다 받는 전공. 한 판이 길어 1에서 올렸다 (12-28 기획자) */
export const MERIT_PER_WAVE = 5;
/** 하루에 얻는 전공의 상한 — 날은 `gameDay`(UTC). 스무 판 (12-27 기획자) */
export const MERIT_DAILY_CAP = 200;
/** 보관함 칸 — 건물 레벨이 없으니 하나로 못박는다. 쌓아 두지 말고 빨리 쓰게 (12-27 기획자) */
export const CAMP_CAPACITY = 30;

const fail = (reason: string, code: string, params?: ReasonParams): MetaResult =>
  ({ ok: false, reason, code, ...(params ? { params } : {}) });

// ── 전공 ───────────────────────────────────────────────────────

export const meritOf = (profile: PlayerProfile): number => profile.jungwon?.merit ?? 0;

/** 오늘 이미 얻은 전공 — 날이 바뀌었으면 0 */
export const meritEarnedToday = (profile: PlayerProfile, nowMs: number): number =>
  (profile.jungwon?.day === gameDay(nowMs) ? profile.jungwon.earned ?? 0 : 0);

/**
 * 전공을 준다 — **하루 상한에서 자르고** 실제로 준 양을 함께 돌려준다(화면이 「오늘은 여기까지」를 말한다).
 * 시계가 뒤로 가 날이 앞당겨져도 상한이 다시 열리지 않게, 적힌 날보다 이르면 그 날의 것으로 센다.
 */
export function gainMerit(profile: PlayerProfile, amount: number, nowMs: number): { profile: PlayerProfile; got: number } {
  const today = gameDay(nowMs);
  const last = profile.jungwon?.day;
  const day = last !== undefined && last > today ? last : today;
  const earned = last === day ? profile.jungwon?.earned ?? 0 : 0;
  const got = Math.min(Math.max(0, Math.floor(amount)), Math.max(0, MERIT_DAILY_CAP - earned));
  if (got === 0) return { profile, got: 0 };
  return { profile: { ...profile, jungwon: { ...profile.jungwon, merit: meritOf(profile) + got, day, earned: earned + got } }, got };
}

// ── 상점 ───────────────────────────────────────────────────────

/** 군막이 파는 것 — 장터 자체 품목 전부. 대장간 병기 · 시즌 아이템은 안 판다(궁성의 연구 · 시즌이 여는 것이라 끊는다) */
export const CAMP_SHELF: readonly ItemData[] =
  MARKET_ITEMS.map((m) => itemById.get(m.id)!).sort((a, b) => a.gold - b.gold);

export const campPrice = (item: Pick<ItemData, 'gold'>): number => item.gold * CAMP_PRICE_PER_GOLD;

export const campHeldCount = (profile: PlayerProfile, item: string): number => profile.jungwon?.items?.[item]?.length ?? 0;

export const campOwnedCount = (profile: PlayerProfile): number =>
  Object.values(profile.jungwon?.items ?? {}).reduce<number>((n, at) => n + (at?.length ?? 0), 0);

export function canBuyCampItem(profile: PlayerProfile, item: string): MetaResult {
  const def = marketItemById.has(item) ? itemById.get(item) : undefined;
  if (!def) return fail(`군막에서 팔지 않는 아이템이다 — ${item}`, 'camp.notSold');
  if (!jungwonOpen(profile)) return fail('아직 중원으로 나가실 수 없습니다', 'camp.closed');
  const have = campOwnedCount(profile);
  if (have >= CAMP_CAPACITY) return fail(`더 둘 곳이 없습니다 (${have}/${CAMP_CAPACITY})`, 'camp.full', { have, max: CAMP_CAPACITY });
  const need = campPrice(def);
  if (meritOf(profile) < need) return fail(`전공이 모자랍니다 (${meritOf(profile)}/${need})`, 'camp.notEnough', { have: meritOf(profile), need });
  return { ok: true };
}

/** 한 개 산다 — 판정은 `canBuyCampItem()`이 이미 했다고 본다(서버가 한 요청 안에서 부른다) */
export function applyBuyCampItem(profile: PlayerProfile, item: string, nowMs: number): PlayerProfile {
  const def = itemById.get(item);
  if (!def) throw new Error(`모르는 아이템이다: ${item}`);
  return {
    ...profile,
    jungwon: {
      ...profile.jungwon,
      merit: meritOf(profile) - campPrice(def),
      items: { ...profile.jungwon?.items, [item]: [...(profile.jungwon?.items?.[item] ?? []), nowMs] },
    },
  };
}

// ── 들려 보내기 ────────────────────────────────────────────────

/**
 * 누가 무엇을 드는가 — **가진 수만큼만.** 클라이언트가 올린 표라 읽는 자리에서 늘 다시 센다(장터의 `fitCarry`와 같은 결).
 * 넘친 것은 장수 id 순으로 앞의 사람이 갖는다.
 */
export function campCarry(profile: PlayerProfile): Partial<Record<OfficerId, string>> {
  const used: Record<string, number> = {};
  const out: Partial<Record<OfficerId, string>> = {};
  for (const officer of (Object.keys(profile.jungwonParty?.carry ?? {}) as OfficerId[]).sort()) {
    const item = profile.jungwonParty!.carry![officer];
    if (!item || !profile.roster[officer] || (used[item] ?? 0) >= campHeldCount(profile, item)) continue;
    used[item] = (used[item] ?? 0) + 1;
    out[officer] = item;
  }
  return out;
}

export function canCarryCampItem(profile: PlayerProfile, officer: OfficerId, item: string): MetaResult {
  if (!profile.roster[officer]) return fail('거느리지 않으신 장수입니다', 'market.noOfficer');
  const others = Object.entries(campCarry(profile)).filter(([o, i]) => i === item && o !== officer).length;
  const have = campHeldCount(profile, item);
  return others < have ? { ok: true } : fail(`가진 만큼만 들려 보낼 수 있다 (${have}개)`, 'market.noneLeft', { have });
}

/** 들려 보낸다 — 한 장수에 하나라 든 것은 보관함으로 돌아간다. `null`이면 거둔다 */
export function carryCampItem(profile: PlayerProfile, officer: OfficerId, item: string | null): PlayerProfile {
  const { [officer]: _old, ...carry } = campCarry(profile);
  return { ...profile, jungwonParty: { ...profile.jungwonParty, carry: item ? { ...carry, [officer]: item } : carry } };
}

/** 보관함의 낱개 하나 — `holder`가 있으면 그 장수가 들고 간다 */
export interface CampUnit { item: string; boughtAt: number; holder: OfficerId | null }

/** 보관함을 낱개로 편다 — 한 품목 안에서는 오래된 것부터, 든 장수도 오래된 것부터 붙인다 */
export function campUnits(profile: PlayerProfile): CampUnit[] {
  const carry = Object.entries(campCarry(profile)) as [OfficerId, string][];
  return CAMP_SHELF.flatMap((def) => {
    const holders = carry.filter(([, item]) => item === def.id).map(([o]) => o);
    return [...(profile.jungwon?.items?.[def.id] ?? [])].sort((a, b) => a - b)
      .map((boughtAt, i) => ({ item: def.id, boughtAt, holder: holders[i] ?? null }));
  });
}

/**
 * 중원의 판에 설 장수들 — 성장 · 태학 개량 · 컬렉션은 그대로, **궁성의 부상 · 장터 아이템 · 대장간 병기는 빼고** 군막에서 들려 보낸 것만.
 * 옛 전장 · 배수진이 함께 쓴다
 */
export function campEntries(profile: PlayerProfile, picks: readonly RosterPick[], nowMs: number): RosterEntry[] {
  const carry = campCarry(profile);
  return toRosterEntries(profile, picks, nowMs).map(({ injured: _hurt, held: _palace, ...entry }) => {
    const held = carry[entry.officer];
    return held ? { ...entry, held } : entry;
  });
}

/** 판에 들고 나가는 것을 보관함에서 꺼낸다 — 오래된 것부터. 꺼낸 것은 산 시각까지 돌려준다(무효가 되면 그대로 되돌리려고) */
export function takeCampItems(profile: PlayerProfile, entries: readonly RosterEntry[]): { profile: PlayerProfile; items: { id: string; at: number }[] } {
  const taken: { id: string; at: number }[] = [];
  let next = profile;
  for (const { officer, held } of entries) {
    if (!held) continue;
    const [at, ...left] = [...(next.jungwon?.items?.[held] ?? [])].sort((a, b) => a - b);
    taken.push({ id: held, at: at! });
    next = carryCampItem(next, officer, null);
    const { [held]: _all, ...others } = next.jungwon!.items!;
    next = { ...next, jungwon: { ...next.jungwon!, items: left.length > 0 ? { ...others, [held]: left } : others } };
  }
  return { profile: next, items: taken };
}

/** 꺼냈던 것을 보관함에 도로 넣는다 */
export const giveCampItems = (profile: PlayerProfile, items: readonly { id: string; at: number }[]): PlayerProfile =>
  items.filter((x) => itemById.has(x.id)).reduce<PlayerProfile>((p, { id, at }) => ({
    ...p,
    jungwon: { ...p.jungwon, merit: meritOf(p), items: { ...p.jungwon?.items, [id]: [...(p.jungwon?.items?.[id] ?? []), at] } },
  }), profile);

// ── 부대 ───────────────────────────────────────────────────────

/** 1인 출전(영웅결집 · 옛 전장)에 미리 정해 둔 장수 */
export const campSolo = (profile: PlayerProfile): OfficerId | null => {
  const o = profile.jungwonParty?.solo;
  return o && profile.roster[o] ? o : null;
};

/** 단체 출전(비무대 · 배수진)에 미리 정해 둔 부대 — 덜 찬 것도 돌려준다. 싸움에 세우기 전에는 `campTeamReady`를 본다 */
export const campTeam = (profile: PlayerProfile): RosterPick[] =>
  (profile.jungwonParty?.team ?? []).filter((p) => profile.roster[p.officer]);

/** 단체 출전이 성립하는가 — King을 넣은 3 ~ 5명. 판정은 병영의 부대와 같은 함수다 */
export const campTeamReady = (profile: PlayerProfile): MetaResult => validateSquad(profile, { picks: campTeam(profile) });

export const setCampSolo = (profile: PlayerProfile, officer: OfficerId): PlayerProfile => {
  if (!profile.roster[officer]) throw new Error(`거느리지 않은 장수다: ${officer}`);
  return { ...profile, jungwonParty: { ...profile.jungwonParty, solo: officer } };
};

/** 단체 출전을 저장한다 — 덜 찬 부대도 저장되고, 비면 칸을 비운다(병영의 `saveSquadSlot`과 같은 규칙) */
export function setCampTeam(profile: PlayerProfile, picks: RosterPick[]): PlayerProfile {
  if (picks.length > 0) {
    const ok = validateSquadShape(profile, { picks });
    if (!ok.ok) throw new Error(ok.reason);
  }
  return { ...profile, jungwonParty: { ...profile.jungwonParty, team: picks.map(({ piece, officer }) => ({ piece, officer })) } };
}

// ── 되접기 ─────────────────────────────────────────────────────

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const count = (v: unknown): number => (Number.isSafeInteger(v) && (v as number) > 0 ? v as number : 0);

/** 저장된 전공 · 아이템 — 모르는 품목은 버린다. 아무것도 없으면 `undefined` */
export function readJungwon(raw: unknown): PlayerProfile['jungwon'] {
  if (!isObj(raw)) return undefined;
  const items: Partial<Record<string, number[]>> = {};
  for (const [id, at] of Object.entries(isObj(raw.items) ? raw.items : {})) {
    const list = Array.isArray(at) ? at.filter((x): x is number => typeof x === 'number' && Number.isFinite(x)) : [];
    if (marketItemById.has(id) && list.length > 0) items[id] = list;
  }
  const day = typeof raw.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.day) ? raw.day : undefined;
  const out = {
    merit: count(raw.merit),
    ...(day ? { day, earned: count(raw.earned) } : {}),
    ...(Object.keys(items).length > 0 ? { items } : {}),
    ...((ruins) => (ruins ? { ruins } : {}))(readRuins(raw.ruins)),
    ...((waves) => (waves ? { waves } : {}))(readWaves(raw.waves)),
    ...((arena) => (arena ? { arena } : {}))(readArenaOpen(raw.arena)),
  };
  return out.merit === 0 && !day && !out.items && !out.ruins && !out.waves && !out.arena ? undefined : out;
}

/** 저장된 중원 부대 — **장수를 다 읽은 뒤에** 부른다. 빠진 장수 · 겹친 기물은 거른다 */
export function readJungwonParty(raw: unknown, profile: PlayerProfile): PlayerProfile['jungwonParty'] {
  if (!isObj(raw)) return undefined;
  const team: RosterPick[] = [];
  for (const p of Array.isArray(raw.team) ? raw.team : []) {
    if (!isObj(p)) continue;
    const pick = { piece: p.piece, officer: p.officer } as RosterPick;
    if (typeof pick.piece === 'string' && validateSquadShape(profile, { picks: [...team, pick] }).ok) team.push(pick);
  }
  const solo = typeof raw.solo === 'string' && profile.roster[raw.solo as OfficerId] ? raw.solo as OfficerId : undefined;
  const carry: Partial<Record<OfficerId, string>> = {};
  for (const [o, item] of Object.entries(isObj(raw.carry) ? raw.carry : {})) {
    if (profile.roster[o as OfficerId] && typeof item === 'string' && marketItemById.has(item)) carry[o as OfficerId] = item;
  }
  const out = {
    ...(solo ? { solo } : {}), ...(team.length > 0 ? { team } : {}), ...(Object.keys(carry).length > 0 ? { carry } : {}),
  };
  return Object.keys(out).length > 0 ? out : undefined;
}
