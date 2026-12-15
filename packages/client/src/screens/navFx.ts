/**
 * 건물 안 화면 전환 · 팝업 걸기 (2026-12-15 기획자) — 화면이 「팍」 바뀌지 않고 움직임으로 넘어간다.
 *
 * **화면을 하나도 안 고치고 프레임 하나에 건다** — 건물 안 화면은 스무 개가 넘고, 그중 여럿은 App의 화면이 아니라
 * 화면 안의 상태(장터의 판 셋 · 대장간 제조실 · 태학 연구실 · 병원 입원실 · 농지 보초병)로 갈린다. 둘을 따로 잡으면
 * 한쪽만 낡으므로 DOM에서 본다:
 *
 * 1. **누르는 순간 지금 화면(`.scr`)의 사본을 떠 둔다**(`click` 캡처 — React의 `onClick`보다 먼저 돈다).
 * 2. 그 뒤 DOM이 바뀌었을 때(`MutationObserver` — 그리기 전에 돈다) **제목 명패의 글 · 화면 뿌리 · 뿌리의 class** 중 하나가
 *    바뀌었고 **같은 건물 안**(`#frame[data-visit]`)이면 전환이다. 사본을 옛 자리에 겹쳐 내보내고 새 판들을 들인다.
 * 3. 방향(들어간다 / 돌아온다)은 그 건물 안에서 지나온 제목의 길로 잰다 — 지나온 제목으로 돌아가면 「뒤로」다.
 *
 * 꼴은 둘이다(기획자가 견줘 보고 고른다) — `?fx=slide`(1안: 들어가면 옛 판이 왼쪽으로 밀리고 새 판이 오른쪽에서,
 * 돌아오면 반대) · `?fx=drop`(2안: 옛 판이 한쪽 위 모서리부터 풀려 뚝뚝 떨어지고 새 판이 제자리에 걸린다, 방향 없음).
 * `?fx=off`는 끈다. 고른 것은 `localStorage`에 남는다. 제목은 두 꼴 모두 글자만 흐려졌다 떠오른다.
 *
 * **2안이 기본이다**(2026-12-15 기획자 — 「좀 더 게임 같다」, 길이 · 기울기도 이대로).
 *
 * 팝업은 둘로 갈린다(2026-12-15 기획자) — 체크로 닫는 작은 두루마리(`.tac-modal` — 책략 · 병기 · 건물 · 연구 한 장)만
 * 「못에 거는 액자」(들어올 때 위에서 내려와 흔들리다 서고, 나갈 때 살짝 들렸다 흐려진다)이고, 큰 팝업(장수 상세 · 컬렉션 · 열전 · 고유기술)과
 * 묻는 팝업은 **부드럽게 흐려지고 떠오르기만** 한다. 나가는 것은 React가 이미 뗀 노드를 **잠시 제자리에 되돌려 놓고** 움직인 뒤 지운다
 * (React는 뗀 노드를 다시 안 만진다). 되돌린 노드 · 화면 사본은 CSS 애니메이션이 처음부터 다시 돌아 번쩍이므로 **끝 자세로 굳힌다**(`settle`).
 *
 * **움직임은 다음 그림 직전(`requestAnimationFrame`)에 건다** — 그려진 직후 판 높이를 재는 화면(`useAllLangLayout` · `useSteadyPage` —
 * 도시 관리 · 장터 물자 · 전투 아이템 · 컬렉션)이 기울어진 판을 재서 줄 높이가 부풀어 박혔다(도시 관리가 깨지고 명령 판이 바닥에 붙었다).
 * 재기는 커밋 뒤 마이크로태스크라 rAF보다 먼저 끝나고, rAF는 첫 그림 전이라 새 판이 제자리에 한 번 비치는 일도 없다.
 *
 * 움직임 줄이기 · 자동화 브라우저(스모크 — 남는 사본이 선택자에 걸린다)에서는 안 돈다. 자동화에서 보려면 `?fx=slide` 등을 준다.
 */
import { t } from '../i18n/index.ts';

export type NavFxMode = 'slide' | 'drop' | 'off';

const FX_KEY = 'samchess.navFx';

function readMode(): NavFxMode {
  let pick: string | null = null;
  try {
    pick = new URLSearchParams(location.search).get('fx');
    if (pick === 'slide' || pick === 'drop' || pick === 'off') localStorage.setItem(FX_KEY, pick);
    else pick = localStorage.getItem(FX_KEY);
  } catch { /* 없어도 된다 */ }
  if (pick === 'slide' || pick === 'drop' || pick === 'off') return pick;
  // 자동화 브라우저는 따로 고르지 않았으면 끈다 — 남는 사본 · 나가는 팝업이 스모크의 선택자에 걸린다
  if (navigator.webdriver) return 'off';
  return 'drop';
}

