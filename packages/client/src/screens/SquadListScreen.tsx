/**
 * 부대 관리 — 공격대 · 수성군 두 칸 (2026-12-02 기획자, 부대 통합 5단계 — 병영 [출진 준비] 뒤 화면)
 *
 * ```
 * [← 도시로]            부대 관리
 * ┌ 머리 판 ─────────────────────────────────────┐
 * │ ⚔ ♟5 💪1,234        │ 🪖 ━━ 미편성 ━━        │  ← 병영의 부대 메달 + 편성이면 기물 수 · 전투력, 아니면 주홍 붓 획
 * └──────────────────────────────────────────────┘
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
 * 줄 하나(`SquadLine`)는 부대 편집의 맨 위 판이 그대로 빌린다(그쪽은 기물 아이콘 · 단 머리를 그대로 쓴다).
 */

import { PlaceBar } from './PlaceBar.tsx';
import { PIECE_TYPES, SQUAD_MAX, firstSquadPending, squadAt, squadPower, squadRow, squadSlot, validateSquad } from '@samchess/meta';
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

      {/* 머리 판 — 한 줄 두 단: 왼쪽 공격대 · 오른쪽 수성군 (2026-12-02 기획자) */}
      <section className="place-panel mkt-status sql-top" data-field="squads-status">
        {ROLES.map((role) => <SquadBrief key={role} profile={profile} role={role} />)}
      </section>

      <div className="place-body">
        <div className="sql-pair">
          {ROLES.map((role) => {
            const squad = squadAt(profile, role) ?? null;
            const mode = legacyModeOf(squad?.picks.length ?? SQUAD_MAX);
            const saved = !!squad && squad.picks.length > 0;
            return (
              <section key={role} className="place-panel sqd-list" data-field={`squads-${role}`}>
                <SquadLine profile={profile} mode={mode} role={role} squad={squad} badge />
                {/* 금빛 두루마리 — 빈 칸은 [편성하기], 한 번이라도 저장한 칸은 [관리하기] */}
                <button className="btn wide sql-go" data-action={saved ? 'open' : 'fill'} data-role={role}
                  data-guide-cue={cue && role === 'attack' ? '' : undefined}
                  onClick={() => (squad && saved ? onOpen(squad.id) : onFill(mode, role))}>
                  <span className="lbl">{t(saved ? 'squads.manage' : 'squads.form')}</span>
                </button>
              </section>
            );
          })}
        </div>

        {/* 명령 판 — [출진하기](옥색, 두 칸이 다 성립해야 켜진다) · [뒤로 가기] */}
        <section className="place-panel cmd-panel sqd-acts">
          <button className="btn wide primary" data-action="march" disabled={!ready} onClick={onMarch}>
            <span className="lbl">{t('squads.march')}</span>
          </button>
          <button className="btn wide" data-action="backBottom" onClick={onBack}>
            <span className="lbl">{stripBackArrow(t('match.back'))}</span>
          </button>
        </section>
      </div>
    </ScreenChrome>
  );
}

const ROLES = ['attack', 'defense'] as const;

/** 병영의 부대 메달 — 공격대 교차한 칼 · 수성군 투구 */
export const ROLE_BADGE: Record<SquadRole, GameIconName> = { attack: 'mode-attack-badge', defense: 'tut-next' };

/**
 * 머리 판의 한 단 — 메달 + (편성이면 기물 수 · 전투력, 비었으면 주홍 붓 획 「미편성」). 병영 부대 줄과 같은 그림 · 같은 셈
 * (전투력은 성립한 부대만 — 덜 찬 부대는 「—」)
 */
function SquadBrief({ profile, role }: { profile: PlayerProfile; role: SquadRole }): React.JSX.Element {
  const squad = squadAt(profile, role) ?? null;
  const state = squadStateOf(profile, squad);
  const power = squad && state === 'done' ? squadPower(profile, squad) : null;
  const attack = role === 'attack';
  return (
    <span className="sql-brief" data-role={role} data-state={state}>
      <GameIcon name={ROLE_BADGE[role]} label={t(attack ? 'barracks.force.attack' : 'barracks.squad.defense')} className="sql-brief-badge" />
      {state === 'empty' ? (
        <span className="frm-stroke frm-stroke-locked sql-brief-mark" data-field="unformed">{t('barracks.squad.unformed')}</span>
      ) : (
        <>
          <GameIcon name={attack ? 'mode-3v3' : 'mode-3v3-foe'} label={t('barracks.force.count')} className="sql-brief-ic" />
          <b className="sql-brief-n" data-field="count">{squad?.picks.filter((p) => p.officer).length ?? 0}</b>
          <GameIcon name="stat-power-badge" label={t('barracks.force.power')} className="sql-brief-badge sql-brief-pw" />
          <b className="sql-brief-n" data-field="power">{power === null ? '—' : power.toLocaleString()}</b>
        </>
      )}
    </span>
  );
}

/**
 * 단 머리 — 쌍칼 「돌격대」 · 투구 「수성군」, 오른쪽 표지 열 위에 열 제목 「준비」. 부대 편집의 맨 위 판도 이것을 쓴다.
 * (2026-11-17 기획자 — 「돌격대 구성」은 몽골어가 너무 길어 되돌렸다.) 머리도 줄과 같은 격자라 「준비」가 표지 바로 위에 선다
 */
export function SquadHead({ role }: { role: SquadRole }): React.JSX.Element {
  return (
    <span className="sql-head">
      <span className="sql-head-ttl">
        <img className="sql-role" src={role === 'attack' ? 'icons/battle.png' : 'icons/tutorial/next.png'} alt="" draggable={false} />
        <span className="bar-ttl" data-field="squadHead">{t(role === 'attack' ? 'barracks.squad.attack' : 'barracks.squad.defense')}</span>
      </span>
      <span className="bar-ttl sql-ready" data-field="readyHead">{t('squads.col.ready')}</span>
    </span>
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
        <span className="sql-team">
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
        <span className="sql-fill" data-field="empty" data-badge={badge ? '1' : undefined}>
          <span className="frm-stroke frm-stroke-locked sql-unformed">{t('barracks.squad.unformed')}</span>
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
