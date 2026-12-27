/**
 * 성 안 ↔ 중원 눈 확인 (2026-12-26 기획자, `screens/MainScreen.tsx` · `CityPan.tsx`)
 *
 *   BAND=day|dusk|night UI_LANG=mn SHOTS=<dir> node --experimental-strip-types --env-file=.env tools/jungwon_ux.ts
 *
 * 둘로 갈라 동시에 돌릴 수 있다 — `PART=gate`(1 ~ 6) · `PART=places`(7). 없으면 다 한다.
 * 5173(npm run dev) · 게임 API(8787) 필요. 그림은 `npm run jungwon`으로 구워 둔다.
 *
 * 1. 도시 Lv2에는 [중원으로]가 없다  2. Lv3이라도 급한 알림(태학 연구)이 있으면 없다  3. 알림이 없으면 오른쪽 아래에 선다
 *    — 첫 소개 때는 사람이 왼쪽에, 다른 말을 할 때는 사람이 오른쪽에 서고 단추가 자리를 내준다
 * 4. 누르면 사잇길을 지나 중원에 닿는다 — 기마 부대가 달린다 · 다섯 곳의 이름이 선다
 * 5. [궁성으로]로 돌아온다  6. 중원에 있는 동안 알림이 와도 돌아가는 문이 남고, 알림을 누르면 성 안을 지나 마을까지 간다
 * 7. 다섯 곳 — 누르면 길 두 장을 지나 그곳의 배경이 선다 · 판이 화면 안에 든다(열 언어) · [중원으로]로 나오면 중원이다
 */
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { getProfile, saveProfileTrusted } from '../packages/server-api/src/profileStore.ts';
import { ACADEMY_TOPICS } from '../packages/data/src/index.ts';
import { GUIDE_IDS, markGuideSeen } from '../packages/meta/src/index.ts';
import { MIN_SPEC } from './minSpec.ts';
import { shotDir } from './shotDir.ts';

const BASE = process.env['BASE'] ?? 'http://localhost:5173';
const SUPABASE_URL = process.env['SUPABASE_URL']!;
const KEY = process.env['SUPABASE_SECRET_KEY']!;
const SHOTS = process.env['SHOTS'] ?? shotDir('jungwon_ux');
const HOUR = { day: 12, dusk: 18, night: 22 }[process.env['BAND'] ?? 'day'] ?? 12;
const LANG = process.env['UI_LANG'] ?? '';
const PART = process.env['PART'] ?? 'all';
const LANGS = ['en', 'ja', 'zh_Hans', 'zh_Hant', 'es_419', 'it', 'pt_BR', 'pt_PT', 'mn', 'ko'];
const PLACES = ['rally', 'arena', 'laststand', 'ruins', 'camp'];
/** 성 안에서는 화면에 붙은 단추, 중원에서는 그림 위의 문 */
const GATE = '.field-door';
const admin = { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' };
type Saved = Parameters<typeof saveProfileTrusted>[1];

const errors: string[] = [];
let failed = false;
const check = (good: boolean, m: string): void => { if (good) console.log(`  ✓ ${m}`); else { failed = true; console.error(`  ✗ ${m}`); } };

const email = `jungwon-ux-${randomUUID()}@samchess.test`;
const password = randomUUID();
const uid = (await (await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
  method: 'POST', headers: admin, body: JSON.stringify({ email, password, email_confirm: true }),
})).json() as { id: string }).id;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: MIN_SPEC.width, height: MIN_SPEC.height }, deviceScaleFactor: 2 });
let i18nUrl = '';
page.on('request', (r) => { if (r.url().includes('/src/i18n/index.ts')) i18nUrl = r.url(); });
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(m.text()); });
page.on('response', (r) => { if (r.status() >= 400 && new URL(r.url()).pathname.startsWith('/jungwon')) errors.push(`${r.status()} ${new URL(r.url()).pathname}`); });

