/**
 * 맥락 판 — 아래 칸 오른쪽 `#ctx` (pptx 94~97쪽, 전투 UI 개편 4단계 · 2026-10-06)
 *
 * 명령 판(왼쪽)에서 고른 것을 **이어 받는 자리**다. 판을 덮지 않으므로 맵을 보며 고른다 — 옛 확인창
 * (`.cast-confirm`)과 고유기술 물음(`.ctl-prompt`)이 판 한가운데에 떠서 정작 대상을 가리던 것이 없어졌다.
 *
 * | 흐름 | 뜨는 것 (`data-view`) |
 * |---|---|
 * | 고유기술 물음 | 「고유기술을 쓰시겠습니까?」 · 발동 시간 · [미사용] · [사용 (SP n)] (`ask`) — 기술은 왼쪽 카드의 라벨이 보여 준다 |
 * | 〃 + 일기토 · 설전 | 「이번 차례에 하나만」 · [일기토 신청] · [설전 신청] — 쓸 수 있는 것만 (`ask`, GDD §3.11) |
 * | 대결 상대 고르기 · 확인 | 「상대를 고르세요」(`challenge`) · 예보(`duelForecast`)를 보여 주는 확인창(`confirm` · `data-kind="challenge"`) |
 * | 명령 선택 | **지금 차례 장수** — 장수 카드 하나(`renderOfficerCard`) — 장수 팝업 · 적 차례 카드와 같은 꼴 (`self`, 2026-10-07 기획자 지정 · 2026-10-09 105쪽 꼴로) |
 * | 조준 | 판 없이 두루마리 한 장 — 그림 · 비용 · 효과문, 오른쪽 위 금테 [되감기] = 취소 (`aim` · `challenge`). 「대상을 선택해주세요」는 판 위에 뜬다(`#aimtip`) |
 * | 책략 | 목록 + [취소] (`list`) |
 * | 확인 | 공격(데미지 · 치명타) · 책략 · 아이템(그림 + 「누구에게 사용합니다」 + 성공률) · 명상(회복량) · 대기 + [취소][확인] (`confirm`) |
 * | 적 차례 | 비어 있음 → 적이 겨눈 장수의 카드 (`target`) |
 *
 * **전투 화면 개편 2 · 4단계 (2026-12-02 기획자)** — 묻는 것 · 고르는 것은 **판 위 팝업**(`#askpop` 안의 `#ctx-flow`)으로 갔다.
 * 장수 팝업처럼 그 상황이 생길 때 뜬다(위 · 아래 가운데 — 카메라가 장수를 판 가운데에 두므로, 장수가 없는 쪽을 씬이 `place`로 알려 준다). 아래 칸에는 장수 카드
 * (`self` · `target`)만 남는다(`#ctx-card`). 팝업에 뜨는 것: 고육지책 물음 · 책략 목록 · 조준 · 대결 상대 고르기 · 확인창.
 * **안 뜨는 것**: 고유기술 · 일기토/설전 물음(명령 돌림판의 맨 앞 칸이 갈음한다) · 이동 · 공격의 「…을 선택해주세요」.
 * **2026-12-16 기획자가 걷은 것**: 이동 확정(대신 돌림판의 [되돌리기]) · 「공격 범위 안에 적이 없습니다」(꼬마의 말풍선) · 아이템 목록(하나뿐이다).
 *
 * **숫자는 엔진이 낸다** — `forecastAttack` · `illusionChance` · `meditateGain` · `tacticMpCost`.
 * 화면이 공식을 다시 적으면 표시만 조용히 어긋난다(CLAUDE.md).
 */

import {
  duelForecast, forecastAttack, gaugeOf, illusionChance, isTerrainTactic, meditateGain, officerStats, tacticMpCost, uniqueSkillCost, usableItemOf,
} from '@samchess/rules';
import type { BattleState, DuelKind, Side, TacticId, UnitId, UnitState } from '@samchess/rules';
import { combatantById, skillById, tacticById } from '@samchess/data';
import { itemImage } from '../screens/itemText.ts';
import { upgradeMark } from './upgradeMark.ts';
import { emblemUrl } from './statusChips.ts';
import type { PlaybackPhase } from '../battle/playback.ts';
import { currentLang, t } from '../i18n/index.ts';
import {
  castDelayNote, pickMarketItemName, pickMarketItemText,
  pickOfficerName, pickSkillName, pickSkillText, pickTacticName, pickTacticText,
} from '../i18n/story.ts';
import { josaOf } from './eventText.ts';
import type { CommandFlow, Confirm, Step } from './commandFlow.ts';
import { cardStanding, officerCardKey, renderOfficerCard } from './officerCard.ts';
import type { StatusPopup } from './statusPopup.ts';
import { gameIconEl, gameIconUrl, type GameIconName } from './gameIcon.ts';
import { actionSheetUrl, ACTION_FRAME_COUNT, hasArt, skillArtUrl } from './art.ts';
import { plateScript } from './orderPanel.ts';
import { spIcon } from './spIcon.ts';
import { skillPanelGroup } from '../screens/SkillModal.tsx';
import { standScale } from '../screens/OfficerArt.tsx';
import { isPrepPhase } from './deployPanel.ts';

