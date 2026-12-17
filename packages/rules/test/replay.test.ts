/**
 * 재생 검증(`replayLocalMatch`) 회귀 — AI 대전 서버 이관(§5-96)의 핵심 계약이다.
 *
 * 여기서 도는 "참조 시뮬레이션"은 `replayLocalMatch` 내부와 **독립적으로** 다시
 * 적는다 — 같은 코드를 두 번 부르는 것으로는 자기 자신의 버그를 못 잡는다.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { advanceTime, apply, createBattle, validate } from '../src/battle.ts';
import { takeTurn } from '../src/ai.ts';
import { controllingSide } from '../src/state.ts';
import { replayLocalMatch, replayMemo, replayPrefix, setReplayMemo } from '../src/replay.ts';
import type { BattleState, Intent, RosterEntry } from '../src/types.ts';
import { R } from './fixtures.ts';

const ROSTERS: { P1: RosterEntry[]; P2: RosterEntry[] } = {
  P1: [R('yu-bi', 'King'), R('gwan-u', 'Rock'), R('jo-sik', 'Pawn')],
  P2: [R('jo-jo', 'King'), R('jang-hap', 'Bishop'), R('heon-je', 'Queen')],
};

/**
 * "사람"이 P1을 잡고 **언제나 [차례 넘기기 없는 그냥 턴 종료]만** 두는 참조
 * 시뮬레이션. P2는 진짜 AI(`takeTurn`)라 결국 어느 한쪽이 끝낸다. 사람이 낸
 * 의도(전부 `endTurn`)를 기록해 둔다 — `replayLocalMatch`에 그대로 먹인다.
 */
function playReference(seed: number): { state: BattleState; humanIntents: Intent[] } {
  let state = createBattle({ matchId: 'replay-test', seed, mode: '3v3', rosters: ROSTERS });
  const humanIntents: Intent[] = [];
  /*
   * **AI(P2)가 먼저 준비한다** — 실제 `LocalTransport.open()`이 그렇게 한다(사람
   * 쪽이 아닌 진영을 배치 시작 즉시 자동으로 준비시킨다). 사람의 `ready`만 기록한다.
   */
  state = apply(state, 'P2', { t: 'ready' }).state;
  state = apply(state, 'P1', { t: 'ready' }).state;
  humanIntents.push({ t: 'ready' });

  for (let guard = 0; guard < 5_000 && state.phase !== 'finished'; guard++) {
    if (state.phase === 'scout' || state.phase === 'running') {
      state = advanceTime(state).state;
      continue;
    }
    if (state.phase === 'control') {
      const unit = state.activeUnit ? state.units[state.activeUnit] : undefined;
      if (!unit) break;
      if (controllingSide(state, unit) === 'P1') {
        const intent: Intent = { t: 'endTurn' };
        assert.equal(validate(state, 'P1', intent).ok, true);
        state = apply(state, 'P1', intent).state;
        humanIntents.push(intent);
      } else {
        state = takeTurn(state).state;
      }
      continue;
    }
    break;
  }
  assert.equal(state.phase, 'finished', '참조 시뮬레이션이 안 끝났다 — 시드나 로직을 확인할 것');
  return { state, humanIntents };
}

test('재생은 실제로 돌린 판과 같은 결말을 낸다', () => {
  const { state: ref, humanIntents } = playReference(7);

  const replay = replayLocalMatch({
    matchId: 'replay-test', mode: '3v3', seed: 7, humanSide: 'P1',
    rosters: ROSTERS, deploy: null, humanIntents,
  });

  assert.equal(replay.ok, true);
  if (!replay.ok) return;
  assert.equal(replay.state.winner, ref.winner);
  assert.equal(replay.state.outcome, ref.outcome);
  assert.equal(replay.state.rngCursor, ref.rngCursor);
  assert.deepEqual(replay.state.log, ref.log);
});

