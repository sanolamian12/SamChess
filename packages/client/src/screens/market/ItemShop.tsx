/**
 * 전투 아이템 — 사기 · 보관함 · 지급 (2026-09-24, pptx 82~85쪽 · 2026-11-27 용병 시장 꼴로 다시 짬).
 *
 * ```
 * 머리 판   [금화] n                 [보관함 n/최대]   ← `ItemsStatus` — 보관함 칸이 곧 단추(옛 바닥 [보관함])
 * 목록     종이 카드 다섯 장씩 쪽     그림 | 이름 · 타입 / 효과 | 가격 띠 · 재고 · 보유
 *   → 카드를 누르면 곧장 「구매할까요?」 [구매 (🪙 × n)] → 구매 완료(그림 격자)
 * 바닥     [뒤로 가기]
 * 보관함               (6줄씩 쪽)       한 개에 한 줄: 이름 · 타입 · 구매일 · 지급 · 명령
 *   → [장수 선택] → 장수 고르기(대장간 지급과 같은 팝업) → (이미 들고 있으면) 되묻기
 *   → [아이템 회수] → 확인 → 보관함으로
 * ```
 *
 * **체크 · 장바구니 · [결제하기]는 걷었다**(2026-11-27 기획자) — 한 번에 한 개를 산다. 못 사는 카드(매진 · 금화 ·
 * 보관함 가득)는 잿빛이고, 눌러도 판이 안 뜨고 내관이 까닭을 말한다(도시 물자와 같은 몸짓). 판정은 규칙(`canBuyMarketBasket`)이다.
 *
 * **사는 것은 한 요청이다**(`POST /market/items`) — 장바구니가 한 칸일 뿐 길은 같다.
 *
 * ────────────────────────────────────────────────────────────────
 * 진열대는 장터 품목 + 대장간이 연구한 병기다 — 되묻는 이유
 * ────────────────────────────────────────────────────────────────
 *
 * 진열대는 `shelfOf()`(장터 레벨이 여는 품목 + 연구하고 축하까지 본 병기, 2026-11-28). 사고 나면 둘 다 보관함의 1회용 낱개다.
 * 장수 한 명은 하나만 든다(GDD §6.5). 이미 다른 것을 든 장수에게 주면 든 것은 보관함으로 돌아간다 — 조용히
 * 바꾸면 「어디 갔지」가 남으므로 한 번 묻는다. `marketCarry`는 클라이언트 소유라 로컬로 바꾸고 `PUT`으로 올린다.
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ITEMS, itemById } from '@samchess/data';
import type { ItemData } from '@samchess/data';
import type { OfficerId } from '@samchess/rules';
import {
  canBuyMarketBasket, canCarryItem, carryItem, cityWorks, firstForged, guideCue, guideQuest, itemLesson,
  marketCapacity, marketOwnedCount, marketUnits, officerDuty, pendingGuide, researchedWeapons, seasonShelf, shelfOf, uncarryItem,
} from '@samchess/meta';
import type { MarketBasket, MarketUnit, PlayerProfile } from '@samchess/meta';
import { Say } from '../Steward.tsx';
import { guidesEnabled } from '../guideScript.ts';
import { buyMarketItemsOnServer } from '../../meta/city.ts';
import { t } from '../../i18n/index.ts';
import { reasonText } from '../../i18n/reason.ts';
import { pickOfficerNameById } from '../../i18n/story.ts';
import { isForged, itemImage, itemMedal, itemName, itemText } from '../itemText.ts';
import { OfficerPickModal } from '../OfficerListScreen.tsx';
import { OfficerArt } from '../OfficerArt.tsx';
import { PageArrow } from '../PageArrow.tsx';
import { SortHead, useColumnSort } from '../SortHead.tsx';
import { useAllLangLayout } from '../useAllLangLayout.ts';
import { ConfirmModal, GoldCost, Layer } from './parts.tsx';
import { Celebrate } from '../Celebrate.tsx';
import { BlinkGlow, equipBlink, itemBlink } from '../BlinkGlow.tsx';
import type { ServerCall } from './parts.tsx';
import { GameIcon } from '../GameIcon.tsx';
import { useCue, useGuide } from '../useGuide.tsx';

/** 한 쪽에 세 품목 (2026-11-27 기획자 — 도시 물자의 긴 칸 꼴) */
const PAGE = 3;

/**
 * 아이템 그림 — 검은 원 + 둥근 금테(CSS) 안에. **병기는 원을 꽉 채운 그림**(`blacksmith/fill-{id}.png`, 2026-12-14 기획자 —
 * 원본은 여백째라 작게 보였다). 섬광은 원 **밖으로** 퍼지고 글자 뒤에 깔린다(`.mkt-item-glow`). 제조실 판도 이 칸을 쓴다
 */
export function ItemArt({ item }: { item: ItemData }): React.JSX.Element {
  const forged = isForged(item);
  return (
    <span className="c-art" data-fill={forged ? true : undefined}>
      {/* 섬광 — 최고 레벨 금 · 그 아래 자주 · 나머지 흰 별빛 (2026-10-23). 병기는 대장간의 섬광 */}
      <BlinkGlow tone={forged ? equipBlink(item.unlockLevel) : itemBlink(item.unlockLevel)} className="mkt-item-glow" />
      <img src={forged ? `blacksmith/fill-${item.id}.png` : itemImage(item)} alt="" />
    </span>
  );
}

