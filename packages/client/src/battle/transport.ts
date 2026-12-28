/**
 * 전투의 **전송 이음매** — 상태를 만드는 쪽과 그리는 쪽 사이.
 *
 * ```
 *   [Playback]  ──의도──▶  [BattleTransport]  ──▶  판정 주체
 *        ◀──「이렇게 됐다」(ServerMsg)──          (로컬: 룰 엔진 · 온라인: 서버)
 * ```
 *
 * ────────────────────────────────────────────────────────────────
 * 왜 이음매가 필요한가 — **갈래가 넷이었다** ★
 * ────────────────────────────────────────────────────────────────
 *
 * `Playback`은 네 자리에서 **직접 상태를 만들고 있었다.**
 *
 * | | 예전 | 온라인 |
 * |---|---|---|
 * | 내 의도 | `apply()` 즉시 | 보내고 기다린다 |
 * | 상대 | `takeTurn()` (AI) | 서버가 보내 준다 |
 * | 시간 진행 | `advanceTime()` 즉시 | 서버가 보내 준다 |
 * | 마감 시각 | `Date.now() + 30초` | 서버가 준다 |
 *
 * 넷 다 온라인에서는 **「무언가가 도착한다」**로 바뀐다. 네 자리를 각각 갈아 끼우면
 * 갈래가 여덟이 되므로 하나로 모았다 — 그래서 재생기는 이제
 * **상태를 만들지 않고 「도착한 것」을 소화하기만 한다.**
 *
 * 「바뀌는 것은 상대가 사람인지뿐」(§5-32)이 화면 문구가 아니라 **코드에서** 성립하는
 * 자리이기도 하다. `LocalTransport`와 (앞으로) `OnlineTransport`는 같은 계약을 채우고,
 * 그 위의 재생기·씬·UI는 어느 쪽인지 모른다.
 *
 * ────────────────────────────────────────────────────────────────
 * 스냅샷에서 **로그를 뺀다** ★ — 전선의 `O(턴²)`
 * ────────────────────────────────────────────────────────────────
 *
 * 한 판을 끝까지 돌려 실제 값을 쟀다.
 *
 * | | 스냅샷(로그 제외) | 로그 포함 | 턴 |
 * |---|---:|---:|---:|
 * | 3v3 | **2,408 B** | 27,743 B | 48 |
 * | 5v5 | **3,705 B** | 55,089 B | 104 |
 *
 * 로그를 실으면 **한 통이 판 길이에 비례해 커진다** — 매 턴 보내므로 전선에서
 * `O(턴²)`다. `cloneState()`가 로그만 얕게 복사하는 그 지뢰(실측 90배)가
 * 네트워크에 다시 나타나는 것이고, 화면에는 「후반이 좀 버벅이네」로만 보인다.
 *
 * 뺀 로그는 받는 쪽이 **이벤트를 이어 붙여** 되만든다. 그게 정확히 같다는 것은
 * 엔진이 보장한다 — `commit()`이 `state.log.push(...events)` 하고 그 `events`를
 * 그대로 돌려주므로 **`이전 로그 ++ events === 다음 로그`**다. 회귀가 이 등식을
 * 전투 한 판 전체에서 고정한다 (`test/transport.test.ts`).
 *
 * > **이벤트만 보내고 받는 쪽이 상태를 재구성하는 길은 안 골랐다.** 이벤트에서
 * > 상태를 만드는 리듀서가 없고, 만들면 그게 `apply()`의 **두 번째 구현**이다.
 * > 스냅샷을 보내면 어긋남이 구조적으로 불가능하고, **재접속도 덤으로 풀린다** —
 * > 돌아온 사람에게는 지금 스냅샷 한 통이면 된다(이벤트만 보내는 설계였다면
 * > 로그 전체를 되보내야 했다).
 */

