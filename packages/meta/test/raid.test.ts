/**
 * 도적떼 — 계정 쪽 규칙 회귀 (GDD §5.11). 시계는 전부 가짜 시계다.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { RAID_WIRE_ROW, createBattle } from '@samchess/rules';
import type { Intent, OfficerId, PieceType } from '@samchess/rules';
import {
  raidWinsOf,
  RAID_ABANDON_MS, RAID_LAST_CALL_MS, RAID_RESPONSE_MS, addSquad, appendRaidIntents, autoRaid, canAutoRaid, canStartRaid, createProfile, guardSlots,
  REWARD_TABLE, grantBattleRewards, guardsOf, guardsTakenBy, initialBuildings, migrateProfile, newInstance, officerDuty, raidActive,
  raidAbandonRemainingMs, raidAbandoned, raidBattleConfig, raidBlocksSortie, raidDay, raidIntentsOf, raidLastCall, raidLoot,
  raidAutoForecast, raidRemainingMs, resumeRaidState, setGuards, settleRaid, startRaid, startsWithRaidIntents, surrenderRaid, syncRaid,
  updateSquad, validateGuards, gameDay, grainPerHour, RAID_LOOT_HOURS, raidLootCap,
} from '../src/index.ts';
import type { PlayerProfile, RaidState, RosterPick } from '../src/index.ts';

/** 2026-09-21 03:00 UTC */
const T0 = Date.UTC(2026, 8, 21, 3, 0, 0);
const MIN = 60_000;
const DAY = 24 * 60 * MIN;

const O = (id: string): OfficerId => id as OfficerId;
const P = (piece: PieceType, officer: string): RosterPick => ({ piece, officer: O(officer) });
const OWNED = ['yu-bi', 'gwan-u', 'jang-bi', 'jo-un', 'jo-jo', 'jang-hap', 'jo-sik'];

/** 장수 일곱 · 군량 40 · 농지 Lv n. 이미 정산해 둔 계정이다 */
function city(farm: number, over: Partial<PlayerProfile> = {}): PlayerProfile {
  const base = createProfile('농지성', 7);
  const roster = { ...base.roster };
  for (const id of OWNED) roster[O(id)] = newInstance(O(id));
  return {
    ...base, roster, grain: 40, grainAt: T0,
    buildings: { ...initialBuildings(), barracks: 5, farm },
    ...over,
  };
}

const spawned = (farm: number, over: Partial<PlayerProfile> = {}): PlayerProfile =>
  syncRaid(city(farm, over), T0, { spawn: true });

describe('하루 — UTC 0시가 경계다 (2026-12-20 결정 23, 그전은 KST)', () => {
  it('23:59:59Z는 그날, 00:00Z는 다음 날 — 하루 함수는 `gameDay` 하나', () => {
    assert.equal(raidDay(Date.UTC(2026, 8, 20, 23, 59, 59)), '2026-09-20');
    assert.equal(raidDay(Date.UTC(2026, 8, 21, 0, 0, 0)), '2026-09-21');
    assert.equal(raidDay(Date.UTC(2026, 8, 20, 15, 0, 0)), '2026-09-20', '옛 KST 경계(15:00Z)는 이제 경계가 아니다');
    assert.equal(raidDay(T0), '2026-09-21');
    assert.equal(raidDay, gameDay);
  });
});

describe('출몰', () => {
  it('농지가 있으면 오늘 처음 들어올 때 농지 레벨만큼 온다 — 기준 군량은 그때의 값', () => {
    const p = spawned(3);
    assert.deepEqual(p.raid, { day: '2026-09-21', bandits: 3, spawnedAt: T0, grainAtSpawn: 40, rateAtSpawn: grainPerHour(p, T0), status: 'pending' });
    assert.equal(raidActive(p.raid), true);
  });

  it('농지가 없으면 오지 않는다', () => {
    const p = city(0);
    assert.equal(syncRaid(p, T0, { spawn: true }), p, '바뀐 것이 없으면 같은 객체');
  });

  it('출몰의 문이 아니면(spawn: false) 오지 않는다 — 정산만 한다', () => {
    const p = city(2);
    assert.equal(syncRaid(p, T0, { spawn: false }), p);
  });

  it('하루 한 번 — 끝난 뒤 같은 날 다시 들어와도 안 온다. 다음 날에는 다시 온다', () => {
    let p = surrenderRaid(spawned(2), T0 + MIN);
    assert.equal(p.raid!.status, 'surrendered');
    assert.equal(syncRaid(p, T0 + 5 * 60 * MIN, { spawn: true }), p);
    p = syncRaid(p, T0 + DAY, { spawn: true });
    assert.equal(p.raid!.status, 'pending');
    assert.equal(p.raid!.day, '2026-09-22');
  });

  it('살아 있는 도적떼가 있는 동안에는 새로 오지 않는다', () => {
    const p = spawned(2);
    assert.equal(syncRaid(p, T0 + 2 * MIN, { spawn: true }), p);
  });

  it('규모는 출몰 순간에 굳는다 — 10분 사이 농지를 올려도 도적 수는 그대로', () => {
    let p = spawned(2);
    p = { ...p, buildings: { ...p.buildings, farm: 5 } };
    assert.equal(p.raid!.bandits, 2);
    p = setGuards(p, [P('King', 'yu-bi')]);
    p = startRaid(p, T0 + MIN, 9);
    assert.equal(raidBattleConfig(p).rosters.P2.length, 2);
  });
});

