/**
 * Effect DSL 실행기 (GDD §3.7)
 *
 * 책략 18종과 A/B/E급 공유 고유기술은 **데이터로 접힌다** — `tactics.json` /
 * `uniqueSkills.json`의 `effects` 배열이 곧 사양이고, 이 파일이 그 해석기다.
 * 데이터로 접히지 않는 서사형 S급 스킬만 `scriptId` 핸들러로 따로 뺀다.
 *
 * 새 효과를 추가할 때는 `Effect` 유니온에 항목을 더하고 여기 switch에 가지를 늘린다.
 * switch가 전수(exhaustive)라 빠뜨리면 타입 검사에서 걸린다.
 */

import { FEMALE_OFFICERS, combatantById, tacticById } from '@samchess/data';
import {
  FORMULA,
  type BattleEvent,
  type BattleState,
  type Effect,
  type TacticDef,
  type TacticId,
  type TargetSpec,
  type TerrainTile,
  type UnitId,
  type UnitState,
  type Vec2,
} from './types.ts';
import { heldOf } from './held.ts';
import { inBounds } from './pieces.ts';
import { BLOCKING_TERRAIN } from './types.ts';
import {
  DIRS_8, aliveUnits, byTurnRank, chebyshev, damageUnit, hasStatus, healUnit, isOver, officerStats, resolveAttack, samePos,
  supplyDepotOf, unitAt, unitsOf,
} from './state.ts';

/** 효과가 가리키는 대상. 단일 대상 지정형 효과만 채워 온다. */
export interface EffectContext {
  caster: UnitState;
  targetUnit?: UnitState;
  targetPos?: Vec2;
}

// ═══════════════════════════════════════════════════════════════
// 대상 해석
// ═══════════════════════════════════════════════════════════════

/** 효과 목록 중 실제로 조준이 필요한 첫 TargetSpec. 없으면 undefined. */
export function aimingSpec(effects: readonly Effect[]): TargetSpec | undefined {
  for (const e of effects) {
    if (!('target' in e)) continue;
    const k = e.target.kind;
    if (k === 'allyOne' || k === 'enemyOne' || k === 'tile') return e.target;
  }
  return undefined;
}

/**
 * MP 소모량 — 「명경지수」가 걸려 있으면 0 (GDD §4.4).
 *
 * 태평요술(시장 아이템)은 **깎는다** — 「MP 1은 0이 된다」라 하한이 0이다.
 * `def.mpCost`는 **태학 개량이 이미 반영된 값**이다(`tacticById`가 개량형까지
 * 함께 들고, 갈아 끼우는 자리는 `toRosterEntries()` 하나다) — 개량으로 오른
 * MP에서 깎는 것이 순서다.
 */
export function tacticMpCost(caster: UnitState, tactic: TacticId): number {
  const def = tacticById.get(tactic);
  if (!def) throw new Error(`알 수 없는 책략: ${tactic}`);
  if (hasStatus(caster, 'zeroMpCost') || hasStatus(caster, 'debateBoon') || hasStatus(caster, 'itemZeroMp')) return 0;   // 명경지수 · 설전 효과 · 태평요술
  return Math.max(0, def.mpCost - (heldOf(caster).tacticMpDiscount ?? 0));
}

/**
 * 클라이언트가 보낸 조준 정보(`Intent.target`)를 검증하고 실행 컨텍스트로 바꾼다.
 * 조준이 필요 없는 효과(자기 자신·전체 대상)는 target 없이 통과한다.
 */
/**
 * 중심에서 `radius`칸 안(체비셰프)의 **판 안쪽** 칸들. 중심이 맨 앞이다.
 *
 * 판 밖은 조용히 잘린다 — 구석에 선 손권도 그릴 수 있는 만큼만 짓는다.
 * 중심을 맨 앞에 두는 것은 말풍선이 「B3 일대」라고 한 곳을 부를 수 있게 하려는
 * 것이다(`ui/eventText.ts`가 이어진 지형 사건을 한 줄로 접는다).
 */
export function areaTiles(center: Vec2, radius: number, size: Readonly<Vec2>): Vec2[] {
  const out: Vec2[] = [];
  if (inBounds(center, size)) out.push({ ...center });
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (dx === 0 && dy === 0) continue;
      const pos = { x: center.x + dx, y: center.y + dy };
      if (inBounds(pos, size)) out.push(pos);
    }
  }
  return out;
}

