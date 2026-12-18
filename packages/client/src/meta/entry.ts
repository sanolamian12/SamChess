/**
 * **입장 자리와 대기열** (2026-12-18 기획자 — 서버는 `server-api/src/entry.ts`, 규칙은 meta `entry.ts`). 부르는 자리는 `App.tsx` 하나다.
 *
 * 들어올 때 한 번 묻고, 「대기 n번」이면 `ENTRY_POLL_MS`마다 다시 묻는다(응답이 온 뒤 다음을 보낸다 — 서버가 느리면 묻기도 느려진다).
 * 나갈 때(창을 닫는다 · 로그아웃) 자리를 곧바로 내놓는다 — 안 닿아도 핑이 끊겨 3분 뒤 빠진다.
 */
import type { EntryAnswer } from '@samchess/meta';
import { currentSession, onBeforeSignOut } from './auth.ts';
import { ServerBusyError, apiUrl, authedFetch } from './storage.ts';

/** 줄에 섰다가 [나가기]를 눌렀다 — 로그인 팝업 · 간판이 오류로 읽지 않고 조용히 간판으로 돌아간다 */
export class EntryLeft extends Error {
  constructor() { super('입장 줄에서 나갔다'); this.name = 'EntryLeft'; }
}

/** 묻기의 답 — 앉았다 · n번 · 서버가 붐빈다(줄 번호를 못 받았다) · 서버에 못 닿았다 */
export type EntryAsk = EntryAnswer | { busy: true } | { down: true };

export async function askEntry(): Promise<EntryAsk> {
  try {
    const res = await authedFetch('/enter', { method: 'POST' });
    if (!res.ok) return { down: true };
    const body = (await res.json().catch(() => null)) as EntryAnswer | null;
    if (!body || typeof body.seated !== 'boolean') return { down: true };
    return body;
  } catch (e) {
    return e instanceof ServerBusyError ? { busy: true } : { down: true };
  }
}

/**
 * 자리를 내놓는다 — 창을 닫는 순간(`pagehide`)에도 나가게 `keepalive`로, 토큰은 저장된 것을 곧바로 쓴다(갱신을 기다릴 틈이 없다).
 * 실패해도 아무 말 없이 — 핑이 끊기면 3분 뒤 빠진다.
 */
export function leaveServer(): void {
  const token = currentSession()?.accessToken;
  if (!token) return;
  try {
    void fetch(`${apiUrl()}/leave`, { method: 'POST', keepalive: true, headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
  } catch { /* 나가는 중이다 */ }
}

// 로그아웃하면 자리를 내놓는다 — 로그아웃 단추가 여럿이라 `signOut` 하나에 건다
onBeforeSignOut(leaveServer);
