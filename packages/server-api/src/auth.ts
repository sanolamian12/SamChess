/**
 * Supabase가 발급한 액세스 토큰을 검증한다.
 *
 * **두 걸음이다** (2026-12-17 — 그전에는 요청마다 Supabase `/auth/v1/user`를 왕복했다).
 *  1. 서명 · 만료 — 프로젝트의 공개 키로 이 서버가 직접 본다(`jwt.ts`). 틀린 토큰은 여기서 끝나 DB도 안 건드린다
 *  2. 정지 · 삭제 · 끝난 세션 — DB의 `auth.users` · `auth.sessions`를 기본 키로 한 번 읽는다. 토큰만 보면 정지해도 만료까지
 *     최대 1시간 통과하므로, **캐시하지 않고 매번 본다** — 정지 · 해제가 예전처럼 다음 요청부터 바로 선다
 *
 * 공개 키로 판단할 수 없으면(옛 HS256 프로젝트 · 키를 막 바꾼 순간 · 키를 못 받아 옴) **예전처럼 Supabase에 묻는다** — 느릴 뿐 막히지 않는다.
 * 그 길로만 다니는 프로젝트는 `db:check`가 알린다(`signingKey`). 응답은 `@samchess/meta`의 `readAuthUser`가 읽는다.
 *
 * 대전 서버(`server/src/auth.ts`, 방에 들어올 때 한 번) · 관리자 API(`admin/auth.ts`, MFA의 `factors`가 그 응답에 있다)는 그대로 Supabase에 묻는다.
 * **정지된 계정이면 `null`이 아니라 `AccountBannedError`를 던진다** → 403 `account_banned`(`ban.ts`).
 */
import { readAuthUser } from '@samchess/meta';
import { pool } from './db.ts';
import { checkJwt, readJwks } from './jwt.ts';
import type { KeySet } from './jwt.ts';
import { setContextUid } from './requestContext.ts';
import { AccountBannedError } from './ban.ts';

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name}이 없다 — .env를 확인할 것`);
  return v;
}

const SUPABASE_URL = requireEnv('SUPABASE_URL');
const SUPABASE_ANON_KEY = requireEnv('SUPABASE_ANON_KEY');
const AUTH_URL = `${SUPABASE_URL.replace(/\/+$/, '')}/auth/v1`;

export interface AuthedUser {
  uid: string;
}

// ── 공개 키 ───────────────────────────────────────────────────

/** Supabase가 이 주소에 주는 캐시 시간과 같다(`max-age=600`, 2026-12-17 실측) */
const JWKS_TTL_MS = 10 * 60_000;
/** 처음 보는 키 · 실패가 이어져도 이보다 자주 받으러 가지 않는다 */
const JWKS_RETRY_MS = 30_000;
const JWKS_TIMEOUT_MS = 3_000;

let keys: KeySet = new Map();
let loadedAt = -Infinity;
let triedAt = -Infinity;
let loading: Promise<void> | null = null;

/** 받아 온다 — 동시에 여럿이 불러도 한 번. 실패하면 가진 키를 그대로 쓴다 */
function loadKeys(): Promise<void> {
  if (loading) return loading;
  if (performance.now() - triedAt < JWKS_RETRY_MS) return Promise.resolve();
  triedAt = performance.now();
  loading = (async () => {
    try {
      const res = await fetch(`${AUTH_URL}/.well-known/jwks.json`, { signal: AbortSignal.timeout(JWKS_TIMEOUT_MS) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      keys = readJwks(await res.json());
      loadedAt = performance.now();
      if (keys.size === 0) console.warn('[auth] 공개 키(ES256)가 없는 프로젝트다 — 요청마다 Supabase에 묻는다');
    } catch (e) {
      console.warn('[auth] 공개 키를 못 받았다 — 가진 키로 보고, 없으면 Supabase에 묻는다:', e instanceof Error ? e.message : e);
    } finally {
      loading = null;
    }
  })();
  return loading;
}

async function checkLocally(token: string): Promise<ReturnType<typeof checkJwt>> {
  // 오래됐으면 뒤에서 새로 받는다 — 요청은 가진 키로 바로 간다
  if (performance.now() - loadedAt > JWKS_TTL_MS && keys.size > 0) void loadKeys();
  const first = checkJwt(token, keys, AUTH_URL, Date.now());
  if (first.kind !== 'unknown') return first;
  await loadKeys();
  return checkJwt(token, keys, AUTH_URL, Date.now());
}

// ── 확인 ──────────────────────────────────────────────────────

/** 서명은 맞는 토큰의 계정이 지금도 들어올 수 있는가 — `/auth/v1/user`가 보던 것과 같은 셋(정지 · 삭제 · 끝난 세션) */
async function accountState(uid: string, sessionId: string | null): Promise<'ok' | 'banned' | 'gone'> {
  const r = await pool.query<{ banned: boolean; deleted: boolean; live: boolean }>(
    `select coalesce(u.banned_until > now(), false) as banned, u.deleted_at is not null as deleted,
            $2::uuid is null or exists (select 1 from auth.sessions s where s.id = $2::uuid and s.user_id = u.id) as live
       from auth.users u where u.id = $1`,
    [uid, sessionId],
  );
  const row = r.rows[0];
  if (!row || row.deleted) return 'gone';
  if (row.banned) return 'banned';
  return row.live ? 'ok' : 'gone';
}

async function askSupabase(token: string): Promise<string | null> {
  const res = await fetch(`${AUTH_URL}/user`, {
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` },
  });
  const body: unknown = await res.json().catch(() => null);
  const r = readAuthUser(res.status, body, token, Date.now());
  if (r.kind === 'banned') throw new AccountBannedError(r.uid);
  return r.kind === 'ok' ? r.uid : null;
}

