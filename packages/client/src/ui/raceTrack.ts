/**
 * 순서 트랙 — 정보 줄과 판 사이 (전투 화면 개편 2, 2026-12-02 기획자 · `docs/전투UI개편2/설계.md`)
 *
 * ```
 *  │결승│                1일          2일          3일│
 *  │ ♞  │      ♜                ♝                    │   ← 적군 줄
 *  │    │   ♛         ♚                        ♟     │   ← 아군 줄
 *   10%                                         90%
 * ```
 *
 * 장수가 오른쪽에서 왼쪽으로 달린다 — **남은 WT가 곧 결승선까지의 거리**다. 왼쪽 10%가 결승선(WT 0),
 * 오른쪽 10% 지점이 축의 끝이다. 결승선에 닿은 장수가 차례를 쥐고, 차례를 마치면 제 WT 자리(오른쪽)로 되돌아간다.
 *
 * **축은 경주마다 다시 잡는다** (6차, 2026-12-03 기획자) — 한 차례는 세 걸음이다.
 * 1. **준비**(`prep`) — 다음 차례까지 남은 거리(`lag`)를 보고 축을 0.2 · 1 · 2 · 3일 중 하나로 벌린다(`spanFor`). 그동안 시계를 붙든다
 *    (씬이 `wantsHold`를 보고 `hold`). 이미 그 축이면(0.2일 안의 차이) 곧장 달린다.
 * 2. **경주**(`race`) — 시계가 흐르며 모두 같은 빠르기로 다가와 첫 주자가 결승선에 닿을 때 함께 멈춘다.
 * 3. **도착**(`arrived`) — 축을 0.2일로 당기고(결승선 판독), 도착한 기물에 금빛 네온이 두 번 깜빡인 뒤 켜진 채로 남는다(`NEON_MS`).
 *    둘 다 끝나면 `settled` — 씬이 그제야 카메라를 그 장수에게 보내고 평상 동작을 띄운다.
 *
 * 기물의 자리는 **WT로 들고 매 프레임 축으로 다시 잰다** — 축이 움직이는 동안 눈금과 기물이 한 몸으로 움직인다(예전엔 기물이 따로 놀았다).
 * 축 너머(WT > 축)의 기물은 오른쪽 가장자리에 **금테 원**으로 선다(`data-off`) — 「판 밖에서 다가오는 중」.
 *
 * - 남은 WT는 **화면 시각으로** 잰다 — `unit.wt + (state.time − displayTime)`. `advanceTime()`은 다음 제어권까지 한 번에
 *   뛰므로, 안 그러면 기물이 순간이동한다(옛 순서 판과 같은 보정).
 * - **연출이 도는 동안(`busy`)은 멈춘다** — 엔진은 행동과 함께 WT를 이미 되돌려 두지만, 화면에서는 그 사이가 「방금 차례인
 *   장수의 연출」이다. 끝나면 그 장수가 오른쪽으로 되돌아간다(그 걸음만 미끄러지게 — `rt-back`).
 * - 시간이 흘러 앞으로 나아가는 동안은 **좌우로 뒤뚱거리며** 걷는다(`data-run` → CSS `rt-waddle`, 2차).
 * - 기물 아이콘이다(2026-12-02 기획자 — 미니 캐릭터가 작으면 기물). 적군 줄 · 아군 줄로 갈라 서고, 한 줄 안에서 겹치면
 *   아래위로 엇갈린다.
 * - **기물마다 오른쪽 아래에 순서 공**(`ui/numbers/{n}.png` ← `battle_numbers`, 2026-12-02 기획자 2차) — 결승선에 가까운 순서
 *   1 · 2 · 3 …(지금 차례가 1). 트랙에 **그려진 자리** 순서라 연출 중에 멈춰 선 동안은 공도 그대로다.
 * - 누르면 카메라가 그 장수에게 가고 장수 팝업이 뜬다(옛 순서 판의 줄과 같은 길 — 판정은 씬, `on.focus`).
 *
 * **판정은 하지 않는다.** 엔진이 낸 WT를 그대로 그린다.
 */

