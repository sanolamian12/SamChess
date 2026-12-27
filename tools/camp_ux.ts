/**
 * 군막 눈 확인 (2026-12-27, `screens/CampScreen.tsx`)
 *
 *   BAND=day|dusk|night SHOTS=<dir> node --experimental-strip-types --env-file=.env tools/camp_ux.ts
 *
 * 5173 · 게임 API(8787) 필요. 시험 계정을 만들고 끝나면 지운다.
 * 1. 메인 — 전공 · 보관함 수 · 빈 두 판  2. 상점 — 사면 전공만 준다(금화 · 장터 보관함은 그대로) · 모자라면 사람이 말한다
 * 3. 보관함 — 주고 거둔다  4. 부대 관리 — 1인 출전 · 단체 출전(King 없는 부대 · 고친 채 나가기)  5. 새로 고쳐도 남는다
 * 6. 다섯 화면이 열 언어에서 화면 안에 든다 — 판 · 단추 · 글
 */
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { getProfile, saveProfileTrusted } from '../packages/server-api/src/profileStore.ts';
import { CAMP_SHELF, GUIDE_IDS, campCarry, campHeldCount, campPrice, campSolo, campTeam, createProfile, markGuideSeen, marketOwnedCount, meritOf } from '../packages/meta/src/index.ts';
import type { PlayerProfile } from '../packages/meta/src/index.ts';
import { MIN_SPEC } from './minSpec.ts';
import { shotDir } from './shotDir.ts';

const BASE = process.env['BASE'] ?? 'http://localhost:5173';
const SUPABASE_URL = process.env['SUPABASE_URL']!;
const KEY = process.env['SUPABASE_SECRET_KEY']!;
const SHOTS = process.env['SHOTS'] ?? shotDir('camp_ux');
const HOUR = { day: 12, dusk: 18, night: 22 }[process.env['BAND'] ?? 'day'] ?? 12;
const LANGS = ['en', 'ja', 'zh_Hans', 'zh_Hant', 'es_419', 'it', 'pt_BR', 'pt_PT', 'mn', 'ko'];
const admin = { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' };
const errors: string[] = [];
let failed = false;
const check = (good: boolean, m: string): void => { if (good) console.log(`  ✓ ${m}`); else { failed = true; console.error(`  ✗ ${m}`); } };

const email = `camp-ux-${randomUUID()}@samchess.test`;
const password = randomUUID();
const uid = (await (await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
  method: 'POST', headers: admin, body: JSON.stringify({ email, password, email_confirm: true }),
})).json() as { id: string }).id;
const browser = await chromium.launch();

