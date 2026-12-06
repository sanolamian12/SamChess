/**
 * 나만의 AI 단계전 = AI 챌린지 (2026-12-01 결정 19 → 2026-12-06 기획자, `ladder.ts`) — D급 다섯에서 출발 · 이길 때마다 +20 · 상대는 열릴 때 고정 ·
 * 이기면 다음 단계 · 지면 그대로 · 전적엔 안 세고 누적 승리엔 센다 · 공성전 갈래는 수성전 판.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { controllingSide, legalMovesFor, legalTargetsFor, apply } from '@samchess/rules';
import { officerById } from '@samchess/data';
import type { BattleState, Intent, OfficerId, PieceType, RosterEntry, UnitId, Vec2 } from '@samchess/rules';
import {
  LADDER_SIZE, LADDER_STEP, SORTIE_TUTORIALS, addSquad, advanceLadder, aiBattleState, battleWinsOf, createProfile, guardServerOwned,
  ladderOf, makeLadderFoe, matchLadder, openLadders, migrateProfile, newInstance, rosterPower, settleAiBattleIntents, startAiBattle,
  toRosterEntries,
} from '../src/index.ts';
import type { LadderKind, PlayerProfile } from '../src/index.ts';
import { withGarrisons } from './fixtures.ts';

const T0 = Date.UTC(2026, 11, 1, 3, 0, 0);
const O = (id: string): OfficerId => id as OfficerId;
const ATTACK: [PieceType, string][] = [['King', 'yu-bi'], ['Knight', 'gwan-u'], ['Rock', 'jang-bi'], ['Bishop', 'jo-un'], ['Queen', 'ma-cho']];

/** 튜토리얼을 끝내고 공격대(촉 다섯) · 수비대가 선 계정 */
function city(): PlayerProfile {
  const base = createProfile('단계성', 7);
  const roster = { ...base.roster };
  for (const [, id] of ATTACK) roster[O(id)] = newInstance(O(id));
  let p: PlayerProfile = { ...base, roster, grain: 40, grainAt: T0, tutorial: { done: [...SORTIE_TUTORIALS] } };
  p = addSquad(p, { role: 'attack', picks: ATTACK.map(([piece, id]) => ({ piece, officer: O(id) })) }).profile;
  return withGarrisons(p);
}

const myPower = (p: PlayerProfile): number =>
  rosterPower(toRosterEntries(p, ATTACK.map(([piece, id]) => ({ piece, officer: O(id) }))));

function matched(p: PlayerProfile, kind: LadderKind, seed = 11): PlayerProfile {
  const r = matchLadder(p, kind, seed);
  assert.ok(r.ok, r.ok ? '' : r.reason);
  return r.ok ? r.profile : p;
}

function fighting(p: PlayerProfile, kind: LadderKind, seed = 11): PlayerProfile {
  const r = startAiBattle(matched(p, kind, seed), T0);
  assert.ok(r.ok, r.ok ? '' : r.reason);
  return r.ok ? r.profile : p;
}

const SURRENDER: Intent[] = [{ t: 'ready' }, { t: 'surrender' }];

/**
 * 판을 끝까지 두는 손 — 칠 수 있으면(필요하면 다가가서) HP가 가장 낮은 적을, 아니면 가장 가까운 적에게 다가간다.
 * 서버 재생(`aiBattleState` = `replayPrefix`)이 사람 차례까지 밀어 준 상태에서 한 수씩.
 */
