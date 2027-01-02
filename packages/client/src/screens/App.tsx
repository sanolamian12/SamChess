/**
 * 화면 전환 — 메타(React)와 전투(Phaser)를 한 프레임 안에서 오간다.
 *
 * ```
 * [간판·로그인] → [새 계정] → [메인·도시] ─┬─ 궁궐 ─┬ [장수 일람] → [상세] ┬ [레벨/스킬 관리]
 *                                          │        │                       └ [전적 보기]
 *                                          │        └ [도시 관리] → [도시 전적] ─┐
 *                                          ├─ 병영 ─┬ [부대 편성] → [이름] → [구성] → [배치]  │
 *                                          │        └ [출정하기] → [구성·부대] → [매칭] → [전투] → [결과]
 *                                          ├─ 장터 (아직 없다)                                │
 *                                          └─ 랭킹 ──────────────────────────────────────────┘
 * ```
 *
 * **「랭킹」이 [도시 전적]으로 바로 간다** (2026-08-25 세 번째 리디자인). 궁궐 →
 * 도시 관리 → 도시 전적으로 세 번 눌러야 닿던 화면을 메인에 자리 하나로 더 뒀다 —
 * 화면은 그대로 재사용하고(`RankingScreen`), 「뒤로」가 어디서 왔는지만
 * (`ranking.from`) 구분해 되돌아간다.
 *
 * **랭킹이 [도시 전적] 하나에서 [도시/부대/장수] 세 탭으로 늘었다** (pptx 46~49쪽,
 * 2026-08-26). 예전 `CityRecordsScreen`의 내용은 `RankingScreen`의 도시 탭 하단
 * "내 도시" 패널로 그대로 옮겨졌다 — 화면 이름만 바뀌었을 뿐 진입 경로(메인의
 * 랭킹 자리 · 궁궐의 [도시 전적 보기])는 그대로다.
 *
 * **궁궐 갈래가 셋으로 늘었다** (pptx 37·38쪽, 2026-08-17). 예전 「장수 관리」 한 화면이
 * 일람·상세·레벨업으로 갈렸다. 상세가 어느 장수인지는 **화면 상태가 들고 있다** —
 * 프로필에 「지금 보는 장수」를 넣으면 저장 형식이 화면 사정에 끌려간다.
 *
 * **첫 화면이 「간판」으로 바뀌었다** (pptx 33쪽, 2026-08-15). 계정이 있어도 먼저
 * 간판을 지난다 — 게임 URL로 들어왔을 때 가장 먼저 보이는 화면이라는 것이 기획이다.
 * 로그인·계정 생성의 실제 구현은 별도 세션이고, 지금 「입장」은 곧바로 들어간다.
 *
 * **프레임(1:2)은 여기 한 곳에서만 그린다.** 메타 화면이든 전투든 같은 틀 안에 들어가야
 * 화면이 바뀔 때 크기가 튀지 않는다. 전투 화면이 쓰는 DOM 자리(`#top`·`#board`·`#bottom` …)도
 * 이 프레임 안에서 만들어진다 — 전투 UI는 id로 그 자리를 찾는다.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { RECONNECT_GRACE_MS } from '@samchess/rules';
import type { OfficerId, RoomClose, Side } from '@samchess/rules';
import type {
  AiBattleState, BattleOutcome, BattleResult, BattleRewards, DefenseReplayData, GuideChapter, GuideContext, GuideScreen, MatchOpponent, PlayerProfile, RosterPick, Squad, TutorialId, WarView,
} from '@samchess/meta';
import {
  ENTRY_POLL_MS, PRESENCE_PING_MS, aiOpponentOf, maintenancePhase, spendGrain, fightingAi, hasEmperor, researchRemainingMs, forgeResearchRemainingMs,
  raidDeadline, firstRaidWaiting, buildingLevel, raidDay, raidLastCall,
  raidAbandonRemainingMs, raidAbandoned, raidRemainingMs, squadById, squadSlot, syncCity, guideCue, pendingGuide,
} from '@samchess/meta';
import { ScreenGuide } from './useGuide.tsx';
import { Say, setSayLevel, setSayVisit } from './Steward.tsx';
import { rankLevel } from './guideScript.ts';
import type { GuideSpeaker } from './guideScript.ts';
import { setRankingVisit } from '../meta/ranking.ts';
import { HeadToolsLayer } from './HeadTools.tsx';
import { DefenseReplayScreen } from './DefenseReplayScreen.tsx';
import { HomeContext } from './PlaceBar.tsx';
import { officerById } from '@samchess/data';
import { bgmReady, playBgm, primeBgm, trackForRaid, trackForResult, trackForScreen } from '../audio/bgm.ts';
import { playSfx, preloadSfx } from '../audio/sfx.ts';
import { upTo } from '../audio/soundBank.ts';
import { installButtonSfx } from '../audio/buttonSfx.ts';
import { loadDubLang, loadLang, t } from '../i18n/index.ts';
import { clearCache, deleteProfileOnServer, isOffline, loadProfile, onServerBusy, pendingSave, saveProfile } from '../meta/storage.ts';
import { EntryLeft, askEntry, leaveServer } from '../meta/entry.ts';
import { mustAskConsent } from '../meta/consent.ts';
import { JoinConsentModal } from './Consent.tsx';
import { currentSession, signOut } from '../meta/auth.ts';
import { banTerm, clearBan, onBan } from '../meta/ban.ts';
import type { BanNotice } from '../meta/ban.ts';
import { clearOnlineResume, readOnlineResume, saveOnlineResume, touchOnlineResume } from '../meta/onlineResume.ts';
import type { OnlineResume } from '../meta/onlineResume.ts';
import { OnlineTransport, reconnectBattle } from '../battle/online.ts';
import { BusyVeil, LOAD_MIN_MS } from './BusyVeil.tsx';
import { warmFightsOnServer } from '../meta/aiBattle.ts';
import { currentBand, introFrames, mainBackdrop, openBackdrop } from './backdrop.ts';
import type { ExtBuildingId, FieldPlaceId, IntroId, PlaceId, TimeBand } from './backdrop.ts';
import { EnterSky } from './EnterSky.tsx';
import { EnterIntro, playIntroSfx } from './EnterIntro.tsx';
import { TitleScreen } from './TitleScreen.tsx';
import { BoardScreen } from './BoardScreen.tsx';
import { PassScreen } from './PassScreen.tsx';
import { CollectionScreen } from './CollectionScreen.tsx';
import { NewGameScreen } from './NewGameScreen.tsx';
import { MainScreen, ForgeCall, AcademyCall } from './MainScreen.tsx';
import { HealCall } from './HealCall.tsx';
import { hasUnseenForged } from './forgeSeen.ts';
import { hasUnseenResearch } from './academySeen.ts';
import { PlaceScreen } from './PlaceScreen.tsx';
import { BuildingScreen } from './BuildingScreen.tsx';
import { JungwonScreen } from './JungwonScreen.tsx';
import { RuinsBattleScreen, RuinsResultScreen } from './RuinsBattleScreen.tsx';
import type { RuinsDone } from './RuinsBattleScreen.tsx';
import { WavesBattleScreen, WavesResultScreen } from './WavesBattleScreen.tsx';
import type { WavesDone } from './WavesBattleScreen.tsx';
import { ArenaBattleScreen, ArenaResultScreen } from './ArenaBattleScreen.tsx';
import type { ArenaDone } from './ArenaBattleScreen.tsx';
import { ArenaLink } from '../battle/arenaLink.ts';
import { RallyLink } from '../battle/rallyLink.ts';
import { clearRallyResume, readRallyResume, saveRallyResume } from '../meta/rally.ts';
import { RallyBattleScreen, RallyResultScreen } from './RallyBattleScreen.tsx';
import type { RallyDone } from './RallyBattleScreen.tsx';
import { clearArenaResume, readArenaResume, saveArenaResume, touchArenaResume } from '../meta/arena.ts';
import { CityScreen } from './CityScreen.tsx';
import { RankingScreen } from './RankingScreen.tsx';
import { MarketScreen } from './MarketScreen.tsx';
import { syncDevSeason } from '../meta/pass.ts';
import { OfficerListScreen } from './OfficerListScreen.tsx';
import { SortieScreen } from './SortieScreen.tsx';
import { SquadListScreen } from './SquadListScreen.tsx';
import { SquadMembersScreen, emptySquad } from './SquadMembersScreen.tsx';
import { GarrisonPolicyScreen, PolicyNotice } from './GarrisonPolicyScreen.tsx';
import { BattleScreen } from './BattleScreen.tsx';
import type { BattleTransport } from '../battle/transport.ts';
import { ResultScreen, TutorialResultScreen } from './ResultScreen.tsx';
import { passGain } from './seasonText.ts';
import { RaidBattleScreen, RaidResultScreen } from './RaidBattleScreen.tsx';
import { TutorialBattleScreen } from './TutorialBattleScreen.tsx';
import { TutorialListScreen } from './TutorialListScreen.tsx';
import { RaidAlert } from './RaidAlert.tsx';
import { RaidPrepScreen } from './RaidPrepScreen.tsx';
import { pingPresence } from '../meta/presence.ts';
import { clockText, readMaintenance, rememberMaintenance } from '../meta/maintenance.ts';
import type { MaintenancePlan } from '../meta/maintenance.ts';
import { WarInbox } from './WarPanel.tsx';
import type { WarBattle } from './WarPanel.tsx';
import type { RaidAlertKind } from './RaidAlert.tsx';
import { RaidRequestFailed, autoRaidOnServer, startRaidOnServer, surrenderRaidOnServer } from '../meta/raid.ts';
import { pickOfficerNameById } from '../i18n/story.ts';
import { useFrameFit } from './useFrameFit.ts';
import { TapTip } from './TapTip.tsx';
import { installNavFx } from './navFx.ts';

/**
 * 지금 화면이 「지난 설명」의 어느 1단인가 (2026-10-23 기획자 — 건물 안에서 열면 그 건물 안내가 펼쳐져 있다).
 * 분류(`GUIDE_PLACE`)와 같은 묶음이다 — 병영은 튜토리얼 · 부대 · 출정까지, 궁궐은 장수 일람 · 도시 관리까지, 대자보는 랭킹 · 컬렉션까지.
 */
function guideChapterOf(screen: Screen): GuideChapter | null {
  switch (screen.name) {
    case 'main': return 'main';
    case 'place': return screen.place === 'palace' ? 'palace' : screen.place === 'barracks' ? 'barracks' : null;
    case 'officers': case 'city': return 'palace';
    case 'tutorials': case 'squads': case 'squadEdit': case 'sortie': return 'barracks';
    case 'market': return 'market';
    case 'board': case 'collection': case 'ranking': return 'board';
    case 'building': return screen.building;
    case 'field': return 'field';
    default: return null;
  }
}

/**
 * 지금 화면이 안내 내관의 어느 화면인가 — 메인은 `MainScreen`이 따로 세우므로 여기서는 `null`.
 * 결과 화면은 **성립하지 않은 판**(`voided`)이면 안 세운다 — 보상 이야기를 할 판이 아니다.
 */
function guideScreenOf(screen: Screen): { screen: GuideScreen; ctx?: GuideContext; key: string } | null {
  switch (screen.name) {
    case 'place': return screen.place === 'barracks' || screen.place === 'palace' ? { screen: screen.place, key: screen.place } : null;
    // 장터는 화면 안의 쪽(금화 · 용병 · 물자 · 아이템)마다 다른 말이라 `MarketScreen`이 직접 세운다 (2026-12-16)
    case 'board': return { screen: 'board', key: 'board' };
    // 컬렉션은 목록 · 상세마다 다른 말이라 `CollectionScreen`이 직접 세운다 (2026-12-17)
    case 'ranking': return { screen: 'ranking', key: 'ranking' };
    // 산 너머 건물 — 지은 것에 처음 들어갈 때만(강제 입장 없음, 2026-10-23 기획자)
    // 농지는 화면 안의 걸음(현황 · 보초병 배치 · 고르기)마다 다른 말이라 `FarmScreen`이 직접 세운다. 대장간 · 태학도 같다 (2026-12-17)
    // 병원도 병원 · 입원실 두 걸음이라 `HospitalScreen`이 직접 세운다 (2026-12-18)
    case 'building': return null;
    case 'raidPrep': return { screen: 'raidPrep', key: 'raidPrep' };
    case 'tutorials': return { screen: 'tutorial', key: 'tutorial' };
    case 'squads': return { screen: 'squads', key: 'squads' };
    case 'sortie': return { screen: 'sortie', key: 'sortie' };
    case 'result': return screen.voided === null ? { screen: 'result', key: 'result' } : null;
    case 'officers': return { screen: 'officers', key: 'officers' };
    default: return null;
  }
}

