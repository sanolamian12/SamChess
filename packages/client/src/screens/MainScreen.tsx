/**
 * 메인 — 도시 (pptx 35쪽)
 *
 * ```
 * ┌──────────────────────────┐
 * │ 만민의 삼국지        ⚙   │
 * │ 도시 이름                 │
 * │ [도시 정보]               │
 * │            궁궐           │  ← 이름 · 소개글이 그림 위에 늘 떠 있다
 * │  병영                     │     (호버 없이도 항상 보인다)
 * │  랭킹      장터           │
 * └──────────────────────────┘
 * ```
 *
 * ────────────────────────────────────────────────────────────────
 * 자리 이름표는 **늘 떠 있다** — 호버로 나타나지 않는다 (2026-08-25 두 번째 리디자인)
 * ────────────────────────────────────────────────────────────────
 *
 * 바로 전 리디자인은 그림 속 건물 윤곽을 손으로 따서 SVG 다각형으로 깔고,
 * 마우스를 올려야 이름표가 뜨게 했었다. **모바일엔 호버가 없다** — 손가락으로는
 * 짚기 전까지 그게 클릭되는 자리인지 알 길이 없다. 그래서 이름표(이름 + 짧은
 * 소개글)를 호버와 상관없이 늘 그림 위에 띄우는 쪽으로 바꿨다.
 *
 * 이름표가 늘 보이면 **건물 윤곽을 정확히 딸 이유도 함께 없어진다** — 어차피
 * 눈에 보이는 글자가 「여기다」를 말해 주므로, 클릭 영역은 그 자리를 넉넉히
 * 덮는 **네모**면 충분하다(손가락으로 짚기에도 다각형보다 네모가 관대하다).
 * 마우스 호버 시의 노란 테두리 강조는 **데스크톱 사용자를 위한 덤으로만**
 * 남겨 뒀다 — 순수 CSS `:hover`/`:focus-visible`라 자바스크립트 상태가 없다.
 *
 * - **궁궐** — 가운데 오른쪽의 성문 누각과 그 옆 성벽 일대.
 * - **병영** — 가운데보다 약간 아래, 왼쪽에 모인 천막 일대.
 * - **장터** — 맨 아래 전체가 아니라 아래쪽 **오른쪽**의 지붕 일대.
 * - **랭킹** — 병영 바로 아래, 작은 민가와 좌판 상인이 보이는 자리
 *   (2026-08-25 세 번째 리디자인). 병영과 **너비·가로 위치가 같다** — 그대로
 *   내려와 로그아웃 버튼 위에서 멈춘다.
 *
 * 좌표(`CITY_HOTSPOTS`)는 `main-day.jpg`(685×1536, 다른 시간대도 같은 구도)를
 * 보고 손으로 잡았다 — 그림이 바뀌면 다시 잡아야 한다.
 *
 * ────────────────────────────────────────────────────────────────
 * 「랭킹」은 새 화면이 아니다 — 이미 있던 [도시 전적] 화면을 그대로 쓴다
 * ────────────────────────────────────────────────────────────────
 *
 * 예전엔 궁궐 → 도시 관리 → 도시 전적, 세 번을 눌러야 닿았다. `RankingScreen`
 * 자체는 안 건드리고, 메인에 자리 하나를 더 내 `onRanking`으로 바로 부른다 —
 * 「뒤로」가 어디서 왔는지는 `App.tsx`의 `ranking.from`이 가른다.
 *
 * **핫스팟은 `ScreenChrome`의 `artOverlay`로 들어간다 — `children`이 아니다.**
 * 그림이 몇 초마다 아주 조금씩 밀리는데(`backdropMotion.ts`의 드리프트), 이름표가
 * `children`(안 흔들리는 층)에 있으면 그림만 움직이고 이름표는 제자리에 남아
 * 어긋난다. `artOverlay`는 그림과 같은 `.scr-art` 안에 들어가 같은 `transform`을
 * 받으므로 항상 붙어 다닌다.
 *
 * SVG의 `viewBox`를 그림의 실제 픽셀 크기(685×1536)로, `preserveAspectRatio`를
 * `xMidYMid slice`로 두면 배경의 `background-size: cover; center`와 **정확히
 * 같은 규칙으로 잘리고 확대된다** — 화면 크기가 얼마든 좌표를 다시 셀 필요가 없다.
 *
 * ────────────────────────────────────────────────────────────────
 * 「AI 대전」은 여기서 병영으로 옮겼다
 * ────────────────────────────────────────────────────────────────
 *
 * 3:3 · 5:5 고르기는 원래 이 화면에 있었는데, 기획자 지정대로 **병영** 안으로
 * 들어갔다(`PlaceScreen`). 도시는 갈림길만 보여주고 하는 일은 각 자리가 맡는다.
 */

import { CITY_TOUR_KINDS, buildingLevel, growthCue, guideGiftDue, townHeld, guideCue, guideQuest, hasEmperor, jungwonOpen, mainLead, nextTourStop, pendingGuide, poolCap, poolUsed, gradeScore, stipendActive, stipendDaysLeft, tourActive } from '@samchess/meta';
import { BUILDINGS } from '@samchess/data';
import type { PlayerProfile, TourStop } from '@samchess/meta';
import { clearCache } from '../meta/storage.ts';
import { currentSession, signOut } from '../meta/auth.ts';
import { currentBand, extBackdrop, fieldBackdrop, mainBackdrop } from './backdrop.ts';
import { buildingDescText } from './buildingText.ts';
import { labelWrapWidth, wrapLabel } from './wrapLabel.ts';
import { formatCountdown } from './raidText.ts';
import type { ExtBuildingId, PlaceId } from './backdrop.ts';
import { CreditsLayer, ScreenChrome } from './ScreenChrome.tsx';
import { CityPan } from './CityPan.tsx';
import { guidesEnabled, guideTierOf } from './guideScript.ts';
import { useDefenseNews } from './HeadTools.tsx';
import { useCue, useGuide } from './useGuide.tsx';
import { useGuideGift } from './useGuideGift.ts';
import { currentLang, t } from '../i18n/index.ts';
import type { StringKey } from '../i18n/index.ts';
import { useLang } from '../i18n/useLang.ts';
import { PassSeal } from './PassSeal.tsx';
import { useEffect, useRef, useState } from 'react';
import { GameIcon } from './GameIcon.tsx';
import { CityRenameButton } from './CityRename.tsx';
import { Steward } from './Steward.tsx';
import { WarSticker } from './WarPanel.tsx';
import { forgeCallKeys, markForgeCalled } from './forgeSeen.ts';
import { academyCallKeys, markAcademyCalled } from './academySeen.ts';