/**
 * [구매] 단추의 글자 — 「구매 (🪙 × 4)」 (2026-09-24 지정). 괄호·어순은 언어마다 문구 표가
 * 정하고(`market.order.buyFor`의 `{cost}`), 그 자리에 금화 닢 그림을 끼운다
 */
function BuyLabel({ gold, yes }: {
  gold: number;
  /** 「예 (🪙 × 4)」 — 물음(「구매하시겠습니까?」)에 답하는 단추 (2026-11-28 기획자, 전투 아이템) */
  yes?: boolean;
}): React.JSX.Element {
  const [before, after = ''] = t(yes ? 'market.order.yesFor' : 'market.order.buyFor', { cost: '\u0000' }).split('\u0000');
  return <span className="mkt-buy-lbl">{before}<GoldCost gold={gold} times />{after}</span>;
}

/**
 * 머리 판 — 금화 · 보관함(보유/최대) (2026-11-27 기획자 — 용병 시장 · 도시 물자 머리 판과 같은 자리 · 같은 높이).
 * 보관함은 그림을 크게, 글자 없이 수만. **가득이면 붉은 글자**(`data-full`). 보관함으로 가는 단추는 목록 판 밑에 따로 있다.
 * `MarketScreen`이 `.place-body` 밖에 그린다
 */
export function ItemsStatus({ profile }: { profile: PlayerProfile }): React.JSX.Element {
  const owned = marketOwnedCount(profile);
  const cap = marketCapacity(profile);
  return (
    <section className="place-panel mkt-status mkt-merc-status mkt-items-status" data-field="itemsStatus">
      <span className="mkt-cur" data-currency="gold" data-field="gold" data-gold={profile.gold}>
        <img src="market/gold.png" alt={t('market.gold')} title={t('market.gold')} data-tip={t('market.gold')} />
        <b className="v">{profile.gold.toLocaleString('en-US')}</b>
      </span>
      <span className="mkt-cur mkt-store-now" data-field="items" data-owned={owned} data-cap={cap} data-full={owned >= cap ? '1' : '0'}>
        <GameIcon name="mk-storage" label={t('market.items.storage')} />
        <b className="v">{owned}/{cap}</b>
      </span>
    </section>
  );
}

/**
 * 보관함 머리 판 한 줄 (2026-11-28 기획자) — 왼쪽 보관함 그림 + 보유/정원(가득이면 붉은 글자), 오른쪽 정렬로 「지급 n / 보유」.
 * 전투 아이템 머리 판과 같은 자리 · 같은 높이. `MarketScreen`이 `.place-body` 밖에 그린다
 */
export function StorageStatus({ profile }: { profile: PlayerProfile }): React.JSX.Element {
  const units = marketUnits(profile);
  const owned = units.length;
  const cap = marketCapacity(profile);
  const given = units.filter((u) => u.holder).length;
  return (
    <section className="place-panel mkt-status mkt-merc-status mkt-items-status mkt-store-status" data-field="storageStatus">
      <span className="mkt-cur mkt-store-now" data-field="items" data-owned={owned} data-cap={cap} data-full={owned >= cap ? '1' : '0'}>
        <GameIcon name="mk-storage" label={t('market.items.storage')} />
        <b className="v">{owned}/{cap}</b>
      </span>
      <span className="mkt-store-count" data-field="given" data-given={given} data-owned={owned}>
        {t('market.storage.giveBtn')} <b>{given}</b> / <b>{owned}</b>
      </span>
    </section>
  );
}

/**
 * 가격 띠의 붓 획 색 — 값의 층마다(2 · 4 · 8 · 16냥 → 옥색 · 쪽빛 · 짙은 자주 · 금). 타입(사용/지속)으로는 가르지 않는다
 * (2026-11-27 기획자 — 타입 구분을 걷었다). 용병 시장과 같은 그림(`.mkt-pack-price[data-stroke]`)
 */
const strokeOf = (gold: number): number => (gold >= 16 ? 8 : gold >= 8 ? 6 : gold >= 4 ? 7 : 5);

/** 시즌 띠지 — 네 계절(a) · 별(c). 기획자가 견줘 보는 동안 주소의 `?ribbon=c`로 바꿔 본다 */
const RIBBON = new URLSearchParams(location.search).get('ribbon') === 'c' ? 'c' : 'a';

/**
 * 아이템 카드 한 장 — 도시 물자의 긴 칸(연구 초기화 · 초심의 서)과 같은 종이. 그림은 왼쪽 두 줄 높이, 첫 줄은 이름과 가격 띠가
 * 나란히, 그 밑 효과는 그림 오른쪽 종이 폭 전부를 쓴다 (2026-11-27 기획자 — 가격 띠가 오른쪽 칸을 따로 먹던 것을 걷었다)
 */