export type Screen =
  | { name: 'title' }
  | { name: 'newgame' }
  | { name: 'main'; view?: 'core' | 'ext' | 'field' }
  /** 중원의 다섯 곳 (2026-12-27) — 뒤로는 성 안이 아니라 중원으로 돌아간다 */
  /** `after` — 옛 전장의 결과 화면에서 돌아왔다(첫 승리 · 첫 패배의 안내) */
  | { name: 'field'; place: FieldPlaceId; after?: 'won' | 'lost' }
  | { name: 'place'; place: PlaceId }
  /** 확장 도시(산 너머) 건물 넷의 내부 — 안 지었어도 간다 (트랙 11h).
      **뒤로는 산 너머로 돌아간다** — `main`의 성 안/산 너머 구분은
      `MainScreen`의 내부 상태라, 돌아갈 때 `view: 'ext'`로 되살려 준다. */
  | { name: 'building'; building: ExtBuildingId }
  | { name: 'city' }
  /** 짓기·증축 — 도시 관리(현황판)에서 갈라져 나왔다 (2026-09-04 두 번째 손질) */
  /** 「전적 보기」는 이제 궁궐 갈래(도시 관리)와 메인(랭킹 자리) 둘에서 온다 —
      `from`이 없으면 「뒤로」가 어디로 갈지 모른다 (2026-08-25 세 번째 리디자인).
      pptx 50~52쪽(2026-08-26 디자인 심화)부터 궁궐·병영처럼 「메뉴 → 그 안의 화면」
      한 걸음이라 넷으로 갈렸다 — `ranking`이 메뉴, 나머지 셋이 각 판이다. 메뉴의
      「뒤로」만 `from`을 본다 — 판 셋의 「뒤로」는 늘 메뉴로 돌아간다. */
  /** 대자보 — 메인의 게시판 자리. 랭킹 · 컬렉션으로 갈린다(2026-10-13) */
  | { name: 'board' }
  /** 컬렉션 — 대자보의 [컬렉션 보기] (2026-10-13) */
  | { name: 'collection' }
  | { name: 'ranking'; from: 'city' | 'main' }
  /** 랭킹 한 분야 — 전투 · 도시화 · 컬렉션 (2026-11-20) */
  /** `pay` — 결제창에서 돌아왔다(2026-12-20) — 금화 충전 판으로 열고 그 주문을 확정한다 */
  /** `charge` — 출정록의 [금화 충전하기]에서 왔다(2026-12-28). 금화 꾸러미로 열고 뒤로 가면 사는 창(`pass`의 `buy`)으로 돌아간다 */
  | { name: 'market'; charge?: true }
  /** 출정록 — 시즌 패스. 메인의 인장 · 이벤트 창에서 (2026-12-26) */
  | { name: 'pass'; buy?: true }
  /** `officer`가 있으면 그 장수의 카드를 연 채로 들어온다 — 장터 초심의 서의 [궁궐로 이동] (2026-09-25) */
  | { name: 'officers'; officer?: OfficerId }
  | { name: 'squads' }
  /** 새 부대의 첫 걸음. `initial` — 부대원 걸음에서 [뒤로 가기]로 돌아왔을 때 이름·모드 */
  /** 부대 현황 — 읽기 전용 (67쪽). 목록의 줄이 여기로 온다 */
  /** 수비군 설정 — 행동 · 책략 · 고유기술 방침 (GDD §8.8 단계 6) */
  | { name: 'garrisonPolicy'; id: string }
  /**
   * 부대원 고르기 → 배치 확인 → 저장 (68·69·71·72쪽). **`base`가 `null`이면 신규다** —
   * 새 부대와 고치는 부대가 **같은 걸음**을 지난다(2026-09-17 기획자 확정).
   */
  | { name: 'squadEdit'; draft: Squad; base: Squad | null }
  /** 출전 — 「구성을 선택해주세요.」 → 「부대를 선택해주세요.」 (45쪽 · F) */
  | { name: 'sortie' }
  /** 공성전 — 칠 도시 고르기 (GDD §8.8 단계 2). [자동 매칭]이 아래 매칭으로 간다 */
  /** 매칭 세 상태. **참가비는 여기의 [전투준비]에서 나간다** (§5-16) */
  | {
    name: 'battle'; picks: RosterPick[]; seed: number;
    /** 출전한 부대. 이력의 `mySquad`와 배치 프리셋이 여기서 따라간다 (E) */
    squad: Squad | null;
    /** 매칭이 정한 상대 — 화면이 보여 준 그 상대와 **같은 값**이다 (F) */
    opponent: MatchOpponent;
    /** 온라인이면 **이미 방에 붙은** 판정 주체. AI면 `null` (H2) */
    online: BattleTransport | null;
    /** 서버가 굳혀 둔 AI 대전 — 끊겨도 이것으로 같은 판에 돌아온다(2026-10-15). 온라인 · 로컬 AI면 없다 */
    ai?: AiBattleState | null;
  }
  | {
    name: 'result'; size: number; result: BattleResult; outcome: string; outcomeKind?: string | undefined;
    /** 이미 반영된 보상. 성립하지 않은 판은 `null`이다 */
    rewards: BattleRewards | null;
    /** 판의 기록(출전 · 격파 · 퇴각) — 보여 주기만 한다. 성립하지 않은 판은 `null` */
    record: BattleOutcome | null;
    power: { mine: number; theirs: number };
    seed: number;
    /** **성립하지 않은 판** — 환불만 있고 전적도 보상도 없다 (GDD §3.9 · H2) */
    voided: { reason: RoomClose['reason']; refunded: boolean } | null;
    /** 이 판으로 오른 출정록 점수 */
    passPoints?: number;
  }
  /** 튜토리얼 목록 · 판 (G3, 2026-10-22) — 병영의 [튜토리얼]. 계정을 안 건드리고 끝나면 완료만 서버에 적는다 */
  | { name: 'tutorials' }
  | { name: 'tutorialBattle'; id: TutorialId }
  /** 튜토리얼 승리 — 승리 두루마리 + 첫 클리어 보상(다시 한 판이면 `null`, 2026-11-11) */
  | { name: 'tutorialResult'; id: TutorialId; rewards: BattleRewards | null }
  /** 도적떼 방어전 (GDD §5.11) — 판은 서버가 굳혀 둔 `raid.battle`로 만든다 */
  /** 방어 기록 다시 보기 — 전투 무대를 쓰는 관전. 정산 없이 보던 화면으로 돌아간다 (2026-12-17) */
  | { name: 'defenseReplay'; data: DefenseReplayData; names: Record<Side, string>; back: Screen }
  /** 옛 전장의 판 · 결과 (2026-12-28) — 판은 서버가 굳혀 둔 `aiBattle`(`ruins`)이다 */
  | { name: 'ruinsBattle'; ai: AiBattleState }
  | { name: 'ruinsResult'; done: RuinsDone }
  /** 배수진의 판 · 결과 (2026-12-28) — 서버가 굳혀 둔 `aiBattle`(`waves`) */
  | { name: 'wavesBattle'; ai: AiBattleState }
  | { name: 'wavesResult'; done: WavesDone }
  /** 비무대의 연승전 · 결과 (2026-12-28) — 판은 대전 서버의 방에 있다 */
  | { name: 'arenaBattle'; link: ArenaLink }
  | { name: 'arenaResult'; done: ArenaDone }
  /** 영웅결집의 싸움 · 결과 (2026-12-28) */
  | { name: 'rallyBattle'; link: RallyLink }
  | { name: 'rallyResult'; done: RallyDone }
  | { name: 'raidBattle' }
  /** 도적단 퇴치 — 농지의 [도적단 퇴치]. 방식(직접 · AI 자동)을 고르고 싸우거나 항복한다 (2026-12-10 기획자) */
  | { name: 'raidPrep' }
  | { name: 'raidResult'; banditsLeft: number; outcomeKind: string | null; error: string | null; passPoints: number };

/**
 * **지금 어느 건물 안인가** — 한 마디 안내(`Say`)가 「이 건물 안에서 이미 섰다」를 세는 단위(`setSayVisit`, 2026-11-23 기획자).
 * 건물 안에서 들어가는 화면은 그 건물로 묶는다 — 궁궐(도시 관리 · 장수 일람 · 도시의 전적), 병영(부대 · 출정 · 공성전 · 매칭 · 판 · 결과 ·
 * 튜토리얼 — 판도 병영에서 나갔다 병영으로 돌아온다), 대자보(컬렉션 · 메인에서 연 랭킹). 메인 · 간판은 건물 밖이다.
 */
function sayVisitOf(screen: Screen): string {
  switch (screen.name) {
    case 'place': return screen.place;
    case 'building': return screen.building;
    case 'field': return screen.place;
    case 'market': return 'market';
    case 'pass': return 'pass';
    case 'city': case 'officers': return 'palace';
    case 'ranking': return screen.from === 'city' ? 'palace' : 'board';
    case 'board': case 'collection': return 'board';
    case 'squads': case 'garrisonPolicy': case 'squadEdit': case 'sortie': case 'battle': case 'result':
    case 'tutorials': case 'tutorialBattle': case 'tutorialResult':
      return 'barracks';
    case 'raidPrep': return 'farm';
    case 'raidBattle': case 'raidResult': return 'raid';
    case 'ruinsBattle': case 'ruinsResult': return 'ruins';
    case 'wavesBattle': case 'wavesResult': return 'laststand';
    case 'arenaBattle': case 'arenaResult': return 'arena';
    case 'rallyBattle': case 'rallyResult': return 'rally';
    case 'main': return 'main';
    case 'defenseReplay': return sayVisitOf(screen.back);
    case 'title': case 'newgame': return screen.name;
  }
}

/**
 * **붐빔을 말하는 사람** (2026-12-18 기획자 — 「그 건물의 사람」) — 건물(`sayVisitOf`)마다 안내의 그 사람. 사람이 정해지지 않은 곳(메인 · 장터 ·
 * 대자보 · 궁궐 …)은 내관이다. 문구는 `say.busy.*`(안내 세션이 썼다).
 */
const BUSY_SPEAKER: Partial<Record<string, GuideSpeaker>> = {
  barracks: 'army', raid: 'army', rally: 'army', arena: 'army', laststand: 'army', ruins: 'army', camp: 'army', academy: 'school', farm: 'farm', hospital: 'doctor', forge: 'blacksmith',
};
const busySpeakerOf = (screen: Screen): GuideSpeaker => BUSY_SPEAKER[sayVisitOf(screen)] ?? 'steward';

/**
 * **도시로 나올 때 지나는 건물** — 그 건물 진입 인트로의 둘째 장을 지나 메인으로 나온다(2026-12-14 기획자, `goMain`).
 * `sayVisitOf()`의 건물 묶음과 같되 판 · 결과 화면은 뺀다(건물 안이 아니라 전장에서 나오는 길이다). 대자보의 인트로 이름은 `ranking`.
 */
function exitIntroOf(screen: Screen): IntroId | null {
  switch (screen.name) {
    case 'place': return screen.place;
    case 'building': return screen.building;
    case 'field': return screen.place;
    case 'market': return 'market';
    case 'city': case 'officers': return 'palace';
    case 'ranking': return screen.from === 'city' ? 'palace' : 'ranking';
    case 'board': case 'collection': return 'ranking';
    case 'squads': case 'garrisonPolicy': case 'squadEdit': case 'sortie': case 'tutorials': return 'barracks';
    case 'raidPrep': return 'farm';
    default: return null;
  }
}

/** 도적떼 시계 — 카운트다운이 초 단위다. 판정엔 안 쓴다(마감은 서버가 정한다) */
const RAID_TICK_MS = 1_000;

/**
 * 「이 도적떼의 자동 항복 알림을 봤다」 — **브라우저마다의 편의**라 `localStorage`에 둔다
 * (새로고침마다 같은 알림이 다시 뜨지 않게). 못 읽으면 한 번 더 뜰 뿐이다.
 */
const RAID_SEEN_KEY = 'samchess.raidSettledSeen';
const readSeen = (): number => {
  try { return Number(localStorage.getItem(RAID_SEEN_KEY) ?? 0) || 0; } catch { return 0; }
};
const writeSeen = (spawnedAt: number): void => {
  try { localStorage.setItem(RAID_SEEN_KEY, String(spawnedAt)); } catch { /* 없어도 된다 */ }
};

/** 알림이 뜨면 안 되는 화면 — 판 안 · 매칭 중 · 계정이 서기 전 */
/** 선전포고를 받지 않는 화면 — 판 · 튜토리얼 · 대기열 검색(핑의 `busy`, GDD §8.8 단계 4) */
const BUSY_SCREENS: readonly Screen['name'][] = ['battle', 'ruinsBattle', 'wavesBattle', 'arenaBattle', 'rallyBattle', 'raidBattle', 'tutorialBattle', 'defenseReplay'];

const NO_ALERT: readonly Screen['name'][] = ['title', 'newgame', 'battle', 'ruinsBattle', 'wavesBattle', 'arenaBattle', 'rallyBattle', 'raidBattle', 'tutorialBattle', 'defenseReplay'];
/** 머리 줄의 방어 기록을 안 세우는 화면 — 저장하기 전의 편성 · 방침을 화면이 쥐고 있다 */
const DEFENSE_OFF: readonly Screen['name'][] = ['squadEdit', 'garrisonPolicy'];
/** 머리 줄의 우편함 · 사용 안내를 안 세우는 화면 — 알림을 안 띄우는 곳에 결과 셋(대전 · 도적떼 · 튜토리얼)을 더한다(보상 연출을 가리지 않게) */
const TOOLS_OFF: readonly Screen['name'][] = [...NO_ALERT, 'result', 'ruinsResult', 'wavesResult', 'arenaResult', 'rallyResult', 'raidResult', 'tutorialResult'];

