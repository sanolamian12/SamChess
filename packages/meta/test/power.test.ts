/**
 * 부대 전투력 회귀 — pptx 44쪽
 *
 * **여기가 산출식의 유일한 그물이다.** 전투력은 화면에 숫자로만 나타나서, 계수가 흔들려도
 * 「좀 달라졌네」로만 보이고 아무것도 깨지지 않는다. 그런데 이 값이 매칭 상대를 정하므로
 * 조용히 바뀌면 대전 성립 자체가 무너진다.
 *
 * 그래서 두 종류를 건다.
 *  - **고정 표본** — 정해 둔 편성의 전투력을 숫자로 못 박는다. 계수를 다시 재는 것은
 *    반드시 **의도된 변경**이어야 하고, 그때 이 숫자가 먼저 깨진다
 *  - **성질** — 레벨 단조성·순서 무관·인원 검증처럼 계수가 바뀌어도 지켜져야 하는 것
 */

import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { OFFICERS, officerByName } from '@samchess/data';
import { SQUAD_MAX, SQUAD_MIN } from '@samchess/rules';
import type { OfficerId, PieceType, RosterEntry } from '@samchess/rules';
import {
  MATCH_BAND, POWER_FEATURES, POWER_SCALE, SQUAD_POWER_MODEL,
  isAdjacentPower, rewardTier, rosterPower, rosterShares, teamFeatures, unitFeatures, unitRawPower, winChance, winPoints,
} from '../src/index.ts';
import type { StatPick } from '../src/index.ts';

const idOf = (name: string): OfficerId => {
  const d = officerByName.get(name);
  assert.ok(d, `장수 「${name}」이 데이터에 없다`);
  return d.id as OfficerId;
};

/** 균형 성장 — `hp, mp, at, hp, …`. 도구의 대표값과 같은 규약이다 */
const mix = (level: number): StatPick[] =>
  Array.from({ length: level - 1 }, (_, i) => (['hp', 'mp', 'at'] as const)[i % 3]!);

const PIECES: PieceType[] = ['King', 'Rock', 'Bishop', 'Knight', 'Queen', 'Pawn'];

/** 이름마다 레벨을 따로 — `[이름, 레벨]` */
const teamAt = (members: [string, number][]): RosterEntry[] =>
  members.map(([name, level], i) => ({
    officer: idOf(name), piece: PIECES[i]!, level, statPicks: mix(level), tactics: [],
  }));

const team = (names: string[], level = 1): RosterEntry[] =>
  names.map((name, i) => ({
    officer: idOf(name), piece: PIECES[i]!, level, statPicks: mix(level), tactics: [],
  }));

describe('전투력 — 특징 뽑기', () => {
  it('기물을 보지 않는다 (기획자 확정 — 전투력을 보고 기물을 고르게 하지 않는다)', () => {
    const gwan = { officer: idOf('관우'), statPicks: mix(5) };
    assert.deepEqual(unitFeatures(gwan), unitFeatures({ ...gwan }));
    const a = team(['관우', '장비', '조운'], 5);
    const b: RosterEntry[] = [
      { ...a[0]!, piece: 'Queen' }, { ...a[1]!, piece: 'King' }, { ...a[2]!, piece: 'Pawn' },
    ];
    assert.equal(rosterPower(a), rosterPower(b));
  });

  it('팀 특징은 유닛 특징의 합이고 순서에 흔들리지 않는다', () => {
    const t = team(['관우', '가후', '헌제'], 4);
    const sum = teamFeatures(t);
    const manual = POWER_FEATURES.map((f) => t.reduce((n, e) => n + unitFeatures(e)[f], 0));
    assert.deepEqual(POWER_FEATURES.map((f) => sum[f]), manual);
    assert.deepEqual(teamFeatures([...t].reverse()), sum);
  });

  it('성장분이 레벨을 타고 들어온다 — Lv1과 Lv9의 hp/mp/at가 다르다', () => {
    const lo = unitFeatures({ officer: idOf('관우'), statPicks: mix(1) });
    const hi = unitFeatures({ officer: idOf('관우'), statPicks: mix(9) });
    assert.equal(lo.might, hi.might, '무력은 레벨로 오르지 않는다');
    assert.ok(hi.hp > lo.hp && hi.mp > lo.mp && hi.at > lo.at);
  });
});

