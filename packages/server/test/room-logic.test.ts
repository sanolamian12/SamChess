/**
 * 대전 방의 회귀 — **브라우저 둘을 띄워야만 보이는 것들을 가짜 시계로 잡는다.**
 *
 * 여기서 고정하는 것은 전부 「기다려야 일어나는」 종류다. 사람 손으로 확인하려면
 * 탭 둘을 띄우고 59초·60초·3분을 세야 하고, 그러면 **아무도 다시 안 본다.**
 * `step(room, ev, nowMs)`가 시각을 인자로 받는 이유가 여기 하나에 다 들어 있다.
 *
 * | | 무엇 | 깨지면 |
 * |---|---|---|
 * | ① | 배치 마감의 자동 준비가 **끊긴 쪽에는 안 걸린다** | 이탈 표 첫 줄이 영원히 안 돈다 (§5-69) |
 * | ② | 이탈 표 네 줄 | 끊는 것이 거절보다 싸진다 (§5-65) |
 * | ③ | 제어 20초를 **서버가 잰다** | 넘기기 3번이 「빨리 세 번 누르기」가 된다 |
 * | ④ | 유휴 2분은 **사람의 의도만** 센다 | 아무도 안 두는 판이 영원히 안 접힌다 |
 * | ⑤ | 마감은 진영마다 다르고 **단계가 바뀔 때만** 다시 잰다 | 배치 시간이 되살아난다 |
 */

import { strict as assert } from 'node:assert';
import test from 'node:test';
import {
  CHALLENGE_ANSWER_MS, CONTROL_MS, DUEL_COUNT_MS, DUEL_FIRST_COUNT_MS, DUEL_INTRO_MS, DUEL_MAX_MS, DUEL_OUTRO_MS, DUEL_REVEAL_MS, RECONNECT_GRACE_MS, ROOM_IDLE_MS, SCOUT_MS,
  DUEL_CHALLENGER_PIECE, SKIP_TO_WIN, TIMING_INVARIANTS, applyWire, collectionIntroMs, defaultDeployPos, skippedScoutLimitMs,
} from '@samchess/rules';
import type { Intent, RosterBonus, RosterEntry, ServerMsg, Side, UnitId } from '@samchess/rules';
import { makeAiOpponent } from '@samchess/meta';
import { deadlineFor, openRoom, roomSummary, step } from '../src/room-logic.ts';
import type { RoomState } from '../src/room-logic.ts';
import type { Enlist } from '../src/protocol.ts';

// ═══════════════════════════════════════════════════════════════
// 표본
// ═══════════════════════════════════════════════════════════════

function enlist(entries: RosterEntry[], id: string, deploy: Enlist['deploy'] = null): Enlist {
  return { playerId: id, entries, squadName: `${id}의 부대`, power: 800, deploy };
}

/** 두 사람이 방금 모인 방. 시각은 0에서 시작한다 */
function room(size = 3, seed = 7, deploy?: Record<Side, Enlist['deploy']>): RoomState {
  const a = makeAiOpponent(size, 800, seed);
  const b = makeAiOpponent(size, 800, seed + 1000, a.entries.map((e) => e.officer));
  return openRoom(`t-${seed}`, seed, {
    P1: enlist(a.entries, 'alice', deploy?.P1 ?? null),
    P2: enlist(b.entries, 'bob', deploy?.P2 ?? null),
  }, 0);
}

const tick = (r: RoomState, at: number): ReturnType<typeof step> => step(r, { t: 'tick' }, at);
const intent = (r: RoomState, side: Side, i: Intent, at: number): ReturnType<typeof step> =>
  step(r, { t: 'intent', side, intent: i }, at);

/** 그 진영에게 간 마지막 통 */
const lastFor = (out: { to: Side; msg: ServerMsg }[], side: Side): ServerMsg | undefined =>
  out.filter((o) => o.to === side).at(-1)?.msg;

/** 정찰을 지나 제어 단계까지 간다 — **사람 둘이 정상으로 시작한 판** */
function toControl(r: RoomState): number {
  assert.equal(r.battle.phase, 'scout', '방이 정찰로 안 열렸다');
  const t = SCOUT_MS;
  tick(r, t);
  assert.equal(r.battle.phase, 'control', '정찰 마감이 지났는데 제어로 안 갔다');
  return t;
}

// ═══════════════════════════════════════════════════════════════
// 1. 시간 셋의 관계 — 규칙 그 자체다
// ═══════════════════════════════════════════════════════════════

test('맞물린 시간들 — 하나만 고치면 화면은 아무 말도 안 한다', () => {
  for (const [why, ok] of TIMING_INVARIANTS) assert.ok(ok, why);
  // 근거를 값으로도 남긴다 — 관계식만 두면 「왜 60초인가」가 사라진다
  assert.equal(RECONNECT_GRACE_MS, CONTROL_MS * SKIP_TO_WIN, '유예는 3번 규칙의 하한이다');
});

// ═══════════════════════════════════════════════════════════════
// 2. 방은 배치 없이 정찰부터 열린다 (2026-12-15 기획자)
// ═══════════════════════════════════════════════════════════════

