/**
 * **AI 상대 다섯** — 출정하기 지도의 빈자리를 채우는 AI 성 · 군세 (2026-12-01 부대 통합 4단계 결정 19 「AI 단계전」 →
 * 2026-12-06 출발점 → **2026-12-07 기획자: 「AI 챌린지」 쪽을 걷고 지도에 섞는다**).
 *
 * 갈래(야전 · 공성전)마다 **다섯 상대 한 벌**을 서버가 굳혀 둔다. 지도에 사람이 다섯이 안 차면 모자란 수만큼 이 벌에서 보여 준다.
 *
 * | 칸 | 1 | 2 | 3 | 4 | 5 | 다음 벌 |
 * |---|---|---|---|---|---|---|
 * | 단계 | s | s+1 | s+2 | s+3 | s+4 | s+5 … |
 * | 상대 | 앞 상대 + 20 | +20 | +20 | +20 | +20 | 다섯을 다 깨면 |
 *
 * 맨 처음 벌의 첫 칸은 **D급 Lv1 다섯**(`makeGradeOpponent`) — 내 전투력과 무관하게 누구나 같은 바닥에서. 그 뒤 칸은 **바로 앞 칸의
 * 실제 전투력 + 20**을 목표로 다섯(`makeAiOpponent` — 가까운 값, 오차가 안 쌓인다). 인원은 언제나 다섯(`LADDER_SIZE`).
 * - **다섯 다 언제든 칠 수 있다.** 이긴 칸은 「격파」로 남고(`beaten`) 다시 못 친다. **다섯을 다 깨면** 그 순간 다음 벌(마지막 칸 + 20부터)을 연다.
 *   지면 · 비기면 그대로(60분 방치도 패배).
 * - 칸마다 **삼국지 지명** 하나(`town` — `LADDER_TOWNS`, 한 벌 안에서 겹치지 않는다). 화면은 `sortie.town.{id}`로 그 언어 이름을 적는다.
 * - 판은 AI 대전 그대로다 — 시작 · 덧붙이기 · 정산 · 60분 방치(`aiBattle.ts`). 상대 모양은 `opponent: 'ai'`라
 *   **전적 · 이력 · 랭킹엔 안 세고 누적 승리(`battleWins`, 증축 조건)엔 센다**(`applyBattleResult`). 참가비 = 내 부대 인원수(`spendGrain`),
 *   보상 = 보상표(센가 약한가 × 승패 — `rewardTier`가 판의 두 전투력으로).
 * - **공성전 갈래**는 수성전 판(성채 · 60일 수비 승)이고 상대는 **기본 방침**(`entriesDefaultPolicy`)대로 둔다. 상대 배치는 기본 배치.
 *
 * meta는 시계 · 난수를 안 읽는다 — 시드는 인자로 받는다.
 */
import { gameAiStyleFor, hash32 } from '@samchess/rules';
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
/** 한 벌의 상대 수 — 지도의 자리 수와 같다 */
export const LADDER_SET = 5;
/** 맨 처음 상대 — 이 등급 · 이 레벨의 다섯 */
export const LADDER_FIRST_GRADE = 'D';
export const LADDER_FIRST_LEVEL = 1;
/** 칸마다 상대 전투력이 오르는 양 — 끝이 없다 */
export const LADDER_STEP = 20;

/** AI 성 · 군세의 이름 — 삼국지 지명. 화면 문구는 `sortie.town.{id}` (열 언어) */
export const LADDER_TOWNS = [
  'luoyang', 'changan', 'xuchang', 'ye', 'jianye', 'chengdu', 'xiangyang', 'jiangling', 'hanzhong', 'wan',
  'xiapi', 'puyang', 'beiping', 'nanpi', 'chaisang', 'wuchang', 'yongan', 'tianshui', 'shouchun', 'xinye',
] as const;
export type LadderTown = typeof LADDER_TOWNS[number];

/** 그 갈래의 지금 벌 — 안 열었으면 `null` */
export function ladderOf(profile: PlayerProfile, kind: LadderKind): LadderStage | null {
  return profile.ladder?.[kind] ?? null;
}

