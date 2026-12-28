/**
 * 전투 상태 원시 연산 — 조회 · 체력 · 사망 · 공격 판정
 *
 * `battle.ts`(스케줄러·의도 처리)와 `effects.ts`(Effect DSL)가 함께 쓰는 바닥층이다.
 * 이 파일은 위 두 모듈을 import하지 않는다 — 순환 참조를 막기 위한 경계다.
 */

import { combatantById, skillById } from '@samchess/data';
import {
  FORMULA,
  type ActiveStatus,
  BLOCKING_TERRAIN,
  type RosterBonus,
  type BattleConfig,
  type BattleEvent,
  type BattleState,
  type Side,
  type StatusId,
  type UnitId,
  type UnitState,
  type BattleMode,
  type Vec2,
} from './types.ts';
import { applyFinalDamage, heldEffectOf, heldOf } from './held.ts';
import { attackCells, inBounds, legalMoves, threatRange } from './pieces.ts';
import { roll } from './rng.ts';
import { BANDIT_SIDE, raidZone } from './raid.ts';
import { mergeWounds, woundPenalty } from './wounds.ts';
import type { Wounds } from './wounds.ts';
import { SIEGE_DEFENDER } from './siege.ts';

export const SIDES: readonly Side[] = ['P1', 'P2'];
/**
 * 대전 · 공성전 부대의 인원 — **3 ~ 5명**, 진영마다 달라도 된다(3 vs 5도 선다. 부대 통합, 2026-11-30 기획자).
 * 엔진은 인원을 명단에서 센다 — `BattleMode`를 읽지 않는다.
 */
export const SQUAD_MIN = 3;
export const SQUAD_MAX = 5;

/**
 * 옛 모드의 인원 — **엔진은 안 읽는다.** meta · 서버가 모드를 걷을 때까지(부대 통합 3 · 4단계) 남겨 둔 다리다.
 * @deprecated 인원은 명단 길이로 센다
 */
export const UNITS_PER_SIDE: Record<BattleMode, number> = { '3v3': 3, '5v5': 5 };

export const other = (side: Side): Side => (side === 'P1' ? 'P2' : 'P1');

/**
 * 전투가 끝났는가. **`winner`만 보면 안 된다** — 무승부는 `winner`가 null이면서 끝난 상태다.
 * 판정 이후의 처리를 멈출 때는 전부 이걸 쓴다.
 */
export const isOver = (state: BattleState): boolean => state.phase === 'finished';
export const samePos = (a: Vec2, b: Vec2): boolean => a.x === b.x && a.y === b.y;
/** 체스판 거리(체비쇼프) — "8방향 내 1칸"이 곧 거리 1이다 */
export const chebyshev = (a: Vec2, b: Vec2): number => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

// ═══════════════════════════════════════════════════════════════
// 조회
// ═══════════════════════════════════════════════════════════════

export function unitsOf(state: BattleState, side: Side): UnitState[] {
  return Object.values(state.units).filter((u) => u.side === side);
}

export function aliveUnits(state: BattleState): UnitState[] {
  return Object.values(state.units).filter((u) => u.alive);
}

/**
 * WT 동점 정렬 — 동점 순번(`turnRank`)이 작은 쪽이 먼저 (2026-09-27).
 * 제어권(`grantControl`) · 「다음 차례의 적」 · 순서 예보(`turnForecast`)가 **같은 셈**을 쓴다.
 */
export const byTurnRank = (a: UnitState, b: UnitState): number =>
  a.turnRank - b.turnRank || a.id.localeCompare(b.id);

export function unitAt(state: BattleState, pos: Vec2): UnitState | undefined {
  return aliveUnits(state).find((u) => samePos(u.pos, pos));
}

export function findStatus(unit: UnitState, status: StatusId): ActiveStatus | undefined {
  return unit.statuses.find((s) => s.status === status);
}

export const hasStatus = (unit: UnitState, status: StatusId): boolean => findStatus(unit, status) !== undefined;

export function removeStatus(unit: UnitState, st: ActiveStatus, events: BattleEvent[]): void {
  const i = unit.statuses.indexOf(st);
  if (i < 0) return;
  unit.statuses.splice(i, 1);
  events.push({ e: 'statusExpired', unit: unit.id, status: st.status });
}

/**
 * 1회 소모형 상태(「증폭」·「반감」)를 1회 깎고, 0이 되면 제거한다.
 *
 * **`charges`가 없는 상태는 건드리지 않는다.** 같은 `critical100`이라도
 * 책략 「증폭」은 1회 소모형이고 A급 「일당백」은 time 190짜리 지속형이다 —
 * 후자를 공격 한 번에 지워버리면 안 된다. 만료는 지속시간이 알아서 처리한다.
 */
export function consumeCharge(unit: UnitState, st: ActiveStatus, events: BattleEvent[]): void {
  if (st.charges === undefined) return;
  st.charges -= 1;
  if (st.charges > 0) return;
  removeStatus(unit, st, events);
}

/**
 * 해당 유닛의 지시를 내리는 진영. 보통은 자기 편이지만
 * 「유인」·「초선」으로 조종당하는 동안에는 조종자의 편이다.
 */
export function controllingSide(state: BattleState, unit: UnitState): Side {
  if (!unit.control) return unit.side;
  return state.units[unit.control.by]?.side ?? unit.side;
}

/**
 * **이 장수의 차례를 `side`의 사람이 두는가** (2026-12-28). 보통은 `controllingSide`와 같은 물음이다. 사람이 장수 하나만 맡은 판
 * (`state.solo`, 옛 전장)에서는 그 장수의 차례와 **그 장수가 조종하는** 적의 차례만 사람의 것이고, 같은 편의 나머지는 AI가 둔다.
 * 판정 주체 · 재생 · 재생기 · 화면이 모두 이것을 묻는다 — 따로 셈하면 한쪽은 기다리고 한쪽은 둔다.
 */
export function playedBy(state: BattleState, unit: UnitState, side: Side | null): boolean {
  if (side === null || controllingSide(state, unit) !== side) return false;
  if (!state.solo) return true;
  return (unit.control && state.units[unit.control.by] ? unit.control.by : unit.id) === state.solo;
}

/** 사람이 맡은 하나가 쓰러졌는가 — 판은 AI끼리 계속되고, 사람은 차례가 없어도 물러날 수 있다 */
export const soloDown = (state: BattleState): boolean => state.solo !== undefined && !state.units[state.solo]?.alive;

/** 이 장수가 지금 효과를 걸면 누구 편인가 — 「책략까지」 조종(순욱 「구호탄랑」)이면 조종하는 쪽, 아니면 제 편 */
export function effectSide(state: BattleState, unit: UnitState): Side {
  return unit.control?.mode === 'withTactics' ? controllingSide(state, unit) : unit.side;
}

/**
 * `fn`을 도는 동안만 이 장수를 `side` 편으로 둔다 — 「책략까지」 조종당한 장수가 책략 · 아이템을 쓸 때 (2026-11-09).
 *
 * 효과 해석기(`effects.ts`) · 대본 기술(`scripts.ts`)은 아군 · 적군을 **시전자의 `side`**로 가른다(수십 군데). 그 전부에
 * 「조종하는 쪽」을 따로 실어 나르면 한 곳만 빠져도 조용히 제 편을 친다 — 그래서 시전자 하나의 편을 잠깐 바꾸고 **반드시 되돌린다**.
 * 동기 함수 안에서만 쓰고(`finally`), 판정 주체가 아닌 곳(화면)은 이 함수를 안 부른다.
 */
export function actingAs<T>(unit: UnitState, side: Side, fn: () => T): T {
  if (unit.side === side) return fn();
  const u = unit as { side: Side };
  const own = u.side;
  u.side = side;
  try { return fn(); } finally { u.side = own; }
}

// ═══════════════════════════════════════════════════════════════
// 보드
// ═══════════════════════════════════════════════════════════════

