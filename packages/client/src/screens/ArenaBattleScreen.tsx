/**
 * 비무대 — 연승전과 결과 (2026-12-28). 싸움마다 판이 새로 서므로 배수진처럼 **무대째 갈아 끼우고**, 사이는 「다음 싸움」 장면이 덮는다.
 *
 * 판정은 전부 방이 한다. 화면은 싸움 하나가 끝나면 방의 다음 싸움을 기다리고(`ArenaLink.next`), 마지막이면 정산(전공)을 듣고 계정을 다시 읽는다.
 */
import { useEffect, useRef, useState } from 'react';
import { arenaLeft, arenaResult, arenaTime } from '@samchess/rules';
import type { BattleState, Side } from '@samchess/rules';
import { waveDays } from '@samchess/meta';
import type { PlayerProfile } from '@samchess/meta';
import { bootBattle } from '../battle/boot.ts';
import type { ArenaBout, ArenaLink } from '../battle/arenaLink.ts';
import type { RoomClose } from '../battle/transport.ts';
import { loadProfile } from '../meta/storage.ts';
import { t } from '../i18n/index.ts';
import { useLang } from '../i18n/useLang.ts';
import { BattleStage } from './BattleStage.tsx';
import { OfficerStand } from './OfficerArt.tsx';
import { BigLine, ResultScroll } from './ResultScreen.tsx';

export interface ArenaDone { how: 'win' | 'lose' | 'draw' | 'void'; time: number; merit: number; close: RoomClose['reason'] | null }

/** 「n번째 싸움」 장면이 적어도 이만큼은 선다 */
const CUT_MIN_MS = 1800;
const SETTLE_WAIT_MS = 10_000;

export function ArenaBattleScreen({ profile, link, onDone }: {
  profile: PlayerProfile; link: ArenaLink; onDone: (profile: PlayerProfile, done: ArenaDone) => void;
}): React.JSX.Element | null {
  useLang();
  const done = useRef(onDone);
  done.current = onDone;
  const [bout, setBout] = useState<ArenaBout | null>(link.current);
  /** 덮는 장면 — `next`는 앞 싸움이 끝나고 다음을 기다리는 동안 */
  const [cut, setCut] = useState<'bout' | 'next' | null>('bout');

  useEffect(() => {
    if (!bout) return undefined;
    let on = true;
    let timer = 0;
    const settle = async (state: BattleState, close: RoomClose | null): Promise<void> => {
      const r = close ? null : arenaResult(state);
      const how = !r ? 'void' : r.winner === null ? 'draw' : r.winner === bout.humanSide ? 'win' : 'lose';
      const merit = await link.waitForSettled(SETTLE_WAIT_MS);
      const fresh = await loadProfile().catch(() => null);
      link.leave();
      if (on) done.current(fresh ?? profile, { how, time: arenaTime(state), merit: merit ?? 0, close: close?.reason ?? null });
    };
    const follow = (state: BattleState, close: RoomClose | null): void => {
      if (close || link.closed || arenaResult(state)) { void settle(state, close ?? link.closed); return; }
      setCut('next');
      void link.next(bout.n).then((next) => {
        if (!on) return;
        // 다음이 없다 — 접혔으면 무효이고, 끊긴 것이면 `App`이 다시 붙는다
        if (next) { setCut('bout'); setBout(next); } else if (link.closed) void settle(state, link.closed);
      });
    };
    // 끝난 싸움에 다시 붙었다(싸움 사이에 끊겼다) — 띄울 판이 없으니 곧장 다음으로
    if (bout.initial.phase === 'finished') { follow(bout.initial, link.closed); return () => { on = false; }; }

    const since = performance.now();
    const foeSide: Side = bout.humanSide === 'P1' ? 'P2' : 'P1';
    const handle = bootBattle({
      transport: bout, bgm: 'siege',
      sideNames: { [bout.humanSide]: profile.cityName, ...(link.foe ? { [foeSide]: link.foe.cityName } : {}) },
      onShown: () => { timer = window.setTimeout(() => setCut(null), Math.max(0, CUT_MIN_MS - (performance.now() - since))); },
      onFinish: follow,
    });
    return () => { on = false; window.clearTimeout(timer); handle.destroy(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bout]);

  if (!bout) return null;
  return (
    <>
      <BattleStage key={bout.n} />
      {cut === 'bout' && bout.initial.phase !== 'finished' && <BoutCut bout={bout} />}
      {cut === 'next' && <div className="waves-cut" data-bout="next"><img src="icons/battle.png" alt="" /><b>{t('arena.next')}</b></div>}
    </>
  );
}

/** 싸움이 설 때의 장면 — 마주 선 두 장수와 양쪽에 남은 수(지금 나온 장수도 센다) */
function BoutCut({ bout }: { bout: ArenaBout }): React.JSX.Element {
  const { initial, humanSide, n } = bout;
  const foeSide: Side = humanSide === 'P1' ? 'P2' : 'P1';
  const left = arenaLeft(initial);
  const who = (side: Side): string => Object.values(initial.units).find((u) => u.side === side)!.officer;
  return (
    <div className="waves-cut arena-cut" data-bout={n}>
      <b>{t('arena.bout', { n })}</b>
      <div className="arena-cut-row">
        <OfficerStand officer={who(humanSide)} />
        <img src="icons/battle.png" alt="" />
        <span className="raid-vs-flip"><OfficerStand officer={who(foeSide)} /></span>
      </div>
      <p data-field="left">{t('arena.left')} <strong>{left[humanSide]} : {left[foeSide]}</strong></p>
    </div>
  );
}

export function ArenaResultScreen({ how, time, merit, close, onBack }: ArenaDone & { onBack: () => void }): React.JSX.Element {
  useLang();
  return (
    <ResultScroll
      bg={how === 'win' ? 'win' : 'lose'}
      pages={['title'] as const}
      render={() => ({
        beats: how === 'void' ? [
          <BigLine key="big" text={t('result.void')} max={9} field="verdict" />,
          <p key="why" className="brs-lede" data-field="voidWhy">{t(`result.void.${close ?? 'left'}`)}</p>,
          <p key="back" className="brs-lede" data-field="refunded">{t('arena.refunded')}</p>,
        ] : [
          <BigLine key="big" text={t(`result.big.${how}`)} field="verdict" />,
          <p key="days" className="brs-gain" data-field="arenaDays" data-n={time}>
            <img src="ui/gi/days.png" alt="" /><span className="k">{t('waves.days')}</span> <b className="v">{waveDays(time)}</b>
          </p>,
          ...(merit > 0 ? [
            <p key="merit" className="brs-gain" data-field="gain-merit" data-n={merit}>
              <img src="jungwon/merit.png" alt="" /><span className="k">{t('camp.merit')}</span> <b className="v">+{merit}</b>
            </p>] : []),
        ],
      })}
      attrs={{ 'data-screen': 'arenaResult', 'data-how': how }}
      acts={<button className="btn primary wide" data-action="arenaBack" onClick={onBack}><span className="lbl">{t('arena.back')}</span></button>}
    />
  );
}
