/**
 * 화면 배경 — 시간대와 도시 자리 (pptx 33~36쪽)
 *
 * 그림은 `assets/Backgrounds/` 한 장에 여러 칸이 이어 그려져 있고,
 * `tools/build_backgrounds.py`(`npm run backgrounds`)가 칸마다 잘라
 * `public/backgrounds/{id}.jpg`로 굽는다. **칸 순서를 id로 바꾸는 표는 그 도구에 있고,
 * 여기는 「지금 어느 id를 쓸 것인가」만 정한다.**
 *
 * **확장자가 `.jpg`다** (2026-08-15). 고해상도 원본(`_big`)을 쓰면서 칸 하나가
 * 687×1536이 됐는데, PNG로 두면 열넉 장에 25MB가 넘는다. 여기와 도구의 출력
 * 확장자는 **함께 바뀌어야 한다** — 한쪽만 고치면 화면은 그대로 뜨는 것처럼 보이고
 * 그림만 404다(배경은 없어도 바탕색으로 물러나므로 눈에 잘 띄지 않는다).
 *
 * ────────────────────────────────────────────────────────────────
 * 여기는 순수 함수다 — 시계를 스스로 읽지 않는다
 * ────────────────────────────────────────────────────────────────
 *
 * `bandForHour()`가 규칙이고, 지금 시각을 넣는 것은 부르는 쪽(`currentBand()`)이다.
 * 룰 엔진의 `Date.now()` 금지와 같은 결이다 — 이쪽은 전투 재현성과 상관없지만,
 * **경계(7시·16시·20시)를 테스트로 고정하려면** 시계를 밖에서 넣을 수 있어야 한다.
 */

/** 시간대 — 그림 띠의 왼쪽부터 낮 · 황혼 · 밤 */
export type TimeBand = 'day' | 'dusk' | 'night';

/** 도시 안의 자리. 넷째 칸(`extra`)은 연결점이 정해지지 않아 화면에 아직 없다. */
export type PlaceId = 'palace' | 'barracks' | 'market';

export const PLACES: readonly PlaceId[] = ['palace', 'barracks', 'market'];

/** 확장 도시(산 너머)의 건물 넷 — 궁궐·병영·장터와 달리 `BuildingId`를 그대로 쓴다. */
export type ExtBuildingId = 'academy' | 'farm' | 'hospital' | 'forge';

/**
 * 시각(0~23) → 시간대. **기획자 지정** (2026-08-15).
 *
 * | 그림 | 시간 |
 * |---|---|
 * | 맨 왼쪽 `day` | 07:00 ~ 15:59 |
 * | 두 번째 `dusk` | 16:00 ~ 19:59 |
 * | 세 번째 `night` | 20:00 ~ 다음날 06:59 |
 *
 * 밤이 자정을 넘어가므로 **범위가 하나로 이어지지 않는다** — 「20시 이상 또는 7시 미만」이다.
 * 이걸 `20 <= h < 7`로 적으면 언제나 거짓이 되어 밤 그림이 영영 안 나온다.
 */
export function bandForHour(hour: number): TimeBand {
  if (hour >= 7 && hour < 16) return 'day';
  if (hour >= 16 && hour < 20) return 'dusk';
  return 'night';
}

/** 지금 시각의 시간대. 접속한 기기의 시계를 따른다(서버 시각이 아니다). */
export const currentBand = (now: Date = new Date()): TimeBand => bandForHour(now.getHours());

/**
 * 도시 레벨 → 자리 그림의 단계.
 *
 * **지금은 레벨과 무관하게 언제나 1이다** (2026-09-07 기획자 지정) — 원래는
 * `1~4`가 `eachBackground.png`, `5` 이상이 `eachBackground2.png`였는데
 * (2026-08-15), 둘째 그림을 안 쓰기로 하고 **첫째 그림 한 벌로 통일**했다.
 *
 * **인자를 지우지 않았다** — 부르는 자리(`placeBackdrop`·`rankingBackdrop`)가
 * 도시 레벨을 이미 들고 있고, 「나중에 레벨마다 더 잘게 나눈다」는 예정도 그대로다.
 * 경계를 되살릴 때 고칠 자리가 **이 함수 하나**로 남는 것이 요점이다.
 * `tools/build_backgrounds.py`는 `place-2-*`를 계속 굽는다 — 되돌리기가 한 줄이다.
 */
