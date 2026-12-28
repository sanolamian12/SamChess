/**
 * **이벤트 창** (2026-12-26, 수익 모델 결정 31) — 상단 도구 맨 앞의 단추가 연다. 우편은 받을 것, 이벤트는 볼 것이다.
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
import { PageArrow } from './PageArrow.tsx';
import { SeasonPreview, eraArt } from './SeasonArt.tsx';
import { daysUntil, eraName, seasonPeriod, skinName } from './seasonText.ts';

const SEEN_KEY = 'samchess.eventSeen';
/** 이 기기에서 본 장 — 화면 편의값이라 `localStorage` */
export function seenEvents(): string[] {
  try { const v: unknown = JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]'); return Array.isArray(v) ? v.map(String) : []; } catch { return []; }
}
export function markEventsSeen(cards: readonly EventCard[]): void {
  // 지금 서 있는 장만 남긴다 — 지난 장은 다시 안 선다
  try { localStorage.setItem(SEEN_KEY, JSON.stringify(cards.map(eventCardKey))); } catch { /* 없어도 된다 */ }
}

export function EventModal({ cards, nowMs, onPass, onClose }: {
  cards: readonly EventCard[];
  nowMs: number;
  /** 이번 시즌의 장에서 출정록으로 */
  onPass: () => void;
  onClose: () => void;
}): React.JSX.Element {
  useLang();
  const [page, setPage] = useState(0);
  const cur = Math.min(page, cards.length - 1);
  const { kind, season } = cards[cur]!;
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal mail-modal evt-modal" data-modal="event" data-card={kind} data-season={season.id} onClick={(e) => e.stopPropagation()}>
        <button type="button" className="mail-x" data-action="eventClose" onClick={onClose} aria-label={t('settings.close')}>
          <img src="icons/confirm.png" alt="" />
        </button>
        <PageArrow dir="prev" show={cards.length > 1} disabled={cur <= 0} onClick={() => setPage(cur - 1)} />
        <p className="evt-kind">{t(`event.kind.${kind}`)}</p>
        <h2 className="evt-ttl">{skinName(season)}</h2>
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
        <PageArrow dir="next" show={cards.length > 1} disabled={cur >= cards.length - 1} onClick={() => setPage(cur + 1)} />
      </div>
    </div>
  );
}
