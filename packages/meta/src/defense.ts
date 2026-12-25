/**
 * 방어 기록 (2026-10-28, GDD §8.8 단계 5) — 내 도시가 공성전으로 공격받은 판의 목록 · 합계 · 알림.
 *
 * 기록은 서버의 `defense_log` 표에 공격자의 계정을 쓰는 트랜잭션이 덧붙인다(단계 2). 이 파일은 **한 줄을 어떻게 읽는가**만 정한다 —
 * 결말 · 합계 · 「자리를 비운 사이」 알림의 문장 재료 · 다시 볼 수 있는가(`replayable` — 규칙 버전, `@samchess/rules`의 `REPLAY_VERSION`).
 * 랭킹 점수에는 넣지 않는다(GDD §7 — 많이 공격당한 사람의 점수가 흔들린다).
 *
 * **격차 완화**(2026-12-25, 수익 모델 결정 19 · 20 — `Design/공성전_격차완화.html`): 공성전은 방어자에게서 아무것도 빼앗지 않는다. 그 위에
 *  - **중과부적** — 공격자의 예상 승률이 `OUTMATCHED_CHANCE` 이상이던 판(`outmatched`). 수성 기록 · 안내 · 서버가 같은 함수를 부른다
 *  - **수성 상** — 막아 낸 판 하나에 군량 `SIEGE_HELD_GRAIN`. 하루(UTC)를 세어 날이 바뀐 뒤 우편 한 통(`server-api/src/siegeHeldMail.ts`).
 *    **공격대가 `SIEGE_HELD_MIN_ATTACKERS`명 이상인 판만**(결정 33) — 판정은 `heldRewarded()` 하나
 *
 * meta는 시계 · 난수를 안 읽는다.
 */
import { SQUAD_MIN } from '@samchess/rules';
import { winChance } from './power.ts';
import { grainCost } from './roster.ts';

/** 한 쪽에 다섯 줄 — 도시 목록 · 출정하기와 같은 셈 */
export const DEFENSE_PAGE_SIZE = 5;
/** 목록에 싣는 최근 판 — 합계는 전부를 센다 */
export const DEFENSE_LIST_LIMIT = 30;

/** 방어자에게서 본 결말 — 막았다 · 뚫렸다 · 비겼다 · 공격자가 자리를 떴다(방어 승) */
export type DefenseResult = 'held' | 'fell' | 'draw' | 'abandoned';

/** 표의 `winner`(엔진 진영, 방어자는 북군 P2) · `reason`에서 */
export function defenseResultOf(winner: 'P1' | 'P2' | null, reason: 'settled' | 'abandoned'): DefenseResult {
  if (reason === 'abandoned') return 'abandoned';
  return winner === 'P2' ? 'held' : winner === 'P1' ? 'fell' : 'draw';
}

/** 막은 판인가 — 이탈도 방어 승이다 */
export const defenseHeld = (r: DefenseResult): boolean => r === 'held' || r === 'abandoned';

/** 두 전투력 — 기록 한 줄에서 격차를 읽는 데 드는 것 */
export type DefensePowers = Pick<DefenseRow, 'attackerPower' | 'defenderPower'>;

/** 공격자의 예상 승률이 이만큼이면 「중과부적」 — 전투력 차 약 139 (2026-12-20 기획자) */
export const OUTMATCHED_CHANCE = 0.8;

/** 중과부적이던 판인가 — 결말은 묻지 않는다(막아 냈으면 「훨씬 강한 군대를 막아 냈다」다) */
export const outmatched = (r: DefensePowers): boolean => winChance(r.attackerPower, r.defenderPower) >= OUTMATCHED_CHANCE;

/** 공격자가 우리보다 얼마나 셌나 — 우리가 같거나 더 셌으면 `null`(화면은 안 적는다) */
export const powerGap = (r: DefensePowers): number | null =>
  r.attackerPower > r.defenderPower ? r.attackerPower - r.defenderPower : null;

/** 막아 낸 판 하나의 상 — 공격자가 셌든 약했든 같다. 하루 상한은 없다 (2026-12-20 기획자) */
export const SIEGE_HELD_GRAIN = 1;
/** 이 규칙이 들어온 때 — 그 전의 판에는 주지 않는다 */
export const SIEGE_HELD_FROM_MS = Date.UTC(2026, 11, 25);
/** 그 우편의 기한 — 7일 */
export const SIEGE_HELD_MAIL_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/**
 * 상을 주는 공격대의 최소 인원 (2026-12-25 결정 33) — 3명 부대는 참가비가 가장 싸고 컬렉션 감면으로 0이 될 수 있어,
 * 일부러 져 주는 길을 닫는다. 3명 판의 「막아 냈다」는 수성 기록 · 수성 성공 셈에는 그대로 든다 — 바뀌는 것은 상뿐이다
 */
