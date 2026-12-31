/**
 * 도중에 만날 수 있는 일 열하나 (2026-12-17 기획자) — 첫 부상 · 황제 옹립 · 첫 컬렉션 등록 · 첫 완성 · 첫 전투 아이템 ·
 * 첫 증축 → 첫 강화 → 마을과 첫 도적떼(growth — 시나리오 4 ~ 6) · 대장간 → 태학 → 장터, 첫 제조, 첫 연구(village — 시나리오 7 ~ 9) · 그 책략을 익힌 장수가 없을 때(nobody) · 수성군의 방침(policy) · 첫 패배(defeat) · 군량(grain) · 자리를 비운 사이(defense) · 선전포고(war) · 같은 장수(dup) · 가득 찬 궁궐(full)을 **초록 표지만 따라** 걷는다
 *
 *   SHOTS=<dir> BASE=http://localhost:5173 UI_LANG=ko ONLY=emperor,items node --experimental-strip-types --env-file=.env tools/guide_optional_ux.ts
 *
 * 둘러보기를 마친 시험 계정 하나를 갈래마다 새 상태로 되돌려 쓴다(끝나면 지운다). 황제 · 컬렉션은 **진짜 모집을 한 번** 한다 —
 * 용병 시장에 선 채 서버의 계정에 카드를 심어 두면 모집의 응답에 실려 온다(뽑히기를 기다리지 않는다).
 * 필요한 것: Vite · 게임 API(**지금 코드로 띄운 것** — 안내 id를 모르는 서버는 「들었다」를 버린다).
 */
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { REPLAY_VERSION } from '@samchess/rules';
import { DAILY_WIN_MAIL_TTL_MS, S_TUTORIAL_OFFICERS, applyLevelUp, cardsToLevelUp, raidDay, surplusCost, marketCapacity, academyTopics, applyCityUpgrade, effectivePolicy, setSquadPolicy, upgradeDef, BASICS_TAB, GUIDE_IDS, completeTutorial, createProfile, markGuideSeen, poolCap } from '@samchess/meta';
import type { GuideId, PlayerProfile } from '@samchess/meta';
import { COLLECTIONS, OFFICERS } from '@samchess/data';
import { pool } from '../packages/server-api/src/db.ts';
import { getProfile, saveProfileTrusted } from '../packages/server-api/src/profileStore.ts';
import { declareWarAction } from '../packages/server-api/src/war.ts';
import { settleOutcome } from '../packages/server-api/src/battleResult.ts';
import { withGarrisons } from '../packages/meta/test/fixtures.ts';
import { quietRaid } from './quietRaid.ts';
import { MIN_SPEC, MIN_SPEC_PORTRAIT } from './minSpec.ts';
import { reenter } from './reenter.ts';

