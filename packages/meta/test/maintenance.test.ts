/**
 * 점검 — 30분 전 새 판 막기 · 끊긴 판은 무효 + 환불 (2026-12-18 기획자, `maintenance.ts`). 시계는 전부 가짜 시계다 —
 * 판 가운데에 점검을 끼워 넣고, 끼우지 않았을 때와 결과가 **다른지**를 본다(그대로면 아무것도 확인하지 않는 것이다).
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { OfficerId, PieceType } from '@samchess/rules';
import {
  AI_ABANDON_MS, CRASH_GAP_MS, MAINTENANCE_LEAD_MS, MAINTENANCE_NOTICE_MS, RAID_ABANDON_MS, RAID_RESPONSE_MS, SORTIE_TUTORIALS,
  createProfile, crashGap, cutAt, grainCost, initialBuildings, maintenanceBlocking, maintenanceGate, maintenancePhase, matchAiBattle,
  migrateProfile, newInstance, nextMaintenance, setGuards, startAiBattle, startRaid, syncAiBattle, syncAllowed, syncRaid,
} from '../src/index.ts';
import type { Outage, PlayerProfile, RosterPick } from '../src/index.ts';
import { withGarrisons } from './fixtures.ts';

const T0 = Date.UTC(2026, 11, 18, 3, 0, 0);
const MIN = 60_000;
const O = (id: string): OfficerId => id as OfficerId;
const P = (piece: PieceType, officer: string): RosterPick => ({ piece, officer: O(officer) });
const PICKS = [P('King', 'yu-bi'), P('Knight', 'gwan-u'), P('Pawn', 'jang-bi')];
const ITEM = 'chil-seong-bo-do';

/** 점검 하나 — 시작 · 끝 */
const maint = (startAt: number, endAt = startAt + 60 * MIN): Outage => ({ kind: 'maintenance', startAt, endAt });

function aiCity(): PlayerProfile {
  const base = createProfile('점검성', 7);
  const roster = { ...base.roster };
  for (const id of ['yu-bi', 'gwan-u', 'jang-bi']) roster[O(id)] = newInstance(O(id));
  return withGarrisons({
    // 군량은 창고 상한 밑 — 환불은 상한을 넘기지 않는다(`refundGrain`, 판에 안 나갔어도 상한에 막혔을 양이다)
    ...base, roster, grain: 10, grainAt: T0, tutorial: { done: [...SORTIE_TUTORIALS] },
    // 관우가 시장 아이템 하나를 들고 나간다 — 무효면 돌아와야 한다
    marketOwned: { [ITEM]: 1 }, marketCarry: { [O('gwan-u')]: ITEM },
  });
}

function aiFighting(): PlayerProfile {
  const m = matchAiBattle(aiCity(), PICKS, null, 4242);
  assert.ok(m.ok);
  const r = startAiBattle(m.ok ? m.profile : aiCity(), T0);
  assert.ok(r.ok, r.ok ? '' : r.reason);
  return r.ok ? r.profile : aiCity();
}

describe('새 판 막기 — 시작 30분 전부터 끝날 때까지', () => {
  const o = maint(T0 + 2 * 60 * MIN);
  it('30분 전 직전은 열리고, 30분 전부터 끝까지 막힌다', () => {
    assert.ok(maintenanceGate([o], o.startAt - MAINTENANCE_LEAD_MS - 1).ok);
    const at = maintenanceGate([o], o.startAt - MAINTENANCE_LEAD_MS);
    assert.equal(at.ok ? 'ok' : at.code, 'maintenance.soon');
    assert.deepEqual(at.ok ? null : at.params, { min: 30 });
    assert.equal(maintenanceBlocking([o], o.endAt - 1), o);
    assert.ok(maintenanceGate([o], o.endAt).ok, '끝나면 다시 열린다');
  });
  it('갑자기 멈춘 구간(crash)은 새 판을 막지 않는다 — 미리 알 수 없다', () => {
    const c: Outage = { kind: 'crash', startAt: T0, endAt: T0 + 10 * MIN };
    assert.ok(maintenanceGate([c], T0 + MIN).ok);
    assert.equal(nextMaintenance([c], T0), null);
  });
  it('화면의 걸음 — 3시간 전 알림 · 30분 전 막힘 · 점검 중 · 끝', () => {
    const { startAt, endAt } = o;
    assert.equal(maintenancePhase(startAt, endAt, startAt - MAINTENANCE_NOTICE_MS - 1), 'none');
    assert.equal(maintenancePhase(startAt, endAt, startAt - MAINTENANCE_NOTICE_MS), 'notice');
    assert.equal(maintenancePhase(startAt, endAt, startAt - MAINTENANCE_LEAD_MS), 'soon');
    assert.equal(maintenancePhase(startAt, endAt, startAt), 'during');
    assert.equal(maintenancePhase(startAt, endAt, endAt), 'none');
  });
  it('끊는 시각 — 판의 시작과 정산 사이에 끼고 이미 지났을 때만', () => {
    const o2 = maint(T0 + 20 * MIN);
    assert.equal(cutAt([o2], T0, T0 + AI_ABANDON_MS, T0 + 19 * MIN), null, '아직 시작 전');
    assert.deepEqual(cutAt([o2], T0, T0 + AI_ABANDON_MS, T0 + 20 * MIN), { at: o2.startAt, kind: 'maintenance' });
    assert.equal(cutAt([o2], T0 + 20 * MIN, T0 + 80 * MIN, T0 + 99 * MIN), null, '판보다 먼저 · 같은 시각이면 끊지 않는다');
    assert.equal(cutAt([o2], T0 - 60 * MIN, T0 + 20 * MIN, T0 + 99 * MIN), null, '정산과 같은 시각이면 정산이 먼저');
    const o3 = maint(T0 + 40 * MIN);
    assert.equal(cutAt([o3], T0, T0 + 60 * MIN, T0 + 99 * MIN, true)?.at, o3.startAt - MAINTENANCE_LEAD_MS, '기다리는 도적떼는 30분 전에');
  });
});

