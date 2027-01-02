/**
 * 동의 화면 눈 확인 (2027-01-02, 수익 모델 ③-3) — 계정 생성의 확인란 · 입장 때의 약관 동의 · 결제 전 확인 · 지불 거절을 알리는 우편.
 *
 *   SHOTS=<dir> PART=join npm run look:consent      # 5173 · 게임 API(8787, 가짜 결제사) 필요
 *   SHOTS=<dir> PART=pay  npm run look:consent      # 둘은 서로 다른 계정이라 나란히 돌려도 된다 (없으면 차례로 둘 다)
 *
 * 열 언어로 판 높이가 같은지 · 넘치지 않는지를 재고(사진은 한국어 · 몽골어 · 이탈리아어), 진짜 계정으로 안 누르면 못 들어가고 못 사는지를 본다.
 */
import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import type { Page } from 'playwright';
import { BASICS_TAB, GUIDE_IDS, LEGAL_VERSIONS, MIN_AGE, completeTutorial, createProfile, markGuideSeen } from '@samchess/meta';
import { MIN_SPEC, MIN_SPEC_PORTRAIT } from './minSpec.ts';
import { refuseProduction } from './devOnly.ts';
import { shotDir } from './shotDir.ts';
import { pool } from '../packages/server-api/src/db.ts';
import { saveProfileTrusted } from '../packages/server-api/src/profileStore.ts';
import { NOTICE_TITLE, noticeBody } from '../packages/server-api/src/pay/disputes.ts';

refuseProduction('look:consent');
const BASE = process.env['BASE'] ?? 'http://localhost:5173', SHOTS = process.env['SHOTS'] ?? shotDir('consent_ux');
const URL_ = process.env['SUPABASE_URL']!, S = process.env['SUPABASE_SECRET_KEY']!;
const headers = { apikey: S, Authorization: `Bearer ${S}`, 'Content-Type': 'application/json' };
const LANGS = ['ko', 'en', 'es_419', 'it', 'ja', 'mn', 'pt_BR', 'pt_PT', 'zh_Hans', 'zh_Hant'];
const SHOOT = new Set(['ko', 'mn', 'it']);
// `consent`로 시작하는 시험 계정만 서버가 동의를 묻는다(`server-api/src/consent.ts`)
const email = `consent-${randomUUID().slice(0, 8)}@samchess.test`, password = randomUUID();
const uid = ((await (await fetch(`${URL_}/auth/v1/admin/users`, { method: 'POST', headers, body: JSON.stringify({ email, password, email_confirm: true }) })).json()) as { id: string }).id;
const b = await chromium.launch();