const BASE = process.env['BASE'] ?? 'http://localhost:5173';
const URL_ = process.env['SUPABASE_URL']!;
const KEY = process.env['SUPABASE_SECRET_KEY']!;
const LANG = process.env['UI_LANG'] ?? 'ko';
const ONLY = process.env['ONLY']?.split(',');
const SHOTS = join(process.env['SHOTS'] ?? tmpdir(), `guide-optional-${LANG}`);
mkdirSync(SHOTS, { recursive: true });
const HEAD = { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' };
function fail(m: string): never { throw new Error(m); }

/** 이 도구가 보는 안내 — 나머지는 전부 들은 것으로 심는다 */
const MINE = new Set<GuideId>(GUIDE_IDS.filter((id) =>
  /^(main\.(injury|register|complete|items)|emperor|.*\.emperor|merc\.|collection\.(register|card|complete)|board\.(collection|complete)|market\.bought|storage\.|officers\.items|card\.items?|card\.itemHeld|held\.|items\.end|main\.(defeat|defense|full)|grain\.|goods\.|defense\.|war\.|palace\.full|city\.full)/.test(id)
  || /^(result\.gift|city\.(gift|giftGo|upgrade|upgraded|lv2)|palace\.(upgrade|level)|upgrade\.pick|level\.gift|main\.level|officers\.level|card\.level|card\.leveled|levelUp\.pick|town\.|raid\.|wire\.|building\.farm)/.test(id)
  || /^(building\.(forge|academy)|forge\.|academy\.|main\.(market|craft|research)|market\.to(Reset|Forged)|craft\.|items\.forged|research\.|(officers|card)\.research|(barracks|squads|squadEdit)\.policy|garrison\.(more|tactic|skill)$)/.test(id)
  || /^(upgrade\.palace|city\.(promoted|lv3)|grown\.|hospital\.|building\.hospital)/.test(id)
  // 시나리오 11 (2026-12-18)
  || /^(upgrade\.(free|maxed|last|top)|city\.(readyTop|grew|top|noEmperor|need\w+|crowned|lv11)|max\.)/.test(id)
  // 총정리의 빈자리 (2026-12-18)
  || /^(main\.(dailyWin|surplus|sTutorial)|card\.maxed|market\.toSurplus|siege\.intro)$/.test(id)));

const email = `guide-opt-${randomUUID()}@samchess.test`;
const password = randomUUID();
const signUp = async (mail: string): Promise<string> =>
  (await (await fetch(`${URL_}/auth/v1/admin/users`, { method: 'POST', headers: HEAD, body: JSON.stringify({ email: mail, password, email_confirm: true }) })).json() as { id: string }).id;
const uid = await signUp(email);
/** 선전포고를 거는 쪽 — 화면 없이 서버 함수로만 */
let foe: string | null = null;

/** 둘러보기 · 기본 판까지 마친 새 계정 */
const clean: PlayerProfile = (() => {
  let p = createProfile(`옵션성${Math.floor(Math.random() * 90_000 + 10_000)}`, 7);
  for (const id of GUIDE_IDS) if (!MINE.has(id)) p = markGuideSeen(p, id);
  BASICS_TAB.forEach((id, i) => { p = completeTutorial(p, id, 11 + i).profile; });
  return { ...p, gold: 50 };
})();

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: MIN_SPEC_PORTRAIT, deviceScaleFactor: MIN_SPEC.dpr / 1.5 });
const problems: string[] = [];
let heard: string[] = [];
page.on('pageerror', (e) => problems.push(`오류: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) problems.push(`콘솔: ${m.text()}`); });
let n = 0;
const shot = async (name: string): Promise<void> => { await page.screenshot({ path: join(SHOTS, `${String(++n).padStart(3, '0')}-${name}.jpg`), type: 'jpeg', quality: 70 }); };

/** 서 있는 안내를 끝까지 듣는다 — 마디마다 세 줄 안 · 가리킨 자리가 빛난다 · 안 덮는다 · 안 넘친다 */
async function drain(wait = 2_500): Promise<void> {
  for (;;) {
    const stw = await page.waitForSelector('.stw[data-guide][data-phase="in"]', { timeout: wait }).catch(() => null);
    if (!stw) return;
    const id = (await stw.getAttribute('data-guide'))!;
    const total = Number(await stw.getAttribute('data-guide-lines'));
    heard.push(id);
    for (let i = 0; i < total; i++) {
      await page.waitForSelector(`.stw[data-guide="${id}"][data-guide-line="${i}"]`, { timeout: 5_000 });
      await page.waitForTimeout(i === 0 ? 1_500 : 600);
      const r = await page.evaluate(() => {
        const tx = document.querySelector<HTMLElement>('.stw[data-guide] .stw-text')!;
        const b = document.querySelector('.stw[data-guide] .stw-bubble')!.getBoundingClientRect();
        const f = document.getElementById('frame')!.getBoundingClientRect();
        const spot = document.getElementById('frame')!.dataset.guideSpot ?? null;
        const lit = [...document.querySelectorAll('[data-guide-glow]')].filter((e) => e.getBoundingClientRect().width > 0);
        const g = lit[0]?.getBoundingClientRect();
        const over = (() => { const at = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); return !!at && !at.closest('.stw'); })();
        const hidden = g ? (() => { const at = document.elementFromPoint(g.x + g.width / 2, g.y + g.height / 2); return !!at && !at.closest('[data-guide-glow], .stw, .city-hots, svg') && !lit[0]!.contains(at) && !at.contains(lit[0]!); })() : false;
        return {
          text: tx.textContent ?? '', spot, lit: lit.length, hidden, over,
          lines: Math.round(tx.getBoundingClientRect().height / parseFloat(getComputedStyle(tx).lineHeight)),
          covered: !!g && Math.min(b.bottom, g.bottom) - Math.max(b.top, g.top) > 6 && Math.min(b.right, g.right) - Math.max(b.left, g.left) > g.width * .4,
          out: b.top < f.top || b.bottom > f.bottom || tx.scrollWidth > tx.clientWidth + 1,
        };
      });
      await shot(`${id}.${i + 1}`);
      const at = `${id} ${i + 1}/${total}`;
      if (r.lines > 3) problems.push(`${at}: ${r.lines}줄`);
      if (r.spot && r.lit === 0) problems.push(`${at}: ${r.spot}가 화면에 없다`);
      if (r.hidden) problems.push(`${at}: ${r.spot}가 다른 것에 가려 있다`);
      if (r.over) problems.push(`${at}: 말풍선이 다른 것에 가려 있다`);
      // 첫 부상의 건물 · 장터의 문 · 강화 판의 새 책략 · 연구 초기화는 덮어도 제자리다(기획자)
      if (r.covered && id !== 'main.injury' && !/^market\.to/.test(id) && at !== 'levelUp.pick 2/3' && at !== 'goods.reset 1/4') problems.push(`${at}: 말풍선이 ${r.spot}를 덮는다`);
      if (r.out) problems.push(`${at}: 말풍선이 넘친다`);
      console.log(`   「${at}」 ${r.text.replace(/\n/g, ' / ')}${r.spot ? ` → ${r.spot}` : ''}`);
      await page.click('.stw[data-guide] [data-action="guideNext"]', { force: true });
    }
    await page.waitForSelector(`.stw[data-guide="${id}"]`, { state: 'detached', timeout: 5_000 });
  }
}

/** 지금 초록으로 부르는 곳을 누른다 */
async function follow(want?: string): Promise<void> {
  await page.waitForSelector('[data-guide-cue], [data-guide-target]', { timeout: 10_000 }).catch(() => undefined);
  const look = (): Promise<{ name: string; n: number; main: boolean } | null> => page.evaluate(() => {
    document.querySelectorAll('[data-tour-click]').forEach((e) => e.removeAttribute('data-tour-click'));
    const target = document.querySelector<SVGElement>('[data-guide-target]');
    if (document.querySelector('.scr-main') && !document.querySelector('.modal-back') && target) return { name: `건물 ${target.getAttribute('data-guide-target')}`, n: 1, main: true };
    const top = [...document.querySelectorAll<HTMLElement>('[data-guide-cue]')].filter((e) => {
      const r = e.getBoundingClientRect();
      if (r.width === 0 || (e as HTMLButtonElement).disabled) return false;
      const at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return !!at && (e.contains(at) || at.contains(e) || !!e.closest('.city-gate'));
    });
    top[0]?.setAttribute('data-tour-click', '');
    return top[0] ? { name: top[0].dataset['action'] ?? top[0].className, n: top.length, main: false } : null;
  });
  // 서버를 다녀오는 동안 표지는 있어도 단추가 막혀 있을 수 있다
  let pick = await look();
  for (let i = 0; i < 12 && !pick; i++) { await page.waitForTimeout(700); pick = await look(); }
  if (!pick) { await shot('stuck'); fail(`다음에 누를 초록 표지가 없다 (마지막 안내 ${heard.at(-1)}${want ? `, 바란 것 ${want}` : ''})`); }
  if (pick.n > 1) problems.push(`초록 표지가 ${pick.n}개다 — ${pick.name}`);
  if (want && !pick.name.includes(want)) problems.push(`초록 표지가 ${want}가 아니라 ${pick.name}`);
  console.log(`▷ ${pick.name}`);
  if (pick.main) {
    const place = /raid-farm/.test(pick.name) ? 'farm' : /next-/.test(pick.name) ? pick.name.slice(pick.name.indexOf('next-') + 5) : /craft|quest-market|quest-surplus/.test(pick.name) ? 'market' : /emperor|items|growth|palace|full|level|research/.test(pick.name) ? 'palace' : 'ranking';
    await page.click(`.city-hot[data-place="${place}"]`, { force: true });
    await page.waitForSelector('.scr-main', { state: 'detached', timeout: 10_000 });
  } else await page.click('[data-tour-click]', { force: true });
  await page.waitForTimeout(900);
}
const click = async (sel: string): Promise<void> => { await page.locator(sel).first().click({ timeout: 10_000 }); await page.waitForTimeout(800); };
const told = (...want: string[]): void => {
  const got = heard.join(' · ');
  if (got !== want.join(' · ')) fail(`안내 차례가 다르다\n  바란 것 ${want.join(' · ')}\n  나온 것 ${got}`);
};
/** 새 S급 소식(`main.sTutorial`)은 그것을 보는 길(`news`)에서만 — 다른 길이 S급을 심어도 그 말이 끼어들지 않게 */
const enter = async (f: (p: PlayerProfile) => PlayerProfile, news = false): Promise<void> => {
  await page.waitForTimeout(1_500);
  heard = [];
  await page.goto('about:blank');
  const made = f(clean);
  await saveProfileTrusted(uid, news ? made : { ...made, guide: { ...made.guide!, sTold: [...S_TUTORIAL_OFFICERS] } });
  await page.goto(`${BASE}/?guide=1`, { waitUntil: 'networkidle' });
  await reenter(page);
};
const own = (p: PlayerProfile, ids: readonly string[], cards = 3): PlayerProfile => ({
  ...p,
  roster: { ...p.roster, ...Object.fromEntries(ids.map((id) => [id, { officer: id, level: 1, growth: [] }])) },
  cards: { ...p.cards, ...Object.fromEntries(ids.map((id) => [id, cards])) },
}) as PlayerProfile;
/** [도시로] — 메인이 다 들어올 때까지 */
const toMain = async (): Promise<void> => { await click('[data-action="home"]'); await page.waitForSelector('.scr-main'); await page.waitForTimeout(1_500); };
/** 장터의 한 가게로 — 안내가 안 이끄는 걸음이라 손으로 */
const shop = async (door: string): Promise<void> => {
  await page.click('.city-hot[data-place="market"]', { force: true });
  await click(`[data-action="${door}"]`);
};
/** 용병 시장에 선 채 서버 계정에 심고 진짜로 한 번 뽑는다 — 응답이 심은 것을 싣고 온다 */
const recruit = async (f: (p: PlayerProfile) => PlayerProfile): Promise<void> => {
  await shop('openMerc');
  await drain();
  if (heard.length) fail(`모집 전에 안내가 섰다 — ${heard.join()}`);
  await page.waitForTimeout(1_200);
  await saveProfileTrusted(uid, f((await getProfile(uid))!));
  await page.locator('[data-action^="pull-"]:not([disabled])').first().click();
  for (let i = 0; i < 40; i++) {
    await page.waitForTimeout(700);
    if (await page.$('[data-modal="reveal"]')) break;
    await page.evaluate(() => (document.querySelector<HTMLElement>('.cel-back[data-phase="show"] .cel-hit') ?? document.querySelector<HTMLElement>('[data-modal="burst"], [data-action="confirmOk"]'))?.click());
  }
  await page.waitForSelector('[data-modal="reveal"]', { timeout: 10_000 });
  await page.waitForTimeout(1_500);
  if (await page.$('.stw[data-guide][data-phase="in"]')) problems.push('모집 결과가 걷히기 전에 안내가 섰다');
  await shot('reveal');
  for (let i = 0; i < 20 && (await page.$('[data-modal="reveal"]')); i++) {
    await page.evaluate(() => document.querySelector<HTMLElement>('[data-action="revealClose"]')?.click());
    await page.waitForTimeout(700);
  }
};
const cardOnly = COLLECTIONS.find((c) => c.slots.length > 1 && c.slots.every((s) => s.kind === 'card' && OFFICERS.find((o) => o.id === s.id)?.grade !== 'E'))!;

const stage = async (): Promise<void> => {
  // 축하 무대 — 걷힐 때까지 눌러 넘긴다
  await page.waitForSelector('.cel-back', { timeout: 20_000 });
  // 여는 연출(황궁은 용머리가 내려와 길다)이 끝나 판이 선 뒤에 찍는다
  await page.waitForSelector('.cel-back[data-phase="show"]', { timeout: 20_000 }).catch(() => undefined);
  await page.waitForTimeout(1_500);
  await shot('stage');
  if (await page.$('.stw[data-guide][data-phase="in"]')) problems.push('축하가 걷히기 전에 안내가 섰다');
  for (let i = 0; i < 30 && (await page.$('.cel-back')); i++) {
    await page.evaluate(() => (document.querySelector<HTMLElement>('.cel-back .btn.primary') ?? document.querySelector<HTMLElement>('.cel-back[data-phase="show"] .cel-hit') ?? document.querySelector<HTMLElement>('.cel-back'))?.click());
    await page.waitForTimeout(800);
  }
};

/** 시나리오 7 ~ 9를 마친 계정 — 대장간 · 태학을 한 번씩 해 봤고 그 말을 다 들었다 */
/** 앞 시나리오의 선물은 다 받았다 */
const EARLIER_GIFTS = Object.fromEntries((['firstWin', 'levelUp', 'firstRaid', 'firstForge'] as const).map((k) => [k, { at: Date.now() - 86_400_000, mail: 0, claimed: true }])) as PlayerProfile['guideGifts'];
const TRIED_WORKSHOPS = GUIDE_IDS.filter((id) => /^(goods\.reset|items\.forged|building\.(forge|academy|farm)|forge\.|academy\.|craft\.|research\.|main\.(market|craft|research)|market\.to(Reset|Forged))/.test(id));
/**
 * 시나리오 11의 도시 — 레벨 · 건물 · 장수 수(그중 S·A급) · 승리 · 자재. 앞 진급의 축하 · 둘러보기 · 선물은 끝났다
 */
const SA = OFFICERS.filter((o) => o.grade === 'S' || o.grade === 'A').map((o) => o.id);
const LOW = OFFICERS.filter((o) => ['B', 'C', 'D'].includes(o.grade)).map((o) => o.id);
const s11City = (p: PlayerProfile, cityLevel: number, buildings: PlayerProfile['buildings'], officers: number, top: number, wins: number, materials: number, ...more: GuideId[]): PlayerProfile => {
  const have = Object.keys(p.roster);
  const haveTop = have.filter((id) => SA.includes(id)).length;
  const base = { ...p, roster: Object.fromEntries(Object.entries(p.roster).filter(([id]) => !SA.includes(id) || haveTop <= top)) } as PlayerProfile;
  const left = Object.keys(base.roster);
  const addTop = SA.filter((id) => !left.includes(id)).slice(0, Math.max(0, top - left.filter((id) => SA.includes(id)).length));
  const addLow = LOW.filter((id) => !left.includes(id)).slice(0, Math.max(0, officers - left.length - addTop.length));
  const lvs = [2, 3, 5, 7, 9].filter((l) => l <= cityLevel);
  return quietRaid(withGarrisons({
    ...own(base, [...addTop, ...addLow], 0), cityLevel, battleWins: wins, materials, grain: 20, grainAt: Date.now(), buildings,
    guideGifts: { ...EARLIER_GIFTS, ...Object.fromEntries((['cityTour', 'cityTour5', 'cityTour7', 'cityTour9'] as const).map((k) => [k, { at: Date.now() - 86_400_000, mail: 0, claimed: true }])) },
    grownTour: { level: cityLevel - 1, ids: [] },
    guide: { seen: [...base.guide!.seen.filter((id) => !/^city\.lv/.test(id) && id !== 'city.ready'), ...lvs.map((l) => `city.lv${l}` as GuideId), 'city.promoted', 'city.gift', 'city.giftGo', 'city.upgraded',
      'upgrade.pick', 'level.gift', 'card.leveled', 'palace.upgrade', 'city.upgrade', 'building.hospital', 'hospital.ward',
      ...GUIDE_IDS.filter((id) => /^(town|raid|wire|grown)\./.test(id)), ...TRIED_WORKSHOPS, ...more] },
  } as PlayerProfile));
};
/** 메인 → 궁궐 → 도시 관리 → 증축 판에서 셋을 골라 증축 → 축하 → 도시 관리의 말 */
const upgradeWalk = async (picks: readonly string[], doneShot = 'done'): Promise<void> => {
  await page.click('.city-hot[data-place="palace"]', { force: true }); await drain(5_000);
  await follow(); await drain(5_000);
  await follow(); await drain(6_000);
  await shot('picker');
  for (const b of picks) await click(`.cty-up-row[data-building="${b}"]`);
  await follow('upgradeConfirm');
  await page.waitForSelector('.cel-back', { timeout: 20_000 });
  await page.waitForTimeout(4_000);
  await shot(doneShot);
  const maxLine = await page.evaluate(() => document.querySelector('[data-field="doneMax"]')?.textContent ?? null);
  if (maxLine) console.log(`   완료 창: ${maxLine}`);
  await stage();
  await drain(8_000);
};
const RUNS: Record<string, () => Promise<void>> = {
  // 시나리오 4 ~ 6 (2026-12-17) — 첫 승리 뒤의 메인에서 첫 도적떼까지
  async growth() {
    const more = OFFICERS.filter((o) => ['B', 'C', 'D'].includes(o.grade)).slice(0, 12).map((o) => o.id);
    // 높은 레벨의 말을 들은 것으로 심으면 Lv2의 말도 함께 들은 것이 된다 — 그것만 되돌린다
    await enter((p) => ({ ...own(p, more, 0), battleWins: 9, materials: 0, guide: { seen: p.guide!.seen.filter((id) => !/^city\.lv/.test(id)) } }) as PlayerProfile);
    await drain(12_000);
    const mail = async (): Promise<void> => { for (let i = 0; i < 6 && (i === 0 || (await page.$('[data-modal="mail"]'))); i++) { await follow(); await shot('mail'); } };
    await mail();
    await drain(5_000);
    if (await page.$('[data-action="toTown"], .city-gate')) problems.push('첫 강화 전에 [마을로]가 있다');
    await follow('growth'); await drain(5_000);
    await follow(); await drain(5_000);
    await follow(); await drain(5_000);
    await shot('picked');
    await follow('upgradeConfirm');
    await stage();
    await drain(8_000);
    await follow('home'); await drain(12_000);
    await mail();
    await drain(5_000);
    await follow('level'); await drain(5_000);
    await follow('officers'); await drain(5_000);
    await follow(); await drain(5_000);
    await shot('card-need');
    await follow('levels'); await drain(5_000);
    await click('.lvp-modal [data-stat]');
    await shot('levelup-stat');
    for (const sel of ['.lvp-modal [data-action="stepNext"]', '.lvu-sec[data-sec="tactic"] button']) if (await page.$(sel)) await click(sel);
    await shot('levelup-ready');
    await click('.lvp-modal [data-action="confirm"]');
    await stage();
    await drain(8_000);
    if (await page.$('.lvp-modal')) { await shot('levelup-after'); await click('[data-action="closeLevelUp"]'); }
    await follow(); await drain(3_000);
    await follow('home'); await drain(6_000);
    await shot('town-open');
    await follow(); await page.waitForTimeout(6_000); await drain(6_000);
    await follow('raid-farm'); await drain(6_000);
    await follow('openGuards'); await drain(5_000);
    await follow('pickGuard'); await drain(5_000);
    await follow(); await page.waitForTimeout(800); await shot('guard-card');
    await page.locator('.ofcard [data-action="cardPick"], .ofcard [data-action="cardAct"], .ofcard .btn.primary').last().click();
    await drain(5_000);
    await follow('guardsBack'); await drain(5_000);
    await follow('raidOpen'); await drain(5_000);
    await follow('raidPrepFight');
    await page.waitForSelector('[data-action="raidOk"]:not([disabled])', { timeout: 60_000 });
    await shot('raid-won');
    await click('[data-action="raidOk"]');
    await drain(8_000);
    await page.waitForSelector('.scr-building-farm:not(.scr-raid-prep)', { timeout: 8_000 });
    await shot('after');
    // 농지를 나오면 곧바로 — 철조망 선물 · 기본값은 「사용」 · 우편함 (2026-12-17 기획자)
    await click('[data-action="home"]');
    await drain(8_000);
    await mail();
    told('city.gift', 'city.giftGo', 'palace.upgrade', 'city.upgrade', 'upgrade.pick', 'city.upgraded', 'city.lv2', 'level.gift', 'main.level', 'palace.level', 'officers.level', 'card.level', 'levelUp.pick', 'card.leveled',
      'town.open', 'town.enter', 'raid.first', 'raid.guard', 'raid.pick', 'raid.ready', 'raid.go', 'raid.auto', 'raid.after', 'wire.gift');
    const end = (await getProfile(uid))!;
    if (end.raidWire !== 3) fail(`철조망 선물을 못 받았다 — ${end.raidWire}`);
    if (end.raid?.status !== 'won' || end.cityLevel !== 2) fail(`서버에 안 남았다 — ${JSON.stringify(end.raid)} · Lv${end.cityLevel}`);
  },
  // 시나리오 7 ~ 9 (2026-12-17) — 철조망 선물까지 받은 마을에서. 10분은 서버 계정의 시작 시각을 당겨 지나가게 한다
  async village() {
    const tactic = academyTopics(1)[0]!;
    const base = upgradeDef(tactic.id)!.base!;
    await enter((p) => {
      const who = Object.keys(p.roster)[0]!;
      const up = applyCityUpgrade({ ...p, battleWins: 9, materials: 999 } as PlayerProfile, Date.now(), ['farm', 'forge', 'academy']);
      const heardIds = ['result.gift', 'city.gift', 'city.giftGo', 'palace.upgrade', 'city.upgrade', 'upgrade.pick', 'city.upgraded', 'city.lv2', 'level.gift', 'main.level', 'palace.level', 'officers.level', 'card.level', 'levelUp.pick', 'card.leveled',
        'town.open', 'town.enter', 'raid.first', 'raid.guard', 'raid.pick', 'raid.ready', 'raid.go', 'raid.auto', 'raid.after', 'wire.gift', 'building.farm'] as GuideId[];
      return quietRaid({ ...heardIds.reduce(markGuideSeen, up), gold: 0,
        roster: { ...up.roster, [who]: { ...up.roster[who]!, level: 2, growth: [{ stat: 'hp', tactics: [base] }] } },
        guideGifts: { firstWin: { at: 1, mail: 1, claimed: true }, levelUp: { at: 1, mail: 2, claimed: true }, firstRaid: { at: 1, mail: 3, claimed: true } } } as unknown as PlayerProfile);
    });
    const study = async (door: string, pending: string): Promise<void> => {
      await follow(door); await drain(6_000);
      await follow('openResearch'); await drain(5_000);
      if (pending === 'forge') { await click('[data-action="deckNext"]'); }
      await follow('startResearch'); await shot(`${pending}-ask`);
      await follow('startYes'); await drain(8_000);
      await shot(`${pending}-started`);
      await follow('home'); await drain(6_000);
    };
    await follow(); await page.waitForTimeout(5_000); await drain(6_000);   // [마을로]
    await study('next-forge', 'forge');
    await study('next-academy', 'academy');
    await follow(); await page.waitForTimeout(5_000); await drain(6_000);   // [궁성으로]
    await follow('market'); await drain(6_000);
    await follow('openGoods'); await drain(6_000);
    await toMain(); await drain(3_000);
    told('town.forge', 'building.forge', 'forge.room', 'forge.started', 'town.academy', 'building.academy', 'academy.room', 'academy.started',
      'town.market', 'main.market', 'market.toReset', 'goods.reset');

    // 첫 제조 · 첫 연구가 끝났다 — 대장간에서 축하, 궁성의 우편, 장터의 그 병기
    heard = [];
    await page.waitForTimeout(2_000);
    await page.goto('about:blank');
    const doneNow = (p: PlayerProfile, k: 'forge' | 'academy'): PlayerProfile => ({ ...p, [k]: { ...p[k], research: { ...p[k]!.research!, startedAt: Date.now() - 3_600_000 } } }) as PlayerProfile;
    await saveProfileTrusted(uid, doneNow((await getProfile(uid))!, 'forge'));
    await page.goto(`${BASE}/?guide=1`, { waitUntil: 'networkidle' });
    await reenter(page);
    await page.waitForTimeout(6_000);
    await page.locator('.city-gate .city-arrow').click({ force: true }); await page.waitForTimeout(6_000);
    await page.click('.city-hot[data-place="forge"]', { force: true });
    await stage(); await drain(8_000);
    await follow('home'); await page.waitForTimeout(3_000);
    if (await page.$('[data-place="academy"]')) { await follow(); await page.waitForTimeout(5_000); }
    await drain(8_000);
    for (let i = 0; i < 6 && (i === 0 || (await page.$('[data-modal="mail"]'))); i++) { await follow(); await shot('mail'); }
    await drain(6_000);
    await follow('craft'); await drain(6_000);
    await follow('openItems'); await drain(6_000);
    await follow('buyItem'); await shot('buy-ask');
    for (let i = 0; i < 20 && !(await page.$('[data-modal="bought"]')); i++) { await page.waitForTimeout(400); await page.evaluate(() => document.querySelector<HTMLElement>('[data-action="confirmOk"]')?.click()); }
    for (let i = 0; i < 20 && (await page.$('[data-modal="bought"]')); i++) { await page.waitForTimeout(700); await page.evaluate(() => document.querySelector<HTMLElement>('[data-modal="bought"] [data-action="boughtClose"], [data-modal="bought"] .cel-hit')?.click()); }
    await drain(5_000);
    told('forge.first', 'craft.gift', 'main.craft', 'market.toForged', 'items.forged', 'market.bought');
    const weapon = (await getProfile(uid))!.forge!.done[0]!.items[0]!;
    if (!(await getProfile(uid))!.marketOwned?.[weapon]) fail(`만든 병기를 안 샀다 — ${JSON.stringify((await getProfile(uid))!.marketOwned)}`);

    heard = [];
    await page.waitForTimeout(2_000);
    await page.goto('about:blank');
    await saveProfileTrusted(uid, doneNow((['storage.item', 'storage.pick', 'storage.given', 'storage.revoked', 'main.items', 'officers.items', 'card.items', 'held.pick', 'card.itemHeld', 'held.revoke', 'items.end'] as GuideId[]).reduce(markGuideSeen, (await getProfile(uid))!), 'academy'));
    await page.goto(`${BASE}/?guide=1`, { waitUntil: 'networkidle' });
    await reenter(page);
    await page.waitForTimeout(6_000);
    await page.locator('.city-gate .city-arrow').click({ force: true }); await page.waitForTimeout(6_000);
    await page.click('.city-hot[data-place="academy"]', { force: true });
    await stage(); await drain(3_000);
    await toMain(); await drain(8_000);
    await follow(); await page.waitForTimeout(5_000); await drain(6_000);
    await follow('research'); await drain(6_000);
    await follow('officers'); await drain(6_000);
    await follow(); await drain(6_000);
    await shot('card-research');
    told('research.done', 'main.research', 'officers.research', 'card.research');
  },
  // 첫 연구가 끝났는데 그 책략을 익힌 장수가 없다 — 문관 대신 학사가 태학에서 한마디
  async nobody() {
    const tactic = academyTopics(1)[0]!;
    await enter((p) => {
      const heardIds = ['city.lv2', 'town.open', 'town.enter', 'town.forge', 'town.academy', 'town.market', 'building.farm', 'building.forge', 'building.academy', 'academy.room', 'academy.started'] as GuideId[];
      const up = applyCityUpgrade({ ...p, battleWins: 9, materials: 999 } as PlayerProfile, Date.now(), ['farm', 'forge', 'academy']);
      return quietRaid({ ...heardIds.reduce(markGuideSeen, up), academy: { done: [], research: { level: 1, tactic: tactic.id, startedAt: Date.now() - 3_600_000 } },
        guideGifts: { firstWin: { at: 1, mail: 1, claimed: true }, levelUp: { at: 1, mail: 2, claimed: true }, firstRaid: { at: 1, mail: 3, claimed: true } } } as unknown as PlayerProfile);
    });
    await page.waitForTimeout(3_000);
    await page.locator('.city-gate .city-arrow').click({ force: true }); await page.waitForTimeout(6_000);
    await page.click('.city-hot[data-place="academy"]', { force: true });
    await stage(); await drain(8_000);
    if (!heard.includes('academy.nobody')) fail(`학사가 말하지 않았다 — ${heard.join(' · ')}`);
    if (heard.includes('research.done')) fail('익힌 장수가 없는데 문관이 축하했다');
  },
  async policy() {
    await enter((p) => {
      const g = quietRaid(withGarrisons({ ...p, grain: 20, grainAt: Date.now() }));
      const def = g.squads.find((s) => s.role === 'defense')!;
      // 고유기술 장수(S · A급)를 수성군에 — 고유기술 판이 열린 말을 본다. `NO_SKILL=1`이면 안 넣고, `NO_TACTIC=1`이면 Lv2 장수를 공격대에만 둬 「넣으시면 열립니다」
      const has = (id: string): boolean => !!OFFICERS.find((o) => o.id === id)?.uniqueSkill;
      const atk = g.squads.find((s) => s.role === 'attack')!;
      const from = atk.picks.find((x) => has(x.officer));
      if (!process.env['NO_SKILL'] && from && !def.picks.some((x) => has(x.officer))) [from.officer, def.picks[0]!.officer] = [def.picks[0]!.officer, from.officer];
      const who = (process.env['NO_TACTIC'] ? atk : def).picks[0]!.officer;
      return setSquadPolicy({ ...g, roster: { ...g.roster, [who]: { ...g.roster[who]!, level: 2, growth: [{ stat: 'hp', tactics: [upgradeDef(academyTopics(1)[0]!.id)!.base!] }] } } } as unknown as PlayerProfile, def.id, { stances: effectivePolicy(g, def).stances });
    });
    await page.click('.city-hot[data-place="barracks"]', { force: true });
    await drain(6_000);
    await follow('prepare'); await drain(6_000);
    await follow(); await drain(6_000);
    await follow('saveSquad');
    await follow('saveToDeploy'); await page.waitForTimeout(800);
    await follow('deploySave');
    await follow('policyOpen'); await drain(6_000);
    await follow('policyTurnNext'); await drain(6_000);
    await follow('policyTurnNext'); await drain(6_000);
    await shot('policy-end');
    if (await page.$('[data-action="policyTurnNext"][data-guide-cue]')) problems.push('다 들었는데 꺾쇠가 아직 빛난다');
    told('barracks.policy', 'squads.policy', 'squadEdit.policy', 'garrison.more', 'garrison.tactic', 'garrison.skill');
  },
  async injury() {
    await enter((p) => ({ ...p, roster: Object.fromEntries(Object.entries(p.roster).map(([k, v], i) => [k, i === 0 ? { ...v, injuredAt: Date.now() - 1_000, wounds: { overkill: true } } : v])) }) as PlayerProfile);
    await drain(5_000);
    told('main.injury');
  },
  async emperor() {
    await enter((p) => p);
    await recruit((p) => own(p, ['heon-je'], 0));
    await drain(5_000);
    await follow('home');
    await drain(5_000);
    await follow('emperor');
    await drain();
    await follow('officers');
    await drain(4_000);
    await follow();
    await drain(4_000);
    await shot('emperor-card');
    told('merc.emperor', 'emperor', 'palace.emperor', 'officers.emperor', 'card.emperor');
  },
  async register() {
    await enter((p) => p);
    await recruit((p) => own(p, [cardOnly.slots[0]!.id]));
    await drain(5_000);
    await follow('home');
    await drain(5_000);
    await follow('register');
    await drain(15_000);
    await follow('collection');
    await drain(5_000);
    await click('.clx-row[data-beckon]');
    await drain(4_000);
    await click('[data-action="closeCollection"]');
    await drain(4_000);
    told('merc.register', 'main.register', 'board.collection', 'collection.register', 'collection.cardRegister', 'collection.registerEnd');
  },
  async complete() {
    const before = (p: PlayerProfile): PlayerProfile => ['merc.register', 'main.register', 'board.collection', 'collection.register', 'collection.cardRegister', 'collection.registerEnd'].reduce((q, id) => markGuideSeen(q, id as GuideId), p);
    await enter(before);
    await recruit((p) => own(p, cardOnly.slots.map((s) => s.id)));
    await drain(5_000);
    await follow('home');
    await drain(5_000);
    await follow('complete');
    await drain(15_000);
    await follow('collection');
    await drain(5_000);
    await click('.clx-row[data-beckon="complete"]');
    await drain(4_000);
    await click('[data-action="closeCollection"]');
    await drain(4_000);
    told('merc.complete', 'main.complete', 'board.complete', 'collection.complete', 'collection.cardComplete', 'collection.completeEnd');
  },
  async items() {
    await enter((p) => p);
    await shop('openItems');
    await drain();
    if (heard.length) fail(`사기 전에 안내가 섰다 — ${heard.join()}`);
    await page.locator('[data-action="buyItem"]:not([disabled]):not([data-locked])').first().click();
    for (let i = 0; i < 20 && !(await page.$('[data-modal="bought"]')); i++) { await page.waitForTimeout(400); await page.evaluate(() => document.querySelector<HTMLElement>('[data-action="confirmOk"]')?.click()); }
    for (let i = 0; i < 20 && (await page.$('[data-modal="bought"]')); i++) { await page.waitForTimeout(700); await page.evaluate(() => document.querySelector<HTMLElement>('[data-modal="bought"] [data-action="boughtClose"], [data-modal="bought"] .cel-hit')?.click()); }
    await drain(5_000);
    await follow('openStorage');
    await drain(4_000);
    await follow('giveItem');
    await drain(4_000);
    await follow('directPick');
    if (await page.$('.ofcard')) await page.locator('.ofcard .btn.primary').last().click();
    await page.waitForTimeout(600);
    if (await page.$('[data-action="confirmOk"]')) { await shot('give-ask'); await follow('confirmOk'); }
    await drain(4_000);
    await follow('revokeItem');
    await shot('revoke-ask');
    await follow('confirmOk');
    await drain(4_000);
    await follow('home');
    await drain(5_000);
    await follow('items');
    await drain();
    await follow('officers');
    await drain(4_000);
    await follow();
    await drain(4_000);
    await follow('heldOpen');
    await drain(4_000);
    await follow();          // 빈 아이템 칸
    await shot('held-picked');
    for (let i = 0; i < 3 && (await page.$('[data-modal="heldPick"]')); i++) await follow('held');
    await drain(4_000);
    await follow('heldOpen');
    await drain(4_000);
    await follow('heldRevoke');
    for (let i = 0; i < 3 && (await page.$('[data-modal="heldPick"]')); i++) await follow('held');
    await drain(4_000);
    told('market.bought', 'storage.item', 'storage.pick', 'storage.given', 'storage.revoked', 'main.items', 'officers.items', 'card.items',
      'held.pick', 'card.itemHeld', 'held.revoke', 'items.end');
    await page.waitForTimeout(1_500);
    const left = (await getProfile(uid))!;
    if (Object.values(left.marketCarry ?? {}).some(Boolean)) fail('회수했는데 서버에는 들려 있다');
  },
  // 시나리오 10 (2026-12-18 기획자) — 둘째 증축 · 진급 · 새로 커진 곳 둘러보기 · 첫 병원
  async lv3() {
    const more = OFFICERS.filter((o) => ['B', 'C', 'D'].includes(o.grade)).slice(0, 16).map((o) => o.id);
    await enter((p) => quietRaid(withGarrisons({
      ...own(p, more, 0), cityLevel: 2, battleWins: 9, materials: 40, grain: 20, grainAt: Date.now(),
      guideGifts: EARLIER_GIFTS,
      buildings: { ...p.buildings, academy: 1, farm: 1, forge: 1 },
      // 앞의 증축에서 들은 것 — 「채비가 끝났다」는 증축마다 다시 듣는다
      // 높은 레벨의 진급을 들은 것으로 심으면 Lv3의 진급도 들은 것이 된다 — 진급 줄은 비운다
      guide: { seen: [...p.guide!.seen.filter((id) => id !== 'city.ready' && !/^city\.lv/.test(id)), 'city.gift', 'city.giftGo', 'city.upgraded', 'city.lv2', 'upgrade.pick', 'level.gift', 'card.leveled',
        ...GUIDE_IDS.filter((id) => /^(town|raid|wire)\./.test(id)), ...TRIED_WORKSHOPS] },
    } as PlayerProfile)));
    await drain(8_000);
    await page.click('.city-hot[data-place="palace"]', { force: true }); await drain(5_000);   // 궁궐 → [도시 관리]
    await follow(); await drain(5_000);           // 도시 관리 → [증축]
    await follow();
    await drain(6_000);           // 증축 판 — 궁궐이 정해져 있다
    await shot('picker');
    for (const b of ['barracks', 'hospital']) await click(`.cty-up-row[data-building="${b}"]`);
    await shot('picked');
    await follow('upgradeConfirm');
    await stage();
    await drain(8_000);                           // 진급은 메인에서
    await shot('promoted-cue');
    await follow('home'); await page.waitForSelector('.scr-main'); await drain(12_000);
    await shot('main-lv3');
    const tier = await page.evaluate(() => document.querySelector<HTMLImageElement>('.stw img')?.getAttribute('src') ?? null);
    console.log(`   옷: ${tier}`);
    // 커진 곳 — 궁궐 · 병영 · 병원
    await page.click('.city-hot[data-place="palace"]', { force: true }); await drain(6_000); await toMain(); await drain(3_000);
    await page.click('.city-hot[data-place="barracks"]', { force: true }); await drain(6_000); await toMain(); await drain(3_000);
    await page.locator('.city-gate .city-arrow').click({ force: true }); await page.waitForTimeout(6_000); await drain(3_000);
    await page.click('.city-hot[data-place="hospital"]', { force: true }); await drain(6_000);
    await follow('admit'); await drain(6_000);
    await shot('ward');
    await click('[data-action="admitBack"]'); await toMain();
    await drain(12_000);
    const mail = async (): Promise<void> => { for (let i = 0; i < 6 && (i === 0 || (await page.$('[data-modal="mail"]'))); i++) { await follow(); await shot('mail'); } };
    await mail();
    told('city.ready', 'palace.upgrade', 'city.upgrade', 'upgrade.palace', 'city.promoted', 'city.lv3', 'grown.palace', 'grown.barracks', 'building.hospital', 'hospital.ward', 'grown.gift');
    const end = (await getProfile(uid))!;
    if (end.cityLevel !== 3) fail(`도시가 Lv${end.cityLevel}`);
    if (!end.guideGifts?.cityTour?.claimed) fail('둘러보기 선물(자재 10)을 못 받았다');
  },
  // 커진 곳 나머지 — 장터 · 태학 · 농지 · 대장간 (증축을 그쪽으로 고른 도시)
  async lv3b() {
    await enter((p) => quietRaid(withGarrisons({
      ...p, cityLevel: 3, grain: 20, grainAt: Date.now(),
      guideGifts: EARLIER_GIFTS,
      buildings: { ...p.buildings, palace: 2, market: 2, academy: 2, farm: 2, forge: 2 },
      guide: { seen: [...p.guide!.seen, 'city.promoted', 'city.lv3', 'city.lv2', 'city.gift', 'city.upgraded', 'upgrade.pick', 'card.leveled', 'grown.palace',
        ...GUIDE_IDS.filter((id) => /^(town|raid|wire)\./.test(id)), ...TRIED_WORKSHOPS] },
    } as PlayerProfile)));
    await drain(5_000);
    for (const place of ['market', 'academy', 'farm', 'forge']) {
      if (place === 'academy') { await page.locator('.city-gate .city-arrow').click({ force: true }); await page.waitForTimeout(6_000); await drain(3_000); }
      await page.click(`.city-hot[data-place="${place}"]`, { force: true }); await drain(6_000); await shot(`grown-${place}`); await toMain(); await drain(place === 'forge' ? 12_000 : 3_000);
    }
    told('grown.market', 'grown.academy', 'grown.farm', 'grown.forge', 'grown.gift');
  },

  // 진급 Lv5 — 증축이 적은 커진 곳(궁궐 · 병원 · 대장간), 이미 있던 병원이 커졌다 · 상은 철조망 10 (2026-12-18 기획자)
  async lv5() {
    await enter((p) => quietRaid(withGarrisons({
      ...p, cityLevel: 5, grain: 20, grainAt: Date.now(), guideGifts: EARLIER_GIFTS,
      buildings: { ...p.buildings, palace: 3, barracks: 2, market: 2, academy: 2, farm: 2, forge: 2, hospital: 2 },
      grownTour: { level: 5, ids: ['palace', 'hospital', 'forge'] },
      guide: { seen: [...p.guide!.seen.filter((id) => !/^city\.lv[5-9]/.test(id)), 'city.promoted', 'city.lv3', 'city.lv2', 'city.gift', 'city.upgraded', 'upgrade.pick', 'card.leveled',
        'building.hospital', 'hospital.ward', ...GUIDE_IDS.filter((id) => /^(town|raid|wire)\./.test(id)), ...TRIED_WORKSHOPS] },
    } as PlayerProfile)));
    await drain(12_000);
    await page.click('.city-hot[data-place="palace"]', { force: true }); await drain(6_000); await toMain(); await drain(3_000);
    await page.locator('.city-gate .city-arrow').click({ force: true }); await page.waitForTimeout(6_000); await drain(3_000);
    for (const place of ['hospital', 'forge']) { await page.click(`.city-hot[data-place="${place}"]`, { force: true }); await drain(6_000); await shot(`lv5-${place}`); await toMain(); await drain(place === 'forge' ? 12_000 : 3_000); }
    const mail = async (): Promise<void> => { for (let i = 0; i < 6 && (i === 0 || (await page.$('[data-modal="mail"]'))); i++) { await follow(); await shot('lv5-mail'); } };
    await mail();
    told('city.lv5', 'grown.palace', 'grown.hospital', 'grown.forge', 'grown.gift');
    const end = (await getProfile(uid))!;
    if (!end.guideGifts?.cityTour5?.claimed) fail('Lv5 둘러보기 선물을 못 받았다');
    if ((end.raidWire ?? 0) < 10) fail(`철조망 ${end.raidWire}`);
  },
  // ── 시나리오 11 (2026-12-18 기획자) — 셋째 증축 · 막힌 조건 · 최고 레벨 건물 · 마지막 증축 · 황궁 ──
  async lv4() {
    await enter((p) => s11City(p, 3, { palace: 2, barracks: 2, market: 1, academy: 1, farm: 1, forge: 1, hospital: 1 }, 40, 5, 12, 30));
    await drain(8_000);
    await upgradeWalk(['market', 'farm', 'forge']);
    told('city.ready', 'upgrade.free', 'city.grew');
    if ((await getProfile(uid))!.cityLevel !== 4) fail('Lv4가 안 됐다');
  },
  async blocked() {
    await enter((p) => s11City(p, 4, { palace: 3, barracks: 2, market: 2, academy: 2, farm: 2, forge: 2, hospital: 1 }, 45, 3, 25, 0));
    await drain(5_000);
    // 막힌 까닭이 먼저, 스타트업 패키지 권유(하루 한 번)는 그 말을 들은 뒤 다음 방문부터 (2027-01-01 기획자)
    for (let i = 0; i < 2; i++) {
      await page.click('.city-hot[data-place="palace"]', { force: true }); await drain(3_000);
      await click('[data-action="city"]');
      const offer = '.stw[data-say="starterOffer"]';
      if (i === 1) {
        await page.waitForSelector(`${offer}[data-phase="in"]`, { timeout: 6_000 }).catch(() => fail('둘째 방문에 패키지 권유가 안 섰다'));
        await page.waitForTimeout(1_500); await shot('blocked-offer');
        await page.click(`${offer} [data-action="guideNext"]`, { force: true });
      }
      await drain(6_000); await shot(`blocked-${i}`);
      if (i === 0) {
        if (heard.join() !== 'city.needTop') fail(`첫 방문에 들은 것 ${heard.join(' · ') || '없음'}`);
        if (await page.$(offer)) fail('막힌 까닭을 처음 들은 방문에 패키지 권유가 섰다');
      }
      await toMain(); await drain(3_000);
    }
    told('city.needTop', 'city.needMaterials');
  },
  async maxed() {
    // 농지가 이번 증축으로 Lv5 — 완료 창의 한 줄 · 빛나는 배지, 마을의 농지에서 그 뜻
    await enter((p) => s11City(p, 5, { palace: 3, barracks: 2, market: 2, academy: 2, farm: 4, forge: 2, hospital: 2 }, 65, 8, 35, 40));
    await drain(8_000);
    await upgradeWalk(['farm', 'market', 'academy'], 'done-max');
    await toMain(); await drain(3_000);
    await page.locator('.city-gate .city-arrow').click({ force: true }); await page.waitForTimeout(6_000); await drain(3_000);
    await page.click('.city-hot[data-place="farm"]', { force: true }); await drain(6_000); await shot('max-farm');
    told('city.ready', 'city.grew', 'max.farm');
  },
  async maxedPick() {
    // 다 지은 건물이 있는 증축 판 — 궁궐이 정해진 진급(Lv7)이라 그 말은 들었다
    await enter((p) => s11City(p, 6, { palace: 3, barracks: 3, market: 3, academy: 3, farm: 5, forge: 2, hospital: 2 }, 85, 10, 45, 40, 'upgrade.palace', 'max.farm'));
    await drain(8_000);
    await page.click('.city-hot[data-place="palace"]', { force: true }); await drain(5_000);
    await follow(); await drain(5_000);
    await follow(); await drain(6_000); await shot('picker-maxed');
    told('city.ready', 'upgrade.maxed');
  },
  async lv10() {
    await enter((p) => s11City(p, 9, { palace: 5, barracks: 4, market: 4, academy: 4, farm: 4, forge: 3, hospital: 3 }, 145, 16, 110, 60, 'max.palace'));
    await drain(8_000);
    await upgradeWalk(['barracks', 'market', 'academy'], 'done-lv10');
    await toMain(); await drain(3_000);
    await page.click('.city-hot[data-place="barracks"]', { force: true }); await drain(6_000); await shot('max-barracks'); await toMain(); await drain(3_000);
    await page.click('.city-hot[data-place="palace"]', { force: true }); await drain(3_000);
    await click('[data-action="city"]'); await drain(6_000);
    told('city.ready', 'upgrade.last', 'upgrade.maxed', 'city.top', 'max.barracks', 'city.noEmperor');
  },
  async lv11() {
    const emperor = OFFICERS.find((o) => o.grade === 'E')!.id;
    await enter((p) => {
      const c = s11City(p, 10, { palace: 5, barracks: 5, market: 5, academy: 5, farm: 4, forge: 4, hospital: 4 }, 145, 16, 110, 60,
        'max.palace', 'max.barracks', 'max.market', 'max.academy', 'city.top', 'emperor', 'merc.emperor', 'palace.emperor', 'officers.emperor', 'card.emperor');
      return own(c, [emperor], 0);
    });
    await drain(8_000);
    await page.click('.city-hot[data-place="palace"]', { force: true }); await drain(5_000);
    await follow(); await drain(5_000);
    await follow(); await drain(6_000); await shot('picker-top');
    await follow('upgradeConfirm');
    await stage();
    await drain(8_000);
    await follow('home'); await page.waitForSelector('.scr-main'); await drain(14_000);
    await shot('main-lv11');
    await page.locator('.city-gate .city-arrow').click({ force: true }); await page.waitForTimeout(6_000); await drain(3_000);
    for (const place of ['farm', 'forge', 'hospital']) {
      await page.click(`.city-hot[data-place="${place}"]`, { force: true }); await drain(6_000); await shot(`lv11-${place}`); await toMain(); await drain(place === 'hospital' ? 12_000 : 3_000);
    }
    const mail = async (): Promise<void> => { for (let i = 0; i < 6 && (i === 0 || (await page.$('[data-modal="mail"]'))); i++) { await follow(); await shot('lv11-mail'); } };
    await mail();
    told('city.readyTop', 'upgrade.top', 'city.crowned', 'city.lv11', 'max.farm', 'max.forge', 'max.hospital', 'grown.gift');
    const end = (await getProfile(uid))!;
    if (end.cityLevel !== 11) fail(`도시가 Lv${end.cityLevel}`);
    if (!end.guideGifts?.cityTour11?.claimed) fail('황궁 둘러보기 선물을 못 받았다');
    // 나라의 상 = 헌제의 장수 카드 한 장(2026-12-18 기획자) — 심을 때 0장
    if ((end.cards[emperor] ?? 0) !== 1) fail(`헌제 카드 ${end.cards[emperor] ?? 0}장`);
    console.log(`   헌제 카드: ${end.cards[emperor]}장`);
  },
  // 하루 첫 승리의 전투 아이템 (2026-12-18 기획자) — 이기면 우편(기한 하루), 같은 날 둘째 승리는 없음, 보관함이 차면 못 받는다
  async daily() {
    const cap = (p: PlayerProfile): number => marketCapacity(p);
    await enter((p) => quietRaid(withGarrisons({ ...p, cityLevel: 3, grain: 20, grainAt: Date.now(), guideGifts: EARLIER_GIFTS,
      marketOwned: { 'tang-yak': cap(p) }, marketBoughtAt: { 'tang-yak': Array(cap(p)).fill(Date.now()) },
      guide: { seen: [...GUIDE_IDS] } } as PlayerProfile)));
    const win = { result: 'win' as const, opponent: 'siege' as const, picks: [], power: { mine: 100, theirs: 100 }, at: Date.now() };
    for (let i = 0; i < 2; i++) { const r = await settleOutcome(uid, { ...win, at: Date.now() }, 7 + i); if (!r.ok) fail(`정산 ${r.reason}`); }
    const rows = (await pool.query<{ rewards: unknown; ttl: number }>(
      "select rewards, extract(epoch from (expires_at - sent_at)) * 1000 as ttl from mail where target_uid = $1 and sent_by = 'daily:win'", [uid])).rows;
    if (rows.length !== 1) fail(`하루 첫 승리 우편 ${rows.length}통`);
    if (Math.abs(Number(rows[0]!.ttl) - DAILY_WIN_MAIL_TTL_MS) > 1_000) fail(`기한 ${rows[0]!.ttl}`);
    console.log(`   보상: ${JSON.stringify(rows[0]!.rewards)}`);
    // 우편 목록은 화면을 옮기면 다시 읽는다 — 궁궐에 들렀다 온다
    await page.click('.city-hot[data-place="palace"]', { force: true }); await drain(3_000); await toMain(); await drain(3_000);
    await click('[data-action="mail"]'); await page.waitForTimeout(1_500);
    await click('[data-modal="mail"] .mail-row'); await page.waitForTimeout(800); await shot('daily-open');
    await click('[data-action="mailClaim"]'); await page.waitForTimeout(1_500); await shot('daily-full');
    const said = await page.evaluate(() => document.querySelector('.stw[data-say="mailError"]')?.textContent ?? '');
    console.log(`   말: ${said}`);
    if (!said) fail('보관함이 찼는데 말이 없다');
    if ((await getProfile(uid))!.marketOwned?.['tang-yak'] !== cap((await getProfile(uid))!)) fail('찼는데 받았다');
  },

  // 총정리의 빈자리 (2026-12-18 기획자) — 하루 첫 승리의 상 · 잉여 카드(메인 → 장터 → 용병 시장) · 새 S급
  async gapsMain() {
    const sNew = S_TUTORIAL_OFFICERS.find((o) => !(o in clean.roster))!;
    await enter((p) => quietRaid(withGarrisons({ ...own(p, [sNew], 0), cityLevel: 3, grain: 20, grainAt: Date.now(), guideGifts: EARLIER_GIFTS,
      dailyWinDay: '2026-12-18', surplusCards: surplusCost('A') } as PlayerProfile)), true);
    await drain(6_000);
    await shot('main-after');
    await follow('surplus'); await drain(5_000);
    await follow('Merc'); await drain(5_000);
    told('main.dailyWin', 'main.surplus', 'main.sTutorial', 'market.toSurplus', 'merc.surplus');
  },
  // 장수 상세 — 최고 레벨 · 도시 레벨에 막힘
  async cardGaps() {
    const ids = Object.keys(clean.roster);
    const [maxId, capId] = [ids[0]!, ids[1]!];
    const all = GUIDE_IDS.filter((g) => g !== 'card.maxed');
    // 레벨은 진짜 레벨업으로(성장 스택이 레벨과 짝이어야 되접기가 안 깎는다) — 잠깐 도시 Lv10에서 올리고 Lv3으로
    const raise = (p: PlayerProfile, id: string, to: number): PlayerProfile => {
      let q = { ...p, cityLevel: 10 } as PlayerProfile;
      for (let lv = 1; lv < to; lv++) {
        q = { ...q, cards: { ...q.cards, [id]: (q.cards[id as keyof typeof q.cards] ?? 0) + cardsToLevelUp(lv)! } } as PlayerProfile;
        q = applyLevelUp(q, id as never, 'hp', 'support');
      }
      return { ...q, cityLevel: p.cityLevel } as PlayerProfile;
    };
    await enter((p) => {
      const base = { ...p, cityLevel: 3, guideGifts: EARLIER_GIFTS, guide: { seen: all } } as PlayerProfile;
      const up = raise(raise(base, maxId, 9), capId, 3);
      return quietRaid(withGarrisons({ ...up, cards: { ...up.cards, [capId]: 99 } } as PlayerProfile));
    });
    await page.click('.city-hot[data-place="palace"]', { force: true }); await drain(4_000);
    await click('[data-action="officers"]'); await drain(4_000);
    for (const id of [maxId, capId]) {
      for (let i = 0; i < 8 && !(await page.$(`.ofc-row[data-officer="${id}"]`)); i++) { await click('[data-action="nextPage"]'); }
      for (let i = 0; i < 8 && !(await page.$(`.ofc-row[data-officer="${id}"]`)); i++) { await click('[data-action="prevPage"]'); }
      await page.locator(`.ofc-row[data-officer="${id}"]`).first().click({ timeout: 10_000 }); await page.waitForTimeout(1_500); if (id === capId) { await shot('capped-say'); if (!(await page.$('.stw[data-say]'))) problems.push('도시 레벨에 막힌 장수인데 내관의 말이 없다'); } await drain(5_000);
      await page.locator('[data-action="closeCard"]').first().click({ force: true }).catch(() => undefined); await page.waitForTimeout(1_000);
    }
    told('card.maxed');
  },
  // 도적단에게 처음 빼앗겼다 — 농지에서 농부가
  async looted() {
    await enter((p) => withGarrisons({ ...p, cityLevel: 3, grain: 14, grainAt: Date.now(), guideGifts: EARLIER_GIFTS,
      guide: { seen: GUIDE_IDS.filter((g) => g !== 'raid.looted') },
      buildings: { ...p.buildings, farm: 1 },
      raid: { day: raidDay(Date.now()), bandits: 1, spawnedAt: Date.now() - 3_600_000, grainAtSpawn: 20, status: 'surrendered', loot: 6, settledAt: Date.now() - 3_000_000 } } as PlayerProfile));
    for (let i = 0; i < 4 && (await page.$('[data-action="raidOk"]')); i++) { await click('[data-action="raidOk"]'); }
    await drain(3_000);
    await page.locator('.city-gate .city-arrow').click({ force: true }); await page.waitForTimeout(6_000); await drain(3_000);
    for (let i = 0; i < 4 && (await page.$('[data-action="raidOk"]')); i++) { await click('[data-action="raidOk"]'); }
    await page.click('.city-hot[data-place="farm"]', { force: true }); await page.waitForTimeout(1_500);
    heard = [];
    await drain(6_000);
    told('raid.looted');
  },
  // 공성전 목록의 첫 말 — 기획자가 화면을 한 번 더 보고 싶다고 (2026-12-18)
  async siege() {
    await enter((p) => quietRaid(withGarrisons({ ...p, grain: 20, grainAt: Date.now() })));
    await page.click('.city-hot[data-place="barracks"]', { force: true }); await drain(3_000);
    await click('[data-action="prepare"]'); await drain(3_000);
    await click('[data-action="march"]'); await page.waitForTimeout(2_500); await drain(3_000);
    heard = [];
    await click('[data-action="nextPage"]'); await page.waitForTimeout(2_500);
    await drain(6_000);
    told('siege.intro');
  },
  async defeat() {
    await enter((p) => quietRaid(withGarrisons({ ...p, grain: 20 })));
    await page.click('.city-hot[data-place="barracks"]', { force: true });
    await click('[data-action="prepare"]');
    await click('[data-action="march"]');
    await click('[data-action="openFoe"]');
    await click('[data-action="foeReady"]');
    await page.waitForFunction(() => !!(window as any).__battle?.scene?.debugPlayback, null, { timeout: 60_000 });
    for (let i = 0; i < 80; i++) {
      const f = await page.evaluate(() => { const b = (window as any).__battle.scene.debugPlayback; if (b.phase === 'awaitingInput') b.submit({ t: 'surrender' }); return b.phase as string; }).catch(() => 'gone');
      if (f === 'finished' || f === 'gone' || await page.$('.brs-frame')) break;
      if (i === 3) await page.evaluate(() => document.querySelector<HTMLElement>('[data-action="deployReady"], [data-action="begin"], [data-action="scoutDone"]')?.click());
      await page.waitForTimeout(1_500);
    }
    await page.waitForSelector('.brs-frame', { timeout: 60_000 });
    for (let i = 0; i < 25 && !(await page.$('.scr-main')); i++) {
      await page.evaluate(() => (document.querySelector<HTMLElement>('.cel-back[data-phase="show"] .cel-hit') ?? document.querySelector<HTMLElement>('.brs-frame:not([data-last="1"]) [data-action="next"]')
        ?? document.querySelector<HTMLElement>('[data-action="home"]'))?.click());
      await page.waitForTimeout(1_000);
    }
    await drain(8_000);
    told('main.defeat');
  },
  async grain() {
    await enter((p) => quietRaid(withGarrisons({ ...p, grain: 0, grainAt: Date.now() })));
    await page.click('.city-hot[data-place="barracks"]', { force: true });
    await drain(5_000);
    if (await page.$('[data-say="lowGrain"]')) problems.push('석 장을 말한 방문에 옛 한 줄이 또 섰다');
    await toMain();
    await shop('openGoods');
    await drain(5_000);
    told('grain.short', 'goods.grain');
    // 다음부터는 한 줄
    await toMain();
    await page.click('.city-hot[data-place="barracks"]', { force: true });
    await page.waitForSelector('[data-say="lowGrain"][data-phase="in"]', { timeout: 6_000 }).catch(() => fail('둘째 방문에 한 줄이 안 선다'));
  },
  async defense() {
    await pool.query('delete from defense_log where defender_id = $1', [uid]);
    for (const [i, winner] of (['P2', 'P1'] as const).entries()) {
      await pool.query(
        `insert into defense_log (defender_id, attacker_city, seed, winner, reason, attacker_power, defender_power, defender_squad, replay, rules_version, at, seen_at, attacker_size)
         values ($1,$2,5,$3,'settled',$4,612,'수성군','{}',$6, now() - make_interval(hours => $5), null, 5)`,
        [uid, ['낙양', '건업'][i], winner, 840 - i * 30, 1 + i * 5, i === 0 || process.env['NO_EYE'] ? 'old' : REPLAY_VERSION]);   // 첫 줄은 다시 볼 수 없는 판 — 눈 단추는 둘째 줄의 것을 가리킨다. `NO_EYE=1`이면 둘 다 못 보고, 눈을 말하는 장이 빠진다
    }
    await enter((p) => quietRaid(withGarrisons({ ...p, grain: 20 })));
    await drain(6_000);
    // 적 840 · 810 대 우리 612 — 첫 판은 훨씬 강한 군대를 막아 냈고, 막아 낸 상도 말한다
    if (heard.join() !== 'main.defense') fail(`메인의 말이 다르다 — ${heard.join()}`);
    await follow('defense');
    await drain(5_000);
    told('main.defense', 'defense.list');
    await click('[data-action="defenseClose"]');
    if (await page.$('[data-action="defense"][data-guide-cue]')) problems.push('다 들었는데 방패 단추가 아직 빛난다');
  },
  async war() {
    foe ??= await signUp(`guide-opt-foe-${randomUUID()}@samchess.test`);
    await saveProfileTrusted(foe, quietRaid(withGarrisons({ ...clean, cityName: `선전성${Math.floor(Math.random() * 90_000 + 10_000)}`, grain: 20, grainAt: Date.now() })));
    await enter((p) => quietRaid(withGarrisons({ ...p, grain: 20, grainAt: Date.now() })));
    await page.waitForTimeout(3_000);
    const sent = await declareWarAction(foe, uid);
    if (!sent.ok) fail(`못 걸었다 — ${JSON.stringify(sent)}`);
    await drain(45_000);
    if (heard.join() !== 'war.call') fail(`부름이 다르다 — ${heard.join()}`);
    await click('[data-action="warGo"]');
    await drain(5_000);
    told('war.call', 'war.inbox');
    await click('[data-action="warDecline"]');
  },
  async dup() {
    // 컬렉션의 길이 먼저라 그쪽은 들은 것으로
    await enter((p) => (['collection.cardRegister', 'collection.registerEnd', 'collection.cardComplete', 'collection.completeEnd'] as const).reduce<PlayerProfile>(markGuideSeen, p));
    // 나올 수 있는 장수를 다 거느리게 심으면 무엇이 나와도 「이미 거느린 장수」다 — 자리는 하나 남긴다
    const many = OFFICERS.filter((o) => ['S', 'A', 'B'].includes(o.grade)).map((o) => o.id);
    await recruit((p) => ({ ...own(p, many, 0), buildings: { ...p.buildings, palace: 5 } }) as PlayerProfile);
    await drain(6_000);
    told('merc.dup');
  },
  async full() {
    const fill = (p: PlayerProfile): PlayerProfile =>
      own(p, OFFICERS.filter((o) => o.grade !== 'E' && !(o.id in p.roster)).slice(0, poolCap(p) - Object.keys(p.roster).length).map((o) => o.id), 0);
    await enter(fill);
    await shop('openMerc');
    await drain(5_000);
    await follow('home');
    await drain(5_000);
    await follow('full');
    await drain(5_000);
    await follow('city');
    await drain(5_000);
    told('merc.full', 'main.full', 'palace.full', 'city.full');
  },
};

let code = 0;
try {
  await saveProfileTrusted(uid, clean);
  await page.goto(`${BASE}/?guide=1`, { waitUntil: 'networkidle' });
  await page.evaluate((l) => { localStorage.clear(); localStorage.setItem('samchess.lang', l); }, LANG);
  await page.reload({ waitUntil: 'networkidle' });
  await page.click('[data-action="loginOpen"]');
  await page.fill('[data-field="email"]', email);
  await page.fill('[data-field="password"]', password);
  await page.click('[data-action="enter"]');
  await page.waitForSelector('#frame:not([data-sky]):not([data-arrive]) .scr-main', { timeout: 40_000 });
  for (const [name, run] of Object.entries(RUNS)) {
    if (ONLY && !ONLY.includes(name)) continue;
    console.log(`▶ ${name}`);
    try { await run(); console.log(`  ✓ ${name}`); } catch (e) {
      console.error(`  ✗ ${name}: ${e instanceof Error ? e.message : String(e)}`);
      await shot(`failed-${name}`).catch(() => undefined);
      code = 1;
    }
  }
} catch (e) {
  console.error(`✗ ${e instanceof Error ? e.stack : String(e)}`);
  await shot('failed').catch(() => undefined);
  code = 1;
} finally {
  if (problems.length) { console.log(`⚠ ${problems.length}건\n  ${problems.join('\n  ')}`); code = 1; } else if (!code) console.log(`✓ 다 걸었다 — 사진 ${n}장 (${SHOTS})`);
  await browser.close();
  for (const id of [uid, foe]) {
    if (!id) continue;
    await pool.query('delete from profiles where uid = $1', [id]).catch((e: unknown) => console.warn(e));
    await fetch(`${URL_}/auth/v1/admin/users/${id}`, { method: 'DELETE', headers: HEAD });
  }
  await pool.end().catch(() => undefined);
}
process.exit(code);