describe('10분 — 그 안에 [지금 전투]가 없으면 자동 항복', () => {
  it('9분 59초까지는 기다린다. 10분에 출몰한 수 × 10%를 빼앗긴다', () => {
    const p = spawned(3);
    const before = syncRaid(p, T0 + RAID_RESPONSE_MS - 1, { spawn: true });
    assert.equal(before, p);
    const after = syncRaid(p, T0 + RAID_RESPONSE_MS, { spawn: true });
    assert.equal(after.raid!.status, 'surrendered');
    assert.equal(after.raid!.loot, 12);                  // 40 × 30% — 도적 수와 무관한 한 번의 비율(2026-10-15)
    assert.equal(after.grain, 28);
    assert.equal(after.raid!.settledAt, T0 + RAID_RESPONSE_MS, '정산 시각은 마감 — 늦게 들어와도 같다');
  });

  it('앱을 꺼 두었다가 다음 날 들어오면 — 어제 것을 항복으로 끝내고 오늘 것이 새로 온다', () => {
    const p = spawned(1);
    const next = syncRaid(p, T0 + DAY, { spawn: true });
    assert.equal(next.grain, 28);                        // 어제 몫 30% — 도적 하나여도 같다
    assert.equal(next.raid!.day, '2026-09-22');
    assert.equal(next.raid!.status, 'pending');
    assert.equal(next.raid!.grainAtSpawn, 28);
  });

  it('남은 시간 · 마지막 알림(남은 1분)', () => {
    const p = spawned(1);
    const r = p.raid!;
    assert.equal(raidRemainingMs(p, r, T0), RAID_RESPONSE_MS);
    assert.equal(raidRemainingMs(p, r, T0 + RAID_RESPONSE_MS + 5), 0);
    assert.equal(raidLastCall(p, r, T0 + RAID_RESPONSE_MS - RAID_LAST_CALL_MS - 1), false);
    assert.equal(raidLastCall(p, r, T0 + RAID_RESPONSE_MS - RAID_LAST_CALL_MS), true);
    assert.equal(raidLastCall(p, r, T0 + RAID_RESPONSE_MS), false);
  });
});

describe('약탈의 기준 — 출몰 순간의 군량', () => {
  const NO_COLLECTION = createProfile('약탈', 1);
  const r: RaidState = { day: '2026-09-21', bandits: 5, spawnedAt: T0, grainAtSpawn: 40, status: 'pending' };

  it('참가비로 써 버려도 가진 만큼은 빼앗긴다 — 써 버리기로 피할 수 없다', () => {
    assert.equal(raidLoot(NO_COLLECTION, r, 5, 5), 5);
  });

  it('그 사이 더 찬 군량은 안 잃는다', () => {
    assert.equal(raidLoot(NO_COLLECTION, r, 90, 5), 12);   // 40 × 30%
  });

  it('항복(출몰한 수)은 언제나 패배(살아 있는 수)보다 크거나 같다 — 지는 판을 끊을 이유가 없다', () => {
    for (let grain = 0; grain <= 100; grain += 7) {
      for (let alive = 0; alive <= 5; alive++) assert.ok(raidLoot(NO_COLLECTION, r, grain, 5) >= raidLoot(NO_COLLECTION, r, grain, alive));
    }
  });

  it('상한 — 출몰 순간 시간당 군량의 8시간치(결정 20 E). 녹봉이 끊겨 시간당 1이면 많아야 8', () => {
    assert.equal(RAID_LOOT_HOURS, 8);
    const big: RaidState = { ...r, grainAtSpawn: 200 };                 // 30%면 60
    assert.equal(raidLoot(NO_COLLECTION, big, 200, 5), 60, '요율이 안 굳은 옛 판은 상한이 없다');
    assert.equal(raidLootCap(big), null);
    const idle: RaidState = { ...big, rateAtSpawn: 1 };
    assert.equal(raidLootCap(idle), 8);
    assert.equal(raidLoot(NO_COLLECTION, idle, 200, 5), 8);
    assert.equal(raidLoot(NO_COLLECTION, idle, 200, 2), 3, '살아 남은 수만큼 — floor(8 × 2/5)');
    const farm: RaidState = { ...big, rateAtSpawn: 10 };                 // 80 > 60
    assert.equal(raidLoot(NO_COLLECTION, farm, 200, 5), 60, '상한보다 적으면 원래 공식 그대로');
    const odd: RaidState = { ...big, rateAtSpawn: 2.3 };                 // 18.4
    assert.equal(raidLoot(NO_COLLECTION, odd, 200, 5), 18);
  });

  it('출몰 순간의 요율을 굳힌다 — 그 뒤 녹봉이 끊겨도 상한은 그대로', () => {
    const p = spawned(5);
    assert.equal(p.raid!.rateAtSpawn, grainPerHour(p, T0));
    const lapsed = { ...p, joinedAt: T0 - 30 * DAY };                   // 개간기가 이미 끝난 계정
    assert.equal(grainPerHour(lapsed, T0), 1);
    assert.equal(raidLootCap(lapsed.raid!), Math.floor(p.raid!.rateAtSpawn! * 8));
  });
});