export const placeTier = (_cityLevel: number): 1 | 2 => 1;

/** 간판·로그인 화면의 배경 (33·34쪽) */
export const openBackdrop = (band: TimeBand): string => `backgrounds/open-${band}.jpg`;

/** [입장] 뒤 카메라가 올려다보는 하늘 (`EnterSky.tsx`, 2026-10-19). 간판 · 메인과 같은 시간대를 탄다 */
export const skyBackdrop = (band: TimeBand): string => `backgrounds/sky-${band}.jpg`;

/**
 * 메인(도시) 화면의 배경 (35쪽).
 *
 * **황제를 옹립하면 그림이 갈린다** (2026-09-04, pptx 59쪽) — 궁궐이 황궁이 된
 * `mainBackground_em`이다. 시간대 셋은 그대로 타므로 갈리는 것은 **앞머리 하나**다.
 *
 * `emperor`를 **인자로 받는다** — 여기서 프로필을 읽으면 배경 함수가 계정 규칙을
 * 알게 된다(`bandForHour`가 시계를 안 읽는 것과 같은 규약). 판정은 meta의
 * `hasEmperor()` 하나이고, 이 파일은 「그래서 어느 그림인가」만 안다.
 */
export const mainBackdrop = (band: TimeBand, emperor = false): string =>
  `backgrounds/main${emperor ? '-em' : ''}-${band}.jpg`;

/**
 * **확장 도시** 화면의 배경 — 산 너머의 추가 건물들 (2026-09-04, pptx 58쪽).
 *
 * 메인과 같은 3칸(낮·황혼·밤)이라 시간대를 그대로 탄다. 자리 그림(`place-*`)이
 * 시간대를 안 타는 것과 다른데, 원본이 그렇게 그려져 있어서다.
 */
export const extBackdrop = (band: TimeBand): string => `backgrounds/ext-${band}.jpg`;

/** 중원 메인 — 성 안의 오른쪽 (2026-12-26). 굽는 것은 `tools/build_jungwon.py` */
export const fieldBackdrop = (band: TimeBand): string => `jungwon/field-${band}.jpg`;

/** 중원의 다섯 곳 — 영웅결집 · 비무대 · 배수진 · 옛 전장 · 군막 (2026-12-27, `FieldScreen.tsx`) */
export const FIELD_PLACES = ['rally', 'arena', 'laststand', 'ruins', 'camp'] as const;
export type FieldPlaceId = typeof FIELD_PLACES[number];
const isFieldPlace = (id: string): id is FieldPlaceId => (FIELD_PLACES as readonly string[]).includes(id);

/** 다섯 곳의 화면 배경 — 모두 야외라 건물과 달리 시간대를 탄다. 들어가는 길의 셋째 장이기도 하다 */
export const fieldPlaceBackdrop = (place: FieldPlaceId, band: TimeBand): string => `jungwon/${place}-${band}.jpg`;

/**
 * 궁궐·병영·장터 화면의 배경 (35·36쪽).
 *
 * **시간대를 타지 않는다** — 원본이 자리별로만 그려져 있다.
 */
export const placeBackdrop = (place: PlaceId, cityLevel: number): string =>
  `backgrounds/place-${placeTier(cityLevel)}-${place}.jpg`;

/**
 * 「도시 전적 보기」(랭킹) 화면의 배경 — 원본 띠의 넷째 칸(게시판 그림).
 *
 * `PlaceId`에 안 넣은 이유 — 궁궐·병영·장터는 `PlaceScreen`(갈래 화면) 하나가
 * 공유하는 자리지만, 랭킹은 `RankingScreen`으로 **곧장** 간다(메인의 랭킹
 * 자리, 또는 궁궐 → 도시 관리를 거쳐). `PLACES` 배열에 넣으면 메인 화면의
 * 궁궐·병영·장터 순회(`MainScreen.tsx`의 `cityHotspots`)에도 섞여 들어가
 * 존재하지 않는 `PlaceScreen`으로 이어야 하는 문제가 생긴다.
 */
export const rankingBackdrop = (cityLevel: number): string =>
  `backgrounds/place-${placeTier(cityLevel)}-ranking.jpg`;

