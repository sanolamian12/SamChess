/**
 * 안내 내관의 대본 — 안내 하나가 몇 마디이고 마디마다 무엇을 가리키는가 (2026-10-22, pptx 113~116쪽)
 *
 * 「언제 · 누가」는 `@samchess/meta`의 `guide.ts`(`pendingGuide` · `stewardTier`)가 정하고, 여기는 **말**만 정한다.
 * 대본 설계(무엇을 어느 화면에서 얼마나)는 `Design/내관_안내_대본.md`다 — 안내를 늘리면 그 표와 이 파일을 함께 고친다.
 *
 * - **한 마디는 말풍선 한 장이다** — 세 줄을 넘기지 않는다(두루마리 한 장에 들어가는 양, 처음 하는 사람이 읽다 지치지 않는 양).
 * - `spot`은 그 마디 동안 화면에서 반짝이는 자리다 — `SPOT_SELECTOR`가 고른 요소에 `data-guide-glow`가 붙는다
 *   (`Steward.tsx`, `style.css`의 「안내 내관」 절). 말로 「화면 상단의 아이콘」이라고 하면 어느 것인지 모른다 — 가리키는 것이 말보다 빠르다.
 *   **화면은 이 자리를 따로 모른다** — 이미 있는 `data-*`(스모크가 거는 것과 같은 표지)로 고른다.
 */

import {
  BASICS_TAB, UPGRADE_PICKS, WIRE_GIFT, cardsToLevelUp, guardAdvice, lessonOfficer, FAN_OFFICER_SEATS, GUIDE_BUILDINGS, GUIDE_PLACE, firstRaidWaiting, GRAIN_PACK, HEAL_MS, MAX_CITY_LEVEL, MAX_CITY_LEVEL_NO_EMPEROR, allOfficersMilestone, buildingLevel, buildingValue, canUpgradeCity, grainPackCost, grainPerHour, farmRate,
  SIEGE_HELD_GRAIN, officerLevelCap, poolCap, WAR_ANSWER_MS, sTutorialNews, surplusCost, surplusOf,
  FORGE_GIFT_GOLD, firstForged, researchLesson, forgeOf, forgeResearchMs, academyOf, researchMs, skillsTabOpen, tacticsTabOpen,
  MERIT_PER_WAVE, WAVES_ABANDON_MS, campPath,
  ROOM_CYCLE_MS, cityGrown, upgradeGrown, hasEmperor, upgradeCost, hospitalRooms, tourGiftWaiting, CITY_TOUR_GIFTS, freeRooms, grainCap, guideRankLevel, isHealing, isInjured, stewardTier,
} from '@samchess/meta';
import type { BuildingId } from '@samchess/data';
import type { DefenseUnseen, GuideChapter, GuideCue, GuideHonor, GuideId, GuideMainTopic, PlayerProfile } from '@samchess/meta';
import { OFFICERS, itemById, skillById } from '@samchess/data';
import { pickOfficerNameById, pickTacticNameById } from '../i18n/story.ts';
import { itemName } from './itemText.ts';
import { CONTROL_MS } from '@samchess/rules';
import type { DefenseStance, PieceType } from '@samchess/rules';
import { t } from '../i18n/index.ts';
import type { StringKey } from '../i18n/index.ts';

/** 나란한 것들 가운데 맨 앞 하나 — 줄 · 카드가 여럿일 때 「이것을 누르라」는 하나만 빛난다 */
const first = (sel: string): string => `${sel}:not(${sel} ~ ${sel})`;

/** 헌제 — E급은 한 명뿐이다. 고유기술의 SP를 안내가 말한다(숫자는 데이터에서) */
const EMPEROR = OFFICERS.find((o) => o.grade === 'E')!;
export const EMPEROR_ID = EMPEROR.id;
const EMPEROR_SP = (EMPEROR.uniqueSkill && skillById.get(EMPEROR.uniqueSkill)?.spCost) || 0;

/** 마디 동안 반짝이는 자리 → 그 요소를 고르는 선택자(프레임 안) */
export const SPOT_SELECTOR = {
  // 어느 화면에나 — 머리의 [도시로] · 바닥의 [뒤로 가기] (2026-12-16 시나리오 1 ~ 3)
  homeBtn: '[data-action="home"]',
  backBtn: '[data-action="backBottom"], [data-action="backHome"], [data-action="backRanking"], .tut-list ~ * [data-action="back"], .scr-tutorials [data-action="back"]',
  // 메인
  mail: '.head-tool[data-action="mail"]',
  settings: '[data-action="settings"]',
  info: '.head-tool[data-action="info"]',
  gate: '.city-gate .city-arrow',
  fieldGate: '.field-door',
  palace: '.city-hot[data-place="palace"]',
  barracks: '.city-hot[data-place="barracks"]',
  // 병영 · 궁궐(`PlaceScreen`) — 튜토리얼 목록의 단추도 `data-action="tutorial"`이라 `data-tutorial`이 없는 것만
  tutorialDoor: '[data-action="tutorial"]:not([data-tutorial])',
  // 병영의 [출진 준비](2026-12-01) · 중단 판의 「다음 튜토리얼」 종이
  prepareDoor: '[data-action="prepare"]',
  tutorialNext: '[data-action="tutorialNext"]',
  officersDoor: '[data-action="officers"]',
  cityDoor: '[data-action="city"]',
  // 도시 관리 · 건물 관리 — 첫 증축의 길(2026-11-13). 지을 수 있는 줄의 단추만
  upgradeDoor: '[data-action="upgrade"]',
  // 첫 편성(2026-11-13) — 부대원 · 배치
  pick0: '[data-action="pickOfficer"][data-row="0"]',
  pick1: '[data-action="pickOfficer"][data-row="1"]',
  pick2: '[data-action="pickOfficer"][data-row="2"]',
  pick3: '[data-action="pickOfficer"][data-row="3"]',
  queenPiece: '[data-field="piece-2"]',
  pickRow: '[data-modal="officerPick"] .ofc-rows > .ofc-row:first-child',
  saveOk: '[data-modal="saveAsk"] [data-action="saveToDeploy"]',
  // 부대 편집의 [저장하기](2026-12-03 — 옛 [부대 배치]. 저장 물음의 [확인]으로 배치 화면에 간다)
  toDeploy: '[data-action="saveSquad"]',
  // 배치 — 우리 King이 선 칸 · 그 King이 움직일 수 있는 칸 (2026-12-16 — 자리 바꾸기 걸음을 걷고 원하는 칸에 세워 본다)
  kingCell: '.sqb-cell[data-team="ours"][data-piece="King"]',
  rangeCells: '.sqb-cell.range',
  // 배치 판 아래 안내 3 · 4줄 — 가상의 상대(알파벳) · 우리 군량고 (2026-11-13 기획자: 판에 표시하며 말로 넘어간다)
  enemyCells: '.sqb-cell[data-team="enemy"]',
  ourDepot: '.sqb-cell[data-depot="ours"]',
  deploySave: '[data-action="deploySave"]',
  // 수성군 방침(2026-11-13, 12-16) — 방침 물음의 [확인] · 기물마다 이끄는 행동(`stanceChoice`가 고른다) · 다음 판 꺾쇠 · [저장]
  policyOk: '[data-modal="policyAsk"] [data-action="policyOpen"]',
  stance: '',
  policyNext: '[data-action="policyTurnNext"]',
  savePolicy: '[data-action="savePolicy"]',
  // 튜토리얼 목록
  basic1: '[data-tutorial="basic-1"]',
  // 목록의 한 줄 — 마친 판 · 다음 판(선택자는 마디가 `select`로 싣는다), 기본 ↔ S급 꺾쇠
  tutorialRow: '',
  tutorialTurn: '.tut-list [data-action="nextPage"]:not([disabled]), .tut-list [data-action="prevPage"]:not([disabled])',
  // 부대 관리 · 출정 · 결과 · 장수 일람
  attackDoor: '.sql-go[data-role="attack"]',
  defenseDoor: '.sql-go[data-role="defense"]',
  marchDoor: '[data-action="march"]',
  nearFoe: '[data-action="openFoe"][data-slot="0"]',
  foeGo: '[data-action="foeReady"], [data-action="declare"]',
  rewards: '[data-field="rewards"]',
  // 레벨업 대상 — 이름이 초록 네온으로 깜빡인다(2026-11-27 기획자 — 깃발 · 섬광을 걷었다)
  levelSeal: '.ofc-row[data-levelup="1"] .c-nm-text',
  // 둘러보기(2026-10-23) — 메인의 자리 네모 · 장터 홈 · 대자보
  marketHot: '.city-hot[data-place="market"]',
  boardHot: '.city-hot[data-place="ranking"]',
  // 장터 홈의 배너 셋 (2026-11-24 — 옛 [상품 구매] 판이 홈으로 올라왔다)
  goldDoor: '[data-action="openGold"]',
  mercDoor: '[data-action="openMerc"]',
  // 용병 시장의 잉여 카드 칸 (2026-12-18)
  surplusPacks: '.mkt-surplus[data-grade]',
  goodsDoor: '[data-action="openGoods"]',
  itemsDoor: '[data-action="openItems"]',
  rankingDoor: '[data-action="ranking"]',
  collectionDoor: '[data-action="collection"]',
  // 산 너머 — 지은 건물(선택자는 마디가 `select`로 싣는다)
  built: '',
  // 첫 판 점검으로 채운 빈자리 (2026-11-14) — 도시 관리의 조건 칸 · 대자보의 방어 기록 · 공성전 · 장터 안 · 산 너머 건물의 첫 단추
  upgradeNeeds: '[data-field="conds"]',
  palaceRow: '.cty-bld[data-building="palace"] [data-action="viewBuilding"]',
  peekClose: '[data-action="closeBuilding"]',
  pullDoor: '[data-action="pull-one"]',
  surplusDoor: '[data-action="surplus-A"]',
  guardsDoor: '.scr-building-farm [data-field="guardList"]',
  researchDoor: '[data-action="openResearch"]',
  // 장터 Lv2 · 보관함 · 장수 일람 · 장수 상세 (2026-11-14 둘째 지정)
  // 맨 위 한 줄만
  officerRow: '.ofc-rows > .ofc-row:first-child',
  cardStats: '.ofcard .ofcard-bar-abl',
  cardLevel: '.ofcard .ofcard-bar-lv',
  cardSkill: '.ofcard .ofcard-skillbanner, .ofcard .ofcard-noskill',
  cardLevels: '.ofcard [data-action="levels"]',
  cardClose: '.ofcard [data-action="closeCard"]',
  // 도중에 만날 수 있는 일 (2026-12-17) — 궁궐 현황판의 황제 · 황제의 줄 · 컬렉션 · 전투 아이템
  emperorMark: '.plc-cell[data-field="emperor"]',
  emperorRow: `.ofc-rows > .ofc-row[data-officer="${EMPEROR_ID}"]`,
  clxSides: '.clx-side-arrow',
  clxReady: first('.clx-row[data-beckon]'),
  clxComplete: first('.clx-row[data-beckon="complete"]'),
  clxSlots: '.clx-reg',
  clxEffect: '.clx-sec[data-field="effect"]',
  storageDoor: '[data-action="openStorage"]',
  storeItem: first('.mkt-store-card[data-action="giveItem"]'),
  storeHeld: first('.mkt-store-card[data-action="revokeItem"]'),
  askOk: '[data-modal="giveItem"] [data-action="confirmOk"], [data-modal="revokeItem"] [data-action="confirmOk"]',
  storeFace: '.mkt-store-grid .mkt-store-face',
  pickFree: first('.ofc-row[data-action="directPick"]:not([data-blocked])'),
  // 수성군 · 농지 보초병은 [아이템]이 꺼진다 — 들 수 있는 맨 위 장수
  freeRow: first('.ofc-row[data-duty]:not([data-duty="defense"]):not([data-duty="guard"])'),
  cardItems: '.ofcard [data-action="heldOpen"]',
  heldCell: first('.sqh-cell[data-assigned="0"]'),
  heldRevoke: '[data-action="heldRevoke"]',
  heldDone: '[data-action="heldSavedOk"], [data-action="heldClose"]',
  // 더 찾은 여섯 (2026-12-17) — 머리 줄의 방패 단추 · 수성 기록의 결말 그림과 눈 단추 · 병영 머리 판과 도시 물자의 군량 · 선전포고 판 · 궁궐의 인원
  defenseBtn: '.head-tool[data-action="defense"]',
  defenseOut: '.dfs-out',
  // 다시 볼 수 없는 판에는 눈 단추가 없다 — 눈이 있는 맨 윗줄의 것
  defenseView: '.dfs-row:has(.dfs-view):not(.dfs-row:has(.dfs-view) ~ .dfs-row) .dfs-view',
  barGrain: '.bar-grain',
  grainGood: '[data-good="grain"]',
  grainNow: '[data-field="grainNow"]',
  warMine: '.war-inbox-mine',
  warFight: '[data-action="warFight"]',
  warDecline: '[data-action="warDecline"]',
  poolMark: '.plc-cell[data-field="pool"]',
  palaceBuilding: '.cty-bld[data-building="palace"]',
  // 시나리오 4 ~ 6 (2026-12-17) — 증축 판의 건물 줄(선택자는 마디가 싣는다) · 메인의 도시 레벨 · 강화 판의 두 절 · 농지의 첫 도적떼
  upgradeRow: '',
  cityLv: '.stat[data-field="cityLevel"]',
  // 첫 강화의 장수 · 세우라고 권할 장수의 줄 — 계정마다 달라 `cueSelect`가 낸다
  levelRow: '',
  guardRow: '',
  lvuStat: '.lvu-sec[data-sec="physical"]',
  lvuTactic: '.lvu-sec[data-sec="tactic"]',
  lvuOk: '.lvp-modal [data-action="confirm"]',
  farmHot: '.city-hot[data-place="farm"]',
  raidLine: '.frm-raid dt, .frm-raid dd',   // 줄 자체는 `display: contents`라 빛날 상자가 없다
  guardsOpen: '[data-action="openGuards"]',
  guardSlot: '[data-action="pickGuard"]',
  guardsBack: '[data-action="guardsBack"]',
  raidOpen: '[data-action="raidOpen"]:not([disabled])',
  raidMode: '.rdp-mode',
  raidWire: '.rdp-mode-body[data-on="1"] .rdp-wire',
  raidFight: '[data-action="raidPrepFight"]',
  // 시나리오 7 ~ 9 · 첫 제조 · 첫 연구 · 수성군의 방침 (2026-12-17) — 병기 카드 · 장수 줄 · 책략 엠블럼은 계정마다 갈린다(`cueSelect`)
  forgeHot: '.city-hot[data-place="forge"]',
  academyHot: '.city-hot[data-place="academy"]',
  startBtn: '[data-action="startResearch"], [data-modal="forgeStart"] [data-action="startYes"], [data-modal="academyStart"] [data-action="startYes"]',
  resetAcademy: '[data-good="academyReset"]',
  resetForge: '[data-good="forgeReset"]',
  forgedItem: '',
  researchRow: '',
  knownTactic: '',
  // 시나리오 10 · 새로 커진 곳 · 첫 병원 (2026-12-18) — 증축 판의 [증축한다] · 농지의 시간당 군량 · 병원의 현황 칸 · 입원실
  farmRate: '.frm-rate',
  admitDoor: '[data-action="admit"]',
  hospStatus: '.hsp-status .bst-side',
  wardHead: '.hsp-head',
  wardBed: first('.hsp-wrow[data-state="empty"]'),
  // 시나리오 11 (2026-12-18) — 증축 판의 「모든 건물이 최대」 줄 · [증축한다] · 도시 관리의 조건 칸 하나(선택자는 마디가 싣는다)
  allMaxLine: '[data-field="topList"] .cty-up-row',
  upgradeOk: '[data-action="upgradeConfirm"]',
  cond: '',
  // 중원 · 출정록 (2026-12-31) — 중원 메인의 군막 · 옛 전장 자리 · 군막의 두 판과 단추 · 옛 전장의 별과 내 장수
  campHot: '.city-hot[data-place="camp"]',
  ruinsHot: '.city-hot[data-place="ruins"]',
  campSoloPanel: '[data-field="camp-solo"]',
  campTeamPanel: '[data-field="camp-team"]',
  campUnitsDoor: '[data-action="campUnits"]',
  campShopDoor: '[data-action="campShop"]',
  campSoloBtn: '[data-action="campSolo"]',
  campTeamBtn: '[data-action="campTeam"]',
  campBack: '[data-action="campBack"]',
  campStorageDoor: '[data-action="campStorage"]',
  ruinsStars: '.ruins-stars',
  ruinsHero: '[data-action="ruinsHero"]',
  ruinsGo: '[data-action="ruinsGo"]',
  wavesBoard: '[data-field="waves"]',
  wavesGo: '[data-action="wavesGo"]',
  roomMake: '[data-action="arenaMake"]',
  passCells: '.pas-list',
  passHow: '[data-action="passHow"]',
} as const satisfies Record<GuideCue, string> & Record<string, string>;
export type GuideSpot = keyof typeof SPOT_SELECTOR;

