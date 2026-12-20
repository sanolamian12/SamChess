/**
 * 농지 — 현황 · 보초병 배치 · 도적단 퇴치 (GDD §5.11, 2026-09-21 → 2026-11-16 기획자 개편)
 *
 * ```
 * [←] 농지
 * ┌ 현황 ─────────────────────────────────┐
 * │   농지 Lv3        │   🌾 +6/시간        │
 * │ 도적단 출현 (3 명)    출현 (09:31 후 전투)│   ← 수는 출몰한 순간에 굳은 값. 상태는 오른쪽 벽 —
 * └──────────────────────────────────────┘      출현 붉음 · 약탈 회색 · 퇴치 완료 파랑(둥근 승리 인장)
 * ┌ 명령 ─ [ 도적단 퇴치 ] · [ 보초병 배치 ] ┐   ← 화면 바닥. [도적단 퇴치]는 늘 서고, 도적떼가 와 있을 때만 켜진다
 *                                                (항복 · 퇴치 완료 · 없음이면 꺼짐, 2026-12-10 기획자) → 도적단 퇴치 화면
 *
 * [보초병 배치] → 보초병 배치 화면 (2026-12-10 기획자 — 옛 농지 가운데 판을 옮겼다)
 * [←] 보초병 배치
 * ┌ (King) ♜ 2  💪 909  🏆 3      │ (철조망) 2 ┐   ← 8 : 2 — 병영 부대 한 줄과 같은 꼴(`GuardLine`) │ 가진 철조망
 * ┌ 기물  명단          상태  병기구 ──────────┐
 * │ ♚    (꼬마) 가후 Lv5  건강   [검]        │   ← 누르면 장수 상세 — 붉은 [해제하기] · [뒤로 가기]
 * │ ♜    ~~ 부대원 지정 ~~(옥색 붓 획)        │   ← 누르면 장수 일람 팝업(줄 → 카드의 [선택하기])
 * │ ♝    ~~ 레벨 4 해금 ~~(주홍 붓 획)        │   ← 자리는 늘 다섯, 못 연 자리는 잠김
 * └──────────────────────────────────────┘
 * ┌ 명령 ─ [ 뒤로 가기 ] ┐                     ← 농지로
 * ```
 *
 * 두 걸음은 한 컴포넌트의 상태(`view`)다 — 화면을 나갔다 오면 농지부터. 기물 아이콘을 누르면 기물 바꾸기
 * (King 줄 제외 — 다른 줄의 기물을 고르면 두 줄이 맞바꾼다).
 *
 * 기물 차례는 King 다음 Rock · Bishop · Knight · Pawn(남는 Queen은 바꿀 때 고른다, `layoutOf`). 자리 i는 농지 Lv i+1에
 * 열린다(`guardSlots` = 농지 레벨). 빈 줄에서 바꾼 기물은 저장되지 않는다 — 보초병만 저장된다.
 *
 * **성립하는지는 규칙이 말한다** — 칸 수 · King 필수 · 기물 겹침 · 부대 장수 불가는 `validateGuards()`가
 * 정한다. 보초병은 클라이언트 소유라 `PUT`으로 저장된다 — 서버는 전투를 시작할 때 `guardsOf()`로 다시 거른다.
 */

