/**
 * **옛 전장** — 역사 다시쓰기 (2026-12-27, `Design/중원_기획.md` §4-4).
 *
 * S급 튜토리얼의 판을 그대로 가져와 **역사의 반대편**(P2)에 내 장수 한 명을 더한다. 튜토리얼의 주인공은 P1에 남으므로
 * 승패 조건(`ScenarioSetup.goals` — 언제나 P1의 것)이 저절로 뒤집힌다: 주인공이 목표를 이루면 내가 지고, 못 이루면 내가 이긴다.
 *
 * - 내 장수 말고는 양쪽 다 기준 AI(`takeTurn`)가 둔다. 튜토리얼의 대본 · 장면 · 「자리를 지키는 적」은 쓰지 않는다.
 * - 내 장수의 기물은 그 편에 **비어 있는 기물**이다(`ruinsPiece`). 이미 선 장수는 고를 수 없다(`ruinsBarred`).
 * - 난이도는 판마다 `RUINS`가 맞춘다 — 재는 도구는 `tools/balance_ruins.ts`.
 *
 * 순수 함수다. 시계 · 난수를 들이지 않는다.
 */

import type { BattleConfig, OfficerId, PieceType, RosterEntry, ScenarioGoals, ScenarioSetup, UnitId, Vec2 } from '@samchess/rules';
import { S_STAGES } from './tutorialSBattles.ts';

/** 옛 전장에서 내 편은 언제나 역사의 반대편이다 */
export const RUINS_SIDE = 'P2' as const;

/** 판마다 맞춘 값 — 없는 칸은 튜토리얼 그대로 */
export interface RuinsTuning {
  /** 판이 여럿인 장수(서서)의 몇째 판인가 */
  readonly stage?: number;
  /** 튜토리얼과 다른 편성으로 다시 짠 판 — 편성 · 자리 · 시작 값을 통째로 바꿔 끼운다(지도와 고유기술 SP는 그대로) */
  readonly cast?: Pick<BattleConfig, 'rosters'> & Pick<ScenarioSetup, 'positions' | 'overrides'>;
  /** 편성 순서대로 바꿔 끼울 레벨 */
  readonly levels?: Readonly<Record<'P1' | 'P2', readonly number[]>>;
  /** 튜토리얼의 승패 조건에서 덜 것 — `noTime` 날짜 제한 · `none` 전부(대장이 쓰러지거나 전멸하면 끝) */
  readonly goals?: 'noTime' | 'none';
  /** 내 장수가 서는 자리 — 없으면 우리 편 첫 장수 곁 */
  readonly spot?: Vec2;
  /** 튜토리얼이 깎아 둔 시작 HP · WT · 횟수를 쓰지 않는다 */
  readonly fresh?: boolean;
}

const soldier = (officer: string, piece: PieceType, level: number, statPicks: RosterEntry['statPicks'], tactics: readonly string[] = []): RosterEntry =>
  ({ officer: officer as OfficerId, piece, level, statPicks: [...statPicks], tactics: tactics as RosterEntry['tactics'] });
/** 촉군 — 「회복」을 막 배운 Lv4. HP를 하나도 안 올려 최대 10이다 */
const shu = (officer: string, piece: PieceType, at: number): RosterEntry =>
  soldier(officer, piece, 4, Array.from({ length: 3 }, (_, i) => (i < at ? 'at' : 'mp')), ['hoe-bok']);

/**
 * 이릉 (2026-12-28 기획자) — 촉군 다섯은 HP 50%(5)로 서고, 육손이 첫 차례에 건 화소연영의 첫 불(2)에 **모두 3**이 된다.
 * 저마다 「회복」으로 버티지만, 그냥 두면 HP가 가득한 오군 다섯에게 사흘쯤에 무너진다. **싸우기만 해서는 거의 못 이기고,
 * 치료를 챙겨도 어렵게 이기는 판이다**(80판씩 — 회복을 배운 Lv9 24 · 약까지 들면 41 · 싸우기만 하면 3). 난이도는 치료하는 주인공으로 잰다.
 */
