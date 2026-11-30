/**
 * 부대 편성 · 배치 프리셋 회귀 (2026-08-18, 작업계획 §3-E · pptx 42·43쪽 · 2026-11-30 부대 통합)
 *
 * **완료 조건을 그대로 옮긴 것이다.**
 *  1. 부대 칸 — 공격대 · 수비대 하나씩(`atk` · `def`), 이름 없음, 각각 3 ~ 5명 (2026-11-30 부대 통합 — 그전에는 3v3 · 5v5 × 둘의 넷)
 *  2. **한 장수는 한 자리에만** — 공격대 · 수비대 · 농지 파수꾼 사이에 겹치지 않고, 저장하는 쪽이 빼 온다
 *  3. **저장된 부대가 `createBattle`도 통과하는가** ← 편성 검증과 룰 엔진이 갈리면 안 된다
 *  4. **부대는 장수를 가리킬 뿐이다** — 레벨업·재설계가 부대에 곧바로 반영되는가 (2026-09-16)
 *  5. **어긋난 배치가 화면을 깨지 않고 물러나는가** (`null`, 던지지 않는다)
 *  6. **저장 형식 v9** — 칸 둘을 읽고, v8 이하의 부대는 버린다(기획자 결정 3)
 *
 * 전부 **화면에 안 뜨는 종류**다. 레벨이 안 따라온 것은 전투에 들어가야 드러나고,
 * 어긋난 배치는 「어라, 기본 배치네」로만 보인다.
 */

import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { officerByName } from '@samchess/data';
import { createBattle, deployZone, inZone } from '@samchess/rules';
import type { OfficerId, PieceType, Side } from '@samchess/rules';
import {
  PROFILE_VERSION, SQUAD_SLOTS, addCard, addSquad, applyLevelUp, applyRespec, attackSquadOf,
  cardsToLevelUp, clearSquad, createProfile, defaultSquadCells, dutyMoves, garrisonOf, guardsOf, initialBuildings, isDeployable,
  migrateProfile, newInstance, officerDuty, releaseOfficers, setGuards, slotOf, squadAt, squadById, squadDeployment, squadLabelKo, squadSlot,
  squadPower, squadRow, squadsOf, statPicksOf, statsOf, tacticsOf, toRosterEntries, recentSquads, remapDeployment,
  saveSquadSlot, squadStateAt, updateSquad, validateSquad, withDeployment,
} from '../src/index.ts';
import type { PlayerProfile, RosterPick, Squad, SquadDraft, SquadRole } from '../src/index.ts';

/** 열 명 — 공격대 다섯 · 수비대 다섯을 겹치지 않게 짤 수 있다 */
const NAMES = ['관우', '장비', '조운', '황충', '마초', '위연', '제갈량', '방통', '법정', '강유'] as const;
const ID = (name: string): OfficerId => officerByName.get(name)!.id as OfficerId;
const PIECES: PieceType[] = ['King', 'Rock', 'Bishop', 'Knight', 'Queen', 'Pawn'];

/** 열 명을 보유한 계정. 부대 검증에 필요한 것은 「보유하고 있는가」뿐이다 */
function base(): PlayerProfile {
  const p = createProfile('시험성', 7);
  return {
    ...p,
    roster: Object.fromEntries(NAMES.map((n) => [ID(n), newInstance(ID(n))])),
    cards: {},
  };
}

/** `n`명 구성 — 기물과 장수의 짝뿐이다. `from`번째 장수부터(두 부대를 겹치지 않게 짤 때 5) */
function picksOf(n: number, from = 0): RosterPick[] {
  return NAMES.slice(from, from + n).map((name, i) => ({ piece: PIECES[i]!, officer: ID(name) }));
}

/** 공격대는 앞의 장수들, 수비대는 뒤의 장수들 — 겹치지 않는다 */
const draft = (role: SquadRole = 'attack', n = 3): SquadDraft =>
  ({ role, picks: picksOf(n, role === 'attack' ? 0 : 5) });

/** 한 장수를 Lv까지 정상 성장으로 올린다 */
function raise(profile: PlayerProfile, officer: OfficerId, to: number): PlayerProfile {
  // 장수 상한 = 도시 레벨 (2026-09-14) — 올릴 레벨만큼 도시를 세워 둔다
  let p = { ...profile, cityLevel: Math.max(profile.cityLevel, to) };
  for (let lv = 1; lv < to; lv++) {
    p = addCard(p, officer, cardsToLevelUp(lv)!);
    p = applyLevelUp(p, officer, lv % 2 === 0 ? 'hp' : 'at', lv % 3 === 0 ? 'illusion' : 'support');
  }
  return p;
}

// ── 1. 칸 둘 — 공격대 · 수비대 하나씩 (2026-11-30 부대 통합) ──

