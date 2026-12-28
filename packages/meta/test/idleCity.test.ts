/**
 * 휴면 도시 (2026-12-28 기획자, 로드맵 결정 39 — `stipend.ts`의 표).
 *
 * 개간기도 녹봉도 없으면 태학 · 대장간 · 병원 · 농지가 새 일을 못 한다. 요점은 **안 빼앗는 것**이다 —
 * 끝낸 연구는 전투에 그대로 쓰고, 이미 산 병기는 남고, 시작한 일은 끝까지 가고, 녹봉을 받으면 전부 돌아온다.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { EQUIPMENT, TACTIC_UPGRADES } from '@samchess/data';
import type { OfficerId } from '@samchess/rules';
import {
  HEAL_MS, RECLAIM_MS, applyAckForge, applyHeal, applyInjuries, applyStartForgeResearch, applyStartResearch, canBuyMarketItem, canCure,
  canHeal, canResetAcademy, canResetForge, canStartForgeResearch, canStartResearch, cityWorks, collectForgeResearch, createProfile,
  firstForged, forgeCandidates, forgeShelf, grainPerHour, grantStipend, isInjured, researchedUpgrades, shelfOf, syncCity, villageNext,
} from '../src/index.ts';
import type { PlayerProfile } from '../src/index.ts';

const T0 = Date.UTC(2027, 2, 1);
const HOUR = 3_600_000;
/** 개간기가 막 끝난 순간 */
const IDLE = T0 + RECLAIM_MS;
const code = (r: { ok: boolean; code?: string }): string => (r.ok ? 'ok' : r.code ?? '');

const city = (over: Partial<PlayerProfile> = {}): PlayerProfile => {
  const p = createProfile('낙양', 7);
  return {
    ...p, cityLevel: 9, gold: 999, joinedAt: T0, grainAt: T0,
    buildings: { ...p.buildings, farm: 5, academy: 5, forge: 5, hospital: 5, market: 5 }, ...over,
  };
};
const lv1 = TACTIC_UPGRADES.find((d) => d.academyLevel === 1)!.id;
const lv2 = TACTIC_UPGRADES.find((d) => d.academyLevel === 2)!.id;
const weapon = forgeCandidates(city(), 1)[0]!.id;

/** 개간기 안에 태학 Lv1 연구 · 대장간 첫 병기를 끝내고 축하까지 본 도시 */
const done = (): PlayerProfile => {
  const p = applyStartForgeResearch(applyStartResearch(city(), lv1, T0), [weapon], T0);
  return applyAckForge(syncCity(collectForgeResearch(p, T0 + 2 * HOUR), T0 + 2 * HOUR));
};

describe('휴면 도시', () => {
  it('경계 — 개간기 마지막 순간까지 정상, 끝나면 휴면, 녹봉이면 다시 정상', () => {
    const p = city();
    assert.equal(cityWorks(p, IDLE - 1), true);
    assert.equal(cityWorks(p, IDLE), false);
    assert.equal(cityWorks(grantStipend(p, IDLE), IDLE), true);
    assert.equal(grainPerHour(p, IDLE), 1);
  });

  it('새 연구 · 새 제조 · 새 치료를 못 시작한다 — 한순간 전에는 된다', () => {
    const p = city();
    assert.equal(code(canStartResearch(p, lv1, IDLE - 1)), 'ok');
    assert.equal(code(canStartResearch(p, lv1, IDLE)), 'academy.asleep');
    assert.equal(code(canStartForgeResearch(p, [weapon], IDLE - 1)), 'ok');
    assert.equal(code(canStartForgeResearch(p, [weapon], IDLE)), 'forge.asleep');
    const who = Object.keys(p.roster)[0] as OfficerId;
    const hurt = applyInjuries(p, [{ officer: who, wounds: { overkill: true } }], T0);
    assert.equal(code(canHeal(hurt, who, IDLE - 1)), 'ok');
    assert.equal(code(canHeal(hurt, who, IDLE)), 'heal.asleep');
    assert.equal(code(canCure(hurt, who, IDLE)), 'ok', '요양은 휴면이어도 된다 — 낫는 길이 남는다');
    assert.throws(() => applyStartResearch(p, lv1, IDLE));
  });

  it('★ 끝낸 연구는 전투에 그대로 쓴다 — 돈으로 전투 능력치를 가르지 않는다', () => {
    const p = done();
    assert.deepEqual(researchedUpgrades(p, IDLE), researchedUpgrades(p, IDLE - 1));
    assert.ok([...researchedUpgrades(p, IDLE).values()].length > 0, '비어 있으면 이 검사는 아무것도 안 본다');
  });

  it('병기는 진열대에서 내려가고, 이미 산 것은 남고, 녹봉을 받으면 전부 돌아온다', () => {
    const p = { ...done(), marketOwned: { [weapon]: 1 } };
    assert.deepEqual(forgeShelf(p, IDLE - 1).map((e) => e.id), [weapon]);
    assert.equal(code(canBuyMarketItem(p, weapon, IDLE - 1)), 'ok');
    assert.deepEqual(forgeShelf(p, IDLE), []);
    assert.ok(shelfOf(p, IDLE).length > 0, '장터 자체 품목은 그대로 판다');
    assert.equal(code(canBuyMarketItem(p, weapon, IDLE)), 'market.asleep');
    assert.equal(code(canBuyMarketItem(p, EQUIPMENT.find((e) => e.id !== weapon)!.id, IDLE)), 'market.unresearched');
    const after = syncCity(p, IDLE);
    assert.equal(after.marketOwned?.[weapon], 1);
    const paid = grantStipend(after, IDLE);
    assert.deepEqual(forgeShelf(paid, IDLE).map((e) => e.id), [weapon]);
    assert.equal(code(canStartResearch(paid, lv2, IDLE)), 'ok');
  });

  it('휴면 전에 시작한 연구 · 치료는 끝까지 간다', () => {
    const at = IDLE - 60_000;
    const who = Object.keys(city().roster)[0] as OfficerId;
    let p = applyInjuries(applyStartResearch(city(), lv1, at), [{ officer: who, wounds: { overkill: true } }], T0);
    p = applyHeal(p, who, at);
    const end = Math.max(at + HOUR, at + HEAL_MS) + 1;
    const after = syncCity(p, end);
    assert.equal(cityWorks(after, end), false);
    assert.equal(after.academy?.done.length, 1);
    assert.equal(isInjured(after.roster[who]!, end), false);
  });

  it('휴면이면 연구 초기화를 막는다 — 다시 연구할 수 없어 쓰던 것만 잃는다', () => {
    const p = done();
    assert.equal(code(canResetAcademy(p, IDLE - 1)), 'ok');
    assert.equal(code(canResetAcademy(p, IDLE)), 'academy.asleep');
    assert.equal(code(canResetForge(p, IDLE - 1)), 'ok');
    assert.equal(code(canResetForge(p, IDLE)), 'forge.asleep');
  });

  it('안내는 휴면 도시에서 막힌 일로 이끌지 않는다', () => {
    const awake = { ...done(), grainAt: IDLE - 1 };
    assert.equal(firstForged(awake), weapon);
    assert.equal(firstForged({ ...awake, grainAt: IDLE }), null);
    assert.equal(villageNext({ ...city(), grainAt: IDLE }), null);
  });
});
