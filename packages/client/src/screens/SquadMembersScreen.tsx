/**
 * 부대 편집 — 농지 보초병 배치의 틀을 빌린 한 화면 (pptx 68·71쪽, 2026-09-17 · 2026-11-17 기획자 개편)
 *
 * ```
 * [← 목록으로]                부대 편집
 * ┌ 판 ────────────────────────────────────────┐
 * │ ⚔ (King) ♜ 5  💪 903  ✔   🏅 12 (57%)        │  ← 병영 메인 「부대」의 그 칸 한 줄(`ForceLine`) 그대로 — 고치는 대로 바뀐다
 * └────────────────────────────────────────────┘
 * ┌ 판 ────────────────────────────────────────┐
 * │ 구성원 변경 (2/3 명)                         │
 * │ 기물   명단        레벨  상태  병기구          │
 * │ ♚     꼬마 가후    Lv1   💪    —             │  ← 찬 줄을 누르면 장수 카드의 [해제하기]
 * │ ♜     ━ 부대원 지정 ━                     │  ← 빈 자리(옥색 획) → 장수 고르기
 * │ ♛ …                                        │  ← King 밖의 기물 아이콘은 눌러서 바꾼다
 * │       ━ 자리 없음 ━                          │  ← 3v3의 아래 두 줄은 흐리게
 * └────────────────────────────────────────────┘
 * [ 부대 배치 ] [ 아이템   ]
 * [ 행동 방침 ] [ 부대 저장 ]   ← 행동 방침은 수성군만
 * ```
 *
 * ────────────────────────────────────────────────────────────────
 * 저장은 [저장] 한 번이다 ★ (2026-11-17 기획자 — 서버와 바뀔 때마다 주고받지 않는다)
 * ────────────────────────────────────────────────────────────────
 *
 * 부대원 · 배치 · 행동 방침 · 아이템을 이 화면이 **들고만 있다**(초안). 배치 편집 · 행동 방침 · 아이템은 이 화면 안의 걸음이고,
 * 거기서 고른 것도 초안으로 돌아온다. [저장]이 `applyDraft()` 하나로 계정에 얹고(`saveSquadSlot` — 덜 찬 부대도 저장된다,
 * 부대원이 없으면 칸을 비운다) 목록으로 간다 — 계정 저장 큐가 `PUT` 한 번을 보낸다. 위쪽 [← 목록으로]는 버리고 나간다(바꿨으면 묻는다).
 *
 * 맨 위 판 · 아이템 · 행동 방침은 **초안을 얹은 계정**(`work`)을 본다 — 「저장하면 이렇게 된다」를 그대로 보인다.
 * 계정을 통째로 들고 있지 않는 이유: 그 사이 군량 · 시간 정산으로 계정이 바뀌어도 낡은 값으로 덮지 않게, 늘 지금 계정 위에 초안을 다시 얹는다.
 *
 * ────────────────────────────────────────────────────────────────
 * 기물 · 장수는 겹칠 수 없다 — 겹치면 맞바꾼다
 * ────────────────────────────────────────────────────────────────
 *
 * 엔진의 유닛 이름이 `{진영}-{기물}`이라 한 부대에 같은 기물이 둘일 수 없다. 기물을 바꾸면 그 기물을 쓰던 줄과 **기물을 맞바꾸고**
 * (장수는 제 줄에 남는다 — 농지와 같다), 다른 줄에 있는 장수를 고르면 **두 줄이 장수를 맞바꾼다.**
 */

import { HomeContext, PlaceBar } from './PlaceBar.tsx';
import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { itemById, officerById } from '@samchess/data';
import type { ItemData } from '@samchess/data';
import {
  PIECE_TYPES, canCarryItem, carriedCount, carryItem, firstSquadPending,
  garrisonMissionPending, heldFor, isInjured, officerDuty, marketHeldCount, marketUnits, officerRankRows, pendingGuide, remapDeployment, saveSquadSlot,
  SQUAD_MAX, defenseRate, squadAt, squadById, squadSlot, sumTally, uncarryItem, validateSquad,
} from '@samchess/meta';
import type { DefenseSummary } from '@samchess/meta';
import { fetchDefense } from '../meta/defense.ts';
import { ForceLine } from './PlaceScreen.tsx';
import { Say } from './Steward.tsx';
import { CmdPanel } from './CmdPanel.tsx';
import { guidesEnabled } from './guideScript.ts';
import { useGuide } from './useGuide.tsx';
import type { PlayerProfile, RosterPick, Squad, SquadRole } from '@samchess/meta';
import type { OfficerId, PieceType } from '@samchess/rules';
import { currentSession } from '../meta/auth.ts';
import { placeBackdrop } from './backdrop.ts';
import { OfficerPickModal } from './OfficerListScreen.tsx';
import { stripBackArrow } from './RankingCommon.tsx';
import { OfficerDetailModal } from './OfficerDetail.tsx';
import { ScreenChrome } from './ScreenChrome.tsx';
import { GameIcon, HealthIcon } from './GameIcon.tsx';
import { SquadDeployScreen } from './SquadDeployScreen.tsx';
import { Pager } from './PagerButton.tsx';
import { GarrisonPolicyScreen } from './GarrisonPolicyScreen.tsx';
import { SQUAD_ROWS } from './SquadViewScreen.tsx';
import { ROLE_BADGE } from './SquadListScreen.tsx';
import { OfficerStand } from './OfficerArt.tsx';
import { BlinkGlow, STAND_GLOW, equipBlink, itemBlink } from './BlinkGlow.tsx';
import type { BlinkTone } from './BlinkGlow.tsx';
import { LevelBadge } from './LevelBadge.tsx';
import { pieceArtUrl } from '../ui/pieceIcon.ts';
import { t } from '../i18n/index.ts';
import { useLang } from '../i18n/useLang.ts';
import { useFitText } from './useFitText.ts';
import { pickEquipName, pickEquipText, pickMarketItemName, pickMarketItemText, pickOfficerName, pickOfficerNameById } from '../i18n/story.ts';
import { reasonText } from '../i18n/reason.ts';

/**
 * 새 부대의 처음 포지션 (2026-09-17 기획자 확정 — 그때의 5v5 차례). 부대 통합(2026-11-30) 뒤로는 칸이 언제나 **다섯 줄**이고
 * 3 ~ 5명을 채우면 성립한다 — 줄 수 · 「자리 없음」은 화면 단계(5단계)에서 다시 정한다.
 */
const START_PIECES: readonly PieceType[] = ['King', 'Rock', 'Queen', 'Bishop', 'Knight'];
/** King 줄 밖에서 고를 수 있는 기물 — King은 맨 윗줄에 박혀 있다 */
const SWAP_PIECES: readonly PieceType[] = PIECE_TYPES.filter((p) => p !== 'King');


/** 빈 칸을 채울 껍데기 — 칸(역할)과 처음 포지션만 있다 (2026-11-14 부대 개편 — 이름 걸음이 없어졌다) */
export function emptySquad(role: SquadRole): Squad {
  return {
    id: squadSlot(role), role,
    picks: START_PIECES.map((piece) => ({ piece, officer: '' as OfficerId })),
    deploy: { P1: null, P2: null }, record: {},
  };
}

