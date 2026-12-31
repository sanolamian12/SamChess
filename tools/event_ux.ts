/**
 * 이벤트 창 눈 확인 — 가운데 장 · 시대 소개 일곱 · 의상 갈래 소개 열 (2026-12-31, 수익 모델 ⑥-5)
 *
 *   SEASON=2027-samguk — 그 시즌이 사흘 전에 열린 것으로 친다(「이번 시즌」 장)
 *   CLEAN=1 — 개발용 파란 꺾쇠를 감추고 찍는다(운영 모습)
 *   SHOTS=<dir> UI_LANG=mn ONLY=card,era,skin node --experimental-strip-types --env-file=.env tools/event_ux.ts
 *
 * 필요한 것: `npm run dev`(5173) · 게임 API(8787). 시험 계정을 만들고 끝나면 지운다. 쪽마다 넘침 · 가장 작은 글자 · 판 크기를 잰다.
 */
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { BASICS_TAB, GUIDE_IDS, completeTutorial, createProfile, markGuideSeen } from '@samchess/meta';
import { pool } from '../packages/server-api/src/db.ts';
import { saveProfileTrusted } from '../packages/server-api/src/profileStore.ts';
import { MIN_SPEC, MIN_SPEC_PORTRAIT } from './minSpec.ts';
import { shotDir } from './shotDir.ts';

const BASE = process.env['BASE'] ?? 'http://localhost:5173';
const URL_ = process.env['SUPABASE_URL']!, SECRET = process.env['SUPABASE_SECRET_KEY']!;
const SHOTS = process.env['SHOTS'] ?? shotDir('event_ux');
const LANGS = (process.env['UI_LANG'] ?? 'ko').split(',');
const ONLY = (process.env['ONLY'] ?? 'card,era,skin').split(',');
const headers = { apikey: SECRET, Authorization: `Bearer ${SECRET}`, 'Content-Type': 'application/json' };

