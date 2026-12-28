/**
 * 대장간 연구 회귀 (2026-11-28 기획자 확정 — `history/2026-11-28d_대장간연구개편_2_연구.md`).
 *
 * 여기서 고정하는 것.
 *  - **레벨마다 셋 중 하나** (2026-12-14 기획자 — 태학과 같은 결) — 후보는 해금 레벨이 그 레벨인 병기 셋, 몫은 1
 *  - **연구 초기화**(금화 10) — 전부 비우고, 전에 끝냈던 레벨까지는 기다림 없이 끝난다
 *  - **차례로** — 앞 레벨을 끝내야 다음, 대장간 레벨이 모자라면 잠긴다
 *  - **동시에 하나 · 1시간 · 취소 가능 · 무료** — 취소하면 그 레벨을 다시 고른다
 *  - **진열은 축하를 본 뒤** — 거두면 `notice`, `applyAckForge`가 비우면 `forgeShelf`에 오른다
 *  - **되접기** — 옛 자루 · 주문은 보관함의 낱개로, 연구 상태는 모양이 어긋난 줄만 버린다, 두 번 지나도 같다
 *  - **`forge`는 서버 소유** — `PUT`으로 「끝났다」를 적어도 서버 값이 남는다
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { EQUIPMENT } from '@samchess/data';
import {
  FORGE_MAX_LEVEL, FORGE_RESEARCH_MS, FORGE_RESET_GOLD, applyAckForge, applyResetForge, canResetForge, applyCancelForgeResearch, applyStartForgeResearch,
  canStartForgeResearch, collectForgeResearch, createProfile, forgeCandidates, forgeQuota, forgeResearchRemainingMs,
  forgeShelf, guardServerOwned, migrateProfile, nextForgeResearch, researchedWeapons, syncCity,
} from '../src/index.ts';
import type { PlayerProfile } from '../src/index.ts';

const T0 = 1_700_000_000_000;
const H = FORGE_RESEARCH_MS;

function smith(forgeLv = 5, over: Partial<PlayerProfile> = {}): PlayerProfile {
  const p = createProfile('대장간성', 3);
  return { ...p, buildings: { ...p.buildings, forge: forgeLv }, ...over };
}

/** 다음 레벨의 후보 앞에서부터 몫만큼 골라 연구하고 끝까지 거둔 뒤 축하를 본다 */
function finishNext(p: PlayerProfile, at: number): PlayerProfile {
  const next = nextForgeResearch(p);
  assert.equal(next.state, 'open');
  const level = (next as { level: number }).level;
  const pick = forgeCandidates(p, level).slice(0, forgeQuota(level)).map((e) => e.id);
  return applyAckForge(collectForgeResearch(applyStartForgeResearch(p, pick, at), at + H));
}

describe('몫과 후보', () => {
  it('몫은 레벨마다 1 — 다섯 레벨을 끝내면 병기 다섯', () => {
    assert.deepEqual([1, 2, 3, 4, 5].map(forgeQuota), [1, 1, 1, 1, 1]);
    assert.deepEqual([0, 6].map(forgeQuota), [0, 0]);
    assert.equal(FORGE_MAX_LEVEL, 5);
  });

  it('후보는 그 레벨에서 열리는 병기 셋 — 앞에서 안 고른 것은 남지 않는다', () => {
    let p = smith();
    const counts: number[] = [];
    for (let i = 0; i < 5; i++) {
      const level = (nextForgeResearch(p) as { level: number }).level;
      const cands = forgeCandidates(p, level);
      counts.push(cands.length);
      assert.ok(cands.every((e) => e.unlockLevel === level));
      p = finishNext(p, T0 + i * 2 * H);
    }
    assert.deepEqual(counts, [3, 3, 3, 3, 3]);
    assert.equal(researchedWeapons(p).size, 5, 'Lv5까지 끝내면 다섯');
    assert.equal(nextForgeResearch(p).state, 'allDone');
    assert.equal(forgeShelf(p, T0).length, 5);
  });

  it('고른 수가 하나가 아니거나 후보가 아니면 거부한다', () => {
    const p = smith();
    const [a, b] = forgeCandidates(p, 1);
    const code = (r: ReturnType<typeof canStartForgeResearch>) => (r.ok ? 'ok' : r.code);
    assert.equal(code(canStartForgeResearch(p, [], T0)), 'forge.count');
    assert.equal(code(canStartForgeResearch(p, [a!.id, b!.id], T0)), 'forge.count');
    assert.equal(code(canStartForgeResearch(p, [a!.id, a!.id], T0)), 'forge.count', '겹침');
    const lv2 = EQUIPMENT.find((e) => e.unlockLevel === 2)!;
    assert.equal(code(canStartForgeResearch(p, [lv2.id], T0)), 'forge.notCandidate', 'Lv1 몫에 Lv2 병기');
    assert.equal(code(canStartForgeResearch(p, ['no-such'], T0)), 'forge.unknown');
    assert.equal(code(canStartForgeResearch(p, [a!.id], T0)), 'ok');
    const two = finishNext(p, T0);
    assert.equal(code(canStartForgeResearch(two, [b!.id], T0)), 'forge.notCandidate', 'Lv1에서 안 고른 것은 Lv2에 없다');
  });
});

