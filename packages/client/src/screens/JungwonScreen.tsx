/**
 * 중원의 한 곳 (2026-12-27) — 장소를 보고 그 화면을 고른다. 다섯 곳 모두 `FieldScreen` 틀을 쓴다.
 *
 * 군막(`CampScreen`) · 옛 전장(`RuinsScreen`) · 배수진(`WavesScreen`) · 비무대(`ArenaScreen`) · 영웅결집(`RallyScreen`).
 */
import type { FieldPlaceId } from './backdrop.ts';
import { useMemo } from 'react';
import type { AiBattleState, PlayerProfile } from '@samchess/meta';
import type { ArenaLink } from '../battle/arenaLink.ts';
import type { RallyLink } from '../battle/rallyLink.ts';
import { ArenaScreen } from './ArenaScreen.tsx';
import { CampScreen } from './CampScreen.tsx';
import { FieldGuideContext } from './FieldScreen.tsx';
import { RallyScreen } from './RallyScreen.tsx';
import { RuinsScreen } from './RuinsScreen.tsx';
import { WavesScreen } from './WavesScreen.tsx';

interface Props {
  place: FieldPlaceId; profile: PlayerProfile; onChange: (p: PlayerProfile) => void; onHome: () => void;
  /** 옛 전장으로 나간다 — 서버가 굳힌 판 */
  onRuins: (p: PlayerProfile, ai: AiBattleState) => void;
  /** 배수진으로 나간다 */
  onWaves: (p: PlayerProfile, ai: AiBattleState) => void;
  /** 비무대의 싸움이 시작됐다 — 방은 이제 전투 화면의 것이다 */
  onArena: (link: ArenaLink) => void;
  /** 영웅결집의 싸움이 시작됐다 */
  onRally: (link: RallyLink) => void;
  /** 옛 전장의 결과 화면에서 왔다 — 첫 승리 · 첫 패배의 안내가 본다 */
  after?: 'won' | 'lost' | undefined;
}

export function JungwonScreen(props: Props): React.JSX.Element {
  const { profile, onChange, after } = props;
  const guide = useMemo(() => ({ profile, onChange, ...(after ? { after } : {}) }), [profile, onChange, after]);
  return <FieldGuideContext.Provider value={guide}><Place {...props} /></FieldGuideContext.Provider>;
}

function Place({ place, profile, onChange, onHome, onRuins, onWaves, onArena, onRally }: Props): React.JSX.Element {
  if (place === 'camp') return <CampScreen profile={profile} onChange={onChange} onHome={onHome} />;
  if (place === 'ruins') return <RuinsScreen profile={profile} onChange={onChange} onHome={onHome} onStart={onRuins} />;
  if (place === 'laststand') return <WavesScreen profile={profile} onHome={onHome} onStart={onWaves} />;
  if (place === 'arena') return <ArenaScreen profile={profile} onHome={onHome} onBattle={onArena} />;
  return <RallyScreen profile={profile} onChange={onChange} onHome={onHome} onBattle={onRally} />;
}
