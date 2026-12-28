/**
 * 내관의 스타트업 패키지 권유(옛 명장 초빙)는 **하루(UTC) 한 번** (2026-12-25 수익 모델 결정 32 — 결정 30의 「들를 때마다」를 갈음).
 *
 * 날은 meta의 `gameDay()` 하나로 자른다(도적떼 · 하루 첫 승리 · 녹봉 우편과 같은 날). 「오늘 이미 권했다」는
 * **이 기기의 저장소**에 계정마다 적는다 — 서버 쓰기를 늘리지 않으려고다(권유는 화면의 말 한 마디라 정본이 필요 없고,
 * 계정 칸으로 두면 서버 소유 목록 · 되접기 · 장부까지 함께 늘어난다). 그래서 기기를 둘 쓰면 기기마다 하루 한 번이다 —
 * 받아들인 값이다(로드맵 §7 ④⑤-2 3번). 저장소를 못 쓰면 그 판에서는 한 번 권하고(`Say`의 「한 건물 안에서 한 번」) 기억하지 않는다.
 */
import { gameDay } from '@samchess/meta';

/** 읽고 쓰는 저장소 — 화면은 `localStorage`, 회귀는 가짜 */
export interface DayStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

export const starterOfferKey = (account: string): string => `samchess.starterOffer.${account}`;

/**
 * 오늘 권해도 되는가 — 되면 오늘을 적고 `true`. 같은 날 두 번째부터는 `false`.
 * 권할 조건(S · A가 모자람 · 남은 묶음이 있음)은 부르는 쪽이 먼저 본다 — 조건이 안 서는 날에는 부르지 않아야 그날이 헛되이 안 쓰인다
 */
export function takeStarterOffer(store: DayStore, account: string, nowMs: number): boolean {
  const key = starterOfferKey(account);
  const today = gameDay(nowMs);
  if (store.get(key) === today) return false;
  store.set(key, today);
  return true;
}

/** 브라우저 저장소 — 못 쓰면(사생활 모드 등) 기억하지 않는 저장소 */
export const browserDayStore: DayStore = {
  get(key) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, value); } catch { /* 이번 판만 */ } },
};
