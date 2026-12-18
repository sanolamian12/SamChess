/**
 * 장수 레벨 배지 그림 — 메타 화면(`screens/LevelBadge.tsx`)과 전투의 장수 팝업(`officerCard.ts`)이 함께 쓴다 (2026-11-18 기획자).
 * 그림은 `public/icons/level/lv-{1..10}.png`(「Lv」와 숫자가 그려져 있다), 굽기는 `tools/build_ui.py`의 `build_level_badges`.
 */
export const LEVEL_BADGE_MAX = 10;

export function levelBadgeUrl(level: number, max: number = LEVEL_BADGE_MAX): string {
  return `icons/level/lv-${Math.max(1, Math.min(max, Math.round(level)))}.png`;
}

/** 도시 레벨 배지는 황궁(Lv11)까지 — `lv-11.png`는 도시에만 있다(2026-12-18 기획자, 원본 `assets/icons/new/레벨 11.png`) */
export const CITY_BADGE_MAX = 11;

/** DOM으로 그리는 화면(전투)용 — 숫자는 `data-level`로 싣는다(검사는 그림이 아니라 속성으로 본다) */
export function levelBadgeImg(level: number, className = ''): HTMLImageElement {
  const img = document.createElement('img');
  img.className = `lv-badge${className ? ` ${className}` : ''}`;
  img.src = levelBadgeUrl(level);
  img.alt = img.title = `Lv${level}`;
  img.dataset.level = String(level);
  img.draggable = false;
  return img;
}

/** 건물 레벨 배지(2026-11-19 기획자) — `public/icons/level/bld-{1..5}.png`, 굽기는 `build_ui.py`의 `BUILDING_LEVEL_SRC` */
export const BUILDING_BADGE_MAX = 5;

export function buildingBadgeUrl(level: number): string {
  return `icons/level/bld-${Math.max(1, Math.min(BUILDING_BADGE_MAX, Math.round(level)))}.png`;
}