/** 책략 칸 수 — 한 장수가 배우는 책략의 끝(Lv9 = 8종) */
const TACTIC_SLOTS = 8;

export interface ContextHandlers {
  cancel(): void;
  commit(): void;
  useUnique(): void;
  skipUnique(): void;
  /** 고육지책 — 이번 차례에 짝을 칠 것인가 */
  answerBitter(yes: boolean): void;
  /** 일기토 · 설전 [신청] */
  startChallenge(kind: DuelKind): void;
  pickTactic(id: string): void;
}

export class ContextPanel {
  private lastKey = '';
  private cardKey = '';

  constructor(
    /** 팝업 속 — 물음 · 목록 · 조준 · 확인 */
    private readonly root: HTMLElement,
    private readonly tip: StatusPopup,
    private readonly flow: CommandFlow,
    private readonly on: ContextHandlers,
    /** 아래 칸 — 장수 카드(지금 차례 · 적이 겨눈 장수) */
    private readonly card: HTMLElement,
    /** 팝업 틀 — 띄울 것이 없으면 숨는다 */
    private readonly pop: HTMLElement,
  ) {
    root.replaceChildren();
    root.dataset.view = 'empty';
    card.replaceChildren();
    card.dataset.view = 'empty';
    pop.classList.add('hidden');
  }

  /** 팝업이 떠 있는가 — 씬이 자리를 정할 때 본다 */
  get open(): boolean { return !this.pop.classList.contains('hidden'); }

  /**
   * 팝업 자리 — 판의 위 · 아래 가운데, 지금 차례 장수 · 겨눈 장수가 없는 쪽.
   * **고르는 중(조준 · 대결 상대)의 두루마리는 지도 바로 밑**(`under`) — 위가 지도의 검은 여백이 시작되는 자리이고 아래 칸(장수 카드)을 덮는다
   * (2026-12-11 기획자 — 판 전체로 물러난 지도에서 팝업이 후보 칸을 덮어 판으로는 못 골랐다 · 2026-12-16 책략 · 아이템 · 고유기술 · 대결 전부로).
   * `mapBottom`은 판(`#board`) 안 px
   */
  place(pos: 'top' | 'bottom', mapBottom: number | null = null): void {
    const under = this.root.dataset.aim !== undefined && mapBottom !== null;
    const want = under ? 'under' : pos;
    if (this.pop.dataset.pos !== want) this.pop.dataset.pos = want;
    const top = under ? `${Math.round(mapBottom)}px` : '';
    if (this.pop.style.getPropertyValue('--ask-under') !== top) {
      if (top) this.pop.style.setProperty('--ask-under', top);
      else this.pop.style.removeProperty('--ask-under');
    }
  }

