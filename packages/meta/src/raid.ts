/**
 * 도적떼 — 농지 방어전의 계정 쪽 규칙 (GDD §5.11, 2026-09-21)
 *
 * ```
 * 출몰    날이 바뀐 뒤 첫 접속 · 농지 Lv1 이상 → 도적 = 농지 레벨, 10분 시작
 * 10분    [지금 전투] → 서버가 시드를 내고 그날의 도적떼를 써 버린다 (fighting)
 *         그대로 흘러가면 → 자동 항복 (출몰한 수 × 10% 약탈)
 * 결말    승리 = AI 대전 승리와 같은 보상 · 패배 = 살아 있는 도적 × 10% · 무승부 = 없음
 * ```
 *
 * ────────────────────────────────────────────────────────────────
 * 시계는 밖에서 받는다
 * ────────────────────────────────────────────────────────────────
 *
 * `syncGrain(profile, nowMs)`와 같은 규약이다 — 「10분 뒤」·「다음 날」을 가짜 시계로
 * 고정해야 회귀가 선다. 시각을 넣는 자리는 **서버의 `mutateProfile()`** 하나다
 * (출몰과 정산은 서버만 한다 — `raid`는 서버 소유 필드다).
 *
 * ────────────────────────────────────────────────────────────────
 * 출몰은 「봤다」는 신고에 맡기지 않는다
 * ────────────────────────────────────────────────────────────────
 *
 * 출몰을 클라이언트가 「알림을 띄웠다」고 알려 올 때로 잡으면, 알리지 않는 클라이언트는
 * 영원히 약탈당하지 않는다. 그래서 출몰은 **서버가 계정을 내려 주는 순간**이고
 * (`syncRaid(…, { spawn: true })`), 그 문은 로그인(`GET /profile`)과 **출정의 문 둘**
 * (AI 참가비 · 온라인 대기열)이다 — 출정하려면 반드시 지나야 하는 곳에 걸었다.
 */

import { RAID } from '@samchess/data';
import { BANDIT_SIDE, GUARD_SIDE, banditRoster, raidMode, replayPrefix } from '@samchess/rules';
import type { BattleConfig, BattleState, InjuryHit, Intent, OfficerId, Side } from '@samchess/rules';
import { unitSumPower } from './power.ts';
import { applyInjuries, buildingLevel, grainPerHour, recoverBenched } from './city.ts';
import { cityBonus } from './cityBonus.ts';
import { injuriesAfterShield, settleCarried } from './market.ts';
import { grantBattleRewards, rewardSpecOf } from './rewards.ts';
import type { RewardKey, RewardSpec } from './rewards.ts';
import { scorePassRaid } from './passScore.ts';
import { toRosterEntries } from './roster.ts';
import { appendIntentLog, startsWithIntents } from './intentLog.ts';
import { cutAt, maintenanceBlocking } from './maintenance.ts';
import type { Cut } from './maintenance.ts';
import type { Outage } from './maintenance.ts';
import type { MetaResult, PlayerProfile, RaidState, RosterPick, ReasonParams, SquadCell } from './types.ts';
import { rejectWith } from './reject.ts';
import { gameDay } from './day.ts';

const MS_PER_MIN = 60_000;

/** 출몰부터 자동 항복까지 — 10분 */
export const RAID_RESPONSE_MS = RAID.responseMinutes * MS_PER_MIN;
/** 마감 전 이만큼 남으면 알림을 한 번 더 띄운다 — 1분 */
export const RAID_LAST_CALL_MS = RAID.lastCallMinutes * MS_PER_MIN;
/** [지금 전투] 뒤 결과가 이만큼 안 오면 항복으로 정산한다 — 60분 */
export const RAID_ABANDON_MS = RAID.abandonMinutes * MS_PER_MIN;
/** 기본 약탈률(%) — 출몰 순간 군량에 한 번 건다. 도적 수와 무관하다 (2026-10-15) */
export const RAID_LOOT_PCT = RAID.lootPct;
/** 막아 내면 받는 보상의 줄 — 정산(`settleRaid`)과 알림의 「승리 시」 요약이 같은 줄을 본다 */
export const RAID_WIN_REWARD: RewardKey = 'weakWin';
export const raidWinReward = (): RewardSpec => rewardSpecOf(RAID_WIN_REWARD, 'raid');

const no = (reason: string, code: string, params?: ReasonParams): MetaResult =>
  ({ ok: false, reason, code, ...(params ? { params } : {}) });

// ── 날짜 · 상태 ───────────────────────────────────────────────

/**
 * 「오늘」— **UTC** 날짜 `YYYY-MM-DD` (2026-12-20, 수익 모델 결정 12 — 그전에는 KST). 날을 셈하는 함수는 `day.ts`의 `gameDay` 하나이고
 * 이 이름은 그것을 가리킬 뿐이다(도구 · 옛 자리가 이 이름으로 부른다). 계정마다 경계가 다르면 서버가 날짜를 둘 다 계산해야 해서 하나로 둔다.
 */
export const raidDay = gameDay;

/** 아직 끝나지 않은 도적떼 — 출정이 막히고 메인에 [전투하기]가 뜨는 동안 */
export const raidActive = (raid: RaidState | undefined): boolean =>
  raid?.status === 'pending' || raid?.status === 'fighting';

// ── 컬렉션 도시 효과 (2026-10-15) ──────────────────────────────
//
// 응전 시간(`raidResp`, +n분)과 약탈률(`raidLoot`, −n%p)은 **출몰한 순간**에 완성돼 있던 컬렉션으로
// 판정한다(`cityBonus.ts`) — 10분 사이에 완성해도 그 판의 마감 · 약탈은 안 바뀐다. 저장하지 않고 매번
// `spawnedAt`으로 다시 낸다. 그래서 아래 함수들이 계정을 받는다.

