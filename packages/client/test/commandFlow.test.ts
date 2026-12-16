/**
 * 명령 흐름 회귀 — 전투 UI 개편 4단계 (2026-10-06, `src/ui/commandFlow.ts`)
 *
 * 흐름은 DOM이 없어서 한 차례를 통째로 밀어 볼 수 있다. 화면(스모크)은 「단추가 그 자리에 있는가」를,
 * 여기는 「누른 순서대로 엔진이 받는 의도가 나오는가」를 본다 — 둘을 따로 깨 봐야 둘 다 산 것을 안다.
 *
 * 고정하는 것:
 * - **[이동]을 눌러야 이동 범위가 깔린다** — 차례가 오면 흐름은 `menu`이고 판 클릭은 아무것도 안 한다
 * - **이동만 확인창이 없다**(2026-12-16 다시 — 잘못 갔으면 돌림판 끝의 [되돌리기]) — 공격 · 책략 · 명상 · 대기는 전부 확인창을 지나고, 대상 없는 책략도 그렇다
 * - [공격]은 대상이 없어도 열린다 · [취소]는 한 단계 뒤로 · 고유기술 조준의 취소는 물음으로
 * - 흐름이 내는 의도는 **언제나 `validate()`를 통과한다** — 눌렀는데 거부당하는 일이 없다
 */

import { strict as assert } from 'node:assert';
import test from 'node:test';
import {
  DUEL_CHALLENGER_PIECE, aimingSpec, advanceTime, apply, castCandidates, castEffects, commandsFor, createBattle, legalMovesFor,
  validate,
} from '@samchess/rules';
import type { BattleState, DuelKind, Intent, OfficerId, PieceType, RosterEntry, Side, TacticId, UnitId } from '@samchess/rules';
import { OFFICERS, TACTICS } from '@samchess/data';
import { makeAiOpponent } from '@samchess/meta';
import { CommandFlow } from '../src/ui/commandFlow.ts';

// ═══════════════════════════════════════════════════════════════
// 표본
// ═══════════════════════════════════════════════════════════════

function fresh(seed: number): BattleState {
  const a = makeAiOpponent(3, 800, seed);
  const b = makeAiOpponent(3, 800, seed + 1000, a.entries.map((e) => e.officer));
  let s = createBattle({ matchId: 't', seed, mode: '3v3', rosters: { P1: a.entries, P2: b.entries } });
  s = { ...s, phase: 'running' };
  return s;
}

/** 이 유닛에게 제어권을 쥐여 준다 — 엔진의 순서를 기다리지 않고 원하는 장수로 시험한다 */
function control(s: BattleState, id: UnitId): BattleState {
  const t = structuredClone(s);
  t.phase = 'control';
  t.activeUnit = id;
  t.activeTurn = { moved: false, acted: false, usedUniqueSkill: false };
  return t;
}

const T = (name: string): TacticId => TACTICS.find((x) => x.name === name)!.id as TacticId;

function learn(s: BattleState, id: UnitId, tactics: TacticId[]): BattleState {
  const t = structuredClone(s);
  (t.units[id] as unknown as { tactics: TacticId[] }).tactics = tactics;
  t.units[id]!.mp = t.units[id]!.maxMp;
  return t;
}

const ok = (s: BattleState, side: Side, intent: Intent | null | undefined): void => {
  assert.ok(intent, '의도가 나와야 한다');
  const v = validate(s, side, intent!);
  assert.ok(v.ok, `엔진이 거부했다: ${JSON.stringify(intent)} — ${v.ok ? '' : v.reason}`);
};

const unitOf = (s: BattleState, side: Side, piece: string): UnitId =>
  Object.values(s.units).find((u) => u.side === side && u.piece === piece)!.id;

// ═══════════════════════════════════════════════════════════════
// 차례의 시작과 이동
// ═══════════════════════════════════════════════════════════════

test('차례가 오면 명령 선택이다 — 이동 범위는 [이동]을 눌러야 깔린다', () => {
  const s = control(fresh(3), unitOf(fresh(3), 'P1', 'King'));
  const f = new CommandFlow();
  f.sync(s);
  assert.equal(f.step.k, 'menu');
  assert.equal(f.boardMode, 'idle', '이동 범위가 깔리지 않는다');

  const to = legalMovesFor(s, s.activeUnit!)[0]!;
  assert.equal(f.pickCell(s, 'P1', to, null).handled, false, '명령 전에는 판 클릭이 아무 의도도 안 낸다');

  f.press('move', s, 'P1');
  assert.equal(f.boardMode, 'move');
  assert.equal(f.activeCommand, 'move');
  const pick = f.pickCell(s, 'P1', to, null);
  assert.equal(pick.handled, true);
  assert.deepEqual(pick.intent, { t: 'move', to }, '칸을 누르면 묻지 않고 곧장 간다 (2026-12-16 기획자)');
  ok(s, 'P1', pick.intent);
  assert.equal(f.step.k, 'menu', '이동한 뒤에는 명령 선택으로 돌아온다');
});

