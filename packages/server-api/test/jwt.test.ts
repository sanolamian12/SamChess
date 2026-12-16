/**
 * 액세스 토큰을 이 서버에서 확인하기 (2026-12-17, `src/jwt.ts`).
 *
 * 로그인의 문이라 **통과하는 것 하나보다 막히는 것들**을 고정한다 — 고친 내용 · 남의 키 · 만료 · 다른 프로젝트 · `alg` 바꿔치기.
 */
import assert from 'node:assert/strict';
import { createHmac, generateKeyPairSync, sign } from 'node:crypto';
import type { KeyObject } from 'node:crypto';
import { describe, it } from 'node:test';
import { checkJwt, readJwks } from '../src/jwt.ts';

const ISS = 'https://abc.supabase.co/auth/v1';
const NOW = Date.parse('2026-12-17T00:00:00Z');
const UID = '11111111-2222-3333-4444-555555555555';
const SID = '99999999-8888-7777-6666-555555555555';

const ours = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const theirs = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const jwk = ours.publicKey.export({ format: 'jwk' });
const KEYS = readJwks({ keys: [{ ...jwk, kid: 'k1', alg: 'ES256', use: 'sig' }] });

const enc = (o: object): string => Buffer.from(JSON.stringify(o)).toString('base64url');
const claims = { sub: UID, session_id: SID, iss: ISS, aud: 'authenticated', role: 'authenticated', exp: NOW / 1000 + 3600 };
const make = (body: object = claims, head: object = { alg: 'ES256', kid: 'k1', typ: 'JWT' }, key: KeyObject = ours.privateKey): string => {
  const data = `${enc(head)}.${enc(body)}`;
  return `${data}.${sign('sha256', Buffer.from(data), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
};
const kind = (token: string, now = NOW): string => checkJwt(token, KEYS, ISS, now).kind;

describe('checkJwt', () => {
  it('우리 키로 서명한 살아 있는 토큰은 ok — 계정 · 세션을 싣는다', () => {
    assert.deepEqual(checkJwt(make(), KEYS, ISS, NOW), { kind: 'ok', uid: UID, sessionId: SID });
  });

  it('내용을 고치면(남의 uid) 서명이 안 맞는다', () => {
    const [h, , s] = make().split('.');
    assert.equal(kind(`${h}.${enc({ ...claims, sub: SID })}.${s}`), 'invalid');
  });

  it('남의 키로 서명하고 우리 kid를 달아도 막힌다', () => {
    assert.equal(kind(make(claims, { alg: 'ES256', kid: 'k1' }, theirs.privateKey)), 'invalid');
  });

  it('만료 — 끝나는 그 순간부터 막힌다', () => {
    assert.equal(kind(make(), NOW + 3_599_999), 'ok');
    assert.equal(kind(make(), NOW + 3_600_000), 'invalid');
    const { exp: _, ...noExp } = claims;
    assert.equal(kind(make(noExp)), 'invalid');
  });

  it('다른 프로젝트 · 다른 쓰임 · uid가 아닌 sub는 막힌다', () => {
    assert.equal(kind(make({ ...claims, iss: 'https://other.supabase.co/auth/v1' })), 'invalid');
    assert.equal(kind(make({ ...claims, aud: 'service' })), 'invalid');
    assert.equal(kind(make({ ...claims, sub: "x' or 1=1" })), 'invalid');
  });

  it('alg 바꿔치기는 결코 ok가 아니다 — none · 공개 키를 비밀로 쓴 HS256', () => {
    const none = `${enc({ alg: 'none', kid: 'k1' })}.${enc(claims)}.`;
    assert.equal(kind(none), 'unknown');
    const data = `${enc({ alg: 'HS256', kid: 'k1' })}.${enc(claims)}`;
    const pem = ours.publicKey.export({ type: 'spki', format: 'pem' });
    assert.equal(kind(`${data}.${createHmac('sha256', pem).update(data).digest('base64url')}`), 'unknown');
  });

  it('처음 보는 키는 unknown — Supabase에 묻는다', () => {
    assert.equal(kind(make(claims, { alg: 'ES256', kid: 'k2' })), 'unknown');
  });

  it('토큰이 아닌 글자는 invalid, 빈 서명도 invalid', () => {
    for (const t of ['x', 'a.b', 'a.b.c', '..', `${enc({ alg: 'ES256' })}.%%%.c`]) assert.equal(kind(t), 'invalid', t);
    assert.equal(kind(make().replace(/[^.]+$/, '')), 'invalid');
  });

  it('세션이 없는 토큰은 sessionId만 null', () => {
    const { session_id: _, ...rest } = claims;
    assert.deepEqual(checkJwt(make(rest), KEYS, ISS, NOW), { kind: 'ok', uid: UID, sessionId: null });
  });
});

describe('readJwks', () => {
  it('모르는 종류 · 깨진 키는 건너뛰고 나머지를 쓴다', () => {
    const set = readJwks({ keys: [{ kty: 'RSA', kid: 'r' }, { kty: 'EC', crv: 'P-256', kid: 'bad', x: '!', y: '!' }, null, { ...jwk, kid: 'good' }] });
    assert.deepEqual([...set.keys()], ['good']);
  });
  it('본문이 틀리면 빈 목록', () => {
    for (const b of [null, {}, { keys: 'x' }, 'x']) assert.equal(readJwks(b).size, 0);
  });
});
