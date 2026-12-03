/**
 * 자동 포커싱 토글 — 판 왼쪽 위의 반투명 버튼 (2026-08-12 기획자 지정)
 *
 * 카메라는 평소 스스로 움직인다(pptx 28쪽). 그런데 사용자가 휠이나 드래그로 화면을
 * 한 번 건드리면 **수동 모드**로 넘어가 자동 포커싱이 멎는다 — 직접 보고 있는 자리를
 * 화면이 제멋대로 뺏어 가면 안 되기 때문이다.
 *
 * 문제는 **되돌릴 길이 눈에 안 보인다**는 것이었다. `F` 키가 있었지만 휴대폰에는 키보드가
 * 없고, 무엇보다 「지금 수동이다」라는 사실 자체가 화면에 없었다. 그래서 상태와 통로를
 * 한 버튼으로 합쳤다.
 *
 * **글자는 「지금 상태」다** (2026-10-09 기획자 지정, pptx 104쪽 — 그 전에는 「누르면 되는 것」이었다).
 * 누르면 무엇이 되는지는 툴팁(`.hint`)이 말한다.
 *
 * | 지금 | 버튼 |
 * |---|---|
 * | 자동 | 「켬」 — 노란 글자 |
 * | 수동 (내가 화면을 잡고 있다) | 「끔」 — 회색 글자 |
 *
 * 칩 그림은 둘 다 나무색(`chip-neutral.png`)이고 **글자 색만** 바뀐다. 글자도 「켬」 · 「끔」 한 낱말뿐이다
 * (2026-12-03 기획자 — 「Auto 켬」 꼴은 몇 언어에서 칩 밖으로 넘쳤다).
 * 언어를 바꾸면 다음 프레임에 다시 쓴다 — 상태만 기억하면 새로고침 전까지 옛 언어가 남는다.
 */

import { currentLang, t } from '../i18n/index.ts';
import { gameIconEl } from './gameIcon.ts';

export class FocusToggle {
  private readonly el: HTMLButtonElement;
  private last = '';

  constructor(root: HTMLElement, onToggle: () => void) {
    root.replaceChildren();
    this.el = document.createElement('button');
    this.el.className = 'focus-toggle';
    this.el.dataset.action = 'toggleFocus';
    this.el.addEventListener('click', onToggle);
    root.appendChild(this.el);
  }

  /** @param manual 사용자가 화면을 직접 잡고 있는가 */
  refresh(manual: boolean): void {
    const key = `${manual}|${currentLang()}`;
    if (key === this.last) return;
    this.last = key;
    this.el.replaceChildren(gameIconEl('cam-focus', t(manual ? 'focus.off' : 'focus.on'), true));
    // 툴팁에 「(F)」가 붙어 있었는데 **키보드 단축키는 2026-08-26에 전부 없어졌다** —
    // 없는 키를 안내하고 있었으므로 옮기면서 뗐다.
    this.el.title = t(manual ? 'focus.on.hint' : 'focus.off.hint');
    this.el.dataset.state = manual ? 'manual' : 'auto';
  }

  /** 스모크 테스트용 */
  get label(): string { return this.el.textContent ?? ''; }
}