test('[되돌리기] — 이동 직후에만 켜지고, 누르면 확인 없이 곧장 의도가 나간다 (2026-12-16 기획자)', () => {
  const s = control(fresh(3), unitOf(fresh(3), 'P1', 'King'));
  const f = new CommandFlow();
  f.sync(s);
  assert.equal(f.enabled(s, 'P1').undoMove, false, '이동 전에는 꺼져 있다');
  assert.equal(f.press('undoMove', s, 'P1'), null);
  const home = { ...s.units[s.activeUnit!]!.pos };
  const moved = apply(s, 'P1', { t: 'move', to: legalMovesFor(s, s.activeUnit!)[0]! }).state;
  f.sync(moved);
  assert.equal(f.enabled(moved, 'P1').undoMove, true);
  const intent = f.press('undoMove', moved, 'P1');
  assert.deepEqual(intent, { t: 'undoMove' });
  const back = apply(moved, 'P1', intent!).state;
  f.sync(back);
  assert.deepEqual(back.units[back.activeUnit!]!.pos, home);
  assert.equal(f.enabled(back, 'P1').undoMove, false);
  assert.equal(f.enabled(back, 'P1').move, true, '다시 움직일 수 있다');
});

test('이동 중 후보가 아닌 칸(장수가 선 칸)은 살펴보기로 넘긴다 · [취소]는 명령 선택으로', () => {
  const s = control(fresh(3), unitOf(fresh(3), 'P1', 'King'));
  const f = new CommandFlow();
  f.sync(s);
  f.press('move', s, 'P1');
  const self = s.units[s.activeUnit!]!;
  assert.equal(f.pickCell(s, 'P1', self.pos, self.id).handled, false);
  f.cancel();
  assert.equal(f.step.k, 'menu');
  // 눌려 있는 칸을 다시 누르면 명령 선택으로
  f.press('move', s, 'P1');
  f.press('move', s, 'P1');
  assert.equal(f.step.k, 'menu');
});

test('차례가 바뀌면 고르던 것을 버린다 (sync)', () => {
  const s = control(fresh(3), unitOf(fresh(3), 'P1', 'King'));
  const f = new CommandFlow();
  f.sync(s);
  f.press('move', s, 'P1');
  f.sync(s);
  assert.equal(f.step.k, 'move', '같은 차례에서는 그대로');
  f.sync({ ...s, time: s.time + 1 });
  assert.equal(f.step.k, 'menu');
});

// ═══════════════════════════════════════════════════════════════
// 공격
// ═══════════════════════════════════════════════════════════════

test('[공격]은 대상이 없어도 열린다 — 사거리만 보이고 의도는 안 나온다 (확정 1)', () => {
  const base = fresh(3);
  const s = control(base, unitOf(base, 'P1', 'King'));
  assert.equal(commandsFor(s, 'P1')!.attack, false, '표본: 칠 대상이 없어야 검사가 산다');
  const f = new CommandFlow();
  f.sync(s);
  assert.equal(f.enabled(s, 'P1').attack, true);
  f.press('attack', s, 'P1');
  assert.equal(f.boardMode, 'attack');
  assert.deepEqual(f.step, { k: 'none', side: 'enemy', range: 'attack' }, '꼬마가 「적이 없군.」이라 말하는 걸음 (2026-12-16 기획자)');
});

test('공격 → 대상 → 확인창 → [확인]이 엔진이 받는 의도다 · [취소]는 대상 선택으로', () => {
  const base = fresh(3);
  const me = unitOf(base, 'P1', 'King');
  const foe = unitOf(base, 'P2', 'King');
  const s = control(base, me);
  // 적을 바로 옆에 세운다 — King은 8방향 한 칸을 친다
  const at = s.units[me]!.pos;
  s.units[foe]!.pos = { x: at.x + 1 === s.boardSize.x ? at.x - 1 : at.x + 1, y: at.y };
  assert.equal(commandsFor(s, 'P1')!.attack, true, '표본: 칠 수 있어야 한다');

  const f = new CommandFlow();
  f.sync(s);
  f.press('attack', s, 'P1');
  assert.equal(f.pickCell(s, 'P1', s.units[foe]!.pos, foe).handled, true);
  assert.equal(f.step.k, 'confirm', '공격도 확인창을 지난다(4단계 — 판 밖이라 되살렸다)');
  assert.equal(f.cameraFocus, foe, '확인창이 떠 있으면 카메라가 대상을 비춘다');
  assert.equal(f.boardMode, 'attack', '확인창 뒤의 자리는 대상 선택이다(다른 적을 누르면 바꿔 고른다)');

  f.cancel();
  assert.equal(f.step.k, 'attack', '[취소]는 한 단계 뒤로');
  f.pickCell(s, 'P1', s.units[foe]!.pos, foe);
  const intent = f.commit();
  assert.deepEqual(intent, { t: 'attack', targets: [foe] });
  ok(s, 'P1', intent);
  assert.equal(f.step.k, 'menu');
});

// ═══════════════════════════════════════════════════════════════
// 명상 · 대기
// ═══════════════════════════════════════════════════════════════