test('방은 정찰로 열린다 — 양쪽 다 준비를 마쳤고, 배치 · 준비 의도는 버린다', () => {
  const r = room();
  assert.equal(r.battle.phase, 'scout', '사람 대 사람 판에 배치 단계가 남았다');
  assert.deepEqual(r.battle.ready, { P1: true, P2: true });
  const placements = Object.values(r.battle.units).filter((u) => u.side === 'P1')
    .map((u) => ({ unit: u.id as UnitId, pos: { x: u.pos.x, y: u.pos.y - 1 } }));
  assert.equal(intent(r, 'P1', { t: 'deploy', placements }, 1_000).out.length, 0, '정찰 중에 자리를 옮겼다');
  assert.equal(intent(r, 'P1', { t: 'ready' }, 1_000).out.length, 0);
});

test('정찰 시간이 지나면 서버가 전투를 연다 · 돌아온 사람의 통에는 남은 만큼만 실린다', () => {
  const r = room();
  const snap = lastFor(step(r, { t: 'joined', side: 'P1' }, 10_000).out, 'P1')!;
  assert.equal(snap.state.phase, 'scout');
  assert.equal(snap.deadlineInMs, SCOUT_MS - 10_000, '통마다 정찰을 다시 셌다');
  assert.equal(tick(r, SCOUT_MS - 1).room.battle.phase, 'scout', '아직 마감 전인데 넘어갔다');
  tick(r, SCOUT_MS);
  assert.equal(r.battle.phase, 'control');
});

test('[전투 시작] — 한쪽만 누르면 그 쪽만 기다리고, 둘 다 누르면 남은 시간을 안 기다린다 (2026-12-15)', () => {
  const r = room();
  const one = step(r, { t: 'begin', side: 'P1' }, 5_000);
  assert.equal(r.battle.phase, 'scout', '한쪽만 눌렀는데 전투가 열렸다');
  assert.equal(lastFor(one.out, 'P1')!.begun, true, '누른 쪽이 기다리는 줄 모른다');
  assert.equal(lastFor(one.out, 'P1')!.deadlineInMs, SCOUT_MS - 5_000, '누르자 정찰을 다시 셌다');
  assert.equal(lastFor(one.out, 'P2'), undefined, '안 누른 쪽의 화면은 그대로다');
  assert.equal(step(r, { t: 'begin', side: 'P1' }, 5_500).out.length, 0, '같은 쪽이 두 번 누른 것을 둘로 셌다');
  assert.equal(r.battle.phase, 'scout');
  // 끊겼다 돌아와도 누른 것은 남는다 — 안 누른 쪽에는 안 실린다
  step(r, { t: 'gone', side: 'P1' }, 6_000);
  assert.equal(lastFor(step(r, { t: 'joined', side: 'P1' }, 7_000).out, 'P1')!.begun, true);
  assert.equal(lastFor(step(r, { t: 'joined', side: 'P2' }, 7_000).out, 'P2')!.begun, undefined);

  const both = step(r, { t: 'begin', side: 'P2' }, 8_000);
  assert.equal(r.battle.phase, 'control', '둘 다 눌렀는데 정찰을 기다린다');
  assert.equal(lastFor(both.out, 'P1')!.state.phase, 'control');
  assert.equal(lastFor(both.out, 'P1')!.begun, undefined, '전투가 열렸는데 아직 기다린다고 한다');
  assert.equal(r.battle.controlStartedAtMs, 8_000);
});

test('[전투 시작]을 한쪽만 눌러도 시간이 다 되면 열린다 · 전투 중의 begin은 버린다', () => {
  const r = room();
  step(r, { t: 'begin', side: 'P2' }, 1_000);
  tick(r, SCOUT_MS - 1);
  assert.equal(r.battle.phase, 'scout');
  tick(r, SCOUT_MS);
  assert.equal(r.battle.phase, 'control');
  assert.equal(step(r, { t: 'begin', side: 'P1' }, SCOUT_MS + 1).out.length, 0);
});

test('정찰 마감은 컬렉션 발동 장면 뒤부터 센다 — 서버와 화면이 같은 함수를 읽는다', () => {
  const a = makeAiOpponent(3, 800, 7);
  const b = makeAiOpponent(3, 800, 1007, a.entries.map((e) => e.officer));
  const hp = (source: string): RosterBonus => ({ source, kind: 'stat', stat: 'hp', value: 1 }) as RosterBonus;
  const r = openRoom('t-intro', 7, {
    P1: enlist([{ ...a.entries[0]!, bonuses: [hp('one'), hp('two')] }, ...a.entries.slice(1)], 'alice'),
    P2: enlist([{ ...b.entries[0]!, bonuses: [hp('one')] }, ...b.entries.slice(1)], 'bob'),
  }, 0);
  const limit = skippedScoutLimitMs(r.battle);
  assert.equal(limit, SCOUT_MS + collectionIntroMs(r.battle));
  assert.ok(limit > SCOUT_MS, '켜진 컬렉션이 있는데 장면 길이가 0이다 — 이 검사가 아무것도 안 본다');
  assert.equal(deadlineFor(r, 0), limit, '정찰 마감에 장면 길이가 안 들었다');
  assert.equal(deadlineFor(r, SCOUT_MS), limit - SCOUT_MS, '화면에 실리는 남은 시간이 서버의 마감과 다르다');
  assert.equal(tick(r, SCOUT_MS).room.battle.phase, 'scout', '장면 길이만큼 정찰을 먼저 닫았다');
  tick(r, limit);
  assert.equal(r.battle.phase, 'control');
});

