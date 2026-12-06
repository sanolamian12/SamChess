/**
 * 수성전 판 · 수비군 방침 회귀 (GDD §8.8 「단계 6에서 정한 것」, 2026-10-30)
 *
 * 방침마다 「같은 판에서 다르게 움직이는가」를 본다 — 방침 분기를 빼면 떨어지는 검사여야 한다.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createBattle } from '../src/battle.ts';
import { autoBattle, takeTurn } from '../src/ai.ts';
import { checkTimeLimit, chebyshev, supplyDepotOf, threatRangeFor } from '../src/state.ts';
import { SIEGE_CASTLE_CENTER, inSiegeCastle } from '../src/siege.ts';
import {
  CHANCE_STEPS, DEFAULT_TACTIC_TABLE, EXCLUDED_TACTICS, POLICY_TUNING, SKILL_AIMS, TACTIC_AIMS, ruleSkillAim, skillAimsOf, chooseRuleTactic, ruleAim, defaultSkillRules, defaultStances, defaultTacticRules, routeAim, routePreview, routeZones, stancesFor,
} from '../src/policy.ts';
import { legalMoves } from '../src/pieces.ts';
import { UNIQUE_SKILLS } from '@samchess/data';
import { illusionChance } from '../src/effects.ts';
import type {
  BattleEvent, BattleState, DefensePolicy, DefenseStance, OfficerId, PolicyRoute, RosterEntry, SkillAim, SkillRule, TacticId, TacticRule,
} from '../src/types.ts';
import { R, U, giveControl, learn, place } from './fixtures.ts';
import type { RouteZone } from '../src/policy.ts';

const ATTACK: RosterEntry[] = [R('yu-bi', 'King'), R('gwan-u', 'Rock'), R('jo-sik', 'Pawn')];
const GARRISON: RosterEntry[] = [R('jo-jo', 'King'), R('jang-hap', 'Bishop'), R('heon-je', 'Queen')];
const O = (id: string): OfficerId => id as OfficerId;
const NO_SKILL = 'go-sun';
const TID = (id: string): TacticId => id as TacticId;

const EMPTY: DefensePolicy = { stances: {}, tactics: [], skills: [] };

function siege(policy?: DefensePolicy, seed = 1, rosters = { P1: ATTACK, P2: GARRISON }): BattleState {
  return createBattle({
    matchId: 'siege-test', seed, mode: '3v3', scenario: 'siege', rosters,
    ...(policy ? { policy: { P2: policy } } : {}),
  });
}

const moveOf = (events: BattleEvent[]) => events.find((e) => e.e === 'moved') as { to: { x: number; y: number } } | undefined;
const has = (events: BattleEvent[], kind: BattleEvent['e']): boolean => events.some((e) => e.e === kind);

// ── 수성전 판 ─────────────────────────────────────────────────

test('수성전 판 — 25×15 그대로, 북군 군량고 자리에 성채 3×3(성지), 북군 군량고는 없다', () => {
  for (const mode of ['3v3', '5v5'] as const) {
    const rosters = mode === '3v3' ? { P1: ATTACK, P2: GARRISON } : {
      P1: [...ATTACK, R('jang-bi', 'Queen'), R('jo-un', 'Knight')],
      P2: [...GARRISON.slice(0, 2), R('ga-hu', 'Queen'), R('an-ryang', 'Knight'), R('ak-jin', 'Pawn')],
    };
    const s = createBattle({ matchId: 't', seed: 1, mode, scenario: 'siege', rosters });
    assert.deepEqual(s.boardSize, { x: 25, y: 15 });
    assert.equal(s.terrain.length, 9);
    for (const t of s.terrain) {
      assert.equal(t.terrain, 'holy');
      assert.equal(t.fort?.side, 'P2');
      assert.ok(inSiegeCastle(t.pos));
    }
    assert.equal(supplyDepotOf(s, 'P2'), null, '수비 쪽 군량고는 없다 — 공격자는 King으로만 이긴다');
    assert.deepEqual(supplyDepotOf(s, 'P1'), { x: 12, y: 14 }, '공격자 군량고는 그대로');
  }
  assert.deepEqual(SIEGE_CASTLE_CENTER, { x: 12, y: 2 });
});

test('수성전 — 60일(time 6000)을 버티면 HP 합과 무관하게 수비 승', () => {
  const s = structuredClone(siege());
  s.phase = 'running';
  s.time = 6000;
  for (const u of Object.values(s.units)) if (u.side === 'P2') u.hp = 1;   // HP 합은 공격자가 크다
  const events: BattleEvent[] = [];
  checkTimeLimit(s, events);
  assert.equal(s.winner, 'P2');
  assert.equal(s.outcome, 'timeLimit');

  const field = structuredClone(createBattle({ matchId: 't', seed: 1, mode: '3v3', rosters: { P1: ATTACK, P2: GARRISON } }));
  field.phase = 'running';
  field.time = 6000;
  for (const u of Object.values(field.units)) if (u.side === 'P2') u.hp = 1;
  checkTimeLimit(field, []);
  assert.equal(field.winner, 'P1', '야전은 그대로 HP 합으로 가른다');
});

// ── 기본값 ────────────────────────────────────────────────────

test('기본 행동 방침 — King 수성, 나머지는 편성 순서대로 호위 · 점령 · 진군 · 암살 (2026-12-03 기획자)', () => {
  assert.deepEqual(defaultStances(['King', 'Queen', 'Rock', 'Bishop', 'Knight']),
    { King: 'hold', Queen: 'escort', Rock: 'occupy', Bishop: 'advance', Knight: 'assassinate' });
  assert.deepEqual(defaultStances(['Rock', 'King', 'Pawn']), { Rock: 'escort', King: 'hold', Pawn: 'occupy' },
    'King이 첫째가 아니어도 King은 수성, 둘째는 King을 뺀 첫 장수');
  assert.deepEqual(stancesFor('King'), ['hold', 'occupy', 'advance', 'assassinate']);
  assert.ok(!stancesFor('Queen').includes('hold'));
});

test('기본 고유기술 방침 — S → A → B → E(2026-12-05 기획자), 같은 등급은 받은 차례, 조건은 모두 그 기술의 (A)', () => {
  const rules = defaultSkillRules([O('heon-je'), O('jo-jo'), O('an-ryang'), O('ak-jin'), O('jang-hap')]);
  assert.deepEqual(rules.map((r) => r.officer), ['jo-jo', 'jang-hap', 'an-ryang', 'ak-jin', 'heon-je']);
  assert.ok(rules.every((r) => r.aim === undefined));
  assert.deepEqual(rules.map(ruleSkillAim), ['heroESAB', 'selfEngaged', 'selfEngaged', 'selfEngaged', 'selfEngaged']);
});

test('고유기술 조건 갈래 — 고유기술 40개 전부 (A) · (B) · (C) 셋, 고른 갈래가 그 기술의 것이 아니면 (A) (2026-12-05 기획자)', () => {
  assert.equal(UNIQUE_SKILLS.length, 40);
  for (const k of UNIQUE_SKILLS) {
    const list = SKILL_AIMS[k.id];
    assert.equal(list?.length, 3, k.id);
    assert.equal(new Set(list).size, 3, `${k.id} — 겹친 갈래`);
  }
  assert.equal(ruleSkillAim({ officer: O('jo-jo'), aim: 'heroSAEB' }), 'heroSAEB');
  assert.equal(ruleSkillAim({ officer: O('jo-jo'), aim: 'lastEnemy' }), 'heroESAB', '영웅론의 갈래가 아니면 (A)');
  assert.deepEqual(skillAimsOf(O('ak-jin')), ['selfEngaged', 'enemyHalfHp', 'depotNear2']);
  assert.deepEqual(skillAimsOf(O(NO_SKILL)), [], '고유기술이 없는 장수');
});

test('기본 책략 방침 — 수비군이 가진 책략의 줄만, 표의 순서대로 · 화계 · 진화는 없다 (2026-12-05)', () => {
  const rules = defaultTacticRules(new Set([TID('chim-muk'), TID('hoe-bok'), TID('jeung-pok')]));
  assert.deepEqual(rules.map((r) => r.tactic), ['hoe-bok', 'jeung-pok', 'chim-muk']);
  for (const id of ['hwa-gye', 'jin-hwa']) {
    assert.ok(!DEFAULT_TACTIC_TABLE.some((r) => r.tactic === id), id);
    assert.ok(EXCLUDED_TACTICS.has(id), id);
    assert.equal(TACTIC_AIMS[id], undefined, id);
  }
  assert.equal(DEFAULT_TACTIC_TABLE.length, 14);
});

// ── 행동 방침 ─────────────────────────────────────────────────

/** 북군 Bishop(장합)만 판 가운데에 두고, 공격자는 멀리 — 「지금 이기는 수」 · 조우가 없는 자리 */
function lone(stance: DefenseStance): BattleState {
  const s = place(siege({ ...EMPTY, stances: { Bishop: stance } }), {
    'P2-King': { x: 12, y: 2 }, 'P2-Bishop': { x: 4, y: 9 }, 'P2-Queen': { x: 20, y: 1 },
    'P1-King': { x: 22, y: 12 }, 'P1-Rock': { x: 18, y: 13 }, 'P1-Pawn': { x: 16, y: 13 },
  });
  return giveControl(s, U('P2-Bishop'));
}