/**
 * 군량고 칸인가 — 어느 진영 것이든. **군량고에는 지형을 만들 수 없다** (2026-10-20 기획자 확정, GDD §3.9).
 * 화계가 군량고를 계속 태우거나 그 위에 성채가 서는 것이 부자연스럽고, 판 위 군량고 그림(층 4)이 지형(층 3)을
 * 덮어 깔린 줄도 모르게 된다. 지우는 쪽(진화)은 막을 것이 없다 — 깔릴 수가 없으니까.
 */
function isSupplyDepot(state: BattleState, pos: Vec2): boolean {
  return (['P1', 'P2'] as const).some((side) => {
    const depot = supplyDepotOf(state, side);
    return depot !== null && samePos(depot, pos);
  });
}

export function resolveTacticTarget(
  state: BattleState,
  caster: UnitState,
  effects: readonly Effect[],
  target: Vec2 | UnitId | undefined,
): { ok: true; ctx: EffectContext } | { ok: false; reason: string } {
  /*
   * **조준이 아니라 선결 조건이다** — `selfArea`는 고를 것이 없어
   * `aimingSpec()`이 돌려주지 않는다. 그래서 그 아래 조준 분기에 얹으면
   * 「대상이 없다」로 빠져나가 **검사가 한 번도 안 돈다.** 여기서 따로 훑는다.
   *
   * 세 지형이 완전 배타라는 규약(2026-09-01)을 범위로 넓힌 것뿐이다 —
   * 1칸이던 시절 「이미 지형이 있다」로 막던 것이 9칸이 됐다.
   */
  for (const e of effects) {
    if (!('target' in e) || e.target.kind !== 'selfArea') continue;
    if (e.target.filter !== 'noTerrain') continue;
    const area = areaTiles(caster.pos, e.target.radius, state.boardSize);
    if (area.some((pos) => state.terrain.some((t) => samePos(t.pos, pos)))) return { ok: false, reason: '세울 자리에 이미 다른 지형이 있다' };
    // 손권 「수성지주」 — 군량고가 3×3 안에 들면 그 자리에서는 못 세운다(군량고 칸만 빼고 짓지 않는다 — 기획자)
    if (e.t === 'createTerrain' && area.some((pos) => isSupplyDepot(state, pos))) return { ok: false, reason: '군량고에는 지형을 세울 수 없다' };
  }

  // 아이템 한 대(청룡언월도 · 장팔사모) — 조준이 없는 대신 **닿는 적이 있어야** 쓴다(헛스윙으로 아이템을 날리지 않게)
  for (const e of effects) {
    if (e.t !== 'strike' || (e.target.kind !== 'enemiesInRadius' && e.target.kind !== 'enemiesInLines')) continue;
    if (resolveUnits(state, { caster }, e.target).length === 0) return { ok: false, reason: '닿는 적이 없다' };
  }

  const spec = aimingSpec(effects);
  if (!spec) return { ok: true, ctx: { caster } };

  if (spec.kind === 'tile') {
    if (!target || typeof target === 'string') return { ok: false, reason: '칸을 지정해야 한다' };
    if (!inBounds(target, state.boardSize)) return { ok: false, reason: '맵 밖이다' };
    if (spec.filter === 'empty' || spec.filter === 'noTerrain') {
      if (state.terrain.some((t) => samePos(t.pos, target))) return { ok: false, reason: '이미 지형이 있다' };
    }
    if (effects.some((e) => e.t === 'createTerrain') && isSupplyDepot(state, target)) {
      return { ok: false, reason: '군량고에는 지형을 만들 수 없다' };
    }
    if (spec.filter === 'empty') {
      if (unitAt(state, target)) return { ok: false, reason: '유닛이 서 있는 칸이다' };
    }
    return { ok: true, ctx: { caster, targetPos: { ...target } } };
  }

  if (!target || typeof target !== 'string') return { ok: false, reason: '대상을 지정해야 한다' };
  const unit = state.units[target];
  if (!unit?.alive) return { ok: false, reason: '살아있는 대상이 아니다' };

  if (spec.kind === 'allyOne') {
    if (unit.side !== caster.side) return { ok: false, reason: '아군만 대상으로 삼는다' };
    if (spec.notSelf && unit.id === caster.id) return { ok: false, reason: '자기 자신은 대상으로 삼을 수 없다' };
    if (spec.female && !FEMALE_OFFICERS.has(unit.officer)) return { ok: false, reason: '여자 장수만 대상으로 삼는다' };
  } else {
    if (unit.side === caster.side) return { ok: false, reason: '적군만 대상으로 삼는다' };
    if (hasStatus(unit, 'untargetable')) return { ok: false, reason: '대상으로 삼을 수 없다' };
    // 조조 「영웅론」 — 봉인이 뜻을 갖는 적만 (`TargetSpec`의 `requires` 주석)
    if (spec.kind === 'enemyOne' && spec.requires === 'uniqueSkillLeft' && !uniqueSkillLeft(unit)) {
      return { ok: false, reason: '고유기술이 남은 적만 대상으로 삼는다' };
    }
    // 곽가 「유언계책」 — 군주 · 이미 표식 · 소패왕전에 묶인 적은 안 된다 (`TargetSpec`의 `requires` 주석)
    if (spec.kind === 'enemyOne' && spec.requires === 'deathMarkable') {
      if (unit.piece === 'King') return { ok: false, reason: '적 군주는 대상으로 삼을 수 없다' };
      if (unit.statuses.some((s) => s.status === 'deathMark' && s.sourceUnit === caster.id)) {
        return { ok: false, reason: '이미 표식을 남긴 적이다' };
      }
      if (hasStatus(unit, 'mustTarget')) return { ok: false, reason: '일기토 중인 적은 대상으로 삼을 수 없다' };
    }
  }
  /*
   * **거리는 아군·적군 양쪽에 똑같이 건다** (2026-09-23에 고쳤다).
   *
   * 예전에는 `allyOne` 가지 **안에서만** 쟀다 — 그때는 `withinRadius`를 쓰는
   * 것이 아군 대상 책략뿐이라 아무 일도 없었지만, 폭약(「8방향 내 적군 1명」)이
   * 들어오면서 **판 반대편의 적까지 닿는** 자리가 됐다. 데이터는 반경을 적어
   * 두었고 화면은 그 설명을 그대로 띄우는데 엔진만 안 보는, 조용히 어긋나는
   * 꼴이다 — 갈래 밖으로 빼서 둘이 같은 규약을 쓰게 했다.
   */
  const radius = spec.kind === 'allyOne' || spec.kind === 'enemyOne' ? spec.withinRadius : undefined;
  if (radius !== undefined && chebyshev(caster.pos, unit.pos) > radius) {
    return { ok: false, reason: `${radius}칸 이내여야 한다` };
  }
  // 줄 위의 칸만(유성추 — 8방향 두 칸). 사이의 유닛은 안 막는다
  const lines = spec.kind === 'enemyOne' ? spec.lines : undefined;
  if (lines) {
    const dx = Math.abs(unit.pos.x - caster.pos.x);
    const dy = Math.abs(unit.pos.y - caster.pos.y);
    const onLine = lines.dirs === 4 ? dx === 0 || dy === 0 : dx === 0 || dy === 0 || dx === dy;
    if (!onLine || Math.max(dx, dy) > lines.length || (dx === 0 && dy === 0)) {
      return { ok: false, reason: `${lines.dirs}방향 ${lines.length}칸 이내여야 한다` };
    }
    if (lines.blocked) {
      const step = { x: Math.sign(unit.pos.x - caster.pos.x), y: Math.sign(unit.pos.y - caster.pos.y) };
      for (let k = 1; k < Math.max(dx, dy); k++) {
        const p = { x: caster.pos.x + step.x * k, y: caster.pos.y + step.y * k };
        if (unitAt(state, p) || state.terrain.some((t) => BLOCKING_TERRAIN.has(t.terrain) && samePos(t.pos, p))) return { ok: false, reason: '앞이 막혀 있다' };
      }
    }
  }
  return { ok: true, ctx: { caster, targetUnit: unit } };
}