const patch = async (p: Record<string, unknown>): Promise<void> => {
  await saveProfileTrusted(uid, { ...(await getProfile(uid))!, ...p } as Saved);
};
const enter = async (): Promise<void> => {
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('.scr-main, .scr-title', { timeout: 20_000 });
  if (await page.$('.scr-title')) await page.click('[data-action="loginOpen"]');
  await page.waitForSelector('#frame:not([data-sky]) .scr-main .city-hots', { timeout: 60_000 });
  await page.waitForTimeout(1200);
};
const view = (): Promise<string | null> => page.$eval('.city-hots', (e) => e.getAttribute('data-view'));
/** 전환이 끝날 때까지 — 구간 · 행렬은 페이지 안에서 프레임마다 적는다 */
const ride = async (name: string): Promise<string[]> => {
  await page.evaluate(() => {
    const w = window as unknown as { __cp: string[] };
    w.__cp = [];
    const tick = (): void => {
      const e = document.querySelector<HTMLElement>('.city-pan');
      const v = e ? `${e.dataset['to']}:${e.dataset['phase']}:${e.dataset['dir']}:${document.querySelector<HTMLElement>('.city-pan-walker')?.dataset['walker'] ?? '-'}` : '-';
      if (w.__cp.at(-1) !== v) w.__cp.push(v);
      if (w.__cp.length < 40) requestAnimationFrame(tick);
    };
    tick();
  });
  for (let n = 0; n < 40; n += 1) {
    await page.screenshot({ path: `${SHOTS}/${name}-${String(n).padStart(2, '0')}.png` });
    if (n > 1 && !await page.$('.city-pan')) break;
    await page.waitForTimeout(150);
  }
  return page.evaluate(() => (window as unknown as { __cp: string[] }).__cp);
};

