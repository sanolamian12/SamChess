/**
 * 오늘의 도적떼를 「이미 막았다」로 심는다 (2026-12-10, 부대 통합 6단계 — 도구 맞춤)
 *
 * 12-10부터 메인의 도적떼 팝업은 단추가 [농지로 가기] 하나뿐이라 **닫고 지나갈 수 없다.** 농지가 있는 시험 계정은 메인에 들어서자마자
 * 그 팝업이 떠서 도적떼와 무관한 도구가 메인의 다른 곳을 누르지 못하고 멈췄다. 도적떼를 보는 도구가 아니면 계정을 심을 때 이것을 씌운다
 * — 오늘 날짜로 끝난 판이 있으면 서버가 다시 출몰시키지 않는다(하루 한 번).
 */
import { raidDay } from '@samchess/meta';
import type { PlayerProfile } from '@samchess/meta';

export function quietRaid<T extends PlayerProfile>(profile: T, nowMs = Date.now()): T {
  return { ...profile, raid: { day: raidDay(nowMs), bandits: 1, spawnedAt: nowMs, grainAtSpawn: profile.grain, status: 'won', settledAt: nowMs } };
}