// ═══════════════════════════════════════════════════════════════
// 3. 이탈 (GDD §3.9)
// ═══════════════════════════════════════════════════════════════

test('정찰 중 한쪽 이탈 — 유예 60초를 넘기면 항복이다. 전투 전이라도 판은 성립했다 (2026-12-15)', () => {
  const r = room();
  step(r, { t: 'gone', side: 'P2' }, 0);
  tick(r, RECONNECT_GRACE_MS - 1);
  assert.notEqual(r.battle.phase, 'finished', '유예 안인데 끝냈다');
  const res = tick(r, RECONNECT_GRACE_MS);
  assert.equal(res.closed, null, '성립한 판에 환불 지시를 실었다');
  assert.equal(r.battle.winner, 'P1');
  assert.equal(r.battle.outcome, 'surrender');
});

test('정찰 이후 한쪽 이탈 — 항복과 같다. 정산 지시가 아니라 평범한 결말이다', () => {
  const r = room();
  const t = toControl(r);
  step(r, { t: 'gone', side: 'P2' }, t);
  const res = tick(r, t + RECONNECT_GRACE_MS);
  assert.equal(res.closed, null, '성립한 판에 정산 지시를 실었다');
  assert.equal(r.battle.phase, 'finished');
  assert.equal(r.battle.winner, 'P1');
  assert.equal(r.battle.outcome, 'surrender', '엔진에 새 결말이 늘었다');
});

test('양쪽 다 사라지면 단계와 무관하게 양쪽 환불', () => {
  const r = room();
  const t = toControl(r);
  step(r, { t: 'gone', side: 'P1' }, t);
  step(r, { t: 'gone', side: 'P2' }, t + 1_000);
  assert.deepEqual(tick(r, t + 1_000 + RECONNECT_GRACE_MS).closed,
    { reason: 'left', refund: ['P1', 'P2'] });
});

test('먼저 끊긴 쪽의 유예가 끝날 때 상대도 끊겨 있으면 재촉할 사람이 없다', () => {
  const r = room();
  const t = toControl(r);
  step(r, { t: 'gone', side: 'P1' }, t);
  step(r, { t: 'gone', side: 'P2' }, t + 30_000);
  // P1의 유예는 끝났지만 P2는 아직 유예 안이다 — 기다린 사람이 없으므로 둔다
  assert.equal(tick(r, t + RECONNECT_GRACE_MS).closed, null, '지킬 사람이 없는데 한쪽-이탈로 끝냈다');
  assert.equal(r.battle.phase, 'control', '아무도 없는데 항복시켰다');
  assert.deepEqual(tick(r, t + 30_000 + RECONNECT_GRACE_MS).closed,
    { reason: 'left', refund: ['P1', 'P2'] });
});

test('끊겼다가 유예 안에 돌아오면 아무 일도 없다 — 스냅샷 한 통을 받는다', () => {
  const r = room();
  const t = toControl(r);
  step(r, { t: 'gone', side: 'P2' }, t);
  const back = step(r, { t: 'joined', side: 'P2' }, t + RECONNECT_GRACE_MS - 1);
  assert.equal(back.out.filter((o) => o.to === 'P2').length, 1, '돌아온 사람에게 통 하나면 된다');
  assert.equal(tick(r, t + RECONNECT_GRACE_MS + 1).closed, null, '돌아왔는데 이탈로 판정했다');
  assert.equal(r.battle.phase, 'control');
});

// ═══════════════════════════════════════════════════════════════
// 4. 유휴 상한 (§5-68)
// ═══════════════════════════════════════════════════════════════

test('양쪽 다 손을 놓으면 유휴 3분에 방을 접고 양쪽 환불한다', () => {
  const r = room();
  toControl(r);
  assert.equal(tick(r, ROOM_IDLE_MS - 1).closed, null);
  assert.deepEqual(tick(r, ROOM_IDLE_MS).closed, { reason: 'idle', refund: ['P1', 'P2'] });
  assert.equal(r.battle.winner, null, '유휴에 무승부나 승자를 주면 안 된다');
});

test('유휴는 사람의 의도만 센다 — 서버가 스스로 민 것은 안 센다', () => {
  const r = room();
  // 아무도 아무것도 안 한다: 정찰이 자동으로 끝난다
  tick(r, SCOUT_MS);
  assert.equal(r.battle.phase, 'control', '서버가 스스로 밀어 제어까지 가야 한다');
  assert.deepEqual(tick(r, ROOM_IDLE_MS).closed, { reason: 'idle', refund: ['P1', 'P2'] },
    '자동 정찰 종료를 「의도」로 세면 아무도 안 두는 판이 영원히 안 접힌다');
});

