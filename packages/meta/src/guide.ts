/**
 * 안내 내관 — 화면마다 처음 들어왔을 때 한 번 나와 설명하는 아바타 (pptx 113~116쪽 「UI update261022」, 2026-10-22)
 *
 * ```
 * 메인 첫 진입      main.intro   인사 · 도시 소개 · [사용 안내]로 다시 보기
 * 헌제를 거느림     emperor      황제를 우리 도시에 모셨다 · 궁궐이 황궁이 된다 (2026-10-22, 10-23 고침)
 * 260명을 거느림    roster.all   팬 장수 신청 안내 — 앞선 100명(`fanOfficerEligible`) (2026-11-12)
 *                  roster.late  101번째부터 — 축하만, 신청 자리는 이미 찼다
 * 도시 Lv2·3·5·7·9  city.lvN     「축하 드립니다」 · 새로 쓸 수 있는 것
 * 산 너머 첫 건물    town.open    [마을로]를 눌러 보라
 * 산 너머 첫 입장    town.enter   [궁성으로] 돌아오는 길
 * 중원이 열렸다     field.open   커진 곳을 다 둘러보고 상을 받은 뒤 — 이때만 사람이 왼쪽(대자보 자리)에 선다 (2026-12-31)
 *
 * 중원 (2026-12-31 기획자) — 중원 안은 모두 무관. 군막에서 장수 · 부대를 정하고 상점까지만 이끌고, 다섯 곳은 처음 들를 때 소개만 한다
 * 중원 메인          field.enter → (군막 · 상점) → field.free
 * 군막              camp.intro → camp.solo → camp.team → camp.ready → camp.shop · 첫 전공 뒤 camp.merit
 * 나머지 네 곳       ruins.intro(· lost · won) · waves.intro · arena.intro · rally.intro     출정록  pass.intro
 *
 * 1차 묶음 — 첫 판과 첫 레벨업까지의 길 (2026-10-22 기획자)
 * 병영 첫 진입       barracks.intro       [출정하기]가 잠겼다 · 튜토리얼부터
 * 다섯 판을 끝낸 병영 barracks.sortieOpen  출진 길이 열렸다 · 군량 · 출진 준비
 * 튜토리얼 목록      tutorial.list        기본 1 · 2 · 3 · S급 판
 * 부대 관리         squads.intro         3대3 · 5대5 · 한 장수 여러 부대 · 배치
 * 출정              sortie.intro         상대 찾기 · 참가비 · 30초 · 30초 · 20초
 * 첫 결과           result.first         보상 · 카드는 궁궐에서
 * 궁궐              palace.intro         장수 일람 · 도시 관리 · 레벨 상한
 * 장수 일람(레벨업)  officer.levelup      레벨업이 처음 켜졌을 때
 *
 * 동선 재설계 (2026-10-23 기획자) — 가벼운 곳부터 둘러보고 병영을 뒤로, 그 뒤 도시 키우기
 * 메인 — 다음 곳 가리키기  tour.market · tour.board · tour.barracks   (궁궐은 인사가 가리킨다)
 * 장터 · 대자보           market.intro · board.intro
 * 대자보 — 컬렉션을 채울 수 있게 됐다   board.collection
 * 메인 — 증축할 채비가 끝났다(증축마다 — 2026-11-14)   city.ready
 * 궁궐 — 도시 Lv2 이후 첫 진입   palace.grow   (건축 · 증축 · 장수 레벨업)
 * 산 너머 건물 — 지은 것에 처음 들어갈 때   building.{academy · farm · hospital · forge}
 *
 * 첫 증축의 길 (2026-11-13 기획자) — 말은 한 번, **표지는 그 일을 할 때까지** (`growthCue`)
 * 궁궐 — 증축할 채비가 됐다   palace.upgrade    [도시 관리]를 누르라
 * 도시 관리 — 그다음         city.upgrade      [도시 증축]을 누르라 — 올릴 건물 셋을 고르면 함께 오른다
 *   (2026-11-23 — [건물 관리] · 건설 기회가 없어지며 옛 city.build · buildings.intro는 걷었다)
 *
 * **시나리오 1 ~ 3 (2026-12-16 기획자 — `Design/안내_총점검`에서 묶음마다 확인)** — 처음 들어와 첫 승리까지의 한 줄기
 * ① 둘러보기(`tourActive`) — 메인 → 궁궐(장수 일람 → 장수 상세 → 도시 관리 → 건물 설명) → 장터(금화 · 용병 · 물자 · 아이템)
 *    → 대자보(컬렉션 · 랭킹) → 병영 → 튜토리얼 목록. 메인은 이끄는 건물 하나만 눌리고, 그 건물의 안내를 **다 들어야** 다음으로 간다
 * ② 튜토리얼 — 판을 마치고 목록에 올 때마다 정리 한 장 + 다음 판 소개(`tutorial.recap*` · `tutorial.allDone`) → 병영 `barracks.sortieOpen`
 * ③ 공격대 → 배치 → 수성군 → 배치 → 방침(기물마다 한 걸음) → 출진 → 첫 결과 → 첫 승리 선물(`city.gift`)
 * 말은 한 번, 다음에 누를 곳의 초록 표지(`guideCue`)는 그 일을 할 때까지 남는다.
 *
 * 첫 판 점검으로 채운 빈자리 (2026-11-14, `history/2026-11-14_내관안내_빈자리점검.md`) — 처음 만나는 화면 · 사건
 * 도시 관리 — 조건이 아직       city.intro          무엇을 하는 곳(증축 · 새 건물 · 건물 올리기) · 장수는 용병 시장 · 전투 보상, 자재는 도시 물자 · 승리
 * 출정 — 오프라인 전투 쪽       siege.intro         접속 안 한 도시의 수비대 · 방침대로 60일 · 빈자리는 AI(이긴 자리는 「격파」) — 화면이 그 쪽을 열 때 직접 부른다(12-18 다시 이음)
 * 장터 — 용병 시장 · 전투 아이템  market.merc · market.items   카드 뽑기 · 카드 정리 / 보관함에서 장수에게 · 들고 나가면 사라진다
 *
 * **도중에 만날 수 있는 일 다섯** (2026-12-17 기획자 — 시나리오 4 앞의 옵셔널 시나리오). 둘러보기가 끝난 뒤에만, 저마다 한 번
 * 첫 부상        main.injury                                        메인 — 증상 · 낫는 길 셋
 * 황제 옹립      merc.emperor → emperor → palace · officers · card.emperor   용병 시장 → 메인 → 궁궐 → 장수 일람 → 황제 상세
 * 첫 컬렉션 등록  merc.register → main.register → board.collection → collection.register · cardRegister · registerEnd
 * 첫 컬렉션 완성  merc.complete → main.complete → board.complete → collection.complete · cardComplete · completeEnd
 * 첫 전투 아이템  market.bought → storage.* → main.items → officers.items → card.items → held.* → items.end
 * 뒤의 넷은 화면을 옮겨 다니는 길이라 지금 이끄는 것이 하나뿐이다 — `guideQuest()`.
 *
 * **더 찾은 여섯** (2026-12-17 기획자 — `Design/안내_총점검_2`). 역시 둘러보기가 끝난 뒤에만, 저마다 한 번
 * 첫 패배        main.defeat                        메인 — 위로만 한다(어디로도 이끌지 않는다)
 * 군량이 모자라다  grain.short → goods.grain          병영 → 장터 도시 물자(사라고 이끌지 않는다)
 * 자리를 비운 사이  main.defense → defense.list        메인 → 방어 기록 팝업
 * 첫 선전포고     war.call → war.inbox               어느 화면에서든 → 병영의 선전포고 판
 * 같은 장수의 카드  merc.dup                           용병 시장
 * 궁궐이 가득 찼다  merc.full → main · palace · city.full
 *
 * **시나리오 4 ~ 6** (2026-12-17 기획자) — 첫 증축 → 첫 강화 → 마을과 첫 도적떼. 선물 둘은 우편으로 온다(`guideGift.ts`)
 * ④ 첫 증축    result.gift → city.gift(우편) → city.giftGo → palace.upgrade → city.upgrade → upgrade.pick(건물 일곱 소개 · 농지 · 대장간 · 태학) → city.upgraded
 * ⑤ 첫 강화    city.lv2 → level.gift(우편) → main.level → palace.level → officers.level → card.level → levelUp.pick → card.leveled
 * ⑥ 마을       town.open([마을로]는 ⑤가 끝나야 선다 — `townHeld`) → town.enter → raid.first → raid.guard → raid.pick → raid.ready → raid.go → raid.auto → raid.after → wire.gift(메인 — 철조망 우편)
 *
 * **시나리오 10 — 둘째 증축(Lv2 → Lv3)** (2026-12-18 기획자)
 * ⑩ city.ready → palace.upgrade → city.upgrade(첫 증축을 마치면 다시 듣게 지운다) → upgrade.palace(궁궐은 Lv3 · 5 · 7 · 9마다 정해져 있다 · 나머지 둘은 마음대로)
 *    → city.promoted(도시 관리 — 메인에서 진급을 축하드린다) → city.lv3(메인 — 여기서부터 옷 · 호칭이 바뀐다, `guideRankLevel`)
 * 새로 커진 곳 둘러보기(`cityGrown.ts`, 진급 Lv3 · 5 · 7 · 9마다) — grown.palace · barracks · market · academy · farm · forge · hospital,
 *    새로 지은 병원은 building.hospital → hospital.ward. 다 들르면 나라의 상이 우편으로 온다(자재 · 철조망 · 무료 초기화) → grown.gift(메인)
 * ```
 *
 * - **본 것만 저장한다** — `PlayerProfile.guide`. 보상이 없고 건너뛰어 얻는 것도 없어 **클라이언트 소유**다
 *   (`farmGuards` · `marketCarry`와 같은 결, `SERVER_OWNED_FIELDS`에 안 넣는다). 기기를 바꿔도 다시 안 나오게 계정에 둔다.
 * - **무엇을 띄울지는 계산한다** — `pendingGuide()`. 도시 레벨이 오르는 길(증축 · 관리자 조정)마다 「안내를 켠다」를
 *   적으면 한 길이 빠졌을 때 조용히 안 나온다(튜토리얼 S급 해금과 같은 결).
 * - **대사는 여기 없다** — 화면의 문구 키(`guide.*`)다. 여기는 「언제 · 누가」만 정한다.
 *
 * 순수 함수다. 시계 · 난수를 들이지 않는다.
 */

import { buildingLevel, canUpgradeCity, forcedUpgradePicks, hasEmperor, MAX_CITY_LEVEL, PALACE_FORCED_LEVELS, upgradeChecklist } from './city.ts';
import type { UpgradeCheck } from './city.ts';
import { buildingMaxed, cityGrown, grownGuideOf, grownOpen, PROMOTION_LEVELS, upgradeGrown } from './cityGrown.ts';
import { guideGiftDue, guideGiftWaiting, tourGiftWaiting } from './guideGift.ts';
import { firstRaidWaiting, guardsOf, raidActive, raidAutoForecast } from './raid.ts';
import { collectionOf, collectionRows } from './collection.ts';
import { allOfficersMilestone, fanOfficerEligible } from './milestone.ts';
import { canLevelUp, poolSeatsFree } from './profile.ts';
import { academyLevel, academyOf, upgradeDef } from './academy.ts';
import { forgeLevel, forgeOf, forgeShelf } from './forge.ts';
import { cityWorks } from './stipend.ts';
import { tacticsOf } from './profile.ts';
import { garrisonOf } from './garrison.ts';
import { squadGrainCost } from './roster.ts';
import { marketOwnedCount } from './market.ts';
import { attackSquadOf } from './squads.ts';
import { CAMP_SHELF, campOwnedCount, campPrice, campSolo, campTeamReady, meritOf } from './camp.ts';
import { JUNGWON_CITY_LEVEL } from './jungwon.ts';
import { ruinsTotals } from './ruinsRun.ts';
import { BASICS_TAB, S_TUTORIAL_OFFICERS, sTutorialId, tutorialStatus } from './tutorial.ts';
import { surplusCost, surplusOf } from './surplus.ts';
import { GROWTH } from '@samchess/data';
import { buildingById } from '@samchess/data';
import type { OfficerId, PieceType, TacticId } from '@samchess/rules';
import type { PlayerProfile } from './types.ts';

/** 도시 레벨 안내가 나오는 레벨 — pptx 115 · 116쪽 */
/**
 * 첫 편성 안내가 이끄는 인원 — King · Rock · Queen 셋을 채우면 [부대 배치]로 넘어간다(2026-11-13). 부대 편집의 눈짓 줄 ·
 * 배치 화면의 미션도 이 값을 본다 — 셋이 따로 적혀 편집 화면만 5명까지 눈짓을 남겼다(2026-12-11)
 */
export const FIRST_SQUAD_SIZE = 3;

export const CITY_GUIDE_LEVELS = [2, 3, 5, 7, 9, 11] as const;
export type CityGuideLevel = typeof CITY_GUIDE_LEVELS[number];

export const GUIDE_IDS = [
  'main.intro',
  'emperor',
  'roster.all',
  'roster.late',
  ...CITY_GUIDE_LEVELS.map((lv) => `city.lv${lv}` as const),
  'town.open',
  'town.enter',
  'field.open',
  'barracks.intro',
  'barracks.sortieOpen',
  'tutorial.list',
  'squads.intro',
  'sortie.intro',
  'result.first',
  'palace.intro',
  'officer.levelup',
  'tour.market',
  'tour.board',
  'tour.barracks',
  'market.intro',
  'board.intro',
  'board.collection',
  'city.ready',
  'palace.grow',
  'building.academy',
  'building.farm',
  'building.hospital',
  'building.forge',
  'palace.upgrade',
  'city.upgrade',
  'squadEdit.king',
  'squadEdit.rock',
  'squadEdit.queen',
  'squadEdit.deploy',
  'squadDeploy.pick',
  'squadDeploy.done',
  'garrison.intro',
  'garrison.save',
  // 첫 판 점검으로 채운 빈자리 (2026-11-14) — 처음 만나는 화면 · 사건
  'city.intro',
  'siege.intro',
  'market.merc',
  'market.items',
  // 증축 조건 · 장수 일람 (2026-11-14 둘째 지정 — 「장터 Lv2」(`market.open`)는 2026-11-28에 없어졌다. 아이템을 Lv1부터 판다)
  'officers.intro',
  'officer.card',
  // 시나리오 1 ~ 3 (2026-12-16 기획자) — 머리말의 세 줄기. 걸음(`GUIDE_STEPS`)은 지난 설명 목록에 안 남는다
  'officers.back', 'palace.toCity', 'city.building', 'city.home',
  'market.gold', 'market.toMerc', 'market.toGoods', 'market.goods', 'market.toItems',
  'collection.intro', 'board.toRanking', 'ranking.intro',
  'tutorial.recap1', 'tutorial.recap2', 'tutorial.recap3', 'tutorial.recap4', 'tutorial.allDone', 'tutorial.pages',
  'barracks.prepare',
  'officerPick.intro', 'squadEdit.saveAsk', 'squadDeploy.intro', 'squads.defense', 'squadEdit.garrison', 'squadDeploy.garrison',
  'garrison.ask', 'garrison.rock', 'garrison.queen', 'garrison.bishop', 'garrison.knight', 'garrison.pawn', 'squads.march',
  'sortie.foe', 'result.home', 'city.gift', 'city.giftGo',
  // 도중에 만날 수 있는 일 다섯 (2026-12-17 기획자) — 머리말의 표
  'main.injury',
  'merc.emperor', 'palace.emperor', 'officers.emperor', 'card.emperor',
  'merc.register', 'main.register', 'collection.register', 'collection.cardRegister', 'collection.registerEnd',
  'merc.complete', 'main.complete', 'board.complete', 'collection.complete', 'collection.cardComplete', 'collection.completeEnd',
  'market.bought', 'storage.item', 'storage.pick', 'storage.given', 'storage.revoked',
  'main.items', 'officers.items', 'card.items', 'held.pick', 'card.itemHeld', 'held.revoke', 'items.end',
  // 더 찾은 여섯 (2026-12-17 기획자) — 머리말의 표
  'main.defeat', 'grain.short', 'goods.grain', 'main.defense', 'defense.list', 'war.call', 'war.inbox', 'merc.dup',
  'merc.full', 'main.full', 'palace.full', 'city.full',
  // 시나리오 4 ~ 6 (2026-12-17 기획자) — 머리말의 세 줄기
  'result.gift', 'upgrade.pick', 'city.upgraded',
  'level.gift', 'main.level', 'palace.level', 'officers.level', 'card.level', 'levelUp.pick', 'card.leveled',
  'raid.first', 'raid.guard', 'raid.pick', 'raid.ready', 'raid.weak', 'raid.go', 'raid.auto', 'raid.after', 'wire.gift',
  // 시나리오 7 ~ 9 (2026-12-17 기획자) — 첫 대장간 · 첫 태학 · 장터의 초기화
  'town.forge', 'forge.room', 'forge.started', 'town.academy', 'academy.room', 'academy.started',
  'town.market', 'main.market', 'market.toReset', 'goods.reset',
  // 첫 제조 · 첫 연구 · 수성군의 책략과 고유기술 방침 (2026-12-17 기획자) — Lv3으로 가기 전에 만나는 일
  'forge.first', 'craft.gift', 'main.craft', 'market.toForged', 'items.forged',
  'research.done', 'main.research', 'officers.research', 'card.research', 'academy.nobody',
  'barracks.policy', 'squads.policy', 'squadEdit.policy', 'garrison.more', 'garrison.tactic', 'garrison.skill',
  // 시나리오 10 — 둘째 증축과 새로 커진 곳 둘러보기 (2026-12-18 기획자)
  'upgrade.palace', 'city.promoted',
  'grown.palace', 'grown.barracks', 'grown.market', 'grown.academy', 'grown.farm', 'grown.forge', 'hospital.ward', 'grown.gift',
  // 진급 Lv5 · 7 · 9에서 병원이 커졌을 때 (2026-12-18)
  'grown.hospital',
  // 시나리오 11 — 셋째 증축부터 · 최고 레벨 건물 · 마지막 증축 · 황궁 (2026-12-18 기획자)
  'upgrade.free', 'upgrade.maxed', 'upgrade.last', 'upgrade.top',
  'city.grew', 'city.top', 'city.noEmperor', 'city.needTop', 'city.needOfficers', 'city.needWins', 'city.needMaterials',
  'city.readyTop', 'city.crowned',
  'max.palace', 'max.barracks', 'max.market', 'max.academy', 'max.farm', 'max.hospital', 'max.forge',
  // 총정리에서 찾은 빈자리 (2026-12-18 기획자) — 하루 첫 승리의 상 · 장수 최고 레벨 · 잉여 카드 · 레벨 상한 · 첫 약탈 · 새 S급의 튜토리얼
  'main.dailyWin', 'card.maxed', 'main.surplus', 'market.toSurplus', 'merc.surplus', 'raid.looted', 'main.sTutorial',
  // 중원 · 출정록 (2026-12-31 기획자) — 머리말의 표
  'field.enter', 'camp.intro', 'camp.solo', 'camp.team', 'camp.ready', 'camp.shop', 'field.free',
  'ruins.intro', 'ruins.lost', 'ruins.won', 'camp.merit', 'waves.intro', 'arena.intro', 'rally.intro', 'pass.intro',
] as const;
export type GuideId = typeof GUIDE_IDS[number];

