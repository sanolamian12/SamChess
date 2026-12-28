/**
 * 배수진 — 몇째 Wave에 얼마나 센 부대가 오는가 (2026-12-28, `Design/중원_기획.md` §4-3). 판을 잇는 규칙은 엔진의 `waves.ts`다.
 *
 * - **적은 달마다 같다** — 순위를 겨루는 달 안에서는 모두가 같은 Wave를 만난다(`month`에서 뽑는다). 운으로 순위가 갈리지 않게.
 *   내 부대에 든 장수만 다른 장수로 바뀐다 — 한 판에 같은 장수가 둘 서지 않는다.
 * - 부대의 세기는 전투력 눈금(`rosterPower`)으로 `WAVE_FIRST`에서 `WAVE_STEP`씩 오른다. 만들 수 있는 가장 센 부대를 넘으면 HP가 붙는다 —
 *   아무리 세도 언젠가는 못 넘는다.
 *
 * 값은 `tools/balance_waves.ts`가 잰다.
 */
import { hash32, nextWave, openWaves, waveCleared } from '@samchess/rules';
import type { BattleState, OfficerId, RosterEntry } from '@samchess/rules';
import { gameDay } from './day.ts';
import { makeAiOpponent } from './match.ts';

/** 첫 세 Wave의 전투력, 넷째부터 한 Wave마다 오르는 양, 넷 · 다섯이 나오기 시작하는 Wave */
export const WAVE_CURVE = { first: 180, step: 80, four: 6, five: 10 };
/** 가장 센 부대를 넘은 뒤 — 모자란 전투력 이만큼마다 모든 적의 HP +1 */
const POWER_PER_HP = 20;

/** 순위의 달 — UTC `YYYY-MM` */
export const waveMonth = (nowMs: number): string => gameDay(nowMs).slice(0, 7);

/** 그 Wave에 나오는 적의 수 — 한 명 · 두 명 · 세 명으로 몸을 풀고 시작한다 */
export const waveSize = (n: number): number => (n < 3 ? n : n < WAVE_CURVE.four ? 3 : n < WAVE_CURVE.five ? 4 : 5);
export const wavePower = (n: number): number => WAVE_CURVE.first + WAVE_CURVE.step * Math.max(0, n - 3);

/** `n`째 Wave의 적 — 달과 Wave 번호에서 결정적으로 나온다 */
export function waveFoes(month: string, n: number, mine: readonly OfficerId[]): RosterEntry[] {
  const key = Number(month.replace('-', ''));
  const size = waveSize(n);
  // 전투력 눈금은 셋부터라, 한두 명인 Wave는 셋을 뽑아 앞에서 자른다(King은 언제나 맨 앞이다)
  const foe = makeAiOpponent(Math.max(3, size), wavePower(n), hash32(key, n), mine);
  const entries = foe.entries.slice(0, size);
  const hp = Math.floor(Math.max(0, wavePower(n) - foe.power) / POWER_PER_HP);
  return hp > 0 ? entries.map((e) => ({ ...e, bonuses: [{ source: 'waves', kind: 'stat', stat: 'hp', value: hp }] })) : entries;
}

/** 첫 Wave의 판 */
export const startWaves = (month: string, seed: number, mine: RosterEntry[]): BattleState =>
  openWaves({ matchId: `waves-${month}-${seed}`, seed, mine, foes: waveFoes(month, 1, mine.map((e) => e.officer)) });

/** 다음 Wave의 판 — 아직 못 넘겼으면 `null`(판이 끝난 것이다) */
export const followWave = (month: string, state: BattleState, mine: readonly RosterEntry[]): BattleState | null =>
  (waveCleared(state) ? nextWave(state, mine, waveFoes(month, state.wave!.n + 1, mine.map((e) => e.officer))) : null);