/**
 * 이 유닛이 **앞으로 고유기술을 낼 수 있는가** — 사용 횟수가 남았거나 지금 시전 중이고,
 * 아직 봉인되지 않았다. 조조 「영웅론」의 조준 조건이다(2026-09-25).
 *
 * 시전 중(`casting`)은 사용 횟수가 이미 0이어도 **남은 것으로 센다** — 발동 직전에
 * 끊는 것이 이 기술이 여는 카운터의 절반이다.
 */
export function uniqueSkillLeft(unit: UnitState): boolean {
  if (isSkillSealed(unit)) return false;
  return unit.uniqueSkillUses > 0 || unit.casting !== undefined;
}

/** 조조 「영웅론」에 봉인됐는가 — 화면(카드·살펴보기·판 배지)이 같은 물음을 여기서 한다 */
export function isSkillSealed(unit: UnitState): boolean {
  return hasStatus(unit, 'skillSealed');
}

/**
 * 육손 「화소연영」의 불 자리 — 적 King이 선 줄 ± radius줄의 가로 전체(판 밖 줄은 잘린다).
 * 성지 · 성채 · 수계 칸은 뺀다(불이 못 덮는다). 화계 칸 · 군량고는 남긴다. 적 King이 없으면 빈 목록.
 */
export function kingRowTiles(state: BattleState, caster: UnitState, radius: number): Vec2[] {
  const king = aliveUnits(state).find((u) => u.side !== caster.side && u.piece === 'King');
  if (!king) return [];
  const out: Vec2[] = [];
  for (let y = king.pos.y - radius; y <= king.pos.y + radius; y++) {
    for (let x = 0; x < state.boardSize.x; x++) {
      const pos = { x, y };
      if (!inBounds(pos, state.boardSize)) continue;
      const here = state.terrain.find((t) => samePos(t.pos, pos));
      if (here && here.terrain !== 'fire') continue;
      out.push(pos);
    }
  }
  return out;
}

