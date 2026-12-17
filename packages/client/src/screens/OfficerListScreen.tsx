/**
 * 장수 일람 (pptx 37·38쪽)
 *
 * 37쪽 원문 — 「처음엔 목록 형식으로 제공 / 장수 검색, 가나다순, 무력/지력/통솔력
 * sorting 지원 / 클래스, 성명, [무력, 지력, 통솔력], 레벨, [레벨업 Flag]」.
 *
 * ────────────────────────────────────────────────────────────────
 * 화면은 고르기만 하고 **판정도 정렬도 하지 않는다**
 * ────────────────────────────────────────────────────────────────
 *
 * 줄 만들기·검색·정렬·요약은 전부 `@samchess/meta`의 `officers.ts`에 있다.
 * 화면이 `카드 >= 필요분`을 다시 적으면 규칙이 바뀌었을 때 **배지만** 조용히
 * 어긋나고, 「가나다순」이 진짜 사전 순인지는 스크린샷으로 확인할 수 없다.
 * 전투 UI가 `validate()`에 묻는 것과 같은 결이다.
 *
 * **궁궐·병영·랭킹과 같은 틀을 쓴다**(`ScreenChrome` + `.place-bar`/`.place-body`/
 * `.place-panel`, 2026-09-02). 예전엔 이 화면부터 [레벨/스킬 관리]·[전적 관리]까지
 * 넷이 `PlaceScreen`·`CityScreen`·`RankingScreen`과 다른 화풍(제목 헤더도 기어도
 * 없는 `.scr-dim` 평면 판)이었다 — 같은 궁궐 갈래인데 문 하나 넘었다고 틀이
 * 바뀌면 「고장인가」로 읽힌다. 안의 표·배지 클래스(`.ofc-row`·`.ofc-tally` 등)는
 * 스모크(`tools/smoke_meta.ts`)가 그대로 잡고 있어 이름을 바꾸지 않는다 — 바뀌는
 * 것은 두르는 틀뿐이다.
 *
 * ────────────────────────────────────────────────────────────────
 * 검색·정렬·표도 랭킹과 같은 화풍이다 (2026-09-02)
 * ────────────────────────────────────────────────────────────────
 *
 * 정렬은 **열 머리를 눌러** 한다(2026-11-19 기획자 — `SortHead`). 이름 · 카드 · 무력 · 지력 · 통솔 머리를 누르면
 * 초록 네온(자연스러운 순서) → 주홍 네온(반대)으로 번갈아 든다. 옛 [정렬 필터] 팝업(`SortMenu`)과 지금 기준 나무판은 걷었다.
 *
 * **검색창은 랭킹의 `SearchBar`를 그대로 가져오지 않는다** — 랭킹은 검색이
 * 서버 왕복이라 [검색] 버튼(또는 Enter)을 눌러야 나가지만, 여기는 이미 받은
 * 로스터를 로컬에서 거르는 것이라 **타이핑마다 즉시** 걸러진다(`onChange`).
 * 그림만(`.rk-search.field`의 두루마리 테두리) 빌리고 버튼은 없다 — 값싼 필터에
 * 굳이 제출 단계를 넣으면 오히려 느려 보인다.
 *
 * 표(`.ofc-row`/`.ofc-thead`)는 **그리드 구조를 그대로 두고 색만** 장부 패널
 * 화풍으로 입힌다(`.scr-officers`로 좁힌 CSS, `style.css` 참조) — 랭킹의 `.rk-row`가
 * flex인 것과 다르지만, 열 폭이 이미 고정된 다섯 칸(이름 · 카드 · 삼능력)이라
 * flex로 다시 짤 이유가 없다.
 *
 * ────────────────────────────────────────────────────────────────
 * 열 명씩 쪽 나누기 · 요약 아이콘 · 「보기」 카드 (2026-09-02)
 * ────────────────────────────────────────────────────────────────
 *
 * **쪽은 검색·정렬이 바뀌면 첫 쪽으로 돌아간다** — 3쪽에서 검색어를 지웠는데
 * 줄이 두 쪽뿐이면 빈 화면만 남는다. 쪽 번호는 화면 상태일 뿐 `rows`에서
 * 파생되므로 `useEffect`로 **결과가 바뀔 때만** 되돌린다(검색·정렬 자체가
 * 바뀐 게 아니라 같은 검색으로 프로필만 갱신됐을 때는 있던 쪽에 둔다 —
 * 안 그러면 레벨업하고 돌아왔을 때 늘 1쪽으로 튕긴다).
 *
 * 요약 줄의 「[E]: N [S]: 1」 같은 대괄호 표기를 표 안의 등급 배지(`.gr`)와
 * **같은 그림**으로 바꿨다 — 다른 배지를 새로 그리면 「같은 등급인데 표와
 * 요약이 다른 색」이 된다(CLAUDE.md의 등급 색 단일 출처 규칙과 같은 이유).
 * 황제(`E`)는 셀 수 있는 값이 아니라 있고 없음이라 배지를 흐리게/또렷하게
 * 만으로 나타낸다 — 숫자를 붙이면 「E: 1」이 「황제 1명」처럼 읽힌다.
 *
 * 「보기」는 **랭킹의 장수 카드를 그대로 띄운다**(`OfficerCardModal`,
 * `RankingCommon.tsx`) — 다른 화면을 새로 그리지 않는다. 카드가 받는
 * `OfficerRankRow`는 랭킹의 「내 장수」 구역이 쓰던 `officerRankRows(profile,
 * 'all')`를 그대로 부른다(모드를 안 주면 3v3·5v5를 합친 통산이다) — 장수
 * 일람은 모드를 안 가르므로 딱 맞는다.
 *
 * **[장수 정보] 단추는 지웠다**(2026-09-02, 두 번째 지정) — 이 카드가 이미
 * [장수 정보](`OfficerDetailScreen`)와 같은 내용(그림·능력치·책략·인물 소개)을
 * 보여주므로, 눌러도 「똑같은 정보를 담은 디자인 없는 화면」만 또 뜨는 걸음이었다.
 * 대신 카드 안에서 바로 [레벨/스킬 관리]·[전적 보기]로 간다 — 관리 화면은
 * 여전히 있지만(둘의 「뒤로」가 여전히 거기로 온다), 이 카드에서 곧장 그리로
 * 갈 이유가 없어졌다. [레벨/스킬 관리]는 왼쪽에 이름, 오른쪽(`.sub`)에 보유
 * 카드 수 — `cardsToLevelUp()`이 단일 출처다(`OfficerDetailScreen`의 같은
 * 자리와 같은 규칙).
 *
 * 카드를 열 때 나던 종이 소리(`paper`)는 2026-12-15에 걷었다(기획자) — 보통 단추와 같은 클릭음만 난다.
 *
 * [정렬 필터] **왼쪽에 지금 기준을 나무판으로 늘 띄운다**(2026-09-02, 네 번째
 * 지정) — 팝업을 열지 않고도 지금 무엇으로 정렬 중인지 보이게 한다. 누르는
 * 자리가 아니라 **보여만 주는 자리**라 `<button>`이 아니라 `<span>`이고
 * `data-action`도 없다 — 눌리는 줄 알고 눌러도 아무 일이 없으면 「고장인가」가
 * 남는다(CLAUDE.md와 같은 결).
 *
 * ────────────────────────────────────────────────────────────────
 * [레벨/스킬 관리]는 더 이상 전면 화면으로 안 넘어간다 (2026-09-02, 다섯 번째 지정)
 * ────────────────────────────────────────────────────────────────
 *
 * 카드(`OfficerCardModal`)의 [레벨/스킬 관리]가 예전엔 `onLevels(officer)`로
 * 전면 화면(`LevelUpScreen`)을 열었다 — 그 화면이 카드와 같은 정보(그림·능력치·
 * 책략)를 다시 보여줄 뿐이었다. 이제 카드 위에 `LevelUpPanel`을 겹쳐 띄운다.
 *
 * **장수 상세는 `OfficerDetailModal`(`OfficerDetail.tsx`) 하나다** (2026-11-19 기획자) — 궁궐 · 병영 · 대장간이 같은 화면을 본다.
 * [아이템] · [레벨/스킬 관리] · [뒤로 가기]. 예전의 [전적 보기](기물 · 모드별 전적 판 `RecordsPanel`)는 걷었다 —
 * 장수 전적은 카드 맨 윗줄의 출전 · 승 · 무 · 패 · 격파뿐이다.
 */