describe('전투력 — 장수 한 명의 기여(`unitRawPower`) · 레벨 단조성', () => {
  it('모든 장수 · 모든 레벨에서 Lv N < Lv N+1', () => {
    for (const o of OFFICERS) {
      for (let level = 1; level < 9; level++) {
        const lo = unitRawPower({ officer: o.id as OfficerId, statPicks: mix(level) });
        const hi = unitRawPower({ officer: o.id as OfficerId, statPicks: mix(level + 1) });
        assert.ok(hi > lo, `${o.name} Lv${level}(${lo}) → Lv${level + 1}(${hi})`);
      }
    }
  });

  it('어떤 성장 선택으로도 레벨이 오르면 전투력이 내려가지 않는다', () => {
    // hp/mp/at 가중치에 하한 0을 걸어 둔 것이 지키는 성질이다.
    for (const stat of ['hp', 'mp', 'at'] as StatPick[]) {
      for (let level = 1; level < 9; level++) {
        const picks = (n: number): StatPick[] => new Array<StatPick>(n).fill(stat);
        const lo = unitRawPower({ officer: idOf('여포'), statPicks: picks(level - 1) });
        const hi = unitRawPower({ officer: idOf('여포'), statPicks: picks(level) });
        assert.ok(hi >= lo, `${stat} 몰빵 Lv${level} → Lv${level + 1}`);
      }
    }
  });

  it('growth를 잘라 만든 Lv5는 진짜 Lv5와 같은 전투력이다 (E의 전제)', () => {
    const full = mix(9);
    const cut = full.slice(0, 4);
    assert.deepEqual(cut, mix(5));
    assert.equal(
      unitRawPower({ officer: idOf('조조'), statPicks: cut }),
      unitRawPower({ officer: idOf('조조'), statPicks: mix(5) }),
    );
  });

  it('개별 장수는 등급을 가로질러 겹친다 — 등급은 요약이지 전투력이 아니다 ★', () => {
    // 「등급이 아니라 능력치로 잰다」는 설계가 실제로 그런 결과를 내는지 본다.
    // 중앙값은 등급 순서를 지키지만(아래 「등급 중앙값」) 개별 장수의 범위는 서로 파고든다.
    const of = (grade: string) => OFFICERS.filter((o) => o.grade === grade)
      .map((o) => unitRawPower({ officer: o.id as OfficerId, statPicks: mix(5) }))
      .sort((a, b) => a - b);
    const b = of('B');
    const c = of('C');
    assert.ok(c[c.length - 1]! > b[0]!, 'C급 최강 > B급 최약 — 범위가 겹친다');
  });

  it('헌제(E)가 Lv1 기여의 바닥이다 — 실측 승률 최하와 맞다', () => {
    const heon = unitRawPower({ officer: idOf('헌제'), statPicks: [] });
    for (const o of OFFICERS) {
      const v = unitRawPower({ officer: o.id as OfficerId, statPicks: [] });
      assert.ok(v >= heon, `${o.name}(${v})이 헌제(${heon})보다 낮다`);
    }
  });

  it('고유기술 등급이 셀수록 값이 크다 — B ≤ A ≤ S, 헌제(E)는 몫이 없다', () => {
    const w = SQUAD_POWER_MODEL.weights;
    assert.ok(w.skillB <= w.skillA && w.skillA <= w.skillS, `B ${w.skillB} ≤ A ${w.skillA} ≤ S ${w.skillS}`);
    // E급 기술(헌제)은 표본에 없어 셋 다 0이다 — 외삽하지 않는다
    const f = unitFeatures({ officer: idOf('헌제'), statPicks: [] });
    assert.deepEqual([f.skillB, f.skillA, f.skillS], [0, 0, 0]);
    const gwan = unitFeatures({ officer: idOf('관우'), statPicks: [] });
    assert.deepEqual([gwan.skillB, gwan.skillA, gwan.skillS], [0, 0, 1], '관우는 S급 고유기술');
  });
});

describe('예상 승률', () => {
  it('격차 0이면 정확히 50% — 동일 전투력끼리는 어느 쪽이 이겨도 같다', () => {
    assert.equal(winChance(500, 500), 0.5);
  });

  it('대칭이다', () => {
    for (const [a, b] of [[400, 700], [900, 120], [555, 556]]) {
      assert.ok(Math.abs(winChance(a!, b!) + winChance(b!, a!) - 1) < 1e-12);
    }
  });

  it('격차 POWER_SCALE이면 약 73% — 눈금의 뜻', () => {
    assert.equal(POWER_SCALE, 100);
    const p = winChance(100 + POWER_SCALE, 100);
    assert.ok(Math.abs(p - 0.731) < 0.001, `${p}`);
  });

  it('매칭 구간은 예상 승률 45~55%다 (45쪽 「인접한 전투력」)', () => {
    assert.ok(winChance(1000 + MATCH_BAND, 1000) <= 0.5502);
    assert.ok(winChance(1000 + MATCH_BAND, 1000) >= 0.5498);
    assert.ok(isAdjacentPower(1000, 1000 + MATCH_BAND));
    assert.ok(!isAdjacentPower(1000, 1000 + MATCH_BAND + 1));
  });
});

