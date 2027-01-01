/**
 * 전투 씬 — 보드 · 유닛 타일 · 입력 (GDD §3.10)
 *
 * 2차 범위: 보드 + 초상화 타일 + HP/MP/WT 바 + 배지 4종 + 이동/공격/조준 하이라이트.
 * 위 칸은 `ui/orderPanel.ts` · `ui/gameInfo.ts`, 아래 칸의 명령 흐름은 `ui/commandFlow.ts`(그리기는 판 위 돌림판 `commandWheel` · `contextPanel`)가 맡는다.
 *
 * 이 씬은 **판정을 하지 않는다.** 클릭을 `Intent`로 바꿔 `Playback`에 넘길 뿐이고,
 * 무엇이 가능한지는 전부 룰 엔진에게 묻는다(`legalMovesFor` / `legalTargetsFor`).
 * 서버 권위 구조를 클라이언트에서도 그대로 지키기 위함이다.
 */

import Phaser from 'phaser';
import { VISUAL_EFFECTS, collectionById, combatantById } from '@samchess/data';
import {
  STATUS_META, SIDES, attackCellsOf, deployCellsFor, supplyDepotOf, deployLimitMs, firedCollections, forecastAttack, legalMovesFor, legalTargetsFor, playedBy, skippedScoutLimitMs,
} from '@samchess/rules';
import { tickKind } from './tickKind.ts';
import type { TickKind } from './tickKind.ts';
import type { BattleEvent, BattleState, Intent, Side, TacticId, UnitId, UnitState, Vec2 } from '@samchess/rules';
import type { TutorialSpot } from '@samchess/meta';
import {
  BADGE, BAR_H, BAR_LEFT, BAR_PITCH, BAR_TOP, BAR_W,
  CELL_H, CELL_W, COLOR, LABEL, boardDims, boardFlipFor, cellAt, cellCenter, cellCorner, screenDir, viewCell,
} from './layout.ts';
import type { BoardDims } from './layout.ts';
import { Playback } from './playback.ts';
import type { RoomClose } from './transport.ts';
import type { StillFrame } from './replayTransport.ts';
import { FRAME_H, FRAME_SIZE, FRAME_W, POSE, PoseDirector, type GlintKind, type SoundCue } from './poses.ts';
import { CameraRig, FOCUS_CELLS, GUIDE_FOLLOW_PER_SEC, SCALE_FIT, SCALE_FOCUS, viewOf, type CameraCue, type View } from './camera.ts';
import {
  PendingRings, RING_FRAME_MS, RING_FRAMES, ringAt, ringFrame, ringOf, ringUrl, ringsOn, counterOn,
} from './visualEffect.ts';
import {
  FORT_ART, SUPPLY_ART, SUPPLY_BASE_ALPHA, SUPPLY_SIZE, TERRAIN_ALPHA, TERRAIN_ART, TERRAIN_SIZE,
  isFortArt, terrainArt, terrainUrl,
} from './terrain.ts';
import { CommandFlow, type BoardMode, type CommandLimit, type Hint } from '../ui/commandFlow.ts';
import { ContextPanel } from '../ui/contextPanel.ts';
import { DuelLayer } from '../ui/duelLayer.ts';
import { DiceFx, type DiceGroup } from '../ui/diceFx.ts';
import { CollectionFx, type DeckCard } from '../ui/collectionFx.ts';
import { configureCollectionBadge } from '../ui/collectionBadge.ts';
import { collectionTitle, effectLine } from '../screens/collectionText.ts';
import { OrderPanel } from '../ui/orderPanel.ts';
import { InfoBar } from '../ui/infoBar.ts';
import { CommandWheel } from '../ui/commandWheel.ts';
import { MiniMap } from '../ui/miniMap.ts';
import { RaceTrack } from '../ui/raceTrack.ts';
import { BoardSp } from '../ui/boardSp.ts';
import { TurnLine } from '../ui/turnLine.ts';
import { UnitPopup, type PopupSide } from '../ui/unitPopup.ts';
import { SkillPanel } from '../ui/skillPanel.ts';
import { SystemLog } from '../ui/systemLog.ts';
import { SkillFx } from '../ui/skillFx.ts';
import { StatusPopup } from '../ui/statusPopup.ts';
import { isPrepPhase, PrepPanel } from '../ui/deployPanel.ts';
import { FocusToggle } from '../ui/focusToggle.ts';
import { configureOfficerCard } from '../ui/officerCard.ts';
import { describeEvents } from '../ui/eventText.ts';
import { BOARD_MAP_URL, RAID_MAP_URL, animSheetUrl, hasArt } from '../ui/art.ts';
import { holdBgm, playBgm, trackForPhase } from '../audio/bgm.ts';
import type { BattleTheme } from '../audio/bgm.ts';
import { playSfx } from '../audio/sfx.ts';
import { attackSfxFor, attackSfxFrom } from '../audio/attackSfx.ts';
import { playSkillVoice } from '../audio/skillVoice.ts';
import { playTurnVoice } from '../audio/turnVoice.ts';
import { skillById } from '@samchess/data';
import { pickOfficerName, pickSkillName, pickSkillText } from '../i18n/story.ts';
import { t } from '../i18n/index.ts';
import { armyName } from '../i18n/engineLabel.ts';

/** 판 전체를 보는 큐. 「100% 확대 비율」의 기본 상태다 (pptx 28쪽) */
const FIT_CUE: CameraCue = { from: 0, scale: SCALE_FIT, cell: null };
/** 말풍선 「적이 없군.」이 떠 있는 시간 — 튀며 뜨기 0.35초 · 1초 · 흐려지기 0.4초(CSS `nofoe`와 같은 값) */
const NO_FOE_MS = 1750;
/** 조준 후보의 네온 — 번지는 폭(그림 px) · 가장 셀 때의 세기 */
const NEON_PAD = 14;
const NEON_STRENGTH = 7;
/** 자동 포커싱의 평상 자리 — 그 칸을 가운데에 두고 가로 · 세로 8칸 (전투 화면 개편 2 · 4차, 2026-12-02 기획자) */
const near = (cell: { x: number; y: number }): CameraCue => ({ from: 0, scale: SCALE_FOCUS, cell, cells: FOCUS_CELLS });
/**
 * 장수 팝업이 열려 있을 때 카메라를 오른쪽으로 비켜 세우는 양 (6단계 확정 2) — 그 장수가 화면 왼쪽 1/4 자리,
 * 곧 **왼쪽 가운데**에 온다. 팝업은 판 오른쪽 가운데에 선다.
 */
const POPUP_LEAN = 0.25;

/**
 * 이만큼 끌어야 「화면을 직접 옮긴다」로 친다.
 *
 * 클릭 한 번에도 손은 1~2px 흔들린다. 문턱이 없으면 그 흔들림이 자동 카메라를 꺼 버린다.
 */
const DRAG_THRESHOLD_PX = 8;
/** 시간이 깎는 HP의 아이콘 텍스처 (`tickPopup`) — `assets/icons/ui/stat/ic_stat_instakill` → `public/icons/stat/stat-instakill.png` */
const TICK_HURT_KEY = 'tick:hurt';
/** 철조망 띠의 높이 — 칸 높이의 몫(`drawWire`) */
const WIRE_H = 0.8;
/** 시간이 깎거나 채우는 HP를 띄우는 시간 (2026-11-09 기획자 — 「1초간」) */
const TICK_POPUP_MS = 1000;
/** 한 장수에게 한 통에 여러 번 닿으면(긴 시간 경과) 이만큼씩 늦춰 겹치지 않게 */
const TICK_POPUP_STAGGER_MS = 350;
/** 그 숫자가 화면에서 이보다 작아지지 않는다(px) — 판 전체를 비출 때 월드 30px은 8px로 줄어 안 읽혔다 */
const TICK_TEXT_SCREEN_PX = 20;
/** 튜토리얼에서 적 차례 앞에 자동 포커싱을 되돌릴 때, 단추가 ON으로 바뀐 것을 볼 만큼 판을 세우는 최소 시간 (`refocusForEnemy`) */
const REFOCUS_MIN_MS = 600;
/** 그동안 프레임마다 거는 멈춤 — 짧게 걸어, 카메라가 닿은 뒤 남는 기다림이 한 프레임 남짓이게 한다 */
const REFOCUS_HOLD_MS = 50;

/**
 * 지속형 시각 효과 링의 지름 (px, 월드 좌표).
 *
 * 칸이 96×120이고 캐릭터는 110²로 그려진다. 링을 캐릭터보다 조금 크게 잡아야
 * 도넛 구멍에 캐릭터가 들어앉은 것처럼 보인다 — 같으면 테두리가 몸에 겹친다.
 */
const RING_SIZE = 124;

/**
 * 판 위 장수 그림(액션 시트)의 크기 — 아래 정사각(`FRAME_SIZE`)이 칸 높이 − 10에 그려지던 것을 **발 자리를 축으로** 키운다
 * (2026-12-15 기획자 — 칸 안에 다 넣으려 하지 말고 머리 끝이 칸 윗선에 닿거나 살짝 넘어도 된다). 발은 그 정사각의 95%
 * (`tools/build_anim_frames.py`의 `FOOT`)라 원점을 발에 두고 옛 발 자리(`STAND_FOOT_DY`)에 세운다 — 커져도 서 있는 자리는 그대로다.
 */
const STAND_ART_SCALE = 1.18;
const STAND_SQ = (CELL_H - 10) * STAND_ART_SCALE;
const STAND_ORIGIN_Y = (FRAME_H - FRAME_SIZE * 0.05) / FRAME_H;
/** 칸 가운데에서 발까지 — 옛 그림(배율 1)의 발 자리 */
const STAND_FOOT_DY = (CELL_H - 10) * 0.45;
function standArt(sprite: Phaser.GameObjects.Sprite): Phaser.GameObjects.Sprite {
  return sprite.setOrigin(0.5, STAND_ORIGIN_Y).setDisplaySize(STAND_SQ * FRAME_W / FRAME_SIZE, STAND_SQ * FRAME_H / FRAME_SIZE);
}
/**
 * 링이 살아 움직인다 (2026-10-09 기획자 지정) — 천천히 돌면서, 조금 줄었다가 돌아오고, 살짝 흐려졌다가 돌아온다.
 * 숨 한 번의 길이와 그 깊이. 링 스왑(3초 유지 + 1초 페이드)의 불투명도 위에 곱해 얹는다.
 */
const RING_SPIN_MS = 9000;
const RING_BREATH_MS = 2400;
const RING_BREATH_SCALE = 0.1;
const RING_BREATH_FADE = 0.35;

/**
 * **차례 표지** (2026-10-12 기획자 지정) — 차례가 온 내 장수의 머리 위에서 단검이 아래를 가리킨 채 **팽이처럼 돌며** 통통 튄다.
 * 장수 그림을 눌렀다 펴 「끄덕이게」 해 봤는데 픽셀 그림이 찌그러져 싸 보였다 — 움직임은 표지가 맡고 그림은 그대로 둔다.
 * 그림은 `assets/icons/ui/battle_myturn.jpg`(Gemini, 넷 중 첫째)를 `build_ui.py`가 `ui/turn/*.png`로 구운 것이다 — 바꾸려면 이 경로 하나다.
 * **도는 데 중간 그림이 없다** — 가로 폭을 `cos`로 줄였다 늘이고 음수 쪽은 좌우를 뒤집는다. 옆으로 선 순간을 어둡게 해 두께를 흉내 낸다.
 */
const TURN_MARKER_URL = 'ui/turn/dagger.png';
/** 곽가 「유언계책」의 표식 — 그 상태 엠블럼(`build_ui.py`가 `magic_skill_pos`에서 자른다). 못 받으면 표식이 안 뜬다 */
const DEATH_MARK_URL = 'ui/emblems/deathCurse.png';
const DEATH_MARK_SIZE = 40;
/** 표지 크기(월드 px, 칸 120). 그림이 정사각 128 안에 세로로 꽉 찬 단검이다 */
const TURN_MARKER_SIZE = 60;
/**
 * 도는 축 — 그림 폭 대비 **칼날 중심선**의 위치. 술이 왼쪽으로 늘어져 칼날은 그림 칸 한가운데(0.5)보다 오른쪽에 있다
 * (`ui/turn/dagger.png` 128px에서 칼날 중심선이 위에서 끝까지 x = 72). 한가운데로 돌리면 축이 칼날 밖이라 종이처럼 펄럭였다.
 * 그림을 바꾸면 이 값도 다시 잰다.
 */
const TURN_MARKER_AXIS = 72 / 128;
/** 한 바퀴 도는 시간 */
const TURN_MARKER_SPIN_MS = 1600;
/** 옆으로 선 순간의 밝기(0~1) — 1이면 납작한 종이처럼 보인다 */
const TURN_MARKER_EDGE_SHADE = 0.55;
/** 한 번 튀는 데 걸리는 시간과 높이 */
const TURN_MARKER_BOUNCE_MS = 900;
const TURN_MARKER_BOUNCE = 6;

/**
 * 격자선의 **화면** 굵기(px). 월드가 아니라 화면 기준이라 배율이 바뀌면 다시 긋는다
 * (`syncScreenScale`). 판 전체를 보는 배율에서도 칸을 셀 수 있어야 하는 값이다.
 */
const GRID_PX = 1.1;

/** 유닛 하나의 화면 표현 — 링 + 초상화 + 테두리 + 상단 바 3종 + 배지 4종 */
interface UnitView {
  container: Phaser.GameObjects.Container;
  /**
   * 지속형 시각 효과 (2026-08-13). **컨테이너의 첫째 자식**이라 캐릭터 뒤에 깔린다 —
   * 기획자 지시가 「오라 이미지 위에 캐릭터 이미지가 덮는 식」이다.
   * 컨테이너 안에 두는 이유는 이동 연출 때 캐릭터와 **같이 움직여야** 하기 때문이다.
   */
  ring: Phaser.GameObjects.Image;
  /** 액션 시트의 한 칸. 칸 번호는 `poses.ts`의 `POSE` */
  portrait: Phaser.GameObjects.Sprite;
  /** **차례인 기물에게만** 보인다 — 아군 초록 · 적군 빨강 (2026-08-13) */
  border: Phaser.GameObjects.Rectangle;
  /** 판 위에 남은 유일한 게이지. MP·WT는 카드와 상태 팝업이 맡는다 */
  hpBar: Phaser.GameObjects.Rectangle;
  /** 좌상 — 고유기술 상태 · 우상/우하 — 버프/디버프 점 */
  skillBadge: Phaser.GameObjects.Arc;
  /** 동그라미 자리의 숫자 알약 — 「세는」 상태가 있을 때만 (`counterOn`) */
  counterPill: Phaser.GameObjects.Graphics;
  counterText: Phaser.GameObjects.Text;
  dots: Phaser.GameObjects.Graphics;
  /**
   * 곽가 「유언계책」의 표식 — 머리 위 가운데의 엠블럼 (2026-10-26). 곽가 자신의 상태 칸에 뜨는 것과 **같은 그림**
   * (`ui/emblems/deathCurse.png`)이라 둘이 짝으로 읽힌다 — 글자 띠(「유언」)는 언어마다 폭이 달라져 그림으로 갈았다(기획자).
   * 표식은 곽가 편의 전선에만 실려 오므로(`toWire`가 뗀다) 화면은 「있으면 그린다」뿐이다.
   */
  markTag: Phaser.GameObjects.Image;
}

/** `?dice=1` — 동점이 없어도 주사위를 굴려 본다(눈 확인용) */
const diceForced = (): boolean => new URLSearchParams(location.search).get('dice') === '1';

/** 반짝일 것이 없다 — 매 프레임 새 Set을 만들지 않게 */
const NO_UNITS: ReadonlySet<UnitId> = new Set();

export class BattleScene extends Phaser.Scene {
  private playback!: Playback;
  /** 화면이 그리고 있는 상태. Playback이 갱신해 준다. */
  private state!: BattleState;
  private views = new Map<UnitId, UnitView>();
  /** 액션 칸 연출. 이벤트를 읽어 「누가 몇 ms 동안 어떤 칸을」을 정한다 */
  private poses = new PoseDirector();
  /** 배지가 마지막으로 센 값 — 스모크 테스트가 엔진 상태와 대조한다 */
  private badgeCounts = new Map<UnitId, { grade: string; buffs: number; debuffs: number }>();
  /** 칸을 채우는 하이라이트. 유닛(depth 10) **아래**에 깔린다 */
  private hints!: Phaser.GameObjects.Graphics;
  /**
   * 지형 그림 — **칸**이 키다(`"x,y"`). 유닛과 함께 움직이는 링(`UnitView.ring`)과
   * 달리 판에 붙박이라 유닛 컨테이너 밖에 둔다.
   *
   * 깊이는 판(0)과 하이라이트(5) **사이**다 — 이동 후보를 칠하면 지형 위에 얹혀야
   * 「저 칸에 갈 수 있다」가 보이고, 유닛(10)은 그 위에 서 있어야 한다.
   */
  private readonly terrainViews = new Map<string, Phaser.GameObjects.Image>();
  /**
   * 칸 테두리. 유닛 **위**(depth 15)에 그린다.
   *
   * 채우기만 쓰면 유닛이 서 있는 칸은 초상화가 그대로 덮어 하이라이트가 사라진다 —
   * 그런데 공격 대상과 책략 조준 후보는 **정확히 유닛이 서 있는 칸**이다.
   * 그래서 테두리는 위층에 따로 그린다.
   */
  private marks!: Phaser.GameObjects.Graphics;
  /** 차례 표지(`TURN_MARKER_URL` 위 주석). 그림이 없으면 `null` */
  private turnMarker: Phaser.GameObjects.Image | null = null;
  /** 조준 중 대상 칸에 얹는 크리티컬 확률 글자. 다시 그릴 때마다 통째로 버린다 */
  private readonly odds: Phaser.GameObjects.Text[] = [];
  /** 좌표 눈금 — 첫 행의 `A`~`Y`와 첫 열의 `1`~`20` */
  private labels: Phaser.GameObjects.Text[] = [];
  private selected: UnitId | null = null;
  /** 장수 팝업을 판 한가운데에 — 배치 화면의 고유기술 패널에서 열었다 (100쪽 4) */
  private popupCenter = false;
  /** 상단 HUD 한 줄. Phaser 텍스트로 두면 카메라 줌에 함께 확대·축소돼 읽기 어렵다. */
  /** 순서 판 — 위 칸 왼쪽 (pptx 90·92쪽) */
  private order!: OrderPanel;
  /** 게임 정보 — 위 칸 오른쪽 (pptx 93쪽). 옛 상단 HUD를 갈음한다 */
  private info!: InfoBar;
  private race!: RaceTrack;
  private wheel!: CommandWheel;
  private minimap!: MiniMap;
  private boardSp!: BoardSp;
  private turnLine!: TurnLine;
  /** 명령 흐름 — 「명령 → 조준 → 확인 → 제출」 (전투 UI 개편 4단계). 그리기는 아래 두 판이 한다 */
  private readonly flow = new CommandFlow();
  /** 맥락 판 — 아래 칸 오른쪽 `#ctx` (pptx 94~97쪽) */
  private ctx!: ContextPanel;
  /** 일기토 · 설전 층 — 받는 팝업 · 합 화면 (`ui/duelLayer.ts`, GDD §3.11) */
  private duel!: DuelLayer;
  /** 흐름이 마지막으로 하이라이트를 그렸을 때의 판 — 차례가 바뀌어 흐름이 저절로 풀려도 다시 칠한다 */
  private flowDrawn = -1;
  /** 튜토리얼 초록 깜빡임 — 판 위의 칸 · 장수 표시(장수 위, 판 숫자 아래). 튜토리얼 판에서만 선다(`bootBattle({ tutorialHint })`) */
  private tutGlow: Phaser.GameObjects.Graphics | null = null;
  /** 마지막으로 낸 깜빡임과 그때의 판 — 같으면 흐름에 다시 묻지 않는다 */
  private tutHintKey = '';
  private tutHint: Hint | null = null;
  /**
   * 적 차례에 그 적이 **겨눈 장수** (97쪽 「타겟으로 지목된 장수」). 엔진 이벤트의 대상(`attacked.target` ·
   * `tacticCast.target` …)에서 모으고, 다음 제어권(`controlGranted`)에 비운다. 온라인에서는 상대의
   * 의도가 오지 않고 이벤트만 오므로 이것이 유일한 길이다.
   */
  private aimedAt: UnitId | null = null;
  /**
   * 아직 오른쪽 판에 올리지 않은 겨눔 — **그 행동의 동작이 시작되는 순간**(`poses.eventTiming.start`)에 `aimedAt`이 된다 (2026-10-09 기획자 지적).
   * 한 통에 이동과 시전이 같이 오면 시전 자세가 시작될 때다 — 걷기 시작할 때가 아니다.
   * 이벤트가 도착한 즉시 올리면 카메라가 시전자에게 가기도 전에 대상 카드가 먼저 떴다. 온라인에서 상대가 거는 것도 같은 길이다.
   */
  private aimDue: { unit: UnitId; at: number } | null = null;
  /**
   * **한 통 안의 공격마다** 누가 누구를 치는가 (2026-11-10 기획자, 장합 판) — 반격(변화무쌍)은 맞은 쪽이 되친다. 한 통에 겨눔을
   * 하나(`aimed` — 마지막 대상)만 두었더니 반격하는 동안 왼쪽 · 오른쪽 판에 둘 다 적이 떴다. 그 공격의 동작이 시작되는 순간
   * 왼쪽 판은 치는 장수(`striker`), 오른쪽 판은 맞는 장수가 된다. 연출이 끝나면 그 차례의 행동(`strikeRest`)으로 돌아온다
   */
  private strikes: { by: UnitId; target: UnitId; at: number }[] = [];
  private striker: UnitId | null = null;
  private strikeRest: UnitId | null = null;
  /**
   * 지금(또는 방금) 차례인 장수 — 마지막 `controlGranted`. 적 차례의 왼쪽 판 카드가 이것을 그린다.
   * **`state.activeUnit`으로 대신하지 않는다** — 적이 공격하는 순간 엔진은 이미 차례를 끝내(`endTurn`이
   * `activeUnit`을 비운다) 연출이 도는 동안 카드가 사라진다. 바로 그 행동을 보여 줄 때다.
   */
  private actor: UnitId | null = null;
  /**
   * 차례 음성(`audio/turnVoice.ts`)을 한 차례에 한 번만 — 받은 제어권의 번호와 이미 말한 번호.
   * 같은 장수가 연달아 차례를 받아도(WT가 짧다) 번호가 달라 또 말한다.
   */
  private turnSerial = 0;
  private voicedSerial = -1;
  /** 테스트 하네스 — 튼 차례 목소리와 그때 튜토리얼 안내 창이 떠 있었는가 */
  debugVoiced: { officer: string; underGuide: boolean }[] = [];
  /** 상태 팝업 — 제어권과 무관하게 아무 기물이나 눌러 볼 수 있다 (GDD §3.9 · pptx 28쪽) */
  private popup!: UnitPopup;
  /** 시스템 대화창 — 판 한가운데 말풍선 (pptx 27쪽) */
  private log!: SystemLog;
  /** 고유기술 발동 연출. 재생 중에는 판이 멈춘다 (pptx 24쪽) */
  private fx!: SkillFx;
  /**
   * 일회성 시각 효과 — 판 한가운데 4프레임 (2026-08-13).
   *
   * **책략 전용이다** (2026-09-15). 고유기술은 두루마리 연출(`SkillFx`)이 전부 맡고
   * 뒤에 일회성을 잇지 않는다. 책략은 연출 창(1~2초) 안에서 판을 멈추지 않고 돈다.
   */
  private dice!: DiceFx;
  /** 컬렉션 덱 · 발동 장면 — 배치가 열리자마자 한 번 (`ui/collectionFx.ts`) */
  private collectionFx!: CollectionFx;
  private introShown = false;
  /** 화면에 보이는 일차(절대시간 100 = 하루) — 넘어가는 순간 진영 SP가 찬다(`advanceTime`), 그때 소리 */
  private lastDay = 0;
  /** 주사위는 판마다 한 번 — 배치에 처음 들어올 때 */
  private diced = false;
  /** 주사위가 굴린 동점 무리 — 도는 동안 순서 판의 그 줄들이 반짝인다 */
  private diceTied: ReadonlySet<UnitId> = NO_UNITS;
  /**
   * 위 칸 — 배치 중(`data-mode=deploy`)엔 순서 판이 전체를 쓴다.
   * **만들 때 한 번 잡아 둔다** — 매 프레임 id로 찾으면, 판이 끝나 결과 화면이 무대를 걷은 뒤에도
   * 씬이 한두 프레임 더 돌며 `null.dataset`으로 죽는다(2026-10-06 `smoke:meta`가 콘솔 오류로 잡았다).
   */
  private topEl!: HTMLElement;
  /** 「선공」처럼 즉시 끝나는 WT 보정을 다음 차례까지 붙들어 두는 자리 */
  private readonly pendingRings = new PendingRings();
  /**
   * 링 스왑용 **공용 시계**(ms). 유닛마다 따로 세면 링들이 제각각 갈아 끼워진다 —
   * 자세 연출에서 「유닛마다 시계를 따로 두면 안 된다」로 밟았던 것과 같은 결이다.
   */
  private ringClockMs = 0;
  /** 마지막 그리기에서 링이 둘 이상(= 페이드로 도는) 장수가 있었는가 */
  private ringsSwapping = false;
  /**
   * 정지 이미지가 아니라 4칸 띠로 구워진 지속형 링 텍스처 키 (`vfx:4`처럼).
   * `sliceAnimatedRings()`가 로드 직후 폭/높이 비율만으로 스스로 찾아 채운다 —
   * 어떤 상태가 애니메이션인지 여기 따로 목록을 두면 그림을 바꿀 때마다
   * 두 군데를 맞춰야 한다.
   */
  private readonly animatedRingKeys = new Set<string>();
  /** 상태이상 배지를 눌렀을 때의 설명 팝업 */
  private tip!: StatusPopup;
  /** 배치·정찰의 단추 줄(`#ctx-prep`, 순서 판 바닥) · 판 가운데 카운트 — 전투가 시작되면 둘 다 걷힌다 */
  private prep!: PrepPanel;
  /** 고유기술 팝업 — 배치 화면의 고유기술 패널에서 라벨을 누르면 (100쪽, 발동 영상 없음) */
  private skillPop!: SkillPanel;
  /** 자동 포커싱 토글 — 판 왼쪽 위의 반투명 버튼 */
  private focus!: FocusToggle;
  /** 보드 클릭을 무엇으로 읽을지. 명령 판의 [이동]·[공격]·조준이 정한다 */
  private get actionMode(): BoardMode { return this.flow.boardMode; }

