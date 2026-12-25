/**
 * 녹봉 · 개간기 · 매월 채움 · 하루 경계(UTC) · 지정권 (2026-12-20, 수익 모델 트랙 ④⑤ — `stipend.ts` · `day.ts`).
 * 요율이 바뀌는 경계(개간기 끝 · 녹봉 끝)에서 군량을 끊어 셈하는지가 요점이다 — 「시간으로 차는 값」의 자투리 · 상한 · 되감긴 시계 셋과 함께.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { OFFICERS } from '@samchess/data';
import type { OfficerId } from '@samchess/rules';
import {
  RECLAIM_MS, STIPEND_GOLD_DAILY, STIPEND_MS, applyPickCard, canPickCard, createProfile, endsSoon, farmMode, farmRate, gameDay,
  gameDayStartMs, gameMonth, grainCap, grainPerHour, grantStarter, grantStipend, initialBuildings, migrateProfile, nextGameDayMs,
  pickGrades, pickTargets, reclaimDaysLeft, stipendDaysLeft, syncCity, syncGrain, syncStipend, takeStipendGold,
} from '../src/index.ts';
import type { PlayerProfile } from '../src/index.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** 2027-01-10 12:00Z */
const T0 = Date.UTC(2027, 0, 10, 12);

/** 농지 Lv5(시간당 10) · 군량 0 · 정산은 T0 · 가입도 T0 · 이번 달 채움은 끝난 계정 */
function farm5(over: { [K in keyof PlayerProfile]?: PlayerProfile[K] | undefined } = {}): PlayerProfile {
  const base = createProfile('녹봉성', 3);
  const p = {
    ...base, grain: 0, grainAt: T0, joinedAt: T0, refillMonth: gameMonth(T0),
    buildings: { ...initialBuildings(), farm: 5, barracks: 5 },
    ...over,
  } as Record<string, unknown>;
  for (const k of Object.keys(p)) if (p[k] === undefined) delete p[k];   // 「없는 칸」을 흉내 낸다
  return p as unknown as PlayerProfile;
}

describe('하루 · 달 — UTC (결정 23)', () => {
  it('00:00Z가 경계 — gameDay · 시작 · 다음 날', () => {
    const last = Date.UTC(2027, 0, 31, 23, 59, 59, 999);
    assert.equal(gameDay(last), '2027-01-31');
    assert.equal(gameDay(last + 1), '2027-02-01');
    assert.equal(gameMonth(last), '2027-01');
    assert.equal(gameMonth(last + 1), '2027-02');
    assert.equal(gameDayStartMs(last), Date.UTC(2027, 0, 31));
    assert.equal(nextGameDayMs(last), last + 1);
    assert.equal(nextGameDayMs(Date.UTC(2027, 0, 31)), Date.UTC(2027, 1, 1), '정각이면 다음 날');
  });
});

