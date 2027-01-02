/**
 * **출정록** — 시즌 패스 (2026-12-26, 수익 모델 ⑥-2 · 화면은 2026-12-28 기획자 피드백으로 다시 짬. 규칙은 meta `pass.ts` · `passScore.ts`).
 *
 * ```
 * [현황판]  갈래 · 시대 · 남은 날 / 시즌 전체 점수 막대(칸마다 색이 이어 바뀐다) / 8/20 달성 · [점수 얻는 법]
 * [칸 판]   무료 | 칸 번호 · 점수 | 유료    ← 한 쪽에 네 칸, 꺾쇠로 다섯 쪽
 * [명령 판] [유료 칸 열기] — 산 뒤에는 [뒤로 가기]
 * ```
 *
 * 보상은 **앞에서부터 한 칸씩** 받는다(모두 받기는 없다) — 길마다 다음 한 칸만 열리고, 뒤 칸을 누르면 어느 칸부터인지, 자리가 없으면 무엇을 비울지 말한다. 유료 칸은 사기 전에는 잿빛, 산 뒤에는 제 색과 후광. 판정은 전부 규칙(`canClaimPass`)이 한다.
 * 패스는 금화로 산다. 금화가 모자라면 그 단추가 금빛 [금화 충전하기]가 되어 장터의 금화 꾸러미로 곧장 가고, 돌아오면 사는 창이 다시 선다.
 */
import { useEffect, useRef, useState } from 'react';
import { officerById } from '@samchess/data';
import {
  PASS_COLLECTION_POINTS, PASS_FINALE_SLOT, PASS_GOLD, PASS_POINTS, PASS_SLOTS, PASS_TRACKS, canBuyPassWithGold, canClaimPass, gameDay, guideCue, nextPassSlot, passAt, pendingGuide,
  passReached, passRewardOf, passSlotPoints, seasonAt,
} from '@samchess/meta';
import type { PassGot, PassTrack, PlayerProfile, Season } from '@samchess/meta';
import { currentSession } from '../meta/auth.ts';
import { buyPassOnServer, claimPassOnServer } from '../meta/pass.ts';
import type { PassResult } from '../meta/pass.ts';
import { isOffline, loadProfile, offlineSay } from '../meta/storage.ts';
import { currentLang, t } from '../i18n/index.ts';
import { errorText, reasonText } from '../i18n/reason.ts';
import { useLang } from '../i18n/useLang.ts';
import { BlinkGlow, officerBlink } from './BlinkGlow.tsx';
import { BusyVeil } from './BusyVeil.tsx';
import { Celebrate } from './Celebrate.tsx';
import { CmdPanel } from './CmdPanel.tsx';
import { GameIcon } from './GameIcon.tsx';
import { GradeBadge } from './GradeBadge.tsx';
import { PageArrow } from './PageArrow.tsx';
import { PlaceBar } from './PlaceBar.tsx';
import { ScreenChrome } from './ScreenChrome.tsx';
import { RewardArt, SeasonHeroes } from './SeasonArt.tsx';
import { Say } from './Steward.tsx';
import { ScreenGuide } from './useGuide.tsx';
import { GoldCost, Layer, LayerContext } from './market/parts.tsx';
import { useFitText } from './useFitText.ts';
import { daysUntil, eraName, rewardName, skinName } from './seasonText.ts';

const PER_PAGE = 4;
const PAGES = PASS_SLOTS / PER_PAGE;

/** 칸마다의 색 — 첫 칸 옥색에서 쪽빛 · 자주 · 붉은색을 지나 끝 칸 금빛까지. 막대와 칸 번호가 같은 색을 쓴다 */
const stepColor = (slot: number): string => `hsl(${160 + ((slot - 1) / (PASS_SLOTS - 1)) * 242} 62% 42%)`;
const BAR = `linear-gradient(90deg, ${Array.from({ length: PASS_SLOTS }, (_, i) => stepColor(i + 1)).join(', ')})`;

