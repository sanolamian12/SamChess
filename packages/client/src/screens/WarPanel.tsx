/**
 * 선전포고의 화면 (2026-10-28 GDD §8.8 단계 4 · 2026-12-08 기획자 개편 — 규칙은 `@samchess/meta`의 `war.ts`, 서버는 `server-api/src/war.ts`).
 *
 * ```
 * 건 쪽 (출정하기 · WarOutbox — 화면 전체)        받은 쪽 (WarInbox — App이 들고 있다)
 * ┌──────────────────────────┐                  A. 받는 순간 — 무관이 부른다(어느 화면에서든, 한 번)
 * │   정관정요 두루마리        │ ← 가운데보다 20% 위   「주공! 선전포고를 받았습니다. 병영으로 와주세요.」
 * │   (달리는 전령)            │                     메인에는 [선전포고 m:ss] 스티커 — 누르면 병영
 * │ ○○○ 의 응답을 기다리는 …  │                  B. 병영에 오면 선전포고 판(출정하기 상대 상세와 같은 꼴 — `FoeCard`)
 * │ 1:52                     │                     + 내 공격대 전투력 · 남은 시간(숫자만) · [응전](참가비) · [거절]
 * │ ┌ 바닥 명령 판 [취소] ┐   │                     도적떼가 출몰해 있으면 [응전]에서 한 번 더 묻는다
 * └──────────────────────────┘                  C. 응전하면 「곧 전투에 돌입합니다」(건 쪽 화면과 같은 판 — `WarStage`)
 *                                                D. 끝나면(거절 · 시간 초과 · 취소 · 상대가 안 옴) 판을 닫고 무관이 한 줄
 * ```
 *
 * 남은 시간은 서버가 낸 **남은 ms**를 받은 순간부터 화면 시계로 센다(절대시각을 싣지 않는다 — 전투 전선과 같은 규약).
 * 걸려 있는 동안 `WAR_POLL_MS`마다 묻는다. 수락되면 두 화면이 각자 같은 id로 대전 방에 붙는다(`connectWarBattle`) —
 * 그다음은 온라인 대전 그대로다(App의 `enterOnline`). **참가비는 방이 열릴 때 서버가 낸다.**
 * 건 쪽이 기다림을 떠나면 걸어 둔 선전포고는 취소된다 — 닫힌 화면에서 수락을 기다리는 사람이 없다.
 * 응전할 수 없는 사람(전투 중 · AI 대전이 남음 · 군량 부족 …)은 출정 목록에 안 뜨고 걸 수도 없다(`warAnswerGate`) — 그래서 받은 판에
 * 「응전할 수 없다」 꼴이 따로 없다. 도적떼가 출몰만 한 것은 막지 않는다 — 받은 사람이 고른다.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  WAR_POLL_MS, attackSquadOf, grainCost, squadGrainCost, isWarOpen, markGuideSeen, pendingGuide, rewardTier, warAttackView, winPoints,
} from '@samchess/meta';
import type { MatchOpponent, PlayerProfile, Squad, WarView } from '@samchess/meta';
import { Steward } from './Steward.tsx';
import { guideLines, guidesEnabled, guideTierOf } from './guideScript.ts';
import { useGuide } from './useGuide.tsx';
import { connectWarBattle } from '../battle/online.ts';
import type { OnlineTransport } from '../battle/online.ts';
import { currentSession } from '../meta/auth.ts';
import { cancelWar, fetchWar, replyWar } from '../meta/war.ts';
import { CmdPanel } from './CmdPanel.tsx';
import { FoeCard } from './FoeCard.tsx';
import { GameIcon } from './GameIcon.tsx';
import { GrainCost } from './GrainCost.tsx';
import { QuoteScroll } from './QuoteScroll.tsx';
import { formatCountdown } from './raidText.ts';
import { t } from '../i18n/index.ts';
import type { StringKey } from '../i18n/index.ts';
import { useLang } from '../i18n/useLang.ts';

/** 전투가 선다 — 붙은 판정 주체 · 상대(방이 낸 값) · 내 부대 */
export type WarBattle = (transport: OnlineTransport, opponent: MatchOpponent, squad: Squad) => void;

/** 끝난 까닭 */
export type WarEnd = 'declined' | 'expired' | 'cancelled' | 'noShow' | 'failed';

