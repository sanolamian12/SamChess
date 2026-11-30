/**
 * 인원이 다른 판 (부대 통합 1단계, 2026-11-30 기획자 — `docs/부대통합/로드맵.md`).
 *
 * 부대는 3 ~ 5명이고 **진영마다 달라도 된다**(3 vs 5도 선다). 배치 구역은 인원과 무관하게 가로 전체 × 진영 5행이고,
 * 기본 자리는 가로를 인원 수만큼 고르게 나눈 가운데다. 엔진은 인원을 명단에서 센다 — `mode` 없이 판이 선다.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { autoBattle, takeTurn } from '../src/ai.ts';
import { advanceTime, apply, createBattle, validate } from '../src/battle.ts';
import { duelAiIntent, revealWithSeed } from '../src/duelAi.ts';
import { defaultStances, defaultSkillRules, defaultTacticRules } from '../src/policy.ts';
import { openReplay, replayLocalMatch, type ReplayInput } from '../src/replay.ts';
import { controllingSide, defaultDeployPos, deployZoneOf, inZone, orientDeploy, rotate180 } from '../src/state.ts';
import type { BattleState, DefensePolicy, Intent, PieceType, RosterEntry, Side, UnitId } from '../src/types.ts';
import { R } from './fixtures.ts';

/** 남군 · 북군 장수 다섯씩 — 앞에서 n명을 쓴다(King이 언제나 첫째) */
const SOUTH: RosterEntry[] = [R('yu-bi', 'King'), R('gwan-u', 'Rock'), R('je-gal-ryang', 'Queen'), R('jang-bi', 'Knight'), R('jo-un', 'Bishop')];
const NORTH: RosterEntry[] = [R('jo-jo', 'King'), R('ha-hu-don', 'Rock'), R('heon-je', 'Queen'), R('heo-jeo', 'Knight'), R('jang-hap', 'Bishop')];
const team = (all: RosterEntry[], n: number): RosterEntry[] => all.slice(0, n);

const PAIRS: [number, number][] = [[3, 5], [5, 3], [4, 4], [3, 4], [4, 5], [3, 3], [5, 5]];

test('3 ~ 5명이 진영마다 달라도 판이 선다 — mode 없이, 기본 자리는 제 구역 안 · 겹침 없음', () => {
  for (const [a, b] of PAIRS) {
    const s = createBattle({ matchId: `hc-${a}v${b}`, seed: 3, rosters: { P1: team(SOUTH, a), P2: team(NORTH, b) } });
    assert.equal(s.mode, undefined);
    const units = Object.values(s.units);
    assert.equal(units.filter((u) => u.side === 'P1').length, a);
    assert.equal(units.filter((u) => u.side === 'P2').length, b);
    for (const u of units) assert.ok(inZone(deployZoneOf(s, u.side), u.pos), `${a}v${b} ${u.id} 구역 밖`);
    assert.equal(new Set(units.map((u) => `${u.pos.x},${u.pos.y}`)).size, a + b);
  }
});

test('AI끼리 끝까지 둔다 — 3v5 · 5v3 · 4v4 · 3v4 · 4v5 · 3v3 · 5v5', () => {
  for (const [a, b] of PAIRS) {
    for (const seed of [1, 2]) {
      const r = autoBattle(createBattle({ matchId: `hc-auto-${a}v${b}-${seed}`, seed, rosters: { P1: team(SOUTH, a), P2: team(NORTH, b) } }));
      assert.equal(r.state.phase, 'finished', `${a}v${b} seed ${seed}`);
    }
  }
});

test('남군 배치를 180° 돌리면 북군 구역 안이다 — 인원 몇이든 (사람은 언제나 남군 기준으로 둔다)', () => {
  for (const n of [3, 4, 5]) {
    const s = createBattle({ matchId: `hc-rot-${n}`, seed: 1, rosters: { P1: team(SOUTH, n), P2: team(NORTH, n) } });
    // 남군 구역의 네 귀퉁이 칸에 둔 배치도 돌리면 북군 구역 안이다(4명 폭 20의 가운데 정렬이던 때는 한 칸 밖으로 나갔다)
    const z = deployZoneOf(s, 'P1');
    const corners = [{ x: z.x0, y: z.y0 }, { x: z.x1, y: z.y0 }, { x: z.x0, y: z.y1 }, { x: z.x1, y: z.y1 }];
    for (const c of corners) assert.ok(inZone(deployZoneOf(s, 'P2'), rotate180(c)), `${n}명 (${c.x}, ${c.y})`);
    const south = team(SOUTH, n).map((r, i) => ({ unit: `P1-${r.piece}` as UnitId, pos: corners[i] ?? defaultDeployPos(n, 'P1', i) }));
    const north = orientDeploy(south.map((p, i) => ({ ...p, unit: `P1-${NORTH[i]!.piece}` as UnitId })), 'P2');
    assert.ok(validate(s, 'P2', { t: 'deploy', placements: north }).ok, `${n}명 — 돌린 배치가 거부됐다`);
  }
});