describe('부대 칸', () => {
  it('칸은 둘이고 차례는 공격 · 수비 — 목록 판의 차례다', () => {
    assert.deepEqual(SQUAD_SLOTS.map((x) => x.id), ['atk', 'def']);
    for (const x of SQUAD_SLOTS) {
      assert.equal(squadSlot(x.role), x.id);
      assert.deepEqual(slotOf(x.id), { role: x.role });
    }
    assert.equal(slotOf('초전박살'), null, '개편 전 이력 줄의 부대 이름은 칸이 아니다');
    assert.equal(slotOf('def-5v5'), null, '옛 칸 id(2026-11-14 ~ 11-30)도 칸이 아니다');
    assert.equal(squadLabelKo('def'), '수비대');
    assert.equal(squadLabelKo('atk-3v3'), 'atk-3v3', '칸 id가 아니면 받은 글자 그대로');
  });

  it('채우면 id가 칸이고 역할이 붙는다 — 이름은 없다', () => {
    const made = addSquad(base(), draft('defense', 5));
    assert.equal(made.squad.id, 'def');
    assert.equal(made.squad.role, 'defense');
    assert.equal('name' in made.squad, false);
    assert.equal('mode' in made.squad, false, '모드는 2026-11-30에 없어졌다');
    assert.equal(squadAt(made.profile, 'defense')?.id, 'def');
    assert.equal(squadAt(made.profile, 'attack'), undefined);
  });

  it('찬 칸은 다시 채울 수 없다 — 고치는 것은 `updateSquad`', () => {
    const p = addSquad(base(), draft()).profile;
    assert.throws(() => addSquad(p, draft()), /이미 찬 칸/);
    assert.equal(addSquad(p, draft('defense')).profile.squads.length, 2, '다른 칸은 된다');
  });

  it('비우면 그 칸만 빈다 — 다시 채우면 새 부대(전적 없음)', () => {
    let p = addSquad(base(), draft()).profile;
    p = { ...p, squads: p.squads.map((s) => ({ ...s, record: { siege: { plays: 1, wins: 1, losses: 0, draws: 0, kills: 0, points: 10 } } })) };
    p = addSquad(p, draft('defense')).profile;
    p = clearSquad(p, 'atk');
    assert.deepEqual(p.squads.map((s) => s.id), ['def']);
    const again = addSquad(p, draft()).squad;
    assert.deepEqual(again.record, {});
  });

  it('고쳐도 칸 · 전적 · 방침은 그대로 — 구성만 바뀌고, 인원도 바뀔 수 있다(3 → 5)', () => {
    let p = addSquad(base(), draft('defense')).profile;
    p = { ...p, squads: p.squads.map((s) => ({ ...s, policy: { stances: { King: 'hold' } } })) } as PlayerProfile;
    p = updateSquad(p, 'def', { picks: picksOf(5, 5) });
    const after = squadById(p, 'def')!;
    assert.equal(after.role, 'defense');
    assert.deepEqual(after.policy, { stances: { King: 'hold' } });
    assert.equal(after.picks.length, 5);
    assert.equal(squadStateAt(p, 'defense'), 'done');
  });

  it('공격대는 성립할 때만 — 장수가 빠지면 `attackSquadOf`가 `null`', () => {
    const p = addSquad(base(), draft()).profile;
    assert.equal(attackSquadOf(p)?.id, 'atk');
    const { [ID('관우')]: _gone, ...roster } = p.roster;
    assert.equal(attackSquadOf({ ...p, roster }), null);
  });

  it('목록은 칸 차례다', () => {
    let p = base();
    p = addSquad(p, draft('defense', 5)).profile;
    p = addSquad(p, draft()).profile;
    assert.deepEqual(squadsOf(p).map((s) => s.id), ['atk', 'def']);
  });
});

// ── 2. 인원 3 ~ 5명 · 덜 찬 부대 ─────────────────────────────────

describe('부대 인원 — 3 ~ 5명 (2026-11-30 부대 통합)', () => {
  it('3 · 4 · 5명은 성립하고 엔진도 받는다 — 인원이 다른 두 부대가 맞붙어도', () => {
    for (const n of [3, 4, 5]) {
      const made = addSquad(base(), draft('attack', n));
      assert.equal(validateSquad(made.profile, made.squad).ok, true, `${n}명`);
      assert.equal(squadStateAt(made.profile, 'attack'), 'done');
      assert.notEqual(squadPower(made.profile, made.squad), null);
      for (const theirs of [3, 5]) {
        assert.doesNotThrow(() => createBattle({
          matchId: 't', seed: 1,
          rosters: { P1: toRosterEntries(made.profile, made.squad.picks), P2: toRosterEntries(made.profile, picksOf(theirs, 5)) },
        }), `${n} 대 ${theirs}`);
      }
    }
  });

  it('2명은 저장되지만 판에 안 선다 · 6명은 저장도 안 된다', () => {
    const p = base();
    const two = addSquad(p, { role: 'attack', picks: picksOf(2) }).profile;
    assert.equal(squadStateAt(two, 'attack'), 'partial');
    assert.equal(attackSquadOf(two), null);
    assert.match((() => { const r = validateSquad(p, { picks: picksOf(2) }); return r.ok ? '' : r.reason; })(), /3 ~ 5명/);
    assert.equal(new Set(picksOf(6).map((x) => x.officer)).size, 6, '여섯이 실제로 다른 장수다 — 아니면 겹침을 보는 검사다');
    assert.throws(() => addSquad(p, { role: 'attack', picks: picksOf(6) }), /5명까지/);
  });

  it('4명 부대의 기본 배치 — 서로 다른 네 칸이 구역 안에 서고 그대로 저장할 수 있다', () => {
    const made = addSquad(base(), draft('attack', 4));
    for (const side of ['P1', 'P2'] as Side[]) {
      const cells = defaultSquadCells(side, made.squad.picks);
      assert.equal(cells.length, 4);
      assert.equal(new Set(cells.map((c) => `${c.x},${c.y}`)).size, 4, '칸이 겹친다');
      for (const c of cells) assert.ok(inZone(deployZone(side), { x: c.x, y: c.y }), `${side} ${c.piece}`);
      assert.ok(isDeployable(made.profile, made.squad, side, cells));
    }
  });

  it('덜 찬 부대는 저장되지만 판에 안 선다 — 겹치는 장수는 저장도 안 된다 (2026-11-17)', () => {
    const p = base();
    const noKing: SquadDraft = { role: 'attack', picks: picksOf(3).slice(1) };
    assert.equal(validateSquad(p, noKing).ok, false);
    const saved = addSquad(p, noKing).profile;
    assert.equal(squadStateAt(saved, 'attack'), 'partial');
    assert.equal(attackSquadOf(saved), null, '덜 찬 공격대는 출정 · 매칭에 안 선다');
    assert.equal(squadPower(saved, saved.squads[0]!), null);
    assert.equal(squadStateAt(addSquad(p, draft()).profile, 'attack'), 'done');
    assert.equal(squadStateAt(p, 'attack'), 'empty');
    assert.throws(() => addSquad(p, { role: 'attack', picks: [] }), /한 명도/);

    const dupe: SquadDraft = {
      role: 'attack',
      picks: [
        { piece: 'King', officer: ID('관우') },
        { piece: 'Rock', officer: ID('관우') },
        { piece: 'Bishop', officer: ID('장비') },
      ],
    };
    const said = validateSquad(p, dupe);
    assert.equal(said.ok, false);
    assert.match(said.ok ? '' : said.reason, /같은 장수/);
    assert.throws(() => addSquad(p, dupe), /두 자리/);
  });

  it('`saveSquadSlot` — 빈 칸은 채우고 찬 칸은 갈고 부대원이 없으면 비운다 · 방침은 수비대만 (2026-11-17)', () => {
    let p = base();
    p = saveSquadSlot(p, { role: 'defense', picks: picksOf(2, 5) }, 5);
    assert.equal(squadStateAt(p, 'defense'), 'partial');
    assert.equal(p.squads[0]!.createdAt, 5);
    const policy = { stances: { King: 'hold' } } as unknown as NonNullable<Squad['policy']>;
    p = saveSquadSlot(p, { role: 'defense', picks: picksOf(3, 5), policy });
    assert.equal(squadStateAt(p, 'defense'), 'done');
    assert.deepEqual(p.squads[0]!.policy, policy);
    assert.equal(p.squads[0]!.createdAt, 5, '갈아 끼워도 만든 시각은 남는다');
    p = saveSquadSlot(p, { role: 'attack', picks: picksOf(3), policy });
    assert.equal(squadAt(p, 'attack')!.policy, undefined, '공격대는 방침을 안 든다');
    p = saveSquadSlot(p, { role: 'defense', picks: [] });
    assert.equal(squadStateAt(p, 'defense'), 'empty');
  });
});

