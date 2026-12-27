/**
 * 옛 전장의 **한 판** — 시작 · 정산 · 기록 (2026-12-28, 판과 난이도는 `ruins.ts`).
 *
 * 판은 AI 대전의 길(`AiBattleState`)에 얹힌다 — 덧붙이기 · 끊긴 판 재개 · 60분 방치 · 점검 무효가 `aiBattle.ts` 하나다. 그래서
 * 싸우는 AI 대전 · 공성전이 있으면 시작하지 못한다(칸이 하나다). 다른 것은 여기 있는 넷뿐이다.
 *
 * - **시작** — 군량 3. 내 장수는 군막에서 들려 보낸 것만 든다(궁성의 부상 · 장터 아이템 · 대장간 병기는 안 따라온다). 든 것은 그 판에서 소모된다.
 * - **정산** — 보상은 전공뿐이고 이겼을 때만이다. 전적 · 승점 · 이력 · 부상 · 하루 첫 승에 안 센다.
 * - **기록** — 전장마다 최고점 하나(`jungwon.ruins`). 같은 점수면 먼저 세운 것이 남는다.
 * - **무효** — 점검으로 끊기면 군량과 들고 간 아이템을 돌려준다.
 *
 * 순수 함수다 — 시각과 시드는 인자로 받는다.
 */
import { itemById, officerById } from '@samchess/data';
import type { BattleState, OfficerId, RosterEntry } from '@samchess/rules';
import { MERIT_PER_WIN, campCarry, carryCampItem, gainMerit } from './camp.ts';
import { grainCap } from './city.ts';
import { jungwonOpen } from './jungwon.ts';
import { toRosterEntries } from './roster.ts';
import { RUINS, RUINS_IDS, RUINS_SIDE, ruinsBarred, ruinsConfig, ruinsPiece, ruinsScoreParts } from './ruins.ts';
import type { RuinsScoreParts } from './ruins.ts';
import { S_TUTORIAL_HISTORY, sortieGate } from './tutorial.ts';
import type { AiBattleState, MetaResult, PlayerProfile, ReasonParams, RuinsBest } from './types.ts';

/** 한 판에 드는 군량 — 1인 참가는 언제나 3이다 (12-26 기획자). 전투가 시작될 때 나간다 */
export const RUINS_GRAIN = 3;

/** 전장의 차례 — 역사 순서 (튜토리얼 목록과 같다) */
export const RUINS_ORDER: readonly string[] = S_TUTORIAL_HISTORY.filter((id) => RUINS_IDS.includes(id));

const no = (reason: string, code: string, params?: ReasonParams): Extract<MetaResult, { ok: false }> =>
  ({ ok: false, reason, code, ...(params ? { params } : {}) });

/** 이 전장에 이 장수로 나갈 수 있는가 — 화면의 [출전하기]와 서버가 같은 것을 본다 */
export function canStartRuins(profile: PlayerProfile, id: string, officer: OfficerId | null): MetaResult {
  if (!Object.hasOwn(RUINS, id)) return no('열려 있지 않은 전장입니다', 'ruins.closed');
  if (!jungwonOpen(profile)) return no('아직 중원으로 나가실 수 없습니다', 'camp.closed');
  if (!officer || !profile.roster[officer]) return no('나갈 장수를 먼저 고르십시오', 'ruins.noOfficer');
  if (ruinsBarred(id).has(officer)) return no('그 장수는 이미 이 전장에 서 있습니다', 'ruins.barred');
  if (profile.aiBattle?.status === 'fighting') return no('끝나지 않은 전투가 있습니다', 'ruins.inProgress');
  const gate = sortieGate(profile);
  if (!gate.ok) return gate;
  if (profile.grain < RUINS_GRAIN) return no(`군량이 모자랍니다 (${profile.grain}/${RUINS_GRAIN})`, 'ruins.noGrain', { have: Math.floor(profile.grain), need: RUINS_GRAIN });
  return { ok: true };
}

/** 판에 설 내 장수 — 성장 · 태학 개량 · 컬렉션은 그대로, 부상과 궁성의 것은 빼고 군막에서 들려 보낸 것만 */
function heroEntry(profile: PlayerProfile, id: string, officer: OfficerId, nowMs: number): RosterEntry {
  const { injured: _hurt, held: _palace, ...entry } = toRosterEntries(profile, [{ piece: ruinsPiece(id), officer }], nowMs)[0]!;
  const held = campCarry(profile)[officer];
  return held ? { ...entry, held } : entry;
}