import { advanceTime, apply, duelAiIntent, eventsFor, other, playedBy, revealWithSeed, takeTurn, toWire, validate } from '@samchess/rules';
import { SCOUT_MS, deployLimitMs, duelStepKey, duelStepMs, skippedScoutLimitMs } from '@samchess/rules';
import type { BattleEvent, BattlePhase, BattleState, Intent, ServerMsg, Side } from '@samchess/rules';
import type { BattleRewards } from '@samchess/meta';

/*
 * **전선 계약 자체는 `@samchess/rules`의 `wire.ts`로 올라갔다** (H2).
 * 서버가 생기면서 같은 모양을 양쪽이 알아야 해졌고, 한쪽에 두면 다른 쪽이 베껴
 * 적는다 — `timing.ts`와 같은 이유다. 여기서는 **쓰는 쪽**만 다시 내보낸다.
 */
export { applyWire, toWire } from '@samchess/rules';
export type { BattleStateWire, RoomClose, ServerMsg } from '@samchess/rules';

/**
 * 전투의 판정 주체와 이야기하는 통로.
 *
 * **재생기는 이 계약 너머를 모른다** — 룰 엔진이 같은 프로세스에 있는지,
 * 방 저편에 서버가 있는지.
 */
export interface BattleTransport {
  /** 시작 상태. 재생기가 첫 프레임을 그릴 때 필요해 **동기로** 들고 있다 */
  readonly initial: BattleState;
  /** 사람이 조작하는 진영. `null`이면 양쪽 다 맡기지 않는다(관전) */
  readonly humanSide: Side | null;
  /**
   * 관전일 때 **아군 자리에 그릴 진영** — 없으면 남군. 방어 기록의 리플레이(GDD §8.8 단계 5)는 방어자가 북군이라
   * 제 수비군을 아군 색으로 보려면 이것이 `P2`다. 조작과는 상관없다(누르는 단추는 `humanSide`가 정한다).
   */
  readonly viewSide?: Side;

  /** 받을 준비가 됐다. **첫 통(지금 상태와 마감)이 여기서 온다** */
  open(inbox: (msg: ServerMsg) => void): void;

  /** 사람이 낸 의도를 보낸다. 결과는 `inbox`로 돌아온다 */
  send(intent: Intent): void;

  /**
   * 「다음 것을 받을 준비가 됐다」 — 연출이 끝나고 재생기가 비었다.
   *
   * **이것을 보고 움직이는 것은 로컬뿐이다.** 서버는 기다려 주지 않으므로
   * 온라인에서는 아무 일도 하지 않는다 — 이 신호의 뜻은 「진행시켜 달라」가 아니라
   * **「나는 밀리지 않았다」**이고, 로컬은 판정 주체가 같은 프로세스에 있어
   * 그 말을 들어줄 수 있을 뿐이다.
   */
  ready(): void;

  /**
   * 정찰에서 [전투 시작]을 눌렀다고 알린다 (2026-12-15 기획자, `OnlineTransport` 전용) — 상대도 누르면 방이 곧장 전투를 연다.
   * 없으면(로컬) 기다릴 사람이 없으니 재생기가 바로 넘어간다
   */
  begin?(): void;

  /** 차례를 안 기다리고 언제든 나갈 수 있는 판 (영웅결집) — 나가기는 `surrender`로 오고, 판정 주체가 「방을 나간다」로 옮긴다 */
  readonly canQuit?: boolean;

  close(): void;

  /**
   * 판이 승/패로 끝났다 — **서버가 이미 반영한 보상**을 기다린다 (H3d, `OnlineTransport`
   * 전용). `LocalTransport`(AI 대전)는 이 계약을 안 채운다 — AI 대전은 `settleAiBattle`이
   * 따로 부르는 재생 검증 경로를 쓴다. `undefined`면 「이 판정 주체는 이 일을 안 한다」고,
   * `null`이면 「기다렸지만 서버가 못 줬다」(타임아웃·서버 다운)다 — 둘 다 부르는
   * 쪽에서는 로컬 반영으로 물러난다는 점에서 같지만 뜻이 다르다.
   */
  waitForSettled?(timeoutMs: number): Promise<BattleRewards | null>;

