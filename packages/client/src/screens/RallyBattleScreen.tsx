/**
 * 영웅결집 — 싸움과 결과 (2026-12-28). 판정은 전부 방이 하고, 나는 **내 장수 하나**만 둔다(판에 `solo`가 실려 온다).
 *
 * 방의 사정(차례를 빼앗긴 경고 · AI가 잇거나 돌아온 장수)은 판 위에 짧은 글로 뜬다. 나가기는 언제든 된다 — 물음이 까닭을 다 말하므로 결과 화면 없이 방 목록으로 간다.
 */
import { useEffect, useRef, useState } from 'react';
import { waveDays } from '@samchess/meta';
import type { PlayerProfile, RallyHand } from '@samchess/meta';
import type { BattleState, OfficerId } from '@samchess/rules';
import { bootBattle } from '../battle/boot.ts';
import type { RallyLink } from '../battle/rallyLink.ts';
import type { RoomClose } from '../battle/transport.ts';
import { loadProfile } from '../meta/storage.ts';
import { t } from '../i18n/index.ts';
import { pickOfficerNameById } from '../i18n/story.ts';
import { useLang } from '../i18n/useLang.ts';
import { BattleStage } from './BattleStage.tsx';
import { OfficerStand } from './OfficerArt.tsx';
import { BigLine, ResultScroll } from './ResultScreen.tsx';

export interface RallyDone { how: 'win' | 'lose' | 'draw' | 'void' | 'kicked'; time: number; merit: number; close: RoomClose['reason'] | null }

const CUT_MS = 2200;
const TOAST_MS = 4500;
const SETTLE_WAIT_MS = 10_000;

export function RallyBattleScreen({ profile, link, onDone }: {
  profile: PlayerProfile; link: RallyLink;
  /** `null`이면 스스로 나왔다 */
  onDone: (profile: PlayerProfile, done: RallyDone | null) => void;
}): React.JSX.Element {
  useLang();
  const done = useRef(onDone);
  done.current = onDone;
  const fight = link.fight!;
  const solo = fight.initial.solo!;
  const officerOf = (unit: string): OfficerId => fight.initial.units[unit as typeof solo]!.officer;
  const [cut, setCut] = useState(fight.initial.phase === 'scout');
  const [toasts, setToasts] = useState<{ id: number; text: string; warn: boolean }[]>([]);

  useEffect(() => {
    let on = true;
    let ended = false;
    const timers: number[] = [];
    let last: readonly RallyHand[] = link.hands;
    let seq = 0;
    const toast = (text: string, warn = false): void => {
      const id = ++seq;
      setToasts((all) => [...all.slice(-2), { id, text, warn }]);
      timers.push(window.setTimeout(() => setToasts((all) => all.filter((x) => x.id !== id)), TOAST_MS));
    };
    const finish = async (how: RallyDone['how'] | null, state: BattleState, close: RoomClose | null): Promise<void> => {
      if (ended) return;
      ended = true;
      const merit = how === null ? 0 : await link.waitForSettled(SETTLE_WAIT_MS);
      const fresh = await loadProfile().catch(() => null);
      link.leave();
      if (on) done.current(fresh ?? profile, how && { how, time: state.time, merit: merit ?? 0, close: close?.reason ?? null });
    };
    const settle = (state: BattleState, close: RoomClose | null): void => {
      const c = close ?? link.closed;
      void finish(c ? 'void' : state.winner === null ? 'draw' : state.winner === fight.humanSide ? 'win' : 'lose', state, c);
    };
    link.hooks = {
      ...link.hooks,
      onQuit: () => void finish(null, fight.initial, null),
      onKicked: () => void finish('kicked', fight.initial, null),
      onHands: (hands) => {
        for (const h of hands) {
          const was = last.find((x) => x.unit === h.unit);
          if (h.warned && !was?.warned) toast(h.unit === solo ? t('rally.warned') : t('rally.warnedOther', { name: pickOfficerNameById(officerOf(h.unit), '') }), h.unit === solo);
          if (h.unit !== solo && h.ai !== was?.ai && was) toast(t(h.ai ? 'rally.aiOn' : 'rally.aiOff', { name: pickOfficerNameById(officerOf(h.unit), '') }));
        }
        last = hands;
      },
    };
    if (fight.initial.phase === 'finished') { settle(fight.initial, link.closed); return () => { on = false; }; }
    const handle = bootBattle({
      transport: fight, bgm: 'siege',
      sideNames: { P1: t('battle.army.P1'), P2: t('battle.army.P2') },
      onShown: () => { timers.push(window.setTimeout(() => setCut(false), CUT_MS)); },
      onFinish: settle,
    });
    return () => { on = false; for (const id of timers) window.clearTimeout(id); handle.destroy(); };
    // 전투는 한 번 시작하면 끝까지 간다 — `BattleScreen`과 같다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      <BattleStage />
      <div className="rly-toasts" data-field="rallyToasts" aria-live="polite">
        {toasts.map((x) => <p key={x.id} data-warn={x.warn ? '1' : '0'}>{x.text.replace(/([.。])\s*(?=\S)/, '$1\n')}</p>)}
      </div>
      {cut && (
        <div className="waves-cut arena-cut" data-rally-cut={solo}>
          <b>{t(`battle.army.${fight.humanSide}`)}</b>
          <div className="arena-cut-row"><OfficerStand officer={officerOf(solo)} /></div>
          <p>{t('ruins.mine')} <strong>{pickOfficerNameById(officerOf(solo), '')}</strong></p>
        </div>
      )}
    </>
  );
}

export function RallyResultScreen({ how, time, merit, close, onBack }: RallyDone & { onBack: () => void }): React.JSX.Element {
  useLang();
  return (
    <ResultScroll
      bg={how === 'win' ? 'win' : 'lose'}
      pages={['title'] as const}
      render={() => ({
        beats: how === 'void' ? [
          <BigLine key="big" text={t('result.void')} max={9} field="verdict" />,
          // 여기서 접히는 까닭은 둘이다 — 모두 사라졌거나(「상대」가 아니다) 점검이다
          <p key="why" className="brs-lede" data-field="voidWhy">{t(close === 'maintenance' ? 'result.void.maintenance' : 'rally.allGone')}</p>,
          <p key="back" className="brs-lede" data-field="refunded">{t('arena.refunded')}</p>,
        ] : how === 'kicked' ? [
          <BigLine key="big" text={t('rally.kicked')} max={9} field="verdict" />,
          <p key="why" className="brs-lede" data-field="kickedWhy">{t('rally.kicked.why')}</p>,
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
      attrs={{ 'data-screen': 'rallyResult', 'data-how': how }}
      acts={<button className="btn primary wide" data-action="rallyBack" onClick={onBack}><span className="lbl">{t('rally.back')}</span></button>}
    />
  );
}