test('★ 점검으로 닫는다 — 끝나지 않은 판은 양쪽 환불, 마지막 통에 close를 싣고 그 뒤로는 아무것도 안 받는다 (2026-12-18)', () => {
  const r = room();
  const t = toControl(r);
  const res = step(r, { t: 'shutdown' }, t + 1);
  assert.deepEqual(res.closed, { reason: 'maintenance', refund: ['P1', 'P2'] });
  for (const side of ['P1', 'P2'] as const) {
    assert.deepEqual(lastFor(res.out, side)?.close, { reason: 'maintenance', refund: ['P1', 'P2'] }, `${side}에게 close가 안 갔다`);
  }
  assert.equal(r.battle.winner, null, '점검은 승패를 주지 않는다');
  assert.equal(tick(r, t + ROOM_IDLE_MS).closed, null, '닫힌 방은 두 번 접지 않는다');
});

test('점검으로 닫아도 이미 끝난 판은 그대로 — 정산이 나갔다', () => {
  const r = room();
  const t = toControl(r);
  intent(r, r.battle.units[r.battle.activeUnit!]!.side, { t: 'surrender' }, t + 1);
  assert.equal(r.battle.phase, 'finished');
  const res = step(r, { t: 'shutdown' }, t + 2);
  assert.equal(res.closed, null);
  assert.equal(res.out.length, 0);
});

test('한 쪽이라도 두고 있으면 방은 유휴가 아니다 — 3번 규칙과 겹치지 않는다', () => {
  const r = room();
  const t = toControl(r);
  intent(r, r.battle.units[r.battle.activeUnit!]!.side, { t: 'endTurn' }, t + ROOM_IDLE_MS - 1_000);
  assert.equal(tick(r, t + ROOM_IDLE_MS).closed, null, '방금 둔 판을 유휴로 접었다');
});

// ═══════════════════════════════════════════════════════════════
// 5. 제어 20초와 `[차례 넘기기]` 3번 (§5-67)
// ═══════════════════════════════════════════════════════════════

/** 지금 제어권을 쥔 쪽과 그 상대 */
function control(r: RoomState): { turn: Side; foe: Side } {
  const unit = r.battle.units[r.battle.activeUnit!]!;
  const turn = unit.control ? r.battle.units[unit.control.by]!.side : unit.side;
  return { turn, foe: turn === 'P1' ? 'P2' : 'P1' };
}

test('제어 20초는 서버가 잰다 — 그 전의 [차례 넘기기]는 안 먹는다', () => {
  const r = room();
  const t = toControl(r);
  const { foe } = control(r);
  intent(r, foe, { t: 'forceSkipTurn' }, t + CONTROL_MS - 1);
  assert.equal(r.battle.skips[foe], 0, '20초 전인데 넘기기가 먹었다 — 빨리 세 번 누르기가 된다');
});

test('제어 마감을 통에 싣는다 — 화면이 20초를 다시 재지 않게', () => {
  const r = room();
  const t = toControl(r);
  // 한 수 두면 다음 제어권이 서고, 그 통에 제어 마감이 실려 온다
  const after = intent(r, control(r).turn, { t: 'endTurn' }, t + 5_000).out;
  assert.equal(r.battle.phase, 'control');
  assert.equal(lastFor(after, 'P1')!.deadlineInMs, CONTROL_MS,
    '제어 단계에 마감이 안 실렸다 — 화면이 제 시계로 20초를 다시 재게 된다');
  assert.equal(r.battle.controlStartedAtMs, t + 5_000, '제어 시작 시각을 서버가 안 넣었다');
});

test('먼저 3번 누른 쪽이 이긴다 — 결말은 항복과 같이 적는다', () => {
  const r = room();
  let t = toControl(r);
  /*
   * **한쪽만 손을 놓은 판을 흉내 낸다.** `idle`은 제 차례에 아무것도 안 하고,
   * `presser`는 제 차례에는 정상으로 두고 상대 차례에는 20초를 기다렸다 누른다 —
   * 「3번은 최소 60초의 무응답」이 성립하는 것이 이 모양이다.
   */
  const presser: Side = control(r).foe;
  for (let guard = 0; guard < 30 && r.battle.phase === 'control'; guard++) {
    if (control(r).turn === presser) { t += 1; intent(r, presser, { t: 'endTurn' }, t); continue; }
    t += CONTROL_MS;
    const before = r.battle.skips[presser];
    const res = intent(r, presser, { t: 'forceSkipTurn' }, t);
    const ev = res.out.flatMap((o) => (o.to === presser ? o.msg.events : []))
      .find((e) => e.e === 'turnSkipped');
    assert.ok(ev && ev.e === 'turnSkipped' && ev.count === before + 1, `누적이 ${before + 1}이 아니다`);
  }
  assert.equal(r.battle.skips[presser], SKIP_TO_WIN, '3번을 못 채웠다');
  assert.equal(r.battle.phase, 'finished', '3번을 눌렀는데 안 끝났다');
  assert.equal(r.battle.outcome, 'surrender', '엔진에 새 결말이 늘었다');
  assert.equal(r.battle.winner, presser, '누른 쪽이 못 이겼다');
});

