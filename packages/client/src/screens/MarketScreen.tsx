/**
 * 장터 (2026-09-24 재구성, pptx 75~88쪽 — 「UI update 260924」).
 *
 * ```
 * 장터 홈                      현황판 한 줄 + 배너 셋 — [용병 시장] [도시 물자] [전투 아이템]  + 바닥 [금화 충전]
 *                              (2026-11-24 기획자 — 옛 [상품 구매] 판을 홈으로 올렸다. 현황판은 장터 Lv · 금화 · 보관함 둘만)
 *   용병 시장   → market/MercView.tsx   새 카드 뽑기 · 보유 카드 정리
 *   전투 아이템 → market/ItemShop.tsx   아이템 사기 · 보관함 · 지급
 *   도시 물자   → market/GoodsView.tsx  자재 · 군량 · 연구 초기화 · 초심의 서
 * ```
 *
 * **화풍은 궁궐과 같다** — 청동 명패 제목 · 뒤로 화살표 팻말 · 열린 장부 판 · 참나무 단추.
 * 목업이 궁궐 화면 위에 그려져 있었다(값은 `style.css`의 「장터」 절에 옮겨 적었다).
 *
 * **새 `Screen` 변형을 안 늘린다**(대장간과 같은 결) — 어느 판을 보는지는 이 화면의
 * 상태(`view`)이고, 아래 [뒤로 가기]는 한 칸 위 판으로, 왼쪽 위 「도시로」는 도시로 간다.
 * 도시의 장터 자리가 곧장 이 화면을 연다 — 가챠 하나만 들던 옛 자리 화면(`PlaceScreen`의
 * `market`)은 거치지 않는다.
 *
 * **판정도 계산도 화면이 하지 않는다** — 금화·카드·아이템이 전부 서버 소유라(A1·A2)
 * 사는 수는 모두 서버 왕복이고(`useServerCall`), 못 닿으면 **로컬로 물러나지 않고
 * 말한다**(물러나면 금화만 사라진다).
 */

import { CmdPanel } from './CmdPanel.tsx';
import { PlaceBar } from './PlaceBar.tsx';
import { useState } from 'react';
import {
  MARKET_ITEM_MIN_LEVEL, marketCapacity, marketLevel, marketOwnedCount, guideCue, pendingGuide,
} from '@samchess/meta';
import type { GuideScreen, PlayerProfile } from '@samchess/meta';
import { Say } from './Steward.tsx';
import { currentSession } from '../meta/auth.ts';
import { PACK_MATERIALS, PRODUCTS, canBuyProduct, goldBonusPct, goldDebt, isPackId, packOfficers, stipendDaysLeft } from '@samchess/meta';
import type { PackId } from '@samchess/meta';
import { OFFER_PAGES, OfferCard, OfferOfficer, StipendPerks, nameOf, offerName } from './market/OfferView.tsx';
import type { OfferId } from './market/OfferView.tsx';
import { usePay } from './PayWindow.tsx';
import { PageArrow } from './PageArrow.tsx';
import { reasonText } from '../i18n/reason.ts';
import { Celebrate } from './Celebrate.tsx';
import { BusyVeil } from './BusyVeil.tsx';
import { placeBackdrop } from './backdrop.ts';
import { ScreenChrome } from './ScreenChrome.tsx';
import { t } from '../i18n/index.ts';
import { useLang } from '../i18n/useLang.ts';
import { Layer, LayerContext, useServerCall } from './market/parts.tsx';
import { MercStatus, MercView, Portrait } from './market/MercView.tsx';
import { ItemShop, ItemStorage, ItemsStatus, StorageStatus } from './market/ItemShop.tsx';
import { GoodsStatus, GoodsView } from './market/GoodsView.tsx';
import { GameIcon } from './GameIcon.tsx';
import { buildingNameText } from './buildingText.ts';
import { BuildingLevel } from './LevelBadge.tsx';
import { useCue, useGuide } from './useGuide.tsx';
import { cueSelect } from './guideScript.ts';

