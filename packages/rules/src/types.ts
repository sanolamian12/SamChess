/**
 * 삼국 약식 체스 — 룰 엔진 데이터 스키마 v0.1
 *
 * 이 파일은 `packages/rules`의 공개 계약(contract)이다.
 * 서버(권위 판정)와 클라이언트(예측 렌더)가 동일한 타입을 공유한다.
 *
 * 원칙
 *  1. 순수 데이터 + 순수 함수. I/O · Date.now() · Math.random() 사용 금지.
 *  2. 모든 난수는 BattleState.rng를 통과한다 (시드 기반, 재현 가능).
 *  3. 정형 효과는 Effect DSL로, 서사형 S급 스킬은 scriptId 핸들러로 분리한다.
 *
 * 대응 기획서: ../../../../Design/GDD.md
 */

// ═══════════════════════════════════════════════════════════════
// 0. 기본 타입
// ═══════════════════════════════════════════════════════════════

import type { Wounds } from './wounds.ts';

export type Grade = 'S' | 'A' | 'B' | 'C' | 'D' | 'E';

/** 고유기술을 가지는 등급 */
export type SkillGrade = Extract<Grade, 'S' | 'A' | 'B' | 'E'>;

export type PieceType = 'King' | 'Rock' | 'Bishop' | 'Knight' | 'Queen' | 'Pawn';

export type Side = 'P1' | 'P2';

/** dy+ 가 전진 방향 */
export interface Vec2 {
  x: number;
  y: number;
}

/** 안정적 slug. 표시명(한글)이 바뀌어도 참조가 깨지지 않도록 분리한다. */
export type OfficerId = string & { readonly __brand: 'OfficerId' };
export type SkillId = string & { readonly __brand: 'SkillId' };
export type TacticId = string & { readonly __brand: 'TacticId' };
export type UnitId = string & { readonly __brand: 'UnitId' };

/** 절대시간. time 100 = 게임 내 1일 = 실시간 1초. */
export type Time = number;

// ═══════════════════════════════════════════════════════════════
// 1. 정적 데이터 — 엑셀에서 빌드 타임에 생성
// ═══════════════════════════════════════════════════════════════

/** officers.json — 260건 */
export interface OfficerDef {
  id: OfficerId;
  /** 표준 표시명. Chars/ 폴더 파일명 기준 (GDD §9) */
  name: string;
  grade: Grade;
  /** 무력 0~100 — 크리티컬 확률 */
  might: number;
  /** 지력 0~100 — 환술 성공률/저항 */
  intellect: number;
  /** 통솔력 0~100 — 행동 순서 및 WT 기준값 */
  leadership: number;
  /** 소속 세력. 예: '유비군' */
  faction: string;
  /** 초상화 경로. 예: 'chars/관우.png' (440×540 RGBA) */
  portrait: string;
  /** C·D급은 null */
  uniqueSkill: SkillId | null;
}

/** pieces.json — 6건. GDD §3.2 */
export interface PieceDef {
  type: PieceType;
  /** 이동 가능 상대 오프셋 */
  moveMask: readonly Vec2[];
  /** 경로형(막힘) vs 도약형(관통). Knight만 false */
  moveBlocked: boolean;
  /** 이동 후 위치 기준 공격 가능 상대 오프셋 */
  attackMask: readonly Vec2[];
  /** 한 번에 공격 가능한 대상 수. 2026-09-22 Pawn 개편 이후 전 기물 1 */
  maxTargets: number;
}

/** uniqueSkills.json — 40건 (S 30 / A 4 / B 5 / E 1). GDD §4.4 */
export interface UniqueSkillDef {
  id: SkillId;
  name: string;
  hanja: string;
  tier: SkillGrade;
  /** B4 / A5 / S6 / E7 */
  spCost: number;
  /** 원문 시전 효과 (UI 표시용) */
  text: string;
  /** 정형 효과. 서사형 스킬은 비어 있을 수 있다. */
  effects: readonly Effect[];
  /** 코드 핸들러 참조. 데이터로 접히지 않는 S급 전용. */
  scriptId?: string;
}

/** tactics.json — 16건 (지원 8 + 환술 8, 레벨 2~9에 하나씩). GDD §3.7 */
export interface TacticDef {
  id: TacticId;
  name: string;
  school: 'support' | 'illusion';
  /** 습득 가능 레벨 2~9 */
  level: number;
  mpCost: number;
  text: string;
  /** illusion 계열은 성공률 판정을 거친다 */
  requiresResistCheck: boolean;
  effects: readonly Effect[];
}

// ═══════════════════════════════════════════════════════════════
// 2. 효과 DSL
// ═══════════════════════════════════════════════════════════════

export type TargetSpec =
  | { kind: 'self' }
  | { kind: 'allyOne'; withinRadius?: number; /** 시전자 자신은 안 된다(고육지책의 짝) */ notSelf?: boolean; /** 여자 장수에게만(장미 꽃다발) */ female?: boolean }
  /**
   * `withinRadius`는 **아군 쪽과 같은 뜻**이다 — 체비셰프 거리라 1이면 8방향이다
   * (폭약, 2026-09-23). 없으면 거리 제한이 없다(책략 대부분).
   *
   * ⚠ 2026-09-23까지 이 자리에 필드가 **없었고** 엔진의 거리 검사도 `allyOne`
   * 가지 안에만 있었다 — 데이터에 적어도 타입에서 조용히 떨어지고 판정도 안 됐다.
   */
  | {
    kind: 'enemyOne'; anywhere?: boolean; withinRadius?: number;
    /** **이 줄들 위의 칸만** — 상하좌우(4) · 대각선 포함(8) 방향으로 `length`칸 이내, 사이의 유닛은 안 막는다(유성추, 2026-11-28). `blocked`면 앞이 막힌 뒤는 못 겨눈다(야구공 — Rock의 걸음과 같다, 2026-12-26) */
    lines?: { dirs: 4 | 8; length: number; blocked?: boolean };
    /**
     * **고유기술이 아직 남은 적만** (조조 「영웅론」, 2026-09-25 기획자 확정).
     *
     * 남았다 = 사용 횟수가 있거나 **지금 시전 중**이고, 이미 봉인되지 않았다.
     * 봉인은 「앞으로 못 쓴다」라 이미 쓴 적에게 걸면 SP 6이 아무 일도 안 한다 —
     * 그 헛발을 화면의 경고가 아니라 **조준 규칙**으로 막는다. 화면은 후보를
     * `validate()`로 거르므로 이 한 줄이 후보 강조·AI 조준·서버 검증에 함께 선다.
     *
     * `deathMarkable` — 곽가 「유언계책」이 **표식을 붙일 수 있는 적** (2026-10-26 기획자 확정).
     * 군주가 아니고, 이 시전자가 이미 표식을 붙이지 않았고, **소패왕전에 묶여 있지 않다**
     * (`mustTarget` — 태사자 본인이든 태사자가 지목한 쪽이든). 결투가 먼저 서 있으면
     * 결투가 이긴다. 순서가 반대(표식이 먼저)면 막지 않는다 — 곽가가 쓰러지면 그대로 죽는다.
     */
    requires?: 'uniqueSkillLeft' | 'deathMarkable';
  }
  | { kind: 'allAllies' }
  | { kind: 'allEnemies' }
  | { kind: 'alliesInRadius'; radius: number; includeSelf: boolean }
  | { kind: 'tile'; filter?: 'empty' | 'noTerrain' }
  /**
   * 시전자를 **중심**으로 한 정사각 범위 전체 (손권 「수성지주」의 3×3).
   *
   * 조준이 없다 — 중심은 언제나 시전자가 선 칸이라 고를 것이 없고, 그래서
   * `aimingSpec()`이 이것을 돌려주지 않는다. 대신 **선결 조건**이 있다:
   * `filter: 'noTerrain'`이면 범위 안에 다른 지형이 하나라도 있으면 못 쓴다
   * (화계를 끄고 나서 지어야 한다). 그 검사는 `resolveTacticTarget()`이
   * 조준과 별개로 훑는다.
   *
   * 판 밖으로 나가는 칸은 **조용히 잘린다** — 구석에 선 손권도 그릴 수 있는
   * 만큼만 짓고 쓸 수는 있어야 한다.
   */
  | { kind: 'selfArea'; radius: number; filter?: 'noTerrain' }
  /** 순욱 「구류지책」 — 차례가 가장 가까운 적 N명 */
  | { kind: 'nextEnemiesInTurnOrder'; count: number }
  /**
   * 육손 「화소연영」 (2026-11-09 기획자) — **적 King이 선 줄 ± radius줄의 가로 전체**.
   * 조준이 없다 — 발동하는 순간 적 King의 자리로 정한다(시전 지연 0.3일 사이에 King이 움직이면 따라간다).
   * 성지 · 성채(`holy`) · 수계 칸은 빠진다(불이 덮지 못한다). 화계 칸은 덮고, 군량고에도 붙는다.
   * 유닛을 뽑으면 그 칸들에 선 장수 전원이다 — **아군 · 적군을 가리지 않는다**(화계와 같다).
   */
  | { kind: 'enemyKingRows'; radius: number }
  /** 청룡언월도 — 시전자 주변 `radius`칸(체비셰프) 안의 적 전원. 조준이 없고, 닿는 적이 없으면 못 쓴다 */
  | { kind: 'enemiesInRadius'; radius: number }
  /** 장팔사모 — 시전자에서 4방향(또는 8방향) `length`칸 안 줄 위의 적 전원. 앞을 막는 유닛이 있어도 지나 닿는다 */
  | { kind: 'enemiesInLines'; dirs: 4 | 8; length: number };

