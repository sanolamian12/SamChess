/**
 * 수비군 방침 AI — 공성전의 수비군(북군)이 사람이 세운 방침대로 둔다 (GDD §8.8 「단계 6에서 정한 것」, 2026-10-30)
 *
 * 판에 방침이 실린 진영(`BattleState.policy`)의 차례만 여기로 온다(`takeTurn`이 넘긴다). **기본 AI는 그대로다** —
 * 방침이 없는 판(야전 · AI 대전 · 도적떼 · 옛 방어 기록)은 한 수도 달라지지 않는다.
 *
 * 한 차례의 걸음 (기획자 확정 — 「칠 수 있으면 공격 먼저」, 2026-10-31):
 *   1. 고유기술 방침 — 내 줄이 있고 조건이 서 있으면 쓴다. **윗순위에 SP를 양보한다**(아래)
 *   2. 지금 이길 수 있으면 이긴다 — 적 군량고에 닿거나 적 King을 이번 공격으로 쓰러뜨린다
 *   3. 행동 방침 — 이동 · 공격
 *   4. 치지 않았으면 책략 방침 — 위 줄부터, 이 장수가 쓸 수 있고 조건이 선 첫 줄. 없으면 명상 · 턴 종료
 *
 * 10-30에는 「책략 방침이 서 있으면 공격보다 책략이 먼저」였다. `npm run balance:siege`로 재 보니 5v5 Lv5 · Lv9에서
 * 기본 방침이 **방침 없음보다 약했고**(공격자 승 51.8 · 62.2% 대 약 40%) 책략 줄만 빼면 26~29%p 나아졌다 — 조우가 늘 서는
 * 5v5에서 칠 차례를 책략으로 써 버렸다. 그래서 순서를 바꿨다(`history/2026-10-31b_수성전_밸런스관찰.md`).
 *
 * 조건 · 대상 · 확률은 전부 엔진에 묻는다(`threatRangeFor` · `validate` · `illusionChance`) — 규칙을 다시 적지 않는다.
 * `Date.now()` · `Math.random()`을 안 쓴다 — 서버 재생 · 방어 기록 리플레이가 같은 판을 낸다.
 */

import { combatantById, skillById, tacticById, TACTICS } from '@samchess/data';
import {
  chooseSkillTarget, findAttackingSpot, healOnly, hitsAny, pathStep, pickTargets, statusesOf, stepToward,
} from './ai.ts';
import { apply, validate } from './battle.ts';
import { illusionChance, kingRowTiles } from './effects.ts';
import { legalMoves } from './pieces.ts';
import {
  aliveUnits, boardQuery, byTurnRank, chebyshev, controllingSide, effectiveAt, forecastAttack, hasStatus, isOver, legalMovesFor,
  officerStats, other, samePos, supplyDepotOf, threatRangeFor, uniqueSkillCost, unitAt,
} from './state.ts';
import type {
  BattleEvent, BattleState, DefensePolicy, DefenseStance, Effect, Intent, OfficerId, PieceType, PolicyRoute, Side,
  SkillAim, SkillRule, StatusId, TacticAim, TacticId, TacticRule, UnitId, UnitState, Vec2,
} from './types.ts';

// ═══════════════════════════════════════════════════════════════
// 규칙 표 — 화면 · meta가 읽는다
// ═══════════════════════════════════════════════════════════════

/** 기물이 고를 수 있는 행동 방침 — King은 호위만 빼고, 나머지는 수성만 뺀다(2026-10-30 기획자 확정) */
export function stancesFor(piece: PieceType): readonly DefenseStance[] {
  return piece === 'King' ? ['hold', 'occupy', 'advance', 'assassinate'] : ['occupy', 'advance', 'assassinate', 'escort'];
}

/** 행동 아이콘의 차례 — 화면이 이 차례로 다섯을 늘어놓는다(고를 수 없는 것은 흐리게) */
export const STANCE_ORDER: readonly DefenseStance[] = ['hold', 'escort', 'occupy', 'advance', 'assassinate'];

/** 길(L · C · R)을 고를 수 있는 행동 — 적진으로 가는 셋. 수성 · 호위는 제자리를 지킨다 */
export const ROUTE_STANCES: readonly DefenseStance[] = ['occupy', 'advance', 'assassinate'];
export const POLICY_ROUTES: readonly PolicyRoute[] = ['L', 'C', 'R'];

/**
 * 길의 구역 (2026-12-03 기획자 — 판의 「세로 n번째 줄 · 가로 n번째 칸」, 북군 기준. 남군은 위아래를 뒤집는다).
 * 수성전 판은 돌리지 않아 L = 화면 왼쪽 = x가 작은 쪽이다.
 *  - 점령 · 진군: 7~9번째 줄을 L 4~6 · C 12~14 · R 19~21번째 칸으로 지나 목표까지 가장 짧게
 *  - 암살: 가장 짧은 길이 아니라 적을 피해 간다 — C는 진군과 같고, L · R은 2~4번째 줄의 4~6 · 19~21번째 칸으로 옆길에 붙은 뒤
 *    그 칸들을 따라 적 배치 구역 바로 앞(9~10번째 줄)까지 내려가서 King으로
 */
export interface RouteZone { x0: number; x1: number; y0: number; y1: number }
interface RouteLeg { zone: RouteZone; passed: (p: Vec2) => boolean; /** 옆길(암살 L · R) — 미리보기가 그 칸들 밖으로 나가면 친다 */ lane?: boolean }

/** 1부터 센 「줄 a~b · 칸 c~d」(북군 기준) → 판의 칸 범위 */
function zoneOf(side: Side, rows: number, rowFrom: number, rowTo: number, colFrom: number, colTo: number): RouteZone {
  const y0 = rowFrom - 1;
  const y1 = rowTo - 1;
  return side === 'P2'
    ? { x0: colFrom - 1, x1: colTo - 1, y0, y1 }
    : { x0: colFrom - 1, x1: colTo - 1, y0: rows - 1 - y1, y1: rows - 1 - y0 };
}
const inZone = (z: RouteZone, p: Vec2): boolean => p.x >= z.x0 && p.x <= z.x1 && p.y >= z.y0 && p.y <= z.y1;
/** 적진 쪽으로 몇 줄 나아갔나 — 북군은 아래(y 증가), 남군은 위 */
const ahead = (side: Side, rows: number, p: Vec2): number => (side === 'P2' ? p.y : rows - 1 - p.y);
/** 길마다 지나는 칸(1부터 센 가로 칸) */
const ROUTE_COLS: Record<PolicyRoute, [number, number]> = { L: [4, 6], C: [12, 14], R: [19, 21] };

function routeLegs(size: Vec2, side: Side, stance: DefenseStance, route: PolicyRoute | undefined): RouteLeg[] {
  if (!ROUTE_STANCES.includes(stance)) return [];
  const r = route ?? 'C';
  const [c0, c1] = ROUTE_COLS[r];
  const rows = size.y;
  const pastRows = (z: RouteZone) => (p: Vec2): boolean =>
    inZone(z, p) || ahead(side, rows, p) > Math.max(ahead(side, rows, { x: 0, y: z.y0 }), ahead(side, rows, { x: 0, y: z.y1 }));
  if (stance === 'assassinate' && r !== 'C') {
    const side1 = zoneOf(side, rows, 2, 4, c0, c1);
    const down = zoneOf(side, rows, 9, 10, c0, c1);
    // 옆길에 들어섰다 = 그 칸들 쪽 바깥(L이면 6번째 칸까지)
    const onSide = (p: Vec2): boolean => (r === 'L' ? p.x <= side1.x1 : p.x >= side1.x0);
    const reachedDown = (p: Vec2): boolean => inZone(down, p) || ahead(side, rows, p) >= ahead(side, rows, { x: 0, y: side === 'P2' ? down.y0 : down.y1 });
    return [{ zone: side1, passed: (p) => onSide(p) || reachedDown(p) }, { zone: down, passed: reachedDown, lane: true }];
  }
  const mid = zoneOf(side, rows, 7, 9, c0, c1);
  return [{ zone: mid, passed: pastRows(mid) }];
}