/** 그림(`main-*.jpg`)의 실제 픽셀 크기. `preserveAspectRatio`가 `cover`와 같은
    규칙으로 자르려면 SVG `viewBox`가 이 크기와 같아야 한다. */
/** 알림 단추로 건물에 데려갈 때 그 자리가 반짝이는 시간 — CSS `city-guide-pulse`(.45초 × 2)와 같은 값 */
const GUIDE_PULSE_MS = 900;
const ART_W = 685;
const ART_H = 1536;

/**
 * **확장 도시**(`ext-*.jpg`)의 크기. 지금은 메인과 사실상 같지만(686 vs 685)
 * **한 벌로 뭉치지 않는다** — 원본이 다른 파일이라 언제든 다시 갈릴 수 있고,
 * 그때 핫스팟이 조금씩 밀리는데 화면에서는 「누르면 옆 건물이 열린다」로만 보인다.
 *
 * ★ **글자 크기가 여기에 딸려 있다.** `<text>`는 이 `viewBox` 단위로 크기를 받으므로,
 * 두 그림의 좌표계가 다르면 **같은 `fontSize`가 화면에서 다른 크기로 보인다** —
 * 처음 원본이 482폭이었을 때 산 너머 이름표만 1.42배로 커져 「폰트가 다르다」로
 * 보였다. 원본을 같은 해상도로 받아 맞췄다 (2026-09-04).
 */
const EXT_W = 686;
const EXT_H = 1536;

/** 문 그림(`ui/gate-move.png`)의 폭 — 그림 폭에 대한 비율. 700px 프레임에서 150px 남짓 */
const GATE_W = 0.22;
/** 그 그림의 세로÷가로(293×288). **여기 적어 두는 이유**는 SVG `<image>`가
 *  `width`·`height`를 둘 다 받아야 하기 때문이다 — 하나만 주면 안 그려진다. */
const GATE_RATIO = 288 / 293;

/**
 * 둘러보기의 다음 곳 → 그 자리의 핫스팟 열쇠 (2026-10-23 기획자 — 「타겟팅할 수 있는 아이콘」).
 * 대자보는 핫스팟 열쇠가 옛 이름(`ranking`) 그대로다.
 */
/** 건물 이름을 두 줄로 쓰는 언어 — 한 줄이면 그림 밖(왼쪽 벽)으로 잘렸다(2026-11-18 기획자, 글자 크기 점검). 자리 key → 언어 */
const TWO_LINE_NAMES: Partial<Record<string, readonly string[]>> = { ranking: ['mn', 'pt_BR', 'pt_PT'], laststand: ['mn'], arena: ['mn'], ruins: ['en', 'es_419', 'it', 'pt_BR', 'pt_PT', 'mn'] };
/** 두 줄 이름의 줄 간격(그림 좌표 — 이름 글자 36) */
const NAME_LINE_H = 38;

/** 이름을 줄로 — 두 줄 언어면 가운데에 가장 가까운 띄어쓰기에서 나눈다 */
function nameLines(key: string, name: string): string[] {
  if (!TWO_LINE_NAMES[key]?.includes(currentLang())) return [name];
  const spaces = [...name.matchAll(/ /g)].map((m) => m.index ?? 0);
  if (spaces.length === 0) return [name];
  const cut = spaces.reduce((a, b) => (Math.abs(b - name.length / 2) < Math.abs(a - name.length / 2) ? b : a));
  return [name.slice(0, cut), name.slice(cut + 1)];
}

const TOUR_HOT: Record<TourStop, string> = { palace: 'palace', market: 'market', board: 'ranking', barracks: 'barracks' };

/**
 * 가리킴 아이콘 그림 — `assets/icons/ui/guide_target.png` → `ui/guide-target.png`(`npm run ui`). **그림이 오기 전에는**
 * 금빛 고리 + 아래 화살을 그려 대신한다 — 한 번만 불러 보고 결과를 모두가 나눈다.
 */
let targetArt: boolean | null = null;
const targetArtWaiters = new Set<(ok: boolean) => void>();
function useTargetArt(): boolean {
  const [ok, setOk] = useState(targetArt ?? false);
  useEffect(() => {
    if (targetArt !== null) { setOk(targetArt); return; }
    targetArtWaiters.add(setOk);
    if (targetArtWaiters.size === 1) {
      const img = new Image();
      const done = (v: boolean): void => { targetArt = v; targetArtWaiters.forEach((f) => f(v)); targetArtWaiters.clear(); };
      img.onload = () => done(true);
      img.onerror = () => done(false);
      img.src = 'ui/guide-target.png';
    }
    return () => { targetArtWaiters.delete(setOk); };
  }, []);
  return ok;
}

/** 도시 화면의 세 겹 — 산 너머(`ext`, 왼쪽) · 성 안(`core`) · 중원(`field`, 오른쪽) */
type CityView = 'core' | 'ext' | 'field';

/** 중원 그림(`jungwon/field-*.jpg`)의 크기 */
const FIELD_W = 686;
const FIELD_H = 1536;
/** 중원의 [궁성으로] — 배수진 아래 빈 들(2026-12-27 기획자, 옛 자리는 하늘). 가운데 x · 위 y (그림 좌표). 성 안의 [중원으로]는 그림이 아니라 화면에 붙은 단추다(`.field-door`) */
const FIELD_GATE = { x: 180, y: 1212, size: 118 } as const;

/**
 * 중원의 다섯 곳 (2026-12-26 기획자, `Design/중원_기획.md`). 좌표는 `field-day.jpg`를 보고 잡았다.
 * 아직 여는 곳이 없어 누르는 일이 없다 — 이름표 밑에 「아직 열리지 않았다」가 선다.
 */
function fieldHotspots(): CityHotspot[] {
  const spots: [string, StringKey, CityHotspot['rect'], CityHotspot['label']][] = [
    ['rally', 'field.rally', { x: 0, y: 420, w: 686, h: 260 }, { x: 400, y: 640 }],
    ['arena', 'field.arena', { x: 15, y: 700, w: 340, h: 225 }, { x: 186, y: 890 }],
    ['laststand', 'field.laststand', { x: 0, y: 950, w: 385, h: 270 }, { x: 180, y: 1128 }],
    ['ruins', 'field.ruins', { x: 430, y: 920, w: 256, h: 245 }, { x: 506, y: 1115 }],
    ['camp', 'field.camp', { x: 300, y: 1175, w: 386, h: 270 }, { x: 492, y: 1300 }],
  ];
  return spots.map(([key, nameKey, rect, label]) => ({ key, nameKey, sub: t('place.soon'), rect, label }));
}

