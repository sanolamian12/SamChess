/**
 * 전투 엔진 — CTB 스케줄러와 행동 판정 (GDD §3.3, §3.4, §3.5, §3.9)
 *
 * 순수 함수다. I/O · `Date.now()` · `Math.random()`을 쓰지 않는다.
 * 모든 난수는 `./rng.ts`를 지나며 `BattleState.rngCursor`에 소비 순서가 기록된다.
 *
 * 서버가 유일한 권위다. 클라이언트는 `Intent`만 보내고, 서버가
 * `validate()` → `apply()` → `BattleEvent[]` 브로드캐스트 순서로 처리한다.
 *
 *   const { state, events } = apply(prev, 'P1', { t: 'attack', targets: [...] });
 *
 * `apply`/`advanceTime`은 입력 상태를 변경하지 않고 새 상태를 돌려준다(structuredClone).
 */

import { combatantById, skillById, tacticById, GROWTH, PIECES, UNIQUE_SKILLS } from '@samchess/data';
import {
  FORMULA,
  type ActiveStatus,
  type BattleConfig,
  type BonusCondition,
  type BattleEvent,
  type BattleState,
  type Effect,
  type GrowthConfig,
  type Intent,
  type PendingEffect,
  type PieceType,
  type RosterBonus,
  type RosterEntry,
  type RulesEngine,
  BLOCKING_TERRAIN,
  type ScenarioSetup,
  type Side,
  type SkillId,
  type TerrainTile,
  type Time,
  type UnitId,
  type UnitOverride,
  type UnitState,
  type ValidationResult,
  type Vec2,
} from './types.ts';
import { heldEffectOf, usableItemOf, wtHeldAdjust } from './held.ts';
import { getPiece, inBounds } from './pieces.ts';
import { SKIP_TO_WIN } from './timing.ts';
import { roll, shuffle } from './rng.ts';
import {
  SIDES, SQUAD_MAX, SQUAD_MIN,
  actingAs, aliveUnits, baseStats, byTurnRank, duelRulesOn, checkEnd, checkGoals, checkSupplyTaken, consumeCharge, crossWire, controllingSide, damageUnit, effectSide, endBattle, findStatus, hasStatus, healUnit,
  checkTimeLimit, defaultDeployPos, deployZoneOf, inZone, isOver, legalMovesFor, legalTargetsFor,
  maskMovesFor, officerStats, other,
  removeStatus, resolveAttack, samePos, threatRangeFor, uniqueSkillCost, unitAt, unitsOf, wtBaseOf,
} from './state.ts';
import { anyGaugeLow, applyDuel, isDuelIntent, regenGauges, validateDuel } from './duel.ts';
import {
  applyEffects, illusionSucceeds, isTerrainTactic, resolveTacticTarget, supportSucceeds, tacticSure,
  tacticMpCost, terrainSucceeds,
} from './effects.ts';
import { hasSkillScript, runSkillScript } from './scripts.ts';
import { GUARD_SIDE, MAX_BANDITS, RAID_BOARD, RAID_CASTLE_CENTER, RAID_WIRE_ROW, raidCastle, raidDefaultPositions } from './raid.ts';
import { siegeCastle } from './siege.ts';
import { hasWounds } from './wounds.ts';

export * from './state.ts';
export * from './duel.ts';

/** growth.json은 스키마가 GrowthConfig와 1:1이다 (tools/extract_data.py가 보증). */
const GROWTH_TABLE = GROWTH as unknown as GrowthConfig;

const ok: ValidationResult = { ok: true };
const no = (reason: string): ValidationResult => ({ ok: false, reason });

// ═══════════════════════════════════════════════════════════════
// 1. 전투 생성
// ═══════════════════════════════════════════════════════════════

function buildUnit(
  side: Side, entry: RosterEntry, pos: Vec2, bonuses: readonly RosterBonus[],
): Omit<UnitState, 'turnRank'> {
  const officer = combatantById.get(entry.officer);
  if (!officer) throw new Error(`알 수 없는 장수: ${entry.officer}`);
  if (entry.level < 1 || entry.level > GROWTH_TABLE.maxLevel) throw new Error(`레벨 범위 밖: ${entry.level}`);
  if (entry.statPicks.length !== entry.level - 1) {
    throw new Error(`${officer.name}: 능력 선택 ${entry.statPicks.length}건, 레벨 ${entry.level}에는 ${entry.level - 1}건이 필요하다`);
  }

  let { hp, mp, at } = GROWTH_TABLE.base;
  for (const p of entry.statPicks) {
    if (p === 'hp') hp += GROWTH_TABLE.statChoices[0].hp;
    else if (p === 'mp') mp += GROWTH_TABLE.statChoices[1].mp;
    else at += GROWTH_TABLE.statChoices[2].at;
  }
  // 켜진 컬렉션 보너스 — HP · MP · AT는 여기서 한 번 더한다(무 · 지 · 통은 `baseStats()`)
  for (const b of bonuses) {
    if (b.kind !== 'stat') continue;
    if (b.stat === 'hp') hp += b.value;
    else if (b.stat === 'mp') mp += b.value;
    else if (b.stat === 'at') at += b.value;
  }

  // **부상은 통솔력도 깎는다** → `WT = 190 − 통솔력`이 늘어 차례가 늦게 온다.
  // 판 안에서 안 바뀌므로 여기서 한 번 계산해 둔다 (`officerStats()` 참조)
  // 컬렉션의 통솔 보너스도 여기 들어간다 — 읽는 식은 `officerStats()`와 같은 `baseStats()` 하나다
  const { leadership } = baseStats(entry.officer, bonuses, entry.injured);
  // 들고 온 것의 WT 몫은 **기준값에 얹는다** — 화면이 `wtBase`를 그대로 그리므로
  // 여기서 얹어야 「왜 빠른지」가 보인다. HP에 따라 바뀌는 몫(절영)만 매 턴
  // 다시 잰다(`wtHeldAdjust()`). 대결에 져서 다칠 때 다시 재는 자리와 같은 식이다(`wtBaseOf`)
  // 갑옷(엄심경 · 두무 …)은 최대 HP를 올린다 — HP도 그만큼 차서 시작하고, 회복으로 다시 찬다 (2026-11-28 기획자, 옛 베리어를 걷었다)
  hp += heldEffectOf(entry.held).hp ?? 0;
  const wtBase = wtBaseOf(leadership, entry.held);
  return {
    id: `${side}-${entry.piece}` as UnitId,
    side,
    officer: entry.officer,
    piece: entry.piece,
    level: entry.level,
    hp, maxHp: hp,
    mp, maxMp: mp,
    at,
    // 초기 WT = 기준값. 이것만으로 첫 행동 순서가 통솔력 내림차순과 일치한다 (GDD §3.3)
    wt: wtBase,
    wtBase,
    ...(entry.held ? { held: entry.held } : {}),
    pos,
    tactics: [...entry.tactics],
    statuses: [],
    uniqueSkillUses: officer.uniqueSkill ? 1 : 0,
    alive: true,
    // 화면이 「이 유닛은 부상」을 말할 수 있게 그대로 싣는다 (GDD §5.7)
    ...(hasWounds(entry.injured) ? { injured: { ...entry.injured } } : {}),
    ...(bonuses.length ? { bonuses: [...bonuses] } : {}),
  };
}

/**
 * 컬렉션 보너스의 조건을 **판을 만들 때 한 번** 판정한다 (2026-10-14, `Design/컬렉션_기획.md` §3.1).
 *
 *  - `with` — 제 진영에 전원(`min`이 있으면 그중 `min`명 이상)
 *  - `vs` — 상대 진영에 전원
 *
 * 판 안에서 누가 쓰러져도 다시 재지 않는다 — 「판이 시작될 때 켜져 판 내내 간다」(기획 확정).
 */