try {
  const d = new Date();
  d.setHours(HOUR, 0, 0, 0);
  await page.clock.setFixedTime(d);
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.evaluate((lang) => { localStorage.clear(); if (lang) localStorage.setItem('samchess.lang', lang); }, LANG);
  await page.reload({ waitUntil: 'networkidle' });
  await page.click('[data-action="loginOpen"]');
  await page.fill('[data-field="email"]', email);
  await page.fill('[data-field="password"]', password);
  await page.click('[data-action="enter"]');
  await page.waitForSelector('.scr-new', { timeout: 20_000 });
  await page.fill('.scr-new .newgame-form input', `중원-${randomUUID().slice(0, 4)}`);
  await page.click('.scr-new .newgame-form .btn.primary');
  await page.click('[data-action="openingEnter"]', { timeout: 40_000 });
  await page.waitForSelector('#frame:not([data-arrive]) .scr-main', { timeout: 20_000 });

  if (PART !== 'places') {
  const buildings = { ...(await getProfile(uid))!.buildings, academy: 1 };
  await patch({ cityLevel: 2, buildings });
  await enter();
  check(!await page.$('.field-gate'), '도시 Lv2에는 [중원으로]가 없다');

  /** 막 시작한 태학 연구 — 메인에 [태학 m:ss] 알림이 선다 */
  const calm = (await getProfile(uid))!.academy;
  const busy = { ...calm, research: { level: 1, tactic: ACADEMY_TOPICS.get(1)![0]!, startedAt: Date.now() } };
  await patch({ cityLevel: 3, academy: busy });
  /** 되접기를 지난 온전한 모양 — 화면에 바로 넣을 때 쓴다 */
  const busyFull = (await getProfile(uid))!.academy;
  await enter();
  const alerted = await page.$('.city-alerts button');
  check(Boolean(alerted), '(채비) 급한 알림이 서 있다');
  const clash = await page.evaluate(() => {
    const g = document.querySelector('.field-door')?.getBoundingClientRect();
    if (!g) return '단추가 없다';
    return [...document.querySelectorAll('.city-alerts button')].some((e) => { const a = e.getBoundingClientRect(); return a.left < g.right && g.left < a.right && a.top < g.bottom && g.top < a.bottom; }) ? '겹친다' : '';
  });
  check(clash === '', `급한 알림이 있어도 [중원으로]가 서고 안 겹친다 ${clash}`);
  await page.screenshot({ path: `${SHOTS}/01-alert.png` });

  await patch({ academy: calm });
  await enter();
  check(Boolean(await page.$('.field-gate')) && Boolean(await page.$('.city-gate')), '알림이 없어도 [중원으로]가 선다 · [마을로]도 그대로');
  await page.screenshot({ path: `${SHOTS}/02-core.png` });

  // 첫 소개 — 다른 말(증축 축하)은 오른쪽에서 하고 그동안 단추가 물러난다. [중원으로]의 소개만 왼쪽
  const box = (sel: string): Promise<{ l: number; r: number; t: number; b: number } | null> => page.evaluate((q) => {
    const e = document.querySelector(q)?.getBoundingClientRect();
    return e ? { l: e.left, r: e.right, t: e.top, b: e.bottom } : null;
  }, sel);
  const door = (await box('.field-door'))!;
  check(door.l > MIN_SPEC.width / 2 && door.b <= MIN_SPEC.height && door.t > MIN_SPEC.height * .7, `단추가 오른쪽 아래에 있다 (${Object.values(door).map(Math.round).join()})`);
  const p0 = (await getProfile(uid))!;
  await patch({ guide: GUIDE_IDS.filter((id) => !/^(city\.lv|field\.)/.test(id)).reduce(markGuideSeen, p0).guide });
  await page.goto(`${BASE}/?guide=1`, { waitUntil: 'networkidle' });
  await enter();
  await page.waitForSelector('.stw[data-guide="city.lv3"][data-phase="in"]', { timeout: 15_000 });
  await page.waitForTimeout(900);
  check(await page.$eval('.field-door', (e) => getComputedStyle(e).opacity) === '0', '사람이 오른쪽에 서면 단추가 물러난다');
  await page.screenshot({ path: `${SHOTS}/03-steward-right.png` });
  for (let n = 0; n < 12 && await page.$('.stw[data-guide="city.lv3"][data-phase="in"]'); n += 1) { await page.click('[data-action="guideNext"]', { force: true }); await page.waitForTimeout(150); }
  await page.waitForSelector('.stw[data-guide="field.open"][data-phase="in"]', { timeout: 15_000 });
  await page.waitForTimeout(900);
  check((await box('.stw-man'))!.r < MIN_SPEC.width / 2, '첫 소개는 사람이 왼쪽에 선다');
  check(await page.$eval('.field-door', (e) => getComputedStyle(e).opacity === '1' && e.hasAttribute('data-guide-glow')), '소개하는 동안 단추가 보이고 빛난다');
  for (const lang of ['en', 'ja', 'zh_Hans', 'zh_Hant', 'es_419', 'it', 'pt_BR', 'pt_PT', 'mn', 'ko']) {
    await page.evaluate(async ([l, url]) => { (await import(/* @vite-ignore */ url!)).setLang(l); }, [lang, i18nUrl]);
    await page.waitForTimeout(500);
    const r = await page.evaluate(() => {
      const q = (x: string): DOMRect => document.querySelector(x)!.getBoundingClientRect();
      const text = document.querySelector<HTMLElement>('.stw-text')!;
      const label = q('.field-door .lbl');
      return { lines: Math.round(text.offsetHeight / parseFloat(getComputedStyle(text).lineHeight)), gap: q('.field-door').top - q('.stw-bubble').bottom, right: innerWidth - label.right, apart: label.left - q('.stw-man').right, text: text.textContent!.split('\n')[0] };
    });
    check(r.lines <= 3 && r.gap >= 0 && r.right >= 0 && r.apart >= 0, `소개 ${lang} — ${r.lines}줄 · 말풍선과 ${Math.round(r.gap)}px · 오른쪽 ${Math.round(r.right)}px (${r.text})`);
    await page.screenshot({ path: `${SHOTS}/04-intro-${lang}.png` });
  }
  await page.click('[data-action="guideNext"]', { force: true });
  await page.waitForSelector('.stw', { state: 'detached', timeout: 5000 });
  await page.waitForTimeout(1500);
  check((await getProfile(uid))!.guide?.seen.includes('field.open') === true, '한 번 들으면 적힌다');
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await enter();


  const goSize = await page.$eval('.field-door img', (e) => (e as HTMLElement).offsetWidth);
  await page.click(GATE, { force: true });
  await page.waitForSelector('.city-pan', { timeout: 3000 });
  const go = await ride('go');
  check(go.includes('field:hold:right:cavalry'), `사잇길에서 기마 부대가 오른쪽으로 달린다 (${go.join(' → ')})`);
  check(await view() === 'field', '중원에 닿았다');
  const backSize = await page.$eval('.field-back img', (e) => (e as HTMLElement).offsetWidth);
  check(backSize === goSize, `[궁성으로]와 [중원으로]의 크기가 같다 (${backSize} · ${goSize})`);
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${SHOTS}/10-field.png` });
  const spots = await page.$$eval('.city-hots .city-hot[data-place]', (es) => es.map((e) => [e.getAttribute('data-place'), e.getAttribute('aria-disabled')].join(':')));
  check(spots.join() === PLACES.map((k) => `${k}:`).join(), `다섯 곳이 서 있고 눌린다 (${spots.join()})`);
  // 열 언어 — 이름 · 소개가 화면 밖으로 나가거나 서로 겹치지 않는가 (개발 서버의 같은 모듈에서 언어만 바꾼다)
  for (const lang of ['en', 'ja', 'zh_Hans', 'zh_Hant', 'es_419', 'it', 'pt_BR', 'pt_PT', 'mn', 'ko']) {
    // 화면이 실제로 부른 주소로 부른다 — 파일을 고친 뒤에는 Vite가 `?t=…`를 붙여, 맨 주소는 딴 모듈이다(언어가 안 바뀐 채 통과했다)
    await page.evaluate(async ([l, url]) => { (await import(/* @vite-ignore */ url!)).setLang(l); }, [lang, i18nUrl]);
    await page.waitForTimeout(250);
    const bad = await page.$$eval('.city-hots text, .field-door .lbl, .field-door img', (es) => {
      const f = document.querySelector('#frame')!.getBoundingClientRect(); // 창이 아니라 게임 판 — 아래가 잘린 [궁성으로]를 창 높이로는 못 잡았다
      const box = es.map((e) => ({ t: e.textContent || '문 그림', own: e.closest('.field-door') !== null, r: e.getBoundingClientRect() }));
      const out = box.filter(({ r }) => r.left < f.left || r.right > f.right || r.bottom > f.bottom).map((x) => `밖:${x.t}`);
      const over = box.flatMap((p, i) => box.slice(i + 1).filter((q) => !(p.own && q.own) && Math.min(p.r.right, q.r.right) - Math.max(p.r.left, q.r.left) > 2 && Math.min(p.r.bottom, q.r.bottom) - Math.max(p.r.top, q.r.top) > 10).map((q) => `겹침:${p.t}/${q.t}`));
      return [...out, ...over];
    });
    const title = await page.$eval('[data-field="cityName"]', (e) => e.textContent);
    const want = (JSON.parse(readFileSync(new URL(`../packages/client/src/i18n/strings/${lang}.json`, import.meta.url), 'utf8')) as Record<string, string>)['field.title'];
    check(title === want, `(채비) 화면이 ${lang}로 바뀌었다 — ${title}`);
    check(bad.length === 0, `${lang} 이름표 ${bad.join(' · ')}`);
    await page.screenshot({ path: `${SHOTS}/11-${lang}.png` });
  }

  await page.click(GATE, { force: true });
  await page.waitForSelector('.city-pan', { timeout: 3000 });
  const back = await ride('back');
  check(back.includes('core:hold:left:cavalry'), '돌아올 때는 왼쪽으로 달린다');
  check(await view() === 'core', '성 안에 닿았다');

  await page.click(GATE, { force: true });
  await page.waitForSelector('.city-pan', { timeout: 3000 });
  await page.waitForTimeout(500);
  await page.mouse.click(MIN_SPEC.width / 2, MIN_SPEC.height * 0.55);
  await page.waitForSelector('.city-pan', { state: 'detached', timeout: 1000 });
  check(await view() === 'field', '누르면 곧장 닿는다');
  // 중원에 있는 동안 알림이 온 것처럼 — 화면이 든 계정만 바꾼다
  await page.evaluate((academy) => {
    const el = document.querySelector('.scr-main')!;
    let f = (el as unknown as Record<string, any>)[Object.keys(el).find((k) => k.startsWith('__reactFiber'))!];
    while (f && !(f.memoizedProps?.onBuilding && f.memoizedProps?.profile)) f = f.return;
    f.memoizedProps.onChange({ ...f.memoizedProps.profile, academy });
  }, busyFull as unknown as Record<string, unknown>);
  await page.waitForSelector('.city-alerts [data-academy]', { timeout: 5000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${SHOTS}/20-field-alert.png` });
  const hit = await page.evaluate(() => {
    const a = document.querySelector('.city-alerts [data-academy]')!.getBoundingClientRect();
    const g = document.querySelector('.field-gate .city-arrow')?.getBoundingClientRect();
    return g ? a.left < g.right && g.left < a.right && a.top < g.bottom && g.top < a.bottom : null;
  });
  check(hit === false, '중원에서 알림이 와도 [궁성으로]가 남고 안 겹친다');
  await page.click('.city-alerts [data-academy]', { force: true });
  const far = await ride('far');
  check(far.some((x) => x.startsWith('core:') && x.endsWith('cavalry')) && far.some((x) => x.startsWith('ext:') && x.endsWith('palanquin')), `알림을 누르면 성 안을 지나 마을까지 간다 (${far.join(' → ')})`);

  }

  if (PART !== 'gate') {
    await patch({ cityLevel: 3 });
    await enter();
    await page.click(GATE, { force: true });
    await page.waitForSelector('.city-pan', { timeout: 3000 });
    await page.waitForTimeout(500);
    await page.mouse.click(MIN_SPEC.width / 2, MIN_SPEC.height * 0.55);
    await page.waitForSelector('.city-hots[data-view="field"]', { timeout: 8000 });
    await page.waitForTimeout(400);
    const band = process.env['BAND'] ?? 'day';
    for (const place of PLACES) {
      // 지나는 그림을 페이지 안에서 프레임마다 적는다
      await page.evaluate(() => {
        const w = window as unknown as { __in: string[] };
        w.__in = [];
        const tick = (): void => {
          const on = [...document.querySelectorAll<HTMLElement>('.intro-enter .intro-frame[data-on]')].at(-1);
          const v = on ? /jungwon\/(.+?)\.jpg/.exec(on.style.backgroundImage)?.[1] ?? '?' : '-';
          if (w.__in.at(-1) !== v) w.__in.push(v);
          if (w.__in.length < 20) requestAnimationFrame(tick);
        };
        tick();
      });
      await page.click(`.city-hot[data-place="${place}"]`, { force: true });
      await page.waitForSelector(`.scr-fplace-${place}`, { timeout: 8000 });
      await page.waitForSelector('.intro-enter', { state: 'detached', timeout: 5000 });
      const way = await page.evaluate(() => (window as unknown as { __in: string[] }).__in);
      check(way.slice(0, 4).join() === ['-', `${place}-1-${band}`, `${place}-2-${band}`, `${place}-${band}`].join(), `${place} — 들어가는 길 (${way.join(' → ')})`);
      check(await page.$eval('.scr-art', (e, f) => (e as HTMLElement).style.backgroundImage.includes(f), `jungwon/${place}-${band}.jpg`), `${place} — 배경이 셋째 장과 같다`);
      // 군막은 제 화면이 있다 — 안은 `camp_ux.ts`가 본다
      for (const lang of place === 'camp' ? [] : LANGS) {
        await page.evaluate(async ([l, url]) => { (await import(/* @vite-ignore */ url!)).setLang(l); }, [lang, i18nUrl]);
        await page.waitForTimeout(150);
        const r = await page.evaluate(() => {
          const f = document.querySelector('#frame')!.getBoundingClientRect();
          const q = [...document.querySelectorAll<HTMLElement>('.scr-fplace .place-nm, .scr-fplace .place-home, .scr-fplace .place-panel, .scr-fplace .place-panel .lbl, .fplace-line')];
          const bad = q.filter((e) => { const b = e.getBoundingClientRect(); return b.left < f.left - 1 || b.right > f.right + 1 || b.bottom > f.bottom + 1 || e.scrollWidth > e.clientWidth + 2; }).map((e) => e.className);
          const ps = [...document.querySelectorAll('.scr-fplace .place-panel')].map((e) => e.getBoundingClientRect());
          return { bad, over: ps.some((p, i) => i > 0 && p.top < ps[i - 1]!.bottom - 1), n: ps.length, nm: document.querySelector('.place-nm')!.textContent, home: document.querySelector('.place-home')!.textContent, desc: document.querySelector('.fplace-top')!.textContent, mid: document.querySelector('.fplace-mid')!.textContent, foot: Math.round(f.bottom - ps.at(-1)!.bottom) };
        });
        const s = JSON.parse(readFileSync(new URL(`../packages/client/src/i18n/strings/${lang}.json`, import.meta.url), 'utf8')) as Record<string, string>;
        check(r.n === 3 && r.bad.length === 0 && !r.over && r.nm === s[`field.${place}`] && r.home === s['field.gate.go'] && r.desc === s[`field.${place}.desc`] && r.mid === s['place.soon'] && r.foot >= 0 && r.foot < 40, `${place} ${lang} — 판 ${r.n} · ${r.nm} · ${r.desc} · 바닥 ${r.foot}px ${r.bad.join()}${r.over ? ' 판이 겹친다' : ''}`);
        if (lang === 'ko' || lang === 'mn' || place === 'rally') await page.screenshot({ path: `${SHOTS}/30-${place}-${lang}.png` });
      }
      await page.click(place === 'ruins' ? '[data-action="fieldBack"]' : '[data-action="home"]');
      await page.waitForSelector('.intro-enter[data-back]', { timeout: 3000 });
      await page.waitForSelector('.city-hots[data-view="field"]', { timeout: 5000 });
      await page.waitForSelector('.intro-enter', { state: 'detached', timeout: 5000 });
      check(!await page.$('.city-pan') && Boolean(await page.$('.field-back')), `${place} — 나오면 중원이다`);
    }
  }

  check(errors.length === 0, `콘솔 오류 없음 ${errors.join(' | ')}`);
  console.log(failed ? '\n✗ 중원 — 실패가 있다' : `\n✓ 중원 한 바퀴 — 사진 ${SHOTS}`);
} catch (e) {
  failed = true;
  console.error(`  ✗ ${e instanceof Error ? e.message.split('\n')[0]! : String(e)}`);
  await page.screenshot({ path: `${SHOTS}/fail.png` }).catch(() => undefined);
} finally {
  await browser.close();
  await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${uid}`, { method: 'DELETE', headers: admin });
  process.exit(failed ? 1 : 0);
}
