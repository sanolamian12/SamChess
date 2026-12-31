/** 시즌의 그림 — 의상 입은 세 장수 · 이벤트 창의 장면 · 시대 그림 · 보상 한 칸 */
import { useState } from 'react';
import { itemById, officerById } from '@samchess/data';
import type { SkinId } from '@samchess/data';
import type { OfficerId } from '@samchess/rules';
import { seasonCards } from '@samchess/meta';
import type { EraNo, EventCard, PassReward, Season } from '@samchess/meta';
import type { Lang } from '../i18n/index.ts';
import { BlinkGlow, officerBlink } from './BlinkGlow.tsx';
import { itemImage } from './itemText.ts';
import { OfficerStand } from './OfficerArt.tsx';
import { rewardItem } from './seasonText.ts';

/** 의상 장수를 크게 뜬 갈래(`tools/build_season_art.py` → `public/season/{갈래}/`). 없는 갈래는 판 위 꼬마로 물러난다. `bg`는 배경 그림이 왔는가 */
const SEASON_ART: Partial<Record<SkinId, { bg: boolean }>> = { samguk: { bg: true } };

/** 시대마다 그림 하나 — 컬렉션 두루마리의 수묵(`public/collections/`)에서 그 시대를 대표하는 장면 */
const ERA_ART: Record<EraNo, string> = {
  1: 'hwang-geon-jeok-to-beol', 2: 'heon-je-ui-dong-gwi', 3: 'gwan-do-dae-jeon', 4: 'jeok-byeok-dae-jeon', 5: 'jeong-gun-san', 6: 'i-reung-dae-jeon', 7: 'o-jang-won',
};
export const eraArt = (s: Pick<Season, 'era'>): string => `collections/${ERA_ART[s.era]}.jpg`;

/** 이벤트 창 장 이름의 붓글씨(`tools/build_event.py` → `public/season/title/`) — 안 온 언어 · 글자가 틀린 줄은 `null`이고 붓 글꼴로 물러난다 */
const TITLE_LANGS: ReadonlySet<Lang> = new Set<Lang>(['ko', 'en', 'es_419', 'it', 'ja', 'mn', 'zh_Hans', 'zh_Hant']);
/** 몽골어 「Тусгай」의 й가 ú로 쓰였다 */
const TITLE_WRONG: ReadonlySet<string> = new Set(['mn-sports']);
export function eventTitleArt(lang: Lang, kind: EventCard['kind']): string | null {
  const name = `${lang}-${kind}`;
  return TITLE_LANGS.has(lang) && !TITLE_WRONG.has(name) ? `season/title/${name}.png` : null;
}

/** 홍보의 세 장수 — 유료 길의 S급 셋(끝 칸이 가운데) */
export const seasonHeroes = (season: Season): readonly [OfficerId, OfficerId, OfficerId] => {
  const c = seasonCards(season);
  return [c.paid12!, season.finale, c.paid17!];
};

/** 의상을 입고 선 세 장수 — 이벤트 창과 유료 칸 여는 창. `halo`면 등급 후광을 받는다 */
export function SeasonHeroes({ season, halo = false }: { season: Season; halo?: boolean }): React.JSX.Element {
  const drawn = SEASON_ART[season.skin] !== undefined;
  return (
    <span className="sea-heroes" data-skin={season.skin} data-art={drawn ? 'outfit' : 'stand'}>
      {seasonHeroes(season).map((o, i) => (
        <span key={o} className="sea-hero" data-officer={o} data-main={i === 1 ? '' : undefined}>
          {halo && <BlinkGlow tone={officerBlink(officerById.get(o)!.grade)} className="sea-hero-halo" />}
          {drawn ? <img src={`season/${season.skin}/${o}.webp`} alt="" draggable={false} /> : <OfficerStand officer={o} />}
        </span>
      ))}
    </span>
  );
}

/** 이벤트 창의 장면 — 시즌 배경 앞에 세 장수. 배경 그림이 아직 없으면 노을빛 바탕 */
export function SeasonPreview({ season }: { season: Season }): React.JSX.Element {
  return (
    <div className="sea-prev" data-field="preview" data-skin={season.skin}
      style={SEASON_ART[season.skin]?.bg ? { backgroundImage: `url(season/${season.skin}/bg.jpg)` } : undefined}>
      <SeasonHeroes season={season} />
    </div>
  );
}

/** 메인의 둥근 배지 — 끝 칸 장수의 얼굴 · 상반신 */
export function SeasonBadge({ season }: { season: Season }): React.JSX.Element {
  return (
    <span className="sea-badge" aria-hidden="true">
      {SEASON_ART[season.skin] ? <img src={`season/${season.skin}/badge.webp`} alt="" /> : <OfficerStand officer={season.finale} />}
    </span>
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
      {count === 'MAX' ? <img className="sea-art-max" src="season/ui/pass-max.png" alt="MAX" draggable={false} /> : count && <b className="sea-art-n">{count}</b>}
    </span>
  );
}
