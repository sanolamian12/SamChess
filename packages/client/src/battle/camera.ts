/**
 * 카메라 연출 — 100% / 200% 포커스 (기획 pptx 28쪽)
 *
 * ```
 * 100%   판 전체가 화면에 들어가는 배율 (지금까지의 기본값)
 *          · 적군이나 아군이 이동할 때
 *          · 아군의 턴도 적군의 턴도 아닌 채 시간이 흐를 때
 * 200%   그 두 배
 *          · 공격 — **피격되는 대상**을 중심으로. 여럿이 맞으면 포커스를 옮겨 가며
 *          · 책략·명상 — **시전자**
 *          · 내 캐릭터의 차례가 되었을 때
 *          · 카드나 기물을 눌렀을 때 그 자리로
 * ```
 *
 * 「갑자기 한번에 조절하지 말고 부드럽게」가 28쪽의 마지막 줄이다. 그래서 목표만 정해
 * 두고 `CameraRig`가 매 프레임 지수 감쇠로 따라간다 — 트윈을 관리하지 않으므로
 * **연출 도중에 목표가 바뀌어도 끊기지 않고 방향만 바뀐다.** 다중 피격에서 포커스가
 * 대상 사이를 옮겨 다니는 것이 정확히 그 경우다.
 *
 * **이 파일은 Phaser를 부르지 않는다.** `poses.ts`가 Phaser를 모르는 것과 같은 이유다 —
 * 순수 계산이라 헤드리스로 시간표를 잴 수 있고, 눈으로는 부드러움을 검증할 수 없다.
 * 실제 카메라에 값을 넣는 일은 `BattleScene`이 한다.
 */

import type { Vec2 } from '@samchess/rules';
import { CELL_H, CELL_W, DUEL_BOARD, cellCenter } from './layout.ts';
import type { BoardDims } from './layout.ts';

/** 판 전체 (28쪽의 「100% 확대 비율」) */
export const SCALE_FIT = 1;
/**
 * 포커스 배율.
 *
 * 28쪽은 200%였는데 **2026-08-12에 300%로 올렸다** — 기획자가 눈으로 확인하려는 값이라
 * 되돌릴 수 있다. 여기 한 숫자만 고치면 되고, `camera.test.ts`가 배율을 이 상수로
 * 검증하므로 바꿔도 테스트가 따라온다.
 */
export const SCALE_FOCUS = 3;

/**
 * 언제부터 무엇을 볼지. `from`은 **연출 계획 전체 기준의 절대 시각(ms)** 이다 —
 * `PoseDirector`의 공용 커서와 같은 시계를 쓴다. 카메라만 따로 0에서 세면
 * 자세와 어긋나 "때리는 그림이 뜬 뒤에야 화면이 옮겨 가는" 일이 생긴다.
 */
export interface CameraCue {
  from: number;
  scale: number;
  /** 바라볼 칸. `null`이면 판 한가운데 */
  cell: Vec2 | null;
  /**
   * 화면을 **오른쪽으로 비켜 세우는 양** — 보이는 폭에 대한 비율(0.25면 칸이 화면 왼쪽 1/4 자리에 온다).
   *
   * 장수 팝업이 판 오른쪽 가운데에 서므로(전투 UI 개편 6단계, 2026-10-06 기획자 확정) 그 장수를 왼쪽 가운데로 보낸다.
   * 비켜 선 뒤에도 판 밖으로는 안 나간다 — 판 오른쪽 끝의 칸은 그만큼 못 민다(그때는 팝업이 왼쪽으로 비켜 선다).
   */
  lean?: number;
  /**
   * 화면에 가로 · 세로 이만큼의 칸이 들게 확대한다 — 있으면 `scale`보다 이긴다 (전투 화면 개편 2 · 4차, 2026-12-02 기획자 —
   * 자동 포커싱은 「가로 8칸 · 세로 8칸 정도」, 판 전체는 판 전체를 보고 대상을 고르는 기술일 때만). 둘 중 빡빡한 축에 맞춘다.
   */
  cells?: number;
}

/** 자동 포커싱이 비추는 칸 수 — 가로 · 세로 (2026-12-02 기획자) */
export const FOCUS_CELLS = 8;