/**
 * **길 안내 걸음** — 「다음은 이것을 누르소서」처럼 그 자리에서만 뜻이 있는 한 마디. 지난 설명(`guideShelves`)에 안 올린다 (2026-12-16)
 */
export const GUIDE_STEPS: ReadonlySet<GuideId> = new Set<GuideId>([
  'tour.market', 'tour.board', 'tour.barracks',
  'officers.back', 'palace.toCity', 'city.home', 'market.toMerc', 'market.toGoods', 'market.toItems', 'board.toRanking',
  'tutorial.recap1', 'tutorial.recap2', 'tutorial.recap3', 'tutorial.recap4', 'tutorial.allDone', 'barracks.prepare',
  'officerPick.intro', 'squadEdit.saveAsk', 'squads.defense', 'garrison.ask', 'garrison.rock', 'garrison.queen', 'garrison.bishop',
  'garrison.knight', 'garrison.pawn', 'squads.march', 'result.home', 'city.gift', 'city.giftGo',
  'merc.emperor', 'palace.emperor', 'officers.emperor',
  'merc.register', 'main.register', 'board.collection', 'collection.registerEnd',
  'merc.complete', 'main.complete', 'board.complete', 'collection.complete', 'collection.cardComplete', 'collection.completeEnd',
  'market.bought', 'storage.pick', 'storage.revoked', 'main.items', 'officers.items', 'card.items', 'card.itemHeld',
  'main.defeat', 'main.defense', 'war.call', 'merc.full', 'main.full', 'palace.full',
  'result.gift', 'city.upgraded', 'level.gift', 'main.level', 'palace.level', 'officers.level', 'card.level',
  'raid.first', 'raid.guard', 'raid.pick', 'raid.ready', 'raid.weak', 'raid.go', 'raid.auto', 'wire.gift',
  'town.forge', 'town.academy', 'town.market', 'main.market', 'market.toReset', 'forge.first', 'craft.gift', 'main.craft', 'market.toForged',
  'research.done', 'main.research', 'officers.research', 'academy.nobody', 'barracks.policy', 'squads.policy', 'squadEdit.policy', 'garrison.more',
  'city.promoted', 'grown.gift', 'city.crowned',
  'main.surplus', 'market.toSurplus', 'main.sTutorial',
  'camp.solo', 'camp.team', 'camp.ready', 'field.free', 'ruins.lost', 'ruins.won', 'camp.merit',
]);

/**
 * **안내가 서는 화면** — 다시 보기 목록이 이 단위로 묶인다(2026-10-22 기획자). 차례는 처음 하는 사람이 지나가는 길이다.
 */
export const GUIDE_SCREENS = [
  'main', 'palace', 'market', 'board', 'barracks', 'tutorial', 'squads', 'squadEdit', 'officerPick', 'squadSaveAsk', 'squadDeploy', 'policyAsk', 'garrison', 'sortie', 'sortieFoe', 'siege', 'result',
  'officers', 'city', 'cityPeek', 'building', 'marketGold', 'marketMerc', 'marketGoods', 'marketItems', 'marketStorage', 'officerCard',
  'collection', 'ranking', 'storagePick', 'heldPick', 'collectionCard',
  // 앱이 세우는 것 — 머리 줄의 방어 기록 팝업 · 선전포고의 부름과 판
  'defense', 'warCall', 'warInbox',
  // 증축 고르기 판 · 강화 판 · 농지의 보초병 배치 · 보초병 고르기 · 도적단 퇴치 (2026-12-17)
  'cityUpgrade', 'levelUp', 'farmGuards', 'guardPick', 'raidPrep',
  // 대장간 제조실 · 태학의 책략 고르기 (2026-12-17)
  'forgeRoom', 'academyRoom',
  // 병원의 입원실 (2026-12-18)
  'hospitalWard',
  // 중원 메인 · 군막의 세 쪽 · 네 싸움터(비무대 · 영웅결집은 방 목록) · 출정록 (2026-12-31)
  'field', 'camp', 'campUnits', 'campShop', 'ruins', 'laststand', 'arena', 'rally', 'pass',
] as const;
export type GuideScreen = typeof GUIDE_SCREENS[number];

export const GUIDE_SCREEN_OF: Record<GuideId, GuideScreen> = {
  'main.intro': 'main', emperor: 'main', 'roster.all': 'main', 'roster.late': 'main',
  'city.lv2': 'main', 'city.lv3': 'main', 'city.lv5': 'main', 'city.lv7': 'main', 'city.lv9': 'main', 'city.lv11': 'main',
  'town.open': 'main', 'town.enter': 'main', 'field.open': 'main',
  'barracks.intro': 'barracks', 'barracks.sortieOpen': 'barracks',
  'tutorial.list': 'tutorial',
  'squads.intro': 'squads',
  'sortie.intro': 'sortie',
  'result.first': 'result',
  'palace.intro': 'palace',
  'officer.levelup': 'officers',
  'tour.market': 'main', 'tour.board': 'main', 'tour.barracks': 'main',
  'market.intro': 'market',
  'board.intro': 'board', 'board.collection': 'board',
  'city.ready': 'main',
  'palace.grow': 'palace',
  'building.academy': 'building', 'building.farm': 'building', 'building.hospital': 'building', 'building.forge': 'building',
  'palace.upgrade': 'palace', 'city.upgrade': 'city',
  'squadEdit.king': 'squadEdit', 'squadEdit.rock': 'squadEdit', 'squadEdit.queen': 'squadEdit', 'squadEdit.deploy': 'squadEdit',
  'squadDeploy.intro': 'squadDeploy', 'squadDeploy.pick': 'squadDeploy', 'squadDeploy.done': 'squadDeploy', 'squadDeploy.garrison': 'squadDeploy',
  'garrison.intro': 'garrison', 'garrison.save': 'garrison',
  'city.intro': 'city', 'siege.intro': 'siege',
  'market.merc': 'marketMerc', 'market.items': 'marketItems',
  'officers.intro': 'officers', 'officer.card': 'officerCard',
  'officers.back': 'officers', 'palace.toCity': 'palace', 'city.building': 'cityPeek', 'city.home': 'city',
  'market.gold': 'marketGold', 'market.toMerc': 'market', 'market.toGoods': 'market', 'market.goods': 'marketGoods', 'market.toItems': 'market',
  'collection.intro': 'collection', 'board.toRanking': 'board', 'ranking.intro': 'ranking',
  'tutorial.recap1': 'tutorial', 'tutorial.recap2': 'tutorial', 'tutorial.recap3': 'tutorial', 'tutorial.recap4': 'tutorial',
  'tutorial.allDone': 'tutorial', 'tutorial.pages': 'tutorial', 'barracks.prepare': 'barracks',
  'officerPick.intro': 'officerPick', 'squadEdit.saveAsk': 'squadSaveAsk', 'squads.defense': 'squads', 'squadEdit.garrison': 'squadEdit',
  'garrison.ask': 'policyAsk', 'garrison.rock': 'garrison', 'garrison.queen': 'garrison', 'garrison.bishop': 'garrison',
  'garrison.knight': 'garrison', 'garrison.pawn': 'garrison', 'squads.march': 'squads',
  'sortie.foe': 'sortieFoe', 'result.home': 'result', 'city.gift': 'main', 'city.giftGo': 'main',
  'main.injury': 'main',
  'merc.emperor': 'marketMerc', 'palace.emperor': 'palace', 'officers.emperor': 'officers', 'card.emperor': 'officerCard',
  'merc.register': 'marketMerc', 'main.register': 'main',
  'collection.register': 'collection', 'collection.cardRegister': 'collectionCard', 'collection.registerEnd': 'collection',
  'merc.complete': 'marketMerc', 'main.complete': 'main', 'board.complete': 'board',
  'collection.complete': 'collection', 'collection.cardComplete': 'collectionCard', 'collection.completeEnd': 'collection',
  'market.bought': 'marketItems', 'storage.item': 'marketStorage', 'storage.pick': 'storagePick', 'storage.given': 'marketStorage', 'storage.revoked': 'marketStorage',
  'main.items': 'main', 'officers.items': 'officers', 'card.items': 'officerCard', 'held.pick': 'heldPick', 'card.itemHeld': 'officerCard',
  'held.revoke': 'heldPick', 'items.end': 'officerCard',
  'main.defeat': 'main', 'grain.short': 'barracks', 'goods.grain': 'marketGoods', 'main.defense': 'main', 'defense.list': 'defense',
  'war.call': 'warCall', 'war.inbox': 'warInbox', 'merc.dup': 'marketMerc',
  'merc.full': 'marketMerc', 'main.full': 'main', 'palace.full': 'palace', 'city.full': 'city',
  'result.gift': 'result', 'upgrade.pick': 'cityUpgrade', 'city.upgraded': 'city',
  'level.gift': 'main', 'main.level': 'main', 'palace.level': 'palace', 'officers.level': 'officers', 'card.level': 'officerCard',
  'levelUp.pick': 'levelUp', 'card.leveled': 'officerCard',
  'raid.first': 'building', 'raid.guard': 'farmGuards', 'raid.pick': 'guardPick', 'raid.ready': 'farmGuards', 'raid.weak': 'farmGuards',
  'raid.go': 'building', 'raid.auto': 'raidPrep', 'raid.after': 'building', 'wire.gift': 'main',
  'town.forge': 'main', 'town.academy': 'main', 'town.market': 'main', 'main.market': 'main', 'market.toReset': 'market', 'goods.reset': 'marketGoods',
  'forge.room': 'forgeRoom', 'forge.started': 'building', 'academy.room': 'academyRoom', 'academy.started': 'building',
  'forge.first': 'building', 'craft.gift': 'main', 'main.craft': 'main', 'market.toForged': 'market', 'items.forged': 'marketItems',
  'research.done': 'main', 'main.research': 'main', 'officers.research': 'officers', 'card.research': 'officerCard', 'academy.nobody': 'building',
  'barracks.policy': 'barracks', 'squads.policy': 'squads', 'squadEdit.policy': 'squadEdit',
  'garrison.more': 'garrison', 'garrison.tactic': 'garrison', 'garrison.skill': 'garrison',
  'upgrade.palace': 'cityUpgrade', 'city.promoted': 'city',
  'grown.palace': 'palace', 'grown.barracks': 'barracks', 'grown.market': 'market',
  'grown.academy': 'building', 'grown.farm': 'building', 'grown.forge': 'building', 'hospital.ward': 'hospitalWard', 'grown.gift': 'main',
  'grown.hospital': 'building',
  'upgrade.free': 'cityUpgrade', 'upgrade.maxed': 'cityUpgrade', 'upgrade.last': 'cityUpgrade', 'upgrade.top': 'cityUpgrade',
  'city.grew': 'city', 'city.top': 'city', 'city.noEmperor': 'city', 'city.needTop': 'city', 'city.needOfficers': 'city',
  'city.needWins': 'city', 'city.needMaterials': 'city', 'city.readyTop': 'main', 'city.crowned': 'city',
  'max.palace': 'palace', 'max.barracks': 'barracks', 'max.market': 'market', 'max.academy': 'building', 'max.farm': 'building',
  'max.hospital': 'building', 'max.forge': 'building',
  'main.dailyWin': 'main', 'card.maxed': 'officerCard', 'main.surplus': 'main', 'market.toSurplus': 'market', 'merc.surplus': 'marketMerc',
  'raid.looted': 'building', 'main.sTutorial': 'main',
  'field.enter': 'field', 'field.free': 'field', 'camp.intro': 'camp', 'camp.merit': 'camp',
  'camp.solo': 'campUnits', 'camp.team': 'campUnits', 'camp.ready': 'campUnits', 'camp.shop': 'campShop',
  'ruins.intro': 'ruins', 'ruins.lost': 'ruins', 'ruins.won': 'ruins',
  'waves.intro': 'laststand', 'arena.intro': 'arena', 'rally.intro': 'rally', 'pass.intro': 'pass',
};

/**
 * **둘러보기의 차례** (2026-10-23 기획자) — 덩치가 가장 큰 병영을 뒤로 미룬다. 한 곳은 **그곳의 내용 안내를 다 들어야** 끝난다
 * (2026-12-16 기획자 — 도중에 [도시로]로 나오면 보던 건물이 그대로 빛나고, 다시 들어가면 남은 걸음부터 잇는다).
 */
export const TOUR_STOPS = ['palace', 'market', 'board', 'barracks'] as const;
export type TourStop = typeof TOUR_STOPS[number];

const TOUR_GUIDES: Record<TourStop, readonly GuideId[]> = {
  palace: ['palace.intro', 'officer.card', 'city.intro', 'city.building'],
  market: ['market.intro', 'market.gold', 'market.merc', 'market.goods', 'market.items'],
  board: ['board.intro', 'collection.intro', 'ranking.intro'],
  barracks: ['tutorial.list'],
};

/** 장터 홈의 배너 차례 — 둘러보기가 이 차례로 이끈다 */
const TOUR_MARKET = ['market.gold', 'market.merc', 'market.goods', 'market.items'] as const;
const MARKET_DOORS = { 'market.gold': 'goldDoor', 'market.merc': 'mercDoor', 'market.goods': 'goodsDoor', 'market.items': 'itemsDoor' } as const;

