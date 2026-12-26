/**
 * **출정록 점수** (2026-12-26, 수익 모델 트랙 ⑥ — `Design/시즌패스_기획.html` §5-1).
 *
 * | 한 일 | 점수 | 상한 | 세는 자리 |
 * |---|---|---|---|
 * | 판을 뛰었다(AI 대전 · 공성전 · 야전 · 선전포고 · 단계전) | 10 | 셋을 합쳐 하루 150 | `applyBattleResult` — 모든 판의 정산이 지난다 |
 * | 이겼다 | 승점 ÷ 5 (0 ~ 20) | 〃 | 〃 |
 * | 시대 부대 — 나간 장수 중 이번 시즌 명단 3명 이상 | × 1.5 | 〃 | 〃 |
 * | 하루 첫 승리 | 30 | 하루 1 | 〃 |
 * | 주간 과제 — 5승 · 3일 출정 · 시대 부대 3판 | 100 · 60 · 60 | 주마다 한 번 | 〃 (주 = **시즌을 연 날부터 7일씩**) |
 * | 도적떼를 막았다 | 15 | 하루 1 | `settleRaid` · `autoRaid` |
 * | 이번 시대 컬렉션 완성 | 등급마다 30 ~ 250 | 컬렉션마다 한 번 | `applyRegisterSlot` |
 * | 도시 증축 | 100 | 증축마다 | `applyCityUpgrade` |
 *
 * **순수 AI 대전도 센다**(전적은 안 센다 — 전적을 따라가면 빠뜨린다). 튜토리얼 · 무효가 된 판 · 성립하지 않은 판은 정산을 안 지나 저절로 안 센다.
 * 시즌이 안 열려 있으면 아무 일도 없다. 순수 함수다 — 시각은 부르는 쪽의 정산 시각.
 */
import { gameDay } from './day.ts';
import { inEraRoster, seasonAt, seasonById } from './season.ts';
import type { CollectionTier } from '@samchess/data';
import type { OfficerId } from '@samchess/rules';
import type { PassState, PlayerProfile } from './types.ts';

const WEEK_MS = 7 * 86_400_000;

export const PASS_POINTS = {
  play: 10,
  /** 승점을 이만큼으로 나눈 것이 이긴 점수 */
  winDivisor: 5,
  eraMult: 1.5,
  /** 「시대 부대」 — 나간 장수 중 이번 시즌 명단이 이만큼 */
  eraOfficers: 3,
  dailyCap: 150,
  firstWin: 30,
  raid: 15,
  weekWins: { need: 5, points: 100 },
  weekDays: { need: 3, points: 60 },
  weekEra: { need: 3, points: 60 },
  upgrade: 100,
} as const;

/** 컬렉션 완성 점수 — 기획은 「common 30 ~ realm 250」까지만 적었다. 가운데는 컬렉션 점수(100 · 200 · 300)의 절반 */
export const PASS_COLLECTION_POINTS: Readonly<Record<CollectionTier, number>> = { common: 30, rare: 50, epic: 100, legend: 150, realm: 250 };

/** 아무것도 안 한 새 시즌 */
export const freshPass = (season: string): PassState => ({
  season, points: 0, day: '', dayPoints: 0, week: 0, wins: 0, days: 0, era: 0, free: [], paid: [],
});

/** 이번 시즌의 패스 — 계정에 있는 것이 지난 시즌 것이면 새로 시작한 것으로 본다(적는 것은 다음 쓰기). 쉼이면 `null` */
export function passAt(profile: PlayerProfile, atMs: number): PassState | null {
  const season = seasonAt(atMs);
  if (!season) return null;
  return profile.pass?.season === season.id ? profile.pass : freshPass(season.id);
}

/** 닫힌 시즌의 산 패스인데 아직 마무리(`closePass`)를 안 했다 */
export function passOwed(profile: PlayerProfile, atMs: number): boolean {
  const pass = profile.pass;
  return !!pass && pass.boughtAt !== undefined && !pass.closed && atMs >= (seasonById(pass.season)?.closeAt ?? Infinity);
}

