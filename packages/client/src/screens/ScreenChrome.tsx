/**
 * 화면 틀 — 배경 그림 + 「제목 · 기어」 헤더 (pptx 33·35쪽)
 *
 * 간판·메인·궁궐·병영·장터가 전부 이걸 두른다. 세 가지를 한자리에 모아 둔 이유는
 * 각각 다르다.
 *
 * | 모은 것 | 왜 |
 * |---|---|
 * | 배경 그림 | 그림이 **없어도 화면이 돌아야** 한다. 그 물러나기를 한 곳에서만 적는다 |
 * | 헤더 | 제목과 기어의 자리가 화면마다 달라지면 기어를 눈으로 찾게 된다 |
 * | 환경설정 팝업 | 어느 화면에서 열든 같은 팝업이다 (`SettingsModal` 주석 참조) |
 *
 * **배경은 `<div>`의 `background-image`다.** `<img>`로 깔면 그 위에 올리는 것들의
 * 쌓임 순서를 일일이 정해야 하고, `cover`로 채우는 것도 CSS 쪽이 짧다.
 *
 * ────────────────────────────────────────────────────────────────
 * 그림은 **제 층(`.scr-art`)에 따로 눕는다** ★ (2026-08-15)
 * ────────────────────────────────────────────────────────────────
 *
 * 원래는 이 `<div>` 자체의 배경이었다. 그림을 천천히 움직이게 하면서
 * 떼어 냈다 — 여기에 `transform`을 걸면 **제목·기어·입력칸이 같이 흔들린다.**
 * 움직이는 것은 그림뿐이어야 한다.
 *
 * 떼면서 쌓임 순서를 손으로 정하게 됐다: 그림(0) → 어둠(1) → 내용(2).
 * `style.css`의 「배경 화면」 절에 세 z-index가 붙어 있고, **셋은 함께 봐야
 * 뜻이 통한다** — 그림 층을 빼면 어둠이 내용을 덮는다.
 */

import { Suspense, lazy, useState } from 'react';
import { createPortal } from 'react-dom';
import { backdropStyle } from './backdrop.ts';
import { driftTransform, DRIFT_MS } from './backdropMotion.ts';
import { useBackdropDrift } from './useBackdropDrift.ts';
import type { PlayerProfile } from '@samchess/meta';
import { AccountDeleteModal } from './AccountDeleteModal.tsx';
import { SettingsModal } from './SettingsModal.tsx';
import { useHeadTools } from './HeadTools.tsx';
import { t } from '../i18n/index.ts';

/** 크레딧은 열 때만 받는다 — 열 언어의 명단이 첫 화면에 딸려 오지 않게 */
const CreditsScreen = lazy(() => import('./credits/CreditsScreen.tsx').then((m) => ({ default: m.CreditsScreen })));

/** 크레딧 — 프레임 바로 밑에 띄운다. 화면(`.scr`) 안이면 배경의 쌓임 순서에 갇힌다. 여는 자리는 환경설정과 메인의 머리 줄 둘 */
export function CreditsLayer({ onClose }: { onClose: () => void }): React.JSX.Element {
  return createPortal(
    <Suspense fallback={null}><CreditsScreen onClose={onClose} /></Suspense>,
    document.getElementById('frame') ?? document.body,
  );
}

