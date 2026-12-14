/**
 * 성 안 ↔ 마을 장면 전환 눈 확인 (2026-12-14 기획자, `screens/CityPan.tsx`)
 *
 *   BAND=day|dusk|night SHOTS=<dir> node --experimental-strip-types --env-file=.env tools/city_pan_ux.ts
 *
 * 태학 Lv1을 심은 시험 계정으로 메인에 들어가 [마을로] → [궁성으로]를 누르고, 흐르는 동안을 0.2초마다 찍는다.
 * 5173(npm run dev) · 게임 API(8787) 필요. 그림은 `npm run citypan`으로 구워 둔다.
 *
 * 1. 누르면 층(`.city-pan`)이 서고 다 흐른 뒤 사라진다 · 그 뒤 화면이 마을(`data-view="ext"`)이다
 * 2. 층이 서 있는 동안 핫스팟은 안 눌린다(가려진다) · 지나는 동안 고갯길 그림이 보인다
 * 3. 돌아오는 길도 같다 — 가마가 반대로 걷는다
 * 4. 층을 누르면 곧장 끝난다(건너뛰기)
 * 5. 「훅」(`intro_city`)이 한 번 오가는 동안 두 번 난다 — 고갯길로 떠날 때 · 닿을 쪽으로 떠날 때
 */
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { getProfile, saveProfileTrusted } from '../packages/server-api/src/profileStore.ts';
import { MIN_SPEC } from './minSpec.ts';
import { shotDir } from './shotDir.ts';

const BASE = process.env['BASE'] ?? 'http://localhost:5173';
const SUPABASE_URL = process.env['SUPABASE_URL']!;
const KEY = process.env['SUPABASE_SECRET_KEY']!;
const SHOTS = process.env['SHOTS'] ?? shotDir('city_pan_ux');
const BAND = process.env['BAND'] ?? '';
const admin = { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' };

const errors: string[] = [];
let failed = false;
const fail = (m: string): void => { failed = true; console.error(`  ✗ ${m}`); };
const ok = (m: string): void => console.log(`  ✓ ${m}`);
const step = (m: string): void => console.log(`\n▶ ${m}`);

const email = `citypan-ux-${randomUUID()}@samchess.test`;
const password = randomUUID();
const uid = (await (await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
  method: 'POST', headers: admin, body: JSON.stringify({ email, password, email_confirm: true }),
})).json() as { id: string }).id;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: MIN_SPEC.width, height: MIN_SPEC.height }, deviceScaleFactor: 2 });
page.on('pageerror', (e) => errors.push(e.message));
// 재생한 소리를 센다 — 헤드리스는 소리를 안 내지만 `play()`는 불린다
await page.addInitScript(() => {
  const w = window as unknown as { __sfx: string[] };
  w.__sfx = [];
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) { w.__sfx.push(this.src); return play.call(this); };
});
const whooshes = async (): Promise<number> => {
  const n = await page.evaluate(() => (window as unknown as { __sfx: string[] }).__sfx.filter((s) => s.includes('intro_city')).length);
  await page.evaluate(() => { (window as unknown as { __sfx: string[] }).__sfx = []; });
  return n;
};
page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(m.text()); });
page.on('response', (r) => { if (r.status() >= 400 && new URL(r.url()).pathname.startsWith('/citypan')) errors.push(`${r.status()} ${new URL(r.url()).pathname}`); });

/**
 * 흐르는 동안을 찍는다 — 층이 사라질 때까지(또는 7초). 구간(`data-phase`)은 페이지 안에서 프레임마다 적는다 —
 * 밖에서 찍는 사이에 짧은 구간을 놓친다(「상한을 재는 검사」의 교훈). 고갯길에 머문 구간(`hold`)을 지났는지 함께 돌려준다
 */
async function film(name: string): Promise<{ shots: number; phases: string[] }> {
  await page.evaluate(() => {
    const w = window as unknown as { __cp: string[] };
    w.__cp = [];
    const tick = (): void => {
      const v = document.querySelector<HTMLElement>('.city-pan')?.dataset['phase'] ?? '-';
      if (w.__cp.at(-1) !== v) w.__cp.push(v);
      if (w.__cp.length < 20) requestAnimationFrame(tick);
    };
    tick();
  });
  let n = 0;
  const t0 = Date.now();
  while (Date.now() - t0 < 7000) {
    await page.screenshot({ path: `${SHOTS}/${name}-${String(n).padStart(2, '0')}.png` });
    n += 1;
    if (n > 1 && !await page.$('.city-pan')) break;
    await page.waitForTimeout(120);
  }
  return { shots: n, phases: await page.evaluate(() => (window as unknown as { __cp: string[] }).__cp) };
}
const filmed = (r: { shots: number; phases: string[] }): void => {
  console.log(`    사진 ${r.shots}장 · 구간 ${r.phases.join(' → ')}`);
  if (!r.phases.includes('hold')) fail('고갯길에 머무는 구간(hold)을 안 지났다');
  else ok('고갯길에서 머물렀다');
};

