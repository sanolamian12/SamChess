/**
 * 게임용 AI — 방어형 · 공격형 · 도적 회귀 (2026-12-18 기획자, `gameAi.ts`)
 *
 * 기획자가 정한 규칙마다 「그 규칙을 빼면 떨어지는가」를 본다 — 조건이 서는 판과 안 서는 판을 짝으로 둔다.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { apply, createBattle } from '../src/battle.ts';
import { autoBattle, takeTurn } from '../src/ai.ts';
import {
  GUARD_HOME, chooseGameSkill, chooseGameTactic, gameAiDeploy, gameAiStyleFor, kingPostOf,
} from '../src/gameAi.ts';
import { illusionChance } from '../src/effects.ts';
import { openReplay, replayLocalMatch } from '../src/replay.ts';
import { banditRoster } from '../src/raid.ts';
import { advanceTime } from '../src/battle.ts';
import { controllingSide } from '../src/state.ts';
import type { Intent } from '../src/types.ts';
import { chebyshev, supplyDepotOf } from '../src/state.ts';
import type { BattleConfig, BattleEvent, BattleState, GameAiStyle, RosterEntry, TacticId } from '../src/types.ts';
import { R, U, giveControl, learn, place } from './fixtures.ts';

const TID = (id: string): TacticId => id as TacticId;

function field(style: GameAiStyle, rosters: { P1: RosterEntry[]; P2: RosterEntry[] }, seed = 1): BattleState {
  return createBattle({ matchId: 'g', seed, rosters, ai: { P2: style } });
}

const castOf = (events: BattleEvent[]) =>
  events.find((e) => e.e === 'tacticCast') as { tactic: string; target?: unknown } | undefined;

// ── 성향 고르기 ───────────────────────────────────────────────

test('성향 — 시드로 정하고(같은 시드 = 같은 성향) 방어형 · 공격형이 반반쯤이다', () => {
  let def = 0;
  for (let seed = 0; seed < 2000; seed++) {
    assert.equal(gameAiStyleFor(seed), gameAiStyleFor(seed));
    if (gameAiStyleFor(seed) === 'defensive') def++;
  }
  assert.ok(def > 900 && def < 1100, `방어형 ${def}/2000`);
});

test('openReplay — aiStyle은 판에 싣고, 방침의 auto는 시드로 고른다. 둘 다 없으면 싣지 않는다', () => {
  const rosters = { P1: [R('yu-bi', 'King'), R('gwan-u', 'Rock'), R('jo-sik', 'Pawn')], P2: [R('jo-jo', 'King'), R('jang-hap', 'Bishop'), R('heon-je', 'Pawn')] };
  const base = { matchId: 'r', seed: 7, humanSide: 'P1' as const, rosters, deploy: null };
  assert.equal(openReplay({ ...base, aiStyle: 'offensive' }).ai?.P2, 'offensive');
  assert.equal(openReplay({ ...base, scenario: 'siege', aiPolicy: { stances: {}, tactics: [], skills: [], auto: true } }).ai?.P2, gameAiStyleFor(7));
  assert.equal(openReplay({ ...base, scenario: 'siege', aiPolicy: { stances: {}, tactics: [], skills: [] } }).ai, undefined, '건드린 방침은 방침대로');
  assert.equal(openReplay(base).ai, undefined, '옛 판은 기본 AI');
});

// ── 첫 배치 ───────────────────────────────────────────────────

test('첫 배치 — King은 제 자리(야전 군량고 · 수성전 성채 가운데), 방어형은 그 둘레 5×5, 공격형은 선두(Pawn) 앞', () => {
  const rosters = {
    P1: [R('yu-bi', 'King'), R('gwan-u', 'Rock'), R('jo-sik', 'Pawn'), R('jang-bi', 'Queen'), R('jo-un', 'Knight')],
    P2: [R('jo-jo', 'King'), R('jang-hap', 'Bishop'), R('heon-je', 'Pawn'), R('ga-hu', 'Queen'), R('an-ryang', 'Knight')],
  };
  for (const scenario of [undefined, 'siege'] as const) {
    const s = createBattle({ matchId: 'd', seed: 1, rosters, ...(scenario ? { scenario } : {}) });
    const post = kingPostOf(s, 'P2')!;
    const def = gameAiDeploy(s, 'P2', 'defensive')!;
    assert.deepEqual(def.find((p) => p.unit === 'P2-King')!.pos, post);
    for (const p of def) assert.ok(chebyshev(p.pos, post) <= GUARD_HOME, `${p.unit} ${JSON.stringify(p.pos)}`);
    const off = gameAiDeploy(s, 'P2', 'offensive')!;
    assert.deepEqual(off.find((p) => p.unit === 'P2-King')!.pos, post);
    const lead = off.find((p) => p.unit === 'P2-Pawn')!.pos;
    for (const p of off.filter((x) => x.unit !== 'P2-King' && x.unit !== 'P2-Pawn')) {
      assert.ok(chebyshev(p.pos, lead) <= 2 && p.pos.y > lead.y, `${p.unit}가 선두 앞 5×5에 — ${JSON.stringify(p.pos)} / ${JSON.stringify(lead)}`);
    }
  }
  assert.deepEqual(kingPostOf(createBattle({ matchId: 'd', seed: 1, rosters }), 'P2'), supplyDepotOf(createBattle({ matchId: 'd', seed: 1, rosters }), 'P2'));
});

// ── 책략 ─────────────────────────────────────────────────────

const ROSTERS = {
  P1: [R('yu-bi', 'King'), R('heon-je', 'Pawn'), R('gwan-u', 'Rock')],
  P2: [R('go-sun', 'King'), R('ga-hu', 'Queen'), R('jang-hap', 'Bishop')],
};

/** 가후(지력 96)가 침묵 하나를 안다. 헌제(지력 1)가 장합 옆에 붙었다 */
function silenceBoard(heonjeTactics: TacticId[]): BattleState {
  let s = field('defensive', ROSTERS);
  s = place(s, { 'P2-King': { x: 12, y: 0 }, 'P2-Queen': { x: 10, y: 3 }, 'P2-Bishop': { x: 14, y: 3 }, 'P1-Pawn': { x: 14, y: 4 }, 'P1-Rock': { x: 2, y: 12 }, 'P1-King': { x: 12, y: 14 } });
  s = learn(s, U('P2-Queen'), [TID('chim-muk')]);
  s = learn(s, U('P1-Pawn'), heonjeTactics);
  return giveControl(s, U('P2-Queen'));
}

