/**
 * AI 대전 **재생 검증** — 실시간 없이, 사람이 낸 의도의 순서만으로 판을 처음부터
 * 끝까지 다시 돌린다.
 *
 * ────────────────────────────────────────────────────────────────
 * 왜 필요한가
 * ────────────────────────────────────────────────────────────────
 *
 * AI 대전은 `LocalTransport`(클라이언트 프로세스)가 판정한다 — 사람 쪽은 물론
 * **AI의 수까지** 클라이언트가 결정한다. 이 파일은 그 판을 **서버가 같은 시드로
 * 다시 재생**할 수 있게 한다 — 결정성 요구(GDD §10 "시드 기반 PRNG를 서버가
 * 소유하고... 리플레이·분쟁 처리를 가능하게 한다")가 예고해 둔 자리다.
 *
 * 사람이 낸 의도만 기록하면 충분하다 — AI의 수(`takeTurn`)도, 시간 진행
 * (`advanceTime`)도, 자동 준비도 전부 **결정적**이라 서버가 처음부터 다시 계산해
 * 낸다. 룰 엔진은 `Date.now()`/`Math.random()`을 쓰지 않으므로(CLAUDE.md) 실시간
 * 마감 없이 그대로 재생할 수 있다 — 로컬 전투에는 애초에 서버가 강제하는 마감이
 * 없다(`LocalTransport`가 마감을 표시만 하고 강제하지 않는다).
 *
 * ────────────────────────────────────────────────────────────────
 * 이 함수가 지어내지 않는 것
 * ────────────────────────────────────────────────────────────────
 *
 * 사람 쪽 로스터·상대 로스터·배치 프리셋은 **밖에서 결정해 넘긴다** — 이 함수는
 * 그 값들을 믿을지 말지 모른다. 부르는 쪽(`server-api`)이 계정에서 직접 로스터를
 * 만들고 시드로 상대를 다시 만들어 넘기는 것이 신뢰 경계다.
 */

import { advanceTime, apply, createBattle, validate } from './battle.ts';
import { takeTurn } from './ai.ts';
import { gameAiDeploy, gameAiStyleFor } from './gameAi.ts';
import { duelAiIntent, revealWithSeed } from './duelAi.ts';
import { other, playedBy, soloDown } from './state.ts';
import { mergeWounds } from './wounds.ts';
import type { Wounds } from './wounds.ts';
import type {
  BattleConfig, BattleMode, BattleScenario, BattleState, DefensePolicy, GameAiStyle, Intent, OfficerId, RosterEntry, Side, UnitId, Vec2,
} from './types.ts';

export interface ReplayInput {
  matchId: string;
  /** @deprecated 엔진은 안 읽는다 */
  mode?: BattleMode;
  /** 도적떼 방어전이면 `'raid'` — 도적은 부르는 쪽이 `banditRoster()`로 다시 만들어 넘긴다 */
  scenario?: BattleScenario;
  seed: number;
  /** 사람 쪽 진영. 언제나 배치 프리셋의 그 진영이다 */
  humanSide: Side;
  rosters: Record<Side, RosterEntry[]>;
  /** 사람 쪽에만 적용한다. 어긋나면(구성이 바뀌었다 등) 조용히 건너뛴다 — `openRoom()`과 같다 */
  deploy: { unit: UnitId; pos: Vec2 }[] | null;
  /**
   * AI 쪽 배치 프리셋 — 공성전의 수비군(GDD §8.8). 사람 쪽 프리셋 **다음에** 깔고, 어긋나면 마찬가지로 건너뛴다.
   * 없으면 AI는 기본 배치로 선다(지금까지의 AI 대전).
   */
  aiDeploy?: { unit: UnitId; pos: Vec2 }[] | null;
  /** AI 쪽 방침 — 공성전 수비군(GDD §8.8 단계 6). 없으면 기본 AI다 */
  aiPolicy?: DefensePolicy;
  /**
   * AI 쪽 게임용 AI 성향 (2026-12-18, `gameAi.ts`) — AI 대전 · 도적떼가 판을 고른 순간에 굳힌 값. 없고 `aiPolicy.auto`면
   * 판의 시드로 고른다(`gameAiStyleFor`). 둘 다 없으면 방침 · 기본 AI다(옛 판 · 옛 방어 기록은 그대로)
   */
  aiStyle?: GameAiStyle;
  /** 도적떼 판의 철조망 (2026-12-14, `BattleConfig.wire`) — 판을 연 그대로 다시 연다 */
  wire?: boolean;
  /** 판의 설정을 통째로 — 자리가 정해진 판(옛 전장). 있으면 명단 · 배치 · 방침 칸은 안 본다 */
  config?: BattleConfig;
  /**
   * 여러 판을 잇는 판(배수진, `waves.ts`) — 첫 판을 여는 것과, 끝난 판에서 다음 판을 내는 것(끝이면 `null`). 있으면 명단 · 배치 칸은 열쇠로만 쓴다.
   * 의도는 Wave를 넘어 한 줄로 이어 적는다
   */
  chain?: { open: () => BattleState; next: (ended: BattleState) => BattleState | null };
  /** 사람이 낸 의도. 순서 그대로 — 로컬 전투에서 실제로 눌린 순서다 */
  humanIntents: readonly Intent[];
}