function resolveUnits(state: BattleState, ctx: EffectContext, spec: TargetSpec): UnitState[] {
  const { caster } = ctx;
  switch (spec.kind) {
    case 'self':
      return [caster];
    case 'allyOne':
    case 'enemyOne':
      return ctx.targetUnit ? [ctx.targetUnit] : [];
    case 'allAllies':
      return unitsOf(state, caster.side).filter((u) => u.alive);
    case 'allEnemies':
      return aliveUnits(state).filter((u) => u.side !== caster.side);
    case 'alliesInRadius':
      return unitsOf(state, caster.side)
        .filter((u) => u.alive)
        .filter((u) => (spec.includeSelf || u.id !== caster.id) && chebyshev(caster.pos, u.pos) <= spec.radius);
    case 'nextEnemiesInTurnOrder':
      return aliveUnits(state)
        .filter((u) => u.side !== caster.side)
        .sort((a, b) => a.wt - b.wt || byTurnRank(a, b))
        .slice(0, spec.count);
    case 'tile':
      // 지형 효과는 칸을 직접 쓴다. 굳이 유닛을 뽑아야 하면 그 칸에 선 유닛.
      return ctx.targetPos ? [unitAt(state, ctx.targetPos)].filter((u): u is UnitState => !!u) : [];
    case 'enemyKingRows':
      // 그 칸들에 선 장수 전원 — 아군 · 적군을 가리지 않는다(불은 누구든 태운다)
      return kingRowTiles(state, caster, spec.radius)
        .map((pos) => unitAt(state, pos))
        .filter((u): u is UnitState => !!u?.alive);
    case 'enemiesInRadius':
    case 'enemiesInLines':
      return strikeArea(state, caster, spec)
        .map((pos) => unitAt(state, pos))
        .filter((u): u is UnitState => !!u?.alive && u.side !== caster.side)
        // 정산 순서는 WT 오름차순 — 「장료지제」와 같다(동시 사망의 승패가 여기서 갈린다)
        .sort((a, b) => a.wt - b.wt || byTurnRank(a, b));
    case 'selfArea':
      // 'tile'과 같은 규약 — 범위 안 칸에 선 유닛들. 지금은 아무도 안 쓴다
      // (성채는 칸에만 걸린다). switch가 전수라 자리는 비워 둘 수 없다.
      return areaTiles(ctx.caster.pos, spec.radius, state.boardSize)
        .map((pos) => unitAt(state, pos))
        .filter((u): u is UnitState => !!u);
  }
}

/**
 * 아이템 한 대가 닿는 칸 (2026-11-28) — 청룡언월도(주변 `radius`칸) · 장팔사모(4방향 `length`칸 줄). 판 밖은 잘린다.
 * 장팔사모는 줄 앞의 유닛을 **지나서** 닿는다(창이 꿰뚫는다). 화면이 범위를 그릴 때도 이것을 부른다.
 */
export function strikeArea(
  state: Pick<BattleState, 'boardSize'>, caster: UnitState,
  spec: Extract<TargetSpec, { kind: 'enemiesInRadius' | 'enemiesInLines' }>,
): Vec2[] {
  if (spec.kind === 'enemiesInRadius') return areaTiles(caster.pos, spec.radius, state.boardSize).slice(1);
  const out: Vec2[] = [];
  for (const d of DIRS_8.slice(0, spec.dirs)) {
    for (let k = 1; k <= spec.length; k++) {
      const p = { x: caster.pos.x + d.x * k, y: caster.pos.y + d.y * k };
      if (inBounds(p, state.boardSize)) out.push(p);
    }
  }
  return out;
}