test('책략 — 침묵은 책략을 가진 적에게만(Lv1 적에게 침묵은 하나 마나다)', () => {
  const none = silenceBoard([]);
  assert.ok((illusionChance(none, U('P2-Queen'), TID('chim-muk'), U('P1-Pawn')) ?? 0) >= 70, '확률은 넉넉한 판이어야 검사가 뜻이 있다');
  assert.equal(chooseGameTactic(none, U('P2-Queen')), undefined);
  assert.deepEqual(chooseGameTactic(silenceBoard([TID('gong-po')]), U('P2-Queen')), { t: 'castTactic', tactic: 'chim-muk', target: 'P1-Pawn' });
});

test('책략 — 디버프는 아군에게 붙은 적에게만, 확률 70% 이상일 때만', () => {
  const s = learn(silenceBoard([]), U('P2-Queen'), [TID('gong-po')]);
  assert.equal(chooseGameTactic(s, U('P2-Queen'))?.target, 'P1-Pawn');
  // 떨어져 있으면 안 쓴다
  assert.equal(chooseGameTactic(place(s, { 'P1-Pawn': { x: 14, y: 7 } }), U('P2-Queen')), undefined);
  // 확률이 모자라면 안 쓴다 — 관우(지력 80)에게 헌제(지력 1)가 건다
  let weak = createBattle({ matchId: 'w', seed: 1, rosters: { P1: ROSTERS.P1, P2: [R('go-sun', 'King'), R('heon-je', 'Queen'), R('jang-hap', 'Bishop')] }, ai: { P2: 'defensive' } });
  weak = place(weak, { 'P2-Queen': { x: 10, y: 3 }, 'P2-Bishop': { x: 14, y: 3 }, 'P1-Rock': { x: 14, y: 4 }, 'P1-Pawn': { x: 2, y: 12 } });
  weak = giveControl(learn(weak, U('P2-Queen'), [TID('gong-po')]), U('P2-Queen'));
  assert.ok((illusionChance(weak, U('P2-Queen'), TID('gong-po'), U('P1-Rock')) ?? 0) < 70);
  assert.equal(chooseGameTactic(weak, U('P2-Queen')), undefined);
});

