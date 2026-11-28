/**
 * 장터 보관함 눈 확인 — 카드 판(한 줄에 셋 · 넷째 줄까지, 좁으면 셋째 줄까지) · 빈 공간 · 꺾쇠 쪽 넘김 (2026-11-28)
 *
 *   npm run look:storage                         (휴대폰 최소사양 · 한국어)
 *   UI_LANG=mn VIEW=wide SHOTS=<dir> npm run look:storage
 *
 * 필요한 것: `npm run dev`(5173) · `npm run server-api`(8787). 장터 Lv2(정원 24) · 아이템 열네 개(그중 둘은 장수에게 지급) 계정을 심는다.
 * 카드 글이 잘리거나 바닥 명령 판이 화면 밖으로 밀리면 실패한다.
 */
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { MARKET_ITEMS } from '@samchess/data';
import { getProfile, saveProfileTrusted } from '../packages/server-api/src/profileStore.ts';
import { shotDir } from './shotDir.ts';
import { MIN_SPEC, MIN_SPEC_PORTRAIT } from './minSpec.ts';

const BASE = 'http://localhost:5173';
const SUPABASE_URL = process.env['SUPABASE_URL']!;
const SUPABASE_SECRET_KEY = process.env['SUPABASE_SECRET_KEY']!;
const SHOTS = process.env['SHOTS'] ?? shotDir('storage_look');
const LANG = process.env['UI_LANG'] ?? '';
const WIDE = process.env['VIEW'] === 'wide';

