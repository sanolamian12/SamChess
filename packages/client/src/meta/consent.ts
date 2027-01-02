/**
 * **입장 때의 약관 동의** (2027-01-02, 서버는 `server-api/src/consent.ts`) — 동의한 적이 없거나 글이 바뀌었으면 한 번 묻는다.
 *
 * 가입 화면에서 확인란을 눌렀으면 그 이메일로 처음 들어올 때 다시 안 묻는다 — 가입하는 순간에는 로그인 전이라(확인 메일) 서버에 못 적는다.
 * 서버에 못 닿으면 묻지 않고 들여보낸다(다음 입장에 묻는다).
 */
import { LEGAL_VERSIONS, consentNeeded } from '@samchess/meta';
import type { LegalConsent } from '@samchess/meta';
import { currentSession } from './auth.ts';
import { authedFetch } from './storage.ts';

const KEY = 'samchess.joinConsent';
const norm = (email: string): string => email.trim().toLowerCase();

export function rememberJoinConsent(email: string): void {
  try { localStorage.setItem(KEY, JSON.stringify({ email: norm(email), terms: LEGAL_VERSIONS.terms, privacy: LEGAL_VERSIONS.privacy })); } catch { /* 입장 때 묻는다 */ }
}
function joined(): boolean {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as (LegalConsent & { email: string }) | null;
    return v !== null && v.email === norm(currentSession()?.email ?? '') && !consentNeeded(v);
  } catch { return false; }
}

export type ConsentOutcome = 'ok' | 'stale' | 'down';

export async function giveConsent(): Promise<ConsentOutcome> {
  try {
    const res = await authedFetch('/legal/consent', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ terms: LEGAL_VERSIONS.terms, privacy: LEGAL_VERSIONS.privacy, age: true }),
    });
    if (res.status === 409) return 'stale';
    if (!res.ok) return 'down';
    try { localStorage.removeItem(KEY); } catch { /* 남아도 뜻이 같다 */ }
    return 'ok';
  } catch { return 'down'; }
}

/** 지금 물어야 하나 — 가입 때 이미 동의했으면 여기서 적고 거짓 */
export async function mustAskConsent(): Promise<boolean> {
  try {
    const res = await authedFetch('/legal/consent');
    if (!res.ok || ((await res.json()) as { needed?: unknown }).needed !== true) return false;
  } catch { return false; }
  return !(joined() && await giveConsent() === 'ok');
}
