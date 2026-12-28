/**
 * 영웅결집 — 싸우기 전까지 (2026-12-28, `Design/중원_기획.md` §4-1). 규칙은 meta `rally.ts` · 대전 서버의 `rally-lobby.ts`.
 * ```
 * 방 목록 · 방 만들기   비무대와 같은 틀(`FieldRooms`)
 * 대기실               위에 두 편의 King과 전투력 · 남군 여섯 자리 · 북군 여섯 자리(기물마다 하나) · 참가자는 [준비], 방장은 [시작하기]
 *   빈자리 → 그 자리로 간다   내 카드 → 장수 상세 [장수 교체] → 목록   남의 카드 → 그 도시와 장수
 * ```
 * 카드에는 등급과 레벨만 있다. 준비한 카드에는 호랑이 인장이 찍히고 그 뒤로는 못 바꾼다. 방(`RallyLink`)은 이 화면이 쥐고 있다가 싸움이 시작되면 넘긴다.
 */
import { useEffect, useRef, useState } from 'react';
import { itemById, officerById, skillById, tacticById } from '@samchess/data';
import { campSolo, canEnterRally, officerRankRows, officerRow, RALLY_GRAIN, statsFrom } from '@samchess/meta';
import type { ArenaRefusal, PlayerProfile, RallyLobbyView, RallySeatView } from '@samchess/meta';
import type { OfficerId, PieceType, Side } from '@samchess/rules';
import { ArenaError } from '../battle/arenaLink.ts';
import { RallyLink } from '../battle/rallyLink.ts';
import { rallyRooms } from '../meta/rally.ts';
import { t } from '../i18n/index.ts';
import { reasonText } from '../i18n/reason.ts';
import { pickMarketItemName, pickMarketItemText } from '../i18n/story.ts';
import { useLang } from '../i18n/useLang.ts';
import { portraitUrl } from '../ui/art.ts';
import { pieceArtUrl } from '../ui/pieceIcon.ts';
import { MakeRoom, RoomList, roomName } from './FieldRooms.tsx';
import { FieldScreen } from './FieldScreen.tsx';
import { GameIcon } from './GameIcon.tsx';
import { GradeBadge } from './GradeBadge.tsx';
import { CityLevelBadge, LevelBadge } from './LevelBadge.tsx';
import { OfficerStand } from './OfficerArt.tsx';
import { OfficerPickModal } from './OfficerListScreen.tsx';
import { OfficerCard, OfficerCardModal } from './RankingCommon.tsx';
import { SkillModal } from './SkillModal.tsx';
import { Say } from './Steward.tsx';
import { ItemArt } from './market/ItemShop.tsx';
import { TacticModal } from './TacticModal.tsx';

/** 한 편의 여섯 자리 — 세 칸씩 두 줄, 대장이 첫 자리다(서버 `RALLY_SLOTS`와 같은 차례) */
const SLOTS: readonly PieceType[] = ['King', 'Queen', 'Rock', 'Bishop', 'Knight', 'Pawn'];
const SIDES: readonly Side[] = ['P1', 'P2'];

export function RallyScreen({ profile, onChange, onHome, onBattle }: {
  profile: PlayerProfile; onChange: (p: PlayerProfile) => void; onHome: () => void; onBattle: (link: RallyLink) => void;
}): React.JSX.Element {
  useLang();
  const [making, setMaking] = useState(false);
  const [link, setLink] = useState<RallyLink | null>(null);
  const [view, setView] = useState<RallyLobbyView | null>(null);
  const [why, setWhy] = useState<ArenaRefusal | null>(null);
  const [busy, setBusy] = useState(false);
  const held = useRef<RallyLink | null>(null);
  const alive = useRef(true);
  const go = useRef(onBattle);
  go.current = onBattle;
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; held.current?.leave(); };
  }, []);

  const enter = (open: () => Promise<RallyLink>): void => {
    if (busy) return;
    setBusy(true);
    setWhy(null);
    open().then((l) => {
      // 기다리는 사이 화면을 떠났다 — 빈 방을 남기지 않는다
      if (!alive.current) { l.leave(); return; }
      held.current = l;
      l.hooks = {
        onLobby: setView,
        onRefused: setWhy,
        onOpened: () => { held.current = null; go.current(l); },
        onGone: (w) => { held.current = null; setLink(null); setView(null); setMaking(false); setWhy(w ?? { reason: '방과의 연결이 끊겼습니다', code: 'arena.dropped' }); },
      };
      l.resync();
      setLink(l);
    }, (e: unknown) => setWhy(e instanceof ArenaError ? e.refusal : { reason: String(e) })).finally(() => { if (alive.current) setBusy(false); });
  };

  const say = <Say text={why && reasonText(why)} who="army" level={profile.cityLevel} name="rallyNote" repeat />;
  if (link && view) return <Lobby link={link} view={view} profile={profile} onChange={onChange} say={say} onHome={onHome} clear={() => setWhy(null)} />;
  const room = { place: 'rally', profile, busy, say, can: canEnterRally(profile), pull: rallyRooms, onHome } as const;
  if (making) {
    const solo = campSolo(profile);
    return <MakeRoom {...room} heading={t('ruins.mine')} grain={RALLY_GRAIN} members={solo ? [{ piece: 'King', officer: solo }] : []}
      onMake={(title) => enter(() => RallyLink.create(title))} onBack={() => setMaking(false)} />;
  }
  return (
    <RoomList {...room} onMake={() => { setWhy(null); setMaking(true); }} onJoin={(id) => enter(() => RallyLink.join(id))}
      count={(r) => <span className="rly-count" title={`${t('battle.army.P1')} : ${t('battle.army.P2')}`}><i data-side="P1">{r.south}</i> : <i data-side="P2">{r.north}</i></span>}
      note={(r) => <small className="p">{t('rally.open', { n: r.open })}</small>} />
  );
}