import { PlaceBar } from './PlaceBar.tsx';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { OfficerId } from '@samchess/rules';
import {
  canLevelUp, guardsOf, heldItemOf, gradeTally, guideQuest, guideSeen, lessonOfficer, researchLesson, isHealing, isInjured, officerDuty, officerRows, poolCap, poolUsed, slotOf, statsOf,
} from '@samchess/meta';
import { itemImage, itemName } from './itemText.ts';
import type { OfficerRow, PlayerProfile } from '@samchess/meta';
import { SortHead, useColumnSort } from './SortHead.tsx';
import { guidesEnabled } from './guideScript.ts';
import { currentSession } from '../meta/auth.ts';
import { placeBackdrop } from './backdrop.ts';
import { Pager } from './PagerButton.tsx';
import { useSteadyPage } from './useSteadyPage.ts';
import { stripBackArrow } from './RankingCommon.tsx';
import type { CardAction } from './RankingCommon.tsx';
import { OfficerDetailModal } from './OfficerDetail.tsx';
import { ScreenChrome } from './ScreenChrome.tsx';
import { GameIcon, HealthIcon } from './GameIcon.tsx';
import { gameIconUrl } from '../ui/gameIcon.ts';
import { PageArrow } from './PageArrow.tsx';
import { playSfx } from '../audio/sfx.ts';
import { t } from '../i18n/index.ts';
import { useLang } from '../i18n/useLang.ts';
import { pickEquipName, pickOfficerNameById } from '../i18n/story.ts';
import { GlowGrade } from './GlowGrade.tsx';
import { LevelBadge } from './LevelBadge.tsx';
import { useFitText } from './useFitText.ts';

/**
 * 정렬하는 열 — 머리를 눌러 고른다(`SortHead`, 2026-11-19 기획자). 초록이 자연스러운 순서다: 이름은 가나다(알파벳)순,
 * 카드 · 삼능력은 큰 것이 위. 같으면 이름순. 이름은 **화면에 보이는 이름**(지금 언어)으로 견준다
 */
type OfficerCol = 'name' | 'cards' | 'might' | 'intellect' | 'leadership' | 'hp' | 'mp' | 'at' | 'duty';
/** 줄 + 지금 레벨의 HP · MP · AT(`statsOf` — 성장치 열을 보는 고르기 팝업이 쓴다, 2026-11-25 초심의 서) */
type ListRow = OfficerRow & { hp: number; mp: number; at: number; /** 소속 차례 — 공격대 0 · 수성군 1 · 파수꾼 2 · 없음 3 */ duty: number };
/** 소속 열의 초록 순서 — 공격대 > 수성군 > 파수꾼 > 소속 없음 (2026-12-03 기획자). 주홍은 그 반대 */
const DUTY_ORDER = { attack: 0, defense: 1, guard: 2 } as const;
/** 성장치 열 — HP · MP · AT. 머리는 레벨업 판과 같은 금테 메달, 이름(`title`)은 언어와 무관한 약자 */
const GROWTH_COLS = [
  ['hp', 'icons/stat/stat-hp-badge.png', 'HP'],
  ['mp', 'icons/stat/stat-mp-badge.png', 'MP'],
  ['at', 'icons/stat/stat-at-badge.png', 'AT'],
] as const;
const STAT_COLS = [
  ['might', 'officers.sort.might'],
  ['intellect', 'officers.sort.intellect'],
  ['leadership', 'officers.sort.leadership'],
] as const;

function sortOfficers(rows: readonly ListRow[], key: OfficerCol, flip: boolean, lang: string): ListRow[] {
  const collator = new Intl.Collator(lang.replace('_', '-'));
  const nameOf = (r: ListRow): string => pickOfficerNameById(r.officer, r.name);
  const byName = (a: ListRow, b: ListRow): number => collator.compare(nameOf(a), nameOf(b));
  const natural = key === 'name' ? byName
    : key === 'duty' ? (a: ListRow, b: ListRow): number => a.duty - b.duty || byName(a, b)
      : (a: ListRow, b: ListRow): number => b[key] - a[key] || byName(a, b);
  return [...rows].sort(flip ? (a, b) => natural(b, a) : natural);
}

/** 이름 찾기 — 화면에 보이는 이름(지금 언어)과 한국어 이름 둘 다 본다 */
function searchOfficers(rows: readonly ListRow[], query: string): ListRow[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...rows];
  return rows.filter((r) => r.name.toLowerCase().includes(q) || pickOfficerNameById(r.officer, r.name).toLowerCase().includes(q));
}

/** 한 쪽에 열 명 (요청 지정). 대장간 지급 팝업은 판이 좁아 **여덟**이다
    (2026-09-11 지정) — 값을 화면마다 다시 적지 않고 여기서 갈라 둔다. */
const PAGE_SIZE = 6;   // 2026-11-27 기획자 — 여덟에서 여섯으로(상단 판 · 중단 판으로 나누며 사이 여백을 둔다. 그 전 11-19에 열에서 여덟)
const PICK_PAGE_SIZE = 8;

/**
 * ────────────────────────────────────────────────────────────────
 * 목록 **알맹이**는 화면 틀에서 떼어 놨다 (2026-09-11)
 * ────────────────────────────────────────────────────────────────
 *
 * 검색·정렬·표·쪽 나누기·요약, 그리고 그 위에 겹쳐 뜨는 카드·레벨업·전적 판까지
 * 전부 이 컴포넌트 하나다. 두르는 것(`ScreenChrome` + `.place-bar`)만 밖에 있다 —
 * 궁궐에서 들어오면 **전면 화면**(`OfficerListScreen`)이고, 대장간의 지급에서는
 * **팝업**(`OfficerPickModal`)이다. 같은 알맹이를 두 틀에 끼우는 것이라 검색·정렬을
 * 두 벌 짜지 않는다.
 *
 * `equipPick`이 있으면 대장간 지급 관리가 빌려 쓰는 것이다(pptx 63쪽 — 「궁궐에서
 * 장수 일람을 클릭했을 때 장수 명단, 맨 오른쪽에 [병기] 열만 추가해서 표기」).
 * 그 모드에서는 [병기] 열과 [선택] 버튼이 붙는다.
 */
