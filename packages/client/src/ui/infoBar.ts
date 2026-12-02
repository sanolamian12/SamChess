/**
 * 정보 줄 — 머리 줄 밑 한 줄 (전투 화면 개편 2, 2026-12-02 기획자 · `docs/전투UI개편2/설계.md`)
 *
 * ```
 * [☀ 1.0일]   [마을이름…]   [⏳ 15초]        ← 내 차례(또는 차례가 아직 없음)
 * [☀ 1.0일]   [상대도시…]   [✋ 1/3]         ← 상대 차례 — 턴 스틸, 누르면 [턴 가져오기]
 * ```
 *
 * 옛 게임 정보 판(`gameInfo.ts`, pptx 93쪽)을 갈음한다. 걷은 것 — 양쪽 SP(판 안 컬렉션 꾸러미 옆으로, `boardSp.ts`) ·
 * 신청권(같은 자리) · 양쪽 턴 스틸 구슬 셋 · 진영 깃발 · 「나」 투구.
 *
 * - **도시 이름은 지금 차례인 쪽의 것** — 5자 뒤는 「…」(`clip5`). 이름을 모르는 판(관전 · 데모 등)은 진영 이름.
 * - **내 차례면 타이머, 상대 차례면 턴 스틸.** 타이머는 판정 주체가 실어 보낸 남은 초(`Playback.remainingSec`) —
 *   마감이 없는 AI 대전은 「0초」(옛 「시간제한 없음」을 2026-12-02 기획자가 줄였다).
 * - **턴 스틸 = 내가 상대의 차례를 가져온 횟수**(`state.skips[나]`)와 `SKIP_TO_WIN`. 네온: 0 없음 · 1 노랑 · 2 초록 · 3은 판이 끝나니 그대로.
 *   칸 자체가 [턴 가져오기] 단추다 — 상대가 마감을 넘겨 엔진이 허락할 때만 눌린다(옛 게임 정보 판의 단추와 같은 켜짐).
 * - 차례가 아무에게도 없는 동안(시간이 흐르는 중)은 마지막에 보인 것을 그대로 둔다 — 깜빡이지 않게.
 * - [나가기]는 머리 줄에 있다(`#bexit`, `BattleStage`) — 여기서 붙인다. 되돌릴 수 없어 한 번 더 묻는다(목판 팝업).
 *   **내 차례에만 켠다** — `Playback.submit()`은 내 차례가 아닌 의도를 버린다(CLAUDE.md 「조용히 무시하는 경로」).
 *
 * **판정은 하지 않는다.** 켜짐은 엔진(`validate`)과 판정 주체(마감)가 정한다.
 */

import { validate, SKIP_TO_WIN } from '@samchess/rules';
import type { BattleState, Side } from '@samchess/rules';
import type { PlaybackPhase } from '../battle/playback.ts';
import { currentLang, t } from '../i18n/index.ts';
import { armyName } from '../i18n/engineLabel.ts';

/** 이 초 이하로 남으면 남은 시간이 붉게 맥박친다 (2026-10-10 기획자 확정) */
const HURRY_SEC = 5;
/** 도시 이름은 이 글자 수까지 — 넘으면 「…」 (2026-12-02 기획자) */
const NAME_MAX = 5;

export interface InfoBarHooks {
  surrender(): void;
  takeTurn(): void;
}

export class InfoBar {
  private readonly dayEl: HTMLElement;
  private readonly dayNum: HTMLElement;
  private readonly nameEl: HTMLElement;
  private readonly timerEl: HTMLElement;
  private readonly timerNum: HTMLElement;
  private readonly stealBtn: HTMLButtonElement;
  private readonly stealNum: HTMLElement;
  private ask: HTMLElement | null = null;
  private last = '';
  /** 마지막으로 차례를 쥔 진영 — 시간이 흐르는 동안 그대로 보여 준다 */
  private turnSide: Side | null = null;

  private readonly words: { act: 'hist.surrender' | 'tut.leave'; ask: 'hist.surrender.confirm' | 'tut.leave.confirm' };

  constructor(
    private readonly root: HTMLElement,
    private readonly exitBtn: HTMLButtonElement | null,
    private readonly humanSide: Side | null,
    private readonly names: Partial<Record<Side, string>>,
    private readonly on: InfoBarHooks,
    opts: { tutorial?: boolean } = {},
  ) {
    this.words = opts.tutorial
      ? { act: 'tut.leave', ask: 'tut.leave.confirm' }
      : { act: 'hist.surrender', ask: 'hist.surrender.confirm' };
    root.replaceChildren();
    this.dayEl = add(root, 'div', 'ib-cell ib-day');
    icon(this.dayEl, 'days');
    this.dayNum = add(this.dayEl, 'b', 'num');

    this.nameEl = add(root, 'div', 'ib-cell ib-name');

    const tail = add(root, 'div', 'ib-cell ib-tail');
    this.timerEl = add(tail, 'div', 'ib-timer');
    icon(this.timerEl, 'timer');
    this.timerNum = add(this.timerEl, 'b', 'num');
    this.stealBtn = add(tail, 'button', 'ib-steal') as HTMLButtonElement;
    this.stealBtn.dataset.action = 'takeTurn';
    icon(this.stealBtn, 'turnover');
    this.stealNum = add(this.stealBtn, 'b', 'num');
    this.stealBtn.addEventListener('click', () => on.takeTurn());

    if (exitBtn) {
      exitBtn.hidden = humanSide === null;     // 관전 · 데모에는 낼 의도가 없다
      exitBtn.title = t(this.words.act);
      exitBtn.setAttribute('aria-label', t(this.words.act));
      exitBtn.onclick = () => this.openAsk();
    }
  }

