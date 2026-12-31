/**
 * 군막 (2026-12-27 기획자, `Design/중원_기획.md` §4-5) — 중원의 상점 · 보관함 · 부대. 규칙은 meta `camp.ts`.
 * ```
 * 메인       [전공 n] [보관함 n/30] · 1인 출전 · 단체 출전 판     [상점] [부대 관리]
 *   → 상점     아이템 카드 셋씩(값은 전공)  · 판 밑 [보관함으로]   [뒤로 가기]
 *       → 보관함  낱개 카드 — 누르면 장수에게 주거나 거둔다         [뒤로 가기]
 *   → 부대 관리  두 판에 [장수 고르기] · [부대 편집]                [뒤로 가기]
 *       → 부대 편집  다섯 줄(기물 · 장수)                          [저장하기] [뒤로 가기]
 * ```
 * 카드 · 정렬 · 확인 판은 장터의 것을 그대로 쓴다. **읽고 쓰는 값은 하나도 안 겹친다** — 장터 보관함(`marketOwned` · `marketCarry`)을
 * 여기서 부르면 두 곳이 이어진다. 장수 상세(`OfficerDetailModal`)도 장터의 [아이템]을 품고 있어 띄우지 않는다.
 * 사는 것만 서버 왕복(`POST /camp/item`, 못 닿으면 아무 일도 없다)이고 부대 · 들려 보내기는 계정 저장으로 올라간다.
 */
import { useEffect, useRef, useState } from 'react';
import { itemById, officerById } from '@samchess/data';
import type { ItemData } from '@samchess/data';
import type { OfficerId, PieceType } from '@samchess/rules';
import {
  CAMP_CAPACITY, CAMP_SHELF, SQUAD_MAX, campCarry, campOwnedCount, campPrice, campSolo, campTeam, campTeamReady, campUnits,
  canBuyCampItem, canCarryCampItem, carryCampItem, meritOf, setCampSolo, setCampTeam,
} from '@samchess/meta';
import type { MetaResult, PlayerProfile, RosterPick } from '@samchess/meta';
import { buyCampItemOnServer } from '../meta/city.ts';
import { t } from '../i18n/index.ts';
import { reasonText } from '../i18n/reason.ts';
import { pickOfficerName, pickOfficerNameById } from '../i18n/story.ts';
import { useLang } from '../i18n/useLang.ts';
import { pieceArtUrl } from '../ui/pieceIcon.ts';
import { BlinkGlow, STAND_GLOW } from './BlinkGlow.tsx';
import { BusyVeil } from './BusyVeil.tsx';
import { FieldScreen } from './FieldScreen.tsx';
import { GameIcon } from './GameIcon.tsx';
import { itemName } from './itemText.ts';
import { LevelBadge } from './LevelBadge.tsx';
import { OfficerStand } from './OfficerArt.tsx';
import { OfficerPickModal } from './OfficerListScreen.tsx';
import { PageArrow } from './PageArrow.tsx';
import { SortHead, useColumnSort } from './SortHead.tsx';
import { START_PIECES, SWAP_PIECES } from './SquadMembersScreen.tsx';
import { Say } from './Steward.tsx';
import { TeamStrip } from './TeamStrip.tsx';
import type { StripMember } from './TeamStrip.tsx';
import { useAllLangLayout } from './useAllLangLayout.ts';
import { ItemArt, ItemBoughtDone, ItemCard, RevokeModal, STORAGE_COLS, StoreCard, sortUnits, useStorageRows } from './market/ItemShop.tsx';
import type { StoreCol } from './market/ItemShop.tsx';
import { ConfirmModal, useServerCall } from './market/parts.tsx';

type View = 'main' | 'shop' | 'storage' | 'units' | 'team';
/** [뒤로 가기]가 가는 곳 — 한 칸 위 */
const PARENT: Record<Exclude<View, 'main'>, View> = { shop: 'main', storage: 'shop', units: 'main', team: 'units' };
const SHOP_PAGE = 3;

interface Props { profile: PlayerProfile; onChange: (p: PlayerProfile) => void; onHome: () => void }
interface StepProps extends Props { go: (view: View) => void; onBack: () => void }

