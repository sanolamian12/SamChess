/**
 * AI 상대 다섯 (2026-12-01 결정 19 → 2026-12-07 기획자 출정하기 지도, `ladder.ts`) — 갈래마다 다섯 칸 한 벌(D급 다섯에서 출발 · 칸마다 +20 ·
 * 지명) · 이긴 칸은 격파로 남는다 · 다섯을 다 깨면 다음 벌 · 지면 그대로 · 전적엔 안 세고 누적 승리엔 센다 · 공성전 갈래는 수성전 판.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { controllingSide, legalMovesFor, legalTargetsFor, apply } from '@samchess/rules';
import { officerById } from '@samchess/data';
import type { BattleState, Intent, OfficerId, PieceType, RosterEntry, UnitId, Vec2 } from '@samchess/rules';
import {
  LADDER_SET, LADDER_SIZE, LADDER_STEP, LADDER_TOWNS, SORTIE_TUTORIALS, addSquad, advanceLadder, aiBattleState, battleWinsOf, createProfile, guardServerOwned,
  ladderOf, ladderShown, makeLadderFoe, matchLadder, openLadders, migrateProfile, newInstance, rosterPower, settleAiBattleIntents, startAiBattle,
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

function matched(p: PlayerProfile, kind: LadderKind, seed = 11, stage = 1): PlayerProfile {
  const r = matchLadder(p, kind, stage, seed);
  assert.ok(r.ok, r.ok ? '' : r.reason);
  return r.ok ? r.profile : p;
}

function fighting(p: PlayerProfile, kind: LadderKind, seed = 11, stage = 1): PlayerProfile {
  const r = startAiBattle(matched(p, kind, seed, stage), T0);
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

/** 이 손이 이기는 판 — 시드를 차례로(결정적). 약한 상대라도 손이 서툴러 지는 판이 있다 */
function wonGame(p: PlayerProfile, kind: LadderKind, stage = 1): { f: PlayerProfile; intents: Intent[] } {
  for (let seed = 1; seed <= 30; seed++) {
    const tried = fighting(p, kind, seed, stage);
    const game = playOut(tried);
    if (game.end.winner === 'P1') return { f: tried, intents: game.intents };
  }
  throw new Error('서른 판 안에 이긴 판이 없다');
}

const set = (p: PlayerProfile, kind: LadderKind) => ladderOf(p, kind)!;

describe('상대 — D급 다섯에서 출발, 칸마다 +20', () => {
  it('맨 처음 칸은 D급 Lv1 다섯 · 내 장수는 안 선다 · 시드마다 얼굴이 다르다', () => {
    const mine = ATTACK.map(([, id]) => O(id));
    const a = makeLadderFoe('field', 1, null, 3, mine);
    assert.equal(a.entries.length, LADDER_SIZE);
    assert.ok(a.entries.every((e) => officerById.get(e.officer)?.grade === 'D' && e.level === 1));
    assert.ok(a.entries.every((e) => !mine.includes(e.officer)));
    assert.equal(a.entries.filter((e) => e.piece === 'King').length, 1);
    assert.notDeepEqual(makeLadderFoe('field', 1, null, 4, mine).entries.map((e) => e.officer), a.entries.map((e) => e.officer));
  });

  it('다음 칸은 앞 상대 + 20(가까운 값) · 다섯 명 · 칸마다 오른다', () => {
    let prev = makeLadderFoe('field', 1, null, 7, []);
    for (let stage = 2; stage <= 12; stage++) {
      const next = makeLadderFoe('field', stage, prev.power, 7, []);
      assert.equal(next.entries.length, LADDER_SIZE);
      assert.ok(Math.abs(next.power - (prev.power + LADDER_STEP)) <= 8, `${stage}단계 ${next.power} · 목표 ${prev.power + LADDER_STEP}`);
      prev = next;
    }
  });
});

