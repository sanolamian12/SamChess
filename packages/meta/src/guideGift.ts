/**
 * **안내가 보내는 선물 넷** — 계정마다 한 번씩, 우편으로 (2026-12-17 기획자, 시나리오 4 · 5). 옛 「첫 승리 선물」(자재 +5를 메인에서 바로)을 바꿨다
 *
 * | 선물 | 언제 | 무엇 |
 * |---|---|---|
 * | `firstWin` | 도시 Lv1 · 자재 말고는 첫 증축 조건을 다 채웠다 | 첫 증축에 드는 자재 전부 |
 * | `levelUp` | 도시 Lv2 | 거느린 S급 장수의 카드 3장 — S급 튜토리얼을 했든 안 했든 같고, 이것만으로 바로 강화할 수 있다 |
 * | `firstRaid` | 첫 도적떼(`RaidState.first`)를 치렀다 — 이겼든 졌든 | 철조망 3개 |
 * | `firstForge` | 대장간의 첫 제조를 마치고 축하까지 봤다 | 금화 2 — Lv1 병기 하나 값이다 |
 * | `cityTour` · `cityTour5` · `cityTour7` · `cityTour9` | 진급 증축(도시 Lv3 · 5 · 7 · 9)으로 커진 곳을 다 둘러봤다(`cityGrown.ts`) | 자재 10 · 철조망 10 · 태학 초기화 무료 1회 · 대장간 초기화 무료 1회 — 「나라에서 내리는 상」(2026-12-18 기획자) |
 * | `cityTour11` | 황궁(도시 Lv11)으로 커진 곳을 다 둘러봤다 | 헌제의 장수 카드 1장 (시나리오 11) |
 *
 * - **보내는 것은 서버다**(`server-api/src/guideGift.ts`) — 우편 한 통을 넣고 여기 `recordGuideGift`로 그 번호를 계정에 적는다. 한 트랜잭션이라 두 번 안 간다.
 * - **받는 것은 우편의 길 그대로다**(`claimMail`) — 받으면 그 줄에 `claimed`가 선다. 우편함의 기록(`mailbox`)은 30일 뒤 걷히므로 그것을 보지 않는다.
 * - 안 받은 채 우편의 기한(30일)이 지나면 다시 보낼 수 있다.
 *
 * 순수 함수다. 시각은 밖에서 받는다.
 */
import { officerById } from '@samchess/data';
import type { OfficerId } from '@samchess/rules';
import { upgradeChecklist } from './city.ts';
import { CITY_TOUR_KINDS, cityTourGift, grownAllVisited } from './cityGrown.ts';
import { forgeOf } from './forge.ts';
import { MAIL_TTL_MS } from './mail.ts';
import type { MailReward } from './mail.ts';
import { sTutorialId, tutorialDone } from './tutorial.ts';
import type { GuideGift, GuideGiftKind, PlayerProfile } from './types.ts';

/** S급 카드 선물의 장수 */
export const LEVEL_GIFT_CARDS = 3;
/** 첫 도적떼 선물의 철조망 수 */
export const WIRE_GIFT = 3;
/** 첫 제조 선물의 금화 — Lv1 병기(금화 2)를 바로 하나 살 수 있다 */
export const FORGE_GIFT_GOLD = 2;

/** 선물의 이름 전부 — 화면과 되접기가 이 목록을 훑는다 */
export const GUIDE_GIFT_KINDS = ['firstWin', 'levelUp', 'firstRaid', 'firstForge', 'cityTour', 'cityTour5', 'cityTour7', 'cityTour9', 'cityTour11'] as const satisfies readonly GuideGiftKind[];

export interface GuideGiftDue { kind: GuideGiftKind; reward: MailReward; officer?: OfficerId; level?: number }

/** 둘러보기 선물 가운데 보냈고 안 받은 것 — 없으면 `null` */
export const tourGiftWaiting = (profile: PlayerProfile): GuideGiftKind | null =>
  CITY_TOUR_KINDS.find((k) => guideGiftWaiting(profile, k)) ?? null;

/** 보냈고 아직 안 받았다 — 메인의 우편 단추가 빛난다 */
export const guideGiftWaiting = (profile: PlayerProfile, kind: GuideGiftKind): boolean => {
  const gift = profile.guideGifts?.[kind];
  return gift !== undefined && !gift.claimed;
};

/** 안 보냈거나, 보냈는데 안 받은 채 기한이 지났다(`nowMs`를 줄 때만 본다) */
const unsent = (gift: GuideGift | undefined, nowMs: number | undefined): boolean =>
  gift === undefined || (!gift.claimed && nowMs !== undefined && nowMs - gift.at >= MAIL_TTL_MS);

/**
 * 카드를 받을 S급 — 처음 받은 한 명. 계정은 「처음 받은」을 안 적으므로 아직 Lv1인 S급 가운데 튜토리얼을 마친 장수 → 카드가 많은 장수 차례로 본다.
 * 첫 증축 무렵에는 대개 한 명뿐이다
 */
