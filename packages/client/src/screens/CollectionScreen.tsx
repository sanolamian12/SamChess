/**
 * 컬렉션 — 대자보 [컬렉션 보기] (2026-10-13, `Design/컬렉션_기획.md` §7).
 *
 * ```
 * ┌ 상단 판 네 칸 — [관우] 완성 n / 117 · [카드] n · [보관함] n · [승점] n ┐   (2026-12-09 기획자 — 순위 · 검색 · 정렬을 걷었다)
 * └ 목록 판(종이 한 장) — 한 줄이 세 줄짜리 카드, 위아래 꺾쇠로 쪽 넘김       ┘
 *     줄을 누르면 **상세 판**(죽간 위의 종이)이 바로 뜬다 — 2026-10-14에 두루마리 펴기 연출을 걷었다
 * ```
 *
 * 화면은 **그리기만** 한다 — 상태 · 칸 판정 · 정렬 · 검색 · 요약은 전부 `@samchess/meta`의
 * `collection.ts`이고, 등록은 서버(`POST /collection/register`)다. 칸 · 비용 · 등급은 엑셀에서
 * 추출기가 다시 잰 `COLLECTIONS`를 그대로 읽는다.
 *
 * 스모크가 거는 속성: 목록 줄 `data-state="none | partial | done"`, 홀더
 * `data-slot-state="done | ready | blocked"` — 글자가 아니라 속성으로 건다.
 */

import { PlaceBar } from './PlaceBar.tsx';
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { COLLECTIONS, equipmentById, marketItemById, officerById } from '@samchess/data';
import type { CollectionData, CollectionSlotData } from '@samchess/data';
import {
  collectionRows, collectionStatus, collectionSummary, slotCounts, slotState, sortCollections,
} from '@samchess/meta';
import type { CollectionRow, PlayerProfile, SlotBlock } from '@samchess/meta';
import { Say } from './Steward.tsx';
import { currentSession } from '../meta/auth.ts';
import { CityActionRejected, registerCollectionOnServer } from '../meta/city.ts';
import { playSfx } from '../audio/sfx.ts';
import { sealUrl } from '../ui/art.ts';
import { rankingBackdrop } from './backdrop.ts';
import { BusyVeil } from './BusyVeil.tsx';
import { OfficerArt } from './OfficerArt.tsx';
import { PageArrow } from './PageArrow.tsx';
import { GameIcon } from './GameIcon.tsx';
import { useSteadyPage } from './useSteadyPage.ts';
import { RankingBackPanel } from './RankingCommon.tsx';
import { ScreenChrome } from './ScreenChrome.tsx';
import { useFitText } from './useFitText.ts';
import { currentLang, t } from '../i18n/index.ts';
import type { StringKey } from '../i18n/index.ts';
import { useLang } from '../i18n/useLang.ts';
import { pickEquipName, pickMarketItemName, pickOfficerName } from '../i18n/story.ts';
import {
  collectionDesc, collectionHanja, collectionLore, collectionTitle, effectLine, eraText,
} from './collectionText.ts';

/** 한 쪽의 줄 수 — 네 줄(2026-12-09 기획자). 줄마다 설명 두 줄 자리를 늘 잡아 높이가 같다 */
const PAGE_SIZE = 4;

/**
 * 목록 거르기 — 전체 · 진행 중(하나라도 넣었다) · 수집 완료 셋을 종이 좌우의 파란 꺾쇠로 돌린다(오른쪽 = 다음, 왼쪽 = 거꾸로).
 * 지금 갈래는 종이 왼쪽 위 제목 줄 (2026-12-09 기획자). 들어오면 전체
 */
type ClxFilter = 'all' | 'partial' | 'done';
const FILTER_ORDER: readonly ClxFilter[] = ['all', 'partial', 'done'];
const FILTER_TITLE: Record<ClxFilter, StringKey> = {
  all: 'collection.filter.all', partial: 'collection.filter.partial', done: 'collection.filter.done',
};
const FILTER_EMPTY: Record<ClxFilter, StringKey> = {
  all: 'collection.empty', partial: 'collection.empty.partial', done: 'collection.empty.done',
};