/** 이 도적떼의 응전 시간(ms) — 기본 10분 + 컬렉션 */
export const raidResponseMs = (profile: PlayerProfile, raid: RaidState): number =>
  RAID_RESPONSE_MS + cityBonus(profile, 'raidResp', raid.spawnedAt) * MS_PER_MIN;

/** 이 도적떼의 약탈률(%) — 기본 30%에서 컬렉션만큼 뺀다. 0 밑으로 안 간다 */
export const raidLootPct = (profile: PlayerProfile, raid: RaidState): number =>
  Math.max(0, RAID_LOOT_PCT - cityBonus(profile, 'raidLoot', raid.spawnedAt));

/** 첫 도적떼가 기다리는 중인가 — 마감이 없고 출정을 안 막는다(`RaidState.first`, 2026-12-17 기획자) */
export const firstRaidWaiting = (raid: RaidState | undefined): boolean => raid?.first === true && raid.status === 'pending';

/** 자동 항복 시각 — 첫 도적떼는 기다린다(`Infinity`) */
export const raidDeadline = (profile: PlayerProfile, raid: RaidState): number =>
  firstRaidWaiting(raid) ? Infinity : raid.spawnedAt + raidResponseMs(profile, raid);

/**
 * 손대지 않으면 서버가 항복으로 정산하는 시각 — 출몰(대기)이면 응전 마감(`raidDeadline`), 싸우는 중이면 시작 + 60분.
 * 끝났거나 없으면 `null`. `syncRaid()`가 이 시각으로 정산하고, 관리자 화면의 정리 경고도 이것을 띄운다.
 */
export function raidAutoSurrenderAt(profile: PlayerProfile): number | null {
  const raid = profile.raid;
  if (firstRaidWaiting(raid)) return null;
  if (raid?.status === 'pending') return raidDeadline(profile, raid);
  if (raid?.status === 'fighting' && raid.battle) return raid.battle.startedAt + RAID_ABANDON_MS;
  return null;
}

/** 남은 시간(ms) — 0 밑으로 안 내려간다. 화면의 카운트다운이 읽는다 */
export const raidRemainingMs = (profile: PlayerProfile, raid: RaidState, nowMs: number): number =>
  Math.max(0, raidDeadline(profile, raid) - nowMs);

/** 마지막 알림을 띄울 때인가 — 남은 1분 */
export function raidLastCall(profile: PlayerProfile, raid: RaidState, nowMs: number): boolean {
  const left = raidRemainingMs(profile, raid, nowMs);
  return raid.status === 'pending' && left <= RAID_LAST_CALL_MS && left > 0;
}

/**
 * 약탈량 — `min(지금 군량, floor(출몰 시 군량 × 약탈률 × 남은 도적 / 출몰한 도적))`. 약탈률은 `raidLootPct()`.
 *
 * **약탈률은 도적 수와 무관한 한 번의 비율이다** (2026-10-15 기획자 확정 — 옛 「도적 하나당 10%」는 농지 Lv5에서 50%였고,
 * 30%로 올리면서 하나당으로 두면 Lv4부터 전부를 빼앗겨 바꿨다). 항복 · 시간 초과는 `bandits === raid.bandits`라 그대로,
 * 패배는 살아 있는 도적의 비율만큼이다 — 그래서 **항복 ≥ 패배**가 여전히 선다(지는 판을 끊을 이유가 없다).
 *
 * **기준은 출몰 순간의 군량이다** — 10분 동안 참가비로 써 버려 약탈을 줄이는 길을
 * 막는다. 그 사이 더 찬 군량은 안 잃는다. 지금 가진 것보다 많이 빼앗을 수는 없다.
 *
 * **상한 — 출몰 순간 시간당 군량 × 8시간** (2026-12-20, 공성전 격차 완화 결정 20 E · `Design/공성전_격차완화.html` §13). 녹봉이 없어 농지가 1/시간인
 * 도시가 매월 채운 창고를 한 번에 털리지 않게 — 「일꾼이 8시간 일한 몫」까지만 빼앗는다. 남은 도적의 비율은 상한을 건 뒤에 건다.
 * 출몰 순간의 요율(`rateAtSpawn`)이 없는 옛 도적떼는 상한이 없다.
 */
export function raidLoot(profile: PlayerProfile, raid: RaidState, grainNow: number, bandits: number): number {
  if (raid.bandits <= 0) return 0;
  const n = Math.max(0, Math.min(bandits, raid.bandits));
  const pct = raidLootPct(profile, raid);
  // 100배 단위로 셈한다(약탈률이 정수 %라 부동소수가 안 끼게)
  const full = raid.grainAtSpawn * pct;
  const capped = raid.rateAtSpawn !== undefined ? Math.min(full, raid.rateAtSpawn * RAID_LOOT_HOURS * 100) : full;
  return Math.max(0, Math.min(grainNow, Math.floor((capped * n) / (100 * raid.bandits))));
}

/** 약탈 상한 — 출몰 순간 시간당 군량의 이 시간치 (결정 20 E). 화면의 「8시간치」 */
export const RAID_LOOT_HOURS = 8;

/** 이 도적떼가 빼앗을 수 있는 가장 많은 군량 — 상한이 없으면 `null`. 농지 화면이 말한다 */
export const raidLootCap = (raid: RaidState): number | null =>
  raid.rateAtSpawn !== undefined ? Math.floor(raid.rateAtSpawn * RAID_LOOT_HOURS) : null;

/** 도적떼가 출정을 막는가 — 막으면 병영 [출정하기]·AI 참가비·온라인 대기열이 거절한다 */
export function raidBlocksSortie(profile: PlayerProfile): MetaResult {
  if (!raidActive(profile.raid) || firstRaidWaiting(profile.raid)) return { ok: true };
  return no('도적떼가 농지를 노리고 있습니다 — 농지 전투를 먼저 치르셔야 합니다', 'raid.blocksSortie');
}

