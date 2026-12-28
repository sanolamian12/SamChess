/**
 * **AI 대전 — 판 시작을 서버가 굳힌다** (2026-10-15 기획자 확정).
 *
 * 예전에는 시드를 클라이언트가 정했고(부대마다 늘 같은 값) 서버는 판이 끝난 뒤에만 재생했다. 그래서
 *  · 끊기면 판이 사라졌다(도적떼 · 온라인은 이어 둔다) — 이것이 처음 요청이었다.
 *  · **같은 승리 기록을 다시 보내면 보상이 매번 다시 나왔다** — 서버가 「이 판을 이미 정산했나」를 몰랐다.
 *    시드 · 상대 눈금도 클라이언트 값 그대로였다. 조사하다 드러났다.
 *
 * 이제 걸음이 셋이다 — 모두 서버(`server-api`)가 이 모듈의 순수 함수로 계정 행 잠금 안에서 민다.
 *  1. **상대 찾기**(`matchAiBattle`) — 서버가 시드를 뽑고 계정 명단으로 전투력을 재서 상대를 만든다. 군량은 안 낸다
 *     (매칭만 하고 뒤로 가면 한 톨도 안 나간다 — CLAUDE.md 「참가비」). 다시 찾으면 덮는다.
 *  2. **시작**(`startAiBattle`) — 참가비 · 휴대품을 내고 명단 · 배치를 그 순간의 값으로 굳힌다.
 *  3. **정산**(`settleAiBattleIntents`) — 적힌 판을 덧붙여 둔 수로 시작하는 기록으로 재생해 맞으면 반영하고 **지운다**.
 *     두 번째 정산은 지울 판이 없어 거절된다.
 * 싸우는 동안은 도적떼와 같은 덧붙이기(`appendAiIntents`, 규칙은 `intentLog.ts`)이고, 시작 + 60분이 지나도록 안 끝나면
 * 읽는 순간 **패배로 정산**한다(`syncAiBattle` — 기획자 확정: 지금의 [항복]과 같아 얻는 것도 잃는 것도 없다).
 *
 * **일기토 · 설전의 패**(GDD §3.11 R16, 설계서 §3-5) — 카운트가 끝나면 클라이언트가 그때까지의 수를 맡기고(`revealAiDuel`)
 * 서버가 **AI 패와 안 낸 사람 패를 정해 공개 의도를 기록에 직접 적는다.** 시드는 클라이언트가 알아 엔진 난수로 뽑으면 미리 읽힌다.
 * 그래서 사람이 덧붙이는 기록에는 `duelReveal`이 들 수 없다(덧붙이기 · 정산이 막는다) — 공개는 언제나 서버가 적은 것이다.
 *
 * meta는 시계 · 난수를 안 읽는다 — 시각과 시드는 인자로 받는다(패를 뽑는 함수도).
 */
import { REFEREE_INTENTS, countInjuries, countKills, gameAiStyleFor, openReplay, replayLocalMatch, replayPrefix } from '@samchess/rules';
import type { BattleState, DuelPick, ReplayInput, Intent, OfficerId, RosterEntry, Side } from '@samchess/rules';
import { makeAiOpponent } from './match.ts';
import { rosterPower } from './power.ts';
import { consumeCarried, settleCarried } from './market.ts';
import { sortieGate } from './tutorial.ts';
import { healingBlocksSortie } from './city.ts';
import { applyBattleResult } from './rewards.ts';
import { refundGrain, spendGrain, toRosterEntries } from './roster.ts';
import { cutAt } from './maintenance.ts';
import type { OutageKind } from './maintenance.ts';
import type { Outage } from './maintenance.ts';
import { squadDeployment } from './squads.ts';
import { RUINS_SIDE, ruinsConfig } from './ruins.ts';
import { refundRuins, settleRuins } from './ruinsRun.ts';
import type { RuinsReport } from './ruinsRun.ts';
import { followWave, startWaves } from './waves.ts';
import { WAVES_ABANDON_MS, refundWaves, settleWaves } from './wavesRun.ts';
import type { WavesReport } from './wavesRun.ts';
import { appendIntentLog, startsWithIntents } from './intentLog.ts';
import { advanceLadder } from './ladder.ts';
import type { MatchOpponent } from './match.ts';
import type { AiBattleState, BattleOutcome, BattleResult, BattleRewards, PlayerProfile, RosterPick, SiegeDefender, ReasonParams } from './types.ts';

