/**
 * 순서 팝업의 속 — 배치 · 정찰의 [순서 보기] (`#order`, 여닫기는 `deployPanel.ts`의 `PrepPanel`)
 *
 * ```
 *          ┌──[ 순 서 ]──┐                ✓
 *   ╔ 대기시간은 날이 흐르면 감소하고, … ╗      ← 설명 판(`btn-battle-command.png` ← `button_battle_command`)
 *    0.00           0.90            1.77      ← 결승선 · 가장 빠른 장수 · 가장 느린 장수의 대기시간(한 줄)
 *    (①)            🚶♜        (🚶♜)          ← 흑백 = 그 장수의 **둘째 차례**. 점선이 판 바닥까지 내려간다
 *    (②)               🚶♛       ┊
 *    (⑩)                         ┊  🚶♞         ← 방패가 선 자리가 결승선(체크 무늬 띠), 줄마다 육상 트랙의 레인
 * ```
 *
 * **경주 그림이다** (2026-12-15 기획자 — 그전엔 줄마다 칼 한 자루 · 얼굴 띠 · 대기 막대였다). 장수의 꼬마가 왼쪽 결승선을 향해
 * 제자리걸음한다. **가장 빠른 장수와 가장 느린 장수의 자리는 언제나 같다** — 앞은 결승선에서 기물 아이콘 하나만큼 띄운 자리, 뒤는 트랙 끝.
 * 나머지는 그 사이에 대기시간대로 선다(`--p` 0 ~ 1 = (대기 − 가장 짧은 대기) ÷ (가장 긴 대기 − 가장 짧은 대기)). 결승선(0.00)은 눈금 밖이다.
 * 재는 자리는 꼬마의 **가운데**다 — 숫자 · 점선도 같은 자리에 선다(`--x`, `style.css`).
 *
 * - **둘째 차례**(흑백 꼬마) — 빠른 장수가 가장 느린 장수의 첫 차례보다 먼저 한 번 더 움직이면, 제 줄의 둘째 차례 자리에 하나 더 세우고 기물 위에 「2nd」를 적고
 *   거기서 점선을 바닥까지 내린다. 점선은 꼬마 · 방패 **밑**에 깔린다(문서 순서).
 * - 꼬마는 전투 판과 같은 18칸 시트(`anims/`)의 걷기 두 칸(`ANIM.walk`)이고, 시트가 전부 오른쪽을 보므로 뒤집어 세운다.
 *   오른쪽 아래에 기물 아이콘. **아군만** 초록 네온이 1초에 한 번 떠올랐다 가라앉는다.
 * - 줄보다 꼬마가 커서 위아래로 겹친다 — **아래 줄이 위에 그려진다**(문서 순서 그대로. `z-index`를 주지 않는다).
 * - 전투 중의 순서는 위 칸의 트랙(`raceTrack.ts`)이 맡는다 — 이 판은 배치 · 정찰에서만 그린다.
 * - 순서 · 대기시간은 엔진의 `turnForecast()`가 낸다. **판정은 하지 않는다.**
 */

import { combatantById } from '@samchess/data';
import { turnForecast } from '@samchess/rules';
import type { BattleState, Side, UnitId } from '@samchess/rules';
import { ANIM, FRAME_COUNT, FRAME_H, FRAME_SIZE, FRAME_W } from '../battle/animSheet.ts';
import type { PlaybackPhase } from '../battle/playback.ts';
import { currentLang, t } from '../i18n/index.ts';
import { pickOfficerName } from '../i18n/story.ts';
import { standScale } from '../screens/OfficerArt.tsx';
import { pieceIcon } from './pieceIcon.ts';
import { animSheetUrl, hasArt } from './art.ts';

interface Row {
  unit: UnitId;
  side: 'mine' | 'foe';
  /** 대기시간(일) · 트랙 위의 몫(0 = 가장 빠른 장수의 자리 · 1 = 가장 느린 장수의 자리) */
  wait: number;
  p: number;
  /** 가장 느린 장수의 첫 차례보다 먼저 오는 둘째 차례(일) — 없으면 `null` */
  again: number | null;
  root: HTMLElement;
}

export interface OrderPanelHooks {
  /** 장수를 눌렀다 — 카메라 · 카드는 씬이 정한다 */
  focus(unitId: UnitId): void;
}

/** 걸음이 줄마다 엇갈리게 — 다 같은 발로 걸으면 기계 같다. 걷기 한 바퀴(CSS `ord-walk`)에 대한 몫 */
const WALK_STAGGER = [0, 0.5, 0.25, 0.75];
const WALK_MS = 520;

