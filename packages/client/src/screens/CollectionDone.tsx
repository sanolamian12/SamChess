/**
 * 컬렉션 완성 축하 (2026-12-11 기획자, `Design/축하연출_컬렉션완성_기획안.html`) — 컬렉션 상세에서 **마지막 칸을 채운 순간** 한 번.
 *
 * 도입부는 `Celebrate`의 `collection`(5초 — 먼 둔덕의 장수를 무릎 위 종이에 붓으로 그려 내고, 종이를 펼치면 먹선이 금빛으로 번져 하얘진다).
 * 무대는 어둠 위에서 **종이가 섰던 그 자리에** 그 컬렉션의 그림이 등급 액자에 담겨 후광을 받고, 위에 「컬렉션 완성」, 아래 붓 획에 **컬렉션 이름**
 * (효과는 길어서 이름만 — 2026-12-10 기획자), 맨 아래 「화면을 터치해주세요.」.
 *
 * 액자는 등급 셋이다(2026-12-10 기획자) — 고유기술 배너 테두리 그대로(`skill-frame-*`). 그림(2.36:1)을 다 담으려고 **가운데 띠만 늘린다**(기획안 ③).
 * 검사가 거는 이름 — `data-modal="collectionDone"` · 액자 `data-field="collectionFrame"`(`data-grade`) · 이름 `data-field="collectionName"` ·
 * 누름 칸 `data-action="collectionDoneOk"`.
 */
import type { CollectionData, CollectionTier } from '@samchess/data';
import { t } from '../i18n/index.ts';
import type { BlinkTone } from './BlinkGlow.tsx';
import { Celebrate } from './Celebrate.tsx';
import { collectionTitle } from './collectionText.ts';

/** 액자 등급 — 1 금룡(realm · legend, 300점 이상) · 2 은룡(epic, 200점) · 3 동룡(rare · common, 100점 이하). 등급을 묻는 자리는 이 표 하나 */
export type CollectionFrameGrade = 1 | 2 | 3;
export const COLLECTION_FRAME_GRADE: Record<CollectionTier, CollectionFrameGrade> = {
  realm: 1, legend: 1, epic: 2, rare: 3, common: 3,
};
/** 무대 빛줄기 색 — 액자의 바탕색(자주 금룡 · 진홍 은룡 · 남색 동룡)을 따라 */
const RAYS: Record<CollectionFrameGrade, BlinkTone> = { 1: 'gold', 2: 'red', 3: 'blue' };

export function CollectionDone({ collection: c, onClose }: {
  collection: CollectionData;
  onClose: () => void;
}): React.JSX.Element {
  const grade = COLLECTION_FRAME_GRADE[c.tier];
  return (
    <Celebrate modal="collectionDone" okAction="collectionDoneOk" intro="collection" className="clc-done" tone={RAYS[grade]}
      title={t('collection.celebrate')}
      art={(
        <span className="clc-frame" data-field="collectionFrame" data-grade={grade}>
          <i className="clc-halo" />
          <img className="clc-art" src={`collections/${c.id}.jpg`} alt="" onError={(e) => { e.currentTarget.hidden = true; }} />
          <i className="clc-border" />
        </span>
      )}
      onClose={onClose}>
      <p className="lvd-row clc-name" data-field="collectionName" data-collection={c.id}><b>{collectionTitle(c)}</b></p>
    </Celebrate>
  );
}
