/**
 * **튜토리얼 재생 검증** (2026-11-30 부대 통합 4단계, 기획자 결정 17) — 판마다 사람이 낸 수를 받아 서버가 처음부터 다시 두고,
 * **판마다 사람이 이겼을 때만** 끝낸 것으로 적는다.
 *
 * 예전에는 판 id만 보내면 끝낸 것으로 적혔다(`POST /tutorial/complete`). 보상이 군량 · 자재 한 톨씩일 때는 남겨 둔 공백이었는데
 * 전투 기초 다섯이 D ~ S급 새 장수를 주면서(3단계) 값이 커졌다.
 *
 * 튜토리얼 판은 **전부 결정적**이다 — 시드 · 장수가 데이터에 고정이고(`tutorialBattles.ts`), 적의 차례(`tutorialEnemyTurn`) ·
 * 판 도중의 장면(`tutorialSceneHook`) · 대결의 답(`tutorialDuelAi`) · 공개(`tutorialDuelReveal`)가 판의 상태로만 정해진다.
 * 그래서 사람의 수만 있으면 서버가 같은 판을 낸다. 걸음은 화면의 판정 주체(`client/battle/transport.ts`의 `LocalTransport`)와
 * **같은 차례**로 민다 — 한 걸음 → 대결의 AI 답 → 장면 고리. 순서가 갈리면 장면이 다른 자리에 끼어 재생이 어긋난다.
 *
 * - **공개(`duelReveal`)는 보낸 값을 안 믿는다** — 서버가 `tutorialDuelReveal`로 다시 채운다(기록은 「여기서 카운트가 끝났다」의 자리일 뿐).
 * - 안내가 막는 명령(대본 밖의 수)은 **재생이 막지 않는다** — 화면이 막는 것은 연출이고, 규칙대로 두어 이겼으면 이긴 것이다.
 *
 * 순수 함수다. 시계 · 난수를 들이지 않는다.
 */

import { advanceTime, apply, controllingSide, createBattle, validate } from '@samchess/rules';
import type { BattleEvent, BattleState, Intent, Side } from '@samchess/rules';
import type { TutorialId } from './tutorial.ts';
import { TUTORIAL_HUMAN_SIDE, tutorialDuelAi, tutorialDuelReveal, tutorialEnemyTurn, tutorialSceneHook, tutorialStages } from './tutorialBattles.ts';
import type { TutorialStage } from './tutorialBattles.ts';

/** 한 판에 받는 수의 상한 — 가장 긴 S급 판도 수십 수다. 넘으면 조작된 기록으로 본다 */
export const TUTORIAL_LOG_MAX = 2_000;
/** 걸음 상한 — 시간 진행 · 적의 차례까지 센다 */
const MAX_STEPS = 20_000;

export type TutorialReplayResult = { ok: true } | { ok: false; reason: string };

const AI_SIDE: Side = 'P2';

/** 판 하나를 받은 수로 끝까지 — 사람이 이겼으면 `ok` */
export function replayTutorialStage(stage: TutorialStage, intents: readonly Intent[]): TutorialReplayResult {
  const human = TUTORIAL_HUMAN_SIDE;
  const enemy = tutorialEnemyTurn(stage);
  const scene = tutorialSceneHook(stage);
  let state = createBattle(stage.config);

  /** 한 걸음 — `LocalTransport.run()`과 같은 차례: 적용 → 대결의 AI 답(`settleDuel`) → 장면 고리(`after`) */
  const run = (step: { state: BattleState; events: BattleEvent[] }): void => {
    state = step.state;
    const events = [...step.events];
    for (let guard = 0; state.phase === 'duel' && guard < 4; guard++) {
      const ai = tutorialDuelAi(state, AI_SIDE);
      if (!ai) break;
      const r = apply(state, AI_SIDE, ai);
      state = r.state;
      events.push(...r.events);
    }
    const extra = scene?.(state, events);
    if (extra) state = extra.state;
  };

  let idx = 0;
  for (let step = 0; step < MAX_STEPS; step++) {
    if (state.phase === 'finished') {
      if (idx !== intents.length) return { ok: false, reason: '쓰지 않은 수가 남았다' };
      return state.winner === human ? { ok: true } : { ok: false, reason: '이기지 못한 판이다' };
    }
    if (state.phase === 'deploy' && !state.ready[AI_SIDE]) { run(apply(state, AI_SIDE, { t: 'ready' })); continue; }
    if (state.phase === 'scout' || state.phase === 'running') { run(advanceTime(state)); continue; }
    if (state.phase === 'control') {
      const unit = state.activeUnit ? state.units[state.activeUnit] : undefined;
      if (unit && controllingSide(state, unit) !== human) { run(enemy(state)); continue; }
    }

    const intent = intents[idx];
    if (!intent) return { ok: false, reason: '수가 모자라 판이 안 끝났다' };
    idx++;
    if (intent.t === 'duelReveal') {
      if (state.phase !== 'duel' || state.duel?.step !== 'round') return { ok: false, reason: `거부된 수(${idx - 1}번째, duelReveal): 합 중이 아니다` };
      run(apply(state, human, tutorialDuelReveal(state)));
      continue;
    }
    // 받는 쪽의 응답 마감 — 판정 주체가 받는 쪽 진영으로 넣는다(`LocalTransport.expireDuelStep`)
    const side = intent.t === 'duelAnswerTimeout' && state.duel ? state.units[state.duel.defender]!.side : human;
    const check = validate(state, side, intent);
    if (!check.ok) return { ok: false, reason: `거부된 수(${idx - 1}번째, ${intent.t}): ${check.reason}` };
    run(apply(state, side, intent));
  }
  return { ok: false, reason: '재생이 끝나지 않았다' };
}

/**
 * 튜토리얼 하나를 받은 기록으로 검증한다 — `logs[i]`는 i번째 판에서 **이긴 시도**의 수.
 * 판 수가 다르거나, 한 판이라도 못 이겼거나, 기록이 망가져 엔진이 던지면 실패다.
 */
export function replayTutorial(id: TutorialId, logs: unknown): TutorialReplayResult {
  const stages = tutorialStages(id);
  if (!Array.isArray(logs) || logs.length !== stages.length) return { ok: false, reason: `판이 ${stages.length}개인데 기록이 맞지 않는다` };
  for (let i = 0; i < stages.length; i++) {
    const log = logs[i] as unknown;
    if (!Array.isArray(log) || log.length > TUTORIAL_LOG_MAX
      || !log.every((x) => typeof x === 'object' && x !== null && typeof (x as { t?: unknown }).t === 'string')) {
      return { ok: false, reason: `${i + 1}번째 판의 기록이 망가졌다` };
    }
    let r: TutorialReplayResult;
    try {
      r = replayTutorialStage(stages[i]!, log as Intent[]);
    } catch (e) {
      r = { ok: false, reason: `재생이 던졌다: ${e instanceof Error ? e.message : String(e)}` };
    }
    if (!r.ok) return { ok: false, reason: `${i + 1}번째 판: ${r.reason}` };
  }
  return { ok: true };
}
