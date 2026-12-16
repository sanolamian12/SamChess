/**
 * 명령 흐름 — 「명령 → 조준 → 확인 → 제출」의 상태 기계 (전투 UI 개편 4단계, 2026-10-06)
 *
 * 옛 `ControlModal`(977줄)이 흐름과 그리기를 한 몸에 들고 있던 것을 갈랐다. 여기는 **DOM이 없다** —
 * 그리기는 `commandWheel.ts`(판 위 돌림판 `#wheel`)와 `contextPanel.ts`(`#ctx` · `#askpop`)가 하고, 둘 다 이 흐름을 읽는다.
 * DOM이 없어서 `node --test`로 한 차례를 통째로 밀어 볼 수 있다(`test/commandFlow.test.ts`).
 *
 * ```
 *  [고유기술 물음] ─사용→ (조준) ─→ 제출          ← 쓸 수 있을 때만, [미사용]이면 이번 차례엔 다시 안 묻는다
 *        │        ─일기토 · 설전→ (상대 고르기) → [확인] → 제출   ← GDD §3.11 — 붙은 적이 둘 이상일 때만 고른다
 *        │미사용
 *        ▼
 *  [명령 선택] ─이동→ [위치 선택] ─칸→ 제출                  (2026-12-16 — 묻지 않는다. 잘못 갔으면 [되돌리기])
 *             ─공격→ [대상 선택] ─적→ [확인] → 제출          (칠 적이 없으면 「적이 없군.」 — `none`)
 *             ─책략→ [목록] → (조준) → [확인] → 제출
 *             ─아이템→ (조준) → [확인] → 제출                (2026-12-16 — 목록을 걷었다, 한 장수에 하나뿐이다)
 *             ─명상 / 대기→ [확인] → 제출
 *             ─되돌리기→ 제출                                (이동 직후에만)
 * ```
 *
 * 2026-10-06 기획자 확정(`docs/전투UI개편/설계.md` §3 「4단계 확정 일곱」):
 * **[이동]을 눌러야 이동 범위가 깔린다** · **[공격]은 대상이 없어도 열린다** · **대상 없는 책략·아이템도
 * 확인창을 거친다** · [취소]는 **한 단계 뒤로**(고유기술 조준의 취소는 물음으로).
 *
 * **켜짐 · 후보 · 숫자는 전부 엔진이 낸다** — `commandsFor` · `castCandidates` · `aimingSpec`.
 * 화면이 「누가 대상이 될 수 있나」를 스스로 판단하면 서버와 조용히 어긋난다. 그래서 판에 칠해진 칸은
 * 곧 엔진이 통과시킨 칸이고, 눌렀는데 거부당하는 일이 원리적으로 없다.
 *
 * 옛 「이동 단계」(차례가 오면 이동 범위가 바로 깔리던 것)와 「제자리 대기」(`stayed`)는 없어졌다 —
 * 이동하지 않으려면 [이동]을 안 누르면 된다.
 */

import {
  aimingSpec, castCandidates, castEffects, castIntent, challengeTargets, commandsFor, legalMovesFor, legalTargetsFor,
  usableItemOf, validate,
} from '@samchess/rules';
import type { BattleState, CastKind, Commands, DuelKind, Intent, Side, TacticId, UnitId, Vec2 } from '@samchess/rules';

/** 명령 일곱 칸 (pptx 94쪽의 여섯 + [되돌리기] — 2026-12-16 기획자, 이동 확정을 묻는 대신) */
export const COMMANDS = ['move', 'attack', 'meditate', 'castTactic', 'useItem', 'endTurn', 'undoMove'] as const;
export type Command = typeof COMMANDS[number];

/** 판 클릭이 무엇으로 해석되는지 — 씬이 하이라이트 · 카메라를 고르는 데 쓴다 */
export type BoardMode = 'idle' | 'move' | 'attack' | 'aim';

/** 조준 중인 것 — 책략 · 아이템 · 고유기술이 같은 길을 쓴다 */
export interface Aim {
  k: 'aim';
  kind: CastKind;
  tactic?: TacticId | undefined;
  /** 칸을 고르는가(함정 등) — 그때는 판 전체를 봐야 누를 수 있다 */
  tiles: boolean;
  /**
   * 대상이 시전자 둘레 몇 칸 안이어야 하는가(「8방향 내 아군 1명」이면 1). 있으면 **[공격]처럼** 고른다 (2026-10-09) —
   * 판 전체로 물러나지 않고, 그 범위를 칠하고, 후보가 없으면 「범위 안에 아군이 없습니다」.
   */
  radius?: number | undefined;
  /** 누구를 고르는가 — 후보가 없을 때의 문장이 갈린다 */
  side?: 'ally' | 'enemy' | undefined;
  /** 엔진이 통과시킨 후보. 칸이면 `Vec2`, 장수면 `UnitId` */
  targets: (Vec2 | UnitId)[];
}