type CellState = 'claimed' | 'ready' | 'blocked' | 'wait' | 'needPass' | 'far';
function cellState(profile: PlayerProfile, slot: number, track: PassTrack, nowMs: number): CellState {
  const r = canClaimPass(profile, slot, track, nowMs);
  if (r.ok) return 'ready';
  switch (r.code) {
    case 'pass.claimed': return 'claimed';
    case 'pass.notBought': return 'needPass';
    case 'pass.notReached': return 'far';
    // 점수는 닿았는데 앞 칸을 안 받았다
    case 'pass.order': return 'wait';
    // 자리가 없다(보관함 · 궁궐) — 비우면 받는다. 누르면 까닭을 말한다
    default: return 'blocked';
  }
}

/** 지금 받을 수 있는 칸 — 메인 판의 붉은 점도 이것을 센다 */
export function readyPassCells(profile: PlayerProfile, nowMs: number): { slot: number; track: PassTrack }[] {
  if (!seasonAt(nowMs)) return [];
  const out: { slot: number; track: PassTrack }[] = [];
  for (let slot = 1; slot <= PASS_SLOTS; slot++) for (const track of PASS_TRACKS) if (canClaimPass(profile, slot, track, nowMs).ok) out.push({ slot, track });
  return out;
}

export function PassScreen({ profile, onChange, onBack, onCharge, buying: startBuying = false }: {
  profile: PlayerProfile;
  onChange: (next: PlayerProfile) => void;
  onBack: () => void;
  /** [금화 충전하기] — 장터의 금화 꾸러미로 */
  onCharge: () => void;
  /** 충전하고 돌아왔다 — 사는 창을 연 채로 */
  buying?: boolean;
}): React.JSX.Element {
  useLang();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = window.setInterval(() => setNow(Date.now()), 30_000); return () => window.clearInterval(id); }, []);
  const season = seasonAt(now);
  const pass = passAt(profile, now);
  const nameFit = useFitText<HTMLElement>(`${season?.id} ${currentLang()}`);
  const [layer, setLayer] = useState<HTMLElement | null>(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const [note, setNote] = useState<string | null>(null);
  /** 받은 칸, 또는 방금 유료 길을 열었다 */
  const [done, setDone] = useState<PassGot | 'opened' | null>(null);
  const [how, setHow] = useState(false);
  const [buying, setBuying] = useState(startBuying && pass?.boughtAt === undefined);
  const reached = season && pass ? passReached(season, pass.points) : 0;
  // 받을 것이 있는 첫 칸의 쪽부터. 자리가 없어 막힌 칸도 친다 — 그 칸이 뒤를 다 막고 있다
  const [page, setPage] = useState(() => Math.min(PAGES - 1, Math.floor((Math.min(reached + 1, ...(pass ? PASS_TRACKS : []).filter((k) => k === 'free' || pass!.boughtAt !== undefined).map((k) => nextPassSlot(pass!, k))) - 1) / PER_PAGE)));

  /** 서버 일 하나 — 겹쳐 누르지 않게. 못 닿으면 말하고 멈춘다 */
  const work = (fn: () => Promise<void>): void => {
    if (inFlight.current) return;
    inFlight.current = true;
    touched.current = true;
    setBusy(true);
    setNote(null);
    void fn().catch((e: unknown) => setNote(errorText(e))).finally(() => { inFlight.current = false; setBusy(false); });
  };
  const take = (r: PassResult | null): PassResult | null => { if (r) onChange(r.profile); else setNote(offlineSay()); return r; };

  const buy = (): void => { setBuying(false); work(async () => { if (take(await buyPassOnServer())) setDone('opened'); }); };

  // 앱을 켜 둔 채 자리를 비운 사이 막아 낸 판의 점수는 서버가 읽을 때 센다. 그 사이 무엇을 눌렀으면 늦은 답이라 버린다
  const touched = useRef(false);
  useEffect(() => {
    void loadProfile().then((p) => { if (p && !touched.current && !isOffline()) onChange(p); }).catch(() => {});
    return () => { touched.current = true; };
  }, []);

  // 화면을 연 채 시즌이 닫혔다 — 그릴 판이 없다
  useEffect(() => { if (!season) onBack(); }, [!season]);
  if (!season || !pass) return <></>;

  const bought = pass.boughtAt !== undefined;
  const goal = passSlotPoints(season, PASS_SLOTS);
  const rows = Array.from({ length: PER_PAGE }, (_, i) => page * PER_PAGE + i + 1);
  const canPay = canBuyPassWithGold(profile, now);
  const short = !canPay.ok && canPay.code === 'market.notEnoughGold';

  const tap = (slot: number, track: PassTrack): void => {
    switch (cellState(profile, slot, track, now)) {
      case 'ready': work(async () => { const r = take(await claimPassOnServer(slot, track)); if (r?.got[0]) setDone(r.got[0]); }); break;
      case 'needPass': setBuying(true); break;
      case 'blocked': case 'wait': {
        // 앞 칸이 자리가 없어 막혔으면 그 까닭을, 아니면 어느 칸부터인지를
        const first = canClaimPass(profile, nextPassSlot(pass, track), track, now), r = first.ok ? canClaimPass(profile, slot, track, now) : first;
        setNote(r.ok ? null : reasonText(r));
        break;
      }
      default: break;
    }
  };

  return (
    <ScreenChrome backdrop="season/ui/pass-bg.jpg" className="scr-place scr-market scr-pass" account={currentSession()?.email ?? null}>
      <i hidden ref={(el) => { const p = el?.parentElement ?? null; if (p && p !== layer) setLayer(p); }} />
      <LayerContext.Provider value={layer}>
        <PlaceBar title={t('pass.title')} data={{ 'data-screen': 'pass' }} />

        <section className="place-panel pas-status" data-field="status" data-points={pass.points} data-reached={reached} data-bought={bought ? '1' : '0'}>
          <div className="pas-head">
            <b className="pas-name" ref={nameFit}>{skinName(season)}</b>
            <span className="pas-era">{eraName(season)}</span>
            <span className="pas-left" data-field="left">{t('event.closesIn', { n: daysUntil(season.closeAt, now) })}</span>
          </div>
          <div className="pas-bar" role="img" aria-label={`${pass.points}/${goal}`}>
            {/* 색은 막대 전체에 깔고 지금 점수까지만 드러낸다 — 앞으로 갈수록 다음 단계의 색이 나온다 */}
            <i style={{ backgroundImage: BAR, clipPath: `inset(0 ${Math.max(0, 100 - (pass.points / goal) * 100)}% 0 0)` }} />
            <b>{pass.points.toLocaleString()} / {goal.toLocaleString()}</b>
          </div>
          <div className="pas-foot">
            <span>{t('pass.reached', { n: reached, max: PASS_SLOTS })}</span>
            <button type="button" className="pas-link" data-action="passHow" onClick={() => setHow(true)}>{t('pass.how')}</button>
          </div>
        </section>

        <div className="place-body mkt-body mkt-body-flow pas-body">
          <section className="place-panel pas-list" data-page={page} data-bought={bought ? '1' : '0'}>
            <PageArrow dir="prev" show disabled={page <= 0} onClick={() => setPage(page - 1)} />
            <div className="pas-thead">
              <span>{t('pass.free')}</span>
              <span />
              <span data-paid="">{!bought && <GameIcon name="mk-lock" label={t('pass.locked')} />}{t('pass.paid')}</span>
            </div>
            {rows.map((slot) => (
              <div key={slot} className="pas-row" data-slot={slot} data-reached={slot <= reached ? '1' : '0'} data-finale={slot === PASS_FINALE_SLOT ? '' : undefined}
                style={{ '--step': stepColor(slot) } as React.CSSProperties}>
                <Cell season={season} profile={profile} slot={slot} track="free" now={now} busy={busy} onTap={tap} />
                <span className="pas-no"><b>{slot}</b><i>{passSlotPoints(season, slot).toLocaleString()}</i></span>
                <Cell season={season} profile={profile} slot={slot} track="paid" now={now} busy={busy} onTap={tap} />
              </div>
            ))}
            <PageArrow dir="next" show disabled={page >= PAGES - 1} onClick={() => setPage(page + 1)} />
          </section>
          <CmdPanel className="mkt-cmds">
            {bought ? (
              <button className="btn wide" data-action="passBack" onClick={onBack}><span className="lbl">{t('market.backHome')}</span></button>
            ) : (
              <button className="btn primary wide" data-action="passBuy" disabled={busy} onClick={() => setBuying(true)}><span className="lbl">{t('pass.buy')}</span></button>
            )}
          </CmdPanel>
          <Say text={note} name="refused" repeat />
        </div>

        {how && <HowModal dayPoints={pass.day === gameDay(now) ? pass.dayPoints : 0} onClose={() => setHow(false)} />}
        {buying && (
          <Layer>
            <div className="modal-back" data-modal="passBuy" onClick={() => setBuying(false)}>
              <div className="modal mkt-confirm pas-buy" onClick={(e) => e.stopPropagation()}>
                <button type="button" className="pas-x" data-action="passBuyClose" onClick={() => setBuying(false)} aria-label={t('settings.close')}>
                  <img src="icons/confirm.png" alt="" />
                </button>
                <div className="pas-buy-art"><SeasonHeroes season={season} halo /></div>
                <p className="pas-buy-ttl">{t('pass.buyLead')}</p>
                {short ? (
                  <button className="btn wide pas-charge" data-action="passCharge" disabled={busy} onClick={onCharge}>
                    <GoldCost gold={PASS_GOLD} times /><span className="lbl">{t('pass.charge')}</span>
                  </button>
                ) : (
                  <button className="btn primary wide" data-action="passBuyGold" disabled={busy || !canPay.ok} onClick={buy}>
                    <GoldCost gold={PASS_GOLD} times /><span className="lbl">{t('pass.buyGold')}</span>
                  </button>
                )}
                <Say text={canPay.ok || short ? null : reasonText(canPay)} name="passBuyWhy" repeat />
              </div>
            </div>
          </Layer>
        )}
        {done && <Layer><PassCelebrate season={season} got={done} onClose={() => setDone(null)} /></Layer>}
      </LayerContext.Provider>
      {!buying && <ScreenGuide profile={profile} onChange={onChange} pending={pendingGuide(profile, 'pass')} cue={guideCue(profile, 'pass')} screenKey="pass" />}
      <BusyVeil busy={busy} scene="market" />
    </ScreenChrome>
  );
}