function playOut(p: PlayerProfile): { intents: Intent[]; end: BattleState } {
  const ai = p.aiBattle!;
  const out: Intent[] = [];
  for (let guard = 0; guard < 600; guard++) {
    const r = aiBattleState({ ...ai, intents: out });
    assert.ok(r.ok, r.ok ? '' : r.reason);
    if (!r.ok) break;
    const s = r.state;
    if (s.phase === 'finished') return { intents: out, end: s };
    if (s.phase === 'deploy') { out.push({ t: 'ready' }); continue; }
    // 적이 건 대결은 거절한다(합에 들어갔으면 도망)
    if (s.phase === 'duel') { out.push(s.duel?.step === 'offer' ? { t: 'answerChallenge', accept: false } : { t: 'duelFlee' }); continue; }
    const me = s.activeUnit!;
    const weakest = (st: BattleState, ts: readonly UnitId[]) => [...ts].sort((a, b) => st.units[a]!.hp - st.units[b]!.hp)[0]!;
    const direct = legalTargetsFor(s, me);
    if (direct.length) { out.push({ t: 'attack', targets: [weakest(s, direct)] } as Intent); continue; }
    // King은 제자리에서만 친다 — 앞으로 나가면 잃는다
    if (!s.activeTurn?.moved && s.units[me]!.piece !== 'King') {
      const after = (to: Vec2) => apply(s, 'P1', { t: 'move', to }).state;
      const tiles = legalMovesFor(s, me).filter((to) => legalTargetsFor(after(to), me).length > 0);
      if (tiles.length) { out.push({ t: 'move', to: tiles[0]! }); continue; }
      const foes = Object.values(s.units).filter((u) => u.alive && controllingSide(s, u) !== 'P1');
      const dist = (q: Vec2) => Math.min(...foes.map((f) => Math.abs(f.pos.x - q.x) + Math.abs(f.pos.y - q.y)));
      const best = [...legalMovesFor(s, me)].sort((a, b) => dist(a) - dist(b))[0];
      if (best && dist(best) < dist(s.units[me]!.pos)) { out.push({ t: 'move', to: best }); continue; }
    }
    out.push({ t: 'endTurn' });
  }
  throw new Error('판이 끝나지 않았다');
}

describe('상대 — D급 다섯에서 출발, 이길 때마다 +20', () => {
  it('1단계는 D급 Lv1 다섯 · 내 장수는 안 선다 · 시드마다 얼굴이 다르다', () => {
    const mine = ATTACK.map(([, id]) => O(id));
    const a = makeLadderFoe('field', 1, null, 3, mine);
    assert.equal(a.entries.length, LADDER_SIZE);
    assert.ok(a.entries.every((e) => officerById.get(e.officer)?.grade === 'D' && e.level === 1));
    assert.ok(a.entries.every((e) => !mine.includes(e.officer)));
    assert.equal(a.entries.filter((e) => e.piece === 'King').length, 1);
    assert.notDeepEqual(makeLadderFoe('field', 1, null, 4, mine).entries.map((e) => e.officer), a.entries.map((e) => e.officer));
  });

  it('다음 단계는 앞 상대 + 20(가까운 값) · 다섯 명 · 단계마다 오른다', () => {
    let prev = makeLadderFoe('field', 1, null, 7, []);
    for (let stage = 2; stage <= 12; stage++) {
      const next = makeLadderFoe('field', stage, prev.power, 7, []);
      assert.equal(next.entries.length, LADDER_SIZE);
      assert.ok(Math.abs(next.power - (prev.power + LADDER_STEP)) <= 8, `${stage}단계 ${next.power} · 목표 ${prev.power + LADDER_STEP}`);
      prev = next;
    }
  });
});