describe('농지 요율 — 개간기 · 녹봉 (결정 10 · 11)', () => {
  it('개간기 14일은 농지 레벨대로, 끝나면 녹봉 없이는 1', () => {
    const p = farm5();
    assert.equal(farmRate(p), 10);
    assert.equal(grainPerHour(p, T0), 10);
    assert.equal(grainPerHour(p, T0 + RECLAIM_MS - 1), 10);
    assert.equal(grainPerHour(p, T0 + RECLAIM_MS), 1);
    assert.equal(farmMode(p, T0), 'reclaim');
    assert.equal(farmMode(p, T0 + RECLAIM_MS), 'idle');
    assert.equal(reclaimDaysLeft(p, T0), 14);
  });

  it('가입 시각을 아직 안 찍었으면 개간기로 본다(첫 정산이 찍는다)', () => {
    const p = farm5({ joinedAt: undefined });
    assert.equal(grainPerHour(p, T0 + 100 * DAY), 10);
  });

  it('녹봉이 있으면 개간기 뒤에도 레벨대로', () => {
    const p = grantStipend(farm5({ joinedAt: T0 - 20 * DAY }), T0);
    assert.equal(grainPerHour(p, T0), 10);
    assert.equal(grainPerHour(p, T0 + STIPEND_MS - 1), 10);
    assert.equal(grainPerHour(p, T0 + STIPEND_MS), 1);
    assert.equal(farmMode(p, T0), 'stipend');
    assert.equal(stipendDaysLeft(p, T0), 30);
  });

  it('★ 개간기 끝을 가로지르는 정산은 경계에서 끊어 셈한다 — 끝 2시간 전 → 끝 2시간 뒤 = 20 + 2', () => {
    const p = farm5({ grainAt: T0 + RECLAIM_MS - 2 * HOUR });
    assert.equal(syncGrain(p, T0 + RECLAIM_MS + 2 * HOUR).grain, 22);
    // 경계 이전 요율로 몰아 셈하면 40, 이후 요율로 몰면 4 — 둘 다 아니다
  });

  it('★ 녹봉 끝도 같은 경계다 — 한 번에 셈하든 나눠 셈하든 같다', () => {
    const p = grantStipend(farm5({ joinedAt: T0 - 20 * DAY }), T0);
    const end = T0 + STIPEND_MS;
    const q = { ...p, grain: 0, grainAt: end - 2 * HOUR };   // 산 순간 채운 군량은 비우고 요율만 본다
    const once = syncGrain(q, end + 3 * HOUR);
    const split = syncGrain(syncGrain(q, end - 30 * 60_000), end + 3 * HOUR);
    assert.equal(once.grain, 20 + 3);
    assert.equal(split.grain, once.grain);
  });

  it('★ 녹봉을 산 순간 군량을 상한까지 — 그 전에 옛 요율로 먼저 정산한다 (결정 32)', () => {
    // 개간기가 끝난 계정(녹봉 없음 = 시간당 1)이 3시간 30분 뒤에 산다 → 먼저 3톨(자투리 30분은 남긴다) → 그 위에 상한까지
    const p = farm5({ joinedAt: T0 - 20 * DAY, grain: 5 });
    const buyAt = T0 + 3.5 * HOUR;
    const s = grantStipend(p, buyAt);
    assert.equal(s.grain, grainCap(p));
    assert.equal(s.grainAt, T0 + 3 * HOUR, '정산이 먼저 돌아 자투리를 남겼다 — 산 순간으로 찍으면 30분을 잃는다');
    // 녹봉 요율(10)은 산 순간부터 — 정산을 빼면 지난 3시간 30분이 녹봉 요율로 거꾸로 붙는다(상한에서 깎여 보이지 않으므로 시각으로 본다)
  });

  it('★ 이어 붙여 사도 산 순간마다 한 번 채운다 · 이미 넘쳐 있으면 줄이지 않는다', () => {
    const cap = grainCap(farm5());
    const a = grantStipend(farm5({ grain: 0 }), T0);
    assert.equal(a.grain, cap);
    const spent = { ...a, grain: 3 };
    const b = grantStipend(spent, T0 + DAY);
    assert.equal(b.grain, cap, '둘째 30일권도 채운다');
    assert.equal(b.stipend?.passes, 2);
    const over = grantStipend(farm5({ grain: cap + 40 }), T0);
    assert.equal(over.grain, cap + 40, '상한을 넘긴 군량(보상 · 컬렉션)은 깎지 않는다');
  });

  it('상한은 그대로 — 쉬는 농지라도 넘쳐 쌓지 않는다', () => {
    const p = farm5({ joinedAt: T0 - 20 * DAY, grain: grainCap(farm5()) });
    assert.equal(syncGrain(p, T0 + 10 * HOUR).grain, grainCap(p));
  });
});

describe('매월 채움 (결정 12)', () => {
  it('달이 바뀐 뒤 첫 정산에서 상한까지 — 녹봉과 무관하게', () => {
    const p = farm5({ joinedAt: T0 - 60 * DAY, grain: 3 });
    const feb = Date.UTC(2027, 1, 1, 0, 0, 5);
    const next = syncStipend(p, feb);
    assert.equal(next.grain, grainCap(p));
    assert.equal(next.refillMonth, '2027-02');
    assert.equal(syncStipend(next, feb + HOUR), next, '같은 달에는 다시 안 채운다');
  });

  it('넘쳐 있으면 그대로 둔다(깎지 않는다)', () => {
    const over = grainCap(farm5()) + 7;
    const next = syncStipend(farm5({ grain: over }), Date.UTC(2027, 1, 2));
    assert.equal(next.grain, over);
  });

  it('열쇠가 없던 계정은 찍기만 한다 — 배포 순간 모두가 공짜로 채워지지 않게', () => {
    const p = farm5({ refillMonth: undefined, grain: 3 });
    const next = syncStipend(p, T0);
    assert.equal(next.grain, 3);
    assert.equal(next.refillMonth, '2027-01');
  });

  it('가입 시각을 첫 정산이 찍는다', () => {
    const next = syncStipend(farm5({ joinedAt: undefined }), T0 + 5);
    assert.equal(next.joinedAt, T0 + 5);
  });

  it('syncCity가 지난다 — 달이 바뀌면 그날의 정산에서 채운다', () => {
    const p = farm5({ joinedAt: T0 - 60 * DAY, grain: 0 });
    assert.equal(syncCity(p, Date.UTC(2027, 1, 1, 1)).grain, grainCap(p));
  });
});

