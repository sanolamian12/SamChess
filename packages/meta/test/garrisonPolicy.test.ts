/**
 * 수비군 방침 (2026-10-30, `garrisonPolicy.ts` · GDD §8.8 「단계 6에서 정한 것」).
 *
 * 여기서 고정하는 것.
 *  - **손대기 전에는 기본을 그때그때 낸다** — 장수가 책략을 배우면 기본 방침에 저절로 든다
 *  - 저장하면 굳고, 그 뒤 새로 배운 책략만 알린다(`newPolicyTactics`) — 본 것으로 적으면 그친다
 *  - **되접기를 지나도 남는다** — 부대의 방침, 그리고 진행 중인 공성전에 굳힌 방침(다듬지 않고 그대로)
 *  - 판에 싣는 값(`resolvePolicy`)은 성립하지 않는 줄을 뺀다 · 화면 값(`effectivePolicy`)은 남긴다
 *  - 다듬기 — 고를 수 없는 행동 · 진화 · 20줄 넘는 꼬리 · 겹친 고유기술 줄 · 보조 책략의 확률을 버린다
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { DefensePolicy, OfficerId, TacticId, TacticRule } from '@samchess/rules';
import {
  BASIC_TUTORIALS, acknowledgePolicyTactics, createProfile, effectivePolicy, garrisonOf, garrisonSnapshot,
  migrateProfile, newPolicyTactics, normalizePolicy, resolvePolicy, setSquadPolicy, skillsTabOpen, tacticsTabOpen,
} from '../src/index.ts';
import type { AiBattleState, PlayerProfile } from '../src/index.ts';
import { withGarrisons } from './fixtures.ts';

const TID = (id: string): TacticId => id as TacticId;
const fresh = (): PlayerProfile => withGarrisons({ ...createProfile('방침성', 11), tutorial: { done: [...BASIC_TUTORIALS] } });

/** 부대의 둘째 장수에게 레벨과 책략을 준다(성장 스택을 직접 쌓는다 — 길이 = 레벨 − 1) */
function teach(p: PlayerProfile, officer: OfficerId, tactics: TacticId[]): PlayerProfile {
  const inst = p.roster[officer]!;
  const growth = tactics.map((t) => ({ stat: 'hp' as const, tactics: [t] }));
  return { ...p, roster: { ...p.roster, [officer]: { ...inst, level: growth.length + 1, growth } } };
}

const roundTrip = (p: PlayerProfile): PlayerProfile => migrateProfile(JSON.parse(JSON.stringify(p)))!;

describe('기본 — 손대기 전에는 그때그때 낸다', () => {
  it('King 수성 · 책략 없음 → 책략 탭은 Lv2 장수가 생겨야 열린다', () => {
    const p = fresh();
    const squad = garrisonOf(p)!;
    const pol = effectivePolicy(p, squad);
    assert.equal(pol.stances.King, 'hold');
    assert.deepEqual(pol.tactics, []);
    assert.equal(tacticsTabOpen(p, squad), false);
    const second = squad.picks[1]!.officer;
    const taught = teach(p, second, [TID('jeung-pok')]);
    assert.equal(tacticsTabOpen(taught, garrisonOf(taught)!), true);
    assert.deepEqual(effectivePolicy(taught, garrisonOf(taught)!).tactics, [],
      '배워도 기본 방침에는 안 든다 — 1 · 2 · 3순위에 등록해야 쓴다(2026-12-04)');
  });

  it('고유기술 탭은 고유기술을 가진 장수가 있어야 열린다', () => {
    const p = fresh();
    const squad = garrisonOf(p)!;
    assert.equal(skillsTabOpen(squad), effectivePolicy(p, squad).skills.length > 0);
  });
});