/** 팝업 가리개들 — 축하(제 연출이 있다) · 튜토리얼 무관 · 로딩은 뺀다 */
const MODAL_SEL = '.modal-back, .ofcpick-back, .lvp-back, .lvu-back, .clx-detail-back, .mail-detail-back';
const MODAL_SKIP = '.cel-back, .tut-back, .rk-loading-back, [data-nfx-ghost]';
/** 화면 뿌리에서 움직이지 않는 것 — 그림 · 머리 · 제목 막대 */
const FIXED_SEL = '.scr-art, .scr-art-fill, .scr-head, .place-bar';

const reduced = (): boolean => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

type Snap = {
  ghost: HTMLElement;
  rect: DOMRect;
  scr: HTMLElement;
  title: string;
  cls: string;
  visit: string;
  backish: boolean;
  at: number;
};

function titleOf(scr: Element): string {
  return scr.querySelector('.place-bar .place-nm')?.textContent?.trim() ?? '';
}

/** 「뒤로 가기」 류 단추의 글 — 누른 단추가 이것이면 지나온 길과 상관없이 돌아오는 것이다 */
function backLabels(): Set<string> {
  const keys = ['match.back', 'market.backHome', 'academy.back', 'tut.back', 'tut.intro.back', 'tut.result.back'] as const;
  const out = new Set<string>();
  for (const k of keys) {
    try { out.add(t(k).replace(/^←\s*/, '').trim()); } catch { /* 키가 없어도 된다 */ }
  }
  return out;
}

/**
 * 움직일 판들 — 뿌리의 직계 자식에서 그림 · 머리 · 제목 막대 · 떠 있는 것(팝업 · 가리개 · 말풍선)을 뺀다.
 * 판이 아닌 감싸개가 판 여럿을 품으면(`.place-body` 등) 그 안의 판으로 내려간다 — 2안에서 하나씩 떨어지도록.
 */
function panelsOf(scr: HTMLElement): HTMLElement[] {
  const out: HTMLElement[] = [];
  const visit = (el: HTMLElement, depth: number): void => {
    const kids = [...el.children].filter((c): c is HTMLElement => c instanceof HTMLElement && isFlowing(c));
    const panelKids = kids.filter((c) => c.classList.contains('place-panel') || c.tagName === 'SECTION');
    if (depth < 2 && !el.classList.contains('place-panel') && panelKids.length >= 2) {
      for (const c of kids) visit(c, depth + 1);
      return;
    }
    out.push(el);
  };
  for (const c of scr.children) {
    if (!(c instanceof HTMLElement) || c.matches(FIXED_SEL) || !isFlowing(c)) continue;
    visit(c, 0);
  }
  return out.filter((el) => el.getBoundingClientRect().height > 0);
}

function isFlowing(el: HTMLElement): boolean {
  if (el.hasAttribute('data-nfx-ghost')) return false;
  const pos = getComputedStyle(el).position;
  return pos !== 'absolute' && pos !== 'fixed';
}

const EASE_PUSH = 'cubic-bezier(.3,.7,.2,1)';

/** 자리 옮김은 원래의 `transform`(가운데 맞춤 등) 위에 **더한다** — 갈아 끼우면 판이 튄다 */
function move(el: HTMLElement, kf: Keyframe[], o: KeyframeAnimationOptions): Animation {
  return el.animate(kf, { ...o, composite: 'add' });
}
/** 흐림은 갈아 끼운다 — 더하면 1을 넘어 안 흐려진다 */
function fade(el: HTMLElement, kf: Keyframe[], o: KeyframeAnimationOptions): Animation {
  return el.animate(kf, o);
}
/**
 * 다시 꽂은 노드(나가는 팝업 · 화면 사본)의 CSS 애니메이션은 처음부터 다시 돈다 — 들어오던 연출이 한 번 더 비쳐 번쩍인다.
 * 끝 자세로 굳힌다. 끝이 없는 것(숨 쉬는 빛 등)은 그대로 둔다.
 */
function settle(root: HTMLElement): void {
  for (const a of root.getAnimations({ subtree: true })) {
    if (!(a instanceof CSSAnimation) && !(a instanceof CSSTransition)) continue;
    try { a.finish(); } catch { /* 끝이 없다 */ }
  }
}
/** 축(`transform-origin`)은 더할 수 없는 값이라 style로 잠시 건다 */
function withOrigin(el: HTMLElement, origin: string, ms: number): void {
  const was = el.style.transformOrigin;
  el.style.transformOrigin = origin;
  window.setTimeout(() => { el.style.transformOrigin = was; }, ms + 30);
}