/** 예보를 몇 바퀴까지 내다보나 — 모두의 첫 차례가 이 안에 든다(가장 느린 190에 가장 빠른 장수가 네 번 넘게 돌 일은 없다) */
const ROUNDS = 4;

interface Turns { unit: UnitId; side: Side; first: number; second: number | null; }

/**
 * 장수마다 첫 차례와 (가장 느린 장수의 첫 차례보다 먼저 오는) 둘째 차례 — 엔진의 예보를 장수별로 접은 것이다. 첫 차례 순.
 * 예보를 사람 수만큼만 읽으면 안 된다 — 빠른 장수가 두 번 나오는 판에서 느린 장수가 빠진다.
 */
export function turnsOf(state: BattleState): Turns[] {
  const alive = Object.values(state.units).filter((u) => u.alive).length;
  const out = new Map<UnitId, Turns>();
  for (const s of turnForecast(state, alive * ROUNDS)) {
    const was = out.get(s.unit);
    if (!was) out.set(s.unit, { unit: s.unit, side: s.side, first: s.at, second: null });
    else if (was.second === null && out.size < alive) was.second = s.at;
    if (out.size === alive) break;   // 가장 느린 장수의 첫 차례 — 그 뒤의 둘째 차례는 안 그린다
  }
  return [...out.values()];
}

export class OrderPanel {
  private readonly plate = div('ord-plate');
  private readonly note = div('ord-note');
  private readonly zero = div('ord-end ord-zero');
  private readonly near = div('ord-end ord-near');
  private readonly far = div('ord-end ord-far');
  private readonly listEl = div('ord-list');
  private rows: Row[] = [];
  private lastState: BattleState | null = null;
  private lastLang = '';

  constructor(
    root: HTMLElement,
    humanSide: Side | null,
    private readonly on: OrderPanelHooks,
    /** 아군으로 그리는 진영 — 관전에서만 사람 쪽과 다르다(리플레이는 방어자) */
    private readonly view: Side = humanSide ?? 'P1',
  ) {
    const ends = div('ord-ends');
    ends.append(this.zero, this.near, this.far);
    root.replaceChildren(this.plate, this.note, ends, this.listEl);
  }

  /**
   * 매 프레임 불린다 — 상태 · 언어가 바뀔 때만 다시 그린다.
   *
   * @param focused 아래 칸 카드에 선 장수
   * @param flash   반짝일 장수 — 주사위 쪽지가 떠 있는 동안 동점 무리
   */
  refresh(state: BattleState, phase: PlaybackPhase, focused: UnitId | null, flash: ReadonlySet<UnitId>): void {
    if (phase !== 'deploying' && phase !== 'scouting') return;
    const lang = currentLang();
    if (state !== this.lastState || lang !== this.lastLang) {
      this.lastState = state;
      this.lastLang = lang;
      this.plate.textContent = t('ord.title');
      this.plate.dataset.script = plateScript();
      this.note.textContent = t('ord.note.wait');
      this.rebuild(state);
    }
    for (const r of this.rows) {
      r.root.classList.toggle('focused', focused === r.unit);
      r.root.classList.toggle('flash', flash.has(r.unit));
    }
  }

  private rebuild(state: BattleState): void {
    const turns = turnsOf(state);
    const min = (turns[0]?.first ?? 0) / 100;
    const max = (turns[turns.length - 1]?.first ?? 0) / 100;
    const at = (wait: number): number => (max > min ? (wait - min) / (max - min) : 0);
    this.zero.textContent = (0).toFixed(2);
    this.near.textContent = min.toFixed(2);
    this.far.textContent = max.toFixed(2);
    this.far.hidden = max <= min;   // 모두 같으면 다 앞자리에 선다 — 같은 숫자를 두 번 적지 않는다
    this.rows = turns.map((s, i) => {
      const wait = s.first / 100;
      const again = s.second === null ? null : s.second / 100;
      const side = s.side === this.view ? 'mine' as const : 'foe' as const;
      return { unit: s.unit, side, wait, p: at(wait), again,
        root: this.row(state, s.unit, side, at(wait), again === null ? null : at(again), i) };
    });

    // 트랙 → 점선 → 결승선 → 줄. 뒤에 온 것이 위에 그려진다
    const track = div('ord-track');
    track.append(...this.rows.map(() => div('ord-track-lane')));
    const dashes = this.rows.flatMap((r, i) => {
      if (r.again === null) return [];
      const d = div('ord-dash');
      d.dataset.unit = r.unit;
      d.style.setProperty('--p', at(r.again).toFixed(4));
      d.style.top = `${((i + 0.5) / this.rows.length) * 100}%`;
      return [d];
    });
    this.listEl.replaceChildren(track, ...dashes, div('ord-finish'), ...this.rows.map((r) => r.root));
  }

