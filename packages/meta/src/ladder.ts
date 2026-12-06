/**
 * **나만의 AI 단계전 = AI 챌린지** (2026-12-01 부대 통합 4단계 결정 19 → **2026-12-06 기획자가 출발점을 바꿨다**).
 *
 * 초기에 사람이 없을 때를 위해 **야전 · 공성전마다 내 AI 방 하나**. 깰수록 단계가 오른다.
 *
 * | 단계 | 1 | 2 | 3 | … |
 * |---|---|---|---|---|
 * | 상대 | **D급 Lv1 다섯** — 전투력이 아주 낮은 군세 | 앞 상대 + 20 | 앞 상대 + 40 | +20씩 끝없이 |
 *
 * 옛 결정 19는 「내 전투력 −100에서 출발」이었다 — 이제 **내 전투력과 무관하게** 누구나 같은 바닥에서 출발한다.
 * - 1단계는 D급 장수 중 시드로 다섯(`makeGradeOpponent`), 그 뒤는 **바로 앞 상대의 전투력 + 20**을 목표로 다섯(`makeAiOpponent` — 가까운 값).
 *   앞 상대의 **실제** 값에 더하므로 오차가 쌓이지 않는다. 인원은 언제나 다섯(`LADDER_SIZE`) — 내 공격대가 셋이어도.
 * - **상대는 단계가 열릴 때 한 번 만들어 그 단계를 깰 때까지 고정**한다. 1단계는 그 갈래에 처음 들어온 순간(`matchLadder`),
 *   그 뒤는 앞 단계를 이긴 정산(`advanceLadder`)이 연다. **지면 · 비기면 같은 단계 · 같은 상대.** 60분 방치도 패배라 그대로다.
 * - 판은 AI 대전 그대로다 — 시작 · 덧붙이기 · 정산 · 60분 방치(`aiBattle.ts`). 상대 모양은 `opponent: 'ai'`라
 *   **전적 · 이력 · 랭킹엔 안 세고 누적 승리(`battleWins`, 증축 조건)엔 센다**(`applyBattleResult`). 참가비 = 내 부대 인원수(`spendGrain`),
 *   보상 = 보상표(센가 약한가 × 승패 — `rewardTier`가 판의 두 전투력으로).
 * - **공성전 갈래**는 수성전 판(성채 · 60일 수비 승)이고 상대는 **기본 방침**(`entriesDefaultPolicy`)대로 둔다. 상대 배치는 기본 배치.
 *
 * meta는 시계 · 난수를 안 읽는다 — 시드는 인자로 받는다.
 */
import { hash32 } from '@samchess/rules';
import type { OfficerId } from '@samchess/rules';
// `aiBattle.ts`의 정산이 이 모듈을 부르므로 거기서는 타입만 가져온다(모듈 고리)
import type { AiFail } from './aiBattle.ts';
import { entriesDefaultPolicy } from './garrisonPolicy.ts';
import { makeAiOpponent, makeGradeOpponent } from './match.ts';
import { toRosterEntries } from './roster.ts';
import { attackSquadOf } from './squads.ts';
import type { AiBattleState, LadderFoe, LadderKind, LadderStage, PlayerProfile } from './types.ts';

export const LADDER_KINDS: readonly LadderKind[] = ['field', 'siege'];

/** 상대 인원 — 언제나 다섯 */
export const LADDER_SIZE = 5;
/** 1단계 상대 — 이 등급 · 이 레벨의 다섯 */
export const LADDER_FIRST_GRADE = 'D';
export const LADDER_FIRST_LEVEL = 1;
/** 이길 때마다 상대 전투력이 오르는 양 — 끝이 없다 */
export const LADDER_STEP = 20;

/** 그 갈래의 지금 단계 — 안 열었으면 1단계 · 상대 없음 */
export function ladderOf(profile: PlayerProfile, kind: LadderKind): { stage: number; foe: LadderFoe | null } {
  const s = profile.ladder?.[kind];
  return s ? { stage: s.stage, foe: s.foe } : { stage: 1, foe: null };
}

/**
 * 단계의 상대를 만든다 — 앞 상대가 없으면(1단계) D급 Lv1 다섯, 있으면 그 전투력 + 20을 목표로 다섯.
 * 시드는 갈래 · 단계로 소금을 쳐서 같은 판에서 두 갈래가 같은 얼굴이 되지 않게. 「내 장수」는 상대에서 뺀다.
 */