/**
 * 개산대부 — 맞은 적을 시전자 반대쪽으로 한 칸 민다. 판 밖 · 다른 유닛 · 막힌 지형(수계 · 바위) · 군량고면 못 민다
 * (군량고는 밀려 들어간 적이 점령해 버리지 않게). 밀었으면 `true`.
 */
function pushAway(state: BattleState, caster: UnitState, target: UnitState, events: BattleEvent[]): boolean {
  const to = { x: target.pos.x + Math.sign(target.pos.x - caster.pos.x), y: target.pos.y + Math.sign(target.pos.y - caster.pos.y) };
  if (!inBounds(to, state.boardSize) || unitAt(state, to)) return false;
  if (state.terrain.some((t) => BLOCKING_TERRAIN.has(t.terrain) && samePos(t.pos, to))) return false;
  if (isSupplyDepot(state, to)) return false;
  const from = { ...target.pos };
  target.pos = to;
  events.push({ e: 'moved', unit: target.id, from, to: { ...to }, pushed: true });
  return true;
}

function tilesOf(state: BattleState, ctx: EffectContext, spec: TargetSpec): Vec2[] {
  if (spec.kind === 'selfArea') return areaTiles(ctx.caster.pos, spec.radius, state.boardSize);
  if (spec.kind === 'enemyKingRows') return kingRowTiles(state, ctx.caster, spec.radius);
  if (spec.kind === 'tile') return ctx.targetPos ? [ctx.targetPos] : [];
  return ctx.targetUnit ? [ctx.targetUnit.pos] : [ctx.caster.pos];
}

// ═══════════════════════════════════════════════════════════════
// 실행
// ═══════════════════════════════════════════════════════════════

/** 이유 문자열은 `skill:{id}` · `tactic:{id}` · `item:{id}` 꼴이다 (`battle.ts`) — 링 색의 출처 표시용 */
const fromSkill = (reason: string): boolean => reason.startsWith('skill:');

/** HP 비율 효과는 내림 (데미지 규약과 동일, GDD §3.5) */
const portion = (maxHp: number, pct: number | undefined): number => (pct ? Math.floor(maxHp * pct) : 0);

export function applyEffects(
  state: BattleState,
  ctx: EffectContext,
  effects: readonly Effect[],
  reason: string,
  events: BattleEvent[],
): void {
  for (const effect of effects) {
    if (isOver(state)) return;
    applyEffect(state, ctx, effect, reason, events);
  }
}