describe('파수꾼', () => {
  it('칸 = 농지 레벨', () => {
    assert.deepEqual([0, 1, 3, 5].map((lv) => guardSlots(city(lv))), [0, 1, 3, 5]);
  });

  it('Lv1은 King 하나. 다 채우지 않아도 된다 · 비우는 것은 언제나 된다', () => {
    assert.equal(validateGuards(city(1), [P('King', 'yu-bi')]).ok, true);
    assert.equal(validateGuards(city(1), [P('Rock', 'yu-bi')]).ok, false);
    assert.equal(validateGuards(city(5), [P('King', 'yu-bi'), P('Rock', 'gwan-u')]).ok, true);
    assert.equal(validateGuards(city(0), []).ok, true);
  });

  it('거절하는 까닭마다 이유 코드가 있다', () => {
    const code = (p: PlayerProfile, picks: RosterPick[]) => {
      const r = validateGuards(p, picks);
      return r.ok ? 'ok' : r.code;
    };
    assert.equal(code(city(0), [P('King', 'yu-bi')]), 'raid.noFarm');
    assert.equal(code(city(1), [P('King', 'yu-bi'), P('Rock', 'gwan-u')]), 'raid.tooMany');
    assert.equal(code(city(3), [P('Rock', 'gwan-u')]), 'raid.needKing');
    assert.equal(code(city(3), [P('King', 'yu-bi'), P('King', 'gwan-u')]), 'raid.dupPiece');
    assert.equal(code(city(3), [P('King', 'yu-bi'), P('Rock', 'yu-bi')]), 'raid.dupOfficer');
    assert.equal(code(city(3), [P('King', 'yu-bi'), P('Rock', 'yeo-po')]), 'raid.notOwned');
  });

  it('부대에 편성된 장수를 파수꾼으로 세우면 부대에서 빠진다 (2026-11-30 부대 통합 — 그전에는 막았다)', () => {
    const { profile } = addSquad(city(3), {
      role: 'attack', picks: [P('King', 'gwan-u'), P('Rock', 'jang-bi'), P('Pawn', 'jo-un')],
    });
    assert.equal(validateGuards(profile, [P('King', 'gwan-u')]).ok, true, '검증은 막지 않는다 — 저장이 빼 온다');
    assert.equal(officerDuty(profile, O('gwan-u')), 'attack');
    assert.equal(officerDuty(profile, O('yu-bi')), null);
    const p = setGuards(profile, [P('King', 'gwan-u')]);
    assert.equal(officerDuty(p, O('gwan-u')), 'guard');
    assert.deepEqual(p.squads[0]!.picks, [P('Rock', 'jang-bi'), P('Pawn', 'jo-un')], '부대는 덜 찬 부대로 남는다');
  });

  it('병영이 파수꾼을 부대에 넣으면 농지에서 빠진다', () => {
    let p = setGuards(city(3), [P('King', 'yu-bi'), P('Rock', 'gwan-u')]);
    assert.equal(officerDuty(p, O('gwan-u')), 'guard');
    const picks = [P('King', 'gwan-u'), P('Rock', 'jang-bi'), P('Pawn', 'jo-un')];
    assert.deepEqual(guardsTakenBy(p, picks), [O('gwan-u')], '화면이 확인창을 띄울 근거');
    const made = addSquad(p, { role: 'attack', picks });
    p = made.profile;
    // **저장된 칸**을 본다 — `guardsOf()`는 부대 장수를 어차피 걸러 내서, 빼 가지 않아도
    // 같은 값이 나온다(그래서 한동안 이 검사는 아무것도 확인하지 않았다)
    assert.deepEqual(p.farmGuards, [P('King', 'yu-bi')]);
    assert.equal(officerDuty(p, O('gwan-u')), 'attack');

    // 고칠 때도 같다
    p = setGuards(p, [P('King', 'yu-bi'), P('Queen', 'jo-jo')]);
    p = updateSquad(p, made.squad.id, { picks: [P('King', 'gwan-u'), P('Rock', 'jang-bi'), P('Pawn', 'jo-jo')] });
    assert.deepEqual(p.farmGuards, [P('King', 'yu-bi')]);
  });

  it('읽는 자리는 거른다 — 칸을 넘친 것 · 부대에 든 것 · 없는 장수', () => {
    const { profile } = addSquad(city(2), {
      role: 'attack', picks: [P('King', 'gwan-u'), P('Rock', 'jang-bi'), P('Pawn', 'jo-un')],
    });
    // 저장된 칸을 손으로 어긋나게 둔다(옛 데이터·농지 밖에서 바뀐 것)
    const p: PlayerProfile = {
      ...profile,
      farmGuards: [P('Rock', 'gwan-u'), P('King', 'yu-bi'), P('Queen', 'yeo-po'), P('Bishop', 'jo-jo'), P('Knight', 'jang-hap')],
    };
    assert.deepEqual(guardsOf(p), [P('King', 'yu-bi'), P('Bishop', 'jo-jo')]);
  });
});

