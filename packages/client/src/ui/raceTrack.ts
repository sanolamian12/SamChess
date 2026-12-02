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
 * 오른쪽 10% 지점이 **WT 300(3일)**이다. 300을 넘는 장수는 화면 밖에 있다(오른쪽 끝 너머로 잘린다 —
 * 같은 눈금으로 그대로 그려 두면 줄어드는 순간 저절로 들어온다). 결승선에 닿은 장수가 차례를 쥐고,
 * 차례를 마치면 제 WT 자리(오른쪽)로 되돌아간다.
 *
 * - 남은 WT는 **화면 시각으로** 잰다 — `unit.wt + (state.time − displayTime)`. `advanceTime()`은 다음 제어권까지 한 번에
 *   뛰므로, 안 그러면 기물이 순간이동한다(옛 순서 판과 같은 보정).
 * - **연출이 도는 동안(`busy`)은 멈춘다** — 엔진은 행동과 함께 WT를 이미 되돌려 두지만, 화면에서는 그 사이가 「방금 차례인
 *   장수의 연출」이다. 끝나면 그 장수가 오른쪽으로 되돌아간다(그 걸음만 미끄러지게 — `rt-back`).
 * - 기물 아이콘이다(2026-12-02 기획자 — 미니 캐릭터가 작으면 기물). 적군 줄 · 아군 줄로 갈라 서고, 한 줄 안에서 겹치면
 *   아래위로 엇갈린다.
 * - 누르면 카메라가 그 장수에게 가고 장수 팝업이 뜬다(옛 순서 판의 줄과 같은 길 — 판정은 씬, `on.focus`).
 *
 * **판정은 하지 않는다.** 엔진이 낸 WT를 그대로 그린다.
 */

import { combatantById } from '@samchess/data';
import type { BattleState, Side, UnitId } from '@samchess/rules';
import { currentLang, t } from '../i18n/index.ts';
import { pickOfficerName } from '../i18n/story.ts';
import { pieceIcon } from './pieceIcon.ts';

/** 오른쪽 기준점의 WT — 이 너머는 화면 밖 (2026-12-02 기획자 「3일」) */
export const RACE_WT_MAX = 300;
/** 결승선 · 기준점의 자리 — 폭의 비율 */
const FINISH = 0.1;
const FAR = 0.9;
/** 되돌아가는 걸음으로 볼 만큼 오른쪽으로 뛴 거리 — 폭의 비율 */
const BACK_JUMP = 0.04;
/** 되돌아가는 걸음의 길이(ms) — `style.css`의 `.rt-runner.rt-back`과 같은 값 */
const BACK_MS = 500;

export interface RaceTrackHooks {
  focus(unitId: UnitId): void;
}

interface Runner { el: HTMLElement; x: number; }

export class RaceTrack {
  private readonly lane: HTMLElement;
  private readonly runners = new Map<UnitId, Runner>();
  private lang = '';
  private readonly marks: HTMLElement[] = [];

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
    this.lane = document.createElement('div');
    this.lane.className = 'rt-lane';
    root.append(this.lane);
  }

  /** 매 프레임 불린다 */
  refresh(state: BattleState, displayTime: number, busy: boolean, focused: UnitId | null): void {
    const lang = currentLang();
    if (lang !== this.lang) {
      this.lang = lang;
      for (const m of this.marks) m.textContent = t('hud.info.dayNum', { days: m.dataset.day! });
    }
    const alive = Object.values(state.units).filter((u) => u.alive);
    const ids = new Set(alive.map((u) => u.id as UnitId));
    for (const [id, r] of this.runners) if (!ids.has(id)) { r.el.remove(); this.runners.delete(id); }

    const lag = Math.max(0, state.time - displayTime);
    const width = this.root.clientWidth || 1;
    const iconW = (this.lane.firstElementChild as HTMLElement | null)?.offsetWidth ?? 0;
    const gap = iconW / width;
    const placed: Record<'mine' | 'foe', number[][]> = { mine: [[], []], foe: [[], []] };

    const order = alive.map((u) => {
      const wt = u.id === state.activeUnit ? 0 : u.wt + lag;
      return { u, x: xOf(wt) };
    }).sort((a, b) => a.x - b.x);

    for (const { u, x: target } of order) {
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
        el.addEventListener('click', () => this.on.focus(id));
        this.lane.append(el);
        r = { el, x: target };
        this.runners.set(id, r);
      }
      // 연출 중에는 그 자리에 선다 — 끝나면 따라잡는다
      const x = busy ? r.x : target;
      if (x - r.x > BACK_JUMP) {
        r.el.classList.remove('rt-back');
        void r.el.offsetWidth;
        r.el.classList.add('rt-back');
        const el = r.el;
        setTimeout(() => el.classList.remove('rt-back'), BACK_MS);
      }
      r.x = x;
      // 겹치면 아래위로 엇갈린다 — 같은 진영 줄에서 앞서 둔 것과 아이콘 폭보다 가까우면 다른 칸으로
      const rows = placed[mine ? 'mine' : 'foe'];
      const near = (row: number[]): boolean => row.some((p) => Math.abs(p - x) < gap * .8);
      const sub = !near(rows[0]!) ? 0 : !near(rows[1]!) ? 1 : 0;
      rows[sub]!.push(x);
      r.el.style.left = pct(x);
      r.el.dataset.row = `${mine ? 'mine' : 'foe'}${sub}`;
      r.el.dataset.active = id === state.activeUnit ? '1' : '0';
      r.el.dataset.off = x > 1 ? '1' : '0';
      r.el.classList.toggle('focused', focused === id);
    }
  }

  /** 트랙이 실제로 그린 것 — 확인 도구가 엔진의 WT와 맞춘다 */
  debugRunners(): { unit: string; x: number }[] {
    return [...this.runners].map(([unit, r]) => ({ unit, x: r.x }));
  }
}

/** 남은 WT → 폭의 비율. 300 너머는 1을 넘어 잘린다 */
function xOf(wt: number): number {
  return FINISH + (FAR - FINISH) * (Math.max(0, wt) / RACE_WT_MAX);
}

function pct(x: number): string {
  return `${(x * 100).toFixed(3)}%`;
}