export const SIEGE_HELD_MIN_ATTACKERS = 4;

/** 상을 받는 판인가 — 막았고 · 규칙이 들어온 뒤이고 · 공격대가 넷 이상. 우편(서버 SQL)과 안 본 판 셈(`tallyUnseen`)이 같은 조건이다 */
export const heldRewarded = (r: Pick<DefenseRow, 'result' | 'at' | 'attackers'>): boolean =>
  defenseHeld(r.result) && r.at >= SIEGE_HELD_FROM_MS && r.attackers >= SIEGE_HELD_MIN_ATTACKERS;

/**
 * 관계가 규칙이다 — 상이 참가비보다 작아야 부계정이 일부러 져서 상을 몰아줘도 두 계정을 합치면 손해다. 회귀가 고정한다.
 * 컬렉션 감면(`grainFeeCut`)은 뺀 값이다 — 감면 컬렉션 셋을 다 완성한 계정의 3인 부대는 참가비가 0까지 내려가지만, 같은 도시는 하루
 * 한 번(`SIEGE_REPEAT_PER_DAY`)이라 그 계정이 줄 수 있는 것은 하루 군량 1이다.
 */
export const SIEGE_HELD_INVARIANTS = [
  ['막아 낸 상 < 가장 싼 참가비', SIEGE_HELD_GRAIN < grainCost(SQUAD_MIN)],
] as const;

/** 목록의 한 줄 — 화면이 그리는 것 전부 */
export interface DefenseRow {
  id: number;
  attackerCity: string;
  result: DefenseResult;
  attackerPower: number;
  defenderPower: number;
  /** 그때 막은 수비군의 이름 */
  defenderSquad: string;
  /** 판이 끝난 시각(ms) */
  at: number;
  /** 공격자가 둔 수의 개수 — 「짧게 끝난 판」을 줄에서 알아보게 */
  moves: number;
  /** 공격대 인원(3 ~ 5) — 수성 상은 `SIEGE_HELD_MIN_ATTACKERS`명 이상만(결정 33) */
  attackers: number;
  /** 지금 다시 볼 수 있는가 — 규칙 버전이 같을 때만 */
  replayable: boolean;
  /** 목록을 연 뒤의 줄인가 — 아직 안 봤으면 줄에 표지 */
  seen: boolean;
}

/** 합계 — 전부를 센다(목록은 최근 `DEFENSE_LIST_LIMIT`판) */
export interface DefenseSummary {
  total: number;
  held: number;
}

/** 방어 승률(0~1) — 판이 없으면 `null`(화면은 「—」) */
export const defenseRate = (s: DefenseSummary): number | null => (s.total === 0 ? null : s.held / s.total);

/** 안 본 판 — 들어올 때 팝업 「자리를 비운 사이 n번 공격받아 m번 막았습니다」 · 대자보의 표지 */
export interface DefenseUnseen {
  attacks: number;
  held: number;
  /** 뚫린 판 가운데 중과부적 */
  outmatchedFell: number;
  /** 막아 낸 판 가운데 중과부적 — 가장 기분 좋은 소식 */
  outmatchedHeld: number;
  /** 막아 낸 상으로 우편에 오는 군량 */
  grain: number;
}

/** 안 본 판들을 센다 — 서버(`GET /defense/unseen`)와 화면(머리 줄 · 메인의 안내)이 같은 것을 부른다 */
export function tallyUnseen(rows: readonly (DefensePowers & Pick<DefenseRow, 'result' | 'at' | 'attackers'>)[]): DefenseUnseen {
  const held = rows.filter((r) => defenseHeld(r.result));
  return {
    attacks: rows.length,
    held: held.length,
    outmatchedFell: rows.filter((r) => r.result === 'fell' && outmatched(r)).length,
    outmatchedHeld: held.filter(outmatched).length,
    grain: rows.filter(heldRewarded).length * SIEGE_HELD_GRAIN,
  };
}

/** 다시 보기에 실어 오는 것 — 판 하나 */
export interface DefenseReplayData {
  id: number;
  seed: number;
  result: DefenseResult;
  replay: {
    entries: Record<'P1' | 'P2', unknown[]>;
    deploy: Record<'P1' | 'P2', unknown[] | null>;
    intents: unknown[];
    /** 수성전 판이면 'siege'(단계 6) — 없는 옛 줄은 야전 판으로 다시 둔다 */
    scenario?: 'siege';
    /** 수비군 방침 — 그 판을 시작한 순간의 값 */
    policy?: unknown;
  };
}
