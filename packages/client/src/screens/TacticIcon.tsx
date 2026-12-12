/**
 * 책략을 **글자 대신 그림으로** (2026-10-23 기획자 지정 — 태학 · 궁궐 장수 상세 · 레벨업 판).
 *
 * - **책략**(`TacticIcon`) — 전투 화면이 쓰는 것과 같은 책략 엠블럼(`icons/emblem-{책략 id}.png`, `ui/statusChips.ts`의 `emblemUrl`).
 *   태학 개량형(「공포+」)은 원본의 엠블럼 오른쪽 아래에 **옥색 마름모 표지**(전투 화면과 같은 그림) + 태학 레벨 색 섬광을 단다.
 * - 지원책 · 환술 학파 표식(`SchoolIcon`)은 2026-12-12에 걷었다(기획자 — 사용자에게는 뜻이 거의 없다). 그림 `icons/school-*.png`는
 *   `tools/build_ui.py`가 계속 굽는다.
 *
 * 이름은 `alt` · `title`로 남긴다 — 글자가 사라져도 읽어 주는 것과 마우스를 올린 설명은 그대로다.
 */

import type { CSSProperties } from 'react';
import { tacticById } from '@samchess/data';
import { emblemUrl } from '../ui/statusChips.ts';
import { BlinkGlow } from './BlinkGlow.tsx';
import type { BlinkTone } from './BlinkGlow.tsx';

/** 개량 표지 뒤 섬광의 색 — 태학 Lv1 초록 · Lv2 푸른 · Lv3 붉은 · Lv4 자주 · Lv5 금 (2026-12-12 기획자) */
const UPGRADE_BLINK: readonly BlinkTone[] = ['green', 'blue', 'red', 'purple', 'gold'];
export const upgradeBlink = (level: number | undefined): BlinkTone =>
  UPGRADE_BLINK[Math.min(Math.max((level ?? 1) - 1, 0), UPGRADE_BLINK.length - 1)]!;

/** 책략 엠블럼 — 개량형은 원본 그림 + 「+」 */
export function TacticIcon({ id, label, className, gloss }: {
  id: string;
  /** 읽어 주는 이름 · 마우스를 올린 설명 */
  label?: string;
  className?: string;
  /** 5초에 한 번 빛 띠가 스친다 — 수비군 설정의 엠블럼 광택(`.gpl-gloss`)과 같은 것, 엠블럼 모양 안에서만 (2026-12-12 기획자, 태학) */
  gloss?: boolean;
}): React.JSX.Element {
  const def = tacticById.get(id);
  const upgraded = !!def?.base;
  const src = emblemUrl(def?.base ?? id);
  return (
    <span className={`tac-icon${className ? ` ${className}` : ''}`} data-tactic={id} data-school={def?.school}
      data-upgraded={upgraded ? '1' : undefined} title={label}>
      <img src={src} alt={label ?? ''} draggable={false} />
      {gloss && <i className="gpl-gloss" aria-hidden="true" data-speed="slow" data-mask=""
        style={{ '--gloss-src': `url(${src})` } as CSSProperties} />}
      {/* 개량 표지 — 전투 화면과 같은 옥색 마름모(`ui/badge-upgrade.png` ← `전투-책략 개량`) 뒤에 태학 레벨 색의 섬광 (2026-12-12 기획자 — 갈색 동그라미 「+」를 갈았다) */}
      {upgraded && (
        <span className="tac-icon-plus" data-level={def.academyLevel} aria-hidden>
          <BlinkGlow tone={upgradeBlink(def.academyLevel)} className="tac-up-glow" />
          <img src="ui/badge-upgrade.png" alt="" draggable={false} />
        </span>
      )}
    </span>
  );
}