  /**
   * 배치를 건너뛰고 정찰부터 열었다 — AI와 싸우는 판(2026-11-27 기획자) · 사람 대 사람(2026-12-15 기획자, 언제나 참).
   * 화면은 배치가 열릴 때 돌던 컬렉션 발동 장면 · 동점 주사위를 정찰이 열릴 때 돌린다. 거짓인 것은 튜토리얼 · 데모 판이다
   */
  readonly skippedDeploy?: boolean;
}

/**
 * 단계별 실시간 제한 — **없으면 마감이 없다.**
 *
 * `control`이 빠져 있는 것은 일부러다: 제어 20초(`CONTROL_MS`)는 **상대를 기다리게
 * 하지 않기 위한** 값이라, 혼자 두는 판에서는 생각할 시간을 뺏을 뿐이다.
 * `waiting`도 마찬가지로 AI 상대에게는 나타나지 않는다.
 * 배치는 컬렉션 발동 장면을 앞에 붙인다(`deployLimitMs`) — 서버와 같은 함수다.
 */
function limitFor(state: BattleState, skippedDeploy = false): number | undefined {
  if (state.phase === 'deploy') return deployLimitMs(state);
  if (state.phase === 'scout') return skippedDeploy ? skippedScoutLimitMs(state) : SCOUT_MS;
  return duelStepMs(state);
}

/** 마감을 다시 재는 열쇠 — 단계, 그리고 대결 안에서는 응답 → 합마다(같은 `duel` 단계 안에서 걸음이 바뀐다) */
const stepKeyOf = (state: BattleState): string => `${state.phase}/${duelStepKey(state) ?? ''}`;

/**
 * 같은 프로세스에서 룰 엔진을 돌리는 판정 주체 — **AI 대전이 이걸 쓴다.**
 *
 * 서버를 흉내 내는 것이 아니라 **정말 판정을 한다** — 온라인 서버가 할 일을 그대로
 * 하되 주소가 여기일 뿐이다. 그래서 서버가 꺼져 있어도 AI 대전은 돈다.
 *
 * **온라인 서버와 다른 것 둘.**
 * - **즉시 답한다.** `send`/`ready`가 돌아오기 전에 `inbox`가 이미 불린다 —
 *   덕분에 「클릭 → 화면 갱신」이 예전과 한 프레임도 다르지 않다.
 * - **기다려 준다.** 진짜 서버는 재생기의 연출을 안 기다리지만, 여기서는
 *   `ready()`를 받을 때까지 다음 것을 만들지 않는다. 혼자 두는 판에서 시뮬레이션이
 *   연출을 앞질러 달릴 이유가 없다.
 */
export class LocalTransport implements BattleTransport {
  readonly initial: BattleState;
  readonly humanSide: Side | null;
  readonly skippedDeploy: boolean;

  private state: BattleState;
  private inbox: ((msg: ServerMsg) => void) | null = null;
  private readonly now: () => number;
  /**
   * 사람이 낸 의도를 순서대로 쌓아 둔다 — AI 대전이 끝난 뒤 서버가 **같은 시드로
   * 재생**해 결과를 검증하는 데 쓰인다(`@samchess/rules`의 `replayLocalMatch`).
   * AI의 수·시간 진행은 결정적이라 다시 계산해 내면 되므로 여기 안 쌓는다.
   */
  private readonly intentLog: Intent[];
  /** 사람이 수를 낼 때마다 — 도적떼가 서버에 덧붙여 둔다(끊긴 자리에서 이어 두기, 2026-10-15) */
  private readonly onIntent: (() => void) | null;

