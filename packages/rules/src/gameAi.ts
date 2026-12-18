/**
 * 게임용 AI — 방어형 · 공격형 · 도적 (2026-12-18 기획자)
 *
 * 기본 AI(`ai.ts`의 `takeTurn`)는 **밸런스 측정용 기준 AI**로 그대로 남는다(`balance:*` · 자동 대전 · 튜토리얼 · 옛 판).
 * 이 파일은 사람과 두는 판에만 선다 — 판에 `BattleState.ai`가 실린 진영의 차례를 `takeTurn`이 넘긴다.
 *
 * | 판 | 성향 | 싣는 자리 |
 * |---|---|---|
 * | AI 대전(야전) · AI 단계전 | 방어형 · 공격형 반반, 판의 시드로(`gameAiStyleFor`) | `AiBattleState.aiStyle` → `ReplayInput.aiStyle` |
 * | 공성전 — 방침을 안 건드린 수비군 | 같다 | `DefensePolicy.auto` → `openReplay`가 시드로 |
 * | 도적떼 방어전의 도적 | 도적(`raid`) | `raidBattleConfig`의 `ai` |
 *
 * 한 차례의 걸음:
 *   0. 일기토 · 설전 — 기본 AI와 같다(`chooseChallenge`)
 *   1. 고유기술 — 아래 「고유기술」
 *   2. 지금 이길 수 있으면 이긴다 — 적 군량고에 닿거나 적 King을 이번 공격으로 쓰러뜨린다(King도)
 *   3. 성향의 걸음 — 아래 「방어형」 · 「공격형」 · 「도적」
 *   4. 치지 않았으면 책략 — 아래 「책략」. 없으면 명상, 그것도 안 되면 턴 종료
 *
 * ## 방어형 — 승리나 무승부를 노린다
 * - **King**: 제 자리(야전은 아군 군량고, 공성전은 성채 가운데)로 가서 끝까지 지킨다. 유인 · 초선에 끌려 나가면 다시 돌아간다.
 *   그 자리에서 칠 수 있는 적만 친다.
 * - **나머지**: 우리 기물이 적보다 `PUSH_LEAD`(2)개 이상 많아지기 전까지 King을 지킨다 —
 *   - 적이 King 둘레 7×7(`GUARD_ALERT`)에 없으면 King 둘레 5×5(`GUARD_HOME`) 안에 머문다(그 안에서 칠 수 있는 적만 친다)
 *   - 들어오면 9×9(`GUARD_FIELD`) 안을 써서 **같은 침입자 하나**(King에 가장 가까운 적)를 다 함께 노린다 — 「다구리」.
 *     칠 수 있으면 치고, 못 치면 다음 차례에 칠 수 있는 자리를 먼저 차지한다. 덜 노려지는 자리를 고른다.
 *   - 7×7에서 나가면 다시 5×5로
 *   - 앞서면(차례마다 다시 센다 — 뒤지면 다시 지킨다): 적 군량고 둘레 3×3에 적이 있으면 적 King으로, 없으면 적 군량고로 돌진한다.
 *     이동을 마친 자리에서 칠 수 있으면 치고, 다음 차례에는 다시 목표로 간다. 길이 막혔으면 마주친 적을 친다.
 *
 * ## 공격형 — 승리를 노린다
 * - **King**: 방어형과 같다(제 자리를 지킨다).
 * - **선두**: Pawn → Queen → Rock → Bishop → Knight 중 살아 있는 첫 장수. 적 군량고로 돌진한다(돌진은 방어형의 앞섰을 때와 같은 걸음).
 * - **나머지**: 선두 둘레 5×5 안, **선두보다 앞 줄**에 서며 함께 내려간다. 그 자리에서 칠 수 있는 적을 친다.
 *
 * ## 도적 — 성채도 군량고도 없다
 * - **King**: 파수꾼 King으로 돌진한다.
 * - **나머지**: 도적 King 둘레 5×5 안, King보다 앞 줄에 서며 함께 내려간다(공격형의 선두 = 도적 King).
 *
 * ## 책략 — 공격하지 않은 차례에만(수성전 방침 AI와 같은 차례, 2026-10-31)
 * 회복 → 디버프 → 버프 차례로, 같은 갈래 안에서는 레벨이 높은 것부터. 조건이 서는 첫 책략을 쓴다.
 * - **회복**(회복 · 대회복): 내 둘레 3×3 안에 HP 절반 이하인 아군이 있을 때
 * - **디버프**(환술): 아군 누구에게든 붙어 선(3×3 안의) 적에게, 걸릴 확률이 `DEBUFF_MIN_CHANCE`(70%) 이상일 때만.
 *   이미 같은 상태면 건너뛴다. **침묵은 책략을 하나라도 가진 적에게만**(Lv1 장수는 책략이 없어 걸어도 아무 일이 없다)
 * - **버프**(증폭 · 반감 · 선공 · 결계): 둘레 3×3 안에 적이 붙은 아군에게. 이미 같은 상태면 건너뛴다
 * - 화계 · 진화는 안 쓴다(수성전 방침과 같다)
 *
 * ## 고유기술
 * 조건은 기술마다 정해 둔 갈래의 **(A)**(`SKILL_AIMS`의 첫째 — 수성전 방침의 기본과 같다). 쓸 수 있는 아군의 기술을
 * **비용이 비싼 것부터, 같으면 차례가 먼저 오는 장수부터** 줄 세우고, 진영 SP가 **맨 앞 기술의 비용**에 닿기 전에는 아무도 안 쓴다.
 * 닿은 뒤에는 그 줄 차례로 조건을 본다 — 윗줄의 조건이 서 있으면 아랫줄은 쓰고 나서도 윗줄의 비용이 남을 때만 쓴다(`chooseRuleSkill`의 SP 양보).
 *
 * 룰 엔진과 같은 제약 — `Date.now()` · `Math.random()`을 안 쓴다. 성향도 시드의 해시로 고르고 판의 난수(`rngCursor`)는 안 민다.
 */