// ── 3. 한 장수는 한 자리에만 ★ (2026-11-30 부대 통합, 기획자 결정 ④ — 확인창 뒤 빼 온다) ──

describe('한 장수는 공격대 · 수비대 · 파수꾼 중 한 곳에만', () => {
  /** 수비대 다섯(5 ~ 9번 장수) — 북군 배치 · 전적 · 방침을 단 채로 */
  function withDefense(): PlayerProfile {
    let p = addSquad(base(), draft('defense', 5)).profile;
    const cells = defaultSquadCells('P2', squadAt(p, 'defense')!.picks);
    p = {
      ...p,
      squads: p.squads.map((s) => ({
        ...withDeployment(s, 'P2', cells),
        record: { siege: { plays: 2, wins: 1, draws: 0, losses: 1, kills: 3, points: 40 } },
        policy: { stances: { King: 'hold' } },
      })),
    } as PlayerProfile;
    return p;
  }

  it('공격대를 저장하면 수비대에서 그 장수가 빠진다 — 그 기물의 배치 칸도, 전적 · 방침은 남는다', () => {
    const p = withDefense();
    const taken = squadAt(p, 'defense')!.picks[1]!;   // 수비대의 Rock(제갈량)
    const atkPicks: RosterPick[] = [...picksOf(2), { piece: 'Bishop', officer: taken.officer }];
    assert.deepEqual(dutyMoves(p, 'attack', atkPicks.map((x) => x.officer)), [{ officer: taken.officer, from: 'defense' }]);

    const after = saveSquadSlot(p, { role: 'attack', picks: atkPicks });
    const def = squadAt(after, 'defense')!;
    assert.equal(def.picks.length, 4);
    assert.ok(!def.picks.some((x) => x.officer === taken.officer));
    assert.deepEqual(def.deploy.P2!.map((c) => c.piece).sort(), def.picks.map((x) => x.piece).sort(), '빠진 기물의 칸도 빠진다');
    assert.equal(def.record.siege?.wins, 1, '전적은 남는다');
    assert.deepEqual(def.policy, { stances: { King: 'hold' } }, '방침은 남는다');
    assert.equal(officerDuty(after, taken.officer), 'attack');
    // 넷이 남았으니 아직 수비군이다 — 남은 배치도 그대로 깔린다
    assert.ok(garrisonOf(after));
    assert.notEqual(squadDeployment(after, def, 'P2'), null);
  });

  it('빠져서 2명이 되면 덜 찬 수비대 — 수비군이 없어진다', () => {
    let p = addSquad(base(), draft('defense', 3)).profile;
    const one = squadAt(p, 'defense')!.picks[2]!.officer;
    p = saveSquadSlot(p, { role: 'attack', picks: [...picksOf(2), { piece: 'Bishop', officer: one }] });
    assert.equal(squadStateAt(p, 'defense'), 'partial');
    assert.equal(garrisonOf(p), null);
  });

  it('부대원이 모두 빠져도 칸은 남는다 — 전적 · 방침을 지킨다', () => {
    const p = withDefense();
    const after = saveSquadSlot(p, { role: 'attack', picks: squadAt(p, 'defense')!.picks });
    assert.deepEqual(squadAt(after, 'defense')!.picks, []);
    assert.equal(squadStateAt(after, 'defense'), 'empty');
    assert.equal(squadAt(after, 'defense')!.record.siege?.plays, 2);
  });

  it('부대를 저장하면 농지 파수꾼에서도 빠진다', () => {
    let p: PlayerProfile = { ...base(), buildings: { ...initialBuildings(), farm: 2 } };
    p = setGuards(p, [{ piece: 'King', officer: ID('관우') }, { piece: 'Rock', officer: ID('강유') }]);
    assert.deepEqual(dutyMoves(p, 'attack', picksOf(3).map((x) => x.officer)), [{ officer: ID('관우'), from: 'guard' }]);
    p = saveSquadSlot(p, draft());
    assert.deepEqual((p.farmGuards ?? []).map((g) => g.officer), [ID('강유')], '저장된 칸에서 빠졌다');
    assert.equal(officerDuty(p, ID('관우')), 'attack');
  });

  it('파수꾼을 세우면 부대에서 빠진다 — 반대 방향도 (덜 찬 부대도 저장되므로)', () => {
    let p: PlayerProfile = { ...addSquad(base(), draft('attack', 4)).profile, buildings: { ...initialBuildings(), farm: 1 } };
    const king = squadAt(p, 'attack')!.picks[0]!.officer;
    assert.deepEqual(dutyMoves(p, 'guard', [king]), [{ officer: king, from: 'attack' }]);
    p = setGuards(p, [{ piece: 'King', officer: king }]);
    assert.equal(squadAt(p, 'attack')!.picks.length, 3);
    assert.equal(squadAt(p, 'attack')!.picks.some((x) => x.officer === king), false);
    assert.deepEqual(guardsOf(p).map((g) => g.officer), [king]);
    assert.equal(attackSquadOf(p), null, 'King이 빠졌으니 공격대는 성립하지 않는다');
  });

  it('`dutyMoves` — 같은 자리 · 어디에도 없는 장수는 안 나온다', () => {
    const p = addSquad(base(), draft()).profile;
    assert.deepEqual(dutyMoves(p, 'attack', picksOf(3).map((x) => x.officer)), [], '이미 공격대');
    assert.deepEqual(dutyMoves(p, 'defense', [ID('강유')]), [], '어디에도 없다');
    assert.equal(officerDuty(p, ID('강유')), null);
  });

  it('`releaseOfficers` — 바뀐 것이 없으면 같은 객체', () => {
    const p = addSquad(base(), draft()).profile;
    assert.equal(releaseOfficers(p, [ID('강유')], 'defense'), p);
    assert.equal(releaseOfficers(p, picksOf(3).map((x) => x.officer), 'attack'), p, '지키는 자리는 안 건드린다');
  });
});