/** 화면이 그리는 구역(지난 것 포함) */
export function routeZones(size: Vec2, side: Side, stance: DefenseStance, route: PolicyRoute | undefined): RouteZone[] {
  return routeLegs(size, side, stance, route).map((l) => l.zone);
}

const clampTo = (z: RouteZone, p: Vec2): Vec2 => ({ x: Math.min(z.x1, Math.max(z.x0, p.x)), y: Math.min(z.y1, Math.max(z.y0, p.y)) });

/** 지금 향할 곳 — 아직 안 지난 첫 구역의 가장 가까운 칸, 다 지났으면 목표 */
export function routeAim(size: Vec2, side: Side, pos: Vec2, stance: DefenseStance, route: PolicyRoute | undefined, goal: Vec2): Vec2 {
  const leg = routeLegs(size, side, stance, route).find((l) => !l.passed(pos));
  return leg ? clampTo(leg.zone, pos) : goal;
}

/**
 * 화면의 미리보기 — 빈 판에서 기물 걸음으로 `from` → (안 지난 구역에 차례로 내려앉아) → `goal` 둘레까지(칸 목록, `from` 포함).
 * 움직인 거리가 가장 짧은 길(꺾을 때 · 뒤로 물러날 때 · 걸음마다 조금씩 더 친다 — 지그재그 대신 곧게). **바로 앞 걸음을 거꾸로 되짚지 않는다** — Rock이 구역을 들렀다 왔던 줄로
 * 되돌아 나오는 T자 대신 그대로 내려간 뒤 옆으로 꺾는 ㄹ자가 된다(2026-12-03 기획자).
 * 엔진은 한 걸음씩 다시 재고 다른 장수를 비켜 가므로 **대략의 모양**이다. 닿을 수 없으면 가장 가까이 간 데까지
 */
/** 미리보기 길의 값 — 거리(칸) 위에 얹는 몫 */
const STEP_COST = 0.3;
const TURN_COST = 1.5;
const BACK_COST = 3;
const OVER_COST = 2;
/** 꺾임을 치는 기물 — 미끄러지는 셋(뛰는 Knight · 한 칸씩 가는 King · Pawn은 꺾임이 곧 걸음이다) */
const SLIDERS: readonly PieceType[] = ['Rock', 'Bishop', 'Queen'];

export function routePreview(
  piece: PieceType, from: Vec2, goal: Vec2, stance: DefenseStance, route: PolicyRoute | undefined, side: Side, size: Vec2,
): Vec2[] {
  const board = { size, blocked: () => false };
  const legs = routeLegs(size, side, stance, route);
  const slides = SLIDERS.includes(piece);
  let start = 0;
  while (start < legs.length && legs[start]!.passed(from)) start++;
  const rest = legs.slice(start);
  const zones = rest.map((l) => l.zone);
  const done = (p: Vec2, k: number): boolean => (k < zones.length ? inZone(zones[k]!, p) : chebyshev(p, goal) <= 1);
  const sgn = (n: number): number => (n > 0 ? 1 : n < 0 ? -1 : 0);
  // 상태 = 칸 · 지난 구역 수 · 바로 앞 걸음의 방향(9가지)
  const W = size.x;
  const H = size.y;
  const id = (p: Vec2, k: number, d: number): number => ((k * H + p.y) * W + p.x) * 9 + d;
  const dirOf = (a: Vec2, b: Vec2): number => (sgn(b.x - a.x) + 1) * 3 + (sgn(b.y - a.y) + 1);
  const opposite = (d: number): number => 8 - d;
  interface Node { p: Vec2; k: number; d: number; cost: number; prev: Node | null }
  const best = new Map<number, number>();
  let k0 = 0;
  while (k0 <= zones.length && done(from, k0)) k0++;
  const first: Node = { p: from, k: k0, d: 4, cost: 0, prev: null };
  const open: Node[] = [first];
  best.set(id(from, k0, 4), 0);
  let closest: Node = first;
  let hit: Node | null = null;
  while (open.length > 0) {
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (open[i]!.cost < open[bi]!.cost) bi = i;
    const n = open.splice(bi, 1)[0]!;
    if (n.cost > (best.get(id(n.p, n.k, n.d)) ?? Infinity)) continue;
    if (n.k === zones.length + 1) { hit = n; break; }
    for (const q of legalMoves(piece, n.p, board)) {
      const d = dirOf(n.p, q);
      if (n.d !== 4 && d === opposite(n.d)) continue;
      let k = n.k;
      while (k <= zones.length && done(q, k)) k++;
      const turn = slides && n.d !== 4 && d !== n.d ? TURN_COST : 0;
      // 아직 닿을 구역보다 적진 쪽으로 더 들어가면(구역을 지나쳐 갔다 되돌아오는 V자) 줄마다 친다
      const target = n.k < zones.length ? zones[n.k]! : null;
      const off = target && rest[n.k]!.lane ? Math.max(0, target.x0 - q.x, q.x - target.x1) : 0;
      const over = target ? Math.max(0, ahead(side, H, q) - Math.max(ahead(side, H, { x: 0, y: target.y0 }), ahead(side, H, { x: 0, y: target.y1 }))) : 0;
      const back = ahead(side, H, q) < ahead(side, H, n.p) ? BACK_COST : 0;
      const m: Node = { p: q, k, d, cost: n.cost + Math.hypot(q.x - n.p.x, q.y - n.p.y) + STEP_COST + turn + back + (over + off) * OVER_COST, prev: n };
      const key = id(q, k, d);
      if (m.cost >= (best.get(key) ?? Infinity)) continue;
      best.set(key, m.cost);
      if (m.k > closest.k || (m.k === closest.k && chebyshev(q, goal) < chebyshev(closest.p, goal))) closest = m;
      open.push(m);
    }
  }
  const out: Vec2[] = [];
  for (let c: Node | null = hit ?? closest; c; c = c.prev) out.unshift(c.p);
  return out;
}

/** 호위의 범위 — 아군 King 중심 5×5(체비쇼프 2) */
export const ESCORT_RADIUS = 2;

/** 책략 방침의 줄 수 상한 — 장수마다 배운 책략 여덟 × 다섯 명(2026-12-04, 장수마다 차례를 두며 20 → 40) */
export const MAX_TACTIC_RULES = 40;
/**
 * 발동 확률 하한의 눈금 — 30 ~ 90%, 10 단위(2026-12-04 기획자 — 수비군 설정의 [+]가 90 다음 30으로 돈다). **지원책에도 건다**
 * (지원책도 두 장수의 지력 합으로 굴려 늘 걸리지는 않는다). 확률은 화면 확인창과 같은 `illusionChance()`가 낸다.
 * 줄에 하한이 없으면 가장 낮은 눈금(`DEFAULT_MIN_CHANCE`)이다
 */
export const CHANCE_STEPS: readonly number[] = Array.from({ length: 7 }, (_, i) => 30 + i * 10);
export const DEFAULT_MIN_CHANCE = 30;

/**
 * 기본 행동 방침 — King 수성, 나머지는 **편성 순서대로** 점령 · 진군 · 호위 · 암살 (pptx 119쪽).
 * `pieces`는 부대 편성 순서다.
 */
export function defaultStances(pieces: readonly PieceType[]): Partial<Record<PieceType, DefenseStance>> {
  // King 다음 차례대로 호위 · 점령 · 진군 · 암살 (2026-12-03 기획자 — 그전은 점령 · 진군 · 호위 · 암살)
  const order: readonly DefenseStance[] = ['escort', 'occupy', 'advance', 'assassinate'];
  const out: Partial<Record<PieceType, DefenseStance>> = {};
  let i = 0;
  for (const p of pieces) out[p] = p === 'King' ? 'hold' : order[i++ % order.length]!;
  return out;
}

/**
 * 기본 책략 방침 — pptx 121쪽 11줄 + 대회복 · 유인 · 초선(2026-10-30 기획자 확정, 진화는 조건이 안 맞아 뺀다 · 화계는 2026-12-05에 뺐다).
 * **차례가 곧 순위다** — 장수마다 이 표에서 자기가 배운 책략의 차례가 기본 순위다. 수비군 누구도 못 쓰는 책략의 줄은 `defaultTacticRules`가 뺀다.
 * 누구에게 · 어느 상황에는 각 줄이 두 갈래 중 하나를 고른다(`TACTIC_AIMS`, 2026-12-04 기획자). 장수마다 앞 셋만 쓴다(`MAX_TACTIC_SLOTS`).
 */
