/**
 * 수비군 방침 — 공성전의 수비군 AI가 따르는 행동 · 책략 · 고유기술 방침 (GDD §8.8 「단계 6에서 정한 것」, 2026-10-30)
 *
 * **방침은 부대에 붙는다**(`Squad.policy`) — 수비군을 다른 부대로 바꾸면 그 부대의 방침이 선다. 모드마다
 * 수비군이 달라 두 벌이 된다. 엔진이 읽는 모양(`DefensePolicy`)과 규칙 표(고를 수 있는 것 · 기본값)는
 * `@samchess/rules`의 `policy.ts`가 쥐고, 여기는 **계정에서 그 값을 내는 자리**다.
 *
 * ────────────────────────────────────────────────────────────────
 * 손대기 전에는 기본을 그때그때 낸다 ★
 * ────────────────────────────────────────────────────────────────
 *
 * 칸마다(행동 · 책략 · 고유기술) 저장된 값이 없으면 기본이다 — 그래서 장수가 레벨업해 새 책략을 배우면
 * 기본 방침에 저절로 들어간다. 사람이 저장하면 그 칸은 굳는다. 그 뒤 새로 쓸 수 있게 된 책략은
 * `newPolicyTactics()`가 알려 주고(레벨업을 마친 순간의 팝업), 본 것으로 적으면(`acknowledgePolicyTactics`) 그친다.
 *
 * **판에 싣는 값은 `resolvePolicy()` 하나가 낸다** — 장수가 빠져 성립하지 않는 줄을 빼고, 비어 있는 칸은 기본으로
 * 채운다. 화면은 성립하지 않는 줄을 지우지 않고 「쓸 수 없음」으로 보인다(`tacticRuleUsable` · `skillRuleUsable`).
 *
 * meta는 시계 · 난수를 안 읽는다.
 */

import { TACTICS, combatantById, skillById } from '@samchess/data';
import {
  CHANCE_STEPS, EXCLUDED_TACTICS, defaultAim, FORMULA, MAX_TACTIC_RULES, TACTIC_AIMS, POLICY_ROUTES, ROUTE_STANCES, skillAimsOf,
  defaultSkillRules, defaultStances, defaultTacticRules, stancesFor,
} from '@samchess/rules';
import type {
  DefensePolicy, DefenseStance, OfficerId, PieceType, PolicyRoute, RosterEntry, SkillAim, SkillRule, TacticAim, TacticId, TacticRule,
} from '@samchess/rules';
import { tacticsOf } from './profile.ts';
import { PIECE_TYPES } from './roster.ts';
import { squadById } from './squads.ts';
import type { PlayerProfile, Squad, SquadPolicy } from './types.ts';

const PIECES: readonly PieceType[] = ['King', 'Queen', 'Rock', 'Bishop', 'Knight', 'Pawn'];
const tacticDef = new Map(TACTICS.map((t) => [t.id, t]));

/** 방침 줄에 적을 수 있는 원본 책략인가 — 레벨업으로 배우는 16종에서 진화를 뺀 것 */
const policyTactic = (id: string): boolean => tacticDef.has(id) && !EXCLUDED_TACTICS.has(id);

/** 이 장수가 방침에 쓸 수 있는 원본 책략(배운 차례) — 태학 개량형도 원본으로 센다(성장 스택은 원본 id다) */
export function officerPolicyTactics(profile: PlayerProfile, officer: OfficerId): TacticId[] {
  const inst = profile.roster[officer];
  return inst ? tacticsOf(inst).filter(policyTactic) : [];
}

/** 부대가 방침에 쓸 수 있는 원본 책략 전부 */
export function squadPolicyTactics(profile: PlayerProfile, squad: Squad): Set<TacticId> {
  return new Set(squad.picks.flatMap((p) => officerPolicyTactics(profile, p.officer)));
}

const hasSkill = (officer: OfficerId): boolean => !!combatantById.get(officer)?.uniqueSkill;

/** 고유기술의 SP 비용 — 「SP 몇 이상」의 바닥(2026-12-05 기획자). 컬렉션 할인은 판에서만 붙으므로 데이터 값 */
export const skillSpCost = (officer: OfficerId): number | undefined =>
  skillById.get(combatantById.get(officer)?.uniqueSkill ?? '')?.spCost;
/** 「SP 몇 이상」의 천장 — 수성전 판의 SP 상한 */
export const SKILL_SP_MAX: number = FORMULA.battleSpCap;

/** 머리 판의 카드 차례(기물 차례 King · Rock · Bishop · Knight · Queen · Pawn) — 고유기술 순위의 같은 등급 안 차례 */
const cardOrder = (squad: Squad): OfficerId[] => PIECE_TYPES.flatMap((pc) => squad.picks.filter((p) => p.piece === pc).map((p) => p.officer));

