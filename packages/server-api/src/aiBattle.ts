/**
 * AI 대전 — **판 시작을 서버가 굳히고, 적힌 판만 한 번 정산한다** (2026-10-15, 규칙은 `@samchess/meta`의 `aiBattle.ts`).
 *
 * AI 대전은 여전히 `LocalTransport`(클라이언트 프로세스)가 실시간으로 판정한다 — 서버가 판마다 방을 붙들지 않는다
 * (§5-96, 부하 때문에 기각한 안). 바뀐 것은 판의 **앞과 뒤**다.
 *  · 상대 찾기 — AI 단계전(`/ladder/match`) · 공성전(`/siege/match`). 시드를 서버가 뽑는다(`randomInt`). 순수 AI 대전(`/battle/ai-match`)은
 *    2026-12-01에 걷었다(부대 통합 — 야전은 선전포고, AI는 단계전).
 *  · 시작(`/battle/ai-start`) — 참가비 · 휴대품을 내고 명단 · 배치를 굳힌다. 예전 `/battle/fee`의 자리다.
 *  · 싸우는 동안(`/battle/ai-intents`) — 도적떼와 같은 덧붙이기. 끊기면 이것으로 그 자리에서 이어 둔다. **계정을 안 읽는다** —
 *    싸우는 판만 든 작은 표(`fight_log`)로 끝낸다(2026-12-17, `fightLog.ts`). 거기 없는 판이면 계정을 읽는 길로 간다.
 *  · 정산(`/battle/ai-result`) — 적힌 판을 재생해 맞으면 반영하고 **지운다.** 예전에는 같은 승리 기록을 다시 보내면
 *    보상이 다시 나왔다(시드 · 상대 눈금도 클라이언트 값이었다).
 *
 * 무승부도 이 정산을 지난다 — 패배와 같은 보상이라 고를 것이 없다(2026-10-27, 예전에는 택1 뒤 `/battle/draw-result`).
 *
 * 그 밖의 쓰기는 `mutateProfile()`(행 잠금) 안에서 meta의 순수 함수로 한다. 시작 + 60분이 지난 판은 그 읽기 자체가
 * 패배로 정산한다(`syncAiBattle`).
 */
import { createHmac, randomInt } from 'node:crypto';
import {
  aiOpponentOf, appendAiIntents, appendToAi, matchLadder, openLadders, revealAiDuel, revealInAi, settleAiBattleIntents, startAiBattle,
} from '@samchess/meta';
import type { AiBattleState, BattleRewards, LadderKind, MatchOpponent, PlayerProfile, RuinsReport, SettledAi, ReasonParams, WavesReport } from '@samchess/meta';
import type { Intent } from '@samchess/rules';
import { pool } from './db.ts';
import { appendFight } from './fightLog.ts';
import { mutateProfile } from './profileStore.ts';
import { dailyWinStep, insertDailyWinMail } from './dailyWin.ts';
import { saveRuinsScore } from './ruins.ts';
import { logDefense } from './siege.ts';

export type AiAction<T> =
  | ({ ok: true } & T)
  | { ok: false; status: 400 | 404 | 409; reason: string; code?: string; params?: ReasonParams };

const NO_PROFILE = { ok: false as const, status: 404 as const, reason: 'no profile' };
/** 규칙이 거절한 것 — 「상태가 맞지 않는다」는 409, 모양이 틀린 것은 400 */
const rejected = (r: { reason: string; code: string; params?: ReasonParams }) => ({
  ok: false as const, status: (r.code === 'ai.badPicks' || r.code === 'ai.cannotStart' ? 400 : 409) as 400 | 409,
  reason: r.reason, code: r.code, ...(r.params ? { params: r.params } : {}),
});

/**
 * 1. **AI 상대**의 판 (2026-12-01 → 2026-12-07 출정하기 지도, meta `ladder.ts`) — 명단은 계정의 공격대, 상대는 고른 칸(단계)에 굳힌 것.
 * 처음 여는 갈래면 다섯 칸을 여므로 그것도 저장한다. 시드(판의 난수)는 서버가 뽑는다.
 * 그 뒤는 AI 대전의 시작 · 덧붙이기 · 정산 그대로이고, 이기면 정산이 그 칸을 격파로 적는다(다섯을 다 깨면 다음 벌).
 */