const BLOCK_KEY: Record<SlotBlock, StringKey> = {
  noSpare: 'collection.slot.noSpare',
  notOwned: 'collection.slot.notOwned',
  carried: 'collection.slot.carried',
};

/** 칸의 표시 이름 — 장수 · 병기 · 아이템 */
function slotLabel(slot: CollectionSlotData): string {
  if (slot.kind === 'card') {
    const o = officerById.get(slot.id);
    return o ? pickOfficerName(o) : slot.id;
  }
  if (slot.kind === 'weapon') {
    const e = equipmentById.get(slot.id);
    return e ? pickEquipName(e) : slot.id;
  }
  const m = marketItemById.get(slot.id);
  return m ? pickMarketItemName(m) : slot.id;
}

const slotImage = (slot: CollectionSlotData): string =>
  slot.kind === 'weapon' ? `blacksmith/${slot.id}.png` : `market-items/${slot.id}.png`;

const artUrl = (c: CollectionData): string => `collections/${c.id}.jpg`;

/**
 * 시대 칩의 붓 획 — 두 벌 중 하나 (2026-10-14, 의뢰서 ⑥). `b`(기본) = 시대마다 따로 받은 여덟 획(장마다 조금씩 달라 덜 심심하다),
 * `a` = 검은 획 한 장을 여덟 색으로 물들인 것. 기획자가 둘을 견주는 동안 `?stroke=a`로 바꿔 본다 — 정해지면 이 통로를 걷는다
 */
const ERA_STROKE = new URLSearchParams(location.search).get('stroke') === 'a' ? 'a' : 'b';

/** 시대마다 컬렉션 하나 — 칩 폭을 맞추는 숨은 이름들(`.clx-era-sizer`)의 재료 */
const ERA_SAMPLES = [...new Map(COLLECTIONS.map((c) => [c.era, c])).values()];

