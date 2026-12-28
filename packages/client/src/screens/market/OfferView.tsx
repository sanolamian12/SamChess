/**
 * **장터 금화 충전 판의 묶음 상품** — 녹봉 · 스타트업 패키지 셋 (2026-12-27 기획자, 수익 모델 ③-4 — 옛 명장 초빙 · 지정권 고르기를 갈음).
 *
 * ```
 * [ 제목 띠 ────────────── ]  ╲한 번만╲
 *   대표 그림(후광)   │ [등급] 이름 [카드]+1
 *   [가격 띠]        │ [금화] 50  [자재] 30
 * ```
 * 누르면 `MarketScreen`의 `buy`를 지나 결제창이 뜬다. 가격은 상품 표(meta `PRODUCTS`), 내용은 규칙 상수(`stipend.ts` · `packs.ts`)에서 읽는다.
 * 묶음은 계정당 한 번 — 샀으면 「구매 완료」 도장이 찍히고 안 눌린다. 녹봉은 도는 동안 안 눌리고 가격 자리에 남은 날이 선다.
 * 끝나기 3일 전부터는 다시 눌린다(2026-12-28 기획자) — 가격 띠가 돌아오고 남은 날은 제목 띠 오른쪽으로 옮긴다.
 *
 * 화면은 「하루 몇 판」을 말하지 않는다 — 3명 부대는 참가비가 달라 판 수가 다르다(결정 26).
 */
import { officerById } from '@samchess/data';
import type { OfficerId } from '@samchess/rules';
import {
  PACK_GOLD, PACK_MATERIALS, PRODUCTS, STIPEND_DAYS, STIPEND_GOLD_DAILY, STIPEND_GOLD_NOW,
  isPackId, packOfficers, packTaken, stipendActive, stipendBuyable, stipendDaysLeft,
} from '@samchess/meta';
import type { PackId, PlayerProfile } from '@samchess/meta';
import { t } from '../../i18n/index.ts';
import { pickOfficerName } from '../../i18n/story.ts';
import { BlinkGlow } from '../BlinkGlow.tsx';
import type { BlinkTone } from '../BlinkGlow.tsx';
import { GameIcon } from '../GameIcon.tsx';
import { GlowGrade } from '../GlowGrade.tsx';
import { useFitText } from '../useFitText.ts';

export type OfferId = 'stipend30' | PackId;

/** 쪽마다 두 줄 (2026-12-27 기획자) — 셋째 쪽은 금화 꾸러미 여섯(`MarketScreen`) */
export const OFFER_PAGES: readonly (readonly OfferId[])[] = [['stipend30', 'packHahu'], ['packSama', 'packWonso']];

/** 가격 띠의 붓 획(금빛 글자가 묻히지 않는 색만) · 대표 그림 뒤 후광 — 하후 형제 S급 · 나머지 묶음 A급 · 녹봉 B급 (2026-12-27 기획자) */
const LOOK: Record<OfferId, { stroke: number; halo: BlinkTone }> = {
  stipend30: { stroke: 5, halo: 'blue' }, packHahu: { stroke: 4, halo: 'purple' }, packSama: { stroke: 7, halo: 'red' }, packWonso: { stroke: 6, halo: 'red' },
};

/**
 * 받은 꾸밈 그림 — `public/market/deal-{이름}.png`(`tools/build_offers.py`, 프롬프트는 `Design/금화충전_꾸밈_그림_프롬프트.html`).
 * 없는 것은 요청하지 않고(404가 남지 않게) CSS로 그린 띠 · 글자 도장이 선다. 그림을 굽고 여기에 이름을 적는다
 */
const HAS_DEAL: ReadonlySet<'title' | 'ribbon' | 'sold' | 'left'> = new Set<'title' | 'ribbon' | 'sold' | 'left'>([]);

export const nameOf = (id: OfficerId): string => {
  const data = officerById.get(id);
  return data ? pickOfficerName(data) : id;
};

export const offerName = (id: OfferId): string => (id === 'stipend30' ? t('market.offer.stipend') : t(`market.offer.${id}`));

/** 장수 한 줄 — 후광 받는 등급 배지 + 이름. 구매 완료 화면도 쓴다 */
export function OfferOfficer({ id, card = false }: { id: OfficerId; card?: boolean }): React.JSX.Element {
  return (
    <span className="mkt-offer-who">
      <GlowGrade grade={officerById.get(id)?.grade ?? 'A'} /><b>{nameOf(id)}</b>
      {card && <span className="mkt-offer-n"><GameIcon name="res-card" label={t('collection.req.card')} />+1</span>}
    </span>
  );
}

