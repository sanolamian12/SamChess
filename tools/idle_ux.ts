/**
 * 휴면 도시 눈 확인 (2026-12-28, 로드맵 결정 39) — 시험 계정 하나로 메인 · 농지 · 태학 · 대장간 · 병원 · 장터를 찍고, 막힌 것과 까닭을 읽는다.
 *
 *   MODE=idle BASE=http://localhost:5173 node --experimental-strip-types --env-file=.env tools/idle_ux.ts
 *
 * `MODE` = `idle`(휴면) · `stipend`(녹봉 12일) · `reclaim`(개간기). `UI_LANG=mn` 언어. 작동 줄이 넘치면 ✗
 */
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { BASICS_TAB, GUIDE_IDS, applyInjuries, completeTutorial, createProfile, forgeCandidates, gameDay, markGuideSeen } from '@samchess/meta';
import type { OfficerId } from '@samchess/rules';
import { pool } from '../packages/server-api/src/db.ts';
import { saveProfileTrusted } from '../packages/server-api/src/profileStore.ts';
import { shotDir } from './shotDir.ts';
import { MIN_SPEC, MIN_SPEC_PORTRAIT } from './minSpec.ts';
const BASE = process.env['BASE'] ?? 'http://localhost:5173', SHOTS = process.env['SHOTS'] ?? shotDir('idle_ux'), LANG = process.env['UI_LANG'] ?? 'ko';
const MODE = process.env['MODE'] ?? 'idle';
const URL_ = process.env['SUPABASE_URL']!, S = process.env['SUPABASE_SECRET_KEY']!;
const headers = { apikey: S, Authorization: `Bearer ${S}`, 'Content-Type': 'application/json' };
const DAY = 86_400_000, now = Date.now();
const email = `idle-ux-${randomUUID()}@samchess.test`, password = randomUUID();
const uid = ((await (await fetch(`${URL_}/auth/v1/admin/users`, { method: 'POST', headers, body: JSON.stringify({ email, password, email_confirm: true }) })).json()) as { id: string }).id;
const b = await chromium.launch();
let bad = 0;
const check = (ok: boolean, what: string): void => { console.log(ok ? '✓' : '✗', LANG, MODE, what); if (!ok) bad++; };
try {
  let p = createProfile(`휴면성${Math.floor(Math.random() * 9000 + 1000)}`, 31);
  for (const id of BASICS_TAB) p = completeTutorial(p, id).profile;
  for (const id of GUIDE_IDS) p = markGuideSeen(p, id);
  p = {
    ...p, gold: 320, cityLevel: 5, joinedAt: now - (MODE === 'reclaim' ? 4 : 31) * DAY,
    buildings: { ...p.buildings, palace: 5, market: 3, farm: 3, academy: 3, forge: 3, hospital: 3 },
    ...(MODE === 'stipend' ? { stipend: { until: now + 12 * DAY - 60_000, passes: 1 } } : {}),
  };
  p = { ...p, forge: { done: [{ level: 1, items: [forgeCandidates(p, 1)[0]!.id], doneAt: now - 5 * DAY }] } };
  // 오늘 도적떼는 이미 물리쳤다 — 출몰 팝업이 메인을 가린다
  p = { ...p, raid: { day: gameDay(now), bandits: 1, spawnedAt: now - 3_600_000, grainAtSpawn: 0, rateAtSpawn: 1, status: 'won' } };
  p = applyInjuries(p, [{ officer: Object.keys(p.roster)[0] as OfficerId, wounds: { overkill: true } }], now);
  await saveProfileTrusted(uid, p);
  const page = await b.newPage({ viewport: { ...MIN_SPEC_PORTRAIT }, deviceScaleFactor: MIN_SPEC.dpr });
  page.setDefaultTimeout(12_000);
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.evaluate((l) => { localStorage.clear(); localStorage.setItem('samchess.lang', l); }, LANG);
  await page.reload({ waitUntil: 'networkidle' });
  await page.click('[data-action="loginOpen"]');
  await page.fill('[data-field="email"]', email); await page.fill('[data-field="password"]', password);
  await page.click('[data-action="enter"]');
  await page.waitForSelector('#frame:not([data-sky]):not([data-arrive]) .scr-main'); await page.waitForTimeout(800);
  const on = MODE === 'idle' ? '0' : '1';
  const shot = (n: string): Promise<unknown> => page.screenshot({ path: `${SHOTS}/${LANG}-${MODE}-${n}.png` });
  const home = async (): Promise<void> => {
    for (let i = 0; i < 4 && !await page.$('.scr-main'); i++) { await page.locator('[data-action="home"]').first().click({ force: true, timeout: 3000 }).catch(() => undefined); await page.waitForTimeout(700); }
    await page.waitForSelector('.scr-main'); await page.waitForTimeout(500);
  };
  check(await page.locator(`[data-field="workSeal"][data-on="${on}"]`).count() === 1, '메인의 인장'); await shot('main');
  await page.click('[data-place="market"]', { force: true }); await page.click('[data-banner="items"]'); await page.waitForTimeout(1800);
  check((await page.locator('.stw[data-say="forgeAsleep"]').count() === 1) === (MODE === 'idle'), '장터 — 병기가 내려간 까닭'); await shot('market');
  await home();
  for (const id of ['farm', 'academy', 'forge', 'hospital']) {
    for (let i = 0; i < 8 && !await page.locator(`.scr-building-${id}`).count(); i++) {
      if (!await page.$(`[data-place="${id}"]`)) await page.click('.city-gate rect', { force: true }).catch(() => undefined);
      else await page.click(`[data-place="${id}"]`, { force: true, timeout: 2000 }).catch(() => undefined);
      await page.waitForTimeout(900);
    }
    await page.waitForSelector(`.scr-building-${id} .bst-work[data-on="${on}"]`); await page.waitForTimeout(1500);
    const over = await page.evaluate(() => { const w = document.querySelector<HTMLElement>('.bst-work')!; return w.scrollWidth - w.clientWidth; });
    check(over <= 0, `${id} 작동 줄이 한 줄에 든다 (${over})`);
    if (id === 'academy' || id === 'forge') check(await page.locator('[data-action="openResearch"]').isDisabled() === (MODE === 'idle'), `${id} 연구 단추`);
    const say = await page.locator('.stw[data-say]').evaluateAll((els) => els.map((e) => e.getAttribute('data-say')).join());
    check((say !== '') === (MODE === 'idle'), `${id} 말 = ${say || '없음'}`);
    await shot(id);
    if (id === 'hospital') {
      await page.click('[data-action="admit"]', { force: true }); await page.click('[data-action="pickPatient"] >> nth=0', { force: true }); await page.waitForTimeout(1200);
      check((await page.locator('[data-modal="officerPick"]').count() === 0) === (MODE === 'idle'), '병원 — 새 입원'); await shot('ward');
    }
    await home();
  }
} catch (e) { bad++; console.log('✗', LANG, MODE, String(e).split('\n')[0]); await b.contexts()[0]?.pages()[0]?.screenshot({ path: `${SHOTS}/${LANG}-${MODE}-fail.png` });
} finally {
  await b.close();
  await fetch(`${URL_}/auth/v1/admin/users/${uid}`, { method: 'DELETE', headers });
  await pool.end();
}
if (bad) process.exit(1);
