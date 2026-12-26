/**
 * **출정록** — 시즌 패스 (2026-12-26, 수익 모델 ⑥-2 · 결정 17 · 34 · 35, 규칙은 meta `pass.ts` · `passScore.ts`).
 *
 * ```
 * [현황판]  갈래 · 시대 · 남은 날 / 점수와 다음 칸까지의 막대 / [주간 과제]
 * [칸 판]   무료 | 칸 번호 · 점수 | 유료    ← 한 쪽에 다섯 칸(한 주 치), 꺾쇠로 네 쪽
 * [명령 판] [모두 받기 (n)] · [출정록 패스 열기]
 * ```
 *
 * 받을 수 있는 칸은 누르면 곧장 받고, 그 밖의 칸은 무엇인지 보여 준다. 판정은 전부 규칙(`canClaimPass`)이 한다 — 화면은 켜고 끌 뿐이다.
 * 달러로 사는 길은 장터와 같은 결제 길(`meta/pay.ts`)이고, 돌아오면 이 화면이 그 주문을 확정한다.
 */
import { useEffect, useRef, useState } from 'react';
import type { OfficerId } from '@samchess/rules';
import {
  PASS_FINALE_SLOT, PASS_GOLD, PASS_POINTS, PASS_SLOTS, PASS_TRACKS, PRODUCTS, canBuyPassWithGold, canClaimPass, canPickPassCard, passAt, passReached,
  passRewardOf, passSlotPoints, passTicketTargets, seasonAt,
} from '@samchess/meta';
import type { PassGot, PassTicket, PassTrack, PlayerProfile, Season } from '@samchess/meta';
import { currentSession } from '../meta/auth.ts';
import { buyPassOnServer, claimPassOnServer, pickPassCardOnServer } from '../meta/pass.ts';
import type { PassResult } from '../meta/pass.ts';
import { clearPayReturn, confirmOrder, createOrder, payConfig, rememberPayFor } from '../meta/pay.ts';
import type { PayReturn } from '../meta/pay.ts';
import { offlineSay } from '../meta/storage.ts';
import { t } from '../i18n/index.ts';
import { errorText, reasonText } from '../i18n/reason.ts';
import { useLang } from '../i18n/useLang.ts';
import { BusyVeil } from './BusyVeil.tsx';
import { Celebrate } from './Celebrate.tsx';
import { CmdPanel } from './CmdPanel.tsx';
import { GameIcon } from './GameIcon.tsx';
import { PageArrow } from './PageArrow.tsx';
import { PlaceBar } from './PlaceBar.tsx';
import { ScreenChrome } from './ScreenChrome.tsx';
import { RewardArt } from './SeasonArt.tsx';
import { Say } from './Steward.tsx';
import { placeBackdrop } from './backdrop.ts';
import { ConfirmModal, GoldCost, Layer, LayerContext } from './market/parts.tsx';
import { nameOf } from './market/OfferView.tsx';
import { Portrait } from './market/MercView.tsx';
import { daysUntil, eraName, rewardDesc, rewardName, skinName } from './seasonText.ts';

const PER_PAGE = 5;
const PAGES = PASS_SLOTS / PER_PAGE;
const PICK_PAGE = 6;
const PASS_PRODUCT = PRODUCTS.find((p) => p.kind === 'pass')!;
const DOLLARS = `US$${(PASS_PRODUCT.price.amount / 100).toFixed(2)}`;

type CellState = 'claimed' | 'ready' | 'blocked' | 'needPass' | 'far';
function cellState(profile: PlayerProfile, slot: number, track: PassTrack, nowMs: number): CellState {
  const r = canClaimPass(profile, slot, track, nowMs);
  if (r.ok) return 'ready';
  switch (r.code) {
    case 'pass.claimed': return 'claimed';
    case 'pass.notBought': return 'needPass';
    case 'pass.notReached': return 'far';
    // 자리가 없다(보관함 · 궁궐) — 비우면 받는다. 누르면 까닭을 말한다
    default: return 'blocked';
  }
}

