/**
 * 중원 안내 눈 확인 (2026-12-31, `guideScript.ts`의 중원 · 출정록)
 *
 *   PART=path|ruins|won|stars1|stars2|places|pass BASE=http://localhost:5173 SHOTS=<dir> node --experimental-strip-types --env-file=.env tools/jungwon_guide_ux.ts
 *
 * 5173 · 게임 API 필요 (pass는 출정록을 여니 `SAMCHESS_DEV_SEASON`으로 띄운 것, `pass_ux.ts` 참고) — **새 안내 이름은 서버가 알아야 적히니** 게임 API를 새로 띄운 뒤 돌린다. 시험 계정을 만들고 끝나면 지운다. 갈래를 함께 돌리면 1분 반쯤이다.
 * path   — 상을 받기 전에는 [중원으로]가 없다 → 받으면 보인다 → 초록 표지만 따라 군막(장수 · 부대) → 상점 → 중원
 * ruins  — 첫 소개 · 진 뒤   won — 처음 이긴 뒤(진짜 결과 화면에서 돌아온다) → 표지만 따라 군막 상점까지
 * stars1 · stars2 — 서른 전장의 별과 판 넘침(언어를 반씩)
 * places — 배수진 · 비무대 · 영웅결집의 첫 소개 · 다섯 이름 밑의 한 줄   pass — 출정록의 첫 소개 · [사용 안내]의 「중원」 갈래
 * 장마다 열 언어 — 세 줄 이하 · 가리킬 것이 있다 · 말풍선과 사람이 안 가린다 · 화면 안
 */
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import type { OfficerId } from '@samchess/rules';
import {
  BASICS_TAB, GUIDE_IDS, RUINS_ORDER, RUINS_STARS, aiBattleState, campSolo, campTeamReady, cityGrown, createProfile, grownGuideOf, markGuideSeen, setCampSolo, setCampTeam, startRuins,
} from '../packages/meta/src/index.ts';
import type { GuideId, PlayerProfile } from '../packages/meta/src/index.ts';
import { withGarrisons } from '../packages/meta/test/fixtures.ts';
import { pool } from '../packages/server-api/src/db.ts';
import { getProfile, saveProfileTrusted } from '../packages/server-api/src/profileStore.ts';
import { cleanupUsers, makeUser } from './adminLook.ts';
import { MIN_SPEC } from './minSpec.ts';
import { shotDir } from './shotDir.ts';

const PART = process.env['PART'] ?? 'path';
const BASE = process.env['BASE'] ?? 'http://localhost:5173';
const SHOTS = process.env['SHOTS'] ?? shotDir('jungwon_guide_ux');
const LANGS = ['en', 'ja', 'zh_Hans', 'zh_Hant', 'es_419', 'it', 'pt_BR', 'pt_PT', 'mn', 'ko'];
mkdirSync(SHOTS, { recursive: true });
let failed = false;
const check = (good: boolean, m: string): void => { if (good) console.log(`  ✓ ${m}`); else { failed = true; console.error(`  ✗ ${m}`); } };

const NEW = /^(field|camp|ruins|waves|arena|rally|pass)\./;
let seed: PlayerProfile = withGarrisons({ ...createProfile(`중원안내${Math.floor(Math.random() * 90000 + 10000)}`, 77), cityLevel: 3, grownTour: { level: 3, ids: ['farm', 'forge'] }, grain: 20, grainAt: Date.now(), tutorial: { done: [...BASICS_TAB] } }, { attack: 5 });
/** 커진 곳 가운데 아직 안 본 한 곳 */
const LAST = (PART === 'path' ? grownGuideOf(seed, cityGrown(seed).at(-1)!) : '') as GuideId;
for (const id of GUIDE_IDS) if (!NEW.test(id) && id !== LAST) seed = markGuideSeen(seed, id);
if (PART !== 'path') {
  seed = setCampTeam(setCampSolo(seed, Object.keys(seed.roster)[0] as OfficerId), seed.squads.find((s) => s.id === 'atk')!.picks);
  for (const id of ['field.open', 'field.enter', 'camp.intro', 'camp.shop', 'field.free'] as const) seed = markGuideSeen(seed, id);
}