/** 확인창에 올라간 것 */
export type Confirm =
  | { k: 'attack'; target: UnitId }
  /** 책략 · 아이템 · **대상을 고르는 고유기술**(2026-10-24 기획자 — 「누구에게 무엇을 시전합니다」를 묻는다) */
  | { k: 'cast'; kind: CastKind; tactic?: TacticId | undefined; target?: Vec2 | UnitId | undefined }
  | { k: 'meditate' }
  | { k: 'endTurn' }
  /** 일기토 · 설전 신청 — 예보(`duelForecast`)를 보여 주고 묻는다 (GDD §3.11, 설계서 §4-1) */
  | { k: 'challenge'; kind: DuelKind; target: UnitId };

/** 일기토 · 설전의 상대 고르기 — 상하좌우로 붙은 적이 둘 이상일 때만 선다. 후보는 엔진이 낸다(`challengeTargets`) */
export interface ChallengeAim { k: 'challenge'; kind: DuelKind; targets: UnitId[] }

export type Step =
  | { k: 'menu' }
  | { k: 'move' }
  | { k: 'attack' }
  /** 책략 목록 — 아이템은 장수마다 하나뿐이라 목록 없이 곧장 조준 · 확인으로 간다 (2026-12-16 기획자) */
  | { k: 'list'; kind: 'tactic' }
  /**
   * 범위 안에 겨눌 장수가 없다 — 꼬마가 「적이 없군.」이라 말하는 동안(1.7초쯤)만 서고 씬이 `toMenu()`로 물린다 (2026-12-16 기획자 —
   * 「공격 범위 안에 적이 없습니다」 창을 갈음). 그동안 닿는 범위는 그대로 칠해 둔다(`range`)
   */
  | { k: 'none'; side: 'ally' | 'enemy'; range: 'attack' | number }
  | Aim
  | ChallengeAim
  /** `back`은 [취소]가 돌아갈 자리이자, 확인창이 떠 있는 동안 판 클릭이 해석되는 자리다 */
  | { k: 'confirm'; c: Confirm; back: Step };

/**
 * **튜토리얼 안내의 잠금** (G3, 2026-10-22 기획자 — 튜토리얼 중에는 스토리 밖의 명령을 막는다).
 *
 * 엔진이 낸 명령 칸(`commandsFor`) 위에 **한 번만** 씌운다 — 켜짐 · 고유기술 물음 · 자동 [대기]가 전부 `commands()`를
 * 읽으므로 따로 막을 자리가 없다. 칸 · 대상은 엔진의 후보를 **좁히기만** 한다(엔진이 안 통과시킨 것을 켜지 않는다).
 * `allow`가 비면 아무것도 못 누른다 — 안내 창이 떠 있는 동안이 그렇다.
 */
export interface CommandLimit {
  /** 켜 둘 명령 — `unique` · `duel` · `debate`는 차례 맨 앞 물음의 단추 */
  readonly allow: ReadonlySet<Command | 'unique' | DuelKind>;
  /** [이동]에서 누를 수 있는 단 한 칸 */
  readonly moveTo?: Vec2 | undefined;
  /** 책략 · 아이템 · 고유기술을 걸 수 있는 단 한 장수 — **[공격]도** 이 장수만 칠 수 있다(황충 · 관우 판, 2026-10-24) */
  readonly target?: UnitId | undefined;
  /** [책략]에서 고를 수 있는 단 한 책략(튜토리얼 `GuidePhase.tactic`) — 책략 목록의 다른 줄은 꺼진다 */
  readonly tactic?: TacticId | undefined;
  /** 고육지책 물음에 누를 수 있는 답 하나(튜토리얼) */
  readonly bitter?: 'yes' | 'no' | undefined;
  /**
   * 이 단계가 끝나는 때(튜토리얼 `GuidePhase.until`) — 닿으면 다음 안내가 뜰 때까지 **아무것도 안 띄운다**(`spent`).
   * 안내 층은 0.12초마다 살피므로, 그 틈에 지난 단계의 잠금으로 돌림판이 번쩍였다(2026-12-03 기획자, 관우 판)
   */
  readonly until?: 'moved' | 'undone' | 'skill' | undefined;
}

/**
 * **튜토리얼에서 다음에 누를 곳** — 금빛으로 깜빡인다 (2026-11-11 기획자, 기본 튜토리얼부터).
 * 명령 판의 단추 · 고유기술 물음의 [사용] · 목록의 줄 · 판 위의 칸 · 장수 · 확인창의 [확인] 가운데 하나다.
 */
export type Hint =
  | { at: 'command'; cmd: Command }
  | { at: 'unique' }
  | { at: 'challenge'; kind: DuelKind }
  | { at: 'bitter'; yes: boolean }
  | { at: 'tactic'; id: TacticId }
  | { at: 'cell'; cell: Vec2 }
  | { at: 'unit'; unit: UnitId }
  | { at: 'commit' };

/** 판을 누른 결과. `handled`가 거짓이면 씬이 살펴보기로 넘긴다 */
export interface Pick { handled: boolean; intent?: Intent }

const MENU: Step = { k: 'menu' };
const UNHANDLED: Pick = { handled: false };
const HANDLED: Pick = { handled: true };