interface CityHotspot {
  key: string;
  nameKey: StringKey;
  /** 이름 밑에 늘 뜨는 한 줄. **이미 번역된 글자다** — 산 너머의 건물 줄이
      계정 값을 넣어 만든 문장(「시간당 군량 생산량 4」)을 실어야 해서, 열쇠
      (`StringKey`)로는 담기지 않는다 (2026-09-04). */
  sub: string;
  rect: { x: number; y: number; w: number; h: number };
  label: { x: number; y: number };
  /** 없으면 아직 안 여는 곳이다 — 이름표만 서고 안 눌린다 */
  onClick?: () => void;
  /** 안 본 것의 개수 — 있으면 이름표 옆에 붉은 표지(대자보의 방어 기록, GDD §8.8 단계 5) */
  badge?: number;
}

/** 자리마다 클릭 영역(그림 픽셀 좌표의 네모)과 이름표가 뜨는 자리.
    `main-day.jpg`를 보고 손으로 잡았다 — 건물을 정확히 덮을 필요는 없고,
    「그 근처」를 넉넉히 덮으면 된다(손가락으로 짚기엔 그게 더 낫다). */
function cityHotspots(onGo: (place: PlaceId) => void, onRanking: () => void): CityHotspot[] {
  return [
    // 성문 누각과 그 옆 성벽 — 가운데보다 오른쪽(2026-08-25 다섯 번째 조정: 위·왼쪽
    // 시작값과 높이는 그대로 두고 너비만 1.1배로 넓혔다).
    {
      key: 'palace', nameKey: 'place.palace', sub: t('place.palace.sub'),
      rect: { x: 248, y: 450, w: 385, h: 375 }, label: { x: 441, y: 610 },
      onClick: () => onGo('palace'),   // 진입음은 인트로가 첫 장과 함께 낸다(`playIntroSfx`)
    },
    // 천막이 모인 자리 — 가운데보다 약간 아래, 왼쪽. 처음부터 잘 맞아 안 건드렸다.
    {
      key: 'barracks', nameKey: 'place.barracks', sub: t('place.barracks.sub'),
      rect: { x: 0, y: 790, w: 255, h: 195 }, label: { x: 127, y: 900 },
      onClick: () => onGo('barracks'),
    },
    // 아래쪽 전체가 아니라 오른쪽 지붕 일대만(2026-08-25 네 번째 조정: 시작 자리는
    // 그대로 두고 높이만 0.9배로 줄였다 — 세 번째 조정에서 너무 많이 늘렸다).
    {
      key: 'market', nameKey: 'place.market', sub: t('place.market.sub'),
      rect: { x: 420, y: 870, w: 265, h: 259 }, label: { x: 553, y: 955 },
      onClick: () => onGo('market'),
    },
    // 병영 바로 아래 — 작은 민가와 좌판 상인이 있는 자리(2026-08-25 세 번째 조정에서
    // 새로 추가, 네 번째 조정에서 시작 높이를 원래 높이(385)의 8분의 1(48px)만큼
    // 아래로 내렸다 — 끝 지점은 그대로 고정).
    {
      key: 'ranking', nameKey: 'main.ranking', sub: t('main.ranking.sub'),
      rect: { x: 0, y: 1033, w: 255, h: 337 }, label: { x: 127, y: 1169 },
      onClick: onRanking,
    },
  ];
}

/**
 * 산 쪽 화살표 — **추가 건물을 하나라도 지어야 보인다** (pptx 58쪽).
 *
 * 「그 이전까지는 안 보임」이 기획자 지정이다. 아무것도 안 지었는데 화살표만
 * 있으면 눌러서 빈 들판을 보게 되고, 그건 「고장인가」로 읽힌다 — 지을 곳은
 * 궁궐 → 도시 관리다.
 */
export const hasExtendedCity = (profile: PlayerProfile): boolean =>
  BUILDINGS.some((b) => b.kind === 'extra' && buildingLevel(profile, b.id) > 0);

/**
 * 산 너머의 자리들 (pptx 58쪽 · `extendedBackground`).
 *
 * 좌표는 `ext-day.jpg`를 보고 손으로 잡았다 — 성 안 핫스팟과 같은 방식이다.
 * **넷이 늘 다 뜨고, 밑줄이 상태를 말한다** (2026-09-04 지정 — 아래 참조).
 */
function extHotspots(profile: PlayerProfile, onPick: (id: ExtBuildingId) => void): CityHotspot[] {
  const spots: { id: ExtBuildingId; nameKey: StringKey; rect: CityHotspot['rect']; label: CityHotspot['label'] }[] = [
    // 담장 안의 학당 — 성 안에서 궁궐이 있던 자리다
    { id: 'academy', nameKey: 'place.academy', rect: { x: 355, y: 465, w: 306, h: 290 }, label: { x: 508, y: 585 } },
    // 논밭과 물레방아 — 병영이 있던 자리
    { id: 'farm', nameKey: 'place.farm', rect: { x: 0, y: 770, w: 390, h: 270 }, label: { x: 195, y: 885 } },
    // 약재를 널어 둔 좌판 — 장터가 있던 자리
    { id: 'hospital', nameKey: 'place.hospital', rect: { x: 405, y: 850, w: 280, h: 262 }, label: { x: 545, y: 955 } },
    // 모루와 갑주 — 가로로 가운데, 세로로 맨 아래 (기획자 지정)
    { id: 'forge', nameKey: 'place.forge', rect: { x: 150, y: 1105, w: 425, h: 300 }, label: { x: 362, y: 1195 } },
  ];
  /*
   * ★ **넷을 다 그린다** (2026-09-04 지정). 예전에는 지은 것만 그렸는데, 그러면
   * 산 너머가 **지을수록 늘어나는 빈 들판**이 된다 — 병원·대장간이 어디에
   * 설 것인지 알 수가 없었다.
   *
   * 대신 **밑줄이 상태를 말한다.**
   *
   * | | 밑줄 |
   * |---|---|
   * | 지었다 | **무엇을 하는 곳인가** — 「군량 생산량을 늘린다.」 (기획자 지정) |
   * | 아직 안 지었다 | 「아직 열리지 않았다」 |
   *
   * ★ **값이 아니라 소개다.** 도시 관리(현황판)는 같은 건물에 「시간당 군량
   * 생산량 4」를 적는데, 여기는 **그림 밑에 붙는 이름표**라 성 안 자리 넷
   * (궁궐 「장수와 정사를 살핀다」)과 같은 결이라야 한 화면으로 읽힌다.
   * 두 문장 가족은 `buildingText.ts` 한 자리에 나란히 있다.
   *
   * **누르면 그 건물의 내부 화면으로 간다** (트랙 11h, 2026-09-08) — 안 지었어도
   * 간다, 그 화면 자신이 「아직 열리지 않았다」를 말한다(`BuildingScreen.tsx`).
   */
  return spots.map((s) => {
    const built = buildingLevel(profile, s.id) > 0;
    return {
      key: s.id,
      nameKey: s.nameKey,
      sub: built ? buildingDescText(s.id) : t('place.soon'),
      rect: s.rect,
      label: s.label,
      onClick: () => onPick(s.id),
    };
  });
}