export function bonusActive(
  b: BonusCondition, mine: readonly RosterEntry[], theirs: readonly RosterEntry[],
): boolean {
  if (b.with) {
    const here = b.with.filter((id) => mine.some((e) => e.officer === id)).length;
    if (here < (b.min ?? b.with.length)) return false;
  }
  if (b.vs && !b.vs.every((id) => theirs.some((e) => e.officer === id))) return false;
  return true;
}

/**
 * 한 진영의 인원 규칙. 대전 · 공성전은 **3 ~ 5명**(진영마다 달라도 된다 — 부대 통합), 도적떼 방어전 · 튜토리얼은 1~5명이다
 * (파수꾼은 농지 레벨까지 **다 채우지 않아도 된다** — 「≤ 농지 레벨」은 계정 쪽 규칙이라
 * 엔진은 모른다. GDD §5.11).
 */
function checkRosterSize(config: BattleConfig, side: Side, size: number): void {
  if (config.scenario === 'raid') {
    if (size < 1 || size > MAX_BANDITS) throw new Error(`${side} 편성 ${size}명 — 도적떼 방어전은 1~${MAX_BANDITS}명이다`);
    return;
  }
  if (config.scenario === 'arena') {
    if (size !== 1) throw new Error(`${side} 편성 ${size}명 — 비무대는 한 명씩 나온다`);
    return;
  }
  // 배수진 — 처음은 3 ~ 5명이지만(계정 쪽이 본다) Wave를 넘기며 줄어든 부대로도 선다
  if (config.scenario === 'waves') {
    if (size < 1 || size > SQUAD_MAX) throw new Error(`${side} 편성 ${size}명 — 배수진은 1~${SQUAD_MAX}명이다`);
    return;
  }
  // 튜토리얼 · 옛 전장 — 기물이 종류당 하나라 여섯이 끝이다(옛 전장은 다섯이 선 편에 내 장수가 여섯째로 든다, 2026-12-27)
  if (config.scenario === 'tutorial') {
    if (size < 1 || size > PIECES.length) throw new Error(`${side} 편성 ${size}명 — 튜토리얼은 1~${PIECES.length}명이다`);
    return;
  }
  if (size < SQUAD_MIN || size > SQUAD_MAX) throw new Error(`${side} 편성 ${size}명 — 부대는 ${SQUAD_MIN}~${SQUAD_MAX}명이다`);
}

/**
 * SP 상한의 바닥 — **가장 비싼 고유기술의 비용** (2026-10-12 기획자 확정).
 *
 * 상한이 「제 진영 인원 × 5」라, 도적떼 방어전에 파수꾼 **1명**이면 상한이 5였다. 고유기술 40개 중
 * 31개가 SP 6(황제옹립 7)이라 그 장수는 판이 끝날 때까지 SP가 5에서 멈춰 **기술을 영영 못 썼다** —
 * 단추가 꺼져 있을 뿐 화면은 이유를 말하지 않았다. 2명 이상은 상한이 10 이상이라 이 바닥에 안 닿고,
 * 대전(3v3 15 · 5v5 25)도 그대로다. 숫자를 적지 않고 데이터에서 끌어온다 — 비용이 바뀌면 따라온다.
 */
export const SP_CAP_FLOOR = Math.max(...UNIQUE_SKILLS.map((s) => s.spCost));

/**
 * 튜토리얼 판의 설정을 꺼내며 **판이 설 수 있는지** 본다 — 자리 수가 편성과 맞고, 판 안이고, 겹치지 않는다.
 * 데이터를 잘못 적으면 판이 열리는 순간 던진다(화면에서 유닛이 판 밖에 서는 대신).
 */
function tutorialSetup(config: BattleConfig): ScenarioSetup {
  const setup = config.setup;
  if (!setup) throw new Error('튜토리얼 판에는 setup이 있어야 한다');
  const seen = new Set<string>();
  for (const side of SIDES) {
    const spots = setup.positions[side];
    if (spots.length !== config.rosters[side].length) {
      throw new Error(`${side}: 자리 ${spots.length}개, 편성 ${config.rosters[side].length}명`);
    }
    for (const p of spots) {
      if (!inBounds(p, setup.board)) throw new Error(`${side}: 판 밖 자리 (${p.x}, ${p.y})`);
      const key = `${p.x},${p.y}`;
      if (seen.has(key)) throw new Error(`자리가 겹친다 (${p.x}, ${p.y})`);
      seen.add(key);
    }
  }
  return setup;
}

/** 지금 HP · MP · 첫 WT · 고유기술 남은 횟수를 덮어쓴다 — 최대치는 안 건드린다 */
function applyOverride(unit: Omit<UnitState, 'turnRank'>, o: UnitOverride): void {
  if (o.hp !== undefined) {
    if (o.hp < 1 || o.hp > unit.maxHp) throw new Error(`${unit.id}: HP ${o.hp}는 1~${unit.maxHp}여야 한다`);
    unit.hp = o.hp;
  }
  if (o.mp !== undefined) {
    if (o.mp < 0 || o.mp > unit.maxMp) throw new Error(`${unit.id}: MP ${o.mp}는 0~${unit.maxMp}여야 한다`);
    unit.mp = o.mp;
  }
  if (o.wt !== undefined) {
    if (o.wt < 0) throw new Error(`${unit.id}: WT ${o.wt}는 0 이상이어야 한다`);
    unit.wt = o.wt;
  }
  if (o.uniqueSkillUses !== undefined) {
    if (o.uniqueSkillUses < 0 || o.uniqueSkillUses > unit.uniqueSkillUses) throw new Error(`${unit.id}: 고유기술 횟수 ${o.uniqueSkillUses}는 0~${unit.uniqueSkillUses}여야 한다`);
    unit.uniqueSkillUses = o.uniqueSkillUses;
  }
}

/**
 * 시드와 편성으로 초기 상태를 만든다. 기본 배치까지 마친 `deploy` 단계로 시작한다.
 * 튜토리얼만 `running`으로 시작한다 — 다음 `advanceTime()`이 첫 차례를 준다.
 */