  /** 지금 단계가 시작된 실시간. **통마다 새로 재면 마감이 되살아난다** */
  private phaseAt = 0;
  private phaseNow: string | null = null;
  /** 대결의 마감(응답 10초 · 카운트) — 걸음이 바뀔 때마다 다시 건다 */
  private duelTimer: ReturnType<typeof setTimeout> | null = null;

  /** 상대가 늦게 준비하는 판(`?late=1`)의 기다림. `null`이면 곧바로 준비한다 */
  private readonly opponentReadyMs: number | null;
  /** 상대의 차례를 두는 것 — 기본은 기준 AI. 튜토리얼의 허수아비는 `idleTurn` */
  private readonly ai: (state: BattleState) => { state: BattleState; events: BattleEvent[] };
  private readonly duelRevealer: ((state: BattleState) => Promise<Intent | null>) | null;
  /** 대결에서 상대 AI가 낼 답 · 도망 — 기본은 `duelAiIntent`. 대결 튜토리얼의 적은 언제나 받고 도망하지 않는다 */
  private readonly duelAi: (state: BattleState, aiSide: Side) => Intent | null;
  /** 대결 걸음의 어디서 멈춰 설지(남은 ms) — 튜토리얼. `null`이면 안 멈춘다 */
  private readonly duelHold: ((state: BattleState) => number | null) | null;
  private readonly onDuelHeld: ((state: BattleState) => void) | null;
  /** 멈춰 선 대결 걸음의 남은 ms — 서 있는 동안 마감을 안 싣는다(화면의 카운트가 멎는다). `releaseDuel()`이 그 자리부터 다시 센다 */
  private heldLeft: number | null = null;
  /** 카운트가 끝나 서버에 패를 묻는 중 */
  private revealing = false;
  private lateTimer: ReturnType<typeof setTimeout> | null = null;
  /** AI가 받은 신청에 늦게 답하는 판(데모의 `?slowAnswer=1`)의 기다림 — 건 쪽의 「상대방이 결정중입니다」 확인용. `null`이면 곧바로 답한다 */
  private readonly opponentAnswerMs: number | null;
  private answerTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly after: ((state: BattleState, events: readonly BattleEvent[]) => { state: BattleState; events: BattleEvent[] } | null) | null;
  private readonly hold: ((state: BattleState) => boolean) | null;