/** 지금 받을 수 있는 칸 — 메인 인장의 붉은 점도 이것을 센다 */
export function readyPassCells(profile: PlayerProfile, nowMs: number): { slot: number; track: PassTrack }[] {
  if (!seasonAt(nowMs)) return [];
  const out: { slot: number; track: PassTrack }[] = [];
  for (let slot = 1; slot <= PASS_SLOTS; slot++) for (const track of PASS_TRACKS) if (canClaimPass(profile, slot, track, nowMs).ok) out.push({ slot, track });
  return out;
}

export function PassScreen({ profile, onChange, onBack, payReturn }: {
  profile: PlayerProfile;
  onChange: (next: PlayerProfile) => void;
  onBack: () => void;
  payReturn?: PayReturn | null;
}): React.JSX.Element {
  useLang();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = window.setInterval(() => setNow(Date.now()), 30_000); return () => window.clearInterval(id); }, []);
  const season = seasonAt(now);
  const pass = passAt(profile, now);
  const [layer, setLayer] = useState<HTMLElement | null>(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const [note, setNote] = useState<string | null>(null);
  const [got, setGot] = useState<PassGot[] | null>(null);
  const [peek, setPeek] = useState<{ slot: number; track: PassTrack } | null>(null);
  const [tasks, setTasks] = useState(false);
  const [buying, setBuying] = useState(false);
  const [picking, setPicking] = useState<PassTicket | null>(null);
  const reached = season && pass ? passReached(season, pass.points) : 0;
  const [page, setPage] = useState(() => Math.min(PAGES - 1, Math.floor(reached / PER_PAGE)));
  const [payOpen, setPayOpen] = useState(false);
  useEffect(() => { let on = true; void payConfig().then((c) => { if (on) setPayOpen(c.enabled); }); return () => { on = false; }; }, []);

  /** 서버 일 하나 — 겹쳐 누르지 않게. 못 닿으면 말하고 멈춘다 */
  const work = (fn: () => Promise<void>): void => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setNote(null);
    void fn().catch((e: unknown) => setNote(errorText(e))).finally(() => { inFlight.current = false; setBusy(false); });
  };
  const take = (r: PassResult | null): PassResult | null => { if (r) onChange(r.profile); else setNote(offlineSay()); return r; };

  const claim = (cells: readonly { slot: number; track: PassTrack }[]): void => work(async () => {
    const all: PassGot[] = [];
    try {
      for (const c of cells) {
        const r = take(await claimPassOnServer(c.slot, c.track));
        if (!r) break;
        all.push(...r.got);
      }
    } finally {
      // 도중에 자리가 차서 멈춰도 거기까지 받은 것은 보여 준다
      if (all.length > 0) setGot(all);
    }
  });

  const buyGold = (): void => { setBuying(false); work(async () => {
    const r = take(await buyPassOnServer());
    if (r) setGot(r.got);
  }); };
  const buyDollar = (): void => { setBuying(false); work(async () => {
    const o = await createOrder(PASS_PRODUCT.id);
    if (!o) { setNote(offlineSay()); return; }
    rememberPayFor(o.orderId, 'pass');
    window.location.assign(o.url);
    await new Promise(() => { /* 페이지를 떠난다 — 가리개를 걷지 않는다 */ });
  }); };

  // 결제창에서 돌아왔다 — 장터와 같은 걸음(`MarketScreen`): 확정될 때까지 몇 번 묻는다
  useEffect(() => {
    clearPayReturn();
    if (!payReturn?.ok) return;
    work(async () => {
      for (let i = 0; i < 5; i++) {
        const r = await confirmOrder(payReturn.orderId);
        if (!r) { setNote(offlineSay()); return; }
        if (r.status === 'granted') {
          if (r.profile) {
            onChange(r.profile);
            const s = seasonAt(Date.now());
            // 사는 순간 받은 유료 칸 — 사기 전에는 유료 칸을 못 받으므로 지금 적힌 것이 전부 이번에 받은 것이다
            setGot(s ? (passAt(r.profile, Date.now())?.paid ?? []).map((slot) => ({ slot, track: 'paid' as const, reward: passRewardOf(s, slot, 'paid') })) : []);
          }
          return;
        }
        if (r.status !== 'pending') { setNote(t(r.status === 'failed' ? 'say.pay.failed' : 'say.pay.held')); return; }
        await new Promise((res) => setTimeout(res, 2_000));
      }
      setNote(t('say.pay.pending'));
    });
  }, []);

  // 화면을 연 채 시즌이 닫혔다 — 그릴 판이 없다
  useEffect(() => { if (!season) onBack(); }, [!season]);
  if (!season || !pass) return <></>;

  const bought = pass.boughtAt !== undefined;
  const ready = readyPassCells(profile, now);
  const next = Math.min(PASS_SLOTS, reached + 1);
  const from = reached === 0 ? 0 : passSlotPoints(season, reached);
  const goal = passSlotPoints(season, next);
  const full = reached >= PASS_SLOTS;
  const tickets = profile.passTickets ?? [];
  const rows = Array.from({ length: PER_PAGE }, (_, i) => page * PER_PAGE + i + 1);

  const tap = (slot: number, track: PassTrack): void => {
    const s = cellState(profile, slot, track, now);
    if (s === 'ready') claim([{ slot, track }]);
    else setPeek({ slot, track });
  };

  return (
    <ScreenChrome backdrop={placeBackdrop('barracks', profile.cityLevel)} className="scr-place scr-market scr-pass" account={currentSession()?.email ?? null}>
      <i hidden ref={(el) => { const p = el?.parentElement ?? null; if (p && p !== layer) setLayer(p); }} />
      <LayerContext.Provider value={layer}>
        <PlaceBar title={t('pass.title')} data={{ 'data-screen': 'pass' }} />

        <section className="place-panel pas-status" data-field="status" data-points={pass.points} data-reached={reached} data-bought={bought ? '1' : '0'}>
          <div className="pas-head">
            <b className="pas-name">{skinName(season)}</b>
            <span className="pas-era">{eraName(season)}</span>
            <span className="pas-left" data-field="left">{t('event.closesIn', { n: daysUntil(season.closeAt, now) })}</span>
          </div>
          <div className="pas-bar" role="img" aria-label={`${pass.points}/${goal}`}>
            <i style={{ width: `${full ? 100 : Math.min(100, ((pass.points - from) / (goal - from)) * 100)}%` }} />
            <b>{full ? t('pass.full', { n: pass.points.toLocaleString() }) : `${pass.points.toLocaleString()} / ${goal.toLocaleString()}`}</b>
          </div>
          <div className="pas-foot">
            <span>{t('pass.reached', { n: reached, max: PASS_SLOTS })}</span>
            <button type="button" className="pas-link" data-action="passTasks" onClick={() => setTasks(true)}>{t('pass.tasks')}</button>
            {tickets.length > 0 && (
              <button type="button" className="pas-link" data-action="passTickets" data-n={tickets.length} onClick={() => setPicking(tickets[0]!)}>
                {t('pass.tickets', { n: tickets.length })}
              </button>
            )}
          </div>
        </section>

        <div className="place-body mkt-body mkt-body-flow pas-body">
          <section className="place-panel pas-list" data-page={page}>
            <PageArrow dir="prev" show disabled={page <= 0} onClick={() => setPage(page - 1)} />
            <div className="pas-thead">
              <span>{t('pass.free')}</span>
              <span />
              <span data-paid="">{!bought && <GameIcon name="mk-lock" label={t('pass.locked')} />}{t('pass.paid')}</span>
            </div>
            {rows.map((slot) => (
              <div key={slot} className="pas-row" data-slot={slot} data-reached={slot <= reached ? '1' : '0'} data-finale={slot === PASS_FINALE_SLOT ? '' : undefined}>
                <Cell season={season} profile={profile} slot={slot} track="free" now={now} onTap={tap} />
                <span className="pas-no"><b>{slot}</b><i>{passSlotPoints(season, slot).toLocaleString()}</i></span>
                <Cell season={season} profile={profile} slot={slot} track="paid" now={now} onTap={tap} />
              </div>
            ))}
            <PageArrow dir="next" show disabled={page >= PAGES - 1} onClick={() => setPage(page + 1)} />
          </section>
          <CmdPanel className="mkt-cmds">
            <button className="btn primary wide" data-action="passClaimAll" data-n={ready.length} disabled={busy || ready.length === 0} onClick={() => claim(ready)}>
              <span className="lbl">{t('pass.claimAll', { n: ready.length })}</span>
            </button>
            {bought ? (
              <button className="btn wide" data-action="passBack" onClick={onBack}><span className="lbl">{t('market.backHome')}</span></button>
            ) : (
              <button className="btn wide" data-action="passBuy" disabled={busy} onClick={() => setBuying(true)}><span className="lbl">{t('pass.buy')}</span></button>
            )}
          </CmdPanel>
          <Say text={note} name="refused" repeat />
        </div>

        {peek && <PeekModal season={season} profile={profile} at={peek} now={now} onClose={() => setPeek(null)} onBuy={() => { setPeek(null); setBuying(true); }} />}
        {tasks && <TasksModal pass={pass} onClose={() => setTasks(false)} />}
        {buying && (
          <Layer>
            <div className="modal-back" data-modal="passBuy" onClick={() => setBuying(false)}>
              <div className="modal mkt-confirm pas-buy" onClick={(e) => e.stopPropagation()}>
                <p className="modal-ttl">{t('pass.buy')}</p>
                <div className="mkt-confirm-body">
                  <Portrait officer={season.finale} />
                  <p className="mkt-confirm-lead">{t('pass.buyLead', { n: PASS_FINALE_SLOT, name: nameOf(season.finale) })}</p>
                  <p>{t('pass.buyNow', { n: reached })}</p>
                </div>
                <div className="mkt-confirm-acts">
                  <button className="btn primary wide" data-action="passBuyDollar" disabled={!payOpen} onClick={buyDollar}>{DOLLARS}</button>
                  <button className="btn primary wide" data-action="passBuyGold" disabled={!canBuyPassWithGold(profile, now).ok} onClick={buyGold}><GoldCost gold={PASS_GOLD} times /></button>
                  <button className="btn wide" data-action="passBuyCancel" onClick={() => setBuying(false)}>{t('market.backHome')}</button>
                </div>
              </div>
            </div>
          </Layer>
        )}
        {picking && (
          <TicketModal profile={profile} ticket={picking} onClose={() => setPicking(null)}
            onPick={(officer) => { const ticket = picking; setPicking(null); work(async () => {
              const r = take(await pickPassCardOnServer(ticket, officer));
              if (r) setGot([{ slot: 0, track: 'free', reward: { kind: 'officer', officer } }]);
            }); }} />
        )}
        {got && (
          <Layer>
            <PassCelebrate season={season} got={got} onClose={() => {
              // 지정권을 받았으면 곧장 고르기로
              const t0 = got.some((g) => g.reward.kind === 'ticket') ? tickets.at(-1) : undefined;
              setGot(null);
              if (t0) setPicking(t0);
            }} />
          </Layer>
        )}
      </LayerContext.Provider>
      <BusyVeil busy={busy} scene="market" />
    </ScreenChrome>
  );
}

