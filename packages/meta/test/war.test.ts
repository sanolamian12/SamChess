/**
 * 선전포고 = 야전 (2026-10-28, `war.ts` · GDD §8.8 단계 4 · 2026-12-01 부대 통합 4단계 ③). 시계는 가짜 시계다.
 *
 * 여기서 고정하는 것.
 *  - **건 쪽의 기다림은 건 순간부터 2분** — 전해지기 전이든 뒤든. 수락 뒤 입장은 수락 시각부터
 *  - **걸 수 있는가의 순서** — 미접속 → 전투 중 → 상대 공격대 없음 → 내가 건 것 → 상대가 받은 것 → 쿨다운 → 출전 조건. 도시 레벨은 안 본다
 *  - **쿨다운은 그 상대에게 건 마지막 선전포고가 끝난 뒤 5분** — 판이 선 것도
 *  - **야전 목록** — 전투력이 가까운 다섯, 쿨다운 중인 사람은 흐리게(빼지 않는다), 공격대가 없는 사람은 뺀다
 *  - **보여 주는 부대와 싸우는 부대가 같다**
 *  - 값들의 관계(`WAR_INVARIANTS`)
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  FIELD_LIST_LIMIT, SORTIE_TUTORIALS, WAR_ANSWER_MS, WAR_COOLDOWN_MS, WAR_INVARIANTS, WAR_JOIN_MS,
  attackSquadOf, createProfile, declareGate, fieldTargets, isWarOpen, viewWar, warAttackView, warCooldownSec, warEndedAt, warEnlist,
  warAnswerGate, warReadyGate, warRemainingMs, warSquadView, warStatusAt,
} from '../src/index.ts';
import type { DeclareFacts, FieldCandidate, PlayerProfile, WarRecord } from '../src/index.ts';
import { withGarrisons } from './fixtures.ts';

const T0 = Date.UTC(2026, 9, 28, 3, 0, 0);

function city(level = 2, grain = 40, name = '야전성', size = 3): PlayerProfile {
  return withGarrisons({ ...createProfile(name, 9), cityLevel: level, grain, grainAt: T0, tutorial: { done: [...SORTIE_TUTORIALS] } },
    { attack: size });
}

function record(over: Partial<WarRecord> = {}): WarRecord {
  const sq = { squadId: 'atk', squadName: '가', power: 500, entries: [] };
  return {
    id: 'w1',
    attacker: { uid: 'A', cityName: '가', cityLevel: 2 }, defender: { uid: 'D', cityName: '나', cityLevel: 2 },
    attackerSquad: sq, defenderSquad: null, status: 'sent',
    createdAt: T0, deliveredAt: null, acceptedAt: null, endedAt: null, ...over,
  };
}

describe('걸음과 만료', () => {
  it('★ 건 쪽의 기다림은 건 순간부터 2분 — 전해지기 전이든 뒤든', () => {
    const w = record();
    assert.equal(warStatusAt(w, T0 + WAR_ANSWER_MS - 1), 'sent');
    assert.equal(warStatusAt(w, T0 + WAR_ANSWER_MS), 'expired');
    assert.equal(warEndedAt(w, T0 + WAR_ANSWER_MS + 9_000), T0 + WAR_ANSWER_MS);
    const shown = record({ status: 'delivered', deliveredAt: T0 + 100_000 });
    assert.equal(warRemainingMs(shown, T0 + 100_000), WAR_ANSWER_MS - 100_000, '늦게 떴으면 남은 시간도 그만큼 적다');
    assert.equal(warStatusAt(shown, T0 + WAR_ANSWER_MS), 'expired');
  });

  it('수락 뒤 입장은 수락 시각부터 잰다', () => {
    const a = record({ status: 'accepted', deliveredAt: T0, acceptedAt: T0 + 110_000 });
    assert.equal(warStatusAt(a, T0 + WAR_ANSWER_MS + 5_000), 'accepted', '2분이 지나도 수락했으면 입장을 기다린다');
    assert.equal(warStatusAt(a, T0 + 110_000 + WAR_JOIN_MS), 'expired');
  });

  it('끝난 걸음은 시간이 지나도 그대로 · 열린 걸음은 셋', () => {
    for (const s of ['started', 'declined', 'cancelled'] as const) {
      assert.equal(warStatusAt(record({ status: s, endedAt: T0 }), T0 + 10 * WAR_COOLDOWN_MS), s);
      assert.equal(warRemainingMs(record({ status: s, endedAt: T0 }), T0), null);
    }
    assert.deepEqual(['sent', 'delivered', 'accepted', 'started', 'declined', 'cancelled', 'expired'].filter((s) => isWarOpen(s as never)),
      ['sent', 'delivered', 'accepted']);
  });

  it('보는 사람에 따라 역할만 다르다', () => {
    const w = record({ status: 'delivered', deliveredAt: T0 });
    assert.equal(viewWar(w, 'A', T0).role, 'attacker');
    assert.equal(viewWar(w, 'D', T0).role, 'defender');
    assert.equal(viewWar(w, 'D', T0 + WAR_ANSWER_MS).status, 'expired');
  });

  it('값들의 관계', () => {
    for (const [what, ok] of WAR_INVARIANTS) assert.ok(ok, what);
  });
});

describe('쿨다운 — 그 상대에게 건 마지막 선전포고가 끝난 뒤 5분', () => {
  it('거절 · 판이 선 것 · 시간 초과 모두 끝난 시각부터', () => {
    assert.equal(warCooldownSec(null, T0), null);
    assert.equal(warCooldownSec(record({ status: 'declined', endedAt: T0 }), T0 + 60_000), 240);
    assert.equal(warCooldownSec(record({ status: 'started', endedAt: T0 }), T0 + 60_000), 240, '판이 선 것도 센다');
    assert.equal(warCooldownSec(record(), T0 + WAR_ANSWER_MS + 60_000), 240, '시간 초과는 2분이 끝난 순간부터');
    assert.equal(warCooldownSec(record({ status: 'declined', endedAt: T0 }), T0 + WAR_COOLDOWN_MS), null);
    assert.equal(warCooldownSec(record(), T0 + 1_000), null, '아직 열린 것은 여기서 안 센다(war.pending이 막는다)');
  });
});

describe('걸 수 있는가', () => {
  const facts = (over: Partial<DeclareFacts> = {}): DeclareFacts => ({
    attacker: city(), size: 3, defenderOnline: true, defenderBusy: false, defenderHasSquad: true, defenderReady: true,
    attackerOpen: false, defenderOpen: false, cooldownSec: null, ...over,
  });
  const code = (f: DeclareFacts): string | undefined => { const r = declareGate(f); return r.ok ? undefined : r.code; };

  it('다 갖추면 건다 — 도시 레벨은 안 본다', () => {
    assert.equal(declareGate(facts()).ok, true);
    assert.equal(declareGate(facts({ attacker: city(9) })).ok, true);
  });

  it('막는 것마다 제 코드 — 앞의 것이 먼저다', () => {
    assert.equal(code(facts({ defenderOnline: false, defenderBusy: true })), 'war.offline');
    assert.equal(code(facts({ defenderBusy: true, defenderHasSquad: false })), 'war.busy');
    assert.equal(code(facts({ defenderHasSquad: false, attackerOpen: true })), 'war.noFoeSquad');
    assert.equal(code(facts({ defenderReady: false, attackerOpen: true })), 'war.foeUnready');
    assert.equal(code(facts({ attackerOpen: true, defenderOpen: true })), 'war.pending');
    assert.equal(code(facts({ defenderOpen: true, cooldownSec: 9 })), 'war.engaged');
    const r = declareGate(facts({ cooldownSec: 240 }));
    assert.equal(!r.ok && r.code, 'war.cooldown');
    assert.equal(!r.ok && r.params?.['sec'], 240);
    assert.equal(code(facts({ attacker: city(2, 1) })), 'war.noGrain');
    // 참가비는 거는 부대의 인원 — 군량 4면 4명은 되고 5명은 안 된다
    assert.equal(declareGate(facts({ attacker: city(2, 4), size: 4 })).ok, true);
    assert.equal(code(facts({ attacker: city(2, 4), size: 5 })), 'war.noGrain');
  });

  it('튜토리얼을 안 끝냈으면 출전 조건의 코드', () => {
    const p = { ...city(), tutorial: { done: [] } };
    assert.equal(code(facts({ attacker: p })), 'tutorial.required');
    assert.equal(warReadyGate(p, 3).ok, false);
  });
});

describe('응전할 수 있는가 — 출정 목록 · 선전포고 · 응전이 함께 본다 (2026-12-08 기획자)', () => {
  const raid = (status: 'pending' | 'fighting') => ({ day: '2026-12-08', bandits: 3, spawnedAt: T0, grainAtSpawn: 40, status });
  it('★ 도적떼가 출몰만 했으면 응전할 수 있다 — 출정의 문은 막는다', () => {
    const p = { ...city(), raid: raid('pending') };
    assert.equal(warAnswerGate(p, 3).ok, true);
    assert.equal(warReadyGate(p, 3).ok, false, '출정(선전포고를 거는 쪽)은 여전히 막힌다');
  });
  it('도적떼와 싸우는 중 · 군량 부족 · 튜토리얼 전이면 못 한다', () => {
    const r = warAnswerGate({ ...city(), raid: raid('fighting') }, 3);
    assert.equal(!r.ok && r.code, 'raid.fighting');
    const g = warAnswerGate(city(2, 2), 3);
    assert.equal(!g.ok && g.code, 'war.noGrain');
    const t = warAnswerGate({ ...city(), tutorial: { done: [] } }, 3);
    assert.equal(!t.ok && t.code, 'tutorial.required');
  });
});

describe('야전 목록 — 전투력이 가까운 다섯', () => {
  const cand = (uid: string, size: number, over: Partial<FieldCandidate> = {}): FieldCandidate =>
    ({ uid, profile: city(2, 40, `도시${uid}`, size), lastWar: null, ...over });

  it('★ 가까운 차례 · 다섯까지 · 줄의 값(인원 · 전투력 · 야전 전적 · King)', () => {
    const cands = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((u, i) => cand(u, 3 + (i % 3)));
    const powers = new Map(cands.map((c) => [c.uid, warAttackView(c.profile)!.power]));
    const me = powers.get('d')!;
    const rows = fieldTargets(me, cands, T0);
    assert.equal(rows.length, FIELD_LIST_LIMIT);
    const dist = rows.map((r) => Math.abs(r.power - me));
    assert.deepEqual(dist, [...dist].sort((x, y) => x - y), '가까운 차례');
    const all = [...powers.values()].map((p) => Math.abs(p - me)).sort((x, y) => x - y);
    assert.deepEqual(dist, all.slice(0, FIELD_LIST_LIMIT), '가장 가까운 다섯');
    const d = rows.find((r) => r.uid === 'd')!;
    const squad = attackSquadOf(cands[3]!.profile)!;
    assert.equal(d.size, squad.picks.length);
    assert.equal(d.king, squad.picks.find((p) => p.piece === 'King')!.officer);
    assert.equal(d.cityName, '도시d');
    assert.deepEqual([d.plays, d.wins, d.cooldownSec], [0, 0, null]);
  });

  it('야전 전적은 field 칸 · 쿨다운 중인 사람은 빼지 않고 남은 초를 싣는다 · 공격대 없는 사람은 뺀다', () => {
    const won = cand('w', 3);
    won.profile = { ...won.profile, record: { field: { plays: 10, wins: 7, draws: 0, losses: 3, kills: 0, points: 0 } } };
    const cool = cand('c', 3, { lastWar: record({ status: 'declined', endedAt: T0 - 60_000 }) });
    const none = cand('n', 3);
    none.profile = { ...none.profile, squads: none.profile.squads.filter((s) => s.id !== 'atk') };
    const rows = fieldTargets(500, [won, cool, none], T0);
    assert.deepEqual(rows.map((r) => r.uid).sort(), ['c', 'w']);
    assert.deepEqual([rows.find((r) => r.uid === 'w')!.plays, rows.find((r) => r.uid === 'w')!.wins], [10, 7]);
    assert.equal(rows.find((r) => r.uid === 'c')!.cooldownSec, 240);
  });
});

describe('부대', () => {
  it('보여 주는 부대와 판에 서는 명단이 같은 부대에서 나온다', () => {
    const p = city();
    const squad = attackSquadOf(p)!;
    const view = warSquadView(p, squad.id)!;
    assert.equal(view.squadName, p.cityName, '남에게 보이는 부대 이름은 도시 이름이다(2026-11-14)');
    assert.equal(view.entries.length, 3);
    const enlist = warEnlist(p, squad.id, 'P2', T0)!;
    assert.deepEqual(enlist.entries.map((e) => e.officer), view.entries.map((e) => e.officer));
    assert.equal(enlist.power, view.power);
  });

  it('덜 찬 부대 · 없는 부대는 null', () => {
    const p = city();
    const squad = attackSquadOf(p)!;
    const two = { ...p, squads: p.squads.map((s) => (s.id === squad.id ? { ...s, picks: s.picks.slice(0, 2) } : s)) };
    assert.equal(warSquadView(two, squad.id), null);
    assert.equal(warEnlist(two, squad.id, 'P2', T0), null);
    assert.equal(warEnlist(p, 'nope', 'P1', T0), null);
    assert.equal(warAttackView(two), null, '공격대가 덜 찼으면 야전에 설 부대가 없다');
  });
});
