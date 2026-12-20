/**
 * 간판·로그인 화면 — 게임 URL로 들어오면 가장 먼저 뜨는 화면 (pptx 33·34쪽)
 *
 * ```
 * ┌──────────────────────────┐
 * │ 만민의 삼국지        ⚙   │  ← 제목 · 환경설정 (ScreenChrome)
 * │                          │
 * │      (시간대 배경)        │  ← openBackground.png 의 지금 시간대 칸
 * │                          │
 * │  [   언어 (Language)   ]  │  → LanguageModal
 * │  [        입장         ]  │  → LoginModal (mode="login")
 * │  [      계정 생성      ]  │  → LoginModal (mode="signup")
 * └──────────────────────────┘
 * ```
 *
 * ────────────────────────────────────────────────────────────────
 * 첫 화면은 단추 셋이다 ★ (2026-09-11 지정)
 * ────────────────────────────────────────────────────────────────
 *
 * 예전에는 이메일·비밀번호 입력칸과 [입장]·[계정 생성]이 **이 화면에 직접** 있었다.
 * 비밀번호 초기화처럼 로그인에 딸린 것이 하나만 더 붙어도 첫 화면이 꽉 차 보여,
 * **로그인에 딸린 것은 전부 팝업으로 내렸다**(`LoginModal`).
 *
 * **[크레딧 보기]를 걷고 [계정 생성]을 맨 아래에 냈다** (2026-10-19 기획자 지정) — 처음 온 사람의 길이 첫 화면에
 * 보여야 해서다(입장 팝업 안의 단추 하나였다). 크레딧은 2026-12-17에 화면이 생겨
 * 환경설정(기어)의 [크레딧 보기]로 연다(`screens/credits/`). [계정 생성]은 금빛 두루마리(`btn-alert`)다.
 *
 * 남은 셋의 **순서가 곧 뜻**이다 — 언어가 가장 위다(국제적으로 내놓는 게임이라
 * 「무슨 글자로 읽을지」가 로그인보다 먼저 온다). [입장]만 옥색 목판(primary)이고
 * 나머지 둘은 참나무(secondary)라, 셋이 나란히 있어도 할 일이 하나로 보인다.
 *
 * ────────────────────────────────────────────────────────────────
 * H3a — 진짜 로그인이 붙었다 (판정은 `LoginModal`로 옮겼다)
 * ────────────────────────────────────────────────────────────────
 *
 * **로그인이 필수다** — 게스트 진입은 없다(§5-91). 로그인·회원가입·비밀번호 재설정
 * 셋 다 `LoginModal`이 부르고, 성공하면 여기로 올라온 `onSignedIn`이 그대로
 * `App.tsx`로 간다 — 로그인 성공 뒤 "서버에 프로필이 있는가"를 물어 메인으로 갈지
 * 새 계정 화면으로 갈지 정하는 것은 이 화면 일이 아니다.
 *
 * ────────────────────────────────────────────────────────────────
 * 저장된 세션이면 [입장] 한 번 (2026-12-08 기획자)
 * ────────────────────────────────────────────────────────────────
 *
 * 저장된 세션이 있어도 앱은 이 간판부터 연다(`App.tsx`). 그때 [입장]은 팝업 없이 곧장 하늘로 오른다(`enterDirect`) —
 * 비밀번호를 다시 묻지 않는다. 어느 계정인지는 오른쪽 위 기어(환경설정)가 보여 주고, 거기서 로그아웃하면 [입장]이 다시
 * 입장 팝업을 연다. 세션이 만료돼 갱신도 실패하면 [입장]이 입장 팝업이다.
 */