function applyEffect(
  state: BattleState,
  ctx: EffectContext,
  effect: Effect,
  reason: string,
  events: BattleEvent[],
): void {
  switch (effect.t) {
    case 'applyStatus': {
      for (const u of resolveUnits(state, ctx, effect.target)) {
        // 같은 상태를 다시 걸면 갱신한다 (중첩하지 않는다)
        const existing = u.statuses.findIndex((s) => s.status === effect.status);
        if (existing >= 0) u.statuses.splice(existing, 1);

        const expiresAt = effect.duration === undefined ? undefined : state.time + effect.duration;
        u.statuses.push({
          status: effect.status,
          ...(expiresAt !== undefined ? { expiresAt } : {}),
          ...(effect.magnitude !== undefined ? { magnitude: effect.magnitude } : {}),
          ...(effect.magnitudePct !== undefined ? { magnitudePct: effect.magnitudePct } : {}),
          ...(effect.cleansable !== undefined ? { cleansable: effect.cleansable } : {}),
          ...(effect.charges !== undefined ? { charges: effect.charges } : {}),
          ...(effect.period !== undefined ? { period: effect.period, lastTickedAt: state.time } : {}),
          sourceUnit: ctx.caster.id,
          ...(fromSkill(reason) ? { origin: 'skill' as const } : {}),
        });
        events.push({
          e: 'statusApplied',
          unit: u.id,
          status: effect.status,
          ...(expiresAt !== undefined ? { expiresAt } : {}),
        });
      }
      return;
    }

    case 'removeStatus': {
      for (const u of resolveUnits(state, ctx, effect.target)) {
        for (let i = u.statuses.length - 1; i >= 0; i--) {
          const st = u.statuses[i]!;
          if (st.status !== effect.status) continue;
          // S급이 건 도트(식소사번·화소연영)는 「결계」로 지워지지 않는다 (2026-07-31 확정)
          if (st.cleansable === false) continue;
          u.statuses.splice(i, 1);
          events.push({ e: 'statusExpired', unit: u.id, status: effect.status });
        }
      }
      return;
    }

    case 'damage': {
      for (const u of resolveUnits(state, ctx, effect.target)) {
        damageUnit(state, u, (effect.flat ?? 0) + portion(u.maxHp, effect.pctMaxHp), reason, events);
        if (isOver(state)) return;
      }
      return;
    }

    case 'heal': {
      for (const u of resolveUnits(state, ctx, effect.target)) {
        healUnit(state, u, (effect.flat ?? 0) + portion(u.maxHp, effect.pctMaxHp), reason, events);
      }
      return;
    }

    case 'modifyWt': {
      for (const u of resolveUnits(state, ctx, effect.target)) {
        if (effect.turns !== undefined) {
          // 지속형 — 지금 WT는 그대로 두고, 앞으로 N번의 턴 종료 시 기준값에 더해진다.
          // 「병귀신속」이 시전한 턴에 바로 또 차례가 오지 않게 하는 규약 (GDD §12).
          (u.wtModifiers ??= []).push({ delta: effect.delta, turnsLeft: effect.turns });
        } else {
          u.wt = Math.max(0, u.wt + effect.delta);
          events.push({ e: 'wtChanged', unit: u.id, to: u.wt, reason });
        }
      }
      return;
    }

    case 'setMp': {
      for (const u of resolveUnits(state, ctx, effect.target)) {
        const next = Math.max(0, Math.min(effect.value, u.maxMp));
        if (next === u.mp) continue;
        const delta = next - u.mp;
        u.mp = next;
        events.push({ e: 'mpChanged', unit: u.id, delta, reason });
      }
      return;
    }

    case 'modifySp': {
      const side = effect.side === 'self' ? ctx.caster.side : (ctx.caster.side === 'P1' ? 'P2' : 'P1');
      const next = Math.max(0, Math.min(state.sp[side] + effect.delta, state.spCap[side]));
      if (next === state.sp[side]) return;
      state.sp[side] = next;
      events.push({ e: 'spChanged', side, to: next });
      return;
    }

    case 'createTerrain': {
      // 범위로 까는 것만 조각 정보를 남긴다 — 중심이 곧 시전자가 선 칸이다.
      // 판정에는 안 쓰이고 화면이 성채의 어느 조각을 그릴지 정하는 데만 쓴다
      // (`TerrainTile.fort` 주석).
      const center = effect.target.kind === 'selfArea' ? ctx.caster.pos : undefined;
      for (const pos of tilesOf(state, ctx, effect.target)) {
        const i = state.terrain.findIndex((t) => samePos(t.pos, pos));
        if (i >= 0) state.terrain.splice(i, 1);
        const tile: TerrainTile = { pos: { ...pos }, terrain: effect.terrain, lastTickedAt: state.time };
        if (effect.duration !== undefined) tile.expiresAt = state.time + effect.duration;
        if (center) tile.fort = { side: ctx.caster.side, dx: pos.x - center.x, dy: pos.y - center.y };
        state.terrain.push(tile);
        events.push({ e: 'terrainChanged', pos: { ...pos }, terrain: effect.terrain });
      }
      return;
    }

    case 'removeTerrain': {
      for (const pos of tilesOf(state, ctx, effect.target)) {
        const i = state.terrain.findIndex((t) => samePos(t.pos, pos) && t.terrain === effect.terrain);
        if (i < 0) continue;
        state.terrain.splice(i, 1);
        events.push({ e: 'terrainChanged', pos: { ...pos }, terrain: null });
      }
      return;
    }

    case 'controlEnemy': {
      for (const u of resolveUnits(state, ctx, effect.target)) {
        // 「삼고초려」로 걸린 영구 조종(uses === null)은 덮어쓰지 않는다.
        // 덮어쓰면 MP 3짜리 「초선」이 한 턴 뒤 풀리면서 SP 6짜리 영구 조종까지 날려버린다.
        if (u.control?.uses === null) continue;
        u.control = {
          by: ctx.caster.id, mode: effect.mode, uses: effect.uses,
          ...(effect.duration !== undefined ? { until: state.time + effect.duration } : {}),
          ...(fromSkill(reason) ? { origin: 'skill' as const } : {}),
        };
        events.push({ e: 'controlChanged', unit: u.id, by: ctx.caster.id, mode: effect.mode });
      }
      return;
    }

    case 'multiplyMaxHp': {
      for (const u of resolveUnits(state, ctx, effect.target)) {
        u.maxHp = Math.floor(u.maxHp * effect.factor);
        if (effect.fill) u.hp = u.maxHp;                  // 방덕 「세한지송백」 — 깎였을수록 많이 찬다
      }
      return;
    }

    case 'grantUniqueSkillUses': {
      for (const u of resolveUnits(state, ctx, effect.target)) u.uniqueSkillUses += effect.count;
      return;
    }

    case 'cancelCasting': {
      for (const u of resolveUnits(state, ctx, effect.target)) {
        if (!u.casting) continue;
        events.push({ e: 'uniqueSkillFizzled', unit: u.id, skill: u.casting, cause: 'sealed' });
        delete u.casting;
      }
      return;
    }

    case 'strike': {
      for (const t of resolveUnits(state, ctx, effect.target)) {
        if (isOver(state) || !t.alive || !ctx.caster.alive) break;
        resolveAttack(state, ctx.caster, t, events, false, effect.critical === true);
        if (!effect.knockback || !t.alive || isOver(state)) continue;
        if (!pushAway(state, ctx.caster, t, events)) damageUnit(state, t, effect.knockback.blockedDamage, reason, events);
      }
      return;
    }

    case 'attackAllEnemiesOnce': {
      // 장료 「장료지제」 — 지금 즉시 전 적군을 한 번씩. 사거리는 무시한다.
      // 정산 순서는 WT 오름차순으로 고정한다 — 동시 사망의 승패가 여기서 갈린다 (GDD §3.9).
      // 「백의도강」(공격 대상 불가)은 **지정해서 겨누는 것만** 막으므로 여기서는 걸러내지 않는다 (§12 A2).
      const targets = aliveUnits(state)
        .filter((u) => u.side !== ctx.caster.side)
        .sort((a, b) => a.wt - b.wt || byTurnRank(a, b));
      for (const t of targets) {
        if (isOver(state) || !t.alive) break;
        resolveAttack(state, ctx.caster, t, events);
      }
      return;
    }
  }
}

