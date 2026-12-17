/**
 * 도적단 퇴치 — 농지의 [도적단 퇴치]로 들어오는 화면 (2026-12-10 기획자).
 *
 * ```
 * [←] 도적단 퇴치
 * ┌ 대치 판 ──────────────────────────┐   ← 메인 알림의 그 판(`VsBoard`) — 아군 꼬마 · 쌍검 · 도적 꼬마, 바닥에 「아군 (전투력)」 한 줄
 * └──────────────────────────────────┘
 * ┌ 전투 방식 ─────────── 직접 전투 ┐   ← 제목 왼쪽 · 고른 방식 오른쪽
 * │《  설명 한 줄                   》│   ← 양옆 파란 겹 꺾쇠로 [직접 전투] ↔ [AI 자동전투]
 * │   승리 시 : …  /  항복 시 : …     │      (방식마다 보상 · 벌칙이 다르다)
 * │   (모래시계) m:ss 후 약탈          │
 * └──────────────────────────────────┘
 * ┌ 명령 ─ [ 전투 ] · [ 뒤로 가기 ] ─┐
 * ```
 *
 * - **보초병이 없으면** 어느 방식이든 [전투]가 「보초병이 없습니다. 항복하시겠습니까?」를 묻고, [항복]이면 서버에 항복을 시킨 뒤
 *   도적이 빈 농지로 걸어 들어오는 연출(`raidFight.ts`의 빈 판)을 튼다.
 * - **직접 전투**는 서버가 시드를 낸 뒤 판으로 간다(App의 `fightRaid` — 끊긴 판이면 재개).
 * - **AI 자동전투**는 보여 준 예측을 함께 보내 서버가 정산하고(`autoRaidOnServer`), 대치 판에서 미니 전투를 튼다.
 * - 연출이 시작되면 가운데 판이 흐려져 사라지고, 결말(「승리!」 / 「패배」 · 지킨 군량 / 빼앗긴 군량)이 그 자리에 뜬다 → [확인]이면 농지로.
 *
 * 결말은 이미 서버가 정산했다(`raid.status`) — 연출은 그 값을 보여 줄 뿐이고 판정은 한 줄도 안 한다.
 */

import { useEffect, useState } from 'react';
import { NPC_OFFICERS } from '@samchess/data';
import { firstRaidWaiting, guardsOf, guideGiftDue, guideSeen, pendingGuide, raidAutoForecast, raidLoot, raidRemainingMs, raidWinReward, raidWireOf } from '@samchess/meta';
import type { PlayerProfile } from '@samchess/meta';
import { currentSession } from '../meta/auth.ts';
import { t, tParts } from '../i18n/index.ts';
import type { StringKey } from '../i18n/index.ts';
import { useLang } from '../i18n/useLang.ts';
import { playSfx } from '../audio/sfx.ts';
import { PlaceBar } from './PlaceBar.tsx';
import { ScreenChrome } from './ScreenChrome.tsx';
import { CmdPanel } from './CmdPanel.tsx';
import { Say } from './Steward.tsx';
import { CityBonusMark } from './CityBonus.tsx';
import { buildingBackdrop } from './backdrop.ts';
import { formatCountdown } from './raidText.ts';
import { planRaidFight, timingOf } from './raidFight.ts';
import type { FightPlan } from './raidFight.ts';
import { CLASH_SFX, LootBig, VsBoard, usePreloadSheets } from './RaidAlert.tsx';
import { RewardLines } from './FoeCard.tsx';
import { GameIcon } from './GameIcon.tsx';
import { guidesEnabled } from './guideScript.ts';
import { useGuide } from './useGuide.tsx';
import { useGuideGift } from './useGuideGift.ts';

export type RaidMode = 'direct' | 'auto';
const MODES: readonly RaidMode[] = ['direct', 'auto'];
const MODE_NAME = { direct: 'raid.mode.direct', auto: 'raid.mode.auto' } as const satisfies Record<RaidMode, StringKey>;

/** 카운트다운이 초 단위라 1초마다 다시 그린다. 판정엔 안 쓴다 — 마감은 서버가 정한다 */
const REDRAW_MS = 1_000;

/**
 * 연출 하나 — 결말은 서버가 정산한 뒤에 만든다. 가운데 판은 누른 순간의 모습(방식 · 남은 시간 · 군량)으로 굳혀 둔 채 흐려진다 —
 * 정산된 계정으로 다시 그리면 남은 시간 말풍선이 사라져 판이 줄어든다
 */