/**
 * **둘러보는 중인가** (2026-12-16 기획자) — 메인은 이끄는 건물 하나만 눌린다. 튜토리얼 목록의 안내까지 가면 모두 풀린다.
 * 기본 판을 하나라도 마쳤거나 도시가 자란 계정은 이미 길을 안다 — 옛 계정이 갇히지 않게.
 */
export const tourActive = (profile: PlayerProfile): boolean =>
  profile.cityLevel === 1 && !guideSeen(profile, 'tutorial.list') && basicsDone(profile) === 0;

/** 마친 전투 기초 판 수 — 앞에서부터 이어진 것만(차례로 열린다) */
const basicsDone = (profile: PlayerProfile): number => {
  const i = BASICS_TAB.findIndex((id) => tutorialStatus(profile, id) !== 'done');
  return i < 0 ? BASICS_TAB.length : i;
};

/**
 * **다음에 들를 곳** — 메인 인사를 듣기 전이거나 둘러보기가 끝났으면 `null`.
 * 메인은 이곳만 초록으로 밝히고(`MainScreen`), 처음 한 번 `tour.*`로 한 마디 한다.
 */
export function nextTourStop(profile: PlayerProfile): TourStop | null {
  if (!tourActive(profile) || !guideSeen(profile, 'main.intro')) return null;
  return TOUR_STOPS.find((stop) => TOUR_GUIDES[stop].some((id) => !guideSeen(profile, id))) ?? null;
}

// ── 도중에 만날 수 있는 일 — 화면을 옮겨 다니는 길 넷 (2026-12-17 기획자) ─────────

/**
 * **지금 이끄는 길 하나** — 화면마다 따로 정하면 메인은 궁궐을, 장터는 대자보를 가리키는 일이 생긴다. 넷 다 저장하지 않고
 * 들은 안내와 계정에서 낸다. 차례는 황제 → 아이템(이미 걷는 중인 길) → 컬렉션 → 궁궐의 빈자리다. 둘러보는 동안은 건물이 잠겨 있어 기다린다.
 */
export type GuideQuest = 'emperor' | 'level' | 'items' | 'craft' | 'research' | 'market' | 'register' | 'complete' | 'full' | 'surplus';

export function guideQuest(profile: PlayerProfile): GuideQuest | null {
  if (tourActive(profile)) return null;
  if (hasEmperor(profile) && !guideSeen(profile, 'card.emperor')) return 'emperor';
  // 첫 강화 — 선물이 오가는 동안에는 다른 길로 이끌지 않는다 (2026-12-17)
  const level = levelLesson(profile);
  if (level === 'lead') return 'level';
  if (level === 'send' || level === 'mail') return null;
  // 장수 쪽에서 들리는 법 — 보관함에서 지급 · 회수를 해 본 뒤에
  if (guideSeen(profile, 'storage.revoked') && !guideSeen(profile, 'items.end') && marketOwnedCount(profile) > 0) return 'items';
  const clx = collectionQuest(profile);
  // 첫 제조 · 첫 연구 · 장터의 초기화 (2026-12-17 기획자) — 용병 시장에서 이미 컬렉션으로 이끌었으면 그것부터
  const town = clx && guideSeen(profile, `merc.${clx}`) ? null : townQuest(profile);
  if (town) return town;
  // 첫 증축의 길(선물 → 궁궐)이 열려 있으면 그것이 먼저다 — 용병 시장에서 이미 「메인으로 가시지요」를 들었을 때만 컬렉션이 앞선다
  if (clx && !(firstGrowthOpen(profile) && (guideSeen(profile, 'city.gift') || !guideSeen(profile, `merc.${clx}`)))) return clx;
  // 용병 시장에서 「궁궐이 커지면 자리가 늘어난다」를 들은 뒤에만 이끈다
  if (poolFull(profile) && guideSeen(profile, 'merc.full') && !guideSeen(profile, 'city.full')) return 'full';
  // 잉여 카드가 처음으로 A급 한 장 값(`surplusCost('A')`)만큼 모였다 — 용병 시장으로 (2026-12-18 기획자)
  return surplusLesson(profile) ? 'surplus' : null;
}

/** 잉여 카드가 처음 A급 모집 값만큼 모였고 용병 시장의 말을 아직 안 들었다 */
const surplusLesson = (profile: PlayerProfile): boolean =>
  surplusOf(profile) >= surplusCost('A') && !guideSeen(profile, 'merc.surplus');

/**
 * **새로 거느린 S급 가운데 튜토리얼 소식을 아직 안 전한 장수** (2026-12-18 기획자) — S급을 얻을 때마다 「병영에 그 장수의 판이 열렸다,
 * 처음 마치면 카드 한 장 더」. 판이 열려 있고(전투 기초를 마쳤다) 아직 안 마친 장수만. 전한 장수는 `guide.sTold`에 적는다 —
 * [출진 준비]가 열리는 순간(`barracks.sortieOpen`) 이미 거느린 S급은 그 말이 대신했으므로 함께 적는다(`markGuideSeen`)
 */
export function sTutorialNews(profile: PlayerProfile): OfficerId[] {
  if (!guideSeen(profile, 'barracks.sortieOpen')) return [];
  const told = new Set(profile.guide?.sTold ?? []);
  return S_TUTORIAL_OFFICERS.filter((o) => !told.has(o) && tutorialStatus(profile, sTutorialId(o)) === 'open');
}

// ── 중원 (2026-12-31 기획자) ─────────

/**
 * **[중원으로]를 아직 감추나** — 도시 Lv3에서 커진 곳을 다 둘러보고 나라의 상을 받은 뒤에 보인다. 이미 [중원으로]를 배웠거나 중원에서
 * 싸워 본 계정, 둘러보기를 건너뛰고 더 증축한 계정에서는 감추지 않는다
 */
export const fieldHeld = (profile: PlayerProfile): boolean =>
  profile.cityLevel === JUNGWON_CITY_LEVEL && !guideSeen(profile, 'field.open') && !profile.jungwon
  && cityGrown(profile).length > 0 && !profile.guideGifts?.cityTour?.claimed;

/**
 * **중원에서 이끄는 길의 지금 걸음** — 혼자 나갈 장수 → 함께 나갈 부대 → 상점 → 이제 마음대로. 저장하지 않고 계정에서 낸다.
 * 옛 전장을 한 번이라도 이긴 사람은 이미 아는 사람이라 이끌지 않는다
 */
export function campPath(profile: PlayerProfile): 'solo' | 'team' | 'shop' | 'free' | null {
  if (guideSeen(profile, 'field.free') || ruinsTotals(profile).cleared > 0) return null;
  return !campSolo(profile) ? 'solo' : !campTeamReady(profile).ok ? 'team' : !guideSeen(profile, 'camp.shop') ? 'shop' : 'free';
}

const CAMP_CHEAPEST = Math.min(...CAMP_SHELF.map(campPrice));
/** 첫 전공으로 하나 바꿀 수 있는데 아직 아무것도 안 바꿨다 */
const meritLead = (profile: PlayerProfile): boolean =>
  !campPath(profile) && meritOf(profile) >= CAMP_CHEAPEST && campOwnedCount(profile) === 0
  && (guideSeen(profile, 'ruins.won') || ruinsTotals(profile).cleared === 0);

export const levelMaxed = (profile: PlayerProfile, officer: OfficerId): boolean => (profile.roster[officer]?.level ?? 0) >= GROWTH.maxLevel;

/** 첫 상이 우편으로 왔다 — 하루 첫 승리를 처음 받은 뒤 (2026-12-18 기획자) */
const dailyWinNews = (profile: PlayerProfile): boolean => profile.dailyWinDay !== undefined && !guideSeen(profile, 'main.dailyWin');

/** 첫 도적단 뒤의 도적떼에 군량을 빼앗겼다 — 처음 한 번 농부가 막는 법을 (2026-12-18 기획자) */
const lootedNews = (profile: PlayerProfile): boolean => {
  const r = profile.raid;
  return !!r && !r.first && (r.status === 'lost' || r.status === 'surrendered') && (r.loot ?? 0) > 0;
};

/**
 * **첫 강화의 길** (2026-12-17 기획자, 시나리오 5) — 도시 Lv2에서 S급 카드 선물로 시작해 그 장수를 한 번 올리면 끝난다.
 *
 * | 값 | 뜻 |
 * |---|---|
 * | `send` | 선물을 아직 안 보냈다 — 메인에 오면 서버가 보낸다 |
 * | `mail` | 우편에 와 있다 |
 * | `lead` | 받았고 올릴 수 있다 — 궁궐 → 장수 일람 → 그 장수 → [강화] |
 * | `done` | 올렸다 — 축하(`card.leveled`)만 남았다 |
 *
 * S급이 없거나 카드를 다른 데 써 버려 못 올리면 `null`이다 — 길이 막힌 채 마을이 잠겨 있지 않게.
 */
export function levelLesson(profile: PlayerProfile): 'send' | 'mail' | 'lead' | 'done' | null {
  if (profile.cityLevel !== 2 || guideSeen(profile, 'card.leveled')) return null;
  const gift = profile.guideGifts?.levelUp;
  if (!gift) return guideGiftDue(profile)?.kind === 'levelUp' ? 'send' : null;
  const officer = gift.officer as OfficerId | undefined;
  const inst = officer ? profile.roster[officer] : undefined;
  if (!officer || !inst) return null;
  if (inst.level > (gift.level ?? 1)) return 'done';
  if (!gift.claimed) return 'mail';
  return canLevelUp(profile, officer).ok ? 'lead' : null;
}

/** 첫 강화에 카드를 받은 장수 */
export const lessonOfficer = (profile: PlayerProfile): OfficerId | null => (profile.guideGifts?.levelUp?.officer as OfficerId | undefined) ?? null;

/** **[마을로]를 아직 감추나** — 첫 강화가 끝난 뒤에 보인다 (2026-12-17 기획자, 시나리오 6). 이미 [마을로]를 배운 계정에서는 도로 감추지 않는다 */
export const townHeld = (profile: PlayerProfile): boolean => {
  if (guideSeen(profile, 'town.open')) return false;
  const lesson = levelLesson(profile);
  return lesson !== null && lesson !== 'done';
};

/** 첫 강화를 마쳤고 산 너머에 지은 것이 있는데 아직 [마을로]를 안 배웠다 — 메인으로 나오게 이끈다 */
export const townDue = (profile: PlayerProfile): boolean =>
  guideSeen(profile, 'card.leveled') && !guideSeen(profile, 'town.open') && GUIDE_BUILDINGS.some((b) => buildingLevel(profile, b) > 0);

// ── 시나리오 7 ~ 9 · 첫 제조 · 첫 연구 (2026-12-17 기획자) ─────────

/** 대장간 · 태학에서 처음 하나를 시작해 봤나 — 끝낸 것이 있으면 안내를 못 들었어도 해 본 것이다 */
const triedForge = (profile: PlayerProfile): boolean => guideSeen(profile, 'forge.started') || forgeOf(profile).done.length > 0;
const triedAcademy = (profile: PlayerProfile): boolean => guideSeen(profile, 'academy.started') || academyOf(profile).done.length > 0;

/** 첫 도적떼의 이야기를 다 듣고 철조망 선물까지 받았다 — 그 뒤로 마을의 다음 건물을 이끈다 */
const raidLessonDone = (profile: PlayerProfile): boolean =>
  guideSeen(profile, 'raid.after') && guideGiftDue(profile)?.kind !== 'firstRaid' && !guideGiftWaiting(profile, 'firstRaid');

/**
 * 안내가 휴면(`cityWorks`)을 묻는 시각 — **마지막 정산 시각**이다. 안내는 시각을 안 받아서 계정에 적힌 군량 정산(`grainAt`)을 읽는다
 * (자투리 탓에 한 시간쯤 늦을 수 있지만, 휴면으로 막힌 [연구하기]를 표지로 가리키지만 않으면 된다)
 */
const settledAt = (profile: PlayerProfile): number => profile.grainAt ?? 0;
const cityAsleep = (profile: PlayerProfile): boolean => !cityWorks(profile, settledAt(profile));

/** **마을에서 다음에 들를 건물** — 대장간, 그다음 태학. 거기서 하나를 시작해 볼 때까지 */
export function villageNext(profile: PlayerProfile): 'forge' | 'academy' | null {
  if (tourActive(profile) || !raidLessonDone(profile) || cityAsleep(profile)) return null;
  if (forgeLevel(profile) > 0 && !triedForge(profile)) return 'forge';
  return academyLevel(profile) > 0 && !triedAcademy(profile) ? 'academy' : null;
}

/** 첫 제조의 병기 — 축하까지 봐서 장터에 진열됐을 때만. 전투 아이템 판이 이것이 있는 쪽부터 편다 */
export const firstForged = (profile: PlayerProfile): string | null => {
  const shelf = new Set(forgeShelf(profile, settledAt(profile)).map((x) => x.id));
  return forgeOf(profile).done.flatMap((d) => d.items).find((id) => shelf.has(id)) ?? null;
};

/** 첫 제조의 선물(금화)이 궁성에서 기다린다 — 대장간 · 마을에서 나오게 이끈다 */
const craftGiftOpen = (profile: PlayerProfile): boolean =>
  guideGiftDue(profile)?.kind === 'firstForge' || guideGiftWaiting(profile, 'firstForge');

/**
 * **첫 연구로 강화된 책략과 그것을 지닌 장수** — 지닌 장수가 없으면 `null`(그때는 이 길이 안 열린다, 기획자). 여럿이면 레벨이 높은 장수.
 * 둘째 연구까지 끝난 뒤에 뒤늦게 「첫 연구를 축하」하지 않는다
 */
export function researchLesson(profile: PlayerProfile): { tactic: string; officer: OfficerId } | null {
  const a = academyOf(profile);
  const done = a.done[0];
  if (!done || (a.notice?.length ?? 0) > 0 || guideSeen(profile, 'card.research')) return null;
  if (a.done.length > 1 && !guideSeen(profile, 'research.done')) return null;
  const base = upgradeDef(done.tactic)?.base as TacticId | undefined;
  const who = base && Object.values(profile.roster).filter((o) => tacticsOf(o).includes(base))
    .sort((x, y) => y.level - x.level || x.officer.localeCompare(y.officer))[0];
  return who ? { tactic: done.tactic, officer: who.officer } : null;
}

/** 성 안에서 이끄는 일 셋 — 첫 제조한 병기를 사러 장터로 · 강화된 책략을 보러 궁궐로 · 초기화를 보러 장터로 */
function townQuest(profile: PlayerProfile): 'craft' | 'research' | 'market' | null {
  if (profile.guideGifts?.firstForge?.claimed && !guideSeen(profile, 'items.forged') && firstForged(profile)) return 'craft';
  if (researchLesson(profile)) return 'research';
  return raidLessonDone(profile) && forgeLevel(profile) > 0 && academyLevel(profile) > 0 && triedForge(profile) && triedAcademy(profile)
    && !guideSeen(profile, 'goods.reset') ? 'market' : null;
}

/**
 * **수성군의 책략 · 고유기술 방침을 배울 차례인가** (2026-12-17 기획자) — 장수를 한 명이라도 올렸고 행동 방침까지 정한 수성군이 서 있다.
 * 두 판의 말을 다 들으면 끝난다
 */
export const policyLesson = (profile: PlayerProfile): boolean =>
  !tourActive(profile) && garrisonOf(profile)?.policy !== undefined && guideSeen(profile, 'garrison.save')
  && (!guideSeen(profile, 'garrison.tactic') || !guideSeen(profile, 'garrison.skill'))
  && Object.values(profile.roster).some((o) => o.level >= 2);

// ── 시나리오 10 — 둘째 증축 · 진급 · 새로 커진 곳 (2026-12-18 기획자) ─────────

/**
 * **막 진급했는데 메인의 축하를 아직 못 들었다** — 그 레벨(3 · 5 · 7 · 9), 아니면 `null`. 증축을 마친 자리에서 「메인으로」 이끌고,
 * 그동안 옷 · 호칭은 앞 단 그대로다(`guideRankLevel`)
 */
export function promotionPending(profile: PlayerProfile): number | null {
  const lv = [...PROMOTION_LEVELS].reverse().find((l) => l <= profile.cityLevel);
  return lv !== undefined && !guideSeen(profile, `city.lv${lv}` as GuideId) ? lv : null;
}