export type StatusId =
  // 버프
  | 'critical100'          // Critical 확률 100% 고정
  | 'incomingDamageHalf'   // 받는 데미지 절반
  /**
   * 마비산(시장 아이템) — **공격으로 받는 데미지 0** (2026-09-23, GDD §6.5).
   *
   * `incomingDamageHalf`와 **같은 자리**에 걸린다(`resolveAttack`·`forecastAttack`).
   * 그래서 즉사(「온주참화웅」)·삼고초려·유언계책이 저절로 통과하는 것이 구조로
   * 선다 — 그 셋은 `damageUnit()`을 직접 부르므로 「모든 데미지 0」으로 짰다면
   * 예외 목록을 `reason` 문자열로 손수 적어야 했다. 도트·지형·「폭약」(제 설명이
   * 이미 「반감 무시」다)도 같은 이유로 그대로 들어온다 — **반감과 같은 규약이다.**
   */
  | 'incomingDamageZero'
  | 'untargetable'         // 공격 대상이 되지 않음
  | 'illusionImmune'       // 결계 — 모든 환술 무효 + DoT 해제
  | 'illusionAlways'       // 가후 — 내가 거는 환술 100% 발동
  | 'freeMove'             // 감녕/여포 — 맵 어디든 이동
  | 'counterattack'        // 장합 — 피격 시 반격
  | 'zeroMpCost'           // 명경지수 — 책략/환술 MP 0
  | 'damageRedirect'       // 고육지책 — 아군 피해를 대신 받음
  | 'attackAnywhere'       // 백보천양 — 사거리를 무시하고 아무 적이나 공격
  | 'attackStacking'       // 구벌중원 — 공격할 때마다 AT 누적 (magnitude = 누적치)
  | 'instantKillNext'      // 온주참화웅 — 다음 공격 대상은 반드시 사망 (King 포함)
  /** 허저 「단기도강」 — 반경(magnitude) 안의 **아군**이 받는 데미지 절반 */
  | 'auraIncomingHalf'
  /** 여포 「인중여포」 — 반경(magnitude) 안의 **적**이 주는 데미지 절반 */
  | 'auraOutgoingHalf'
  | 'convertOnHit'         // 삼고초려 — 내가 때린 적에게 표식을 남긴다
  | 'convertProgress'      // 삼고초려 피격 횟수 (magnitude). charges에 도달하면 영구 조종
  | 'deathCurse'           // 유언계책 — 시전자 쪽. 사망 후 일정 시간 뒤 표식 붙은 적이 죽는다
  /**
   * 유언계책 — **표식이 붙은 적** 쪽 (2026-10-26). `sourceUnit`이 곽가다.
   * 곽가 편에만 보인다 — 상대에게 가는 전선에서는 `toWire`가 뗀다(`wire.ts`의 `hideDeathMarks`).
   * 차동풍으로 두 번 쓰면 두 명에게 붙고, 곽가가 쓰러지면 둘 다 죽는다.
   */
  | 'deathMark'
  // 디버프
  | 'outgoingDamageHalf'   // 공포
  | 'silence'              // 침묵 — 버프/환술 사용 불가
  | 'dot'                  // 탈진/질병/화계 — 주기적 HP 감소
  | 'mustTarget'           // 소패왕전 — 지정 상대만 공격 가능
  | 'bitterBond'           // 고육지책(주유 쪽) — 차례마다 짝(아군)을 칠지 고른다. sourceUnit = 짝 (2026-11-10)
  /**
   * **일기토 효과** (2026-11-23 기획자, GDD §3.11 R12) — 일기토에 이긴 진영 전원에게 1일. 크리티컬 100% + 받는 공격 피해 절반.
   * 두 효과를 따로 걸지 않고 배지 하나로 건다 — 읽는 자리는 `critSure()` · `halvesIncoming()`(`state.ts`)이다.
   */
  | 'duelBoon'
  /**
   * **설전 효과** (2026-11-23 기획자, GDD §3.11 R13) — 설전에 이긴 진영 전원에게 1일. 책략 MP 소모 0 + 책략이 반드시 걸린다
   * (지형 · 지원 · 환술 전부 — 「결계」를 두른 상대에게 거는 환술만은 막힌다). 읽는 자리는 `tacticMpCost()` · `tacticSure()`(`effects.ts`)이다.
   */
  | 'debateBoon'
  /*
   * ── 전투 아이템이 거는 상태 (2026-11-28 기획자, 대장간 연구 개편) ──
   * 고유기술 · 책략과 **이름을 나눈다** — 같은 상태를 다시 걸면 덮어쓰는 규칙(`applyStatus`)이라, 같은 이름이면
   * 손자병법서가 「간뇌도지」의 반감을 덮어 1/4이 안 되고 수극이 「일당백」의 지속형 결정타를 1회형으로 바꾼다.
   */
  /** 수극 — 다음 공격 한 번 결정타 확정(`charges: 1`). 읽는 자리는 `critSure()`, 깎는 자리는 `resolveAttack` */
  /** 의천검 — 아군 전원 결정타 확정(1일). 읽는 자리는 `critSure()` */
  | 'itemCritAll'
  /** 유성추 — 다음 공격 한 번 사거리가 8방향 두 칸(기물의 사거리에 **더한다**). 읽는 자리는 `attackCellsOf()` */
  /** 손자병법서 — 받는 공격 피해 반감. **다른 반감과 겹친다**(1/4) — 읽는 자리는 `halvingsOf()` */
  | 'itemIncomingHalf'
  /** 태평요술 — 책략 MP 소모 0. 읽는 자리는 `tacticMpCost()` */
  | 'itemZeroMp'
  /** 육도삼략 — 피격 시 반격(확률 없이). 읽는 자리는 `resolveAttack`의 반격 */
  | 'itemCounter'
  /** 불사대(시즌 아이템, 2026-12-31) — `period`마다 HP가 `magnitude`만큼 찬다(`dot`의 짝). 읽는 자리는 `collectTicks` · `applyTick` */
  | 'regen'
  | 'bitterPartner'        // 고육지책(짝 쪽) — 주유에게 맞으면 1일 동안 크리 100% · 적의 공격 대상 안 됨. sourceUnit = 주유
  /**
   * 영웅론(조조) — **게임이 끝날 때까지** 고유기술을 쓸 수 없다 (2026-09-25).
   * 「차동풍」으로 사용 횟수를 돌려받아도 막힌다 — 막는 자리는 `validate()`의
   * `castUniqueSkill` 하나이고 횟수를 건드리지 않는다.
   */
  | 'skillSealed';

/**
 * 상태이상의 성격과 표시 이름.
 *
 * 위 union의 `// 버프` / `// 디버프` 구분을 **기계가 읽을 수 있는 형태로** 옮긴 것이다.
 * 화면이 "이게 버프인가 디버프인가"를 자기 나름대로 판단하지 않게 하려고 여기에 둔다.
 * `Record<StatusId, …>`라서 상태를 새로 추가하면 이 표가 비어 **컴파일이 깨진다** —
 * 화면에 빈칸으로 조용히 새는 일이 없다.
 *
 * 효과의 사양 자체는 여전히 `tools/extract_data.py`의 Effect DSL이 단일 출처다.
 * 여기 있는 것은 그 결과를 어떻게 부를지뿐이다.
 *
 * `desc`는 화면에서 상태 배지를 눌렀을 때 띄우는 안내문이다. 라벨과 같은 자리에 두는 이유는
 * 같은 이유다 — 화면이 상태이상 목록을 따로 적어 두면 엔진과 조용히 어긋난다.
 */
export const STATUS_META: Readonly<Record<StatusId, {
  kind: 'buff' | 'debuff'; label: string; desc: string;
}>> = {
  critical100: { kind: 'buff', label: '크리티컬 100%', desc: '공격이 반드시 크리티컬로 들어간다 (데미지 ×2).' },
  incomingDamageHalf: { kind: 'buff', label: '받는 피해 절반', desc: '받는 데미지가 절반이 된다 (내림).' },
  incomingDamageZero: {
    kind: 'buff', label: '받는 피해 0',
    desc: '공격으로 받는 데미지가 0이 된다. 공격 대상은 그대로 되므로 상대의 턴을 낭비시킨다. 지속 피해·지형 피해와 즉사는 막지 못한다.',
  },
  untargetable: { kind: 'buff', label: '지정 불가', desc: '공격 대상이 되지 않는다. 지정해서 겨누는 것만 막고, 광역 공격과 지형 피해는 그대로 들어간다.' },
  illusionImmune: { kind: 'buff', label: '결계', desc: '모든 환술이 무효가 되고, 책략으로 걸린 탈진·질병이 해제된다. 고유기술이 건 지속 피해는 풀리지 않는다.' },
  illusionAlways: { kind: 'buff', label: '환술 100%', desc: '내가 거는 환술이 저항 없이 반드시 성공한다. 「결계」에는 통하지 않는다.' },
  freeMove: { kind: 'buff', label: '자유 이동', desc: '기물의 이동 마스크를 무시하고 맵의 빈 칸 어디로든 이동한다.' },
  counterattack: { kind: 'buff', label: '반격', desc: '공격받으면 사거리를 무시하고 되받아친다. 반격이 다시 반격을 부르지는 않는다.' },
  zeroMpCost: { kind: 'buff', label: 'MP 소모 0', desc: '책략·환술을 MP 소모 없이 시전한다.' },
  damageRedirect: { kind: 'buff', label: '피해 대신받기', desc: '지정한 아군이 받을 공격 피해를 대신 받는다. 지속 피해와 지형 피해는 넘어오지 않는다.' },
  attackAnywhere: { kind: 'buff', label: '사거리 무시', desc: '공격 범위를 무시하고 맵 위의 아무 적이나 공격한다.' },
  attackStacking: { kind: 'buff', label: 'AT 누적', desc: '공격할 때마다 AT가 1씩 오른다. 효과가 끝나면 누적분은 사라진다.' },
  instantKillNext: { kind: 'buff', label: '다음 공격 즉사', desc: '다음 공격 대상이 반드시 쓰러진다.' },
  auraIncomingHalf: { kind: 'buff', label: '오라 — 아군 피해 절반', desc: '반경 안의 아군이 받는 데미지가 절반이 된다. 거리는 피해를 입는 순간마다 다시 잰다.' },
  auraOutgoingHalf: { kind: 'buff', label: '오라 — 적 공격 절반', desc: '반경 안의 적이 주는 데미지가 절반이 된다. 거리는 피해를 입는 순간마다 다시 잰다.' },
  convertOnHit: { kind: 'buff', label: '삼고초려', desc: '내가 때린 적에게 표식이 쌓인다. 3회 쌓이면 그 적의 지휘권을 게임이 끝날 때까지 가져온다.' },
  convertProgress: { kind: 'debuff', label: '삼고초려 피격', desc: '「삼고초려」 표식이 쌓이는 중이다. 다 차면 지휘권을 빼앗긴다 — 소속은 그대로지만 옛 아군을 공격하게 된다.' },
  deathCurse: { kind: 'buff', label: '유언계책', desc: '쓰러진 뒤 일정 시간이 지나면 표식을 붙인 적이 함께 쓰러진다.' },
  deathMark: { kind: 'debuff', label: '유언계책 표식', desc: '곽가가 쓰러지고 일정 시간이 지나면 함께 쓰러진다. 상대 편에는 보이지 않는다.' },
  outgoingDamageHalf: { kind: 'debuff', label: '공포', desc: '주는 데미지가 절반이 된다 (내림).' },
  silence: { kind: 'debuff', label: '침묵', desc: '책략·환술을 시전할 수 없다.' },
  dot: { kind: 'debuff', label: '지속 피해', desc: '일정 주기마다 HP가 줄어든다. 책략으로 걸린 것(탈진·질병)은 「결계」로 풀리지만, 고유기술이 건 것은 풀리지 않는다.' },
  mustTarget: { kind: 'debuff', label: '지정 강제', desc: '지정된 상대만 공격할 수 있다.' },
  bitterBond: { kind: 'buff', label: '고육지책', desc: '차례마다 지정한 아군을 칠지 고를 수 있다(거리 무관 · 평타). 맞은 아군은 1일 동안 크리티컬 100% · 적의 공격 대상이 되지 않는다.' },
  bitterPartner: { kind: 'buff', label: '고육지책', desc: '주유에게 맞으면 1일 동안 크리티컬 100% · 적의 공격 대상이 되지 않는다.' },
  duelBoon: { kind: 'buff', label: '일기토 효과', desc: '일기토에서 이긴 기세 — 공격이 반드시 크리티컬로 들어가고(데미지 ×2), 공격으로 받는 데미지가 절반이 된다.' },
  debateBoon: { kind: 'buff', label: '설전 효과', desc: '설전에서 이긴 기세 — 책략을 MP 소모 없이 시전하고, 책략이 반드시 걸린다. 「결계」를 두른 상대에게 거는 환술은 막힌다.' },
  skillSealed: { kind: 'debuff', label: '고유기술 봉인', desc: '게임이 끝날 때까지 고유기술을 쓸 수 없다. 시전 중이던 고유기술은 무산됐다. 풀리지 않는다.' },
  itemCritAll: { kind: 'buff', label: '결정타 100%', desc: '공격이 반드시 결정타로 들어간다 (데미지 ×2).' },
  itemIncomingHalf: { kind: 'buff', label: '받는 피해 반감', desc: '받는 데미지가 절반이 된다. 다른 반감과 겹친다.' },
  itemZeroMp: { kind: 'buff', label: '책략 MP 0', desc: '책략을 MP 소모 없이 시전한다.' },
  itemCounter: { kind: 'buff', label: '반격', desc: '공격을 받으면 반드시 반격한다.' },
  regen: { kind: 'buff', label: '매일 회복', desc: '하루에 한 번 HP가 찬다.' },
};

