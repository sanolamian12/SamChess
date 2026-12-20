/**
 * **게임의 「하루」 · 「한 달」 — UTC** (2026-12-20, 수익 모델 결정 12 · `docs/수익모델/로드맵.md`).
 *
 * 세계 출시라 날의 경계를 **UTC 자정 하나**로 둔다(그전에는 KST 자정 — `raid.json`의 `dayUtcOffsetHours: 9`). 이 날을 함께 쓰는 자리:
 * 도적떼 출몰(`raid.ts`) · 하루 첫 승리(`dailyWin.ts`) · 녹봉 매일 금화 · 매월 채움(`stipend.ts`) · 관리자 CS 하루 상한(`admin.ts`) ·
 * 일별 접속(`server-api/src/activity.ts`) · 관리자 추이(`server-api/src/admin/store.ts`) · 공성전 하루 1번(⑧, 앞으로).
 * **날을 셈하는 함수는 이 파일 하나다** — 자리마다 셈하면 한 곳만 옛 경계로 남는다(옛 KST가 그랬다: 관리자 화면 · 스모크가 9시간을 따로 적었다).
 *
 * 순수 함수다 — 시각은 밖에서 받는다(`new Date(ms)`는 시계를 읽지 않는다).
 */

const DAY_MS = 86_400_000;

/** 「오늘」 — UTC 날짜 `YYYY-MM-DD`. 하루 한 번의 열쇠(도적떼 · 하루 첫 승리 · 녹봉 매일 금화) */
export const gameDay = (nowMs: number): string => new Date(nowMs).toISOString().slice(0, 10);

/** 「이번 달」 — UTC `YYYY-MM`. 매월 채움의 열쇠 */
export const gameMonth = (nowMs: number): string => new Date(nowMs).toISOString().slice(0, 7);

/** 오늘(UTC)이 시작한 시각 — CS 하루 상한 · 관리자 추이가 센다 */
export const gameDayStartMs = (nowMs: number): number => Math.floor(nowMs / DAY_MS) * DAY_MS;

/** 다음 날(UTC)이 시작하는 시각 — 「날이 바뀐 뒤」를 기다리는 자리(⑧ 수성 상 우편) */
export const nextGameDayMs = (nowMs: number): number => gameDayStartMs(nowMs) + DAY_MS;

/** 관리자 SQL이 날을 묶는 시간대 이름 — `date_trunc('day', at at time zone …)` */
export const GAME_DAY_TZ = 'UTC';