  constructor(
    private readonly makePlayback: (scene: BattleScene) => Playback,
    /** 승부가 나면 한 번 부른다. 보상·전적은 이 상태에서 계산한다 */
    private readonly onFinish?: (state: BattleState, close: RoomClose | null) => void,
  ) {
    super('battle');
  }

  preload(): void {
    // 전투에 나오는 유닛의 그림만 불러온다. 260명 전부 받을 이유가 없다.
    //
    // **액션 시트를 `spritesheet`로 읽는다.** 110² 다섯 칸이 가로로 붙어 있고
    // Phaser가 로드 시점에 한 번 잘라 준다 — 상태 전환은 `setFrame(n)`이라
    // 텍스처 교체가 없다. 5개 파일로 쪼개면 요청이 5배가 되고 애니메이션도
    // 직접 짜야 한다 (`tools/build_action_sheets.py` 참조).
    for (const officerId of this.registry.get('officerIds') as string[]) {
      // 그림이 아직 없는 장수(도적, GDD §5.11)는 요청하지 않는다 — 칸은 빈 자리표로 선다
      if (!hasArt(officerId)) continue;
      this.load.spritesheet(`act:${officerId}`, animSheetUrl(officerId),
        { frameWidth: FRAME_W, frameHeight: FRAME_H });
    }

    // 지속형 시각 효과 링 (`tools/build_status_fx.py`). 다섯 갈래 + 시전 등급 넷뿐이라 전부 받는다 —
    // 누가 무엇에 걸릴지는 판이 돌아 봐야 알고, 걸린 뒤에 받으면 한 박자 늦는다.
    for (const vfx of Object.values(VISUAL_EFFECTS.persistent.rings)
      .concat(Object.values(VISUAL_EFFECTS.persistent.byCasting))) {
      if (!this.textures.exists(`vfx:${vfx}`)) this.load.image(`vfx:${vfx}`, ringUrl(vfx));
    }
    // 회복 반짝임 8칸(2026-11-02) — 정사각 칸이 가로로 이어져 있다(`build_status_fx.py`의 `LINE_STRIPS`). 칸 크기는 그림마다
    // 다르다(도구가 원본보다 키우지 않는다 — 초록 165 · 금빛 256) — 그래서 이미지로 받아 `healGlint()`가 높이로 자른다
    for (const kind of ['green', 'gold'] as const) {
      if (!this.textures.exists(`vfx:heal-${kind}`)) this.load.image(`vfx:heal-${kind}`, ringUrl(`heal-${kind}`));
    }
    // 시간이 깎는 HP의 아이콘(`tickPopup`) — 식소사번 · 질병 · 탈진. 불(화소연영 · 화계 칸)은 아래 지형 그림을 함께 쓴다
    if (!this.textures.exists(TICK_HURT_KEY)) this.load.image(TICK_HURT_KEY, 'icons/stat/stat-instakill.png');

    // 지형 그림 3종 + 성채 조각 (`tools/build_terrain.py`). 링과 같은 이유로 전부
    // 미리 받는다 — 「화계」·「수성지주」는 판이 도는 중에 갑자기 칸을 만든다.
    for (const art of [...Object.values(TERRAIN_ART), ...FORT_ART, SUPPLY_ART]) {
      this.load.image(`terrain:${art}`, terrainUrl(art));
    }

    // 판 아래에 깔리는 지도 (`assets/icons/map/chessmap.png`). 없으면 예전처럼
    // 어두운 격자만 뜬다 — `drawBoard()` 참조.
    this.load.image('boardmap', BOARD_MAP_URL);
    this.load.image('turnMarker', TURN_MARKER_URL);
    this.load.image('deathMark', DEATH_MARK_URL);
    // 도적떼 판은 **전용 지도**를 깐다(GDD §5.11). 없으면 대전 지도를 잘라 쓴다 — `drawBoard()`
    if (this.registry.get('scenario') === 'raid') this.load.image('raidmap', RAID_MAP_URL);
    // 판마다 제 지도를 든 판(튜토리얼 S급, `bootBattle`의 `boardMap`) — 도적떼 지도와 같은 자리 · 같은 비율(4:3)로 깐다
    const own = this.registry.get('boardMap') as string | null;
    if (own) this.load.image('raidmap', own);
    // 부표를 세우는 판(튜토리얼 방통 판)만 그 그림을 받는다
    if (((this.registry.get('buoys') as readonly Vec2[] | undefined) ?? []).length || this.registry.get('buoyArt')) this.load.image('terrain:buoy', terrainUrl('buoy'));
    // 철조망을 깐 도적단 판만 그 그림을 받는다(`drawWire`)
    if (typeof this.registry.get('wireRow') === 'number') this.load.image('terrain:wire', terrainUrl('wire'));
    this.hiddenUnits = new Set((this.registry.get('hiddenUnits') as readonly UnitId[] | undefined) ?? []);
  }