export type Effect =
  /**
   * 상태이상 부여.
   * - `duration` 미지정 = 해제 전까지 영구 (탈진·질병)
   * - `charges` 지정 = N회 소모형 (증폭·반감)
   * - `period` 지정 = 정산 주기 (`dot` · `regen`)
   */
  | { t: 'applyStatus'; target: TargetSpec; status: StatusId; duration?: Time; magnitude?: number; magnitudePct?: number; charges?: number; period?: Time; cleansable?: boolean }
  /** 상태이상 해제. 「결계」가 탈진·질병(dot)을 푸는 데 쓴다. `cleansable: false`인 것은 남는다. */
  | { t: 'removeStatus'; target: TargetSpec; status: StatusId }
  /** 즉시 데미지 (AT 기준 아님, 고정값 또는 최대HP 비율) */
  | { t: 'damage'; target: TargetSpec; flat?: number; pctMaxHp?: number }
  | { t: 'heal'; target: TargetSpec; flat?: number; pctMaxHp?: number }
  /** WT 가감. 음수 = 빨라짐 */
  | { t: 'modifyWt'; target: TargetSpec; delta: number; turns?: number }
  | { t: 'setMp'; target: TargetSpec; value: number }
  /** side: 'enemy' → 적 진영 SP */
  | { t: 'modifySp'; side: 'self' | 'enemy'; delta: number }
  /** `duration`이 있으면 그만큼 뒤에 꺼진다(육손 「화소연영」의 불 4.9일). 없으면 끌 때까지 남는다 */
  | { t: 'createTerrain'; target: TargetSpec; terrain: TerrainId; duration?: Time }
  | { t: 'removeTerrain'; target: TargetSpec; terrain: TerrainId }
  /** 적 유닛 조종 */
  /** `duration`이 있으면 횟수가 아니라 시간으로 풀린다 — 그동안 차례가 몇 번 오든 조종한다(연애편지, 2026-12-26) */
  | { t: 'controlEnemy'; target: TargetSpec; mode: ControlMode; uses: number; duration?: Time }
  /** 장료지제 — 즉시 전 적군 1회 공격 */
  | { t: 'attackAllEnemiesOnce' }
  /**
   * **아이템으로 치는 공격** (2026-11-28 — 개산대부 · 청룡언월도 · 장팔사모). 캐릭터의 공격과 **별개**라 차례를
   * 쓰지 않는다 — 아이템이 차례를 끝내지 않으므로 그 뒤에 평소대로 또 칠 수 있다. 한 대는 평타와 같은 판정
   * (`resolveAttack` — 반감 · 대신받기 · 반격 그대로)이고, `critical`이면 결정타로 확정한다(굴리지 않는다).
   * `knockback`이면 맞은 적을 시전자 반대쪽으로 한 칸 민다 — 판 밖 · 다른 유닛 · 막힌 지형 · 군량고면 못 밀고
   * 대신 `blockedDamage`를 더 준다(반감을 안 탄다).
   */
  | { t: 'strike'; target: TargetSpec; critical?: boolean; knockback?: { blockedDamage: number } }
  /** 방덕 — 최대 HP 2배 (현재 HP 유지) */
  /** 최대 HP를 곱한다 — `fill`이면 HP를 그 새 최대치까지 채운다(방덕 「세한지송백」, 2026-10-30) */
  | { t: 'multiplyMaxHp'; target: TargetSpec; factor: number; fill?: boolean }
  /** 제갈량 — 고유기술 사용 횟수 추가 */
  | { t: 'grantUniqueSkillUses'; target: TargetSpec; count: number }
  /**
   * 조조 「영웅론」 — 대상이 **시전 중인 고유기술을 무산시킨다** (2026-09-25).
   * 시전자가 죽어 무산되는 것(`damageUnit()`)과 같은 규약이다: SP·사용 횟수는
   * 시전할 때 이미 나갔고 돌려주지 않는다. 시전 중이 아니면 아무 일도 안 한다.
   */
  | { t: 'cancelCasting'; target: TargetSpec };

export type TerrainId =
  | 'fire'    // 화계 — time 100마다 HP 1 감소
  /**
   * 수계 — 진입 불가. **지금은 아무도 만들지 않는다** (2026-09-03): 이 칸을 깔던
   * 책략 「수계」·「매립」을 지웠다 — 진입 불가 지형을 여럿 깔면 판이 막혀 결착이
   * 안 나는 판이 생길 수 있었다. 엔진의 진입·경로 판정(`state.ts`·`pieces.ts`)은
   * 그대로 남는다: 지우면 이동 규칙 전부를 다시 건드려야 하고, 진입 불가 지형이
   * 다시 필요해질 때 되살릴 자리가 없어진다. 지금 이 값이 실제로 나타나는 곳은
   * 개발용 통로(`?demo=1&terrain=1`)와 회귀 테스트뿐이다.
   */
  | 'water'
  | 'holy'    // 수성지주 — time 100마다 HP 1 회복
  /**
   * 바위 — 수계와 같이 **진입 · 경로 불가**(2026-11-10, 장비 튜토리얼: 장비가 장판교를 바위로 막는다). 책략 · 고유기술은 안 만들고
   * 판의 처음 지형(`ScenarioSetup.terrain`)과 튜토리얼 장면만 깐다. 그림은 `assets/icons/map/지형_바위.png`
   */
  | 'rock';

/** 들어갈 수도 지나갈 수도 없는 지형 — 진입 · 경로 판정(`boardQuery`)과 시간 정산(건너뜀)이 함께 본다 */
export const BLOCKING_TERRAIN: ReadonlySet<TerrainId> = new Set<TerrainId>(['water', 'rock']);

/**
 * 지형의 표시 이름과 안내문. `STATUS_META`와 같은 자리·같은 이유다.
 *
 * `Record<TerrainId, …>`라 지형이 늘면 이 표가 비어 **컴파일이 깨진다.**
 * 덤으로 지형 목록을 **런타임에서도** 셀 수 있게 되는데, 화면의 지형 그림 표
 * (`client/src/battle/terrain.ts`)가 빠짐없이 채워졌는지 그걸로 검사한다 —
 * 그림 표는 문자열이라 컴파일이 지켜 주지 않는 자리가 있다.
 */
export const TERRAIN_META: Readonly<Record<TerrainId, { label: string; desc: string }>> = {
  fire: { label: '화계', desc: '이 칸에 선 유닛의 HP가 1일마다 2씩 줄어든다.' },
  water: { label: '수계', desc: '유닛이 들어갈 수 없는 칸이다. 이동 경로로도 쓸 수 없다.' },
  holy: { label: '성지', desc: '이 칸에 선 유닛의 HP가 일정 주기마다 1씩 차오른다.' },
  rock: { label: '바위', desc: '유닛이 들어갈 수 없는 칸이다. 이동 경로로도 쓸 수 없다.' },
};

export interface TerrainTile {
  pos: Vec2;
  terrain: TerrainId;
  /** 마지막으로 정산한 절대시간 */
  lastTickedAt: Time;
  /** 이 시각에 꺼진다 — 육손 「화소연영」의 불. 없으면 끌 때까지 남는다(화계 · 성지) */
  expiresAt?: Time;
  /**
   * 여러 칸을 한 번에 깐 지형의 **조각 정보** — 손권 「수성지주」의 성채뿐이다.
   *
   * 판정에는 진영(`side`)만 쓰인다 — 성채는 그 진영의 유닛만 회복시킨다(2026-12-14 기획자, `applyTick`).
   * 조각(`dx` · `dy`)은 화면이 「이 칸에 성채의 어느 조각을 그릴 것인가」를 정하는 데 쓴다 — 중심에서의
   * 상대 위치가 곧 조각(중앙 성 · 성벽 · 모서리)이고, 진영이 곧 색이다.
   *
   * **모양을 이웃으로 되짚지 않는 이유**: 손권이 둘이면 성채가 붙거나 겹칠 수
   * 있어 이웃만 봐서는 어느 성의 조각인지 알 수 없고, 색은 애초에 이웃에
   * 안 적혀 있다. 그래서 깔 때 함께 적는다.
   */
  fort?: { side: Side; dx: number; dy: number };
  /** 그림을 안 그린다 — 지도에 이미 그려진 강처럼 판정만 있는 칸(2026-11-10, 장비 튜토리얼의 강). 판정은 그대로다 */
  hidden?: boolean;
}

// ═══════════════════════════════════════════════════════════════
// 3. 성장 · 경제 테이블
// ═══════════════════════════════════════════════════════════════

/** growth.json. GDD §4.2 */
export interface GrowthConfig {
  /** Level 1 기본치 */
  base: { hp: 10; mp: 5; at: 2 };
  /** 레벨업 시 택1 */
  statChoices: readonly [{ hp: 5 }, { mp: 2 }, { at: 0.5 }];
  maxLevel: number;
  /** Level 2~9 */
  levelUp: readonly LevelUpReq[];
}

/**
 * 레벨업 요건. **성공 확률이 없다** — 2026-08-04에 실패를 없애고 전 레벨 100%로
 * 확정했다(GDD §4.3). 난이도는 필요 카드 수로만 조절한다.
 */
export interface LevelUpReq {
  level: number;      // 2~9
  cardsRequired: number;
}

/** city.json. GDD §5 */
export interface CityLevelDef {
  level: number;          // 1~9
  materialsToUpgrade: number | null; // Lv1은 null
  grainPerHour: number;
  grainCap: number;
  characterPool: number;
}

/** economy.json. GDD §6 */
export interface EconomyConfig {
  grainPerGold: number;      // 20
  materialsPerGold: number;  // 1
  /** 상점 가챠에 등장하는 등급 — "계정별 유한 랜덤 어레이" 모델(C·D 제외) */
  gachaGrades: readonly Grade[];
  gachaPull: Readonly<Record<'one' | 'three' | 'five', { gold: number; count: number }>>;
  /** 장수 1명당 가챠 배열 슬롯 수 = 레벨업 누적 카드 수 × 이 배수. `@samchess/meta`의 `gacha.ts` 참조 */
  gachaSlotMultiplier: number;
  /** 잉여 카드로 모집 — 등급마다 드는 잉여 카드 수 (2026-11-24, `@samchess/meta`의 `surplus.ts`) */
  surplusExchange: Readonly<Record<'A' | 'S' | 'E', number>>;
  respecItemGold: number; // 둔갑천서 10
}

// ═══════════════════════════════════════════════════════════════
// 4. 전투 런타임 상태 — 서버 권위
// ═══════════════════════════════════════════════════════════════

/**
 * 대전 규모.
 *
 * **1:1은 없앴다** (2026-08-04 기획자 결정). 원문의 「1:1은 군주전」은 King 하나로만 두는
 * 뜻이었는데, 기물 조합이라는 이 게임의 정체성이 통째로 빠지고 편성할 것도 없어진다.
 * GDD §12 미결 #8이 이것으로 해소됐다.
 */
export type BattleMode = '3v3' | '5v5';

/**
 * 대전이 아닌 판의 종류 — **도적떼 방어전**(GDD §5.11)과 **튜토리얼**.
 *
 * 없으면 대전이다. 도적떼면 판 크기 · 배치 구역 · 기본 자리 · 처음부터 서 있는 지형 ·
 * 양쪽 인원이 전부 `raid.ts`에서 온다. `mode`는 그때 **인원이 아니라 보상 등급**이다
 * (`raidMode()` 참조).
 *
 * 튜토리얼이면 그것들이 전부 `BattleConfig.setup`(`ScenarioSetup`)에서 온다 — 판마다
 * 크기 · 자리 · 시작 HP가 다르고, **King이 없어도 된다**(기물 하나씩 배우는 판).
 * 승패는 대전과 같은 `checkEnd`(King 격파 또는 전멸)다. `mode`는 뜻이 없다.
 *
 * 수성전(`'siege'`, GDD §8.8 단계 6)은 **대전 판 그대로**다 — 인원 · 판 크기 · `mode`가 대전과 같고, 북군 군량고 대신
 * 성채가 서며 60일이면 북군이 이긴다(`siege.ts`). 방침이 실린 공성전만 이 판이다.
 *
 * 배수진(`'waves'`, 2026-12-28)은 대전 판에서 **군량고가 없는** 판이다 — 적을 모두 쓰러뜨려야 넘기고(적 King만으로는 안 끝난다), 내 King이
 * 쓰러지거나 60일이면 진다(`waves.ts`).
 *
 * 영웅결집(`'rally'`, 2026-12-28)은 **대전 판 그대로**에서 일기토 · 설전만 없다 — 판 하나를 여러 사람이 장수 하나씩 나눠 둔다. 누가 어느 장수를
 * 두는지는 엔진이 모른다(대전 서버의 `rally-room.ts`).
 */
