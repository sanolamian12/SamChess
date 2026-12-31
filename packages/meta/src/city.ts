/**
 * 도시 — 레벨 · 건물 · 군량 시간 충전 · 부상과 치료
 * (pptx 41·54~59쪽 · GDD §5. 2026-08-18 시작, 2026-09-04 건물로 전면 개편)
 *
 * ────────────────────────────────────────────────────────────────
 * 도시 레벨이 정하는 것은 둘뿐이다 ★
 * ────────────────────────────────────────────────────────────────
 *
 * **증축 자재 값**과 **건물 해금 게이트**. 생산량 · 상한 · 캐릭터 풀 · 부대 상한은
 * 예전에 이 레벨 하나가 전부 정했는데, 2026-09-04에 **건물 일곱**으로 갈라졌다.
 * 같은 값을 정하는 출처가 둘이면 어느 쪽이 정본인지 코드에 안 적히기 때문이다 —
 * 그래서 `city.json`에서 열 넷이 아예 사라졌고, 여기가 그 값을 읽는 자리다.
 *
 * ────────────────────────────────────────────────────────────────
 * 시계는 **밖에서 넣는다** ★
 * ────────────────────────────────────────────────────────────────
 *
 * `@samchess/meta`는 `Date.now()`를 부르지 않는다. 룰 엔진의 재현성 규칙과 같은
 * 이유이기도 하지만, 여기서는 **테스트로 고정하려면 그래야 하기 때문**이다 —
 * 「세 시간 뒤에 군량이 셋 찬다」·「한 시간 뒤에 부상이 낫는다」를 실제로 기다려
 * 확인할 수는 없다. `screens/backdrop.ts`의 `bandForHour(h)`와 같은 규약이다.
 *
 * **지금 시각을 넣는 자리는 `client/src/screens/App.tsx` 하나이고, 부르는 것도
 * `syncCity()` 하나다.** 군량 · 부상 · 병원 셋이 각자 정산 함수를 가지면 화면이
 * 셋 다 부르기를 기대하게 되는데, 하나를 잊으면 조용히 낡은 값이 남는다.
 *
 * ────────────────────────────────────────────────────────────────
 * 숫자를 여기 적지 않는다
 * ────────────────────────────────────────────────────────────────
 *
 * 해금 레벨 · 효과 값 · 부상 시간 · 부대 상한은 전부 엑셀 「도시 건물」 시트에서
 * 온다(`CITY_LEVELS` · `BUILDINGS` · `CITY_RULES`). 「기획 수치의 정본은
 * 엑셀이다」 — GDD §4.3 레벨업 카드 표와 §5 증축 자재 표가 각각 한 번씩
 * 낡아 어긋났던 자리다.
 */

import { BUILDINGS, CITY_LEVELS, CITY_RULES, ECONOMY, buildingById, officerById } from '@samchess/data';
import type { BuildingId } from '@samchess/data';
import { battleWinsOf } from './wins.ts';
import type { InjuryHit, OfficerId, StatPenalty } from '@samchess/rules';
import { hasWounds, mergeWounds, woundPenalty } from '@samchess/rules';
import { collectForgeResearch } from './forge.ts';
import { collectResearch } from './academy.ts';
import { cityBonus, shortenMs } from './cityBonus.ts';
import { ownedOfficers } from './profile.ts';
import type { MetaResult, OfficerInstance, PlayerProfile } from './types.ts';
import { rejectWith } from './reject.ts';
import { scorePassUpgrade } from './passScore.ts';
import { cityWorks, nextRateEdge, syncStipend } from './stipend.ts';

/** 한 시간. 생산량이 「시간당」이라 눈금의 단위가 이것이다 */
export const MS_PER_HOUR = 3_600_000;
const MS_PER_MIN = 60_000;

/** 도시 레벨 한 줄. 범위 밖이면 Lv1로 물러난다 — 던지면 화면이 첫 칸에서 멈춘다 */
export const cityLevel = (level: number) =>
  CITY_LEVELS.find((c) => c.level === level) ?? CITY_LEVELS[0]!;

/** 데이터가 아는 가장 높은 도시 레벨(황궁 포함). 화면이 `10`을 적지 않게 */
export const MAX_CITY_LEVEL: number = CITY_LEVELS[CITY_LEVELS.length - 1]!.level;
/** 황제 없이 갈 수 있는 끝 — `maxCityLevel()`과 같은 데이터에서 (2026-12-17, 황제 안내가 말한다) */
export const MAX_CITY_LEVEL_NO_EMPEROR: number = Math.max(...CITY_LEVELS.filter((c) => !c.requiresEmperor).map((c) => c.level));

// ── 황제 · 황궁 (GDD §5.5) ─────────────────────────────────────

/**
 * 헌제를 보유했는가. **효과는 「도시 레벨 상한이 하나 올라간다」 하나뿐이다.**
 *
 * 2026-08-17에 「지금 효과는 없다 — 도시 시설(황궁)이 붙을 때 정한다」로 미뤄
 * 두었던 자리가 여기서 채워졌다(2026-09-04). 등급 `E`는 헌제 한 명뿐이라
 * 개수가 아니라 있고 없음이다 (GDD §4.1).
 *
 * **보관함에 있어도 보유다** (2026-09-14) — 풀이 가득 찬 채로 헌제를 뽑으면 보관함에
 * 남는데, 그것을 안 세면 Lv10에서 기회를 다 쓴 계정은 궁궐도 도시도 못 올려
 * 영원히 황궁에 닿지 못한다. 증축 조건의 장수 수와 같은 셈(`ownedOfficers`)이다.
 */
export const hasEmperor = (profile: PlayerProfile): boolean =>
  ownedOfficers(profile).some((id) => officerById.get(id)?.grade === 'E');

/**
 * 이 계정이 갈 수 있는 가장 높은 도시 레벨.
 *
 * **헌제가 없으면 `requiresEmperor`인 레벨 앞에서 멈춘다.** 데이터가 그 경계를
 * 들고 있으므로 여기서 `9`도 `10`도 적지 않는다.
 */
export const maxCityLevel = (profile: PlayerProfile): number => {
  const emperor = hasEmperor(profile);
  const reachable = CITY_LEVELS.filter((c) => emperor || !c.requiresEmperor);
  return reachable[reachable.length - 1]!.level;
};

// ── 건물 (GDD §5.2~§5.4) ───────────────────────────────────────

/**
 * 계정이 가진 건물 레벨. **`0`은 「아직 안 지었다」**이고 기본 건물은 늘 1 이상이다.
 *
 * ★ **건물 레벨을 읽는 자리는 여기 하나다.** `profile.buildings[id]`를 직접 펴면
 * 되접힌 옛 계정이나 손으로 고친 저장에서 `undefined`가 새어 나가고, 그것이
 * `values[level - 1]`에 닿으면 화면에 `undefined`가 뜬다 —
 * `statPicksOf()` · `tacticsOf()`가 성장 스택에 세운 규약과 같은 자리다.
 */
export const buildingLevel = (profile: PlayerProfile, id: BuildingId): number =>
  Math.max(0, Math.floor(profile.buildings?.[id] ?? 0));

/**
 * 그 건물이 그 레벨에서 정하는 값.
 *
 * **`level === 0`은 「안 지었을 때의 값」이다** — 대개 0이지만 농지만 `1`이다
 * (농지가 없어도 시간당 1은 찬다. 아예 안 차면 농지를 짓기 전까지 대전을 못
 * 하는데, 잠기는 것이 아니라 **느린 것**이라야 한다 — GDD §5.4).
 * 값이 없는 건물(시장·대장간, 품목 표 미정)은 `0`이다.
 */
export function buildingValue(id: BuildingId, level: number): number {
  const effect = buildingById.get(id)?.effect;
  if (!effect) return 0;
  if (level <= 0) return effect.absent ?? 0;
  return effect.values[Math.min(level, effect.values.length) - 1] ?? 0;
}

/** 계정 기준으로 그 건물이 지금 내고 있는 값 */
export const buildingEffect = (profile: PlayerProfile, id: BuildingId): number =>
  buildingValue(id, buildingLevel(profile, id));