test('책략 — 버프는 적이 붙은 아군에게, 회복은 내 둘레 3×3의 HP 절반 이하 아군에게', () => {
  const buff = learn(silenceBoard([]), U('P2-Queen'), [TID('jeung-pok')]);
  assert.equal(chooseGameTactic(buff, U('P2-Queen'))?.target, 'P2-Bishop');
  assert.equal(chooseGameTactic(place(buff, { 'P1-Pawn': { x: 14, y: 7 } }), U('P2-Queen')), undefined, '붙은 적이 없으면 안 쓴다');

  let heal = learn(silenceBoard([]), U('P2-Queen'), [TID('hoe-bok')]);
  heal = place(heal, { 'P2-Bishop': { x: 11, y: 3 } });
  assert.equal(chooseGameTactic(heal, U('P2-Queen')), undefined, '멀쩡하면 안 쓴다');
  heal.units[U('P2-Bishop')]!.hp = Math.floor(heal.units[U('P2-Bishop')]!.maxHp / 2);
  assert.equal(chooseGameTactic(heal, U('P2-Queen'))?.target, 'P2-Bishop');
  assert.equal(chooseGameTactic(place(heal, { 'P2-Bishop': { x: 14, y: 3 } }), U('P2-Queen')), undefined, '3×3 밖이면 안 쓴다');
});

// ── 고유기술 ──────────────────────────────────────────────────

test('고유기술 — 가장 비싼 기술의 SP가 모이기 전에는 싼 기술도 안 쓴다', () => {
  // 곽가(유언계책 6, (A) 「다음 적이 나를 쓰러뜨린다」 — 지금은 안 선다) · 고람(일격필살 4, (A) 적과 조우)
  const rosters = { P1: [R('yu-bi', 'King'), R('gwan-u', 'Rock'), R('jo-sik', 'Pawn')], P2: [R('go-sun', 'King'), R('gwak-ga', 'Bishop'), R('go-ram', 'Pawn')] };
  let s = field('offensive', rosters);
  s = place(s, { 'P2-King': { x: 12, y: 0 }, 'P2-Bishop': { x: 3, y: 1 }, 'P2-Pawn': { x: 12, y: 6 }, 'P1-Pawn': { x: 12, y: 7 }, 'P1-Rock': { x: 0, y: 14 }, 'P1-King': { x: 24, y: 14 } });
  s = giveControl(s, U('P2-Pawn'));
  s.sp = { ...s.sp, P2: 5 };
  assert.equal(chooseGameSkill(s, U('P2-Pawn')), undefined, 'SP 5 — 곽가의 6을 기다린다');
  s.sp = { ...s.sp, P2: 6 };
  assert.equal(chooseGameSkill(s, U('P2-Pawn'))?.t, 'castUniqueSkill', 'SP 6 — 곽가의 조건이 안 서니 고람이 쓴다');
  // 곽가가 없으면 4에서 쓴다
  const solo = structuredClone(s);
  solo.units[U('P2-Bishop')]!.alive = false;
  solo.sp = { ...solo.sp, P2: 4 };
  assert.equal(chooseGameSkill(solo, U('P2-Pawn'))?.t, 'castUniqueSkill');
});