test('명상 · 대기는 확인창을 지난다 — [취소]는 명령 선택으로', () => {
  const base = fresh(3);
  const s = control(base, unitOf(base, 'P1', 'King'));
  s.units[s.activeUnit!]!.mp = 0;
  const f = new CommandFlow();
  f.sync(s);
  for (const cmd of ['meditate', 'endTurn'] as const) {
    f.press(cmd, s, 'P1');
    assert.equal(f.step.k, 'confirm');
    assert.equal(f.activeCommand, cmd);
    f.cancel();
    assert.equal(f.step.k, 'menu');
    f.press(cmd, s, 'P1');
    const intent = f.commit();
    assert.deepEqual(intent, { t: cmd });
    ok(s, 'P1', intent);
  }
});

/** 이동을 마쳤고 더 할 것이 없는 차례 — 책략을 안 배웠고 MP가 가득(명상 불가) · SP 0(고유기술 불가) · 둘레에 적 없음 */
function movedIdle(): BattleState {
  const base = fresh(3);
  const me = unitOf(base, 'P1', 'King');
  const s = learn(control(base, me), me, []);
  s.activeTurn = { moved: true, acted: false, usedUniqueSkill: false };
  return s;
}

test('이동한 뒤 할 것이 없으면 [대기]가 미리 눌린다 — 맥락 판에 「차례를 마칩니다」 (2026-10-12)', () => {
  const s = movedIdle();
  const c = commandsFor(s, 'P1')!;
  // 표본이 정말 「할 것이 없는」 차례인지부터 — 아니면 아래 검사가 아무것도 확인하지 않는다
  assert.deepEqual([c.attack, c.meditate, c.castTactic, c.useItem, c.unique], [false, false, false, false, false]);
  assert.equal(c.endTurn, true);

  const f = new CommandFlow();
  f.sync(s);
  f.autoWait(s, 'P1');
  assert.equal(f.step.k, 'confirm');
  assert.equal(f.activeCommand, 'endTurn', '명령 판의 [대기]가 눌린 것으로 그려진다');
  const intent = f.commit();
  assert.deepEqual(intent, { t: 'endTurn' });
  ok(s, 'P1', intent);
});

test('자동 [대기]는 할 것이 하나라도 있으면 · 이동 전이면 안 눌린다', () => {
  // 칠 적이 옆에 있다
  const a = movedIdle();
  const me = a.activeUnit!;
  const foe = unitOf(a, 'P2', 'King');
  const at = a.units[me]!.pos;
  a.units[foe]!.pos = { x: at.x + 1 === a.boardSize.x ? at.x - 1 : at.x + 1, y: at.y };
  assert.equal(commandsFor(a, 'P1')!.attack, true, '표본: 칠 수 있어야 한다');
  const f = new CommandFlow();
  f.sync(a);
  f.autoWait(a, 'P1');
  // 칠 적이 닿으면 [대기]가 아니라 [공격]이 미리 눌린다 (2026-10-28) — 조준 칸이 깔리고 그 적을 누르면 확인창
  assert.equal(f.step.k, 'attack', '칠 적이 있으면 [공격] 조준');
  assert.equal(f.activeCommand, 'attack');
  assert.equal(f.pickCell(a, 'P1', a.units[foe]!.pos, foe).handled, true);
  assert.equal(f.step.k, 'confirm');
  ok(a, 'P1', f.commit());
  // [취소]로 물리면 그 차례에는 다시 안 연다
  const f2 = new CommandFlow();
  f2.sync(a);
  f2.autoWait(a, 'P1');
  f2.cancel();
  f2.autoWait(a, 'P1');
  assert.equal(f2.step.k, 'menu', '물리면 명령 선택 그대로');
  // 고유기술 물음이 먼저다 — 물음이 뜨는 동안에는 열지 않고, [미사용] 뒤에 연다
  const u = structuredClone(a);
  u.units[me]!.sp = 99;
  if (commandsFor(u, 'P1')!.unique) {
    const f3 = new CommandFlow();
    f3.sync(u);
    f3.autoWait(u, 'P1');
    assert.equal(f3.step.k, 'menu', '고유기술 물음이 먼저');
    f3.skipUnique();
    f3.autoWait(u, 'P1');
    assert.equal(f3.step.k, 'attack', '[미사용] 뒤에 [공격]');
  }

  // 명상할 수 있다(MP가 덜 찼다)
  const b = movedIdle();
  b.units[b.activeUnit!]!.mp = 0;
  if (commandsFor(b, 'P1')!.meditate) {
    const g = new CommandFlow();
    g.sync(b);
    g.autoWait(b, 'P1');
    assert.equal(g.step.k, 'menu', '명상할 수 있으면 명령 선택 그대로');
  }

  // 아직 이동하지 않았다
  const c = movedIdle();
  c.activeTurn = { moved: false, acted: false, usedUniqueSkill: false };
  const h = new CommandFlow();
  h.sync(c);
  h.autoWait(c, 'P1');
  assert.equal(h.step.k, 'menu', '이동 전에는 미리 누르지 않는다');

  // 내 제어권이 아니다
  const k = new CommandFlow();
  k.sync(movedIdle());
  k.autoWait(movedIdle(), 'P2');
  assert.equal(k.step.k, 'menu');
});