  /**
   * @param aimedAt 적 차례에 그 적이 겨눈 장수 — 씬이 엔진 이벤트(`attacked` · `tacticCast` …의 `target`)에서 모은다.
   *   온라인에서는 상대의 의도가 오지 않고 이벤트만 오므로 이것이 유일한 길이다.
   */
  refresh(
    state: BattleState, side: Side | null, phase: PlaybackPhase, busy: boolean, aimedAt: UnitId | null,
    /** 지금(또는 방금) 차례인 장수 — 적 차례에 아래 칸이 그 적의 카드를 그린다(옛 명령 판의 `card`가 하던 일, 5단계) */
    actor: UnitId | null = null,
    /** 배치 · 정찰에 판에서 누른 장수 — 아래 칸 카드가 그 장수를 그린다 (2026-12-14 기획자 — 장수 팝업 대신) */
    picked: UnitId | null = null,
  ): void {
    const unit = state.activeUnit ? state.units[state.activeUnit] : undefined;
    const mine = phase === 'awaitingInput' && !busy && !!unit && !!side;
    const target = phase === 'aiThinking' && aimedAt ? state.units[aimedAt] : undefined;
    const step = this.flow.step;
    // 아래 칸의 장수 카드 — 내 차례면 그 장수, 적 차례면 **움직이는 적**(5단계 — 옛 명령 판이 따로 그리던 것을 한 칸으로),
    // 그 적이 아직 없으면 적이 겨눈 장수
    const enemy = phase === 'aiThinking' && actor ? state.units[actor] : undefined;
    const pick = isPrepPhase(phase) && picked ? state.units[picked] : undefined;
    const cardView = pick ? 'picked' : mine ? 'self' : cardStanding(enemy) ? 'actor' : cardStanding(target) ? 'target' : 'empty';
    const shown = cardView === 'picked' ? pick : cardView === 'self' ? unit : cardView === 'actor' ? enemy : cardView === 'target' ? target : undefined;
    const cardKey = `${cardView}|${shown ? officerCardKey(state, shown) : ''}`;
    if (cardKey !== this.cardKey) {
      this.cardKey = cardKey;
      this.card.dataset.view = cardView;
      this.card.replaceChildren(...(shown ? [renderOfficerCard(state, shown, this.tip)] : []));
    }

    // 팝업 — 묻는 것 · 고르는 것만. 이동 · 공격의 안내와 고유기술 · 대결 물음은 명령 돌림판이 갈음한다(파일 머리)
    const view = !mine ? 'empty'
      : step.k === 'menu' ? (this.flow.bitterAsking(state, side) ? 'ask' : 'empty')
      : step.k === 'move' || step.k === 'attack' || step.k === 'none' ? 'empty'
      : step.k;

    // 언어도 열쇠에 든다 — 빼면 언어를 바꿔도 떠 있는 물음 · 확인창이 옛 언어로 남았다(2026-12-03 기획자)
    const key = `${view}|${currentLang()}|${this.flow.version}|${state.time}|${JSON.stringify(state.activeTurn)}`
      + `|${unit ? `${unit.mp}/${unit.hp}/${unit.itemUsed}` : ''}|${state.sp.P1}|${state.sp.P2}`;
    if (key === this.lastKey) return;
    this.lastKey = key;

    this.root.dataset.view = view;
    delete this.root.dataset.kind;
    delete this.root.dataset.aim;
    const out: HTMLElement[] = [];
    if (view === 'ask') this.ask(out, state, side!, unit!);
    else if (view !== 'empty') this.stepView(out, state, side!, unit!, step);
    this.root.replaceChildren(...out);
    this.pop.classList.toggle('hidden', view === 'empty');
    this.pop.dataset.view = view;
    // 확인창(공격 · 책략 · 고유기술 · 아이템 · 명상 · 대기 · 대결 신청)은 한 꼴 — 판 가운데 같은 크기의 정사각, 단추는 바닥에 같은 크기
    // (5차, 2026-12-03 기획자). 고르는 목록 · 조준 안내는 위 · 아래 가운데 넓은 꼴 그대로
    // 고육지책의 물음도 고유기술 확인창과 같은 꼴이다 (2026-12-16 기획자)
    this.pop.toggleAttribute('data-confirm', view === 'confirm' || this.root.dataset.kind === 'bitter');
    // 조준은 가죽 판 없이 두루마리만 (2026-12-16 기획자)
    this.pop.toggleAttribute('data-bare', this.root.dataset.aim !== undefined);
  }

  // ── 고유기술 물음 (확정 5) ─────────────────────────────────────