/** 끊긴 AI 대전이 패배로 정산되기까지 — 도적떼와 같은 60분(기획자 확정) */
export const AI_ABANDON_MS = 60 * 60 * 1000;
/** 이 판의 방치 시간 — 배수진만 길다(`WAVES_ABANDON_MS`). 서버의 덧붙이기 · 데우기도 이것을 본다 */
export const aiAbandonMs = (ai: Pick<AiBattleState, 'waves'>): number => (ai.waves ? WAVES_ABANDON_MS : AI_ABANDON_MS);

export type AiFail = { ok: false; reason: string; code: string; params?: ReasonParams };
const fail = (code: string, reason: string, params?: ReasonParams): AiFail =>
  ({ ok: false, reason, code, ...(params ? { params } : {}) });

/** 지금 싸우는 중인 AI 대전 — 없으면 `null` */
export const fightingAi = (profile: PlayerProfile): AiBattleState | null =>
  profile.aiBattle?.status === 'fighting' ? profile.aiBattle : null;

/**
 * 화면이 들고 다니는 상대 모양으로 — 매칭 화면 · 전투 화면이 같은 값을 그린다.
 * 공성전의 상대는 `online` 모양이다(상대 계정 · 부대 이름이 있다). **전적 갈래는 따로** — 정산이 `siege`로 센다(2026-10-28, `settleAiBattleIntents`).
 */
export const aiOpponentOf = (ai: AiBattleState): MatchOpponent =>
  (ai.defender
    ? { kind: 'online', id: ai.defender.uid, squadName: ai.defender.squadName, entries: ai.foe.entries, power: ai.foe.power }
    : { kind: 'ai', id: null, squadName: null, entries: ai.foe.entries, power: ai.foe.power });

/**
 * 1. 상대를 찾는다 — 서버가 뽑은 `seed`로. 전투력은 **시각 없이** 잰다(부상 · 컬렉션이 매칭을 흔들지 않는다 —
 * `toRosterEntries` 머리말, 매칭 화면과 같은 눈금). 싸우는 중이면 받지 않는다.
 */
export function matchAiBattle(
  profile: PlayerProfile, picks: readonly RosterPick[], squadId: string | null, seed: number,
): { ok: true; profile: PlayerProfile; ai: AiBattleState } | AiFail {
  if (fightingAi(profile)) return fail('ai.inProgress', '끝나지 않은 AI 대전이 있습니다');
  let mine;
  try {
    mine = toRosterEntries(profile, picks);
  } catch (e) {
    return fail('ai.badPicks', e instanceof Error ? e.message : 'invalid picks');
  }
  const exclude = mine.map((e) => e.officer);
  // 인원은 내 부대와 같게 — AI 상대는 매칭 개편(로드맵 결정 13)에서 다시 정한다
  const foe = makeAiOpponent(mine.length, rosterPower(mine), seed >>> 0, exclude);
  const ai: AiBattleState = {
    status: 'matched', seed: seed >>> 0,
    picks: picks.map((p) => ({ piece: p.piece, officer: p.officer })),
    squadId, foe: { entries: foe.entries, power: foe.power }, aiStyle: gameAiStyleFor(seed),
  };
  return { ok: true, profile: { ...profile, aiBattle: ai }, ai };
}

/**
 * 공성전의 상대 — 서버가 `defenses` 표에서 **그 순간에** 읽은 수비군 줄(GDD §8.8 단계 2). 클라이언트가 대는 값이 아니다.
 */
export interface SiegeTarget extends SiegeDefender {
  power: number;
  entries: RosterEntry[];
}