/**
 * 도적떼가 살아 있는 동안 도시 이름 옆에 서는 단추 (GDD §5.11). 없으면 `null`.
 * `fighting`은 [지금 전투]를 누른 뒤 결과가 안 온 판이다(앱이 꺼졌다 등) — **[전투 재개]로 끊긴 자리에서
 * 이어 둔다**(2026-10-15 — 서버가 덧붙여 둔 수로 되살린다, `RaidBattleScreen`). 처음부터 다시 싸우는 것이
 * 아니라 되풀이가 안 된다. 남은 시간은 시작 + 60분까지이고, 넘기면 서버가 항복으로 정산한다.
 * 옛 [항복] 단추는 걷었다 — 항복은 판 안에서 할 수 있다.
 */
/** 메인의 병기 제작 단추 — 남은 시간은 `App.tsx`가 잰다(시계를 넣는 자리) */
export interface MainForge { status: 'crafting' | 'done'; remainingMs: number; onGo: () => void }

export interface MainRaid {
  status: 'pending' | 'fighting';
  /** `pending`이면 응전 마감까지, `fighting`이면 버려진 판으로 정산되기까지 */
  remainingMs: number;
  busy: boolean;
  /** [전투하기] · [전투 재개] — 앱이 상태를 보고 시작과 재개를 가른다 */
  onFight: () => void;
}