export function CampScreen({ profile, onChange, onHome }: Props): React.JSX.Element {
  useLang();
  const [view, setView] = useState<View>('main');
  const step: StepProps = { profile, onChange, onHome, go: setView, onBack: () => setView(view === 'main' ? 'main' : PARENT[view]) };
  switch (view) {
    case 'shop': return <Shop {...step} />;
    case 'storage': return <Storage {...step} />;
    case 'units': return <Units {...step} />;
    case 'team': return <TeamEdit {...step} />;
    case 'main': return (
      <FieldScreen place="camp" guide="camp" onHome={onHome} top={<Purse profile={profile} />} actions={<>
        <button className="btn wide primary" data-action="campShop" onClick={() => setView('shop')}><span className="lbl">{t('camp.shop')}</span></button>
        <button className="btn wide" data-action="campUnits" onClick={() => setView('units')}><span className="lbl">{t('barracks.squads')}</span></button>
      </>}>
        <UnitPanel profile={profile} kind="solo" />
        <UnitPanel profile={profile} kind="team" />
      </FieldScreen>
    );
  }
}

const Back = ({ onClick }: { onClick: () => void }): React.JSX.Element => (
  <button className="btn wide" data-action="campBack" onClick={onClick}><span className="lbl">{t('market.backHome')}</span></button>
);

/** 상단 판 — 전공(그림과 수치만, 2026-12-26 기획자) · 보관함 수 */
function Purse({ profile }: { profile: PlayerProfile }): React.JSX.Element {
  const owned = campOwnedCount(profile);
  return (
    <div className="camp-top">
      <span className="mkt-cur" data-field="merit" data-merit={meritOf(profile)}>
        <img src="jungwon/merit.png" alt={t('camp.merit')} title={t('camp.merit')} data-tip={t('camp.merit')} />
        <b className="v">{meritOf(profile).toLocaleString('en-US')}</b>
      </span>
      <span className="mkt-cur mkt-store-now" data-field="campItems" data-owned={owned} data-full={owned >= CAMP_CAPACITY ? '1' : '0'}>
        <GameIcon name="mk-storage" label={t('market.items.storage')} />
        <b className="v">{owned}/{CAMP_CAPACITY}</b>
      </span>
    </div>
  );
}

// ── 부대 판 ────────────────────────────────────────────────────

const stripMember = (profile: PlayerProfile, { piece, officer }: RosterPick): StripMember => {
  const data = officerById.get(officer)!;
  return { piece, officer, name: data.name, grade: data.grade, level: profile.roster[officer]!.level };
};

/** 1인 · 단체 출전 한 판 — 제목 줄은 그림의 하늘에 겹친다(판 높이를 줄인다, 2026-12-26 기획자). 1인은 장수가 가운데 */
function UnitPanel({ profile, kind, action }: { profile: PlayerProfile; kind: 'solo' | 'team'; action?: React.ReactNode }): React.JSX.Element {
  const solo = campSolo(profile);
  const picks: RosterPick[] = kind === 'team' ? campTeam(profile) : solo ? [{ piece: 'King', officer: solo }] : [];
  const where = kind === 'solo' ? [t('field.rally'), t('field.ruins')] : [t('field.arena'), t('field.laststand')];
  return (
    <section className="place-panel camp-unit" data-field={`camp-${kind}`} data-n={picks.length}>
      <div className="camp-sky">
        <p className="camp-ttl"><b>{t(kind === 'solo' ? 'camp.solo' : 'camp.team')}</b><small>{where.join(' · ')}</small></p>
        <TeamStrip members={picks.map((p) => stripMember(profile, p))} bg="field" mine>
          <span className="frm-stroke frm-stroke-locked frm-stroke-attack">{t('barracks.squad.unformed')}</span>
        </TeamStrip>
      </div>
      {action}
    </section>
  );
}

