/**
 * 화면 머리 — 위 [도시로] + 아래 제목 명패 (2026-12-02 기획자: 팝업이 아닌 화면은 전부 같은 것).
 *
 * - **[도시로]는 언제나 메인(도시)으로 간다** — 한 걸음 뒤(부모 화면)는 바닥 명령 판의 [뒤로 가기]가 맡는다.
 *   가는 길은 `App`이 `HomeContext`로 한 번 내려 준다. 화면이 따로 넘기면(`onHome`) 그것이 이긴다 —
 *   건물 화면은 도시 바깥 보기로 돌아가고, 고치던 것이 있는 화면은 먼저 묻는다.
 * - **높이 · 크기는 화면마다 같다** — 꼴은 `style.css`의 「화면 머리」 절 하나다. 화면별로 `.place-bar` · `.place-nm`을
 *   다시 칠하지 않는다(같은 값을 열한 벌 옮겨 적던 것을 2026-12-02에 걷었다).
 * - 스모크가 좁혀 찾는 `data-*`는 `data`로 막대에, `nmData`로 명패에 싣는다.
 */
import { createContext, useContext } from 'react';
import { t } from '../i18n/index.ts';
import { stripBackArrow } from './RankingCommon.tsx';

type DataAttrs = Record<`data-${string}`, string | number | undefined>;

/** 메인(도시)으로 가는 길 — `App`이 둘러 준다. 없으면(시험 등) 단추가 아무 일도 안 한다 */
export const HomeContext = createContext<(() => void) | null>(null);

export function PlaceBar({ title, home, onHome, data, nmData, children }: {
  title: React.ReactNode;
  /** 돌아가는 단추의 글 — 없으면 [도시로]. 중원의 다섯 곳은 [중원으로]다 */
  home?: string;
  /** 넘기면 문맥의 길 대신 이것 — 건물(바깥 보기) · 고치던 것을 묻는 화면 */
  onHome?: () => void;
  data?: DataAttrs;
  nmData?: DataAttrs;
  /** 명패 밑에 덧붙는 것(드물다) */
  children?: React.ReactNode;
}): React.JSX.Element {
  const ctxHome = useContext(HomeContext);
  const go = onHome ?? ctxHome ?? undefined;
  return (
    <div className="place-bar" {...data}>
      <button className="btn ghost sm place-home" data-action="home" onClick={go}>
        {home ?? stripBackArrow(t('place.back'))}
      </button>
      <span className="place-nm" {...nmData}>{title}</span>
      {children}
    </div>
  );
}
