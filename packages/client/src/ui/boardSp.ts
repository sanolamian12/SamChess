/**
 * 판 안의 SP — 양쪽 컬렉션 꾸러미(`.cfx-deck`) 왼쪽 (전투 화면 개편 2, 2026-12-02 기획자)
 *
 * ```
 *                         [🔥 4] [⚔] [📦]   ← 북군(위) — 꾸러미와 같은 줄
 *                         [🔥 1]     [📦]   ← 남군(아래)
 * ```
 *
 * 옛 게임 정보 판의 SP 줄과 신청권(일기토 · 설전)을 옮겨 왔다. 자리는 꾸러미와 같은 규칙이다(북군 위 · 남군 아래).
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
  private last = '';

  constructor(root: HTMLElement) {
    root.replaceChildren();
    this.num = {} as Record<Side, HTMLElement>;
    this.rights = {} as BoardSp['rights'];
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
      root.append(box);
    }
  }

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
