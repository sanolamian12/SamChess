/**
 * 머리 줄의 우편함 · 사용 안내 — **기어 옆에 늘 떠 있다** (2026-10-23 기획자 지정 — 그 전에는 메인 화면에만 있었다)
 *
 * ```
 *           [이벤트] [방어 기록] [우편] [안내] [기어]   ← 맨 윗줄은 단추만 (2026-12-17 기획자)
 *  만인의 삼국지
 * ```
 *
 * 어느 화면이든 머리 줄은 `ScreenChrome` 하나가 그린다. 그래서 두 단추도 거기에 선다 — 화면마다 따로 달면 하나가 빠진다.
 * 다만 **우편 목록 · 팝업 · 지난 설명은 화면을 넘어 살아야** 한다(안 읽음 점이 화면을 옮길 때마다 깜빡이면 안 된다).
 * 그래서 `App`이 이 층(`HeadToolsLayer`)을 한 번 두르고, 단추는 문맥(`HeadToolsContext`)으로 `ScreenChrome`에 내려 준다.
 *
 * 안 서는 곳 — 간판 · 도시 이름 짓기(계정이 없다) · 전투 셋 · 매칭 · 결과(`TOOLS_OFF`). 전투와 그 앞뒤는 시선을 뺏으면 안 된다.
 */

import { createContext, useContext, useEffect, useState } from 'react';
import { DEFENSE_PAGE_SIZE, GUIDE_GIFT_KINDS, eventCardKey, eventCards, garrisonOf, guideShelves, markGuideSeen, pendingGuide, tallyUnseen } from '@samchess/meta';
import type { DefenseReplayData, DefenseRow, DefenseUnseen, GuideChapter, GuideId, PlayerProfile } from '@samchess/meta';
import type { Side } from '@samchess/rules';
import { loadMail } from '../meta/mail.ts';
import type { MailView } from '../meta/mail.ts';
import { fetchDefense, markDefenseSeen } from '../meta/defense.ts';
import type { DefenseBook } from '../meta/defense.ts';
import { t } from '../i18n/index.ts';
import { DefenseModal } from './DefenseModal.tsx';
import { EventModal, markEventsSeen, seenEvents } from './EventModal.tsx';
import { MailModal } from './MailModal.tsx';
import { GuideReplay, Steward } from './Steward.tsx';
import { guideLines, guideTitle, guidesEnabled, guideTierOf } from './guideScript.ts';
import { useGuide } from './useGuide.tsx';

/** `ScreenChrome`이 머리 줄 기어 왼쪽에 세울 단추들 — 없으면(`null`) 안 세운다 */
export const HeadToolsContext = createContext<React.ReactNode>(null);
export const useHeadTools = (): React.ReactNode => useContext(HeadToolsContext);

/** 자리를 비운 사이의 공격 — 메인의 안내(`main.defense`)가 읽는다. `open`은 방어 기록 팝업이 떠 있나 */
export interface DefenseNews extends DefenseUnseen { open: boolean }
const DefenseNewsContext = createContext<DefenseNews>({ ...tallyUnseen([]), open: false });
export const useDefenseNews = (): DefenseNews => useContext(DefenseNewsContext);

/** 방어 기록을 처음 열었을 때의 안내 — 팝업 위에 선다 (2026-12-17 기획자) */
function DefenseGuide({ profile, onChange, rows }: { profile: PlayerProfile; onChange: (next: PlayerProfile) => void; rows: readonly DefenseRow[] }): React.JSX.Element | null {
  const seen = rows.slice(0, DEFENSE_PAGE_SIZE);
  const eyes = seen.every((r) => r.replayable) ? 'all' : seen.some((r) => r.replayable) ? 'some' : 'none';
  return useGuide(profile, onChange, pendingGuide(profile, 'defense', { attacks: rows.length }), 'defense', { eyes }).node;
}