// ── 4. 저장된 부대가 `createBattle`을 통과한다 ★ ────────────────
//
// 「`validateRoster`를 통과한 편성은 `createBattle`도 받아들인다」(2026-08-04)의 확장이다.
// 부대는 **저장해 두고 나중에 꺼내는 것**이라 그동안 계정이 변한다 — 그게 이 절의 핵심이다.

describe('저장된 부대는 언제나 룰 엔진을 통과한다', () => {
  const start = (p: PlayerProfile, squad: Squad) => createBattle({
    matchId: 'test', seed: 1,
    rosters: {
      P1: toRosterEntries(p, squad.picks),
      P2: toRosterEntries(p, squad.picks.map((k) => ({ ...k }))),
    },
  });

  it('키운 장수가 든 부대', () => {
    let p = raise(base(), ID('관우'), 7);
    const made = addSquad(p, draft());
    p = made.profile;
    const entries = toRosterEntries(p, made.squad.picks);
    assert.equal(entries[0]!.level, 7);
    assert.doesNotThrow(() => start(p, made.squad));
  });

  it('**재설계로 보유 레벨이 내려가도** 그대로 통과한다 ★', () => {
    let p = raise(base(), ID('관우'), 7);
    const made = addSquad(p, draft());
    p = made.profile;

    // 둔갑천서 — 관우가 Lv1로 되감긴다. 부대는 장수를 가리킬 뿐이라 따라 내려간다
    p = applyRespec({ ...p, gold: 99 }, ID('관우'));
    assert.equal(p.roster[ID('관우')]!.level, 1);

    const squad = squadById(p, made.squad.id)!;
    const entries = toRosterEntries(p, squad.picks);
    assert.equal(entries[0]!.level, 1);
    assert.equal(entries[0]!.statPicks.length, 0);
    assert.doesNotThrow(() => start(p, squad), '여기서 던지면 화면에는 아무 표시가 없다');
    assert.notEqual(squadPower(p, squad), null);
  });

  it('보유에서 빠진 장수는 **말한다** — 눌러 담을 수 없는 종류라서다', () => {
    const made = addSquad(base(), draft());
    const p = made.profile;
    const gone: PlayerProfile = {
      ...p,
      roster: Object.fromEntries(Object.entries(p.roster).filter(([id]) => id !== ID('관우'))),
    };
    const row = squadRow(gone, made.squad);
    assert.equal(row.power, null, '성립하지 않는 부대는 전투력을 내지 않는다(던지지도 않는다)');
    assert.match(row.problem ?? '', /거느리지 않으신 장수/);
  });
});

// ── 5. 부대는 장수를 가리킬 뿐이다 ★ (2026-09-16 기획자 확정) ──────