describe('저장 — 굳고, 새로 배운 것만 알린다', () => {
  it('행동을 저장하면 그 기물만 바뀌고, 나머지는 기본', () => {
    const p = fresh();
    const squad = garrisonOf(p)!;
    const second = squad.picks[1]!.piece;
    const saved = setSquadPolicy(p, squad.id, { stances: { [second]: 'escort' } });
    const pol = effectivePolicy(saved, garrisonOf(saved)!);
    assert.equal(pol.stances[second], 'escort');
    assert.equal(pol.stances.King, 'hold');
  });

  it('행동의 길(2026-12-03) — 되접기를 지나도 남고, 판에는 점령 · 진군 · 암살의 L · R만 실린다', () => {
    const p = fresh();
    const squad = garrisonOf(p)!;
    const [king, second] = [squad.picks[0]!.piece, squad.picks[1]!.piece];
    const saved = roundTrip(setSquadPolicy(p, squad.id, {
      stances: { [second]: 'occupy' }, routes: { [second]: 'L', [king]: 'R' },
    }));
    const sq = garrisonOf(saved)!;
    assert.deepEqual(sq.policy?.routes, { [second]: 'L', [king]: 'R' }, '저장 모양은 그대로(되접기가 버리지 않는다)');
    assert.deepEqual(resolvePolicy(saved, sq).routes, { [second]: 'L' }, 'King은 수성이라 길이 안 실린다');
    const back = setSquadPolicy(saved, squad.id, { stances: null, routes: null });
    assert.equal(resolvePolicy(back, garrisonOf(back)!).routes, undefined, '행동을 초기화하면 길도 없다 — 칸이 안 실린다');
    assert.equal(normalizePolicy({ routes: { Queen: 'C', Rock: 'X' } }), undefined, 'C · 모르는 값은 버린다');
  });

  it('책략 방침을 저장한 뒤 배운 책략은 알리고, 본 것으로 적으면 그친다', () => {
    let p = fresh();
    const squad = garrisonOf(p)!;
    const second = squad.picks[1]!.officer;
    p = teach(p, second, [TID('jeung-pok')]);
    assert.deepEqual(newPolicyTactics(p, garrisonOf(p)!), [], '손대지 않은 부대는 알릴 것이 없다');

    p = setSquadPolicy(p, squad.id, { tactics: [{ caster: null, tactic: TID('jeung-pok') }] });
    p = teach(p, second, [TID('jeung-pok'), TID('ban-gam')]);
    assert.deepEqual(newPolicyTactics(p, garrisonOf(p)!), ['ban-gam']);
    assert.deepEqual(effectivePolicy(p, garrisonOf(p)!).tactics.map((r) => r.tactic), ['jeung-pok'],
      '굳은 방침에는 저절로 안 든다');

    p = acknowledgePolicyTactics(p, squad.id);
    assert.deepEqual(newPolicyTactics(p, garrisonOf(p)!), []);
  });

  it('[방침 초기화] — 칸을 지우면 다시 기본(책략 없음)이 따라온다', () => {
    let p = fresh();
    const squad = garrisonOf(p)!;
    const second = squad.picks[1]!.officer;
    p = teach(p, second, [TID('jeung-pok')]);
    p = setSquadPolicy(p, squad.id, { tactics: [{ caster: second, tactic: TID('jeung-pok') }] });
    assert.deepEqual(effectivePolicy(p, garrisonOf(p)!).tactics.map((r) => r.tactic), ['jeung-pok']);
    p = setSquadPolicy(p, squad.id, { tactics: null });
    assert.deepEqual(effectivePolicy(p, garrisonOf(p)!).tactics, []);
  });
});

describe('되접기를 지나도 남는다', () => {
  it('부대의 방침 — 행동 · 책략 · 고유기술 · 본 책략', () => {
    let p = fresh();
    const squad = garrisonOf(p)!;
    p = teach(p, squad.picks[1]!.officer, [TID('gong-po')]);
    p = setSquadPolicy(p, squad.id, {
      stances: { King: 'advance' },
      tactics: [{ caster: squad.picks[1]!.officer, tactic: TID('gong-po'), minChance: 50 }],
      skills: [],
    });
    const back = roundTrip(p);
    assert.deepEqual(garrisonOf(back)!.policy, garrisonOf(p)!.policy);
    assert.ok(garrisonOf(back)!.policy!.seenTactics!.includes(TID('gong-po')));
  });

  it('진행 중인 공성전에 굳힌 방침 — 다듬지 않고 그대로(서버 재생이 같은 값을 받아야 한다)', () => {
    const p = fresh();
    const policy: DefensePolicy = { stances: { King: 'hold' }, tactics: [], skills: [] };
    const ai: AiBattleState = {
      status: 'matched', seed: 7, picks: garrisonOf(p)!.picks, squadId: null,
      foe: { entries: [], power: 0 },
      defender: { uid: 'd', cityName: '성', cityLevel: 1, squadName: '수비', deploy: null, policy },
    };
    const back = roundTrip({ ...p, aiBattle: ai });
    assert.deepEqual(back.aiBattle?.defender?.policy, policy);
  });
});