export function CollectionScreen({ profile, onBack, onChange }: {
  profile: PlayerProfile;
  onBack: () => void;
  onChange: (p: PlayerProfile) => void;
}): React.JSX.Element {
  useLang();
  const [page, setPage] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const [filter, setFilter] = useState<ClxFilter>('all');

  // 시대 차례 하나 — 검색 · [정렬 필터]는 걷었다(2026-12-09 기획자). 배지로 거른다
  const allRows = useMemo(() => sortCollections(collectionRows(profile), 'era'), [profile]);
  const rows = useMemo(() => (filter === 'all' ? allRows : allRows.filter((r) => r.status === filter)), [allRows, filter]);
  const summary = useMemo(() => collectionSummary(profile), [profile]);
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  /*
   * **지금 가진 것으로 채울 수 있는 컬렉션으로 데려간다** (2026-11-23 기획자) — 대자보의 「채울 수 있는 컬렉션이 있습니다」(`board.collection`)를
   * 듣고 들어오면 그 줄이 24쪽 중 어디 있는지 몰랐다. 들어오는 순간 첫 그런 줄의 쪽으로 넘기고, 그런 줄은 금빛으로 천천히 깜빡인다(`data-beckon`).
   * 쪽 넘기기는 **들어올 때 한 번** — 그 뒤 사람이 넘긴 쪽을 빼앗지 않는다
   */
  useEffect(() => {
    const i = rows.findIndex((r) => r.ready > 0);
    if (i >= 0) setPage(Math.floor(i / PAGE_SIZE));
  }, []);
  // 판 높이는 쪽을 넘겨도 그대로 — 가장 긴 쪽에 맞춘다(`useSteadyPage`, 2026-11-13 기획자)
  const listRef = useRef<HTMLElement>(null);
  const shown = useSteadyPage(listRef, page, pageCount, [allRows.map((r) => r.collection.id).join()]);
  const pageRows = rows.slice(shown * PAGE_SIZE, shown * PAGE_SIZE + PAGE_SIZE);
  const open = openId ? COLLECTIONS.find((c) => c.id === openId) ?? null : null;

  const cards = Object.values(summary.invested.cards).reduce((n, c) => n + (c ?? 0), 0);
  const goods = summary.invested.weapons + summary.invested.items;

  return (
    <ScreenChrome
      backdrop={rankingBackdrop(profile.cityLevel)}
      className="scr-collection"
      account={currentSession()?.email ?? null}
    >
      <PlaceBar title={t('collection.title')} data={{ 'data-screen': 'collection' }} />

      {/* 상단 판 네 칸 (2026-12-09 기획자) — [관우 메달] 완성 n / 117 · [장수 카드] 넣은 수 · [보관함] 넣은 병기 + 아이템 · [승점] 점수.
          옛 순위 · [랭킹 보기]는 걷었다(순위는 대자보의 랭킹 화면이 본다). 판은 대자보 머리 판과 같은 자리 · 크기(`place-body` 밖) */}
      <section className="place-panel clx-head" data-field="collection-summary">
        <span className="clx-hc clx-hc-done" data-field="done">
          <GameIcon name="rec-collection" label={t('collection.sum.done')} />
          <b>{summary.done} / {summary.total}</b>
        </span>
        <span className="clx-hc" data-field="cards">
          <GameIcon name="res-card" label={t('collection.sum.cards')} />
          <b>{cards.toLocaleString()}</b>
        </span>
        <span className="clx-hc" data-field="goods">
          <GameIcon name="mk-storage" label={`${t('collection.sum.weapons')} · ${t('collection.sum.items')}`} />
          <b>{goods.toLocaleString()}</b>
        </span>
        <span className="clx-hc" data-field="points">
          <GameIcon name="rec-points" label={t('collection.sum.points')} />
          <b>{summary.points.toLocaleString()}</b>
        </span>
      </section>

      <div className="place-body">

        {/* 종이 한 장 — 쪽 넘김은 종이 가운데 위아래 꺾쇠(`PageArrow`, 장수 일람과 같다 · 2026-12-09 기획자 — 옛 [처음] · [이전] · [다음] · [끝]을 걷었다) */}
        <section ref={listRef} className="place-panel block grow clx-list" data-field="collection-list">
          <PageArrow dir="prev" show={pageCount > 1} disabled={shown <= 0} onClick={() => setPage(shown - 1)} />
          {/* 지금 갈래 — 종이 왼쪽 위 제목 줄, 좌우 가운데의 파란 겹 꺾쇠로 돌린다(수성군 방침 종이와 같은 그림, 크기는 위아래 꺾쇠와 같다 · 2026-12-09 기획자) */}
          <p className="clx-ttl" data-field="filterTitle" data-filter={filter}>{t(FILTER_TITLE[filter])}</p>
          {(['prev', 'next'] as const).map((d) => (
            <button key={d} type="button" className="clx-side-arrow" data-dir={d} data-action={d === 'prev' ? 'filterPrev' : 'filterNext'}
              aria-label={t(FILTER_TITLE[FILTER_ORDER[(FILTER_ORDER.indexOf(filter) + (d === 'prev' ? 2 : 1)) % 3]!])}
              onClick={() => { setFilter(FILTER_ORDER[(FILTER_ORDER.indexOf(filter) + (d === 'prev' ? 2 : 1)) % 3]!); setPage(0); }}>
              <img src="icons/policy/chevron-blue.png" alt="" draggable={false} />
            </button>
          ))}
          <div className="clx-rows">
            {pageRows.length === 0 && <p className="clx-empty" data-field="empty">{t(FILTER_EMPTY[filter])}</p>}
            {pageRows.map((r, i) => <CollectionLine key={r.collection.id} row={r} order={i} onOpen={() => {
              playSfx('paper');
              setOpenId(r.collection.id);
            }} />)}
          </div>
          <PageArrow dir="next" show={pageCount > 1} disabled={shown >= pageCount - 1} onClick={() => setPage(shown + 1)} />
        </section>
        {/* 머리의 [도시로]와 짝 — 한 걸음 뒤(대자보)는 바닥에서 (2026-12-02 기획자) */}
        <RankingBackPanel onBack={onBack} />
      </div>

      {open && (
        <CollectionScroll
          key={open.id}
          collection={open}
          profile={profile}
          onChange={onChange}
          onClose={() => setOpenId(null)}
        />
      )}
    </ScreenChrome>
  );
}

