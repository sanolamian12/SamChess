/**
 * 튜토리얼 금빛 깜빡임 회귀 (2026-11-11 기획자, `CommandFlow.hint`) — **깜빡이는 곳만 눌러도 기본 튜토리얼 세 판을 이긴다.**
 *
 * 화면(`TutorialBattleScreen`)이 대본의 단계마다 거는 잠금을 그대로 걸고, 흐름이 가리키는 곳(명령 단추 · 목록 줄 · 칸 ·
 * 장수 · [확인])만 눌러 판을 끝까지 민다. 가리키는 곳이 없거나 눌러도 걸음이 안 나아가면 떨어진다 — 「깜빡임이 엉뚱한 곳에
 * 붙었다」와 「깜빡임이 끊겼다」를 함께 잡는다. 켠 명령이 여럿인 차례(스스로 해 보는 차례)와 안내 창이 떠 있는 동안(빈 잠금)은
 * **깜빡이지 않는다**(기획자 확정) — 그 차례는 회귀의 손(칠 수 있으면 치고, 아니면 넘긴다)이 둔다.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  advanceTime, apply, controllingSide, createBattle, legalMovesFor, legalTargetsFor,
} from '@samchess/rules';
import type { BattleState, Intent, UnitId, Vec2 } from '@samchess/rules';
import { BASIC_TUTORIALS, TUTORIAL_HUMAN_SIDE, sTutorialId, scenesOf, tutorialEnemyTurn, tutorialStages } from '@samchess/meta';
import type { GuidePhase, TutorialStage } from '@samchess/meta';
import { CommandFlow } from '../src/ui/commandFlow.ts';
import type { Hint } from '../src/ui/commandFlow.ts';

const ME = TUTORIAL_HUMAN_SIDE;
const act = (s: BattleState, intent: Intent): BattleState => apply(s, ME, intent).state;
const turnKey = (s: BattleState): string => `${s.activeUnit}|${s.time}`;

function untilHuman(s: BattleState, stage: TutorialStage): BattleState {
  for (let guard = 0; guard < 500; guard++) {
    if (s.phase === 'finished') return s;
    if (s.phase === 'running') { s = advanceTime(s).state; continue; }
    if (controllingSide(s, s.units[s.activeUnit!]!) === ME) return s;
    s = tutorialEnemyTurn(stage)(s).state;
  }
  throw new Error('사람 차례가 오지 않는다');
}

/** 깜빡이지 않는 차례 — 칠 수 있으면(필요하면 다가가서) HP가 가장 낮은 적을, 아니면 넘긴다 */
function freeTurn(s: BattleState): BattleState {
  const me = s.activeUnit!;
  const weakest = (st: BattleState, ts: readonly UnitId[]): UnitId => [...ts].sort((a, b) => st.units[a]!.hp - st.units[b]!.hp || a.localeCompare(b))[0]!;
  const direct = legalTargetsFor(s, me);
  if (direct.length) return act(s, { t: 'attack', targets: [weakest(s, direct)] });
  if (!s.activeTurn?.moved) {
    const to = legalMovesFor(s, me).find((p) => legalTargetsFor(act(s, { t: 'move', to: p }), me).length > 0);
    if (to) {
      const moved = act(s, { t: 'move', to });
      return act(moved, { t: 'attack', targets: [weakest(moved, legalTargetsFor(moved, me))] });
    }
  }
  return act(s, { t: 'endTurn' });
}

const unitAt = (s: BattleState, p: Vec2): UnitId | null =>
  (Object.values(s.units).find((u) => u.alive && u.pos.x === p.x && u.pos.y === p.y)?.id ?? null) as UnitId | null;

/** 깜빡이는 곳을 누른다 — 화면의 단추 · 판 클릭이 부르는 흐름의 함수 그대로. 의도가 나오면 돌려준다 */
function press(flow: CommandFlow, s: BattleState, h: Hint): Intent | null {
  switch (h.at) {
    case 'command': return flow.press(h.cmd, s, ME);
    case 'unique': return flow.useUnique(s, ME);
    case 'bitter': flow.answerBitter(h.yes); return null;
    case 'tactic': flow.pickTactic(s, ME, h.id); return null;
    case 'cell': {
      const pick = flow.pickCell(s, ME, h.cell, unitAt(s, h.cell));
      assert.ok(pick.handled, `칸 ${h.cell.x},${h.cell.y}이 안 눌린다`);
      return pick.intent ?? null;   // 이동은 묻지 않고 곧장 간다 (2026-12-16)
    }
    case 'unit': assert.ok(flow.pickCell(s, ME, s.units[h.unit]!.pos, h.unit).handled, `${h.unit}이 안 눌린다`); return null;
    case 'commit': return flow.commit();
  }
}