  constructor(
    initial: BattleState,
    humanSide: Side | null,
    opts?: {
      now?: () => number; opponentReadyMs?: number; opponentAnswerMs?: number;
      /** 되살린 판이면 그 판까지 낸 의도 — 기록의 앞부분이 된다(정산은 처음부터 재생한다) */
      intentLog?: readonly Intent[];
      onIntent?: () => void;
      /** 상대의 차례 (기본 `takeTurn`) — 튜토리얼 기본 1 · 2의 허수아비는 `idleTurn` */
      ai?: (state: BattleState) => { state: BattleState; events: BattleEvent[] };
      /**
       * 통 하나를 낸 뒤에 덧붙일 것 — 튜토리얼 판 도중의 장면(`tutorialSceneHook`, 2026-11-02 방통 판). 돌려주면 그 상태 · 사건을
       * **다음 통으로** 낸다(재생기가 앞 통의 연출을 마친 뒤에 돈다). 의도가 아니라 사람의 수 기록(`intentLog`)에는 안 든다
       */
      after?: (state: BattleState, events: readonly BattleEvent[]) => { state: BattleState; events: BattleEvent[] } | null;
      /**
       * 대결의 카운트가 끝났을 때 **패를 서버에 묻는다**(AI 대전, GDD §3.11 R16) — 서버가 적은 `duelReveal`, 못 받으면 `null`.
       * 없으면(데모 · 서버에 안 적힌 판) 판의 시드로 채운다(`revealWithSeed`). 대결 튜토리얼은 정해 둔 결말로 채운다(`tutorialDuelReveal`)
       */
      duelReveal?: (state: BattleState) => Promise<Intent | null>;
      /** 대결에서 상대 AI의 답 · 도망 (기본 `duelAiIntent`) — 대결 튜토리얼은 `tutorialDuelAi` */
      duelAi?: (state: BattleState, aiSide: Side) => Intent | null;
      /**
       * **대결 걸음 안에서 멈춰 서기** (2026-11-12, 일기토 · 설전 튜토리얼) — 걸음마다 「남은 시간이 이만큼일 때 선다」(ms, `null`이면 안 선다).
       * 서면 마감 없이 한 통을 내고(화면의 카운트 · 준비 장면이 그 자리에서 멎는다) `onDuelHeld`를 부른다. 안내가 닫히면 `releaseDuel()`로
       * 그 자리부터 다시 센다. 마감을 미루는 것이라 판(엔진)은 모른다 — 수 기록에도 안 남는다
       */
      duelHold?: (state: BattleState) => number | null;
      onDuelHeld?: (state: BattleState) => void;
      /**
       * 상대 차례 · 시간 진행 앞에서 **판을 세워 둘지** — 참이면 이번 `ready()`는 아무것도 안 한다. 세운 쪽이 나중에 `ready()`를
       * 다시 불러 잇는다(튜토리얼의 차례 뒤 안내 `GuideTurn.after`, 2026-11-10)
       */
      hold?: (state: BattleState) => boolean;
      /**
       * **배치를 건너뛴다** (2026-11-27 기획자) — AI와 싸우는 판은 초를 세며 상대를 기다릴 일이 없어 배치 시간이 쓸모없다.
       * 판이 배치 단계로 왔으면 상대(AI) → 사람 순으로 `ready`를 넣어(서버 재생 `replayLocalMatch`와 같은 순서) 정찰부터 연다.
       * 사람의 `ready`는 수 기록에 들어가고, 덧붙이기(`onIntent`)는 `open()`에서 한 번 부른다. 배치는 저장된 프리셋 그대로다
       */
      skipDeploy?: boolean;
    },
  ) {
    // 기본 AI는 사람에게 일기토 · 설전을 건다(GDD §3.11) — 받는 쪽 답 · 마감은 아래 `settleDuel` · `armDuel`이 맡는다.
    // 사람이 없는 판(관전 · 회귀)은 걸지 않는다 — 대결의 마감을 실시간 시계로 기다리게 된다
    const duels = humanSide !== null;
    this.ai = opts?.ai ?? ((state) => takeTurn(state, { duels }));
    this.after = opts?.after ?? null;
    this.hold = opts?.hold ?? null;
    this.intentLog = [...(opts?.intentLog ?? [])];
    this.onIntent = opts?.onIntent ?? null;
    this.humanSide = humanSide;
    // 배치 건너뛰기 — 끊긴 판을 되살린 것(이미 배치가 지났다)이면 아무 일도 없다
    let first = initial;
    this.skippedDeploy = !!opts?.skipDeploy && humanSide !== null && initial.phase === 'deploy' && !initial.ready[humanSide];
    if (this.skippedDeploy) {
      for (const side of ['P1', 'P2'] as Side[]) {
        if (side !== humanSide && !first.ready[side]) first = apply(first, side, { t: 'ready' }).state;
      }
      this.intentLog.push({ t: 'ready' });
      first = apply(first, humanSide!, { t: 'ready' }).state;
    }
    this.initial = first;
    this.state = first;
    this.now = opts?.now ?? Date.now;
    this.opponentReadyMs = opts?.opponentReadyMs ?? null;
    this.opponentAnswerMs = opts?.opponentAnswerMs ?? null;
    this.duelRevealer = opts?.duelReveal ?? null;
    this.duelAi = opts?.duelAi ?? duelAiIntent;
    this.duelHold = opts?.duelHold ?? null;
    this.onDuelHeld = opts?.onDuelHeld ?? null;
  }