  /**
   * 매 프레임 불린다. `displayTime`은 화면이 따라잡은 시각이다.
   * @param deadlineSec 제어 마감까지 남은 초. 마감이 없으면(AI 대전 · 제어 단계 밖) `null`
   */
  refresh(state: BattleState, displayTime: number, phase: PlaybackPhase, busy: boolean, deadlineSec: number | null): void {
    const day = (Math.floor(displayTime / 10) / 10).toFixed(1);
    const side = this.humanSide;
    const activeSide = state.activeUnit ? state.units[state.activeUnit]?.side ?? null : null;
    if (activeSide && phase !== 'advancing') this.turnSide = activeSide;
    const myTurn = phase === 'awaitingInput';
    const theirs = side !== null && this.turnSide !== null && this.turnSide !== side;
    const canTake = theirs && state.phase === 'control' && activeSide !== null && activeSide !== side
      && deadlineSec === 0 && validate(state, side!, { t: 'forceSkipTurn' }).ok;
    const skips = side ? state.skips[side] : 0;
    const exitOn = myTurn && !busy && state.phase !== 'finished';

    const key = [day, this.turnSide, theirs, skips, deadlineSec, canTake, exitOn, state.phase, currentLang()].join('|');
    if (key === this.last) return;
    this.last = key;

    this.dayNum.textContent = t('hud.info.dayNum', { days: day });
    label(this.dayEl, t('hud.info.day', { days: day }));
    this.dayEl.dataset.day = day;

    const who = this.turnSide ?? side ?? 'P1';
    const full = this.names[who] || armyName(who);
    this.nameEl.textContent = clip5(full);
    this.nameEl.title = full;
    this.nameEl.dataset.side = who === (side ?? 'P1') ? 'mine' : 'foe';

    this.timerEl.hidden = theirs;
    this.stealBtn.hidden = !theirs;
    this.timerNum.textContent = t('hud.info.leftSec', { n: deadlineSec ?? 0 });
    this.timerEl.dataset.left = deadlineSec === null ? '-' : String(deadlineSec);
    label(this.timerEl, t('hud.info.left'));
    this.timerEl.classList.toggle('ib-hurry', deadlineSec !== null && deadlineSec <= HURRY_SEC && state.phase !== 'finished');

    this.stealNum.textContent = `${skips}/${SKIP_TO_WIN}`;
    this.stealBtn.dataset.skips = String(skips);
    this.stealBtn.disabled = !canTake || state.phase === 'finished';
    this.stealBtn.title = `${t('hud.takeTurn')} — ${t('hud.takeTurn.hint', { max: SKIP_TO_WIN })}`;
    this.root.classList.toggle('over', state.phase === 'finished');

    if (this.exitBtn) this.exitBtn.disabled = !exitOn;
    if (this.ask && !exitOn) this.closeAsk();
  }

  /** 나가기 물음 — 판 위 가운데의 목판. 가리개를 누르면 [취소]와 같다 */
  private openAsk(): void {
    if (this.ask) return;
    const back = document.createElement('div');
    back.className = 'modal-back gi-ask-back';
    back.dataset.modal = 'surrender';
    back.addEventListener('click', (e) => { if (e.target === back) this.closeAsk(); });
    const box = add(back, 'div', 'modal gi-ask');
    add(box, 'p', 'modal-ttl').textContent = t(this.words.act);
    add(box, 'div', 'gi-ask-q').textContent = t(this.words.ask).replace(/([?？])\s*/, '$1\n');
    const acts = add(box, 'div', 'gi-ask-acts');
    const no = add(acts, 'button', '') as HTMLButtonElement;
    no.dataset.action = 'cancel';
    no.textContent = t('cmd.cancel');
    no.addEventListener('click', () => this.closeAsk());
    const yes = add(acts, 'button', 'go') as HTMLButtonElement;
    yes.dataset.action = 'surrender';
    yes.textContent = t(this.words.act);
    yes.addEventListener('click', () => { this.closeAsk(); this.on.surrender(); });
    (this.root.closest('#frame') ?? document.body).appendChild(back);
    this.ask = back;
  }

  private closeAsk(): void {
    this.ask?.remove();
    this.ask = null;
  }
}

/** 5자 뒤 「…」 — 글자 단위(서로게이트 쌍을 안 자른다) */
export function clip5(name: string): string {
  const chars = [...name];
  return chars.length > NAME_MAX ? chars.slice(0, NAME_MAX).join('') + '…' : name;
}

/** 그림 한 칸 — `style.css`의 `.gi-ic[data-ic]`가 `ui/gi/{name}.png`를 깐다 */
export function icon(parent: HTMLElement, name: string): HTMLElement {
  const el = add(parent, 'span', 'gi-ic');
  el.dataset.ic = name;
  el.setAttribute('aria-hidden', 'true');
  return el;
}

function label(el: HTMLElement, text: string): void {
  el.title = text;
  el.setAttribute('aria-label', text);
}

function add(parent: HTMLElement, tag: string, className: string): HTMLElement {
  const node = document.createElement(tag);
  if (className) node.className = className;
  parent.appendChild(node);
  return node;
}
