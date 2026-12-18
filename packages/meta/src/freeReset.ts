/**
 * **무료 연구 초기화** (2026-12-18 기획자) — 도시 Lv7 · Lv9 진급 증축으로 커진 곳을 다 둘러보면 우편으로 한 번씩 온다(`guideGift.ts`).
 * 가진 동안 태학 · 대장간의 [연구 초기화]는 금화 대신 이것을 하나 쓴다. 칸은 `PlayerProfile.freeResets`(서버 소유). 순수 함수다.
 */
import type { PlayerProfile } from './types.ts';

export type FreeResetKind = 'academy' | 'forge';

/** 가진 무료 초기화 수 */
export const freeResetsOf = (profile: PlayerProfile, kind: FreeResetKind): number => Math.max(0, profile.freeResets?.[kind] ?? 0);

/** 초기화 값을 치른다 — 무료가 있으면 그것 하나, 없으면 금화 */
export function payReset(profile: PlayerProfile, kind: FreeResetKind, gold: number): PlayerProfile {
  const have = freeResetsOf(profile, kind);
  if (have === 0) return { ...profile, gold: profile.gold - gold };
  const { [kind]: _drop, ...others } = profile.freeResets ?? {};
  const free = have > 1 ? { ...others, [kind]: have - 1 } : others;
  const { freeResets: _old, ...rest } = profile;
  return Object.keys(free).length > 0 ? { ...rest, freeResets: free } : rest;
}