/** 선전포고 한 장을 들고 묻는다 — 열린 동안 `WAR_POLL_MS`마다. 남은 ms는 화면 시계로 센다 */
function useWar(initial: WarView): { war: WarView; set: (w: WarView) => void; deadline: number | null; leftMs: number | null } {
  const [war, setWar] = useState(initial);
  const [deadline, setDeadline] = useState(() => deadlineOf(initial));
  const [, tick] = useState(0);
  const set = (w: WarView): void => { setWar(w); setDeadline(deadlineOf(w)); };

  const polling = isWarOpen(war.status) && war.status !== 'accepted';
  useEffect(() => {
    if (!polling) return undefined;
    let live = true;
    const id = setInterval(() => {
      void fetchWar(war.id).then((r) => { if (live && r.ok) set(r.war); });
    }, WAR_POLL_MS);
    const clock = setInterval(() => tick((n) => n + 1), 250);
    return () => { live = false; clearInterval(id); clearInterval(clock); };
  }, [war.id, polling]);

  const leftMs = deadline === null ? null : Math.max(0, deadline - performance.now());
  return { war, set, deadline, leftMs };
}

const deadlineOf = (w: WarView): number | null => (w.remainingMs === null ? null : performance.now() + w.remainingMs);

/**
 * 수락된 선전포고의 방에 붙는다 — 한 번만(두 번 붙으면 같은 방에 같은 사람이 두 자리를 찾는다). **`started`에서도 붙는다** —
 * 먼저 붙은 쪽이 방을 만드는 순간 서버가 `started`로 옮기므로, 늦게 물은 쪽은 `accepted`를 못 보고 그것을 받는다(war_ux가 잡았다).
 */
function useJoin(war: WarView, squad: Squad | null, onBattle: WarBattle, onFail: (why: WarEnd) => void): void {
  const joined = useRef(false);
  useEffect(() => {
    if ((war.status !== 'accepted' && war.status !== 'started') || !squad || joined.current) return;
    joined.current = true;
    connectWarBattle(war.id, {
      playerId: currentSession()?.uid ?? '', entries: [], squadName: null, power: 0, deploy: null,
    }).then(
      ({ transport, opponent }) => onBattle(transport, opponent, squad),
      (e: unknown) => { console.warn('[war] 방에 못 붙었다', e); onFail(e instanceof Error && e.message === 'war.noShow' ? 'noShow' : 'failed'); },
    );
  }, [war.status]);
}

const endOf = (w: WarView): WarEnd | null =>
  w.status === 'declined' || w.status === 'expired' || w.status === 'cancelled' ? w.status : null;

const joining = (w: WarView): boolean => w.status === 'accepted' || w.status === 'started';

/**
 * 선전포고의 무대 — 화면 전체, 검은 바탕 (2026-12-08 기획자). 정관정요 두루마리는 **세로 가운데보다 20% 위**, 그 밑 ·
 * 바닥 명령 판 사이 가운데에 달리는 전령(로딩 그림 `war-run` — 깃발 든 전령의 질주 한 걸음이 돈다)과 글. 건 쪽의 기다림과 양쪽의 「곧 전투에 돌입합니다」가 이 판이다.
 * 황금용 원반(`busy-spin`)은 쓰지 않는다.
 */
function WarStage({ role, status, children, actions }: {
  role: 'attacker' | 'defender'; status: string;
  children: React.ReactNode;
  /** 바닥 명령 판의 단추 — 없으면 판을 안 그린다(자리는 남긴다 — 기다림 → 곧 전투로 넘어갈 때 글이 안 움직이게) */
  actions?: React.ReactNode;
}): React.JSX.Element {
  return (
    <div className="war-stage" data-modal="warStage" data-war-role={role} data-war-status={status} role="status" aria-live="polite">
      <div className="war-stage-top"><QuoteScroll /></div>
      <div className="war-stage-mid">
        <div className="war-run" data-field="warRun" aria-hidden="true" />
        {children}
      </div>
      <div className="war-stage-foot" data-empty={actions ? '0' : '1'}>
        <CmdPanel className="war-cmd">{actions ?? <span className="btn wide war-cmd-blank" aria-hidden="true" />}</CmdPanel>
      </div>
    </div>
  );
}

/** 「곧 전투에 돌입합니다」 — 양쪽 이름 · 전투력. 건 쪽이 왼쪽 */
function WarEnter({ war }: { war: WarView }): React.JSX.Element {
  const them = war.defenderSquad;
  return (
    <>
      <p className="war-stage-msg" data-field="warState" data-enter="1">{t('war.enter.title')}</p>
      <p className="war-enter-vs" data-field="warVs">
        <span className="war-enter-side" data-side="attacker">
          <b>{war.attacker.cityName}</b>
          <span className="war-enter-pw"><GameIcon name="stat-power-badge" label={t('barracks.force.power')} />{war.attackerSquad.power.toLocaleString()}</span>
        </span>
        <span className="war-enter-x">VS</span>
        <span className="war-enter-side" data-side="defender">
          <b>{war.defender.cityName}</b>
          {them && <span className="war-enter-pw"><GameIcon name="stat-power-badge" label={t('barracks.force.power')} />{them.power.toLocaleString()}</span>}
        </span>
      </p>
    </>
  );
}