export type ReplayResult =
  | { ok: true; state: BattleState }
  | { ok: false; reason: string };

/** 안전장치 — 정상적인 판은 이 안에서 끝난다. 무한 루프가 되면 조작된 로그로 본다 */
const MAX_STEPS = 20_000;

/**
 * `LocalTransport`가 실시간으로 하던 일을 시간 개념 없이 한 번에 끝까지 민다.
 *
 * 사람 차례(제어권이 사람이거나, AI가 이미 준비를 마친 배치 단계)마다 다음
 * `humanIntents`를 하나 꺼내 `validate()` 뒤 `apply()`한다 — 거부되면(조작된
 * 로그) 그 자리에서 실패로 끝낸다. 그 외의 모든 걸음(AI의 수·시간 진행·자동 준비)은
 * 결정적으로 스스로 만든다.
 */
export function replayLocalMatch(input: ReplayInput): ReplayResult {
  return drive(input, false);
}

/**
 * **받은 의도까지만** 재생한다 — 끊긴 판을 되살린다 (도적떼 재개, 2026-10-15).
 *
 * `replayLocalMatch`와 **같은 걸음**이다(같은 루프를 쓴다). 다른 것은 의도가 떨어졌을 때뿐이다 —
 * 검증은 「판이 안 끝났다」로 실패하지만, 여기서는 **다음 사람 차례에서 멈춘** 상태를 돌려준다.
 * AI의 수 · 시간 진행 · 자동 준비는 그 차례가 올 때까지 다 민다(멈춘 자리는 언제나 사람이 둘 차례다).
 * 의도를 다 쓰기 전에 판이 끝났거나 거부된 의도가 있으면 실패다 — 서버가 덧붙이기를 받을 때도 이것으로 본다.
 */
export function replayPrefix(input: ReplayInput): ReplayResult {
  return drive(input, true);
}

/**
 * 재생의 **첫 판** — 판을 만들고 사람 쪽 · AI 쪽 프리셋을 깐다(각각 어긋나면 건너뛴다). 화면이 새 판을 띄울 때도
 * 이것을 불러야 재생과 같은 판이 선다(`@samchess/meta`의 `aiBattleState`).
 */