export function ScreenChrome({ backdrop, className, account, artOverlay, headLeft, onLogout, erase, children }: {
  /** `backgrounds/…png`. 없으면(에셋 미수신) 바탕색만 남는다 */
  backdrop: string;
  className: string;
  /** 로그인한 ID(이메일). 화면마다 `currentSession()?.email ?? null`을 넘긴다 —
      환경설정이 이 값을 보여준다 */
  account?: string | null;
  /** 그림과 **함께 흔들려야 하는** 내용(예: 그림 속 자리의 실루엣 핫스팟) —
      `.scr-art`(움직이는 그림 층) 안에 넣는다. 여기 말고 `children`에 두면
      배경이 드리프트로 옮겨 갈 때 그림과 어긋난다(2026-08-25). */
  artOverlay?: React.ReactNode;
  /** 머리 줄 왼쪽 끝에 서는 단추 — 메인의 크레딧 보기 (2026-12-17 기획자) */
  headLeft?: React.ReactNode;
  /** 넘기면 환경설정에 [로그아웃]이 선다 — 메인만 넘긴다(2026-11-18 기획자). 설정을 닫고 부른다 */
  onLogout?: (() => void) | undefined;
  /** 넘기면 환경설정에 [계정 삭제]가 선다 — [로그아웃]이 서는 화면(메인 · 간판)과 같다 (2027-01-02 기획자) */
  erase?: { profile: PlayerProfile | null; onDeleted: () => void } | undefined;
  children: React.ReactNode;
}): React.JSX.Element {
  const [settings, setSettings] = useState(false);
  const [credits, setCredits] = useState(false);
  /** 지우는 중인 계정의 이메일 — 지운 뒤에는 `account`가 비므로 열 때의 값을 쥔다 */
  const [erasing, setErasing] = useState<string | null>(null);
  const [gearArt, setGearArt] = useState(true);
  const step = useBackdropDrift();
  /** 기어 **왼쪽**에 나란히 서는 우편함 · 사용 안내 — `App`의 `HeadToolsLayer`가 내려 준다(2026-10-23 — 메인만이 아니라 모든 화면). 오른쪽 끝은 언제나 기어다 */
  const headTools = useHeadTools();

  return (
    <div className={`scr scr-bg ${className}`}>
      {/* 가로 모드(가안)에서만 보이는 바탕 — 세로 그림을 흐리게 넓혀 양옆을 채운다. 가로 그림이 오면 걷는다 (`landscape.css`) */}
      <div className="scr-art-fill" style={backdropStyle(backdrop)} aria-hidden="true" />
      {/* 움직이는 그림 층. 자세가 바뀌면 CSS가 `DRIFT_MS` 동안 부드럽게 옮긴다 —
          머무는 시간과 옮기는 시간이 같아야 걸음이 끊기지 않는다. */}
      <div
        className="scr-art"
        data-drift={step}
        style={{ ...backdropStyle(backdrop), transform: driftTransform(step), transitionDuration: `${DRIFT_MS}ms` }}
      >
        {artOverlay}
      </div>

      {/* 단추가 서는 화면은 두 줄 — 맨 윗줄은 단추만, 이름은 그 아랫줄 (2026-12-17 기획자) */}
      <header className="scr-head" data-rows={headTools ? '2' : undefined}>
        {headLeft}
        <h1 className="brand">{t('game.title')}</h1>
        {headTools && <div className="head-tools">{headTools}</div>}
        <button className="gear" data-action="settings" aria-label={t('settings.title')} onClick={() => setSettings(true)}>
          {gearArt
            ? <img src="icons/settings.png" alt="" onError={() => setGearArt(false)} />
            : <GearIcon />}
        </button>
      </header>

      {children}

      {settings && <SettingsModal signedIn={account ?? null} onClose={() => setSettings(false)}
        onCredits={() => { setSettings(false); setCredits(true); }}
        onLogout={onLogout ? () => { setSettings(false); onLogout(); } : undefined}
        onDelete={erase && account ? () => { setSettings(false); setErasing(account); } : undefined} />}
      {erase && erasing !== null && <AccountDeleteModal email={erasing} profile={erase.profile}
        onClose={() => setErasing(null)} onDeleted={() => { setErasing(null); erase.onDeleted(); }} />}
      {credits && <CreditsLayer onClose={() => setCredits(false)} />}
    </div>
  );
}

/**
 * 기어의 물러날 자리 — `icons/settings.png`(`assets/icons/ui/button_settings.png` ←
 * `npm run ui`)가 404면 여기로 내려온다. 에셋을 못 받은 사람 화면에서도 설정
 * 버튼 자체가 사라지면 안 되기 때문이다 — `setOfficerArt`와 같은 결의 물러나기다.
 */
function GearIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" strokeWidth="1.8">
      <circle cx="12" cy="12" r="3.2" />
      <path d="M12 2.6v2.2M12 19.2v2.2M21.4 12h-2.2M4.8 12H2.6M18.6 5.4l-1.6 1.6M7 17l-1.6 1.6M18.6 18.6L17 17M7 7L5.4 5.4" strokeLinecap="round" />
    </svg>
  );
}
