/**
 * 중원 — 메인 오른쪽으로 열리는 싸움터 (2026-12-26 기획자, `Design/중원_기획.md`).
 * 도시 레벨 하나로 연다(2026-12-27 기획자 — 5에서 3으로). 그 위로는 레벨로 나누지 않는다 — 방의 세기 차이는 들어온 사람이 보고 정한다.
 */
import type { PlayerProfile } from './types.ts';

export const JUNGWON_CITY_LEVEL = 3;

export const jungwonOpen = (profile: Pick<PlayerProfile, 'cityLevel'>): boolean => profile.cityLevel >= JUNGWON_CITY_LEVEL;
