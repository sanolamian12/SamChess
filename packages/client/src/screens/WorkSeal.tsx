/**
 * **도시 작동 인장** (2026-12-28 기획자) — 도시가 제대로 운영되고 있는가, 휴면인가. 한자를 쓰지 않는다.
 *
 * 개간기이거나 녹봉이 있으면 정상 작동, 둘 다 아니면 휴면이다(meta `cityWorks` — 농지 · 태학 · 대장간 · 병원이 함께 쉰다, `stipend.ts`).
 * 서는 자리: 메인의 도시 이름 옆(`WorkSeal`) · 네 건물의 현황판 맨 아랫줄(`WorkLine`) · 장터 녹봉 칸.
 *
 * 그림이 오기 전까지는 코드로 그린 등불이다(켜짐 · 꺼짐). 그림을 구우면 `HAS_ART`만 켠다 — `icons/city/seal-work-{on|off}.png`.
 */
import { farmMode, reclaimDaysLeft, stipendDaysLeft } from '@samchess/meta';
import type { PlayerProfile } from '@samchess/meta';
import { t } from '../i18n/index.ts';

const HAS_ART = false;

/** 까닭 한 토막 — 「개간기 n일」 · 「녹봉 n일」 · 「녹봉 없음」 */
const whyText = (profile: PlayerProfile, now: number): string => {
  const mode = farmMode(profile, now);
  return mode === 'stipend' ? t('farm.mode.stipend', { n: stipendDaysLeft(profile, now) })
    : mode === 'reclaim' ? t('farm.mode.reclaim', { n: reclaimDaysLeft(profile, now) })
    : t('farm.mode.idle');
};

const stateText = (on: boolean): string => t(on ? 'work.on' : 'work.off');

/** 인장 그림 하나 */
export function WorkEmblem({ on, label }: { on: boolean; label: string }): React.JSX.Element {
  if (HAS_ART) return <img className="work-emblem" data-on={on ? '1' : '0'} src={`icons/city/seal-work-${on ? 'on' : 'off'}.png`} alt={label} title={label} draggable={false} />;
  return (
    <svg className="work-emblem" data-on={on ? '1' : '0'} viewBox="0 0 40 40" role="img" aria-label={label}>
      <title>{label}</title>
      <circle cx="20" cy="20" r="18.5" fill={on ? '#7c2a18' : '#4a4640'} stroke={on ? '#f0c66a' : '#8d877c'} strokeWidth="2.5" />
      <path d="M20 5v5M14 11h12M15 30h10M20 30v5" stroke={on ? '#f0c66a' : '#a39c8f'} strokeWidth="2.4" strokeLinecap="round" />
      <path d="M14 12C9 17 9 24 14 29h12c5-5 5-12 0-17z" fill={on ? '#ffd873' : '#716b61'} stroke={on ? '#fff0bd' : '#a39c8f'} strokeWidth="1.4" />
      {on && <path d="M20 15c3.6 4 3.6 9 0 11-3.6-2-3.6-7 0-11z" fill="#ef6b1f" />}
    </svg>
  );
}

/** 메인의 도시 이름 옆 — 그림만. 뜻은 올리면 */
export function WorkSeal({ profile, now }: { profile: PlayerProfile; now: number }): React.JSX.Element {
  const on = farmMode(profile, now) !== 'idle';
  return (
    <span className="city-work" data-field="workSeal" data-on={on ? '1' : '0'}>
      <WorkEmblem on={on} label={`${stateText(on)} · ${whyText(profile, now)}`} />
    </span>
  );
}

/** 건물 현황판의 맨 아랫줄 — [인장] 정상 작동 … 녹봉 12일. 아직 안 지은 건물에는 부르는 쪽이 안 세운다 */
export function WorkLine({ profile, now }: { profile: PlayerProfile; now: number }): React.JSX.Element {
  const mode = farmMode(profile, now);
  const on = mode !== 'idle';
  return (
    <p className="bst-work" data-field="work" data-on={on ? '1' : '0'} data-mode={mode}>
      <WorkEmblem on={on} label={stateText(on)} />
      <b>{stateText(on)}</b>
      <span data-field="workWhy">{whyText(profile, now)}</span>
    </p>
  );
}