function Cell({ season, profile, slot, track, now, onTap }: {
  season: Season; profile: PlayerProfile; slot: number; track: PassTrack; now: number; onTap: (slot: number, track: PassTrack) => void;
}): React.JSX.Element {
  const reward = passRewardOf(season, slot, track);
  const state = cellState(profile, slot, track, now);
  const name = rewardName(season, reward);
  return (
    <button type="button" className="pas-cell" data-track={track} data-state={state} data-kind={reward.kind} aria-label={name} onClick={() => onTap(slot, track)}>
      <RewardArt season={season} reward={reward} />
      <span className="pas-cell-nm">{name}</span>
      {state === 'claimed' && <img className="pas-check" src="icons/confirm.png" alt={t('pass.claimed')} />}
      {state === 'ready' && <span className="pas-take">{t('mail.claim')}</span>}
    </button>
  );
}

/** 칸 하나를 자세히 — 아직 못 받는 칸을 눌렀을 때 */
function PeekModal({ season, profile, at, now, onClose, onBuy }: {
  season: Season; profile: PlayerProfile; at: { slot: number; track: PassTrack }; now: number; onClose: () => void; onBuy: () => void;
}): React.JSX.Element {
  const reward = passRewardOf(season, at.slot, at.track);
  const state = cellState(profile, at.slot, at.track, now);
  const why = canClaimPass(profile, at.slot, at.track, now);
  return (
    <Layer>
      <div className="modal-back" data-modal="passPeek" data-slot={at.slot} data-track={at.track} data-state={state} onClick={onClose}>
        <div className="modal mkt-confirm" onClick={(e) => e.stopPropagation()}>
          <p className="modal-ttl">{t(at.track === 'free' ? 'pass.free' : 'pass.paid')} {at.slot}</p>
          <div className="mkt-confirm-body">
            <span className="pas-peek-art"><RewardArt season={season} reward={reward} /></span>
            <p className="mkt-confirm-lead">{rewardName(season, reward)}</p>
            <p>{rewardDesc(season, reward)}</p>
            {!why.ok && <p className="mkt-confirm-ask">{state === 'far' ? t('pass.needPoints', { n: passSlotPoints(season, at.slot).toLocaleString() }) : reasonText(why)}</p>}
          </div>
          <div className="mkt-confirm-acts">
            {state === 'needPass' && <button className="btn primary wide" data-action="passBuy" onClick={onBuy}>{t('pass.buy')}</button>}
            <button className="btn wide" data-action="peekClose" onClick={onClose}>{t('market.backHome')}</button>
          </div>
        </div>
      </div>
    </Layer>
  );
}