import { useEffect, useState } from 'react';
import { takePayReturn } from '../meta/pay.ts';
import { currentSession, getAccessToken, signOut } from '../meta/auth.ts';
import { clearCache } from '../meta/storage.ts';
import { AccountBannedError } from '../meta/ban.ts';
import { EntryLeft } from '../meta/entry.ts';
import { currentBand, mainBackdrop, openBackdrop } from './backdrop.ts';
import { ScreenChrome } from './ScreenChrome.tsx';
import { LanguageModal } from './LanguageModal.tsx';
import { LoginModal } from './LoginModal.tsx';
import { EnterLoading, type EnterPhase } from './EnterLoading.tsx';
import { preloadSky } from './EnterSky.tsx';
import { currentLang, t, type Lang } from '../i18n/index.ts';
import { useLang } from '../i18n/useLang.ts';

/**
 * 성문 위 붓글씨 제목의 언어별 폰트(2026-08-25). 진짜 붓글씨체는 한글에만 있다
 * (Nanum Brush Script, 한국어 전용 웹폰트) — 나머지는 획이 굵은 세리프로 물러난다.
 * `index.html`의 머리말 주석과 짝이다.
 */
const HERO_FONT: Record<Lang, string> = {
  ko: "'Nanum Brush Script', cursive",
  en: "'Cinzel Decorative', serif",
  es_419: "'Cinzel Decorative', serif",
  it: "'Cinzel Decorative', serif",
  pt_BR: "'Cinzel Decorative', serif",
  pt_PT: "'Cinzel Decorative', serif",
  ja: "'Noto Serif JP', serif",
  zh_Hans: "'Noto Serif SC', serif",
  zh_Hant: "'Noto Serif TC', serif",
  // 몽골어(키릴)에 맞는 무료 붓글씨/장식 서체를 못 찾아 시스템 세리프로 둔다.
  mn: 'Georgia, serif',
};

