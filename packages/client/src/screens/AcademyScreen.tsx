/**
 * 태학 — 책략 개량 연구 (트랙 11h, 2026-09-22 · GDD §5.12).
 *
 * 위는 **현황판**(태학 레벨 · 연구된 책략 · 지금 연구 중인 책략), 아래는 **명령 판**
 * ([완료된 연구] [연구하기])이다 — 병원(`HospitalScreen`)·대장간 홈과 같은 틀. 기획자 지정.
 *
 * ────────────────────────────────────────────────────────────────
 * [연구하기]는 팝업이 아니라 이 화면의 둘째 모습이다 (2026-12-12 기획자)
 * ────────────────────────────────────────────────────────────────
 *
 * 위 판 · 가운데 판 · 바닥 명령 판. 위 판은 현황판의 **첫 줄만**(건물 레벨 | 개량 칸 다섯), 가운데 판은
 * 「[Lv 배지] 연구하기 … [보고 있는 책략 엠블럼]」 제목 줄 · 한 줄 안내 · **포갠 두루마리 석 장**이다 —
 * 수비군 설정의 대상 종이(`GarrisonPolicyScreen`의 `PaperDeck`)와 같은 꼴(`gpl-deck-*` · 파란 겹 꺾쇠)이고,
 * 맨 위 장이 곧 고른 주제다(들어오면 첫째). 그 레벨의 주제 셋뿐이다 — 연구는 Lv1부터 차례로다(`nextResearch()`).
 * 바닥 판(공용 `CmdPanel`)은 [연구 시작] · [뒤로 가기].
 *
 * 두루마리의 높이는 **열 언어 · 세 주제 가운데 가장 긴 것**이다(`useAllLangLayout` — 숨은 사본을 언어마다 그려 잰다).
 * 한 장의 글: `증폭+ (MP 1 → 2)` / 설명은 원본에서 **바뀐 곳만** 취소선 + 빨간 글자(`tacticDiff.ts`).
 * 지원책 · 환술 표식은 걷었다(2026-12-12 기획자 — 사용자에게는 뜻이 거의 없다).
 *
 * ────────────────────────────────────────────────────────────────
 * 판정은 meta가, 시각은 서버가 ★
 * ────────────────────────────────────────────────────────────────
 *
 * 무엇을 고를 수 있는지는 `nextResearch()`·`canStartResearch()`가 정한다 — 화면은 그 결과를
 * 그릴 뿐이다. `academy`가 **서버 소유**라 연구 시작·취소를 로컬로 계산해 `PUT`하면 되쓰인다
 * (화면에서만 연구 중인 유령). 그래서 `null`은 「아무것도 안 바뀌었다」(`server.offline`)다.
 *
 * **끝난 연구의 축하는 여기서 한 번** (2026-12-13 기획자 — 대장간과 같은 걸음): 태학에 들어왔을 때 `AcademyNotice`가 뜨고,
 * 화면을 누르면(`POST /academy/ack`) 비운다. 태학 밖에서 끝나면 학사가 부른다(`AcademyCall`, `academySeen.ts`).
 * 되돌린 뒤의 즉시 연구도 그 축하로 알린다.
 */