const email = `storage-look-${randomUUID()}@samchess.test`;
const password = randomUUID();
const created = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
  method: 'POST',
  headers: { apikey: SUPABASE_SECRET_KEY, Authorization: `Bearer ${SUPABASE_SECRET_KEY}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ email, password, email_confirm: true }),
});
const uid = (await created.json() as { id: string }).id;
const browser = await chromium.launch();
const page = await browser.newPage(WIDE
  ? { viewport: { width: 1280, height: 800 } }
  : { viewport: MIN_SPEC_PORTRAIT, deviceScaleFactor: MIN_SPEC.dpr });
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(e.message));
const tag = `${LANG || 'ko'}${WIDE ? '-wide' : ''}`;

try {
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.evaluate(() => localStorage.clear());
  if (LANG) await page.evaluate((l) => localStorage.setItem('samchess.lang', l), LANG);
  await page.reload({ waitUntil: 'networkidle' });
  await page.click('[data-action="loginOpen"]');
  await page.fill('[data-field="email"]', email);
  await page.fill('[data-field="password"]', password);
  await page.click('[data-action="enter"]');
  await page.waitForSelector('.scr-new, .scr-main', { timeout: 20_000 });
  if (await page.$('.scr-new')) {
    await page.fill('.scr-new .newgame-form input', `보관실험-${randomUUID().slice(0, 4)}`);
    await page.click('.scr-new .newgame-form .btn.primary');
    await page.click('[data-action="openingEnter"]', { timeout: 40_000 });
  }
  // 가입 직후 화면이 내보내는 저장(`PUT /profile` — `marketCarry`는 클라이언트 소유 칸)이 가라앉은 뒤에 심는다. 먼저 심으면 늦게 닿은 그 저장이 지급을 덮는다
  await page.waitForSelector('#frame:not([data-arrive]) .scr-main', { timeout: 20_000 });
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(1500);
  // 장터 Lv2 — 정원 24. 장터 품목 앞의 일곱 가지를 둘씩(열네 개), 앞의 두 장수에게 하나씩 지급
  const stored = (await getProfile(uid))!;
  const items = MARKET_ITEMS.slice(0, 7).map((m) => m.id);
  const officers = Object.keys(stored.roster).slice(0, 2);
  const now = Date.now();
  await saveProfileTrusted(uid, {
    ...stored, cityLevel: 2, gold: 99, buildings: { ...stored.buildings, market: 2 },
    marketOwned: Object.fromEntries(items.map((id) => [id, 2])),
    marketBoughtAt: Object.fromEntries(items.map((id) => [id, [now - 2000, now - 1000]])),
    marketCarry: { [officers[0]!]: items[0]!, [officers[1]!]: items[3]! },
  } as typeof stored);
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('#frame:not([data-arrive]) .scr-main', { timeout: 20_000 });
  await page.click('[data-place="market"]', { force: true });
  await page.click('[data-action="openItems"]');
  await page.click('[data-action="openStorage"]');
  await page.waitForSelector('[data-field="storage"] .mkt-store-grid .mkt-store-card[data-item]');
  await page.waitForTimeout(700);
  /** 보이는 판의 칸만 — 숨은 사본(`.mkt-store-measure`)은 빼고 */
  const GRID = '[data-field="storage"] .mkt-store-grid';
  if (process.env['DEBUG']) {
    // 이 언어에서 가장 높은 이름 칸 (숨은 사본)
    const tall = await page.evaluate(() => {
      const top = (sel: string) => [...document.querySelectorAll<HTMLElement>(`[data-field="storage"] .mkt-store-measure ${sel}`)]
        .map((e) => ({ h: Math.round(e.getBoundingClientRect().height), t: e.textContent }))
        .sort((x, y) => y.h - x.h).slice(0, 3).map((x) => `${x.t}(${x.h})`).join(' · ');
      return `이름 ${top('.mkt-store-nm')}`;
    });
    console.log(`DBG ${LANG || 'ko'}: ${tall}`);
  }
  // 정렬 줄 — 「정렬」 칸이 판 폭의 1/3(왼쪽 정렬), 아이콘 넷이 남은 2/3을 똑같이 · 「정렬」 글자가 칸 안에 든다
  const sortRow = await page.evaluate(() => {
    const row = document.querySelector('[data-field="storageSort"]') as HTMLElement;
    const cols = getComputedStyle(row).gridTemplateColumns.split(' ').map(parseFloat);
    const icons = cols.slice(1);
    const t = row.querySelector('.mkt-store-sort-t') as HTMLElement;
    const tl = t.getBoundingClientRect();
    return {
      n: row.children.length, cols: cols.length,
      third: cols[0]! / cols.reduce((a, b) => a + b, 0),
      spread: Math.max(...icons) - Math.min(...icons),
      left: tl.left - row.getBoundingClientRect().left,
      textOver: tl.right - (row.getBoundingClientRect().left + cols[0]!),
    };
  });
  console.log(`정렬 줄 — 칸 ${sortRow.n}/${sortRow.cols} · 글자 칸 ${(sortRow.third * 100).toFixed(1)}% · 아이콘 폭 차 ${sortRow.spread.toFixed(1)}px · 왼쪽에서 ${sortRow.left.toFixed(1)}px · 「정렬」 넘침 ${sortRow.textOver.toFixed(1)}px`);
  if (sortRow.n !== 5 || sortRow.cols !== 5 || Math.abs(sortRow.third - 1 / 3) > 0.01 || sortRow.spread > 1) errors.push(`정렬 줄이 1/3 + 2/3(넷 균등)이 아니다 (${sortRow.n}칸, 글자 칸 ${(sortRow.third * 100).toFixed(1)}%, 아이콘 폭 차 ${sortRow.spread.toFixed(1)}px)`);
  if (sortRow.left > 12) errors.push(`「정렬」 글자가 왼쪽에 붙지 않았다 (${sortRow.left.toFixed(1)}px)`);
  if (sortRow.textOver > 0.5) errors.push(`「정렬」 글자가 칸을 ${sortRow.textOver.toFixed(1)}px 넘친다`);
  // 정렬 넷 — 누르면 초록, 또 누르면 주홍. 첫 쪽 카드 순서가 바뀌어야 한다(같은 품목이 둘씩이라 이름 · 값은 순서가 뒤집힌다)
  const order = (): Promise<string> => page.$$eval(`${GRID} [data-item]`, (els) => els.map((e) => `${e.getAttribute('data-item')}:${e.getAttribute('data-holder') ?? '-'}`).join(','));
  for (const col of ['name', 'price', 'given', 'bought']) {
    const head = `[data-field="storageSort"] [data-sort="${col}"]`;
    await page.click(head);
    await page.waitForTimeout(150);
    const green = await page.getAttribute(head, 'data-neon');
    const a = await order();
    await page.click(head);
    await page.waitForTimeout(150);
    const orange = await page.getAttribute(head, 'data-neon');
    const b = await order();
    console.log(`정렬 ${col} — ${green} → ${orange} · 순서 ${a === b ? '그대로' : '바뀜'}`);
    if (green !== 'green' || orange !== 'orange') errors.push(`정렬 ${col}: 네온이 ${green} → ${orange}다`);
    if (col !== 'bought' && a === b) errors.push(`정렬 ${col}: 두 번 눌러도 순서가 같다`);
    if (col !== 'bought') await page.screenshot({ path: `${SHOTS}/storage-${tag}-sort-${col}.png` });
  }
  await page.click('[data-field="storageSort"] [data-sort="bought"]');   // 구매일 초록으로 돌려 놓고 쪽을 넘긴다
  await page.waitForTimeout(200);
  const heights: number[] = [];
  let slotsSeen = 0;
  let capSeen = 0;
  for (let n = 1; n <= 6; n++) {
    await page.screenshot({ path: `${SHOTS}/storage-${tag}-${n}.png` });
    const m = await page.evaluate((GRID) => {
      const panel = document.querySelector('[data-field="storage"]') as HTMLElement;
      const grid = document.querySelector(GRID) as HTMLElement;
      const body = panel.closest('.place-body') as HTMLElement;
      const cmd = body.querySelector(':scope > .mkt-cmds') as HTMLElement;
      const cells = [...grid.children].map((e) => e.getBoundingClientRect());
      const clipped = [...grid.querySelectorAll('.mkt-store-nm, .mkt-store-empty')]
        .filter((e) => (e as HTMLElement).scrollHeight - (e as HTMLElement).clientHeight > 1 || (e as HTMLElement).scrollWidth - (e as HTMLElement).clientWidth > 1)
        .map((e) => e.textContent);
      return {
        panelH: panel.getBoundingClientRect().height,
        cellSpread: Math.max(...cells.map((r) => r.height)) - Math.min(...cells.map((r) => r.height)),
        cellOver: [...grid.querySelectorAll('.mkt-store-card')].filter((c) => (c as HTMLElement).scrollHeight > (c as HTMLElement).clientHeight + 1).length,
        rows: panel.dataset['rows'],
        cards: grid.querySelectorAll('.mkt-store-card').length,
        empty: grid.querySelectorAll('[data-slot="empty"]').length,
        voids: grid.querySelectorAll('.mkt-store-void').length,
        cap: Number(document.querySelector('[data-field="storageStatus"] [data-field="items"]')?.getAttribute('data-cap')),
        cmdOut: cmd.getBoundingClientRect().bottom - body.getBoundingClientRect().bottom,
        clipped,
      };
    }, GRID);
    console.log(`쪽 ${n} — 줄 ${m.rows} · 카드 ${m.cards} · 빈 공간 ${m.empty} · 정원 밖 ${m.voids} · 판 높이 ${m.panelH.toFixed(1)}px · 칸 높이 차 ${m.cellSpread.toFixed(1)}px · 명령 판 넘침 ${m.cmdOut.toFixed(1)}px`);
    heights.push(m.panelH);
    slotsSeen += m.cards + m.empty;
    capSeen = m.cap;
    if (m.cellSpread > 0.5) errors.push(`쪽 ${n} — 칸 높이가 ${m.cellSpread.toFixed(1)}px 다르다`);
    if (m.cellOver) errors.push(`쪽 ${n} — 카드 ${m.cellOver}장의 내용이 칸을 넘친다`);
    if (m.cmdOut > 1) errors.push(`쪽 ${n} — 바닥 명령 판이 ${m.cmdOut.toFixed(1)}px 밀렸다`);
    if (m.clipped.length) errors.push(`쪽 ${n} — 잘린 글: ${m.clipped.join(', ')}`);
    const next = await page.$('[data-field="storage"] [data-action="nextPage"]:not([disabled])');
    if (!next) break;
    await next.click();
    await page.waitForTimeout(400);
  }
  if (slotsSeen !== capSeen) errors.push(`카드 + 빈 공간이 ${slotsSeen}칸이다 — 보관함 정원 ${capSeen}칸이라야 한다`);
  if (Math.max(...heights) - Math.min(...heights) > 0.5) errors.push(`쪽마다 판 높이가 다르다 — ${heights.map((h) => h.toFixed(1)).join(' · ')}`);
  // 열 언어를 잰 칸 높이 — 언어가 달라도 같은 값이라야 한다(다른 언어로 돌린 결과와 견준다)
  const vars = await page.evaluate(() => {
    const s = getComputedStyle(document.querySelector('[data-field="storage"]')!);
    return s.getPropertyValue('--nm-h');
  });
  console.log(`카드 이름 칸 (열 언어 최대) — ${vars}`);
  // 전투 아이템 「구매하시겠습니까?」 — 효과 글 없이 그림 밑에서 묻고, 단추는 「예 (금화 × n)」
  await page.click('[data-action="backHome"]');
  await page.waitForSelector('[data-field="itemShop"] .mkt-item-card[data-item]');
  await page.click('[data-field="itemShop"] .mkt-item-card[data-item]');
  await page.waitForSelector('[data-modal="itemAsk"]');
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${SHOTS}/item-ask-${tag}.png` });
  const ask = await page.evaluate(() => {
    const m = document.querySelector('[data-modal="itemAsk"]')!;
    return { lead: !!m.querySelector('.mkt-confirm-lead'), q: m.querySelector('[data-field="itemAskWhat"]')?.textContent ?? '', ok: m.querySelector('[data-action="confirmOk"]')?.textContent ?? '' };
  });
  console.log(`구매 확인 — 「${ask.q}」 · 단추 「${ask.ok}」`);
  if (ask.lead) errors.push('구매 확인에 효과 글이 남았다');
  if (errors.length) throw new Error(errors.join(' | '));
  console.log(`✓ 보관함 — 사진 ${SHOTS}`);
} catch (e) {
  console.error(`✗ ${e instanceof Error ? e.message : String(e)}`);
  process.exitCode = 1;
} finally {
  await browser.close();
  await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${uid}`, {
    method: 'DELETE', headers: { apikey: SUPABASE_SECRET_KEY, Authorization: `Bearer ${SUPABASE_SECRET_KEY}` },
  });
}
