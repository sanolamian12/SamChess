/**
 * **입장 자리와 대기열** (2026-12-18 기획자, `history/2026-12-18c_과부하_설계안.md` §5) — 붐비는 상황을 아예 안 만든다.
 *
 * 동시 접속이 「붐빈다」 문턱(`cap`, 관리자가 정한다)에 닿으면 그 뒤에 들어오는 사람은 「대기 n번」으로 줄을 서고
 * `ENTRY_POLL_MS`마다 자리가 났는지 묻는다. **이미 들어온 사람은 건드리지 않는다** — 들어온 사람은 언제나 최상의 상태로 논다.
 * 문턱 근처를 오가는 일이 잦으면 서버를 늘린다(관리자 「시스템」이 보여 준다).
 *
 * - **자리** — 들어오며 받고, 접속 핑(`PRESENCE_PING_MS`)이 지킨다. 핑이 `SEAT_HOLD_MS` 동안 끊기면(휴대폰이 잠들었다) 잃는다 —
 *   그 안에 돌아오면 줄을 다시 서지 않는다(기획자 확정 3분). 창을 닫으면 곧바로 내놓는다.
 * - **싸우던 판으로 돌아가는 사람은 줄을 서지 않는다**(기획자 확정) — AI 대전 · 공성전 · 도적떼. 온라인 대전은 재접속 유예(60초)가
 *   자리 유예(3분)보다 짧아 따로 볼 것이 없다 — 유예 안이면 자리가 아직 있다.
 * - 문턱이 없으면(`cap === null`, 개발) 누구나 곧장 들어온다.
 *
 * 순수하다 — 숫자는 서버(`server-api/src/entry.ts`)가 DB에서 세어 넣는다. 기다리는 사람의 「묻기」가 DB를 두드리지 않게
 * 서버가 줄을 메모리에 받아 두고 1초마다 새로 읽는다 — 그래서 수는 어림이고, 문턱을 몇 명 넘을 수 있다(무른 문턱).
 */
import { PRESENCE_PING_MS } from './siege.ts';

/** 기다리는 동안 자리가 났는지 묻는 간격 (기획자 확정 5초) */
export const ENTRY_POLL_MS = 5_000;
/** 핑이 이만큼 끊기면 자리를 잃는다 (기획자 확정 3분) */
export const SEAT_HOLD_MS = 180_000;
/** 기다리는 사람의 묻기가 이만큼 끊기면 줄에서 빠진 것으로 본다(창을 닫았다) — 앞사람이 떠난 자리를 뒷사람이 오래 안 기다린다 */
export const ENTRY_WAIT_LIVE_MS = 20_000;

export const ENTRY_INVARIANTS = [
  ['자리를 지키는 동안 핑이 여러 번 온다', PRESENCE_PING_MS * 3 <= SEAT_HOLD_MS],
  ['묻기를 두어 번 놓쳐도 줄에서 안 빠진다', ENTRY_POLL_MS * 3 <= ENTRY_WAIT_LIVE_MS],
] as const;

/** 입장 묻기의 답 — 앉았거나, 줄의 몇 번째인가(1부터) */
export type EntryAnswer = { seated: true } | { seated: false; position: number };

export interface EntryFacts {
  /** 이미 자리가 있다(유예 안) */
  seated: boolean;
  /** 싸우던 판이 있다 — AI 대전 · 공성전 · 도적떼 */
  fighting: boolean;
  /** 「붐빈다」 문턱 — 동시에 앉을 수 있는 사람 수. `null`이면 문턱 없음 */
  cap: number | null;
  /** 지금 앉아 있는 사람 수 */
  occupancy: number;
  /** 줄에서 내 앞에 선 사람 수 — 줄에 없으면 `null` */
  ahead: number | null;
  /** 줄에 살아 있는 사람 수(나를 빼고) */
  waiting: number;
  /** 서버가 버거워 요청을 돌려보내는 중이다 — 그동안은 아무도 새로 앉히지 않는다(`server-api/src/overload.ts`) */
  overloaded: boolean;
}

/**
 * 앉힐까, 세울까. 줄이 있으면 새로 온 사람은 그 뒤에 선다(줄을 건너뛰지 않는다). 빈자리는 줄의 앞사람부터 채운다.
 * 서버가 버거운 동안은 빈자리가 있어 보여도 앉히지 않는다 — 버거워 접속 핑을 돌려보내면 자리가 비어 보이기 때문이다.
 */
export function entryDecision(f: EntryFacts): EntryAnswer {
  if (f.seated || f.fighting || f.cap === null) return { seated: true };
  const free = f.overloaded ? 0 : Math.max(0, f.cap - f.occupancy);
  if (f.ahead === null) {
    if (f.waiting === 0 && free > 0) return { seated: true };
    return { seated: false, position: f.waiting + 1 };
  }
  if (f.ahead < free) return { seated: true };
  return { seated: false, position: f.ahead + 1 };
}

/** 관리자가 정하는 문턱의 범위 — 0은 「아무도 새로 못 들어온다」(점검 직전에 쓸 수 있다) */
export const SEAT_CAP_MAX = 100_000;
export const validSeatCap = (v: unknown): v is number | null =>
  v === null || (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= SEAT_CAP_MAX);