describe('레벨업·재설계는 장수가 속한 부대에 곧바로 반영된다', () => {
  it('궁궐에서만 키워도 부대의 레벨 · 능력치 · 전투력이 따라온다 ★', () => {
    const officer = ID('관우');
    let p = base();
    const a = addSquad(p, draft('attack', 5));
    p = a.profile;
    const before = squadPower(p, a.squad)!;

    // 부대를 한 줄도 안 고치고 궁궐에서만 키운다
    p = raise(p, officer, 6);
    const row = squadRow(p, squadById(p, a.squad.id)!);
    const member = row.members.find((m) => m.officer === officer)!;
    assert.equal(member.level, 6, '부대가 레벨을 따로 들면 여기서 1이 남는다');
    assert.deepEqual(member.stats, statsOf(p.roster[officer]!));
    assert.equal(toRosterEntries(p, row.squad.picks)[0]!.level, 6);
    assert.ok(squadPower(p, squadById(p, a.squad.id)!)! > before, '전투력이 따라 오른다');
  });

  it('전투에 실리는 능력 선택·책략이 장수의 성장 스택 그대로다', () => {
    const officer = ID('관우');
    const made = addSquad(raise(base(), officer, 5), draft());
    const inst = made.profile.roster[officer]!;
    const entry = toRosterEntries(made.profile, made.squad.picks)[0]!;
    assert.deepEqual(entry.statPicks, statPicksOf(inst));
    assert.deepEqual(entry.tactics, tacticsOf(inst));
  });

  it('**편성에 `level`이 섞여 와도 읽지 않고 저장하지도 않는다** — 레벨을 자칭할 길이 없다', () => {
    const p = raise(base(), ID('관우'), 6);
    const sneaky = picksOf(3).map((k) => ({ ...k, level: 1 })) as RosterPick[];
    assert.equal(toRosterEntries(p, sneaky)[0]!.level, 6, '서버의 AI 재생 검증도 이 길을 지난다');
    const made = addSquad(p, { role: 'attack', picks: sneaky });
    assert.equal(made.squad.picks.some((k) => 'level' in k), false);
  });
});

// ── 6. 배치 프리셋 — 어긋나면 조용히 물러난다 ★ ─────────────────

describe('배치 프리셋', () => {
  const made = () => addSquad(base(), draft());

  it('기본 배치는 엔진이 세우는 그 자리다', () => {
    const { profile, squad } = made();
    for (const side of ['P1', 'P2'] as Side[]) {
      const cells = defaultSquadCells(side, squad.picks);
      const zone = deployZone(side);
      for (const c of cells) assert.ok(inZone(zone, { x: c.x, y: c.y }), `${side} ${c.piece}`);
      assert.ok(isDeployable(profile, squad, side, cells));
    }
  });

  it('저장하면 엔진의 `deploy` 의도로 펴진다 — 유닛 id는 `{진영}-{기물}`', () => {
    const { profile, squad } = made();
    const cells = defaultSquadCells('P1', squad.picks);
    const saved: Squad = { ...squad, deploy: { P1: cells, P2: null } };
    const placements = squadDeployment(profile, saved, 'P1');
    assert.notEqual(placements, null);
    assert.equal(placements!.length, 3);
    assert.deepEqual(placements!.map((p) => p.unit).sort(), ['P1-Bishop', 'P1-King', 'P1-Rock']);
    // 공격대의 북군은 남군 배치를 180° 돌린 것이다 (2026-11-18 기획자 — 사람은 언제나 남군 기준으로 둔다)
    const north = squadDeployment(profile, saved, 'P2');
    assert.deepEqual(north, cells.map((c) => ({ unit: `P2-${c.piece}`, pos: { x: 24 - c.x, y: 14 - c.y } })), '북군이 남군을 돌린 것이 아니다');
  });

  it('**공격대의 북군은 남군 배치를 돌린 것** — 옮긴 남군 배치가 그대로 따라오고, 저장된 북군 배치는 안 읽는다', () => {
    const { profile, squad } = made();
    // 기본 배치와 다른 남군 배치 — 기본값과 같은 값을 보면 아무것도 확인하지 않는다
    const south = defaultSquadCells('P1', squad.picks).map((c, i) => ({ ...c, y: 10 + i }));
    const stale = defaultSquadCells('P2', squad.picks);
    const saved: Squad = { ...squad, deploy: { P1: south, P2: stale } };
    const north = squadDeployment(profile, saved, 'P2')!;
    for (const c of south) {
      assert.deepEqual(north.find((p) => p.unit === `P2-${c.piece}`)!.pos, { x: 24 - c.x, y: 14 - c.y }, c.piece);
    }
    // 수비대는 수성전의 북군 자리를 그대로 편집한다 — 저장된 북군 배치를 쓴다
    const def: Squad = { ...saved, id: squadSlot('defense'), role: 'defense' };
    assert.deepEqual(squadDeployment(profile, def, 'P2')!.map((p) => p.pos), stale.map((c) => ({ x: c.x, y: c.y })));
  });

  it('되접기는 공격대의 북군 배치를 버린다 — 수비대 것은 남긴다', () => {
    const { profile } = made();
    const south = defaultSquadCells('P1', picksOf(3));
    const north = defaultSquadCells('P2', picksOf(3));
    const northDef = defaultSquadCells('P2', picksOf(3, 5));
    const two = saveSquadSlot(saveSquadSlot(profile, { ...draft(), deploy: { P1: south, P2: north } }),
      { ...draft('defense'), deploy: { P1: null, P2: northDef } });
    const back = migrateProfile(JSON.parse(JSON.stringify(two)))!;
    assert.equal(squadAt(back, 'attack')!.deploy.P2, null);
    assert.deepEqual(squadAt(back, 'attack')!.deploy.P1, south);
    assert.deepEqual(squadAt(back, 'defense')!.deploy.P2, northDef);
  });

  it('기본 배치 — King이 가운데, 나머지는 고른 차례대로 왼쪽 · 오른쪽 · 더 왼쪽 · 더 오른쪽 (2026-11-18 기획자)', () => {
    const col = (x: number) => String.fromCharCode(65 + x);
    const pk = (piece: PieceType) => ({ piece, officer: 'x' as OfficerId });
    // King이 첫째가 아니어도 가운데 — 나머지 차례는 고른 차례
    const three = defaultSquadCells('P2', [pk('Rock'), pk('King'), pk('Queen')]);
    assert.deepEqual(three.map((c) => `${c.piece}@${col(c.x)}${c.y + 1}`), ['King@M3', 'Rock@E3', 'Queen@U3']);
    const five = defaultSquadCells('P2', [pk('King'), pk('Rock'), pk('Queen'), pk('Bishop'), pk('Knight')]);
    assert.deepEqual(five.map((c) => `${c.piece}@${col(c.x)}${c.y + 1}`), ['King@M3', 'Rock@H3', 'Queen@R3', 'Bishop@C3', 'Knight@W3']);
    const south = defaultSquadCells('P1', [pk('King'), pk('Rock'), pk('Queen')]);
    assert.deepEqual(south.map((c) => `${col(c.x)}${c.y + 1}`), ['M13', 'E13', 'U13']);
  });

  it('**남군 좌표를 북군에 쓸 수 없다** — 구역이 위아래로 다르다(수비대 — 북군 자리를 그대로 편집한다)', () => {
    const { profile, squad: atk } = made();
    const squad: Squad = { ...atk, id: squadSlot('defense'), role: 'defense' };
    const cells = defaultSquadCells('P1', squad.picks);
    const wrong: Squad = { ...squad, deploy: { P1: cells, P2: cells } };
    assert.equal(squadDeployment(profile, wrong, 'P2'), null);
  });

  it('구역 밖 · 칸 겹침 · 인원 부족 — 전부 `null`이고 던지지 않는다', () => {
    const { profile, squad } = made();
    const base3 = defaultSquadCells('P1', squad.picks);
    const cases: Record<string, typeof base3> = {
      '구역 밖': base3.map((c, i) => (i === 0 ? { ...c, y: 0 } : c)),
      '칸 겹침': base3.map((c, i) => (i === 0 ? { ...c, x: base3[1]!.x, y: base3[1]!.y } : c)),
      '인원 부족': base3.slice(0, 2),
      '소수 좌표': base3.map((c, i) => (i === 0 ? { ...c, x: c.x + 0.5 } : c)),
    };
    for (const [why, cells] of Object.entries(cases)) {
      const s: Squad = { ...squad, deploy: { P1: cells, P2: null } };
      assert.equal(squadDeployment(profile, s, 'P1'), null, why);
    }
  });

  it('**구성을 고치면 옛 배치가 물러난다** — 위치가 아니라 기물로 짝을 짓는다', () => {
    const { profile, squad } = made();
    const cells = defaultSquadCells('P1', squad.picks);
    let p = updateSquad(
      { ...profile, squads: [{ ...squad, deploy: { P1: cells, P2: null } }] },
      squad.id,
      { picks: [
        { piece: 'King', officer: ID('관우') },
        { piece: 'Queen', officer: ID('장비') },   // Rock → Queen 으로 갈았다
        { piece: 'Bishop', officer: ID('조운') },
      ] },
    );
    assert.equal(squadDeployment(p, squadById(p, squad.id)!, 'P1'), null);
    // 다시 기본 배치를 깔면 살아난다
    const fixed = squadById(p, squad.id)!;
    p = { ...p, squads: [{ ...fixed, deploy: { P1: defaultSquadCells('P1', fixed.picks), P2: null } }] };
    assert.notEqual(squadDeployment(p, squadById(p, squad.id)!, 'P1'), null);
  });
});

