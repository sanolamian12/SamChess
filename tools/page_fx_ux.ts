/**
 * 건물 안 쪽 넘김 · 「아이템 설정」 눈 확인 (2026-12-15) — 쪽 넘김(`screens/navFx.ts`의 `playPage`)을 한가운데서 멈춰 찍고 잰다.
 *
 *   npm run look:pageFx                       (휴대폰 최소사양 · 한국어)
 *   UI_LANG=mn VIEW=wide SHOTS=<dir> npm run look:pageFx
 *
 * 필요한 것: `npm run dev`(5173) · `npm run server-api`(8787). 시험 계정을 심고 끝나면 지운다.
 * - 꺾쇠가 있는 화면마다 — 사본이 한 장인가(줄마다 갈리지 않나) · 새 쪽 사본의 끝자리가 진짜와 1px 안에 겹치나
 * - 장수 상세 「아이템 설정」 — 칸 열여섯 · 빈 낱개를 누르면 쥔다 · 남이 든 낱개는 회수 확인 · 확인해도 이 판은 안 닫힌다
 * - 건물 안 화면 전환 — 들어가면 왼쪽으로, 돌아오면 오른쪽으로 밀리나 · 끝나면 사본이 안 남나 · 나갔다 다시 들어와도 방향이 맞나
 * 하나라도 어긋나면 실패(exit 1)한다.
 */
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { MARKET_ITEMS, OFFICERS } from '@samchess/data';
import { SORTIE_TUTORIALS, raidDay } from '@samchess/meta';
import { reenter } from './reenter.ts';
import { getProfile, saveProfileTrusted } from '../packages/server-api/src/profileStore.ts';
import { shotDir } from './shotDir.ts';
import { MIN_SPEC, MIN_SPEC_PORTRAIT } from './minSpec.ts';

const BASE = process.env['BASE'] ?? 'http://localhost:5173';
const SUPABASE_URL = process.env['SUPABASE_URL']!;
const SUPABASE_SECRET_KEY = process.env['SUPABASE_SECRET_KEY']!;
const SHOTS = process.env['SHOTS'] ?? shotDir('page_fx');
const LANG = process.env['UI_LANG'] ?? '';
const WIDE = process.env['VIEW'] === 'wide';

const email = `page-fx-${randomUUID()}@samchess.test`;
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
const fails: string[] = [];
const fail = (m: string): void => { fails.push(m); console.log(`✗ ${m}`); };