/**
 * 1'. **공성전** 상대를 정한다 — `matchAiBattle`의 자리에 선다. 다른 것은 상대가 지어낸 AI가 아니라 **다른 도시의 수비군**이라는 것뿐이고,
 * 그 뒤(시작 · 덧붙이기 · 정산 · 60분 방치)는 AI 대전과 한 길이다.
 *
 * **도시 레벨이 내 것보다 낮은 도시는 못 친다** — 목록이 아래로는 안 열리고(GDD §8.8), 서버도 같은 판정을 한다.
 */
export function matchSiege(
  profile: PlayerProfile, target: SiegeTarget, picks: readonly RosterPick[], squadId: string | null, seed: number,
): { ok: true; profile: PlayerProfile; ai: AiBattleState } | AiFail {
  if (fightingAi(profile)) return fail('ai.inProgress', '끝나지 않은 AI 대전이 있습니다');
  if (target.cityLevel < Math.floor(profile.cityLevel)) return fail('siege.lowerCity', '도시 레벨이 낮은 도시는 치실 수 없습니다');
  try {
    toRosterEntries(profile, picks);
  } catch (e) {
    return fail('ai.badPicks', e instanceof Error ? e.message : 'invalid picks');
  }
  const ai: AiBattleState = {
    status: 'matched', seed: seed >>> 0,
    picks: picks.map((p) => ({ piece: p.piece, officer: p.officer })),
    squadId, foe: { entries: target.entries, power: target.power },
    defender: {
      uid: target.uid, cityName: target.cityName, cityLevel: target.cityLevel, squadName: target.squadName, deploy: target.deploy,
      ...(target.policy ? { policy: target.policy } : {}),
    },
  };
  return { ok: true, profile: { ...profile, aiBattle: ai }, ai };
}

/**
 * 2. 싸우기 시작한다 — 참가비를 내고 들고 가는 시장 아이템을 내려놓는다(예전 `/battle/fee`와 같은 자리).
 * 명단은 **시작 시각**으로 만들어 굳힌다(부상 · 태학 개량 · 컬렉션). 배치도 이 순간의 부대 것을 굳힌다.
 * 도적떼가 살아 있으면 막는다(GDD §5.11) — 거절 코드는 예전 그대로 `raid.blocksSortie`다.
 */
export function startAiBattle(profile: PlayerProfile, nowMs: number):
  { ok: true; profile: PlayerProfile; ai: AiBattleState } | AiFail {
  const ai = profile.aiBattle;
  if (ai?.status !== 'matched') return fail('ai.notMatched', '시작할 AI 대전이 없습니다 — 상대를 다시 찾아 주십시오');
  // 기본 튜토리얼 · 도적떼(GDD §5.11) — 거절 코드는 막은 쪽의 것이다(예전 그대로 `raid.blocksSortie`도)
  const gate = sortieGate(profile);
  if (!gate.ok) return fail(gate.code ?? 'raid.blocksSortie', gate.reason);
  // 입원한 장수는 못 나간다(2026-12-14 기획자) — 상대를 찾은 뒤 입원시켰어도 여기서 막힌다
  const healing = healingBlocksSortie(profile, ai.picks.map((p) => p.officer), nowMs);
  if (!healing.ok) return fail(healing.code!, healing.reason, healing.params);
  const startedAt = Math.floor(nowMs);
  let next: PlayerProfile;
  let entries;
  try {
    entries = toRosterEntries(profile, ai.picks, startedAt);
    next = spendGrain(profile, ai.picks.length, ai.picks.map((p) => p.officer));
  } catch (e) {
    return fail('ai.cannotStart', e instanceof Error ? e.message : 'cannot start');
  }
  next = consumeCarried(next, ai.picks.map((p) => p.officer), 'ai');
  const squad = ai.squadId ? profile.squads.find((s) => s.id === ai.squadId) ?? null : null;
  const fighting: AiBattleState = {
    ...ai, status: 'fighting', startedAt, entries,
    deploy: squad ? squadDeployment(profile, squad, 'P1') : null, intents: [],
  };
  return { ok: true, profile: { ...next, aiBattle: fighting }, ai: fighting };
}