function giftOfficer(profile: PlayerProfile): OfficerId | null {
  const rank = (id: OfficerId): number => (tutorialDone(profile, sTutorialId(id)) ? 1000 : 0) + (profile.cards[id] ?? 0);
  return (Object.keys(profile.roster) as OfficerId[])
    .filter((id) => officerById.get(id)?.grade === 'S' && profile.roster[id]!.level === 1)
    .sort((a, b) => rank(b) - rank(a) || a.localeCompare(b))[0] ?? null;
}

/** 지금 보낼 선물 — 없으면 `null` */
export function guideGiftDue(profile: PlayerProfile, nowMs?: number): GuideGiftDue | null {
  if (profile.cityLevel === 1 && unsent(profile.guideGifts?.firstWin, nowMs)) {
    const checks = upgradeChecklist(profile)?.checks ?? [];
    const materials = checks.find((c) => c.kind === 'materials');
    if (!materials || !checks.every((c) => c.ok || c.kind === 'materials')) return null;
    return { kind: 'firstWin', reward: { kind: 'materials', delta: materials.need } };
  }
  if (profile.cityLevel === 2 && unsent(profile.guideGifts?.levelUp, nowMs)) {
    const officer = giftOfficer(profile);
    if (officer) return { kind: 'levelUp', reward: { kind: 'cards', officer, delta: LEVEL_GIFT_CARDS }, officer, level: 1 };
  }
  // 첫 도적떼의 자국(`first`)은 다음 도적떼가 오면 사라진다 — 이미 보낸 것의 기한이 지났으면 자국 없이도 다시 보낸다
  const wire = profile.guideGifts?.firstRaid;
  const fought = profile.raid?.first === true && profile.raid.status !== 'pending' && profile.raid.status !== 'fighting';
  if ((wire || fought) && unsent(wire, nowMs)) return { kind: 'firstRaid', reward: { kind: 'wire', delta: WIRE_GIFT } };
  // 첫 제조 — 축하를 봐야 장터에 진열되므로 그 뒤에. 이미 여럿 만든 계정에 뒤늦게 「첫 제조」라고 하지 않는다
  const forge = forgeOf(profile);
  const gold = profile.guideGifts?.firstForge;
  const made = forge.done.length === 1 && !forge.notice?.length;
  if ((gold || made) && unsent(gold, nowMs)) return { kind: 'firstForge', reward: { kind: 'gold', delta: FORGE_GIFT_GOLD } };
  // 진급 증축으로 커진 곳을 다 둘러봤다 — 「들렀다」는 안내를 들은 기록이라 클라이언트 소유다. 진급 레벨마다 한 번(`cityGrown.ts`)
  const tourGift = cityTourGift(profile);
  if (tourGift) {
    const tour = profile.guideGifts?.[tourGift.kind];
    if ((tour || grownAllVisited(profile)) && unsent(tour, nowMs)) return tourGift;
  }
  return null;
}

/** 보냈다고 적는다 — `mail`은 넣은 우편의 번호 */
export function recordGuideGift(profile: PlayerProfile, due: GuideGiftDue, mail: number, nowMs: number): PlayerProfile {
  const gift: GuideGift = { at: nowMs, mail, ...(due.officer ? { officer: due.officer, level: due.level ?? 1 } : {}) };
  return { ...profile, guideGifts: { ...profile.guideGifts, [due.kind]: gift } };
}

/** 우편을 받았다 — 선물의 우편이면 그 줄에 적는다(`claimMail`이 부른다) */
export function claimGuideGift(profile: PlayerProfile, mail: number): PlayerProfile {
  const gifts = profile.guideGifts;
  const kind = GUIDE_GIFT_KINDS.find((k) => gifts?.[k]?.mail === mail && !gifts[k]!.claimed);
  return kind ? { ...profile, guideGifts: { ...gifts, [kind]: { ...gifts![kind]!, claimed: true } } } : profile;
}

/** 저장된 값을 되접는다. 옛 「첫 승리 선물을 받은 시각」은 받은 선물로 읽는다 */
export function readGuideGifts(raw: unknown, oldFirstWinAt: unknown): PlayerProfile['guideGifts'] {
  const out: NonNullable<PlayerProfile['guideGifts']> = {};
  if (typeof oldFirstWinAt === 'number' && Number.isFinite(oldFirstWinAt)) out.firstWin = { at: oldFirstWinAt, mail: 0, claimed: true };
  if (typeof raw === 'object' && raw !== null) {
    for (const kind of GUIDE_GIFT_KINDS) {
      const g = (raw as Record<string, unknown>)[kind] as Partial<GuideGift> | undefined;
      if (typeof g !== 'object' || g === null || !Number.isFinite(g.at) || !Number.isSafeInteger(g.mail)) continue;
      out[kind] = {
        at: g.at!, mail: g.mail!,
        ...(g.claimed === true ? { claimed: true as const } : {}),
        ...(typeof g.officer === 'string' && Number.isInteger(g.level) ? { officer: g.officer, level: g.level! } : {}),
      };
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}
