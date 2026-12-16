/**
 * Supabase 액세스 토큰을 **이 서버에서** 확인한다 (2026-12-17) — 서명 · 만료 · 발급자만 본다.
 *
 * 그전에는 요청마다 Supabase `/auth/v1/user`를 왕복했다. 접속 핑이 10초마다 오므로 동접 1,000명이면 그것만 초당 100번이다.
 *
 * **순수 함수다** — 공개 키와 시각을 인자로 받는다(키를 받아 오는 것은 `auth.ts`). 답은 셋이다.
 *
 * | 답 | 뜻 |
 * |---|---|
 * | `ok` | 우리 프로젝트가 서명했고 아직 안 끝난 사용자 토큰. **정지 · 삭제 · 로그아웃은 여기서 모른다** — `auth.ts`가 DB에서 본다 |
 * | `invalid` | 틀린 것이 확실하다 — 물어볼 것도 없이 401 |
 * | `unknown` | 가진 키로는 판단할 수 없다(옛 HS256 · 처음 보는 키) — 부르는 쪽이 예전처럼 Supabase에 묻는다 |
 *
 * 알고리즘은 **토큰이 아니라 우리 목록이 정한다** — `alg: none`이나 공개 키를 HMAC 비밀로 쓰는 바꿔치기가 설 자리가 없다.
 */
import { createPublicKey, verify } from 'node:crypto';
import type { JsonWebKey, KeyObject } from 'node:crypto';

export type JwtCheck =
  | { kind: 'ok'; uid: string; sessionId: string | null }
  | { kind: 'invalid' }
  | { kind: 'unknown' };

/** `kid` → ES256 공개 키 */
export type KeySet = ReadonlyMap<string, KeyObject>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `/auth/v1/.well-known/jwks.json`의 본문 → 쓸 수 있는 키. 모르는 종류는 건너뛴다(그 토큰은 `unknown`이 된다) */
export function readJwks(body: unknown): KeySet {
  const keys = (body as { keys?: unknown } | null)?.keys;
  const out = new Map<string, KeyObject>();
  if (!Array.isArray(keys)) return out;
  for (const k of keys as (JsonWebKey & { kid?: unknown })[]) {
    if (typeof k?.kid !== 'string' || k.kty !== 'EC' || k.crv !== 'P-256') continue;
    try {
      out.set(k.kid, createPublicKey({ key: k, format: 'jwk' }));
    } catch { /* 모양이 깨진 키 하나가 나머지를 막지 않는다 */ }
  }
  return out;
}

const part = (s: string): Record<string, unknown> | null => {
  try {
    const v: unknown = JSON.parse(Buffer.from(s, 'base64url').toString('utf8'));
    return v && typeof v === 'object' ? v as Record<string, unknown> : null;
  } catch {
    return null;
  }
};

/** `issuer`는 `{SUPABASE_URL}/auth/v1` — 다른 프로젝트(개발 ↔ 운영)의 토큰을 거른다 */
export function checkJwt(token: string, keys: KeySet, issuer: string, nowMs: number): JwtCheck {
  const seg = token.split('.');
  if (seg.length !== 3) return { kind: 'invalid' };
  const [h, p, s] = seg as [string, string, string];
  const head = part(h);
  const body = part(p);
  if (!head || !body) return { kind: 'invalid' };

  const key = head['alg'] === 'ES256' && typeof head['kid'] === 'string' ? keys.get(head['kid']) : undefined;
  if (!key) return { kind: 'unknown' };

  // JWT의 ES256 서명은 DER이 아니라 r‖s 64바이트다
  if (!verify('sha256', Buffer.from(`${h}.${p}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url'))) return { kind: 'invalid' };

  if (typeof body['exp'] !== 'number' || body['exp'] * 1000 <= nowMs) return { kind: 'invalid' };
  if (body['iss'] !== issuer || body['aud'] !== 'authenticated') return { kind: 'invalid' };
  if (typeof body['sub'] !== 'string' || !UUID.test(body['sub'])) return { kind: 'invalid' };
  const sid = body['session_id'];
  return { kind: 'ok', uid: body['sub'], sessionId: typeof sid === 'string' && UUID.test(sid) ? sid : null };
}