/**
 * **내관 · 무관의 옷과 호칭에 쓰는 도시 레벨** (2026-12-18 기획자 — 「메인에 나와야 비로소 옷이 바뀌고 호칭도 그때부터」). 진급 축하(`city.lvN`)를
 * 듣기 전에는 앞 단이다. 안내를 끈 사람은 축하를 안 들으므로 화면이 도시 레벨 그대로 쓴다(`guideScript.ts`의 `rankLevel`)
 */
export const guideRankLevel = (profile: PlayerProfile): number => {
  const p = promotionPending(profile);
  return p === null ? profile.cityLevel : p - 1;
};

/** 도시 관리에서 「메인으로 나가시지요」를 들었다 — 황궁이면 경하의 말 */
const promotionHeard = (profile: PlayerProfile): boolean =>
  guideSeen(profile, promotionPending(profile) === MAX_CITY_LEVEL ? 'city.crowned' : 'city.promoted');

/** 막힌 조건 → 그 조건을 채우는 곳을 말하는 안내 (시나리오 11) */
const BLOCKED_STEP: Record<UpgradeCheck['kind'], GuideId> = {
  emperor: 'city.noEmperor', topOfficers: 'city.needTop', officers: 'city.needOfficers', wins: 'city.needWins', materials: 'city.needMaterials',
};

/**
 * **증축 조건이 막혔다 — 조건마다 처음 한 번** (2026-12-18 기획자, 시나리오 11). 셋째 증축(Lv3 → 4)부터 — 그 앞은 첫 증축 · 둘째 증축의 길이 말한다.
 * 한 방문에 하나, 표의 차례대로(황제 → 장수 → S·A급 → 승리 → 자재). 황제는 Lv10 증축의 말(`city.top`)을 들은 뒤에
 */
function blockedStep(profile: PlayerProfile): GuideId | null {
  if (profile.cityLevel < 3 || tourActive(profile)) return null;
  for (const c of upgradeChecklist(profile)?.checks ?? []) {
    if (c.ok) continue;
    if (c.kind === 'emperor' && !guideSeen(profile, 'city.top')) continue;
    const step = once(profile, BLOCKED_STEP[c.kind]);
    if (step) return step;
  }
  return null;
}

type GrownBuilding = 'palace' | 'barracks' | 'market' | 'academy' | 'farm' | 'forge' | 'hospital';
const GROWN_BUILDINGS: readonly GrownBuilding[] = ['palace', 'barracks', 'market', 'academy', 'farm', 'forge', 'hospital'];

/**
 * 새로 커진 그 건물에 처음 들렀다 — 한 마디. 진급 축하를 들은 뒤에만(`cityGrown.ts`). 이번에 최고 레벨이 됐으면 그 뜻(`max.*`)이 그 몫이다.
 * **둘러보기가 없는 증축(Lv4 · 6 · 8 · 10)으로 최고 레벨이 된 건물**도 처음 들르면 `max.*`를 한 번 (시나리오 11) — 진급 축하를 기다리는 동안은 안 선다
 */
const grownStep = (profile: PlayerProfile, b: GrownBuilding): GuideId | null => {
  if (grownOpen(profile) && cityGrown(profile).includes(b)) {
    // 새로 지은 병원은 첫 방문의 소개(`building.hospital`)가 그 몫이다
    const id = grownGuideOf(profile, b);
    return id.startsWith('grown.') || id.startsWith('max.') ? once(profile, id as GuideId) : null;
  }
  return buildingMaxed(profile, b) && promotionPending(profile) === null ? once(profile, `max.${b}`) : null;
};

/** 첫 도적떼에 세운 보초병이 이긴다고 보는가 — 아무도 안 세웠으면 `null` */
const firstGuards = (profile: PlayerProfile): 'strong' | 'weak' | null =>
  guardsOf(profile).length === 0 ? null : raidAutoForecast(profile)?.win ? 'strong' : 'weak';

/** 궁궐에 빈자리가 하나도 없고, 궁궐을 더 키울 수 있다 — 장수 모집이 모두 막힌다 */
const poolFull = (profile: PlayerProfile): boolean =>
  poolSeatsFree(profile) === 0 && buildingLevel(profile, 'palace') < (buildingById.get('palace')?.maxLevel ?? 0);

/** 공격대가 나갈 군량이 모자라다 — 공격대가 서 있을 때만 */
export function grainShort(profile: PlayerProfile): boolean {
  const atk = attackSquadOf(profile);
  return atk !== null && profile.grain < squadGrainCost(profile, atk.picks.map((p) => p.officer));
}

/** 머리 줄의 방패 단추로 이끄는 중 — 「자리를 비운 사이」를 들었고 방어 기록을 아직 안 열어 봤다 */
export const defenseLead = (profile: PlayerProfile): boolean =>
  guideSeen(profile, 'main.defense') && !guideSeen(profile, 'defense.list');

/** 첫 증축의 길이 열려 있나 — 자재만 모자라(첫 승리 선물) 곧 열리는 것까지 */
const firstGrowthOpen = (profile: PlayerProfile): boolean =>
  profile.cityLevel === 1 && (growthCue(profile) !== null || guideGiftDue(profile) !== null || guideGiftWaiting(profile, 'firstWin'));

/**
 * 컬렉션의 길 — **처음 한 번씩**이다. 스스로 이미 등록(완성)해 본 계정에는 안 나온다. 한 컬렉션이 둘 다 되면 등록이 먼저이고,
 * 상세의 말까지 들었으면 목록의 끝 마디(`collection.registerEnd`)만 남아 다른 화면은 이끌지 않는다.
 */
function collectionQuest(profile: PlayerProfile): 'register' | 'complete' | null {
  if (tourActive(profile)) return null;
  const prog = collectionOf(profile);
  const regDone = guideSeen(profile, 'collection.registerEnd');
  if (!regDone && guideSeen(profile, 'collection.cardRegister')) return null;
  const wantReg = !regDone && Object.values(prog.slots).every((s) => s.length === 0);
  const wantDone = !guideSeen(profile, 'collection.cardComplete') && Object.keys(prog.completedAt).length === 0;
  if (!wantReg && !wantDone) return null;
  const ready = collectionRows(profile).filter((r) => r.status !== 'done' && r.ready > 0);
  if (wantReg && ready.length > 0) return 'register';
  return wantDone && ready.some((r) => r.missing === 0) ? 'complete' : null;
}

/** 용병 시장에서 「메인 화면으로 가시지요」라고 할 일 — 첫 증축의 선물을 이미 들었으면 컬렉션은 나중이다 */
function mercQuest(profile: PlayerProfile): 'emperor' | 'register' | 'complete' | null {
  if (tourActive(profile)) return null;
  if (hasEmperor(profile) && !guideSeen(profile, 'emperor')) return 'emperor';
  if (townQuest(profile) && !guideSeen(profile, 'merc.register') && !guideSeen(profile, 'merc.complete')) return null;
  const clx = collectionQuest(profile);
  if (!clx || guideSeen(profile, `main.${clx}`)) return null;
  return firstGrowthOpen(profile) && guideSeen(profile, 'city.gift') ? null : clx;
}

/** **보관함에서 들리고 거두는 법을 배우는 중인가** — 화면이 확인 판의 단추를 밝히고, 「지급했습니다」 말을 거른다 */
export const itemLesson = (profile: PlayerProfile): boolean =>
  !tourActive(profile) && marketOwnedCount(profile) > 0 && !guideSeen(profile, 'storage.revoked');

/** 메인에서 가리킬 건물 — 길이 있으면 그 건물, 없으면 첫 증축의 길(궁궐) */
export function mainLead(profile: PlayerProfile): 'palace' | 'board' | 'market' | null {
  if (defenseLead(profile)) return null;
  const quest = guideQuest(profile);
  if (quest) return quest === 'register' || quest === 'complete' ? 'board' : quest === 'craft' || quest === 'market' || quest === 'surplus' ? 'market' : 'palace';
  // 우편에 선물이 와 있으면 우편 단추가 먼저다 (2026-12-17)
  if (giftInMail(profile) || townNext(profile)) return null;
  return growthCue(profile) ? 'palace' : null;
}

/** 안내의 선물이 우편에 와 있다 — 첫 증축의 자재 · 첫 강화의 카드 · 첫 도적떼의 철조망 · 첫 제조의 금화 */
const giftInMail = (profile: PlayerProfile): boolean =>
  (profile.cityLevel === 1 && guideGiftWaiting(profile, 'firstWin')) || levelLesson(profile) === 'mail' || guideGiftWaiting(profile, 'firstRaid') || guideGiftWaiting(profile, 'firstForge')
  || tourGiftWaiting(profile) !== null;

/** [마을로]를 누르라고 했고 아직 안 가 봤다 */
const townNext = (profile: PlayerProfile): boolean => guideSeen(profile, 'town.open') && !guideSeen(profile, 'town.enter');

/**
 * **지금 화면에서 다음에 누를 곳** — 말이 끝난 뒤에도 그 일을 할 때까지 초록으로 남는 표지 (2026-12-16 기획자). 계정에서 내므로
 * 나갔다 다시 들어와도 남은 걸음이 빛난다. 이름 → 요소는 화면(`guideScript.ts`의 `SPOT_SELECTOR`)이 안다.
 */
export type GuideCue =
  | 'officersDoor' | 'cityDoor' | 'homeBtn' | 'backBtn' | 'officerRow' | 'palaceRow' | 'cardClose' | 'peekClose'
  | 'goldDoor' | 'mercDoor' | 'goodsDoor' | 'itemsDoor' | 'collectionDoor' | 'rankingDoor' | 'tutorialDoor' | 'prepareDoor'
  // 도중에 만날 수 있는 일 (2026-12-17)
  | 'emperorRow' | 'freeRow' | 'storageDoor' | 'storeItem' | 'storeHeld' | 'pickFree' | 'askOk' | 'cardItems' | 'heldCell' | 'heldRevoke' | 'heldDone'
  | 'defenseBtn'
  // 시나리오 4 ~ 6 (2026-12-17)
  | 'mail' | 'gate' | 'farmHot' | 'levelRow' | 'cardLevels' | 'guardsOpen' | 'guardSlot' | 'guardRow' | 'guardsBack' | 'raidOpen' | 'raidFight'
  // 시나리오 7 ~ 9 · 첫 제조 · 첫 연구 · 수성군의 방침 (2026-12-17)
  | 'forgeHot' | 'academyHot' | 'researchDoor' | 'startBtn' | 'forgedItem' | 'researchRow' | 'defenseDoor' | 'policyNext'
  // 시나리오 10 · 첫 병원 (2026-12-18)
  | 'admitDoor'
  // 중원 (2026-12-31)
  | 'campHot' | 'campUnitsDoor' | 'campShopDoor' | 'campSoloBtn' | 'campTeamBtn' | 'campBack' | 'ruinsGo';

/** 길 넷의 다음 누를 곳 — 컬렉션 목록의 줄은 안 단다(그 줄은 이미 노랑 · 초록으로 빛나고, 그 색을 방금 설명했다) */
function questCue(profile: PlayerProfile, screen: GuideScreen, ctx: GuideContext): GuideCue | null {
  const heard = (id: GuideId): boolean => guideSeen(profile, id);
  const quest = guideQuest(profile);
  switch (screen) {
    case 'main':
      if (ctx.view === 'ext') return heard('town.enter') && firstRaidWaiting(profile.raid) ? 'farmHot'
        : heard('wire.gift') && guideGiftWaiting(profile, 'firstRaid') ? 'mail'
          : heard('grown.gift') && tourGiftWaiting(profile) !== null ? 'mail'
            : heard('town.enter') ? extCue(profile, quest) : null;
      // 길이 없고 증축할 채비도 아니면 마을의 다음 건물로 — 철조망 선물을 성 안에서 받았어도 길이 이어진다
      return defenseLead(profile) ? 'defenseBtn' : giftInMail(profile) ? 'mail' : townNext(profile) ? 'gate'
        : !quest && !growthCue(profile) && villageNext(profile) ? 'gate' : null;
    // 첫 증축이 끝났다 — 메인에서 다음 선물이 기다린다 · 첫 강화를 마쳤다 — 메인에서 마을로
    case 'city': return (heard('city.upgraded') && levelLesson(profile) === 'send') || (promotionPending(profile) !== null && promotionHeard(profile)) ? 'homeBtn' : null;
    case 'building': {
      if (ctx.building === 'forge' || ctx.building === 'academy') return workshopCue(profile, ctx.building);
      // 첫 병원 — 소개를 들었으면 입원실을 한 번 열어 볼 때까지 (2026-12-18 기획자)
      if (ctx.building === 'hospital') return heard('building.hospital') && !heard('hospital.ward') ? 'admitDoor' : null;
      if (ctx.building !== 'farm' || !firstRaidWaiting(profile.raid) || !heard('raid.first')) return null;
      return firstGuards(profile) === 'strong' ? 'raidOpen' : 'guardsOpen';
    }
    case 'forgeRoom': return heard('forge.room') && !triedForge(profile) ? 'startBtn' : null;
    case 'academyRoom': return heard('academy.room') && !triedAcademy(profile) ? 'startBtn' : null;
    case 'market': return quest === 'craft' && heard('market.toForged') ? 'itemsDoor' : quest === 'market' && heard('market.toReset') ? 'goodsDoor'
      : quest === 'surplus' && heard('market.toSurplus') ? 'mercDoor' : null;
    case 'squads': return policyLesson(profile) && heard('squads.policy') ? 'defenseDoor' : null;
    case 'garrison': {
      // 지금 판의 말을 들었으면 아직 안 본 판으로 — 행동 → 책략 → 고유기술
      if (!policyLesson(profile)) return null;
      const here = ctx.tab === 'tactic' ? 'garrison.tactic' : ctx.tab === 'skill' ? 'garrison.skill' : 'garrison.more';
      return heard(here) ? 'policyNext' : null;
    }
    case 'farmGuards': {
      if (!firstRaidWaiting(profile.raid)) return null;
      const guards = firstGuards(profile);
      return guards === 'strong' ? (heard('raid.ready') ? 'guardsBack' : null) : guards === null && heard('raid.guard') ? 'guardSlot' : null;
    }
    case 'guardPick': return firstRaidWaiting(profile.raid) && heard('raid.pick') ? 'guardRow' : null;
    case 'raidPrep': return firstRaidWaiting(profile.raid) && heard('raid.auto') ? 'raidFight' : null;
    case 'marketMerc': {
      const q = mercQuest(profile);
      return (q && heard(`merc.${q}`)) || (quest === 'full' && !heard('main.full')) ? 'homeBtn' : null;
    }
    case 'marketItems':
      // 첫 제조한 병기 — 막 들은 뒤, 살 때까지
      if (!ctx.bought && profile.guide?.seen.at(-1) === 'items.forged') return 'forgedItem';
      return itemLesson(profile) && heard('market.bought') && !heard('storage.item') && !heard('storage.given') ? 'storageDoor' : null;
    case 'marketStorage':
      if (!itemLesson(profile)) return quest === 'items' && !heard('main.items') ? 'homeBtn' : null;
      return carriedAny(profile) ? (heard('storage.given') ? 'storeHeld' : null) : heard('storage.item') ? 'storeItem' : null;
    case 'storagePick': return itemLesson(profile) && heard('storage.pick') ? 'pickFree' : null;
    // 막 진급했다 — 메인의 축하로 (2026-12-18)
    case 'palace': return promotionPending(profile) !== null && promotionHeard(profile) ? 'homeBtn'
      : quest === 'emperor' ? (heard('palace.emperor') ? 'officersDoor' : null) : quest === 'items' || quest === 'level' || quest === 'research' ? 'officersDoor'
      : townDue(profile) ? 'homeBtn'
      : quest === 'full' && heard('palace.full') ? 'cityDoor' : null;
    case 'officers': return quest === 'emperor' ? (heard('officers.emperor') ? 'emperorRow' : null)
      : quest === 'level' ? (heard('officers.level') ? 'levelRow' : null)
      : townDue(profile) ? 'homeBtn'
      : quest === 'research' && heard('officers.research') ? 'researchRow'
      : quest === 'items' && heard('officers.items') ? 'freeRow' : null;
    case 'officerCard':
      if (ctx.lesson && quest === 'level') return heard('card.level') ? 'cardLevels' : null;
      if (ctx.lesson && townDue(profile)) return 'cardClose';
      return quest === 'items' && ctx.canHold && heard('card.items') && !heard('held.revoke') ? 'cardItems' : null;
    case 'heldPick':
      if (quest !== 'items') return null;
      if (ctx.held) return heard('held.revoke') ? 'heldRevoke' : heard('held.pick') && !heard('card.itemHeld') ? 'heldDone' : null;
      return heard('held.revoke') ? 'heldDone' : heard('held.pick') ? 'heldCell' : null;
    case 'board': return collectionQuest(profile) ? 'collectionDoor' : null;
    // 중원 (2026-12-31)
    case 'field': {
      const path = campPath(profile);
      return (path && path !== 'free' && heard('field.enter')) || (heard('ruins.won') && !heard('camp.merit') && meritLead(profile)) ? 'campHot' : null;
    }
    case 'camp': {
      if (!heard('camp.intro')) return null;
      const path = campPath(profile);
      return path === 'solo' || path === 'team' ? 'campUnitsDoor' : path === 'shop' ? 'campShopDoor' : path === 'free' ? 'homeBtn'
        : heard('camp.merit') && meritLead(profile) ? 'campShopDoor' : null;
    }
    case 'campUnits': {
      const path = campPath(profile);
      return path === 'solo' ? (heard('camp.solo') ? 'campSoloBtn' : null) : path === 'team' ? (heard('camp.team') ? 'campTeamBtn' : null)
        : path === 'shop' ? 'campBack' : null;
    }
    case 'campShop': return campPath(profile) === 'free' ? 'homeBtn' : null;
    case 'ruins': return heard('ruins.won') && !heard('camp.merit') && meritLead(profile) ? 'homeBtn'
      : profile.guide?.seen.at(-1) === 'ruins.intro' && ruinsTotals(profile).cleared === 0 ? 'ruinsGo' : null;
    default: return null;
  }
}

