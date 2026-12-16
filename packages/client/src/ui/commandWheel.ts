/**
 * 명령 돌림판 — 지금 차례인 내 장수 밑 한 칸 (전투 화면 개편 2 · 3단계, 2026-12-02 기획자 · `docs/전투UI개편2/설계.md`)
 *
 * ```
 *          [장수]
 *     〈  [ 명령 심볼 ]  〉      ← 〉 = 다음 · 〈 = 이전 (돌아간다)
 * ```
 *
 * - **순서**: [고유기술] [일기토/설전] 이동 · 공격 · 책략 · 아이템 · 명상 · 대기 · 되돌리기. 앞 둘은 **쓸 수 있을 때만** 맨 앞에 선다.
 *   나머지 일곱은 늘 서고, 지금 못 쓰는 것은 흐리게 선다(눌러도 아무 일 없다).
 * - **[되돌리기]**(2026-12-16 기획자 — 이동 확정 창을 갈음)는 이동 직후에만 켜지고, **먼저 보여 주는 명령으로는 안 뽑힌다**.
 * - **처음 보여 줄 명령** (차례가 오거나 · 이동 · 행동으로 차례의 걸음이 바뀔 때마다 다시 고른다):
 *   고유기술 → 일기토/설전 → (공격 범위 안에 적) 공격 → (실제로 걸 수 있는 책략) 책략 → 이동 → 켜진 첫 명령.
 *   책략은 **8방향(둘레 한 칸) 안의 적 · 아군에게 실제로 걸 수 있는 책략이 있을 때만**이다(2026-12-02 기획자) — 엔진이 낸 후보
 *   (`castCandidates`)에 둘레 한 칸의 다른 장수가 있는가. 대상 없는 책략(자기 강화 · 칸 겨누기)만 있으면 해당하지 않는다.
 * - **돌리면 심볼만 바뀌고, 가운데를 눌러야 그 명령에 들어간다** (4차, 2026-12-02 기획자 — 처음엔 이동 · 공격이 돌리는 순간
 *   범위를 깔았다). 이동 · 공격은 범위가 깔리고, 책략 · 아이템은 목록, 명상 · 대기는 확인,
 *   고유기술은 조준(없으면 곧장 시전), 일기토 · 설전은 상대 고르기 · 확인.
 * - **명령에 들어가 있는 동안(이동 · 공격 · 책략 …)은 돌림판이 숨는다** (4차) — 물리는 길은 물음 팝업의 [취소]다.
 *   돌림판은 흐름이 명령 선택(`menu`)에 있을 때만 선다. 이동 뒤 자동 [공격] · [대기](`CommandFlow.autoWait`)도 그래서 숨는다.
 * - 심볼은 3초마다 광택이 스치고, 꺾쇠는 바깥으로 살짝 튕긴다(CSS `cw-*`).
 *
 * **판정은 하지 않는다.** 켜짐 · 후보는 엔진(`CommandFlow.commands` ← `commandsFor`)이 낸다. 자리는 씬이 매 프레임 알려 준다(`place`).
 */

import { castCandidates } from '@samchess/rules';
import type { BattleState, Commands, Intent, Side, TacticId, UnitId } from '@samchess/rules';
import type { PlaybackPhase } from '../battle/playback.ts';
import { currentLang, t } from '../i18n/index.ts';
import type { Command, CommandFlow } from './commandFlow.ts';
import { gameIconEl } from './gameIcon.ts';

export type WheelItem = 'unique' | 'duel' | 'debate' | Command;

/** 늘 서는 일곱 — 이 순서로 돈다 (2026-12-02 기획자 · [되돌리기]는 2026-12-16) */
const BASE: readonly Command[] = ['move', 'attack', 'castTactic', 'useItem', 'meditate', 'endTurn', 'undoMove'];

const LABEL: Record<WheelItem, Parameters<typeof t>[0]> = {
  unique: 'sk.title', duel: 'duel.kind.duel', debate: 'duel.kind.debate',
  move: 'cmd.move', attack: 'cmd.attack', castTactic: 'cmd.castTactic', useItem: 'cmd.useItem',
  meditate: 'cmd.meditate', endTurn: 'cmd.endTurn', undoMove: 'cmd.undoMove',
};

export interface CommandWheelHooks {
  /** 흐름이 바뀌었다 — 판의 하이라이트를 다시 칠한다 */
  redraw(): void;
  /** 의도를 낸다(고유기술을 조준 없이 곧장 쏠 때 · [되돌리기]). `null`이면 다시 칠하기만 */
  submit(intent: Intent | null): void;
}

