/**
 * 방어 기록 리플레이 (2026-10-28, GDD §8.8 단계 5 — 2026-11-20에 걷었다가 2026-12-17 머리 줄의 방어 기록 팝업과 함께 되살렸다) — 전투 무대(`BattleStage`)를 그대로 쓰고 판정 주체만 `ReplayTransport`다.
 *
 * 사람이 없는 관전이라 [나가기]가 없다 — 그 자리(머리 줄)에 [목록으로](`.dfr-bar`)가 서고, 끝나면 판 가운데로 옮겨 한 줄과 함께 선다.
 * **정산이 없다** — 판이 끝나도 결과 화면으로 가지 않고 그 판이 「판이 끝났습니다」를 말한다. 공격자가 자리를 떠 기록이 끊긴 판은
 * 그 자리에서 멈추고 「공격자가 자리를 떴습니다」(기획자 확정 — 둔 데까지).
 *
 * **머리 줄의 단추 셋** (2026-12-17 기획자) — 나가기 문 왼쪽에 [◀◀] · [자동 재생] · [▶▶]. 빨리 감기가 아니다. 가운데가 켜져 있으면 판이 저절로
 * 흐르고(양옆은 꺼진다), 누르면 잿빛이 되며 멈춘다 — 그때만 양옆이 켜져 **한 수씩** 놓아 본다(바둑 해설처럼, 움직임 없이 장면만 갈린다).
 * 다시 누르면 서 있던 수의 다음부터 흐른다. 끝난 판도 ◀◀로 되짚어 본다. 무엇이 「한 수」인지는 `ReplayTransport`가, 그리기는 `BattleScene.showStill`이 안다.
 * 스모크는 `window.__replay`(지금 상태 · 다 썼는가)를 서버 재생과 견준다.
 */

import { useEffect, useRef, useState } from 'react';
import type { DefenseReplayData } from '@samchess/meta';
import type { Side } from '@samchess/rules';
import { bootBattle } from '../battle/boot.ts';
import type { BattleScene } from '../battle/BattleScene.ts';
import { ReplayTransport } from '../battle/replayTransport.ts';
import type { DefenseReplay, StillFrame } from '../battle/replayTransport.ts';
import { BattleStage } from './BattleStage.tsx';
import { t } from '../i18n/index.ts';
import { useLang } from '../i18n/useLang.ts';

export function DefenseReplayScreen({ data, names, onBack }: { data: DefenseReplayData; names: Record<Side, string>; onBack: () => void }): React.JSX.Element {
  useLang();
  const [end, setEnd] = useState<'finished' | 'cut' | null>(null);
  /** 저절로 흐르는가 — 끝에 닿으면 저절로 꺼진다 */
  const [playing, setPlaying] = useState(true);
  /** 첫 장면이 섰는가 — 그 전에는 단추가 꺼져 있다 */
  const [shown, setShown] = useState(false);
  const [can, setCan] = useState({ back: false, forward: false });
  const live = useRef<{ transport: ReplayTransport; scene: () => BattleScene | null } | null>(null);

  useEffect(() => {
    const rec: DefenseReplay = {
      seed: data.seed,
      entries: data.replay.entries as DefenseReplay['entries'],
      deploy: data.replay.deploy as DefenseReplay['deploy'],
      intents: data.replay.intents as DefenseReplay['intents'],
      ...(data.replay.scenario ? { scenario: data.replay.scenario } : {}),
      ...(data.replay.policy ? { policy: data.replay.policy as NonNullable<DefenseReplay['policy']> } : {}),
    };
    const transport = new ReplayTransport(rec, () => finish('cut'));
    (window as unknown as { __replay?: ReplayTransport }).__replay = transport;
    // 방어 기록은 공성전의 판이다 — 곡도 공성전
    const handle = bootBattle({ transport, bgm: 'siege', sideNames: names, onFinish: () => finish('finished'), onShown: () => setShown(true) });
    live.current = { transport, scene: () => handle.game.scene.getScene('battle') as BattleScene | null };
    return () => { live.current = null; handle.destroy(); delete (window as unknown as { __replay?: ReplayTransport }).__replay; };
    // 판은 한 번 띄우면 끝까지 간다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** 저절로 흐르다 끝에 닿았다 */
  function finish(how: 'finished' | 'cut'): void {
    setEnd(how);
    setPlaying(false);
    setCan({ back: live.current?.transport.canBack ?? false, forward: false });
  }

  /** 멈춘 장면을 세운다 — 끝 팝업이 떠 있었으면 걷힌다 */
  function still(frame: StillFrame | null | undefined): void {
    const it = live.current;
    const scene = it?.scene();
    if (!it || !scene || !frame) return;
    scene.showStill(frame);
    setEnd(null);
    setPlaying(false);
    setCan({ back: it.transport.canBack, forward: it.transport.canForward });
  }

  function toggle(): void {
    if (playing) { still(live.current?.transport.pause()); return; }
    live.current?.scene()?.resumeFromStill();
    setPlaying(true);
  }

  return (
    <>
      <BattleStage />
      <div className="dfr-bar" data-screen="defenseReplay" data-end={end ?? ''} data-playing={playing ? '1' : '0'}>
        <button className="head-tool dfr-step dfr-prev" data-action="replayPrev" aria-label={t('defense.replay.prev')} title={t('defense.replay.prev')}
          disabled={playing || !can.back} onClick={() => still(live.current?.transport.back())}>
          <img src="ui/turn/chevron.png" alt="" draggable={false} />
        </button>
        <button className="head-tool dfr-auto" data-action="replayAuto" aria-pressed={playing} aria-label={t('defense.replay.auto')} title={t('defense.replay.auto')}
          disabled={!shown || (!playing && !can.forward)} onClick={toggle}>
          <img src="icons/control/skill-preview.png" alt="" draggable={false} />
        </button>
        <button className="head-tool dfr-step dfr-next" data-action="replayNext" aria-label={t('defense.replay.next')} title={t('defense.replay.next')}
          disabled={playing || !can.forward} onClick={() => still(live.current?.transport.forward())}>
          <img src="ui/turn/chevron.png" alt="" draggable={false} />
        </button>
        {!end && (
          <button className="head-tool" data-action="replayBack" aria-label={t('defense.replay.back')} title={t('defense.replay.back')} onClick={onBack}>
            <img src="icons/mark/mk-logout.png" alt="" />
          </button>
        )}
      </div>
      {end && (
        <div className="dfr-done">
          <p className="dfr-end" data-field="replayEnd">{t(end === 'finished' ? 'defense.replay.done' : 'defense.replay.cut')}</p>
          <button className="btn primary" data-action="replayBack" onClick={onBack}>{t('defense.replay.back')}</button>
        </div>
      )}
    </>
  );
}