describe('★ 끊긴 AI 대전 — 패배가 아니라 무효 + 환불', () => {
  it('판 가운데에 점검이 끼면 무효 — 군량 · 아이템이 돌아오고 판은 voided', () => {
    const p = aiFighting();
    const before = aiCity();
    assert.equal(p.grain, before.grain - grainCost(PICKS.length), '시작할 때 참가비를 냈다');
    assert.equal(p.marketOwned?.[ITEM] ?? 0, 0, '아이템이 판에 나갔다');
    const o = maint(T0 + 20 * MIN);
    const after = syncAiBattle(p, T0 + 3 * AI_ABANDON_MS, [o]);
    assert.equal(after.aiBattle!.status, 'voided');
    assert.equal(after.aiBattle!.settledAt, o.startAt, '끊는 시각은 점검 시작');
    assert.equal(after.grain, before.grain, '참가비가 돌아왔다');
    assert.equal(after.marketOwned?.[ITEM], 1, '아이템이 돌아왔다');
    assert.equal(after.marketInPlay, undefined);
    assert.deepEqual(after.record, p.record, '전적은 그대로');
    assert.equal(after.matches.length, p.matches.length);
    assert.equal(syncAiBattle(after, T0 + 4 * AI_ABANDON_MS, [o]), after, '한 번만');
  });
  it('점검이 없으면 같은 시각에 패배로 정산된다 — 위 검사가 실제로 다른 길을 탄다', () => {
    const p = aiFighting();
    const after = syncAiBattle(p, T0 + 3 * AI_ABANDON_MS, []);
    assert.equal(after.aiBattle!.status, 'abandoned');
    assert.equal(after.marketOwned?.[ITEM] ?? 0, 0, '패배는 아이템을 쓴 것으로');
  });
  it('60분 방치가 먼저면 점검은 상관없다 · 점검이 아직 안 왔으면 그대로', () => {
    const p = aiFighting();
    const late = maint(T0 + AI_ABANDON_MS + MIN);
    assert.equal(syncAiBattle(p, T0 + 3 * AI_ABANDON_MS, [late]).aiBattle!.status, 'abandoned');
    const ahead = maint(T0 + 30 * MIN);
    assert.equal(syncAiBattle(p, T0 + 29 * MIN, [ahead]), p, '아직 점검 전 — 판은 그대로 돈다');
  });
  it('장부 — 읽는 순간의 정산으로 군량 · 아이템이 늘어도 된다', () => {
    const p = aiFighting();
    const ok = syncAllowed(p, syncAiBattle(p, T0 + 3 * AI_ABANDON_MS, [maint(T0 + 20 * MIN)]));
    assert.ok(ok.has('grain') && ok.has('market'));
  });
  it('되접기(JSON 왕복)를 지나도 voided가 남는다', () => {
    const v = syncAiBattle(aiFighting(), T0 + 3 * AI_ABANDON_MS, [maint(T0 + 20 * MIN)]);
    assert.equal(migrateProfile(JSON.parse(JSON.stringify(v)))!.aiBattle?.status, 'voided');
  });
});