export function ItemCard({ item, locked, busy, onClick, measure, price }: {
  item: ItemData; locked: boolean; busy: boolean; onClick?: () => void;
  /** 금화가 아닌 값 — 중원 군막은 전공으로 판다(`CampScreen`) */
  price?: React.ReactNode;
  /** 다국어 높이를 재는 숨은 사본 — 누를 수 없고 검사 · 안내가 고르지 않게 `data-action`을 안 단다 */
  measure?: boolean;
}): React.JSX.Element {
  return (
    <button
      type="button"
      className="mkt-pack mkt-item-card"
      data-action={measure ? undefined : 'buyItem'}
      data-item={measure ? undefined : item.id}
      data-locked={locked ? true : undefined}
      data-season={item.source === 'season' ? '' : undefined}
      disabled={busy || measure}
      tabIndex={measure ? -1 : undefined}
      onClick={onClick}
    >
      {item.source === 'season' && <img className="mkt-season-tag" src={`season/ui/season-ribbon-${RIBBON}.png`} alt="" />}
      <ItemArt item={item} />
      <span className="mkt-item-nm">{itemName(item)}</span>
      <span className="mkt-pack-price" data-stroke={strokeOf(item.gold)} data-field="price">{price ?? <GoldCost gold={item.gold} times />}</span>
      <span className="mkt-item-fx">{itemText(item)}</span>
    </button>
  );
}

