/**
 * 비무대 — 싸우기 전까지 (2026-12-28, `Design/중원_기획.md` §4-2). 규칙은 meta `arena.ts`, 방은 대전 서버의 `ArenaRoom`.
 * ```
 * 방 목록       방 12 / 50 · 들어갈 수 있는 방(누르면 물어본다) · [방 만들기]
 * 방 만들기     제목(비우면 「○○의 방」) · 군막에서 꾸린 내 부대 · [만들기]
 * 차례 정하기   양쪽이 마주 선 모습 · 내 차례 다섯 자리 · 참가자는 [준비], 방장은 [시작하기]
 * ```
 * 장수는 여기서 못 바꾼다 — 부대는 군막에서만 꾸린다. **상대의 차례도 누가 King인지도 서버가 안 보낸다.**
 * 방(`ArenaLink`)은 이 화면이 쥐고 있다가 싸움이 시작되면 넘긴다. 그 전에 화면을 떠나면 방에서도 나간다.
 */
import { useEffect, useRef, useState } from 'react';
import { campTeam, canEnterArena } from '@samchess/meta';
import type { ArenaLobbyView, ArenaRefusal, PlayerProfile } from '@samchess/meta';
import type { OfficerId } from '@samchess/rules';
import { ArenaError, ArenaLink } from '../battle/arenaLink.ts';
import { arenaRooms } from '../meta/arena.ts';
import { t } from '../i18n/index.ts';
import { reasonText } from '../i18n/reason.ts';
import { useLang } from '../i18n/useLang.ts';
import { FieldScreen } from './FieldScreen.tsx';
import { GameIcon } from './GameIcon.tsx';
import { LevelBadge } from './LevelBadge.tsx';
import { OfficerStand } from './OfficerArt.tsx';
import { MakeRoom, RoomList, roomName } from './FieldRooms.tsx';
import { Say } from './Steward.tsx';

/** 싸움에 서는 장수의 가장 많은 수 — 빈 자리는 실루엣이다 */
const SEATS = 5;

interface Props { profile: PlayerProfile; onHome: () => void; onBattle: (link: ArenaLink) => void }

export function ArenaScreen({ profile, onHome, onBattle }: Props): React.JSX.Element {
  useLang();
  const [making, setMaking] = useState(false);
  const [link, setLink] = useState<ArenaLink | null>(null);
  const [view, setView] = useState<ArenaLobbyView | null>(null);
  /** 무관이 할 말 — 거절 · 닫힌 방 */
  const [why, setWhy] = useState<ArenaRefusal | null>(null);
  const [busy, setBusy] = useState(false);
  const held = useRef<ArenaLink | null>(null);
  const alive = useRef(true);
  const go = useRef(onBattle);
  go.current = onBattle;
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; held.current?.leave(); };
  }, []);

  const enter = (open: () => Promise<ArenaLink>): void => {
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

  const say = <Say text={why && reasonText(why)} who="army" level={profile.cityLevel} name="arenaNote" repeat />;
  if (link && view) return <Lobby link={link} view={view} say={say} onHome={onHome} clear={() => setWhy(null)} />;
  const room = { place: 'arena', profile, busy, say, can: canEnterArena(profile), pull: arenaRooms, onHome } as const;
  if (making) {
    const team = campTeam(profile);
    return <MakeRoom {...room} heading={t('arena.team')} grain={team.length} members={team} onMake={(title) => enter(() => ArenaLink.create(title))} onBack={() => setMaking(false)} />;
  }
  return (
    <RoomList {...room} onMake={() => { setWhy(null); setMaking(true); }} onJoin={(id) => enter(() => ArenaLink.join(id))}
      count={(r) => t('arena.size', { n: r.size })}
      note={(r) => <small className="p"><GameIcon name="stat-power-badge" label={t('raid.auto.power')} />{r.power}</small>} />
  );
}

