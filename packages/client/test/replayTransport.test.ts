/**
 * 방어 기록 리플레이(`ReplayTransport`, GDD §8.8 단계 5) — **화면이 보여 주는 판이 서버가 정산한 판과 같은가.**
 *
 * 서버는 같은 기록을 `replayLocalMatch`(끝까지) · `replayPrefix`(방치한 판, 둔 데까지)로 다시 둔다. 리플레이가 그와 다른 걸음을
 * 밟으면 방어자는 실제와 다른 판을 보는데 **화면은 아무 말도 안 한다** — 그래서 끝 상태를 견준다.
 * 기록은 사람(남군)이 늘 [대기]만 두는 공성전이다(재생 검증 회귀 `rules/test/replay.test.ts`와 같은 꼴).
 */

import { strict as assert } from 'node:assert';
import test from 'node:test';
import {
  advanceTime, apply, controllingSide, openReplay, replayLocalMatch, replayPrefix, takeTurn, validate,
} from '@samchess/rules';
import type { BattleState, Intent, OfficerId, PieceType, RosterEntry, ServerMsg, Side } from '@samchess/rules';
import { REPLAY_SCOUT_MS, ReplayTransport } from '../src/battle/replayTransport.ts';
import type { DefenseReplay } from '../src/battle/replayTransport.ts';

const E = (officer: string, piece: PieceType): RosterEntry => ({ officer: officer as OfficerId, piece, level: 1, statPicks: [], tactics: [] });
const ENTRIES: Record<Side, RosterEntry[]> = {
  P1: [E('yu-bi', 'King'), E('gwan-u', 'Rock'), E('jo-sik', 'Pawn')],
  P2: [E('jo-jo', 'King'), E('jang-hap', 'Bishop'), E('heon-je', 'Queen')],
};

/** 공격자가 [대기]만 두는 공성전을 끝까지 둔다 — 그 수가 기록이다 */
function recordSiege(seed: number): DefenseReplay {
  let s = openReplay({ matchId: `siege-${seed}`, mode: '3v3', seed, humanSide: 'P1', rosters: ENTRIES, deploy: null, aiDeploy: null });
  const intents: Intent[] = [{ t: 'ready' }];
  s = apply(s, 'P2', { t: 'ready' }).state;
  s = apply(s, 'P1', { t: 'ready' }).state;
  for (let i = 0; i < 5_000 && s.phase !== 'finished'; i++) {
    if (s.phase === 'scout' || s.phase === 'running') { s = advanceTime(s).state; continue; }
    const unit = s.units[s.activeUnit!]!;
    if (controllingSide(s, unit) === 'P1') {
      assert.ok(validate(s, 'P1', { t: 'endTurn' }).ok);
      s = apply(s, 'P1', { t: 'endTurn' }).state;
      intents.push({ t: 'endTurn' });
    } else s = takeTurn(s).state;
  }
  assert.equal(s.phase, 'finished');
  return { seed, mode: '3v3', entries: ENTRIES, deploy: { P1: null, P2: null }, intents };
}

/** 재생기처럼 민다 — 통을 받을 때마다 「다음」을 청한다(연출은 없다) */
function watch(t: ReplayTransport): BattleState {
  let last: ServerMsg | null = null;
  t.open((m) => { last = m; });
  for (let i = 0; i < 20_000 && !t.exhausted && t.current.phase !== 'finished'; i++) t.ready();
  assert.ok(last, '첫 통이 안 왔다');
  return t.current;
}

const summary = (s: BattleState): string =>
  `${s.phase}/${s.winner}/${s.time}/${s.rngCursor}/${Object.values(s.units).map((u) => `${u.id}:${u.hp}`).sort().join(',')}`;

test('끝까지 둔 판 — 리플레이의 끝 상태가 서버 재생(`replayLocalMatch`)과 같다', () => {
  const rec = recordSiege(5);
  const server = replayLocalMatch({ matchId: `siege-${rec.seed}`, mode: rec.mode, seed: rec.seed, humanSide: 'P1', rosters: rec.entries, deploy: null, aiDeploy: null, humanIntents: rec.intents });
  assert.ok(server.ok);
  const t = new ReplayTransport(rec);
  assert.equal(t.humanSide, null, '리플레이에는 단추가 없다');
  assert.equal(t.viewSide, 'P2', '방어자의 수비군이 아군 자리다');
  assert.equal(summary(watch(t)), summary(server.ok ? server.state : t.current));
  assert.equal(t.exhausted, false);
});

test('방치한 판 — 기록의 끝에서 멈추고 알린다(`replayPrefix`와 같은 자리)', () => {
  const rec = recordSiege(5);
  const cut = { ...rec, intents: rec.intents.slice(0, Math.floor(rec.intents.length / 2)) };
  const server = replayPrefix({ matchId: `siege-${cut.seed}`, mode: cut.mode, seed: cut.seed, humanSide: 'P1', rosters: cut.entries, deploy: null, aiDeploy: null, humanIntents: cut.intents });
  assert.ok(server.ok);
  let told = 0;
  const t = new ReplayTransport(cut, () => { told += 1; });
  const end = watch(t);
  assert.equal(t.exhausted, true);
  assert.equal(told, 1, '멈춘 것을 한 번 알린다');
  assert.notEqual(end.phase, 'finished');
  assert.equal(summary(end), summary(server.ok ? server.state : end));
  t.ready();
  assert.equal(summary(t.current), summary(end), '멈춘 뒤에는 더 두지 않는다');
});