/**
 * 도시를 한 단계 올릴 때 **함께 올리는 건물 수** — 서로 다른 건물을 한 단계씩 (GDD §5.2, 2026-11-23 기획자).
 *
 * 예전에는 증축이 「건설 기회」 셋을 주고 [건물 관리]에서 따로 썼다(같은 건물에 몰아 쓸 수도 있었다). 이제는 장수 레벨업이
 * 능력치 · 책략을 고르며 오르듯 **증축하는 그 한 수에 고른다** — 단계가 하나다. 값은 엑셀의 `buildActionsPerUpgrade` 그대로다.
 */
export const UPGRADE_PICKS = CITY_RULES.buildActionsPerUpgrade;

/** 새 계정의 건물 — 기본 셋은 Lv1, 추가 넷은 0(안 지음) */
export const initialBuildings = (): Record<BuildingId, number> =>
  Object.fromEntries(
    BUILDINGS.map((b) => [b.id, b.kind === 'basic' ? 1 : 0]),
  ) as Record<BuildingId, number>;

/**
 * 건물을 짓거나 올릴 수 있게 되는 도시 레벨 (GDD §5.2).
 *
 * ★ **레벨별 해금 표가 아니라 상수 하나다** (2026-09-04에 바로잡음). pptx 57쪽의
 * 격자를 조건표로 읽었었는데, 그것은 「기회를 3회씩 쓰면 어디까지 가나」를 순서대로
 * 놓아 본 **시뮬레이션**이었다. 도시가 이 레벨 이상이면 무엇이든 짓거나 올릴 수
 * 있고, 남은 제한은 **건설 기회**뿐이다.
 */
export const BUILD_CITY_LEVEL = CITY_RULES.buildCityLevel;

/**
 * 이번 증축에서 고를 건물 수.
 *
 * | 경우 | 수 |
 * |---|---|
 * | 오른 레벨이 아직 건물을 못 짓는다(`BUILD_CITY_LEVEL` 밑) | 0 |
 * | **황궁으로 오르는 증축**(`MAX_CITY_LEVEL`) | 0 — 모든 건물이 최대가 된다(2026-11-23 기획자) |
 * | 그 밖 | `UPGRADE_PICKS`, 최대가 아닌 건물이 그보다 적으면 그 수 |
 *
 * 서로 다른 건물이라, 한 건물만 몰아 올린 계정은 끝에서 고를 곳이 모자랄 수 있다 — 그때는 남은 만큼만 고른다.
 */
export function upgradePickCount(profile: PlayerProfile): number {
  const to = profile.cityLevel + 1;
  if (to < BUILD_CITY_LEVEL || to >= MAX_CITY_LEVEL) return 0;
  return Math.min(UPGRADE_PICKS, BUILDINGS.filter((b) => buildingLevel(profile, b.id) < b.maxLevel).length);
}

/**
 * **궁궐을 반드시 고르는 증축** — 홀수 레벨로 오를 때(3 · 5 · 7 · 9, 2026-11-24 기획자). 고를 셋 중 하나가 궁궐로 정해진다.
 *
 * 궁궐은 Lv1(60석)에서 시작해 이 네 번으로 도시 Lv9에 Lv5(260석 = 장수 전원)가 된다. 궁궐이 가득 차면 새 장수가 안 들어오므로
 * (모집 · 전투 보상 · 우편 — `canPullGacha` · `cardCandidates` · `mailSeatCheck`), 궁궐을 안 고른 계정은
 * ① 증축의 보유 장수 조건(Lv7 80 · Lv9 120)에 영원히 못 닿거나 ② 헌제 없이 Lv10에서 궁궐이 가득 차 헌제를 못 얻어 멈췄다.
 * 이 강제로 Lv6에 160석 이상 · Lv8에 210석 이상 · Lv9에 260석이 서서 둘 다 닫힌다.
 */
export const PALACE_FORCED_LEVELS: readonly number[] = [3, 5, 7, 9];

/**
 * **첫 증축(Lv2)의 셋은 정해져 있다** (2026-12-17 기획자) — 농지 · 대장간 · 태학. 그 뒤의 안내(마을 · 첫 도적단 · 대장간 · 태학)가
 * 이 셋이 서 있다는 데 기댄다.
 */
export const FIRST_UPGRADE_PICKS: readonly BuildingId[] = ['academy', 'farm', 'forge'] as BuildingId[];

/** 이번 증축에서 반드시 고르는 건물 — 화면은 처음부터 골라 두고 못 빼게, 서버는 `checkUpgradePicks`로 본다 */
export function forcedUpgradePicks(profile: PlayerProfile): BuildingId[] {
  const to = profile.cityLevel + 1;
  if (upgradePickCount(profile) === 0) return [];
  if (to === 2) return FIRST_UPGRADE_PICKS.filter((id) => buildingLevel(profile, id) < (buildingById.get(id)?.maxLevel ?? 0));
  if (!PALACE_FORCED_LEVELS.includes(to)) return [];
  const palace = buildingById.get('palace' as BuildingId);
  return palace && buildingLevel(profile, palace.id) < palace.maxLevel ? [palace.id] : [];
}

/**
 * 증축 때 고른 건물이 맞는가 — 수가 `upgradePickCount()`와 같고, 서로 다르고, 전부 최대 레벨이 아니다.
 * 첫 증축은 셋이 정해져 있고, 홀수 레벨로 오르는 증축은 궁궐이 들어 있어야 한다(`forcedUpgradePicks`).
 * **왜 안 되는지 글자로 말한다**(화면이 막지만 서버도 같은 함수로 본다).
 */
export function checkUpgradePicks(profile: PlayerProfile, picks: readonly string[]): MetaResult {
  const need = upgradePickCount(profile);
  for (const id of picks) {
    const data = buildingById.get(id as BuildingId);
    if (!data) return { ok: false, reason: `알 수 없는 건물입니다 — ${id}` };
    if (buildingLevel(profile, data.id) >= data.maxLevel) {
      return { ok: false, code: 'city.maxLevel', params: { lv: data.maxLevel }, reason: `${data.name}은 이미 최대 레벨입니다 (Lv${data.maxLevel})` };
    }
  }
  if (new Set(picks).size !== picks.length || picks.length !== need) {
    return { ok: false, code: 'city.picks', params: { n: need }, reason: `서로 다른 건물 ${need}곳을 고르소서` };
  }
  for (const id of forcedUpgradePicks(profile)) {
    if (!picks.includes(id)) return { ok: false, code: 'city.forcedPick', params: { building: id }, reason: `이번 증축은 ${buildingById.get(id)?.name ?? id}을 반드시 고르셔야 합니다` };
  }
  return { ok: true };
}

// ── 건물이 정하는 값들 ─────────────────────────────────────────
//
// **한자리에 모아 둔다** — 「무엇을 올리면 무엇이 늘어나는가」가 흩어지면
// 화면이 엉뚱한 건물을 가리킨다. 왼쪽이 값, 오른쪽이 그것을 정하는 건물이다.

/** 캐릭터 풀 상한 ← **궁궐** */
export const poolCap = (profile: PlayerProfile): number => buildingEffect(profile, 'palace');
/** 군량 상한 ← **병영** + 컬렉션(`grainCap`) */
export const grainCap = (profile: PlayerProfile): number =>
  buildingEffect(profile, 'barracks') + cityBonus(profile, 'grainCap');
/**
 * **농지가 제대로 돌 때** 시간당 군량 ← **농지** (없어도 1) × 컬렉션(`grainRate`, +n%). 컬렉션이 있으면 소수다(10 → 11.5).
 * 컬렉션의 판정 시각은 「지금」이다 — 완성하는 순간 `applyRegisterSlot`이 먼저 정산한다(`cityBonus.ts`).
 *
 * 이것은 **농지의 값**이다(건물 설명 · 「농지를 올리니 시간당 n」) — 실제로 차는 속도는 `grainPerHour(profile, atMs)`가 낸다.
 */
export const farmRate = (profile: PlayerProfile): number =>
  (buildingEffect(profile, 'farm') * (100 + cityBonus(profile, 'grainRate'))) / 100;

