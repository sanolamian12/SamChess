/**
 * 튜토리얼 판을 로그인 없이 보는 통로 — `?tutorial=basic-1` (`basic-2` · `basic-3` · 판이 선 S급 `s-jo-jo` · `s-yeo-po` …).
 *
 * `?demo=1`(DemoBattle)과 같은 결이다 — 계정 · 서버 없이 판과 안내 층만 띄운다. 완료는 서버에 안 적고
 * 새 계정 하나를 돌려준 셈 치며, 이기면 승리 두루마리(`TutorialResultScreen`)를 띄운다 — 보상은 그 새 계정에
 * meta의 `completeTutorial`을 그대로 부른 값이다(서버에는 아무것도 안 남는다). [튜토리얼 목록으로]를 누르면 같은 판을 처음부터.
 *
 * **판의 기록은 서버처럼 다시 둔다**(`replayTutorial`, 2026-11-30) — 못 이긴 기록이면 서버의 422처럼 저장 실패 창이 뜨고 콘솔에 남는다.
 * 그래서 화면을 대본대로 누르는 도구(`tools/tutorial_ux.ts`)가 「화면이 적은 수 = 서버가 이기는 재생」을 함께 확인한다.
 */

import { useRef, useState } from 'react';
import { BASICS_TAB, completeTutorial, createProfile, isTutorialId, replayTutorial, tutorialReady } from '@samchess/meta';
import type { TutorialId } from '@samchess/meta';
import { TutorialBattleScreen } from './TutorialBattleScreen.tsx';
import { TutorialResultScreen } from './ResultScreen.tsx';
import type { TutorialDone } from '../meta/city.ts';
import { useFrameFit } from './useFrameFit.ts';

export function TutorialDemo({ params }: { params: URLSearchParams }): React.JSX.Element {
  const frameRef = useRef<HTMLDivElement>(null);
  useFrameFit(frameRef);
  const asked = params.get('tutorial');
  const id: TutorialId = isTutorialId(asked) && tutorialReady(asked) ? asked : 'basic-1';
  const [round, setRound] = useState(0);
  const [won, setWon] = useState<TutorialDone | null>(null);
  // 처음 끝낸 판으로 친다 — 기본 1 말고는 앞 판이 잠겨 있으므로 그 앞 판들을 끝낸 새 계정으로
  const fresh = (): TutorialDone => {
    // 새 계정은 창고가 가득 차 군량 보상이 「없음」으로 보인다(들어간 만큼만 적는다) — 데모는 빈 창고로 시작해 +1을 보인다
    let p = { ...createProfile('튜토리얼', 1), grain: 0 };
    // 전투 기초는 차례로 열린다(기본 셋 → 일기토 → 설전) — S급 판이면 다섯을 다 끝낸 계정이다
    for (const before of BASICS_TAB) {
      if (before === id) break;
      p = completeTutorial(p, before, 1).profile;
    }
    // S급 판은 새 계정에 그 장수가 없을 수 있다 — 그때는 보상 없이 승리 장면만
    try { return completeTutorial(p, id, round + 1); } catch { return { profile: p, rewards: null }; }
  };
  if (won) {
    return (
      <div id="frame" className="meta" ref={frameRef}>
        <TutorialResultScreen id={id} rewards={won.rewards} onBack={() => { setWon(null); setRound((n) => n + 1); }} />
      </div>
    );
  }
  return (
    <div id="frame" className="battle" ref={frameRef}>
      <TutorialBattleScreen
        key={round}
        id={id}
        save={(_, logs) => {
          const replay = replayTutorial(id, logs);
          if (!replay.ok) console.error(`[tutorial] 재생 검증 실패 — ${replay.reason}`);
          return Promise.resolve(replay.ok ? fresh() : null);
        }}
        onDone={(d) => setWon(d)}
        onExit={() => setRound((n) => n + 1)}
      />
    </div>
  );
}