/** 싸우기 시작한다 — 군량을 내고 든 아이템을 보관함에서 꺼내 판에 굳힌다 */
export function startRuins(profile: PlayerProfile, id: string, officer: OfficerId, seed: number, nowMs: number):
  { ok: true; profile: PlayerProfile; ai: AiBattleState } | Extract<MetaResult, { ok: false }> {
  const can = canStartRuins(profile, id, officer);
  if (!can.ok) return can;
  const startedAt = Math.floor(nowMs);
  const hero = heroEntry(profile, id, officer, startedAt);
  let next: PlayerProfile = { ...profile, grain: profile.grain - RUINS_GRAIN };
  let item: NonNullable<AiBattleState['ruins']>['item'];
  if (hero.held) {
    const [at, ...left] = [...(profile.jungwon?.items?.[hero.held] ?? [])].sort((a, b) => a - b);
    item = { id: hero.held, at: at! };
    const { [hero.held]: _all, ...others } = profile.jungwon!.items!;
    next = carryCampItem(next, officer, null);
    next = { ...next, jungwon: { ...next.jungwon!, items: left.length > 0 ? { ...others, [hero.held]: left } : others } };
  }
  const ai: AiBattleState = {
    status: 'fighting', seed: seed >>> 0, picks: [{ piece: hero.piece, officer }], squadId: null,
    // 상대는 판을 세울 때 다시 나온다(`ruinsConfig`) — 관리자 「전투」 목록이 누구와 싸우는지 보여 주려고 적는다
    foe: { entries: [...ruinsConfig(id, null, 0).rosters.P1], power: 0 },
    ruins: { id, ...(item ? { item } : {}) }, startedAt, entries: [hero], deploy: null, intents: [],
  };
  return { ok: true, profile: { ...next, aiBattle: ai }, ai };
}

/** 끝난 판의 셈 — 결과 화면이 그대로 그린다 */
export interface RuinsReport {
  id: string;
  won: boolean;
  officer: OfficerId;
  score: number;
  parts: RuinsScoreParts | null;
  /** 받은 전공 — 하루 상한에 닿았으면 0일 수 있다 */
  merit: number;
  /** 이 전장의 내 최고점을 넘었다 */
  best: boolean;
  alive: number;
  allies: number;
  days: number;
}

/** 판의 끝에서 점수를 낸다 — 내 장수는 우리 편 수에 안 센다 */
export function ruinsReport(ai: AiBattleState, state: BattleState): Omit<RuinsReport, 'merit' | 'best'> {
  const { id } = ai.ruins!;
  const hero = ai.entries![0]!;
  // 편이 바뀐 장수가 있어도 **처음 선 편**으로 센다 — 유닛 이름이 그것이다
  const mates = Object.values(state.units).filter((u) => u.id.startsWith(`${RUINS_SIDE}-`) && u.id !== state.solo);
  const alive = mates.filter((u) => u.alive).length;
  const days = Math.round(state.time / 10) / 10;
  const won = state.winner === RUINS_SIDE;
  const parts = won
    ? ruinsScoreParts({ alive, allies: mates.length, days, level: hero.level, grade: officerById.get(hero.officer)?.grade ?? 'S' }) : null;
  return { id, won, officer: hero.officer, parts, score: parts ? Object.values(parts).reduce((n, x) => n + x, 0) : 0, alive, allies: mates.length, days };
}

/** 끝난 판을 계정에 반영한다 — 이겼을 때만 전공과 기록 */
export function settleRuins(profile: PlayerProfile, ai: AiBattleState, state: BattleState, nowMs: number):
  { profile: PlayerProfile; report: RuinsReport } {
  const r = ruinsReport(ai, state);
  if (!r.won) return { profile, report: { ...r, merit: 0, best: false } };
  const { profile: paid, got } = gainMerit(profile, MERIT_PER_WIN, nowMs);
  const best = r.score > (paid.jungwon?.ruins?.[r.id]?.score ?? 0);
  const row: RuinsBest = { score: r.score, officer: r.officer, level: ai.entries![0]!.level, alive: r.alive, days: r.days, at: Math.floor(nowMs) };
  const next = best
    ? { ...paid, jungwon: { ...paid.jungwon, merit: paid.jungwon?.merit ?? 0, ruins: { ...paid.jungwon?.ruins, [r.id]: row } } } : paid;
  return { profile: next, report: { ...r, merit: got, best } };
}

/** 성립하지 않은 판(점검) — 군량과 들고 간 아이템을 돌려준다. 군량은 창고를 넘기지 않는다 */
export function refundRuins(profile: PlayerProfile, ai: AiBattleState): PlayerProfile {
  const next = { ...profile, grain: Math.max(profile.grain, Math.min(profile.grain + RUINS_GRAIN, grainCap(profile))) };
  const item = ai.ruins?.item;
  if (!item || !itemById.has(item.id)) return next;
  const items = next.jungwon?.items ?? {};
  return { ...next, jungwon: { ...next.jungwon, merit: next.jungwon?.merit ?? 0, items: { ...items, [item.id]: [...(items[item.id] ?? []), item.at] } } };
}

/** 상단 판의 두 수 — 클리어한 전장 수와 그 점수의 합 */
export function ruinsTotals(profile: PlayerProfile): { cleared: number; score: number } {
  const rows = Object.values(profile.jungwon?.ruins ?? {});
  return { cleared: rows.length, score: rows.reduce((n, r) => n + (r?.score ?? 0), 0) };
}

/** 저장된 기록 — 모르는 전장 · 깨진 줄은 버린다. `readJungwon`이 부른다 */
export function readRuins(raw: unknown): Partial<Record<string, RuinsBest>> | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const out: Partial<Record<string, RuinsBest>> = {};
  for (const [id, v] of Object.entries(raw as Record<string, Partial<RuinsBest> | null>)) {
    if (!Object.hasOwn(RUINS, id) || !v || typeof v.officer !== 'string') continue;
    const { score, officer, level, alive, days, at } = v;
    if ([score, level, alive, days, at].every((n) => typeof n === 'number' && Number.isFinite(n)) && score! > 0) {
      out[id] = { score: score!, officer, level: level!, alive: alive!, days: days!, at: at! };
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}
