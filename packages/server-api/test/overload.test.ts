/**
 * 버거움 단계와 버리는 순서 (`overload.ts`, 2026-12-18 기획자)
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { LOAD_LEVEL_MAX } from '@samchess/meta';

// overload.ts는 db.ts(풀)를 읽는다 — 풀은 연결을 미리 열지 않으므로 주소만 있으면 된다
process.env['SUPABASE_DB_URL'] ??= 'postgres://u:p@localhost:1/db';
const { loadLevel, tierOf } = await import('../src/overload.ts');

describe('버거움', () => {
  it('셋 중 가장 나쁜 것이 단계를 정한다', () => {
    assert.equal(loadLevel(0, 10, 5), 0);
    assert.equal(loadLevel(25, 10, 5), 1);
    assert.equal(loadLevel(0, 320, 5), 2);
    assert.equal(loadLevel(0, 10, 700), 3);
    assert.equal(loadLevel(7000, 10, 5), LOAD_LEVEL_MAX);
    assert.equal(loadLevel(1e6, 1e6, 1e6), LOAD_LEVEL_MAX);
  });

  it('기획자와 정한 버리는 순서 — 랭킹 · 목록 → 우편 · 방어 기록 → 접속 핑 → 판 시작 · 저장 → 싸우는 판', () => {
    const order = [
      ['GET /ranking', 'GET /war/targets', 'GET /siege/targets'],
      ['GET /mail', 'GET /defense'],
      ['POST /presence', 'POST /enter'],
      ['PUT /profile', 'POST /battle/ai-start', 'POST /siege/match', 'POST /raid/start', 'POST /market/gacha', 'POST /없는길'],
      ['POST /battle/ai-intents', 'POST /battle/ai-result', 'POST /raid/intents', 'POST /raid/result', 'POST /internal/battle-result', 'POST /leave'],
    ];
    order.forEach((routes, tier) => { for (const r of routes) assert.equal(tierOf(r), tier, r); });
  });

  it('가장 높은 단계에서도 싸우는 판의 수는 받는다', () => {
    assert.ok(tierOf('POST /battle/ai-intents') >= LOAD_LEVEL_MAX);
  });
});