function Cell({ season, profile, slot, track, now, busy, onTap }: {
  season: Season; profile: PlayerProfile; slot: number; track: PassTrack; now: number; busy: boolean; onTap: (slot: number, track: PassTrack) => void;
}): React.JSX.Element {
  const reward = passRewardOf(season, slot, track);
  const state = cellState(profile, slot, track, now);
  const name = rewardName(season, reward);
  const grade = reward.kind === 'officer' ? officerById.get(reward.officer)!.grade : null;
  // S급 장수는 언제나 제 후광을 받고, 산 유료 칸은 모두 받는다 (2026-12-28 기획자)
  const halo = state !== 'claimed' && (grade === 'S' || (track === 'paid' && state !== 'needPass')) ? (grade ? officerBlink(grade) : 'gold') : null;
  return (
    <button type="button" className="pas-cell" data-track={track} data-state={state} data-kind={reward.kind} aria-label={name} disabled={busy} onClick={() => onTap(slot, track)}>
      <span className="pas-cell-art">
        {halo && <BlinkGlow tone={halo} className="pas-cell-halo" />}
        <RewardArt season={season} reward={reward} />
      </span>
      <span className="pas-cell-txt">
        <span className="pas-cell-nm">{grade && <GradeBadge grade={grade} />}{name}</span>
        {state === 'ready' && <span className="pas-take">{t('pass.claim')}</span>}
      </span>
      {state === 'claimed' && <img className="pas-stamp" src="market/deal-sold.png" alt={t('pass.claimed')} />}
    </button>
  );
}