export function MainScreen({ profile, onChange, onGo, onBuilding, onRanking, onPass, onReset, onDeleteCity, initialView, lost = false, raid, forge, academy, war }: {
  profile: PlayerProfile;
  /** 서버가 고친 계정으로 갈아 끼운다 — 우편 받기 뒤 */
  onChange: (next: PlayerProfile) => void;
  /** 출정록 인장 */
  onPass: () => void;
  onGo: (place: PlaceId) => void;
  /** 산 너머 건물 넷 — 안 지었어도 간다, 그 화면 자신이 상태를 말한다 (트랙 11h) */
  onBuilding: (building: ExtBuildingId) => void;
  /** 「랭킹」 자리 — 궁궐 → 도시 관리를 거치지 않고 [도시 전적]으로 바로 간다 */
  onRanking: () => void;
  onReset: () => void;
  /** 테스트용 — 지금 도시를 지우고 도시 생성 화면으로 돌아간다 */
  onDeleteCity: () => void;
  /** 산 너머 건물에서 돌아왔을 때 — 성 안이 아니라 산 너머로 돌아간다 */
  initialView?: CityView | undefined;
  /** 이번 접속에서 싸움에 졌다 — 첫 패배면 내관이 위로한다(`main.defeat`) */
  lost?: boolean;
  raid?: MainRaid | null;
  /** 병기 제작 — 도적떼 단추 밑의 초록 두루마리 [병기구 제작 m:ss] / [제작 완료] (2026-11-23 기획자). 없으면 안 그린다 */
  forge?: MainForge | null;
  /** 태학 연구 — 도적떼와 대장간 사이의 옥색 두루마리 [태학 m:ss] / [연구 완료] (2026-12-13 기획자 — 대장간과 같은 걸음). 없으면 안 그린다 */
  academy?: MainForge | null;
  /** 받은 선전포고 — 알림 묶음 맨 위의 [선전포고 m:ss] 스티커, 누르면 병영 (2026-12-08 기획자). 없으면 안 그린다 */
  war?: { deadline: number; onGo: () => void } | null;
}): React.JSX.Element {
  useLang();
  const [band] = useState(currentBand);
  /** 성 안인가 산 너머인가. **화면을 새로 만들지 않는다** — 배경과 핫스팟만 갈린다 */
  const [view, setView] = useState<CityView>(initialView ?? 'core');
  /**
   * 성 안 ↔ 마을은 장면 전환(`CityPan`)을 지나 바뀐다 (2026-12-14 기획자) — 흐르는 동안 닿을 쪽과, 다 흐른 뒤 이어 할 일(알림 단추의 다음 걸음).
   * 화면(`setView`)은 다 흐른 뒤 그 층을 걷는 같은 렌더에서 바꾼다. 움직임 줄이기면 예전처럼 곧장.
   */
  const [pan, setPan] = useState<{ from: CityView; to: CityView; then: (() => void) | null } | null>(null);
  const turnTo = (to: CityView, then: (() => void) | null = null, from: CityView = at): void => {
    if (pan) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { setView(to); then?.(); return; }
    // 마을과 중원은 맞닿지 않는다 — 성 안을 지나간다
    if (from !== 'core' && to !== 'core') { setPan({ from, to: 'core', then: () => turnTo(to, then, 'core') }); return; }
    setPan({ from, to, then });
  };
  const panDone = (): void => {
    if (!pan) return;
    setView(pan.to);
    setPan(null);
    pan.then?.();
  };
  const [askLogout, setAskLogout] = useState(false);
  const [credits, setCredits] = useState(false);
  /*
   * 알림 단추(병영 · 농지 · 태학 · 대장간)를 누르면 한 걸음씩 데려간다 (2026-12-13 기획자):
   * ① 그 건물이 다른 쪽(성 안 / 산 너머)에 있으면 그쪽으로 돌리고 → ② 그 건물 자리가 두 번 반짝이고 →
   * ③ 평소처럼 누른 것과 같은 길(`onGo` · `onBuilding` — 들어가는 연출 `enterWithIntro`)로 들어간다
   */
  const [walking, setWalking] = useState<string | null>(null);
  const guideTimers = useRef<number[]>([]);
  useEffect(() => () => guideTimers.current.forEach((id) => clearTimeout(id)), []);
  const walkTo = (place: 'barracks' | ExtBuildingId): void => {
    if (walking || pan) return;
    const need: CityView = place === 'barracks' ? 'core' : 'ext';
    const later = (ms: number, f: () => void): void => { guideTimers.current.push(window.setTimeout(f, ms)); };
    /** 그 자리에 섰다 — 이름표가 다시 떠오를 틈(`lead`)을 두고 두 번 반짝인 뒤 들어간다 */
    const arrive = (lead: number): void => {
      later(lead, () => setWalking(place));
      later(lead + GUIDE_PULSE_MS, () => {
        setWalking(null);
        if (place === 'barracks') onGo('barracks'); else onBuilding(place);
      });
    };
    if (need !== at) turnTo(need, () => arrive(400)); else arrive(0);
  };
  const [mailOpen, setMailOpen] = useState(false);

  const extended = hasExtendedCity(profile);
  // 산 너머에 있었는데 마지막 건물이 사라지면(되접기·초기화) 빈 들판에 갇힌다
  const at: CityView = view === 'ext' && extended ? 'ext' : view === 'field' && jungwonOpen(profile) ? 'field' : 'core';
  // 안내의 선물 (2026-12-17 기획자) — 첫 증축의 자재 · 첫 강화의 S급 카드 · 첫 도적떼의 철조망. 메인에 오면 서버에 보내 달라고 하고 우편으로 온다.
  // 그 뒤의 말(`city.gift` · `level.gift` · `wire.gift`)이 우편함을 가리킨다. 철조망만 마을에서도 보낸다
  const due = guidesEnabled() && !nextTourStop(profile) ? guideGiftDue(profile, Date.now())?.kind ?? null : null;
  const giftFailed = useGuideGift(profile, onChange, at === 'core' || due === 'firstRaid' || (due !== null && CITY_TOUR_KINDS.includes(due)) ? due : null);
  // [마을로]는 첫 강화를 마친 뒤에 보인다 (2026-12-17 기획자). 선물을 못 보냈으면(서버가 안 닿는다) 감추지 않는다 — 길이 막힌다
  const held = guidesEnabled() && !giftFailed && townHeld(profile);

  const hotspots = at === 'ext'
    ? extHotspots(profile, onBuilding)
    : at === 'field' ? fieldHotspots() : cityHotspots(onGo, onRanking);
  const art = at === 'ext' ? { w: EXT_W, h: EXT_H } : at === 'field' ? { w: FIELD_W, h: FIELD_H } : { w: ART_W, h: ART_H };
  /* 황제를 옹립하면 성 안 그림이 **황궁 쪽으로 갈린다** (2026-09-04, pptx 59쪽).
     산 너머(`ext`)는 성 밖이라 안 갈린다 — 그림도 한 벌뿐이다. */
  const backdrop = at === 'ext' ? extBackdrop(band) : at === 'field' ? fieldBackdrop(band) : mainBackdrop(band, hasEmperor(profile));

  /*
   * 안내 내관 (2026-10-22, pptx 113~116쪽). 띄울 것은 `pendingGuide()`, 붙들기 · 「들었다」 적기는 `useGuide`가 한다.
   * 성 안 ↔ 산 너머를 오가면 비운다 — [마을로]를 누르라는 말을 산 너머에 들고 가지 않는다.
   */
  const [replayOpen, setReplayOpen] = useState(false);
  const [guidesOn] = useState(guidesEnabled);
  const tourStop = guidesOn && at === 'core' ? nextTourStop(profile) : null;
  // 둘러보기가 끝났으면 첫 증축의 길(2026-11-13) — 증축할 채비가 됐거나 첫 증축 뒤 아직 안 지었으면 궁궐 자리를 가리킨다(그 일을 할 때까지)
  // 도중에 만난 일(황제 · 아이템 · 컬렉션)의 길이 있으면 그쪽이 먼저다 — 가리킬 건물은 규칙이 하나로 정한다(`mainLead`, 2026-12-17)
  const lead = guidesOn && at === 'core' && !tourStop ? mainLead(profile) : null;
  // 중원에는 아직 안내가 없다
  const mainCue = at === 'field' ? null : guideCue(profile, 'main', { view: at });
  const tourHot = guidesOn && mainCue === 'farmHot' ? 'farm' : mainCue === 'forgeHot' ? 'forge' : mainCue === 'academyHot' ? 'academy' : tourStop ? TOUR_HOT[tourStop] : lead ? TOUR_HOT[lead] : null;
  // 둘러보는 동안은 **이끄는 건물 하나만** 눌린다 — 나머지는 어둡게 (2026-12-16 기획자). 인사를 듣기 전에도 궁궐이다
  const tourOnly = guidesOn && at === 'core' && tourActive(profile) ? TOUR_HOT[tourStop ?? 'palace'] : null;
  // [중원으로]는 급한 알림이 있어도 늘 선다 (2026-12-27 기획자) — 둘러보는 동안에만 감춘다
  const alerts = Boolean(raid || forge || academy || war);
  const fieldDoor = at === 'core' && jungwonOpen(profile) && !tourOnly;
  const targetArtOk = useTargetArt();
  const news = useDefenseNews();
  const guide = useGuide(
    profile, onChange,
    at === 'field' ? null : pendingGuide(profile, 'main', { view: at, extended: extended && !held, fieldGate: fieldDoor, lost, attacks: news.attacks }),
    at, { attacks: news }, news.open,
  );
  useCue(mainCue);

  return (
    <ScreenChrome
      backdrop={backdrop}
      className={(pan?.to ?? at) === 'field' ? 'scr-main scr-field' : 'scr-main'}
      account={currentSession()?.email ?? null}
      onLogout={() => setAskLogout(true)}
      headLeft={
        <button className="head-tool head-credits" data-action="creditsOpen" aria-label={t('title.credits')} title={t('title.credits')} onClick={() => setCredits(true)}>
          <span className="head-credits-glow" aria-hidden="true"><img src="icons/credits.png" alt="" /></span>
          <img src="icons/credits.png" alt="" />
        </button>
      }
      artOverlay={<>
        {pan && <CityPan key={`${pan.from}-${pan.to}`} from={pan.from} to={pan.to} band={band} emperor={hasEmperor(profile)} onDone={panDone} />}
        <svg
          className="city-hots"
          data-view={at}
          data-pan={pan ? '' : undefined}
          viewBox={`0 0 ${art.w} ${art.h}`}
          preserveAspectRatio="xMidYMid slice"
          aria-hidden="false"
        >
          {hotspots.map((spot) => (
            <g key={spot.key}>
              <rect
                className="city-hot"
                /* **스모크는 `data-*`로 건다** — 글자나 클래스로 잡으면 화풍이
                   바뀔 때 조용히 무력화된다(실제로 `.btn.ghost`가 그랬다) */
                data-place={spot.key}
                data-guide={walking === spot.key ? '1' : undefined}
                x={spot.rect.x}
                y={spot.rect.y}
                width={spot.rect.w}
                height={spot.rect.h}
                rx={18}
                role="button"
                tabIndex={tourOnly && tourOnly !== spot.key ? -1 : 0}
                aria-disabled={!spot.onClick || (tourOnly && tourOnly !== spot.key) ? true : undefined}
                aria-label={`${t(spot.nameKey)} — ${spot.sub}`}
                onClick={tourOnly && tourOnly !== spot.key ? undefined : spot.onClick}
                onKeyDown={(e) => { if (tourOnly && tourOnly !== spot.key) return; if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); spot.onClick?.(); } }}
              >
                <title>{t(spot.nameKey)}</title>
              </rect>
              {/* 호버 여부와 상관없이 늘 뜬다 — 모바일엔 호버가 없다(2026-08-25). */}
              {/* 이름이 길어 옆으로 넘치는 언어는 두 줄 — 위로 자라고 밑의 소개는 제자리(2026-11-18 기획자, `TWO_LINE_NAMES`) */}
              <text
                className="city-lbl"
                x={spot.label.x}
                y={spot.label.y}
                fontSize={36}
                textAnchor="middle"
                pointerEvents="none"
              >
                {nameLines(spot.key, t(spot.nameKey)).map((line, i, all) => (
                  <tspan key={i} x={spot.label.x} dy={i === 0 ? -(all.length - 1) * NAME_LINE_H : NAME_LINE_H}>{line}</tspan>
                ))}
              </text>
              {(spot.badge ?? 0) > 0 && (
                <g className="city-badge" data-field="badge" data-place-badge={spot.key} data-count={spot.badge} pointerEvents="none">
                  <circle cx={spot.label.x + 96} cy={spot.label.y - 34} r={22} />
                  <text x={spot.label.x + 96} y={spot.label.y - 26} fontSize={24} textAnchor="middle">{spot.badge}</text>
                </g>
              )}
              {/* 소개는 한 줄 글자 수(언어별 15·20자)를 넘으면 단어 단위로 줄을
                  나눈다 — 다국어에서 이웃 건물 위로 넘치거나 화면 밖으로 잘렸다 (`wrapLabel.ts`) */}
              <text
                className="city-lbl city-lbl-sub"
                x={spot.label.x}
                y={spot.label.y + 30}
                fontSize={23}
                textAnchor="middle"
                pointerEvents="none"
              >
                {wrapLabel(spot.sub, labelWrapWidth(currentLang())).map((line, i) => (
                  <tspan key={i} x={spot.label.x} dy={i === 0 ? 0 : 27}>{line}</tspan>
                ))}
              </text>
            </g>
          ))}

          {/* 둘러보는 동안의 잠금 — 이끄는 건물만 밝고 초록 테, 나머지는 어둡다. 이름표 · 그림 위를 덮되 누르기는 안 막는다(칸이 스스로 막는다) */}
          {tourOnly && hotspots.filter((h) => h.key === tourOnly).map(({ rect: r }) => {
            const box = { x: r.x, y: r.y, width: r.w, height: r.h, rx: 18 };
            return (
              <g key="lock" className="city-lock" data-tour-only={tourOnly} pointerEvents="none">
                <defs>
                  <filter id="city-lock-blur" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="16" /></filter>
                  <mask id="city-lock-mask" maskUnits="userSpaceOnUse" x={-2000} y={-2000} width={8000} height={8000}>
                    <rect x={-2000} y={-2000} width={8000} height={8000} fill="#fff" />
                    <rect {...box} fill="#000" filter="url(#city-lock-blur)" />
                  </mask>
                </defs>
                <rect x={-2000} y={-2000} width={8000} height={8000} fill="#0b0d10" fillOpacity={.58} mask="url(#city-lock-mask)" />
                <rect {...box} className="city-lock-ring" />
              </g>
            );
          })}
          {/* 둘러보기의 다음 곳 — 그 자리의 이름표 위에 가리킴 아이콘이 들썩인다(다녀오면 사라진다). 눌리지 않는 표지다 */}
          {tourHot && hotspots.filter((h) => h.key === tourHot).map((h) => (
            <g key="tour" className="guide-target" data-guide-target={mainCue === 'farmHot' ? 'raid-farm' : mainCue === 'forgeHot' ? 'next-forge' : mainCue === 'academyHot' ? 'next-academy' : tourStop ?? (guideQuest(profile) ? `quest-${guideQuest(profile)}` : `growth-${growthCue(profile)}`)} pointerEvents="none">
              {targetArtOk ? (
                // 그림은 세로로 긴 노리개(약 1:4)를 정사각 칸에 세운 것이다 — 130칸이면 폭이 30남짓, 술 끝이 이름 바로 위에 온다
                <image href="ui/guide-target.png" x={h.label.x - 65} y={h.label.y - 178} width={130} height={130} />
              ) : (
                <>
                  <circle cx={h.label.x} cy={h.label.y - 112} r={26} className="guide-target-ring" />
                  <path d={`M ${h.label.x - 16} ${h.label.y - 82} L ${h.label.x + 16} ${h.label.y - 82} L ${h.label.x} ${h.label.y - 58} Z`} className="guide-target-arrow" />
                </>
              )}
            </g>
          ))}
          {/*
            산 쪽 화살표 — 궁궐의 왼쪽, 병영의 위쪽 (기획자 지정 · pptx 58쪽).
            **추가 건물을 하나라도 지어야 보인다.** 산 너머에서는 같은 자리가
            돌아오는 문이 된다 — 자리를 옮기면 「어디로 돌아가지」가 남는다.
          */}
          {((extended && !held && at === 'core') || at === 'ext') && (
            <g
              className="city-gate"
              role="button"
              tabIndex={0}
              aria-label={t(at === 'ext' ? 'city.gate.back' : 'city.gate.go')}
              onClick={() => turnTo(at === 'ext' ? 'core' : 'ext')}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' && e.key !== ' ') return;
                e.preventDefault();
                turnTo(at === 'ext' ? 'core' : 'ext');
              }}
            >
              <rect
                className="city-hot"
                x={art.w * 0.06} y={art.h * 0.30} width={art.w * 0.26} height={art.h * 0.11}
                rx={18}
              >
                <title>{t(at === 'ext' ? 'city.gate.back' : 'city.gate.go')}</title>
              </rect>
              {/*
                가마와 교군꾼 — **한 장을 좌우로 뒤집어 두 방향에 쓴다** (2026-09-05 지정).
                그림 속 두 사람이 **왼쪽으로 걸어가므로** 성 안에서는 그대로(마을은
                왼쪽), 마을에서는 뒤집어(궁성은 오른쪽) 쓴다 — 뜻이 그림과 맞는다.
                뒤집기는 **제 가운데를 축으로** 한다(`translate → scale(-1) → translate`).
                그냥 `scale(-1 1)`만 걸면 SVG 원점을 축으로 뒤집혀 화면 밖으로 나간다.
                깜빡임(흐려졌다 진해졌다)은 삼각형이 쓰던 것을 그대로 물려받는다.
              */}
              <image
                className="city-arrow"
                href="ui/gate-move.png"
                x={art.w * 0.19 - GATE_W * art.w / 2}
                y={art.h * 0.295}
                width={GATE_W * art.w}
                height={GATE_W * art.w * GATE_RATIO}
                transform={at === 'ext'
                  ? `translate(${art.w * 0.38} 0) scale(-1 1)`
                  : undefined}
                pointerEvents="none"
              />
              <text
                className="city-lbl city-lbl-sub"
                x={art.w * 0.19} y={art.h * 0.395}
                fontSize={34}
                textAnchor="middle"
                pointerEvents="none"
              >{t(at === 'ext' ? 'city.gate.back' : 'city.gate.go')}</text>
            </g>
          )}
          {/* 중원에서 [궁성으로] — [중원으로]의 말 탄 장수를 뒤집어 쓴다 */}
          {at === 'field' && (
            <g
              className="field-gate"
              role="button"
              tabIndex={0}
              aria-label={t('city.gate.back')}
              onClick={() => turnTo('core')}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); turnTo('core'); } }}
            >
              <rect className="city-hot" x={FIELD_GATE.x - 90} y={FIELD_GATE.y - 8} width={180} height={FIELD_GATE.size + 48} rx={18}>
                <title>{t('city.gate.back')}</title>
              </rect>
              <image
                className="city-arrow"
                href="jungwon/gate.png"
                x={FIELD_GATE.x - FIELD_GATE.size / 2}
                y={FIELD_GATE.y}
                width={FIELD_GATE.size}
                height={FIELD_GATE.size}
                transform={`translate(${FIELD_GATE.x * 2} 0) scale(-1 1)`}
                pointerEvents="none"
              />
              <text className="city-lbl city-lbl-sub" x={FIELD_GATE.x} y={FIELD_GATE.y + FIELD_GATE.size + 32} fontSize={34} textAnchor="middle" pointerEvents="none">
                {t('city.gate.back')}
              </text>
            </g>
          )}
        </svg>
      </>}
    >
      <div className="city">
        <div className="city-head">
          <h1 className="title" data-field="cityName">{at === 'field' ? t('field.title') : profile.cityName}</h1>
          {/* 녹봉 인장 — 녹봉이 있는 동안 이름 옆에 「祿」 붉은 도장(2026-12-20, 상세제안 §9). 전투력은 안 바뀐다 — 꾸미기 */}
          {at !== 'field' && stipendActive(profile, Date.now()) && (
            <span className="city-stipend" data-field="stipendSeal" title={t('main.stipend', { n: stipendDaysLeft(profile, Date.now()) })}
              aria-label={t('main.stipend', { n: stipendDaysLeft(profile, Date.now()) })}>祿</span>
          )}
          {/* 이름 바로 오른쪽 — [이름 변경] 둥근 배지(2026-11-19 기획자, 궁궐 현황판에서 옮겼다) */}
          {at !== 'field' && <CityRenameButton profile={profile} onChange={onChange} />}
        </div>
        {at !== 'field' && <PassSeal profile={profile} onOpen={onPass} />}
        {/* 통계 2 × 2와 [토벌]이 한 줄 — 단추는 줄 오른쪽 끝, 도시 Lv 줄에 높이를 맞춘다 (2026-11-20 기획자 — 옛 자리는 이름 오른쪽).
            금빛 두루마리이고, 전투가 걸려 있으면(`fighting`) 같은 판의 [전투 재개]다 */}
        <div className="city-row" data-view={at}>
          {at !== 'field' && <div className="stats">
            {/* 좁은 이름표는 아이콘이 대신한다(이름은 올리면). 2 × 2 — 위 줄 도시 Lv · 도시(등급) 점수, 아래 줄 장수 · 군량.
                장수는 도시 Lv 밑, 군량은 점수 밑으로 열을 맞춘다(2026-11-18 기획자) */}
            <span className="stat" data-field="cityLevel"><i><GameIcon name="tab-city" label={t('main.cityLevel')} /></i><b>Lv{profile.cityLevel}</b></span>
            <span className="stat" data-field="gradeScore"><i><GameIcon name="grade-score" label={t('main.gradeScore')} /></i><b>{gradeScore(profile)}</b></span>
            <span className="stat" data-field="officers"><i><GameIcon name="tab-officer" label={t('main.officers')} /></i><b>{poolUsed(profile)}/{poolCap(profile)}</b></span>
            <span className="stat" data-field="grain"><i><GameIcon name="res-grain" label={t('main.grain')} /></i><b>{profile.grain}</b></span>
          </div>}
          {alerts && (
          <div className="city-alerts">
          {/* 이름은 장소 이름이다 — 병영 · 농지 · 태학 · 대장간 (2026-12-13 기획자). 누르면 `walkTo`가 한 걸음씩 데려간다 */}
          {war && <WarSticker deadline={war.deadline} onGo={() => walkTo('barracks')} />}
          {raid && (
            <div className="city-raid" data-field="raid" data-raid={raid.status}>
              {raid.status === 'pending' ? (
                <button className="city-raid-btn" data-action="raidFight" disabled={raid.busy} onClick={() => walkTo('farm')}>
                  <span className="lbl">{t('place.farm')}</span>
                  <span className="sub" data-field="raidLeft">{formatCountdown(raid.remainingMs)}</span>
                </button>
              ) : (
                <button className="city-raid-btn" data-action="raidResume" disabled={raid.busy} onClick={raid.onFight}
                  title={t('raid.status.fighting', { n: profile.raid?.bandits ?? 0 })}>
                  {/* 끊긴 도적떼 전투 — 농지를 거치지 않고 그 판으로 곧장 이어 간다 */}
                  <span className="lbl">{t('place.farm')}</span>
                  <span className="sub" data-field="raidLeft">{formatCountdown(raid.remainingMs)}</span>
                </button>
              )}
            </div>
          )}
          {/* 태학 연구 — 도적떼 밑 · 대장간 위 (2026-12-13 기획자 — 겹치면 도적단 · 태학 · 대장간 순). 대장간 단추와 같은 옥색 두루마리 */}
          {academy && (
            <button className="city-forge-btn city-academy-btn" data-field="academyTimer" data-academy={academy.status}
              data-action={academy.status === 'done' ? 'academyGo' : 'academyTimer'} onClick={() => walkTo('academy')}>
              <span className="lbl">{t('place.academy')}</span>
              {academy.status === 'crafting'
                ? <span className="sub" data-field="academyLeft">{formatCountdown(academy.remainingMs)}</span>
                : <span className="sub" data-field="academyDone">{t('academy.notice.title')}</span>}
            </button>
          )}
          {/* 병기 제작 — 도적떼 밑(둘이 함께면 도적떼가 위). 다 되면 [제작 완료] — 누르면 대장간으로 가 축하를 본다 */}
          {forge && (
            <button className="city-forge-btn" data-field="forgeTimer" data-forge={forge.status}
              data-action={forge.status === 'done' ? 'forgeGo' : 'forgeTimer'} onClick={() => walkTo('forge')}>
              <span className="lbl">{t('place.forge')}</span>
              {forge.status === 'crafting'
                ? <span className="sub" data-field="forgeLeft">{formatCountdown(forge.remainingMs)}</span>
                : <span className="sub" data-field="forgeDone">{t('forge.done.title')}</span>}
            </button>
          )}
          </div>
          )}
        </div>
      </div>

      {/* 핫스팟(클릭 영역 + 이름표)은 위 `artOverlay`(그림과 함께 흔들리는 층)에
          있다 — 여기는 그 자리를 비워 두는 빈 칸이다(도시 정보와 하단 버튼 사이 간격). */}
      <div className="city-map" />

      <footer className="foot">
        {/* [로그아웃]은 환경설정으로 옮겼다(2026-11-18 기획자) — 확인 팝업은 그대로 여기서 띄운다 */}
        {/* 시험용 — 배포 화면에는 안 그린다 (2026-10-16 기획자 확정). 서버 쪽 삭제 경로는 그대로다 */}
        {import.meta.env.DEV && at !== 'field' && (
          <button
            className="btn ghost sm"
            onClick={() => {
              if (window.confirm(t('main.deleteCityConfirm'))) {
                void onDeleteCity();
              }
            }}
          >{t('main.deleteCity')}</button>
        )}
      </footer>
      {/* [중원으로] — 안내하는 사람이 서는 오른쪽 아래. 사람이 서면 CSS가 감춘다(첫 소개는 사람이 왼쪽에 선다) (2026-12-27 기획자) */}
      {fieldDoor && !pan && (
        <button className="field-gate field-door" data-action="jungwonGo" onClick={() => turnTo('field')}>
          <img className="city-arrow" src="jungwon/gate.png" alt="" />
          <span className="lbl">{t('field.gate.go')}</span>
        </button>
      )}
      {credits && <CreditsLayer onClose={() => setCredits(false)} />}
      {/* 로그아웃 확인 — 예전엔 브라우저 `window.confirm()`(디자인이 하나도 안 걸린 흰 창)이었다.
          다른 확인 팝업과 같은 먹빛 나무판이다 (2026-10-16 기획자 지정) */}
      {askLogout && (
        <div className="modal-back" data-modal="logout" onClick={() => setAskLogout(false)}>
          <div className="modal mod-plank cty-modal logout-modal" onClick={(e) => e.stopPropagation()}>
            <p className="modal-ttl">{t('main.logout')}</p>
            <p className="row" data-field="warn">{t('main.logoutConfirm')}</p>
            <div className="cty-acts">
              <button
                className="btn primary wide"
                data-action="logoutConfirm"
                onClick={() => { signOut(); clearCache(); onReset(); }}
              >
                {t('main.logout')}
              </button>
              <button className="btn wide" data-action="logoutCancel" onClick={() => setAskLogout(false)}>
                {t('city.rename.cancel')}
              </button>
            </div>
          </div>
        </div>
      )}
      {guide.node}
    </ScreenChrome>
  );
}