  open(inbox: (msg: ServerMsg) => void): void {
    this.inbox = inbox;
    // 건너뛴 배치의 `ready`도 사람의 수다 — 서버에 덧붙여 둔다(끊겨도 정찰부터 되살린다)
    if (this.skippedDeploy) this.onIntent?.();
    // 첫 통 — 「지금 이렇고, 이만큼 남았다」. 온라인에서도 방에 들어가면 이게 온다
    this.emit([]);
    /*
     * **상대는 곧바로 준비를 마친다.** 온라인이라면 여기가 「매칭 대기 최대 1분」
     * (GDD §3.9)이고 상대의 `ready`를 기다리는 자리인데, AI에게는 기다릴 것이 없다.
     * 그래서 `waiting` 단계가 오프라인에서는 엔진에도 화면에도 나타나지 않는다.
     *
     * **판정 주체가 하는 일이다** — 예전에는 재생기가 상대 대신 `ready`를 냈다.
     *
     * 예외는 흉내 통로 `opponentReadyMs`(데모의 `?late=1`, 전투 UI 개편 8단계)다 — 상대가
     * **사람이 준비한 뒤** 그만큼 늦게 준비해 대기(`waiting`) 화면이 실제로 선다. 그 갈래는
     * 온라인 두 탭으로만 닿아 스모크가 한 번도 안 지나던 자리였다.
     */
    if (this.opponentReadyMs === null) this.readyOpponents();
  }

  private readyOpponents(): void {
    if (this.state.phase !== 'deploy') return;
    for (const side of ['P1', 'P2'] as Side[]) {
      if (side === this.humanSide || this.state.ready[side]) continue;
      this.run(() => apply(this.state, side, { t: 'ready' }));
    }
  }

  send(intent: Intent): void {
    const side = this.humanSide;
    if (!side) return;
    // 물러나기를 누른 사이 AI의 수로 판이 끝났다 — 화면이 아직 그 연출을 따라잡는 중이다
    if (intent.t === 'surrender' && this.state.phase === 'finished') return;
    // 카운트가 끝나 서버에 패를 묻는 중이다 — 그 합은 이미 닫혔다. 늦게 누른 패 · 도망은 버린다(서버가 적은 기록과 갈리지 않게)
    if (this.revealing && (intent.t === 'duelPick' || intent.t === 'duelFlee')) return;
    /*
     * **검증하고 적용한다** — 서버가 할 일 그대로다(GDD §10 「클라이언트는 의도만
     * 보낸다」). 다만 여기서 거부되는 것은 **우리 UI의 버그**다(「화면에 칠해진 칸 =
     * 엔진이 통과시킨 칸」이 계약이므로). 조용히 넘기면 「눌리는데 아무 일도 없다」가
     * 되므로 던진다 — 온라인의 「믿을 수 없는 클라를 거절한다」와는 다른 일이다.
     */
    const check = validate(this.state, side, intent);
    if (!check.ok) throw new Error(`거부된 의도(${side}, ${intent.t}): ${check.reason}`);
    this.intentLog.push(intent);
    this.run(() => apply(this.state, side, intent));
    this.onIntent?.();
    if (intent.t === 'ready' && this.opponentReadyMs !== null && this.lateTimer === null) {
      this.lateTimer = setTimeout(() => {
        if (this.inbox) this.readyOpponents();
      }, this.opponentReadyMs);
    }
  }

  /** 지금까지 사람이 낸 의도, 순서 그대로 — 서버 재생 검증에 실어 보낸다 */
  getIntentLog(): readonly Intent[] { return this.intentLog; }