// ── 파수꾼 ───────────────────────────────────────────────────

/** 파수꾼 칸 = 농지 레벨. 0이면 농지가 없다 */
export const guardSlots = (profile: PlayerProfile): number => buildingLevel(profile, 'farm');

/** 저장된 부대(공격대 · 수비대)에 속한 장수들 */
function squadOfficers(profile: PlayerProfile): Set<OfficerId> {
  return new Set(profile.squads.flatMap((s) => s.picks.map((p) => p.officer)));
}

/**
 * 장수가 서 있는 자리 — 공격대 · 수비대 · 농지 파수꾼 (2026-11-30 부대 통합). **한 장수는 셋 중 한 곳에만 선다**(기획자 결정).
 * 부대의 역할 이름(`SquadRole`)을 그대로 쓴다.
 */
export type OfficerDuty = 'attack' | 'defense' | 'guard';

/**
 * 장수가 어디에 서 있는가 — **판정하는 자리는 여기 하나다** (GDD §5.11 · 2026-11-30 부대 통합).
 *
 * 병영과 농지가 각자 판정하면 한쪽만 어긋나도 화면에는 아무 표시가 없다. 앞으로
 * 출장(다른 도시)이 붙으면 여기에 한 갈래가 더 생긴다. **부대가 먼저다** — 부대에
 * 든 장수는 파수꾼 칸에 남아 있어도(옛 데이터) 파수꾼으로 서지 않는다(`guardsOf`).
 * 두 부대에 함께 든 옛 데이터는 공격대로 본다.
 */
export function officerDuty(profile: PlayerProfile, officer: OfficerId): OfficerDuty | null {
  for (const role of ['attack', 'defense'] as const) {
    if (profile.squads.some((s) => s.role === role && s.picks.some((p) => p.officer === officer))) return role;
  }
  if ((profile.farmGuards ?? []).some((g) => g.officer === officer)) return 'guard';
  return null;
}

/**
 * 이 장수들을 `to`에 세우면 **다른 자리에서 빠질** 장수와 그 자리 — 화면이 확인창(「수비대에서 빠집니다」)을 띄울지 정한다.
 * 이미 `to`에 선 장수 · 아무 데도 없는 장수는 안 나온다. 실제로 빼는 것은 저장 문(`releaseOfficers`)이다.
 */
export function dutyMoves(
  profile: PlayerProfile, to: OfficerDuty, officers: readonly OfficerId[],
): { officer: OfficerId; from: OfficerDuty }[] {
  const out: { officer: OfficerId; from: OfficerDuty }[] = [];
  for (const officer of officers) {
    const from = officerDuty(profile, officer);
    if (from && from !== to) out.push({ officer, from });
  }
  return out;
}

/**
 * 이 장수들을 `keep` **밖의 자리에서 뺀다** — 저장 문(`saveSquadSlot` · `addSquad` · `updateSquad` · `setGuards`)이 부른다.
 * 다른 부대에서 빠지면 그 장수의 배치 칸도 함께 빠지고, 부대는 덜 찬 부대가 될 수 있다(저장은 되고 판에는 안 선다).
 * 부대원이 모두 빠져도 칸은 남는다(전적 · 방침을 지킨다) — 비우는 것은 사람의 일(`clearSquad`)이다.
 * **바뀐 것이 없으면 같은 객체를 돌려준다.**
 */
export function releaseOfficers(profile: PlayerProfile, officers: readonly OfficerId[], keep: OfficerDuty): PlayerProfile {
  const drop = new Set(officers);
  let next = profile;
  if (profile.squads.some((s) => s.role !== keep && s.picks.some((p) => drop.has(p.officer)))) {
    next = {
      ...next,
      squads: next.squads.map((s) => {
        if (s.role === keep || !s.picks.some((p) => drop.has(p.officer))) return s;
        const gone = new Set(s.picks.filter((p) => drop.has(p.officer)).map((p) => p.piece));
        const side = (cells: SquadCell[] | null): SquadCell[] | null => (cells ? cells.filter((c) => !gone.has(c.piece)) : null);
        return {
          ...s,
          picks: s.picks.filter((p) => !drop.has(p.officer)),
          deploy: { P1: side(s.deploy.P1), P2: side(s.deploy.P2) },
        };
      }),
    };
  }
  return keep === 'guard' ? next : releaseGuards(next, officers);
}

/**
 * **실제로 설 수 있는** 파수꾼 — 읽는 자리는 여기 하나다.
 *
 * 없는 장수 · 부대에 든 장수 · 겹친 기물·장수 · 칸(농지 레벨)을 넘친 것을 거른다.
 * 저장된 칸을 믿지 않는 이유는 농지 밖에서도 바뀌기 때문이다 — 부대 편성은 파수꾼을
 * 빼 가고(`releaseGuards`), 장수는 계정에서 빠질 수 있다.
 */
export function guardsOf(profile: PlayerProfile): RosterPick[] {
  const inSquad = squadOfficers(profile);
  const slots = guardSlots(profile);
  const pieces = new Set<string>();
  const officers = new Set<string>();
  const out: RosterPick[] = [];
  for (const g of profile.farmGuards ?? []) {
    if (out.length >= slots) break;
    if (!profile.roster[g.officer] || inSquad.has(g.officer)) continue;
    if (pieces.has(g.piece) || officers.has(g.officer)) continue;
    pieces.add(g.piece);
    officers.add(g.officer);
    out.push({ piece: g.piece, officer: g.officer });
  }
  return out;
}

