/**
 * 배치 · 정찰 화면 — pptx 90 · 91쪽 (전투 UI 개편 5단계) → 100쪽(2026-10-07) → **전투와 같은 꼴** (2026-12-14 기획자)
 *
 * ```
 * ┌ 위 칸 — 전투와 같다: 정보 줄(남은 시간 = 시계) · 차례 줄 · 순서 트랙 ─┐
 * ├ 판 ────────────────────────────────────────────────────────┤
 * │                                                            │
 * │  ⟪                    [ 준비완료 ]                      ⟫  │   #ctx-prep — 판 한가운데 단추 하나,
 * │                                                            │   양옆 파란 겹꺾쇠로 넷을 돌린다
 * ├ 아래 칸 — 판에서 누른 장수 카드(너비 전부, 안 눌렀으면 내 첫 장수) ─┤
 * └────────────────────────────────────────────────────────────┘
 * ```
 *
 * 넷 = [준비완료](정찰이면 [전투 시작]) · [책략 확인] · [순서 보기] · [고유기술 보기] — 전투 중 명령 돌림판과 같은 걸음이다.
 * 뒤의 셋은 판 위 팝업을 연다(한 번에 하나, 같은 단추를 다시 누르거나 판을 누르면 닫힌다). 옛 판 가운데 카운트(「게임 시작 / N초」 ·
 * 안내 한 줄)와 위 칸 ↔ 아래 칸 맞바꾸기는 걷었다.
 *
 * - **고유기술 팝업**(`#prepskills`, `renderSkillRoster`) — 꼬마 그림을 누르면 그 장수가 아래 칸 카드에, 라벨을 누르면
 *   **고유기술 팝업**(`skillPanel.ts`, 메타 화면의 `SkillModal`과 같은 껍데기 · **발동 영상 단추는 없다**).
 * - **순서 팝업**(`#order`, 그리기는 `OrderPanel` — 배치 중엔 전원 두 열).
 * - **[책략 확인] → 적 책략 팝업**(`IntelPopup`, 91쪽) — [장수][지력][책략목록], 책략을 누르면 설명 팝업이 하나 더.
 *   켜짐은 엔진의 `tacticsRevealed()` — **내 편에 척후기가 있는가**(2026-10-06 기획자 확정). 적 책략이
 *   실려 왔는가로 재면 Lv1 상대 앞에서 척후기를 들고도 꺼진다. 가리는 것은 화면이 아니라 전선이다(`toWire`).
 *
 * **남은 시간은 스스로 세지 않는다** — 정보 줄이 `Playback.remainingSec`을 읽기만 한다(온라인에서는 서버가 내려 준다).
 */

import { combatantById, skillById, tacticById } from '@samchess/data';
import { upgradeMark } from './upgradeMark.ts';
import { officerStats, tacticsRevealed, uniqueSkillCost } from '@samchess/rules';
import type { BattleState, Side, UnitId, UnitState } from '@samchess/rules';
import type { PlaybackPhase } from '../battle/playback.ts';
import { currentLang, t } from '../i18n/index.ts';
import { pickOfficerName, pickSkillName, pickTacticName, pickTacticText } from '../i18n/story.ts';
import { hasArt, portraitUrl, skillArtUrl } from './art.ts';
import { armyName } from '../i18n/engineLabel.ts';
import type { StatusPopup } from './statusPopup.ts';
import { spIcon } from './spIcon.ts';
import { gameIconEl, type GameIconName } from './gameIcon.ts';

/** 배치 판이 서는 단계 — 이때 명령 판은 고유기술 목록, 맥락 판은 배치 판이다 */
export function isPrepPhase(phase: PlaybackPhase): boolean {
  return phase === 'deploying' || phase === 'scouting';
}

/** 사람 쪽이 없으면(관전 · 데모) 남군을 아군으로 — 순서 판과 같은 셈 */
function mineOf(humanSide: Side | null): Side {
  return humanSide ?? 'P1';
}

// ── 왼쪽 — 고유기술 목록 ─────────────────────────────────────────

/** 목록이 바뀌었는가를 가르는 열쇠 — 배치 중에는 장수가 안 바뀌므로 언어만 본다 */
export function skillRosterKey(state: BattleState): string {
  return `${Object.keys(state.units).join(',')}|${currentLang()}`;
}