  /**
   * [고유기술 (SP n)] · [일기토 신청] · [설전 신청] · [건너뛰기] — 위에서 아래로 (2026-11-06 기획자 지정).
   * **기술 이름 · 라벨 그림은 안 싣는다**(2026-10-09) — 무엇인지는 왼쪽 장수 카드의 고유기술 라벨이 보여 주고, 누르면 설명이 뜬다.
   * 「이번 차례에 하나만」 · 「발동 시간 즉시」 줄도 뺐다(11-06) — 칸이 넘쳐 스크롤이 생겼다. 머리 한 줄은 「명령을 선택해주세요.」(대결이 없으면 예전 물음).
   */
  private ask(out: HTMLElement[], state: BattleState, side: Side, unit: UnitState): void {
    // 주유 「고육지책」 — 차례마다 묻는다(고유기술 · 대결 물음이 먼저다)
    if (this.flow.bitterAsking(state, side)) {
      this.root.dataset.kind = 'bitter';
      out.push(text('div', 'cx-q', t('bitter.ask.q')));
      out.push(...skillLabel(unit));
      const yes = button('bitterYes', t('bitter.ask.yes'), () => this.on.answerBitter(true), 'go');
      const no = button('bitterNo', t('bitter.ask.no'), () => this.on.answerBitter(false));
      // 튜토리얼 안내가 답을 정했으면 다른 단추는 꺼 둔다
      const only = this.flow.bitterOnly;
      yes.disabled = only === 'no';
      no.disabled = only === 'yes';
      const row = buttons(yes, no);
      row.classList.add('cx-stack');
      out.push(row);
      return;
    }
    const c = this.flow.commands(state, side);
    const duels = (['duel', 'debate'] as const).filter((k) => c?.[k]);
    // 대결도 쓸 수 있으면 「명령을 선택해주세요.」, 고유기술만이면 예전 물음 — 칸 머리가 비지 않게 (2026-11-06 기획자)
    out.push(text('div', 'cx-q', t(duels.length ? 'duel.ask.q' : 'cx.ask.q')));

    const go: HTMLElement[] = [];
    if (c?.unique) {
      const skill = skillById.get(combatantById.get(unit.officer)!.uniqueSkill!)!;
      // 시전이 늦게 터지는 기술만 **누르기 전에** 알린다 — 누르는 순간 차례가 끝난다. 즉시 기술은 줄을 안 띄운다
      if (skill.castDelay > 0) {
        const delay = text('div', 'cx-delay', castDelayNote(skill));
        delay.dataset.delayed = '1';
        out.push(delay);
      }
      go.push(button('useUnique', t('cx.ask.use', { sp: uniqueSkillCost(unit) ?? skill.spCost }), () => this.on.useUnique(), 'go', 'cmd-unique'));
    }
    for (const kind of duels) {
      const b = button(`challenge-${kind}`, t('duel.ask.challenge', { kind: t(`duel.kind.${kind}`) }), () => this.on.startChallenge(kind), 'go', kind === 'duel' ? 'cmd-duel' : 'cmd-debate');
      b.dataset.duel = kind;
      go.push(b);
    }

    // [건너뛰기]는 맨 아래 — 쓰는 단추들이 위
    const skip = button('skipUnique', t('cx.ask.skip'), () => this.on.skipUnique());
    // 튜토리얼 안내가 「고유기술을 쓰세요」인 단계 — [건너뛰기]는 꺼 둔다(누르면 누를 것이 안 남는다)
    skip.disabled = this.flow.skipLocked;
    const row = buttons(...go, skip);
    row.classList.add('cx-stack');
    out.push(row);
  }

  // ── 명령을 고른 뒤 ─────────────────────────────────────────────

  private stepView(out: HTMLElement[], state: BattleState, side: Side, unit: UnitState, step: Step): void {
    const cancel = (): HTMLElement => button('cancel', t('cmd.cancel'), () => this.on.cancel());
    switch (step.k) {
      case 'list':
        this.root.dataset.kind = step.kind;
        out.push(text('div', 'cx-cap', t('cx.tactic.pick')), this.tacticList(state, side, unit), buttons(cancel()));
        return;
      case 'aim':
        this.root.dataset.kind = this.root.dataset.aim = step.kind;
        out.push(aimScroll(unit, step.kind, step.tactic), this.cancelDisc());
        return;
      case 'challenge':
        this.root.dataset.kind = this.root.dataset.aim = step.kind;
        out.push(duelScroll(step.kind), this.cancelDisc());
        return;
      case 'confirm': {
        this.confirm(out, state, unit, step.c);
        const ok = button('commit', t('cx.ok'), () => this.on.commit(), 'go');
        const no = button('cancel', t('cmd.cancel'), () => this.on.cancel());
        // 확인창은 전부 두 층 — 한 단추가 폭 전체를 쓰고 **[확인]이 맨 아래**다 (2026-10-09 기획자 지정 —
        // 대기에서 시작해 공격 · 책략 · 아이템까지 통일했다). 손가락이 마지막에 닿는 자리가 진행하는 단추다
        const row = buttons(no, ok);
        row.classList.add('cx-stack');
        out.push(row);
        return;
      }
    }
  }