export class CommandWheel {
  private readonly sym: HTMLButtonElement;
  private items: WheelItem[] = [];
  private chosen: WheelItem | null = null;
  private turnKey = '';
  private drawn = '';
  private state: BattleState | null = null;
  private side: Side | null = null;

  constructor(
    private readonly root: HTMLElement,
    private readonly flow: CommandFlow,
    private readonly on: CommandWheelHooks,
  ) {
    root.replaceChildren();
    root.hidden = true;
    const prev = button('cw-arrow cw-prev', 'prev');
    prev.setAttribute('aria-label', '◀');
    prev.addEventListener('click', () => this.turn(-1));
    this.sym = button('cw-sym', 'select');
    this.sym.addEventListener('click', () => this.select());
    const next = button('cw-arrow cw-next', 'next');
    next.setAttribute('aria-label', '▶');
    next.addEventListener('click', () => this.turn(1));
    root.append(prev, this.sym, next);
  }

  /** 지금 보여 주는 명령 — 확인 도구가 읽는다 */
  get current(): WheelItem | null { return this.root.hidden ? null : this.shown(); }

  /** 매 프레임 — 무엇을 보여 줄지 */
  refresh(state: BattleState, side: Side | null, phase: PlaybackPhase, busy: boolean): void {
    this.state = state;
    this.side = side;
    // 튜토리얼 안내 창이 떠 있다(켠 명령이 하나도 없는 잠금) — 누를 것이 없으니 돌림판도 안 선다
    const lim = this.flow.limit;
    // 단계가 끝나 다음 안내를 기다리는 틈(`spent`)에도 안 선다 — 이동을 마친 순간 지난 잠금으로 번쩍였다(관우 판)
    // 「적이 없군.」이라 말하는 동안(`none`)은 자리에 선 채 흐려졌다가 돌아온다 — 누를 수는 없다 (2026-12-16 기획자, CSS `data-faded`)
    const step = this.flow.step.k;
    const c = phase === 'awaitingInput' && !busy && state.activeUnit && (step === 'menu' || step === 'none') && !(lim && lim.allow.size === 0)
      && !this.flow.spent(state)
      ? this.flow.commands(state, side) : null;
    this.root.hidden = !c;
    if (!c) return;
    this.root.toggleAttribute('data-faded', step === 'none');
    // 튜토리얼 안내가 명령 하나만 켰으면 그 명령에 고정한다 — 꺾쇠를 감춘다(2026-12-03 기획자, 「공격 매뉴로 고정」)
    this.root.toggleAttribute('data-fixed', !!lim && lim.allow.size === 1);

    const items: WheelItem[] = [];
    if (c.unique) items.push('unique');
    if (c.duel) items.push('duel');
    if (c.debate) items.push('debate');
    items.push(...BASE);
    this.items = items;

    // 튜토리얼 잠금이 바뀌어도(안내를 닫았다 · 다음 단계) 첫 명령을 다시 고른다 — 안 그러면 안내 창이 떠 있던 동안 고른
    // 흐린 [대기]에 멈춰, 대본이 켠 명령을 사람이 돌려 찾아야 했다(2026-12-03)
    // 켠 명령으로 할 것이 없어 [대기]가 비상구로 열렸으면 거기 선다 — 고정된 돌림판은 꺾쇠가 없어 사람이 돌릴 수 없다
    const escape = this.flow.escaping(state, side);
    const key = `${state.activeUnit}|${state.time}|${JSON.stringify(state.activeTurn)}|${lim ? [...lim.allow].join(',') : '-'}|${escape}`;
    if (key !== this.turnKey || !this.chosen || !items.includes(this.chosen)) {
      this.turnKey = key;
      this.chosen = escape ? 'endTurn' : c.unique ? 'unique' : c.duel ? 'duel' : c.debate ? 'debate'
        : c.attack ? 'attack' : this.tacticNearby(state, side, c) ? 'castTactic' : c.move ? 'move'
          : BASE.find((k) => this.enabled(k)) ?? 'endTurn';
    }
    const item = this.shown();
    const on = this.enabled(item);
    const draw = `${item}|${on}|${currentLang()}`;
    if (draw === this.drawn) return;
    this.drawn = draw;
    this.sym.dataset.item = item;
    this.root.dataset.item = item;
    this.sym.classList.toggle('off', !on);
    const name = t(LABEL[item]);
    this.sym.title = name;
    this.sym.setAttribute('aria-label', name);
    const ic = item === 'unique' ? gameIconEl('cmd-unique', name)
      : item === 'duel' ? gameIconEl('cmd-duel', name)
        : item === 'debate' ? gameIconEl('cmd-debate', name)
          : Object.assign(document.createElement('span'), { className: 'cw-ic' });
    // [되돌리기]만 나무 원반 그림이 없다 — 금테 원 안에 되감기 그림을 얹는다(CSS `.cw-ic[data-ring]`)
    if (item === 'undoMove') { ic.dataset.ring = ''; ic.append(Object.assign(document.createElement('img'), { src: 'icons/mark/mk-replay.png', alt: '' })); }
    else if (ic.className === 'cw-ic') ic.style.backgroundImage = `url(ui/cmd/${item}.png)`;
    this.sym.replaceChildren(ic);
  }