/** 고유기술 패널의 줄을 눌렀다 — 무엇을 띄울지는 씬이 정한다 */
export interface SkillRosterHooks {
  /** 꼬마 그림 → 장수 팝업(판 한가운데) */
  openUnit(unitId: UnitId): void;
  /** 라벨 → 고유기술 팝업(발동 영상 없음) */
  openSkill(skillId: string): void;
}

export function renderSkillRoster(state: BattleState, humanSide: Side | null, on: SkillRosterHooks): HTMLElement[] {
  const mine = mineOf(humanSide);
  const foe: Side = mine === 'P1' ? 'P2' : 'P1';
  // 제목 줄 — 아래 두 열과 같은 격자. 열마다 **가운데에** 그 열의 진영 이름 — 왼쪽은 언제나 아군이다 (pptx 104쪽, 2026-10-09)
  const head = el('div', 'sk-head-row');
  const left = el('div', 'sk-head-cell');
  left.append(army(mine, true));
  const right = el('div', 'sk-head-cell');
  right.append(army(foe, false));
  head.append(left, right);
  // 「고유기술」은 순서 판과 같은 명패로 판때기 **아래 테 가운데**에 건다 (pptx 104쪽)
  const plate = text('div', 'sk-plate', t('sk.title'));

  const grid = el('div', 'sk-grid');
  for (const side of [mine, foe] as const) {
    const col = el('div', 'sk-col');
    col.dataset.side = side === mine ? 'mine' : 'foe';
    for (const unit of Object.values(state.units)) {
      if (unit.side === side) col.append(skillRow(unit, side === mine, on));
    }
    grid.append(col);
  }
  return [head, grid, plate];
}

function army(side: Side, mine: boolean): HTMLElement {
  const label = text('span', 'sk-army', armyName(side));
  label.dataset.side = mine ? 'mine' : 'foe';
  label.dataset.army = side;
  return label;
}

/**
 * 한 줄 = **판의 꼬마 그림 + 고유기술 라벨**(100쪽, 2026-10-07 기획자 확정 — 수묵 초상이 아니라 판에 선 그 그림).
 * 라벨 그림(`skills/{기술id}.jpg`)이 없으면 「기술명」 SP 글자로 물러난다. 고유기술이 없는 장수(C·D급 · 도적)는
 * 줄을 남기되(진영의 인원이 보이게) 라벨 칸이 흐린 「—」다.
 */
function skillRow(unit: UnitState, mine: boolean, on: SkillRosterHooks): HTMLElement {
  const officer = combatantById.get(unit.officer);
  const skill = officer?.uniqueSkill ? skillById.get(officer.uniqueSkill) : undefined;
  const name = officer ? pickOfficerName(officer) : unit.officer;

  const row = el('div', 'sk-row');
  row.dataset.unit = unit.id;        // 스모크가 이것으로 줄을 센다
  row.dataset.side = mine ? 'mine' : 'foe';
  row.dataset.skill = skill?.id ?? '';

  const art = document.createElement('button');
  art.className = 'sk-art';
  art.dataset.action = 'officer';
  art.title = `${unit.piece} · ${name}`;
  if (hasArt(unit.officer)) {
    const img = document.createElement('img');
    img.alt = name;
    img.src = portraitUrl(unit.officer);
    art.append(img);
  } else {
    art.append(text('span', 'sk-art-name', name));
  }
  art.addEventListener('click', () => on.openUnit(unit.id));

  const banner = document.createElement('button');
  banner.className = 'sk-banner';
  banner.dataset.action = 'skill';
  if (skill) {
    // SP는 엔진의 `uniqueSkillCost` — 컬렉션 「고유기술 SP −1」이 붙으면 데이터 값과 다르다
    const sp = uniqueSkillCost(unit) ?? skill.spCost;
    banner.title = `${name} · 「${pickSkillName(skill)}」 SP ${sp}`;
    const img = document.createElement('img');
    img.alt = '';
    img.src = skillArtUrl(skill.id);
    img.addEventListener('error', () => { banner.dataset.noart = '1'; });
    const label = el('span', 'sk-label');
    const spCell = text('span', 'sk-sp', String(sp));
    spCell.prepend(spIcon());   // 「SP」 글자 대신 향로 그림(2026-10-16)
    label.append(text('span', 'sk-skill', `「${pickSkillName(skill)}」`), spCell);
    banner.append(img, label);
    banner.addEventListener('click', () => on.openSkill(skill.id));
  } else {
    banner.append(text('span', 'sk-skill', '—'));
    banner.disabled = true;
  }
  row.append(art, banner);
  return row;
}