type View = 'home' | 'gold' | 'merc' | 'items' | 'storage' | 'goods';

/** 아래 [뒤로 가기]가 가는 곳 — 한 칸 위 판 */
const PARENT: Record<Exclude<View, 'home'>, View> = {
  gold: 'home', merc: 'home', items: 'home', goods: 'home', storage: 'items',
};

/** 안내에서 부르는 이름 — 판마다 (meta `GUIDE_SCREENS`) */
const GUIDE_OF: Record<View, GuideScreen> = {
  home: 'market', gold: 'marketGold', merc: 'marketMerc', goods: 'marketGoods', items: 'marketItems', storage: 'marketStorage',
};

/** 제목 명패 — 판마다 (목업의 청동 명패 글자) */
const TITLE: Record<View, string> = {
  home: 'place.market', gold: 'market.btn.gold',
  merc: 'market.shop.merc', items: 'market.shop.items', goods: 'market.shop.goods', storage: 'market.items.storage',
};

/**
 * 금화 상품 여섯의 **그림 · 붓 획** — 싼 것부터, 한 줄에 셋씩 두 줄 (2026-11-13 기획자). 가격 · 금화는 상품 표(meta `PRODUCTS`)에서 읽는다
 * (2026-12-20 결제 — 서버가 주문 금액을 그 표에서 정한다. 값은 2026-12-07 기획자). 그림은 **자리마다** 받은 주머니 여섯을 그대로 쓴다(`art` — `market/pack-{원래 금화}.png`,
 * `tools/build_market.py`의 `GOLD_PACKS` ← `assets/icons/new/pack-{금화}-{가격}KRW`; 그림 이름의 수는 옛 값이라 지금 상품과 다르다).
 * 가격 띠의 붓 획은 컬렉션 시대 칩과 같은 그림(`ui/era-stroke-b-{n}.png`, `tools/build_ui.py`의 `ERA_STROKE_COLORS`) —
 * 옥색 · 청회색 · 쪽빛 · 짙은 자주 · 녹슨 갈색 · 주홍(금은 금빛 글자가 묻혀 뺐다).
 */
const PACK_LOOK: Record<string, { stroke: number; art: number }> = {
  gold35: { stroke: 5, art: 10 },
  gold60: { stroke: 3, art: 35 },
  gold130: { stroke: 7, art: 70 },
  gold280: { stroke: 6, art: 150 },
  gold450: { stroke: 2, art: 320 },
  gold800: { stroke: 4, art: 500 },
};
/** 금화 꾸러미가 서는 쪽 — 묶음 상품 쪽들 다음 */
const GOLD_PAGE = OFFER_PAGES.length;
const GOLD_SHOP = PRODUCTS.filter((p) => p.kind === 'gold').map((p) => ({ ...p, ...(PACK_LOOK[p.id] ?? { stroke: 5, art: 10 }) }));
/**
 * 가격 — 기준 통화 그대로(언어와 무관하게 같은 꼴, 원화면 「₩1,000」). 나라 통화로 바꿔 보여 주는 것은 결제사의 결제창이 한다
 * (Stripe Adaptive Pricing) — 화면이 환율을 셈하면 결제 금액과 갈린다
 */
const priceText = (p: { currency: string; amount: number }): string =>
  p.currency === 'KRW' ? `₩${p.amount.toLocaleString('en-US')}`
    // 기준 통화 USD(2026-12-20 결정 21) — 「US$1.99」
    : p.currency === 'USD' ? `US$${(p.amount / 100).toLocaleString('en-US', { minimumFractionDigits: 2 })}`
    : `${p.currency} ${(p.amount / 100).toLocaleString('en-US', { minimumFractionDigits: 2 })}`;

