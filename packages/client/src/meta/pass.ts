/**
 * **출정록 — 칸 받기 · 금화로 사기 · 지정권** (2026-12-26, 수익 모델 ⑥-2 · 서버 `POST /pass/*`).
 *
 * 점수 · 칸 · 금화 · 카드가 전부 서버 소유라 **못 닿으면 로컬로 물러나지 않는다**(`null` — 아무것도 안 바뀌었다). 거절은 던진다(`send`).
 * 달러로 사는 길은 장터와 같은 결제 길이다(`meta/pay.ts`) — 여기에 따로 만들지 않는다.
 */
import { SEASON_TUNING, migrateProfile } from '@samchess/meta';
import type { PassGot, PassTicket, PassTrack, PlayerProfile } from '@samchess/meta';
import type { OfficerId } from '@samchess/rules';
import { send } from './city.ts';
import { apiUrl } from './storage.ts';

export interface PassResult { profile: PlayerProfile; got: PassGot[] }

async function post(path: string, body: unknown): Promise<PassResult | null> {
  const raw = (await send(path, body)) as { profile?: unknown; got?: unknown } | null;
  const profile = raw ? migrateProfile(raw.profile) : null;
  if (!profile) return null;
  return { profile, got: Array.isArray(raw!.got) ? raw!.got as PassGot[] : [] };
}

export const claimPassOnServer = (slot: number, track: PassTrack): Promise<PassResult | null> => post('/pass/claim', { slot, track });
export const buyPassOnServer = (): Promise<PassResult | null> => post('/pass/buy', {});
export const pickPassCardOnServer = (ticket: PassTicket, officer: OfficerId): Promise<PassResult | null> =>
  post('/pass/pick', { season: ticket.season, grade: ticket.grade, officer });

/**
 * **개발 화면이 서버와 같은 시즌을 본다** — 서버의 `SAMCHESS_DEV_SEASON`(첫 시즌이 2027-04-04라 그 전에는 열린 시즌이 없다).
 * 계정을 읽기 전에 한 번 묻는다(`App`의 입장). 배포 화면은 묻지 않는다.
 */
export async function syncDevSeason(): Promise<void> {
  if (!import.meta.env.DEV) return;
  try {
    const res = await fetch(`${apiUrl()}/season/dev`, { signal: AbortSignal.timeout(3_000) });
    if (res.ok) SEASON_TUNING.test = ((await res.json()) as { test: typeof SEASON_TUNING.test }).test;
  } catch { /* 서버가 없으면 달력대로 */ }
}