test('보내는 의도는 버린다 — 관전에는 낼 의도가 없다', () => {
  const t = new ReplayTransport(recordSiege(5));
  t.open(() => {});
  const before = summary(t.current);
  t.send();
  assert.equal(summary(t.current), before);
});

test('정찰은 짧은 마감으로 선다 — 비워 보내면 재생기가 영원히 기다린다', () => {
  const t = new ReplayTransport(recordSiege(5), () => {}, () => 1_000);
  const scouts: (number | null)[] = [];
  t.open((m) => { if (m.t === 'sync' && m.state.phase === 'scout') scouts.push(m.deadlineInMs); });
  assert.equal(t.current.phase, 'scout', '열자마자 배치를 기록대로 마친다');
  assert.deepEqual(scouts, [REPLAY_SCOUT_MS]);
});

// ── 한 수씩 놓아 보기 (2026-12-17 기획자) ──────────────────────

/** 몇 통 흘려 둔 판 */
function started(rec: DefenseReplay, sends: number): { t: ReplayTransport; msgs: ServerMsg[] } {
  const msgs: ServerMsg[] = [];
  const t = new ReplayTransport(rec);
  t.open((m) => { msgs.push(m); });
  for (let i = 0; i < sends; i++) t.ready();
  return { t, msgs };
}

test('멈추고 앞으로만 놓아도 끝 상태가 서버 재생과 같다 — 되돌아오면 지나온 장면 그대로다', () => {
  const rec = recordSiege(5);
  const server = replayLocalMatch({ matchId: `siege-${rec.seed}`, mode: rec.mode, seed: rec.seed, humanSide: 'P1', rosters: rec.entries, deploy: null, aiDeploy: null, humanIntents: rec.intents });
  assert.ok(server.ok);
  const { t } = started(rec, 1);
  const seen = [t.pause()];
  for (let f = t.forward(); f; f = t.forward()) {
    assert.ok(f.lines.length > 0 || f.events.some((e) => e.e.startsWith('duel') || e.e === 'challengeOffered'), '한 수마다 남는 것이 있다');
    seen.push(f);
  }
  assert.ok(seen.length > 10, `놓아 본 수가 너무 적다 (${seen.length})`);
  assert.equal(t.canForward, false);
  assert.equal(summary(t.current), summary(server.ok ? server.state : t.current));
  // 기록은 수마다 그 줄만큼만 는다
  seen.slice(1).forEach((f, i) => assert.equal(f.history.length, seen[i]!.history.length + f.lines.length));
  for (let i = seen.length - 2; i >= 0; i--) assert.equal(t.back()!.state, seen[i]!.state);
  assert.equal(t.canBack, false);
  assert.equal(t.back(), null);
  assert.equal(t.current.phase, 'scout', '첫 수 앞은 싸움이 시작되기 전의 판이다');
});

test('수비군의 한 차례는 이동과 공격이 따로 놓인다 — 한 장면에 두 수가 겹치지 않는다', () => {
  const { t } = started(recordSiege(5), 1);
  t.pause();
  let moves = 0; let attacks = 0;
  for (let f = t.forward(); f; f = t.forward()) {
    const walked = f.events.some((e) => e.e === 'moved' && !e.pushed);
    const struck = f.events.some((e) => e.e === 'attacked');
    assert.ok(!(walked && struck), '걸음과 공격이 한 장면에 묶였다');
    moves += walked ? 1 : 0; attacks += struck ? 1 : 0;
  }
  assert.ok(moves > 0 && attacks > 0, '걸음도 공격도 있는 판이어야 검사가 뜻이 있다');
});

test('되짚다가 다시 틀면 서 있던 수의 다음부터 흐르고, 통을 이어 붙인 판이 그대로다', () => {
  const rec = recordSiege(5);
  const { t, msgs } = started(rec, 40);
  t.pause(); t.back(); const here = t.back()!;
  const from = msgs.length;
  const total = here.state.log.length;
  while (t.current.phase !== 'finished' && !t.exhausted) t.ready();
  const after = msgs.slice(from).flatMap((m) => (m.t === 'sync' ? m.events : []));
  assert.equal(total + after.length, t.current.log.length, '빠지거나 겹친 이벤트가 없다');
  assert.equal(summary(t.current), summary(watch(new ReplayTransport(rec))));
});

test('끊긴 기록의 끝도 되짚을 수 있고, 다시 끝에 닿으면 또 알린다', () => {
  const rec = recordSiege(5);
  let told = 0;
  const t = new ReplayTransport({ ...rec, intents: rec.intents.slice(0, Math.floor(rec.intents.length / 2)) }, () => { told += 1; });
  const end = summary(watch(t));
  assert.ok(t.back());
  assert.equal(t.exhausted, false);
  for (let i = 0; i < 50; i++) t.ready();
  assert.equal(summary(t.current), end);
  assert.equal(told, 2);
});