/** 이번 주 과제 셋 · 오늘 얻은 점수 · 점수 얻는 길 */
function TasksModal({ pass, onClose }: { pass: NonNullable<ReturnType<typeof passAt>>; onClose: () => void }): React.JSX.Element {
  const P = PASS_POINTS;
  const row = (id: 'wins' | 'days' | 'era', goal: { need: number; points: number }): React.JSX.Element => {
    const have = Math.min(pass[id], goal.need);
    return (
      <li key={id} data-task={id} data-done={have >= goal.need ? '1' : '0'}>
        <span>{t(`pass.task.${id}`, { n: goal.need })}</span><i>{have}/{goal.need}</i><b>+{goal.points}</b>
      </li>
    );
  };
  return (
    <Layer>
      <div className="modal-back" data-modal="passTasks" onClick={onClose}>
        <div className="modal mkt-confirm pas-tasks" onClick={(e) => e.stopPropagation()}>
          <p className="modal-ttl">{t('pass.tasks')}</p>
          <ul>{row('wins', P.weekWins)}{row('days', P.weekDays)}{row('era', P.weekEra)}</ul>
          <p className="pas-tasks-h">{t('pass.today', { n: pass.dayPoints, max: P.dailyCap })}</p>
          <p>{t('pass.how', { play: P.play, first: P.firstWin, raid: P.raid, need: P.eraOfficers, mult: P.eraMult })}</p>
          <div className="mkt-confirm-acts"><button className="btn wide" data-action="tasksClose" onClick={onClose}>{t('market.backHome')}</button></div>
        </div>
      </div>
    </Layer>
  );
}