export function installNavFx(frame: HTMLElement): () => void {
  const mode = readMode();
  if (mode === 'off') return () => {};

  let snap: Snap | null = null;
  /** 지금 건물 안에서 지나온 제목들 — 방향을 잰다 */
  let trail: string[] = [];
  let trailVisit = '';
  let backs = backLabels();

  const meta = (): boolean => frame.classList.contains('meta')
    && !frame.hasAttribute('data-intro') && !frame.hasAttribute('data-sky') && !frame.hasAttribute('data-flash');
  const currentScr = (): HTMLElement | null =>
    [...frame.children].find((c): c is HTMLElement => c instanceof HTMLElement && c.classList.contains('scr') && !c.hasAttribute('data-nfx-ghost')) ?? null;

  const onClick = (e: MouseEvent): void => {
    if (reduced() || !meta()) return;
    const target = e.target instanceof Element ? e.target : null;
    if (!target || target.closest('.place-home')) return;
    const scr = currentScr();
    if (!scr || !scr.contains(target) || !scr.querySelector('.place-bar')) return;
    const ghost = scr.cloneNode(true) as HTMLElement;
    const btn = target.closest('button');
    backs = backLabels();
    const label = btn?.textContent?.replace(/^←\s*/, '').trim() ?? '';
    snap = {
      ghost, rect: scr.getBoundingClientRect(), scr,
      title: titleOf(scr), cls: scr.className, visit: frame.dataset['visit'] ?? '',
      backish: backs.has(label) || !!btn?.matches('[data-action="back"]'), at: performance.now(),
    };
  };

  const tryScreen = (): void => {
    const s = snap;
    if (!s) return;
    if (performance.now() - s.at > 1500) { snap = null; return; }
    if (!meta()) return;
    const scr = currentScr();
    if (!scr) return;
    const visit = frame.dataset['visit'] ?? '';
    if (visit !== s.visit) { snap = null; return; }
    if (!scr.querySelector('.place-bar')) return;
    const title = titleOf(scr);
    if (scr === s.scr && title === s.title && scr.className === s.cls) return;
    snap = null;

    if (trailVisit !== visit) { trail = []; trailVisit = visit; }
    if (trail.length === 0 || trail[trail.length - 1] !== s.title) trail.push(s.title);
    const seen = trail.lastIndexOf(title);
    const back = s.backish || (seen >= 0 && seen < trail.length - 1);
    if (seen >= 0) trail = trail.slice(0, seen + 1); else trail.push(title);

    run(s, scr, title !== s.title, back);
  };

  /** 사본을 사본답게 — 안 눌리고 · 안 읽히고 · id가 겹치지 않고 · 옛/새 자리에 그대로 겹친다 */
  const asGhost = (g: HTMLElement, rect: DOMRect, fr: DOMRect, z: number): void => {
    g.setAttribute('data-nfx-ghost', '');
    g.setAttribute('aria-hidden', 'true');
    g.setAttribute('inert', '');
    g.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
    g.removeAttribute('id');
    Object.assign(g.style, {
      position: 'absolute', left: `${rect.left - fr.left}px`, top: `${rect.top - fr.top}px`,
      width: `${rect.width}px`, height: `${rect.height}px`, margin: '0', zIndex: String(z), pointerEvents: 'none',
      flex: 'none',
    });
  };
  /** 사본에서 판 말고는 숨긴다(그림 · 머리 · 제목 막대 · 떠 있는 것) — `keepArt`면 그림은 남긴다 */
  const onlyPanels = (g: HTMLElement, keepArt: boolean): void => {
    for (const c of [...g.children] as HTMLElement[]) {
      if (c.matches('.scr-art') && keepArt) continue;
      if (c.matches(FIXED_SEL) || !isFlowing(c)) c.style.visibility = 'hidden';
    }
  };

  /** 지금 도는 전환을 곧장 끝낸다 — 다음 전환이 오면 */
  let finishLive: (() => void) | null = null;

  /**
   * 전환 — **진짜 새 판은 움직이지 않는다.** 그려진 직후 · 크기가 바뀔 때 · 글꼴이 들어올 때 판 높이를 재는 화면이 있어
   * (`useAllLangLayout` · `useSteadyPage`), 진짜 판을 기울이면 기울어진 높이가 박힌다(도시 관리가 깨지고 명령 판이 바닥에 붙었다).
   * 진짜 새 판은 제자리에 **투명하게**(`data-nfx-hide`) 두고 그 사본이 움직이며, 다 서면 사본을 걷고 진짜를 드러낸다.
   * 새 화면의 사본은 두 프레임 뒤에 뜬다 — 첫 프레임의 재기(ResizeObserver 등)가 끝난 판을 뜨려고.
   */
  const run = (s: Snap, scr: HTMLElement, titleChanged: boolean, back: boolean): void => {
    finishLive?.();
    const fr = frame.getBoundingClientRect();
    const g = s.ghost;
    asGhost(g, s.rect, fr, 41);
    frame.appendChild(g);
    settle(g);

    const newArt = scr.querySelector<HTMLElement>(':scope > .scr-art');
    const oldArt = g.querySelector<HTMLElement>(':scope > .scr-art');
    const sameArt = !!newArt && !!oldArt && newArt.style.backgroundImage === oldArt.style.backgroundImage;
    onlyPanels(g, !sameArt);
    const ghostBar = g.querySelector<HTMLElement>(':scope > .place-bar');
    let ghostNm: HTMLElement | null = null;
    if (ghostBar && titleChanged) {
      ghostBar.style.visibility = 'visible';
      for (const c of [...ghostBar.children] as HTMLElement[]) c.style.visibility = 'hidden';
      ghostNm = ghostBar.querySelector<HTMLElement>('.place-nm');
      if (ghostNm) { ghostNm.style.visibility = 'visible'; ghostNm.style.borderImage = 'none'; }
    }

    // 진짜 새 판은 투명하게 — 자리 · 크기 · 누름은 그대로다
    const hidden = panelsOf(scr);
    for (const el of hidden) el.setAttribute('data-nfx-hide', '');

    let incoming: HTMLElement | null = null;
    let done = false;
    const timers: number[] = [];
    const finish = (): void => {
      if (done) return;
      done = true;
      for (const id of timers) window.clearTimeout(id);
      for (const el of hidden) el.removeAttribute('data-nfx-hide');
      g.remove();
      incoming?.remove();
      if (finishLive === finish) finishLive = null;
    };
    finishLive = finish;

    // ── 제목 — 글자만 흐려졌다 떠오른다(진짜 명패의 글자색만 — 크기는 안 바뀐다) ──
    let end = 0;
    if (titleChanged) {
      ghostNm?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, easing: 'ease-in', fill: 'forwards' });
      const nm = scr.querySelector<HTMLElement>('.place-bar .place-nm');
      if (nm) {
        const cs = getComputedStyle(nm);
        nm.animate(
          [{ color: 'transparent', textShadow: '0 1px 2px transparent' }, { color: cs.color, textShadow: cs.textShadow }],
          { duration: 320, delay: 160, easing: 'ease-out', fill: 'backwards' },
        );
      }
      end = 480;
    }
    // ── 그림이 다르면 옛 그림이 흐려진다 ──
    if (!sameArt && oldArt) { oldArt.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 360, easing: 'ease', fill: 'forwards' }); end = Math.max(end, 360); }

    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (done) return;
      const inc = scr.cloneNode(true) as HTMLElement;
      inc.querySelectorAll('[data-nfx-hide]').forEach((el) => el.removeAttribute('data-nfx-hide'));
      asGhost(inc, scr.getBoundingClientRect(), frame.getBoundingClientRect(), 40);
      frame.appendChild(inc);
      settle(inc);
      onlyPanels(inc, false);
      inc.style.background = 'transparent';
      incoming = inc;

      const olds = panelsOf(g);
      const news = panelsOf(inc);
      // 진짜 판이 하나도 안 잡혔으면(판 없는 화면) 사본을 띄울 까닭이 없다
      if (news.length === 0) inc.style.visibility = 'hidden';

      if (mode === 'slide') {
        const w = fr.width;
        const dir = back ? 1 : -1;
        const dur = 460;
        olds.forEach((el, i) => {
          const o = { duration: dur, delay: i * 25, easing: EASE_PUSH, fill: 'forwards' } as const;
          move(el, [{ transform: 'translateX(0)' }, { transform: `translateX(${dir * w}px)` }], o);
          fade(el, [{ opacity: 1 }, { opacity: .5 }], o);
          end = Math.max(end, dur + i * 25);
        });
        news.forEach((el, i) => {
          const o = { duration: dur, delay: i * 25, easing: EASE_PUSH, fill: 'backwards' } as const;
          move(el, [{ transform: `translateX(${-dir * w}px)` }, { transform: 'translateX(0)' }], o);
          fade(el, [{ opacity: .5 }, { opacity: 1 }], o);
          end = Math.max(end, dur + i * 25);
        });
      } else {
        const h = fr.height;
        olds.forEach((el, i) => {
          // 오른쪽 위가 먼저 풀리면 왼쪽 위 못에 매달려 시계 방향으로 돈다 — 그 반대도 같다
          const fromRight = Math.random() < .5;
          const sgn = fromRight ? 1 : -1;
          el.style.transformOrigin = fromRight ? '0 0' : '100% 0';
          const dur = 760;
          const delay = i * 110;
          move(el, [
            { transform: 'rotate(0deg)', easing: 'cubic-bezier(.3,.6,.4,1)' },
            { transform: `rotate(${sgn * 11}deg)`, offset: .3, easing: 'ease-in-out' },
            { transform: `rotate(${sgn * 8}deg)`, offset: .42, easing: 'cubic-bezier(.55,0,.9,.5)' },
            { transform: `translateY(${Math.round(h * 1.15)}px) rotate(${sgn * 32}deg)` },
          ], { duration: dur, delay, fill: 'forwards' });
          end = Math.max(end, dur + delay);
        });
        const base = Math.min(380, olds.length * 110 + 160);
        news.forEach((el, i) => {
          const sgn = i % 2 ? 1 : -1;
          const dur = 720;
          const delay = base + i * 110;
          el.style.transformOrigin = '50% -.6rem';
          move(el, [
            { transform: `translateY(-${Math.round(h * .06)}px) rotate(${sgn * -5}deg)`, easing: 'cubic-bezier(.3,.8,.4,1)' },
            { transform: `translateY(2px) rotate(${sgn * 3}deg)`, offset: .36, easing: 'ease-in-out' },
            { transform: `rotate(${sgn * -1.6}deg)`, offset: .58, easing: 'ease-in-out' },
            { transform: `rotate(${sgn * .7}deg)`, offset: .78, easing: 'ease-in-out' },
            { transform: 'rotate(0deg)' },
          ], { duration: dur, delay, fill: 'both' });
          fade(el, [{ opacity: 0 }, { opacity: 1, offset: .3 }, { opacity: 1 }], { duration: dur, delay, fill: 'both' });
          end = Math.max(end, dur + delay);
        });
      }
      timers.push(window.setTimeout(finish, end + 20));
    }));
  };

  // ── 팝업 — 작은 두루마리는 못에 거는 액자, 나머지는 흐려지고 떠오르기만 ──
  const NAIL = '50% -.8rem';
  const scrollOf = (back: HTMLElement): HTMLElement | null => back.querySelector<HTMLElement>(':scope > .tac-modal');
  const hangIn = (back: HTMLElement): void => {
    const panel = scrollOf(back);
    if (!panel) { fade(back, [{ opacity: 0 }, { opacity: 1 }], { duration: 280, easing: 'ease-out' }); return; }
    fade(back, [{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: 'ease-out' });
    withOrigin(panel, NAIL, 640);
    move(panel, [
      { transform: 'translateY(-1rem) rotate(-4deg)', easing: 'cubic-bezier(.3,.8,.4,1)' },
      { transform: 'translateY(.12rem) rotate(2.4deg)', offset: .4, easing: 'ease-in-out' },
      { transform: 'rotate(-1.2deg)', offset: .62, easing: 'ease-in-out' },
      { transform: 'rotate(.45deg)', offset: .82, easing: 'ease-in-out' },
      { transform: 'rotate(0deg)' },
    ], { duration: 640 });
    fade(panel, [{ opacity: 0 }, { opacity: 1, offset: .35 }, { opacity: 1 }], { duration: 640 });
  };

  const hangOut = (back: HTMLElement, parent: Node): void => {
    if (!(parent instanceof HTMLElement) || !parent.isConnected) return;
    back.setAttribute('data-nfx-ghost', '');
    back.setAttribute('aria-hidden', 'true');
    back.setAttribute('inert', '');
    back.style.pointerEvents = 'none';
    back.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
    parent.appendChild(back);
    settle(back);
    const panel = scrollOf(back);
    if (!panel) {
      const dur = 260;
      fade(back, [{ opacity: 1 }, { opacity: 0 }], { duration: dur, easing: 'ease-out', fill: 'forwards' });
      window.setTimeout(() => back.remove(), dur + 30);
      return;
    }
    const dur = 360;
    fade(back, [{ opacity: 1 }, { opacity: 1, offset: .3 }, { opacity: 0 }], { duration: dur, easing: 'ease-in', fill: 'forwards' });
    panel.style.transformOrigin = NAIL;
    move(panel, [
      { transform: 'translateY(0) rotate(0deg)', easing: 'cubic-bezier(.2,.7,.3,1)' },
      { transform: 'translateY(-.7rem) rotate(-1.6deg) scale(1.015)', offset: .38, easing: 'ease-in' },
      { transform: 'translateY(-.35rem) rotate(2.2deg) scale(.97)' },
    ], { duration: dur, fill: 'forwards' });
    window.setTimeout(() => back.remove(), dur + 30);
  };

  // ── 판 안 쪽 넘김 (2026-12-15 기획자) ──
  // 위아래 꺾쇠(`PageArrow`) — 다음 쪽이 따라오며 지금 쪽을 밀어낸다(아래 꺾쇠면 위로, 위 꺾쇠면 아래로).
  // 좌우 파란 꺾쇠 중 **포개지 않고 갈아 끼우는** 것(컬렉션 갈래 · 도적단 퇴치 방식) — 전투 준비의 단추처럼 슉 날아가고 반대편에서 날아와 선다.
  // 포개 둔 덱(`.gpl-deck-arrow` — 태학 · 대장간 · 수비 방침)은 제 연출이 있어 안 건드린다.
  // **줄마다가 아니라 내용 전체가 한 장으로 움직인다**(2026-12-15 기획자) — 줄이 판에 바로 놓인 화면(튜토리얼)에서 줄마다 따로 갈려 보였다.
  // 화면 전환과 같은 까닭으로 **진짜 내용은 제자리에 투명하게** 두고 사본이 움직인다.
  type PageSnap = {
    panel: HTMLElement; clone: HTMLElement;
    /** 누르기 직전의 높이 — 사본의 요소마다(떼어 낸 사본은 스스로 잴 수 없다) */
    heights: Map<Element, number>;
    kind: 'push' | 'fly'; dir: 1 | -1; at: number;
  };
  /** 바뀐 묶음 — 그것을 품은 요소(옛 · 지금)와 그 안의 자식들 */
  type PageDiff = { old: HTMLElement; now: HTMLElement; oldKids: HTMLElement[]; nowKids: HTMLElement[] };
  let pageSnap: PageSnap | null = null;
  let pageLive: (() => void) | null = null;
  const pageKids = (el: Element): HTMLElement[] =>
    [...el.children].filter((c): c is HTMLElement => c instanceof HTMLElement
      && !c.matches('.page-arrow-row, .clx-side-arrow, .rdp-side-arrow, [data-nfx-ghost]'));

  const onPageClick = (e: MouseEvent): void => {
    if (reduced() || !frame.classList.contains('meta')) return;
    const target = e.target instanceof Element ? e.target : null;
    const btn = target?.closest<HTMLButtonElement>('.page-arrow, .clx-side-arrow, .rdp-side-arrow');
    if (!btn || btn.disabled || btn.closest('[data-nfx-ghost]')) return;
    const panel = btn.closest<HTMLElement>('.place-panel, section');
    if (!panel) return;
    pageLive?.();
    const clone = panel.cloneNode(true) as HTMLElement;
    const heights = new Map<Element, number>();
    const measure = (live: Element, copy: Element, depth: number): void => {
      heights.set(copy, live.getBoundingClientRect().height);
      if (depth < 4) [...live.children].forEach((c, i) => measure(c, copy.children[i]!, depth + 1));
    };
    measure(panel, clone, 0);
    pageSnap = {
      panel, clone, heights, kind: btn.matches('.page-arrow') ? 'push' : 'fly',
      dir: btn.dataset['dir'] === 'prev' ? -1 : 1, at: performance.now(),
    };
  };

  /**
   * 옛 사본과 지금을 견줘 **바뀐 묶음 하나**를 찾는다 — 앞뒤의 같은 것(제목 · 검색 · 열 머리)은 빼고, 처음 바뀐 것부터 끝까지 한 덩어리다.
   * 우연히 같은 줄이 끝에 있어도 떨어져 남지 않게 같은 꼴(첫 class)의 이웃은 함께 넣는다. 바뀐 것이 상자 하나뿐이면 그 안으로 들어간다.
   * 견줄 때는 제 속성까지 본다 — 겹쳐 그린 쪽은 안쪽 글이 그대로이고 `data-on`만 옮겨 간다(장터 도시 물자).
   */
  const diffPage = (old: HTMLElement, now: HTMLElement): PageDiff | null => {
    const ok = pageKids(old);
    const nk = pageKids(now);
    const same = (x: Element | undefined, y: Element | undefined): boolean => !!x && !!y && x.outerHTML === y.outerHTML;
    let head = 0;
    while (head < ok.length && head < nk.length && same(ok[head], nk[head])) head += 1;
    if (head === ok.length && head === nk.length) return null;
    let tail = 0;
    while (tail < ok.length - head && tail < nk.length - head && same(ok.at(-1 - tail), nk.at(-1 - tail))) tail += 1;
    const kin = (x: Element | undefined, y: Element | undefined): boolean => !!x && !!y && !!x.classList[0] && x.classList[0] === y.classList[0];
    while (head > 0 && (kin(nk[head - 1], nk[head]) || kin(ok[head - 1], ok[head]))) head -= 1;
    while (tail > 0 && (kin(nk.at(-tail), nk.at(-tail - 1)) || kin(ok.at(-tail), ok.at(-tail - 1)))) tail -= 1;
    const oldKids = ok.slice(head, ok.length - tail);
    const nowKids = nk.slice(head, nk.length - tail);
    if (oldKids.length === 1 && nowKids.length === 1 && pageKids(oldKids[0]!).length > 1 && pageKids(nowKids[0]!).length > 1) {
      const inner = diffPage(oldKids[0]!, nowKids[0]!);
      if (inner) return inner;
    }
    return { old, now, oldKids, nowKids };
  };

  const tryPage = (): void => {
    const s = pageSnap;
    if (!s) return;
    if (performance.now() - s.at > 1000 || !s.panel.isConnected) { pageSnap = null; return; }
    if (!diffPage(s.clone, s.panel)) return;
    pageSnap = null;
    later(() => {
      const d = s.panel.isConnected ? diffPage(s.clone, s.panel) : null;
      if (d) playPage(s, d);
    });
  };

  const playPage = (s: PageSnap, d: PageDiff): void => {
    const host = d.now === s.panel ? s.panel : d.now.parentElement;
    if (!host) return;
    const at = d.now.getBoundingClientRect();
    const cs = getComputedStyle(d.now);

    const layer = document.createElement('div');
    layer.setAttribute('data-nfx-ghost', '');
    layer.setAttribute('aria-hidden', 'true');
    layer.setAttribute('inert', '');
    Object.assign(layer.style, {
      position: 'absolute', left: '0', top: '0', width: `${at.width}px`, height: `${at.height}px`,
      overflow: 'hidden', pointerEvents: 'none', zIndex: '3', margin: '0',
    });

    /**
     * 한 쪽의 사본 — 묶음을 품은 요소를 **통째로** 뜨고 묶음 밖은 숨긴다. 줄만 떼어 오면 「판 > 줄」로 적힌 꼴과 줄 사이 간격을 잃는다.
     * 바탕 · 테는 진짜 판이 그리고 있으므로 지운다. 돌려주는 것은 움직일 겉상자와, 그 안에서 묶음이 차지하는 위아래
     */
    const sheet = (src: HTMLElement, kids: HTMLElement[], height: number): { box: HTMLElement; top: number; bottom: number } => {
      const all = [...src.children];
      const picked = new Set(kids.map((k) => all.indexOf(k)));
      const c = src.cloneNode(true) as HTMLElement;
      c.removeAttribute('id');
      c.querySelectorAll('[data-nfx-ghost]').forEach((x) => x.remove()); // 판 자체를 뜨면 방금 붙인 사본 층(맨 끝 자식)까지 딸려 온다
      c.querySelectorAll('[id]').forEach((x) => x.removeAttribute('id'));
      c.setAttribute('data-nfx-sheet', '');
      Object.assign(c.style, {
        position: 'absolute', left: '0', top: '0', width: `${at.width}px`, height: `${height}px`, minHeight: '0', maxHeight: 'none', margin: '0',
        boxSizing: 'border-box', overflow: 'visible', background: 'none', boxShadow: 'none',
        borderImage: 'none', borderStyle: 'solid', borderColor: 'transparent', borderWidth: cs.borderWidth,
        padding: cs.padding, display: cs.display, flexDirection: cs.flexDirection, gap: cs.gap,
        gridTemplateColumns: cs.gridTemplateColumns, alignItems: cs.alignItems, justifyContent: cs.justifyContent,
      });
      const copies = [...c.children] as HTMLElement[];
      copies.forEach((x, i) => { if (!picked.has(i)) x.setAttribute('data-nfx-hide', ''); });
      const box = document.createElement('div');
      Object.assign(box.style, { position: 'absolute', left: '0', top: '0', width: '100%', height: '100%' });
      box.appendChild(c);
      layer.appendChild(box);
      const base = layer.getBoundingClientRect().top;
      const rects = copies.filter((x, i) => picked.has(i) && isFlowing(x)).map((x) => x.getBoundingClientRect()).filter((r) => r.height > 0);
      return { box, top: Math.min(...rects.map((r) => r.top)) - base, bottom: Math.max(...rects.map((r) => r.bottom)) - base };
    };

    host.appendChild(layer);
    const a = sheet(d.old, d.oldKids, s.heights.get(d.old) ?? at.height);
    const b = sheet(d.now, d.nowKids, at.height);
    settle(layer);
    const top = Math.min(a.top, b.top);
    const height = Math.max(a.bottom, b.bottom) - top;
    if (!Number.isFinite(height) || height <= 0) { layer.remove(); return; }
    // 창은 두 쪽의 묶음을 합친 자리 — 그 밖(제목 · 꺾쇠 · 판의 테)으로는 안 나간다
    const zero = layer.getBoundingClientRect();
    Object.assign(layer.style, { left: `${at.left - zero.left}px`, top: `${at.top - zero.top + top}px`, height: `${height}px` });
    for (const x of [a, b]) x.box.style.top = `${-top}px`;

    for (const el of d.nowKids) el.setAttribute('data-nfx-hide', '');
    let done = false;
    const finish = (): void => {
      if (done) return;
      done = true;
      for (const el of d.nowKids) el.removeAttribute('data-nfx-hide');
      layer.remove();
      if (pageLive === finish) pageLive = null;
    };
    pageLive = finish;

    if (s.kind === 'push') {
      // 한 장 넘김 — 다음 쪽 전체가 뒤에 붙어 올라오며 지금 쪽 전체를 밀어낸다(위 꺾쇠면 아래로)
      const far = s.dir * (height + (Number.parseFloat(cs.rowGap) || 0));
      const o = { duration: 560, easing: 'cubic-bezier(.65,0,.3,1)', fill: 'both' } as const;
      a.box.animate([{ transform: 'translateY(0)' }, { transform: `translateY(${-far}px)` }], o);
      b.box.animate([{ transform: `translateY(${far}px)` }, { transform: 'translateY(0)' }], o);
      window.setTimeout(finish, 580);
    } else {
      // 날리기 — 누른 꺾쇠 쪽으로 슉 나가고, 반대편에서 날아와 선다(전투 준비 단추와 같은 값)
      const far = s.dir * at.width * .6;
      a.box.animate([
        { transform: 'translateX(0) scaleX(1)', opacity: 1 },
        { transform: `translateX(${far}px) scaleX(1.3)`, opacity: 0 },
      ], { duration: 170, easing: 'cubic-bezier(.55, 0, 1, .45)', fill: 'forwards' });
      b.box.animate([
        { transform: `translateX(${-far}px) scaleX(1.3)`, opacity: 0 },
        { transform: 'translateX(0) scaleX(1)', opacity: 1 },
      ], { duration: 230, delay: 60, easing: 'cubic-bezier(0, .55, .25, 1)', fill: 'backwards' });
      window.setTimeout(finish, 310);
    }
  };

  /** 다음 그림 직전에 — 위 머리말의 「움직임은 rAF에」 */
  const later = (f: () => void): void => { requestAnimationFrame(f); };
  const isModal = (el: Node): el is HTMLElement => el instanceof HTMLElement && el.matches(MODAL_SEL) && !el.matches(MODAL_SKIP);

  const mo = new MutationObserver((records) => {
    tryScreen();
    tryPage();
    if (reduced() || !frame.classList.contains('meta')) return;
    for (const r of records) {
      for (const n of r.addedNodes) {
        if (!(n instanceof HTMLElement) || n.hasAttribute('data-nfx-ghost') || n.closest('[data-nfx-ghost]')) continue;
        if (isModal(n)) { later(() => hangIn(n)); continue; }
        (n as HTMLElement).querySelectorAll(MODAL_SEL).forEach((m) => { if (isModal(m)) later(() => hangIn(m)); });
      }
      for (const n of r.removedNodes) {
        if (isModal(n)) hangOut(n, r.target);
      }
    }
  });
  // 속성은 다 본다 — 겹쳐 그린 쪽을 속성(`data-on` 등)만 바꿔 넘기는 판이 있다(장터 도시 물자 · 도적단 퇴치 방식)
  mo.observe(frame, { childList: true, subtree: true, attributes: true });
  frame.addEventListener('click', onClick, true);
  frame.addEventListener('click', onPageClick, true);

  return () => {
    mo.disconnect();
    frame.removeEventListener('click', onClick, true);
    frame.removeEventListener('click', onPageClick, true);
    pageLive?.();
    finishLive?.();
  };
}