/**
 * **일꾼이 쉬는 농지**의 시간당 군량 — 「농지가 없을 때 값」(`absent`, 1) × 컬렉션 (2026-12-20, 수익 모델 결정 9).
 * 개간기가 끝났고 녹봉이 없으면 농지 레벨과 무관하게 이 값이다.
 */
export const idleGrainRate = (profile: PlayerProfile): number =>
  (buildingValue('farm', 0) * (100 + cityBonus(profile, 'grainRate'))) / 100;

/**
 * **시각 `atMs`에 실제로 차는 시간당 군량** (2026-12-20, 수익 모델 결정 9 · 10 — `stipend.ts`).
 *
 * | 때 | 속도 |
 * |---|---|
 * | 개간기(가입 뒤 한 달) · 녹봉이 있는 동안 | 농지 레벨대로(`farmRate`, 2 ~ 10) |
 * | 그 밖 | 1(`idleGrainRate`) |
 *
 * **요율을 정하는 자리는 여기 하나다** — 화면(농지 현황판)과 서버(정산)가 같은 함수를 지난다. 시각을 받는 것은 요율이 바뀌는 때
 * (개간기 끝 · 녹봉 끝)가 있어서다 — `syncGrain`이 그 경계에서 끊어 셈한다.
 */
export const grainPerHour = (profile: PlayerProfile, atMs: number): number =>
  (cityWorks(profile, atMs) ? farmRate(profile) : idleGrainRate(profile));
/** 병원 치료 room 수 ← **병원** (없으면 0) */
export const hospitalRooms = (profile: PlayerProfile): number =>
  buildingEffect(profile, 'hospital');
/**
 * 열린 연구 주제 수 ← **태학** (2026-09-22). 레벨마다 주제 하나라 곧 태학 레벨이다 —
 * 규칙은 `academy.ts`가 레벨로 보고, 이 값은 도시 관리의 현황 줄이 쓴다.
 */
export const researchTopics = (profile: PlayerProfile): number =>
  buildingEffect(profile, 'academy');

/**
 * 군량 1이 차는 데 걸리는 시간(ms). **정수로 반올림한다** — 농지 값(2 · 4 · … · 10)으로는 나누어떨어지지만
 * 컬렉션 요율이 붙으면(2.1) 소수가 되고, 그러면 `grainAt += earned × step`이 소수 시각을 저장한다.
 */
export const grainStepMs = (profile: PlayerProfile, atMs: number): number => Math.round(MS_PER_HOUR / grainPerHour(profile, atMs));

// ── 군량 시간 충전 (GDD §5.6) ──────────────────────────────────

/**
 * 흘러간 시간만큼 군량을 채운다. **순수 함수** — `nowMs`는 부르는 쪽이 넣는다.
 *
 * ```
 * step   = 1시간 / 시간당 생산량      ← 농지가 정한다
 * earned = floor((nowMs − grainAt) / step)
 * grain  = min(상한, grain + earned)  ← 상한은 병영이 정한다
 * grainAt += earned × step            ← 나머지를 보존한다
 * ```
 *
 * **바깥에서 직접 부르지 않는다 — `syncCity()`를 부른다.** 시각을 넣는 자리가
 * 늘어나는 것을 막기 위해서다.
 *
 * ────────────────────────────────────────────────────────────────
 * 네 자리가 조용히 틀리기 쉽다 ★
 * ────────────────────────────────────────────────────────────────
 *
 * 1. **나머지를 버리면 안 된다.** `grainAt = nowMs`로 찍으면 30분마다 접속하는
 *    사람은 **영원히 한 톨도 못 받는다** — 매번 30분이 잘려 나간다. 번 만큼만
 *    앞으로 밀어 남은 30분이 다음 접속으로 이어지게 한다.
 * 2. **상한에 붙어 있어도 `grainAt`은 전진한다.** 안 그러면 시간이 은행처럼
 *    쌓여, 참가비를 내는 순간 그동안의 몇 시간이 한꺼번에 되돌아온다.
 *    상한은 「더 못 쌓는다」는 뜻이지 「나중에 받는다」가 아니다.
 * 3. **시계가 뒤로 가도 줄지 않고, `grainAt`을 `nowMs`로 당기지도 않는다.**
 *    당기면 시계를 앞뒤로 흔들어 군량을 뽑을 수 있다. 앞선 시각은 **진짜 시간이
 *    따라잡을 때까지** 그대로 둔다 — 사람이 손해 보는 방향이라 안전하다.
 * 4. **`grainAt === 0`은 「아직 정산한 적 없다」다.** 되접힌 옛 계정과 새 계정이
 *    그렇다. 0을 그대로 빼면 1970년부터의 시간이 들어와 접속하자마자 상한까지
 *    찬다 — 그래서 **도장만 찍고 아무것도 주지 않는다.**
 */
export function syncGrain(profile: PlayerProfile, nowMs: number): PlayerProfile {
  const now = Math.floor(nowMs);
  if (!Number.isFinite(now) || now <= 0) return profile;

  // 첫 정산 — 시각만 남기고 지나간다 (위 4번)
  if (profile.grainAt <= 0) return { ...profile, grainAt: now };

  /*
   * 5. **요율이 바뀌는 때(개간기 끝 · 녹봉 끝)에서 끊어 셈한다** (2026-12-20). 한 번에 셈하면 끝난 녹봉의 속도로 몇 시간이 더 차거나,
   *    산 녹봉이 지난 시간에 거꾸로 붙는다. 경계를 넘는 그 한 번만 자투리(한 걸음 미만)를 버리고 경계에서 다시 센다.
   *    녹봉이 **시작**하는 때는 경계가 아니다 — 사는 요청이 `mutateProfile()` 안에서 그 순간까지 먼저 정산한 뒤 녹봉을 적는다.
   */
  const cap = grainCap(profile);
  let grain = profile.grain;
  let at = profile.grainAt;
  for (;;) {
    const edge = nextRateEdge(profile, at);
    const end = Math.min(now, edge);
    const step = grainStepMs(profile, at);
    const earned = Math.floor((end - at) / step);
    if (earned > 0) {   // 아직 한 톨도 안 됐거나, 시계가 뒤로 갔으면 0 (위 3번)
      grain = Math.min(cap, grain + earned);
      at += earned * step;
    }
    if (edge > now) break;
    at = edge;
  }
  if (at === profile.grainAt && grain === profile.grain) return profile;
  return { ...profile, grain, grainAt: at };
}

// ── 부상과 치료 (GDD §5.7, 2026-09-04 신설 · 2026-12-14 기획자 개편) ────────────
//
// **부상은 시간이 지나도 낫지 않는다** — 낫는 길은 셋이다(2026-12-14 기획자):
//  1. 병원 입원 — 치료 1분(`HEAL_MS`), 그 뒤 방은 5분 쉰다
//  2. 장터 도시 물자 「요양」 — 금화로 그 자리에서(`applyCure`)
//  3. **그 장수를 빼고 한 판을 치른다** — 판이 끝나면 안 나간 부상 장수가 전부 낫는다(`recoverBenched`)
// 그래서 화면이 떠 있는 동안 저절로 바뀌는 것은 「병원 치료 1분이 끝났다」뿐이다.
// 깎는 양은 원인 묶음의 표(`@samchess/rules`의 `woundPenalty` — Overkill 무 · 지 · 통 −10, 일기토 무 −20, 설전 지 −20)./** 병원 치료에 걸리는 시간. **0이 아니다** — 즉시 완치면 치료가 화면에서 사라진다 */
export const HEAL_MS = CITY_RULES.healMin * MS_PER_MIN;
/** room 하나의 재사용 주기 — 치료 + 쿨타임 */
export const ROOM_CYCLE_MS = (CITY_RULES.healMin + CITY_RULES.roomCooldownMin) * MS_PER_MIN;

/** 이 장수의 부상이 무 · 지 · 통에서 깎는 양 — 다치지 않았으면 0 · 0 · 0 */
export const injuryPenaltyOf = (inst: OfficerInstance): StatPenalty => woundPenalty(inst.wounds);

/**
 * 부상 능력치를 화면이 쓰는 값으로. **하한 1** — 엔진(`injuredValue`)과 같은 식이다.
 * 헌제(1/1/1)는 애초에 부상하지 않는다.
 */
