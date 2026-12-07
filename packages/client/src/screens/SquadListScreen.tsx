/**
 * 부대 관리 — 공격대 · 수성군 두 칸 (2026-12-02 기획자, 부대 통합 5단계 — 병영 [출진 준비] 뒤 화면).
 * 머리 판(두 칸 요약)은 아래 칸과 겹쳐 걷었다(같은 날 기획자 확정)
 *
 * ```
 * [← 도시로]            부대 관리
 * ┌ 공격대 판 ───────────────────────────────────┐
 * │ ⚔  ♚꼬마 ♜꼬마 ♟꼬마 …                  [✔] │  ← 메달(왼쪽) · 꼬마 또는 미편성 붓 획 · 정상(파란 도장) / 이슈(경고) 표(오른쪽)
 * │ [          편성하기 / 관리하기          ]   │  ← 금빛 두루마리, 바닥 명령 판 단추와 같은 크기
 * └──────────────────────────────────────────────┘
 * ┌ 수성군 판 ─ 같은 꼴 ───────────────────────────┐
 * [ 출진하기 ]   ← 옥색 두루마리. 두 칸이 다 성립해야 켜진다
 * [ 뒤로 가기 ]
 * ```
 *
 * **이슈**는 칸이 비었거나 덜 찼을 때(부대원 셋 미만 등 `validateSquad`가 막는 것) — 표가 경고로 바뀌고 [출진하기]가 꺼진다.
 * [편성하기]는 칸이 빈 때, 한 번이라도 저장한 칸(덜 찼어도)은 [관리하기] — 둘 다 그 칸의 부대 편집으로 간다.
 * (옛 줄 `SquadLine`은 2026-12-07부터 아무도 안 쓴다 — 부대 편집 맨 위 판은 병영 메인의 `ForceLine`으로 바뀌었다.)
 */

import { CmdPanel } from './CmdPanel.tsx';
import { PlaceBar } from './PlaceBar.tsx';
import { PIECE_TYPES, SQUAD_MAX, firstSquadPending, squadAt, squadRow, squadSlot, validateSquad } from '@samchess/meta';
import { legacyModeOf } from '../meta/legacyMode.ts';
import { guidesEnabled } from './guideScript.ts';
import type { PlayerProfile, Squad, SquadRole, SquadState } from '@samchess/meta';
import type { BattleMode } from '@samchess/rules';
import { currentSession } from '../meta/auth.ts';
import { pieceArtUrl } from '../ui/pieceIcon.ts';
import { placeBackdrop } from './backdrop.ts';
import { stripBackArrow } from './RankingCommon.tsx';
import { ScreenChrome } from './ScreenChrome.tsx';
import { GameIcon, ModeIcon } from './GameIcon.tsx';
import type { GameIconName } from '../ui/gameIcon.ts';
import { OfficerStand } from './OfficerArt.tsx';
import { BlinkGlow, STAND_GLOW } from './BlinkGlow.tsx';
import type { BlinkTone } from './BlinkGlow.tsx';
import { TeamStrip } from './TeamStrip.tsx';
import { t } from '../i18n/index.ts';
import { useLang } from '../i18n/useLang.ts';
import { pickOfficerNameById } from '../i18n/story.ts';


