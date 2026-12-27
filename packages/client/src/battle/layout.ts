/**
 * 보드 레이아웃 상수.
 *
 * 셀을 96×120으로 잡으면 `25열 × 96 = 2400`, `20행 × 120 = 2400`이 되어
 * **보드 전체가 정확히 정사각형**이 된다. 초상화 원본(440×540)의 세로비도 그대로 유지된다.
 */

import { DEFAULT_BOARD } from '@samchess/rules';
import type { Side, Vec2 } from '@samchess/rules';

export const CELL_W = 96;
export const CELL_H = 120;

/**
 * 판의 칸 수와 픽셀 크기. **판마다 다르다** — 대전은 25×20(2400²), 도적떼 방어전은
 * 25×15(2400×1800, GDD §5.11). 전투 화면은 `state.boardSize`에서 이것을 만들어 들고
 * 다닌다 — 상수로 적으면 도적떼 판에서 아래 5행이 빈 칸으로 그려지고 클릭이 판 밖을 짚는다.
 */
export interface BoardDims {
  cols: number;
  rows: number;
  /** 월드 픽셀 */
  w: number;
  h: number;
  /** 판을 180° 돌려 그린다 — 북군으로 앉은 사람(`boardFlipFor`, 2026-11-18) */
  flip: boolean;
}

export const boardDims = (size: Readonly<Vec2> = DEFAULT_BOARD, flip = false): BoardDims =>
  ({ cols: size.x, rows: size.y, w: size.x * CELL_W, h: size.y * CELL_H, flip });

/**
 * **판을 돌려 그리는가** (2026-11-18 기획자) — 사람은 언제나 남군처럼 아래에서 위로 올라가며 둔다.
 *
 * 엔진 · 서버는 절대 좌표 판 하나 그대로이고(`rotate180`), 북군으로 앉은 사람의 **화면만** 판을 180° 돌린다 — 칸 ↔ 화면의
 * 변환 둘(`cellCenter` · `cellAt`)이 `BoardDims.flip`을 보고, 좌표 눈금은 Y…A · 20…1로 선다. 지도 그림은 장식이라 안 돌린다
 * (돌리면 그려진 성 · 산이 거꾸로 선다). 판정에 쓰이는 칸(성채 · 군량고)은 칸에 붙어 있어 함께 돈다.
 *
 * **자리가 정해진 판(튜토리얼 · 옛 전장)도 안 돌린다** (2026-12-28) — 그 판의 강 · 다리 · 성은 지도 그림에 그려져 있어 칸만 돌리면 어긋난다.
 * **수성전은 안 돌린다** — 방어자는 수비대 편집(성채가 위)에서 본 그대로 제 성을 지키는 판을 본다(리플레이 · 관전).
 * 서버 없이 이 길을 보는 통로는 데모 판의 `?demo=1&side=P2`다(`tools/flip_ux.ts`).
 */
export function boardFlipFor(viewSide: Side, scenario: string | null | undefined): boolean {
  return viewSide === 'P2' && scenario !== 'siege' && scenario !== 'tutorial';
}

/** 판 칸 → 화면 칸. 돌려 그리면 뒤집는다 — **제 역함수**라 화면 칸 → 판 칸도 이것이다 */
export const viewCell = (x: number, y: number, dims: BoardDims): { x: number; y: number } =>
  (dims.flip ? { x: dims.cols - 1 - x, y: dims.rows - 1 - y } : { x, y });

/** 대전 판 — 25 × 20, 2400 × 2400 */
export const DUEL_BOARD: BoardDims = boardDims();

/**
 * 타일 상단 바 3종 — HP · MP · WT (GDD §3.10 「기물 아이콘 구성」).
 * 셀 하나에 세 줄이 겹치지 않게 pitch(= 높이 + 간격)로 자리를 잡는다.
 */
export const BAR_W = CELL_W - 12;          // 84
export const BAR_H = 5;
export const BAR_PITCH = BAR_H + 2;
/**
 * HP 바의 중심 y — **타일 아래쪽** 가장자리에서 조금 안쪽 (2026-10-09 기획자 지정, 예전엔 위쪽이었다).
 * 머리 위에 얹으면 위 칸 장수의 발치와 붙어 누구의 체력인지 헷갈렸다. 이름은 옛 자리 그대로다.
 */
export const BAR_TOP = CELL_H / 2 - 7;
/** 바의 왼쪽 끝 x. origin을 (0, 0.5)로 두고 width만 줄여 게이지를 만든다 */
export const BAR_LEFT = -BAR_W / 2;

/**
 * 배지 4종의 자리 (GDD §3.10 「기물 아이콘 구성」).
 * 상단 바 3줄(−53 ~ −39)과 하단 이름표(+46) 사이를 쓴다.
 */
export const BADGE = {
  top: -30,
  bottom: 33,
  left: -CELL_W / 2 + 6,
  right: CELL_W / 2 - 6,
  /** 상태 점 하나의 반지름과 간격 */
  dotR: 3.5,
  dotGap: 9,
  /** 점으로 표시할 최대 개수. 넘치면 마지막을 「+」로 바꾼다 */
  dotMax: 4,
} as const;

/**
 * 좌표 눈금 — 첫 행에 열 이름(`A`~`Y`), 첫 열에 행 번호(`1`~`20`).
 *
 * 시스템 대화창의 `(A3 → E3)` 표기와 **같은 규약**이라(`ui/eventText.ts`의 `cellName`),
 * 대화를 읽고 판에서 그 칸을 짚을 수 있다.
 *
 * 글자는 월드 좌표에 붙지만 **화면에서는 늘 같은 크기로 보여야 한다** — 기본 배율에서
 * 셀이 18px대로 줄어드는데 글자까지 함께 줄면 아무것도 읽히지 않는다.
 * 그래서 그릴 때는 크게 만들고 카메라 배율의 역수로 되돌린다(`LABEL.sizePx / (fontPx × zoom)`).
 */