// ═══════════════════════════════════════════════════════════════
// 인원 3 ~ 5명 한 모델 (부대 통합 2단계, 2026-11-30) — `rosterPower`
// ═══════════════════════════════════════════════════════════════

describe('전투력(인원 3 ~ 5명) — 고정 표본 ★ 계수를 다시 재면 여기가 먼저 깨진다', () => {
  it('실측 계수가 그대로다 (`npm run power -- 30000 --calib 6000`, 2026-11-30)', () => {
    assert.deepEqual(SQUAD_POWER_MODEL, {
      weights: {
        might: 2.227, intellect: 1.24, leadership: 1.771,
        skillB: 0, skillA: 0, skillS: 26.041,
        hp: 9.29, mp: 2.476, at: 59.534,
      },
      alpha: 0.75,
      headcount: { 3: 0, 4: 85.319, 5: 187.043 },
      constant: -242.152,
    });
  });

  it('정해 둔 편성의 전투력이 그대로다', () => {
    const fixtures: [string[], number, number][] = [
      [['관우', '장비', '조운'], 1, 697],
      [['관우', '장비', '조운'], 9, 979],
      [['헌제', '조식', '유선'], 1, 169],
      [['가후', '순욱', '곽가'], 5, 659],
      [['관우', '장비', '조운', '황충'], 5, 1030],
      [['관우', '장비', '조운', '황충', '마초'], 1, 999],
      [['관우', '장비', '조운', '황충', '마초'], 9, 1318],
      [['헌제', '조식', '유선', '동소', '양수'], 5, 699],
    ];
    for (const [names, level, expected] of fixtures) {
      assert.equal(rosterPower(team(names, level)), expected, `${names.join('·')} Lv${level}`);
    }
  });

  it('가장 약한 3명 부대가 60이다 — 상수 K의 뜻 (헌제 Lv1 셋)', () => {
    const heon = { officer: idOf('헌제'), statPicks: [] as StatPick[] };
    assert.equal(rosterPower([heon, heon, heon]), 60);
  });
});