test('넘기기 횟수는 누적이다 — 되돌리지 않는다', () => {
  const r = room();
  let t = toControl(r);
  const { foe } = control(r);
  t += CONTROL_MS;
  intent(r, foe, { t: 'forceSkipTurn' }, t);
  assert.equal(r.battle.skips[foe], 1);
  // 그 사이에 정상적인 수가 오가도 횟수는 그대로다
  for (let i = 0; i < 3 && r.battle.phase === 'control'; i++) {
    intent(r, control(r).turn, { t: 'endTurn' }, t + i + 1);
  }
  assert.equal(r.battle.skips[foe], 1, '중간에 상대가 정신을 차렸다고 되돌렸다');
});

// ═══════════════════════════════════════════════════════════════
// 6. 배치 프리셋 — 서버가 깐다 (북군이 처음 도는 자리)
// ═══════════════════════════════════════════════════════════════

test('저장된 배치를 서버가 깐다 — 남군도 북군도', () => {
  const plain = room();
  const moved: Record<Side, Enlist['deploy']> = { P1: [], P2: [] };
  for (const side of ['P1', 'P2'] as Side[]) {
    moved[side] = Object.values(plain.battle.units)
      .filter((u) => u.side === side)
      .map((u) => ({ unit: u.id as UnitId, pos: { x: u.pos.x, y: side === 'P1' ? u.pos.y - 1 : u.pos.y + 1 } }));
  }
  const r = room(3, 7, moved);
  for (const side of ['P1', 'P2'] as Side[]) {
    for (const p of moved[side]!) {
      assert.deepEqual(r.battle.units[p.unit]!.pos, p.pos, `${side} 프리셋이 안 깔렸다`);
    }
  }
  // **기본값과 같은 값을 확인하면 아무것도 확인하지 않는 것이다** — 옮겨 놓고 본다
  assert.notDeepEqual(r.battle.units[moved.P1![0]!.unit]!.pos, plain.battle.units[moved.P1![0]!.unit]!.pos);
});

test('대기열의 남군 배치는 북군 자리에서 180° 돌려 깐다 (2026-11-18)', () => {
  const plain = room();
  // 북군 명단의 기물로 **남군 좌표**를 짓는다 — 대기열은 진영을 모른 채 남군 배치를 싣는다
  const pieces = Object.values(plain.battle.units).filter((u) => u.side === 'P2').map((u) => u.piece);
  const south = pieces.map((piece, i) => ({ unit: `P1-${piece}` as UnitId, pos: { x: 6 + i * 3, y: 11 } }));
  const r = room(3, 7, { P1: null, P2: south });
  pieces.forEach((piece, i) => {
    assert.deepEqual(r.battle.units[`P2-${piece}` as UnitId]!.pos, { x: 24 - (6 + i * 3), y: 3 }, `${piece}가 돌려 깔리지 않았다`);
  });
});

test('어긋난 프리셋은 아무 말 없이 안 깐다 — 막으면 전투에 못 들어간다', () => {
  const plain = room();
  const bad: Record<Side, Enlist['deploy']> = {
    // 구역 밖 좌표. `validate`가 거른다
    P1: Object.values(plain.battle.units).filter((u) => u.side === 'P1')
      .map((u) => ({ unit: u.id as UnitId, pos: { x: 0, y: 0 } })),
    P2: null,
  };
  const r = room(3, 7, bad);
  const first = bad.P1![0]!.unit;
  assert.deepEqual(r.battle.units[first]!.pos, plain.battle.units[first]!.pos, '어긋난 프리셋이 깔렸다');
  assert.equal(r.battle.phase, 'scout', '어긋난 프리셋에 전투가 막혔다');
});

// ═══════════════════════════════════════════════════════════════
// 7. 전선 계약 — 서버 통에서도 그대로다
// ═══════════════════════════════════════════════════════════════

test('서버가 보낸 통도 「이전 로그 ++ events === 다음 로그」다', () => {
  const r = room();
  // 방은 정찰로 열린다 — 배치 · 준비는 첫 통보다 앞이라 여기서부터 이어 붙인다
  let mine = { ...r.battle, log: [...r.battle.log] };
  const feed = (out: { to: Side; msg: ServerMsg }[]): void => {
    for (const o of out) if (o.to === 'P1') mine = applyWire(mine, o.msg);
  };
  feed(tick(r, SCOUT_MS).out);
  assert.equal(r.battle.phase, 'control');
  for (let i = 0; i < 40 && r.battle.phase === 'control'; i++) {
    feed(intent(r, control(r).turn, { t: 'endTurn' }, SCOUT_MS + i).out);
  }
  assert.deepEqual(mine.log, r.battle.log, '이어 붙인 로그가 서버의 것과 다르다');
});

test('스냅샷에는 로그가 없다', () => {
  const r = room();
  const out = tick(r, SCOUT_MS).out;
  assert.ok(!('log' in lastFor(out, 'P1')!.state), '전선에 로그가 실렸다 — O(턴²)다');
});

test('기본 배치는 엔진의 것을 쓴다 — 서버가 좌표를 다시 적지 않는다', () => {
  const r = room();
  for (const u of Object.values(r.battle.units)) {
    assert.ok(defaultDeployPos, '엔진의 기본 배치가 사라졌다');
    assert.ok(u.pos.x >= 0 && u.pos.y >= 0);
  }
});