import { combatantById, skillById, tacticById } from '@samchess/data';
import { apply, validate } from './battle.ts';
import { chooseChallenge } from './duelAi.ts';
import { aimingSpec, illusionChance } from './effects.ts';
import {
  exposure, findAttackingSpot, healOnly, hitsAny, pathStep, pickTargets, statusesOf, stepToward, tieBreak,
} from './ai.ts';
import { castleOf, chooseRuleSkill, type TurnStep } from './policy.ts';
import {
  aliveUnits, byTurnRank, chebyshev, controllingSide, deployZoneOf, effectiveAt, hasStatus, isOver, legalMovesFor, legalTargetsFor,
  other, samePos, supplyDepotOf, uniqueSkillCost, unitAt, type DeployZone,
} from './state.ts';
import type {
  BattleEvent, BattleState, Effect, GameAiStyle, Intent, PieceType, Side, SkillRule, TacticId, UnitId, UnitState, Vec2,
} from './types.ts';

// ═══════════════════════════════════════════════════════════════
// 값 — 기획자가 정한 것
// ═══════════════════════════════════════════════════════════════

/** King 둘레 5×5 — 적이 없을 때 머무는 곳 */
export const GUARD_HOME = 2;
/** King 둘레 7×7 — 적이 여기 들어오면 맞선다 */
export const GUARD_ALERT = 3;
/** King 둘레 9×9 — 맞설 때 쓰는 곳 */
export const GUARD_FIELD = 4;
/** 우리 기물이 적보다 이만큼 이상 많으면 방어형도 밀고 나간다 */
export const PUSH_LEAD = 2;
/** 적 군량고 둘레 3×3 — 여기 적이 있으면 군량고 대신 적 King으로 */
export const DEPOT_WATCH = 1;
/** 선두 둘레 5×5 — 공격형 · 도적의 나머지가 서는 곳 */
export const LEAD_RADIUS = 2;
/** 디버프 책략은 걸릴 확률이 이 값(%) 이상일 때만 */
export const DEBUFF_MIN_CHANCE = 70;
/** 공격형의 선두 차례 */
export const LEAD_ORDER: readonly PieceType[] = ['Pawn', 'Queen', 'Rock', 'Bishop', 'Knight'];
/** 게임 AI가 안 쓰는 책략 — 판에 불을 놓고 끄는 것 */
const SKIPPED_TACTICS: ReadonlySet<string> = new Set(['hwa-gye', 'jin-hwa']);