try {
  if (BAND) {
    // 시간대는 기기 시계로 정한다(`currentBand`) — 시계만 그 시각으로 둔다(타이머는 그대로 흐른다)
    const d = new Date();
    d.setHours({ day: 12, dusk: 18, night: 22 }[BAND] ?? 12, 0, 0, 0);
    await page.clock.setFixedTime(d);
  }
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'networkidle' });
  await page.click('[data-action="loginOpen"]');
  await page.fill('[data-field="email"]', email);
  await page.fill('[data-field="password"]', password);
  await page.click('[data-action="enter"]');
  await page.waitForSelector('.scr-new, .scr-main', { timeout: 20_000 });
  if (await page.$('.scr-new')) {
    await page.fill('.scr-new .newgame-form input', `흐름-${randomUUID().slice(0, 4)}`);
    await page.click('.scr-new .newgame-form .btn.primary');
    await page.click('[data-action="openingEnter"]', { timeout: 40_000 });
    await page.waitForSelector('#frame:not([data-arrive]) .scr-main', { timeout: 20_000 });
  }

  step('태학 Lv1을 심는다(농지는 도적떼 알림이 화면을 막는다) — [마을로]가 선다');
  const stored = (await getProfile(uid))!;
  await saveProfileTrusted(uid, { ...stored, cityLevel: 3, buildings: { ...stored.buildings, academy: 1 } } as Parameters<typeof saveProfileTrusted>[1]);
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('.scr-main, .scr-title', { timeout: 20_000 });
  if (await page.$('.scr-title')) await page.click('[data-action="loginOpen"]');
  await page.waitForSelector('#frame:not([data-sky]) .scr-main .city-gate', { timeout: 60_000 });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${SHOTS}/00-core.png` });

  step('1. [마을로]');
  await whooshes();
  await page.click('.city-gate rect', { force: true });
  const appeared = await page.waitForSelector('.city-pan', { timeout: 2000 }).catch(() => null);
  if (!appeared) fail('층이 안 선다(그림을 못 받았나 — npm run citypan)');
  else {
    if (await page.$eval('.city-hots', (e) => getComputedStyle(e.querySelector('.city-hot')!).pointerEvents) !== 'none') fail('흐르는 동안 핫스팟이 눌린다');
    else ok('흐르는 동안 핫스팟이 안 눌린다');
  }
  filmed(await film('go'));
  await page.waitForSelector('.city-pan', { state: 'detached', timeout: 7000 });
  const v1 = await page.$eval('.city-hots', (e) => e.getAttribute('data-view'));
  if (v1 !== 'ext') fail(`끝난 뒤 화면이 ${v1}다(ext여야)`); else ok('마을에 닿았다');
  const w1 = await whooshes();
  if (w1 !== 2) fail(`「훅」이 ${w1}번 났다(2번이어야)`); else ok('「훅」 두 번');
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${SHOTS}/10-ext.png` });

  step('3. [궁성으로]');
  await page.click('.city-gate rect', { force: true });
  await page.waitForSelector('.city-pan', { timeout: 2000 });
  filmed(await film('back'));
  await page.waitForSelector('.city-pan', { state: 'detached', timeout: 7000 });
  const v2 = await page.$eval('.city-hots', (e) => e.getAttribute('data-view'));
  if (v2 !== 'core') fail(`끝난 뒤 화면이 ${v2}다(core여야)`); else ok('성 안에 닿았다');
  const w2 = await whooshes();
  if (w2 !== 2) fail(`돌아오는 길에 「훅」이 ${w2}번 났다(2번이어야)`); else ok('돌아오는 길도 「훅」 두 번');

  step('4. 누르면 건너뛴다');
  await page.waitForTimeout(500);
  await page.click('.city-gate rect', { force: true });
  await page.waitForSelector('.city-pan', { timeout: 2000 });
  await page.waitForTimeout(500);
  const t0 = Date.now();
  await page.mouse.click(MIN_SPEC.width / 2, MIN_SPEC.height * 0.55);
  await page.waitForSelector('.city-pan', { state: 'detached', timeout: 1000 }).then(
    () => ok(`눌러서 ${Date.now() - t0}ms 만에 끝났다`), () => fail('눌러도 안 끝난다'));
  const v3 = await page.$eval('.city-hots', (e) => e.getAttribute('data-view'));
  if (v3 !== 'ext') fail(`건너뛴 뒤 화면이 ${v3}다(ext여야)`);

  if (errors.length) fail(`콘솔 오류 — ${errors.join(' | ')}`);
  console.log(failed ? '\n✗ 장면 전환 — 실패가 있다' : `\n✓ 장면 전환 한 바퀴 — 사진 ${SHOTS}`);
} catch (e) {
  fail(e instanceof Error ? e.message.split('\n')[0]! : String(e));
  await page.screenshot({ path: `${SHOTS}/fail.png` }).catch(() => undefined);
} finally {
  await browser.close();
  await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${uid}`, { method: 'DELETE', headers: admin });
  process.exit(failed ? 1 : 0);
}