test('행동 방침 — 같은 자리에서 점령 · 암살 · 호위가 다르게 걷는다', () => {
  const to = (stance: DefenseStance) => moveOf(takeTurn(lone(stance)).events)?.to;
  const occupy = to('occupy')!;
  const assassinate = to('assassinate')!;
  const escort = to('escort')!;
  const from = { x: 4, y: 9 };
  assert.ok(chebyshev(occupy, { x: 12, y: 14 }) < chebyshev(from, { x: 12, y: 14 }), '점령은 군량고로 다가간다');
  assert.ok(chebyshev(assassinate, { x: 22, y: 12 }) < chebyshev(from, { x: 22, y: 12 }), '암살은 적 King으로 다가간다');
  assert.ok(chebyshev(escort, { x: 12, y: 2 }) < chebyshev(from, { x: 12, y: 2 }), '호위는 아군 King으로 돌아간다');
  assert.notDeepEqual(escort, occupy);
});

test('행동의 길 — 7~9번째 줄의 L(4~6칸) · C(12~14칸) · R(19~21칸)을 지나고, 길이 없으면 C다 (2026-12-03)', () => {
  const walk = (route?: PolicyRoute) => {
    const policy: DefensePolicy = { ...EMPTY, stances: { Queen: 'occupy' }, ...(route ? { routes: { Queen: route } } : {}) };
    const s = place(siege(policy), {
      'P2-King': { x: 12, y: 1 }, 'P2-Bishop': { x: 10, y: 1 }, 'P2-Queen': { x: 12, y: 3 },
      'P1-King': { x: 12, y: 13 }, 'P1-Rock': { x: 18, y: 13 }, 'P1-Pawn': { x: 6, y: 13 },
    });
    return moveOf(takeTurn(giveControl(s, U('P2-Queen'))).events)?.to;
  };
  assert.ok(walk('L')!.x < 12, `L은 왼쪽으로 — ${JSON.stringify(walk('L'))}`);
  assert.ok(walk('R')!.x > 12, `R은 오른쪽으로 — ${JSON.stringify(walk('R'))}`);
  assert.deepEqual(walk('C'), walk(), 'C = 길 없음');
  const size = { x: 25, y: 15 };
  const goal = { x: 12, y: 14 };
  assert.deepEqual(routeAim(size, 'P2', { x: 12, y: 3 }, 'occupy', 'L', goal), { x: 5, y: 6 }, '7번째 줄의 6번째 칸으로');
  assert.deepEqual(routeAim(size, 'P2', { x: 3, y: 9 }, 'advance', 'L', goal), goal, '9번째 줄을 넘었으면 곧장 목표로');
  assert.deepEqual(routeAim(size, 'P2', { x: 12, y: 3 }, 'escort', 'L', goal), goal, '호위 · 수성은 길이 없다');
  // 암살 L: 2~4번째 줄의 4~6칸 → 그 칸들을 따라 9~10번째 줄까지 → King
  assert.deepEqual(routeAim(size, 'P2', { x: 12, y: 0 }, 'assassinate', 'L', goal), { x: 5, y: 1 });
  assert.deepEqual(routeAim(size, 'P2', { x: 4, y: 2 }, 'assassinate', 'L', goal), { x: 4, y: 8 });
  assert.deepEqual(routeAim(size, 'P2', { x: 4, y: 9 }, 'assassinate', 'L', goal), goal);
  assert.deepEqual(routeAim(size, 'P1', { x: 12, y: 14 }, 'assassinate', 'R', { x: 12, y: 0 }), { x: 18, y: 13 }, '남군은 위아래를 뒤집는다');
});