/** 계정에 따라 갈리는 표지의 자리 — 첫 강화의 장수 줄 · 보초병으로 권할 장수 줄. 나머지는 `SPOT_SELECTOR` 그대로 */
export function cueSelect(profile: PlayerProfile, cue: GuideCue | null): string | undefined {
  if (cue === 'levelRow') return `.ofc-rows > .ofc-row[data-officer="${lessonOfficer(profile)}"]`;
  if (cue === 'guardRow') return `[data-modal="officerPick"] .ofc-rows > .ofc-row[data-officer="${guardAdvice(profile)?.officer}"]`;
  if (cue === 'forgedItem') return `.mkt-item-cards [data-item="${firstForged(profile)}"]`;
  if (cue === 'researchRow') return `.ofc-rows > .ofc-row[data-officer="${researchLesson(profile)?.officer}"]`;
  return undefined;
}

export interface GuideLine {
  text: string;
  spot?: GuideSpot;
  /** 계정에 따라 달라지는 자리 — 있으면 `SPOT_SELECTOR[spot]` 대신 이것으로 고른다(산 너머의 지은 건물) */
  select?: string;
  /** 가리킨 자리를 덮어도 비켜 서지 않는다 — 두루마리가 제자리(안내하는 사람의 머리 위)에 선다 (2026-12-16 기획자) */
  home?: boolean;
  /** 말풍선이 덮지 말아야 할 곳(선택자) — 빛나는 자리보다 넓을 때. 마디를 넘겨도 말풍선이 한자리에 선다 (2026-12-17 기획자) */
  clear?: string;
}

/** 대본을 고르는 사정 — 화면이 안내를 세우는 순간에 정해 들고 있는다(`useGuide`) */
export interface GuideLineOpts {
  /** 둘러보는 중(`tourActive`) — 「다음은 이것을 누르소서」 마디를 잇는다 */
  tour?: boolean;
  /** 지난 설명 다시 듣기 — 그 자리에서만 뜻이 있는 이끄는 마디를 뺀다 */
  replay?: boolean;
  /** 상대가 사람이다 — 단추가 [전투]가 아니라 [선전포고]다(`sortie.foe`) */
  war?: boolean;
  /** 자리를 비운 사이의 공격 — 안 본 것의 수 · 막은 수 · 중과부적 · 막아 낸 상(`main.defense`) */
  attacks?: DefenseUnseen;
  /** 첫 쪽의 눈 단추 — `none`이면 눈을 말하는 장을 빼고, `some`이면 눈이 없는 까닭을 한 장 더한다(`defense.list`) */
  eyes?: 'all' | 'some' | 'none';
}

/** 기물마다 이끄는 행동 — 기획자가 정한 본보기 (2026-12-16). 화면(`GarrisonPolicyScreen`)이 같은 표로 초록 표지를 단다 */
export const GARRISON_LEAD: Record<PieceType, DefenseStance> = {
  King: 'hold', Rock: 'occupy', Queen: 'advance', Bishop: 'advance', Knight: 'occupy', Pawn: 'assassinate',
};
const stanceLine = (piece: PieceType, text: string): GuideLine =>
  ({ text, spot: 'stance', select: `.gpl-body [data-action="stance"][data-choice="${GARRISON_LEAD[piece]}"]` });
const tutorialRow = (n: number, text: string): GuideLine =>
  ({ text, spot: 'tutorialRow', select: `[data-tutorial="${BASICS_TAB[n]}"]` });

/** 첫 증축에서 건물을 소개하는 차례 — 농지는 두 장(군량 · 도적떼) (2026-12-17 기획자) */
const UPGRADE_TALK = ['palace', 'barracks', 'market', 'academy', 'farm', 'farm2', 'hospital', 'forge'] as const;
const upgradeRow = (...ids: string[]): string => ids.map((b) => `.cty-up-row[data-building="${b}"] .ic, .cty-up-row[data-building="${b}"] .nm`).join(', ');

const honorOf = (honor: GuideHonor): string => t(`guide.honor.${honor}` as StringKey);

/**
 * **옷 · 호칭의 도시 레벨** (2026-12-18 기획자) — 진급 축하를 메인에서 듣기 전에는 앞 단(`guideRankLevel`). 안내가 꺼진 자동화 브라우저는
 * 축하를 안 들으므로 도시 레벨 그대로다
 */