/** 줄 하나 — 기물과 장수(빈 자리면 `''`) */
interface Slot { piece: PieceType; officer: OfficerId | '' }

/**
 * 정원만큼의 줄 — King 줄이 맨 위, 저장된 부대원은 그 차례대로, 모자란 줄은 처음 포지션에서 아직 안 쓴 기물로 채운다
 * (덜 찬 부대는 찬 자리만 저장되므로 빈 줄의 기물은 다시 연다).
 */
function slotsOf(squad: Squad): Slot[] {
  const size = SQUAD_MAX;
  const king = squad.picks.find((p) => p.piece === 'King');
  const out: Slot[] = [{ piece: 'King', officer: king?.officer ?? '' }];
  for (const p of squad.picks) if (p.piece !== 'King') out.push({ piece: p.piece, officer: p.officer });
  for (const piece of [...START_PIECES, ...SWAP_PIECES]) {
    if (out.length >= size) break;
    if (!out.some((s) => s.piece === piece)) out.push({ piece, officer: '' });
  }
  return out.slice(0, size);
}

/**
 * 지닌 것 바꾸기 — **고른 차례대로** 쌓는다(보관함의 남은 수가 차례에 따라 달라진다).
 * `none`은 회수, `item`은 보관함의 아이템 id — 병기도 보관함의 1회용 아이템이다(2026-11-28 대장간 연구 개편)
 */
export type HeldOp =
  | { officer: OfficerId; kind: 'none' }
  | { officer: OfficerId; kind: 'item'; item: string };

/** 초안 — 부대원 · 배치(만들 때의 부대원과 함께) · 방침 · 아이템 */
interface Draft {
  slots: Slot[];
  /** 배치는 **그 배치를 만든 부대원**과 함께 든다 — 부대원이 바뀌면 줄 차례대로 물려준다(`remapDeployment`) */
  deployFor: RosterPick[];
  deploy: Squad['deploy'];
  policy: Squad['policy'];
  held: HeldOp[];
}

const picksOf = (slots: readonly Slot[]): RosterPick[] =>
  slots.filter((s): s is { piece: PieceType; officer: OfficerId } => s.officer !== '').map((s) => ({ piece: s.piece, officer: s.officer }));

/**
 * **초안을 계정에 얹는다** — 화면이 보는 「저장하면 이렇게 된다」(`work`)와 [저장]이 같은 함수다.
 * 부대 칸은 `saveSquadSlot`(덜 찬 부대도 · 부대원이 없으면 비운다). 지닌 것은 **한 장수에 하나**(GDD §6.5) — 다른 것을 주면 든 것은 보관함으로 돌아간다
 */
export function applyHeld(profile: PlayerProfile, op: HeldOp): PlayerProfile {
  if (op.kind === 'none') return uncarryItem(profile, op.officer);
  if (profile.marketCarry?.[op.officer] === op.item || !canCarryItem(profile, op.officer, op.item).ok) return profile;
  return carryItem(profile, op.officer, op.item);
}

/** 아이템의 이름 · 효과 — 장터 품목이든 병기든 같은 규약(`nameI18n?.[lang] ?? name`)이라 갈래를 안 가른다 */
const itemName = (item: ItemData): string => (item.source === 'forge' ? pickEquipName(item) : pickMarketItemName(item));
const itemText = (item: ItemData): string => (item.source === 'forge' ? pickEquipText(item) : pickMarketItemText(item));

function applyDraft(profile: PlayerProfile, squad: Squad, draft: Draft, nowMs?: number): PlayerProfile {
  const picks = picksOf(draft.slots);
  const deploy = remapDeployment(draft.deployFor, picks, draft.deploy);
  let next = saveSquadSlot(profile, {
    role: squad.role, picks, deploy,
    ...(draft.policy ? { policy: draft.policy } : {}),
  }, nowMs);
  for (const op of draft.held) next = applyHeld(next, op);
  return next;
}