function phaseDone(s: BattleState, phase: GuidePhase, key: string): boolean {
  if (s.phase === 'finished' || turnKey(s) !== key) return true;
  if (phase.until === 'moved') return !!s.activeTurn?.moved;
  if (phase.until === 'undone') return !s.activeTurn?.moved;
  if (phase.until === 'skill') return !!s.activeTurn?.usedUniqueSkill;
  return false;
}

/** 판 하나를 깜빡임만 따라 끝까지. 깜빡임을 몇 번 눌렀는지도 센다 */
function followGlow(stage: TutorialStage): { end: BattleState; pressed: Hint['at'][] } {
  assert.equal(scenesOf(stage).length, 0, '기본 판에는 판 도중의 장면이 없다(있으면 이 회귀가 장면을 내야 한다)');
  const flow = new CommandFlow();
  const pressed: Hint['at'][] = [];
  let s = untilHuman(createBattle(stage.config), stage);
  for (let turn = 0; turn < 40 && s.phase !== 'finished'; turn++) {
    const script = stage.guide[turn];
    const key = turnKey(s);
    flow.sync(s);
    // 안내 창이 떠 있는 동안 — 빈 잠금, 깜빡이지 않는다
    flow.setLimit({ allow: new Set() });
    assert.equal(flow.hint(s, ME), null, '안내 창이 떠 있는 동안 깜빡였다');
    for (const phase of script?.phases ?? []) {
      if (phaseDone(s, phase, key)) break;
      flow.setLimit({ allow: new Set(phase.allow), moveTo: phase.moveTo, target: phase.target, tactic: phase.tactic, bitter: phase.bitter, until: phase.until });
      if (phase.allow.length > 1) {
        assert.equal(flow.hint(s, ME), null, '켠 명령이 여럿인 차례에 깜빡였다');
        s = freeTurn(s);
        break;
      }
      for (let click = 0; !phaseDone(s, phase, key); click++) {
        assert.ok(click < 12, `${stage.lesson} ${turn + 1}번째 차례 — 깜빡임을 따라도 단계가 안 끝난다`);
        flow.sync(s);
        flow.autoWait(s, ME);
        const h = flow.hint(s, ME);
        assert.ok(h, `${stage.lesson} ${turn + 1}번째 차례 [${phase.allow}] — 걸음 ${flow.step.k}에서 깜빡일 곳이 없다`);
        pressed.push(h.at);
        const intent = press(flow, s, h);
        if (intent) s = act(s, intent);
      }
      // 단계가 끝난 순간 — 다음 안내가 잠금을 갈 때까지 돌림판이 안 선다(`spent`, 관우 판의 번쩍임)
      if (phase.until && turnKey(s) === key) assert.ok(flow.spent(s), `${stage.lesson} — until ${phase.until} 뒤에도 명령이 남아 보인다`);
    }
    // 대본의 단계를 다 마쳤는데 차례가 남았다 — 화면은 [대기]만 켜고 그것을 가리킨다(2026-12-03)
    if (s.phase === 'control' && turnKey(s) === key && script) {
      flow.sync(s);
      flow.setLimit({ allow: new Set(['endTurn']) });
      assert.deepEqual(flow.hint(s, ME), { at: 'command', cmd: 'endTurn' }, '남은 차례에 [대기]를 가리키지 않았다');
      s = act(s, { t: 'endTurn' });
    }
    // 대본에 없는 차례 — 잠금이 풀린다, 깜빡이지 않는다
    if (s.phase === 'control' && turnKey(s) === key) {
      flow.sync(s);
      flow.setLimit(null);
      assert.equal(flow.hint(s, ME), null, '잠금이 없는데 깜빡였다');
      s = freeTurn(s);
    }
    s = untilHuman(s, stage);
  }
  return { end: s, pressed };
}

