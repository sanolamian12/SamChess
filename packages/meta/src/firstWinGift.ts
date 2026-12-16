/**
 * **첫 승리 선물** — 건축 자재 +5, 계정마다 한 번 (2026-12-16 기획자, `Design/안내_총점검`의 결정 2)
 *
 * 첫 증축(Lv1 → 2)의 조건은 보유 장수 · 승리 1 · 건축 자재다. 첫 승리까지 오면 앞의 둘은 차는데 자재만 몇 판치가 모자라
 * 「이겼는데 할 일이 없다」가 됐다. 자재 말고 다 찼으면 메인에서 내관이 한 마디 하고(`city.gift`) 서버에서 받는다 — 그 자리에서 궁궐로 이어진다.
 *
 * - **받은 시각을 계정에 적는다**(`PlayerProfile.firstWinGiftAt`, 서버 소유) — 판정과 지급이 한 트랜잭션이라 두 번 못 받는다.
 * - 이미 자재까지 찬 계정은 선물이 없다 — 곧장 `city.ready`가 선다.
 *
 * 순수 함수다. 시각은 밖(서버)에서 받는다.
 */
import { upgradeChecklist } from './city.ts';
import { RuleRejected } from './reject.ts';
import type { PlayerProfile } from './types.ts';

export const FIRST_WIN_GIFT_MATERIALS = 5;

/** 지금 받을 수 있는가 — Lv1 · 아직 안 받음 · 자재만 모자라고 선물을 더하면 찬다 */
export function firstWinGiftReady(profile: PlayerProfile): boolean {
  if (profile.cityLevel !== 1 || profile.firstWinGiftAt !== undefined) return false;
  const checks = upgradeChecklist(profile)?.checks ?? [];
  const materials = checks.find((c) => c.kind === 'materials');
  return !!materials && !materials.ok && materials.have + FIRST_WIN_GIFT_MATERIALS >= materials.need
    && checks.every((c) => c.ok || c.kind === 'materials');
}

export function applyFirstWinGift(profile: PlayerProfile, nowMs: number): PlayerProfile {
  if (!firstWinGiftReady(profile)) throw new RuleRejected({ reason: '지금 받을 수 있는 첫 승리 선물이 없습니다' });
  return { ...profile, materials: profile.materials + FIRST_WIN_GIFT_MATERIALS, firstWinGiftAt: nowMs };
}
