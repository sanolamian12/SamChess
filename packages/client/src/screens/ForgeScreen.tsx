/**
 * 대장간 — 병기 연구 (2026-11-28 기획자 확정, `history/2026-11-28d_대장간연구개편_2_연구.md`).
 *
 * 태학(`AcademyScreen`)과 같은 틀이다 — 위는 **현황판**(대장간 레벨 · 연구한 병기 · 연구 중), 아래는 **명령 판**
 * ([연구하기] / 연구 중이면 붉은 [연구 취소]). 다른 것은 둘이다.
 *
 * 1. **레벨마다 셋 중 하나** (2026-12-14 기획자 — 태학과 같은 결) — 후보는 그 레벨에서 열리는 병기 셋(`forgeCandidates`).
 *    장터 [도시 물자]의 「대장간 연구 초기화」(금화 10)로 되돌리면 전에 끝냈던 레벨까지는 즉시 끝난다.
 *
 * [연구하기]는 팝업이 아니라 이 화면의 둘째 모습이다 (2026-12-14 기획자 — 태학 [연구하기]를 그대로 가져왔다):
 * 위 판 = 현황판 첫 줄 · 가운데 판 = 「[Lv 배지] 연구하기 … [보고 있는 병기]」 · 한 줄 안내 · **포갠 두루마리 석 장**
 * (수비군 설정의 `gpl-deck-*` · 파란 겹 꺾쇠, 맨 위 장이 곧 고른 병기) · 바닥 `CmdPanel` [연구 시작] · [뒤로 가기].
 * [연구 시작]은 확인 팝업(무엇을 · 다른 둘은 못 함 · 장터 초기화 · ⏳ 걸리는 시간)을 거친다.
 *
 * **제조실** (2026-12-14 기획자 — 머리 제목도 「대장간」 → 「제조실」): 종이는 두루마리가 아니라 전투 고유기술 판(`panel-battle-skill`)이고,
 * 한 장은 「1 : 3 두 단(장터 칸과 같은 병기 그림 | 이름 / 효과) + 판 폭 전부의 해설」이다. 지속(Passive) 병기의 효과는
 * 「한 전투동안 …」으로 시작한다(`forge.fx.passive`). **판 높이는 남는 자리 전부**다 — 옛 「열 언어 가장 긴 것」 고정 높이는
 * 가로가 넓은 화면에서 판을 넘쳐 바닥 명령 판을 밀어냈다(바닥 여백 17px → 2px). 이제 판이 줄고 바닥 판은 다른 화면과 같은 자리다.
 * 2. **축하는 대장간에서 한 번** — 끝나면 대장간에 들어왔을 때 축하 화면이 뜨고, [확인](`POST /forge/ack`) 뒤부터 장터에
 *    진열된다. 병기 1개는 가운데 · 2개는 좌우 · 3개 이상은 삼각형으로 서고, 아래에 붓선 줄이 병기마다 하나.
 *    대장간 밖에서는 대장장이가 부른다(`ForgeCall`, `forgeSeen.ts`).
 *
 * **화면 글은 「제조」다** (2026-12-14 기획자 — 「연구하기」가 대장간에 이질적이다): [제조하기] · 현재 제조 중인 병기 · 장터의 「대장간 제조 초기화」.
 * 코드 · API 이름(`forge.research` · `/forge/research` · `ForgeResearch`)은 그대로 둔다 — 화면 글만 바꿨다.
 *
 * 판정은 meta(`nextForgeResearch` · `canStartForgeResearch`)가, 시각은 서버가 — `forge`가 서버 소유라 못 닿으면 아무것도
 * 안 바뀌었다고 말한다(`server.offline`). 옛 제조 · 지급 화면(2026-09-09 ~ 11-27)은 이 개편으로 걷었다.
 */