describe('연구 초기화', () => {
  it('금화 10을 내고 전부 비운다 — 끝냈던 레벨까지는 기다림 없이, 그 위는 다시 기다린다', () => {
    const p = finishNext(finishNext(smith(5, { gold: 30 }), T0), T0 + 2 * H);
    const reset = applyResetForge(p, T0);
    assert.equal(reset.gold, 30 - FORGE_RESET_GOLD);
    assert.deepEqual(reset.forge, { done: [], instantUntil: 2 });
    assert.deepEqual(forgeShelf(reset, T0), [], '진열대에서 내려간다');
    const [, other] = forgeCandidates(reset, 1);
    const now = applyStartForgeResearch(reset, [other!.id], T0 + 9 * H);
    assert.equal(now.forge?.research, undefined, 'Lv1은 즉시');
    assert.deepEqual(now.forge?.done, [{ level: 1, items: [other!.id], doneAt: T0 + 9 * H }]);
    assert.deepEqual(now.forge?.notice, [other!.id], '축하는 똑같이 뜬다');
    const lv2 = applyStartForgeResearch(applyAckForge(now), [forgeCandidates(now, 2)[2]!.id], T0 + 9 * H);
    assert.equal(lv2.forge?.research, undefined, 'Lv2도 즉시');
    const lv3 = applyStartForgeResearch(applyAckForge(lv2), [forgeCandidates(lv2, 3)[0]!.id], T0 + 9 * H);
    assert.equal(lv3.forge?.research?.level, 3, 'Lv3은 전에 안 끝냈으니 기다린다');
    assert.deepEqual(migrateProfile(JSON.parse(JSON.stringify(lv3)))!.forge, lv3.forge, '되접기를 지나도 남는다');
  });

  it('되돌릴 것이 없거나 금화가 모자라면 거부한다', () => {
    const code = (r: ReturnType<typeof canResetForge>) => (r.ok ? 'ok' : r.code);
    assert.equal(code(canResetForge(smith(0, { gold: 99 }), T0)), 'forge.notBuilt');
    assert.equal(code(canResetForge(smith(5, { gold: 99 }), T0)), 'forge.nothing');
    const done = finishNext(smith(5, { gold: FORGE_RESET_GOLD - 1 }), T0);
    assert.equal(code(canResetForge(done, T0)), 'forge.gold');
    assert.equal(code(canResetForge({ ...done, gold: FORGE_RESET_GOLD }, T0)), 'ok');
    const going = applyStartForgeResearch(smith(5, { gold: 10 }), [forgeCandidates(smith(), 1)[0]!.id], T0);
    assert.deepEqual(applyResetForge(going, T0).forge, { done: [] }, '진행 중이던 것만 있으면 즉시 몫이 없다');
  });
});