/**
 * 파수꾼 편성이 성립하는가. **비우는 것은 언제나 된다**(빈 배열).
 *
 * - 농지가 있어야 하고, 칸은 농지 레벨만큼이다 — **다 채우지 않아도 된다**
 * - King은 언제나 있어야 한다(Lv1은 칸이 하나라 저절로 King 고정이다)
 * - 기물은 종류당 하나 · 장수도 한 번씩
 * - 보유한 장수다. 부대에 속한 장수는 **저장할 때 부대에서 빠진다**(`setGuards` — 2026-11-30 부대 통합, 확인은 화면이 받는다)
 */
export function validateGuards(profile: PlayerProfile, picks: readonly RosterPick[]): MetaResult {
  if (picks.length === 0) return { ok: true };
  const slots = guardSlots(profile);
  if (slots === 0) return no('농지를 먼저 지으셔야 합니다', 'raid.noFarm');
  if (picks.length > slots) return no(`파수꾼은 ${slots}명까지입니다 — 농지를 올리시면 늘어납니다`, 'raid.tooMany', { n: slots });
  if (!picks.some((p) => p.piece === 'King')) return no('파수꾼에는 King이 있어야 합니다', 'raid.needKing');
  if (new Set(picks.map((p) => p.piece)).size !== picks.length) return no('기물은 종류마다 하나입니다', 'raid.dupPiece');
  if (new Set(picks.map((p) => p.officer)).size !== picks.length) return no('같은 장수를 두 번 세우실 수 없습니다', 'raid.dupOfficer');
  for (const p of picks) {
    if (!profile.roster[p.officer]) return no('거느리지 않으신 장수입니다', 'raid.notOwned');
  }
  return { ok: true };
}

/** 파수꾼을 세운다 — 부대에 든 장수는 부대에서 빠진다(그 부대는 덜 찬 부대가 될 수 있다, 2026-11-30 부대 통합) */
export function setGuards(profile: PlayerProfile, picks: readonly RosterPick[]): PlayerProfile {
  const check = validateGuards(profile, picks);
  if (!check.ok) rejectWith(check);
  const released = releaseOfficers(profile, picks.map((p) => p.officer), 'guard');
  return { ...released, farmGuards: picks.map((p) => ({ piece: p.piece, officer: p.officer })) };
}

/**
 * 파수꾼 칸에서 뺀다 — 부대 저장이 부른다(`releaseOfficers`). 확인창은 화면의 일이고, 여기는 빼기만 한다.
 * 2026-11-30부터는 반대 방향(파수꾼이 부대 장수를 빼 오는 것)도 있다 — 덜 찬 부대도 저장되기 때문이다.
 */
export function releaseGuards(profile: PlayerProfile, officers: readonly OfficerId[]): PlayerProfile {
  const drop = new Set(officers);
  const guards = profile.farmGuards ?? [];
  if (!guards.some((g) => drop.has(g.officer))) return profile;
  return { ...profile, farmGuards: guards.filter((g) => !drop.has(g.officer)) };
}

/** 이 구성을 부대로 저장하면 농지에서 빠질 장수들 — 화면이 확인창을 띄울지 정한다(다른 부대에서 빠질 장수까지는 `dutyMoves`) */
export const guardsTakenBy = (profile: PlayerProfile, picks: readonly RosterPick[]): OfficerId[] =>
  picks.map((p) => p.officer).filter((id) => officerDuty(profile, id) === 'guard');

// ── 출몰 · 마감 (서버) ─────────────────────────────────────────

/**
 * 도적떼의 시계를 민다 — **서버가 계정을 읽을 때마다** 부른다.
 *
 * 1. 살아 있는 도적떼의 마감이 지났으면 **항복으로 정산한다** — 10분을 넘긴 `pending`,
 *    결과 없이 60분을 넘긴 `fighting`. 앱을 꺼 두어도 다음 조회 때 정산된다.
 * 2. `spawn`이면 오늘 아직 안 왔고 농지가 있으면 **출몰시킨다.**
 *
 * 정산이 먼저다 — 어제 23:58에 와서 오늘 00:30에 들어오면, 어제 것을 항복으로 끝내고
 * 오늘 것이 새로 온다. **바뀐 것이 없으면 같은 객체를 돌려준다**(`syncCity()`와 같은 규약).
 *
 * 군량은 이미 정산된 계정을 받는다고 본다(`syncCity()` 뒤에 부른다) — 약탈의 「지금
 * 군량」과 출몰의 기준 군량이 둘 다 그 값이다.
 */
export function syncRaid(
  profile: PlayerProfile, nowMs: number, opts: { spawn: boolean; outages?: readonly Outage[] },
): PlayerProfile {
  const now = Math.floor(nowMs);
  if (!Number.isFinite(now) || now <= 0) return profile;
  let next = profile;
  const outages = opts.outages ?? [];

  // 대기 중 응전 마감 · 싸우다 끊긴 판 — 지는 판을 끊어도 이득이 없게 항복 약탈 ≥ 패배 약탈 (GDD §5.11)
  const raid = next.raid;
  const autoAt = raidAutoSurrenderAt(next);
  // 점검이 끼었으면 약탈 없이 물러간다 — 항복보다 먼저 본다 (2026-12-18 기획자, `maintenance.ts`)
  const cut = raid && autoAt !== null ? raidCutAt(next, raid, autoAt, now, outages) : null;
  if (raid && cut !== null) next = withdraw(next, raid, cut);
  else if (raid && autoAt !== null && now >= autoAt) next = surrender(next, raid, autoAt);

  // 첫 도적떼는 며칠 뒤에 물리칠 수도 있다 — 끝낸 그날은 또 안 온다(하루 한 번, 2026-12-17)
  const settledToday = next.raid?.first === true && next.raid.settledAt !== undefined && raidDay(next.raid.settledAt) === raidDay(now);
  // 점검 30분 전부터 끝날 때까지는 새로 안 온다 — 싸울 수 없는 도적떼가 약탈만 하게 된다
  if (opts.spawn && maintenanceBlocking(outages, now) === null && !raidActive(next.raid) && !settledToday && next.raid?.day !== raidDay(now) && guardSlots(next) > 0) {
    next = {
      ...next,
      raid: { day: raidDay(now), bandits: guardSlots(next), spawnedAt: now, grainAtSpawn: next.grain, rateAtSpawn: grainPerHour(next, now), status: 'pending' },
    };
  }
  return next;
}

