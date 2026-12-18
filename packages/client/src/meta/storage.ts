/**
 * 계정 저장 — **`server-api`가 정본이다** (H3a, 2026-08-20에 `localStorage`에서 옮겼다).
 *
 * `@samchess/meta`는 순수 규칙만 갖고 I/O를 모른다. 저장 자리를 여기 하나로 몰아 두면
 * 저장 위치가 바뀔 때 **이 파일만** 바뀐다 — 룰 엔진과 화면 사이에 `playback.ts`를 둔 것과
 * 같은 이유다.
 *
 * ────────────────────────────────────────────────────────────────
 * 로컬은 이제 **캐시**다 — 정본이 아니다
 * ────────────────────────────────────────────────────────────────
 *
 * `localStorage`(`samchess.profile.cache`)에는 마지막으로 서버에서 받은 스냅샷을
 * 하나 둔다. 서버가 안 닿을 때 **읽기만** 이걸로 물러난다(오프라인 표시와 함께) —
 * **쓰기는 막는다.** 오프라인 상태에서 진행한 것을 로컬에 몰래 쌓아 두면, 나중에
 * 서버 값과 갈라져 어느 쪽이 정본인지 다시 정해야 하는 문제가 생긴다(§5-92).
 *
 * > **주의: 이름을 바꾸면 id가 바뀐다** (GDD §9). 장수 id는 이름에서 만든 로마자
 * > 슬러그라, 「장요 → 장료」 같은 정정이 생기면 저장된 프로필의 키가 어긋난다.
 * > 없어진 id를 지우는 것도, 옛 형식을 되접는 것도 `@samchess/meta`의
 * > `migrateProfile()`이 한다 — **이 파일에는 읽고 쓰는 일만 남긴다.**
 */

import { migrateProfile, createProfile, normalizeCityName, starterProfile } from '@samchess/meta';
import type { PlayerProfile } from '@samchess/meta';
import { getAccessToken } from './auth.ts';
import { AccountBannedError, banFromResponse, reportBan } from './ban.ts';
import { t } from '../i18n/index.ts';

const CACHE_KEY = 'samchess.profile.cache';

/** 서버 API 주소. `battle/online.ts`의 `serverUrl()`과 같은 결이다 */
export function apiUrl(): string {
  const env = (import.meta as { env?: Record<string, string | undefined> }).env;
  return env?.['VITE_SAMCHESS_API'] ?? 'http://localhost:8787';
}

/** 마지막으로 서버가 준 값을 그대로 읽는다 — 검증하지 않는다(캐시가 곧 정본이던 값이다) */
function readCache(): PlayerProfile | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    return raw ? migrateProfile(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

function writeCache(profile: PlayerProfile): void {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(profile)); } catch { /* 무시 */ }
}

/** 마지막 서버 왕복이 실패했는가 — 화면이 "오프라인" 표시를 켤 때 읽는다 */
let offline = false;
export function isOffline(): boolean { return offline; }

/**
 * **서버가 붐벼 돌려보냈다** (2026-12-18 기획자, `server-api/src/overload.ts`) — 기다렸다 몇 번 다시 보내도 안 됐다. 돌려보낸 요청은
 * 서버에서 아무 일도 하지 않았다. 부르는 쪽의 「못 닿았다 → 로컬로 계산」으로 흘려보내지 않는다 — 화면에서만 성사된다.
 * 말은 `App`이 그 건물의 사람으로 한다(`onServerBusy` · `say.busy.*`).
 */
export class ServerBusyError extends Error {
  constructor(path: string) { super(`서버가 붐빈다 — ${path}`); this.name = 'ServerBusyError'; }
}

/** 요청의 끝 — 서버 쪽 끝(DB 연결 10초 + 문장 15초)보다 길다. 그 안에 답이 없으면 연결 자체가 죽은 것이다 */
const REQUEST_TIMEOUT_MS = 30_000;
/** 붐빔(503)을 받으면 이만큼 더 보낸다 — 기다림은 서버의 `Retry-After`와 횟수로 늘리고, 사람마다 흩뿌린다(한꺼번에 몰려 돌아오지 않게) */
const BUSY_RETRIES = 2;
const BUSY_WAIT_MAX_MS = 15_000;
/** 다시 안 보내는 길 — 저마다 제 간격으로 다시 온다(핑 10초 · 입장 묻기 5초) */
const NO_RETRY = new Set(['/presence', '/enter', '/leave']);
/**
 * 붐빔을 사람에게 말하는 길 — **사람이 한 일**만. 뒤에서 도는 읽기(계정 · 우편 · 방어 기록)와 핑은 말없이 넘어간다 —
 * 아무것도 안 눌렀는데 「방금 하신 일은 반영되지 않았다」가 서면 거짓말이다. 읽기 중에는 사람이 연 랭킹 · 상대 목록만 말한다.
 */