/**
 * 진입 불가 판정 — 살아있는 유닛 또는 수계 지형.
 *
 * 기물 마스크는 전부 점대칭이므로(pieces.json에서 검증) 진영에 따른 반전이 필요 없다.
 */
export function boardQuery(state: BattleState, ignore?: UnitId) {
  return {
    size: state.boardSize,
    blocked(p: Vec2): boolean {
      if (state.terrain.some((t) => BLOCKING_TERRAIN.has(t.terrain) && samePos(t.pos, p))) return true;
      return aliveUnits(state).some((u) => u.id !== ignore && samePos(u.pos, p));
    },
  };
}

/**
 * 이동 가능 칸. 「자유이동」(감녕·여포) 상태면 맵 전체가 후보다 —
 * **적 군량고의 5×5 필드만 빼고**(`supplyFieldOf`). 그 필드 안이라도 기물 마스크로 원래 갈 수 있던
 * 칸은 그대로 갈 수 있다 — 자유이동이 켜졌다고 걸음이 줄면 안 된다.
 */
export function legalMovesFor(state: BattleState, unitId: UnitId): Vec2[] {
  const unit = state.units[unitId];
  if (!unit?.alive) return [];
  const board = boardQuery(state, unitId);
  const masked = legalMoves(unit.piece, unit.pos, board);

  if (hasStatus(unit, 'freeMove')) {
    const field = supplyFieldOf(state, other(unit.side));
    const out: Vec2[] = [];
    for (let y = 0; y < state.boardSize.y; y++) {
      for (let x = 0; x < state.boardSize.x; x++) {
        const p = { x, y };
        if (samePos(p, unit.pos) || board.blocked(p)) continue;
        if (field && inZone(field, p) && !masked.some((m) => samePos(m, p))) continue;
        out.push(p);
      }
    }
    return out;
  }
  return masked;
}

/**
 * **기물 마스크만으로** 갈 수 있는 칸 — 「자유이동」을 무시한다.
 *
 * 여포 「인중여포 마중적토」의 자유이동은 **1회 소모형**(`charges: 1`)이라, 실제로
 * 그 칸이 마스크 밖일 때만 횟수를 깎아야 한다. 원래도 갈 수 있던 한 칸을 움직였다고
 * 「어디든 한 번」을 날려 버리면 함정이 된다. 그 판단에 쓰는 것이 이 함수다.
 */
export function maskMovesFor(state: BattleState, unitId: UnitId): Vec2[] {
  const unit = state.units[unitId];
  if (!unit?.alive) return [];
  return legalMoves(unit.piece, unit.pos, boardQuery(state, unitId));
}

/**
 * 현재 위치에서 공격이 닿는 살아있는 적 목록.
 *
 * "적"은 **지시를 내리는 쪽 기준**이다. 「초선」으로 조종당하는 유닛은 제 편을 친다 —
 * 그게 아니면 적을 조종하는 의미가 없다 (GDD §3.7 "적군 1명을 컨트롤: 이동+공격").
 */
export function legalTargetsFor(state: BattleState, unitId: UnitId): UnitId[] {
  const unit = state.units[unitId];
  if (!unit?.alive) return [];
  // 「유인」으로 조종당하는 중에는 이동만 된다 — 후보를 내주면 UI가 못 할 공격을 켠다
  if (unit.control?.mode === 'moveOnly') return [];
  const forced = findStatus(unit, 'mustTarget');
  const commander = controllingSide(state, unit);
  // 황충 「백보천양」 — 사거리를 무시하고 맵 위 아무 적이나 겨눈다
  const anywhere = hasStatus(unit, 'attackAnywhere');
  const cells = anywhere ? [] : attackCellsOf(state, unit);
  // 주유 「고육지책」 — 짝(아군 · 「지정 불가」라도 · 어디에 있든)도 칠 수 있다. 차례마다 짝을 칠지 적을 칠지는 사람이 고른다(화면의 물음,
  // 2026-11-10 기획자). 엔진은 둘 다 후보로 내고, 짝을 친 한 대만 평타 · 버프로 판정한다(`resolveAttack`)
  const bond = findStatus(unit, 'bitterBond');
  const partner = bond?.sourceUnit ? state.units[bond.sourceUnit] : undefined;
  // 짝은 **거리와 상관없이** 칠 수 있다(2026-11-10 기획자 — 주유의 사거리에 묶이면 짝 곁에 붙어 다녀야 했다)
  const partnerInReach = !!partner?.alive && partner.id !== unit.id;

  return aliveUnits(state)
    .filter((t) => t.side !== commander && t.id !== unit.id)
    .filter((t) => !hasStatus(t, 'untargetable'))
    .filter((t) => anywhere || cells.some((c) => samePos(c, t.pos)))
    .filter((t) => forced?.sourceUnit === undefined || forced.sourceUnit === t.id)
    .map((t) => t.id)
    .concat(partnerInReach ? [partner!.id] : []);
}

/** 한 턴 위협 범위 — 이동 후 공격까지의 합집합. 보드 상태(장애물·경계)를 반영한다. */
export function threatRangeFor(state: BattleState, unitId: UnitId): Vec2[] {
  const unit = state.units[unitId];
  if (!unit?.alive) return [];
  return threatRange(unit.piece, unit.pos, boardQuery(state, unitId));
}

// ═══════════════════════════════════════════════════════════════
// 배치 구역 (GDD §3.1)
// ═══════════════════════════════════════════════════════════════

export interface DeployZone {
  x0: number; x1: number; y0: number; y1: number;
}

/**
 * 진영 — **인원과 무관하게** 판의 가로 전체 × 진영 깊이(5행)다 (부대 통합, 2026-11-30 기획자).
 * P1(남군)은 아래쪽 5행, P2(북군)는 위쪽 5행. 열 수가 홀수(25)라 13열을 축으로 언제나 좌우 대칭이고,
 * 그래서 남군 배치를 180° 돌린 것이 언제나 북군 구역 안이다(`rotate180`).
 *
 * (그 전에는 폭이 「인원 × 5」의 가운데 정렬이었다 — 4명이면 폭 20이 25열에 대칭으로 안 놓여 회전이 구역 밖으로 나갔다.)
 */
export function deployZone(side: Side): DeployZone {
  const { cols, rows, campDepth: depth } = FORMULA.board;
  return side === 'P1'
    ? { x0: 0, x1: cols - 1, y0: rows - depth, y1: rows - 1 }
    : { x0: 0, x1: cols - 1, y0: 0, y1: depth - 1 };
}

/**
 * **이 판의** 진영 — 전투 안에서 배치 구역을 묻는 자리는 전부 이것을 부른다.
 *
 * `deployZone(mode, side)`는 대전 판의 식이라, 전투 안에서 그걸 부르면 도적떼 판
 * (§5.11)에서 20행 판의 구역이 나온다. 부대 배치 편집기처럼 **대전만 다루는 자리**는
 * 그대로 `deployZone`을 쓴다.
 */
export function deployZoneOf(state: Pick<BattleState, 'scenario' | 'boardSize'>, side: Side): DeployZone {
  if (state.scenario === 'raid') return raidZone(side);
  // 튜토리얼에는 배치가 없다 — 자리는 `ScenarioSetup`이 정한다. 묻는 자리가 생기면 판 전체를 준다
  if (state.scenario === 'tutorial') return { x0: 0, x1: state.boardSize.x - 1, y0: 0, y1: state.boardSize.y - 1 };
  return deployZone(side);
}

export const inZone = (z: DeployZone, p: Vec2): boolean =>
  p.x >= z.x0 && p.x <= z.x1 && p.y >= z.y0 && p.y <= z.y1;