/** 판의 설정 — 클라이언트(첫 판 · 재개)와 서버(덧붙이기 · 정산)가 **같은 값으로** 만든다 */
function replayInput(ai: AiBattleState, intents: readonly Intent[]): ReplayInput {
  // 옛 전장(2026-12-28) — 자리 · 승패 조건까지 정해진 판이라 설정을 통째로 세운다. 사람은 역사의 반대편에 서서 장수 하나만 둔다
  if (ai.ruins) {
    const config = ruinsConfig(ai.ruins.id, ai.entries![0]!, ai.seed);
    return { matchId: config.matchId, seed: ai.seed, humanSide: RUINS_SIDE, rosters: config.rosters, deploy: null, config, humanIntents: intents };
  }
  // 배수진(2026-12-28) — Wave마다 판을 새로 세워 잇는다. 의도는 Wave를 넘어 한 줄이다
  if (ai.waves) {
    const { month } = ai.waves;
    const mine = ai.entries ?? [];
    return {
      matchId: `waves-${month}-${ai.seed}`, seed: ai.seed, humanSide: 'P1' as const, rosters: { P1: mine, P2: [] }, deploy: null, humanIntents: intents,
      chain: { open: () => startWaves(month, ai.seed, mine), next: (ended) => followWave(month, ended, mine) },
    };
  }
  return {
    matchId: `${ai.defender ? 'siege' : ai.ladder ? `ladder-${ai.ladder.kind}` : 'ai'}-${ai.seed}`, seed: ai.seed, humanSide: 'P1' as const,
    rosters: { P1: ai.entries ?? [], P2: ai.foe.entries }, deploy: ai.deploy ?? null,
    // 공성전 — 수비군의 북군 프리셋을 판에 깐다(어긋나면 기본 배치)
    aiDeploy: ai.defender?.deploy ?? null, humanIntents: intents,
    // 게임용 AI(2026-12-18) — AI 대전 · AI 단계전의 상대 성향. 공성전 수비군은 방침의 `auto`가 정한다(`openReplay`)
    ...(ai.aiStyle ? { aiStyle: ai.aiStyle } : {}),
    // 수성전(단계 6) — 방침이 실린 공성전은 성채 판에서 방침대로 둔다. 방침이 없는 옛 판은 그때 규칙 그대로.
    // AI 단계전의 공성전 갈래(2026-12-01)도 같은 판 — 상대는 기본 방침이다
    ...((ai.defender?.policy ?? ai.ladder?.policy)
      ? { scenario: 'siege' as const, aiPolicy: (ai.defender?.policy ?? ai.ladder?.policy)! } : {}),
  };
}

/**
 * 전투 화면이 띄울 판 — 덧붙여 둔 수가 없으면 새 판(배치 프리셋을 깐다), 있으면 그 수까지 재생해 **끊긴 자리**(다음 사람 차례).
 * 새 판도 재생기(`replayPrefix`, 수 0개)에 맡기면 상대의 준비까지 미리 돌아 배치 화면이 비어 보이므로 따로 만든다 —
 * 도적떼 화면과 같은 갈림이다.
 */
export function aiBattleState(ai: AiBattleState): { ok: true; state: BattleState } | { ok: false; reason: string } {
  if (ai.status !== 'fighting' || !ai.entries) return { ok: false, reason: '진행 중인 AI 대전이 없습니다' };
  const intents = ai.intents ?? [];
  if (intents.length > 0) return replayPrefix(replayInput(ai, intents));
  // 재생기와 **같은 첫 판** — 양쪽 프리셋을 같은 순서로 깐다(`openReplay`). 따로 깔면 공성전에서 둘이 갈린다
  return { ok: true, state: openReplay(replayInput(ai, [])) };
}

/**
 * 사람이 새로 덧붙이려는 수에 **공개(`duelReveal`)가 섞였나** — 공개는 서버만 적는다(`revealAiDuel`). 이미 적힌 앞부분과
 * 겹치는 것(같은 요청을 다시 보냄)은 서버가 적은 그대로라 괜찮다. 응답 마감은 사람 기록에 든다 —
 * 숨긴 정보가 없어 클라이언트의 시계가 넣어도 얻는 것이 없다. 서버에 못 닿은 합은 사람의 도망(`duelFlee`)으로 남는다.
 */