const LOUD_GET = ['/ranking', '/war/targets', '/siege/targets'];
const QUIET = new Set(['/presence', '/enter', '/leave', '/battle/warm', '/defense/seen']);
const loud = (path: string, method: string): boolean => {
  const bare = path.split('?')[0]!;
  if (QUIET.has(bare)) return false;
  // 계정 저장은 시계(군량 정산)로도 나간다 — 사람이 누른 일이 아닐 때가 많다. 저장은 늘 계정 전체라 다음 저장이 다시 싣는다
  if (method === 'PUT' && bare === '/profile') return false;
  return method !== 'GET' || LOUD_GET.some((p) => bare.startsWith(p));
};

let busyAt = 0;
const busyListeners = new Set<() => void>();
/** 방금(3초 안) 붐빔으로 실패했는가 — 「서버에 닿지 못했다」를 대신 말하지 않게(`App`이 이미 말했다) */
export const justBusy = (): boolean => Date.now() - busyAt < 3_000;
/**
 * 「서버에 닿지 못했다 — 아무것도 바뀌지 않았다」 — 방금 붐빔으로 돌려보내졌으면 `null`(그 말은 `App`이 그 건물의 사람으로 이미 했다).
 * 한 번의 실패에 두 사람이 서지 않게 화면이 `t('server.offline')` 대신 이것을 쓴다.
 */
export const offlineSay = (): string | null => (justBusy() ? null : t('server.offline'));
export function onServerBusy(fn: () => void): () => void {
  busyListeners.add(fn);
  return () => { busyListeners.delete(fn); };
}

const sleep = (ms: number): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
/** 몇 번째 다시 보내기인가 · 서버가 말한 초 → 기다릴 ms. 0.5 ~ 1.5배로 흩뿌린다 */
function busyWait(attempt: number, retryAfter: string | null): number {
  const told = Number(retryAfter) * 1000;
  const base = Math.max(Number.isFinite(told) ? told : 0, 1000 * 2 ** attempt);
  return Math.min(BUSY_WAIT_MAX_MS, base * (0.5 + Math.random()));
}

/** `meta/aiBattle.ts`도 쓴다 — 계정 API를 부르는 자리는 이 함수 하나다 */
export async function authedFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const token = await getAccessToken();
  if (!token) throw new Error('로그인이 필요하다');
  const method = (init.method ?? 'GET').toUpperCase();
  const retries = NO_RETRY.has(path) ? 0 : BUSY_RETRIES;
  for (let attempt = 0; ; attempt += 1) {
    const res = await fetch(`${apiUrl()}${path}`, {
      ...init,
      signal: init.signal ?? AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers: { ...init.headers, Authorization: `Bearer ${token}` },
    });
    // 정지된 계정 — 부르는 쪽의 폴백(오프라인 · 로컬 계산)으로 흘려보내지 않고 던진다. 안내는 `App`이 띄운다(`ban.ts`)
    const ban = await banFromResponse(res.clone());
    if (ban) { reportBan(ban); throw new AccountBannedError(ban); }
    if (res.status !== 503) return res;
    // 붐빈다 — 돌려보낸 요청은 아무 일도 안 했으므로 다시 보내도 두 번 되지 않는다(서버의 503은 전부 그렇다 — `overload.ts` · `ban.ts`)
    if (attempt >= retries) break;
    await sleep(busyWait(attempt, res.headers.get('Retry-After')));
  }
  busyAt = Date.now();
  if (loud(path, method)) for (const fn of busyListeners) fn();
  throw new ServerBusyError(path);
}

/**
 * 로그인한 계정의 프로필을 읽는다.
 *
 * - 서버에 있으면 그대로 돌려주고 캐시를 갱신한다.
 * - 서버에 **없으면**(404) 로컬 캐시가 남아 있는 경우에만 그걸 한 번 올린다(1회 이전) —
 *   그 외에는 `null`(새 계정 흐름으로 보낸다).
 * - 서버에 **못 닿으면** 캐시를 읽기 전용으로 돌려주고 `isOffline()`을 켠다.
 */
export async function loadProfile(): Promise<PlayerProfile | null> {
  try {
    const res = await authedFetch('/profile');
    if (res.status === 404) {
      offline = false;
      const cached = readCache();
      if (!cached) return null;
      await saveProfile(cached); // 1회 이전 — 실패해도 화면은 이 값으로 시작한다
      return cached;
    }
    if (!res.ok) throw new Error(`GET /profile → ${res.status}`);
    const profile = migrateProfile(await res.json());
    offline = false;
    if (profile) writeCache(profile);
    return profile;
  } catch (err) {
    // 정지는 「못 닿음」이 아니다 — 캐시로 물러나면 정지된 계정이 오프라인처럼 돈다
    if (err instanceof AccountBannedError) throw err;
    console.warn('[storage] 프로필을 못 읽었다 — 캐시로 물러난다', err);
    offline = true;
    return readCache();
  }
}