export class CommandFlow {
  private stepNow: Step = MENU;
  /** [미사용]을 눌렀거나 이미 쐈다 — 이번 차례에는 고유기술을 다시 묻지 않는다 */
  private dismissed = false;
  /** 주유 「고육지책」 — 이번 차례에 짝을 칠 것인가(예) · 적을 칠 것인가(아니오). 차례마다 묻는다 (2026-11-10 기획자) */
  private bitter: 'yes' | 'no' | null = null;
  /** 튜토리얼 안내 창이 떠 있다 — 물음을 미룬다 */
  private bitterHeld = false;
  holdBitter(held: boolean): void { this.bitterHeld = held; }
  /** 이번 차례에 [대기]를 미리 띄웠다 — [취소]로 물렸으면 그 차례에는 다시 안 띄운다(`autoWait`) */
  private autoWaited = false;
  private turnKey = '';
  /** 흐름이 바뀔 때마다 오른다 — 판들이 「다시 그릴까」를 이것으로 안다 */
  private ver = 0;
  /** 튜토리얼 안내의 잠금 — 없으면 엔진의 명령 칸 그대로 */
  private limitNow: CommandLimit | null = null;

  /** 안내가 잠금을 바꾼다. 하던 조준 · 확인은 물린다(켜지 않은 명령의 창이 남지 않게) */
  setLimit(limit: CommandLimit | null): void {
    if (sameLimit(limit, this.limitNow)) return;
    this.limitNow = limit;
    this.go(MENU);
  }

  get limit(): CommandLimit | null { return this.limitNow; }

  /** 튜토리얼 단계가 끝났다(이동을 마쳤다 · 고유기술을 썼다) — 다음 안내가 잠금을 갈 때까지 명령을 띄우지 않는다 */
  spent(state: BattleState): boolean {
    const u = this.limitNow?.until;
    return (u === 'moved' && !!state.activeTurn?.moved) || (u === 'undone' && state.activeTurn?.moved === false)
      || (u === 'skill' && !!state.activeTurn?.usedUniqueSkill);
  }

  /**
   * 고유기술 물음의 [미사용]을 막는가 — 안내가 **고유기술을 쓰라고** 켜 둔 단계다(2026-10-24 기획자).
   * 그 단계는 켜 둔 명령이 고유기술 하나라, [미사용]으로 물음을 닫으면 누를 것이 하나도 안 남아 판이 먹통이 됐다.
   */
  get skipLocked(): boolean {
    const a = this.limitNow?.allow;
    return !!a && (a.has('unique') || a.has('duel') || a.has('debate'));
  }

  get step(): Step { return this.stepNow; }
  get version(): number { return this.ver; }

  private go(step: Step): void {
    this.stepNow = step;
    this.ver++;
  }

  /**
   * 매 갱신 첫머리에 부른다 — **차례가 바뀌면** 이번 차례에만 유효했던 선택을 전부 버린다.
   * 이동 · 시전 지연 없는 고유기술은 시각을 안 바꾸므로 같은 차례로 남는다.
   */
  sync(state: BattleState): void {
    const key = `${state.activeUnit ?? ''}|${state.time}`;
    if (key === this.turnKey) return;
    this.turnKey = key;
    this.dismissed = false;
    this.bitter = null;
    this.autoWaited = false;
    this.go(MENU);
  }

  /**
   * **이동한 뒤 더 할 것이 없으면 [대기]를 미리 누른다** (2026-10-12 기획자 지정) — 맥락 판에 「차례를 마칩니다」가
   * 떠서 [확인] 한 번이면 끝난다. 「할 것」은 엔진이 낸다: 칠 적(`attack` — 열 수 있는가가 아니라 **지금 칠 대상**),
   * 명상 · 쓸 수 있는 책략 · 쓸 수 있는 아이템, 그리고 고유기술(쓸 수 있으면 물음이 먼저다).
   *
   * 미리 누를 뿐이라 다른 명령 칸을 누르면 그쪽으로 간다. [취소]로 물리면 **그 차례에는 다시 안 띄운다** —
   * 물리자마자 다시 뜨면 명령 선택으로 돌아갈 길이 없다. 연출이 도는 동안에는 씬이 부르지 않는다.
   *
   * **이동한 뒤 칠 적이 닿으면 [공격]을 미리 누른다** (2026-10-28 기획자 지정) — 조준 칸이 깔려 적을 바로 고른다.
   * 고유기술을 쓸 수 있으면 물음이 먼저다(물음은 명령 선택에서만 뜬다) — [미사용]으로 닫은 뒤에 연다.
   * [취소]로 물리면 [대기]와 같이 그 차례에는 다시 안 연다.
   */
  autoWait(state: BattleState, side: Side | null): void {
    // 튜토리얼 안내 중에는 미리 누르지 않는다 — 안내가 말한 명령이 돌림판에 서고, 사람이 그것을 눌러 들어간다
    // (2026-12-03 기획자, 관우 판: 「화웅을 치세요!」 뒤 공격 범위가 곧장 깔려 돌림판의 [공격]을 건너뛰었다)
    if (this.limitNow) return;
    if (this.autoWaited || this.stepNow.k !== 'menu' || !state.activeTurn?.moved) return;
    const c = this.commands(state, side);
    if (c?.attack && !this.asking(state, side)) {
      this.autoWaited = true;
      this.go({ k: 'attack' });
      return;
    }
    if (!c?.endTurn) return;
    if (c.attack || c.meditate || c.castTactic || c.useItem || c.unique) return;
    this.autoWaited = true;
    this.go({ k: 'confirm', c: { k: 'endTurn' }, back: MENU });
  }