describe('★ 도적떼 — 점검에 걸리면 약탈 없이 물러간다', () => {
  const OWNED = ['yu-bi', 'gwan-u', 'jang-bi'];
  function farmCity(over: Partial<PlayerProfile> = {}): PlayerProfile {
    const base = createProfile('농지성', 7);
    const roster = { ...base.roster };
    for (const id of OWNED) roster[O(id)] = newInstance(O(id));
    return { ...base, roster, grain: 40, grainAt: T0, buildings: { ...initialBuildings(), barracks: 5, farm: 3 }, ...over };
  }
  const spawned = (over: Partial<PlayerProfile> = {}): PlayerProfile => syncRaid(farmCity(over), T0, { spawn: true });

  it('기다리던 도적떼 — 새 판을 막는 순간(30분 전)이 마감 안이면 그때 물러간다. 점검이 없으면 약탈', () => {
    const p = spawned();
    assert.equal(p.raid?.status, 'pending');
    const o = maint(T0 + 5 * MIN + MAINTENANCE_LEAD_MS);
    const gone = syncRaid(p, T0 + RAID_RESPONSE_MS + MIN, { spawn: false, outages: [o] });
    assert.equal(gone.raid!.status, 'withdrawn');
    assert.equal(gone.raid!.settledAt, T0 + 5 * MIN);
    assert.equal(gone.grain, p.grain, '약탈 없음');
    const looted = syncRaid(p, T0 + RAID_RESPONSE_MS + MIN, { spawn: false, outages: [] });
    assert.equal(looted.raid!.status, 'surrendered');
    assert.ok(looted.grain < p.grain, '점검이 없으면 약탈당한다 — 위 검사가 다른 길을 탄다');
  });

  it('싸우던 판 — 점검 시작에 끊기고, 친 철조망을 돌려준다', () => {
    const p = startRaid(setGuards(spawned({ raidWire: 1 }), [P('King', 'yu-bi')]), T0 + MIN, 5, true);
    assert.equal(p.raidWire, 0);
    const o = maint(T0 + 30 * MIN);
    const gone = syncRaid(p, T0 + MIN + RAID_ABANDON_MS, { spawn: false, outages: [o] });
    assert.equal(gone.raid!.status, 'withdrawn');
    assert.equal(gone.raid!.settledAt, o.startAt);
    assert.equal(gone.raidWire, 1, '철조망이 돌아왔다');
    assert.equal(gone.grain, p.grain, '약탈 없음');
    assert.ok(syncAllowed(p, gone).has('wire'), '장부가 철조망이 느는 것을 받는다');
    assert.equal(migrateProfile(JSON.parse(JSON.stringify(gone)))!.raid?.status, 'withdrawn', '되접기를 지나도 남는다');
  });

  it('30분 전부터 끝날 때까지는 새로 오지 않는다 — 끝나면 그날 온다', () => {
    const o = maint(T0 + 10 * MIN);
    const p = farmCity();
    assert.equal(syncRaid(p, T0, { spawn: true, outages: [o] }).raid?.status, undefined);
    assert.equal(syncRaid(p, o.endAt, { spawn: true, outages: [o] }).raid?.status, 'pending');
  });
});

describe('★ 갑자기 꺼진 서버 — 5분 넘게 꺼졌으면 점검과 같이 무효 + 환불 (2026-12-18 기획자)', () => {
  it('5분까지는 적지 않고, 넘으면 마지막 「살아 있음」부터 지금까지를 구간으로 적는다', () => {
    assert.equal(crashGap(T0, T0 + CRASH_GAP_MS, []), null, '짧은 끊김은 그대로 이어 둔다');
    assert.deepEqual(crashGap(T0, T0 + CRASH_GAP_MS + 1, []), { kind: 'crash', startAt: T0, endAt: T0 + CRASH_GAP_MS + 1 });
  });
  it('점검으로 내린 사이는 적지 않는다 — 점검 구간이 이미 다룬다', () => {
    const o = maint(T0 + 2 * MIN, T0 + 60 * MIN);
    assert.equal(crashGap(T0, T0 + 61 * MIN, [o]), null);
    const later = maint(T0 + 5 * 60 * MIN);
    assert.ok(crashGap(T0, T0 + 61 * MIN, [later]), '다른 때의 점검은 상관없다');
  });
  it('갑자기 꺼진 구간이 끊은 AI 대전은 무효 + 환불이고, 까닭이 「crash」로 남는다(되접기를 지나도)', () => {
    const p = aiFighting();
    const gap = crashGap(T0 + 10 * MIN, T0 + 20 * MIN, [])!;
    const after = syncAiBattle(p, T0 + 20 * MIN, [gap]);
    assert.equal(after.aiBattle!.status, 'voided');
    assert.equal(after.aiBattle!.cutBy, 'crash');
    assert.equal(after.aiBattle!.settledAt, T0 + 10 * MIN);
    assert.equal(after.grain, aiCity().grain);
    assert.equal(migrateProfile(JSON.parse(JSON.stringify(after)))!.aiBattle?.cutBy, 'crash');
    assert.equal(syncAiBattle(p, T0 + 3 * AI_ABANDON_MS, [maint(T0 + 20 * MIN)]).aiBattle!.cutBy, 'maintenance');
  });
  it('갑자기 꺼진 구간은 새 판을 막지 않고, 기다리던 도적떼는 꺼진 그 시각에 물러간다', () => {
    const gap = crashGap(T0 + 2 * MIN, T0 + 9 * MIN, [])!;
    assert.ok(maintenanceGate([gap], T0 + 3 * MIN).ok);
    const base = createProfile('농지성', 7);
    const roster = { ...base.roster };
    for (const id of ['yu-bi', 'gwan-u']) roster[O(id)] = newInstance(O(id));
    const p = syncRaid({ ...base, roster, grain: 40, grainAt: T0, buildings: { ...initialBuildings(), barracks: 5, farm: 3 } }, T0, { spawn: true });
    const gone = syncRaid(p, T0 + 9 * MIN, { spawn: false, outages: [gap] });
    assert.equal(gone.raid!.status, 'withdrawn');
    assert.equal(gone.raid!.cutBy, 'crash');
    assert.equal(gone.raid!.settledAt, T0 + 2 * MIN);
  });
});