export function createBattle(config: BattleConfig): BattleState {
  const raid = config.scenario === 'raid';
  const setup = config.scenario === 'tutorial' ? tutorialSetup(config) : null;
  const built: Omit<UnitState, 'turnRank'>[] = [];

  for (const side of SIDES) {
    const roster = config.rosters[side];
    checkRosterSize(config, side, roster.length);
    const pieces = new Set<PieceType>(roster.map((r) => r.piece));
    if (pieces.size !== roster.length) throw new Error(`${side}: 기물은 종류당 1개만 선택할 수 있다`);
    // 도적떼도 양쪽 다 King이 있다 — 파수꾼 King은 성채에, 도적 King은 도적떼의 첫 한 명이다.
    // 튜토리얼만 King 없이 선다 — 기물 하나씩 배우는 판이고, 승패는 전멸이 가른다
    // 비무대는 한 명씩 나오므로 King이 아닌 장수도 혼자 선다
    if (!setup && config.scenario !== 'arena' && !pieces.has('King')) throw new Error(`${side}: King은 필수다`);

    // 한 진영에 같은 장수가 둘 이상 나오지 않는다 (2026-07-31 확정).
    // 「차동풍」처럼 "모든 아군"을 훑는 스킬이 같은 인물을 두 번 세지 않게 하는 전제이기도 하다.
    const officers = new Set(roster.map((r) => r.officer));
    if (officers.size !== roster.length) throw new Error(`${side}: 같은 장수를 두 번 편성할 수 없다`);

    const spots = setup
      ? setup.positions[side]
      : raid
        ? raidDefaultPositions(side, roster.map((r) => r.piece))
        : roster.map((_, i) => defaultDeployPos(roster.length, side, i));
    const theirs = config.rosters[other(side)];
    roster.forEach((entry, i) => {
      const on = (entry.bonuses ?? []).filter((b) => bonusActive(b, roster, theirs));
      const unit = buildUnit(side, entry, spots[i]!, on);
      const o = setup?.overrides?.[side]?.[i];
      if (o) applyOverride(unit, o);
      built.push(unit);
    });
  }

  /*
   * **동점 순번을 여기서 한 번 뽑는다** (2026-09-27, `UnitState.turnRank`).
   * 판의 첫 난수 소비다 — 섞기 전 순서를 id로 고정해야 같은 시드에서 같은 순번이 나온다.
   */
  const rng = { seed: config.seed, rngCursor: 0 };
  const order = shuffle(rng, built.map((u) => u.id).sort());
  const units: Record<UnitId, UnitState> = {};
  for (const u of built) units[u.id] = { ...u, turnRank: order.indexOf(u.id) };

  // SP 상한 — **대전 · 공성전은 3v3 · 5v5 모두 15**(2026-11-05 기획자, GDD §3.11 — 5v5의 25에서는 SP MAX 버프가 공격의 1%에만 붙었다).
  // 도적떼 · 튜토리얼은 **제 진영** 인원 × 5, 바닥은 `SP_CAP_FLOOR`(파수꾼 수에 따라 달라야 하는 판이고, 버프도 없다)
  const duels = config.scenario === 'tutorial' && setup?.duels === true;
  const spCapOf = (side: Side): number => config.scenario === 'rally' || duelRulesOn(duels ? { scenario: 'tutorial', duels } : config)
    ? FORMULA.battleSpCap
    : Math.max(config.rosters[side].length * FORMULA.spCapPerUnit, SP_CAP_FLOOR);
  // 컬렉션 「진영 SP +1로 시작」 — 켜진 것 중 **가장 큰 값 하나**(여럿 켜져도 +1, 기획 확정). 상한 안에서
  const startSp = (side: Side): number => Math.min(spCapOf(side), setup?.startSp?.[side] ?? Math.max(0, ...built
    .filter((u) => u.side === side)
    .flatMap((u) => u.bonuses ?? [])
    .map((b) => (b.kind === 'teamSp' ? b.value : 0))));
  return {
    matchId: config.matchId,
    seed: config.seed,
    rngCursor: rng.rngCursor,
    boardSize: setup ? { ...setup.board } : raid ? { ...RAID_BOARD } : { x: FORMULA.board.cols, y: FORMULA.board.rows },
    ...(config.mode ? { mode: config.mode } : {}),
    ...(config.scenario ? { scenario: config.scenario } : {}),
    ...(setup?.goals ? { goals: setup.goals } : {}),
    ...(duels ? { duels: true as const } : {}),
    ...(setup?.solo ? { solo: setup.solo } : {}),
    ...(config.policy ? { policy: config.policy } : {}),
    ...(config.ai ? { ai: config.ai } : {}),
    ...(raid && config.wire ? { wireRow: RAID_WIRE_ROW } : {}),
    // 튜토리얼에는 배치 · 정찰이 없다 — 자리가 정해져 있어 곧장 시간이 흐른다(데모 판과 같은 시작)
    phase: setup ? 'running' : 'deploy',
    time: 0,
    units,
    // 도적떼 판 · 수성전은 성채가 **처음부터** 서 있다 (GDD §5.11 · §8.8)
    terrain: raid ? raidCastle() : config.scenario === 'siege' ? siegeCastle()
      : (setup?.terrain ?? []).map((t) => ({ pos: { ...t.pos }, terrain: t.terrain, lastTickedAt: 0, ...(t.hidden ? { hidden: true } : {}) })),
    sp: { P1: startSp('P1'), P2: startSp('P2') },
    spCap: { P1: spCapOf('P1'), P2: spCapOf('P2') },
    activeUnit: null,
    activeTurn: null,
    controlStartedAtMs: null,
    ready: { P1: !!setup, P2: !!setup },
    skips: { P1: 0, P2: 0 },
    pending: [],
    winner: null,
    log: [],
  };
}

// ═══════════════════════════════════════════════════════════════
// 3. 시간 진행 — CTB 스케줄러 (GDD §3.3)
// ═══════════════════════════════════════════════════════════════

type Tick =
  | { at: Time; prio: 0; wt: number; unit: UnitState; status: ActiveStatus }        // 지속시간 만료
  | { at: Time; prio: 0; wt: number; unit: UnitState; control: true }               // 시간제 조종이 풀린다(연애편지)
  | { at: Time; prio: 1; wt: number; unit: UnitState; status: ActiveStatus }        // DoT
  | { at: Time; prio: 2; wt: number; tile: TerrainTile }                            // 지형
  | { at: Time; prio: 2; wt: number; unit: UnitState; status: ActiveStatus }        // 매일 회복(`regen`)
  | { at: Time; prio: 3; wt: number }                                               // SP 충전
  | { at: Time; prio: 4; wt: number; pending: PendingEffect }                       // 예약 효과
  | { at: Time; prio: 5; wt: number; regen: true };                                 // 전의 · 정신력 회복 (GDD §3.11 R24)

/**
 * `(state.time, target]` 구간에 일어나는 주기 정산을 모두 모은다.
 *
 * 정렬 규칙: 시각 → 종류(만료 → DoT → 지형 · 매일 회복 → SP) → **WT 오름차순** → id.
 * WT 오름차순은 GDD §3.9의 "DoT 동시 정산은 WT가 작은 유닛부터"를 그대로 구현한 것이다.
 * 이 순서가 곧 동시 사망의 승패를 가르므로 결정적이어야 한다.
 */
/** 지형마다 정산 주기 — 불은 1일, 성지 · 성채는 0.9일 (2026-11-09) */
const terrainPeriodOf = (tile: TerrainTile): number => (tile.terrain === 'fire' ? FORMULA.firePeriod : FORMULA.terrainPeriod);

/** 주기마다 정산하는 상태 — 깎는 `dot`, 채우는 `regen` */
const isPeriodic = (st: ActiveStatus): st is ActiveStatus & { period: Time } => (st.status === 'dot' || st.status === 'regen') && !!st.period;

function collectTicks(state: BattleState, target: Time): Tick[] {
  const ticks: Tick[] = [];

  for (const u of aliveUnits(state)) {
    if (u.control?.until !== undefined && u.control.until <= target) {
      ticks.push({ at: Math.max(u.control.until, state.time), prio: 0, wt: u.wt, unit: u, control: true });
    }
    for (const st of u.statuses) {
      if (st.expiresAt !== undefined && st.expiresAt <= target) {
        ticks.push({ at: Math.max(st.expiresAt, state.time), prio: 0, wt: u.wt, unit: u, status: st });
      }
      if (isPeriodic(st)) {
        // 같은 시각이면 깎는 것이 먼저다 — 회복이 죽을 장수를 살리지 않는다
        for (let t = (st.lastTickedAt ?? state.time) + st.period; t <= target; t += st.period) {
          ticks.push(st.status === 'dot' ? { at: t, prio: 1, wt: u.wt, unit: u, status: st } : { at: t, prio: 2, wt: u.wt, unit: u, status: st });
        }
      }
    }
  }

  for (const tile of state.terrain) {
    if (BLOCKING_TERRAIN.has(tile.terrain)) continue;
    const p = terrainPeriodOf(tile);
    // 꺼지는 시각에 닿은 정산은 없다 — 불은 그 앞에서 멈춘다(4.9일이면 1 · 2 · 3 · 4일)
    const end = tile.expiresAt !== undefined ? Math.min(target, tile.expiresAt - 1) : target;
    for (let t = tile.lastTickedAt + p; t <= end; t += p) {
      ticks.push({ at: t, prio: 2, wt: 0, tile });
    }
  }

  const period = FORMULA.spPerTime;
  for (let t = Math.floor(state.time / period) * period + period; t <= target; t += period) {
    ticks.push({ at: t, prio: 3, wt: 0 });
  }

  for (const p of state.pending) {
    if (p.at <= target) ticks.push({ at: Math.max(p.at, state.time), prio: 4, wt: 0, pending: p });
  }

  // 덜 찬 게이지가 있을 때만 모은다 — 대결이 없던 판은 정산 목록 · 로그가 예전 그대로다.
  // 다 찬 뒤의 tick은 `regenGauges()`가 아무것도 안 하고 지나간다
  if (anyGaugeLow(state)) {
    const every = FORMULA.duelRegenPeriod;
    for (let t = Math.floor(state.time / every) * every + every; t <= target; t += every) {
      ticks.push({ at: t, prio: 5, wt: 0, regen: true });
    }
  }

  return ticks.sort((a, b) =>
    a.at - b.at ||
    a.prio - b.prio ||
    a.wt - b.wt ||
    ('unit' in a && 'unit' in b ? a.unit.id.localeCompare(b.unit.id) : 0));
}