function Units({ profile, onChange, onHome, onBack, go }: StepProps): React.JSX.Element {
  const [picking, setPicking] = useState(false);
  const team = campTeam(profile);
  const ready = campTeamReady(profile);
  return (
    <FieldScreen place="camp" guide="campUnits" title={t('barracks.squads')} onHome={onHome} actions={<Back onClick={onBack} />}
      layer={picking && (
        <OfficerPickModal profile={profile} onChange={onChange} title={t('squad.pickPrompt')} pageSize={6} arrows direct health healthStats
          onPick={(o) => { onChange(setCampSolo(profile, o)); setPicking(false); }} onClose={() => setPicking(false)} />
      )}>
      <UnitPanel profile={profile} kind="solo" action={
        <button className="btn wide sql-go" data-action="campSolo" onClick={() => setPicking(true)}><span className="lbl">{t('camp.pick')}</span></button>
      } />
      <UnitPanel profile={profile} kind="team" action={
        <button className="btn wide sql-go" data-action="campTeam" onClick={() => go('team')}><span className="lbl">{t('squad.edit.title')}</span></button>
      } />
      {/* 덜 찬 부대도 저장은 되지만 싸움에는 못 선다 — 까닭을 무관이 말한다 */}
      <Say text={team.length > 0 && !ready.ok ? reasonText(ready) : null} who="army" level={profile.cityLevel} name="campTeam" />
    </FieldScreen>
  );
}