export const rankLevel = (profile: PlayerProfile): number => (guidesEnabled() ? guideRankLevel(profile) : profile.cityLevel);
/** 이 안내에 설 옷의 단 — 진급 축하(`city.lvN`)는 바로 그 새 옷으로 말한다 */
export const guideTierOf = (profile: PlayerProfile, id?: GuideId): GuideHonor => {
  const promo = id ? /^city\.lv(\d+)$/.exec(id) : null;
  return stewardTier(promo ? Math.max(Number(promo[1]), rankLevel(profile)) : rankLevel(profile));
};

/** 이번 증축으로 커진 곳의 이름 — 데이터의 건물 차례로 「 · 」 */
const grownNames = (ids: readonly BuildingId[]): string => ids.map((b) => t(`place.${b}` as StringKey)).join(' · ');
/** 메인에서 커진 곳을 비춘다 — 성 안 건물의 자리, 마을의 것이 있으면 [마을로]도 */
const grownSelect = (ids: readonly BuildingId[]): string => [
  ...ids.filter((b) => !(GUIDE_BUILDINGS as readonly string[]).includes(b)).map((b) => `.city-hot[data-place="${b}"]`),
  ...(ids.some((b) => (GUIDE_BUILDINGS as readonly string[]).includes(b)) ? [SPOT_SELECTOR.gate] : []),
].join(', ');

/** 도시 관리에서 이번에 커진 건물의 줄 */
const cityRows = (ids: readonly BuildingId[]): string => ids.map((b) => `.cty-bld[data-building="${b}"] .ic, .cty-bld[data-building="${b}"] .nm`).join(', ');
/** 도시 관리의 조건 칸 하나 */
const condCell = (kind: string): string => `.cty-cond[data-cond="${kind}"]`;
/** 최고 레벨에 이른 건물마다의 말 — 둘째 마디는 그 건물의 「커졌다」에서 이어지는 것(시나리오 11) */
const MAX_TALK = { palace: 'guide.grown.palace.2', market: 'guide.grown.market.2', farm: 'guide.grown.farm.2' } as const;