import { PlaceBar } from './PlaceBar.tsx';
import { Fragment, useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { tacticById } from '@samchess/data';
import type { TacticData } from '@samchess/data';
import {
  guideCue, pendingGuide, ACADEMY_MAX_LEVEL, academyLevel, academyOf, academyTopics, applyAckResearch, canStartResearch, cityWorks,
  isInstantResearch, nextResearch, researchMs, researchRemainingMs, upgradeDef,
} from '@samchess/meta';
import type { PlayerProfile } from '@samchess/meta';
import {
  CityActionRejected, ackResearchOnServer, cancelResearchOnServer,
  startResearchOnServer,
} from '../meta/city.ts';
import { AcademyNotice } from './AcademyNotice.tsx';
import { currentSession } from '../meta/auth.ts';
import { pickTacticName, pickTacticText } from '../i18n/story.ts';
import { reasonText } from '../i18n/reason.ts';
import { Say } from './Steward.tsx';
import { WorkLine } from './WorkSeal.tsx';
import { useCue, useGuide } from './useGuide.tsx';
import { guidesEnabled } from './guideScript.ts';
import { CmdPanel } from './CmdPanel.tsx';
import { buildingBackdrop } from './backdrop.ts';
import { BusyVeil, useBusyVeil } from './BusyVeil.tsx';
import { ScreenChrome } from './ScreenChrome.tsx';
import { diffText } from './tacticDiff.ts';
import { t } from '../i18n/index.ts';
import { useLang } from '../i18n/useLang.ts';
import { TacticIcon } from './TacticIcon.tsx';
import { tacticCondKey } from './TacticModal.tsx';
import { buildingNameText } from './buildingText.ts';
import { BuildingLevel, BuildingLevelBadge } from './LevelBadge.tsx';
import { useAllLangLayout } from './useAllLangLayout.ts';
import { formatSpan } from './CityBonus.tsx';
import { gameIconUrl } from '../ui/gameIcon.ts';
import { offlineSay } from '../meta/storage.ts';

/** 다시 그리는 주기 — 남은 시간을 초까지 센다(「⏳ 59:12」). 판정엔 안 쓴다 */
const REDRAW_MS = 1_000;

/**
 * 남은 시간 — 농지의 도적단 출현과 같은 시계 꼴(「⏳ 09:05」, 2026-12-12 기획자 — 「59분 남음」 글자를 걷었다).
 * 연구는 한 시간이라 대개 `mm:ss`이고, 한 시간이 넘으면 `h:mm:ss`
 */
function formatLeft(ms: number): string {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const ss = String(sec % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${String(m).padStart(2, '0')}:${ss}`;
}

/** 개량형의 원본 */
const baseOf = (up: TacticData): TacticData | undefined => (up.base ? tacticById.get(up.base) : undefined);

type Modal = null | 'cancel' | 'start';
/** 화면의 두 모습 — 현황(집) · [연구하기] */
type View = 'home' | 'research';

/**
 * 개량형 한 장의 글 — `증폭+ (MP 1 → 2)` 한 줄과 바뀐 곳을 가른 설명 한 줄.
 * [연구하기]의 두루마리와 현황판 엠블럼의 한 장이 **같은 글**을 쓴다.
 */
function UpgradeText({ up, lead, cond }: {
  up: TacticData;
  /** 이름 앞에 붙는 것 — 현황판 엠블럼 한 장의 「Lv1」 */
  lead?: React.ReactNode;
  /** 효과 밑에 한 줄 바꿔 발동 조건 — [연구하기]의 두루마리 (2026-12-12 기획자) */
  cond?: boolean;
}): React.JSX.Element {
  const base = baseOf(up);
  const mp = base && base.mpCost !== up.mpCost
    ? t('academy.mp.change', { from: base.mpCost, to: up.mpCost })
    : t('academy.pick.mp', { n: up.mpCost });
  const parts = base ? diffText(pickTacticText(base), pickTacticText(up)) : [{ kind: 'same' as const, text: pickTacticText(up) }];
  return (
    <>
      <span className="lv-tactic-head">
        <span className="lv-tactic-label">
          {lead}
          <TacticIcon id={up.id} className="acd-emblem" gloss />
          <span className="acd-name">{pickTacticName(up)}</span>
          <span className="lv-tactic-mp acd-mp">({mp})</span>
        </span>
      </span>
      <span className="lv-tactic-text acd-diff" data-field="diff">
        {parts.map((p, i) => (
          <Fragment key={i}>
            {p.kind === 'same' ? p.text
              : p.kind === 'del' ? <s className="acd-old">{p.text}</s>
              : <span className="acd-new">{p.text}</span>}
          </Fragment>
        ))}
      </span>
      {cond && <span className="lv-tactic-cond acd-cond" data-field="cond">{t(tacticCondKey(baseOf(up) ?? up))}</span>}
    </>
  );
}

export function AcademyScreen({ profile, onBack, onChange }: {
  profile: PlayerProfile;
  onBack: () => void;
  onChange: (next: PlayerProfile) => void;
}): React.JSX.Element {
  useLang();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), REDRAW_MS);
    return () => window.clearInterval(id);
  }, []);
  const [modal, setModal] = useState<Modal>(null);
  /**
   * 현황판의 엠블럼을 눌러 띄운 연구 한 장 — `top`은 현황판 바로 아래 자리(px, 화면 기준).
   * `offsetTop`으로 잰다 — 화면 틀이 `transform`으로 줄어 있어도 레이아웃 값이라 어긋나지 않는다
   */
  const [peek, setPeek] = useState<{ id: string; top: number } | null>(null);
  const statusRef = useRef<HTMLDivElement>(null);
  const openPeek = (id: string): void => {
    const el = statusRef.current;
    setError(null);
    setPeek({ id, top: el ? el.offsetTop + el.offsetHeight + 6 : 0 });
  };
  const [view, setView] = useState<View>('home');
  /** [연구하기]에서 맨 위에 보이는 두루마리(0 ~ 2) = 고른 주제 — 들어올 때마다 첫째 */
  const [sheet, setSheet] = useState(0);
  /** 두루마리를 넘긴 횟수 — 맨 위 장이 바뀔 때만 들어오는 연출을 다시 튼다 */
  const [flip, setFlip] = useState(0);
  /** 두루마리 높이를 재는 숨은 사본(세 주제가 한 칸에 겹친다) — 열 언어 가운데 가장 큰 값이 `min-height`로 박힌다 */
  const sizerRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const level = academyLevel(profile);
  const state = academyOf(profile);
  const next = nextResearch(profile);
  const research = state.research;
  const researchDef = research ? upgradeDef(research.tactic) : undefined;
  // 레벨 차례로 — 끝낸 순서가 아니라 주제의 자리대로
  const done = [...state.done].sort((a, b) => a.level - b.level)
    .map((d) => upgradeDef(d.tactic)).filter((x): x is TacticData => !!x);

  /**
   * [연구하기]가 안 되는 이유 — 되면 `null`. 이유는 제 단추 바로 밑에.
   * **연구 중에는 이유가 아니라 단추가 바뀐다** — 그 자리가 [연구 취소]다(2026-09-22 기획자 지정)
   */
  const researchBlocked = next.state === 'open' && !cityWorks(profile, now) ? t('reason.academy.asleep')   // 휴면 도시 (2026-12-28)
    : next.state === 'open' || next.state === 'researching' ? null
    : next.state === 'locked' ? t('academy.research.locked', { level: next.level })
    : next.state === 'allDone' ? t('academy.research.allDone')
    : t('academy.notBuilt');
  const pickLevel = next.state === 'open' ? next.level : null;
  const instant = pickLevel !== null && isInstantResearch(profile, pickLevel);

  /** 서버에 시키고 받은 프로필로 갈아 끼운다 — 못 닿았으면 아무것도 안 바뀌었다고 말한다 */
  const run = (call: () => Promise<PlayerProfile | null>, after?: () => void): void => {
    setError(null);
    setBusy(true);
    void (async () => {
      try {
        const nextProfile = await call();
        if (nextProfile) { onChange(nextProfile); after?.(); } else setError(offlineSay());
      } catch (e) {
        setError(e instanceof CityActionRejected ? e.message : String(e));
      } finally {
        setBusy(false);
        setNow(Date.now());
      }
    })();
  };

  /** 축하를 봤다 — 서버의 `notice`를 비운다. 못 닿으면 **화면에서만** 비운다(다음 접속에 한 번 더 뜬다) */
  const ack = (): void => {
    void ackResearchOnServer().then((p) => onChange(p ?? applyAckResearch(profile)), () => onChange(applyAckResearch(profile)));
  };
  const noticed = (state.notice?.length ?? 0) > 0;
  /** 「연구 중」 가리개의 걸음 — 축하(음악 · 7초 연출)는 가리개가 **다 걷힌 뒤에** 뜬다 (2026-12-14 기획자) */
  const veil = useBusyVeil(busy, 'academy');

  const topics = pickLevel !== null ? academyTopics(pickLevel) : [];
  /** 연구할 수 없게 되면(연구가 시작됐다 · 레벨이 다 찼다) [연구하기]는 현황으로 돌아간다 */
  const inPick = view === 'research' && pickLevel !== null && topics.length > 0;
  const shownSheet = topics.length > 0 ? sheet % topics.length : 0;
  const picked = inPick ? topics[shownSheet]?.id ?? null : null;
  const openPick = (): void => { setError(null); setSheet(0); setFlip(0); setView('research'); };
  const closePick = (): void => { setError(null); setView('home'); };
  const turn = (d: -1 | 1): void => {
    const n = topics.length;
    if (n === 0) return;
    setSheet((shownSheet + d + n) % n);
    setFlip((f) => f + 1);
  };
  const pickedCheck = picked ? canStartResearch(profile, picked, now) : null;
  useAllLangLayout([{ box: sizerRef }], `${inPick ? 1 : 0}:${topics.map((x) => x.id).join()}`);
  // 확인 팝업 둘(시작 · 취소)도 열 언어 가운데 가장 긴 것에 맞춘다 — 제목 · 안내 · 시간 줄마다 (2026-12-12 기획자)
  const askTtlRef = useRef<HTMLParagraphElement>(null);
  const askBodyRef = useRef<HTMLDivElement>(null);
  const askCancelRef = useRef<HTMLParagraphElement>(null);
  useAllLangLayout([{ box: askTtlRef }, { box: askBodyRef }, { box: askCancelRef }],
    `${modal ?? ''}:${modal === 'start' && picked ? picked : ''}`);

  /** 현황판의 첫 줄 — 건물 레벨 | 개량 칸 다섯. [연구하기]의 위 판도 이 줄 그대로다 */
  const topRow = (
    <div className="bst-top">
      <span data-field="level"><BuildingLevel id="academy" name={buildingNameText('academy')} level={level} /></span>
      <span className="bst-side">
        <span className="acd-chips acd-slots" data-field="researched" data-done={done.length}
          role="group" aria-label={t('academy.summary.done', { done: done.length, max: ACADEMY_MAX_LEVEL })}>
          {Array.from({ length: ACADEMY_MAX_LEVEL }, (_, i) => {
            const d = done[i];
            return d ? (
              <button key={d.id} type="button" className="acd-chip-btn acd-slot" data-action="peekDone" data-tactic={d.id}
                aria-label={pickTacticName(d)} aria-expanded={peek?.id === d.id} onClick={() => openPeek(d.id)}>
                <TacticIcon id={d.id} className="acd-chip" label={pickTacticName(d)} gloss />
              </button>
            ) : (
              <span key={`e${i}`} className="acd-slot" data-empty="">
                <img src={gameIconUrl('tactic-empty')} alt="" draggable={false} />
              </span>
            );
          })}
        </span>
      </span>
    </div>
  );

  // 학사의 말 — 소개 · 고르기 · 시작한 뒤 · 첫 완성. 화면 안의 걸음마다 다르다 (2026-12-17 기획자)
  const guideAt = inPick ? 'academyRoom' as const : 'building' as const;
  const guideCtx = { building: 'academy' };
  const pending = pendingGuide(profile, guideAt, guideCtx);
  // 안내가 서는 방문에는 「증축하면 다음 …」 한마디를 쉰다 — 먼저 서서 첫 완성의 말을 막았다
  const guided = useRef(false);
  if (pending && guidesEnabled()) guided.current = true;
  const celebrating = noticed;
  const guide = useGuide(profile, onChange, pending, `academy-${guideAt}`, {}, modal !== null || peek !== null || celebrating || busy || veil !== 'off');
  useCue(modal === 'cancel' || peek !== null || celebrating ? null : guideCue(profile, guideAt, guideCtx));

  /** 안 되는 이유 · 서버 대답은 학사가 말한다(2026-11-19 기획자 — 판 안에 숨었다 나타나는 줄을 걷었다) */
  const says = (<>
    {/* 축하가 떠 있는 동안은 말하지 않는다 — 마지막 연구의 「모두 마쳤다」가 축하 위에 겹친다(대장간과 같은 까닭) */}
    <Say text={!inPick && researchBlocked && level > 0 && !guided.current && !noticed ? researchBlocked : null} who="school" level={profile.cityLevel} name="researchBlocked" />
    <Say text={error} who="school" level={profile.cityLevel} name="error" repeat />
  </>);

  return (
    <ScreenChrome
      backdrop={buildingBackdrop('academy')}
      className={`scr-place scr-building-academy${inPick ? ' acd-view-research' : ''}`}
      account={currentSession()?.email ?? null}
    >
      <PlaceBar title={t('place.academy')} onHome={onBack} />

      {inPick && pickLevel !== null ? (<>
        {/* 위 판 — 현황판의 첫 줄만 */}
        <div className="place-panel acd-status acd-status-top" data-field="status" ref={statusRef}>
          {topRow}
        </div>

        {/* 가운데 판 — 「[Lv 배지] 연구하기 … [보고 있는 책략]」 · 한 줄 안내 · 포갠 두루마리 석 장(수비군 설정의 대상 종이와 같은 꼴) */}
        <section className="place-panel acd-rs" data-field="research" data-level={pickLevel} data-picked={picked ?? ''}>
          <div className="acd-rs-head">
            <BuildingLevelBadge level={pickLevel} className="acd-rs-lv" />
            <span className="acd-rs-ttl">{t('academy.btn.research')}</span>
            {picked && <TacticIcon key={picked} id={picked} className="acd-rs-emblem" label={pickTacticName(topics[shownSheet]!)} gloss />}
          </div>
          <div className="acd-rs-hint">
            <p data-field="hint">{t('academy.pick.hint')}</p>
          </div>
          <div className="gpl-deck acd-deck" data-field="deck" data-view={shownSheet} style={{ '--n': Math.min(topics.length, 3) } as CSSProperties}>
            <div className="gpl-deck-stack">
              {/* 높이를 재는 숨은 사본 — 세 장이 한 칸에 겹쳐 가장 긴 것이 칸 높이가 된다 */}
              <div className="acd-deck-sizer" ref={sizerRef} aria-hidden="true" inert>
                {topics.map((topic) => (
                  <div key={topic.id} className="lv-tactic-row acd-topic acd-paper" data-tactic={topic.id}><UpgradeText up={topic} cond /></div>
                ))}
              </div>
              {topics.map((topic, j) => ({ topic, j, depth: (j - shownSheet + topics.length) % topics.length }))
                .sort((a, b) => b.depth - a.depth)
                .map(({ topic, depth }) => (
                  <div key={depth === 0 ? `${topic.id}-${flip}` : topic.id}
                    className={`gpl-deck-sheet acd-sheet${depth === 0 && flip ? ' gpl-deck-in' : ''}`}
                    data-depth={depth} data-tactic={topic.id} inert={depth > 0 || undefined} hidden={depth >= 3 || undefined}
                    style={{ '--d': Math.min(depth, 2) } as CSSProperties}>
                    <div className="lv-tactic-row acd-topic acd-paper"><UpgradeText up={topic} cond /></div>
                  </div>
                ))}
            </div>
            <button type="button" className="gpl-deck-arrow" data-dir="prev" data-action="deckPrev" aria-label="◀" onClick={() => turn(-1)}>
              <img src="icons/policy/chevron-blue.png" alt="" draggable={false} />
            </button>
            <button type="button" className="gpl-deck-arrow" data-dir="next" data-action="deckNext" aria-label="▶" onClick={() => turn(1)}>
              <img src="icons/policy/chevron-blue.png" alt="" draggable={false} />
            </button>
          </div>
        </section>

        {/* 바닥 명령 판 — [연구 시작] · [뒤로 가기] */}
        <div className="place-body">
          <CmdPanel className="acd-home acd-rs-cmd" extra={says}>
            {/* 글은 가운데 「연구 시작」, 모래시계는 단추 안 오른쪽 끝(현황판 건물 아이콘과 같은 크기) — 걸리는 시간은 누르면 뜨는 확인 팝업이 말한다
                (2026-12-12 기획자). 즉시 완료면 모래시계 없이 「연구 시작 (즉시 완료)」 */}
            <button
              className="btn wide primary acd-start"
              data-action="startResearch"
              data-instant={instant ? '1' : '0'}
              disabled={!picked || busy || (pickedCheck !== null && !pickedCheck.ok)}
              title={pickedCheck && !pickedCheck.ok ? reasonText(pickedCheck) : undefined}
              onClick={() => { if (picked) { setError(null); setModal('start'); } }}
            >
              <span className="lbl">{t('academy.pick.start')}</span>
            </button>
            <button className="btn wide" data-action="closePick" onClick={closePick}>
              <span className="lbl">{t('academy.back')}</span>
            </button>
          </CmdPanel>
        </div>
      </>) : (<>
      {/* 현황판 — 농지와 같은 틀(2026-12-07 기획자): 윗줄 두 칸(건물 아이콘 + 레벨 | 개량 칸 다섯),
          아랫줄 한 줄 요약(현재 연구 중인 책략).
          개량 칸은 글자(「개량 0/5」) 대신 **칸 다섯**이다(2026-12-12 기획자) — 끝낸 연구가 레벨 차례로 왼쪽부터 엠블럼으로 차고,
          남은 칸은 전투 책략 목록의 빈 칸 그림(`tactic-empty`). 엠블럼을 누르면 그 연구 한 장이 현황판 바로 아래에 뜬다 */}
      <div className="place-panel acd-status" data-field="status" ref={statusRef}>
        {topRow}
        {level <= 0 ? (
          <p className="hint" data-field="notBuilt">{t('academy.notBuilt')}</p>
        ) : (
          <dl className="bst-line">
            <dt>{t('academy.current')}</dt>
            <dd data-field="current" data-state={research ? 'researching' : 'idle'}>
              {/* 연구 중이면 그 엠블럼(누르면 그 연구 한 장) + 남은 시간, 없으면 빈 칸 그림 (2026-12-12 기획자) */}
              {research && researchDef ? (
                <span className="acd-current" data-tactic={researchDef.id}>
                  <span className="acd-current-left" data-field="left">
                    <img className="acd-timer" src="blacksmith/timer.png" alt="" draggable={false} />
                    <span className="acd-current-time">{formatLeft(researchRemainingMs(profile, now))}</span>
                  </span>
                  <button type="button" className="acd-chip-btn acd-slot" data-action="peekCurrent" data-tactic={researchDef.id}
                    aria-label={pickTacticName(researchDef)} aria-expanded={peek?.id === researchDef.id} onClick={() => openPeek(researchDef.id)}>
                    <TacticIcon id={researchDef.id} className="acd-chip" label={pickTacticName(researchDef)} gloss />
                  </button>
                </span>
              ) : (
                <span className="acd-slot acd-none" data-empty="">
                  <img src={gameIconUrl('tactic-empty')} alt={t('academy.current.none')} title={t('academy.current.none')} draggable={false} />
                </span>
              )}
            </dd>
          </dl>
        )}
        {level > 0 && <WorkLine profile={profile} now={now} />}
      </div>

      {/* 명령 판 — 화면 바닥 */}
      <div className="place-body">
        {/* 공용 바닥 명령 판(2026-12-03) — 말풍선은 단추 수에 안 세게 `extra`로 */}
        <CmdPanel className="acd-home" extra={says}>
            {/* 연구 중이면 [연구하기] 자리에 **붉은 [연구 취소]**(`button_forcedcancel.png`) — 대장간 [제작 취소]와
                같은 그림이다. 현황판에 붙어 있던 작은 [취소]는 이리로 옮겨 왔다(2026-09-22 기획자 지정) */}
            {research ? (
              <button className="btn wide ghost acd-cancel-research" data-action="cancelResearch" disabled={busy}
                onClick={() => { setError(null); setModal('cancel'); }}>
                <span className="lbl">{t('academy.cancel.ok')}</span>
              </button>
            ) : (
              <button
                className={`btn wide${researchBlocked === null ? ' primary' : ''}`}
                data-action="openResearch"
                disabled={researchBlocked !== null}
                onClick={openPick}
              >
                <span className="lbl">{t('academy.btn.research')}</span>
              </button>
            )}
        </CmdPanel>

      </div>
      </>)}

      {/* 끝낸 연구 · 연구 중인 연구 한 장 — 현황판 엠블럼을 누르면 (2026-10-23 기획자 지정 — 옛 [완료된 연구] 단추 · 나무 판을 걷었다).
          나무 판 없이 **두루마리만** 현황판 바로 아래에 뜨고, 오른쪽 아래 체크로 접는다(장수 상세의 책략 설명 팝업 `TacticModal`과 같은 꼴) */}
      {peek && (() => {
        const d = done.find((x) => x.id === peek.id) ?? (researchDef?.id === peek.id ? researchDef : undefined);
        if (!d) return null;
        return (
          <div className="modal-back acd-peek-back" data-modal="academyDone" style={{ paddingTop: peek.top }} onClick={() => setPeek(null)}>
            <div className="tac-modal tac-scroll acd-peek lv-tactic-row acd-topic" data-tactic={d.id} onClick={(e) => e.stopPropagation()}>
              <UpgradeText up={d} lead={<span className="acd-lv">Lv{d.academyLevel}</span>} cond />
              <button className="tac-close" data-action="closeDone" onClick={() => setPeek(null)} aria-label={t('academy.close')}>
                <img src="icons/confirm.png" alt="" />
              </button>
            </div>
          </div>
        );
      })()}

      {/* 연구 시작 확인 — 무엇을 · 얼마나 걸리는지 (2026-12-12 기획자 — 단추에서 「(1시간)」을 빼고 여기서 말한다) */}
      {modal === 'start' && picked && inPick && (
        <div className="modal-back" data-modal="academyStart" onClick={() => setModal(null)}>
          <div className="modal frg-confirm acd-start-confirm" onClick={(e) => e.stopPropagation()}>
            <p className="modal-ttl" ref={askTtlRef}>{t('academy.pick.start')}</p>
            {/* 무엇으로 업그레이드하나(1.2배) / 다른 둘은 못 한다 / 장터에서 초기화 / ⏳ 걸리는 시간(첫 줄과 같은 크기 — 즉시면 「즉시 완료」) (2026-12-13 기획자) */}
            <div className="frg-confirm-body acd-start-info" ref={askBodyRef}>
            <p className="acd-start-what" data-field="startWhat">{t('academy.start.body', { name: pickTacticName(topics[shownSheet]!) })}</p>
            <p data-field="startOnly">{t('academy.start.only')}</p>
            <p data-field="startReset">{t('academy.start.reset')}</p>
            {/* 걸리는 시간 — 되돌리기 뒤의 레벨이면 「즉시 완료」 (2026-12-14 기획자 — 단추의 「(즉시 완료)」를 여기로 옮겼다) */}
            <p className="acd-start-time" data-field="startTime" data-instant={instant ? '1' : '0'}>
              <img className="acd-timer" src="blacksmith/timer.png" alt="" draggable={false} />
              <span>{instant ? t('academy.start.instant') : formatSpan(researchMs(profile, now))}</span>
            </p>
            </div>
            <div className="frg-confirm-acts">
              <button className="btn wide" data-action="startNo" onClick={() => setModal(null)}>
                {t('academy.back')}
              </button>
              <button className="btn wide primary" data-action="startYes" disabled={busy}
                onClick={() => run(() => startResearchOnServer(picked), () => { setModal(null); setView('home'); })}>
                {t('academy.start.yes')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 연구 취소 확인 — 시작 확인과 같은 틀(80% · 단추 글자). [뒤로 가기] 위 · 붉은 [확인] 아래 (2026-12-12 기획자) */}
      {modal === 'cancel' && (
        <div className="modal-back" data-modal="academyCancel" onClick={() => setModal(null)}>
          <div className="modal frg-confirm acd-start-confirm" onClick={(e) => e.stopPropagation()}>
            <p className="modal-ttl" ref={askTtlRef}>{t('academy.cancel.title')}</p>
            <p className="frg-confirm-body acd-cancel-body" ref={askCancelRef}>{t('academy.cancel.body')}</p>
            <div className="frg-confirm-acts">
              <button className="btn wide" data-action="keepResearch" onClick={() => setModal(null)}>
                {t('academy.back')}
              </button>
              <button className="btn wide ghost acd-cancel-research" data-action="confirmCancel" disabled={busy || !research}
                onClick={() => run(cancelResearchOnServer, () => setModal(null))}>
                {t('academy.start.yes')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 연구 완료 — 태학에서 한 번(2026-12-13 기획자). 두루마리 위에 엠블럼, 아래는 연구마다 붓선 한 줄 */}
      {noticed && veil === 'off' && <AcademyNotice profile={profile} onOk={ack} />}

      <BusyVeil phase={veil} scene="academy" />
      {guide.node}
    </ScreenChrome>
  );
}