/** 마을에서 누를 곳 — 성 안에서 기다리는 일(선물 · 병기 · 강화된 책략)이 먼저, 그다음 대장간 · 태학, 끝으로 장터 */
function extCue(profile: PlayerProfile, quest: GuideQuest | null): GuideCue | null {
  if (craftGiftOpen(profile) || quest === 'craft' || quest === 'research') return 'gate';
  const next = villageNext(profile);
  return next ? `${next}Hot` : quest === 'market' ? 'gate' : null;
}

/** 대장간 · 태학의 첫 모습에서 누를 곳 — 아직 안 해 봤으면 [제조하기] · [연구하기], 할 말을 다 들었으면 [도시로] */
function workshopCue(profile: PlayerProfile, b: 'forge' | 'academy'): GuideCue | null {
  const heard = (id: GuideId): boolean => guideSeen(profile, id);
  const a = b === 'forge' ? forgeOf(profile) : academyOf(profile);
  if (!cityAsleep(profile) && !a.research && a.done.length === 0 && heard(`building.${b}`) && !heard(`${b}.started`)) return 'researchDoor';
  if (b === 'forge' && heard('forge.first') && craftGiftOpen(profile)) return 'homeBtn';
  if (!heard(`${b}.started`)) return null;
  const next = villageNext(profile);
  return (next !== null && next !== b) || guideQuest(profile) === 'market' ? 'homeBtn' : null;
}

/** 전투 아이템을 들려 보낸 장수가 있나 */
const carriedAny = (profile: PlayerProfile): boolean => Object.values(profile.marketCarry ?? {}).some(Boolean);

export function guideCue(profile: PlayerProfile, screen: GuideScreen, ctx: GuideContext = {}): GuideCue | null {
  const heard = (id: GuideId): boolean => guideSeen(profile, id);
  // 다섯 판을 마쳤다 — 목록에서는 [뒤로 가기], 병영에서는 부대가 다 설 때까지 [출진 준비]
  if (screen === 'tutorial') return heard('tutorial.allDone') && !heard('barracks.sortieOpen') ? 'backBtn' : null;
  if (screen === 'barracks' && heard('barracks.sortieOpen')) {
    return attackSquadOf(profile) === null || garrisonOf(profile) === null || (heard('barracks.policy') && policyLesson(profile)) ? 'prepareDoor' : null;
  }
  if (!tourActive(profile)) return questCue(profile, screen, ctx);
  switch (screen) {
    case 'palace':
      if (!heard('palace.intro')) return null;
      return !heard('officer.card') ? 'officersDoor' : !heard('city.intro') || !heard('city.building') ? 'cityDoor' : 'homeBtn';
    case 'officers': return heard('officer.card') ? (heard('city.intro') ? null : 'backBtn') : heard('officers.intro') ? 'officerRow' : null;
    case 'officerCard': return heard('officer.card') ? 'cardClose' : null;
    case 'city': return heard('city.building') ? 'homeBtn' : heard('city.intro') ? 'palaceRow' : null;
    case 'cityPeek': return heard('city.building') ? 'peekClose' : null;
    case 'market': {
      if (!heard('market.intro')) return null;
      const next = TOUR_MARKET.find((id) => !heard(id));
      return next === undefined ? 'homeBtn' : MARKET_DOORS[next];
    }
    case 'marketGold': return heard('market.gold') ? 'backBtn' : null;
    case 'marketMerc': return heard('market.merc') ? 'backBtn' : null;
    case 'marketGoods': return heard('market.goods') ? 'backBtn' : null;
    case 'marketItems': return heard('market.items') ? 'homeBtn' : null;
    case 'board':
      if (!heard('board.intro')) return null;
      return !heard('collection.intro') ? 'collectionDoor' : !heard('ranking.intro') ? 'rankingDoor' : 'homeBtn';
    case 'collection': return heard('collection.intro') ? 'backBtn' : null;
    case 'ranking': return heard('ranking.intro') ? 'homeBtn' : null;
    case 'barracks': return heard('barracks.intro') ? 'tutorialDoor' : null;
    default: return null;
  }
}

/** 산 너머 건물 넷 — `building.*` 안내의 꼬리. 데이터의 건물 id와 같다 */
export const GUIDE_BUILDINGS = ['academy', 'farm', 'hospital', 'forge'] as const;
export type GuideBuilding = typeof GUIDE_BUILDINGS[number];

const KNOWN = new Set<string>(GUIDE_IDS);
export const isGuideId = (id: unknown): id is GuideId => typeof id === 'string' && KNOWN.has(id);

/** 본 안내 — 본 순서대로 */
export interface GuideProgress {
  seen: GuideId[];
  /** S급 튜토리얼 소식을 전한 장수 (2026-12-18) — `sTutorialNews` */
  sTold?: OfficerId[];
}

export const guideSeen = (profile: PlayerProfile, id: GuideId): boolean =>
  profile.guide?.seen.includes(id) ?? false;

/**
 * 봤다고 적는다. 이미 봤으면 **같은 객체**를 돌려준다 — 화면이 「바뀌었으면 저장」으로 쓴다.
 *
 * 도시 레벨 안내는 **그 아래 레벨 것까지 함께 적는다** — Lv3에서 처음 이 기능을 만난 계정(또는 관리자가 레벨을
 * 올린 계정)이 Lv2 안내를 뒤늦게 받지 않게. 지난 레벨의 소식은 이미 지난 일이다.
 */
export function markGuideSeen(profile: PlayerProfile, id: GuideId): PlayerProfile {
  const ids: GuideId[] = [id];
  const lv = cityGuideLevelOf(id);
  if (lv !== null) for (const l of CITY_GUIDE_LEVELS) if (l < lv) ids.push(`city.lv${l}`);
  // 첫 승리 선물의 둘째 마디가 「증축할 채비가 갖추어졌다 · 궁궐로」다 — 같은 말(`city.ready`)을 잇지 않는다
  if (id === 'city.giftGo') ids.push('city.ready');
  if (id === 'result.gift') ids.push('result.home');
  // 첫 강화를 따라 해 봤다 — 궁궐의 소개(증축 · 강화)와 「레벨업할 수 있다」는 같은 이야기다. 농지도 첫 도적떼로 배웠다 (2026-12-17)
  if (id === 'card.leveled') ids.push('palace.grow', 'officer.levelup');
  if (id === 'raid.after') ids.push('building.farm');
  // S급 튜토리얼 소식 — 들을 때마다 그때의 새 S급을 전한 것으로. [출진 준비]가 열릴 때 거느린 S급은 그 말이 이미 전했다 (2026-12-18)
  const tell = id === 'main.sTutorial' ? sTutorialNews(profile)
    : id === 'barracks.sortieOpen' ? S_TUTORIAL_OFFICERS.filter((o) => tutorialStatus(profile, sTutorialId(o)) !== 'hidden') : [];
  const told = profile.guide?.sTold ?? [];
  const more = tell.filter((o) => !told.includes(o));
  const fresh = ids.filter((g) => !guideSeen(profile, g));
  if (fresh.length === 0 && more.length === 0) return profile;
  const guide: GuideProgress = { ...profile.guide, seen: [...(profile.guide?.seen ?? []), ...fresh] };
  if (more.length > 0) guide.sTold = [...told, ...more];
  return { ...profile, guide };
}

const cityGuideLevelOf = (id: GuideId): CityGuideLevel | null => {
  const m = /^city\.lv(\d+)$/.exec(id);
  return m ? Number(m[1]) as CityGuideLevel : null;
};

/** 도시의 어느 쪽에 서 있나 — 성 안(`core`) · 산 너머(`ext`). `MainScreen`의 `CityView`와 같은 값 */
export type GuideView = 'core' | 'ext';

/** 화면이 넘겨주는 사정 — 메인만 쓴다. `extended`는 산 너머 건물이 하나라도 있나(`hasExtendedCity`, 화면 쪽 함수라 값으로 받는다) */
export interface GuideContext {
  view?: GuideView;
  extended?: boolean;
  /** [중원으로]가 서 있나 — 열렸고 둘러보는 중이 아니다(메인) */
  fieldGate?: boolean;
  /** 산 너머 건물 화면 — 어느 건물인가 */
  building?: string;
  /**
   * 첫 편성의 화면 사정 (2026-11-13, 12-16) — 계정에 없는, 화면만 아는 값.
   * `role` — 지금 다루는 부대. `filled` — 앞에서부터 장수가 찬 줄 수(부대 편집).
   * `placing` — 장수를 눌러 설 칸을 고르는 중 · `placed` — King을 세워 봤다(배치). `piece` — 지금 정할 기물, 다 정했으면 `null`(방침)
   */
  role?: 'attack' | 'defense';
  filled?: number;
  placing?: boolean;
  placed?: boolean;
  piece?: PieceType | null;
  /**
   * 도중에 만날 수 있는 일 (2026-12-17). `bought` — 이번 방문에 전투 아이템을 샀다(전투 아이템 판). `emperor` — 연 상세가 황제다 ·
   * `canHold` — 아이템을 들 수 있는 장수다(수성군 · 농지 보초병이 아니다) · `held` — 그 장수가 들고 있다(장수 상세 · 아이템 설정).
   * `canRegister` · `canComplete` — 연 컬렉션을 지금 등록 · 완성할 수 있다(컬렉션 상세)
   */
  bought?: boolean;
  emperor?: boolean;
  canHold?: boolean;
  held?: boolean;
  canRegister?: boolean;
  canComplete?: boolean;
  /**
   * 더 찾은 여섯 (2026-12-17). `lost` — 이번 접속에서 싸움에 졌다(온라인 · AI 대전, 메인) · `attacks` — 아직 안 본 공격의 수(메인) ·
   * 방어 기록 팝업에 실린 줄 수 · `dup` — 이번 방문의 모집에서 이미 거느린 장수가 나왔다(용병 시장)
   */
  lost?: boolean;
  attacks?: number;
  dup?: boolean;
  /** 첫 강화의 장수다(`lessonOfficer`) — 장수 상세 · 강화 판 (2026-12-17) */
  lesson?: boolean;
  /** 첫 연구로 강화된 책략을 지닌 장수다 — 장수 상세 (2026-12-17) */
  knows?: boolean;
  /** 수성군 방침의 지금 판 (2026-12-17) */
  tab?: 'stance' | 'tactic' | 'skill';
  /** 첫 도적떼의 결말을 보고 [확인]을 눌렀다 — 도적단 퇴치 화면만 안다 (2026-12-17) */
  fought?: boolean;
  /**
   * 장수 상세 (2026-12-18) — 그 장수가 최고 레벨이다. 도시 레벨에 막힌 것은 안내가 아니라 장수 상세의 내관이 이미 말한다(`levelup.cityCap`)
   */
  maxed?: boolean;
  /** 옛 전장 — 방금 끝난 판의 결말 (2026-12-31) */
  after?: 'won' | 'lost';
}

/** 방침을 정하는 차례 — 수성군에 있는 기물만 이 차례로 한 걸음씩 (2026-12-16 기획자) */
export const GARRISON_STEPS: readonly { piece: PieceType; id: GuideId }[] = [
  { piece: 'King', id: 'garrison.intro' }, { piece: 'Rock', id: 'garrison.rock' }, { piece: 'Queen', id: 'garrison.queen' },
  { piece: 'Bishop', id: 'garrison.bishop' }, { piece: 'Knight', id: 'garrison.knight' }, { piece: 'Pawn', id: 'garrison.pawn' },
];

const mercStep = (profile: PlayerProfile): GuideId | null => {
  const quest = mercQuest(profile);
  return quest ? once(profile, `merc.${quest}`) : null;
};

/** 이 화면에서 아직 안 본 것 하나 */
const once = (profile: PlayerProfile, id: GuideId): GuideId | null => (guideSeen(profile, id) ? null : id);

/**
 * **이 화면에서 지금 띄울 안내 하나** — 없으면 `null`.
 *
 * - **병영**은 기본 튜토리얼 셋을 끝냈는지로 갈린다 — 끝냈으면 「출정 길이 열렸다」만 나온다(잠긴 이야기는 지난 일이다).
 * - **장수 일람**은 레벨업할 수 있는 장수가 처음 생겼을 때 — 레벨업이 없는 첫 방문에는 「궁궐」 안내가 이미 이 화면을 말했다.
 */
