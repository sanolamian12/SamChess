/**
 * 머리 판 칸 나눔 — 공용 (2026-12-13 기획자, 병원 입원실에서 시작).
 *
 * 장터 · 병영 홈의 머리 판(`.place-panel.mkt-status`, 제목 바 바로 밑 · `.place-body` 밖)과 **같은 상자 · 같은 폭 · 같은 높이**에
 * 칸을 고르게 나눈다(`brd-head`). 칸마다 **아이콘은 왼쪽 벽, 값은 오른쪽 벽**이고 칸 사이에 옅은 세로선(`brd-cell + .brd-cell`).
 * 대자보 · 랭킹(`RankHead`)과 병원 입원실이 쓴다. 칸의 아이콘 크기를 바꿀 때는 그 화면의 CSS에서 `data-cell`로 고른다.
 */
import type { GameIconName } from '../ui/gameIcon.ts';
import { GameIcon } from './GameIcon.tsx';

export type HeadCell = {
  /** 칸 표지 — `data-cell`로 실린다(검사 · 화면별 아이콘 크기) */
  key: string;
  icon: GameIconName;
  /** 아이콘이 뜻하는 말 — 올리면 · 화면 낭독기에 */
  label: string;
  /** 오른쪽 벽의 값 */
  value: React.ReactNode;
  /** 아랫줄(칸 오른쪽) — 있으면 판이 두 줄이 된다 */
  sub?: React.ReactNode;
  /** 값 칸의 `data-field` — 없으면 `rank`(대자보 · 랭킹의 옛 이름) */
  valueField?: string;
};

export function HeadPanel({ cells, field, className, sub = false }: {
  cells: readonly HeadCell[];
  /** 판의 `data-field` */
  field: string;
  /** 화면별 표지 */
  className?: string;
  /** 칸마다 아랫줄을 단다(랭킹) */
  sub?: boolean;
}): React.JSX.Element {
  return (
    <section className={`place-panel mkt-status brd-head${sub ? ' brd-head-2' : ''}${className ? ` ${className}` : ''}`}
      data-field={field} data-cells={cells.length} style={{ gridTemplateColumns: `repeat(${cells.length}, minmax(0, 1fr))` }}>
      {cells.map((c) => (
        <span key={c.key} className="brd-cell" data-cell={c.key} data-mine={c.key}>
          <span className="brd-line">
            <GameIcon name={c.icon} label={c.label} />
            <b className="brd-rank" data-field={c.valueField ?? 'rank'}>{c.value}</b>
          </span>
          {sub && <span className="brd-sub" data-field="detail">{c.sub}</span>}
        </span>
      ))}
    </section>
  );
}