/** DoT 1회분 피해량. 비율형(화소연영)은 최대 HP 기준 내림, 그 외는 고정값(기본 1). */
function dotAmount(unit: UnitState, st: ActiveStatus): number {
  if (st.magnitudePct !== undefined) return Math.floor(unit.maxHp * st.magnitudePct);
  return st.magnitude ?? 1;
}

function applyTick(state: BattleState, tick: Tick, events: BattleEvent[]): void {
  switch (tick.prio) {
    case 0:
      if ('control' in tick) {
        // 그 사이 다른 조종으로 바뀌었으면(시각이 없다 · 더 늦다) 건드리지 않는다
        if (!tick.unit.alive || tick.unit.control?.until === undefined || tick.unit.control.until > tick.at) return;
        delete tick.unit.control;
        events.push({ e: 'controlChanged', unit: tick.unit.id, by: null });
        return;
      }
      if (tick.unit.alive) removeStatus(tick.unit, tick.status, events);
      return;
    case 1:
      // 같은 구간에서 만료된 상태의 잔여 tick은 버린다 (「결계」로 탈진이 풀린 경우 등)
      if (!tick.unit.statuses.includes(tick.status)) return;
      tick.status.lastTickedAt = tick.at;
      damageUnit(state, tick.unit, dotAmount(tick.unit, tick.status), 'dot', events);
      return;
    case 2: {
      if ('status' in tick) {
        if (!tick.unit.statuses.includes(tick.status)) return;
        tick.status.lastTickedAt = tick.at;
        healUnit(state, tick.unit, tick.status.magnitude ?? 0, 'regen', events);
        return;
      }
      tick.tile.lastTickedAt = tick.at;
      const victim = unitAt(state, tick.tile.pos);
      if (!victim) return;
      if (tick.tile.terrain === 'fire') damageUnit(state, victim, FORMULA.fireDamage, 'terrain:fire', events);
      // 성채(진영이 적힌 성지)는 그 진영만 회복한다 — 쳐들어온 적은 안 찬다 (2026-12-14 기획자).
      // 진영이 없는 성지는 누구든 회복한다
      else if (!tick.tile.fort || tick.tile.fort.side === victim.side) healUnit(state, victim, 1, 'terrain:holy', events);
      return;
    }
    case 3:
      for (const side of SIDES) {
        const next = Math.min(state.sp[side] + 1, state.spCap[side]);
        if (next === state.sp[side]) continue;
        state.sp[side] = next;
        events.push({ e: 'spChanged', side, to: next });
      }
      return;
    case 4: {
      const i = state.pending.indexOf(tick.pending);
      if (i < 0) return;
      state.pending.splice(i, 1);
      // 곽가 「유언계책」 — 표식을 붙인 적이 죽는다 (2026-10-26, GDD §12 A5).
      // 그새 죽었으면 아무 일도 없다. 삼고초려로 우리가 조종 중이어도 소속은 적이라 그대로 죽는다.
      const victim = state.units[tick.pending.target];
      if (!victim?.alive) return;
      damageUnit(state, victim, victim.hp, `skill:${tick.pending.source}`, events);
      return;
    }
    case 5:
      regenGauges(state, events);
  }
}

/**
 * 시전 지연이 끝난 고유기술을 **지금** 발동시킨다 (2026-09-07).
 *
 * 대상을 **여기서 다시 고른다** — 그것이 지연의 요점이다. 장료 「장료지제」는
 * 이 순간 살아 있는 적군을 세어 하나씩 때리고(`attackAllEnemiesOnce`가 이미
 * 매번 다시 훑는다), 「강동지호」·「가후지책」은 이 순간의 아군에게 걸린다.
 * 지속시간도 여기서부터 세므로 **버프 상태로 하는 행동 횟수는 지연 전과 같다** —
 * 무는 비용은 템포 `castDelay` 하나다.
 *
 * ⚠ 지연 13종은 **전부 대상 지정이 없다**(`self`·`allAllies`·`allEnemies`·무지정).
 * 그래서 유닛에 실을 것이 스킬 id 하나뿐이고, 여기서 `undefined`로 다시 겨눠도
 * 시전 시점과 같은 결과가 나온다. 단일 유닛을 지목하는 기술을 나중에 지연
 * 목록에 넣는다면 **대상 id도 함께 실어야 한다** — 그때 여기가 갈린다.
 * `data.test.ts`가 그 전제를 고정한다.
 */
function resolveCasting(state: BattleState, unit: UnitState, events: BattleEvent[]): void {
  const skillId = unit.casting;
  if (!skillId) return;
  delete unit.casting;

  const skill = skillById.get(skillId);
  if (!skill) return;
  const effects = skill.effects as readonly Effect[];
  const aim = resolveTacticTarget(state, unit, effects, undefined);
  if (!aim.ok) return;

  events.push({ e: 'uniqueSkillResolved', unit: unit.id, skill: skillId });
  applyEffects(state, aim.ctx, effects, `skill:${skillId}`, events);
  if (skill.scriptId) runSkillScript(state, skill.scriptId, aim.ctx, events);
}

/**
 * 절대시간을 `dt`만큼 진행시킨다. 그 사이의 SP 충전 · DoT · 지형 피해 · 지속시간 만료를
 * **시각 순서대로** 정산하고, 마지막에 모든 유닛의 WT를 dt만큼 깎는다.
 */
function advanceBy(state: BattleState, dt: Time, events: BattleEvent[]): void {
  const target = state.time + dt;

  for (const tick of collectTicks(state, target)) {
    if (isOver(state)) break;
    applyTick(state, tick, events);
  }

  // 사망·종료로 건너뛴 정산이 나중에 몰아서 터지지 않도록 기준점을 맞춰 둔다
  for (const u of Object.values(state.units)) {
    for (const st of u.statuses) {
      if (isPeriodic(st)) {
        const last = st.lastTickedAt ?? state.time;
        st.lastTickedAt = last + Math.floor((target - last) / st.period) * st.period;
      }
    }
  }
  for (const tile of state.terrain) {
    const p = terrainPeriodOf(tile);
    tile.lastTickedAt += Math.floor((target - tile.lastTickedAt) / p) * p;
  }
  // 때가 된 불은 꺼진다 — 정산이 다 끝난 뒤에 지운다(꺼지는 시각에는 정산이 없다)
  for (let i = state.terrain.length - 1; i >= 0; i--) {
    const tile = state.terrain[i]!;
    if (tile.expiresAt === undefined || tile.expiresAt > target) continue;
    state.terrain.splice(i, 1);
    events.push({ e: 'terrainChanged', pos: { ...tile.pos }, terrain: null });
  }

  for (const u of aliveUnits(state)) u.wt = Math.max(0, u.wt - dt);
  state.time = target;
  events.push({ e: 'timeAdvanced', to: target });
  checkTimeLimit(state, events);
}