/**
 * **첫 도적떼** (2026-12-17 기획자) — 농지를 처음 세운 증축에서 서버가 부른다. 도적떼를 한 번이라도 만난 계정은 그대로다.
 * 그날의 도적떼를 대신하고(`day`), 끝나기 전에는 새로 안 온다
 */
export function spawnFirstRaid(profile: PlayerProfile, nowMs: number): PlayerProfile {
  if (profile.raid || raidWinsOf(profile) > 0 || guardSlots(profile) === 0) return profile;
  const now = Math.floor(nowMs);
  return {
    ...profile,
    raid: { day: raidDay(now), bandits: guardSlots(profile), spawnedAt: now, grainAtSpawn: profile.grain, rateAtSpawn: grainPerHour(profile, now), status: 'pending', first: true },
  };
}

/**
 * 첫 도적떼에 세우라고 권할 장수 — 부대 · 농지에 안 선 성한 장수 가운데 도적단보다 센 가장 센 한 명. 없으면 부대에 선 장수까지 본다.
 * 아무도 못 이기면 가장 센 장수
 */
export function guardAdvice(profile: PlayerProfile): { officer: OfficerId; power: number; foe: number } | null {
  const raid = profile.raid;
  if (!raid) return null;
  const foe = unitSumPower(banditRoster(raid.bandits));
  const all = (Object.keys(profile.roster) as OfficerId[])
    .filter((id) => profile.roster[id]!.injuredAt === undefined)
    .map((officer) => ({ officer, free: officerDuty(profile, officer) === null, foe, power: unitSumPower(toRosterEntries(profile, [{ piece: 'King', officer }])) }))
    .sort((a, b) => b.power - a.power || a.officer.localeCompare(b.officer));
  const best = all.find((x) => x.free && x.power > foe) ?? all[0];
  return best ? { officer: best.officer, power: best.power, foe } : null;
}

/**
 * 항복 — 자동(대기 10분 · 전투 60분) · 본인 · 관리자 셋이 모두 여기를 지난다. **들고 간 아이템도 여기서 내려놓는다**
 * (성립한 판은 소모, `settleCarried`). 예전에는 본인 · 관리자 길만 바깥에서 비워서, 60분에 버려진 판의 줄이 남아
 * 그 청낭서가 다음 도적떼 판을 지켰다(2026-10-21 관리자 세션이 찾았다). 대기 중 항복은 나간 것이 없어 아무 일도 없다.
 */
function surrender(profile: PlayerProfile, raid: RaidState, at: number): PlayerProfile {
  const loot = raidLoot(profile, raid, profile.grain, raid.bandits);
  return settleCarried({
    ...profile,
    grain: profile.grain - loot,
    raid: { ...raid, status: 'surrendered', loot, settledAt: at },
  }, true, 'raid');
}

/**
 * 점검(또는 5분 넘게 꺼진 서버)이 이 도적떼를 끊은 시각 — 싸우는 판은 점검 시작에, 기다리는 도적떼는 **새 판을 막는 순간**(30분 전)에 끊긴다
 * (그때부터 [지금 전투]를 못 누른다). 마감(`autoAt`)보다 늦으면 끊지 않는다 — 이미 제 시각에 정산됐다.
 */
function raidCutAt(profile: PlayerProfile, raid: RaidState, autoAt: number, now: number, outages: readonly Outage[]): Cut | null {
  if (raid.status === 'fighting' && raid.battle) return cutAt(outages, raid.battle.startedAt, autoAt, now);
  if (raid.status === 'pending' && !firstRaidWaiting(raid)) return cutAt(outages, raid.spawnedAt, autoAt, now, true);
  return null;
}

/**
 * **도적떼가 물러갔다** — 점검 · 서버 문제로 끊긴 도적떼 (2026-12-18 기획자). 약탈도 보상도 없고, 들고 간 아이템과 친 철조망을 돌려준다.
 * 그날의 도적떼로 센다(`day` 그대로 — 같은 날 또 오지 않는다).
 */
function withdraw(profile: PlayerProfile, raid: RaidState, cut: Cut): PlayerProfile {
  const wire = raid.status === 'fighting' && raid.battle?.wire ? { raidWire: raidWireOf(profile) + 1 } : {};
  return settleCarried({
    ...profile, ...wire,
    raid: { ...raid, status: 'withdrawn', loot: 0, settledAt: cut.at, cutBy: cut.kind },
  }, false, 'raid');
}

/** [항복] — 출몰한 도적 수만큼 약탈당한다. 전투 중이어도 된다(전투 화면의 항복) */
export function surrenderRaid(profile: PlayerProfile, nowMs: number): PlayerProfile {
  const raid = profile.raid;
  if (!raid || !raidActive(raid)) throw new Error('항복할 도적떼가 없습니다');
  return surrender(profile, raid, Math.floor(nowMs));
}

// ── 자동 전투 (2026-11-27 기획자) ─────────────────────────────
//
// 판을 두지 않고 **전투력으로 결말을 낸다** — 오래 하다 보면 「군량은 지키고 싶은데 싸우기는 번거로운」 날을 위한 편의다.
//
// | 예측 | 결말 |
// |---|---|
// | 승리(아군 전투력 > 도적 전투력) | 약탈 없음 · **보상도 없음** |
// | 패배(같거나 낮음) | 항복과 같은 약탈(출몰한 도적 전부) |
//
// 전투력은 대전의 계수로 낸 유닛 합(`unitSumPower`)이다 — 파수꾼 · 도적은 1 ~ 5명이라 부대 전투력(3 ~ 5명)의 꼴을 못 쓰고,
// 인원 항 · 상수가 없는 합이라 인원이 달라도 같은 자로 잰다(부대 통합 3단계). 성채 · 판 크기는 안 본다. 부상 · 컬렉션도 대전의 전투력처럼 안 본다.
// 화면의 예측과 서버의 정산이 **같은 함수**를 부른다 — 화면이 본 예측과 다르면 서버가 거절한다(`expectWin`).