import { combatantById } from '@samchess/data';
import type { BattleState, Side, UnitId } from '@samchess/rules';
import { currentLang, t } from '../i18n/index.ts';
import { pickOfficerName } from '../i18n/story.ts';
import { pieceIcon } from './pieceIcon.ts';

/** 가장 넓은 축의 WT — 3일 (2026-12-02 기획자) */
export const RACE_WT_MAX = 300;
/** 결승선 판독 축 — 0.2일(WT 20) (6차, 2026-12-03 기획자) */
export const RACE_WT_ZOOM = 20;
/** 경주 축 — 남은 거리가 이 안이면 이 축으로 달린다(0.2일 · 1일 · 2일, 그 너머는 3일) */
const RACE_SPANS = [RACE_WT_ZOOM, 100, 200] as const;
/** 축이 목표로 다가가는 빠르기 — 초당 남은 거리(로그)의 이만큼을 줄인다. 약 0.6초에 닿는다 */
const ZOOM_PER_SEC = 7;
/** 판독 눈금 — 0.1 · 0.2일 (축이 0.5일보다 당겨졌을 때 흐려지며 나타난다) */
const FINE_DAYS = [0.1, 0.2];
/** 축을 벌리거나 당긴 뒤 그 축에 머무는 시간(ms) — 전환이 숨 돌릴 틈 없이 이어지지 않게 (2026-12-03 기획자) */
const DWELL_MS = 500;
/**
 * 경주의 빠르기 — 축 끝에서 결승선까지(폭 80%)를 이만큼(초)에 달린다. 축이 3일이면 실시간(1일 = 1초)보다 빠를 수 없어 3초다.
 * 시계는 늘 하루에 1초로 흘렀는데, 0.2일 축에서는 그러면 폭 전체를 0.2초에 지나 「순식간」이었다 (튜토리얼 감녕의 둘째 차례)
 */
const CROSS_SEC = 2;
/** 도착 네온 — 두 번 깜빡이고 켜진 채로(`style.css`의 `rt-neon`과 같은 길이) */
const NEON_MS = 1250;
/** 결승선 · 기준점의 자리 — 폭의 비율 */
const FINISH = 0.1;
const FAR = 0.9;
/** 축 너머 기물이 서는 자리 — 오른쪽 가장자리. 축 끝에서 여기까지는 같은 눈금으로 이어져 들어올 때 튀지 않는다 */
const OFF_X = 0.955;

/** 남은 거리에 맞는 경주 축 */
function spanFor(lag: number): number {
  return RACE_SPANS.find((s) => lag <= s) ?? RACE_WT_MAX;
}
/** 되돌아가는 걸음으로 볼 만큼 오른쪽으로 뛴 거리 — 폭의 비율 */
const BACK_JUMP = 0.04;
/** 되돌아가는 걸음의 길이(ms) — `style.css`의 `.rt-runner.rt-back`과 같은 값 */
const BACK_MS = 500;

export interface RaceTrackHooks {
  focus(unitId: UnitId): void;
}

interface Runner { el: HTMLElement; x: number; wt: number; ball: HTMLImageElement; rank: number; movedAt: number; }

/** 마지막으로 앞으로 나아간 뒤 이만큼(ms)은 걷는 중으로 본다 — 프레임 사이에 안 움직인 한두 번에 뒤뚱이 끊기지 않게 */
const RUN_HOLD_MS = 250;

/** 순서 공 그림이 있는 수 — 5 대 5의 열 명 */
const BALLS = 10;

export class RaceTrack {
  private readonly lane: HTMLElement;
  private readonly runners = new Map<UnitId, Runner>();
  private lang = '';
  private readonly marks: HTMLElement[] = [];
  private readonly fine: HTMLElement[] = [];
  /** 지금 축의 오른쪽 끝 WT — 0.2 ~ 3일 사이를 오간다 */
  private span = RACE_WT_MAX;
  private spanTarget = RACE_WT_MAX;
  private lastFrame = 0;
  /** 한 차례의 걸음 — 머리말 참조 */
  private step: 'idle' | 'prep' | 'race' | 'arrived' = 'idle';
  /** 결승선에 닿은 장수 · 닿은 시각(화면 시계) — 네온은 이 장수에게(엔진의 `activeUnit`은 연출 중에 이미 다음 장수다) */
  private arrivedUnit: UnitId | null = null;
  private arrivedAt = 0;
  /** 축이 목표에 닿은 시각(화면 시계) — 거기서 `DWELL_MS` 머문다 */
  private reachedAt = 0;