test('길 미리보기 — 구역에 차례로 내려앉아 목표 둘레에서 끝나고, 한 칸 한 칸이 기물 걸음이며, 바로 앞 걸음을 되짚지 않는다', () => {
  const size = { x: 25, y: 15 };
  const goal = { x: 12, y: 14 };
  const inside = (z: RouteZone, p: { x: number; y: number }) => p.x >= z.x0 && p.x <= z.x1 && p.y >= z.y0 && p.y <= z.y1;
  for (const piece of ['Queen', 'Rock', 'Knight'] as const) {
    for (const stance of ['occupy', 'advance', 'assassinate'] as const) {
      for (const route of ['L', 'C', 'R'] as const) {
        const from = { x: 12, y: 0 };   // 어느 구역도 안 지난 자리
        const path = routePreview(piece, from, goal, stance, route, 'P2', size);
        const tag = `${piece} ${stance}-${route} ${JSON.stringify(path)}`;
        assert.deepEqual(path[0], from);
        assert.ok(chebyshev(path[path.length - 1]!, goal) <= 1, tag);
        let k = 0;
        const zones = routeZones(size, 'P2', stance, route);
        for (const p of path) if (k < zones.length && inside(zones[k]!, p)) k++;
        assert.equal(k, zones.length, `구역을 차례로 지난다 — ${tag}`);
        for (let i = 1; i < path.length; i++) {
          assert.ok(legalMoves(piece, path[i - 1]!, { size, blocked: () => false }).some((q) => q.x === path[i]!.x && q.y === path[i]!.y), tag);
          if (i >= 2) {
            const a = Math.sign(path[i - 1]!.x - path[i - 2]!.x), b = Math.sign(path[i - 1]!.y - path[i - 2]!.y);
            const c = Math.sign(path[i]!.x - path[i - 1]!.x), d = Math.sign(path[i]!.y - path[i - 1]!.y);
            assert.ok(!(a === -c && b === -d), `되짚지 않는다 — ${tag}`);
          }
        }
      }
    }
  }
});