/**
 * 확장 도시(산 너머) 건물 넷의 **내부** 화면 배경 (트랙 11h).
 *
 * 궁궐·병영·장터(`placeBackdrop`)와 달리 도시 레벨을 타지 않는다 — 원본
 * (`buildingsBackground.jpg`)이 건물별로만 그려져 있고, 산 너머 건물 자체가
 * 도시 Lv1~4/5+로 갈리는 그림을 아직 안 받았다.
 */
export const buildingBackdrop = (building: ExtBuildingId): string =>
  `backgrounds/building-${building}.jpg`;

/**
 * 진입 인트로가 서는 자리 — 메인의 넷과 산 너머 넷 (2026-12-11). 그림이 아직 없는 자리(산 너머)는 받는 데 실패해
 * 곧장 넘어가고 진입 효과음만 난다 — 그림을 `assets/Backgrounds/intro/`에 넣으면 저절로 인트로가 선다.
 */
export type IntroId = 'palace' | 'barracks' | 'market' | 'ranking' | ExtBuildingId | FieldPlaceId;

/**
 * 건물 진입 인트로의 세 장 (2026-12-11, `EnterIntro.tsx`) — 메인 → 1 → 2 → 3 → 건물 화면을 크로스페이드로 잇는다.
 *
 * 1 · 2는 바깥이라 **시간대를 탄다**(메인 그림과 같은 빛에서 출발한다). 3은 문턱 안쪽이라 한 벌 —
 * 건물 화면이 시간대를 안 타서 빛이 거기서 넘어간다. 궁궐은 **황제를 옹립하면** 1 · 2가 황궁판이다
 * (메인 그림이 `main-em`으로 갈리는 것과 짝, 3은 같은 왕좌 전각이라 같이 쓴다).
 * 굽는 것은 `tools/build_backgrounds.py`의 `INTRO_DIR`.
 */
export const introFrames = (id: IntroId, band: TimeBand, emperor = false): (string | string[])[] => {
  // 중원의 다섯 곳은 셋째 장이 곧 그곳의 배경이다 — 들어간 화면과 이음매가 없다
  if (isFieldPlace(id)) return [`jungwon/${id}-1-${band}.jpg`, `jungwon/${id}-2-${band}.jpg`, fieldPlaceBackdrop(id, band)];
  const outer = id === 'palace' && emperor ? 'palace-em' : id;
  const third = `backgrounds/intro/${id}-3.jpg`;
  return [
    `backgrounds/intro/${outer}-1-${band}.jpg`,
    `backgrounds/intro/${outer}-2-${band}.jpg`,
    // 농지는 인트로 3도 야외라 황혼 · 밤판이 따로 있다(2026-12-11 기획자) — 낮은 한 벌판(`farm-3.jpg`) 그대로, 아직 없으면 그것으로 물러난다
    OUTDOOR_THIRD.has(id) && band !== 'day' ? [`backgrounds/intro/${id}-3-${band}.jpg`, third] : third,
  ];
};

/** 인트로 3(문턱)이 야외라 시간대판이 있는 건물 */
const OUTDOOR_THIRD: ReadonlySet<IntroId> = new Set(['farm']);

/** 대전 결과의 갈래 — 원본 띠(`battleResults.jpg`)의 왼쪽부터 승 · 무 · 패 · 성립 안 함. */
export type ResultBackdropId = 'win' | 'draw' | 'lose' | 'void';

/**
 * 대전 결과 화면의 배경 (2026-10-12).
 *
 * **시간대를 타지 않는다** — 결말이 빛을 정한다(승 아침 · 무 황혼 · 패 비 · 성립 안 함 새벽 안개).
 * 성립하지 않은 판은 결말(`result`)이 무엇이든 `void`다 — 무승부 그림을 쓰면 「무승부를
 * 당했다」로 읽힌다(CLAUDE.md 「성립하지 않은 판」).
 */
export const resultBackdrop = (id: ResultBackdropId): string => `backgrounds/result-${id}.jpg`;

/**
 * 배경을 CSS에 넘길 때 쓰는 인라인 스타일.
 *
 * 그림이 없어도(에셋을 안 받았을 때) 화면은 돌아야 한다 — `backgroundImage`만
 * 비고 바탕색은 스타일시트가 깔아 둔 것이 남는다. 지도·액자와 같은 규칙이다.
 */
export const backdropStyle = (url: string): React.CSSProperties => ({
  backgroundImage: `url(${url})`,
});