/**
 * 다음 제어권까지 절대시간을 진행시킨다 (GDD §3.3 루프의 1~3단계).
 *
 * `scout` 단계에서 호출하면 전투를 시작한다 — 정찰 15초는 서버가 재는 실시간이고,
 * 엔진은 시계를 갖지 않으므로 방(room)이 타이머 만료 시 이 함수를 부른다.
 */
export function advanceTime(state: BattleState): { state: BattleState; events: BattleEvent[] } {
  const s = cloneState(state);
  const events: BattleEvent[] = [];

  if (s.phase === 'scout') {
    s.phase = 'running';
    events.push({ e: 'phaseChanged', phase: 'running' });
  }
  if (s.phase !== 'running') throw new Error(`advanceTime은 running 단계에서만 쓴다 (현재 ${s.phase})`);

  /*
   * **누군가 제어권을 얻을 때까지 반복한다.**
   *
   * 한 번만 진행시키면 안 되는 이유: WT가 0에 닿으려던 유닛이 그 진행 구간에서 죽을 수 있다
   * (도트·지형·곽가 「유언계책」의 지연 사망). 그러면 WT 0인 유닛이 아무도 없어
   * 제어권을 못 주고, 호출자는 "활성 유닛 없음"을 받아 전투가 그대로 멈춘다.
   * 실제로 자동 대전 5000판 중 3판이 이 상태로 정지했다.
   */
  while (!isOver(s)) {
    const alive = aliveUnits(s);
    if (alive.length === 0) {
      checkEnd(s, events);
      break;
    }
    const dt = Math.min(...alive.map((u) => u.wt));
    if (dt > 0) advanceBy(s, dt, events);
    if (isOver(s)) break;

    grantControl(s, events);
    if (s.activeUnit) break;
    // 여기 왔다면 차례를 받을 유닛이 진행 중에 죽은 것이다. 다음 유닛까지 계속 진행한다.
  }
  return commit(s, events);
}

/**
 * WT 0인 유닛에게 제어권을 준다. 여럿이면 **동점 순번**(`turnRank`)이 작은 쪽이다
 * (GDD §3.3 · 2026-09-27). 예전에는 여기서 난수를 뽑았다 — 그러면 순서 판이 동점을
 * 미리 적을 수 없다.
 */
function grantControl(state: BattleState, events: BattleEvent[]): void {
  const ready = aliveUnits(state)
    .filter((u) => u.wt === 0)
    .sort(byTurnRank);
  if (ready.length === 0) return;

  const chosen = ready[0]!;

  /*
   * **시전 지연이 여기서 끝난다** — 효과는 제어권을 주기 **직전에** 발동한다
   * (2026-09-07). 「효과가 발휘되면서 자기 턴이 돌아온다」가 이 두 줄의 순서다.
   *
   * 발동이 판을 끝낼 수 있다(장료 「장료지제」가 마지막 적을 친다) — 그러면
   * 제어권을 주지 않고 물러난다. `advanceTime()`의 반복문이 `activeUnit`이
   * 비어 있는 것을 보고 알아서 이어 간다.
   */
  if (chosen.casting) {
    resolveCasting(state, chosen, events);
    if (isOver(state) || !chosen.alive) return;
  }

  state.activeUnit = chosen.id;
  state.activeTurn = { moved: false, acted: false, usedUniqueSkill: false };
  state.controlStartedAtMs = null;
  state.phase = 'control';
  events.push({ e: 'phaseChanged', phase: 'control' }, { e: 'controlGranted', unit: chosen.id });
}

/**
 * 턴을 마친다 (GDD §3.3 루프의 4단계).
 * 절대시간을 1 진행시켜 같은 시각에 무한히 머무는 것을 막고, WT를 기준값으로 되돌린다.
 */
function endTurn(state: BattleState, events: BattleEvent[], forceWt?: Time): void {
  const unit = state.activeUnit ? state.units[state.activeUnit] : undefined;
  if (!unit) return;

  // 「삼고초려」로 걸린 영구 조종(uses === null)은 턴을 써도 풀리지 않는다
  if (unit.control && unit.control.uses !== null && unit.control.until === undefined) {
    unit.control.uses -= 1;
    if (unit.control.uses <= 0) {
      delete unit.control;
      events.push({ e: 'controlChanged', unit: unit.id, by: null });
    }
  }

  advanceBy(state, FORMULA.turnEndTimeStep, events);
  if (unit.alive) {
    /*
     * **시전 턴은 기준값을 안 쓴다** — `forceWt`(고유기술의 `castDelay`)로 고정한다.
     *
     * 보정(「병귀신속」·「신속」)을 얹지 않는 것은 규칙이 아니라 **구조적으로
     * 만날 일이 없어서**다: 보정을 만드는 것이 그 둘뿐인데 지연 대상이 아니고,
     * 고유기술은 1인 1기라 한 장수가 둘을 함께 가질 수 없다. 그래도 얹지 않는
     * 쪽으로 적어 둔다 — 얹으면 30 − 50 = 0이 되어 지연이 통째로 사라진다.
     */
    // 지속형 보정(「병귀신속」·「신속」)은 기준값에 더해지고, 한 턴을 소진한다
    const bonus = (unit.wtModifiers ?? []).reduce((n, m) => n + m.delta, 0);
    // 절영 — 「HP 절반 이하면 −15로 **바뀐다**」. `wtBase`에 이미 든 −10과의
    // 차이만 얹는다(합산이 아니다)
    unit.wt = forceWt ?? Math.max(0, unit.wtBase + bonus + wtHeldAdjust(unit));
    if (unit.wtModifiers) {
      for (const m of unit.wtModifiers) m.turnsLeft -= 1;
      unit.wtModifiers = unit.wtModifiers.filter((m) => m.turnsLeft > 0);
      if (unit.wtModifiers.length === 0) delete unit.wtModifiers;
    }
    events.push({ e: 'wtChanged', unit: unit.id, to: unit.wt, reason: 'turnEnd' });
  }
  events.push({ e: 'turnEnded', unit: unit.id });

  state.activeUnit = null;
  state.activeTurn = null;
  state.controlStartedAtMs = null;
  if (!isOver(state)) {
    state.phase = 'running';
    events.push({ e: 'phaseChanged', phase: 'running' });
  }
}

// ═══════════════════════════════════════════════════════════════
// 4. 검증 (GDD §3.4)
// ═══════════════════════════════════════════════════════════════

/**
 * 배치 단계에서 **옮길 수 없는** 유닛의 자리 — 도적떼 방어전의 파수꾼 King(성채 한가운데)뿐이다.
 * 옮길 수 있으면 `null`.
 */
export function fixedDeployPos(state: BattleState, unit: UnitState): Vec2 | null {
  if (state.scenario === 'raid' && unit.side === GUARD_SIDE && unit.piece === 'King') return { ...RAID_CASTLE_CENTER };
  return null;
}

/**
 * 배치 단계에서 이 유닛을 **옮겨 놓을 수 있는 칸** — 제 진영의 빈 칸. 고정된 유닛은 없다.
 *
 * 화면이 칠하는 칸이 곧 이것이고, 화면은 **이 안의 칸만** `deploy`로 보낸다 — 진영을 화면이
 * 다시 계산하면 성채의 King처럼 엔진이 따로 막는 자리를 칠해 놓고, 누르는 순간 거부된다
 * (로컬 판정 주체는 거부를 UI 버그로 보고 던진다).
 */