export const LABEL = {
  /** 원본 글자 크기(월드). 축소해서 쓰므로 넉넉히 잡는다 */
  fontPx: 40,
  /** 화면에서 유지할 크기 */
  sizePx: 15,
  /** 셀 가장자리에서 띄우는 간격(월드) */
  pad: 5,
  /**
   * 지도 귀퉁이 위로 내려오는 나무 테의 귀퉁이쇠(`style.css`의 `#board::after`)가 지도를 덮는 길이 — 지도 폭에 대한 비율.
   * 맨 왼쪽 위 칸의 「A」는 이만큼 오른쪽으로, 「1」은 아래로 비켜 선다(2026-10-08). 나머지 글자는 쇠장식에 안 닿는다.
   * 귀퉁이쇠 W(판 폭 4.4%) − 나무 띠(2.04%) ≈ 판 폭 2.36%인데, 쇠장식이 비스듬히 깎여 글자 높이에서는 그보다 짧다 — 지도 폭 2%로 둔다. 테 그림을 바꾸면 이 값도 함께 잰다.
   */
  cornerInset: 0.02,
} as const;

/**
 * 판 칸 → 셀 중심의 픽셀 좌표. **판을 받는다** — 북군 화면은 돌려 그리므로(`boardFlipFor`) 판 없이 부르는 자리가
 * 하나라도 있으면 그 그림만 반대편에 선다. 인자를 빼먹을 수 없게 필수로 둔다.
 */
export const cellCenter = (x: number, y: number, dims: BoardDims): { x: number; y: number } => {
  const v = viewCell(x, y, dims);
  return { x: v.x * CELL_W + CELL_W / 2, y: v.y * CELL_H + CELL_H / 2 };
};

/** 셀의 왼쪽 위 픽셀 — 칸을 칠하는 자리(`fillRect`)가 쓴다 */
export const cellCorner = (x: number, y: number, dims: BoardDims): { x: number; y: number } => {
  const v = viewCell(x, y, dims);
  return { x: v.x * CELL_W, y: v.y * CELL_H };
};

/** 픽셀 좌표 → 판 칸. 보드 밖이면 null */
export function cellAt(px: number, py: number, dims: BoardDims = DUEL_BOARD): { x: number; y: number } | null {
  const x = Math.floor(px / CELL_W);
  const y = Math.floor(py / CELL_H);
  if (x < 0 || x >= dims.cols || y < 0 || y >= dims.rows) return null;
  return viewCell(x, y, dims);
}

/** 화면 방향(오른쪽 = 1) ↔ 판 방향 — 돌려 그리면 좌우가 뒤집힌다(`facingOf`) */
export const screenDir = (dir: 1 | -1, dims: BoardDims): 1 | -1 => (dims.flip ? (dir === 1 ? -1 : 1) : dir);

export const COLOR = {
  boardLight: 0x2a2d34,
  boardDark: 0x23262c,
  grid: 0x3a3f47,
  campP1: 0x1e3a2f,
  campP2: 0x3a1e24,
  p1: 0x4ea36b,
  p2: 0xc0524f,
  selected: 0xf0c674,
  moveHint: 0x4ea36b,
  /** 공격이 닿는 칸 전체 (대상이 없어도 칠한다) */
  attackRange: 0x8a4a48,
  /** 실제로 칠 수 있는 적이 서 있는 칸 */
  attackHint: 0xc0524f,
  /** 책략 조준 — 대상 후보 */
  aimHint: 0x9b6bd0,
  /** 조준 후보 꼬마의 네온 — 적 붉은 · 아군 초록 (2026-12-16 기획자) */
  neonFoe: 0xff2a1a,
  neonAlly: 0x2fe05a,
  /** 튜토리얼 「다음에 누를 곳」 깜빡임 — 초록 (2026-11-29 기획자, 그전 금빛. 누르라고 이끄는 빛은 초록 · `style.css`의 `.tut-hint`와 같은 색) */
  tutGlow: 0x3ddc6a,
  /** 배지 — 버프(파랑) · 디버프(빨강) · 고유기술(금) */
  buff: 0x5b9bd5,
  debuff: 0xd9534f,
  skillReady: 0xf0c674,
  skillUsed: 0x6a7078,
  /** 조조 「영웅론」에 봉인됨 — 다 쓴 회색과 갈라야 「아직 남았는데 못 쓴다」가 보인다 */
  skillSealed: 0xb0413e,
  hpFull: 0x5cb85c,
  hpLow: 0xd9534f,
  mp: 0x5b9bd5,
  /** WT 게이지 — 행동이 멀면 회색, 차오를수록 흰색 (GDD §3.10 「WT(흰색→회색)」) */
  wt: 0xdddddd,
  wtIdle: 0x666c75,
  /** 게이지가 다 찼을 때(= 제어권 획득) */
  wtReady: 0xf0c674,
  barBack: 0x11131a,
  /** 좌표 눈금 — 어두운 격자 위 */
  label: '#b6bcc6',
  /** 좌표 눈금 — **지도 위**. 먹으로 쓰고 종이색으로 두른다 (2026-08-14) */
  labelInk: '#40372a',
  labelPaper: '#f4eddd',
  /** 지도 위의 격자선. 먹빛이라 수채 지도를 덮지 않는다 */
  gridInk: 0x5a4b38,
} as const;