  /** 조준의 취소 — 두루마리 오른쪽 위의 금테 원 + 되감기(명령 돌림판의 [되돌리기]와 같은 그림). 5초마다 광택 (2026-12-16 기획자) */
  private cancelDisc(): HTMLElement {
    const b = document.createElement('button');
    b.className = 'cx-disc';
    b.dataset.action = 'cancel';
    b.title = t('cmd.cancel');
    b.setAttribute('aria-label', t('cmd.cancel'));
    const img = document.createElement('img');
    img.src = 'icons/mark/mk-replay.png';
    img.alt = '';
    b.append(img);
    b.addEventListener('click', () => this.on.cancel());
    return b;
  }

  private tacticList(state: BattleState, side: Side, unit: UnitState): HTMLElement {
    // 두 열 — 한 열로는 넷째 줄부터 칸 아래로 잘려 스크롤했다(Lv9 = 8종, 2026-10-08)
    const list = el('div', 'cx-list cx-list-tactics');
    const usable = this.flow.commands(state, side)?.tactics ?? {};
    for (const id of unit.tactics) {
      const def = tacticById.get(id)!;
      const row = document.createElement('button');
      row.className = 'cx-row';
      row.dataset.tactic = id;
      row.disabled = !usable[id];
      row.title = pickTacticText(def);
      row.setAttribute('aria-label', pickTacticName(def));
      // 이름 대신 책략 엠블럼(상태 칩과 같은 그림, 2026-10-16 기획자 지정) — 개량형은 원본의 엠블럼에 옥색 마름모로 갈린다.
      // 마름모는 엠블럼 왼쪽 아래 귀퉁이에 얹는다 — 칸 왼쪽 테에 두면 가운데 놓인 엠블럼에 가려졌다.
      // 그림이 없으면 이름 글자로 물러난다(마름모는 칸 왼쪽 테로)
      const mark = upgradeMark(def);
      const box = el('span', 'ic');
      const icon = document.createElement('img');
      icon.alt = '';
      icon.src = emblemUrl(def.base ?? id);
      icon.addEventListener('error', () => box.replaceWith(...(mark ? [mark] : []), text('span', 'nm', pickTacticName(def))));
      box.append(icon);
      if (mark) box.append(mark);
      row.append(box, mpCost('cost', tacticMpCost(unit, id)));
      row.addEventListener('click', () => this.on.pickTactic(id));
      list.append(row);
    }
    // 빈 칸 — 책략은 Lv9에 8종까지라 두 열 × 네 줄을 늘 미리 깐다(판 크기가 장수마다 출렁이지 않게, 2026-12-06 기획자).
    // 아직 안 배운 칸은 회색 두루마리 + 수비군 설정의 빈 책략 그림 + 회색 MP 0
    for (let i = unit.tactics.length; i < TACTIC_SLOTS; i++) {
      const slot = el('div', 'cx-row cx-slot');
      slot.dataset.empty = '';
      const box = el('span', 'ic');
      const icon = document.createElement('img');
      icon.alt = '';
      icon.src = gameIconUrl('tactic-empty');
      box.append(icon);
      slot.append(box, mpCost('cost', 0));
      list.append(slot);
    }
    return list;
  }

  // ── 확인창 넷 (94~96쪽) ────────────────────────────────────────

