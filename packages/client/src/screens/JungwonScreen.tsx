/**
 * 중원의 한 곳 (2026-12-27) — 장소를 보고 그 화면을 고른다. 다섯 곳 모두 `FieldScreen` 틀을 쓴다.
 *
 * 군막(`CampScreen`) · 옛 전장(`RuinsScreen`) · 배수진(`WavesScreen`) · 비무대(`ArenaScreen`) · 영웅결집(`RallyScreen`).
 */
import type { FieldPlaceId } from './backdrop.ts';
import type { AiBattleState, PlayerProfile } from '@samchess/meta';
import type { ArenaLink } from '../battle/arenaLink.ts';
import type { RallyLink } from '../battle/rallyLink.ts';
import { ArenaScreen } from './ArenaScreen.tsx';
import { CampScreen } from './CampScreen.tsx';
import { RallyScreen } from './RallyScreen.tsx';
import { RuinsScreen } from './RuinsScreen.tsx';
import { WavesScreen } from './WavesScreen.tsx';

export function JungwonScreen({ place, profile, onChange, onHome, onRuins, onWaves, onArena, onRally }: {
  place: FieldPlaceId; profile: PlayerProfile; onChange: (p: PlayerProfile) => void; onHome: () => void;
  /** 옛 전장으로 나간다 — 서버가 굳힌 판 */
  onRuins: (p: PlayerProfile, ai: AiBattleState) => void;
  /** 배수진으로 나간다 */
  onWaves: (p: PlayerProfile, ai: AiBattleState) => void;
  /** 비무대의 싸움이 시작됐다 — 방은 이제 전투 화면의 것이다 */
  onArena: (link: ArenaLink) => void;
  /** 영웅결집의 싸움이 시작됐다 */
  onRally: (link: RallyLink) => void;
}): React.JSX.Element {
  if (place === 'camp') return <CampScreen profile={profile} onChange={onChange} onHome={onHome} />;
  if (place === 'ruins') return <RuinsScreen profile={profile} onChange={onChange} onHome={onHome} onStart={onRuins} />;
  if (place === 'laststand') return <WavesScreen profile={profile} onHome={onHome} onStart={onWaves} />;
  if (place === 'arena') return <ArenaScreen profile={profile} onHome={onHome} onBattle={onArena} />;
  return <RallyScreen profile={profile} onChange={onChange} onHome={onHome} onBattle={onRally} />;
}