export function pendingGuide(profile: PlayerProfile, screen: GuideScreen, ctx: GuideContext = {}): GuideId | null {
  switch (screen) {
    case 'main': return pendingMainGuide(profile, ctx.view ?? 'core', ctx.extended ?? false, ctx);
    // 중원 (2026-12-31 기획자)
    case 'field': return once(profile, 'field.enter') ?? (campPath(profile) === 'free' ? 'field.free' : null);
    case 'camp': return once(profile, 'camp.intro') ?? (meritLead(profile) ? once(profile, 'camp.merit') : null);
    case 'campUnits': {
      const path = campPath(profile);
      if (path === 'solo' || path === 'team') return once(profile, `camp.${path}`);
      // 이 길에서 정한 사람에게만 — 이미 다 정해 둔 사람에게 「끝났다」고 하지 않는다
      return path === 'shop' && (guideSeen(profile, 'camp.solo') || guideSeen(profile, 'camp.team')) ? once(profile, 'camp.ready') : null;
    }
    case 'campShop': return once(profile, 'camp.shop');
    case 'ruins': {
      if (!guideSeen(profile, 'ruins.intro')) return 'ruins.intro';
      const { cleared } = ruinsTotals(profile);
      return ctx.after === 'won' && cleared === 1 ? once(profile, 'ruins.won') : ctx.after === 'lost' && cleared === 0 ? once(profile, 'ruins.lost') : null;
    }
    case 'laststand': return once(profile, 'waves.intro');
    case 'arena': return once(profile, 'arena.intro');
    case 'rally': return once(profile, 'rally.intro');
    case 'pass': return once(profile, 'pass.intro');
    case 'barracks': {
      // 출정에 드는 판은 전투 기초 다섯(일기토 · 설전까지, 2026-11-14) — 다 끝내야 출진 준비가 열린다
      if (basicsDone(profile) < BASICS_TAB.length) return once(profile, 'barracks.intro');
      if (!guideSeen(profile, 'barracks.sortieOpen')) return 'barracks.sortieOpen';
      // 바로 안 누르고 나갔다가 부대 없이 다시 왔다 — 같은 방문에서는 화면이 거른다(`useGuide`의 `NOT_SAME_VISIT`)
      if (attackSquadOf(profile) === null) return once(profile, 'barracks.prepare');
      return (policyLesson(profile) ? once(profile, 'barracks.policy') : null) ?? grownStep(profile, 'barracks')
        ?? (grainShort(profile) ? once(profile, 'grain.short') : null);
    }
    case 'siege': return once(profile, 'siege.intro');
    // 장터 안 — 장터 홈의 소개를 들은 뒤에만(같은 화면에서 둘이 겹쳐 서지 않게)
    case 'marketGold': return guideSeen(profile, 'market.intro') ? once(profile, 'market.gold') : null;
    case 'marketGoods':
      if (!guideSeen(profile, 'market.intro')) return null;
      return once(profile, 'market.goods') ?? (guideQuest(profile) === 'market' ? once(profile, 'goods.reset') : null) ?? (guideSeen(profile, 'grain.short') && grainShort(profile) ? once(profile, 'goods.grain') : null);
    case 'marketMerc': {
      if (!guideSeen(profile, 'market.intro')) return null;
      const step = once(profile, 'market.merc') ?? mercStep(profile);
      if (step || tourActive(profile)) return step;
      if (guideQuest(profile) === 'surplus') return once(profile, 'merc.surplus');
      return (ctx.dup ? once(profile, 'merc.dup') : null) ?? (poolFull(profile) ? once(profile, 'merc.full') : null);
    }
    // 방어 기록 — 「자리를 비운 사이」를 듣고 열었을 때. 선전포고는 `WarInbox`가 남은 시간을 보고 세운다
    case 'defense': return guideSeen(profile, 'main.defense') && (ctx.attacks ?? 0) > 0 ? once(profile, 'defense.list') : null;
    case 'warCall': return tourActive(profile) ? null : once(profile, 'war.call');
    case 'warInbox': return once(profile, 'war.inbox');
    case 'marketItems': {
      if (!guideSeen(profile, 'market.intro')) return null;
      if (!guideSeen(profile, 'market.items')) return 'market.items';
      if (guideQuest(profile) === 'craft') return once(profile, 'items.forged');
      return ctx.bought && itemLesson(profile) && !guideSeen(profile, 'storage.item') && !guideSeen(profile, 'storage.given') ? once(profile, 'market.bought') : null;
    }
    // 보관함 (2026-12-17 기획자) — 아이템을 눌러 장수에게 → 얼굴이 붙었다 · 다시 눌러 거두기 → 이번에는 궁궐에서. 빈 보관함에서는 말하지 않는다
    case 'marketStorage':
      if (!guideSeen(profile, 'market.intro') || !itemLesson(profile)) return null;
      return carriedAny(profile) ? once(profile, 'storage.given') : guideSeen(profile, 'storage.given') ? 'storage.revoked' : once(profile, 'storage.item');
    case 'storagePick': return itemLesson(profile) ? once(profile, 'storage.pick') : null;
    // 장수 상세 패널 — 처음 열었을 때 파트마다 (2026-11-14 기획자). 장수 일람의 첫 안내(`officers.intro`)가 「장수를 눌러 보소서」로 이끈다
    case 'officerCard': {
      if (!guideSeen(profile, 'officer.card')) return 'officer.card';
      const quest = guideQuest(profile);
      if (quest === 'emperor') return ctx.emperor ? 'card.emperor' : null;
      if (ctx.lesson && levelLesson(profile) === 'done') return 'card.leveled';
      if (quest === 'level') return ctx.lesson ? once(profile, 'card.level') : null;
      if (quest === 'research') return ctx.knows ? 'card.research' : null;
      // 최고 레벨 — 처음 한 번 (2026-12-18 기획자)
      if (quest !== 'items') return tourActive(profile) || !ctx.maxed ? null : once(profile, 'card.maxed');
      // 들려 보고 거둬 봤으면 끝 마디 — 거두지 않고 닫았어도
      if (guideSeen(profile, 'held.revoke')) return 'items.end';
      if (!ctx.canHold) return null;
      return once(profile, 'card.items') ?? (ctx.held && guideSeen(profile, 'held.pick') ? once(profile, 'card.itemHeld') : null);
    }
    case 'levelUp': return ctx.lesson && guideQuest(profile) === 'level' ? once(profile, 'levelUp.pick') : null;
    // 증축 고르기 판 — 첫 증축에서 건물 일곱을 하나씩 소개한다 (2026-12-17 기획자)
    // 둘째 증축(진급 레벨로) — 궁궐은 정해져 있고 나머지는 마음대로 (2026-12-18 기획자)
    // 셋째 증축(Lv4)은 정해진 건물이 없다 · 마지막 일반 증축(Lv10) · 황궁(Lv11)은 고르지 않는다 · 최고 레벨 건물은 못 고른다 (시나리오 11)
    case 'cityUpgrade': {
      const to = profile.cityLevel + 1;
      if (profile.cityLevel === 1) return once(profile, 'upgrade.pick');
      if (to >= MAX_CITY_LEVEL) return once(profile, 'upgrade.top');
      const forced = PALACE_FORCED_LEVELS.includes(to) && forcedUpgradePicks(profile).length > 0 ? once(profile, 'upgrade.palace') : null;
      return forced ?? (to === 4 ? once(profile, 'upgrade.free') : null) ?? (to === MAX_CITY_LEVEL - 1 ? once(profile, 'upgrade.last') : null)
        ?? (GROWN_BUILDINGS.some((b) => buildingMaxed(profile, b)) ? once(profile, 'upgrade.maxed') : null);
    }
    case 'hospitalWard': return guideSeen(profile, 'building.hospital') ? once(profile, 'hospital.ward') : null;
    // 첫 도적떼 (2026-12-17 기획자) — 빈 자리를 누르라 → 이 장수가 좋다 → 나가서 싸우라
    case 'farmGuards': {
      if (!firstRaidWaiting(profile.raid)) return null;
      const guards = firstGuards(profile);
      return once(profile, guards === null ? 'raid.guard' : guards === 'strong' ? 'raid.ready' : 'raid.weak');
    }
    case 'guardPick': return firstRaidWaiting(profile.raid) ? once(profile, 'raid.pick') : null;
    // 물리치고 [확인]을 누르면 그 자리에서 이어 말한다 — 전투 방식 판을 [직접 전투]로 펴 놓고 (2026-12-17 기획자)
    case 'raidPrep': return ctx.fought ? (profile.raid?.first && !raidActive(profile.raid) ? once(profile, 'raid.after') : null)
      : firstRaidWaiting(profile.raid) && firstGuards(profile) !== null ? once(profile, 'raid.auto') : null;
    // 아이템 설정 판 — 빈손이면 고르는 법, 들고 있으면(들려 보고 다시 열었거나 이미 들고 있던 장수) 거두는 법
    case 'heldPick':
      if (guideQuest(profile) !== 'items') return null;
      if (!ctx.held) return guideSeen(profile, 'held.revoke') ? null : once(profile, 'held.pick');
      return guideSeen(profile, 'card.itemHeld') || !guideSeen(profile, 'held.pick') ? once(profile, 'held.revoke') : null;
    // 목록 — 처음엔 다섯 판 소개, 판을 마치고 올 때마다 마친 판 정리 + 다음 판 (2026-12-16 기획자). 밀린 것은 마지막 것만
    case 'tutorial': {
      const n = basicsDone(profile);
      if (n === 0) return once(profile, 'tutorial.list');
      if (n < BASICS_TAB.length) return once(profile, `tutorial.recap${n as 1 | 2 | 3 | 4}`);
      return guideSeen(profile, 'barracks.sortieOpen') ? once(profile, 'tutorial.pages') : once(profile, 'tutorial.allDone');
    }
    case 'market': {
      // 「장터가 Lv2가 되어 전투 아이템이 열렸다」(2026-11-14)는 2026-11-28에 걷었다 — 아이템을 Lv1부터 판다
      if (!guideSeen(profile, 'market.intro')) return 'market.intro';
      if (!tourActive(profile)) {
        const quest = guideQuest(profile);
        return quest === 'craft' ? once(profile, 'market.toForged') : quest === 'market' ? once(profile, 'market.toReset')
          : quest === 'surplus' ? once(profile, 'market.toSurplus') : grownStep(profile, 'market');
      }
      const next = TOUR_MARKET.find((id) => !guideSeen(profile, id));
      return next === 'market.merc' ? once(profile, 'market.toMerc') : next === 'market.goods' ? once(profile, 'market.toGoods')
        : next === 'market.items' ? once(profile, 'market.toItems') : null;
    }
    case 'collection': {
      if (!guideSeen(profile, 'collection.intro')) return 'collection.intro';
      if (tourActive(profile)) return null;
      if (guideSeen(profile, 'collection.cardRegister') && !guideSeen(profile, 'collection.registerEnd')) return 'collection.registerEnd';
      if (guideSeen(profile, 'collection.cardComplete') && !guideSeen(profile, 'collection.completeEnd')) return 'collection.completeEnd';
      const quest = collectionQuest(profile);
      return quest ? once(profile, `collection.${quest}`) : null;
    }
    // 상세 — 그 일을 지금 할 수 있는 컬렉션을 열었을 때만
    case 'collectionCard': {
      const quest = collectionQuest(profile);
      return quest === 'register' && ctx.canRegister ? once(profile, 'collection.cardRegister')
        : quest === 'complete' && ctx.canComplete ? once(profile, 'collection.cardComplete') : null;
    }
    case 'ranking': return once(profile, 'ranking.intro');
    case 'board': {
      if (!guideSeen(profile, 'board.intro')) return 'board.intro';
      if (tourActive(profile)) return guideSeen(profile, 'collection.intro') && !guideSeen(profile, 'ranking.intro') ? once(profile, 'board.toRanking') : null;
      // 컬렉션은 도시 Lv1부터 열려 있다 — 가진 것으로 처음 등록(완성)할 수 있게 됐을 때 그리로 이끈다
      const quest = collectionQuest(profile);
      return quest === 'register' ? once(profile, 'board.collection') : quest === 'complete' ? once(profile, 'board.complete') : null;
    }
    case 'building': {
      const b = ctx.building;
      if (!b || !(GUIDE_BUILDINGS as readonly string[]).includes(b)) return null;
      if (b === 'farm' && profile.raid?.first) {
        // 첫 도적떼 — 농지 소개보다 이것이 먼저다. 물리친 뒤에 도적단이 어떤 것인지 일러 준다
        if (!raidActive(profile.raid)) return once(profile, 'raid.after');
        if (!firstRaidWaiting(profile.raid)) return null;
        return once(profile, 'raid.first') ?? (firstGuards(profile) === 'strong' ? once(profile, 'raid.go') : null);
      }
      // 안 지은 건물에 들어가면(「아직 열리지 않았다」) 안 나온다 — 강제 입장도 없다
      if (buildingLevel(profile, b as GuideBuilding) <= 0) return null;
      const intro = once(profile, `building.${b as GuideBuilding}`);
      if (intro) return intro;
      // 도적떼에 군량을 처음 빼앗겼다 — 막는 법을 (2026-12-18 기획자)
      if (b === 'farm' && lootedNews(profile)) {
        const looted = once(profile, 'raid.looted');
        if (looted) return looted;
      }
      // 이번 증축으로 커진 곳 (2026-12-18 기획자) — 새로 지은 병원은 첫 방문의 소개가 그 몫이다
      const grown = grownStep(profile, b as 'academy' | 'farm' | 'forge' | 'hospital');
      if (grown) return grown;
      // 처음 하나를 시작했다 → 처음 하나가 끝났다(축하를 본 뒤) (2026-12-17 기획자)
      if (b === 'forge') {
        const f = forgeOf(profile);
        if (f.research && f.done.length === 0) return once(profile, 'forge.started');
        return guideGiftDue(profile)?.kind === 'firstForge' ? once(profile, 'forge.first') : null;
      }
      if (b === 'academy') {
        const a = academyOf(profile);
        if (a.research && a.done.length === 0) return once(profile, 'academy.started');
        return a.done.length === 1 && !a.notice?.length && !guideSeen(profile, 'research.done') && !guideSeen(profile, 'card.research') && !researchLesson(profile)
          ? once(profile, 'academy.nobody') : null;
      }
      return null;
    }
    // 제조실 · 책략 고르기 — 처음 하나를 고를 때 (2026-12-17 기획자)
    case 'forgeRoom': return triedForge(profile) ? null : once(profile, 'forge.room');
    case 'academyRoom': return triedAcademy(profile) ? null : once(profile, 'academy.room');
    // 부대 관리 — 소개 → 공격대가 섰으면 수성군으로 → 둘 다 섰으면 출진 (2026-12-16 기획자)
    case 'squads': {
      if (!guideSeen(profile, 'squads.intro')) return 'squads.intro';
      if (attackSquadOf(profile) === null) return null;
      if (garrisonOf(profile) === null) return once(profile, 'squads.defense');
      if (policyLesson(profile) && guideSeen(profile, 'barracks.policy')) return once(profile, 'squads.policy');
      return guideSeen(profile, 'sortie.intro') ? null : once(profile, 'squads.march');
    }
    case 'sortie': return once(profile, 'sortie.intro');
    case 'sortieFoe': return once(profile, 'sortie.foe');
    // 첫 결과 — 보상 장에서 한 마디, 이어서 마지막 장에서 [도시로]. 둘째는 첫째 바로 다음에만(옛 계정에 뒤늦게 안 나오게)
    // 증축에 필요한 승리를 채웠으면 「메인에서 선물이 기다린다」가 그 자리를 대신한다 (2026-12-17 기획자)
    case 'result': return once(profile, 'result.first')
      ?? (guideGiftDue(profile)?.kind === 'firstWin' && !guideSeen(profile, 'result.gift') ? 'result.gift' : null)
      ?? (profile.guide?.seen.at(-1) === 'result.first' ? 'result.home' : null);
    case 'palace': {
      if (!guideSeen(profile, 'palace.intro')) return 'palace.intro';
      // 둘러보기 — 장수 상세를 보고 왔으면 도시 관리로 (2026-12-16)
      if (tourActive(profile)) return guideSeen(profile, 'officer.card') && !guideSeen(profile, 'city.intro') ? once(profile, 'palace.toCity') : null;
      // 황제 · 아이템의 길이 장수 일람을 가리키는 동안은 [도시 관리] 이야기를 안 섞는다
      const quest = guideQuest(profile);
      if (quest === 'emperor') return once(profile, 'palace.emperor');
      if (quest === 'items' || quest === 'research') return null;
      if (quest === 'level') return once(profile, 'palace.level');
      if (townHeld(profile)) return null;
      // 막 진급했다 — 말은 도시 관리가 했다. 메인으로 나갈 때까지 다른 말을 안 섞는다 (2026-12-18)
      if (promotionPending(profile) !== null) return null;
      const grown = grownStep(profile, 'palace');
      if (grown) return grown;
      if (quest === 'full') return once(profile, 'palace.full');
      // 첫 증축의 길 (2026-11-13) — 증축할 채비가 됐으면 [도시 관리]를 누르라고 한 번
      if (growthCue(profile) === 'upgrade') return once(profile, 'palace.upgrade');
      // 도시 Lv2부터 — 건축 · 증축 · 장수 레벨업. Lv1에서는 셋 다 못 한다
      // (옛 「궁궐이 가득 차 새 장수가 보관함으로 갔다」 안내는 보관함이 없어지며 걷었다 — 2026-11-24)
      return profile.cityLevel >= 2 && !guideSeen(profile, 'palace.grow') ? 'palace.grow' : null;
    }
    // 첫 증축의 길 — [도시 증축]은 도시 관리 바닥에 있다(2026-11-23 — 건물 관리가 없어지며 돌아왔다)
    case 'city': {
      // 둘러보기는 채비가 먼저 갖춰졌어도(우편 · 지급) 소개부터 — 안 그러면 궁궐이 안 끝나 다음 건물이 안 열린다
      if (tourActive(profile) && !guideSeen(profile, 'city.intro')) return 'city.intro';
      // 첫 증축을 마쳤다 — 메인에서 다음 선물이 기다린다 (2026-12-17 기획자)
      if (levelLesson(profile) === 'send') return once(profile, 'city.upgraded');
      // 진급 레벨로 올랐다 — 메인에서 진급을 축하드리고자 한다 (2026-12-18 기획자). 황궁이면 경하
      const promo = promotionPending(profile);
      if (promo !== null) return once(profile, promo === MAX_CITY_LEVEL ? 'city.crowned' : 'city.promoted');
      // 진급이 아닌 증축을 마쳤다 — 그 자리에서 커진 곳과 장수 레벨 상한을. Lv10은 「황제 없이 오를 수 있는 끝」 (시나리오 11)
      if (upgradeGrown(profile).length > 0 && !PROMOTION_LEVELS.includes(profile.cityLevel)) {
        const grew = once(profile, profile.cityLevel === MAX_CITY_LEVEL - 1 ? 'city.top' : 'city.grew');
        if (grew) return grew;
      }
      if (guideQuest(profile) === 'full' && guideSeen(profile, 'palace.full')) return 'city.full';
      if (growthCue(profile)) return once(profile, 'city.upgrade');
      // 증축 조건을 아직 못 채웠다 — 무엇을 어디서 채우는지 (2026-11-14). 조건이 이미 찼으면 위의 길이 말한다
      if (!tourActive(profile) && canUpgradeCity(profile).ok) return null;
      if (!guideSeen(profile, 'city.intro')) return 'city.intro';
      // 셋째 증축부터 — 막힌 조건마다 처음 한 번, 어디서 채우는지 (시나리오 11)
      const blocked = blockedStep(profile);
      if (blocked) return blocked;
      // 건물 설명까지 봤으면 [도시로]를 가르친다 (2026-12-16)
      return tourActive(profile) && guideSeen(profile, 'city.building') ? once(profile, 'city.home') : null;
    }
    case 'cityPeek': return guideSeen(profile, 'city.intro') ? once(profile, 'city.building') : null;
    // 첫 편성 (2026-11-13, 12-16) — 공격대가 아직 없을 때만, 화면이 넘겨준 사정(`ctx`)으로 걸음을 고른다. 수성군도 처음 한 번
    case 'squadEdit': {
      if (ctx.role === 'defense') return garrisonOf(profile) === null ? once(profile, 'squadEdit.garrison')
        : policyLesson(profile) && guideSeen(profile, 'squads.policy') ? once(profile, 'squadEdit.policy') : null;
      if (!firstSquadPending(profile)) return null;
      const filled = ctx.filled ?? 0;
      const step: GuideId = filled >= FIRST_SQUAD_SIZE ? 'squadEdit.deploy' : (['squadEdit.king', 'squadEdit.rock', 'squadEdit.queen'] as const)[filled]!;
      return once(profile, step);
    }
    case 'officerPick': return firstSquadPending(profile) ? once(profile, 'officerPick.intro') : null;
    case 'squadSaveAsk': return ctx.role === 'attack' && firstSquadPending(profile) ? once(profile, 'squadEdit.saveAsk') : null;
    case 'squadDeploy':
      if (ctx.role === 'defense') return garrisonOf(profile) === null ? once(profile, 'squadDeploy.garrison') : null;
      if (!firstSquadPending(profile)) return null;
      // 장수를 누르고 설 칸을 누르면 옮긴다 — King을 한 번 세워 보면 적의 자리 · 군량고를 판에 가리키며 말한다
      return once(profile, 'squadDeploy.intro') ?? (ctx.placed ? once(profile, 'squadDeploy.done') : ctx.placing ? once(profile, 'squadDeploy.pick') : null);
    case 'policyAsk': return garrisonMissionPending(profile) ? once(profile, 'garrison.ask') : null;
    // 수성군 방침 — 있는 기물만 한 걸음씩(`ctx.piece`), 다 정하면 책략 · 고유기술과 [저장]
    case 'garrison':
      // 첫 방침을 마친 뒤 다시 왔다 — 판마다 한 마디씩 (2026-12-17 기획자)
      if (ctx.tab) return !policyLesson(profile) ? null
        : once(profile, ctx.tab === 'tactic' ? 'garrison.tactic' : ctx.tab === 'skill' ? 'garrison.skill' : 'garrison.more');
      if (!garrisonMissionPending(profile)) return null;
      return once(profile, GARRISON_STEPS.find((g) => g.piece === ctx.piece)?.id ?? 'garrison.save');
    case 'officers': {
      // 처음 들어왔다 — 장수를 하나 눌러 상세를 열어 보라(2026-11-14 기획자). 상세를 이미 열어 봤으면 건너뛴다
      if (!guideSeen(profile, 'officers.intro') && !guideSeen(profile, 'officer.card')) return 'officers.intro';
      // 「하나 눌러 보소서」를 하는 동안은 다른 말을 잇지 않는다 — 이어 서면 사람이 장수를 누르는 순간 상세가 그 내관을 덮는다(2026-11-14)
      if (!guideSeen(profile, 'officer.card')) return null;
      if (tourActive(profile)) return once(profile, 'officers.back');
      const quest = guideQuest(profile);
      if (quest === 'emperor' || quest === 'items' || quest === 'level' || quest === 'research') return once(profile, `officers.${quest}`);
      if (levelLesson(profile) !== null) return null;
      const ready = Object.keys(profile.roster).some((id) => canLevelUp(profile, id as Parameters<typeof canLevelUp>[1]).ok);
      return ready ? once(profile, 'officer.levelup') : null;
    }
  }
}

