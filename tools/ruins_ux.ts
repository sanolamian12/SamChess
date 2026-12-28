/**
 * 옛 전장 눈 확인 (2026-12-28, `screens/RuinsScreen.tsx` · `RuinsBattleScreen.tsx`)
 *
 *   BAND=day|dusk|night SHOTS=<dir> node --experimental-strip-types --env-file=.env tools/ruins_ux.ts
 *
 * 5173 · 게임 API(8787) 필요. 시험 계정을 만들고 끝나면 지운다. 약 2분.
 * 1. 메인 — 서른 전장을 열 언어로 재고(글이 칸을 넘는가)  2. 장수 바꾸기 — 그 전장에만, 이미 선 장수는 안 눌린다
 * 3. 전투 — 내 장수만 내가 두고, 새로 고치면 그 자리로 돌아온다. 물러난다  4. 이긴 판의 정산 — 점수 · 전공 · 순위 표 · 메인의 두 수 
 * 5. 내 장수가 쓰러진 뒤 — 차례를 안 기다리고 [항복]으로 물러난다
 * `BATTLE=0`이면 1 · 2만 한다. `STAGE=yuk-son`이면 3을 그 전장에서 한다. `ALL=1`이면 전장마다 메인을 찍는다.
 */
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { getProfile, saveProfileTrusted } from '../packages/server-api/src/profileStore.ts';
import { pool } from '../packages/server-api/src/db.ts';
import { GUIDE_IDS, RUINS_ORDER, aiBattleState, campSolo, createProfile, markGuideSeen, meritOf, ruinsBarred, setCampSolo, startRuins } from '../packages/meta/src/index.ts';
import type { PlayerProfile } from '../packages/meta/src/index.ts';
import type { Intent, OfficerId } from '../packages/rules/src/index.ts';
import { withGarrisons } from '../packages/meta/test/fixtures.ts';
import { MIN_SPEC } from './minSpec.ts';
import { shotDir } from './shotDir.ts';

const BASE = process.env['BASE'] ?? 'http://localhost:5173';
const SUPABASE_URL = process.env['SUPABASE_URL']!;
const KEY = process.env['SUPABASE_SECRET_KEY']!;
const SHOTS = process.env['SHOTS'] ?? shotDir('ruins_ux');
const HOUR = { day: 12, dusk: 18, night: 22 }[process.env['BAND'] ?? 'day'] ?? 12;
const LANGS = ['en', 'ja', 'zh_Hans', 'zh_Hant', 'es_419', 'it', 'pt_BR', 'pt_PT', 'mn', 'ko'];
const admin = { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' };
const errors: string[] = [];
let failed = false;
const check = (good: boolean, m: string): void => { if (good) console.log(`  ✓ ${m}`); else { failed = true; console.error(`  ✗ ${m}`); } };

/** [대기]만 하면 내 장수가 쓰러지고 판은 한참 이어지는 시드 — 마지막 한 수를 남긴 판 */
function falling(p: PlayerProfile, hero: OfficerId): PlayerProfile {
  for (let seed = 1; seed < 200; seed += 1) {
    const r = startRuins(p, 'son-gyeon', hero, seed, Date.now());
    if (!r.ok) throw new Error(r.reason);
    const log: Intent[] = [];
    let at = 0;
    for (let i = 0; i < 60; i += 1) {
      const s = aiBattleState({ ...r.ai, intents: log });
      if (!s.ok) throw new Error(s.reason);
      if (s.state.phase === 'finished') {
        if (s.state.units[s.state.solo!]!.alive || s.state.time < at + 1000 || log.length < 2) break;
        return { ...r.profile, aiBattle: { ...r.ai, intents: log.slice(0, -1) } };
      }
      at = s.state.time;
      log.push({ t: 'endTurn' });
    }
  }
  throw new Error('쓰러지는 시드가 없다');
}

/** [대기]만 해도 이기는 시드를 찾아 마지막 두 수만 남긴 판 */
function winning(p: PlayerProfile, hero: OfficerId): PlayerProfile {
  for (let seed = 1; seed < 200; seed += 1) {
    const r = startRuins(p, 'gang-yu', hero, seed, Date.now());
    if (!r.ok) throw new Error(r.reason);
    const log: Intent[] = [];
    for (let i = 0; i < 60; i += 1) {
      const s = aiBattleState({ ...r.ai, intents: log });
      if (!s.ok) throw new Error(s.reason);
      if (s.state.phase === 'finished') {
        if (s.state.winner !== 'P2' || log.length < 3) break;
        return { ...r.profile, aiBattle: { ...r.ai, intents: log.slice(0, -2) } };
      }
      log.push({ t: 'endTurn' });
    }
  }
  throw new Error('이기는 시드가 없다');
}

const email = `ruins-ux-${randomUUID()}@samchess.test`;
const password = randomUUID();
const uid = (await (await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
  method: 'POST', headers: admin, body: JSON.stringify({ email, password, email_confirm: true }),
})).json() as { id: string }).id;
const browser = await chromium.launch();