export const injuredStat = (base: number, penalty: number): number => (penalty > 0 ? Math.max(1, base - penalty) : base);

/**
 * 이 장수가 낫는 시각 — **병원에서 치료 중일 때만** 있다. 아니면 `null`(부상은 저절로 낫지 않는다, 2026-12-14).
 * 치료 시작 시각을 저장하고 끝은 매번 다시 잰다 — `grainAt`과 같은 결이다.
 */
export function injuryHealsAt(inst: OfficerInstance): number | null {
  if (!hasWounds(inst.wounds) || inst.healingAt === undefined) return null;
  return inst.healingAt + healMsOf(inst);
}

/** 이 장수의 치료 시간 — 시작할 때 굳힌 컬렉션 감소율(`healCut`)을 `HEAL_MS`에 건다 */
export const healMsOf = (inst: OfficerInstance): number => shortenMs(HEAL_MS, inst.healCut ?? 0);

/** 지금 치료를 시작하면 걸릴 시간 — 병원 화면의 「치료 1분」이 읽는다 */
export const healMsFor = (profile: PlayerProfile, nowMs: number): number =>
  shortenMs(HEAL_MS, cityBonus(profile, 'heal', nowMs));

/** room 하나의 재사용 주기 = 그 장수의 치료 시간 + 쿨타임 5분(쿨타임은 컬렉션이 안 줄인다) */
const roomCycleOf = (inst: OfficerInstance): number => healMsOf(inst) + ROOM_CYCLE_MS - HEAL_MS;

/** 지금 부상인가. **병원 치료가 끝났으면 필드가 남아 있어도 아니다** (정리는 sync가 늦게 한다) */
export function isInjured(inst: OfficerInstance, nowMs: number): boolean {
  if (!hasWounds(inst.wounds)) return false;
  const at = injuryHealsAt(inst);
  return at === null || nowMs < at;
}

/** 부상 자국(시각 · 원인 · 치료)을 떼어 낸 장수 — 낫게 하는 자리(병원 정리 · 요양 · 판 뒤 회복)가 이것 하나를 지난다 */
export function healedInstance(inst: OfficerInstance): OfficerInstance {
  const { injuredAt: _a, wounds: _w, healingAt: _b, healCut: _c, ...rest } = inst;
  return rest;
}

/**
 * **한 판을 치르면 그 판에 안 나간 부상 장수가 전부 낫는다** (2026-12-14 기획자 — 셋째 길).
 *
 * 부르는 자리는 성립한 판의 정산 둘이다 — `applyBattleResult`(AI 대전 · 공성전 · 선전포고)와 `settleRaid`(도적떼).
 * 튜토리얼 · 성립하지 않은 판(양쪽 이탈 등)은 정산이 안 불리므로 안 센다. `participants`는 내 쪽으로 나간 장수 전부다 —
 * 그 판에 다친 채 나간 장수는 그대로 남는다. 병원에서 치료 중이던 장수도 판에 안 나갔으면 낫는다(방은 제 시각까지 쉰다).
 */
export function recoverBenched(profile: PlayerProfile, participants: readonly OfficerId[], nowMs: number): PlayerProfile {
  const playing = new Set(participants);
  let roster: PlayerProfile['roster'] | null = null;
  for (const [id, inst] of Object.entries(profile.roster)) {
    if (playing.has(id as OfficerId) || !isInjured(inst, nowMs)) continue;
    roster ??= { ...profile.roster };
    roster[id as OfficerId] = healedInstance(inst);
  }
  return roster ? { ...profile, roster } : profile;
}

/** 치료 중인가 — 부상이면서 room에 들어가 있다 */
export const isHealing = (inst: OfficerInstance, nowMs: number): boolean =>
  inst.healingAt !== undefined && isInjured(inst, nowMs);

/**
 * **병원에 입원한 장수가 있는 부대는 출정하지 못한다** (2026-12-14 기획자) — 입원실에 누운 장수가 전쟁에 나가는 꼴이 되므로.
 * 막는 것은 치료 중(`isHealing`)인 동안뿐이고(치료는 1분), 그 장수를 부대에서 빼고 다른 장수로 채우든 기다리든 사람이 고른다.
 * 거절 코드 `sortie.healing` · 이름은 `officer`로(화면이 그 언어 이름으로 끼운다). 부르는 자리 — 출정하는 판을 여는 서버 두 곳
 * (`startAiBattle` · 선전포고 `declareGate`)과 병영 [출진하기].
 */
export function healingBlocksSortie(profile: PlayerProfile, officers: readonly string[], nowMs: number): MetaResult {
  const officer = officers.find((id) => {
    const inst = profile.roster[id as OfficerId];
    return !!inst && isHealing(inst, nowMs);
  });
  return officer === undefined ? { ok: true }
    : { ok: false, reason: '아직 병원에서 치료 중인 장수가 있습니다', code: 'sortie.healing', params: { officer } };
}

/**
 * 지금 비어 있는 room 수.
 *
 * ★ **room에 번호를 붙이지 않는다.** 필요한 사실은 「몇 개가 바쁜가」뿐이라
 * `hospitalBusy`는 **해제 시각의 목록**일 뿐이고, 지난 값은 `syncCity()`가
 * 지우므로 살아 있는 길이가 곧 바쁜 수다. room을 식별하면 쓰지 않는 정체성이
 * 저장 형식에 영원히 남는다.
 */
export function freeRooms(profile: PlayerProfile, nowMs: number): number {
  const busy = (profile.hospitalBusy ?? []).filter((t) => t > nowMs).length;
  return Math.max(0, hospitalRooms(profile) - busy);
}

/** 다음 room이 비는 시각. 전부 비어 있으면 `null` */
export function nextRoomFreeAt(profile: PlayerProfile, nowMs: number): number | null {
  if (freeRooms(profile, nowMs) > 0) return null;
  const busy = (profile.hospitalBusy ?? []).filter((t) => t > nowMs).sort((a, b) => a - b);
  return busy[0] ?? null;
}

/**
 * 병원 현황판의 치료실 한 줄 — **화면이 그릴 때만 있는 값이다** (2026-09-18).
 *
 * - `healing` — 치료 1분 동안. 누가 들어가 있는지 안다(`healingAt`이 이 방의 해제 시각과 짝이다)
 * - `cooldown` — 치료가 끝나고 쿨타임 5분. **누가 쓰고 나갔는지는 모른다** — 나은 장수의
 *   `healingAt`은 `syncCity()`가 지우고, 다시 다쳐도 `applyInjuries()`가 지운다
 * - `empty` — 비었다
 */
export type HospitalWard =
  | { state: 'healing'; officer: OfficerId; healedAt: number; freeAt: number }
  | { state: 'cooldown'; freeAt: number }
  | { state: 'empty' };

/**
 * 치료실 줄들 — 병원 레벨만큼. **바쁜 방이 먼저(먼저 비는 방이 위), 빈 방이 뒤다.**
 *
 * ★ **번호는 그릴 때 매긴다** — 저장 형식에는 room의 정체성이 없다(위 `freeRooms()`).
 * 그래서 「치료실 1」이 비면 「치료실 2」에 있던 줄이 한 칸 올라온다. 번호를 붙박으려면
 * `hospitalBusy`에 자리를 적어야 하는데, 그 값은 이 한 화면 말고 아무도 안 쓴다
 * (2026-09-18 기획자 확인 — 번호가 바뀌는 쪽을 받아들였다).
 *
 * 환자는 `healingAt + ROOM_CYCLE_MS === 해제 시각`으로 방과 짝짓는다. `applyHeal()`이 두 값을
 * **같은 `nowMs`에서** 적으므로 정확히 같다. 같은 순간 둘을 넣었어도 짝은 하나씩 소비한다.
 */