/**
 * 환술 성공 판정 (GDD §3.5, §3.7).
 *
 * - 「결계」(illusionImmune)가 걸린 대상에게는 **무조건 실패**한다. 판정도 하지 않는다.
 * - 가후 「좌도방술」(illusionAlways)이면 **무조건 성공**한다.
 * - 그 외에는 `20 + 시전자 지력 − 대상 지력`으로 판정한다.
 *
 * 실패해도 MP는 소모된다 — 호출부가 책임진다.
 */
/**
 * **설전 효과**(`debateBoon`, 2026-11-23) — 책략이 갈래(지형 · 지원 · 환술)를 가리지 않고 반드시 걸린다. 판정(`castTactic`)은 이때
 * **굴리지 않는다**(`rngCursor`가 안 밀린다). 「결계」를 두른 상대에게 거는 환술만은 막힌다 — `illusionSucceeds`가 결계를 먼저 본다.
 * 표시(`illusionChance`)와 판정이 이것 하나를 본다.
 */
export const tacticSure = (caster: UnitState): boolean => hasStatus(caster, 'debateBoon');

export function illusionSucceeds(
  rollFn: (rate: number) => boolean,
  casterIntellect: number,
  target: UnitState | undefined,
  targetIntellect: number,
  casterAlwaysHits: boolean,
): boolean {
  if (target && hasStatus(target, 'illusionImmune')) return false;
  if (casterAlwaysHits) return true;
  return rollFn(FORMULA.illusionRate(casterIntellect, targetIntellect));
}

/**
 * 「칸에 거는 책략인가」 — 화계·진화가 그렇다 (2026-09-03).
 *
 * 지원책이지만 겨눌 상대가 없어 발동 공식이 다르다(`FORMULA.terrainRate`).
 * **표를 따로 안 적고 효과에서 파생시킨다** — 효과가 **전부** 칸(`kind: 'tile'`)을
 * 겨누면 지형 책략이다. 지형 책략이 늘거나 줄어도 데이터만 고치면 따라온다.
 * (손권 「수성지주」처럼 칸을 만드는 **고유기술**은 책략이 아니라 여기 안 온다.)
 */
export function isTerrainTactic(def: Pick<TacticDef, 'effects'> | { effects: readonly unknown[] }): boolean {
  // `Effect` 중에는 `target`이 아예 없는 것도 있다(`modifySp` 등) — 그런 효과가
  // 섞이면 지형 책략이 아니다.
  const effects = def.effects as readonly { target?: TargetSpec }[];
  return effects.length > 0 && effects.every((e) => e.target?.kind === 'tile');
}