/**
 * 기본 배치 — 진영의 가로를 **인원 수만큼 고르게** 나눠 그 가운데에 한 명씩, 진영 깊이의 가운데 행에 세운다
 * (부대 통합, 2026-11-30 기획자 — 첫 부대배치 안내가 이 자리로 이끈다). 북군은 남군 자리를 180° 돌린 것과 같다.
 *
 * `createBattle`이 유닛을 세울 때 쓰고, **부대의 배치 프리셋 편집기가
 * 「기본 배치로」를 그릴 때도 같은 함수를 부른다**(E · 42쪽) — 화면이 이 식을 다시
 * 적으면 배치 구역 규칙이 바뀌었을 때 **미리보기만** 조용히 어긋난다.
 */
export function defaultDeployPos(size: number, side: Side, index: number): Vec2 {
  if (!Number.isInteger(size) || size < 1 || index < 0 || index >= size) throw new Error(`기본 배치: ${size}명 중 ${index}번째`);
  const z = deployZone(side);
  const cols = z.x1 - z.x0 + 1;
  return {
    // 가로를 인원 수만큼 고르게 나눈 칸의 가운데 — 5명이면 3 · 8 · 13 · 18 · 23열, 4명이면 4 · 10 · 16 · 22열, 3명이면 5 · 13 · 21열(1부터)
    x: z.x0 + Math.round(((2 * index + 1) * cols) / (2 * size) - 0.5),
    y: side === 'P1'
      ? z.y1 - Math.floor(FORMULA.board.campDepth / 2)
      : z.y0 + Math.floor(FORMULA.board.campDepth / 2),
  };
}

/**
 * 판을 180° 돌린 칸 — 남군 칸 ↔ 북군 칸 (2026-11-18 기획자).
 *
 * **사람은 언제나 남군 기준으로 둔다** — 공격대의 배치는 남군 것 하나만 저장하고 북군으로 설 때 이것으로 돌려 깔며
 * (`squadDeployment` · 온라인 방의 `openRoom`), 북군으로 앉은 사람의 화면은 판을 이것으로 돌려 그린다(`battle/layout.ts`).
 * 엔진 · 서버는 절대 좌표 판 하나 그대로다. 이것이 성립하는 것은 **규칙이 180° 회전에 대칭이라서**다 — 기물 마스크 · 배치 구역 ·
 * 군량고가 전부 대칭이고 `state.test.ts`의 「판은 180° 대칭이다」가 고정한다(앞뒤가 있는 기물을 들이면 거기서 깨진다).
 */
export const rotate180 = (p: Readonly<Vec2>, size: Readonly<Vec2> = { x: FORMULA.board.cols, y: FORMULA.board.rows }): Vec2 =>
  ({ x: size.x - 1 - p.x, y: size.y - 1 - p.y });

/** 다른 진영에 쓰라고 낸 배치를 이 진영으로 돌린다 — 유닛 id의 진영 머리도 갈아 끼운다. 이미 이 진영 것이면 그대로 */
export function orientDeploy(
  placements: readonly { unit: UnitId; pos: Vec2 }[], side: Side, size?: Readonly<Vec2>,
): { unit: UnitId; pos: Vec2 }[] {
  return placements.map((p) => (p.unit.startsWith(`${side}-`)
    ? { unit: p.unit, pos: { ...p.pos } }
    : { unit: `${side}-${p.unit.slice(p.unit.indexOf('-') + 1)}` as UnitId, pos: rotate180(p.pos, size) }));
}

// ═══════════════════════════════════════════════════════════════
// 군량고 (GDD §3.9, 2026-10-19 기획자 확정)
// ═══════════════════════════════════════════════════════════════

/**
 * 진영의 군량고 칸 — 판 **가운데 열**의 진영 맨 끝줄. 남군(P1)은 맨 아랫줄, 북군(P2)은 맨 윗줄이다.
 *
 * 적 장수가 **제 발로 걸어 들어와 멈추면** 그 진영이 진다(`checkSupplyTaken`). 상태에 적지 않고
 * 판 크기에서 낸다 — 전선 스냅샷 · 저장 형식이 안 바뀐다. 도적떼 방어전에는 없다(`null`) —
 * 그 판의 목표는 성채다(§5.11).
 *
 * 3v3 · 5v5 둘 다 같은 칸이다(5v5는 셋째, 3v3은 둘째 장수의 기본 열 — 어느 쪽이든 가운데 필드).
 */
export function supplyDepotOf(state: Pick<BattleState, 'scenario' | 'boardSize'>, side: Side): Vec2 | null {
  // 도적떼 방어전의 목표는 성채다(§5.11). 튜토리얼 판에도 군량고는 없다 — 기본 1이 말로만 알린다
  // 배수진(12-28) — 물러날 곳이 없는 진이라 빼앗고 빼앗길 군량고도 없다
  if (state.scenario === 'raid' || state.scenario === 'tutorial' || state.scenario === 'waves' || state.scenario === 'arena') return null;
  // 수성전 — 수비군(북군)의 군량고 자리에는 성채가 선다. 공격자는 King으로만 이긴다(§8.8)
  if (state.scenario === 'siege' && side === SIEGE_DEFENDER) return null;
  return { x: Math.floor(state.boardSize.x / 2), y: side === 'P1' ? state.boardSize.y - 1 : 0 };
}

/**
 * 군량고를 품은 5×5 필드 — 「자유이동」(여포 · 감녕)의 순간이동이 **내릴 수 없는** 구역이다
 * (2026-10-19 기획자 확정). 안 막으면 여포 「인중여포 마중적토」가 SP만 모이면 그 자리에서 이긴다.
 * 기물 마스크로 걸어 들어가는 것은 막지 않는다(`legalMovesFor`).
 */
export function supplyFieldOf(state: Pick<BattleState, 'scenario' | 'boardSize'>, side: Side): DeployZone | null {
  const depot = supplyDepotOf(state, side);
  if (!depot) return null;
  const half = Math.floor(FORMULA.board.deployWidthPerUnit / 2);
  const depth = FORMULA.board.campDepth;
  return {
    x0: depot.x - half,
    x1: depot.x + half,
    y0: side === 'P1' ? depot.y - depth + 1 : depot.y,
    y1: side === 'P1' ? depot.y : depot.y + depth - 1,
  };
}

/**
 * 군량고 탈취 — **이동이 끝난 직후에만** 부른다(`apply`의 `move`). 지나가는 것은 탈취가 아니다.
 *
 * **조종당한 장수의 이동은 세지 않는다**(2026-10-19 기획자 확정) — 「초선」 · 「유인」으로 적 장수를
 * 내 군량고로 걸어 넣어 상대에게 승리를 주는 수가 생긴다. 그 진영이 **제 손으로** 들어가야 한다.
 * 제 군량고 위에 아군이 서 있는 것은 허용이다 — 그 장수를 쓰러뜨려야 탈취할 수 있다.
 */
export function checkSupplyTaken(state: BattleState, unit: UnitState, events: BattleEvent[]): void {
  if (state.phase === 'finished' || unit.control || !unit.alive) return;
  const depot = supplyDepotOf(state, other(unit.side));
  if (depot && samePos(unit.pos, depot)) endBattle(state, unit.side, 'supplyTaken', events);
}

/**
 * **철조망** (2026-12-14 기획자, `BattleState.wireRow`) — 도적이 제 발로 줄을 처음 넘어서면(`from.y` < 줄 ≤ 지금 `y` — 줄에 서거나
 * Knight처럼 뛰어넘어도) 지금 HP의 절반을 잃는다. **내림이라 죽지 않는다**(HP 1이면 0). 장수마다 판에 한 번이다 — 걸린 뒤 되돌아가
 * 다시 넘어도 안 걸린다. 파수꾼은 안 걸린다. 위치가 바뀌는 다른 자리(개산대부의 밀기)는 도적을 북쪽으로만 밀어 여기 오지 않는다.
 */
export function crossWire(state: BattleState, unit: UnitState, from: Vec2, events: BattleEvent[]): void {
  const row = state.wireRow;
  if (row === undefined || state.phase === 'finished' || !unit.alive || unit.wired) return;
  if (unit.side !== BANDIT_SIDE || !(from.y < row && unit.pos.y >= row)) return;
  unit.wired = true;
  damageUnit(state, unit, Math.floor(unit.hp / 2), 'wire', events);
}