  /** 이 진영의 명령 칸 — 제어권이 없으면 `null`. 튜토리얼 안내가 잠갔으면 켠 것만 남긴다 */
  commands(state: BattleState, side: Side | null): Commands | null {
    const c = side ? commandsFor(state, side) : null;
    const lim = this.limitNow;
    if (!c || !lim) return c;
    const on = (cmd: Command | 'unique' | DuelKind): boolean => lim.allow.has(cmd);
    // 책략을 정했으면 목록의 그 한 줄만 켠다 — [책략]도 그것을 쓸 수 있을 때만 켜진다
    const tactics = lim.tactic
      ? Object.fromEntries(Object.entries(c.tactics).map(([id, ok]) => [id, ok && id === lim.tactic])) as Commands['tactics']
      : c.tactics;
    const masked = {
      ...c,
      move: c.move && on('move'),
      undoMove: c.undoMove && on('undoMove'),
      // 칠 장수를 정했으면 「칠 수 있다」도 그 장수 기준 — 안 닿으면 비상구([대기])가 열린다
      attack: c.attack && on('attack')
        && (!lim.target || (!!state.activeUnit && this.attackTargets(state, state.activeUnit).includes(lim.target))),
      attackOpen: c.attackOpen && on('attack'),
      meditate: c.meditate && on('meditate'),
      // 대결은 그것을 가르치는 판(`ScenarioSetup.duels`)에만 엔진이 켠다 — 안내가 켠 종류만 남긴다
      duel: c.duel && on('duel'),
      debate: c.debate && on('debate'),
      tactics,
      castTactic: c.castTactic && on('castTactic') && Object.values(tactics).some(Boolean),
      useItem: c.useItem && on('useItem'),
      useItemOpen: c.useItemOpen && on('useItem'),
      endTurn: c.endTurn && on('endTurn'),
      unique: c.unique && on('unique'),
    };
    // **잠금이 판을 막지 않는다** (2026-10-24) — 켠 명령 중 지금 실제로 할 수 있는 것이 하나도 없으면 [대기]를 켠다.
    // 「공격만」 켠 단계에 칠 적이 안 닿으면 누를 것이 안 남아 판이 먹통이 됐다(대본을 판마다 고치는 대신 여기서 한 번)
    // 켠 것이 하나도 없는 잠금(안내 창이 떠 있다)은 그대로 둔다 — 그때는 정말로 아무것도 못 누른다
    if (lim.allow.size > 0
      && !masked.move && !masked.attack && !masked.meditate && !masked.castTactic && !masked.useItem && !masked.unique
      && !masked.duel && !masked.debate && !masked.undoMove) {
      masked.endTurn = c.endTurn;
    }
    return masked;
  }

  /**
   * 잠금의 비상구([대기])가 열렸는가 — 안내가 켠 명령 가운데 지금 할 수 있는 것이 없다(`commands`). 돌림판이 [대기]에 선다 (2026-12-15).
   * 아이템은 차례를 끝내지 않아(2026-11-28), 기본 튜토리얼 2에서 탕약을 쓴 뒤 돌림판이 꺼진 [아이템]에 고정된 채 꺾쇠도 없어 판이 먹통이었다
   */
  escaping(state: BattleState, side: Side | null): boolean {
    const lim = this.limitNow;
    return !!lim && !lim.allow.has('endTurn') && this.commands(state, side)?.endTurn === true;
  }

  /** 고육지책의 짝 — 살아 있으면 그 id */
  bitterPartner(state: BattleState, active: UnitId | null): UnitId | null {
    const u = active ? state.units[active] : undefined;
    const id = u?.statuses.find((s) => s.status === 'bitterBond')?.sourceUnit;
    return id && state.units[id]?.alive ? id : null;
  }

  /** 「아군을 쳐서 적군을 속이시겠습니까?」를 띄우는가 — 짝이 살아 있고 이번 차례에 아직 안 골랐다(명령 선택에서만) */
  bitterAsking(state: BattleState, side: Side | null): boolean {
    if (this.stepNow.k !== 'menu' || this.bitter !== null || !side || this.bitterHeld) return false;
    if (!this.commands(state, side)) return false;
    return this.bitterPartner(state, state.activeUnit) !== null;
  }

  /** 물음에 답했다 — 예: [공격]은 짝만, 아니오: 적만 */
  answerBitter(yes: boolean): void {
    // 튜토리얼 안내가 답을 정했으면 그 답만 받는다
    const only = this.limitNow?.bitter;
    if (only && only !== (yes ? 'yes' : 'no')) return;
    this.bitter = yes ? 'yes' : 'no';
    this.go(MENU);
  }

  /** 안내가 정한 답(튜토리얼) — 맥락 판이 다른 단추를 끈다 */
  get bitterOnly(): 'yes' | 'no' | undefined { return this.limitNow?.bitter; }

  /** 이번 차례의 답 — 테스트 하네스가 본다 */
  get bitterChoice(): 'yes' | 'no' | null { return this.bitter; }