describe('출정이 막힌다', () => {
  it('도적떼가 살아 있는 동안만', () => {
    assert.equal(raidBlocksSortie(city(2)).ok, true);
    let p = spawned(2);
    const blocked = raidBlocksSortie(p);
    assert.equal(blocked.ok ? 'ok' : blocked.code, 'raid.blocksSortie');
    p = startRaid(setGuards(p, [P('King', 'yu-bi')]), T0 + MIN, 3);
    assert.equal(raidBlocksSortie(p).ok, false, '싸우는 중에도');
    p = surrenderRaid(p, T0 + 2 * MIN);
    assert.equal(raidBlocksSortie(p).ok, true);
  });
});

describe('[지금 전투]', () => {
  it('파수꾼이 없으면 못 싸운다', () => {
    const r = canStartRaid(spawned(2), T0 + MIN);
    assert.equal(r.ok ? 'ok' : r.code, 'raid.noGuards');
  });

  it('마감이 지나면 못 싸운다', () => {
    const p = setGuards(spawned(2), [P('King', 'yu-bi')]);
    const r = canStartRaid(p, T0 + RAID_RESPONSE_MS);
    assert.equal(r.ok ? 'ok' : r.code, 'raid.expired');
  });

  it('시작하면 시드와 파수꾼을 굳히고 두 번 시작할 수 없다', () => {
    let p = setGuards(spawned(3), [P('King', 'yu-bi'), P('Rock', 'gwan-u')]);
    p = startRaid(p, T0 + MIN, 12345);
    assert.equal(p.raid!.status, 'fighting');
    assert.deepEqual(p.raid!.battle, { seed: 12345, startedAt: T0 + MIN, guards: [P('King', 'yu-bi'), P('Rock', 'gwan-u')] });
    const again = canStartRaid(p, T0 + 2 * MIN);
    assert.equal(again.ok ? 'ok' : again.code, 'raid.started');

    // 전투 중에 파수꾼을 바꿔도 판은 시작할 때의 편성이다
    p = setGuards(p, [P('King', 'jo-jo')]);
    const cfg = raidBattleConfig(p);
    assert.deepEqual(cfg.rosters.P1.map((r) => r.officer), [O('yu-bi'), O('gwan-u')]);
    assert.equal(cfg.scenario, 'raid');
    assert.equal(cfg.mode, '3v3');
    assert.equal(cfg.humanSide, 'P1');
    assert.doesNotThrow(() => createBattle(cfg), '계정이 만든 설정은 언제나 판이 된다');
  });

  it('철조망 — [지금 전투]에서 하나 쓰고 판에 굳는다. 없으면 막고, 되접기를 지나도 남는다 (2026-12-14)', () => {
    const base = setGuards(spawned(3), [P('King', 'yu-bi')]);
    assert.throws(() => startRaid(base, T0 + MIN, 5, true), /철조망이 없습니다/);
    const p = startRaid({ ...base, raidWire: 2 }, T0 + MIN, 5, true);
    assert.equal(p.raidWire, 1);
    assert.equal(p.raid!.battle!.wire, true);
    assert.equal(raidBattleConfig(p).wire, true);
    assert.equal(createBattle(raidBattleConfig(p)).wireRow, RAID_WIRE_ROW);
    assert.deepEqual(migrateProfile(JSON.parse(JSON.stringify(p)))!.raid, p.raid, '재생이 같은 판을 열려면 남아야 한다');
    const plain = startRaid({ ...base, raidWire: 2 }, T0 + MIN, 5);
    assert.equal(plain.raidWire, 2, '안 쓰면 그대로');
    assert.equal(raidBattleConfig(plain).wire, undefined);
    // 끊긴 판을 되살려도 철조망은 그대로다
    const resumed = resumeRaidState(p, []);
    assert.ok(resumed.ok && resumed.state.wireRow === RAID_WIRE_ROW);
  });

  it('결과 없이 60분이 지나면 항복으로 정산한다', () => {
    let p = startRaid(setGuards(spawned(4), [P('King', 'yu-bi')]), T0 + MIN, 1);
    assert.equal(syncRaid(p, T0 + MIN + RAID_ABANDON_MS - 1, { spawn: false }), p);
    p = syncRaid(p, T0 + MIN + RAID_ABANDON_MS, { spawn: false });
    assert.equal(p.raid!.status, 'surrendered');
    assert.equal(p.raid!.loot, 12);                      // 40 × 30% — 도적 넷이어도 같다
  });
});

