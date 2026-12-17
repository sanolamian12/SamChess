/**
 * 크레딧의 명단과 시간표 (2026-12-17 기획자)
 *
 * ```
 *  0 ───────────────────────────────────────── 300 ────────── 320 ─ 321.4 (곡의 끝)
 *  명단이 올라간다                                그림만        인사말
 *  그림 40장 × 8초 (떠오름 2 · 머묾 5 · 사라짐 1) = 320초
 * ```
 *
 * 명단의 **속도를 적지 않는다** — 언어마다 줄이 접히는 수가 달라 길이가 다르다. 화면이 잰 길이를 `ROLL_END`까지 나눠
 * 어느 언어에서나 같은 시각에 끝난다(`rollOffset`). 줄을 더하거나 빼면 속도가 저절로 따라온다.
 */

import type { CreditKey } from './creditsText.ts';

/* ── 시간표(초) ── */
export const STILLS = 40;
export const STILL_S = 8;
const FADE_IN_S = 2;
const FADE_OUT_S = 1;
/** 첫 그림이 떠오르는 동안은 비워 둔다 */
export const ROLL_START = 2;
export const ROLL_END = 300;
/** 인사말 — 마지막 그림이 다 떠오른 뒤 */
export const THANKS_AT = (STILLS - 1) * STILL_S + FADE_IN_S;
/** 곡의 길이(321.4초)에서 끝난다 */
export const END_AT = 321.4;

/** 지금 그림과 그 짙기. 마지막 장이 사라진 뒤에는 짙기 0 */
export function stillAt(t: number): { index: number; opacity: number; progress: number } {
  const index = Math.min(STILLS - 1, Math.max(0, Math.floor(t / STILL_S)));
  const p = t - index * STILL_S;
  const raw = p < FADE_IN_S ? p / FADE_IN_S : p < STILL_S - FADE_OUT_S ? 1 : (STILL_S - p) / FADE_OUT_S;
  const k = Math.min(1, Math.max(0, raw));
  return { index, opacity: k * k * (3 - 2 * k), progress: Math.min(1, Math.max(0, p / STILL_S)) };
}

/** 명단의 위 끝이 설 자리(px) — 화면 바닥 밑에서 시작해 `ROLL_END`에 바닥이 화면 위로 다 나간다 */
export function rollOffset(t: number, rollH: number, viewH: number): number {
  const k = Math.min(1, Math.max(0, (t - ROLL_START) / (ROLL_END - ROLL_START)));
  return viewH - k * (viewH + rollH);
}

/* ── 명단 ── */

/** 이름은 어느 언어에서나 그대로다 */
export const CREATOR = 'Jungeun Jeong';
/** `session`이 있으면 이름 옆에 그 세션 이름이 선다(번역된다) · `text`는 번역되는 이름 */
export type Credit = string | { name: string; session: CreditKey } | { text: CreditKey };
const J = CREATOR;
const C = (session: CreditKey): Credit => ({ name: 'Claude', session });
const G = 'Gemini';
const P = 'ChatGPT';
const SUNO = 'SUNO';
const VOICE = 'Google AI Studio';
const ELEVEN = 'ElevenLabs';

export type Entry = { role?: CreditKey; by: readonly Credit[] };
export type Section =
  | { title: CreditKey; kind: 'roles'; entries: readonly Entry[] }
  /** 두 칸 표 — 왼쪽 글 · 오른쪽 값 */
  | { title: CreditKey; kind: 'pairs'; pairs: readonly (readonly [Credit, Credit])[] }
  /** 이름만 늘어선다 */
  | { title: CreditKey; kind: 'names'; names: readonly Credit[] }
  /** 장수 260명 — 이름은 화면이 데이터에서 읽는다 */
  | { title: CreditKey; kind: 'cast'; sub: CreditKey };

const r = (role: CreditKey, ...by: Credit[]): Entry => ({ role, by });
/** 같은 사람이 맡은 일을 잇달아 */
const all = (by: Credit, ...roles: CreditKey[]): Entry[] => roles.map((role) => r(role, by));