/**
 * 「들어올 수 있다」를 잠깐 기억한다 (2026-12-18, 과부하) — **입장 줄의 묻기(`POST /enter`)만 읽는다.** 기다리는 1,000명이 5초마다
 * 물으면 계정 확인만으로 초당 200번이다. 다른 요청은 그대로 매번 본다 — 「정지 · 로그아웃은 다음 요청부터 바로 선다」(2026-12-17,
 * `smoke_account`)를 지킨다. 줄에 선 사람은 아무것도 못 하므로 정지가 15초 늦게 보여도 잃는 것이 없다. 「안 된다」는 기억하지 않는다.
 */
const OK_MEMO_MS = 15_000;
const OK_MEMO_LIMIT = 20_000;
const okMemo = new Map<string, number>();

async function uidOf(token: string, memo: boolean): Promise<string | null> {
  const local = await checkLocally(token);
  if (local.kind === 'invalid') return null;
  if (local.kind === 'unknown') return askSupabase(token);
  const key = `${local.uid}:${local.sessionId ?? ''}`;
  const at = okMemo.get(key);
  if (memo && at !== undefined && Date.now() - at < OK_MEMO_MS) return local.uid;
  const state = await accountState(local.uid, local.sessionId);
  if (state === 'ok') {
    okMemo.delete(key);
    okMemo.set(key, Date.now());
    if (okMemo.size > OK_MEMO_LIMIT) okMemo.delete(okMemo.keys().next().value!);
  }
  if (state === 'banned') throw new AccountBannedError(local.uid);
  return state === 'ok' ? local.uid : null;
}

/** `memo` — 입장 줄의 묻기만(위 `okMemo`). 다른 길은 넘기지 않는다 */
export async function verifyToken(authHeader: string | undefined, memo = false): Promise<AuthedUser | null> {
  if (!authHeader?.startsWith('Bearer ')) return null;
  const token = authHeader.slice('Bearer '.length);
  if (!token) return null;

  const uid = await uidOf(token, memo);
  if (!uid) return null;
  // 이 요청의 계정 — 수상한 거절을 계정에 붙인다(`ledger.ts`의 `recordReject`, 2026-11-12)
  setContextUid(uid);
  return { uid };
}
