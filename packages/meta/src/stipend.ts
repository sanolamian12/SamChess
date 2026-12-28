/**
 * **녹봉 · 개간기 · 매월 채움** (2026-12-20, 수익 모델 트랙 ④⑤ — `docs/수익모델/로드맵.md` §1 결정 9 ~ 13 · 24 · 25,
 * 다듬은 안은 `Design/수익모델_상세제안.html` §4 · §5 · §8).
 *
 * | 규칙 | 값 | 자리 |
 * |---|---|---|
 * | 개간기 | 가입 뒤 **한 달(30일)** — 누구나 도시가 정상 작동 (2026-12-28 기획자, 그전 14일) | `inReclaim` |
 * | **휴면 도시** | 개간기도 녹봉도 없으면 건물은 서 있어도 일하지 않는다 — 아래 표 | `cityWorks` |
 * | 녹봉 없음 | 개간기 뒤 시간당 **1**(농지가 없을 때 값) | `city.ts`의 `grainPerHour` |
 * | 녹봉 있음 | 농지 레벨대로(2 ~ 10) | 〃 |
 * | 매월 채움 | 매월 1일(UTC) 뒤 **첫 정산**에서 군량을 병영 상한까지(넘쳐 있으면 그대로) — 녹봉과 무관하게 모두 | `syncStipend` |
 * | 녹봉 30일권 | US$4.99 · 산 순간 금화 **30** + 녹봉이 있는 날 들어오면 **우편으로 3**(월 약 120). 남아 있으면 30일을 이어 붙인다 | `grantStipend` · `takeStipendGold` |
 *
 * **휴면 도시** (2026-12-28 기획자, 로드맵 결정 39) — 판정은 `cityWorks()` 하나다. 연구 기록은 안 지워지고 녹봉을 받는 순간 전부 돌아온다:
 *
 * | 건물 | 휴면일 때 | 자리 |
 * |---|---|---|
 * | 농지 | 시간당 1 | `grainPerHour` |
 * | 태학 | 새 연구 · 초기화를 못 한다. **끝낸 개량 책략은 전투에 그대로 쓴다**(전투 능력치를 돈으로 팔지 않는다 — 결정 5) | `canStartResearch` · `canResetAcademy` |
 * | 대장간 | 새 제조 · 초기화를 못 하고 병기가 장터 진열대에서 내려간다. 이미 산 병기는 그대로 쓴다 | `canStartForgeResearch` · `canResetForge` · `forgeShelf` |
 * | 병원 | 새 치료를 못 시작한다(부상은 한 판 쉬기 · 금화 1 요양으로 낫는다) | `canHeal` |
 *
 * 휴면이 되기 전에 시작한 연구 · 치료는 끝까지 간다.
 *
 * **녹봉 매일 금화는 우편이다**(로드맵 §7 ④⑤ 4번) — 정산(`syncAtServer`)에 넣으면 정산을 지나는 모든 라우트가 금화를 늘려 장부 징후가 뜬다.
 * 서버의 접속 핑(`server-api/src/stipendMail.ts`)이 그날(UTC) 처음 본 순간 `takeStipendGold`로 날을 적고 **같은 트랜잭션**에서 우편 한 통을 넣는다.
 * 「안 들어온 날 몫은 사라진다」(월정액의 표준) — 우편은 들어온 날에만 간다.
 *
 * **가입 시각(`joinedAt`)은 서버가 처음 정산할 때 찍는다** — meta는 시계를 안 읽어 `createProfile()`이 못 찍는다(`grainAt`과 같은 결).
 * 이 칸이 생기기 전의 계정도 그 첫 정산에서 찍혀 그때부터 한 달이 개간기다(아직 배포 전이라 옛 계정은 시험 계정뿐이다).
 *
 * 순수 함수다 — 시각은 밖에서 받는다.
 */
import { gameDay, gameMonth } from './day.ts';
import { grainCap, syncGrain } from './city.ts';
import type { PlayerProfile } from './types.ts';

const DAY_MS = 86_400_000;

/** 개간기 — 가입 뒤 이만큼은 녹봉 없이도 도시가 정상 작동한다 (결정 10 · 39 — 2026-12-28에 14일 → 한 달) */
export const RECLAIM_DAYS = 30;
export const RECLAIM_MS = RECLAIM_DAYS * DAY_MS;

/** 녹봉 한 장의 길이 (결정 13 — 30일권 한 번 결제) */
export const STIPEND_DAYS = 30;
export const STIPEND_MS = STIPEND_DAYS * DAY_MS;
/** 녹봉 — 산 순간의 금화 · 녹봉이 있는 날의 금화 (결정 24: 30 + 매일 3 = 월 약 120) */
export const STIPEND_GOLD_NOW = 30;
export const STIPEND_GOLD_DAILY = 3;

