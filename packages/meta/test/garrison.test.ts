/**
 * 수비군 (2026-10-27, `garrison.ts` · GDD §8.8 단계 1 · 2026-11-14 부대 개편).
 *
 * 여기서 고정하는 것 다섯.
 *  - **수비대 칸이 곧 수비군**이다 — 공격대는 수비군이 아니고, 수비대가 성립하지 않으면(장수가 빠졌다) 수비군이 없다
 *  - **수비군이 서야 출정**한다 — 수비대를 비우면 다시 잠긴다 (2026-11-30 부대 통합 — 그전에는 두 모드 모두)
 *  - **스냅샷**은 시각 없는 전투력 · 북군 배치 프리셋 · 기본 방침 · 부대 이름은 도시 이름
 *  - **보초병은 수비군에 들 수 없다** — 부대에 넣는 순간 농지에서 빠진다 · 공격대와 수비대도 장수를 함께 못 쓴다
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { OfficerId } from '@samchess/rules';
import {
  SORTIE_TUTORIALS, GARRISON_SIDE, addSquad, clearSquad, createProfile, defaultSquadCells, garrisonGate, garrisonOf,
  garrisonSnapshot, guardsOf, initialBuildings, isGarrison, officerDuty, setGuards, squadAt, squadSlot,
  resolvePolicy, rosterPower, sortieGate, toRosterEntries, withDeployment,
} from '../src/index.ts';
import type { PlayerProfile, RosterPick } from '../src/index.ts';
import { withGarrisons } from './fixtures.ts';

const O = (id: string): OfficerId => id as OfficerId;

/** 기본 셋을 끝냈고 부대는 없는 계정 */
const fresh = (): PlayerProfile => ({ ...createProfile('수비성', 11), tutorial: { done: [...SORTIE_TUTORIALS] } });

describe('수비군 — 수비대 칸이 곧 수비군', () => {
  it('부대가 없으면 없다', () => {
    assert.equal(garrisonOf(fresh()), null);
  });

  it('수비대가 수비군이고 공격대는 아니다', () => {
    const p = withGarrisons(fresh());
    assert.equal(garrisonOf(p)?.id, squadSlot('defense'));
    assert.equal(garrisonOf(p)?.id, 'def');
    assert.ok(isGarrison(p, squadAt(p, 'defense')!));
    assert.ok(!isGarrison(p, squadAt(p, 'attack')!));
  });

  it('공격대만 있으면 수비군이 없다 — 공격대로 물러나지 않는다', () => {
    const onlyAttack = clearSquad(withGarrisons(fresh()), 'def');
    assert.equal(garrisonOf(onlyAttack), null);
  });

  it('수비대가 성립하지 않게 되면(장수가 계정에서 빠졌다 · 덜 찼다) 수비군이 없다', () => {
    const p = withGarrisons(fresh());
    const lost = squadAt(p, 'defense')!.picks[1]!.officer;
    const { [lost]: _gone, ...roster } = p.roster;
    assert.equal(garrisonOf({ ...p, roster }), null);
    const two = { ...p, squads: p.squads.map((s) => (s.role === 'defense' ? { ...s, picks: s.picks.slice(0, 2) } : s)) };
    assert.equal(garrisonOf(two), null, '2명은 판에 못 선다');
  });

  it('4명 · 5명 수비대도 수비군이다', () => {
    for (const n of [4, 5]) {
      const p = withGarrisons(fresh(), { defense: n });
      assert.equal(garrisonOf(p)?.picks.length, n);
      assert.equal(garrisonSnapshot(p)?.entries.length, n);
    }
  });
});

describe('출정 조건 — 수비군이 서야 한다', () => {
  it('수비대가 없으면 막히고, 서면 열린다', () => {
    const none = garrisonGate(fresh());
    assert.equal(!none.ok && none.code, 'sortie.noGarrison');
    assert.deepEqual(garrisonGate(withGarrisons(fresh())), { ok: true });
    assert.deepEqual(sortieGate(withGarrisons(fresh())), { ok: true });
  });

  it('공격대만 채우면 잠겨 있다 · 수비대를 비우면 다시 잠긴다', () => {
    const p = fresh();
    const picks = squadAt(withGarrisons(p), 'attack')!.picks;
    const attackOnly = addSquad(p, { role: 'attack', picks }).profile;
    assert.equal(garrisonGate(attackOnly).ok, false);
    const cleared = garrisonGate(clearSquad(withGarrisons(fresh()), 'def'));
    assert.equal(!cleared.ok && cleared.code, 'sortie.noGarrison');
  });
});

