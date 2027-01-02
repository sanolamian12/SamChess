/**
 * 출정록 눈 확인 — 메인(인장 · 이벤트 단추) → 이벤트 창 → 출정록 → 칸 받기 → 축하 → 유료 칸 열기 → 장터 (2026-12-26, 수익 모델 ⑥-2)
 *
 *   SAMCHESS_DEV_SEASON=2027-samguk@<연 날> npm run server-api   (첫 시즌이 2027-04-04라 그 전에는 옮겨서 본다)
 *   SHOTS=<dir> UI_LANG=mn node --experimental-strip-types --env-file=.env tools/pass_ux.ts
 *
 * 필요한 것: `npm run dev`(5173) · 위의 게임 API(8787). 시험 계정을 만들고 끝나면 지운다. 화면마다 넘침 · 잘림 · 가장 작은 글자를 잰다.
 */
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { SEASON_ITEMS, seasonItemsOf } from '@samchess/data';
import { BASICS_TAB, GUIDE_IDS, completeTutorial, createProfile, freshPass, marketCapacity, markGuideSeen, passSlotPoints, seasonById } from '@samchess/meta';
import { pool } from '../packages/server-api/src/db.ts';
import { getProfile, saveProfileTrusted } from '../packages/server-api/src/profileStore.ts';
import { MIN_SPEC, MIN_SPEC_PORTRAIT } from './minSpec.ts';
import { shotDir } from './shotDir.ts';

const BASE = process.env['BASE'] ?? 'http://localhost:5173';
const API = process.env['API'] ?? 'http://localhost:8787';
const URL_ = process.env['SUPABASE_URL']!, SECRET = process.env['SUPABASE_SECRET_KEY']!;
const SHOTS = process.env['SHOTS'] ?? shotDir('pass_ux');
const LANG = process.env['UI_LANG'] ?? 'ko';
const fail = (m: string): never => { throw new Error(m); };
const headers = { apikey: SECRET, Authorization: `Bearer ${SECRET}`, 'Content-Type': 'application/json' };

const dev = (await (await fetch(`${API}/season/dev`)).json()) as { test: { id: string } | null };
const ID = dev.test?.id ?? fail('게임 API에 SAMCHESS_DEV_SEASON이 없다');
const S = seasonById(ID)!;
/** 장터의 시즌 쪽 — 그 시즌의 첫째와 마지막(가장 비싼) 아이템으로 짚는다 */
const ITEMS_NOW = seasonItemsOf(S.edition), FIRST = ITEMS_NOW[0]!.id, LAST = ITEMS_NOW[3]!.id;