// ── 판 한가운데 단추 하나 + 양옆 꺾쇠 (2026-12-14 기획자) ─────────────

interface PrepHandlers extends SkillRosterHooks {
  /** 배치를 마쳤다 */
  ready(): void;
  /** 정찰을 건너뛰고 전투를 시작한다 */
  begin(): void;
}

/** 꺾쇠로 돌리는 넷 — 처음엔 [준비완료](정찰이면 [전투 시작]). 전투 중 명령 돌림판과 같은 걸음이다 */
export const PREP_ITEMS = ['go', 'intel', 'order', 'skills'] as const;
export type PrepItem = (typeof PREP_ITEMS)[number];
/** 판 위에 뜨는 팝업 셋 — 한 번에 하나 */
type PrepPopup = Exclude<PrepItem, 'go'>;

export class PrepPanel {
  private last = '';
  private index = 0;
  private open: PrepPopup | null = null;
  private skillsKey = '';
  /** 날아가는 중인 단추 둘을 끝자리에 세우는 일 — 다음 꺾쇠가 먼저 부른다 */
  private landing: (() => void) | null = null;
  private readonly intel: IntelPopup;

  constructor(
    /** 판 한가운데 — 꺾쇠 · 단추 하나 · 꺾쇠 (`#ctx-prep`) */
    private readonly root: HTMLElement,
    intelRoot: HTMLElement,
    /** 순서 팝업 (`#order` — 그리기는 `OrderPanel`, 여기서는 열고 닫기만) */
    private readonly orderRoot: HTMLElement,
    /** 고유기술 팝업 (`#prepskills`) */
    private readonly skillsRoot: HTMLElement,
    private readonly tip: StatusPopup,
    private readonly humanSide: Side | null,
    private readonly on: PrepHandlers,
  ) {
    root.replaceChildren();
    root.dataset.phase = '';
    root.classList.add('hidden');
    this.intel = new IntelPopup(intelRoot, tip, humanSide, () => { if (this.open === 'intel') this.open = null; this.last = ''; });
    orderRoot.classList.add('hidden');
    skillsRoot.classList.add('hidden');
    // 팝업의 빈 곳을 누르면 닫힌다 — 판을 거의 덮어 「바깥을 누른다」만으로는 누를 자리가 좁다. 줄 · 단추는 제 일을 한다
    for (const pop of [intelRoot, orderRoot, skillsRoot]) {
      pop.addEventListener('click', (e) => {
        if (!(e.target as HTMLElement).closest('button, .ord-row')) this.closePopups();
      });
    }
  }

  /** 지금 판 가운데에 선 단추 — 확인 도구가 읽는다 */
  get current(): PrepItem { return PREP_ITEMS[this.index]!; }