  ready(): void {
    if (!this.inbox) return;
    /*
     * 다음 것을 만든다. **무엇을 만들지는 상태가 정한다** — 재생기가 「시간을
     * 진행시켜라」와 「상대의 수를 둬라」를 갈라 부르지 않는 이유다. 온라인에서는
     * 그 판단조차 서버 몫이라, 갈라 두면 재생기가 서버의 일을 알게 된다.
     */
    if (this.state.phase === 'control') {
      const unit = this.state.activeUnit ? this.state.units[this.state.activeUnit] : undefined;
      if (!unit) return;
      if (playedBy(this.state, unit, this.humanSide)) return;   // 사람 차례다 — 기다린다
      if (this.hold?.(this.state)) return;
      this.run(() => this.ai(this.state));
      return;
    }
    if (this.state.phase === 'running' || this.state.phase === 'scout') {
      if (this.hold?.(this.state)) return;
      this.run(() => advanceTime(this.state));
    }
  }

  close(): void {
    this.inbox = null;
    if (this.lateTimer !== null) clearTimeout(this.lateTimer);
    if (this.duelTimer !== null) clearTimeout(this.duelTimer);
    if (this.answerTimer !== null) clearTimeout(this.answerTimer);
  }

  /**
   * 대결 걸음의 마감이 왔다 — 응답 10초(수락 + AI 대리) · 카운트 끝(공개). **판정 주체가 넣는 의도**라 사람의 기록에도 남긴다 —
   * 서버 재생(`replayLocalMatch`)은 실시간을 모르므로 「여기서 마감이 왔다」를 기록에서 읽는다. 채울 패는 서버가 다시 뽑는다.
   * 시계가 부르고, 회귀는 직접 부른다.
   */
  expireDuelStep(): void {
    if (this.duelTimer !== null) clearTimeout(this.duelTimer);
    this.duelTimer = null;
    this.heldLeft = null;
    const d = this.state.duel;
    if (!this.inbox || this.state.phase !== 'duel' || !d) return;
    if (d.step === 'offer') {
      this.intentLog.push({ t: 'duelAnswerTimeout' });
      this.run(() => apply(this.state, this.state.units[d.defender]!.side, { t: 'duelAnswerTimeout' }));
    } else if (this.duelRevealer) {
      this.askReveal(this.duelRevealer);
      return;
    } else {
      this.intentLog.push({ t: 'duelReveal' });
      this.run(() => revealWithSeed(this.state));
    }
    this.onIntent?.();
  }

  /**
   * 카운트 끝 — 서버가 적은 공개를 받아 그대로 넣는다. **못 받으면 내가 도망한 것이다**(`duelFlee`, 2026-11-05 기획자 확정) —
   * 내 쪽의 통신 문제를 상대가 떠안지 않는다. 결판 없이 끝내면 손댄 클라이언트가 질 것 같은 합을 일부러 끊어 지울 수 있었다.
   */
  private askReveal(revealer: (state: BattleState) => Promise<Intent | null>): void {
    if (this.revealing) return;
    this.revealing = true;
    const key = duelStepKey(this.state);
    void revealer(this.state).then((reveal) => {
      this.revealing = false;
      const d = this.state.duel;
      // 그새 판이 닫혔거나(화면을 떠남) 걸음이 바뀌었다(항복) — 받은 것은 버린다
      if (!this.inbox || !d || duelStepKey(this.state) !== key) return;
      const side = this.humanSide ?? this.state.units[d.defender]!.side;
      const intent: Intent = reveal ?? { t: 'duelFlee' };
      this.intentLog.push(intent);
      this.run(() => apply(this.state, side, intent));
      this.onIntent?.();
    });
  }

  private run(step: () => { state: BattleState; events: BattleEvent[] }): void {
    const result = step();
    this.state = result.state;
    const events = [...result.events];
    this.settleDuel(events);
    this.emit(events);
    const extra = this.after?.(this.state, events);
    if (extra) {
      this.state = extra.state;
      this.emit(extra.events);
    }
  }