/**
 * 판의 시드로 방어형 · 공격형 반반 — **판의 난수를 안 민다**(시드를 섞기만 한다). 같은 시드면 언제나 같은 성향이라
 * 화면 · 서버 재생 · 방어 기록 리플레이가 같은 판을 낸다.
 */
export function gameAiStyleFor(seed: number): Exclude<GameAiStyle, 'raid'> {
  let h = Math.imul((seed >>> 0) ^ 0x5bd1e995, 0x9e3779b1);
  h ^= h >>> 15;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  return (h & 1) === 0 ? 'defensive' : 'offensive';
}

// ═══════════════════════════════════════════════════════════════
// 고르기 — 고유기술 · 책략
// ═══════════════════════════════════════════════════════════════

const skillOf = (u: UnitState) => skillById.get(combatantById.get(u.officer)?.uniqueSkill ?? '');

/** 지금 쓸 수 있는 아군 고유기술 — 비싼 것부터, 같으면 차례가 먼저 오는 장수부터 */
function skillQueue(state: BattleState, side: Side): UnitState[] {
  return aliveUnits(state)
    .filter((u) => u.side === side && !u.control && !!skillOf(u) && u.uniqueSkillUses > 0 && !hasStatus(u, 'skillSealed')
      && typeof uniqueSkillCost(u) === 'number')
    .sort((a, b) => uniqueSkillCost(b)! - uniqueSkillCost(a)! || a.wt - b.wt || byTurnRank(a, b));
}

/** 이 장수가 지금 고유기술을 쓸 의도 — 아니면 `undefined` */
export function chooseGameSkill(state: BattleState, unitId: UnitId): Intent | undefined {
  const unit = state.units[unitId]!;
  const queue = skillQueue(state, unit.side);
  if (!queue.some((u) => u.id === unitId)) return undefined;
  // 맨 앞(가장 비싼) 기술의 비용이 모일 때까지 아무도 안 쓴다
  if (state.sp[unit.side] < uniqueSkillCost(queue[0]!)!) return undefined;
  const rules: SkillRule[] = queue.map((u) => ({ officer: u.officer }));
  return chooseRuleSkill(state, unitId, rules);
}

type CastIntent = { t: 'castTactic'; tactic: TacticId; target?: UnitId | Vec2 };

const halfHp = (u: UnitState): boolean => u.hp * 2 <= u.maxHp;
const level = (t: TacticId): number => tacticById.get(t)?.level ?? 0;