// ═══════════════════════════════════════════════════════════════
// 체력 · 사망 · 승패
// ═══════════════════════════════════════════════════════════════

export function damageUnit(state: BattleState, unit: UnitState, amount: number, reason: string, events: BattleEvent[]): void {
  if (!unit.alive || amount <= 0) return;

  // 병기의 **베리어가 먼저 받아낸다** — 초록 HP보다 앞이고 회복되지 않는다.
  // 공격만이 아니라 지형·지속 피해에도 걸린다(데미지가 지나는 자리가 여기 하나다).
  if (unit.barrier) {
    const absorbed = Math.min(unit.barrier, amount);
    unit.barrier -= absorbed;
    amount -= absorbed;
    events.push({ e: 'barrierChanged', unit: unit.id, delta: -absorbed, to: unit.barrier, reason });
    if (unit.barrier <= 0) delete unit.barrier;
    if (amount <= 0) return;
  }

  unit.hp -= amount;
  events.push({ e: 'hpChanged', unit: unit.id, delta: -amount, reason });
  if (unit.hp > 0) return;
  // 남은 HP보다 큰 피해 = Overkill (2026-12-14 기획자) — 딱 0이면(즉사 기술은 남은 HP만큼이다) 안 다친다.
  // 지형 · 지속 피해도 여기를 지나므로 같은 규칙이다. 적로로 버티면 아래에서 지운다
  const overkill = unit.hp < 0;

  // 적로 — **한 번만** HP 1로 버틴다. 즉사(`execute`)도 여기를 지나므로 함께 막는다.
  if (heldOf(unit).surviveOnce && !unit.survivedOnce) {
    unit.survivedOnce = true;
    const back = 1 - unit.hp;
    unit.hp = 1;
    events.push({ e: 'hpChanged', unit: unit.id, delta: back, reason: 'surviveOnce' });
    return;
  }

  unit.hp = 0;
  unit.alive = false;
  if (overkill) unit.overkilled = true;
  events.push({ e: 'unitDied', unit: unit.id });

  /*
   * **시전 중에 죽으면 고유기술은 무산된다** (2026-09-07 확정).
   *
   * SP와 사용횟수는 시전한 순간 이미 나갔고 **돌려주지 않는다** — 돌려주면
   * 시전이 공짜 낚시가 되어 「지연을 감수한다」는 결정에 무게가 안 실린다.
   * 이것이 시전 지연이 여는 카운터 중 하나다(나머지는 도망 · 무적 ·
   * 십면매복/장판하뢰로 시전 자체를 밀어내기 · 조조 「영웅론」으로 봉인하기).
   */
  if (unit.casting) {
    events.push({ e: 'uniqueSkillFizzled', unit: unit.id, skill: unit.casting });
    delete unit.casting;
  }

  /*
   * 태사자 「소패왕전」 — 짝이 쓰러지면 **살아남은 쪽의 지정 강제를 걷는다** (2026-10-26).
   * 예전에는 남겨 두어 `legalTargetsFor`가 「죽은 상대만 칠 수 있다」 = **아무도 못 친다**가 됐다
   * (주석은 「자연히 풀린다」였다). 곽가 「유언계책」으로 결투 상대가 죽는 길이 생기며 드러났다.
   */
  for (const other of Object.values(state.units)) {
    if (!other.alive) continue;
    for (const st of other.statuses.filter((x) => x.status === 'mustTarget' && x.sourceUnit === unit.id)) {
      removeStatus(other, st, events);
    }
  }

  // 곽가 「유언계책」 — 사망하고 time 290 뒤에 **표식을 붙인 적**이 죽는다 (2026-10-26).
  // 표식은 붙인 순서가 아니라 id 순으로 예약한다 — 같은 시각에 터지므로 순서가 결과를 바꾸지 않게.
  // 표식 붙은 적이 이미 죽었으면 그 표식은 버린 것이다(살아 있는 장수만 훑는다).
  const curse = findStatus(unit, 'deathCurse');
  if (curse) {
    const marked = aliveUnits(state)
      .filter((u) => u.statuses.some((s) => s.status === 'deathMark' && s.sourceUnit === unit.id))
      .sort((a, b) => a.id.localeCompare(b.id));
    for (const target of marked) {
      state.pending.push({
        at: state.time + (curse.magnitude ?? 290),
        kind: 'markedDies',
        side: unit.side,
        source: unit.id,
        target: target.id,
      });
    }
  }

  checkEnd(state, events);
}

export function healUnit(state: BattleState, unit: UnitState, amount: number, reason: string, events: BattleEvent[]): void {
  if (!unit.alive || amount <= 0) return;
  const healed = Math.min(amount, unit.maxHp - unit.hp);
  if (healed <= 0) return;
  unit.hp += healed;
  events.push({ e: 'hpChanged', unit: unit.id, delta: healed, reason });
}

/**
 * 승패 판정 (GDD §3.9).
 *
 * **사망이 발생할 때마다 즉시 호출한다.** 양측 King이 같은 정산에서 쓰러져도
 * 먼저 처리된 쪽이 지므로 "먼저 행동한 쪽이 승리"가 자동으로 성립한다.
 * 한 번 정해진 승자는 덮어쓰지 않는다.
 *
 * **삼고초려로 넘어간 King만 남았으면 진다** (2026-11-10 기획자) — 살아 있는 장수가 전부 상대에게 영구히 넘어갔고 그 안에 King이
 * 있으면, 그 편은 둘 장수가 하나도 없는 채 제 King이 쓰러지기만 기다리게 된다(상대에게는 「잔인한」 판이라 나가 버린다).
 * 그 자리에서 군주 격파(`kingDown`)로 끝낸다. King이 없는 판(튜토리얼 유비 판의 제갈량 하나)은 해당하지 않는다.
 */
export function checkEnd(state: BattleState, events: BattleEvent[]): void {
  if (state.phase === 'finished') return;
  for (const side of SIDES) {
    const mine = unitsOf(state, side);
    const alive = mine.filter((u) => u.alive);
    const captured = alive.some((u) => u.piece === 'King') && alive.every((u) =>
      !!u.control && u.control.uses === null && state.units[u.control.by]?.side === other(side));
    const kingDown = mine.some((u) => u.piece === 'King' && !u.alive) || captured;
    // 배수진의 적은 모두 쓰러뜨려야 넘긴다 — King이 쓰러져도 남은 적이 싸우고, 영구히 넘어온 적(삼고초려)은 쓰러뜨린 것으로 친다
    if (state.scenario === 'waves' && side === 'P2') {
      if (alive.every((u) => u.control?.uses === null && state.units[u.control.by]?.side === 'P1')) {
        endBattle(state, 'P1', 'wipeOut', events);
        return;
      }
      continue;
    }
    // 비무대 — 한 명씩이라 King도 그냥 한 사람이다. 영구히 넘어간 장수(삼고초려)는 진 것이다
    if (state.scenario === 'arena') {
      if (alive.every((u) => u.control?.uses === null && state.units[u.control.by]?.side === other(side))) {
        endBattle(state, other(side), 'wipeOut', events);
        return;
      }
      continue;
    }
    const wipedOut = alive.length === 0;
    if (kingDown || wipedOut) {
      endBattle(state, other(side), kingDown ? 'kingDown' : 'wipeOut', events);
      return;
    }
  }
}

/**
 * **판의 목표** (튜토리얼, `ScenarioSetup.goals`) — 모든 수와 시간 진행이 끝날 때 한 번 본다(`battle.ts`의 `commit()`).
 *
 * 지는 쪽을 먼저 본다 — 같은 수에 둘이 겹치면(지정 아군이 쓰러지며 마지막 적도 쓰러뜨렸다) 잃은 것이 먼저다.
 * 대전의 승패(`checkEnd`)가 이미 판을 끝냈으면 아무것도 안 한다. 목표는 언제나 사람 진영(P1)의 것이다.
 */