try {
  let seed: PlayerProfile = { ...createProfile(`군막-${randomUUID().slice(0, 4)}`, 77), cityLevel: 3, jungwon: { merit: 25 } };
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
  page.on('response', (r) => { if (r.status() >= 400 && /jungwon|camp/.test(r.url())) errors.push(`${r.status()} ${new URL(r.url()).pathname}`); });
  const d = new Date(); d.setHours(HOUR, 0, 0, 0);
  await page.clock.setFixedTime(d);

  const click = (sel: string): Promise<void> => page.click(sel, { timeout: 8000 });
  const count = (sel: string): Promise<number> => page.locator(sel).count();
  const toCamp = async (): Promise<void> => {
    await page.waitForSelector('#frame:not([data-sky]) .scr-main .city-hots', { timeout: 60_000 });
    await page.waitForTimeout(1200);
    await page.click('.field-door', { force: true });
    await page.waitForSelector('.city-pan', { timeout: 5000 });
    await page.waitForTimeout(500);
    await page.mouse.click(MIN_SPEC.width / 2, MIN_SPEC.height * 0.55);
    await page.waitForSelector('.city-hots[data-view="field"]', { timeout: 8000 });
    await page.waitForTimeout(400);
    await page.click('.city-hot[data-place="camp"]', { force: true });
    await page.waitForSelector('.scr-fplace-camp', { timeout: 8000 });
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
        const q = [...document.querySelectorAll<HTMLElement>('.scr-fplace .place-nm, .scr-fplace .place-panel, .scr-fplace .place-body .lbl, .camp-ttl b, .camp-ttl small, .camp-top > span, .scr-fplace .frm-stroke, .mkt-to-storage')]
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
  await toCamp();

  console.log('1. 메인');
  check(await page.getAttribute('[data-field="merit"]', 'data-merit') === '25', '전공 25');
  check(await count('.camp-unit[data-n="0"]') === 2, '두 판이 비어 있다');
  await langs('1-main-empty');

  console.log('2. 상점');
  await click('[data-action="campShop"]');
  await langs('2-shop');
  const tea = CAMP_SHELF[0]!;
  const before = await now();
  for (const left of [25 - campPrice(tea), 25 - 2 * campPrice(tea)]) {
    await click(`.mkt-item-card[data-item="${tea.id}"]`);
    await page.waitForTimeout(300);
    if (left > 10) await page.screenshot({ path: `${SHOTS}/2-ask.png` });
    await click('[data-modal="campAsk"] .btn.primary, [data-field="campAsk"] .btn.primary');
    await page.waitForSelector('[data-modal="bought"]', { timeout: 8000 });
    await page.waitForTimeout(1500);
    if (left > 10) await page.screenshot({ path: `${SHOTS}/2-bought.png` });
    await click('[data-action="boughtClose"]');
    await page.waitForSelector('[data-modal="bought"]', { state: 'detached' });
    check(await page.getAttribute('[data-field="merit"]', 'data-merit') === String(left), `사면 전공 ${left}`);
  }
  const after = await now();
  check(meritOf(after) === 5 && campHeldCount(after, tea.id) === 2 && after.gold === before.gold && marketOwnedCount(after) === marketOwnedCount(before), '서버에 남는다 — 금화와 장터 보관함은 그대로');
  await click(`.mkt-item-card[data-item="${tea.id}"]`);
  await page.waitForSelector('.stw[data-say-code="camp.notEnough"]', { timeout: 3000 });
  check(await count('[data-modal="campAsk"]') === 0, '전공이 모자라면 확인 창 대신 무관이 말한다');
  await page.screenshot({ path: `${SHOTS}/2-poor.png` });

  console.log('3. 보관함');
  await click('[data-action="campStorage"]');
  await langs('3-storage');
  check(Number(await page.getAttribute('.mkt-store', 'data-rows')) >= 3, '보관함이 세 줄 선다');
  await click('.mkt-store-card[data-action="giveItem"]');
  await page.waitForSelector('.ofcpick-back .ofc-row[data-officer]');
  await page.screenshot({ path: `${SHOTS}/3-pick.png` });
  const who = await page.getAttribute('.ofcpick-back .ofc-row[data-officer]', 'data-officer') as keyof PlayerProfile['roster'];
  await click('.ofcpick-back .ofc-row[data-officer]');
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${SHOTS}/3-give.png` });
  await click('[data-modal="campGive"] .btn.primary, [data-field="campGive"] .btn.primary');
  check(await until((p) => campCarry(p)[who] === tea.id), `${who}에게 준 것이 서버에 남는다`);
  check(await count(`.mkt-store-card[data-holder="${who}"]`) === 1, '낱개 하나에만 얼굴이 붙는다');
  await click(`.mkt-store-card[data-holder="${who}"]`);
  await click('[data-modal="revokeItem"] .btn.primary, [data-field="revokeItem"] .btn.primary');
  check(await until((p) => Object.keys(campCarry(p)).length === 0), '거두면 풀린다');
  await click('[data-action="campBack"]'); await click('[data-action="campBack"]');

  console.log('4. 부대 관리');
  await click('[data-action="campUnits"]');
  await click('[data-action="campSolo"]');
  await click('.ofcpick-back .ofc-row[data-officer]');
  check(await until((p) => campSolo(p) !== null), '1인 출전이 남는다');
  await click('[data-action="campTeam"]');
  await langs('4-edit-empty');
  const seat = async (row: number, nth: number): Promise<void> => {
    await click(`.sqe-row[data-row="${row}"] [data-action="pickOfficer"]`);
    await page.locator('.ofcpick-back .ofc-row[data-officer]').nth(nth).click();
    await page.waitForSelector('.ofcpick-back', { state: 'detached' });
  };
  await seat(1, 0);
  await click('[data-action="campBack"]');
  check(await count('[data-modal="campLeave"], [data-field="campLeave"]') > 0, '고친 채 나가려 하면 묻는다');
  await page.screenshot({ path: `${SHOTS}/4-leave.png` });
  await page.locator('[data-modal="campLeave"] .btn:not(.primary), [data-field="campLeave"] .btn:not(.primary)').first().click();
  await click('[data-action="campSave"]');
  await page.waitForTimeout(500);
  check(await count('.stw[data-say="campTeam"]') === 1, '덜 찬 부대는 저장되고 까닭을 말한다');
  await page.screenshot({ path: `${SHOTS}/4-partial.png` });
  await click('[data-action="campTeam"]');
  await seat(0, 1); await seat(2, 2); await seat(3, 3); await seat(4, 4);
  // King 자리에 이미 선 장수를 고르면 두 줄이 맞바꾼다
  const [a, b] = await page.$$eval('.sqe-row', (els) => els.map((e) => (e as HTMLElement).dataset['officer']!));
  await click('.sqe-row[data-row="0"] .nm-text');
  await page.screenshot({ path: `${SHOTS}/4-seat.png` });
  await click('[data-action="seatSwap"]');
  await click(`.ofcpick-back .ofc-row[data-officer="${b}"]`);
  const swapped = await page.$$eval('.sqe-row', (els) => els.map((e) => (e as HTMLElement).dataset['officer']!));
  check(swapped[0] === b && swapped[1] === a, '다른 줄의 장수를 고르면 맞바꾼다');
  await click('.sqe-row[data-row="4"] [data-action="swapPiece"]');
  await click('.frm-swap-pc[data-piece="Pawn"]');
  check(await count('.sqe-row[data-row="4"][data-piece="Pawn"]') === 1, '기물을 바꾼다');
  await langs('4-edit-full');
  await click('[data-action="campSave"]');
  check(await until((p) => campTeam(p).length === 5 && campTeam(p)[0]!.officer === b), '단체 출전 다섯이 남는다');
  check((await now()).squads.length === 0, '병영의 부대는 안 생긴다');
  await langs('5-units');
  await click('[data-action="campBack"]');
  await langs('6-main-full');

  console.log('5. 새로 고침');
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('.scr-main, .scr-title', { timeout: 20_000 });
  if (await count('.scr-title')) await click('[data-action="loginOpen"]');
  await toCamp();
  check(await count('.camp-unit[data-field="camp-solo"][data-n="1"]') === 1 && await count('.camp-unit[data-field="camp-team"][data-n="5"]') === 1
    && await page.getAttribute('[data-field="merit"]', 'data-merit') === '5', '부대와 전공이 그대로다');
  check(errors.length === 0, `콘솔 오류 없음 ${errors.join(' | ')}`);
  console.log(failed ? '\n✗ 군막 — 실패가 있다' : `\n✓ 군막 한 바퀴 — 사진 ${SHOTS}`);
} catch (e) {
  failed = true;
  console.error(`  ✗ ${e instanceof Error ? e.message.split('\n').slice(0, 3).join(' ') : String(e)}`);
  await browser.contexts()[0]?.pages()[0]?.screenshot({ path: `${SHOTS}/fail.png` }).catch(() => undefined);
} finally {
  await browser.close();
  await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${uid}`, { method: 'DELETE', headers: admin });
  process.exit(failed ? 1 : 0);
}