/** 공격하지 않은 차례의 책략 — 회복 → 디버프 → 버프. 쓸 것이 없으면 `undefined` */
export function chooseGameTactic(state: BattleState, unitId: UnitId): CastIntent | undefined {
  const unit = state.units[unitId]!;
  if (unit.tactics.length === 0) return undefined;
  const side = controllingSide(state, unit);
  const allies = aliveUnits(state).filter((u) => u.side === unit.side);
  const enemies = aliveUnits(state).filter((u) => u.side !== unit.side);
  const ok = (tactic: TacticId, target?: UnitId | Vec2): boolean =>
    validate(state, side, { t: 'castTactic', tactic, ...(target !== undefined ? { target } : {}) }).ok;
  const cast = (tactic: TacticId, target?: UnitId | Vec2): CastIntent => ({ t: 'castTactic', tactic, ...(target !== undefined ? { target } : {}) });
  const weakest = (list: UnitState[]): UnitState[] => [...list].sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp || a.id.localeCompare(b.id));

  const known = [...unit.tactics]
    .filter((t) => !SKIPPED_TACTICS.has((tacticById.get(t)?.base as string | undefined) ?? t))
    .sort((a, b) => level(b) - level(a) || a.localeCompare(b));
  const heals = known.filter(healOnly);
  const debuffs = known.filter((t) => tacticById.get(t)?.school === 'illusion');
  const buffs = known.filter((t) => tacticById.get(t)?.school !== 'illusion' && !healOnly(t));

  // 회복 — 내 둘레 3×3 안의 HP 절반 이하 아군
  const hurtNear = weakest(allies.filter((a) => chebyshev(a.pos, unit.pos) <= 1 && halfHp(a)));
  if (hurtNear.length > 0) {
    for (const t of heals) {
      const spec = aimingSpec((tacticById.get(t)?.effects ?? []) as readonly Effect[]);
      if (!spec) {
        if (ok(t)) return cast(t);
        continue;
      }
      if (spec.kind !== 'allyOne') continue;
      const target = hurtNear.find((a) => ok(t, a.id));
      if (target) return cast(t, target.id);
    }
  }

  // 디버프 — 아군에게 붙은 적, 걸릴 확률 70% 이상
  const pressing = enemies.filter((e) => allies.some((a) => chebyshev(a.pos, e.pos) <= 1));
  for (const t of debuffs) {
    const spec = aimingSpec((tacticById.get(t)?.effects ?? []) as readonly Effect[]);
    if (spec?.kind !== 'enemyOne') continue;
    const applied = statusesOf(t);
    const chance = (e: UnitState): number => illusionChance(state, unitId, t, e.id) ?? 0;
    const pick = [...pressing]
      .filter((e) => !applied.some((st) => hasStatus(e, st)))
      // 침묵은 책략을 막는다 — 책략이 없는 적에게는 걸어도 아무 일이 없다
      .filter((e) => !applied.includes('silence') || e.tactics.length > 0)
      .filter((e) => chance(e) >= DEBUFF_MIN_CHANCE)
      .sort((a, b) => chance(b) - chance(a) || a.hp - b.hp || a.id.localeCompare(b.id))
      .find((e) => ok(t, e.id));
    if (pick) return cast(t, pick.id);
  }

  // 버프 — 둘레 3×3에 적이 붙은 아군
  const engaged = weakest(allies.filter((a) => enemies.some((e) => chebyshev(a.pos, e.pos) <= 1)));
  for (const t of buffs) {
    const spec = aimingSpec((tacticById.get(t)?.effects ?? []) as readonly Effect[]);
    if (spec?.kind !== 'allyOne') continue;
    const applied = statusesOf(t);
    const pick = engaged.filter((a) => !applied.some((st) => hasStatus(a, st))).find((a) => ok(t, a.id));
    if (pick) return cast(t, pick.id);
  }
  return undefined;
}

// ═══════════════════════════════════════════════════════════════
// 한 차례
// ═══════════════════════════════════════════════════════════════

/** 이 진영의 King이 지킬 자리 — 성채가 있으면 그 가운데, 아니면 군량고. 둘 다 없으면(도적) `null` */
export function kingPostOf(state: BattleState, side: Side): Vec2 | null {
  const castle = castleOf(state, side);
  if (castle.length > 0) return castle[Math.floor(castle.length / 2)]!;
  return supplyDepotOf(state, side);
}