/**
 * **판 바깥 여유** — 확대한 카메라가 판 밖으로 이만큼은 나갈 수 있다 (전투 화면 개편 2 · 2단계, 2026-12-02 기획자).
 *
 * 장수 밑 한 칸에 명령 돌림판(〈 심볼 〉)이 서므로, 맨 아래 줄 · 맨 왼쪽 · 맨 오른쪽 열의 장수를 비출 때 그 자리가 화면 안에
 * 있어야 한다. 그래서 **아래로 한 줄, 좌우로 한 열**을 더 비출 수 있다. 위는 그대로(판 끝에 붙는다).
 * 판 한가운데 장수를 비출 때는 아무것도 안 바뀐다 — 가두는 경계만 넓어진다.
 */
export const EDGE_PAD = { side: CELL_W, bottom: CELL_H } as const;

/** 카메라가 놓일 자리 — 월드 좌표와 배율 */
export interface View {
  zoom: number;
  x: number;
  y: number;
}

/**
 * 시각 → 큐. 큐는 시각 오름차순이고, 가장 최근 것이 지금 유효하다.
 *
 * 생성자 파라미터 프로퍼티(`constructor(private cues)`)를 쓰지 않는다 — 이 파일은
 * `poses.test.ts`가 **Node 타입 스트리핑으로 그대로 실행**하는데, 그 문법은 지원되지 않는다.
 */
export class CameraTrack {
  private readonly cues: readonly CameraCue[];

  constructor(cues: readonly CameraCue[] = []) {
    this.cues = cues;
  }

  get length(): number { return this.cues.length; }

  /** `t` 시점에 유효한 큐. 첫 큐보다 이르면 `null` — 그때는 화면이 알아서 정한다. */
  at(t: number): CameraCue | null {
    let found: CameraCue | null = null;
    for (const cue of this.cues) {
      if (cue.from > t) break;
      found = cue;
    }
    return found;
  }

  /** 테스트가 읽는다 — 계획된 큐 전부 */
  get all(): readonly CameraCue[] { return this.cues; }
}

export const EMPTY_TRACK = new CameraTrack();

/**
 * 큐를 실제 카메라 자리로 바꾼다.
 *
 * **화면이 판 밖으로 나가지 않게 가둔다** — 다만 `EDGE_PAD`(좌우 한 열 · 아래 한 줄)만큼은 나갈 수 있다. 가장자리 기물을
 * 비추면 그 밑 · 옆에 명령 돌림판이 설 자리가 필요해서다. 그보다 더 나가면 빈 공간이 되고 좌표 눈금(첫 행·첫 열)도 밀려 나간다.
 * 배율이 낮아 판이 화면보다 작을 때는 가둘 것이 없으므로 한가운데에 둔다.
 *
 * @param fitZoom 판 전체가 들어가는 배율 (= 100%)
 */
export function viewOf(
  cue: CameraCue, fitZoom: number, viewW: number, viewH: number, board: BoardDims = DUEL_BOARD,
): View {
  // **확대는 대전 판 기준을 넘지 않는다** (2026-10-22). 배율이 「판 전체가 들어가는 배율」의 곱이라 판이 작으면
  // 확대가 그만큼 세진다 — 튜토리얼 9 × 9에서 300%가 세 칸 남짓만 비춰 Pawn의 두 칸 앞 대상이 화면 밖이었다.
  // 대전 판(정사각 2400)과 도적떼 판은 이 값이 `fitZoom`과 같아 아무것도 안 바뀐다
  const duelFit = Math.min(viewW / DUEL_BOARD.w, viewH / DUEL_BOARD.h);
  const zoom = cue.cells ? Math.max(fitZoom, Math.min(viewW / (cue.cells * CELL_W), viewH / (cue.cells * CELL_H)))
    : cue.scale > 1 ? Math.max(fitZoom, Math.min(fitZoom, duelFit) * cue.scale) : fitZoom * cue.scale;
  const center = cue.cell ? cellCenter(cue.cell.x, cue.cell.y, board) : { x: board.w / 2, y: board.h / 2 };
  return {
    zoom,
    x: clampAxis(center.x + (cue.lean ?? 0) * (viewW / zoom), viewW / zoom, board.w, EDGE_PAD.side, EDGE_PAD.side),
    y: clampAxis(center.y, viewH / zoom, board.h, 0, EDGE_PAD.bottom),
  };
}