test('자동 [대기]를 [취소]로 물리면 그 차례에는 다시 안 눌린다 · 다음 차례에는 다시', () => {
  const s = movedIdle();
  const f = new CommandFlow();
  f.sync(s);
  f.autoWait(s, 'P1');
  f.cancel();
  assert.equal(f.step.k, 'menu');
  f.autoWait(s, 'P1');
  assert.equal(f.step.k, 'menu', '물리자마자 다시 뜨면 명령 선택으로 돌아갈 길이 없다');
  // 다른 명령은 그대로 고를 수 있다
  f.press('endTurn', s, 'P1');
  assert.equal(f.step.k, 'confirm');
  f.cancel();

  const next = { ...s, time: s.time + 1 };
  f.sync(next);
  f.autoWait(next, 'P1');
  assert.equal(f.step.k, 'confirm', '차례가 바뀌면 다시 미리 누른다');
});

test('꺼진 칸은 눌러도 아무 일이 없다 — MP가 가득이면 명상', () => {
  const base = fresh(3);
  const s = control(base, unitOf(base, 'P1', 'King'));
  s.units[s.activeUnit!]!.mp = s.units[s.activeUnit!]!.maxMp;
  const f = new CommandFlow();
  f.sync(s);
  assert.equal(f.enabled(s, 'P1').meditate, false);
  f.press('meditate', s, 'P1');
  assert.equal(f.step.k, 'menu');
});

// ═══════════════════════════════════════════════════════════════
// 책략
// ═══════════════════════════════════════════════════════════════

test('책략 — 목록 → 조준 → 확인 → 의도. [취소]는 한 단계씩 뒤로', () => {
  const base = fresh(3);
  const me = unitOf(base, 'P1', 'King');
  const s = control(learn(base, me, [T('공포')]), me);
  const f = new CommandFlow();
  f.sync(s);
  f.press('castTactic', s, 'P1');
  assert.deepEqual(f.step, { k: 'list', kind: 'tactic' });
  f.pickTactic(s, 'P1', T('공포'));
  assert.equal(f.step.k, 'aim');
  assert.equal(f.boardMode, 'aim');

  const cands = castCandidates(s, 'P1', me, 'tactic', T('공포'));
  assert.ok(cands.length > 0, '표본: 겨눌 적이 있어야 한다');
  assert.equal(f.aimCells(s).length, cands.length, '칠하는 칸 = 엔진이 통과시킨 후보');

  // 순서 판의 줄 — 후보가 아니면 넘기고(카메라), 후보면 대상 지정 (확정 4)
  assert.equal(f.pickUnit(me).handled, false, '내 장수는 「공포」의 후보가 아니다');
  const target = cands[0] as UnitId;
  assert.equal(f.pickUnit(target).handled, true);
  assert.equal(f.step.k, 'confirm');
  assert.equal(f.cameraFocus, target);

  f.cancel();
  assert.equal(f.step.k, 'aim', '확인 → 조준');
  f.cancel();
  assert.deepEqual(f.step, { k: 'list', kind: 'tactic' }, '조준 → 목록');
  f.cancel();
  assert.equal(f.step.k, 'menu', '목록 → 명령 선택');

  f.press('castTactic', s, 'P1');
  f.pickTactic(s, 'P1', T('공포'));
  f.pickCell(s, 'P1', s.units[target]!.pos, target);
  const intent = f.commit();
  assert.deepEqual(intent, { t: 'castTactic', tactic: T('공포'), target });
  ok(s, 'P1', intent);
});

test('대상이 없는 책략도 확인창을 지난다 (확정 2) — 취소하면 목록으로', () => {
  const base = fresh(3);
  const me = unitOf(base, 'P1', 'King');
  // 조준이 필요 없는 책략을 데이터에서 찾는다 — 이름을 박아 두면 데이터가 바뀔 때 검사가 조용히 헛돈다
  const self = TACTICS.find((d) => {
    const s = control(learn(base, me, [d.id as TacticId]), me);
    return !aimingSpec(castEffects(s.units[me]!, 'tactic', d.id as TacticId))
      && validate(s, 'P1', { t: 'castTactic', tactic: d.id as TacticId }).ok;
  });
  assert.ok(self, '표본: 대상 없는 책략이 하나는 있어야 한다');
  const id = self.id as TacticId;
  const s = control(learn(base, me, [id]), me);
  const f = new CommandFlow();
  f.sync(s);
  f.press('castTactic', s, 'P1');
  f.pickTactic(s, 'P1', id);
  assert.equal(f.step.k, 'confirm', '바로 쏘지 않는다');
  f.cancel();
  assert.deepEqual(f.step, { k: 'list', kind: 'tactic' });
  f.pickTactic(s, 'P1', id);
  const intent = f.commit();
  assert.deepEqual(intent, { t: 'castTactic', tactic: id });
  ok(s, 'P1', intent);
});

// ═══════════════════════════════════════════════════════════════
// 고유기술 물음
// ═══════════════════════════════════════════════════════════════

/**
 * 조준이 필요한 고유기술을 지금 쓸 수 있는 장수 — 명단에서 찾아 P1 King으로 세운다.
 * 이름을 박아 두면 데이터가 바뀔 때 검사가 조용히 헛돈다.
 */