test('같은 입력을 두 번 재생하면 완전히 같은 상태가 나온다', () => {
  const { humanIntents } = playReference(11);
  const input = {
    matchId: 'replay-test', mode: '3v3' as const, seed: 11, humanSide: 'P1' as const,
    rosters: ROSTERS, deploy: null, humanIntents,
  };
  const a = replayLocalMatch(input);
  const b = replayLocalMatch(input);
  assert.equal(a.ok, true);
  assert.equal(b.ok, true);
  if (!a.ok || !b.ok) return;
  assert.deepEqual(a.state, b.state);
});

test('조작된 의도(불법 수)는 재생을 거부한다', () => {
  const { humanIntents } = playReference(13);
  // 첫 번째 사람 의도를 있을 수 없는 것으로 바꿔치기한다
  const tampered = [{ t: 'attack', targets: [] } as Intent, ...humanIntents.slice(1)];

  const replay = replayLocalMatch({
    matchId: 'replay-test', mode: '3v3', seed: 13, humanSide: 'P1',
    rosters: ROSTERS, deploy: null, humanIntents: tampered,
  });

  assert.equal(replay.ok, false);
});

/**
 * **받은 의도까지만 재생하면 끊긴 그 자리다** — 도적떼 재개(2026-10-15).
 *
 * 참조 판을 두면서 사람이 둘 때마다 **두기 직전의 상태**를 찍어 둔다. `replayPrefix(앞 k개)`는
 * k번째 사진과 같아야 한다 — 「다음 사람 차례에서 멈춘다」가 실제로 그 자리인지를 독립적으로 본다.
 */
test('★ 앞 k개만 재생하면 사람이 k번째 수를 두기 직전의 판이다', () => {
  const seed = 19;
  let state = createBattle({ matchId: 'replay-test', seed, mode: '3v3', rosters: ROSTERS });
  const intents: Intent[] = [];
  const before: BattleState[] = [];
  state = apply(state, 'P2', { t: 'ready' }).state;
  before.push(state);
  state = apply(state, 'P1', { t: 'ready' }).state;
  intents.push({ t: 'ready' });
  for (let guard = 0; guard < 5_000 && state.phase !== 'finished'; guard++) {
    if (state.phase === 'scout' || state.phase === 'running') { state = advanceTime(state).state; continue; }
    const unit = state.activeUnit ? state.units[state.activeUnit] : undefined;
    if (state.phase !== 'control' || !unit) break;
    if (controllingSide(state, unit) !== 'P1') { state = takeTurn(state).state; continue; }
    before.push(state);
    state = apply(state, 'P1', { t: 'endTurn' }).state;
    intents.push({ t: 'endTurn' });
  }
  assert.equal(state.phase, 'finished');
  assert.ok(intents.length > 3, '중간을 볼 만큼 길어야 한다');

  const input = { matchId: 'replay-test', mode: '3v3' as const, seed, humanSide: 'P1' as const, rosters: ROSTERS, deploy: null };
  for (const k of [0, 1, Math.floor(intents.length / 2), intents.length - 1]) {
    const r = replayPrefix({ ...input, humanIntents: intents.slice(0, k) });
    assert.equal(r.ok, true, `앞 ${k}개`);
    if (!r.ok) return;
    assert.deepEqual(r.state, before[k], `앞 ${k}개를 재생한 판이 ${k}번째 수 직전과 다르다`);
    // 검증 쪽은 같은 기록을 「안 끝났다」로 거부한다 — 둘이 같은 걸음이되 끝만 다르다
    assert.equal(replayLocalMatch({ ...input, humanIntents: intents.slice(0, k) }).ok, false);
  }
  // 다 주면 끝난 판 — 검증과 같은 상태다
  const all = replayPrefix({ ...input, humanIntents: intents });
  const full = replayLocalMatch({ ...input, humanIntents: intents });
  assert.equal(all.ok && full.ok, true);
  if (all.ok && full.ok) assert.deepEqual(all.state, full.state);
  // 거부될 수가 끼면 실패 — 서버가 덧붙이기를 거절하는 근거다
  assert.equal(replayPrefix({ ...input, humanIntents: [...intents.slice(0, 2), { t: 'attack', targets: [] } as Intent] }).ok, false);
});