/** 고르기 모드 — `blocked`가 이유를 돌려주는 장수는 흐리고 못 고른다(농지 파수꾼: 부대 편성 중).
    목록에서 빼지 않는 것은 「그 장수가 어디 갔지」가 남아서다. 카드는 그대로 열린다 */
interface PickMode {
  onPick: (officer: OfficerId) => void;
  blocked?: (officer: OfficerId) => string | null;
  /**
   * **목록에 올릴 장수만** (2026-09-24, 장터 — pptx 80·88쪽). `blocked`와 뜻이 다르다 —
   * 그쪽은 「있는데 지금은 못 고른다」(흐리게 남긴다), 이쪽은 「이 일에는 처음부터 해당이
   * 없다」(카드가 모자란 장수를 카드 정리에 띄우지 않는다)
   */
  only?: (officer: OfficerId) => boolean;
  /**
   * 삼능력(무·지·통) 대신 **상태(건강/부상)** 한 칸을 싣고 남는 폭을 [병기]에 준다 (2026-09-24,
   * 장터 아이템 지급 — 기획자 지정). 아이템을 줄 장수를 고를 때 보는 것은 능력치가 아니라
   * 「지금 싸울 수 있나」와 「이미 뭘 들었나」다
   */
  health?: boolean;
  /**
   * 상태 칸 오른쪽에 **무력 · 지력 · 통솔** 세 칸(머리를 눌러 정렬)을 되살리고 [병기] 칸을 걷는다 (2026-12-14 기획자, 장터 요양) —
   * 요양할 장수를 고를 때는 「누구를 먼저 낫게 할까」라 능력치가 본다. `health`와 함께 쓴다
   */
  healthStats?: boolean;
  /**
   * **줄을 누르면 바로 고른다** (2026-10-22, 부대 편성 — 기획자 지정). 체크 칸 · [선택하기]가 없고
   * 장수 카드도 안 열린다. 카드를 보면서 고르게 하려던 것이었는데, 고르려고 자연히 줄을 눌러
   * 카드만 열렸다. 값이 나가거나 병기를 벗기는 고르기(대장간 · 장터)는 그대로 두 번 누른다
   */
  direct?: boolean;
  /**
   * **줄을 누르면 뜨는 카드에서 고른다** (2026-11-16, 농지 보초병 — 기획자 지정). 카드 아래 단추가
   * [레벨/스킬 관리] · [전적 보기] 대신 [선택하기] · [뒤로 가기]이고, [선택하기]가 곧 `onPick`이다.
   * 못 고르는 장수(`blocked`)는 줄째로 눌리지 않는다 — 카드도 안 열린다
   */
  cardPick?: boolean;
  /** 카드의 [선택하기]에 초록 네온 — 부대 편집 → 대원 지정 (2026-12-02 기획자) */
  selectGlow?: boolean;
  /** 카드의 [선택하기]를 [강화] 자리에 둔다(`CardAction.inLevelsSlot`) — 농지 보초병 고르기 (2026-11-27 기획자) */
  cardPickInLevels?: boolean;
  /**
   * 카드의 한 수를 장수마다 정한다 — 대장간 지급의 옥색 [지급하기](2026-11-27 기획자).
   * 있으면 `cardPick`처럼 줄을 누르면 카드가 열리고 목록 맨 아래 [선택하기]는 없다. `null`이면 단추 없음
   */
  cardAction?: (officer: OfficerId) => CardAction | null;
  /**
   * **성장치를 보고 고른다** (2026-11-25 기획자, 장터 초심의 서) — 열이 카드 수 · HP · MP · AT(전부 정렬)이고 병기 · 선택 칸이 없다.
   * 줄을 누르면 바로 고르고(`direct`처럼 — 확인은 부르는 쪽이 묻는다), 목록 맨 아래 [선택하기] 자리에 [뒤로 가기]가 선다
   */
  growth?: boolean;
  /** 이 장수가 있는 쪽부터 연다 — 농지의 첫 보초병(안내가 그 줄을 가리킨다, 2026-12-17) */
  lead?: OfficerId | null;
}

/**
 * 표 머리 글자 하나 — 칸이 좁아 번역이 넘치면 **잘리지 않고 글자를 줄여** 들어간다(2026-10-15).
 * 몽골어 「Зэрэглэл」이 등급 칸(1.9rem)에서 「Зэр…」로 잘렸다. 칸을 넓히면 이름 칸이 좁아진다(위 열 순서 주석).
 */
function FitHead({ className, label }: { className: string; label: string }) {
  const ref = useFitText<HTMLSpanElement>(label);
  return <span ref={ref} className={className} title={label}>{label}</span>;
}

/**
 * 소속 — 공격대 · 수비대 · 농지 아이콘(병영의 단 머리 그림 · 농지 건물), 어디에도 없으면 「−」(무소속) (2026-11-28 기획자).
 * 여럿이면 조금씩 겹쳐 놓는다 — 칸 폭을 덜 먹는다. 공격대 · 수비대는 모드(3v3 · 5v5)와 무관하게 하나로 센다
 */
function AffilIcons({ profile, officer }: { profile: PlayerProfile; officer: OfficerId }): React.JSX.Element {
  const inRole = (role: 'attack' | 'defense'): boolean =>
    (profile.squads ?? []).some((s) => slotOf(s.id)?.role === role && s.picks.some((p) => p.officer === officer));
  const marks = [
    inRole('attack') && { key: 'attack', src: 'icons/battle.png', label: t('barracks.squad.attack') },
    inRole('defense') && { key: 'defense', src: 'icons/tutorial/next.png', label: t('barracks.squad.defense') },
    guardsOf(profile).some((g) => g.officer === officer) && { key: 'farm', src: 'icons/city/bld-farm.png', label: t('place.farm') },
  ].filter((m): m is { key: string; src: string; label: string } => !!m);
  return (
    <span className="c-af" data-field="affil" data-affil={marks.map((m) => m.key).join(',') || 'none'}
      title={marks.length ? marks.map((m) => m.label).join(' · ') : t('officers.affil.none')}>
      {marks.length
        ? marks.map((m) => <img key={m.key} className="ofc-af-ic" src={m.src} alt={m.label} draggable={false} />)
        : <span className="ofc-none">−</span>}
    </span>
  );
}

/**
 * 소속 하나 — 공격대 · 수성군 · 파수꾼(농지) 아이콘, 없으면 「−」 (2026-12-03 기획자, 부대 편집의 장수 고르기). 한 장수는 한 곳에만 선다(`officerDuty`).
 * 아이콘은 병영의 부대 메달 · 소속 변경 팝업과 같다
 */
/**
 * 소속 칸 — 저장된 소속(`officerDuty`)과 **편집 중인 초안의 소속**(`draft`) 둘을 본다 (2026-12-03 기획자). 초안에서 정했지만 아직 저장 안 한
 * 소속은 그 아이콘을 흑백으로(`data-pending`) — 「아직 저장 전」. 저장된 소속과 같으면 그대로 컬러다
 */