/** [책략] 탭이 열리는가 — 수비군에 Lv2 이상이 한 명이라도 있다 (pptx 120쪽) */
export const tacticsTabOpen = (profile: PlayerProfile, squad: Squad): boolean =>
  squad.picks.some((p) => (profile.roster[p.officer]?.level ?? 0) >= 2);

/** [고유기술] 탭이 열리는가 — 수비군에 고유기술을 가진 장수가 있다 (pptx 122쪽) */
export const skillsTabOpen = (squad: Squad): boolean => squad.picks.some((p) => hasSkill(p.officer));

/**
 * 기본 방침 — 행동은 편성 순서, 고유기술은 등급 순. **책략은 비어 있다** — 수비군 설정에서 1 · 2 · 3순위에 등록한 책략만 쓴다
 * (2026-12-04 기획자 — 지정한 적이 없으면 칸이 빈 채로 보인다). 계정이 없는 명단(`entriesDefaultPolicy`)은 예전처럼 표에서 낸다
 */
export function defaultPolicy(_profile: PlayerProfile, squad: Squad): DefensePolicy {
  return {
    stances: defaultStances(squad.picks.map((p) => p.piece)),
    tactics: [],
    skills: defaultSkillRules(cardOrder(squad)),
  };
}

/**
 * 계정이 없는 명단(AI 단계전의 공성전 상대, `ladder.ts`)의 기본 방침 — `defaultPolicy`와 같은 세 규칙을 명단의 책략으로.
 */
export function entriesDefaultPolicy(entries: readonly RosterEntry[]): DefensePolicy {
  return {
    stances: defaultStances(entries.map((e) => e.piece)),
    tactics: defaultTacticRules(new Set(entries.flatMap((e) => e.tactics).filter(policyTactic))),
    skills: defaultSkillRules(entries.map((e) => e.officer)),
  };
}

/**
 * 화면이 그리는 방침 — 칸마다 저장된 것, 없으면 기본. **성립하지 않는 줄도 그대로 둔다**(화면이 「쓸 수 없음」으로 보인다).
 */
export function effectivePolicy(profile: PlayerProfile, squad: Squad): DefensePolicy {
  const base = defaultPolicy(profile, squad);
  const own = squad.policy;
  const stances = { ...base.stances, ...pickStances(squad, own?.stances) };
  return {
    stances,
    ...withRoutes(squad, stances, own?.routes),
    tactics: own?.tactics ? own.tactics.map((r) => ({ ...r })) : base.tactics,
    skills: skillOrder(base.skills, own?.skills),
  };
}

/**
 * 고유기술 줄의 차례 — 저장된 차례가 이긴다(「사용 우선순위」를 사람이 바꾼다, 2026-12-05 기획자). 저장된 줄 가운데 지금 수성군에 없는 장수는 빼고,
 * 저장 뒤 새로 들어온 고유기술 장수는 기본 차례(S → A → B → E · 카드 차례)대로 꼬리에 붙는다. 저장된 줄의 설정(SP 하한 등)은 그대로 실린다
 */
function skillOrder(base: readonly SkillRule[], own: readonly SkillRule[] | undefined): SkillRule[] {
  const here = new Map(base.map((r) => [r.officer, r]));
  const kept = (own ?? []).filter((o) => here.has(o.officer)).map((o) => ({ ...here.get(o.officer)!, ...o }));
  const seen = new Set(kept.map((r) => r.officer));
  return [...kept, ...base.filter((r) => !seen.has(r.officer))];
}

/**
 * 길 — 길을 고를 수 있는 행동(점령 · 진군 · 암살)의 기물만, C가 아닌 것만 남긴다. 남는 것이 없으면 칸을 안 싣는다
 * (길 없는 방침은 예전 판과 모양까지 같다)
 */
function withRoutes(
  squad: Squad, stances: Partial<Record<PieceType, DefenseStance>>, raw: Partial<Record<PieceType, PolicyRoute>> | undefined,
): { routes?: Partial<Record<PieceType, PolicyRoute>> } {
  const out: Partial<Record<PieceType, PolicyRoute>> = {};
  for (const p of squad.picks) {
    const r = raw?.[p.piece];
    const st = stances[p.piece];
    if (r && r !== 'C' && st && ROUTE_STANCES.includes(st)) out[p.piece] = r;
  }
  return Object.keys(out).length > 0 ? { routes: out } : {};
}

/** 화면이 그리는 길 — 저장된 것이 없으면 C */
export const routeOf = (policy: DefensePolicy, piece: PieceType): PolicyRoute => policy.routes?.[piece] ?? 'C';

