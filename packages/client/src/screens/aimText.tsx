/**
 * 책략 대상 글의 그림 자리표 (2026-12-04 기획자) — 문구(`gp.aim.*`)에 `[[ally]]`처럼 적은 자리를 작은 그림으로 바꾼다.
 * 언어마다 글은 다르고 그림은 같다 — 「아군(수비군) = 붉은 기물 셋 · 적군(공격대) = 청동 기물 셋」 — 전투 순서 판의 기물 두 벌(`ui/pieces/`), King은 기물 하나, 성채는 3×3의 가운데 칸,
 * 이동 · 공격은 전투 명령 단추, HP 절반은 하트의 위쪽을 어둡게 한 그림(`tools/build_policy_icons.py`가 `icons/aim/`에 굽는다).
 */

import type { ReactNode } from 'react';
import type { SkillAim } from '@samchess/rules';
import type { StringKey } from '../i18n/index.ts';
import { t } from '../i18n/index.ts';

const AIM_ICONS = {
  ally: 'icons/aim/army-ally.png',
  foe: 'icons/aim/army-foe.png',
  allyKing: 'ui/pieces/king-foe.png',
  foeKing: 'ui/pieces/king-mine.png',
  fort: 'terrain/fort/keep-p1.png',
  depot: 'terrain/supply.png',
  move: 'ui/cmd/move.png',
  attack: 'ui/cmd/attack.png',
  hp: 'icons/stat/stat-hp.png',
  mp: 'icons/stat/stat-mp.png',
  hpHalf: 'icons/aim/hp-half.png',
} as const;

const icon = (key: string, i: number): ReactNode => {
  const src = AIM_ICONS[key as keyof typeof AIM_ICONS];
  return src ? <img key={i} className="gpl-aim-ic" data-ic={key} src={src} alt="" draggable={false} /> : `[[${key}]]`;
};

/**
 * 글을 글자 · 그림 조각으로 — 모르는 자리표는 글자 그대로 둔다(번역에 오타가 나도 화면이 비지 않게).
 * 「이동+공격」(`[[move]]+[[attack]]`)은 한 덩이로 묶어 줄이 그 사이에서 갈리지 않게 한다
 */
export function aimNodes(text: string): ReactNode[] {
  return text.split(/(\[\[move\]\]\+\[\[attack\]\]|\[\[\w+\]\])/).filter(Boolean).map((part, i) => {
    if (part === '[[move]]+[[attack]]') return <span key={i} className="gpl-aim-pair">{icon('move', 0)}+{icon('attack', 1)}</span>;
    const key = /^\[\[(\w+)\]\]$/.exec(part)?.[1];
    return key ? icon(key, i) : part;
  });
}

/**
 * 고유기술 조건 갈래의 글 (2026-12-05 기획자) — 숫자만 다른 갈래는 한 문구에 숫자를 끼운다(`depotNear2/3/5` · `lv2Foes4/3/2`), 영웅론 셋은 등급 차례를 끼운다
 */
export function skillAimText(aim: SkillAim): string {
  const m = /^(depotNear|lv2Foes)(\d)$/.exec(aim);
  if (m) return t(`gp.skAim.${m[1] as 'depotNear' | 'lv2Foes'}`, { n: Number(m[2]) });
  const h = /^hero([ESAB]{4})$/.exec(aim);
  if (h) return t('gp.skAim.hero', { order: [...h[1]!].join(' > ') });
  return t(`gp.skAim.${aim}` as StringKey);
}
