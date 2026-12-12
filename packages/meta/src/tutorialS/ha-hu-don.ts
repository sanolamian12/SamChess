import type { PieceType } from '@samchess/rules';
import type { GuideTurn, TutorialStage } from '../tutorialBattles.ts';
import { U, config, entry, say, stage } from './common.ts';

// ── 하후돈 — 하비 (198) ──────────────────────────────────────────

/**
 * 하후돈(King)이 여포군 장수 셋(조성 · 후성 · 고순)에게 둘러싸였다. 조성의 화살을 맞은 첫 차례에 「발시담정」(4.9일 동안
 * 받는 피해 절반)을 쓰고 한 칸 떨어진 조성을 친다 → 조성 · 후성 · 고순이 한꺼번에 하후돈을 친다(5씩이 절반 2씩 — 20에서 14,
 * 기술이 없었으면 5가 남는다) → 하후돈이 조성을 쓰러뜨리면 이긴다(`killTarget`, 시각 105). 하후돈이 쓰러지면 진다.
 *
 * 2026-12-12 기획자 — 「다구리를 견디는 기술」이 요점이라 그런 장면이 한 번 벌어지고, 하후연 · 이전은 멀리서 다가오는 원군이다.
 * 둘은 판 아래 끝(10,14 · 14,14)에 서서 차례가 안 온다(첫 WT 999). 하후돈의 첫 차례가 끝나면 장면이 셋 줄 올려 보내고(10,11 · 14,11),
 * 판이 끝나면 끝 장면에서 하후돈 곁까지 오고(원군 도착은 안내 창이 말한다 — 하후연의 대사는 녹음이 없어 뺐다), 겁먹은 후성 · 고순이 위로 물러나 사라진다(`finale.steps`).
 * 적은 기준 AI다 — King부터 노려 셋 다 하후돈에게 붙는다(후성 10,5 → 11,6 · 고순 14,5 → 13,5). 조성 HP 8 = 하후돈의 두 칼(4 + 4).
 */
const HA_HU_DON = U('P1-King');
const HA_HU_YEON = U('P1-Rock');
const I_JEON = U('P1-Knight');
const JO_SEONG = U('P2-Pawn');
const HU_SEONG = U('P2-Bishop');
const GO_SUN = U('P2-Rock');
/** 여포군 장수 — Lv7 공격만 찍어 AT 5 · HP 10 */
const raider = (officer: string, piece: PieceType) => entry(officer, piece, 7, { statPicks: ['at', 'at', 'at', 'at', 'at', 'at'] });
export const haHuDon = (): TutorialStage[] => stage('ha-hu-don', {
  config: config('ha-hu-don', {
    P1: [entry('ha-hu-don', 'King', 7, { statPicks: ['at', 'at', 'at', 'at', 'hp', 'hp'] }), entry('ha-hu-yeon', 'Rock', 3), entry('i-jeon', 'Knight', 3)],
    P2: [raider('jo-seong', 'Pawn'), raider('hu-seong', 'Bishop'), raider('go-sun', 'Rock')],
  }, {
    positions: {
      // 하후돈 M8 · 조성 M6(한 칸 사이) · 후성 K6 · 고순 O6이 둘러싸고, 원군 하후연 K15 · 이전 O15는 판 아래 끝에서 온다
      P1: [{ x: 12, y: 7 }, { x: 10, y: 14 }, { x: 14, y: 14 }],
      P2: [{ x: 12, y: 5 }, { x: 10, y: 5 }, { x: 14, y: 5 }],
    },
    overrides: { P1: [{ wt: 0 }, { wt: 999 }, { wt: 999 }], P2: [{ hp: 8, wt: 50 }, { wt: 60 }, { wt: 70 }] },
    startSp: { P1: 6, P2: 0 },
    goals: { win: [{ kind: 'killTarget', unit: JO_SEONG }], lose: [{ kind: 'unitLost', unit: HA_HU_DON }] },
  }),
  guide: [
    { unit: HA_HU_DON, phases: [
      { lines: ['tut.s.ha-hu-don.intro', 'tut.s.ha-hu-don.intro2', say('ha-hu-don', 1, 'jo-seong'), 'tut.s.ha-hu-don.arrow', say('ha-hu-don', 2, 'ha-hu-yeon'), say('ha-hu-don', 3, 'ha-hu-don'), 'tut.s.ha-hu-don.skill', 'tut.s.ha-hu-don.skill2'], allow: ['unique'], until: 'skill' },
      { lines: ['tut.s.ha-hu-don.goal', 'tut.s.ha-hu-don.charge', 'tut.go.move'], allow: ['move'], moveTo: { x: 12, y: 6 }, until: 'moved' },
      { lines: ['tut.s.ha-hu-don.chargeHit'], allow: ['attack'], target: JO_SEONG },
    ], after: ['tut.s.ha-hu-don.gang'] },
    { unit: HA_HU_DON, phases: [{ lines: ['tut.s.ha-hu-don.half', 'tut.s.ha-hu-don.chargeHit'], allow: ['attack'], target: JO_SEONG }] },
  ] satisfies GuideTurn[],
  // 원군이 멀리서 다가온다 — 하후돈의 첫 차례가 끝나면 셋 줄 올라온다(차례는 안 온다)
  scene: [
    { after: HA_HU_DON, move: { unit: HA_HU_YEON, to: { x: 10, y: 11 } } },
    { after: HA_HU_DON, move: { unit: I_JEON, to: { x: 14, y: 11 } } },
  ],
  finale: {
    appear: [],
    steps: [
      { lines: [say('ha-hu-don', 4, 'ha-hu-don')] },
      { retreat: [{ unit: HA_HU_YEON, to: { x: 11, y: 8 } }, { unit: I_JEON, to: { x: 13, y: 8 } }] },
      { lines: ['tut.s.ha-hu-don.relief', 'tut.s.ha-hu-don.flee'],
        retreat: [{ unit: HU_SEONG, to: { x: 10, y: 0 } }, { unit: GO_SUN, to: { x: 14, y: 0 } }], leave: true },
    ],
  },
  outro: ['tut.s.ha-hu-don.done', 'tut.s.ha-hu-don.done2'],
});