/** 이 부대의 기물이 고를 수 있는 행동만 남긴다 */
function pickStances(
  squad: Squad, raw: Partial<Record<PieceType, DefenseStance>> | undefined,
): Partial<Record<PieceType, DefenseStance>> {
  const out: Partial<Record<PieceType, DefenseStance>> = {};
  for (const p of squad.picks) {
    const st = raw?.[p.piece];
    if (st && stancesFor(p.piece).includes(st)) out[p.piece] = st;
  }
  return out;
}

/** 책략 줄이 지금 판에 실릴 수 있는가 — 특정 장수면 그 장수가 부대에 있고 그 책략을 안다, 「누구든지」면 누군가 안다 */
export function tacticRuleUsable(profile: PlayerProfile, squad: Squad, rule: TacticRule): boolean {
  const casters = rule.caster ? squad.picks.filter((p) => p.officer === rule.caster) : squad.picks;
  return casters.some((p) => officerPolicyTactics(profile, p.officer).includes(rule.tactic));
}

/** 고유기술 줄이 지금 판에 실릴 수 있는가 — 그 장수가 부대에 있다 */
export const skillRuleUsable = (squad: Squad, rule: SkillRule): boolean =>
  squad.picks.some((p) => p.officer === rule.officer) && hasSkill(rule.officer);

/** **판에 싣는 값** — 성립하지 않는 줄을 뺀다. 수비군 스냅샷(`garrisonSnapshot`)이 부른다 */
export function resolvePolicy(profile: PlayerProfile, squad: Squad): DefensePolicy {
  const p = effectivePolicy(profile, squad);
  return {
    stances: p.stances,
    ...(p.routes ? { routes: p.routes } : {}),
    tactics: p.tactics.filter((r) => tacticRuleUsable(profile, squad, r)),
    skills: p.skills.filter((r) => skillRuleUsable(squad, r)),
    // 수비군 설정을 한 번도 저장하지 않았다 — 방침 대신 게임용 AI(방어형 · 공격형, 판의 시드로)가 둔다(2026-12-18 기획자)
    ...(squad.policy ? {} : { auto: true as const }),
  };
}

// ── 저장 ──────────────────────────────────────────────────────

/**
 * 저장할 모양으로 다듬는다 — 모르는 값 · 고를 수 없는 행동 · 20줄 넘는 꼬리 · 겹친 고유기술 줄을 버린다.
 * 되접기(`migrateProfile`)와 저장(`setSquadPolicy`)이 함께 부른다. 남는 것이 없으면 `undefined`.
 */
