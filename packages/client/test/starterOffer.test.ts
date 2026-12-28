/**
 * 스타트업 패키지 권유 — 하루(UTC) 한 번 (2026-12-25 결정 32, `screens/starterOffer.ts`)
 */
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { starterOfferKey, takeStarterOffer } from '../src/screens/starterOffer.ts';
import type { DayStore } from '../src/screens/starterOffer.ts';

const mem = (): DayStore & { m: Map<string, string> } => {
  const m = new Map<string, string>();
  return { m, get: (k) => m.get(k) ?? null, set: (k, v) => { m.set(k, v); } };
};

describe('스타트업 패키지 권유 — 하루 한 번', () => {
  it('같은 날 두 번은 안 서고, UTC 자정을 넘으면 다시 선다', () => {
    const s = mem();
    const day = Date.UTC(2027, 0, 10, 9);
    assert.equal(takeStarterOffer(s, 'u1', day), true, '첫 들름');
    assert.equal(takeStarterOffer(s, 'u1', day + 3_600_000), false, '같은 날 다시 들름');
    assert.equal(takeStarterOffer(s, 'u1', Date.UTC(2027, 0, 10, 23, 59, 59)), false, '23:59Z도 같은 날');
    assert.equal(takeStarterOffer(s, 'u1', Date.UTC(2027, 0, 11, 0, 0, 0)), true, '00:00Z — 다음 날');
    assert.equal(s.m.get(starterOfferKey('u1')), '2027-01-11');
  });

  it('계정마다 따로 — 같은 기기의 다른 계정은 제 날을 쓴다', () => {
    const s = mem();
    const day = Date.UTC(2027, 0, 10, 9);
    assert.equal(takeStarterOffer(s, 'u1', day), true);
    assert.equal(takeStarterOffer(s, 'u2', day), true);
    assert.equal(takeStarterOffer(s, 'u1', day + 1), false);
  });
});