// ── 걸음 ─────────────────────────────────────────────────────

test('방어형 King — 제 자리(군량고)에 있으면 떠나지 않고, 밖에 있으면 돌아간다', () => {
  let s = field('defensive', ROSTERS);
  s = place(s, { 'P2-King': { x: 12, y: 0 }, 'P2-Queen': { x: 11, y: 1 }, 'P2-Bishop': { x: 13, y: 1 }, 'P1-Pawn': { x: 3, y: 10 }, 'P1-Rock': { x: 22, y: 12 }, 'P1-King': { x: 12, y: 14 } });
  const stay = takeTurn(giveControl(s, U('P2-King'))).state;
  assert.deepEqual(stay.units[U('P2-King')]!.pos, { x: 12, y: 0 });
  // 유인에 끌려 나간 자리 — King은 한 칸씩이라 몇 차례에 걸쳐 돌아간다(가는 길은 장합이 막고 있어 비켜 간다)
  let away = place(s, { 'P2-King': { x: 14, y: 2 } });
  for (let i = 0; i < 4; i++) away = takeTurn(giveControl(away, U('P2-King'))).state;
  assert.deepEqual(away.units[U('P2-King')]!.pos, { x: 12, y: 0 }, '군량고로 돌아갔다');
});

test('방어형 호위 — 적이 7×7 밖이면 King 둘레 5×5로 돌아가고, 안이면 그 적에게 간다', () => {
  let s = field('defensive', ROSTERS);
  s = place(s, { 'P2-King': { x: 12, y: 0 }, 'P2-Queen': { x: 12, y: 8 }, 'P2-Bishop': { x: 13, y: 1 }, 'P1-Pawn': { x: 3, y: 10 }, 'P1-Rock': { x: 22, y: 12 }, 'P1-King': { x: 12, y: 14 } });
  let back = s;
  for (let i = 0; i < 3; i++) back = takeTurn(giveControl(back, U('P2-Queen'))).state;
  assert.ok(chebyshev(back.units[U('P2-Queen')]!.pos, { x: 12, y: 0 }) <= GUARD_HOME, `5×5로 — ${JSON.stringify(back.units[U('P2-Queen')]!.pos)}`);
  // 들어간 뒤에는 나가지 않는다
  const still = takeTurn(giveControl(back, U('P2-Queen'))).state;
  assert.ok(chebyshev(still.units[U('P2-Queen')]!.pos, { x: 12, y: 0 }) <= GUARD_HOME);
  // 헌제가 King 둘레 7×7(체비쇼프 3)에 들어왔다 — 가후가 맞선다(치거나 칠 자리로)
  const near = place(s, { 'P2-Queen': { x: 12, y: 2 }, 'P1-Pawn': { x: 9, y: 3 } });
  const r = takeTurn(giveControl(near, U('P2-Queen')));
  const hit = r.events.some((e) => e.e === 'attacked' || (e.e === 'moved' && chebyshev((e as { to: { x: number; y: number } }).to, { x: 9, y: 3 }) < chebyshev({ x: 12, y: 2 }, { x: 9, y: 3 })));
  assert.ok(hit, `맞서지 않았다 — ${r.events.map((e) => e.e).join(',')}`);
});

test('방어형 — 우리가 2명 이상 많으면 호위를 그만두고 적 군량고(둘레에 적이 없을 때)로 간다', () => {
  let s = field('defensive', ROSTERS);
  s = place(s, { 'P2-King': { x: 12, y: 0 }, 'P2-Queen': { x: 12, y: 2 }, 'P2-Bishop': { x: 13, y: 1 }, 'P1-King': { x: 3, y: 14 } });
  s.units[U('P1-Pawn')]!.alive = false;
  s.units[U('P1-Rock')]!.alive = false;
  const r = takeTurn(giveControl(s, U('P2-Queen'))).state;
  assert.ok(r.units[U('P2-Queen')]!.pos.y > 2 + GUARD_HOME, `적 군량고 쪽으로 — ${JSON.stringify(r.units[U('P2-Queen')]!.pos)}`);
});