  /** [공격]에서 칠하고 누를 수 있는 대상 — 엔진의 대상, 안내가 장수를 정했으면 그 하나 */
  attackTargets(state: BattleState, active: UnitId): UnitId[] {
    const engine = legalTargetsFor(state, active);
    // 고육지책 — 「예」면 짝만, 아니면 짝을 뺀 적만
    const partner = this.bitterPartner(state, active);
    const all = !partner ? engine : this.bitter === 'yes' ? engine.filter((u) => u === partner) : engine.filter((u) => u !== partner);
    const only = this.limitNow?.target;
    return only ? all.filter((u) => u === only) : all;
  }

  /** [이동]에서 칠하고 누를 수 있는 칸 — 엔진의 이동 칸, 안내가 칸을 정했으면 그 한 칸 */
  moveCells(state: BattleState, active: UnitId): Vec2[] {
    const cells = legalMovesFor(state, active);
    const to = this.limitNow?.moveTo;
    return to ? cells.filter((c) => c.x === to.x && c.y === to.y) : cells;
  }

  /**
   * 지금 차례 맨 앞의 물음을 띄우는가 (확정 5 · GDD §3.11 R2) — 고유기술 · 일기토 · 설전 가운데 **하나라도** 쓸 수 있으면.
   *
   * **쓸 수 있게 되는 순간** 묻는다 — 이동한 뒤에야 사거리에 대상이 들어오면 그때 뜬다(옛 물음과 같다). 대결은 이동 · 행동
   * 전에만 걸리므로(R23) 차례를 시작할 때 이미 붙어 있어야 뜬다. 명령을 고르는 중(목록 · 조준 · 확인)에는 끼어들지 않는다.
   * [미사용]은 셋을 함께 닫는다 — 한 차례에 셋 중 하나만이라(R3).
   */
  asking(state: BattleState, side: Side | null): boolean {
    if (this.stepNow.k !== 'menu') return false;
    // 고육지책의 물음은 고유기술 · 대결 물음을 닫은 뒤에도 뜬다
    if (this.dismissed) return this.bitterAsking(state, side);
    const c = this.commands(state, side);
    return c?.unique === true || c?.duel === true || c?.debate === true || this.bitterAsking(state, side);
  }

  /** 지금 물음이 고유기술 · 대결의 것인가(아니면 고육지책의 것) */
  askingSkill(state: BattleState, side: Side | null): boolean {
    if (this.stepNow.k !== 'menu' || this.dismissed) return false;
    const c = this.commands(state, side);
    return c?.unique === true || c?.duel === true || c?.debate === true;
  }

  /** 명령 칸마다 켜짐 — 엔진의 `commandsFor`를 그대로. [공격]만 「열 수 있는가」(`attackOpen`)다 */
  enabled(state: BattleState, side: Side | null): Record<Command, boolean> {
    const c = this.commands(state, side);
    return {
      move: c?.move ?? false,
      attack: c?.attackOpen ?? false,
      meditate: c?.meditate ?? false,
      castTactic: c?.castTactic ?? false,
      useItem: c?.useItemOpen ?? false,
      endTurn: c?.endTurn ?? false,
      undoMove: c?.undoMove ?? false,
    };
  }

  /**
   * 튜토리얼에서 다음에 누를 곳 — 안내의 잠금이 **명령 하나만** 켰을 때만 낸다. 켠 명령이 여럿(스스로 해 보는 차례)이거나
   * 잠금이 없거나(대본이 끝났다) · 비었으면(안내 창이 떠 있다) `null`이다(2026-11-11 기획자). 갈 곳이 여럿이어도 `null` —
   * 누를 곳이 하나로 정해질 때만 가리킨다. 지금 걸음(명령 → 목록 → 조준 → 확인)과 잠금만 읽고 아무것도 바꾸지 않는다.
   */
  hint(state: BattleState, side: Side | null): Hint | null {
    const lim = this.limitNow;
    const active = state.activeUnit;
    if (!lim || lim.allow.size !== 1 || !side || !active) return null;
    const s = this.stepNow;
    switch (s.k) {
      case 'menu': {
        if (this.asking(state, side)) {
          if (this.askingSkill(state, side)) {
            const c = this.commands(state, side);
            return c?.unique ? { at: 'unique' } : c?.duel ? { at: 'challenge', kind: 'duel' } : c?.debate ? { at: 'challenge', kind: 'debate' } : null;
          }
          return lim.bitter ? { at: 'bitter', yes: lim.bitter === 'yes' } : null;
        }
        const on = this.enabled(state, side);
        const cmds = COMMANDS.filter((c) => on[c]);
        return cmds.length === 1 ? { at: 'command', cmd: cmds[0]! } : null;
      }
      case 'move': {
        const cells = this.moveCells(state, active);
        return cells.length === 1 ? { at: 'cell', cell: cells[0]! } : null;
      }
      case 'attack': {
        const targets = this.attackTargets(state, active);
        return targets.length === 1 ? { at: 'unit', unit: targets[0]! } : null;
      }
      case 'list': {
        const c = this.commands(state, side);
        const usable = state.units[active]!.tactics.filter((id) => c?.tactics[id]);
        return usable.length === 1 ? { at: 'tactic', id: usable[0]! } : null;
      }
      case 'aim': {
        if (s.targets.length !== 1) return null;
        const t = s.targets[0]!;
        return typeof t === 'string' ? { at: 'unit', unit: t } : { at: 'cell', cell: t };
      }
      case 'challenge': case 'none': return null;
      case 'confirm': return { at: 'commit' };
    }
  }

