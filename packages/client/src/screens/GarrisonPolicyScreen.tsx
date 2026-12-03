/**
 * 수비군 설정 (2026-10-30, GDD §8.8 「단계 6에서 정한 것」 · pptx 119~123쪽) — 부대 현황의 [수비군 설정]
 *
 * ```
 * [← 부대 현황]        수비군 설정
 * ┌ 초전박살 (3vs3) ─────────────────────────┐
 * │ [ 행동 ]  [ 책략 ]  [ 고유기술 ]             │
 * │ 방침은 공격하는 쪽에 보이지 않는다.           │
 * └─────────────────────────────────────────┘
 * ┌ 탭의 판 ────────────────────────────────┐
 * │ 행동: 기물 · 장수 · [수성 ▾] (설명 한 줄)     │
 * │ 책략: 순위 · 장수 · 사용 조건 · 책략 · 대상 · 확률 (한 쪽 다섯, 최대 20줄)
 * │       [위로] [아래로] [삭제]  [방침 추가]  [방침 초기화]
 * │ 고유기술: 순위 · 고유기술(장수) · 사용 조건                │
 * └─────────────────────────────────────────┘
 * [ 저장 ]
 * ```
 *
 * **규칙은 meta · rules가 낸다** — 고를 수 있는 행동(`stancesFor`), 기본 방침(`effectivePolicy`), 쓸 수 없는 줄
 * (`tacticRuleUsable` · `skillRuleUsable`), 다듬기 · 저장(`setSquadPolicy`). 화면은 고친 것을 들고 있다가 [저장]에 넘긴다.
 * 손대지 않은 칸은 넘기지 않는다 — 그래야 기본이 그때그때 따라온다(레벨업으로 배운 책략이 저절로 든다).
 */

import { HomeContext, PlaceBar } from './PlaceBar.tsx';
import { CmdPanel } from './CmdPanel.tsx';
import { useContext, useMemo, useRef, useState } from 'react';
import { combatantById, officerById, skillById, tacticById } from '@samchess/data';
import {
  acknowledgePolicyTactics, defaultPolicy, effectivePolicy, garrisonOf, newPolicyTactics, officerPolicyTactics, setSquadPolicy, skillRuleUsable, skillsTabOpen, squadPolicyTactics,
  tacticRuleUsable, tacticsTabOpen, garrisonMissionPending, isGarrison, pendingGuide,
} from '@samchess/meta';
import { guidesEnabled } from './guideScript.ts';
import { useGuide } from './useGuide.tsx';
import { PIECE_TYPES, deployCells } from '@samchess/meta';
import type { PlayerProfile, Squad, SquadCell, SquadPolicyDraft } from '@samchess/meta';
import { CHANCE_STEPS, MAX_TACTIC_RULES, POLICY_ROUTES, ROUTE_STANCES, SIEGE_DEFENDER, SKILL_CONDITIONS, STANCE_ORDER, TACTIC_CONDITIONS, stancesFor } from '@samchess/rules';
import type {
  DefenseStance, OfficerId, PieceType, PolicyRoute, SkillCondition, SkillRule, TacticCondition, TacticId, TacticRule,
} from '@samchess/rules';
import { currentSession } from '../meta/auth.ts';
import { placeBackdrop } from './backdrop.ts';
import { PageArrow } from './PageArrow.tsx';
import { BlinkGlow, STAND_GLOW } from './BlinkGlow.tsx';
import { cellName } from '../ui/eventText.ts';
import { pieceArtUrl } from '../ui/pieceIcon.ts';
import { gameIconUrl } from '../ui/gameIcon.ts';
import type { GameIconName } from '../ui/gameIcon.ts';
import { PolicyRouteMap } from './PolicyRouteMap.tsx';
import { useAllLangLayout } from './useAllLangLayout.ts';
import { ScreenChrome } from './ScreenChrome.tsx';
import { OfficerStand } from './OfficerArt.tsx';
import { t } from '../i18n/index.ts';
import { squadText } from './squadText.ts';
import { useLang } from '../i18n/useLang.ts';
import { pickOfficerNameById, pickSkillName, pickTacticNameById } from '../i18n/story.ts';

type Tab = 'stance' | 'tactic' | 'skill';
const TABS: readonly Tab[] = ['stance', 'tactic', 'skill'];
/** 장수 하나씩 보는 판의 책략 한 쪽 줄 수 (2026-12-03) — 조건 글이 긴 언어(포르투갈어 · 몽골어)에서 줄이 석 줄로 접혀도 들도록 모든 언어 둘 */
const TACTIC_PAGE = 2;

const officerName = (id: OfficerId): string => pickOfficerNameById(id, officerById.get(id)?.name ?? id);
const tacticName = (id: TacticId): string => pickTacticNameById(id, tacticById.get(id)?.name ?? id);
const skillOf = (officer: OfficerId) => skillById.get(combatantById.get(officer)?.uniqueSkill ?? '');
/**
 * 행동 아이콘 — 전용 메달 다섯(2026-12-03, 주문서 `Design/수비방침_행동아이콘_프롬프트.html` → `tools/build_policy_icons.py`).
 * 수성 성문을 닫은 망루 · 호위 큰 방패 뒤의 장수 · 점령 깃발 꽂힌 군량고 · 진군 걷는 장수 · 암살 왕관을 찌른 단검
 */
const STANCE_ICON: Record<DefenseStance, GameIconName> = {
  hold: 'stance-hold', escort: 'stance-escort', occupy: 'stance-occupy', advance: 'stance-advance', assassinate: 'stance-assassinate',
};
const isIllusion = (id: TacticId): boolean => tacticById.get(id)?.school === 'illusion';