export function SquadListScreen({ profile, onBack, onOpen, onFill, onMarch }: {
  profile: PlayerProfile;
  onBack: () => void;
  /** 저장한 칸 — 그 부대의 편집으로 ([관리하기]) */
  onOpen: (id: string) => void;
  /** 빈 칸 — 그 칸의 부대원 편집으로 ([편성하기]) */
  onFill: (mode: BattleMode, role: SquadRole) => void;
  /** [출진하기] — 두 칸이 다 성립할 때만 켜진다 */
  onMarch: () => void;
}): React.JSX.Element {
  useLang();
  // 첫 편성(2026-11-13 · 11-14 공격대 먼저) — 공격대가 완성될 때까지 그 칸의 [편성하기]가 빛난다
  const cue = guidesEnabled() && firstSquadPending(profile);
  const ready = ROLES.every((role) => squadStateOf(profile, squadAt(profile, role) ?? null) === 'done');

  return (
    <ScreenChrome
      backdrop={placeBackdrop('barracks', profile.cityLevel)}
      className="scr-squads"
      account={currentSession()?.email ?? null}
    >
      <PlaceBar title={t('barracks.squads')} data={{ 'data-screen': 'squads', 'data-squad-count': profile.squads.length }} />

      <div className="place-body">
        <div className="sql-pair">
          {ROLES.map((role) => {
            const squad = squadAt(profile, role) ?? null;
            const mode = legacyModeOf(squad?.picks.length ?? SQUAD_MAX);
            const saved = !!squad && squad.picks.length > 0;
            const state = squadStateOf(profile, squad);
            const markLabel = t(state === 'done' ? 'barracks.squad.formed' : state === 'empty' ? 'barracks.squad.unformed' : 'barracks.squad.partial');
            return (
              <section key={role} className="place-panel sqd-list" data-field={`squads-${role}`}>
                <SquadStrip profile={profile} role={role} squad={squad} />
                {/* 금빛 두루마리 — 「공격대 관리」 · 「수성군 관리」. 왼쪽 끝에 부대 메달, 오른쪽 끝에 완성 · 이슈 표 (2026-12-07 기획자) */}
                <button className="btn wide sql-go" data-action={saved ? 'open' : 'fill'} data-role={role} data-state={state}
                  data-guide-cue={cue && role === 'attack' ? '' : undefined}
                  onClick={() => (squad && saved ? onOpen(squad.id) : onFill(mode, role))}>
                  <GameIcon name={ROLE_BADGE[role]} label={t(role === 'attack' ? 'barracks.force.attack' : 'barracks.squad.defense')} className="sql-go-badge" />
                  <span className="lbl">{t(role === 'attack' ? 'squads.manageAttack' : 'squads.manageDefense')}</span>
                  <span className="sql-mark sql-go-mark" data-field="mark" data-state={state} title={markLabel}>
                    <GameIcon name={state === 'done' ? 'mk-done-blue' : 'mk-warn'} label={markLabel} />
                  </span>
                </button>
              </section>
            );
          })}
        </div>

        {/* 명령 판 — [출진하기](옥색, 두 칸이 다 성립해야 켜진다) · [뒤로 가기] */}
        <CmdPanel className="sqd-acts">
          <button className="btn wide primary" data-action="march" disabled={!ready} onClick={onMarch}>
            <span className="lbl">{t('squads.march')}</span>
          </button>
          <button className="btn wide" data-action="backBottom" onClick={onBack}>
            <span className="lbl">{stripBackArrow(t('match.back'))}</span>
          </button>
        </CmdPanel>
      </div>
    </ScreenChrome>
  );
}

const ROLES = ['attack', 'defense'] as const;

/** 병영의 부대 메달 — 공격대 교차한 칼 · 수성군 투구 */
export const ROLE_BADGE: Record<SquadRole, GameIconName> = { attack: 'mode-attack-badge', defense: 'tut-next' };

/** 부대 배경 띠(`.squad-bg`) — 공격대는 야전 띠, 수성군은 공성전 띠 (2026-12-07 기획자) */
const ROLE_BACKDROP: Record<SquadRole, 'field' | 'siege'> = { attack: 'field', defense: 'siege' };

/**
 * 부대 관리의 한 칸 그림 — 출정하기 상대 상세의 적군과 같은 부대 그림 띠(`TeamStrip`). 공격대는 야전 띠 · 남군 기물,
 * 수성군은 공성전 띠 · 북군 기물. 빈 칸은 띠 위에 칸 이름 붓 획(공격대 쪽빛 · 수성군 주홍)
 */
function SquadStrip({ profile, role, squad }: { profile: PlayerProfile; role: SquadRole; squad: Squad | null }): React.JSX.Element {
  const state = squadStateOf(profile, squad);
  const row = squad && state !== 'empty' ? squadRow(profile, squad) : null;
  const members = row?.members ?? [];
  return (
    <div className="sql-row sql-strip" data-static="1" data-slot={squadSlot(role)} data-role={role}
      data-filled={state === 'empty' ? '0' : '1'} data-state={state}
      data-names={members.map((m) => pickOfficerNameById(m.officer, m.name)).join(', ')}>
      <TeamStrip members={members} bg={ROLE_BACKDROP[role]} mine={role === 'attack'} field="squadMembers">
        <span className={`frm-stroke frm-stroke-locked sql-unformed${role === 'attack' ? ' frm-stroke-attack' : ''}`} data-role={role}>
          {t(role === 'attack' ? 'squad.role.attack' : 'barracks.squad.defense')}
        </span>
      </TeamStrip>
    </div>
  );
}

/** 칸의 상태 — 부대원이 없으면 빈 칸, 성립하면 완성, 아니면 덜 참 (`squadStateAt`과 같은 셈 — 부대 편집은 저장 전의 부대를 넘긴다) */
export function squadStateOf(profile: PlayerProfile, squad: Squad | null): SquadState {
  if (!squad || squad.picks.length === 0) return 'empty';
  return validateSquad(profile, squad).ok ? 'done' : 'partial';
}