export type BattleScenario = 'raid' | 'tutorial' | 'siege' | 'waves' | 'arena' | 'rally';

/**
 * 게임용 AI의 성향 (2026-12-18 기획자, `gameAi.ts`) — 방어형 · 공격형 · 도적. 판에 실린 진영의 AI 차례는 `gameTurn()`이 둔다.
 * 없으면 기본 AI(밸런스 측정용 기준 AI)다.
 */
export type GameAiStyle = 'defensive' | 'offensive' | 'raid';

// ═══════════════════════════════════════════════════════════════
// 수비군 방침 (GDD §8.8 「단계 6에서 정한 것」, 2026-10-30)
// ═══════════════════════════════════════════════════════════════

/**
 * 행동 방침 — 기물마다 하나. `hold`(수성)는 King만, `escort`(호위)는 King 밖만 고른다(`STANCES_FOR`).
 * 엔진이 읽는 자리는 `policy.ts` 하나다.
 */
export type DefenseStance = 'hold' | 'occupy' | 'advance' | 'assassinate' | 'escort';

/** 행동의 길 — 화면 왼쪽 · 가운데 · 오른쪽(수성전 판은 돌리지 않으므로 화면 = 판 좌표, x가 작은 쪽이 왼쪽) */
export type PolicyRoute = 'L' | 'C' | 'R';

/**
 * 고유기술 방침의 사용 조건 — 기술마다 (A) · (B) · (C) 세 갈래(`policy.ts`의 `SKILL_AIMS`, 2026-12-05 기획자). 화면은 이 이름으로 문구(`gp.skAim.*`)를 고른다.
 * 숫자가 붙은 것은 같은 조건의 다른 값이다(`depotNear3` = 적 군량고까지 이동 3번 이하)
 */
export type SkillAim =
  | 'allyEngaged' | 'selfEngaged' | 'selfReach'
  | 'enemyHalfHp' | 'allyHalfHp' | 'selfHalfHp' | 'selfLost2' | 'selfHp20'
  | 'alliesLost3' | 'alliesHalf2' | 'allyKingHalfHp'
  | 'lastEnemy' | 'twoLeftKingReach'
  | 'depotClear' | 'depotNear2' | 'depotNear3' | 'depotNear5' | 'allyDepotNear3' | 'kingNear2'
  | 'alliesDone' | 'allyUsed2' | 'allyUsed1'
  | 'adjacentBoth' | 'noAllyInCamp' | 'foesInCamp3' | 'kingOnDepot' | 'kingTargetable' | 'killNext'
  | 'lv2Foes4' | 'lv2Foes3' | 'lv2Foes2'
  | 'fortAllies' | 'fortHalf' | 'fortKing'
  | 'heroESAB' | 'heroSEAB' | 'heroSAEB'
  | 'noneUsed' | 'oneUsed' | 'twoUsed';

/** 책략 방침의 대상 갈래 — 지원책 · 환술마다 넷, 대회복 · 유인 · 초선 · 화계는 둘(`policy.ts`의 `TACTIC_AIMS`). 화면은 이 이름으로 문구(`gp.aim.*`)를 고른다 */
export type TacticAim =
  | 'allyEngaged' | 'healNear' | 'illusioned'
  | 'bigHeal' | 'hurtThree' | 'foeEngaged' | 'foeHalfHp' | 'foeMpLost'
  | 'lureDepot' | 'lureIntoReach';

/**
 * 책략 방침의 한 줄. `caster`가 `null`이면 「누구든지」 · `tactic`은 **원본 id**(태학 개량형도 원본으로 적는다).
 * **장수마다 자기에게 걸리는 줄의 차례가 곧 그 장수의 책략 순위이고, 앞 셋(1 · 2 · 3순위)만 쓴다**(2026-12-04 기획자).
 * 누구에게 · 어느 상황에는 책략마다 두 갈래 중 하나다(`policy.ts`의 `TACTIC_AIMS` — 예전의 사용 조건 `when`은 없어졌다)
 */
export interface TacticRule {
  caster: OfficerId | null;
  tactic: TacticId;
  /** 성공 확률(지원 · 환술 · 화계 모두, `illusionChance`)이 이 값(%) 이상일 때만 쓴다. 없으면 `DEFAULT_MIN_CHANCE`(30) */
  minChance?: number;
  /** 누구에게 · 어느 상황에 — 그 책략의 갈래(`TACTIC_AIMS`) 중 하나. 없으면 그 책략의 기본(`defaultAim`) */
  aim?: TacticAim;
}

/** 고유기술 방침의 한 줄 — 열쇠는 장수다(A · B급은 같은 기술을 여럿이 가진다) */
export interface SkillRule {
  officer: OfficerId;
  /** 언제 — 그 기술의 갈래(`SKILL_AIMS`) 중 하나. 없으면 (A)(2026-12-05 — 그전에는 `when`: SP 충전 즉시 · 조우 등 일곱 가지) */
  aim?: SkillAim;
  /**
   * 진영 SP가 이 값 이상일 때만 쓴다(2026-12-05 기획자 — 수비군 설정의 「SP 몇 이상」). 기술의 비용 ~ 판의 SP 상한(`FORMULA.battleSpCap`).
   * 없으면 비용만 되면 쓴다(= 예전 그대로)
   */
  minSp?: number;
}

/**
 * 한 진영의 방침. **판에 실린 것은 풀린 값이다** — 성립하지 않는 줄은 meta가 이미 뺐다(`resolvePolicy`).
 * 줄의 차례가 곧 순위다.
 */
export interface DefensePolicy {
  stances: Partial<Record<PieceType, DefenseStance>>;
  /**
   * 행동의 길(2026-12-03 기획자) — 점령 · 진군 · 암살이 화면 왼쪽(L) · 가운데(C) · 오른쪽(R) 중 어디를 타고 가는가.
   * 없는 기물은 C(= 예전 걸음 그대로). 판 가운데 줄을 넘기 전까지만 그 길의 목표점을 향하고, 넘으면 곧장 목표로 간다(`routeAim`)
   */
  routes?: Partial<Record<PieceType, PolicyRoute>>;
  tactics: TacticRule[];
  skills: SkillRule[];
  /**
   * **방침을 안 건드린 수비군** (2026-12-18 기획자) — 성 주인이 수비군 설정을 한 번도 저장하지 않았으면 meta가 단다(`resolvePolicy`).
   * 그러면 방침 대신 게임용 AI(방어형 · 공격형, 판의 시드로 — `gameAiStyleFor`)가 둔다. 판은 그대로 수성전 판이다
   */
  auto?: true;
}

/**
 * 튜토리얼 판을 짜는 값 (`scenario: 'tutorial'`). **배치 단계가 없다** — 자리는 여기서 정해진다.
 *
 * 편성(`rosters`)과 **같은 순서**로 읽는다 — `positions.P1[0]`은 `rosters.P1[0]`의 자리다.
 * 덮어쓰기는 성장으로 만든 값 위에 얹는다(HP · MP는 **지금 값**만, 최대치는 그대로다 —
 * 「HP 1만 남은 도적」은 다친 도적이지 약한 도적이 아니다).
 */
export interface ScenarioSetup {
  /** 판 크기 (열 × 행) */
  readonly board: Vec2;
  readonly positions: Readonly<Record<Side, readonly Vec2[]>>;
  /** 편성 순서대로. 빈 칸(`undefined`)은 덮어쓰지 않는다 */
  readonly overrides?: Readonly<Partial<Record<Side, readonly (UnitOverride | undefined)[]>>>;
  /** 진영 SP의 시작값 (상한 안에서). 없으면 대전과 같은 식 */
  readonly startSp?: Readonly<Partial<Record<Side, number>>>;
  /**
   * **판의 목표** (S급 튜토리얼, 2026-10-24). 없으면 대전과 같은 승패(`checkEnd` — King 격파 · 전멸)뿐이다.
   * 있어도 그 승패는 그대로 살아 있다 — 목표는 그 **위에** 얹힌다(먼저 닿는 쪽이 판을 끝낸다).
   * 목표는 언제나 **사람 진영(P1)**의 것이다. 판정 자리는 `state.ts`의 `checkGoals()` 하나다.
   */
  readonly goals?: ScenarioGoals;
  /** **처음부터 깔린 지형** (2026-11-10, 장비 튜토리얼 — 장판교의 강 한 줄을 다리 한 칸만 남기고 막는다) */
  readonly terrain?: readonly { readonly pos: Vec2; readonly terrain: TerrainId; readonly hidden?: boolean }[];
  /**
   * **일기토 · 설전을 켠다** (2026-11-12, 전투 기초의 일기토 · 설전 판) — 튜토리얼에는 대결이 없지만(GDD §3.11 R20) 그것을 가르치는
   * 판만은 켠다. 켜면 대전과 같이 SP 상한 15도 붙는다(`duelRulesOn` 하나가 둘을 함께 켠다)
   */
  readonly duels?: boolean;
  /**
   * **사람이 장수 하나만 맡는다** (2026-12-28, 중원의 옛 전장) — 그 진영의 나머지 장수는 기준 AI가 둔다. 읽는 자리는 `playedBy()` 하나다.
   * 없으면 지금까지처럼 사람이 진영을 통째로 맡는다
   */
  readonly solo?: UnitId;
}

/** 판의 목표 — `win` 중 하나를 이루면 P1이 이기고, `lose` 중 하나가 일어나면 P1이 진다 */
export interface ScenarioGoals {
  readonly win?: readonly WinGoal[];
  readonly lose?: readonly LoseGoal[];
}

/** 칸의 사각형 — 양 끝을 포함한다 */
export interface Area { readonly x0: number; readonly x1: number; readonly y0: number; readonly y1: number }

export type WinGoal =
  /** 지정 적을 쓰러뜨린다 (King이 아니어도) */
  | { readonly kind: 'killTarget'; readonly unit: UnitId }
  /** 적을 N명 쓰러뜨린다 */
  | { readonly kind: 'killCount'; readonly count: number }
  /** 지정 아군이 구역 안에 선다 — 제 손으로 걸어 들어와 멈춰야 한다(조종당한 이동은 안 센다) */
  | { readonly kind: 'reach'; readonly unit: UnitId; readonly area: Area }
  /** 시각까지 버틴다 — 그때 판이 아직 안 끝났으면 이긴다 */
  | { readonly kind: 'survive'; readonly until: Time }
  /** 지정 적을 제 편으로 만든다 (영구 조종 — 삼고초려) */
  | { readonly kind: 'convert'; readonly unit: UnitId }
  /** 지정 적의 HP를 최대치의 `pct`% 이하로 깎는다 — 쓰러뜨리지 않아도 끝난다 */
  | { readonly kind: 'hpBelow'; readonly unit: UnitId; readonly pct: number }
  /**
   * 그 종류의 대결(일기토 · 설전)에서 이긴다 — 어느 결말(0 · 거절 · 도망)이든 P1이 이긴 대결이 끝나는 순간(2026-11-12, 전투 기초의 일기토 · 설전 판).
   * 그 통의 `duelEnded`를 본다 — 로그를 훑지 않는다
   */
  | { readonly kind: 'duelWon'; readonly duel: DuelKind };