export interface RaidAutoForecast {
  /** 실제로 설 파수꾼(`guardsOf`)의 전투력 — 없으면 0 */
  mine: number;
  /** 도적 전투력 */
  theirs: number;
  /** 이긴다고 보는가 — `mine > theirs` */
  win: boolean;
  /** 지면 빼앗길 군량 — 지금 군량 기준(항복과 같은 셈). 이기면 0 */
  loot: number;
}

export function raidAutoForecast(profile: PlayerProfile): RaidAutoForecast | null {
  const raid = profile.raid;
  if (!raid) return null;
  const mine = unitSumPower(toRosterEntries(profile, guardsOf(profile)));
  const theirs = unitSumPower(banditRoster(raid.bandits));
  const win = mine > theirs;
  return { mine, theirs, win, loot: win ? 0 : raidLoot(profile, raid, profile.grain, raid.bandits) };
}

/** [자동 전투]를 할 수 있는가 — 출몰해 있고(싸우는 중이 아니고) 마감 전. 파수꾼이 없어도 된다(패배로 예측된다) */
export function canAutoRaid(profile: PlayerProfile, nowMs: number): MetaResult {
  const raid = profile.raid;
  if (!raid || !raidActive(raid)) return no('오늘은 도적떼가 없습니다', 'raid.none');
  if (raid.status === 'fighting') return no('이미 전투가 시작되었습니다', 'raid.started');
  if (nowMs >= raidDeadline(profile, raid)) return no('시간이 지났습니다 — 항복으로 처리됩니다', 'raid.expired');
  return { ok: true };
}

/**
 * 자동 전투를 정산한다 — 결말은 `won`(약탈 · 보상 없음) 아니면 `lost`(항복과 같은 약탈)이고 `auto: true`가 붙는다.
 * `expectWin`을 주면 그 예측과 다를 때 거절한다(`raid.autoChanged`) — 화면을 연 뒤 파수꾼이 바뀌었다 등.
 */
export function autoRaid(profile: PlayerProfile, nowMs: number, expectWin?: boolean): PlayerProfile {
  const check = canAutoRaid(profile, nowMs);
  if (!check.ok) rejectWith(check);
  const raid = profile.raid!;
  const f = raidAutoForecast(profile)!;
  if (expectWin !== undefined && expectWin !== f.win) {
    rejectWith({ reason: '그사이 형세가 바뀌었습니다 — 다시 확인해 주십시오', code: 'raid.autoChanged' });
  }
  const at = Math.floor(nowMs);
  return {
    ...(f.win ? scorePassRaid(profile, { won: true, direct: false }, at) : profile),
    grain: profile.grain - f.loot,
    ...(f.win ? { raidWins: raidWinsOf(profile) + 1 } : {}),
    raid: { ...raid, status: f.win ? 'won' : 'lost', loot: f.loot, auto: true, settledAt: at },
  };
}

/** 도적떼를 막아 낸 횟수 — 직접 전투 · AI 자동전투의 승리 (`PlayerProfile.raidWins`, 없으면 0) */
export function raidWinsOf(profile: PlayerProfile): number {
  return profile.raidWins ?? 0;
}

// ── 철조망 (2026-12-14 기획자) ─────────────────────────────

/** 철조망 한 개의 값 — 장터 [도시 물자]에서 산다 */
export const RAID_WIRE_GOLD = 1;
/** 쌓아 둘 수 있는 수 — 한 판에 하나씩 쓰므로 넉넉하다. 상한은 「잘못 눌러 금화를 다 쓰는」 것만 막는다 */
export const RAID_WIRE_MAX = 99;

/** 가진 철조망 수 (`PlayerProfile.raidWire`, 없으면 0) */
export const raidWireOf = (profile: PlayerProfile): number => profile.raidWire ?? 0;

/** 철조망을 살 수 있나 — 농지가 있어야 쓸 데가 있다 */
export function canBuyRaidWire(profile: PlayerProfile): MetaResult {
  if (buildingLevel(profile, 'farm') < 1) return no('농지가 없습니다 — 철조망은 농지의 도적단 퇴치에 씁니다', 'wire.noFarm');
  if (raidWireOf(profile) >= RAID_WIRE_MAX) return no(`철조망을 더 둘 자리가 없습니다 — ${RAID_WIRE_MAX}개`, 'wire.full', { max: RAID_WIRE_MAX });
  if (profile.gold < RAID_WIRE_GOLD) {
    return { ok: false, reason: `금화가 부족합니다 — ${profile.gold}/${RAID_WIRE_GOLD}`, code: 'market.notEnoughGold', params: { have: profile.gold, need: RAID_WIRE_GOLD } };
  }
  return { ok: true };
}

/** 철조망 하나를 산다 — 금화 · 재고 둘 다 서버 소유라 **부르는 자리는 서버다**(`POST /market/wire`) */
export function applyBuyRaidWire(profile: PlayerProfile): PlayerProfile {
  const check = canBuyRaidWire(profile);
  if (!check.ok) rejectWith(check);
  return { ...profile, gold: profile.gold - RAID_WIRE_GOLD, raidWire: raidWireOf(profile) + 1 };
}

// ── 전투 (서버) ─────────────────────────────────────────────