test('수성 — 성 밖의 King은 성으로 가고, 성 안의 King은 칠 적이 없으면 성을 안 떠난다', () => {
  const outside = giveControl(place(siege({ ...EMPTY, stances: { King: 'hold' } }), {
    'P2-King': { x: 12, y: 7 }, 'P2-Bishop': { x: 2, y: 2 }, 'P2-Queen': { x: 22, y: 1 },
    'P1-King': { x: 22, y: 12 }, 'P1-Rock': { x: 18, y: 13 }, 'P1-Pawn': { x: 16, y: 13 },
  }), U('P2-King'));
  const step = moveOf(takeTurn(outside).events)?.to;
  assert.ok(step && chebyshev(step, SIEGE_CASTLE_CENTER) < chebyshev({ x: 12, y: 7 }, SIEGE_CASTLE_CENTER));

  const inside = giveControl(place(siege({ ...EMPTY, stances: { King: 'hold' } }), {
    'P2-King': { x: 13, y: 3 }, 'P2-Bishop': { x: 2, y: 2 }, 'P2-Queen': { x: 22, y: 1 },
    'P1-King': { x: 22, y: 12 }, 'P1-Rock': { x: 18, y: 13 }, 'P1-Pawn': { x: 16, y: 13 },
  }), U('P2-King'));
  const r = takeTurn(inside);
  assert.ok(inSiegeCastle(r.state.units[U('P2-King')]!.pos), '성 밖으로 나가지 않는다');

  // 같은 자리에서 진군 King은 성을 떠난다 — 수성 분기가 실제로 갈랐다는 표시
  const advancing = giveControl(place(siege({ ...EMPTY, stances: { King: 'advance' } }), {
    'P2-King': { x: 13, y: 3 }, 'P2-Bishop': { x: 2, y: 2 }, 'P2-Queen': { x: 22, y: 1 },
    'P1-King': { x: 22, y: 12 }, 'P1-Rock': { x: 18, y: 13 }, 'P1-Pawn': { x: 16, y: 13 },
  }), U('P2-King'));
  assert.ok(!inSiegeCastle(takeTurn(advancing).state.units[U('P2-King')]!.pos));
});

test('방침이 없는 진영(공격자)과 방침 없는 판의 수는 기본 AI 그대로다', () => {
  const at = {
    'P2-King': { x: 12, y: 2 }, 'P2-Bishop': { x: 4, y: 9 }, 'P2-Queen': { x: 20, y: 1 },
    'P1-King': { x: 12, y: 12 }, 'P1-Rock': { x: 18, y: 10 }, 'P1-Pawn': { x: 10, y: 10 },
  };
  const withPolicy = giveControl(place(siege({ ...EMPTY, stances: { Rock: 'assassinate' } }), at), U('P1-Rock'));
  const without = giveControl(place(siege(), at), U('P1-Rock'));
  assert.deepEqual(takeTurn(withPolicy).events, takeTurn(without).events);
});

// ── 책략 방침 ─────────────────────────────────────────────────

/** 장합(Bishop)이 관우(Rock — 대각선으로 친다)와 조우 중이고, 가후(Queen)가 증폭 · 공포를 안다 — 가후의 차례 */
function engaged(tactics: TacticRule[], queen = 'ga-hu'): BattleState {
  const rosters = { P1: ATTACK, P2: [GARRISON[0]!, GARRISON[1]!, R(queen, 'Queen')] };
  let s = place(siege({ ...EMPTY, stances: { Queen: 'advance' }, tactics }, 1, rosters), {
    'P2-King': { x: 12, y: 2 }, 'P2-Bishop': { x: 10, y: 9 }, 'P2-Queen': { x: 3, y: 4 },
    'P1-King': { x: 22, y: 13 }, 'P1-Rock': { x: 11, y: 9 }, 'P1-Pawn': { x: 16, y: 13 },
  });
  s = learn(s, U('P2-Queen'), [TID('jeung-pok'), TID('gong-po')]);
  const t = giveControl(s, U('P2-Queen'));
  t.units[U('P2-Queen')]!.mp = 5;
  return t;
}

const castOf = (events: BattleEvent[]) => events.find((e) => e.e === 'tacticCast') as
  { tactic: string; target?: string } | undefined;