try {
  let seed: PlayerProfile = withGarrisons({ ...createProfile(`옛전장-${randomUUID().slice(0, 4)}`, 77), cityLevel: 3, grain: 20 });
  seed = { ...seed, tutorial: { done: ['basic-1', 'basic-2', 'basic-3', 'basic-duel', 'basic-debate'] } };
  const mine = Object.keys(seed.roster) as OfficerId[];
  // 호로관에 서 있는 장비를 거느린다 — 못 고르는 줄을 보려고
  seed = { ...seed, roster: { ...seed.roster, ['jang-bi' as OfficerId]: { ...seed.roster[mine[0]!]!, officer: 'jang-bi' as OfficerId } } };
  seed = setCampSolo(seed, mine[0]!);
  for (const id of GUIDE_IDS) seed = markGuideSeen(seed, id);
  await saveProfileTrusted(uid, seed);
  const now = async (): Promise<PlayerProfile> => (await getProfile(uid))!;
  /** 계정 저장은 큐로 나간다 — 될 때까지 잠깐 기다린다 */
  const until = async (f: (p: PlayerProfile) => boolean): Promise<boolean> => {
    for (let i = 0; i < 20; i += 1) { if (f(await now())) return true; await page.waitForTimeout(250); }
    return false;
  };

  const page = await browser.newPage({ viewport: { width: MIN_SPEC.width, height: MIN_SPEC.height }, deviceScaleFactor: 2 });
  let i18nUrl = '';
  page.on('request', (r) => { if (r.url().includes('/src/i18n/index.ts')) i18nUrl = r.url(); });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(m.text()); });
  page.on('response', (r) => { if (r.status() >= 400 && /ruins|battle|jungwon/.test(r.url())) errors.push(`${r.status()} ${new URL(r.url()).pathname}`); });
  const d = new Date(); d.setHours(HOUR, 0, 0, 0);
  await page.clock.setFixedTime(d);

  const click = (sel: string): Promise<void> => page.click(sel, { timeout: 8000 });
  const count = (sel: string): Promise<number> => page.locator(sel).count();
  const toRuins = async (): Promise<void> => {
    await page.waitForSelector('#frame:not([data-sky]) .scr-main .city-hots', { timeout: 60_000 });
    await page.waitForTimeout(1200);
    await page.click('.field-door', { force: true });
    await page.waitForSelector('.city-pan', { timeout: 5000 });
    await page.waitForTimeout(500);
    await page.mouse.click(MIN_SPEC.width / 2, MIN_SPEC.height * 0.55);
    await page.waitForSelector('.city-hots[data-view="field"]', { timeout: 8000 });
    await page.waitForTimeout(400);
    await page.click('.city-hot[data-place="ruins"]', { force: true });
    await page.waitForSelector('.scr-fplace-ruins', { timeout: 8000 });
    await page.waitForSelector('.intro-enter', { state: 'detached', timeout: 5000 });
  };
  /** 판의 `scrollWidth`는 안 본다 — 장수 후광(장식)이 판 밖으로 번져 늘 크다. 지금 화면을 열 언어로 — 판 · 단추 · 글이 화면을 넘거나 서로 겹치면 적는다 */
  const langs = async (name: string): Promise<void> => {
    const bad: string[] = [];
    for (const lang of LANGS) {
      await page.evaluate(async ([l, url]) => { (await import(/* @vite-ignore */ url!)).setLang(l); }, [lang, i18nUrl]);
      await page.waitForTimeout(250);
      const r = await page.evaluate(() => {
        const f = document.querySelector('#frame')!.getBoundingClientRect();
        const q = [...document.querySelectorAll<HTMLElement>('.scr-fplace .place-nm, .scr-fplace .place-panel, .scr-fplace .place-body .lbl, .ruins-nm b, .ruins-nm small, .ruins-field > b, .ruins-field > span, .ruins-mine, .camp-top > span')]
          .filter((e) => !e.closest('[aria-hidden="true"]'));
        const out = q.filter((e) => { const b = e.getBoundingClientRect(); return b.left < f.left - 1 || b.right > f.right + 1 || b.bottom > f.bottom + 1 || !e.matches('.place-panel') && e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).display !== 'inline'; }).map((e) => `${e.className}「${e.textContent!.slice(0, 20)}」`);
        const ps = [...document.querySelectorAll('.scr-fplace .place-panel')].map((e) => e.getBoundingClientRect());
        ps.forEach((p, i) => { if (i > 0 && p.top < ps[i - 1]!.bottom - 1) out.push(`판 ${i} 겹침`); });
        const foot = Math.round(f.bottom - ps.at(-1)!.bottom);
        if (foot > 40) out.push(`바닥에서 ${foot}px 뜸`);
        return out;
      });
      if (r.length) bad.push(`${lang}: ${r.join(', ')}`);
      if (lang === 'mn' || lang === 'ko') await page.screenshot({ path: `${SHOTS}/${name}-${lang}.png` });
    }
    check(bad.length === 0, `${name} — 열 언어가 화면 안에 든다 ${bad.join(' | ')}`);
  };

  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.click('[data-action="loginOpen"]');
  await page.fill('[data-field="email"]', email);
  await page.fill('[data-field="password"]', password);
  await click('[data-action="enter"]');
  await toRuins();

  /** 꺾쇠로 그 전장까지 */
  const toStage = async (id: string): Promise<void> => {
    for (let i = 0; i < 60; i += 1) {
      const here = RUINS_ORDER.indexOf((await page.getAttribute('.ruins-panel', 'data-ruins'))!);
      const want = RUINS_ORDER.indexOf(id);
      if (here === want) return;
      await click(`.ruins-panel [data-action="${want < here ? 'prevPage' : 'nextPage'}"]`);
    }
  };
  console.log('1. 메인');
  check(await page.getAttribute('[data-field="ruinsCleared"]', 'data-n') === '0', '클리어한 전장 0');
  check(await page.getAttribute('.ruins-panel', 'data-hero') === mine[0], '군막의 1인 출전 장수가 서 있다');
  await langs('1-main');
  const bad: string[] = [];
  const heights = new Set<number>();
  await toStage(RUINS_ORDER[0]!);
  for (const id of RUINS_ORDER) {
    await toStage(id);
    for (const lang of LANGS) {
      await page.evaluate(async ([l, url]) => { (await import(/* @vite-ignore */ url!)).setLang(l); }, [lang, i18nUrl]);
      const r = await page.evaluate(() => {
        const f = document.querySelector('#frame')!.getBoundingClientRect();
        const out = [...document.querySelectorAll<HTMLElement>('.ruins-nm > *, .ruins-field > *')].filter((e) => e.getBoundingClientRect().right > document.querySelector('.ruins-field')!.getBoundingClientRect().right + 1 || e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).display !== 'inline').map((e) => e.textContent!.slice(0, 24));
        if (document.querySelector('.scr-fplace .cmd-panel')!.getBoundingClientRect().bottom > f.bottom + 1) out.push('단추가 화면 밖');
        if ([...document.querySelectorAll<HTMLImageElement>('.ruins-faces img')].some((e) => e.complete && !e.naturalWidth)) out.push('초상 없음');
        return { out, h: Math.round(document.querySelector('.ruins-panel')!.getBoundingClientRect().height) };
      });
      heights.add(r.h);
      if (r.out.length) bad.push(`${id}/${lang}: ${r.out.join(', ')}`);
    }
    if (process.env['ALL']) await page.screenshot({ path: `${SHOTS}/s-${id}.png` });
  }
  check(bad.length === 0, `서른 전장 × 열 언어가 칸 안에 든다 ${bad.slice(0, 12).join(' | ')}`);
  check(heights.size === 1, `판 높이가 하나다 ${[...heights].join(' · ')}`);

  console.log('2. 장수 바꾸기');
  await toStage('yeo-po');
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/2-yeo-po.png` });
  await click('[data-action="ruinsHero"]');
  await page.waitForSelector('.ofcard-modal');
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${SHOTS}/2-card.png` });
  await click('.ofcard-modal .btn:has-text("장수 교체")');
  await page.waitForSelector('[data-modal="officerPick"]');
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${SHOTS}/2-list.png` });
  await page.fill('.ofcpick-modal [data-field="search"]', '장비');
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${SHOTS}/2-blocked.png` });
  check(ruinsBarred('yeo-po').has('jang-bi' as OfficerId) && await count('.ofc-row[data-officer="jang-bi"][data-blocked="1"]') === 1, '이미 선 장수는 막혀 있다');
  await page.click('.ofc-row[data-officer="jang-bi"]', { force: true });
  check(await count('.ofcard-modal') === 0, '눌러도 안 열린다');
  await page.fill('.ofcpick-modal [data-field="search"]', '');
  await click(`.ofc-row[data-officer="${mine[1]}"]`);
  await page.waitForSelector('.ofcard-modal');
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/2-choose.png` });
  await click('.ofcard-modal .btn:has-text("선택하기")');
  check(await page.getAttribute('.ruins-panel', 'data-hero') === mine[1], '고른 장수가 선다');
  check(campSolo(await now()) === mine[0], '군막의 1인 출전은 그대로다');
  await toStage('gang-yu');
  check(await page.getAttribute('.ruins-panel', 'data-hero') === mine[0], '다른 전장은 안 바뀐다');

  if (process.env['BATTLE'] !== '0') {
    type Pb = { phase: string; canLeave: boolean; submit: (i: unknown) => boolean; state: { phase: string; solo?: string; activeUnit: string | null; units: Record<string, { alive: boolean }> } };
    const pb = <T,>(f: (p: Pb) => T): Promise<T> => page.evaluate(`(${String(f)})(window.__battle.scene.debugPlayback)`) as Promise<T>;
    const ready = async (): Promise<void> => {
      await page.waitForFunction(() => (window as unknown as { __battle?: { scene?: { debugPlayback?: unknown } } }).__battle?.scene?.debugPlayback, undefined, { timeout: 40_000 });
      await page.waitForSelector('#frame:not([data-booting])', { timeout: 20_000 });
    };
    const scoutOff = async (): Promise<void> => { await page.waitForTimeout(1500); await page.click('[data-action="scoutDone"], #ctx-prep button.primary, #ctx-prep .btn', { timeout: 4000 }).catch(() => undefined); };
    /** 내 차례마다 대기 — `max`번 두면 멈춘다. 다른 장수의 차례에서 멈추면 어긋난 것이다 */
    let turns = 0;
    const wait = async (max: number, ms: number): Promise<void> => {
      const end = Date.now() + ms;
      while (turns < max && Date.now() < end && !(await count('[data-screen="ruinsResult"]'))) {
        const r = await pb((p) => (p.phase === 'awaitingInput' ? { mine: p.state.activeUnit === p.state.solo, sent: p.submit({ t: 'endTurn' }) } : null)).catch(() => null);
        if (r && !r.mine) { check(false, '내 장수가 아닌 차례가 나에게 왔다'); return; }
        if (r?.sent) turns += 1;
        await page.waitForTimeout(150);
      }
    };

    console.log('3. 전투');
    if (process.env['STAGE']) await toStage(process.env['STAGE']);
    await click('[data-action="ruinsGo"]');
    await ready();
    check((await now()).grain === 17, '군량 3이 나갔다');
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${SHOTS}/3-scout.png` });
    await scoutOff();
    await page.waitForFunction(() => (window as unknown as { __battle: { scene: { debugPlayback: Pb } } }).__battle.scene.debugPlayback.phase === 'awaitingInput', undefined, { timeout: 80_000 });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${SHOTS}/3-turn.png` });
    const rests = process.env['STAGE'] === 'yuk-son' ? 1 : 2; // 이릉은 두 차례를 쉬면 유비가 쓰러져 판이 끝난다
    await wait(rests, 120_000); // 화소연영처럼 연출이 긴 판이 있다
    await page.screenshot({ path: `${SHOTS}/3-mid.png` });
    check(await until((p) => (p.aiBattle?.intents?.length ?? 0) >= rests), '둔 수가 서버에 남는다');
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.scr-title, #frame.battle', { timeout: 20_000 });
    if (await count('.scr-title')) await click('[data-action="loginOpen"]').catch(() => undefined);
    await ready();
    check((await pb((p) => p.state.solo)) !== undefined, '새로 고치면 그 판으로 돌아온다');
    // 연출 중에 낸 수는 버려진다 — 받아들일 때까지 낸다
    const quit = async (): Promise<void> => {
      for (let i = 0; i < 200 && !(await count('[data-screen="ruinsResult"]')); i += 1) {
        await pb((p) => p.phase === 'awaitingInput' && p.submit({ t: 'surrender' })).catch(() => false);
        await page.waitForTimeout(200);
      }
    };
    await scoutOff();
    await quit();
    await page.waitForSelector('[data-screen="ruinsResult"][data-won="0"]', { timeout: 20_000 });
    await page.waitForTimeout(2500);
    await page.screenshot({ path: `${SHOTS}/3-lose.png` });
    check(meritOf(await now()) === 0 && !(await now()).aiBattle, '물러나면 지고 아무것도 안 는다');

    console.log('4. 이긴 판 — 막바지부터 이어 둔다');
    const plant = winning(await now(), mine[0]!);
    await saveProfileTrusted(uid, plant);
    turns = 0;
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.scr-title, #frame.battle', { timeout: 20_000 });
    if (await count('.scr-title')) await click('[data-action="loginOpen"]').catch(() => undefined);
    await ready();
    await wait(9, 90_000);
    await page.waitForSelector('[data-screen="ruinsResult"]', { timeout: 60_000 });
    const won = await page.getAttribute('[data-screen="ruinsResult"]', 'data-won') === '1';
    if (won) await page.waitForSelector('[data-field="gain-merit"][data-n="10"]', { timeout: 9000 });
    await page.waitForTimeout(2000);
    await page.screenshot({ path: `${SHOTS}/4-result.png` });
    const p = await now();
    const best = p.jungwon?.ruins?.['gang-yu'];
    const rows = (await pool.query<{ score: number }>('select score from ruins_scores where uid = $1', [uid])).rows;
    console.log(`  · ${won ? '이겼다' : '졌다'} — 점수 ${best?.score ?? 0} · 전공 ${meritOf(p)}`);
    check(won && !p.aiBattle, '이긴 판이 정산됐다');
    check(won ? meritOf(p) === 10 && rows[0]?.score === best?.score && !!best : meritOf(p) === 0 && rows.length === 0, '전공과 순위 표가 결과대로다');
    if (won) {
      await page.mouse.click(MIN_SPEC.width / 2, MIN_SPEC.height * 0.4);
      await page.waitForSelector('[data-field="ruinsParts"]', { timeout: 6000 });
      await page.waitForTimeout(1500);
      await page.screenshot({ path: `${SHOTS}/4-parts.png` });
      const wide: string[] = [];
      for (const lang of LANGS) {
        await page.evaluate(async ([l, url]) => { (await import(/* @vite-ignore */ url!)).setLang(l); }, [lang, i18nUrl]);
        await page.waitForTimeout(150);
        const rows6 = await page.evaluate(() => [...document.querySelectorAll('.ruins-parts p')].map((e) => Math.round(e.getBoundingClientRect().height)));
        if (Math.max(...rows6) > 26) wide.push(`${lang} ${rows6.join('/')}`);
      }
      check(wide.length === 0, `점수 내역이 열 언어에서 한 줄씩이다 ${wide.join(' | ')}`);
    }
    await click('[data-action="ruinsBack"]');
    await page.waitForSelector('.ruins-panel');
    await page.waitForTimeout(1500);
    if (won) check((await page.textContent('.ruins-nm small'))!.endsWith(`· ${best!.score}점 · 1위`) && await page.getAttribute('.ruins-panel', 'data-ruins') === 'gang-yu' && await page.getAttribute('[data-field="ruinsCleared"]', 'data-n') === '1', '메인에 점수와 순위가 선다');
    await page.screenshot({ path: `${SHOTS}/4-main.png` });


    console.log('5. 내 장수가 쓰러진 뒤');
    await saveProfileTrusted(uid, falling(await now(), mine[0]!));
    turns = 0;
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.scr-title, #frame.battle', { timeout: 20_000 });
    if (await count('.scr-title')) await click('[data-action="loginOpen"]').catch(() => undefined);
    await ready();
    await wait(1, 40_000);
    await page.waitForFunction(() => (window as unknown as { __battle: { scene: { debugPlayback: Pb } } }).__battle.scene.debugPlayback.canLeave, undefined, { timeout: 60_000 });
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${SHOTS}/5-down.png` });
    await click('#bexit');
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${SHOTS}/5-ask.png` });
    await click('[data-modal="surrender"] [data-action="surrender"]');
    await page.waitForSelector('[data-screen="ruinsResult"][data-won="0"]', { timeout: 20_000 });
    check(!(await now()).aiBattle, '차례를 안 기다리고 [항복]으로 물러난다');
  }
  check(errors.length === 0, `콘솔 오류 없음 ${errors.join(' | ')}`);
  console.log(failed ? '\n✗ 옛 전장 — 실패가 있다' : `\n✓ 옛 전장 한 바퀴 — 사진 ${SHOTS}`);
} catch (e) {
  failed = true;
  console.error(`  ✗ ${e instanceof Error ? e.message.split('\n').slice(0, 3).join(' ') : String(e)}`);
  await browser.contexts()[0]?.pages()[0]?.screenshot({ path: `${SHOTS}/fail.png` }).catch(() => undefined);
} finally {
  await browser.close();
  await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${uid}`, { method: 'DELETE', headers: admin });
  process.exit(failed ? 1 : 0);
}