export function openReplay(input: Omit<ReplayInput, 'humanIntents'>): BattleState {
  if (input.chain) return input.chain.open();
  if (input.config) return createBattle(input.config);
  const { matchId, mode, scenario, seed, humanSide, rosters, deploy, aiDeploy, aiPolicy, aiStyle, wire } = input;
  const style = aiStyle ?? (aiPolicy?.auto ? gameAiStyleFor(seed) : undefined);
  let state = createBattle({
    matchId, seed, rosters, ...(mode ? { mode } : {}), ...(scenario ? { scenario } : {}),
    ...(aiPolicy ? { policy: { [other(humanSide)]: aiPolicy } } : {}),
    ...(style ? { ai: { [other(humanSide)]: style } } : {}),
    ...(wire ? { wire: true } : {}),
  });
  if (deploy && validate(state, humanSide, { t: 'deploy', placements: deploy }).ok) {
    state = apply(state, humanSide, { t: 'deploy', placements: deploy }).state;
  }
  const aiSide = other(humanSide);
  if (aiDeploy && validate(state, aiSide, { t: 'deploy', placements: aiDeploy }).ok) {
    state = apply(state, aiSide, { t: 'deploy', placements: aiDeploy }).state;
  } else if (style) {
    // 게임용 AI — 저장된 배치가 없으면(AI 대전 · AI 단계전) King을 처음부터 제 자리에(`gameAiDeploy`)
    const placements = gameAiDeploy(state, aiSide, style);
    if (placements && validate(state, aiSide, { t: 'deploy', placements }).ok) {
      state = apply(state, aiSide, { t: 'deploy', placements }).state;
    }
  }
  return state;
}

/**
 * **멈춘 자리의 기억** (2026-12-18 부하 시험) — 한 수를 덧붙일 때마다 판을 첫 수부터 다시 두면 판이 길수록 무거워진다
 * (서버 한 대가 동시 약 400명에서 찼다). 그래서 사람 차례에서 멈춘 상태를 기억해 두고, 같은 판 · 같은 앞부분이면 거기서 이어 둔다.
 *
 * - **결과는 처음부터 둔 것과 같다** — 엔진이 결정적이고 상태가 시드 · `rngCursor`까지 들고 있어서다. 걸음 수(`steps`)도 이어 세어
 *   `MAX_STEPS`의 뜻이 그대로다. `replay.test.ts`가 두 길의 결과를 견준다.
 * - **기억은 서버만 켠다**(`setReplayMemo`) — 꺼져 있으면 지금까지와 한 글자도 다르지 않다. 기억에서 꺼낸 상태는 여러 번 돌려주므로
 *   **부르는 쪽이 고치지 않는다**(엔진의 `apply` · `advanceTime`은 언제나 새 상태를 만든다).
 * - 열쇠는 판을 여는 값 전부(의도 빼고)이고, 앞부분은 의도를 글자로 견준다 — 하나라도 다르면 처음부터 둔다. DB(`jsonb`)가 키 순서를
 *   바꿔 돌려주므로 둘 다 키를 정렬해 적는다.
 */
export interface ReplayMark {
  state: BattleState;
  /** 이 상태까지 쓴 사람 의도의 수 */
  used: number;
  /** 이 상태까지 민 걸음 수 */
  steps: number;
  /** 쓴 의도들을 글자로 — 다음에 받은 기록의 앞부분이 이것과 같아야 이어 둔다 */
  prefix: string;
}

export interface ReplayMemo {
  get(key: string): ReplayMark | undefined;
  set(key: string, mark: ReplayMark): void;
}

let memo: ReplayMemo | null = null;

/** 기억을 켠다(서버 부팅) · 끈다(`null`) */
export function setReplayMemo(next: ReplayMemo | null): void {
  memo = next;
}

/**
 * 가장 오래 안 쓴 것부터 버리는 기억 — 판 `limit`개까지. 시계를 안 읽는다(엔진에 시계를 들이지 않는다).
 * 판 하나가 로그까지 약 0.19MB(2026-12-18 실측)라 `limit`이 곧 메모리 상한이다.
 */
export function replayMemo(limit: number): ReplayMemo & { size(): number; clear(): void } {
  const map = new Map<string, ReplayMark>();
  return {
    get(key) {
      const mark = map.get(key);
      if (mark) { map.delete(key); map.set(key, mark); }
      return mark;
    },
    set(key, mark) {
      map.delete(key);
      map.set(key, mark);
      while (map.size > limit) map.delete(map.keys().next().value!);
    },
    size: () => map.size,
    clear: () => map.clear(),
  };
}

/** 키를 정렬해 적는다 — 같은 값이면 언제나 같은 글자 */
function canon(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canon(o[k])}`).join(',')}}`;
}

const memoKey = ({ humanIntents: _, ...setup }: ReplayInput): string => canon(setup);
const prefixOf = (intents: readonly Intent[], n: number): string => canon(intents.slice(0, n));