export function ItemShop({ profile, busy, run, onStorage, onBought, onBack }: {
  profile: PlayerProfile;
  busy: boolean;
  run: ServerCall;
  onStorage: () => void;
  /** 하나 샀다 — 첫 구매의 안내(`market.bought`)가 기다린다 */
  onBought: () => void;
  onBack: () => void;
}): React.JSX.Element {
  // 첫 제조한 병기를 사 보라고 이끄는 동안은 그 병기가 있는 쪽부터 (2026-12-17 기획자)
  const [page, setPage] = useState(() => (guidesEnabled() && guideQuest(profile) === 'craft'
    ? Math.max(0, Math.floor(shelfOf(profile, Date.now()).findIndex((i) => i.id === firstForged(profile)) / PAGE)) : 0));
  /** 누른 카드 — 곧장 「구매할까요?」 판이 뜬다(2026-11-27 기획자 — 체크 · [결제하기]를 걷었다) */
  const [asking, setAsking] = useState<ItemData | null>(null);
  /** 막힌 카드를 눌렀을 때 내관이 하는 말 — 누를 때마다 다시 선다(용병 시장 · 도시 물자와 같은 몸짓) */
  const [why, setWhy] = useState<{ text: string; code: string } | null>(null);
  /** 막 산 아이템 — 금화 분수 → 금테 메달 무대(`ItemBoughtDone`, 2026-11-27 기획자) */
  const [bought, setBought] = useState<ItemData | null>(null);
  const now = Date.now();
  // 시즌 아이템은 늘 마지막 쪽 — 앞 쪽이 덜 차도 섞지 않는다 (2026-12-26, 수익 모델 ⑥)
  const shelf = shelfOf(profile, now);
  const season = seasonShelf(profile, now);
  const items = [...shelf, ...season];
  const pages = [shelf, season].flatMap((list) => Array.from({ length: Math.ceil(list.length / PAGE) }, (_, i) => list.slice(i * PAGE, (i + 1) * PAGE)));
  const pageCount = Math.max(1, pages.length);
  const cur = Math.min(page, pageCount - 1);
  const rows = pages[cur] ?? [];
  /*
   * 판 크기는 언어 · 쪽과 무관하게 하나 (2026-11-27 기획자). 판 안에 **팔 수 있는 아이템 전부의 숨은 사본**을 두고, 열 언어로 그려 보며
   * 그 가운데 가장 높은 카드를 `--row-h`로 건다(`useAllLangLayout`). 보이는 카드 셋은 그 높이로 서고, 카드 자리(`.mkt-item-cards`)는
   * 늘 세 칸 높이라 마지막 쪽이 덜 차도 판이 안 준다. 사본은 판의 흐름 밖(절대 위치)이라 판 높이에 안 든다
   */
  const listRef = useRef<HTMLElement>(null);
  /** [보관함으로]의 붓 획 폭도 열 언어 가운데 가장 긴 글에 맞춘다(`--row-w`) */
  const storeRef = useRef<HTMLDivElement>(null);
  useAllLangLayout([
    { box: listRef, rows: ':scope .mkt-item-measure > .mkt-item-card', panel: false },
    { box: storeRef, rows: ':scope > .mkt-to-storage', panel: false, width: true },
  ], items.map((i) => i.id).join());
  /** 보관함이 비면 [보관함으로]를 막는다 (2026-11-27 기획자) */
  const storeEmpty = marketOwnedCount(profile) === 0;

  /** 한 개짜리 주문 — 사는 길은 그대로 한 요청(`POST /market/items`)이고 장바구니가 한 칸일 뿐이다 */
  const one = (item: ItemData): MarketBasket => ({ [item.id]: 1 });

  const ask = (item: ItemData): void => {
    if (busy) return;
    const can = canBuyMarketBasket(profile, one(item), now);
    if (!can.ok) { setWhy({ text: reasonText(can), code: can.code ?? 'refused' }); return; }
    setWhy(null);
    setAsking(item);
  };

  const pay = (item: ItemData): void => {
    const order = one(item);
    run(() => buyMarketItemsOnServer(order), () => {
      setAsking(null);
      setBought(item);
      onBought();
    });
  };
  const askCan = asking ? canBuyMarketBasket(profile, one(asking), now) : null;

  return (
    <>
      <section ref={listRef} className="place-panel mkt-list mkt-charge mkt-merc-shop mkt-items" data-field="itemShop">
        {items.length === 0 ? (
          <p className="hint" data-field="itemsLocked">{t('market.items.locked')}</p>
        ) : (
          <>
            {/* 쪽 넘김 — 판 가운데 위(이전) · 아래(다음)에 크게, 쪽 번호는 없다 (2026-11-27 기획자). 그림은 내 차례 표의 겹 갈매기
                (`ui/turn/chevron.png`, 아래를 향한 그림) — 위 것은 뒤집는다. 갈 수 있는 쪽 화살은 위아래로 살짝 오르내리고,
                끝 쪽에서는 흐려지고 안 눌린다(자리는 남아 판이 안 흔들린다). 쪽이 하나면 둘 다 안 그린다 */}
            <PageArrow dir="prev" show={pageCount > 1} disabled={cur <= 0} onClick={() => setPage(cur - 1)} />
            <div className="mkt-item-cards" data-page={cur}>
              {rows.map((item) => (
                <ItemCard key={item.id} item={item} busy={busy}
                  locked={!canBuyMarketBasket(profile, one(item), now).ok} onClick={() => ask(item)} />
              ))}
            </div>
            <PageArrow dir="next" show={pageCount > 1} disabled={cur >= pageCount - 1} onClick={() => setPage(cur + 1)} />
            <div className="mkt-item-measure" aria-hidden="true">
              {items.map((item) => <ItemCard key={item.id} item={item} busy={busy} locked={false} measure />)}
            </div>
          </>
        )}
      </section>
      {/* 보관함으로 — 목록 판 바로 밑 왼쪽, 쪽빛 붓 획 위에 보관함 그림(좌우로 까딱) + 「보관함으로」 (2026-11-27 기획자).
          보관함이 비면 막는다 */}
      <div ref={storeRef} className="mkt-to-storage-row">
        <button type="button" className="mkt-to-storage" data-action="openStorage" disabled={storeEmpty}
          data-empty={storeEmpty ? '1' : undefined} onClick={onStorage}>
          <GameIcon name="mk-storage" label={t('market.items.storage')} />
          <span className="mkt-to-storage-t">{t('market.items.toStorage')}</span>
        </button>
      </div>
      {/* 휴면 도시 — 만든 병기가 진열대에서 내려간 까닭을 들어온 순간 말한다 (2026-12-28) */}
      <Say text={!cityWorks(profile, now) && researchedWeapons(profile).size > 0 ? t('reason.market.asleep') : null} level={profile.cityLevel} name="forgeAsleep" />
      <Say text={why?.text ?? null} level={profile.cityLevel} name="itemsWhy" code={why?.code} repeat />

      <section className="place-panel cmd-panel mkt-cmds">
        <div className="frg-buttons">
          <button className="btn wide" data-action="backHome" onClick={onBack}>
            <span className="lbl">{t('market.backHome')}</span>
          </button>
        </div>
      </section>

      {/* 「구매할까요?」 — 그림 · 이름 · 효과, 값은 [구매 (🪙 × n)] 단추 안에 (도시 물자의 확인 판과 같은 짜임) */}
      {asking && (
        <ConfirmModal
          title={itemName(asking)}
          field="itemAsk"
          className="mkt-item-ask"
          okLabel={<BuyLabel gold={asking.gold} yes />}
          disabled={busy || !askCan?.ok}
          onConfirm={() => pay(asking)}
          onClose={() => setAsking(null)}
        >
          <span className="mkt-item-ask-art"><ItemArt item={asking} /></span>
          {/* 효과 글은 뺐다 — 그림 바로 밑에서 묻는다 (2026-11-28 기획자, 카드가 이미 효과를 보여 준다) */}
          <p className="mkt-confirm-ask mkt-item-ask-q" data-field="itemAskWhat">{t('market.items.askBuy')}</p>
          <Say text={askCan && !askCan.ok ? reasonText(askCan) : null} level={profile.cityLevel} name="itemAskWhy" />
        </ConfirmModal>
      )}

      {/* 「아이템 구매 완료」 — key: 같은 아이템을 거듭 사도 다시 처음부터 */}
      {bought && <Layer><ItemBoughtDone key={`${bought.id}-${profile.gold}`} item={bought} onClose={() => setBought(null)} /></Layer>}
    </>
  );
}

