/**
 * 방어 기록의 리플레이 (2026-10-28, GDD §8.8 단계 5) — **기록을 같은 엔진으로 다시 두는 판정 주체.**
 *
 * 부르는 자리는 방어 기록 팝업의 눈 단추(`DefenseModal` → `DefenseReplayScreen`)다 — 2026-11-20에 걷은 화면을 2026-12-17에 되살렸다(기획자).
 *
 * 기록에는 시드 · 두 명단 · 두 배치 · **공격자(남군)의 수**만 있다. 북군(수비군)은 그때도 AI(`takeTurn`)였고 엔진이 결정적이라
 * 같은 수를 넣으면 같은 판이 나온다 — 서버의 재생 검증(`replayLocalMatch`)과 같은 걸음을, 이번에는 **연출을 붙여** 한 걸음씩 민다.
 * 규칙이 바뀐 뒤의 기록은 여기 오지 않는다 — 목록이 `replayable`(`REPLAY_VERSION`)로 거른다.
 *
 * `LocalTransport`와 같은 결이다(즉시 답하고, 재생기의 `ready()`를 기다려 다음을 만든다). 다른 것 셋.
 *  - **사람이 없다**(`humanSide = null`) — 단추가 안 선다. 남군의 차례에는 기록에서 다음 수를 꺼낸다.
 *  - **보는 쪽은 방어자**(`viewSide = 'P2'`) — 제 수비군이 아군 색이다.
 *  - **마감이 짧다** — 배치는 열자마자 기록대로 마치고, 정찰은 판을 한 번 보여 줄 만큼(`REPLAY_SCOUT_MS`)만 서 있다.
 *    재생기는 정찰을 「마감이 0이 되거나 [전투 시작]」으로만 넘기므로 마감을 비워 보내면 영원히 선다(defense_ux가 잡았다).
 * 기록이 끝났는데 판이 안 끝났으면(공격자가 60분 방치) 거기서 멈추고 `onExhausted`를 부른다 — 「둔 데까지」(기획자 확정).
 *
 * **한 수씩 놓아 보기** (2026-12-17 기획자 — 바둑 해설처럼) — 지나온 판을 수마다 쌓아 두고(`frames`) 커서(`at`)만 옮긴다. 앞으로 가다 쌓아 둔 것이
 * 떨어지면 그때 더 둔다. 「한 수」는 **전투 기록에 줄이 남는 것**(이동 · 공격 · 책략 · 고유기술 · 화상 …)과 대결의 걸음이다 — 대기 · 시간만 흐른 것은
 * 건너뛴다(`isMove`). 수비군(AI)의 한 차례는 이동과 공격이 한 통에 묶여 와서 `takeTurn`의 `onStep`으로 쪼개 받는다.
 * 자동 재생은 예전처럼 한 차례를 한 통으로 보낸다(`Frame.end`) — 한 수씩 보다가 이어 틀면 서 있던 수의 다음부터 흐른다.
 */

import { advanceTime, apply, controllingSide, duelAiIntent, openReplay, revealWithSeed, takeTurn, toWire, validate } from '@samchess/rules';
import type {
  BattleEvent, BattleMode, BattleState, DefensePolicy, Intent, RosterEntry, ServerMsg, Side, UnitId, Vec2,
} from '@samchess/rules';
import type { BattleTransport } from './transport.ts';
import { describeEvents, type LogLine } from '../ui/eventText.ts';

/** 방어 기록 한 판 — 서버의 `defense_log.replay` + 시드 · 모드 */
export interface DefenseReplay {
  seed: number;
  /** 옛 판(3대3 · 5대5가 있던 때)의 시험만 준다 — 지금 기록에는 없다(명단이 인원을 정한다) */
  mode?: BattleMode;
  entries: Record<Side, RosterEntry[]>;
  deploy: Record<Side, { unit: UnitId; pos: Vec2 }[] | null>;
  intents: Intent[];
  /** 수성전 판(단계 6)이면 그 판의 종류와 수비군 방침 — 없으면 옛 야전 판 */
  scenario?: 'siege';
  policy?: DefensePolicy;
}

/** 기록의 공격자 진영 — 공성전은 언제나 남군이 친다 */
const ATTACKER: Side = 'P1';

/** 리플레이의 정찰이 서 있는 시간 — 양쪽 배치를 한 번 보여 주고 넘어간다 */
export const REPLAY_SCOUT_MS = 2_000;