/** 안내 하나의 마디들 — 계정 값(호칭 · 도시 이름 · 레벨 상한)을 넣어 지금 언어로 만든다 */
export function guideLines(id: GuideId, profile: PlayerProfile, opts: GuideLineOpts = {}): GuideLine[] {
  const honor = honorOf(guideTierOf(profile, id));
  /** 이끄는 마디 — 다시 듣기에는 빠진다. `tour`는 둘러보는 중에만 */
  const go = (...lines: GuideLine[]): GuideLine[] => (opts.replay ? [] : lines);
  const tour = (...lines: GuideLine[]): GuideLine[] => (opts.tour && !opts.replay ? lines : []);
  const toBack: GuideLine = { text: t('guide.nav.back'), spot: 'backBtn' };
  const toCity: GuideLine = { text: t('guide.nav.city'), spot: 'homeBtn' };
  /** 진급의 둘러보기 — 커진 곳을 짚고, 다 둘러보면 나라에서 내릴 상을 미리 말한다(다음 증축을 하면 닫히므로) */
  const tourLines = (lv: number): GuideLine[] => {
    const grown = cityGrown(profile);
    if (grown.length === 0 || !CITY_TOUR_GIFTS[lv]) return [];
    return [
      { text: t('guide.city.lv3.grown', { list: grownNames(grown) }), ...(opts.replay ? {} : { spot: 'built' as const, select: grownSelect(grown) }) },
      { text: t(`guide.city.tour.${lv}` as StringKey) },
    ];
  };
  switch (id) {
    case 'main.intro':
      return [
        { text: t('guide.main.intro.1', { honor }) },
        { text: t('guide.main.intro.2', { city: profile.cityName }) },
        { text: t('guide.main.intro.3'), spot: 'mail' },
        { text: t('guide.main.intro.4'), spot: 'info' },
        { text: t('guide.main.intro.5'), spot: 'settings' },
        // 둘러보기의 첫 곳 — 가벼운 곳(궁궐 · 장터 · 대자보)부터, 병영은 마지막 (2026-10-23 기획자)
        ...tour({ text: t('guide.main.intro.6'), spot: 'palace' }),
      ];
    // 황제 옹립 (2026-12-17 기획자) — 용병 시장 → 메인(궁궐이 황궁으로) → 궁궐의 표지 → 장수 일람 → 황제 상세 (GDD §5.5)
    case 'merc.emperor':
      return [{ text: t('guide.merc.emperor.1'), spot: 'homeBtn' }];
    case 'emperor':
      return [
        { text: t('guide.emperor.1'), spot: 'palace' },
        { text: t('guide.emperor.2', { cap: MAX_CITY_LEVEL_NO_EMPEROR, lv: MAX_CITY_LEVEL }) },
        { text: t('guide.emperor.3'), spot: 'palace' },
      ];
    case 'palace.emperor':
      return [{ text: t('guide.palace.emperor.1'), spot: 'emperorMark' }, { text: t('guide.palace.emperor.2'), spot: 'officersDoor' }];
    case 'officers.emperor':
      return [{ text: t('guide.officers.emperor.1'), spot: 'emperorRow' }];
    case 'card.emperor':
      return [{ text: t('guide.card.emperor.1'), spot: 'cardStats' }, { text: t('guide.card.emperor.2', { sp: EMPEROR_SP }), spot: 'cardSkill' }];
    // 첫 부상 — 전투에서 다친 장수가 생기고 처음 메인에 왔을 때 (2026-12-17 기획자)
    case 'main.injury':
      return [
        { text: t('guide.main.injury.1', { honor }) },
        // 가리킨 건물을 덮어도 두루마리는 제자리 — 셋째 장은 병영을 (2026-12-17 기획자)
        { text: t('guide.main.injury.2'), ...(opts.replay ? {} : { spot: 'marketHot' as const, home: true }) },
        { text: t('guide.main.injury.3'), ...(opts.replay ? {} : { spot: 'barracks' as const, home: true }) },
      ];
    // 첫 컬렉션 등록 · 완성 (2026-12-17 기획자) — 상세에서는 누르라고 하지 않는다. 등록은 되돌릴 수 없어 스스로 정한다
    case 'merc.register':
      return [{ text: t('guide.merc.register.1'), spot: 'homeBtn' }];
    case 'main.register':
      return [{ text: t('guide.main.register.1'), spot: 'boardHot' }];
    case 'board.collection':
    case 'board.complete':
      return [{ text: t('guide.board.collection.1'), spot: 'collectionDoor' }];
    case 'collection.register':
      return [
        { text: t('guide.collection.register.1') },
        { text: t('guide.collection.register.2'), spot: 'clxSides' },
        ...go({ text: t('guide.collection.register.3'), spot: 'clxReady' }),
      ];
    case 'collection.cardRegister':
      return [{ text: t('guide.collection.cardRegister.1') }, { text: t('guide.collection.cardRegister.2'), spot: 'clxEffect' }];
    case 'collection.registerEnd':
      return [1, 2, 3].map((i) => ({ text: t(`guide.collection.registerEnd.${i}` as StringKey) }));
    case 'merc.complete':
      return [{ text: t('guide.merc.complete.1'), spot: 'homeBtn' }];
    case 'main.complete':
      return [{ text: t('guide.main.complete.1'), spot: 'boardHot' }];
    case 'collection.complete':
      return [{ text: t('guide.collection.complete.1'), spot: 'clxComplete' }];
    case 'collection.cardComplete':
      return [{ text: t('guide.collection.cardComplete.1', { honor }), spot: 'clxEffect' }];
    case 'collection.completeEnd':
      return [1, 2, 3].map((i) => ({ text: t(`guide.collection.completeEnd.${i}` as StringKey) }));
    // 첫 전투 아이템 (2026-12-17 기획자) — 보관함에서 들리고 거둬 본 뒤, 같은 일을 궁궐의 장수 상세에서
    case 'market.bought':
      return [{ text: t('guide.market.bought.1'), spot: 'storageDoor' }];
    case 'storage.item':
      return [{ text: t('guide.storage.item.1') }, ...go({ text: t('guide.storage.item.2'), spot: 'storeItem' })];
    case 'storage.pick':
      return [{ text: t('guide.storage.pick.1'), spot: 'pickFree' }];
    case 'storage.given':
      return [{ text: t('guide.storage.given.1'), spot: 'storeFace' }, { text: t('guide.storage.given.2'), spot: 'storeHeld' }];
    case 'storage.revoked':
      return [{ text: t('guide.storage.revoked.1') }, toCity];
    case 'main.items':
      return [{ text: t('guide.main.items.1'), spot: 'palace' }];
    case 'officers.items':
      return [{ text: t('guide.officers.items.1'), spot: 'freeRow' }];
    case 'card.items':
      return [{ text: t('guide.card.items.1'), spot: 'cardItems' }];
    case 'held.pick':
      return [{ text: t('guide.held.pick.1'), spot: 'heldCell' }, { text: t('guide.held.pick.2'), spot: 'heldDone' }];
    case 'card.itemHeld':
      return [{ text: t('guide.card.itemHeld.1'), spot: 'cardItems' }, { text: t('guide.card.itemHeld.2'), spot: 'cardItems' }];
    case 'held.revoke':
      return [{ text: t('guide.held.revoke.1'), spot: 'heldRevoke' }];
    case 'items.end':
      return [{ text: t('guide.items.end.1') }, { text: t('guide.items.end.2') }];
    // ── 더 찾은 여섯 (2026-12-17 기획자, `Design/안내_총점검_2`) ──
    // 첫 패배 — 위로하고 끝낸다. 어디로도 이끌지 않는다
    case 'main.defeat':
      return [{ text: t('guide.main.defeat.1', { honor }) }, { text: t('guide.main.defeat.2') }];
    // 군량이 모자라다 — 농지를 지었으면 「지으면 더 빨리」 대신 지금 빠르기를 말한다
    case 'grain.short': {
      const farm = buildingLevel(profile, 'farm') > 0;
      return [
        { text: t('guide.grain.short.1'), spot: 'barGrain' },
        { text: farm ? t('guide.grain.short.2farm', { n: grainPerHour(profile, Date.now()) }) : t('guide.grain.short.2'), spot: 'barGrain' },
        { text: t('guide.grain.short.3') },
      ];
    }
    case 'goods.grain':
      return [
        { text: t('guide.goods.grain.1', { gold: grainPackCost(), n: GRAIN_PACK }), spot: 'grainGood' },
        { text: t('guide.goods.grain.2'), spot: 'grainNow' },
      ];
    // 자리를 비운 사이의 공격 — 얼마나 막았나로 갈린다. 훨씬 강한 군대를 막아 냈으면 그 소식이 먼저고, 뚫린 까닭이 중과부적이면 그렇다고 말한다 (2026-12-25)
    case 'main.defense': {
      const { attacks, held, outmatchedHeld, outmatchedFell, grain } = opts.attacks ?? { attacks: 1, held: 1, outmatchedHeld: 0, outmatchedFell: 0, grain: SIEGE_HELD_GRAIN };
      return [
        { text: t('guide.main.defense.1', { honor, n: attacks }) },
        ...(outmatchedHeld > 0 ? [{ text: t('guide.main.defense.strongHeld') }] : outmatchedFell > 0 ? [{ text: t('guide.main.defense.strong', { n: outmatchedFell }) }] : []),
        { text: held >= attacks ? t('guide.main.defense.2all') : held === 0 ? t('guide.main.defense.2none') : t('guide.main.defense.2', { n: held }) },
        ...(grain > 0 ? [{ text: t('guide.main.defense.grain', { n: grain }) }] : []),
        { text: t('guide.main.defense.3'), spot: 'defenseBtn' },
      ];
    }
    case 'defense.list':
      return [
        { text: t('guide.defense.list.1'), ...(opts.replay ? {} : { spot: 'defenseOut' as const }) },
        ...(opts.eyes === 'none' ? [] : [{ text: t('guide.defense.list.2'), ...(opts.replay ? {} : { spot: 'defenseView' as const }) }]),
        ...(opts.eyes === 'some' || opts.replay ? [{ text: t('guide.defense.list.2old') }] : []),
        { text: t('guide.defense.list.3') },
        { text: t('guide.defense.list.4', { honor }) },
      ];
    case 'war.call':
      return [{ text: t('guide.war.call.1', { honor }) }, { text: t('guide.war.call.2', { n: WAR_ANSWER_MS / 60_000 }), spot: 'barracks' }];
    case 'war.inbox':
      return [
        { text: t('guide.war.inbox.1'), spot: 'warMine' },
        { text: t('guide.war.inbox.2'), spot: 'warFight' },
        { text: t('guide.war.inbox.3'), spot: 'warDecline' },
      ];
    case 'merc.dup':
      return [1, 2, 3].map((i) => ({ text: t(`guide.merc.dup.${i}` as StringKey) }));
    // 궁궐이 가득 찼다 — 용병 시장 → 메인 → 궁궐 → 도시 관리. 증축 조건이 다 찼으면 곧장 [증축]으로
    case 'merc.full':
      return [{ text: t('guide.merc.full.1'), spot: 'pullDoor' }, { text: t('guide.merc.full.2'), spot: 'homeBtn' }];
    case 'main.full':
      return [{ text: t('guide.main.full.1'), spot: 'palace' }];
    case 'palace.full':
      return [{ text: t('guide.palace.full.1', { n: poolCap(profile) }), spot: 'poolMark' }, { text: t('guide.palace.full.2'), spot: 'cityDoor' }];
    case 'city.full': {
      const lv = buildingLevel(profile, 'palace');
      const more = Math.max(0, buildingValue('palace', lv + 1) - poolCap(profile));
      return [
        { text: t('guide.city.full.1', { n: more }), spot: 'palaceBuilding' },
        ...go(canUpgradeCity(profile).ok
          ? { text: t('guide.city.full.2go'), spot: 'upgradeDoor' }
          : { text: t('guide.city.full.2'), spot: 'upgradeNeeds' }),
        { text: t('guide.city.full.3') },
      ];
    }
    // 원래 장수 260명을 모두 거느림 — 앞선 100명은 팬 장수 신청 안내, 그 뒤는 축하만 (2026-11-12, meta `milestone.ts`).
    // 신청은 게임 밖(공식 홈페이지)이다 — 운영자가 관리자 화면에서 도시 이름으로 순번 · 시각을 확인한다
    case 'roster.all':
    case 'roster.late': {
      const n = allOfficersMilestone(profile)?.seat ?? 0;
      const lines: GuideLine[] = [
        { text: t('guide.roster.1', { honor }) },
        { text: t('guide.roster.2', { n }) },
      ];
      if (id === 'roster.all') {
        lines.push({ text: t('guide.roster.all.3', { honor, max: FAN_OFFICER_SEATS }) });
        lines.push({ text: t('guide.roster.all.4', { city: profile.cityName }) });
      } else {
        lines.push({ text: t('guide.roster.late.3', { honor, max: FAN_OFFICER_SEATS }) });
      }
      return lines;
    }
    // 건축 · 증축 · 장수 레벨업은 궁궐(`palace.grow`)이 말한다 — 메인은 「궁궐로」만 (2026-10-23)
    case 'city.lv2':
      return [
        { text: t('guide.city.lv2.1', { honor }) },
        { text: t('guide.city.lv2.2'), ...(opts.replay ? {} : { spot: 'cityLv' as const }) },
      ];
    // 둘째 증축의 진급 (2026-12-18 기획자) — 새 옷으로 진급을 알리고, 이번에 커진 곳을 둘러보시면 상이 있다
    case 'city.lv3':
      return [{ text: t('guide.city.promote.3') }, ...tourLines(3)];
    case 'city.lv5':
    case 'city.lv7':
    case 'city.lv9': {
      const lv = Number(id.slice('city.lv'.length));
      const lines: GuideLine[] = [
        { text: t('guide.city.congrats', { honor }) },
        // 이 레벨들은 호칭이 **바뀌는** 자리다(도시 둘씩 한 단) — 군주가 진급했다는 소식이다 (2026-10-22 기획자)
        { text: t(`guide.city.promote.${lv}` as StringKey) },
        { text: t('guide.city.grow', { lv: officerLevelCap(profile) }), spot: 'palace' },
      ];
      if (id === 'city.lv9') lines.push({ text: t('guide.city.lv9.emperor') });
      // 진급 증축마다 커진 곳 둘러보기와 그 상 (2026-12-18 기획자)
      return [...lines, ...tourLines(lv)];
    }
    // 황궁 완성 (시나리오 11) — 옷 · 호칭은 이미 끝 단이라 안 바뀐다. 커진 곳 둘러보기와 그 상은 진급과 같다
    case 'city.lv11':
      return [
        { text: t('guide.city.lv11.1', { honor }) },
        { text: t('guide.city.lv11.2') },
        ...tourLines(11),
        { text: t('guide.city.lv11.3') },
      ];
    case 'town.open':
      return [{ text: t('guide.town.open.1'), spot: 'gate' }];
    case 'field.open':
      return [{ text: t('guide.field.open.1'), spot: 'fieldGate' }, { text: t('guide.field.open.2'), spot: 'fieldGate' }];
    // 중원 (2026-12-31 기획자) — 이끄는 마디는 첫 길을 걷는 사람에게만(`campPath`)
    case 'field.enter':
      return [
        { text: t('guide.field.enter.1') }, { text: t('guide.field.enter.2') },
        ...(campPath(profile) ? go({ text: t('guide.field.enter.3'), spot: 'campHot' }) : []),
      ];
    case 'field.free':
      return [{ text: t('guide.field.free.1') }, { text: t('guide.field.free.2'), spot: 'ruinsHot' }];
    case 'camp.intro': {
      const path = campPath(profile);
      return [
        { text: t('guide.camp.intro.1') },
        { text: t('guide.camp.intro.2'), spot: 'campSoloPanel' },
        // 말풍선을 옮기지 않는다 — 부대 판을 덮어도 제자리 (기획자)
        { text: t('guide.camp.intro.3'), spot: 'campTeamPanel', home: true },
        ...(path === 'solo' || path === 'team' ? go({ text: t('guide.camp.intro.4'), spot: 'campUnitsDoor' }) : []),
      ];
    }
    case 'camp.solo': return [{ text: t('guide.camp.solo.1'), spot: 'campSoloBtn' }];
    case 'camp.team': return [{ text: t('guide.camp.team.1'), spot: 'campTeamBtn', home: true }];
    case 'camp.ready': return [{ text: t('guide.camp.ready.1'), spot: 'campBack' }];
    case 'camp.shop':
      return [{ text: t('guide.camp.shop.1') }, { text: t('guide.camp.shop.2') }, { text: t('guide.camp.shop.3'), spot: 'campStorageDoor' }];
    case 'camp.merit': return [{ text: t('guide.camp.merit.1'), spot: 'campShopDoor' }];
    case 'ruins.intro':
      return [
        { text: t('guide.ruins.intro.1') },
        { text: t('guide.ruins.intro.2'), spot: 'ruinsHero' },
        { text: t('guide.ruins.intro.3'), spot: 'ruinsStars' },
        ...go({ text: t('guide.ruins.intro.4'), spot: 'ruinsGo' }),
      ];
    case 'ruins.lost': return [{ text: t('guide.ruins.lost.1') }, { text: t('guide.ruins.lost.2'), spot: 'ruinsHero', home: true }];
    case 'ruins.won': return [{ text: t('guide.ruins.won.1') }, { text: t('guide.ruins.won.2'), spot: 'homeBtn' }];
    case 'waves.intro':
      return [
        { text: t('guide.waves.intro.1') }, { text: t('guide.waves.intro.2') },
        { text: t('guide.waves.intro.3', { n: MERIT_PER_WAVE }), spot: 'wavesBoard' },
        { text: t('guide.waves.intro.4', { h: WAVES_ABANDON_MS / 3_600_000 }), spot: 'wavesGo' },
      ];
    case 'arena.intro':
      return [
        { text: t('guide.arena.intro.1') }, { text: t('guide.arena.intro.2') }, { text: t('guide.arena.intro.3') },
        { text: t('guide.arena.intro.4'), spot: 'roomMake' },
      ];
    case 'rally.intro':
      return [
        { text: t('guide.rally.intro.1') }, { text: t('guide.rally.intro.2') },
        { text: t('guide.rally.intro.3', { s: CONTROL_MS / 1000 }) },
        { text: t('guide.rally.intro.4'), spot: 'roomMake' },
      ];
    // 출정록을 처음 열었을 때 (2026-12-31)
    case 'pass.intro':
      return [
        { text: t('guide.pass.intro.1') },
        { text: t('guide.pass.intro.2'), spot: 'passCells', home: true },
        { text: t('guide.pass.intro.3'), spot: 'passHow' },
      ];
    case 'town.enter': {
      // 지은 건물만 이어 적고 그 자리를 빛낸다. 하나도 없을 수는 없다(산 너머는 지어야 열린다)
      const built = GUIDE_BUILDINGS.filter((b) => buildingLevel(profile, b) > 0);
      const lines: GuideLine[] = [];
      if (built.length > 0) {
        lines.push({
          text: t('guide.town.enter.list', { list: built.map((b) => t(`place.${b}` as StringKey)).join(' · ') }),
          spot: 'built',
          select: built.map((b) => `.city-hot[data-place="${b}"]`).join(', '),
        });
      }
      lines.push({ text: t('guide.town.enter.1'), spot: 'gate' });
      // 첫 도적떼 — 농지로 이끈다 (2026-12-17 기획자)
      if (firstRaidWaiting(profile.raid)) lines.push(...go({ text: t('guide.town.enter.farm'), spot: 'farmHot' }));
      return lines;
    }
    case 'tour.market':
      return [{ text: t('guide.tour.market'), spot: 'marketHot' }];
    case 'tour.board':
      return [{ text: t('guide.tour.board'), spot: 'boardHot' }];
    case 'tour.barracks':
      return [{ text: t('guide.tour.barracks'), spot: 'barracks' }];
    // 장터 (2026-12-16) — 금화 충전 → 용병 시장 → 도시 물자 → 전투 아이템. 홈으로 돌아올 때마다 다음 문을 가리킨다
    case 'market.intro':
      return [{ text: t('guide.market.intro.1') }, ...tour({ text: t('guide.market.intro.2'), spot: 'goldDoor' })];
    case 'market.gold':
      return [{ text: t('guide.market.gold.1') }, ...tour(toBack)];
    case 'market.toMerc':
      return [{ text: t('guide.market.toMerc.1'), spot: 'mercDoor' }];
    case 'market.toGoods':
      return [{ text: t('guide.market.toGoods.1'), spot: 'goodsDoor', home: true }];
    case 'market.goods':
      return [{ text: t('guide.market.goods.1') }, ...tour(toBack)];
    case 'market.toItems':
      return [{ text: t('guide.market.toItems.1'), spot: 'itemsDoor', home: true }];
    case 'board.intro':
      return [{ text: t('guide.board.intro.1') }, ...tour({ text: t('guide.board.intro.2'), spot: 'collectionDoor' })];
    case 'collection.intro':
      return [{ text: t('guide.collection.intro.1') }, { text: t('guide.collection.intro.2') }, ...tour(toBack)];
    case 'board.toRanking':
      return [{ text: t('guide.board.toRanking.1'), spot: 'rankingDoor' }];
    case 'ranking.intro':
      return [{ text: t('guide.ranking.intro.1') }, ...tour(toCity)];
    // ── 시나리오 4 ~ 6 — 첫 증축 · 첫 강화 · 마을과 첫 도적떼 (2026-12-17 기획자) ──
    // 선물은 우편으로 온다 — 결과 화면 → 메인의 우편함 → 받고 나면 궁궐로
    case 'result.gift':
      return [{ text: t('guide.result.gift.1', { honor }) }, { text: t('guide.result.gift.2'), spot: 'homeBtn' }];
    case 'city.gift':
      return [{ text: t('guide.city.gift.1', { honor }) }, { text: t('guide.city.gift.2'), spot: 'mail' }];
    case 'city.giftGo':
      return [{ text: t('guide.city.giftGo.1', { honor }) }, { text: t('guide.city.giftGo.2'), spot: 'palace' }];
    // 건물 일곱을 하나씩 — 말하는 동안 그 줄의 그림과 이름이 1초에 한 번 초록으로 빛난다(`style.css`)
    case 'upgrade.pick':
      return [
        ...UPGRADE_TALK.map((b): GuideLine => ({ text: t(`guide.upgrade.pick.${b}` as StringKey), ...(opts.replay ? {} : { spot: 'upgradeRow' as const, select: upgradeRow(b === 'farm2' ? 'farm' : b), ...(b.startsWith('farm') ? { home: true } : {}) }) })),
        ...go({ text: t('guide.upgrade.pick.go'), spot: 'upgradeRow', select: upgradeRow('farm', 'forge', 'academy') }),
      ];
    // ── 시나리오 10 — 둘째 증축 · 새로 커진 곳 둘러보기 · 첫 병원 (2026-12-18 기획자) ──
    case 'upgrade.palace':
      return [
        { text: t('guide.upgrade.palace.1'), ...(opts.replay ? {} : { spot: 'upgradeRow' as const, select: upgradeRow('palace') }) },
        { text: t('guide.upgrade.palace.2', { n: UPGRADE_PICKS - 1 }), ...(opts.replay ? {} : { spot: 'upgradeRow' as const, select: '.cty-up-row:not([data-forced]):not([data-maxed="1"]) .nm' }) },
      ];
    case 'city.promoted':
      return [{ text: t('guide.city.promoted.1'), spot: 'homeBtn' }];
    // ── 시나리오 11 — 셋째 증축부터 · 최고 레벨 건물 · 마지막 증축 · 황궁 (2026-12-18 기획자) ──
    case 'upgrade.free':
      return [
        { text: t('guide.upgrade.free.1'), ...(opts.replay ? {} : { spot: 'upgradeRow' as const, select: '.cty-up-row:not([data-maxed="1"]) .nm', home: true }) },
        { text: t('guide.upgrade.free.2') },
      ];
    case 'upgrade.maxed':
      return [{ text: t('guide.upgrade.maxed.1'), ...(opts.replay ? {} : { spot: 'upgradeRow' as const, select: '.cty-up-row[data-maxed="1"] .ic, .cty-up-row[data-maxed="1"] .nm', home: true }) }];
    case 'upgrade.last':
      return [{ text: t('guide.upgrade.last.1') }, { text: t('guide.upgrade.last.2') }];
    case 'upgrade.top':
      return [
        { text: t('guide.upgrade.top.1'), ...(opts.replay ? {} : { spot: 'allMaxLine' as const, home: true }) },
        ...go({ text: t('guide.upgrade.top.2'), spot: 'upgradeOk' }),
      ];
    // 진급이 아닌 증축을 마쳤다 — 그 자리에서. Lv10에는 장수 레벨 상한이 그대로라 그 줄 대신 황제 이야기
    case 'city.grew':
    case 'city.top': {
      const grown = upgradeGrown(profile);
      const head: GuideLine = { text: t('guide.city.grew.1', { list: grownNames(grown) }), ...(opts.replay || grown.length === 0 ? {} : { spot: 'built' as const, select: cityRows(grown) }) };
      if (id === 'city.grew') return [head, { text: t('guide.city.grew.2', { lv: officerLevelCap(profile) }) }];
      return [head, { text: t('guide.city.top.1', { honor }) }, { text: t(hasEmperor(profile) ? 'guide.city.top.emperor' : 'guide.city.top.noEmperor', { n: upgradeCost(profile.cityLevel) ?? 0 }) }];
    }
    case 'city.noEmperor':
      return [{ text: t('guide.city.noEmperor.1'), ...(opts.replay ? {} : { spot: 'cond' as const, select: condCell('emperor') }) }, { text: t('guide.city.noEmperor.2') }];
    case 'city.needTop':
      return [{ text: t('guide.city.needTop.1'), ...(opts.replay ? {} : { spot: 'cond' as const, select: condCell('topOfficers') }) }, { text: t('guide.city.needTop.2') }];
    case 'city.needOfficers':
    case 'city.needWins':
    case 'city.needMaterials': {
      const kind = id === 'city.needOfficers' ? 'officers' : id === 'city.needWins' ? 'wins' : 'materials';
      return [{ text: t(`guide.${id}.1`), ...(opts.replay ? {} : { spot: 'cond' as const, select: condCell(kind) }) }];
    }
    // 총정리에서 찾은 빈자리 (2026-12-18 기획자)
    case 'main.dailyWin':
      return [{ text: t('guide.main.dailyWin.1', { honor }) }, { text: t('guide.main.dailyWin.2'), spot: 'mail' }];
    case 'card.maxed':
      return [{ text: t('guide.card.maxed.1') }, { text: t('guide.card.maxed.2') }];
    case 'main.surplus':
      return [{ text: t('guide.main.surplus.1', { honor, n: surplusOf(profile) }) }, { text: t('guide.main.surplus.2'), spot: 'marketHot' }];
    case 'market.toSurplus':
      return [{ text: t('guide.market.toSurplus.1'), spot: 'mercDoor' }];
    case 'merc.surplus':
      return [
        { text: t('guide.merc.surplus.1'), ...(opts.replay ? {} : { spot: 'surplusPacks' as const }) },
        { text: t('guide.merc.surplus.2', { a: surplusCost('A'), s: surplusCost('S') }) },
      ];
    case 'raid.looted':
      return [{ text: t('guide.raid.looted.1') }, { text: t('guide.raid.looted.2'), ...(opts.replay ? {} : { spot: 'guardsOpen' as const }) }];
    case 'main.sTutorial': {
      const news = sTutorialNews(profile);
      return [
        { text: t('guide.main.sTutorial.1', { honor, list: news.map((o) => pickOfficerNameById(o, o)).join(' · ') }) },
        { text: t('guide.main.sTutorial.2'), spot: 'barracks' },
      ];
    }
    case 'city.crowned':
      return [{ text: t('guide.city.crowned.1'), spot: 'homeBtn' }];
    case 'max.palace':
    case 'max.barracks':
    case 'max.market':
    case 'max.academy':
    case 'max.farm':
    case 'max.hospital':
    case 'max.forge': {
      const b = id.slice('max.'.length) as BuildingId;
      const n = b === 'palace' ? poolCap(profile) : b === 'barracks' ? grainCap(profile) : b === 'farm' ? farmRate(profile) : b === 'hospital' ? hospitalRooms(profile) : 0;
      const lines: GuideLine[] = [{ text: t(`guide.${id}.1`, { n }) }];
      // 궁궐 — 진급 둘러보기에서 다 지었으면 장수 레벨 상한도(「커졌다」의 둘째 마디)
      if (b === 'palace' && cityGrown(profile).includes('palace')) lines.push({ text: t(MAX_TALK.palace, { lv: officerLevelCap(profile) }), spot: 'officersDoor' });
      if (b === 'market') lines.push(...go({ text: t(MAX_TALK.market), spot: 'itemsDoor' }));
      if (b === 'farm') lines.push({ text: t(MAX_TALK.farm, { n: buildingLevel(profile, 'farm') }), spot: 'guardsOpen' });
      if (b === 'academy' || b === 'forge') lines.push(...go({ text: t(b === 'forge' ? 'guide.building.forge.3' : 'guide.building.academy.3'), spot: 'researchDoor' }));
      return lines;
    }
    case 'grown.palace':
      return [
        { text: t('guide.grown.palace.1', { n: poolCap(profile) }), spot: 'poolMark' },
        { text: t('guide.grown.palace.2', { lv: officerLevelCap(profile) }), spot: 'officersDoor' },
      ];
    case 'grown.barracks':
      // 하루 첫 승리의 전투 아이템은 병영과 상관없이 도시 Lv3부터 — 첫 상이 왔을 때 메인에서 알린다(`main.dailyWin`, 2026-12-18 기획자)
      return [{ text: t('guide.grown.barracks.1', { n: grainCap(profile) }), spot: 'barGrain' }];
    case 'grown.market':
      return [{ text: t('guide.grown.market.1') }, ...go({ text: t('guide.grown.market.2'), spot: 'itemsDoor' })];
    case 'grown.academy':
    case 'grown.forge':
      return [{ text: t(`guide.${id}.1`) }, ...go({ text: t(id === 'grown.forge' ? 'guide.building.forge.3' : 'guide.building.academy.3'), spot: 'researchDoor' })];
    case 'grown.farm': {
      const n = buildingLevel(profile, 'farm');
      return [{ text: t('guide.grown.farm.1', { n: farmRate(profile) }), spot: 'farmRate' }, { text: t('guide.grown.farm.2', { n }), spot: 'guardsOpen' }];
    }
    case 'grown.hospital':
      return [{ text: t('guide.grown.hospital.1', { n: hospitalRooms(profile) }) }];
    case 'hospital.ward': {
      const now = Date.now();
      const waiting = Object.values(profile.roster).some((o) => isInjured(o, now) && !isHealing(o, now));
      const bed = freeRooms(profile, now) > 0 && !opts.replay ? { spot: 'wardBed' as const } : {};
      return [
        { text: t('guide.hospital.ward.1'), ...(opts.replay ? {} : { spot: 'wardHead' as const }) },
        { text: t('guide.hospital.ward.2', { n: HEAL_MS / 60_000, m: (ROOM_CYCLE_MS - HEAL_MS) / 60_000 }) },
        { text: t(waiting ? 'guide.hospital.ward.admit' : 'guide.hospital.ward.later'), ...bed },
      ];
    }
    case 'grown.gift': {
      // 와 있는 상 — 다시 듣기에서는 지금 레벨의 것
      const kind = tourGiftWaiting(profile);
      const lv = Number(Object.entries(CITY_TOUR_GIFTS).find(([, g]) => g.kind === kind)?.[0] ?? profile.cityLevel);
      const key = CITY_TOUR_GIFTS[lv] ? `guide.grown.gift.${lv}` : 'guide.grown.gift.3';
      return [{ text: t('guide.grown.gift.1', { honor }) }, { text: t(key as StringKey), spot: 'mail' }];
    }
    case 'city.upgraded':
      return [{ text: t('guide.city.upgraded.1'), spot: 'homeBtn' }];
    case 'level.gift':
      return [{ text: t('guide.level.gift.1') }, { text: t('guide.level.gift.2'), spot: 'mail' }];
    // 첫 도적떼를 치르고 농지를 나왔다 — 철조망 선물 · 처음부터 「사용」(도적단 퇴치 화면의 기본값) · 우편함
    case 'wire.gift':
      return [{ text: t('guide.wire.gift.1', { honor, n: WIRE_GIFT }) }, { text: t('guide.wire.gift.2') }, { text: t('guide.wire.gift.3'), spot: 'mail' }];
    case 'main.level':
      return [{ text: t('guide.main.level.1'), spot: 'palace' }];
    case 'palace.level':
      return [{ text: t('guide.palace.level.1'), spot: 'officersDoor' }];
    case 'officers.level': {
      const name = pickOfficerNameById(lessonOfficer(profile) ?? '', '');
      const select = cueSelect(profile, 'levelRow');
      return [{ text: t('guide.officers.level.1', { name }), spot: 'levelRow', ...(select ? { select } : {}) }];
    }
    case 'card.level': {
      const who = lessonOfficer(profile);
      const level = (who && profile.roster[who]?.level) || 1;
      return [{ text: t('guide.card.level.1', { n: cardsToLevelUp(level) ?? 0 }), spot: 'cardLevels' }, { text: t('guide.card.level.2'), spot: 'cardLevels' }];
    }
    case 'levelUp.pick':
      return [
        { text: t('guide.levelUp.pick.1'), spot: 'lvuStat' },
        { text: t('guide.levelUp.pick.2'), spot: 'lvuTactic', home: true },
        ...go({ text: t('guide.levelUp.pick.3'), spot: 'lvuOk' }),
      ];
    case 'card.leveled':
      return [
        { text: t('guide.card.leveled.1', { honor }) },
        { text: t('guide.card.leveled.2') },
        { text: t('guide.card.leveled.3') },
        ...go({ text: t('guide.card.leveled.4'), spot: 'cardClose' }),
      ];
    case 'raid.first':
      return [{ text: t('guide.raid.first.1', { honor }), spot: 'raidLine' }, { text: t('guide.raid.first.2'), spot: 'guardsOpen' }];
    case 'raid.guard':
      return [{ text: t('guide.raid.guard.1'), spot: 'guardSlot' }];
    case 'raid.pick': {
      const select = cueSelect(profile, 'guardRow');
      return [{ text: t('guide.raid.pick.1'), spot: 'guardRow', ...(select ? { select } : {}) }];
    }
    case 'raid.ready':
      return [{ text: t('guide.raid.ready.1'), spot: 'guardsBack' }];
    case 'raid.weak':
      return [{ text: t('guide.raid.weak.1') }];
    case 'raid.go':
      return [{ text: t('guide.raid.go.1'), spot: 'raidOpen' }];
    case 'raid.auto':
      return [{ text: t('guide.raid.auto.1'), spot: 'raidMode' }, { text: t('guide.raid.auto.2'), spot: 'raidFight' }];
    case 'raid.after': {
      // 도적단 퇴치 화면에서 — [직접 전투]로 펴 놓은 판을 안 덮는 한자리에서 넉 장을 말한다 (2026-12-17 기획자)
      const clear = opts.replay ? {} : { clear: SPOT_SELECTOR.raidMode };
      const spot = (s: 'raidMode' | 'raidWire'): Partial<GuideLine> => (opts.replay ? {} : { spot: s });
      return [
        { text: t('guide.raid.after.1', { honor }), ...clear },
        { text: t('guide.raid.after.2'), ...clear },
        { text: t('guide.raid.after.3'), ...spot('raidMode'), ...clear },
        { text: t('guide.raid.after.4'), ...spot('raidWire'), ...clear },
      ];
    }
    case 'city.ready':
      return [
        { text: t('guide.city.ready.1', { honor }) },
        { text: t('guide.city.ready.2'), spot: 'palace' },
      ];
    case 'city.readyTop':
      return [
        { text: t('guide.city.readyTop.1', { honor }) },
        { text: t('guide.city.readyTop.2'), spot: 'palace' },
      ];
    case 'palace.grow':
      return [
        { text: t('guide.palace.grow.1', { n: UPGRADE_PICKS }), spot: 'cityDoor' },
        { text: t('guide.palace.grow.2'), spot: 'cityDoor' },
        { text: t('guide.palace.grow.3', { lv: officerLevelCap(profile) }), spot: 'officersDoor' },
        { text: t('guide.palace.grow.4') },
      ];
    // 첫 증축의 길 — 궁궐에서 [도시 관리], 도시 관리에서 [도시 증축] (2026-11-13 기획자 — 2026-11-23 [건물 관리]가 없어지며 한 걸음 줄었다)
    case 'palace.upgrade':
      return [{ text: t('guide.palace.upgrade.1'), spot: 'cityDoor' }];
    case 'city.upgrade':
      return [{ text: t('guide.city.upgrade.1'), spot: 'upgradeDoor' }];
    // 농지 (2026-11-14) — 보초병 배치 판을 가리키고(2026-11-16 [보초병 관리] 걸음을 걷었다 — 판에서 바로 세운다), 보초병을 부대에 넣으면 빠진다는 것(편성에서 처음 부딪혔다)
    case 'building.farm':
      return [
        { text: t('guide.building.farm.1') },
        { text: t('guide.building.farm.2'), spot: 'guardsDoor' },
        { text: t('guide.building.farm.3') },
      ];
    // 첫 병원 (2026-12-18 기획자) — 무엇을 하는 곳 · 위 판의 두 칸 · 저절로 안 낫는다 · [입원시키기]
    case 'building.hospital':
      return [
        { text: t('guide.building.hospital.1') },
        { text: t('guide.building.hospital.panel'), ...(opts.replay ? {} : { spot: 'hospStatus' as const }) },
        { text: t('guide.building.hospital.2') },
        ...go({ text: t('guide.building.hospital.go'), spot: 'admitDoor' }),
      ];
    // ── 시나리오 7 ~ 9 — 첫 대장간 · 첫 태학 · 장터의 초기화 (2026-12-17 기획자) ──
    case 'building.forge':
    case 'building.academy':
      return [{ text: t(`guide.${id}.1`) }, { text: t(`guide.${id}.2`) }, ...go({ text: t(`guide.${id}.3`), spot: 'researchDoor' })];
    case 'forge.room':
    case 'academy.room':
      return [{ text: t(`guide.${id}.1`) }, { text: t(`guide.${id}.2`) }, ...go({ text: t(`guide.${id}.3`), spot: 'startBtn' })];
    case 'forge.started':
      return [{ text: t('guide.forge.started.1', { n: forgeResearchMs(profile, forgeOf(profile).research?.startedAt ?? 0) / 60_000 }) }, { text: t('guide.forge.started.2') }];
    case 'academy.started':
      return [{ text: t('guide.academy.started.1', { n: researchMs(profile, academyOf(profile).research?.startedAt ?? 0) / 60_000 }) }, { text: t('guide.academy.started.2') }];
    case 'town.forge':
      return [{ text: t('guide.town.forge.1'), spot: 'forgeHot' }];
    case 'town.academy':
      return [{ text: t('guide.town.academy.1'), spot: 'academyHot' }];
    case 'town.market':
      return [{ text: t('guide.town.market.1'), spot: 'gate' }];
    case 'main.market':
      return [{ text: t('guide.main.market.1'), spot: 'marketHot' }];
    case 'market.toReset':
      return [{ text: t('guide.market.toReset.1'), spot: 'goodsDoor', home: true }];
    // 둘째 장에서 `GoodsView`가 쪽을 넘긴다 — 제조 초기화는 둘째 쪽에 있다
    case 'goods.reset':
      return [
        // 두루마리는 늘 문관 바로 위 — 가리킨 줄을 피해 올라가지 않는다 (2026-12-17 기획자)
        { text: t('guide.goods.reset.1'), spot: 'resetAcademy', home: true },
        { text: t('guide.goods.reset.2'), spot: 'resetForge', home: true },
        { text: t('guide.goods.reset.3') },
        { text: t('guide.goods.reset.4') },
      ];
    // 첫 제조 — 대장장이가 궁성의 선물을 말하고, 그 금화로 만든 병기를 사 본다. 그 뒤는 첫 전투 아이템의 길(`market.bought`)이 잇는다
    case 'forge.first':
      return [{ text: t('guide.forge.first.1') }, { text: t('guide.forge.first.2'), spot: 'homeBtn' }];
    case 'craft.gift':
      return [{ text: t('guide.craft.gift.1', { honor, n: FORGE_GIFT_GOLD }) }, { text: t('guide.craft.gift.2'), spot: 'mail' }];
    case 'main.craft':
      return [{ text: t('guide.main.craft.1'), spot: 'marketHot' }];
    case 'market.toForged':
      return [{ text: t('guide.market.toForged.1'), spot: 'itemsDoor', home: true }];
    case 'items.forged': {
      const item = itemById.get(firstForged(profile) ?? '');
      const select = cueSelect(profile, 'forgedItem')!;
      const at = opts.replay ? {} : { spot: 'forgedItem' as const, select };
      return [{ text: t('guide.items.forged.1', { item: item ? itemName(item) : '' }), ...at }, { text: t('guide.items.forged.2'), ...at }];
    }
    // 첫 연구 — 그 책략을 익힌 장수가 있을 때만 장수 상세까지 이끈다
    case 'research.done':
      return [{ text: t('guide.research.done.1', { honor }) }, { text: t('guide.research.done.2') }];
    case 'main.research':
      return [{ text: t('guide.main.research.1'), spot: 'palace' }];
    case 'officers.research':
      return [{ text: t('guide.officers.research.1', { name: pickOfficerNameById(researchLesson(profile)?.officer ?? '', '') }), spot: 'researchRow', select: cueSelect(profile, 'researchRow')! }];
    case 'card.research': {
      const tactic = academyOf(profile).done[0]?.tactic ?? '';
      const at = opts.replay ? {} : { spot: 'knownTactic' as const, select: `.ofcard [data-tactic="${tactic}"]` };
      return [{ text: t('guide.card.research.1', { tactic: pickTacticNameById(tactic, '') }), ...at }, { text: t('guide.card.research.2'), ...at }];
    }
    case 'academy.nobody':
      return [{ text: t('guide.academy.nobody.1') }, { text: t('guide.academy.nobody.2') }];
    // 수성군의 책략 · 고유기술 방침 — 강화한 장수가 생긴 뒤 병영에서
    case 'barracks.policy':
      return [{ text: t('guide.barracks.policy.1') }, { text: t('guide.barracks.policy.2'), spot: 'prepareDoor' }];
    case 'squads.policy':
      return [{ text: t('guide.squads.policy.1'), spot: 'defenseDoor' }];
    case 'squadEdit.policy':
      return [{ text: t('guide.squadEdit.policy.1'), spot: 'toDeploy' }];
    case 'garrison.more':
      return [{ text: t('guide.garrison.more.1'), spot: 'policyNext' }];
    case 'garrison.tactic':
    case 'garrison.skill': {
      const squad = profile.squads.find((s) => s.role === 'defense');
      const open = squad && (id === 'garrison.tactic' ? tacticsTabOpen(profile, squad) : skillsTabOpen(squad));
      return open || opts.replay
        ? [{ text: t(`guide.${id}.1`) }, { text: t(`guide.${id}.2` as StringKey, { save: t('gp.save') }) }]
        : [{ text: t(`guide.${id}.off`) }];
    }

    // ── 1차 묶음 — 첫 판과 첫 레벨업까지 (2026-10-22 기획자) ──
    case 'barracks.intro':
      return [
        { text: t('guide.barracks.intro.1', { honor }) },
        { text: t('guide.barracks.intro.2'), spot: 'prepareDoor' },
        ...go({ text: t('guide.barracks.intro.3'), spot: 'tutorialDoor' }),
      ];
    case 'barracks.sortieOpen':
      return [
        { text: t('guide.barracks.sortieOpen.1'), spot: 'tutorialNext' },
        { text: t('guide.barracks.sortieOpen.2'), spot: 'tutorialNext' },
        { text: t('guide.barracks.sortieOpen.3'), spot: 'tutorialDoor' },
        ...go({ text: t('guide.barracks.sortieOpen.4'), spot: 'prepareDoor' }),
      ];
    case 'barracks.prepare':
      return [{ text: t('guide.barracks.prepare.1'), spot: 'prepareDoor' }];
    case 'tutorial.list':
      return [
        { text: t('guide.tutorial.list.1'), spot: 'basic1' },
        { text: t('guide.tutorial.list.2') },
        ...go({ text: t('guide.tutorial.list.3'), spot: 'homeBtn' }),
      ];
    // 판을 마치고 목록에 왔다 — 마친 판 정리 · 다음 판 소개 (2026-12-16 시나리오 2)
    case 'tutorial.recap1':
    case 'tutorial.recap2':
    case 'tutorial.recap3':
    case 'tutorial.recap4': {
      const n = Number(id.slice(-1));
      return [tutorialRow(n - 1, t(`guide.${id}.1`)), tutorialRow(n, t(`guide.${id}.2`))];
    }
    case 'tutorial.allDone':
      return [{ text: t('guide.tutorial.allDone.1') }, { text: t('guide.tutorial.allDone.2'), spot: 'backBtn' }];
    case 'tutorial.pages':
      return [{ text: t('guide.tutorial.pages.1'), spot: 'tutorialTurn' }, { text: t('guide.tutorial.pages.2') }];
    case 'squads.intro':
      return [
        { text: t('guide.squads.intro.1') },
        { text: t('guide.squads.intro.2') },
        ...go({ text: t('guide.squads.intro.3'), spot: 'attackDoor' }),
      ];
    // 첫 편성 (2026-11-13, 12-16 기획자) — 병영의 무관이 한 걸음씩. 걸음은 meta `pendingGuide`가 화면 사정(`ctx`)으로 고른다
    case 'squadEdit.king':
      return [
        { text: t('guide.squadEdit.king.1') },
        { text: t('guide.squadEdit.king.2'), spot: 'pick0' },
      ];
    case 'officerPick.intro':
      return [{ text: t('guide.officerPick.intro.1'), spot: 'pickRow' }];
    case 'squadEdit.rock':
      return [{ text: t('guide.squadEdit.rock.1'), spot: 'pick1' }];
    case 'squadEdit.queen':
      return [
        { text: t('guide.squadEdit.queen.1'), spot: 'queenPiece' },
        { text: t('guide.squadEdit.queen.2'), spot: 'pick2' },
      ];
    case 'squadEdit.deploy':
      return [{ text: t('guide.squadEdit.deploy.1'), spot: 'pick3' }, { text: t('guide.squadEdit.deploy.2'), spot: 'toDeploy' }];
    case 'squadEdit.saveAsk':
      return [{ text: t('guide.squadEdit.saveAsk.1'), spot: 'saveOk' }];
    // 배치 — 장수를 누르고 설 칸을 누른다. King을 한 번 세워 보면 판 전체로 물러나 적의 자리 · 군량고를 가리킨다(`SquadDeployScreen`의 `whole`)
    case 'squadDeploy.intro':
      return [{ text: t('guide.squadDeploy.intro.1') }, { text: t('guide.squadDeploy.intro.2'), spot: 'kingCell' }];
    case 'squadDeploy.pick':
      return [{ text: t('guide.squadDeploy.pick.1'), spot: 'kingCell' }];
    case 'squadDeploy.done':
      return [
        { text: t('guide.squadDeploy.done.1'), spot: 'rangeCells' },
        { text: t('guide.squadDeploy.done.2'), spot: 'enemyCells' },
        { text: t('guide.squadDeploy.done.3'), spot: 'ourDepot' },
        { text: t('guide.squadDeploy.done.4'), spot: 'deploySave' },
      ];
    case 'squads.defense':
      return [{ text: t('guide.squads.defense.1'), spot: 'defenseDoor' }];
    case 'squadEdit.garrison':
      return [
        { text: t('guide.squadEdit.garrison.1', { honor }) },
        { text: t('guide.squadEdit.garrison.2'), spot: 'pick0' },
        { text: t('guide.squadEdit.garrison.3'), spot: 'toDeploy' },
      ];
    case 'squadDeploy.garrison':
      return [
        { text: t('guide.squadDeploy.garrison.1') },
        { text: t('guide.squadDeploy.garrison.2') },
        { text: t('guide.squadDeploy.garrison.3'), spot: 'deploySave' },
      ];
    case 'garrison.ask':
      return [{ text: t('guide.garrison.ask.1'), spot: 'policyOk', home: true }];
    case 'garrison.intro':
      return [{ text: t('guide.garrison.intro.1') }, stanceLine('King', t('guide.garrison.intro.2'))];
    case 'garrison.rock': return [stanceLine('Rock', t('guide.garrison.rock.1'))];
    case 'garrison.queen': return [stanceLine('Queen', t('guide.garrison.queen.1'))];
    case 'garrison.bishop': return [stanceLine('Bishop', t('guide.garrison.bishop.1'))];
    case 'garrison.knight': return [stanceLine('Knight', t('guide.garrison.knight.1'))];
    case 'garrison.pawn': return [stanceLine('Pawn', t('guide.garrison.pawn.1'))];
    case 'garrison.save':
      return [
        { text: t('guide.garrison.save.1'), spot: 'policyNext' },
        ...go({ text: t('guide.garrison.save.2'), spot: 'savePolicy' }),
      ];
    case 'squads.march':
      return [{ text: t('guide.squads.march.1'), spot: 'marchDoor' }];

    // ── 첫 판 점검으로 채운 빈자리 (2026-11-14) ──
    case 'city.intro':
      return [
        { text: t('guide.city.intro.0'), spot: 'upgradeDoor' },
        { text: t('guide.city.intro.1'), spot: 'upgradeNeeds' },
        ...go({ text: t('guide.city.intro.2'), spot: 'palaceRow' }),
      ];
    case 'city.building':
      return [{ text: t('guide.city.building.1') }, ...go({ text: t('guide.city.building.2'), spot: 'peekClose' })];
    case 'city.home':
      return [{ text: t('guide.city.home.1'), spot: 'homeBtn' }];
    case 'siege.intro':
      return [
        { text: t('guide.siege.intro.1'), spot: 'nearFoe' },
        { text: t('guide.siege.intro.2') },
        { text: t('guide.siege.intro.3') },
      ];
    case 'market.merc':
      return [
        { text: t('guide.market.merc.1'), spot: 'pullDoor' },
        { text: t('guide.market.merc.2') },
        ...tour(toBack),
      ];
    case 'officers.intro':
      return [
        { text: t('guide.officers.intro.1') },
        ...go({ text: t('guide.officers.intro.2'), spot: 'officerRow' }),
      ];
    case 'officers.back':
      return [{ text: t('guide.officers.back.1'), spot: 'backBtn' }];
    case 'palace.toCity':
      return [{ text: t('guide.palace.toCity.1'), spot: 'cityDoor' }];
    case 'officer.card':
      return [
        { text: t('guide.officer.card.1'), spot: 'cardStats' },
        { text: t('guide.officer.card.2'), spot: 'cardStats' },
        { text: t('guide.officer.card.3'), spot: 'cardLevel' },
        { text: t('guide.officer.card.4'), spot: 'cardSkill' },
        { text: t('guide.officer.card.5'), spot: 'cardLevels' },
        ...go({ text: t('guide.officer.card.6'), spot: 'cardClose' }),
      ];
    case 'market.items':
      return [{ text: t('guide.market.items.1') }, { text: t('guide.market.items.2') }, ...tour(toCity)];
    case 'sortie.intro':
      return [{ text: t('guide.sortie.intro.1') }, { text: t('guide.sortie.intro.2'), spot: 'nearFoe' }];
    case 'sortie.foe':
      return [{ text: t('guide.sortie.foe.1') }, { text: t(opts.war ? 'guide.sortie.foe.war' : 'guide.sortie.foe.2'), spot: 'foeGo' }];
    case 'result.first':
      return [{ text: t('guide.result.first.1', { honor }), spot: 'rewards' }];
    case 'result.home':
      return [{ text: t('guide.result.home.1'), spot: 'homeBtn' }];
    case 'palace.intro':
      return [{ text: t('guide.palace.intro.1') }, ...tour({ text: t('guide.palace.intro.2'), spot: 'officersDoor' })];
    case 'officer.levelup':
      return [
        { text: t('guide.officer.levelup.1'), spot: 'levelSeal' },
        { text: t('guide.officer.levelup.2') },
      ];
  }
}