/**
 * 목록 한 줄 — 세 줄짜리 (2026-10-14 지정):
 *
 * ```
 * [시대]                      점수
 * 한글 제목(큰 글씨)          요건 — 장수 카드
 * 설명(작은 글씨, 두 줄 자리)  요건 — 병기 · 아이템
 * ```
 *
 * 제목은 한자어 타이틀이 아니라 뜻을 푼 `displayTitle`이다. 설명은 한 줄 말줄임으로 두면 다국어에서 잘리는
 * 문장이 늘어 두 줄 자리를 늘 잡는다.
 * 바탕에는 그 컬렉션의 라벨 그림이 옅게 깔린다(`.clx-row-art`) — 글자는 그 위에 선다.
 */
function CollectionLine({ row, order, onOpen }: { row: CollectionRow; order: number; onOpen: () => void }): React.JSX.Element {
  const c = row.collection;
  const n = slotCounts(c);
  const goods = c.slots.filter((s) => s.kind !== 'card');
  const [noArt, setNoArt] = useState(false);
  return (
    <button
      className="clx-row"
      data-state={row.status}
      data-collection={c.id}
      // 지금 가진 것으로 채울 칸이 있다 — 노란 네온(`ready`), 남은 칸을 다 채울 수 있으면 초록 네온(`complete`).
      // 한 쪽 네 줄이 0.2초씩 늦게 숨쉰다 (2026-12-09 기획자, `style.css`의 `.clx-row[data-beckon]`)
      data-beckon={row.status === 'done' || row.ready === 0 ? undefined : row.missing === 0 ? 'complete' : 'ready'}
      style={{ '--bk-delay': `${order * 0.2}s` } as CSSProperties}
      onClick={onOpen}
    >
      {/* 라벨 그림을 줄 바탕에 워터마크로 (2026-10-14 지정) — 상세 판과 같은 그림. 아직 안 그린 컬렉션은 404 → 그냥 뺀다 */}
      {!noArt && <img className="clx-row-art" src={artUrl(c)} alt="" loading="lazy" onError={() => setNoArt(true)} />}
      {/* 등급 배지는 걷었다(2026-10-13 지정) — 무게는 점수가 말한다. 정렬도 「점수순」이다(10-14) */}
      {/* 붓 획 길이를 시대마다 같게 (2026-10-14 기획자 지정) — 여덟 시대 이름을 같은 칸에 겹쳐 숨겨 두면 칩 폭이 **그 언어에서
          가장 넓은 이름**을 따른다. 글자 수가 아니라 실제 그려진 폭이라 언어 · 글꼴이 바뀌어도 맞는다 */}
      <span className="clx-era" data-era={c.era} data-stroke={ERA_STROKE}>
        <span className="clx-era-txt">{eraText(c)}</span>
        {ERA_SAMPLES.map((e) => <span key={e.era} className="clx-era-sizer" aria-hidden="true">{eraText(e)}</span>)}
      </span>
      <span className="clx-row-pts">
        {row.status === 'partial' && <span className="clx-progress">{row.filled}/{row.total}</span>}
        <span className="clx-pts">{t('collection.pointsN', { n: c.points })}</span>
      </span>
      <span className="clx-title">{collectionTitle(c)}</span>
      <span className="clx-req clx-req-cards">
        {n.card > 0 && (
          <span className="clx-req-card" title={t('collection.req.card')}>
            <img src="market/market_card.png" alt={t('collection.req.card')} /> {n.card}
          </span>
        )}
      </span>
      <span className="clx-row-desc">{collectionDesc(c)}</span>
      {/* 병기 · 아이템은 낱낱의 그림 대신 보관함 아이콘 + 수 — 장수 카드 줄과 같은 꼴 · 크기 (2026-12-09 기획자). 무엇인지는 상세 판이 보인다 */}
      {/* 완성한 컬렉션 — 오른쪽 아래에 붉은 체크(`button_confirm`, 2026-12-09 기획자). 그 자리의 병기 · 아이템 줄은 비운다 */}
      {row.status === 'done' && <img className="clx-clear" src="icons/confirm.png" alt={t('collection.done')} title={t('collection.done')} data-field="clear" />}
      <span className="clx-req clx-req-goods">
        {row.status !== 'done' && goods.length > 0 && (
          <span className="clx-req-card" data-kind="goods" title={goods.map(slotLabel).join(' · ')}>
            <img src="icons/shop/mk-storage.png" alt={t('collection.sum.items')} /> {goods.length}
          </span>
        )}
      </span>
    </button>
  );
}