export function deployCellsFor(state: BattleState, unitId: UnitId): Vec2[] {
  const unit = state.units[unitId];
  if (!unit?.alive || fixedDeployPos(state, unit)) return [];
  const zone = deployZoneOf(state, unit.side);
  const taken = new Set(Object.values(state.units)
    .filter((u) => u.alive && u.id !== unitId)
    .map((u) => `${u.pos.x},${u.pos.y}`));
  const out: Vec2[] = [];
  for (let y = zone.y0; y <= zone.y1; y++) {
    for (let x = zone.x0; x <= zone.x1; x++) {
      if (!taken.has(`${x},${y}`)) out.push({ x, y });
    }
  }
  return out;
}

/** 부작용 없는 검사. UI 버튼 활성화 판정에도 그대로 쓴다. */
export function validate(state: BattleState, side: Side, intent: Intent): ValidationResult {
  if (state.phase === 'finished') return no('이미 끝난 전투다');
  if (intent.t === 'surrender') return ok;
  // 일기토 · 설전 — 상대 차례에 상대가 내는 의도(답 · 패 · 도망)가 있어 제어 단계 검사 앞에서 가른다 (GDD §3.11)
  if (isDuelIntent(intent)) return validateDuel(state, side, intent);

  if (intent.t === 'deploy' || intent.t === 'ready') {
    if (state.phase !== 'deploy') return no('배치 단계가 아니다');
    if (state.ready[side]) return no('이미 준비를 마쳤다');
    if (intent.t === 'ready') return ok;

    const mine = unitsOf(state, side);
    if (intent.placements.length !== mine.length) return no('모든 유닛을 배치해야 한다');
    const zone = deployZoneOf(state, side);
    const seen = new Set<string>();
    for (const p of intent.placements) {
      const unit = state.units[p.unit];
      if (!unit || unit.side !== side) return no(`내 유닛이 아니다: ${p.unit}`);
      if (!inBounds(p.pos, state.boardSize) || !inZone(zone, p.pos)) return no(`진영 밖이다: ${p.unit}`);
      // 도적떼 방어전 — 파수꾼 King은 성채 한가운데에 **고정**이다 (GDD §5.11)
      const fixed = fixedDeployPos(state, unit);
      if (fixed && !samePos(p.pos, fixed)) return no('파수꾼 King은 성채 한가운데에 선다');
      const k = `${p.pos.x},${p.pos.y}`;
      if (seen.has(k)) return no('같은 칸에 둘 이상 배치할 수 없다');
      seen.add(k);
    }
    return ok;
  }

  if (state.phase !== 'control' || !state.activeUnit) return no('제어 단계가 아니다');
  const unit = state.units[state.activeUnit]!;
  const turn = state.activeTurn!;

  if (intent.t === 'forceSkipTurn') {
    // 상대가 20초를 넘겼을 때 노출되는 버튼이므로 제어권자 본인은 누를 수 없다.
    // 20초 경과 여부는 실시간이라 엔진이 알 수 없다 — 서버가 controlStartedAtMs로 막는다.
    return controllingSide(state, unit) === side ? no('자기 차례는 넘길 수 없다') : ok;
  }
  if (controllingSide(state, unit) !== side) return no('내 차례가 아니다');

  switch (intent.t) {
    case 'move': {
      if (turn.moved) return no('이미 이동했다');
      if (turn.acted) return no('행동을 마친 뒤에는 이동할 수 없다');
      return legalMovesFor(state, unit.id).some((p) => samePos(p, intent.to)) ? ok : no('갈 수 없는 칸이다');
    }
    case 'undoMove':
      return turn.undo ? ok : no('되돌릴 이동이 없다');
    case 'attack': {
      if (turn.acted) return no('이미 행동했다');
      if (unit.control?.mode === 'moveOnly') return no('조종당하는 중 — 이동만 가능하다');
      const legal = new Set(legalTargetsFor(state, unit.id));
      const maxTargets = getPiece(unit.piece).maxTargets;
      if (intent.targets.length === 0) return no('대상이 없다');
      if (intent.targets.length > maxTargets) return no(`${unit.piece}는 최대 ${maxTargets}명까지 공격한다`);
      if (new Set(intent.targets).size !== intent.targets.length) return no('같은 대상을 중복 지정했다');
      for (const t of intent.targets) if (!legal.has(t)) return no(`공격 범위 밖이다: ${t}`);
      return ok;
    }
    case 'meditate':
      if (turn.acted) return no('이미 행동했다');
      if (unit.control && unit.control.mode !== 'withTactics') return no('조종당하는 중에는 명상할 수 없다');
      return unit.mp >= unit.maxMp ? no('MP가 이미 최대다') : ok;
    case 'endTurn':
      return ok;
    case 'castTactic': {
      if (turn.acted) return no('이미 행동했다');
      if (unit.control && unit.control.mode !== 'withTactics') return no('조종당하는 중에는 책략을 쓸 수 없다');
      if (hasStatus(unit, 'silence')) return no('침묵 상태다');
      if (!unit.tactics.includes(intent.tactic)) return no('습득하지 않은 책략이다');
      const def = tacticById.get(intent.tactic);
      if (!def) return no(`알 수 없는 책략: ${intent.tactic}`);
      if (unit.mp < tacticMpCost(unit, intent.tactic)) return no('MP가 모자란다');
      const aim = actingAs(unit, effectSide(state, unit), () => resolveTacticTarget(state, unit, def.effects as readonly Effect[], intent.target));
      return aim.ok ? ok : no(aim.reason);
    }
    /*
     * **아이템은 차례를 끝내지 않는다** (2026-11-28 기획자 — 2026-09-23의 「책략과 같은 행동 칸」을 뒤집음).
     *
     * 행동(공격 · 책략 · 명상) **전이면** 이동 전이든 뒤든 쓰고, 쓴 뒤에 이동 · 행동을 그대로 한다 — 한 판에 한 번
     * (`itemUsed`)이라 「아이템으로 한 번 치고 또 공격」이 한 번 가능하다. 시간제 아이템(3일간 WT −10 …)이 차례 하나를
     * 쓰면 되찾는 것보다 잃는 것이 커서 바꿨다. 침묵(`silence`)은 **안 막는다**: 책략·환술을 막는 것이지
     * 탕약을 삼키는 것까지 막는 상태가 아니다.
     */
    case 'useItem': {
      if (turn.acted) return no('이미 행동했다');
      if (unit.control && unit.control.mode !== 'withTactics') return no('조종당하는 중에는 아이템을 쓸 수 없다');
      const item = usableItemOf(unit);
      if (!item) return no('쓸 수 있는 아이템이 없다');
      const aim = actingAs(unit, effectSide(state, unit), () => resolveTacticTarget(state, unit, item.effects as readonly Effect[], intent.target));
      return aim.ok ? ok : no(aim.reason);
    }
    case 'castUniqueSkill': {
      // 고유기술은 턴 맨 앞의 별도 단계다 — 행동 선택지가 아니라서 acted를 소비하지 않지만,
      // 이동한 뒤에는 쓸 수 없다 (GDD §3.4).
      if (turn.usedUniqueSkill) return no('이번 턴에 이미 고유기술을 썼다');
      // 고유기술 · 일기토 · 설전은 차례 맨 앞의 같은 칸 — 셋 중 하나만 (GDD §3.11 R3)
      if (turn.challenged) return no('이번 차례에 이미 일기토 · 설전을 걸었다');
      if (turn.moved || turn.acted) return no('고유기술은 이동 전에만 쓸 수 있다');
      if (unit.control) return no('조종당하는 중에는 고유기술을 쓸 수 없다');
      if (unit.uniqueSkillUses <= 0) return no('남은 사용 횟수가 없다');
      // 조조 「영웅론」 — 횟수를 건드리지 않고 여기서만 막는다(차동풍으로 돌려받아도 막힌다)
      if (hasStatus(unit, 'skillSealed')) return no('고유기술이 봉인됐다');

      const officer = combatantById.get(unit.officer)!;
      if (!officer.uniqueSkill) return no('고유기술이 없는 장수다');
      const skill = skillById.get(officer.uniqueSkill);
      if (!skill) return no(`알 수 없는 고유기술: ${officer.uniqueSkill}`);
      const cost = uniqueSkillCost(unit)!;
      if (state.sp[unit.side] < cost) return no(`SP가 모자란다 (${cost} 필요)`);
      if (skill.scriptId && !hasSkillScript(skill.scriptId)) return no(`아직 구현되지 않은 고유기술: ${skill.name}`);
      if (!skill.effects.length && !skill.scriptId) return no(`아직 구현되지 않은 고유기술: ${skill.name}`);

      const aim = resolveTacticTarget(state, unit, skill.effects as readonly Effect[], intent.target);
      return aim.ok ? ok : no(aim.reason);
    }
    default:
      return no(`알 수 없는 의도: ${(intent as Intent).t}`);
  }
}