/**
 * **안내마다 더 기다릴 것** (2026-11-14) — 장수 일람의 안내(레벨업 · 부상)는 장수 상세가 떠 있는 동안 서지 않는다. 앱이 세우는 화면 안내라
 * 상세가 열렸는지 모르는데, 상세 위로 들어오면 단추가 상세 밑에 깔려 넘길 수 없었다(상세의 안내 `officer.card`도 그 뒤에 막혔다)
 */
export const GUIDE_HOLD: Partial<Record<GuideId, string>> = {
  'officers.intro': '#frame .ofcard', 'officer.levelup': '#frame .ofcard',
  'officers.emperor': '#frame .ofcard', 'officers.items': '#frame .ofcard',
  'officers.back': '#frame .ofcard',
  // 모집 · 구매의 축하 무대가 걷힌 뒤에 — `data-modal`은 무대가 다 열린 뒤에야 붙어, 걸어오는 동안 어둠 밑에 섰다 (2026-12-17)
  'merc.emperor': '#frame .cel-back',
  'merc.register': '#frame .cel-back',
  'merc.complete': '#frame .cel-back',
  'market.bought': '#frame .cel-back',
  'merc.dup': '#frame .cel-back',
  'merc.full': '#frame .cel-back',
  // 결과 두루마리의 마지막 장이 펴지면 (2026-12-16)
  'result.home': '#frame .brs-frame[data-last="0"]',
  'result.gift': '#frame .brs-frame[data-last="0"]',
  // 증축의 축하 무대 · 강화의 축하 무대 · 장수 상세가 걷힌 뒤에 (2026-12-17)
  'city.upgraded': '#frame .cel-back',
  'city.grew': '#frame .cel-back', 'city.top': '#frame .cel-back', 'city.crowned': '#frame .cel-back',
  'card.leveled': '#frame .cel-back',
  'officers.level': '#frame .ofcard',
  // 우편함을 열어 둔 채 다음 말이 서지 않게
  'level.gift': '#frame [data-modal="mail"]', 'main.level': '#frame [data-modal="mail"]', 'city.giftGo': '#frame [data-modal="mail"]',
  'wire.gift': '#frame [data-modal="mail"]', 'field.open': '#frame [data-modal="mail"]',
  'main.craft': '#frame [data-modal="mail"]', 'forge.first': '#frame .cel-back', 'academy.nobody': '#frame .cel-back', 'officers.research': '#frame .ofcard',
};

