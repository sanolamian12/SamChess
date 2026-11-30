/**
 * 매칭 — 다섯 상태 (pptx 45쪽 · F, 2026-08-18 · H2b, 2026-08-20)
 *
 * ```
 * 대전 상대를 찾고 있습니다..   [뒤로 가기]        ← 대기열 탐색 (최대 30초)
 * 대전 상대를 생성중입니다..    [뒤로 가기]        ← 못 찾아 AI로 넘어갔다
 * 찾았습니다!  부대명|멤버|전투력                  ← 상대가 정해졌다(아직 방은 안 열렸다)
 *                       [전투준비]  [다시 찾기 (군량 1소모)]
 * 상대의 확인을 기다리는 중..   [뒤로 가기]        ← 나는 확인했다, 상대를 기다린다
 * 상대가 거절했습니다..                            ← 잠깐 보이고 다시 찾는 중으로
 * ```
 *
 * ────────────────────────────────────────────────────────────────
 * 찾는 동안 바닥에 [AI 대전하기 (5)] — 5초 뒤에 켜진다 (2026-10-07 기획자 지정)
 * ────────────────────────────────────────────────────────────────
 *
 * 출정하기의 [대전상대 찾기][뒤로 가기]와 같은 구성으로 [AI 대전하기][뒤로 가기]. AI 상대는 화면에 들어오자마자
 * **미리 만들어 둔다**(`aiOpponent`) — 30초를 다 기다려 넘어가는 갈래(`onTimeout`)도 같은 상대를 쓴다.
 * 누르면 대기열에서 나가고 **30초 뒤와 같은 화면**(「찾았습니다!」 + AI 부대 + [전투준비])에 선다.
 * 온라인 상대가 먼저 잡히면 단추는 사라진다(찾는 중 · 거절당함일 때만 보인다).
 *
 * ────────────────────────────────────────────────────────────────
 * 참가비는 **방이 열린 순간에** 나간다 ★ (§5-60 · GDD §6.1)
 * ────────────────────────────────────────────────────────────────
 *
 * [전투준비]를 누른 시점이 아니다 — 둘 다 확인해야 방이 열리므로, 내가 눌러도
 * 상대가 아직이거나 그때 거절할 수 있다. **`onReady`(전투 화면으로 실제로 넘어가는
 * 콜백)가 온 순간에만** 참가비를 낸다. AI는 확인할 상대가 없어 누르는 즉시 낸다.
 *
 * ────────────────────────────────────────────────────────────────
 * 「다시 찾기」는 **온라인일 때만** 뜬다
 * ────────────────────────────────────────────────────────────────
 *
 * AI는 상대를 「생성」하는 것이라 거절당하는 상대가 없다(§5-15). `opponent.kind`가
 * 지금 어느 쪽인지 말해 준다. 거절이 반복되면 군량이 참가비에 닿고, 그때부터
 * **단추가 사라진다**(`canDeclineMatch`).
 *
 * ────────────────────────────────────────────────────────────────
 * 검색은 **한 번만 연다** — 재대기는 서버가 한다
 * ────────────────────────────────────────────────────────────────
 *
 * 대기열 접속(`searchOnline`)은 마운트에서 한 번 열고 언마운트에서 닫는다.
 * 거절·상대의 거절·상대의 이탈은 전부 **대기열 안에서 requeue**되고
 * (`packages/server/src/queue-logic.ts`), 클라는 새 `matched`가 올 때까지 콜백만
 * 받는다 — 예전처럼 라운드를 세어 매번 새 접속을 여는 것이 아니다.
 */