/**
 * 한 칸의 상대를 만든다 — 앞 상대가 없으면(맨 처음) D급 Lv1 다섯, 있으면 그 전투력 + 20을 목표로 다섯.
 * 시드는 갈래 · 단계로 소금을 쳐서 같은 판에서 두 갈래가 같은 얼굴이 되지 않게. 「내 장수」는 상대에서 뺀다.
 */
export function makeLadderFoe(
  kind: LadderKind, stage: number, prevPower: number | null, seed: number, exclude: readonly OfficerId[], town: string = LADDER_TOWNS[0],
): LadderFoe {
  const s = hash32(seed >>> 0, stage * 2 + (kind === 'siege' ? 1 : 0));
  const foe = prevPower === null
    ? makeGradeOpponent(LADDER_SIZE, LADDER_FIRST_GRADE, LADDER_FIRST_LEVEL, s, exclude)
    : makeAiOpponent(LADDER_SIZE, prevPower + LADDER_STEP, s, exclude);
  return {
    town, entries: foe.entries, power: foe.power,
    ...(kind === 'siege' ? { policy: entriesDefaultPolicy(foe.entries) } : {}),
  };
}

/** 벌 안에서 아직 안 쓴 지명 하나 — 시드로 */
function pickTown(used: readonly string[], seed: number): string {
  const left = LADDER_TOWNS.filter((t) => !used.includes(t));
  const pool = left.length > 0 ? left : LADDER_TOWNS;
  return pool[hash32(seed >>> 0, used.length) % pool.length]!;
}

/** 벌을 다섯 칸까지 채운다 — 각 칸은 앞 칸 + 20(앞 칸이 없으면 `prevPower`, 그것도 없으면 D급 다섯) */
function fillSet(
  kind: LadderKind, stage: number, foes: readonly LadderFoe[], prevPower: number | null, seed: number, exclude: readonly OfficerId[],
): LadderStage {
  const out = [...foes];
  while (out.length < LADDER_SET) {
    const prev = out.length > 0 ? out[out.length - 1]!.power : prevPower;
    const town = pickTown(out.map((f) => f.town), hash32(seed >>> 0, stage + out.length));
    out.push(makeLadderFoe(kind, stage + out.length, prev, seed, exclude, town));
  }
  return { stage, foes: out };
}

/** 내 공격대의 장수 — 판에 설 수 없으면 `null` */
function attackOfficers(profile: PlayerProfile): OfficerId[] | null {
  const squad = attackSquadOf(profile);
  if (!squad) return null;
  try { toRosterEntries(profile, squad.picks.map((p) => ({ piece: p.piece, officer: p.officer }))); } catch { return null; }
  return squad.picks.map((p) => p.officer);
}

/** 갈래의 벌을 다섯 칸으로 맞춘다(없으면 연다 · 모자라면 채운다) — 바뀐 것이 없으면 같은 계정 */
function ensureSet(profile: PlayerProfile, kind: LadderKind, seed: number, exclude: readonly OfficerId[]): PlayerProfile {
  const now = profile.ladder?.[kind];
  if (now && now.foes.length >= LADDER_SET) return profile;
  const set = fillSet(kind, now?.stage ?? 1, now?.foes ?? [], null, seed, exclude);
  return { ...profile, ladder: { ...profile.ladder, [kind]: set } };
}

/**
 * 두 갈래의 벌을 연다 · 채운다 (2026-12-06 기획자 (가)) — 출정 화면에 들어오는 순간 서버가 불러, 처음부터 진짜 상대가 지도에 선다.
 * 판(`aiBattle`)은 안 건드리고 군량도 안 낸다. 공격대가 판에 설 수 없으면 그대로(누를 때 `matchLadder`가 말한다).
 * 바뀐 것이 없으면 같은 계정을 돌려준다(저장할 것이 없다).
 */
export function openLadders(profile: PlayerProfile, seed: number): PlayerProfile {
  const exclude = attackOfficers(profile);
  if (!exclude) return profile;
  let next = profile;
  for (const kind of LADDER_KINDS) next = ensureSet(next, kind, seed, exclude);
  return next;
}