import { PlaceBar } from './PlaceBar.tsx';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { equipmentById } from '@samchess/data';
import type { ItemData } from '@samchess/data';
import {
  guideCue, pendingGuide, FORGE_MAX_LEVEL, FORGE_RESEARCH_MS, applyAckForge, canStartForgeResearch, cityWorks, forgeCandidates, forgeLevel, forgeOf,
  isInstantForgeResearch,
  forgeResearchMs, forgeResearchRemainingMs, nextForgeResearch, syncCity,
} from '@samchess/meta';
import type { PlayerProfile } from '@samchess/meta';
import {
  CityActionRejected, ackForgeOnServer, cancelForgeResearchOnServer,
  startForgeResearchOnServer,
} from '../meta/city.ts';
import { currentSession } from '../meta/auth.ts';
import { reasonText } from '../i18n/reason.ts';
import { Say } from './Steward.tsx';
import { WorkLine } from './WorkSeal.tsx';
import { useCue, useGuide } from './useGuide.tsx';
import { guidesEnabled } from './guideScript.ts';
import { CmdPanel } from './CmdPanel.tsx';
import { buildingBackdrop } from './backdrop.ts';
import { BusyVeil, useBusyVeil } from './BusyVeil.tsx';
import { Celebrate } from './Celebrate.tsx';
import { equipBlink } from './BlinkGlow.tsx';
import { ItemArt } from './market/ItemShop.tsx';
import { ScreenChrome } from './ScreenChrome.tsx';
import { CityBonusMark, Span } from './CityBonus.tsx';
import { t } from '../i18n/index.ts';
import { useLang } from '../i18n/useLang.ts';
import { buildingNameText } from './buildingText.ts';
import { BuildingLevel, BuildingLevelBadge } from './LevelBadge.tsx';
import { useAllLangLayout } from './useAllLangLayout.ts';
import { itemLore, itemName, itemText } from './itemText.ts';
import { offlineSay } from '../meta/storage.ts';

/** 다시 그리는 주기 — 남은 시간을 초까지 센다(「⏳ 09:12」, 태학과 같다). 판정엔 안 쓴다 */
const REDRAW_MS = 1_000;