/** 저장된 언어를 읽는 것은 화면이 처음 그려지기 **전**이어야 한다 — 한국어로 한 번 깜빡이지 않게. */
loadLang();
/** 저장된 더빙 선택도 같은 이유로 먼저 읽는다 — 없으면 `dubLangFor`가 자동 매칭으로 돈다. */
loadDubLang();

/**
 * 군량을 다시 세어 보는 간격.
 *
 * **충전량과는 무관하다** — `syncGrain()`이 지난 시각으로 계산하므로 이 값은
 * 「화면의 숫자가 얼마나 늦게 따라오는가」만 정한다. 가장 빠른 Lv9도 9분에 하나라
 * 1분이면 눈에 띄게 늦지 않고, 탭을 오래 열어 두는 사람에게도 부담이 없다.
 */
const GRAIN_TICK_MS = 60_000;

/** 흰 전환의 두 걸음(ms) — `style.css`의 `#frame[data-flash]` 애니메이션과 같은 값 */
const WHITE_OUT_MS = 650;
const WHITE_IN_MS = 800;

/** 입장 하늘이 소리를 기다리는 한도 — 넘으면 그냥 내려간다(소리는 뒤에서 계속 받는다) */
const SOUND_WAIT_MS = 8_000;

export function App(): React.JSX.Element {
  const [profile, setProfileState] = useState<PlayerProfile | null>(null);
  // 한 마디 안내(`Say`)의 옷 — 계정을 안 받는 화면(장수 카드 · 로그인)도 지금 도시 레벨의 내관이 선다
  if (profile) setSayLevel(rankLevel(profile));
  const [screen, setScreen] = useState<Screen>({ name: 'title' });
  // 한 마디 안내는 한 건물 안에서 한 번 — 건물이 바뀌면(메인으로 나가면) 다시 선다(2026-11-23 기획자)
  setSayVisit(sayVisitOf(screen));
  // 순위도 한 건물에 한 번 — 대자보 안을 오가는 동안은 받아 둔 값을 쓴다(2026-12-09 기획자)
  setRankingVisit(sayVisitOf(screen));
  /**
   * 입장 하늘(`EnterSky`) — 간판 [입장]의 인증이 끝나면 선다(저장된 세션으로 곧장 들어올 때는 안 선다).
   * `to`는 내려앉을 배경 — 계정을 읽기 전엔 `null`(하늘에서 기다린다), 끊긴 판으로 돌아가면 `'none'`.
   */
  const [sky, setSky] = useState<{ band: TimeBand; to: string | null | 'none' | 'cut' } | null>(null);
  /**
   * 흰 전환 (2026-10-19 기획자 지정) — 지금 화면이 살짝 확대되며 흐려지고, 화면 전체가 흰빛으로 부드럽게 번쩍한 뒤 다음 화면이 떠오른다.
   * 도시 이름 짓기 화면에 들고 날 때 쓴다(그 화면은 노을 한 장뿐이라 하늘 전환을 타면 시간이 지나 보인다).
   * 화면을 바꾸는 것(`swap`)은 흰빛이 가장 짙을 때다. 길이는 `style.css`의 `#frame[data-flash]`와 같은 값이다.
   */
  const [flash, setFlash] = useState<'out' | 'in' | null>(null);
  const whiteCut = (swap: () => void): Promise<void> => new Promise((resolve) => {
    setFlash('out');
    window.setTimeout(() => {
      swap();
      setFlash('in');
      window.setTimeout(() => { setFlash(null); resolve(); }, WHITE_IN_MS);
    }, WHITE_OUT_MS);
  });
  /** 하늘에 닿았을 때 풀리는 약속 — 화면은 그 뒤에 바꾼다(반투명할 때 바꾸면 밑에서 바뀌는 게 비친다) */
  const skyCovered = useRef<(() => void) | null>(null);
  /** 가입 오프닝에서 막 넘어왔다 — 흰 섬광 속에서 크게 뜬 메인이 줄어들며 자리 잡는다(`style.css`의 `#frame[data-arrive]`) */
  const [arrive, setArrive] = useState(false);
  useEffect(() => {
    if (!arrive) return;
    const id = setTimeout(() => setArrive(false), 1000);
    return () => clearTimeout(id);
  }, [arrive]);
  /**
   * 건물 진입 인트로 (2026-12-11, `EnterIntro.tsx`) — 메인에서 건물을 누르면 세 장을 크로스페이드로 지나 들어간다.
   * 화면을 바꾸는 것(`go`)은 마지막 장이 다 덮은 뒤다. 움직임을 꺼 둔 사람에게는 곧장 바꾼다.
   */
  const [intro, setIntro] = useState<{ id: IntroId; frames: ReturnType<typeof introFrames>; dark: boolean; back?: boolean; go: () => void } | null>(null);
  const enterWithIntro = (id: IntroId, go: () => void): void => {
    if (intro) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { playIntroSfx(id); go(); return; }
    // 대자보는 들어가자마자 순위를 받는 로딩 판이 서서 검게 가라앉았다가 넘어간다(`EnterIntro`의 `dark`)
    setIntro({ id, frames: introFrames(id, currentBand(), !!profile && hasEmperor(profile)), dark: id === 'ranking', go });
  };
  /**
   * 건물에서 도시로 (2026-12-14 기획자) — 진입 인트로의 **둘째 장 하나**를 지나 메인으로 나온다(`EnterIntro`의 `back`).
   * 건물 화면 위로 둘째 장이 떠오르며 물러나고(줌 아웃), 그 밑에서 메인으로 바꾼 뒤 층이 흐려진다. 소리는 없다.
   * 어느 건물을 지나는지는 `exitIntroOf()` — 건물 밖 화면(전투 · 결과 등)에서는 예전처럼 곧장 바뀐다.
   */
  const screenNow = useRef(screen);
  screenNow.current = screen;
  const introNow = useRef(intro);
  introNow.current = intro;
  const profileNow = useRef(profile);
  profileNow.current = profile;
  const goMain = useCallback((view?: 'core' | 'ext' | 'field'): void => {
    const go = (): void => setScreen(view ? { name: 'main', view } : { name: 'main' });
    const id = exitIntroOf(screenNow.current);
    if (introNow.current) return;
    if (!id || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { go(); return; }
    const second = introFrames(id, currentBand(), !!profileNow.current && hasEmperor(profileNow.current))[1]!;
    setIntro({ id, frames: [second], dark: false, back: true, go });
  }, []);
  const frameRef = useRef<HTMLDivElement>(null);
  // 건물 안 화면 전환 · 팝업 걸기 (2026-12-15 기획자, `navFx.ts`) — 프레임 하나에 한 번 건다
  useEffect(() => (frameRef.current ? installNavFx(frameRef.current) : undefined), []);

  /** 프로필이 바뀌면 곧바로 저장한다 — 나가기 버튼 같은 걸 두지 않기 위함이다.
   *  **실패해도 화면은 안 멈춘다**(`saveProfile`이 던지지 않는다, §5-61) */
  const setProfile = (next: PlayerProfile): void => {
    setProfileState(next);
    void saveProfile(next);
  };

  /**
   * 끊긴 온라인 대전 (2026-10-15) — 서버는 끊긴 쪽을 60초 기다린다. **열쇠는 방에 붙는 순간 기기에 적고**
   * (`onlineResume.ts`), 들어올 때(저장된 세션 · 로그인)나 판 도중 소켓이 끊겼을 때 그 열쇠로 같은 자리에 다시 앉는다.
   * 못 붙으면(유예가 지났다 · 판이 끝나 방이 접혔다) 표를 지우고 「재입장 시간초과」를 알린다 — 그 판은 서버가 이미
   * 정산했으므로 계정을 다시 읽는다.
   */
  const [rejoin, setRejoin] = useState<'busy' | 'failed' | null>(null);

  const enterOnline = (base: Omit<OnlineResume, 'uid' | 'token' | 'side' | 'aliveAt'>, transport: OnlineTransport): void => {
    const uid = currentSession()?.uid;
    if (uid) {
      saveOnlineResume({ ...base, uid, token: transport.reconnectionToken, side: transport.humanSide, aliveAt: Date.now() });
    }
    transport.onDrop(() => rejoinOnline());
    setScreen({ name: 'battle', ...base, online: transport });
  };

  /** 비무대의 싸움으로 — 끊기면 표의 열쇠로 같은 자리에 다시 붙는다. 온라인 대전과 같은 유예 · 같은 팝업이다 */
  const enterArena = (link: ArenaLink): void => {
    const uid = currentSession()?.uid;
    if (uid && link.side && link.foe) saveArenaResume({ uid, token: link.reconnectionToken, side: link.side, foe: link.foe, aliveAt: Date.now() });
    link.hooks = { onGone: () => { rejoinArena(); } };
    setScreen({ name: 'arenaBattle', link });
  };

  /** 다시 붙을 싸움이 있었으면 `true` */
  function rejoinArena(): boolean {
    const ticket = readArenaResume();
    if (!ticket || ticket.uid !== currentSession()?.uid) return false;
    const failed = (): void => { clearArenaResume(); setRejoin('failed'); void loadProfile().then((p) => { if (p) setProfileState(p); }); };
    setScreen({ name: 'main' });
    if (Date.now() - ticket.aliveAt > RECONNECT_GRACE_MS) { failed(); return true; }
    setRejoin('busy');
    ArenaLink.rejoin(ticket.token, ticket.side, ticket.foe).then((link) => { setRejoin(null); enterArena(link); }, (e: unknown) => {
      console.warn('[arena] 끊긴 비무대에 다시 붙지 못했다', e);
      failed();
    });
    return true;
  }

  /** 영웅결집의 싸움으로. 서버가 **판이 끝날 때까지** 자리를 비워 두므로(1분 뒤부터 AI가 이을 뿐이다) 표의 나이를 재지 않는다 */
  const enterRally = (link: RallyLink): void => {
    const uid = currentSession()?.uid;
    if (uid) saveRallyResume({ uid, token: link.reconnectionToken });
    link.hooks = { onGone: () => { rejoinRally(); } };
    setScreen({ name: 'rallyBattle', link });
  };
  function rejoinRally(): boolean {
    const ticket = readRallyResume();
    if (!ticket || ticket.uid !== currentSession()?.uid) return false;
    setScreen({ name: 'main' });
    setRejoin('busy');
    RallyLink.rejoin(ticket.token).then((link) => { setRejoin(null); enterRally(link); }, (e: unknown) => {
      console.warn('[rally] 끊긴 영웅결집에 다시 붙지 못했다', e);
      clearRallyResume();
      setRejoin('failed');
      void loadProfile().then((p) => { if (p) setProfileState(p); });
    });
    return true;
  }

  function rejoinOnline(): void {
    const ticket = readOnlineResume();
    if (!ticket) return;
    if (ticket.uid !== currentSession()?.uid) return;
    if (Date.now() - ticket.aliveAt > RECONNECT_GRACE_MS) {
      clearOnlineResume();
      setRejoin('failed');
      return;
    }
    setRejoin('busy');
    setScreen({ name: 'main' });
    reconnectBattle(ticket.token, ticket.side).then((transport) => {
      setRejoin(null);
      const { picks, seed, squad, opponent } = ticket;
      enterOnline({ picks, seed, squad, opponent }, transport);
    }, (e: unknown) => {
      console.warn('[online] 끊긴 대전에 다시 붙지 못했다', e);
      clearOnlineResume();
      setRejoin('failed');
      void loadProfile().then((p) => { if (p) setProfileState(p); });
    });
  }

  /**
   * 끊긴 AI 대전 (2026-10-15, 기획자 확정 — 들어오면 **곧바로 그 판으로**). 판은 서버가 굳혀 두었으므로(`aiBattle`)
   * 기기에 적은 것이 없어도 된다 — 계정을 읽은 직후 진행 중인 판이 있으면 덧붙여 둔 수까지 재생해 그 자리로 간다.
   * 60분이 지나 서버가 패배로 정산한 판은 한 번 알린다(같은 판을 두 번 알리지 않게 시드를 기기에 적는다).
   */
  const [aiAbandoned, setAiAbandoned] = useState<number | null>(null);
  /** 끊긴 AI 대전이 점검 · 서버 문제로 무효가 됐다 — 참가비를 돌려받았다(2026-12-18 기획자). 시드(같은 판을 두 번 알리지 않게) · 까닭 */
  const [aiVoided, setAiVoided] = useState<{ seed: number; crash: boolean } | null>(null);
  /** 끊긴 AI 대전으로 다시 가는 중 — 「다시 진입 중」 로딩(2026-12-18 기획자) */
  const [aiRejoin, setAiRejoin] = useState(false);

  /**
   * 정지된 계정 (2026-10-20) — 계정 API · 로그인 · 대기열 어디서 막혔든 이 팝업 하나다(`meta/ban.ts`).
   * [확인]은 로그아웃이다 — 정지된 세션으로 머물러 봐야 모든 요청이 거절된다. 끝난 판의 하늘 층도 걷는다.
   */
  const [ban, setBan] = useState<BanNotice | null>(null);
  /**
   * **서버가 붐벼 방금 한 일을 돌려보냈다** (2026-12-18 기획자) — 그 건물의 사람이 말한다(`say.busy.*`). 화면마다 따로 말하지 않고 여기 하나다 —
   * 「서버에 닿지 못했다」를 말하던 화면은 그 순간 말하지 않는다(`offlineSay`). 같은 말이 또 서도록 번호를 함께 든다.
   */
  const [busySaid, setBusySaid] = useState(0);
  useEffect(() => onServerBusy(() => setBusySaid((n) => n + 1)), []);
  useEffect(() => {
    if (!busySaid) return undefined;
    const id = setTimeout(() => setBusySaid(0), 6_000);
    return () => clearTimeout(id);
  }, [busySaid]);
  useEffect(() => onBan((n) => { setSky(null); setBan(n); }), []);
  const ackBan = (): void => {
    signOut(); clearCache(); clearBan();
    setBan(null); setProfileState(null); setScreen({ name: 'title' });
  };
  const AI_SEEN_KEY = 'samchess.ai.abandonSeen';
  function resumeAiBattle(p: PlayerProfile): boolean {
    const ai = fightingAi(p);
    if (ai) {
      const squad = (ai.squadId ? p.squads.find((s) => s.id === ai.squadId) : null) ?? null;
      /*
       * **「다시 진입 중」 로딩 안에서 다음 수의 계산까지 끝내고 판을 띄운다** (2026-12-18 기획자). 서버를 새로 띄웠으면 그 판의 기억이
       * 없어 다음 수 하나를 처음부터 재생한다 — 로딩이 서버에 미리 데워 달라고(`/battle/warm`) 하고 기다린다. 장면은 적어도 3초.
       * 그전에는 로딩 없이 곧장 판으로 갔다(기획자가 본 「로딩을 안 거치고 바로 들어간다」).
       */
      setAiRejoin(true);
      const shown = new Promise<void>((resolve) => { setTimeout(resolve, LOAD_MIN_MS); });
      void Promise.all([warmFightsOnServer(), shown]).finally(() => {
        if (ai.ruins) setScreen({ name: 'ruinsBattle', ai });
        else if (ai.waves) setScreen({ name: 'wavesBattle', ai });
        else setScreen({
          name: 'battle', picks: ai.picks, seed: ai.seed, squad, opponent: aiOpponentOf(ai), online: null, ai,
        });
        setAiRejoin(false);
      });
      return true;
    }
    if (p.aiBattle?.status === 'abandoned') {
      let seen: string | null = null;
      try { seen = localStorage.getItem(AI_SEEN_KEY); } catch { /* 못 읽으면 알린다 */ }
      if (seen !== String(p.aiBattle.seed)) setAiAbandoned(p.aiBattle.seed);
    }
    if (p.aiBattle?.status === 'voided') {
      let seen: string | null = null;
      try { seen = localStorage.getItem(AI_SEEN_KEY); } catch { /* 못 읽으면 알린다 */ }
      if (seen !== String(p.aiBattle.seed)) setAiVoided({ seed: p.aiBattle.seed, crash: p.aiBattle.cutBy === 'crash' });
    }
    return false;
  }
  const ackAiAbandoned = (): void => {
    try { if (aiAbandoned !== null) localStorage.setItem(AI_SEEN_KEY, String(aiAbandoned)); } catch { /* 다음에 한 번 더 뜰 뿐이다 */ }
    setAiAbandoned(null);
  };
  const ackAiVoided = (): void => {
    try { if (aiVoided !== null) localStorage.setItem(AI_SEEN_KEY, String(aiVoided.seed)); } catch { /* 다음에 한 번 더 뜰 뿐이다 */ }
    setAiVoided(null);
  };

  /**
   * **점검 알림** (2026-12-18 기획자, `meta/maintenance.ts`) — 핑이 실어 온 예약을 이 기기의 시계로 적어 두고, 3시간 전부터 화면 위에
   * 띠를 띄운다(30분 전부터는 「새 전투를 시작할 수 없습니다」). 점검 중에는 서버에 묻지 않고 「점검 중입니다 — ○시까지」를 덮는다 —
   * 그동안 서버는 꺼져 있다. 끝 시각이 지나면 판이 걷히고 [다시 접속]이 새로 고친다.
   */
  const [maintPlan, setMaintPlan] = useState<MaintenancePlan | null>(() => readMaintenance());
  const [maintNow, setMaintNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setMaintNow(Date.now()), 5_000);
    return () => clearInterval(id);
  }, []);
  const maintPhase = maintPlan ? maintenancePhase(maintPlan.startAt, maintPlan.endAt, maintNow) : 'none';

  // 판이 살아 있는 동안 표의 「마지막으로 살아 있던 때」를 민다 — 다시 들어왔을 때 유예 안인지 이것으로 잰다
  useEffect(() => {
    if (screen.name !== 'battle' || !screen.online) return undefined;
    touchOnlineResume(Date.now());
    const id = setInterval(() => touchOnlineResume(Date.now()), 5_000);
    return () => clearInterval(id);
  }, [screen]);
  useEffect(() => {
    if (screen.name !== 'arenaBattle') return undefined;
    const id = setInterval(() => touchArenaResume(Date.now()), 5_000);
    return () => clearInterval(id);
  }, [screen]);

  /**
   * **입장 대기열** (2026-12-18 기획자, `meta/entry.ts`) — 동시 접속이 「붐빈다」 문턱에 닿았으면 「죄송합니다. 게임 서버가 다 찼습니다.」 ·
   * 「대기 n번이십니다.」 판을 띄우고 `ENTRY_POLL_MS`마다 묻는다(응답이 온 뒤에 다음을). 앉으면 `true`, [나가기]면 `false`.
   * **서버에 못 닿으면 막지 않는다** — 줄 번호를 한 번도 못 받았으면 들여보낸다(그 뒤의 계정 읽기가 「못 닿음」을 다룬다).
   * 붐벼서 묻기조차 돌려보내지면 번호 없이 기다린다.
   */
  const [entryWait, setEntryWait] = useState<{ position: number | null } | null>(null);
  const entryStop = useRef<(() => void) | null>(null);
  const waitForSeat = (): Promise<boolean> => new Promise((resolve) => {
    let stopped = false;
    let waited = false;
    let timer = 0;
    const finish = (seated: boolean): void => {
      stopped = true;
      window.clearTimeout(timer);
      entryStop.current = null;
      setEntryWait(null);
      resolve(seated);
    };
    entryStop.current = () => { leaveServer(); finish(false); };
    const ask = (): void => {
      void askEntry().then((a) => {
        if (stopped) return;
        if ('seated' in a && a.seated) { finish(true); return; }
        if ('down' in a && !waited) { finish(true); return; }
        waited = true;
        if ('seated' in a) setEntryWait({ position: a.position });
        else setEntryWait((w) => w ?? { position: null });
        timer = window.setTimeout(ask, ENTRY_POLL_MS);
      });
    };
    ask();
  });
  /** 판 안에서 자리를 잃었다(3분 넘게 떠나 있다 돌아왔는데 다 찼다) — 줄을 서고, [나가기]면 간판으로 */
  const reseat = (): void => {
    if (entryStop.current) return;
    void waitForSeat().then((seated) => {
      if (seated) return;
      setProfileState(null);
      setScreen({ name: 'title' });
    });
  };

  /** 약관 동의를 묻는 판 (2027-01-02) — 로그인 방법과 상관없이 여기 하나를 지난다. 답은 들어간다(참) · 간판에 남는다(거짓) */
  const [joinAsk, setJoinAsk] = useState<{ done: (agreed: boolean) => void } | null>(null);
  const askJoin = (): Promise<boolean> => new Promise((resolve) => {
    setJoinAsk({ done: (agreed) => { setJoinAsk(null); resolve(agreed); } });
  });

  /** 로그인(또는 저장된 세션 확인) 직후 — 서버 프로필의 있고 없음으로 다음 화면을 정한다 */
  const afterSignIn = async (): Promise<void> => {
    // 자리부터 — 다 찼으면 간판 위에서 줄을 선다. [나가기]면 간판에 머문다(로그인 팝업 · 간판이 `EntryLeft`를 조용히 받는다)
    if (!(await waitForSeat())) throw new EntryLeft();
    if (await mustAskConsent() && !(await askJoin())) { leaveServer(); throw new EntryLeft(); }
    // 인증이 끝난 지금 하늘로 올라가기 시작한다 — 계정을 읽는 왕복은 하늘에 머무는 동안 끝난다(`EnterSky` 머리말).
    // 기존 계정은 메인에 내려앉고, 새 계정은 하늘에서 흰 전환으로 도시 이름 짓기에 간다
    const band = currentBand();
    const covered = new Promise<void>((resolve) => { skyCovered.current = resolve; });
    setSky({ band, to: null });
    // 소리도 하늘에서 기다린다 (2026-12-15 기획자) — 효과음 전부와 메인 곡. 간판에서 이미 받기 시작했으니 대개 벌써 와 있다
    const sounds = upTo(Promise.all([preloadSfx(), bgmReady('main')]), SOUND_WAIT_MS);
    return Promise.all([syncDevSeason().then(loadProfile), sounds]).then(([p]) => {
      setProfileState(p);
      if (p) {
        // 끊긴 판으로 곧장 돌아가면 메인에 내려앉지 않는다 — 하늘에서 흐려지며 전투를 비춘다
        const resuming = fightingAi(p) !== null || readOnlineResume()?.uid === currentSession()?.uid;
        setSky((s) => s && { ...s, to: resuming ? 'none' : mainBackdrop(band, hasEmperor(p)) });
        return covered.then(() => {
          setScreen({ name: 'main' });
          if (!resumeAiBattle(p) && !rejoinArena() && !rejoinRally()) rejoinOnline();
        });
      }
      // 새 계정 — 하늘에 닿은 뒤(계정 읽기가 더 빨랐어도) 하늘 장면에서 흰 전환으로 도시 이름 짓기에. 하늘 층은 바꾸는 순간 걷는다.
      // 도시 짓기 곡은 흰 전환이 **시작될 때** 바꾼다(화면이 바뀌는 순간까지 기다리면 0.65초 늦는다, 2026-10-20 기획자 지정)
      setSky((s) => s && { ...s, to: 'cut' });
      return Promise.all([covered, upTo(bgmReady('createCity'), SOUND_WAIT_MS / 2)]).then(() => {
        playBgm(trackForScreen('newgame'), { fromStart: true });
        return whiteCut(() => { setSky(null); setScreen({ name: 'newgame' }); });
      });
    }, (e: unknown) => { setSky(null); throw e; });
  };

  /*
   * 저장된 세션이 있어도 **간판부터** 보인다 (2026-12-08 기획자) — 예전엔 간판을 건너뛰고 검은 입성 로딩으로 곧장 들어왔는데,
   * 출시 뒤 앱을 다시 켤 때마다 그 검은 화면이 가장 흔한 입장이 될 뻔했다. 지금은 간판의 [입장] 한 번이 비밀번호 없이
   * 하늘 → 메인으로 간다(`TitleScreen`의 `enterDirect`) — 계정 읽기는 하늘에 숨는다. 세션이 없거나 만료면 [입장]이 입장 팝업이다.
   */

  /*
   * 확인용 통로 — `audio/bgm.ts`의 `window.__bgm`, `battle/boot.ts`의 `window.__battle`과
   * 같은 결이다. **저장은 이제 비동기다** — 화면이 그리는 `profile`(React 상태)이
   * 실제로 서버에 반영됐는지는 스모크가 직접 `PUT`이 끝나는 통을 기다려야 알 수 있고,
   * 여기서는 그전에 "화면이 지금 무엇을 보여 주고 있는가"를 그대로 읽게 해 준다 —
   * `localStorage`를 다시 파싱해 재구성하는 것보다 항상 화면과 같은 값이다.
   */
  useEffect(() => {
    (window as unknown as Record<string, unknown>).__profile = {
      get current() { return profile; },
      get offline() { return isOffline(); },
      /** 지금까지의 저장이 실제로 서버에 닿을 때까지 기다린다 — 스모크의 새로고침용 */
      flush: () => pendingSave(),
    };
  }, [profile]);

  /* 화면 순회용 통로 — **개발 서버에서만** (`tools/landscape_tour.ts`, 2026-11-14 가로 모드 가안).
     화면 마흔 개를 클릭으로 찾아가면 순회가 화면 흐름의 변경마다 깨진다 — 화면 값을 그대로 넣는다 */
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    (window as unknown as Record<string, unknown>).__screen = { go: (s: Screen) => setScreen(s) };
  }, []);

  useFrameFit(frameRef);

  /*
   * 화면마다 배경음악 한 곡 (2026-08-14 기획자 지정, 2026-08-25 상점·결과 분기 추가).
   *
   * **전투 화면은 여기서 정하지 않는다.** 안에서 배치·정찰(`prep`)과 전투(`battle`)가
   * 갈리는데 그 경계를 아는 것은 `Playback.phase`뿐이라 `BattleScene`이 부른다.
   * 여기서 `battle`을 틀면 배치 단계에 전투곡이 먼저 나온다.
   *
   * **결과 화면도 여기서 안 정한다** — 승/무/패로 갈리는데 `trackForScreen`은 화면
   * 이름만 안다. 그래서 `screen.name === 'result'`일 때만 `trackForResult`를 대신 부른다.
   *
   * 나머지는 전부 「메인」이다 — 기획자 지정이 「위가 아닌 화면」이라,
   * 앞으로 화면이 늘어도 여기 손대지 않아야 그 말이 지켜진다.
   *
   * 의존성은 `screen.name`이 아니라 `screen` 전체다 — 같은 이름의 결과 화면이라도
   * 승/무/패(`screen.result`)가 다르면 다른 곡을 틀어야 하는데, `setScreen`은
   * 언제나 새 객체라 참조 비교로도 충분하다.
   */
  // (곡을 고르는 effect는 도적떼 알림 상태를 함께 봐야 해서 도적떼 블록 뒤로 옮겼다 — 아래 「배경음악」)

  /** 버튼 효과음 위임 리스너 — 한 번만 건다 (`audio/buttonSfx.ts` 참조) */
  useEffect(() => { installButtonSfx(); void preloadSfx(); }, []);

  /*
   * 군량 시간 충전 — **지금 시각을 넣는 자리는 여기 하나다** ★ (C2 · GDD §5)
   *
   * `@samchess/meta`는 `Date.now()`를 부르지 않는다 — 「세 시간 뒤에 셋 찬다」를
   * 세 시간 기다려 확인할 수는 없어서다(`backdrop.ts`의 `bandForHour()`와 같은 규약).
   * 그 대신 화면이 시계를 넣는데, **도시 화면에서만 채우면 안 된다** — 군량을 읽는
   * 자리가 넷(메인의 통계·병영의 잠금·편성의 참가비·도시)이라 도시를 안 들르면
   * 나머지가 낡은 값을 본다. 그래서 앱이 열릴 때 한 번, 그 뒤 1분마다 여기서 채운다.
   *
   * **채우는 것은 군량만이 아니다** (2026-09-04) — 나은 부상과 지난 병원 room도
   * 여기서 정리된다. 셋을 각각 정산 함수로 두면 화면이 셋 다 부르기를 기대하게
   * 되고, 하나를 잊으면 조용히 낡은 값이 남는다. 그래서 **`syncCity()` 하나**다.
   *
   * **`syncCity()`는 바뀐 게 없으면 같은 객체를 돌려준다.** 그래서 아무 일도 없는
   * 계정을 분마다 디스크에 쓰지 않는다.
   *
   * **이제 화면의 시계는 정본이 아니다** (H3d) — `server-api`의 `GET /profile`이
   * 서버 자신의 시계로 다시 정산하고, `PUT /profile`은 클라이언트가 실은 `grain`을
   * 아예 안 믿는다. 여기서 매기는 값은 다음 서버 왕복까지의 **화면 표시용 미리보기**일
   * 뿐이다 — 서버 시계와 어긋나 봐야 다음 저장·새로고침에서 조용히 정정된다.
   *
   * **저장이 서버로 옮겨가며(H3a) `profile`이 더는 마운트 시점에 바로 있지 않다** —
   * `loadProfile()`이 비동기라 로그인 직후 첫 렌더에는 아직 `null`이다. 의존성을
   * `[]`로 두면 마운트 때 딱 한 번 도는 `tick()`이 그 `null`에 대고 아무 일도
   * 안 하고 끝나 버리고, 그다음은 1분 뒤에나 다시 온다 — 그사이 도시 화면에 들어가면
   * 「군량이 안 찬다」로 보인다. **프로필이 처음 채워지는 순간에도 한 번 더 돈다.**
   */
  useEffect(() => {
    const tick = (): void => setProfileState((now) => {
      if (!now) return now;
      const next = syncCity(now, Date.now());
      if (next !== now) saveProfile(next);
      return next;
    });
    tick();
    const id = setInterval(tick, GRAIN_TICK_MS);
    return () => clearInterval(id);
  }, [Boolean(profile)]);

  /**
   * 접속 상태 핑 (GDD §8.8 단계 3, `meta/presence.ts`) — **계정이 있고 화면이 보이는 동안만** `PRESENCE_PING_MS`마다.
   * 다른 탭으로 가거나 앱을 내리면 멈추고(그 도시는 2분 뒤 「미접속」이 된다), 다시 보이는 순간 한 번 바로 보낸다 —
   * 돌아온 사람이 다음 간격까지 「미접속」으로 남아 공성전을 받는 틈을 줄인다. 시계를 읽는 자리라 여기 둔다.
   *
   * **단계 4** — 핑은 「전투 · 튜토리얼 화면이다」(`busy`)를 함께 싣고(그때는 선전포고를 받지 않는다 · 목록의 주황 점),
   * 응답에 실려 온 **받은 선전포고**를 팝업으로 띄운다(`WarInbox`, 어느 화면에서든). 화면이 바뀌어 `busy`가 달라지면 한 번 바로 보낸다.
   */
  const busyNow = BUSY_SCREENS.includes(screen.name);
  const busyRef = useRef(busyNow);
  busyRef.current = busyNow;
  // 튜토리얼 판이면 그 id도 핑에 싣는다 — 관리자 「전투」 화면의 튜토리얼 칸(2026-11-13)
  const tutorialNow = screen.name === 'tutorialBattle' ? screen.id : null;
  const tutorialRef = useRef(tutorialNow);
  tutorialRef.current = tutorialNow;
  const [incomingWar, setIncomingWar] = useState<WarView | null>(null);
  /** 받은 선전포고의 응답 마감(화면 시계) — 메인의 스티커가 센다. 응답을 기다리는 동안만 */
  const [warDeadline, setWarDeadline] = useState<number | null>(null);
  /** 이번 접속에서 싸움에 졌다(온라인 · AI 대전, 도적떼 · 튜토리얼은 아니다) — 첫 패배의 안내가 메인에서 읽는다 */
  const [lost, setLost] = useState(false);
  useEffect(() => { if (!profile) setLost(false); }, [!profile]);
  const pingNow = useRef<() => void>(() => {});
  useEffect(() => {
    if (!profile) return;
    const ping = (): void => {
      if (document.visibilityState !== 'visible') return;
      void pingPresence(busyRef.current, tutorialRef.current).then((a) => {
        if (!a) return;
        // 자리를 잃었다(핑이 3분 넘게 끊겼다 — 휴대폰이 잠들었다) — 다시 묻는다. 빈자리가 있으면 말없이 다시 앉는다
        if (!a.seated) reseat();
        setMaintPlan(rememberMaintenance(a.maintenance, Date.now()));
        const w = a.war;
        // 한 사람에게 열린 선전포고는 하나뿐이다(서버) — 다른 id가 왔으면 들고 있던 것은 이미 끝났다(끝 알림이 덜 닫혔어도 새것으로)
        if (w && w.role === 'defender' && w.status === 'delivered') setIncomingWar((cur) => (cur && cur.id === w.id ? cur : w));
      });
    };
    pingNow.current = ping;
    ping();
    const id = setInterval(ping, PRESENCE_PING_MS);
    document.addEventListener('visibilitychange', ping);
    // 창을 닫으면 자리를 곧바로 내놓는다(2026-12-18) — 안 닿아도 핑이 끊겨 3분 뒤 빠진다
    window.addEventListener('pagehide', leaveServer);
    return () => {
      clearInterval(id); document.removeEventListener('visibilitychange', ping); window.removeEventListener('pagehide', leaveServer);
      pingNow.current = () => {};
    };
  }, [Boolean(profile)]);
  useEffect(() => { pingNow.current(); }, [busyNow, tutorialNow]);

  /** 선전포고가 수락돼 대전 방에 붙었다 — 양쪽 다 이 길로 야전에 든다. 참가비는 방이 열릴 때 서버가 냈다(화면에는 미리 뺀다) */
  const enterWar: WarBattle = (transport, opponent, squad) => {
    setIncomingWar(null);
    if (profile) { try { setProfileState(spendGrain(profile, squad.picks.length, squad.picks.map((p) => p.officer))); } catch { /* 서버 값이 정본이다 — 정산 뒤 다시 읽는다 */ } }
    enterOnline({ picks: squad.picks, seed: 0, squad, opponent }, transport);
  };

  /*
   * ── 도적떼 (GDD §5.11) ─────────────────────────────────────────────
   *
   * **출몰도 마감도 서버가 정한다.** 화면이 하는 일은 셋이다 — 알리고, 세고, 날이 바뀌었으면
   * 계정을 다시 읽어 서버에게 「출몰의 문」을 지나게 하는 것(`GET /profile`이 그 문이다).
   * 마감을 넘기면 서버가 이미 항복으로 정산했으므로 **다시 읽기만** 한다 — 화면이 약탈을
   * 계산하지 않는다.
   */
  const [raidNow, setRaidNow] = useState(() => Date.now());
  const [raidAlert, setRaidAlert] = useState<RaidAlertKind | null>(null);
  const [raidBusy, setRaidBusy] = useState(false);
  const [raidError, setRaidError] = useState<string | null>(null);
  /** 이 도적떼(`spawnedAt`)에 대해 이미 닫은 알림 — 메모리에만 둔다 */
  const raidAck = useRef<{ first: number; lastCall: number }>({ first: 0, lastCall: 0 });
  /** 시작 요청이 가는 중 — 같은 렌더 안의 두 번째 클릭까지 막는다 */
  const raidInFlight = useRef(false);
  /** 비동기 응답이 「지금 어느 화면인가」를 묻는 자리 — 클로저의 `screen`은 누른 순간의 값이다 */
  const screenRef = useRef(screen.name);
  screenRef.current = screen.name;
  /** 부대에 넣으려는데 파수꾼이 끼어 있다 — 확인을 기다리는 저장 */
  const raid = profile?.raid;
  // 첫 도적떼는 시간을 안 잰다 — 메인의 남은 시간 단추도 「출몰했다」 알림도 없이 안내가 농지로 데려간다 (2026-12-17 기획자)
  const raidLive = (raid?.status === 'pending' && !firstRaidWaiting(raid)) || raid?.status === 'fighting';

  useEffect(() => {
    if (!raidLive) return;
    const id = setInterval(() => setRaidNow(Date.now()), RAID_TICK_MS);
    return () => clearInterval(id);
  }, [raidLive]);

  // 날이 바뀌었으면 메인·자리에 들어올 때 다시 읽는다 — 앱을 켠 채 자정을 넘긴 사람도 온다
  const dayChecked = useRef('');
  useEffect(() => {
    if (!profile || (screen.name !== 'main' && screen.name !== 'place')) return;
    if (buildingLevel(profile, 'farm') <= 0) return;
    const today = raidDay(Date.now());
    if (profile.raid?.day === today || dayChecked.current === today) return;
    dayChecked.current = today;
    void loadProfile().then((p) => { if (p) setProfileState(p); });
  }, [screen.name, profile]);

  // 마감이 지났다 — 서버가 항복으로 정산했을 것이다. 한 번만 다시 읽는다.
  // 끊긴 판(`fighting`)은 시작 + 60분이 마감이다 (2026-10-15 — 전에는 다시 안 읽어 아무 말 없이 지나갔다)
  const deadlineChecked = useRef(0);
  useEffect(() => {
    if (raid?.status === 'fighting' && !NO_ALERT.includes(screen.name)) {
      if (raidAbandonRemainingMs(raid, raidNow) > 0 || deadlineChecked.current === raid.spawnedAt) return;
      deadlineChecked.current = raid.spawnedAt;
      void loadProfile().then((p) => { if (p) setProfileState(p); });
      return;
    }
    if (raid?.status !== 'pending' || raidRemainingMs(profile!, raid, raidNow) > 0) return;
    if (deadlineChecked.current === raid.spawnedAt) return;
    deadlineChecked.current = raid.spawnedAt;
    void loadProfile().then((p) => { if (p) setProfileState(p); });
  }, [raid, raidNow, screen.name]);

  // 어떤 알림을 띄울까 — 이미 떠 있으면 그대로 둔다
  useEffect(() => {
    // 판 안으로 들어왔는데 알림이 남아 있다(늦게 도착한 실패가 열었다 등) — 거둔다
    if (NO_ALERT.includes(screen.name)) {
      if (raidAlert && raidAlert !== 'settled') setRaidAlert(null);
      return;
    }
    if (!raid) return;
    if (raidAlert) {
      // 떠 있던 알림의 사건이 끝났다(다른 탭에서 싸웠다 등) — 거둔다
      if (raidAlert !== 'settled' && raid.status !== 'pending') setRaidAlert(null);
      return;
    }
    // 농지 · 도적단 퇴치 화면에서는 「농지로 가기」를 묻지 않는다 — 이미 거기 있다 (2026-12-10 기획자)
    const atFarm = screen.name === 'raidPrep' || (screen.name === 'building' && screen.building === 'farm');
    if (raid.status === 'pending') {
      if (atFarm || firstRaidWaiting(raid)) return;
      if (profile && raidLastCall(profile, raid, raidNow) && raidAck.current.lastCall !== raid.spawnedAt) setRaidAlert('lastCall');
      else if (screen.name === 'main' && raidAck.current.first !== raid.spawnedAt) setRaidAlert('first');
      return;
    }
    // 자동 항복(정산 시각 = 마감, 또는 끊긴 판의 시작 + 60분)만 알린다 — 사람이 누른 항복은 그 자리에서 이미 알렸다
    // 점검으로 물러간 도적떼도 한 번 알린다(2026-12-18 — 약탈 없음)
    if (((raid.status === 'surrendered' && profile && (raid.settledAt === raidDeadline(profile, raid) || raidAbandoned(raid)))
      || raid.status === 'withdrawn') && readSeen() !== raid.spawnedAt) {
      setRaidAlert('settled');
    }
  }, [raid, raidNow, screen.name, raidAlert]);

  /* ── 배경음악 ── */
  useEffect(() => {
    // 방어전 결과는 판정이 계정(`raid.status`)에 있다 — 화면으로 넘어올 때 이미 서버가 정산한 계정으로 바꿔 둔다
    const track = screen.name === 'result'
      ? trackForResult(screen.result, screen.voided !== null)
      : screen.name === 'raidResult'
        ? trackForRaid(profile?.raid?.status)
        : screen.name === 'ruinsResult' ? trackForResult(screen.done.report?.won ? 'win' : 'lose', false)
        : screen.name === 'wavesResult' ? trackForResult(screen.done.report?.waves ? 'win' : 'lose', false)
        : screen.name === 'arenaResult' ? trackForResult(screen.done.how === 'void' ? 'draw' : screen.done.how, screen.done.how === 'void')
        : screen.name === 'rallyResult' ? trackForResult(screen.done.how === 'win' || screen.done.how === 'lose' ? screen.done.how : screen.done.how === 'kicked' ? 'lose' : 'draw', screen.done.how === 'void')
        : trackForScreen(screen.name, screen.name === 'place' ? screen.place : undefined);
    // 도시 이름 짓기는 들어올 때마다 곡 머리부터 — 새 계정의 입장은 위(흰 전환 직전)에서 이미 되감아 틀었다
    // 도적떼가 걸려 있는 동안은 배치 · 정탐 곡 (2026-11-27 기획자) — 알림이 뜬 순간부터 그 도적떼가 끝날 때까지:
    // 토벌 판에 들어서기 직전(판은 제 곡) · 항복 정산의 [확인] · 자동 전투 결말의 [확인]. [닫기]로 알림만 닫아도 출몰 중이면 이어진다.
    // 결과 화면 · 판(곡이 따로 정해진 화면)은 건드리지 않는다
    const raidOn = raidAlert !== null || screen.name === 'raidPrep'
      || (raid?.status === 'pending' && (raidAck.current.first === raid.spawnedAt || raidAck.current.lastCall === raid.spawnedAt));
    const raidTrack = raidOn && track && screen.name !== 'result' && screen.name !== 'raidResult' && screen.name !== 'ruinsResult' && screen.name !== 'wavesResult' && screen.name !== 'arenaResult' && screen.name !== 'rallyResult' && !NO_ALERT.includes(screen.name);
    if (raidTrack) playBgm('prep');
    else if (track) playBgm(track, { fromStart: screen.name === 'newgame' });
    // 판 전용 곡도 한 걸음 먼저 — 어느 판으로 갈지는 화면만 안다(나머지 다음 곡은 `bgm.ts`의 `NEXT`)
    if (raidOn) void primeBgm(['raid']);
    else if (screen.name === 'sortie') void primeBgm(['prep', 'siege']);
    else if (screen.name === 'tutorials') void primeBgm(['tutorial', 'tutorialS']);
  }, [screen, raidAlert, raid?.status, raid?.spawnedAt]);

  const closeRaidAlert = (): void => {
    if (raid) {
      if (raidAlert === 'first') raidAck.current.first = raid.spawnedAt;
      if (raidAlert === 'lastCall') raidAck.current.lastCall = raid.spawnedAt;
      if (raidAlert === 'settled') writeSeen(raid.spawnedAt);
    }
    setRaidError(null);
    setRaidAlert(null);
  };

  /**
   * [전투 재개] — 끊긴 판 (2026-10-15). **계정을 다시 읽고 들어간다** — 덧붙여 둔 수(`raid.battle.intents`)는
   * 서버의 것이 정본이고, 그새 60분이 지나 항복으로 정산됐을 수도 있다(그러면 알림이 그것을 말한다).
   */
  const resumeRaid = (): void => {
    if (raidInFlight.current) return;
    raidInFlight.current = true;
    setRaidBusy(true);
    setRaidError(null);
    void loadProfile().then((p) => {
      if (!p) return;
      setProfileState(p);
      if (p.raid?.status === 'fighting') { setRaidAlert(null); setScreen({ name: 'raidBattle' }); }
    }).finally(() => { raidInFlight.current = false; setRaidBusy(false); });
  };

  /** [지금 전투] · [전투하기] — 서버가 시드를 내고 나서야 판을 만든다. 싸우는 중이면 재개다 */
  const fightRaid = (opts?: { wire?: boolean }): void => {
    if (raid?.status === 'fighting') { resumeRaid(); return; }
    // **한 번만 보낸다** — 두 번 누르면 둘째 요청이 「이미 전투가 시작됐다」로 거부되고, 그 실패가
    // 이미 들어간 방어전 위에 알림을 띄웠다(2026-09-21). `raidBusy`는 다음 렌더에야 단추를 막는다
    if (raidInFlight.current) return;
    raidInFlight.current = true;
    setRaidBusy(true);
    setRaidError(null);
    // 철조망은 도적단 퇴치 화면의 [지금 전투]만 싣는다 — 알림의 단추는 클릭 이벤트를 넘기므로 `=== true`로 본다
    void startRaidOnServer(opts?.wire === true).then((next) => {
      setProfileState(next);
      setRaidAlert(null);
      setScreen({ name: 'raidBattle' });
    }, (e: unknown) => {
      // 그사이 판 안으로 들어갔으면 말할 자리가 없다 — 판이 이미 서 있다
      if (NO_ALERT.includes(screenRef.current)) return;
      setRaidError(e instanceof RaidRequestFailed ? e.message : String(e));
      // 도적단 퇴치 화면은 농부가 그 자리에서 말한다(`raidError`)
    }).finally(() => { raidInFlight.current = false; setRaidBusy(false); });
  };

  /**
   * 도적단 퇴치 화면의 [전투] — AI 자동전투 (2026-11-27 기획자, 2026-12-10 화면으로 옮김). 보여 준 예측을 함께 보내
   * 그사이 형세가 바뀌었으면 거절받는다 — 그때는 계정을 다시 읽어 새 예측을 보여 준다. 정산되면 `true` — 연출은 화면이 튼다
   */
  const autoRaid = (expectWin: boolean): Promise<boolean> => {
    if (raidInFlight.current) return Promise.resolve(false);
    raidInFlight.current = true;
    setRaidBusy(true);
    setRaidError(null);
    return autoRaidOnServer(expectWin).then((next) => {
      setProfileState(next);
      return true;
    }, (e: unknown) => {
      setRaidError(e instanceof RaidRequestFailed ? e.message : String(e));
      if (e instanceof RaidRequestFailed && e.code === 'raid.autoChanged') void loadProfile().then((p) => { if (p) setProfileState(p); });
      return false;
    }).finally(() => { raidInFlight.current = false; setRaidBusy(false); });
  };

  /** 도적단 퇴치 화면의 [항복](보초병이 없을 때) — 정산되면 `true`. 약탈 연출은 화면이 튼다 */
  const surrenderRaid = (): Promise<boolean> => {
    if (raidInFlight.current) return Promise.resolve(false);
    raidInFlight.current = true;
    setRaidBusy(true);
    setRaidError(null);
    return surrenderRaidOnServer().then((next) => {
      setProfileState(next);
      return true;
    }, (e: unknown) => {
      setRaidError(e instanceof RaidRequestFailed ? e.message : String(e));
      return false;
    }).finally(() => { raidInFlight.current = false; setRaidBusy(false); });
  };

  /*
   * ── 태학 연구 완료 (GDD §5.12, 2026-09-22) ─────────────────────────
   *
   * 끝나는 순간에 맞춰 한 번 더 정산한다 — 1분 시계(`GRAIN_TICK_MS`)만 믿으면 축하 팝업이
   * 최대 1분 늦는다. 정산 자체는 여전히 `syncCity()` 하나다(시각을 넣는 자리는 여기).
   */
  const research = profile?.academy?.research;
  useEffect(() => {
    if (!research) return;
    const left = profile ? researchRemainingMs(profile, Date.now()) : 0;
    const id = setTimeout(() => setProfileState((p) => (p ? syncCity(p, Date.now()) : p)), left + 300);
    return () => clearTimeout(id);
  }, [research?.startedAt, research?.tactic]);

  /*
   * ── 대장간 연구 (2026-11-23 기획자 · 2026-11-28 연구로) ─────────────────
   *
   * 태학과 같이 **끝나는 순간에 한 번 더 정산한다** — 1분 시계만 믿으면 대장간 밖에 있는 동안 완료가 최대 1분 늦게 잡혀,
   * 메인의 [병기 연구] 단추가 0:00에 멈춰 있고 대장장이도 늦게 온다. 정산은 여전히 `syncCity()` 하나다.
   * 메인에 있는 동안만 1초마다 다시 그린다(남은 시간 단추).
   */
  const forgeResearch = profile?.forge?.research;
  useEffect(() => {
    if (!forgeResearch) return;
    const left = profile ? forgeResearchRemainingMs(profile, Date.now()) : 0;
    const id = setTimeout(() => setProfileState((p) => (p ? syncCity(p, Date.now()) : p)), left + 300);
    return () => clearTimeout(id);
  }, [forgeResearch?.startedAt, forgeResearch?.level]);
  // 태학 연구도 메인에 남은 시간 단추를 띄우므로(2026-12-13 기획자) 둘 중 하나라도 있으면 1초마다 다시 그린다
  const [forgeNow, setForgeNow] = useState(() => Date.now());
  useEffect(() => {
    if ((!forgeResearch && !research) || screen.name !== 'main') return;
    setForgeNow(Date.now());
    const id = setInterval(() => setForgeNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [forgeResearch?.startedAt, research?.startedAt, screen.name]);

  /** 태학 축하를 아직 못 봤다 — 축하는 태학 안에서 뜨고(`AcademyScreen`), 그때까지 수비군 방침 알림은 기다린다 */
  const academyNotice = (profile?.academy?.notice?.length ?? 0) > 0;


  /** 편성 부대 목록 — 부대 현황 · 수비군 설정이 부대를 못 찾으면(비웠다) 이것으로 물러난다. 빈 칸은 곧장 부대원 편집으로 (2026-11-14) */
  const squadList = profile && (
    <SquadListScreen
      profile={profile}
      onBack={() => setScreen({ name: 'place', place: 'barracks' })}
      // 채운 줄 — 곧장 부대 편집으로 (2026-11-17 기획자, 그전에는 부대 현황을 거쳤다)
      onOpen={(id) => {
        const squad = squadById(profile, id);
        setScreen(squad ? { name: 'squadEdit', draft: squad, base: squad } : { name: 'squads' });
      }}
      onFill={(role) => setScreen({ name: 'squadEdit', draft: emptySquad(role), base: null })}
      // [출진하기] — 그 뒤 화면(야전 · AI 단계전)은 다음 걸음에서 만든다. 그때까지는 옛 출정하기로
      onMarch={() => setScreen({ name: 'sortie' })}
    />
  );

  const guideAt = guideScreenOf(screen);
  const goHome = useCallback(() => goMain(), [goMain]);

  return (
    <div
      id="frame"
      ref={frameRef}
      className={screen.name === 'battle' || screen.name === 'ruinsBattle' || screen.name === 'wavesBattle' || screen.name === 'arenaBattle' || screen.name === 'rallyBattle' || screen.name === 'raidBattle' || screen.name === 'tutorialBattle' || screen.name === 'defenseReplay' ? 'battle' : 'meta'}
      data-arrive={arrive ? '' : undefined}
      data-sky={sky ? '' : undefined}
      data-intro={intro ? '' : undefined}
      data-flash={flash ?? undefined}
      data-visit={sayVisitOf(screen)}
    >
      {/* 머리 줄의 우편함 · 사용 안내 — 기어 옆에 늘 떠 있다(2026-10-23 기획자). 목록 · 팝업 · 다시 듣기는 여기 한 벌이고,
          단추는 `ScreenChrome`이 문맥으로 받아 세운다(`HeadTools.tsx`). 전투 · 매칭 · 결과에서는 안 선다 */}
      <HeadToolsLayer profile={profile} onChange={setProfile} on={!!profile && !TOOLS_OFF.includes(screen.name)} refreshKey={screen.name === 'main' ? 'main' : 'away'} chapter={guideChapterOf(screen)}
        defenseOn={!DEFENSE_OFF.includes(screen.name)} onPass={() => setScreen({ name: 'pass' })} onReplay={(data, names) => setScreen((cur) => ({ name: 'defenseReplay', data, names, back: cur }))}>
      {/* 화면 머리의 [도시로] — 어느 화면이든 메인으로(`PlaceBar.tsx`) */}
      <HomeContext.Provider value={goHome}>
      {screen.name === 'title' ? (
        <TitleScreen onSignedIn={afterSignIn} />
      ) : screen.name === 'newgame' || !profile ? (
        // 계정이 없으면 어느 화면을 향했든 여기부터다 — 도시 이름이 있어야 나머지가 성립한다
        <NewGameScreen
          // 메인의 로그아웃과 같은 정리 — 세션 · 캐시를 걷고 간판으로
          onBack={() => { void whiteCut(() => { signOut(); clearCache(); setProfileState(null); setScreen({ name: 'title' }); }); }}
          onStart={(p) => { setProfile(p); playSfx('enter_city'); setScreen({ name: 'main' }); setArrive(true); }} />
      ) : screen.name === 'main' ? (
        <MainScreen
          profile={profile}
          onChange={setProfile}
          initialView={screen.view}
          lost={lost}
          // 장터는 자리 화면을 거치지 않고 곧장 장터 홈이다 (2026-09-24, pptx 76쪽 — 홈이 곧 현황판·명령판)
          onGo={(place) => enterWithIntro(place, () => setScreen(place === 'market' ? { name: 'market' } : { name: 'place', place }))}
          onBuilding={(building) => enterWithIntro(building, () => setScreen({ name: 'building', building }))}
          onRanking={() => enterWithIntro('ranking', () => setScreen({ name: 'board' }))}
          onField={(place) => enterWithIntro(place, () => setScreen({ name: 'field', place }))}
          onPass={() => setScreen({ name: 'pass' })}
          war={warDeadline !== null ? { deadline: warDeadline, onGo: () => setScreen({ name: 'place', place: 'barracks' }) } : null}
          raid={raidLive && raid ? {
            status: raid.status === 'fighting' ? 'fighting' : 'pending',
            remainingMs: raid.status === 'fighting' ? raidAbandonRemainingMs(raid, raidNow) : raidRemainingMs(profile, raid, raidNow),
            busy: raidBusy,
            // 출몰 중이면 농지로(싸우는 길은 농지의 도적단 퇴치 화면 하나다, 2026-12-10), 끊긴 판이면 곧장 재개
            onFight: raid.status === 'fighting' ? fightRaid : () => setScreen({ name: 'building', building: 'farm' }),
          } : null}
          // 태학 연구 — 연구 중이면 남은 시간, 다 됐는데 태학에서 축하를 못 봤으면 [연구 완료]. 누르면 태학으로(거기서 축하가 뜬다 — 대장간과 같은 걸음, 2026-12-13 기획자)
          academy={profile.academy?.research
            ? { status: 'crafting', remainingMs: researchRemainingMs(profile, forgeNow), onGo: () => setScreen({ name: 'building', building: 'academy' }) }
            : hasUnseenResearch(profile) ? { status: 'done', remainingMs: 0, onGo: () => setScreen({ name: 'building', building: 'academy' }) } : null}
          // 대장간 연구 — 연구 중이면 남은 시간, 다 됐는데 대장간에서 축하를 못 봤으면 [연구 완료]. 누르면 대장간으로(거기서 축하가 뜬다)
          forge={profile.forge?.research
            ? { status: 'crafting', remainingMs: forgeResearchRemainingMs(profile, forgeNow), onGo: () => setScreen({ name: 'building', building: 'forge' }) }
            : hasUnseenForged(profile) ? { status: 'done', remainingMs: 0, onGo: () => setScreen({ name: 'building', building: 'forge' }) } : null}
          onReset={() => { setProfileState(null); setScreen({ name: 'title' }); }}
          onDeleteCity={() => {
            // **실패를 무시하지 않는다** (2026-09-04). 예전에는 결과와 상관없이
            // 새 도시 화면으로 넘어갔는데, 서버 행이 남아 있으면 거기서 만든 도시가
            // **옛 계정 위에 얹힌다**(`saveProfile`이 서버 소유 필드를 지키므로
            // 건물·자재가 그대로 따라온다). 화면에는 아무 표시도 없었다.
            void deleteProfileOnServer().then((ok) => {
              if (!ok) {
                window.alert(t('main.deleteCityFailed'));
                return;
              }
              setProfileState(null);
              setScreen({ name: 'newgame' });
            });
          }}
        />
      ) : screen.name === 'place' ? (
        <PlaceScreen
          profile={profile}
          place={screen.place}
          onBack={() => goMain()}
          onChange={setProfile}
          // [출진 준비] — 그 뒤 화면은 다음 걸음에서 정한다(부대 통합 5단계). 그때까지는 부대 관리로
          onPrepare={() => setScreen({ name: 'squads' })}
          onTutorial={() => setScreen({ name: 'tutorials' })}
          onPlayTutorial={(id) => setScreen({ name: 'tutorialBattle', id })}
          // 부대 줄 — 그 칸의 부대 편집으로 곧장(빈 칸이면 새 부대). 편집을 마친 뒤 어디로 오는지는 뒷 화면을 만든 뒤 정한다
          onEditSquad={(role) => {
            const ex = squadById(profile, squadSlot(role));
            setScreen(ex ? { name: 'squadEdit', draft: ex, base: ex } : { name: 'squadEdit', draft: emptySquad(role), base: null });
          }}
          onOfficers={() => setScreen({ name: 'officers' })}
          onCity={() => setScreen({ name: 'city' })}
        />
      ) : screen.name === 'field' ? (
        <JungwonScreen key={screen.place} place={screen.place} after={screen.after} profile={profile} onChange={setProfile} onHome={() => goMain('field')}
          onRuins={(p, ai) => { setProfileState(p); setScreen({ name: 'ruinsBattle', ai }); }}
          onWaves={(p, ai) => { setProfileState(p); setScreen({ name: 'wavesBattle', ai }); }} onArena={enterArena} onRally={enterRally} />
      ) : screen.name === 'ruinsBattle' ? (
        <RuinsBattleScreen profile={profile} ai={screen.ai} onDone={(p, done) => { setProfileState(p); setScreen({ name: 'ruinsResult', done }); }} />
      ) : screen.name === 'wavesBattle' ? (
        <WavesBattleScreen profile={profile} ai={screen.ai} onDone={(p, done) => { setProfileState(p); setScreen({ name: 'wavesResult', done }); }} />
      ) : screen.name === 'wavesResult' ? (
        <WavesResultScreen profile={profile} {...screen.done} onBack={() => setScreen({ name: 'field', place: 'laststand' })} />
      ) : screen.name === 'arenaBattle' ? (
        <ArenaBattleScreen profile={profile} link={screen.link} onDone={(p, done) => { clearArenaResume(); setProfileState(p); setScreen({ name: 'arenaResult', done }); }} />
      ) : screen.name === 'rallyBattle' ? (
        <RallyBattleScreen profile={profile} link={screen.link} onDone={(p, done) => {
          clearRallyResume();
          setProfileState(p);
          // 스스로 나온 사람에게는 결과가 없다 — 나가기 물음이 이미 다 말했다
          setScreen(done ? { name: 'rallyResult', done } : { name: 'field', place: 'rally' });
        }} />
      ) : screen.name === 'rallyResult' ? (
        <RallyResultScreen {...screen.done} onBack={() => setScreen({ name: 'field', place: 'rally' })} />
      ) : screen.name === 'arenaResult' ? (
        <ArenaResultScreen {...screen.done} onBack={() => setScreen({ name: 'field', place: 'arena' })} />
      ) : screen.name === 'ruinsResult' ? (
        <RuinsResultScreen profile={profile} {...screen.done} onBack={() => setScreen({ name: 'field', place: 'ruins', ...(screen.done.report ? { after: screen.done.report.won ? 'won' as const : 'lost' as const } : {}) })} />
      ) : screen.name === 'building' ? (
        <BuildingScreen
          profile={profile}
          building={screen.building}
          onBack={() => goMain('ext')}
          onChange={setProfile}
          onRaid={() => { setRaidError(null); setScreen({ name: 'raidPrep' }); }}
        />
      ) : screen.name === 'raidPrep' ? (
        <RaidPrepScreen
          profile={profile}
          onChange={setProfile}
          busy={raidBusy}
          error={raidError}
          onBack={() => { setRaidError(null); setScreen({ name: 'building', building: 'farm' }); }}
          onHome={() => { setRaidError(null); goMain('ext'); }}
          onDirect={fightRaid}
          onAuto={autoRaid}
          onSurrender={surrenderRaid}
        />
      ) : screen.name === 'market' ? (
        <MarketScreen
          profile={profile}
          charge={screen.charge === true}
          onBack={() => (screen.charge ? setScreen({ name: 'pass', buy: true }) : goMain())}
          onChange={setProfile}
        />
      ) : screen.name === 'pass' ? (
        <PassScreen
          profile={profile}
          buying={screen.buy === true}
          onCharge={() => setScreen({ name: 'market', charge: true })}
          onBack={() => setScreen({ name: 'main' })}
          onChange={setProfile}
        />
      ) : screen.name === 'city' ? (
        <CityScreen
          profile={profile}
          onBack={() => setScreen({ name: 'place', place: 'palace' })}
          onChange={setProfile}
        />
      ) : screen.name === 'board' ? (
        <BoardScreen
          profile={profile}
          onBack={() => goMain()}
          onRanking={() => setScreen({ name: 'ranking', from: 'main' })}
          onCollection={() => setScreen({ name: 'collection' })}
        />
      ) : screen.name === 'collection' ? (
        <CollectionScreen
          profile={profile}
          onBack={() => setScreen({ name: 'board' })}
          onChange={setProfile}
        />
      ) : screen.name === 'ranking' ? (
        <RankingScreen
          profile={profile}
          from={screen.from}
          onBack={() => setScreen(screen.from === 'main' ? { name: 'board' } : { name: 'city' })}
        />
      ) : screen.name === 'officers' ? (
        <OfficerListScreen
          profile={profile}
          {...(screen.officer ? { openOfficer: screen.officer } : {})}
          onBack={() => setScreen({ name: 'place', place: 'palace' })}
          onChange={setProfile}
        />
      ) : screen.name === 'squads' ? (
        squadList
      ) : screen.name === 'garrisonPolicy' ? (
        (() => {
          // 부대 현황과 같은 결 — id로 들고 와 매번 다시 찾는다. 없어졌거나 수비군이 아니게 됐으면 목록으로
          const squad = squadById(profile, screen.id);
          if (!squad) return squadList;
          return (
            <GarrisonPolicyScreen
              key={squad.id}
              profile={profile}
              squad={squad}
              onBack={() => setScreen({ name: 'squads' })}
              onChange={setProfile}
            />
          );
        })()
      ) : screen.name === 'squadEdit' ? (
        <SquadMembersScreen
          // 새 부대와 고치는 부대가 같은 컴포넌트라 **id로 갈라 다시 세운다** —
          // 안 가르면 한쪽의 고르던 상태가 다른 쪽으로 새어 든다
          key={screen.draft.id}
          profile={profile}
          draft={screen.draft}
          base={screen.base}
          onChange={setProfile}
          onBack={() => setScreen({ name: 'squads' })}
          // [부대 저장] — 초안을 **지금** 계정에 얹어 한 번에 저장하고 목록으로 (2026-11-17 기획자). 다른 부대 · 농지에 섰던 장수는
          // 규칙(`saveSquadSlot`)이 거기서 뺀다 — 확인은 장수를 고를 때 「소속 변경」으로 이미 받았다(2026-12-09 저장 때 다시 묻던 창 걷음).
          // 만든 시각은 화면이 넣는다(meta는 시계를 안 읽는다)
          onSave={(apply) => {
            setProfile(apply(profile, Date.now()));
            setScreen({ name: 'squads' });
          }}
        />
      ) : screen.name === 'sortie' ? (
        <SortieScreen
          profile={profile}
          onBack={() => setScreen({ name: 'place', place: 'barracks' })}
          // 머리 판의 공격대 줄 — 병영 메인과 같이 그 칸의 편집으로(덜 찬 공격대면 그것을 이어서)
          onEditSquad={(role) => {
            const ex = squadById(profile, squadSlot(role));
            setScreen(ex ? { name: 'squadEdit', draft: ex, base: ex } : { name: 'squadEdit', draft: emptySquad(role), base: null });
          }}
          // AI 챌린지의 상대를 서버가 굳혔다 — 받은 계정이 정본(`PUT`으로 되올리지 않는다)
          onProfile={setProfileState}
          onChange={setProfile}
          onReady={(spent, opponent, ai, squad) => {
            // 서버가 시작을 굳힌 판(공성전 · AI 챌린지) — 받은 계정이 정본이다
            setProfileState(spent);
            setScreen({ name: 'battle', picks: squad.picks, seed: ai.seed, squad, opponent, online: null, ai });
          }}
          onWar={enterWar}
        />
      ) : screen.name === 'battle' ? (
        <BattleScreen
          profile={profile}
          picks={screen.picks}
          seed={screen.seed}
          squad={screen.squad}
          opponent={screen.opponent}
          online={screen.online}
          ai={screen.ai ?? null}
          onDone={(result) => { clearOnlineResume(); if (result.screen.result === 'lose' && !result.screen.voided) setLost(true); setProfile(result.profile); setScreen({ name: 'result', ...result.screen, passPoints: passGain(profile, result.profile) }); }}
        />
      ) : screen.name === 'tutorials' ? (
        <TutorialListScreen
          profile={profile}
          onBack={() => setScreen({ name: 'place', place: 'barracks' })}
          onPlay={(id) => setScreen({ name: 'tutorialBattle', id })}
        />
      ) : screen.name === 'tutorialBattle' ? (
        <TutorialBattleScreen
          // 같은 판을 다시 열면 새로 띄운다 — 기본 1 → 2로 바로 넘어가지 않고 목록으로 돌아온다
          key={screen.id}
          id={screen.id}
          cityLevel={profile.cityLevel}
          // 서버가 완료를 적은 계정이다 — `PUT`으로 되올릴 까닭이 없다
          onDone={(done) => { setProfileState(done.profile); setScreen({ name: 'tutorialResult', id: screen.id, rewards: done.rewards }); }}
          onExit={() => setScreen({ name: 'tutorials' })}
        />
      ) : screen.name === 'tutorialResult' ? (
        <TutorialResultScreen id={screen.id} rewards={screen.rewards} onBack={() => setScreen({ name: 'tutorials' })} />
      ) : screen.name === 'defenseReplay' ? (
        <DefenseReplayScreen key={screen.data.id} data={screen.data} names={screen.names} onBack={() => setScreen(screen.back)} />
      ) : screen.name === 'raidBattle' ? (
        <RaidBattleScreen
          profile={profile}
          // 서버가 정산한 계정이다 — `PUT`으로 되올릴 까닭이 없다
          onDone={(done) => { setProfileState(done.profile); setScreen({ name: 'raidResult', banditsLeft: done.banditsLeft, outcomeKind: done.outcomeKind, error: done.error, passPoints: passGain(profile, done.profile) }); }}
        />
      ) : screen.name === 'raidResult' ? (
        <RaidResultScreen
          profile={profile}
          banditsLeft={screen.banditsLeft}
          outcomeKind={screen.outcomeKind}
          error={screen.error}
          passPoints={screen.passPoints}
          onFarm={() => setScreen({ name: 'building', building: 'farm' })}
        />
      ) : (
        <ResultScreen
          profile={profile}
          size={screen.size}
          result={screen.result}
          outcome={screen.outcome}
          outcomeKind={screen.outcomeKind}
          rewards={screen.rewards}
          record={screen.record}
          voided={screen.voided}
          passPoints={screen.passPoints ?? 0}
          onHome={() => setScreen({ name: 'main' })}
        />
      )}
      </HomeContext.Provider>
      </HeadToolsLayer>

      {/* 대장간 완성 부름 — 어느 화면에서든(전투 · 매칭 · 결과 · 대장간 안은 빼고) 대장장이가 아래에서 한 번 부른다 (2026-11-23 기획자) */}
      {profile && !TOOLS_OFF.includes(screen.name) && !(screen.name === 'building' && screen.building === 'forge') && (
        <ForgeCall profile={profile} />
      )}
      {/* 태학 완성 부름 — 같은 자리에서 학사가(태학 안은 빼고). 축하는 태학에 들어가야 뜬다 (2026-12-13 기획자) */}
      {profile && !TOOLS_OFF.includes(screen.name) && !(screen.name === 'building' && screen.building === 'academy') && (
        <AcademyCall profile={profile} />
      )}
      {/* 치료 완료 — 같은 자리에서 의원이, 치료가 끝나는 순간 한 번 (2026-12-14 기획자) */}
      {profile && !TOOLS_OFF.includes(screen.name) && <HealCall profile={profile} />}

      {/* 아이콘 말풍선 — 누르면 그 아이콘의 이름이 2초 뜬다(휴대폰엔 마우스 올리기가 없다, 2026-11-23 기획자) */}
      <TapTip />

      {/* 안내 내관 — 메인 밖의 화면들(1차 묶음, 2026-10-22). 메인은 `MainScreen`이 직접 세운다(성 안 · 산 너머 · 다시 듣기) */}
      {profile && guideAt && (
        <ScreenGuide
          profile={profile}
          onChange={setProfile}
          pending={pendingGuide(profile, guideAt.screen, guideAt.ctx)}
          cue={guideCue(profile, guideAt.screen)}
          screenKey={guideAt.key}
        />
      )}

      {raidAlert && profile && !NO_ALERT.includes(screen.name) && (
        <RaidAlert
          kind={raidAlert}
          profile={profile}
          nowMs={raidNow}
          onToFarm={() => { closeRaidAlert(); setScreen({ name: 'building', building: 'farm' }); }}
          onClose={closeRaidAlert}
        />
      )}

      {/* 수비군 방침에 새 책략(GDD §8.8 단계 6) — 다른 알림이 없을 때만, 방침 화면에서는 안 띄운다 */}
      {profile && !raidAlert && !academyNotice && !NO_ALERT.includes(screen.name) && screen.name !== 'garrisonPolicy' && (
        <PolicyNotice
          profile={profile}
          onGo={(next, id) => { setProfile(next); setScreen({ name: 'garrisonPolicy', id }); }}
          onClose={setProfile}
        />
      )}

      {/* 끊긴 AI 대전이 60분을 넘겨 패배로 정산됐다 (2026-10-15) — 제목 · 단추 · 판(`.rejoin-box`)은 온라인의 「재입장 시간초과」와 같다 */}
      {aiAbandoned !== null && (
        <div className="modal-back" data-modal="aiAbandoned">
          <div className="modal frg-confirm rejoin-box">
            <p className="modal-ttl">{t(profile?.aiBattle?.waves ? 'waves.abandoned.title' : 'online.aiAbandoned.title')}</p>
            <p className="frg-confirm-body">{t(profile?.aiBattle?.waves ? 'waves.abandoned.body' : 'online.aiAbandoned.body')}</p>
            <div className="frg-confirm-acts">
              <button className="btn primary wide" data-action="aiAbandonedOk" onClick={ackAiAbandoned}>
                {t('online.rejoinFailed.ok')}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* 끊긴 AI 대전이 점검 · 서버 문제로 무효가 됐다 (2026-12-18) — 같은 판(`.rejoin-box`) */}
      {aiVoided !== null && (
        <div className="modal-back" data-modal="aiVoided" data-cut={aiVoided.crash ? 'crash' : 'maintenance'}>
          <div className="modal frg-confirm rejoin-box">
            <p className="modal-ttl">{t(aiVoided.crash ? 'crash.aiVoided.title' : 'maint.aiVoided.title')}</p>
            <p className="frg-confirm-body">{t(profile?.aiBattle?.waves ? 'waves.voided.body' : aiVoided.crash ? 'crash.aiVoided.body' : 'maint.aiVoided.body')}</p>
            <div className="frg-confirm-acts">
              <button className="btn primary wide" data-action="aiVoidedOk" onClick={ackAiVoided}>
                {t('online.rejoinFailed.ok')}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* 끊긴 온라인 대전 — 다시 붙는 중 · 못 붙었다 (2026-10-15) */}
      <BusyVeil busy={rejoin === 'busy' || aiRejoin} scene="rejoin" />
      {/* 받은 선전포고 — 병영이면 판, 그 밖이면 무관이 한 번 부른다(메인에는 스티커), 전투 화면에서는 아무것도 (2026-12-08 기획자) */}
      {profile && incomingWar && (
        <WarInbox
          key={incomingWar.id} initial={incomingWar} profile={profile} onChange={setProfile}
          at={busyNow ? 'battle' : screen.name === 'place' && screen.place === 'barracks' ? 'barracks' : 'elsewhere'}
          onBattle={enterWar} onClose={() => { setIncomingWar(null); setWarDeadline(null); }} onDeadline={setWarDeadline}
        />
      )}
      {rejoin === 'failed' && (
        <div className="modal-back" data-modal="rejoinFailed">
          <div className="modal frg-confirm rejoin-box">
            <p className="modal-ttl">{t('online.rejoinFailed.title')}</p>
            <p className="frg-confirm-body">{t('online.rejoinFailed.body')}</p>
            <div className="frg-confirm-acts">
              <button className="btn primary wide" data-action="rejoinOk" onClick={() => setRejoin(null)}>
                {t('online.rejoinFailed.ok')}
              </button>
            </div>
          </div>
        </div>
      )}

      {sky && (
        <EnterSky
          band={sky.band}
          from={openBackdrop(sky.band)}
          to={sky.to}
          // 입장음 `intro_city`는 두 번 — 하늘로 치솟을 때 · 도착지로 떨어질 때 (2026-12-11 기획자, 옛 `enter_city`는 내려앉은 뒤 한 번이었다)
          onRise={() => playSfx('intro_city')}
          onFall={() => playSfx('intro_city')}
          onCovered={() => skyCovered.current?.()}
          onDone={() => setSky(null)}
        />
      )}
      {intro && <EnterIntro frames={intro.frames} dark={intro.dark} back={intro.back} onStart={() => { if (!intro.back) playIntroSfx(intro.id); }} onCovered={intro.go} onDone={() => setIntro(null)} />}
      {/* 붐빔 — 6초 서 있다 물러난다. 서 있는 동안 또 돌려보내지면 그대로 서 있는다 */}
      <Say text={busySaid > 0 ? t(`say.busy.${busySpeakerOf(screen)}`) : null} who={busySpeakerOf(screen)} name="serverBusy" code="server.busy" repeat />
      {/* 입장 대기열 (2026-12-18 기획자) — 다 찼을 때 간판 위에(판 안에서 자리를 잃었으면 그 화면 위에) */}
      {entryWait && (
        <div className="modal-back" data-modal="entryQueue">
          <div className="modal frg-confirm rejoin-box entry-queue">
            <p className="modal-ttl">{t('entry.full')}</p>
            <p className="entry-queue-pos" data-field="entryPosition" data-position={entryWait.position ?? ''}>
              {entryWait.position === null ? t('entry.waiting') : t('entry.position', { n: entryWait.position })}
            </p>
            <p className="frg-confirm-body">{t('entry.note')}</p>
            <div className="frg-confirm-acts">
              <button className="btn primary wide" data-action="entryLeave" onClick={() => entryStop.current?.()}>{t('entry.leave')}</button>
            </div>
          </div>
        </div>
      )}
      {/* 약관 동의 (2027-01-02) — 계정을 지웠으면 `eraseAccount()`가 이미 세션을 걷었으니 처음 화면부터 다시 연다 */}
      {joinAsk && <JoinConsentModal onAgree={() => joinAsk.done(true)} onLeave={() => joinAsk.done(false)} onDeleted={() => window.location.reload()} />}
      {/* 다가오는 점검 — 화면 위 띠(누르면 걷히지 않는다 · 판을 가리지 않게 얇게) */}
      {maintPlan && (maintPhase === 'notice' || maintPhase === 'soon') && (
        <div className="mnt-bar" data-field="maintenance" data-phase={maintPhase}>
          {t(maintPhase === 'soon' ? 'maint.bar.soon' : 'maint.bar.notice', { at: clockText(maintPlan.startAt), until: clockText(maintPlan.endAt) })}
        </div>
      )}
      {/* 점검 중 — 서버에 묻지 않고 적어 둔 시각으로 덮는다 */}
      {maintPlan && maintPhase === 'during' && (
        <div className="modal-back" data-modal="maintenance">
          <div className="modal frg-confirm rejoin-box">
            <p className="modal-ttl">{t('maint.during.title')}</p>
            <p className="frg-confirm-body" data-field="maintenanceUntil">{t('maint.during.until', { until: clockText(maintPlan.endAt) })}</p>
            <p className="frg-confirm-body">{t('maint.during.note')}</p>
            <div className="frg-confirm-acts">
              <button className="btn primary wide" data-action="maintenanceRetry" onClick={() => window.location.reload()}>
                {t('maint.during.retry')}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* 정지된 계정 — 맨 위에 선다(하늘 층 · 다른 알림 위) */}
      {ban && (
        <div className="modal-back" data-modal="accountBanned">
          <div className="modal frg-confirm">
            <p className="modal-ttl">{t('ban.title')}</p>
            <p className="frg-confirm-body" data-field="banTerm">{banTermText(ban)}</p>
            {ban.reason && <p className="frg-confirm-body" data-field="banReason">{t('ban.reason', { reason: ban.reason })}</p>}
            <div className="frg-confirm-acts">
              <button className="btn primary wide" data-action="banOk" onClick={ackBan}>{t('ban.ok')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** 정지 안내의 기간 줄 — 풀리는 시각 · 영구 · 모름(로그인 · 대기열에서 막혀 기간을 못 받은 경우) */
function banTermText(n: BanNotice): string {
  const term = banTerm(n, Date.now());
  if (term.kind === 'forever') return t('ban.forever');
  if (term.kind === 'until') return t('ban.until', { at: term.at });
  return t('ban.unknown');
}