export function hospitalWards(profile: PlayerProfile, nowMs: number): HospitalWard[] {
  const busy = (profile.hospitalBusy ?? []).filter((t) => t > nowMs).sort((a, b) => a - b);
  const patients = new Map<number, OfficerId[]>();
  for (const [id, inst] of Object.entries(profile.roster)) {
    if (!isHealing(inst, nowMs)) continue;
    const freeAt = inst.healingAt! + roomCycleOf(inst);
    const list = patients.get(freeAt);
    if (list) list.push(id as OfficerId); else patients.set(freeAt, [id as OfficerId]);
  }
  const rows: HospitalWard[] = busy.map((freeAt) => {
    const officer = patients.get(freeAt)?.shift();
    return officer
      ? { state: 'healing', officer, healedAt: injuryHealsAt(profile.roster[officer]!)!, freeAt }
      : { state: 'cooldown', freeAt };
  });
  while (rows.length < hospitalRooms(profile)) rows.push({ state: 'empty' });
  return rows;
}

/** 치료할 수 있는가. **왜 안 되는지 글자로 말한다** */
export function canHeal(profile: PlayerProfile, officer: OfficerId, nowMs: number): MetaResult {
  if (hospitalRooms(profile) <= 0) return { ok: false, reason: '병원이 없습니다 — 먼저 지으셔야 합니다', code: 'heal.noHospital' };
  const inst = profile.roster[officer];
  if (!inst) return { ok: false, reason: '없는 장수입니다' };
  if (!isInjured(inst, nowMs)) return { ok: false, reason: '다친 장수가 아닙니다', code: 'heal.notInjured' };
  if (isHealing(inst, nowMs)) return { ok: false, reason: '이미 치료 중입니다', code: 'heal.healing' };
  if (!cityWorks(profile, nowMs)) return { ok: false, reason: '녹봉이 없어 병원이 쉬고 있습니다', code: 'heal.asleep' };
  if (freeRooms(profile, nowMs) <= 0) return { ok: false, reason: '빈 치료실이 없습니다', code: 'heal.noRoom' };
  return { ok: true };
}

/**
 * 치료를 시작한다 — room 하나를 잡고 `HEAL_MS` 뒤에 낫는다.
 *
 * **「즉시 완치」가 아니다.** 처음 안은 즉시였는데, 그러면 병원 Lv3에서 3v3
 * 전멸이 **0분**이 되어 「치료하러 간다」가 화면에서 사라진다. 1분을 두면
 * Lv3의 3v3과 Lv5의 5v5가 정확히 1분이 된다 (GDD §5.7의 표).
 */
export function applyHeal(profile: PlayerProfile, officer: OfficerId, nowMs: number): PlayerProfile {
  const check = canHeal(profile, officer, nowMs);
  if (!check.ok) rejectWith(check);
  const inst = profile.roster[officer]!;
  // 컬렉션 감소율은 **지금** 굳힌다 — 치료 중에 완성한 컬렉션이 끝 시각을 바꾸지 않게 (`cityBonus.ts`)
  const cut = cityBonus(profile, 'heal', nowMs);
  const { healCut: _old, ...rest } = inst;
  const healing: OfficerInstance = { ...rest, healingAt: nowMs, ...(cut > 0 ? { healCut: cut } : {}) };
  return {
    ...profile,
    roster: { ...profile.roster, [officer]: healing },
    hospitalBusy: [...(profile.hospitalBusy ?? []).filter((t) => t > nowMs), nowMs + roomCycleOf(healing)],
  };
}

/**
 * **요양** — 장터 [도시 물자]에서 금화 1을 내면 의원이 장수의 집으로 찾아가 **그 자리에서** 낫는다 (2026-12-14 기획자).
 * 사는 순간 쓴다(보관하지 않는다). 병원이 없어도 된다 — 병원이 없는 계정이 부상을 푸는 길 둘 중 하나다(다른 하나는 「한 판 쉬기」,
 * `recoverBenched`). 이미 병원에서 치료 중이면 막는다 — 곧 나을 장수에게 금화를 쓰게 두지 않는다.
 */
export const CURE_GOLD = 1;

export function canCure(profile: PlayerProfile, officer: OfficerId, nowMs: number): MetaResult {
  const inst = profile.roster[officer];
  if (!inst) return { ok: false, reason: '없는 장수입니다' };
  if (!isInjured(inst, nowMs)) return { ok: false, reason: '다친 장수가 아닙니다', code: 'heal.notInjured' };
  if (isHealing(inst, nowMs)) return { ok: false, reason: '이미 치료 중입니다', code: 'heal.healing' };
  if (profile.gold < CURE_GOLD) {
    return { ok: false, reason: `금화가 부족합니다 — ${profile.gold}/${CURE_GOLD}`, code: 'market.notEnoughGold', params: { have: profile.gold, need: CURE_GOLD } };
  }
  return { ok: true };
}

/** 요양을 사서 바로 쓴다 — 금화(서버 소유)를 내므로 **부르는 자리는 서버다**(`POST /market/cure`) */
export function applyCure(profile: PlayerProfile, officer: OfficerId, nowMs: number): PlayerProfile {
  const check = canCure(profile, officer, nowMs);
  if (!check.ok) rejectWith(check);
  return {
    ...profile,
    gold: profile.gold - CURE_GOLD,
    roster: { ...profile.roster, [officer]: healedInstance(profile.roster[officer]!) },
  };
}

/** 요양을 받을 장수가 있는가 — 다쳤고 병원에서 치료 중이 아닌 장수 */
export const curableOfficers = (profile: PlayerProfile, nowMs: number): OfficerId[] =>
  (Object.keys(profile.roster) as OfficerId[]).filter((id) => {
    const inst = profile.roster[id]!;
    return isInjured(inst, nowMs) && !isHealing(inst, nowMs);
  });

/**
 * 판에서 다친 장수들에게 부상을 매긴다 — 원인(`InjuryHit.wounds`)은 판의 끝(`countInjuries`)이 낸다.
 *
 * **헌제는 건너뛴다** — 능력치가 1/1/1이라 깎을 것이 없다 (GDD §5.7).
 * **이미 다쳐 있으면 원인을 합친다** — 깎는 양은 능력마다 큰 값이라 끝없이 쌓이지 않는다(`woundPenalty`).
 * 치료 중이었다면 그 치료는 무효가 된다(`healingAt`을 지운다) — 다시 다쳤으니 room을 다시 잡아야 한다.
 */
export function applyInjuries(
  profile: PlayerProfile, hits: readonly InjuryHit[], nowMs: number,
): PlayerProfile {
  const roster = { ...profile.roster };
  let changed = false;
  for (const { officer: id, wounds } of hits) {
    const inst = roster[id];
    if (!inst || officerById.get(id)?.grade === 'E' || !hasWounds(wounds)) continue;
    const before = isInjured(inst, nowMs) ? inst.wounds : undefined;
    const { healingAt: _drop, healCut: _cut, ...rest } = inst;
    roster[id] = { ...rest, injuredAt: nowMs, wounds: mergeWounds(before, wounds)! };
    changed = true;
  }
  return changed ? { ...profile, roster } : profile;
}

// ── 정산 ★ 시각을 넣는 자리는 여기 하나다 ───────────────────────

/**
 * 흘러간 시간을 계정에 반영한다 — **화면이 부르는 것은 이것 하나다.**
 *
 * 군량 충전 · 나은 부상 정리 · 지난 room 정리 셋을 함께 한다. 셋을 따로 두면
 * 화면이 셋 다 부르기를 기대하게 되고, 하나를 잊으면 조용히 낡은 값이 남는다 —
 * 「군량을 읽는 화면이 넷이라 도시 화면에서만 채우면 나머지가 낡은 값을 본다」와
 * 같은 사고를 부상에서 반복하지 않기 위해서다.
 *
 * **바뀐 것이 없으면 같은 객체를 돌려준다.** 부르는 쪽이 `next !== profile`로
 * 저장 여부를 정한다 — 분마다 부르는데 매번 새 객체를 주면 아무 일도 없는
 * 계정을 분마다 서버에 쓴다.
 */
