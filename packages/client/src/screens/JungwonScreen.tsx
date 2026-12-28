/**
 * 중원의 한 곳 (2026-12-27) — 장소를 보고 그 화면을 고른다. 다섯 곳 모두 `FieldScreen` 틀을 쓴다.
 *
 * 군막(`CampScreen`) · 옛 전장(`RuinsScreen`) · 배수진(`WavesScreen`) · 비무대(`ArenaScreen`)를 만들었다. 남은 영웅결집은 「무엇을 하는 곳인가」와 「아직 열리지 않았다」만 선다. 여는 차례는
 * 군막 → 옛 전장 → 배수진 → 비무대 → 영웅결집(`Design/중원_기획.md` §8) — 하나씩 제 화면으로 갈라 나간다.
 */
import { t } from '../i18n/index.ts';
import { useLang } from '../i18n/useLang.ts';
import type { FieldPlaceId } from './backdrop.ts';
import type { AiBattleState, PlayerProfile } from '@samchess/meta';
import type { ArenaLink } from '../battle/arenaLink.ts';
import { ArenaScreen } from './ArenaScreen.tsx';
import { CampScreen } from './CampScreen.tsx';
import { FieldScreen } from './FieldScreen.tsx';
import { RuinsScreen } from './RuinsScreen.tsx';
import { WavesScreen } from './WavesScreen.tsx';

export function JungwonScreen({ place, profile, onChange, onHome, onRuins, onWaves, onArena }: {
  place: FieldPlaceId; profile: PlayerProfile; onChange: (p: PlayerProfile) => void; onHome: () => void;
  /** 옛 전장으로 나간다 — 서버가 굳힌 판 */
  onRuins: (p: PlayerProfile, ai: AiBattleState) => void;
  /** 배수진으로 나간다 */
  onWaves: (p: PlayerProfile, ai: AiBattleState) => void;
  /** 비무대의 싸움이 시작됐다 — 방은 이제 전투 화면의 것이다 */
  onArena: (link: ArenaLink) => void;
}): React.JSX.Element {
  // 틀이 아니라 여기서 만든 글이라 여기서도 언어를 듣는다 — 틀의 `useLang`만으로는 판 안의 글이 옛 언어로 남는다
  useLang();
  if (place === 'camp') return <CampScreen profile={profile} onChange={onChange} onHome={onHome} />;
  if (place === 'ruins') return <RuinsScreen profile={profile} onChange={onChange} onHome={onHome} onStart={onRuins} />;
  if (place === 'laststand') return <WavesScreen profile={profile} onHome={onHome} onStart={onWaves} />;
  if (place === 'arena') return <ArenaScreen profile={profile} onHome={onHome} onBattle={onArena} />;
  return (
    <FieldScreen
      place={place}
      onHome={onHome}
      top={<p className="fplace-line" data-field="desc">{t(`field.${place}.desc`)}</p>}
      actions={<button className="btn wide" data-action="fieldBack" onClick={onHome}><span className="lbl">{t('field.gate.go')}</span></button>}
    >
      <section className="place-panel fplace-mid" data-field="notBuilt">
        <p className="fplace-line">{t('place.soon')}</p>
      </section>
    </FieldScreen>
  );
}