export type LoseGoal =
  /** 지정 아군이 쓰러지거나 **영구히 조종당한다**(삼고초려) — 그 장수를 잃은 것이다 */
  | { readonly kind: 'unitLost'; readonly unit: UnitId }
  /** 시각을 넘긴다 — 그때까지 이기지 못했다 */
  | { readonly kind: 'timeUp'; readonly at: Time };

export interface UnitOverride {
  /** 지금 HP (최대치 이하) */
  readonly hp?: number;
  /** 지금 MP (최대치 이하) */
  readonly mp?: number;
  /** 첫 WT — 차례를 정해 둘 때. 이후는 늘 그렇듯 `wtBase`로 돌아온다 */
  readonly wt?: number;
  /**
   * 고유기술 남은 횟수 — 0이면 그 판에서 못 쓴다(2026-11-10, 장비 튜토리얼: 강 건너 장료의 「장료지제」가 이야기 밖에서 터지지 않게).
   * 줄이기만 한다(원래 횟수보다 크면 던진다)
   */
  readonly uniqueSkillUses?: number;
}

/**
 * 전투의 단계. **실시간 제한값은 여기 적지 않는다** — `timing.ts`가 단일 출처다.
 *
 * 예전에는 이 자리에 「배치 60초 · 정찰 15초」가 적혀 있었는데 2026-08-04에 **둘 다
 * 30초로** 조정됐다(GDD §3.9). 코드는 클라이언트의 상수를 읽고 있어 **동작은
 * 멀쩡했고 실행으로는 안 잡혔다** — 숫자를 두 번 적으면 한쪽만 낡는다.
 */
export type BattlePhase =
  | 'deploy'      // 배치 — 진영 안에서 자리를 잡는다 (DEPLOY_MS)
  | 'waiting'     // 상대 준비 대기 — 배치 단계가 있는 판의 걸음. **대전은 배치를 건너뛰어 나타나지 않는다** (데모 `?late=1`만)
  | 'scout'       // 정찰 — 양측 기물을 살펴본다 (SCOUT_MS)
  | 'running'     // 절대시간 진행 중
  | 'control'     // 제어권 부여, 절대시간 정지 (CONTROL_MS — 온라인에만)
  | 'duel'        // 일기토 · 설전 — 제어 중에 열린다. 시간은 계속 멈춰 있고, 끝나면 **언제나 `control`로 돌아간다** (GDD §3.11 R17)
  | 'finished';

export interface BattleState {
  readonly matchId: string;
  readonly seed: number;
  /** 소비한 난수 개수. 리플레이 재현용 */
  rngCursor: number;

  /**
   * 판 크기. 대전 · 공성전 · 도적떼는 **언제나** `{ x: 25, y: 15 }`다 — 인원과 무관하다 (GDD §3.1 · §5.11.
   * 2026-11-30에 대전이 20행에서 15행으로 줄어 도적떼 판과 같아졌다). 튜토리얼만 `ScenarioSetup.board`다.
   * **판 안을 묻는 자리는 전부 이 값을 읽는다** — `FORMULA.board`를 읽으면 튜토리얼 판 밖으로 걸어 나간다.
   */
  readonly boardSize: Vec2;
  /**
   * 옛 대전 규모의 이름표 — **엔진은 안 읽는다**(인원은 명단에서 센다). meta · 서버가 모드를 걷을 때까지 실려 다닐 뿐이다
   * @deprecated 부대 통합 3 · 4단계에서 걷는다
   */
  readonly mode?: BattleMode;
  /** 대전이 아닌 판 (`BattleScenario`). 없으면 대전이다 */
  readonly scenario?: BattleScenario;
  /** 진영의 게임용 AI 성향 (`BattleConfig.ai`, `gameAi.ts`) — 있는 진영의 AI 차례는 `gameTurn()`이 둔다(방침보다 먼저). 판 안에서 안 바뀐다 */
  readonly ai?: Partial<Record<Side, GameAiStyle>>;
  /** 배수진 — 지금 몇째 Wave이고 앞 Wave들에서 흐른 시간 (`waves.ts`) */
  readonly wave?: { readonly n: number; readonly before: Time };
  /** 비무대 — 몇째 싸움 · 앞 싸움들에서 흐른 시간 · 양쪽에 남은 장수 수(지금 싸우는 장수까지). 다음에 누가 나오는지는 싣지 않는다 (`arena.ts`) */
  readonly arena?: { readonly n: number; readonly before: Time; readonly left: Readonly<Record<Side, number>> };
  /** 튜토리얼 판의 목표 (`ScenarioSetup.goals`). 없으면 대전과 같은 승패뿐이다 */
  readonly goals?: ScenarioGoals;
  /** 대결을 켠 튜토리얼 판 (`ScenarioSetup.duels`) — 읽는 자리는 `duelRulesOn()` 하나다 */
  readonly duels?: true;
  /** 사람이 맡은 장수 하나 (`ScenarioSetup.solo`) — 읽는 자리는 `playedBy()` · `soloDown()`이다 */
  readonly solo?: UnitId;
  /**
   * 진영의 AI 방침 (`BattleConfig.policy`) — 공성전 수비군만 싣는다. 있는 진영의 AI 차례는 `policyTurn()`이 둔다.
   * 판 안에서 안 바뀐다.
   */
  readonly policy?: Partial<Record<Side, DefensePolicy>>;
  /**
   * **철조망이 쳐진 줄** (2026-12-14 기획자, 도적떼 판만 — `BattleConfig.wire`). 도적이 이 줄을 처음 넘어서면(앞 칸 `y`가 이 값보다
   * 작고 도착 칸이 이 값 이상) 지금 HP의 절반을 잃는다(내림이라 죽지 않는다). 장수마다 판에 한 번(`UnitState.wired`). 지형이 아니다 —
   * 화계가 그 칸에 깔려도 철조망은 그대로다. 판정은 `crossWire()` 하나다
   */
  readonly wireRow?: number;

  phase: BattlePhase;
  /** 절대시간. phase === 'control' 동안 정지 */
  time: Time;

  units: Record<UnitId, UnitState>;
  terrain: TerrainTile[];

  /** 진영 공유 SP. cap = 참여 아군 수 × 5 */
  sp: Record<Side, number>;
  spCap: Record<Side, number>;

  /** 현재 제어권을 가진 유닛. phase === 'control'일 때만 non-null */
  activeUnit: UnitId | null;
  /** 현재 턴에 무엇을 소진했는지. phase === 'control'일 때만 non-null */
  activeTurn: TurnProgress | null;
  /** 제어 시작 시각 (실시간 ms). 20초 타임아웃 판정용 — 서버가 주입 */
  controlStartedAtMs: number | null;

  /** 배치 완료 여부. 양측 true → 'scout' */
  ready: Record<Side, boolean>;

  /**
   * `[차례 넘기기]`를 누른 횟수 (진영별 **누적**). `SKIP_TO_WIN`에 닿으면 그 쪽이 이긴다
   * (GDD §3.3 · §3.9 · 2026-08-19 확정).
   *
   * **되돌리지 않는다** — 한 판 동안 센다. 중간에 상대가 정신을 차려도 그대로 남는다.
   * 한 번 누르려면 상대가 `CONTROL_MS`를 통째로 흘려보내야 하므로 3번은 **최소 60초의
   * 무응답**이다.
   *
   * **저장 형식이 아니다** — `BattleState`는 런타임 상태라 마이그레이션이 없다.
   */
  skips: Record<Side, number>;

  /** 지연 발동 대기열 — 곽가 「유언계책」처럼 "사후 time N 뒤" 터지는 것들 */
  pending: PendingEffect[];

  /**
   * 일기토 · 설전 신청권을 쓴 진영 (GDD §3.11 R5) — **진영 단위**, 한 판에 종류마다 한 번. 신청하는 순간 켜진다(거절당해도).
   * 대결 전에 만든 상태에는 없다 — 읽는 자리는 `duelUsedBy()` 하나다.
   */
  duelUsed?: Partial<Record<Side, { duel?: true; debate?: true }>>;
  /** 진행 중인 대결 — 동시에 둘은 없다. 있으면 `phase === 'duel'` */
  duel?: DuelState;

  winner: Side | null;
  /** 승부가 난 방식. King 격파는 'kingDown', 군량고 탈취는 'supplyTaken', 상한 판정은 'timeLimit' */
  outcome?: 'kingDown' | 'wipeOut' | 'supplyTaken' | 'surrender' | 'timeLimit' | 'draw' | 'objective';
  log: BattleEvent[];
}

/** 예약된 효과. 절대시간이 `at`을 지날 때 정산된다. */
export interface PendingEffect {
  at: Time;
  /** 곽가 「유언계책」 — 표식이 붙은 적 하나가 죽는다 (2026-10-26, 옛 「군주 제외 무작위 1명」) */
  kind: 'markedDies';
  /** 발동시킨 쪽 — 상대 전선에서는 이 쪽의 예약을 뗀다(대상이 실려 있다) */
  side: Side;
  source: UnitId;
  target: UnitId;
}

/**
 * 한 턴은 「이동(또는 제자리)」 + 「공격 / 책략 / 명상 중 하나」로 끝난다 (GDD §3.4).
 * 고유기술은 행동과 별개라 별도로 센다.
 */
export interface TurnProgress {
  moved: boolean;
  acted: boolean;
  usedUniqueSkill: boolean;
  /**
   * 이 차례에 일기토 · 설전을 걸었다 (GDD §3.11 R3) — 고유기술 · 일기토 · 설전은 **차례 맨 앞의 같은 칸**이라
   * 셋 중 하나만이다. 대결 뒤에도 차례는 이어지지만(R17) 고유기술은 못 쓴다.
   */
  challenged?: true;
  /**
   * 이동을 되돌리면 돌아갈 칸 (2026-12-16 기획자 — 이동 확정을 묻지 않는 대신). **이동이 자리 말고 아무것도 안 바꿨고 그 뒤로 아무것도
   * 안 했을 때만** 있다 — 철조망을 밟았거나 · 한 번뿐인 자유이동을 썼거나 · 군량고에 들어갔으면 되돌릴 수 없다.
   */
  undo?: Vec2;
}

/** 일기토(가위바위보 · 무력) · 설전(1 ~ 3 숫자 · 지력) */
export type DuelKind = 'duel' | 'debate';
/** 일기토는 손 모양, 설전은 숫자 */
export type DuelPick = 'rock' | 'paper' | 'scissors' | 1 | 2 | 3;

/** 한 합의 결과 — 공격권 쪽이 이겼다(`hit`) · 다른 쪽이 이겨 공격권만 넘어갔다(`turnover`) · 일기토의 비김(`tie`) */
export type DuelRoundResult = 'hit' | 'turnover' | 'tie';

export interface DuelRound {
  round: number;
  picks: Record<Side, DuelPick>;
  /** 이 합을 시작할 때의 공격권 */
  holder: UnitId;
  result: DuelRoundResult;
  damage: number;
  /** AI 대리가 낸 진영 */
  auto: Side[];
}

/**
 * 진행 중인 일기토 · 설전 하나 (GDD §3.11, 설계서 §3-2).
 *
 * `picks`는 **공개 전 숨긴 정보**다 — 전선(`toWire(state, side)`)이 상대 진영의 것을 지운다.
 * 진영으로 적는 것은 대결의 두 장수가 언제나 서로 다른 진영이라서다(조종당한 장수에게는 못 건다 — R21).
 */
/**
 * 조종 방식 — 「이동만」(연환계 · 유인) · 「이동 + 공격」(초선 · 삼고초려) · **「책략까지」**(순욱 「구호탄랑」, 2026-11-09 기획자).
 * 「책략까지」는 이동 · 공격에 더해 그 장수의 명상 · 책략 · 아이템을 쓴다. 효과는 **조종하는 쪽의 눈**으로 판정하고
 * (아군 = 조종하는 쪽), MP · 아이템은 **그 장수의 것**이다. **고유기술 · 일기토 · 설전은 막는다** — 한때 열었더니 대결의 두 장수를
 * 한 사람이 다 두거나(조종당한 둘끼리 · 조종당한 적이 내 장수에게), 차동풍 · 영웅론 같은 기술이 남의 손에서 터져 판이 지나치게 꼬였다.
 */