type Run = { plan: FightPlan; won: boolean; mode: RaidMode; left: string | null; loss: number };

export function RaidPrepScreen({ profile, onChange, busy, error, onBack, onHome, onDirect, onAuto, onSurrender }: {
  profile: PlayerProfile;
  /** 안내를 들었다고 적는다 */
  onChange: (next: PlayerProfile) => void;
  /** 서버 요청이 가는 중 — 두 번 누르지 못하게 */
  busy: boolean;
  /** 서버 거절 · 실패 — 농부가 말한다 */
  error: string | null;
  /** [뒤로 가기] · 결말의 [확인] — 농지로 */
  onBack: () => void;
  /** 위 [도시로] — 도시(건물이 서 있는 바깥 보기)로. 농지로 가는 것은 [뒤로 가기]다 (2026-12-13 기획자) */
  onHome: () => void;
  /** 직접 전투 — 서버가 시드를 내고 판으로 간다(끊긴 판이면 재개). `wire`면 철조망 하나를 쓴다(2026-12-14) */
  onDirect: (opts: { wire: boolean }) => void;
  /** AI 자동전투 — 보여 준 예측을 보낸다. 정산되면 `true` */
  onAuto: (expectWin: boolean) => Promise<boolean>;
  /** 보초병 없이 항복 — 정산되면 `true` */
  onSurrender: () => Promise<boolean>;
}): React.JSX.Element {
  useLang();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), REDRAW_MS);
    return () => window.clearInterval(id);
  }, []);
  const [mode, setMode] = useState<RaidMode>('direct');
  /** 「보초병이 없습니다. 항복하시겠습니까?」 */
  const [ask, setAsk] = useState(false);
  const [run, setRun] = useState<Run | null>(null);
  /** 철조망을 칠지 (2026-12-14) — 직접 전투에서만, [지금 전투]를 누를 때 재고 하나를 쓴다 */
  // 철조망이 하나라도 있으면 처음부터 켜 둔다 — 없으면 `wireOn`이 거짓이고 칸은 꺼진다 (2026-12-14 기획자)
  const [wire, setWire] = useState(true);
  /** 철조망이 없는데 눌렀다 — 농부가 말한다 */
  const [wireWhy, setWireWhy] = useState<string | null>(null);

  const raid = profile.raid;
  const guards = guardsOf(profile);
  usePreloadSheets(raid ? [...guards.map((g) => g.officer), ...NPC_OFFICERS.slice(0, raid.bandits).map((b) => b.id)] : []);
  const pending = raid?.status === 'pending';
  // 끊긴 판은 직접 전투로만 — 이미 판이 서 있다
  const resuming = raid?.status === 'fighting';
  // 첫 도적떼는 AI 자동으로만 치르고 시간도 안 잰다 — 우선 이겨 본다 (2026-12-17 기획자)
  const first = firstRaidWaiting(raid);
  const shownMode: RaidMode = resuming ? 'direct' : first ? 'auto' : mode;
  const f = raid ? raidAutoForecast(profile) : null;
  const wireStock = raidWireOf(profile);
  const wireOn = wire && wireStock > 0;
  const toggleWire = (): void => {
    if (wireStock < 1) { setWireWhy(t('raid.wire.none')); return; }
    setWireWhy(null);
    setWire(!wire);
  };
  const loss = raid ? raidLoot(profile, raid, profile.grain, raid.bandits) : 0;

  const turn = (d: -1 | 1): void => {
    const i = MODES.indexOf(mode);
    setMode(MODES[(i + d + MODES.length) % MODES.length]!);
  };

  const left = pending && raid && !first ? formatCountdown(raidRemainingMs(profile, raid, now)) : null;
  const fight = (): void => {
    if (!raid || run) return;
    if (resuming) { onDirect({ wire: false }); return; }
    if (guards.length === 0) { setAsk(true); return; }
    if (shownMode === 'direct') { onDirect({ wire: wireOn }); return; }
    const forecast = f!;
    const frozen = { mode: shownMode, left, loss };
    void onAuto(forecast.win).then((ok) => {
      if (!ok) return;
      setRun({
        ...frozen, won: forecast.win,
        plan: planRaidFight({ win: forecast.win, mine: forecast.mine, theirs: forecast.theirs, allies: guards.length, foes: raid.bandits }, Math.random),
      });
    });
  };
  const surrender = (): void => {
    if (!raid) return;
    const frozen = { mode: shownMode, left, loss };
    const plan = planRaidFight({ win: false, mine: 0, theirs: f?.theirs ?? 0, allies: 0, foes: raid.bandits }, Math.random);
    void onSurrender().then((ok) => {
      setAsk(false);
      if (ok) setRun({ ...frozen, won: false, plan });
    });
  };
  // 첫 도적떼를 치르고 [확인] — 결말 판을 걷고 전투 방식 판을 [직접 전투]로 펴 놓은 채 도적단 이야기를 한다. 다 들으면 농지로 (2026-12-17 기획자)
  const [talk, setTalk] = useState(false);
  const guide = useGuide(profile, onChange, talk ? pendingGuide(profile, 'raidPrep', { fought: true }) : null, 'raidPrep-after');
  // 철조망 선물은 이야기를 듣는 동안 보내 둔다 — 농지를 나오면 문관이 바로 「우편으로 왔다」고 한다
  useGuideGift(profile, onChange, talk ? guideGiftDue(profile, Date.now())?.kind ?? null : null);
  const told = talk && !guide.active && guideSeen(profile, 'raid.after');
  useEffect(() => { if (told) onBack(); }, [told]);
  const ok = (): void => {
    if (guidesEnabled() && pendingGuide(profile, 'raidPrep', { fought: true })) setTalk(true);
    else onBack();
  };
  const ms = useFightClock(run);
  const tl = run ? timingOf(run.plan) : null;

  return (
    <ScreenChrome backdrop={buildingBackdrop('farm')} className="scr-place scr-building-farm scr-raid-prep" account={currentSession()?.email ?? null}>
      <PlaceBar title={t('farm.raidFight')} onHome={onHome} data={{ 'data-screen': 'raidPrep', 'data-run': run ? '1' : '0' }} />
      <div className="place-body rdp-body">
        {raid && (
          <>
            <div className="rdp-top" data-field="vs">
              <VsBoard profile={profile} fieldWhenNone
                power={f ? { mine: f.mine, theirs: f.theirs } : undefined}
                fight={run ? { plan: run.plan, t: ms } : undefined} />
            </div>
            <div className="rdp-stage" data-fight={run ? '1' : '0'}>
              <ModePanel profile={profile} mode={talk ? mode : run?.mode ?? shownMode} locked={!talk && (resuming || first || Boolean(run))} onTurn={turn}
                wire={resuming ? null : { on: wireOn, stock: wireStock, toggle: toggleWire }}
                loss={run?.loss ?? loss} win={run ? run.won : f?.win ?? false} left={run ? run.left : left} fading={Boolean(run) && !talk} />
              {run && tl && !talk && (
                <div className="rdp-result" data-field="result" data-win={run.won ? '1' : '0'}
                  data-shown={ms >= tl.verdictMs ? '1' : '0'} data-done={ms >= tl.doneMs ? '1' : '0'}>
                  {/* 결말 판 — 알림과 같은 목판. 큰 글씨 → 지킨 군량 / 빼앗긴 군량 → [확인](농지로) */}
                  <div className="modal frg-confirm raid-alert-box rdp-result-box">
                    <p className={`rdp-verdict ${run.won ? 'win' : 'lose'}`} data-field="fightVerdict">{t(run.won ? 'raid.auto.doneWon' : 'raid.auto.doneLost')}</p>
                    <div className="rdp-after">
                      {ms >= tl.afterMs && (run.won
                        ? <p className="raid-auto-note" data-field="note">{t('raid.auto.doneWonNote')}</p>
                        : <LootBig loot={raid.loot ?? run.loss} />)}
                    </div>
                    <div className="frg-confirm-acts raid-acts rdp-result-acts" data-shown={ms >= tl.doneMs ? '1' : '0'}>
                      <button className="btn wide raid-btn-fight" data-action="raidOk" disabled={ms < tl.doneMs} onClick={ok}>
                        <span className="lbl">{t('raid.ok')}</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </>
        )}
        <CmdPanel className="frm-cmd rdp-cmd" extra={<>
          <Say text={error} who="farm" level={profile.cityLevel} name="error" repeat />
          <Say text={wireWhy} who="farm" level={profile.cityLevel} name="wireNone" repeat />
        </>}>
          <button className="btn wide frm-alert-btn" data-action={resuming ? 'raidResume' : 'raidPrepFight'} data-mode={shownMode}
            disabled={busy || Boolean(run) || !(pending || resuming)} onClick={fight}>
            <span className="lbl">{t(resuming ? 'raid.resume' : 'raid.prep.fight')}</span>
          </button>
          <button className="btn wide" data-action="raidPrepBack" disabled={Boolean(run) && tl !== null && ms < tl.doneMs} onClick={onBack}>
            <span className="lbl">{t('tut.back')}</span>
          </button>
        </CmdPanel>
      </div>

      {ask && (
        <div className="modal-back raid-alert" data-modal="raidNoGuards" onClick={() => !busy && setAsk(false)}>
          <div className="modal frg-confirm raid-alert-box rdp-ask" onClick={(e) => e.stopPropagation()}>
            <p className="modal-ttl">{t('farm.raidFight')}</p>
            <p className="frg-confirm-body" data-field="askBody">{t('raid.noGuards.ask')}</p>
            <LootBig loot={loss} />
            <div className="frg-confirm-acts raid-acts">
              <button className="btn wide raid-btn-surrender" data-action="raidSurrender" disabled={busy} onClick={surrender}>
                <img className="raid-btn-ico" src="icons/raid-surrender.png" alt="" />
                <span className="lbl">{t('raid.surrender')}</span>
              </button>
              <button className="btn wide raid-btn-close" data-action="raidAskCancel" disabled={busy} onClick={() => setAsk(false)}>
                <span className="lbl">{t('raid.auto.cancel')}</span>
              </button>
            </div>
          </div>
        </div>
      )}
      {guide.node}
    </ScreenChrome>
  );
}

/**
 * 가운데 판 — 「전투 방식」(왼쪽) · 고른 방식(오른쪽), 양옆 파란 겹 꺾쇠로 방식을 돌린다(수성군 방침 종이와 같은 꺾쇠).
 * 두 방식의 몸을 한 칸에 겹쳐 깔아 판 높이는 늘 긴 쪽이다 — 방식을 바꿔도 판이 출렁이지 않는다.
 */
function ModePanel({ profile, mode, locked, onTurn, loss, win, left, fading, wire }: {
  profile: PlayerProfile; mode: RaidMode; locked: boolean; onTurn: (d: -1 | 1) => void;
  loss: number; win: boolean; left: string | null; fading?: boolean;
  /** 철조망 칸 (2026-12-14) — 직접 전투의 몸에만. 끊긴 판을 이어 둘 때는 없다(이미 판이 서 있다) */
  wire: { on: boolean; stock: number; toggle: () => void } | null;
}): React.JSX.Element {
  const raid = profile.raid!;
  // 패배 시 — 빼앗기는 군량(항복 · 도적이 다 남은 패배의 값). 약탈률 컬렉션이 깎았으면 인장이 곁에 선다
  const lossLines = (
    <ul>
      <li className="mch-rw" data-kind="loss" data-loss={loss}>
        <span className="mch-rw-part" data-kind="grain"><GameIcon name="res-grain" label={t('main.grain')} /><span className="mch-rw-n rdp-rw-loss">−{loss}</span></span>
        <CityBonusMark profile={profile} keys={['raidLoot']} atMs={raid.spawnedAt} />
      </li>
    </ul>
  );
  // 보상 — 출정하기 상대 판의 「승리 시 · 패배 시」 두루마리와 같은 꼴(2026-12-10 기획자). AI 자동은 이겨도 받는 것이 없다
  const rewards = (m: RaidMode): React.JSX.Element => (
    <div className="rdp-rw" data-field="reward">
      {(['win', 'lose'] as const).map((r) => (
        <div key={r} className="rdp-rw-sec" data-result={r}>
          <div className="rdp-rw-head">{t(r === 'win' ? 'sortie.foe.onWin' : 'sortie.foe.onLose')}</div>
          <div className="rdp-rw-paper">
            {r === 'lose' ? lossLines
              : m === 'direct' ? <RewardLines spec={raidWinReward()} />
              : <ul><li className="mch-rw rdp-rw-none" data-kind="none">{t('raid.rw.none')}</li></ul>}
          </div>
        </div>
      ))}
    </div>
  );
  const body = (m: RaidMode): React.JSX.Element => (
    <>
      {/* 직접 전투의 소개 줄(「유저가 전투를 지휘합니다」)은 걷었다 — 그 자리에 철조망 줄 (2026-12-14 기획자) */}
      {m === 'auto' && (
        <p className="rdp-note">
          {t('raid.mode.autoNote')}
          {' – '}<span className={`rdp-expect ${win ? 'is-win' : 'is-lose'}`} data-field="expect" data-win={win ? '1' : '0'}>{t(win ? 'raid.auto.win' : 'raid.auto.lose')}</span>
        </p>
      )}
      {/* [(철조망) 설치 (쓸 수 / 가진 수 보유) ····· □] — 누르면 켜고 끈다. 하나라도 있으면 처음부터 켜져 있고, 하나도 없으면 줄이 꺼진다. 나무 칸은 줄 오른쪽 끝.
          (2026-12-14 기획자) */}
      {m === 'direct' && wire && (
        <button type="button" className="rdp-wire" data-action="raidWire" data-on={wire.on ? '1' : '0'} data-stock={wire.stock}
          aria-pressed={wire.on} disabled={locked || wire.stock < 1} onClick={wire.toggle}>
          <img className="rdp-wire-art" src="market/wire.png" alt="" />
          <span className="rdp-wire-lbl">{t('raid.wire.install', { used: wire.on ? 1 : 0, n: wire.stock })}</span>
          <span className="lv-check rdp-wire-check" aria-hidden="true">
            {wire.on && <img className="lv-check-icon" src="icons/confirm.png" alt="" />}
          </span>
        </button>
      )}
      <h4 className="rdp-sub">{t('result.rewards')}</h4>
      {rewards(m)}
    </>
  );
  return (
    <section className={`place-panel rdp-mode${fading ? ' rdp-out' : ''}`} data-field="mode" data-mode={mode}>
      <h3 className="rdp-mode-head">
        <span className="rdp-mode-ttl">{t('raid.mode.title')}</span>
        {/* 두 이름을 한 칸에 겹쳐 깐다 — 이름이 접히는 언어에서도 방식을 바꿀 때 머리 높이가 안 바뀐다 */}
        <span className="rdp-mode-now" data-field="modeName" data-mode={mode}>
          {MODES.map((m) => <span key={m} data-on={m === mode ? '1' : '0'} aria-hidden={m !== mode}>{t(MODE_NAME[m])}</span>)}
        </span>
      </h3>
      <div className="rdp-mode-stack">
        {MODES.map((m) => (
          <div key={m} className="rdp-mode-body" data-m={m} data-on={m === mode ? '1' : '0'} aria-hidden={m !== mode}>{body(m)}</div>
        ))}
      </div>
      {left !== null && (
        <div className="raid-left rdp-left" data-field="left">
          {tParts<React.ReactNode>('raid.alert.loot', {
            time: (
              <span key="time" className="raid-left-clock">
                <img className="raid-left-icon" src="ui/cmd/endTurn.png" alt="" />
                <span className="raid-left-time">{left}</span>
              </span>
            ),
          }).map((p, i) => (typeof p === 'string' ? <span key={i} className="raid-left-txt">{p}</span> : p))}
        </div>
      )}
      {!locked && (
        <>
          <button type="button" className="rdp-side-arrow" data-dir="prev" data-action="raidModePrev" aria-label="◀" onClick={() => onTurn(-1)}>
            <img src="icons/policy/chevron-blue.png" alt="" draggable={false} />
          </button>
          <button type="button" className="rdp-side-arrow" data-dir="next" data-action="raidModeNext" aria-label="▶" onClick={() => onTurn(1)}>
            <img src="icons/policy/chevron-blue.png" alt="" draggable={false} />
          </button>
        </>
      )}
    </section>
  );
}

/**
 * 연출 시계 — 경과 시간(ms). 연출이 시작되면 돌고 끝에서 멈춘다. 소리도 여기서 낸다 —
 * 시작에 함성, 맞붙는 동안 칼 · 주먹 · 활 · 쇠사슬 · 쇠 소리를 섞고, 결말과 함께 징(옛 자동 전투 판과 같다)
 */
function useFightClock(run: Run | null): number {
  const [ms, setMs] = useState(0);
  useEffect(() => {
    if (!run) return;
    const tl = timingOf(run.plan);
    const t0 = performance.now();
    let raf = 0;
    const tick = (): void => {
      const now = performance.now() - t0;
      setMs(Math.min(now, tl.doneMs));
      if (now < tl.doneMs) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    playSfx('roar2');
    const timers: number[] = [];
    if (!run.plan.empty) {
      const end = tl.marchMs + tl.fightMs;
      for (let at = tl.marchMs; at < end; at += 200 + Math.random() * 260) {
        const id = CLASH_SFX[Math.floor(Math.random() * CLASH_SFX.length)]!;
        timers.push(window.setTimeout(() => playSfx(id, { volume: 0.6 }), at));
      }
    }
    timers.push(window.setTimeout(() => playSfx('duel_gong'), tl.verdictMs));
    return () => { cancelAnimationFrame(raf); timers.forEach((id) => window.clearTimeout(id)); };
  }, [run]);
  return ms;
}
