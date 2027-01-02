/**
 * 계정 삭제 눈 확인 (2027-01-02) — 환경설정의 [계정 삭제] → 무엇이 사라지나 → 한 번 더 → (막힘) → 지웠다 → 간판.
 *
 *   SHOTS=<dir> npm run look:erase      # 5173 · 게임 API(8787) 필요
 *
 * 열 언어로 두 판을 열어 **넘치지 않는가 · 판 크기가 같은가**를 재고, 진짜로 지워서 계정이 없어졌는지와 기기에 이메일이 안 남았는지를 본다.
 */
import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { createProfile } from '@samchess/meta';
import { MIN_SPEC, MIN_SPEC_PORTRAIT } from './minSpec.ts';
import { refuseProduction } from './devOnly.ts';
import { shotDir } from './shotDir.ts';
import { pool } from '../packages/server-api/src/db.ts';
import { saveProfileTrusted } from '../packages/server-api/src/profileStore.ts';

refuseProduction('look:erase');
const BASE = process.env['BASE'] ?? 'http://localhost:5173';
const SHOTS = process.env['SHOTS'] ?? shotDir('erase_ux');
const URL_ = process.env['SUPABASE_URL']!;
const SECRET = process.env['SUPABASE_SECRET_KEY']!;
const email = `erase-${randomUUID().slice(0, 8)}@samchess.test`;
const password = randomUUID();
const c = await fetch(`${URL_}/auth/v1/admin/users`, {
  method: 'POST', headers: { apikey: SECRET, Authorization: `Bearer ${SECRET}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ email, password, email_confirm: true }),
});
const uid = ((await c.json()) as { id: string }).id;
const browser = await chromium.launch();
try {
  await saveProfileTrusted(uid, { ...createProfile(`낙양${randomUUID().slice(0, 4)}`, 7), gold: 1280 });
  const page = await browser.newPage({ viewport: MIN_SPEC_PORTRAIT, deviceScaleFactor: MIN_SPEC.dpr });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => { if (!localStorage.getItem('samchess.lang')) localStorage.setItem('samchess.lang', 'ko'); });
  await page.goto(`${BASE}/?guides=off`, { waitUntil: 'networkidle' });
  await page.click('[data-action="loginOpen"]');
  await page.fill('[data-modal="login"] [data-field="email"]', email);
  await page.fill('[data-modal="login"] [data-field="password"]', password);
  await page.click('[data-modal="login"] [data-action="enter"]');
  await page.waitForSelector('#frame:not([data-sky]) .scr-main', { timeout: 30_000 });
  const shot = (n: string) => page.screenshot({ path: `${SHOTS}/erase-${n}.png` });
  const settings = async (): Promise<void> => {
    await page.click('.scr-main [data-action="settings"]');
    await page.waitForSelector('[data-modal="settings"]');
  };
  /** 판의 높이와 넘침 — 판 · 단추 · 본문 어느 것도 제 칸을 넘지 않아야 한다 */
  const measure = (modal: string) => page.$eval(`.modal[data-modal="${modal}"], [data-modal="${modal}"] .modal`, (m) => ({
    h: Math.round(m.getBoundingClientRect().height),
    over: [m, ...m.querySelectorAll('.btn, .erase-body, .erase-list, .modal-ttl')]
      .filter((e) => e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1).map((e) => e.className),
    lines: [...m.querySelectorAll<HTMLElement>('.set-acct .btn')].map((b) => { const r = document.createRange(); r.selectNodeContents(b); return new Set([...r.getClientRects()].filter((x) => x.width > 2).map((x) => Math.round(x.top / 8))).size; }),
  }));

  /** 사진은 정본과 긴 언어만 — 재는 것은 열 언어 전부 */
  const SHOOT = new Set(['ko', 'mn', 'pt_PT', 'it']);
  const sizes: Record<string, unknown[]> = {};
  for (const lang of ['en', 'es_419', 'it', 'ja', 'mn', 'pt_BR', 'pt_PT', 'zh_Hans', 'zh_Hant', 'ko']) {
    await settings();
    await page.click(`[data-modal="settings"] [data-lang="${lang}"]`);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const s = await measure('settings');
    if (SHOOT.has(lang)) await shot(`1-settings-${lang}`);
    await page.click('[data-modal="settings"] [data-action="accountDelete"]');
    const a = await measure('accountDelete');
    if (SHOOT.has(lang)) await shot(`2-what-${lang}`);
    await page.click('[data-action="eraseNext"]');
    const b = await measure('accountDelete');
    if (SHOOT.has(lang)) await shot(`3-sure-${lang}`);
    await page.click('[data-action="eraseCancel"]');
    assert.equal(await page.$('[data-modal="accountDelete"]'), null);
    sizes[lang] = [s, a, b];
    console.log(lang, JSON.stringify(sizes[lang]));
  }

  const go = async (): Promise<void> => {
    await settings();
    await page.click('[data-action="accountDelete"]');
    await page.click('[data-action="eraseNext"]');
    await page.click('[data-action="eraseConfirm"]');
  };
  await pool.query(`update profiles set data = jsonb_set(data, '{jungwon}', $2::jsonb) where uid = $1`, [uid, JSON.stringify({ arena: [{ match: 'ux', at: Date.now() }] })]);
  await go();
  await page.waitForSelector('[data-step="blocked"]', { timeout: 15_000 });
  await shot('4-blocked');
  assert.equal((await pool.query('select 1 from auth.users where id = $1', [uid])).rowCount, 1);
  await page.click('[data-action="eraseClose"]');
  await pool.query(`update profiles set data = data - 'jungwon' where uid = $1`, [uid]);
  await go();
  await page.waitForSelector('[data-step="done"]', { timeout: 15_000 });
  await shot('5-done');
  assert.equal((await pool.query('select 1 from auth.users where id = $1', [uid])).rowCount, 0, '화면은 지웠다는데 계정이 남았다');
  await page.click('[data-action="eraseDone"]');
  await page.waitForSelector('.scr-title', { timeout: 10_000 });
  const left = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('samchess.')));
  assert.ok(!left.some((k) => /session|lastEmail|cache/.test(k)), `기기에 남았다 — ${left}`);
  await shot('6-title');
  const bad = Object.entries(sizes).flatMap(([l, v]) => (v as { over: string[]; lines: number[] }[]).flatMap((x, i) => [...x.over.map((o) => `${l}#${i} 넘침 ${o}`), ...x.lines.filter((n) => n > 1).map(() => `${l} 단추 두 줄`)]));
  const hs = new Set(Object.values(sizes).flatMap((v) => (v as { h: number }[]).slice(1).map((x) => x.h)));
  if (hs.size > 1) bad.push(`삭제 판 높이가 갈린다 — ${[...hs]}`);
  const hset = new Set(Object.values(sizes).map((v) => (v as { h: number }[])[0]!.h));
  if (hset.size > 1) bad.push(`설정 판 높이가 갈린다 — ${[...hset]}`);
  assert.deepEqual([bad, errors], [[], []]);
  console.log(`✓ 열 언어 · 막힘 · 삭제 · 간판 — ${SHOTS}`);
} finally {
  await browser.close();
  await pool.query('delete from admin_audit_log where target_uid = $1', [uid]);
  await pool.query('delete from auth.users where id = $1', [uid]);
  await pool.end();
}