  /** 지금 눌려 있는(진행 중인) 명령 칸 */
  get activeCommand(): Command | null {
    const s = this.stepNow.k === 'confirm' ? rootOf(this.stepNow) : this.stepNow;
    switch (s.k) {
      case 'move': return 'move';
      case 'attack': return 'attack';
      case 'list': return 'castTactic';
      case 'none': return s.range === 'attack' ? 'attack' : 'useItem';
      case 'aim': return s.kind === 'tactic' ? 'castTactic' : s.kind === 'item' ? 'useItem' : null;
      case 'confirm': return s.c.k === 'meditate' ? 'meditate' : s.c.k === 'endTurn' ? 'endTurn'
        : s.c.k === 'cast' && s.c.kind === 'item' ? 'useItem' : null;
      default: return null;
    }
  }

  /** 판 클릭이 해석되는 자리. 확인창이 떠 있으면 그 뒤의 자리(다른 대상을 누르면 바꿔 고른다) */
  get boardMode(): BoardMode {
    const s = this.stepNow.k === 'confirm' ? this.stepNow.back : this.stepNow;
    if (s.k === 'none') return s.range === 'attack' ? 'attack' : 'aim';
    return s.k === 'move' ? 'move' : s.k === 'attack' ? 'attack' : s.k === 'aim' || s.k === 'challenge' ? 'aim' : 'idle';
  }

  /** 칸을 고르는 조준인가 — 판 전체가 보여야 누를 수 있다 */
  get aimingTiles(): boolean {
    const s = this.stepNow.k === 'confirm' ? this.stepNow.back : this.stepNow;
    return s.k === 'aim' && s.tiles;
  }

  /** 조준 후보 칸 — 씬이 이 목록을 그대로 칠한다 */
  aimCells(state: BattleState): Vec2[] {
    const s = this.stepNow.k === 'confirm' ? this.stepNow.back : this.stepNow;
    if (s.k === 'challenge') return s.targets.flatMap((t) => (state.units[t] ? [state.units[t]!.pos] : []));
    if (s.k !== 'aim') return [];
    return s.targets.flatMap((t) => {
      if (typeof t !== 'string') return [t];
      const u = state.units[t];
      return u ? [u.pos] : [];
    });
  }

  /** 일기토 · 설전의 상대를 고르는 중인가 — 상대는 언제나 이웃 칸이라 카메라가 판 전체로 물러나지 않는다 (2026-12-16 기획자) */
  get choosingFoe(): boolean { return this.stepNow.k === 'challenge'; }

  /** 장수를 고르는 중이면 그 후보들 — 씬이 적은 붉은 · 아군은 초록 네온을 씌운다 (2026-12-16 기획자) */
  get aimUnits(): UnitId[] {
    const s = this.stepNow;
    if (s.k === 'challenge') return s.targets;
    return s.k === 'aim' ? s.targets.filter((t): t is UnitId => typeof t === 'string') : [];
  }

  /** 지금 조준이 둘레 몇 칸 안으로 묶였는가 — 있으면 카메라가 판 전체로 물러나지 않는다 */
  get aimRadius(): number | null {
    const s = this.stepNow.k === 'confirm' ? this.stepNow.back : this.stepNow;
    if (s.k === 'none') return typeof s.range === 'number' ? s.range : null;
    return s.k === 'aim' && s.radius !== undefined ? s.radius : null;
  }

  /** 확인창이 겨누는 장수 — 카메라가 비춘다(무엇에 거는지 보여 주고 묻는 것이 확인창의 목적이다) */
  get cameraFocus(): UnitId | null {
    if (this.stepNow.k !== 'confirm') return null;
    const c = this.stepNow.c;
    const t = c.k === 'attack' || c.k === 'challenge' ? c.target : c.k === 'cast' ? c.target : undefined;
    return typeof t === 'string' ? t : null;
  }

  // ── 누름 ─────────────────────────────────────────────────────

  /** 명령 칸을 눌렀다. 눌려 있는 칸을 다시 누르면 명령 선택으로 돌아간다. 묻지 않고 내는 것([되돌리기])은 의도를 돌려준다 */
  press(cmd: Command, state: BattleState, side: Side | null): Intent | null {
    if (!side || !this.enabled(state, side)[cmd]) return null;
    if (this.activeCommand === cmd) { this.go(MENU); return null; }
    switch (cmd) {
      case 'move': this.go({ k: 'move' }); break;
      case 'attack':
        this.go(this.attackTargets(state, state.activeUnit!).length > 0 ? { k: 'attack' } : { k: 'none', side: 'enemy', range: 'attack' });
        break;
      case 'castTactic': this.go({ k: 'list', kind: 'tactic' }); break;
      case 'useItem': this.begin(state, side, 'item'); break;
      case 'meditate': this.go({ k: 'confirm', c: { k: 'meditate' }, back: MENU }); break;
      case 'endTurn': this.go({ k: 'confirm', c: { k: 'endTurn' }, back: MENU }); break;
      case 'undoMove':
        // 이동 전으로 돌아간다 — 다시 움직이면 그때 또 미리 눌러 준다(`autoWait`)
        this.autoWaited = false;
        this.go(MENU);
        return { t: 'undoMove' };
    }
    return null;
  }

