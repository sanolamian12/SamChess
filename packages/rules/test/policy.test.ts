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
  CHANCE_STEPS, DEFAULT_TACTIC_TABLE, POLICY_TUNING, SIEGE_FIRE_STRIP, chooseRuleTactic, defaultSkillRules, defaultStances, defaultTacticRules, routeAim, routePreview, routeZones, stancesFor,
} from '../src/policy.ts';
import { legalMoves } from '../src/pieces.ts';
import { illusionChance } from '../src/effects.ts';
import type {
  BattleEvent, BattleState, DefensePolicy, DefenseStance, OfficerId, PolicyRoute, RosterEntry, SkillRule, TacticId, TacticRule,
} from '../src/types.ts';
import { R, U, giveControl, learn, place } from './fixtures.ts';
import type { RouteZone } from '../src/policy.ts';

const ATTACK: RosterEntry[] = [R('yu-bi', 'King'), R('gwan-u', 'Rock'), R('jo-sik', 'Pawn')];
const GARRISON: RosterEntry[] = [R('jo-jo', 'King'), R('jang-hap', 'Bishop'), R('heon-je', 'Queen')];
const O = (id: string): OfficerId => id as OfficerId;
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

test('기본 고유기술 방침 — B → A → S → E, 같은 등급은 편성 순, 모두 「SP 충전 시 즉시」', () => {
  const rules = defaultSkillRules([O('heon-je'), O('jo-jo'), O('an-ryang'), O('ak-jin'), O('jang-hap')]);
  assert.deepEqual(rules.map((r) => r.officer), ['ak-jin', 'an-ryang', 'jo-jo', 'jang-hap', 'heon-je']);
  assert.ok(rules.every((r) => r.when === 'spReady'));
});