/**
 * 사람 쪽을 대본대로 두며 한 판을 민다 — 준비하고, 매 차례 넘기고, 대결을 걸어 오면 거절한다. 낸 의도를 적어 돌려준다.
 * `drive()`(재생)와 같은 걸음이라, 적은 의도를 `replayLocalMatch`에 넣으면 같은 판이 나와야 한다.
 */
function playScripted(input: Omit<ReplayInput, 'humanIntents'>): { intents: Intent[]; state: BattleState } {
  const human = input.humanSide;
  const ai = human === 'P1' ? 'P2' : 'P1';
  let state = openReplay(input);
  const intents: Intent[] = [];
  const mine = (i: Intent) => { intents.push(i); state = apply(state, human, i).state; };
  for (let step = 0; step < 20_000 && state.phase !== 'finished'; step++) {
    if (state.phase === 'deploy') { if (!state.ready[ai]) state = apply(state, ai, { t: 'ready' }).state; else mine({ t: 'ready' }); continue; }
    if (state.phase === 'scout' || state.phase === 'running') { state = advanceTime(state).state; continue; }
    if (state.phase === 'duel') {
      const move = duelAiIntent(state, ai);
      if (move) { state = apply(state, ai, move).state; continue; }
      const d = state.duel!;
      if (d.step === 'offer') { mine({ t: 'answerChallenge', accept: false }); continue; }
      if (d.picks[human] === undefined) { mine({ t: 'duelPick', pick: d.kind === 'duel' ? 'rock' : 1 }); continue; }
      intents.push({ t: 'duelReveal' }); state = revealWithSeed(state).state; continue;
    }
    const unit = state.activeUnit ? state.units[state.activeUnit] : undefined;
    if (unit && controllingSide(state, unit) !== human) { state = takeTurn(state, { duels: true }).state; continue; }
    mine({ t: 'endTurn' });
  }
  return { intents, state };
}

test('사람과 두는 AI 대전을 서버가 다시 둔다 — 3명 사람 대 5명 AI, 5명 사람 대 3명 AI', () => {
  for (const [a, b] of [[3, 5], [5, 3]] as const) {
    const input = {
      matchId: `hc-replay-${a}v${b}`, seed: 4, humanSide: 'P1' as Side, deploy: null,
      rosters: { P1: team(SOUTH, a), P2: team(NORTH, b) },
    };
    const live = playScripted(input);
    assert.equal(live.state.phase, 'finished', `${a}v${b} — 대본 판이 안 끝났다`);
    const done = replayLocalMatch({ ...input, humanIntents: live.intents });
    assert.ok(done.ok, `${a}v${b} — ${done.ok ? '' : done.reason}`);
    if (done.ok) {
      assert.equal(done.state.winner, live.state.winner);
      assert.equal(done.state.time, live.state.time);
      assert.equal(done.state.rngCursor, live.state.rngCursor);
    }
  }
});

test('수성전 — 수비군 3 · 4명, 공격자 3 ~ 5명이 방침 AI로 끝까지', () => {
  const defenders = (n: number): RosterEntry[] => team(NORTH, n);
  const policyOf = (roster: RosterEntry[]): DefensePolicy => ({
    stances: defaultStances(roster.map((r) => r.piece as PieceType)),
    tactics: defaultTacticRules(new Set(roster.flatMap((r) => r.tactics))),
    skills: defaultSkillRules(roster.map((r) => r.officer)),
  });
  for (const d of [3, 4]) {
    for (const a of [3, 5]) {
      const P2 = defenders(d);
      const s = createBattle({
        matchId: `hc-siege-${a}v${d}`, seed: 6, scenario: 'siege', policy: { P2: policyOf(P2) },
        rosters: { P1: team(SOUTH, a), P2 },
      });
      for (const u of Object.values(s.units)) assert.ok(inZone(deployZoneOf(s, u.side), u.pos), `${u.id} 구역 밖`);
      assert.equal(autoBattle(s).state.phase, 'finished', `공격 ${a} · 수비 ${d}`);
    }
  }
});

test('인원 규칙 — 2명 · 6명은 안 된다, King 없는 3명도 안 된다', () => {
  const make = (P1: RosterEntry[]) => () => createBattle({ matchId: 'hc-bad', seed: 1, rosters: { P1, P2: team(NORTH, 3) } });
  assert.throws(make(team(SOUTH, 2)), /3~5명/);
  assert.throws(make([...SOUTH, R('jo-sik', 'Pawn')]), /3~5명/);
  assert.throws(make([R('gwan-u', 'Rock'), R('jang-bi', 'Knight'), R('jo-un', 'Bishop')]), /King은 필수/);
});