import { PlaceBar } from './PlaceBar.tsx';
import { useEffect, useMemo, useState } from 'react';
import { officerById } from '@samchess/data';
import {
  buildingLevel, endsSoon, farmMode, firstRaidWaiting, guardAdvice, reclaimDaysLeft, stipendDaysLeft, guideCue, heldItemOf, pendingGuide, grainPerHour, guardSlots, guardsOf, isHealing, isInjured, officerDuty, officerRankRows,
  raidWinsOf, raidWireOf, setGuards, toRosterEntries, unitSumPower, validateGuards,
} from '@samchess/meta';
import type { PlayerProfile, RosterPick } from '@samchess/meta';
import type { OfficerId, PieceType } from '@samchess/rules';
import { currentSession } from '../meta/auth.ts';
import { pickEquipName, pickOfficerName } from '../i18n/story.ts';
import { reasonText } from '../i18n/reason.ts';
import { t } from '../i18n/index.ts';
import { useLang } from '../i18n/useLang.ts';
import { Say } from './Steward.tsx';
import { CmdPanel } from './CmdPanel.tsx';
import { buildingBackdrop } from './backdrop.ts';
import { ItemThumb } from './EquipThumb.tsx';
import { useCue, useGuide } from './useGuide.tsx';
import { cueSelect } from './guideScript.ts';
import { OfficerPickModal } from './OfficerListScreen.tsx';
import { DutyChangeModal } from './DutyChange.tsx';
import { raidStateText } from './raidText.ts';
import { stripBackArrow } from './RankingCommon.tsx';
import { OfficerDetailModal } from './OfficerDetail.tsx';
import { ScreenChrome } from './ScreenChrome.tsx';
import { CityBonusMark } from './CityBonus.tsx';
import { OfficerStand } from './OfficerArt.tsx';
import { BlinkGlow, STAND_GLOW } from './BlinkGlow.tsx';
import type { BlinkTone } from './BlinkGlow.tsx';
import { pieceArtUrl } from '../ui/pieceIcon.ts';
import { GameIcon, HealthIcon } from './GameIcon.tsx';
import { LevelBadge } from './LevelBadge.tsx';
import type { GameIconName } from '../ui/gameIcon.ts';
import type { RaidTone } from './raidText.ts';
import { buildingNameText } from './buildingText.ts';
import { BuildingLevel } from './LevelBadge.tsx';
import { OfficerArt } from './OfficerArt.tsx';

/** 도적단 상태 — 글 앞의 그림(없음 · 출현 · 약탈 · 퇴치) */
const RAID_TONE_ICON: Record<RaidTone, GameIconName> = { none: 'raid-none', alert: 'raid-alert', looted: 'raid-looted', cleared: 'rec-win' };   // 퇴치 완료 = 튜토리얼 클리어의 둥근 승리 인장(2026-11-16 기획자)

/** 카운트다운이 초 단위라 1초마다 다시 그린다. 판정엔 안 쓴다 — 마감은 서버가 정한다 */
const REDRAW_MS = 1_000;

/** 자리는 늘 다섯 — 농지 레벨이 아직 못 연 자리는 「레벨 N 해금」으로 잠가 둔다(농지 최고 Lv5 = 다섯 자리) */
const ROWS = 5;
/** King 다음 줄의 처음 기물 (2026-11-16 기획자) — 남는 하나(Queen)는 기물을 바꿀 때 고를 수 있다 */
const DEFAULT_PIECES: readonly PieceType[] = ['King', 'Rock', 'Bishop', 'Knight', 'Pawn'];
/** King 줄 밖에서 고를 수 있는 기물 — King은 맨 윗줄에 박혀 있다(보초병에는 King이 있어야 한다) */
const SWAP_PIECES: readonly PieceType[] = ['Rock', 'Queen', 'Bishop', 'Knight', 'Pawn'];

/**
 * 다섯 줄의 기물 — 쓰던 배열(`prev`)이 세운 보초병을 다 품으면 그대로, 아니면 처음 차례에서 다시 낸다.
 * 처음 차례에 없는 기물(Queen)로 선 보초병이 있으면 그 기물이 아직 아무도 안 선 맨 아래 줄을 갈아 낀다.
 * 빈 줄의 기물은 저장되지 않는다(보초병만 저장된다) — 화면을 다시 열면 처음 차례로 돌아온다.
 */
function layoutOf(guards: readonly RosterPick[], prev: readonly PieceType[] | null): PieceType[] {
  const used = guards.map((g) => g.piece);
  if (prev && used.every((p) => prev.includes(p))) return [...prev];
  const out = [...DEFAULT_PIECES];
  for (const p of used) {
    if (out.includes(p)) continue;
    for (let i = out.length - 1; i > 0; i--) {
      if (!used.includes(out[i]!)) { out[i] = p; break; }
    }
  }
  return out;
}

/** 기물 열 — 영어 이름 대신 아이콘. 부대 편집과 같은 그림, 이름은 `title`로 */
function PieceArt({ piece }: { piece: PieceType }): React.JSX.Element {
  return <img className="frm-piece" src={pieceArtUrl(piece, true)} alt={piece} title={piece} draggable={false} data-field="piece" />;
}

/** 미배치 자리의 검은 장수 — 병영 「미편성」 줄과 같은 실루엣 */
const UNKNOWN_STAND = 'gwan-u';