test('의도가 모자라면(끝까지 안 두면) 재생을 거부한다', () => {
  const { humanIntents } = playReference(17);
  const replay = replayLocalMatch({
    matchId: 'replay-test', mode: '3v3', seed: 17, humanSide: 'P1',
    rosters: ROSTERS, deploy: null, humanIntents: humanIntents.slice(0, -1),
  });
  assert.equal(replay.ok, false);
});

/**
 * **아이템을 쓴 판도 그대로 재생된다** (2026-09-23, GDD §6.5).
 *
 * 서버는 사람이 낸 의도만 받아 처음부터 다시 계산한다 — 아이템이 난수를 쓰거나
 * 계정 쪽 시계를 읽으면 여기서 갈린다. **「무엇을 들었는가」는 서버가 계정에서
 * 다시 만든 로스터가 정한다**(`toRosterEntries`) — 그래서 이 검사는 `rosters`에
 * `held`를 실어 그 자리를 흉내 낸다.
 */
test('★ 아이템을 쓴 판이 그대로 재생된다 — 난수도 시계도 안 탄다', () => {
  const HELD: { P1: RosterEntry[]; P2: RosterEntry[] } = {
    P1: [{ ...ROSTERS.P1[0]!, held: 'yeong-gi' }, ROSTERS.P1[1]!, ROSTERS.P1[2]!],
    P2: ROSTERS.P2,
  };

  // 참조 시뮬레이션 — 사람은 쓸 수 있게 되는 첫 순간에 아이템을 쓰고 나머지는 턴 종료
  let state = createBattle({ matchId: 'replay-item', seed: 23, mode: '3v3', rosters: HELD });
  const humanIntents: Intent[] = [];
  state = apply(state, 'P2', { t: 'ready' }).state;
  state = apply(state, 'P1', { t: 'ready' }).state;
  humanIntents.push({ t: 'ready' });

  let used = false;
  for (let guard = 0; guard < 5_000 && state.phase !== 'finished'; guard++) {
    if (state.phase === 'scout' || state.phase === 'running') {
      state = advanceTime(state).state;
      continue;
    }
    if (state.phase !== 'control') break;
    const unit = state.activeUnit ? state.units[state.activeUnit] : undefined;
    if (!unit) break;
    if (controllingSide(state, unit) !== 'P1') { state = takeTurn(state).state; continue; }

    const intent: Intent = !used && validate(state, 'P1', { t: 'useItem' }).ok
      ? { t: 'useItem' } : { t: 'endTurn' };
    if (intent.t === 'useItem') used = true;
    state = apply(state, 'P1', intent).state;
    humanIntents.push(intent);
  }
  assert.equal(used, true, '아이템을 한 번은 썼어야 이 검사가 뜻이 있다');
  assert.equal(state.phase, 'finished');

  const replay = replayLocalMatch({
    matchId: 'replay-item', mode: '3v3', seed: 23, humanSide: 'P1',
    rosters: HELD, deploy: null, humanIntents,
  });
  assert.equal(replay.ok, true);
  if (!replay.ok) return;
  assert.deepEqual(replay.state.log, state.log);
  assert.equal(replay.state.units['P1-King' as keyof typeof replay.state.units]!.itemUsed, true);
});

/*
 * ── 멈춘 자리의 기억 (2026-12-18 부하 시험) ──
 * 서버는 한 수를 덧붙일 때마다 재생한다. 기억을 켜면 멈춘 자리에서 이어 두는데, **처음부터 둔 것과 한 글자도 달라선 안 된다.**
 */