  /**
   * @param remainingSec 남은 초 — 이제 판 가운데가 아니라 정보 줄의 시계가 센다(씬이 넘긴다). 여기서는 안 쓴다
   * @param locked 컬렉션 발동 장면이 도는 중 — 단추를 끈다(눌러도 판이 멈춰 있어 조용히 버려진다)
   */
  refresh(state: BattleState, phase: PlaybackPhase, locked = false): void {
    const on = isPrepPhase(phase);
    if (!on) {
      // 전투가 시작되면 팝업도 함께 걷는다 — 정찰 동안 열어 둔 채 시작을 누를 수 있다
      if (this.root.dataset.phase !== '') {
        this.root.dataset.phase = ''; this.root.replaceChildren(); this.last = ''; this.index = 0;
        this.root.classList.add('hidden');
      }
      this.closePopups();
      return;
    }
    this.root.classList.remove('hidden');

    const deploying = phase === 'deploying';
    const readyAlready = this.humanSide ? state.ready[this.humanSide] : true;
    const revealed = this.humanSide !== null && tacticsRevealed(state, this.humanSide);
    if (this.open === 'skills') this.drawSkills(state);

    // 언어도 키에 넣는다 (순서 판 · 카드와 같은 사정) — 안 넣으면 옛 언어로 남는다
    // 어느 단추가 섰는가(`index`)는 키에 안 넣는다 — 꺾쇠가 제자리에서 바꾸고 날려 보내는데(`turn`), 다시 그리면 날던 단추가 갈려 연출이 끊긴다
    const key = `${phase}|${readyAlready}|${revealed}|${this.open}|${locked}|${currentLang()}`;
    if (key === this.last) return;
    this.last = key;

    // 대기(내가 먼저 준비를 마쳤다)는 배치 단계 안의 걸음이다 — 전선의 `waiting`이 재생기에서 `deploying`으로 온다
    this.root.dataset.phase = !deploying ? 'scouting' : readyAlready ? 'waiting' : 'deploying';
    this.root.dataset.item = this.current;

    const go = button(deploying ? 'ready' : 'begin', t(deploying ? 'prep.ready' : 'prep.begin'), () => {
      if (deploying) this.on.ready(); else this.on.begin();
    }, 'go', 'cmd-ready');
    go.disabled = locked || (deploying && readyAlready);

    const intel = button('intel', t('prep.intel'), () => this.toggle('intel', state), undefined, 'cmd-intel');
    intel.disabled = locked || !revealed;
    // 꺼진 이유를 적는다 — 「아이템이 있어야 켜진다」(91쪽)는 눌러 봐서는 모른다
    intel.title = revealed ? '' : t('prep.intel.off');
    const order = button('order', t('prep.order'), () => this.toggle('order', state), undefined, 'stat-wt');
    const skills = button('skills', t('prep.skills'), () => this.toggle('skills', state), undefined, 'cmd-unique');
    order.disabled = skills.disabled = locked;

    const shown: Record<PrepItem, HTMLButtonElement> = { go, intel, order, skills };
    for (const item of PREP_ITEMS) {
      const b = shown[item];
      b.classList.add('pp-btn');
      b.hidden = item !== this.current;
      if (item !== 'go') b.classList.toggle('on', this.open === item);
    }
    const prev = arrow('prev', () => this.turn(-1));
    const next = arrow('next', () => this.turn(1));
    this.landing?.();
    this.root.replaceChildren(prev, go, intel, order, skills, next);
  }

