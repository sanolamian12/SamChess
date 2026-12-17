/**
 * 차례 줄 — 정보 줄과 순서 트랙 사이 (전투 화면 개편 2 · 2차, 2026-12-02 기획자 · `docs/전투UI개편2/설계.md`)
 *
 * ```
 * ┌ 붉은 옻칠 대사 판(`dialog-line.png`) ─────────────────────────┐
 * │ 차례 [▓▓ 도시 ▓▓▓▓▓]   [♞] 장수 이름                        │
 * └───────────────────────────────────────────────────────────┘
 * ```
 * 「차례」 바로 뒤(띄어쓰기 하나)에 도시 이름 — 붓 획은 이름이 차지할 수 있는 가장 긴 폭(5자 + 「…」)까지 미리 칠해 둔다
 * (2차, 2026-12-02 기획자 — 처음엔 「차례 :」 · 도시 · 장수가 1 : 1 : 2 칸이었는데 「차례」가 자리를 많이 안 먹었다).
 *
 * - **도시 이름 밑에 붓 획을 깐다** — 아군은 쪽빛(`era-stroke-b-7` ← `era-stroke-쪽빛`), 적군은 주홍(`era-stroke-b-4` ← `era-stroke-주홍`).
 *   이름을 모르는 판(순수 AI · 튜토리얼 · 도적떼 · 관전)은 진영 이름(북군 · 남군). 5자 뒤는 「…」(`clip5`).
 * - 장수 칸은 기물 아이콘 + 장수 이름 — 순서 트랙 · 판과 같은 기물 그림이다.
 * - **차례가 아무에게도 없는 동안(시간이 흐르는 중)은 마지막에 보인 것을 그대로 둔다** — 깜빡이지 않게(정보 줄과 같은 규칙).
 *
 * **판정은 하지 않는다.** 엔진의 `activeUnit`을 그대로 그린다.
 */

import { combatantById } from '@samchess/data';
import type { BattleState, Side, UnitId } from '@samchess/rules';
import type { PlaybackPhase } from '../battle/playback.ts';
import { currentLang, t } from '../i18n/index.ts';
import { armyName } from '../i18n/engineLabel.ts';
import { pickOfficerName } from '../i18n/story.ts';
import { clip5 } from './infoBar.ts';
import { pieceIcon } from './pieceIcon.ts';

export class TurnLine {
  private readonly city: HTMLElement;
  private readonly cityName: HTMLElement;
  private readonly unitCell: HTMLElement;
  private readonly label: HTMLElement;
  private last = '';
  /** 마지막으로 차례를 쥔 장수 — 시간이 흐르는 동안 그대로 보여 준다 */
  private shown: UnitId | null = null;

  constructor(
    root: HTMLElement,
    /** 아군으로 칠할 진영 — 사람의 자리, 관전이면 화면이 아래에 두는 진영 */
    private readonly mine: Side,
    private readonly names: Partial<Record<Side, string>>,
  ) {
    root.replaceChildren();
    this.label = add(root, 'span', 'tl-label');
    this.city = add(root, 'span', 'tl-city');
    this.cityName = add(this.city, 'span', 'tl-city-name');
    this.unitCell = add(root, 'span', 'tl-unit');
  }

  /** 매 프레임. `still`은 멈춘 장면(다시 보기)의 그 수를 둔 장수 — `null`이면 아직 아무도 두지 않은 판이라 이름을 비운다 */
  refresh(state: BattleState, phase: PlaybackPhase, still?: UnitId | null): void {
    if (still !== undefined) this.shown = still;
    else if (state.activeUnit && phase !== 'advancing') this.shown = state.activeUnit as UnitId;
    const u = this.shown ? state.units[this.shown] : undefined;
    const key = `${u?.id ?? ''}|${currentLang()}`;
    if (key === this.last) return;
    this.last = key;
    this.label.textContent = t('hud.turnOf');
    if (!u) {
      this.city.hidden = true;
      this.unitCell.replaceChildren();
      return;
    }
    const mine = u.side === this.mine;
    const full = this.names[u.side] || armyName(u.side);
    this.city.hidden = false;
    this.city.dataset.side = mine ? 'mine' : 'foe';
    this.cityName.textContent = clip5(full);
    this.city.title = full;
    const o = combatantById.get(u.officer);
    const name = add(document.createElement('span'), 'span', 'tl-unit-name');
    name.textContent = o ? pickOfficerName(o) : u.officer;
    this.unitCell.dataset.unit = u.id;
    this.unitCell.dataset.side = mine ? 'mine' : 'foe';
    this.unitCell.replaceChildren(pieceIcon(u.piece, mine), name);
  }
}

function add(parent: HTMLElement, tag: string, className: string): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  parent.appendChild(node);
  return node;
}
