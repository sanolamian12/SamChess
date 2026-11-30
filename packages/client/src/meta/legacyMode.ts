/**
 * **옛 모드 이름표 ↔ 인원** (부대 통합 3단계, 2026-11-30) — meta · 부대에서 3v3 · 5v5가 걷혔는데 화면은 아직 모드로 흐른다
 * (출정의 모드 단추 · 대기열 · 전투 화면의 `mode`). 화면 단계(5단계)에서 화면이 인원으로 흐르게 바꾸며 이 파일을 지운다.
 * 판정에는 안 쓴다 — 엔진은 이름표를 안 읽고, 참가비 · 전투력은 실제 인원(`picks.length`)으로 낸다.
 */
import { UNITS_PER_SIDE } from '@samchess/rules';
import type { BattleMode } from '@samchess/rules';

/** 인원 → 이름표 — 3명이면 `3v3`, 4 · 5명이면 `5v5` */
export const legacyModeOf = (size: number): BattleMode => (size <= 3 ? '3v3' : '5v5');

/** 이름표 → 인원 — 부대가 아직 없을 때(모드 단추만 고른 때)의 셈 */
export const sizeOfMode = (mode: BattleMode): number => UNITS_PER_SIDE[mode];