describe('벌 — 출정 화면에 들어오면 두 갈래에 다섯 칸', () => {
  it('다섯 칸 · 단계 1~5 · 칸마다 +20 · 지명은 겹치지 않는다 · 판 · 군량은 그대로', () => {
    const p = city();
    assert.equal(ladderOf(p, 'field'), null);
    const o = openLadders(p, 5);
    for (const kind of ['field', 'siege'] as const) {
      const s = set(o, kind);
      assert.equal(s.stage, 1);
      assert.equal(s.foes.length, LADDER_SET);
      assert.ok(s.foes[0]!.entries.every((e) => officerById.get(e.officer)?.grade === 'D' && e.level === 1), '첫 칸은 D급 Lv1');
      for (let i = 1; i < LADDER_SET; i++) {
        assert.ok(Math.abs(s.foes[i]!.power - (s.foes[i - 1]!.power + LADDER_STEP)) <= 8, `${kind} ${i}칸`);
      }
      assert.equal(new Set(s.foes.map((f) => f.town)).size, LADDER_SET, '지명이 겹치지 않는다');
      assert.ok(s.foes.every((f) => (LADDER_TOWNS as readonly string[]).includes(f.town)));
      assert.ok(s.foes.every((f) => !f.beaten));
      assert.equal(s.foes.every((f) => f.policy !== undefined), kind === 'siege', '방침은 공성전 갈래에만');
    }
    assert.equal(o.aiBattle, p.aiBattle);
    assert.equal(o.grain, p.grain);
    assert.equal(openLadders(o, 6), o, '다 열려 있으면 같은 계정');
    const none = createProfile('빈성', 7);
    assert.equal(openLadders(none, 5), none, '공격대가 없으면 그대로');
  });

  it('지도에 보일 칸 — 빈자리만큼, 안 깬 칸 먼저, 벌의 순서대로', () => {
    const s = set(openLadders(city(), 5), 'field');
    assert.deepEqual(ladderShown(s, 5), [0, 1, 2, 3, 4]);
    assert.deepEqual(ladderShown(s, 2), [0, 1]);
    assert.deepEqual(ladderShown(s, 0), []);
    assert.deepEqual(ladderShown(null, 3), []);
    const hit = { ...s, foes: s.foes.map((f, i) => (i === 0 || i === 2 ? { ...f, beaten: true as const } : f)) };
    assert.deepEqual(ladderShown(hit, 5), [0, 1, 2, 3, 4], '다섯 자리면 격파한 칸도 제자리에');
    assert.deepEqual(ladderShown(hit, 2), [1, 3], '자리가 적으면 안 깬 칸이 먼저');
    assert.deepEqual(ladderShown(hit, 4), [0, 1, 3, 4]);
  });
});