/**
 * 건 쪽 — 출정하기에서 걸어 둔 선전포고를 지켜보는 화면 전체. 끝나면(거절 · 만료 · 취소 · 상대가 안 옴) `onEnd`로 까닭을 넘긴다
 * (무관이 말하는 것은 출정하기의 몫, 쿨다운은 서버가 센다).
 */
export function WarOutbox({ initial, squad, onBattle, onEnd }: {
  initial: WarView; squad: Squad; onBattle: WarBattle; onEnd: (why: WarEnd) => void;
}): React.JSX.Element {
  useLang();
  const { war, set, leftMs } = useWar(initial);
  const [busy, setBusy] = useState(false);
  const live = useRef(war);
  live.current = war;

  useEffect(() => { const why = endOf(war); if (why) onEnd(why); }, [war.status]);
  useJoin(war, squad, onBattle, onEnd);
  // 화면을 떠나면 걸어 둔 것을 거둔다 — 수락된 뒤라면 방이 사람을 기다리다 접힌다(참가비 없음)
  useEffect(() => () => {
    const w = live.current;
    if (isWarOpen(w.status) && w.status !== 'accepted') void cancelWar(w.id);
  }, []);

  const cancel = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    const r = await cancelWar(war.id);
    setBusy(false);
    if (r.ok) set(r.war);
    else { const again = await fetchWar(war.id); if (again.ok) set(again.war); }
  };

  const open = isWarOpen(war.status) && !joining(war);
  return (
    <WarStage
      role="attacker" status={war.status}
      actions={open ? (
        <button className="btn wide" data-action="warCancel" disabled={busy} onClick={() => { void cancel(); }}>
          <span className="lbl">{t('war.cancel')}</span>
        </button>
      ) : undefined}
    >
      <div className="war-box" data-war={war.id} data-war-role="attacker" data-war-status={war.status}>
        {joining(war) ? <WarEnter war={war} /> : (
          <>
            <p className="war-stage-msg" data-field="warState">{t('war.waitMsg', { city: war.defender.cityName })}</p>
            <p className="war-stage-left" data-field="warLeft">{war.status === 'delivered' ? formatCountdown(leftMs ?? 0) : ' '}</p>
          </>
        )}
      </div>
    </WarStage>
  );
}

/** 받은 쪽이 지금 어디 있나 — 병영(판을 띄운다) · 그 밖(무관이 부른다) · 전투 화면(아무것도 안 띄운다) */
export type WarInboxAt = 'barracks' | 'elsewhere' | 'battle';

/**
 * 받은 쪽 — App이 받은 선전포고가 있는 동안 들고 있다(어느 화면에서든). 병영에 오면 판(B), 그 밖에서는 무관이 한 번 부른다(A).
 * `onDeadline` — 응답 시간의 끝(화면 시계 `performance.now()` 기준). 메인의 스티커가 센다. 응답을 기다리는 동안이 아니면 `null`.
 * 다른 팝업(도적떼 · 완료)을 기다리지 않는다 — 응답 시간이 흐르는 쪽이 먼저다(2026-12-08 기획자).
 */