function revealsIn(have: number, from: number, intents: readonly Intent[]): boolean {
  return intents.slice(Math.max(0, have - from)).some((i) => i.t === 'duelReveal');
}

/**
 * 싸우는 동안 낸 의도를 **판 하나에** 덧붙인다 — 규칙은 도적떼와 같다(`intentLog.ts`). 계정이 필요 없다(2026-12-17 — 서버는 싸우는
 * 동안 계정을 읽지 않고 `fight_log` 표의 판만 읽는다). 새로 받은 것이 없으면 `ai`가 받은 그대로다.
 */
export function appendToAi(ai: AiBattleState, from: number, intents: readonly Intent[]): { ok: true; ai: AiBattleState } | AiFail {
  if (revealsIn(ai.intents?.length ?? 0, from, intents)) return fail('ai.revealByServer', '대결의 공개는 서버만 적는다');
  const r = appendIntentLog(ai.intents ?? [], from, intents, (next) => replayPrefix(replayInput(ai, next)));
  if (!r.ok) return r.kind === 'gap' ? fail('ai.intentsGap', r.reason, { have: r.have }) : fail('ai.intentsRejected', r.reason);
  return { ok: true, ai: r.next ? { ...ai, intents: r.next } : ai };
}

/** 계정에 대고 덧붙인다 — 판은 `appendToAi` */
export function appendAiIntents(profile: PlayerProfile, from: number, intents: readonly Intent[]):
  { ok: true; profile: PlayerProfile } | AiFail {
  const ai = fightingAi(profile);
  if (!ai) return fail('ai.notFighting', '진행 중인 AI 대전이 없습니다');
  const r = appendToAi(ai, from, intents);
  if (!r.ok) return r;
  return { ok: true, profile: r.ai === ai ? profile : { ...profile, aiBattle: r.ai } };
}

/** 손 패 · 숫자 패 — 서버가 고르는 자리 */
const DUEL_POOL: Readonly<Record<'duel' | 'debate', readonly DuelPick[]>> = {
  duel: ['rock', 'paper', 'scissors'],
  debate: [1, 2, 3],
};

/**
 * **카운트가 끝났다 — 서버가 패를 정해 공개를 적는다** (GDD §3.11 R16, 설계서 §3-5).
 *
 * 클라이언트는 그때까지의 수(`from` 뒤)를 맡기고, 서버는 덧붙인 뒤 재생해 **지금 합 중인지** 본다. 아직 패가 없는 진영(AI는 언제나,
 * 사람은 안 냈으면)을 `pick`으로 채워 `{t:'duelReveal', fill}`을 **기록에 직접** 붙이고 돌려준다. 클라이언트는 받은 의도를 그대로
 * 제 기록에 넣고 적용한다 — 그래서 사람 패를 먼저 적어 두는 것(같은 합을 다른 패로 다시 보내기)이 따로 없어도 된다:
 * 공개가 적힌 뒤의 판에는 그 합이 이미 지났다.
 *
 * `pick(salt, n)`은 서버의 비밀로 `0 .. n-1`을 고른다(meta는 난수를 안 읽는다). `salt`는 판의 시드 · 기록 위치 · 진영이라 같은 자리를
 * 다시 물어도 같은 패다.
 */