  /**
   * 대결에서 AI는 **할 수 있는 순간 바로** 둔다 — 받는 쪽이면 답, 합 중이면 도망할지(`duelAiIntent`).
   * 서버 재생도 같은 자리(사람의 다음 의도를 받기 전)에서 같은 함수를 부르므로 둘이 같은 판을 낸다.
   */
  private settleDuel(events: BattleEvent[]): void {
    const aiSide = this.humanSide ? other(this.humanSide) : null;
    for (let guard = 0; aiSide && this.state.phase === 'duel' && guard < 4; guard++) {
      // 흉내 통로 — 받는 쪽 AI의 답만 늦춘다(답은 판의 상태로만 정해지므로 늦게 둬도 같은 답이다)
      const d = this.state.duel;
      if (this.opponentAnswerMs !== null && d?.step === 'offer' && this.state.units[d.defender]?.side === aiSide) {
        this.answerLate(aiSide);
        return;
      }
      const intent = this.duelAi(this.state, aiSide);
      if (!intent) return;
      const r = apply(this.state, aiSide, intent);
      this.state = r.state;
      events.push(...r.events);
    }
  }

  /** 받는 쪽 AI가 `opponentAnswerMs` 뒤에 답한다 — 그 사이 10초 마감이 먼저 오면 마감이 이긴다(`expireDuelStep`) */
  private answerLate(aiSide: Side): void {
    if (this.answerTimer !== null) return;
    this.answerTimer = setTimeout(() => {
      this.answerTimer = null;
      if (this.state.phase !== 'duel' || this.state.duel?.step !== 'offer') return;
      const intent = this.duelAi(this.state, aiSide);
      if (intent) this.run(() => apply(this.state, aiSide, intent));
    }, this.opponentAnswerMs!);
  }

  /** 한 통 보낸다. **마감은 단계가 바뀔 때만 다시 잰다** */
  private emit(events: BattleEvent[]): void {
    if (!this.inbox) return;
    const key = stepKeyOf(this.state);
    if (key !== this.phaseNow) {
      this.phaseNow = key;
      this.phaseAt = this.now();
      this.armDuel();
    }
    const limit = limitFor(this.state, this.skippedDeploy);
    const left = limit === undefined || this.heldLeft !== null ? null : Math.max(0, limit - (this.now() - this.phaseAt));
    this.inbox({ t: 'sync', state: toWire(this.state, this.humanSide), events: this.humanSide ? eventsFor(this.state, events, this.humanSide) : events, deadlineInMs: left });
  }

  /** 대결 걸음이 바뀌었다 — 그 걸음의 마감을 건다(대결이 아니면 걸린 것을 푼다). 멈춰 설 자리가 있으면 거기까지만 */
  private armDuel(): void {
    if (this.duelTimer !== null) clearTimeout(this.duelTimer);
    this.duelTimer = null;
    this.heldLeft = null;
    const ms = duelStepMs(this.state);
    if (ms === undefined) return;
    const hold = this.state.duel?.step === 'round' ? this.duelHold?.(this.state) ?? null : null;
    if (hold !== null && hold >= 0 && hold < ms) {
      this.duelTimer = setTimeout(() => this.holdDuelAt(hold), ms - hold);
      return;
    }
    this.duelTimer = setTimeout(() => this.expireDuelStep(), ms);
  }

  /** 대결 걸음이 멈춰 설 자리에 닿았다 — 마감 없는 통을 하나 내고 알린다 */
  private holdDuelAt(left: number): void {
    this.duelTimer = null;
    if (!this.inbox || this.state.phase !== 'duel') return;
    this.heldLeft = left;
    this.emit([]);
    this.onDuelHeld?.(this.state);
  }

  /** 멈춰 선 대결이 있는가 — 안내 층이 본다 */
  get duelHeld(): boolean { return this.heldLeft !== null; }

  /** 멈춰 선 대결 걸음을 그 자리부터 다시 센다 */
  releaseDuel(): void {
    const left = this.heldLeft;
    if (left === null || !this.inbox) return;
    this.heldLeft = null;
    const limit = limitFor(this.state) ?? left;
    this.phaseAt = this.now() - (limit - left);
    this.duelTimer = setTimeout(() => this.expireDuelStep(), left);
    this.emit([]);
  }
}