describe('결말', () => {
  const fighting = (guards: RosterPick[], farm = 3): PlayerProfile =>
    startRaid(setGuards(spawned(farm), guards), T0 + MIN, 77);

  it('승리 — 대전의 「약한 상대에게 승」 보상, 전적·이력에는 안 센다 (2026-10-27)', () => {
    const p = fighting([P('King', 'yu-bi')]);
    const next = settleRaid(p, { winner: 'P1', banditsAlive: 1, injuries: [] }, T0 + 5 * MIN);
    assert.equal(next.raid!.status, 'won');
    assert.equal(next.raid!.loot, 0);
    assert.equal(next.materials, p.materials, '자재는 센 상대에게 이긴 판에만');
    assert.equal(next.grain, p.grain + REWARD_TABLE.weakWin.grain);
    assert.equal(next.raid!.rewards?.cards.length, 1, '카드 한 장 — C~D급 (2026-11-26)');
    assert.ok(['C', 'D'].includes(next.raid!.rewards!.cards[0]!.grade));
    assert.deepEqual(next.record, p.record);
    assert.deepEqual(next.matches, p.matches);
    assert.equal(next.matchSeq, p.matchSeq);
  });

  it('승리 — 파수꾼 수와 무관하게 같은 군량 (보상 군량은 모드를 안 본다, 2026-10-27)', () => {
    const p = fighting([P('King', 'yu-bi'), P('Rock', 'gwan-u'), P('Queen', 'jo-jo'), P('Pawn', 'jo-sik')], 4);
    const next = settleRaid(p, { winner: 'P1', banditsAlive: 0, injuries: [] }, T0 + 5 * MIN);
    assert.equal(next.grain, p.grain + REWARD_TABLE.weakWin.grain);
  });

  it('승리 — 카드는 C~D급뿐이다, S·A·B·E는 안 나온다 (2026-11-26)', () => {
    const grades = new Set<string>();
    for (let seed = 1; seed <= 300; seed++) {
      const p = startRaid(setGuards(spawned(3), [P('King', 'yu-bi')]), T0 + MIN, seed);
      const next = settleRaid(p, { winner: 'P1', banditsAlive: 0, injuries: [] }, T0 + 5 * MIN);
      for (const c of next.raid!.rewards!.cards) grades.add(c.grade);
    }
    assert.ok(!grades.has('S') && !grades.has('A') && !grades.has('B') && !grades.has('E'), `나온 등급: ${[...grades].join(',')}`);
    assert.ok(grades.has('C') && grades.has('D'), 'C · D는 나온다');
    // 같은 계정의 대전 승리는 보유 S를 낸다 — 위 검사가 헛돌지 않는다는 짝
    const cityGrades = new Set<string>();
    for (let seed = 1; seed <= 300; seed++) {
      for (const c of grantBattleRewards(city(3), 'strongLose', seed, 'field', 0).rewards.cards) cityGrades.add(c.grade);
    }
    assert.ok(cityGrades.has('B'), '대전 패배에서는 보유 B가 나온다');
  });

  it('패배 — 살아 있는 도적 × 10%, 쓰러진 파수꾼은 부상', () => {
    const p = fighting([P('King', 'yu-bi'), P('Rock', 'gwan-u')]);
    const next = settleRaid(p, { winner: 'P2', banditsAlive: 2, injuries: [{ officer: O('yu-bi'), wounds: { overkill: true } }] }, T0 + 5 * MIN);
    assert.equal(next.raid!.status, 'lost');
    assert.equal(next.raid!.loot, 8);                    // 40 × 20%
    assert.equal(next.grain, 32);
    assert.equal(next.roster[O('yu-bi')]!.injuredAt, T0 + 5 * MIN);
    assert.equal(next.roster[O('gwan-u')]!.injuredAt, undefined);
    assert.equal(next.raid!.rewards, undefined, '패배 카드는 없다');
  });

  it('도적떼도 한 판이다 — 안 나간 부상 장수는 낫고, 다친 채 나간 파수꾼은 그대로 (2026-12-14 기획자)', () => {
    const base = fighting([P('King', 'yu-bi')]);
    const benched = (Object.keys(base.roster) as OfficerId[]).find((o) => o !== O('yu-bi'))!;
    const hurt = (o: OfficerId) => ({ ...base.roster[o]!, injuredAt: T0, wounds: { overkill: true } as const });
    const p: PlayerProfile = { ...base, roster: { ...base.roster, [benched]: hurt(benched), [O('yu-bi')]: hurt(O('yu-bi')) } };
    const next = settleRaid(p, { winner: 'P1', banditsAlive: 0, injuries: [] }, T0 + 5 * MIN);
    assert.equal(next.roster[benched]!.wounds, undefined, '안 나간 장수는 낫는다');
    assert.deepEqual(next.roster[O('yu-bi')]!.wounds, { overkill: true }, '나간 장수는 그대로');
  });

  it('무승부 — 약탈도 보상도 없다', () => {
    const p = fighting([P('King', 'yu-bi')]);
    const next = settleRaid(p, { winner: null, banditsAlive: 3, injuries: [] }, T0 + 5 * MIN);
    assert.equal(next.raid!.status, 'drawn');
    assert.equal(next.grain, p.grain);
  });

  it('싸우는 중이 아니면 정산하지 않는다 — 두 번 정산이 없다', () => {
    const p = settleRaid(fighting([P('King', 'yu-bi')]), { winner: 'P1', banditsAlive: 0, injuries: [] }, T0 + 5 * MIN);
    assert.throws(() => settleRaid(p, { winner: 'P1', banditsAlive: 0, injuries: [] }, T0 + 6 * MIN));
  });
});