function aimedUniqueCase(): { s: BattleState; id: UnitId } {
  const foes = ['jo-jo', 'jang-hap', 'heon-je'] as OfficerId[];
  for (const o of OFFICERS) {
    if (!o.uniqueSkill || foes.includes(o.id as OfficerId)) continue;
    const roster = (ids: string[], pieces: PieceType[]): RosterEntry[] =>
      ids.map((officer, i) => ({ officer: officer as OfficerId, piece: pieces[i]!, level: 1, statPicks: [], tactics: [] }));
    const base = createBattle({
      matchId: 't', seed: 1, mode: '3v3',
      rosters: {
        P1: roster([o.id, 'yu-bi', 'jo-sik'].filter((x, i, a) => a.indexOf(x) === i).slice(0, 3)
          .concat(o.id === 'yu-bi' || o.id === 'jo-sik' ? ['gwan-u'] : []), ['King', 'Rock', 'Pawn']),
        P2: roster(foes, ['King', 'Bishop', 'Queen']),
      },
    });
    const id = unitOf(base, 'P1', 'King');
    const s = control({ ...base, phase: 'running' }, id);
    s.sp.P1 = 99;
    if (!commandsFor(s, 'P1')!.unique) continue;
    if (aimingSpec(castEffects(s.units[id]!, 'unique'))) return { s, id };
  }
  throw new Error('표본: 조준이 필요한 고유기술을 쓸 수 있는 장수가 없다');
}

test('고유기술 — 쓸 수 있으면 먼저 묻고, [미사용]이면 그 차례엔 다시 안 묻는다', () => {
  const { s } = aimedUniqueCase();
  const f = new CommandFlow();
  f.sync(s);
  assert.equal(f.asking(s, 'P1'), true);
  f.skipUnique();
  assert.equal(f.asking(s, 'P1'), false);
  assert.equal(f.step.k, 'menu');
  f.sync({ ...s, time: s.time + 1 });
  assert.equal(f.asking({ ...s, time: s.time + 1 }, 'P1'), true, '다음 차례에는 다시 묻는다');
});

test('고유기술 [사용] → 조준 → [취소]는 물음으로 (확정 7) · 대상을 고르면 확인창 → [확인]으로 나간다 (2026-10-24)', () => {
  const { s, id } = aimedUniqueCase();
  const f = new CommandFlow();
  f.sync(s);
  assert.equal(f.useUnique(s, 'P1'), null, '조준이 필요하면 아직 의도가 없다');
  assert.equal(f.step.k, 'aim');
  assert.equal(f.asking(s, 'P1'), false, '조준 중에는 묻지 않는다');
  f.cancel();
  assert.equal(f.asking(s, 'P1'), true, '물음으로 돌아왔다');

  f.useUnique(s, 'P1');
  const target = castCandidates(s, 'P1', id, 'unique')[0]!;
  const pick = typeof target === 'string'
    ? f.pickCell(s, 'P1', s.units[target]!.pos, target)
    : f.pickCell(s, 'P1', target, null);
  assert.equal(pick.handled, true);
  assert.equal(pick.intent, undefined, '고르는 순간 쏘지 않는다 — 「누구에게 무엇을」 묻는다');
  assert.deepEqual([f.step.k, f.step.k === 'confirm' && f.step.c.k === 'cast' ? f.step.c.kind : null], ['confirm', 'unique']);
  assert.equal(f.cameraFocus !== null || typeof target !== 'string', true, '장수를 겨누면 카메라가 그 장수를 비춘다');

  // [취소]는 조준으로 한 단계 — 다시 고르고 [확인]
  f.cancel();
  assert.equal(f.step.k, 'aim');
  if (typeof target === 'string') f.pickCell(s, 'P1', s.units[target]!.pos, target);
  else f.pickCell(s, 'P1', target, null);
  const intent = f.commit();
  ok(s, 'P1', intent);
  assert.equal(intent!.t, 'castUniqueSkill');
  assert.equal(f.asking(s, 'P1'), false, '쓴 뒤에는 묻지 않는다');
});

test('명령을 고르는 중에는 고유기술 물음이 끼어들지 않는다', () => {
  const { s } = aimedUniqueCase();
  const f = new CommandFlow();
  f.sync(s);
  f.skipUnique();
  f.press('endTurn', s, 'P1');
  assert.equal(f.asking(s, 'P1'), false);
});

// ═══════════════════════════════════════════════════════════════
// 둘레가 정해진 아이템 — 「8방향 내 아군 1명」 (2026-10-09)
// ═══════════════════════════════════════════════════════════════