export function checkGoals(state: BattleState, events: BattleEvent[]): void {
  const goals = state.goals;
  if (!goals || state.phase === 'finished') return;
  const human: Side = 'P1';
  const foe: Side = 'P2';
  /** 영구히 남의 손에 넘어갔다(삼고초려) — 조종 횟수가 없는 조종 */
  const takenBy = (u: UnitState, side: Side): boolean =>
    !!u.control && u.control.uses === null && state.units[u.control.by]?.side === side;

  for (const g of goals.lose ?? []) {
    const lost = g.kind === 'unitLost'
      ? (() => { const u = state.units[g.unit]; return !u || !u.alive || takenBy(u, foe); })()
      : state.time >= g.at;
    if (lost) { endBattle(state, foe, 'objective', events); return; }
  }
  for (const g of goals.win ?? []) {
    let won = false;
    switch (g.kind) {
      case 'killTarget': won = state.units[g.unit]?.alive === false; break;
      case 'killCount': won = unitsOf(state, foe).filter((u) => !u.alive).length >= g.count; break;
      case 'reach': {
        const u = state.units[g.unit];
        won = !!u?.alive && !u.control && inZone(g.area, u.pos);
        break;
      }
      case 'survive': won = state.time >= g.until; break;
      case 'convert': { const u = state.units[g.unit]; won = !!u?.alive && takenBy(u, human); break; }
      case 'hpBelow': { const u = state.units[g.unit]; won = !!u && u.hp * 100 <= u.maxHp * g.pct; break; }
      case 'duelWon': won = events.some((e) => e.e === 'duelEnded' && e.kind === g.duel && e.winner === human); break;
    }
    if (won) { endBattle(state, human, 'objective', events); return; }
  }
}

/** 비무대의 한 싸움 — 30일 (2026-12-28 기획자). HP를 견주는 것은 대전과 같다 */
export const ARENA_TIME_LIMIT = 3_000;

/**
 * 무승부 상한 판정 (GDD §3.9, 2026-07-31 확정).
 *
 * 절대시간이 `FORMULA.drawTimeLimit`에 닿으면 **살아있는 아군 HP 합계**가 큰 쪽이 이긴다.
 * 합계까지 같으면 진짜 무승부다(`winner: null`) — 실측 0.02%.
 *
 * 상한을 절대시간으로 잡은 이유: 제어 중에는 시계가 멈추므로 **생각을 오래 하는 쪽이
 * 불리해지지 않는다.** 실시간 상한이면 장고하는 플레이어가 일방적으로 손해를 본다.
 */
export function checkTimeLimit(state: BattleState, events: BattleEvent[]): void {
  if (state.phase === 'finished' || state.time < (state.scenario === 'arena' ? ARENA_TIME_LIMIT : FORMULA.drawTimeLimit)) return;
  // 수성전 — 60일을 버티면 수비 승이다. HP 합을 견주지 않는다 (§8.8 「단계 6에서 정한 것」)
  if (state.scenario === 'siege') { endBattle(state, SIEGE_DEFENDER, 'timeLimit', events); return; }

  // 배수진 — 60일 안에 못 넘기면 그 Wave에서 끝난다
  if (state.scenario === 'waves') { endBattle(state, 'P2', 'timeLimit', events); return; }

  const total = (side: Side): number =>
    unitsOf(state, side).filter((u) => u.alive).reduce((sum, u) => sum + u.hp, 0);
  const diff = total('P1') - total('P2');
  if (diff === 0) endBattle(state, null, 'draw', events);
  else endBattle(state, diff > 0 ? 'P1' : 'P2', 'timeLimit', events);
}

export function endBattle(
  state: BattleState,
  winner: Side | null,
  outcome: NonNullable<BattleState['outcome']>,
  events: BattleEvent[],
): void {
  state.winner = winner;
  state.outcome = outcome;
  state.phase = 'finished';
  state.activeUnit = null;
  state.activeTurn = null;
  events.push({ e: 'battleEnded', winner, outcome }, { e: 'phaseChanged', phase: 'finished' });
}

// ═══════════════════════════════════════════════════════════════
// 공격 판정 (GDD §3.5)
// ═══════════════════════════════════════════════════════════════

/**
 * 유비 「삼고초려」 — 유비에게 N회 맞은 적은 **게임이 끝날 때까지 조종당한다** (GDD §12 B7).
 *
 * 환술 「초선」이 1턴짜리 조종이라면, 이쪽은 그 영구판이다.
 * **진영이 바뀌는 게 아니라 지휘권만 넘어간다** — 소속은 그대로라 승패 판정에서는
 * 여전히 원래 편의 유닛으로 센다. 다만 `controllingSide`가 유비 쪽을 가리키므로
 * 실제로는 옛 아군을 공격하게 된다.
 *
 * 진행도는 **맞은 쪽**에 표식으로 쌓는다. 표식에도 지속시간(490)이 있어
 * 그 안에 3회를 채우지 못하면 만료된다.
 * **King도 대상이다** (§12 A5, 2026-10-16 개정) — 조종당한 King은 살아 있으므로 승패는 나지 않고,
 * 그 편은 자기 King이 아군을 치는 판을 이어 간다.
 */
function markConversion(state: BattleState, attacker: UnitState, target: UnitState, events: BattleEvent[]): void {
  const source = findStatus(attacker, 'convertOnHit');
  if (!source || !target.alive || target.side === attacker.side) return;

  const need = source.charges ?? 3;
  let mark = target.statuses.find((s) => s.status === 'convertProgress' && s.sourceUnit === attacker.id);
  if (!mark) {
    mark = { status: 'convertProgress', magnitude: 0, charges: need, sourceUnit: attacker.id, origin: 'skill', ...(source.expiresAt !== undefined ? { expiresAt: source.expiresAt } : {}) };
    target.statuses.push(mark);
  }
  mark.magnitude = (mark.magnitude ?? 0) + 1;
  if ((mark.magnitude ?? 0) < need) return;

  removeStatus(target, mark, events);
  target.control = { by: attacker.id, mode: 'moveAndAttack', uses: null, origin: 'skill' };
  events.push({ e: 'controlChanged', unit: target.id, by: attacker.id, mode: 'moveAndAttack', permanent: true });
  // 넘어간 것이 그 편의 마지막 King이면 여기서 끝난다(`checkEnd`의 「넘어간 King만 남았다」)
  checkEnd(state, events);
}

/** 유효 공격력 — 강유 「구벌중원」의 누적분을 더한다. */
export function effectiveAt(unit: UnitState): number {
  return unit.at + (findStatus(unit, 'attackStacking')?.magnitude ?? 0);
}

/**
 * 화면에 보여줄 **공격치 범위** — `평타 ~ 크리티컬` (기획 pptx 28쪽의 `AT 2-4`).
 *
 * 단일 숫자로는 실제 피해를 읽을 수 없다. 데미지가 `floor(AT × 배수)`이고 **매 타격마다
 * 따로 내림**하기 때문이다 — AT 성장이 0.5씩이라(GDD §4.2) 홀수 번 찍으면 `AT 2.5`가
 * 되는데, 평타는 `floor(2.5) = 2`로 그대로이고 크리티컬만 `floor(5) = 5`로 오른다.
 * 그냥 `AT 2.5`라고 적으면 「찍었는데 왜 그대로지」가 된다.
 *
 * ```
 * AT 2      → 2-4      (Lv1)
 * AT 2.5    → 2-5      (AT를 한 번 찍음)
 * AT 3      → 3-6
 * ```
 *
 * **공격하는 쪽의 값만 본다.** 「공포」와 여포 오라는 공격자에게 걸리는 감쇠라 포함하고,
 * 대상 쪽 감쇠(「반감」·단기도강)는 대상마다 달라지므로 넣지 않는다.
 *
 * 계산은 반드시 `FORMULA.damage`를 지나간다 — 화면이 내림 규칙을 다시 적으면
 * 공식이 바뀌었을 때 표시만 조용히 어긋난다.
 */