/** **팝업 위에 서는 안내** — 그 팝업 안을 가리키는 안내(장수 상세). 평소의 내관은 팝업 아래다(`style.css`의 `.stw`) */
export const GUIDE_ABOVE: ReadonlySet<GuideId> = new Set<GuideId>([
  'officer.card', 'city.building', 'officerPick.intro', 'squadEdit.saveAsk', 'garrison.ask', 'sortie.foe',
  'card.emperor', 'collection.cardRegister', 'collection.cardComplete', 'storage.pick', 'card.items', 'held.pick', 'card.itemHeld', 'held.revoke', 'items.end',
  'defense.list', 'war.call', 'war.inbox',
  'upgrade.pick', 'upgrade.palace', 'upgrade.free', 'upgrade.maxed', 'upgrade.last', 'upgrade.top', 'card.level', 'levelUp.pick', 'card.leveled', 'raid.pick', 'card.research', 'card.maxed',
]);

/** **팝업을 안 기다리는 안내** — 선전포고는 답할 시간이 흐르고 있고, 둘째는 그 판(`warInbox`) 안을 가리킨다. 앞사람의 말만 기다린다 */
export const GUIDE_NOW: ReadonlySet<GuideId> = new Set<GuideId>(['war.call', 'war.inbox']);

/** **왼쪽(대자보 자리)에 서는 안내** — 사람이 늘 서는 오른쪽 아래가 [중원으로]와 군막 · 옛 전장의 자리라, 그것을 가리킬 때만 비켜 선다 (2026-12-27 기획자) */
export const GUIDE_LEFT: ReadonlySet<GuideId> = new Set<GuideId>(['field.open', 'field.enter', 'field.free']);