/** 유비(King)가 `held`(기본 탕약)를 들고, 관우(Rock)를 `rockAt`에 세운다. 적은 전부 멀리 있다 */
function tangYak(rockAt: { x: number; y: number }, held = 'tang-yak'): BattleState {
  const e = (officer: string, piece: PieceType, held?: string): RosterEntry => ({
    officer: officer as OfficerId, piece, level: 1, statPicks: [], tactics: [], ...(held ? { held } : {}),
  });
  const s = createBattle({
    matchId: 'tang', seed: 11, mode: '3v3',
    rosters: {
      P1: [e('yu-bi', 'King', held), e('gwan-u', 'Rock'), e('jo-sik', 'Pawn')],
      P2: [e('jo-jo', 'King'), e('jang-hap', 'Bishop'), e('heon-je', 'Queen')],
    },
  });
  const t = structuredClone({ ...s, phase: 'running' as const });
  const at = (piece: string, pos: { x: number; y: number }): void => { t.units[unitOf(t, piece.startsWith('P1') ? 'P1' : 'P2', piece.slice(3))]!.pos = pos; };
  at('P1-King', { x: 10, y: 10 });
  at('P1-Rock', rockAt);
  at('P1-Pawn', { x: 20, y: 18 });
  at('P2-King', { x: 1, y: 2 });
  at('P2-Bishop', { x: 1, y: 1 });
  at('P2-Queen', { x: 2, y: 1 });
  // 관우가 다쳐 있어야 탕약을 받을 수 있다
  t.units[unitOf(t, 'P1', 'Rock')]!.hp -= 5;
  return control(t, unitOf(t, 'P1', 'King'));
}

/*
 * 탕약은 **자기 자신도 대상**이라(엔진의 `allyOne` — 거리 0) 후보가 비는 일이 드물다. 「없다」는 폭약(8방향 내 적 1명)으로 잰다.
 */
test('폭약 — 둘레에 적이 없어도 [아이템]은 열리고, 누르면 꼬마가 「적이 없군.」이라 말한다 (2026-12-16 기획자)', () => {
  const s = tangYak({ x: 15, y: 15 }, 'pok-yak');
  const f = new CommandFlow();
  f.sync(s);
  assert.equal(commandsFor(s, 'P1')!.useItem, false, '엔진으로는 지금 쓸 수 없다');
  assert.equal(f.enabled(s, 'P1').useItem, true, '그래도 연다 — 「없다」를 들으러');
  f.press('useItem', s, 'P1');
  assert.deepEqual(f.step, { k: 'none', side: 'enemy', range: 1 });
  assert.equal(f.aimRadius, 1, '둘레 1칸 — 카메라가 판 전체로 물러나지 않는다');
});

test('탕약 — 옆에 다친 아군이 있으면 골라서 확인창 → 엔진이 받는 의도', () => {
  const s = tangYak({ x: 11, y: 10 });
  const f = new CommandFlow();
  f.sync(s);
  f.press('useItem', s, 'P1');   // 목록 없이 곧장 조준 — 들고 가는 아이템은 하나뿐이다 (2026-12-16 기획자)
  const rock = unitOf(s, 'P1', 'Rock');
  assert.ok(f.step.k === 'aim' && f.step.targets.includes(rock));
  assert.equal(f.pickUnit(rock).handled, true);
  ok(s, 'P1', f.commit());
});

test('탕약 — 자기 칸을 눌러도 조준된다(자신 포함, 2026-10-15 기획자 확정) → 엔진이 받는 의도', () => {
  const s = tangYak({ x: 15, y: 15 });           // 옆에 아군이 없다 — 대상은 자신뿐
  const king = unitOf(s, 'P1', 'King');
  s.units[king]!.hp -= 5;
  const f = new CommandFlow();
  f.sync(s);
  f.press('useItem', s, 'P1');
  assert.ok(f.step.k === 'aim' && f.step.targets.includes(king), '후보에 자신이 있다');
  assert.equal(f.pickCell(s, 'P1', s.units[king]!.pos, king).handled, true, '판에서 자기 칸을 누른다');
  const intent = f.commit();
  assert.deepEqual(intent, { t: 'useItem', target: king });
  ok(s, 'P1', intent);
});

// ═══════════════════════════════════════════════════════════════
// 튜토리얼 안내의 잠금 (G3, 2026-10-22) — 켠 명령 · 칸 · 대상만
// ═══════════════════════════════════════════════════════════════

test('튜토리얼 잠금 — 켠 명령만 켜지고, 이동 칸은 정해 둔 한 칸, 잠금을 풀면 엔진 그대로', async () => {
  const { tutorialStages, TUTORIAL_HUMAN_SIDE } = await import('@samchess/meta');
  const [stage] = tutorialStages('basic-1');
  const s = advanceTime(createBattle(stage!.config)).state;
  const me = s.activeUnit!;
  const flow = new CommandFlow();
  flow.sync(s);
  const step = stage!.guide[0]!.phases[0]!;

  // 안내 창이 떠 있는 동안 — 아무것도 못 누른다(고유기술 물음도)
  flow.setLimit({ allow: new Set() });
  assert.deepEqual(Object.values(flow.enabled(s, TUTORIAL_HUMAN_SIDE)).filter(Boolean), []);
  assert.equal(flow.asking(s, TUTORIAL_HUMAN_SIDE), false);

  // 창을 닫으면 — [이동]만, 칸은 하나
  flow.setLimit({ allow: new Set(step.allow), moveTo: step.moveTo });
  const on = flow.enabled(s, TUTORIAL_HUMAN_SIDE);
  assert.deepEqual(Object.entries(on).filter(([, v]) => v).map(([k]) => k), ['move']);
  assert.deepEqual(flow.moveCells(s, me), [step.moveTo]);
  assert.ok(legalMovesFor(s, me).length > 1, '엔진은 여러 칸을 낸다 — 잠금이 좁혔다');

  // 다른 칸을 눌러도 안 받는다 · 정해 둔 칸은 받는다
  flow.press('move', s, TUTORIAL_HUMAN_SIDE);
  const other = legalMovesFor(s, me).find((p) => p.x !== step.moveTo!.x || p.y !== step.moveTo!.y)!;
  assert.equal(flow.pickCell(s, TUTORIAL_HUMAN_SIDE, other, null).handled, false);
  const pick = flow.pickCell(s, TUTORIAL_HUMAN_SIDE, step.moveTo!, null);
  assert.equal(pick.handled, true);
  ok(s, TUTORIAL_HUMAN_SIDE, pick.intent);

  // 대본이 끝나면 잠금을 푼다 — 엔진의 이동 칸 그대로
  flow.setLimit(null);
  assert.equal(flow.moveCells(s, me).length, legalMovesFor(s, me).length);
});