/**
 * **미리 사기** — 끝나기 3일 전부터 다시 살 수 있다(2026-12-28 기획자). 산 30일은 지금 녹봉이 끝나는 시각 **뒤에** 이어진다(`grantStipend`) —
 * 쉬는 날 없이 잇고, 남은 날은 안 사라진다. 사고 나면 30일 넘게 남으므로 그다음은 다시 3일 전까지 막힌다
 */
export const STIPEND_RENEW_DAYS = 3;
export const STIPEND_RENEW_MS = STIPEND_RENEW_DAYS * DAY_MS;

/** 「끝나기 전날」 한 마디를 띄우는 남은 시간 — 하루 */
export const ENDS_SOON_MS = DAY_MS;

// ── 개간기 ───────────────────────────────────────────────────

/** 개간기가 끝나는 시각 — 가입 시각을 아직 안 찍었으면 `null`(첫 정산이 찍는다 — 그동안은 개간기로 본다) */
export const reclaimEndsAt = (profile: PlayerProfile): number | null =>
  typeof profile.joinedAt === 'number' && profile.joinedAt > 0 ? profile.joinedAt + RECLAIM_MS : null;

/** 시각 `atMs`가 개간기 안인가 */
export function inReclaim(profile: PlayerProfile, atMs: number): boolean {
  const end = reclaimEndsAt(profile);
  return end === null || atMs < end;
}

// ── 녹봉 ─────────────────────────────────────────────────────

/** 녹봉이 끝나는 시각 — 한 번도 안 샀으면 `null` */
export const stipendUntil = (profile: PlayerProfile): number | null =>
  typeof profile.stipend?.until === 'number' ? profile.stipend.until : null;

/** 시각 `atMs`에 녹봉이 있는가 */
export const stipendActive = (profile: PlayerProfile, atMs: number): boolean => (stipendUntil(profile) ?? 0) > atMs;

/** 남은 날(올림) — 없으면 0. 화면의 「녹봉 n일」 */
export const stipendDaysLeft = (profile: PlayerProfile, nowMs: number): number =>
  Math.max(0, Math.ceil(((stipendUntil(profile) ?? 0) - nowMs) / DAY_MS));

/** 녹봉을 지금 살 수 있나 — 없거나, 끝나기 3일 전부터. 서버(`canBuyProduct`)와 장터 칸이 함께 읽는다 */
export const stipendBuyable = (profile: PlayerProfile, nowMs: number): boolean =>
  (stipendUntil(profile) ?? 0) - nowMs <= STIPEND_RENEW_MS;

/** 개간기 남은 날(올림) — 끝났으면 0 */
export function reclaimDaysLeft(profile: PlayerProfile, nowMs: number): number {
  const end = reclaimEndsAt(profile);
  if (end === null) return RECLAIM_DAYS;
  return Math.max(0, Math.ceil((end - nowMs) / DAY_MS));
}

/** 시각 `atMs`에 **도시가 정상 작동하는가** — 개간기이거나 녹봉이 있다. 아니면 휴면(농지 · 태학 · 대장간 · 병원, 머리말의 표) */
export const cityWorks = (profile: PlayerProfile, atMs: number): boolean => inReclaim(profile, atMs) || stipendActive(profile, atMs);

/**
 * `atMs` 뒤에 요율이 바뀔 수 있는 가장 이른 시각 — 개간기 끝 · 녹봉 끝. 없으면 `Infinity`.
 * `syncGrain`이 이 경계에서 끊어 셈한다(CLAUDE.md 「시간으로 차는 값」 — 요율이 바뀌는 자리에서는 먼저 정산한다).
 */
export function nextRateEdge(profile: PlayerProfile, atMs: number): number {
  let edge = Infinity;
  for (const t of [reclaimEndsAt(profile), stipendUntil(profile)]) {
    if (t !== null && t > atMs && t < edge) edge = t;
  }
  return edge;
}

/** 작동 인장이 무엇을 말하나 — 개간기 · 녹봉 · 휴면. 도시 전체의 것이다(이름은 농지만 쉬던 2026-12-20의 것) */
export type FarmMode = 'reclaim' | 'stipend' | 'idle';
export function farmMode(profile: PlayerProfile, nowMs: number): FarmMode {
  if (stipendActive(profile, nowMs)) return 'stipend';
  return inReclaim(profile, nowMs) ? 'reclaim' : 'idle';
}