/** [사용 안내] 목록의 제목 */
/**
 * **누가 말하는가** (2026-11-13 기획자) — 내관 대신 그 자리의 사람이 선다. 병영은 병사(도시 레벨 둘씩 갑옷이 바뀐다), 산 너머 건물은
 * 태학 학사 · 농부 · 의원 · 대장장이(갈래마다 — 아래 `CHAPTER_SPEAKER`). 그 밖의 갈래는 내관이다.
 * **목소리는 병사 · 대장장이만 제 것**이고(`cityvoice/{인물}-{호칭}.{더빙}.mp3`, `tools/build_audio.py`의 `CITYVOICE_SPEAKERS`),
 * 학사 · 농부 · 의원은 그림만 바뀌고 내관 목소리 그대로다 — 「한 건물에서는 한 사람의 목소리」.
 */
export type GuideSpeaker = 'steward' | 'army' | 'school' | 'farm' | 'doctor' | 'blacksmith';

/**
 * **갈래(`GUIDE_PLACE`의 1단)마다 한 사람** (2026-11-13 기획자 — 병영의 튜토리얼 목록 · 출정 · 첫 결과에 내관이 섰다). 안내마다 적던 표를
 * 갈래로 바꿨다 — 병영 갈래(병영 · 튜토리얼 목록 · 부대 관리 · 첫 편성 · 출정 · 첫 결과)에 안내를 더하면 저절로 무관이 선다.
 */