type Duty = 'attack' | 'defense' | 'guard';
function dutyOf(profile: PlayerProfile, officer: OfficerId, draft?: (officer: OfficerId) => Duty | null): { duty: Duty | null; pending: boolean } {
  const saved = officerDuty(profile, officer);
  const pend = draft?.(officer) ?? null;
  return pend && pend !== saved ? { duty: pend, pending: true } : { duty: saved, pending: false };
}
function DutyIcon({ profile, officer, draft }: { profile: PlayerProfile; officer: OfficerId; draft?: (officer: OfficerId) => Duty | null }): React.JSX.Element {
  const { duty, pending } = dutyOf(profile, officer, draft);
  return (
    <span className="c-eq c-duty" data-field="duty" data-duty={duty ?? 'none'} data-pending={pending ? '1' : undefined}>
      {duty === 'attack' ? <GameIcon name="mode-attack-badge" label={t('squad.role.attack')} />
        : duty === 'defense' ? <GameIcon name="tut-next" label={t('barracks.squad.defense')} />
          : duty === 'guard' ? <GameIcon name="bld-farm" label={t('place.farm')} />
            : <span className="ofc-none">−</span>}
    </span>
  );
}

function OfficerListPanel({ profile, onChange, equipPick, chrome, openOfficer, onBack }: {
  profile: PlayerProfile;
  /** 전면 화면의 바닥 [뒤로 가기] — 팝업 모드(`chrome`)는 [X]가 닫는다 */
  onBack?: () => void;
  onChange: (p: PlayerProfile) => void;
  /** 들어오자마자 이 장수의 카드를 연다 — 그 장수가 있는 쪽에서 (2026-09-25, 장터 초심의 서) */
  openOfficer?: OfficerId;
  /** 고르기 모드 — 대장간 지급(63쪽)과 부대 편성(68·71쪽)이 함께 쓴다 (2026-09-17).
      무엇을 위해 고르는지는 팝업 제목(`chrome.title`)이 말하고, 알맹이는 모른다. */
  equipPick?: PickMode;
  /**
   * 있으면 **팝업 모드**다(2026-09-11 지정) — 제목과 [X]가 화면 위쪽이 아니라
   * **장부 판 안 첫 줄**에 들고, 검색·정렬도 판 밖이 아니라 그 바로 아래
   * 줄에 2:1:1로 든다. 장수 수 요약(`.ofc-tally`)은 안 그린다 — 병기를 줄
   * 장수를 고르는 자리에서 「S급 몇 명」은 고를 때 안 쓰는 값이다.
   */
  chrome?: {
    title: React.ReactNode; onClose: () => void; pageSize?: number;
    /** 쪽 넘김을 판 가운데 위아래 꺾쇠로(`PageArrow`) — 옛 [처음] · [이전] · [다음] · [끝] 대신 (2026-12-02 기획자, 부대 편집) */
    arrows?: boolean;
    /** 병기 열 대신 소속 열 — 공격대 · 수성군 · 파수꾼 중 하나의 아이콘(2026-12-03 기획자, 부대 편집) */
    duty?: boolean;
    /** 편집 중인 초안의 소속 — 저장 전이면 소속 칸이 흑백(`DutyIcon`) */
    dutyDraft?: (officer: OfficerId) => Duty | null;
    /** 장수가 적어도 판을 한 쪽(`pageSize`) 줄 수만큼 미리 잡는다 — 빈 자리는 보이지 않는 줄(2026-12-14 기획자, 장터 요양) */
    reserve?: boolean;
  };
}): React.JSX.Element {
  const lang = useLang();
  const [query, setQuery] = useState('');
  // 처음엔 이름순(초록) — 2026-11-19 기획자
  const sort = useColumnSort<OfficerCol>('name');
  const [page, setPage] = useState(0);
  // 열려 있는 카드는 **장수 id**로만 들고 있는다 — 행(`OfficerRankRow`)째 담아
  // 두면 그 순간의 **스냅샷**이라, 카드 위에서 레벨을 올려도(`LevelUpPanel`이
  // 프로필을 갈아 끼워도) 카드는 옛 Lv·HP·책략을 계속 보여준다. 닫았다 다시
  // 열어야 맞는 값이 나오던 것이 그것이다(2026-09-03). id만 들고 `cardRows`에서
  // 매 렌더 다시 찾으면 프로필이 바뀔 때 카드도 함께 따라온다.
  const [cardOf, setCardOf] = useState<OfficerId | null>(openOfficer ?? null);
  const only = equipPick?.only;
  const health = !!equipPick?.health;
  const hstat = health && !!equipPick?.healthStats;
  const direct = !!equipPick?.direct;
  const cardPick = !!equipPick?.cardPick || !!equipPick?.cardAction;
  const growth = !!equipPick?.growth;
  /**
   * 아이템 지급 고르기(장터 보관함, 2026-11-28 기획자) — 줄을 누르면 고른다(부르는 쪽이 「OO에게 지급합니다」를 묻는다).
   * 열은 이름 · 소속(공격대 · 수비대 · 농지 아이콘, 없으면 「−」) · 상태 · 병기(그림). 쪽 넘김은 판 가운데 위아래 꺾쇠.
   * 옛 체크 칸 · 맨 아래 [선택하기](2026-09-11 다섯 번째 지정)는 걷었다 — 바로 고르기 · 카드에서 고르기 · 성장치 고르기가 아닌 고르기는 이것뿐이다
   */
  const assign = !!equipPick && !direct && !cardPick && !growth;
  /** 꺾쇠 쪽 넘김 — 전면 화면 · 아이템 지급 고르기 · 부대 편집의 장수 고르기 */
  const arrows = !chrome || assign || !!chrome.arrows;
  const rowMod = `${equipPick ? ' ofc-row-equip' : ''}${health ? ' ofc-row-health' : ''}${hstat ? ' ofc-row-hstat' : ''}${growth ? ' ofc-row-growth' : ''}${direct || cardPick || growth || assign ? ' ofc-row-direct' : ''}${assign ? ' ofc-row-assign' : ''}`;
  // 부상은 시각으로 풀린다 — 화면 층이 시계를 읽는다(meta는 시계를 안 든다).
  // 카드가 열려 있는 동안 남은 시간이 흘러야 하므로 상태로 들고 주기적으로 다시 읽는다(아래 effect)
  const [now] = useState(() => Date.now());
  const rows = useMemo(
    () => {
      const list: ListRow[] = officerRows(profile).filter((r) => !only || only(r.officer)).map((r) => {
        const inst = profile.roster[r.officer];
        const { duty } = dutyOf(profile, r.officer, chrome?.dutyDraft);
        return { ...r, ...(inst ? statsOf(inst) : { hp: 0, mp: 0, at: 0 }), duty: duty ? DUTY_ORDER[duty] : 3 };
      });
      return sortOfficers(searchOfficers(list, query), sort.key, sort.flip, lang);
    },
    [profile, query, sort.key, sort.flip, only, lang],
  );
  const tally = useMemo(() => gradeTally(profile), [profile]);
  const pageSize = chrome ? chrome.pageSize ?? PICK_PAGE_SIZE : PAGE_SIZE;
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  // 카드를 연 채로 들어왔으면 그 장수가 있는 쪽부터 — 카드를 닫았을 때 뒤의 목록이 엉뚱한 쪽이면
  // 「방금 그 장수가 어디 있지」가 남는다. 첫 렌더에만 그 쪽으로 가고, 이후 검색·정렬은 늘 첫 쪽으로
  const mounted = useRef(false);
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      // 첫 레벨업 안내(`officer.levelup`)가 설 차례면 도장이 찍힌 장수가 있는 쪽부터 — 등급순 첫 쪽에 없으면 안내가 가리킬 도장이
      // 화면에 없다(2026-11-14 점검 — S급이 첫 쪽을 다 채웠다). 고르기 팝업(`equipPick`)은 그대로 첫 쪽
      const lead = !openOfficer && !equipPick && !chrome && guidesEnabled() && !guideSeen(profile, 'officer.levelup')
        ? rows.findIndex((r) => canLevelUp(profile, r.officer).ok) : -1;
      // 황제를 막 모셨으면 황제가 있는 쪽부터 — 안내가 그 줄을 가리킨다 (2026-12-17 기획자)
      const throne = !openOfficer && !equipPick && !chrome && guidesEnabled() && guideQuest(profile) === 'emperor'
        ? rows.findIndex((r) => r.grade === 'E') : -1;
      // 첫 강화의 장수 · 첫 보초병으로 권할 장수 — 안내가 그 줄을 가리킨다 (2026-12-17 기획자)
      const aim = openOfficer ?? (!guidesEnabled() ? null
        : !equipPick && !chrome && guideQuest(profile) === 'level' ? lessonOfficer(profile)
          : !equipPick && !chrome && guideQuest(profile) === 'research' ? researchLesson(profile)?.officer ?? null
          : equipPick?.lead ?? null);
      const i = aim ? rows.findIndex((r) => r.officer === aim) : throne >= 0 ? throne : lead;
      if (i >= 0) setPage(Math.floor(i / pageSize));
      return;
    }
    setPage(0);
  }, [query, sort.key, sort.flip]);

  /**
   * **판 높이는 가장 긴 쪽에 고정** (2026-09-11 여섯 번째 지정 → 2026-11-13 공용 `useSteadyPage`로).
   * 예전엔 꽉 찬 쪽 하나를 재서 붙잡았는데, 글이 접히는 줄이 있으면 꽉 찬 쪽끼리도 높이가 달랐다 —
   * 이제 언어가 바뀌면(그리고 목록 · 화면 크기가 바뀌면) 모든 쪽을 돌려 보고 가장 긴 쪽에 맞춘다.
   * 쪽이 하나뿐이면 아무것도 안 건다 — 걸면 빈 양피지만 길게 남는다.
   */
  const rowsRef = useRef<HTMLDivElement | null>(null);
  /**
   * **전면 화면은 판이 남는 높이를 채우고, 줄 여덟이 그 높이를 똑같이 나눈다**(2026-11-19 기획자 — 줄 간격으로 판을 채운다).
   * 칸이 쪽마다 같은 여덟 줄이라 높이가 저절로 고정된다 — 그래서 `useSteadyPage`를 안 건다(재서 박은 `min-height`는 창이 낮아져도 안 줄어
   * 바닥 명령 판을 스크롤 밖으로 민다). 고르기 팝업은 그대로 잰다
   */
  const fill = !chrome;
  const noSteady = useRef<HTMLDivElement | null>(null);
  const shown = useSteadyPage(fill ? noSteady : rowsRef, page, pageCount, [rows.map((r) => r.officer).join()]);
  const pageRows = rows.slice(shown * pageSize, shown * pageSize + pageSize);

  const openCard = (officer: OfficerId): void => {
    if (!profile.roster[officer]) return;
    // 지급 · 고르기 줄은 단추가 아니라(`RowTag`) 공용 클릭음이 안 걸린다 — 여기서 같은 소리를 낸다
    if (equipPick) playSfx('hall_click');
    setCardOf(officer);
  };

  const search = (
    <input
      className="field rk-search"
      data-field="search"
      value={query}
      placeholder={t('officers.search')}
      onChange={(e) => setQuery(e.target.value)}
    />
  );
  return (
    <>
      <div className="place-body">
        {/* 판 높이는 내용만큼 — 쪽 넘김 밑에 빈 양피지가 남지 않게(2026-11-19 기획자 — `grow`를 뗐다). 쪽 사이 높이는 `useSteadyPage`가 고정한다.
            남는 높이는 아래 명령 판과의 사이로 간다 */}
        {/* 상단 판 — 장수 아이콘(궁궐 현황판과 같은 그림 · 크기) + 현원, 등급별 인원, 장수 검색 (2026-11-27 기획자 — 표 판에서 떼어 냈다).
            황제는 수가 아니라 있고 없음이라 배지를 흐리게/또렷하게로만 나타낸다. 등급 배지는 표의 것과 같은 크기.
            **팝업 모드에선 안 그린다**(2026-09-11 지정) — 고르는 자리에서 「S급 몇 명」은 고를 때 안 쓰는 값이다. */}
        {!chrome && (
          <section className="place-panel ofc-top" data-field="officerTop">
            {/* 두 단 — 왼쪽 현원 · 검색, 오른쪽 등급 배지 두 줄 × 세 칸 (2026-11-27 기획자 두 번째) */}
            <div className="ofc-tally ofc-top-grid" data-tally={`${tally.hasEmperor ? 'Y' : 'N'}/${tally.S}/${tally.A}/${tally.B}/${tally.C}/${tally.D}`}>
              <div className="ofc-top-left">
                <span className="ofc-count" title={t('officers.count', { cur: poolUsed(profile), max: poolCap(profile) })}>
                  <GameIcon name="tab-officer" label={t('officers.count', { cur: poolUsed(profile), max: poolCap(profile) })} />
                  <b data-field="poolUsed">{poolUsed(profile)} / {poolCap(profile)}</b>
                </span>
                <div className="ofc-searchrow">{search}</div>
              </div>
              <span className="ofc-grades">
                <span className="ofc-grade-item" data-have={tally.hasEmperor ? '1' : '0'} title={t('officers.col.grade')}>
                  <GlowGrade grade="E" />
                </span>
                {(['S', 'A', 'B', 'C', 'D'] as const).map((g) => (
                  <span key={g} className="ofc-grade-item">
                    <GlowGrade grade={g} />
                    <b>{tally[g]}</b>
                  </span>
                ))}
              </span>
            </div>
          </section>
        )}
        {/* 중단 판 — 표. 전면 화면은 한 쪽 여섯 줄 · 판 가운데 위아래 꺾쇠로 넘긴다(`PageArrow`, 2026-11-27 기획자 — 옛 `Pager`를 걷었다) */}
        <section className={`place-panel block ofc-table${fill ? ' ofc-fill' : ''}${assign ? ' ofc-assign' : ''}${chrome?.arrows ? ' ofc-arrows' : ''}`}>
          {arrows && <PageArrow dir="prev" show={pageCount > 1} disabled={shown <= 0} onClick={() => setPage(shown - 1)} />}
          {chrome && (
            <>
              {/* 첫 줄 — 왼쪽 벽에 제목, 오른쪽 벽 맨 위에 [X](지정 그대로) */}
              <div className="ofcpick-titlerow">
                <span className="ofcpick-title">{chrome.title}</span>
                {/* 아이템 주기(`assign`)는 [X] 대신 장수 상세와 같은 통통 튀는 붉은 체크 (2026-12-15 기획자) */}
                <button
                  className={`ofcard-close${assign ? ' ofcard-close-check' : ''}`}
                  data-action="closeOfficerPick"
                  onClick={chrome.onClose}
                  aria-label={t('ranking.card.close')}
                >
                  <img className="ofcard-close-icon" src={assign ? 'icons/confirm.png' : 'icons/close.png'} alt="" />
                </button>
              </div>
              {/* 둘째 줄 — 검색(정렬은 열 머리가 한다, 2026-11-19 기획자 — 정렬 단추 · 지금 기준 나무판을 걷었다) */}
              <div className="ofc-searchrow">{search}</div>
            </>
          )}
          {/* 표 머리는 목록과 같은 그리드를 쓴다 — 열 폭이 갈리면 숫자가 어긋나 보인다.
              열 순서는 등급 · 보유 카드 · 이름 · 무력 · 지력 · 통솔이다. 레벨은 열이 아니라
              **이름 오른쪽 배지**(2026-11-18 기획자 — 좁은 레벨 열과 그 머리가 글자를 작게 만들던 자리). */}
          <div className={`ofc-row ofc-thead${rowMod}`}>
            {/* 열 다섯 — 이름(등급 · 레벨 · 이름) · 카드 수 · 무력 · 지력 · 통솔 (2026-11-19 기획자). 머리를 누르면 정렬한다(`SortHead`).
                카드 · 삼능력 머리는 아이콘이다 — 언어와 무관하게 폭이 고정이고 이름은 `title`로 남는다(2026-09-18 몽골어가 옆 칸과 겹쳤다) */}
            <SortHead col="name" sort={sort} label={t('officers.col.name')} className="c-nm">{t('officers.col.name')}</SortHead>
            {/* 카드 수 — 고르기 팝업(병기 · 아이템)에서는 칸을 숨긴다(`.ofc-row-equip .c-cd`) */}
            <SortHead col="cards" sort={sort} label={t('officers.col.cards')} className="c-cd ic">
              <img src="market/market_card.png" alt="" />
            </SortHead>
            {assign && <span className="c-af" title={t('officers.col.affil')}>{t('officers.col.affil')}</span>}
            {health && <span className="c-hs" title={t('officers.col.status')}>{t('officers.col.status')}</span>}
            {growth && GROWTH_COLS.map(([key, src, label]) => (
              <SortHead key={key} col={key} sort={sort} label={label} className="c-st ic">
                <img src={src} alt="" />
              </SortHead>
            ))}
            {(!health || hstat) && !growth && STAT_COLS.map(([key, label]) => (
              <SortHead key={key} col={key} sort={sort} label={t(label)} className="c-st ic">
                <img src={`icons/stat-${key}.png`} alt="" />
              </SortHead>
            ))}
            {equipPick && !growth && !hstat && (chrome?.duty
              ? (
                // 소속 머리 — 글자 대신 그림(`goal-convert`, 2026-12-03 기획자), 눌러 정렬(공격대 > 수성군 > 파수꾼 > 없음)
                <SortHead col="duty" sort={sort} label={t('officers.col.affil')} className="c-eq c-duty ic">
                  <img src={gameIconUrl('goal-convert')} alt="" />
                </SortHead>
              )
              : <span className="c-eq" title={t('officers.col.equip')}>{t('officers.col.equip')}</span>)}
          </div>
          <div
            className="ofc-rows"
            ref={rowsRef}
            style={fill ? { '--ofc-page': pageSize } as React.CSSProperties : undefined}
          >
            {/* 판을 한 쪽 줄 수만큼 미리 잡는다(`chrome.reserve`) — 모자란 자리는 첫 줄을 본뜬 보이지 않는 줄이라 높이가 실제 줄과 같다 */}
            {[...pageRows, ...(chrome?.reserve && pageRows.length > 0 ? Array.from({ length: pageSize - pageRows.length }, () => pageRows[0]!) : [])].map((r, idx) => {
              const ghost = idx >= pageRows.length;
              // 지급 모드에서만 쓴다 — 평소엔 O(장수 수)만큼 매 렌더 훑을 이유가 없다
              const held = equipPick ? heldItemOf(profile, r.officer) : undefined;
              const blocked = equipPick?.blocked?.(r.officer) ?? null;
              // 지급 모드는 [선택] 버튼을 줄 안에 또 넣어야 해서 `<button>`을
              // 못 쓴다(버튼 안 버튼은 무효 HTML — 브라우저가 태그를 조용히
              // 갈라 클릭 영역이 어긋난다). 평소엔 여전히 `<button>`이다.
              const RowTag = equipPick ? 'div' : 'button';
              return (
              <RowTag
                key={ghost ? `ghost-${idx}` : r.officer}
                className={`ofc-row${rowMod}${ghost ? ' ofc-row-ghost' : ''}`}
                aria-hidden={ghost ? true : undefined}
                data-officer={ghost ? undefined : r.officer}
                data-grade={r.grade}
                data-levelup={r.canLevelUp ? '1' : '0'}
                data-duty={equipPick ? undefined : officerDuty(profile, r.officer) ?? 'none'}
                data-action={direct || growth || assign ? 'directPick' : undefined}
                data-blocked={blocked ? '1' : undefined}
                title={blocked ?? undefined}
                role={equipPick ? 'button' : undefined}
                tabIndex={equipPick && !(cardPick && blocked) ? 0 : undefined}
                aria-disabled={cardPick && blocked ? true : undefined}
                onClick={() => {
                  if (ghost) return;
                  // 바로 고르기 — 못 고르는 장수는 아무 일도 안 한다(이유는 `title` · 흐림이 말한다)
                  if (direct || growth || assign) { if (!blocked) equipPick!.onPick(r.officer); return; }
                  // 카드에서 고르기 — 못 고르는 장수는 카드도 안 연다
                  if (cardPick && blocked) return;
                  openCard(r.officer);
                }}
              >
                {/* 이름 칸 = 등급 · 레벨 · 이름 한 벌 (2026-11-19 기획자 — 등급 열을 걷었다) */}
                {/* 레벨업 Flag — 예전엔 글자 뱃지("레벨업")를 레벨 칸에 얹었는데
                    번역이 길어지면(포르투갈어 "Subir de nível" 등) 카드 수·이름
                    칸을 가려 뷰가 깨졌다(2026-09-02 피드백 스크린샷으로 확인).
                    글자 대신 표지 하나만(2026-11-20부터 레벨 배지 위 겹 갈매기 `.ofc-lv-chev` + 이름 오른쪽 깃발 · 황금 섬광 `.ofc-lv-up`, 그전엔 이름 옆 도장 애니메이션)
                    붙인다 — 언어 길이에 안 흔들린다. 줄 전체를 두르던 금색
                    액자는 2026-09-02에 다시 걷어냈다(style.css 참조). */}
                <span className="c-nm">
                  <GlowGrade grade={r.grade} />
                  {/* 레벨 배지 오른쪽 위에 위를 가리키는 겹 갈매기가 위아래로 오간다 */}
                  <span className="ofc-lv">
                    <LevelBadge level={r.level} />
                    {r.canLevelUp && <img className="ofc-lv-chev" src="ui/turn/chevron.png" alt="" draggable={false} />}
                  </span>
                  <span className="c-nm-text">{pickOfficerNameById(r.officer, r.name)}</span>
                  {/* 레벨업 대상 — 이름이 초록 네온으로 부드럽게 깜빡인다(`.ofc-row[data-levelup="1"] .c-nm-text`, 2026-11-27 기획자).
                      옛 깃발 + 황금 섬광은 걷었다 — 긴 이름(몽골어)이 깃발에 밀려 「…」로 잘렸다. 레벨 배지 위 겹 갈매기는 그대로 */}
                </span>
                {/* 이 장수의 여분 카드 수 — `officerRows()`가 `profile.cards`에서 이미 계산해 낸다(화면은 다시 세지 않는다) */}
                <span className="c-cd">{r.cards}</span>
                {assign && <AffilIcons profile={profile} officer={r.officer} />}
                {health ? (() => {
                  const inst = profile.roster[r.officer];
                  const hurt = !!inst && isInjured(inst, now);
                  const bed = !!inst && isHealing(inst, now);
                  return (
                    <>
                      <span className="c-hs" data-field="status" data-injured={hurt ? '1' : '0'} data-healing={bed ? '1' : undefined}>
                        <HealthIcon hurt={hurt} healing={bed} label={t(bed ? 'squad.status.healing' : hurt ? 'squad.status.injured' : 'squad.status.ok')} />
                      </span>
                      {hstat && (
                        <>
                          <span className="c-st" data-field="might">{r.might}</span>
                          <span className="c-st" data-field="intellect">{r.intellect}</span>
                          <span className="c-st" data-field="leadership">{r.leadership}</span>
                        </>
                      )}
                    </>
                  );
                })() : growth ? (
                  <>
                    <span className="c-st" data-field="hp">{r.hp}</span>
                    <span className="c-st" data-field="mp">{r.mp}</span>
                    <span className="c-st" data-field="at">{r.at}</span>
                  </>
                ) : (
                  <>
                    <span className="c-st">{r.might}</span>
                    <span className="c-st">{r.intellect}</span>
                    <span className="c-st">{r.leadership}</span>
                  </>
                )}
                {/* `data-held`로 「이미 끼고 있다」를 표시한다 — 이 칸이 「없음」과
                    **같은 색·같은 크기**라, 고르면 그 병기가 조용히 벗겨진다는 것을
                    알아채기 어려웠다(2026-09-10, 장수 124명 계정으로 확인). 글자로
                    한 번 더 적는 대신 색으로 가른다 — 칸이 좁아 문장이 안 들어간다. */}
                {equipPick && !growth && !assign && chrome?.duty && <DutyIcon profile={profile} officer={r.officer} {...(chrome?.dutyDraft ? { draft: chrome.dutyDraft } : {})} />}
                {equipPick && !growth && !assign && !chrome?.duty && !hstat && (
                  <span className="c-eq" data-held={held ? '1' : '0'}>
                    {held ? pickEquipName(held) : t('officers.equip.none')}
                  </span>
                )}
                {/* 아이템 지급 — 병기는 글자가 아니라 그림(둥근 금테, 보관함 카드와 같은 결). 없으면 「−」 */}
                {assign && (
                  <span className="c-eq" data-held={held ? '1' : '0'} title={held ? itemName(held) : t('officers.equip.none')}>
                    {held
                      ? <span className="ofc-eq-art"><img src={itemImage(held)} alt={itemName(held)} draggable={false} /></span>
                      : <span className="ofc-none">−</span>}
                  </span>
                )}
              </RowTag>
              );
            })}
            {rows.length === 0 && <p className="hint">{t('officers.empty', { q: query.trim() })}</p>}
          </div>

          {/* 쪽 나누기 — 한 쪽을 넘을 때만 뜬다. 모양은 **모든 목록이 같다**
              (`Pager`, 2026-09-14). 장수는 계속 늘어나는 목록이라 [처음]·[끝]을
              켠다 — [이전]·[다음] **바깥쪽**이다(안쪽에 두면 「한 칸」과
              「끝까지」가 섞여 잘못 누른다). */}
          {!arrows && pageCount > 1 && <Pager page={page} pageCount={pageCount} onPage={setPage} ends />}
          {arrows && <PageArrow dir="next" show={pageCount > 1} disabled={shown >= pageCount - 1} onClick={() => setPage(shown + 1)} />}

          {/* [선택하기] — **목록 맨 아래 한 곳**(2026-09-11 다섯 번째 지정).
              레벨업의 [확정]과 같은 옥색 목판(`.lv-acts .btn.primary`와 같은
              그림·슬라이스). 아무도 안 골랐으면 눌리지 않는다 — 눌리는데
              아무 일이 없으면 「고장인가」가 남는다. */}
          {/* 성장치 고르기 — [선택하기] 자리에 [뒤로 가기](글자 가운데, 2026-11-25 기획자). 판 밖 바닥의 [뒤로 가기]는 안 그린다 */}
          {growth && chrome && (
            <div className="ofc-pickacts ofc-pickacts-back">
              <button className="btn wide" data-action="closeOfficerPickBottom" onClick={chrome.onClose}>
                <span className="lbl">{stripBackArrow(t('match.back'))}</span>
              </button>
            </div>
          )}
        </section>

        {/* 명령 판 — 화면 바닥, [뒤로 가기] 하나(2026-11-19 기획자 — 도시 관리의 명령 판과 같은 틀). 고르기 팝업에는 없다 */}
        {!chrome && onBack && (
          <section className="place-panel cmd-panel cty-acts ofc-acts">
            <button className="btn wide" data-action="backBottom" onClick={onBack}>
              {stripBackArrow(t('match.back'))}
            </button>
          </section>
        )}
      </div>

      {/* 장수 상세 — 궁궐 · 병영 · 대장간이 함께 쓰는 한 화면(`OfficerDetailModal`, 2026-11-19 기획자).
          카드에서 고르는 팝업(`cardPick`)이면 맨 아래 옥색 [선택하기] */}
      {cardOf && (
        <OfficerDetailModal
          profile={profile}
          officer={cardOf}
          onChange={onChange}
          onClose={() => setCardOf(null)}
          guide={!chrome && !equipPick}
          {...(equipPick?.cardAction
            ? (() => { const a = equipPick.cardAction(cardOf); return a ? { action: { ...a, onPress: () => { setCardOf(null); a.onPress(); } } } : {}; })()
            : cardPick && !equipPick?.blocked?.(cardOf)
            ? { action: {
              kind: 'select' as const, label: t('officers.equip.confirm'),
              ...(equipPick?.cardPickInLevels ? { inLevelsSlot: true } : {}),
              ...(equipPick?.selectGlow ? { glow: true } : {}),
              onPress: () => { const id = cardOf; setCardOf(null); equipPick!.onPick(id); },
            } }
            : {})}
        />
      )}
    </>
  );
}