const YI_LING: NonNullable<RuinsTuning['cast']> = {
  rosters: {
    P1: [soldier('yuk-son', 'King', 1, []), soldier('son-hwan', 'Knight', 1, []), soldier('ju-tae', 'Rock', 1, []), soldier('seo-seong', 'Bishop', 1, []), soldier('han-dang', 'Queen', 1, [])],
    P2: [shu('yu-bi', 'King', 0), shu('sa-ma-ga', 'Queen', 2), shu('o-ban', 'Rock', 2), shu('jin-sik', 'Knight', 2), shu('wang-bo', 'Pawn', 2)],
  },
  positions: {
    P1: [{ x: 12, y: 10 }, { x: 15, y: 8 }, { x: 12, y: 8 }, { x: 9, y: 8 }, { x: 17, y: 8 }],
    P2: [{ x: 12, y: 5 }, { x: 11, y: 3 }, { x: 13, y: 3 }, { x: 9, y: 3 }, { x: 15, y: 3 }],
  },
  overrides: { P1: [{ wt: 0 }], P2: [{ hp: 5 }, { hp: 5 }, { hp: 5 }, { hp: 5 }, { hp: 5 }] },
};

/**
 * 여는 판과 맞춘 값 (2026-12-27 실측 — 기준은 그냥 두면 우리 편이 지고, Lv9 C급이 끼면 20번 가운데 5번 이상 이긴다.
 * 12-28에 하나를 더했다: **가만히 선 Lv1은 못 이긴다** — 낮은 장수일수록 점수가 높아 순위가 무너진다).
 * 엔진이나 기준 AI를 고치면 `tools/balance_ruins.ts`로 다시 잰다.
 */
export const RUINS: Readonly<Record<string, RuinsTuning>> = {
  'bang-deok': { levels: { P1: [6, 2, 1], P2: [1, 1, 1, 1] }, goals: 'none' },
  'bang-tong': { levels: { P1: [5, 9], P2: [5, 5, 5, 5] }, fresh: true },
  // 가후 · 하후돈 — 내 장수가 대장을 맡는 판. 튜토리얼의 목표(조조 · 조성 격파)를 두면 가만히 선 Lv1도 이기거나, 어떤 장수로도 못 이긴다 (12-28)
  'ga-hu': { levels: { P1: [7, 9], P2: [1, 2] }, goals: 'none', fresh: true },
  'gam-nyeong': { levels: { P1: [9, 3], P2: [1, 1, 1, 1] }, goals: 'noTime' },
  'gang-yu': { levels: { P1: [3], P2: [3, 3, 3, 3, 3] } },
  'gwak-ga': { levels: { P1: [1, 5, 3], P2: [1, 4, 1] }, goals: 'none' },
  'gwan-u': { levels: { P1: [3, 1], P2: [9, 1, 1] }, goals: 'none' },
  'ha-hu-don': { levels: { P1: [4, 3, 3], P2: [3, 3, 3] }, goals: 'none', fresh: true },
  'heo-jeo': { levels: { P1: [6, 3], P2: [2, 2, 2] } },
  'hwang-chung': { levels: { P1: [9, 7], P2: [3, 5, 5, 5] } },
  'jang-bi': { levels: { P1: [5, 5, 5], P2: [3, 1, 1, 1, 1] }, goals: 'none' },
  'jang-hap': { levels: { P1: [9, 1], P2: [1, 1, 1, 1, 1] }, fresh: true },
  'jang-ryo': { levels: { P1: [2, 1, 1], P2: [2, 2, 2, 2, 2] }, goals: 'noTime' },
  'je-gal-ryang': { levels: { P1: [4, 6, 4, 6, 4], P2: [6, 6, 6, 6, 6] }, goals: 'none' },
  'jo-jo': { levels: { P1: [9], P2: [4] }, fresh: true },
  'jo-un': { levels: { P1: [9], P2: [1, 5, 5, 5, 5] } },
  'ju-yu': { levels: { P1: [3, 7], P2: [3, 3, 3] } },
  'ma-cho': { levels: { P1: [7, 4], P2: [6, 3, 3] }, goals: 'none' },
  'no-suk': { levels: { P1: [4, 4, 4, 4], P2: [3, 1, 1] }, fresh: true },
  'sa-ma-ui': { levels: { P1: [7, 6, 6], P2: [2, 2, 2, 2] }, fresh: true },
  'seo-hwang': { levels: { P1: [4, 3], P2: [2, 2, 2, 2] }, goals: 'none' },
  'seo-seo': { stage: 1, levels: { P1: [4, 7, 4], P2: [8, 8] } },
  'son-gwon': { levels: { P1: [7, 7, 7], P2: [2, 2, 2, 2, 2] }, goals: 'none', fresh: true },
  'son-gyeon': { levels: { P1: [5, 4, 4, 4], P2: [5, 6] }, goals: 'noTime', fresh: true },
  'sun-uk': { levels: { P1: [5, 5], P2: [8, 8, 4, 4] } },
  'tae-sa-ja': { levels: { P1: [7, 1], P2: [3, 1, 1, 1] }, goals: 'none', fresh: true },
  'yeo-mong': { levels: { P1: [6, 5], P2: [1, 4, 4, 4, 4] }, goals: 'none' },
  'yeo-po': { levels: { P1: [8], P2: [2, 2, 2, 2] }, goals: 'none' },
  'yu-bi': { levels: { P1: [6], P2: [3] }, goals: 'none' },
  // 이릉은 편성부터 새로 짰다 (12-28 기획자) — 날짜 제한은 던다. 내 장수는 유비 곁에서 시작한다(멀면 닿기 전에 유비가 쓰러진다)
  'yuk-son': { cast: YI_LING, goals: 'noTime', spot: { x: 12, y: 4 } },
};