export function SquadMembersScreen({ profile, draft: start, base, onChange, onBack, onSave }: {
  profile: PlayerProfile;
  /** 고치는 칸의 부대(빈 칸이면 `emptySquad`) */
  draft: Squad;
  /** 저장돼 있는 원본 — **빈 칸이면 `null`** */
  base: Squad | null;
  /** 안내 무관의 「들었다」 · 장수 고르기 팝업 안의 레벨업 — 초안과 상관없이 곧장 계정에 */
  onChange: (p: PlayerProfile) => void;
  /** 저장하지 않고 나간다 — 부대 관리 목록으로 */
  onBack: () => void;
  /** [저장] — 초안을 지금 계정에 얹는 함수를 넘긴다(시각은 부르는 쪽이 넣는다). `picks`는 농지 파수꾼 확인용 */
  onSave: (apply: (p: PlayerProfile, nowMs: number) => PlayerProfile, picks: RosterPick[]) => void;
}): React.JSX.Element {
  useLang();
  const squad = start;
  const size = SQUAD_MAX;
  const isNew = base === null;

  const [draft, setDraft] = useState<Draft>(() => ({
    slots: slotsOf(start),
    deployFor: base ? base.picks : [],
    deploy: base ? base.deploy : { P1: null, P2: null },
    policy: base?.policy,
    held: [],
  }));
  const [first] = useState(() => JSON.stringify(draft));
  const dirty = JSON.stringify(draft) !== first;

  /** 걸음 — 편집 본판 · 배치 편집 · 행동 방침 */
  const [view, setView] = useState<'main' | 'deploy' | 'policy'>('main');
  /** 장수를 넣을 줄 — 장수 고르기 팝업이 떠 있는 동안만 */
  const [picking, setPicking] = useState<number | null>(null);
  const [defense, setDefense] = useState<DefenseSummary | null>(null);
  useEffect(() => {
    if (squad.role !== 'defense') return;
    let alive = true;
    void fetchDefense().then((d) => { if (alive && d) setDefense(d.summary); });
    return () => { alive = false; };
  }, [squad.role]);
  /** 기물을 바꾸려고 누른 줄 */
  const [swapRow, setSwapRow] = useState<number | null>(null);
  /** 카드로 연 장수 — [아이템] · [해제하기] */
  const [cardOf, setCardOf] = useState<OfficerId | null>(null);
  /** 이미 다른 자리에 선 장수를 골랐다 — 「변경할까요?」 (2026-12-03 기획자). `where`는 지금 선 곳(부대 · 농지)과 기물 */
  const [dupe, setDupe] = useState<{ row: number; officer: OfficerId; where: 'attack' | 'defense' | 'guard'; piece: PieceType } | null>(null);
  /** 카드의 [아이템]으로 연 고르기 팝업 — 그 장수 */
  /** 아이템을 든 장수를 수성군에 넣으려 한다 — 「아이템 해제」 (2026-12-05 기획자). 확인하면 그 줄에 넣고 아이템은 보관함으로 */
  const [itemAsk, setItemAsk] = useState<{ row: number; officer: OfficerId } | null>(null);
  /** 바꾼 채 [← 목록으로]를 눌렀다 */
  const [leaving, setLeaving] = useState(false);
  /** [저장하기]를 눌렀다(부대가 성립할 때) — 「부대 배치 화면으로 이동합니다」 [기본 배치] · [확인] (2026-12-03 기획자) */
  const [saveAsk, setSaveAsk] = useState(false);
  /** 수성군의 방침 물음 — 배치를 정한 뒤(기본 배치든 배치 화면이든) 「수비 방침 화면으로 이동합니다.」 [기본 방침] · [확인]. 값은 정한 배치 (2026-12-03 기획자) */
  const [policyAsk, setPolicyAsk] = useState<Squad['deploy'] | null>(null);
  /** 방침 화면이 끝나면 함께 저장할 배치 — 저장 흐름으로 방침 화면에 들어왔을 때만 */
  const [policyDeploy, setPolicyDeploy] = useState<Squad['deploy'] | null>(null);
  /** 머리의 [도시로] — 고친 것이 있으면 [나가기]를 묻고 간다. 배치 · 방침 걸음에서 누르면 본판으로 돌아와 언제나 묻는다(그 걸음의 고친 것도 버려진다) */
  const home = useContext(HomeContext);
  const homeFromStep = (): void => { setView('main'); askLeave(() => home?.()); };
  /** [나가기]가 갈 곳 — 머리의 [도시로]는 도시, 바닥의 [뒤로 가기]는 부대 관리 */
  const leaveGo = useRef<() => void>(() => home?.());
  const askLeave = (go: () => void): void => { leaveGo.current = go; setLeaving(true); };

  const picks = picksOf(draft.slots);
  const check = validateSquad(profile, { picks });
  const complete = check.ok;
  // [부대 배치] · [AI 수비 방침]이 꺼져 있다가 켜지는 순간에만 초록 네온 두 번 — 「켜졌다」를 알린다(누르라는 신호가 아니다, 2026-12-03 기획자)
  const wasComplete = useRef(complete);
  const [justOn, setJustOn] = useState(false);
  useEffect(() => {
    const was = wasComplete.current;
    wasComplete.current = complete;
    if (!complete) { setJustOn(false); return; }
    if (was) return;
    setJustOn(true);
    const id = setTimeout(() => setJustOn(false), 1000);
    return () => clearTimeout(id);
  }, [complete]);
  /** 초안을 얹은 계정 — 맨 위 판 · 아이템 · 행동 방침이 본다 */
  const work = useMemo(() => applyDraft(profile, squad, draft), [profile, squad, draft]);
  const workSquad = squadById(work, squad.id) ?? null;
  // 맨 위 줄의 승리 수 · 수성 성공 — 병영 메인과 같은 값(공격대는 그 칸의 부대 전적, 수성군은 방어 기록)
  const atk = sumTally(squadAt(profile, 'attack')?.record ?? {});

  const setSlots = (fn: (slots: Slot[]) => Slot[]): void => setDraft((d) => ({ ...d, slots: fn(d.slots) }));
  /** 줄에 장수를 넣는다 — 다른 줄에 있던 장수면 두 줄이 맞바꾼다 */
  const assign = (row: number, officer: OfficerId): void => setSlots((slots) => {
    const mine = slots[row]!.officer;
    return slots.map((s, i) => (i === row ? { ...s, officer } : s.officer === officer ? { ...s, officer: mine } : s));
  });
  /**
   * 줄에 장수를 세운다 — 수성군은 아이템을 안 든다(2026-12-05 기획자). 든 것이 있으면(초안까지 얹은 계정 기준) 「아이템 해제」를 먼저 묻는다
   */
  const place = (row: number, officer: OfficerId): void => {
    if (squad.role === 'defense' && heldFor(work, officer)) { setItemAsk({ row, officer }); return; }
    assign(row, officer); setPicking(null);
  };
  const release = (officer: OfficerId): void => setSlots((slots) => slots.map((s) => (s.officer === officer ? { ...s, officer: '' } : s)));
  /** 줄의 기물을 바꾼다 — 그 기물을 쓰던 줄과 기물을 맞바꾼다(장수는 제 줄에 남는다) */
  const swapPiece = (row: number, piece: PieceType): void => setSlots((slots) => {
    const from = slots[row]!.piece;
    if (from === piece || from === 'King') return slots;
    return slots.map((s, i) => (i === row ? { ...s, piece } : s.piece === piece ? { ...s, piece: from } : s));
  });

  // ── 안내 ──
  // 첫 편성(2026-11-13) — 새 3v3 공격대면 무관이 King → Rock → Queen → [부대 배치] → [저장]으로 이끈다
  const [guidesOn] = useState(guidesEnabled);
  const mission = guidesOn && isNew && squad.id === squadSlot('attack') && firstSquadPending(profile);
  const lead = draft.slots.findIndex((s) => !s.officer);
  const filledN = lead < 0 ? draft.slots.length : lead;
  // 수비군 설정 미션(2026-11-13) — 3v3 수성군이 완성돼 있으면 [행동 방침]으로 (옛 부대 현황의 [수비군 설정] 자리)
  const policyMission = guidesOn && squad.id === squadSlot('defense') && garrisonMissionPending(profile);
  const quiet = view !== 'main' || picking !== null || swapRow !== null || cardOf !== null || saveAsk || policyAsk !== null || dupe !== null || itemAsk !== null;
  const guide = useGuide(
    profile, onChange,
    quiet ? null
      : policyMission ? pendingGuide(profile, 'squadView', { squad: true })
        : pendingGuide(profile, 'squadEdit', { squad: isNew && squad.id === squadSlot('attack'), filled: filledN }),
    'squadEdit',
  );
  const cueRow = mission && filledN < size ? filledN : null;

  const save = (): void => onSave((p, nowMs) => applyDraft(p, squad, draft, nowMs), picks);
  /** 배치까지 정한 초안으로 저장 — 배치 화면의 [완료] · 물음의 [기본 배치](배치를 비우면 기본 자리) */
  const saveWith = (deploy: Squad['deploy'], policy?: Squad['policy'] | null): void => {
    // `policy` — 없으면 초안의 방침 그대로, `null`이면 기본 방침(방침 물음의 [기본 방침])
    const d = { ...draft, deployFor: picks, deploy, ...(policy === undefined ? {} : { policy: policy ?? undefined }) };
    onSave((p, nowMs) => applyDraft(p, squad, d, nowMs), picks);
  };
  /** 배치를 정했다 — 공격대는 곧장 저장, 수성군은 방침을 한 번 더 묻는다(방침 화면 → 저장) */
  const deployChosen = (deploy: Squad['deploy']): void => {
    if (squad.role === 'defense') { setView('main'); setPolicyAsk(deploy); } else saveWith(deploy);
  };
  /** [저장하기] — 성립한 부대는 배치를 묻고, 덜 찬 부대(판에 안 선다)는 그대로 저장한다 */
  const trySave = (): void => (complete ? setSaveAsk(true) : save());

  // ── 걸음: 배치 편집 ──
  if (view === 'deploy') {
    return (
      <SquadDeployScreen
        profile={profile}
        onProfile={onChange}
        mission={mission}
        squad={{ ...squad, picks }}
        // 배치를 만든 부대원에서 지금 부대원으로 줄 차례대로 물려받는다(68·69쪽)
        initial={remapDeployment(draft.deployFor, picks, draft.deploy)}
        isNew={draft.deployFor.length === 0}
        // 수성군은 배치 다음에 방침이 남아 있다 — [수비 방침 설정], 공격대는 [배치 완료]로 저장(2026-12-03 기획자)
        doneLabel={t(squad.role === 'defense' ? 'squad.deploy.toPolicy' : 'squad.deploy.done')}
        onBack={() => setView('main')}
        onHome={homeFromStep}
        // 배치를 마치면 곧장 부대까지 저장하고 부대 관리로 (2026-12-03 기획자 — [저장하기] → [확인] → 배치 → 저장)
        onSave={deployChosen}
      />
    );
  }

  // ── 걸음: 행동 방침 (수성군) — 초안을 얹은 계정 위에서 고치고, 저장한 방침만 초안으로 가져온다 ──
  if (view === 'policy' && workSquad) {
    return (
      <GarrisonPolicyScreen
        profile={work}
        squad={workSquad}
        // [뒤로 가기]는 한 걸음 앞의 배치 편집으로(2026-12-04 기획자 — 부대 편집까지 빠졌다). 막 정한 배치를 초안에 얹어 그 자리 그대로 다시 연다
        onBack={() => {
          if (policyDeploy) setDraft((d) => ({ ...d, deployFor: picks, deploy: policyDeploy }));
          setPolicyDeploy(null);
          setView(policyDeploy ? 'deploy' : 'main');
        }}
        onHome={homeFromStep}
        // 저장 흐름으로 들어왔으면 방침 [저장]이 부대 · 배치 · 방침을 한 번에 저장하고 부대 관리로 (2026-12-03 기획자)
        // 카드 좌표는 막 정한 배치(아직 저장 전)
        {...(policyDeploy?.P2 ? { deploy: policyDeploy.P2 } : {})}
        {...(policyDeploy ? { onSaved: (next: PlayerProfile) => saveWith(policyDeploy, squadById(next, squad.id)?.policy ?? null) } : {})}
        onChange={(next) => {
          const policy = squadById(next, squad.id)?.policy;
          if (JSON.stringify(policy) !== JSON.stringify(workSquad.policy)) setDraft((d) => ({ ...d, policy }));
          // 안내 무관의 「들었다」는 곧장 계정에 — 초안이 아니다
          if (next.guide !== work.guide) onChange({ ...profile, ...(next.guide ? { guide: next.guide } : {}) });
        }}
      />
    );
  }

  // ── 본판 ──
  const cardRows = cardOf ? officerRankRows(work) : [];
  const card = cardOf ? cardRows.find((r) => r.officer === cardOf) ?? null : null;
  const now = Date.now();

  return (
    <ScreenChrome
      backdrop={placeBackdrop('barracks', profile.cityLevel)}
      className="scr-squad-edit scr-squad-members"
      account={currentSession()?.email ?? null}
    >
      <PlaceBar title={t('squad.edit.title')} onHome={() => (dirty ? askLeave(() => home?.()) : home?.())}
        data={{ 'data-screen': 'squadEdit', 'data-squad': squad.id, 'data-new': isNew ? '1' : '0', 'data-dirty': dirty ? '1' : '0' }} />

      <div className="place-body sqe-body">
        {/* 맨 위 판 — 병영 메인 「부대」의 그 칸 한 줄 그대로(`ForceLine` — 메달 · King · 수 · 전투력 · 정상/이슈 · 승리 수), 초안대로 (2026-12-07 기획자).
            여기서는 누를 일이 없어 단추를 끈다(빛도 안 난다) */}
        <section className="place-panel sqd-list sqe-top" data-field="line">
          {/* 판(자리 · 폭 · 헤더와의 간격)은 그대로 두고 안의 줄만 — `bar-status`를 판이 아니라 안쪽 상자에 달아 병영 판의 여백을 안 받는다 */}
          <div className="bar-status"><div className="bar-forces">
            {squad.role === 'attack'
              ? <ForceLine profile={work} role="attack" iconLabel={t('records.result.win')} open={false} onEdit={() => {}}
                  n={atk.wins} rate={atk.plays === 0 ? null : atk.wins / atk.plays} />
              : <ForceLine profile={work} role="defense" iconLabel={t('barracks.held')} open={false} onEdit={() => {}}
                  n={defense?.held ?? null} rate={defense ? defenseRate(defense) : null} />}
          </div></div>
        </section>

        {/* 구성원 변경 — 농지 보초병 배치와 같은 줄(기물 · 명단 · 레벨 · 상태 · 병기구), 자리는 늘 다섯 */}
        <section className="place-panel sqe-members" data-field="members">
          <div className="frm-grow frm-thead" aria-hidden="true">
            <span className="pc">{t('squad.col.piece')}</span>
            <span className="nm">{t('squads.col.members')}</span>
            <span className="st">{t('squad.col.status')}</span>
            <span className="eq">{t('squad.col.equip')}</span>
          </div>
          <div className="frm-grows">
            {Array.from({ length: SQUAD_ROWS }, (_, i) => {
              if (i >= size) {
                // 3v3의 아래 두 줄 — 자리가 없다(흐리게)
                return (
                  <div key={i} className="frm-grow sqe-row" data-row={i} data-locked="1">
                    <span className="pc" />
                    <span className="frm-slot-wide"><span className="frm-stroke frm-stroke-locked">{t('squad.slot.none')}</span></span>
                  </div>
                );
              }
              const slot = draft.slots[i]!;
              // 기물은 원형 금테 — King은 검정 바탕(못 바꾼다), 나머지는 밝은 베이지(눌러서 바꾼다) (2026-12-03 기획자)
              const pc = slot.piece === 'King' ? <span className="pc-medal pc-medal-king" data-piece="King"><PieceArt piece="King" side={squad.role} /></span> : (
                <button className="frm-pc-btn pc-medal" data-action="swapPiece" data-field={`piece-${i}`} data-piece={slot.piece} title={t('farm.piece.change')}
                  onClick={(e) => { e.stopPropagation(); setSwapRow(i); }}>
                  <PieceArt piece={slot.piece} side={squad.role} />
                </button>
              );
              const data = slot.officer ? officerById.get(slot.officer) : undefined;
              const inst = slot.officer ? profile.roster[slot.officer] : undefined;
              if (!slot.officer || !data || !inst) {
                return (
                  <div key={i} className="frm-grow sqe-row" data-row={i} data-piece={slot.piece} data-empty="1">
                    <span className="pc">{pc}</span>
                    <span className="frm-slot-wide">
                      <button
                        className="frm-stroke frm-stroke-open" data-action="pickOfficer" data-row={i} data-piece={slot.piece}
                        data-guide-cue={cueRow === i ? '' : undefined}
                        onClick={(e) => { e.stopPropagation(); setPicking(i); }}
                      >
                        {t('squad.slot.open')}
                      </button>
                    </span>
                  </div>
                );
              }
              const hurt = isInjured(inst, now);
              const glow = STAND_GLOW[data.grade];
              return (
                <div
                  key={i} className="frm-grow sqe-row" data-row={i} data-piece={slot.piece} data-officer={slot.officer}
                  role="button" tabIndex={0} onClick={() => setCardOf(slot.officer as OfficerId)}
                >
                  <span className="pc">{pc}</span>
                  <span className="nm">
                    <span className="frm-stand" data-grade={data.grade}>
                      {glow && <BlinkGlow tone={glow} className="frm-stand-glow" />}
                      <OfficerStand officer={data.id} title={pickOfficerName(data)} />
                    </span>
                    {/* 레벨 배지가 이름 왼쪽 (2026-12-03 기획자, 부대 편집) */}
                    <LevelBadge level={inst.level} />
                    <span className="nm-text">{pickOfficerName(data)}</span>
                  </span>
                  <span className="st" data-field="status" data-injured={hurt ? '1' : '0'}>
                    <HealthIcon hurt={hurt} label={hurt ? t('squad.status.injured') : t('squad.status.ok')} />
                  </span>
                  <span className="eq" data-field="held"><HeldThumb profile={work} officer={slot.officer as OfficerId} /></span>
                </div>
              );
            })}
          </div>
        </section>

        {/* 바닥 명령 판 — 공용 `CmdPanel`(단추 수가 같으면 모든 화면에서 같은 크기, 2026-12-03 기획자).
            [저장하기](옥색) · [뒤로 가기](미색). [저장하기]는 성립한 부대면 배치를 묻는다(아래 물음). 수성군은 그 위에 [AI 수비 방침]이 남는다
            (방침 화면이 아직 배치를 품지 않아서). 꺼져 있다가 켜지는 순간 초록 네온 두 번(`justOn`).
            왜 성립하지 않는지는 다 채운 뒤에만 무관이 말한다(2026-11-19 기획자 — 판 안의 줄을 걷었다) */}
        <CmdPanel className="sqd-acts sqe-acts"
          extra={<Say text={picks.length === size && !check.ok ? reasonText(check) : null} who="army" level={profile.cityLevel} name="why" />}>
          <button className={`btn wide primary${justOn ? ' sqe-just-on' : ''}`} data-action="saveSquad"
            data-guide-cue={(mission && cueRow === null || policyMission) && complete ? '' : undefined} onClick={trySave}>
            <FitLabel text={t('squad.cmd.saveOnly')} />
          </button>
          <button className="btn wide" data-action="backBottom" onClick={() => (dirty ? askLeave(onBack) : onBack())}>
            <FitLabel text={stripBackArrow(t('match.back'))} />
          </button>
        </CmdPanel>
      </div>

      {picking !== null && (
        <OfficerPickModal
          profile={profile}
          onChange={onChange}
          // 첫 줄 — [부대 메달][그 자리의 기물] 「장수를 선택해주세요」 (2026-12-02 기획자)
          title={
            <span className="sqe-pick-ttl">
              <GameIcon name={ROLE_BADGE[squad.role]} label={t(squad.role === 'attack' ? 'barracks.force.attack' : 'barracks.squad.defense')} />
              <PieceArt piece={draft.slots[picking]!.piece} side={squad.role} />
              <span>{t('squad.pickPrompt')}</span>
            </span>
          }
          pageSize={6}
          arrows
          selectGlow
          duty
          // 초안에 든 장수는 이 부대 소속 — 저장 전이면 소속 칸이 흑백 (2026-12-03 기획자)
          dutyDraft={(officer) => (draft.slots.some((sl) => sl.officer === officer) ? squad.role : null)}
          cardPick
          cardPickInLevels
          onPick={(officer) => {
            // 이미 선 장수면 먼저 묻는다 — 이 부대의 다른 줄(초안) · 다른 부대 · 농지 파수꾼. 같은 줄이면 그대로 닫는다
            const j = draft.slots.findIndex((s) => s.officer === officer);
            if (j === picking) { setPicking(null); return; }
            if (j >= 0) { setDupe({ row: picking, officer, where: squad.role, piece: draft.slots[j]!.piece }); return; }
            const duty = officerDuty(profile, officer);
            if (duty && duty !== squad.role) {
              const from = duty === 'guard' ? (profile.farmGuards ?? []) : profile.squads.find((s) => s.role === duty)?.picks ?? [];
              const piece = from.find((p) => p.officer === officer)?.piece ?? 'Pawn';
              setDupe({ row: picking, officer, where: duty, piece });
              return;
            }
            place(picking, officer);
          }}
          onClose={() => setPicking(null)}
        />
      )}

      {/* 기물 바꾸기 — King 밖의 다섯 기물. 다른 줄에 있는 기물을 고르면 두 줄이 맞바꾼다 */}
      {swapRow !== null && (
        <div className="modal-back" data-modal="swapPiece" onClick={() => setSwapRow(null)}>
          {/* 목판 팝업(나가기 팝업과 같은 화풍) · 기물 칸은 가는 금테 — 고른 칸의 금빛 네온 · 어두운 칸 바탕은 그대로 (2026-11-17 기획자) */}
          <div className="modal mod-plank frm-swap sqe-swap" onClick={(e) => e.stopPropagation()}>
            <p className="modal-ttl">{t('farm.piece.change')}</p>
            <div className="frm-swap-grid">
              {SWAP_PIECES.map((p) => (
                <button key={p} className="frm-swap-pc" data-piece={p} data-on={draft.slots[swapRow]!.piece === p ? '1' : '0'}
                  onClick={() => { swapPiece(swapRow, p); setSwapRow(null); }}>
                  <PieceArt piece={p} side={squad.role} />
                  <span>{p}</span>
                </button>
              ))}
            </div>
            <button className="btn wide" data-action="swapCancel" onClick={() => setSwapRow(null)}>
              <span className="lbl">{stripBackArrow(t('match.back'))}</span>
            </button>
          </div>
        </div>
      )}

      {/* 장수 상세 — 궁궐 · 대장간과 같은 한 화면(`OfficerDetailModal`, 2026-11-19 기획자). 아이템은 계정이 아니라 **초안**에 모은다
          (고르기 팝업이 보는 계정도 초안을 얹은 것), 맨 아래 붉은 [해제하기]. 레벨업은 초안과 상관없이 곧장 계정에 */}
      {card && (
        <OfficerDetailModal
          profile={profile}
          officer={card.officer as OfficerId}
          onChange={onChange}
          onClose={() => setCardOf(null)}
          held={{ profile: work, onPick: (op) => setDraft((d) => ({ ...d, held: [...d.held, op] })) }}
          action={{
            kind: 'release', label: t('farm.guard.remove'), inLevelsSlot: true,
            onPress: () => { release(card.officer as OfficerId); setCardOf(null); },
          }}
        />
      )}

      {/* 저장 물음 — 「부대 배치 화면으로 이동합니다.」 [생략(기본 배치)](금빛 두루마리, 기본 자리로 저장하고 부대 관리로) · [확인](옥색, 배치 화면으로) (2026-12-03 기획자).
          첫 편성 안내 중에는 [기본 배치]를 막고 [확인]이 빛난다 — 배치 화면을 한 번 지나 보게 */}
      {saveAsk && (
        <div className="modal-back sqe-dupe-back" data-modal="saveAsk" onClick={() => setSaveAsk(false)}>
          <div className="modal mod-plank sqe-leave sqe-dupe sqe-saveask" onClick={(e) => e.stopPropagation()}>
            <p className="modal-ttl" data-field="saveAskTitle">{t('squad.cmd.deploy')}</p>
            <div className="row sqe-dupe-body" data-field="saveAskBody"><span>{t('squad.saveAsk.body')}</span></div>
            <button className="btn wide sqe-skip" data-action="saveDefault" disabled={mission}
              onClick={() => { setSaveAsk(false); deployChosen({ P1: null, P2: null }); }}>
              <span className="lbl">{t('squad.saveAsk.default')}</span>
            </button>
            <button className="btn wide primary" data-action="saveToDeploy" data-guide-cue={mission ? '' : undefined}
              onClick={() => { setSaveAsk(false); setView('deploy'); }}>
              <span className="lbl">{t('squad.saveAsk.ok')}</span>
            </button>
          </div>
        </div>
      )}
      {/* 수성군의 방침 물음 — 배치를 정한 뒤 「수비 방침 화면으로 이동합니다.」 [생략(기본 방침)](금빛 두루마리, 기본 방침으로 저장하고 부대 관리로) ·
          [확인](옥색, AI 수비 방침 화면으로 — 그 [저장]이 부대째 저장한다) (2026-12-03 기획자 — 부대 편집의 [AI 수비 방침] 단추를 걷었다) */}
      {policyAsk && (
        <div className="modal-back sqe-dupe-back" data-modal="policyAsk" onClick={() => setPolicyAsk(null)}>
          <div className="modal mod-plank sqe-leave sqe-dupe sqe-saveask" onClick={(e) => e.stopPropagation()}>
            <p className="modal-ttl" data-field="policyAskTitle">{t('squad.cmd.policy')}</p>
            <div className="row sqe-dupe-body" data-field="policyAskBody"><span>{t('squad.policyAsk.body')}</span></div>
            <button className="btn wide sqe-skip" data-action="policyDefault" disabled={policyMission}
              onClick={() => { const d = policyAsk; setPolicyAsk(null); saveWith(d, null); }}>
              <span className="lbl">{t('squad.policyAsk.default')}</span>
            </button>
            <button className="btn wide primary" data-action="policyOpen" data-guide-cue={policyMission ? '' : undefined}
              onClick={() => { setPolicyDeploy(policyAsk); setPolicyAsk(null); setView('policy'); }}>
              <span className="lbl">{t('squad.saveAsk.ok')}</span>
            </button>
          </div>
        </div>
      )}
      {/* 이미 편성된 장수 — 「변경할까요?」 + 「현재: [소속][기물]」, [뒤로 가기](미색) 위 · [변경하기](옥색) 아래 (2026-12-03 기획자).
          장수 고르기 · 장수 상세보다 위에 뜬다 */}
      {dupe && (
        <div className="modal-back sqe-dupe-back" data-modal="dupeOfficer" onClick={() => setDupe(null)}>
          <div className="modal mod-plank sqe-leave sqe-dupe" onClick={(e) => e.stopPropagation()}>
            {/* 명패는 「소속 변경」, 본문은 세 줄 — 「이미 편성된 장수입니다.」 · 「현재: [소속][기물]」 · 「변경할까요?」 (2026-12-03 기획자) */}
            <p className="modal-ttl" data-field="dupeTitle">{t('squad.dupe.title')}</p>
            <div className="row sqe-dupe-body" data-field="dupeBody">
              <span>{t('squad.dupe.body')}</span>
              <span className="sqe-dupe-now" data-field="dupeNow" data-where={dupe.where} data-piece={dupe.piece}>
                <span>{t('squad.dupe.now')}</span>
                {dupe.where === 'guard'
                  ? <GameIcon name="bld-farm" label={t('place.farm')} />
                  : <GameIcon name={ROLE_BADGE[dupe.where]} label={t(dupe.where === 'attack' ? 'squad.role.attack' : 'barracks.squad.defense')} />}
                <PieceArt piece={dupe.piece} side={dupe.where === 'defense' ? 'defense' : 'attack'} />
              </span>
              <span>{t('squad.dupe.ask')}</span>
            </div>
            <button className="btn wide" data-action="dupeBack" onClick={() => setDupe(null)}>
              <span className="lbl">{stripBackArrow(t('match.back'))}</span>
            </button>
            <button className="btn wide primary" data-action="dupeChange"
              onClick={() => { setDupe(null); place(dupe.row, dupe.officer); }}>
              <span className="lbl">{t('squad.dupe.ok')}</span>
            </button>
          </div>
        </div>
      )}
      {/* 아이템 해제 — 아이템을 든 장수를 수성군에 넣을 때. 「수성군은 아이템을 소지하지 않습니다.」 · 「보유한 아이템은 보관함으로 이동합니다.」 ·
          「계속하시겠습니까?」, [뒤로 가기](미색) 위 · [확인](옥색) 아래 (2026-12-05 기획자). 소속 변경 물음과 같은 판 */}
      {itemAsk && (
        <div className="modal-back sqe-dupe-back" data-modal="itemAsk" onClick={() => setItemAsk(null)}>
          <div className="modal mod-plank sqe-leave sqe-dupe" onClick={(e) => e.stopPropagation()}>
            <p className="modal-ttl" data-field="itemAskTitle">{t('squad.itemAsk.title')}</p>
            <div className="row sqe-dupe-body" data-field="itemAskBody">
              <span>{t('squad.itemAsk.body')}</span>
              <span>{t('squad.itemAsk.move')}</span>
              <span>{t('squad.itemAsk.ask')}</span>
            </div>
            <button className="btn wide" data-action="itemAskBack" onClick={() => setItemAsk(null)}>
              <span className="lbl">{stripBackArrow(t('match.back'))}</span>
            </button>
            <button className="btn wide primary" data-action="itemAskOk"
              onClick={() => {
                const { row, officer } = itemAsk;
                setDraft((d) => ({ ...d, held: [...d.held, { officer, kind: 'none' }] }));
                assign(row, officer); setItemAsk(null); setPicking(null);
              }}>
              <span className="lbl">{t('squad.saveAsk.ok')}</span>
            </button>
          </div>
        </div>
      )}
      {leaving && (
        <div className="modal-back" data-modal="leaveSquad" onClick={() => setLeaving(false)}>
          {/* 목판 팝업(환경설정 · 입장과 같은 화풍). [계속 고치기]는 미색 판, [나가기]는 붉은 판 — 「버리고 나간다」 (2026-11-17 기획자).
              폭 · 본문 높이는 가장 긴 언어로 못 박는다(`.sqe-leave`) — 언어마다 팝업 크기가 달라지지 않게 */}
          <div className="modal mod-plank sqe-leave" onClick={(e) => e.stopPropagation()}>
            <p className="modal-ttl" data-field="leaveTitle">{t('squad.leave.title')}</p>
            {/* 단추 이름 「[저장]」은 줄바꿈으로 안 갈린다 — 첫 줄이든 둘째 줄이든 통째로 (2026-11-17 기획자) */}
            <p className="row" data-field="leaveBody"><LeaveBody /></p>
            <button className="btn wide" data-action="leaveStay" onClick={() => setLeaving(false)}>
              <span className="lbl">{t('squad.leave.no')}</span>
            </button>
            <button className="btn wide sqe-leave-go" data-action="leaveYes" onClick={() => { setLeaving(false); leaveGo.current(); }}>
              <span className="lbl">{t('squad.leave.yes')}</span>
            </button>
          </div>
        </div>
      )}
      {guide.node}
    </ScreenChrome>
  );
}