// ── 7. 저장 형식 v9 — 칸 둘 (2026-11-30 부대 통합) ─────────────

const fought = (seq: number, at: number, mySquad: string) =>
  ({ seq, at, opponent: 'siege', opponentId: null, mySquad, theirSquad: null, myPower: 0, theirPower: 0, chance: 0.5, result: 'win', picks: [] });

describe('저장 형식 v9 — 칸 둘', () => {
  it('옛 계정(부대 없음)이 빈 배열로 열린다', () => {
    const old = { ...base(), squads: undefined };
    const back = migrateProfile(JSON.parse(JSON.stringify(old)))!;
    assert.deepEqual(back.squads, []);
    assert.equal(back.version, PROFILE_VERSION);
    assert.equal(PROFILE_VERSION, 9);
  });

  it('저장을 지나도 부대가 남는다 · 멱등하다 — 두 번 지나가도 같다', () => {
    let p = addSquad(base(), draft('attack', 4)).profile;
    p = addSquad(p, draft('defense', 5)).profile;
    const cells = defaultSquadCells('P1', squadAt(p, 'attack')!.picks);
    p = { ...p, squads: p.squads.map((s) => (s.role === 'attack' ? withDeployment(s, 'P1', cells) : s)) };
    const once = migrateProfile(JSON.parse(JSON.stringify(p)))!;
    const twice = migrateProfile(JSON.parse(JSON.stringify(once)))!;
    assert.deepEqual(twice, once);
    assert.deepEqual(once.squads, p.squads);
  });

  it('칸이 아닌 id(옛 칸 id 포함) · 같은 칸 둘 · 망가진 부대만 빠진다 — 계정은 살아 있다', () => {
    const good = addSquad(base(), draft()).profile;
    const raw = JSON.parse(JSON.stringify(good)) as Record<string, unknown>;
    (raw.squads as unknown[]).push(
      { id: 'sq9', role: 'attack', picks: picksOf(3, 5) },          // 칸 id가 아니다
      { id: 'def-3v3', role: 'defense', picks: picksOf(3, 5) },     // 옛 칸 id(v8) — v9에서는 칸이 아니다
      { id: 'atk', role: 'attack', picks: picksOf(3, 5) },          // 같은 칸이 또
      { id: 'def', role: 'defense', picks: [                         // 없는 장수
        { piece: 'King', officer: '없는-사람' },
        { piece: 'Rock', officer: ID('위연') },
        { piece: 'Bishop', officer: ID('제갈량') },
      ] },
    );
    const back = migrateProfile(raw)!;
    // 없는 장수는 그 자리만 빠지고 덜 찬 부대로 남는다 — 덜 찬 부대도 저장되므로 (2026-11-17)
    assert.deepEqual(back.squads.map((s) => s.id), ['atk', 'def']);
    assert.deepEqual(squadAt(back, 'attack')!.picks, picksOf(3), '먼저 온 칸이 남는다');
    assert.equal(squadAt(back, 'defense')!.picks.length, 2);
    assert.equal(squadStateAt(back, 'defense'), 'partial');
    assert.equal(Object.keys(back.roster).length, NAMES.length, '부대가 망가져도 계정은 그대로다');

    const six = JSON.parse(JSON.stringify(good)) as { squads: { picks: RosterPick[] }[] };
    six.squads[0]!.picks = picksOf(6);
    assert.deepEqual(migrateProfile(six)!.squads, [], '정원(5)을 넘는 부대는 버린다');
  });

  it('두 부대에 함께 든 장수는 수비대 쪽에서 빠진다 — 배치 칸도 함께', () => {
    let p = addSquad(base(), draft()).profile;
    p = addSquad(p, draft('defense', 4)).profile;
    const raw = JSON.parse(JSON.stringify(p)) as { squads: Squad[] };
    const def = raw.squads.find((s) => s.id === 'def')!;
    def.picks[1] = { piece: def.picks[1]!.piece, officer: ID('장비') };   // 공격대의 장비가 수비대에도
    def.deploy.P2 = defaultSquadCells('P2', def.picks);
    const back = migrateProfile(raw)!;
    const d = squadAt(back, 'defense')!;
    assert.equal(d.picks.length, 3);
    assert.ok(!d.picks.some((x) => x.officer === ID('장비')));
    assert.deepEqual(d.deploy.P2!.map((c) => c.piece).sort(), d.picks.map((x) => x.piece).sort());
    assert.ok(squadAt(back, 'attack')!.picks.some((x) => x.officer === ID('장비')), '공격대가 먼저다');
  });

  it('역할은 저장된 값이 아니라 칸 id에서 낸다 — 둘이 갈릴 자리가 없다', () => {
    const raw = JSON.parse(JSON.stringify(addSquad(base(), draft('defense')).profile)) as { squads: { role: string }[] };
    raw.squads[0]!.role = 'attack';
    assert.equal(migrateProfile(raw)!.squads[0]!.role, 'defense');
  });

  it('망가진 배치 프리셋은 **부대를 죽이지 않는다** — 전투에서 물러날 뿐이다', () => {
    const made = addSquad(base(), draft());
    const raw = JSON.parse(JSON.stringify({
      ...made.profile,
      squads: [{ ...made.squad, deploy: { P1: [{ piece: 'King', x: 99, y: 99 }], P2: null } }],
    }));
    const back = migrateProfile(raw)!;
    assert.equal(back.squads.length, 1, '되접기가 미리 지우면 사람이 고칠 기회까지 사라진다');
    assert.equal(squadDeployment(back, back.squads[0]!, 'P1'), null);
  });

  it('수비대의 방침은 남고, 공격대에 방침이 적혀 와도 버린다', () => {
    let p = addSquad(base(), draft('defense')).profile;
    p = addSquad(p, draft('attack')).profile;
    const policy = { stances: { King: 'hold' } };
    const raw = JSON.parse(JSON.stringify({ ...p, squads: p.squads.map((s) => ({ ...s, policy })) }));
    const back = migrateProfile(raw)!;
    assert.deepEqual(squadAt(back, 'defense')!.policy, policy);
    assert.equal(squadAt(back, 'attack')!.policy, undefined);
  });

  it('부대의 `level`(옛 하향 눈금)은 부대를 살린 채 조용히 버린다', () => {
    const p = raise(base(), ID('관우'), 5);
    const raw = JSON.parse(JSON.stringify(addSquad(p, draft()).profile)) as { squads: { picks: unknown[] }[] };
    raw.squads[0]!.picks = picksOf(3).map((x) => ({ ...x, level: 1 }));
    const back = migrateProfile(raw)!;
    const atk = squadAt(back, 'attack')!;
    assert.equal(atk.picks.some((x) => 'level' in x), false);
    assert.equal(squadRow(back, atk).members[0]!.level, 5, '옛 눈금 1이 아니라 보유 레벨');
  });
});