/** 한 축을 가둔다 — 판(0 ~ `board`)에 앞 · 뒤 여유(`padLo` · `padHi`)를 더한 구간 안에 화면이 들게 */
function clampAxis(center: number, span: number, board: number, padLo: number, padHi: number): number {
  if (span >= board) return board / 2;        // 판이 화면보다 작다 — 가운데 (여유는 확대했을 때만 쓴다)
  const half = span / 2;
  const lo = -padLo + half;
  const hi = board + padHi - half;
  if (lo > hi) return board / 2;
  return Math.min(Math.max(center, lo), hi);
}

/** 1초 동안 목표까지 남은 거리의 이만큼을 좁힌다. 프레임률과 무관하게 같은 속도가 된다. */
const FOLLOW_PER_SEC = 0.95;
/** 이보다 가까우면 붙여 버린다 — 영원히 수렴만 하는 것을 막는다 */
const SNAP_PX = 0.5;
const SNAP_ZOOM = 1e-4;
/** 「가까이 왔다」 — 화면 픽셀로 이만큼 안 */
const NEAR_PX = 12;
/** 튜토리얼 안내가 카메라를 옮길 때의 빠르기 — 1초에 99.5%(보통 95%) (2026-11-10 기획자: 주유 · 부표로 가는 데 오래 걸렸다) */
export const GUIDE_FOLLOW_PER_SEC = 0.995;

/**
 * 목표를 향해 매 프레임 다가가는 카메라.
 *
 * 배율은 **로그 공간에서** 섞는다. 선형으로 섞으면 1→2가 2→1보다 느리게 느껴진다
 * (배율은 곱셈으로 인지되기 때문). 로그를 쓰면 양방향이 같은 속도가 된다.
 */
export class CameraRig {
  private view: View | null = null;
  private want: View | null = null;

  /** 이 자리를 향해 간다. 매 프레임 불러도 된다 — 목표만 갈아 끼운다. */
  target(view: View): void {
    this.want = view;
    this.view ??= { ...view };      // 첫 목표는 곧바로 그 자리에서 시작한다
  }

  /** 트윈 없이 바로 놓는다 (창 크기 변경·전투 시작 등) */
  snap(view: View): void {
    this.view = { ...view };
    this.want = { ...view };
  }

  /** 출발점만 놓는다(목표는 그대로) — 손으로 옮긴 화면에서 자동으로 돌아올 때, 옛 자동 자리로 튀지 않고 지금 화면에서 미끄러진다 */
  from(view: View): void {
    this.view = { ...view };
  }

  /** 목표에 닿았는가. 스모크 테스트가 클릭 전에 이걸 기다린다. */
  get settled(): boolean {
    if (!this.view || !this.want) return true;
    return Math.abs(this.view.x - this.want.x) < SNAP_PX
      && Math.abs(this.view.y - this.want.y) < SNAP_PX
      && Math.abs(this.view.zoom - this.want.zoom) < SNAP_ZOOM * Math.max(1, this.want.zoom);
  }

  /** 목표 가까이 왔는가(남은 거리가 `NEAR_PX` 안) — 끝까지 붙기를 기다리지 않아도 되는 자리(튜토리얼 안내의 카메라) */
  get near(): boolean {
    if (!this.view || !this.want) return true;
    return Math.abs(this.view.x - this.want.x) < NEAR_PX && Math.abs(this.view.y - this.want.y) < NEAR_PX
      && Math.abs(Math.log(this.view.zoom) - Math.log(this.want.zoom)) < 0.02;
  }

  /** 매 프레임. 카메라에 넣을 값을 돌려준다. 목표가 없으면 `null`. `follow`는 1초에 좁히는 몫(기본 `FOLLOW_PER_SEC`) */
  update(deltaMs: number, follow = FOLLOW_PER_SEC): View | null {
    const view = this.view;
    const want = this.want;
    if (!view || !want) return null;
    if (this.settled) {
      this.view = { ...want };
      return this.view;
    }
    const k = 1 - (1 - follow) ** (Math.max(0, deltaMs) / 1000);
    view.x += (want.x - view.x) * k;
    view.y += (want.y - view.y) * k;
    view.zoom = Math.exp(Math.log(view.zoom) + (Math.log(want.zoom) - Math.log(view.zoom)) * k);
    return view;
  }

  /** 지금 자리. 아직 목표를 받지 않았으면 `null`. */
  get current(): View | null { return this.view; }
}