/** 수 하나를 둔 뒤의 판 */
interface Frame {
  state: BattleState;
  events: BattleEvent[];
  /** 자동 재생의 한 통이 여기서 끝난다 */
  end: boolean;
  /** 전투 기록에 남는 줄 — 처음 물을 때 짓는다 */
  lines?: LogLine[];
}

/** 멈춘 화면 하나 — 그 수를 둔 뒤의 판 · 그 수의 이벤트 · 거기까지의 전투 기록 */
export interface StillFrame {
  state: BattleState;
  events: readonly BattleEvent[];
  lines: readonly LogLine[];
  history: readonly LogLine[];
}

/** 대결의 걸음 — 전투 기록에는 줄이 없지만 놓아 볼 한 수다 */
const DUEL_STEPS: ReadonlySet<BattleEvent['e']> = new Set(['challengeOffered', 'duelRound', 'duelEnded']);

export class ReplayTransport implements BattleTransport {
  readonly initial: BattleState;
  readonly humanSide = null;
  readonly viewSide: Side = 'P2';

  private frames: Frame[] = [];
  /** 지금 서 있는 판 */
  private at = 0;
  /** 배치를 마친 첫 판 — 한 수씩 되돌아가도 이 앞으로는 안 간다 */
  private first = 0;
  private inbox: ((msg: ServerMsg) => void) | null = null;
  private readonly intents: readonly Intent[];
  private next = 0;
  /** 기록을 다 뒀는데 판이 안 끝났다 */
  private stopped = false;
  /** 기록의 끝을 알렸는가 — 되돌아갔다가 다시 끝까지 가면 또 알린다 */
  private told = false;
  private readonly onExhausted: () => void;
  private readonly now: () => number;
  /** 정찰이 시작된 실시간 — 통마다 새로 재면 마감이 되살아난다(`LocalTransport`와 같은 규약) */
  private scoutAt: number | null = null;

  constructor(rec: DefenseReplay, onExhausted: () => void = () => {}, now: () => number = Date.now) {
    this.onExhausted = onExhausted;
    this.now = now;
    this.intents = rec.intents;
    // 판의 이름은 서버가 그 공성전을 연 이름과 같다(`meta`의 `aiBattleState`)
    this.initial = openReplay({
      matchId: `siege-${rec.seed}`, ...(rec.mode ? { mode: rec.mode } : {}), seed: rec.seed, humanSide: ATTACKER,
      rosters: rec.entries, deploy: rec.deploy.P1, aiDeploy: rec.deploy.P2,
      ...(rec.scenario ? { scenario: rec.scenario } : {}), ...(rec.policy ? { aiPolicy: rec.policy } : {}),
    });
    this.frames = [{ state: this.initial, events: [], end: true }];
  }

  /** 지금 상태 — 스모크가 「기록의 끝까지 갔다」를 서버 재생과 견준다 */
  get current(): BattleState { return this.frames[this.at]!.state; }
  /** 기록을 다 쓰고 그 끝에 서 있는가 */
  get exhausted(): boolean { return this.stopped && this.at === this.frames.length - 1; }

  // ── 한 수씩 놓아 보기 ────────────────────────────────────────

  /** 멈춘다 — **방금 둔 수**에 선다(연출이 돌던 수면 그 수를 둔 뒤). 시계만 흐르던 중이면 마지막 수로 */
  pause(): StillFrame {
    while (this.at > this.first && !this.isMove(this.at)) this.at -= 1;
    return this.still();
  }

  /** 다음 수. 더 없으면 `null` */
  forward(): StillFrame | null {
    const i = this.nextMove();
    if (i === null) return null;
    this.at = i;
    return this.still();
  }

  /** 이전 수 — 첫 수 앞은 싸움이 시작되기 전의 판이다. 더 없으면 `null` */
  back(): StillFrame | null {
    if (this.at <= this.first) return null;
    do this.at -= 1; while (this.at > this.first && !this.isMove(this.at));
    return this.still();
  }

  get canBack(): boolean { return this.at > this.first; }
  get canForward(): boolean { return this.nextMove() !== null; }

  private nextMove(): number | null {
    for (let i = this.at + 1; ; i++) {
      if (i >= this.frames.length && !this.grow()) return null;
      if (this.isMove(i)) return i;
    }
  }

  private linesOf(i: number): LogLine[] {
    const f = this.frames[i]!;
    return (f.lines ??= describeEvents(f.state, f.events));
  }

  private isMove(i: number): boolean {
    return this.linesOf(i).length > 0 || this.frames[i]!.events.some((ev) => DUEL_STEPS.has(ev.e));
  }