export function attackRange(state: BattleState, unitId: UnitId): { min: number; max: number } {
  const unit = state.units[unitId];
  if (!unit) return { min: 0, max: 0 };
  const fear = hasStatus(unit, 'outgoingDamageHalf')
    || aurasOn(state, unitId).some((a) => a.status === 'auraOutgoingHalf');
  const at = effectiveAt(unit);
  return {
    min: FORMULA.damage(at, false, false, fear),
    max: FORMULA.damage(at, true, false, fear),
  };
}

/** 공격을 넣기 전에 미리 재 본 결과 (`forecastAttack`) */
export interface AttackForecast {
  /** 실제로 맞는 쪽. 「고육지책」 대신받기로 **고른 대상과 다를 수 있다** */
  victim: UnitId;
  /** 평타 데미지 */
  normal: number;
  /** 크리티컬 데미지 */
  critical: number;
  /** 크리티컬 확률(%). `100`이면 확정(「증폭」·「일당백」 등) */
  criticalRate: number;
  /** 관우 「온주참화웅」 — 확률과 무관하게 반드시 쓰러진다 */
  execute: boolean;
  /** 대상 쪽 감쇠가 걸려 있다 (「반감」·단기도강) */
  halved: boolean;
  /** 공격자 쪽 감쇠가 걸려 있다 (「공포」·인중여포) */
  feared: boolean;
  /** 맞고 난 뒤 남을 HP — `[크리티컬일 때, 평타일 때]` */
  hpAfter: { min: number; max: number };
  /** 이 공격으로 쓰러질 수 있는가 (평타로도 쓰러지면 `'always'`) */
  lethal: 'never' | 'critical' | 'always';
}

// ═══════════════════════════════════════════════════════════════
// 능력치 — **부상을 여기 하나에서 반영한다 ★** (GDD §5.7, 2026-09-04)
// ═══════════════════════════════════════════════════════════════

/**
 * 부상이 깎은 값. **하한 1** — 0이나 음수가 되면 확률식이 뒤집힌다.
 * 깎는 양은 원인 묶음의 표(`wounds.ts`의 `woundPenalty`)가 낸다 (2026-12-14 기획자).
 */
export const injuredValue = (base: number, penalty: number): number =>
  penalty > 0 ? Math.max(1, base - penalty) : base;

/**
 * 이 유닛이 **지금 쓰는** 무력·지력·통솔력.
 *
 * ★ **능력치를 읽는 자리는 여기 하나다.** 예전에는 여덟 군데가 각각
 * `combatantById.get(unit.officer)!.might`를 폈는데, 부상이 붙으면서 그중 하나만
 * 빠뜨려도 **화면에는 아무 표시도 없이** 크리티컬 확률이나 환술 저항만 조용히
 * 어긋난다. `statPicksOf()`가 성장 스택에 세운 것과 같은 규약이다.
 *
 * 통솔력은 `wtBase`(`190 − 통솔력`)에도 들어가는데 그것은 **유닛을 만들 때 한 번**
 * 계산해 두고 판 안에서 안 바뀐다 — 부상도 판 안에서 안 바뀌므로 둘이 맞물린다.
 */
export function officerStats(unit: UnitState): { might: number; intellect: number; leadership: number } {
  return baseStats(unit.officer, unit.bonuses ?? [], unit.injured, unit.duelWound);
}

/**
 * 장수 · 켜진 보너스 · 부상에서 무 · 지 · 통을 낸다 — `officerStats()`와 유닛을 만드는 자리(`wtBase`)가
 * 이것 하나를 부른다. **컬렉션 보너스를 먼저 더하고 부상을 뺀다**(하한 1은 부상 쪽).
 * 부상은 안고 들어온 원인(`injured`)과 이 판에서 대결에 져 생긴 원인(`duelWound`, GDD §3.11 R11)을 합쳐
 * `woundPenalty()`가 능력마다 가장 큰 값을 낸다 (2026-12-14 기획자 표).
 */
export function baseStats(
  officer: string, bonuses: readonly RosterBonus[], injured: Wounds | undefined,
  wound?: UnitState['duelWound'],
): { might: number; intellect: number; leadership: number } {
  const o = combatantById.get(officer)!;
  const plus = (stat: 'might' | 'intellect' | 'leadership'): number =>
    bonuses.reduce((n, b) => (b.kind === 'stat' && b.stat === stat ? n + b.value : n), 0);
  const pen = woundPenalty(mergeWounds(injured, wound));
  const v = (stat: 'might' | 'intellect' | 'leadership'): number => injuredValue(o[stat] + plus(stat), pen[stat]);
  return { might: v('might'), intellect: v('intellect'), leadership: v('leadership') };
}

/**
 * WT 기준값 — 통솔 + 들고 온 것의 WT 몫. **유닛을 만들 때**(`createBattle`)와 **대결에 져서 다쳤을 때**(`woundByDuel`) 둘이
 * 이것 하나를 부른다. HP에 따라 바뀌는 몫(절영)은 여기 없다 — 매 턴 `wtHeldAdjust()`가 다시 잰다.
 */
export function wtBaseOf(leadership: number, held: string | undefined): number {
  return Math.max(0, FORMULA.wtBase(leadership) + (heldEffectOf(held).wtDelta ?? 0));
}

// ═══════════════════════════════════════════════════════════════
// 일기토 · 설전이 켜진 판 · 이긴 쪽의 효과 (GDD §3.11 R12 · R20)
// ═══════════════════════════════════════════════════════════════

/**
 * 이 판에 일기토 · 설전(과 SP 상한 15)이 있는가 — **대전(AI · 온라인)과 공성전**만이다. 도적떼 · 튜토리얼에는 없다.
 * ★ 대결 단추와 SP 상한이 **이 함수 하나**를 읽는다.
 */
export function duelRulesOn(state: Pick<BattleState, 'scenario' | 'duels'>): boolean {
  // 튜토리얼은 대결을 가르치는 판(`ScenarioSetup.duels`)만 켠다 (2026-11-12)
  return state.scenario === undefined || state.scenario === 'siege' || (state.scenario === 'tutorial' && state.duels === true);
}

/**
 * **크리티컬이 확정인가** — 「증폭」 · 「일당백」 · 「일격필살」(`critical100`) 또는 일기토 효과(`duelBoon`, 2026-11-23).
 * 공격(`resolveAttack`)과 확인창(`forecastAttack`)이 이것 하나를 본다. 횟수를 깎는 것은 `critical100`만이다(일기토 효과는 시간으로 끝난다).
 */
export function critSure(unit: UnitState): boolean {
  return findStatus(unit, 'critical100') !== undefined || hasStatus(unit, 'duelBoon')
    || hasStatus(unit, 'itemCritAll');
}

/** **받는 공격 피해가 절반인가** — 「반감」 · 「용맹전진」(`incomingDamageHalf`) · 허저 오라 · 일기토 효과(`duelBoon`). 맞는 쪽(대신받기 뒤)을 넣는다 */
export function halvesIncoming(state: BattleState, victim: UnitState): boolean {
  return findStatus(victim, 'incomingDamageHalf') !== undefined || hasStatus(victim, 'duelBoon')
    || auraApplies(state, victim, 'auraIncomingHalf', 'ally');
}

/**
 * **받는 공격 피해를 몇 번 반으로 나누나** (2026-11-28 기획자). 위의 반감들은 서로 겹치지 않고 한 겹이고(예전 그대로),
 * 손자병법서(`itemIncomingHalf`)는 그 위에 **한 겹 더** 얹는다 — 조운 「간뇌도지」와 함께면 1/4.
 * `FORMULA.damage`가 이 수를 받는다. 공격(`resolveAttack`)과 확인창(`forecastAttack`)이 이것 하나를 본다.
 */