describe('녹봉 매일 금화 — 우편 (결정 24 · 로드맵 §7 4번)', () => {
  it('녹봉이 있는 날 처음 본 순간 날을 적는다 — 같은 날 두 번은 없다, 끝난 뒤는 없다. 계정의 금화는 안 바뀐다(우편이 준다)', () => {
    const p = grantStipend(farm5(), T0);
    const a = takeStipendGold(p, T0)!;
    assert.equal(a.stipend?.goldDay, gameDay(T0));
    assert.equal(a.gold, p.gold, '금화는 우편 받기에서');
    assert.equal(takeStipendGold(a, T0 + HOUR), null, '같은 날');
    const b = takeStipendGold(a, T0 + DAY)!;
    assert.equal(b.stipend?.goldDay, gameDay(T0 + DAY), '다음 날');
    assert.equal(takeStipendGold(b, T0 + STIPEND_MS + DAY), null, '녹봉이 끝났다');
    assert.equal(takeStipendGold(farm5(), T0), null, '녹봉이 없다');
    assert.equal(STIPEND_GOLD_DAILY, 3);
  });

  it('★ UTC 자정이 경계 — 23:59Z와 00:00Z는 다른 날, 같은 날 안에서는 한 번', () => {
    const p = grantStipend(farm5(), T0);
    const late = Date.UTC(2027, 0, 10, 23, 59, 59);
    const a = takeStipendGold(p, late)!;
    assert.equal(takeStipendGold(a, late + 1000)?.stipend?.goldDay, '2027-01-11');
    assert.equal(takeStipendGold(a, Date.UTC(2027, 0, 10, 15)), null, '옛 KST 경계(15:00Z)에서 다시 받지 않는다');
  });

  it('정산은 금화를 안 늘린다 — 정산에 넣으면 정산을 지나는 모든 라우트가 금화를 늘린다', () => {
    const p = grantStipend(farm5(), T0);
    assert.equal(syncStipend(p, T0 + DAY).gold, p.gold);
  });

  it('끝나기 전날 한 마디 — 녹봉 · 개간기(녹봉이 없을 때만)', () => {
    const s = grantStipend(farm5(), T0);
    assert.equal(endsSoon(s, T0 + STIPEND_MS - HOUR), 'stipend');
    assert.equal(endsSoon(s, T0), null);
    const p = farm5();
    assert.equal(endsSoon(p, T0 + RECLAIM_MS - HOUR), 'reclaim');
    assert.equal(endsSoon(s, T0 + RECLAIM_MS - HOUR), null, '녹봉이 이어 주면 말하지 않는다');
  });
});

describe('명장 초빙 · 지정권 (결정 25)', () => {
  const A = OFFICERS.find((o) => o.grade === 'A')!.id as OfficerId;
  const S = OFFICERS.find((o) => o.grade === 'S')!.id as OfficerId;

  it('A급 지정권 둘 — A급 장수만, 쓸 때마다 하나씩', () => {
    const p = grantStarter(farm5(), T0);
    assert.deepEqual(pickGrades(p), ['A']);
    assert.ok(pickTargets('A').includes(A));
    assert.equal(canPickCard(p, S).ok, false, 'S급은 못 고른다');
    const before = p.cards[A] ?? 0;
    const owned = !!p.roster[A];
    const one = applyPickCard(p, A, 0);
    assert.equal(one.pickTickets?.A, 1);
    assert.ok(owned ? (one.cards[A] ?? 0) === before + 1 : !!one.roster[A], '카드 한 장 · 처음이면 궁궐로');
    const two = applyPickCard(one, A, 0);
    assert.equal(two.pickTickets?.A ?? 0, 0);
    assert.deepEqual(pickGrades(two), []);
    const no = canPickCard(two, A);
    assert.equal(!no.ok && no.code, 'pick.noTicket');
    assert.throws(() => applyPickCard(two, A, 0));
  });

  it('되접기를 지나도 새 칸이 남는다 ★', () => {
    let p = grantStarter(grantStipend(farm5(), T0), T0);
    p = takeStipendGold(p, T0)!;
    p = { ...p, raid: { day: gameDay(T0), bandits: 2, spawnedAt: T0, grainAtSpawn: 10, rateAtSpawn: 2.3, status: 'pending' } };
    const back = migrateProfile(JSON.parse(JSON.stringify(p)))!;
    assert.equal(back.joinedAt, p.joinedAt);
    assert.equal(back.refillMonth, p.refillMonth);
    assert.deepEqual(back.stipend, p.stipend);
    assert.equal(back.starterAt, p.starterAt);
    assert.deepEqual(back.pickTickets, p.pickTickets);
    assert.equal(back.raid?.rateAtSpawn, 2.3);
  });
});