test('튜토리얼이 고유기술을 쓰라고 한 단계에서는 [미사용]이 안 먹는다 — 누를 것이 안 남는 먹통을 막는다 (2026-10-24)', () => {
  const { s } = aimedUniqueCase();
  const f = new CommandFlow();
  f.sync(s);
  f.setLimit({ allow: new Set(['unique']) });
  assert.equal(f.skipLocked, true);
  assert.equal(f.asking(s, 'P1'), true);
  f.skipUnique();
  assert.equal(f.asking(s, 'P1'), true, '[미사용]을 눌러도 물음이 그대로다');
  f.setLimit(null);
  assert.equal(f.skipLocked, false, '잠금이 없으면 [미사용]이 먹는다');
  f.skipUnique();
  assert.equal(f.asking(s, 'P1'), false);
});

test('잠금이 판을 막지 않는다 — 켠 명령을 지금 할 수 없으면 [대기]가 켜진다, 안내 창 동안(빈 잠금)은 아니다 (2026-10-24)', async () => {
  const { tutorialStages, TUTORIAL_HUMAN_SIDE } = await import('@samchess/meta');
  const [stage] = tutorialStages('basic-1');
  const s = advanceTime(createBattle(stage!.config)).state;
  const f = new CommandFlow();
  f.sync(s);
  // 제자리에서는 칠 적이 안 닿는다 — 「공격만」 켜면 할 것이 없다
  f.setLimit({ allow: new Set(['attack']) });
  assert.equal(f.commands(s, TUTORIAL_HUMAN_SIDE)!.endTurn, true, '[대기]로 빠져나갈 수 있다');
  f.setLimit({ allow: new Set() });
  assert.equal(f.commands(s, TUTORIAL_HUMAN_SIDE)!.endTurn, false, '안내 창 동안에는 [대기]도 꺼져 있다');
  f.setLimit({ allow: new Set(['move']) });
  assert.equal(f.commands(s, TUTORIAL_HUMAN_SIDE)!.endTurn, false, '켠 명령을 할 수 있으면 비상구를 안 연다');
});

test('대결 튜토리얼 (2026-11-12) — 안내가 켠 종류만 물음에 남고, [건너뛰기]는 잠기고, 금빛은 [일기토 신청]을 가리킨다', async () => {
  const { tutorialStages, TUTORIAL_HUMAN_SIDE } = await import('@samchess/meta');
  for (const [id, kind, off] of [['basic-duel', 'duel', 'debate'], ['basic-debate', 'debate', 'duel']] as const) {
    const [stage] = tutorialStages(id);
    const s = advanceTime(createBattle(stage!.config)).state;
    // 거는 장수는 그 종류의 기물이라(R25 — 조운 Knight · 유엽 Bishop) 엔진이 다른 종류를 이미 끈다
    assert.equal(commandsFor(s, TUTORIAL_HUMAN_SIDE)![off], false, `${id}: ${off}는 그 기물이 못 건다`);
    const f = new CommandFlow();
    f.sync(s);
    f.setLimit({ allow: new Set(stage!.guide[0]!.phases[0]!.allow) });
    const c = f.commands(s, TUTORIAL_HUMAN_SIDE)!;
    assert.equal(c[kind], true);
    assert.equal(c[off], false);
    assert.equal(c.endTurn, false, '켠 대결을 걸 수 있으니 비상구를 안 연다');
    assert.equal(f.asking(s, TUTORIAL_HUMAN_SIDE), true);
    assert.equal(f.skipLocked, true);
    assert.deepEqual(f.hint(s, TUTORIAL_HUMAN_SIDE), { at: 'challenge', kind });
    // 켜지 않은 종류는 눌러도 안 열린다 · 켠 종류는 상대가 하나라 곧장 확인창
    f.startChallenge(s, TUTORIAL_HUMAN_SIDE, off);
    assert.equal(f.step.k, 'menu');
    f.startChallenge(s, TUTORIAL_HUMAN_SIDE, kind);
    assert.equal(f.step.k, 'confirm');
    assert.deepEqual(f.hint(s, TUTORIAL_HUMAN_SIDE), { at: 'commit' });
    ok(s, TUTORIAL_HUMAN_SIDE, f.commit());
  }
});

// ═══════════════════════════════════════════════════════════════
// 일기토 · 설전 (GDD §3.11, 설계서 §4-1 · 단계 3c)
// ═══════════════════════════════════════════════════════════════