/** 궁궐 → 장수 일람 (전면 화면). 알맹이는 `OfficerListPanel`이다. */
export function OfficerListScreen({ profile, onBack, onChange, openOfficer }: {
  profile: PlayerProfile;
  /** 그 장수의 카드를 연 채로 들어온다 (`OfficerListPanel`의 같은 이름) */
  openOfficer?: OfficerId;
  onBack: () => void;
  onChange: (p: PlayerProfile) => void;
}): React.JSX.Element {
  useLang();
  return (
    <ScreenChrome
      backdrop={placeBackdrop('palace', profile.cityLevel)}
      className="scr-officers"
      account={currentSession()?.email ?? null}
    >
      <PlaceBar title={t('officers.title')} data={{ 'data-screen': 'officer-list' }} />
      <OfficerListPanel profile={profile} onChange={onChange} onBack={onBack} {...(openOfficer ? { openOfficer } : {})} />
    </ScreenChrome>
  );
}

/**
 * 지급할 장수 고르기 — **대장간 위에 겹쳐 뜨는 팝업** (2026-09-11)
 *
 * 예전엔 [지급]을 누르면 `OfficerListScreen`을 통째로 반환해 **궁궐 화면으로
 * 튀었다** — 배경 그림도 궁궐, 제목 바도 궁궐 것이라 「대장간에서 뭘 하다가
 * 어쩌다 궁궐에 왔나」로 읽혔다. 의도는 처음부터 「궁궐 화면에서 장수 일람
 * **패널만** 가져와 띄운다」였다. 대장간에 남은 채로 그 패널만 겹쳐 띄운다 —
 * 뒤의 지급 목록이 가리개 너머로 그대로 비치므로 「돌아갈 자리」가 눈에 남는다.
 *
 * 가리개는 `.ofcpick-back`이고 **`.modal-back`(z-index 50)보다 아래**(45)에
 * 둔다 — 이 팝업 **안에서** 다시 뜨는 장수 카드(`OfficerCardModal`,
 * `.modal-back`)와 레벨/스킬 관리 판(`.lvp-back`, 55)이 이 위로 올라와야
 * 하기 때문이다(가리개가 쌓임 맥락을 만들어 안쪽 z-index가 이 안에서만 논다).
 *
 * **`scr-officers`를 함께 입는다** — 표·배지·목판 화풍이 전부 그 클래스로
 * 좁혀진 규칙 예순 몇 줄이라(style.css), 값을 대장간 쪽으로 옮겨 적는 대신
 * 팝업 뿌리에 같은 이름을 준다. 두 번째로 같은 값을 눈대중으로 잡지 않는다.
 */