// ── 상세 판 ─────────────────────────────────────────────────────

/**
 * 상세 — **죽간 위에 얹은 종이 한 장**이 바로 뜬다 (2026-10-14 기획자 지정 — 두루마리 펴기 · 말기 연출을 걷었다).
 * 판은 `ui/panel-detail-bamboo.png`를 9분할로 깔아 **높이를 내용에 맞춘다**(대쪽이 세로라 위아래로 늘려도 티가 안 난다).
 * 라벨 그림은 종이 하단에 **워터마크처럼** 옅게 깔리고(기획자 지정), 마지막 칸을 채운 순간 낙관이 「꾹」 찍힌다.
 */
/**
 * 등록 칸의 이름 띠 — 넘치면 잘리지 않고 글자를 줄인다(2026-10-15). 「Zhuge …」처럼 라틴 · 키릴 이름이 칸 폭(15cqw)을 넘었다.
 * 재는 것은 안쪽 글자 칸이다 — 띠는 가운데 정렬 flex라 넘친 왼쪽이 `scrollWidth`에 안 잡힌다.
 */
function SlotName({ label }: { label: string }): React.JSX.Element {
  const ref = useFitText<HTMLSpanElement>(label);
  return <span className="clx-slot-name"><span ref={ref} className="clx-slot-text">{label}</span></span>;
}

