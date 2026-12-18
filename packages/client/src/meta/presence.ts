/**
 * 접속 상태 핑 (2026-10-28, GDD §8.8 단계 3 · 4 — 서버는 `server-api/src/war.ts`의 `pingAction`). 부르는 자리는 `App.tsx` 하나다.
 *
 * 「여기 있다」와 「지금 전투 · 튜토리얼 화면이다」(`busy`)를 보낸다 — 시각은 서버가 찍는다. 응답에 **열린 선전포고**가 실려 온다
 * (받은 쪽이면 그 순간이 「화면에 뜬 순간」이라 응답 30초가 거기서 시작한다).
 * **실패해도 아무 말 없이 넘어간다** — 핑이 빠지면 내 도시가 잠시 「미접속」으로 보일 뿐이고 다음 핑이 고친다(`undefined`).
 */
import type { TutorialId, WarView } from '@samchess/meta';
import { authedFetch } from './storage.ts';

/** 핑의 답 — 받은 선전포고와, 입장 자리가 아직 있는가(2026-12-18 — 핑이 3분 넘게 끊겼다 돌아왔으면 `false`, 화면이 `/enter`로 다시 묻는다) */
export interface PingAnswer {
  war: WarView | null;
  seated: boolean;
  /** 다가오는 점검 — 남은 ms(2026-12-18, `maintenance.ts`). 옛 서버는 안 싣는다(`null`) */
  maintenance: { startInMs: number; endInMs: number } | null;
}

export async function pingPresence(busy: boolean, tutorial: TutorialId | null = null): Promise<PingAnswer | undefined> {
  try {
    // `tutorial` — 지금 튜토리얼 판이면 그 id(관리자 「전투」 화면만 읽는다, 2026-11-13)
    const res = await authedFetch('/presence', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ busy, tutorial }),
    });
    if (!res.ok) { console.warn(`[presence] 핑 → ${res.status}`); return undefined; }
    const body = (await res.json().catch(() => ({}))) as { war?: WarView | null; seated?: boolean; maintenance?: PingAnswer['maintenance'] };
    // 옛 서버는 `seated`를 안 싣는다 — 앉은 것으로 본다(줄을 세우지 않는다)
    return { war: body.war ?? null, seated: body.seated !== false, maintenance: body.maintenance ?? null };
  } catch {
    // 서버에 못 닿았다 · 로그아웃 중 — 다음 핑이 다시 간다
    return undefined;
  }
}
