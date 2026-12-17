/** 부하 시험의 계정 (2026-12-17) — 크기가 셋이다. 새 계정 · 중간(장수 60명, 이력 100줄) · 오래된 계정(장수 150명, 이력 200줄) */
import { OFFICERS, tacticsForLevel } from '@samchess/data';
import { SORTIE_TUTORIALS, createProfile, initialBuildings, newInstance, raidDay } from '@samchess/meta';
import type { GrowthStep, MatchRow, PlayerProfile } from '@samchess/meta';
import type { OfficerId, TacticId } from '@samchess/rules';
import { withGarrisons } from '../../packages/meta/test/fixtures.ts';

/** 셋 가운데 몇 명 — 60% · 30% · 10% */
export const SIZES = [0, 60, 150] as const;
export const sizeOf = (i: number): number => SIZES[i % 10 < 6 ? 0 : i % 10 < 9 ? 1 : 2]!;

/** 뒤에 선 장수는 Lv6까지 자랐다 — 부대는 Lv1 그대로라 AI 상대와 엇비슷하다 */
const GROWTH: GrowthStep[] = [2, 3, 4, 5, 6].map((lv) => ({ stat: 'hp', tactics: [tacticsForLevel(lv)[0]!.id as TacticId] }));
const history = (n: number, now: number): MatchRow[] => Array.from({ length: n }, (_, i) => ({
  seq: i + 1, at: now - (n - i) * 3_600_000, opponent: i % 2 ? 'siege' : 'field', opponentId: '00000000-0000-4000-8000-000000000001', mySquad: 'atk', theirSquad: '부하000001',
  myPower: 900, theirPower: 910, chance: 0.49, result: i % 2 ? 'win' : 'lose',
  picks: (['King', 'Rock', 'Bishop', 'Knight', 'Queen'] as const).map((piece, k) => ({ piece, officer: OFFICERS[k]!.id as OfficerId, kills: 1 })),
}));

export function makeAccount(i: number): PlayerProfile {
  const base = createProfile(`부하${String(i).padStart(6, '0')}`, i + 1);
  const roster = { ...base.roster };
  const n = sizeOf(i);
  for (let k = 0; k < n; k++) { const id = OFFICERS[(i * 7 + k) % OFFICERS.length]!.id as OfficerId; roster[id] ??= { ...newInstance(id), level: 6, growth: GROWTH }; }
  const now = Date.now();
  return withGarrisons({
    ...base, roster, matches: history(n === 0 ? 5 : n === 60 ? 100 : 200, now), matchSeq: n === 0 ? 5 : n === 60 ? 100 : 200, grain: 20, grainAt: now, tutorial: { done: [...SORTIE_TUTORIALS] }, buildings: { ...initialBuildings(), barracks: 5, farm: 2 },
    // 오늘의 도적떼는 끝났다 — 출정이 막히지 않게
    raid: { day: raidDay(now), bandits: 2, spawnedAt: now - 1000, grainAtSpawn: 20, status: 'surrendered', loot: 0, settledAt: now },
  }, { attack: 5, defense: 5 });
}
