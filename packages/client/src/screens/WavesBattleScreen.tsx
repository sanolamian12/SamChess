/**
 * 배수진 — 전투와 결과 (2026-12-28). 서버가 굳힌 `aiBattle`(`waves`)로 첫 Wave를 세우고, 넘길 때마다 다음 판을 세워 잇는다.
 *
 * **Wave마다 전투 화면을 새로 띄운다** — 판의 장수가 통째로 바뀌므로 무대(`BattleStage`)째 갈고, 그 사이는 「Wave n」 장면이 덮는다.
 * 사람이 낸 의도는 Wave를 넘어 **한 줄로** 이어진다(서버의 재생이 그렇게 읽는다) — 새 판정 주체에 앞의 기록을 그대로 넘긴다.
 * 마지막에 한 번만 정산한다. 물러나도 넘긴 Wave만큼은 받는다.
 */
import { useEffect, useRef, useState } from 'react';
import { followWave, aiBattleState, waveDays } from '@samchess/meta';
import type { AiBattleState, PlayerProfile, WavesReport } from '@samchess/meta';
import type { BattleState, Intent } from '@samchess/rules';
import { bootBattle } from '../battle/boot.ts';
import { LocalTransport } from '../battle/transport.ts';
import { RaidIntentUploader } from '../meta/raid.ts';
import { loadProfile } from '../meta/storage.ts';
import { settleWavesOnServer } from '../meta/waves.ts';
import { t } from '../i18n/index.ts';
import { useLang } from '../i18n/useLang.ts';
import { BattleStage } from './BattleStage.tsx';
import { BigLine, ResultScroll } from './ResultScreen.tsx';
import { Say } from './Steward.tsx';

/** `report`가 없으면 서버가 결과를 못 받았거나 거절했다 — `error`가 그 말이다 */
export interface WavesDone { report: WavesReport | null; error: string | null }

/** 「Wave n」 장면이 적어도 이만큼은 선다 — 판이 먼저 떠도 읽을 틈을 준다 */
const CUT_MIN_MS = 1500;

export function WavesBattleScreen({ profile, ai, onDone }: {
  profile: PlayerProfile; ai: AiBattleState; onDone: (profile: PlayerProfile, done: WavesDone) => void;
}): React.JSX.Element | null {
  useLang();
  const done = useRef(onDone);
  done.current = onDone;
  const [opened] = useState(() => aiBattleState(ai));
  const [stage, setStage] = useState<BattleState | null>(opened.ok ? opened.state : null);
  const [cut, setCut] = useState(true);
  /** 지금까지 낸 의도 — Wave가 바뀌어도 이어진다 */
  const log = useRef<() => readonly Intent[]>(() => ai.intents ?? []);
  const uploader = useRef<RaidIntentUploader | null>(null);

  useEffect(() => {
    if (!opened.ok) { done.current(profile, { report: null, error: opened.reason }); return undefined; }
    const up = new RaidIntentUploader(() => log.current(), (ai.intents ?? []).length, '/battle/ai-intents');
    uploader.current = up;
    return () => up.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!stage) return undefined;
    const settle = async (): Promise<void> => {
      await uploader.current?.drain();
      try {
        const r = await settleWavesOnServer(log.current());
        done.current(r.profile, { report: r.waves ?? null, error: null });
      } catch (e) {
        const fresh = await loadProfile().catch(() => null);
        done.current(fresh ?? profile, { report: null, error: e instanceof Error ? e.message : String(e) });
      }
    };
    // 마지막 수가 판을 끝냈는데 정산 전에 끊겼다 — 띄울 판이 없으니 곧장 정산한다
    if (stage.phase === 'finished') { void settle(); return undefined; }

    const transport = new LocalTransport(stage, 'P1', { intentLog: log.current(), onIntent: () => uploader.current?.push() });
    log.current = () => transport.getIntentLog();
    const since = performance.now();
    let timer = 0;
    const handle = bootBattle({
      transport, bgm: 'siege',
      onShown: () => { timer = window.setTimeout(() => setCut(false), Math.max(0, CUT_MIN_MS - (performance.now() - since))); },
      onFinish: (state) => {
        const next = followWave(ai.waves!.month, state, ai.entries!);
        if (next) { setCut(true); setStage(next); } else void settle();
      },
    });
    return () => { window.clearTimeout(timer); handle.destroy(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage]);

  if (!stage) return null;
  const n = stage.wave!.n;
  return (
    <>
      <BattleStage key={n} />
      {cut && stage.phase !== 'finished' && (
        <div className="waves-cut" data-wave={n}><img src="jungwon/wave.png" alt="" /><b>Wave {n}</b></div>
      )}
    </>
  );
}

/** 결과 — 넘긴 Wave · 날짜 · 최고 기록 · 전공. 하나도 못 넘겼으면 그 말뿐이다 */
export function WavesResultScreen({ profile, report, error, onBack }: WavesDone & { profile: PlayerProfile; onBack: () => void }): React.JSX.Element {
  useLang();
  const got = (report?.waves ?? 0) > 0 ? report! : null;
  return (
    <ResultScroll
      bg={got ? 'win' : 'lose'}
      pages={['title'] as const}
      render={() => ({
        beats: [
          <BigLine key="big" text={got ? `Wave ${got.waves}` : t('result.big.lose')} field="verdict" />,
          ...(report && !got ? [<p key="none" className="brs-lede" data-field="wavesNone">{t('waves.clearedNone')}</p>] : []),
          ...(got ? [
            <p key="days" className="brs-gain" data-field="wavesDays" data-n={got.time}>
              <img src="ui/gi/days.png" alt="" /><span className="k">{t('waves.days')}</span> <b className="v">{waveDays(got.time)}</b>
            </p>,
            ...(got.best ? [<p key="best" className="brs-lede" data-field="wavesBest">{t('waves.best')}</p>] : []),
            ...(got.merit > 0 ? [
              <p key="merit" className="brs-gain" data-field="gain-merit" data-n={got.merit}>
                <img src="jungwon/merit.png" alt="" /><span className="k">{t('camp.merit')}</span> <b className="v">+{got.merit}</b>
              </p>] : []),
          ] : []),
        ],
        extra: <Say text={error} who="army" level={profile.cityLevel} name="error" repeat />,
      })}
      attrs={{ 'data-screen': 'wavesResult', 'data-waves': String(report?.waves ?? 0) }}
      acts={<button className="btn primary wide" data-action="wavesBack" onClick={onBack}><span className="lbl">{t('waves.back')}</span></button>}
    />
  );
}