test('기본 책략 방침 — 수비군이 가진 책략의 줄만, 표의 순서대로 · 진화는 없다', () => {
  const rules = defaultTacticRules(new Set([TID('chim-muk'), TID('hoe-bok'), TID('jeung-pok')]));
  assert.deepEqual(rules.map((r) => r.tactic), ['hoe-bok', 'jeung-pok', 'chim-muk']);
  assert.ok(!DEFAULT_TACTIC_TABLE.some((r) => r.tactic === 'jin-hwa'));
  assert.equal(DEFAULT_TACTIC_TABLE.length, 15);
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

test('책략 방침 — 대상 갈래 (A) · (B)는 이동+공격 범위로 잰다 (2026-12-04)', () => {
  const reaches = (st: BattleState, from: string, to: string): boolean => {
    const p = st.units[U(to)]!.pos;
    return threatRangeFor(st, U(from)).some((c) => c.x === p.x && c.y === p.y);
  };
  // 증폭 (B) — 자신의 이동+공격 범위 안에 적 King이 있는 아군. King이 멀면 안 쓰고, 장합 곁으로 오면 장합에게
  const amp = (king: { x: number; y: number }): BattleState => place(engaged([{ caster: null, tactic: TID('jeung-pok'), aim: 'allyReachKing' }]), { 'P1-King': king });
  assert.equal(castOf(takeTurn(amp({ x: 22, y: 13 })).events), undefined, '적 King이 아무의 범위에도 없으면 안 쓴다');
  const near = amp({ x: 10, y: 10 });
  const ampCast = castOf(takeTurn(near).events);
  assert.ok(ampCast?.target && reaches(near, String(ampCast.target), 'P1-King'), `적 King이 닿는 아군에게(${ampCast?.target})`);
  // 함정 — (A) 자신의 범위 안에 아군이 있는 적군 · (B) 아군의 범위 안에 있는 적군
  const trap = (aim?: 'foeInReach'): BattleState => {
    const t = learn(engaged([{ caster: null, tactic: TID('ham-jeong'), ...(aim ? { aim } : {}), minChance: 30 }]), U('P2-Queen'), [TID('ham-jeong')]);
    t.units[U('P2-Queen')]!.mp = 20;
    return t;
  };
  const a = trap();
  const ta = castOf(takeTurn(a).events);
  assert.ok(ta?.target && ['P2-King', 'P2-Bishop', 'P2-Queen'].some((m) => reaches(a, String(ta.target), m)), `(A)는 아군이 닿는 적(${ta?.target})`);
  const b = trap('foeInReach');
  const tb = castOf(takeTurn(b).events);
  assert.ok(tb?.target && ['P2-King', 'P2-Bishop', 'P2-Queen'].some((m) => reaches(b, m, String(tb.target))), `(B)는 아군의 범위 안의 적(${tb?.target})`);
});

test('책략 방침 — 탈진 (B)는 MP가 0인 적군 · 초선 (B)는 제 King을 칠 수 있는 적군 (2026-12-04)', () => {
  const tired = (): BattleState => {
    const t = learn(engaged([{ caster: null, tactic: TID('tal-jin'), aim: 'foeNoMp', minChance: 30 }]), U('P2-Queen'), [TID('tal-jin')]);
    t.units[U('P2-Queen')]!.mp = 20;
    for (const u of Object.values(t.units)) if (u.side === 'P1') u.mp = 3;
    return t;
  };
  assert.equal(castOf(takeTurn(tired()).events), undefined, 'MP가 남아 있으면 안 쓴다');
  const t = tired();
  t.units[U('P1-Pawn')]!.mp = 0;
  assert.equal(castOf(takeTurn(t).events)?.target, 'P1-Pawn');

  const charm = (rock: { x: number; y: number }): BattleState => {
    const c = learn(place(engaged([{ caster: null, tactic: TID('cho-seon'), aim: 'foeReachOwnKing', minChance: 30 }]), { 'P1-Rock': rock }), U('P2-Queen'), [TID('cho-seon')]);
    c.units[U('P2-Queen')]!.mp = 20;
    return c;
  };
  const far = charm({ x: 11, y: 9 });
  assert.ok(!threatRangeFor(far, U('P1-Rock')).some((p) => p.x === 22 && p.y === 13), '검사 전제 — 관우가 제 King에서 멀다');
  assert.ok(castOf(takeTurn(far).events)?.target !== 'P1-Rock', '제 King에 안 닿는 적은 안 고른다');
  const close = charm({ x: 21, y: 12 });
  const cc = castOf(takeTurn(close).events);
  assert.ok(cc === undefined || threatRangeFor(close, U(String(cc.target))).some((p) => p.x === 22 && p.y === 13), `제 King에 닿는 적만(${cc?.target})`);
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

test('책략 방침 — 침묵 · 탈진은 HP 절반 이하 적군에게만', () => {
  const rule: TacticRule = { caster: null, tactic: TID('chim-muk') };
  const base = (): BattleState => {
    const s = engaged([rule]);
    return learn(s, U('P2-Queen'), [TID('chim-muk')]);
  };
  assert.equal(castOf(takeTurn(base()).events), undefined, '모두 HP가 넉넉하면 안 쓴다');
  const s = base();
  const pawn = s.units[U('P1-Pawn')]!;
  pawn.hp = Math.floor(pawn.maxHp / 2);
  const cast = castOf(takeTurn(s).events);
  assert.equal(cast?.target, 'P1-Pawn');
});

test('책략 방침 — 화계 (A)는 성 앞 띠(K5 ~ O5)의 불 안 붙은 칸, 적에게 가까운 칸부터 (2026-12-04)', () => {
  assert.deepEqual(SIEGE_FIRE_STRIP.map((p) => `${String.fromCharCode(65 + p.x)}${p.y + 1}`), ['K5', 'L5', 'M5', 'N5', 'O5']);
  const rule: TacticRule = { caster: null, tactic: TID('hwa-gye') };
  const at = (rock: { x: number; y: number }): BattleState => {
    const s = learn(place(engaged([rule]), { 'P1-Rock': rock, 'P2-Bishop': { x: 3, y: 12 } }), U('P2-Queen'), [TID('hwa-gye')]);
    s.units[U('P2-Queen')]!.mp = 20;
    return s;
  };
  const cast = (s: BattleState) => chooseRuleTactic(s, U('P2-Queen'), [rule]) as { tactic: string; target?: { x: number; y: number } } | undefined;
  const ev = cast(at({ x: 14, y: 7 }));
  assert.equal(ev?.tactic, 'hwa-gye', '적이 멀어도 띠에 놓는다');
  assert.deepEqual(ev?.target, { x: 14, y: 4 }, '적에게 가장 가까운 칸(O5)');
  const lit = at({ x: 14, y: 7 });
  lit.terrain.push({ pos: { x: 14, y: 4 }, terrain: 'fire' } as never);
  assert.deepEqual(cast(lit)?.target, { x: 13, y: 4 }, '불이 붙은 칸은 건너뛴다');
});

// ── 고유기술 방침 ─────────────────────────────────────────────

function skillTurn(skills: SkillRule[], sp: number): BattleState {
  const s = giveControl(place(siege({ ...EMPTY, skills }), {
    'P2-King': { x: 12, y: 2 }, 'P2-Bishop': { x: 4, y: 3 }, 'P2-Queen': { x: 20, y: 1 },
    'P1-King': { x: 22, y: 12 }, 'P1-Rock': { x: 18, y: 13 }, 'P1-Pawn': { x: 16, y: 13 },
  }), U('P2-King'));
  s.sp.P2 = sp;
  return s;
}

test('고유기술 방침 — 줄이 있으면 쓰고, 지운 기술은 안 쓴다', () => {
  assert.ok(has(takeTurn(skillTurn([{ officer: O('jo-jo'), when: 'spReady' }], 6)).events, 'uniqueSkillCast'));
  assert.ok(!has(takeTurn(skillTurn([], 6)).events, 'uniqueSkillCast'));
});

test('고유기술 방침 — 윗순위가 조건이 서 있으면 아래 순위는 그 비용만큼 SP를 남긴다', () => {
  const rules: SkillRule[] = [{ officer: O('jang-hap'), when: 'spReady' }, { officer: O('jo-jo'), when: 'spReady' }];
  assert.ok(!has(takeTurn(skillTurn(rules, 6)).events, 'uniqueSkillCast'), 'SP 6 — 쓰면 장합 몫이 안 남는다');
  assert.ok(has(takeTurn(skillTurn(rules, 12)).events, 'uniqueSkillCast'), 'SP 12 — 쓰고도 6이 남는다');

  // 윗순위 조건이 안 서면 양보하지 않는다 — 장합은 「본인이 적군과 조우」인데 아무도 안 붙었다
  const waiting: SkillRule[] = [{ officer: O('jang-hap'), when: 'selfEngaged' }, { officer: O('jo-jo'), when: 'spReady' }];
  assert.ok(has(takeTurn(skillTurn(waiting, 6)).events, 'uniqueSkillCast'));
});

test('고유기술 방침 — 양보 스위치는 측정 전용이고 기본은 켜져 있다', () => {
  assert.equal(POLICY_TUNING.skillYield, true, '게임의 기본값 — 바뀌면 같은 수에서 다른 판이 난다');
  const rules: SkillRule[] = [{ officer: O('jang-hap'), when: 'spReady' }, { officer: O('jo-jo'), when: 'spReady' }];
  POLICY_TUNING.skillYield = false;
  try {
    assert.ok(has(takeTurn(skillTurn(rules, 6)).events, 'uniqueSkillCast'), '끄면 윗순위 몫을 남기지 않는다');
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