export type ControlMode = 'moveOnly' | 'moveAndAttack' | 'withTactics';

export interface DuelState {
  kind: DuelKind;
  challenger: UnitId;
  defender: UnitId;
  /** 응답 기다림(`offer`) · 합 진행(`round`) */
  step: 'offer' | 'round';
  /** 1 ~ `FORMULA.duelRounds` */
  round: number;
  /** 공격권 — 처음은 받는 쪽(R7) */
  holder: UnitId;
  picks: Partial<Record<Side, DuelPick>>;
  /** AI 대리 중인 진영 (R18 · R19) — 그 진영이 패를 내면 풀린다 */
  auto: Partial<Record<Side, true>>;
  /** 끝난 합들 */
  history: DuelRound[];
}

export interface UnitState {
  readonly id: UnitId;
  readonly side: Side;
  readonly officer: OfficerId;
  readonly piece: PieceType;
  readonly level: number; // 1~9

  hp: number;
  maxHp: number;
  mp: number;
  maxMp: number;
  at: number;

  /**
   * **시전 중인 고유기술** (2026-09-07). 있으면 이 유닛은 지금 기술을 「거는 중」이다.
   *
   * 시전하면 그 자리에서 턴이 끝나고 WT가 `UniqueSkillData.castDelay`로 고정되며,
   * **WT가 0에 닿아 제어권이 돌아오는 바로 그 순간** 효과가 발동한다
   * (`grantControl()`). 지속시간도 그때부터 센다.
   *
   * ★ **절대시각 예약(`PendingEffect`)이 아닌 이유** — 그러면 WT를 미는 기술이
   * 시전을 못 밀어낸다. 「십면매복(+90)·장판하뢰(+150)로 시전 중인 적을 늦춘다」가
   * 이 규칙이 여는 카운터의 핵심이라, 발동은 **제어권에 묶여 있어야** 한다.
   * 시전 중 관우의 WT 30에 +150이 붙으면 180이 되고, 발동도 그만큼 늦어진다.
   *
   * 시전자가 죽으면 **무산된다** — `damageUnit()`이 지운다. SP·사용횟수는
   * 시전 시점에 이미 나갔고 돌려주지 않는다.
   */
  casting?: SkillId;

  /** 0이 되면 제어권 획득 */
  wt: number;
  /**
   * 행동 후 재설정되는 기준값 = 190 − 통솔력 (GDD §3.3, 확정).
   * 판 안에서 바뀌는 자리는 하나 — 대결에 져서 다치면 통솔 −10만큼 다시 잰다(`woundByDuel()`, 다음 차례부터).
   */
  wtBase: number;
  /**
   * **WT 동점일 때의 순번** — 작을수록 먼저 (2026-09-27 기획자 확정, pptx 90쪽).
   *
   * 판을 만들 때(`createBattle`) 시드 난수로 **한 번** 뽑아 판 끝까지 쓴다. 전투
   * 도중에 생기는 동점도 이 순번을 따른다. 예전에는 WT가 동시에 0이 되는 **그
   * 순간** 뽑아서, 배치 화면이 순서를 미리 적을 수 없었고(`turnForecast()`도
   * 동점에서 틀렸다) 주사위 연출을 보여 줄 때가 없었다. 연출은 이미 뽑힌 값을
   * **보여 줄 뿐**이라 화면이 `rngCursor`를 건드리지 않는다.
   */
  readonly turnRank: number;
  /**
   * N턴 동안 유지되는 WT 보정. 턴을 마치고 WT를 되돌릴 때 delta가 더해지고 turnsLeft가 준다.
   * 서황 「병귀신속」(3턴 −50) · B급 「신속」(1턴 −30)
   */
  wtModifiers?: { delta: number; turnsLeft: number }[];
  /** 들고 온 것의 id (`RosterEntry.held`가 그대로 온다). 판 안에서 안 바뀐다 */
  held?: string;
  /**
   * 들고 온 **액티브 아이템을 이미 썼다** — 한 판에 한 번뿐이다 (GDD §6.5).
   *
   * `held`를 지워서 표시하지 않는다 — 지우면 화면이 「무엇을 들고 나왔는지」를
   * 말할 수 없고, 패시브였다면 효과까지 함께 사라지는 자리가 된다.
   */
  itemUsed?: boolean;
  /**
   * 병기가 준 **추가 HP**. 회복되지 않고 데미지를 **먼저** 받아낸다 —
   * 화면에서는 회색으로 그린다. 없으면 키째로 없다.
   */
  barrier?: number;
  /** 적로의 「한 번 버틴다」를 이미 썼다 */
  survivedOnce?: boolean;

  pos: Vec2;
  /** 레벨업으로 습득한 책략 */
  readonly tactics: readonly TacticId[];

  statuses: ActiveStatus[];
  /** 남은 고유기술 사용 횟수. 기본 1, 「차동풍」으로 증가 */
  uniqueSkillUses: number;
  /**
   * 「차동풍」이 되살린 고유기술 — 다음 시전이 **SP 0**이다 (2026-11-25 기획자). 비용은 `uniqueSkillCost()`가 읽고,
   * 시전하면 `apply()`가 지운다. 횟수(`uniqueSkillUses`)와 따로 두는 것은 「되살아났다」와 「공짜다」가 다른 사실이라서다.
   */
  freeUniqueSkill?: true;
  alive: boolean;
  /**
   * **판에 안고 들어온** 부상의 원인 묶음(`RosterEntry.injured`). 판 안에서 대결에 져 생긴 것은 `duelWound`에 따로 —
   * 깎는 양은 둘을 합쳐 `woundPenalty()`가 낸다(`officerStats()`).
   */
  injured?: Wounds;
  /**
   * 일기토 · 설전의 게이지 — 전의(일기토) · 정신력(설전). 판을 만들 때 상한(`gaugeMaxOf()` = 100 + 판 시작의 무력 · 지력)으로 차 있고,
   * 대결이 끝난 뒤의 값이 **이어진다**(R9). time 10마다 상한의 5%씩 찬다(R24). 판 밖으로 안 나간다.
   * 대결 전에 만든 상태에는 없다 — 읽는 자리는 `gaugeOf()` 하나다.
   */
  morale?: number;
  mental?: number;
  /**
   * **이 판에서** 대결에 져서 다쳤다(R11) — 일기토면 무력 −20, 설전이면 지력 −20(2026-12-14 기획자 표, `wounds.ts`).
   * 같은 종류에서 또 져도 겹치지 않는다. 판이 끝나면 계정의 부상 원인에 더해진다(`countInjuries()`).
   */
  duelWound?: { duel?: true; debate?: true };
  /**
   * **남은 HP보다 큰 피해로** 퇴각했다(2026-12-14 기획자) — 판이 끝나면 계정에 Overkill 부상이 남는다.
   * 딱 0이 되면(즉사 기술 포함) 안 선다. 붙이는 자리는 `damageUnit()` 하나다.
   */
  overkilled?: true;
  /** 철조망에 걸렸다 — 판에 한 번만 걸린다 (`BattleState.wireRow`) */
  wired?: true;
  /** 게이지가 0이 되어 **그 종류의 대결에서 빠졌다**(R11 · R21) — 그 게이지가 다시 꽉 차는 순간 지운다 */
  duelBenched?: { duel?: true; debate?: true };
  /**
   * **켜진** 컬렉션 효과 — 판을 만들 때 조건을 통과한 것만 (`RosterEntry.bonuses` 참조).
   * 화면이 배지를 그리는 근거이고 상대에게도 그대로 간다. 판 안에서 안 바뀐다.
   */
  readonly bonuses?: readonly RosterBonus[];

  /**
   * 조종당하는 중. 이 동안 지시를 내리는 쪽은 `by`의 진영이다.
   *
   * - 「유인」(이동만) · 「초선」(이동+공격) — 턴을 한 번 쓰면 풀린다
   * - 유비 「삼고초려」 — `uses: null`로 **게임이 끝날 때까지 영구**
   *
   * 진영(`side`)은 바뀌지 않는다. 소속은 그대로인 채 지휘권만 넘어간 상태다 —
   * 그래서 승패 판정에서는 여전히 원래 편의 유닛으로 센다.
   */
  control?: { by: UnitId; mode: ControlMode; uses: number | null; /** 이 시각에 풀린다 — 있으면 `uses`는 안 센다(연애편지) */ until?: Time; origin?: StatusOrigin };
}

/**
 * **고유기술이 건 것인가** (2026-10-08, 판 위 링을 다섯 갈래로 접으며).
 *
 * 화면은 링 색을 「좋은가 나쁜가(`STATUS_META.kind`) × 고유기술인가 책략인가」로 고른다. 그런데 같은 상태가
 * 양쪽에서 온다 — 크리티컬 100% · 받는 피해 절반 · 지속 피해 · 조종(유인 · 초선 ↔ 구호탄랑 · 연환계).
 * 그래서 거는 순간 출처를 남긴다. 책략 · 아이템발은 **비워 둔다** — 전선에 싣는 스냅샷을 늘리지 않으려고.
 * 판정은 이 값을 읽지 않는다(보여 주기 전용).
 */
export type StatusOrigin = 'skill';

export interface ActiveStatus {
  status: StatusId;
  /** 만료 절대시간. undefined = 해제 전까지 지속 (탈진·질병은 영구) */
  expiresAt?: Time;
  magnitude?: number;
  /** 최대 HP 비율 피해. magnitude 대신 쓴다 (육손 「화소연영」 10%) */
  magnitudePct?: number;
  /** DoT 정산 주기. 질병 100 / 탈진 200 (GDD §3.7) */
  period?: Time;
  /**
   * 「결계」로 해제되는가. 미지정=true.
   * 책략발(탈진·질병)은 해제되지만, S급발(식소사번·화소연영)은 `false`라 해제되지 않는다.
   */
  cleansable?: boolean;
  /** 「증폭」처럼 1회 소모형인 경우 */
  charges?: number;
  /** 부여자 (고육지책의 대상 지정 등) */
  sourceUnit?: UnitId;
  /** 고유기술이 걸었으면 `'skill'` — 화면의 링 색만 읽는다 (`StatusOrigin`) */
  origin?: StatusOrigin;
  /** DoT 마지막 정산 시각 */
  lastTickedAt?: Time;
}

// ═══════════════════════════════════════════════════════════════
// 5. 입력(Intent) — 클라이언트가 보내는 것
// ═══════════════════════════════════════════════════════════════

/**
 * 클라이언트는 "의도"만 보낸다. 판정 결과는 절대 보내지 않는다.
 * 서버가 검증 → 적용 → 결과 BattleEvent[]를 브로드캐스트한다.
 */