describe('끊긴 판 — 서버에 덧붙여 둔 수로 되살린다 (2026-10-15)', () => {
  const fighting = (): PlayerProfile => startRaid(setGuards(spawned(3), [P('King', 'yu-bi'), P('Rock', 'gwan-u')]), T0 + MIN, 4242);

  /** 실제로 둘 수 있는 사람의 수 n개 — 배치는 준비, 차례는 턴 종료. 매번 덧붙인 만큼 되살려 다음 차례를 본다 */
  function play(p: PlayerProfile, n: number): Intent[] {
    const out: Intent[] = [];
    for (let i = 0; i < n; i++) {
      const r = resumeRaidState(p, out);
      assert.equal(r.ok, true);
      if (!r.ok || r.state.phase === 'finished') break;
      out.push(r.state.phase === 'deploy' ? { t: 'ready' } : { t: 'endTurn' });
    }
    return out;
  }

  it('덧붙이고, 같은 요청이 다시 와도 한 번만 쌓인다', () => {
    const p = fighting();
    const moves = play(p, 4);
    assert.equal(moves.length, 4);
    const a = appendRaidIntents(p, 0, moves.slice(0, 2));
    assert.ok(a.ok);
    if (!a.ok) return;
    assert.deepEqual(raidIntentsOf(a.profile.raid), moves.slice(0, 2));
    // 응답을 못 받고 다시 보냄 — 겹치는 앞부분이 같으면 뒤쪽만 받는다
    const again = appendRaidIntents(a.profile, 0, moves.slice(0, 2));
    assert.ok(again.ok && again.profile === a.profile, '바뀐 것이 없으면 계정을 안 바꾼다');
    const more = appendRaidIntents(a.profile, 1, moves.slice(1, 4));
    assert.ok(more.ok);
    if (more.ok) assert.deepEqual(raidIntentsOf(more.profile.raid), moves);
  });

  it('★ 앞부분은 못 바꾼다 — 이어지지 않는 자리 · 저장된 것과 다른 수는 거절', () => {
    const p = fighting();
    const moves = play(p, 3);
    const a = appendRaidIntents(p, 0, moves);
    assert.ok(a.ok);
    if (!a.ok) return;
    const gap = appendRaidIntents(a.profile, 5, [{ t: 'endTurn' }]);
    assert.equal(gap.ok ? 'ok' : gap.code, 'raid.intentsGap');
    const rewrite = appendRaidIntents(a.profile, 1, [{ t: 'surrender' }, { t: 'endTurn' }]);
    assert.equal(rewrite.ok ? 'ok' : rewrite.code, 'raid.intentsGap', '1번째 수를 다른 것으로 바꿔 끼우는 것');
  });

  it('재생이 안 되는 수는 쌓지 않는다', () => {
    const p = fighting();
    const r = appendRaidIntents(p, 0, [{ t: 'ready' }, { t: 'attack', targets: [] } as unknown as Intent]);
    assert.equal(r.ok ? 'ok' : r.code, 'raid.intentsRejected');
  });

  it('싸우는 중이 아니면 받지 않는다', () => {
    const r = appendRaidIntents(spawned(3), 0, [{ t: 'ready' }]);
    assert.equal(r.ok ? 'ok' : r.code, 'raid.notFighting');
  });

  it('정산은 덧붙여 둔 수로 시작하는 기록만 — 다른 수로 처음부터 다시 둔 판을 막는다', () => {
    const p = fighting();
    const moves = play(p, 3);
    const a = appendRaidIntents(p, 0, moves.slice(0, 2));
    assert.ok(a.ok);
    if (!a.ok) return;
    assert.equal(startsWithRaidIntents(a.profile.raid, moves), true);
    assert.equal(startsWithRaidIntents(a.profile.raid, moves.slice(0, 1)), false, '덧붙인 것보다 짧다');
    assert.equal(startsWithRaidIntents(a.profile.raid, [{ t: 'ready' }, { t: 'surrender' }]), false);
    assert.equal(startsWithRaidIntents(p.raid, moves), true, '덧붙인 것이 없으면 무엇이든 시작이다');
  });

  it('★ 덧붙인 수는 되접어도 남는다 — 안 남으면 서버가 읽을 때마다 버린다', () => {
    const p = fighting();
    const a = appendRaidIntents(p, 0, play(p, 3));
    assert.ok(a.ok);
    if (!a.ok) return;
    const back = migrateProfile(JSON.parse(JSON.stringify(a.profile)))!;
    assert.deepEqual(raidIntentsOf(back.raid), raidIntentsOf(a.profile.raid));
  });

  it('60분 — 남은 시간이 줄고, 넘기면 「끊긴 채 끝났다」로 알아본다', () => {
    const p = fighting();
    assert.equal(raidAbandonRemainingMs(p.raid, T0 + MIN), RAID_ABANDON_MS);
    assert.equal(raidAbandonRemainingMs(p.raid, T0 + MIN + RAID_ABANDON_MS + 5), 0);
    const gone = syncRaid(p, T0 + MIN + RAID_ABANDON_MS, { spawn: false });
    assert.equal(raidAbandoned(gone.raid), true);
    assert.equal(raidAbandoned(surrenderRaid(p, T0 + 2 * MIN).raid), false, '사람이 누른 항복은 아니다');
  });
});

