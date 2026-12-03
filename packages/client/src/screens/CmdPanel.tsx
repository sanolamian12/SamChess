/**
 * 화면 바닥 명령 판 — 공용 (2026-12-03 기획자: 「버튼 수가 같으면 판 크기 · 단추 크기는 모든 화면에서 같다」).
 *
 * - **단추 하나** = 장터 메인의 [금화 충전] 판, **단추 둘** = 병영 · 궁궐 메인의 판. 단추 디자인(미색 · 옥색 · 붉은)과 글은 화면마다 달라도
 *   판 높이 · 단추 높이 · 단추 사이는 `style.css`의 「바닥 명령 판 — 공용」 절 하나가 정한다(`data-n`은 단추 수).
 * - 단추는 판의 **직계 자식**으로 넘긴다 — 감싸는 `div`를 두면 그 규칙이 안 닿는다. 단추가 아닌 것(무관 말풍선 `Say` 등)은 `extra`로.
 * - 바닥에 붙는 자리(`margin-top: auto`)는 화면의 몸통이 정한다 — 여기서 정하지 않는다.
 */
import { Children, isValidElement } from 'react';

type DataAttrs = Record<`data-${string}`, string | number | undefined>;

export function CmdPanel({ className, data, extra, children }: {
  /** 화면별 표지(`sqd-acts` 등) — 크기를 다시 칠하지 않는다 */
  className?: string;
  data?: DataAttrs;
  /** 단추가 아닌 것 — 무관 말풍선 등(판 안에 놓이지만 단추 수에 안 센다) */
  extra?: React.ReactNode;
  children: React.ReactNode;
}): React.JSX.Element {
  const n = Children.toArray(children).filter(isValidElement).length;
  return (
    <section className={`place-panel cmd-panel cmd-std${className ? ` ${className}` : ''}`} data-n={n} {...data}>
      {extra}
      {children}
    </section>
  );
}
