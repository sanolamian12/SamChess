/** 시즌 · 출정록의 글 — 이벤트 창 · 출정록 판 · 메인 인장이 함께 쓴다. 이름은 여기서만 고른다 */
import { itemById, seasonItemOf } from '@samchess/data';
import type { PassReward, PlayerProfile, Season } from '@samchess/meta';
import { currentLang, t } from '../i18n/index.ts';
import type { StringKey } from '../i18n/index.ts';
import { pickOfficerNameById } from '../i18n/story.ts';
import { itemName, itemText } from './itemText.ts';

const DAY_MS = 86_400_000;

export const skinName = (s: Pick<Season, 'skin'>): string => t(`season.skin.${s.skin}` as StringKey);
export const eraName = (s: Pick<Season, 'era'>): string => t(`collection.era.${s.era}` as StringKey);

const LOCALE: Record<string, string> = { es_419: 'es-419', pt_BR: 'pt-BR', pt_PT: 'pt-PT', zh_Hans: 'zh-Hans', zh_Hant: 'zh-Hant' };
/** 「4월 4일」 — 그 언어의 꼴. 시즌은 UTC로 여닫으므로 날짜도 UTC로 적는다 */
const day = (ms: number): string =>
  new Intl.DateTimeFormat(LOCALE[currentLang()] ?? currentLang(), { month: 'long', day: 'numeric', timeZone: 'UTC' }).format(ms);
/** 여는 날 ~ 닫는 날(마지막으로 열려 있는 날) */
export const seasonPeriod = (s: Season): string => `${day(s.openAt)} ~ ${day(s.closeAt - 1)}`;
/** 그 시각까지 남은 날 — 마지막 날이 1 */
export const daysUntil = (at: number, nowMs: number): number => Math.max(0, Math.ceil((at - nowMs) / DAY_MS));

/** 이 판으로 오른 출정록 점수 — 정산 앞뒤의 계정에서 낸다. 시즌 밖 · 하루 상한이면 0 */
export const passGain = (before: PlayerProfile | null, after: PlayerProfile): number =>
  Math.max(0, (after.pass?.points ?? 0) - (before?.pass && before.pass.season === after.pass?.season ? before.pass.points : 0));

/** 보상의 아이템 id — 아이템 칸이 아니면 `null` */
export const rewardItem = (season: Pick<Season, 'skin'>, r: PassReward): string | null =>
  r.kind === 'seasonItem' ? seasonItemOf(season.skin, r.tier).id : r.kind === 'battleItem' ? r.item : null;

export function rewardName(season: Pick<Season, 'skin'>, r: PassReward): string {
  switch (r.kind) {
    case 'grainMax': return t('pass.reward.grainMax');
    case 'materials': return t('city.materials');
    case 'wire': return t('market.goods.wire');
    case 'ticket': return t('pass.reward.ticket', { grade: r.grade });
    case 'officer': return pickOfficerNameById(r.officer, r.officer);
    default: { const item = itemById.get(rewardItem(season, r)!); return item ? itemName(item) : ''; }
  }
}

/** 자세히 볼 때의 한 줄 */
export function rewardDesc(season: Pick<Season, 'skin' | 'era'>, r: PassReward): string {
  switch (r.kind) {
    case 'grainMax': return t('pass.desc.grainMax');
    case 'materials': return t('pass.desc.materials');
    case 'wire': return t('pass.desc.wire');
    case 'ticket': return t('pass.desc.ticket', { era: eraName(season), grade: r.grade });
    case 'officer': return t('pass.desc.officer');
    default: { const item = itemById.get(rewardItem(season, r)!); return item ? itemText(item) : ''; }
  }
}
