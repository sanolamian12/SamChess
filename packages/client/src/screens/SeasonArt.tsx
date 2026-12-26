/** 시즌의 그림 — 예고 그림(없으면 끝 칸 장수로 물러난다) · 보상 한 칸 */
import { useState } from 'react';
import { itemById } from '@samchess/data';
import { ERA_ROSTERS } from '@samchess/meta';
import type { PassReward, Season } from '@samchess/meta';
import { GradeBadge } from './GradeBadge.tsx';
import { itemImage } from './itemText.ts';
import { OfficerStand } from './OfficerArt.tsx';
import { rewardItem } from './seasonText.ts';

/**
 * 예고 그림 — `public/season/preview-{갈래}.webp`(원본 `assets/Skins/{폴더}/예고/원본.png`, 3 : 2, 규약은 그림 인계 §8-9).
 * 아직 없으면 끝 칸 장수를 가운데, 그 시대 명단의 둘을 양옆에 세운다.
 */
export function SeasonPreview({ season }: { season: Season }): React.JSX.Element {
  const [failed, setFailed] = useState<string | null>(null);
  const roster = ERA_ROSTERS[season.era];
  const sides = [...roster.S, ...roster.A].filter((o) => o !== season.finale).slice(0, 2);
  return (
    <div className="sea-prev" data-field="preview" data-art={failed === season.skin ? 'stand' : 'image'} data-skin={season.skin}>
      {failed === season.skin ? (
        <>
          <OfficerStand officer={sides[0]!} className="sea-prev-side" />
          <OfficerStand officer={sides[1]!} className="sea-prev-side" />
          <OfficerStand officer={season.finale} className="sea-prev-main" />
        </>
      ) : <img key={season.skin} src={`season/preview-${season.skin}.webp`} alt="" onError={() => setFailed(season.skin)} />}
    </div>
  );
}

/** 보상 그림 한 칸 — 크기는 부르는 쪽이 정한다(정사각). 시즌 아이템 그림이 아직 없으면 물자 상자로 물러난다 */
export function RewardArt({ season, reward }: { season: Season; reward: PassReward }): React.JSX.Element {
  const [failed, setFailed] = useState(false);
  const id = rewardItem(season, reward);
  const item = id ? itemById.get(id) : undefined;
  const count = reward.kind === 'materials' || reward.kind === 'wire' ? `×${reward.count}` : reward.kind === 'grainMax' ? 'MAX' : null;
  const src = item ? (failed ? 'ui/cel-stock.png' : itemImage(item))
    : reward.kind === 'grainMax' ? 'market/grain.png' : reward.kind === 'materials' ? 'market/materials.png'
    : reward.kind === 'wire' ? 'market/wire.png' : 'market/market_card.png';
  return (
    <span className="sea-art" data-kind={reward.kind} data-pending={item && failed ? '' : undefined}>
      {reward.kind === 'officer'
        ? <OfficerStand officer={reward.officer} />
        : <img src={src} alt="" draggable={false} onError={() => setFailed(true)} />}
      {reward.kind === 'ticket' && <GradeBadge grade={reward.grade} />}
      {count && <b className="sea-art-n">{count}</b>}
    </span>
  );
}