test('책략 방침 — 「아군이 적군과 조우」면 조우한 아군에게 증폭, 줄이 없으면 안 쓴다', () => {
  const rule: TacticRule = { caster: null, tactic: TID('jeung-pok') };
  const cast = castOf(takeTurn(engaged([rule])).events);
  assert.equal(cast?.tactic, 'jeung-pok');
  assert.equal(cast?.target, 'P2-Bishop', '해당 아군 = 조우 중인 장합');
  assert.equal(castOf(takeTurn(engaged([])).events), undefined);
});

test('책략 방침 — 특정 장수 줄은 그 장수의 차례에만, 확률 조건이 안 서면 다음 줄', () => {
  const other: TacticRule = { caster: O('jo-jo'), tactic: TID('jeung-pok') };
  assert.equal(castOf(takeTurn(engaged([other])).events), undefined, '조조의 줄은 가후가 안 쓴다');

  const sure: TacticRule = { caster: null, tactic: TID('gong-po'), minChance: 90 };
  const fallback: TacticRule = { caster: null, tactic: TID('jeung-pok') };
  const cast = castOf(takeTurn(engaged([sure, fallback])).events);
  assert.equal(cast?.tactic, 'jeung-pok', '가후의 공포(관우에게 36%)는 90%에 못 미쳐 건너뛴다');

  const loose: TacticRule = { caster: null, tactic: TID('gong-po'), minChance: 30 };
  assert.equal(castOf(takeTurn(engaged([loose, fallback])).events)?.tactic, 'gong-po');
});

test('책략 방침 — 칠 수 있으면 공격이 먼저다(2026-10-31), 못 치면 책략', () => {
  const rule: TacticRule = { caster: null, tactic: TID('jeung-pok') };
  // 가후를 관우 곁에 세운다 — 조건(장합이 관우와 조우)도 서 있고 칠 수도 있다
  const s = place(engaged([rule]), { 'P2-Queen': { x: 11, y: 9 } });
  const events = takeTurn(s).events;
  assert.ok(has(events, 'attacked'), '칠 수 있으면 친다');
  assert.equal(castOf(events), undefined, '친 차례에는 책략을 안 쓴다');
  // 멀리 있으면(못 치면) 그대로 책략 — 위 「조우한 아군에게 증폭」과 같은 판
  assert.equal(castOf(takeTurn(engaged([rule])).events)?.tactic, 'jeung-pok');
});

test('책략 방침 — 조건이 안 서면(조우 없음) 쓰지 않는다', () => {
  const rule: TacticRule = { caster: null, tactic: TID('jeung-pok') };
  const s = place(engaged([rule]), { 'P1-Rock': { x: 22, y: 10 } });
  assert.equal(castOf(takeTurn(s).events), undefined);
});

test('책략 방침 — 장수마다 앞 셋(1 · 2 · 3순위)만 쓰고, 차례가 순위다 (2026-12-04)', () => {
  // 가후가 아는 넷 — 침묵 · 탈진 · 회복은 지금 대상이 없다(HP 넉넉). 증폭만 선다
  const four = (order: string[]): BattleState => learn(engaged(order.map((t) => ({ caster: O('ga-hu'), tactic: TID(t) }))),
    U('P2-Queen'), [TID('chim-muk'), TID('tal-jin'), TID('hoe-bok'), TID('jeung-pok')]);
  assert.equal(castOf(takeTurn(four(['chim-muk', 'tal-jin', 'hoe-bok', 'jeung-pok'])).events), undefined, '4순위는 안 쓴다');
  assert.equal(castOf(takeTurn(four(['chim-muk', 'tal-jin', 'jeung-pok', 'hoe-bok'])).events)?.tactic, 'jeung-pok', '3순위는 쓴다');
  // 모르는 책략의 줄은 자리를 차지하지 않는다
  assert.equal(castOf(takeTurn(four(['cho-seon', 'chim-muk', 'tal-jin', 'jeung-pok'])).events)?.tactic, 'jeung-pok', '모르는 초선은 순위를 차지하지 않아 증폭이 3순위');
  // 순위 — 공포를 앞에 두면 공포가 먼저다
  const fear: TacticRule = { caster: O('ga-hu'), tactic: TID('gong-po') };
  const amp: TacticRule = { caster: O('ga-hu'), tactic: TID('jeung-pok') };
  assert.equal(castOf(takeTurn(engaged([fear, amp])).events)?.tactic, 'gong-po');
  assert.equal(castOf(takeTurn(engaged([amp, fear])).events)?.tactic, 'jeung-pok');
});

