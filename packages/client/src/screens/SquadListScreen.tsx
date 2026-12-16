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
 */

import { CmdPanel } from './CmdPanel.tsx';
import { PlaceBar } from './PlaceBar.tsx';
import { useEffect, useState } from 'react';
import { guideSeen, healingBlocksSortie, squadAt, squadRow, squadSlot, validateSquad } from '@samchess/meta';
import { Say } from './Steward.tsx';
import { reasonText } from '../i18n/reason.ts';
import { guidesEnabled } from './guideScript.ts';
import type { PlayerProfile, Squad, SquadRole, SquadState } from '@samchess/meta';
import { currentSession } from '../meta/auth.ts';
import { placeBackdrop } from './backdrop.ts';
import { stripBackArrow } from './RankingCommon.tsx';
import { ScreenChrome } from './ScreenChrome.tsx';
import { GameIcon } from './GameIcon.tsx';
import type { GameIconName } from '../ui/gameIcon.ts';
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
  onFill: (role: SquadRole) => void;
  /** [출진하기] — 두 칸이 다 성립할 때만 켜진다 */
  onMarch: () => void;
}): React.JSX.Element {
  useLang();
  const doneOf = (role: SquadRole): boolean => squadStateOf(profile, squadAt(profile, role) ?? null) === 'done';
  const formed = ROLES.every(doneOf);
  // 다음에 누를 곳 — 공격대 → 수성군 → [출진하기](출정 화면을 처음 볼 때까지) (2026-12-16 기획자. 그전에는 공격대까지만)
  const cue = !guidesEnabled() ? null : !doneOf('attack') ? 'attack' : !doneOf('defense') ? 'defense'
    : guideSeen(profile, 'sortie.intro') ? null : 'march';
  // 입원한 장수가 있는 공격대는 출진하지 못한다(2026-12-14 기획자) — 치료(1분)가 끝나면 저절로 풀리게 시각을 흘린다.
  // 무관이 까닭을 말하고, 빼고 다른 장수로 채울지 기다릴지는 사람이 고른다
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 5_000);
    return () => window.clearInterval(id);
  }, []);
  const healing = healingBlocksSortie(profile, (squadAt(profile, 'attack')?.picks ?? []).map((p) => p.officer), now);
  const ready = formed && healing.ok;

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
            const saved = !!squad && squad.picks.length > 0;
            const state = squadStateOf(profile, squad);
            const markLabel = t(state === 'done' ? 'barracks.squad.formed' : state === 'empty' ? 'barracks.squad.unformed' : 'barracks.squad.partial');
            return (
              <section key={role} className="place-panel sqd-list" data-field={`squads-${role}`}>
                <SquadStrip profile={profile} role={role} squad={squad} />
                {/* 금빛 두루마리 — 「공격대 관리」 · 「수성군 관리」. 왼쪽 끝에 부대 메달, 오른쪽 끝에 완성 · 이슈 표 (2026-12-07 기획자) */}
                <button className="btn wide sql-go" data-action={saved ? 'open' : 'fill'} data-role={role} data-state={state}
                  data-guide-cue={cue === role ? '' : undefined}
                  onClick={() => (squad && saved ? onOpen(squad.id) : onFill(role))}>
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
        <CmdPanel className="sqd-acts" extra={
          <Say text={formed && !healing.ok ? reasonText(healing) : null} who="army" level={profile.cityLevel} name="marchHealing" code={healing.ok ? undefined : healing.code} />
        }>
          <button className="btn wide primary" data-action="march" data-guide-cue={cue === 'march' && ready ? '' : undefined} disabled={!ready} data-blocked={formed && !healing.ok ? healing.code : undefined} onClick={onMarch}>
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
