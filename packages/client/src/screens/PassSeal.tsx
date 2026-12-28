/** 메인 상단의 출정록 판 — 시즌이 열려 있는 동안만. 둥근 금테 안에 그 시즌 의상을 입은 끝 칸 장수, 폭은 아래 도시 통계 2 × 2와 같다(2026-12-28 기획자).
 * 받을 칸이 있으면 붉은 점. 닫히기 7일 · 1일 전에는 내관이 한 번씩 알린다(기기마다 시즌에 두 번) */
import { useState } from 'react';
import { PASS_SLOTS, passAt, passReached, pendingGuide, seasonAt } from '@samchess/meta';
import type { PlayerProfile } from '@samchess/meta';
import { t } from '../i18n/index.ts';
import { readyPassCells } from './PassScreen.tsx';
import { SeasonBadge } from './SeasonArt.tsx';
import { daysUntil } from './seasonText.ts';
import { Say } from './Steward.tsx';
import { useFitText } from './useFitText.ts';

/** 오늘 알릴 것인가 — 알렸으면 적어 둔다. 하루 전 말이 7일 전 말을 대신한다 */
function closingNotice(season: string, left: number): number | null {
  const step = left <= 1 ? 1 : left <= 7 ? 7 : null;
  if (step === null) return null;
  const key = 'samchess.passClosing';
  const mark = `${season}/${step}`;
  try {
    if (localStorage.getItem(key) === mark) return null;
    localStorage.setItem(key, mark);
  } catch { return null; }
  return left;
}

export function PassSeal({ profile, onOpen }: { profile: PlayerProfile; onOpen: () => void }): React.JSX.Element | null {
  const now = Date.now();
  const season = seasonAt(now);
  const pass = passAt(profile, now);
  const [closing] = useState(() => (season && pendingGuide(profile, 'main') === null ? closingNotice(season.id, daysUntil(season.closeAt, now)) : null));
  const title = `${t('pass.title')} ${season && pass ? passReached(season, pass.points) : 0}/${PASS_SLOTS}`;
  const fit = useFitText<HTMLElement>(title);
  if (!season || !pass) return null;
  const ready = readyPassCells(profile, now).length;
  return (<>
    <button type="button" className="city-pass" data-action="pass" data-ready={ready} onClick={onOpen}>
      <SeasonBadge season={season} />
      <span className="city-pass-txt">
        <b ref={fit}>{title}</b>
        <span>{t('event.closesIn', { n: daysUntil(season.closeAt, now) })}</span>
      </span>
      {ready > 0 && <span className="head-dot" aria-hidden="true" />}
    </button>
    <Say text={closing === null ? null : t(ready > 0 ? 'pass.closingReady' : 'pass.closing', { n: closing, m: ready })} level={profile.cityLevel} name="passClosing" />
  </>);
}