/**
 * 저장한다. **실패해도 던지지 않는다** — 온라인이 안 되는 것 때문에 게임이 멈추면
 * 안 된다(§5-61과 같은 결). 성공했을 때만 캐시를 갱신한다 — 실패한 쓰기를 캐시에
 * 반영하면 다음에 오프라인으로 물러날 때 "저장 안 된 것"을 저장된 것처럼 보여 준다.
 *
 * **호출 순서대로 하나씩 나간다** — `App.tsx`의 `setProfile()`은 부르고 기다리지
 * 않는다(화면이 매번 저장 완료를 기다리면 느려진다). 그런데 클릭이 잦으면 `PUT`이
 * 여러 개 동시에 날아가고, **네트워크는 보낸 순서대로 도착한다고 보장하지 않는다** —
 * 늦게 보낸 것이 먼저 land하면 그 뒤에 도착하는 **먼저 보낸(옛) 값이 나중에 덮어써
 * 최신 상태를 지운다.** 그래서 여기서 앞선 저장이 끝나기 전에는 다음 저장의 요청
 * 자체를 시작하지 않는다 — 응답을 기다렸다가 보내면 도착 순서가 보낸 순서와 같아진다.
 */
let writeQueue: Promise<unknown> = Promise.resolve();

/**
 * 지금까지 넣은 저장이 다 나갈 때까지 기다린다.
 *
 * `App.tsx`가 부르고 기다리지 않는 `saveProfile()`과 짝이다 — 화면은 기다릴 필요가
 * 없지만(§5-61), **브라우저를 실제로 새로고침하기 직전에는 기다려야 한다**. 자연스러운
 * 새로고침(F5)이 진행 중인 요청을 끊어 버릴 수 있는 것은 이 계약 밖의 일반적인
 * 브라우저 동작이다(그건 여기서 막지 않는다) — 이 함수는 "이미 부른 저장이 실제로
 * 끝났는가"만 알려 준다. `App.tsx`의 확인용 통로(`window.__profile.flush`)가 쓴다.
 */
export function pendingSave(): Promise<unknown> { return writeQueue; }

export function saveProfile(profile: PlayerProfile): Promise<boolean> {
  const run = writeQueue.then(async () => {
    try {
      const res = await authedFetch('/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(profile),
      });
      if (!res.ok) throw new Error(`PUT /profile → ${res.status}`);
      offline = false;
      writeCache(profile);
      return true;
    } catch (err) {
      console.warn('[storage] 저장하지 못했다 — 오프라인으로 표시한다', err);
      offline = true;
      return false;
    }
  });
  writeQueue = run;
  return run;
}

/** 로그아웃·계정 전환 때 캐시를 지운다 — 다음 사람의 오프라인 화면에 내 프로필이 남지 않게 */
export function clearCache(): void {
  try { localStorage.removeItem(CACHE_KEY); } catch { /* 무시 */ }
}

/**
 * 계정 초기화(테스트용) — 서버의 프로필 행을 지우고 캐시도 함께 비운다.
 * 로그인은 그대로 유지한 채 도시 생성 화면으로 돌아가 새 도시를 만들 수 있게 한다.
 */
export async function deleteProfileOnServer(): Promise<boolean> {
  try {
    const res = await authedFetch('/profile', { method: 'DELETE' });
    if (!res.ok) throw new Error(`DELETE /profile → ${res.status}`);
    clearCache();
    return true;
  } catch (err) {
    console.warn('[storage] 계정 초기화 실패', err);
    return false;
  }
}

/**
 * 새 계정 — 시드는 이름에서 뽑아 같은 이름이면 같은 초기 장수가 나온다. **서버도 같은 함수로 계정을 다시 짓는다**
 * (2026-11-12, `starterProfile`) — 첫 저장에서 서버는 이름만 믿는다. 그래서 오프닝이 보여 주는 장수가 서버에 선 장수와 같다
 */
export const startProfile = (cityName: string): PlayerProfile => starterProfile(cityName);

/**
 * 새 도시를 **서버에 먼저 세운다** (2026-09-19). 평소 저장(`saveProfile`)은 부르고
 * 기다리지 않지만, 도시 이름은 계정 사이에 고유해서 **서버가 받아 줘야만** 들어갈 수
 * 있다 — 겹치는 이름으로 화면에 들어가면 그 뒤 저장이 전부 거절되고(행에 이름이 없어
 * 계속 「첫 저장」이다) 사람에게는 「저장이 안 된다」로만 보인다.
 *
 * `'taken'`은 다른 계정이 쓰는 이름(409), `'offline'`은 못 닿았거나 그 밖의 실패다.
 * **못 닿으면 들여보내지 않는다** — 이름을 확인할 길이 없다. 저장 큐를 지나므로 앞선
 * 저장과 순서가 안 뒤집힌다.
 */
export function createProfileOnServer(profile: PlayerProfile): Promise<'ok' | 'taken' | 'offline'> {
  const run = writeQueue.then(async (): Promise<'ok' | 'taken' | 'offline'> => {
    try {
      const res = await authedFetch('/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(profile),
      });
      if (res.status === 409) return 'taken';
      if (!res.ok) throw new Error(`PUT /profile → ${res.status}`);
      offline = false;
      writeCache(profile);
      return 'ok';
    } catch (err) {
      console.warn('[storage] 새 도시를 세우지 못했다', err);
      return 'offline';
    }
  });
  writeQueue = run;
  return run;
}