/** 녹봉이 하는 일 — 농지 활성화 · 매일 금화. 카드와 구매 완료 화면이 같은 줄을 쓴다 */
/** 녹봉이 깨우는 건물 넷 — 휴면 도시(2026-12-28, meta `cityWorks`) */
const WORKS = ['farm', 'academy', 'forge', 'hospital'] as const;

export function StipendPerks({ days }: { days: number }): React.JSX.Element {
  return (
    <>
      <span className="mkt-offer-perk" data-field="farmActive">
        {WORKS.map((b) => <GameIcon key={b} name={`bld-${b}`} label={t(`place.${b}`)} />)}<b>{t('market.offer.active')}</b><i>{t('market.offer.days', { n: days })}</i>
      </span>
      <span className="mkt-offer-perk"><GameIcon name="res-gold" label={t('market.gold')} /><b>+{STIPEND_GOLD_DAILY}</b><i>{t('market.offer.daily')}</i></span>
    </>
  );
}

export function OfferCard({ id, profile, priceText, disabled, onBuy }: {
  id: OfferId;
  profile: PlayerProfile;
  priceText: (p: { currency: string; amount: number }) => string;
  /** 결제를 안 받거나 결제 중 — 칸을 막는다 */
  disabled: boolean;
  onBuy: (productId: string) => void;
}): React.JSX.Element {
  const now = Date.now();
  const product = PRODUCTS.find((p) => p.id === id)!;
  const pack = isPackId(id) ? id : null;
  const sold = pack !== null && packTaken(profile, pack);
  const active = pack === null && stipendActive(profile, now);
  /** 도는 녹봉을 아직 못 산다 — 끝나기 3일 전까지 */
  const held = active && !stipendBuyable(profile, now);
  const left = active && (
    <span className="mkt-offer-left" data-field="stipendLeft" data-art={HAS_DEAL.has('left') ? '' : undefined}>
      {t('market.offer.stipendLeft', { n: stipendDaysLeft(profile, now) })}
    </span>
  );
  const name = offerName(id);
  const fit = useFitText<HTMLElement>(name);
  return (
    <button type="button" className="mkt-pack mkt-offer" data-product={id} data-amount={product.price.amount}
      data-action="buyOffer" data-sold={sold ? '1' : undefined} data-active={active ? '1' : undefined}
      data-held={held ? '1' : undefined} disabled={disabled || sold || held} onClick={() => onBuy(id)}>
      <span className="mkt-offer-ttl" data-art={HAS_DEAL.has('title') ? '' : undefined} data-once={pack ? '' : undefined}><b ref={fit}>{name}</b>{!held && left}</span>
      <span className="mkt-offer-side">
        <span className="mkt-offer-art">
          <BlinkGlow tone={LOOK[id].halo} className="mkt-offer-halo" />
          <img src={`market/offer-${id}.png`} alt="" />
        </span>
        {held
          ? left
          : <span className="mkt-pack-price" data-stroke={LOOK[id].stroke}>{priceText(product.price)}</span>}
      </span>
      <span className="mkt-offer-body">
        {pack ? (
          <>
            {packOfficers(pack).map((o) => <OfferOfficer key={o} id={o} card />)}
            <span className="mkt-offer-goods">
              <GameIcon name="res-gold" label={t('market.gold')} />{PACK_GOLD}
              <GameIcon name="res-materials" label={t('market.goods.materials')} />{PACK_MATERIALS}
            </span>
          </>
        ) : (
          <>
            <span className="mkt-offer-perk"><GameIcon name="res-gold" label={t('market.gold')} /><b>+{STIPEND_GOLD_NOW}</b></span>
            <StipendPerks days={STIPEND_DAYS} />
          </>
        )}
      </span>
      {/* 띠지 그림은 글자 없이 「한 번만」을 뜻하는 표식까지 그려 받는다 — 언어마다 길이가 달라서 (2026-12-28 기획자) */}
      {pack && (HAS_DEAL.has('ribbon')
        ? <img className="mkt-offer-once" src="market/deal-ribbon.png" alt={t('market.offer.once')} />
        : <span className="mkt-offer-once"><b>{t('market.offer.once')}</b></span>)}
      {sold && (HAS_DEAL.has('sold')
        ? <img className="mkt-sold-art" data-field="sold" src="market/deal-sold.png" alt={t('market.offer.sold')} />
        : <span className="mkt-sold" data-field="sold">{t('market.offer.sold')}</span>)}
    </button>
  );
}