export function TitleScreen({ onSignedIn }: {
  onSignedIn: () => Promise<void>;
}): React.JSX.Element {
  useLang();
  /** 입성 로딩 화면의 걸음 — 입장 팝업이 올려 준다. 다음 화면으로 넘어가면 이 화면째 사라진다 */
  const [entering, setEntering] = useState<EnterPhase | null>(null);                                  // 언어를 바꾸면 이 화면도 다시 그린다
  /** 지금 열린 팝업. 셋 중 하나만 뜬다 — 한 값으로 두면 「둘 다 떠 있다」가 불가능해진다 */
  const [modal, setModal] = useState<'login' | 'signup' | 'language' | null>(null);
  /** 계정 생성 안내에서 입장 팝업으로 넘어올 때 들고 오는 이메일 */
  const [carryEmail, setCarryEmail] = useState<string | undefined>(undefined);
  // 배경은 **화면이 뜰 때 한 번** 정한다. 매 렌더마다 새 `Date`를 만들면 자정에 걸친
  // 판에서 그림이 깜빡일 수 있고, 어차피 한 화면에 머무는 동안 바뀔 일이 아니다.
  const [band] = useState(currentBand);
  /** 저장된 세션의 계정 — 기어(환경설정)가 보여 주고, 로그아웃하면 비어 [입장]이 팝업을 연다 */
  const [account, setAccount] = useState<string | null>(() => currentSession()?.email ?? null);
  /** [입장]을 눌러 세션을 확인하는 중 — 두 번 눌리지 않게 */
  const [checking, setChecking] = useState(false);

  /** [입장] — 세션이 살아 있으면 팝업 없이 하늘로(계정 읽기는 하늘에 숨는다), 없으면 입장 팝업 */
  const enterDirect = (): void => {
    preloadSky(currentBand(), mainBackdrop(currentBand()));
    if (!currentSession()) { setModal('login'); return; }
    if (checking) return;
    setChecking(true);
    void getAccessToken().then(async (token) => {
      if (!token) { setAccount(null); setModal('login'); return; }
      // 정지된 계정은 `App`의 정지 안내가 맨 위에 뜬다. 그 밖의 실패(서버가 안 닿음)는 입장 팝업으로 물러난다
      // 입장 줄에서 [나가기]면 간판에 그대로 머문다(2026-12-18)
      await onSignedIn().catch((err: unknown) => { if (!(err instanceof AccountBannedError) && !(err instanceof EntryLeft)) setModal('login'); });
    }).finally(() => setChecking(false));
  };
  const logout = (): void => { signOut(); clearCache(); setAccount(null); };
  // 결제창에서 돌아왔다(`?pay=ok`, 2026-12-20) — [입장]을 다시 누르게 하지 않고 곧장 들어간다(들어가면 장터 금화 판이 결제를 확정한다).
  // 창을 닫고 온 사람(`?pay=cancel`)은 평소처럼 간판에 선다
  useEffect(() => { if (takePayReturn()?.ok) enterDirect(); }, []);

  // 「만인의 / 삼국지」반 줄 어긋난 두 줄 배치는 한국어를 보고 정한 것이다
  // (2026-08-25 피드백) — 다른 언어는 낱말 수·길이가 저마다 달라서 그대로 옮기면
  // 긴 제목(영어 "Everyone's Three Kingdoms" 등)이 줄마다 다시 접혀 겹친다.
  // 한국어만 어긋나게 쌓고, 나머지는 한 덩어리로 가운데 정렬 + 자동 줄바꿈이다.
  const heroLang = currentLang();
  const heroTitle = t('game.title');
  const heroSpaceAt = heroLang === 'ko' ? heroTitle.indexOf(' ') : -1;
  const heroFirst = heroSpaceAt < 0 ? heroTitle : heroTitle.slice(0, heroSpaceAt);
  const heroRest = heroSpaceAt < 0 ? '' : heroTitle.slice(heroSpaceAt + 1);

  return (
    <ScreenChrome backdrop={openBackdrop(band)} className="scr-title" account={account} onLogout={account ? logout : undefined}>
      {/* 배경 그림 위에 얹는 붓글씨 제목 — 진짜 헤더(`.brand`)와는 다른 자리다.
          `pointer-events: none`이라 아래 성문 그림·입력창을 절대 가리지 않는다.
          첫 낱말과 나머지를 반 줄씩 어긋나게 쌓는다(2026-08-25 피드백) — 띄어쓰기가
          없는 언어(번역이 채워지면)는 `heroRest`가 빈 문자열이라 한 줄로 물러난다. */}
      <div className="title-hero" aria-hidden="true" style={{ fontFamily: HERO_FONT[currentLang()] }}>
        <span className={heroRest ? 'ln1' : 'solo'}>{heroFirst}</span>
        {heroRest && <span className="ln2">{heroRest}</span>}
      </div>
      {/* 단추 셋 — 위에서부터 언어 · 입장 · 계정 생성(위 머리말의 「순서가 곧 뜻」).
          [입장]은 옥색, [계정 생성]은 금빛 두루마리, [언어]는 참나무. */}
      <div className="title-form">
        <button className="btn wide" data-action="languageOpen" onClick={() => setModal('language')}>
          {t('title.language')}
        </button>
        <button className="btn primary wide" data-action="loginOpen" data-sfx={account ? 'login' : undefined} disabled={checking} onClick={enterDirect}>
          {t('title.enter')}
        </button>
        <button className="btn wide" data-action="signupOpen" onClick={() => { preloadSky(currentBand()); setModal('signup'); }}>
          {t('title.signup')}
        </button>
      </div>

      {(modal === 'login' || modal === 'signup') && (
        <LoginModal
          key={modal}
          mode={modal}
          initialEmail={carryEmail}
          onSignedIn={onSignedIn}
          onPhase={setEntering}
          onSwitch={(next, email) => { setCarryEmail(email); setModal(next); }}
          onClose={() => { setCarryEmail(undefined); setModal(null); }}
        />
      )}
      {/* 팝업 위에 덮는다 — 기다리는 동안 팝업의 단추가 눌리지 않게 */}
      {entering && <EnterLoading phase={entering} />}
      {modal === 'language' && <LanguageModal onClose={() => setModal(null)} />}
    </ScreenChrome>
  );
}