export function syncCity(profile: PlayerProfile, nowMs: number): PlayerProfile {
  const now = Math.floor(nowMs);
  if (!Number.isFinite(now) || now <= 0) return profile;
  let next = syncGrain(profile, now);
  // 가입 시각 · 매월 채움 · 녹봉 매일 금화 — 군량을 지금까지 정산한 **뒤에**(채움이 그 값 위에 선다, `stipend.ts`)
  next = syncStipend(next, now);

  // 나은 장수의 부상 자국을 지운다. **판정(`isInjured`)은 이미 나은 것으로 보므로
  // 이 정리가 늦어도 규칙은 옳다** — 저장을 덜 하기 위한 청소일 뿐이다.
  let roster: PlayerProfile['roster'] | null = null;
  for (const [id, inst] of Object.entries(next.roster)) {
    const marked = inst.injuredAt !== undefined || inst.wounds !== undefined || inst.healingAt !== undefined;
    if (!marked || isInjured(inst, now)) continue;
    roster ??= { ...next.roster };
    roster[id as OfficerId] = healedInstance(inst);
  }
  if (roster) next = { ...next, roster };

  const busy = (next.hospitalBusy ?? []).filter((t) => t > now);
  if (busy.length !== (next.hospitalBusy ?? []).length) next = { ...next, hospitalBusy: busy };

  // 끝난 대장간 · 태학 연구를 거둔다 — 군량·부상·병원과 같은 자리. 여기 말고는 아무도 이 두 함수를 안 부른다
  next = collectForgeResearch(next, now);
  next = collectResearch(next, now);

  return next;
}

// ── 도시 증축 (GDD §5.1) ───────────────────────────────────────

/**
 * 다음 레벨에 드는 건축 자재. 최대 레벨이면 `null`.
 *
 * **표를 옮겨 적지 않는다** — `city.json`의 `materialsToUpgrade`가 단일 출처이고
 * 그것은 엑셀에서 나온다. GDD §5의 표가 한동안 엑셀과 달랐던 자리다
 * (`30/40/50…` vs 실제 `10/15/20…`). 코드가 데이터를 읽고 있어 동작은 멀쩡했다.
 */
export function upgradeCost(level: number): number | null {
  const next = CITY_LEVELS.find((c) => c.level === level + 1);
  return next?.materialsToUpgrade ?? null;
}

/**
 * 다음 레벨로 가는 데 필요한 **보유 장수** — 지금 몇이고 몇이 필요한가 (2026-09-14).
 * 조건이 없는 레벨(Lv1→2 이전의 시작·황궁)이면 `null`이다. 화면이 표를 펴지 않게 규칙이 낸다.
 */
export function upgradeOfficerNeeds(profile: PlayerProfile):
  { total: { have: number; need: number }; top: { have: number; need: number } } | null {
  const next = CITY_LEVELS.find((c) => c.level === profile.cityLevel + 1);
  if (!next || next.officersToUpgrade === null) return null;
  const owned = ownedOfficers(profile);
  const top = owned.filter((id) => {
    const grade = officerById.get(id)?.grade;
    return grade === 'S' || grade === 'A';
  }).length;
  return {
    total: { have: owned.length, need: next.officersToUpgrade },
    top: { have: top, need: next.topOfficersToUpgrade ?? 0 },
  };
}

/**
 * `canUpgradeCity()` · `checkUpgradePicks()`가 붙이는 이유 코드 전부 — 화면은 `reason.{code}`로 번역한다.
 * 클라이언트 회귀가 이 목록으로 **열 언어 전부에 문구가 있는지** 본다(빠지면 한국어 원문이 샌다)
 */
export const CITY_UPGRADE_REASONS = [
  'city.capNoEmperor', 'city.maxLevel', 'city.picks', 'city.forcedPick', 'city.officers', 'city.topOfficers', 'city.wins', 'city.materials',
] as const;

/**
 * 증축 조건 한 칸 — 도시 관리 판때기의 「증축 조건」 줄이 이것을 아이콘으로 그린다 (2026-11-12).
 *
 * | kind | have / need | 언제 싣는가 |
 * |---|---|---|
 * | `emperor` | 0 / 1 | 황제가 없어 상한에 막혔을 때 |
 * | `officers` | 보유 장수 / 필요 | 그 레벨에 요구가 있을 때 |
 * | `topOfficers` | S·A급 / 필요 | 요구가 1 이상일 때 |
 * | `materials` | 자재 / 필요 | 언제나 |
 */
export interface UpgradeCheck {
  kind: 'emperor' | 'officers' | 'topOfficers' | 'wins' | 'materials';
  have: number;
  need: number;
  ok: boolean;
}

/**
 * 다음 레벨로 가는 조건 전부 — **`canUpgradeCity()`가 이것을 읽는다.** 화면의 조건 줄과 단추의
 * 잠금이 같은 표에서 나와야, 「조건은 다 초록인데 단추가 잠겼다」가 생기지 않는다.
 * 더 올릴 곳이 없으면(진짜 최대) `null`.
 */
export function upgradeChecklist(profile: PlayerProfile): { from: number; to: number; checks: UpgradeCheck[] } | null {
  const cost = upgradeCost(profile.cityLevel);
  if (cost === null) return null;
  const checks: UpgradeCheck[] = [];
  if (profile.cityLevel >= maxCityLevel(profile)) checks.push({ kind: 'emperor', have: 0, need: 1, ok: false });
  const needs = upgradeOfficerNeeds(profile);
  if (needs && needs.total.need > 0) {
    checks.push({ kind: 'officers', ...needs.total, ok: needs.total.have >= needs.total.need });
  }
  if (needs && needs.top.need > 0) {
    checks.push({ kind: 'topOfficers', ...needs.top, ok: needs.top.have >= needs.top.need });
  }
  // 누적 승리 (2026-11-14 기획자) — 첫 증축에 1승: 농지(도적떼)를 짓기 전에 적어도 한 번은 싸워 본다
  const wins = CITY_LEVELS.find((c) => c.level === profile.cityLevel + 1)?.winsToUpgrade ?? null;
  if (wins !== null && wins > 0) {
    const have = battleWinsOf(profile);
    checks.push({ kind: 'wins', have, need: wins, ok: have >= wins });
  }
  checks.push({ kind: 'materials', have: profile.materials, need: cost, ok: profile.materials >= cost });
  return { from: profile.cityLevel, to: profile.cityLevel + 1, checks };
}

/**
 * 증축할 수 있는가. **왜 안 되는지 글자로 말한다** — 잠긴 단추만 두면 「고장인가」가 남는다.
 *
 * 조건 (2026-09-14 · 2026-11-23에 「건설 기회를 다 썼는가」가 빠졌다): **보유 장수 총원 · 그중 S·A급 · 누적 승리 · 건축 자재.**
 * 자재를 **맨 뒤에** 본다 — 화면은 자재가 모자란 이유를 따로 적으므로(「건축 자재」
 * 줄), 나머지 이유가 자재에 가려지지 않아야 한다. 조건 자체는 `upgradeChecklist()`가 내고
 * 여기는 **처음 걸린 것**을 문장으로 바꿀 뿐이다(표의 차례가 곧 이유의 차례다).
 */
export function canUpgradeCity(profile: PlayerProfile): MetaResult {
  const list = upgradeChecklist(profile);
  const miss = list?.checks.find((c) => !c.ok);
  if (list && !miss) return { ok: true };
  if (!miss) {
    // 옛 판정과 같게 — 황궁에 닿은 뒤 헌제를 잃은 계정도 「황제가 없어 막혔다」로 말한다
    if (profile.cityLevel >= maxCityLevel(profile) && maxCityLevel(profile) < MAX_CITY_LEVEL) {
      return capNoEmperor();
    }
    const lv = Math.max(profile.cityLevel, MAX_CITY_LEVEL);
    return { ok: false, code: 'city.maxLevel', params: { lv }, reason: `이미 최대 레벨입니다 (Lv${lv})` };
  }
  const { have, need } = miss;
  switch (miss.kind) {
    case 'emperor':
      return capNoEmperor();
    case 'officers':
      return { ok: false, code: 'city.officers', params: { have, need }, reason: `보유 장수가 모자랍니다 — ${have}/${need}명` };
    case 'topOfficers':
      return { ok: false, code: 'city.topOfficers', params: { have, need }, reason: `S·A급 장수가 모자랍니다 — ${have}/${need}명` };
    case 'wins':
      return { ok: false, code: 'city.wins', params: { have, need }, reason: `전투 승리가 모자랍니다 — ${have}/${need}` };
    case 'materials':
      return { ok: false, code: 'city.materials', params: { have, need }, reason: `건축 자재가 모자랍니다 — ${have}/${need}` };
  }

  // 헌제가 없어서 막힌 것과 진짜 끝인 것을 **가려서 말한다** — 「이미 최대」라고만
  // 하면 황궁이 레벨을 하나 더 연다는 사실이 화면 어디에도 안 남는다
  function capNoEmperor(): MetaResult {
    const cap = maxCityLevel(profile);
    return {
      ok: false, code: 'city.capNoEmperor', params: { cap, max: MAX_CITY_LEVEL },
      reason: `Lv${cap}이 상한입니다 — Lv${MAX_CITY_LEVEL}은 황제를 옹립하셔야 오르실 수 있습니다`,
    };
  }
}

