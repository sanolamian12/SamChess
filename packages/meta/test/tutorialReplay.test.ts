/**
 * 튜토리얼 재생 검증(`replayTutorial`, 2026-11-30 부대 통합 4단계) — 대본대로 둔 수는 서버 재생도 이기고,
 * 모자라거나 · 남거나 · 다른 판의 수거나 · 망가진 기록은 떨어진다.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Intent } from '@samchess/rules';
import { ALL_TUTORIALS, TUTORIAL_HUMAN_SIDE, replayTutorial, replayTutorialStage, tutorialStages } from '../src/index.ts';
import type { TutorialId } from '../src/index.ts';
import { play, record } from './tutorialPlay.ts';

/** 대본대로 둔 판마다의 수 */
function logsOf(id: TutorialId): Intent[][] {
  return tutorialStages(id).map((stage) => {
    const { end, intents } = record(() => play(stage));
    assert.equal(end.winner, TUTORIAL_HUMAN_SIDE, `${id} 대본대로 두면 이긴다`);
    return intents;
  });
}

test('튜토리얼 재생 — 모든 판(전투 기초 다섯 · S급 서른)을 대본대로 둔 수는 서버 재생도 이긴다', () => {
  for (const id of ALL_TUTORIALS) {
    const r = replayTutorial(id, logsOf(id));
    assert.deepEqual(r, { ok: true }, `${id}: ${r.ok ? '' : r.reason}`);
  }
});

test('튜토리얼 재생 — 수가 모자라면 · 남으면 · 기록이 없으면 떨어진다', () => {
  const logs = logsOf('basic-1');
  const last = logs.length - 1;
  const short = logs.map((l, i) => (i === last ? l.slice(0, -1) : l));
  assert.equal(replayTutorial('basic-1', short).ok, false, '마지막 수를 뺐다');
  const long = logs.map((l, i) => (i === last ? [...l, { t: 'endTurn' } as Intent] : l));
  assert.equal(replayTutorial('basic-1', long).ok, false, '수를 하나 더 붙였다');
  assert.equal(replayTutorial('basic-1', []).ok, false, '기록 없음');
  assert.equal(replayTutorial('basic-1', logs.slice(0, -1)).ok, false, '판 하나가 빠졌다');
  assert.equal(replayTutorial('basic-1', null).ok, false);
  assert.equal(replayTutorial('basic-1', logs.map(() => [42])).ok, false, '수가 아닌 것');
});

test('튜토리얼 재생 — 다른 판의 수로는 못 끝낸다 · 항복은 이긴 판이 아니다', () => {
  assert.equal(replayTutorial('basic-2', logsOf('basic-1')).ok, false);
  const [stage] = tutorialStages('basic-3');
  assert.equal(replayTutorialStage(stage!, [{ t: 'surrender' } as Intent]).ok, false);
});

test('튜토리얼 재생 — 대결의 공개는 보낸 패를 안 믿고 서버가 다시 채운다', () => {
  const logs = logsOf('basic-duel');
  const reveals = logs.flat().filter((x) => x.t === 'duelReveal');
  assert.ok(reveals.length > 0, '대결 판에 공개가 있다');
  // 적의 패를 「사람이 지는 쪽」으로 바꿔 보내도 결말은 같다 — 서버가 채운 패로 둔다
  const forged = logs.map((l) => l.map((x) => (x.t === 'duelReveal' ? { t: 'duelReveal', fill: { P2: 'paper', P1: 'rock' } } as Intent : x)));
  assert.deepEqual(replayTutorial('basic-duel', forged), { ok: true });
});