describe('저장 형식 v8 이하 — 부대는 접지 않고 버린다 (기획자 결정 3, 옛 계정은 초기화)', () => {
  /** v8 계정 — 칸 넷(3v3 · 5v5) · 모드 붙은 전적 키 · 옛 칸으로 싸우던 AI 대전 */
  function v8(): unknown {
    const p = base();
    return JSON.parse(JSON.stringify({
      ...p, version: 8,
      squads: [
        { id: 'atk-3v3', role: 'attack', mode: '3v3', picks: picksOf(3), deploy: { P1: null, P2: null }, record: {} },
        { id: 'def-5v5', role: 'defense', mode: '5v5', picks: picksOf(5, 5), deploy: { P1: null, P2: null }, record: {} },
      ],
      aiBattle: { status: 'matched', mode: '3v3', seed: 1, picks: picksOf(3), squadId: 'atk-3v3', foe: { entries: [], power: 100 } },
      matches: [fought(1, 1000, 'atk-3v3')],
    }));
  }

  it('부대는 비고 · 싸우던 AI 대전은 부대 없이 나간 판 · 이력의 칸 id는 글자 그대로', () => {
    const back = migrateProfile(v8())!;
    assert.equal(back.version, PROFILE_VERSION);
    assert.deepEqual(back.squads, []);
    assert.ok(back.aiBattle, 'AI 대전은 남는다 — 모드가 없어도 읽는다');
    assert.equal(back.aiBattle!.squadId, null);
    assert.equal('mode' in back.aiBattle!, false);
    assert.deepEqual(back.matches.map((m) => m.mySquad), ['atk-3v3']);
    assert.equal('mode' in back.matches[0]!, false);
    assert.equal(Object.keys(back.roster).length, NAMES.length, '장수는 그대로다');
  });

  it('v9의 AI 대전은 부대를 가리킨 채 남는다 — 버리는 것은 v8 이하뿐', () => {
    const raw = v8() as Record<string, unknown> & { aiBattle: Record<string, unknown> };
    raw.version = 9;
    raw.squads = [{ id: 'atk', role: 'attack', picks: picksOf(3), deploy: { P1: null, P2: null }, record: {} }];
    raw.aiBattle.squadId = 'atk';
    const back = migrateProfile(raw)!;
    assert.equal(back.aiBattle!.squadId, 'atk');
    assert.deepEqual(back.squads.map((s) => s.id), ['atk']);
  });
});