/**
 * 「바꾼 내용은 [저장]을 눌러야 남습니다.」 — 문구의 `{btn}` 자리에 단추 이름을 **줄바꿈 안 되는 칸**으로 끼운다.
 * 어순 · 조사는 언어마다 문구 표가 정하고(장터 [구매]의 `BuyLabel`과 같은 방식), 화면은 자리만 안다
 */
function LeaveBody(): React.JSX.Element {
  const [before, after = ''] = t('squad.leave.body', { btn: '\u0000' }).split('\u0000');
  // 한 덩어리(span)로 감싼다 — 본문 칸(`.row`)이 flex라 글 조각이 따로 서면 「은 」의 끝 칸이 지워져 「내용은[저장]을」이 됐다
  return <span>{before}<span className="nobr" data-field="leaveBtnName">[{t('squad.cmd.save')}]</span>{after}</span>;
}

/** 기물 아이콘 — 돌격대는 남군 색, 수성군은 북군 색(부대 관리와 같다) */
function PieceArt({ piece, side }: { piece: PieceType; side: SquadRole }): React.JSX.Element {
  return <img className="frm-piece" src={pieceArtUrl(piece, side === 'attack')} alt={piece} title={piece} draggable={false} data-field="piece" />;
}

/** 들고 가는 것(`heldFor`, 판에 실리는 것과 같은 셈) — 병기도 아이템이다 */
function HeldThumb({ profile, officer }: { profile: PlayerProfile; officer: OfficerId }): React.JSX.Element {
  const id = heldFor(profile, officer);
  const item = id ? itemById.get(id) : undefined;
  // 병기도 아이템과 같은 정사각 칸 + 후광 — 대장간의 3:1 목록 그림은 안 쓴다(2026-11-17 기획자)
  if (item) {
    return (
      <span className="sqe-item" data-item={id} title={itemName(item)}>
        <HeldArt id={item.id} />
      </span>
    );
  }
  return <span className="none" title={t('officers.equip.none')}>—</span>;
}