describe('저장 형식', () => {
  it('파수꾼과 도적떼는 되접어도 그대로다', () => {
    const p = startRaid(setGuards(spawned(3), [P('King', 'yu-bi'), P('Rock', 'gwan-u')]), T0 + MIN, 5);
    const back = migrateProfile(JSON.parse(JSON.stringify(p)))!;
    assert.deepEqual(back.farmGuards, p.farmGuards);
    assert.deepEqual(back.raid, p.raid);
  });

  it('알아볼 수 없는 도적떼는 통째로 버린다 — 싸우는 중인데 판의 설정이 없으면 재생할 수 없다', () => {
    const p = spawned(3);
    const broken = { ...JSON.parse(JSON.stringify(p)), raid: { ...p.raid, status: 'fighting' } };
    assert.equal(migrateProfile(broken)!.raid, undefined);
    const junk = { ...JSON.parse(JSON.stringify(p)), raid: { day: 'yesterday', bandits: 9 } };
    assert.equal(migrateProfile(junk)!.raid, undefined);
  });

  it('없는 장수의 파수꾼 칸은 되접으며 지운다', () => {
    const p = { ...city(3), farmGuards: [P('King', 'yu-bi'), P('Rock', 'no-such-officer')] };
    assert.deepEqual(migrateProfile(JSON.parse(JSON.stringify(p)))!.farmGuards, [P('King', 'yu-bi')]);
  });
});

