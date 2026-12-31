/** 옛 전장의 한 판 — 시작 · 덧붙이기 · 정산 · 되접기 · 무효 (2026-12-28) */
import assert from 'node:assert/strict';
import test from 'node:test';
import { officerById } from '@samchess/data';
import { playedBy } from '@samchess/rules';
import type { BattleState, Intent, OfficerId } from '@samchess/rules';
import {
  AI_ABANDON_MS, CAMP_SHELF, MERIT_PER_WIN, RUINS_GRAIN, RUINS_ORDER, RUINS_IDS, RUINS_STARS, aiBattleState, appendAiIntents, canStartRuins, carryCampItem,
  createProfile, forfeitAiBattle, migrateProfile, ruinsBarred, ruinsTotals, settleAiBattleIntents, startRuins, syncAiBattle, voidAiBattle,
} from '../src/index.ts';
import type { PlayerProfile } from '../src/index.ts';
import { withGarrisons } from './fixtures.ts';

const NOW = Date.UTC(2026, 11, 28, 3);
const item = CAMP_SHELF[0]!.id;
const ID = 'jang-bi';
/** 가장 쉬운 판 — [대기]만 해도 이긴다 */
const EASY = 'gang-yu';

function account(): { p: PlayerProfile; hero: OfficerId } {
  let p = withGarrisons({ ...createProfile('전장성', 7), cityLevel: 3, grain: 10 });
  p = { ...p, tutorial: { done: ['basic-1', 'basic-2', 'basic-3', 'basic-duel', 'basic-debate'] }, jungwon: { merit: 0, items: { [item]: [5, 9] } } };
  const hero = (Object.keys(p.roster) as OfficerId[]).find((o) => !ruinsBarred(ID).has(o))!;
  return { p: carryCampItem(p, hero, item), hero };
}
const began = (seed = 11, id = ID): { p: PlayerProfile; from: PlayerProfile; hero: OfficerId } => {
  const { p, hero } = account();
  const r = startRuins(p, id, hero, seed, NOW);
  assert.ok(r.ok, JSON.stringify(r));
  return { p: r.profile, from: p, hero };
};
const stateOf = (p: PlayerProfile): BattleState => {
  const r = aiBattleState(p.aiBattle!);
  assert.ok(r.ok);
  return r.state;
};
/** 내 차례마다 [대기]만 하며 끝까지 — 사람 차례는 언제나 내 장수의 것이다 */
function playOut(p: PlayerProfile): { p: PlayerProfile; log: Intent[] } {
  const log: Intent[] = [];
  for (let i = 0; i < 400; i++) {
    const s = stateOf(p);
    if (s.phase === 'finished') return { p, log };
    // 첫 수 전에는 아직 아무도 차례가 아니다 — 재생기가 첫 사람 차례까지 민다
    const unit = s.activeUnit ? s.units[s.activeUnit]! : null;
    if (unit) assert.ok(playedBy(s, unit, 'P2'), `${unit.id}의 차례에서 멈췄다`);
    const it: Intent = { t: 'endTurn' };
    const r = appendAiIntents(p, log.length, [it]);
    assert.ok(r.ok, JSON.stringify(r));
    log.push(it);
    p = r.profile;
  }
  throw new Error('판이 안 끝났다');
}

test('여는 차례는 별이 적은 것부터이고 연 판이 하나도 안 빠진다', () => {
  assert.deepEqual([...RUINS_ORDER].sort(), [...RUINS_IDS].sort());
  assert.deepEqual(Object.keys(RUINS_STARS).sort(), [...RUINS_IDS].sort(), '별이 빠진 전장이 없다');
  RUINS_ORDER.forEach((id, i) => assert.ok(i === 0 || RUINS_STARS[RUINS_ORDER[i - 1]!]! <= RUINS_STARS[id]!, id));
  assert.equal(RUINS_ORDER[0], 'tae-sa-ja');
});

test('시작하면 군량 3과 든 아이템이 나가고 서버가 판을 굳힌다', () => {
  const { p, from, hero } = began();
  assert.equal(p.grain, from.grain - RUINS_GRAIN);
  assert.deepEqual(p.jungwon!.items, { [item]: [9] }, '오래된 것부터 나간다');
  assert.equal(p.jungwonParty?.carry?.[hero], undefined);
  assert.equal(p.aiBattle!.entries![0]!.held, item);
  const s = stateOf(p);
  assert.equal(s.units[s.solo!]!.officer, hero);
  assert.equal(s.units[s.solo!]!.side, 'P2');
});

test('못 나가는 까닭 — 이미 선 장수 · 없는 장수 · 닫힌 전장 · 군량 · 싸우는 중', () => {
  const { p, hero } = account();
  const code = (q: PlayerProfile, id: string, o: OfficerId | null): string | undefined => { const r = canStartRuins(q, id, o); return r.ok ? 'ok' : r.code; };
  const inst = p.roster[hero]!;
  const barred = { ...p, roster: { ...p.roster, 'yu-bi': { ...inst, officer: 'yu-bi' as OfficerId } } };
  assert.equal(code(p, ID, hero), 'ok');
  assert.equal(code(barred, ID, 'yu-bi' as OfficerId), 'ruins.barred');
  assert.equal(code(p, ID, null), 'ruins.noOfficer');
  assert.equal(code(p, 'no-such', hero), 'ruins.closed');
  assert.equal(code(p, 'toString', hero), 'ruins.closed');
  assert.equal(code({ ...p, grain: 2 }, ID, hero), 'ruins.noGrain');
  assert.equal(code({ ...p, cityLevel: 2 }, ID, hero), 'camp.closed');
  assert.equal(code(began().p, ID, hero), 'ruins.inProgress');
});

