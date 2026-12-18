/**
 * **진급 증축(도시 Lv3 · 5 · 7 · 9)으로 새로 커진 곳 둘러보기** (2026-12-18 기획자, 시나리오 10 · 옵셔널 1 ~ 8)
 *
 * ```
 * 증축 → 메인의 진급 축하(city.lvN) → 커진 곳마다 처음 들르면 한 마디 → 다 들렀으면 선물을 우편으로(`guideGift.ts`의 cityTour*)
 * ```
 *
 * | 진급 | 다 둘러본 선물 |
 * |---|---|
 * | Lv3 | 건축 자재 10 |
 * | Lv5 | 철조망 10 |
 * | Lv7 | 태학 연구 초기화 무료 1회 |
 * | Lv9 | 대장간 연구 초기화 무료 1회 |
 *
 * - **무엇이 커졌는지는 증축이 적는다**(`PlayerProfile.grownTour`, `applyCityUpgrade`). 그 칸이 생기기 전에 Lv3이 된 계정은
 *   건물 레벨에서 낸다 — 첫 증축의 셋이 정해져 있어 도시 Lv2를 마친 모습은 누구나 같다(병원만 없음, 나머지 Lv1).
 * - **그 진급 레벨에서만 연다** — 다음 증축을 하면 둘러보기는 닫히고 선물도 안 간다(그래서 메인의 진급 축하가 선물을 미리 말한다).
 * - 「들렀다」는 그 건물에서 이 안내를 들었다는 뜻이다(`grown.{건물}`, 새로 지은 병원은 첫 방문의 `building.hospital`).
 *
 * `guide.ts` · `guideGift.ts`가 함께 읽어 두 모듈이 서로를 부르지 않게 따로 둔다. 순수 함수다.
 */
import { BUILDINGS } from '@samchess/data';
import type { BuildingId } from '@samchess/data';
import { PALACE_FORCED_LEVELS, buildingLevel } from './city.ts';
import type { MailReward } from './mail.ts';
import type { GuideGiftKind, PlayerProfile } from './types.ts';

/** 처음 둘러보기가 서는 도시 레벨 */
export const GROWN_CITY_LEVEL = 3;

/** 진급 레벨마다의 선물 (2026-12-18 기획자) */
export const CITY_TOUR_GIFTS: Readonly<Record<number, { kind: GuideGiftKind; reward: MailReward }>> = {
  3: { kind: 'cityTour', reward: { kind: 'materials', delta: 10 } },
  5: { kind: 'cityTour5', reward: { kind: 'wire', delta: 10 } },
  7: { kind: 'cityTour7', reward: { kind: 'academyReset', delta: 1 } },
  9: { kind: 'cityTour9', reward: { kind: 'forgeReset', delta: 1 } },
};

/** 둘러보기 선물의 이름들 */
export const CITY_TOUR_KINDS: readonly GuideGiftKind[] = Object.values(CITY_TOUR_GIFTS).map((g) => g.kind);

const seen = (profile: PlayerProfile, id: string): boolean => (profile.guide?.seen as readonly string[] | undefined)?.includes(id) ?? false;

/** 도시 Lv2를 마친 모습에서 그 건물의 레벨 — 병원만 0(안 지음) */
const baseLevel = (id: BuildingId): number => (id === 'hospital' ? 0 : 1);

/** 이번 진급 증축으로 새로 커진 곳(새로 지은 건물 포함) — 진급 레벨이 아니면 빈 목록. 차례는 데이터의 건물 차례 */
export function cityGrown(profile: PlayerProfile): BuildingId[] {
  if (!PALACE_FORCED_LEVELS.includes(profile.cityLevel)) return [];
  const tour = profile.grownTour;
  if (tour) return tour.level === profile.cityLevel ? BUILDINGS.map((b) => b.id).filter((id) => tour.ids.includes(id)) : [];
  // 적어 두기 전에 Lv3이 된 계정
  return profile.cityLevel !== GROWN_CITY_LEVEL ? [] : BUILDINGS.filter((b) => buildingLevel(profile, b.id) > baseLevel(b.id)).map((b) => b.id);
}

/** 그 건물에 들렀다고 적는 안내 — 새로 지은 병원은 첫 방문 안내 */
export const grownGuideOf = (profile: PlayerProfile, id: BuildingId): string =>
  id === 'hospital' && buildingLevel(profile, 'hospital') === 1 ? 'building.hospital' : `grown.${id}`;

/** 둘러보기가 열려 있나 — 진급 레벨이고 메인의 진급 축하를 들었다 */
export const grownOpen = (profile: PlayerProfile): boolean =>
  PALACE_FORCED_LEVELS.includes(profile.cityLevel) && seen(profile, `city.lv${profile.cityLevel}`);

/** 아직 안 들른 커진 곳 */
export const grownLeft = (profile: PlayerProfile): BuildingId[] =>
  grownOpen(profile) ? cityGrown(profile).filter((b) => !seen(profile, grownGuideOf(profile, b))) : [];

/** 커진 곳을 다 둘러봤다 — 선물을 보낼 때 */
export const grownAllVisited = (profile: PlayerProfile): boolean =>
  grownOpen(profile) && cityGrown(profile).length > 0 && grownLeft(profile).length === 0;

/** 지금 진급 레벨의 둘러보기 선물 — 진급 레벨이 아니면 `null` */
export const cityTourGift = (profile: PlayerProfile): { kind: GuideGiftKind; reward: MailReward } | null =>
  CITY_TOUR_GIFTS[profile.cityLevel] ?? null;