/**
 * 게임 AI의 첫 배치 — 저장된 배치가 없는 AI(AI 대전 · AI 단계전)만. King은 처음부터 제 자리(군량고 · 성채 가운데)에 선다 —
 * 기본 배치(가로를 고르게 나눈 자리)에서 걸어가면 King은 한 칸씩이라 다 가기 전에 판이 끝났다(2026-12-18 시험: 방어형이 기준 AI에 83% 졌다).
 *  - 방어형: 나머지는 King 둘레 5×5 안, 앞 줄부터
 *  - 공격형: 선두는 진영 가운데 줄의 King 열, 나머지는 선두 둘레 5×5의 앞 줄부터
 * 도적은 기본 배치 그대로다. 배치 구역 밖이 될 자리는 구역 안의 가장 가까운 칸으로 당긴다.
 */
export function gameAiDeploy(state: BattleState, side: Side, style: GameAiStyle): { unit: UnitId; pos: Vec2 }[] | null {
  if (style === 'raid') return null;
  const zone = deployZoneOf(state, side);
  const units = aliveUnits(state).filter((u) => u.side === side).sort((a, b) => a.id.localeCompare(b.id));
  const king = units.find((u) => u.piece === 'King');
  if (!king) return null;
  const clamp = (p: Vec2): Vec2 => ({ x: Math.min(zone.x1, Math.max(zone.x0, p.x)), y: Math.min(zone.y1, Math.max(zone.y0, p.y)) });
  const fwd = (p: Vec2): number => (side === 'P2' ? p.y : -p.y);
  const post = clamp(kingPostOf(state, side) ?? defaultSpot(zone, side));
  const taken = new Set<string>([`${post.x},${post.y}`]);
  const out: { unit: UnitId; pos: Vec2 }[] = [{ unit: king.id, pos: post }];
  const cells: Vec2[] = [];
  for (let y = zone.y0; y <= zone.y1; y++) for (let x = zone.x0; x <= zone.x1; x++) cells.push({ x, y });
  /** 둘레 `r` 안의 빈 칸 하나 — 앞 줄부터, 같으면 가까운 칸 · 진영 대칭 차례 */
  const take = (center: Vec2, r: number, ahead: boolean): Vec2 | undefined => {
    const pick = cells
      .filter((c) => !taken.has(`${c.x},${c.y}`) && chebyshev(c, center) <= r && (!ahead || fwd(c) > fwd(center)))
      .sort((a, b) => fwd(b) - fwd(a) || chebyshev(a, center) - chebyshev(b, center) || tieBreak(side, a, b))[0];
    if (pick) taken.add(`${pick.x},${pick.y}`);
    return pick;
  };
  const rest = units.filter((u) => u.id !== king.id);
  if (style === 'defensive') {
    for (const u of rest) {
      const pos = take(post, GUARD_HOME, false) ?? take(post, GUARD_FIELD, false) ?? take(post, 99, false);
      if (!pos) return null;
      out.push({ unit: u.id, pos });
    }
    return out;
  }
  const lead = LEAD_ORDER.map((pc) => rest.find((u) => u.piece === pc)).find((u): u is UnitState => !!u);
  if (!lead) return null;
  // 선두는 King 열에서 적진 쪽으로 두 줄(제 자리 · 성채를 비켜), 다만 그 앞에 나머지가 설 한 줄은 남긴다
  const midY = side === 'P2' ? Math.min(zone.y1 - 1, post.y + 2) : Math.max(zone.y0 + 1, post.y - 2);
  const mid = { x: post.x, y: midY };
  const leadPos = taken.has(`${mid.x},${mid.y}`) ? take(mid, 99, false) : (taken.add(`${mid.x},${mid.y}`), mid);
  if (!leadPos) return null;
  out.push({ unit: lead.id, pos: leadPos });
  for (const u of rest.filter((x) => x.id !== lead.id)) {
    const pos = take(leadPos, LEAD_RADIUS, true) ?? take(leadPos, LEAD_RADIUS, false) ?? take(leadPos, 99, false);
    if (!pos) return null;
    out.push({ unit: u.id, pos });
  }
  return out;
}

