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
import { MARKET_ITEMS, OFFICERS } from '@samchess/data';
import { raidDay } from '@samchess/meta';
import { reenter } from './reenter.ts';
import { getProfile, saveProfileTrusted } from '../packages/server-api/src/profileStore.ts';
import { shotDir } from './shotDir.ts';
import { MIN_SPEC, MIN_SPEC_PORTRAIT } from './minSpec.ts';

const BASE = process.env['BASE'] ?? 'http://localhost:5173';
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
  // 장수 열넷 — 고르기 팝업이 두 쪽(한 쪽 여섯)이 되게. 있던 장수의 성장 그대로 이름만 바꿔 심는다(Lv1)
  const extra = OFFICERS.filter((o) => !stored.roster[o.id as keyof typeof stored.roster]).slice(0, 9);
  const base = Object.values(stored.roster)[0]!;
  const roster = { ...stored.roster, ...Object.fromEntries(extra.map((o) => [o.id, { ...base, officer: o.id, level: 1, growth: [] }])) };
  const now = Date.now();
  await saveProfileTrusted(uid, {
    ...stored, roster, cityLevel: 2, gold: 99, buildings: { ...stored.buildings, market: 2, farm: 1 },
    // 오늘 도적떼는 이미 막아 냈다 — 농지가 있으면 도적떼 방어전이 떠 화면을 덮는다
    raid: { day: raidDay(now), bandits: 1, spawnedAt: now - 60_000, grainAtSpawn: 0, status: 'won', settledAt: now - 30_000 },
    // 소속 아이콘을 보려고 — 넷째 · 다섯째는 공격대, 일곱째는 수비대, 여섯째는 농지 파수꾼.
    // 한 장수는 한 자리에만 선다(2026-11-30 부대 통합) — 옛 「공격대 · 수비대 둘 다」 표시는 없어졌다. 덜 찬 부대도 저장된다
    squads: [
      { id: 'atk', role: 'attack', picks: [{ piece: 'King', officer: extra[0]!.id }, { piece: 'Rock', officer: extra[1]!.id }], deploy: { P1: null, P2: null }, record: {} },
      { id: 'def', role: 'defense', picks: [{ piece: 'King', officer: extra[3]!.id }], deploy: { P1: null, P2: null }, record: {} },
    ],
    farmGuards: [{ piece: 'King', officer: extra[2]!.id }],
    marketOwned: Object.fromEntries(items.map((id) => [id, 2])),
    marketBoughtAt: Object.fromEntries(items.map((id) => [id, [now - 2000, now - 1000]])),
    marketCarry: { [officers[0]!]: items[0]!, [officers[1]!]: items[3]!, [extra[0]!.id]: items[5]! },
  } as typeof stored);
  await page.reload({ waitUntil: 'networkidle' });
  await reenter(page);   // 새로고침은 입장 간판에서 선다 — [입장] 한 번
  await page.waitForSelector('#frame:not([data-sky]):not([data-arrive]) .scr-main', { timeout: 20_000 });
  await page.click('[data-place="market"]', { force: true });
  await page.click('[data-action="openItems"]');
  await page.click('[data-action="openStorage"]');
  await page.waitForSelector('[data-field="storage"] .mkt-store-grid .mkt-store-card[data-item]');
  await page.waitForTimeout(700);
  {
    const cmdY = (): Promise<string> => page.evaluate(() => {
      const r = document.querySelector('.place-body .mkt-cmds')!.getBoundingClientRect();
      return `${r.top.toFixed(1)}~${r.bottom.toFixed(1)}`;
    });
    const store = await cmdY();
    await page.click('[data-action="backHome"]');
    await page.waitForSelector('[data-field="itemShop"]');
    await page.waitForTimeout(400);
    const items = await cmdY();
    await page.click('[data-action="openStorage"]');
    await page.waitForSelector('[data-field="storage"] .mkt-store-grid .mkt-store-card[data-item]');
    await page.waitForTimeout(500);
    console.log(`바닥 명령 판 — 전투 아이템 ${items} · 보관함 ${store}`);
    if (items !== store) errors.push(`보관함 바닥 명령 판이 전투 아이템과 다른 자리다 (${items} · ${store})`);
  }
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
  // 장수 고르기(아이템 지급) — 제목 「장수 선택」 · 열 넷(이름 · 소속 · 상태 · 병기) · 한 쪽 여섯 · 꺾쇠 · 체크 칸과 [선택하기] 없음
  await page.click('[data-field="storageSort"] [data-sort="given"]');   // 지급 여부 초록 → 주홍(미지급 먼저)
  await page.click('[data-field="storageSort"] [data-sort="given"]');
  await page.waitForTimeout(200);
  // 누를 카드 — 같은 아이템이 둘씩이라, 고른 낱개(구매 시각)에 배지가 붙는지 뒤에서 본다
  const chosen = await page.$eval(`${GRID} .mkt-store-card[data-action="giveItem"]`, (e) => ({ item: e.getAttribute('data-item')!, bought: e.getAttribute('data-bought')! }));
  await page.click(`${GRID} .mkt-store-card[data-action="giveItem"]`);
  await page.waitForSelector('[data-modal="officerPick"] .ofc-assign');
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/pick-${tag}.png` });
  // 쪽마다 소속 · 병기 그림을 모은다(사진도 쪽마다)
  const affilSeen = new Set<string>();
  let eqSeen = 0;
  for (let n = 2; n <= 4; n++) {
    const nx = await page.$('[data-modal="officerPick"] [data-action="nextPage"]:not([disabled])');
    if (!nx) break;
    await nx.click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${SHOTS}/pick-${tag}-${n}.png` });
    const got = await page.evaluate(() => ({
      affil: [...document.querySelectorAll('[data-modal="officerPick"] [data-field="affil"]')].map((e) => e.getAttribute('data-affil')!),
      eq: document.querySelectorAll('[data-modal="officerPick"] .ofc-eq-art img').length,
    }));
    got.affil.forEach((a) => affilSeen.add(a));
    eqSeen += got.eq;
  }
  console.log(`장수 고르기 뒤쪽 — 소속 ${[...affilSeen].join(' | ')} · 병기 그림 ${eqSeen}`);
  while (await page.$('[data-modal="officerPick"] [data-action="prevPage"]:not([disabled])')) {
    await page.click('[data-modal="officerPick"] [data-action="prevPage"]');
    await page.waitForTimeout(150);
  }
  const pick = await page.evaluate(() => {
    const m = document.querySelector('[data-modal="officerPick"]')!;
    const head = m.querySelector('.ofc-thead')!;
    return {
      title: m.querySelector('.ofcpick-title')?.textContent ?? '',
      heads: [...head.children].filter((e) => getComputedStyle(e).display !== 'none').length,
      rows: m.querySelectorAll('.ofc-rows .ofc-row[data-officer]').length,
      check: m.querySelectorAll('[data-action="equipPick"], [data-action="equipConfirm"]').length,
      next: !!m.querySelector('[data-action="nextPage"]'),
      affil: [...m.querySelectorAll('[data-field="affil"]')].map((e) => e.getAttribute('data-affil')).join(' '),
      eqArt: m.querySelectorAll('.ofc-eq-art img').length,
    };
  });
  console.log(`장수 고르기 — 「${pick.title}」 · 열 ${pick.heads} · 줄 ${pick.rows} · 꺾쇠 ${pick.next ? '있음' : '없음'} · 소속 ${pick.affil} · 병기 그림 ${pick.eqArt}`);
  pick.affil.split(' ').forEach((a) => affilSeen.add(a));
  eqSeen += pick.eqArt;
  if (!affilSeen.has('defense') || !affilSeen.has('attack') || !affilSeen.has('farm')) errors.push('소속 아이콘(공격대 · 수비대 · 농지)이 다 안 보였다');
  if (eqSeen < 3) errors.push(`병기 그림이 ${eqSeen}개다 — 지급한 셋이 보여야 한다`);
  if (pick.heads !== 4) errors.push(`장수 고르기 열이 ${pick.heads}개다 — 이름 · 소속 · 상태 · 병기 넷`);
  if (pick.rows !== 6) errors.push(`장수 고르기 한 쪽이 ${pick.rows}줄이다 — 여섯`);
  if (pick.check) errors.push('체크 칸 · [선택하기]가 남았다');
  if (!pick.next) errors.push('장수 열넷인데 쪽 넘김 꺾쇠가 없다');
  // 줄을 누르면 「OO에게 지급합니다」 — [확인] · [뒤로 가기]
  await page.click('[data-modal="officerPick"] .ofc-rows .ofc-row[data-officer]');
  await page.waitForSelector('[data-modal="giveItem"]');
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${SHOTS}/give-ask-${tag}.png` });
  const giveText = await page.textContent('[data-modal="giveItem"] [data-field="giveAsk"]');
  const giveBox = await page.evaluate(() => {
    const m = document.querySelector('[data-modal="giveItem"] .modal') as HTMLElement;
    return { h: m.getBoundingClientRect().height.toFixed(1), pinned: m.style.minHeight, all: m.dataset['allLang'] ?? '' };
  });
  console.log(`지급 확인 — 「${giveText}」 · 판 높이 ${giveBox.h}px (박은 높이 ${giveBox.pinned || '없음'})`);
  if (giveBox.all !== '1') errors.push('지급 확인 판이 열 언어로 재이지 않았다');
  await page.click('[data-modal="giveItem"] [data-action="confirmCancel"]');   // 뒤로 가기 → 고르기 판이 그대로
  if (!await page.$('[data-modal="officerPick"]')) errors.push('지급 확인에서 [뒤로 가기]를 눌렀더니 장수 고르기도 닫혔다');
  await page.click('[data-modal="officerPick"] .ofc-rows .ofc-row[data-officer]');
  await page.click('[data-modal="giveItem"] [data-action="confirmOk"]');
  await page.waitForSelector('[data-modal="officerPick"]', { state: 'detached' });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${SHOTS}/given-${tag}.png` });
  {
    await page.click('[data-field="storageSort"] [data-sort="given"]', { force: true });   // 지급된 것 먼저(초록)
    await page.waitForTimeout(200);
    const badge = await page.$eval(`${GRID}`, (g, c) => {
      const same = [...g.querySelectorAll(`.mkt-store-card[data-item="${c.item}"]`)];
      return same.map((e) => `${e.getAttribute('data-bought')}:${e.getAttribute('data-holder') ?? '-'}`).join(' ');
    }, chosen);
    const ok = await page.$(`${GRID} .mkt-store-card[data-item="${chosen.item}"][data-bought="${chosen.bought}"][data-holder]`);
    console.log(`고른 낱개 — ${chosen.item} @${chosen.bought} · 그 아이템 카드들 ${badge}`);
    if (!ok) errors.push(`누른 카드(${chosen.item} @${chosen.bought})가 아닌 낱개에 배지가 붙었다 — ${badge}`);
    await page.click('[data-field="storageSort"] [data-sort="given"]', { force: true });   // 다시 주홍으로(뒤 검사는 그대로)
    await page.waitForTimeout(200);
  }
  // 회수 확인 — 같은 높이 규칙
  await page.click('[data-field="storageSort"] [data-sort="given"]', { force: true });   // 지급된 것 먼저(초록)
  await page.waitForTimeout(200);
  await page.click(`${GRID} .mkt-store-card[data-action="revokeItem"]`, { force: true });   // 「건넸다」 말풍선이 떠 있어도
  await page.waitForSelector('[data-modal="revokeItem"]');
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${SHOTS}/revoke-ask-${tag}.png` });
  const revokeBox = await page.evaluate(() => {
    const m = document.querySelector('[data-modal="revokeItem"] .modal') as HTMLElement;
    return { h: m.getBoundingClientRect().height.toFixed(1), pinned: m.style.minHeight, all: m.dataset['allLang'] ?? '' };
  });
  console.log(`회수 확인 — 판 높이 ${revokeBox.h}px (박은 높이 ${revokeBox.pinned || '없음'})`);
  if (revokeBox.all !== '1') errors.push('회수 확인 판이 열 언어로 재이지 않았다');
  await page.click('[data-modal="revokeItem"] [data-action="confirmCancel"]');
  // 얼굴 배지 — 지름 · 왼쪽 끝(그림 왼쪽에서)
  const face = await page.evaluate(() => {
    const f = document.querySelector('[data-field="storage"] .mkt-store-grid .mkt-store-face') as HTMLElement | null;
    if (!f) return null;
    const art = f.parentElement!.querySelector('.c-art')!.getBoundingClientRect();
    const r = f.getBoundingClientRect();
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    return { d: (r.width / rem).toFixed(3), left: ((r.left - art.left) / rem).toFixed(2) };
  });
  const tone = await page.evaluate(() => {
    const pick = (sel: string) => document.querySelector(sel) as HTMLElement | null;
    const given = pick('[data-field="storage"] .mkt-store-grid .mkt-store-card[data-assigned="1"]');
    const idle = pick('[data-field="storage"] .mkt-store-grid .mkt-store-card[data-assigned="0"]');
    const f = (c: HTMLElement | null, sel: string) => (c ? getComputedStyle(c.querySelector(sel)!).filter : '');
    return { givenArt: f(given, '.c-art'), givenFace: f(given, '.mkt-store-face'), idleArt: f(idle, '.c-art'),
      givenNm: given ? getComputedStyle(given.querySelector('.mkt-store-nm')!).color : '', idleNm: idle ? getComputedStyle(idle.querySelector('.mkt-store-nm')!).color : '' };
  });
  console.log(`지급 카드 — 그림 ${tone.givenArt} · 배지 ${tone.givenFace} · 이름 ${tone.givenNm} | 미지급 — 그림 ${tone.idleArt} · 이름 ${tone.idleNm}`);
  if (!tone.givenArt.includes('grayscale') || tone.givenFace.includes('grayscale') || tone.idleArt.includes('grayscale')) errors.push('지급한 카드만 그림이 잿빛이어야 한다(배지는 제 색)');
  console.log(`얼굴 배지 — 지름 ${face?.d}rem · 그림 왼쪽에서 ${face?.left}rem`);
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
  await page.screenshot({ path: `${SHOTS}/fail-${tag}.png` }).catch(() => {});
  console.error(`✗ ${e instanceof Error ? e.message : String(e)}`);
  process.exitCode = 1;
} finally {
  await browser.close();
  await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${uid}`, {
    method: 'DELETE', headers: { apikey: SUPABASE_SECRET_KEY, Authorization: `Bearer ${SUPABASE_SECRET_KEY}` },
  });
}