test('책략 방침 — 같은 책략을 여러 순위에 (2026-12-05 기획자 — 「증폭 C > 증폭 A」, 앞 셋만)', () => {
  const amp = (aim?: TacticRule['aim']): TacticRule => ({ caster: O('ga-hu'), tactic: TID('jeung-pok'), ...(aim ? { aim } : {}) });
  assert.equal(castOf(takeTurn(engaged([amp('illusioned'), amp()])).events)?.tactic, 'jeung-pok', '환술에 걸린 아군이 없으면 2순위(A)로');
  assert.notEqual(castOf(takeTurn(engaged([amp('illusioned'), amp('illusioned'), amp('illusioned'), amp()])).events)?.tactic, 'jeung-pok',
    '4순위는 안 본다');
});

test('책략 방침 — 갈래 · 기본 (2026-12-05 기획자 — 지원책 · 환술마다 셋, 대회복 · 유인 · 초선은 둘)', () => {
  const support = ['allyEngaged', 'healNear', 'illusioned'];
  const illusion = ['foeEngaged', 'foeHalfHp', 'foeMpLost'];
  for (const id of ['jeung-pok', 'seon-gong', 'ban-gam', 'hoe-bok', 'gyeol-gye']) assert.deepEqual(TACTIC_AIMS[id], support, id);
  for (const id of ['gong-po', 'ham-jeong', 'gyeong-jik', 'chim-muk', 'tal-jin', 'jil-byeong']) assert.deepEqual(TACTIC_AIMS[id], illusion, id);
  assert.deepEqual(TACTIC_AIMS['dae-hoe-bok'], ['bigHeal', 'hurtThree']);
  assert.deepEqual(TACTIC_AIMS['yu-in'], ['lureDepot', 'lureIntoReach']);
  assert.deepEqual(TACTIC_AIMS['cho-seon'], ['lureDepot', 'lureIntoReach']);
  const def = (id: string): string | undefined => ruleAim({ tactic: TID(id) });
  const want: Record<string, string> = {
    'jeung-pok': 'allyEngaged', 'ban-gam': 'allyEngaged', 'hoe-bok': 'healNear', 'gyeol-gye': 'illusioned', 'dae-hoe-bok': 'bigHeal',
    'gong-po': 'foeEngaged', 'ham-jeong': 'foeEngaged', 'gyeong-jik': 'foeEngaged', 'chim-muk': 'foeMpLost', 'tal-jin': 'foeHalfHp', 'jil-byeong': 'foeHalfHp',
    'yu-in': 'lureDepot', 'cho-seon': 'lureDepot',
  };
  for (const [id, aim] of Object.entries(want)) assert.equal(def(id), aim, id);
  assert.equal(ruleAim({ tactic: TID('hoe-bok'), aim: 'foeHalfHp' }), 'healNear', '그 책략의 갈래가 아니면 기본');
});

test('책략 방침 — 대상 갈래는 이동+공격 범위로 잰다 (2026-12-04)', () => {
  const reaches = (st: BattleState, from: string, to: string): boolean => {
    const p = st.units[U(to)]!.pos;
    return threatRangeFor(st, U(from)).some((c) => c.x === p.x && c.y === p.y);
  };
  // 증폭 (A) — 자신의 이동+공격 범위 안에 적군이 있거나, 적군의 이동+공격 범위 안에 있는 아군
  const amp = engaged([{ caster: null, tactic: TID('jeung-pok') }]);
  const ampCast = castOf(takeTurn(amp).events);
  assert.ok(ampCast?.target && Object.values(amp.units).some((e) => e.side === 'P1' && e.hp > 0
    && (reaches(amp, e.id, String(ampCast.target)) || reaches(amp, String(ampCast.target), e.id))), `적과 닿은 아군에게(${ampCast?.target})`);
  // 함정 (A) — 자신의 범위 안에 아군이 있거나, 아군의 범위 안에 있는 적군
  const trap = (): BattleState => {
    const t = learn(engaged([{ caster: null, tactic: TID('ham-jeong'), minChance: 30 }]), U('P2-Queen'), [TID('ham-jeong')]);
    t.units[U('P2-Queen')]!.mp = 20;
    return t;
  };
  const a = trap();
  const ta = castOf(takeTurn(a).events);
  assert.ok(ta?.target && ['P2-King', 'P2-Bishop', 'P2-Queen'].some((m) => reaches(a, String(ta.target), m) || reaches(a, m, String(ta.target))), `(A)는 아군과 닿은 적(${ta?.target})`);
});