const defaultSpot = (zone: DeployZone, side: Side): Vec2 =>
  ({ x: Math.floor((zone.x0 + zone.x1) / 2), y: side === 'P2' ? zone.y0 : zone.y1 });

/** 게임 AI의 한 차례. 부르는 자리는 `takeTurn` 하나다 */
export function gameTurn(
  state: BattleState, style: GameAiStyle, opts: { duels?: boolean; onStep?: TurnStep } = {},
): { state: BattleState; events: BattleEvent[] } {
  const unitId = state.activeUnit!;
  const side = controllingSide(state, state.units[unitId]!);

  let s = state;
  const events: BattleEvent[] = [];
  const done = () => ({ state: s, events });
  const act = (intent: Intent): void => {
    const r = apply(s, side, intent);
    s = r.state;
    events.push(...r.events);
    opts.onStep?.(r);
  };
  const me = (): UnitState => s.units[unitId]!;
  const strike = (only?: ReadonlySet<UnitId>): boolean => {
    if (!s.activeUnit) return false;
    const targets = pickTargets(s, unitId, only);
    if (targets.length === 0) return false;
    act({ t: 'attack', targets });
    return true;
  };
  /** 한 차례에 한 번 — 이미 움직였거나 갈 수 없는 칸이면 안 움직인다 */
  const move = (to: Vec2 | undefined): boolean => {
    if (!to || !s.activeUnit || s.activeTurn!.moved) return false;
    if (!validate(s, side, { t: 'move', to }).ok) return false;
    act({ t: 'move', to });
    return true;
  };
  /** `allow` 안에서만 다가가는 한 걸음 — 없으면 `undefined` */
  const stepWithin = (goal: Vec2, allow: (p: Vec2) => boolean): Vec2 | undefined => {
    const step = stepToward(s, unitId, goal, allow);
    return step && allow(step) ? step : undefined;
  };
  const enemies = (): UnitState[] => aliveUnits(s).filter((u) => u.side !== me().side);
  const allies = (): UnitState[] => aliveUnits(s).filter((u) => u.side === me().side);
  const theirKing = (): UnitState | undefined => enemies().find((u) => u.piece === 'King');
  const myKing = (): UnitState | undefined => allies().find((u) => u.piece === 'King');
  const theirDepot = supplyDepotOf(s, other(side));
  const myPost = kingPostOf(s, side);
  const offPost = (p: Vec2): boolean => !myPost || !samePos(p, myPost);
  /** 적진 쪽으로 몇 줄 앞인가 — 북군은 아래(y 증가), 남군은 위 */
  const forward = (from: Vec2, to: Vec2): number => (side === 'P2' ? to.y - from.y : from.y - to.y);

  // 0. 일기토 · 설전
  if (opts.duels) {
    const challenge = chooseChallenge(s);
    if (challenge) {
      act(challenge);
      return done();
    }
  }

  // 1. 고유기술
  const skill = chooseGameSkill(s, unitId);
  if (skill && validate(s, side, skill).ok) act(skill);
  if (isOver(s) || !s.activeUnit) return done();

  // 2. 지금 이길 수 있으면 이긴다
  if (winNow()) return done();

  // 3. 성향의 걸음
  const closed = me().piece === 'King' ? (style === 'raid' ? rushKing() : holdPost()) : memberTurn();
  if (closed || isOver(s) || !s.activeUnit) return done();

  // 4. 치지 않았다 — 책략, 아니면 명상 · 턴 종료
  const c = chooseGameTactic(s, unitId);
  if (c) act(c);
  else if (validate(s, side, { t: 'meditate' }).ok) act({ t: 'meditate' });
  else act({ t: 'endTurn' });
  return done();

  // ── 걸음들 ─────────────────────────────────────────────────

  function winNow(): boolean {
    if (theirDepot && !s.activeTurn!.moved && legalMovesFor(s, unitId).some((p) => samePos(p, theirDepot))) {
      return move(theirDepot) && true;
    }
    const king = theirKing();
    if (king && king.hp <= effectiveAt(me())) {
      const only = new Set([king.id]);
      if (strike(only)) return true;
      if (!s.activeTurn!.moved) {
        const spot = findAttackingSpot(s, unitId, only);
        if (spot && move(spot) && strike(only)) return true;
      }
    }
    return false;
  }

  function nonKingMembers(): UnitState[] {
    return allies().filter((u) => u.piece !== 'King');
  }

  /** 나머지 기물 — 성향마다 */
  function memberTurn(): boolean {
    if (style === 'raid') {
      const king = myKing();
      return king ? escortTurn(king) : rushKing();
    }
    if (style === 'offensive') {
      const lead = LEAD_ORDER.map((pc) => nonKingMembers().filter((u) => u.piece === pc).sort((a, b) => a.id.localeCompare(b.id))[0])
        .find((u): u is UnitState => !!u);
      if (!lead || lead.id === unitId) return theirDepot ? rushDepot() : rushKing();
      return escortTurn(lead);
    }
    // 방어형 — 앞서면 밀고 나가고, 아니면 King을 지킨다
    if (allies().length - enemies().length >= PUSH_LEAD) {
      const guarded = !!theirDepot && enemies().some((e) => chebyshev(e.pos, theirDepot) <= DEPOT_WATCH);
      return !theirDepot || guarded ? rushKing() : rushDepot();
    }
    return guardTurn();
  }

  /** King — 제 자리로 가서 지킨다. 그 자리에서 칠 수 있는 적만 친다 */
  function holdPost(): boolean {
    if (myPost && !samePos(me().pos, myPost)) {
      const reach = legalMovesFor(s, unitId).some((p) => samePos(p, myPost));
      if (!(reach && !unitAt(s, myPost) && move(myPost))) {
        move(stepToward(s, unitId, myPost) ?? pathStep(s, unitId, (p) => samePos(p, myPost)));
      }
    }
    return strike();
  }

  /** 방어형의 호위 — 7×7에 적이 없으면 5×5 안에, 들어오면 9×9를 써서 한 적을 함께 친다 */
  function guardTurn(): boolean {
    const king = myKing();
    if (!king) return fightThrough();
    const inside = (r: number) => (p: Vec2): boolean => chebyshev(p, king.pos) <= r && offPost(p);
    const home = inside(GUARD_HOME);
    const field = inside(GUARD_FIELD);
    const threats = enemies().filter((e) => chebyshev(e.pos, king.pos) <= GUARD_ALERT);

    if (threats.length === 0) {
      if (home(me().pos)) {
        if (strike()) return true;
        const spot = saferSpot(undefined, home);
        return !!spot && move(spot) && strike();
      }
      move(stepWithin(king.pos, home) ?? stepToward(s, unitId, king.pos) ?? pathStep(s, unitId, home));
      return strike();
    }

    // 다구리 — 모두가 같은 적(King에 가장 가까운 침입자, 같으면 HP가 낮은 쪽)을 노린다
    const focus = [...threats].sort((a, b) => chebyshev(a.pos, king.pos) - chebyshev(b.pos, king.pos)
      || a.hp - b.hp || a.id.localeCompare(b.id))[0]!;
    const all = new Set(threats.map((e) => e.id));
    const one = new Set([focus.id]);
    if (strike(one) || strike(all)) return true;
    const spot = saferSpot(one, field) ?? saferSpot(all, field);
    if (spot) {
      move(spot);
      return strike(one) || strike(all) || strike();
    }
    // 자리를 먼저 차지한다 — 다음 차례에 그 적을 칠 수 있는 칸(9×9 안)
    const reachFocus = hitsAny(s, unitId, one);
    move(pathStep(s, unitId, (p) => field(p) && reachFocus(p), field) ?? stepWithin(focus.pos, field));
    return strike();
  }

  /** 선두(또는 도적 King)를 따라 그 둘레 5×5, 그보다 앞 줄에 선다 */
  function escortTurn(lead: UnitState): boolean {
    const near = (p: Vec2): boolean => chebyshev(p, lead.pos) <= LEAD_RADIUS && !samePos(p, lead.pos);
    const front = (p: Vec2): boolean => near(p) && forward(lead.pos, p) >= 1;
    if (near(me().pos) && strike()) return true;
    const spot = saferSpot(undefined, front) ?? saferSpot(undefined, near);
    if (spot) {
      move(spot);
      return strike();
    }
    if (!front(me().pos)) {
      const ahead = { x: lead.pos.x, y: Math.max(0, Math.min(s.boardSize.y - 1, lead.pos.y + (side === 'P2' ? LEAD_RADIUS : -LEAD_RADIUS))) };
      move(stepWithin(ahead, front) ?? stepWithin(lead.pos, near) ?? stepToward(s, unitId, ahead) ?? pathStep(s, unitId, front));
    }
    return strike();
  }

  /** 적 King으로 돌진 — 칠 수 있으면 King부터, 못 닿으면 다가가고, 길이 막혔으면 마주친 적을 친다 */
  function rushKing(): boolean {
    const king = theirKing();
    if (!king) return fightThrough();
    const only = new Set([king.id]);
    if (strike(only)) return true;
    const spot = s.activeTurn!.moved ? undefined : findAttackingSpot(s, unitId, only);
    if (spot) {
      move(spot);
      return strike(only) || strike();
    }
    if (move(stepToward(s, unitId, king.pos) ?? pathStep(s, unitId, hitsAny(s, unitId, only)))) return strike(only) || strike();
    return fightThrough();
  }

  /** 적 군량고로 돌진 — 그 위에 앉은 적은 치고, 다가간 자리에서 칠 수 있으면 친다. 길이 막혔으면 마주친 적을 친다 */
  function rushDepot(): boolean {
    if (!theirDepot) return rushKing();
    const sitter = unitAt(s, theirDepot);
    if (sitter && sitter.side !== me().side) {
      const only = new Set([sitter.id]);
      if (strike(only)) return true;
      const spot = s.activeTurn!.moved ? undefined : findAttackingSpot(s, unitId, only);
      if (spot) {
        move(spot);
        return strike(only) || strike();
      }
    }
    if (move(stepToward(s, unitId, theirDepot) ?? pathStep(s, unitId, (p) => samePos(p, theirDepot)))) return strike();
    return fightThrough();
  }

  /** 길이 막혔다 — 칠 수 있는 적을 친다(제자리, 아니면 이동해서) */
  function fightThrough(): boolean {
    if (strike()) return true;
    const spot = s.activeTurn!.moved ? undefined : findAttackingSpot(s, unitId);
    return !!spot && move(spot) && strike();
  }

  /** `allow` 안에서 (`only` 중) 누군가를 칠 수 있는 칸 — 덜 노려지는 칸, 같으면 진영 대칭 차례 */
  function saferSpot(only: ReadonlySet<UnitId> | undefined, allow: (p: Vec2) => boolean): Vec2 | undefined {
    if (s.activeTurn!.moved) return undefined;
    let best: { pos: Vec2; risk: number } | undefined;
    for (const pos of legalMovesFor(s, unitId)) {
      if (!allow(pos)) continue;
      const probe = { ...s, units: { ...s.units, [unitId]: { ...s.units[unitId]!, pos } } };
      if (!legalTargetsFor(probe, unitId).some((id) => !only || only.has(id))) continue;
      const risk = exposure(s, me().side, unitId, pos);
      if (!best || risk < best.risk || (risk === best.risk && tieBreak(side, pos, best.pos) < 0)) best = { pos, risk };
    }
    return best?.pos;
  }
}