/**
 * 지도에 보일 칸 — 빈자리 `room`개만큼, **안 깬 칸을 먼저** 고르되 벌의 순서는 지킨다.
 * 빈자리가 다섯이면 다섯 다(깬 칸도 「격파」로 그 자리에). 빈자리가 적어도 안 깬 칸이 남아 있으면 그것이 보여 벌을 끝까지 깰 수 있다.
 */
export function ladderShown(set: LadderStage | null, room: number): number[] {
  if (!set || room <= 0) return [];
  const idx = set.foes.map((_, i) => i);
  const keep = new Set([...idx.filter((i) => !set.foes[i]!.beaten), ...idx.filter((i) => set.foes[i]!.beaten)].slice(0, room));
  return idx.filter((i) => keep.has(i));
}

/**
 * AI 상대의 판을 연다 — `matchAiBattle`의 자리에 선다. 명단은 **계정의 공격대**(클라이언트가 고르지 않는다), 상대는 그 칸에 굳힌 것.
 * `stage`는 그 칸의 단계(벌의 첫 단계 + 자리). 깬 칸 · 없는 칸은 거절한다. 군량은 안 낸다(시작이 낸다).
 */
export function matchLadder(profile: PlayerProfile, kind: LadderKind, stage: number, seed: number):
  { ok: true; profile: PlayerProfile; ai: AiBattleState } | AiFail {
  if (profile.aiBattle?.status === 'fighting') return { ok: false, code: 'ai.inProgress', reason: '끝나지 않은 AI 대전이 있습니다' };
  const squad = attackSquadOf(profile);
  if (!squad) return { ok: false, code: 'ladder.noSquad', reason: '공격대를 먼저 편성해 주십시오' };
  const picks = squad.picks.map((p) => ({ piece: p.piece, officer: p.officer }));
  let next = profile;
  try {
    toRosterEntries(profile, picks);   // 공격대가 지금 판에 설 수 있는가
    next = ensureSet(profile, kind, seed, picks.map((p) => p.officer));
  } catch (e) {
    return { ok: false, code: 'ai.badPicks', reason: e instanceof Error ? e.message : 'invalid picks' };
  }
  const set = next.ladder![kind]!;
  const foe = set.foes[stage - set.stage];
  if (!foe) return { ok: false, code: 'ladder.gone', reason: '그 상대는 이제 없습니다' };
  if (foe.beaten) return { ok: false, code: 'ladder.beaten', reason: '이미 격파한 상대입니다' };
  const ai: AiBattleState = {
    status: 'matched', seed: seed >>> 0, picks, squadId: squad.id,
    foe: { entries: foe.entries, power: foe.power },
    ladder: { kind, stage, ...(foe.policy ? { policy: foe.policy } : {}) },
    aiStyle: gameAiStyleFor(seed),
  };
  return { ok: true, profile: { ...next, aiBattle: ai }, ai };
}

/**
 * AI 상대의 판을 **이겼다** — 그 칸을 「격파」로(정산 `settleAiBattleIntents`가 부른다). 다섯을 다 깼으면 다음 벌을 연다
 * (마지막 칸 + 20부터). 판을 고른 칸이 그새 벌에서 사라졌으면 그대로.
 */
export function advanceLadder(profile: PlayerProfile, ai: AiBattleState): PlayerProfile {
  const l = ai.ladder;
  const now = l ? profile.ladder?.[l.kind] : undefined;
  if (!l || !now) return profile;
  const at = l.stage - now.stage;
  const hit = now.foes[at];
  if (!hit || hit.beaten) return profile;
  const foes = now.foes.map((f, i) => (i === at ? { ...f, beaten: true as const } : f));
  const set: LadderStage = foes.length >= LADDER_SET && foes.every((f) => f.beaten)
    ? fillSet(l.kind, now.stage + foes.length, [], foes[foes.length - 1]!.power, hash32(ai.seed, now.stage + foes.length), ai.picks.map((p) => p.officer))
    : { stage: now.stage, foes };
  return { ...profile, ladder: { ...profile.ladder, [l.kind]: set } };
}