/**
 * **메인에서 지금 띄울 안내** — 차례는 인사 → 황제 등극 → 도시 레벨 → 마을이다.
 *
 * - **황제 등극은 헌제 카드가 들어온 뒤 메인에 처음 올 때** — 카드를 얻는 길(가챠 · 보상 · 우편 · 관리자 지급)이
 *   어느 것이든 `hasEmperor()`(풀 + 보관함) 하나로 본다. 큰 일이라 밀린 레벨 안내보다 먼저다.
 *
 * - 도시 레벨 안내는 **지금 레벨 이하에서 가장 높은 것 하나**만 — 여럿이 밀려 있으면 위 것만 보이고
 *   `markGuideSeen()`이 아래 것을 함께 지운다.
 * - `extended` — 산 너머 건물이 하나라도 있나(`hasExtendedCity`, 화면 쪽 함수라 값으로 받는다).
 */
function pendingMainGuide(profile: PlayerProfile, view: GuideView, extended: boolean, ctx: GuideContext): GuideId | null {
  // 첫 도적떼를 치르고 나왔다 — 철조망이 우편으로 왔다. 농지에서 나오면 대개 마을이라 두 곳 다 말한다 (2026-12-17 기획자)
  const wire = guideGiftWaiting(profile, 'firstRaid') ? once(profile, 'wire.gift') : null;
  const found = researchLesson(profile) && guideQuest(profile) === 'research' ? once(profile, 'research.done') : null;
  if (view === 'ext') {
    if (!guideSeen(profile, 'town.enter')) return 'town.enter';
    if (wire || found) return wire ?? found;
    // 커진 곳의 마지막은 대개 마을(병원 · 농지 · 대장간 · 태학)이다 — 나라의 금화도 마을에서 말한다 (2026-12-18)
    if (tourGiftWaiting(profile) !== null && !guideSeen(profile, 'grown.gift')) return 'grown.gift';
    // 다음 건물로 (2026-12-17 기획자) — 성 안에서 기다리는 일이 있으면 [궁성으로]가 빛날 뿐, 다른 곳으로 이끌지 않는다
    if (firstRaidWaiting(profile.raid)) return null;
    const cue = extCue(profile, guideQuest(profile));
    return cue === 'forgeHot' ? once(profile, 'town.forge') : cue === 'academyHot' ? once(profile, 'town.academy')
      : cue === 'gate' && guideQuest(profile) === 'market' && !craftGiftOpen(profile) ? once(profile, 'town.market') : null;
  }
  if (!guideSeen(profile, 'main.intro')) return 'main.intro';
  // 둘러보는 동안은 건물이 잠겨 궁궐로 이끌 수 없다 — 끝난 뒤에 (2026-12-17)
  if (hasEmperor(profile) && !tourActive(profile) && !guideSeen(profile, 'emperor')) return 'emperor';
  // 260명을 거느림 — **순번을 받은 뒤에만**(서버가 적는다). 둘 중 하나만 나온다
  if (allOfficersMilestone(profile)?.seat !== undefined && !guideSeen(profile, 'roster.all') && !guideSeen(profile, 'roster.late')) {
    return fanOfficerEligible(profile) ? 'roster.all' : 'roster.late';
  }
  const lv = [...CITY_GUIDE_LEVELS].reverse().find((l) => l <= profile.cityLevel);
  if (lv !== undefined && !guideSeen(profile, `city.lv${lv}`)) return `city.lv${lv}`;
  // 둘러보기 — 다음 곳을 한 마디로(처음 한 번). 궁궐은 인사의 마지막 마디가 이미 가리켰다
  const stop = nextTourStop(profile);
  if (stop && stop !== 'palace' && !guideSeen(profile, `tour.${stop}`)) return `tour.${stop}`;
  // 첫 강화 — 카드가 우편으로 왔다 → 궁궐로. 끝나면 마을로 (2026-12-17 기획자)
  const lesson = levelLesson(profile);
  if (lesson === 'mail') return once(profile, 'level.gift');
  // 선물을 보내는 중이다(서버 왕복) — 다른 말을 먼저 꺼내지 않는다
  if (!tourActive(profile) && guideGiftDue(profile)) return null;
  if (wire) return wire;
  if (guideGiftWaiting(profile, 'firstForge') && !guideSeen(profile, 'craft.gift')) return 'craft.gift';
  // 커진 곳을 다 둘러봤다 — 나라에서 금화가 왔다 (2026-12-18 기획자)
  if (tourGiftWaiting(profile) !== null) return once(profile, 'grown.gift');
  if (lesson === 'lead' && guideQuest(profile) === 'level' && !guideSeen(profile, 'main.level')) return 'main.level';
  if (extended && !townHeld(profile) && !guideSeen(profile, 'town.open')) return 'town.open';
  // 첫 승리 선물 — 우편으로 보냈다 (2026-12-17 기획자)
  if (profile.cityLevel === 1 && guideGiftWaiting(profile, 'firstWin')) return once(profile, 'city.gift');
  // 첫 부상 (2026-12-17 기획자) — 다치고 처음 메인에 왔을 때. 나으면 자국(`injuredAt`)이 지워지므로 「지금 다친 장수가 있나」와 같다
  if (Object.values(profile.roster).some((o) => o.injuredAt !== undefined) && !guideSeen(profile, 'main.injury')) return 'main.injury';
  // 자리를 비운 사이의 공격 → 첫 패배 (2026-12-17 기획자) — 한 번에 하나, 나머지는 다음에 메인에 왔을 때(`useGuide`의 `NOT_SAME_VISIT`)
  if (!tourActive(profile)) {
    if ((ctx.attacks ?? 0) > 0 && !guideSeen(profile, 'main.defense')) return 'main.defense';
    if (ctx.lost && !guideSeen(profile, 'main.defeat')) return 'main.defeat';
  }
  if (found) return found;
  // 하루 첫 승리의 상이 처음 우편으로 왔다 — 하루 기한이라 이끄는 길보다 먼저 (2026-12-18 기획자)
  if (!tourActive(profile) && dailyWinNews(profile)) return 'main.dailyWin';
  const quest = guideQuest(profile);
  if (quest && quest !== 'emperor' && !guideSeen(profile, `main.${quest}`)) return `main.${quest}`;
  // 새 S급의 튜토리얼이 열렸다 — 얻을 때마다. 이끄는 길의 한 마디를 들은 뒤에 (2026-12-18 기획자)
  if (!tourActive(profile) && sTutorialNews(profile).length > 0) return 'main.sTutorial';
  // 중원이 열렸다 — 단추가 서 있을 때만 (2026-12-27 기획자)
  if (ctx.fieldGate && !guideSeen(profile, 'field.open')) return 'field.open';
  // 첫 승리 선물을 받았다 — 궁궐을 가리킨다
  if (profile.guideGifts?.firstWin?.claimed && profile.cityLevel === 1 && canUpgradeCity(profile).ok && !guideSeen(profile, 'city.giftGo')) return 'city.giftGo';
  // 증축할 채비가 끝났다 — **증축마다 한 번**(2026-11-14 기획자, 10-23의 「처음 한 번」을 뒤집음). 증축하면 `applyCityUpgrade`가
  // 들은 기록에서 이것을 지운다 — 다음 레벨의 조건이 차면 다시 나온다
  // 황궁으로 오르는 증축은 그 말로 (시나리오 11)
  if (profile.cityLevel === MAX_CITY_LEVEL - 1) return canUpgradeCity(profile).ok ? once(profile, 'city.readyTop') : null;
  if (!guideSeen(profile, 'city.ready') && canUpgradeCity(profile).ok) return 'city.ready';
  return null;
}

/**
 * **첫 증축의 길에서 지금 가리킬 일** (2026-11-13 기획자) — 말(`city.ready` · `city.build` · `buildings.intro`)은 한 번이지만,
 * 표지(메인 궁궐 자리의 가리킴 · 명령 판 단추의 네온)는 **그 일을 할 때까지** 남는다. 화면들이 이 함수 하나를 읽는다 —
 * 메인은 궁궐 자리, 궁궐은 [도시 관리], 도시 관리는 `upgrade`면 [도시 증축] · `build`면 [건물 관리], 건물 관리는 지을 수 있는 줄.
 *
 * | 값 | 언제 | 끝나는 때 |
 * |---|---|---|
 * | `upgrade` | 증축 조건이 다 찼다 — **어느 레벨이든**(2026-11-14, 처음엔 Lv1만) | 증축하면 |
 *
 * 저장하지 않는다 — 계정에서 낸다(`pendingGuide`와 같은 결). 안내를 끈 사람에게는 화면이 안 그린다(`guidesEnabled`).
 */
export type GrowthCue = 'upgrade';

/**
 * **첫 편성의 길이 열려 있나** (2026-11-13 기획자) — **완성된 공격대가 없다**(2026-11-14 부대 개편 — 첫 편성은 공격대 먼저, 기획자).
 * 부대 관리의 공격대 칸 · 부대원의 [선택] · [부대 배치] · 배치의 미션 칸 · [편성 완료]가 이것이 참인 동안 빛난다(화면이 지금 걸음을 고른다).
 * 공격대가 성립하면(3 ~ 5명) 닫힌다. 걸음(`squadEdit.*`)은 아직 3명 꼴이다 — 5명 기본 안내는 화면 단계(부대 통합 5단계)에서 고친다.
 */
// 덜 찬 공격대를 저장해 두어도 열려 있다 — 완성될 때까지 (2026-11-17, 덜 찬 부대도 저장된다)
export const firstSquadPending = (profile: PlayerProfile): boolean => attackSquadOf(profile) === null;

/**
 * **수성군 방침 걸음이 열려 있나** (2026-11-13, 12-16 기획자) — 방침을 저장한 수성군이 아직 없고, 걸음의 끝 마디(`garrison.save`)를 듣지 않았다.
 * 처음 세우는 동안(아직 저장 전)에도 참이다 — 방침 물음의 [생략]을 막고 [확인]이 빛난다.
 */
export function garrisonMissionPending(profile: PlayerProfile): boolean {
  if (guideSeen(profile, 'garrison.save')) return false;
  return garrisonOf(profile)?.policy === undefined;
}
export function growthCue(profile: PlayerProfile): GrowthCue | null {
  // 증축할 수 있으면 **어느 레벨이든** 표지가 선다 (2026-11-14 기획자 — 둘째 증축부터 아무 표지가 없었다)
  return canUpgradeCity(profile).ok ? 'upgrade' : null;
}

/**
 * **내관 그림 · 호칭의 단** — 도시 레벨 둘씩 한 사람이다(pptx 116쪽, `assets/Backgrounds/Lv1-2.png` …).
 *
 * | 단 | 도시 | 호칭 |
 * |---|---|---|
 * | 1 | Lv1~2 | 주공 |
 * | 2 | Lv3~4 | 장군 |
 * | 3 | Lv5~6 | 대장군 |
 * | 4 | Lv7~8 | 승상 |
 * | 5 | Lv9~ | 전하 |
 *
 * 황제(Lv11)도 5단이다 — 그림이 다섯 장뿐이다.
 */
export type StewardTier = 1 | 2 | 3 | 4 | 5;
export const stewardTier = (cityLevel: number): StewardTier =>
  Math.min(5, Math.max(1, Math.ceil(cityLevel / 2))) as StewardTier;

/** 저장된 값을 되접는다(`migrateProfile`). 모르는 id는 버리고 겹친 것은 하나로. 비면 `undefined` */
export function readGuide(raw: unknown): GuideProgress | undefined {
  if (typeof raw !== 'object' || raw === null || !Array.isArray((raw as { seen?: unknown }).seen)) return undefined;
  const seen = [...new Set((raw as { seen: unknown[] }).seen.filter(isGuideId))];
  const rawTold = (raw as { sTold?: unknown }).sTold;
  const sTold = Array.isArray(rawTold) ? [...new Set(rawTold.filter((o): o is OfficerId => typeof o === 'string' && (S_TUTORIAL_OFFICERS as readonly string[]).includes(o)))] : undefined;
  if (seen.length === 0 && !sTold?.length) return undefined;
  return sTold ? { seen, sTold } : { seen };
}

