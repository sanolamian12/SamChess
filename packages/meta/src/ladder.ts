/**
 * **나만의 AI 단계전** (2026-12-01 부대 통합 4단계, 기획자 결정 19).
 *
 * 초기에 사람이 없을 때를 위해 **야전 · 공성전마다 내 AI 방 하나**. 깰수록 단계가 오른다.
 *
 * | 단계 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | … |
 * |---|---|---|---|---|---|---|---|---|---|
 * | 상대 전투력 − 내 전투력 | −100 | −80 | −60 | −40 | −20 | 0 | +20 | +40 | +20씩 끝없이 |
 *
 * - **상대는 단계가 열리는 순간의 내 전투력으로 한 번 만들어 그 단계를 깰 때까지 고정**한다 — 못 깨면 전투력을 올려 다시(성장의 동기).
 *   1단계는 그 갈래에 처음 들어온 순간(`matchLadder`), 그 뒤는 앞 단계를 이긴 정산(`advanceLadder`)이 연다.
 *   「내 전투력」은 **공격대**의 것, 시각 없이 잰다(매칭과 같은 눈금 — 부상 · 컬렉션이 단계를 흔들지 않는다).
 * - **지면 · 비기면 같은 단계에 머문다**(같은 상대). 60분 방치도 패배라 그대로다.
 * - 판은 AI 대전 그대로다 — 시작 · 덧붙이기 · 정산 · 60분 방치(`aiBattle.ts`). 상대 모양은 `opponent: 'ai'`라
 *   **전적 · 이력 · 랭킹엔 안 세고 누적 승리(`battleWins`, 증축 조건)엔 센다**(`applyBattleResult`). 참가비 = 인원수(`spendGrain`),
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
import { makeAiOpponent } from './match.ts';
import { rosterPower } from './power.ts';
import { toRosterEntries } from './roster.ts';
import { attackSquadOf } from './squads.ts';
import type { AiBattleState, LadderFoe, LadderKind, LadderStage, PlayerProfile, RosterPick } from './types.ts';

export const LADDER_KINDS: readonly LadderKind[] = ['field', 'siege'];

/** 1단계의 간격 — 6단계에서 0이 된다 */
export const LADDER_FIRST_GAP = -100;
/** 단계마다 오르는 간격 — 끝이 없다 */
export const LADDER_STEP = 20;

/** 그 단계의 상대 전투력 − 내 전투력 */
export const ladderGap = (stage: number): number => LADDER_FIRST_GAP + LADDER_STEP * (Math.max(1, Math.floor(stage)) - 1);

/** 그 갈래의 지금 단계 — 안 열었으면 1단계 · 상대 없음 */
export function ladderOf(profile: PlayerProfile, kind: LadderKind): { stage: number; foe: LadderFoe | null } {
  const s = profile.ladder?.[kind];
  return s ? { stage: s.stage, foe: s.foe } : { stage: 1, foe: null };
}

/**
 * 단계의 상대를 만든다 — 내 전투력 + 간격을 목표로(`makeAiOpponent`, 도달 범위 밖이면 가장 가까운 값). 인원은 내 부대와 같게.
 * 시드는 갈래 · 단계로 소금을 쳐서 같은 판에서 두 갈래가 같은 얼굴이 되지 않게.
 */
export function makeLadderFoe(
  kind: LadderKind, stage: number, myPower: number, size: number, seed: number, exclude: readonly OfficerId[],
): LadderFoe {
  const s = hash32(seed >>> 0, stage * 2 + (kind === 'siege' ? 1 : 0));
  const foe = makeAiOpponent(size, myPower + ladderGap(stage), s, exclude);
  return {
    entries: foe.entries, power: foe.power,
    ...(kind === 'siege' ? { policy: entriesDefaultPolicy(foe.entries) } : {}),
  };
}

/** 단계를 연다(상대를 굳힌다) — 「내 전투력」은 그 명단을 시각 없이 잰 값 */
function openStage(
  profile: PlayerProfile, kind: LadderKind, stage: number, picks: readonly RosterPick[], seed: number,
): PlayerProfile {
  const mine = toRosterEntries(profile, picks);
  const foe = makeLadderFoe(kind, stage, rosterPower(mine), mine.length, seed, mine.map((e) => e.officer));
  const entry: LadderStage = { stage, foe };
  return { ...profile, ladder: { ...profile.ladder, [kind]: entry } };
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
    if (!profile.ladder?.[kind]) next = openStage(profile, kind, 1, picks, seed);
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
 * 「내 전투력」은 이긴 명단을 시각 없이 잰 값이다 — 그 명단이 이제 성립하지 않으면(장수가 빠졌다) 판의 명단으로.
 */
export function advanceLadder(profile: PlayerProfile, ai: AiBattleState): PlayerProfile {
  const l = ai.ladder;
  if (!l || profile.ladder?.[l.kind]?.stage !== l.stage) return profile;
  const seed = hash32(ai.seed, l.stage + 1);
  try {
    return openStage(profile, l.kind, l.stage + 1, ai.picks, seed);
  } catch {
    const mine = ai.entries ?? [];
    const foe = makeLadderFoe(l.kind, l.stage + 1, rosterPower(mine), mine.length || ai.picks.length, seed, mine.map((e) => e.officer));
    return { ...profile, ladder: { ...profile.ladder, [l.kind]: { stage: l.stage + 1, foe } } };
  }
}
