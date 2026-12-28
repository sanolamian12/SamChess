/** 배수진의 한 판 — 시작 · 덧붙이기 · 정산 · 기록 · 방치 · 점검 · 되접기 (2026-12-28) */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { Intent, OfficerId } from '@samchess/rules';
import {
  AI_ABANDON_MS, CAMP_SHELF, MERIT_PER_WAVE, WAVES_ABANDON_MS, aiBattleState, appendAiIntents, attackSquadOf, canStartWaves, carryCampItem, createProfile,
  migrateProfile, setCampTeam, settleAiBattleIntents, settleWaves, startWavesRun, syncAiBattle, syncAllowed, voidAiBattle, waveDays,
} from '../src/index.ts';
import type { PlayerProfile } from '../src/index.ts';
import { withGarrisons } from './fixtures.ts';
import { grown, playWaves } from './wavesPlay.ts';

const NOW = Date.UTC(2026, 11, 28, 3);
const item = CAMP_SHELF[0]!.id;
const again = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** 셋이 나선다 — 두 명은 같은 아이템을 하나씩 든다 */
function account(): PlayerProfile {
  let p = withGarrisons({ ...createProfile('배수성', 7), cityLevel: 3, grain: 10 });
  p = { ...p, tutorial: { done: ['basic-1', 'basic-2', 'basic-3', 'basic-duel', 'basic-debate'] }, jungwon: { merit: 0, items: { [item]: [9, 5, 7] } } };
  const picks = attackSquadOf(p)!.picks;
  p = setCampTeam(grown(p, picks.map((x) => x.officer), 9), picks);
  return carryCampItem(carryCampItem(p, picks[0]!.officer, item), picks[1]!.officer, item);
}
const began = (seed = 1): PlayerProfile => {
  const r = startWavesRun(account(), seed, NOW);
  assert.ok(r.ok, JSON.stringify(r));
  return r.profile;
};
/** 둘째 Wave까지는 넘기는 판 하나 — 셋째에 들어선 자리에서 멈춘다 */
const found = ((): { p: PlayerProfile; log: Intent[]; cuts: Record<number, number> } => {
  for (let seed = 1; seed < 80; seed++) {
    const p = began(seed);
    const r = playWaves(p.aiBattle!, 3);
    if (r.cuts[3]) return { p, log: r.log, cuts: r.cuts };
  }
  throw new Error('두 Wave를 넘기는 시드가 없다');
})();
const quit = (p: PlayerProfile, log: readonly Intent[], at = NOW + 1000) => {
  const r = settleAiBattleIntents(p, [...log, { t: 'surrender' }], at);
  assert.ok(r.ok, JSON.stringify(r));
  return r;
};

test('시작하면 나서는 수만큼 군량이 들고, 든 아이템이 모두 보관함에서 나간다', () => {
  const p = began();
  assert.equal(p.grain, 7);
  assert.deepEqual(p.jungwon!.items, { [item]: [9] }, '오래된 것부터 나간다');
  assert.deepEqual(p.jungwonParty?.carry, {});
  assert.deepEqual(p.aiBattle!.waves, { month: '2026-12', items: [{ id: item, at: 5 }, { id: item, at: 7 }] });
  assert.equal(p.aiBattle!.entries!.filter((e) => e.held === item).length, 2);
  const s = aiBattleState(p.aiBattle!);
  assert.ok(s.ok && s.state.wave!.n === 1);
});

test('못 나서는 까닭 — 덜 찬 부대 · 군량 · 싸우는 중 · 도시 레벨', () => {
  const p = account();
  const code = (q: PlayerProfile): string | undefined => { const r = canStartWaves(q); return r.ok ? 'ok' : r.code; };
  assert.equal(code(p), 'ok');
  assert.equal(code(setCampTeam(p, p.jungwonParty!.team!.slice(0, 2))), 'waves.noTeam');
  assert.equal(code({ ...p, grain: 2 }), 'ruins.noGrain');
  assert.equal(code(began()), 'ruins.inProgress');
  assert.equal(code({ ...p, cityLevel: 2 }), 'camp.closed');
});

test('궁성의 부상과 물건은 안 따라온다', () => {
  const p = account();
  const o = p.jungwonParty!.team![2]!.officer;
  const hurt = { ...p, marketOwned: { 'tang-yak': 1 }, marketCarry: { [o]: 'tang-yak' }, roster: { ...p.roster, [o]: { ...p.roster[o]!, injuredAt: NOW - 1, wounds: { overkill: 1 } } } } as PlayerProfile;
  const r = startWavesRun(hurt, 1, NOW);
  assert.ok(r.ok);
  const e = r.ai.entries!.find((x) => x.officer === (o as OfficerId))!;
  assert.deepEqual([e.injured, e.held], [undefined, undefined]);
});