export function normalizePolicy(raw: unknown): SquadPolicy | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const out: SquadPolicy = {};

  if (r.stances && typeof r.stances === 'object') {
    const st: Partial<Record<PieceType, DefenseStance>> = {};
    for (const piece of PIECES) {
      const v = (r.stances as Record<string, unknown>)[piece];
      if (typeof v === 'string' && stancesFor(piece).includes(v as DefenseStance)) st[piece] = v as DefenseStance;
    }
    if (Object.keys(st).length > 0) out.stances = st;
  }

  if (r.routes && typeof r.routes === 'object') {
    const rt: Partial<Record<PieceType, PolicyRoute>> = {};
    for (const piece of PIECES) {
      const v = (r.routes as Record<string, unknown>)[piece];
      if (typeof v === 'string' && v !== 'C' && POLICY_ROUTES.includes(v as PolicyRoute)) rt[piece] = v as PolicyRoute;
    }
    if (Object.keys(rt).length > 0) out.routes = rt;
  }

  if (Array.isArray(r.tactics)) {
    const rules: TacticRule[] = [];
    for (const v of r.tactics) {
      if (!v || typeof v !== 'object') continue;
      const x = v as Record<string, unknown>;
      if (typeof x.tactic !== 'string' || !policyTactic(x.tactic)) continue;
      // 옛 줄의 사용 조건(`when`) · [사용 안 함] 줄(`off`)은 버린다 — 누구에게는 책략의 갈래(`TACTIC_AIMS`) 중 하나(2026-12-04).
      // 갈래는 그 책략의 것이고 기본(`defaultAim`)이 아닐 때만 적는다 — 없어진 갈래 · 기본과 같은 갈래는 버린다(2026-12-05)
      // 같은 장수 · 같은 책략의 줄이 여럿이어도 둔다 — 갈래 · 확률을 달리해 여러 순위에 세운다(2026-12-05 기획자)
      if (x.off === true) continue;
      const caster = typeof x.caster === 'string' && x.caster ? (x.caster as OfficerId) : null;
      const chance = typeof x.minChance === 'number' && CHANCE_STEPS.includes(x.minChance) ? x.minChance : undefined;
      rules.push({
        caster, tactic: x.tactic as TacticId,
        ...(chance !== undefined ? { minChance: chance } : {}),
        ...(typeof x.aim === 'string' && TACTIC_AIMS[x.tactic]?.includes(x.aim as TacticAim) && x.aim !== defaultAim(x.tactic as TacticId)
          ? { aim: x.aim as TacticAim } : {}),
      });
      if (rules.length >= MAX_TACTIC_RULES) break;
    }
    out.tactics = rules;
  }

  if (Array.isArray(r.skills)) {
    const rules: SkillRule[] = [];
    const seen = new Set<string>();
    for (const v of r.skills) {
      if (!v || typeof v !== 'object') continue;
      const x = v as Record<string, unknown>;
      if (typeof x.officer !== 'string' || seen.has(x.officer) || !hasSkill(x.officer as OfficerId)) continue;
      seen.add(x.officer);
      const officer = x.officer as OfficerId;
      // SP 하한 — 정수 · 비용 ~ 판의 SP 상한 밖이면 버린다(없으면 비용만 되면 쓴다)
      const cost = skillSpCost(officer) ?? 0;
      const minSp = typeof x.minSp === 'number' && Number.isInteger(x.minSp) && x.minSp >= cost && x.minSp <= SKILL_SP_MAX ? x.minSp : undefined;
      // 조건 — 그 기술의 갈래(`SKILL_AIMS`)이고 (A)가 아닐 때만 적는다. 옛 줄의 `when`(SP 충전 즉시 등)은 버린다(2026-12-05 — 줄은 (A)로 남는다)
      const aims = skillAimsOf(officer);
      const aim = typeof x.aim === 'string' && aims.includes(x.aim as SkillAim) && x.aim !== aims[0] ? (x.aim as SkillAim) : undefined;
      rules.push({ officer, ...(aim ? { aim } : {}), ...(minSp !== undefined ? { minSp } : {}) });
    }
    out.skills = rules;
  }

  if (Array.isArray(r.seenTactics)) {
    out.seenTactics = [...new Set(r.seenTactics.filter((t): t is string => typeof t === 'string' && policyTactic(t)))] as TacticId[];
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** 저장할 칸들 — 없는 칸은 건드리지 않고, `null`이면 그 칸을 지운다(= 기본으로 되돌린다, [방침 초기화]) */
export interface SquadPolicyDraft {
  stances?: Partial<Record<PieceType, DefenseStance>> | null;
  /** 행동의 길 — 화면은 행동 칸과 함께 넘긴다(행동을 초기화하면 `null`) */
  routes?: Partial<Record<PieceType, PolicyRoute>> | null;
  tactics?: TacticRule[] | null;
  skills?: SkillRule[] | null;
}

/**
 * 부대의 방침을 고친다. 책략 칸을 저장하면 **지금 쓸 수 있는 책략을 본 것으로 적는다**(`seenTactics`) —
 * 그 뒤 새로 배운 것만 팝업이 알린다. 없는 부대는 던진다(화면이 단추를 안 띄운다).
 */
export function setSquadPolicy(profile: PlayerProfile, squadId: string, draft: SquadPolicyDraft): PlayerProfile {
  const squad = squadById(profile, squadId);
  if (!squad) throw new Error(`없는 부대다: ${squadId}`);
  const merged: Record<string, unknown> = { ...squad.policy };
  for (const k of ['stances', 'routes', 'tactics', 'skills'] as const) {
    if (draft[k] === null) delete merged[k];
    else if (draft[k] !== undefined) merged[k] = draft[k];
  }
  if (draft.tactics !== undefined) merged.seenTactics = [...squadPolicyTactics(profile, squad)];
  const policy = normalizePolicy(merged);
  const next: Squad = { ...squad };
  if (policy) next.policy = policy;
  else delete next.policy;
  return { ...profile, squads: profile.squads.map((s) => (s.id === squadId ? next : s)) };
}

/**
 * 책략 방침을 저장해 둔 뒤 **새로 쓸 수 있게 된 책략** — 레벨업을 마친 순간의 팝업이 묻는다.
 * 손대지 않은 부대(기본이 그때그때 따라온다)는 언제나 빈 목록이다.
 */
export function newPolicyTactics(profile: PlayerProfile, squad: Squad): TacticId[] {
  if (!squad.policy?.tactics) return [];
  const seen = new Set(squad.policy.seenTactics ?? []);
  return [...squadPolicyTactics(profile, squad)].filter((t) => !seen.has(t));
}

/** 팝업을 닫으면 지금 쓸 수 있는 책략을 본 것으로 적는다 — 방침 줄은 안 바뀐다 */
export function acknowledgePolicyTactics(profile: PlayerProfile, squadId: string): PlayerProfile {
  const squad = squadById(profile, squadId);
  if (!squad?.policy?.tactics) return profile;
  const policy = normalizePolicy({ ...squad.policy, seenTactics: [...squadPolicyTactics(profile, squad)] })!;
  return { ...profile, squads: profile.squads.map((s) => (s.id === squadId ? { ...s, policy } : s)) };
}