/** 남은 초 — 서버가 준 `leftMs`에서 화면이 스스로 센다 */
function useLeft(wait: RallyLobbyView['wait']): number | null {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    if (!wait) { setLeft(null); return undefined; }
    const end = performance.now() + wait.leftMs;
    const tick = (): void => setLeft(Math.max(0, Math.ceil((end - performance.now()) / 1000)));
    tick();
    const id = window.setInterval(tick, 200);
    return () => window.clearInterval(id);
  }, [wait]);
  return left;
}

function Lobby({ link, view, profile, onChange, say, onHome, clear }: {
  link: RallyLink; view: RallyLobbyView; profile: PlayerProfile; onChange: (p: PlayerProfile) => void; say: React.ReactNode; onHome: () => void; clear: () => void;
}): React.JSX.Element {
  const [starting, setStarting] = useState(false);
  // 시작을 거절당하면 새 대기실 통이나 말이 온다 — 단추를 다시 살린다
  useEffect(() => setStarting(false), [view, say]);
  /** `card` 내 장수의 상세 · `list` 목록 · `officer` 목록에서 누른 장수 · `seat` 남의 카드 */
  const [open, setOpen] = useState<'card' | 'list' | { officer: OfficerId } | { seat: RallySeatView } | null>(null);
  const left = useLeft(view.wait);
  const me = view.seats.find((s) => s.me)!;
  const at = (side: Side, piece: PieceType): RallySeatView | undefined => view.seats.find((s) => s.side === side && s.piece === piece);
  const locked = starting || me.ready;
  const taken = new Set(view.seats.flatMap((s) => (s.hero && !s.me ? [s.hero.officer] : [])));

  if (open && typeof open === 'object' && 'seat' in open) return <Other seat={open.seat} onHome={onHome} onBack={() => setOpen(null)} />;

  const picking = !locked && (open === 'list' || (typeof open === 'object' && open !== null));
  const shown = open === 'card' ? me.hero?.officer : !locked && typeof open === 'object' && open ? open.officer : undefined;
  const row = shown ? officerRankRows(profile).find((r) => r.officer === shown) : undefined;
  return (
    <FieldScreen place="rally" title={roomName(view.title, view.hostCity)} onHome={onHome}
      top={<Versus view={view} />}
      layer={<>
        {picking && (
          <OfficerPickModal profile={profile} onChange={onChange} title={t('ruins.swap')} pageSize={6} arrows direct health healthStats
            blocked={(o) => (taken.has(o) ? t('reason.ruins.barred') : null)}
            onPick={(officer) => setOpen({ officer })} onClose={() => setOpen(null)} />
        )}
        {row && (
          <OfficerCardModal row={row} onClose={() => setOpen(open === 'card' ? null : 'list')}
            {...(locked ? {} : { action: open === 'card'
              ? { kind: 'select' as const, label: t('ruins.swap'), onPress: () => setOpen('list') }
              : { kind: 'select' as const, label: t('officers.equip.confirm'), onPress: () => { clear(); link.pick(row.officer); setOpen(null); } } })} />
        )}
        {say}
      </>}
      actions={me.host
        ? <button className="btn wide primary" data-action="rallyStart" disabled={!view.canStart || starting} onClick={() => { clear(); setStarting(true); link.start(); }}>
            <span className="lbl">{t('arena.start')}</span>
          </button>
        : <button className="btn wide primary" data-action="rallyReady" disabled={me.ready || !me.hero} onClick={() => { clear(); link.ready(); }}>
            <span className="lbl">{t(me.ready ? 'arena.waiting' : 'arena.ready')}</span>
          </button>}
    >
      {SIDES.map((side) => (
        <section key={side} className="place-panel rly-army" data-side={side} data-n={view.seats.filter((s) => s.side === side).length}>
          <h3 className="rly-plate">{t(`battle.army.${side}`)}</h3>
          <div className="rly-seats">
            {SLOTS.map((piece) => {
              const s = at(side, piece);
              const waited = view.wait?.side === side && view.wait.piece === piece;
              return (
                <div key={piece} className="rly-slot">
                  {s ? (
                    <button type="button" className="rly-seat" data-seat={`${side}-${piece}`} data-officer={s.hero?.officer ?? ''} data-me={s.me ? '1' : undefined}
                      data-ready={s.ready ? '1' : '0'} data-host={s.host ? '1' : undefined} onClick={() => setOpen(s.me ? (s.hero || locked ? 'card' : 'list') : { seat: s })}>
                      {s.hero ? <OfficerStand officer={s.hero.officer} /> : <span className="rly-pick">{s.me ? t('camp.pick') : '?'}</span>}
                      <img className="pc" src={pieceArtUrl(piece, side === 'P1')} alt={piece} />
                      {s.hero && <span className="rly-badges"><GradeBadge grade={officerById.get(s.hero.officer)!.grade} /><LevelBadge level={s.hero.level} /></span>}
                      {s.ready && <span className="rly-stamp" aria-label={t('arena.ready')} />}
                    </button>
                  ) : (
                    <button type="button" className="rly-seat" data-seat={`${side}-${piece}`} data-empty="1" data-king={piece === 'King' ? '1' : undefined} disabled={locked}
                      onClick={() => { clear(); link.move(side, piece); }}>
                      <img className="pc" src={pieceArtUrl(piece, side === 'P1')} alt={piece} />
                      {piece === 'King' && <span className="rly-noking">{t('rally.noKing')}</span>}
                    </button>
                  )}
                  {waited && left !== null && (me.host && left === 0
                    ? <button type="button" className="rly-kick" data-action="rallyKick" onClick={() => { clear(); link.kick(side, piece); }}>{t('rally.kick')}</button>
                    : <span className="rly-left" data-left={left}>{left}</span>)}
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </FieldScreen>
  );
}

/** 두 편의 King과 전투력 — 글 없이 그림과 수만. 한 편이 셋이 안 되면 전투력이 아직 없다 */
function Versus({ view }: { view: RallyLobbyView }): React.JSX.Element {
  const half = (side: Side): React.JSX.Element => {
    const king = view.seats.find((s) => s.side === side && s.piece === 'King')?.hero?.officer;
    return (
      <span className="rly-half" data-side={side} data-power={view.power[side] ?? ''}>
        {king ? <img className="f" src={portraitUrl(king)} alt="" /> : <img className="f none" src={pieceArtUrl('King', side === 'P1')} alt="King" />}
        <GameIcon name="stat-power-badge" label={t('raid.auto.power')} /><b>{view.power[side]?.toLocaleString('en-US') ?? '–'}</b>
      </span>
    );
  };
  return (
    <div className="rly-vs" data-field="rallyVs">
      {half('P1')}
      <span className="raid-vs-mid" aria-hidden="true"><img className="raid-vs-hit" src="duel/hit.png" alt="" /><img className="raid-vs-swords" src="icons/battle.png" alt="" /></span>
      {half('P2')}
    </div>
  );
}

/** 남의 카드 — 위에 그 도시, 가운데 장수(든 아이템은 보이기만), 교체도 열전도 없다 */
function Other({ seat, onHome, onBack }: { seat: RallySeatView; onHome: () => void; onBack: () => void }): React.JSX.Element {
  const [skill, setSkill] = useState(false);
  const [tactic, setTactic] = useState<string | null>(null);
  const { hero } = seat;
  const row = hero && officerRow(seat.cityName, hero.officer, hero.level, statsFrom(hero.entry.statPicks), hero.entry.tactics);
  const skillData = row?.uniqueSkillId ? skillById.get(row.uniqueSkillId) : undefined;
  const tacticData = tactic ? tacticById.get(tactic) : undefined;
  const item = hero?.entry.held ? itemById.get(hero.entry.held) : undefined;
  return (
    <FieldScreen place="rally" title={t('rally.info')} onHome={onHome}
      top={(
        <div className="rly-city" data-field="rallyCity" data-level={seat.cityLevel}>
          <img className="bi" src="icons/city/bld-palace.png" alt="" /><b>{seat.cityName}</b><CityLevelBadge level={seat.cityLevel} />
          <span className="w" data-field="wins"><img src="icons/record/rec-win.png" alt="" />{t('rally.wins', { n: seat.wins })}</span>
        </div>
      )}
      actions={<button className="btn wide" data-action="rallyBackToRoom" onClick={onBack}><span className="lbl">{t('tut.back')}</span></button>}
      layer={<>
        {skill && skillData && <SkillModal skill={skillData} onClose={() => setSkill(false)} />}
        {tacticData && <TacticModal tactic={tacticData} onClose={() => setTactic(null)} />}
      </>}
    >
      {row
        ? <div className="ofcard-back rly-card" data-officer={row.officer}>
            <OfficerCard row={row} onOpenSkill={() => setSkill(true)} onOpenTactic={setTactic}>
              <div className="rly-item" data-item={item?.id ?? ''}>
                {item ? <><ItemArt item={item} /><span><b>{pickMarketItemName(item)}</b><small>{pickMarketItemText(item)}</small></span></> : t('rally.noItem')}
              </div>
            </OfficerCard>
          </div>
        : <section className="place-panel fplace-mid"><p className="fplace-line">{t('rally.noHero')}</p></section>}
    </FieldScreen>
  );
}