describe('전투력(인원 3 ~ 5명) — 계약 · 성질', () => {
  it('인원 범위가 엔진의 부대 인원과 같다', () => {
    assert.deepEqual(Object.keys(SQUAD_POWER_MODEL.headcount).map(Number), [SQUAD_MIN, 4, SQUAD_MAX]);
  });

  it('3명 미만 · 5명 초과면 던진다', () => {
    assert.throws(() => rosterPower(team(['관우', '장비'])), /3 ~ 5명/);
    assert.throws(() => rosterPower(team(['관우', '장비', '조운', '황충', '마초', '위연'])), /3 ~ 5명/);
  });

  it('순서를 바꿔도 같고, 기물을 보지 않는다', () => {
    const t = team(['관우', '가후', '유비', '헌제'], 6);
    assert.equal(rosterPower(t), rosterPower([...t].reverse()));
    assert.equal(rosterPower(t), rosterPower(t.map((e, i) => ({ ...e, piece: PIECES[(i + 2) % 6]! }))));
  });

  it('장수마다의 몫을 더하면 부대 전투력이다 (같은 순서로 돌려준다)', () => {
    for (const names of [['관우', '장비', '조운'], ['가후', '헌제', '여포', '조식'], ['관우', '장비', '조운', '황충', '헌제']]) {
      const t = team(names, 5);
      const shares = rosterShares(t);
      assert.equal(shares.length, t.length);
      assert.equal(rosterPower(t), Math.round(shares.reduce((a, b) => a + b, 0)), names.join('·'));
    }
    // 같은 장수라도 부대 인원에 따라 몫이 다르다 (n^−α)
    const three = rosterShares(team(['관우', '장비', '조운'], 5))[0]!;
    const five = rosterShares(team(['관우', '장비', '조운', '황충', '마초'], 5))[0]!;
    assert.notEqual(three, five);
  });

  it('한 명을 더하면 전투력이 내려가지 않는다 ★ (약한 장수를 끼워 약한 상대와 붙는 길을 막는다)', () => {
    // n^−0.75는 평균에 가까워서 그대로 두면 센 3명 + 헌제 Lv1이 센 3명보다 44 낮았다 — 실제로는 57% 이기는데.
    // 센 순서로 앞 k명만 세므로 옛 부대가 언제나 후보로 남는다.
    const strong: [string, number][] = [['관우', 9], ['장비', 9], ['조운', 9], ['황충', 9]];
    for (const add of OFFICERS) {
      for (const level of [1, 9]) {
        for (const n of [3, 4]) {
          const base = teamAt(strong.slice(0, n));
          if (base.some((e) => e.officer === add.id)) continue;
          const more = [...base, { officer: add.id as OfficerId, piece: PIECES[n]!, level, statPicks: mix(level), tactics: [] }];
          assert.ok(rosterPower(more) >= rosterPower(base), `${n}명 + ${add.name} Lv${level}: ${rosterPower(base)} → ${rosterPower(more)}`);
        }
      }
    }
  });

  it('세지 않은 장수의 몫은 0이다 — 센 3명 + 헌제 Lv1', () => {
    const t = teamAt([['관우', 9], ['장비', 9], ['조운', 9], ['헌제', 1]]);
    assert.equal(rosterShares(t)[3], 0);
    assert.equal(rosterPower(t), rosterPower(t.slice(0, 3)));
  });

  it('레벨이 오르면 전투력이 오른다 — 3 · 4 · 5명 모두', () => {
    const names = ['조조', '가후', '관우', '헌제', '조식'];
    for (const n of [3, 4, 5]) {
      for (let level = 1; level < 9; level++) {
        const lo = rosterPower(team(names.slice(0, n), level));
        const hi = rosterPower(team(names.slice(0, n), level + 1));
        assert.ok(hi > lo, `${n}명 Lv${level}(${lo}) → Lv${level + 1}(${hi})`);
      }
    }
  });

  it('등급 중앙값이 D < C < B < A < S로 단조다 — 3 · 4 · 5명 모두', () => {
    // 등급마다 「같은 장수 n명」 부대의 전투력 중앙값 — 인원 몫이 같으므로 장수 값의 차이만 본다
    const median = (grade: string, n: number, level: number): number => {
      const vs = OFFICERS.filter((o) => o.grade === grade).map((o) =>
        rosterPower(Array.from({ length: n }, (_, i) => ({ officer: o.id as OfficerId, piece: PIECES[i]!, level, statPicks: mix(level), tactics: [] }))),
      ).sort((x, y) => x - y);
      return vs[Math.floor(vs.length / 2)]!;
    };
    for (const n of [3, 4, 5]) {
      for (const level of [1, 5, 9]) {
        const vs = ['D', 'C', 'B', 'A', 'S'].map((g) => median(g, n, level));
        assert.ok(vs.every((v, i) => i === 0 || v > vs[i - 1]!), `${n}명 Lv${level}: ${vs.join(' , ')}`);
      }
    }
  });

  it('같은 질이면 인원이 많은 쪽이 세다 — 3 < 4 < 5', () => {
    const names = ['관우', '장비', '조운', '황충', '마초'];
    for (const level of [1, 5, 9]) {
      const [p3, p4, p5] = [3, 4, 5].map((n) => rosterPower(team(names.slice(0, n), level)));
      assert.ok(p3! < p4! && p4! < p5!, `Lv${level}: ${p3} · ${p4} · ${p5}`);
    }
  });

  it('인원이 달라도 같은 눈금이다 — 예상 승률 · 승점 · 보상 등급이 3명 대 5명에서 말이 된다', () => {
    const three = rosterPower(team(['관우', '장비', '조운'], 5));
    const five = rosterPower(team(['관우', '장비', '조운', '황충', '마초'], 5));
    // 같은 장수 · 같은 레벨에 두 명이 더 있으면 크게 불리하다 (실측 3v5의 3명 쪽 8.1%)
    assert.ok(winChance(three, five) < 0.15, `3명 ${three} 대 5명 ${five} — ${winChance(three, five)}`);
    assert.equal(rewardTier({ mine: three, theirs: five }), rewardTier({ mine: 0, theirs: five - three }));
    assert.ok(winPoints({ mine: three, theirs: five }) > winPoints({ mine: five, theirs: three }), '약한 쪽이 이기면 승점이 크다');
    // 3명 S급 Lv9와 5명 D급 Lv5는 매칭 폭 안팎을 가를 만큼 가깝다 — 인원으로 막지 않는다(기획자 확정)
    assert.ok(Math.abs(rosterPower(team(['관우', '장비', '조운'], 9)) - rosterPower(team(['헌제', '조식', '유선', '동소', '양수'], 5))) < 300);
  });
});
