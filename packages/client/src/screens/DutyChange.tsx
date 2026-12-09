/**
 * 소속 변경 물음 — 이미 다른 자리(공격대 · 수성군 · 농지 파수꾼)에 선 장수를 고를 때 (2026-12-03 기획자, 2026-12-09 농지에도).
 *
 * ```
 *        [ 소속 변경 ]
 *    이미 편성된 장수입니다.
 *    현재: [소속 아이콘][기물]
 *       변경할까요?
 *     [   뒤로 가기   ]   ← 미색
 *     [   변경하기   ]    ← 옥색
 * ```
 *
 * 한 장수는 한 곳에만 선다(`officerDuty`) — 부대 편집과 농지가 같은 판을 띄운다. 실제로 빼 오는 것은 저장 문
 * (`saveSquadSlot` · `setGuards` → `releaseOfficers`)이고, 여기는 묻기만 한다. 장수 고르기 · 장수 상세보다 위에 뜬다.
 */

import type { OfficerDuty } from '@samchess/meta';
import type { PieceType } from '@samchess/rules';
import { t } from '../i18n/index.ts';
import { GameIcon } from './GameIcon.tsx';
import { stripBackArrow } from './RankingCommon.tsx';
import { ROLE_BADGE } from './SquadListScreen.tsx';
import { pieceArtUrl } from '../ui/pieceIcon.ts';

export function DutyChangeModal({ where, piece, onBack, onOk }: {
  /** 그 장수가 지금 선 자리 */
  where: OfficerDuty;
  /** 그 자리에서 맡은 기물 */
  piece: PieceType;
  onBack: () => void;
  onOk: () => void;
}): React.JSX.Element {
  return (
    <div className="modal-back sqe-dupe-back" data-modal="dupeOfficer" onClick={onBack}>
      <div className="modal mod-plank sqe-leave sqe-dupe" onClick={(e) => e.stopPropagation()}>
        <p className="modal-ttl" data-field="dupeTitle">{t('squad.dupe.title')}</p>
        <div className="row sqe-dupe-body" data-field="dupeBody">
          <span>{t('squad.dupe.body')}</span>
          <span className="sqe-dupe-now" data-field="dupeNow" data-where={where} data-piece={piece}>
            <span>{t('squad.dupe.now')}</span>
            {where === 'guard'
              ? <GameIcon name="bld-farm" label={t('place.farm')} />
              : <GameIcon name={ROLE_BADGE[where]} label={t(where === 'attack' ? 'squad.role.attack' : 'barracks.squad.defense')} />}
            {/* 수성군은 북군 색, 공격대 · 파수꾼은 남군 색(부대 관리 · 농지와 같다) */}
            <img className="frm-piece" src={pieceArtUrl(piece, where !== 'defense')} alt={piece} title={piece} draggable={false} data-field="piece" />
          </span>
          <span>{t('squad.dupe.ask')}</span>
        </div>
        <button className="btn wide" data-action="dupeBack" onClick={onBack}>
          <span className="lbl">{stripBackArrow(t('match.back'))}</span>
        </button>
        <button className="btn wide primary" data-action="dupeChange" onClick={onOk}>
          <span className="lbl">{t('squad.dupe.ok')}</span>
        </button>
      </div>
    </div>
  );
}
