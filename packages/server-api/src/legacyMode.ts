/**
 * **DB의 `mode` 열을 채우는 자리표시** (부대 통합 3단계, 2026-11-30) — 3v3 · 5v5가 걷혀 계정 · 부대 · 판에는 모드가 없는데,
 * `defenses` · `defense_log` · `wars` 표에는 아직 `mode text not null check (mode in ('3v3', '5v5'))` 열이 있다.
 * 그 열은 4단계(서버 · 스키마)에서 걷는다 — 그때까지 쓰는 자리는 이 값을 넣고, **읽는 자리는 이 열을 안 본다.**
 * `defenses`는 기본 키가 `(uid, mode)`라 이 값 하나로 계정마다 한 줄이 된다(수비군이 하나뿐이다).
 */
export const LEGACY_DB_MODE = '5v5' as const;

/**
 * 인원 → 옛 모드 이름표 — 대전 서버(`packages/server`)가 아직 모드로 방 · 대기열을 연다(4단계에서 걷는다).
 * 3명이면 `3v3`, 4 · 5명이면 `5v5`. 판정에는 안 쓴다(엔진은 이름표를 안 읽는다).
 */
export const legacyModeOf = (size: number): '3v3' | '5v5' => (size <= 3 ? '3v3' : '5v5');