export type Intent =
  | { t: 'deploy'; placements: { unit: UnitId; pos: Vec2 }[] }
  | { t: 'ready' }
  | { t: 'move'; to: Vec2 }
  /** 방금 한 이동을 되돌린다 — 이동 전의 차례로 돌아가 다시 움직일 수 있다 (`TurnProgress.undo`) */
  | { t: 'undoMove' }
  | { t: 'attack'; targets: UnitId[] }
  | { t: 'castTactic'; tactic: TacticId; target?: Vec2 | UnitId }
  | { t: 'meditate' }
  | { t: 'castUniqueSkill'; target?: Vec2 | UnitId }
  /**
   * **들고 온 액티브 아이템을 쓴다** (2026-09-23, GDD §6.5).
   *
   * 행동 칸을 쓴다 — 책략·공격·명상과 **같은 자리**이고 쓰면 그 턴이 끝난다.
   * 무엇이 도는지는 `marketItemById.get(unit.held).effects`(Effect DSL)가 정하고,
   * 조준 규약도 책략과 **같은 `resolveTacticTarget()`**을 지난다. 「8방향 내
   * 아군/적 1명」이 `{kind:'allyOne'|'enemyOne', withinRadius:1}`이라 빌릴 것이
   * 이미 다 있다 — 아이템 전용 조준을 새로 만들면 판정이 두 벌이 된다.
   *
   * **어느 아이템인지는 안 싣는다.** 장수 하나는 하나만 들고(`RosterEntry.held`),
   * 그것은 판이 시작될 때 정해져 안 바뀐다 — 실으면 「내가 무엇을 들었는가」를
   * 클라이언트가 자칭하는 자리가 하나 늘어난다.
   */
  | { t: 'useItem'; target?: Vec2 | UnitId }
  /** 이동만 하고(또는 아무것도 하지 않고) 턴을 넘긴다 */
  | { t: 'endTurn' }
  /** 상대 제어 20초 초과 시 노출되는 [차례 넘기기]. 20초 경과 판정은 서버가 한다 */
  | { t: 'forceSkipTurn' }
  | { t: 'surrender' }
  /** 일기토 · 설전 신청 (GDD §3.11) — 제어 중인 장수가, 이동 · 행동 전에, 상하좌우로 붙은 적에게 */
  | { t: 'challenge'; kind: DuelKind; target: UnitId }
  /** 받는 쪽의 답 — **상대 차례에 상대가 내는 의도** */
  | { t: 'answerChallenge'; accept: boolean }
  /** 패 — 양쪽이 카운트 중에 몇 번이든 바꿔 낸다. 내면 AI 대리가 풀린다(R19) */
  | { t: 'duelPick'; pick: DuelPick }
  /** 도망 — 합 진행 중 언제든, 비용 없음. 상대의 승리다(R10) */
  | { t: 'duelFlee' }
  /**
   * ★ **판정 주체만 넣는다** — 카운트 0. 아직 패를 안 낸 진영의 패는 `fill`로 채워 들어오고 그 진영은 AI 대리로 적힌다(R19).
   * AI 대전은 서버가 패를 정해 이 의도를 기록에 직접 적고(R16), 온라인은 방이 제 난수로 채운다(판의 시드가 아니다). 엔진은 누가 넣었는지 모른다 —
   * 클라이언트가 보낸 것을 걸러 내는 것은 판정 주체의 일이다(`forceSkipTurn`의 20초와 같은 결).
   */
  | { t: 'duelReveal'; fill?: Partial<Record<Side, DuelPick>> }
  /** ★ **판정 주체만 넣는다** — 응답 10초가 지났다. 수락하고 받는 쪽은 AI 대리로 시작한다(R18) */
  | { t: 'duelAnswerTimeout' };

export type BattleEvent =
  | { e: 'phaseChanged'; phase: BattlePhase }
  | { e: 'timeAdvanced'; to: Time }
  | { e: 'controlGranted'; unit: UnitId }
  | { e: 'turnEnded'; unit: UnitId }
  | { e: 'deployed'; side: Side; placements: { unit: UnitId; pos: Vec2 }[] }
  | { e: 'ready'; side: Side }
  /**
   * 상대가 제어 20초를 넘겨 `[차례 넘기기]`가 눌렸다. `count`는 **누적 횟수**이고
   * 화면이 「(2/3)」를 이 값에서 읽는다 — 세는 곳이 둘이면 언젠가 어긋난다.
   */
  | { e: 'turnSkipped'; by: Side; count: number }
  /** `pushed` — 개산대부에 밀려났다(제 걸음이 아니다) · `undo` — 이동을 되돌렸다 */
  | { e: 'moved'; unit: UnitId; from: Vec2; to: Vec2; pushed?: true; undo?: true }
  /**
   * 병기의 베리어가 데미지를 받아냈다. `to`가 남은 베리어다 —
   * 화면이 회색 막대를 이 값으로 그린다. **`hpChanged`와 따로 온다**:
   * 베리어가 다 받아내면 HP는 안 줄고 이 이벤트만 온다.
   */
  | { e: 'barrierChanged'; unit: UnitId; delta: number; to: number; reason: string }
  | { e: 'attacked'; unit: UnitId; target: UnitId; damage: number; critical: boolean }
  | { e: 'tacticCast'; unit: UnitId; tactic: TacticId; resisted: boolean; target?: UnitId }
  | { e: 'uniqueSkillCast'; unit: UnitId; skill: SkillId; target?: UnitId }
  /**
   * 시전 지연이 걸린 고유기술이 **실제로 발동했다**. `uniqueSkillCast`로부터
   * `castDelay`만큼 뒤에 오고, 효과 이벤트들이 이 뒤에 이어진다.
   * 화면은 이 순간에 시전 자세를 풀고 오라를 걷는다.
   */
  | { e: 'uniqueSkillResolved'; unit: UnitId; skill: SkillId }
  /**
   * 시전 중인 고유기술이 무산됐다 (SP·사용횟수 환불 없음).
   * `cause`가 없으면 시전자가 쓰러진 것이고, `'sealed'`면 조조 「영웅론」에 봉인된 것이다 —
   * 화면이 「쓰러져」와 「봉인되어」를 가려 적는다.
   */
  | { e: 'uniqueSkillFizzled'; unit: UnitId; skill: SkillId; cause?: 'sealed' }
  /** 차동풍 — 이미 쓴 고유기술이 다시 활성화됐다 */
  | { e: 'uniqueSkillRestored'; unit: UnitId }
  /**
   * 들고 온 액티브 아이템을 썼다 (GDD §6.5). 효과 이벤트들이 이 뒤에 이어진다.
   *
   * `item`은 **무엇을 썼는지**다 — 화면이 이름을 적고 대화창이 한 줄을 남긴다.
   * 계정 정산은 이 이벤트를 세지 않는다: **참전만으로 소모된다**(2026-09-23
   * 기획자 확정)라 「썼는가」가 환불을 가르지 않는다.
   */
  | { e: 'itemUsed'; unit: UnitId; item: string; target?: UnitId }
  | { e: 'statusApplied'; unit: UnitId; status: StatusId; expiresAt?: Time }
  | { e: 'statusExpired'; unit: UnitId; status: StatusId }
  /** 조종 시작/해제. `by === null`이면 해제, `permanent`면 「삼고초려」로 영구 */
  | { e: 'controlChanged'; unit: UnitId; by: UnitId | null; mode?: ControlMode; permanent?: boolean }
  | { e: 'hpChanged'; unit: UnitId; delta: number; reason: string }
  | { e: 'mpChanged'; unit: UnitId; delta: number; reason: string }
  | { e: 'wtChanged'; unit: UnitId; to: Time; reason: string }
  | { e: 'unitDied'; unit: UnitId }
  | { e: 'spChanged'; side: Side; to: number }
  | { e: 'terrainChanged'; pos: Vec2; terrain: TerrainId | null }
  // ── 일기토 · 설전 (GDD §3.11) ──
  | { e: 'challengeOffered'; kind: DuelKind; by: UnitId; to: UnitId }
  | { e: 'challengeAnswered'; accept: boolean; timeout?: true }
  /** 한 진영이 패를 냈다(바꿨다) — **무엇인지는 싣지 않는다**(숨긴 정보) */
  | { e: 'duelPicked'; side: Side }
  | { e: 'duelRound'; round: number; picks: Record<Side, DuelPick>; holder: UnitId; result: DuelRoundResult; damage: number; auto: Side[] }
  /** 전의(`morale`) · 정신력(`mental`)이 바뀌었다 — 대결의 피해와 회복(R24) */
  | { e: 'gaugeChanged'; unit: UnitId; gauge: 'morale' | 'mental'; to: number }
  | { e: 'duelFled'; unit: UnitId; round: number }
  /** 대결이 끝났다. `cap`은 10합 결판 없음 — `winner`가 없다 */
  | { e: 'duelEnded'; kind: DuelKind; reason: 'refused' | 'fled' | 'zero' | 'cap'; winner?: Side }
  /** 게이지 0 — 그 종류에서 빠지고(R11) 다쳤다. `hurt`가 거짓이면 안 다치는 장수(헌제 · 청낭서)다 */
  | { e: 'duelWounded'; unit: UnitId; kind: DuelKind; hurt: boolean }
  | { e: 'battleEnded'; winner: Side | null; outcome: NonNullable<BattleState['outcome']> };

// ═══════════════════════════════════════════════════════════════
// 6. 순수 함수 시그니처 — 룰 엔진 공개 API
// ═══════════════════════════════════════════════════════════════

export interface RulesEngine {
  /** 시드와 편성으로 초기 상태 생성. 초기 순서 = 통솔력 내림차순 */
  createBattle(config: BattleConfig): BattleState;

  /** 유효성 검사만. 부작용 없음. UI 활성화 판정에 쓴다. */
  validate(state: BattleState, side: Side, intent: Intent): ValidationResult;

  /**
   * 의도를 적용해 새 상태와 이벤트를 반환한다.
   * 동일 (state, intent) → 동일 결과여야 한다. rngCursor가 이를 보장한다.
   */
  apply(state: BattleState, side: Side, intent: Intent): { state: BattleState; events: BattleEvent[] };

  /** 절대시간을 다음 이벤트까지 진행 (SP 충전, DoT, 지속시간 만료 정산 포함) */
  advanceTime(state: BattleState): { state: BattleState; events: BattleEvent[] };

  /** UI 하이라이트용 — 이동 가능 칸 */
  legalMoves(state: BattleState, unit: UnitId): Vec2[];
  /** UI 하이라이트용 — 현재 위치 기준 공격 가능 대상 */
  legalTargets(state: BattleState, unit: UnitId): UnitId[];
  /** GDD §3.2 "한 턴 위협 범위" — 이동 후 공격까지의 합집합 */
  threatRange(state: BattleState, unit: UnitId): Vec2[];
}

export interface BattleConfig {
  matchId: string;
  seed: number;
  /** @deprecated 엔진은 안 읽는다 — 진영마다 명단 길이(3 ~ 5)가 인원이다. 주면 `BattleState.mode`로 그대로 실린다 */
  mode?: BattleMode;
  rosters: Record<Side, RosterEntry[]>;
  /**
   * 도적떼 방어전이면 `'raid'` — 파수꾼(P1) 1~5명 · 도적(P2) 1~5명, 인원이 **달라도 된다.**
   * 없으면 대전이고 양쪽이 각각 3 ~ 5명이다(달라도 된다).
   */
  scenario?: BattleScenario;
  /** `scenario: 'tutorial'`이면 **반드시** 있다 — 판 크기 · 자리 · 시작 값 */
  setup?: ScenarioSetup;
  /** AI 방침 — 공성전(`siege`)의 수비군(북군)만. 없으면 기본 AI다 */
  policy?: Partial<Record<Side, DefensePolicy>>;
  /** 게임용 AI 성향 (2026-12-18) — 있으면 방침 · 기본 AI 대신 `gameTurn()`이 둔다 */
  ai?: Partial<Record<Side, GameAiStyle>>;
  /** 도적떼 판에 철조망을 친다 (2026-12-14) — `scenario: 'raid'`일 때만 읽는다. 줄은 `RAID_WIRE_ROW` */
  wire?: boolean;
}

