/**
 * 태학 연구 완료 — 축하 화면 (GDD §5.12, 2026-09-22 기획자 지정 · 2026-11-20 공용 축하 화면 `Celebrate`로).
 *
 * **태학 안에서만** 뜬다 (2026-12-13 기획자 — 대장간과 같은 걸음). 태학 밖에서 끝나면 학사가 「태학으로 와 주세요」라고
 * 부르고(`AcademyCall`, `academySeen.ts`), 태학에 들어오면 이 7초 축하가 뜬다. 그전에는 `App.tsx`가 어느 화면에서든 띄워
 * 농지 안에 있다가도 갑자기 축하가 떴다. 무엇이 끝났는지는 서버가 `academy.notice`에 적어 두고,
 * 화면을 누르면 `POST /academy/ack`로 비운다 — 오프라인 중에 끝나도, 다른 기기로 들어와도 한 번은 뜬다.
 *
 * 꼴은 대장간 연구 완료(`ForgeScreen`)와 같다 — 두루마리(`ui/scroll.png`) 위에 개량된 책략의 엠블럼이 내려찍히고,
 * 아래는 연구마다 붓선 한 줄 「Lv1 증폭+」뿐이다. 붓선의 색은 연구 레벨(옥색 · 쪽빛 · 주홍 · 짙은 자주 · 금, `data-level`).
 * 글꼴은 태학 화면(`.scr-building-academy`의 명조)을 물려받는다 — 그래서 태학 안에 그린다.
 */

import { upgradeDef } from '@samchess/meta';
import type { PlayerProfile } from '@samchess/meta';
import { pickTacticName } from '../i18n/story.ts';
import { t } from '../i18n/index.ts';
import { useLang } from '../i18n/useLang.ts';
import { TacticIcon } from './TacticIcon.tsx';
import { Celebrate } from './Celebrate.tsx';

export function AcademyNotice({ profile, onOk }: {
  profile: PlayerProfile;
  onOk: () => void;
}): React.JSX.Element | null {
  useLang();
  const items = (profile.academy?.notice ?? []).map((id) => upgradeDef(id)).filter((d) => !!d);
  if (items.length === 0) return null;
  // 둘 이상 끝났으면(오프라인 중 · 되돌린 뒤의 즉시 연구) 엠블럼은 첫 것, 붓선 줄은 전부
  return (
    <Celebrate
      key={items.map((d) => d.id).join('+')}   // 다른 알림이 이어 오면 새로 그린다(닫히는 중인 화면을 재사용하지 않게)
      modal="academyNotice"
      intro="academy"
      okAction="academyNoticeOk"
      className="acd-cel"
      tone="plain"
      title={t('academy.notice.title')}
      art={<img className="cel-art-img" src="ui/scroll.png" alt="" />}
      badge={<TacticIcon id={items[0]!.id} className="acd-cel-emblem" />}
      onClose={onOk}
    >
      {items.map((up) => (
        <p key={up.id} className="lvd-row acd-done-row" data-field="doneItem" data-tactic={up.id} data-level={up.academyLevel}>
          <b>{up.academyLevel !== undefined && `Lv${up.academyLevel} `}{pickTacticName(up)}</b>
        </p>
      ))}
    </Celebrate>
  );
}