test('부상과 궁성의 물건은 안 따라온다', () => {
  const { p, hero } = account();
  const hurt = { ...carryCampItem(p, hero, null), marketOwned: { 'tang-yak': 1 }, marketCarry: { [hero]: 'tang-yak' } } as PlayerProfile;
  hurt.roster = { ...hurt.roster, [hero]: { ...hurt.roster[hero]!, injuredAt: NOW - 1, wounds: { overkill: 1 } } } as PlayerProfile['roster'];
  const r = startRuins(hurt, ID, hero, 1, NOW);
  assert.ok(r.ok);
  assert.equal(r.ai.entries![0]!.injured, undefined);
  assert.equal(r.ai.entries![0]!.held, undefined);
});

test('이기면 전공과 기록 — 한 번만 정산되고, 전적 · 이력 · 부상 · 군량은 그대로', () => {
  for (let seed = 1; seed < 40; seed++) {
    const { p, log } = playOut(began(seed, EASY).p);
    if (stateOf(p).winner !== 'P2') continue;
    const r = settleAiBattleIntents(p, log, NOW + 1000);
    assert.ok(r.ok, JSON.stringify(r));
    assert.equal(r.profile.aiBattle, undefined);
    assert.equal(r.ruins!.won, true);
    assert.equal(r.ruins!.merit, MERIT_PER_WIN);
    assert.equal(r.profile.jungwon!.merit, MERIT_PER_WIN);
    assert.equal(r.ruins!.score, Object.values(r.ruins!.parts!).reduce((a, b) => a + b, 0));
    assert.deepEqual(ruinsTotals(r.profile), { cleared: 1, score: r.ruins!.score });
    assert.deepEqual(r.profile.record, p.record);
    assert.deepEqual(r.profile.matches, p.matches);
    assert.deepEqual(r.profile.roster, p.roster);
    assert.equal(r.profile.grain, p.grain);
    assert.ok(!settleAiBattleIntents(r.profile, log, NOW + 2000).ok, '같은 판을 두 번 정산했다');
    // 되접어도 남는다 — 아는 칸만 담으므로 빠뜨리면 읽을 때마다 사라진다
    assert.deepEqual(migrateProfile(JSON.parse(JSON.stringify(r.profile)))!.jungwon, r.profile.jungwon);
    return;
  }
  assert.fail('이긴 판이 하나도 없다');
});

test('싸우는 판은 되접어도 같은 판이다', () => {
  const { p } = began();
  const back = migrateProfile(JSON.parse(JSON.stringify(p)))!;
  assert.deepEqual(back.aiBattle!.ruins, p.aiBattle!.ruins);
  assert.deepEqual(stateOf(back).units, stateOf(p).units);
});

test('물러나면 지고 아무것도 안 준다 · 내 장수가 쓰러진 뒤에도 물러날 수 있다', () => {
  const { p } = began();
  const quit = settleAiBattleIntents(p, [{ t: 'surrender' }], NOW + 1);
  assert.ok(quit.ok);
  assert.equal(quit.ruins!.won, false);
  assert.equal(quit.ruins!.score, 0);
  assert.deepEqual(quit.profile.jungwon, p.jungwon);
  // 내 장수가 먼저 쓰러지는 판을 찾아, 판이 끝나기 전에 물러난 기록이 받아들여지는지
  for (let seed = 1; seed < 40; seed++) {
    const { p: over, log } = playOut(began(seed).p);
    const end = stateOf(over);
    if (end.units[end.solo!]!.alive) continue;
    const live = { ...over, aiBattle: { ...over.aiBattle!, intents: log } };
    const r = settleAiBattleIntents(live, [...log, { t: 'surrender' }], NOW + 1);
    assert.ok(r.ok, JSON.stringify(r));
    assert.equal(r.ruins!.won, false);
    return;
  }
  assert.fail('내 장수가 쓰러지는 판이 없다');
});

test('방치는 진 판 · 점검은 군량과 아이템을 돌려준다', () => {
  const { p, from } = began();
  const late = syncAiBattle(p, NOW + AI_ABANDON_MS + 1);
  assert.equal(late.aiBattle!.status, 'abandoned');
  assert.deepEqual({ ...late, aiBattle: null }, { ...p, aiBattle: null });
  assert.equal(forfeitAiBattle(p, NOW).record, p.record);
  const back = voidAiBattle(p, NOW + 5);
  assert.equal(back.aiBattle!.status, 'voided');
  assert.equal(back.grain, from.grain);
  assert.deepEqual([...back.jungwon!.items![item]!].sort((a, b) => a - b), [5, 9]);
});

test('같은 편 NPC의 차례는 AI가 둔다', () => {
  const s = stateOf(began().p);
  const npc = Object.values(s.units).find((u) => u.side === 'P2' && u.id !== s.solo)!;
  assert.equal(playedBy(s, npc, 'P2'), false);
  assert.equal(playedBy(s, s.units[s.solo!]!, 'P2'), true);
  assert.ok(officerById.has(s.units[s.solo!]!.officer));
});