  constructor(
    private readonly root: HTMLElement,
    private readonly view: Side,
    private readonly on: RaceTrackHooks,
  ) {
    root.replaceChildren();
    const finish = document.createElement('div');
    finish.className = 'rt-finish';
    finish.style.left = pct(FINISH);
    root.append(finish);
    for (const day of [1, 2, 3]) {
      const m = document.createElement('div');
      m.className = 'rt-mark';
      m.dataset.day = String(day);
      m.style.left = pct(xOf(day * 100));
      root.append(m);
      this.marks.push(m);
    }
    for (const day of FINE_DAYS) {
      const m = document.createElement('div');
      m.className = 'rt-mark rt-fine';
      m.dataset.day = String(day);
      root.append(m);
      this.fine.push(m);
    }
    this.lane = document.createElement('div');
    this.lane.className = 'rt-lane';
    root.append(this.lane);
  }

  /**
   * 멈춘 장면 (2026-12-17, 다시 보기의 한 수씩 놓아 보기) — 경주 없이 모두를 제자리로 세우고(축은 대부분이 드는 가장 좁은 것), 그 수를 둔 장수에게 네온을 준다.
   * `undefined`면 다시 달린다.
   */
  still(unit: UnitId | null | undefined): void {
    this.held = unit !== undefined;
    this.step = 'idle';
    this.arrivedUnit = unit ?? null;
  }
  private held = false;