/**
 * 도시를 한 단계 올린다 — 재료를 내고 `cityLevel += 1`, **고른 건물이 같은 수에 한 단계씩 오른다** (2026-11-23 기획자).
 *
 * 장수 레벨업이 능력치 · 책략을 고른 채로 오르듯, 증축도 지을 건물을 고른 채로 오른다 — 옛 「증축 → 건설 기회 → [건물 관리]에서
 * 짓기」 두 단계가 하나가 됐다. 고를 수는 `upgradePickCount()`, 맞는지는 `checkUpgradePicks()`가 본다.
 * **황궁으로 오르는 증축은 고르지 않는다** — 모든 건물이 최대 레벨이 된다.
 *
 * **`nowMs`를 받아 먼저 정산한다 ★** 병영(최대 군량)과 농지(시간당 생산량)가 **생산 요율이 바뀌는 자리**다 — 정산하지 않고
 * 올리면 그 전에 흘러간 시간이 새 요율로 계산된다. **궁궐이 오르면 보관함의 장수가 새 자리로 들어온다**(GDD §5.9).
 */
export function applyCityUpgrade(profile: PlayerProfile, nowMs: number, picks: readonly BuildingId[]): PlayerProfile {
  const check = canUpgradeCity(profile);
  if (!check.ok) rejectWith(check);
  const pick = checkUpgradePicks(profile, picks);
  if (!pick.ok) rejectWith(pick);
  const cost = upgradeCost(profile.cityLevel)!;
  const synced = syncCity(profile, nowMs);
  const to = synced.cityLevel + 1;
  const buildings = { ...synced.buildings };
  if (to >= MAX_CITY_LEVEL) {
    for (const b of BUILDINGS) buildings[b.id] = b.maxLevel;
  } else {
    for (const id of picks) buildings[id] = buildingLevel(synced, id) + 1;
  }
  // 「증축할 채비가 끝났다」(`city.ready`)는 **증축마다** 다시 말한다 (2026-11-14 기획자 — 10-23의 「처음 한 번」을 뒤집음).
  // 들은 기록에서 지워 두면 다음 레벨의 조건이 찼을 때 메인이 다시 낸다(`pendingMainGuide`). 안내 id를 레벨마다 늘리지 않는다
  // 진급 레벨로 오르는 증축마다 「메인에서 진급을 축하드린다」(`city.promoted`)도 다시 (2026-12-18). 첫 증축을 마치면 궁궐 · 도시 관리의
  // 「[도시 관리]를 · [증축]을 누르소서」를 한 번 더 듣게 지운다 — 둘째 증축도 그 길로 이끈다(시나리오 10, 기획자)
  // 진급이 아닌 증축을 마친 자리의 한 마디(`city.grew` — 커진 곳 · 장수 레벨 상한)도 증축마다 (시나리오 11)
  const again = new Set(['city.ready', 'city.promoted', 'city.grew', ...(to === 2 ? ['palace.upgrade', 'city.upgrade'] : [])]);
  // 진급 증축(Lv3 · 5 · 7 · 9 · 황궁 11)이면 그 둘러보기의 한 마디들(`grown.*`)을 다시 듣게 지운다 — 레벨마다 새 둘러보기다(`cityGrown.ts`).
  // 커진 건물은 **증축마다** 적는다 — 진급이 아닌 증축은 도시 관리가 「이번에 커진 곳」을 말한다(`upgradeGrown`)
  const promoted = PALACE_FORCED_LEVELS.includes(to) || to === MAX_CITY_LEVEL;
  const seen = synced.guide?.seen.filter((id) => !again.has(id) && !(promoted && id.startsWith('grown.')));
  const { grownTour: _old, ...rest } = synced;
  const grownIds = BUILDINGS.map((b) => b.id).filter((id) => buildings[id] > buildingLevel(synced, id));
  // 증축도 출정록 점수다 (2026-12-26)
  return scorePassUpgrade({
    ...rest,
    cityLevel: to,
    materials: synced.materials - cost,
    buildings,
    // 들은 목록만 갈고 나머지(`sTold` — S급 소식을 전한 장수)는 그대로 — 버리면 증축할 때마다 옛 S급이 「새로 거느린」 장수로 다시 나온다
    ...(seen ? { guide: { ...synced.guide, seen } } : {}),
    grownTour: { level: to, ids: grownIds },
  }, nowMs);
}

// ── 건축 자재 구매 (장터 「거래」, 2026-09-04) ──────────────────
//
// 자재가 들어오는 길은 지금까지 **전투 승리 하나**뿐이라(`rewards.ts`의
// `MATERIAL_REWARD`), 증축을 시험하려면 판을 수십 번 이겨야 했다. 금화로 사는
// 길을 여는데, **값은 새로 정하지 않는다** — `economy.json`에 이미
// `materialsPerGold`가 있다(2026-08-21 가격 정책 초안이 넣어 둔 값이다).

/**
 * 금화 한 냥이 사는 자재. 단일 출처는 `economy.json` ← 엑셀.
 *
 * 「기획 수치의 정본은 엑셀이다」 — 이 값을 화면이나 서버에 다시 적지 않는다.
 */
export const MATERIALS_PER_GOLD: number = ECONOMY.materialsPerGold;

/**
 * 한 번에 사는 묶음. **숫자를 새로 정하지 않았다** — 첫 증축(Lv1 → Lv2)에 드는
 * 자재와 같은 양이다(`upgradeCost(1)`). 낱개로 팔면 Lv8 증축(50)에 쉰 번을
 * 눌러야 하고, 임의의 「10개들이」를 새로 적으면 증축 표가 바뀔 때 한쪽만 낡는다.
 */
export const MATERIAL_PACK: number = upgradeCost(1) ?? 1;

/** 묶음 하나의 값(금화). 자재당 값이 바뀌면 여기가 따라온다 */
export const materialPackCost = (): number => Math.ceil(MATERIAL_PACK / MATERIALS_PER_GOLD);

/** 살 수 있는가. **왜 안 되는지 글자로 말한다** — `canPullGacha`와 같은 결 */
export function canBuyMaterials(profile: PlayerProfile): MetaResult {
  const gold = materialPackCost();
  // 코드를 단다 — 없으면 화면이 한국어 원문을 그대로 띄운다(2026-11-13, 몽골어 · 중국어 화면에서 「금화가 부족하다」가 한국어로 떴다).
  // 군량(`canBuyGrain`)과 같은 코드라 문구도 같다
  if (profile.gold < gold) {
    return {
      ok: false, code: 'market.notEnoughGold',
      reason: `금화가 부족합니다 — ${profile.gold}/${gold}`,
      params: { have: profile.gold, need: gold },
    };
  }
  return { ok: true };
}

/**
 * 금화를 내고 자재를 산다.
 *
 * **`materials`는 서버 소유 필드다**(`authority.ts`) — 화면이 로컬로 계산해
 * `PUT`으로 올리면 조용히 삼켜진다. 그래서 이 순수 함수를 부르는 정본은
 * `server-api`의 `POST /market/materials`이고, 화면은 서버에 못 닿을 때만
 * 같은 함수를 로컬로 돌린다(`client/src/meta/city.ts` 머리말).
 *
 * `nowMs`를 받아 먼저 정산하는 것은 `applyCityUpgrade`와 같은 이유다 — 산 직후
 * 화면이 낡은 군량을 보여 주지 않는다.
 */