// ── 끝까지 ────────────────────────────────────────────────────

test('끝까지 — 야전 · 수성전 · 도적떼에서 게임용 AI가 던지지 않고 판을 끝낸다', () => {
  const five = {
    P1: [R('yu-bi', 'King'), R('gwan-u', 'Rock'), R('jo-sik', 'Pawn'), R('jang-bi', 'Queen'), R('jo-un', 'Knight')],
    P2: [R('jo-jo', 'King'), R('jang-hap', 'Bishop'), R('heon-je', 'Pawn'), R('ga-hu', 'Queen'), R('an-ryang', 'Knight')],
  };
  const play = (cfg: BattleConfig): BattleState => {
    let s = createBattle(cfg);
    for (const side of ['P1', 'P2'] as const) {
      const style = cfg.ai?.[side];
      const pl = style ? gameAiDeploy(s, side, style) : null;
      if (pl) s = apply(s, side, { t: 'deploy', placements: pl }).state;
    }
    return autoBattle(s).state;
  };
  for (let seed = 1; seed <= 4; seed++) {
    for (const [p1, p2] of [['defensive', 'offensive'], ['offensive', 'defensive'], [undefined, 'defensive'], [undefined, 'offensive']] as const) {
      for (const scenario of [undefined, 'siege'] as const) {
        const ai: BattleConfig['ai'] = { P2: p2, ...(p1 ? { P1: p1 } : {}) };
        const s = play({ matchId: 'e', seed, rosters: five, ai, ...(scenario ? { scenario } : {}) });
        assert.equal(s.phase, 'finished');
      }
    }
  }
});

test('도적 — 도적 King은 파수꾼 King으로 내려오고, 사람 수만 다시 두면 같은 판이 나온다', () => {
  const rosters = { P1: [R('yu-bi', 'King'), R('gwan-u', 'Rock'), R('jo-sik', 'Pawn')], P2: banditRoster(5) };
  const cfg = { matchId: 'raid-g', seed: 3, scenario: 'raid' as const };
  let state = openReplay({ ...cfg, humanSide: 'P1', rosters, deploy: null, aiStyle: 'raid' });
  assert.equal(state.ai?.P2, 'raid');
  const startY = state.units[U('P2-King')]!.pos.y;
  let maxY = startY;
  const humanIntents: Intent[] = [];
  state = apply(state, 'P2', { t: 'ready' }).state;
  state = apply(state, 'P1', { t: 'ready' }).state;
  humanIntents.push({ t: 'ready' });
  for (let guard = 0; guard < 5_000 && state.phase !== 'finished'; guard++) {
    if (state.phase !== 'control') { state = advanceTime(state).state; continue; }
    const unit = state.units[state.activeUnit!]!;
    if (controllingSide(state, unit) === 'P1') {
      state = apply(state, 'P1', { t: 'endTurn' }).state;
      humanIntents.push({ t: 'endTurn' });
    } else {
      state = takeTurn(state).state;
      maxY = Math.max(maxY, state.units[U('P2-King')]!.pos.y);
    }
  }
  assert.equal(state.phase, 'finished');
  assert.ok(maxY >= startY + 4, `도적 King이 내려왔다 — ${startY} → ${maxY}`);
  const replay = replayLocalMatch({ ...cfg, humanSide: 'P1', rosters, deploy: null, aiStyle: 'raid', humanIntents });
  assert.equal(replay.ok, true);
  if (replay.ok) assert.deepEqual(replay.state.log, state.log);
});