describe('상대 찾기 — 공격대로, 상대는 그 칸에 굳힌 것', () => {
  it('고른 칸의 상대 · 명단은 공격대 · 군량 그대로 · 판에 칸의 단계', () => {
    const p = openLadders(city(), 5);
    const m = matched(p, 'field', 11, 3);
    const foe = set(p, 'field').foes[2]!;
    assert.deepEqual(m.aiBattle!.foe, { entries: foe.entries, power: foe.power });
    assert.deepEqual(m.aiBattle!.picks.map((x) => x.officer), ATTACK.map(([, id]) => id));
    assert.equal(m.aiBattle!.squadId, 'atk');
    assert.deepEqual(m.aiBattle!.ladder, { kind: 'field', stage: 3 });
    assert.equal(m.grain, p.grain);
  });

  it('안 연 갈래를 누르면 그 자리에서 벌을 연다', () => {
    const m = matched(city(), 'field');
    assert.equal(set(m, 'field').foes.length, LADDER_SET);
    assert.equal(ladderOf(m, 'siege'), null, '다른 갈래는 따로 연다');
  });

  it('★ 다시 찾아도 · 전투력이 바뀌어도 같은 상대 — 판의 시드만 새로', () => {
    const a = matched(city(), 'field', 11);
    const grown = structuredClone(a);
    const inst = grown.roster[O('gwan-u')]!;
    grown.roster[O('gwan-u')] = { ...inst, level: 5, growth: [...inst.growth, ...Array.from({ length: 4 }, () => inst.growth[0] ?? { stat: 'at', tactics: [] })] } as typeof inst;
    const b = matched(grown, 'field', 99);
    assert.deepEqual(b.aiBattle!.foe, a.aiBattle!.foe);
    assert.equal(b.aiBattle!.seed, 99);
  });

  it('공격대가 없으면 · 싸우는 중이면 · 없는 칸 · 깬 칸은 못 찾는다', () => {
    const none = createProfile('빈성', 7);
    const r = matchLadder(none, 'field', 1, 1);
    assert.equal(r.ok ? 'ok' : r.code, 'ladder.noSquad');
    const busy = matchLadder(fighting(city(), 'field'), 'siege', 1, 2);
    assert.equal(busy.ok ? 'ok' : busy.code, 'ai.inProgress');
    const p = openLadders(city(), 5);
    const gone = matchLadder(p, 'field', 9, 2);
    assert.equal(gone.ok ? 'ok' : gone.code, 'ladder.gone');
    const s = set(p, 'field');
    const hit = { ...p, ladder: { ...p.ladder, field: { ...s, foes: s.foes.map((f, i) => (i === 1 ? { ...f, beaten: true as const } : f)) } } };
    const beaten = matchLadder(hit, 'field', 2, 2);
    assert.equal(beaten.ok ? 'ok' : beaten.code, 'ladder.beaten');
  });

  it('공성전 갈래 — 상대에 기본 방침이 실리고 판은 성채 판이다', () => {
    const f = fighting(city(), 'siege');
    const foe = set(f, 'siege').foes[0]!;
    assert.ok(foe.policy, '방침');
    assert.deepEqual(f.aiBattle!.ladder!.policy, foe.policy);
    const st = aiBattleState(f.aiBattle!);
    assert.ok(st.ok);
    assert.equal(st.ok && st.state.scenario, 'siege');
    const field = aiBattleState(fighting(city(), 'field').aiBattle!);
    assert.ok(field.ok && field.state.scenario !== 'siege');
  });
});