test('넘긴 Wave마다 전공 — 물러나도 받고, 한 번만 정산되고, 전적 · 부상 · 군량은 그대로', () => {
  const { p, log } = found;
  const r = quit(p, log);
  assert.equal(r.waves!.waves, 2);
  assert.equal(r.waves!.merit, 2 * MERIT_PER_WAVE);
  assert.equal(r.waves!.best, true);
  assert.equal(r.profile.jungwon!.merit, 2 * MERIT_PER_WAVE);
  assert.deepEqual(r.profile.jungwon!.waves, { month: '2026-12', now: { waves: 2, time: r.waves!.time, at: NOW + 1000 }, best: { waves: 2, time: r.waves!.time, at: NOW + 1000 } });
  assert.deepEqual([r.profile.record, r.profile.matches, r.profile.roster, r.profile.grain], [p.record, p.matches, p.roster, p.grain]);
  assert.equal(r.profile.aiBattle, undefined);
  assert.ok(!settleAiBattleIntents(r.profile, log, NOW).ok, '같은 판을 두 번 정산했다');
  assert.deepEqual(migrateProfile(again(r.profile))!.jungwon, r.profile.jungwon, '되접어도 남는다');
});

test('하나도 못 넘기면 아무것도 안 준다', () => {
  const p = began();
  const r = quit(p, []);
  assert.deepEqual([r.waves!.waves, r.waves!.merit, r.waves!.best], [0, 0, false]);
  assert.deepEqual(r.profile.jungwon, p.jungwon);
});

test('못 넘긴 Wave에서 쓴 날짜는 안 센다', () => {
  const { p, log } = found;
  const at = quit(p, log).waves!.time;
  const s = aiBattleState({ ...p.aiBattle!, intents: log });
  assert.ok(s.ok && s.state.time > 0 && s.state.wave!.before === at);
});

test('기록 — Wave가 많은 쪽, 같으면 짧은 쪽. 달이 바뀌면 이달 것만 새로 시작한다', () => {
  const p = began();
  const end = (n: number, before: number) => ({ scenario: 'waves', phase: 'finished', winner: 'P2', time: 50, wave: { n, before } }) as never;
  const run = (q: PlayerProfile, n: number, before: number, month = '2026-12') => settleWaves(q, { ...p.aiBattle!, waves: { month } }, end(n, before), NOW);
  const first = run(p, 6, 900);
  assert.equal(first.report.best, true);
  assert.equal(run(first.profile, 5, 100).report.best, false);
  assert.equal(run(first.profile, 6, 900).report.best, false);
  assert.equal(run(first.profile, 6, 899).report.best, true);
  const next = run(first.profile, 3, 300, '2027-01');
  assert.equal(next.report.best, false);
  assert.deepEqual([next.profile.jungwon!.waves!.month, next.profile.jungwon!.waves!.now.waves, next.profile.jungwon!.waves!.best.waves], ['2027-01', 2, 5]);
  assert.equal(waveDays(359), '3.5');
});

test('싸우는 판은 되접어도 같은 판이고, 수는 Wave를 넘어 덧붙는다', () => {
  const { p, log, cuts } = found;
  const a = appendAiIntents(p, 0, log.slice(0, cuts[2]!));
  assert.ok(a.ok, JSON.stringify(a));
  const b = appendAiIntents(migrateProfile(again(a.profile))!, cuts[2]!, log.slice(cuts[2]!));
  assert.ok(b.ok, JSON.stringify(b));
  assert.deepEqual(b.profile.aiBattle!.waves, p.aiBattle!.waves);
  const s = aiBattleState(b.profile.aiBattle!);
  assert.ok(s.ok && s.state.wave!.n === 3);
});

test('끊긴 채 세 시간 — 넘긴 만큼 정산된다. 한 시간에는 아직 그대로다', () => {
  const p = { ...found.p, aiBattle: { ...found.p.aiBattle!, intents: found.log } };
  assert.equal(syncAiBattle(p, NOW + AI_ABANDON_MS + 1), p);
  const late = syncAiBattle(p, NOW + WAVES_ABANDON_MS + 1);
  assert.equal(late.aiBattle!.status, 'abandoned');
  assert.equal(late.jungwon!.merit, 2 * MERIT_PER_WAVE);
  assert.equal(late.grain, p.grain);
  assert.ok(syncAllowed(p, late).has('merit'), '감시가 이 전공을 이상 징후로 본다');
});

test('점검으로 끊기면 넘긴 만큼 정산하고 군량과 아이템도 돌려준다', () => {
  const p = { ...found.p, aiBattle: { ...found.p.aiBattle!, intents: found.log } };
  const back = voidAiBattle(p, NOW + 5);
  assert.equal(back.aiBattle!.status, 'voided');
  assert.equal(back.grain, 10);
  assert.deepEqual([...back.jungwon!.items![item]!].sort((a, b) => a - b), [5, 7, 9]);
  assert.equal(back.jungwon!.waves!.now.waves, 2);
});