export async function matchLadderAction(uid: string, kind: LadderKind, stage: number):
  Promise<AiAction<{ seed: number; opponent: MatchOpponent; profile: PlayerProfile }>> {
  const seed = randomInt(0, 2 ** 31);
  return mutateProfile<AiAction<{ seed: number; opponent: MatchOpponent; profile: PlayerProfile }>>(uid, (profile) => {
    if (!profile) return { next: null, value: NO_PROFILE };
    const r = matchLadder(profile, kind, stage, seed);
    if (!r.ok) return { next: null, value: rejected(r) };
    return { next: r.profile, value: { ok: true, seed: r.ai.seed, opponent: aiOpponentOf(r.ai), profile: r.profile } };
  });
}

/** 출정 화면에 들어올 때 — AI 상대 두 갈래의 벌을 연다 · 다섯으로 채운다(시드는 서버가). 바뀐 것이 없으면 저장하지 않는다 */
export async function openLaddersAction(uid: string): Promise<AiAction<{ profile: PlayerProfile }>> {
  const seed = randomInt(0, 2 ** 31);
  return mutateProfile<AiAction<{ profile: PlayerProfile }>>(uid, (profile) => {
    if (!profile) return { next: null, value: NO_PROFILE };
    const next = openLadders(profile, seed);
    return { next: next === profile ? null : next, value: { ok: true, profile: next } };
  });
}

/**
 * 2. 싸우기 시작한다 — 참가비 · 휴대품 · 명단 굳히기가 한 번에. **출정의 문**이라 도적떼를 출몰시키고, 살아 있으면 막는다.
 * 막혔어도 방금 출몰한 도적떼는 저장한다(`next: profile`) — `applyGrainAction`과 같은 까닭(안 그러면 10분이 다시 선다).
 */
export async function startAiAction(uid: string): Promise<AiAction<{ profile: PlayerProfile; ai: AiBattleState }>> {
  const now = Date.now();
  return mutateProfile<AiAction<{ profile: PlayerProfile; ai: AiBattleState }>>(uid, (profile) => {
    if (!profile) return { next: null, value: NO_PROFILE };
    const r = startAiBattle(profile, now);
    if (!r.ok) return { next: profile, value: rejected(r) };
    return { next: r.profile, value: { ok: true, profile: r.profile, ai: r.ai } };
  }, { spawnRaid: true });
}

/** 싸우는 동안 낸 의도를 덧붙인다 — 저장된 길이만 돌려준다(매 수마다 오는 요청이다) */
export async function appendAiIntentsAction(uid: string, from: number, intents: readonly Intent[]):
  Promise<AiAction<{ have: number }>> {
  const quick = await appendFight<'ai', AiAction<{ have: number }>>(pool, uid, 'ai', Date.now(), (f) => {
    const r = appendToAi({ ...f.setup, intents: f.intents }, from, intents);
    if (!r.ok) return { value: rejected(r), fresh: [] };
    const log = r.ai.intents ?? [];
    return { value: { ok: true, have: log.length }, fresh: log.slice(f.intents.length) };
  });
  if (quick) return quick;
  return mutateProfile<AiAction<{ have: number }>>(uid, (profile) => {
    if (!profile) return { next: null, value: NO_PROFILE };
    const r = appendAiIntents(profile, from, intents);
    if (!r.ok) return { next: null, value: rejected(r) };
    return { next: r.profile, value: { ok: true, have: r.profile.aiBattle?.intents?.length ?? 0 } };
  });
}

/**
 * 대결의 패를 고르는 서버 비밀 — 내부 호출 비밀(운영에서는 32자 이상이 아니면 서버가 안 뜬다, `environment.ts`)에서 쓰임을 갈라 낸다.
 * 클라이언트가 모르는 값이라 판의 시드를 알아도 AI 패를 미리 못 읽는다(GDD §3.11 R16).
 */