  /** 매 프레임 불린다 */
  refresh(state: BattleState, displayTime: number, busy: boolean, focused: UnitId | null): void {
    const lang = currentLang();
    if (lang !== this.lang) {
      this.lang = lang;
      for (const m of this.marks) m.textContent = t('hud.info.dayNum', { days: m.dataset.day! });
      // 판독 눈금은 첫 눈금만 「0.1일」, 나머지는 숫자만(5차, 2026-12-03 기획자) — 다섯 개가 다 단위를 달면 빽빽하다
      this.fine.forEach((m, i) => { m.textContent = i === 0 ? t('hud.info.dayNum', { days: m.dataset.day! }) : m.dataset.day!; });
    }
    const lag = Math.max(0, state.time - displayTime);
    const frameNow = performance.now();
    // 걸음 — 시계가 뒤쫓아야 하면 경주(준비부터), 따라잡았고 차례가 있으면 도착
    if (this.held) {
      // 멈춘 장면 — 걸음이 없다. 열에 여덟이 드는 축으로 — 3일 축에서는 기물이 결승선에 뭉쳐 차례를 못 읽는다
      const wts = Object.values(state.units).filter((x) => x.alive).map((x) => x.wt).sort((a, b) => a - b);
      this.span = this.spanTarget = Math.max(100, spanFor(wts[Math.ceil(wts.length * 0.8) - 1] ?? RACE_WT_MAX));
    } else if (lag > 0) {
      // 새 경주는 앞 장수의 연출이 다 끝난 뒤에 연다 — 그동안은 도착 장면(네온 · 0.2일 축) 그대로
      // 다음 차례가 정해진 통이어야 한다 — 차례를 마친 직후 잠깐 「차례 없음 · 1 남음」 통이 지나가는데 거기서 열면 축을 그 1로 잡는다
      if ((this.step === 'idle' || this.step === 'arrived') && !busy && state.activeUnit) {
        this.spanTarget = spanFor(lag);
        this.step = this.span === this.spanTarget ? 'race' : 'prep';
        this.arrivedUnit = null;
      }
    } else if (state.activeUnit && (this.step !== 'arrived' || (state.activeUnit !== this.arrivedUnit && !busy))) {
      // 같은 시각에 차례가 이어지면(시계가 안 흐른다) 경주 없이 다음 장수가 도착한다
      this.step = 'arrived';
      this.arrivedUnit = state.activeUnit;
      this.arrivedAt = frameNow;
      this.spanTarget = RACE_WT_ZOOM;
    }
    const dt = this.lastFrame ? Math.min(100, frameNow - this.lastFrame) / 1000 : 0;
    this.lastFrame = frameNow;
    const zooming = this.span !== this.spanTarget;
    if (zooming) {
      const k = Math.min(1, dt * ZOOM_PER_SEC);
      const next = Math.exp(Math.log(this.span) + (Math.log(this.spanTarget) - Math.log(this.span)) * k);
      this.span = Math.abs(Math.log(next / this.spanTarget)) < 0.01 ? this.spanTarget : next;
      if (this.span === this.spanTarget) this.reachedAt = frameNow;
    }
    // 벌린 축에 0.5초 머문 뒤 출발한다
    if (this.step === 'prep' && this.span === this.spanTarget && frameNow - this.reachedAt >= DWELL_MS) this.step = 'race';
    const span = this.span;
    for (const m of this.marks) {
      const x = xOf(Number(m.dataset.day) * 100, span);
      m.style.left = pct(x);
      m.hidden = x > FAR + 1e-3;
    }
    // 판독 눈금은 축이 0.5일보다 당겨졌을 때부터 흐려지며 나타난다
    const fineOn = Math.max(0, Math.min(1, (50 - span) / 25));
    for (const m of this.fine) {
      const x = xOf(Number(m.dataset.day) * 100, span);
      m.style.left = pct(x);
      m.style.opacity = String(fineOn);
      m.hidden = fineOn === 0 || x > FAR + 1e-3;
    }
    const alive = Object.values(state.units).filter((u) => u.alive);
    const ids = new Set(alive.map((u) => u.id as UnitId));
    for (const [id, r] of this.runners) if (!ids.has(id)) { r.el.remove(); this.runners.delete(id); }

    const width = this.root.clientWidth || 1;
    const iconW = (this.lane.firstElementChild as HTMLElement | null)?.offsetWidth ?? 0;
    const gap = iconW / width;
    const placed: Record<'mine' | 'foe', number[][]> = { mine: [[], []], foe: [[], []] };

    // 연출이 도는 동안은 그 자리에 선다(WT를 붙든다) — 축을 벌리는 준비 중에는 씬이 시계를 붙드느라 `busy`이지만 기물은 축을 따라간다
    const freeze = busy && this.step !== 'prep';
    const order = alive.map((u) => {
      // 지금 차례도 **제자리에서 달려 들어온다** — 엔진은 그 장수의 WT를 이미 0으로 두므로 남은 거리는 시계가 뒤쫓는 몫(`lag`)이다.
      // 예전엔 0에 바로 세워 첫 주자만 결승선으로 순간이동했다(5차, 2026-12-03 기획자). 모두 같은 빠르기라 함께 닿아 함께 멈춘다
      const live = (u.id === state.activeUnit ? 0 : u.wt) + lag;
      const wt = freeze ? (this.runners.get(u.id as UnitId)?.wt ?? live) : live;
      return { u, wt, x: Math.min(OFF_X, xOf(wt, span)) };
    }).sort((a, b) => a.x - b.x);

    for (const { u, wt, x } of order) {
      const id = u.id as UnitId;
      const mine = u.side === this.view;
      let r = this.runners.get(id);
      if (!r) {
        const el = document.createElement('button');
        el.className = 'rt-runner';
        el.dataset.unit = id;
        el.dataset.side = mine ? 'mine' : 'foe';
        const o = combatantById.get(u.officer);
        el.title = o ? pickOfficerName(o) : u.officer;
        el.append(pieceIcon(u.piece, mine));
        const ball = document.createElement('img');
        ball.className = 'rt-ball';
        ball.alt = '';
        ball.draggable = false;
        el.append(ball);
        el.addEventListener('click', () => this.on.focus(id));
        this.lane.append(el);
        r = { el, x, wt, ball, rank: 0, movedAt: -Infinity };
        this.runners.set(id, r);
      }
      // 축을 당기는 동안 오른쪽으로 밀리는 것은 되돌아가는 걸음이 아니다
      if (!zooming && !this.held && x - r.x > BACK_JUMP) {
        r.el.classList.remove('rt-back');
        void r.el.offsetWidth;
        r.el.classList.add('rt-back');
        const el = r.el;
        setTimeout(() => el.classList.remove('rt-back'), BACK_MS);
      }
      // 뒤뚱 — 결승선 쪽으로 나아가는 동안만(2차, 2026-12-02 기획자). 시계는 화면의 것이다(엔진 밖)
      const now = performance.now();
      if (!zooming && !this.held && x < r.x - 1e-5) r.movedAt = now;
      r.el.dataset.run = now - r.movedAt < RUN_HOLD_MS ? '1' : '0';
      r.x = x;
      r.wt = wt;
      // 겹치면 아래위로 엇갈린다 — 같은 진영 줄에서 앞서 둔 것과 아이콘 폭보다 가까우면 다른 칸으로
      const rows = placed[mine ? 'mine' : 'foe'];
      const near = (row: number[]): boolean => row.some((p) => Math.abs(p - x) < gap * .8);
      const sub = !near(rows[0]!) ? 0 : !near(rows[1]!) ? 1 : 0;
      rows[sub]!.push(x);
      r.el.style.left = pct(x);
      r.el.dataset.row = `${mine ? 'mine' : 'foe'}${sub}`;
      // 네온 — 결승선에 닿은 장수(두 번 깜빡인 뒤 켜진 채로, CSS `rt-neon`)
      r.el.dataset.active = id === this.arrivedUnit ? '1' : '0';
      r.el.dataset.off = wt > span + 1e-6 ? '1' : '0';
      r.el.classList.toggle('focused', focused === id);
    }

    // 순서 공 — 그려진 자리 순서(지금 차례가 언제나 1)
    [...this.runners.values()]
      .sort((a, b) => (a.el.dataset.active === '1' ? -1 : b.el.dataset.active === '1' ? 1 : a.wt - b.wt))
      .forEach((r, i) => {
        const n = i + 1;
        if (r.rank === n) return;
        r.rank = n;
        r.el.dataset.rank = String(n);
        r.ball.hidden = n > BALLS;
        if (n <= BALLS) r.ball.src = `ui/numbers/${n}.png`;
      });
  }