/**
 * **대장간 완성 부름** (2026-11-22 기획자 · 2026-11-23 — 메인만이 아니라 **어느 화면에서든**. `App.tsx`가 전투 · 대장간 밖의 화면에 세운다) — 병기 제작이 끝났는데 아직 대장간에서 축하를 못 봤으면, 메인(성 안이든 산 너머든)에서
 * 대장장이가 오른쪽 아래로 나와 「제작이 완료되었습니다. 대장간으로 와 주세요.」라고 **자루마다 한 번** 부른다.
 * 메인에 있는 동안 끝나도 부른다 — 정산은 `App.tsx`가 끝나는 순간에 하고, 그때 `forge.notice`가 차서 여기 잡힌다.
 * 「불렀다」는 말풍선이 펴지는 순간 적는다(`forgeSeen.ts` — 화면 편의값이라 `localStorage`). 대장간에서 축하를 보면 아예 안 부른다.
 * 도적떼 · 연구 완료 팝업이 떠 있으면 걷힐 때까지 기다린다(`waitPopups`).
 */
export function ForgeCall({ profile }: { profile: PlayerProfile }): React.JSX.Element | null {
  const [, bump] = useState(0);
  const [calling, setCalling] = useState<string[] | null>(null);
  const pending = forgeCallKeys(profile);
  const sig = pending.join('|');
  useEffect(() => {
    if (!calling && pending.length > 0) setCalling(pending);
  }, [sig, calling]);
  if (!calling) return null;
  return (
    <Steward
      key={calling.join('|')}
      tier={guideTierOf(profile)}
      speaker="blacksmith"
      say="forgeReady"
      waitPopups
      lines={[{ text: t('forge.readyNotice') }]}
      delayMs={700}
      onRead={() => markForgeCalled(calling)}
      onDone={() => { setCalling(null); bump((n) => n + 1); }}
    />
  );
}