export function applyBuyMaterials(profile: PlayerProfile, nowMs: number): PlayerProfile {
  const check = canBuyMaterials(profile);
  if (!check.ok) rejectWith(check);
  const synced = syncCity(profile, nowMs);
  return {
    ...synced,
    gold: synced.gold - materialPackCost(),
    materials: synced.materials + MATERIAL_PACK,
  };
}

// ── 군량 구매 (2026-09-23, GDD §6.2 「군량 1냥 → 20」) ────────────

/** 금화 하나가 사는 군량 — 값의 정본은 엑셀(`economy.json`) */
export const GRAIN_PER_GOLD: number = ECONOMY.grainPerGold;

/**
 * 한 번에 사는 묶음 = **금화 하나치**다. 자재처럼 「증축 한 번치」 같은 기준이
 * 없어 가격표의 단위를 그대로 쓴다 — 숫자를 새로 정하지 않는다.
 */
export const GRAIN_PACK: number = GRAIN_PER_GOLD;
/** 묶음 하나의 값(금화). 자재의 `materialPackCost()`와 같은 자리 */
export const grainPackCost = (): number => Math.ceil(GRAIN_PACK / GRAIN_PER_GOLD);
/**
 * 군량을 살 수 있는 최소 빈자리 (2026-09-25 기획자 지정). 묶음(20)보다 작아 조금 넘치는 것을
 * 허용한다 — 상한 − 현재 ≥ 16이면 판다. 엑셀에 칸이 생기면 `economy.json`으로 옮긴다.
 */
export const GRAIN_BUY_MIN_ROOM = 16;

/**
 * 살 수 있는가 — 금화와 **창고의 빈자리가 `GRAIN_BUY_MIN_ROOM` 이상인지** 둘을 본다.
 *
 * ★ **빈자리가 16보다 적으면 거부하고, 넘치는 분은 상한에서 잘린다** (2026-09-25 기획자 지정 —
 * 2026-09-23의 「가득 찼을 때만 막는다」를 뒤집음). 16~19칸 비었을 때 사면 최대 4가 잘린다 —
 * 그만큼은 받아들인 손해다. 병영 Lv1(상한 20)이면 군량이 4 이하일 때 산다.
 */
export function canBuyGrain(profile: PlayerProfile, nowMs: number): MetaResult {
  const gold = grainPackCost();
  const synced = syncGrain(profile, nowMs);
  if (grainCap(synced) - synced.grain < GRAIN_BUY_MIN_ROOM) {
    return {
      ok: false, code: 'market.grainFull',
      reason: `군량 창고에 자리가 모자랍니다 — ${synced.grain}/${grainCap(synced)}`,
      params: { have: synced.grain, max: grainCap(synced) },
    };
  }
  if (synced.gold < gold) {
    return {
      ok: false, code: 'market.notEnoughGold',
      reason: `금화가 부족합니다 — ${synced.gold}/${gold}`,
      params: { have: synced.gold, need: gold },
    };
  }
  return { ok: true };
}

/**
 * 금화를 내고 군량을 산다. **`grain`은 서버 소유 필드다** — `applyBuyMaterials`와
 * 같은 결이고, 부르는 정본은 `server-api`의 `POST /market/grain`이다.
 *
 * ★ **먼저 정산한다**(`syncGrain`) — 요율이 걸린 값을 건드리기 전에 시간 몫을
 * 밀어 넣지 않으면 자투리가 사라진다(증축이 `applyCityUpgrade`에서 그러듯이).
 */
export function applyBuyGrain(profile: PlayerProfile, nowMs: number): PlayerProfile {
  const check = canBuyGrain(profile, nowMs);
  if (!check.ok) rejectWith(check);
  const synced = syncGrain(profile, nowMs);
  return {
    ...synced,
    gold: synced.gold - grainPackCost(),
    // 상한에서 자른다 — 넘치는 분은 버려진다(위 ★)
    grain: Math.min(grainCap(synced), synced.grain + GRAIN_PACK),
  };
}

/** 도시 관리 화면의 건물 한 줄 — 화면이 조립하지 않게 규칙이 낸다 */
export interface BuildingRow {
  id: BuildingId;
  name: string;
  kind: 'basic' | 'extra';
  /** **0이면 아직 안 지었다.** 기본 건물은 늘 1 이상 */
  level: number;
  maxLevel: number;
  /**
   * 이 건물이 정하는 값의 **지금과 다음**. 만렙이면 `next`가 `null`,
   * 값이 없는 건물(시장·대장간)은 통째로 `null`이다.
   */
  effect: { label: string; unit: string; now: number; next: number | null } | null;
  /** 값이 없는 건물(시장·대장간)이 그래도 무엇을 하는지 — 「구매 장비」 */
  purpose: string;
  /**
   * 화면에 적을 한 줄. **규칙이 정해서 준다** — 화면이 「지었나 안 지었나」로
   * 갈라 문구를 고르면 그 갈림이 두 군데(여기와 화면)에 적힌다.
   *
   * | 상태 | 무엇을 적나 |
   * |---|---|
   * | 안 지었고 소개가 있다 | **「책략 개량 연구 가능」** — 증분은 아직 뜻이 없다 |
   * | 지었다 | 「캐릭터 풀 60 → 110」 |
   * | 만렙 | 「캐릭터 풀 260」 |
   * | 값이 없다(시장·대장간) | 「구매 장비」 + 화면이 「품목 미정」을 붙인다 |
   */
  line: string | null;
  /**
   * **지금 이 건물이 내고 있는 값 한 줄** — 「캐릭터 풀 60」. `line`(증분)과 다르다
   * (2026-09-04 두 번째 손질).
   *
   * 도시 관리 화면이 **현황판**이 되고 짓기·증축이 건물 관리로 옮겨 가면서
   * 생긴 자리다 — 거기서는 「60 → 110」이 아직 안 산 값을 섞어 보여 준다.
   * **안 지었으면 `null`**이다(그 화면은 지은 건물만 그린다). 값이 없는
   * 건물(시장·대장간)도 `null`이라, 화면은 그때 `purpose`를 적는다.
   */
  status: string | null;
}

/**
 * 도시 관리 화면이 그리는 건물 일곱 줄.
 *
 * ★ **화면이 숫자를 만들지 않는다.** 「지금 60 → 다음 110」 같은 증분은 규칙이
 * 내고 화면은 옮겨 적기만 한다 — 레벨업의 `growthPreview()`·공격 확인창의
 * `forecastAttack()`과 같은 자리다. 화면이 `values[level]`을 직접 펴면 만렙
 * 경계에서 `undefined`가 새고, 그건 화면에 그대로 뜬다.
 *
 * 증축 때 고르는 판(`CityUpgrade`)도 이 줄을 읽는다 — 「Lv1 → Lv2」와 효과 한 줄.
 */
export function buildingRows(profile: PlayerProfile): BuildingRow[] {
  return BUILDINGS.map((b) => {
    const level = buildingLevel(profile, b.id);
    const effect = b.effect
      ? {
        label: b.effect.label,
        unit: b.effect.unit,
        now: buildingValue(b.id, level),
        next: level < b.maxLevel ? buildingValue(b.id, level + 1) : null,
      }
      : null;
    // **안 지었으면 소개를 먼저 본다** — 「연구 주제 0 → 1」은 그 건물이 뭘 하는지
    // 모르는 사람에게 아무 말도 안 한다. 짓기 전에 필요한 것은 증분이 아니다.
    const line = level === 0 && b.blurb
      ? b.blurb
      : effect === null
        ? null
        : effect.next === null
          ? `${effect.label} ${effect.now}`
          : `${effect.label} ${effect.now} → ${effect.next}`;
    // **현황은 「지금 값」 하나뿐이다** — 증분(`line`)과 달리 앞으로 살 것을 안 섞는다
    const status = level === 0 || effect === null ? null : `${effect.label} ${effect.now}`;
    return {
      id: b.id, name: b.name, kind: b.kind, level, maxLevel: b.maxLevel,
      effect, purpose: b.purpose, line, status,
    };
  });
}