  create(): void {
    // 판 크기는 **판이 정한다** — 도적떼 방어전은 25×15다(GDD §5.11). 재생기가 서기 전에
    // 판을 그려야 하므로 `bootBattle`이 시작 상태의 크기를 registry에 실어 둔다
    // 북군으로 앉으면 판을 돌려 그린다(`boardFlipFor`, 2026-11-18) — 보는 쪽은 `bootBattle`이 실어 둔다
    this.board = boardDims(this.registry.get('boardSize') as Vec2 | undefined, this.registry.get('flip') === true);
    this.poses.restFacing = screenDir(1, this.board);
    warmBoardFont();
    this.drawBoard();
    this.drawBuoys();
    this.drawWire();
    this.hints = this.add.graphics().setDepth(5);
    this.marks = this.add.graphics().setDepth(15);
    if (this.registry.get('tutorialHint')) {
      // 깜빡임은 숨쉬기 하나 — 그리는 것은 자리가 바뀔 때만이고, 밝기는 이 트윈이 끝없이 흔든다
      this.tutGlow = this.add.graphics().setDepth(13).setVisible(false);
      this.tweens.add({ targets: this.tutGlow, alpha: { from: 1, to: 0.25 }, duration: TUT_GLOW_MS, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    }
    // 차례 표지 — 장수(10) 위, 표시 선(15) 아래. 그림이 없으면(에셋을 안 받았으면) 아예 안 만든다
    if (this.textures.exists('turnMarker')) {
      this.turnMarker = this.add.image(0, 0, 'turnMarker').setOrigin(TURN_MARKER_AXIS, 0.5)
        .setDisplaySize(TURN_MARKER_SIZE, TURN_MARKER_SIZE).setDepth(12).setVisible(false);
    }
    this.sliceAnimatedRings();
    this.playback = this.makePlayback(this);
    this.state = this.playback.state;
    this.drawSupplyDepots();

    for (const unit of Object.values(this.state.units)) this.createUnitView(unit);

    this.setupCamera();
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => this.onClick(p));
    // 판 전체로 돌아오는 통로는 좌상단 `FocusToggle` 버튼 하나다 — 키보드
    // 단축키는 두지 않는다(2026-08-26, 모바일과 동등한 조작만 남긴다).

    const side = this.playback.humanSide;
    this.tip = new StatusPopup(document.getElementById('tip')!);
    // 「항복」은 기록 안에서 게임 정보(위 칸)로 나왔다 (전투 UI 개편 3단계, 설계 확정 7)
    this.log = new SystemLog(document.getElementById('log')!, document.getElementById('history')!);
    this.dice = new DiceFx(document.getElementById('dice')!);
    this.collectionFx = new CollectionFx(document.getElementById('cfx')!);
    this.collectionFx.setDeck(this.deckCards());
    this.collectionFx.onOpen = () => playSfx('battle_collection_open');
    this.collectionFx.onTitle = () => playSfx('battle_collection_gong');
    // 장수 카드의 컬렉션 인장 → 덱 목록과 같은 판, 그 장수의 것만
    configureCollectionBadge((u, ids) => {
      const o = combatantById.get(u.officer);
      this.collectionFx.openUnit(u.id, u.side, ids, o ? pickOfficerName(o) : u.officer);
    });
    this.lastDay = Math.floor(this.playback.displayTime / 100);
    // 소리는 **연출의 시간표가** 튼다 — 효과음은 쿵 · 굴러감 · 꽝 · 말림 · 날아감에 맞춰(`SKILL_FX_SOUNDS`, 2026-12-03),
    // 성우 대사는 다 펼쳐져 기술 장면이 시작될 때(1.5초 뒤). 씬이 시전 즉시 틀면 대사가
    // 그림보다 앞선다(`ui/skillFx.ts` 머리말).
    this.fx = new SkillFx(document.getElementById('fx')!, {
      // 배경음악은 연출 내내 **멈춰 둔다** — 시작 효과음과 대사가 곡에 묻히지 않게
      // (2026-09-16 기획자 지정). 걷히는 프레임에 멈춘 자리부터 다시 튼다.
      start: () => holdBgm(true),
      sound: (s) => playSfx(s.id, s),
      action: (skillId) => playSkillVoice(skillId),
      end: () => holdBgm(false),
    });
    // 이번 판에 나올 수 있는 고유기술의 장면·라벨을 미리 받는다 — 0.1초짜리 칸을
    // 시전하는 순간에 받으면 첫 재생이 끊긴다. 많아야 10명이라 40장이다.
    this.fx.preload(Object.values(this.state.units)
      .map((u) => combatantById.get(u.officer)?.uniqueSkill)
      .filter((id): id is string => !!id));

    // 「대기」(= endTurn)가 없으면 게임이 멈춘다. 공격 대상이 없고 MP도 가득이면
    // 유효한 의도가 그것 하나뿐이라, 잠기는 순간 화면이 그대로 선다.
    // 흐름이 의도를 내면 넘기고, 무엇이든 바뀌면 하이라이트를 다시 칠한다
    const submit = (intent: Intent | null): void => {
      if (intent) { this.playback.submit(intent); this.selectUnit(null); this.syncUnits(); }
      this.drawHints();
    };
    const redraw = (): void => this.drawHints();
    // 명령 돌림판 — 내 장수 밑 한 칸 (전투 화면 개편 2 · 3단계). 옛 명령 판(`#cmd`)은 2026-12-14에 걷었다
    this.wheel = new CommandWheel(document.getElementById('wheel')!, this.flow, { redraw, submit });
    this.skillPop = new SkillPanel(document.getElementById('skillpop')!);
    // 일기토 · 설전 — 답 · 패 · 도망은 상대 차례에도 내는 의도다(재생기의 `answering` · `dueling` 걸음이 받는다)
    this.duel = new DuelLayer(document.getElementById('duel')!, {
      answer: (accept) => { this.playback.submit({ t: 'answerChallenge', accept }); this.syncUnits(); },
      pick: (pick) => { this.playback.submit({ t: 'duelPick', pick }); this.syncUnits(); },
      flee: () => { this.playback.submit({ t: 'duelFlee' }); this.syncUnits(); },
    }, (ms) => this.playback.hold(ms));
    // 묻는 것 · 고르는 것은 판 위 팝업(`#askpop`), 장수 카드는 아래 칸(`#ctx-card`) — 전투 화면 개편 2 · 4단계
    this.ctx = new ContextPanel(document.getElementById('ctx-flow')!, this.tip, this.flow, {
      cancel: () => { this.flow.cancel(); redraw(); },
      commit: () => submit(this.flow.commit()),
      useUnique: () => submit(this.flow.useUnique(this.state, side)),
      skipUnique: () => { this.flow.skipUnique(); redraw(); },
      answerBitter: (yes) => { this.flow.answerBitter(yes); redraw(); },
      startChallenge: (kind) => { this.flow.startChallenge(this.state, side, kind); redraw(); },
      pickTactic: (id) => { this.flow.pickTactic(this.state, side, id as TacticId); redraw(); },
    }, document.getElementById('ctx-card')!, document.getElementById('askpop')!);
    this.topEl = document.getElementById('top')!;
    this.order = new OrderPanel(document.getElementById('order')!, side, {
      focus: (unitId) => this.focusFromOrder(unitId),
    }, this.playback.viewSide);
    // 정보 줄 · 순서 트랙 · 판 안 SP (전투 화면 개편 2, 2026-12-02) — 옛 게임 정보 판을 갈음한다. 순서 판은 배치 · 정찰에만 선다
    this.race = new RaceTrack(document.getElementById('race')!, this.playback.viewSide, {
      focus: (unitId) => this.focusFromOrder(unitId),
    });
    const sideNames = (this.registry.get('sideNames') ?? {}) as Partial<Record<Side, string>>;
    this.turnLine = new TurnLine(document.getElementById('turnline')!, side ?? this.playback.viewSide, sideNames);
    this.info = new InfoBar(document.getElementById('infobar')!, document.getElementById('bexit') as HTMLButtonElement | null, side, {
      surrender: () => { this.playback.submit({ t: 'surrender' }); this.syncUnits(); },
      // 상대 차례에 내는 유일한 의도 — 켜짐은 마감(판정 주체)과 엔진이 정한다
      takeTurn: () => { this.playback.submit({ t: 'forceSkipTurn' }); this.syncUnits(); },
    }, { tutorial: this.registry.get('scenario') === 'tutorial', wave: this.state.wave?.n ?? null, rally: this.state.scenario === 'rally' });
    // 양쪽 SP · 신청권 · 컬렉션 덱 — 정보 줄 오른쪽 (2차, 2026-12-02 기획자 — 판 안에서 옮겼다)
    this.boardSp = new BoardSp(this.info.spHost);
    this.collectionFx.mountDecks({ P1: this.boardSp.deckHost('P1'), P2: this.boardSp.deckHost('P2') });
    // 장수 팝업 (98쪽, 6단계) — 닫는 길은 판을 누르는 것 하나라 닫기 콜백이 없다
    this.popup = new UnitPopup(document.getElementById('unitpop')!, this.tip);
    // 장수 카드(네 곳이 함께 쓴다)의 기물 색 · 고유기술 라벨 → 고유기술 팝업(발동 영상 없음, 105쪽)
    configureOfficerCard({
      // 관전이면 보는 쪽(다시 보기는 방어자)이 아군 색이다 — 비워 두면 남군을 아군으로 칠해 차례 줄과 반대가 됐다(2026-12-17 기획자)
      humanSide: side ?? this.playback.viewSide, openSkill: (skillId) => { this.tip.hide(); this.skillPop.show(skillId); },
      // 배지는 연출이 붙이는 순간에 붙는다 (2026-10-09, `poses.ts`의 `RevealCue`)
      veil: (unitId) => this.poses.statusVeil(unitId as UnitId),
      // HP 게이지도 판과 같은 때에 — 맞는 자세가 뜨는 순간 줄어든다(2026-11-10 기획자)
      shownHp: (unit) => this.poses.shownHp(unit),
    });
    // 자동 포커싱을 껐다 켜는 통로. 화면을 한 번 건드리면 수동으로 넘어가는데,
    // 그 사실과 돌아가는 길이 화면에 없으면 "그 뒤로 줌인이 안 된다"로만 보인다.
    // 미니맵 — 판 안 오른쪽 위, 밑에 자동 포커싱 (2차, 2026-12-02 기획자). 누르면 그 자리로 — 손으로 끈 것과 같아 자동 포커싱이 꺼진다
    const ownMap = this.registry.get('boardMap') as string | null;
    this.minimap = new MiniMap(document.getElementById('minimap')!, (wx, wy) => {
      this.manual = true;
      this.cameras.main.centerOn(wx, wy);
      this.syncScreenScale();
    }, ownMap ?? (this.registry.get('scenario') === 'raid' ? RAID_MAP_URL : BOARD_MAP_URL));
    this.focus = new FocusToggle(document.getElementById('focus')!, () => {
      if (this.manual) this.resetView();      // 자동으로 되돌리고 판 전체부터 다시 잡는다
      else this.manual = true;                // 화면을 사용자에게 넘긴다 (지금 자리 그대로)
    });
    // 배치 · 정찰 — 판 한가운데 단추 하나 + 꺾쇠, 팝업 셋(적 책략 · 순서 · 고유기술) (2026-12-14 기획자)
    this.prep = new PrepPanel(document.getElementById('ctx-prep')!, document.getElementById('intel')!,
      document.getElementById('order')!, document.getElementById('prepskills')!, this.tip, side,
      sideNames, document.getElementById('prepcount')!, document.getElementById('prepshade')!, {
      ready: () => { this.playback.submitReady(); this.syncUnits(); },
      begin: () => { this.playback.beginBattle(); this.syncUnits(); },
      // 고유기술 팝업 — 꼬마 그림은 그 장수를 아래 칸 카드에(팝업을 닫는다), 줄의 나머지는 고유기술 상세(발동 영상 없음)
      openUnit: (unitId) => { this.tip.hide(); this.prep.closePopups(); this.selectUnit(unitId); },
      openSkill: (skillId) => { this.tip.hide(); this.skillPop.show(skillId); },
    });

    // 화면 구성이 끝난 뒤에 진행을 시작한다
    this.playback.start();
    this.syncUnits();
    // 첫 장면이 그려진 뒤에 화면을 드러낸다 (2026-12-14 기획자) — 그 전에는 빈 판때기 · 두루마리가 1초쯤 보였다(`bootBattle`의 `data-booting`)
    const onReady = this.registry.get('onReady') as (() => void) | null;
    if (onReady) this.game.events.once(Phaser.Core.Events.POST_RENDER, onReady);
  }

  private lastPhase = '';
  /** 지난 프레임에 연출이 돌고 있었는가 */
  private posing = false;
  /** 승부는 났고, 대화창이 마저 나가기를 기다리는 중 */
  private finishing = false;
  /**
   * 끝 장면에서 물러난 장수 — `syncUnits`가 칸에 다시 세우지 않는다. 움직이는 링(마초의 「용호상박」)이 떠 있으면
   * `syncUnits`가 매 프레임 돌아, 막지 않으면 걷는 그림을 제 칸으로 끌어다 놓는다(2026-10-30 마초 판에서 잡았다)
   */
  private readonly retreated = new Set<UnitId>();
  /** 숨겨 둔 장수(튜토리얼 `hidden`) — 처음 옮겨지는 순간 빠진다 */
  private hiddenUnits = new Set<UnitId>();
  /** 순서 판에 넘길 판 — 숨긴 장수를 뺀 것(상태가 바뀔 때만 다시 만든다) */
  private orderView: { from: BattleState; view: BattleState } | null = null;
  /** 미니맵 — 장수는 그려진 자리(걸음 · 미리보기 포함), 화면은 카메라가 지금 비추는 월드 구간 */
  private drawMiniMap(): void {
    const view = this.playback.viewSide;
    const units = Object.values(this.state.units).flatMap((u) => {
      const c = u.alive && !this.hiddenUnits.has(u.id as UnitId) ? this.views.get(u.id as UnitId)?.container : undefined;
      return c?.visible ? [{ x: c.x, y: c.y, mine: u.side === view, active: u.id === this.state.activeUnit }] : [];
    });
    const v = this.cameras.main.worldView;
    this.minimap.draw(this.board, units, { x: v.x, y: v.y, w: v.width, h: v.height });
  }

  /** 명령 돌림판의 자리 — 지금 차례 장수(미리 걸어간 자리 포함) 칸의 아래 끝, `#board` 기준 픽셀. 화면 밖이면 `null` */
  private wheelAnchor(): { x: number; y: number } | null {
    const id = this.state.activeUnit;
    const view = id ? this.views.get(id) : undefined;
    if (!view) return null;
    const cam = this.cameras.main;
    const v = cam.worldView;
    const x = (view.container.x - v.x) * cam.zoom;
    const y = (view.container.y + CELL_H / 2 - v.y) * cam.zoom;
    if (x < 0 || x > cam.width || y < 0 || y > cam.height) return null;
    return this.toBoard(x, y);
  }

  /** 카메라 화면 픽셀 → `#board` 안쪽(테두리 안) 픽셀 */
  private toBoard(x: number, y: number): { x: number; y: number } {
    const cam = this.cameras.main;
    // `#wheel`은 `#board`의 안쪽(테두리 안)을 기준으로 선다 — 판의 투명 테두리(나무 띠 자리)만큼 뺀다
    const canvas = this.game.canvas.getBoundingClientRect();
    const board = document.getElementById('board')!;
    const host = board.getBoundingClientRect();
    return {
      x: x * (canvas.width / cam.width) + canvas.left - host.left - board.clientLeft,
      y: y * (canvas.height / cam.height) + canvas.top - host.top - board.clientTop,
    };
  }

  private stateForOrder(): BattleState {
    if (this.hiddenUnits.size === 0) return this.state;
    if (this.orderView?.from !== this.state) {
      const units = Object.fromEntries(Object.entries(this.state.units).filter(([id]) => !this.hiddenUnits.has(id as UnitId)));
      this.orderView = { from: this.state, view: { ...this.state, units } as BattleState };
    }
    return this.orderView.view;
  }

  override update(_time: number, delta: number): void {
    if (this.playback.frozen) { this.updateStill(delta); return; }
    // 고유기술 연출 중에는 **판을 멈춘다** — 시간도 흐르지 않고 입력도 받지 않는다.
    // 고유기술은 턴을 소비하지 않으므로(GDD §3.4) 연출이 끝나면 곧바로 이동·행동이 이어진다.
    // 컬렉션 발동 장면도 판을 멈춘다 — 준비 시간은 장면이 끝난 뒤부터 센다(마감에 장면 길이가 들어 있다, `timing.ts`)
    if (this.collectionFx.active) {
      this.collectionFx.update(delta);
      this.syncCamera(delta);
      this.breatheRings();
      return;
    }
    if (this.fx.active) {
      this.fx.update(delta);
      // **대화는 멈춰 둔다** (기획자 지적 2026-08-13). 배경이 어두워진 상태에서
      // 말풍선이 지나가면 글자가 묻혀 무엇이 발동했는지 읽을 수 없다.
      // 연출이 걷힌 다음 프레임부터 다시 흐른다.
      //
      // 배너가 판을 덮고 있는 동안에도 카메라는 시전자 쪽으로 다가간다 —
      // 걷혔을 때 이미 그 자리를 보고 있어야 무슨 일이 일어났는지 읽힌다.
      this.syncCamera(delta);
      this.breatheRings();          // 멈춘 숨 그대로 — 그사이 다시 그려져도 원래 색으로 튀지 않게
      // 맥락 판은 「연출 중」으로 다시 그린다 — 안 그리면 [확인]을 누르기 직전의 확인창([사용] · [취소])이 연출 내내
      // 굳어 남아 아직 누를 수 있는 것처럼 보였다(2026-10-27 기획자). 바뀐 것이 없으면 안 그린다
      this.ctx.refresh(this.state, this.playback.humanSide, this.playback.phase, true, this.aimedAt,
        this.striker ?? this.state.activeUnit ?? this.actor);
      this.paintTutorialHint(true);
      this.paintGuideSpots();
      return;
    }
    this.refocusForEnemy(delta);
    this.flushGrant();
    // 순서 트랙이 경주 전에 축을 벌리는 동안은 시계를 붙든다 — 기물은 축이 다 벌어진 뒤에 출발한다(6차, 2026-12-03 기획자)
    if (this.race.wantsHold) this.playback.hold(34);
    // 당긴 축에서는 시계를 늦춰 같은 빠르기로 달린다(`RaceTrack.pace`)
    this.playback.timeScale = this.race.pace;
    this.playback.update(delta);
    // 일차가 넘어갔다 — 엔진은 그 순간 양 진영 SP를 1씩 채운다. 둘 다 상한이면 `spChanged`가 안 오므로 이벤트가 아니라
    // 화면의 시계(일차 표시와 같은 값)로 잰다
    const day = Math.floor(this.playback.displayTime / 100);
    if (day > this.lastDay) { this.lastDay = day; playSfx('battle_day_start'); }
    this.poses.update(delta);
    // 연출이 끝났거나(건너뛰기 · 중간에 끊김) 동작이 시작됐으면 겨눔을 오른쪽 판에 올린다
    if (this.aimDue && (!this.poses.busy || this.poses.elapsed >= this.aimDue.at)) {
      this.aimedAt = this.aimDue.unit;
      this.aimDue = null;
    }
    while (this.strikes.length > 0 && this.poses.busy && this.poses.elapsed >= this.strikes[0]!.at) {
      const st = this.strikes.shift()!;
      this.striker = st.by;
      this.aimedAt = st.target;
    }
    // 연출이 끝났다 — 왼쪽은 그 차례의 장수로, 오른쪽은 그 장수가 겨눈 대상으로 돌아온다
    if (!this.poses.busy && (this.striker !== null || this.strikes.length > 0)) {
      this.strikes = [];
      this.striker = null;
      if (this.strikeRest) this.aimedAt = this.strikeRest;
      this.strikeRest = null;
    }
    // 연출 시각표에 걸린 소리를 지금 시각까지 튼다 — `playBurstFor`의 주석 참조.
    for (const cue of this.poses.drainSounds()) this.playSoundCue(cue);
    this.log.update(delta);
    this.dice.update(delta);
    // 링 스왑의 **공용 시계**. 매 프레임 돌려야 겹친 링이 3초마다 페이드로 갈아 끼워진다 —
    // 상태가 바뀔 때만 그리면 두 번째 링이 영영 뜨지 않는다.
    // 애니메이션 링이 하나라도 떠 있을 수 있을 때만 잰다 — 없으면 굳이 0.5초마다
    // 다시 그릴 이유가 없다(`sliceAnimatedRings`가 채운 뒤로는 상수다, 판 중에 늘지 않는다).
    const framed = this.animatedRingKeys.size > 0 ? Math.floor(this.ringClockMs / RING_FRAME_MS) : 0;
    this.ringClockMs += delta;
    // 연출 중에는 자세·좌표가 매 프레임 바뀐다. **끝난 프레임에도 한 번 더** 그린다 —
    // 마지막 자세를 평상으로 되돌리고 퇴각한 유닛을 치우는 것이 그 프레임이다.
    // 링이 둘 이상인 장수가 있으면 페이드가 매 프레임 불투명도를 바꾸므로 매 프레임 그린다
    if (this.poses.busy || this.posing || this.ringsSwapping
      || (this.animatedRingKeys.size > 0 && Math.floor(this.ringClockMs / RING_FRAME_MS) !== framed)) {
      this.syncUnits();
    }
    this.posing = this.poses.busy;
    // 제어권 획득은 **상태 변경이 아니라 시간 경과**로 일어난다(displayTime이 목표에 닿는 순간).
    // 그래서 onChange만으로는 하이라이트를 다시 그릴 계기가 없다.
    if (this.playback.phase !== this.lastPhase) {
      const prevTrack = trackForPhase(this.lastPhase);
      this.lastPhase = this.playback.phase;
      // 대결 동안은 그 대결의 곡(GDD §3.11) — 끝나면 전투곡으로 돌아온다
      const nextTrack = trackForPhase(this.playback.phase, this.state.duel?.kind);
      // 배경음악은 **단계**가 정한다 (2026-08-14 기획자 지정) — 배치·정찰은 따로 한 곡이다.
      // 화면(`screens/App.tsx`)은 이 경계를 알 수 없다. 아는 것은 `Playback.phase`뿐이다.
      // 공성전 · 도적떼 · 튜토리얼은 판 전용 곡이 배치 · 전투를 함께 대신한다(2026-11-11) — 함성은 단계로 그대로 튄다
      playBgm(trackForPhase(this.playback.phase, this.state.duel?.kind, this.registry.get('bgm') as BattleTheme | null));
      // 배치·정찰에서 전투로 넘어가는 그 순간에만 함성이 튄다 — 판마다 한 번뿐이다.
      // `lastPhase`가 `''`인 첫 진입(마운트)은 `prevTrack`이 `'prep'`이 될 수 없어 안 튄다.
      if (prevTrack === 'prep' && nextTrack === 'battle') {
        playSfx('roar2');
      }
      // 컬렉션 발동 장면 — 배치가 열리자마자, 판마다 한 번(2026-10-16 기획자). 마감이 「장면 + 배치 시간」이라 남은 시간에서
      // 지난 만큼을 거꾸로 잰다 — 배치 중에 재접속하면 그 자리부터 마저 돈다. 이미 준비를 마친 쪽(대기)의 마감은
      // 대기 마감이라 잴 수 없고, 그때는 장면도 이미 지났다
      const side = this.playback.humanSide;
      if (!this.introShown && this.playback.phase === 'deploying' && !(side && this.state.ready[side])) {
        this.introShown = true;
        const left = this.playback.remainingMs;
        this.collectionFx.play(left === null ? 0 : deployLimitMs(this.state) - left);
      }
      // 대전은 배치를 건너뛰고 정찰부터 연다(AI 2026-11-27 · 사람 2026-12-15) — 장면은 정찰이 열리자마자, 마감은 「장면 + 정찰 시간」. 재접속하면 그 자리부터
      if (!this.introShown && this.playback.phase === 'scouting' && this.playback.skippedDeploy) {
        this.introShown = true;
        const left = this.playback.remainingMs;
        this.collectionFx.play(left === null ? 0 : skippedScoutLimitMs(this.state) - left);
      }
      // 차례가 넘어가면 고르던 명령은 의미가 없다 — `CommandFlow.sync()`가 차례마다 비운다(`refreshStatus`)
      this.syncUnits();
      // 승부가 났다. 남은 대화가 다 나간 뒤에 알린다 — 결과 화면이 곧바로 덮으면
      // 마지막 한 방이 무엇이었는지 볼 겨를이 없다.
      if (this.playback.phase === 'finished') this.finishing = true;
    }
    // 동점 주사위 — 배치가 열릴 때 한 번, 컬렉션 장면이 걷힌 뒤에. `?dice=1`은 눈으로 확인하는 통로다 — 데모 판(`?demo=1`)은
    // 배치를 건너뛰고 시작해서 첫 단계에서 굴린다
    if (!this.diced && !this.collectionFx.active && (this.playback.phase === 'deploying' || (this.playback.skippedDeploy && this.playback.phase === 'scouting') || diceForced())) this.rollDice();
    if (this.finishing && this.log.pending === 0) {
      this.finishing = false;
      this.debugFinishedAt = performance.now();
      this.onFinish?.(this.state, this.playback.close);
    }
    // WT 게이지와 시계는 상태가 아니라 **시간**에 따라 움직이므로 매 프레임 갱신한다
    this.refreshStatus();
    // 카메라는 마지막에 — 이 프레임의 선택·연출 상태를 다 반영한 뒤에 목표를 정한다
    this.syncCamera(delta);
    // 명령 돌림판은 카메라가 옮긴 뒤 — 장수 칸의 아래 끝을 화면 자리로
    this.wheel.place(this.wheelAnchor());
    this.placeNoFoe(delta);
    this.placeAimTip();
    this.syncAimNeon();
    this.drawMiniMap();
    // 링의 숨쉬기는 **이 프레임의 맨 끝**이다 (2026-10-09 기획자 지적) — 앞에서 얹으면 뒤따르는 다시 그리기
    // (`syncRing`이 바탕 불투명도 · 크기로 되돌린다)가 덮어, 흐려지던 링이 그 프레임만 원래 색으로 튀었다
    this.breatheRings();
    this.placeTurnMarker();
    this.voiceTurn();
  }

  // ── 보드 ─────────────────────────────────────────────────────

  /**
   * 판을 그린다 — **지도가 있으면 지도 위에, 없으면 예전 어두운 격자로** (2026-08-14).
   *
   * 지도(`assets/icons/map/chessmap.png`)는 판 전체를 덮는 한 장이라 셀에 맞춰 자를 것이
   * 없다. 그 위에 얹는 것은 셋뿐이다 — 진영 구역 색조 · 격자선 · 좌표 눈금.
   *
   * **지도가 깔리면 진영 색과 격자를 옅게 한다.** 예전 값(진영 불투명 · 한 칸 걸러
   * 밝게)은 어두운 바탕을 전제한 것이라, 그대로 얹으면 지도가 통째로 묻힌다.
   * 체스판 무늬(한 칸 걸러 밝게)는 아예 뺀다 — 지도 위에 격자무늬까지 얹으면
   * 강물과 산이 안 읽힌다. 칸을 세는 일은 좌표 눈금이 맡는다.
   */
  private drawBoard(): void {
    const raidMap = (this.registry.get('scenario') === 'raid' || !!this.registry.get('boardMap')) && this.textures.exists('raidmap');
    const map = raidMap || this.textures.exists('boardmap');
    if (raidMap) {
      // 이미 판 비율(4:3)로 잘려 있다 — 판에 꼭 맞게 늘인다
      this.add.image(0, 0, 'raidmap').setOrigin(0, 0).setDisplaySize(this.board.w, this.board.h).setDepth(-1);
    } else if (map) {
      // 750²을 판 폭(2400)에 맞춰 늘린다. 수채 느낌이라 확대해도 부드럽게 번진다.
      // **판이 정사각이 아니면 자른다** — 도적떼 판(2400×1800)에 늘려 붙이면 산과 강이
      // 세로로 짓눌린다. 가로 폭에 맞춘 뒤 판 높이만큼만 보이게 한다(GDD §5.11).
      // 판을 **다 덮게** 늘린다(cover) — 튜토리얼 9 × 9(864 × 1080)처럼 세로가 긴 판에 폭만 맞추면 아래가 비었다.
      // 정사각 · 가로가 긴 판은 폭에 맞춘 값이 그대로 나온다
      const img = this.add.image(0, 0, 'boardmap').setOrigin(0, 0).setDepth(-1);
      const scale = Math.max(this.board.w / img.width, this.board.h / img.height);
      img.setScale(scale).setCrop(0, 0, Math.min(img.width, this.board.w / scale), Math.min(img.height, this.board.h / scale));
    }

    const g = this.add.graphics().setDepth(0);

    // 진영 구역. 지도가 있으면 **색조만** 얹는다 (위아래가 누구 자리인지만 보이면 된다).
    // 지도를 눌러 굽고 나서 더 낮췄다 — 옅은 지도 위에서는 같은 값도 더 진해 보인다.
    const camp = map ? 0.13 : 1;
    // 위 · 아래 진영 색 — 판을 돌려 그리면(북군 화면) 위가 남군이다
    const [top, bottom] = this.board.flip ? [COLOR.campP1, COLOR.campP2] : [COLOR.campP2, COLOR.campP1];
    g.fillStyle(top, camp).fillRect(0, 0, this.board.w, 5 * CELL_H);
    g.fillStyle(bottom, camp).fillRect(0, this.board.h - 5 * CELL_H, this.board.w, 5 * CELL_H);
    if (!map) {
      g.fillStyle(COLOR.boardDark, 1).fillRect(0, 5 * CELL_H, this.board.w, this.board.h - 10 * CELL_H);

      // 체스판처럼 한 칸 걸러 밝게 — 좌표를 눈으로 세기 쉬워진다
      g.fillStyle(COLOR.boardLight, 0.25);
      for (let y = 0; y < this.board.rows; y++) {
        for (let x = 0; x < this.board.cols; x++) {
          if ((x + y) % 2 === 0) g.fillRect(x * CELL_W, y * CELL_H, CELL_W, CELL_H);
        }
      }
    }

    // 격자와 눈금이 「지도가 깔렸는가」를 보므로 **먼저** 세운다
    this.boardMap = map ? { width: this.board.w, height: this.board.h, campAlpha: camp } : null;
    this.grid = this.add.graphics().setDepth(1);
    this.drawCoordLabels(map);
  }

  /**
   * 판에 지도가 깔렸는가. 스모크가 읽는다 — 그림이 없으면 `null`이고, 그때는
   * 검사를 건너뛴다(에셋은 리포에 없다).
   */
  private boardMap: { width: number; height: number; campAlpha: number } | null = null;

  debugBoardMap(): { width: number; height: number; campAlpha: number } | null {
    return this.boardMap;
  }

  /**
   * 첫 행에 열 이름(`A`~`Y`), 첫 열에 행 번호(`1`~`20`)를 적는다.
   *
   * 시스템 대화창이 쓰는 칸 이름과 **같은 규약**이라, "조운이 이동했다 (A3 → E3)"를 읽고
   * 판에서 그 칸을 짚을 수 있다.
   *
   * **유닛 위(depth 16)에 그린다.** 배치 구역이 위아래 5행이라 첫 행에는 기물이 서 있기
   * 마련이고, 아래에 깔면 초상화에 그대로 덮여 눈금이 사라진다. 대신 글자를 작게 두고
   * 검은 외곽선을 둘러 기물을 가리지 않게 한다.
   */
  private drawCoordLabels(onMap = false): void {
    // 지도 위에서는 **먹으로 쓰고 종이색으로 두른다** — 밝은 바탕에 흰 글자·검은 외곽선을
    // 그대로 두면 글자는 날아가고 외곽선만 남아 판을 얼룩지게 한다.
    const style = {
      fontFamily: 'ui-monospace, Consolas, monospace',
      fontSize: `${LABEL.fontPx}px`,
      color: onMap ? COLOR.labelInk : COLOR.label,
    };
    const stroke: [string, number] = onMap ? [COLOR.labelPaper, 8] : ['#000000', 8];
    // 글자는 화면 자리(`x` · `y`)에 서고 **판 칸의 이름**을 적는다 — 돌려 그린 판(북군 화면)은 Y…A · 20…1이다(`viewCell`)
    for (let x = 0; x < this.board.cols; x++) {
      this.labels.push(this.add
        .text(x * CELL_W + CELL_W / 2, LABEL.pad, String.fromCharCode(65 + viewCell(x, 0, this.board).x), style)
        .setOrigin(0.5, 0).setDepth(16).setStroke(...stroke).setData('axis', 'col').setData('i', x));
    }
    for (let y = 0; y < this.board.rows; y++) {
      this.labels.push(this.add
        .text(LABEL.pad, y * CELL_H + CELL_H / 2, String(viewCell(0, y, this.board).y + 1), style)
        .setOrigin(0, 0.5).setDepth(16).setStroke(...stroke).setData('axis', 'row').setData('i', y));
    }
    this.syncScreenScale();
  }

  /**
   * 배율이 바뀌어도 **화면에서 같은 굵기**로 남아야 하는 것들 — 좌표 눈금과 격자선.
   *
   * 줄눈이 여기 들어온 것은 2026-08-14 기획자 지적 때문이다(「체스판 줄눈이 더 잘
   * 보이면 좋겠다」). 월드 좌표에 1px로 그으면 판 전체를 보는 배율(0.19배)에서
   * **0.2px가 되어 사라진다.** 지도를 깔면서 「한 칸 걸러 밝게」를 뺐으므로 이제
   * 줄눈이 유일한 눈금이다 — 배율의 역수로 되돌려 늘 같은 굵기로 긋는다.
   */
  private syncScreenScale(): void {
    const zoom = this.cameras.main.zoom;
    for (const t of this.labels) t.setScale(LABEL.sizePx / (LABEL.fontPx * zoom));
    // 맨 왼쪽 위 칸은 나무 테의 귀퉁이쇠가 지도 위로 내려와 덮는다 — 「A」는 오른쪽으로, 「1」은 아래로 비켜 세운다.
    // 쇠장식은 화면에 그려지므로 화면 px로 재서 월드로 되돌린다(배율이 바뀌어도 늘 쇠장식 바로 밖)
    const corner = (this.scale.width * LABEL.cornerInset) / zoom;
    const firstOf = (axis: string) => this.labels.find((t) => t.getData('axis') === axis && t.getData('i') === 0);
    firstOf('row')?.setY(Math.max(CELL_H / 2, corner + (LABEL.sizePx * 0.7) / zoom));
    firstOf('col')?.setX(Math.max(CELL_W / 2, corner + (LABEL.sizePx * 0.45) / zoom));

    // 배율이 거의 그대로면 다시 긋지 않는다 — 카메라가 매 프레임 움직이는 구간에서
    // 500줄을 매번 새로 긋게 된다.
    if (Math.abs(zoom - this.gridZoom) < 0.002) return;
    this.gridZoom = zoom;

    const map = this.boardMap !== null;
    const line = (px: number): number => px / zoom;
    this.grid.clear();
    this.grid.lineStyle(line(map ? GRID_PX : GRID_PX * 0.9),
      map ? COLOR.gridInk : COLOR.grid, map ? 0.55 : 0.6);
    for (let x = 0; x <= this.board.cols; x++) this.grid.lineBetween(x * CELL_W, 0, x * CELL_W, this.board.h);
    for (let y = 0; y <= this.board.rows; y++) this.grid.lineBetween(0, y * CELL_H, this.board.w, y * CELL_H);
    this.grid.lineStyle(line(GRID_PX * 2.5), map ? COLOR.gridInk : COLOR.grid, map ? 0.8 : 1)
      .strokeRect(0, 0, this.board.w, this.board.h);
  }

  /** 격자선. 배율이 바뀔 때마다 다시 긋는다 (`syncScreenScale`) */
  private grid!: Phaser.GameObjects.Graphics;
  /** 마지막으로 격자를 그린 배율. 같은 배율에서 다시 긋지 않으려고 들고 있는다 */
  private gridZoom = -1;

  // ── 카메라 (pptx 28쪽) ───────────────────────────────────────

  /**
   * 「100% 확대 비율」 = 판 전체가 캔버스에 딱 맞는 배율 (2026-08-12 확정).
   *
   * 캔버스는 게임 프레임의 정사각 칸이고 보드도 2400×2400 정사각이라(셀 96×120 × 25×20),
   * 가로를 맞추면 세로도 맞는다 — 기획 지침 「화면 가로 너비에 맞춰 체스판 크기를 정한다」.
   * 200%는 이 값의 두 배다. 그제서야 셀이 36px대가 되어 타일 위의 바·배지가 읽힌다.
   */
  /** 이 판의 칸 수와 픽셀 크기 — `create()`가 가장 먼저 채운다 */
  private board!: BoardDims;

  private get fitZoom(): number {
    return Math.min(this.scale.width / this.board.w, this.scale.height / this.board.h);
  }

  private setupCamera(): void {
    const cam = this.cameras.main;
    // setBounds를 쓰지 않는다 — 축소해서 보드가 화면보다 작아지면 Phaser가 스크롤을
    // 경계로 끌어당겨 중앙 정렬이 깨진다. 자유 카메라로 두고 중심만 맞춘다.
    // 화면 밖으로 나가지 않게 가두는 일은 `camera.ts`의 `viewOf`가 한다.
    this.resetView();
    // 창 크기가 바뀌면(회전·리사이즈) 트윈 없이 바로 다시 맞춘다.
    // 손으로 확대해 보던 중이면 건드리지 않는다.
    this.scale.on('resize', () => { if (!this.manual) this.rig.snap(this.viewOfCue(FIT_CUE)); });

    // 휠 줌 — 손으로 건드리는 순간 자동 카메라가 물러난다 (F로 되돌린다)
    this.input.on('wheel', (_p: unknown, _o: unknown, _dx: number, dy: number) => {
      this.manual = true;
      cam.setZoom(Phaser.Math.Clamp(cam.zoom * (dy > 0 ? 0.9 : 1.1), 0.15, 3));
      this.syncScreenScale();
    });
    /*
     * 드래그 스크롤 — **문턱을 넘어야 드래그로 친다.**
     *
     * 문턱이 없으면 그냥 클릭해도 손이 1~2px 흔들리는 순간 `manual`이 서고,
     * 그때부터 자동 카메라가 통째로 죽는다. 「공격할 때 확대가 안 된다」로 나타났다 —
     * 연출 큐는 멀쩡히 만들어지는데 카메라가 그걸 무시하고 있었다.
     * 터치에서는 더 심하다. 손가락은 반드시 몇 px 움직인다.
     */
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (!p.isDown || !this.dragStart) return;
      const far = Math.hypot(p.x - this.dragStart.x, p.y - this.dragStart.y) >= DRAG_THRESHOLD_PX;
      if (!far && !this.manual) return;
      this.manual = true;
      cam.scrollX -= (p.x - p.prevPosition.x) / cam.zoom;
      cam.scrollY -= (p.y - p.prevPosition.y) / cam.zoom;
    });
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => { this.dragStart = { x: p.x, y: p.y }; });
    this.input.on('pointerup', () => { this.dragStart = null; });
  }

  /** 눌린 자리. 여기서 `DRAG_THRESHOLD_PX`를 넘게 끌어야 화면 이동으로 친다 */
  private dragStart: { x: number; y: number } | null = null;
  /** 사용자가 직접 확대·이동했다 — 자동 카메라를 멈춘다. `F`로 되돌아온다. */
  private manual = false;
  /** 튜토리얼에서 적 차례 앞에 자동 포커싱을 되돌린 지 몇 ms — `null`이면 되돌리는 중이 아니다 (`refocusForEnemy`) */
  private refocusMs: number | null = null;

  /**
   * **튜토리얼에서는 적이 움직이기 전에 자동 포커싱을 켠다** (2026-11-09 기획자, 손견 판). 손으로 화면을 옮겨 둔 채(OFF)
   * 여포가 판 반대편에서 달려오자, 카메라는 호진 쪽에 그대로라 「화면이 멈췄다」로 보였다. 적의 차례(`aiThinking`)에
   * OFF면 ON으로 돌리고, 단추가 ON으로 바뀐 것이 보이고(`REFOCUS_MIN_MS`) 카메라가 판 전체에 닿을 때까지 판을 세운다 —
   * 그동안 적은 수를 두지 않는다(`Playback.hold`). 카메라는 지금 화면 자리에서 미끄러진다(`CameraRig.from`).
   * 대전에서는 안 한다 — 사람이 일부러 보고 있는 자리를 빼앗지 않는다(`focusToggle.ts` 머리).
   */
  private refocusForEnemy(deltaMs: number): void {
    if (this.registry.get('scenario') !== 'tutorial') return;
    // 되돌리는 도중에 또 화면을 잡아도 다시 되돌린다 — 손에 잡힌 동안은 카메라 장치가 안 돌아 「닿았다」가 영영 안 온다
    if (this.manual && this.playback.phase === 'aiThinking') {
      const cam = this.cameras.main;
      this.rig.from({ x: cam.scrollX + cam.width / 2, y: cam.scrollY + cam.height / 2, zoom: cam.zoom });
      this.manual = false;
      this.refocusMs = 0;
    }
    if (this.refocusMs === null) return;
    this.refocusMs += deltaMs;
    if (this.refocusMs < REFOCUS_MIN_MS || !this.rig.settled) { this.playback.hold(REFOCUS_HOLD_MS); return; }
    this.refocusMs = null;
  }
  /** 카메라가 지금 향하는 큐 — 다음 연출 계획이 「이미 거기를 보고 있는가」를 가른다(`poses.plan`) */
  private cueNow: CameraCue | null = null;
  /** 튜토리얼 안내가 떠 있는 동안 비출 칸 — 안내 층이 정하고 닫으며 비운다(`setGuideFocus`) */
  private guideFocus: Vec2 | null = null;
  setGuideFocus(cell: Vec2 | null): void { this.guideFocus = cell ? { ...cell } : null; }
  /** 튜토리얼 안내 한 장이 가리키는 판때기 자리 — 그 장이 떠 있는 동안 금빛으로 깜빡인다(`paintGuideSpots`) */
  private guideSpots: readonly TutorialSpot[] = [];
  setGuideSpots(spots: readonly TutorialSpot[]): void { this.guideSpots = [...spots]; this.paintGuideSpots(); }
  /** 튜토리얼 안내 창이 떠 있는 동안 고육지책의 물음을 미룬다 — 창이 닫히고 그 장수의 차례가 손에 들어왔을 때 묻는다 */
  holdBitterAsk(held: boolean): void { this.flow.holdBitter(held); }
  /** 튜토리얼 안내 창이 떠 있는 동안 차례 목소리를 미룬다(`voiceTurn`) */
  private voiceHeld = false;
  holdTurnVoice(held: boolean): void { this.voiceHeld = held; }
  /** 안내가 비추라는 칸에 카메라가 거의 닿았는가 — 끝까지 붙기를 기다리지 않는다 */
  get guideFocusNear(): boolean { return this.manual || this.rig.near; }
  private rig = new CameraRig();

  private viewOfCue(cue: CameraCue): ReturnType<typeof viewOf> {
    return viewOf(cue, this.fitZoom, this.scale.width, this.scale.height, this.board);
  }

  /**
   * 지금 무엇을 비춰야 하는가. 위에 있는 것이 이긴다.
   *
   * 연출 계획이 최우선인 이유는 그것만이 **시간 축을 가진** 지시이기 때문이다 —
   * 「0.4초 뒤 이 대상을 비춰라」는 아래의 상태 기반 규칙으로는 표현할 수 없다.
   *
   * **고르는 중에는 반드시 판 전체다.** 28쪽에 없는 규칙이지만 없으면 게임이 막힌다 —
   * 200%에서는 판의 4분의 1만 보이는데 이동 후보도 책략 대상도 판 반대편까지 퍼진다.
   * 안 보이는 칸은 누를 수도 없어서, 실제로 「공포」 대상 두 칸이 전부 화면 밖에 있었다.
   * 그래서 `이동`·`공격`·조준을 고르는 동안에는 100%로 물러나 판을 다 보여준다.
   */
  private wantedCue(): CameraCue {
    // 1. 연출 중 — `poses.ts`가 자세와 같은 커서 위에 짜 둔 큐
    if (this.poses.busy) {
      const cue = this.poses.camera.at(this.poses.elapsed);
      if (cue) return cue;
    }
    // 튜토리얼 안내가 비추라는 칸 — 말하는 장수 · 부표 (2026-11-10 기획자, 제갈량 판)
    if (this.guideFocus) return { from: 0, scale: SCALE_FOCUS, cell: this.guideFocus };
    // 2. 시전 확인창이 떠 있다 — **거는 대상**을 비춘다 (2026-08-12 기획자 지정)
    //    공격 확인창도 같다(4단계) — 확인창이 판 밖(`#ctx`)으로 내려가 대상을 가리지 않는다
    const confirming = this.flow.cameraFocus ? this.state.units[this.flow.cameraFocus] : undefined;
    if (confirming?.alive) return near(confirming.pos);
    // 3. 판 전체를 봐야 고를 수 있는 구간 — 후보가 판 끝까지 퍼진다
    //    · [이동]을 누른 뒤 (Rock의 이동 후보는 판 반대편까지 간다 — 4단계부터 [이동]을 눌러야 깔린다)
    //    · 칸을 고르는 책략 (「함정」처럼 빈 칸을 찍는 것)
    //    · 배치 (진영 구역 전체를 놓고 자리를 잡는다)
    //    **[이동]은 판 전체로 물러나지 않는다** (4차, 2026-12-02 기획자) — 가로 · 세로 8칸이 비치면 이동 범위가 다 든다(아래 5).
    //    판 전체는 「판 전체를 보고 대상을 고르는 기술」뿐이다.
    if (this.playback.phase === 'deploying') return FIT_CUE;
    if (this.flow.aimingTiles) return FIT_CUE;
    //    · 유닛을 조준하는 책략·고유기술 — 판 반대편의 대상도 누를 수 있게 판 전체를 비춘다.
    //      순서 판의 줄을 눌러도 대상이 된다(2026-10-06 기획자 확정 — 옛 카드 줄이 하던 일).
    //      둘레가 정해진 조준(「8방향 내 아군 1명」)은 [공격]처럼 확대한 채 고른다 — 대상이 이웃 칸이라 다 보인다 (2026-10-09)
    //      일기토 · 설전의 상대도 언제나 붙어 있다 — 거는 장수를 가운데 둔 채 고른다 (2026-12-16 기획자)
    if (this.actionMode === 'aim' && this.flow.aimRadius === null && !this.flow.choosingFoe) return FIT_CUE;
    //    · 판 어디로든 가는 [이동] — 감녕 「백기겁위영」 · 여포 「인중여포 마중적토」(`freeMove`). 평소 이동은 8칸 확대 그대로 (5차, 2026-12-03 기획자)
    if (this.actionMode === 'move' && this.state.activeUnit
      && this.state.units[this.state.activeUnit]!.statuses.some((st) => st.status === 'freeMove')) return FIT_CUE;
    //    · 멀리 닿는 [공격] — 황충 「백보천양」은 판 어디든 친다. 대상이 확대 화면 밖(세 칸 넘게)이면 판 전체 (2026-10-24)
    if (this.actionMode === 'attack' && this.state.activeUnit) {
      const me = this.state.units[this.state.activeUnit]!.pos;
      if (this.choosableCells().some((c) => Math.max(Math.abs(c.x - me.x), Math.abs(c.y - me.y)) > 3)) return FIT_CUE;
    }
    // 4. 장수 팝업이 열려 있다 (98쪽 · 6단계 확정 2) — 그 장수를 **왼쪽 가운데**로. 팝업이 오른쪽 가운데에 선다.
    //    판에서 눌렀든 순서 판의 줄로 골랐든 같다(3단계엔 줄만 카메라를 옮겼다). **고르는 중(위 3)에는 판 전체가 이긴다** —
    //    후보가 판 끝까지 퍼진다(6단계 확정 3). 팝업을 닫으면 곧바로 풀려 아래 규칙으로 돌아간다(내 차례 장수면 다시 가운데).
    const picked = this.selected && !isPrepPhase(this.playback.phase) ? this.state.units[this.selected] : undefined;
    if (picked?.alive) return { ...near(picked.pos), lean: POPUP_LEAN };
    // 4¼. 멈춘 장면 — 그 수를 둔 장수를 비춘다. 닿은 자리가 멀면(세 칸 넘게) 판 전체 (다시 보기, 2026-12-17)
    if (this.playback.frozen) {
      const by = this.actor && !isPrepPhase(this.playback.phase) ? this.state.units[this.actor] : undefined;
      if (!by) return FIT_CUE;
      const far = [...this.stillPose.keys(), ...(this.aimedAt ? [this.aimedAt] : [])].some((id) => {
        const p = this.state.units[id]!.pos;
        return Math.max(Math.abs(p.x - by.pos.x), Math.abs(p.y - by.pos.y)) > 3;
      });
      return far ? FIT_CUE : near(by.pos);
    }
    // 4½. 순서 트랙이 달리는 동안(시계가 다음 차례 시각을 뒤쫓는 중)은 카메라가 **그 자리에 머문다** — 트랙의 기물이 결승선에
    //     닿은 뒤에 그 장수에게 간다 (5차, 2026-12-03 기획자 — 엔진은 다음 차례를 이미 정해 두어 카메라가 트랙보다 먼저 가 있었다)
    //     결승선 판독(트랙 축을 0.5일로 당기는 것)이 끝나 차례 연출(`pendingGrant`)을 띄울 때까지도 머문다
    if (this.cueNow && this.state.activeUnit && (this.playback.displayTime < this.state.time || this.pendingGrant)) return this.cueNow;
    // 5. 내 차례 (28쪽 「내 캐릭터의 차례가 되어 포커스를 받았을 때」)
    //    **공격 중에도 여기 머문다** — 대상은 가까이 있다(Pawn이 가장 멀어 마름모 두 칸, 2026-09-22). 300%에서 위아래로
    //    세 칸씩 보여 닿는다 — 작은 판에서도 확대가 대전 판 기준을 넘지 않게 묶어 둔 것이 그 전제다(`viewOf`)
    //    **재생기가 아직 `awaitingInput`에 닿기 전에도** — 엔진이 내 장수에게 차례를 넘겼으면(`state.phase === 'control'`) 여기다
    //    (2026-11-25 기획자). 평상 동작이 끝난 뒤에도 대화 줄이 다 흐르거나 시계가 따라잡을 때까지 재생기는 잠깐 `advancing`이라,
    //    그 0.1~0.2초 동안 아래 6(판 전체)로 떨어져 카메라가 물러났다 다시 다가갔다.
    if (this.state.activeUnit && (this.playback.phase === 'awaitingInput' || this.myControl())) {
      const unit = this.state.units[this.state.activeUnit];
      if (unit?.alive) return near(unit.pos);
    }
    // 6. 그 밖 — 상대 차례는 그 장수를 가로 · 세로 8칸으로(4차, 2026-12-02 기획자). 아무 차례도 없이 시간이 흐를 때만 판 전체
    const other = this.state.activeUnit ? this.state.units[this.state.activeUnit] : undefined;
    if (other?.alive) return near(other.pos);
    return FIT_CUE;
  }

  /** 엔진이 차례를 넘긴 장수를 내가 부리는가 — 재생기의 걸음(`enterControl`)과 같은 셈(빼앗긴 장수는 빼앗은 쪽) */
  private myControl(): boolean {
    const side = this.playback.humanSide;
    if (!side || this.state.phase !== 'control' || !this.state.activeUnit) return false;
    const unit = this.state.units[this.state.activeUnit];
    if (!unit || unit.casting) return false;
    return playedBy(this.state, unit, side);
  }

  private syncCamera(deltaMs: number): void {
    if (this.manual) { this.cueNow = null; return; }
    const cue = this.wantedCue();
    this.cueNow = cue;
    this.rig.target(this.viewOfCue(cue));
    const view = this.rig.update(deltaMs, this.guideFocus ? GUIDE_FOLLOW_PER_SEC : undefined);
    if (!view) return;
    const cam = this.cameras.main;
    cam.setZoom(view.zoom);
    cam.centerOn(view.x, view.y);
    this.syncScreenScale();
  }

  /** 판 전체가 보이도록 되돌린다. 확대해서 헤맬 때 빠져나올 통로다. */
  resetView(): void {
    this.manual = false;
    this.rig.snap(this.viewOfCue(FIT_CUE));
    const view = this.rig.current!;
    this.cameras.main.setZoom(view.zoom);
    this.cameras.main.centerOn(view.x, view.y);
    this.syncScreenScale();
  }

  /** `tools/shot.ts`가 카메라를 직접 잡을 때. 자동 카메라를 비켜 준다. */
  debugFreeCamera(): void { this.manual = true; }

  /** 사용자가 화면을 직접 잡고 있는가 (자동 포커싱 OFF) */
  get debugManualCamera(): boolean { return this.manual; }

  /**
   * 카메라가 목표에 닿았고 연출도 끝났는가. 스모크가 클릭·판정 전에 이걸 기다린다.
   *
   * 둘을 한 값으로 묶는 이유 — 연출이 도는 동안에는 카메라가 **계획 큐**를 따라가므로,
   * 카메라만 멈췄다고 화면이 안정된 것이 아니다(다음 큐에서 또 움직인다).
   */
  get debugCameraSettled(): boolean {
    // 일회성 효과도 센다 — 책략의 애니메이션은 판을 멈추지 않으므로, 이걸 빼면
    // 스모크가 연출이 도는 한가운데에서 다음 클릭을 넣는다.
    //
    // **`playback.busy`도 센다** (2026-08-13). 대화가 연출보다 길면 판이 그만큼 더
    // 붙들려 있는데(`log.timeToDrain()`), 자세만 보고 「끝났다」고 하면 아직 멈춰 있는
    // 판에 스모크가 클릭을 넣는다.
    return !this.poses.busy && !this.playback.busy && !this.fx.active && !this.collectionFx.active
      && (this.manual || this.rig.settled);
  }

  // ── 유닛 ─────────────────────────────────────────────────────

  private createUnitView(unit: UnitState): void {
    const officer = combatantById.get(unit.officer)!;
    const key = `act:${unit.officer}`;

    // 링은 **캐릭터 뒤**다. 컨테이너의 첫째 자식이라 자연히 아래에 깔린다 —
    // 별도 depth로 빼면 이동 연출에서 캐릭터만 움직이고 링이 남는다.
    const ring = this.add.image(0, 0, '__MISSING')
      .setDisplaySize(RING_SIZE, RING_SIZE).setVisible(false);

    /*
     * **테두리는 차례인 기물에게만** (2026-08-13 기획자 지정).
     *
     * 예전에는 전원이 진영 색 테두리를 둘렀다. 그런데 판에 10명이 서면 테두리가
     * 열 개라 「지금 누구 차례인가」가 묻힌다 — 진영은 어차피 위아래로 나뉘어 있어
     * 테두리로 다시 알릴 이유가 없다. 아군 초록 · 적군 빨강, 나머지는 없다.
     */
    const border = this.add.rectangle(0, 0, CELL_W - 4, CELL_H - 4).setVisible(false);
    // 정사각 칸이라 세로에 맞춰 균등 배율로 넣는다. 가로로 조금 넘치는 부분은
    // 무기·이펙트라 투명하고, 옆 칸과 겹쳐 보이는 편이 오히려 자연스럽다.
    // 칸은 머리 위 여백만큼 길고(`FRAME_H`) 옆 여백만큼 넓다(`FRAME_W`) — 원점을 아래 정사각의 가운데에 두어 서 있는 자리는 옛 그대로
    const portrait = standArt(this.add.sprite(0, STAND_FOOT_DY, this.textures.exists(key) ? key : '__MISSING', POSE.idle));

    /*
     * **바는 HP 하나뿐이다** (2026-08-13 기획자 지정).
     *
     * MP·WT까지 세 줄을 얹으면 기본 배율(셀 30px대)에서 그림 위가 줄무늬가 된다.
     * 게다가 셋 다 카드 스트립이 더 크게 보여준다 — WT는 애초에 「판 위에서 안 보인다」는
     * 지적 때문에 카드로 옮겼던 것이고, MP는 상태 팝업이 맡는다.
     * 판 위에 남길 것은 **한눈에 봐야 하는 체력**뿐이다.
     */
    const bars: Phaser.GameObjects.Rectangle[] = [];
    const y = BAR_TOP;
    bars.push(this.add.rectangle(BAR_LEFT, y, BAR_W, BAR_H, COLOR.barBack, 0.75).setOrigin(0, 0.5));
    const hpBar = this.add.rectangle(BAR_LEFT, y, BAR_W, BAR_H, COLOR.hpFull).setOrigin(0, 0.5);
    bars.push(hpBar);

    // 배지 (GDD §3.10). 상태이상 종류가 22가지라 타일에서는 **개수만 점으로** 찍고,
    // 무엇이 걸렸는지는 상태 팝업이 이름으로 적는다.
    //
    // **글자 배지는 전부 뺐다** (2026-08-13 기획자 지정) — 이름·기물(`조조·K`)과
    // 급·레벨(`S1`)이 그림을 덮고 있었다. 기본 배율에서는 어차피 읽히지 않고,
    // 확대하면 카드 스트립이 같은 것을 더 크게 보여준다.
    const skillBadge = this.add.circle(BADGE.left + 4, BADGE.top, 4.5, COLOR.skillReady)
      .setStrokeStyle(1, 0x0b0d10).setVisible(false);
    // 「세는」 상태(삼고초려 표식 · AT 누적 · 다음 공격 즉사)는 동그라미 자리에 숫자 알약으로 (2026-10-08)
    const counterPill = this.add.graphics().setVisible(false);
    const counterText = this.add.text(BADGE.left, BADGE.top, '', {
      fontFamily: 'ui-monospace, Consolas, monospace', fontSize: '15px', fontStyle: 'bold', color: '#ffffff',
    }).setOrigin(0, 0.5).setStroke('#000000', 3).setVisible(false);
    const dots = this.add.graphics();
    const markTag = this.add.image(0, -CELL_H / 2 + DEATH_MARK_SIZE / 2 - 2, this.textures.exists('deathMark') ? 'deathMark' : '__MISSING')
      .setDisplaySize(DEATH_MARK_SIZE, DEATH_MARK_SIZE).setVisible(false);

    const container = this.add.container(0, 0,
      [ring, portrait, border, ...bars, skillBadge, counterPill, counterText, dots, markTag]).setDepth(10);
    this.views.set(unit.id, { container, ring, portrait, border, hpBar, skillBadge, counterPill, counterText, dots, markTag });
  }

  /**
   * 지형 그림을 권위 상태에 맞춘다 (2026-08-14).
   *
   * 지형은 판이 도는 중에 생기고 사라진다 — 「화계」·「수성지주」가 만들고
   * 「진화」가 걷는다(수계·매립은 2026-09-03에 지웠다). 그래서 처음 한 번 그리고 마는 것이 아니라 **`state.terrain`을
   * 그대로 따라간다**: 있는 칸은 만들고, 없어진 칸은 치운다.
   *
   * 그림을 못 받았으면 조용히 넘어간다 — 에셋은 리포에 없어서 받아 오기 전에는 404다.
   * 무슨 지형이 어디에 생겼는지는 말풍선이 여전히 문장으로 알려 준다.
   */
  private syncTerrain(): void {
    const live = new Set<string>();
    for (const tile of this.state.terrain ?? []) {
      if (tile.hidden) continue;   // 지도에 이미 그려진 강 — 판정만 있다
      const key = `${tile.pos.x},${tile.pos.y}`;
      const art = terrainArt(tile);
      const texture = `terrain:${art}`;
      if (!this.textures.exists(texture)) continue;
      // 성채 조각만 칸을 꽉 채운다 — `terrain.ts`의 `isFortArt` 주석 참조.
      const [w, h] = isFortArt(art) ? [CELL_W, CELL_H] : [TERRAIN_SIZE, TERRAIN_SIZE];
      live.add(key);
      let img = this.terrainViews.get(key);
      if (!img) {
        const p = cellCenter(tile.pos.x, tile.pos.y, this.board);
        img = this.add.image(p.x, p.y, texture).setDepth(3).setAlpha(TERRAIN_ALPHA);
        img.setDisplaySize(w, h);
        this.terrainViews.set(key, img);
      } else if (img.texture.key !== texture) {
        // 같은 칸의 지형이 바뀔 수 있다 (「진화」로 걷고 그 자리에 다시 「화계」를 놓는 식).
        // `setTexture`는 크기를 원본 픽셀로 되돌리므로 곧바로 다시 잡아 준다.
        img.setTexture(texture).setDisplaySize(w, h);
      }
      // 텍스처 이름은 이제 조각 이름(`fort/n-p1`)이라 지형 id가 안 남는다.
      // 스모크가 「엔진과 화면이 같은 칸을 보는가」를 물으므로 여기 적어 둔다.
      img.setData('terrain', tile.terrain);
    }
    for (const [key, img] of this.terrainViews) {
      if (live.has(key)) continue;
      img.destroy();
      this.terrainViews.delete(key);
    }
  }

  /** 판에 세운 군량고 — 진영 → 그림(받침 · 건물). 그림을 못 받았으면 받침만 선다 */
  private readonly depotViews = new Map<Side, { base: Phaser.GameObjects.Ellipse; art: Phaser.GameObjects.Image | null; pos: Vec2 }>();

  /**
   * 군량고를 세운다 (2026-10-19, GDD §3.9). 자리는 엔진의 `supplyDepotOf()` 하나가 정하고 판 내내 안 바뀐다 —
   * 그래서 지형처럼 상태를 따라가지 않고 한 번 세운다. 도적떼 판에는 없다.
   *
   * 층은 지형(3) 위 · 이동 힌트(5) 아래인 4다 — 화계가 그 칸에 깔려도 군량고가 가려지지 않고,
   * 「여기로 갈 수 있다」 칠은 그 위에 얹힌다. 장수(10)는 언제나 그 위에 선다(지키는 장수가 보여야 한다).
   * 그림을 못 받았어도(에셋은 리포에 없다) **진영 색 받침은 선다** — 목표 칸이 아예 안 보이면 안 된다.
   */
  private drawSupplyDepots(): void {
    for (const side of SIDES) {
      const pos = supplyDepotOf(this.state, side);
      if (!pos) continue;
      const c = cellCenter(pos.x, pos.y, this.board);
      const base = this.add.ellipse(c.x, c.y + CELL_H * 0.28, CELL_W * 0.92, CELL_H * 0.34,
        side === 'P1' ? COLOR.p1 : COLOR.p2, SUPPLY_BASE_ALPHA).setDepth(4);
      const art = this.textures.exists(`terrain:${SUPPLY_ART}`)
        // 바닥은 옛 자리(칸 가운데 + 0.1칸 + 옛 크기 94의 반)에 두고 위로 키운다 — 지붕이 칸 윗선을 살짝 넘어도 된다(2026-12-15 기획자)
        ? this.add.image(c.x, c.y + CELL_H * 0.1 + 47, `terrain:${SUPPLY_ART}`).setOrigin(0.5, 1).setDisplaySize(SUPPLY_SIZE, SUPPLY_SIZE).setDepth(4)
        : null;
      this.depotViews.set(side, { base, art, pos });
    }
  }

  /** 군량고 칸이면 그 주인 진영 */
  private depotAt(cell: Vec2): Side | null {
    for (const [side, v] of this.depotViews) if (v.pos.x === cell.x && v.pos.y === cell.y) return side;
    return null;
  }

  /** 탈취한 순간 — 그 군량고가 한 번 크게 뛰고 받침이 승자 색으로 바뀐다 */
  private pulseDepot(cell: Vec2, winner: Side | null): void {
    const side = this.depotAt(cell);
    const v = side ? this.depotViews.get(side) : undefined;
    if (!v) return;
    if (winner) v.base.setFillStyle(winner === 'P1' ? COLOR.p1 : COLOR.p2, 0.85);
    if (v.art) {
      const sx = v.art.scaleX;
      const sy = v.art.scaleY;
      this.tweens.add({ targets: v.art, scaleX: sx * 1.25, scaleY: sy * 1.25, duration: 260, yoyo: true, repeat: 1, ease: 'Sine.easeOut' });
    }
  }

  /**
   * 회복 반짝임 (2026-11-02 기획자) — 받는 장수 위에서 `ms` 동안 돈다. 초록은 HP 회복, 금빛은 배지 없이 잠깐 좋아진 것
   * (WT 감소 · 디버프 해제). 시각과 색은 `poses.ts`의 `healGlint`가 정한다.
   *
   * 그림은 8칸(`tools/build_status_fx.py`의 `LINE_STRIPS`) — 피어오르기 0~3 → 한창 3·4·5·4를 되풀이 → 사그라들기 5~7.
   * 길이가 수마다 달라(곁이면 약 3초, 멀면 짧다) 가운데만 늘였다 줄인다. 그림이 없으면 아무것도 안 띄운다.
   */
  private healGlint(unit: UnitId, ms: number, kind: GlintKind): void {
    const view = this.views.get(unit);
    const key = `vfx:heal-${kind}`;
    this.debugHealGlints.push({ unit, ms, kind });
    if (!view || !this.textures.exists(key)) return;
    const tex = this.textures.get(key);
    if (!tex.has('f7')) {
      const h = tex.getSourceImage().height;
      for (let i = 0; i < 8; i++) tex.add(`f${i}`, 0, i * h, 0, h, h);
    }
    const side = CELL_H * 0.76;   // 1.35 → 0.95(70%, 2026-11-02) → 0.76(80%, 2026-11-03) — 기획자: 별빛이 과하게 컸다
    const fx = this.add.sprite(view.container.x, view.container.y - CELL_H * 0.12, key, 'f0')
      .setDisplaySize(side, side).setDepth(11);
    const RISE = [0, 1, 2, 3];
    const PEAK = [3, 4, 5, 4];
    const FADE = [5, 6, 7];
    const STEP = 110;
    const holdMs = Math.max(0, ms - (RISE.length + FADE.length) * STEP);
    const t0 = this.time.now;
    const tick = this.time.addEvent({
      delay: 40, loop: true, callback: () => {
        const t = this.time.now - t0;
        let frame: number;
        if (t < RISE.length * STEP) frame = RISE[Math.floor(t / STEP)]!;
        else if (t < RISE.length * STEP + holdMs) frame = PEAK[Math.floor((t - RISE.length * STEP) / 140) % PEAK.length]!;
        else {
          const k = Math.floor((t - RISE.length * STEP - holdMs) / STEP);
          if (k >= FADE.length) { tick.remove(); fx.destroy(); return; }
          frame = FADE[k]!;
        }
        fx.setFrame(`f${frame}`).setPosition(view.container.x, view.container.y - CELL_H * 0.12);
      },
    });
  }

  /**
   * **시간이 깎거나 채우는 HP** (2026-11-09 기획자) — 성채 · 성지의 회복(`terrain:holy`)은 초록 반짝임 + 초록 「+1」,
   * 식소사번 · 질병 · 탈진(`dot`)은 즉사 아이콘 + 빨간 「-1」, 화소연영(`dot` 중 최대 HP 비율)과 화계 칸(`terrain:fire`)은
   * 불 그림 + 빨간 숫자. 1초 동안 장수 위에 겹쳐 뜬다. 숫자는 이벤트의 `delta` 그대로다 — 화소연영은 최대 HP의 10%라 1보다 클 수 있다.
   * 이벤트에 시각이 없어(시간 경과 한 통에 함께 온다) HP 막대가 바뀌는 순간에 띄운다.
   */
  private tickPopup(unit: UnitId, delta: number, kind: TickKind, delayMs: number): void {
    this.debugTickPopups.push({ unit, delta, kind });
    this.time.delayedCall(delayMs, () => {
      const view = this.views.get(unit);
      if (!view) return;
      // 판 전체를 비출 때(배율 0.3 안팎)도 숫자가 읽히게 — 화면에서 TICK_TEXT_SCREEN_PX 아래로 줄지 않는다(확대해 있으면 월드 크기 그대로)
      const zoom = this.cameras.main.zoom || 1;
      const x = view.container.x;
      const y = view.container.y - CELL_H * 0.2;
      let icon: Phaser.GameObjects.Image | null = null;
      if (kind === 'heal') this.healGlint(unit, TICK_POPUP_MS, 'green');
      else {
        const key = kind === 'fire' ? `terrain:${TERRAIN_ART.fire}` : kind === 'wire' && this.textures.exists('terrain:wire') ? 'terrain:wire' : TICK_HURT_KEY;
        if (this.textures.exists(key)) {
          const side = CELL_H * 0.5;
          icon = this.add.image(x, y, key).setDisplaySize(side * 0.7, side * 0.7).setDepth(11).setAlpha(0);
          this.tweens.add({ targets: icon, alpha: 0.95, displayWidth: side, displayHeight: side, duration: 160, ease: 'Back.easeOut' });
          this.tweens.add({ targets: icon, alpha: 0, delay: TICK_POPUP_MS - 300, duration: 300, onComplete: () => icon?.destroy() });
        }
      }
      const px = Math.max(34, TICK_TEXT_SCREEN_PX / zoom);
      const text = this.add.text(x, y, `${delta > 0 ? '+' : ''}${delta}`, {
        fontFamily: serifFont(), fontSize: `${Math.round(px)}px`, fontStyle: 'bold',
        color: kind === 'heal' ? '#7dff8a' : '#ff4a3d', stroke: '#000000', strokeThickness: Math.round(px * 0.18),
      }).setOrigin(0.5).setDepth(12);
      this.tweens.add({ targets: text, y: y - CELL_H * 0.28, duration: TICK_POPUP_MS, ease: 'Sine.easeOut' });
      this.tweens.add({ targets: text, alpha: 0, delay: TICK_POPUP_MS - 300, duration: 300, onComplete: () => text.destroy() });
    });
  }

  /** 테스트 하네스 — 띄운 시간 HP (`tickPopup`) */
  debugTickPopups: { unit: UnitId; delta: number; kind: TickKind }[] = [];

  /**
   * 부표 — 튜토리얼 방통 판(2026-11-02). 적의 배를 끌어올 자리를 가리킬 뿐 판정은 없다(`bootBattle`의 `buoys`).
   * 지형(3) 위 · 장수(10) 아래라 배가 올라서면 가려진다. 그림은 `assets/icons/map/부표.png` → `public/terrain/buoy.png`(`build_terrain.py`의 `PROPS`).
   */
  private drawBuoys(): void {
    const buoys = (this.registry.get('buoys') as readonly Vec2[] | undefined) ?? [];
    if (!buoys.length) return;
    // 그림이 없으면(에셋을 안 받았으면) 안 세운다 — 무엇을 할지는 안내가 말한다
    if (!this.textures.exists('terrain:buoy')) return;
    const size = Math.min(CELL_W, CELL_H) * 0.95;
    for (const b of buoys) {
      const { x, y } = cellCenter(b.x, b.y, this.board);
      this.add.image(x, y, 'terrain:buoy').setDisplaySize(size, size).setDepth(4);
    }
    this.debugBuoys = buoys.length;
  }

  /**
   * 철조망 — 도적단 퇴치 판의 한 행 전체(2026-12-14, `RAID_WIRE_ROW`). 넘는 도적만 HP 절반을 잃는다(엔진의 `crossWire`).
   * 부표와 같은 자리(지형 위 · 장수 아래). 가로 띠 그림 하나를 행 전체에 되풀이해 깐다(`TileSprite`) — 칸 높이의 `WIRE_H`.
   * 칸마다 정사각으로 깔았더니 띠가 칸 높이의 1/4뿐이라 판 전체를 비출 때 점선으로 사라졌다.
   * 그림은 `assets/icons/new/철조망_전투판 위 한칸용.png` → `public/terrain/wire.png`(`build_terrain.py`의 `STRIPS`).
   */
  private drawWire(): void {
    const row = this.registry.get('wireRow');
    if (typeof row !== 'number' || !this.textures.exists('terrain:wire')) return;
    const src = this.textures.get('terrain:wire').getSourceImage() as { width: number; height: number };
    const h = CELL_H * WIRE_H;
    const { y } = cellCenter(0, row, this.board);
    this.add.tileSprite(0, y, this.board.w / (h / src.height), src.height, 'terrain:wire')
      .setOrigin(0, 0.5).setScale(h / src.height).setDepth(4);
    this.debugWire = this.board.cols;
  }

  /** 스모크가 읽는다 — 판에 깐 철조망 칸 수 */
  debugWire = 0;

  /** 판 도중에 부표를 더 세운다 — 안내의 그 차례가 열릴 때(`GuideTurn.buoys`, 2026-11-10 제갈량 판) */
  placeBuoys(buoys: readonly Vec2[]): void {
    if (!this.textures.exists('terrain:buoy')) return;
    const size = Math.min(CELL_W, CELL_H) * 0.95;
    for (const b of buoys) {
      const { x, y } = cellCenter(b.x, b.y, this.board);
      const img = this.add.image(x, y, 'terrain:buoy').setDisplaySize(size * 0.4, size * 0.4).setDepth(4).setAlpha(0);
      this.tweens.add({ targets: img, alpha: 1, displayWidth: size, displayHeight: size, duration: 500, ease: 'Back.easeOut' });
    }
    this.debugBuoys += buoys.length;
  }

  /** 스모크가 읽는다 — 판에 세운 부표 수 */
  debugBuoys = 0;

  /**
   * 장면의 불길 (2026-11-02, 방통 판) — 화계 그림을 장수 **앞에** 겹쳐 띄운다(지형의 화계는 장수 밑에 깔린다).
   * 시각은 `poses.ts`의 `burn` 큐 · 그 장수가 쓰러져 사라질 때 함께 치운다(`syncUnits`).
   */
  private burn(unit: UnitId): void {
    const view = this.views.get(unit);
    const key = `terrain:${TERRAIN_ART.fire}`;
    this.debugBurns.push(unit);
    if (!view || this.burnViews.has(unit) || !this.textures.exists(key)) return;
    const size = Math.min(CELL_W, CELL_H) * 0.95;
    const img = this.add.image(view.container.x, view.container.y + CELL_H * 0.12, key)
      .setDisplaySize(size, size).setDepth(11).setAlpha(0);
    this.tweens.add({ targets: img, alpha: 0.95, duration: 260 });
    this.tweens.add({ targets: img, scaleY: img.scaleY * 1.12, duration: 420, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    this.burnViews.set(unit, img);
  }

  private burnViews = new Map<UnitId, Phaser.GameObjects.Image>();
  /** 스모크가 읽는다 — 불길이 붙은 장수 */
  debugBurns: UnitId[] = [];

  /** 스모크가 읽는다 — 반짝임이 누구에게 몇 ms 돌았나 */
  debugHealGlints: { unit: UnitId; ms: number; kind: GlintKind }[] = [];

  /** 스모크가 읽는다 — 엔진의 군량고 자리와 화면의 것이 같은가, 그림까지 섰는가 */
  debugSupplyDepots(): { side: Side; x: number; y: number; art: boolean; color: number; alpha: number; scale: number }[] {
    // `scale`은 처음 크기에 대한 배율 — 탈취 장면에서 군량고가 뛰는지 본다(그림이 없으면 1)
    return [...this.depotViews].map(([side, v]) => ({
      side, x: v.pos.x, y: v.pos.y, art: v.art !== null,
      color: v.base.fillColor, alpha: v.base.fillAlpha,
      scale: v.art ? v.art.displayWidth / SUPPLY_SIZE : 1,
    }));
  }

  /** 판이 끝나 결과로 넘긴 시각(`performance.now()`) — 탈취 장면이 그 앞에서 머무는지 스모크가 잰다 */
  debugFinishedAt: number | null = null;

  /** 지금 판에 그려진 지형 칸. 엔진 상태와 어긋나면 화면이 거짓말을 하는 것이다. */
  debugTerrainTiles(): { x: number; y: number; terrain: string }[] {
    return [...this.terrainViews.entries()].map(([key, img]) => {
      const [x, y] = key.split(',');
      return { x: Number(x), y: Number(y), terrain: String(img.getData('terrain')) };
    });
  }

  /** 권위 상태를 화면에 반영한다. 상태가 바뀔 때마다 호출된다. */
  syncUnits(): void {
    this.syncTerrain();
    this.ringsSwapping = false;
    for (const unit of Object.values(this.state.units)) {
      const view = this.views.get(unit.id);
      if (!view) continue;
      if (this.hiddenUnits.has(unit.id)) { view.container.setVisible(false); continue; }
      // 쓰러진 유닛도 **점멸이 끝날 때까지는 남는다.** 엔진은 이미 죽었다고 하지만
      // 화면은 피격 칸을 세 번 깜빡인 뒤에 치운다 (기획자 확정 2026-08-11).
      // 멈춘 장면에서는 그 수에 쓰러진 장수를 흐리게 남긴다 — 무엇이 맞았는지 빈 칸이 되지 않게 (2026-12-17)
      const fallen = !unit.alive && this.stillPose.has(unit.id);
      if (!unit.alive && !fallen && !this.poses.isFading(unit.id)) {
        view.container.setVisible(false);
        this.burnViews.get(unit.id)?.destroy();
        this.burnViews.delete(unit.id);
        continue;
      }

      // 이동 연출 중에는 권위 좌표가 아니라 밟고 있는 칸을 보여준다
      const at = this.poses.cellOf(unit.id) ?? unit.pos;
      const p = cellCenter(at.x, at.y, this.board);
      if (!this.retreated.has(unit.id)) view.container.setPosition(p.x, p.y);
      view.container.setVisible(true);
      view.container.setAlpha(fallen ? 0.45 : this.poses.alphaOf(unit.id));
      /*
       * **시전 중에는 책략 자세로 서 있는다** (기획자 지정 2026-09-07).
       *
       * 연출 큐(`poses`)가 아니라 **상태**에서 나온다 — 시전은 `castDelay`(30)
       * 동안 이어지고 그 사이 다른 유닛들의 턴이 여럿 지나가므로, 한 통의
       * 연출 트랙으로는 못 버틴다. 지속형 링이 상태를 매 프레임 다시 묻는 것과
       * 같은 이유다(`visualEffect.ts` 머리말).
       *
       * 연출 큐가 할 말이 있으면 그쪽이 이긴다 — 시전 중에 얻어맞으면 피격
       * 그림이 떠야지 책략 자세로 맞고 있으면 안 된다.
       */
      const posed = this.poses.frameOf(unit.id);
      const frame = this.stillPose.get(unit.id) ?? (posed === POSE.idle && unit.casting ? POSE.cast : posed);
      view.portrait.setFrame(frame);
      /*
       * **움직이는 장수는 한 층 위에** (2026-11-16 기획자). 치켜든 무기가 머리 위 여백으로 칸 위에 나가는데,
       * 장수는 다 같은 층(10)이라 윗줄 장수가 나중에 만들어졌으면 그 무기를 덮는다. 평상 자세로 돌아오면 내려간다.
       */
      const depth = frame === POSE.idle ? 10 : 10.5;
      if (view.container.depth !== depth) view.container.setDepth(depth);
      // 그림은 전원 오른쪽을 본다 — 화면 왼쪽을 볼 때만 뒤집는다 (`poses.ts`의 `Facing`, 2026-10-10). 돌려 그린 판은 좌우가 반대다
      view.portrait.setFlipX(screenDir(this.poses.facingOf(unit.id), this.board) < 0);

      // **게이지는 피격 그림과 함께 움직인다** (기획자 지적 2026-08-13).
      // 엔진은 판정을 이미 끝냈으므로 `unit.hp`는 맞은 뒤 값이다 — 아직 오지 않은
      // 변화분을 도로 빼면 「맞기 전」 값이 된다. 카드 스트립도 같은 보정을 쓴다.
      const shownHp = this.poses.shownHp(unit);
      const ratio = shownHp / unit.maxHp;
      view.hpBar.width = BAR_W * ratio;
      view.hpBar.fillColor = ratio > 0.34 ? COLOR.hpFull : COLOR.hpLow;

      /*
       * **테두리는 차례인 기물에게만** (2026-08-13 기획자 지정).
       * 아군(사람이 조작하는 쪽) 초록 · 적군 빨강. 나머지는 아예 그리지 않는다.
       *
       * 조종당하는 중이면(「초선」·「삼고초려」) **지휘하는 쪽** 기준으로 색을 고른다 —
       * 소속은 그대로여도 지금 그 수를 두는 것은 조종자라서다.
       * 배치 중에 고른 기물도 테두리를 준다. 안 그러면 어느 것을 옮기는 중인지 안 보인다.
       * **우리 편 차례의 초록 테두리는 걷었다** (2026-10-09 기획자 지정) — 카메라가 그 장수를 비추고 아래 칸이 그 장수를 그린다.
       */
      const active = this.state.activeUnit === unit.id;
      const commander = unit.control
        ? this.state.units[unit.control.by]?.side ?? unit.side
        : unit.side;
      // 관전이면 판정 주체가 고른 쪽(리플레이는 방어자 · 그 밖에는 남군)을 「아군」 자리로 둔다
      const mine = commander === this.playback.viewSide;
      const picked = (active && !mine) || this.deploying === unit.id;
      view.border.setVisible(picked);
      if (picked) view.border.setStrokeStyle(4, mine ? COLOR.p1 : COLOR.p2);

      this.syncBadges(unit, view);
      this.syncRing(unit, view);
    }
    this.drawHints();
  }

  /**
   * 지속형 시각 효과 링 (2026-08-13). 무엇을 깔지는 `visualEffect.ts`가 정한다.
   *
   * 겹치면 3초씩 돌리고 1초 페이드로 잇는다(`ringAt`, 2026-10-08 기획자 지정). **줄여서 겹쳐 놓지 않는다** —
   * 링이 전부 도넛이라 80%·60%로 줄이면 안쪽 링이 캐릭터 몸에 가려 안 보인다.
   * 몇 개가 걸렸는지는 우상·우하의 점 배지가 이미 알려 준다.
   *
   * **매 프레임 다시 묻는다.** 오라 링은 *다른* 유닛이 움직이면 붙었다 떨어졌다
   * 하는데 이 유닛의 상태는 하나도 안 바뀐다 — `statusChips.ts`의 `auraKey`가
   * 같은 이유로 있다.
   */
  /**
   * 차례 표지를 차례 장수 머리 위에 세운다. 매 프레임 — 내 입력을 기다리는 동안, **서 있는 자세일 때만**
   * (걷는 미리보기 · 공격 연출 중에는 장수를 따라다니며 흔들리면 어지럽다). 팽이처럼 돌며 공처럼 튄다.
   */
  /**
   * 내 장수가 차례를 받아 포커스를 받았을 때(28쪽) 그 장수의 목소리를 **한 번** 튼다 (2026-10-20 기획자 지정).
   * 차례 표지와 같은 때다 — 입력을 기다리고, 연출이 끝났고, 내가 부리는 장수다(매혹으로 부리는 적 장수도 말한다).
   * 상대 차례 · AI 차례는 `awaitingInput`이 아니라 여기 안 온다.
   */
  private voiceTurn(atPose = false): void {
    if (this.voicedSerial === this.turnSerial) return;
    // 차례 연출(카메라 → 평상 동작)이 아직 안 짜였다 — 목소리는 평상 동작과 함께 난다(`turnStart` 큐, 2026-12-14 기획자).
    // 예전에는 시계가 따라잡은 프레임에 여기서 먼저 울리고, 다음 프레임에야 카메라 · 평상 동작이 짜여 「음성 → 포커스 → 동작」이었다
    if (this.pendingGrant) return;
    // 튜토리얼 안내 창이 떠 있다 — 창이 닫히고 카메라가 그 장수에게 돌아온 뒤에 말한다(2026-11-10 기획자, 제갈량 판: 주유가 말하는 동안
    // 제갈량의 「모든 것은 계산대로」가 들렸다)
    if (this.voiceHeld) return;
    // 큐에서 부를 때는 그 연출이 도는 중이라 `busy`다 — 그때는 연출이 끝나기를 안 기다린다
    if (this.playback.phase !== 'awaitingInput' || (this.playback.busy && !atPose)) return;
    const u = this.state.activeUnit ? this.state.units[this.state.activeUnit] : undefined;
    if (!u?.alive) return;
    if (!playedBy(this.state, u, this.playback.humanSide)) return;
    this.voicedSerial = this.turnSerial;
    this.debugVoiced.push({ officer: u.officer, underGuide: !!document.querySelector('[data-modal="tutorialGuide"]') });
    playTurnVoice(u.officer);
  }

  private placeTurnMarker(): void {
    const marker = this.turnMarker;
    if (!marker) return;
    const id = this.playback.phase === 'awaitingInput' && !this.playback.busy ? this.state.activeUnit : null;
    const u = id ? this.state.units[id] : undefined;
    const view = id ? this.views.get(id) : undefined;
    const show = !!u && !!view && view.container.visible && playedBy(this.state, u, this.playback.humanSide)
      && this.poses.frameOf(u.id) === POSE.idle;
    marker.setVisible(show);
    if (!show) return;
    const lift = TURN_MARKER_BOUNCE * Math.abs(Math.sin((this.ringClockMs / TURN_MARKER_BOUNCE_MS) * Math.PI));
    marker.setPosition(view!.container.x, view!.container.y - (CELL_H - 10) / 2 - TURN_MARKER_SIZE / 2 - lift);
    // 팽이 — 가로 폭이 1 → 0 → 뒤집힘 → 0 → 1. 폭이 0에 가까우면 사라져 보이므로 바닥을 조금 남긴다
    // **뒤집기는 음수 배율로** — `setFlipX`는 기준점이 아니라 그림 칸 한가운데를 축으로 뒤집어 칼날이 옆으로 튀었다
    const face = Math.cos((this.ringClockMs / TURN_MARKER_SPIN_MS) * Math.PI * 2);
    const width = Math.max(Math.abs(face), 0.08) * Math.sign(face || 1);
    const base = TURN_MARKER_SIZE / marker.height;
    const shade = Math.round(255 * (TURN_MARKER_EDGE_SHADE + (1 - TURN_MARKER_EDGE_SHADE) * Math.abs(face)));
    marker.setScale(base * width, base).setTint(Phaser.Display.Color.GetColor(shade, shade, shade));
  }

  /** 떠 있는 링마다 — 돌고, 줄었다 돌아오고, 흐려졌다 돌아온다 (`RING_SPIN_MS` 위 주석). 매 프레임 */
  private breatheRings(): void {
    const t = this.ringClockMs;
    const breath = (1 - Math.cos((t / RING_BREATH_MS) * Math.PI * 2)) / 2;      // 0 → 1 → 0
    const size = RING_SIZE * (1 - RING_BREATH_SCALE * breath);
    const fade = 1 - RING_BREATH_FADE * breath;
    const turn = ((t % RING_SPIN_MS) / RING_SPIN_MS) * Math.PI * 2;
    for (const view of this.views.values()) {
      const ring = view.ring;
      if (!ring.visible) continue;
      ring.setRotation(turn).setDisplaySize(size, size).setAlpha(((ring.getData('baseAlpha') as number | undefined) ?? 1) * fade);
    }
  }

  private syncRing(unit: UnitState, view: UnitView): void {
    // 이번 그리기에서 링이 둘 이상인 장수가 있었는가 — `update()`가 페이드를 위해 매 프레임 다시 그릴지 정한다
    // 방금 걸린 디버프는 `poses`가 「맞는」 시각으로 정한 순간까지 감춘다 — `state`는
    // 판정이 이미 끝난 값이라 그대로 그리면 카메라가 도착하기도 전에 띠가 먼저 뜬다
    // (기획자 지적 2026-08-26, `poses.ts`의 `HideCue` 참조).
    // 「선공」 · 「함정」처럼 즉시 끝나는 WT 보정은 엔진에 흔적이 없어 화면이 물고 있는다 — 같은 순서에 끼운다
    const rings = ringsOn(this.state, unit, this.pendingRings.get(unit.id))
      .filter((v) => !this.poses.isHidden(unit.id, v));
    if (rings.length > 1) this.ringsSwapping = true;

    const shown = ringAt(rings, this.ringClockMs);
    const key = shown ? `vfx:${shown.vfx}` : null;
    // 그림을 못 받았으면(에셋은 리포에 없다) 조용히 접는다 — 판이 무너지면 안 된다
    if (!key || !this.textures.exists(key)) {
      view.ring.setVisible(false);
      return;
    }
    if (view.ring.texture.key !== key) view.ring.setTexture(key).setDisplaySize(RING_SIZE, RING_SIZE);
    // 4칸 띠인 링만 칸을 넘긴다 — 정지 이미지는 `animatedRingKeys`에 없어 그대로 둔다.
    if (this.animatedRingKeys.has(key)) view.ring.setFrame(ringFrame(this.ringClockMs, RING_FRAMES));
    // 바탕 불투명도(스왑 페이드)만 적어 두고, 숨쉬기는 매 프레임 `breatheRings()`가 그 위에 얹는다
    view.ring.setData('baseAlpha', shown!.alpha);
    view.ring.setAlpha(shown!.alpha).setVisible(true);
  }

  /**
   * 지속형 링 중 2×2를 4칸으로 편 그림(`tools/build_status_fx.py`의 `-new` 소스,
   * 2026-09-01 「불꽃」류 시범)을 찾아 낱장으로 잘라 둔다.
   *
   * 목록을 따로 두지 않고 **폭이 높이의 4배인가**로 스스로 판별한다 — 알파벳
   * 일회성 띠(`ui/burstFx.ts`)와 같은 규약이라 여기서도 통한다. 목록을 두면
   * 그림을 갈아 끼울 때(정지 ↔ 애니메이션) 코드도 같이 고쳐야 하는데, 자주
   * 잊는 자리가 될 게 뻔하다.
   */
  private sliceAnimatedRings(): void {
    for (const key of this.textures.getTextureKeys()) {
      if (!key.startsWith('vfx:') || this.animatedRingKeys.has(key)) continue;
      const src = this.textures.get(key).source[0];
      if (!src || src.height === 0 || src.width !== src.height * RING_FRAMES) continue;
      const tex = this.textures.get(key);
      for (let i = 0; i < RING_FRAMES; i++) tex.add(i, 0, i * src.height, 0, src.height, src.height);
      this.animatedRingKeys.add(key);
    }
  }

  /**
   * 지금 **화면에 그려지는** 칸. 권위 좌표(`unit.pos`)와 다를 수 있다 —
   * 걷는 중이거나, 연출이 시작되기 전에 붙들려 있는 동안이다.
   *
   * 「도착지에 한 번 떴다가 출발점으로 되돌아간다」 같은 어긋남은 **스크린샷 한 장으로
   * 검증할 수 없다.** 프레임마다 이 값을 찍어 시계열로 봐야 잡힌다.
   */
  debugPoseCell(unitId: UnitId): Vec2 | null { return this.poses.cellOf(unitId); }

  /** 아직 못 내보낸 대화 줄 수. 연출이 대화를 앞질렀는지 재는 자리다. */
  get debugLogPending(): number { return this.log.pending; }

  /** 스모크·테스트가 읽는 자리 — 지금 이 유닛에 걸린 링 목록 */
  debugRings(unitId: UnitId): string[] {
    const unit = this.state.units[unitId];
    return unit ? ringsOn(this.state, unit) : [];
  }

  /**
   * 배지 4종 — 좌상 고유기술 / 우상 버프 / 좌하 급+레벨 / 우하 디버프 (GDD §3.10).
   *
   * 버프·디버프는 **개수만 점으로** 찍는다. 상태이상이 22종이라 타일에 이름을 넣을 자리가
   * 없고, 기본 줌에서는 셀이 30px대라 글자가 어차피 뭉갠다. 무엇이 걸렸는지는 제어 모달이 맡는다.
   * 버프/디버프 판정은 **엔진의 `STATUS_META`**를 그대로 쓴다 — 화면이 스스로 나누지 않는다.
   */
  private syncBadges(unit: UnitState, view: UnitView): void {
    const officer = combatantById.get(unit.officer)!;

    // 「세는」 상태가 있으면 동그라미 대신 숫자 알약 — 고유기술이 없는 장수(삼고초려를 맞은 C · D급)도 뜬다
    const counter = counterOn(unit);
    view.counterPill.setVisible(!!counter);
    view.counterText.setVisible(!!counter);
    if (counter) {
      if (view.counterText.text !== counter.text) view.counterText.setText(counter.text);
      const w = view.counterText.width + 8;
      const h = 18;
      view.counterPill.clear()
        .fillStyle(counter.kind === 'debuff' ? COLOR.debuff : COLOR.skillReady, 1)
        .fillRoundedRect(BADGE.left - 4, BADGE.top - h / 2, w, h, h / 2)
        .lineStyle(1.5, 0x0b0d10, 1)
        .strokeRoundedRect(BADGE.left - 4, BADGE.top - h / 2, w, h, h / 2);
    }
    // **고유기술 동그라미 · 버프/디버프 점은 걷었다** (2026-10-09 기획자 지정, pptx 105쪽) — 판 위 장수의 왼쪽 위에는
    // 세는 상태의 숫자 알약 · 링만 남는다. 고유기술 상태와 걸린 상태는 장수 패널의 고유기술 라벨 · 엠블럼이 맡는다
    view.skillBadge.setVisible(false);

    view.markTag.setVisible(this.textures.exists('deathMark') && unit.statuses.some((s) => s.status === 'deathMark'));

    let buffs = 0;
    let debuffs = 0;
    for (const s of unit.statuses) {
      if (STATUS_META[s.status].kind === 'buff') buffs++;
      else debuffs++;
    }
    // 조종당하는 중이면 디버프 하나로 친다 — 상태이상 배열에는 없고 `control`에 들어간다
    if (unit.control) debuffs++;
    this.badgeCounts.set(unit.id, { grade: `${officer.grade}${unit.level}`, buffs, debuffs });

    view.dots.clear();
  }

  // ── 입력 ─────────────────────────────────────────────────────

  private onClick(pointer: Phaser.Input.Pointer): void {
    if (this.fx.active) return;         // 연출 중에는 판이 멈춰 있다
    // **판 아무 데나 누르면 판 위에 뜬 창이 닫힌다** (98쪽 · 6단계 확정 5) — 적 책략 팝업 · 설명 팝업.
    // 장수 팝업은 아래에서 「누른 장수로 바뀌거나 닫힌다」. 전투 기록(`#history`)은 판을 거의 덮어
    // 이 클릭이 닿지 않으므로 × 그대로다. 창 위를 누른 것은 DOM이 받아 여기까지 안 온다.
    this.tip.hide();
    this.prep.closePopups();
    this.collectionFx.closeDeck();
    const world = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
    const cell = cellAt(world.x, world.y, this.board);
    if (!cell) { this.selectUnit(null); return; }

    const state = this.state;
    const clicked = Object.values(state.units).find(
      (u) => u.alive && u.pos.x === cell.x && u.pos.y === cell.y);

    // 배치 단계 — 내 기물을 고르고 진영 안 빈 칸으로 옮긴다 (GDD §3.9)
    if (this.playback.phase === 'deploying') {
      this.onDeployClick(cell, clicked?.id ?? null);
      return;
    }

    // 내 차례에 [이동] · [공격] · 조준 중이면 칸은 먼저 흐름에 간다 (전투 UI 개편 4단계).
    // 이동은 곧장 제출되고, 공격 · 책략 · 아이템은 맥락 판의 확인창으로 올라간다(공격 확인창은
    // 2026-08-13에 「판 한가운데를 덮는다」며 뺐던 것이다 — 이제 판 밖이라 되살렸다).
    // 흐름이 받은 클릭도 「판을 누른 것」이라 팝업이 닫힌다.
    if (this.playback.phase === 'awaitingInput' && state.activeUnit) {
      const pick = this.flow.pickCell(state, this.playback.humanSide, cell, clicked?.id ?? null);
      if (pick.handled) {
        if (pick.intent) { this.playback.submit(pick.intent); this.syncUnits(); }
        this.selectUnit(null);
        return;
      }
      // [이동] · [공격] 중에 범위 밖을 누르면 명령 선택으로 물린다 — 그동안 돌림판이 숨고 물음 팝업도 없어 물릴 자리가 판뿐이다
      // (전투 화면 개편 2 · 4차, 2026-12-02). 누른 것이 장수면 아래에서 그 장수 팝업도 그대로 뜬다
      // 말풍선(「적이 없군.」)이 떠 있는 동안 누르면 그것도 곧장 걷는다
      if (this.flow.step.k === 'move' || this.flow.step.k === 'attack' || this.flow.step.k === 'none') { this.flow.toMenu(); this.drawHints(); }
      // 지금 차례인 내 장수를 눌렀다 — 장수 팝업은 안 띄운다(아래 장수 칸에 이미 그 장수가 떠 있다). 대신 발밑 돌림판이 [대기]를 보여 준다
      // (2026-12-14 기획자). 누르는 것은 여전히 돌림판 가운데다
      if (clicked?.id === state.activeUnit) {
        this.selectUnit(null);
        this.wheel.choose('endTurn');
        return;
      }
    }
    // 빈 군량고 칸 — 무엇인지 알려 준다(지킬 장수가 서 있으면 장수 팝업이 먼저다)
    const depot = clicked ? null : this.depotAt(cell);
    if (depot) {
      this.selectUnit(null);
      // 설명은 **보는 사람의 진영에서** 승패를 말한다 (2026-10-20 기획자 지정) — 내 군량고는 「패배」, 상대 것은 「승리」.
      // 문장 넷을 통째로 둔다 — 군 이름을 끼워 넣으면 격 변화가 있는 언어(몽골어 「цэргийн」)가 어색해진다
      const outcome = depot === this.playback.humanSide ? 'lose' : 'win';
      this.tip.showRaw('skill', t('battle.supply.name', { army: armyName(depot) }), t(`battle.supply.${depot}.${outcome}`));
      return;
    }
    // 그 외에는 장수 팝업 — 정찰 · 상대 차례 · 시간 경과에도 뜬다 (98쪽 「캐릭터 클릭하면 팝업」)
    this.toggleUnit(clicked?.id ?? null);
  }

  /** 판에서 누른 장수의 팝업 — 같은 장수를 다시 누르면 닫히고, 빈 칸이면 닫힌다 (6단계) */
  private toggleUnit(unitId: UnitId | null): void {
    this.selectUnit(unitId !== null && unitId === this.selected ? null : unitId);
  }

  /**
   * 배치 단계의 클릭 (GDD §3.9 「진영 내 자유 배치」 · 90쪽 · 6단계).
   *
   * 내 기물을 누르면 **금테(옮기기 선택)와 장수 팝업이 함께** 선다. 같은 기물을 다시 누르면 둘 다 꺼지고,
   * 진영 안 빈 칸을 누르면 그 자리로 옮기고 둘 다 꺼진다. 남의 기물은 팝업만(금테는 남는다).
   * 준비를 마쳤으면(대기) 옮길 수 없어 팝업만 뜬다. 카메라는 배치 내내 판 전체다(6단계 확정 3).
   *
   * 예전에는 「판 한가운데를 덮는다」며 배치 중 팝업을 띄우지 않았다 — 이제 팝업은 판 오른쪽 가운데,
   * 배치 구역은 판 아래라 덜 겹치고, 장수 카드를 보며 자리를 잡는 것이 90쪽의 지시다.
   *
   * **엔진의 `deploy` 의도는 전원의 자리를 한 번에 받는다.** 한 명만 옮겨도 나머지의
   * 현재 위치까지 함께 보내야 검증을 통과한다 — 부분 배치라는 개념이 룰에 없다.
   */
  private onDeployClick(cell: Vec2, clickedId: UnitId | null): void {
    const side = this.playback.humanSide;
    if (!side || this.state.ready[side]) { this.toggleUnit(clickedId); return; }

    const clicked = clickedId ? this.state.units[clickedId] : undefined;
    if (clicked?.side === side) {
      // 고른 것을 다시 누르면 해제 — 금테와 팝업이 함께 켜지고 꺼진다
      this.deploying = this.deploying === clicked.id ? null : clicked.id;
      this.selectUnit(this.deploying);
      this.syncUnits();     // 고른 기물에 금색 테두리를 두른다 (하이라이트도 여기서 다시 그린다)
      return;
    }
    if (!this.deploying || clicked) {
      this.toggleUnit(clickedId);
      return;
    }

    // 칠한 칸이 아니면 보내지 않는다 — 엔진이 거부할 자리를 보내면 로컬 판정 주체가 던진다
    if (!deployCellsFor(this.state, this.deploying).some((c) => c.x === cell.x && c.y === cell.y)) {
      this.selectUnit(null);
      return;
    }
    const placements = Object.values(this.state.units)
      .filter((u) => u.side === side)
      .map((u) => ({ unit: u.id, pos: u.id === this.deploying ? cell : u.pos }));
    if (this.playback.submit({ t: 'deploy', placements })) {
      this.deploying = null;
      this.selectUnit(null);
    }
    this.syncUnits();
  }

  /** 배치 단계에서 고른 내 기물 */
  private deploying: UnitId | null = null;

  /**
   * 장수 팝업을 열고 닫는다 (98쪽 · 6단계). 열려 있는 동안 카메라가 그 장수를 왼쪽 가운데로 비춘다
   * (`wantedCue()`의 4 — 고르는 중에는 판 전체가 이긴다). 3단계까지는 순서 판으로 고른 것만
   * 카메라를 옮겼는데(`orderFocus`), 팝업 하나에 카메라 규칙 하나로 모았다(6단계 확정 2).
   *
   * 손으로 옮긴 화면이면 자동으로 되돌린다 — 안 그러면 열어도 카메라가 안 간다.
   */
  private selectUnit(unitId: UnitId | null, center = false): void {
    this.selected = unitId;
    this.popupCenter = center && unitId !== null;
    // 배치 · 정찰에는 장수 팝업을 안 띄운다 — 누른 장수는 아래 칸 카드가 그린다 (2026-12-14 기획자)
    this.popup.show(isPrepPhase(this.playback.phase) ? null : unitId);
    if (unitId && this.manual) this.manual = false;
    this.drawHints();
  }

  /** 순서 판의 줄을 눌렀다 — 판에서 그 장수를 누른 것과 같다(팝업 + 카메라). 다시 누르면 닫힌다 */
  private focusFromOrder(unitId: UnitId): void {
    // 조준 중에 **후보인 장수**의 줄이면 대상 지정이다 (2026-10-06 기획자 확정 — 옛 카드 줄이 하던 일).
    // 판 반대편의 대상도 판을 안 거치고 고른다. 후보가 아니면 아래의 팝업 그대로
    if (this.playback.phase === 'awaitingInput') {
      const pick = this.flow.pickUnit(unitId);
      if (pick.handled) {
        if (pick.intent) { this.playback.submit(pick.intent); this.syncUnits(); }
        this.selectUnit(null);
        return;
      }
    }
    this.toggleUnit(unitId);
  }

  /**
   * 이동 후보(초록) · 공격 범위(옅은 빨강) · 실제 대상(진한 빨강) · 조준 후보(보라)를 칠한다.
   *
   * 하이라이트는 depth 5, 유닛 타일은 depth 10이라 **칸을 칠해도 그 위의 유닛은 가려지지 않는다.**
   * 공격 범위는 대상이 없는 칸까지 칠하므로 더 옅게 둬서 "칠 수 있는 적"과 구분한다.
   */
  private drawHints(): void {
    this.hints.clear();
    this.marks.clear();
    this.clearOdds();
    const state = this.state;

    // 채우기는 아래층(유닛에 가려도 되는 정보), 테두리는 위층(가려지면 안 되는 정보)
    const paint = (cells: Vec2[], color: number, alpha = 0.28, line = 2) => {
      this.hints.fillStyle(color, alpha);
      this.marks.lineStyle(line, color, Math.min(1, alpha * 3));
      for (const c of cells) {
        const o = cellCorner(c.x, c.y, this.board);
        this.hints.fillRect(o.x + 3, o.y + 3, CELL_W - 6, CELL_H - 6);
        this.marks.strokeRect(o.x + 2, o.y + 2, CELL_W - 4, CELL_H - 4);
      }
    };

    // 배치 단계 — 고른 기물이 갈 수 있는 내 진영의 빈 칸을 칠한다
    if (this.playback.phase === 'deploying') {
      const side = this.playback.humanSide;
      if (!side || !this.deploying || state.ready[side]) return;
      // 칸은 **엔진이 낸다** — 성채의 King처럼 고정된 기물은 칠할 칸이 없다 (GDD §5.11)
      paint(deployCellsFor(state, this.deploying), COLOR.moveHint, 0.2, 1);
      return;
    }

    const active = state.activeUnit;
    if (this.playback.phase !== 'awaitingInput' || !active) return;
    const unit = state.units[active]!;

    // **한 번에 한 가지만 칠한다** (2026-08-12 확정). 이동 범위와 공격 범위가 함께 뜨면
    // 무엇을 고르는 중인지가 흐려진다 — 지금은 단계가 그것을 정한다.
    if (this.actionMode === 'aim') {
      // 둘레가 정해졌으면 [공격]처럼 닿는 칸 전체를 먼저 옅게 — 대상이 없어도 「어디까지」가 보여야 한다
      const radius = this.flow.aimRadius;
      if (radius !== null) {
        const around: Vec2[] = [];
        for (let dy = -radius; dy <= radius; dy++) {
          for (let dx = -radius; dx <= radius; dx++) {
            const c = { x: unit.pos.x + dx, y: unit.pos.y + dy };
            if ((dx || dy) && c.x >= 0 && c.y >= 0 && c.x < state.boardSize.x && c.y < state.boardSize.y) around.push(c);
          }
        }
        paint(around, COLOR.aimHint, 0.14, 1);
      }
      // 장수를 겨누면 적은 붉은 · 아군은 초록 — 꼬마의 네온(`syncAimNeon`)과 같은 색 (2026-12-16 기획자). 칸을 겨누면 보라 그대로
      const view = this.playback.viewSide;
      const units = this.flow.aimUnits.flatMap((id) => (state.units[id] ? [state.units[id]!] : []));
      if (units.length > 0) {
        paint(units.filter((u) => u.side !== view).map((u) => u.pos), COLOR.attackHint);
        paint(units.filter((u) => u.side === view).map((u) => u.pos), COLOR.moveHint);
      } else {
        paint(this.flow.aimCells(state), COLOR.aimHint, 0.3);
      }
      return;
    }
    if (this.actionMode === 'attack') {
      // 공격이 닿는 칸 전체를 먼저 옅게 — 적이 없어도 "어디까지 닿는가"가 보여야 한다
      // 유성추(사거리 두 칸)까지 — 판정(`legalTargetsFor`)과 같은 함수를 본다
      paint(attackCellsOf(state, unit), COLOR.attackRange, 0.16, 1);
      const targets = this.flow.attackTargets(state, active);
      paint(targets.map((id) => state.units[id]!.pos), COLOR.attackHint);
      this.drawOdds(active, targets);
      return;
    }
    // [이동]을 누른 뒤에만 (2026-09-27 기획자 확정 3). 옛 「제자리 대기」 칸은 없어졌다 —
    // 이동하지 않으려면 [이동]을 안 누르거나 [취소]한다
    if (this.actionMode === 'move') {
      // 튜토리얼 안내가 칸을 정했으면(2026-10-24 기획자) — 갈 수 있는 칸 전부는 옅게(누를 수 없다), 정한 칸만 진하게(그 칸만 눌린다)
      const only = this.flow.limit?.moveTo;
      if (only) {
        paint(legalMovesFor(state, active), COLOR.moveHint, 0.12, 1);
        paint([only], COLOR.moveHint, 0.55, 3);
      } else {
        paint(this.flow.moveCells(state, active), COLOR.moveHint);
      }
    }
  }

  /**
   * 조준 중인 대상 칸 위에 **크리티컬 확률**을 반투명 숫자로 얹는다 (2026-08-13 기획자 지정).
   *
   * 공격 확인창을 한 번 붙였다 뺐다 — 모달이 판 한가운데를 덮어 정작 연출이 안 보였다.
   * 대신 고르기 **전에** 알아야 할 것 하나만 칸 위에 둔다.
   *
   * **확률의 출처는 엔진의 `forecastAttack()`이다.** 화면이 `30 + 무력차`를 다시 적으면
   * 공식이 바뀌었을 때 표시만 조용히 어긋난다 — 책략 확인창이 `illusionChance()`에
   * 묻는 것과 같은 이유다.
   *
   * 글자는 **유닛 위**(depth 17)에 그린다. 초상화(depth 10)에 가리면 없는 것과 같다.
   */
  private drawOdds(attacker: UnitId, targets: readonly UnitId[]): void {
    for (const id of targets) {
      const target = this.state.units[id];
      const f = forecastAttack(this.state, attacker, id);
      if (!target || !f) continue;
      const p = cellCenter(target.pos.x, target.pos.y, this.board);
      const label = f.execute ? t('board.instantKill') : t('board.criticalRate', { n: f.criticalRate });
      const text = this.add.text(p.x, p.y, label, {
        fontFamily: serifFont(), fontSize: '34px', fontStyle: 'bold',
        color: '#ffffff', stroke: '#000000', strokeThickness: 6,
      }).setOrigin(0.5).setAlpha(0.72).setDepth(17);
      this.odds.push(text);
    }
  }

  private clearOdds(): void {
    for (const t of this.odds) t.destroy();
    this.odds.length = 0;
  }

  /**
   * 지금 **눌러야 하는 칸들.** 고르는 중이 아니면 빈 배열.
   *
   * 카메라(전부 보여야 한다)와 패널 자리(가리면 안 된다)가 같은 목록을 본다.
   * 하이라이트를 그리는 `drawHints`와 **같은 단계 판정**을 쓴다 — 화면에 칠해진 칸과
   * 여기가 갈리면 「칠해진 칸 = 누를 수 있는 칸」 계약이 조용히 깨진다.
   */
  private choosableCells(): Vec2[] {
    const state = this.state;
    const active = state.activeUnit;
    if (!active || this.playback.phase !== 'awaitingInput') return [];
    if (this.actionMode === 'aim') return this.flow.aimCells(state);
    if (this.actionMode === 'attack') {
      return this.flow.attackTargets(state, active).map((id) => state.units[id]!.pos);
    }
    if (this.actionMode === 'move') return this.flow.moveCells(state, active);
    return [];
  }

  /**
   * 장수 팝업이 설 쪽. 팝업은 **판 오른쪽 가운데**가 자리이고(6단계 확정 2) 카메라가 그 장수를 왼쪽 가운데로 옮겨 주지만,
   * 카메라는 판 밖으로 안 나가서 판 오른쪽 끝의 장수는 못 민다. 고르는 중(판 전체)에도 장수가 오른쪽에 있을 수 있다.
   * 그때는 팝업이 비켜 선다 — **팝업이 그 장수를 가리지 않는다**가 자리보다 먼저다.
   *
   * 지금 카메라가 아니라 **카메라가 가려는 자리**로 잰다 — 다가가는 도중에 재면 팝업이 좌우로 한 번 튄다.
   * 손으로 잡은 화면이면 그 화면 그대로다.
   */
  /**
   * 물음 팝업의 자리 — **판의 위 가운데, 장수가 위쪽에 있으면 아래 가운데** (전투 화면 개편 2 · 4단계). 카메라가 지금 차례 장수 ·
   * 확인창이 겨눈 장수를 판 가운데에 두므로 대개 위가 빈다. 판 끝이라 카메라가 못 밀어 장수가 위쪽 절반에 있으면 아래로 간다 —
   * 팝업이 판 높이의 45%까지 내려오므로 장수 칸 가운데가 위에서 45% 안이면 「위쪽」으로 본다.
   */
  private askSide(): 'top' | 'bottom' {
    const cam = this.cameras.main;
    const v = cam.worldView;
    const ys = [this.flow.cameraFocus, this.state.activeUnit].flatMap((id) => {
      const c = id ? this.views.get(id)?.container : undefined;
      return c ? [(c.y - v.y) / v.height] : [];
    });
    return ys.some((y) => y < 0.45) ? 'bottom' : 'top';
  }

  /** 지도의 **보이는** 위 · 아래 끝이 판(`#board`) 안에서 몇 px인가 — 지도가 판보다 납작하면 그 위아래는 검은 여백이다. 못 재면 `null` */
  private mapSpan(): { top: number; bottom: number } | null {
    const canvas = this.game.canvas as HTMLCanvasElement | undefined;
    const app = canvas?.parentElement?.closest('#board') as HTMLElement | null | undefined;
    if (!canvas || !app) return null;
    const v = this.cameras.main.worldView;
    if (v.height <= 0) return null;
    const rc = canvas.getBoundingClientRect();
    const rb = app.getBoundingClientRect();
    const at = (wy: number): number => rc.top + ((wy - v.y) / v.height) * rc.height;
    // 판 테두리(투명 · 나무 띠) 안쪽이 팝업의 기준 상자다
    const origin = rb.top + app.clientTop;
    return { top: Math.max(at(0), rc.top) - origin, bottom: Math.min(at(this.board.h), rc.bottom) - origin };
  }

  // ── 말풍선 「적이 없군.」 · 「대상을 선택해주세요」 · 후보의 네온 (2026-12-16 기획자) ──

  /** 말풍선이 뜬 뒤 흐른 시간 — 안 떠 있으면 −1 */
  private noFoeMs = -1;

  /**
   * 범위 안에 겨눌 장수가 없으면 지금 차례 꼬마가 말한다 — 오른쪽 위에 튀며 떴다가 1초 뒤 흐려진다(CSS `nofoe`).
   * 다 사라지면 명령 선택으로 물리고, 그동안 흐려져 있던 돌림판이 돌아온다(`#wheel[data-faded]`).
   */
  private placeNoFoe(delta: number): void {
    const el = document.getElementById('nofoe');
    if (!el) return;
    const step = this.flow.step;
    const view = step.k === 'none' && this.state.activeUnit ? this.views.get(this.state.activeUnit) : undefined;
    if (step.k !== 'none' || !view) {
      if (!el.hidden) el.hidden = true;
      this.noFoeMs = -1;
      return;
    }
    if (this.noFoeMs < 0) {
      this.noFoeMs = 0;
      const words = document.createElement('span');
      words.textContent = t(step.side === 'enemy' ? 'cx.none.enemy' : 'cx.none.ally');
      el.replaceChildren(words);
      el.hidden = false;
    } else {
      this.noFoeMs += delta;
      if (this.noFoeMs >= NO_FOE_MS) { this.flow.toMenu(); el.hidden = true; this.noFoeMs = -1; return; }
    }
    const cam = this.cameras.main;
    const v = cam.worldView;
    const board = document.getElementById('board')!;
    // 꼬마의 머리 옆. 오른쪽에 자리가 없으면 왼쪽 위로 — 꼬리는 언제나 꼬마를 가리킨다
    const right = this.toBoard((view.container.x + CELL_W * 0.22 - v.x) * cam.zoom, (view.container.y - CELL_H * 0.3 - v.y) * cam.zoom);
    const left = this.toBoard((view.container.x - CELL_W * 0.22 - v.x) * cam.zoom, (view.container.y - CELL_H * 0.3 - v.y) * cam.zoom);
    const flip = right.x + el.offsetWidth > board.clientWidth;
    el.toggleAttribute('data-left', flip);
    el.style.left = `${(flip ? left.x - el.offsetWidth : right.x).toFixed(1)}px`;
    el.style.top = `${(right.y - el.offsetHeight).toFixed(1)}px`;
  }

  /** 고르는 중이면 판 위에 「대상을 선택해주세요」 · 「칸을 선택해주세요」 — 지도 높이의 3/4 자리(카운트 「N초 전」과 같은 꼴, 크기는 절반) */
  private placeAimTip(): void {
    const el = document.getElementById('aimtip');
    if (!el) return;
    const step = this.flow.step;
    const on = this.playback.phase === 'awaitingInput' && !this.playback.busy && (step.k === 'aim' || step.k === 'challenge');
    const span = on ? this.mapSpan() : null;
    if (el.hidden !== !span) el.hidden = !span;
    if (!span) return;
    const words = t(step.k === 'aim' && step.tiles ? 'cx.aim.tile' : 'cx.aim.unit');
    if (el.textContent !== words) el.textContent = words;
    el.style.top = `${(span.top + (span.bottom - span.top) * 0.75).toFixed(1)}px`;
  }

  /** 네온을 두른 꼬마들 — 조준이 끝나면 벗긴다 */
  private neon = new Map<UnitId, Phaser.FX.Glow>();

  /** 고를 수 있는 장수의 꼬마에 네온 — 적은 붉은, 아군은 초록. 1초에 한 번 차올랐다 빠진다. WebGL이 아니면 칸 색만 남는다 */
  private syncAimNeon(): void {
    const live = this.playback.phase === 'awaitingInput' && !this.playback.busy;
    const want = new Set(live ? this.flow.aimUnits : []);
    for (const [id, fx] of this.neon) {
      if (want.has(id)) continue;
      this.views.get(id)?.portrait.preFX?.remove(fx);
      this.neon.delete(id);
    }
    if (want.size === 0) return;
    const wave = 0.5 - 0.5 * Math.cos((this.time.now / 1000) * Math.PI * 2);
    for (const id of want) {
      let fx = this.neon.get(id);
      if (!fx) {
        const pre = this.views.get(id)?.portrait.preFX;
        if (!pre) continue;
        pre.setPadding(NEON_PAD);
        fx = pre.addGlow(this.state.units[id]?.side === this.playback.viewSide ? COLOR.neonAlly : COLOR.neonFoe, 0, 0, false, 0.1, NEON_PAD);
        this.neon.set(id, fx);
      }
      fx.outerStrength = wave * NEON_STRENGTH;
    }
  }

  /** 테스트 하네스 — 지금 네온을 두른 장수 */
  get debugNeon(): UnitId[] { return [...this.neon.keys()]; }

  private popupSide(): PopupSide {
    // 배치 화면의 고유기술 패널에서 연 팝업은 판 한가운데 (100쪽 4) — 판의 장수를 가리킬 일이 없다
    if (this.popupCenter) return 'center';
    const unit = this.selected ? this.state.units[this.selected] : undefined;
    if (!unit?.alive) return 'right';
    const cam = this.cameras.main;
    const view: View = this.manual
      ? { zoom: cam.zoom, x: cam.worldView.centerX, y: cam.worldView.centerY }
      : this.viewOfCue(this.wantedCue());
    const span = this.scale.width / view.zoom;
    const at = (cellCenter(unit.pos.x, unit.pos.y, this.board).x - (view.x - span / 2)) / span;
    return at > 0.5 ? 'left' : 'right';
  }

  /**
   * 미뤄 둔 「차례 받음」(`controlGranted`) — 차례를 넘기는 통은 시계를 다음 차례 시각으로 한 번에 뛰게 하는데, 받은 자리에서 연출을
   * 짜면 카메라 · 평상 동작이 먼저 돌고(그동안 시계가 멈춰) 순서 트랙이 그 뒤에 달렸다. 순서를 **트랙 경주 → 결승선 판독(축 0.5일) →
   * 카메라가 그 장수에게 → 평상 동작**으로 바로잡으려고, 시계가 아직 뒤쫓아야 하면 그 이벤트만 떼어 두었다가 다 닿은 뒤에 짠다
   * (5차, 2026-12-03 기획자). 그동안 재생기를 붙들어(`hold`) 상대의 다음 수가 먼저 오지 않게 한다
   */
  private pendingGrant: BattleEvent[] | null = null;
  private grantSince = 0;

  /** 미뤄 둔 차례 연출을 띄울 때인가 — 시계가 따라잡았고 트랙 축이 다 당겨졌다 */
  private flushGrant(): void {
    if (!this.pendingGrant) return;
    // 판이 끝났거나 차례가 이미 딴 장수로 넘어갔으면 버린다 — 남겨 두면 트랙이 도착하지 않아 시계를 영영 붙든다
    const first = this.pendingGrant[0];
    if (this.state.phase !== 'control' || (first?.e === 'controlGranted' && first.unit !== this.state.activeUnit)) {
      this.pendingGrant = null; this.grantSince = 0; return;
    }
    if (this.playback.displayTime < this.state.time) return;
    // 도착 장면(축 당기기 · 네온 두 번)을 기다린다 — 무엇이 어긋나도 3초 넘게는 안 붙든다
    // 앞 장수의 연출이 남았으면 그것부터 다 돈다 — 그 뒤부터는 도착 장면 동안 이쪽이 붙든다(`grantSince`)
    if (this.playback.busy && !this.grantSince) return;
    if (!this.grantSince) this.grantSince = performance.now();
    if (!this.race.settled && performance.now() - this.grantSince < 3000) { this.playback.hold(34); return; }
    this.grantSince = 0;
    const events = this.pendingGrant;
    this.pendingGrant = null;
    const unit = events[0]?.e === 'controlGranted' ? this.state.units[events[0].unit] : undefined;
    this.planEvents(this.state, events, this.manual ? null : unit?.side ?? null);
  }

  /** 배치 · 정찰의 아래 칸 카드 — 판에서 누른 장수, 안 눌렀으면 내(관전이면 보는 쪽) 첫 장수 */
  private prepCard(): UnitId | null {
    if (this.selected && this.state.units[this.selected]) return this.selected;
    const mine = this.playback.humanSide ?? this.playback.viewSide;
    return Object.values(this.state.units).find((u) => u.side === mine && u.alive)?.id ?? null;
  }

  private refreshStatus(): void {
    const side = this.playback.humanSide;
    // 배치 · 정찰도 전투와 같은 꼴이다 (2026-12-14 기획자 — 그전엔 위 칸 · 아래 칸을 맞바꿨다). 판 가운데 단추 · 팝업만 다르고
    // 그 동안 `#frame[data-prep]`이 선다
    const deploy = isPrepPhase(this.playback.phase);
    this.topEl.dataset.mode = 'battle';
    const frame = this.topEl.parentElement;
    if (frame) {
      if (frame.dataset.stage !== 'battle') frame.dataset.stage = 'battle';
      if (frame.hasAttribute('data-prep') !== deploy) {
        // 배치 중에 연 고유기술 팝업은 전투로 넘어가는 순간 닫는다 — **넘어가는 순간에만**. 전투 중에도 장수 카드의 라벨이
        // 같은 창을 연다(105쪽, 2026-10-09) — 「배치가 아니면 닫는다」로 두면 열자마자 다음 프레임에 닫혔다
        if (!deploy && this.skillPop.isOpen) this.skillPop.close();
        // 배치 중에 고른 장수는 아래 칸 카드일 뿐이다 — 전투로 넘어가며 놓는다. 들고 가면 그 장수의 팝업이 서고 카메라가 그쪽으로 기울어
        // 내 차례 돌림판이 안 섰다 (2026-12-14, smoke_ui 컬렉션 판)
        if (!deploy && frame.hasAttribute('data-prep') && this.selected) { this.deploying = null; this.selectUnit(null); }
        frame.toggleAttribute('data-prep', deploy);
      }
    }
    this.order.refresh(this.stateForOrder(), this.playback.phase, this.selected, this.dice.active ? this.diceTied : NO_UNITS);
    // 시계 — 제어 마감, 배치 · 정찰에는 그 단계의 남은 시간(옛 판 가운데 카운트를 갈음한다)
    this.info.refresh(this.state, this.playback.displayTime, this.playback.phase, this.playback.busy,
      this.state.phase === 'control' || deploy ? this.playback.remainingSec : null, this.playback.canLeave);
    // 트랙에는 「연출 중」만 알린다 — 차례 연출을 미루느라(`grantSince`) · 축을 벌리느라 붙든 것은 연출이 아니다
    this.race.refresh(this.stateForOrder(), this.playback.displayTime, this.playback.busy && !this.grantSince, this.selected);
    // 멈춘 장면은 그 수를 둔 장수의 차례다 — 공격을 마친 판에는 이미 차례가 없다
    this.turnLine.refresh(this.state, this.playback.phase, this.playback.frozen ? this.actor : undefined);
    this.boardSp.refresh(this.state);

    // 장수 팝업 (6단계) — 판 오른쪽 가운데. 그 장수가 화면 오른쪽 절반에 있으면 왼쪽 가운데로 비켜 선다
    this.popup.place(this.popupSide());
    this.popup.refresh(this.state);
    // 아래 칸 — 명령 판 · 맥락 판 (4단계). 차례가 바뀌면 흐름이 저절로 비워지므로 하이라이트도 다시 칠한다.
    // 연출이 도는 동안(`busy`)에는 명령 칸이 꺼진다 — 턴은 연출이 끝나야 넘어가므로 그때까지
    // `phase`는 여전히 `awaitingInput`이다.
    this.flow.sync(this.state);
    // 이동한 뒤 할 것이 없으면 [대기]를 미리 누른다 — 연출(걸음)이 끝나고 내 입력을 기다릴 때만
    if (this.playback.phase === 'awaitingInput' && !this.playback.busy) this.flow.autoWait(this.state, side);
    if (this.flow.version !== this.flowDrawn) { this.flowDrawn = this.flow.version; this.drawHints(); }
    // 차례 연출이 아직 미뤄져 있으면(`pendingGrant`) 돌림판도 기다린다 — 재생기는 이미 내 입력을 기다리지만 카메라 · 평상 동작이
    // 다음 프레임에야 짜여, 돌림판이 한 프레임 번쩍 떴다가 연출 동안 숨었다 (2026-12-14)
    this.wheel.refresh(this.state, side, this.playback.phase, this.playback.busy || this.pendingGrant !== null);
    this.ctx.refresh(this.state, side, this.playback.phase, this.playback.busy, this.aimedAt,
      this.striker ?? this.state.activeUnit ?? this.actor, deploy ? this.prepCard() : null);
    this.ctx.place(this.askSide(), this.mapSpan()?.bottom ?? null);
    this.duel.refresh(this.state, side, this.playback.phase, this.playback.remainingMs, this.playback.busy);
    this.prep.refresh(this.state, this.playback.phase, this.collectionFx.active, deploy ? this.playback.remainingSec : null, this.playback.begun);
    // 판 가운데 단추는 동점 주사위(판 한가운데, 배치가 열릴 때 한 번)가 도는 동안 비켜 선다 — 둘이 겹쳐 읽히지 않았다.
    // 컬렉션 장면 동안에도
    this.prep.dim(this.dice.active || this.collectionFx.active);
    this.focus.refresh(this.manual);
    this.paintTutorialHint(this.playback.busy);
    this.paintGuideSpots();
  }

  /**
   * **튜토리얼에서 다음에 누를 곳을 초록으로 깜빡인다** (2026-11-11 기획자 — 기본 튜토리얼부터. 2026-11-29 금빛 → 초록). 어디인지는 흐름이 낸다
   * (`CommandFlow.hint` — 안내가 명령 하나만 켰을 때만). 단추 · 줄은 `.tut-hint`를 붙이고(두 판은 다시 그릴 때마다
   * 자식을 갈아 끼우므로 **매번** 붙인다), 판 위의 칸 · 장수는 `tutGlow`가 테를 두른다. 연출 중 · 내 차례가 아닐 때는 끈다.
   */
  private paintTutorialHint(busy: boolean): void {
    if (!this.tutGlow) return;
    const side = this.playback.humanSide;
    const live = this.playback.phase === 'awaitingInput' && !busy;
    const key = live ? `${this.flow.version}|${this.state.activeUnit}|${this.state.time}|${JSON.stringify(this.state.activeTurn)}` : '';
    if (key !== this.tutHintKey) {
      this.tutHintKey = key;
      this.tutHint = live ? this.flow.hint(this.state, side) : null;
      const h = this.tutHint;
      const cell = h?.at === 'cell' ? h.cell : h?.at === 'unit' ? this.state.units[h.unit]?.pos : undefined;
      this.tutGlow.clear().setVisible(!!cell);
      if (cell) {
        const c = cellCenter(cell.x, cell.y, this.board);
        const inset = 5;
        const [x, y, w, h] = [c.x - CELL_W / 2 + inset, c.y - CELL_H / 2 + inset, CELL_W - inset * 2, CELL_H - inset * 2];
        this.tutGlow.fillStyle(COLOR.tutGlow, 0.3).fillRect(x, y, w, h);
        // 바깥 번짐 둘 → 굵은 테 — 네온만(2026-11-11 기획자: 짙은 밑선은 뺀다)
        this.tutGlow.lineStyle(22, COLOR.tutGlow, 0.18).strokeRect(x, y, w, h);
        this.tutGlow.lineStyle(13, COLOR.tutGlow, 0.35).strokeRect(x, y, w, h);
        this.tutGlow.lineStyle(5, COLOR.tutGlow, 1).strokeRect(x, y, w, h);
      }
    }
    const want = this.tutHint ? hintElement(this.tutHint) : null;
    for (const el of document.querySelectorAll('.tut-hint')) if (el !== want) el.classList.remove('tut-hint');
    if (want && !want.classList.contains('tut-hint')) want.classList.add('tut-hint');
  }

  /**
   * **안내가 말하는 판때기 자리를 파란빛으로 깜빡인다** (2026-11-12 기획자, 기본 3 — 순서 판 · 일 · 통솔 · SP). 「다음에 누를 곳」(`.tut-hint`)과
   * 달리 누르라는 것이 아니라 **보라는 것**이라 클래스를 따로 둔다(`.tut-spot`) — 같으면 `paintTutorialHint`가 지운다.
   * 맥락 판은 다시 그릴 때마다 장수 카드를 갈아 끼우므로 프레임마다 다시 붙인다.
   */
  private paintGuideSpots(): void {
    const want = new Set<Element>();
    for (const spot of this.guideSpots) for (const el of document.querySelectorAll(GUIDE_SPOT_SELECTOR[spot])) want.add(el);
    for (const el of document.querySelectorAll('.tut-spot')) if (!want.has(el)) el.classList.remove('tut-spot');
    for (const el of want) if (!el.classList.contains('tut-spot')) el.classList.add('tut-spot');
  }

  /** 테스트 하네스 — 지금 깜빡이는 판때기 자리 */
  get debugGuideSpots(): string[] { return [...this.guideSpots]; }

  // ── 테스트 하네스 통로 ───────────────────────────────────────
  // 스크린샷만으로는 "클릭이 판정으로 이어졌는가"를 볼 수 없다. tools/smoke_ui.ts가 쓴다.

  get debugPlayback(): Playback { return this.playback; }

  // ── 튜토리얼 안내 (G3) ───────────────────────────────────────
  // 안내 층(`TutorialBattleScreen`)은 판을 **읽기만** 하고, 바꾸는 것은 명령 잠금 하나다 — 수는 언제나 사람이 낸다.

  /** 지금 판 — 안내가 「누구 차례인가 · 이동을 마쳤나」를 본다 */
  get currentState(): BattleState { return this.state; }

  /** 안내의 명령 잠금. `null`이면 엔진의 명령 칸 그대로 */
  setCommandLimit(limit: CommandLimit | null): void {
    this.flow.setLimit(limit);
    // 판의 다음 프레임을 기다리지 않고 곧장 다시 그린다 (2026-11-02) — 안내 창(React)이 먼저 그려지면 그 한 틈에
    // 창 아래 명령 칸이 켜진 채로 남았다(`tutorial_ux`의 「창이 떠 있는 동안 전부 꺼져 있다」가 가끔 떨어졌다).
    // 그때의 명령 판(`#cmd`)은 걷었고 지금 명령은 돌림판이 받는다
    if (this.playback) {
      this.wheel.refresh(this.state, this.playback.humanSide, this.playback.phase, this.playback.busy || this.pendingGrant !== null);
    }
  }

  /**
   * **튜토리얼 끝 장면** (S급 여포 판, 2026-10-24) — 판이 끝난 **뒤에만** 부른다. 엔진은 모른다(판정이 없다).
   *
   * 나타나는 장수는 그림만 세우고(위에서 내려앉는다), 물러나는 장수는 판의 그림을 그대로 걷게 한다 — 판이 끝난 뒤에는
   * 물러난 장수는 `retreated`에 들어 `syncUnits`가 칸에 다시 세우지 않는다.
   * 그림이 없는 장수(`act:` 텍스처가 없다)는 빈 자리표로 선다 — 그 장수는 `bootBattle`의 `extraOfficers`로 미리 불러 둔다.
   */
  playFinale(f: { appear: readonly { officer: string; at: Vec2 }[]; retreat?: readonly { unit: UnitId; to: Vec2 }[] | undefined }): Promise<void> {
    return this.playAppear(f).then(() => this.playRetreat(f));
  }

  /** 끝 장면의 나타남만 — 물러남은 `playRetreat`(사이에 끝맺음 몇 줄을 띄우는 판이 있다) */
  playAppear(f: { appear: readonly { officer: string; at: Vec2 }[] }): Promise<void> {
    const arrive = f.appear.map((a, i) => new Promise<void>((done) => {
      const key = `act:${a.officer}`;
      const c = cellCenter(a.at.x, a.at.y, this.board);
      const sprite = standArt(this.add.sprite(c.x, c.y + STAND_FOOT_DY - CELL_H * 0.6, this.textures.exists(key) ? key : '__MISSING', POSE.idle))
        .setDepth(11).setAlpha(0);
      this.finaleSprites.set(a.officer, sprite);
      this.tweens.add({ targets: sprite, alpha: 1, y: c.y + STAND_FOOT_DY, delay: i * 350, duration: 650, ease: 'Back.easeOut', onComplete: () => done() });
    }));
    return Promise.all(arrive).then(() => undefined);
  }

  /** 끝 장면 — 판의 장수(`unit`) · 나타난 장수(`officer`)가 제자리에서 흐려지며 사라진다(2026-11-10 기획자, 제갈량 · 조운) */
  playVanish(list: readonly ({ unit: UnitId } | { officer: string })[]): Promise<void> {
    return Promise.all(list.map((v) => new Promise<void>((done) => {
      const target = 'officer' in v ? this.finaleSprites.get(v.officer) : this.views.get(v.unit)?.container;
      if (!target) { done(); return; }
      if (!('officer' in v)) this.retreated.add(v.unit);
      this.tweens.add({ targets: target, alpha: 0, delay: 300, duration: 1200, ease: 'Sine.easeIn', onComplete: () => done() });
    }))).then(() => undefined);
  }

  /** 끝 장면에 나타난 장수 — 단계로 짠 끝 장면에서 그들도 걸어 나간다(2026-11-10, 제갈량 판의 조운) */
  private finaleSprites = new Map<string, Phaser.GameObjects.Sprite>();

  /**
   * 끝 장면의 물러남 — 판의 장수(`unit`) 또는 끝 장면에 나타난 장수(`officer`). `leave`면 닿은 뒤 흐려져 판에서 사라진다
   * (제갈량 · 조운이 유유히 빠져나간다)
   */
  playRetreat(f: { retreat?: readonly ({ unit: UnitId; to: Vec2 } | { officer: string; to: Vec2 })[] | undefined }, leave = false): Promise<void> {
    return Promise.all((f.retreat ?? []).map((r) => new Promise<void>((done) => {
      if ('officer' in r) {
        const sprite = this.finaleSprites.get(r.officer);
        if (!sprite) { done(); return; }
        const to = cellCenter(r.to.x, r.to.y, this.board);
        sprite.setFrame(POSE.move);
        this.tweens.add({
          targets: sprite, x: to.x, y: to.y + STAND_FOOT_DY, delay: 450, duration: 1500, ease: 'Sine.easeInOut',
          onComplete: () => {
            sprite.setFrame(POSE.idle);
            if (leave) this.tweens.add({ targets: sprite, alpha: 0, duration: 500, onComplete: () => done() });
            else done();
          },
        });
        return;
      }
      const view = this.views.get(r.unit);
      if (!view) { done(); return; }
      this.retreated.add(r.unit);
      const to = cellCenter(r.to.x, r.to.y, this.board);
      // 물러나는 걸음 — 판은 반전을 안 한다(`facingOf`), 걷는 자세만 준다. 여럿이면 함께 걷는다
      view.portrait.setFrame(POSE.move);
      this.tweens.add({
        targets: view.container, x: to.x, y: to.y, delay: 450, duration: 1500, ease: 'Sine.easeInOut',
        onComplete: () => {
          view.portrait.setFrame(POSE.idle);
          if (leave) this.tweens.add({ targets: view.container, alpha: 0, duration: 500, onComplete: () => done() });
          else done();
        },
      });
    }))).then(() => undefined);
  }

  /** 테스트 하네스 — 지금 깜빡이는 곳(`tools/tutorial_ux.ts`가 누르는 것이 깜빡이던 것인지 본다). 판 위 표시가 떠 있는가도 함께 */
  get debugTutorialHint(): { hint: Hint | null; board: boolean } {
    return { hint: this.tutHint, board: !!this.tutGlow?.visible };
  }

  /** 테스트 하네스 — 지금 잠금(`tools/tutorial_ux.ts`가 대본대로 누를 단추를 고른다) */
  get debugCommandLimit(): { allow: string[]; moveTo: Vec2 | null; target: UnitId | null; bitter: string | null } | null {
    const l = this.flow.limit;
    return l ? { allow: [...l.allow], moveTo: l.moveTo ?? null, target: l.target ?? null, bitter: l.bitter ?? null } : null;
  }

  /** 지금 활성 유닛의 이동 가능 칸. 씬이 하이라이트에 쓰는 것과 같은 경로다. */
  debugLegalMoves(): Vec2[] {
    const active = this.state.activeUnit;
    return active && this.playback.phase === 'awaitingInput' ? this.flow.moveCells(this.state, active) : [];
  }

  /** 지금 조준 중인 후보 칸. 화면이 칠하는 것과 같은 목록이다(= 엔진이 통과시킨 칸). */
  debugAimCells(): Vec2[] {
    return this.actionMode === 'aim' ? this.flow.aimCells(this.state) : [];
  }

  get debugActionMode(): BoardMode { return this.actionMode; }

  /** 명령 흐름의 지금 단계 (`menu` · `move` · `attack` · `list` · `aim` · `confirm`) */
  get debugFlowStep(): string { return this.flow.step.k; }

  /** 적 차례에 그 적이 겨눈 장수 — 맥락 판의 대상 카드가 이것을 그린다 */
  get debugAimedAt(): UnitId | null { return this.aimedAt; }

  /** 지금 눌러야 하는 칸들. 하이라이트·카메라·패널 자리가 전부 이걸 본다. */
  debugChoosableCells(): Vec2[] { return this.choosableCells(); }

  /** 타일 배지가 실제로 센 값. 엔진 상태와 어긋나면 화면이 거짓말을 하고 있는 것이다. */
  debugTileBadges(): Record<string, { grade: string; buffs: number; debuffs: number }> {
    return Object.fromEntries(this.badgeCounts);
  }

  /**
   * 유닛 **위**에 그린 테두리의 명령 수. 0이면 "데이터는 있는데 화면에서는 안 보인다"는 뜻이다 —
   * 공격 대상·조준 후보는 유닛이 서 있는 칸이라 채우기만 하면 초상화에 덮인다.
   */
  debugMarkCommands(): number { return this.marks.commandBuffer.length; }

  /** 지금 화면에 보이는 각 유닛의 잔여 WT. WT 게이지가 쓰는 것과 같은 계산이다. */
  debugWaitTimes(): Record<string, number> {
    const lag = this.state.time - this.playback.displayTime;
    const out: Record<string, number> = {};
    for (const u of Object.values(this.state.units)) {
      if (u.alive) out[u.id] = Math.max(0, u.wt + lag);
    }
    return out;
  }

  /** 지금까지 대화창에 나간 줄 — 스모크 테스트가 읽는다 */
  debugLogLines(): string[] { return this.log.lines.map((l) => l.text); }


  /** 지금 카메라가 겨누는 곳. 100%/200% 규칙이 실제로 도는지 본다 (pptx 28쪽). */
  debugCameraCue(): { scale: number; cell: Vec2 | null; lean: number } {
    const cue = this.wantedCue();
    return { scale: cue.scale, cell: cue.cell, lean: cue.lean ?? 0 };
  }

  /**
   * Playback이 상태를 바꿀 때마다 부른다.
   *
   * 이벤트는 세 곳으로 간다 — **대화창**(문장으로 풀어 한 줄씩), **연출**(고유기술 배너),
   * **액션 칸**(누가 몇 ms 동안 어떤 자세를). 판정 결과를 화면이 다시 계산하지 않고
   * 엔진이 준 이벤트만 읽는다는 점이 중요하다.
   * 온라인 대전에서 서버가 보내 주는 것이 바로 이 배열이다.
   */
  onStateChanged(state: BattleState, events: readonly BattleEvent[] = []): void {
    this.state = state;
    // 일기토 · 설전 — 소리 · 공개 · 끝 장면. 공개 연출의 `hold`가 이 통에 걸린다
    this.duel?.events(state, this.playback.humanSide, events);
    // 적이 겨눈 장수 (97쪽) — 대상은 `planEvents`가 모으고, 다음 제어권에 비운다
    events.forEach((ev) => {
      if (ev.e === 'controlGranted') {
        this.aimedAt = null; this.aimDue = null; this.actor = ev.unit; this.turnSerial++; this.strikes = []; this.striker = null; this.strikeRest = null;
        // 튜토리얼 — 차례 목소리는 그 차례의 안내가 닫힌 뒤에(안내 층이 `holdTurnVoice(false)`로 푼다)
        if (this.registry.get('scenario') === 'tutorial') this.voiceHeld = true;
      }
      // 숨겨 둔 장수가 처음 옮겨진다 — 그때 나타나 걸어 들어온다
      if (ev.e === 'moved' && this.hiddenUnits.has(ev.unit)) { this.hiddenUnits.delete(ev.unit); this.orderView = null; }
    });
    // 차례를 넘기는 통이고 시계가 아직 뒤쫓아야 하면 「차례 받음」은 트랙 경주 · 결승선 판독 뒤로 미룬다(`pendingGrant`)
    const grants = events.filter((ev) => ev.e === 'controlGranted');
    let planned: readonly BattleEvent[] = events;
    // 앞 장수의 연출이 도는 중(`busy`)에 온 통도 미룬다 — 그 자리에서 짜면 다음 장수의 카메라 · 평상 동작이 경주보다 먼저 돈다.
    // 「차례 받음」이 없는 통은 미뤄 둔 것을 지우지 않는다
    // 시계가 이미 따라잡은 통(같은 시각의 차례)도 미룬다 — 그래도 도착 장면(네온)이 카메라보다 먼저다
    if (grants.length > 0 && state.phase === 'control') {
      this.pendingGrant = grants;
      planned = events.filter((ev) => ev.e !== 'controlGranted');
    } else if (grants.length > 0) {
      this.pendingGrant = null;
    }
    if (planned.length > 0) this.planEvents(state, planned, this.manual ? null : this.playback.humanSide);
    // 내 [되돌리기] — 장수가 출발 칸으로 순간 돌아가고 카메라도 같이 그 자리로 붙는다(2026-12-03 이동 물음의 [취소]와 같다)
    if (!this.manual && events.some((ev) => ev.e === 'moved' && ev.undo && state.units[ev.unit]?.side === this.playback.humanSide)) {
      this.rig.snap(this.viewOfCue(this.wantedCue()));
    }
    if (this.views.size > 0) this.syncUnits();
  }

  // ── 멈춘 장면 — 한 수씩 놓아 보기 (2026-12-17 기획자, 수성 기록의 다시 보기) ──────────

  /**
   * 그 수의 자세 — 친 장수는 공격, 건 장수는 책략, 맞은 장수는 피격 그림으로 **서 있다.** 움직임이 없으므로 자세가 「무슨 수였나」를 말한다.
   * 멈춰 있지 않으면 비어 있다
   */
  private readonly stillPose = new Map<UnitId, number>();

  /** 이 장면에 멈춰 선다 — 돌던 연출을 전부 걷고 그 수를 둔 뒤의 판을 그대로 그린다. 멈춘 채 다시 부르면 다음 장면으로 갈린다 */
  showStill(f: StillFrame): void {
    this.playback.freeze(f.state);
    // 곡은 지금 것을 그대로 — 수를 넘길 때마다 배치곡 · 전투곡 · 대결곡이 갈리면 어수선하다
    this.lastPhase = this.playback.phase;
    this.state = f.state;
    this.finishing = false;
    this.fx.stop();
    this.collectionFx.stop();
    this.dice.stop();
    for (const img of this.burnViews.values()) { this.tweens.killTweensOf(img); img.destroy(); }
    this.burnViews.clear();
    // 떠 있던 숫자 · 아이콘은 끝낸다 — 끝나면서 스스로 치운다. 끝없이 도는 것(튜토리얼 표시)은 다시 보기에 없다
    for (const tw of this.tweens.getTweens()) if (!tw.isInfinite) tw.complete();
    this.pendingRings.clearAll();
    this.pendingGrant = null; this.grantSince = 0;
    this.strikes = []; this.strikeRest = null; this.aimDue = null;
    // 짜자마자 버린다 — 돌아선 쪽만 남는다(`PoseDirector.clear`)
    this.poses.plan(f.events, f.state, {});
    this.poses.clear();

    const act = actOf(f.events);
    this.actor = act?.by ?? f.state.activeUnit;
    this.aimedAt = act?.to ?? null;
    this.striker = this.actor;
    this.stillPose.clear();
    for (const ev of f.events) if (ev.e === 'hpChanged' && ev.delta < 0) this.stillPose.set(ev.unit, POSE.hurt);
    for (const ev of f.events) if (ev.e === 'attacked' && ev.damage > 0) this.stillPose.set(ev.target, POSE.hurt);
    if (act && act.pose !== POSE.idle) this.stillPose.set(act.by, act.pose);

    this.log.still(f.history, f.lines);
    this.duel.still(f.state, this.playback.humanSide, f.events);
    this.race.still(this.actor);
    if (this.selected) this.selectUnit(null);
    this.syncUnits();
    if (!this.manual) this.rig.snap(this.viewOfCue(this.wantedCue()));
    this.refreshStatus();
  }

  /** 멈춘 장면의 다음부터 다시 흐른다 */
  resumeFromStill(): void {
    if (!this.playback.frozen) return;
    this.stillPose.clear();
    this.striker = null;
    this.race.still(undefined);
    this.duel.resume();
    this.syncUnits();
    this.playback.thaw();
  }

  /** 멈춘 동안의 한 프레임 — 시계 · 연출 · 말은 서 있고, 카메라와 판들만 산다(장수를 눌러 보고 화면을 옮길 수 있다) */
  private updateStill(delta: number): void {
    this.ringClockMs += delta;
    if (this.ringsSwapping || this.animatedRingKeys.size > 0) this.syncUnits();
    this.refreshStatus();
    this.syncCamera(delta);
    this.drawMiniMap();
    this.breatheRings();
    this.placeTurnMarker();
  }

  /** 이벤트를 연출 · 대화창 · 숫자 팝업으로 짜고 그 길이만큼 재생기를 붙든다 (`onStateChanged` · 미뤄 둔 차례 연출) */
  private planEvents(state: BattleState, events: readonly BattleEvent[], focusTurn: Side | null): void {
    const aimed = ((): { unit: UnitId; ev: number } | null => {
      let a: { unit: UnitId; ev: number } | null = null;
      events.forEach((ev, i) => {
        if (ev.e === 'attacked') a = { unit: ev.target, ev: i };
        else if ((ev.e === 'tacticCast' || ev.e === 'uniqueSkillCast' || ev.e === 'itemUsed') && ev.target) a = { unit: ev.target, ev: i };
      });
      return a;
    })();
    {
      // 연출에 걸리는 시간만큼 판을 멈춘다. 그러지 않으면 2.6초짜리 공격 위로
      // 다음 유닛의 행동이 겹친다 — 대화창의 「크리티컬!」을 읽을 겨를도 없다.
      // 카메라가 이미 보고 있는 자리는 다시 「간다」고 기다리지 않는다(내 차례의 장수 — 2026-10-09)
      const poseMs = this.poses.plan(events, state, {
        camera: this.cueNow, intro: this.playback.phase !== 'awaitingInput', walkHere: this.playback.phase === 'awaitingInput',
        focusTurn,
      });
      // 첫 줄은 동작이 시작될 때, 효과 줄은 배지가 붙을 때 (2026-10-09) — 카메라가 시전자에게 가기도 전에
      // 「침묵을 걸었다」가 먼저 뜨지 않게
      const timing = this.poses.eventTiming;
      // 시간이 깎거나 채우는 HP — 아이콘 + 숫자 1초(`tickPopup`). HP 막대가 바뀌는 시각(`timing.effect`)에 맞춘다
      const ticked = new Map<UnitId, number>();
      events.forEach((ev, i) => {
        if (ev.e !== 'hpChanged') return;
        const kind = tickKind(state, ev);
        if (!kind) return;
        const n = ticked.get(ev.unit) ?? 0;
        ticked.set(ev.unit, n + 1);
        this.tickPopup(ev.unit, ev.delta, kind, (timing.effect[i] ?? 0) + n * TICK_POPUP_STAGGER_MS);
      });
      // 반격이 섞인 통 — 공격마다 그 동작이 시작될 때 왼쪽 · 오른쪽 판을 바꾼다(`strikes`). 반격이 없으면 예전 그대로 하나만
      const swings = events.flatMap((ev, i) => (ev.e === 'attacked' ? [{ by: ev.unit, target: ev.target, at: timing.start[i] ?? 0 }] : []));
      if (new Set(swings.map((w) => w.by)).size > 1) {
        this.strikes = swings;
        this.strikeRest = swings[0]!.target;
      }
      // 겨눈 장수는 **그 행동의** 동작이 시작될 때 오른쪽 판에 오른다 — `aimDue`
      const hit = aimed as { unit: UnitId; ev: number } | null;
      if (hit && this.strikes.length === 0) {
        const at = timing.start[hit.ev] ?? 0;
        if (at > 0) this.aimDue = { unit: hit.unit, at };
        else { this.aimedAt = hit.unit; this.aimDue = null; }
      }
      // 줄마다 제 이벤트의 시각에 — 「시전했다」는 시전 자세와, 「성공했다」는 배지와 함께
      const lines = describeEvents(state, events);
      const dues = lines.map((l) => (l.ev === undefined ? 0 : (l.effect ? timing.effect[l.ev] : timing.start[l.ev]) ?? 0));
      this.log.push(lines, dues);
      const first = dues.length > 0 ? Math.min(...dues) : 0;
      // **판은 자기가 설명하는 것을 기다린다** (2026-08-13). 대화는 연출 창에 맞춰
      // 간격을 좁히고, 그래도 모자라면(도트 정산처럼 연출이 없는데 할 말이 많은 구간)
      // 판이 그만큼 더 기다린다. 예전에는 말만 뒤로 밀려 최대 8줄까지 쌓였다.
      this.log.pace(poseMs - first);
      this.playback.hold(Math.max(poseMs, this.log.timeToDrain()));
      this.playBurstFor(events);
    }
  }

  /**
   * 고유기술 두루마리 연출과 책략의 일회성 시각 효과를 띄운다 (2026-08-13, 2026-09-15 개편).
   *
   * 갈래가 둘이고 판을 멈추는지가 다르다.
   *
   * | | 연출 | 판 |
   * |---|---|---|
   * | 고유기술 | 두루마리 8초 (`ui/skillFx.ts`) — 일회성 그림은 **안 잇는다** | 멈춘다 |
   * | 책략 | 곧바로 일회성 1초 | 안 멈춘다 (연출 창 1~2초 안에서 끝난다) |
   *
   * **저항당한 책략은 띄우지 않는다.** 환술이 막힌 것도 「걸렸다」로 보이면
   * 무엇이 통했는지 알 수 없다 — `resisted`가 그 갈림길이다.
   */
  /**
   * 동점 추첨 주사위 (2026-09-27, pptx 90쪽) — WT가 같은 장수가 둘 이상이면 굴린다.
   *
   * 순번은 엔진이 판을 만들 때 이미 뽑았다(`turnRank`). 여기서는 **보여 줄 뿐**이다 —
   * 무리마다 순번대로 「관우 → 조조」. 배치 사이에는 WT가 안 바뀌므로 지금 WT가 곧
   * 첫 차례의 WT다. `?dice=1`이면 동점이 없어도 전원을 순번대로 굴려 본다(눈으로 확인용).
   */
  private rollDice(): void {
    this.diced = true;
    this.diceTied = new Set();
    const mine = this.playback.viewSide;
    const alive = Object.values(this.state.units).filter((u) => u.alive);
    const byWt = new Map<number, UnitState[]>();
    for (const u of alive) byWt.set(u.wt, [...(byWt.get(u.wt) ?? []), u]);
    let groups = [...byWt.entries()]
      .filter(([, us]) => us.length > 1)
      .sort(([a], [b]) => a - b)
      .map(([, us]) => us);
    if (groups.length === 0 && diceForced()) groups = [alive];
    if (groups.length === 0) return;
    // 주사위가 도는 동안 순서 판의 동점 줄이 함께 반짝인다 (2026-10-06 기획자 확정)
    this.diceTied = new Set(groups.flat().map((u) => u.id));

    const toGroup = (us: UnitState[]): DiceGroup => ({
      members: [...us].sort((a, b) => a.turnRank - b.turnRank).map((u) => {
        const officer = combatantById.get(u.officer);
        return { name: officer ? pickOfficerName(officer) : u.officer, mine: u.side === mine };
      }),
    });
    this.dice.play(t('dice.title'), groups.map(toGroup));
    playSfx('dice');
  }

  /**
   * 덱 · 장면에 서는 컬렉션 — 순서와 개수는 엔진의 `firedCollections()`(북군 먼저, 진영마다 한 번)이고 화면은 글만 붙인다.
   * 마감이 그 개수로 정해지므로 화면이 따로 세면 장면과 카운트가 갈린다.
   */
  private deckCards(): DeckCard[] {
    return firedCollections(this.state).flatMap(({ side, source }) => {
      const c = collectionById.get(source);
      return c ? [{ id: c.id, side, title: collectionTitle(c), effect: effectLine(c) }] : [];
    });
  }

  /** 컬렉션 발동 장면이 도는 중인가 — 스모크가 읽는다 */
  get debugCollectionFx(): boolean { return this.collectionFx.active; }

  /** 주사위가 도는 중인가 · 지금 칸 — 스모크가 읽는다 */
  /** 순서 판이 실제로 그린 줄 — 스모크가 엔진의 예보(`turnForecast`)와 맞춘다 */
  debugOrder(): ReturnType<OrderPanel['debugRows']> { return this.order.debugRows(); }

  /** 순서 판으로 고른 장수(카메라가 붙어 있다) */
  /** 장수 팝업이 열린 장수 — 판에서 눌렀든 순서 판의 줄로 골랐든 (6단계에서 `orderFocus`를 합쳤다) */
  get debugOrderFocus(): UnitId | null { return this.selected; }
  /** 장수 팝업 — 열린 장수와 선 쪽 */
  get debugPopup(): { unit: UnitId | null; pos: string } {
    return { unit: this.popup.shown, pos: (document.getElementById('unitpop') as HTMLElement | null)?.dataset.pos ?? '' };
  }
  /** 배치 중 금테로 고른 내 기물 */
  get debugDeploying(): UnitId | null { return this.deploying; }

  get debugDice(): { active: boolean; frame: number } {
    // `create()`가 끝나기 전에도 물을 수 있다(스모크가 씬이 뜨자마자 묻는다)
    return { active: this.dice?.active ?? false, frame: this.dice?.frame ?? -1 };
  }

  private playBurstFor(events: readonly BattleEvent[]): void {
    // **효과음·성우는 대개 여기서 안 튼다.** 여기는 이벤트가 도착한 즉시(연출 시작
    // t=0) 도는 자리인데, 실제 타격·피격 자세는 카메라가 도착한 뒤(`CAM_LEAD_MS`)에야
    // 뜬다 — 그래서 소리가 그림보다 먼저 들리는 어긋남이 났다(기획자 지적
    // 2026-08-26). 그런 소리는 `poses.ts`가 짠 시각표(`SoundCue`)를 따라 `update()`의
    // `drainSounds()`가 튼다.
    //
    // **고유기술의 소리 둘은 `SkillFx`의 시간표가 튼다** (2026-09-15). 연출이 도는 동안은
    // `update()`가 `fx.active`를 보고 `poses`의 시각표를 통째로 건너뛰므로, 거기 큐를
    // 심으면 연출이 다 끝난 뒤에야 들린다(2026-08-31에 밟았다). 연출이 스스로 단을
    // 넘기는 그 프레임에 트는 것이 그림과 맞는 유일한 자리다.
    for (const ev of events) {
      if (ev.e === 'uniqueSkillCast') {
        const skill = skillById.get(ev.skill);
        if (!skill) continue;
        // 이름·설명은 **화면 언어로** 낸다 — 기술명만 `skill.name`이라 배너가
        // 「郭嘉 — 「유언계책」」으로 섞였던 적이 있다 (2026-09-11)
        this.fx.play(skill.id, pickSkillName(skill), pickSkillText(skill));
      }
    }
    // 「선공」 · 「함정」 · 「십면매복」처럼 즉시 WT만 밀고 끝나는 것 — 엔진에 흔적이 남지 않아 화면이 물고 있는다.
    // 「다음 차례를 받을 때까지」가 기획자 확정이라 `controlGranted`에서 지운다.
    //
    // **어떤 것이 그런지는 데이터가 안다.** `instantWt`는 추출기가 Effect DSL을 훑어 뽑은 표라
    // (`modifyWt` · `turns` 없음 · 당기면 buff / 밀면 debuff), 「선공」에 지속이 붙는 날 표에서 저절로 빠진다.
    const { instantWt } = VISUAL_EFFECTS.persistent;
    for (const ev of events) {
      if (ev.e === 'controlGranted') this.pendingRings.clear(ev.unit);
      if (ev.e !== 'wtChanged') continue;
      // 이유는 `tactic:{id}` / `skill:{id}` 꼴이다 (`rules/battle.ts`)
      const kind = (instantWt as Record<string, 'buff' | 'debuff' | undefined>)[ev.reason];
      if (kind) this.pendingRings.mark(ev.unit, ringOf(kind, ev.reason.startsWith('skill:') ? 'skill' : undefined));
    }
  }

  /**
   * `poses.ts`가 짠 시각표에서 지금 막 닿은 소리 큐 하나를 실제로 튼다
   * (`playBurstFor`의 주석 참조 — 카메라가 도착한 뒤, 자세가 뜨는 그 순간이다).
   */
  private playSoundCue(cue: SoundCue): void {
    switch (cue.k) {
      case 'attackHit': {
        // 무기에 따라 소리가 갈린다(`audio/attackSfx.ts`). 쓰러진 장수도 `state.units`에서 빠지지 않는다
        const attacker = this.state.units[cue.ev.unit];
        if (attacker) playSfx(attackSfxFor(attacker.officer), { from: attackSfxFrom(attacker.officer) });
        else playSfx('battle_attack');
        break;
      }
      case 'moveStart': playSfx('battle_moving'); break;
      // 차례 목소리 — 카메라가 닿고 평상 동작이 시작되는 그 순간 (2026-12-14 기획자)
      case 'turnStart': if (cue.unit === this.state.activeUnit) this.voiceTurn(true); break;
      case 'castStart': playSfx('battle_spell'); break;
      case 'dieBlink': playSfx('battle_dead'); break;
      case 'healGlint': this.healGlint(cue.unit, cue.ms, cue.kind); break;
      case 'castLand': playSfx(cue.sound); break;
      case 'burn': this.burn(cue.unit); break;
      case 'burnSound': playSfx('fire'); break;
      case 'supplyTaken':
        // 판이 끝나는 소리 — 전용 녹음이 없어 개전 함성을 다시 쓴다(배치 → 전투 때 한 번 튼 그 소리)
        playSfx('roar2');
        this.pulseDepot(cue.cell, cue.ev.winner);
        break;
      // 'skillCastStart'는 없다 — 고유기술 성우는 `playBurstFor()`가 배너를 띄우는
      // 그 자리에서 곧바로 튼다(위 주석 참조). `fx.active`인 동안 이 시각표 자체가
      // 멈춰 있어 여기로는 오지 않는다.
      case 'terrainSet': {
        // 지형이 **생길 때**만 소리가 있다 — 수계(`water`)뿐이다. 화계(`fire`) 생성,
        // 화계를 끄거나(`removeTerrain`) 수계를 메우는 책략은 아직 녹음이 없어
        // 조용히 넘어간다(효과·판정은 이미 `state.terrain`에 정상 반영돼 있다).
        if (cue.ev.terrain === 'water') playSfx('water');
        break;
      }
    }
  }
}

/** 그 수를 둔 장수 · 겨눈 장수 · 멈춘 화면에서의 자세 — 통의 첫 행동이 정한다(반격은 그 뒤에 온다). 행동이 없는 수(화상 …)면 `null` */
function actOf(events: readonly BattleEvent[]): { by: UnitId; to: UnitId | null; pose: number } | null {
  for (const ev of events) {
    switch (ev.e) {
      case 'attacked': return { by: ev.unit, to: ev.target, pose: POSE.attack };
      case 'tacticCast': case 'uniqueSkillCast': case 'itemUsed': return { by: ev.unit, to: ev.target ?? null, pose: POSE.cast };
      case 'uniqueSkillResolved': return { by: ev.unit, to: null, pose: POSE.cast };
      case 'moved': if (!ev.pushed) return { by: ev.unit, to: null, pose: POSE.idle }; break;
      case 'challengeOffered': return { by: ev.by, to: ev.to, pose: POSE.idle };
    }
  }
  return null;
}

/** 판 위 글자의 명조 묶음 — `style.css`의 `--serif`를 그대로 읽는다(몽골어는 키릴 명조가 앞에 선다). */
function serifFont(): string {
  return getComputedStyle(document.documentElement).getPropertyValue('--serif').trim() || "'Song Myung', serif";
}

/**
 * 판 위 글자(치명률 · 즉사 · 시간 HP)의 글꼴 조각을 판이 설 때 미리 받는다 — 캔버스는 그린 뒤 도착한 글꼴로 **다시 그리지 않아**,
 * 조각이 늦으면 그 글자만 대체 글꼴로 남는다(DOM 글자는 저절로 바뀐다). 첫 글자는 정찰이 끝난 뒤라 그 전에 온다.
 */
function warmBoardFont(): void {
  void document.fonts?.load(`bold 34px ${serifFont()}`, `+-0123456789${t('board.criticalRate', { n: 0 })}${t('board.instantKill')}`)
    .catch(() => { /* 못 받으면 대체 글꼴로 그린다 */ });
}

/** 두 색을 채널별로 섞는다. WT 게이지가 회색 → 흰색으로 넘어가는 데 쓴다. */
function lerpColor(from: number, to: number, t: number): number {
  const k = Math.max(0, Math.min(1, t));
  const mix = (shift: number): number => {
    const a = (from >> shift) & 0xff;
    const b = (to >> shift) & 0xff;
    return Math.round(a + (b - a) * k) << shift;
  };
  return mix(16) | mix(8) | mix(0);
}

/** 깜빡임의 숨 한 번(밝음 → 어두움) */
const TUT_GLOW_MS = 550;

/** 깜빡일 단추 · 줄 — 판 위의 칸 · 장수는 `null`(씬이 그린다). 고르는 이름은 스모크가 쓰는 `data-*` 그대로 */
/** 안내가 가리키는 판때기 자리 → 그 요소 (`TutorialSpot`, 기본 3). 장수 정보는 아래 칸(`#ctx-card`)의 장수 카드다 */
const GUIDE_SPOT_SELECTOR: Record<TutorialSpot, string> = {
  order: '#race',
  day: '#infobar .ib-day',
  leadership: '#ctx-card .oc-ab.leadership',
  sp: '#infobar .ib-sp',
  skillSp: '#ctx-card .oc-skill .oc-sp',
};

function hintElement(h: Hint): Element | null {
  const q = (sel: string): Element | null => document.querySelector(sel);
  switch (h.at) {
    // 전투 중 명령은 판 위 돌림판이 받는다(`#cmd`는 숨는다) — 돌림판이 그 명령을 보여 줄 때 가운데 기호가 깜빡인다
    case 'command': return q(`#wheel .cw-sym[data-item="${h.cmd}"]`);
    // 고유기술 · 대결은 명령 돌림판의 맨 앞 칸이다(전투 화면 개편 2 · 4단계 — 물음 팝업이 없다)
    case 'unique': return q('#wheel .cw-sym[data-item="unique"]');
    case 'challenge': return q(`#wheel .cw-sym[data-item="${h.kind}"]`);
    case 'bitter': return q(`#ctx-flow [data-action="${h.yes ? 'bitterYes' : 'bitterNo'}"]`);
    case 'tactic': return q(`#ctx-flow [data-tactic="${h.id}"]`);
    case 'commit': return q('#ctx-flow [data-action="commit"]');
    case 'cell': case 'unit': return null;
  }
}
