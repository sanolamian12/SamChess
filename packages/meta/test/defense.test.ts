/**
 * 방어 기록 읽기 (2026-10-28, `defense.ts` · GDD §8.8 단계 5) — 결말 · 막은 판 · 승률.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  OUTMATCHED_CHANCE, SIEGE_HELD_FROM_MS, SIEGE_HELD_GRAIN, SIEGE_HELD_INVARIANTS, SIEGE_HELD_MIN_ATTACKERS, defenseHeld, heldRewarded, defenseRate, defenseResultOf, outmatched, powerGap,
  tallyUnseen, winChance,
} from '../src/index.ts';

describe('방어 기록', () => {
  it('결말은 방어자(북군)에게서 본다 — 이탈은 따로 적되 막은 판이다', () => {
    assert.equal(defenseResultOf('P2', 'settled'), 'held');
    assert.equal(defenseResultOf('P1', 'settled'), 'fell');
    assert.equal(defenseResultOf(null, 'settled'), 'draw');
    assert.equal(defenseResultOf('P2', 'abandoned'), 'abandoned');
    assert.deepEqual((['held', 'fell', 'draw', 'abandoned'] as const).filter(defenseHeld), ['held', 'abandoned']);
  });

  it('승률 — 판이 없으면 null(「—」), 있으면 막은 판 / 전부', () => {
    assert.equal(defenseRate({ total: 0, held: 0 }), null);
    assert.equal(defenseRate({ total: 4, held: 3 }), 0.75);
  });
});

describe('격차 완화 (2026-12-25, 수익 모델 결정 20)', () => {
  const vs = (attackerPower: number, defenderPower: number) => ({ attackerPower, defenderPower });

  it('중과부적 — 공격자 예상 승률 80%(전투력 차 약 139)부터, 우리가 더 세면 아니다', () => {
    assert.equal(OUTMATCHED_CHANCE, 0.8);
    assert.deepEqual([138, 139, 0, -200].map((d) => outmatched(vs(900 + d, 900))), [false, true, false, false]);
    assert.ok(winChance(1099, 957) >= OUTMATCHED_CHANCE, '기획의 예(결제자 1099 대 무과금 957)');
  });

  it('「우리보다 +n」 — 공격자가 더 셌을 때만', () => {
    assert.deepEqual([powerGap(vs(1099, 957)), powerGap(vs(900, 900)), powerGap(vs(800, 900))], [142, null, null]);
  });

  it('안 본 판의 셈 — 막은 수 · 중과부적은 결말로 가르고 · 상은 규칙이 들어온 뒤 막은 판(이탈 포함)만', () => {
    const row = (result: 'held' | 'fell' | 'draw' | 'abandoned', attackerPower: number, at = SIEGE_HELD_FROM_MS, attackers = 5) =>
      ({ result, at, attackers, ...vs(attackerPower, 900) });
    assert.deepEqual(
      tallyUnseen([row('held', 1100), row('held', 800), row('abandoned', 900), row('fell', 1100), row('fell', 1100), row('fell', 910),
        row('draw', 1100), row('held', 900, SIEGE_HELD_FROM_MS - 1)]),
      { attacks: 8, held: 4, outmatchedFell: 2, outmatchedHeld: 1, grain: 3 * SIEGE_HELD_GRAIN });
    assert.deepEqual(tallyUnseen([]), { attacks: 0, held: 0, outmatchedFell: 0, outmatchedHeld: 0, grain: 0 });
  });

  it('★ 수성 상은 공격대 4명 이상을 막아 냈을 때만 — 3명 판의 막음은 막은 수에는 든다 (결정 33)', () => {
    assert.equal(SIEGE_HELD_MIN_ATTACKERS, 4);
    const row = (result: 'held' | 'abandoned' | 'fell', attackers: number) => ({ result, at: SIEGE_HELD_FROM_MS, attackers, ...vs(900, 900) });
    assert.deepEqual([3, 4, 5].map((n) => heldRewarded(row('held', n))), [false, true, true]);
    assert.equal(heldRewarded(row('abandoned', 3)), false, '3명이 버려 둔 판도 상은 없다');
    assert.equal(heldRewarded(row('fell', 5)), false);
    const t = tallyUnseen([row('held', 3), row('held', 3), row('abandoned', 4), row('held', 5)]);
    assert.deepEqual([t.held, t.grain], [4, 2 * SIEGE_HELD_GRAIN], '막은 수 4 · 상 2');
  });

  it('상과 참가비의 관계', () => {
    for (const [what, holds] of SIEGE_HELD_INVARIANTS) assert.ok(holds, what);
  });
});
