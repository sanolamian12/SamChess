/**
 * 배수진의 **한 판** — 시작 · 정산 · 기록 (2026-12-28, 적은 `waves.ts` · 판을 잇는 것은 엔진의 `waves.ts`).
 *
 * 옛 전장(`ruinsRun.ts`)처럼 AI 대전의 길(`AiBattleState`)에 얹힌다. Wave를 몇 개 넘기든 **판은 하나**라 정산도 한 번이다.
 *
 * - **시작** — 군막의 단체 출전 부대(King을 넣은 3 ~ 5명)로 나선다. 군량은 나서는 장수 수만큼. 군막에서 들려 보낸 아이템은 그 판에서 소모된다.
 * - **정산** — 배수진은 언제나 져서 끝난다. **넘긴 Wave마다** 전공을 주므로 스스로 물러나거나 끊긴 채 시간이 지나도 넘긴 만큼은 받는다.
 * - **기록** — Wave가 많은 쪽, 같으면 **마지막 Wave를 넘긴 날짜**가 짧은 쪽. 못 넘긴 Wave에서 쓴 날짜는 안 센다 — 세면 넘기자마자 물러나는 것이 이득이다.
 * - **무효** — 점검으로 끊기면 넘긴 만큼 정산하고, 군량과 아이템도 돌려준다. 한 시간 넘게 둔 판이 사람 탓이 아닌 일로 사라지지 않게.
 *
 * 순수 함수다 — 시각과 시드는 인자로 받는다.
 */
import { itemById } from '@samchess/data';
import { waveCleared, wavesCleared, wavesTime } from '@samchess/rules';
import type { BattleState } from '@samchess/rules';
import { MERIT_PER_WAVE, campEntries, campTeam, campTeamReady, gainMerit, giveCampItems, takeCampItems } from './camp.ts';
import { grainCap } from './city.ts';
import { jungwonOpen } from './jungwon.ts';
import { sortieGate } from './tutorial.ts';
import type { AiBattleState, MetaResult, PlayerProfile, ReasonParams, WavesBest } from './types.ts';
import { waveFoes, waveMonth } from './waves.ts';

/** 끊긴 배수진이 정산되기까지 — 한 판이 대전 여섯 판쯤 길어 다른 판(60분)보다 길다 */
export const WAVES_ABANDON_MS = 3 * 60 * 60 * 1000;

const no = (reason: string, code: string, params?: ReasonParams): Extract<MetaResult, { ok: false }> =>
  ({ ok: false, reason, code, ...(params ? { params } : {}) });

/** 드는 군량 — 나서는 장수 수만큼 (12-26 기획자) */
export const wavesGrain = (profile: PlayerProfile): number => campTeam(profile).length;

/** 지금 나설 수 있는가 — 화면의 [출진하기]와 서버가 같은 것을 본다 */
export function canStartWaves(profile: PlayerProfile): MetaResult {
  if (!jungwonOpen(profile)) return no('아직 중원으로 나가실 수 없습니다', 'camp.closed');
  if (!campTeamReady(profile).ok) return no('군막에서 단체 출전 부대를 먼저 꾸리십시오', 'waves.noTeam');
  if (profile.aiBattle?.status === 'fighting') return no('끝나지 않은 전투가 있습니다', 'ruins.inProgress');
  const gate = sortieGate(profile);
  if (!gate.ok) return gate;
  const need = wavesGrain(profile);
  if (profile.grain < need) return no(`군량이 모자랍니다 (${Math.floor(profile.grain)}/${need})`, 'ruins.noGrain', { have: Math.floor(profile.grain), need });
  return { ok: true };
}

/** 싸우기 시작한다 — 군량을 내고 든 아이템을 보관함에서 꺼내 판에 굳힌다. 순위의 달은 **시작한 때**의 달이다 */
export function startWavesRun(profile: PlayerProfile, seed: number, nowMs: number):
  { ok: true; profile: PlayerProfile; ai: AiBattleState } | Extract<MetaResult, { ok: false }> {
  const can = canStartWaves(profile);
  if (!can.ok) return can;
  const startedAt = Math.floor(nowMs);
  const picks = campTeam(profile);
  const entries = campEntries(profile, picks, startedAt);
  const month = waveMonth(startedAt);
  const taken = takeCampItems({ ...profile, grain: profile.grain - picks.length }, entries);
  const ai: AiBattleState = {
    status: 'fighting', seed: seed >>> 0, picks, squadId: null,
    // 적은 Wave마다 다시 나온다(`waveFoes`) — 관리자 「전투」 목록에 보일 첫 Wave만 적는다
    foe: { entries: waveFoes(month, 1, picks.map((p) => p.officer)), power: 0 },
    waves: { month, ...(taken.items.length > 0 ? { items: taken.items } : {}) }, startedAt, entries, deploy: null, intents: [],
  };
  return { ok: true, profile: { ...taken.profile, aiBattle: ai }, ai };
}

