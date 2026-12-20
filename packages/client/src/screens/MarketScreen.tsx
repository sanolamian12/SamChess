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
import { useEffect, useState } from 'react';
import {
  MARKET_ITEM_MIN_LEVEL, marketCapacity, marketLevel, marketOwnedCount, guideCue, pendingGuide,
} from '@samchess/meta';
import type { GuideScreen, PlayerProfile } from '@samchess/meta';
import { Say } from './Steward.tsx';
import { currentSession } from '../meta/auth.ts';
import { PRODUCTS, pickGrades } from '@samchess/meta';
import { OfferCards, PickModal, nameOf } from './market/OfferView.tsx';
import { PageArrow } from './PageArrow.tsx';
import { clearPayReturn, confirmOrder, createOrder, payConfig } from '../meta/pay.ts';
import type { PayReturn } from '../meta/pay.ts';
import { errorText } from '../i18n/reason.ts';
import { offlineSay } from '../meta/storage.ts';
import { Celebrate } from './Celebrate.tsx';
import { BusyVeil } from './BusyVeil.tsx';
import { placeBackdrop } from './backdrop.ts';
import { ScreenChrome } from './ScreenChrome.tsx';
import { t } from '../i18n/index.ts';
import { useLang } from '../i18n/useLang.ts';
import { Layer, LayerContext, useServerCall } from './market/parts.tsx';
import { MercStatus, MercView } from './market/MercView.tsx';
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

