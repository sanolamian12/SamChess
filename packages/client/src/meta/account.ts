/**
 * 계정 삭제의 서버 왕복과 기기 정리 (2027-01-02 — 서버는 `server-api/src/accountErase.ts`).
 *
 * **폴백이 없다** — 못 닿았으면 지우지 않은 것이다. 거절은 코드로 온다(`reason.account.*`).
 */
import { currentSession, signOut } from './auth.ts';
import { authedFetch, pendingSave } from './storage.ts';

export type EraseOutcome = { ok: true } | { ok: false; code: string; reason: string };

/** 사람이 아니라 기기에 붙은 값 — 계정을 지워도 둔다 */
const DEVICE_KEYS = ['samchess.lang', 'samchess.navFx', 'samchess.orient', 'samchess.volume.'];

/** 이 기기에 남은 그 계정의 것을 지운다 — 로그아웃과 달리 **기억해 둔 이메일도** 지운다 */
function forgetAccount(): void {
  signOut();
  try {
    for (const k of Object.keys(localStorage)) {
      if (k.startsWith('samchess.') && !DEVICE_KEYS.some((d) => k.startsWith(d))) localStorage.removeItem(k);
    }
  } catch { /* 저장소를 못 쓰는 창 — 남은 것도 없다 */ }
}

export async function eraseAccount(): Promise<EraseOutcome> {
  const unreachable: EraseOutcome = { ok: false, code: 'account.unreachable', reason: '서버에 닿지 못했습니다' };
  const me = currentSession();
  if (!me) return unreachable;
  // 밀린 저장이 지운 뒤에 닿지 않게 먼저 내보낸다
  await pendingSave();
  try {
    const res = await authedFetch('/account/delete', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirm: me.email || me.uid }),
    });
    if (res.ok) { forgetAccount(); return { ok: true }; }
    const b = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
    return b.code?.startsWith('account.') ? { ok: false, code: b.code, reason: b.error ?? '' } : unreachable;
  } catch (e) {
    console.warn('[account] 계정을 지우지 못했다', e);
    return unreachable;
  }
}