export function WarInbox({ initial, profile, onChange, at, onBattle, onClose, onDeadline }: {
  initial: WarView; profile: PlayerProfile; onChange: (next: PlayerProfile) => void; at: WarInboxAt;
  onBattle: WarBattle; onClose: () => void; onDeadline: (deadline: number | null) => void;
}): React.JSX.Element | null {
  useLang();
  const { war, set, deadline, leftMs } = useWar(initial);
  // 응전하면 서는 부대 = 공격대(성립할 때만). 응전한 뒤에는 서버에 적힌 부대
  const attack = attackSquadOf(profile);
  const mineView = warAttackView(profile);
  const [busy, setBusy] = useState(false);
  const [end, setEnd] = useState<WarEnd | null>(null);
  const [err, setErr] = useState<string | null>(null);
  /** 도적떼가 출몰해 있어 [응전]을 한 번 더 묻는 중 */
  const [askRaid, setAskRaid] = useState(false);
  /** 받은 순간의 부름을 이미 했다(이 선전포고에 한 번) — 병영에서 받았으면 부르지 않는다 */
  const [called, setCalled] = useState(at === 'barracks');
  /** 처음 받은 선전포고 — 무관이 두 장으로 풀어 말한다. 그다음부터는 한 줄 (2026-12-17 기획자) */
  const [firstCall] = useState(() => guidesEnabled() && pendingGuide(profile, 'warCall') !== null);
  const mine = profile.squads.find((s) => s.id === (war.defenderSquad?.squadId ?? attack?.id)) ?? null;

  useEffect(() => { const why = endOf(war); if (why) setEnd(why); }, [war.status]);
  useJoin(war, mine, onBattle, setEnd);

  const waiting = war.status === 'delivered' && !end;
  useEffect(() => { onDeadline(waiting ? deadline : null); }, [waiting, deadline]);
  useEffect(() => () => onDeadline(null), []);
  // 전투 화면에서 끝났다 — 말할 사람이 없으니 그냥 닫는다
  useEffect(() => { if (end && at === 'battle') onClose(); }, [end, at]);

  const reply = async (accept: boolean): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setErr(null);
    setAskRaid(false);
    const r = await replyWar(war.id, accept);
    setBusy(false);
    if (r.ok) { set(r.war); return; }
    if (r.code === 'war.stale') { const again = await fetchWar(war.id); if (again.ok) set(again.war); return; }
    // 곧 점검이면 수락을 막는다(2026-12-18 — 거절은 받는다)
    setErr(t(r.code === 'war.noGrain' ? 'war.err.noGrain' : r.code === 'maintenance.soon' ? 'reason.maintenance.soon' : 'war.err.reply'));
  };
  /** [응전] — 도적떼가 출몰해 있으면 한 번 더 묻는다(2026-12-08 기획자). 싸우는 중이면 애초에 선전포고가 안 온다 */
  const fight = (): void => {
    if (profile.raid?.status === 'pending') { setAskRaid(true); return; }
    void reply(true);
  };
  const tier = guideTierOf(profile);
  // 말풍선의 끝은 **고정된 함수**로 — `Steward`는 `onDone`이 바뀌면 닫는 타이머를 다시 건다. App은 자주 다시 그려서(도적떼 시계 등)
  // 매번 새 함수를 넘기면 끝 알림이 영영 안 닫혀 다음 선전포고까지 막았다
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const closeDone = useCallback(() => closeRef.current(), []);
  const callDone = useCallback(() => setCalled(true), []);
  const errDone = useCallback(() => setErr(null), []);

  // D. 끝 — 판을 닫고 무관이 한 줄(받는 쪽의 말). 다 말하면 닫는다
  if (end) {
    if (at === 'battle') return null;
    return (
      <Steward
        key={`end-${war.id}`} tier={tier} speaker="army" say="warEnd" sayCode={end}
        lines={[{ text: t(`war.in.end.${end}` as StringKey) }]} delayMs={200} onDone={closeDone}
      />
    );
  }

  // C. 응전했다 — 곧 전투(건 쪽과 같은 무대)
  if (joining(war)) return <WarStage role="defender" status={war.status}><WarEnter war={war} /></WarStage>;

  if (war.status !== 'delivered' || at === 'battle') return null;

  // A. 병영 밖 — 무관이 한 번 부른다
  if (at !== 'barracks') {
    if (called) return null;
    if (firstCall) {
      return (
        <Steward
          key={`first-${war.id}`} id="war.call" tier={tier} honor={guideTierOf(profile)} lines={guideLines('war.call', profile)} delayMs={300}
          onRead={() => onChange(markGuideSeen(profile, 'war.call'))} onDone={callDone}
        />
      );
    }
    return (
      <Steward
        key={`call-${war.id}`} tier={tier} speaker="army" say="warCall"
        lines={[{ text: t('war.in.call') }]} delayMs={300} onDone={callDone}
      />
    );
  }

  // B. 병영 — 선전포고 판
  const foe = war.attackerSquad;
  return (
    // 병영 판의 그림 · 단추 규칙(`.scr-place-barracks` 아래)을 그대로 받는다 — 이 판은 App에 떠서 병영 화면 밖이다
    <div className="modal-back scr-place-barracks" data-modal="warInbox" data-war={war.id} data-war-status={war.status}>
      <div className="srt-peek-wrap" onClick={(e) => e.stopPropagation()}>
        <FoeCard
          className="war-inbox"
          title={war.attacker.cityName} mark="goal-convert-badge" markLabel={war.attacker.cityName} ai={false}
          power={foe.power} entries={foe.entries} board="field" winKind="field"
          tier={mineView ? rewardTier({ mine: mineView.power, theirs: foe.power }) : 'strong'}
          points={mineView ? winPoints({ mine: mineView.power, theirs: foe.power }) : null}
          top={<p className="war-inbox-tag" data-field="warTitle">{t('war.sticker')}</p>}
        >
          <div className="war-inbox-foot">
            {mineView && (
              <span className="war-inbox-mine" data-field="warMine" data-power={mineView.power}>
                <GameIcon name="stat-power-badge" label={t('barracks.force.power')} />
                <span className="war-inbox-mine-k">{t('war.in.mine')}</span>
                <b>{mineView.power.toLocaleString()}</b>
              </span>
            )}
            <span className="war-inbox-left" data-field="warLeft">{formatCountdown(leftMs ?? 0)}</span>
          </div>
          <div className="mch-foe-acts">
            <button className="btn primary wide mch-foe-go" data-action="warFight" disabled={busy || !attack} onClick={fight}>
              <span className="lbl">{t('war.in.fight')}</span>
              <GrainCost n={attack ? squadGrainCost(profile, attack.picks.map((p) => p.officer)) : grainCost(foe.entries.length)} have={profile.grain} />
            </button>
            <button className="btn wide" data-action="warDecline" disabled={busy} onClick={() => { void reply(false); }}>
              <span className="lbl">{t('war.in.decline')}</span>
            </button>
          </div>
        </FoeCard>
      </div>
      {!askRaid && !err && <InboxGuide profile={profile} onChange={onChange} leftMs={leftMs} />}
      {err && (
        <Steward
          key={`err-${err}`} tier={tier} speaker="army" say="warError"
          lines={[{ text: err }]} delayMs={100} onDone={errDone}
        />
      )}
      {askRaid && (
        <div className="modal-back" data-modal="warRaidAsk" onClick={() => setAskRaid(false)}>
          <div className="modal frg-confirm" onClick={(e) => e.stopPropagation()}>
            <p className="frg-confirm-body" data-field="warRaidAsk">{t('war.in.raidAsk')}</p>
            <div className="frg-confirm-acts">
              <button className="btn primary wide" data-action="warRaidYes" disabled={busy} onClick={() => { void reply(true); }}>
                <span className="lbl">{t('war.in.raidYes')}</span>
              </button>
              <button className="btn wide" data-action="warRaidNo" onClick={() => setAskRaid(false)}>
                <span className="lbl">{t('war.in.raidNo')}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** 이만큼은 남아 있어야 판의 첫 안내를 시작한다 — 듣는 동안에도 시간이 흐른다. 모자라면 다음 선전포고 때 (2026-12-17 기획자) */
const INBOX_GUIDE_MIN_MS = 30_000;

/** 선전포고 판을 처음 열었다 — 견주어 보기 · [응전] · [거절] */
function InboxGuide({ profile, onChange, leftMs }: { profile: PlayerProfile; onChange: (next: PlayerProfile) => void; leftMs: number | null }): React.JSX.Element | null {
  const late = useRef<boolean | null>(null);
  if (late.current === null && leftMs !== null) late.current = leftMs < INBOX_GUIDE_MIN_MS;
  return useGuide(profile, onChange, late.current === false ? pendingGuide(profile, 'warInbox') : null, 'warInbox').node;
}

/**
 * 메인의 [선전포고 m:ss] 스티커 — 도적떼 · 대장간 단추와 같은 줄(맨 위). 누르면 병영으로.
 * 남은 시간은 `WarInbox`가 알려 준 끝(화면 시계)에서 스스로 센다.
 */
export function WarSticker({ deadline, onGo }: { deadline: number; onGo: () => void }): React.JSX.Element {
  useLang();
  const [, tick] = useState(0);
  useEffect(() => { const id = setInterval(() => tick((n) => n + 1), 250); return () => clearInterval(id); }, []);
  return (
    <button className="city-raid-btn city-war-btn" data-field="warSticker" data-action="warGo" onClick={onGo}>
      {/* 이름은 장소 이름 — 누르면 병영으로 데려간다 (2026-12-13 기획자 — 알림 넷이 병영 · 농지 · 태학 · 대장간) */}
      <span className="lbl">{t('place.barracks')}</span>
      <span className="sub" data-field="warStickerLeft">{formatCountdown(deadline - performance.now())}</span>
    </button>
  );
}