describe('기본 튜토리얼 — 깜빡이는 곳만 눌러도 이긴다', () => {
  for (const id of BASIC_TUTORIALS) {
    for (const stage of tutorialStages(id)) {
      it(stage.lesson, () => {
        const { end, pressed } = followGlow(stage);
        assert.equal(end.phase, 'finished');
        assert.equal(end.winner, 'P1');
        assert.ok(pressed.includes('commit'), '확인 단추를 가리킨 적이 있다');
      });
    }
  }

  it('기본 1 — [이동] → 칸 → [공격] → 적 → [확인] 순서로 가리킨다', () => {
    const { pressed } = followGlow(tutorialStages('basic-1')[0]!);
    // 튜토리얼 안내 중에는 이동 뒤 [공격]을 미리 열지 않는다(2026-12-03 기획자) — 돌림판의 [공격]을 가리키고, 누르면 적을 가리킨다
    assert.deepEqual(pressed, ['command', 'cell', 'command', 'unit', 'commit']);
  });

  it('기본 1 Rock — 엉뚱한 칸으로 갔다가 [되돌리기]를 누르고 다시 간다 (2026-12-16 기획자)', () => {
    const { pressed } = followGlow(tutorialStages('basic-1').find((st) => st.lesson === 'basic-1.Rock')!);
    assert.deepEqual(pressed, ['command', 'cell', 'command', 'command', 'cell', 'command', 'unit', 'commit']);
  });

  it('기본 2 — 책략 줄을 가리키고, 아이템은 목록 없이 곧장 장수를 가리킨다', () => {
    const { pressed } = followGlow(tutorialStages('basic-2')[0]!);
    assert.ok(pressed.includes('tactic'));
    assert.ok(!(pressed as string[]).includes('item'), '걷은 아이템 목록을 가리켰다');
  });

  it('기본 2 — 탕약을 쓴 뒤 [아이템]만 켠 잠금에서 비상구 [대기]가 열린다(돌림판이 거기 선다)', () => {
    const stage = tutorialStages('basic-2')[0]!;
    const flow = new CommandFlow();
    const turnOf = stage.guide.findIndex((g) => g.phases.some((p) => p.allow.includes('useItem')));
    let s = untilHuman(createBattle(stage.config), stage);
    for (let turn = 0; turn < turnOf; turn++) s = untilHuman(act(s, { t: 'endTurn' }), stage);
    flow.sync(s);
    flow.setLimit({ allow: new Set(['useItem']) });
    assert.equal(flow.escaping(s, ME), false, '아직 탕약을 안 썼는데 비상구가 열렸다');
    const ally = Object.values(s.units).find((u) => u.alive && u.side === ME && u.id !== s.activeUnit)!;
    const me = s.units[s.activeUnit!]!;
    me.pos = { x: ally.pos.x, y: ally.pos.y + 1 };
    s = act(s, { t: 'useItem', target: ally.id });
    assert.equal(s.phase, 'control', '아이템은 차례를 끝내지 않는다');
    flow.sync(s);
    assert.equal(flow.escaping(s, ME), true);
    assert.deepEqual(flow.hint(s, ME), { at: 'command', cmd: 'endTurn' });
    flow.setLimit({ allow: new Set() });
    assert.equal(flow.escaping(s, ME), false, '안내 창이 떠 있는 동안에는 비상구도 없다');
  });

  it('기본 3 — 고유기술 물음의 [사용]을 가리킨다', () => {
    const { pressed } = followGlow(tutorialStages('basic-3')[0]!);
    assert.ok(pressed.includes('unique'));
  });
});

describe('S급 — 대본이 책략을 정한 단계', () => {
  it('가후 판 — 책략이 셋인 가후에게도 그 단계의 책략 한 줄만 켜고 가리킨다(질병 → 공포 → 초선 → 증폭)', () => {
    const { end, pressed } = followGlow(tutorialStages(sTutorialId('ga-hu'))[0]!);
    assert.equal(end.winner, 'P1');
    assert.ok(pressed.includes('tactic'));
    const cast = end.log.flatMap((e) => (e.e === 'tacticCast' ? [e.tactic] : []));
    assert.deepEqual(cast, ['jil-byeong', 'gong-po', 'cho-seon', 'jeung-pok']);
  });
});