/**
 * 지닌 것 한 칸 — 금테 · 어두운 바탕에 병기 · 아이템 그림. **비었으면 「지급」 그림**(`ic_equip_give`, 2026-11-17 기획자 —
 * 처음엔 흐린 「+」였다). 고르기 팝업의 고정 칸 · 카드의 [아이템] 단추가 같은 칸을 쓴다.
 */
/**
 * 병기 · 아이템 그림 + 뒤의 후광 — 대장간 · 장터와 같은 섬광(`equipBlink` · `itemBlink`, 레벨이 높을수록 자주 · 금).
 * 부대원 줄 · 고르기 팝업의 칸 · 고정 칸이 같은 것을 쓴다. 상자(`.sqe-item` · `.sqh-tile`)가 크기 · 자르기를 정한다.
 */
export function HeldArt({ id }: { id: string }): React.JSX.Element | null {
  const item = itemById.get(id);
  if (!item) return null;
  const forged = item.source === 'forge';
  return (
    <>
      <BlinkGlow tone={forged ? equipBlink(item.unlockLevel) : itemBlink(item.unlockLevel)} className="held-glow" />
      <img src={forged ? `blacksmith/${id}.png` : `market-items/${id}.png`} alt="" />
    </>
  );
}

function HeldTile({ profile, officer }: { profile: PlayerProfile; officer: OfficerId }): React.JSX.Element {
  const id = heldFor(profile, officer);
  const item = id ? itemById.get(id) : undefined;
  if (!item) {
    return (
      <span className="sqh-tile sqh-empty" data-field="heldTile" data-held="" title={t('squad.held.empty')}>
        <GameIcon name="equip-give" label={t('squad.held.empty')} />
      </span>
    );
  }
  return (
    <span className="sqh-tile" data-field="heldTile" data-held={id} title={itemName(item)}>
      <HeldArt id={item.id} />
    </span>
  );
}

