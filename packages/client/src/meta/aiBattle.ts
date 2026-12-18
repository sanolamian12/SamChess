/**
 * AI 대전의 서버 왕복 (2026-10-15 — 판 시작을 서버가 굳힌다, 규칙은 `@samchess/meta`의 `aiBattle.ts`).
 *
 *  · 상대 정하기(`matchLadderOnServer`) — 지도의 AI 상대 다섯. 시드는 서버가 뽑는다.
 *  · 시작(`startAiOnServer`) — [전투준비]. 참가비 · 휴대품을 내고 명단을 굳힌다. **응답을 기다린 뒤 들어간다.**
 *  · 싸우는 동안 — 도적떼와 같은 수 업로더(`RaidIntentUploader`에 경로만 바꿔 쓴다).
 *  · 정산(`settleAiBattle`) — 사람이 낸 의도만 보낸다. 서버는 적어 둔 판만 한 번 정산한다.
 *
 * **못 닿으면 `null`** — 부르는 쪽이 예전 방식(클라이언트 시드 · 로컬 반영)으로 물러난다. 「서버가 꺼져 있어도 게임은 돈다」
 * (§5-61). 그 판은 끊기면 이어 둘 수 없다 — 서버에 적힌 것이 없다.
 */
import type { Intent } from '@samchess/rules';
import type { AiBattleState, BattleRewards, LadderKind, MatchOpponent, PlayerProfile, RosterPick } from '@samchess/meta';
import { authedFetch } from './storage.ts';
import { migrateProfile } from '@samchess/meta';

async function post<T>(path: string, body: unknown): Promise<T | null> {
  try {
    const res = await authedFetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const json = (await res.json().catch(() => ({}))) as { code?: string };
      console.warn(`[ai-battle] ${path} → ${res.status} ${json.code ?? ''}`);
      return null;
    }
    return (await res.json()) as T;
  } catch (err) {
    console.warn(`[ai-battle] ${path}에 못 닿았다`, err);
    return null;
  }
}

/**
 * 지도의 AI 상대(`/ladder/match`)를 정한다 — 갈래와 칸의 단계만 보낸다. 명단은 서버가 계정의 공격대로, 상대는 그 칸에 굳힌 것.
 * 받은 계정이 정본이다. 거절되면 이유 코드(`ladder.beaten` · `ladder.gone` …)
 */
export async function matchLadderOnServer(kind: LadderKind, stage: number):
  Promise<{ ok: true; seed: number; opponent: MatchOpponent; profile: PlayerProfile } | { ok: false; code: string }> {
  try {
    const res = await authedFetch('/ladder/match', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind, stage }),
    });
    const body = (await res.json().catch(() => ({}))) as { code?: string; seed?: number; opponent?: MatchOpponent; profile?: unknown };
    const profile = body.profile ? migrateProfile(body.profile) : null;
    if (!res.ok || !body.opponent || body.seed === undefined || !profile) return { ok: false, code: body.code ?? `http.${res.status}` };
    return { ok: true, seed: body.seed, opponent: body.opponent, profile };
  } catch {
    return { ok: false, code: 'net' };
  }
}

/** 출정 화면에 들어올 때 — AI 상대 두 갈래의 벌을 서버가 연다 · 채운다. 받은 계정이 정본(못 닿으면 `null`) */
export async function openLaddersOnServer(): Promise<PlayerProfile | null> {
  const body = await post<{ profile: unknown }>('/ladder/open', {});
  return body ? migrateProfile(body.profile) : null;
}

/**
 * 싸우기 시작한다 — 참가비가 빠진 계정과 굳힌 판. 거절되면 이유 코드(곧 점검이면 `maintenance.soon`, 2026-12-18), 못 닿으면 `net`
 */
export async function startAiOnServer(): Promise<{ ok: true; profile: PlayerProfile; ai: AiBattleState } | { ok: false; code: string }> {
  try {
    const res = await authedFetch('/battle/ai-start', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    const body = (await res.json().catch(() => ({}))) as { code?: string; profile?: unknown; ai?: AiBattleState };
    const profile = res.ok && body.profile ? migrateProfile(body.profile) : null;
    if (!profile || !body.ai) {
      console.warn(`[ai-battle] /battle/ai-start → ${res.status} ${body.code ?? ''}`);
      return { ok: false, code: body.code ?? `http.${res.status}` };
    }
    return { ok: true, profile, ai: body.ai };
  } catch (err) {
    console.warn('[ai-battle] /battle/ai-start에 못 닿았다', err);
    return { ok: false, code: 'net' };
  }
}

/** 끝난 판을 정산한다 — 승 · 무 · 패 모두(무승부는 패배와 같은 보상, 2026-10-27) */
export async function settleAiBattle(humanIntents: readonly Intent[]):
  Promise<{ profile: PlayerProfile; rewards: BattleRewards } | null> {
  const body = await post<{ profile?: unknown; rewards?: BattleRewards }>('/battle/ai-result', { humanIntents });
  if (!body) return null;
  const profile = migrateProfile(body.profile);
  return profile && body.rewards ? { profile, rewards: body.rewards } : null;
}

/**
 * 끊긴 판에 다시 들어가기 전에 — 서버가 그 판을 미리 재생해 기억해 둔다(2026-12-18, 서버의 `replayWarm.ts`). 그러면 다시 둔 첫 수도
 * 빠르다. 「다시 진입 중」 로딩이 이것을 기다린다. 아무것도 안 쓰므로 못 닿아도 그대로 들어간다(첫 수가 조금 느릴 뿐)
 */
export async function warmFightsOnServer(): Promise<void> {
  await post<{ warmed: number }>('/battle/warm', {});
}