describe('판에 싣는 값 · 화면 값', () => {
  it('부대에 없는 장수의 줄 · 아무도 모르는 책략의 줄은 판에서 빠지고 화면에는 남는다', () => {
    let p = fresh();
    const squad = garrisonOf(p)!;
    p = teach(p, squad.picks[1]!.officer, [TID('jeung-pok')]);
    const rules: TacticRule[] = [
      { caster: 'nobody' as OfficerId, tactic: TID('jeung-pok') },
      { caster: null, tactic: TID('cho-seon') },
      { caster: null, tactic: TID('jeung-pok') },
    ];
    p = setSquadPolicy(p, squad.id, { tactics: rules });
    const s = garrisonOf(p)!;
    assert.equal(effectivePolicy(p, s).tactics.length, 3);
    assert.deepEqual(resolvePolicy(p, s).tactics.map((r) => r.tactic), ['jeung-pok']);
    assert.deepEqual(garrisonSnapshot(p)!.policy, resolvePolicy(p, s), '수비군 스냅샷이 그 값을 싣는다');
  });
});

describe('책략 갈래 (2026-12-05 — 지원책 · 환술마다 셋, 책략마다 기본)', () => {
  it('그 책략의 갈래이고 기본이 아닐 때만 적는다 — 기본 · 없어진 갈래 · 남의 갈래는 버린다', () => {
    const n = normalizePolicy({ tactics: [
      { caster: null, tactic: 'chim-muk', aim: 'foeHalfHp' },        // 환술 (B) — 침묵의 기본(C)이 아니라 남는다
      { caster: null, tactic: 'hoe-bok', aim: 'healNear' },          // 회복의 기본(B) — 안 적는다
      { caster: null, tactic: 'tal-jin', aim: 'foeNoMp' },           // 없어진 갈래
      { caster: null, tactic: 'jeung-pok', aim: 'foeEngaged' },      // 환술 갈래 — 지원책에는 없다
    ] })!;
    assert.deepEqual(n.tactics, [
      { caster: null, tactic: 'chim-muk', aim: 'foeHalfHp' },
      { caster: null, tactic: 'hoe-bok' },
      { caster: null, tactic: 'tal-jin' },
      { caster: null, tactic: 'jeung-pok' },
    ]);
  });
});

describe('같은 책략을 여러 순위에 (2026-12-05 기획자)', () => {
  it('같은 장수 · 같은 책략의 줄이 여럿이어도 갈래 · 확률과 함께 차례대로 남는다', () => {
    const n = normalizePolicy({ tactics: [
      { caster: 'x1', tactic: 'jeung-pok' },
      { caster: 'x1', tactic: 'jeung-pok', aim: 'healNear', minChance: 50 },
      { caster: 'x1', tactic: 'ban-gam' },
    ] })!;
    assert.deepEqual(n.tactics, [
      { caster: 'x1', tactic: 'jeung-pok' },
      { caster: 'x1', tactic: 'jeung-pok', aim: 'healNear', minChance: 50 },
      { caster: 'x1', tactic: 'ban-gam' },
    ]);
  });
});