  /**
   * 대결 신청 확인창 (2026-12-16 기획자 — 순서 · 고유기술 팝업과 같은 나무 판 + 명패 「일기토 | 설전」, 화면의 60% × 40%).
   * 라벨 그림(S · E 금룡 프레임) · [건 쪽 꼬마] [일기토|설전 아이콘(붉은 네온 1초)] [받는 쪽 꼬마] · 「신청합니까?」.
   * 꼬마마다 머리 위에 [전의|정신력 값], 발 아래에 [무력|지력 값] + 공격권을 쥐고 시작하는 쪽(엔진의 예보)은 그 오른쪽에 북.
   * 받는 팝업은 따로 그린다(`duelLayer.ts`).
   */
  private challengeConfirm(out: HTMLElement[], state: BattleState, me: UnitState, target: UnitId, kind: DuelKind): void {
    const name = t(`duel.kind.${kind}`);
    const plate = text('div', 'sk-plate cx-duel-plate', name);
    plate.dataset.script = plateScript();
    const banner = el('div', 'cx-duel-banner ofcard-skillframe');
    banner.dataset.tierGroup = 's-e';
    const art = document.createElement('img');
    art.alt = '';
    art.src = `duel/label-${kind}.jpg`;
    banner.append(art);
    out.push(plate, banner);
    const statOf = (u: UnitState): number => (kind === 'duel' ? officerStats(u).might : officerStats(u).intellect);
    const statKey = kind === 'duel' ? 'might' : 'intellect';
    const f = duelForecast(state, me.id, target, kind);
    const holder = f ? (f.iHold ? me.id : target) : null;
    const side = (u: UnitState, cls: 'me' | 'foe'): HTMLElement => {
      const col = el('div', `cx-duel-side ${cls}`);
      col.dataset.unit = u.id;
      const who = whoOf(state, u.id);
      col.title = who;
      const fig = el('div', 'cx-duel-fig');
      if (hasArt(u.officer)) {
        // 꼬마 — 액션 시트의 서 있는 칸(OfficerStand와 같은 그림 · 같은 크기 보정). 받는 쪽은 감싼 칸을 뒤집어 건 쪽을 마주본다
        const wrap = el('span', 'cx-duel-chibi-box');
        const chibi = el('span', 'cx-duel-chibi');
        chibi.style.backgroundImage = `url(${actionSheetUrl(u.officer)})`;
        chibi.style.backgroundSize = `${ACTION_FRAME_COUNT * 100}% 100%`;
        const k = standScale(u.officer);
        if (k !== 1) chibi.style.transform = `scale(${k})`;
        wrap.append(chibi);
        fig.append(wrap);
      } else {
        fig.append(text('span', 'cx-duel-who', who));
      }
      // 머리 위 — 게이지(대결 층과 같은 그림) · 발 아래 — 능력치(장수 카드의 그림) + 선공이면 북
      const gauge = el('div', 'cx-duel-line cx-duel-gauge');
      gauge.append(gameIconEl(kind === 'duel' ? 'stat-morale' : 'stat-mental', t(`duel.gauge.${kind}`)), text('b', '', String(gaugeOf(u, kind))));
      const line = el('div', 'cx-duel-line');
      const stat = document.createElement('img');
      stat.className = 'cx-duel-stat';
      stat.src = `icons/stat-${statKey}.png`;
      stat.alt = stat.title = t(`duel.stat.${kind}`);
      line.append(stat, text('b', '', String(statOf(u))));
      if (u.id === holder) {
        col.dataset.holder = '1';
        const drum = gameIconEl('duel-initiative', t('duel.confirm.first', { who }));
        drum.classList.add('cx-duel-drum');
        line.append(drum);
      }
      col.append(gauge, fig, line);
      return col;
    };
    const stage = el('div', 'cx-duel-stage');
    stage.dataset.holder = holder === null ? '' : holder === me.id ? 'me' : 'foe';
    const vs = el('div', 'cx-duel-vs');
    vs.append(gameIconEl(kind === 'duel' ? 'cmd-duel' : 'cmd-debate', name));
    stage.append(side(me, 'me'), vs, side(state.units[target]!, 'foe'));
    out.push(stage, text('div', 'cx-q', t('duel.confirm.ask')));
  }

