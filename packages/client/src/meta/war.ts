/**
 * 선전포고의 서버 왕복 (2026-10-28, GDD §8.8 단계 4 — 서버는 `server-api/src/war.ts`, 규칙은 `@samchess/meta`의 `war.ts`).
 *
 *  · 걸기(`declareWar`) — 「누구에게」만. 내 공격대로 선다 — 명단은 서버가 계정에서 낸다(2026-12-01).
 *  · 야전 목록(`fetchFieldTargets`) — 접속 중인 사람 중 전투력이 가까운 다섯(2026-12-01, 화면은 5단계).
 *  · 묻기(`fetchWar`) — 걸려 있는 동안 두 화면이 `WAR_POLL_MS`마다. 받은 선전포고는 접속 핑(`presence.ts`)이 싣고 온다.
 *  · 받은 쪽의 수락 · 거절(`replyWar`) · 건 쪽의 취소(`cancelWar`).
 *
 * 선전포고는 서버 없이는 안 된다 — 못 닿으면 `code: 'net'`이고 화면이 「다시 시도」를 적는다(로컬로 물러나지 않는다).
 */
import type { FieldTarget, ReasonParams, WarView } from '@samchess/meta';
import { authedFetch } from './storage.ts';

export type WarReply = { ok: true; war: WarView } | { ok: false; code: string; params?: ReasonParams };

async function call(path: string, init?: RequestInit): Promise<WarReply> {
  try {
    const res = await authedFetch(path, init);
    const body = (await res.json().catch(() => ({}))) as { war?: WarView; code?: string; params?: ReasonParams };
    if (!res.ok || !body.war) return { ok: false, code: body.code ?? `http.${res.status}`, ...(body.params ? { params: body.params } : {}) };
    return { ok: true, war: body.war };
  } catch {
    return { ok: false, code: 'net' };
  }
}

const post = (path: string, body: unknown): Promise<WarReply> =>
  call(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

export const declareWar = (defenderId: string): Promise<WarReply> => post('/war/declare', { defenderId });

/** 야전 목록 — 내 공격대가 없으면 `myPower: null` · 빈 목록 */
export async function fetchFieldTargets(): Promise<{ ok: true; myPower: number | null; rows: FieldTarget[] } | { ok: false; code: string }> {
  try {
    const res = await authedFetch('/war/targets');
    const body = (await res.json().catch(() => ({}))) as { myPower?: number | null; rows?: FieldTarget[]; code?: string };
    if (!res.ok || !Array.isArray(body.rows)) return { ok: false, code: body.code ?? `http.${res.status}` };
    return { ok: true, myPower: body.myPower ?? null, rows: body.rows };
  } catch {
    return { ok: false, code: 'net' };
  }
}

export const fetchWar = (id: string): Promise<WarReply> => call(`/war/${encodeURIComponent(id)}`);

/** 받은 쪽 — `true`면 [수락](내 공격대로 선다), `false`면 [거절] */
export const replyWar = (id: string, accept: boolean): Promise<WarReply> =>
  post(`/war/${encodeURIComponent(id)}/reply`, { accept });

/** 건 쪽 — 수락되기 전까지 [취소] */
export const cancelWar = (id: string): Promise<WarReply> => post(`/war/${encodeURIComponent(id)}/cancel`, {});
