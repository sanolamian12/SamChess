/**
 * 방어 기록 리플레이 (2026-10-28, GDD §8.8 단계 5 — 2026-11-20에 걷었다가 2026-12-17 머리 줄의 방어 기록 팝업과 함께 되살렸다) — 전투 무대(`BattleStage`)를 그대로 쓰고 판정 주체만 `ReplayTransport`다.
 *
 * 사람이 없는 관전이라 [나가기]가 없다 — 그 자리(머리 줄)에 [목록으로](`.dfr-bar`)가 서고, 끝나면 판 가운데로 옮겨 한 줄과 함께 선다.
 * **정산이 없다** — 판이 끝나도 결과 화면으로 가지 않고 그 판이 「판이 끝났습니다」를 말한다. 공격자가 자리를 떠 기록이 끊긴 판은
 * 그 자리에서 멈추고 「공격자가 자리를 떴습니다」(기획자 확정 — 둔 데까지).
 * 스모크는 `window.__replay`(지금 상태 · 다 썼는가)를 서버 재생과 견준다.
 */

import { useEffect, useState } from 'react';
import type { DefenseReplayData } from '@samchess/meta';
import type { Side } from '@samchess/rules';
import { bootBattle } from '../battle/boot.ts';
import { ReplayTransport } from '../battle/replayTransport.ts';
import type { DefenseReplay } from '../battle/replayTransport.ts';
import { BattleStage } from './BattleStage.tsx';
import { t } from '../i18n/index.ts';
import { useLang } from '../i18n/useLang.ts';

export function DefenseReplayScreen({ data, names, onBack }: { data: DefenseReplayData; names: Record<Side, string>; onBack: () => void }): React.JSX.Element {
  useLang();
  const [end, setEnd] = useState<'finished' | 'cut' | null>(null);

  useEffect(() => {
    const rec: DefenseReplay = {
      seed: data.seed,
      entries: data.replay.entries as DefenseReplay['entries'],
      deploy: data.replay.deploy as DefenseReplay['deploy'],
      intents: data.replay.intents as DefenseReplay['intents'],
      ...(data.replay.scenario ? { scenario: data.replay.scenario } : {}),
      ...(data.replay.policy ? { policy: data.replay.policy as NonNullable<DefenseReplay['policy']> } : {}),
    };
    const transport = new ReplayTransport(rec, () => setEnd('cut'));
    (window as unknown as { __replay?: ReplayTransport }).__replay = transport;
    // 방어 기록은 공성전의 판이다 — 곡도 공성전
    const handle = bootBattle({ transport, bgm: 'siege', sideNames: names, onFinish: () => setEnd('finished') });
    return () => { handle.destroy(); delete (window as unknown as { __replay?: ReplayTransport }).__replay; };
    // 판은 한 번 띄우면 끝까지 간다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      <BattleStage />
      <div className="dfr-bar" data-screen="defenseReplay" data-end={end ?? ''}>
        {end && <p className="dfr-end" data-field="replayEnd">{t(end === 'finished' ? 'defense.replay.done' : 'defense.replay.cut')}</p>}
        {end ? <button className="btn primary" data-action="replayBack" onClick={onBack}>{t('defense.replay.back')}</button> : (
          <button className="head-tool" data-action="replayBack" aria-label={t('defense.replay.back')} title={t('defense.replay.back')} onClick={onBack}>
            <img src="icons/mark/mk-logout.png" alt="" />
          </button>
        )}
      </div>
    </>
  );
}