/** 남은 시간 — 태학과 같은 시계 꼴(`mm:ss`, 한 시간이 넘으면 `h:mm:ss`) (2026-12-14 기획자) */
function formatLeft(ms: number): string {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const ss = String(sec % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${String(m).padStart(2, '0')}:${ss}`;
}

type Modal = null | 'start' | 'cancel';
/** 화면의 두 모습 — 현황(집) · [연구하기] (태학과 같은 짜임) */
type View = 'home' | 'research';

/** 효과 머리말 — 지속(Passive)은 「한 전투동안 결정타 +5%p」, 사용(Active)은 「한 번 8방향 내 적군 1명을 결정타로 공격」 (2026-12-14 기획자) */
const paperFx = (item: ItemData): string => t(item.kind === 'passive' ? 'forge.fx.passive' : 'forge.fx.active', { fx: itemText(item) });

/** 판매가 줄 밑의 붓선 — 병기 레벨마다 색(1 옥색 · 2 쪽빛 · 3 주홍 · 4 짙은 자주 · 5 금, 2026-12-14 기획자). 값은 `ui/era-stroke-b-{n}.png`의 번호 */
const PRICE_STROKE: Readonly<Record<number, number>> = { 1: 5, 2: 7, 3: 4, 4: 6, 5: 8 };

/** 판매가 — 레벨 색 붓선 위에 [금화] × 2 (`label`이면 앞에 「판매가:」). 제조실 판 · 완료 병기 한 장이 같이 쓴다 */
function PriceStroke({ item, label = false }: { item: ItemData; label?: boolean }): React.JSX.Element {
  const stroke = { '--frg-stroke': `url(ui/era-stroke-b-${PRICE_STROKE[item.unlockLevel] ?? 5}.png)` } as CSSProperties;
  return (
    <span className="frg-paper-price" data-field="price" data-level={item.unlockLevel} style={stroke}>
      {label && <span>{t('forge.price')}</span>}
      <img src="market/gold.png" alt={t('market.gold')} draggable={false} />
      <span className="num">{`× ${item.gold}`}</span>
    </span>
  );
}

/**
 * 제조실 판 한 장 (2026-12-14 기획자) — 첫 줄은 1 : 3 두 단: 왼쪽 병기 그림(장터 [전투 아이템]과 같은 칸 `ItemArt` — 검은 원 + 금테 + 섬광, 왼쪽 맞춤), 오른쪽은 이름 / 레벨 색 붓선 위의
 * 「판매가: [금화] × 2」. 그 아래 판 폭 전부를 쓰는 효과 판(전투 명령 단추 그림 — 몽골어는 석 줄까지 접힌다),
 * 맨 아래는 대자보 종이 위의 해설. Lv · 사용/지속 표지는 걷었다
 */
function WeaponPaper({ item }: { item: ItemData }): React.JSX.Element {
  return (
    <>
      <div className="frg-paper-top">
        <span className="frg-paper-art"><ItemArt item={item} /></span>
        <span className="frg-paper-head">
          <span className="frg-paper-name" data-field="name">{itemName(item)}</span>
          <PriceStroke item={item} label />
        </span>
      </div>
      <p className="frg-paper-fx" data-field="effect">{paperFx(item)}</p>
      <div className="frg-paper-board">
        <p className="frg-paper-lore" data-field="lore">{itemLore(item)}</p>
      </div>
    </>
  );
}

/**
 * 축하 화면의 병기 배치 — 1개 가운데 · 2개 좌우 · 3개 이상 삼각형(위 줄이 적다: 3 = 1/2 · 4 = 1/3 · 5 = 2/3) (2026-11-28 기획자).
 * 모루 그림(`ui/cel-forge.png`) 한가운데에 내려찍힌다(`Celebrate`의 `badge`)
 */
function CelebrateSet({ items }: { items: readonly ItemData[] }): React.JSX.Element {
  const n = items.length;
  const top = n <= 2 ? n : n === 3 || n === 4 ? 1 : 2;
  const rows = n <= 2 ? [items] : [items.slice(0, top), items.slice(top)];
  return (
    <span className="frg-cel-set" data-n={n}>
      {rows.map((row, i) => (
        <span key={i} className="frg-cel-setrow">
          {row.map((item) => <img key={item.id} className="frg-cel-weapon" src={`blacksmith/${item.id}.png`} alt="" data-item={item.id} />)}
        </span>
      ))}
    </span>
  );
}

export function ForgeScreen({ profile, onBack, onChange }: {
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
  const [view, setView] = useState<View>('home');
  /** [연구하기]에서 맨 위에 보이는 두루마리(0 ~ 2) = 고른 병기 — 들어올 때마다 첫째 */
  const [sheet, setSheet] = useState(0);
  /** 두루마리를 넘긴 횟수 — 맨 위 장이 바뀔 때만 들어오는 연출을 다시 튼다 */
  const [flip, setFlip] = useState(0);
  /** 현황판의 병기 그림을 눌러 띄운 한 장 — `top`은 현황판 바로 아래(태학과 같은 자리) */
  const [peek, setPeek] = useState<{ id: string; top: number } | null>(null);
  const statusRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const level = forgeLevel(profile);
  const state = forgeOf(profile);
  const next = nextForgeResearch(profile);
  const research = state.research;
  const researching = (research?.items ?? []).map((id) => equipmentById.get(id)).filter((x): x is ItemData => !!x);
  // 레벨 차례 · 진열 순서로 — 끝낸 순서가 아니라 병기의 자리대로
  const done = useMemo(() => state.done.flatMap((d) => d.items).map((id) => equipmentById.get(id)).filter((x): x is ItemData => !!x)
    .sort((a, b) => a.unlockLevel - b.unlockLevel || a.order - b.order), [state.done]);
  /** 레벨마다 하나라 대장간 최고 레벨 수 — 병기 열다섯 중 다섯만 연구한다 (2026-12-14) */
  const total = FORGE_MAX_LEVEL;

  /*
   * **남은 시간이 0이 되는 순간에 정산한다** — `App.tsx`도 그 순간에 한 번 더 정산하지만, 화면이 대장간에 있으면 축하가 바로 떠야 한다.
   * 정산의 자리는 여전히 `syncCity()` 하나다(이 화면은 「지금 몇 시인지」만 넣는다).
   */
  useEffect(() => {
    if (!research || forgeResearchRemainingMs(profile, Date.now()) > 0) return;
    const settled = syncCity(profile, Date.now());
    if (settled !== profile) onChange(settled);
  }, [research, now, profile, onChange]);

  /** 축하를 기다리는 병기 — 서버가 거둘 때 적은 `notice` */
  const notice = (state.notice ?? []).map((id) => equipmentById.get(id)).filter((x): x is ItemData => !!x)
    .sort((a, b) => a.unlockLevel - b.unlockLevel || a.order - b.order);

  /** 연구 중이 아닐 때 [연구하기]가 안 되는 이유 — 되면 `null`. 대장장이가 말한다 */
  const researchBlocked = next.state === 'open' && !cityWorks(profile, now) ? t('reason.forge.asleep')   // 휴면 도시 (2026-12-28)
    : next.state === 'open' || next.state === 'researching' ? null
    : next.state === 'locked' ? t('forge.research.locked', { level: next.level })
    : next.state === 'allDone' ? t('forge.research.allDone')
    : t('forge.notBuilt');
  const pickLevel = next.state === 'open' ? next.level : null;
  const candidates = pickLevel !== null ? forgeCandidates(profile, pickLevel) : [];
  const instant = pickLevel !== null && isInstantForgeResearch(profile, pickLevel);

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

  /** 「제조 중」 가리개의 걸음 — 축하는 가리개가 다 걷힌 뒤에 뜬다(태학과 같다, 2026-12-14 기획자) */
  const veil = useBusyVeil(busy, 'forge');
  /** 축하를 봤다 — 서버의 `notice`를 비운다. 못 닿으면 **화면에서만** 비운다(진열은 서버가 정하므로 다음 접속에 한 번 더 뜬다) */
  const ack = (): void => {
    void ackForgeOnServer().then((p) => onChange(p ?? applyAckForge(profile)), () => onChange(applyAckForge(profile)));
  };

  /** 연구할 수 없게 되면(연구가 시작됐다 · 레벨이 다 찼다) [연구하기]는 현황으로 돌아간다 */
  const inPick = view === 'research' && pickLevel !== null && candidates.length > 0;
  const shownSheet = candidates.length > 0 ? sheet % candidates.length : 0;
  const pickedItem = inPick ? candidates[shownSheet] ?? null : null;
  const picked = pickedItem?.id ?? null;
  const openPick = (): void => { setError(null); setPeek(null); setSheet(0); setFlip(0); setView('research'); };
  const closePick = (): void => { setError(null); setView('home'); };
  const turn = (d: -1 | 1): void => {
    const n = candidates.length;
    if (n === 0) return;
    setSheet((shownSheet + d + n) % n);
    setFlip((f) => f + 1);
  };
  const pickedCheck = picked ? canStartForgeResearch(profile, [picked], now) : null;
  // 확인 팝업 둘(시작 · 취소)도 열 언어 가운데 가장 긴 것에 맞춘다 — 태학과 같다
  const askTtlRef = useRef<HTMLParagraphElement>(null);
  const askBodyRef = useRef<HTMLDivElement>(null);
  const askCancelRef = useRef<HTMLParagraphElement>(null);
  useAllLangLayout([{ box: askTtlRef }, { box: askBodyRef }, { box: askCancelRef }], `${modal ?? ''}:${modal === 'start' && picked ? picked : ''}`);
  const openPeek = (id: string): void => {
    const el = statusRef.current;
    setError(null);
    setPeek({ id, top: el ? el.offsetTop + el.offsetHeight + 6 : 0 });
  };

  /**
   * 현황판의 첫 줄 — 건물 레벨 | 연구 칸 다섯(태학과 같은 꼴, 2026-12-14 기획자). 끝낸 연구가 레벨 차례로 왼쪽부터 병기 메달로 차고,
   * 남은 칸은 빈 칸 그림(`tactic-empty`). 메달을 누르면 그 병기 한 장이 현황판 바로 아래에 뜬다. [연구하기]의 위 판도 이 줄 그대로다
   */
  const topRow = (
    <div className="bst-top">
      <span data-field="level"><BuildingLevel id="forge" name={buildingNameText('forge')} level={level} /></span>
      <span className="bst-side">
        <span className="acd-chips acd-slots" data-field="researched" data-done={done.length}
          role="group" aria-label={t('forge.summary.done', { done: done.length, max: total })}>
          {Array.from({ length: total }, (_, i) => {
            const d = done[i];
            return d ? (
              <button key={d.id} type="button" className="acd-chip-btn acd-slot frg-slot" data-action="peekDone" data-item={d.id}
                aria-label={itemName(d)} aria-expanded={peek?.id === d.id} onClick={() => openPeek(d.id)}>
                <ItemArt item={d} />
              </button>
            ) : (
              <span key={`e${i}`} className="acd-slot" data-empty="">
                <img src={'blacksmith/medal-empty.png'} alt="" draggable={false} />
              </span>
            );
          })}
        </span>
      </span>
    </div>
  );

  // 대장장이의 말 — 소개 · 고르기 · 시작한 뒤 · 첫 완성. 화면 안의 걸음마다 다르다 (2026-12-17 기획자)
  const guideAt = inPick ? 'forgeRoom' as const : 'building' as const;
  const guideCtx = { building: 'forge' };
  const pending = pendingGuide(profile, guideAt, guideCtx);
  // 안내가 서는 방문에는 「증축하면 다음 …」 한마디를 쉰다 — 먼저 서서 첫 완성의 말을 막았다
  const guided = useRef(false);
  if (pending && guidesEnabled()) guided.current = true;
  const celebrating = notice.length > 0;
  const guide = useGuide(profile, onChange, pending, `forge-${guideAt}`, {}, modal !== null || peek !== null || celebrating || busy || veil !== 'off');
  useCue(modal === 'cancel' || peek !== null || celebrating ? null : guideCue(profile, guideAt, guideCtx));

  /** 안 되는 이유 · 서버 대답은 대장장이가 말한다. 축하가 떠 있는 동안은 말하지 않는다 — 마지막 연구의 「모두 마쳤다」가 축하 위에 겹쳤다 */
  const says = (<>
    <Say text={!inPick && researchBlocked && level > 0 && !guided.current && notice.length === 0 ? researchBlocked : null} who="blacksmith" level={profile.cityLevel} name="researchBlocked" />
    <Say text={error} who="blacksmith" level={profile.cityLevel} name="error" repeat />
  </>);

  return (
    <ScreenChrome
      backdrop={buildingBackdrop('forge')}
      className={`scr-place scr-building-forge${inPick ? ' acd-view-research frg-view-research' : ''}`}
      account={currentSession()?.email ?? null}
    >
      <PlaceBar title={inPick ? t('forge.room') : t('place.forge')} onHome={onBack} />

      {inPick && pickLevel !== null ? (<>
        {/* 위 판 — 현황판의 첫 줄만 */}
        <div className="place-panel frg-status frg-rs-status acd-status acd-status-top" data-field="status" ref={statusRef}>
          {topRow}
        </div>

        {/* 가운데 판 — 「[Lv 배지] 연구하기 … [보고 있는 병기]」 · 한 줄 안내 · 포갠 두루마리 석 장(태학 [연구하기]와 같은 꼴) */}
        <section className="place-panel acd-rs frg-rs" data-field="research" data-level={pickLevel} data-picked={picked ?? ''}>
          <div className="acd-rs-head">
            <BuildingLevelBadge level={pickLevel} className="acd-rs-lv" />
            <span className="acd-rs-ttl">{t('forge.btn.research')}</span>
            {pickedItem && <span key={pickedItem.id} className="frg-rs-emblem"><ItemArt item={pickedItem} /></span>}
          </div>
          <div className="acd-rs-hint">
            <p data-field="hint">{t('forge.pick.hint')}</p>
          </div>
          <div className="gpl-deck frg-deck" data-field="deck" data-view={shownSheet} style={{ '--n': Math.min(candidates.length, 3) } as CSSProperties}>
            <div className="gpl-deck-stack">
              {candidates.map((item, j) => ({ item, depth: (j - shownSheet + candidates.length) % candidates.length }))
                .sort((a, b) => b.depth - a.depth)
                .map(({ item, depth }) => (
                  <div key={depth === 0 ? `${item.id}-${flip}` : item.id}
                    className={`gpl-deck-sheet acd-sheet${depth === 0 && flip ? ' gpl-deck-in' : ''}`}
                    data-depth={depth} data-item={item.id} inert={depth > 0 || undefined} hidden={depth >= 3 || undefined}
                    style={{ '--d': Math.min(depth, 2) } as CSSProperties}>
                    <div className="frg-paper"><WeaponPaper item={item} /></div>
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

        {/* 바닥 명령 판 — [연구 시작] · [뒤로 가기]. 걸리는 시간은 누르면 뜨는 확인 팝업이 말한다(태학과 같다) */}
        <div className="place-body">
          <CmdPanel className="frg-home frg-rs-cmd" extra={says}>
            <button
              className="btn wide primary acd-start"
              data-action="startResearch"
              data-instant={instant ? '1' : '0'}
              disabled={!picked || busy || (pickedCheck !== null && !pickedCheck.ok)}
              title={pickedCheck && !pickedCheck.ok ? reasonText(pickedCheck) : undefined}
              onClick={() => { if (picked) { setError(null); setModal('start'); } }}
            >
              <span className="lbl">{t('forge.pick.start')}</span>
            </button>
            <button className="btn wide" data-action="closePick" onClick={closePick}>
              <span className="lbl">{t('academy.back')}</span>
            </button>
          </CmdPanel>
        </div>
      </>) : (<>
      {/* 현황판 — 농지와 같은 틀(2026-12-07 기획자): 윗줄 두 칸(건물 아이콘 + 레벨 | 연구 n/15 · 연구한 병기),
          아랫줄 한 줄 요약(연구 중) */}
      <div className="place-panel frg-status frg-rs-status acd-status" data-field="status" ref={statusRef}>
        {topRow}
        {level <= 0 ? (
          <p className="hint" data-field="notBuilt">{t('forge.notBuilt')}</p>
        ) : (
          <dl className="bst-line">
            <dt>{t('forge.current')}</dt>
            <dd data-field="current" data-state={research ? 'researching' : 'idle'}>
              {/* 연구 중이면 ⏳ 남은 시간 + 그 병기 메달(누르면 그 병기 한 장), 없으면 빈 칸 그림 — 태학과 같다 (2026-12-14 기획자) */}
              {research && researching.length > 0 ? (
                <span className="acd-current" data-level={research.level}>
                  <span className="acd-current-left" data-field="left">
                    <img className="acd-timer" src="blacksmith/timer.png" alt="" draggable={false} />
                    <span className="acd-current-time">{formatLeft(forgeResearchRemainingMs(profile, now))}</span>
                  </span>
                  {researching.map((d) => (
                    <button key={d.id} type="button" className="acd-chip-btn acd-slot frg-slot" data-action="peekCurrent" data-item={d.id}
                      aria-label={itemName(d)} aria-expanded={peek?.id === d.id} onClick={() => openPeek(d.id)}>
                      <ItemArt item={d} />
                    </button>
                  ))}
                </span>
              ) : (
                <span className="acd-slot acd-none" data-empty="">
                  <img src={'blacksmith/medal-empty.png'} alt={t('forge.current.none')} title={t('forge.current.none')} draggable={false} />
                </span>
              )}
            </dd>
          </dl>
        )}
        {level > 0 && <WorkLine profile={profile} now={now} />}
      </div>

      {/* 명령 판 — 화면 바닥 */}
      <div className="place-body">
        {/* 공용 바닥 명령 판(2026-12-03) — 말풍선은 단추 수에 안 세게 `extra`로.
            축하가 떠 있는 동안은 말하지 않는다 — 마지막 연구의 「모두 마쳤다」가 축하 위에 겹쳤다 */}
        <CmdPanel className="frg-home" extra={says}>
            {/* 연구 중이면 [연구하기] 자리에 붉은 [연구 취소] — 태학과 같은 그림 · 같은 자리 */}
            {research ? (
              <button className="btn wide ghost acd-cancel-research" data-action="cancelResearch" disabled={busy}
                onClick={() => { setError(null); setModal('cancel'); }}>
                <span className="lbl">{t('forge.cancel.ok')}</span>
              </button>
            ) : (
              <button className={`btn wide${researchBlocked === null ? ' primary' : ''}`} data-action="openResearch"
                disabled={researchBlocked !== null} onClick={openPick}>
                <span className="lbl">{t('forge.btn.research')}</span>
              </button>
            )}
        </CmdPanel>

      </div>

      </>)}

      {/* 제조한 병기 한 장 — 현황판의 그림을 누르면 바로 아래에. 종이는 책략 두루마리(`tac-scroll` — `scroll-card.png`, 양끝 나무 축이 안 가늘어진다 · 체크 1.2배로 통통), 2026-12-14 기획자 */}
      {peek && (() => {
        const d = done.find((x) => x.id === peek.id) ?? researching.find((x) => x.id === peek.id);
        if (!d) return null;
        return (
          <div className="modal-back acd-peek-back" data-modal="forgeDone" style={{ paddingTop: peek.top }} onClick={() => setPeek(null)}>
            <div className="tac-modal tac-scroll acd-peek lv-tactic-row frg-rs-row frg-rs-peek" data-item={d.id} onClick={(e) => e.stopPropagation()}>
              {/* 첫 줄 이름(왼쪽) · 판매가 붓선(오른쪽), 그 아래 바로 효과 · 해설 — 그림 · Lv · 사용/지속 표지는 걷었다 (2026-12-14 기획자) */}
              <span className="frg-rs-text">
                <span className="frg-peek-head">
                  <span className="frg-peek-name" data-field="name">{itemName(d)}</span>
                  <PriceStroke item={d} />
                </span>
                <span className="frg-rs-fx" data-field="effect" data-level={d.unlockLevel}>{paperFx(d)}</span>
                <span className="frg-rs-lore" data-field="lore">{itemLore(d)}</span>
              </span>
              <button className="tac-close" data-action="closeDone" onClick={() => setPeek(null)} aria-label={t('forge.detail.close')}>
                <img src="icons/confirm.png" alt="" />
              </button>
            </div>
          </div>
        );
      })()}

      {/* 연구 시작 확인 — 무엇을 / 다른 둘은 못 한다 / 장터에서 초기화 / ⏳ 걸리는 시간(즉시면 「즉시 완료」). 태학과 같은 틀 */}
      {modal === 'start' && pickedItem && inPick && (
        <div className="modal-back" data-modal="forgeStart" onClick={() => setModal(null)}>
          <div className="modal frg-confirm acd-start-confirm" onClick={(e) => e.stopPropagation()}>
            <p className="modal-ttl" ref={askTtlRef}>{t('forge.pick.start')}</p>
            <div className="frg-confirm-body acd-start-info" ref={askBodyRef}>
              <p className="acd-start-what" data-field="startWhat">{t('forge.start.body', { name: itemName(pickedItem) })}</p>
              <p data-field="startOnly">{t('forge.start.only')}</p>
              <p data-field="startReset">{t('forge.start.reset')}</p>
              {/* 걸리는 시간 — 되돌리기 뒤의 레벨이면 「즉시 완료」(태학과 같다, 2026-12-14 기획자 — 단추의 「(즉시 완료)」를 여기로 옮겼다) */}
              <p className="acd-start-time" data-field="startTime" data-instant={instant ? '1' : '0'}>
                <img className="acd-timer" src="blacksmith/timer.png" alt="" draggable={false} />
                {/* 연구 시간을 줄인 컬렉션(초선차전)의 인장은 값 바로 뒤에 */}
                {instant ? <span>{t('forge.start.instant')}</span>
                  : <span><Span base={FORGE_RESEARCH_MS} now={forgeResearchMs(profile, now)}
                    mark={<CityBonusMark profile={profile} keys={['forge']} atMs={now} />} /></span>}
              </p>
            </div>
            <div className="frg-confirm-acts">
              <button className="btn wide" data-action="startNo" onClick={() => setModal(null)}>
                {t('academy.back')}
              </button>
              <button className="btn wide primary" data-action="startYes" disabled={busy}
                onClick={() => run(() => startForgeResearchOnServer([pickedItem.id]), () => { setModal(null); setView('home'); })}>
                {t('academy.start.yes')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 연구 취소 확인 — 태학과 같은 틀(80% · 단추 글자 · 안내 두 줄). [뒤로 가기] 위 · 붉은 [확인] 아래 (2026-12-14 기획자) */}
      {modal === 'cancel' && (
        <div className="modal-back" data-modal="forgeCancel" onClick={() => setModal(null)}>
          <div className="modal frg-confirm acd-start-confirm" onClick={(e) => e.stopPropagation()}>
            <p className="modal-ttl" ref={askTtlRef}>{t('forge.cancel.title')}</p>
            <p className="frg-confirm-body acd-cancel-body" ref={askCancelRef}>{t('forge.cancel.body')}</p>
            <div className="frg-confirm-acts">
              <button className="btn wide" data-action="keepResearch" onClick={() => setModal(null)}>
                {t('academy.back')}
              </button>
              <button className="btn wide ghost acd-cancel-research" data-action="confirmCancel" disabled={busy || !research}
                onClick={() => run(cancelForgeResearchOnServer, () => setModal(null))}>
                {t('academy.start.yes')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 연구 완료 — 대장간에서 한 번(2026-11-28 기획자). 모루 위에 병기가 내려찍히고(1 가운데 · 2 좌우 · 3+ 삼각형),
          아래는 병기마다 붓선 줄 하나(획의 색은 병기 레벨 — `data-level`). [확인] 뒤부터 장터에 진열된다 */}
      {/* 축하(음악 · 연출)는 「제조 중」 가리개가 다 걷힌 뒤에 (2026-12-14 기획자) */}
      {notice.length > 0 && veil === 'off' && (
        <Celebrate key={notice.map((d) => d.id).join('+')} modal="forgeNotice" intro="forge" className="frg-done" title={t('forge.done.title')}
          art={<img className="cel-art-img" src="ui/cel-forge.png" alt="" />}
          badge={<CelebrateSet items={notice} />}
          tone={equipBlink(Math.max(...notice.map((d) => d.unlockLevel)))}
          okAction="ackDone" onClose={ack}>
          {notice.map((d) => (
            <p key={d.id} className="lvd-row frg-done-row" data-field="doneItem" data-item={d.id} data-level={d.unlockLevel}>
              <span className="frg-done-medal"><ItemArt item={d} /></span>
              <b>{itemName(d)}</b>
            </p>
          ))}
          <p className="row dim">{t('forge.done.hint')}</p>
        </Celebrate>
      )}

      <BusyVeil phase={veil} scene="forge" />
      {guide.node}
    </ScreenChrome>
  );
}