const row = (tactic: string): TacticRule => ({ caster: null, tactic: tactic as TacticId });

export const DEFAULT_TACTIC_TABLE: readonly TacticRule[] = [
  'hoe-bok', 'dae-hoe-bok', 'gyeol-gye', 'ban-gam', 'jeung-pok', 'seon-gong', 'gong-po', 'ham-jeong',
  'gyeong-jik', 'tal-jin', 'jil-byeong', 'chim-muk', 'yu-in', 'cho-seon',
].map(row);

/** 방침에 넣을 수 없는 책략 — 수성군은 화계 · 진화를 안 쓴다(2026-12-05 기획자. 그전에는 진화만 — 화계를 지우는 것이라 조건이 안 맞았다) */
export const EXCLUDED_TACTICS: ReadonlySet<string> = new Set(['hwa-gye', 'jin-hwa']);

/** 책략 id의 원본 — 태학 개량형(`…-plus`)이면 원본, 아니면 그대로. 방침의 줄은 원본으로 적는다 */
export const baseTactic = (id: TacticId): TacticId => (tacticById.get(id)?.base as TacticId | undefined) ?? id;

/** 기본 책략 방침 — 표에서 `available`(수비군이 쓸 수 있는 원본 책략)에 든 줄만 */
export const defaultTacticRules = (available: ReadonlySet<TacticId>): TacticRule[] =>
  DEFAULT_TACTIC_TABLE.filter((r) => available.has(r.tactic)).map((r) => ({ ...r }));

const TIER_ORDER: Record<string, number> = { S: 0, A: 1, B: 2, E: 3 };

/**
 * 기본 고유기술 방침 — 고유기술을 가진 장수 전원, **S → A → B → E**(2026-12-05 기획자 — pptx 122쪽의 B → A → S를 뒤집었다),
 * 같은 등급은 `officers`의 차례(수비군 설정 머리 판의 카드 차례), 조건은 그 기술의 (A)(줄에 `aim`을 안 적는다).
 * 수비군 설정 화면의 고유기술 순위 칸도 이 차례다 — 순위는 사람이 바꾸지 않는다
 */
export function defaultSkillRules(officers: readonly OfficerId[]): SkillRule[] {
  const tier = (id: OfficerId): number => {
    const skill = skillById.get(combatantById.get(id)?.uniqueSkill ?? '');
    return skill ? TIER_ORDER[skill.tier] ?? 9 : -1;
  };
  return officers
    .map((officer, i) => ({ officer, i, t: tier(officer) }))
    .filter((o) => o.t >= 0)
    .sort((a, b) => a.t - b.t || a.i - b.i)
    .map((o) => ({ officer: o.officer }));
}

// ═══════════════════════════════════════════════════════════════
// 판정 — 조우 · 조건
// ═══════════════════════════════════════════════════════════════

/** 환술이 거는 상태 — 「환술에 걸린 아군」을 가른다. 조종(「유인」 · 「초선」)은 `UnitState.control`로 따로 본다 */
const ILLUSION_STATUSES: ReadonlySet<StatusId> = new Set(TACTICS
  .filter((t) => t.school === 'illusion')
  .flatMap((t) => (t.effects as readonly Effect[]).flatMap((e) => (e.t === 'applyStatus' ? [e.status] : []))));

const illusioned = (u: UnitState): boolean => !!u.control || u.statuses.some((st) => ILLUSION_STATUSES.has(st.status));
const halfHp = (u: UnitState): boolean => u.hp * 2 <= u.maxHp;
const key = (p: Vec2): string => `${p.x},${p.y}`;

/**
 * 조우 — **서로의 위협 범위 안**(2026-10-30 기획자 확정): 내가 그 적을, 또는 그 적이 나를 다음 차례에 칠 수 있다.
 * `side`의 아군마다 조우 중인 적을 낸다.
 */
function engagement(state: BattleState, side: Side): Map<UnitId, Set<UnitId>> {
  const alive = aliveUnits(state);
  const reach = new Map(alive.map((u) => [u.id, new Set(threatRangeFor(state, u.id).map(key))]));
  const out = new Map<UnitId, Set<UnitId>>();
  for (const a of alive.filter((u) => u.side === side)) {
    const met = new Set<UnitId>();
    for (const e of alive.filter((u) => u.side !== side)) {
      if (reach.get(e.id)!.has(key(a.pos)) || reach.get(a.id)!.has(key(e.pos))) met.add(e.id);
    }
    if (met.size > 0) out.set(a.id, met);
  }
  return out;
}

// ═══════════════════════════════════════════════════════════════
// 고르기 — 고유기술 · 책략
// ═══════════════════════════════════════════════════════════════

/** 이 장수가 지금 고유기술을 쓸 수 있는가(남은 횟수 · 봉인 · SP) — 조건은 안 본다 */
function skillReady(state: BattleState, unit: UnitState): boolean {
  if (!unit.alive || unit.uniqueSkillUses <= 0 || hasStatus(unit, 'skillSealed')) return false;
  const cost = uniqueSkillCost(unit);
  return cost !== undefined && cost !== null && state.sp[unit.side] >= cost;
}

/**
 * **측정 전용** — 「SP 양보가 없었다면」을 재는 스위치(`npm run balance:siege`의 「SP 양보 없음」 줄).
 * `FORMULA.drawTimeLimit`을 `--cap`이 덮는 것과 같은 방식으로, 그 프로세스 안에서만 바꾼다.
 * 게임 · 서버 · 리플레이는 이 값을 건드리지 않는다 — 기본값이 바뀌면 같은 수에서 다른 판이 나오므로
 * `policy.test.ts`가 고정한다.
 */
export const POLICY_TUNING: { skillYield: boolean } = { skillYield: true };

/**
 * 고유기술 방침 — 쓸 것이면 그 의도, 아니면 `undefined`. 조건은 그 줄의 갈래(`ruleSkillAim`)이고, 갈래가 대상을 가리키면
 * (「HP 절반 이하인 적군」 · 「적 King」 · 영웅론의 등급 차례 등) 그 장수들부터 겨눈다 — 안 되면 기술마다의 대상 규칙(`ruleSkillTarget`).
 *
 * **순위 = SP 양보** (2026-10-30 기획자 확정): 윗순위 장수가 아직 쓸 수 있고(살아 있고 · 남은 횟수 · 봉인 안 됨)
 * 그 조건이 지금 서 있으면, 아래 순위는 **쓰고 나서도 그 비용만큼 SP가 남을 때만** 쓴다.
 */
export function chooseRuleSkill(state: BattleState, unitId: UnitId, rules: readonly SkillRule[]): Intent | undefined {
  const unit = state.units[unitId]!;
  const rank = rules.findIndex((r) => r.officer === unit.officer);
  if (rank < 0 || !skillReady(state, unit)) return undefined;
  const here = skillAimHolds(state, unit, rules[rank]!);
  if (!here) return undefined;
  if (state.sp[unit.side] < (rules[rank]!.minSp ?? 0)) return undefined;

  const cost = uniqueSkillCost(unit)!;
  for (const higher of POLICY_TUNING.skillYield ? rules.slice(0, rank) : []) {
    const h = aliveUnits(state).find((u) => u.side === unit.side && u.officer === higher.officer);
    if (!h || h.uniqueSkillUses <= 0 || hasStatus(h, 'skillSealed')) continue;
    if (!skillAimHolds(state, h, higher)) continue;
    if (state.sp[unit.side] - cost < uniqueSkillCost(h)!) return undefined;
  }

  const side = controllingSide(state, unit);
  const ok = (target?: UnitId | Vec2): boolean =>
    validate(state, side, { t: 'castUniqueSkill', ...(target !== undefined ? { target } : {}) }).ok;
  if (ok()) return { t: 'castUniqueSkill' };
  if (Array.isArray(here)) {
    const pick = here.find((u) => ok(u.id));
    if (pick) return { t: 'castUniqueSkill', target: pick.id };
  }
  const target = ruleSkillTarget(state, unitId);
  if (target === 'skip') return undefined;
  return target === undefined ? undefined : { t: 'castUniqueSkill', target };
}

