/**
 * 중원 다섯 곳의 공용 화면 틀 (2026-12-27 기획자, `Design/중원_기획.md` §3) — 싸움에 들어가기 직전까지는 다섯 곳이 모두 같은 폼이다.
 * ```
 *   머리      [중원으로] + 제목 명패          PlaceBar
 *   상단 판   지금 상태 한 줄 요약             top      (제목 바 바로 밑, 장터 · 병영 홈의 현황판과 같은 상자)
 *   중간 판   목록이나 내용                    children (`.place-panel`을 넘긴다 — 여럿이어도 된다)
 *   하단 판   단추, 이름만                     actions  CmdPanel
 * ```
 * - 화면은 **장소만** 넘긴다 — 배경은 틀이 장소와 시각을 보고 고른다. 다섯 곳 모두 야외라 낮 · 황혼 · 밤을 탄다.
 * - 들어오고 나가는 모션은 `App`의 `enterWithIntro` · `goMain`이 건물과 같은 길(`introFrames`)로 한다.
 * - 화풍은 병영의 부대 관리(`scr-squads`)를 그대로 입는다. 이 틀만의 규칙은 `.scr-fplace`로 적는다(`scr-field`는 중원 메인의 것).
 */
import { createContext, useContext, useState } from 'react';
import { guideCue, pendingGuide } from '@samchess/meta';
import type { GuideContext, GuideScreen, PlayerProfile } from '@samchess/meta';
import { currentSession } from '../meta/auth.ts';
import { t } from '../i18n/index.ts';
import { useLang } from '../i18n/useLang.ts';
import { currentBand, fieldPlaceBackdrop } from './backdrop.ts';
import type { FieldPlaceId } from './backdrop.ts';
import { CmdPanel } from './CmdPanel.tsx';
import { PlaceBar } from './PlaceBar.tsx';
import { ScreenChrome } from './ScreenChrome.tsx';
import { ScreenGuide } from './useGuide.tsx';

/** 중원의 안내가 읽고 적는 계정 (2026-12-31) — `JungwonScreen`이 넣는다. `after`는 옛 전장에서 방금 끝난 판의 결말 */
export const FieldGuideContext = createContext<{ profile: PlayerProfile; onChange: (p: PlayerProfile) => void; after?: GuideContext['after'] } | null>(null);

export function FieldScreen({ place, guide, title, top, actions, layer, onHome, children }: {
  place: FieldPlaceId;
  /** 이 쪽에 서는 안내 — 상대가 기다리는 대기실처럼 말하지 않을 곳은 안 넘긴다 */
  guide?: GuideScreen;
  /** 명패의 글 — 없으면 장소 이름. 대기실은 방 제목을 넘긴다 */
  title?: string;
  /** 상단 판의 내용. 없으면 판을 안 세운다 */
  top?: React.ReactNode;
  /** 하단 판의 단추들 — `CmdPanel`의 직계 자식이 된다. 없으면 판을 안 세운다 */
  actions?: React.ReactNode;
  /** 팝업 · 축하 무대 — 몸통 밖, 화면 전체 위에 뜬다 */
  layer?: React.ReactNode;
  /** 중원 메인으로 */
  onHome: () => void;
  children: React.ReactNode;
}): React.JSX.Element {
  useLang();
  // 들어온 때의 시간대로 머문다 — 메인과 같다. 머무는 동안 그림이 갈리지 않는다
  const [band] = useState(currentBand);
  const told = useContext(FieldGuideContext);
  return (
    <ScreenChrome backdrop={fieldPlaceBackdrop(place, band)} className={`scr-squads scr-fplace scr-fplace-${place}`} account={currentSession()?.email ?? null}>
      <PlaceBar title={title ?? t(`field.${place}`)} home={t('field.gate.go')} onHome={onHome} data={{ 'data-screen': 'field', 'data-field-place': place }} />
      {top && <section className="place-panel mkt-status fplace-top" data-field="fieldTop">{top}</section>}
      <div className="place-body">
        {children}
        {actions && <CmdPanel>{actions}</CmdPanel>}
      </div>
      {layer}
      {guide && told && (
        <ScreenGuide profile={told.profile} onChange={told.onChange} screenKey={guide} cue={guideCue(told.profile, guide)}
          pending={pendingGuide(told.profile, guide, told.after ? { after: told.after } : {})} />
      )}
    </ScreenChrome>
  );
}
