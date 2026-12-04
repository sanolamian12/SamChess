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
  acknowledgePolicyTactics, defaultPolicy, effectivePolicy, garrisonOf, newPolicyTactics, officerPolicyTactics, setSquadPolicy, skillRuleUsable, skillsTabOpen,
  tacticsOf, tacticsTabOpen, garrisonMissionPending, isGarrison, pendingGuide, upgradeTactics,
} from '@samchess/meta';
import { guidesEnabled } from './guideScript.ts';
import { useGuide } from './useGuide.tsx';
import { PIECE_TYPES, deployCells } from '@samchess/meta';
import type { PlayerProfile, Squad, SquadCell, SquadPolicyDraft } from '@samchess/meta';
import { CHANCE_STEPS, DEFAULT_TACTIC_TABLE, MAX_TACTIC_RULES, POLICY_ROUTES, ROUTE_STANCES, SIEGE_DEFENDER, SKILL_CONDITIONS, STANCE_ORDER, DEFAULT_MIN_CHANCE, MAX_TACTIC_SLOTS, TACTIC_AIMS, ruleAim, stancesFor } from '@samchess/rules';
import type {
  DefenseStance, OfficerId, PieceType, PolicyRoute, SkillCondition, SkillRule, TacticAim, TacticId, TacticRule,
} from '@samchess/rules';
import { currentSession } from '../meta/auth.ts';
import { placeBackdrop } from './backdrop.ts';
import { TacticIcon } from './TacticIcon.tsx';
import { TacticModal } from './TacticModal.tsx';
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
import type { StringKey } from '../i18n/index.ts';
import { squadText } from './squadText.ts';
import { useLang } from '../i18n/useLang.ts';
import { pickOfficerNameById, pickSkillName, pickTacticName, pickTacticNameById, pickTacticText } from '../i18n/story.ts';
import { aimNodes } from './aimText.tsx';