/** 부대 편집 — 다섯 줄, King은 맨 윗줄에 박혀 있다. [저장하기]를 눌러야 계정에 얹는다 */
function TeamEdit({ profile, onChange, onHome, onBack }: StepProps): React.JSX.Element {
  type Slot = { piece: PieceType; officer: OfficerId | null };
  const [slots, setSlots] = useState<Slot[]>(() => {
    const saved = campTeam(profile);
    const pieces = [...new Set<PieceType>(['King', ...saved.map((p) => p.piece), ...START_PIECES])].slice(0, SQUAD_MAX);
    return pieces.map((piece) => ({ piece, officer: saved.find((p) => p.piece === piece)?.officer ?? null }));
  });
  const [first] = useState(() => JSON.stringify(slots));
  const [ask, setAsk] = useState<{ row: number; what: 'officer' | 'filled' | 'piece' } | null>(null);
  /** 고친 채 나가려 했다 — 갈 곳 */
  const [leaving, setLeaving] = useState<(() => void) | null>(null);
  const leave = (to: () => void): void => { if (JSON.stringify(slots) === first) to(); else setLeaving(() => to); };
  const close = (): void => setAsk(null);
  /** 다른 줄에 있던 장수면 두 줄이 맞바꾼다 */
  const seat = (row: number, officer: OfficerId): void => setSlots((all) => all.map((s, i) =>
    (i === row ? { ...s, officer } : s.officer === officer ? { ...s, officer: all[row]!.officer } : s)));
  const swapPiece = (row: number, piece: PieceType): void => setSlots((all) => all.map((s, i) =>
    (i === row ? { ...s, piece } : s.piece === piece ? { ...s, piece: all[row]!.piece } : s)));
  const save = (): void => {
    onChange(setCampTeam(profile, slots.flatMap((s) => (s.officer ? [{ piece: s.piece, officer: s.officer }] : []))));
    onBack();
  };
  const art = (piece: PieceType): React.JSX.Element => <img className="frm-piece" src={pieceArtUrl(piece, true)} alt={piece} draggable={false} />;

  return (
    <FieldScreen place="camp" title={t('squad.edit.title')} onHome={() => leave(onHome)} actions={<>
      <button className="btn wide primary" data-action="campSave" onClick={save}><span className="lbl">{t('camp.save')}</span></button>
      <Back onClick={() => leave(onBack)} />
    </>} layer={<>
      {ask?.what === 'officer' && (
        <OfficerPickModal profile={profile} onChange={onChange} pageSize={6} arrows direct health healthStats onClose={close}
          title={<span className="sqe-pick-ttl">{art(slots[ask.row]!.piece)}<span>{t('squad.pickPrompt')}</span></span>}
          onPick={(o) => { seat(ask.row, o); close(); }} />
      )}
      {ask?.what === 'filled' && (
        <div className="modal-back" data-modal="campSeat" onClick={close}>
          <div className="modal mod-plank sqe-leave" onClick={(e) => e.stopPropagation()}>
            <p className="modal-ttl">{pickOfficerNameById(slots[ask.row]!.officer!, '')}</p>
            <button className="btn wide" data-action="seatSwap" onClick={() => setAsk({ row: ask.row, what: 'officer' })}><span className="lbl">{t('camp.pick')}</span></button>
            <button className="btn wide" data-action="seatClear" onClick={() => { setSlots((all) => all.map((s, i) => (i === ask.row ? { ...s, officer: null } : s))); close(); }}>
              <span className="lbl">{t('farm.guard.remove')}</span>
            </button>
            <Back onClick={close} />
          </div>
        </div>
      )}
      {ask?.what === 'piece' && (
        <div className="modal-back" data-modal="swapPiece" onClick={close}>
          <div className="modal mod-plank frm-swap sqe-swap" onClick={(e) => e.stopPropagation()}>
            <p className="modal-ttl">{t('farm.piece.change')}</p>
            <div className="frm-swap-grid">
              {SWAP_PIECES.map((p) => (
                <button key={p} className="frm-swap-pc" data-piece={p} data-on={slots[ask.row]!.piece === p ? '1' : '0'} onClick={() => { swapPiece(ask.row, p); close(); }}>
                  {art(p)}<span>{p}</span>
                </button>
              ))}
            </div>
            <Back onClick={close} />
          </div>
        </div>
      )}
      {leaving && (
        <ConfirmModal title={t('squad.leave.title')} field="campLeave" okLabel={t('squad.leave.yes')} onConfirm={leaving} onClose={() => setLeaving(null)}>
          <p className="mkt-confirm-ask">{t('squad.leave.body', { btn: `[${t('camp.save')}]` })}</p>
        </ConfirmModal>
      )}
    </>}>
      <section className="place-panel sqe-members camp-team" data-field="campTeamEdit">
        <div className="frm-grows">
          {slots.map((s, row) => {
            const data = s.officer ? officerById.get(s.officer) : undefined;
            const glow = data ? STAND_GLOW[data.grade] : undefined;
            const open = (): void => setAsk({ row, what: data ? 'filled' : 'officer' });
            return (
              <div key={s.piece} className="frm-grow sqe-row" data-row={row} data-piece={s.piece} data-officer={s.officer ?? undefined} data-empty={data ? undefined : '1'}
                {...(data ? { role: 'button', tabIndex: 0, onClick: open } : {})}>
                <span className="pc">{s.piece === 'King'
                  ? <span className="pc-medal pc-medal-king">{art('King')}</span>
                  : <button className="frm-pc-btn pc-medal" data-action="swapPiece" title={t('farm.piece.change')}
                    onClick={(e) => { e.stopPropagation(); setAsk({ row, what: 'piece' }); }}>{art(s.piece)}</button>}</span>
                {data && s.officer ? (
                  <span className="nm">
                    <span className="frm-stand" data-grade={data.grade}>
                      {glow && <BlinkGlow tone={glow} className="frm-stand-glow" />}
                      <OfficerStand officer={data.id} title={pickOfficerName(data)} />
                    </span>
                    <LevelBadge level={profile.roster[s.officer]!.level} />
                    <span className="nm-text">{pickOfficerName(data)}</span>
                  </span>
                ) : (
                  <span className="frm-slot-wide">
                    <button className="frm-stroke frm-stroke-open" data-action="pickOfficer" onClick={open}>{t('squad.slot.open')}</button>
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </FieldScreen>
  );
}

// ── 상점 ───────────────────────────────────────────────────────

const MeritCost = ({ item }: { item: ItemData }): React.JSX.Element => (
  <span className="camp-cost" data-cost={campPrice(item)}><img src="jungwon/merit.png" alt={t('camp.merit')} />{campPrice(item)}</span>
);

function Shop({ profile, onChange, onHome, onBack, go }: StepProps): React.JSX.Element {
  const { busy, note, run } = useServerCall(onChange);
  const [page, setPage] = useState(0);
  const [asking, setAsking] = useState<ItemData | null>(null);
  const [bought, setBought] = useState<ItemData | null>(null);
  const [why, setWhy] = useState<Extract<MetaResult, { ok: false }> | null>(null);
  const last = Math.ceil(CAMP_SHELF.length / SHOP_PAGE) - 1;
  const listRef = useRef<HTMLElement>(null);
  const storeRef = useRef<HTMLDivElement>(null);
  useAllLangLayout([
    { box: listRef, rows: ':scope .mkt-item-measure > .mkt-item-card', panel: false },
    { box: storeRef, rows: ':scope > .mkt-to-storage', panel: false, width: true },
  ], 'camp');
  const ask = (item: ItemData): void => {
    const can = canBuyCampItem(profile, item.id);
    setWhy(can.ok ? null : can);
    if (can.ok) setAsking(item);
  };
  const [yes, yesTail = ''] = t('market.order.yesFor', { cost: '\u0000' }).split('\u0000');
  return (
    <FieldScreen place="camp" guide="campShop" title={t('camp.shop')} onHome={onHome} top={<Purse profile={profile} />} actions={<Back onClick={onBack} />} layer={<>
      {asking && (
        <ConfirmModal title={itemName(asking)} field="campAsk" className="mkt-item-ask" disabled={busy} onClose={() => setAsking(null)}
          okLabel={<span className="mkt-buy-lbl">{yes}<MeritCost item={asking} />{yesTail}</span>}
          onConfirm={() => run(() => buyCampItemOnServer(asking.id), () => { setBought(asking); setAsking(null); })}>
          <span className="mkt-item-ask-art"><ItemArt item={asking} /></span>
          <p className="mkt-confirm-ask mkt-item-ask-q">{t('market.items.askBuy')}</p>
          <Say text={note} who="army" level={profile.cityLevel} name="campBuyNote" repeat />
        </ConfirmModal>
      )}
      {bought && <ItemBoughtDone item={bought} coins={false} onClose={() => setBought(null)} />}
      <BusyVeil busy={busy} scene="market" />
    </>}>
      <section ref={listRef} className="place-panel mkt-list mkt-charge mkt-merc-shop mkt-items" data-field="campShop">
        <PageArrow dir="prev" show disabled={page <= 0} onClick={() => setPage(page - 1)} />
        <div className="mkt-item-cards" data-page={page}>
          {CAMP_SHELF.slice(page * SHOP_PAGE, (page + 1) * SHOP_PAGE).map((item) => (
            <ItemCard key={item.id} item={item} busy={busy} price={<MeritCost item={item} />} locked={!canBuyCampItem(profile, item.id).ok} onClick={() => ask(item)} />
          ))}
        </div>
        <PageArrow dir="next" show disabled={page >= last} onClick={() => setPage(page + 1)} />
        <div className="mkt-item-measure" aria-hidden="true">
          {CAMP_SHELF.map((item) => <ItemCard key={item.id} item={item} busy={busy} price={<MeritCost item={item} />} locked={false} measure />)}
        </div>
      </section>
      <div ref={storeRef} className="mkt-to-storage-row">
        <button type="button" className="mkt-to-storage" data-action="campStorage" disabled={campOwnedCount(profile) === 0} onClick={() => go('storage')}>
          <GameIcon name="mk-storage" label={t('market.items.storage')} />
          <span className="mkt-to-storage-t">{t('market.items.toStorage')}</span>
        </button>
      </div>
      <Say text={why ? reasonText(why) : null} who="army" level={profile.cityLevel} name="campWhy" code={why?.code} repeat />
    </FieldScreen>
  );
}

// ── 보관함 ─────────────────────────────────────────────────────

function Storage({ profile, onChange, onHome, onBack }: StepProps): React.JSX.Element {
  const [page, setPage] = useState(0);
  const [giving, setGiving] = useState<string | null>(null);
  const [giveTo, setGiveTo] = useState<OfficerId | null>(null);
  const [revoking, setRevoking] = useState<OfficerId | null>(null);
  const sort = useColumnSort<StoreCol>('bought');
  const units = sortUnits(campUnits(profile), sort.key, sort.flip);
  const listRef = useRef<HTMLElement>(null);
  const rows = useStorageRows(listRef);
  const per = STORAGE_COLS * rows;
  const pages = Math.ceil(CAMP_CAPACITY / per);
  const cur = Math.min(page, pages - 1);
  useEffect(() => { setPage(0); }, [sort.key, sort.flip]);
  useAllLangLayout([{ box: listRef, rows: ':scope > .mkt-store-measure .mkt-store-nm', panel: false, rowVar: '--nm-h' }], 'camp');
  const carry = campCarry(profile);
  const had = giveTo ? carry[giveTo] : undefined;
  const given = units.filter((u) => u.holder).length;
  const give = (): void => {
    if (giving && giveTo && canCarryCampItem(profile, giveTo, giving).ok) onChange(carryCampItem(profile, giveTo, giving));
    setGiving(null); setGiveTo(null);
  };
  const head = (col: StoreCol, icon: 'mk-checkout' | 'cel-scroll' | 'debate-2' | 'equip-give', label: string): React.JSX.Element =>
    <SortHead col={col} sort={sort} label={label}><GameIcon name={icon} label={label} /></SortHead>;
  return (
    <FieldScreen place="camp" title={t('market.items.storage')} onHome={onHome} actions={<Back onClick={onBack} />}
      top={<div className="camp-top">
        <span className="mkt-cur mkt-store-now" data-field="campItems" data-owned={units.length}>
          <GameIcon name="mk-storage" label={t('market.items.storage')} /><b className="v">{units.length}/{CAMP_CAPACITY}</b>
        </span>
        <span className="mkt-store-count" data-given={given}>{t('market.storage.giveBtn')} <b>{given}</b> / <b>{units.length}</b></span>
      </div>}
      layer={<>
        {giving && (
          <OfficerPickModal profile={profile} onChange={onChange} title={t('market.storage.pickOfficer')} pageSize={6} arrows direct health healthStats
            onPick={setGiveTo} onClose={() => setGiving(null)} />
        )}
        {giveTo && (
          <ConfirmModal title={t('market.storage.swapTitle')} field="campGive" okLabel={t('forge.confirm.ok')} onConfirm={give} onClose={() => setGiveTo(null)}>
            <p className="mkt-confirm-ask">{t('market.storage.giveAsk', { officer: pickOfficerNameById(giveTo, giveTo) })}</p>
            {had && had !== giving && <>
              <p className="mkt-confirm-lead">{t('market.storage.swapHas', { officer: pickOfficerNameById(giveTo, giveTo), what: itemName(itemById.get(had)!) })}</p>
              <p>{t('market.storage.swapWhere')}</p>
            </>}
          </ConfirmModal>
        )}
        {revoking && (
          <RevokeModal officer={revoking} item={itemById.get(carry[revoking] ?? '')}
            onConfirm={() => { onChange(carryCampItem(profile, revoking, null)); setRevoking(null); }} onClose={() => setRevoking(null)} />
        )}
      </>}>
      <section ref={listRef} className="place-panel mkt-list mkt-store" data-field="campStorage" data-rows={rows}>
        <PageArrow dir="prev" show disabled={cur <= 0} onClick={() => setPage(cur - 1)} />
        <div className="mkt-store-sort">
          <span className="mkt-store-sort-t">{t('officers.sort')}</span>
          {head('bought', 'mk-checkout', t('market.storage.col.bought'))}
          {head('name', 'cel-scroll', t('officers.sort.name'))}
          {head('price', 'debate-2', t('market.storage.sort.price'))}
          {head('given', 'equip-give', t('market.storage.sort.given'))}
        </div>
        <div className="mkt-store-grid" data-page={cur}>
          {Array.from({ length: per }, (_, i) => {
            const at = cur * per + i;
            const u = units[at];
            if (at >= CAMP_CAPACITY) return <div className="mkt-store-void" key={at} aria-hidden="true" />;
            if (!u) return <div className="mkt-store-slot" key={at} data-slot="empty"><span className="mkt-store-empty">{t('market.storage.slotEmpty')}</span></div>;
            return <StoreCard key={at} item={itemById.get(u.item)!} holder={u.holder} boughtAt={u.boughtAt}
              onClick={() => (u.holder ? setRevoking(u.holder) : setGiving(u.item))} />;
          })}
        </div>
        <PageArrow dir="next" show disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)} />
        <div className="mkt-store-measure" aria-hidden="true">{CAMP_SHELF.map((item) => <StoreCard key={item.id} item={item} holder={null} measure />)}</div>
      </section>
    </FieldScreen>
  );
}