/**
 * 한 줄 — [모드 아이콘][꼬마 다섯 자리][표지]. 꼬마는 기물 차례(`PIECE_TYPES` — King · Rock · Bishop · Knight · Queen · Pawn)대로
 * 왼쪽부터 붙고, 왼쪽 앞에 제 기물 아이콘(꼬마의 반 크기)이 선다. 오른쪽 벽은 완성 표지(파란 도장) · 덜 찬 경고 표지.
 * 빈 줄은 주홍 붓 획 「미편성」(병영 현황판과 같은 문구 · 같은 획).
 * `onPress`가 없으면 눌리지 않는 판(부대 편집의 맨 위 판)이다.
 */
export function SquadLine({ profile, mode, role, squad, cue = false, onPress, badge = false }: {
  profile: PlayerProfile; mode: BattleMode; role: SquadRole; squad: Squad | null; cue?: boolean; onPress?: () => void;
  /** 부대 관리의 꼴(2026-12-02) — 왼쪽은 병영의 부대 메달, 빈 칸에도 오른쪽에 이슈(경고) 표 */
  badge?: boolean;
}): React.JSX.Element {
  const state = squadStateOf(profile, squad);
  const row = squad && state !== 'empty' ? squadRow(profile, squad) : null;
  const members = row ? PIECE_TYPES.flatMap((piece) => row.members.filter((m) => m.piece === piece)) : [];
  const names = members.map((m) => pickOfficerNameById(m.officer, m.name));
  const markLabel = t(state === 'done' ? 'barracks.squad.formed' : state === 'empty' ? 'barracks.squad.unformed' : 'barracks.squad.partial');
  const inner = (
    <>
      <span className="sql-mode">
        {badge ? <GameIcon name={ROLE_BADGE[role]} label={t(role === 'attack' ? 'barracks.force.attack' : 'barracks.squad.defense')} />
          : <ModeIcon mode={mode} foe={role === 'defense'} />}
      </span>
      {row ? (
        <span className="sql-team squad-bg" data-bg={ROLE_BACKDROP[role]}>
          {members.map((m) => {
            const glow = STAND_GLOW[m.grade];
            return (
              <span key={m.piece} className="sql-cell" data-piece={m.piece} data-grade={m.grade}>
                {/* 후광 — S급 자주 · A급 흰 별빛 · E급(황제) 금, B~D급은 없다 */}
                {glow && <BlinkGlow tone={glow} className="sqd-stand-glow" />}
                <OfficerStand officer={m.officer} title={pickOfficerNameById(m.officer, m.name)} />
                {/* 기물 — 꼬마 왼쪽 앞, 꼬마의 반 크기. 돌격대는 남군(내 편) 색, 수성군은 북군 색 (2026-11-17 기획자) */}
                <img className="sql-piece" src={pieceArtUrl(m.piece, role === 'attack')} alt={m.piece} title={m.piece} draggable={false} />
              </span>
            );
          })}
        </span>
      ) : (
        <span className="sql-fill squad-bg" data-bg={ROLE_BACKDROP[role]} data-field="empty" data-badge={badge ? '1' : undefined}>
          {/* 부대 관리의 빈 칸(한 번도 편성 안 함)은 「미편성」 대신 칸 이름 — 공격대는 쪽빛 획, 수성군은 주홍 획 그대로 (2026-12-03 기획자) */}
          <span className={`frm-stroke frm-stroke-locked sql-unformed${badge && role === 'attack' ? ' frm-stroke-attack' : ''}`} data-role={role}>
            {badge ? t(role === 'attack' ? 'squad.role.attack' : 'barracks.squad.defense') : t('barracks.squad.unformed')}
          </span>
        </span>
      )}
      {(row || badge) && (
        <span className="sql-mark" data-field="mark" data-state={state} title={state === 'partial' && row?.problem ? `${markLabel} — ${row.problem}` : markLabel}>
          <GameIcon name={state === 'done' ? 'mk-done-blue' : 'mk-warn'} label={markLabel} />
        </span>
      )}
    </>
  );
  const common = {
    className: 'sql-row', 'data-slot': squadSlot(role), 'data-mode': mode, 'data-role': role,
    'data-filled': state === 'empty' ? '0' : '1', 'data-state': state, 'data-names': names.join(', '),
  };
  if (!onPress) return <div {...common} data-static="1">{inner}</div>;
  return (
    <button
      {...common} data-action={state === 'empty' ? 'fill' : 'open'} data-guide-cue={cue ? '' : undefined} onClick={onPress}
      aria-label={names.join(', ') || t('barracks.squad.unformed')}
    >
      {inner}
    </button>
  );
}