type Tab = 'stance' | 'tactic' | 'skill';
const TABS: readonly Tab[] = ['stance', 'tactic', 'skill'];
/** 책략 판의 칸 수 — 장수 하나가 배우는 책략의 최대(Lv2 ~ Lv9, 2026-12-04 기획자) */
const TACTIC_SLOTS = 8;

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
  | { kind: 'skillWhen'; index: number }
  | { kind: 'addSkill'; step: 'officer' | 'when'; officer?: OfficerId }
  | { kind: 'tactic'; slot: number }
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
  /** 책략 판에서 고른 칸(0 ~ 1) — `null`이면 저절로(첫 빈 칸, 다 찼으면 1순위, 2026-12-04 기획자) */
  const [tacIdx, setTacIdx] = useState<number | null>(null);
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

  const goTab = (k: Tab): void => { setTab(k); setTacIdx(null); };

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
   * - 책략 (2026-12-04 기획자): 1 · 2순위 칸(엠블럼을 누르면 설명)과 등록 메달(이 장수의 책략 판 팝업), 밑에 고른 칸의 최소 확률 · 대상 두 갈래(종이 두 장).
   *   칸은 계정 방침의 줄이다 — 이 장수에게 걸리는 줄(이 장수의 줄 · 「누구든지」 줄)의 앞 둘. 고치면 「누구든지」 줄은 그 책략을 쓸 수 있는
   *   장수마다의 줄로 풀어 같은 자리에 둔다(다른 장수의 판은 같다).
   * - 고유기술: 한 장수에 한 줄 — 사용 조건 · 순위(SP를 먼저 쓰는 차례, 부대 전체에서 몇 번째) · 넣기 / 빼기
   */
  const roster = PIECE_TYPES.flatMap((pc) => squad.picks.filter((x) => x.piece === pc));
  const cells = deploy ?? deployCells(squad, SIEGE_DEFENDER);
  const [whoIdx, setWhoIdx] = useState(0);
  const who = roster[Math.min(whoIdx, roster.length - 1)]!;
  const canUse = (o: OfficerId, id: TacticId): boolean => officerPolicyTactics(profile, o).includes(id);
  const pickWho = (k: number): void => { setWhoIdx(k); setTacIdx(null); };
  const turn = (d: -1 | 1): void => goTab(TABS[(TABS.indexOf(tab) + d + TABS.length) % TABS.length]!);

  // ── 책략 판 (2026-12-04 기획자) ── 1 · 2순위 칸. 칸마다 [등록]이 이 장수의 책략 판(팝업)을 열고, 고른 칸 밑에서
  // 최소 확률 · 대상(책략마다 두 갈래)을 고른다. 칸에 든 책략은 언제나 쓴다 — [사용 안 함]은 없다. 엔진도 장수마다 앞 둘만 본다.
  const inst = profile.roster[who.officer];
  const learned = inst ? [...new Set(tacticsOf(inst))].slice(0, TACTIC_SLOTS) : [];
  type SlotEntry = { tactic: TacticId; minChance?: number; aim?: TacticAim };
  /** 이 장수의 칸 — 걸리는 줄(이 장수의 줄 · 「누구든지」 줄)의 첫 줄마다 하나, 앞 둘 */
  const slotsOf = (officer: OfficerId, list: readonly TacticRule[], known: readonly TacticId[]): SlotEntry[] => {
    const out: SlotEntry[] = [];
    for (const r of list) {
      if ((r.caster !== officer && r.caster !== null) || !known.includes(r.tactic) || !canUse(officer, r.tactic)) continue;
      if (out.some((e) => e.tactic === r.tactic)) continue;
      out.push({ tactic: r.tactic, ...(r.minChance !== undefined ? { minChance: r.minChance } : {}), ...(r.aim ? { aim: r.aim } : {}) });
      if (out.length >= MAX_TACTIC_SLOTS) break;
    }
    return out;
  };
  const slots = slotsOf(who.officer, tactics, learned);
  const shownOf = (id: TacticId): TacticId => upgradeTactics(profile, [id], Date.now())[0] ?? id;
  /** 이 장수가 수성전에서 쓸 수 있는 배운 책략이 있는가 — 없으면 판 전체가 회색(고를 것도 빛날 것도 없다) */
  const canRegister = learned.some((id) => canUse(who.officer, id));
  /**
   * 고른 칸(0 ~ 1) — 들어오면 첫 빈 칸(다 찼으면 1순위). 빈 칸은 앞이 다 차야 고를 수 있다(칸은 앞에서부터 찬다).
   * 고른 칸은 오른쪽 등록 메달이 초록 네온으로 숨 쉰다(2026-12-04 기획자 — 두루마리가 아니라 메달)
   */
  const si = Math.min(tacIdx ?? (slots.length < MAX_TACTIC_SLOTS ? slots.length : 0), Math.min(slots.length, MAX_TACTIC_SLOTS - 1));
  const entry = slots[si];
  const aims = entry ? TACTIC_AIMS[entry.tactic] : undefined;
  const aimNow = entry ? ruleAim(entry) : undefined;
  /**
   * 이 장수의 칸을 계정 방침에 적는다 — 이 장수의 줄을 빼고, 「누구든지」 줄은 다른 장수마다의 줄로 풀어 같은 자리에 둔 뒤(다른 장수의 순서는
   * 그대로), 이 장수의 줄을 차례대로 뒤에 붙인다. 엔진은 그 장수에게 걸리는 줄만 보므로 뒤에 붙여도 순서가 같다
   */
  const writeSlots = (next: readonly SlotEntry[]): void => {
    const rest = tactics.flatMap((r): TacticRule[] => {
      if (r.caster === who.officer) return [];
      if (r.caster !== null) return [r];
      return squad.picks.filter((x) => x.officer !== who.officer && canUse(x.officer, r.tactic)).map((x) => ({ ...r, caster: x.officer }));
    });
    const mine = next.slice(0, MAX_TACTIC_SLOTS).map((e): TacticRule => ({
      caster: who.officer, tactic: e.tactic,
      ...(e.minChance !== undefined ? { minChance: e.minChance } : {}),
      ...(e.aim && e.aim !== TACTIC_AIMS[e.tactic]?.[0] ? { aim: e.aim } : {}),
    }));
    setTactics([...rest, ...mine].slice(0, MAX_TACTIC_RULES));
    touch('tactic');
  };
  /**
   * [등록] — 칸 `k`에 책략을 넣는다(다른 칸의 책략은 팝업에 안 나온다). `null`이면 그 칸을 비운다 — 1순위를 비우면 2순위가 올라온다.
   * 같은 책략을 다시 고르면 그대로(확률 · 대상 유지), 다른 책략이면 새 줄(기본 확률 · 첫 갈래)
   */
  const register = (k: number, id: TacticId | null): void => {
    if (id === null) {
      if (k >= slots.length) return;
      writeSlots(slots.filter((_, j) => j !== k));
      setTacIdx(Math.min(k, slots.length - 1));
      return;
    }
    if (slots[k]?.tactic === id) return;
    const next = [...slots];
    next[Math.min(k, next.length)] = { tactic: id };
    writeSlots(next);
    setTacIdx(Math.min(k, next.length - 1));
  };
  const patch = (p: Partial<SlotEntry>): void => {
    if (!entry) return;
    writeSlots(slots.map((e, j) => (j === si ? { ...e, ...p } : e)));
  };
  /** 최소 확률 — [+]가 30 → 40 → … → 90 → 30으로 돈다(2026-12-04 기획자). 정하지 않은 줄은 가장 낮은 눈금(엔진도 같다) */
  const chanceNow = entry?.minChance ?? DEFAULT_MIN_CHANCE;
  /** 누른 횟수 — 단추 떨림 · 숫자 튀어오름을 그때마다 다시 틀려고 열쇠로 쓴다(0이면 안 튼다) */
  const [bump, setBump] = useState(0);
  /** 순위 두루마리를 누른 횟수 — 고른 순위의 체크가 누를 때마다 한 번 떨게 열쇠로 쓴다(0이면 안 떤다 — 들어올 때는 가만히) */
  const [slotHit, setSlotHit] = useState(0);
  const cycleChance = (): void => {
    const k = CHANCE_STEPS.indexOf(chanceNow);
    patch({ minChance: CHANCE_STEPS[(k + 1) % CHANCE_STEPS.length]! });
    setBump((n) => n + 1);
  };
  const [tacInfo, setTacInfo] = useState<TacticId | null>(null);
  const tacInfoDef = tacInfo ? tacticById.get(shownOf(tacInfo)) : undefined;
  const reset = (): void => {
    setSkills(defaultPolicy(profile, squad).skills);
    touch('skill', 'reset');
  };
  const skillAt = skills.findIndex((r) => r.officer === who.officer);
  const moveSkill = (delta: -1 | 1): void => {
    const to = skillAt + delta;
    if (skillAt < 0 || to < 0 || to >= skills.length) return;
    const next = [...skills];
    [next[skillAt], next[to]] = [next[to]!, next[skillAt]!];
    setSkills(next); touch('skill');
  };

  const custom = (k: 'tactic' | 'skill'): boolean =>
    dirty[k] === 'edit' || (dirty[k] === 'clean' && !!(k === 'tactic' ? squad.policy?.tactics : squad.policy?.skills));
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
  // 순위 글자(「1순위」 · 「#1」 · 「第1位」 …)의 폭 — 열 언어 가운데 가장 긴 것(2026-12-04 기획자), 엠블럼이 언어마다 같은 자리에 선다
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
              {/* 책략 판 — 오른쪽 끝에 순위 사슬 「[1순위] > [2순위] > [3순위]」, 엠블럼마다 정한 방침(A · B) (2026-12-04 기획자) */}
              {tab === 'tactic' && tacticOpen && slots.length > 0 && (
                <span className="gpl-chain" data-field="tacticChain">
                  {slots.slice(0, MAX_TACTIC_SLOTS).map((e, k) => (
                    <span key={k} className="gpl-chain-step" data-tactic={e.tactic} data-aim={aimLetter(e) ?? ''}>
                      {k > 0 && <i className="gpl-chain-gt" aria-hidden="true">&gt;</i>}
                      <SlotEmblem id={shownOf(e.tactic)} rank={aimLetter(e)} />
                    </span>
                  ))}
                </span>
              )}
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

            {/*
              * 책략 (2026-12-04 기획자) — 1 · 2 · 3순위 두루마리(`field-frame`)가 한 줄에 셋. 누르면 그 순위를 고르고, 고른 순위(또는 빈 순위)를 다시 누르면
              * 등록 팝업(장수 상세와 같은 엠블럼 판 넷 × 두 줄 + 설명). 밑 줄은 고른 순위의 책략 + 「방침」 제목, 그 밑에 발동 확률 하한 · 대상 두 갈래
              */}
            {tab === 'tactic' && !tacticOpen && <p className="hint gpl-none" data-field="tacticOff">{t('gp.tab.tactic.off')}</p>}
            {tab === 'tactic' && tacticOpen && (
              <div className="gpl-one gpl-tac-tab" data-officer={who.officer} data-slot={si} data-tactic={entry?.tactic} data-learned={canRegister ? '1' : '0'}>
                {/* 순위 두루마리 셋 — 엠블럼 오른쪽 아래에 순위 숫자(빈 순위는 흑백 엠블럼). 고른 순위는 두루마리가 초록 네온 */}
                <div className="gpl-slots" data-field="tacticSlots">
                  {Array.from({ length: MAX_TACTIC_SLOTS }, (_, k) => {
                    const e = slots[k];
                    const open = canRegister && k <= slots.length;
                    const shown = e ? shownOf(e.tactic) : undefined;
                    const on = canRegister && k === si;
                    return (
                      <span key={k} className="gpl-slot-w">
                        <button type="button" className="gpl-slot" data-slot={k} data-action="pickSlot" data-on={on ? '1' : '0'}
                          data-open={open ? '1' : '0'} data-tactic={e?.tactic ?? ''} aria-pressed={k === si} disabled={!open}
                          aria-label={t('gp.slot.n', { n: k + 1 })}
                          onClick={() => {
                            // 다른 순위의 찬 칸은 고르기만 — 고른 칸 · 빈 칸은 등록 팝업. 누를 때마다 체크가 한 번 떤다
                            setTacIdx(k);
                            setSlotHit((h) => h + 1);
                            if (k === si || !e) setPicker({ kind: 'tactic', slot: k });
                          }}>
                          <SlotEmblem id={shown} rank={k + 1} />
                        </button>
                        {/* 고른 순위의 체크 — 대상 종이의 체크와 같은 그림 · 크기, 오른쪽 위에 고정. 누른 순간만 [+]처럼 기울며 떤다(2026-12-04 기획자).
                            두루마리 밖(형제)이라 두루마리의 초록 네온이 안 묻는다 */}
                        {on && <img key={`ok${slotHit}`} className={`gpl-slot-ok${slotHit ? ' gpl-shake' : ''}`} data-field="slotCheck" src="icons/confirm.png" alt="" draggable={false} />}
                      </span>
                    );
                  })}
                </div>
                {/* 고른 순위의 책략(누르면 설명 팝업) + 「방침」 제목 */}
                <div className="gpl-tac-now" data-field="tacticNow">
                  {entry
                    ? (
                      <button type="button" className="gpl-now-ic" data-action="tacticInfo" data-tactic={entry.tactic} aria-label={tacticName(shownOf(entry.tactic))}
                        onClick={() => setTacInfo(entry.tactic)}>
                        <SlotEmblem id={shownOf(entry.tactic)} rank={si + 1} />
                      </button>
                    )
                    : <span className="gpl-now-ic" data-empty=""><SlotEmblem rank={canRegister ? si + 1 : undefined} /></span>}
                  <span className="gpl-now-ttl">{t('gp.tac.policy')}</span>
                </div>
                {/* 최소 확률 — 글은 왼쪽, [+] · 두루마리는 오른쪽. 고른 칸이 비면 회색. 90%는 파랑 · 30%는 빨강(2026-12-04 기획자) */}
                <div className="gpl-chance" data-field="chance" data-value={entry ? chanceNow : ''} data-empty={entry ? '0' : '1'}>
                  <span className="lbl">{t('gp.tac.minChance')}</span>
                  <button key={`b${bump}`} type="button" className={`gpl-step${bump ? ' gpl-shake' : ''}`} data-action="chanceUp" aria-label="+" disabled={!entry} onClick={cycleChance}>
                    <img src={gameIconUrl('mk-plus')} alt="" draggable={false} />
                  </button>
                  <span className="gpl-chance-v" data-field="chanceValue">
                    <span key={`v${bump}`} className={`n${bump ? ' gpl-pop' : ''}`}
                      data-edge={!entry ? '' : chanceNow >= CHANCE_STEPS[CHANCE_STEPS.length - 1]! ? 'max' : chanceNow <= CHANCE_STEPS[0]! ? 'min' : ''}>
                      {entry ? `${chanceNow}%` : '—'}
                    </span>
                  </span>
                </div>
                {/* 대상 두 갈래 — 행동 판의 종이 두 장이 남은 높이를 반씩. 고른 것은 초록 네온(.7초씩)과 오른쪽 아래 체크(통통 튄다).
                    종이마다 「(A) · (B)」 제목 + 설명(`AimText`). 고른 칸이 비었으면 두 장 모두 회색 안내 */}
                <div className="gpl-aims" data-field="aim" data-aim={aimNow ?? ''}>
                  {[0, 1].map((j) => {
                    const a = aims?.[j];
                    const on = !!a && a === aimNow;
                    return (
                      <button key={j} type="button" className="gpl-paper gpl-aim" data-action="pickAim" data-aim={a ?? ''} data-on={on ? '1' : '0'}
                        disabled={!a} aria-pressed={on} onClick={() => a && patch({ aim: a })}>
                        <AimText n={AIM_LETTERS[j]!} text={a ? t(`gp.aim.${a}` as StringKey) : t('gp.tac.pickFirst')} muted={!a} />
                        {on && <img className="gpl-aim-ok" src="icons/confirm.png" alt="" draggable={false} />}
                      </button>
                    );
                  })}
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
      {tacInfoDef && <TacticModal tactic={tacInfoDef} onClose={() => setTacInfo(null)} />}
      {picker?.kind === 'tactic' && (
        <TacticPickModal
          learned={learned.filter((id) => !slots.some((e, j) => j !== picker.slot && e.tactic === id))}
          usable={(id) => canUse(who.officer, id)}
          shownOf={shownOf}
          start={slots[picker.slot]?.tactic}
          onClose={() => setPicker(null)}
          onPick={(id) => { register(picker.slot, id); setPicker(null); }}
        />
      )}
      {picker && picker.kind !== 'leave' && picker.kind !== 'tactic' && (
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
              onSkillWhen={(i, when) => { setSkills(skills.map((r, j) => (j === i ? { ...r, when } : r))); touch('skill'); setPicker(null); }}
              onStep={setPicker}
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

/**
 * 책략 등록 팝업 (2026-12-04 기획자) — 윗 판: 이 장수의 책략 여덟 칸(넷 × 두 줄). 다른 순위에 든 책략은 빼고 당겨 채우며, 이 칸에 책략이 있으면
 * **맨 끝 칸(둘째 줄 넷째)이 흑백 「비우기」**다 — 고르고 [선택하기]면 이 칸을 비운다. 배운 것이 일곱을 넘쳐 자리가 모자라면 이 칸의 지금 책략을 뺀다
 * (다시 골라도 그대로라서). 나머지 빈 칸 · 수성전에서 못 쓰는 책략은 흑백. 아랫 판: 고른 책략의 이름 · MP · 설명(없으면 「배운 책략이 없음」).
 */
const CLEAR = '__clear__';
/**
 * 대상 종이의 글 — 「(A) · (B)」 제목(진하게, 글의 1.2배) 뒤에 띄어쓰기 하나로 설명을 바로 잇는다 — 모든 언어 · 모든 글 같은 꼴
 * (2026-12-05 기획자. 그 전에는 한 줄에 드는 설명만 제목 다음 줄로 내렸다). 배운 책략이 없으면(`muted`) 같은 꼴의 회색 안내
 */
function AimText({ n, text, muted }: { n: string; text: string; muted: boolean }): React.JSX.Element {
  return (
    <span className={`gpl-aim-body${muted ? ' hint-none' : ''}`}>
      <b>({n})</b> <span className="gpl-aim-tx">{aimNodes(text)}</span>
    </span>
  );
}

/** 대상 두 갈래의 이름 — 종이의 「방침 (A) · (B)」, 제목 줄 순위 사슬의 엠블럼 글자(2026-12-04 기획자) */
const AIM_LETTERS = ['A', 'B'] as const;
/** 이 줄이 고른 대상 갈래의 글자 — 대상이 없는 책략이면 `undefined` */
function aimLetter(rule: Pick<TacticRule, 'tactic' | 'aim'>): string | undefined {
  const aim = ruleAim(rule);
  const two: readonly TacticAim[] = TACTIC_AIMS[rule.tactic] ?? [];
  const k = aim ? two.indexOf(aim) : -1;
  return k >= 0 ? AIM_LETTERS[k] : undefined;
}

/** 순위 엠블럼 — 책략 그림(없으면 흑백 빈 엠블럼) + 오른쪽 아래 글자(순위 숫자 · 방침 글자, `rank`가 없으면 안 적는다) */
function SlotEmblem({ id, rank }: { id?: TacticId | undefined; rank?: number | string | undefined }): React.JSX.Element {
  return (
    <span className="gpl-emb" data-empty={id ? undefined : ''}>
      {id ? <TacticIcon id={id} /> : <img src={gameIconUrl('tactic-empty')} alt="" draggable={false} />}
      {rank !== undefined && <b className="gpl-emb-no">{rank}</b>}
    </span>
  );
}

function TacticPickModal({ learned, usable, shownOf, start, onClose, onPick }: {
  learned: readonly TacticId[]; usable: (id: TacticId) => boolean; shownOf: (id: TacticId) => TacticId;
  start: TacticId | undefined; onClose: () => void; onPick: (id: TacticId | null) => void;
}): React.JSX.Element {
  const clearable = start !== undefined;
  const list = clearable && learned.length >= TACTIC_SLOTS ? learned.filter((id) => id !== start) : [...learned];
  const cells = list.slice(0, clearable ? TACTIC_SLOTS - 1 : TACTIC_SLOTS);
  // 빈 순위로 열면 아무것도 안 고른 채 — 설명 칸은 「책략을 선택해주세요.」(2026-12-04 기획자)
  const [sel, setSel] = useState<string | undefined>(start && cells.includes(start) ? start : undefined);
  const def = sel && sel !== CLEAR ? tacticById.get(shownOf(sel as TacticId)) : undefined;
  const ok = sel === CLEAR || (!!sel && usable(sel as TacticId) && sel !== start);
  return (
    <div className="modal-back" data-modal="tacticPick" onClick={onClose}>
      <div className="modal mod-plank gpl-pick" onClick={(e) => e.stopPropagation()}>
        <p className="modal-ttl" data-field="pickTitle">{t('gp.pick.tactic')}</p>
        {/* 엠블럼 여덟 칸은 고유기술 판(`panel-battle-skill`), 설명은 그 밑 두루마리(`field-frame`) (2026-12-04 기획자) */}
        <div className="gpl-pick-board" data-field="tacticScroll" data-count={cells.length}>
          <div className="gpl-pick-grid">
            {Array.from({ length: TACTIC_SLOTS }, (_, k) => {
              const id = cells[k];
              if (k === TACTIC_SLOTS - 1 && clearable) {
                return (
                  <button key="clear" type="button" className="gpl-tac-slot gpl-tac-clear" data-action="pickClear" data-on={sel === CLEAR ? '1' : '0'}
                    aria-pressed={sel === CLEAR} aria-label={t('gp.pick.clear')} onClick={() => setSel(CLEAR)}>
                    {/* 「아무것도 안 든다」 — 전투 장수 카드의 빈손과 같은 그림 · 같은 금테 원 */}
                    <img src="icons/facility/empty-hand.png" alt="" draggable={false} />
                  </button>
                );
              }
              if (!id) return <span key={`e${k}`} className="gpl-tac-slot" data-empty=""><img src={gameIconUrl('tactic-empty')} alt="" draggable={false} /></span>;
              const shown = shownOf(id);
              const can = usable(id);
              return (
                <button key={id} type="button" className="gpl-tac-slot" data-action="pickTactic" data-tactic={id} data-on={id === sel ? '1' : '0'}
                  data-off={can ? '0' : '1'} disabled={!can} aria-pressed={id === sel} aria-label={tacticName(shown)} onClick={() => setSel(id)}>
                  <TacticIcon id={shown} />
                </button>
              );
            })}
          </div>
        </div>
        <div className="gpl-pick-desc">
          <p className="gpl-tac-desc" data-field="tacticDesc">
            {sel === CLEAR ? <span className="none" data-field="clearDesc">{t('gp.pick.clear')}</span>
              : def ? (
                <><b className="nm">{pickTacticName(def)}</b>{' '}<span className="mp">MP {def.mpCost}</span>{' '}{pickTacticText(def)}</>
              ) : cells.length === 0 ? <span className="none" data-field="noTactic">{t('gp.tac.none')}</span>
              : <span className="none" data-field="pickPrompt">{t('gp.pick.prompt')}</span>}
          </p>
        </div>
        <button className="btn primary wide" data-action="pickOk" disabled={!ok} onClick={() => onPick(sel === CLEAR ? null : (sel as TacticId))}>
          <span className="lbl">{t('gp.pick.ok')}</span>
        </button>
        <button className="btn wide" data-action="pickBack" onClick={onClose}>
          <span className="lbl">{t('tut.back')}</span>
        </button>
      </div>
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
  onSkillWhen: (i: number, when: SkillCondition) => void;
  onStep: (p: Picker) => void;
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
    case 'skillWhen': {
      const now = props.skills[p.index]?.when;
      return (
        <>
          <p className="modal-ttl">{t('gp.add.when')}</p>
          <div className="gpl-choices">
            {SKILL_CONDITIONS.map((c) => choice(c, t(`gp.when.${c}`), () => props.onSkillWhen(p.index, c), c === now))}
          </div>
          {cancel}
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
    case 'tactic':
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
