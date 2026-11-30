/**
 * **튜토리얼을 끝낸 기록** — `POST /tutorial/complete`가 판마다 이긴 수를 받아 다시 두므로(2026-11-30 부대 통합 4단계),
 * 계정을 튜토리얼 뒤 상태로 미는 도구는 이것을 싣는다. 회귀의 손(`meta/test/tutorialPlay.ts`)이 대본대로 둔 수다.
 */

import type { Intent } from '@samchess/rules';
import { tutorialStages } from '@samchess/meta';
import type { TutorialId } from '@samchess/meta';
import { play, record } from '../packages/meta/test/tutorialPlay.ts';

export const tutorialWinLogs = (id: TutorialId): Intent[][] =>
  tutorialStages(id).map((stage) => record(() => play(stage)).intents);