/** pptx 123쪽의 대상 규칙. 표에 없는 기술은 기본 AI의 고르기(`chooseSkillTarget`) 그대로 */
function ruleSkillTarget(state: BattleState, unitId: UnitId): UnitId | Vec2 | undefined | 'skip' {
  const unit = state.units[unitId]!;
  const skill = combatantById.get(unit.officer)?.uniqueSkill;
  const side = controllingSide(state, unit);
  const allies = aliveUnits(state).filter((u) => u.side === unit.side);
  const enemies = aliveUnits(state).filter((u) => u.side !== unit.side);
  const first = (list: UnitState[]): UnitId | 'skip' =>
    list.find((u) => validate(state, side, { t: 'castUniqueSkill', target: u.id }).ok)?.id ?? 'skip';
  const byId = (a: UnitState, b: UnitState): number => a.id.localeCompare(b.id);
  const at = (u: UnitState): number => effectiveAt(u);

  switch (skill) {
    case 'go-yuk-ji-chaek': {     // 고육지책 — 적과 조우하지 않은 아군 중 HP가 가장 많은 아군(모두 조우 중이면 HP가 가장 많은 아군)
      const met = engagement(state, unit.side);
      const byHp = (a: UnitState, b: UnitState): number => b.hp - a.hp || byId(a, b);
      const free = allies.filter((u) => !met.has(u.id)).sort(byHp);
      return first(free.length > 0 ? free : [...allies].sort(byHp));
    }
    case 'se-han-ji-song-baek':   // 세한지송백 — 본인
      return first([unit]);
    case 'so-pae-wang-jeon':      // 소패왕전 — AT가 가장 낮은 적, 동률이면 지력이 높은 쪽
      return first([...enemies].sort((a, b) => at(a) - at(b)
        || officerStats(b).intellect - officerStats(a).intellect || byId(a, b)));
    case 'yeong-ung-ron':         // 영웅론 — 남은 고유기술의 비용이 가장 비싼 적
      return first([...enemies].sort((a, b) => (uniqueSkillCost(b) ?? 0) - (uniqueSkillCost(a) ?? 0) || byId(a, b)));
    case 'yu-eon-gye-chaek':      // 유언계책 — AT가 가장 높은 적, 동률이면 무력이 높은 쪽
      return first([...enemies].sort((a, b) => at(b) - at(a)
        || officerStats(b).might - officerStats(a).might || byId(a, b)));
    case 'sip-myeon-mae-bok': {   // 십면매복 — 아군과 조우 중인 적 중 AT가 가장 높은 적, 동률이면 무력이 높은 쪽
      const met = new Set([...engagement(state, unit.side).values()].flatMap((s) => [...s]));
      return first(enemies.filter((u) => met.has(u.id)).sort((a, b) => at(b) - at(a)
        || officerStats(b).might - officerStats(a).might || byId(a, b)));
    }
    case 'sik-so-sa-beon':        // 식소사번 — 남은 HP가 가장 많은 적(세션 기본값 — 초안에 없었다)
      return first([...enemies].sort((a, b) => b.hp - a.hp || b.maxHp - a.maxHp || byId(a, b)));
    default:
      return chooseSkillTarget(state, unitId);
  }
}

/**
 * 책략마다 고를 수 있는 대상 갈래 (2026-12-05 기획자 — 지원책 · 환술마다 셋, 대회복 · 유인 · 초선만 전용 둘 · 화계 · 진화는 수성군이 안 쓴다). 방침 줄은 책략 · 확률 하한 · 갈래만 고른다.
 * 「이동+공격 범위」는 그 장수의 한 차례 위협 범위(`threatRangeFor` — 지금 자리 · 갈 수 있는 칸에서 닿는 칸의 합), 「이동 범위」는 `legalMovesFor`,
 * 「공격 범위」는 지금 자리에서 닿는 칸(`attackCellsOf`), 「주위 8칸」은 그 장수를 둘러싼 여덟 칸(체비쇼프 1, 자신 포함)이다.
 *
 * 지원책(증폭 · 선공 · 반감 · 회복 · 결계): (A) 자신의 이동+공격 범위 안에 적군이 있거나 적군의 이동+공격 범위 안에 있는 아군 ·
 *   (B) 주위 8칸 안(자신 포함)의 HP 절반 이하 아군 · (C) 환술에 걸린 아군. 기본은 증폭 · 선공 · 반감 A, 회복 B, 결계 C.
 * 환술(공포 · 함정 · 경직 · 침묵 · 탈진 · 질병): (A) 자신의 이동+공격 범위 안에 아군이 있거나 아군의 이동+공격 범위 안에 있는 적군 ·
 *   (B) HP 절반 이하 적군 · (C) MP가 2 이상 줄어든 적군. 기본은 공포 · 함정 · 경직 A, 침묵 C, 탈진 · 질병 B.
 *   (그날 낮에는 A를 둘로 갈라 넷이었다 — 같은 날 기획자가 「범위 안에 있다」 둘을 하나로 합쳤다)
 * 대회복: (A) 주위 8칸 안(자신 포함)에 HP 절반 이하 아군이 2명 이상일 때 · (B) HP가 2 이상 줄어든 아군이 3명 이상일 때. 기본 A.
 * 유인 · 초선: (A) 아군의 이동 범위 안에 적 군량고가 있을 때 그 군량고에 선 적군 · (B) 이동하면 아군의 이동+공격 범위 안에 들어설 수 있는 적군. 기본 A.
 *
 * 대상 목록은 고르는 차례대로다 — 아군은 HP 비율이 낮은 쪽부터, 적군은 성공률이 높은 쪽부터(동률이면 HP가 낮은 쪽).
 * `'self'`는 대상을 겨누지 않는 책략(대회복)이 쓸 때가 됐다는 뜻, `null`은 지금 쓸 때가 아니라는 뜻이다.
 */
type Aim = UnitState[] | Vec2[] | 'self' | null;
type AimFn = (state: BattleState, caster: UnitState, tactic: TacticId) => Aim;

const near = (a: Vec2, b: Vec2): boolean => chebyshev(a, b) <= 1;

const alliesOf = (state: BattleState, u: UnitState): UnitState[] => aliveUnits(state).filter((x) => x.side === u.side);
const enemiesOf = (state: BattleState, u: UnitState): UnitState[] => aliveUnits(state).filter((x) => x.side !== u.side);
const weakest = (list: UnitState[]): UnitState[] => [...list].sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp || a.id.localeCompare(b.id));
const likeliest = (state: BattleState, caster: UnitState, tactic: TacticId, list: UnitState[]): UnitState[] => {
  const ch = (e: UnitState): number => illusionChance(state, caster.id, tactic, e.id) ?? 0;
  return [...list].sort((a, b) => ch(b) - ch(a) || a.hp - b.hp || a.id.localeCompare(b.id));
};
const orNull = <T,>(list: T[]): T[] | null => (list.length > 0 ? list : null);
/** `u`의 이동+공격 범위(한 차례 위협 범위)에 `p`가 드는가 — 범위는 그 장수의 원점(제자리)을 빼고 본다 */
const reaches = (s: BattleState, u: UnitState, p: Vec2): boolean =>
  !samePos(u.pos, p) && threatRangeFor(s, u.id).some((c) => samePos(c, p));
/** HP가 2 이상 줄었다 */
const lost2 = (u: UnitState): boolean => u.maxHp - u.hp >= 2;
/** MP가 2 이상 줄었다 */
const mpLost2 = (u: UnitState): boolean => u.maxMp - u.mp >= 2;