/**
 * 지원책 성공 판정 (2026-08-31 확정 — 이전엔 무조건 성공이었다).
 *
 * 환술과 달리 저항 상태(결계·좌도방술)를 보지 않는다 — 그건 「적이 내 환술에 걸리는가」
 * 이고 이건 「내가 아군에게 거는 지원이 손발이 맞는가」라 서로 다른 개념이다.
 *
 * 실패해도 MP는 소모된다 — 환술과 같은 규약을 따른다 (호출부가 책임진다).
 */
export function supportSucceeds(
  rollFn: (rate: number) => boolean,
  casterIntellect: number,
  targetIntellect: number,
): boolean {
  return rollFn(FORMULA.supportRate(casterIntellect, targetIntellect));
}

/**
 * 지형 책략(화계·진화) 성공 판정 (2026-09-03 확정 — 이전엔 `지력 × 2`였다).
 *
 * 겨눌 상대가 없어 인자가 시전자 지력 **하나**뿐이다. 저항 상태(결계·좌도방술)도
 * 보지 않는다 — 거는 대상이 유닛이 아니라 칸이라 저항할 사람이 없다.
 * 실패해도 MP는 소모된다(지원책·환술과 같은 규약).
 */
export function terrainSucceeds(
  rollFn: (rate: number) => boolean,
  casterIntellect: number,
): boolean {
  return rollFn(FORMULA.terrainRate(casterIntellect));
}

/**
 * **화면에 보여줄** 책략 발동 확률 %. 판정이 아니라 표시용이다.
 *
 * 시전 확인 창이 「이 책략이 몇 %로 걸리는가」를 적으려면 필요하다. 화면이 공식을
 * 다시 적으면 바뀌었을 때 조용히 어긋나므로 여기서 낸다 — 실제 판정(`illusionSucceeds`·
 * `supportSucceeds`)과 **같은 상수·같은 예외**를 쓴다.
 *
 * 갈래는 **셋**이고 `battle.ts`의 `castTactic`과 반드시 같은 갈래를 타야 한다 —
 * 지형(`isTerrainTactic`, 칸에 건다) · 지원(`school: 'support'`) · 환술
 * (`school: 'illusion'`). 지형을 **지원보다 먼저** 본다(지형 책략도 계열은
 * 지원이라 순서를 뒤집으면 지형이 영영 안 걸린다).
 *
 * 지원책인데 아군을 특정해 조준하지 않는 경우(자기 자신 함축형)는 대상 지력을
 * 시전자 자신의 것으로 둔다 — 그래야 `FORMULA.supportRate`가 자연히
 * `2 × 본인 지력`을 낸다. 예전에는 **화계 같은 지형형도 여기로 흘러** 같은
 * `2 × 지력`을 받았는데, 2026-09-03에 지형이 제 공식을 갖게 되면서 갈라졌다.
 */
export function illusionChance(
  state: BattleState,
  casterId: UnitId,
  tactic: TacticId,
  targetId: UnitId | undefined,
): number | null {
  const def = tacticById.get(tactic);
  const caster = state.units[casterId];
  if (!def || !caster) return null;

  const casterIntellect = officerStats(caster).intellect;
  const target = targetId ? state.units[targetId] : undefined;

  // 우선 — 시전자의 보정은 **더하고**, 대상이 든 것은 **뺀다**(「환술 저항」).
  // 지형 책략은 대상이 없어 시전자 몫만 걸린다.
  const bonus = (heldOf(caster).tacticChanceBonus ?? 0)
    - (target ? heldOf(target).tacticChanceBonus ?? 0 : 0);
  const withBonus = (rate: number): number => Math.max(0, Math.min(100, rate + bonus));
  const sure = tacticSure(caster);

  if (isTerrainTactic(def)) return sure ? 100 : withBonus(FORMULA.terrainRate(casterIntellect));

  if (def.school === 'support') {
    if (sure) return 100;
    return withBonus(FORMULA.supportRate(
      casterIntellect,
      target ? officerStats(target).intellect : casterIntellect,
    ));
  }

  // **무조건인 둘은 보정을 안 탄다** — 0과 100은 「반드시」라는 뜻이고,
  // 거기에 ±10을 얹으면 그 뜻이 깨진다
  if (target && hasStatus(target, 'illusionImmune')) return 0;      // 「결계」 — 무조건 실패
  if (hasStatus(caster, 'illusionAlways') || sure) return 100;      // 「좌도방술」 · 설전 효과 — 무조건 성공
  return withBonus(
    FORMULA.illusionRate(casterIntellect, target ? officerStats(target).intellect : 0),
  );
}