describe('차례 · 진행 · 취소', () => {
  it('대장간이 없으면 notBuilt, 레벨이 모자라면 locked', () => {
    assert.equal(nextForgeResearch(smith(0)).state, 'notBuilt');
    const p = finishNext(smith(1), T0);
    assert.deepEqual(nextForgeResearch(p), { state: 'locked', level: 2 });
    const pick = forgeCandidates(p, 2).slice(0, 1).map((e) => e.id);
    const r = canStartForgeResearch(p, pick, T0);
    assert.equal(r.ok === false && r.code, 'forge.locked');
  });

  it('동시에 하나 — 1시간 뒤 거두고, 그 전에는 같은 객체', () => {
    const p = smith();
    const id = forgeCandidates(p, 1)[0]!.id;
    const going = applyStartForgeResearch(p, [id], T0);
    assert.deepEqual(nextForgeResearch(going), { state: 'researching', level: 1, items: [id] });
    const busy = canStartForgeResearch(going, [id], T0);
    assert.equal(busy.ok === false && busy.code, 'forge.busy');
    assert.equal(forgeResearchRemainingMs(going, T0 + 1000), H - 1000);
    assert.equal(collectForgeResearch(going, T0 + H - 1), going);
    const done = syncCity(going, T0 + H + 5);
    assert.deepEqual(done.forge, { done: [{ level: 1, items: [id], doneAt: T0 + H }], notice: [id] });
  });

  it('취소는 무료이고 그 레벨을 다시 고른다 — 끝난 연구는 취소가 아니다', () => {
    const p = smith();
    const [a, b] = forgeCandidates(p, 1);
    const going = applyStartForgeResearch(p, [a!.id], T0);
    const back = applyCancelForgeResearch(going, T0 + 10);
    assert.deepEqual(nextForgeResearch(back), { state: 'open', level: 1 });
    assert.equal(back.gold, p.gold);
    assert.equal(canStartForgeResearch(back, [b!.id], T0).ok, true);
    assert.throws(() => applyCancelForgeResearch(going, T0 + H), /이미 끝난/);
    assert.throws(() => applyCancelForgeResearch(p, T0), /진행 중인 연구가 없/);
  });
});

describe('진열 — 축하를 본 뒤부터', () => {
  it('거둔 병기는 notice에 있고 진열대에 없다. 축하를 보면 오른다', () => {
    const p = smith();
    const id = forgeCandidates(p, 1)[0]!.id;
    const done = collectForgeResearch(applyStartForgeResearch(p, [id], T0), T0 + H);
    assert.ok(researchedWeapons(done).has(id));
    assert.deepEqual(forgeShelf(done, T0), []);
    const seen = applyAckForge(done);
    assert.deepEqual(forgeShelf(seen, T0).map((e) => e.id), [id]);
    assert.equal(applyAckForge(seen), seen, '볼 것이 없으면 같은 객체');
  });
});

describe('되접기 · 서버 소유', () => {
  it('옛 자루 · 진행 중이던 제조는 보관함의 낱개가 되고 두 번 지나도 같다', () => {
    const raw = {
      ...smith(),
      forgeOwned: { 'dae-gam-do#1': 'gwan-u', 'dae-gam-do#2': null, 'su-geuk': null, 'no-such#1': null },
      forgeOrder: { equipmentId: 'du-mu', startedAt: T0 },
      marketOwned: { 'dae-gam-do': 1 },
    };
    const once = migrateProfile(JSON.parse(JSON.stringify(raw)))!;
    assert.deepEqual(once.marketOwned, { 'dae-gam-do': 3, 'su-geuk': 1, 'du-mu': 1 });
    assert.equal('forgeOwned' in once, false);
    assert.equal('forgeOrder' in once, false);
    assert.deepEqual(migrateProfile(JSON.parse(JSON.stringify(once))), once);
  });

  it('연구 상태는 JSON 왕복을 지나도 남고, 모양이 어긋난 줄만 버린다', () => {
    const p = finishNext(finishNext(smith(), T0), T0 + 2 * H);
    const going = applyStartForgeResearch(p, forgeCandidates(p, 3).slice(0, 1).map((e) => e.id), T0 + 4 * H);
    assert.deepEqual(migrateProfile(JSON.parse(JSON.stringify(going)))!.forge, going.forge);

    const lv5 = EQUIPMENT.find((e) => e.unlockLevel === 5)!.id;
    const broken = migrateProfile({
      ...JSON.parse(JSON.stringify(smith())),
      forge: {
        done: [
          { level: 1, items: ['dae-gam-do'], doneAt: T0 },
          { level: 2, items: [lv5, 'su-geuk'], doneAt: T0 },          // Lv2 몫에 Lv5 병기 — 버린다
          { level: 3, items: ['dae-gam-do', 'su-geuk', 'du-mu'], doneAt: T0 },   // 앞 줄과 겹친다 — 버린다
        ],
        notice: ['dae-gam-do', lv5],
      },
    })!;
    assert.deepEqual(broken.forge, { done: [{ level: 1, items: ['dae-gam-do'], doneAt: T0 }], notice: ['dae-gam-do'] });
  });

  it('PUT으로 「끝났다」를 적어도 서버 값이 남는다', () => {
    const current = smith();
    const greedy: PlayerProfile = { ...current, forge: { done: [{ level: 1, items: ['bang-cheon-hwa-geuk'], doneAt: 0 }] } };
    assert.equal(guardServerOwned(greedy, current).forge, undefined);
  });
});
