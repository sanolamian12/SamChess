import type { PieceType, UnitId, Vec2 } from '@samchess/rules';
import type { GuidePhase, GuideTurn, TutorialStage } from '../tutorialBattles.ts';
import { U, config, entry, say, stage } from './common.ts';

// ── 순욱 — 서주 · 이호경식 (196) ─────────────────────────────────

/**
 * 서주에 유비와 여포, 두 호랑이가 함께 있다. 순욱이 「구호탄랑」(차례가 가장 가까운 적 둘을 한 번 내 장수처럼 — 2026-11-09부터
 * 이동 · 공격에 더해 그 장수의 명상 · 책략 · 아이템까지 — 고유기술 · 일기토 · 설전은 안 된다)으로
 * 두 호랑이를 **서로 물게** 한다. 유비 · 여포를 쓰러뜨리면 이긴다(`killCount` 2 — 장비 · 진궁은 두꺼워 그 전에 안 쓰러진다.
 * 목표는 「하나라도」라 「둘 다 격파」를 바로 적을 수 없어 수로 적었다). 적에게 King이 없다 — 하나 쓰러뜨렸다고 판이 끝나지 않게.
 *
 * 유비 · 여포는 첫 WT 10 · 15로 차례가 가장 가깝고(기술이 둘을 고른다), 서로 붙어 서 있다. 이빨은 날카롭고(Lv9 AT 6)
 * 가죽은 얇게(HP 7) 깎아 두었다 — 서로 한 대씩 물면 1이 남는다. 기술 없이 맞서면 두 호랑이에게 조조가 쓰러진다 — 엔진으로 확인했다.
 * 장비 · 진궁은 판 위 양 끝 멀리 서 있다(SP 0 — 판이 시각 600 전에 끝나 장판하뢰 · 삼고초려가 안 나온다).
 *
 * 다섯 차례를 전부 대본으로 둔다(2026-12-03 기획자) — 순욱 기술 → 유비(조종) 11,7로 가 여포를 문다 → 여포(조종) 11,6으로 가
 * 유비를 문다 → 조조(첫 WT 40) 12,8로 가 유비를 쓰러뜨린다 → 여포(제 차례, `hold` — 자리를 지켜 닿는 상대가 없다) 넘긴다 →
 * 순욱 11,8로 가 여포를 쓰러뜨린다(시각 129). 아군은 한 대도 안 맞는다(끝 대사 「손끝 하나 다치지 않았소」).
 * 조조가 WT 30이면 둘째 차례(123)가 순욱(129)보다 먼저 와 조조가 둘 다 잡는다 · 여포를 묶지 않으면 조조에게 달려들어 6을 깎는다.
 * 조종한 적의 차례도 사람 차례로 센다(화면 · 회귀의 손 `untilHuman` 둘 다 — 2026-10-24).
 */
const SUN_UK = U('P1-Pawn');
const JO_JO = U('P1-King');
const YU_BI = U('P2-Rock');
const YEO_PO = U('P2-Queen');
/** 정해 둔 칸으로 [이동] → 그 장수를 [공격] */
const strike = (lines: readonly string[], to: Vec2, hit: string, target: UnitId): GuidePhase[] => [
  { lines: [...lines, 'tut.go.move'], allow: ['move'], moveTo: to, until: 'moved' },
  { lines: [hit], allow: ['attack'], target },
];
/** 두 호랑이 — 이빨(AT 6)은 날카롭다 */
const tiger = (officer: string, piece: PieceType) => entry(officer, piece, 9, { statPicks: Array.from({ length: 8 }, () => 'at' as const) });
export const sunUk = (): TutorialStage[] => stage('sun-uk', {
  config: config('sun-uk', {
    P1: [entry('sun-uk', 'Pawn', 5), entry('jo-jo', 'King', 5)],
    P2: [tiger('yu-bi', 'Rock'), tiger('yeo-po', 'Queen'), entry('jang-bi', 'Knight', 5), entry('jin-gung', 'Bishop', 5)],
  }, {
    positions: {
      P1: [{ x: 12, y: 9 }, { x: 13, y: 9 }],
      P2: [{ x: 12, y: 7 }, { x: 12, y: 6 }, { x: 3, y: 1 }, { x: 21, y: 1 }],
    },
    overrides: { P1: [{ wt: 0 }, { wt: 40 }], P2: [{ hp: 7, wt: 10 }, { hp: 7, wt: 15 }, { wt: 60 }, { wt: 70 }] },
    startSp: { P1: 6, P2: 0 },
    goals: { win: [{ kind: 'killCount', count: 2 }] },
  }),
  // 여포는 제 차례에 자리를 지킨다 — 조조 · 순욱이 안 맞게
  hold: [YEO_PO],
  guide: [
    { unit: SUN_UK, phases: [
      { lines: ['tut.s.sun-uk.intro', 'tut.s.sun-uk.intro2', say('sun-uk', 1, 'jo-jo'), say('sun-uk', 2, 'sun-uk'), 'tut.s.sun-uk.skill', 'tut.s.sun-uk.skill2'], allow: ['unique'], until: 'skill' },
      { lines: ['tut.s.sun-uk.tigers', say('sun-uk', 3, 'jin-gung'), 'tut.s.sun-uk.wait'], allow: ['endTurn'] },
    ] },
    { unit: YU_BI, phases: strike(['tut.s.sun-uk.yubi'], { x: 11, y: 7 }, 'tut.s.sun-uk.yubiHit', YEO_PO) },
    { unit: YEO_PO, phases: strike(['tut.s.sun-uk.yeopo'], { x: 11, y: 6 }, 'tut.s.sun-uk.yeopoHit', YU_BI) },
    { unit: JO_JO, phases: strike(['tut.s.sun-uk.jojo'], { x: 12, y: 8 }, 'tut.s.sun-uk.jojoHit', YU_BI) },
    { unit: SUN_UK, phases: strike(['tut.s.sun-uk.finish'], { x: 11, y: 8 }, 'tut.s.sun-uk.finishHit', YEO_PO) },
  ] satisfies GuideTurn[],
  outro: [say('sun-uk', 4, 'jo-jo'), 'tut.s.sun-uk.done', 'tut.s.sun-uk.done2'],
});