// ═══════════════════════════════════════════════════════════════
// 7. 시장 아이템 — 의도 하나가 전선을 그대로 지난다 (2026-09-23)
// ═══════════════════════════════════════════════════════════════

/**
 * **방은 `useItem`을 위해 한 줄도 안 고쳤다** — `step()`이 `Intent`에 대해
 * 일반적이라 검증·적용·브로드캐스트가 그대로 돈다. 그것이 참인지는 **여기서만**
 * 알 수 있다: 「안 고쳤으니 되겠지」는 「도는 적이 없는 갈래」의 다른 이름이다.
 */
test('★ 아이템 사용이 방을 지나 양쪽 통에 실린다', () => {
  const a = makeAiOpponent(3, 800, 31);
  const b = makeAiOpponent(3, 800, 1031, a.entries.map((e) => e.officer));
  // 사람 쪽 King에게 영기(진영 SP +3)를 들린다 — 조준이 없어 대상 없이 쓸 수 있다
  const mine = a.entries.map((e, i) => (i === 0 ? { ...e, held: 'yeong-gi' } : e));
  const r = openRoom('t-item', 31, {
    P1: enlist(mine, 'alice'), P2: enlist(b.entries, 'bob'),
  }, 0);

  const at = toControl(r);
  // 아이템을 든 유닛에게 차례가 올 때까지 서로 턴을 넘긴다
  let guard = 0;
  while (r.battle.activeUnit !== (mine[0]!.piece === 'King' ? 'P1-King' : `P1-${mine[0]!.piece}`) && guard++ < 40) {
    const side = r.battle.units[r.battle.activeUnit!]!.side;
    intent(r, side, { t: 'endTurn' }, at);
  }
  const holder = r.battle.activeUnit as UnitId;
  assert.equal(r.battle.units[holder]!.held, 'yeong-gi', '들고 온 것이 판에 실려 있다');

  const before = r.battle.sp.P1;
  const res = intent(r, 'P1', { t: 'useItem' }, at);
  assert.equal(r.battle.sp.P1, Math.min(before + 3, r.battle.spCap.P1), '효과가 실제로 돌았다');
  assert.equal(r.battle.units[holder]!.itemUsed, true);

  for (const side of ['P1', 'P2'] as Side[]) {
    const msg = lastFor(res.out, side);
    assert.ok(msg, `${side}에게 통이 안 갔다`);
    assert.ok(msg!.state.units[holder]!.itemUsed, `${side}의 스냅샷에 안 실렸다`);
  }
  /*
   * 상대의 로그에도 이어 붙는다 — 「이벤트 + 스냅샷」 계약 그대로다.
   * **마지막 통만 보면 안 된다**: 의도를 적용한 뒤 `drive()`가 곧바로 시간을
   * 진행시켜 통이 더 나가므로, `itemUsed`는 그 앞 통에 실려 있다.
   */
  let foeLog = [] as ReturnType<typeof applyWire>['log'];
  for (const o of res.out.filter((x) => x.to === 'P2')) {
    foeLog = applyWire({ log: foeLog } as never, o.msg).log;
  }
  assert.ok(foeLog.some((e) => e.e === 'itemUsed'), '상대가 무엇이 일어났는지 못 읽는다');
});

test('아이템을 안 든 장수의 `useItem`은 조용히 버려진다 — 믿을 수 없는 클라이언트', () => {
  const r = room(3, 33);
  const at = toControl(r);
  const before = structuredClone(r.battle);
  const side = r.battle.units[r.battle.activeUnit!]!.side;
  const res = intent(r, side, { t: 'useItem' }, at);
  assert.equal(res.out.length, 0, '거부는 통을 안 만든다');
  assert.deepEqual(r.battle.units, before.units);
});


// ═══════════════════════════════════════════════════════════════
// 일기토 · 설전 — 두 마감은 서버가 넘긴다 (GDD §3.11, 설계서 §3-8 · §8 단계 4)
// ═══════════════════════════════════════════════════════════════

/**
 * 제어 단계에서 지금 차례인 장수 오른쪽 칸에 적 하나를 붙이고 일기토를 건다 — **사람 둘의 판에서 신청이 선 방.**
 * 자리를 옮기는 것은 표본을 만드는 일이다(엔진의 이동 규칙을 시험하는 것이 아니다).
 */
function toDuel(kind: 'duel' | 'debate' = 'duel'): { r: RoomState; at: number; me: Side; foe: Side; out: ReturnType<typeof step>['out'] } {
  const r = room();
  const t = toControl(r);
  const { turn: me, foe } = control(r);
  const unit = r.battle.units[r.battle.activeUnit!]!;
  const target = Object.values(r.battle.units).find((u) => u.side === foe && u.alive)!;
  const taken = new Set(Object.values(r.battle.units).filter((u) => u.alive).map((u) => `${u.pos.x},${u.pos.y}`));
  const spot = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => ({ x: unit.pos.x + dx!, y: unit.pos.y + dy! }))
    .find((p) => p.x >= 0 && p.y >= 0 && p.x < r.battle.boardSize.x && p.y < r.battle.boardSize.y && !taken.has(`${p.x},${p.y}`))!;
  target.pos = spot;
  // 거는 기물도 표본이다 — 일기토는 Knight, 설전은 Bishop만 건다(R25)
  (unit as { piece: string }).piece = DUEL_CHALLENGER_PIECE[kind];
  const at = t + 1_000;
  const res = intent(r, me, { t: 'challenge', kind, target: target.id as UnitId }, at);
  assert.equal(r.battle.phase, 'duel', '붙은 적에게 건 신청이 안 섰다 — 표본이 틀렸다');
  return { r, at, me, foe, out: res.out };
}