/** [지금 전투]를 누를 수 있는가 */
export function canStartRaid(profile: PlayerProfile, nowMs: number): MetaResult {
  const raid = profile.raid;
  if (!raid || !raidActive(raid)) return no('오늘은 도적떼가 없습니다', 'raid.none');
  if (raid.status === 'fighting') return no('이미 전투가 시작되었습니다', 'raid.started');
  if (nowMs >= raidDeadline(profile, raid)) return no('시간이 지났습니다 — 항복으로 처리됩니다', 'raid.expired');
  const guards = guardsOf(profile);
  if (guards.length === 0) return no('농지에 파수꾼이 없습니다 — 파수꾼을 세우셔야 싸우실 수 있습니다', 'raid.noGuards');
  if (!guards.some((g) => g.piece === 'King')) return no('파수꾼에 King이 없습니다', 'raid.needKing');
  return { ok: true };
}

/**
 * 전투를 시작한다 — **시드는 서버가 준다.** 이 순간 그날의 도적떼를 써 버린다.
 *
 * 시드를 클라이언트가 고르면 로컬에서 여러 시드로 싸워 보고 이긴 판만 낼 수 있다.
 * 하루 한 번에 참가비도 없어 AI 대전보다 유인이 크다. 파수꾼도 여기서 굳힌다 —
 * 전투 중에 농지 화면에서 바꿔도 재생 검증은 시작할 때의 편성으로 판을 다시 만든다.
 */
export function startRaid(profile: PlayerProfile, nowMs: number, seed: number, wire = false): PlayerProfile {
  const check = canStartRaid(profile, nowMs);
  if (!check.ok) rejectWith(check);
  // 철조망 (2026-12-14) — 판이 열리는 순간 재고에서 하나 빠진다. 돌려주지 않는다(항복 · 패배여도)
  if (wire && raidWireOf(profile) < 1) rejectWith({ reason: '철조망이 없습니다', code: 'wire.none' });
  const stock = wire ? raidWireOf(profile) - 1 : raidWireOf(profile);
  const raid = profile.raid!;
  return {
    ...profile,
    ...(wire ? { raidWire: stock } : {}),
    raid: {
      ...raid, status: 'fighting',
      battle: { seed: seed >>> 0, startedAt: Math.floor(nowMs), guards: guardsOf(profile), ...(wire ? { wire: true as const } : {}) },
    },
  };
}

/**
 * 판의 설정 — 클라이언트(로컬 전투)와 서버(재생 검증)가 **같은 함수로** 만든다.
 *
 * 도적은 농지 레벨이 아니라 **출몰 순간에 굳은 수**(`raid.bandits`)에서 나온다. 부상은
 * 전투를 시작한 시각 기준이다 — 재생할 때 「지금」을 넣으면 그새 나은 장수가 온전하게
 * 서서 다른 판이 된다.
 */
export function raidBattleConfig(profile: PlayerProfile): BattleConfig & { humanSide: Side } {
  const raid = profile.raid;
  if (raid?.status !== 'fighting' || !raid.battle) throw new Error('진행 중인 도적떼 전투가 없습니다');
  const { seed, startedAt, guards, wire } = raid.battle;
  return {
    matchId: `raid-${raid.day}-${seed}`,
    seed,
    mode: raidMode(guards.length),
    scenario: 'raid',
    // 도적은 게임용 AI의 도적 걸음(2026-12-18 기획자) — King은 파수꾼 King으로, 나머지는 그 앞에서 함께 내려온다
    ai: { [BANDIT_SIDE]: 'raid' },
    ...(wire ? { wire: true } : {}),
    rosters: { P1: toRosterEntries(profile, guards, startedAt), P2: banditRoster(raid.bandits) },
    humanSide: GUARD_SIDE,
  };
}

// ── 끊긴 판 되살리기 (2026-10-15) ─────────────────────────────

/** 싸우는 판이 버려진 것으로 정산되기까지 남은 시간(시작 + 60분) — 싸우는 중이 아니면 0 */
export const raidAbandonRemainingMs = (raid: RaidState | undefined, nowMs: number): number =>
  raid?.status === 'fighting' && raid.battle ? Math.max(0, raid.battle.startedAt + RAID_ABANDON_MS - nowMs) : 0;

/** 끊긴 채 60분이 지나 서버가 항복으로 정산한 판인가 — 사람이 누른 항복과 알림이 다르다 */
export const raidAbandoned = (raid: RaidState | undefined): boolean =>
  raid?.status === 'surrendered' && !!raid.battle && raid.settledAt === raid.battle.startedAt + RAID_ABANDON_MS;

/** 서버에 덧붙여 둔 의도 — 없으면 빈 배열 */
export const raidIntentsOf = (raid: RaidState | undefined): readonly Intent[] => raid?.battle?.intents ?? [];

/** 덧붙여 둔 의도를 재생한 판 — 끊긴 자리(다음 사람 차례)에서 멈춘다. 클라이언트의 재개와 서버의 덧붙이기가 함께 쓴다 */
export function resumeRaidState(profile: PlayerProfile, intents: readonly Intent[] = raidIntentsOf(profile.raid)):
  { ok: true; state: BattleState } | { ok: false; reason: string } {
  return resumeRaidConfig(raidBattleConfig(profile), intents);
}

/** 판의 설정과 의도로 끊긴 자리를 — 서버가 재생 기억을 데울 때도 부른다(`replayWarm.ts`) */
export function resumeRaidConfig({ humanSide, ...config }: RaidSetup['config'], intents: readonly Intent[]): ReturnType<typeof replayPrefix> {
  return replayPrefix({
    matchId: config.matchId, ...(config.mode ? { mode: config.mode } : {}), scenario: 'raid', seed: config.seed,
    humanSide, rosters: config.rosters, deploy: null, humanIntents: intents, ...(config.wire ? { wire: true } : {}),
    ...(config.ai?.[BANDIT_SIDE] ? { aiStyle: config.ai[BANDIT_SIDE] } : {}),
  });
}