export function revealInAi(
  fight: AiBattleState, from: number, intents: readonly Intent[], pick: (salt: string, n: number) => number,
): { ok: true; ai: AiBattleState; reveal: Intent; have: number } | AiFail {
  const appended = appendToAi(fight, from, intents);
  if (!appended.ok) return appended;
  const { ai } = appended;
  const log = ai.intents ?? [];
  // 같은 요청이 다시 왔다(응답을 못 받음) — 이미 적은 공개를 그대로 돌려준다. 새로 뽑으면 기록과 화면이 갈린다
  const asked = from + intents.length;
  if (log.length === asked + 1 && log[asked]!.t === 'duelReveal') {
    return { ok: true, ai, reveal: log[asked]!, have: log.length };
  }
  const replay = replayPrefix(replayInput(ai, log));
  if (!replay.ok) return fail('ai.intentsRejected', replay.reason);
  const d = replay.state.duel;
  if (replay.state.phase !== 'duel' || !d || d.step !== 'round') return fail('ai.notDuelRound', '지금은 합을 겨루는 중이 아닙니다');
  const fill: Partial<Record<Side, DuelPick>> = {};
  const pool = DUEL_POOL[d.kind];
  for (const unit of [d.challenger, d.defender]) {
    const side = replay.state.units[unit]!.side;
    if (d.picks[side] === undefined) fill[side] = pool[pick(`${ai.seed}:${log.length}:${side}`, pool.length)]!;
  }
  const reveal: Intent = { t: 'duelReveal', fill };
  const next = [...log, reveal];
  const check = replayPrefix(replayInput(ai, next));
  if (!check.ok) return fail('ai.intentsRejected', check.reason);
  return { ok: true, ai: { ...ai, intents: next }, reveal, have: next.length };
}

/** 계정에 대고 공개한다 — 판은 `revealInAi` */
export function revealAiDuel(
  profile: PlayerProfile, from: number, intents: readonly Intent[], pick: (salt: string, n: number) => number,
): { ok: true; profile: PlayerProfile; reveal: Intent; have: number } | AiFail {
  const ai = fightingAi(profile);
  if (!ai) return fail('ai.notFighting', '진행 중인 AI 대전이 없습니다');
  const r = revealInAi(ai, from, intents, pick);
  if (!r.ok) return r;
  return { ok: true, profile: r.ai === ai ? profile : { ...profile, aiBattle: r.ai }, reveal: r.reveal, have: r.have };
}

/** 판의 기록 — 승패 정산 · 방치 정산 · 무승부가 같은 모양을 만든다 */
function outcomeOf(ai: AiBattleState, state: BattleState, result: BattleOutcome['result'], at: number, squadName: string | null): BattleOutcome {
  return {
    // 공성전은 전적의 「공성전」 갈래, 순수 AI 대전은 세지 않는다(2026-10-28 기획자 확정)
    result, opponent: ai.defender ? 'siege' : 'ai', picks: ai.picks,
    board: ai.defender || ai.ladder?.kind === 'siege' ? 'siege' : 'field',
    kills: countKills(state, 'P1'), injuries: countInjuries(state, 'P1'),
    power: { mine: rosterPower(ai.entries ?? []), theirs: ai.foe.power },
    at, opponentId: ai.defender?.uid ?? null, mySquad: squadName, theirSquad: ai.defender?.squadName ?? null,
  };
}

/** 부대 전적을 셀 칸 — 판을 시작한 칸 id(2026-11-14). 그 칸이 그새 비었으면 부대 없이 나간 판이다 */
const squadNameOf = (profile: PlayerProfile, ai: AiBattleState): string | null =>
  (ai.squadId && profile.squads.some((s) => s.id === ai.squadId) ? ai.squadId : null);

/**
 * 3. 끝난 판을 정산한다 — **적힌 판만, 한 번만.** 올라온 기록은 덧붙여 둔 수로 시작해야 한다.
 * 무승부도 여기서 반영한다 — 패배와 같은 보상이라 고를 것이 없다(2026-10-27, 예전에는 택1 뒤 `/battle/draw-result`).
 */