test('책략 방침 — 침묵의 기본 (C)는 MP가 2 이상 줄어든 적군 (2026-12-05)', () => {
  const quiet = (): BattleState => {
    const t = learn(engaged([{ caster: null, tactic: TID('chim-muk'), minChance: 30 }]), U('P2-Queen'), [TID('chim-muk')]);
    t.units[U('P2-Queen')]!.mp = 20;
    for (const u of Object.values(t.units)) if (u.side === 'P1') { u.maxMp = 5; u.mp = 5; }
    return t;
  };
  assert.equal(castOf(takeTurn(quiet()).events), undefined, 'MP가 덜 줄었으면 안 쓴다');
  const one = quiet();
  one.units[U('P1-Pawn')]!.mp = 4;
  assert.equal(castOf(takeTurn(one).events), undefined, '1만 줄었으면 안 쓴다');
  const two = quiet();
  two.units[U('P1-Pawn')]!.mp = 3;
  assert.equal(castOf(takeTurn(two).events)?.target, 'P1-Pawn');
});

test('책략 방침 — 지원책도 발동 확률 하한을 본다 (2026-12-04)', () => {
  // 지력이 낮은 허저(25)가 장합(62)에게 — 가후(96)면 100%라 하한이 서지 않는다
  const engaged_ = (tactics: TacticRule[]): BattleState => engaged(tactics, 'heo-jeo');
  const s = engaged_([]);
  const chance = illusionChance(s, U('P2-Queen'), TID('jeung-pok'), U('P2-Bishop'))!;
  assert.ok(chance > 0 && chance < 100, `증폭의 성공률이 확률이어야 검사가 선다(${chance})`);
  const above = CHANCE_STEPS.find((n) => n > chance);
  const below = [...CHANCE_STEPS].reverse().find((n) => n <= chance);
  if (above !== undefined) assert.equal(castOf(takeTurn(engaged_([{ caster: null, tactic: TID('jeung-pok'), minChance: above }])).events), undefined);
  if (below !== undefined) assert.equal(castOf(takeTurn(engaged_([{ caster: null, tactic: TID('jeung-pok'), minChance: below }])).events)?.tactic, 'jeung-pok');
  assert.ok(above !== undefined || below !== undefined);
});

test('책략 방침 — 탈진의 기본 (B)는 HP 절반 이하 적군에게만', () => {
  const rule: TacticRule = { caster: null, tactic: TID('tal-jin') };
  const base = (): BattleState => {
    const s = engaged([rule]);
    return learn(s, U('P2-Queen'), [TID('tal-jin')]);
  };
  assert.equal(castOf(takeTurn(base()).events), undefined, '모두 HP가 넉넉하면 안 쓴다');
  const s = base();
  const pawn = s.units[U('P1-Pawn')]!;
  pawn.hp = Math.floor(pawn.maxHp / 2);
  const cast = castOf(takeTurn(s).events);
  assert.equal(cast?.target, 'P1-Pawn');
});

// ── 고유기술 방침 ─────────────────────────────────────────────

function skillTurn(skills: SkillRule[], sp: number, rosters?: { P1: RosterEntry[]; P2: RosterEntry[] }): BattleState {
  const s = giveControl(place(siege({ ...EMPTY, skills }, 1, rosters), {
    'P2-King': { x: 12, y: 2 }, 'P2-Bishop': { x: 4, y: 3 }, 'P2-Queen': { x: 20, y: 1 },
    'P1-King': { x: 22, y: 12 }, 'P1-Rock': { x: 18, y: 13 }, 'P1-Pawn': { x: 16, y: 13 },
  }), U('P2-King'));
  s.sp.P2 = sp;
  return s;
}

/** 장합의 HP를 2 깎는다 — (B) 「내 HP가 2 이상 줄었을 때」 */
function hurt(s: BattleState): BattleState {
  s.units[U('P2-Bishop')]!.hp -= 2;
  return s;
}
const skillCast = (events: BattleEvent[]) => events.find((e) => e.e === 'uniqueSkillCast') as { target?: unknown } | undefined;

test('고유기술 방침 — 영웅론은 고른 등급 차례로 겨눈다: (A) E > S > A > B · (C) S > A > E > B', () => {
  const rosters = { P1: [R('heon-je', 'King'), R('gwan-u', 'Rock'), R('jo-sik', 'Pawn')], P2: GARRISON };
  const target = (aim: SkillAim) => skillCast(takeTurn(skillTurn([{ officer: O('jo-jo'), aim }], 6, rosters)).events)?.target;
  assert.equal(target('heroESAB'), 'P1-King', '헌제(E)부터');
  assert.equal(target('heroSAEB'), 'P1-Rock', '관우(S)부터');
});