/** 시대 카드 지정권 — 권에 적힌 시즌의 시대 명단에서 고른다 */
function TicketModal({ profile, ticket, onPick, onClose }: {
  profile: PlayerProfile; ticket: PassTicket; onPick: (officer: OfficerId) => void; onClose: () => void;
}): React.JSX.Element {
  const ids = passTicketTargets(ticket);
  const [page, setPage] = useState(0);
  const [asking, setAsking] = useState<OfficerId | null>(null);
  const pages = Math.max(1, Math.ceil(ids.length / PICK_PAGE));
  return (
    <Layer>
      <div className="modal-back" data-modal="passPick" data-grade={ticket.grade} onClick={onClose}>
        <div className="modal mkt-confirm mkt-pick" onClick={(e) => e.stopPropagation()}>
          <p className="modal-ttl">{t('pass.pickTitle', { grade: ticket.grade })}</p>
          <section className="mkt-pick-list">
            <PageArrow dir="prev" show={pages > 1} disabled={page <= 0} onClick={() => setPage(page - 1)} />
            <div className="mkt-pick-grid">
              {ids.slice(page * PICK_PAGE, (page + 1) * PICK_PAGE).map((id) => (
                <button key={id} type="button" className="mkt-pick-cell" data-officer={id} disabled={!canPickPassCard(profile, ticket, id).ok} onClick={() => setAsking(id)}>
                  <Portrait officer={id} size="sm" />
                  <span className="mkt-pick-name">{nameOf(id)}</span>
                  {profile.roster[id] && <span className="mkt-pick-owned">{t('market.pick.owned')}</span>}
                </button>
              ))}
            </div>
            <PageArrow dir="next" show={pages > 1} disabled={page >= pages - 1} onClick={() => setPage(page + 1)} />
          </section>
          <div className="mkt-confirm-acts"><button className="btn wide" data-action="pickClose" onClick={onClose}>{t('pass.pickLater')}</button></div>
        </div>
      </div>
      {asking && (
        <ConfirmModal title={t('market.pick.confirm', { name: nameOf(asking) })} field="pickConfirm" onClose={() => setAsking(null)} onConfirm={() => onPick(asking)}>
          <Portrait officer={asking} />
        </ConfirmModal>
      )}
    </Layer>
  );
}