/** 연 판들 */
export const RUINS_IDS: readonly string[] = Object.keys(RUINS);

/**
 * 난이도 — 별 하나(쉽다)에서 다섯(어렵다)까지 (2026-12-31 기획자). `tools/rate_ruins.ts`가 잰 승률을 **손으로 옮겨 적은 것**이다:
 * S · A · B · C급 × Lv3 · 6 · 9의 평균이 60% 이상 하나 · 45% 둘 · 31% 셋 · 22% 넷 · 그 밑 다섯. 판이나 기준 AI를 고치면 다시 잰다.
 */
export const RUINS_STARS: Readonly<Record<string, 1 | 2 | 3 | 4 | 5>> = {
  'tae-sa-ja': 1, 'ju-yu': 1, 'gang-yu': 1, 'jang-bi': 1, 'hwang-chung': 1,
  'seo-hwang': 2, 'ga-hu': 2, 'bang-deok': 2, 'sun-uk': 2, 'ha-hu-don': 2, 'gam-nyeong': 2,
  'jang-hap': 3, 'jo-jo': 3, 'seo-seo': 3, 'je-gal-ryang': 3, 'jo-un': 3, 'gwan-u': 3, 'sa-ma-ui': 3, 'yeo-po': 3, 'gwak-ga': 3, 'bang-tong': 3, 'ma-cho': 3,
  'jang-ryo': 4, 'son-gwon': 4, 'yu-bi': 4, 'no-suk': 4, 'heo-jeo': 4, 'son-gyeon': 4,
  'yeo-mong': 5, 'yuk-son': 5,
};

const PIECES: readonly PieceType[] = ['King', 'Queen', 'Rock', 'Knight', 'Bishop', 'Pawn'];

const stageOf = (id: string, tune: RuinsTuning): BattleConfig => {
  const told = S_STAGES[id]!()[tune.stage ?? 0]!.config;
  if (!tune.cast) return told;
  const { rosters, ...setup } = tune.cast;
  return { ...told, rosters, setup: { ...told.setup!, ...setup } };
};

/** 레벨을 바꾸면 성장도 그 길이로 — 이미 고른 것은 앞에서부터 남기고, 모자라면 HP로 채운다 */
const atLevel = (e: RosterEntry, level: number | undefined): RosterEntry => level === undefined ? e : {
  ...e, level, tactics: level < e.level ? [] : e.tactics,
  statPicks: Array.from({ length: level - 1 }, (_, i) => e.statPicks[i] ?? 'hp'),
};

/** 내 장수가 맡을 기물 — 그 편에 비어 있는 것 가운데 차례가 앞선 것 */
export function ruinsPiece(id: string, tune: RuinsTuning = RUINS[id] ?? {}): PieceType {
  const used = new Set(stageOf(id, tune).rosters.P2.map((r) => r.piece));
  return PIECES.find((p) => !used.has(p))!;
}