function drive(input: ReplayInput, stopWhenOut: boolean): ReplayResult {
  const { humanSide, humanIntents } = input;
  const aiSide = other(humanSide);

  const key = memo ? memoKey(input) : null;
  const mark = key !== null ? memo!.get(key) : undefined;
  const resume = mark && mark.used <= humanIntents.length && mark.prefix === prefixOf(humanIntents, mark.used) ? mark : null;

  let state = resume ? resume.state : openReplay(input);

  let idx = resume ? resume.used : 0;
  for (let step = resume ? resume.steps : 0; step < MAX_STEPS; step++) {
    if (state.phase === 'finished') {
      const next = input.chain?.next(state);
      if (next) {
        state = next;
        continue;
      }
      if (idx !== humanIntents.length) return { ok: false, reason: '쓰지 않은 의도가 남았다' };
      return { ok: true, state };
    }

    // 맡은 장수가 쓰러진 뒤의 물러나기 — 사람의 차례가 다시 오지 않으므로 그 자리에서 끝낸다
    if (soloDown(state) && humanIntents[idx]?.t === 'surrender') {
      state = apply(state, humanSide, { t: 'surrender' }).state;
      idx++;
      continue;
    }

    if (state.phase === 'deploy' && !state.ready[aiSide]) {
      state = apply(state, aiSide, { t: 'ready' }).state;
      continue;
    }
    if (state.phase === 'scout' || state.phase === 'running') {
      state = advanceTime(state).state;
      continue;
    }
    if (state.phase === 'control') {
      const unit = state.activeUnit ? state.units[state.activeUnit] : undefined;
      if (unit && !playedBy(state, unit, humanSide)) {
        state = takeTurn(state, { duels: true }).state;
        continue;
      }
    }
    // 일기토 · 설전 — AI는 할 수 있는 순간 바로 둔다(답 · 도망). `LocalTransport`와 같은 자리다
    if (state.phase === 'duel') {
      const ai = duelAiIntent(state, aiSide);
      if (ai) {
        state = apply(state, aiSide, ai).state;
        continue;
      }
    }

    // 여기 오면 사람 차례다(배치에서 AI가 이미 준비를 마쳤거나, 제어권이 사람이다, 대결에서 사람의 수 · 판정 주체의 마감을 기다린다)
    const intent = humanIntents[idx];
    if (!intent) {
      if (stopWhenOut) {
        if (key !== null && !(resume && resume.used === idx)) memo!.set(key, { state, used: idx, steps: step, prefix: prefixOf(humanIntents, idx) });
        return { ok: true, state };
      }
      return { ok: false, reason: '의도가 모자라 판이 안 끝났다' };
    }
    /*
     * **판정 주체의 마감 둘도 기록에 든다** — 카운트 끝(`duelReveal`)과 응답 10초(`duelAnswerTimeout`)는 실시간이라
     * 다시 계산할 수 없다. 기록에는 「여기서 마감이 왔다」가 있고, 채울 패는 —
     * - **`fill`이 실려 있으면 그것**이다 — AI 대전에서 서버가 낸 패(설계서 §3-5, 단계 5). 그 기록이 정말 서버가 적은 것인지는
     *   재생이 아니라 **덧붙이기 · 정산**(`@samchess/meta`의 `aiBattle.ts`)이 본다 — 사람이 덧붙인 `duelReveal`은 거기서 막힌다.
     * - 없으면 **여기서 판의 시드로 다시 뽑는다** — 서버 패가 붙기 전의 기록 · 데모 · 측정.
     */
    if (intent.t === 'duelReveal') {
      if (state.phase !== 'duel' || state.duel?.step !== 'round') return { ok: false, reason: `거부된 의도(${idx}번째, duelReveal): 합 중이 아니다` };
      if (intent.fill) {
        const check = validate(state, humanSide, intent);
        if (!check.ok) return { ok: false, reason: `거부된 의도(${idx}번째, duelReveal): ${check.reason}` };
        state = apply(state, humanSide, intent).state;
      } else {
        state = revealWithSeed(state).state;
      }
      idx++;
      continue;
    }
    const check = validate(state, humanSide, intent);
    if (!check.ok) return { ok: false, reason: `거부된 의도(${idx}번째, ${intent.t}): ${check.reason}` };
    state = apply(state, humanSide, intent).state;
    idx++;
  }
  return { ok: false, reason: '재생이 끝나지 않았다(무한 루프로 의심된다)' };
}

