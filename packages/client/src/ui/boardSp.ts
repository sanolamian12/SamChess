/**
 * 양쪽 SP · 신청권 · 컬렉션 덱 — 정보 줄 오른쪽 (전투 화면 개편 2, 2026-12-02 기획자 · 2차에 판 안에서 정보 줄로 옮겼다)
 *
 * ```
 * … [🔥 4] [⚔] [📦북]   [🔥 1] [📦남]      ← 북군 묶음 · 남군 묶음 (판과 같은 순서 — 북군이 앞)
 * ```
 *
 * 옛 게임 정보 판의 SP 줄과 신청권(일기토 · 설전)을 옮겨 왔다. 덱(`.cfx-deck`)은 컬렉션 장면(`collectionFx.ts`)의 것을
 * 묶음 끝 자리(`deckHost`)로 옮겨 붙인다 — 장면의 장은 그 단추의 실제 자리에서 나오고 돌아간다.
 * - SP는 **정수**(2026-09-27 기획자 확정 9). 오르면 노랗게 번쩍이며 솟는다(`gi-sp-up`, 옛 판과 같은 연출).
 * - **일기토 · 설전 표시는 조건이 될 때만** — 그 진영의 지금 차례 장수가 Knight(일기토) · Bishop(설전)이고
 *   상하좌우로 붙은 적에게 실제로 걸 수 있을 때(`challengeTargets`가 비지 않음). 판정은 엔진 하나다.
 */

import { challengeTargets, controllingSide } from '@samchess/rules';
import type { BattleState, Side } from '@samchess/rules';
import { t } from '../i18n/index.ts';
import { gameIconEl } from './gameIcon.ts';
import { icon } from './infoBar.ts';

const KINDS = ['duel', 'debate'] as const;

export class BoardSp {
  private readonly num: Record<Side, HTMLElement>;
  private readonly rights: Record<Side, Record<(typeof KINDS)[number], HTMLElement>>;
  private readonly decks: Record<Side, HTMLElement>;
  private last = '';

  constructor(root: HTMLElement) {
    root.replaceChildren();
    this.num = {} as Record<Side, HTMLElement>;
    this.rights = {} as BoardSp['rights'];
    this.decks = {} as Record<Side, HTMLElement>;
    for (const side of ['P2', 'P1'] as Side[]) {
      const box = document.createElement('div');
      box.className = 'bsp';
      box.dataset.side = side;
      const sp = document.createElement('span');
      sp.className = 'bsp-sp';
      sp.title = 'SP';
      icon(sp, side === 'P2' ? 'sp-north' : 'sp-south');
      this.num[side] = document.createElement('b');
      this.num[side].className = 'num';
      sp.append(this.num[side]);
      box.append(sp);
      this.rights[side] = {} as BoardSp['rights'][Side];
      for (const k of KINDS) {
        const r = document.createElement('span');
        r.className = 'bsp-right';
        r.dataset.kind = k;
        r.hidden = true;
        r.append(gameIconEl(k === 'duel' ? 'cmd-duel' : 'cmd-debate', ''));
        r.title = t(`duel.kind.${k}`);
        box.append(r);
        this.rights[side][k] = r;
      }
      const deck = document.createElement('span');
      deck.className = 'bsp-deck';
      box.append(deck);
      this.decks[side] = deck;
      root.append(box);
    }
  }

  /** 그 진영의 컬렉션 덱이 앉을 자리 */
  deckHost(side: Side): HTMLElement { return this.decks[side]; }

  refresh(state: BattleState): void {
    const open = (side: Side, k: (typeof KINDS)[number]): boolean => {
      const id = state.activeUnit;
      if (!id || state.phase !== 'control') return false;
      const unit = state.units[id]!;
      if (controllingSide(state, unit) !== side) return false;
      return challengeTargets(state, side, k).length > 0;
    };
    const flags = (['P1', 'P2'] as Side[]).map((s) => KINDS.map((k) => open(s, k) ? 1 : 0).join('')).join('');
    const key = `${Math.floor(state.sp.P1)}|${Math.floor(state.sp.P2)}|${flags}`;
    if (key === this.last) return;
    this.last = key;
    (['P1', 'P2'] as Side[]).forEach((s, i) => {
      const sp = Math.floor(state.sp[s]);
      const el = this.num[s];
      const was = el.dataset.sp;
      el.textContent = String(sp);
      el.dataset.sp = String(sp);
      if (was !== undefined && sp > Number(was)) {
        el.classList.remove('gi-sp-up');
        void el.offsetWidth;
        el.classList.add('gi-sp-up');
      }
      KINDS.forEach((k, j) => { this.rights[s][k].hidden = flags[i * 2 + j] !== '1'; });
    });
  }
}
