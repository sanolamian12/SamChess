/**
 * 크레딧 눈 확인 — 환경설정에서 열기 · 명단의 속도 · 열 언어의 넘침 · 끝과 나가기 (2026-12-17)
 *
 *   npm run look:credits            (`SHOTS=<dir>` · `UI_LANG=en,mn` · `VIEW=wide` 700px 판)
 *
 * 필요한 것: `npm run dev`(5173). 로그인하지 않는다 — 간판의 기어로 연다.
 */
import { chromium } from 'playwright';
import { MIN_SPEC, MIN_SPEC_PORTRAIT } from './minSpec.ts';
import { shotDir } from './shotDir.ts';

const BASE = process.env['BASE'] ?? 'http://localhost:5173';
const SHOTS = process.env['SHOTS'] ?? shotDir('credits_ux');
const LANGS = (process.env['UI_LANG'] ?? 'ko,en,es_419,it,ja,mn,pt_BR,pt_PT,zh_Hans,zh_Hant').split(',');
const wide = process.env['VIEW'] === 'wide';
function fail(m: string): never { throw new Error(m); }
const ok = (m: string): void => console.log(`  ✓ ${m}`);

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage(wide ? { viewport: { width: 700, height: 1400 } } : { viewport: MIN_SPEC_PORTRAIT, deviceScaleFactor: MIN_SPEC.dpr });
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('response', (r) => { if (r.status() === 404) errors.push(`404 ${r.url()}`); });
const shot = (name: string) => page.screenshot({ path: `${SHOTS}/credits-${name}.png` });
const at = (): Promise<number> => page.$eval('.crd', (e) => Number((e as HTMLElement).dataset['at'] ?? 0));
const until = (sec: number): Promise<unknown> =>
  page.waitForFunction((s) => Number((document.querySelector('.crd') as HTMLElement | null)?.dataset['at'] ?? 0) >= s, sec, { timeout: 30_000 });
const track = (): Promise<string> => page.evaluate(() => (window as unknown as { __bgm: { track: string } }).__bgm.track);

try {
  console.log('▶ 간판의 환경설정에서 연다');
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.click('.gear');
  await page.waitForSelector('[data-action="creditsOpen"]');
  await shot('settings');
  const over = await page.$eval('[data-modal="settings"]', (m) => m.scrollHeight - m.clientHeight);
  if (over > 1) fail(`환경설정 판이 ${over}px 넘쳤다`);
  const song = await track();
  await page.click('[data-action="creditsOpen"]');
  await page.waitForSelector('[data-screen="credits"]');
  await until(3);
  if (await page.$('[data-modal="settings"]')) fail('환경설정이 뒤에 남아 있다');
  if (await track() !== 'credits') fail(`곡이 ${await track()}`);
  const drift = await page.evaluate(() => (window as unknown as { __bgm: { paused: boolean } }).__bgm.paused);
  if (drift) fail('곡이 멈춰 있다');
  await page.click('[data-action="creditsExit"]');
  await page.waitForSelector('[data-screen="credits"]', { state: 'detached' });
  if (await track() !== song) fail(`닫은 뒤 곡이 ${await track()} (있던 곡 ${song})`);
  ok(`[크레딧 보기] → 크레딧 곡 → [나가기] → 있던 곡(${song})`);

  for (const lang of LANGS) {
    await page.goto(`${BASE}/?credits=10&lang=${lang}`);
    await until(11);
    const m = await page.evaluate(() => {
      const root = document.querySelector('.crd')!.getBoundingClientRect();
      const roll = document.querySelector('.crd-roll')! as HTMLElement;
      const out: string[] = [];
      for (const e of roll.querySelectorAll<HTMLElement>('h1, h2, p, span, b')) {
        const r = e.getBoundingClientRect();
        if (e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 0) out.push(e.textContent!);
        else if (r.left < root.left - 1 || r.right > root.right + 1) out.push(e.textContent!);
      }
      return { h: roll.offsetHeight, view: root.height, rem: parseFloat(getComputedStyle(document.documentElement).fontSize), out };
    });
    const speed = (m.h + m.view) / 298;
    console.log(`  ${lang}: 명단 ${Math.round(m.h)}px(${(m.h / m.rem).toFixed(0)}rem) · 초당 ${speed.toFixed(0)}px(${(speed / m.rem).toFixed(2)}rem) · 한 줄이 ${(m.view / speed).toFixed(1)}초 보인다`);
    if (m.out.length) fail(`${lang}: 넘친 글 ${m.out.length} — ${m.out.slice(0, 5).join(' / ')}`);
  }
  ok('열 언어 다 넘친 글이 없다');

  for (const [sec, lang] of [[12, 'ko'], [20, 'ko'], [45, 'en'], [84, 'ko'], [124, 'mn'], [172, 'ja'], [205, 'ko'], [236, 'ko'], [260, 'en'], [290, 'ko'], [307, 'ko']] as const) {
    await page.goto(`${BASE}/?credits=${sec}&lang=${lang}`);
    await until(sec + 0.5);
    await shot(`${sec}-${lang}`);
  }

  if (!wide) {
    await page.setViewportSize({ width: 1280, height: 720 });
    for (const sec of [20, 45, 307]) {
      await page.goto(`${BASE}/?credits=${sec}&lang=ko&orient=landscape`);
      await until(sec + 0.5);
      await shot(`${sec}-landscape`);
    }
    await page.evaluate(() => localStorage.clear());
    await page.setViewportSize(MIN_SPEC_PORTRAIT);
  }

  console.log('▶ 끝');
  await page.goto(`${BASE}/?credits=313&lang=ko`);
  await page.waitForSelector('[data-field="thanks"]');
  await until(317);
  await shot('317-thanks');
  const gone = await page.$eval('.crd-roll', (r) => r.getBoundingClientRect().bottom <= document.querySelector('.crd')!.getBoundingClientRect().top + 1);
  if (!gone) fail('명단이 아직 화면에 남아 있다');
  const t0 = Date.now();
  const from = await at();
  await page.waitForSelector('[data-screen="credits"]', { state: 'detached', timeout: 15_000 });
  ok(`인사말 뒤 저절로 닫힌다 — ${from.toFixed(1)}초에서 ${((Date.now() - t0) / 1000).toFixed(1)}초 뒤`);

  if (errors.length) fail(`콘솔 오류 — ${errors.slice(0, 5).join('\n')}`);
  console.log(`통과 — 사진 ${SHOTS}`);
} finally {
  await browser.close();
}
