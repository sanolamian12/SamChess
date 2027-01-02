/**
 * 개발 / 운영 구분 회귀 (`src/environment.ts`, 2026-10-22).
 *
 * 고정하는 것 — 개발(비움 · `development`)은 아무것도 막지 않는다 · 오타는 개발로 물러나지 않는다 ·
 * 운영은 개발용 지급 · 열린 CORS · 짧은 내부 비밀을 각각 따로 잡는다(하나만 틀려도).
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { INTERNAL_SECRET_MIN, adminApiProblems, adminMfaOff, gameApiProblems, samchessEnv, devSeasonFrom } from '../src/environment.ts';

test('관리자 MFA 끄기 — 개발에서만 꺼지고, 운영에서 off면 관리자 API가 안 뜬다', () => {
  assert.equal(adminMfaOff({}), false);
  assert.equal(adminMfaOff({ SAMCHESS_ADMIN_MFA: 'off' }), true);
  assert.equal(adminMfaOff({ SAMCHESS_ADMIN_MFA: 'OFF' }), false, '정확히 off만');
  assert.equal(adminMfaOff({ SAMCHESS_ENV: 'production', SAMCHESS_ADMIN_MFA: 'off' }), false);
  assert.deepEqual(adminApiProblems({ SAMCHESS_ADMIN_MFA: 'off' }), []);
  assert.deepEqual(adminApiProblems({ SAMCHESS_ENV: 'production' }), []);
  assert.match(adminApiProblems({ SAMCHESS_ENV: 'production', SAMCHESS_ADMIN_MFA: 'off' })[0]!, /ADMIN_MFA/);
});

const PROD_OK = {
  SAMCHESS_ENV: 'production', SAMCHESS_WEB_ORIGIN: 'https://play.example', INTERNAL_API_SECRET: 'x'.repeat(INTERNAL_SECRET_MIN),
};

test('개발은 막지 않는다 — 비움 · development, 개발용 지급이 켜져 있어도', () => {
  assert.equal(samchessEnv({}), 'development');
  assert.equal(samchessEnv({ SAMCHESS_ENV: '' }), 'development');
  assert.deepEqual(gameApiProblems({ SAMCHESS_DEV_GRANTS: '1' }), []);
  assert.deepEqual(gameApiProblems({ SAMCHESS_ENV: 'development', SAMCHESS_DEV_GRANTS: '1' }), []);
});

test('오타는 개발로 물러나지 않는다', () => {
  for (const v of ['prod', 'Production', 'dev']) {
    assert.equal(samchessEnv({ SAMCHESS_ENV: v }), null, v);
    assert.equal(gameApiProblems({ SAMCHESS_ENV: v }).length, 1, v);
  }
});

test('운영 — 다 갖추면 통과, 하나씩 틀리면 그것만 잡는다', () => {
  const LEGAL = { terms: '2027-02-01' };
  assert.deepEqual(gameApiProblems(PROD_OK, LEGAL), []);
  assert.match(gameApiProblems(PROD_OK, { terms: 'draft' }).join(), /초안.*terms/, '약관이 초안이면 안 뜬다');
  const one = (over: Record<string, string | undefined>, word: RegExp) => {
    const p = gameApiProblems({ ...PROD_OK, ...over }, LEGAL);
    assert.equal(p.length, 1, JSON.stringify(p));
    assert.match(p[0]!, word);
  };
  one({ SAMCHESS_DEV_GRANTS: '1' }, /DEV_GRANTS/);
  one({ SAMCHESS_DEV_SEASON: '2027-samguk' }, /DEV_SEASON/);
  one({ SAMCHESS_WEB_ORIGIN: undefined }, /CORS/);
  one({ INTERNAL_API_SECRET: 'x'.repeat(INTERNAL_SECRET_MIN - 1) }, /INTERNAL_API_SECRET/);
  assert.equal(gameApiProblems({ SAMCHESS_ENV: 'production', SAMCHESS_DEV_GRANTS: '1' }, LEGAL).length, 3, '셋 다 틀리면 셋 다 적는다');
});

test('개발용 시즌 옮기기 — 꼴이 틀리면 던지고, 운영에서는 관리자 API도 안 뜬다 (2026-12-26)', () => {
  const now = Date.UTC(2026, 11, 26, 5);
  assert.equal(devSeasonFrom({}, now), null);
  assert.equal(devSeasonFrom({ SAMCHESS_DEV_SEASON: '' }, now), null);
  assert.deepEqual(devSeasonFrom({ SAMCHESS_DEV_SEASON: '2027-samguk@2026-12-20' }, now), { id: '2027-samguk', openAt: Date.UTC(2026, 11, 20) });
  assert.deepEqual(devSeasonFrom({ SAMCHESS_DEV_SEASON: '2027-samguk' }, now), { id: '2027-samguk', openAt: Date.UTC(2026, 11, 26) });
  for (const bad of ['samguk', '2027-valentine', '2027-samguk@어제']) assert.throws(() => devSeasonFrom({ SAMCHESS_DEV_SEASON: bad }, now), /DEV_SEASON/);
  assert.equal(adminApiProblems({ SAMCHESS_ENV: 'production', SAMCHESS_DEV_SEASON: '2027-samguk' }).length, 1);
  assert.deepEqual(adminApiProblems({ SAMCHESS_DEV_SEASON: '2027-samguk' }), []);
});