const memoInput = (seed: number, humanIntents: readonly Intent[]) => ({
  matchId: 'replay-test', mode: '3v3' as const, seed, humanSide: 'P1' as const, rosters: ROSTERS, deploy: null, humanIntents,
});

test('★ 기억을 켜고 한 수씩 덧붙여도 처음부터 둔 판과 같다 — 매 수 · 끝까지', () => {
  const { humanIntents } = playReference(7);
  const scratch = (n: number) => replayPrefix(memoInput(7, humanIntents.slice(0, n)));
  const fromScratch = humanIntents.map((_, i) => scratch(i + 1));
  const full = replayLocalMatch(memoInput(7, humanIntents));

  const m = replayMemo(10);
  let hits = 0;
  setReplayMemo({ get: (k) => { const v = m.get(k); if (v) hits++; return v; }, set: (k, v) => m.set(k, v) });
  try {
    for (let n = 1; n <= humanIntents.length; n++) {
      const r = replayPrefix(memoInput(7, humanIntents.slice(0, n)));
      assert.deepEqual(r, fromScratch[n - 1], `${n}번째 수에서 갈렸다`);
    }
    assert.ok(hits >= humanIntents.length - 1, `이어 두지 않았다(hits ${hits})`);
    assert.deepEqual(replayLocalMatch(memoInput(7, humanIntents)), full);
  } finally {
    setReplayMemo(null);
  }
});

test('기억과 앞부분이 다르면 처음부터 둔다 — 다른 수 · 다른 시드는 기억을 안 쓴다', () => {
  const { humanIntents } = playReference(11);
  const m = replayMemo(10);
  setReplayMemo(m);
  try {
    assert.equal(replayPrefix(memoInput(11, humanIntents.slice(0, 3))).ok, true);
    // 앞부분이 바뀐 기록(셋째 수를 갈아 끼움) — 기억으로 이어 두면 통과해 버릴 것을 처음부터 둬 거부해야 한다
    const forged: Intent[] = [...humanIntents.slice(0, 2), { t: 'surrender' }, ...humanIntents.slice(3, 5)];
    setReplayMemo(null);
    const want = replayPrefix(memoInput(11, forged));
    setReplayMemo(m);
    assert.deepEqual(replayPrefix(memoInput(11, forged)), want);
    // 다른 시드는 다른 열쇠다
    const other = replayPrefix(memoInput(12, humanIntents.slice(0, 1)));
    setReplayMemo(null);
    assert.deepEqual(other, replayPrefix(memoInput(12, humanIntents.slice(0, 1))));
  } finally {
    setReplayMemo(null);
  }
});

test('DB가 키 순서를 바꿔 돌려줘도 같은 판으로 알아본다', () => {
  const { humanIntents } = playReference(7);
  const m = replayMemo(10);
  setReplayMemo(m);
  try {
    replayPrefix(memoInput(7, humanIntents.slice(0, 4)));
    let hits = 0;
    setReplayMemo({ get: (k) => { const v = m.get(k); if (v) hits++; return v; }, set: (k, v) => m.set(k, v) });
    const shuffled = JSON.parse(JSON.stringify(memoInput(7, humanIntents.slice(0, 5)), (_k, v: unknown) =>
      (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).reverse()) : v)));
    replayPrefix(shuffled);
    assert.equal(hits, 1);
  } finally {
    setReplayMemo(null);
  }
});

test('기억은 판 limit개까지 — 가장 오래 안 쓴 것부터 버린다', () => {
  const m = replayMemo(2);
  const mark = { state: {} as BattleState, used: 0, steps: 0, prefix: '[]' };
  m.set('a', mark); m.set('b', mark);
  m.get('a');
  m.set('c', mark);
  assert.equal(m.size(), 2);
  assert.equal(m.get('b'), undefined);
  assert.ok(m.get('a') && m.get('c'));
});