/** 받은 것의 축하 — 하나면 상자 위에 그 그림이 내려찍히고, 여럿이면 한 판에 늘어선다. 받은 칸이 없는 구매는 「패스를 열었다」만 */
function PassCelebrate({ season, got, onClose }: { season: Season; got: readonly PassGot[]; onClose: () => void }): React.JSX.Element {
  const one = got.length === 1 ? got[0]! : null;
  const finale = got.some((g) => g.slot === PASS_FINALE_SLOT && g.track === 'paid');
  return (
    <Celebrate modal="passDone" tier={finale ? 'big' : 'small'} tone="gold" className="pas-cel"
      title={t(got.length === 0 ? 'pass.opened' : 'pass.got')}
      art={<img className="cel-art-img" src="ui/cel-chest.png" alt="" />}
      badge={one && <span className="pas-cel-one"><RewardArt season={season} reward={one.reward} /></span>}
      big={one ? rewardName(season, one.reward) : got.length > 1 ? (
        <span className="pas-cel-all" data-n={got.length}>
          {got.map((g) => <span key={`${g.track}${g.slot}`} className="pas-cel-tile"><RewardArt season={season} reward={g.reward} /></span>)}
        </span>
      ) : t('pass.title')}
      bigField="passGot" onClose={onClose} />
  );
}