  private still(): StillFrame {
    this.told = false;
    const f = this.frames[this.at]!;
    const history: LogLine[] = [];
    for (let i = this.first; i <= this.at; i++) history.push(...this.linesOf(i));
    return { state: f.state, events: f.events, lines: this.linesOf(this.at), history };
  }

  // ── 판정 주체 ────────────────────────────────────────────────

  open(inbox: (msg: ServerMsg) => void): void {
    this.inbox = inbox;
    this.emit(this.initial, []);
    // 배치 — 수비군(AI)이 먼저 준비하고, 공격자는 기록대로 자리를 고친 뒤 준비한다(재생 검증과 같은 순서)
    if (this.current.phase === 'deploy') { this.run((s) => apply(s, other(ATTACKER), { t: 'ready' })); this.play(); }
    while (this.current.phase === 'deploy' && this.grow()) this.play();
    this.first = this.at;
  }

  send(): void { /* 사람이 없다 */ }

  ready(): void {
    if (!this.inbox) return;
    if (this.at === this.frames.length - 1 && !this.grow()) {
      if (this.stopped && !this.told) { this.told = true; this.onExhausted(); }
      return;
    }
    this.play();
  }

  close(): void { this.inbox = null; }

  /** 다음 한 통을 보낸다 — 서 있는 수의 다음부터 그 차례의 끝까지 */
  private play(): void {
    const events: BattleEvent[] = [];
    while (this.at < this.frames.length - 1) {
      this.at += 1;
      events.push(...this.frames[this.at]!.events);
      if (this.frames[this.at]!.end) break;
    }
    this.emit(this.current, events);
  }

  /** 쌓아 둔 판 뒤에 한 차례를 더 둔다. 판이 끝났거나 기록이 떨어졌으면 `false` */
  private grow(): boolean {
    const s = this.frames[this.frames.length - 1]!.state;
    if (this.stopped) return false;
    switch (s.phase) {
      case 'deploy': return this.growRecorded(s);
      case 'control': {
        const unit = s.activeUnit ? s.units[s.activeUnit] : undefined;
        if (!unit) return false;
        if (controllingSide(s, unit) === ATTACKER) return this.growRecorded(s);
        // 한 차례를 수마다 쪼개 담는다
        const steps: Frame[] = [];
        takeTurn(s, { duels: true, onStep: (r) => steps.push({ state: r.state, events: r.events, end: false }) });
        if (steps.length === 0) return false;
        steps[steps.length - 1]!.end = true;
        this.frames.push(...steps);
        return true;
      }
      // 일기토 · 설전 — 수비군(AI)은 할 수 있으면 바로 두고(답 · 도망), 아니면 기록의 다음 것(공격자의 패 · 마감) — 재생 검증과 같은 순서
      case 'duel': {
        const ai = duelAiIntent(s, other(ATTACKER));
        return ai ? this.run(() => apply(s, other(ATTACKER), ai)) : this.growRecorded(s);
      }
      case 'running': case 'scout': return this.run(() => advanceTime(s));
      default: return false;
    }
  }

  /** 공격자의 다음 수 — 없거나 지금 엔진이 안 받으면 거기가 기록의 끝이다 */
  private growRecorded(s: BattleState): boolean {
    const intent = this.intents[this.next];
    // 카운트 끝은 기록에 「마감이 왔다」만 있다 — 패는 여기서 다시 뽑는다(`replayLocalMatch`와 같다)
    if (intent?.t === 'duelReveal' && s.phase === 'duel' && s.duel?.step === 'round') {
      this.next += 1;
      return this.run(() => revealWithSeed(s));
    }
    if (!intent || !validate(s, ATTACKER, intent).ok) {
      this.stopped = true;
      return false;
    }
    this.next += 1;
    return this.run(() => apply(s, ATTACKER, intent));
  }

  private run(step: (s: BattleState) => { state: BattleState; events: BattleEvent[] }): true {
    const r = step(this.frames[this.frames.length - 1]!.state);
    this.frames.push({ state: r.state, events: r.events, end: true });
    return true;
  }

  private emit(state: BattleState, events: BattleEvent[]): void {
    let deadlineInMs: number | null = null;
    if (state.phase === 'scout') {
      this.scoutAt ??= this.now();
      deadlineInMs = Math.max(0, REPLAY_SCOUT_MS - (this.now() - this.scoutAt));
    }
    this.inbox?.({ t: 'sync', state: toWire(state, null), events, deadlineInMs });
  }
}

const other = (s: Side): Side => (s === 'P1' ? 'P2' : 'P1');