/** 자신의 이동+공격 범위 안에 적군이 있거나, 적군의 이동+공격 범위 안에 있는 아군 */
const allyEngaged: AimFn = (s, c) => {
  const foes = enemiesOf(s, c);
  return orNull(weakest(alliesOf(s, c).filter((a) => foes.some((e) => reaches(s, a, e.pos) || reaches(s, e, a.pos)))));
};
/** 자신의 이동+공격 범위 안에 아군이 있거나, 아군의 이동+공격 범위 안에 있는 적군 */
const foeEngaged: AimFn = (s, c, t) => {
  const mine = alliesOf(s, c);
  return orNull(likeliest(s, c, t, enemiesOf(s, c).filter((e) => mine.some((a) => reaches(s, e, a.pos) || reaches(s, a, e.pos)))));
};
const foeHalfHp: AimFn = (s, c, t) => orNull(likeliest(s, c, t, enemiesOf(s, c).filter(halfHp)));
/**
 * 아군의 이동 범위 안에 적 군량고가 있을 때 그 군량고에 선 적군 — 그 적을 비키게 하면 아군이 군량고로 들어선다.
 * 군량고 칸은 그 적이 서 있어 막혀 있으므로, 그 칸 하나만 비었다고 보고 아군의 걸음을 잰다
 */
const lureDepot: AimFn = (s, c) => {
  const depot = supplyDepotOf(s, other(c.side));
  if (!depot) return null;
  const on = enemiesOf(s, c).filter((e) => samePos(e.pos, depot));
  if (on.length === 0) return null;
  const steps = (a: UnitState): Vec2[] => {
    const q = boardQuery(s, a.id);
    return legalMoves(a.piece, a.pos, { ...q, blocked: (p) => !samePos(p, depot) && q.blocked(p) });
  };
  return alliesOf(s, c).some((a) => steps(a).some((p) => samePos(p, depot))) ? on : null;
};
/** 이동하면 아군의 이동+공격 범위 안에 들어설 수 있는 적군(지금 이미 들어 있는 적은 빼고) */
const lureIntoReach: AimFn = (s, c, t) => {
  const mine = alliesOf(s, c);
  const covered = (p: Vec2): boolean => mine.some((a) => reaches(s, a, p));
  return orNull(likeliest(s, c, t, enemiesOf(s, c)
    .filter((e) => !covered(e.pos) && legalMovesFor(s, e.id).some(covered))));
};

const byDesc = (list: UnitState[], v: (u: UnitState) => number): UnitState[] =>
  [...list].sort((a, b) => v(b) - v(a) || a.hp - b.hp || a.id.localeCompare(b.id));
const healers = (s: BattleState, c: UnitState, enough: (u: UnitState) => boolean): UnitState[] =>
  alliesOf(s, c).filter((a) => near(a.pos, c.pos) && enough(a));


const AIMS: Readonly<Record<TacticAim, AimFn>> = {
  allyEngaged,
  healNear: (s, c) => orNull(weakest(healers(s, c, halfHp))),
  illusioned: (s, c) => orNull(weakest(alliesOf(s, c).filter(illusioned))),
  bigHeal: (s, c) => (healers(s, c, halfHp).length >= 2 ? 'self' : null),
  hurtThree: (s, c) => (healers(s, c, lost2).length >= 3 ? 'self' : null),
  foeEngaged,
  foeHalfHp,
  foeMpLost: (s, c, t) => orNull(likeliest(s, c, t, enemiesOf(s, c).filter(mpLost2))),
  lureDepot,
  lureIntoReach,
};

const SUPPORT_AIMS = ['allyEngaged', 'healNear', 'illusioned'] as const satisfies readonly TacticAim[];
const ILLUSION_AIMS = ['foeEngaged', 'foeHalfHp', 'foeMpLost'] as const satisfies readonly TacticAim[];
const LURE_AIMS = ['lureDepot', 'lureIntoReach'] as const satisfies readonly TacticAim[];

/** 책략(원본 id) → 대상 갈래 (A) · (B) · (C) — 표는 위 머리말. 화면은 이 차례로 종이를 포갠다 */
export const TACTIC_AIMS: Readonly<Record<string, readonly TacticAim[]>> = {
  'jeung-pok': SUPPORT_AIMS, 'seon-gong': SUPPORT_AIMS, 'ban-gam': SUPPORT_AIMS, 'hoe-bok': SUPPORT_AIMS, 'gyeol-gye': SUPPORT_AIMS,
  'dae-hoe-bok': ['bigHeal', 'hurtThree'],
  'gong-po': ILLUSION_AIMS, 'ham-jeong': ILLUSION_AIMS, 'gyeong-jik': ILLUSION_AIMS, 'chim-muk': ILLUSION_AIMS,
  'tal-jin': ILLUSION_AIMS, 'jil-byeong': ILLUSION_AIMS,
  'yu-in': LURE_AIMS, 'cho-seon': LURE_AIMS,
};

/** 책략마다 기본 갈래(줄에 `aim`이 없을 때) — 적지 않은 책략은 (A) */
const AIM_DEFAULT: Readonly<Record<string, TacticAim>> = {
  'hoe-bok': 'healNear', 'gyeol-gye': 'illusioned', 'chim-muk': 'foeMpLost', 'tal-jin': 'foeHalfHp', 'jil-byeong': 'foeHalfHp',
};

/** 이 책략의 기본 갈래 */
export function defaultAim(tactic: TacticId): TacticAim | undefined {
  return AIM_DEFAULT[tactic] ?? TACTIC_AIMS[tactic]?.[0];
}

/** 이 줄이 쓰는 갈래 — 고른 것이 그 책략의 갈래가 아니면 기본 */
export function ruleAim(rule: Pick<TacticRule, 'tactic' | 'aim'>): TacticAim | undefined {
  const list = TACTIC_AIMS[rule.tactic];
  if (!list) return undefined;
  return rule.aim && list.includes(rule.aim) ? rule.aim : defaultAim(rule.tactic);
}

// ── 고유기술의 조건 갈래 (2026-12-05 기획자) ──────────────────────
/**
 * 기술마다 (A) · (B) · (C) — 줄에 `aim`이 없으면 (A). 「이동+공격 범위」는 책략과 같은 위협 범위(`reaches`), 「[이동] ×n」은 **빈 판에서** 그 기물이
 * 몇 번 움직여 닿는가(`movesTo` — 다른 장수에 막히는 것은 안 본다), 「적 진영」은 화소연영이 불을 지르는 칸(`kingRowTiles` — 적 King의 줄 ±2),
 * 「고유기술을 쓴 장수」는 기술이 있고 남은 횟수가 0인 장수(차동풍이 되살리면 다시 안 쓴 것이다).
 * 판정은 참 · 거짓이거나 **겨눌 장수 목록**(비면 거짓) — 목록이면 그 차례대로 대상을 먼저 본다(`chooseRuleSkill`).
 */
type SkillAimFn = (s: BattleState, u: UnitState) => boolean | UnitState[];

const skillOfUnit = (u: UnitState) => skillById.get(combatantById.get(u.officer)?.uniqueSkill ?? '');
const usedSkill = (u: UnitState): boolean => !!skillOfUnit(u) && u.uniqueSkillUses <= 0;
const skillLeft = (u: UnitState): boolean => !!skillOfUnit(u) && u.uniqueSkillUses > 0 && !hasStatus(u, 'skillSealed');
const othersOf = (s: BattleState, u: UnitState): UnitState[] => alliesOf(s, u).filter((a) => a.id !== u.id);
const kingOf = (s: BattleState, side: Side): UnitState | undefined => aliveUnits(s).find((x) => x.side === side && x.piece === 'King');
const byHpLow = (list: UnitState[]): UnitState[] => [...list].sort((a, b) => a.hp - b.hp || a.id.localeCompare(b.id));
const engagedWith = (s: BattleState, a: UnitState, e: UnitState): boolean => reaches(s, a, e.pos) || reaches(s, e, a.pos);

/** 빈 판에서 `piece`가 `from` → `to`까지 몇 번 움직여야 닿나 — `max`번 안에 못 닿으면 `Infinity` */
function movesTo(s: BattleState, piece: PieceType, from: Vec2, to: Vec2, max: number): number {
  if (samePos(from, to)) return 0;
  const board = { size: s.boardSize, blocked: () => false };
  let frontier = [from];
  const seen = new Set([key(from)]);
  for (let n = 1; n <= max; n++) {
    const next: Vec2[] = [];
    for (const p of frontier) {
      for (const q of legalMoves(piece, p, board)) {
        if (samePos(q, to)) return n;
        if (!seen.has(key(q))) { seen.add(key(q)); next.push(q); }
      }
    }
    frontier = next;
  }
  return Infinity;
}
const depotWithin = (n: number): SkillAimFn => (s, u) => {
  const d = supplyDepotOf(s, other(u.side));
  return !!d && movesTo(s, u.piece, u.pos, d, n) <= n;
};