describe('자동 전투 — 전투력으로 결말 (2026-11-27)', () => {
  it('파수꾼이 없으면 패배 예측 · 실행하면 항복과 같은 약탈 · 보상 없음', () => {
    const p = spawned(2);
    const f = raidAutoForecast(p)!;
    assert.equal(f.mine, 0);
    assert.ok(f.theirs > 0);
    assert.equal(f.win, false);
    assert.equal(f.loot, raidLoot(p, p.raid!, p.grain, p.raid!.bandits));
    const after = autoRaid(p, T0 + MIN);
    assert.equal(after.raid!.status, 'lost');
    assert.equal(after.raid!.auto, true);
    assert.equal(after.grain, p.grain - f.loot);
    assert.equal(surrenderRaid(p, T0 + MIN).grain, after.grain, '항복과 같은 약탈');
    assert.equal(raidActive(after.raid), false);
  });

  it('도적 둘에 Lv1 장수 둘이면 승리 예측 · 실행하면 약탈도 보상도 없다', () => {
    const p = setGuards(spawned(2), [P('King', 'gwan-u'), P('Queen', 'jo-un')]);
    const f = raidAutoForecast(p)!;
    assert.equal(f.win, true, `${f.mine} vs ${f.theirs}`);
    assert.equal(f.loot, 0);
    const after = autoRaid(p, T0 + MIN);
    assert.equal(after.raid!.status, 'won');
    assert.equal(after.raid!.loot, 0);
    assert.equal(after.raid!.rewards, undefined);
    assert.equal(after.grain, p.grain);
    assert.equal(after.raid!.auto, true);
  });

  it('보여 준 예측과 다르면 거절 · 마감 뒤 · 싸우는 중에는 안 된다', () => {
    const p = spawned(2);
    assert.throws(() => autoRaid(p, T0 + MIN, true));
    assert.equal(canAutoRaid(p, T0 + RAID_RESPONSE_MS).ok, false);
    const fighting = startRaid(setGuards(p, [P('King', 'gwan-u')]), T0 + MIN, 7);
    assert.equal(canAutoRaid(fighting, T0 + 2 * MIN).ok, false);
  });

  it('막아 낸 횟수 — 직접 · 자동 승리만 세고, 되접기를 지나도 남는다 (2026-12-10)', () => {
    const fighting = (guards: RosterPick[]): PlayerProfile => startRaid(setGuards(spawned(3), guards), T0 + MIN, 77);
    const won = settleRaid(fighting([P('King', 'yu-bi')]), { winner: 'P1', banditsAlive: 0, injuries: [] }, T0 + 5 * MIN);
    assert.equal(raidWinsOf(won), 1);
    const lost = settleRaid(fighting([P('King', 'yu-bi')]), { winner: 'P2', banditsAlive: 1, injuries: [] }, T0 + 5 * MIN);
    assert.equal(raidWinsOf(lost), 0, '패배는 안 센다');
    const drawn = settleRaid(fighting([P('King', 'yu-bi')]), { winner: null, banditsAlive: 1, injuries: [] }, T0 + 5 * MIN);
    assert.equal(raidWinsOf(drawn), 0, '무승부는 안 센다');
    assert.equal(raidWinsOf(surrenderRaid(spawned(2), T0 + MIN)), 0, '항복은 안 센다');
    assert.equal(raidWinsOf(autoRaid(spawned(2), T0 + MIN)), 0, '자동 패배는 안 센다');
    const autoWon = autoRaid({ ...setGuards(spawned(2), [P('King', 'gwan-u'), P('Queen', 'jo-un')]), raidWins: 41 }, T0 + MIN);
    assert.equal(raidWinsOf(autoWon), 42);
    assert.equal(raidWinsOf(migrateProfile(JSON.parse(JSON.stringify(autoWon)))!), 42);
  });

  it('auto 표시는 되접기를 지나도 남는다', () => {
    const after = autoRaid(spawned(2), T0 + MIN);
    assert.equal(migrateProfile(JSON.parse(JSON.stringify(after)))!.raid!.auto, true);
  });
});
