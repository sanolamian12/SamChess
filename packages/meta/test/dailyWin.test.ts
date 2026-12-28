/**
 * 하루 첫 승리의 전투 아이템 · 무료 연구 초기화 · 우편의 보관함 자리 (2026-12-18 기획자, 안내 시나리오 10의 결정)
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { marketItemsForMarket } from '@samchess/data';
import {
  ACADEMY_RESET_GOLD, DAILY_WIN_CITY_LEVEL, FORGE_RESET_GOLD, MAIL_TTL_MS, applyAdjustment, applyResetAcademy, applyResetForge,
  canResetAcademy, claimMail, createProfile, dailyWinPool, freeResetsOf, ledgerValues, mailRoomCheck, marketCapacity, migrateProfile,
  raidDay, takeDailyWin,
} from '../src/index.ts';
import type { Mail, PlayerProfile } from '../src/index.ts';

const T0 = Date.UTC(2026, 11, 18, 3, 0, 0);
const DAY = 86_400_000;

const city = (over: Partial<PlayerProfile> = {}): PlayerProfile =>
  ({ ...createProfile('승리성', 7), cityLevel: DAILY_WIN_CITY_LEVEL, grainAt: T0, gold: 0, ...over });

const itemMail = (item: string, n = 1): Mail => ({
  id: 5, sentAt: T0, expiresAt: T0 + DAY, targetUid: 'x', title: { ko: '하루 첫 승리' }, body: { ko: '' },
  rewards: [{ kind: 'item', item, delta: n }], revokedAt: null,
});

describe('하루 첫 승리의 전투 아이템', () => {
  it('도시 Lv3부터, 이긴 판만, 하루 한 번', () => {
    assert.equal(takeDailyWin(city({ cityLevel: 2 }), true, T0, 0), null);
    assert.equal(takeDailyWin(city(), false, T0, 0), null);
    const first = takeDailyWin(city(), true, T0, 0.5)!;
    assert.ok(first);
    assert.equal(first.profile.dailyWinDay, raidDay(T0));
    assert.equal(takeDailyWin(first.profile, true, T0 + 60_000, 0.5), null, '같은 날의 둘째 승리');
    assert.ok(takeDailyWin(first.profile, true, T0 + DAY, 0.5), '다음 날');
  });

  it('장터 Lv1 ~ (레벨 − 1)의 것 — 장터가 Lv1이면 Lv1의 것', () => {
    const lv1 = dailyWinPool(city());
    assert.deepEqual(lv1, marketItemsForMarket(1).map((m) => m.id));
    const lv3 = dailyWinPool(city({ buildings: { ...city().buildings, market: 3 } }));
    assert.deepEqual(lv3, marketItemsForMarket(2).map((m) => m.id));
    assert.ok(lv3.length > lv1.length);
    for (const r of [0, 0.3, 0.999]) assert.ok(lv3.includes(takeDailyWin(city({ buildings: { ...city().buildings, market: 3 } }), true, T0, r)!.item));
  });
});

describe('우편의 아이템은 보관함에 자리가 있어야 받는다', () => {
  const item = marketItemsForMarket(1)[0]!.id;
  it('찼으면 거절하고 우편은 남는다 · 자리가 있으면 받는다', () => {
    const full = city({ marketOwned: { [item]: marketCapacity(city()) } });
    const no = claimMail(full, itemMail(item), T0 + 1_000);
    assert.equal(no.ok, false);
    assert.equal(!no.ok && no.code, 'mail.noRoom');
    assert.equal(mailRoomCheck(city({ marketOwned: { [item]: marketCapacity(city()) - 1 } }), itemMail(item)).ok, true);
    const yes = claimMail(city(), itemMail(item), T0 + 1_000);
    assert.ok(yes.ok);
  });
  it('하루 기한이 지나면 못 받는다', () => {
    const late = claimMail(city(), itemMail(item), T0 + DAY);
    assert.equal(!late.ok && late.code, 'mail.expired');
    assert.ok(DAY < MAIL_TTL_MS);
  });
});

describe('무료 연구 초기화', () => {
  const researched = (p: PlayerProfile): PlayerProfile => ({
    ...p, buildings: { ...p.buildings, academy: 1, forge: 1 },
    academy: { done: [{ tactic: 'x', doneAt: 0 }] } as unknown as NonNullable<PlayerProfile['academy']>,
    forge: { done: [{ level: 1, item: 'y', doneAt: 0 }] } as unknown as NonNullable<PlayerProfile['forge']>,
  });
  it('있으면 금화 대신 하나를 쓴다 · 없으면 금화', () => {
    const p = applyAdjustment(researched(city()), { kind: 'academyReset', delta: 1 }, T0);
    assert.equal(freeResetsOf(p, 'academy'), 1);
    assert.equal(canResetAcademy(p, T0).ok, true, '금화 0이어도');
    const r = applyResetAcademy(p, T0);
    assert.equal(r.gold, 0);
    assert.equal(r.freeResets, undefined);
    assert.equal(canResetAcademy(researched(r), T0).ok, false, '다 쓰면 금화가 든다');
    const g = applyResetAcademy(researched(city({ gold: ACADEMY_RESET_GOLD })), T0);
    assert.equal(g.gold, 0);
    const f = applyResetForge(applyAdjustment(researched(city()), { kind: 'forgeReset', delta: 1 }, T0), T0);
    assert.equal(f.gold, 0);
    assert.ok(FORGE_RESET_GOLD > 0);
  });
  it('장부에 「reset」으로 센다', () => {
    const p = applyAdjustment(city(), { kind: 'forgeReset', delta: 1 }, T0);
    assert.equal(ledgerValues(p)['reset.forge'], 1);
  });
});

describe('되접기를 지나도 남는다', () => {
  it('freeResets · dailyWinDay · grownTour', () => {
    const p = city({ freeResets: { academy: 1 }, dailyWinDay: '2026-12-18', grownTour: { level: 3, ids: ['palace', 'barracks'] } });
    const back = migrateProfile(JSON.parse(JSON.stringify(p)))!;
    assert.deepEqual(back.freeResets, { academy: 1 });
    assert.equal(back.dailyWinDay, '2026-12-18');
    assert.deepEqual(back.grownTour, { level: 3, ids: ['palace', 'barracks'] });
  });
});