export function HeadToolsLayer({ profile, onChange, on, defenseOn, refreshKey, chapter, onReplay, onPass, children }: {
  profile: PlayerProfile | null;
  onChange: (next: PlayerProfile) => void;
  /** 이 화면에 단추를 세우나 — 계정이 있고 전투 · 매칭 · 결과가 아닐 때 */
  on: boolean;
  /** 방어 기록 단추를 세우나 — 저장하기 전의 편성을 쥔 화면에서는 안 세운다(다시 보기로 넘어가면 고치던 것이 사라진다) */
  defenseOn: boolean;
  /** 바뀌면 우편을 다시 읽어 온다 — 메인으로 돌아올 때(예전에 메인이 들어올 때마다 읽던 것과 같은 때) */
  refreshKey: string;
  /** 지금 화면이 「지난 설명」의 어느 1단인가 — 열면 그 칸이 펼쳐져 있다 */
  chapter: GuideChapter | null;
  /** 방어 기록의 한 판을 다시 본다 — 전투 무대로 */
  onReplay: (data: DefenseReplayData, names: Record<Side, string>) => void;
  /** 이벤트 창의 [출정록 열기] */
  onPass: () => void;
  children: React.ReactNode;
}): React.JSX.Element {
  const signedIn = profile !== null;
  const [mailOpen, setMailOpen] = useState(false);
  const [replayOpen, setReplayOpen] = useState(false);
  /** 다시 듣는 안내 — 「들었다」를 다시 적지 않는다 */
  const [replayId, setReplayId] = useState<GuideId | null>(null);
  /** 받은 우편 — 단추의 「안 읽음」 점과 팝업이 **같은 목록**을 본다. `null`이면 읽어 오는 중 */
  const [mails, setMails] = useState<MailView[] | null>(null);
  useEffect(() => {
    if (!signedIn) { setMails(null); return; }
    let alive = true;
    void loadMail().then((m) => { if (alive) setMails(m); });
    return () => { alive = false; };
  // 안내의 선물을 막 보냈으면 그 우편이 목록에 있게 (2026-12-17)
  // 하루 첫 승리의 아이템도 — 정산이 날을 적으면 그 우편이 와 있다 (2026-12-18)
  }, [signedIn, refreshKey, profile?.dailyWinDay, ...GUIDE_GIFT_KINDS.map((k) => profile?.guideGifts?.[k]?.mail)]);
  /** 이벤트 창 (2026-12-26) — 새 장이 서면 붉은 점, 열면 이 기기에서 본 것으로 적는다. 쉼 동안에도 예고가 있어 단추는 늘 선다 */
  const [eventOpen, setEventOpen] = useState(false);
  const [eventSeen, setEventSeen] = useState(seenEvents);
  const now = Date.now();
  const cards = signedIn ? eventCards(now) : [];
  const eventFresh = cards.filter((c) => !eventSeen.includes(eventCardKey(c))).length;
  const openEvents = (): void => { setEventOpen(true); markEventsSeen(cards); setEventSeen(cards.map(eventCardKey)); };
  // 단추가 사라지는 화면으로 옮기면 떠 있던 팝업도 접는다
  useEffect(() => { if (!on) { setMailOpen(false); setReplayOpen(false); setEventOpen(false); } }, [on]);
  const unread = mails?.filter((m) => !m.read).length ?? 0;

  /**
   * 방어 기록 (2026-12-17 기획자) — 수성군을 세운 뒤부터 우편함 왼쪽에 방패 단추가 선다(비웠어도 기록이 있으면 남는다).
   * 목록은 메인으로 돌아올 때와 열 때 읽고, 안 본 판이 있으면 붉은 점. 열면 서버에 「다 봤다」를 적는다 — 이번에 연 동안은 줄의 점이 남는다
   */
  const [defense, setDefense] = useState<DefenseBook | 'failed' | null>(null);
  const [defenseOpen, setDefenseOpen] = useState(false);
  const [defensePage, setDefensePage] = useState(0);
  const [defenseRead, setDefenseRead] = useState(false);
  /** 다시 보기로 넘어갔다 — 돌아오면 보던 쪽 그대로 팝업을 다시 편다 */
  const [defenseBack, setDefenseBack] = useState(false);
  const garrisoned = profile !== null && garrisonOf(profile) !== null;
  useEffect(() => {
    if (!signedIn) { setDefense(null); setDefenseOpen(false); return; }
    if (!garrisoned || refreshKey !== 'main') return;
    let alive = true;
    void fetchDefense().then((d) => { if (alive && d) { setDefense(d); setDefenseRead(false); } });
    return () => { alive = false; };
  }, [signedIn, garrisoned, refreshKey]);
  const toolsOn = on && defenseOn;
  useEffect(() => {
    if (!toolsOn) setDefenseOpen(false);
    else if (defenseBack) { setDefenseBack(false); setDefenseOpen(true); }
  }, [toolsOn]);
  const openDefense = (): void => {
    // 내관이 다 말하기 전에 눌렀다 — 이끌던 곳에 온 것이니 들은 것으로 적고 팝업의 안내로 잇는다
    if (profile && defenseUnseen > 0 && guidesEnabled()) {
      const next = markGuideSeen(profile, 'main.defense');
      if (next !== profile) onChange(next);
    }
    setDefensePage(0);
    setDefenseOpen(true);
    void fetchDefense().then((d) => {
      setDefense((cur) => d ?? cur ?? 'failed');
      if (d) { setDefenseRead(true); void markDefenseSeen(); }
    });
  };
  const book = defense === 'failed' ? null : defense;
  const fresh = defenseRead ? [] : book?.rows.filter((r) => !r.seen) ?? [];
  const defenseUnseen = fresh.length;
  const news: DefenseNews = { ...tallyUnseen(fresh), open: defenseOpen };

  const tools = on && profile ? (
    <>
      {cards.length > 0 && (
        <button className="head-tool" data-action="event" data-unread={eventFresh} aria-label={t('event.title')} title={t('event.title')} onClick={openEvents}>
          <img src="season/ui/event-icon.png" alt="" />
          {eventFresh > 0 && <span className="head-dot" aria-hidden="true" />}
        </button>
      )}
      {defenseOn && (garrisoned || (book?.summary.total ?? 0) > 0) && (
        <button className="head-tool" data-action="defense" data-unread={defenseUnseen} aria-label={t('defense.title')} title={t('defense.title')} onClick={openDefense}>
          <img src="icons/defense-log.png" alt="" />
          {defenseUnseen > 0 && <span className="head-dot" aria-hidden="true" />}
        </button>
      )}
      <button className="head-tool" data-action="mail" data-unread={unread} aria-label={t('mail.open')} onClick={() => setMailOpen(true)}>
        <img src="icons/mail.png" alt="" />
        {unread > 0 && <span className="head-dot" aria-hidden="true" />}
      </button>
      {/* 사용 안내 — 안내 내관이 한 지난 설명을 골라 다시 듣는다 (2026-10-22, pptx 114쪽) */}
      <button className="head-tool" data-action="info" aria-label={t('info.open')} title={t('info.open')}
        onClick={() => setReplayOpen(true)}>
        <img src="icons/info.png" alt="" />
      </button>
    </>
  ) : null;

  return (
    <HeadToolsContext.Provider value={tools}>
      <DefenseNewsContext.Provider value={news}>{children}</DefenseNewsContext.Provider>
      {profile && defenseOpen && <DefenseGuide profile={profile} onChange={onChange} rows={book?.rows ?? []} />}
      {profile && replayOpen && (
        <GuideReplay
          // 3단 분류(2026-10-23 기획자) — 메인 화면 · 건물 → (메인만) 여덟 갈래 → 안내. 들은 것만, 대본 차례로
          shelves={guideShelves(profile)}
          initial={chapter}
          titleOf={guideTitle}
          onPick={(id) => { setReplayOpen(false); setReplayId(id); }}
          onClose={() => setReplayOpen(false)}
        />
      )}
      {profile && defenseOpen && (
        <DefenseModal
          book={defense} level={profile.cityLevel} page={defensePage} onPage={setDefensePage}
          onReplay={(data, row) => { setDefenseBack(true); setDefenseOpen(false); onReplay(data, { P1: row.attackerCity, P2: row.defenderSquad }); }}
          onClose={() => setDefenseOpen(false)}
        />
      )}
      {profile && eventOpen && cards.length > 0 && (
        <EventModal cards={cards} nowMs={now} onPass={() => { setEventOpen(false); onPass(); }} onClose={() => setEventOpen(false)} />
      )}
      {profile && mailOpen && (
        <MailModal
          profile={profile}
          mails={mails}
          onMail={(mail) => setMails((cur) => cur?.map((m) => (m.id === mail.id ? mail : m)) ?? cur)}
          onProfile={onChange}
          onClose={() => setMailOpen(false)}
        />
      )}
      {profile && replayId && (
        <Steward
          key={`${replayId}-replay`}
          id={replayId}
          tier={guideTierOf(profile)}
          honor={guideTierOf(profile)}
          lines={guideLines(replayId, profile, { replay: true })}
          delayMs={150}
          onRead={() => { /* 다시 듣기는 「들었다」를 다시 적지 않는다 */ }}
          onDone={() => setReplayId(null)}
        />
      )}
    </HeadToolsContext.Provider>
  );
}