const duelKey = createHmac('sha256', process.env['INTERNAL_API_SECRET'] ?? '').update('samchess/duel-pick').digest();
export const duelPick = (salt: string, n: number): number =>
  createHmac('sha256', duelKey).update(salt).digest().readUInt32BE(0) % n;

/** 대결의 카운트가 끝났다 — 그때까지의 수를 맡기면 서버가 패를 정해 공개를 적고 돌려준다(설계서 §3-5) */
export async function revealAiDuelAction(uid: string, from: number, intents: readonly Intent[]):
  Promise<AiAction<{ have: number; reveal: Intent }>> {
  const quick = await appendFight<'ai', AiAction<{ have: number; reveal: Intent }>>(pool, uid, 'ai', Date.now(), (f) => {
    const r = revealInAi({ ...f.setup, intents: f.intents }, from, intents, duelPick);
    if (!r.ok) return { value: rejected(r), fresh: [] };
    return { value: { ok: true, have: r.have, reveal: r.reveal }, fresh: (r.ai.intents ?? []).slice(f.intents.length) };
  });
  if (quick) return quick;
  return mutateProfile<AiAction<{ have: number; reveal: Intent }>>(uid, (profile) => {
    if (!profile) return { next: null, value: NO_PROFILE };
    const r = revealAiDuel(profile, from, intents, duelPick);
    if (!r.ok) return { next: null, value: rejected(r) };
    return { next: r.profile, value: { ok: true, have: r.have, reveal: r.reveal } };
  });
}

type Settled = { profile: PlayerProfile; rewards: BattleRewards; ruins?: RuinsReport; waves?: WavesReport };

/** 3. 끝난 판을 정산한다 — 적힌 판만, 한 번만 */
export async function settleAiAction(uid: string, humanIntents: readonly Intent[]):
  Promise<AiAction<Settled>> {
  const now = Date.now();
  let settled: SettledAi | null = null;
  let daily: string | null = null;
  let ruins: RuinsReport | null = null;
  return mutateProfile<AiAction<Settled>>(uid, (profile) => {
    if (!profile) return { next: null, value: NO_PROFILE };
    const r = settleAiBattleIntents(profile, humanIntents, now);
    if (!r.ok) {
      if (r.code === 'ai.replayFailed') console.error(`[ai-battle] 재생 실패 — uid=${uid} reason=${r.reason}`);
      return { next: null, value: rejected(r) };
    }
    settled = r.settled;
    // 옛 전장(2026-12-28) — 하루 첫 승에 안 센다
    if (r.ruins) {
      ruins = r.ruins;
      return { next: r.profile, value: { ok: true, profile: r.profile, rewards: r.rewards, ruins: r.ruins } };
    }
    // 배수진(2026-12-28) — 순위 표는 계정을 쓰는 자리가 적는다(`waves.ts`의 `syncWavesScore`)
    if (r.waves) return { next: r.profile, value: { ok: true, profile: r.profile, rewards: r.rewards, waves: r.waves } };
    // 하루 첫 승리의 전투 아이템(2026-12-18) — AI 대전 · 공성전
    const won = dailyWinStep(r.profile, r.settled.result === 'win', now);
    daily = won?.item ?? null;
    const next = won?.profile ?? r.profile;
    return { next, value: { ok: true, profile: next, rewards: r.rewards } };
  }, {
    // 공성전이면 방어 기록을 **같은 트랜잭션에서** 덧붙인다(GDD §8.8) — 정산과 기록이 갈리지 않는다
    onWrite: async (tx, _prev, next) => {
      const s = settled as SettledAi | null;
      if (s) await logDefense(tx, uid, next, s.ai, s.result, s.intents, 'settled');
      if (daily) await insertDailyWinMail(tx, uid, daily);
      const won = ruins as RuinsReport | null;
      const best = won?.best ? next.jungwon?.ruins?.[won.id] : undefined;
      if (won && best) await saveRuinsScore(tx, uid, won.id, best);
    },
  });
}