describe('부대원을 고친 뒤의 배치 — 줄 차례대로 물려준다 (2026-09-17, 68·69쪽)', () => {
  const k = ID('관우'); const r = ID('장비'); const q = ID('조운');
  it('King·Rock·Queen → King·Knight·Rock이면 Knight가 옛 Rock, Rock이 옛 Queen 자리에 선다', () => {
    const before: RosterPick[] = [{ piece: 'King', officer: k }, { piece: 'Rock', officer: r }, { piece: 'Queen', officer: q }];
    const after: RosterPick[] = [{ piece: 'King', officer: k }, { piece: 'Knight', officer: r }, { piece: 'Rock', officer: q }];
    const P1 = [{ piece: 'Rock' as const, x: 8, y: 12 }, { piece: 'King' as const, x: 3, y: 12 }, { piece: 'Queen' as const, x: 13, y: 13 }];
    const out = remapDeployment(before, after, { P1, P2: null });
    assert.deepEqual(out.P1, [
      { piece: 'King', x: 3, y: 12 }, { piece: 'Knight', x: 8, y: 12 }, { piece: 'Rock', x: 13, y: 13 },
    ]);
    assert.equal(out.P2, null);
  });

  it('옮긴 배치는 그대로 저장할 수 있다 — 물려준 것이 엔진 검사를 통과한다', () => {
    const p = base();
    const before: RosterPick[] = [{ piece: 'King', officer: k }, { piece: 'Rock', officer: r }, { piece: 'Queen', officer: q }];
    const after: RosterPick[] = [{ piece: 'King', officer: k }, { piece: 'Knight', officer: q }, { piece: 'Rock', officer: r }];
    const deploy = { P1: defaultSquadCells('P1', before), P2: defaultSquadCells('P2', before) };
    const out = remapDeployment(before, after, deploy);
    const squad: Squad = { id: 'def', role: 'defense', picks: after, deploy: out, record: {} };
    assert.ok(isDeployable(p, squad, 'P1', out.P1!));
    assert.ok(isDeployable(p, squad, 'P2', out.P2!));
  });

  it('물려줄 수 없으면 그 진영만 기본 배치(null)로 — 던지지 않는다', () => {
    const before: RosterPick[] = [{ piece: 'King', officer: k }, { piece: 'Rock', officer: r }];
    const after: RosterPick[] = [{ piece: 'King', officer: k }, { piece: 'Pawn', officer: r }];
    const out = remapDeployment(before, after, { P1: [{ piece: 'King', x: 1, y: 1 }], P2: null });
    assert.deepEqual(out, { P1: null, P2: null });
  });
});

describe('병영 현황판의 최근 부대 (2026-09-17, 65쪽)', () => {
  it('만든 시각과 마지막 전투 시각 중 늦은 쪽으로 줄 세운다 — 이력은 칸 id로 짝짓는다', () => {
    let p = base();
    p = addSquad(p, draft(), 1000).profile;
    p = addSquad(p, draft('defense'), 2000).profile;
    assert.deepEqual(recentSquads(p).map((s) => s.id), ['def', 'atk']);
    // 먼저 만든 공격대가 싸우면 맨 위로 올라온다
    p = { ...p, matches: [fought(1, 5000, 'atk') as PlayerProfile['matches'][number]] };
    assert.deepEqual(recentSquads(p).map((s) => s.id), ['atk', 'def']);
    assert.deepEqual(recentSquads(p, 1).map((s) => s.id), ['atk']);
  });

  it('시각이 없는 옛 부대는 칸 차례', () => {
    let p = base();
    p = addSquad(p, draft('defense')).profile;
    p = addSquad(p, draft()).profile;
    assert.equal(p.squads[0]!.createdAt, undefined);
    assert.deepEqual(recentSquads(p).map((s) => s.id), ['atk', 'def']);
  });

  it('만든 시각은 저장을 지나도 남는다 (migrateProfile)', () => {
    const p = addSquad(base(), draft(), 1234).profile;
    const back = migrateProfile(JSON.parse(JSON.stringify(p)));
    assert.equal(back?.squads[0]?.createdAt, 1234);
  });
});