describe('정산 — 지면 그대로, 이기면 격파, 다섯을 다 깨면 다음 벌', () => {
  it('지면 벌 그대로 · 참가비 = 인원수 · 전적엔 안 센다', () => {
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

  it('★ 이기면 그 칸만 격파 · 나머지 · 단계는 그대로 · 누적 승리 +1 · 전적엔 안 센다', () => {
    const { f, intents } = wonGame(city(), 'field');
    const r = settleAiBattleIntents(f, intents, T0 + 60_000);
    assert.ok(r.ok, r.ok ? '' : r.reason);
    if (!r.ok) return;
    const after = set(r.profile, 'field');
    const was = set(f, 'field');
    assert.equal(after.stage, 1);
    assert.equal(after.foes[0]!.beaten, true);
    assert.deepEqual(after.foes.slice(1), was.foes.slice(1));
    assert.deepEqual({ ...after.foes[0]!, beaten: undefined }, { ...was.foes[0]!, beaten: undefined });
    assert.equal(battleWinsOf(r.profile), battleWinsOf(f) + 1);
    assert.equal(r.profile.matches.length, 0);
    assert.equal(Object.values(r.profile.record).reduce((n, t) => n + t.wins, 0), 0);
  });

  it('★ 다섯을 다 깨면 다음 벌 — 단계 6부터 · 마지막 칸 + 20 · 격파 없음', () => {
    const f = fighting(city(), 'field', 11, 5);
    const s = set(f, 'field');
    const four = { ...f, ladder: { ...f.ladder, field: { ...s, foes: s.foes.map((x, i) => (i < 4 ? { ...x, beaten: true as const } : x)) } } };
    const up = advanceLadder(four, f.aiBattle!);
    const next = set(up, 'field');
    assert.equal(next.stage, 1 + LADDER_SET);
    assert.equal(next.foes.length, LADDER_SET);
    assert.ok(next.foes.every((x) => !x.beaten));
    assert.ok(Math.abs(next.foes[0]!.power - (s.foes[4]!.power + LADDER_STEP)) <= 8, `${next.foes[0]!.power} · 앞 ${s.foes[4]!.power}`);
    // 넷만 깼으면 그 칸만 격파
    const one = advanceLadder(f, f.aiBattle!);
    assert.equal(set(one, 'field').stage, 1);
    assert.deepEqual(set(one, 'field').foes.map((x) => Boolean(x.beaten)), [false, false, false, false, true]);
  });

  it('판을 고른 칸이 이미 깼거나 벌에서 사라졌으면 그대로 · AI 상대가 아닌 판은 그대로', () => {
    const f = fighting(city(), 'field');
    const ai = f.aiBattle!;
    const once = advanceLadder(f, ai);
    assert.equal(advanceLadder(once, ai), once, '두 번 깨지 않는다');
    const moved = { ...f, ladder: { field: { ...set(f, 'field'), stage: 6 } } };
    assert.equal(advanceLadder(moved, ai), moved);
    const { ladder: _l, ...plain } = ai;
    assert.equal(advanceLadder(f, plain), f);
  });
});

describe('저장 — 되접기를 지나도 남고, 클라이언트가 못 고친다', () => {
  it('migrateProfile(JSON 왕복) 뒤에도 벌 · 격파 · 판의 갈래가 남는다', () => {
    const f = advanceLadder(fighting(city(), 'siege', 11, 2), fighting(city(), 'siege', 11, 2).aiBattle!);
    assert.equal(set(f, 'siege').foes[1]!.beaten, true);
    const back = migrateProfile(JSON.parse(JSON.stringify(f)))!;
    assert.deepEqual(back.ladder, f.ladder);
    assert.deepEqual(back.aiBattle!.ladder, f.aiBattle!.ladder);
  });

  it('옛 꼴(한 칸 `{stage, foe}`)은 벌의 첫 칸으로 접히고, 열면 다섯으로 채운다 — 앞 칸 + 20', () => {
    const old = makeLadderFoe('field', 4, 700, 3, []);
    const { town: _t, ...bare } = old;
    const p = city();
    const back = migrateProfile(JSON.parse(JSON.stringify({ ...p, ladder: { field: { stage: 4, foe: bare } } })))!;
    const s = set(back, 'field');
    assert.equal(s.stage, 4);
    assert.equal(s.foes.length, 1);
    assert.deepEqual(s.foes[0]!.entries, old.entries);
    assert.ok((LADDER_TOWNS as readonly string[]).includes(s.foes[0]!.town));
    const o = set(openLadders(back, 9), 'field');
    assert.equal(o.foes.length, LADDER_SET);
    assert.deepEqual(o.foes[0], s.foes[0]);
    assert.ok(Math.abs(o.foes[1]!.power - (old.power + LADDER_STEP)) <= 8);
    assert.equal(new Set(o.foes.map((f) => f.town)).size, LADDER_SET);
  });

  it('PUT으로 올린 벌 · 격파는 서버 값으로 되쓴다', () => {
    const server = matched(city(), 'field');
    const weak: RosterEntry[] = [];
    const forged = { ...server, ladder: { field: { stage: 40, foes: [{ town: 'ye', entries: weak, power: 0, beaten: true as const }] } } };
    assert.deepEqual(guardServerOwned(forged, server).ladder, server.ladder);
  });

  it('상대 만들기는 순수 — 같은 입력이면 같은 상대', () => {
    assert.deepEqual(makeLadderFoe('siege', 3, 900, 5, []), makeLadderFoe('siege', 3, 900, 5, []));
    assert.deepEqual(openLadders(city(), 5).ladder, openLadders(city(), 5).ladder);
  });
});