test('고유기술 방침 — 조건이 안 서면 SP가 있어도 안 쓴다: 「적군이 1명 남았을 때」 · 「HP 절반 이하인 적군」은 그 적을 겨눈다', () => {
  const rosters = { P1: ATTACK, P2: [R('sa-ma-ui', 'King'), R('jang-hap', 'Bishop'), R('heon-je', 'Queen')] };
  const last: SkillRule[] = [{ officer: O('sa-ma-ui'), aim: 'lastEnemy' }];
  assert.ok(!has(takeTurn(skillTurn(last, 6, rosters)).events, 'uniqueSkillCast'), '적이 셋 — 식소사번 (C)는 안 선다');
  const one = skillTurn(last, 6, rosters);
  for (const id of ['P1-King', 'P1-Rock'] as const) one.units[U(id)]!.alive = false;
  assert.equal(skillCast(takeTurn(one).events)?.target, 'P1-Pawn');
  const half = skillTurn([{ officer: O('sa-ma-ui'), aim: 'enemyHalfHp' }], 6, rosters);
  assert.ok(!has(takeTurn(structuredClone(half)).events, 'uniqueSkillCast'), '모두 HP가 넉넉하다');
  const rock = half.units[U('P1-Rock')]!;
  rock.hp = Math.floor(rock.maxHp / 2);
  assert.equal(skillCast(takeTurn(half).events)?.target, 'P1-Rock', '식소사번의 기본 대상(HP가 가장 많은 적)이 아니라 절반 이하인 적');
});

test('고유기술 방침 — 줄이 있으면 쓰고, 지운 기술은 안 쓴다', () => {
  assert.ok(has(takeTurn(skillTurn([{ officer: O('jo-jo') }], 6)).events, 'uniqueSkillCast'));
  assert.ok(!has(takeTurn(skillTurn([], 6)).events, 'uniqueSkillCast'));
});

test('고유기술 방침 — SP 하한(minSp)이 있으면 진영 SP가 그만큼 모여야 쓴다 (2026-12-05)', () => {
  const rule = (minSp: number): SkillRule[] => [{ officer: O('jo-jo'), minSp }];
  assert.ok(!has(takeTurn(skillTurn(rule(10), 9)).events, 'uniqueSkillCast'), 'SP 9 < 10 — 비용(6)은 되지만 안 쓴다');
  assert.ok(has(takeTurn(skillTurn(rule(10), 10)).events, 'uniqueSkillCast'), 'SP 10 — 쓴다');
});

test('고유기술 방침 — 윗순위가 조건이 서 있으면 아래 순위는 그 비용만큼 SP를 남긴다', () => {
  // 장합(변화무쌍)의 (B) 「내 HP가 2 이상 줄었을 때」를 세운다
  const rules: SkillRule[] = [{ officer: O('jang-hap'), aim: 'selfLost2' }, { officer: O('jo-jo') }];
  assert.ok(!has(takeTurn(hurt(skillTurn(rules, 6))).events, 'uniqueSkillCast'), 'SP 6 — 쓰면 장합 몫이 안 남는다');
  assert.ok(has(takeTurn(hurt(skillTurn(rules, 12))).events, 'uniqueSkillCast'), 'SP 12 — 쓰고도 6이 남는다');

  // 윗순위 조건이 안 서면 양보하지 않는다 — 장합의 (A)는 「나와 적군이 서로의 이동+공격 범위」인데 아무도 안 붙었다 · (B)는 HP가 그대로
  assert.ok(has(takeTurn(skillTurn(rules, 6)).events, 'uniqueSkillCast'));
  const waiting: SkillRule[] = [{ officer: O('jang-hap') }, { officer: O('jo-jo') }];
  assert.ok(has(takeTurn(hurt(skillTurn(waiting, 6))).events, 'uniqueSkillCast'));
});

test('고유기술 방침 — 양보 스위치는 측정 전용이고 기본은 켜져 있다', () => {
  assert.equal(POLICY_TUNING.skillYield, true, '게임의 기본값 — 바뀌면 같은 수에서 다른 판이 난다');
  const rules: SkillRule[] = [{ officer: O('jang-hap'), aim: 'selfLost2' }, { officer: O('jo-jo') }];
  POLICY_TUNING.skillYield = false;
  try {
    assert.ok(has(takeTurn(hurt(skillTurn(rules, 6))).events, 'uniqueSkillCast'), '끄면 윗순위 몫을 남기지 않는다');
  } finally {
    POLICY_TUNING.skillYield = true;
  }
});

// ── 한 판 ─────────────────────────────────────────────────────

test('수성전 자동 대전 — 방침을 실은 판이 여러 시드에서 끝까지 간다', () => {
  const policy: DefensePolicy = {
    stances: defaultStances(GARRISON.map((r) => r.piece)),
    tactics: [...DEFAULT_TACTIC_TABLE],
    skills: defaultSkillRules(GARRISON.map((r) => r.officer)),
  };
  for (let seed = 1; seed <= 12; seed++) {
    const r = autoBattle(siege(policy, seed));
    assert.ok(r.winner === 'P1' || r.winner === 'P2', `시드 ${seed}: 수성전에는 무승부가 없다`);
    if (r.outcome === 'timeLimit') assert.equal(r.winner, 'P2');
    if (r.outcome === 'supplyTaken') assert.equal(r.winner, 'P2', '공격자는 군량고로 못 이긴다');
  }
});
