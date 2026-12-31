/**
 * **이벤트 창** (2026-12-26, 수익 모델 결정 31) — 상단 도구 맨 앞의 단추가 연다. 우편은 받을 것, 이벤트는 볼 것이다.
 *
 * 틀(2026-12-31 기획자) — 죽간 윗변의 패널에 붓글씨 장 이름, 종이 윗변에 걸친 간판에 시즌 이름, 종이 양옆의 단추로 시대 · 의상 갈래 소개(`EventIntro.tsx`).
 *
 * 어느 장이 서는가는 meta `eventCards()`가 정한다: 이번 시즌 · 쉼 동안의 다음 시즌 · 첫 시즌 예고 · 대회 해의 스포츠. 한 장에 하나씩, 꺾쇠로 넘긴다.
 * **금화 · 녹봉 · 스타트업 패키지는 싣지 않는다.**
 */
import { useState } from 'react';
import { eventCardKey } from '@samchess/meta';
import type { EventCard } from '@samchess/meta';
import { t } from '../i18n/index.ts';
import { useLang } from '../i18n/useLang.ts';
import { pickOfficerNameById } from '../i18n/story.ts';
import { ERAS, EraIntro, SKINS, SkinIntro, introReady, introSkinOf } from './EventIntro.tsx';
import type { Intro } from './EventIntro.tsx';
import { PageArrow } from './PageArrow.tsx';
import { SeasonPreview, eraArt, eventTitleArt } from './SeasonArt.tsx';
import { daysUntil, eraName, seasonPeriod, skinName } from './seasonText.ts';
import { useFitText } from './useFitText.ts';

/** 개발 빌드에서만 — 양옆 쪽의 파란 꺾쇠로 시대 일곱 · 갈래를 넘겨 본다 */
const DEV = import.meta.env.DEV;

const SEEN_KEY = 'samchess.eventSeen';
/** 이 기기에서 본 장 — 화면 편의값이라 `localStorage` */
export function seenEvents(): string[] {
  try { const v: unknown = JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]'); return Array.isArray(v) ? v.map(String) : []; } catch { return []; }
}
export function markEventsSeen(cards: readonly EventCard[]): void {
  // 지금 서 있는 장만 남긴다 — 지난 장은 다시 안 선다
  try { localStorage.setItem(SEEN_KEY, JSON.stringify(cards.map(eventCardKey))); } catch { /* 없어도 된다 */ }
}

const step = <T,>(list: readonly T[], cur: T, by: number): T => list[(list.indexOf(cur) + by + list.length) % list.length]!;

export function EventModal({ cards, nowMs, onPass, onClose }: {
  cards: readonly EventCard[];
  nowMs: number;
  /** 이번 시즌의 장에서 출정록으로 */
  onPass: () => void;
  onClose: () => void;
}): React.JSX.Element {
  const lang = useLang();
  const [page, setPage] = useState(0);
  /** 가운데 장의 양옆 — 왼쪽 시대 소개 · 오른쪽 의상 갈래 소개 */
  const [side, setSide] = useState<Intro | null>(null);
  const cur = Math.min(page, cards.length - 1);
  const { kind, season } = cards[cur]!;
  const left: Intro = { page: 'era', era: season.era }, right: Intro = { page: 'skin', skin: introSkinOf(season) };
  // 글이 없는 쪽 — 운영에서는 단추가 안 서고, 개발에서는 「준비 중」이 선다
  const open = (i: Intro): boolean => DEV || introReady(i);
  const prev = side === null ? (open(left) ? left : undefined) : side.page === 'skin' ? null : undefined;
  const next = side === null ? (open(right) ? right : undefined) : side.page === 'era' ? null : undefined;
  const nameOf = (i: Intro | null): string => (i === null ? t(`event.kind.${kind}`) : i.page === 'era' ? eraName(i) : skinName({ skin: i.skin === 'sports2' ? 'sports' : i.skin }));
  const flip = (by: number): void => setSide(side!.page === 'era' ? { page: 'era', era: step(ERAS, side!.era, by) } : { page: 'skin', skin: step(SKINS, side!.skin, by) });
  const sign = nameOf(side ?? right);
  const signFit = useFitText<HTMLElement>(`${lang}/${sign}`);
  const art = eventTitleArt(lang, kind);
  // 단추가 아닌 곳은 어디를 눌러도 닫힌다 (2026-12-31 기획자)
  const tap = (e: React.MouseEvent): void => { if (!(e.target as Element).closest('button')) onClose(); };
  const nav = (dir: 'prev' | 'next', to: Intro | null | undefined): React.JSX.Element | false => to !== undefined && (
    <button type="button" className="evt-nav" data-dir={dir} data-action={dir === 'prev' ? 'eventLeft' : 'eventRight'} aria-label={nameOf(to)} onClick={() => setSide(to)}>
      <img src={`season/ui/evt-arrow-${dir}.png`} alt="" draggable={false} />
    </button>
  );
  return (
    <div className="modal-back evt-back" onClick={tap}>
      <div className="modal mail-modal evt-modal" data-modal="event" data-card={kind} data-season={season.id} data-page={side?.page ?? 'card'}>
        <div className="evt-plate" data-field="kind">
          {art ? <img src={art} alt={t(`event.kind.${kind}`)} draggable={false} /> : <span>{t(`event.kind.${kind}`)}</span>}
        </div>
        <h2 className="evt-sign"><b ref={signFit} data-field="sign">{sign}</b></h2>
        {nav('prev', prev)}
        {nav('next', next)}
        {side
          ? <PageArrow dir="prev" show={DEV} disabled={false} onClick={() => flip(-1)} />
          : <PageArrow dir="prev" show={cards.length > 1} disabled={cur <= 0} onClick={() => setPage(cur - 1)} />}
        {side?.page === 'era' && <EraIntro season={season} era={side.era} />}
        {side?.page === 'skin' && <SkinIntro skin={side.skin} />}
        {side === null && (
          <div className="evt-card">
            <SeasonPreview season={season} />
            <p className="evt-period" data-field="period">{seasonPeriod(season)}</p>
            <p className="evt-left" data-field="left">
              {kind === 'now' ? t('event.closesIn', { n: daysUntil(season.closeAt, nowMs) }) : t('event.opensIn', { n: daysUntil(season.openAt, nowMs) })}
            </p>
            <ul className="evt-facts">
              <li className="evt-era-art" aria-hidden="true" style={{ backgroundImage: `url(${eraArt(season)})` }} />
              <li><i>{t('event.era')}</i><b>{eraName(season)}</b></li>
              <li><i>{t('event.finale')}</i><b>{pickOfficerNameById(season.finale, season.finale)}</b></li>
            </ul>
            {kind === 'now' && (
              <button className="btn primary wide evt-go" data-action="eventPass" onClick={onPass}><span className="lbl">{t('event.openPass')}</span></button>
            )}
          </div>
        )}
        {side
          ? <PageArrow dir="next" show={DEV} disabled={false} onClick={() => flip(1)} />
          : <PageArrow dir="next" show={cards.length > 1} disabled={cur >= cards.length - 1} onClick={() => setPage(cur + 1)} />}
      </div>
      <button type="button" className="evt-tap" data-action="eventClose" onClick={onClose}>{t('event.tapAnywhere')}</button>
    </div>
  );
}