describe('상대 찾기 — 공격대로, 상대는 단계가 열릴 때 고정', () => {
  it('처음 들어오면 1단계가 열린다 — 상대 = D급 Lv1 다섯 · 명단은 공격대 · 군량 그대로', () => {
    const p = city();
    assert.deepEqual(ladderOf(p, 'field'), { stage: 1, foe: null });
    const m = matched(p, 'field');
    const { stage, foe } = ladderOf(m, 'field');
    assert.equal(stage, 1);
    assert.ok(foe);
    assert.ok(foe!.entries.every((e) => officerById.get(e.officer)?.grade === 'D' && e.level === 1), 'D급 Lv1');
    assert.ok(foe!.power < myPower(p), `상대 ${foe!.power} · 나 ${myPower(p)}`);
    assert.equal(foe!.entries.length, LADDER_SIZE, '상대는 언제나 다섯');
    assert.equal(foe!.policy, undefined, '야전 갈래에는 방침이 없다');
    assert.deepEqual(m.aiBattle!.picks.map((x) => x.officer), ATTACK.map(([, id]) => id));
    assert.equal(m.aiBattle!.squadId, 'atk');
    assert.deepEqual(m.aiBattle!.ladder, { kind: 'field', stage: 1 });
    assert.equal(m.grain, p.grain);
    assert.equal(ladderOf(m, 'siege').foe, null, '다른 갈래는 따로 연다');
  });

  it('★ 다시 찾아도 · 전투력이 바뀌어도 같은 상대 — 판의 시드만 새로', () => {
    const a = matched(city(), 'field', 11);
    // 공격대의 장수 하나를 Lv5로 — 전투력이 오른다
    const grown = structuredClone(a);
    const inst = grown.roster[O('gwan-u')]!;
    grown.roster[O('gwan-u')] = { ...inst, level: 5, growth: [...inst.growth, ...Array.from({ length: 4 }, () => inst.growth[0] ?? { stat: 'at', tactics: [] })] } as typeof inst;
    const b = matched(grown, 'field', 99);
    assert.deepEqual(b.aiBattle!.foe, a.aiBattle!.foe);
    assert.equal(b.aiBattle!.seed, 99);
  });

  it('출정 화면에 들어오면 안 연 갈래의 1단계가 열린다 — 판 · 군량은 그대로, 연 갈래는 안 바꾼다, 누르면 같은 상대', () => {
    const p = city();
    const o = openLadders(p, 5);
    assert.equal(ladderOf(o, 'field').stage, 1);
    assert.ok(ladderOf(o, 'field').foe && ladderOf(o, 'siege').foe);
    assert.equal(o.aiBattle, p.aiBattle);
    assert.equal(o.grain, p.grain);
    assert.equal(openLadders(o, 6), o, '다 열려 있으면 같은 계정');
    assert.deepEqual(matched(o, 'field', 99).aiBattle!.foe!.entries, ladderOf(o, 'field').foe!.entries);
    const none = createProfile('빈성', 7);
    assert.equal(openLadders(none, 5), none, '공격대가 없으면 그대로');
  });

  it('공격대가 없으면 못 찾는다 · 싸우는 중이면 못 찾는다', () => {
    const none = createProfile('빈성', 7);
    const r = matchLadder(none, 'field', 1);
    assert.equal(r.ok ? 'ok' : r.code, 'ladder.noSquad');
    const busy = matchLadder(fighting(city(), 'field'), 'siege', 2);
    assert.equal(busy.ok ? 'ok' : busy.code, 'ai.inProgress');
  });

  it('공성전 갈래 — 상대에 기본 방침이 실리고 판은 성채 판이다', () => {
    const f = fighting(city(), 'siege');
    const foe = ladderOf(f, 'siege').foe!;
    assert.ok(foe.policy, '방침');
    assert.deepEqual(f.aiBattle!.ladder!.policy, foe.policy);
    const st = aiBattleState(f.aiBattle!);
    assert.ok(st.ok);
    assert.equal(st.ok && st.state.scenario, 'siege');
    const field = aiBattleState(fighting(city(), 'field').aiBattle!);
    assert.ok(field.ok && field.state.scenario !== 'siege');
  });
});