export function settleAiBattleIntents(profile: PlayerProfile, humanIntents: readonly Intent[], nowMs: number):
  | { ok: true; profile: PlayerProfile; rewards: BattleRewards; settled: SettledAi; ruins?: RuinsReport; waves?: WavesReport }
  | AiFail {
  const ai = fightingAi(profile);
  if (!ai) return fail('ai.notFighting', '정산할 AI 대전이 없습니다 — 이미 정산했거나 시작하지 않았습니다');
  if (!startsWithIntents(ai.intents ?? [], humanIntents)) return fail('ai.intentsGap', '덧붙여 둔 수로 시작하지 않는다');
  // 적어 둔 수 뒤의 공개는 서버가 안 적은 것이다 — 미리 읽은 패로 채운 판을 막는다 (R16)
  if (revealsIn(ai.intents?.length ?? 0, 0, humanIntents)) return fail('ai.revealByServer', '대결의 공개는 서버만 적는다');
  const replay = replayLocalMatch(replayInput(ai, humanIntents));
  if (!replay.ok) return fail('ai.replayFailed', replay.reason);
  const { state } = replay;
  // 옛 전장 — 전공과 기록뿐이다. 전적 · 부상 · 군량 보상 · 단계를 안 지난다
  if (ai.ruins) {
    const { profile: { aiBattle: _over, ...after }, report } = settleRuins(profile, ai, state, nowMs);
    return {
      ok: true, profile: after, rewards: { grain: 0, materials: 0, cards: [] }, ruins: report,
      settled: { ai, result: report.won ? 'win' : 'lose', intents: [...humanIntents] },
    };
  }
  // 배수진 — 언제나 져서 끝난다. 넘긴 Wave만큼 준다
  if (ai.waves) {
    const { profile: { aiBattle: _over, ...after }, report } = settleWaves(profile, ai, state, nowMs);
    return {
      ok: true, profile: after, rewards: { grain: 0, materials: 0, cards: [] }, waves: report,
      settled: { ai, result: 'lose', intents: [...humanIntents] },
    };
  }
  const result = state.winner === 'P1' ? 'win' : state.winner === null ? 'draw' : 'lose';
  const outcome = outcomeOf(ai, state, result, Math.floor(nowMs), squadNameOf(profile, ai));
  const applied = applyBattleResult(profile, outcome, ai.seed);
  // AI 단계전(2026-12-01) — 이기면 다음 단계를 연다. 지거나 비기면 같은 단계 · 같은 상대
  const climbed = result === 'win' ? advanceLadder(applied.profile, ai) : applied.profile;
  const { aiBattle: _done, ...rest } = settleCarried(climbed, true, 'ai');
  return { ok: true, profile: rest, rewards: applied.rewards, settled: { ai, result, intents: [...humanIntents] } };
}

/** 정산이 끝난 판 — 공성전이면 서버가 이것으로 방어 기록(`defense_log`)을 남긴다 */
export interface SettledAi {
  /** 정산 직전의 판(지워지기 전) */
  ai: AiBattleState;
  /** 공격한 쪽(P1)의 결말 */
  result: BattleResult;
  /** 판 전체의 사람 의도 — 시드 · 명단 · 배치와 함께 그 판을 다시 돌릴 수 있다 */
  intents: Intent[];
}

/** 손대지 않으면 패배로 정산되는 시각(시작 + 60분) — 싸우는 중이 아니면 `null`. 관리자 화면의 정리 경고도 이것을 띄운다 */
export const aiAbandonAt = (profile: PlayerProfile): number | null => {
  const ai = fightingAi(profile);
  return ai?.startedAt !== undefined ? ai.startedAt + aiAbandonMs(ai) : null;
};

/** 끊긴 채 패배로 정산되기까지 남은 시간 — 싸우는 중이 아니면 0 */
export const aiAbandonRemainingMs = (profile: PlayerProfile, nowMs: number): number => {
  const at = aiAbandonAt(profile);
  return at !== null ? Math.max(0, at - nowMs) : 0;
};

/**
 * 읽을 때마다 민다(서버의 `mutateProfile`, 도적떼의 `syncRaid` 옆) — 시작 + 60분이 지난 판을 **패배로 정산**한다.
 * 정산 시각은 「지금」이 아니라 시작 + 60분이다(군량 충전의 「번 만큼만 민다」와 같은 결 — 언제 들러도 같은 값).
 * 덧붙여 둔 수까지의 판으로 전과(격파 · 퇴각)를 센다. 남는 기록은 `abandoned` — 화면이 한 번 알린다.
 */
