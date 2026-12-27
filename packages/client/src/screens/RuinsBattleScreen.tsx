/**
 * 옛 전장 — 전투와 결과 (2026-12-28). 판은 서버가 굳힌 `aiBattle`(`ruins`)로 세우고, 끝나면 내가 낸 의도만 보낸다
 * (`RaidBattleScreen`과 같은 걸음). 나는 북군(P2)이지만 자리가 정해진 지도라 판을 돌리지 않는다(`boardFlipFor`).
 *
 * 사람이 두는 것은 **내 장수 하나**다 — 같은 편 NPC와 상대는 AI가 둔다. 내 장수가 쓰러져도 판은 이어지고, 그때부터는
 * 차례를 안 기다리고 물러날 수 있다(`Playback.canLeave`).
 */
import { useEffect, useRef } from 'react';
import { RUINS_SIDE, aiBattleState } from '@samchess/meta';
import type { AiBattleState, PlayerProfile, RuinsReport, RuinsScoreParts } from '@samchess/meta';
import { bootBattle } from '../battle/boot.ts';
import { LocalTransport } from '../battle/transport.ts';
import { RaidIntentUploader } from '../meta/raid.ts';
import { settleRuinsOnServer } from '../meta/ruins.ts';
import { loadProfile } from '../meta/storage.ts';
import { t } from '../i18n/index.ts';
import { setOfficerAliases } from '../i18n/story.ts';
import { useLang } from '../i18n/useLang.ts';
import { tutorialMapUrl } from '../ui/art.ts';
import { BattleStage } from './BattleStage.tsx';
import { BigLine, ResultScroll } from './ResultScreen.tsx';
import type { ResultSheet } from './ResultScreen.tsx';
import { keepRuins } from './RuinsScreen.tsx';
import { Say } from './Steward.tsx';
import { ruinsAliases, ruinsStage } from './ruinsText.ts';

/** `report`가 없으면 서버가 결과를 못 받았거나 거절했다 — `error`가 그 말이다 */
export interface RuinsDone { report: RuinsReport | null; error: string | null }

export function RuinsBattleScreen({ profile, ai, onDone }: {
  profile: PlayerProfile; ai: AiBattleState; onDone: (profile: PlayerProfile, done: RuinsDone) => void;
}): React.JSX.Element {
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    const id = ai.ruins!.id;
    keepRuins(id);
    const saved = ai.intents ?? [];
    const opened = aiBattleState(ai);
    if (!opened.ok) { done.current(profile, { report: null, error: opened.reason }); return undefined; }
    setOfficerAliases(ruinsAliases(id));
    let uploader: RaidIntentUploader | null = null;
    const transport = new LocalTransport(opened.state, RUINS_SIDE, { intentLog: saved, onIntent: () => uploader?.push(), skipDeploy: true });
    uploader = new RaidIntentUploader(() => transport.getIntentLog(), saved.length, '/battle/ai-intents');

    const settle = async (): Promise<void> => {
      await uploader?.drain();
      try {
        const r = await settleRuinsOnServer(transport.getIntentLog());
        done.current(r.profile, { report: r.ruins ?? null, error: null });
      } catch (e) {
        const fresh = await loadProfile().catch(() => null);
        done.current(fresh ?? profile, { report: null, error: e instanceof Error ? e.message : String(e) });
      }
    };
    // 마지막 수가 판을 끝냈는데 정산 전에 끊겼다 — 띄울 판이 없으니 곧장 정산한다
    if (opened.state.phase === 'finished') { void settle(); return () => setOfficerAliases(null); }

    const map = ruinsStage(id).map;
    const handle = bootBattle({ transport, bgm: 'tutorialS', ...(map ? { boardMap: tutorialMapUrl(map) } : {}), onFinish: () => void settle() });
    return () => { uploader?.stop(); handle.destroy(); setOfficerAliases(null); };
    // 전투는 한 번 시작하면 끝까지 간다 — `BattleScreen`과 같다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <BattleStage />;
}

const PARTS: readonly (keyof RuinsScoreParts)[] = ['base', 'allies', 'speed', 'level', 'grade'];

/** 결과 — 이기면 「승 리」 · 점수 · 전공, 다음 장에 점수의 내역. 지면 「패 배」뿐이다(전공도 점수도 없다) */
export function RuinsResultScreen({ profile, report, error, onBack }: RuinsDone & { profile: PlayerProfile; onBack: () => void }): React.JSX.Element {
  useLang();
  const won = report?.won === true;
  const parts = report?.parts ?? null;
  const render = (page: 'title' | 'parts'): ResultSheet => (page === 'parts' && parts
    ? {
      beats: [
        <div key="rows" className="ruins-parts" data-field="ruinsParts">
          {PARTS.map((k) => <p key={k} data-part={k} data-n={parts[k]}><span>{t(`ruins.part.${k}`)}</span><b>{parts[k]}</b></p>)}
          <p className="sum" data-part="sum" data-n={report!.score}><span>{t('ruins.part.sum')}</span><b>{report!.score}</b></p>
        </div>,
      ],
    }
    : {
      beats: [
        <BigLine key="big" text={t(won ? 'result.big.win' : 'result.big.lose')} field="verdict" />,
        ...(won ? [
          <p key="score" className="brs-gain" data-field="ruinsScore" data-n={report!.score}>
            <img src="icons/record/rec-points.png" alt="" /><span className="k">{t('ruins.score')}</span> <b className="v">{report!.score}</b>
          </p>,
          ...(report!.best ? [<p key="best" className="brs-lede" data-field="ruinsBest">{t('ruins.best')}</p>] : []),
          ...(report!.merit > 0 ? [
            <p key="merit" className="brs-gain" data-field="gain-merit" data-n={report!.merit}>
              <img src="jungwon/merit.png" alt="" /><span className="k">{t('camp.merit')}</span> <b className="v">+{report!.merit}</b>
            </p>] : []),
        ] : []),
      ],
      extra: <Say text={error} who="army" level={profile.cityLevel} name="error" repeat />,
    });
  return (
    <ResultScroll
      bg={won ? 'win' : 'lose'}
      pages={parts ? ['title', 'parts'] as const : ['title'] as const}
      render={render}
      attrs={{ 'data-screen': 'ruinsResult', 'data-ruins': report?.id, 'data-won': won ? '1' : '0' }}
      acts={<button className="btn primary wide" data-action="ruinsBack" onClick={onBack}><span className="lbl">{t('ruins.back')}</span></button>}
    />
  );
}