export function OfficerPickModal({ profile, onChange, title, onPick, blocked, only, health, healthStats, reserve, direct, cardPick, cardPickInLevels, cardAction, growth, onClose, pageSize, className, arrows, selectGlow, duty, dutyDraft, lead }: {
  profile: PlayerProfile;
  onChange: (p: PlayerProfile) => void;
  /** 판 안 첫 줄의 제목 — 대장간은 「지급할 장수 선택」, 부대는 [부대 메달][기물] 「장수를 선택해주세요」 */
  title: React.ReactNode;
  /** 쪽 넘김을 꺾쇠로 — `chrome.arrows` */
  arrows?: boolean;
  /** 카드의 [선택하기]에 초록 네온 — `PickMode.selectGlow` */
  selectGlow?: boolean;
  /** 병기 열 대신 소속 열 — `chrome.duty` */
  duty?: boolean;
  /** 편집 중인 초안의 소속 — `chrome.dutyDraft` */
  dutyDraft?: (officer: OfficerId) => Duty | null;
  onPick: (officer: OfficerId) => void;
  /** 못 고르는 장수와 그 이유 — `PickMode.blocked` */
  blocked?: (officer: OfficerId) => string | null;
  /** 목록에 올릴 장수만 — `PickMode.only` */
  only?: (officer: OfficerId) => boolean;
  /** `PickMode.health` — 삼능력 대신 상태 칸 */
  health?: boolean;
  /** `PickMode.healthStats` — 상태 칸 옆에 무 · 지 · 통(정렬), 병기 칸 없음 */
  healthStats?: boolean;
  /** `chrome.reserve` — 한 쪽 줄 수만큼 판을 미리 잡는다 */
  reserve?: boolean;
  /** `PickMode.direct` — 줄을 누르면 바로 고른다 */
  direct?: boolean;
  /** `PickMode.cardPick` — 카드의 [선택하기]로 고른다 */
  cardPick?: boolean;
  /** `PickMode.cardPickInLevels` — 그 [선택하기]를 [강화] 자리에 */
  cardPickInLevels?: boolean;
  /** `PickMode.cardAction` — 카드의 한 수를 장수마다 */
  cardAction?: (officer: OfficerId) => CardAction | null;
  /** `PickMode.growth` — 카드 수 · HP · MP · AT 열, 줄을 누르면 고르고 [뒤로 가기]는 판 안에 */
  growth?: boolean;
  /** `PickMode.lead` — 이 장수가 있는 쪽부터 */
  lead?: OfficerId | null;
  onClose: () => void;
  /** 한 쪽의 줄 수 — 없으면 여덟(`PICK_PAGE_SIZE`). 장터 아이템 지급은 여섯이다(2026-09-24 지정) */
  pageSize?: number;
  /** 가리개에 덧붙일 클래스 — 판의 자리를 화면마다 달리 잡을 때(장터: 제목 바 바로 아래) */
  className?: string;
}): React.JSX.Element {
  useLang();
  return (
    <div className={`ofcpick-back scr-officers${growth ? '' : ' ofcpick-cmd'}${className ? ` ${className}` : ''}`} data-modal="officerPick" onClick={onClose}>
      <div
        className="ofcpick-modal"
        data-screen="officer-pick"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 제목도 [X]도 **판 안 첫 줄**이다(2026-09-11 세 번째 지정) — 판 위에
            따로 떠 있던 명패와 [X]는 지웠다. 판을 벗어난 단추가 남아 있으면
            판이 화면의 진짜 경계가 아니게 된다(대장간 품목 팝업이 이미
            같은 이유로 [닫기]를 판 안으로 들였다). */}
        <OfficerListPanel
          profile={profile}
          onChange={onChange}
          equipPick={{ onPick, ...(blocked ? { blocked } : {}), ...(only ? { only } : {}), ...(health ? { health } : {}), ...(healthStats ? { healthStats } : {}), ...(direct ? { direct } : {}), ...(cardPick ? { cardPick } : {}), ...(cardPickInLevels ? { cardPickInLevels } : {}), ...(cardAction ? { cardAction } : {}), ...(growth ? { growth } : {}), ...(selectGlow ? { selectGlow } : {}), ...(lead ? { lead } : {}) }}
          chrome={{ title, onClose, ...(pageSize ? { pageSize } : {}), ...(arrows ? { arrows } : {}), ...(duty ? { duty } : {}), ...(dutyDraft ? { dutyDraft } : {}), ...(reserve ? { reserve } : {}) }}
        />
        {/* [뒤로 가기] — 오른쪽 위 [X]와 **같은 일**을 하는 둘째 문이다
            (2026-09-11 지정). 대장간의 다른 화면들이 판 아래에 같은 단추를
            갖게 되면서, 이 팝업만 [X]뿐이면 「여기서는 어떻게 나가지」가 남는다.
            판때기·단추 그림은 대장간의 것(`.frg-back`)을 그대로 빌린다. */}
        {!growth && (
        <section className="place-panel cmd-panel frg-back">
          <div className="frg-buttons">
            <button className="btn wide" data-action="closeOfficerPickBottom" onClick={onClose}>
              <span className="lbl">{stripBackArrow(t('match.back'))}</span>
            </button>
          </div>
        </section>
        )}
      </div>
    </div>
  );
}
