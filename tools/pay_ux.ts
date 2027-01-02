/**
 * 금화 충전 · 게임 안 결제창 눈 확인 (2026-12-27, 수익 모델 ③-4) — 시험 계정을 심어 세 쪽을 찍고 판 높이를 적는다.
 *
 *   SHOTS=<dir> BASE=http://localhost:5173 node --experimental-strip-types --env-file=.env tools/pay_ux.ts
 *
 * `UI_LANG=mn` 언어 · `LEFT=2` 녹봉이 이틀 남은 계정 · `BUY=1` 가짜 결제사로 패키지 · 녹봉 · 금화를 사며 완료 화면까지 ·
 * `LOCK=ko,en,…` 궁궐이 꽉 찬 계정으로 용병 시장의 「궁궐 증축 필요」 판을 언어마다 찍고, 글자가 판 안에 드는지 잰다(다른 것은 안 본다) ·
 * `STRIPE=1` 진짜 Stripe 창을 열고 닫기(서버가 `SAMCHESS_PAY_PROVIDER=stripe`일 때, 결제는 안 한다)
 */
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { OFFICERS, type OfficerId } from '@samchess/data';
import { BASICS_TAB, GUIDE_IDS, completeTutorial, createProfile, markGuideSeen, newInstance, poolCap, poolUsed } from '@samchess/meta';
import { pool } from '../packages/server-api/src/db.ts';
import { getProfile, saveProfileTrusted } from '../packages/server-api/src/profileStore.ts';
import { shotDir } from './shotDir.ts';
import { MIN_SPEC, MIN_SPEC_PORTRAIT } from './minSpec.ts';
const BASE = process.env['BASE'] ?? 'http://localhost:5173', SHOTS = process.env['SHOTS'] ?? shotDir('pay_ux'), LANG = process.env['UI_LANG'] ?? 'ko';
const URL_ = process.env['SUPABASE_URL']!, S = process.env['SUPABASE_SECRET_KEY']!;
const headers = { apikey: S, Authorization: `Bearer ${S}`, 'Content-Type': 'application/json' };
const email = `gold-ux-${randomUUID()}@samchess.test`, password = randomUUID();
const uid = ((await (await fetch(`${URL_}/auth/v1/admin/users`, { method: 'POST', headers, body: JSON.stringify({ email, password, email_confirm: true }) })).json()) as { id: string }).id;
const b = await chromium.launch();
try {
  let p = createProfile(`충전성${Math.floor(Math.random() * 9000 + 1000)}`, 31);
  for (const id of BASICS_TAB) p = completeTutorial(p, id).profile;
  for (const id of GUIDE_IDS) p = markGuideSeen(p, id);
  await saveProfileTrusted(uid, { ...p, gold: 320, cityLevel: 5, buildings: { ...p.buildings, palace: 5, market: 5 }, ...(process.env['LEFT'] ? { stipend: { until: Date.now() + Number(process.env['LEFT']) * 86_400_000, passes: 1 } } : {}) });
  if (process.env['LOCK']) {
    let full = (await getProfile(uid))!;
    for (const { id } of OFFICERS) if (poolUsed(full) < poolCap(full) && !full.roster[id as OfficerId]) full = { ...full, roster: { ...full.roster, [id]: newInstance(id as OfficerId) } };
    await saveProfileTrusted(uid, full);
    await Promise.all(process.env['LOCK'].split(',').map(async (l) => {
      const page = await (await b.newContext({ viewport: { ...MIN_SPEC_PORTRAIT }, deviceScaleFactor: MIN_SPEC.dpr })).newPage(); page.setDefaultTimeout(40_000);
      await page.goto(BASE); await page.evaluate((x) => localStorage.setItem('samchess.lang', x), l); await page.reload({ waitUntil: 'networkidle' });
      await page.click('[data-action="loginOpen"]');
      await page.fill('[data-field="email"]', email); await page.fill('[data-field="password"]', password);
      await page.click('[data-action="enter"]');
      await page.waitForSelector('#frame:not([data-sky]):not([data-arrive]) .scr-main'); await page.waitForTimeout(800);
      await page.click('[data-place="market"]', { force: true }); await page.click('[data-banner="merc"]');
      await page.waitForSelector('.mkt-pack-lock'); await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(700);
      // 글자 줄의 실제 상자 ↔ 판 그림의 안쪽(양옆 쇠 장식 9% · 위아래 8%을 뺀 나무 칸)
      const m = await page.$$eval('.mkt-pack-lock > span', (els) => els.map((e) => {
        const p = e.getBoundingClientRect(), g = document.createRange(); g.selectNodeContents(e); const t = g.getBoundingClientRect();
        return { side: Math.min(t.left - p.left, p.right - t.right) - p.width * .09, tall: Math.min(t.top - p.top, p.bottom - t.bottom) - p.height * .08, lines: new Set([...g.getClientRects()].map((x) => Math.round(x.top))).size };
      }));
      const side = Math.min(...m.map((x) => x.side)), tall = Math.min(...m.map((x) => x.tall)), good = m.length === 3 && side >= 0 && tall >= 0;
      console.log(good ? '✓' : '✗', l, `좌우 여유 ${side.toFixed(1)}px · 위아래 여유 ${tall.toFixed(1)}px · ${m[0]?.lines}줄`); if (!good) process.exitCode = 1;
      await page.locator('.mkt-packs').first().screenshot({ path: `${SHOTS}/lock-${l}.png` });
    }));
  } else {
  const page = await b.newPage({ viewport: { ...MIN_SPEC_PORTRAIT }, deviceScaleFactor: MIN_SPEC.dpr });
  page.setDefaultTimeout(30_000);
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.evaluate((l) => { localStorage.clear(); localStorage.setItem('samchess.lang', l); }, LANG);
  await page.reload({ waitUntil: 'networkidle' });
  await page.click('[data-action="loginOpen"]');
  await page.fill('[data-field="email"]', email); await page.fill('[data-field="password"]', password);
  await page.click('[data-action="enter"]');
  await page.waitForSelector('#frame:not([data-sky]):not([data-arrive]) .scr-main');
  await page.waitForTimeout(800);
  await page.click('[data-place="market"]', { force: true });
  await page.click('[data-action="openGold"]');
  await page.waitForSelector('.mkt-pack'); await page.waitForTimeout(1200);
  page.on('console', (m) => { if (m.type() === 'error') console.log('✗ console', m.text()); });
  const height = (): Promise<number> => page.evaluate(() => Math.round(document.querySelector('.mkt-charge')!.getBoundingClientRect().height));
  const tag = (n: string): string => `${SHOTS}/${LANG}-${n}.png`;
  /** 결제 전 확인에 동의하고 결제창으로 (2027-01-02) */
  const agree = async (): Promise<void> => { await page.check('[data-modal="payConsent"] [data-field="adult"]'); await page.check('[data-modal="payConsent"] [data-field="agree"]'); await page.click('[data-action="consentPay"]'); };
  const next = async (): Promise<void> => { await page.click('.mkt-charge [data-dir="next"] button'); await page.waitForTimeout(500); };
  for (const n of ['1', '2', '3']) { console.log(LANG, `${n}쪽 판 높이`, await height()); await page.screenshot({ path: tag(n) });
    const over = await page.locator('.mkt-offer-perk, .mkt-offer-goods').evaluateAll((els) => els.map((e) => Math.round([...e.children].at(-1)!.getBoundingClientRect().right - (e.closest('.mkt-pack')!.getBoundingClientRect().right - 8))).filter((d) => d > 0));
    if (over.length) { console.log('✗', LANG, `${n}쪽 칸 밖으로 넘침`, over.join()); process.exitCode = 1; }
    if (n !== '3') await next(); }
  if (process.env['STRIPE']) {
    await page.click('.mkt-charge [data-dir="prev"] button'); await page.waitForTimeout(400); await page.click('.mkt-charge [data-dir="prev"] button'); await page.waitForTimeout(400);
    const t0 = Date.now();
    await page.click('[data-product="packHahu"]'); await agree();
    await page.waitForSelector('[data-field="payBody"] iframe'); console.log('iframe', Date.now() - t0, 'ms');
    await page.waitForTimeout(6000);
    const co = page.frameLocator('[data-field="payBody"] iframe').first();
    await page.screenshot({ path: tag('stripe') });
    await co.getByText(/^카드$/).first().click({ timeout: 5000 }).catch((e: Error) => console.log('카드 칸', e.message.split('\n')[0])); await page.waitForTimeout(2500);
    const box = page.locator('[data-field="payBody"]'); await box.hover(); await page.mouse.wheel(0, 3000); await page.waitForTimeout(800);
    console.log(JSON.stringify(await box.evaluate((el) => ({ h: el.clientHeight, all: el.scrollHeight, top: el.scrollTop, w: [el.clientWidth, el.scrollWidth] }))));
    await page.screenshot({ path: tag('stripe-end') });
    const t1 = Date.now(); const r = page.waitForResponse((x) => x.url().endsWith('/pay/close'));
    await page.click('[data-action="payClose"]'); console.log('닫기', await (await r).text(), Date.now() - t1, 'ms');
    await page.click('[data-product="packHahu"]'); await agree(); await page.waitForSelector('[data-field="payBody"] iframe'); console.log('곧바로 다시 열림');
  }
  if (process.env['BUY']) {
    for (let i = 0; i < 2; i++) { await page.click('.mkt-charge [data-dir="prev"] button'); await page.waitForTimeout(400); }
    await page.click('[data-product="packHahu"]'); await agree();
    const fr = page.frameLocator('.pay-frame');
    await fr.locator('#pay').waitFor(); await page.screenshot({ path: tag('pay') });
    await page.click('[data-action="payClose"]'); await page.waitForTimeout(1500);
    console.log('닫은 뒤 말', await page.locator('.stw[data-say]').count()); await page.waitForTimeout(800);
    await page.click('[data-product="packHahu"]'); await agree(); await fr.locator('#pay').click();
    await page.waitForSelector('[data-modal="goldDone"]'); await page.waitForTimeout(3500); await page.screenshot({ path: tag('done') });
    await page.locator('[data-modal="goldDone"] button').last().click(); await page.waitForTimeout(800); await page.screenshot({ path: tag('sold') });
    await page.click('[data-product="stipend30"]'); await agree(); await fr.locator('#pay').waitFor(); await fr.locator('#pay').click();
    await page.waitForSelector('[data-modal="goldDone"]'); await page.waitForTimeout(3500); await page.screenshot({ path: tag('stipdone') });
    await page.locator('[data-modal="goldDone"] button').last().click(); await page.waitForTimeout(800); await page.screenshot({ path: tag('stipon') });
    console.log('녹봉 칸', await page.locator('[data-product="stipend30"]').isDisabled(), await page.locator('[data-field="stipendLeft"]').textContent());
    await next(); await next(); await page.click('[data-product="gold800"]'); await agree(); await fr.locator('#pay').click();
    await page.waitForSelector('[data-modal="goldDone"]'); await page.waitForTimeout(3000); await page.screenshot({ path: tag('gold') });
  }
  }
} finally {
  await b.close();
  await fetch(`${URL_}/auth/v1/admin/users/${uid}`, { method: 'DELETE', headers });
  await pool.end();
}