export function halvingsOf(state: BattleState, victim: UnitState): number {
  return (halvesIncoming(state, victim) ? 1 : 0) + (hasStatus(victim, 'itemIncomingHalf') ? 1 : 0);
}

/**
 * 이 유닛의 공격이 닿는 칸 — 판정(`legalTargetsFor`)과 화면의 공격 범위가 이것 하나를 본다. 지금은 기물 마스크 그대로다
 * (2026-11-28 유성추가 「사거리 두 칸」 상태였을 때 생긴 자리 — 유성추는 쓰는 즉시 치는 아이템이 됐다. 사거리를 바꾸는 것이 다시 생기면 여기에)
 */
export function attackCellsOf(state: BattleState, unit: UnitState): Vec2[] {
  return attackCells(unit.piece, unit.pos, state.boardSize);
}

/** 8방향 — 앞 넷이 4방향(상하좌우)이다 */
export const DIRS_8: readonly Vec2[] = [
  { x: 0, y: -1 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 },
  { x: 1, y: -1 }, { x: 1, y: 1 }, { x: -1, y: 1 }, { x: -1, y: -1 },
];

/**
 * 이 유닛의 고유기술 SP 비용 — **비용을 읽는 자리는 여기 하나다** (2026-10-14).
 *
 * 컬렉션 「고유기술 SP −1」(`RosterBonus` `skillSp`)이 붙으면 데이터의 `spCost`와 달라진다.
 * 검사(`validate`) · 적용(`apply`) · 단추 상태(`skillStatus`) · AI · 화면이 각자 `skill.spCost`를 읽으면
 * 한 곳만 빠져도 「단추는 켜졌는데 SP가 모자란다」가 된다. 고유기술이 없으면 `null`.
 */
export function uniqueSkillCost(unit: UnitState): number | null {
  const skillId = combatantById.get(unit.officer)?.uniqueSkill;
  const skill = skillId ? skillById.get(skillId) : undefined;
  if (!skill) return null;
  // 제갈량 「차동풍」이 되살린 기술은 공짜다 — 컬렉션 할인보다 앞선다(0 밑으로는 안 간다)
  if (unit.freeUniqueSkill) return 0;
  const delta = (unit.bonuses ?? []).reduce(
    (n, b) => (b.kind === 'skillSp' && b.skill === skill.id ? n + b.delta : n), 0);
  return Math.max(0, skill.spCost + delta);
}

/**
 * 공격을 **넣지 않고** 결과를 미리 잰다 — 확인창이 쓴다 (2026-08-13 기획자 지정).
 *
 * 책략의 확인창이 `illusionChance()`에 확률을 묻는 것과 같은 이유로 여기 둔다.
 * 화면이 `floor(AT × 2)`나 「반감이면 절반」을 다시 적으면, 공식이 바뀌었을 때
 * **표시만 조용히 어긋난다** — 눌러 보기 전에는 아무도 모른다.
 *
 * `resolveAttack`과 **같은 순서로** 판정한다: 즉사 → 대신받기 → 감쇠 → 데미지.
 * 순서가 중요한 이유는 대신받기다 — 감쇠는 **실제로 맞는 쪽**의 것을 봐야 한다.
 *
 * **난수를 쓰지 않는다.** 크리티컬은 확률만 돌려주고 굴리지 않는다 —
 * 여기서 굴리면 `rngCursor`가 밀려 재현성이 깨진다(GDD §10).
 */
/**
 * 한 대 때렸을 때의 데미지 — **`resolveAttack`과 `forecastAttack`이 이것 하나를
 * 부른다.** 화면이 공식을 다시 적으면 표시만 조용히 어긋난다(GDD §6.5).
 *
 * 순서: `AT + 무기 공격력` → 결정타·감쇠(`FORMULA.damage`) → `+ 결정타 추가
 * 데미지` → **최종 ±1**(손자병법서, 하한 0). 병기의 `criticalDamage`가 감쇠
 * 뒤에 붙는 것은 `data.test.ts`가 이미 고정해 둔 계약이다.
 *
 * ★ **마비산(`incomingDamageZero`)은 맨 마지막이다** — 손자병법서의 최종 +1보다
 * 뒤라야 「0」이 정말 0이다. 반감(`halveIncoming`)처럼 인자로 받지 않고 여기서
 * 직접 보는 것은 **대신받기·오라로 갈릴 것이 없어서**다: 맞는 쪽 유닛 자신에게
 * 걸린 상태 하나가 전부이고, 그 유닛은 이미 인자로 와 있다.
 */
export function attackDamage(
  attacker: UnitState, victim: UnitState,
  critical: boolean, halveIncoming: boolean | number, fearOnAttacker: boolean,
): number {
  if (hasStatus(victim, 'incomingDamageZero')) return 0;
  const base = FORMULA.damage(effectiveAt(attacker), critical, halveIncoming, fearOnAttacker);
  return applyFinalDamage(base, attacker, victim);
}

/** 결정타 확률 — 병기가 %p를 얹고 clamp(0,100) */
export function criticalRateOf(attacker: UnitState, defender: UnitState): number {
  const base = FORMULA.criticalRate(
    officerStats(attacker).might, officerStats(defender).might,
  );
  return Math.max(0, Math.min(100, base + (heldOf(attacker).criticalRate ?? 0)));
}

export function forecastAttack(state: BattleState, attackerId: UnitId, targetId: UnitId): AttackForecast | null {
  const attacker = state.units[attackerId];
  const target = state.units[targetId];
  if (!attacker?.alive || !target?.alive) return null;

  const atkOfficer = officerStats(attacker);
  const defOfficer = officerStats(target);

  // 관우 「온주참화웅」 — 대신받기보다 먼저다. King에게도 통한다 (2026-10-16, A5 개정)
  if (findStatus(attacker, 'instantKillNext')) {
    return {
      victim: target.id, normal: target.hp, critical: target.hp, criticalRate: 100,
      execute: true, halved: false, feared: false,
      hpAfter: { min: 0, max: 0 }, lethal: 'always',
    };
  }

  const victim = redirectTarget(state, target);
  const halvings = halvingsOf(state, victim);
  const halved = halvings > 0;
  const feared = hasStatus(attacker, 'outgoingDamageHalf')
    || auraApplies(state, attacker, 'auraOutgoingHalf', 'enemy');

  const normal = attackDamage(attacker, victim, false, halvings, feared);
  const critical = attackDamage(attacker, victim, true, halvings, feared);
  const criticalRate = critSure(attacker)
    ? 100
    : criticalRateOf(attacker, target);

  return {
    victim: victim.id, normal, critical, criticalRate, execute: false, halved, feared,
    hpAfter: { min: Math.max(0, victim.hp - critical), max: Math.max(0, victim.hp - normal) },
    lethal: victim.hp <= normal ? 'always' : victim.hp <= critical ? 'critical' : 'never',
  };
}

/**
 * 오라 판정 — **매 순간 거리를 다시 잰다** (GDD §12 A1).
 * 시전 시점에 상태를 뿌리는 게 아니라 시전자에게만 표식을 두고, 피해 계산 때 반경을 확인한다.
 * 그래야 시전 후 흩어지면 효과가 풀리는, 오라다운 동작이 된다.
 *
 * @param from 오라를 켠 쪽이 대상의 아군인지(단기도강) 적인지(인중여포)
 */
function auraApplies(state: BattleState, unit: UnitState, status: StatusId, from: 'ally' | 'enemy'): boolean {
  return aurasOn(state, unit.id).some((a) => a.status === status);
}

/** 오라 하나가 이 유닛에게 걸린 상태 */
export interface ActiveAura {
  status: StatusId;
  /** 오라를 켠 유닛 */
  source: UnitId;
  /** 이 유닛에게 이로운가 — 아군이 켠 것이면 이롭고, 적이 켠 것이면 해롭다 */
  kind: 'buff' | 'debuff';
  radius: number;
}