import { useEffect, useRef, useState } from 'react';
import {
  MATCH_DECLINE_GRAIN, rosterPower, canDeclineMatch, declineMatch, grainCost,
  opponentMembers, spendGrain, squadDeployment, toRosterEntries, winChance,
} from '@samchess/meta';
import type { AiBattleState, MatchOpponent, PlayerProfile, Squad } from '@samchess/meta';
import type { BattleMode } from '@samchess/rules';
import { Say } from './Steward.tsx';
import { aiReadyMs, fallbackAiOpponent, searchMs, searchOnline } from '../meta/matchmaking.ts';
import type { OnlineSearch } from '../meta/matchmaking.ts';
import { currentSession } from '../meta/auth.ts';
import type { BattleTransport } from '../battle/transport.ts';
import { matchAiOnServer, startAiOnServer } from '../meta/aiBattle.ts';
import { playSfx } from '../audio/sfx.ts';
import { placeBackdrop } from './backdrop.ts';
import { GrainCost } from './GrainCost.tsx';
import { QuoteScroll } from './QuoteScroll.tsx';
import { stripBackArrow } from './RankingCommon.tsx';
import { ScreenChrome } from './ScreenChrome.tsx';
import { t } from '../i18n/index.ts';
import { useLang } from '../i18n/useLang.ts';
import { pickOfficerNameById } from '../i18n/story.ts';
import { GameIcon } from './GameIcon.tsx';
import { reasonText } from '../i18n/reason.ts';

/** AI를 만드는 데 걸리는 것처럼 보여 주는 시간. 45쪽의 「생성중입니다..」가 지나가야 한다 */
const CREATE_MS = 700;

/** 「상대가 거절했습니다」가 화면에 머무는 시간 — 지나면 다시 찾는 중으로 */
const DECLINED_NOTICE_MS = 1_800;

type Phase = 'searching' | 'creating' | 'found' | 'waitingReady' | 'declined';