/** 내일이면 끝나는가 — 개간기(녹봉이 없을 때만 뜻이 있다) · 녹봉. 화면이 「끝나기 전날」 한 마디를 띄운다 */
export function endsSoon(profile: PlayerProfile, nowMs: number): 'reclaim' | 'stipend' | null {
  const until = stipendUntil(profile);
  if (until !== null && until > nowMs && until - nowMs <= ENDS_SOON_MS) return 'stipend';
  const end = reclaimEndsAt(profile);
  if (end !== null && end > nowMs && end - nowMs <= ENDS_SOON_MS && !stipendActive(profile, end)) return 'reclaim';
  return null;
}

// ── 정산 — 가입 시각 · 매월 채움 · 녹봉 매일 금화 ─────────────────

/**
 * `syncCity()`가 군량 정산 **뒤에** 부른다(채움이 그 값 위에 선다). 바뀐 것이 없으면 같은 객체.
 *
 * - 가입 시각이 없으면 지금을 찍는다(첫 정산).
 * - **매월 채움** — 이번 달(UTC)을 아직 안 채웠으면 군량을 상한까지. 열쇠(`refillMonth`)가 아예 없으면 **찍기만 한다**
 *   (새 계정은 상한에서 시작하고, 배포 순간 모든 계정이 공짜로 채워지지 않게 — `grainAt === 0`과 같은 결).
 *
 * 녹봉의 매일 금화는 여기가 아니다 — `takeStipendGold`(우편).
 */
export function syncStipend(profile: PlayerProfile, nowMs: number): PlayerProfile {
  const now = Math.floor(nowMs);
  if (!Number.isFinite(now) || now <= 0) return profile;
  let next = profile;
  if (!(typeof next.joinedAt === 'number' && next.joinedAt > 0)) next = { ...next, joinedAt: now };

  const month = gameMonth(now);
  if (next.refillMonth === undefined) next = { ...next, refillMonth: month };
  else if (next.refillMonth < month) {
    next = { ...next, refillMonth: month, grain: Math.max(next.grain, grainCap(next)) };
  }
  return next;
}

/** 녹봉 매일 금화 우편의 기한 — 일주일(받기를 잊은 날이 있어도 그 주 안이면 받는다) */
export const STIPEND_MAIL_TTL_MS = 7 * DAY_MS;

/**
 * **녹봉 매일 금화** — 녹봉이 있고 오늘(UTC) 아직 안 보냈으면 날을 적은 계정, 아니면 `null`. 금화는 **우편**으로 간다
 * (부르는 쪽이 같은 트랜잭션에서 `STIPEND_GOLD_DAILY`를 넣는다). 계정의 금화는 여기서 안 바뀐다.
 */
export function takeStipendGold(profile: PlayerProfile, nowMs: number): PlayerProfile | null {
  const now = Math.floor(nowMs);
  const s = profile.stipend;
  if (!s || !stipendActive(profile, now)) return null;
  const day = gameDay(now);
  if (s.goldDay === day) return null;
  return { ...profile, stipend: { ...s, goldDay: day } };
}

// ── 지급 (결제 확정 — `payment.ts`의 `grantProduct`가 부른다) ─────────

/**
 * 녹봉 30일권 — 남아 있으면 끝 시각에 30일을 이어 붙이고, 끝났으면 지금부터 30일. 산 순간 금화 30.
 * **부르기 전에 그 순간까지 정산돼 있어야 한다** — 서버는 `mutateProfile()`이 그렇게 한다(요율이 바뀌는 순간 먼저 정산).
 */
export function grantStipend(profile: PlayerProfile, nowMs: number): PlayerProfile {
  // 요율이 바뀌는 자리라 **먼저 정산한다**(CLAUDE.md) — 산 순간까지는 옛 요율(녹봉 없음이면 1)로 차고, 녹봉은 지금부터 붙는다
  const synced = syncGrain(profile, nowMs);
  const from = Math.max(stipendUntil(synced) ?? 0, Math.floor(nowMs));
  const prev = synced.stipend;
  return {
    ...synced,
    gold: synced.gold + STIPEND_GOLD_NOW,
    // 산 순간 군량을 상한까지(결정 32) — 30일권 하나에 한 번, 이어 붙여 사도 산 순간마다. 이미 넘쳐 있으면 줄이지 않는다
    grain: Math.max(synced.grain, grainCap(synced)),
    stipend: { ...(prev?.goldDay ? { goldDay: prev.goldDay } : {}), until: from + STIPEND_MS, passes: (prev?.passes ?? 0) + 1 },
  };
}