export const SECTIONS: readonly Section[] = [
  { title: 'h.lead', kind: 'roles', entries: [
    ...all(J, 'lead.idea', 'lead.director', 'lead.producer', 'lead.art', 'lead.sound'), r('lead.dev', C('s.lead')),
  ] },
  { title: 'h.design', kind: 'roles', entries: [
    ...all(J, 'gd.rules', 'gd.pieces', 'gd.officers', 'gd.skills', 'gd.tactics'),
    r('gd.duel', J, C('s.design')), r('gd.city', J), r('gd.economy', J, C('s.design')), r('gd.siege', J, C('s.design')), r('gd.raid', J),
    r('gd.collection', J, C('s.design')), r('gd.tutorial', J, C('s.design')), r('gd.doc', C('s.design')),
  ] },
  { title: 'h.engine', kind: 'roles', entries: all(C('s.engine'),
    'en.clock', 'en.attack', 'en.effects', 'en.skills', 'en.terrain', 'en.duel', 'en.ai', 'en.garrison', 'en.supply', 'en.replay') },
  { title: 'h.balance', kind: 'roles', entries: [...all(C('s.balance'), 'bl.power', 'bl.sim', 'bl.siege', 'bl.duel'), r('bl.call', J)] },
  { title: 'h.server', kind: 'roles', entries: all(C('s.server'),
    'sv.battle', 'sv.rejoin', 'sv.account', 'sv.verify', 'sv.war', 'sv.defense', 'sv.ranking', 'sv.mail', 'sv.db', 'sv.security') },
  { title: 'h.admin', kind: 'roles', entries: [r('ad.policy', J), ...all(C('s.admin'), 'ad.web', 'ad.roles', 'ad.watch')] },
  { title: 'h.client', kind: 'roles', entries: all(C('s.client'),
    'cl.battle', 'cl.camera', 'cl.command', 'cl.skillfx', 'cl.duel', 'cl.palace', 'cl.barracks', 'cl.market', 'cl.academy', 'cl.forge',
    'cl.farm', 'cl.hospital', 'cl.board', 'cl.travel', 'cl.loading', 'cl.guide') },
  { title: 'h.ui', kind: 'roles', entries: [
    ...all(J, 'ui.mock', 'ui.style'), r('ui.panel', P, C('s.ui')), ...all(C('s.ui'), 'ui.type', 'ui.langfit'), r('ui.review', J),
  ] },
  { title: 'h.charArt', kind: 'roles', entries: [
    ...all(G, 'ar.portrait', 'ar.ink', 'ar.action', 'ar.mini', 'ar.guide', 'ar.arms', 'ar.items', 'ar.icons', 'ar.badges'),
    r('ar.prompt', J, C('s.art')), r('ar.pick', J),
  ] },
  { title: 'h.sceneArt', kind: 'roles', entries: [
    ...all(P, 'sc.city', 'sc.rooms', 'sc.sky', 'sc.opening', 'sc.skill', 'sc.duel', 'sc.debate', 'sc.collection', 'sc.map'),
    r('sc.terrain', P, C('s.art')), r('ar.pick', J),
  ] },
  { title: 'h.motion', kind: 'roles', entries: [
    ...all(G, 'mo.film', 'mo.mini'), ...all(C('s.art'), 'mo.cut', 'mo.vfx'), r('mo.celebrate', C('s.client')),
  ] },
  { title: 'h.music', kind: 'roles', entries: [r('mu.compose', SUNO), r('mu.pick', J), r('mu.code', C('s.sound'))] },
  // 게임에 실린 배경음악 열여섯 — 이름은 트는 자리(`audio/bgm.ts`)를 따른다
  { title: 'mu.tracks', kind: 'names', names: ([
    't.main', 't.create', 't.roster', 't.shop', 't.prep', 't.battle', 't.siege', 't.raid', 't.duel', 't.debate', 't.tutorial', 't.tutorialS',
    't.win', 't.draw', 't.lose', 't.credits',
  ] as const).map((text) => ({ text })) },
  { title: 'h.voice', kind: 'roles', entries: [
    ...all(VOICE, 'vo.skill', 'vo.turn', 'vo.tutorial', 'vo.duel', 'vo.guide'), r('vo.pick', J), r('vo.cut', C('s.sound')),
    r('vo.langs', '한국어', 'English', 'Português', '日本語', '中文'),
  ] },
  { title: 'h.sfx', kind: 'roles', entries: [
    r('fx.battle', ELEVEN), r('fx.city', J, C('s.sound')), r('fx.pick', J), r('fx.sync', C('s.sound')),
  ] },
  { title: 'h.writing', kind: 'roles', entries: [
    r('wr.story', C('s.writing')), r('wr.skill', J, C('s.writing')), r('wr.tutorial', J, C('s.writing')), r('wr.collection', C('s.writing')),
    r('wr.arms', C('s.writing')), r('wr.guide', J, C('s.writing')), r('wr.quotes', J),
  ] },
  { title: 'h.l10n', kind: 'roles', entries: [
    r('l10n.source', J),
    { by: ['English', 'Español', 'Italiano', '日本語', 'Монгол', 'Português (Brasil)', 'Português (Portugal)', '简体中文', '繁體中文', C('s.l10n')] },
  ] },
  { title: 'h.qa', kind: 'roles', entries: [
    r('qa.play', J), ...all(C('s.qa'), 'qa.rules', 'qa.smoke'), r('qa.look', J, C('s.qa')), r('qa.bug', J, C('s.qa')), r('qa.notes', C('s.docs')),
  ] },
  { title: 'h.cast', kind: 'cast', sub: 'cast.sub' },
  { title: 'h.source', kind: 'roles', entries: [
    r('src.sgz', { text: 'src.sgz.by' }), r('src.yanyi', { text: 'src.yanyi.by' }), r('src.zgzy', { text: 'src.zgzy.by' }),
  ] },
  { title: 'h.tech', kind: 'names', names: [
    'TypeScript', 'Node.js', 'React', 'Phaser', 'Vite', 'Colyseus', 'Fastify', 'PostgreSQL', 'Supabase', 'Playwright', 'Python', 'Pillow', 'OpenCV',
  ] },
  { title: 'h.fonts', kind: 'names', names: [
    'Song Myung', 'Nanum Brush Script', 'Nanum Myeongjo', 'Cinzel Decorative', 'Noto Serif', 'PT Serif',
  ] },
  // 숫자는 2026-12-17에 센 것 — 「+」라 늘어도 거짓이 되지 않는다
  { title: 'h.numbers', kind: 'pairs', pairs: [
    [{ text: 'n.start' }, '2026. 7. 31.'], [{ text: 'n.commits' }, '970+'], [{ text: 'n.notes' }, '340+'], [{ text: 'n.officers' }, '260'],
    [{ text: 'n.langs' }, '10'],
  ] },
  // Claude의 판은 커밋에 적힌 이름 그대로다
  { title: 'h.ai', kind: 'names', names: ['Claude Opus 5', 'Claude Sonnet 5', 'Claude Opus 5.5', G, P, SUNO, VOICE, ELEVEN] },
  { title: 'h.made', kind: 'roles', entries: [{ by: [J] }] },
];
