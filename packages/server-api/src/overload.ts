/**
 * **버거울 때 무너지지 않게** (2026-12-18 기획자, `history/2026-12-18c_과부하_설계안.md`) — 넘치면 받은 요청을 끝내려고 새 요청을 곧바로 돌려보낸다.
 *
 * 부하 시험에서 서버가 무너진 까닭은 서버 수가 아니라 **거절하지 못하는 구조**였다 — DB 대기 줄이 6,812까지 쌓이고 응답이 20 ~ 30초,
 * 힙 1.8GB에서 죽기 직전이었다(`history/2026-12-18b` §5). 입장 대기열(`entry.ts`)이 붐비는 상황을 먼저 막고, 이것은 그 문턱이
 * 빗나간 날(모두가 무거운 일을 하는 날)을 받치는 안전망이다.
 *
 * - **버거움 단계**(0 ~ `LOAD_LEVEL_MAX`)는 셋 중 가장 나쁜 것 — DB 연결을 기다리는 요청 수 · 처리 중인 요청 수 · 이벤트 루프 지연.
 * - **요청의 층**(0 ~ 4)은 기획자와 정한 버리는 순서다. 단계보다 낮은 층의 요청을 돌려보낸다 — 단계 4에서도 싸우는 판의 수 · 정산은 받는다.
 *     0 랭킹 · 상대 목록(묵은 값이 있으면 그것을 준다 — `staleWhenBusy`) → 1 우편 · 방어 기록 → 2 접속 핑 · 입장 묻기
 *     → 3 판 시작 · 계정 저장(나머지 전부) → 4 싸우는 판의 수 · 정산 · 서버 간 · 나가기
 * - 돌려보낼 때는 **503 + `Retry-After`** — 화면이 기다렸다 흩어서 다시 보낸다(`client/src/meta/storage.ts`의 `authedFetch`).
 *   **돌려보낸 요청은 아무 일도 하지 않았다** — 그래서 다시 보내도 두 번 되지 않는다.
 *
 * 문턱 숫자는 이 컴퓨터의 부하 시험에서 정상(1,200명, DB 대기 0 · 처리 중 수십)과 무너짐 사이에 둔 값이다. 빌린 서버에서 다시 잰다.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { LOAD_LEVEL_MAX } from '@samchess/meta';
import { pool } from './db.ts';

/** 단계마다 넘으면 한 단계 오르는 값 — [1, 2, 3, 4]단계 */
const DB_WAITING = [20, 60, 150, 400] as const;
const IN_FLIGHT = [150, 300, 500, 800] as const;
const LOOP_LAG_MS = [150, 300, 600, 1500] as const;

/** 요청의 층 — 낮을수록 먼저 버린다 */
export type Tier = 0 | 1 | 2 | 3 | 4;

/** 경로 틀 → 층. 없는 것은 3(판 시작 · 계정 저장과 같은 줄) */
const TIERS: Record<string, Tier> = {
  'GET /ranking': 0, 'GET /ranking/collection': 0, 'GET /ranking/mine': 0, 'GET /war/targets': 0, 'GET /siege/targets': 0,
  'GET /mail': 1, 'POST /mail/:id/read': 1, 'GET /defense': 1, 'GET /defense/unseen': 1, 'POST /defense/seen': 1, 'GET /defense/:id/replay': 1,
  'POST /presence': 2, 'POST /enter': 2,
  'POST /battle/ai-intents': 4, 'POST /battle/ai-result': 4, 'POST /battle/duel-reveal': 4, 'POST /battle/warm': 4,
  'POST /raid/intents': 4, 'POST /raid/result': 4, 'POST /raid/surrender': 4, 'POST /raid/auto': 4,
  'POST /tutorial/complete': 4, 'POST /leave': 4,
  'POST /internal/grain': 4, 'POST /internal/battle-result': 4, 'POST /internal/war/:id/open': 4, 'GET /internal/health': 4, 'GET /internal/maintenance': 4,
  'POST /internal/war/:id/end': 4, 'POST /internal/war/orphans': 4,
  'GET /arena/rooms': 0, 'GET /rally/rooms': 0, 'POST /internal/rally/start': 4, 'POST /internal/arena/start': 4, 'POST /internal/arena/end': 4, 'POST /internal/arena/orphans': 4, 'GET /internal/arena/caps': 4,
  // 결제 확정 · 웹훅 — 돈이 이미 빠진 사람을 돌려보내지 않는다(2026-12-20, `pay/routes.ts`). 새 주문(`/pay/order`)은 3
  'POST /pay/confirm': 4, 'POST /pay/close': 4, 'POST /pay/webhook/:provider': 4,
};
export const tierOf = (route: string): Tier => TIERS[route] ?? 3;

