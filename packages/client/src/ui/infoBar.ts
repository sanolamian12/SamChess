/**
 * 정보 줄 — 머리 줄 밑 한 줄 (전투 화면 개편 2, 2026-12-02 기획자 · `docs/전투UI개편2/설계.md`)
 *
 * ```
 * [☀ 1.0일] [⏳ 15초]   [🔥 4 ⚔ 📦북] [🔥 1 📦남]     ← 내 차례(또는 차례가 아직 없음)
 * [☀ 1.0일] [✋ 1/3 ]   [🔥 4 📦북] [🔥 1 📦남]       ← 상대 차례 — 턴 스틸, 누르면 [턴 가져오기]
 * ```
 *
 * 옛 게임 정보 판(`gameInfo.ts`, pptx 93쪽)을 갈음한다. 걷은 것 — 양쪽 턴 스틸 구슬 셋 · 진영 깃발 · 「나」 투구.
 * **높이는 머리 줄과 같고 판때기는 전투 명령 단추 그림**(`btn-battle-command.png`, 2026-12-02 기획자 2차).
 * 양쪽 SP · 신청권 · 컬렉션 덱은 이 줄 오른쪽(`spHost` — `boardSp.ts`가 채운다). **어느 도시의 차례인지는 이 줄이 아니라
 * 밑의 차례 줄**(`turnLine.ts`)이 말한다(2026-12-02 기획자 2차).
 *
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

import { soloDown, validate, SKIP_TO_WIN } from '@samchess/rules';
import type { BattleState, Side } from '@samchess/rules';
import type { PlaybackPhase } from '../battle/playback.ts';
import { currentLang, t } from '../i18n/index.ts';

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
  private readonly timerEl: HTMLElement;
  private readonly timerNum: HTMLElement;
  private readonly stealBtn: HTMLButtonElement;
  private readonly stealNum: HTMLElement;
  /** 양쪽 SP · 신청권 · 컬렉션 덱 자리 — `BoardSp`가 채운다 */
  readonly spHost: HTMLElement;
  private ask: HTMLElement | null = null;
  private last = '';
  /** 마지막으로 차례를 쥔 진영 — 시간이 흐르는 동안 그대로 보여 준다 */
  private turnSide: Side | null = null;

  private readonly words: { act: 'hist.surrender' | 'tut.leave' | 'waves.leave'; ask: 'hist.surrender.confirm' | 'tut.leave.confirm' | 'waves.leave.confirm' | 'rally.leave.confirm' };
  /** 내가 맡은 장수가 쓰러졌는가 — 영웅결집의 나가기 물음이 갈린다 */
  private down = false;

  constructor(
    private readonly root: HTMLElement,
    private readonly exitBtn: HTMLButtonElement | null,
    private readonly humanSide: Side | null,
    private readonly on: InfoBarHooks,
    /** `wave` — 배수진의 몇째 Wave인가. 마감도 턴 스틸도 없는 판이라 그 자리에 Wave를 적는다 */
    private readonly opts: { tutorial?: boolean; wave?: number | null; rally?: boolean } = {},
  ) {
    this.words = opts.tutorial
      ? { act: 'tut.leave', ask: 'tut.leave.confirm' }
      : opts.rally ? { act: 'tut.leave', ask: 'rally.leave.confirm' }
      : opts.wave ? { act: 'waves.leave', ask: 'waves.leave.confirm' }
        : { act: 'hist.surrender', ask: 'hist.surrender.confirm' };
    root.replaceChildren();
    this.dayEl = add(root, 'div', 'ib-cell ib-day');
    icon(this.dayEl, 'days');
    this.dayNum = add(this.dayEl, 'b', 'num');

    const tail = add(root, 'div', 'ib-cell ib-tail');
    this.timerEl = add(tail, 'div', 'ib-timer');
    icon(this.timerEl, 'timer');
    this.timerNum = add(this.timerEl, 'b', 'num');
    this.stealBtn = add(tail, 'button', 'ib-steal') as HTMLButtonElement;
    this.stealBtn.dataset.action = 'takeTurn';
    icon(this.stealBtn, 'turnover');
    this.stealNum = add(this.stealBtn, 'b', 'num');
    this.stealBtn.addEventListener('click', () => on.takeTurn());
    if (opts.wave) {
      const wave = add(tail, 'div', 'ib-timer ib-wave');
      wave.dataset.wave = String(opts.wave);
      icon(wave, 'wave');
      add(wave, 'b', 'num').textContent = String(opts.wave);
      label(wave, `Wave ${opts.wave}`);
    }
    this.spHost = add(root, 'div', 'ib-cell ib-sp');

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
  refresh(state: BattleState, displayTime: number, phase: PlaybackPhase, busy: boolean, deadlineSec: number | null, canLeave = false): void {
    this.down = soloDown(state);
    // 배수진 · 비무대는 앞 싸움들에서 흐른 날짜를 이어 센다
    const day = (Math.floor((displayTime + (state.wave?.before ?? state.arena?.before ?? 0)) / 10) / 10).toFixed(1);
    const side = this.humanSide;
    const activeSide = state.activeUnit ? state.units[state.activeUnit]?.side ?? null : null;
    if (activeSide && phase !== 'advancing') this.turnSide = activeSide;
    const myTurn = phase === 'awaitingInput';
    const theirs = side !== null && this.turnSide !== null && this.turnSide !== side;
    const canTake = theirs && state.phase === 'control' && activeSide !== null && activeSide !== side
      && deadlineSec === 0 && validate(state, side!, { t: 'forceSkipTurn' }).ok;
    const skips = side ? state.skips[side] : 0;
    // `canLeave` — 맡은 장수 하나가 쓰러진 판(옛 전장). 내 차례가 다시 오지 않으니 언제든 물러난다
    const exitOn = ((myTurn && !busy) || canLeave) && state.phase !== 'finished';

    const key = [day, this.turnSide, theirs, skips, deadlineSec, canTake, exitOn, state.phase, currentLang()].join('|');
    if (key === this.last) return;
    this.last = key;

    this.dayNum.textContent = t('hud.info.dayNum', { days: day });
    label(this.dayEl, t('hud.info.day', { days: day }));
    this.dayEl.dataset.day = day;

    this.timerEl.hidden = theirs || !!this.opts.wave;
    this.stealBtn.hidden = !theirs || !!this.opts.wave;
    this.timerNum.textContent = t('hud.info.leftSec', { n: deadlineSec ?? 0 });
    this.timerEl.dataset.left = deadlineSec === null ? '-' : String(deadlineSec);
    label(this.timerEl, t('hud.info.left'));
    this.timerEl.classList.toggle('ib-hurry', deadlineSec !== null && deadlineSec <= HURRY_SEC && state.phase !== 'finished');

    // 영웅결집에는 「3번이면 승리」가 없다 — 빼앗긴 사람을 센다
    this.stealNum.hidden = !!this.opts.rally;
    this.stealNum.textContent = `${skips}/${SKIP_TO_WIN}`;
    this.stealBtn.dataset.skips = String(skips);
    this.stealBtn.disabled = !canTake || state.phase === 'finished';
    this.stealBtn.title = `${t('hud.takeTurn')} — ${this.opts.rally ? t('rally.steal.hint') : t('hud.takeTurn.hint', { max: SKIP_TO_WIN })}`;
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
    add(box, 'div', 'gi-ask-q').textContent = t(this.opts.rally && this.down ? 'rally.leave.fallen' : this.words.ask).replace(/([?？])\s*/, '$1\n');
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
