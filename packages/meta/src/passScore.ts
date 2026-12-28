/**
 * **출정록 점수** (2026-12-28 기획자 — 주간 과제를 걷고 농지전 · 공성전 · 야전의 참여 · 승리를 달리 준다. 근거 셈 `Design/시즌패스_기획_셈.mjs`).
 *
 * | 한 일 | 참여 | 승리 | 상한 | 세는 자리 |
 * |---|---|---|---|---|
 * | 농지전(도적떼) — 자동 전투는 승리 몫만 | 20 | +20 | 하루 1 | `settleRaid` · `autoRaid` |
 * | 공성전 | 10 | +15 | 야전과 합쳐 하루 150 | `applyBattleResult` — 모든 판의 정산이 지난다 |
 * | 야전 | 10 | +10 | 〃 | 〃 |
 * | 수성 성공 | | 2 | 막은 판마다(하루 상한 밖) | `scorePassHeld` ← `server-api/src/passHeld.ts` |
 * | 시대 부대 — 공성전 · 야전에 이번 시즌 명단 3명 이상 | × 1.5 | × 1.5 | 〃 | 〃 |
 * | 하루 첫 승리(공성전 · 야전) | | 30 | 하루 1 | 〃 |
 * | 이번 시대 컬렉션 완성 | 등급마다 30 ~ 250 | | 컬렉션마다 한 번 | `applyRegisterSlot` |
 * | 도시 증축 | 100 | | 증축마다 | `applyCityUpgrade` |
 *
 * **AI 상대도 제 갈래로 센다** — 야전 AI는 야전, 공성전 AI는 공성전(`BattleOutcome.board`. 전적은 안 센다). 야전 AI가 공성전 AI보다 쉬워서
 * 야전의 점수가 더 낮다(2026-12-28 기획자) — 갈래를 뭉뚱그리면 쉬운 야전 AI가 공성전 점수를 받는다. 튜토리얼 · 무효가 된 판 · 성립하지 않은 판은 정산을 안 지나 저절로 안 센다.
 * 시즌이 안 열려 있으면 아무 일도 없다. 순수 함수다 — 시각은 부르는 쪽의 정산 시각.
 */
import { gameDay } from './day.ts';
import { inEraRoster, seasonAt, seasonById } from './season.ts';
import type { CollectionTier } from '@samchess/data';
import type { OfficerId } from '@samchess/rules';
import type { PassState, PlayerProfile } from './types.ts';

export const PASS_POINTS = {
  farm: { play: 20, win: 20 },
  siege: { play: 10, win: 15 },
  field: { play: 10, win: 10 },
  /** 수비대가 막아 낸 판 하나 */
  held: 2,
  eraMult: 1.5,
  /** 「시대 부대」 — 나간 장수 중 이번 시즌 명단이 이만큼 */
  eraOfficers: 3,
  dailyCap: 150,
  firstWin: 30,
  upgrade: 100,
} as const;

/** 컬렉션 완성 점수 — 기획은 「common 30 ~ realm 250」까지만 적었다. 가운데는 컬렉션 점수(100 · 200 · 300)의 절반 */
export const PASS_COLLECTION_POINTS: Readonly<Record<CollectionTier, number>> = { common: 30, rare: 50, epic: 100, legend: 150, realm: 250 };