/** 세 값으로 단계를 낸다 — 순수(회귀가 부른다) */
export function loadLevel(dbWaiting: number, inFlight: number, lagMs: number): number {
  const over = (v: number, at: readonly number[]): number => at.filter((x) => v >= x).length;
  return Math.min(LOAD_LEVEL_MAX, Math.max(over(dbWaiting, DB_WAITING), over(inFlight, IN_FLIGHT), over(lagMs, LOOP_LAG_MS)));
}

// ── 지금 값 ──────────────────────────────────────────────

let inFlight = 0;
/**
 * 이벤트 루프 지연 — 50ms마다 깨어나 늦은 만큼. 최근 1초의 가장 큰 값을 쓴다(한 번의 긴 막힘을 곧바로 본다).
 * `health.ts`의 히스토그램은 1분에 한 번 접어서 여기 쓰기엔 늦다.
 */
const TICK_MS = 50;
let lastTick = performance.now();
const lags: number[] = [];
setInterval(() => {
  const now = performance.now();
  lags.push(Math.max(0, now - lastTick - TICK_MS));
  if (lags.length > 1000 / TICK_MS) lags.shift();
  lastTick = now;
}, TICK_MS).unref();
const lagNow = (): number => Math.max(0, ...lags);

export const currentLoad = (): number => loadLevel(pool.waitingCount, inFlight, lagNow());

// ── 분마다 쌓기(관리자 「시스템」) ─────────────────────────────

let shedThisMinute = 0;
export const takeShed = (): number => { const n = shedThisMinute; shedThisMinute = 0; return n; };

/** 단계마다 돌려보낼 때 기다리라고 하는 초 — 단계가 높을수록 길게(화면이 여기에 흩뿌림을 더한다) */
const retryAfterS = (level: number): number => [0, 2, 4, 8, 15][level] ?? 15;

export function busyReply(reply: FastifyReply, level = Math.max(1, currentLoad())): FastifyReply {
  shedThisMinute += 1;
  return reply.code(503).header('Retry-After', String(retryAfterS(level))).send({ error: 'busy', code: 'server.busy' });
}

/**
 * 앱에 건다 — 라우트보다 먼저. 처리 중인 요청을 세고, 단계보다 낮은 층은 곧바로 돌려보낸다.
 * 층 0(랭킹 · 목록)은 여기서 안 막는다 — 그 라우트가 묵은 값으로 답할 수 있으면 답한다(`staleWhenBusy`).
 */
export function attachOverload(app: FastifyInstance): void {
  app.addHook('onRequest', (req: FastifyRequest, reply: FastifyReply, done) => {
    if (req.method === 'OPTIONS') { done(); return; }
    const route = req.routeOptions.url ? `${req.method} ${req.routeOptions.url}` : '';
    const tier = tierOf(route);
    const level = currentLoad();
    if (tier > 0 && tier < level) { void busyReply(reply, level); return; }
    inFlight += 1;
    (req as { counted?: boolean }).counted = true;
    done();
  });
  app.addHook('onResponse', (req, _reply, done) => {
    if ((req as { counted?: boolean }).counted) inFlight -= 1;
    done();
  });
}

// ── 묵은 값 (설계안 C①) ───────────────────────────────────────

/** 버거울 때 묵은 값을 이만큼까지 준다 (기획자 확정 2분) */
export const STALE_MS = 120_000;
/** 들고 있는 값의 수 — 계정마다 갈리는 목록(상대 목록)이 있어 끝이 있어야 한다 */
const STALE_LIMIT = 5_000;
const stale = new Map<string, { at: number; value: unknown }>();

/** 묵은 값도 없이 버거울 때 — 부르는 쪽이 `busyReply`로 돌려보낸다 */
export const BUSY: unique symbol = Symbol('busy');

/**
 * 랭킹 · 상대 목록 — **여유가 있으면 늘 새로 낸다**(그리고 받아 둔다). 버거우면(단계 1 이상) `STALE_MS` 안의 받아 둔 값을 준다.
 * 받아 둔 값이 없으면 `BUSY` — 부르는 쪽이 돌려보낸다(랭킹을 새로 세는 것이 바로 버거움을 키우는 일이라서다).
 * `null`(그 라우트의 「없음」)은 받아 두지 않는다.
 */
export async function staleWhenBusy<T>(key: string, compute: () => Promise<T>): Promise<T | typeof BUSY> {
  const now = Date.now();
  if (currentLoad() >= 1) {
    const hit = stale.get(key);
    return hit && now - hit.at <= STALE_MS ? (hit.value as T) : BUSY;
  }
  const value = await compute();
  if (value !== null && value !== undefined) {
    stale.delete(key);
    stale.set(key, { at: now, value });
    if (stale.size > STALE_LIMIT) stale.delete(stale.keys().next().value!);
  }
  return value;
}