describe('고유기술 — SP 하한 · 순위 (2026-12-05)', () => {
  it('SP 하한은 비용 ~ 판의 SP 상한 안의 정수만 남는다', () => {
    const n = normalizePolicy({ skills: [
      { officer: 'jo-jo', minSp: 9 },
      { officer: 'jang-hap', minSp: 5 },
      { officer: 'ha-hu-don', minSp: 16 },
    ] })!;
    assert.deepEqual(n.skills, [
      { officer: 'jo-jo', minSp: 9 },
      { officer: 'jang-hap' },
      { officer: 'ha-hu-don' },
    ], '장합(비용 6)의 5 · 하후돈의 16(상한 15 밖)은 버린다');
  });

  it('사용 우선순위는 저장된 차례가 이긴다 — 수성군에 없는 장수는 빠지고, 새 장수는 기본 차례로 꼬리에', () => {
    const p = fresh();
    const squad = garrisonOf(p)!;
    const base = effectivePolicy(p, squad).skills;
    if (base.length < 2) return;   // 고유기술 장수가 둘 이상이어야 차례를 바꿀 수 있다
    const last = base[base.length - 1]!;
    const own = [{ ...last, minSp: 15 }, { officer: 'nobody' as OfficerId }];
    const got = effectivePolicy(p, { ...squad, policy: { skills: own } }).skills;
    assert.deepEqual(got.map((r) => r.officer), [last.officer, ...base.slice(0, -1).map((r) => r.officer)]);
    assert.equal(got[0]!.minSp, 15);
  });
});

describe('다듬기', () => {
  it('고를 수 없는 행동 · 진화 · 눈금 밖 확률 · 40줄 넘는 꼬리를 버린다 · 옛 사용 조건 · 사용 안 함은 버린다', () => {
    const many = Array.from({ length: 45 }, (_, i) => ({ caster: `o${i}`, tactic: 'jeung-pok' }));
    const n = normalizePolicy({
      stances: { King: 'escort', Queen: 'hold', Rock: 'occupy' },
      tactics: [
        { caster: null, tactic: 'jin-hwa' },
        { caster: null, tactic: 'hwa-gye', aim: 'fireStrip' },
        { caster: null, tactic: 'jeung-pok', when: 'allyEngaged', minChance: 50 },
        { caster: null, tactic: 'gong-po', minChance: 57 },
        { caster: null, tactic: 'gong-po', minChance: 95, off: true },
        { caster: 'x1', tactic: 'ham-jeong', aim: 'foeHalfHp' },
        { caster: 'x2', tactic: 'ham-jeong', aim: 'foeEngaged' },
        { caster: 'x3', tactic: 'ham-jeong', aim: 'nope' },
        ...many,
      ],
      skills: [
        { officer: 'jo-jo', when: 'spReady', aim: 'heroSAEB' }, { officer: 'jo-jo', aim: 'heroSEAB' },
        { officer: 'jang-hap', aim: 'heroSAEB' }, { officer: 'ha-hu-don', aim: 'selfEngaged' }, { officer: 'go-sun' },
      ],
    })!;
    assert.deepEqual(n.stances, { Rock: 'occupy' }, 'King 호위 · Queen 수성은 고를 수 없다');
    assert.equal(n.tactics!.length, 40);
    assert.deepEqual(n.tactics![0], { caster: null, tactic: 'jeung-pok', minChance: 50 }, '진화 · 화계는 버린다(2026-12-05) · 지원책에도 확률(2026-12-04) · 옛 when은 버린다');
    assert.equal(n.tactics![1]!.minChance, undefined, '눈금 밖 확률은 버린다(30 ~ 90, 10 단위)');
    assert.deepEqual(n.tactics!.slice(2, 5), [
      { caster: 'x1', tactic: 'ham-jeong', aim: 'foeHalfHp' },
      { caster: 'x2', tactic: 'ham-jeong' },
      { caster: 'x3', tactic: 'ham-jeong' },
    ], '옛 [사용 안 함] 줄(공포 95% 끔)은 버린다 · 대상 갈래는 기본(A)이 아닐 때만 적는다 · 모르는 갈래는 버린다');
    assert.equal(n.tactics![5]!.caster, 'o0');
    assert.deepEqual(n.skills, [{ officer: 'jo-jo', aim: 'heroSAEB' }, { officer: 'jang-hap' }, { officer: 'ha-hu-don' }],
      '옛 when은 버린다 · 겹친 장수 · 고유기술 없는 장수는 버린다 · 그 기술의 갈래가 아니거나 (A)면 안 적는다(2026-12-05)');
  });
});