const open = async (lang: string): Promise<Page> => {
  const page = await (await b.newContext({ viewport: { ...MIN_SPEC_PORTRAIT }, deviceScaleFactor: MIN_SPEC.dpr })).newPage();
  page.setDefaultTimeout(40_000);
  await page.addInitScript((l) => localStorage.setItem('samchess.lang', l), lang);
  await page.goto(`${BASE}/?guides=off`, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  return page;
};
const login = async (page: Page): Promise<void> => {
  await page.click('[data-action="loginOpen"]');
  await page.fill('[data-modal="login"] [data-field="email"]', email);
  await page.fill('[data-modal="login"] [data-field="password"]', password);
  await page.click('[data-modal="login"] [data-action="enter"]');
  await page.waitForSelector('[data-modal="joinConsent"]');
  await page.waitForTimeout(500);
};
/** 판의 높이 · 넘친 것 · 가장 작은 글자 */
const measure = (page: Page, modal: string) => page.evaluate((m) => {
  const el = document.querySelector(`.modal[data-modal="${m}"], [data-modal="${m}"] .modal`)!;
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
  const r = el.getBoundingClientRect(), f = document.querySelector('#frame')!.getBoundingClientRect();
  return {
    h: Math.round(r.height), inside: r.top >= f.top - 1 && r.bottom <= f.bottom + 1,
    over: [el, ...el.querySelectorAll('.btn, .cst-body, .cst-check, .row, .modal-ttl, .pay-head')].filter((e) => e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1).map((e) => e.className),
    small: [...el.querySelectorAll('.cst-check span, .row, .btn, .cst-links > *')].map((e) => parseFloat(getComputedStyle(e).fontSize) / rem).reduce((a, x) => Math.min(a, x), 9),
  };
}, modal);

try {
  let p = createProfile(`동의성${randomUUID().slice(0, 4)}`, 7);
  for (const id of BASICS_TAB) p = completeTutorial(p, id).profile;
  for (const id of GUIDE_IDS) p = markGuideSeen(p, id);
  await saveProfileTrusted(uid, { ...p, gold: -95, payDebt: true });

  const sizes: Record<string, number[]> = { signup: [], joinConsent: [], payConsent: [] };
  const note = async (page: Page, lang: string, modal: string): Promise<void> => {
    const m = await measure(page, modal);
    sizes[modal]!.push(m.h);
    const good = m.inside && m.over.length === 0 && m.small >= .895;
    console.log(good ? '✓' : '✗', lang, modal, JSON.stringify(m));
    if (!good) process.exitCode = 1;
    if (SHOOT.has(lang)) await page.screenshot({ path: `${SHOTS}/${modal}-${lang}.png` });
  };
  const PART = process.env['PART'] ?? 'join,pay';
  const lanes = (each: (lang: string) => Promise<void>): Promise<unknown> => {
    const queue = [...LANGS];
    return Promise.all([0, 1, 2].map(async () => { for (let l = queue.shift(); l; l = queue.shift()) await each(l); }));
  };
  if (PART.includes('join')) {
  // 가입 판 · 입장 판 — 언어마다 창 하나, 셋씩 나란히
  await lanes(async (lang) => {
      const page = await open(lang);
      await page.click('[data-action="signupOpen"]');
      assert.equal(await page.isDisabled('[data-action="signup"]'), true, '누르기 전에는 가입이 꺼져 있다');
      await note(page, lang, 'signup');
      await page.check('[data-modal="signup"] [data-field="age"]');
      assert.equal(await page.isDisabled('[data-action="signup"]'), true, '하나만으로는 안 켜진다');
      await page.check('[data-modal="signup"] [data-field="terms"]');
      assert.equal(await page.isDisabled('[data-action="signup"]'), false);
      await page.click('[data-modal="signup"] [data-action="loginCancel"]');
      await login(page);
      await note(page, lang, 'joinConsent');
      await page.context().close();
  });

  const page = await open('ko');
  await login(page);
  assert.equal(await page.isDisabled('[data-action="consentAgree"]'), true);
  await page.click('[data-action="consentErase"]');
  await page.waitForSelector('[data-modal="accountDelete"]');
  await page.click('[data-action="eraseCancel"]');
  await page.click('[data-action="consentLeave"]');
  await page.waitForSelector('[data-modal="joinConsent"]', { state: 'detached' });
  await page.waitForTimeout(600);
  assert.equal(await page.$('.scr-main'), null, '동의하지 않으면 간판에 남는다');
  console.log('✓ 동의하지 않으면 간판에 남는다 · 계정 삭제로 가는 길');
  await page.reload({ waitUntil: 'networkidle' });
  await page.click('[data-action="loginOpen"]');
  await page.waitForSelector('[data-modal="joinConsent"]');
  await page.check('[data-modal="joinConsent"] [data-field="age"]');
  await page.check('[data-modal="joinConsent"] [data-field="terms"]');
  await page.click('[data-action="consentAgree"]');
  await page.waitForSelector('#frame:not([data-sky]):not([data-arrive]) .scr-main');
  assert.equal((await pool.query('select 1 from account_consents where uid = $1', [uid])).rowCount, 1);
  console.log('✓ 동의하면 들어가고 한 줄이 적힌다');
  }

  if (PART.includes('pay')) {
  await pool.query('insert into account_consents (uid, terms, privacy, min_age) values ($1, $2, $3, $4)', [uid, LEGAL_VERSIONS.terms, LEGAL_VERSIONS.privacy, MIN_AGE]);
  await pool.query(`insert into mail (sent_at, expires_at, target_uid, title, body, rewards, sent_by) values (now(), now() + interval '1 day', $1, $2, $3, '[]', 'pay:notice')`,
    [uid, JSON.stringify(NOTICE_TITLE), JSON.stringify(noticeBody('2027-01-02'))]);
  await lanes(async (lang) => {
    const page = await open(lang);
    await page.click('[data-action="loginOpen"]');
    await page.fill('[data-modal="login"] [data-field="email"]', email);
    await page.fill('[data-modal="login"] [data-field="password"]', password);
    await page.click('[data-modal="login"] [data-action="enter"]');
    await page.waitForSelector('#frame:not([data-sky]):not([data-arrive]) .scr-main');
    await page.waitForTimeout(600);
    await page.click('[data-action="mail"]');
    await page.click('[data-modal="mail"] .mail-row');
    await page.waitForSelector('[data-field="mailBody"]');
    await page.waitForTimeout(500);
    const cut = await page.$eval('.mail-body-scroll', (e) => e.scrollHeight - e.clientHeight);
    console.log(cut <= 1 ? '✓' : '✗', lang, '알리는 우편 — 잘린 높이', cut);
    if (cut > 1) process.exitCode = 1;
    if (SHOOT.has(lang)) await page.screenshot({ path: `${SHOTS}/notice-${lang}.png` });
    await page.click('[data-field="mailBody"] .mail-back');
    await page.click('[data-action="mailClose"]');
    await page.click('[data-place="market"]', { force: true });
    await page.click('[data-action="openGold"]');
    await page.waitForSelector('.stw[data-say="goldDebt"]');
    await page.waitForTimeout(900);
    if (SHOOT.has(lang)) await page.screenshot({ path: `${SHOTS}/debt-${lang}.png` });
    // 말풍선이 카드 위에 떠 있다 — 좌표가 아니라 카드에 곧장 누른다
    await page.locator('[data-product="packHahu"]:not([disabled])').dispatchEvent('click');
    await page.waitForSelector('[data-modal="payConsent"]');
    await page.waitForTimeout(300);
    await note(page, lang, 'payConsent');
    if (lang === 'ko') {
      assert.equal(await page.isDisabled('[data-action="consentPay"]'), true);
      await page.check('[data-modal="payConsent"] [data-field="agree"]');
      assert.equal(await page.isDisabled('[data-action="consentPay"]'), true, '성년 확인도 있어야 한다');
      await page.check('[data-modal="payConsent"] [data-field="adult"]');
      await page.click('[data-action="consentPay"]');
      await page.frameLocator('.pay-frame').locator('#pay').waitFor();
      assert.ok((await pool.query<{ v: string | null }>('select consent_version as v from payment_orders where uid = $1', [uid])).rows[0]?.v);
      console.log('✓ 동의해야 결제창이 열리고 주문에 동의한 글의 버전이 남는다');
      await page.click('[data-action="payClose"]');
      await page.waitForTimeout(1200);
    }
    await page.context().close();
  });
  }

  for (const [k, v] of Object.entries(sizes)) {
    if (!v.length) continue;
    const same = Math.max(...v) - Math.min(...v) <= 2;
    console.log(same ? '✓' : '✗', k, `열 언어의 판 높이 ${Math.min(...v)}–${Math.max(...v)}px`);
    if (!same) process.exitCode = 1;
  }
} finally {
  await b.close();
  await pool.query('delete from payment_events where order_id in (select order_id from payment_orders where uid = $1)', [uid]).catch(() => null);
  await pool.query('delete from mail where target_uid = $1', [uid]).catch(() => null);
  await pool.query('delete from payment_orders where uid = $1', [uid]).catch((e: Error) => console.log('주문을 못 지움', e.message));
  await fetch(`${URL_}/auth/v1/admin/users/${uid}`, { method: 'DELETE', headers });
  await pool.end();
}