/**
 * **태학 완성 부름** (2026-12-13 기획자 — 대장간과 같은 걸음). 책략 연구가 끝났는데 아직 태학에서 축하를 못 봤으면,
 * 태학 밖의 화면에서 학사가 오른쪽 아래로 나와 「책략 연구가 완료되었습니다. 태학으로 와주세요.」라고 **연구마다 한 번** 부른다.
 * 축하(7초)는 태학에 들어갔을 때 뜬다(`AcademyScreen`). 대장장이가 부르는 중이면 그 말이 걷힐 때까지 기다린다(`waitPopups`).
 */
export function AcademyCall({ profile }: { profile: PlayerProfile }): React.JSX.Element | null {
  const [, bump] = useState(0);
  const [calling, setCalling] = useState<string[] | null>(null);
  const pending = academyCallKeys(profile);
  const sig = pending.join('|');
  useEffect(() => {
    if (!calling && pending.length > 0) setCalling(pending);
  }, [sig, calling]);
  if (!calling) return null;
  return (
    <Steward
      key={calling.join('|')}
      tier={guideTierOf(profile)}
      speaker="school"
      say="academyReady"
      waitPopups
      lines={[{ text: t('academy.readyNotice') }]}
      delayMs={700}
      onRead={() => markAcademyCalled(calling)}
      onDone={() => { setCalling(null); bump((n) => n + 1); }}
    />
  );
}