/**
 * 싸우는 판을 **계정 없이** 다시 돌려 볼 값 (2026-12-17) — 서버가 싸우는 동안 계정 대신 이것만 읽는다(`fight_log` 표).
 * 명단은 계정에서 다시 만드는 값이라, 계정이 바뀌면 서버가 이것도 다시 만든다.
 */
export interface RaidSetup { startedAt: number; config: ReturnType<typeof raidBattleConfig> }

/** 싸우는 중이 아니거나 판을 못 만드는 명단이면 `null` — 계정을 쓰는 길에서 부르므로 던지지 않는다 */
export function raidSetupOf(profile: PlayerProfile): RaidSetup | null {
  const raid = profile.raid;
  if (raid?.status !== 'fighting' || !raid.battle) return null;
  try {
    return { startedAt: raid.battle.startedAt, config: raidBattleConfig(profile) };
  } catch {
    return null;
  }
}

/**
 * 싸우는 동안 낸 의도를 **판 하나에** 덧붙인다 — **덧붙이기만 받는다**(규칙은 `intentLog.ts`, AI 대전과 같다).
 * 새로 받은 것이 없으면 `intents`가 `have` 그대로다.
 */
export function appendToRaid(config: RaidSetup['config'], have: readonly Intent[], from: number, intents: readonly Intent[]):
  { ok: true; intents: readonly Intent[] } | { ok: false; reason: string; code: string; params?: ReasonParams } {
  const r = appendIntentLog(have, from, intents, (next) => resumeRaidConfig(config, next));
  if (!r.ok) {
    return r.kind === 'gap'
      ? { ok: false, reason: r.reason, code: 'raid.intentsGap', params: { have: r.have } }
      : { ok: false, reason: r.reason, code: 'raid.intentsRejected' };
  }
  return { ok: true, intents: r.next ?? have };
}

/** 계정에 대고 덧붙인다 — 판은 `appendToRaid` */
export function appendRaidIntents(profile: PlayerProfile, from: number, intents: readonly Intent[]):
  { ok: true; profile: PlayerProfile } | { ok: false; reason: string; code: string; params?: ReasonParams } {
  const raid = profile.raid;
  if (raid?.status !== 'fighting' || !raid.battle) return { ok: false, reason: '진행 중인 도적떼 전투가 없습니다', code: 'raid.notFighting' };
  const have = raidIntentsOf(raid);
  const r = appendToRaid(raidBattleConfig(profile), have, from, intents);
  if (!r.ok) return r;
  if (r.intents === have) return { ok: true, profile };
  return { ok: true, profile: { ...profile, raid: { ...raid, battle: { ...raid.battle, intents: [...r.intents] } } } };
}

/** 정산에 올라온 의도가 **덧붙여 둔 수로 시작하는가** — 처음부터 다른 수로 다시 둔 판을 막는다 */
export function startsWithRaidIntents(raid: RaidState | undefined, humanIntents: readonly Intent[]): boolean {
  return startsWithIntents(raidIntentsOf(raid), humanIntents);
}

export interface RaidBattleEnd {
  /** 이긴 진영. `null`이면 무승부(시간 상한에서 HP 합까지 같음) */
  winner: Side | null;
  /** 판이 끝났을 때 살아 있는 도적 수 */
  banditsAlive: number;
  /** 이 판에서 다친 파수꾼과 원인(`countInjuries`) — 부상이 된다 */
  injuries: readonly InjuryHit[];
}

/**
 * 끝난 판을 정산한다. **전적에는 안 센다** — 상대가 사람이 고른 것이 아니라 도시가 받은
 * 것이다(GDD §5.11).
 *
 * | 결말 | |
 * |---|---|
 * | 승리 | 대전의 「약한 상대에게 승」 군량 · 자재 + 카드는 C~D 한 장 (`grantBattleRewards(…, 'weakWin', …, 'raid')` — 2026-11-26 기획자) |
 * | 패배 | 살아 있는 도적 × 10% 약탈. 패배 카드는 없다 |
 * | 무승부 | 없음 |
 */
export function settleRaid(profile: PlayerProfile, end: RaidBattleEnd, nowMs: number): PlayerProfile {
  const raid = profile.raid;
  if (raid?.status !== 'fighting' || !raid.battle) throw new Error('진행 중인 도적떼 전투가 없습니다');
  const at = Math.floor(nowMs);
  // 안 나간 부상 장수는 낫고(2026-12-14 기획자 — 도적떼도 한 판이다), 다친 파수꾼은 부상이 된다.
  // 청낭서를 들고 나간 판은 아무도 안 다친다 (2026-09-23, GDD §6.5)
  let next = recoverBenched(profile, raid.battle.guards.map((g) => g.officer), at);
  const hurt = injuriesAfterShield(next, 'raid', end.injuries);
  if (hurt.length) next = applyInjuries(next, hurt, at);

  if (end.winner === GUARD_SIDE) {
    const { profile: rewarded, rewards } = grantBattleRewards(next, RAID_WIN_REWARD, raid.battle.seed, 'raid', at);
    return { ...scorePassRaid(rewarded, { won: true, direct: true }, at), raidWins: raidWinsOf(rewarded) + 1, raid: { ...raid, status: 'won', loot: 0, rewards, settledAt: at } };
  }
  next = scorePassRaid(next, { won: false, direct: true }, at);
  if (end.winner === null) {
    return { ...next, raid: { ...raid, status: 'drawn', loot: 0, settledAt: at } };
  }
  const loot = raidLoot(next, raid, next.grain, end.banditsAlive);
  next = { ...next, grain: next.grain - loot };
  return { ...next, raid: { ...raid, status: 'lost', loot, settledAt: at } };
}
