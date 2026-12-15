/**
 * 판에 들어갈 때 그 판의 목소리를 받아 둔다 (2026-12-15 기획자) — 전부 받으면 70MB가 넘어, **출전 장수의 것만** 배치하는 동안 받는다.
 *
 * - 차례 목소리는 내가 부릴 장수만 — 상대 차례에는 말하지 않는다. 매혹으로 부리는 적은 그때 받는다.
 * - 고유기술 대사는 양쪽 다 — 적이 시전해도 나온다.
 * - 튜토리얼은 판에 들기 **전에** 로딩 화면이 이것을 기다린다(`TutorialBattleScreen`) — 첫 대사가 판과 함께 시작하기 때문이다.
 */

import { officerById } from '@samchess/data';
import type { BattleState, Side } from '@samchess/rules';

import { preloadDuelVoices } from './duelSound.ts';
import { preloadSkillVoices } from './skillVoice.ts';
import { preloadTurnVoices } from './turnVoice.ts';

export async function preloadBattleVoices(units: Pick<BattleState, 'units'>['units'], mine: Side | null): Promise<void> {
  const all = Object.values(units);
  await Promise.all([
    preloadTurnVoices(all.filter((u) => u.side === mine).map((u) => u.officer)),
    preloadSkillVoices([...new Set(all.flatMap((u) => officerById.get(u.officer)?.uniqueSkill ?? []))]),
    preloadDuelVoices(),
  ]);
}