  private row(state: BattleState, id: UnitId, side: 'mine' | 'foe', p: number, again: number | null, i: number): HTMLElement {
    const unit = state.units[id]!;
    const officer = combatantById.get(unit.officer);
    const root = div('ord-row');
    root.dataset.unit = id;
    root.dataset.side = side;

    // 순서 번호 = 결승선 위의 방패 그림(1~10). 그 밖의 수는 글자로
    const num = div('ord-n');
    const n = i + 1;
    if (n <= 10) {
      const shield = document.createElement('img');
      shield.alt = String(n);
      shield.src = `ui/numbers/${n}.png`;
      shield.draggable = false;
      num.append(shield);
    } else {
      num.textContent = String(n);
    }

    const runner = document.createElement('button');
    runner.className = 'ord-runner';
    runner.title = officer ? pickOfficerName(officer) : unit.officer;
    runner.addEventListener('click', () => this.on.focus(id));
    const dress = (node: HTMLElement, at: number): HTMLElement => {
      node.style.setProperty('--p', at.toFixed(4));
      if (hasArt(unit.officer)) node.append(walker(unit.officer, i));
      node.append(pieceIcon(unit.piece, side === 'mine'));
      return node;
    };
    root.append(num, dress(runner, p));
    if (again !== null) {
      const ghost = dress(div('ord-runner ord-again'), again);
      const badge = div('ord-2nd');   // 글자만 — 흑백만으로는 「두 번째 차례」로 안 읽힌다 (2026-12-15 기획자). 열 언어가 같은 표기다
      badge.textContent = '2nd';
      ghost.append(badge);
      root.append(ghost);
    }
    return root;
  }

  /** 순서 판이 실제로 그린 것 — 스모크가 엔진의 예보와 맞춘다 */
  debugRows(): { unit: string; side: string; wait: number; p: number; again: number | null }[] {
    return this.rows.map(({ unit, side, wait, p, again }) => ({ unit, side, wait, p, again }));
  }
}

/**
 * 왼쪽으로 걷는 꼬마 — 시트 칸이 정사각보다 커서(머리 위 · 옆 여백) 아래 정사각을 상자에 맞추고 여백은 밖으로 내민다
 * (도적떼 자동 전투의 `FightSprite`와 같은 짜임). 걷기 두 칸은 CSS가 번갈아 보인다(`--f0` · `--f1`)
 */
function walker(officer: string, i: number): HTMLElement {
  const mini = document.createElement('span');
  mini.className = 'ord-mini';
  const k = standScale(officer);
  if (k !== 1) mini.style.scale = String(k);
  const frame = document.createElement('span');
  frame.className = 'ord-mini-frame';
  const at = (f: number): string => `${(f / (FRAME_COUNT - 1)) * 100}%`;
  Object.assign(frame.style, {
    width: `${(FRAME_W / FRAME_SIZE) * 100}%`,
    height: `${(FRAME_H / FRAME_SIZE) * 100}%`,
    left: `${((1 - FRAME_W / FRAME_SIZE) / 2) * 100}%`,
    backgroundImage: `url(${animSheetUrl(officer)})`,
    backgroundSize: `${FRAME_COUNT * 100}% 100%`,
    animationDuration: `${WALK_MS}ms`,
    animationDelay: `${-WALK_MS * WALK_STAGGER[i % WALK_STAGGER.length]!}ms`,
  });
  frame.style.setProperty('--f0', at(ANIM.walk[0]!));
  frame.style.setProperty('--f1', at(ANIM.walk[1]!));
  mini.append(frame);
  return mini;
}

/**
 * 명패 글자의 문자 갈래 — 한글 · 한자 · 가나는 자간을 넓게(「순 서」), 알파벳 · 키릴은 좁게 쓴다. 명패는 글자 폭을 따라 넓어진다
 * (2026-12-15 — 글자를 1.3배로 키우자 「Дараалал」이 명패 밖으로 나갔다). 고유기술 명패(`deployPanel.ts`)도 이것을 쓴다
 */
export function plateScript(): 'wide' | 'alpha' {
  return /^(ko|ja|zh)/.test(currentLang()) ? 'wide' : 'alpha';
}

function div(className: string): HTMLElement {
  const node = document.createElement('div');
  node.className = className;
  return node;
}