/**
 * 아이템 구매 완료 (2026-11-27 기획자) — 공용 축하 화면(`Celebrate`)의 금화 분수 도입부(`coins`, 1.8초): 화면이 어두워지고 바닥에서 금화가
 * 「짤그랑」 하며 약한 분수처럼 터져 오른다 → 대장간 제작 완료처럼 무대가 열린다. 뒤는 물자 상자(`ui/cel-stock.png` ← 장터 [재고] 아이콘,
 * 모루와 같은 자리), 앞에 산 아이템의 **금테 메달**(`market-items/medal-{id}.png` ← `build_market_items.py`)이 튀어나오고, 붓 획 한 줄에
 * 작은 메달 + 이름(획의 색은 해금 레벨). 단추 없이 아무 데나 누르면 닫힌다 — 보관함은 판 밑 [보관함으로]가 맡는다.
 * 검사가 거는 이름 — `data-modal="bought"` · 줄 `data-field="doneItem"` · 누름 칸 `data-action="boughtClose"`.
 */
export function ItemBoughtDone({ item, onClose, coins = true }: { item: ItemData; onClose: () => void; /** 금화 분수 — 군막은 전공이라 없다 */ coins?: boolean }): React.JSX.Element {
  return (
    <Celebrate modal="bought" {...(coins ? { intro: 'coins' as const } : {})} tier="small" className="itm-done" title={t('market.bought.title')}
      art={<img className="cel-art-img" src="ui/cel-stock.png" alt="" />}
      badge={isForged(item)   // 병기는 장터 · 제조실과 같은 칸(검은 원 + 금테 + 섬광) — 시장 아이템의 금테 메달 파일은 병기에 없다
        ? <span className="itm-cel-medal itm-cel-weapon"><ItemArt item={item} /></span>
        : <img className="itm-cel-medal" src={itemMedal(item)} alt="" />}
      tone={itemBlink(item.unlockLevel)} okAction="boughtClose" onClose={onClose}>
      <p className="lvd-row itm-done-row" data-field="doneItem" data-item={item.id} data-level={item.unlockLevel}>
        {isForged(item)
          ? <span className="frg-done-medal"><ItemArt item={item} /></span>
          : <img className="itm-done-medal" src={itemMedal(item)} alt="" />}
        <b>{itemName(item)}</b>
      </p>
      <p className="row dim">{t('market.bought.hint')}</p>
    </Celebrate>
  );
}

/** 보관함 카드 판 — 한 줄에 셋, 넷째 줄까지 · 화면이 낮아 안 들면 셋째 줄까지 (2026-11-28 기획자) */
export const STORAGE_COLS = 3;
/** 줄 수 — 넷부터 그려 보고 바닥 명령 판이 밀리면 한 줄씩 덜어 둘까지 */
const STORAGE_MAX_ROWS = 4;
const STORAGE_MIN_ROWS = 2;

/**
 * 보관함 판의 줄 수 — 넷으로 그려 보고 바닥 명령 판이 몸통 밖으로 밀리면 셋. 화면 크기가 바뀌면 넷부터 다시 본다.
 * 판을 품은 몸통(`.place-body`)은 `flex: 1`이라 남은 높이가 곧 쓸 수 있는 높이다.
 * 카드 높이는 열 언어를 재고 나서야 정해지므로(`useAllLangLayout`이 `--nm-h` · `--who-h`를 건다) 판 크기가 바뀔 때마다 다시 본다.
 * **언어와 무관하다** — 카드가 열 언어 가운데 가장 큰 것에 맞춰 서므로 줄 수는 화면 크기만 따른다
 */