/** 점수 얻는 법 — 농지전 · 공성전 · 야전의 참여 · 승리 점수와 덤 (2026-12-28 기획자, 옛 주간 과제 자리) */
function HowModal({ dayPoints, onClose }: { dayPoints: number; onClose: () => void }): React.JSX.Element {
  const P = PASS_POINTS;
  const tiers = Object.values(PASS_COLLECTION_POINTS);
  return (
    <Layer>
      <div className="modal-back" data-modal="passHow" onClick={onClose}>
        <div className="modal mkt-confirm pas-how" onClick={(e) => e.stopPropagation()}>
          <p className="modal-ttl">{t('pass.how')}</p>
          <table>
            <thead><tr><th /><th>{t('pass.how.play')}</th><th>{t('pass.how.win')}</th></tr></thead>
            <tbody>
              {([['farm', 'bld-farm'], ['siege', 'bld-palace'], ['field', 'bld-barracks']] as const).map(([k, icon]) => (
                <tr key={k} data-kind={k}>
                  <th><GameIcon name={icon} label="" /><span>{t(`pass.how.${k}`)}</span></th>
                  <td>+{P[k].play}</td><td>+{P[k].win}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <ul>
            <li data-kind="held"><span>{t('pass.how.held')}</span><b>+{P.held}</b></li>
            <li><span>{t('pass.how.first')}</span><b>+{P.firstWin}</b></li>
            <li><span>{t('pass.how.era', { n: P.eraOfficers })}</span><b>×{P.eraMult}</b></li>
            <li><span>{t('pass.how.collection')}</span><b>+{Math.min(...tiers)} ~ {Math.max(...tiers)}</b></li>
            <li><span>{t('pass.how.upgrade')}</span><b>+{P.upgrade}</b></li>
          </ul>
          <p className="pas-how-cap">{t('pass.how.cap', { max: P.dailyCap, n: dayPoints })}</p>
          <div className="mkt-confirm-acts"><button className="btn wide" data-action="howClose" onClick={onClose}>{t('market.backHome')}</button></div>
        </div>
      </div>
    </Layer>
  );
}

/** 받은 것의 축하 — 상자 위에 그 그림이 내려찍힌다. 장수 카드면 오른쪽 아래에 카드가 함께. 유료 길을 열었으면 「열렸습니다」 */
function PassCelebrate({ season, got, onClose }: { season: Season; got: PassGot | 'opened'; onClose: () => void }): React.JSX.Element {
  const one = got === 'opened' ? null : got;
  const finale = one?.slot === PASS_FINALE_SLOT && one.track === 'paid';
  return (
    <Celebrate modal="passDone" tier={finale || !one ? 'big' : 'small'} tone="gold" className="pas-cel"
      title={t(one ? 'pass.got' : 'pass.title')}
      art={<img className="cel-art-img" src="ui/cel-chest.png" alt="" />}
      badge={one && (
        <span className="pas-cel-one">
          <RewardArt season={season} reward={one.reward} />
          {one.reward.kind === 'officer' && <img className="pas-cel-card" src="market/market_card.png" alt="" />}
        </span>
      )}
      big={one ? rewardName(season, one.reward) : t('pass.opened')}
      bigField="passGot" onClose={onClose} />
  );
}