/** 고르는 판 하나 — 행동 · 조건 · 확률 · 추가 걸음이 같은 틀을 쓴다 */
type Picker =
  | { kind: 'stance'; piece: PieceType; officer: OfficerId }
  | { kind: 'tacticWhen'; index: number }
  | { kind: 'chance'; index: number }
  | { kind: 'skillWhen'; index: number }
  | { kind: 'addTactic'; step: 'caster' | 'tactic' | 'when' | 'chance'; caster?: OfficerId | null; tactic?: TacticId; when?: TacticCondition }
  | { kind: 'addSkill'; step: 'officer' | 'when'; officer?: OfficerId }
  | { kind: 'leave' };

export function GarrisonPolicyScreen({ profile, squad, deploy, onBack, onHome, onChange, onSaved }: {
  profile: PlayerProfile;
  squad: Squad;
  /** 카드 좌표 — 부대 편집의 저장 흐름에서 막 정한(아직 저장 전) 배치. 없으면 저장된 배치 */
  deploy?: SquadCell[];
  onBack: () => void;
  /** 머리의 [도시로] — 부대 편집 안에서 열리면 편집기가 넘긴다(그쪽이 묻는다). 없으면 문맥의 길 */
  onHome?: () => void;
  /** 저장한 계정 — 저장은 계정 큐가 보낸다(부대는 클라이언트 소유) */
  onChange: (next: PlayerProfile) => void;
  /**
   * 부대 편집의 저장 흐름으로 들어왔다(2026-12-03 기획자) — [저장]이 고친 데 없이도 켜지고, 누르면 방침을 얹은 계정을 이리로 넘긴다
   * (부대 편집이 부대 · 배치 · 방침을 한 번에 저장한다). 없으면 예전처럼 `onChange`
   */
  onSaved?: (next: PlayerProfile) => void;
}): React.JSX.Element {
  useLang();
  const base = useMemo(() => effectivePolicy(profile, squad), [profile, squad]);
  const [tab, setTab] = useState<Tab>('stance');
  const [stances, setStances] = useState(base.stances);
  const [routes, setRoutes] = useState<Partial<Record<PieceType, PolicyRoute>>>(base.routes ?? {});
  const [tactics, setTactics] = useState<TacticRule[]>(base.tactics);
  const [skills, setSkills] = useState<SkillRule[]>(base.skills);
  /** 칸마다 무엇을 넘길지 — 손대지 않음 · 고침 · 초기화(기본으로) */
  const [dirty, setDirty] = useState<Record<Tab, 'clean' | 'edit' | 'reset'>>({ stance: 'clean', tactic: 'clean', skill: 'clean' });
  const [sel, setSel] = useState<number | null>(null);
  const [page, setPage] = useState(0);
  const [picker, setPicker] = useState<Picker | null>(null);
  const [saved, setSaved] = useState(false);

  const tacticOpen = tacticsTabOpen(profile, squad);
  const skillOpen = skillsTabOpen(squad);
  const open: Record<Tab, boolean> = { stance: true, tactic: tacticOpen, skill: skillOpen };
  const anyDirty = TABS.some((k) => dirty[k] !== 'clean');

  /*
   * 수비군 설정 미션 (2026-11-13 기획자) — 3인팀 수비군의 방침을 아직 저장하지 않았으면 무관이 「첫 기물의 행동을 바꿔 보라」 →
   * 「[저장]」 → 「준비 끝 · 5인팀은 직접」으로 이끈다. 표지는 첫 기물의 행동 단추 → [저장]. 고르는 판이 떠 있는 동안 말은 미룬다
   */
  const [guidesOn] = useState(guidesEnabled);
  const missionSquad = isGarrison(profile, squad);
  const mission = guidesOn && missionSquad && garrisonMissionPending(profile);
  const guide = useGuide(
    profile, onChange,
    picker !== null ? null : pendingGuide(profile, 'garrison', { squad: missionSquad, dirty: anyDirty, saved }),
    `garrison-${squad.id}`,
  );
  const touch = (k: Tab, how: 'edit' | 'reset' = 'edit'): void => { setDirty((d) => ({ ...d, [k]: how })); setSaved(false); };

  const goTab = (k: Tab): void => { setTab(k); setSel(null); setPage(0); };

  const save = (): void => {
    const draft: SquadPolicyDraft = {};
    if (dirty.stance !== 'clean') {
      draft.stances = dirty.stance === 'reset' ? null : stances;
      draft.routes = dirty.stance === 'reset' ? null : routes;   // 길은 행동 칸과 함께 저장된다
    }
    if (dirty.tactic !== 'clean') draft.tactics = dirty.tactic === 'reset' ? null : tactics;
    if (dirty.skill !== 'clean') draft.skills = dirty.skill === 'reset' ? null : skills;
    if (onSaved) { onSaved(setSquadPolicy(profile, squad.id, draft)); return; }
    onChange(setSquadPolicy(profile, squad.id, draft));
    setDirty({ stance: 'clean', tactic: 'clean', skill: 'clean' });
    setSaved(true);
  };

  /*
   * 장수 하나씩 (2026-12-03 기획자) — 머리 판의 장수 카드(최대 다섯, 기물 · 좌표)를 누르면 가운데 판이 그 장수의 방침이 된다.
   * 가운데 판은 양옆 꺾쇠로 [행동] → [책략] → [고유기술] → [행동]… 돈다(왼쪽은 거꾸로).
   *
   * - 책략: 이 장수에게 걸리는 줄 — 이 장수가 쓰는 줄 + 「누구든지」 줄 중 이 장수가 쓸 수 있는 책략. 차례는 계정 방침의 한 줄 그대로라
   *   [위로] · [아래로]는 **이 장수에게 보이는 이웃 줄과** 자리를 바꾼다. 「누구든지」 줄을 지우면 이 장수만 빠진다 — 쓸 수 있는 다른
   *   장수에게는 그 장수 이름의 줄로 풀어 같은 자리에 남긴다(엔진은 그 장수가 쓸 수 있는 줄만 보므로 다른 장수의 판은 같다).
   *   더하면 이 장수가 쓰는 줄이다.
   * - 고유기술: 한 장수에 한 줄 — 사용 조건 · 순위(SP를 먼저 쓰는 차례, 부대 전체에서 몇 번째) · 넣기 / 빼기
   */
  const roster = PIECE_TYPES.flatMap((pc) => squad.picks.filter((x) => x.piece === pc));
  const cells = deploy ?? deployCells(squad, SIEGE_DEFENDER);
  const [whoIdx, setWhoIdx] = useState(0);
  const who = roster[Math.min(whoIdx, roster.length - 1)]!;
  const canUse = (o: OfficerId, id: TacticId): boolean => officerPolicyTactics(profile, o).includes(id);
  /** 이 장수에게 걸리는 책략 줄 — 계정 방침에서의 자리(번호) */
  const mine = tactics.flatMap((r, i) => (r.caster === who.officer || (r.caster === null && canUse(who.officer, r.tactic)) ? [i] : []));
  const pickWho = (k: number): void => { setWhoIdx(k); setSel(null); setPage(0); };
  const turn = (d: -1 | 1): void => goTab(TABS[(TABS.indexOf(tab) + d + TABS.length) % TABS.length]!);

  const moveSel = (delta: -1 | 1): void => {
    if (sel === null) return;
    const k = mine.indexOf(sel);
    const to = mine[k + delta];
    if (to === undefined) return;
    const next = [...tactics];
    [next[sel], next[to]] = [next[to]!, next[sel]!];
    setTactics(next); touch('tactic');
    setSel(to);
    setPage(Math.floor((k + delta) / TACTIC_PAGE));
  };
  const removeSel = (): void => {
    if (sel === null) return;
    const r = tactics[sel]!;
    const keep = r.caster === null
      ? squad.picks.filter((x) => x.officer !== who.officer && canUse(x.officer, r.tactic)).map((x) => ({ ...r, caster: x.officer }))
      : [];
    setTactics([...tactics.slice(0, sel), ...keep, ...tactics.slice(sel + 1)]); touch('tactic');
    setSel(null);
  };
  const reset = (): void => {
    const fresh = defaultPolicy(profile, squad);
    if (tab === 'tactic') setTactics(fresh.tactics); else setSkills(fresh.skills);
    touch(tab, 'reset');
    setSel(null);
    setPage(0);
  };
  const skillAt = skills.findIndex((r) => r.officer === who.officer);
  const moveSkill = (delta: -1 | 1): void => {
    const to = skillAt + delta;
    if (skillAt < 0 || to < 0 || to >= skills.length) return;
    const next = [...skills];
    [next[skillAt], next[to]] = [next[to]!, next[skillAt]!];
    setSkills(next); touch('skill');
  };

  const pageCount = Math.max(1, Math.ceil(mine.length / TACTIC_PAGE));
  const current = Math.min(page, pageCount - 1);
  const custom = (k: 'tactic' | 'skill'): boolean =>
    dirty[k] === 'edit' || (dirty[k] === 'clean' && !!(k === 'tactic' ? squad.policy?.tactics : squad.policy?.skills));
  const hasTactics = officerPolicyTactics(profile, who.officer).length > 0;
  const skill = skillOf(who.officer);
  // ── 행동 판 ──
  const st = stances[who.piece] ?? (who.piece === 'King' ? 'hold' : 'advance');
  const firstOther = stancesFor(who.piece).find((c) => c !== st);
  const stanceRouted = ROUTE_STANCES.includes(st);
  const route: PolicyRoute = routes[who.piece] ?? 'C';
  const setRoute = (r: PolicyRoute): void => { setRoutes({ ...routes, [who.piece]: r }); touch('stance'); };
  /** 저장될 이름 — 길이 있는 행동이면 「점령-L」, 아니면 「수성」 */
  // 저장될 이름(「점령-좌」 · 「Seize-L」) — 길 글자는 단추와 같은 말(한국어 좌 · 중 · 우, 한자권 左 · 中 · 右, 나머지 L · C · R)
  const codeOf = (c: DefenseStance, r: PolicyRoute | null): string => `${t(`gp.stance.${c}`)}${r ? `-${t(`gp.route.${r}`)}` : ''}`;
  const stanceCode = codeOf(st, stanceRouted ? route : null);
  // 붓 획의 폭은 다섯 행동 × 길 × 열 언어 가운데 가장 긴 이름에 맞춘다(2026-12-03 기획자 — 무엇을 골라도 획 길이가 그대로) — 숨은 자(`gpl-code-ruler`)로 잰다
  const ttlRef = useRef<HTMLHeadingElement>(null);
  useAllLangLayout([{ box: ttlRef, rows: ':scope > .gpl-code-ruler > .gpl-code', panel: false, width: true, rowVar: '--code-h' }], tab);
  const tabName = (d: number): string => t(`gp.tab.${TABS[(TABS.indexOf(tab) + d + TABS.length) % TABS.length]!}`);

  /** 고친 것이 있으면 먼저 묻고 `to`로 — 바닥 [뒤로 가기]는 `onBack`, 머리 [도시로]는 도시로 */
  const home = useContext(HomeContext) ?? (() => {});
  const leaveTo = useRef<() => void>(onBack);
  const tryLeave = (to: () => void = onBack): void => { leaveTo.current = to; if (anyDirty) setPicker({ kind: 'leave' }); else to(); };

  return (
    <ScreenChrome
      backdrop={placeBackdrop('barracks', profile.cityLevel)}
      className="scr-squad-edit scr-garrison-policy"
      account={currentSession()?.email ?? null}
    >
      <PlaceBar title={t('gp.title')} onHome={() => tryLeave(onHome ?? home)}
        data={{ 'data-screen': 'garrisonPolicy', 'data-squad': squad.id, 'data-tab': tab, 'data-dirty': anyDirty ? '1' : '0' }} />

      <div className="place-body">
        {/* 머리 판 — 장수 카드 다섯 칸(부대 배치 편집과 같은 카드: 위 기물 + 꼬마 · 아래 띠에 좌표). 누르면 그 장수의 방침 */}
        <section className="place-panel gpl-head sqb-head">
          {/* 「수비대 (5vs5)」 머리글은 걷었다 — 화면 이름(수비군 설정)과 겹치고 인원은 카드가 말한다 (2026-12-03) */}
          <div className="sqb-roster">
            {Array.from({ length: 5 }, (_, k) => {
              const x = roster[k];
              if (!x) {
                return (
                  <div key={`none-${k}`} className="sqb-card" data-locked="">
                    <span className="sqb-card-art"><img className="sqb-card-lock" src={gameIconUrl('mk-lock')} alt="" draggable={false} /></span>
                    <span className="sqb-card-at" />
                  </div>
                );
              }
              const data = officerById.get(x.officer);
              const at = cells.find((c) => c.piece === x.piece);
              const on = x.officer === who.officer;
              return (
                <button key={x.piece} className="sqb-card" data-action="policyWho" data-piece={x.piece} data-officer={x.officer} data-grade={data?.grade}
                  data-turn={on ? '1' : undefined} aria-pressed={on} title={officerName(x.officer)} onClick={() => pickWho(k)}>
                  <span className="sqb-card-art">
                    <img className="sqb-card-piece" src={pieceArtUrl(x.piece, false)} alt={x.piece} draggable={false} />
                    {data && (
                      <span className="sqb-card-fig">
                        {STAND_GLOW[data.grade] && <BlinkGlow tone={STAND_GLOW[data.grade]!} className="sqb-stand-glow" />}
                        <OfficerStand officer={data.id} title={officerName(x.officer)} />
                      </span>
                    )}
                  </span>
                  <span className="sqb-card-at" data-field="at">{at ? cellName(at) : ''}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* 가운데 판 — 고른 장수의 [행동] · [책략] · [고유기술]. 양옆 꺾쇠로 돈다(오른쪽: 행동 → 책략 → 고유기술 → 행동, 왼쪽은 거꾸로) */}
        <div className="gpl-stage">
          <button type="button" className="sqb-pan gpl-turn" data-dir="left" data-action="policyTurnPrev" aria-label={tabName(-1)} onClick={() => turn(-1)} />
          <button type="button" className="sqb-pan gpl-turn" data-dir="right" data-action="policyTurnNext" aria-label={tabName(1)} onClick={() => turn(1)} />
          <section className="place-panel gpl-body" data-tab={tab} data-officer={who.officer}>
            {/* 제목은 왼쪽 정렬(2026-12-03 기획자) — 행동 판에서는 오른쪽 끝에 저장될 이름(「점령-L」) */}
            <h3 className="gpl-ttl" data-field="tabTitle" ref={ttlRef}>
              <span className="nm">{officerName(who.officer)}</span>
              <b>{t(`gp.tab.${tab}`)}</b>
              {tab === 'stance' && <span className="gpl-code" data-field="stanceCode" data-stance={st}>{stanceCode}</span>}
              {tab === 'stance' && (
                <span className="gpl-code-ruler" aria-hidden="true">
                  {STANCE_ORDER.flatMap((c) => (ROUTE_STANCES.includes(c) ? POLICY_ROUTES : [null]).map((r) => (
                    <span key={`${c}-${r}`} className="gpl-code">{codeOf(c, r)}</span>
                  )))}
                </span>
              )}
            </h3>

            {/*
              * 행동 (2026-12-03 기획자) — 다섯 아이콘을 고르게(수성 · 호위 · 점령 · 진군 · 암살), 이 기물이 못 고르는 것은 흑백.
              * 고르지 않았으면 기본(King 수성, 그 뒤 편성 순서대로 호위 · 점령 · 진군 · 암살)이 골라져 있다.
              * 그 밑에 종이 한 장의 설명(석 줄), 그 밑에 길(L · C · R)과 미니맵의 대략의 길
              */}
            {tab === 'stance' && (
              <div className="gpl-one gpl-stance-tab" data-piece={who.piece} data-stance={st} data-route={stanceRouted ? route : undefined}>
                <div className="gpl-stances">
                  {STANCE_ORDER.map((c) => {
                    const ok = stancesFor(who.piece).includes(c);
                    return (
                      <button key={c} className="gpl-st" data-action="stance" data-choice={c} data-on={c === st ? '1' : '0'} disabled={!ok}
                        aria-pressed={c === st} aria-label={t(`gp.stance.${c}`)} title={t(`gp.stance.${c}`)}
                        data-guide-cue={mission && !anyDirty && !saved && whoIdx === 0 && c === firstOther ? '' : undefined}
                        onClick={() => { setStances({ ...stances, [who.piece]: c }); touch('stance'); }}>
                        <img src={gameIconUrl(STANCE_ICON[c])} alt="" draggable={false} />
                      </button>
                    );
                  })}
                </div>
                {/* 이름은 같은 줄 맨 앞에 조금 크고 진하게 — 「암살. 적 King을 향해 간다…」(2026-12-03 기획자) */}
                <p className="gpl-paper" data-field="stanceDesc">
                  <b className="gpl-paper-name">{t('gp.stance.lead', { name: t(`gp.stance.${st}`) })}</b>{t(`gp.stance.${st}.d`)}
                </p>
                <div className="gpl-route">
                  <PolicyRouteMap cells={cells} piece={who.piece} stance={st} route={route} onRoute={setRoute} />
                  <div className="gpl-routes" data-field="routes">
                    {POLICY_ROUTES.map((r) => (
                      <button key={r} className="gpl-chip" data-action="route" data-choice={r} data-on={stanceRouted && r === route ? '1' : '0'}
                        aria-pressed={stanceRouted && r === route} disabled={!stanceRouted} onClick={() => setRoute(r)}>
                        <span className="lbl">{t(`gp.route.${r}`)}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* 책략 쪽 넘김 — 판 위아래 테 한가운데(공용 PageArrow) */}
            {tab === 'tactic' && tacticOpen && hasTactics && (
              <>
                <PageArrow dir="prev" show={pageCount > 1} disabled={current <= 0} onClick={() => { setPage(current - 1); setSel(null); }} />
                <PageArrow dir="next" show={pageCount > 1} disabled={current >= pageCount - 1} onClick={() => { setPage(current + 1); setSel(null); }} />
              </>
            )}
            {tab === 'tactic' && !tacticOpen && <p className="hint gpl-none" data-field="tacticOff">{t('gp.tab.tactic.off')}</p>}
            {tab === 'tactic' && tacticOpen && !hasTactics && <p className="hint gpl-none" data-field="noTactic">{t('gp.noTactic')}</p>}
            {tab === 'tactic' && tacticOpen && hasTactics && (
              <div className="gpl-one gpl-list">
                <p className="hint gpl-mode" data-field="policyMode" data-custom={custom('tactic') ? '1' : '0'}>
                  {custom('tactic') ? t('gp.isCustom') : t('gp.isDefault.tactic')}
                </p>
                <div className="gpl-rows" data-field="rules" data-count={mine.length}>
                  {mine.length === 0 && <p className="hint gpl-none" data-field="empty">{t('gp.empty')}</p>}
                  {mine.slice(current * TACTIC_PAGE, (current + 1) * TACTIC_PAGE).map((i, k) => (
                    <TacticRow key={i} rank={current * TACTIC_PAGE + k} rule={tactics[i]!} usable={tacticRuleUsable(profile, squad, tactics[i]!)}
                      selected={sel === i} onSelect={() => setSel(i)}
                      onWhen={() => setPicker({ kind: 'tacticWhen', index: i })}
                      onChance={() => setPicker({ kind: 'chance', index: i })} solo />
                  ))}
                </div>
                <div className="gpl-tools">
                  <button className="btn sm" data-action="ruleUp" disabled={sel === null || mine.indexOf(sel) <= 0} onClick={() => moveSel(-1)}>{t('gp.up')}</button>
                  <button className="btn sm" data-action="ruleDown" disabled={sel === null || mine.indexOf(sel) >= mine.length - 1} onClick={() => moveSel(1)}>{t('gp.down')}</button>
                  <button className="btn sm" data-action="ruleRemove" disabled={sel === null} onClick={removeSel}>{t('gp.remove')}</button>
                  <button className="btn sm" data-action="ruleAdd" disabled={tactics.length >= MAX_TACTIC_RULES}
                    onClick={() => setPicker({ kind: 'addTactic', step: 'tactic', caster: who.officer })}>
                    {t('gp.add')}
                  </button>
                  <button className="btn sm" data-action="ruleReset" onClick={reset}>{t('gp.reset')}</button>
                </div>
              </div>
            )}

            {tab === 'skill' && !skillOpen && <p className="hint gpl-none" data-field="skillOff">{t('gp.tab.skill.off')}</p>}
            {tab === 'skill' && skillOpen && !skill && <p className="hint gpl-none" data-field="noSkill">{t('gp.noSkill')}</p>}
            {tab === 'skill' && skillOpen && skill && (
              <div className="gpl-one gpl-list" data-field="skillRule" data-on={skillAt >= 0 ? '1' : '0'}>
                <p className="hint gpl-mode" data-field="policyMode" data-custom={custom('skill') ? '1' : '0'}>
                  {custom('skill') ? t('gp.isCustom') : t('gp.isDefault.skill')}
                </p>
                <div className="gpl-rows">
                  {skillAt >= 0 ? (
                    <SkillRow rank={skillAt} rule={skills[skillAt]!} usable={skillRuleUsable(squad, skills[skillAt]!)}
                      selected={false} onSelect={() => {}} onWhen={() => setPicker({ kind: 'skillWhen', index: skillAt })} />
                  ) : (
                    <p className="hint gpl-none" data-field="skillUnused">{t('gp.skill.unused', { skill: pickSkillName(skill), add: t('gp.add') })}</p>
                  )}
                </div>
                {skillAt >= 0 && <p className="hint" data-field="skillRank">{t('gp.skill.rank', { n: skillAt + 1, m: skills.length })}</p>}
                <div className="gpl-tools">
                  <button className="btn sm" data-action="ruleUp" disabled={skillAt <= 0} onClick={() => moveSkill(-1)}>{t('gp.up')}</button>
                  <button className="btn sm" data-action="ruleDown" disabled={skillAt < 0 || skillAt >= skills.length - 1} onClick={() => moveSkill(1)}>{t('gp.down')}</button>
                  {skillAt >= 0
                    ? <button className="btn sm" data-action="ruleRemove" onClick={() => { setSkills(skills.filter((_, k) => k !== skillAt)); touch('skill'); }}>{t('gp.remove')}</button>
                    : <button className="btn sm" data-action="ruleAdd" onClick={() => setPicker({ kind: 'addSkill', step: 'when', officer: who.officer })}>{t('gp.add')}</button>}
                  <button className="btn sm" data-action="ruleReset" onClick={reset}>{t('gp.reset')}</button>
                </div>
              </div>
            )}
          </section>
        </div>

        {/* 바닥 명령 판 — 공용 `CmdPanel`(단추 둘 = 병영 · 궁궐과 같은 크기, 2026-12-03 기획자). 「저장했다」 줄은 걷었다(2026-11-19 기획자) */}
        <CmdPanel className="sqd-acts gpl-acts">
          <button className="btn primary wide" data-action="savePolicy" data-guide-cue={mission && anyDirty ? '' : undefined} disabled={!anyDirty && !onSaved} onClick={save}>
            <span className="lbl">{t('gp.save')}</span>
          </button>
          <button className="btn wide" data-action="backBottom" onClick={() => tryLeave()}>
            <span className="lbl">{t('tut.back')}</span>
          </button>
        </CmdPanel>
      </div>

      {/* 저장하지 않고 나가기 — 부대 편집의 나가기 팝업과 같은 목판(2026-12-03 기획자): [계속 고치기] 미색 · [나가기] 붉은 판 */}
      {picker?.kind === 'leave' && (
        <div className="modal-back" data-modal="leavePolicy" onClick={() => setPicker(null)}>
          <div className="modal mod-plank sqe-leave" onClick={(e) => e.stopPropagation()}>
            <p className="modal-ttl" data-field="leaveTitle">{t('squad.leave.title')}</p>
            <p className="row" data-field="leaveBody"><LeaveBody /></p>
            <button className="btn wide" data-action="leaveStay" onClick={() => setPicker(null)}>
              <span className="lbl">{t('squad.leave.no')}</span>
            </button>
            <button className="btn wide sqe-leave-go" data-action="leaveConfirm" onClick={() => { setPicker(null); leaveTo.current(); }}>
              <span className="lbl">{t('squad.leave.yes')}</span>
            </button>
          </div>
        </div>
      )}
      {picker && picker.kind !== 'leave' && (
        <div className="modal-back" data-modal="policyPicker" data-kind={picker.kind} onClick={() => setPicker(null)}>
          <div className="modal gpl-modal" onClick={(e) => e.stopPropagation()}>
            <PickerBody
              picker={picker}
              profile={profile}
              squad={squad}
              tactics={tactics}
              skills={skills}
              stance={(piece) => stances[piece] ?? 'advance'}
              onClose={() => setPicker(null)}
              onStance={(piece, st) => { setStances({ ...stances, [piece]: st }); touch('stance'); setPicker(null); }}
              onTacticWhen={(i, when) => { setTactics(tactics.map((r, j) => (j === i ? { ...r, when } : r))); touch('tactic'); setPicker(null); }}
              onChance={(i, n) => {
                setTactics(tactics.map((r, j) => {
                  if (j !== i) return r;
                  const { minChance: _drop, ...rest } = r;
                  return n === null ? rest : { ...rest, minChance: n };
                }));
                touch('tactic');
                setPicker(null);
              }}
              onSkillWhen={(i, when) => { setSkills(skills.map((r, j) => (j === i ? { ...r, when } : r))); touch('skill'); setPicker(null); }}
              onStep={setPicker}
              onAddTactic={(rule) => {
                const next = [...tactics, rule];
                setTactics(next); touch('tactic'); setPicker(null);
                setSel(next.length - 1); setPage(Number.MAX_SAFE_INTEGER);   // 이 장수의 마지막 쪽(쪽 수로 잘린다)
              }}
              onAddSkill={(rule) => {
                const next = [...skills, rule];
                setSkills(next); touch('skill'); setPicker(null);
              }}
            />
          </div>
        </div>
      )}
      {guide.node}
    </ScreenChrome>
  );
}

function TacticRow({ rank, rule, usable, selected, onSelect, onWhen, onChance, solo = false }: {
  rank: number; rule: TacticRule; usable: boolean; selected: boolean;
  onSelect: () => void; onWhen: () => void; onChance: () => void;
  /**
   * 장수 하나씩 보는 판(2026-12-03) — 쓰는 장수는 판 제목이 말하므로 「누구든지」 줄에만 표를 달고, 확률은 조건 줄에 붙인다(셋째 칸 없음)
   */
  solo?: boolean;
}): React.JSX.Element {
  const illusion = isIllusion(rule.tactic);
  const chance = (
    <button className="gpl-link ch" data-action="ruleChance" onClick={(e) => { e.stopPropagation(); onSelect(); onChance(); }}>
      {rule.minChance === undefined ? t('gp.chance.any') : t('gp.chance.min', { n: rule.minChance })} ▾
    </button>
  );
  const when = (
    <button className="gpl-link when" data-action="ruleWhen" onClick={(e) => { e.stopPropagation(); onSelect(); onWhen(); }}>
      {t(`gp.when.${rule.when}`)} ▾
    </button>
  );
  if (solo) {
    return (
      <div className="gpl-row gpl-tactic gpl-solo" data-rule={rank} data-tactic={rule.tactic} data-when={rule.when} data-anyone={rule.caster === null ? '1' : undefined}
        data-sel={selected ? '1' : '0'} data-usable={usable ? '1' : '0'} onClick={onSelect}>
        <span className="rk">{rank + 1}</span>
        <div className="gpl-main">
          <p className="gpl-l1">
            <b className="what">{tacticName(rule.tactic)}</b>
            <span className="tg">→ {t(illusion ? 'gp.target.enemy' : 'gp.target.ally')}</span>
            {rule.caster === null && <i className="gpl-anyone" data-field="anyone">{t('gp.anyone')}</i>}
            {!usable && <i className="gpl-off" data-field="unusable">{t('gp.unusable')}</i>}
          </p>
          <p className="gpl-l2">{when}{illusion && <><span className="sep">·</span>{chance}</>}</p>
        </div>
      </div>
    );
  }
  return (
    <div className="gpl-row gpl-tactic" data-rule={rank} data-tactic={rule.tactic} data-when={rule.when}
      data-sel={selected ? '1' : '0'} data-usable={usable ? '1' : '0'} onClick={onSelect}>
      <span className="rk">{rank + 1}</span>
      {/* 두 줄 — 무엇을 누구에게 / 누가 언제. 조건 · 확률은 글자 단추다(좁은 칸에 두루마리 단추를 넣으면 글자가 잘렸다) */}
      <div className="gpl-main">
        <p className="gpl-l1">
          <b className="what">{tacticName(rule.tactic)}</b>
          <span className="tg">→ {t(illusion ? 'gp.target.enemy' : 'gp.target.ally')}</span>
          {!usable && <i className="gpl-off" data-field="unusable">{t('gp.unusable')}</i>}
        </p>
        <p className="gpl-l2">
          <span className="who">{rule.caster ? officerName(rule.caster) : t('gp.anyone')}</span>
          <span className="sep">·</span>
          <button className="gpl-link when" data-action="ruleWhen" onClick={(e) => { e.stopPropagation(); onSelect(); onWhen(); }}>
            {t(`gp.when.${rule.when}`)} ▾
          </button>
        </p>
      </div>
      {illusion ? (
        <button className="gpl-link ch" data-action="ruleChance" onClick={(e) => { e.stopPropagation(); onSelect(); onChance(); }}>
          {rule.minChance === undefined ? t('gp.chance.any') : t('gp.chance.min', { n: rule.minChance })} ▾
        </button>
      ) : <span className="ch">—</span>}
    </div>
  );
}

function SkillRow({ rank, rule, usable, selected, onSelect, onWhen }: {
  rank: number; rule: SkillRule; usable: boolean; selected: boolean; onSelect: () => void; onWhen: () => void;
}): React.JSX.Element {
  const skill = skillOf(rule.officer);
  return (
    <div className="gpl-row gpl-skill" data-rule={rank} data-officer={rule.officer} data-when={rule.when}
      data-sel={selected ? '1' : '0'} data-usable={usable ? '1' : '0'} onClick={onSelect}>
      <span className="rk">{rank + 1}</span>
      <div className="gpl-main">
        <p className="gpl-l1">
          <b className="what">{skill ? pickSkillName(skill) : '—'}</b>
          <small>{officerName(rule.officer)}{skill ? ` · ${skill.tier}` : ''}</small>
          {!usable && <i className="gpl-off" data-field="unusable">{t('gp.unusable')}</i>}
        </p>
        <p className="gpl-l2">
          <button className="gpl-link when" data-action="ruleWhen" onClick={(e) => { e.stopPropagation(); onSelect(); onWhen(); }}>
            {t(`gp.when.${rule.when}`)} ▾
          </button>
        </p>
      </div>
    </div>
  );
}

/** 고르는 판의 속 — 무엇을 고르는지(`picker.kind`)에 따라 단추 목록이 바뀐다 */
function PickerBody(props: {
  picker: Picker; profile: PlayerProfile; squad: Squad; tactics: TacticRule[]; skills: SkillRule[];
  stance: (piece: PieceType) => DefenseStance;
  onClose: () => void;
  onStance: (piece: PieceType, st: DefenseStance) => void;
  onTacticWhen: (i: number, when: TacticCondition) => void;
  onChance: (i: number, n: number | null) => void;
  onSkillWhen: (i: number, when: SkillCondition) => void;
  onStep: (p: Picker) => void;
  onAddTactic: (rule: TacticRule) => void;
  onAddSkill: (rule: SkillRule) => void;
}): React.JSX.Element {
  const { picker: p, profile, squad } = props;
  const choice = (key: string, label: string, onClick: () => void, on = false, sub?: string): React.JSX.Element => (
    <button key={key} className="btn wide gpl-choice" data-choice={key} data-on={on ? '1' : '0'} onClick={onClick}>
      <span className="lbl">{label}</span>
      {sub && <small className="gpl-choice-sub">{sub}</small>}
    </button>
  );
  const cancel = <button className="btn wide" data-action="pickCancel" onClick={props.onClose}>{t('gp.cancel')}</button>;

  switch (p.kind) {
    case 'stance': {
      const now = props.stance(p.piece);
      return (
        <>
          <p className="modal-ttl">{t('gp.pick.stance', { piece: p.piece, name: officerName(p.officer) })}</p>
          <div className="gpl-choices">
            {stancesFor(p.piece).map((st) => choice(st, t(`gp.stance.${st}`), () => props.onStance(p.piece, st), st === now, t(`gp.stance.${st}.d`)))}
          </div>
          {cancel}
        </>
      );
    }
    case 'tacticWhen':
    case 'skillWhen': {
      const conds: readonly (TacticCondition | SkillCondition)[] = p.kind === 'tacticWhen' ? TACTIC_CONDITIONS : SKILL_CONDITIONS;
      const now = p.kind === 'tacticWhen' ? props.tactics[p.index]?.when : props.skills[p.index]?.when;
      return (
        <>
          <p className="modal-ttl">{t('gp.add.when')}</p>
          <div className="gpl-choices">
            {conds.map((c) => choice(c, t(`gp.when.${c}`), () => (p.kind === 'tacticWhen'
              ? props.onTacticWhen(p.index, c as TacticCondition)
              : props.onSkillWhen(p.index, c as SkillCondition)), c === now))}
          </div>
          {cancel}
        </>
      );
    }
    case 'chance': {
      const now = props.tactics[p.index]?.minChance;
      return (
        <>
          <p className="modal-ttl">{t('gp.add.chance')}</p>
          <div className="gpl-choices gpl-grid">
            {choice('any', t('gp.chance.any'), () => props.onChance(p.index, null), now === undefined)}
            {CHANCE_STEPS.map((n) => choice(String(n), t('gp.chance.min', { n }), () => props.onChance(p.index, n), now === n))}
          </div>
          {cancel}
        </>
      );
    }
    case 'addTactic': {
      if (p.step === 'caster') {
        const casters = squad.picks.filter((x) => officerPolicyTactics(profile, x.officer).length > 0);
        return (
          <>
            <p className="modal-ttl">{t('gp.add.caster')}</p>
            <div className="gpl-choices">
              {choice('anyone', t('gp.anyone'), () => props.onStep({ ...p, step: 'tactic', caster: null }))}
              {casters.map((x) => choice(x.officer, officerName(x.officer), () => props.onStep({ ...p, step: 'tactic', caster: x.officer })))}
            </div>
            {cancel}
          </>
        );
      }
      if (p.step === 'tactic') {
        const list = p.caster ? officerPolicyTactics(profile, p.caster) : [...squadPolicyTactics(profile, squad)];
        return (
          <>
            <p className="modal-ttl">{t('gp.add.tactic')}</p>
            <div className="gpl-choices gpl-grid">
              {[...new Set(list)].map((id) => choice(id, tacticName(id), () => props.onStep({ ...p, step: 'when', tactic: id })))}
            </div>
            {/* 장수 하나씩 보는 판에서 열면 쓰는 장수가 정해져 있다 — 앞 걸음이 없어 [취소] (2026-12-03) */}
            {cancel}
          </>
        );
      }
      if (p.step === 'when') {
        const finish = (when: TacticCondition): void => {
          if (isIllusion(p.tactic!)) props.onStep({ ...p, step: 'chance', when });
          else props.onAddTactic({ caster: p.caster ?? null, tactic: p.tactic!, when });
        };
        return (
          <>
            <p className="modal-ttl">{t('gp.add.when')}</p>
            <div className="gpl-choices">
              {TACTIC_CONDITIONS.map((c) => choice(c, t(`gp.when.${c}`), () => finish(c)))}
            </div>
            <button className="btn wide" data-action="pickBack" onClick={() => props.onStep({ ...p, step: 'tactic' })}>{t('gp.prev')}</button>
          </>
        );
      }
      const add = (n: number | null): void => props.onAddTactic({
        caster: p.caster ?? null, tactic: p.tactic!, when: p.when!, ...(n === null ? {} : { minChance: n }),
      });
      return (
        <>
          <p className="modal-ttl">{t('gp.add.chance')}</p>
          <div className="gpl-choices gpl-grid">
            {choice('any', t('gp.chance.any'), () => add(null))}
            {CHANCE_STEPS.map((n) => choice(String(n), t('gp.chance.min', { n }), () => add(n)))}
          </div>
          <button className="btn wide" data-action="pickBack" onClick={() => props.onStep({ ...p, step: 'when' })}>{t('gp.prev')}</button>
        </>
      );
    }
    case 'addSkill': {
      if (p.step === 'officer') {
        const listed = new Set(props.skills.map((r) => r.officer));
        const left = squad.picks.filter((x) => skillOf(x.officer) && !listed.has(x.officer));
        return (
          <>
            <p className="modal-ttl">{t('gp.add.skill')}</p>
            {left.length === 0 && <p className="hint" data-field="noSkill">{t('gp.add.none')}</p>}
            <div className="gpl-choices">
              {left.map((x) => {
                const s = skillOf(x.officer)!;
                return choice(x.officer, pickSkillName(s), () => props.onStep({ ...p, step: 'when', officer: x.officer }), false, officerName(x.officer));
              })}
            </div>
            {cancel}
          </>
        );
      }
      return (
        <>
          <p className="modal-ttl">{t('gp.add.when')}</p>
          <div className="gpl-choices">
            {SKILL_CONDITIONS.map((c) => choice(c, t(`gp.when.${c}`), () => props.onAddSkill({ officer: p.officer!, when: c })))}
          </div>
          {cancel}
        </>
      );
    }
    case 'leave':
      return <></>;   // 나가기 물음은 목판 팝업이 따로 그린다
  }
}

/**
 * 새 책략 알림 — 책략 방침을 저장해 둔 수비군의 장수가 **새 책략을 쓸 수 있게 되면** 한 번 뜬다(pptx 121쪽).
 * 레벨업이 어느 화면에서 끝나든 알 수 있게 `App.tsx`가 그린다(태학 알림과 같은 자리). [방침 설정하기] · [닫기] 둘 다
 * 본 것으로 적는다(`acknowledgePolicyTactics`) — 방침 줄은 안 바뀐다.
 */
export function PolicyNotice({ profile, onGo, onClose }: {
  profile: PlayerProfile;
  onGo: (next: PlayerProfile, squadId: string) => void;
  onClose: (next: PlayerProfile) => void;
}): React.JSX.Element | null {
  useLang();
  const squad = [garrisonOf(profile)].find((q): q is Squad => !!q && newPolicyTactics(profile, q).length > 0);
  if (!squad) return null;
  const names = newPolicyTactics(profile, squad).map(tacticName).join(', ');
  const ack = (): PlayerProfile => acknowledgePolicyTactics(profile, squad.id);
  return (
    <div className="modal-back" data-modal="policyNotice" data-squad={squad.id}>
      <div className="modal frg-confirm gpl-notice">
        <p className="modal-ttl">{t('gp.new.ttl')}</p>
        <p className="frg-confirm-body" data-field="tactics">{t('gp.new.body', { squad: squadText(squad.id) ?? '', tactics: names })}</p>
        <div className="frg-confirm-acts">
          <button className="btn primary wide" data-action="policyGo" onClick={() => onGo(ack(), squad.id)}>{t('gp.new.go')}</button>
          <button className="btn wide" data-action="policyClose" onClick={() => onClose(ack())}>{t('gp.new.close')}</button>
        </div>
      </div>
    </div>
  );
}

/** 「바꾼 내용은 [저장]을 눌러야 남습니다.」 — 부대 편집의 나가기 팝업과 같은 문구, 단추 이름은 이 화면의 [저장] */
function LeaveBody(): React.JSX.Element {
  const [before, after = ''] = t('gp.leave.body', { btn: '\u0000' }).split('\u0000');
  return <span>{before}<span className="nobr" data-field="leaveBtnName">[{t('gp.save')}]</span>{after}</span>;
}