const email = `pass-ux-${randomUUID()}@samchess.test`, password = randomUUID();
const made = await fetch(`${URL_}/auth/v1/admin/users`, { method: 'POST', headers, body: JSON.stringify({ email, password, email_confirm: true }) });
if (!made.ok) fail(`계정 생성 실패 — ${made.status}`);
const uid = ((await made.json()) as { id: string }).id;
const browser = await chromium.launch();
try {
  // 안내를 다 들은 계정 — 닫기 알림은 메인의 안내가 밀려 있으면 안 선다
  let p = createProfile(`출정성${Math.floor(Math.random() * 9000 + 1000)}`, 31);
  for (const id of BASICS_TAB) p = completeTutorial(p, id).profile;
  for (const id of GUIDE_IDS) p = markGuideSeen(p, id);
  await saveProfileTrusted(uid, {
    ...p, gold: 100, cityLevel: 7, buildings: { ...p.buildings, palace: 5, market: 5 },
    // 여덟째 칸을 조금 지난 자리 — 앞 다섯은 받았고 무료 셋이 기다린다
    pass: { ...freshPass(ID), points: passSlotPoints(S, 8) + 60, free: [1, 2, 3, 4, 5] },
  });
  const page = await browser.newPage({ viewport: { ...MIN_SPEC_PORTRAIT }, deviceScaleFactor: MIN_SPEC.dpr });
  page.setDefaultTimeout(10_000);
  // 다른 세션이 파일을 저장하면 Vite가 화면을 갈아 끼워 팝업이 사라진다 — 그 소식을 안 받는다
  await page.routeWebSocket(/.*/, () => {});
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(m.text()); });
  page.on('response', (r) => { if (r.status() === 404) errors.push(`404 ${decodeURI(new URL(r.url()).pathname)}`); });
  let n = 0;
  /** 사진 한 장 + 그 화면(팝업이 있으면 팝업)의 넘침 · 잘린 글자 · 가장 작은 글자 */
  const shot = async (name: string, scope: string): Promise<void> => {
    await page.screenshot({ path: `${SHOTS}/${LANG}-${String(++n).padStart(2, '0')}-${name}.png` });
    const r = await page.$eval(scope, (root) => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
      const cut: string[] = []; let min = 99, minT = '';
      const f = document.querySelector('#frame')!.getBoundingClientRect(), b = root.getBoundingClientRect();
      for (const e of root.querySelectorAll<HTMLElement>('*')) {
        const own = [...e.childNodes].some((c) => c.nodeType === 3 && c.textContent!.trim());
        if (!own || !e.getClientRects().length || getComputedStyle(e).visibility === 'hidden') continue;
        const s = parseFloat(getComputedStyle(e).fontSize) / rem;
        if (s < min) { min = s; minT = e.textContent!.trim().slice(0, 12); }
        // 글자가 저를 자르는 조상(칸 · 판) 밖으로 나갔나 — 제 상자만 재면 칸에 가려 잘린 것을 못 본다
        const g = document.createRange(); g.selectNodeContents(e); const q = g.getBoundingClientRect();
        for (let a = e.parentElement; a && a !== root.parentElement; a = a.parentElement) {
          if (getComputedStyle(a).overflow === 'visible' && !a.matches('.modal, .place-panel, .pas-cell, .city-pass')) continue;
          const z = a.getBoundingClientRect();
          if (q.right > z.right + 1 || q.left < z.left - 1 || q.bottom > z.bottom + 1 || q.top < z.top - 1) { cut.push(`${e.textContent!.trim()} ⊄ .${a.className.toString().split(' ')[0]}`); break; }
        }
        if (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow !== 'visible') cut.push(e.textContent!.trim());
      }
      return { cut, min: `${min.toFixed(2)}rem 「${minT}」`, out: b.bottom > f.bottom + 1 || b.right > f.right + 1 || b.top < f.top - 1, over: root.scrollHeight - root.clientHeight };
    });
    console.log(`${name}: 가장 작은 글자 ${r.min} · 넘침 ${r.over}px${r.out ? ' · ★ 프레임 밖' : ''}${r.cut.length ? ` · ★ 잘림 ${r.cut.join(' | ')}` : ''}`);
  };
  const celebrate = async (name: string): Promise<void> => {
    await page.waitForSelector('[data-modal="passDone"]', { timeout: 20_000 });
    await page.waitForTimeout(1_800);
    await shot(name, '[data-modal="passDone"]');
    await page.click('[data-modal="passDone"]');
    await page.waitForSelector('[data-modal="passDone"]', { state: 'detached', timeout: 8_000 });
  };

  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.evaluate((l) => { localStorage.clear(); localStorage.setItem('samchess.lang', l); }, LANG);
  await page.reload({ waitUntil: 'networkidle' });
  await page.click('[data-action="loginOpen"]');
  await page.fill('[data-field="email"]', email);
  await page.fill('[data-field="password"]', password);
  await page.click('[data-action="enter"]');
  await page.waitForSelector('#frame:not([data-sky]):not([data-arrive]) .scr-main', { timeout: 30_000 });
  await page.waitForSelector('[data-action="event"] .head-dot');
  await page.waitForTimeout(600);
  await shot('main', '.scr-main .city');
  console.log(`닫힘 알림: ${await page.evaluate(() => document.querySelector('.stw[data-say="passClosing"]')?.textContent ?? '없음')}`);

  await page.click('[data-action="event"]');
  await page.waitForSelector('[data-modal="event"]');
  await page.waitForTimeout(500);
  await shot('event', '[data-modal="event"]');
  if (await page.$('[data-action="event"] .head-dot')) fail('이벤트 창을 열었는데 붉은 점이 남았다');
  await page.click('[data-action="eventPass"]');
  await page.waitForSelector('[data-screen="pass"]');
  await page.waitForTimeout(900);
  await shot('pass', '.scr-pass');
  // 뒤 시즌의 이름도 — [받기]가 있는 칸에 갈아 끼워 두 줄을 넘는 아이템 · 머리줄을 넘는 시즌 이름을 찾는다
  const names = SEASON_ITEMS.map((x) => (LANG === 'ko' ? x.name : x.nameI18n?.[LANG as 'en'] ?? x.name));
  const long = await page.evaluate((names) => {
    const nm = document.querySelector('.pas-cell[data-state="ready"] .pas-cell-nm')!, was = nm.textContent;
    const bad = names.filter((n) => { nm.textContent = n; const r = document.createRange(); r.selectNodeContents(nm); return r.getBoundingClientRect().height > parseFloat(getComputedStyle(nm).lineHeight) * 2.4 || nm.scrollWidth > nm.clientWidth + 1; });
    nm.textContent = was;
    return bad;
  }, names);
  if (long.length) console.log(`★ 세 줄이 되는 시즌 아이템: ${long.join(' | ')}`);

  await page.click('[data-action="passHow"]');
  await page.waitForTimeout(400);
  await shot('how', '[data-modal="passHow"] .modal');
  await page.click('[data-action="howClose"]');
  // 다음 한 칸(6)만 열린다 — 뒤 칸은 어느 칸부터인지 말하고, 보관함이 차 막힌 칸은 무엇을 비울지 말한다
  if (await page.locator('.pas-cell[data-state="ready"]').count() !== 1) fail('열린 칸이 하나가 아니다');
  await page.click('.pas-row[data-slot="8"] .pas-cell[data-track="free"][data-state="wait"]');
  await page.waitForSelector('.stw[data-say="refused"]');
  await page.waitForTimeout(700);
  await shot('wait', '.scr-pass');
  await page.click('.pas-cell[data-state="ready"]');
  await celebrate('claim');
  if ((await getProfile(uid))!.pass!.free.length !== 6) fail('한 칸을 눌렀는데 한 칸이 안 받아졌다');
  await page.click('.pas-list [data-dir="prev"] button'); await page.waitForTimeout(700);
  await shot('pass-claimed', '.scr-pass');
  for (let i = 0; i < 4; i++) { await page.click('.pas-list [data-dir="next"] button'); await page.waitForTimeout(400); if (i > 0) await shot(`pass-${i + 2}`, '.scr-pass'); }

  // 잠긴 유료 칸을 누르면 사는 창 — 화면의 80% × 60%
  await page.click('.pas-row[data-finale] .pas-cell[data-track="paid"]');
  await page.waitForTimeout(500);
  // 금화가 모자라다 — 금빛 [금화 충전하기] → 장터의 금화 꾸러미 → 채우고 돌아오면 사는 창이 다시 서고 옥색 단추
  if (await page.$('[data-action="passBuyGold"]')) fail('금화가 모자란데 사기 단추가 섰다');
  await shot('buy-short', '[data-modal="passBuy"] .modal');
  await page.click('[data-action="passCharge"]');
  await page.waitForSelector('.mkt-charge[data-page="2"]');
  await page.waitForTimeout(800);
  await shot('charge', '.scr-market');
  await pool.query(`update profiles set data = jsonb_set(data, '{gold}', '1000') where uid = $1`, [uid]);
  await page.click('.scr-market [data-action="backHome"]');
  await page.waitForSelector('[data-screen="pass"]');
  await page.waitForSelector('[data-modal="passBuy"] [data-action="passBuyGold"]:not([disabled])');
  await page.waitForTimeout(500);
  await shot('buy', '[data-modal="passBuy"] .modal');
  await page.click('[data-action="passBuyGold"]');
  await celebrate('bought');
  const after = (await getProfile(uid))!;
  if (after.gold !== 870 || after.pass?.boughtAt === undefined || after.pass.paid.length) fail(`구매가 서버에 안 남았거나 유료 칸이 저절로 받아졌다 — 금화 ${after.gold}`);
  while (await page.$('.pas-list [data-dir="next"] button:not([disabled]), .pas-list button[data-dir="next"]:not([disabled])')) { await page.click('.pas-list [data-dir="next"]'); await page.waitForTimeout(400); }
  await shot('paid-5', '.scr-pass');
  for (let i = 0; i < 4; i++) { await page.click('.pas-list [data-dir="prev"] button'); await page.waitForTimeout(400); if (i === 1 || i === 3) await shot(`paid-${4 - i}`, '.scr-pass'); }
  await page.click('.pas-row[data-slot="1"] .pas-cell[data-track="paid"]');
  await celebrate('claim-item');
  await page.click('.pas-row[data-slot="2"] .pas-cell[data-track="paid"]');
  await celebrate('claim-officer');
  // 보관함이 가득 찬 채 아이템 칸(유료 4) 차례
  const now = (await getProfile(uid))!;
  await saveProfileTrusted(uid, { ...now, marketOwned: { [LAST]: marketCapacity(now) }, pass: { ...now.pass!, paid: [1, 2, 3] } });
  /** 서버의 계정을 다시 읽고 출정록으로 */
  const reopen = async (): Promise<void> => {
    await page.reload({ waitUntil: 'networkidle' });
    await page.click('[data-action="loginOpen"]');
    await page.waitForSelector('#frame:not([data-sky]):not([data-arrive]) .scr-main', { timeout: 30_000 });
    await page.waitForTimeout(800);
    await page.click('[data-action="event"]');
    await page.click('[data-action="eventPass"]');
    await page.waitForSelector('[data-screen="pass"]');
    await page.waitForTimeout(900);
  };
  await reopen();
  await shot('full', '.scr-pass');
  await page.click('.pas-row[data-slot="4"] .pas-cell[data-track="paid"][data-state="blocked"]');
  await page.waitForSelector('.stw[data-say="refused"]');
  await page.waitForTimeout(700);
  await shot('blocked', '.scr-pass');
  await saveProfileTrusted(uid, { ...(await getProfile(uid))!, marketOwned: {} });
  await reopen();
  // 장터 — 시즌 아이템은 전투 아이템의 마지막 쪽들
  await page.click('[data-action="passBack"]');
  await page.waitForSelector('.scr-main');
  await page.waitForTimeout(800);
  await page.click('[data-place="market"]', { force: true });
  await page.click('[data-action="openItems"]');
  await page.waitForSelector('.mkt-item-cards');
  for (let i = 0; i < 20 && !(await page.$(`.mkt-item-cards [data-item="${LAST}"]`)); i++) {
    await page.click('[data-field="itemShop"] [data-dir="next"] button');
    await page.waitForTimeout(150);
    if (await page.$(`.mkt-item-cards [data-item="${FIRST}"]`)) { await page.waitForTimeout(700); await shot('season-shop', '[data-field="itemShop"]'); }
  }
  await page.waitForTimeout(500);
  await page.click(`.mkt-item-cards [data-item="${LAST}"]`);
  await page.waitForTimeout(500);
  await shot('season-ask', '.modal.mkt-confirm');
  await page.click('.modal.mkt-confirm .btn.primary');
  await page.waitForSelector('[data-modal="bought"]');
  await page.waitForTimeout(3_500);
  await shot('season-bought', '[data-modal="bought"]');
  if (((await getProfile(uid))!.marketOwned?.[LAST] ?? 0) < 1) fail('장터에서 산 시즌 아이템이 서버에 없다');
  await page.goto(`${BASE}/?result=win&pass=45&lang=${LANG}`);
  await page.waitForTimeout(3_000);
  for (let i = 0; i < 6 && !(await page.isVisible('[data-field="gain-pass"]').catch(() => false)); i++) { await page.mouse.click(196, 600); await page.waitForTimeout(1_500); }
  await page.waitForTimeout(1_500);
  await shot('result', '#frame');
  console.log(errors.length ? `★ 오류 ${[...new Set(errors)].join(' / ')}` : '콘솔 오류 없음');
  console.log(`사진 ${n}장 → ${SHOTS}`);
} finally {
  await browser.close();
  await pool.query('delete from profiles where uid = $1', [uid]);
  await fetch(`${URL_}/auth/v1/admin/users/${uid}`, { method: 'DELETE', headers });
  await pool.end();
}