/** 화소연영이 불을 지르는 줄의 폭(적 King의 줄 ± 이만큼) — 데이터에서 읽는다 */
const CAMP_RADIUS = ((): number => {
  for (const e of (skillById.get('hwa-so-yeon-yeong')?.effects ?? []) as readonly Effect[]) {
    const t = 'target' in e ? (e.target as { kind?: string; radius?: number } | undefined) : undefined;
    if (t?.kind === 'enemyKingRows' && typeof t.radius === 'number') return t.radius;
  }
  return 2;
})();
const inCamp = (s: BattleState, u: UnitState): ((x: UnitState) => boolean) => {
  const tiles = kingRowTiles(s, u, CAMP_RADIUS);
  return (x) => tiles.some((p) => samePos(p, x.pos));
};

/** 지금 이 장수의 차례면 엔진에 묻고(성채 · King 지정), 윗순위의 SP 양보를 재는 중이면(차례가 아니라 물을 수 없다) 선다고 본다 */
const castable = (s: BattleState, u: UnitState, target?: UnitId): boolean =>
  s.activeUnit !== u.id || validate(s, controllingSide(s, u), { t: 'castUniqueSkill', ...(target ? { target } : {}) }).ok;

const TIER_OF = (u: UnitState): string => skillOfUnit(u)?.tier ?? '';
/** 영웅론 — 고유기술이 남은 적군을 그 등급 차례로(같은 등급은 비용이 비싼 쪽부터) */
const heroOrder = (order: string): SkillAimFn => (s, u) => {
  const rank = (x: UnitState): number => { const i = order.indexOf(TIER_OF(x)); return i < 0 ? order.length : i; };
  return [...enemiesOf(s, u).filter(skillLeft)]
    .sort((a, b) => rank(a) - rank(b) || (uniqueSkillCost(b) ?? 0) - (uniqueSkillCost(a) ?? 0) || a.id.localeCompare(b.id));
};
const usedAllies = (s: BattleState, u: UnitState): number => othersOf(s, u).filter(usedSkill).length;
const lv2Foes = (n: number): SkillAimFn => (s, u) => enemiesOf(s, u).filter((e) => e.level >= 2).length >= n;
const usedThenFoe = (ok: (used: number) => boolean): SkillAimFn => (s, u) =>
  ok(usedAllies(s, u)) && enemiesOf(s, u).some(skillLeft);

const SKILL_AIM_FNS: Readonly<Record<SkillAim, SkillAimFn>> = {
  allyEngaged: (s, u) => alliesOf(s, u).some((a) => enemiesOf(s, u).some((e) => engagedWith(s, a, e))),
  selfEngaged: (s, u) => enemiesOf(s, u).some((e) => engagedWith(s, u, e)),
  selfReach: (s, u) => enemiesOf(s, u).some((e) => reaches(s, u, e.pos)),
  enemyHalfHp: (s, u) => byHpLow(enemiesOf(s, u).filter(halfHp)),
  allyHalfHp: (s, u) => weakest(alliesOf(s, u).filter(halfHp)),
  selfHalfHp: (_s, u) => halfHp(u),
  selfLost2: (_s, u) => lost2(u),
  selfHp20: (_s, u) => u.hp * 5 <= u.maxHp,
  alliesLost3: (s, u) => alliesOf(s, u).filter(lost2).length >= 3,
  alliesHalf2: (s, u) => alliesOf(s, u).filter(halfHp).length >= 2,
  allyKingHalfHp: (s, u) => { const k = kingOf(s, u.side); return k && halfHp(k) ? [k] : false; },
  lastEnemy: (s, u) => { const e = enemiesOf(s, u); return e.length === 1 ? e : false; },
  twoLeftKingReach: (s, u) => {
    const e = enemiesOf(s, u);
    const k = kingOf(s, other(u.side));
    return e.length === 2 && !!k && e.some((x) => x.id !== k.id && reaches(s, x, k.pos));
  },
  depotClear: (s, u) => {
    const d = supplyDepotOf(s, other(u.side));
    return !!d && enemiesOf(s, u).filter((e) => chebyshev(e.pos, d) <= 2).length <= 1;
  },
  depotNear2: depotWithin(2),
  depotNear3: depotWithin(3),
  depotNear5: depotWithin(5),
  allyDepotNear3: (s, u) => {
    const d = supplyDepotOf(s, other(u.side));
    return !!d && alliesOf(s, u).some((a) => movesTo(s, a.piece, a.pos, d, 3) <= 3);
  },
  kingNear2: (s, u) => { const k = kingOf(s, other(u.side)); return !!k && movesTo(s, u.piece, u.pos, k.pos, 2) <= 2; },
  // 되살릴 것이 하나는 있어야 쓴다(모두 기술이 없거나 봉인뿐이면 차동풍이 할 일이 없다)
  alliesDone: (s, u) => {
    const others = othersOf(s, u);
    return others.some(usedSkill) && others.every((a) => !skillOfUnit(a) || a.uniqueSkillUses <= 0 || hasStatus(a, 'skillSealed'));
  },
  allyUsed2: (s, u) => usedAllies(s, u) >= 2,
  allyUsed1: (s, u) => usedAllies(s, u) === 1,
  adjacentBoth: (s, u) => othersOf(s, u).some((a) => near(a.pos, u.pos)) && enemiesOf(s, u).some((e) => near(e.pos, u.pos)),
  noAllyInCamp: (s, u) => !!kingOf(s, other(u.side)) && !alliesOf(s, u).some(inCamp(s, u)),
  foesInCamp3: (s, u) => enemiesOf(s, u).filter(inCamp(s, u)).length >= 3,
  kingOnDepot: (s, u) => {
    const k = kingOf(s, other(u.side));
    const d = supplyDepotOf(s, other(u.side));
    return !!k && !!d && samePos(k.pos, d);
  },
  kingTargetable: (s, u) => { const k = kingOf(s, other(u.side)); return k && castable(s, u, k.id) ? [k] : false; },
  // 내 다음 차례의 적군(WT가 가장 짧은 적 — 순서 예보와 같은 셈)이 지금 자리에서 나를 칠 수 있고, 그 한 방(결정타 포함)에 쓰러진다
  killNext: (s, u) => {
    const next = [...enemiesOf(s, u)].sort((a, b) => a.wt - b.wt || byTurnRank(a, b))[0];
    if (!next || !reaches(s, next, u.pos)) return false;
    const f = forecastAttack(s, next.id, u.id);
    return !!f && f.victim === u.id && f.lethal !== 'never';
  },
  lv2Foes4: lv2Foes(4),
  lv2Foes3: lv2Foes(3),
  lv2Foes2: lv2Foes(2),
  fortAllies: (s, u) => othersOf(s, u).filter((a) => near(a.pos, u.pos)).length >= 2 && castable(s, u),
  fortHalf: (s, u) => halfHp(u) && castable(s, u),
  fortKing: (s, u) => { const k = kingOf(s, other(u.side)); return !!k && near(k.pos, u.pos) && castable(s, u); },
  heroESAB: heroOrder('ESAB'),
  heroSEAB: heroOrder('SEAB'),
  heroSAEB: heroOrder('SAEB'),
  noneUsed: usedThenFoe((n) => n === 0),
  oneUsed: usedThenFoe((n) => n === 1),
  twoUsed: usedThenFoe((n) => n >= 2),
};

const REACH_FOE_LAST = ['allyEngaged', 'enemyHalfHp', 'lastEnemy'] as const satisfies readonly SkillAim[];
const SELF_LOST_DEPOT5 = ['selfEngaged', 'selfLost2', 'depotNear5'] as const satisfies readonly SkillAim[];
const REACH_FOE_DEPOT = ['allyEngaged', 'enemyHalfHp', 'allyDepotNear3'] as const satisfies readonly SkillAim[];