/** 끝난 판의 셈 — 결과 화면이 그대로 그린다 */
export interface WavesReport {
  /** 넘긴 Wave의 수 */
  waves: number;
  /** 마지막으로 Wave를 넘긴 때까지의 시간(엔진의 눈금, 100 = 하루) */
  time: number;
  /** 받은 전공 — 하루 상한에 닿았으면 적을 수 있다 */
  merit: number;
  /** 내 최고 기록을 넘었다 */
  best: boolean;
  month: string;
}

const better = (a: Pick<WavesBest, 'waves' | 'time'>, b: Pick<WavesBest, 'waves' | 'time'> | undefined): boolean =>
  !b || a.waves > b.waves || (a.waves === b.waves && a.time < b.time);

/** 끝난 판(또는 끊긴 자리)을 계정에 반영한다 — 넘긴 Wave가 없으면 아무것도 안 바뀐다 */
export function settleWaves(profile: PlayerProfile, ai: AiBattleState, state: BattleState, nowMs: number):
  { profile: PlayerProfile; report: WavesReport } {
  const { month } = ai.waves!;
  const waves = wavesCleared(state);
  const time = Math.round(waveCleared(state) ? wavesTime(state) : state.wave?.before ?? 0);
  if (waves === 0) return { profile, report: { waves, time: 0, merit: 0, best: false, month } };
  const { profile: paid, got } = gainMerit(profile, waves * MERIT_PER_WAVE, nowMs);
  const row: WavesBest = { waves, time, at: Math.floor(nowMs) };
  const had = paid.jungwon?.waves;
  const best = better(row, had?.best);
  const now = had?.month === month ? had.now : undefined;
  const next = { month, now: better(row, now) ? row : now!, best: best ? row : had!.best };
  return {
    profile: { ...paid, jungwon: { ...paid.jungwon, merit: paid.jungwon?.merit ?? 0, waves: next } },
    report: { waves, time, merit: got, best, month },
  };
}

/** 성립하지 않은 판(점검) — 군량과 들고 간 아이템을 돌려준다. 군량은 창고를 넘기지 않는다 */
export function refundWaves(profile: PlayerProfile, ai: AiBattleState): PlayerProfile {
  const grain = Math.max(profile.grain, Math.min(profile.grain + ai.picks.length, grainCap(profile)));
  return giveCampItems({ ...profile, grain }, ai.waves?.items ?? []);
}

const isMonth = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}$/.test(v);

/** 저장된 기록 — 깨진 것은 버린다. `readJungwon`이 부른다 */
export function readWaves(raw: unknown): NonNullable<PlayerProfile['jungwon']>['waves'] {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const { month, now, best } = raw as Record<string, unknown>;
  const row = (v: unknown): WavesBest | null => {
    const { waves, time, at } = (v ?? {}) as Partial<WavesBest>;
    return [waves, time, at].every((n) => typeof n === 'number' && Number.isFinite(n)) && waves! > 0 ? { waves: waves!, time: time!, at: at! } : null;
  };
  const n = row(now);
  const b = row(best);
  return isMonth(month) && n && b ? { month, now: n, best: b } : undefined;
}

/** 저장된 판의 배수진 칸 — 깨졌으면 `null`. `migrateProfile`이 부른다 */
export function readWavesRun(raw: unknown): AiBattleState['waves'] | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { month, items } = raw as Record<string, unknown>;
  if (!isMonth(month)) return null;
  const list = (Array.isArray(items) ? items : []).filter((x): x is { id: string; at: number } =>
    typeof x?.id === 'string' && itemById.has(x.id) && typeof x.at === 'number' && Number.isFinite(x.at)).map(({ id, at }) => ({ id, at }));
  return { month, ...(list.length > 0 ? { items: list } : {}) };
}

/** 순위 한 줄 — `GET /waves/ranking` */
export interface WavesRankRow { rank: number; cityName: string; waves: number; time: number }
/** 이달의 순위 — `mine`은 앞줄에 있어도 함께 온다. 이달 기록이 없으면 `null` */
export interface WavesRanking { month: string; rows: WavesRankRow[]; mine: WavesRankRow | null }

/** 날짜로 — 화면은 소수 한 자리까지만 보인다(전투의 정보 줄과 같은 내림) */
export const waveDays = (time: number): string => (Math.floor(time / 10) / 10).toFixed(1);
