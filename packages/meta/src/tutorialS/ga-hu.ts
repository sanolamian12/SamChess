import type { TacticId } from '@samchess/rules';
import type { GuideTurn, TutorialStage } from '../tutorialBattles.ts';
import { U, config, entry, say, stage } from './common.ts';

// ── 가후 — 완성 (197) ─────────────────────────────────────────

/**
 * 장수가 항복을 뒤집고 완성의 조조 진영을 친다. 가후가 「가후지책」(시전 지연 30 → 2.9일 동안 아군이 거는 환술이 100% 발동)을
 * 걸고, 그 사이에 환술 셋과 지원 하나로 조조를 쓰러뜨린다(2026-12-12 기획자 — 「오래 끌 필요 없다」). 조조를 쓰러뜨리면 이긴다(`killTarget`).
 *
 * 차례(엔진으로 맞췄다): 가후 「가후지책」(0) → 가후 「질병」 → 조조(31) → 장수 「공포」 → 조조(130) → 가후 「초선」 → 조인(141) →
 * 조인(조종) 13,7로 가 조조를 친다(192, 평타 2) → 가후 「증폭」 → 장수(251) → 장수 12,9로 가 조조를 친다(253, 크리티컬 8).
 * 그 사이 질병이 두 번(130 · 230) 1씩 깎는다 — 1 + 2 + 1 + 8 = 12라 조조는 HP 12로 선다(Lv2 최대 15). 「가후지책」은 31에 서서 321까지라
 * 환술 셋(31 · 130 · 141)이 다 들어간다. 장수의 첫 차례를 130으로 당겨 둔 것은 둘째 차례(253)가 「증폭」(251) 뒤에 오게 하려고다.
 * 조조 · 조인은 자리를 지킨다(`hold`) — 닿는 상대만 치는데 판이 끝날 때까지 아무도 안 닿는다. 조인은 차(Rock)라 13,5에서 한 칸
 * 내려와야 조조가 닿는다(「조조에게 다가가 친다」).
 *
 * 괴월은 뺐다(2026-12-12 기획자) — 유표의 책사라 완성에 있지 않았다(초안의 「책사 둘」을 맞추려고 세웠었다). 장수 쪽의 호거아,
 * 조조 쪽의 전위 · 조앙은 명단 260명에 없다. 조인도 197년 완성에는 기록이 없지만 이듬해 장수 토벌에 나온다.
 * 가후는 Lv9(질병 Lv8 · 초선 Lv9, MP 3 + 3 + 1 = 7을 쓰게 MP를 여섯 번 찍었다), 장수는 Lv9(AT 4 · HP 30).
 */
const GA_HU = U('P1-Bishop');
const JANG_SU = U('P1-King');
const JO_JO = U('P2-Queen');
const JO_IN = U('P2-Rock');
const T = (id: string): TacticId => id as TacticId;
export const gaHu = (): TutorialStage[] => stage('ga-hu', {
  config: config('ga-hu', {
    P1: [
      entry('ga-hu', 'Bishop', 9, { statPicks: ['mp', 'mp', 'mp', 'mp', 'mp', 'mp', 'hp', 'hp'], tactics: [T('jeung-pok'), T('jil-byeong'), T('cho-seon')] }),
      entry('jang-su', 'King', 9, { statPicks: ['at', 'at', 'at', 'at', 'hp', 'hp', 'hp', 'hp'], tactics: [T('gong-po')] }),
    ],
    P2: [
      entry('jo-jo', 'Queen', 2),
      entry('jo-in', 'Rock', 2, { statPicks: ['at'] }),
    ],
  }, {
    positions: {
      P1: [{ x: 12, y: 12 }, { x: 12, y: 10 }],
      P2: [{ x: 12, y: 8 }, { x: 13, y: 5 }],
    },
    overrides: { P1: [{ wt: 0 }, { wt: 130 }], P2: [{ hp: 12, wt: 60 }, { wt: 80 }] },
    startSp: { P1: 6, P2: 0 },
    goals: { win: [{ kind: 'killTarget', unit: JO_JO }] },
  }),
  // 조조 · 조인은 자리를 지킨다 — 판이 끝날 때까지 아무도 안 닿는다
  hold: [JO_JO, JO_IN],
  guide: [
    { unit: GA_HU, phases: [
      { lines: ['tut.s.ga-hu.intro', 'tut.s.ga-hu.intro2', say('ga-hu', 1, 'jang-su'), say('ga-hu', 2, 'ga-hu'), 'tut.s.ga-hu.wall', 'tut.s.ga-hu.skill', 'tut.s.ga-hu.skill2'], allow: ['unique'], until: 'skill' },
    ] },
    { unit: GA_HU, phases: [{ lines: [say('ga-hu', 3, 'ga-hu'), 'tut.s.ga-hu.ready', 'tut.s.ga-hu.disease'], allow: ['castTactic'], tactic: T('jil-byeong'), target: JO_JO }] },
    { unit: JANG_SU, phases: [{ lines: ['tut.s.ga-hu.fearJs', 'tut.s.ga-hu.fear'], allow: ['castTactic'], tactic: T('gong-po'), target: JO_JO }] },
    { unit: GA_HU, phases: [{ lines: ['tut.s.ga-hu.charm'], allow: ['castTactic'], tactic: T('cho-seon'), target: JO_IN }] },
    { unit: JO_IN, phases: [
      { lines: ['tut.s.ga-hu.charmed', 'tut.go.move'], allow: ['move'], moveTo: { x: 13, y: 7 }, until: 'moved' },
      { lines: ['tut.s.ga-hu.charmHit'], allow: ['attack'], target: JO_JO },
    ] },
    { unit: GA_HU, phases: [{ lines: ['tut.s.ga-hu.amp'], allow: ['castTactic'], tactic: T('jeung-pok'), target: JANG_SU }] },
    { unit: JANG_SU, phases: [
      { lines: [say('ga-hu', 4, 'jo-jo'), 'tut.s.ga-hu.finish', 'tut.go.move'], allow: ['move'], moveTo: { x: 12, y: 9 }, until: 'moved' },
      { lines: ['tut.s.ga-hu.finishHit'], allow: ['attack'], target: JO_JO },
    ] },
  ] satisfies GuideTurn[],
  outro: [say('ga-hu', 5, 'jang-su'), 'tut.s.ga-hu.done'],
});