export function MatchScreen({ profile, mode, squad, seed, onBack, onChange, onReady }: {
  profile: PlayerProfile;
  mode: BattleMode;
  squad: Squad;
  seed: number;
  onBack: () => void;
  /** 거절로 군량이 줄면 곧바로 저장한다 — 나갔다 오면 되돌아오는 값이 아니다 */
  onChange: (next: PlayerProfile) => void;
  /**
   * 방이 **열렸다** — 여기서 참가비를 낸다(§5-60). **온라인이면 판정 주체까지
   * 함께 넘긴다** — 사람을 찾았다는 것은 이미 방에 붙었다는 뜻이다.
   */
  /**
   * 판에 들어간다. `ai`는 **서버가 굳혀 둔 AI 대전**(2026-10-15) — 있으면 전투 화면이 그 시드 · 명단으로 판을 만들고
   * 끊기면 그 자리에서 이어 둔다. `null`이면 온라인이거나, 서버에 못 닿아 예전처럼 로컬로만 도는 AI 대전이다.
   */
  onReady: (spent: PlayerProfile, opponent: MatchOpponent, online: BattleTransport | null, ai: AiBattleState | null) => void;
}): React.JSX.Element {
  useLang();
  const [phase, setPhase] = useState<Phase>('searching');
  const [opponent, setOpponent] = useState<MatchOpponent | null>(null);
  const [left, setLeft] = useState(searchMs());
  /** [AI 대전하기]가 켜지기까지 남은 ms — 0이면 켜진다 */
  const [aiLeft, setAiLeft] = useState(aiReadyMs());
  /**
   * 미리 만들어 둔 AI 상대 — [AI 대전하기]와 30초 뒤의 대체(`onTimeout`)가 같은 것을 쓴다.
   * **서버가 만든 것**(`server`)이면 [전투준비]가 서버에 시작을 굳힌다. 못 닿아 로컬로 만든 것이면 예전처럼 로컬로만 돈다.
   */
  const aiOpponent = useRef<{ opponent: MatchOpponent; server: boolean } | null>(null);
  /** 그 상대가 정해지는 약속 — 서버 왕복 전에 [AI 대전하기]를 눌러도 **조용히 버리지 않고** 기다린다 */
  const aiPrepared = useRef<Promise<{ opponent: MatchOpponent; server: boolean }> | null>(null);
  /** [전투준비]를 눌러 서버의 시작을 기다리는 중 — 두 번 눌러 참가비를 두 번 내지 않게 */
  const [starting, setStarting] = useState(false);
  /** 대기열 접속 하나 — 마운트에서 열고 언마운트에서 닫는다 */
  const search = useRef<OnlineSearch | null>(null);
  /** 한 번이라도 상대를 찾았는가 — 그 뒤로는 검색 카운트다운을 안 보여 준다 */
  const everFound = useRef(false);
  /**
   * [전투준비]로 방이 열려 **전투 화면에 넘겼는가.**
   *
   * 안 세면 이 화면이 사라질 때 정리 코드가 **방금 넘긴 방을 닫는다** — 전투가
   * 시작되자마자 상대에게 「사라진 사람」이 된다.
   */
  const handed = useRef(false);

  // 내 전투력이 상대를 고르는 눈금이다 (§5-32 · GDD §7.1)
  const myEntries = toRosterEntries(profile, squad.picks);
  const myPower = rosterPower(myEntries);

  useEffect(() => {
    let alive = true;
    let declinedTimer: ReturnType<typeof setTimeout> | null = null;

    setPhase('searching');
    setOpponent(null);
    setLeft(searchMs());
    setAiLeft(aiReadyMs());
    const started = Date.now();
    everFound.current = false;
    const tick = setInterval(() => {
      const spent = Date.now() - started;
      setAiLeft(Math.max(0, aiReadyMs() - spent));
      if (everFound.current) return;   // 한 번 찾은 뒤에는 카운트다운이 없다(파일 머리 참조)
      setLeft(Math.max(0, searchMs() - spent));
    }, 200);

    const exclude = myEntries.map((e) => e.officer);
    /*
     * **온라인 판에 실리는 명단은 「검색을 시작한 시각」으로 만든다** (2026-10-14 기획자 확정).
     * 위의 `myEntries`는 전투력을 재는 것이라 시각이 없다(부상 · 컬렉션을 안 본다 — `toRosterEntries` 머리말).
     * 예전에는 그것을 그대로 보내서 **온라인 판에만 부상 · 태학 개량이 안 실렸다** — AI 대전은
     * `BattleScreen`이 판 시작 시각으로 따로 만든다. 컬렉션 효과를 붙이며 같은 길로 맞췄다.
     */
    const battleEntries = toRosterEntries(profile, squad.picks, started);
    const opts = {
      mode, myPower, seed, exclude, entries: battleEntries,
      // 남에게 보이는 부대 이름은 도시 이름(아이디가 곧 부대명), 정산이 부대 전적을 셀 칸은 칸 id (2026-11-14)
      squadName: profile.cityName, squadId: squad.id,
      // 저장된 배치를 **서버가 깐다** — 어느 진영이 될지도 서버가 정하므로
      // 남군 것을 실어 보낸다. 두 군데서 깔면 한쪽이 언젠가 안 깐다(§5-45·74)
      deploy: squadDeployment(profile, squad, 'P1'),
    };
    // AI 상대는 첫 화면이 그려진 뒤 곧바로 만들어 둔다 — **서버에** 찾게 한다(시드는 서버가 뽑는다, 2026-10-15).
    // 못 닿으면 예전처럼 로컬로 만든다 — 그 판은 끊기면 이어 둘 수 없다
    // **약속 하나로 든다** — 30초 대체(`onTimeout`, 스모크의 빠른 길은 0.4초)가 서버 응답보다 먼저 오면 그것을 기다린다.
    // 로컬 상대를 먼저 띄웠다가 서버 것이 덮으면 화면의 상대와 실제로 싸우는 상대가 갈린다
    aiOpponent.current = null;
    const prepared = new Promise<void>((r) => setTimeout(r, 0))
      .then(() => matchAiOnServer(mode, squad.picks, squad.id))
      .then((found) => (found
        ? { opponent: found.opponent, server: true }
        : { opponent: fallbackAiOpponent(opts), server: false }));
    aiPrepared.current = prepared;
    void prepared.then((ticket) => { if (alive) aiOpponent.current = ticket; });

    search.current = searchOnline(opts, {
      onFound: (found) => {
        if (!alive) return;
        everFound.current = true;
        // **온라인 매칭이 실제로 성사됐을 때만** — 아래 AI 대체 생성은 알림이 아니다
        playSfx('ring');
        setOpponent(found);
        setPhase('found');
      },
      onDeclinedByOpponent: () => {
        if (!alive) return;
        setOpponent(null);
        setPhase('declined');
        declinedTimer = setTimeout(() => { if (alive) setPhase('searching'); }, DECLINED_NOTICE_MS);
      },
      onReady: (found, transport) => {
        if (!alive) { transport.close(); return; }
        handed.current = true;
        onReady(spendGrain(profile, squad.picks.length), found, transport, null);
      },
      onTimeout: () => {
        if (!alive) return;
        setPhase('creating');
        setTimeout(() => {
          if (!alive) return;
          void prepared.then((ticket) => {
            if (!alive) return;
            aiOpponent.current = ticket;
            setOpponent(ticket.opponent);
            setPhase('found');
          });
        }, CREATE_MS);
      },
    });

    // **떠날 때는 대기열/방에서도 나간다** — [전투준비]로 넘긴 방은 건드리지 않는다
    return () => {
      alive = false;
      clearInterval(tick);
      if (declinedTimer) clearTimeout(declinedTimer);
      if (!handed.current) search.current?.close();
      search.current = null;
    };
    // 마운트에서 한 번만 연다 — 재대기는 서버가 한다(파일 머리 참조)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const decline = canDeclineMatch(profile, squad.picks.length);
  /** 거절은 **온라인에만** 있다 — AI에게는 거절당할 상대가 없다 */
  const canRetry = opponent?.kind === 'online' && decline.ok;

  /** 기다리는 중인가 — 상대가 정해지기 전(찾는 중·생성 중·거절당함)과 상대 확인 대기 */
  const waiting = phase !== 'found' || !opponent;
  /** [AI 대전하기]가 보이는 단계 — 찾는 중 · 거절당하고 다시 찾는 중. 생성 중은 이미 AI로 가는 길이다 */
  const showAi = phase === 'searching' || phase === 'declined';
  const aiSec = Math.ceil(aiLeft / 1000);

  /** [AI 대전하기] — 대기열에서 나가고 30초 뒤와 같은 화면(「찾았습니다!」 + AI 부대)에 선다 */
  const takeAi = (): void => {
    const prepared = aiPrepared.current;
    if (!prepared) return;
    search.current?.close();
    everFound.current = true;
    // 서버가 아직 상대를 찾는 중이면 그 사이 「만드는 중」을 보여 준다(30초 대체와 같은 화면)
    if (!aiOpponent.current) setPhase('creating');
    void prepared.then((ai) => {
      aiOpponent.current = ai;
      setOpponent(ai.opponent);
      setPhase('found');
    });
  };

  return (
    <ScreenChrome
      backdrop={placeBackdrop('barracks', profile.cityLevel)}
      className="scr-match"
      account={currentSession()?.email ?? null}
    >
      {/* 기다리는 동안 배경이 어두워진다 — **고유기술 연출과 같은 어둠**이다
          (`#fx`의 `fx-darken` 키프레임을 그대로 부른다, style.css 「매칭」 절).
          그림 층(0)과 내용(2) 사이에 눕는다. 상대가 정해지면 걷힌다. */}
      <div className="mtc-veil" data-on={waiting ? '1' : '0'} aria-hidden="true" />

      <div
        className="place-bar"
        data-screen="match"
        data-state={phase}
        data-kind={opponent?.kind ?? ''}
        data-grain={profile.grain}
      >
        <button className="btn ghost sm" data-action="back" onClick={onBack}>
          {stripBackArrow(t('match.back'))}
        </button>
        {/* 제목은 **고정** — 출정하기에서 누른 단추의 이름 그대로다. 단계 글자
            (「찾고 있습니다..」·「찾았습니다!」)는 판 안으로 내려갔다(출정하기와 같은 결) */}
        <span className="place-nm">{t('sortie.seek')}</span>
      </div>

      <div className="place-body">
        {waiting ? (
          /* 기다리는 화면 (pptx 74쪽) — **위는 상태, 가운데는 격언 두루마리.**
             상태 판은 서버 왕복 가리개(`BusyVeil`)의 옻칠 판·금빛 원반을 그대로
             빌리되 **가로로 눕혔다** — 글자 왼쪽, 원반 오른쪽. 가운데 자리를
             두루마리에 내주려고 제목 바 바로 밑으로 올라갔다. */
          <>
            <section className="mtc-wait" role="status" aria-live="polite">
              <div className="mtc-wait-txt">
                <p className="mtc-msg" data-field="msg">{t(`match.${phase}`)}</p>
                {/* 남은 시간을 보여 준다 — 기다리는 화면에 진행 표시가 없으면 「멈췄나」가 된다.
                    한 번이라도 찾은 뒤로는 상한이 없다(파일 머리 참조) — 숫자를 안 보여 준다 */}
                {phase === 'searching' && !everFound.current && (
                  <p className="mtc-left" data-field="left"><GameIcon name="mk-inprogress" label={t('match.left', { s: Math.ceil(left / 1000) })} text /></p>
                )}
              </div>
              <span className="busy-spin" aria-hidden="true" />
            </section>
            {/* 격언 — 8초에 한 번 바뀐다. 기다리는 단계가 바뀌어도(찾는 중 → 거절당함 →
                다시 찾는 중) **같은 자리에 머물러** 펴는 연출을 되풀이하지 않는다 */}
            <QuoteScroll />
          </>
        ) : (
          <Opponent opponent={opponent} myPower={myPower} />
        )}

        {/* 명령 판 — 화면 바닥. 출정하기와 같은 자리·같은 목판 */}
        <section className="place-panel cmd-panel mtc-acts">
          {!waiting && (
            <>
              <button
                className="btn primary wide"
                data-action="ready"
                disabled={starting}
                onClick={() => {
                  if (opponent.kind === 'ai') {
                    if (starting) return;
                    handed.current = true;
                    if (!aiOpponent.current?.server) {
                      // 서버에 못 닿아 로컬로 만든 상대 — 예전처럼 로컬로만 돈다(참가비도 화면에서만 준다)
                      onReady(spendGrain(profile, squad.picks.length), opponent, null, null);
                      return;
                    }
                    // **서버가 시작을 굳힌다** — 참가비 · 휴대품 · 명단을 한 번에(예전 `/battle/fee`의 자리).
                    // 응답을 기다린다: 굳힌 판(시드 · 명단)으로 판을 만들어야 끊겼을 때 같은 판으로 돌아온다
                    setStarting(true);
                    void startAiOnServer().then((started) => {
                      if (started) onReady(started.profile, opponent, null, started.ai);
                      else onReady(spendGrain(profile, squad.picks.length), opponent, null, null);
                    });
                    return;
                  }
                  // 온라인 — 확인만 보낸다. 방은 **상대도 확인해야** 열린다(§5-60)
                  search.current?.confirmReady();
                  setPhase('waitingReady');
                }}
              >
                {/* 참가비는 **군량 그림** + 숫자(출정하기의 구성 칩과 같은 `GrainCost`) */}
                <span className="lbl"><GameIcon name="cmd-ready" label={t('match.readyLbl')} text /></span>
                <GrainCost n={grainCost(squad.picks.length)} />
              </button>
              {canRetry && (
                <button
                  className="btn wide"
                  data-action="decline"
                  onClick={() => {
                    onChange(declineMatch(profile, squad.picks.length));
                    search.current?.decline();
                    setOpponent(null);
                    setPhase('searching');
                  }}
                >
                  <span className="lbl"><GameIcon name="mk-replay" label={t('match.declineLbl')} text /></span>
                  <GrainCost n={MATCH_DECLINE_GRAIN} />
                </button>
              )}
              {/* 왜 [다시 찾기]가 없는지 말해 준다 — 없는 단추는 「고장인가」로 읽힌다 */}
              {/* 판 안의 줄 대신 무관이 말한다(2026-11-19 기획자) */}
              <Say text={opponent.kind === 'online' && !decline.ok ? reasonText(decline) : null} who="army" level={profile.cityLevel} name="noDecline" />
              {/* ⚠ AI 상대일 때의 「다시 찾을 수 없다 — 거절당할 상대가 없다」
                  (`match.aiNoDecline`)는 **2026-09-18에 뺐다**(기획자 지정). 온라인의
                  「왜 없나」(`noDecline`)는 군량 규칙이라 남기고, AI 쪽은 단추가 없는
                  것 자체로 충분하다는 판단이다. 문구는 `ko.json`에 남겨 둔다. */}
            </>
          )}
          {/* [AI 대전하기 (5)] — 5초 뒤에 켜진다. 옥색 목판(`btn-primary`) — 출정하기의 [대전상대 찾기] 자리 */}
          {showAi && (
            <button
              className="btn primary wide"
              data-action="aiNow"
              data-left={aiSec}
              disabled={aiSec > 0}
              onClick={takeAi}
            >
              <span className="lbl"><GameIcon name="opp-ai" label={aiSec > 0 ? t('match.aiIn', { s: aiSec }) : t('match.ai')} text /></span>
            </button>
          )}
          {/* AI 대전은 전적 · 이력 · 승점에 안 남는다(2026-10-28 기획자 확정) — 단추 바로 밑에 한 줄 */}
          <Say text={showAi || opponent?.kind === 'ai' ? t('match.aiNoRecord') : null} who="army" level={profile.cityLevel} name="aiNoRecord" />
          {/* [뒤로 가기] — 제목 바의 화살표와 같은 일. 출정하기·부대 목록 바닥 단추와
              같은 참나무 목판이다 */}
          <button className="btn wide" data-action="backBottom" onClick={onBack}>
            <span className="lbl">{stripBackArrow(t('match.back'))}</span>
          </button>
        </section>
      </div>
    </ScreenChrome>
  );
}

/**
 * 45쪽의 상대 표 — `부대명 | 멤버 | 전투력`.
 *
 * **AI에게는 부대 이름이 없다**(§4-7②) — 화면이 「AI 부대」라고 적을 뿐 이력의
 * `theirSquad`에는 `null`이 들어간다. 예상 승률은 `winChance()`가 낸다.
 */
function Opponent({ opponent, myPower }: {
  opponent: MatchOpponent; myPower: number;
}): React.JSX.Element {
  const rows = opponentMembers(opponent);
  const chance = winChance(myPower, opponent.power);
  return (
    <section className="place-panel mtc-foe" data-kind={opponent.kind} data-power={opponent.power}>
      {/* 「찾았습니다!」 — 제목 바에서 내려온 단계 글자. 출정하기의 판 안 첫 줄과 같은 자리 */}
      <p className="hint srt-guide" data-field="msg">{t('match.found')}</p>
      <div className="mtc-thead">
        <span>{t('squads.col.name')}</span>
        <span>{t('squads.col.members')}</span>
        <span>{t('squads.col.power')}</span>
      </div>
      <div className="mtc-row">
        <span className="mtc-nm" data-field="foeName">
          <GameIcon name={opponent.kind === 'ai' ? 'opp-ai' : 'opp-online'} label={opponent.squadName ?? t('match.aiSquad')} text />
        </span>
        <span className="mtc-who" data-field="foeMembers">
          {rows.map((r) => `${pickOfficerNameById(r.officer, r.name)} Lv${r.level}`).join(', ')}
        </span>
        <span className="mtc-pw" data-field="foePower">{opponent.power.toLocaleString()}</span>
      </div>
      {/* 내 전투력과 나란히 — 「인접한 전투력끼리 매칭」이 눈에 보여야 한다 (44쪽) */}
      <p className="hint" data-field="odds">
        {t('match.odds', {
          mine: myPower.toLocaleString(),
          theirs: opponent.power.toLocaleString(),
          pct: Math.round(chance * 100),
        })}
      </p>
    </section>
  );
}