const RD = (officer: string, piece: PieceType): RosterEntry => ({ officer: officer as OfficerId, piece, level: 1, statPicks: [], tactics: [] });

/**
 * 관우(P1 Rock) 차례 · 장합(P2 Bishop)이 오른쪽에 붙어 있다. `two`면 조조(P2 King)도 위에 붙는다.
 * 관우는 자리 이름(`P1-Rock`)은 그대로 두고 `kind`를 걸 수 있는 기물을 쥔다 — 일기토 Knight · 설전 Bishop(R25, 엔진은 `piece`만 본다)
 */
function duelBoard(two = false, kind: DuelKind = 'duel'): BattleState {
  const s = createBattle({
    matchId: 'cf-duel', seed: 1, mode: '3v3',
    rosters: { P1: [RD('yu-bi', 'King'), RD('gwan-u', 'Rock'), RD('jo-sik', 'Pawn')], P2: [RD('jo-jo', 'King'), RD('jang-hap', 'Bishop'), RD('heon-je', 'Queen')] },
  });
  const pos: Record<string, { x: number; y: number }> = {
    'P1-Rock': { x: 10, y: 10 }, 'P2-Bishop': { x: 11, y: 10 }, 'P1-King': { x: 2, y: 2 }, 'P1-Pawn': { x: 2, y: 6 },
    'P2-King': two ? { x: 10, y: 9 } : { x: 22, y: 17 }, 'P2-Queen': { x: 18, y: 17 },
  };
  for (const [id, p] of Object.entries(pos)) s.units[id as UnitId]!.pos = p;
  (s.units['P1-Rock' as UnitId] as { piece: string }).piece = DUEL_CHALLENGER_PIECE[kind];
  return control(s, 'P1-Rock' as UnitId);
}

test('대결 — 붙은 적이 있으면 차례 맨 앞에 묻는다(고유기술을 못 써도) · 상대가 하나면 곧장 확인창 → 신청 의도', () => {
  const s = duelBoard();
  s.sp = { P1: 0, P2: 0 };   // 고유기술은 못 쓴다
  const f = new CommandFlow();
  f.sync(s);
  assert.equal(commandsFor(s, 'P1')!.unique, false);
  assert.equal(f.asking(s, 'P1'), true, '대결만 쓸 수 있어도 묻는다');
  assert.equal(f.useUnique(s, 'P1'), null, '고유기술은 못 쓴다 — [사용]이 아무것도 안 낸다');

  f.startChallenge(s, 'P1', 'duel');
  assert.deepEqual(f.step, { k: 'confirm', c: { k: 'challenge', kind: 'duel', target: 'P2-Bishop' }, back: { k: 'menu' } });
  assert.equal(f.cameraFocus, 'P2-Bishop');
  const intent = f.commit();
  assert.deepEqual(intent, { t: 'challenge', kind: 'duel', target: 'P2-Bishop' });
  ok(s, 'P1', intent);
  assert.equal(f.asking(s, 'P1'), false, '걸었으면 이번 차례에는 다시 안 묻는다');
});

test('대결 — 상대가 둘이면 고르기 → 판 · 순서 판에서 고른다 · [취소]는 물음으로', () => {
  const s = duelBoard(true, 'debate');
  const f = new CommandFlow();
  f.sync(s);
  f.startChallenge(s, 'P1', 'debate');
  assert.equal(f.step.k, 'challenge');
  assert.equal(f.boardMode, 'aim');
  assert.deepEqual(f.aimCells(s).map((p) => `${p.x},${p.y}`).sort(), ['10,9', '11,10']);
  assert.equal(f.pickUnit('P1-King' as UnitId).handled, false, '후보가 아니면 살펴보기로');
  f.cancel();
  assert.equal(f.step.k, 'menu');
  assert.equal(f.asking(s, 'P1'), true, '취소하면 물음으로 돌아간다');

  f.startChallenge(s, 'P1', 'debate');
  assert.equal(f.pickCell(s, 'P1', { x: 10, y: 9 }, 'P2-King' as UnitId).handled, true);
  const intent = f.commit();
  assert.deepEqual(intent, { t: 'challenge', kind: 'debate', target: 'P2-King' });
  ok(s, 'P1', intent);
});

test('대결 — [미사용]은 셋을 함께 닫는다 · 이동한 뒤에는 묻지 않는다 · 튜토리얼 잠금은 대결을 끈다', () => {
  const s = duelBoard();
  const f = new CommandFlow();
  f.sync(s);
  f.skipUnique();
  assert.equal(f.asking(s, 'P1'), false);

  const moved = structuredClone(s);
  moved.activeTurn!.moved = true;
  const g = new CommandFlow();
  g.sync(moved);
  assert.equal(g.asking(moved, 'P1'), false, '이동 · 행동 전에만 (R23)');

  const h = new CommandFlow();
  h.sync(s);
  h.setLimit({ allow: new Set(['move', 'endTurn']) });
  assert.equal(h.commands(s, 'P1')!.duel, false);
  h.startChallenge(s, 'P1', 'duel');
  assert.equal(h.step.k, 'menu');
});