  /** 도착 장면(0.2일로 당기기 · 네온 두 번)이 끝났는가 — 씬이 그 뒤에 카메라를 그 장수에게 보내고 평상 동작을 띄운다 */
  get settled(): boolean {
    const now = performance.now();
    return this.step === 'arrived' && this.span === this.spanTarget
      && now - this.reachedAt >= DWELL_MS && now - this.arrivedAt >= NEON_MS;
  }

  /** 화면 시계의 배율 — 경주 중에만 축에 맞춰 늦춘다(`CROSS_SEC`). 씬이 `Playback.timeScale`에 넣는다 */
  get pace(): number {
    return this.step === 'race' ? Math.min(1, this.span / (100 * CROSS_SEC)) : 1;
  }

  /** 경주 전에 축을 벌리는 중인가 — 그동안 씬이 시계를 붙든다(기물이 축이 다 벌어진 뒤에 출발한다) */
  get wantsHold(): boolean { return this.step === 'prep'; }

  /** 지금 걸음 · 축 — 확인 도구가 순서(준비 → 경주 → 도착)를 잰다 */
  debugStep(): { step: string; span: number; arrived: string | null } {
    return { step: this.step, span: Math.round(this.span * 10) / 10, arrived: this.arrivedUnit };
  }

  /** 트랙이 실제로 그린 것 — 확인 도구가 엔진의 WT와 맞춘다 */
  debugRunners(): { unit: string; x: number }[] {
    return [...this.runners].map(([unit, r]) => ({ unit, x: r.x }));
  }
}

/** 남은 WT → 폭의 비율. 축 너머는 `FAR`를 넘는다(그리는 쪽이 `OFF_X`에서 멈춘다) */
function xOf(wt: number, span = RACE_WT_MAX): number {
  return FINISH + (FAR - FINISH) * (Math.max(0, wt) / span);
}

function pct(x: number): string {
  return `${(x * 100).toFixed(3)}%`;
}