/** 아무것도 안 한 새 시즌 */
export const freshPass = (season: string): PassState => ({
  season, points: 0, day: '', dayPoints: 0, free: [], paid: [],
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

/** 날이 바뀌었으면 그날의 셈을 비운다. 늦게 온 정산(지난날의 시각)은 지금 날에 얹는다 — 되감으면 하루 상한이 다시 열린다 */
function roll(pass: PassState, atMs: number): PassState {
  const day = gameDay(atMs);
  if (day <= pass.day) return pass;
  const { firstWin: _f, raid: _r, ...rest } = pass;
  return { ...rest, day, dayPoints: 0 };
}

function edit(profile: PlayerProfile, atMs: number, fn: (pass: PassState, era: ReturnType<typeof seasonAt> & object) => PassState): PlayerProfile {
  const season = seasonAt(atMs);
  const pass = passAt(profile, atMs);
  if (!season || !pass) return profile;
  // 지난 시즌의 못 받은 유료 칸을 아직 우편으로 안 보냈다 — 새 기록으로 덮으면 돈 낸 보상이 사라진다. 다음 핑이 보내고 나면 센다
  if (passOwed(profile, atMs)) return profile;
  // 늦게 온 지난 시즌의 정산이 새 시즌의 기록을 덮지 않는다
  if (profile.pass && pass.season !== profile.pass.season && (seasonById(profile.pass.season)?.openAt ?? 0) > season.openAt) return profile;
  const rolled = roll(pass, atMs);
  const next = fn(rolled, season);
  // 센 것이 없으면(하루 한 번을 이미 받았다 · 다른 시대의 컬렉션) 계정을 안 건드린다
  return next === rolled ? profile : { ...profile, pass: next };
}

/** 끝난 공성전 · 야전 하나 */
export function scorePassBattle(
  profile: PlayerProfile, battle: { at: number; kind: 'siege' | 'field'; won: boolean; officers: readonly OfficerId[] },
): PlayerProfile {
  const P = PASS_POINTS;
  return edit(profile, battle.at, (pass, season) => {
    const era = battle.officers.filter((o) => inEraRoster(season.era, o)).length >= P.eraOfficers;
    const { play, win } = P[battle.kind];
    const raw = (play + (battle.won ? win : 0)) * (era ? P.eraMult : 1);
    const got = Math.min(Math.round(raw), P.dailyCap - pass.dayPoints);
    const first = battle.won && !pass.firstWin;
    return {
      ...pass, dayPoints: pass.dayPoints + got, points: pass.points + got + (first ? P.firstWin : 0),
      ...(first ? { firstWin: true } : {}),
    };
  });
}

/**
 * 수성 성공 — `total`은 이번 시즌에 막아 낸 판 수(방어 기록에서 센 것). 계정의 `held`가 **이미 센 수**라 모자란 만큼만 얹는다 —
 * 같은 수를 몇 번 넣어도 한 번이고, 늦게 온 작은 수는 아무 일도 안 한다.
 */
export const scorePassHeld = (profile: PlayerProfile, total: number, atMs: number): PlayerProfile =>
  edit(profile, atMs, (pass) => {
    const fresh = total - (pass.held ?? 0);
    return fresh > 0 ? { ...pass, held: total, points: pass.points + fresh * PASS_POINTS.held } : pass;
  });

/** 농지전 — 하루 한 번. 직접 싸우면 져도 참여 점수, 자동 전투는 막았을 때의 승리 점수만 */
export const scorePassRaid = (profile: PlayerProfile, end: { won: boolean; direct: boolean }, atMs: number): PlayerProfile => {
  const { play, win } = PASS_POINTS.farm;
  const got = (end.direct ? play : 0) + (end.won ? win : 0);
  return edit(profile, atMs, (pass) => (pass.raid || got === 0 ? pass : { ...pass, raid: true, points: pass.points + got }));
};

/** 컬렉션 완성 — 이번 시즌 시대의 것만(열전은 시대가 없어 안 든다) */
export const scorePassCollection = (profile: PlayerProfile, c: { era: number; tier: CollectionTier }, atMs: number): PlayerProfile =>
  edit(profile, atMs, (pass, season) => (c.era === season.era ? { ...pass, points: pass.points + PASS_COLLECTION_POINTS[c.tier] } : pass));

export const scorePassUpgrade = (profile: PlayerProfile, atMs: number): PlayerProfile =>
  edit(profile, atMs, (pass) => ({ ...pass, points: pass.points + PASS_POINTS.upgrade }));