/** 그 판에 이미 선 장수들 — 고를 수 없다 (양쪽 모두) */
export function ruinsBarred(id: string, tune: RuinsTuning = RUINS[id] ?? {}): ReadonlySet<OfficerId> {
  const { P1, P2 } = stageOf(id, tune).rosters;
  return new Set([...P1, ...P2].map((r) => r.officer));
}

const goalsOf = (g: ScenarioGoals | undefined, drop: RuinsTuning['goals']): ScenarioGoals | undefined =>
  !g || drop === 'none' ? undefined : drop === 'noTime' ? { ...g, lose: (g.lose ?? []).filter((x) => x.kind !== 'timeUp') } : g;

/**
 * 이긴 판의 점수 (12-28 기획자 확정) — 이긴 것 100 + 살아남은 우리 편 NPC 비율 × 40 + 빠를수록 최대 30(하루에 1) + 낮은 레벨 × 5 + 낮은 등급 × 10.
 * 진 판은 0이다. 비율로 보는 까닭은 판마다 우리 편 수가 1 ~ 5로 달라서다. 칸마다 갈라 두는 까닭은 결과 화면이 그대로 적어서다.
 */
export interface RuinsScoreParts { base: number; allies: number; speed: number; level: number; grade: number }
export const ruinsScoreParts = (r: { alive: number; allies: number; days: number; level: number; grade: string }): RuinsScoreParts => ({
  base: 100,
  allies: Math.round((r.alive / Math.max(1, r.allies)) * 40),
  speed: Math.max(0, 30 - Math.floor(r.days)),
  level: Math.max(0, 9 - r.level) * 5,
  grade: Math.max(0, 'SABCDE'.indexOf(r.grade)) * 10,
});
export const ruinsScore = ({ won, ...r }: { won: boolean; alive: number; allies: number; days: number; level: number; grade: string }): number =>
  (won ? Object.values(ruinsScoreParts(r)).reduce((n, x) => n + x, 0) : 0);

/** 판을 세운다 — `hero`가 없으면 「그냥 둔」 역사 그대로(난이도를 잴 때만) */
export function ruinsConfig(id: string, hero: RosterEntry | null, seed: number, tune: RuinsTuning = RUINS[id] ?? {}): BattleConfig {
  const base = stageOf(id, tune);
  const setup = base.setup!;
  const P1 = base.rosters.P1.map((e, i) => atLevel(e, tune.levels?.P1?.[i]));
  const P2 = base.rosters.P2.map((e, i) => atLevel(e, tune.levels?.P2?.[i]));
  const taken = new Set([...setup.positions.P1, ...setup.positions.P2, ...(setup.terrain ?? []).map((t) => t.pos)].map((p) => `${p.x},${p.y}`));
  const { overrides, goals: told, ...rest } = setup;
  const goals = goalsOf(told, tune.goals);
  return {
    ...base,
    matchId: `ruins-${id}`,
    seed,
    rosters: { P1, P2: hero ? [...P2, { ...hero, piece: ruinsPiece(id, tune) }] : P2 },
    setup: {
      ...rest,
      positions: { P1: setup.positions.P1, P2: hero ? [...setup.positions.P2, tune.spot ?? besideFirst(setup.positions, setup.board, taken)] : setup.positions.P2 },
      ...(overrides && !tune.fresh ? { overrides } : {}),
      ...(goals ? { goals } : {}),
      // 내 장수 하나만 사람이 둔다 — 같은 편 NPC는 AI다
      ...(hero ? { solo: `${RUINS_SIDE}-${ruinsPiece(id, tune)}` as UnitId } : {}),
    },
  };
}

/** 우리 편 첫 장수에 가장 가까운 빈 칸 — 같으면 적에게서 먼 쪽 */
function besideFirst(pos: { readonly P1: readonly Vec2[]; readonly P2: readonly Vec2[] }, board: Vec2, taken: ReadonlySet<string>): Vec2 {
  const me = pos.P2[0]!, foe = pos.P1[0]!;
  const far = (a: Vec2, b: Vec2): number => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  let best: Vec2 | null = null, score = Infinity;
  for (let y = 0; y < board.y; y++) for (let x = 0; x < board.x; x++) {
    if (taken.has(`${x},${y}`)) continue;
    const s = far({ x, y }, me) * 100 - far({ x, y }, foe);
    if (s < score) { score = s; best = { x, y }; }
  }
  return best!;
}