/** 고유기술(id) → 조건 갈래 (A) · (B) · (C) — 2026-12-05 기획자 표. 화면은 이 차례로 종이를 포갠다 */
export const SKILL_AIMS: Readonly<Record<string, readonly SkillAim[]>> = {
  'baek-bo-cheon-yang': REACH_FOE_LAST, 'gang-dong-ji-ho': REACH_FOE_LAST, 'so-pae-wang-jeon': REACH_FOE_LAST,
  'sin-gi-myo-san': REACH_FOE_LAST, 'sip-myeon-mae-bok': REACH_FOE_LAST,
  'baek-gi-geop-wi-yeong': ['depotClear', 'enemyHalfHp', 'lastEnemy'],
  'in-jung-yeo-po-ma-jung-jeok-to': ['depotClear', 'enemyHalfHp', 'lastEnemy'],
  'baek-ui-do-gang': ['selfEngaged', 'selfHalfHp', 'depotNear3'],
  'bal-si-dam-jeong': SELF_LOST_DEPOT5, 'byeon-hwa-mu-ssang': SELF_LOST_DEPOT5, 'byeong-gwi-sin-sok': SELF_LOST_DEPOT5,
  'gan-noe-do-ji': SELF_LOST_DEPOT5, 'go-yuk-ji-chaek': SELF_LOST_DEPOT5, 'gu-beol-jung-won': SELF_LOST_DEPOT5,
  'yong-ho-sang-bak': SELF_LOST_DEPOT5,
  'cha-dong-pung': ['alliesDone', 'allyUsed2', 'allyUsed1'],
  'dan-gi-do-gang': ['adjacentBoth', 'selfLost2', 'depotNear3'],
  'ga-hu-ji-chaek': REACH_FOE_DEPOT, 'yeon-hwan-gye': REACH_FOE_DEPOT, 'jang-pan-ha-roe': REACH_FOE_DEPOT, 'jang-ryo-ji-je': REACH_FOE_DEPOT,
  'gu-ho-tan-rang': ['allyEngaged', 'twoLeftKingReach', 'allyDepotNear3'],
  'hwa-so-yeon-yeong': ['noAllyInCamp', 'foesInCamp3', 'kingOnDepot'],
  'ji-gon-sang-jeung': ['alliesLost3', 'alliesHalf2', 'allyKingHalfHp'],
  'han-cheon-gam-u': ['alliesLost3', 'alliesHalf2', 'allyKingHalfHp'],
  'on-ju-cham-hwa-ung': ['selfReach', 'depotNear2', 'kingNear2'],
  'sam-go-cho-ryeo': ['selfReach', 'depotNear2', 'kingNear2'],
  'se-han-ji-song-baek': ['killNext', 'selfHp20', 'selfHalfHp'],
  'yu-eon-gye-chaek': ['killNext', 'selfHp20', 'selfHalfHp'],
  'sik-so-sa-beon': ['kingTargetable', 'enemyHalfHp', 'lastEnemy'],
  'sin-jae-jo-yeong-sim-jae-chok': ['lv2Foes4', 'lv2Foes3', 'lv2Foes2'],
  'su-seong-ji-ju': ['fortAllies', 'fortHalf', 'fortKing'],
  'yeong-ung-ron': ['heroESAB', 'heroSEAB', 'heroSAEB'],
  'yong-maeng-jeon-jin': ['selfEngaged', 'enemyHalfHp', 'depotNear2'], 'il-dang-baek': ['selfEngaged', 'enemyHalfHp', 'depotNear2'],
  'il-gyeok-pil-sal': ['selfEngaged', 'enemyHalfHp', 'depotNear2'], 'sin-sok': ['selfEngaged', 'enemyHalfHp', 'depotNear2'],
  'myeong-gyeong-ji-su': ['allyEngaged', 'allyHalfHp', 'lastEnemy'],
  'hwang-je-ong-rip': ['selfEngaged', 'selfHalfHp', 'depotNear5'],
  'bu-jeo-chu-sin': ['noneUsed', 'oneUsed', 'twoUsed'],
};

/** 이 장수의 고유기술 갈래 — 고유기술이 없으면 빈 목록 */
export const skillAimsOf = (officer: OfficerId): readonly SkillAim[] =>
  SKILL_AIMS[combatantById.get(officer)?.uniqueSkill ?? ''] ?? [];

/** 이 줄이 쓰는 갈래 — 고른 것이 그 기술의 갈래가 아니면 (A). 표에 없는 기술이면 `undefined`(조건 없이 쓴다) */
export function ruleSkillAim(rule: Pick<SkillRule, 'officer' | 'aim'>): SkillAim | undefined {
  const list = skillAimsOf(rule.officer);
  return rule.aim && list.includes(rule.aim) ? rule.aim : list[0];
}

/** 이 줄의 조건이 지금 서는가 — 거짓이면 `false`, 서면 `true` 또는 겨눌 장수 목록(비지 않은) */
function skillAimHolds(state: BattleState, unit: UnitState, rule: SkillRule): true | UnitState[] | false {
  const aim = ruleSkillAim(rule);
  if (!aim) return true;
  const r = SKILL_AIM_FNS[aim](state, unit);
  if (Array.isArray(r)) return r.length > 0 ? r : false;
  return r;
}

/** 장수 한 명이 수성전에서 쓰는 책략 수 — 1 · 2 · 3순위(2026-12-04 기획자 — 둘로 줄였다가 셋으로 되돌렸다). 그 장수에게 걸리는 줄의 앞 셋만 본다 */
export const MAX_TACTIC_SLOTS = 3;

/**
 * 책략 방침 — 이 장수의 줄(`caster`가 이 장수거나 「누구든지」 · 그 책략을 안다) 중 **앞 셋**(`MAX_TACTIC_SLOTS`)을 차례로 보고 대상이 서는 첫 줄의 의도.
 * 없으면 `undefined`. 이미 같은 상태가 걸린 대상 · 만HP에게 거는 회복 · 사거리 밖 · 확률 하한 아래는 건너뛴다.
 */
export function chooseRuleTactic(
  state: BattleState, unitId: UnitId, rules: readonly TacticRule[],
): { t: 'castTactic'; tactic: TacticId; target?: UnitId | Vec2 } | undefined {
  const unit = state.units[unitId]!;
  const side = controllingSide(state, unit);
  let rank = 0;
  for (const rule of rules) {
    if (rule.caster && rule.caster !== unit.officer) continue;
    const tactic = unit.tactics.find((t) => baseTactic(t) === rule.tactic);
    if (!tactic) continue;
    // 같은 책략이 여러 순위에 설 수 있다 — 갈래 · 확률을 달리해(「증폭 A > 증폭 B > 반감 A」, 2026-12-05 기획자)
    if (rank >= MAX_TACTIC_SLOTS) break;   // 1 · 2 · 3순위만
    rank++;
    const kind = ruleAim(rule);
    const aim = kind ? AIMS[kind](state, unit, tactic) : null;
    if (!aim) continue;

    const applied = statusesOf(tactic);
    const heal = healOnly(tactic);
    const ok = (target?: UnitId | Vec2): boolean =>
      validate(state, side, { t: 'castTactic', tactic, ...(target !== undefined ? { target } : {}) }).ok;
    const floor = rule.minChance ?? DEFAULT_MIN_CHANCE;
    const sure = (target?: UnitId): boolean => (illusionChance(state, unitId, tactic, target) ?? 0) >= floor;
    const intent = (target?: UnitId | Vec2) => ({ t: 'castTactic' as const, tactic, ...(target !== undefined ? { target } : {}) });

    if (aim === 'self') {
      if (ok() && sure()) return intent();
      continue;
    }
    for (const x of aim) {
      if ('id' in x) {
        if (applied.some((st) => hasStatus(x, st))) continue;
        if (heal && x.hp >= x.maxHp) continue;
        if (ok(x.id) && sure(x.id)) return intent(x.id);
      } else if (ok(x) && sure()) return intent(x);
    }
  }
  return undefined;
}

// ═══════════════════════════════════════════════════════════════
// 한 차례
// ═══════════════════════════════════════════════════════════════

/** 이 진영이 지키는 성채의 칸들 — 수성전의 성채(`fort.side`가 이 진영). 없으면 빈 목록 */
export function castleOf(state: BattleState, side: Side): Vec2[] {
  return state.terrain.filter((t) => t.fort?.side === side).map((t) => t.pos);
}

