/**
 * **하루 첫 승리의 전투 아이템** (2026-12-18 기획자, 안내 옵셔널 3)
 *
 * | 항목 | 결정 |
 * |---|---|
 * | 언제부터 | 도시 Lv3부터 |
 * | 무엇이 세나 | AI 대전 · 공성전 · 선전포고에서 **이긴 판** — 그날의 첫 승리 하나만(도적떼 · 튜토리얼은 안 센다) |
 * | 무엇을 | 그 도시의 장터가 파는 전투 아이템 가운데 **Lv1 ~ (장터 레벨 − 1)** 의 것 하나를 무작위로(장터가 Lv1이면 Lv1의 것) |
 * | 어떻게 | 우편으로. 기한은 **하루** — 안 받으면 사라진다. 받을 때 보관함이 차 있으면 못 받는다(`mailRoomCheck`) |
 *
 * 금화가 아닌 것은 「금화는 결제로만 들어온다」는 방침 때문이다. 하루의 경계는 도적떼와 같은 `gameDay`(UTC, 2026-12-20 — 그전 KST)다.
 * 보내는 것은 서버다(`server-api/src/dailyWin.ts`) — 정산과 **같은 트랜잭션**에서 우편을 넣고 여기 `takeDailyWin`으로 날을 적는다.
 * 순수 함수다 — 시각과 난수는 밖에서 받는다.
 */
import { marketItemsForMarket } from '@samchess/data';
import { marketLevel } from './market.ts';
import { gameDay } from './day.ts';
import type { PlayerProfile } from './types.ts';

/** 이 도시 레벨부터 준다 */
export const DAILY_WIN_CITY_LEVEL = 3;
/** 우편의 기한 — 하루 */
export const DAILY_WIN_MAIL_TTL_MS = 24 * 60 * 60 * 1000;

/** 고를 수 있는 아이템 — 장터의 Lv1 ~ (장터 레벨 − 1), 장터가 Lv1이면 Lv1. 장터가 없으면 빈 목록 */
export function dailyWinPool(profile: PlayerProfile): string[] {
  const lv = marketLevel(profile);
  if (lv < 1) return [];
  return marketItemsForMarket(Math.max(1, lv - 1)).map((m) => m.id);
}

/**
 * 이 승리로 아이템을 줄 차례인가 — 주면 날을 적은 계정과 아이템, 아니면 `null`.
 * `rand`는 [0, 1)의 수(서버가 넣는다).
 */
export function takeDailyWin(profile: PlayerProfile, won: boolean, nowMs: number, rand: number):
  { profile: PlayerProfile; item: string } | null {
  if (!won || profile.cityLevel < DAILY_WIN_CITY_LEVEL) return null;
  const day = gameDay(nowMs);
  if (profile.dailyWinDay === day) return null;
  const pool = dailyWinPool(profile);
  if (pool.length === 0) return null;
  const item = pool[Math.min(pool.length - 1, Math.floor(rand * pool.length))]!;
  return { profile: { ...profile, dailyWinDay: day }, item };
}