export function MarketScreen({ profile, onBack, onChange, charge = false }: {
  profile: PlayerProfile;
  /** 금화 꾸러미 쪽으로 곧장 — 출정록의 [금화 충전하기]. [뒤로 가기]는 장터 홈이 아니라 온 곳으로 간다 */
  charge?: boolean;
  /** 「도시로」 */
  onBack: () => void;
  onChange: (next: PlayerProfile) => void;
}): React.JSX.Element {
  useLang();
  const [view, setView] = useState<View>(charge ? 'gold' : 'home');
  const { busy, note, setNote, run } = useServerCall(onChange);
  /** 방금 산 상품 — 「구매 완료」 축하 화면을 띄운다(결제한 것만 — 개별 물품 구매는 가벼운 알림 그대로, 2026-11-20 기획자) */
  const [bought, setBought] = useState<Bought | null>(null);
  /**
   * 금화 충전의 상품은 **서버가 결제를 받을 때만** 눌린다(2026-12-20). 누르면 이 판 위에 결제창이 뜬다(`PayWindow`, 2026-12-27 — 그전에는
   * 결제사 페이지로 나갔다 돌아왔다). 개발 서버는 가짜 결제사(`server-api/src/pay/fake.ts`)로 같은 흐름을 지난다
   */
  const pay = usePay({
    say: setNote,
    onGranted: ({ product, gold, profile: next }) => {
      if (next) onChange(next);
      setBought({
        gold,
        pack: isPackId(product) ? product : null,
        stipend: product === 'stipend30',
        // 결제하는 사이에 궁궐이 찼다 — 못 든 장수는 우편으로 갔다(`server-api/src/pay/packMail.ts`)
        mailed: isPackId(product) && next ? packOfficers(product).filter((o) => !next.roster[o]).map(nameOf) : [],
      });
    },
  });
  /** 금화 충전 판의 쪽 — 녹봉 · 하후 형제 | 사마 형제 · 원소의 팔 | 금화 꾸러미 여섯 (2026-12-27 기획자) */
  const [goldPage, setGoldPage] = useState(charge ? GOLD_PAGE : 0);
  const buy = (productId: string): void => {
    if (busy) return;
    const product = PRODUCTS.find((p) => p.id === productId)!;
    const can = canBuyProduct(profile, product, Date.now());
    if (!can.ok) { setNote(reasonText(can)); return; }
    pay.buy({
      id: productId,
      name: product.kind === 'gold' ? <><GameIcon name="res-gold" label={t('market.gold')} /> {product.gold}</> : offerName(productId as OfferId),
      price: priceText(product.price),
    });
  };
  const payOff = !pay.open || busy || pay.paying || pay.showing;

  /** 이번 방문에 전투 아이템을 샀다 — 첫 구매면 내관이 보관함으로 이끈다 */
  const [itemBought, setItemBought] = useState(false);
  /** 이번 방문의 모집에서 이미 거느린 장수가 나왔다 — 첫 번이면 내관이 카드의 쓰임새를 말한다 */
  const [dup, setDup] = useState(false);
  const go = (v: View): void => { setNote(null); setView(v); };
  const up = (): void => (charge && view === 'gold') ? onBack() : go(view === 'home' ? 'home' : PARENT[view]);
  /**
   * 장터의 안내 — 홈과 안의 갈래 모두 화면 안의 상태(`view`)라 이 화면이 세운다 (2026-12-16 — 둘러보기가 금화 → 용병 → 물자 → 아이템으로
   * 홈을 오가며 이끈다. 그전에는 홈만 앱이 세웠다). 서버 일 · 축하 화면 중에는 미룬다
   */
  const subGuide = useGuide(
    profile, onChange,
    // 보관함은 판 안의 층(장수 고르기 · 확인)마다 다른 말이라 `ItemStorage`가 직접 세운다 (2026-12-17)
    busy || pay.showing || pay.paying || bought !== null || view === 'storage' ? null : pendingGuide(profile, GUIDE_OF[view], { bought: itemBought, dup }),
    `market-${view}`,
  );
  const cue = view === 'storage' || bought !== null ? null : guideCue(profile, GUIDE_OF[view], { bought: itemBought });
  useCue(cue, cueSelect(profile, cue));

  /** 팝업이 뜰 자리 — 화면(`.scr`) 그 자체(`market/parts.tsx`의 `Layer` 참조) */
  const [layer, setLayer] = useState<HTMLElement | null>(null);
  return (
    <ScreenChrome
      backdrop={placeBackdrop('market', profile.cityLevel)}
      className="scr-place scr-market"
      account={currentSession()?.email ?? null}
    >
      {/* 팝업 층의 닻 — 이 빈 표식의 부모가 곧 화면(`.scr`)이다 */}
      {/* 걸이 함수는 다시 그릴 때마다 `null` → 요소로 두 번 불린다 — `null`에 닻을 비우면 팝업 층이 잠깐 사라졌다 돌아와
          그 안의 팝업이 통째로 다시 만들어진다(초심의 서 도입부가 무대가 열리는 순간 처음부터 다시 돌았다, 2026-11-26). 비우지 않는다 */}
      <i hidden ref={(el) => { const p = el?.parentElement ?? null; if (p && p !== layer) setLayer(p); }} />
      <LayerContext.Provider value={layer}>
      <PlaceBar title={t(TITLE[view] as Parameters<typeof t>[0])} data={{ 'data-screen': 'market' }} nmData={{ 'data-view': view }} />

      {/* 현황판은 홈 · 용병 시장 · 도시 물자 모두 제목 바 바로 밑 같은 자리 · 같은 높이 (2026-11-24 기획자) */}
      {view === 'home' && <MarketStatus profile={profile} />}
      {view === 'merc' && <MercStatus profile={profile} />}
      {view === 'goods' && <GoodsStatus profile={profile} />}
      {view === 'items' && <ItemsStatus profile={profile} />}
      {view === 'storage' && <StorageStatus profile={profile} />}
      {view === 'gold' && <GoldStatus profile={profile} />}

      <div className="place-body mkt-body mkt-body-flow" data-view={view}>
        {/* 홈 = 현황판 + 배너 셋 + 바닥의 [금화 충전] 하나 (2026-11-24 기획자 — 옛 [상품 구매] 판을 홈으로 올렸다) */}
        {view === 'home' && (
          <>
            <div className="mkt-banners">
              <Banner id="merc" onClick={() => go('merc')} />
              {/* 차례 — 용병 시장 · 도시 물자 · 전투 아이템 (2026-11-23 기획자 — 물자와 아이템 자리를 맞바꿨다. 장터 Lv1에서 잠긴 배너가 맨 아래로) */}
              <Banner id="goods" onClick={() => go('goods')} />
              {/* 장터 Lv1은 아이템을 안 판다 — 들어가서 「올리면 판다」를 읽게 하지 않고 배너에서 막는다 (2026-11-12 지정) */}
              <Banner id="items" onClick={() => go('items')}
                lockedUntil={marketLevel(profile) < MARKET_ITEM_MIN_LEVEL ? MARKET_ITEM_MIN_LEVEL : undefined} />
            </div>
            <CmdPanel className="mkt-cmds">
                {/* 아이콘은 왼쪽에 붙고 글자는 단추 가운데 (2026-11-24 기획자) */}
                <button className="btn wide mkt-ctr-btn" data-action="openGold" onClick={() => go('gold')}>
                  <span className="lbl"><GameIcon name="mk-topup" label={t('market.btn.gold')} text /></span>
                </button>
            </CmdPanel>
          </>
        )}

        {view === 'gold' && (
          <>
            {/* 판 안 제목 · 「결제 연동 전」 줄은 걷었다(2026-11-13 기획자 — 제목은 위 명패가 이미 말한다).
                상품 셋은 카드 — 주머니 그림 · 상품명([금화] 10) · 가격 띠(붓 획 위 금빛 글자). 결제가 붙기 전이라 누르는 자리는 없다 */}
            <section className="place-panel mkt-list mkt-charge" data-page={goldPage}>
              <PageArrow dir="prev" show disabled={goldPage <= 0} onClick={() => setGoldPage(goldPage - 1)} />
              {/* 쪽 셋을 같은 칸에 겹쳐 그리고 안 보이는 쪽만 숨긴다 — 쪽을 넘겨도 판 높이가 같다(도시 물자와 같은 틀) */}
              <div className="mkt-goods-pages mkt-gold-pages">
                {OFFER_PAGES.map((ids, i) => (
                  <div key={i} className="mkt-goods-page mkt-offers" data-on={i === goldPage ? '1' : undefined} aria-hidden={i !== goldPage}>
                    {ids.map((id) => <OfferCard key={id} id={id} profile={profile} priceText={priceText} disabled={payOff} onBuy={buy} />)}
                  </div>
                ))}
                <div className="mkt-goods-page mkt-packs" data-on={goldPage === GOLD_PAGE ? '1' : undefined} aria-hidden={goldPage !== GOLD_PAGE}>
                  {GOLD_SHOP.map((pack, i) => {
                    const more = goldBonusPct(pack);
                    return (
                      <button key={pack.id} type="button" className="mkt-pack" data-pack={i} data-product={pack.id} data-gold={pack.gold}
                        data-currency={pack.price.currency} data-amount={pack.price.amount}
                        data-action="buyGold" disabled={payOff}
                        onClick={() => buy(pack.id)}>
                        {/* 가장 작은 꾸러미를 같은 돈만큼 살 때보다 얼마나 더 주나 (2026-12-27 기획자) */}
                        {more > 0 && <span className="mkt-pack-more" data-field="goldMore">+{more}%</span>}
                        <img className="mkt-pack-art" src={`market/pack-${pack.art}.png`} alt="" />
                        <span className="mkt-pack-name"><GameIcon name="res-gold" label={t('market.gold')} />{pack.gold}</span>
                        <span className="mkt-pack-price" data-stroke={pack.stroke}>{priceText(pack.price)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
              <PageArrow dir="next" show disabled={goldPage >= GOLD_PAGE} onClick={() => setGoldPage(goldPage + 1)} />
            </section>
            <BackPanel onBack={up} />
            {/* 환불된 금화를 이미 써서 금화가 0보다 적다 — 왜 그런지, 어떻게 메우는지 */}
            <Say text={note === null && !pay.showing && goldDebt(profile) > 0 ? t('say.gold.debt') : null} level={profile.cityLevel} name="goldDebt" />
            {pay.node}
            {/* 화면(`.scr`) 맨 위 층으로 — 판 안에 두면 어둠이 제목 줄까지 못 덮는다 */}
            {bought && <Layer><GoldCelebrate bought={bought} have={profile.gold} days={stipendDaysLeft(profile, Date.now())} onClose={() => setBought(null)} /></Layer>}
          </>
        )}

        {subGuide.node}
        {view === 'merc' && <MercView profile={profile} onChange={onChange} run={run} busy={busy} onBack={up} onDup={() => setDup(true)} />}
        {view === 'items' && <ItemShop profile={profile} busy={busy} run={run} onStorage={() => go('storage')} onBought={() => setItemBought(true)} onBack={up} />}
        {view === 'storage' && <ItemStorage profile={profile} onChange={onChange} onBack={up} />}
        {view === 'goods' && (
          <GoodsView
            profile={profile}
            onChange={onChange}
            busy={busy}
            run={run}
            onBack={up}
          />
        )}

        {/* 규칙·서버가 거부한 말은 **한 자리**다 — 어느 판에서 거부당했든 같은 줄에 뜬다 */}
        <Say text={note} level={profile.cityLevel} name="refused" repeat />
        {/* 금화 충전 판 밑의 개발용 지급(금화 · 장수 카드) 판은 걷었다 (2026-11-28 기획자 — 관리자 화면의 지급으로 한다) */}
      </div>

      </LayerContext.Provider>

      <BusyVeil busy={busy || pay.paying} scene="market" />
    </ScreenChrome>
  );
}

/**
 * 현황판 한 줄 (2026-11-24 기획자) — 왼쪽 단: 장터 배지 + 레벨(왼쪽 정렬), 오른쪽 단: 금화 | 보관함(보유 / 최대)(오른쪽 정렬).
 * 장터 Lv1은 보관함이 없다(「Lv 2부터」 — 언어마다 길이가 달라 짧게). 군량 · 자재 · 장수 카드는 그 판(도시 물자 · 용병 시장)이 보여 준다
 */
function MarketStatus({ profile }: { profile: PlayerProfile }): React.JSX.Element {
  const lv = marketLevel(profile);
  return (
    <section className="place-panel mkt-status" data-field="status">
      <span className="mkt-lv" data-field="marketLevel"><BuildingLevel id="market" name={buildingNameText('market')} level={lv} /></span>
      <span className="mkt-cur" data-currency="gold" data-field="gold" data-gold={profile.gold}>
        <img src="market/gold.png" alt={t('market.gold')} title={t('market.gold')} data-tip={t('market.gold')} />
        <b className="v">{profile.gold.toLocaleString('en-US')}</b>
      </span>
      <span className="mkt-cur mkt-stock" data-field="items">
        <GameIcon name="mk-storage" label={t('market.status.items')} />
        <b className="v">{lv < MARKET_ITEM_MIN_LEVEL ? <span className="mkt-merc-cards">{t('market.status.items.none')}</span> : `${marketOwnedCount(profile)}/${marketCapacity(profile)}`}</b>
      </span>
    </section>
  );
}

/**
 * 금화 충전 머리 판 (2026-12-07 기획자) — 왼쪽에 「보유 금화」 글자, 오른쪽에 금빛 붓 획(`ui/era-stroke-b-8.png`) 위 [금화] + 수.
 * 붓 획은 다섯 자리(99,999)가 들어갈 폭을 미리 잡아 둔다 — 금화가 늘어도 판 모양이 안 바뀐다.
 * 옛 「보유 [금화] : N」 줄(판 바깥 왼쪽 아래)을 갈음한다
 */
function GoldStatus({ profile }: { profile: PlayerProfile }): React.JSX.Element {
  return (
    <section className="place-panel mkt-status mkt-gold-status" data-field="goldStatus">
      <span className="mkt-gold-lbl">{t('market.charge.haveGold')}</span>
      <span className="mkt-cur mkt-gold-have" data-currency="gold" data-field="gold" data-gold={profile.gold}>
        <img src="market/gold.png" alt={t('market.gold')} title={t('market.gold')} data-tip={t('market.gold')} />
        <b className="v">{profile.gold.toLocaleString('en-US')}</b>
      </span>
    </section>
  );
}

/**
 * 배너 한 장 (76쪽 오른쪽). 그림은 `market/banner-{id}.jpg`(셋이 같은 화풍, `build_market.py`)이고
 * **없으면 옛 가챠 배너로 물러난다**(assets 방침: 없으면 건너뛴다 — 그림을 안 받은 사람 화면).
 */
function Banner({ id, onClick, lockedUntil }: {
  id: 'merc' | 'items' | 'goods'; onClick: () => void;
  /** 이 장터 레벨부터 열린다 — 있으면 어둡게 · 흐리게 + 자물쇠 + 「장터 Lv2부터」, 눌리지 않는다 */
  lockedUntil?: number | undefined;
}): React.JSX.Element {
  const [src, setSrc] = useState(`market/banner-${id}.jpg`);
  const action = { merc: 'openMerc', items: 'openItems', goods: 'openGoods' }[id];
  const locked = lockedUntil !== undefined;
  return (
    <button className="mkt-banner" data-action={action} data-banner={id} data-locked={locked ? '1' : undefined}
      disabled={locked} onClick={onClick}>
      <span className="mkt-banner-art">
        <img src={src} alt="" onError={() => { if (src !== 'market/gacha-banner.jpg') setSrc('market/gacha-banner.jpg'); }} />
        {/* 이름은 그림 가운데에 (2026-11-24 기획자 — 아래 명패 띠는 걷었다). 평소엔 어둡게 + 이름, 포커스면 본래 밝기 + 이름은 숨는다 */}
        {!locked && <span className="mkt-banner-lbl">{t(`market.shop.${id}`)}</span>}
        {locked && (
          <span className="mkt-banner-lock" data-field="bannerLock">
            <span className="mkt-banner-lbl">{t(`market.shop.${id}`)}</span>
            <GameIcon name="mk-lock" label={t('market.shop.items.locked', { level: lockedUntil })} />
            <span className="mkt-banner-lock-t">{t('market.shop.items.locked', { level: lockedUntil })}</span>
          </span>
        )}
      </span>
    </button>
  );
}

/**
 * 금화 구매 완료 — 공용 축하 화면(`Celebrate`, 2026-11-20 기획자 「구매 완료」 예시): 보물 상자 위에 금화 주머니가 내려찍히고
 * 「[금화] +N」, 아래에 지금 가진 금화. 결제가 붙으면 결제 성공 자리가 이것을 띄운다
 */
interface Bought { gold: number; pack: PackId | null; stipend: boolean; mailed: string[] }

function GoldCelebrate({ bought, have, days, onClose }: { bought: Bought; have: number; days: number; onClose: () => void }): React.JSX.Element {
  const { gold, pack, stipend, mailed } = bought;
  return (
    <Celebrate
      modal="goldDone"
      tier="small"
      className="gold-cel"
      tone="gold"
      title={t('market.gold.done.title')}
      art={<img className="cel-art-img" src="ui/cel-chest.png" alt="" />}
      badge={pack
        // 스타트업 패키지 — 주머니 대신 모셔 온 장수 둘 (2026-12-27)
        ? <span className="gold-cel-duo">{packOfficers(pack).map((o) => <Portrait key={o} officer={o} />)}</span>
        : <img className="gold-cel-bag" src={stipend ? 'market/offer-stipend30.png' : 'ui/cel-goldbag.png'} alt="" />}
      big={(
        <span className="gold-cel-got" data-gold={gold}>
          <GameIcon name="res-gold" label={t('market.gold')} />+{gold.toLocaleString('en-US')}
        </span>
      )}
      bigField="goldGot"
      onClose={onClose}
    >
      {pack && (
        <p className="row gold-cel-who" data-field="packGot" data-pack={pack}>
          {packOfficers(pack).map((o) => <OfferOfficer key={o} id={o} />)}
        </p>
      )}
      {pack && <p className="row gold-cel-perks"><span className="mkt-offer-perk"><GameIcon name="res-materials" label={t('market.goods.materials')} /><b>+{PACK_MATERIALS}</b></span></p>}
      {/* 녹봉 — 무엇이 켜졌는지 말한다: 농지 활성화 n일(미리 샀으면 남은 날까지 더해) · 매일 금화 (2026-12-27 기획자) */}
      {stipend && <p className="row gold-cel-perks" data-field="stipendOn"><StipendPerks days={days} /></p>}
      {mailed.length > 0 && <p className="row" data-field="packMailed">{t('market.offer.mailed', { name: mailed.join(' · ') })}</p>}
      <p className="row dim" data-field="goldHave" data-gold={have}>
        {t('market.charge.have')} <GameIcon name="res-gold" label={t('market.gold')} /> {have.toLocaleString('en-US')}
      </p>
    </Celebrate>
  );
}

/** 한 칸짜리 바닥 판 — [뒤로 가기] */
function BackPanel({ onBack }: { onBack: () => void }): React.JSX.Element {
  return (
    <CmdPanel className="mkt-cmds">
        <button className="btn wide" data-action="backHome" onClick={onBack}>
          <span className="lbl">{t('market.backHome')}</span>
        </button>
    </CmdPanel>
  );
}