const email = `event-ux-${randomUUID()}@samchess.test`, password = randomUUID();
const made = await fetch(`${URL_}/auth/v1/admin/users`, { method: 'POST', headers, body: JSON.stringify({ email, password, email_confirm: true }) });
if (!made.ok) throw new Error(`계정 생성 실패 — ${made.status}`);
const uid = ((await made.json()) as { id: string }).id;
const browser = await chromium.launch();
let bad = 0;
try {
  let p = createProfile(`행사성${Math.floor(Math.random() * 9000 + 1000)}`, 31);
  for (const id of BASICS_TAB) p = completeTutorial(p, id).profile;
  for (const id of GUIDE_IDS) p = markGuideSeen(p, id);
  await saveProfileTrusted(uid, p);
  const page = await browser.newPage({ viewport: { ...MIN_SPEC_PORTRAIT }, deviceScaleFactor: MIN_SPEC.dpr });
  page.setDefaultTimeout(15_000);
  await page.routeWebSocket(/.*/, () => {});   // 다른 세션의 저장으로 화면이 갈리지 않게
  page.on('pageerror', (e) => { bad++; console.log(`★ ${e.message}`); });
  page.on('response', (r) => { if (r.status() === 404) { bad++; console.log(`★ 404 ${decodeURI(new URL(r.url()).pathname)}`); } });
  const season = process.env['SEASON'];
  if (season) await page.route('**/season/dev', (r) => r.fulfill({ json: { test: { id: season, openAt: Date.now() - 3 * 86_400_000 } }, headers: { 'access-control-allow-origin': '*' } }));
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.click('[data-action="loginOpen"]');
  await page.fill('[data-field="email"]', email);
  await page.fill('[data-field="password"]', password);
  await page.click('[data-action="enter"]');
  await page.waitForSelector('#frame:not([data-sky]):not([data-arrive]) .scr-main', { timeout: 30_000 });
  if (process.env['CLEAN']) await page.addStyleTag({ content: '.evt-modal:not([data-page="card"]) .page-arrow-row { opacity: 0 }' });
  let size = '';
  for (const lang of LANGS) {
    // 새로고침하면 다시 입장해야 한다 — 떠 있는 화면의 언어만 바꾼다
    // 파일이 고쳐진 뒤에는 Vite가 주소에 ?t=를 붙인다 — 화면이 실제로 읽은 그 주소라야 같은 모듈이다
    await page.evaluate(async (l) => {
      const url = performance.getEntriesByType('resource').map((r) => r.name).filter((n) => n.includes('/src/i18n/index.ts')).at(-1)!;
      ((await import(url)) as { setLang: (x: string) => void }).setLang(l);
    }, lang);
    const shot = async (name: string): Promise<void> => {
      await page.waitForTimeout(150);
      await page.waitForFunction(() => [...document.querySelectorAll<HTMLImageElement>('.evt-back img')].every((i) => i.complete));
      await page.screenshot({ path: `${SHOTS}/${lang}-${name}.png` });
      const r = await page.$eval('.evt-modal', (m) => {
        const rem = parseFloat(getComputedStyle(document.documentElement).fontSize), cut: string[] = [];
        let min = 99, minT = '';
        const box = m.getBoundingClientRect(), css = getComputedStyle(m);
        const floor = box.bottom - parseFloat(css.borderBottomWidth);
        for (const e of m.querySelectorAll<HTMLElement>('*')) {
          if (![...e.childNodes].some((c) => c.nodeType === 3 && c.textContent!.trim())) continue;
          const s = parseFloat(getComputedStyle(e).fontSize) / rem, g = document.createRange();
          if (s < min) { min = s; minT = e.textContent!.trim().slice(0, 12); }
          g.selectNodeContents(e); const q = g.getBoundingClientRect();
          if (q.bottom > floor + 1 || q.right > box.right || q.left < box.left || e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow !== 'visible') cut.push(e.textContent!.trim().slice(0, 20));
        }
        const body = m.querySelector('.evt-card, .evi')!, kids = [...body.children].filter((k) => !k.matches('.evi-map'));
        const spare = body.getBoundingClientRect().height - kids.reduce((n, k) => n + k.getBoundingClientRect().height, 0);
        const at = [...m.querySelectorAll('.evi-heroes .ofc-stand')].map((h) => ((h.getBoundingClientRect().top - box.top) / rem).toFixed(2)).join(' ');
        return { at, size: `${Math.round(box.width)}×${Math.round(box.height)}`, min: `${min.toFixed(2)}rem 「${minT}」`, spare: (spare / rem).toFixed(1), cut };
      });
      size ||= r.size;
      if (r.cut.length || r.size !== size) bad++;
      console.log(`${lang} ${name}: 판 ${r.size}${r.size !== size ? ' ★ 크기가 다르다' : ''} · 남는 높이 ${r.spare}rem · 가장 작은 글자 ${r.min}${r.at ? ` · 장수 자리 ${r.at}` : ''}${r.cut.length ? ` · ★ 넘침 ${r.cut.join(' | ')}` : ''}`);
    };
    const open = async (): Promise<void> => { await page.click('[data-action="event"]'); await page.waitForSelector('.evt-modal'); };
    await open();
    const tap = (JSON.parse(readFileSync(`packages/client/src/i18n/strings/${lang}.json`, 'utf8')) as Record<string, string>)['event.tapAnywhere'];
    if (await page.textContent('.evt-tap') !== tap) throw new Error(`화면이 ${lang}로 안 바뀌었다`);
    if (ONLY.includes('card')) await shot('card');
    for (const [part, dir, n] of [['era', 'eventLeft', 7], ['skin', 'eventRight', 10]] as const) {
      if (!ONLY.includes(part)) continue;
      await page.click(`[data-action="${dir}"]`);
      for (let i = 0; i < n; i++) {
        const id = await page.$eval('.evi', (e) => (e as HTMLElement).dataset['era'] ?? (e as HTMLElement).dataset['skin']);
        await shot(`${part}-${id}`);
        await page.click('.evt-modal [data-action="nextPage"]');
      }
      await page.click(`[data-action="${dir === 'eventLeft' ? 'eventRight' : 'eventLeft'}"]`);
      await page.waitForSelector('.evt-modal[data-page="card"]');
    }
    // 판 한가운데(단추가 아닌 곳)를 눌러도 닫힌다
    await page.click('.evt-period');
    await page.waitForSelector('.evt-modal', { state: 'detached' });
  }
  console.log(bad ? `★ 볼 것 ${bad}` : '통과', SHOTS);
} finally {
  await browser.close();
  await pool.query('delete from profiles where uid = $1', [uid]);
  await fetch(`${URL_}/auth/v1/admin/users/${uid}`, { method: 'DELETE', headers });
  await pool.end();
}
process.exit(bad ? 1 : 0);