/**
 * **HP 0으로 퇴각한 쪽 장수들** — 부상이 여기서 나온다 (GDD §5.7, 2026-09-04).
 *
 * 로그가 아니라 **끝난 상태**를 본다 — 판이 끝난 시점에 쓰러져 있는가가 곧 뜻이다.
 * (예전에는 조조 「화용도」의 부활이 있어 `unitDied`를 세면 되살아난 장수까지 잡혔다.
 * 2026-09-25에 「영웅론」으로 바뀌며 부활은 없어졌지만, 상태를 보는 쪽이 여전히 곧다.)
 *
 * `countKills`와 같은 이유로 **클라이언트와 서버가 같은 함수를 쓴다.**
 */
export function countFallen(state: BattleState, side: Side): OfficerId[] {
  return Object.values(state.units)
    .filter((u) => u.side === side && !u.alive)
    .map((u) => u.officer);
}

/**
 * **이 판에서 다친 쪽 장수와 그 원인** (2026-12-14 기획자 — 부상 원인 표 `wounds.ts`).
 *
 * - `overkill` — 남은 HP보다 큰 피해로 퇴각했다(`UnitState.overkilled`). 딱 0이면 안 든다.
 * - `duel` · `debate` — 대결에 졌다(`duelWound`). 안 다치는 장수(헌제 · 청낭서)는 엔진이 애초에 안 적는다.
 *
 * 퇴각했어도 딱 0이었으면 여기 없다 — 결과 화면의 「퇴각」(`countFallen`)과 다른 목록이다.
 * Overkill의 헌제 · 청낭서 예외는 계정 쪽(`applyInjuries` · `fallenAfterShield`)이 거른다. 클라이언트와 서버가 같은 함수를 쓴다.
 */
export function countInjuries(state: BattleState, side: Side): InjuryHit[] {
  const out: InjuryHit[] = [];
  for (const u of Object.values(state.units)) {
    if (u.side !== side) continue;
    const wounds = mergeWounds(u.duelWound, !u.alive && u.overkilled ? { overkill: true } : undefined);
    if (wounds) out.push({ officer: u.officer, wounds });
  }
  return out;
}

/** 다친 장수 하나와 그 원인 — 판의 끝(`countInjuries`)에서 계정(`applyInjuries`)으로 넘어간다 */
export interface InjuryHit { officer: OfficerId; wounds: Wounds }

/**
 * 로그에서 장수별 처치 수를 센다 (GDD §7 랭킹 지표).
 *
 * `unitDied`에는 누가 잡았는지가 없다. 대신 **그 유닛을 겨눈 가장 최근 `attacked`**를
 * 가해자로 본다 — 도트·지형으로 죽으면 아무에게도 세지 않는다. 이벤트에 없는 것을
 * 억지로 만들어 내기보다, 셀 수 있는 것만 세는 편이 낫다.
 *
 * **클라이언트(`battle/boot.ts`)와 서버(`server-api`)가 같은 함수를 써야 한다** —
 * `BattleOutcome.kills`가 여기서 나오므로, 따로 적으면 둘이 언젠가 어긋난다.
 */
export function countKills(state: BattleState, side: Side): Record<string, number> {
  const lastAttacker = new Map<string, string>();
  const kills: Record<string, number> = {};

  for (const ev of state.log) {
    if (ev.e === 'attacked') lastAttacker.set(ev.target, ev.unit);
    else if (ev.e === 'unitDied') {
      const killer = lastAttacker.get(ev.unit) as UnitId | undefined;
      const unit = killer ? state.units[killer] : undefined;
      const victim = state.units[ev.unit];
      // 같은 편을 친 경우(조종당한 유닛 등)는 세지 않는다
      if (!unit || !victim || unit.side !== side || victim.side === side) continue;
      const officer = unit.officer as string;
      kills[officer] = (kills[officer] ?? 0) + 1;
    }
  }
  return kills;
}
