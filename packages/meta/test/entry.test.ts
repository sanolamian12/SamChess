/**
 * 입장 자리와 대기열 — 앉힐까 세울까 (`entry.ts`, 2026-12-18 기획자)
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ENTRY_INVARIANTS, entryDecision, validSeatCap } from '../src/index.ts';
import type { EntryFacts } from '../src/index.ts';

const base: EntryFacts = { seated: false, fighting: false, cap: 10, occupancy: 0, ahead: null, waiting: 0, overloaded: false };
const at = (f: Partial<EntryFacts>) => entryDecision({ ...base, ...f });

describe('입장', () => {
  it('시간들의 관계', () => {
    for (const [what, holds] of ENTRY_INVARIANTS) assert.ok(holds, what);
  });

  it('문턱 아래면 곧장 앉는다 · 문턱이 없으면 언제나', () => {
    assert.deepEqual(at({ occupancy: 9 }), { seated: true });
    assert.deepEqual(at({ cap: null, occupancy: 99_999 }), { seated: true });
  });

  it('문턱에 닿으면 줄 끝에 선다 — 번호는 1부터', () => {
    assert.deepEqual(at({ occupancy: 10 }), { seated: false, position: 1 });
    assert.deepEqual(at({ occupancy: 10, waiting: 4 }), { seated: false, position: 5 });
  });

  it('줄이 있으면 빈자리가 있어도 새로 온 사람은 줄 뒤에 — 건너뛰지 않는다', () => {
    assert.deepEqual(at({ occupancy: 8, waiting: 3 }), { seated: false, position: 4 });
  });

  it('빈자리는 줄의 앞사람부터', () => {
    // 빈자리 둘 — 앞에 0 · 1명이 선 사람은 앉고, 2명이 선 사람은 3번
    assert.deepEqual(at({ occupancy: 8, ahead: 0, waiting: 3 }), { seated: true });
    assert.deepEqual(at({ occupancy: 8, ahead: 1, waiting: 3 }), { seated: true });
    assert.deepEqual(at({ occupancy: 8, ahead: 2, waiting: 3 }), { seated: false, position: 3 });
  });

  it('이미 앉은 사람 · 싸우던 판으로 돌아가는 사람은 줄을 안 선다', () => {
    assert.deepEqual(at({ occupancy: 50, waiting: 30, seated: true }), { seated: true });
    assert.deepEqual(at({ occupancy: 50, waiting: 30, fighting: true }), { seated: true });
  });

  it('서버가 버거운 동안은 빈자리가 있어 보여도 새로 앉히지 않는다 — 돌려보낸 핑 때문에 자리가 비어 보인다', () => {
    assert.deepEqual(at({ occupancy: 2, overloaded: true }), { seated: false, position: 1 });
    assert.deepEqual(at({ occupancy: 2, ahead: 0, waiting: 1, overloaded: true }), { seated: false, position: 1 });
    // 이미 앉은 사람은 그대로
    assert.deepEqual(at({ occupancy: 2, overloaded: true, seated: true }), { seated: true });
  });

  it('문턱 0 — 아무도 새로 못 들어온다(점검 직전)', () => {
    assert.deepEqual(at({ cap: 0 }), { seated: false, position: 1 });
    assert.deepEqual(at({ cap: 0, fighting: true }), { seated: true });
  });

  it('관리자가 넣는 문턱', () => {
    assert.ok(validSeatCap(null) && validSeatCap(0) && validSeatCap(700));
    assert.ok(!validSeatCap(-1) && !validSeatCap(1.5) && !validSeatCap('700') && !validSeatCap(1e9));
  });
});