  /** 목록에서 책략 하나를 골랐다 */
  pickTactic(state: BattleState, side: Side | null, tactic: TacticId): void {
    if (!side || this.stepNow.k !== 'list') return;
    if (!this.commands(state, side)?.tactics[tactic]) return;
    this.begin(state, side, 'tactic', tactic);
  }

  /** 고유기술 [사용]. 조준이 없으면 바로 쏜다 — [사용]이 곧 확인이다(한 행동에 확인창 둘은 성가시다) */
  useUnique(state: BattleState, side: Side | null): Intent | null {
    // 물음은 대결만 쓸 수 있을 때도 뜬다 — 고유기술 자체가 쓸 수 있는지를 따로 본다
    if (!side || !this.asking(state, side) || !this.commands(state, side)?.unique) return null;
    const aim = this.aimFor(state, side, 'unique');
    if (aim) { this.go(aim); return null; }
    this.dismissed = true;
    this.go(MENU);
    return castIntent('unique', undefined);
  }

  /**
   * 일기토 · 설전 [신청] (GDD §3.11). 붙은 적이 하나면 곧장 확인창, 둘 이상이면 상대 고르기 —
   * 후보는 엔진이 낸다(`challengeTargets` — 상하좌우 · 빠지지 않음 · 조종당하지 않음).
   */
  startChallenge(state: BattleState, side: Side | null, kind: DuelKind): void {
    if (!side || !this.asking(state, side) || !this.commands(state, side)?.[kind]) return;
    const targets = challengeTargets(state, side, kind);
    if (targets.length === 0) return;
    const aim: ChallengeAim = { k: 'challenge', kind, targets };
    this.go(targets.length === 1 ? { k: 'confirm', c: { k: 'challenge', kind, target: targets[0]! }, back: MENU } : aim);
  }

  /**
   * 명령 선택으로 돌아간다 — 명령 돌림판을 돌려 다른 명령으로 넘어갈 때(전투 화면 개편 2 · 3단계).
   * [취소]와 달리 한 단계가 아니라 곧장 처음으로 간다. 고유기술 물음을 닫은 것(`dismissed`)은 그대로다.
   */
  toMenu(): void {
    if (this.stepNow.k !== 'menu') this.go(MENU);
  }

  /** 고유기술 [미사용] — 안내가 쓰라고 한 단계에서는 안 받는다(`skipLocked`) */
  skipUnique(): void {
    if (this.skipLocked) return;
    this.dismissed = true;
    this.go(MENU);
  }

  /** [취소] — **한 단계 뒤로.** 고유기술 조준을 무르면 물음으로 돌아간다(확정 7) */
  cancel(): void {
    const s = this.stepNow;
    switch (s.k) {
      case 'confirm': this.go(s.back); return;
      case 'aim': this.go(s.kind === 'tactic' ? { k: 'list', kind: 'tactic' } : MENU); return;
      // 상대 고르기를 무르면 물음으로 — 고유기술 · 아이템 조준과 같다
      default: this.go(MENU);
    }
  }

  /** 확인창의 [확인] */
  commit(): Intent | null {
    if (this.stepNow.k !== 'confirm') return null;
    const c = this.stepNow.c;
    this.go(MENU);
    switch (c.k) {
      case 'attack': return { t: 'attack', targets: [c.target] };
      case 'cast':
        // 고유기술을 쐈다 — 이번 차례에는 다시 묻지 않는다
        if (c.kind === 'unique') this.dismissed = true;
        return castIntent(c.kind, c.tactic, c.target);
      case 'meditate': return { t: 'meditate' };
      case 'endTurn': return { t: 'endTurn' };
      case 'challenge':
        // 걸었다 — 이번 차례에는 다시 묻지 않는다(대결이 끝나도 셋 중 하나를 이미 썼다, R3)
        this.dismissed = true;
        return { t: 'challenge', kind: c.kind, target: c.target };
    }
  }

  /**
   * 판의 칸을 눌렀다. 확인창이 떠 있으면 그 뒤의 자리로 해석한다 — 다른 후보를 누르면 대상을 바꾼다.
   * 후보가 아닌 곳은 `handled: false`로 돌려 씬이 살펴보기를 띄운다(조준 중은 예외 — 아래).
   */
  pickCell(state: BattleState, side: Side | null, cell: Vec2, unitId: UnitId | null): Pick {
    const active = state.activeUnit;
    if (!side || !active) return UNHANDLED;
    const s = this.stepNow.k === 'confirm' ? this.stepNow.back : this.stepNow;

    if (s.k === 'move') {
      const to = this.moveCells(state, active).find((m) => m.x === cell.x && m.y === cell.y);
      if (!unitId && to && validate(state, side, { t: 'move', to }).ok) {
        // 묻지 않고 곧장 간다 (2026-12-16 기획자 — 「한 번 더 묻는 걸음을 귀찮아한다」). 잘못 갔으면 [되돌리기]
        this.go(MENU);
        return { handled: true, intent: { t: 'move', to: { ...to } } };
      }
      return UNHANDLED;
    }
    if (s.k === 'attack') {
      if (unitId && this.attackTargets(state, active).includes(unitId)
        && validate(state, side, { t: 'attack', targets: [unitId] }).ok) {
        this.go({ k: 'confirm', c: { k: 'attack', target: unitId }, back: s });
        return HANDLED;
      }
      return UNHANDLED;
    }
    if (s.k === 'aim') {
      const hit = s.targets.find((t) =>
        (typeof t === 'string' ? t === unitId : t.x === cell.x && t.y === cell.y));
      return hit === undefined ? UNHANDLED : this.take(s, hit);
    }
    if (s.k === 'challenge') return unitId ? this.pickUnit(unitId) : UNHANDLED;
    return UNHANDLED;
  }