try {
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem('samchess.navFx', 'slide'); });
  if (LANG) await page.evaluate((l) => localStorage.setItem('samchess.lang', l), LANG);
  await page.reload({ waitUntil: 'networkidle' });
  await page.click('[data-action="loginOpen"]');
  await page.fill('[data-field="email"]', email);
  await page.fill('[data-field="password"]', password);
  await page.click('[data-action="enter"]');
  await page.waitForSelector('.scr-new, .scr-main', { timeout: 20_000 });
  if (await page.$('.scr-new')) {
    await page.fill('.scr-new .newgame-form input', `쪽넘김-${randomUUID().slice(0, 4)}`);
    await page.click('.scr-new .newgame-form .btn.primary');
    await page.click('[data-action="openingEnter"]', { timeout: 40_000 });
  }
  // 가입 직후 화면이 내보내는 저장(`PUT /profile` — `marketCarry`는 클라이언트 소유 칸)이 가라앉은 뒤에 심는다. 먼저 심으면 늦게 닿은 그 저장이 지급을 덮는다
  await page.waitForSelector('#frame:not([data-arrive]) .scr-main', { timeout: 20_000 });
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(1500);
  // 장터 Lv2 — 정원 24. 장터 품목 앞의 열 가지를 둘씩(스무 개 — 「아이템 설정」이 두 쪽), 앞의 세 장수에게 하나씩 지급
  const stored = (await getProfile(uid))!;
  const items = MARKET_ITEMS.slice(0, 10).map((m) => m.id);
  const officers = Object.keys(stored.roster).slice(0, 2);
  // 장수 열넷 — 고르기 팝업이 두 쪽(한 쪽 여섯)이 되게. 있던 장수의 성장 그대로 이름만 바꿔 심는다(Lv1)
  const extra = OFFICERS.filter((o) => !stored.roster[o.id as keyof typeof stored.roster]).slice(0, 9);
  const base = Object.values(stored.roster)[0]!;
  const roster = { ...stored.roster, ...Object.fromEntries(extra.map((o) => [o.id, { ...base, officer: o.id, level: 1, growth: [] }])) };
  const now = Date.now();
  await saveProfileTrusted(uid, {
    ...stored, roster, cityLevel: 2, gold: 99, tutorial: { done: [...SORTIE_TUTORIALS] }, buildings: { ...stored.buildings, market: 2, farm: 1, forge: 1, academy: 1, hospital: 1 },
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

  await page.evaluate(() => {
    const w = window as unknown as { __freeze: boolean; __push?: number[] };
    const an = Element.prototype.animate; const st = window.setTimeout.bind(window);
    Element.prototype.animate = function (this: Element, k: Keyframe[] | PropertyIndexedKeyframes | null, o?: number | KeyframeAnimationOptions) {
      const r = an.call(this, k, o);
      // 화면 전환의 방향 — 사본의 판이 밀리는 쪽(나가는 판은 0에서, 들어오는 판은 0으로)
      const ks = Array.isArray(k) ? k.map((x) => /^translateX\((-?[\d.]+)(px)?\)$/.exec(String(x['transform'] ?? ''))?.[1]) : [];
      if (ks.length === 2 && ks[0] !== undefined && ks[1] !== undefined && this.closest('.scr[data-nfx-ghost]')) (w.__push ??= []).push(Math.sign(Number(ks[1]) - Number(ks[0])));
      if (w.__freeze) { r.pause(); r.currentTime = Number((o as KeyframeAnimationOptions).duration) * .5; }
      return r;
    };
    (window as unknown as { setTimeout: unknown }).setTimeout = (f: TimerHandler, ms = 0, ...r: unknown[]) => st(f, w.__freeze && ms > 200 && ms < 1000 ? 2500 : ms, ...r);
  });
  const go = (x: unknown) => page.evaluate((x) => (window as unknown as { __screen: { go: (s: unknown) => void } }).__screen.go(x), x);
  const film = async (name: string, sel: string): Promise<void> => {
    if (!await page.locator(`${sel}:not([disabled])`).count()) { fail(`${name} — 넘길 꺾쇠가 없다`); return; }
    await page.evaluate(() => { (window as unknown as { __freeze: boolean }).__freeze = true; });
    await page.click(sel); await page.waitForTimeout(500);
    await page.screenshot({ path: `${SHOTS}/mid-${name}.png` });
    const info = await page.evaluate(() => {
      const ls = [...document.querySelectorAll<HTMLElement>('[data-nfx-ghost]')]; const l = ls[0];
      if (!l) return null;
      const box = l.children[1] as HTMLElement; for (const an of box.getAnimations()) an.finish();
      const copy = box.firstElementChild!; const real = [...document.querySelectorAll('[data-nfx-hide]')].find((e) => !e.closest('[data-nfx-ghost]'))!.parentElement!;
      const rr = [...real.children].filter((e) => e !== l); const cc = [...copy.children];
      let off = 0; let n = 0;
      rr.forEach((r, i) => { if (!r.hasAttribute('data-nfx-hide')) return; const x = [r, ...r.querySelectorAll('*')]; const y = [cc[i]!, ...cc[i]!.querySelectorAll('*')];
        x.forEach((e, j) => { const p = e.getBoundingClientRect(); const q = y[j]!.getBoundingClientRect(); n++; off = Math.max(off, Math.abs(p.top - q.top), Math.abs(p.left - q.left), Math.abs(p.height - q.height)); }); });
      return { sheets: ls.length, off, text: `사본 ${ls.length}장 · 묶음 ${real.querySelectorAll(':scope > [data-nfx-hide]').length}개 in ${real.className} · 어긋남 ${off.toFixed(1)}px(${n})` };
    });
    if (!info) fail(`${name} — 쪽 넘김 연출이 안 돈다`);
    else if (info.sheets !== 1 || info.off > 1) fail(`${name} — ${info.text}`);
    else console.log(`✓ ${name} — ${info.text}`);
    await page.evaluate(() => { (window as unknown as { __freeze: boolean }).__freeze = false; });
    await page.waitForTimeout(2600);
  };
  const N = '.page-arrow[data-dir="next"]'; const P = '.page-arrow[data-dir="prev"]';
  await page.locator('[data-field="storage"] .mkt-store-grid [data-action="giveItem"]').first().click();
  await page.waitForTimeout(900); await film('pick', `.ofc-assign ${N}`);
  await page.click('[data-action="closeOfficerPick"]'); await page.waitForTimeout(600);
  await film('storage', `.mkt-store ${N}`);
  await page.click('[data-action="backHome"]'); await page.waitForTimeout(1800); await film('items', `.mkt-items ${N}`);
  await page.click('[data-action="backHome"]'); await page.waitForTimeout(1800);
  await page.click('[data-action="openGoods"]'); await page.waitForTimeout(1800); await film('goods', `.mkt-goods ${N}`);
  await go({ name: 'tutorials' }); await page.waitForTimeout(1800);
  await film('tut-prev', `.tut-list ${P}`); await film('tut-next', `.tut-list ${N}`);
  await go({ name: 'officers' }); await page.waitForTimeout(1800); await film('officers', `.ofc-table ${N}`); await film('officers-prev', `.ofc-table ${P}`);

  // ── 장수 상세 「아이템 설정」 — 아무것도 안 든 장수로 연다
  const H = '[data-modal="heldPick"]';
  const heldNow = () => page.getAttribute(`${H} .sqh-now [data-field="heldTile"]`, 'data-held');
  const me = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.ofc-table [data-officer]')].map((e) => e.dataset['officer']!));
  const taken = new Set([...officers, ...extra.slice(0, 4).map((o) => o.id as string)]);
  const who = me.find((o) => !taken.has(o));
  if (!who) throw new Error(`빈손인 장수가 첫 쪽에 없다 — ${me.join()}`);
  await page.locator(`.ofc-table [data-officer="${who}"]`).first().click();
  await page.waitForTimeout(700);
  await page.click('.ofcard [data-action="heldOpen"]');
  await page.waitForSelector(`${H} .sqh-cell`); await page.waitForTimeout(900);
  await page.screenshot({ path: `${SHOTS}/held-empty.png` });
  const look = await page.evaluate((h) => {
    const m = document.querySelector(h)!; const modal = m.querySelector('.modal')!.getBoundingClientRect(); const fr = document.querySelector('#frame')!.getBoundingClientRect();
    const paper = m.querySelector('.sqh-paper')!.getBoundingClientRect(); const cells = [...m.querySelectorAll('.sqh-cell, .sqh-slot')].map((e) => e.getBoundingClientRect());
    return { cells: cells.length, rows: new Set(cells.map((r) => Math.round(r.top + r.height / 2))).size, faces: m.querySelectorAll('.mkt-store-face').length, arrows: m.querySelectorAll('.page-arrow').length,
      inPaper: cells.every((r) => r.left >= paper.left && r.right <= paper.right && r.top >= paper.top && r.bottom <= paper.bottom), inFrame: modal.top >= fr.top && modal.bottom <= fr.bottom, h: Math.round(modal.height) };
  }, H);
  if (look.cells !== 16 || look.rows !== 4 || look.arrows !== 2 || !look.inPaper || !look.inFrame || look.faces < 1) fail(`아이템 설정의 짜임 ${JSON.stringify(look)}`); else console.log('✓ 아이템 설정', JSON.stringify(look));
  await film('held', `${H} ${N}`); await film('held-prev', `${H} ${P}`);
  const free = page.locator(`${H} .sqh-cell[data-assigned="0"]`).first(); const item = await free.getAttribute('data-item');
  await free.click(); await page.waitForTimeout(400);
  if (await heldNow() !== item || await page.locator(`${H} .sqh-cell[data-on="1"]`).getAttribute('data-item') !== item) fail('빈 낱개를 눌렀는데 안 쥔다');
  await page.screenshot({ path: `${SHOTS}/held-item.png` });
  // 남이 든 낱개 — 보관함과 같은 회수 확인. 가리개로 닫아도 · 확인해도 이 판은 그대로
  const other = page.locator(`${H} .sqh-cell[data-assigned="1"]:not([data-on="1"])`).first(); const holder = await other.getAttribute('data-holder');
  await other.click(); await page.waitForSelector('[data-modal="revokeItem"]'); await page.waitForTimeout(600);
  await page.screenshot({ path: `${SHOTS}/held-revoke.png` });
  await page.locator('[data-modal="revokeItem"]').click({ position: { x: 4, y: 4 } }); await page.waitForTimeout(500);
  if (!await page.$(H) || await page.$('[data-modal="revokeItem"]')) fail('회수 확인의 바깥을 눌렀는데 아이템 설정까지 닫혔다(또는 확인이 안 닫혔다)');
  await page.locator(`${H} .sqh-cell[data-holder="${holder}"]`).click(); await page.click('[data-modal="revokeItem"] [data-action="confirmOk"]'); await page.waitForTimeout(600);
  if (!await page.$(H) || await page.$(`${H} .sqh-cell[data-holder="${holder}"]`)) fail('회수를 확인했는데 그 장수의 배지가 남았다');
  if (await heldNow() !== item) fail('남의 것을 거뒀는데 내 것이 바뀌었다');
  await page.click(`${H} [data-action="heldClose"]`); await page.click('[data-action="heldSavedOk"]'); await page.waitForTimeout(500);
  if (await page.getAttribute('.ofcard [data-action="heldOpen"]', 'data-held') !== item) fail('카드의 [아이템]이 고른 것으로 안 바뀐다');
  await page.click('.ofcard [data-action="closeCard"]'); await page.waitForTimeout(500);
  await go({ name: 'collection' }); await page.waitForTimeout(1800); await film('clx', `.clx-list ${N}`); await film('clxfly', '.clx-side-arrow[data-dir="next"]');
  await go({ name: 'ranking', from: 'main' }); await page.waitForTimeout(7000); await film('rank', `.rkm-panel ${N}`);
  await go({ name: 'sortie' }); await page.waitForTimeout(7000); await film('sortie', `.mch-list ${N}`);

  // ── 건물 안 화면 전환 — 들어가면 왼쪽(−1), 돌아오면 오른쪽(+1)
  const turn = async (name: string, sel: string, want: 1 | -1, shot = false): Promise<void> => {
    const b = page.locator(sel).last();
    if (!await b.count()) { fail(`${name} — 누를 단추가 없다 (${sel})`); return; }
    await page.evaluate((z) => { const w = window as unknown as { __freeze: boolean; __push: number[] }; w.__push = []; w.__freeze = z; }, shot);
    await b.click(); await page.waitForTimeout(shot ? 500 : 900);
    if (shot) {
      await page.screenshot({ path: `${SHOTS}/turn-${name}.png` });
      await page.evaluate(() => { (window as unknown as { __freeze: boolean }).__freeze = false; });
      await page.waitForTimeout(2600);
    }
    const got = await page.evaluate(() => ({ push: (window as unknown as { __push: number[] }).__push, left: document.querySelectorAll('[data-nfx-ghost], [data-nfx-hide]').length }));
    if (!got.push.length || got.push.some((d) => d !== want)) fail(`${name} — 방향 ${JSON.stringify(got.push)}, ${want}이어야 한다`);
    else if (got.left) fail(`${name} — 사본이 ${got.left}개 남았다`);
    else console.log(`✓ ${name} — ${want < 0 ? '← 들어간다' : '→ 돌아온다'} (판 ${got.push.length})`);
  };
  const BACK = '[data-action="backBottom"], [data-action="backHome"], [data-action="admitBack"], [data-action="guardsBack"], .scr:not([data-nfx-ghost]) .cmd-panel .btn:last-of-type';
  const enter = async (x: unknown): Promise<void> => { await go({ name: 'main' }); await page.waitForTimeout(400); await go(x); await page.waitForTimeout(1500); };
  const act = (a: string): string => `.scr:not([data-nfx-ghost]) [data-action="${a}"]`;
  for (const [nm, x, a] of [
    ['궁궐-도시관리', { name: 'place', place: 'palace' }, 'city'], ['궁궐-장수일람', { name: 'place', place: 'palace' }, 'officers'],
    ['병영-부대편집', { name: 'place', place: 'barracks' }, 'editSquad'], ['병영-튜토리얼', { name: 'place', place: 'barracks' }, 'tutorial'],
    ['농지-보초병', { name: 'building', building: 'farm' }, 'openGuards'], ['대장간-연구', { name: 'building', building: 'forge' }, 'openResearch'],
    ['태학-연구', { name: 'building', building: 'academy' }, 'openResearch'], ['병원-입원', { name: 'building', building: 'hospital' }, 'admit'],
    ['대자보-순위', { name: 'board' }, 'ranking'], ['대자보-컬렉션', { name: 'board' }, 'collection'],
    ['장터-물자', { name: 'market' }, 'openGoods'],
  ] as const) {
    await enter(x); await turn(nm, act(a), -1, true);
    if (a === 'ranking') await page.waitForTimeout(6000);
    await turn(`${nm}-뒤로`, BACK, 1, a === 'city');
  }
  // 두 겹 들어갔다 나오기 · 안에서 곧장 나갔다 다시 들어가기(지난 길이 남으면 「뒤로」로 읽힌다)
  await enter({ name: 'market' });
  await turn('장터-아이템', act('openItems'), -1); await turn('장터-보관함', act('openStorage'), -1);
  await turn('장터-보관함-뒤로', BACK, 1); await turn('장터-아이템-뒤로', BACK, 1); await turn('장터-아이템-또', act('openItems'), -1);
  await enter({ name: 'market' }); await turn('장터-나갔다 다시', act('openItems'), -1);
  if (errors.length) fail(`화면 오류 — ${errors.join(' / ')}`);
  console.log(fails.length ? `실패 ${fails.length}건` : `모두 통과 — 사진 ${SHOTS}`);
  if (fails.length) process.exitCode = 1;
} finally {
  await browser.close();
  await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${uid}`, { method: 'DELETE', headers: { apikey: SUPABASE_SECRET_KEY, Authorization: `Bearer ${SUPABASE_SECRET_KEY}` } });
}