export interface RosterEntry {
  officer: OfficerId;
  piece: PieceType;
  level: number;
  /** 레벨업마다 고른 능력 향상 이력 */
  statPicks: readonly ('hp' | 'mp' | 'at')[];
  /** 레벨업마다 고른 책략 */
  tactics: readonly TacticId[];
  /**
   * **부상 상태로 출전했는가** (GDD §5.7, 2026-09-04).
   *
   * 능력치를 **미리 깎아 넘기지 않는다** — 깎아서 주면 전투 화면이 「왜 약한지」를
   * 말할 수 없다. 엔진이 이 플래그를 보고 무·지·통에서 각각 `injuryPenalty`를
   * 빼고(하한 1), 유닛에도 그대로 실어 화면이 표시할 수 있게 한다.
   *
   * **판이 시작될 때 정해지고 판 안에서는 안 바뀐다.** 2026-12-14부터 부상은 원인 묶음이고
   * 깎는 양은 `wounds.ts`의 표가 정한다(Overkill 무 · 지 · 통 −10, 일기토 무 −20, 설전 지 −20 — 능력마다 큰 값).
   */
  injured?: Wounds;
  /**
   * **들고 온 것** — 대장간 병기 하나 또는 시장 아이템 하나의 id (2026-09-23, GDD §6.5).
   *
   * 장수 하나는 **병기 또는 아이템 하나**만 들므로 **칸도 하나다.** 어느 표의
   * 것인지는 `held.ts`의 `heldEffectOf()`가 가른다 — 두 군데서 가르면 한쪽이
   * 새 품목을 모르게 된다.
   *
   * `injured`와 같은 결로 **판이 시작될 때 정해지고 판 안에서는 안 바뀐다** —
   * 소모는 계정 쪽 일이고, 엔진은 그 시계를 모른다.
   */
  held?: string;
  /**
   * **완성한 컬렉션의 전투 효과** (2026-10-14, `Design/컬렉션_기획.md` §3).
   *
   * 계정이 이 장수에게 해당하는 효과를 **평평하게** 실어 보낸다 — 붙이는 자리는 `meta`의
   * `toRosterEntries()` 하나다. 엔진은 컬렉션을 모르고, `source`는 화면 배지가 쓸 라벨로만 지나간다.
   * 조건(`with` · `min` · `vs`)은 `createBattle`이 **판을 만들 때 한 번** 판정하고 판 내내 간다.
   * 켜진 것만 `UnitState.bonuses`에 남는다.
   */
  bonuses?: readonly RosterBonus[];
}

/** 능력치 보너스가 오르는 칸 — 무 · 지 · 통은 `officerStats()`, HP · MP · AT는 유닛을 만들 때 더한다 */
export type BonusStat = 'might' | 'intellect' | 'leadership' | 'hp' | 'mp' | 'at';

/**
 * 판 시작 때 판정하는 조건. 둘 다 없으면 언제나 켜진다.
 *  - `with` — 제 진영에 **전원**(`min`이 있으면 그중 `min`명 이상)이 참전했다
 *  - `vs` — 상대 진영에 **전원**이 있다
 */
export interface BonusCondition {
  with?: readonly OfficerId[];
  min?: number;
  vs?: readonly OfficerId[];
}

export type RosterBonus = { source: string } & BonusCondition & (
  | { kind: 'stat'; stat: BonusStat; value: number }
  /** 이 장수의 고유기술 SP 비용을 `delta`만큼 — 비용을 읽는 자리는 `uniqueSkillCost()` 하나다 */
  | { kind: 'skillSp'; skill: string; delta: number }
  /** 진영 SP를 `value`로 시작 — 여럿 켜져도 **가장 큰 값 하나**만 (더하지 않는다) */
  | { kind: 'teamSp'; value: number }
);

export type ValidationResult = { ok: true } | { ok: false; reason: string };

// ═══════════════════════════════════════════════════════════════
// 7. 계산식 (GDD §3.5) — 단일 정의 지점
// ═══════════════════════════════════════════════════════════════

export const FORMULA = {
  /** 크리티컬 확률 % — clamp(0,100). 0이면 절대 미발동, 100이면 반드시 발동 (2026-08-31, 30→20 하향) */
  criticalRate: (attackerMight: number, defenderMight: number): number =>
    Math.max(0, Math.min(100, 20 + attackerMight - defenderMight)),

  /** 환술 성공률 % — 실패해도 MP는 소모된다 (GDD §3.7) */
  illusionRate: (casterInt: number, targetInt: number): number =>
    Math.max(0, Math.min(100, 20 + casterInt - targetInt)),

  /**
   * 지원책 발동 확률 % — clamp(0,100) (2026-08-31 확정, 이전엔 100% 확정 발동이었다).
   *
   * 환술·크리티컬처럼 「공격측 − 수비측」이 아니라 **시전자 지력 + 대상 지력의 합**이다 —
   * 지원은 대상과의 대결이 아니라 둘의 손발이 맞는 정도이기 때문이다. 자기 자신에게 쓰면
   * `targetInt === casterInt`가 되어 자연히 `2 × 본인 지력`이 나온다 — 자가시전 전용
   * 분기가 필요 없다. 아군 대상이 없는 지형형 지원책(화계 등)도 시전자 지력을 자기
   * 자신의 것으로 두 번 넣어 같은 값으로 떨어진다(호출부 규약, `effects.ts` 참고).
   */
  supportRate: (casterInt: number, targetInt: number): number =>
    Math.max(0, Math.min(100, casterInt + targetInt)),

  /**
   * 지형 책략(화계·진화) 발동 확률 % — clamp(0,100) (2026-09-03 확정).
   *
   * 지원책이면서 **겨눌 상대가 없다** — 칸에 거는 책략이라 아군도 적군도 아니다.
   * 그전에는 `supportRate`에 시전자 지력을 두 번 넣어 `지력 × 2`가 됐는데, 그러면
   * 지력 50이면 이미 100%라 사실상 무조건 발동이었다. 그래서 대결도 합도 아닌
   * **혼자 재는 눈금**을 따로 둔다 — 셋 중 가장 박하고(지력 100이 80%), 바닥값이
   * 0%인 유일한 공식이다(환술은 동급 상대에게 20%가 바닥이다).
   *
   * 어떤 책략이 이 갈래를 타는지는 데이터가 정한다 — `effects.ts`의
   * `isTerrainTactic()`이 「효과가 전부 칸(`kind: 'tile'`)을 겨누는가」로 본다.
   * 지형 책략이 늘어도 표를 새로 안 적는다.
   */
  terrainRate: (casterInt: number): number =>
    Math.max(0, Math.min(100, casterInt - 10)),

  /**
   * 최종 데미지 — 감쇠는 곱연산 중첩, 결과는 내림.
   * `halveIncoming`은 받는 쪽 반감의 **겹 수**다(2026-11-28 — 손자병법서는 다른 반감과 겹쳐 1/4). `true`는 한 겹.
   */
  damage: (at: number, critical: boolean, halveIncoming: boolean | number, fearOnAttacker: boolean): number =>
    Math.floor(at * (critical ? 2 : 1) * 0.5 ** Number(halveIncoming) * (fearOnAttacker ? 0.5 : 1)),

  /** WT 기준값 (GDD §3.3, 확정). 통솔 100 → 90, 통솔 1 → 189 */
  wtBase: (leadership: number): number => 190 - leadership,

  criticalMultiplier: 2,

  /**
   * 무승부 상한 (GDD §3.9, 2026-07-31 확정).
   *
   * 절대시간 기준이라 **제어 중에는 흐르지 않는다** — 생각을 오래 하는 쪽이 손해 보지 않는다.
   * 기준 AI 5000판 실측에서 결착 최대가 time 2645(26일)였고, 상한 도달은 0.06%였다.
   * 2026-10-19에 AI가 목표(군량고 · King)를 따라 걷게 된 뒤로는 Lv1 결착 최대 3v3 4605 · 5v5 5243이고,
   * 5v5 Lv5에서 0.6%가 상한에 닿는다(느린 판). 그래도 6000으로 둔다(기획자) — GDD §3.9.
   */
  drawTimeLimit: 6000,

  /** time 100마다 SP +1 */
  spPerTime: 100,
  /**
   * 대전 · 공성전의 SP 상한 — 3v3 · 5v5 **같은 값** (2026-11-05 기획자). 예전에는 「인원 × 5」라 5v5가 25였고,
   * 그러면 SP MAX 버프(GDD §3.11 R15 — 2026-11-23에 걷었다)가 5v5 공격의 1%에만 붙었다(3v3은 10 ~ 15%).
   */
  battleSpCap: 15,
  /** 도적떼 · 튜토리얼의 SP 상한 = 제 진영 인원 × 이 값(바닥 `SP_CAP_FLOOR`) */
  spCapPerUnit: 5,

  /** 성지 · 성채 정산 주기 (GDD §3.8) — 0.9일마다 HP 1 */
  terrainPeriod: 90,
  /**
   * 불(화계 · 육손 「화소연영」) 정산 주기와 한 번의 피해 (2026-11-09 기획자 — 0.9일마다 1 → 1일마다 2).
   * 설명이 「1일마다」인데 성지와 같은 0.9일로 돌고 있었다. 육손 불은 터질 때 2 + 4.9일 동안 1일마다 2 —
   * Lv1 King(HP 10)이 다섯 번을 다 맞으면 쓰러진다.
   */
  firePeriod: 100,
  fireDamage: 2,
  /** 행동 완료 후 진행시키는 최소 시간 — 동일 시각 무한루프 방지 (GDD §3.3 step 4) */
  turnEndTimeStep: 1,
  /** 명상 1회 MP 회복량 (GDD §3.4) */
  meditateMp: 1,

  /** 등급 환산 점수 — 랭킹·리사이클 공용 */
  gradeScore: { S: 10, A: 8, B: 6, C: 4, D: 2, E: 0 } as Readonly<Record<Grade, number>>,

  /** 맵 고정 크기 (GDD §3.1) — 2026-11-30 기획자: 20행 → **15행**(진영 5행씩 사이 빈 줄 10 → 5. Pawn이 쓰이기까지 너무 오래 걸렸다) */
  board: { cols: 25, rows: 15, campDepth: 5, deployWidthPerUnit: 5 },

  // ── 일기토 · 설전 (GDD §3.11 「수치」, 2026-11-05 기획 확정) ──
  // 엑셀 「공식」 시트에 줄이 생기면 그리로 옮긴다 — 그때까지 정본은 GDD 표와 여기다
  /**
   * 전의 · 정신력의 바탕 (R9) — 상한(= 시작값)은 **이 값 + 판 시작의 무력(전의) · 지력(정신력)**이다(2026-11-06 기획자, 100 → 200 → 100 + 능력).
   * 능력이 100을 못 넘으니 상한은 101 이상 — **누구도 한 대에 0이 되지 않는다.** 읽는 자리는 `gaugeMaxOf()` 하나다.
   */
  duelGaugeBase: 100,
  /** 한 번 맞을 때 깎이는 게이지 = 공격권 쪽 무력(일기토) · 지력(설전) × 이 값 */
  duelDamagePerStat: 1,
  /** 한 대결의 합 상한 (R8) — `timing.ts`의 `DUEL_ROUNDS`와 같은 값 */
  duelRounds: 10,
  /** 게이지 회복 (R24) — `duelRegenPeriod`마다 **상한의 `duelRegen`%**(올림). 상한이 장수마다 달라도 0에서 꽉 차기까지 time 200(2일) 이내 */
  duelRegen: 5,
  duelRegenPeriod: 10,
  /**
   * 이긴 쪽의 효과 (R12 · R13, 2026-11-23 기획자) — 이긴 진영의 살아 있는 장수 전원에게 이만큼(time 100 = 1일).
   * 일기토는 `duelBoon`(크리 100% · 받는 피해 절반), 설전은 `debateBoon`(책략 MP 0 · 반드시 걸림). **결판 없음은 아무 일도 없다**(R14).
   * 예전의 SP ± · MP ± · SP MAX 버프(R15)는 이것으로 바뀌었다.
   */
  duelBoonTime: 100,
} as const;

/**
 * 기물 마스크의 단일 출처는 `@samchess/data`의 generated/pieces.json 이다
 * (tools/extract_data.py가 저작 + 위협 범위 검증까지 수행).
 * 계산 함수는 ./pieces.ts 참조.
 */