export function makeLadderFoe(
  kind: LadderKind, stage: number, prevPower: number | null, seed: number, exclude: readonly OfficerId[],
): LadderFoe {
  const s = hash32(seed >>> 0, stage * 2 + (kind === 'siege' ? 1 : 0));
  const foe = prevPower === null
    ? makeGradeOpponent(LADDER_SIZE, LADDER_FIRST_GRADE, LADDER_FIRST_LEVEL, s, exclude)
    : makeAiOpponent(LADDER_SIZE, prevPower + LADDER_STEP, s, exclude);
  return {
    entries: foe.entries, power: foe.power,
    ...(kind === 'siege' ? { policy: entriesDefaultPolicy(foe.entries) } : {}),
  };
}

/** 단계를 연다(상대를 굳힌다) */
function openStage(
  profile: PlayerProfile, kind: LadderKind, stage: number, prevPower: number | null, seed: number, exclude: readonly OfficerId[],
): PlayerProfile {
  const entry: LadderStage = { stage, foe: makeLadderFoe(kind, stage, prevPower, seed, exclude) };
  return { ...profile, ladder: { ...profile.ladder, [kind]: entry } };
}

/**
 * 아직 안 연 갈래의 1단계를 연다 (2026-12-06 기획자 (가)) — 출정 화면에 들어오는 순간 서버가 불러, 처음부터 진짜 상대의
 * 등급 · 전투력이 보이게 한다. 판(`aiBattle`)은 안 건드리고 군량도 안 낸다. 공격대가 판에 설 수 없으면 그대로(누를 때 `matchLadder`가 말한다).
 * 연 것이 없으면 같은 계정을 돌려준다(저장할 것이 없다).
 */
export function openLadders(profile: PlayerProfile, seed: number): PlayerProfile {
  const squad = attackSquadOf(profile);
  if (!squad) return profile;
  const picks = squad.picks.map((p) => ({ piece: p.piece, officer: p.officer }));
  try { toRosterEntries(profile, picks); } catch { return profile; }
  let next = profile;
  for (const kind of LADDER_KINDS) {
    if (!next.ladder?.[kind]) next = openStage(next, kind, 1, null, seed, picks.map((p) => p.officer));
  }
  return next;
}

/**
 * 단계전의 상대를 찾는다 — `matchAiBattle`의 자리에 선다. 명단은 **계정의 공격대**(클라이언트가 고르지 않는다).
 * 그 갈래를 처음 여는 것이면 이 순간의 전투력으로 1단계 상대를 굳힌다. 군량은 안 낸다(시작이 낸다).
 */
export function matchLadder(profile: PlayerProfile, kind: LadderKind, seed: number):
  { ok: true; profile: PlayerProfile; ai: AiBattleState } | AiFail {
  if (profile.aiBattle?.status === 'fighting') return { ok: false, code: 'ai.inProgress', reason: '끝나지 않은 AI 대전이 있습니다' };
  const squad = attackSquadOf(profile);
  if (!squad) return { ok: false, code: 'ladder.noSquad', reason: '공격대를 먼저 편성해 주십시오' };
  const picks = squad.picks.map((p) => ({ piece: p.piece, officer: p.officer }));
  let next = profile;
  try {
    toRosterEntries(profile, picks);   // 공격대가 지금 판에 설 수 있는가
    if (!profile.ladder?.[kind]) next = openStage(profile, kind, 1, null, seed, picks.map((p) => p.officer));
  } catch (e) {
    return { ok: false, code: 'ai.badPicks', reason: e instanceof Error ? e.message : 'invalid picks' };
  }
  const { stage, foe } = next.ladder![kind]!;
  const ai: AiBattleState = {
    status: 'matched', seed: seed >>> 0, picks, squadId: squad.id,
    foe: { entries: foe.entries, power: foe.power },
    ladder: { kind, stage, ...(foe.policy ? { policy: foe.policy } : {}) },
  };
  return { ok: true, profile: { ...next, aiBattle: ai }, ai };
}

/**
 * 단계전의 판을 **이겼다** — 다음 단계를 연다(정산 `settleAiBattleIntents`가 부른다). 판을 고른 단계가 그새 바뀌었으면 그대로.
 * 다음 상대 = 방금 이긴 상대의 전투력 + 20.
 */
export function advanceLadder(profile: PlayerProfile, ai: AiBattleState): PlayerProfile {
  const l = ai.ladder;
  const now = l ? profile.ladder?.[l.kind] : undefined;
  if (!l || !now || now.stage !== l.stage) return profile;
  return openStage(profile, l.kind, l.stage + 1, now.foe.power, hash32(ai.seed, l.stage + 1), ai.picks.map((p) => p.officer));
}