  /**
   * 장수를 직접 골랐다 — 순서 판의 줄(2026-10-06 기획자 확정 4: 조준 중이면 **후보일 때 대상 지정**).
   * 옛 카드 줄이 하던 일이다: 판 반대편의 대상도 판을 안 거치고 고를 수 있다.
   */
  pickUnit(unitId: UnitId): Pick {
    const s = this.stepNow.k === 'confirm' ? this.stepNow.back : this.stepNow;
    if (s.k === 'challenge') {
      if (!s.targets.includes(unitId)) return UNHANDLED;
      this.go({ k: 'confirm', c: { k: 'challenge', kind: s.kind, target: unitId }, back: s });
      return HANDLED;
    }
    if (s.k !== 'aim') return UNHANDLED;
    return s.targets.includes(unitId) ? this.take(s, unitId) : UNHANDLED;
  }

  // ── 안쪽 ─────────────────────────────────────────────────────

  /**
   * 조준에서 대상을 골랐다 — **고유기술도 확인창을 거친다** (2026-10-24 기획자). 예전에는 고르는 순간 쐈는데, 책략 · 공격처럼
   * 「누구에게 무엇을」을 보여 주고 [확인] · [취소]를 묻는다. [취소]는 조준으로 돌아간다. 조준이 없는 고유기술은
   * 여전히 [사용]이 곧 확인이다(`useUnique`).
   */
  private take(aim: Aim, target: Vec2 | UnitId): Pick {
    this.go({ k: 'confirm', c: { k: 'cast', kind: aim.kind, tactic: aim.tactic, target }, back: aim });
    return HANDLED;
  }

  /** 조준이 필요하면 조준 단계를, 필요 없으면 `null` */
  private aimFor(state: BattleState, side: Side, kind: CastKind, tactic?: TacticId): Aim | null {
    const unit = state.units[state.activeUnit!]!;
    const spec = aimingSpec(castEffects(unit, kind, tactic));
    if (!spec) return null;
    const near = spec.kind === 'allyOne' || spec.kind === 'enemyOne' ? spec.withinRadius : undefined;
    const only = this.limitNow?.target;
    const targets = castCandidates(state, side, unit.id, kind, tactic);
    return {
      k: 'aim', kind, tactic, tiles: spec.kind === 'tile',
      // 튜토리얼 안내가 대상을 정했으면 그 장수만 — 엔진의 후보 안에서 좁히기만 한다
      targets: only ? targets.filter((t) => t === only) : targets,
      radius: near,
      side: spec.kind === 'allyOne' ? 'ally' : spec.kind === 'enemyOne' ? 'enemy' : undefined,
    };
  }

  /** 책략 · 아이템을 골랐다 — 조준이 필요하면 조준, 아니면 곧장 확인창(확정 2). 둘레 안에 겨눌 장수가 없으면 「없군.」 */
  private begin(state: BattleState, side: Side, kind: 'tactic' | 'item', tactic?: TacticId): void {
    if (kind === 'item' && !usableItemOf(state.units[state.activeUnit!]!)) return;
    const aim = this.aimFor(state, side, kind, tactic);
    // 대상 없이 열어도 되는 것은 둘레가 정해진 조준뿐이다 — 나머지는 엔진이 통과시켜야 한다
    if (kind === 'item' && !this.commands(state, side)?.useItem && aim?.radius === undefined) return;
    if (aim && aim.radius !== undefined && aim.targets.length === 0) {
      this.go({ k: 'none', side: aim.side ?? 'enemy', range: aim.radius });
      return;
    }
    this.go(aim ?? { k: 'confirm', c: { k: 'cast', kind, tactic }, back: kind === 'tactic' ? { k: 'list', kind } : MENU });
  }
}

function sameLimit(a: CommandLimit | null, b: CommandLimit | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.allow.size === b.allow.size && [...a.allow].every((x) => b.allow.has(x))
    && a.moveTo?.x === b.moveTo?.x && a.moveTo?.y === b.moveTo?.y && a.target === b.target && a.until === b.until
    && a.tactic === b.tactic;
}

/** 확인창이 겹겹이 올라가 있으면 맨 처음 자리 */
function rootOf(step: Step): Step {
  return step.k === 'confirm' && step.back.k !== 'menu' ? rootOf(step.back) : step;
}