/**
 * 보초병 한 줄 — 병영 메인의 부대 한 줄(`ForceLine`)과 같은 칸 · 같은 그림 (2026-12-10 기획자).
 * [King 얼굴] [기물 수] [전투력] [도적떼를 막은 횟수] (금테 망루 · 다 참/빈 자리 표시는 2026-12-14에 걷었다).
 * 전투력은 도적단 퇴치의 「아군」과 같은 값(`unitSumPower` — 파수꾼은 1 ~ 5명이라 부대 전투력의 꼴을 못 쓴다). 아무도 없으면 「미배치」 붓 획
 */
function GuardLine({ profile }: { profile: PlayerProfile }): React.JSX.Element {
  const guards = guardsOf(profile);
  const slots = guardSlots(profile);
  const king = guards.find((g) => g.piece === 'King')?.officer ?? null;
  const state = guards.length === 0 ? 'empty' : guards.length >= slots ? 'done' : 'partial';
  const power = guards.length ? unitSumPower(toRosterEntries(profile, guards)) : null;
  return (
    <div className="bar-force frm-gline" data-field="guardLine" data-state={state} data-n={guards.length} data-max={slots} data-power={power ?? ''}>
      {!king ? (
        <span className="bar-king bar-king-unknown" data-field="king">
          <OfficerArt officer={UNKNOWN_STAND} primary="portrait" className="bar-king-img bar-king-shadow" />
          <b className="bar-king-q">?</b>
        </span>
      ) : (
        <span className="bar-king" data-field="king" title={pickOfficerName(officerById.get(king)!)}>
          <OfficerArt officer={king} primary="portrait" className="bar-king-img" />
        </span>
      )}
      {state === 'empty' ? (
        <span className="frm-stroke frm-stroke-locked bar-force-mark" data-field="unformed">
          <span className="bar-mark-t">{t('farm.guards.none')}</span>
        </span>
      ) : (
        <>
          <GameIcon name="mode-3v3" label={t('barracks.force.count')} className="bar-force-ic" />
          <b className="bar-force-num" data-field="count">{guards.length}</b>
          <GameIcon name="stat-power-badge" label={t('barracks.force.power')} className="bar-force-badge bar-force-pwic" />
          <b className="bar-force-num bar-force-pw" data-field="power">{power!.toLocaleString()}</b>
        </>
      )}
      {/* 맨 오른쪽 — 도적떼를 막아 낸 횟수(직접 · AI 자동 승리, 2026-12-10 기획자). 넉 자리까지 오른쪽 정렬 */}
      <span className="bar-force-v" data-field="raidWins" data-n={raidWinsOf(profile)}>
        <GameIcon name="rec-win" label={t('farm.guards.wins')} />
        <span className="bar-force-vr"><b className="v">{Math.min(raidWinsOf(profile), 9999)}</b></span>
      </span>
    </div>
  );
}