/**
 * **호칭** — 그림의 단과 같이 간다(주공 · 장군 · 대장군 · 승상 · 전하). 화면은 이 값을 문구 키(`guide.honor.{값}`)로 번역한다.
 *
 * **헌제를 거느려도 군주는 폐하가 아니다** (2026-10-23 기획자) — 군주가 황제에 오르는 것이 아니라 **황제를 우리 도시에 모시는**
 * 것이다. 10-22에는 헌제가 들어오면 호칭 · 목소리를 폐하로 바꿨는데 걷었다.
 */
export type GuideHonor = StewardTier;
export const guideHonor = (profile: PlayerProfile): GuideHonor => stewardTier(profile.cityLevel);

// ── 지난 설명의 분류 — 3단 (2026-10-23 기획자) ─────────────────────────────
//
// ```
// 1단  메인 화면 · 궁궐 · 병영 · 장터 · 대자보 · 태학 · 농지 · 병원 · 대장간   ← 안내가 서는 곳
// 2단  메인 화면만 — 첫 인사 · 둘러보기 · 증축 · 진급 셋 · 마을 · 황제 · 천하의 장수   ← 9종(색은 8가지라 하나를 함께 쓴다)
// 3단  안내 하나하나
// ```
//
// 건물은 1단 → 3단이다. 병영은 그 안에서 열리는 화면(튜토리얼 · 부대 · 출정 · 첫 결과)까지, 궁궐은 장수 일람까지 품는다.
// 표가 `Record<GuideId, …>`라 안내를 더하면서 분류를 빠뜨리면 타입 검사가 깨진다.

export const GUIDE_CHAPTERS = ['main', 'palace', 'barracks', 'market', 'board', 'academy', 'farm', 'hospital', 'forge', 'field'] as const;
export type GuideChapter = typeof GUIDE_CHAPTERS[number];

/** 메인 화면의 2단 — 11종(2026-11-12에 「천하의 장수」, 2026-12-17에 「부상」 · 「수성전」을 더했다). 진급은 도시 레벨 안내 다섯을 셋으로 가른다(Lv2·3 / Lv5·7 / Lv9) */
export const GUIDE_MAIN_TOPICS = ['intro', 'tour', 'ready', 'rank1', 'rank2', 'rank3', 'town', 'emperor', 'roster', 'injury', 'defense', 'pass'] as const;
export type GuideMainTopic = typeof GUIDE_MAIN_TOPICS[number];

export type GuidePlace = { chapter: 'main'; topic: GuideMainTopic } | { chapter: Exclude<GuideChapter, 'main'> };

export const GUIDE_PLACE: Record<GuideId, GuidePlace> = {
  'main.intro': { chapter: 'main', topic: 'intro' },
  'tour.market': { chapter: 'main', topic: 'tour' },
  'tour.board': { chapter: 'main', topic: 'tour' },
  'tour.barracks': { chapter: 'main', topic: 'tour' },
  'city.ready': { chapter: 'main', topic: 'ready' },
  'city.lv2': { chapter: 'main', topic: 'rank1' },
  'city.lv3': { chapter: 'main', topic: 'rank1' },
  'city.lv5': { chapter: 'main', topic: 'rank2' },
  'city.lv7': { chapter: 'main', topic: 'rank2' },
  'city.lv9': { chapter: 'main', topic: 'rank3' },
  'city.lv11': { chapter: 'main', topic: 'rank3' },
  'town.open': { chapter: 'main', topic: 'town' },
  'town.enter': { chapter: 'main', topic: 'town' },
  'field.open': { chapter: 'main', topic: 'town' },
  emperor: { chapter: 'main', topic: 'emperor' },
  'roster.all': { chapter: 'main', topic: 'roster' },
  'roster.late': { chapter: 'main', topic: 'roster' },
  'palace.intro': { chapter: 'palace' },
  'palace.grow': { chapter: 'palace' },
  'officer.levelup': { chapter: 'palace' },
  'barracks.intro': { chapter: 'barracks' },
  'barracks.sortieOpen': { chapter: 'barracks' },
  'tutorial.list': { chapter: 'barracks' },
  'squads.intro': { chapter: 'barracks' },
  'sortie.intro': { chapter: 'barracks' },
  'result.first': { chapter: 'barracks' },
  'market.intro': { chapter: 'market' },
  'board.intro': { chapter: 'board' },
  'board.collection': { chapter: 'board' },
  'building.academy': { chapter: 'academy' },
  'building.farm': { chapter: 'farm' },
  'building.hospital': { chapter: 'hospital' },
  'building.forge': { chapter: 'forge' },
  'palace.upgrade': { chapter: 'palace' },
  'city.upgrade': { chapter: 'palace' },
  'squadEdit.king': { chapter: 'barracks' }, 'squadEdit.rock': { chapter: 'barracks' }, 'squadEdit.queen': { chapter: 'barracks' },
  'squadEdit.deploy': { chapter: 'barracks' }, 'squadDeploy.pick': { chapter: 'barracks' }, 'squadDeploy.done': { chapter: 'barracks' },
  'garrison.intro': { chapter: 'barracks' }, 'garrison.save': { chapter: 'barracks' },
  'city.intro': { chapter: 'palace' },
  'siege.intro': { chapter: 'barracks' },
  'market.merc': { chapter: 'market' }, 'market.items': { chapter: 'market' },
  'officers.intro': { chapter: 'palace' }, 'officer.card': { chapter: 'palace' },
  'city.gift': { chapter: 'main', topic: 'ready' },
  'city.giftGo': { chapter: 'main', topic: 'ready' },
  'officers.back': { chapter: 'palace' }, 'palace.toCity': { chapter: 'palace' }, 'city.building': { chapter: 'palace' },
  'city.home': { chapter: 'palace' },
  'market.gold': { chapter: 'market' }, 'market.toMerc': { chapter: 'market' }, 'market.toGoods': { chapter: 'market' },
  'market.goods': { chapter: 'market' }, 'market.toItems': { chapter: 'market' },
  'collection.intro': { chapter: 'board' }, 'board.toRanking': { chapter: 'board' }, 'ranking.intro': { chapter: 'board' },
  'tutorial.recap1': { chapter: 'barracks' }, 'tutorial.recap2': { chapter: 'barracks' }, 'tutorial.recap3': { chapter: 'barracks' },
  'tutorial.recap4': { chapter: 'barracks' }, 'tutorial.allDone': { chapter: 'barracks' }, 'tutorial.pages': { chapter: 'barracks' },
  'barracks.prepare': { chapter: 'barracks' }, 'officerPick.intro': { chapter: 'barracks' }, 'squadEdit.saveAsk': { chapter: 'barracks' },
  'squadDeploy.intro': { chapter: 'barracks' }, 'squads.defense': { chapter: 'barracks' }, 'squadEdit.garrison': { chapter: 'barracks' },
  'squadDeploy.garrison': { chapter: 'barracks' }, 'garrison.ask': { chapter: 'barracks' }, 'garrison.rock': { chapter: 'barracks' },
  'garrison.queen': { chapter: 'barracks' }, 'garrison.bishop': { chapter: 'barracks' }, 'garrison.knight': { chapter: 'barracks' },
  'garrison.pawn': { chapter: 'barracks' }, 'squads.march': { chapter: 'barracks' }, 'sortie.foe': { chapter: 'barracks' },
  'result.home': { chapter: 'barracks' },
  'main.injury': { chapter: 'main', topic: 'injury' },
  // 메인의 이끄는 걸음 셋은 지난 설명에 안 오른다(`GUIDE_STEPS`) — 갈래는 둘러보기로 둔다
  'main.register': { chapter: 'main', topic: 'tour' }, 'main.complete': { chapter: 'main', topic: 'tour' }, 'main.items': { chapter: 'main', topic: 'tour' },
  'merc.emperor': { chapter: 'market' }, 'merc.register': { chapter: 'market' }, 'merc.complete': { chapter: 'market' },
  'palace.emperor': { chapter: 'palace' }, 'officers.emperor': { chapter: 'palace' }, 'card.emperor': { chapter: 'palace' },
  'board.complete': { chapter: 'board' },
  'collection.register': { chapter: 'board' }, 'collection.cardRegister': { chapter: 'board' }, 'collection.registerEnd': { chapter: 'board' },
  'collection.complete': { chapter: 'board' }, 'collection.cardComplete': { chapter: 'board' }, 'collection.completeEnd': { chapter: 'board' },
  'market.bought': { chapter: 'market' }, 'storage.item': { chapter: 'market' }, 'storage.pick': { chapter: 'market' },
  'storage.given': { chapter: 'market' }, 'storage.revoked': { chapter: 'market' },
  'officers.items': { chapter: 'palace' }, 'card.items': { chapter: 'palace' }, 'held.pick': { chapter: 'palace' },
  'card.itemHeld': { chapter: 'palace' }, 'held.revoke': { chapter: 'palace' }, 'items.end': { chapter: 'palace' },
  'main.defeat': { chapter: 'main', topic: 'tour' }, 'main.full': { chapter: 'main', topic: 'tour' },
  'main.defense': { chapter: 'main', topic: 'defense' }, 'defense.list': { chapter: 'main', topic: 'defense' },
  'grain.short': { chapter: 'barracks' }, 'war.call': { chapter: 'barracks' }, 'war.inbox': { chapter: 'barracks' },
  'goods.grain': { chapter: 'market' }, 'merc.dup': { chapter: 'market' }, 'merc.full': { chapter: 'market' },
  'palace.full': { chapter: 'palace' }, 'city.full': { chapter: 'palace' },
  'result.gift': { chapter: 'barracks' }, 'upgrade.pick': { chapter: 'palace' }, 'city.upgraded': { chapter: 'palace' },
  'level.gift': { chapter: 'main', topic: 'tour' }, 'main.level': { chapter: 'main', topic: 'tour' },
  'palace.level': { chapter: 'palace' }, 'officers.level': { chapter: 'palace' }, 'card.level': { chapter: 'palace' },
  'levelUp.pick': { chapter: 'palace' }, 'card.leveled': { chapter: 'palace' },
  'raid.first': { chapter: 'farm' }, 'raid.guard': { chapter: 'farm' }, 'raid.pick': { chapter: 'farm' }, 'raid.ready': { chapter: 'farm' },
  'raid.weak': { chapter: 'farm' }, 'raid.go': { chapter: 'farm' }, 'raid.auto': { chapter: 'farm' }, 'raid.after': { chapter: 'farm' },
  'wire.gift': { chapter: 'main', topic: 'tour' },
  'town.forge': { chapter: 'main', topic: 'tour' }, 'town.academy': { chapter: 'main', topic: 'tour' }, 'town.market': { chapter: 'main', topic: 'tour' },
  'main.market': { chapter: 'main', topic: 'tour' }, 'main.craft': { chapter: 'main', topic: 'tour' }, 'craft.gift': { chapter: 'main', topic: 'tour' },
  'research.done': { chapter: 'main', topic: 'tour' }, 'main.research': { chapter: 'main', topic: 'tour' },
  'forge.room': { chapter: 'forge' }, 'forge.started': { chapter: 'forge' }, 'forge.first': { chapter: 'forge' },
  'academy.room': { chapter: 'academy' }, 'academy.started': { chapter: 'academy' }, 'academy.nobody': { chapter: 'academy' },
  'market.toReset': { chapter: 'market' }, 'goods.reset': { chapter: 'market' }, 'market.toForged': { chapter: 'market' }, 'items.forged': { chapter: 'market' },
  'officers.research': { chapter: 'palace' }, 'card.research': { chapter: 'palace' },
  'barracks.policy': { chapter: 'barracks' }, 'squads.policy': { chapter: 'barracks' }, 'squadEdit.policy': { chapter: 'barracks' },
  'garrison.more': { chapter: 'barracks' }, 'garrison.tactic': { chapter: 'barracks' }, 'garrison.skill': { chapter: 'barracks' },
  'upgrade.palace': { chapter: 'palace' }, 'city.promoted': { chapter: 'palace' },
  'grown.palace': { chapter: 'palace' }, 'grown.barracks': { chapter: 'barracks' }, 'grown.market': { chapter: 'market' },
  'grown.academy': { chapter: 'academy' }, 'grown.farm': { chapter: 'farm' }, 'grown.forge': { chapter: 'forge' },
  'hospital.ward': { chapter: 'hospital' }, 'grown.gift': { chapter: 'main', topic: 'rank1' },
  'grown.hospital': { chapter: 'hospital' },
  'upgrade.free': { chapter: 'palace' }, 'upgrade.maxed': { chapter: 'palace' }, 'upgrade.last': { chapter: 'palace' }, 'upgrade.top': { chapter: 'palace' },
  'city.grew': { chapter: 'palace' }, 'city.top': { chapter: 'palace' }, 'city.noEmperor': { chapter: 'palace' },
  'city.needTop': { chapter: 'palace' }, 'city.needOfficers': { chapter: 'palace' }, 'city.needWins': { chapter: 'palace' }, 'city.needMaterials': { chapter: 'palace' },
  'city.readyTop': { chapter: 'main', topic: 'ready' }, 'city.crowned': { chapter: 'palace' },
  'max.palace': { chapter: 'palace' }, 'max.barracks': { chapter: 'barracks' }, 'max.market': { chapter: 'market' }, 'max.academy': { chapter: 'academy' },
  'max.farm': { chapter: 'farm' }, 'max.hospital': { chapter: 'hospital' }, 'max.forge': { chapter: 'forge' },
  'main.dailyWin': { chapter: 'main', topic: 'tour' }, 'main.surplus': { chapter: 'main', topic: 'tour' }, 'main.sTutorial': { chapter: 'main', topic: 'tour' },
  'card.maxed': { chapter: 'palace' },
  'market.toSurplus': { chapter: 'market' }, 'merc.surplus': { chapter: 'market' }, 'raid.looted': { chapter: 'farm' },
  'field.enter': { chapter: 'field' }, 'field.free': { chapter: 'field' },
  'camp.intro': { chapter: 'field' }, 'camp.solo': { chapter: 'field' }, 'camp.team': { chapter: 'field' }, 'camp.ready': { chapter: 'field' },
  'camp.shop': { chapter: 'field' }, 'camp.merit': { chapter: 'field' },
  'ruins.intro': { chapter: 'field' }, 'ruins.lost': { chapter: 'field' }, 'ruins.won': { chapter: 'field' },
  'waves.intro': { chapter: 'field' }, 'arena.intro': { chapter: 'field' }, 'rally.intro': { chapter: 'field' },
  'pass.intro': { chapter: 'main', topic: 'pass' },
};

/** 지난 설명 목록 한 칸 — 1단(과 메인이면 2단)의 들은 안내. 비어 있는 칸은 안 낸다 */
export interface GuideShelf {
  chapter: GuideChapter;
  /** 메인 화면만 — 2단마다 들은 안내 */
  topics: { topic: GuideMainTopic; ids: GuideId[] }[];
  /** 메인이 아니면 그 칸의 들은 안내. 메인이면 `topics`를 이은 것 */
  ids: GuideId[];
}

/**
 * **들은 것만** 3단으로 묶는다 — 차례는 1단 · 2단 표의 차례, 안은 대본 차례(`GUIDE_IDS`).
 * 본 순서로 늘어놓으면 함께 지나간 아래 레벨 안내(`markGuideSeen`)가 위 레벨 뒤에 붙는다.
 */
export function guideShelves(profile: PlayerProfile): GuideShelf[] {
  const seen = GUIDE_IDS.filter((id) => guideSeen(profile, id) && !GUIDE_STEPS.has(id));
  return GUIDE_CHAPTERS.map((chapter): GuideShelf => {
    const ids = seen.filter((id) => GUIDE_PLACE[id].chapter === chapter);
    const topics = chapter !== 'main' ? [] : GUIDE_MAIN_TOPICS
      .map((topic) => ({ topic, ids: ids.filter((id) => { const p = GUIDE_PLACE[id]; return p.chapter === 'main' && p.topic === topic; }) }))
      .filter((g) => g.ids.length > 0);
    return { chapter, topics, ids: chapter === 'main' ? topics.flatMap((g) => g.ids) : ids };
  }).filter((s) => s.ids.length > 0);
}