  private confirm(out: HTMLElement[], state: BattleState, caster: UnitState, c: Confirm): void {
    this.root.dataset.kind = c.k === 'cast' ? c.kind : c.k;
    switch (c.k) {
      case 'attack': {
        const f = forecastAttack(state, caster.id, c.target);
        const who = whoOf(state, c.target);
        out.push(text('div', 'cx-q', t('cx.confirm.attack', { who, j: josaOf(who, '을를') })));
        if (!f) return;
        if (f.victim !== c.target) {
          // 「고육지책」 — 실제로 맞는 쪽이 다르다. 숫자는 그 쪽의 것이다
          const victim = whoOf(state, f.victim);
          out.push(text('div', 'cx-sub', t('cx.confirm.redirect', { who: victim, j: josaOf(victim, '이가') })));
        }
        if (f.execute) {
          out.push(rate(t('cx.damage'), t('board.instantKill'), 'execute'));
          return;
        }
        // [공격 그림] 피해 [크리티컬 그림] 확률 — 한 줄 (5차, 2026-12-03 기획자)
        const pair = el('div', 'cx-rates');
        pair.append(rate(t('cx.damage'), `${f.normal}-${f.critical}`, 'damage'), rate(t('cx.critical'), `${f.criticalRate}%`, 'critical'));
        out.push(pair);
        return;
      }
      case 'cast': {
        const target = typeof c.target === 'string' ? c.target : undefined;
        const tile = typeof c.target === 'object' ? c.target : undefined;
        // 두 줄 — 「누구에게 | 13, 10 칸에」 · 「사용합니다 | 시전합니다」 (2026-12-16 기획자). 겨눈 것이 없으면 첫 줄은 비운다
        const lines = el('div', 'cx-to');
        lines.append(
          text('div', 'cx-q', target ? t('cx.to.unit', { who: whoOf(state, target) }) : tile ? t('cx.to.tile', { x: tile.x + 1, y: tile.y + 1 }) : '\u00a0'),
          text('div', 'cx-q', t(c.kind === 'unique' ? 'cx.cast' : 'cx.use')),
        );
        if (c.kind === 'unique') { out.push(lines, ...skillLabel(caster)); return; }
        // [그림] + 두 줄, 반 줄 띄고 「성공률 X%」 — 굴림이 없는 책략(지원책 · 칸) · 아이템은 언제나 통한다(100%)
        const chance = c.kind === 'tactic' ? illusionChance(state, caster.id, c.tactic!, target) ?? 100 : 100;
        const row = el('div', 'cx-pick');
        row.dataset.kind = c.kind;
        row.append(castIcon(caster, c.kind, c.tactic), lines);
        const odds = text('div', 'cx-chance', t('cx.rate', { n: chance }));
        odds.dataset.rate = String(chance);
        odds.dataset.level = chance >= 80 ? 'high' : chance >= 40 ? 'mid' : 'low';
        out.push(row, odds);
        return;
      }
      case 'meditate': {
        const gain = el('div', 'cx-gain');
        gain.dataset.gain = String(meditateGain(state, caster.id));
        gain.append(gameIconEl('stat-mp', 'MP'), `+ ${gain.dataset.gain}`);
        out.push(gain, text('div', 'cx-q', t('cx.recover')));
        return;
      }
      case 'challenge':
        this.challengeConfirm(out, state, caster, c.target, c.kind);
        return;
      case 'endTurn':
        out.push(text('div', 'cx-q', t('cx.confirm.endTurn')));
        return;
    }
  }
}

/** 시전할 것의 이름 — 책략 · 아이템 · 고유기술 */
function castLabel(unit: UnitState, kind: 'tactic' | 'item' | 'unique', tactic?: string): string {
  if (kind === 'tactic') return pickTacticName(tacticById.get(tactic!)!);
  if (kind === 'item') { const item = usableItemOf(unit); return item ? pickMarketItemName(item) : ''; }
  return pickSkillName(skillById.get(combatantById.get(unit.officer)!.uniqueSkill!)!);
}

/** 시전할 것의 그림 — 책략은 엠블럼(개량형은 마름모까지) · 아이템은 장터 그림 · 고유기술은 돌림판의 그림 */
function castIcon(unit: UnitState, kind: 'tactic' | 'item' | 'unique', tactic?: TacticId): HTMLElement {
  const box = el('span', 'ic');
  const icon = document.createElement('img');
  icon.alt = castLabel(unit, kind, tactic);
  if (kind === 'tactic') {
    const def = tacticById.get(tactic!)!;
    icon.src = emblemUrl(def.base ?? def.id);
    const mark = upgradeMark(def);
    box.append(icon, ...(mark ? [mark] : []));
  } else if (kind === 'item') {
    const item = usableItemOf(unit);
    if (item) icon.src = itemImage(item);
    box.append(icon);
  } else {
    icon.src = gameIconUrl('cmd-unique');
    box.append(icon);
  }
  return box;
}

/** 고유기술의 라벨 그림을 등급 프레임에 — 확인창의 글과 단추 사이 (2026-12-16 기획자). 고유기술이 없으면 없다 */
function skillLabel(unit: UnitState): HTMLElement[] {
  const id = combatantById.get(unit.officer)?.uniqueSkill;
  const skill = id ? skillById.get(id) : undefined;
  if (!skill) return [];
  const frame = el('div', 'cx-skill ofcard-skillframe');
  frame.dataset.tierGroup = skillPanelGroup(skill);
  const img = document.createElement('img');
  img.alt = pickSkillName(skill);
  img.src = skillArtUrl(skill.id);
  frame.append(img);
  return [frame];
}