export function FarmScreen({ profile, onBack, onChange, onRaid }: {
  profile: PlayerProfile;
  onBack: () => void;
  /** 파수꾼을 바꾼 계정 — 부르는 쪽이 저장한다 */
  onChange: (next: PlayerProfile) => void;
  /** [도적단 퇴치] — 도적단 퇴치 화면으로(싸울지 · 어떻게 싸울지는 거기서 고른다, 2026-12-10 기획자) */
  onRaid: () => void;
}): React.JSX.Element {
  useLang();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), REDRAW_MS);
    return () => window.clearInterval(id);
  }, []);
  /** [선택]을 누른 줄의 기물 — 장수 일람 팝업이 떠 있는 동안만 */
  const [picking, setPicking] = useState<PieceType | null>(null);
  /** 부대에 선 장수를 골랐다 — 「소속 변경」을 묻는다(그 장수 · 지금 선 부대 · 그 부대에서 맡은 기물, 2026-12-09 기획자) */
  const [dupe, setDupe] = useState<{ piece: PieceType; officer: OfficerId; where: 'attack' | 'defense'; from: PieceType } | null>(null);
  const [cardOf, setCardOf] = useState<OfficerId | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** 기물을 바꾸려고 누른 줄 — 기물 고르기 팝업이 떠 있는 동안만 */
  const [swapRow, setSwapRow] = useState<number | null>(null);
  /** 농지(현황 · 명령) · 보초병 배치 화면 (2026-12-10 기획자) */
  const [view, setView] = useState<'home' | 'guards'>('home');
  /** 농지가 왜 그 속도인가 — 개간기 · 녹봉 · 쉬는 농지 (2026-12-20, `stipend.ts`) */
  const mode = farmMode(profile, now);
  /**
   * 농부의 한 마디 — 개간기 · 녹봉이 내일 끝난다, 또는 일꾼이 쉬고 있다(농지를 지은 뒤). 한 건물 안에서는 한 번(`Say`).
   * 「하루 몇 판」 같은 숫자는 말하지 않는다 — 부대가 3명이면 참가비가 달라 판 수가 다르다(결정 26)
   */
  const soon = endsSoon(profile, now);
  const farmerSay = soon === 'stipend' ? t('say.farm.stipendEnds') : soon === 'reclaim' ? t('say.farm.reclaimEnds')
    : mode === 'idle' && buildingLevel(profile, 'farm') > 0 ? t('say.farm.idle') : null;

  const level = buildingLevel(profile, 'farm');
  const guardsView = view === 'guards' && level > 0;
  const slotCount = guardSlots(profile);
  const guards = guardsOf(profile);
  // 다섯 줄의 기물 — 빈 줄에서 바꾼 기물을 기억하려고 상태로 든다. 보초병이 바뀌면 그것을 품게 다시 맞춘다
  const [layoutState, setLayout] = useState<PieceType[] | null>(null);
  const layout = useMemo(() => layoutOf(guards, layoutState), [guards, layoutState]);
  const raid = profile.raid;
  // 농부의 말 — 농지 소개 · 첫 도적떼의 걸음. 화면 안의 걸음마다 다르다 (2026-12-17 기획자)
  const guideAt = picking ? 'guardPick' as const : guardsView ? 'farmGuards' as const : 'building' as const;
  const guideCtx = { building: 'farm' };
  const guide = useGuide(profile, onChange, pendingGuide(profile, guideAt, guideCtx), `farm-${guideAt}`, {}, dupe !== null || cardOf !== null || swapRow !== null);
  const cue = dupe || cardOf || swapRow !== null ? null : guideCue(profile, guideAt, guideCtx);
  useCue(cue, cueSelect(profile, cue));
  const raidState = raidStateText(profile, now);

  // 장수 카드 — 장수 일람의 「보기」와 같은 카드·같은 행(3v3·5v5 통산)
  const cardRows = useMemo(() => officerRankRows(profile), [profile]);
  const card = cardOf ? cardRows.find((r) => r.officer === cardOf) ?? null : null;
  /** 카드로 연 장수가 세운 보초병이면 그 자리 — 카드에 [해제하기]가 붙는다 */
  const cardGuard = card ? guards.find((g) => g.officer === card.officer) ?? null : null;

  /** 규칙을 지나서만 저장한다 — 거부되면 그 이유를 그대로 보여 준다 */
  const save = (next: RosterPick[]): void => {
    const check = validateGuards(profile, next);
    if (!check.ok) { setError(reasonText(check)); return; }
    setError(null);
    onChange(setGuards(profile, next));
  };

  /** 빈 자리에 장수를 세운다 — 다른 자리에 있던 파수꾼이면 이 자리로 옮겨 온다 */
  const assign = (piece: PieceType, officer: OfficerId): void => {
    const mine = guards.find((g) => g.piece === piece)?.officer ?? null;
    const next: RosterPick[] = [];
    for (const g of guards) {
      if (g.piece === piece) continue;
      if (g.officer === officer) { if (mine) next.push({ piece: g.piece, officer: mine }); continue; }
      next.push(g);
    }
    next.push({ piece, officer });
    // King을 앞에 — 저장 차례가 곧 현황판의 이름 차례다
    next.sort((a, b) => Number(b.piece === 'King') - Number(a.piece === 'King'));
    save(next);
  };

  const release = (piece: PieceType): void => { save(guards.filter((g) => g.piece !== piece)); };

  /**
   * 줄 `row`의 기물을 `piece`로 — 그 기물이 다른 줄에 있으면 두 줄이 기물을 맞바꾼다(장수는 제 줄에 남는다).
   * 세운 보초병의 기물이 바뀌면 저장하고, 빈 줄끼리면 화면의 배열만 바뀐다.
   */
  const swapPiece = (row: number, piece: PieceType): void => {
    const from = layout[row]!;
    if (from === piece || from === 'King') return;
    const next = [...layout];
    const other = next.indexOf(piece);
    next[row] = piece;
    if (other >= 0) next[other] = from;
    const moved = guards.map((g) => (g.piece === from ? { ...g, piece } : other >= 0 && g.piece === piece ? { ...g, piece: from } : g));
    if (moved.some((g, i) => g.piece !== guards[i]!.piece)) {
      const check = validateGuards(profile, moved);
      if (!check.ok) { setError(reasonText(check)); return; }
      setError(null);
      onChange(setGuards(profile, moved));
    }
    setLayout(next);
  };


  return (
    <ScreenChrome
      backdrop={buildingBackdrop('farm')}
      className="scr-place scr-building-farm"
      account={currentSession()?.email ?? null}
    >
      <PlaceBar title={guardsView ? t('farm.info.guardsLabel') : t('place.farm')}
        onHome={onBack} />

      {!guardsView && (<>
      {/* 현황판 — 두 칸(레벨 | 🌾 +n/시간) 아래 「도적단 출현」, 그 아래 「파수꾼 배치」와 자리 다섯 */}
      <div className="place-panel frm-status" data-field="status">
        <div className="bst-top frm-top">
          <span data-field="level"><BuildingLevel id="farm" name={buildingNameText('farm')} level={level} /></span>
          {/* 군량 아이콘 — 장터·병영·출정하기와 같은 그림(`GrainCost`) */}
          {/* 오른쪽 칸 = 시간당 군량 + 그 아래 농지가 왜 그 속도인가(개간기 n일 · 녹봉 n일 · 일꾼이 쉰다, 2026-12-20 수익 모델 ④) */}
          <span className="frm-rate-cell" data-field="farmMode" data-mode={mode}>
            <span className="frm-rate" data-field="grainPerHour" data-n={grainPerHour(profile, now)}>
              {/* 시간당 충전 = 군량 자루 + 「+」(`grain-rate`) */}
              <GameIcon name="grain-rate" label={t('main.grain')} className="frm-rate-icon" />
              {t('farm.summary.grain', { n: grainPerHour(profile, now) })}
            </span>
            <span className="frm-mode" data-mode={mode}>
              {mode === 'stipend' ? t('farm.mode.stipend', { n: stipendDaysLeft(profile, now) })
                : mode === 'reclaim' ? t('farm.mode.reclaim', { n: reclaimDaysLeft(profile, now) })
                : t('farm.mode.idle')}
            </span>
          </span>
        </div>
        {level <= 0 ? (
          <p className="hint" data-field="notBuilt">{t('farm.notBuilt')}</p>
        ) : (
          <dl className="bst-line frm-info">
            <div className="frm-line frm-raid" data-field="raid" data-raid={raid?.status ?? 'none'}>
              {/* 도적단 출현 (n 명) — 출몰한 순간에 굳은 수(`raid.bandits`). 도적떼가 없으면 수를 안 붙인다 (2026-11-16 기획자) */}
              {/* 앞의 그림은 꼬마 도적(전투 판의 도적 시트 0번 칸 — 다섯이 한 벌 `bandit`) — 초상화 아이콘을 갈았다 (2026-11-16 기획자) */}
              <dt className="frm-raid-who">
                <OfficerStand officer="bandit-King" className="frm-raid-stand" />
                <span>{raid ? t('farm.info.raidCount', { n: raid.bandits }) : t('farm.info.raid')}</span>
              </dt>
              <dd className="v" data-tone={raidState.tone}>
                {raidState.time === undefined
                  ? <GameIcon name={RAID_TONE_ICON[raidState.tone]} label={raidState.text} text />
                  : (
                    /* (호각) (모래시계) 09:05 — 「출현 ( … )」 글자는 지웠다(2026-12-13 기획자). 글은 title · 호각의 label에 남는다 */
                    <span className="frm-raid-pending" title={raidState.text}>
                      <GameIcon name={RAID_TONE_ICON[raidState.tone]} label={raidState.text} />
                      <span className="frm-raid-clock">
                        <img className="frm-raid-hourglass" src="ui/cmd/endTurn.png" alt="" />
                        <span data-field="raidLeft">{raidState.time}</span>
                      </span>
                    </span>
                  )}
                {/* 약탈률 — 출몰한 순간에 완성돼 있던 것만(meta와 같은 판정 시각). 응전 시간을 늘리는 컬렉션은 지금 없어 인장에서 뺐다(2026-12-12) */}
                {raid && <CityBonusMark profile={profile} keys={['raidLoot']} atMs={raid.spawnedAt} />}
              </dd>
            </div>
          </dl>
        )}
      </div>

      <Say text={guardsView ? null : farmerSay} who="farm" level={profile.cityLevel} name={`farmMode-${soon ?? mode}`} />

      {/* 바닥 명령 판 — [도적단 퇴치](금빛 두루마리 + 노란 네온) · [보초병 배치] (2026-12-10 기획자 — [도적단 퇴치]는 늘 서고,
          도적떼가 와 있거나 끊긴 판이 있을 때만 켜진다. 누르면 도적단 퇴치 화면 — 거기서 방식을 고르고 싸운다.
          옛 [마을로 가기] 자리에 [보초병 배치] — 가운데 판이 그 화면으로 옮겨 갔다) */}
      <div className="place-body frm-body-guards">
        <CmdPanel className="frm-cmd">
          <button className="btn wide frm-alert-btn" data-field="raidAlertPanel" data-action="raidOpen"
            disabled={!(level > 0 && (raid?.status === 'pending' || raid?.status === 'fighting'))} onClick={onRaid}>
            <span className="lbl">{t('farm.raidFight')}</span>
          </button>
          <button className="btn wide" data-action="openGuards" disabled={level <= 0} onClick={() => { setError(null); setView('guards'); }}>
            <span className="lbl">{t('farm.info.guardsLabel')}</span>
          </button>
        </CmdPanel>
      </div>
      </>)}

      {guardsView && (
      <div className="place-body frm-body-guards" data-view="guards">
        {/* 머리 한 줄 — 병영 메인의 부대 한 줄과 같은 꼴(`GuardLine`) */}
        <section className="place-panel sqd-list frm-gtop" data-field="guardHead">
          {/* 8 : 2 두 칸 (2026-12-14 기획자) — 왼쪽은 보초병 한 줄(망루 · 다 참/빈 자리 표시는 걷었다), 오른쪽은 가진 철조망(둥근 금테 + 수) */}
          <div className="frm-gtop-row">
            <div className="bar-status"><div className="bar-forces"><GuardLine profile={profile} /></div></div>
            <span className="frm-wire" data-field="wireStock" data-n={raidWireOf(profile)} title={t('market.goods.wire')}>
              <span className="frm-wire-badge" aria-hidden="true"><span className="frm-wire-in"><img src="market/wire.png" alt="" draggable={false} /></span></span>
              <b className="frm-wire-n">{raidWireOf(profile)}</b>
            </span>
          </div>
        </section>
        {/* 보초병 배치 판 — 들어오자마자 보이고 여기서 다 한다(2026-11-16 기획자). 자리는 늘 다섯, 농지 레벨이 못 연 자리는 잠김.
            빈 자리 「부대원 지정」 → 장수 고르기, 찬 줄 → 장수 카드의 [해제하기], 기물 아이콘 → 기물 바꾸기(King 줄 제외) */}
        {level > 0 && (
          <section className="place-panel frm-guards" data-field="guardList">
            {/* 제목 「보초병 배치 (n/m 명)」은 걷었다 — 머리 한 줄(`GuardLine`)이 그 수를 말한다 (2026-12-10 기획자) */}
            {/* 열 — 기물 · 명단 · 상태 · 병기구 (2026-11-16 기획자). 레벨은 열이 아니라 이름 오른쪽 배지(2026-11-18) */}
            <div className="frm-grow frm-thead" aria-hidden="true">
              <span className="pc">{t('squad.col.piece')}</span>
              <span className="nm">{t('squads.col.members')}</span>
              <span className="st">{t('squad.col.status')}</span>
              <span className="eq">{t('squad.col.equip')}</span>
            </div>
            <div className="frm-grows">
              {Array.from({ length: ROWS }, (_, i) => {
                const piece = layout[i]!;
                const open = i < slotCount;
                const officer = open ? guards.find((g) => g.piece === piece)?.officer ?? null : null;
                const data = officer ? officerById.get(officer) : undefined;
                const inst = officer ? profile.roster[officer] : undefined;
                // 기물 칸 — 고치는 중이고 열린 자리이며 King 줄이 아니면 눌러서 바꾼다
                const swappable = open && piece !== 'King';
                // 원형 금테(부대 편집과 같은 `pc-medal`, 2026-12-03 기획자) — King은 검정 바탕, 나머지는 밝은 베이지
                const pc = swappable ? (
                  <button className="frm-pc-btn pc-medal" data-action="swapPiece" data-piece={piece} title={t('farm.piece.change')}
                    onClick={(e) => { e.stopPropagation(); setError(null); setSwapRow(i); }}>
                    <PieceArt piece={piece} />
                  </button>
                ) : <span className={piece === 'King' ? 'pc-medal pc-medal-king' : 'pc-medal'} data-piece={piece}><PieceArt piece={piece} /></span>;
                if (!open) {
                  // 잠긴 자리 — 주홍 붓 획 위에 「레벨 N 해금」(자리 i는 농지 Lv i+1에 열린다)
                  return (
                    <div key={i} className="frm-grow" data-row={i} data-piece={piece} data-locked="1">
                      <span className="pc">{pc}</span>
                      <span className="frm-slot-wide"><span className="frm-stroke frm-stroke-locked">{t('farm.slot.locked', { n: i + 1 })}</span></span>
                    </div>
                  );
                }
                if (!officer || !data || !inst) {
                  // 빈 자리 — 옥색 붓 획 「부대원 지정」. 고치는 중에만 눌린다
                  return (
                    <div key={i} className="frm-grow" data-row={i} data-piece={piece} data-empty="1">
                      <span className="pc">{pc}</span>
                      <span className="frm-slot-wide">
                        <button
                          className="frm-stroke frm-stroke-open"
                          data-action="pickGuard"
                          data-piece={piece}
                          onClick={(e) => { e.stopPropagation(); setError(null); setPicking(piece); }}
                        >
                          {t('farm.slot.open')}
                        </button>
                      </span>
                    </div>
                  );
                }
                const hurt = isInjured(inst, now);
                const bed = isHealing(inst, now);
                const eq = heldItemOf(profile, officer);
                const glow = STAND_GLOW[data.grade];
                return (
                  <div
                    key={i}
                    className="frm-grow"
                    data-row={i}
                    data-piece={piece}
                    data-officer={officer}
                    role="button"
                    tabIndex={0}
                    onClick={() => { setError(null); setCardOf(officer); }}
                  >
                    <span className="pc">{pc}</span>
                    <span className="nm">
                      {/* 꼬마 + 후광(S 자주 · A 흰 별빛 · E 금, 부대 관리 명단과 같은 표) — 2026-11-16 기획자 */}
                      <span className="frm-stand" data-grade={data.grade}>
                        {glow && <BlinkGlow tone={glow} className="frm-stand-glow" />}
                        <OfficerStand officer={officer} title={pickOfficerName(data)} />
                      </span>
                      <span className="nm-text">{pickOfficerName(data)}</span>
                      <LevelBadge level={inst.level} />
                    </span>
                    <span className="st" data-field="status" data-injured={hurt ? '1' : '0'} data-healing={bed ? '1' : undefined}>
                      <HealthIcon hurt={hurt} healing={bed} label={bed ? t('squad.status.healing') : hurt ? t('squad.status.injured') : t('squad.status.ok')} />
                    </span>
                    <span className="eq" data-field="equip" title={eq ? pickEquipName(eq) : t('officers.equip.none')}>
                      {eq ? <ItemThumb item={eq} variant="row" /> : <span className="none">—</span>}
                    </span>
                  </div>
                );
              })}
            </div>
            <Say text={error} who="farm" level={profile.cityLevel} name="error" repeat />
          </section>
        )}

        <CmdPanel className="frm-cmd">
          <button className="btn wide" data-action="guardsBack" onClick={() => { setError(null); setView('home'); }}>
            <span className="lbl">{stripBackArrow(t('match.back'))}</span>
          </button>
        </CmdPanel>
      </div>
      )}

      {picking && (
        <OfficerPickModal
          profile={profile}
          onChange={onChange}
          // 병영의 장수 고르기와 같은 판 (2026-12-09 기획자) — 첫 줄 [농지][그 자리의 기물] 「장수를 선택해주세요」 ·
          // 한 쪽 6명 · 꺾쇠 · 소속 칸 · [선택하기] 초록 네온
          title={
            <span className="sqe-pick-ttl">
              <GameIcon name="bld-farm" label={t('place.farm')} />
              <PieceArt piece={picking} />
              <span>{t('squad.pickPrompt')}</span>
            </span>
          }
          pageSize={6}
          arrows
          selectGlow
          duty
          lead={firstRaidWaiting(raid) ? guardAdvice(profile)?.officer ?? null : null}
          // 줄을 누르면 카드 — 카드의 [선택하기]가 곧 등록이다 (2026-11-16 기획자)
          cardPick
          // [선택하기]는 [강화] 자리에 — 궁궐의 장수 상세와 단추 수 · 열전 칸이 같다 (2026-11-27 기획자)
          cardPickInLevels
          // 거부돼도 닫는다 — 이유는 줄 밑에 뜨는데 팝업이 그 자리를 가린다
          // 부대에 선 장수면 먼저 묻는다 — [변경하기]면 파수꾼으로 세우고 규칙(`setGuards`)이 부대에서 빼 온다(부대 편집과 같은 판)
          onPick={(officer) => {
            const duty = officerDuty(profile, officer);
            if (duty === 'attack' || duty === 'defense') {
              const from = profile.squads.find((s) => s.role === duty)?.picks.find((p) => p.officer === officer)?.piece ?? 'Pawn';
              setDupe({ piece: picking, officer, where: duty, from });
              return;
            }
            assign(picking, officer); setPicking(null);
          }}
          onClose={() => { setPicking(null); setError(null); }}
        />
      )}

      {dupe && (
        <DutyChangeModal where={dupe.where} piece={dupe.from}
          onBack={() => setDupe(null)}
          onOk={() => { setDupe(null); setPicking(null); assign(dupe.piece, dupe.officer); }} />
      )}

      {/* 기물 바꾸기 — King 밖의 다섯 기물. 다른 줄에 있는 기물을 고르면 두 줄이 맞바꾼다 */}
      {swapRow !== null && (
        <div className="modal-back" data-modal="swapPiece" onClick={() => setSwapRow(null)}>
          <div className="modal frm-swap" onClick={(e) => e.stopPropagation()}>
            <p className="modal-ttl">{t('farm.piece.change')}</p>
            <div className="frm-swap-grid">
              {SWAP_PIECES.map((p) => (
                <button key={p} className="frm-swap-pc" data-piece={p} data-on={layout[swapRow] === p ? '1' : '0'}
                  onClick={() => { swapPiece(swapRow, p); setSwapRow(null); }}>
                  <PieceArt piece={p} />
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

      {/* 보초병 상세 — 궁궐 · 병영 · 대장간과 같은 한 화면(`OfficerDetailModal`): [아이템 지급] · [해제하기]([강화] 자리) · [뒤로 가기]
          (2026-11-27 기획자 — 고를 때 뜨는 상세와 맨 아래 한 수만 다르게. 예전에는 장수 카드만 띄워 단추 둘이 빠지고 열전 칸이 길게 늘었다) */}
      {card && (
        <OfficerDetailModal
          profile={profile}
          officer={card.officer as OfficerId}
          onChange={onChange}
          onClose={() => setCardOf(null)}
          {...(cardGuard ? { action: {
            kind: 'release' as const,
            label: t('farm.guard.remove'),
            // [강화] 자리에 선다 — [강화]는 안 보인다 (2026-11-27 기획자)
            inLevelsSlot: true,
            // King은 혼자일 때만 풀 수 있다 — 다른 보초병이 남으면 King 없는 편성이 된다
            blocked: cardGuard.piece === 'King' && guards.length > 1 ? t('reason.raid.needKing') : null,
            onPress: () => { release(cardGuard.piece); setCardOf(null); },
          } } : {})}
        />
      )}
      {guide.node}
    </ScreenChrome>
  );
}