  /**
   * 꺾쇠 — 한 칸 돌린다. 열어 둔 팝업은 그대로 둔다(단추를 다시 누르거나 판을 누르면 닫힌다).
   *
   * **총알처럼 날린다** (2026-12-14 기획자) — 지금 단추는 누른 꺾쇠 쪽으로 슉 날아가 사라지고, 다음 단추는 반대편에서 슉 날아와 선다.
   * ▶면 오른쪽으로 나가고 왼쪽에서 들어오며, ◀는 그 반대다. 나가는 단추는 제자리에 띄워(`.pp-leaving`) 들어오는 단추와 겹쳐 지나가게 한다.
   * 날고 있을 때 또 누르면 앞의 비행을 끝자리로 세우고 새로 날린다 — 빠르게 두 번 누른 것이 한 칸으로 읽히지 않게, 바꾸는 것은 누른 그 자리에서다
   */
  private turn(dir: 1 | -1): void {
    this.landing?.();
    const from = this.shownButton();
    this.index = (this.index + dir + PREP_ITEMS.length) % PREP_ITEMS.length;
    this.root.dataset.item = this.current;
    const to = this.shownButton(this.current);
    for (const b of this.root.querySelectorAll<HTMLButtonElement>('.pp-btn')) b.hidden = b !== to;
    if (!from || !to || from === to || typeof to.animate !== 'function'
      || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

    from.hidden = false;
    from.classList.add('pp-leaving');
    const far = this.root.clientWidth * FLY_REACH;
    const out = from.animate([
      { transform: 'translateX(0) scaleX(1)', opacity: 1 },
      { transform: `translateX(${dir * far}px) scaleX(${FLY_STRETCH})`, opacity: 0 },
    ], { duration: FLY_OUT_MS, easing: 'cubic-bezier(.55, 0, 1, .45)', fill: 'forwards' });
    const arrive = to.animate([
      { transform: `translateX(${-dir * far}px) scaleX(${FLY_STRETCH})`, opacity: 0 },
      { transform: 'translateX(0) scaleX(1)', opacity: 1 },
    ], { duration: FLY_IN_MS, delay: FLY_IN_DELAY_MS, easing: 'cubic-bezier(0, .55, .25, 1)', fill: 'backwards' });
    const land = (): void => {
      if (this.landing !== land) return;
      this.landing = null;
      out.cancel(); arrive.cancel();
      from.classList.remove('pp-leaving');
      from.hidden = from !== this.shownButton(this.current);
    };
    this.landing = land;
    arrive.addEventListener('finish', land);
  }

  /** 그 칸의 단추 — 없으면 지금 보이는 단추. [준비완료]와 [전투 시작]은 같은 칸(`go`)이다 */
  private shownButton(item?: PrepItem): HTMLButtonElement | null {
    for (const b of this.root.querySelectorAll<HTMLButtonElement>('.pp-btn')) {
      const own = b.classList.contains('go') ? 'go' : b.dataset.action;
      if (item ? own === item : !b.hidden) return b;
    }
    return null;
  }

  private toggle(which: PrepPopup, state: BattleState): void {
    const was = this.open;
    this.closePopups();
    if (was === which) return;
    this.open = which;
    if (which === 'intel') this.intel.toggle(state);
    else if (which === 'order') this.orderRoot.classList.remove('hidden');
    else { this.skillsKey = ''; this.drawSkills(state); this.skillsRoot.classList.remove('hidden'); }
    this.last = '';
  }

  private drawSkills(state: BattleState): void {
    const key = skillRosterKey(state);
    if (key === this.skillsKey) return;
    this.skillsKey = key;
    this.skillsRoot.replaceChildren(...renderSkillRoster(state, this.humanSide, this.on));
  }

  /** 판 가운데 단추를 잠깐 숨긴다 — 동점 주사위 · 컬렉션 장면이 같은 자리에서 돈다 */
  dim(on: boolean): void {
    if (this.root.classList.contains('dimmed') !== on) this.root.classList.toggle('dimmed', on);
  }

  /** 팝업 셋을 닫는다 — 판 아무 데나 누르면 (6단계 확정 5). 단추의 켜짐 표시는 다음 `refresh()`가 맞춘다 */
  closePopups(): void {
    if (this.open === null) return;
    this.open = null;
    this.intel.close();
    this.orderRoot.classList.add('hidden');
    this.skillsRoot.classList.add('hidden');
    this.last = '';
  }

  /** 팝업이 열렸는가 · 몇 줄인가 — 스모크용 */
  get debugIntel(): { open: boolean; rows: number } {
    return { open: this.intel.isOpen, rows: this.intel.rows };
  }
}

/** 꺾쇠의 비행 — 판 폭에 대한 날아가는 거리 · 날 때 가로로 늘어나는 배율 · 나가기 · 들어오기(조금 늦게 출발해 나가는 단추와 엇갈린다) */
const FLY_REACH = 0.6;
const FLY_STRETCH = 1.3;
const FLY_OUT_MS = 170;
const FLY_IN_MS = 230;
const FLY_IN_DELAY_MS = 60;

/** 판 양옆의 파란 겹꺾쇠 — 정책 덱의 꺾쇠 그림(`icons/policy/chevron-blue.png`)을 돌려 쓴다 */
function arrow(dir: 'prev' | 'next', onClick: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.className = `pp-arrow pp-${dir}`;
  b.dataset.action = dir;
  b.setAttribute('aria-label', dir === 'prev' ? '◀' : '▶');
  const img = document.createElement('img');
  img.src = 'icons/policy/chevron-blue.png';
  img.alt = '';
  img.draggable = false;
  b.append(img);
  b.addEventListener('click', onClick);
  return b;
}

// ── [책략 확인] → 적 책략 팝업 (91쪽) ────────────────────────────

/**
 * 적 장수마다 한 줄 — [장수] [지력] [책략목록]. 책략을 누르면 설명 팝업(`#tip`)이 그 위에 하나 더 뜬다.
 *
 * 지력은 **부상을 반영한 값**(`officerStats`, 엔진이 저항 판정에 쓰는 것과 같다)이다 — 환술이 먹힐지 가늠하는 칸이다.
 * 판 위에 뜨는 층(`#intel`)이라 판을 가리지만, 배치 중에는 판을 오래 볼 일이 없고 닫는 길이 셋이다(× · 단추 · 전투 시작).
 */
class IntelPopup {
  private open = false;
  rows = 0;

