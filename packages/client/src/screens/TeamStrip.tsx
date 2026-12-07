/**
 * 부대 그림 띠 (2026-12-07 기획자) — 장수가 최대 다섯 서는 한 줄. 출정하기 상대 상세의 적군과 병영 부대 관리의 공격대 · 수성군이
 * **같은 꼴**로 그린다. 바탕은 부대 배경 띠(`.squad-bg` — 야전 `squad-field` · 공성전 `squad-siege`, 가장자리는 화면이 흐린다),
 * 칸마다 꼬마(등급 후광) · 왼쪽 앞에 기물 · 오른쪽 앞에 레벨 배지. 칸은 기물 차례(`PIECE_TYPES`)대로 왼쪽부터 붙는다.
 * 비어 있으면 `children`(예: 「미편성」 붓 획)을 띠 가운데에 둔다.
 */
import { PIECE_TYPES } from '@samchess/meta';
import type { OfficerId, PieceType } from '@samchess/rules';
import { BlinkGlow, STAND_GLOW } from './BlinkGlow.tsx';
import { LevelBadge } from './LevelBadge.tsx';
import { OfficerStand } from './OfficerArt.tsx';
import { pieceArtUrl } from '../ui/pieceIcon.ts';
import { pickOfficerNameById } from '../i18n/story.ts';

export interface StripMember { piece: PieceType; officer: OfficerId; name: string; grade: string; level: number }

export function TeamStrip({ members, bg, mine, field, children }: {
  members: readonly StripMember[];
  /** 띠 그림 — 야전(공격대 · 야전 상대) · 공성전(수성군 · 공성전 상대) */
  bg: 'field' | 'siege';
  /** 기물 색 — 남군(내 공격대) 푸른 · 북군(상대 · 수성군) 붉은 */
  mine: boolean;
  field?: string;
  children?: React.ReactNode;
}): React.JSX.Element {
  const ordered = PIECE_TYPES.flatMap((piece) => members.filter((m) => m.piece === piece));
  return (
    <div className="tms squad-bg" data-bg={bg} data-field={field} data-n={ordered.length}>
      {ordered.length === 0 && children !== undefined
        ? <span className="tms-empty">{children}</span>
        : ordered.map((m) => {
          const glow = STAND_GLOW[m.grade];
          return (
            <span key={m.piece} className="tms-cell" data-piece={m.piece} data-officer={m.officer} data-level={m.level} data-grade={m.grade}>
              {glow && <BlinkGlow tone={glow} className="sqd-stand-glow" />}
              <OfficerStand officer={m.officer} title={pickOfficerNameById(m.officer, m.name)} />
              <img className="tms-piece" src={pieceArtUrl(m.piece, mine)} alt={m.piece} title={m.piece} draggable={false} data-field="piece" />
              <LevelBadge level={m.level} />
            </span>
          );
        })}
    </div>
  );
}