/**
 * 병기 · 아이템 고르기 — 장수 카드의 [아이템] (2026-11-17 기획자).
 *
 * ```
 * ┌ 목판 ─────────────────────────┐
 * │  「가후」의 병기 · 아이템         │
 * │  [지닌 것 칸]  대감도      [회수] │  ← 고정 칸 · 오른쪽 끝 회수(글자 없이 그림만, 언제나 눌린다)
 * │  (◉ 병기)      (◉ 아이템)       │  ← 동전 토글, 폭 1:1
 * │  ▣ ▣ ▣ ▣ / ▣ ▣ ▣ ▣  ‹ 1/2 ›     │  ← 보유한 것 그림 목록(종류마다 한 칸 · 「n개」, 쪽마다 8) — 누르면 지급
 * │  [ 뒤로 가기 ]                   │
 * └──────────────────────────────┘
 * ```
 *
 * 고른 것은 초안으로 쌓이고(`HeldOp`) 화면은 초안을 얹은 계정(`work`)을 다시 그린다 — 고정 칸 · 남은 수 · 「누가 쥐고 있나」가 곧바로 바뀐다.
 * 계정에 얹히는 것은 [변경내용 저장] 때다.
 */
/** 고르기 팝업 한 쪽의 칸 수 — 넷 × 두 줄 */
const HELD_PAGE = 8;