export function syncAiBattle(profile: PlayerProfile, nowMs: number, outages: readonly Outage[] = []): PlayerProfile {
  const at = aiAbandonAt(profile);
  if (at === null) return profile;
  // 점검(서버가 멈춘 구간)이 판 가운데에 끼었으면 패배가 아니라 무효 + 환불이다 — 정산보다 먼저 본다 (2026-12-18 기획자)
  const cut = cutAt(outages, fightingAi(profile)!.startedAt!, at, nowMs);
  if (cut !== null) return voidAiBattle(profile, cut.at, cut.kind);
  if (nowMs < at) return profile;
  return forfeitAiBattle(profile, at);
}

/**
 * 싸우는 중인 AI 대전을 **무효로** 끝낸다 — 점검으로 끊긴 판 (2026-12-18 기획자, `maintenance.ts`). 참가비 군량과 들고 간 아이템을
 * 돌려주고, 전적 · 부상 · 단계 · 방어 기록은 남기지 않는다. 남는 기록은 `voided` — 화면이 한 번 알린다. 싸우는 중이 아니면 그대로.
 */
export function voidAiBattle(profile: PlayerProfile, at: number, by: OutageKind = 'maintenance'): PlayerProfile {
  const ai = fightingAi(profile);
  if (!ai) return profile;
  if (ai.ruins) return { ...refundRuins(profile, ai), aiBattle: { ...ai, status: 'voided', settledAt: at, cutBy: by } };
  // 배수진 — 넘긴 Wave까지는 정산하고 나머지를 돌려준다
  if (ai.waves) return { ...refundWaves(settleWavesHere(profile, ai, at), ai), aiBattle: { ...ai, status: 'voided', settledAt: at, cutBy: by } };
  const officers = ai.picks.map((p) => p.officer);
  const refunded = settleCarried(refundGrain(profile, ai.picks.length, officers), false, 'ai');
  return { ...refunded, aiBattle: { ...ai, status: 'voided', settledAt: at, cutBy: by } };
}

/** 끊긴 배수진 — 덧붙여 둔 수까지의 판에서 넘긴 Wave를 센다. 재생이 안 되는 기록이면 아무것도 안 준다 */
function settleWavesHere(profile: PlayerProfile, ai: AiBattleState, at: number): PlayerProfile {
  const replay = replayPrefix(replayInput(ai, ai.intents ?? []));
  return replay.ok ? settleWaves(profile, ai, replay.state, at).profile : profile;
}

/**
 * 싸우는 중인 AI 대전을 `at` 시각에 **패배로 정산**한다 — `syncAiBattle`(시작 + 60분)과 관리자의 「지금 정리」
 * (`admin.ts`)가 함께 쓰는 하나다. 싸우는 중이 아니면 그대로 돌려준다.
 */
export function forfeitAiBattle(profile: PlayerProfile, at: number): PlayerProfile {
  const ai = fightingAi(profile);
  if (!ai || ai.startedAt === undefined) return profile;
  // 옛 전장 — 진 판은 아무것도 안 준다. 기록도 그대로다
  if (ai.ruins) return { ...profile, aiBattle: { ...ai, status: 'abandoned', settledAt: at } };
  if (ai.waves) return { ...settleWavesHere(profile, ai, at), aiBattle: { ...ai, status: 'abandoned', settledAt: at } };
  const replay = replayPrefix(replayInput(ai, ai.intents ?? []));
  // 재생이 안 되는 기록(덧붙이기가 막으므로 오지 않는다)이면 처음 판으로 센다 — 정산은 막지 않는다
  const fresh = replay.ok ? null : aiBattleState({ ...ai, intents: [] });
  const base = replay.ok ? replay.state : fresh?.ok ? fresh.state : null;
  if (!base) return { ...profile, aiBattle: { ...ai, status: 'abandoned', settledAt: at } };
  const applied = applyBattleResult(profile, outcomeOf(ai, base, 'lose', at, squadNameOf(profile, ai)), ai.seed);
  return { ...settleCarried(applied.profile, true, 'ai'), aiBattle: { ...ai, status: 'abandoned', settledAt: at } };
}