/** 날 · 주가 바뀌었으면 그 칸을 비운다. 늦게 온 정산(지난날의 시각)은 지금 날에 얹는다 — 되감으면 하루 상한이 다시 열린다 */
function roll(pass: PassState, openAt: number, atMs: number): PassState {
  let next = pass;
  const day = gameDay(atMs);
  if (day > next.day) {
    const { firstWin: _f, raid: _r, played: _p, ...rest } = next;
    next = { ...rest, day, dayPoints: 0 };
  }
  const week = Math.floor((atMs - openAt) / WEEK_MS);
  if (week > next.week) next = { ...next, week, wins: 0, days: 0, era: 0 };
  return next;
}

function edit(profile: PlayerProfile, atMs: number, fn: (pass: PassState, era: ReturnType<typeof seasonAt> & object) => PassState): PlayerProfile {
  const season = seasonAt(atMs);
  const pass = passAt(profile, atMs);
  if (!season || !pass) return profile;
  // 지난 시즌의 못 받은 유료 칸을 아직 우편으로 안 보냈다 — 새 기록으로 덮으면 돈 낸 보상이 사라진다. 다음 핑이 보내고 나면 센다
  if (passOwed(profile, atMs)) return profile;
  // 늦게 온 지난 시즌의 정산이 새 시즌의 기록을 덮지 않는다
  if (profile.pass && pass.season !== profile.pass.season && (seasonById(profile.pass.season)?.openAt ?? 0) > season.openAt) return profile;
  const rolled = roll(pass, season.openAt, atMs);
  const next = fn(rolled, season);
  // 센 것이 없으면(하루 한 번을 이미 받았다 · 다른 시대의 컬렉션) 계정을 안 건드린다
  return next === rolled ? profile : { ...profile, pass: next };
}

/** 끝난 판 하나 — `winPoints`는 이긴 판의 승점(0 ~ 100) */
export function scorePassBattle(
  profile: PlayerProfile, battle: { at: number; won: boolean; winPoints: number; officers: readonly OfficerId[] },
): PlayerProfile {
  const P = PASS_POINTS;
  return edit(profile, battle.at, (pass, season) => {
    const era = battle.officers.filter((o) => inEraRoster(season.era, o)).length >= P.eraOfficers;
    const raw = (P.play + (battle.won ? battle.winPoints / P.winDivisor : 0)) * (era ? P.eraMult : 1);
    const got = Math.min(Math.round(raw), P.dailyCap - pass.dayPoints);
    const next: PassState = { ...pass, dayPoints: pass.dayPoints + got };
    let points = pass.points + got;
    // 주간 과제 — 그 수에 **닿는 순간** 한 번
    const count = (key: 'wins' | 'days' | 'era', goal: { need: number; points: number }): void => {
      next[key] += 1;
      if (next[key] === goal.need) points += goal.points;
    };
    if (battle.won) {
      if (!pass.firstWin) { next.firstWin = true; points += P.firstWin; }
      count('wins', P.weekWins);
    }
    if (!pass.played) { next.played = true; count('days', P.weekDays); }
    if (era) count('era', P.weekEra);
    next.points = points;
    return next;
  });
}

/** 도적떼를 막았다 — 하루 한 번 */
export const scorePassRaid = (profile: PlayerProfile, atMs: number): PlayerProfile =>
  edit(profile, atMs, (pass) => (pass.raid ? pass : { ...pass, raid: true, points: pass.points + PASS_POINTS.raid }));

/** 컬렉션 완성 — 이번 시즌 시대의 것만(열전은 시대가 없어 안 든다) */
export const scorePassCollection = (profile: PlayerProfile, c: { era: number; tier: CollectionTier }, atMs: number): PlayerProfile =>
  edit(profile, atMs, (pass, season) => (c.era === season.era ? { ...pass, points: pass.points + PASS_COLLECTION_POINTS[c.tier] } : pass));

export const scorePassUpgrade = (profile: PlayerProfile, atMs: number): PlayerProfile =>
  edit(profile, atMs, (pass) => ({ ...pass, points: pass.points + PASS_POINTS.upgrade }));