// ═══════════════════════════════════════════════════════════════
// 8. 적용
// ═══════════════════════════════════════════════════════════════

/**
 * 작업용 사본을 뜬다. 입력 상태는 절대 건드리지 않는다.
 *
 * `log`만 얕게 복사한다 — 이벤트는 만들고 나면 바뀌지 않는 값이라 참조를 나눠 가져도 안전하다.
 * 로그까지 `structuredClone`에 태우면 호출 비용이 로그 길이에 비례해서
 * 긴 전투가 O(턴²)이 된다. 자동 대전을 수천 판 돌려야 하므로(HANDOFF §7 5번) 여기서 갈린다.
 */
function cloneState(state: BattleState): BattleState {
  const { log, ...rest } = state;
  const copy = structuredClone(rest) as BattleState;
  copy.log = log.slice();
  return copy;
}

/**
 * 시전 이벤트(`tacticCast` · `uniqueSkillCast` · `itemUsed`)에 실을 **겨눈 장수** (전투 UI 개편 4단계, 2026-10-06).
 *
 * 적 차례의 맥락 판이 「지목된 대상」 카드를 띄우는 근거다(pptx 97쪽). 온라인에서는 상대의 의도가
 * 오지 않고 이벤트만 오므로, 대상은 이벤트에 있어야 한다. 칸을 겨눈 것(함정 등)과 대상이 없는 것은
 * 필드를 아예 안 싣는다 — 카드가 뜰 장수가 없다.
 */
function aimedAt(ctx: { targetUnit?: UnitState }): { target?: UnitId } {
  return ctx.targetUnit ? { target: ctx.targetUnit.id } : {};
}

function commit(state: BattleState, events: BattleEvent[]): { state: BattleState; events: BattleEvent[] } {
  // 튜토리얼 판의 목표 — 수와 시간 진행이 **모두** 여기를 지난다(판정 자리가 하나다)
  checkGoals(state, events);
  state.log.push(...events);
  return { state, events };
}

/**
 * 의도를 검증하고 적용해 새 상태와 이벤트를 돌려준다.
 * 검증에 실패하면 던진다 — 서버는 `validate()`로 먼저 거른다.
 */