describe('정산 — 지면 그대로, 이기면 다음 단계', () => {
  it('지면 같은 단계 · 같은 상대 · 참가비 = 인원수 · 전적엔 안 센다', () => {
    const f = fighting(city(), 'field');
    assert.equal(f.grain, 40 - ATTACK.length);
    const before = ladderOf(f, 'field');
    const r = settleAiBattleIntents(f, SURRENDER, T0 + 60_000);
    assert.ok(r.ok, r.ok ? '' : r.reason);
    if (!r.ok) return;
    assert.deepEqual(ladderOf(r.profile, 'field'), before);
    assert.equal(r.profile.matches.length, 0, '이력에 안 남는다');
    assert.equal(Object.values(r.profile.record).reduce((n, t) => n + t.losses, 0), 0, '전적에 안 센다');
  });

  it('★ 이기면 다음 단계가 앞 상대 + 20으로 열린다 · 누적 승리 +1 · 전적엔 안 센다', () => {
    // 이 손이 이기는 판 — 시드를 차례로(결정적). 약한 상대라도 손이 서툴러 지는 판이 있다
    let f: PlayerProfile | null = null;
    let intents: Intent[] = [];
    for (let seed = 1; seed <= 30 && !f; seed++) {
      const tried = fighting(city(), 'field', seed);
      const game = playOut(tried);
      if (game.end.winner === 'P1') { f = tried; intents = game.intents; }
    }
    assert.ok(f, '서른 판 안에 이긴 판이 있다');
    if (!f) return;
    const r = settleAiBattleIntents(f, intents, T0 + 60_000);
    assert.ok(r.ok, r.ok ? '' : r.reason);
    if (!r.ok) return;
    const next = ladderOf(r.profile, 'field');
    assert.equal(next.stage, 2);
    assert.notDeepEqual(next.foe, ladderOf(f, 'field').foe);
    const was = ladderOf(f, 'field').foe!.power;
    assert.ok(Math.abs(next.foe!.power - (was + LADDER_STEP)) <= 8, `상대 ${next.foe!.power} · 앞 상대 ${was}`);
    assert.equal(battleWinsOf(r.profile), battleWinsOf(f) + 1);
    assert.equal(r.profile.matches.length, 0);
    assert.equal(Object.values(r.profile.record).reduce((n, t) => n + t.wins, 0), 0);
  });

  it('판을 고른 단계가 그새 지났으면 안 올린다 · 단계전이 아닌 판은 그대로', () => {
    const f = fighting(city(), 'field');
    const ai = f.aiBattle!;
    const moved = { ...f, ladder: { field: { stage: 3, foe: ladderOf(f, 'field').foe! } } };
    assert.equal(advanceLadder(moved, ai), moved);
    const { ladder: _l, ...plain } = ai;
    assert.equal(advanceLadder(f, plain), f);
    const up = advanceLadder(f, ai);
    assert.equal(ladderOf(up, 'field').stage, 2);
  });
});

describe('저장 — 되접기를 지나도 남고, 클라이언트가 못 고친다', () => {
  it('migrateProfile(JSON 왕복) 뒤에도 단계 · 상대 · 판의 갈래가 남는다', () => {
    const f = fighting(city(), 'siege');
    const back = migrateProfile(JSON.parse(JSON.stringify(f)))!;
    assert.deepEqual(back.ladder, f.ladder);
    assert.deepEqual(back.aiBattle!.ladder, f.aiBattle!.ladder);
  });

  it('PUT으로 올린 단계 · 상대는 서버 값으로 되쓴다', () => {
    const server = matched(city(), 'field');
    const weak: RosterEntry[] = [];
    const forged = { ...server, ladder: { field: { stage: 40, foe: { entries: weak, power: 0 } } } };
    assert.deepEqual(guardServerOwned(forged, server).ladder, server.ladder);
  });

  it('상대 만들기는 순수 — 같은 입력이면 같은 상대', () => {
    assert.deepEqual(makeLadderFoe('siege', 3, 900, 5, []), makeLadderFoe('siege', 3, 900, 5, []));
    assert.deepEqual(makeLadderFoe('siege', 1, null, 5, []), makeLadderFoe('siege', 1, null, 5, []));
  });
});