const CHAPTER_SPEAKER: Partial<Record<GuideChapter, GuideSpeaker>> = {
  barracks: 'army', academy: 'school', farm: 'farm', hospital: 'doctor', forge: 'blacksmith', field: 'army',
};

export const guideSpeaker = (id: GuideId | undefined): GuideSpeaker =>
  (id && CHAPTER_SPEAKER[GUIDE_PLACE[id].chapter]) || 'steward';

/** 서 있는 사람의 그림 — 내관 · 병사는 도시 레벨 단마다(`stewardTier`), 나머지는 한 장(`tools/build_ui.py`의 `GUIDE_FIGURES`) */
export function guideSpeakerArt(speaker: GuideSpeaker, tier: number): string {
  if (speaker === 'steward') return `ui/steward-${tier}.png`;
  if (speaker === 'army') return `ui/guide-army-${tier}.png`;
  return `ui/guide-${speaker}.png`;
}

/** 목소리 파일의 머리 — 제 목소리가 있는 인물만. 나머지는 내관 목소리(`''`) */
export const guideVoicePrefix = (speaker: GuideSpeaker): '' | 'army' | 'blacksmith' =>
  speaker === 'army' || speaker === 'blacksmith' ? speaker : '';

export const guideTitle = (id: GuideId): string => t(`guide.title.${id}` as StringKey);
/** [사용 안내]의 1단 · 2단 이름 — 메인 화면 · 건물 · 메인의 여덟 갈래 (`GUIDE_PLACE`) */
export const guideChapterTitle = (chapter: GuideChapter): string => t(`guide.chapter.${chapter}` as StringKey);
export const guideTopicTitle = (topic: GuideMainTopic): string => t(`guide.topic.${topic}` as StringKey);

/**
 * **안내 단추의 바탕 붓질** — 컬렉션 시대 칩의 「一」(`ui/era-stroke-b-{n}.png`, `tools/build_ui.py`의 `ERA_STROKE_COLORS`)을 빌린다
 * (2026-10-23 기획자 지정). 번호 = 색: 1 누런 황토 · 2 녹슨 갈색 · 3 청회색 · 4 주홍 · 5 옥색 · 6 짙은 자주 · 7 쪽빛 · 8 금.
 * 건물은 기획자가 정한 색, 메인 화면은 여덟 갈래가 여덟 색을 하나씩 나눠 갖는다.
 */
export const GUIDE_STROKE: Record<Exclude<GuideChapter, 'main'> | GuideMainTopic, number> = {
  palace: 8, barracks: 2, market: 1, board: 4, academy: 6, farm: 5, hospital: 3, forge: 7, field: 4,
  intro: 5, tour: 1, ready: 2, rank1: 3, rank2: 7, rank3: 6, town: 4, emperor: 8,
  // 색이 여덟뿐이라 「천하의 장수」는 황제와 같은 색이다 — 둘 다 메인의 큰 소식이다
  roster: 8, injury: 3, defense: 2, pass: 1,
};
export const guideStrokeUrl = (key: keyof typeof GUIDE_STROKE): string => `ui/era-stroke-b-${GUIDE_STROKE[key]}.png`;

/**
 * **자동화 브라우저에서는 안내를 끈다** — 개발 서버에서만, `?guide=1`이면 켠다.
 *
 * 말풍선은 메인 아래쪽(장터 · 대자보 언저리)을 덮고 눌리는 판이라, 새 계정으로 메인을 지나는 스모크 · `*_ux` 도구
 * 열다섯 개가 그 밑의 자리를 누르려다 「다른 요소가 가로챈다」로 멈춘다. 도구마다 「안내 끄기」를 심으면 하나가
 * 빠졌을 때 엉뚱한 자리에서 30초를 기다린다. 안내 자체는 `tools/guide_ux.ts`가 `?guide=1`로 본다.
 */
export const guidesEnabled = (): boolean =>
  !(import.meta.env.DEV && navigator.webdriver && !new URLSearchParams(location.search).has('guide'));