function CollectionScroll({ collection: c, profile, onChange, onClose }: {
  collection: CollectionData;
  profile: PlayerProfile;
  onChange: (p: PlayerProfile) => void;
  onClose: () => void;
}): React.JSX.Element {
  const [asking, setAsking] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stamped, setStamped] = useState(false);
  const [noArt, setNoArt] = useState(false);

  const status = collectionStatus(profile, c);
  const wasDone = useRef(status === 'done');

  // 마지막 칸을 채운 순간에만 도장이 「꾹」 찍힌다 — 이미 완성된 것을 열 때는 그냥 찍혀 있다
  useEffect(() => {
    if (status === 'done' && !wasDone.current) { setStamped(true); wasDone.current = true; }
  }, [status]);

  const close = (): void => {
    if (busy) return;
    setAsking(null);
    playSfx('paper');
    onClose();
  };

  const register = (index: number): void => {
    setBusy(true);
    setError(null);
    void (async () => {
      try {
        const next = await registerCollectionOnServer(c.id, index);
        if (next) { onChange(next); playSfx('select_confirm'); setAsking(null); } else setError(t('server.offline'));
      } catch (e) {
        setError(e instanceof CityActionRejected ? e.message : String(e));
      } finally {
        setBusy(false);
      }
    })();
  };

  const asked = asking !== null ? c.slots[asking]! : null;
  const askedState = asking !== null ? slotState(profile, c, asking) : null;

  return (
    <div className="clx-detail-back" data-modal="collection" onClick={close}>
      {/* `data-lang` — 큰 한자를 그 언어의 한자 글꼴로(간체 글자는 한국 글꼴에 없다), 고유기술 연출(`.fx-root`)과 같은 방식 */}
      <div className="clx-detail" data-lang={currentLang()} onClick={(e) => e.stopPropagation()}>
        {/* `data-show`는 늘 1이다 — 펴는 연출이 있던 때의 속성을 스모크가 기다린다 */}
        <div className="clx-paper" data-collection={c.id} data-state={status} data-show="1">
          <div className="clx-paper-body">
            {/* 머리 = 한자 · 제목(점수) · 시대, 그 뒤에 라벨 그림이 깔린다 (2026-10-14 지정 — 하단 워터마크를 위로 올렸다).
                한자 읽기 줄(「손견과 전국옥새」)은 걷었다 */}
            <header className="clx-hero" data-art={noArt ? '0' : '1'}>
              {!noArt && (
                <img className="clx-watermark" src={artUrl(c)} alt="" onError={() => setNoArt(true)} />
              )}
              <h2 className="clx-hanja">{collectionHanja(c)}</h2>
              {/* 중국어권은 제목이 한자 성어 그대로인 것이 많다(간체 14 · 번체 9) — 큰 한자와 같으면 제목 줄 없이 점수만 */}
              {collectionTitle(c) !== collectionHanja(c)
                ? <h3 className="clx-name">{collectionTitle(c)} <small className="clx-name-pts">({t('collection.pointsN', { n: c.points })})</small></h3>
                : <p className="clx-meta">({t('collection.pointsN', { n: c.points })})</p>}
              <p className="clx-meta">{eraText(c)}</p>
            </header>
            <p className="clx-lore">{collectionLore(c)}</p>
            <p className="clx-effect"><b>{t('collection.effect')}</b> {effectLine(c)}</p>

            {/* 상세에서는 목록의 설명(`c.desc`)을 다시 안 적는다 — 상세 설명이 그 자리다 */}
            <h4 className="clx-slots-title">{t('collection.slots.title')}</h4>
            <div className="clx-slots">
              {c.slots.map((s, i) => {
                const st = slotState(profile, c, i);
                return (
                  <button
                    key={i}
                    className="clx-slot"
                    data-slot-state={st.state}
                    data-kind={s.kind}
                    data-slot={i}
                    disabled={st.state !== 'ready' || busy}
                    title={st.state === 'blocked' ? t(BLOCK_KEY[st.reason!])
                      : st.state === 'ready' ? t(s.kind === 'card' ? 'collection.slot.spare' : 'collection.slot.have', { n: st.have })
                      : t('collection.slot.done')}
                    onClick={(e) => { e.stopPropagation(); setError(null); setAsking(i); }}
                  >
                    <span className="clx-slot-art">
                      {s.kind === 'card'
                        ? <OfficerArt officer={s.id} className="clx-slot-img" primary="portrait" />
                        : <img className="clx-slot-img" src={slotImage(s)} alt="" />}
                      {st.state === 'done' && <span className="clx-slot-done">完</span>}
                    </span>
                    {/* 칸 아래 설명 줄은 걷었다(기획자 지정) — 상태는 칸의 모습(회색 · 노란 네온 · 등록됨)이
                        말하고, 이유 · 여분 수는 `title`과 등록 확인창이 말한다 */}
                    <SlotName label={slotLabel(s)} />
                  </button>
                );
              })}
            </div>

            {status === 'done' && (
              <p className="clx-complete" data-field="complete">{t('collection.done')}</p>
            )}
          </div>
          {status === 'done' && (
            <img className="clx-seal" data-stamp={stamped ? '1' : '0'} src={sealUrl} alt="" />
          )}
        </div>
        <button className="clx-close" data-action="closeCollection" onClick={(e) => { e.stopPropagation(); close(); }}
          aria-label={t('ranking.card.close')}>
          <img src="icons/close.png" alt="" />
        </button>
      </div>

      {asked && askedState && (
        <div className="modal-back clx-ask-back" onClick={(e) => { e.stopPropagation(); if (!busy) setAsking(null); }}>
          <div className="modal mod-plank clx-ask" data-modal="collection-register" onClick={(e) => e.stopPropagation()}>
            <p className="modal-ttl">{t('collection.ask.title')}</p>
            <p className="clx-ask-what">
              {asked.kind === 'card'
                ? t('collection.ask.card', { name: slotLabel(asked), from: askedState.have, to: askedState.have - 1 })
                : t('collection.ask.good', { name: slotLabel(asked), from: askedState.have, to: askedState.have - 1 })}
            </p>
            <p className="clx-ask-warn">{t('collection.ask.final')}</p>
            <Say text={error} level={profile.cityLevel} name="collectionError" repeat />
            <div className="clx-ask-btns">
              <button className="btn" data-action="cancelRegister" disabled={busy} onClick={() => setAsking(null)}>
                {t('collection.ask.no')}
              </button>
              <button className="btn primary" data-action="confirmRegister" disabled={busy} onClick={() => register(asking!)}>
                {t('collection.ask.yes')}
              </button>
            </div>
          </div>
        </div>
      )}
      <BusyVeil busy={busy} scene="collection" />
    </div>
  );
}