test('대결 — 신청 통에 응답 10초가 실린다 · 답이 없으면 서버가 수락 + 받는 쪽 AI 대리 (R18)', () => {
  const { r, at, foe, out } = toDuel();
  assert.equal(lastFor(out, foe)!.deadlineInMs, CHALLENGE_ANSWER_MS, '받는 쪽 통에 응답 마감이 없다 — 화면이 제 시계로 다시 잰다');
  tick(r, at + CHALLENGE_ANSWER_MS - 1);
  assert.equal(r.battle.duel!.step, 'offer', '10초 전에 서버가 답했다');
  const res = tick(r, at + CHALLENGE_ANSWER_MS);
  assert.equal(r.battle.duel?.step, 'round', '10초가 지났는데 서버가 안 넘겼다 — 신청하면 판이 멈춘다');
  assert.equal(r.battle.duel!.auto[foe], true, '무응답은 AI 대리로 들어간다');
  assert.equal(lastFor(res.out, foe)!.deadlineInMs, DUEL_INTRO_MS + DUEL_FIRST_COUNT_MS, '첫 합의 준비 + 첫 카운트가 안 실렸다');
});

test('대결 — 카운트가 끝나면 서버가 연다 · 낸 패는 그대로, 안 낸 쪽은 방의 난수 · 판의 커서는 안 민다', () => {
  const { r, at, me, foe } = toDuel();
  intent(r, foe, { t: 'answerChallenge', accept: true }, at + 2_000);
  intent(r, me, { t: 'duelPick', pick: 'rock' }, at + 2_500);
  const cursor = r.battle.rngCursor;
  // 첫 합은 준비(함성 · 「일기토 시작!」) 뒤에 센다 — 준비 동안 낸 패도 그대로 간다
  tick(r, at + 2_000 + DUEL_INTRO_MS + DUEL_FIRST_COUNT_MS - 1);
  assert.equal(r.battle.duel!.history.length, 0, '준비 + 카운트가 끝나기 전에 열었다');
  const res = tick(r, at + 2_000 + DUEL_INTRO_MS + DUEL_FIRST_COUNT_MS);
  const opened = [...r.battle.log].reverse().find((e) => e.e === 'duelRound');
  assert.ok(opened?.e === 'duelRound', '카운트가 끝났는데 안 열었다');
  const picks = opened.picks;
  assert.equal(picks?.[me], 'rock', '낸 패를 서버가 덮었다');
  assert.ok(['rock', 'paper', 'scissors'].includes(String(picks?.[foe])), '안 낸 쪽 패를 안 채웠다');
  assert.equal(r.battle.rngCursor, cursor, '채운 패가 판의 시드 난수를 썼다 — 전선의 시드로 미리 계산된다');
  if (r.battle.phase === 'duel') {
    assert.equal(lastFor(res.out, me)!.deadlineInMs, DUEL_REVEAL_MS + DUEL_COUNT_MS, '둘째 합은 공개 연출 뒤부터 센다');
  }
});

test('대결 — 공개 전 상대 패는 전선에 없다 · 내가 낸 것은 남는다', () => {
  const { r, at, me, foe } = toDuel();
  intent(r, foe, { t: 'answerChallenge', accept: true }, at + 1_000);
  const res = intent(r, me, { t: 'duelPick', pick: 'paper' }, at + 1_500);
  const theirs = lastFor(res.out, foe)!;
  const mine = lastFor(res.out, me)!;
  assert.deepEqual(theirs.t === 'sync' && theirs.state.duel?.picks, {}, '상대가 낸 패가 받는 쪽 전선에 실렸다');
  assert.equal(mine.t === 'sync' && mine.state.duel?.picks[me], 'paper');
});

test('대결 — 아무도 안 내도 상한 안에 끝나 제어로 돌아오고, 그 장수의 20초를 새로 센다', () => {
  const { r, at } = toDuel();
  let t = at;
  while (r.battle.phase === 'duel' && t < at + DUEL_MAX_MS + 1_000) tick(r, (t += 250));
  assert.notEqual(r.battle.phase, 'duel', `대결이 ${DUEL_MAX_MS}ms 안에 안 끝났다`);
  assert.equal(r.closed, null, '대결 동안 방이 접혔다');
  // 건 장수의 차례 안에서 걸었으므로 대결이 끝나면 그 장수의 제어로 돌아온다 — 갈래가 아니라 단언이다(안 돌면 아래가 아무것도 안 본다)
  assert.equal(r.battle.phase, 'control', '대결 뒤 제어로 안 돌아왔다');
  {
    // 화면이 마지막 공개 · 끝 장면을 보여 주는 동안은 안 센다 — 그만큼 뒤에서 20초가 시작한다 (2026-11-06)
    assert.equal(r.battle.controlStartedAtMs, t + DUEL_OUTRO_MS, '대결 뒤 제어 20초가 끝 장면 뒤부터 안 셌다 — 끝 장면이 다음 사람의 시간을 먹는다');
    assert.equal(deadlineFor(r, t), CONTROL_MS + DUEL_OUTRO_MS, '통에 실리는 제어 마감도 끝 장면만큼 길다');
    assert.equal(deadlineFor(r, t + DUEL_OUTRO_MS + 1_000), CONTROL_MS - 1_000);
  }
});