  /**
   * 자리 — 장수 칸의 아래 끝(판 위 픽셀, `#board` 기준). 씬이 카메라를 옮긴 뒤 매 프레임 부른다.
   * `null`이면 장수가 화면 밖이다.
   */
  place(at: { x: number; y: number } | null): void {
    if (this.root.hidden) return;
    this.root.style.visibility = at ? '' : 'hidden';
    if (!at) return;
    this.root.style.left = `${at.x.toFixed(1)}px`;
    this.root.style.top = `${at.y.toFixed(1)}px`;
  }

  /** 둘레 한 칸(8방향)의 다른 장수에게 지금 걸 수 있는 책략이 있는가 — 후보는 엔진이 낸다 */
  private tacticNearby(state: BattleState, side: Side | null, c: Commands): boolean {
    const me = state.activeUnit ? state.units[state.activeUnit] : undefined;
    if (!me || !side || !c.castTactic) return false;
    return Object.entries(c.tactics).some(([id, ok]) => ok
      && castCandidates(state, side, me.id, 'tactic', id as TacticId).some((t) => {
        if (typeof t !== 'string' || t === me.id) return false;
        const u = state.units[t as UnitId];
        return !!u && Math.max(Math.abs(u.pos.x - me.pos.x), Math.abs(u.pos.y - me.pos.y)) <= 1;
      }));
  }

  /** 흐름이 들어가 있는 명령이 이기고, 아니면 돌림판이 고른 것 */
  private shown(): WheelItem {
    const a = this.flow.activeCommand;
    if (a && this.items.includes(a)) return a;
    return this.chosen ?? 'endTurn';
  }

  private enabled(item: WheelItem): boolean {
    if (!this.state) return false;
    const c = this.flow.commands(this.state, this.side);
    if (!c) return false;
    if (item === 'unique') return c.unique;
    if (item === 'duel') return c.duel;
    if (item === 'debate') return c.debate;
    return this.flow.enabled(this.state, this.side)[item];
  }

  /**
   * 그 명령을 보여 준다 — 판에서 지금 차례인 내 장수를 누르면 [대기](2026-12-14 기획자). 고르기만 하고 들어가지는 않는다.
   * 튜토리얼이 명령 하나로 고정했으면(`data-fixed`) 건드리지 않는다
   */
  choose(item: WheelItem): void {
    if (this.root.hasAttribute('data-fixed') || this.chosen === item && this.shown() === item) return;
    const was = this.shown();
    this.chosen = item;
    this.on.redraw();
    if (!this.root.hidden && was !== item) this.nudge(1);
  }

  /** 〈 · 〉 — 심볼만 돌린다. 범위는 가운데를 눌러야 깔린다(4차) */
  private turn(dir: 1 | -1): void {
    if (this.root.hidden || this.items.length === 0 || this.root.hasAttribute('data-fixed') || this.root.hasAttribute('data-faded')) return;
    const i = this.items.indexOf(this.shown());
    this.chosen = this.items[(i + dir + this.items.length) % this.items.length]!;
    this.on.redraw();
    this.nudge(dir);
  }

  /** 가운데 — 고른다 */
  private select(): void {
    const item = this.shown();
    const state = this.state;
    if (!state || this.root.hasAttribute('data-faded') || !this.enabled(item)) return;
    this.flow.toMenu();
    if (item === 'unique') { this.on.submit(this.flow.useUnique(state, this.side)); return; }
    if (item === 'duel' || item === 'debate') this.flow.startChallenge(state, this.side, item);
    else {
      const intent = this.flow.press(item, state, this.side);
      if (intent) { this.on.submit(intent); return; }
    }
    this.on.redraw();
  }

  /** 돌린 쪽으로 심볼이 살짝 밀려 들어온다 */
  private nudge(dir: 1 | -1): void {
    this.sym.animate([{ transform: `translateX(${dir * 35}%)`, opacity: 0.2 }, { transform: 'translateX(0)', opacity: 1 }],
      { duration: 180, easing: 'ease-out' });
  }
}

function button(className: string, action: string): HTMLButtonElement {
  const b = document.createElement('button');
  b.className = className;
  b.dataset.action = action;
  return b;
}
