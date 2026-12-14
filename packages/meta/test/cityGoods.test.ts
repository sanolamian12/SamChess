/**
 * 장터 도시 물자 둘째 쪽 — 요양 · 철조망 (2026-12-14 기획자).
 *
 * 여기서 고정하는 것.
 *  - **요양은 사는 순간 낫는다** — 금화 1, 병원이 없어도 된다, 병원에서 치료 중이면 막는다
 *  - **철조망은 재고로 쌓인다** — 금화 1, 농지가 있어야 산다, 상한이 있다, JSON 왕복을 지나도 남는다, 서버 소유
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { OfficerId } from '@samchess/rules';
import {
  CURE_GOLD, RAID_WIRE_GOLD, RAID_WIRE_MAX, applyBuyRaidWire, applyCure, applyHeal, applyInjuries, canBuyRaidWire, canCure,
  createProfile, curableOfficers, guardServerOwned, isInjured, migrateProfile, raidWireOf,
} from '../src/index.ts';
import type { PlayerProfile } from '../src/index.ts';

const T0 = 1_700_000_000_000;
const code = (r: { ok: boolean; code?: string }): string => (r.ok ? 'ok' : r.code ?? '?');

function town(over: Partial<PlayerProfile> = {}): PlayerProfile {
  const p = createProfile('요양성', 3);
  return { ...p, gold: 5, ...over };
}
const firstOfficer = (p: PlayerProfile): OfficerId => Object.keys(p.roster)[0] as OfficerId;
const hurt = (p: PlayerProfile, id: OfficerId): PlayerProfile => applyInjuries(p, [{ officer: id, wounds: { overkill: true } }], T0);

describe('요양', () => {
  it('금화 1을 내고 그 자리에서 낫는다 — 병원이 없어도 된다', () => {
    const p0 = town({ buildings: { ...town().buildings, hospital: 0 } });
    const id = firstOfficer(p0);
    const p = hurt(p0, id);
    assert.equal(isInjured(p.roster[id]!, T0), true);
    assert.deepEqual(curableOfficers(p, T0), [id]);
    const cured = applyCure(p, id, T0 + 1);
    assert.equal(cured.gold, p.gold - CURE_GOLD);
    assert.equal(isInjured(cured.roster[id]!, T0 + 1), false);
    assert.equal('wounds' in cured.roster[id]!, false, '부상 흔적을 남기지 않는다');
    assert.deepEqual(curableOfficers(cured, T0 + 1), []);
  });

  it('다치지 않았거나 병원에서 치료 중이거나 금화가 모자라면 막는다', () => {
    const p0 = town({ buildings: { ...town().buildings, hospital: 1 } });
    const id = firstOfficer(p0);
    assert.equal(code(canCure(p0, id, T0)), 'heal.notInjured');
    const p = hurt(p0, id);
    assert.equal(code(canCure({ ...p, gold: 0 }, id, T0)), 'market.notEnoughGold');
    const healing = applyHeal(p, id, T0);
    assert.equal(code(canCure(healing, id, T0 + 1)), 'heal.healing');
    assert.deepEqual(curableOfficers(healing, T0 + 1), [], '치료 중인 장수는 고르기에 안 뜬다');
    assert.throws(() => applyCure(healing, id, T0 + 1));
  });
});

describe('철조망', () => {
  it('금화 1에 하나씩 쌓인다 — JSON 왕복을 지나도 남는다', () => {
    const p = town({ buildings: { ...town().buildings, farm: 1 } });
    assert.equal(raidWireOf(p), 0);
    const one = applyBuyRaidWire(p);
    const two = applyBuyRaidWire(one);
    assert.equal(raidWireOf(two), 2);
    assert.equal(two.gold, p.gold - 2 * RAID_WIRE_GOLD);
    assert.equal(migrateProfile(JSON.parse(JSON.stringify(two)))!.raidWire, 2);
  });

  it('농지가 없거나 상한이거나 금화가 모자라면 막는다', () => {
    const base = town();
    assert.equal(code(canBuyRaidWire({ ...base, buildings: { ...base.buildings, farm: 0 } })), 'wire.noFarm');
    const farm = { ...base, buildings: { ...base.buildings, farm: 1 } };
    assert.equal(code(canBuyRaidWire({ ...farm, raidWire: RAID_WIRE_MAX })), 'wire.full');
    assert.equal(code(canBuyRaidWire({ ...farm, gold: 0 })), 'market.notEnoughGold');
    assert.equal(code(canBuyRaidWire(farm)), 'ok');
  });

  it('PUT으로 철조망을 우겨도 서버 값이 남는다', () => {
    const current = town();
    assert.equal(guardServerOwned({ ...current, raidWire: 50 }, current).raidWire, undefined);
  });
});