test('대결 — 도중에 끊겼다 돌아오면 스냅샷에 대결과 남은 마감이 실린다', () => {
  const { r, at, foe } = toDuel();
  step(r, { t: 'gone', side: foe }, at + 3_000);
  const back = step(r, { t: 'joined', side: foe }, at + 4_000).out;
  const snap = lastFor(back, foe)!;
  assert.equal(snap.t === 'sync' && snap.state.phase, 'duel', '돌아온 사람이 대결을 못 본다');
  assert.equal(snap.deadlineInMs, CHALLENGE_ANSWER_MS - 4_000, '돌아온 사람의 마감이 처음부터 다시 셌다');
});

test('대결 — 끊긴 채 유예를 넘기면 대결 도중이라도 그 판을 항복한다 (2026-11-11 — 대결이 유예보다 길어졌다)', () => {
  const { r, at, foe } = toDuel();
  step(r, { t: 'gone', side: foe }, at);
  // 유예가 끝나기 직전까지는 대결이 이어진다 — 표본이 정말 「대결 도중」인지부터 본다(대결이 먼저 끝나면 이 검사는 아무것도 안 본다)
  let t = at;
  while (t < at + RECONNECT_GRACE_MS - 250) tick(r, (t += 250));
  assert.equal(r.battle.phase, 'duel', '유예가 끝나기 전에 대결이 끝났다 — 「대결 도중의 항복」에 닿지 못한다');
  while ((r.battle.phase as string) !== 'finished' && t < at + RECONNECT_GRACE_MS + 1_000) tick(r, (t += 250));
  assert.equal(r.battle.phase, 'finished', '끊긴 쪽이 유예를 넘겼는데 판이 안 끝났다');
  assert.equal(r.battle.outcome, 'surrender');
  assert.notEqual(r.battle.winner, foe, '끊긴 쪽이 이겼다');
  assert.equal(r.battle.duel, undefined);
  assert.equal(r.closed, null, '정찰 이후 이탈은 성립한 판이다 — 정산 지시를 만들지 않는다');
});

test('대결 — 판정 주체의 의도(공개 · 응답 마감)는 손에서 오면 버린다 — 제 마음대로 채운 패로 열지 못한다', () => {
  const { r, at, me, foe } = toDuel();
  intent(r, foe, { t: 'answerChallenge', accept: true }, at + 1_000);
  for (const [side, i] of [
    [me, { t: 'duelReveal', fill: { P1: 'rock', P2: 'scissors' } }],
    [foe, { t: 'duelReveal' }],
  ] as [Side, Intent][]) {
    const res = intent(r, side, i, at + 1_500);
    assert.equal(res.out.length, 0, `${i.t}가 받아들여졌다`);
    assert.equal(r.battle.duel?.history.length, 0);
  }
  const fresh = toDuel();
  intent(fresh.r, fresh.foe, { t: 'duelAnswerTimeout' }, fresh.at + 500);
  assert.equal(fresh.r.battle.duel?.step, 'offer', '받는 쪽이 「응답 마감」을 스스로 내 AI 대리로 들어갔다');
});
// ═══════════════════════════════════════════════════════════════
// 관리자 「전투」 화면의 방 한 줄 (2026-11-13)
// ═══════════════════════════════════════════════════════════════

test('roomSummary — 두 자리의 계정 · 명단 · 접속 · 살아 있는 수, 단계가 방을 따라간다', () => {
  const r = room(5, 11);
  const s0 = roomSummary(r, 'room-1', null, 1234);
  assert.equal(s0.roomId, 'room-1');
  assert.equal(s0.war, null);
  assert.equal(s0.openedAt, 1234);
  assert.equal(s0.phase, 'scout');
  assert.equal(s0.seats.P1.uid, 'alice');
  assert.equal(s0.seats.P2.uid, 'bob');
  assert.deepEqual(s0.seats.P1.officers, r.seats.P1.enlist.entries.map((e) => e.officer));
  assert.equal(s0.seats.P1.total, 5);
  assert.equal(s0.seats.P1.alive, 5);

  // 한 장수가 쓰러지면 살아 있는 수가 준다 — 처음 선 수는 그대로
  const first = Object.values(r.battle.units).find((u) => u.side === 'P2')!;
  first.hp = 0;
  const s1 = roomSummary(r, 'room-1', 'war-9', 1234);
  assert.equal(s1.war, 'war-9');
  assert.equal(s1.seats.P2.alive, 4);
  assert.equal(s1.seats.P2.total, 5);

  // 끊기면 접속이 꺼진다
  step(r, { t: 'gone', side: 'P1' }, 10);
  assert.equal(roomSummary(r, 'room-1', null, 1234).seats.P1.connected, false);
});