export function useStorageRows(box: React.RefObject<HTMLElement | null>): number {
  const [rows, setRows] = useState(STORAGE_MAX_ROWS);
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  useEffect(() => {
    const onResize = (): void => setRows(STORAGE_MAX_ROWS);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  useLayoutEffect(() => {
    const panel = box.current;
    if (!panel) return;
    const check = (): void => {
      if (rowsRef.current <= STORAGE_MIN_ROWS) return;
      const body = panel.closest('.place-body');
      const cmd = body?.querySelector(':scope > .cmd-panel');
      if (!body || !cmd) return;
      if (cmd.getBoundingClientRect().bottom > body.getBoundingClientRect().bottom + 1) setRows(rowsRef.current - 1);
    };
    check();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(check);
    ro.observe(panel);
    return () => ro.disconnect();
  }, [rows, box]);
  return rows;
}

/** 정렬 기준 넷 (2026-11-28 기획자) — 초록이 자연스러운 순서: 구매일은 최근 것이 위, 이름은 가나다(알파벳)순, 값은 비싼 것이 위, 지급은 지급된 것이 위 */
export type StoreCol = 'bought' | 'name' | 'price' | 'given';

export function sortUnits<U extends MarketUnit>(units: readonly U[], key: StoreCol, flip: boolean): U[] {
  const name = (u: MarketUnit): string => itemName(itemById.get(u.item)!);
  const primary = (a: MarketUnit, b: MarketUnit): number => {
    switch (key) {
      case 'bought': return (b.boughtAt ?? 0) - (a.boughtAt ?? 0);
      case 'name': return name(a).localeCompare(name(b));
      case 'price': return itemById.get(b.item)!.gold - itemById.get(a.item)!.gold;
      case 'given': return (b.holder ? 1 : 0) - (a.holder ? 1 : 0);
    }
  };
  // 같으면 이름순 → 최근 것 (뒤집어도 그대로 — 뒤집는 것은 고른 기준뿐이다)
  return [...units].sort((a, b) => (flip ? -primary(a, b) : primary(a, b))
    || name(a).localeCompare(name(b)) || (b.boughtAt ?? 0) - (a.boughtAt ?? 0));
}

/** 보관함의 그림 한 칸 — 둥근 금테 그림, 지급한 것은 오른쪽 아래에 그 장수의 얼굴 배지. 장수 상세의 「아이템 설정」(`HeldPicker`)도 이것을 쓴다 */
export function StoreArt({ item, holder }: { item: ItemData; holder: OfficerId | null }): React.JSX.Element {
  return (
    <span className="mkt-store-art">
      <ItemArt item={item} />
      {holder && (
        <span className="mkt-store-face" data-field="holder" data-holder={holder}>
          <OfficerArt officer={holder} primary="portrait" className="mkt-store-face-img" />
        </span>
      )}
    </span>
  );
}

/** [아이템 회수] 확인 — 보관함과 장수 상세의 「아이템 설정」이 함께 쓴다 */
export function RevokeModal({ officer, item, onConfirm, onClose }: {
  officer: OfficerId; item: ItemData | undefined; onConfirm: () => void; onClose: () => void;
}): React.JSX.Element {
  return (
    <ConfirmModal title={t('market.storage.revokeTitle')} field="revokeItem" allLang={`${officer}<${item?.id ?? ''}`}
      onConfirm={onConfirm} onClose={onClose}>
      <p className="mkt-confirm-lead">
        {t('market.storage.revokeAsk', { officer: pickOfficerNameById(officer, officer), item: item ? itemName(item) : '' })}
      </p>
    </ConfirmModal>
  );
}

/**
 * 보관함 카드 한 장 — 둥근 금테 그림 · 이름. 지급한 것은 그림 오른쪽 아래에 그 장수의 얼굴 배지(타일 초상, 장수 카드와 같은 그림)가
 * 붙는다 — 「미지급」 붓 획 띠는 걷었다(2026-11-28 기획자 — 배지가 누가 쓰는지 말한다). 이름 칸의 높이는 열 언어 · 모든 아이템
 * 가운데 가장 큰 것(`--nm-h`)이라 어느 언어 · 어느 아이템이든 카드가 같은 크기다
 */
export function StoreCard({ item, holder, boughtAt, measure, onClick }: {
  item: ItemData; holder: OfficerId | null;
  /** 낱개의 구매 시각 — 검사가 「누른 카드에 배지가 붙었나」를 본다(`data-bought`) */
  boughtAt?: number | undefined;
  /** 높이를 재는 숨은 사본 — 누를 수 없고 검사 · 안내가 고르지 않게 `data-*`를 안 단다 */
  measure?: boolean;
  onClick?: () => void;
}): React.JSX.Element {
  return (
    <button
      type="button"
      className="mkt-pack mkt-store-card"
      data-slot={measure ? undefined : 'item'}
      data-item={measure ? undefined : item.id}
      data-bought={measure ? undefined : boughtAt}
      data-assigned={measure ? undefined : holder ? '1' : '0'}
      data-holder={measure ? undefined : holder ?? undefined}
      data-action={measure ? undefined : holder ? 'revokeItem' : 'giveItem'}
      title={holder ? pickOfficerNameById(holder, holder) : undefined}
      disabled={measure}
      tabIndex={measure ? -1 : undefined}
      onClick={onClick}
    >
      <StoreArt item={item} holder={holder} />
      <span className="mkt-store-nm">{itemName(item)}</span>
    </button>
  );
}

/**
 * 보관함 (84쪽) — **한 개에 한 줄**이다 (2026-09-24 기획자 지정, 대장간 지급 관리와 같은 꼴).
 *
 * 예전엔 품목마다 한 줄에 「보유 · 지급」 수를 적고 체크한 뒤 아래 [아이템 지급]을 눌렀는데,
 * 그 틀에서는 **한 번 준 것을 되돌릴 길이 없었다** — 줄이 「품목」이라 「누구에게 간 그
 * 하나」를 가리킬 수 없어서다. 이제 줄이 낱개라 줄마다 구매일과 지급(장수 이름 또는
 * 「미지급」)이 있고, 명령 칸이 **[장수 선택]**(미지급) · **[아이템 회수]**(지급)로 갈린다.
 * 다른 장수에게 옮기려면 회수한 뒤 다시 준다 — 대장간과 같은 두 걸음이다.
 *
 * 줄을 펴는 것은 규칙(`marketUnits()`)이다 — 같은 품목의 낱개는 서로 구별되지 않아
 * 「어느 줄이 지급된 것인가」를 화면이 지으면 소모될 때 빠지는 구매일과 어긋난다.
 */
export function ItemStorage({ profile, onChange, onBack }: {
  profile: PlayerProfile;
  onChange: (next: PlayerProfile) => void;
  onBack: () => void;
}): React.JSX.Element {
  const [page, setPage] = useState(0);
  /** 지금 장수를 고르는 중인 품목 — [장수 선택]을 누른 줄의 것 */
  const [picked, setPicked] = useState<string | null>(null);
  /** 누른 카드(낱개)의 구매 시각 — 지급할 때 꼬리표로 적는다(없으면 날짜 모르는 옛 낱개) */
  const [pickedAt, setPickedAt] = useState<number | null>(null);
  /** 고른 장수 — 「OO에게 지급합니다」를 묻는 중. 장수 고르기 판은 그 밑에 그대로 남는다([뒤로 가기]면 다시 고른다) */
  const [giveTo, setGiveTo] = useState<OfficerId | null>(null);
  /** [아이템 회수] 확인 중인 장수 */
  const [revoking, setRevoking] = useState<OfficerId | null>(null);
  const [note, setNote] = useState<string | null>(null);

  /** 정렬 — 장수 일람과 같은 머리(`SortHead`): 한 번 누르면 초록(자연스러운 순서), 또 누르면 주홍(반대) */
  const sort = useColumnSort<StoreCol>('bought');
  const units = sortUnits(marketUnits(profile), sort.key, sort.flip);
  /** 칸 수 — 보관함 정원(산 것이 정원을 넘었으면 그만큼) */
  const slotCount = Math.max(marketCapacity(profile), units.length);
  const listRef = useRef<HTMLElement>(null);
  const gridRows = useStorageRows(listRef);
  const perPage = STORAGE_COLS * gridRows;
  const pageCount = Math.max(1, Math.ceil(slotCount / perPage));
  // 기준을 바꾸면 첫 쪽부터
  useEffect(() => { setPage(0); }, [sort.key, sort.flip]);
  const shown = Math.min(page, pageCount - 1);
  /** 이 쪽의 칸 — 산 것은 낱개, 모자라면 `null`(빈 공간). 마지막 쪽도 칸을 다 채운다 — 칸 높이가 하나라 판 크기가 늘 같다 */
  const slots = Array.from({ length: perPage }, (_, i) => units[shown * perPage + i] ?? null);
  /*
   * 카드 크기는 열 언어 · 모든 아이템 가운데 가장 큰 것 하나 (2026-11-28 기획자). 판 안에 숨은 사본을 두고
   * 이름 칸의 높이를 재 `--nm-h`로 건다 — 칸 높이는 CSS가 그것과 그림 · 여백을 더해 정한다
   */
  const measureItems = ITEMS;
  useAllLangLayout([
    { box: listRef, rows: ':scope > .mkt-store-measure .mkt-store-nm', panel: false, rowVar: '--nm-h' },
  ], String(measureItems.length));
  const pickedItem = picked ? itemById.get(picked) : undefined;

  /*
   * 첫 전투 아이템의 길 (2026-12-17 기획자) — 아이템을 누르고 → 장수를 고르고 → 얼굴이 붙은 것을 보고 → 다시 눌러 거둔다. 층마다 말이 다르고,
   * 확인 판에서는 말없이 [확인]만 초록으로
   */
  const lesson = itemLesson(profile);
  const asking = giveTo !== null || revoking !== null;
  const layer = asking ? 'ask' : picked ? 'storagePick' : 'marketStorage';
  const guide = useGuide(profile, onChange, layer === 'ask' ? null : pendingGuide(profile, layer), `storage-${layer}`);
  useCue(layer === 'ask' ? (lesson ? 'askOk' : null) : guideCue(profile, layer));

  /** 실제로 준다 — 들고 있던 것은 갈아 끼우면 저절로 보관함으로 */
  const give = (officer: OfficerId): void => {
    if (!picked) return;
    const can = canCarryItem(profile, officer, picked);
    if (!can.ok) { setNote(reasonText(can)); setPicked(null); setGiveTo(null); return; }
    // 누른 카드의 구매 시각을 꼬리표로 — 같은 아이템이 여럿이어도 그 카드에 배지가 붙는다(`marketCarryAt`)
    onChange(carryItem(profile, officer, picked, pickedAt ?? undefined));
    // 배우는 동안은 안내가 같은 것을 더 자세히 말한다
    if (!lesson) setNote(t('market.storage.given', { officer: pickOfficerNameById(officer, officer), item: itemName(pickedItem!) }));
    setGiveTo(null);
    setPicked(null);
  };

  /** 그 장수가 이미 다른 아이템을 들고 있으면 — 지급하면 그것은 보관함으로 돌아간다(확인 판이 한 줄 더 말한다) */
  const swapWhat = giveTo ? (() => {
    const item = profile.marketCarry?.[giveTo];
    if (!item || item === picked) return '';
    const itemData = itemById.get(item);
    return itemData ? itemName(itemData) : '';
  })() : '';

  const revokingItem = revoking ? itemById.get(profile.marketCarry?.[revoking] ?? '') : undefined;

  return (
    <>
      {/* 본문 판 — 첫 줄은 정렬(「정렬」 글자가 판 폭의 1/3, 기준 아이콘 넷이 남은 2/3을 똑같이). 그 밑은 한 줄에 셋, 넷째 줄까지(좁으면 한 줄씩 덜어 둘째 줄까지).
          보관함 정원만큼 칸이 있고 산 것은 카드, 나머지는 「빈 공간」. 쪽 넘김은 전투 아이템과 같은 꺾쇠(판 가운데 위 · 아래) */}
      <section ref={listRef} className="place-panel mkt-list mkt-store" data-field="storage" data-rows={gridRows}>
        <PageArrow dir="prev" show={pageCount > 1} disabled={shown <= 0} onClick={() => setPage(shown - 1)} />
        <div className="mkt-store-sort" data-field="storageSort">
          <span className="mkt-store-sort-t">{t('officers.sort')}</span>
          <SortHead col="bought" sort={sort} label={t('market.storage.col.bought')}><GameIcon name="mk-checkout" label={t('market.storage.col.bought')} /></SortHead>
          <SortHead col="name" sort={sort} label={t('officers.sort.name')}><GameIcon name="cel-scroll" label={t('officers.sort.name')} /></SortHead>
          <SortHead col="price" sort={sort} label={t('market.storage.sort.price')}><GameIcon name="debate-2" label={t('market.storage.sort.price')} /></SortHead>
          <SortHead col="given" sort={sort} label={t('market.storage.sort.given')}><GameIcon name="equip-give" label={t('market.storage.sort.given')} /></SortHead>
        </div>
        <div className="mkt-store-grid" data-page={shown}>
          {slots.map((u, i) => {
            const at = shown * perPage + i;
            // 정원 밖의 칸은 아무것도 안 그린다 — 「빈 공간」은 보관함 자리 수만큼만. 칸 자리는 남겨 판 크기는 그대로 (2026-11-28 기획자)
            if (at >= slotCount) return <div className="mkt-store-void" key={`void#${at}`} aria-hidden="true" />;
            if (!u) {
              return (
                <div className="mkt-store-slot" key={`empty#${at}`} data-slot="empty">
                  <span className="mkt-store-empty">{t('market.storage.slotEmpty')}</span>
                </div>
              );
            }
            return (
              <StoreCard key={`${u.item}#${at}`} item={itemById.get(u.item)!} holder={u.holder} boughtAt={u.boughtAt}
                onClick={() => { setNote(null); if (u.holder) setRevoking(u.holder); else { setPicked(u.item); setPickedAt(u.boughtAt ?? null); } }} />
            );
          })}
        </div>
        <PageArrow dir="next" show={pageCount > 1} disabled={shown >= pageCount - 1} onClick={() => setPage(shown + 1)} />
        {/* 높이를 재는 숨은 사본 — 판의 흐름 밖, 보이는 칸과 같은 폭 */}
        <div className="mkt-store-measure" aria-hidden="true">
          {measureItems.map((item) => <StoreCard key={item.id} item={item} holder={null} measure />)}
        </div>
      </section>
      <Say text={note} level={profile.cityLevel} name="storageNote" repeat />

      <section className="place-panel cmd-panel mkt-cmds">
        <div className="frg-buttons">
          <button className="btn wide" data-action="backHome" onClick={onBack}>
            <span className="lbl">{t('market.backHome')}</span>
          </button>
        </div>
      </section>

      {pickedItem && (
        <Layer>
        <OfficerPickModal
          profile={profile}
          onChange={onChange}
          title={t('market.storage.pickOfficer')}
          onPick={setGiveTo}
          // 수비대 · 농지 보초병은 못 고른다 — 흐리게 · 안 눌림, 까닭은 그 자리 이름(2026-12-15 기획자)
          blocked={(o) => {
            const duty = officerDuty(profile, o);
            return duty === 'defense' ? t('barracks.squad.defense') : duty === 'guard' ? t('place.farm') : null;
          }}
          onClose={() => setPicked(null)}
          pageSize={6}
          health
          className="mkt-pick-back"
        />
        </Layer>
      )}

      {/* 줄을 누르면 잠깐 묻는다 — 「OO에게 지급합니다.」 [확인] · [뒤로 가기] (2026-11-28 기획자). 이미 다른 것을 든 장수면 그것이 보관함으로
          돌아간다는 줄을 더한다(옛 「교체」 판을 이 판에 합쳤다) */}
      {giveTo && (
        <ConfirmModal
          title={t('market.storage.swapTitle')}
          field="giveItem"
          okLabel={t('forge.confirm.ok')}
          allLang={`${picked ?? ''}>${giveTo}${swapWhat ? '+swap' : ''}`}
          onConfirm={() => give(giveTo)}
          onClose={() => setGiveTo(null)}
        >
          <p className="mkt-confirm-ask" data-field="giveAsk">{t('market.storage.giveAsk', { officer: pickOfficerNameById(giveTo, giveTo) })}</p>
          {swapWhat && (
            <>
              <p className="mkt-confirm-lead" data-field="giveSwap">{t('market.storage.swapHas', { officer: pickOfficerNameById(giveTo, giveTo), what: swapWhat })}</p>
              <p>{t('market.storage.swapWhere')}</p>
            </>
          )}
        </ConfirmModal>
      )}

      {/* [아이템 회수] — 대장간의 [장비 회수]처럼 한 번 묻는다 */}
      {revoking && (
        <RevokeModal officer={revoking} item={revokingItem}
          onConfirm={() => { onChange(uncarryItem(profile, revoking)); setRevoking(null); }} onClose={() => setRevoking(null)} />
      )}
      {guide.node}
    </>
  );
}