/** [대기]만 해도 이기는 시드를 찾아 마지막 두 수만 남긴 판 (`ruins_ux.ts`와 같다) */
function winning(p: PlayerProfile): PlayerProfile {
  for (let s = 1; s < 200; s += 1) {
    const r = startRuins(p, 'gang-yu', campSolo(p)!, s, Date.now());
    if (!r.ok) throw new Error(r.reason);
    const log: { t: 'endTurn' }[] = [];
    for (let i = 0; i < 60; i += 1) {
      const st = aiBattleState({ ...r.ai, intents: log });
      if (!st.ok) throw new Error(st.reason);
      if (st.state.phase === 'finished') { if (st.state.winner !== 'P2' || log.length < 3) break; return { ...r.profile, aiBattle: { ...r.ai, intents: log.slice(0, -2) } }; }
      log.push({ t: 'endTurn' });
    }
  }
  throw new Error('이기는 시드가 없다');
}

const user = await makeUser('jwguide', PART);
const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: MIN_SPEC.width, height: MIN_SPEC.height }, deviceScaleFactor: 1.5 })).newPage();
try {
  await saveProfileTrusted(user.uid, seed);
  const now = async (): Promise<PlayerProfile> => (await getProfile(user.uid))!;
  page.setDefaultTimeout(15_000);
  let i18nUrl = '';
  page.on('request', (r) => { if (r.url().includes('/src/i18n/index.ts')) i18nUrl = r.url(); });
  page.on('pageerror', (e) => check(false, `화면 오류 ${e.message}`));
  const rooms = { count: 2, cap: 50, rooms: ['오늘은 북군이 이긴다', '한 판 하실 분'].map((title, i) => ({ id: `r${i}`, title, cityName: ['허창성', '성도성'][i], size: 3 + i, power: 500, south: 2, north: 1, open: 3 })) };
  await page.route(/\/(arena|rally)\/rooms/, (r) => r.fulfill({ json: rooms }));

  const enter = async (): Promise<void> => {
    await page.goto(`${BASE}/?guide=1`, { waitUntil: 'networkidle' });
    await page.waitForSelector('.scr-title, .scr-main, #frame.battle');
    if (await page.$('.scr-title')) {
      await page.click('[data-action="loginOpen"]');
      if (await page.$('[data-field="email"]')) { await page.fill('[data-field="email"]', user.email); await page.fill('[data-field="password"]', user.password); await page.click('[data-action="enter"]'); }
    }
  };
  const main = async (): Promise<void> => { await page.waitForSelector('#frame:not([data-sky]):not([data-arrive]) .scr-main .city-hots', { timeout: 60_000 }); await page.waitForTimeout(1500); };
  /** 안내 하나를 끝까지 듣는다 — 장마다 열 언어로 잰다 */
  const hear = async (id: string, pages: number): Promise<void> => {
    await page.waitForSelector(`.stw[data-guide="${id}"][data-phase="in"]`);
    const bad: string[] = [];
    let n = 0;
    for (; n < 9 && await page.$(`.stw[data-guide="${id}"][data-phase="in"]`); n += 1) {
      await page.waitForTimeout(600);
      for (const lang of LANGS) {
        await page.evaluate(async ([l, url]) => { (await import(/* @vite-ignore */ url!)).setLang(l); }, [lang, i18nUrl]);
        await page.waitForTimeout(90);
        const r = await page.evaluate(() => {
          const el = document.querySelector<HTMLElement>('.stw .stw-text')!, f = document.querySelector('#frame')!.getBoundingClientRect();
          const b = document.querySelector('.stw-bubble')!.getBoundingClientRect(), m = document.querySelector('.stw-man')!.getBoundingClientRect();
          const lit = [...document.querySelectorAll('[data-guide-glow]')].map((e) => e.getBoundingClientRect());
          const hit = (a: DOMRect, r: DOMRect): boolean => Math.min(a.bottom, r.bottom) - Math.max(a.top, r.top) > 8 && Math.min(a.right, r.right) - Math.max(a.left, r.left) > r.width * 0.5;
          return { lines: Math.round(el.offsetHeight / parseFloat(getComputedStyle(el).lineHeight)), lit: lit.length, hid: lit.some((r) => hit(b, r) || hit(m, r)), out: b.left < f.left - 1 || b.right > f.right + 1 || b.top < f.top, wide: el.scrollWidth > el.clientWidth + 2 };
        });
        if (r.lines > 3 || r.out || r.wide) bad.push(`${n + 1}장 ${lang} ${r.lines}줄${r.out ? ' 밖' : ''}${r.wide ? ' 넘침' : ''}`);
        if (lang === 'ko') { console.log(`    ${id} ${n + 1}장 — 빛 ${r.lit}${r.hid ? ' (가림)' : ''}`); await page.screenshot({ path: `${SHOTS}/${id}-${n + 1}.png` }); }
        if (lang === 'mn') await page.screenshot({ path: `${SHOTS}/${id}-${n + 1}-mn.png` });
      }
      await page.click('.stw [data-action="guideNext"]', { force: true });
      await page.waitForTimeout(500);
    }
    check(n === pages && !bad.length, `${id} — ${n}장 · 열 언어 세 줄 안 ${bad.join(' | ')}`);
    await page.waitForTimeout(700);
  };
  /** 안내가 끝난 뒤 남은 초록 표지가 이것인가 */
  const sign = async (sel: string | null, m: string): Promise<void> => {
    await page.waitForTimeout(500);
    const got = await page.evaluate(() => [...document.querySelectorAll('[data-guide-cue]:not(.city-hot), .guide-target')].map((e) => (e as HTMLElement).dataset['guideTarget'] ?? (e as HTMLElement).dataset['action'] ?? e.className));
    const ok = sel === null ? got.length === 0 : got.length === 1 && got[0] === sel;
    check(ok, `표지 — ${m} (${got.join() || '없음'})`);
  };
  const ride = async (): Promise<void> => {
    await page.click('.field-door', { force: true });
    await page.waitForTimeout(900);
    await page.mouse.click(MIN_SPEC.width / 2, MIN_SPEC.height * 0.55);
    await page.waitForSelector('.city-hots[data-view="field"]');
  };
  const go = async (place: string): Promise<void> => {
    await page.waitForTimeout(600);
    await page.click(`.city-hot[data-place="${place}"]`, { force: true });
    await page.waitForSelector(`.scr-fplace-${place}`);
    await page.waitForSelector('.intro-enter', { state: 'detached' });
  };
  const back = async (): Promise<void> => {
    await page.click('.scr-fplace [data-action="home"], .scr-fplace [data-action="fieldBack"]');
    await page.waitForSelector('.city-hots[data-view="field"]');
    await page.waitForSelector('.intro-enter', { state: 'detached' });
  };
  const quiet = async (m: string): Promise<void> => { await page.waitForTimeout(1200); check(!(await page.$('.stw[data-guide]')), m); };

  const battle = async (): Promise<void> => {
    await page.waitForFunction(() => (window as any).__battle?.scene?.debugPlayback, undefined, { timeout: 40_000 });
    await page.waitForSelector('#frame:not([data-booting])', { timeout: 20_000 });
    await page.waitForTimeout(1500);
    await page.click('[data-action="scoutDone"], #ctx-prep button.primary, #ctx-prep .btn', { timeout: 4000 }).catch(() => undefined);
  };
  const play = async (t: string): Promise<void> => {
    for (let i = 0; i < 400 && !(await page.$('[data-screen="ruinsResult"]')); i += 1) {
      await page.evaluate((x) => { const p = (window as any).__battle?.scene?.debugPlayback; if (p?.phase === 'awaitingInput') p.submit({ t: x }); }, t).catch(() => undefined);
      await page.waitForTimeout(200);
    }
    await page.waitForSelector('[data-screen="ruinsResult"]');
    await page.waitForTimeout(2500);
    await page.click('[data-action="ruinsBack"]');
    await page.waitForSelector('.ruins-panel');
  };

  if (PART === 'path') {
    await enter(); await main();
    check(!(await page.$('.field-door')), '상을 받기 전에는 [중원으로]가 없다');
    check(!(await page.$('.stw[data-guide="field.open"]')), '그때는 중원 이야기도 없다');
    // 마지막 한 곳을 보면 서버가 상을 보내고 우편함이 열린다 — 닫으면 중원 이야기가 선다
    await saveProfileTrusted(user.uid, markGuideSeen(await now(), LAST));
    await enter(); await main();
    check(!(await page.$('.field-door')), '상이 우편으로 와도 받기 전에는 없다');
    await page.locator('.head-tool[data-guide-cue]').first().click();
    await page.waitForSelector('[data-modal="mail"]');
    await page.waitForTimeout(1500);
    check(!(await page.$('.stw[data-guide="field.open"][data-phase="in"]')), '우편함이 열려 있는 동안은 기다린다');
    await page.screenshot({ path: `${SHOTS}/gift.png` });
    check((await now()).guideGifts?.cityTour?.claimed !== true, '받기 전이다');
    // 우편함의 초록 표지만 따른다 — 상 우편 → [받기] → 닫기
    await page.click('.mail-row[data-guide-cue]', { force: true });
    await page.waitForSelector('[data-action="mailClaim"][data-guide-cue]');
    await page.waitForTimeout(600);
    await page.click('[data-action="mailClaim"]', { force: true });
    await page.waitForSelector('[data-action="mailClose"][data-guide-cue]');
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${SHOTS}/gift-got.png` });
    const door = (): Promise<string> => page.$eval('.field-door', (e) => getComputedStyle(e).visibility).catch(() => 'none');
    check(await door() !== 'visible', '상을 받아도 우편함이 열려 있는 동안은 [중원으로]가 없다');
    await page.evaluate(() => {
      const w = window as unknown as { __door: string[] }; w.__door = [];
      const tick = (): void => {
        const d = document.querySelector('.field-door'), said = !!document.querySelector('.stw[data-guide="field.open"][data-phase="in"]');
        const v = `${d && getComputedStyle(d).visibility === 'visible' ? '문' : '-'}${said ? '말' : '-'}`;
        if (w.__door.at(-1) !== v) w.__door.push(v);
        if (w.__door.length < 20) requestAnimationFrame(tick);
      };
      tick();
    });
    await page.click('[data-action="mailClose"]', { force: true });
    await page.waitForSelector('.stw[data-guide="field.open"][data-phase="in"]');
    await page.waitForTimeout(300);
    const seq = await page.evaluate(() => (window as unknown as { __door: string[] }).__door);
    check(seq.join() === '--,문말', `내관의 말과 [중원으로]가 함께 나타난다 (${seq.join(' → ')})`);
    check((await now()).guideGifts?.cityTour?.claimed === true, '상이 서버에 받은 것으로 남는다');
    await hear('field.open', 2);
    await ride();
    // 커서를 치우면 어느 자리도 테두리가 없다 — 스스로 포커스를 받는 곳이 없다
    await page.mouse.move(2, 2); await page.waitForTimeout(400);
    const lit = await page.evaluate(() => ({ focus: document.activeElement?.getAttribute('data-place') ?? null, on: [...document.querySelectorAll('.city-hots[data-view="field"] .city-hot')].filter((e) => !/transparent|rgba\(0, 0, 0, 0\)|none/.test(getComputedStyle(e).stroke)).map((e) => (e as SVGElement).dataset['place']) }));
    check(lit.focus === null && !lit.on.length, `중원에 닿아도 스스로 켜지는 자리가 없다 (${lit.focus ?? '-'} · ${lit.on.join() || '-'})`);
    await hear('field.enter', 3);
    await sign('jungwon-camp', '중원에서 군막');
    await page.screenshot({ path: `${SHOTS}/field-sign.png` });
    await go('camp');
    await hear('camp.intro', 4);
    await sign('campUnits', '군막에서 [부대 관리]');
    await page.click('[data-action="campUnits"]');
    await hear('camp.solo', 1);
    await sign('campSolo', '[장수 고르기]');
    await page.click('[data-action="campSolo"]');
    await page.click('.ofcpick-back .ofc-row[data-officer]');
    await page.waitForSelector('.ofcpick-back', { state: 'detached' });
    await hear('camp.team', 1);
    await sign('campTeam', '[부대 편집]');
    await page.click('[data-action="campTeam"]');
    for (const row of [0, 1, 2]) {
      await page.click(`.sqe-row[data-row="${row}"] [data-action="pickOfficer"]`);
      await page.locator('.ofcpick-back .ofc-row[data-officer]').nth(row).click();
      await page.waitForSelector('.ofcpick-back', { state: 'detached' });
    }
    await page.click('[data-action="campSave"]');
    await hear('camp.ready', 1);
    await sign('campBack', '[뒤로 가기]');
    await page.click('[data-action="campBack"]');
    await sign('campShop', '군막에서 [상점]');
    await page.click('[data-action="campShop"]');
    await hear('camp.shop', 3);
    await sign('home', '상점에서 [중원으로]');
    await back();
    await hear('field.free', 2);
    await sign(null, '이제 마음대로');
    const p = await now();
    check(!!campSolo(p) && campTeamReady(p).ok && ['field.open', 'field.enter', 'camp.intro', 'camp.solo', 'camp.team', 'camp.ready', 'camp.shop', 'field.free'].every((id) => p.guide?.seen.includes(id as never)), '장수 · 부대 · 들은 안내가 서버에 남는다');
    await enter(); await main(); await ride();
    await quiet('다시 와도 되풀이하지 않는다');
  }

  if (PART === 'ruins') {
    await enter(); await main(); await ride();
    await go('ruins');
    await hear('ruins.intro', 4);
    await sign('ruinsGo', '[출전하기]');
    await page.click('[data-action="ruinsGo"]');
    await battle(); await play('surrender');
    await hear('ruins.lost', 2);
  }

  if (PART === 'won') {
    await saveProfileTrusted(user.uid, winning(markGuideSeen(seed, 'ruins.intro')));
    await enter(); await battle(); await play('endTurn');
    await hear('ruins.won', 2);
    await sign('home', '옛 전장에서 [중원으로]');
    await back();
    await sign('jungwon-camp', '중원에서 군막');
    await go('camp');
    await page.waitForSelector('.stw[data-guide="camp.merit"][data-phase="in"]');
    await page.waitForTimeout(700);
    // 가장 밝은 순간에 세워 찍는다
    const glow = await page.evaluate(() => { const a = document.querySelector('[data-field="merit"]')!.getAnimations()[0]; if (a) { a.pause(); a.currentTime = 900; } return !!a; });
    check(glow, '말하는 동안 전공이 초록으로 숨 쉰다');
    await page.screenshot({ path: `${SHOTS}/merit-glow.png` });
    await hear('camp.merit', 1);
    await sign('campShop', '군막에서 [상점]');
  }

  if (PART === 'stars1' || PART === 'stars2') {
    await saveProfileTrusted(user.uid, markGuideSeen(seed, 'ruins.intro'));
    await enter(); await main(); await ride(); await go('ruins');
    check(await page.getAttribute('.ruins-panel', 'data-ruins') === RUINS_ORDER[0], '처음 펴지는 것은 가장 쉬운 전장');
    for (const id of RUINS_ORDER) {
      if (id !== RUINS_ORDER[0]) await page.click('.scr-fplace-ruins [data-action="nextPage"]');
      await page.waitForSelector(`.ruins-panel[data-ruins="${id}"]`);
      const n = await page.locator('.ruins-stars > i').count();
      if (n !== RUINS_STARS[id]) check(false, `${id} 별 ${n}`);
      const over = await page.$eval('.ruins-field', (e) => e.scrollHeight - e.clientHeight);
      if (over > 1) check(false, `${id} 판이 ${over}px 넘친다`);
      if (id === 'yuk-son' || id === 'ma-cho') await page.screenshot({ path: `${SHOTS}/stars-${n}.png` });
    }
    const over: string[] = [];
    const half = LANGS.filter((_, i) => i % 2 === (PART === 'stars1' ? 0 : 1));
    for (const lang of half) {
      await page.evaluate(async ([l, url]) => { (await import(/* @vite-ignore */ url!)).setLang(l); }, [lang, i18nUrl]);
      for (let i = RUINS_ORDER.length - 1; i > 0; i -= 1) {
        const px = await page.$eval('.ruins-field', (e) => e.scrollHeight - e.clientHeight);
        if (px > 1) over.push(`${lang} ${await page.getAttribute('.ruins-panel', 'data-ruins')} ${px}px`);
        await page.click(`.scr-fplace-ruins [data-action="${half.indexOf(lang) % 2 ? 'nextPage' : 'prevPage'}"]`);
      }
    }
    check(!over.length, `서른 전장 × ${half.join()} — 별을 얹어도 판이 안 넘친다 ${over.slice(0, 12).join(' | ')}${over.length > 12 ? ` 외 ${over.length - 12}` : ''}`);

  }

  if (PART === 'places') {
    await enter(); await main(); await ride();
    for (const [place, id, n] of [['laststand', 'waves.intro', 4], ['arena', 'arena.intro', 4], ['rally', 'rally.intro', 4]] as const) {
      await go(place); await hear(id, n); await sign(null, `${place} — 소개만`);
      await back(); await go(place); await quiet(`${place} — 다시 들르면 조용하다`); await back();
    }
    // 이름 밑의 한 줄이 열 언어에서 자리를 안 넘는다
    for (const lang of LANGS) {
      await page.evaluate(async ([l, url]) => { (await import(/* @vite-ignore */ url!)).setLang(l); }, [lang, i18nUrl]);
      await page.waitForTimeout(200);
      const out = await page.evaluate(() => { const f = document.querySelector('#frame')!.getBoundingClientRect(); return [...document.querySelectorAll('.city-hots[data-view="field"] text')].filter((e) => { const b = e.getBoundingClientRect(); return b.width && (b.left < f.left || b.right > f.right); }).map((e) => e.textContent); });
      check(!out.length, `다섯 이름 ${lang} ${out.join(' | ')}`);
      if (['ko', 'mn', 'en', 'es_419'].includes(lang)) await page.screenshot({ path: `${SHOTS}/names-${lang}.png` });
    }
  }

  if (PART === 'pass') {
    await enter(); await main();
    await page.click('[data-action="pass"]', { force: true });
    await page.waitForSelector('.pas-list');
    await hear('pass.intro', 3); await sign(null, '출정록 — 소개만');
    await page.screenshot({ path: `${SHOTS}/pass.png` });
    // [사용 안내] — 다 들은 계정에서 갈래 열 · 메인의 갈래 열둘이 판 안에 든다
    await saveProfileTrusted(user.uid, GUIDE_IDS.reduce(markGuideSeen, await now()));
    await enter(); await main();
    await page.click('[data-action="info"]', { force: true });
    await page.click('[data-action="guideChaptersBack"]'); // 메인의 2단부터 펴져 있다
    for (const lang of LANGS) {
      await page.evaluate(async ([l, url]) => { (await import(/* @vite-ignore */ url!)).setLang(l); }, [lang, i18nUrl]);
      for (const group of ['field', 'main']) {
        await page.click(`[data-guide-group="${group}"]`);
        await page.waitForTimeout(250);
        const r = await page.evaluate(() => {
          const f = document.querySelector('#frame')!.getBoundingClientRect(), m = document.querySelector('.gdr-modal')!.getBoundingClientRect(), side = document.querySelector('.gdr-side')!, body = document.querySelector('.gdr-body')!;
          const wide = [...document.querySelectorAll<HTMLElement>('.gdr-row-nm, .gdr-item')].filter((e) => e.scrollWidth > e.clientWidth + 2).map((e) => e.textContent);
          return { rows: side.querySelectorAll('li').length, items: body.querySelectorAll('.gdr-item').length, px: side.scrollHeight - side.clientHeight, over: side.scrollHeight - side.clientHeight > 2 || body.scrollHeight - body.clientHeight > 2 || m.bottom > f.bottom || m.top < f.top, wide, fold: [...document.querySelectorAll<HTMLElement>('.gdr-row')].filter((e) => e.querySelector<HTMLElement>('.gdr-row-nm') !== null && e.querySelector<HTMLElement>('.gdr-row-nm')!.offsetHeight > 24).map((e) => e.textContent) };
        });
        check(!r.over && !r.wide.length && (group === 'main' ? r.rows === 13 : r.items === 7), `[사용 안내] ${lang} ${group} — 줄 ${r.rows} · 안내 ${r.items} ${r.over ? `넘침 ${r.px}px (접힌 이름 ${r.fold.join(' | ')})` : ''}${r.wide.join(' | ')}`);
        if (['ko', 'mn', 'es_419'].includes(lang)) await page.screenshot({ path: `${SHOTS}/replay-${group}-${lang}.png` });
      }
      await page.click('[data-action="guideChaptersBack"]');
    }
  }
} catch (e) {
  failed = true;
  console.error(`  ✗ ${(e as Error).message.slice(0, 500)}`);
  await page.screenshot({ path: `${SHOTS}/error-${PART}.png` }).catch(() => undefined);
} finally {
  await browser.close();
  await cleanupUsers();
  await pool.end();
}
console.log(failed ? '실패' : '통과');
process.exit(failed ? 1 : 0);