describe('스냅샷 — 공성전의 상대가 이 값으로 선다', () => {
  it('시각 없는 명단 · 전투력, 기본 방침', () => {
    const p = withGarrisons(fresh());
    const squad = garrisonOf(p)!;
    const snap = garrisonSnapshot(p)!;
    const entries = toRosterEntries(p, squad.picks);
    assert.equal(snap.squadId, squad.id);
    assert.equal(snap.squadName, p.cityName, '남에게 보이는 부대 이름은 도시 이름이다(아이디가 곧 부대명, 2026-11-14)');
    assert.deepEqual(snap.entries, entries);
    assert.equal(snap.power, rosterPower(entries));
    assert.deepEqual(snap.policy, resolvePolicy(p, squad), '방침은 판에 싣는 값(풀린 것)이다 — 단계 6');
    assert.equal(snap.policy.stances.King, 'hold', '손대지 않은 부대는 기본 — King 수성');
    // 북군 배치 프리셋이 없으면 부대의 기본 배치(King 가운데, 2026-11-18) — 엔진의 기본 배치가 아니다
    assert.deepEqual(snap.deploy, defaultSquadCells('P2', squad.picks).map((c) => ({ unit: `P2-${c.piece}`, pos: { x: c.x, y: c.y } })));
  });

  it('북군 배치 프리셋을 싣는다 — 남군 것이 아니라', () => {
    const p = withGarrisons(fresh());
    const squad = garrisonOf(p)!;
    assert.equal(GARRISON_SIDE, 'P2');
    // 기본과 다른 북군 배치 — 첫 두 장수의 자리를 맞바꾼다(기본과 같으면 이 검사는 아무것도 안 본다)
    const base = defaultSquadCells('P2', squad.picks);
    const cells = base.map((c, i) => (i < 2 ? { ...c, x: base[1 - i]!.x } : c));
    const placed = { ...p, squads: p.squads.map((s) => (s.id === squad.id ? withDeployment(s, 'P2', cells) : s)) };
    const snap = garrisonSnapshot(placed)!;
    assert.deepEqual(snap.deploy, cells.map((c) => ({ unit: `P2-${c.piece}`, pos: { x: c.x, y: c.y } })));
    const southOnly = { ...p, squads: p.squads.map((s) => (s.id === squad.id ? withDeployment(s, 'P1', defaultSquadCells('P1', squad.picks)) : s)) };
    assert.deepEqual(garrisonSnapshot(southOnly)!.deploy?.map((d) => d.pos.y), [2, 2, 2], '남군 것만 있으면 북군은 기본 배치');
  });
});

describe('한 장수는 한 자리에만 — 보초병 · 공격대 · 수비대 (2026-11-30 부대 통합)', () => {
  it('보초병을 수비대에 넣으면 농지에서 빠진다', () => {
    let p: PlayerProfile = { ...fresh(), buildings: { ...initialBuildings(), farm: 3 } };
    const king = Object.keys(p.roster).find((id) => id !== 'heon-je') as OfficerId;
    p = setGuards(p, [{ piece: 'King', officer: king }]);
    assert.deepEqual(guardsOf(p).map((g) => g.officer), [O(king)]);
    const rest = (Object.keys(p.roster) as OfficerId[]).filter((id) => id !== king).slice(0, 2);
    const picks: RosterPick[] = [{ piece: 'King', officer: king }, { piece: 'Rock', officer: rest[0]! }, { piece: 'Bishop', officer: rest[1]! }];
    p = addSquad(p, { role: 'defense', picks }).profile;
    assert.ok(garrisonOf(p)!.picks.some((x) => x.officer === king), '보초병이던 장수가 수비군에 들었다 — 아니면 이 검사는 아무것도 안 본다');
    // **저장된 칸**을 본다 — `guardsOf()`는 부대 장수를 어차피 걸러 내서 빼 가지 않아도 통과한다(CLAUDE.md 「농지」 교훈)
    assert.deepEqual(p.farmGuards ?? [], [], '보초병 칸에 수비군 장수가 남았다');
    assert.equal(officerDuty(p, king), 'defense');
  });

  it('withGarrisons의 두 부대는 장수가 안 겹친다', () => {
    const p = withGarrisons(fresh(), { attack: 5, defense: 5 });
    const atk = new Set(squadAt(p, 'attack')!.picks.map((x) => x.officer));
    assert.ok(squadAt(p, 'defense')!.picks.every((x) => !atk.has(x.officer)));
  });
});