export function HeldPicker({ profile, officer, onPick, onClose }: {
  /** 초안을 얹은 계정 */
  profile: PlayerProfile;
  officer: OfficerId;
  onPick: (op: HeldOp) => void;
  onClose: () => void;
}): React.JSX.Element {
  useLang();
  const carrying = profile.marketCarry?.[officer];
  // 병기 | 아이템 탭은 **보관함의 갈래**다 — 둘 다 보관함의 1회용 낱개이고 같은 길(`marketCarry`)로 든다(2026-11-28 대장간 연구 개편).
  // 종류마다 한 칸 · 「n개」는 아무도 안 든 남은 수
  const owned = [...new Set(marketUnits(profile).map((u) => u.item))];
  const weapons = owned.filter((id) => itemById.get(id)?.source === 'forge');
  const items = owned.filter((id) => itemById.get(id)?.source !== 'forge');
  const [tab, setTab] = useState<'weapon' | 'item'>(carrying && itemById.get(carrying)?.source === 'forge' ? 'weapon' : carrying ? 'item' : 'weapon');
  const myWeapon = carrying && weapons.includes(carrying) ? carrying : null;
  const left = (item: string): number =>
    marketHeldCount(profile, item) - carriedCount(profile, item) + (carrying === item ? 1 : 0);
  // 한 쪽에 넷 × 두 줄 = 8 — 장터 아이템 16종 · 병기 15종이 두 쪽에 든다(2026-11-17 기획자: 두 줄 + 쪽 줄 = 세 줄).
  // 탭을 열면 지금 지닌 것이 있는 쪽부터
  const list = (k: 'weapon' | 'item'): string[] => (k === 'weapon' ? weapons : items);
  const pageOf = (k: 'weapon' | 'item'): number => {
    const i = list(k).indexOf((k === 'weapon' ? myWeapon : carrying) ?? '');
    return i < 0 ? 0 : Math.floor(i / HELD_PAGE);
  };
  const [page, setPage] = useState(() => pageOf(tab));
  const pickTab = (k: 'weapon' | 'item'): void => { setTab(k); setPage(pageOf(k)); };
  const pageCount = Math.max(1, Math.ceil(list(tab).length / HELD_PAGE));
  const onPage = (xs: string[]): string[] => xs.slice(page * HELD_PAGE, (page + 1) * HELD_PAGE);
  const heldId = heldFor(profile, officer);
  // [설정 완료] — 연 때와 지닌 것이 달라졌으면 「저장되었습니다」 미니 팝업 → [확인]으로 카드에, 그대로면 곧장 카드에 (2026-11-17 기획자).
  // 비교는 「무엇을 쥐었나」(병기는 자루까지) — 바꿨다 되돌린 것은 바뀐 것이 아니다
  const nowKey = carrying ?? '';
  const [openedKey] = useState(nowKey);
  const [savedNote, setSavedNote] = useState(false);
  const finish = (): void => (nowKey !== openedKey ? setSavedNote(true) : onClose());
  const heldItem = heldId ? itemById.get(heldId) : undefined;
  // 이름 밑 줄 — 효과 설명(2026-11-17 기획자: 「병기」 · 「아이템」 대신)
  const heldText = heldItem ? itemText(heldItem) : null;
  const heldName = heldItem ? itemName(heldItem) : null;

  return (
    <div className="modal-back" data-modal="heldPick" onClick={finish}>
      <div className="modal mod-plank sqh-pick" onClick={(e) => e.stopPropagation()}>
        <p className="modal-ttl">{t('squad.held.title', { officer: pickOfficerNameById(officer, officer) })}</p>
        {/* 고정 칸 — 왼쪽은 지금 지닌 것, 오른쪽 끝은 회수(같은 크기 · 글자 없이 그림만 — 2026-11-17 기획자).
            회수는 **언제나 눌린다** — 빈손이면 아무 일도 없다(초안에 빈 수를 쌓으면 「저장하지 않고 나갈까요?」가 괜히 뜬다) */}
        {/* 머리 한 줄 — 왼쪽 「보유」(지닌 것 칸 위) · 오른쪽 「회수」(회수 칸 위) (2026-11-17 기획자) */}
        <div className="sqh-now-head" aria-hidden>
          <span>{t('squad.held.head.own')}</span>
          <span>{t('squad.held.head.revoke')}</span>
        </div>
        <div className="sqh-now">
          <HeldTile profile={profile} officer={officer} />
          <span className="sqh-now-txt">
            <b data-field="heldName">{heldName ?? t('squad.held.empty')}</b>
            <small data-field="heldText">{heldText ?? t('squad.held.tapGive')}</small>
          </span>
          <button className="sqh-now-btn" data-action="heldRevoke" onClick={() => (heldId ? onPick({ officer, kind: 'none' }) : undefined)}>
            <span className="sqh-tile"><GameIcon name="equip-revoke" label={t('forge.assign.revoke')} /></span>
          </button>
        </div>
        {/* 병기 | 아이템 — 동전 둘(`ic_equip_tab_*`, 회수 단추와 같은 메달)이 패널 폭을 1:1로. 고른 쪽은 동전에 금빛 네온 · 글자가 빛난다
            (2026-11-17 기획자 — 남군 · 북군 반반 판에서 바꿨다) */}
        <div className="sqh-tabs" role="tablist">
          {(['weapon', 'item'] as const).map((k) => (
            <button key={k} className={`sqh-tab${tab === k ? ' on' : ''}`} role="tab" aria-selected={tab === k}
              data-tab={k} data-on={tab === k ? '1' : '0'} onClick={() => pickTab(k)}>
              <GameIcon name={k === 'weapon' ? 'equip-tab-weapon' : 'equip-tab-item'} label="" />
              <span className="sqh-tab-lbl">{t(k === 'weapon' ? 'squad.held.tab.weapon' : 'squad.held.tab.item')}</span>
            </button>
          ))}
        </div>
        <div className="sqh-grid" data-tab={tab}>
          {tab === 'weapon' && (weapons.length === 0 ? <p className="sqh-none">{t('squad.held.noWeapon')}</p> : onPage(weapons).map((id) => {
            const equip = itemById.get(id)!;
            const n = left(id);
            const mine = myWeapon === id;
            return (
              <button key={id} className="sqh-cell" data-equip={id} data-on={mine ? '1' : '0'} disabled={!mine && n <= 0} title={itemName(equip)}
                onClick={() => (mine ? undefined : onPick({ officer, kind: 'item', item: id }))}>
                <span className="sqh-tile"><HeldArt id={id} /></span>
                <span className="sqh-cap">{t('squad.items.left', { n: Math.max(0, n) })}</span>
              </button>
            );
          }))}
          {tab === 'item' && (items.length === 0 ? <p className="sqh-none">{t('squad.held.noItem')}</p> : onPage(items).map((id) => {
            const item = itemById.get(id)!;
            const n = left(id);
            const mine = carrying === id;
            return (
              <button key={id} className="sqh-cell" data-item={id} data-on={mine ? '1' : '0'} disabled={!mine && n <= 0} title={itemName(item)}
                onClick={() => (mine ? undefined : onPick({ officer, kind: 'item', item: id }))}>
                <span className="sqh-tile"><HeldArt id={id} /></span>
                <span className="sqh-cap">{t('squad.items.left', { n: Math.max(0, n) })}</span>
              </button>
            );
          }))}
        </div>
        {/* 쪽은 늘 그린다 — 한 쪽뿐이어도 자리를 지켜 탭을 바꿀 때 판 높이가 안 흔들린다 */}
        <Pager page={page} pageCount={pageCount} onPage={setPage} actionPrefix="held" field="heldPager" />
        {/* 옥색 두루마리 [설정 완료] — 옛 [뒤로 가기] (2026-11-17 기획자) */}
        <button className="btn primary wide" data-action="heldClose" onClick={finish}>
          <span className="lbl">{t('squad.held.done')}</span>
        </button>
      </div>
      {savedNote && (
        <div className="modal-back sqh-saved-back" data-modal="heldSaved" onClick={(e) => { e.stopPropagation(); onClose(); }}>
          <div className="modal mod-plank sqh-saved" onClick={(e) => e.stopPropagation()}>
            <p className="sqh-saved-msg">{t('squad.held.saved')}</p>
            {/* 한 줄 전체 — 지금 쥔 것의 이름을 금빛으로, 회수했으면 「미보유」 (2026-11-17 기획자) */}
            <p className="sqh-saved-name" data-field="heldSavedName" data-held={heldId ?? ''}>{heldName ?? t('squad.held.none')}</p>
            <button className="btn primary wide" data-action="heldSavedOk" onClick={onClose}>
              <span className="lbl">{t('squad.held.ok')}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * 명령 판 단추의 글자 — 부대 관리의 [뒤로 가기]와 같은 크기로 서되, 한 줄에 안 드는 언어는 그 단추만 들 만큼 줄인다
 * (2026-11-18 기획자 — 「크기를 언어마다 통일할 필요는 없다」). 언어 · 글자가 바뀌면 다시 잰다
 */
function FitLabel({ text }: { text: string }): React.JSX.Element {
  const lang = useLang();
  const ref = useFitText<HTMLSpanElement>(`${lang}|${text}`);
  return <span className="lbl" ref={ref}>{text}</span>;
}