/** 오라를 켜는 상태와, 그것이 **누구에게** 걸리는가 (GDD §12 A1) */
const AURA_TARGETS: ReadonlyArray<{ status: StatusId; from: 'ally' | 'enemy' }> = [
  // 허저 「단기도강」 — 반경 안의 아군이 받는 피해 절반. **허저 자신도 포함**(설명 「자신 포함」, 2026-10-24 기획자)
  { status: 'auraIncomingHalf', from: 'ally' },
  // 여포 「인중여포 마중적토」 — 반경 안의 적이 주는 피해 절반
  { status: 'auraOutgoingHalf', from: 'enemy' },
];

/**
 * 지금 이 유닛에게 걸려 있는 오라들.
 *
 * **오라는 `statuses` 배열에 없다.** 시전자에게만 표식을 두고 피해 계산 때 거리를 다시
 * 재는 구조라(GDD §12 A1), 영향받는 쪽에는 아무 흔적이 없다 — 그래서 화면이 "왜 내
 * 공격력이 절반이지?"를 보여 줄 방법이 없었다. 그 물음에 답하는 것이 이 함수다.
 *
 * 판정(`auraApplies`)도 같은 목록을 쓴다. 화면과 엔진이 다른 계산을 하면
 * 「표시에는 없는데 실제로는 걸리는」 어긋남이 생긴다.
 */
export function aurasOn(state: BattleState, unitId: UnitId): ActiveAura[] {
  const unit = state.units[unitId];
  if (!unit?.alive) return [];

  const out: ActiveAura[] = [];
  for (const source of aliveUnits(state)) {
    // **시전자 자신도 센다** (2026-10-24) — 예전에는 여기서 건너뛰어 허저 「단기도강」(「자신 포함」)이 허저를 안 지켰다
    // (S급 튜토리얼을 짜다 드러났다). 적에게 거는 반경(여포)은 시전자가 제 적일 수 없어 아래 판정이 저절로 뺀다
    const isAlly = source.side === unit.side;
    for (const { status, from } of AURA_TARGETS) {
      const st = findStatus(source, status);
      if (!st) continue;
      if (from === 'ally' ? !isAlly : isAlly) continue;
      const radius = st.magnitude ?? 1;
      if (chebyshev(source.pos, unit.pos) > radius) continue;
      out.push({ status, source: source.id, kind: isAlly ? 'buff' : 'debuff', radius });
    }
  }
  return out;
}

/**
 * 피해를 실제로 받을 유닛 — 주유 「고육지책」이 걸려 있으면 지정자가 대신 받는다.
 * **공격 피해만** 넘어간다 (도트·지형은 그대로). GDD §12 B4.
 */
/** 고육지책 — 주유에게 맞은 짝이 크리 100% · 지정 불가로 지내는 시간(1일) */
export const BITTER_BUFF_TIME = 100;

function redirectTarget(state: BattleState, target: UnitState): UnitState {
  const guard = aliveUnits(state).find(
    (u) => u.side === target.side && u.id !== target.id && hasStatus(u, 'damageRedirect'));
  return guard ?? target;
}

/**
 * 공격 1회를 판정한다.
 *
 * 난수 소비: 크리티컬이 확정(「증폭」·「일당백」 등)이 아닐 때만 판정 1회.
 * 확정일 때는 확률을 100으로 만드는 게 아니라 **판정 자체를 건너뛴다**.
 *
 * @param isCounter 반격으로 불린 경우. 반격은 다시 반격을 부르지 않는다 (GDD §12 A4)
 */
export function resolveAttack(
  state: BattleState,
  attacker: UnitState,
  target: UnitState,
  events: BattleEvent[],
  isCounter = false,
  /** 아이템으로 치는 한 대(`strike`, 2026-11-28) — 결정타 확정이고 「다음 공격」에 걸린 횟수(증폭 · 수극)는 **안 깎는다** */
  forceCritical = false,
): void {
  // 주유 「고육지책」 — 짝을 치는 것은 **평타 한 대**다(크리 · 반격 · 대신 맞기 없음, 2026-11-10 기획자). 맞은 짝은 1일 동안
  // 크리 100% · 적의 공격 대상 안 됨 — 다시 맞으면 1일이 새로 시작한다. 난수를 안 쓴다
  if (findStatus(attacker, 'bitterBond')?.sourceUnit === target.id) {
    const damage = attackDamage(attacker, target, false, false, false);
    events.push({ e: 'attacked', unit: attacker.id, target: target.id, damage, critical: false });
    damageUnit(state, target, damage, 'attack', events);
    if (target.alive) {
      for (const status of ['critical100', 'untargetable'] as const) {
        target.statuses = target.statuses.filter((s) => !(s.status === status && s.sourceUnit === attacker.id));
        target.statuses.push({ status, sourceUnit: attacker.id, origin: 'skill', expiresAt: state.time + BITTER_BUFF_TIME });
        events.push({ e: 'statusApplied', unit: target.id, status });
      }
    }
    return;
  }

  const atkOfficer = officerStats(attacker);
  const defOfficer = officerStats(target);

  const amplify = findStatus(attacker, 'critical100');
  const critical = forceCritical || critSure(attacker) ? true : roll(state, criticalRateOf(attacker, target));
  // 일기토 효과가 이미 크리를 확정하면 「증폭」의 횟수는 아낀다 — 반감도 같다
  if (!forceCritical && amplify && !hasStatus(attacker, 'duelBoon')) consumeCharge(attacker, amplify, events);

  // 관우 「온주참화웅」 — 첫 대상은 반드시 사망. King이면 그대로 승리다 (GDD §12 A5, 2026-10-16 개정)
  const execute = findStatus(attacker, 'instantKillNext');
  if (execute) {
    removeStatus(attacker, execute, events);
    events.push({ e: 'attacked', unit: attacker.id, target: target.id, damage: target.hp, critical: true });
    damageUnit(state, target, target.hp, 'execute', events);
    return;
  }

  const victim = redirectTarget(state, target);
  const halve = findStatus(victim, 'incomingDamageHalf');
  const halvings = halvingsOf(state, victim);
  const fear = hasStatus(attacker, 'outgoingDamageHalf')
    || auraApplies(state, attacker, 'auraOutgoingHalf', 'enemy');

  const damage = attackDamage(attacker, victim, critical, halvings, fear);
  if (halve && !hasStatus(victim, 'duelBoon')) consumeCharge(victim, halve, events);

  events.push({ e: 'attacked', unit: attacker.id, target: victim.id, damage, critical });
  damageUnit(state, victim, damage, 'attack', events);

  // 강유 「구벌중원」 — 공격할 때마다 AT +1 누적 (상한은 magnitude로 관리)
  const stacking = findStatus(attacker, 'attackStacking');
  if (stacking && (stacking.magnitude ?? 0) < (stacking.charges ?? 9)) {
    stacking.magnitude = (stacking.magnitude ?? 0) + 1;
  }

  markConversion(state, attacker, victim, events);

  // 장합 「변화무쌍」 — 피격 시 반격. 사거리를 무시하고, 반격은 반격을 부르지 않는다
  //
  // 육도삼략 — **확률 반격**. `counterattack` 상태(장합)는 무조건이고 이쪽은
  // 굴린다. **확률이 0이면 굴리지 않는다** — 굴리면 아이템을 안 든 판에서도
  // `rngCursor`가 밀려 리플레이가 깨진다.
  if (!isCounter && target.alive && attacker.alive && !isOver(state)) {
    const chance = heldOf(target).counterChance ?? 0;
    const counters = hasStatus(target, 'counterattack') || hasStatus(target, 'itemCounter')
      || (chance > 0 && roll(state, chance));
    if (counters) resolveAttack(state, target, attacker, events, true);
  }
}