  constructor(
    private readonly root: HTMLElement, private readonly tip: StatusPopup, private readonly humanSide: Side | null,
    /** × 로 닫았다 — 판 가운데 단추의 켜짐 표시를 맞춘다 */
    private readonly onClosed: () => void,
  ) {
    root.classList.add('hidden');
    root.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).dataset.action === 'closeIntel') { this.close(); this.onClosed(); }
    });
  }

  get isOpen(): boolean { return this.open; }

  toggle(state: BattleState): void {
    if (this.open) this.close();
    else this.show(state);
  }

  close(): void {
    if (!this.open) return;
    this.open = false;
    this.root.classList.add('hidden');
    this.tip.hide();
  }

  private show(state: BattleState): void {
    this.open = true;
    const mine = mineOf(this.humanSide);

    const head = el('div', 'intel-head');
    const close = text('button', 'intel-close', '×');
    close.dataset.action = 'closeIntel';
    head.append(text('span', 'intel-title', t('intel.title')), close);

    const table = el('div', 'intel-table');
    table.append(
      text('span', 'intel-th', t('intel.officer')),
      text('span', 'intel-th', t('intel.intellect')),
      text('span', 'intel-th', t('intel.tactics')),
    );
    const foes = Object.values(state.units).filter((u) => u.side !== mine);
    for (const unit of foes) table.append(...this.row(unit));
    this.rows = foes.length;

    this.root.replaceChildren(head, table);
    this.root.classList.remove('hidden');
  }

  private row(unit: UnitState): HTMLElement[] {
    const officer = combatantById.get(unit.officer);
    const who = el('span', 'intel-who');
    who.dataset.unit = unit.id;
    who.append(text('span', 'intel-pc', unit.piece), text('span', 'intel-name', officer ? pickOfficerName(officer) : unit.officer));

    const int = text('span', 'intel-int', String(officerStats(unit).intellect));

    const list = el('span', 'intel-tactics');
    list.dataset.unit = unit.id;
    for (const id of unit.tactics) {
      const def = tacticById.get(id);
      if (!def) continue;
      const chip = text('button', `chip ${def.school}`, pickTacticName(def));
      chip.dataset.tactic = id;
      // 태학 개량형이면 이름 앞에 옥색 마름모 (`upgradeMark.ts`)
      const mark = upgradeMark(def);
      if (mark) chip.prepend(mark);
      chip.addEventListener('click', () => this.tip.showRaw('tactic', pickTacticName(def), pickTacticText(def),
        t('ins.tacticTail', { level: def.level, mp: def.mpCost })));
      list.append(chip);
    }
    // 척후기를 들었는데 비어 있으면 정말로 안 배운 것이다 — 가린 것이 아니다(가렸다면 단추가 꺼져 있다)
    if (unit.tactics.length === 0) list.append(text('span', 'intel-none', t('intel.none')));
    return [who, int, list];
  }
}

// ── 작은 도우미 ───────────────────────────────────────────────────

function button(action: string, label: string, onClick: () => void, tone?: 'go', icon?: GameIconName): HTMLButtonElement {
  const b = document.createElement('button');
  b.dataset.action = action;
  if (icon) b.append(gameIconEl(icon, label, true));
  else b.textContent = label;
  if (tone) b.classList.add(tone);
  b.addEventListener('click', onClick);
  return b;
}

function el(tag: string, className: string): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  return node;
}

function text(tag: string, className: string, value: string): HTMLElement {
  const node = el(tag, className);
  node.textContent = value;
  return node;
}