export function apply(state: BattleState, side: Side, intent: Intent): { state: BattleState; events: BattleEvent[] } {
  const check = validate(state, side, intent);
  if (!check.ok) throw new Error(`잘못된 의도(${side}, ${intent.t}): ${check.reason}`);

  const s = cloneState(state);
  const events: BattleEvent[] = [];

  if (isDuelIntent(intent)) {
    applyDuel(s, side, intent, events);
    return commit(s, events);
  }

  switch (intent.t) {
    case 'surrender':
      // 대결 도중의 항복 — 대결은 결말 없이 사라진다(판이 끝났다)
      delete s.duel;
      endBattle(s, other(side), 'surrender', events);
      break;

    case 'deploy': {
      for (const p of intent.placements) s.units[p.unit]!.pos = { ...p.pos };
      events.push({ e: 'deployed', side, placements: intent.placements.map((p) => ({ ...p, pos: { ...p.pos } })) });
      break;
    }

    case 'ready': {
      s.ready[side] = true;
      events.push({ e: 'ready', side });
      if (s.ready.P1 && s.ready.P2) {
        s.phase = 'scout';
        events.push({ e: 'phaseChanged', phase: 'scout' });
      }
      break;
    }

    case 'move': {
      const unit = s.units[s.activeUnit!]!;
      const from = unit.pos;

      /*
       * 「자유이동」이 1회 소모형이면(여포 「인중여포 마중적토」) 여기서 깎는다.
       *
       * **마스크 밖으로 갔을 때만** 깎는다 — 원래도 갈 수 있던 한 칸을 움직였다고
       * 「맵 어디든 한 번」이 날아가면 함정이 된다. 감녕 「백기겁위영」은 지속형이라
       * `charges`가 없고, `consumeCharge`가 그런 상태는 건드리지 않는다.
       */
      const free = findStatus(unit, 'freeMove');
      const spent = free?.charges !== undefined
        && !maskMovesFor(s, unit.id).some((p) => samePos(p, intent.to));
      if (spent) consumeCharge(unit, free!, events);

      unit.pos = { ...intent.to };
      s.activeTurn!.moved = true;
      events.push({ e: 'moved', unit: unit.id, from, to: unit.pos });
      // 군량고 탈취 — 위치가 바뀌는 자리는 여기 하나다(넉백 · 순간이동 효과가 없다)
      checkSupplyTaken(s, unit, events);
      crossWire(s, unit, from, events);
      // 자리 말고 아무것도 안 바뀌었을 때만 되돌릴 수 있다 (`TurnProgress.undo`)
      if (!spent && events.length === 1 && s.activeTurn) s.activeTurn.undo = { ...from };
      break;
    }

    case 'undoMove': {
      const unit = s.units[s.activeUnit!]!;
      const from = unit.pos;
      unit.pos = { ...s.activeTurn!.undo! };
      s.activeTurn!.moved = false;
      delete s.activeTurn!.undo;
      events.push({ e: 'moved', unit: unit.id, from, to: unit.pos, undo: true });
      break;
    }

    case 'attack': {
      const unit = s.units[s.activeUnit!]!;
      s.activeTurn!.acted = true;
      for (const id of intent.targets) {
        if (isOver(s)) break;
        const target = s.units[id]!;
        if (!target.alive) continue; // 여러 명을 치는 기물이면 첫 대상이 죽어도 두 번째는 유효하다 (지금은 전 기물 1명)
        resolveAttack(s, unit, target, events);
      }
      if (!s.winner) endTurn(s, events);
      break;
    }

    case 'castTactic': {
      const unit = s.units[s.activeUnit!]!;
      const def = tacticById.get(intent.tactic)!;
      const effects = def.effects as readonly Effect[];
      const as = effectSide(s, unit);
      const aim = actingAs(unit, as, () => resolveTacticTarget(s, unit, effects, intent.target));
      if (!aim.ok) throw new Error(`책략 대상이 잘못됐다: ${aim.reason}`);

      // 환술은 저항당해도 MP를 소모한다 (GDD §3.7 확정)
      const cost = tacticMpCost(unit, intent.tactic);
      unit.mp -= cost;
      s.activeTurn!.acted = true;
      if (cost > 0) events.push({ e: 'mpChanged', unit: unit.id, delta: -cost, reason: `tactic:${def.id}` });

      const casterIntellect = officerStats(unit).intellect;
      const target = aim.ctx.targetUnit;
      // 갈래 셋 — 지형 · 지원 · 환술. **지형을 먼저 본다**(지형 책략도 계열은
      // 지원이라 순서를 뒤집으면 지형이 영영 안 걸린다). 표시용 `illusionChance()`가
      // 같은 순서로 갈라져 있어야 확인창의 숫자와 실제 판정이 안 어긋난다.
      // 설전 효과(`tacticSure`)면 지형 · 지원은 굴리지 않고 걸린다 — 환술은 결계만 보고 걸린다(`illusionSucceeds`의 「반드시」 자리)
      const sure = tacticSure(unit);
      const resisted = sure && def.school === 'support' ? false
        : isTerrainTactic(def)
        ? !terrainSucceeds((rate) => roll(s, rate), casterIntellect)
        : def.school === 'support'
          ? !supportSucceeds(
            (rate) => roll(s, rate),
            casterIntellect,
            target ? officerStats(target).intellect : casterIntellect,
          )
          : !illusionSucceeds(
            (rate) => roll(s, rate),
            casterIntellect,
            target,
            target ? officerStats(target).intellect : 0,
            hasStatus(unit, 'illusionAlways') || sure,
          );
      events.push({ e: 'tacticCast', unit: unit.id, tactic: intent.tactic, resisted, ...aimedAt(aim.ctx) });
      if (!resisted) actingAs(unit, as, () => applyEffects(s, aim.ctx, effects, `tactic:${def.id}`, events));
      if (!isOver(s)) endTurn(s, events);
      break;
    }

    case 'castUniqueSkill': {
      const unit = s.units[s.activeUnit!]!;
      const skill = skillById.get(combatantById.get(unit.officer)!.uniqueSkill!)!;
      const effects = skill.effects as readonly Effect[];
      const aim = resolveTacticTarget(s, unit, effects, intent.target);
      if (!aim.ok) throw new Error(`고유기술 대상이 잘못됐다: ${aim.reason}`);

      s.sp[unit.side] -= uniqueSkillCost(unit)!;
      unit.uniqueSkillUses -= 1;
      delete unit.freeUniqueSkill;   // 차동풍이 준 SP 0은 한 번뿐이다
      s.activeTurn!.usedUniqueSkill = true;
      events.push(
        { e: 'spChanged', side: unit.side, to: s.sp[unit.side] },
        { e: 'uniqueSkillCast', unit: unit.id, skill: skill.id as SkillId, ...aimedAt(aim.ctx) },
      );

      /*
       * **시전 지연**(2026-09-07) — `castDelay > 0`이면 효과를 지금 걸지 않는다.
       *
       * 그 자리에서 턴이 끝나고 WT가 `castDelay`로 고정된다. 그 시간이 지나
       * 자기 차례가 돌아오는 순간 `resolvePendingSkill()`이 효과를 걸고,
       * 지속시간도 그때부터 센다. 어느 기술에 걸리는지는 **데이터가 정한다**
       * (`tools/extract_data.py`의 `SKILL_CAST_DELAY`) — 엔진은 값만 읽는다.
       *
       * 예약 시각은 `endTurn()`이 진행시킨 뒤의 `s.time` 기준이다. 턴 종료가
       * 절대시간을 1 밀므로(`turnEndTimeStep`) 미리 계산해 두면 1만큼 어긋난다.
       */
      const delay = skill.castDelay;
      if (delay > 0) {
        // 표식을 **먼저** 세운다 — `endTurn()`이 진행시키는 1틱에서 도트·지형으로
        // 죽을 수 있고, 그때 `damageUnit()`이 이 표식을 보고 무산시켜야 한다.
        unit.casting = skill.id as SkillId;
        endTurn(s, events, delay);
        break;
      }

      applyEffects(s, aim.ctx, effects, `skill:${skill.id}`, events);
      if (skill.scriptId) runSkillScript(s, skill.scriptId, aim.ctx, events);
      // 턴을 소비하지 않는다 — 이어서 이동·행동을 할 수 있다 (GDD §3.4)
      break;
    }

    /*
     * **아이템은 데이터가 정한다** — `marketItems.json`의 `effects`(Effect DSL)를
     * 그대로 돌린다. 엔진에 품목별 갈래가 없으므로 새 아이템은 추출기만 고치면
     * 붙는다(책략·고유기술과 같은 규약).
     *
     * **무엇을 썼는지 다시 안 묻는다** — 계정 쪽은 「참전하면 소모」(2026-09-23
     * 기획자 확정)라 환불이 없다. `itemUsed`는 **한 판에 한 번**만 쓰게 막는
     * 자리일 뿐이고 정산을 가르지 않는다.
     */
    case 'useItem': {
      const unit = s.units[s.activeUnit!]!;
      const item = usableItemOf(unit)!;
      const effects = item.effects as readonly Effect[];
      const as = effectSide(s, unit);
      const aim = actingAs(unit, as, () => resolveTacticTarget(s, unit, effects, intent.target));
      if (!aim.ok) throw new Error(`아이템 대상이 잘못됐다: ${aim.reason}`);

      unit.itemUsed = true;
      delete s.activeTurn!.undo;   // 무언가 했으면 이동은 못 되돌린다
      events.push({ e: 'itemUsed', unit: unit.id, item: item.id, ...aimedAt(aim.ctx) });
      actingAs(unit, as, () => applyEffects(s, aim.ctx, effects, `item:${item.id}`, events));
      // 차례를 끝내지 않는다(위 `validate`의 주석) — 쓴 장수가 아이템의 반격에 쓰러졌으면 그 차례는 끝이다
      if (!isOver(s) && !unit.alive) endTurn(s, events);
      break;
    }

    case 'meditate': {
      const unit = s.units[s.activeUnit!]!;
      const gained = Math.min(FORMULA.meditateMp, unit.maxMp - unit.mp);
      unit.mp += gained;
      s.activeTurn!.acted = true;
      events.push({ e: 'mpChanged', unit: unit.id, delta: gained, reason: 'meditate' });
      endTurn(s, events);
      break;
    }

    case 'endTurn':
      endTurn(s, events);
      break;

    /*
     * **먼저 `SKIP_TO_WIN`번 누른 쪽이 이긴다** (GDD §3.3 · §3.9 · §5-67).
     *
     * 20초가 정말 지났는지는 **실시간이라 엔진이 알 수 없다** — 서버가
     * `controlStartedAtMs`로 막는다. 여기서 하는 일은 세는 것과, 다 세었을 때
     * 끝내는 것뿐이다.
     *
     * 결말은 **항복과 같이 적는다**(`surrender`) — 사실상 포기한 것이고,
     * 이탈 처리와 **같은 장치를 세 번째로 쓰는 것**이라 엔진에 새 결말이 늘지 않는다.
     * 끝내는 경우에는 `endTurn`을 부르지 않는다 — 이미 끝난 판의 WT를 되돌릴
     * 이유가 없고, `endBattle`이 단계를 `finished`로 옮긴다.
     */
    case 'forceSkipTurn': {
      s.skips[side] += 1;
      events.push({ e: 'turnSkipped', by: side, count: s.skips[side] });
      // 영웅결집은 넘긴 횟수를 사람마다 방이 센다(`rally-room.ts`) — 한 사람 때문에 편이 지지 않는다
      if (s.skips[side] >= SKIP_TO_WIN && s.scenario !== 'rally') endBattle(s, side, 'surrender', events);
      else endTurn(s, events);
      break;
    }

    default:
      throw new Error(`구현되지 않은 의도: ${(intent as Intent).t}`);
  }

  return commit(s, events);
}

/**
 * `types.ts`의 `RulesEngine` 계약 구현체. 서버·클라이언트는 이 객체 하나만 알면 된다.
 * 계약과 구현이 어긋나면 타입 검사에서 걸린다.
 */
export const engine: RulesEngine = {
  createBattle,
  validate,
  apply,
  advanceTime,
  legalMoves: legalMovesFor,
  legalTargets: legalTargetsFor,
  threatRange: threatRangeFor,
};