export function MarketScreen({ profile, onBack, onChange, payReturn }: {
  profile: PlayerProfile;
  /** 「도시로」 */
  onBack: () => void;
  onChange: (next: PlayerProfile) => void;
  /** 결제창에서 돌아왔다(2026-12-20) — 금화 충전 판으로 열고 그 주문을 확정한다 */
  payReturn?: PayReturn | null;
}): React.JSX.Element {
  useLang();
  const [view, setView] = useState<View>(payReturn ? 'gold' : 'home');
  const { busy, note, setNote, run } = useServerCall(onChange);
  /** 방금 받은 금화 — 「구매 완료」 축하 화면을 띄운다(금화 구매만 — 개별 물품 구매는 가벼운 알림 그대로, 2026-11-20 기획자) */
  const [bought, setBought] = useState<number | null>(null);
  /** 이번 방문에 전투 아이템을 샀다 — 첫 구매면 내관이 보관함으로 이끈다 */
  const [itemBought, setItemBought] = useState(false);
  /** 이번 방문의 모집에서 이미 거느린 장수가 나왔다 — 첫 번이면 내관이 카드의 쓰임새를 말한다 */
  const [dup, setDup] = useState(false);
  const go = (v: View): void => { setNote(null); setView(v); };
  const up = (): void => go(view === 'home' ? 'home' : PARENT[view]);
  /**
   * 장터의 안내 — 홈과 안의 갈래 모두 화면 안의 상태(`view`)라 이 화면이 세운다 (2026-12-16 — 둘러보기가 금화 → 용병 → 물자 → 아이템으로
   * 홈을 오가며 이끈다. 그전에는 홈만 앱이 세웠다). 서버 일 · 축하 화면 중에는 미룬다
   */
  const subGuide = useGuide(
    profile, onChange,
    // 보관함은 판 안의 층(장수 고르기 · 확인)마다 다른 말이라 `ItemStorage`가 직접 세운다 (2026-12-17)
    busy || bought !== null || view === 'storage' ? null : pendingGuide(profile, GUIDE_OF[view], { bought: itemBought, dup }),
    `market-${view}`,
  );
  const cue = view === 'storage' || bought !== null ? null : guideCue(profile, GUIDE_OF[view], { bought: itemBought });
  useCue(cue, cueSelect(profile, cue));

  /** 팝업이 뜰 자리 — 화면(`.scr`) 그 자체(`market/parts.tsx`의 `Layer` 참조) */
  const [layer, setLayer] = useState<HTMLElement | null>(null);
  /**
   * 금화 상품 카드는 **서버가 결제를 받을 때만** 눌린다 (2026-12-20 — 그전에는 개발용 지급이 켜졌을 때만 눌려 그 금화를 지급했다).
   * 개발 서버는 가짜 결제사(`server-api/src/pay/fake.ts`)로 같은 흐름을 지난다
   */
  const [payOpen, setPayOpen] = useState(false);
  useEffect(() => {
    let alive = true;
    void payConfig().then((c) => { if (alive) setPayOpen(c.enabled); });
    return () => { alive = false; };
  }, []);
  /** 결제창으로 가는 중 · 돌아와 확정하는 중 — 가리개를 띄우고 카드를 막는다 */
  const [paying, setPaying] = useState(false);
  /** 금화 충전 판의 쪽 — 0 금화 꾸러미 · 1 녹봉 · 명장 초빙(2026-12-20). 지정권이 남아 있으면 둘째 쪽부터 */
  const [goldPage, setGoldPage] = useState(() => (pickGrades(profile).length > 0 ? 1 : 0));
  /** 지정권으로 장수 고르기 팝업 */
  const [picking, setPicking] = useState(false);
  const buy = (productId: string): void => {
    if (paying || busy) return;
    setPaying(true);
    setNote(null);
    void createOrder(productId).then((o) => {
      // 결제사 결제창으로 — 이 페이지를 떠난다. 돌아오면 앱이 처음부터 뜨고 `payReturn`으로 이 판에 온다
      if (o) { window.location.assign(o.url); return; }
      setNote(offlineSay());
      setPaying(false);
    }, (e: unknown) => { setNote(errorText(e)); setPaying(false); });
  };
  /**
   * 결제창에서 돌아왔다 — 서버에 「내 주문 어떻게 됐나」. 결제사가 아직 확정 전이면(늦게 확정되는 결제 수단 · 웹훅이 먼저 못 옴)
   * 몇 번 더 묻고, 그래도 아직이면 「확인 중」이라고 말한다(웹훅이 뒤에 지급한다). 창을 닫고 온 것은 말하지 않는다(빤한 것)
   */
  useEffect(() => {
    if (!payReturn?.ok) { clearPayReturn(); return; }
    const { orderId } = payReturn;
    clearPayReturn();
    let alive = true;
    setPaying(true);
    void (async () => {
      try {
        for (let i = 0; i < 5 && alive; i++) {
          const r = await confirmOrder(orderId);
          if (!alive) return;
          if (!r) { setNote(offlineSay()); return; }
          if (r.status === 'granted') {
            if (r.profile) onChange(r.profile);
            setBought(r.gold);
            return;
          }
          if (r.status !== 'pending') { setNote(t(r.status === 'failed' ? 'say.pay.failed' : 'say.pay.held')); return; }
          await new Promise((res) => setTimeout(res, 2_000));
        }
        if (alive) setNote(t('say.pay.pending'));
      } catch (e) {
        if (alive) setNote(errorText(e));
      } finally {
        if (alive) setPaying(false);
      }
    })();
    return () => { alive = false; };
  }, []);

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
              {/* 쪽 둘 — 금화 꾸러미 여섯 | 녹봉 · 명장 초빙(2026-12-20). 쪽 넘김은 판 가운데 위아래 꺾쇠(`PageArrow`) */}
              <PageArrow dir="prev" show disabled={goldPage <= 0} onClick={() => setGoldPage(0)} />
              {goldPage === 1 && (
                <OfferCards profile={profile} priceText={priceText} disabled={!payOpen || busy || paying} onBuy={buy}
                  onPick={() => setPicking(true)} />
              )}
              {goldPage === 0 && <div className="mkt-packs">
                {GOLD_SHOP.map((pack, i) => {
                  const { stroke } = pack;
                  return (
                    // 누르면 결제사 결제창으로 간다(2026-12-20) — 돌아와 결제가 확정되면 「구매 완료」 축하 화면(2026-11-20 기획자)
                    <button key={pack.id} type="button" className="mkt-pack" data-pack={i} data-product={pack.id} data-gold={pack.gold}
                      data-currency={pack.price.currency} data-amount={pack.price.amount}
                      data-action="buyGold" disabled={!payOpen || busy || paying}
                      onClick={() => buy(pack.id)}>
                      <img className="mkt-pack-art" src={`market/pack-${pack.art}.png`} alt="" />
                      <span className="mkt-pack-name"><GameIcon name="res-gold" label={t('market.gold')} />{pack.gold}</span>
                      <span className="mkt-pack-price" data-stroke={stroke}>{priceText(pack.price)}</span>
                    </button>
                  );
                })}
              </div>}
              <PageArrow dir="next" show disabled={goldPage >= 1} onClick={() => setGoldPage(1)} />
            </section>
            <BackPanel onBack={up} />
            {picking && (
              <PickModal profile={profile} run={run} onClose={() => setPicking(false)}
                onDone={(officer) => { setPicking(false); setNote(t('say.pick.done', { name: nameOf(officer) })); }} />
            )}
            {/* 화면(`.scr`) 맨 위 층으로 — 판 안에 두면 어둠이 제목 줄까지 못 덮는다 */}
            {bought !== null && <Layer><GoldCelebrate gold={bought} have={profile.gold} onClose={() => {
              setBought(null);
              // 명장 초빙을 받았으면 곧장 장수 고르기로(지정권이 남아 있다)
              if (pickGrades(profile).length > 0) { setGoldPage(1); setPicking(true); }
            }} /></Layer>}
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

      <BusyVeil busy={busy || paying} scene="market" />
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
function GoldCelebrate({ gold, have, onClose }: { gold: number; have: number; onClose: () => void }): React.JSX.Element {
  return (
    <Celebrate
      modal="goldDone"
      tier="small"
      className="gold-cel"
      tone="gold"
      title={t('market.gold.done.title')}
      art={<img className="cel-art-img" src="ui/cel-chest.png" alt="" />}
      badge={<img className="gold-cel-bag" src="ui/cel-goldbag.png" alt="" />}
      big={(
        <span className="gold-cel-got" data-gold={gold}>
          <GameIcon name="res-gold" label={t('market.gold')} />+{gold.toLocaleString('en-US')}
        </span>
      )}
      bigField="goldGot"
      onClose={onClose}
    >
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