/** 마주 선 한쪽 — 나는 W, 상대는 M 대형. 서는 자리는 차례와 무관하다(이름 순) */
function Side({ mine, cityName, power, members }: {
  mine: boolean; cityName: string; power: number; members: readonly { officer: OfficerId; level: number }[];
}): React.JSX.Element {
  const shown = [...members].sort((a, b) => (a.officer < b.officer ? -1 : 1));
  return (
    <div className={`raid-vs-side ${mine ? 'ally' : 'foe'}`} data-n={shown.length}>
      <div className="raid-vs-stands arena-stands" style={{ '--n': shown.length } as React.CSSProperties}>
        {shown.map((m, i) => (
          <span key={m.officer} className="arena-unit" data-officer={m.officer} data-low={(i % 2 === 1) === mine ? '1' : '0'} style={{ '--i': i } as React.CSSProperties}>
            <span className={mine ? undefined : 'raid-vs-flip'}><OfficerStand officer={m.officer} className="raid-vs-stand" /></span>
            <LevelBadge level={m.level} />
          </span>
        ))}
      </div>
      <div className="raid-vs-line"><p className="raid-vs-cap"><span className="who">{cityName}</span></p></div>
      <p className="raid-vs-pow" data-power={power}><GameIcon name="stat-power-badge" label={t('raid.auto.power')} /><span className="raid-vs-pow-n">{power}</span></p>
    </div>
  );
}

function Lobby({ link, view, say, onHome, clear }: {
  link: ArenaLink; view: ArenaLobbyView; say: React.ReactNode; onHome: () => void; clear: () => void;
}): React.JSX.Element {
  const [starting, setStarting] = useState(false);
  // 시작을 거절당하면 새 대기실 통이나 말이 온다 — 단추를 다시 살린다
  useEffect(() => setStarting(false), [view, say]);
  const { mine, foe, host, ready, gap } = view;
  const line = mine.members;
  const locked = starting || (!host && ready);
  const swap = (i: number): void => {
    clear();
    const next = line.map((m) => m.officer);
    [next[i], next[i + 1]] = [next[i + 1]!, next[i]!];
    link.order(next);
  };
  const canStart = foe !== null && ready && !gap;
  return (
    <FieldScreen place="arena" title={roomName(view.title, view.hostCity)} onHome={onHome}
      layer={<>{say}<Say text={gap ? t('arena.gap') : null} who="army" name="arenaGap" /></>}
      actions={host
        ? <button className="btn wide primary" data-action="arenaStart" disabled={!canStart || starting} onClick={() => { clear(); setStarting(true); link.start(); }}>
            <span className="lbl">{t(ready || !foe ? 'arena.start' : 'arena.foeNotReady')}</span>
          </button>
        : <button className="btn wide primary" data-action="arenaReady" disabled={ready} onClick={() => { clear(); link.ready(); }}>
            <span className="lbl">{t(ready ? 'arena.waiting' : 'arena.ready')}</span>
          </button>}
    >
      <div className="rdp-top arena-vs" data-field="arenaLobby" data-host={host ? '1' : '0'} data-ready={ready ? '1' : '0'} data-foe={foe ? '1' : '0'}>
        <div className="raid-vs" data-clash="0">
          <Side mine cityName={mine.cityName} power={mine.power} members={mine.members} />
          <div className="raid-vs-mid" aria-hidden="true">
            <img className="raid-vs-hit" src="duel/hit.png" alt="" />
            <img className="raid-vs-swords" src="icons/battle.png" alt="" />
          </div>
          {foe
            ? <Side mine={false} cityName={foe.cityName} power={foe.power} members={foe.members} />
            : <div className="raid-vs-side foe" data-n="0"><p className="arena-nofoe">{t('arena.noFoe')}</p></div>}
        </div>
      </div>
      <section className="place-panel arena-line" data-field="arenaOrder" data-locked={locked ? '1' : '0'}>
        <h3>{t('arena.order')}</h3>
        <div className="arena-seats">
          {Array.from({ length: SEATS }, (_, i) => {
            const m = line[i];
            return (
              <div key={i} className="arena-seat" data-seat={i + 1} data-officer={m?.officer} data-empty={m ? undefined : '1'}>
                <span className="no" style={{ backgroundPositionX: `${i * 25}%` }} />
                <OfficerStand officer={m?.officer ?? line[0]!.officer} />
              </div>
            );
          })}
          {/* 맨 나중은 King 자리다 — 거기에는 바꾸는 단추가 없다 */}
          {line.slice(0, -2).map((m, i) => (
            <button key={i} type="button" className="arena-swap" data-swap={i + 1} aria-label={t('arena.swap')} title={t('arena.swap')} disabled={locked}
              style={{ '--i': i } as React.CSSProperties} onClick={() => swap(i)}><img src="icons/mark/mk-swap.png" alt="" /></button>
          ))}
        </div>
      </section>
      <p className="arena-out">{t('arena.note.stay')}<br />{t('arena.note.hidden')}</p>
    </FieldScreen>
  );
}