/** 한 차례 안의 수 하나를 둔 뒤 — 들여다보기만 한다(`takeTurn`의 `onStep`) */
export type TurnStep = (step: { state: BattleState; events: BattleEvent[] }) => void;

/** 방침이 실린 진영의 한 차례. 부르는 자리는 `takeTurn` 하나다 */
export function policyTurn(state: BattleState, onStep?: TurnStep): { state: BattleState; events: BattleEvent[] } {
  const unitId = state.activeUnit!;
  const side = controllingSide(state, state.units[unitId]!);
  const policy: DefensePolicy = state.policy![side]!;

  let s = state;
  const events: BattleEvent[] = [];
  const done = () => ({ state: s, events });
  const act = (intent: Intent): void => {
    const r = apply(s, side, intent);
    s = r.state;
    events.push(...r.events);
    onStep?.(r);
  };
  const strike = (only?: ReadonlySet<UnitId>): boolean => {
    const targets = pickTargets(s, unitId, only);
    if (targets.length === 0) return false;
    act({ t: 'attack', targets });
    return true;
  };
  const move = (to: Vec2): void => act({ t: 'move', to });
  const me = (): UnitState => s.units[unitId]!;

  // 1. 고유기술 방침
  const skill = chooseRuleSkill(s, unitId, policy.skills);
  if (skill && validate(s, side, skill).ok) act(skill);
  if (isOver(s) || !s.activeUnit) return done();   // 시전 지연이 걸린 기술은 그 자리에서 턴이 끝난다

  const theirDepot = supplyDepotOf(s, other(side));
  const theirKing = aliveUnits(s).find((u) => u.side !== side && u.piece === 'King');

  // 2. 지금 이길 수 있으면 이긴다
  if (theirDepot && legalMovesFor(s, unitId).some((p) => samePos(p, theirDepot))) {
    move(theirDepot);
    return done();
  }
  if (theirKing && theirKing.hp <= effectiveAt(me())) {
    const only = new Set([theirKing.id]);
    if (strike(only)) return done();
    const spot = findAttackingSpot(s, unitId, only);
    if (spot) {
      move(spot);
      if (strike(only)) return done();
    }
  }

  // 3. 행동 방침 — 칠 수 있으면 친다(2026-10-31 기획자 확정 — 책략보다 공격이 먼저)
  const stance = policy.stances[me().piece] ?? (me().piece === 'King' ? 'hold' : 'advance');
  /** 길이 있으면 가운데 줄을 넘기 전까지 그 길의 목표점으로 — 없으면(C) 목표 그대로라 예전 판과 한 수도 안 다르다 */
  const aim = (goal: Vec2): Vec2 => routeAim(s.boardSize, me().side, me().pos, stance, policy.routes?.[me().piece], goal);
  const closed = runStance(stance);
  if (closed || isOver(s) || !s.activeUnit) return done();

  // 4. 치지 않았다 — 책략 방침, 아니면 명상 · 턴 종료
  const c = chooseRuleTactic(s, unitId, policy.tactics);
  if (c) {
    act(c);
    return done();
  }
  if (validate(s, side, { t: 'meditate' }).ok) act({ t: 'meditate' });
  else act({ t: 'endTurn' });
  return done();

  /** 행동 방침 하나 — 차례가 닫혔으면(쳤으면) `true` */
  function runStance(st: DefenseStance): boolean {
    if (s.activeTurn!.moved) return strike();
    switch (st) {
      case 'hold': return hold();
      case 'occupy': return occupy();
      case 'advance': return advance();
      case 'assassinate': return assassinate();
      case 'escort': return escort();
    }
  }

  /** 수성 — 성 밖이면 성채 가운데로, 성 안에서는 나가지 않고 칠 수 있는 적만 친다 */
  function hold(): boolean {
    const castle = castleOf(s, me().side);
    if (castle.length === 0) return strike();   // 성이 없는 판 — 제자리에서 칠 수 있는 적만
    const inCastle = (p: Vec2): boolean => castle.some((c) => samePos(c, p));
    const center = castle[Math.floor(castle.length / 2)]!;
    if (!inCastle(me().pos)) {
      const step = stepToward(s, unitId, center, inCastle) ?? pathStep(s, unitId, inCastle);
      if (step) move(step);
      return strike();
    }
    if (strike()) return true;
    const spot = findAttackingSpot(s, unitId, undefined, inCastle);
    if (spot) {
      move(spot);
      return strike();
    }
    return false;
  }

  /** 점령 — 군량고로 간다. 막는 적은 치되 길이 열리면 무시하고 간다. 군량고 위의 적은 친다 */
  function occupy(): boolean {
    if (!theirDepot) return advance();
    // 여포 「인중여포」 · 감녕의 자유이동 — 군량고 둘레에는 못 내리므로 적 King 쪽으로(pptx 123쪽)
    if (hasStatus(me(), 'freeMove') && theirKing) return assassinate();
    const sitter = unitAt(s, theirDepot);
    if (sitter && sitter.side !== me().side) {
      const only = new Set([sitter.id]);
      if (strike(only)) return true;
      const spot = findAttackingSpot(s, unitId, only);
      if (spot) {
        move(spot);
        return strike(only) || strike();
      }
    }
    const step = stepToward(s, unitId, aim(theirDepot)) ?? pathStep(s, unitId, (p) => samePos(p, theirDepot));
    if (step) {
      move(step);
      return strike();
    }
    return fightThrough();
  }

  /** 진군 — 적 King을 향해 간다. 조우한 적은 쓰러뜨리며 간다 */
  function advance(): boolean {
    if (strike()) return true;
    const met = engagement(s, me().side).get(unitId);
    if (met) {
      const spot = findAttackingSpot(s, unitId, met);
      if (spot) {
        move(spot);
        return strike(met) || strike();
      }
    }
    if (!theirKing) return false;
    const step = stepToward(s, unitId, aim(theirKing.pos)) ?? pathStep(s, unitId, hitsAny(s, unitId, new Set([theirKing.id])));
    if (step) {
      move(step);
      return strike();
    }
    return false;
  }

  /** 암살 — 적 King을 향해 간다. 막는 적은 치되 길이 열리면 무시하고 가서 King을 1순위로 친다 */
  function assassinate(): boolean {
    if (!theirKing) return fightThrough();
    const only = new Set([theirKing.id]);
    if (strike(only)) return true;
    const spot = findAttackingSpot(s, unitId, only);
    if (spot) {
      move(spot);
      return strike(only) || strike();
    }
    const step = stepToward(s, unitId, aim(theirKing.pos)) ?? pathStep(s, unitId, hitsAny(s, unitId, only));
    if (step) {
      move(step);
      return strike(only) || strike();
    }
    return fightThrough();
  }

  /** 호위 — 아군 King 둘레 5×5 안에 머물며 그 안으로 다가오는 적을 친다 */
  function escort(): boolean {
    const king = aliveUnits(s).find((u) => u.side === me().side && u.piece === 'King');
    if (!king || king.id === unitId) return advance();
    const inArea = (p: Vec2): boolean => chebyshev(p, king.pos) <= ESCORT_RADIUS;
    const intruders = new Set(aliveUnits(s)
      .filter((e) => e.side !== me().side)
      .filter((e) => inArea(e.pos) || threatRangeFor(s, e.id).some((p) => samePos(p, king.pos)))
      .map((e) => e.id));
    if (intruders.size > 0) {
      if (strike(intruders)) return true;
      const spot = findAttackingSpot(s, unitId, intruders, inArea);
      if (spot) {
        move(spot);
        return strike(intruders) || strike();
      }
    }
    if (!inArea(me().pos)) {
      const step = stepToward(s, unitId, king.pos, inArea) ?? pathStep(s, unitId, inArea);
      if (step) move(step);
    }
    return strike();
  }

  /** 길이 막혔다 — 칠 수 있는 적을 친다(제자리, 아니면 이동해서) */
  function fightThrough(): boolean {
    if (strike()) return true;
    const spot = findAttackingSpot(s, unitId);
    if (spot) {
      move(spot);
      return strike();
    }
    return false;
  }
}