/** 두루마리의 틀 — 장수 상세의 책략 설명 팝업(`screens/TacticModal.tsx`)과 같은 클래스. 첫 줄은 그림 + 비용 (2026-12-16 기획자) */
function scroll(head: (HTMLElement | null)[], ...lines: string[]): HTMLElement {
  const box = el('div', 'tac-modal lv-tactic-row cx-tac-desc');
  const row = el('span', 'lv-tactic-head');
  row.append(...head.filter((h): h is HTMLElement => h !== null));
  const [words, cond] = lines;
  box.append(row, text('span', 'lv-tactic-text', words ?? ''));
  if (cond) box.append(text('span', 'lv-tactic-cond', cond));
  return box;
}

/**
 * 조준 중의 두루마리 — [그림] [MP|SP 그림 + 숫자] · 효과문 · 발동 조건. MP는 판의 값(`tacticMpCost` — 컬렉션 감면이 든다).
 * 발동 조건은 엔진의 `isTerrainTactic()`에 묻는다(책략 설명 팝업과 같은 자리). 아이템은 비용이 없고, 고유기술은 늦게 터지는 것만 그 말을 단다
 */
function aimScroll(unit: UnitState, kind: 'tactic' | 'item' | 'unique', tactic?: TacticId): HTMLElement {
  const icon = castIcon(unit, kind, tactic);
  if (kind === 'tactic') {
    const def = tacticById.get(tactic!)!;
    const cond = isTerrainTactic(def) ? 'levelup.trigger.terrain'
      : def.school === 'support' ? 'levelup.trigger.support' : 'levelup.trigger.illusion';
    const box = scroll([icon, mpCost('cx-cost', tacticMpCost(unit, tactic!))], pickTacticText(def), t(cond));
    box.dataset.tactic = def.id;
    return box;
  }
  if (kind === 'item') {
    const item = usableItemOf(unit);
    const box = scroll([icon], item ? pickMarketItemText(item) : '');
    if (item) box.dataset.item = item.id;
    return box;
  }
  const skill = skillById.get(combatantById.get(unit.officer)!.uniqueSkill!)!;
  const cost = el('span', 'cx-cost');
  cost.append(spIcon(), String(uniqueSkillCost(unit) ?? skill.spCost));
  const box = scroll([icon, cost], pickSkillText(skill), skill.castDelay > 0 ? castDelayNote(skill) : '');
  box.dataset.skill = skill.id;
  return box;
}

/** 대결 상대를 고르는 중의 두루마리 — 그림 + 이름 */
function duelScroll(kind: DuelKind): HTMLElement {
  const name = t(`duel.kind.${kind}`);
  const box = scroll([gameIconEl(kind === 'duel' ? 'cmd-duel' : 'cmd-debate', name), text('span', 'cx-cost', name)]);
  box.dataset.duel = kind;
  return box;
}

/** 장수 이름 — 기물은 안 붙인다(조사가 이름의 받침을 봐야 한다). 카메라가 이미 그 장수를 비춘다 */
export function whoOf(state: BattleState, id: UnitId): string {
  const u = state.units[id];
  const o = u ? combatantById.get(u.officer) : undefined;
  return o ? pickOfficerName(o) : '';
}

/** 확인창의 수치 이름표 — 좁은 칸이라 그림이 대신한다(데미지 · 치명타 · 성공 확률 · 즉사). 이름은 올리면 */
const RATE_ICON: Record<string, GameIconName> = {
  damage: 'stat-damage', critical: 'stat-crit', rate: 'stat-chance', execute: 'stat-instakill',
};

function rate(label: string, value: string, kind: string): HTMLElement {
  const row = el('div', 'cx-rate');
  row.dataset.kind = kind;
  const k = el('span', 'k');
  k.append(RATE_ICON[kind] ? gameIconEl(RATE_ICON[kind]!, label) : label);
  row.append(k, text('span', 'v', value));
  return row;
}

/** 「MP n」 — MP 글자 대신 물방울 */
function mpCost(cls: string, n: number): HTMLElement {
  const s = el('span', cls);
  s.append(gameIconEl('stat-mp', 'MP'), String(n));
  return s;
}

function button(action: string, label: string, onClick: () => void, tone?: 'go', icon?: GameIconName): HTMLButtonElement {
  const b = document.createElement('button');
  b.dataset.action = action;
  if (icon) b.append(gameIconEl(icon, label, true));
  else b.textContent = label;
  if (tone) b.classList.add(tone);
  b.addEventListener('click', onClick);
  return b;
}

function buttons(...items: HTMLElement[]): HTMLElement {
  const row = el('div', 'cx-buttons');
  row.append(...items);
  return row;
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

