/**
 * 비무대 눈 확인 (2026-12-28, `screens/ArenaScreen.tsx` · `ArenaBattleScreen.tsx`) — 브라우저 둘 · 계정 둘
 *
 *   PART=lobby|battle BAND=day|dusk|night SHOTS=<dir> node --experimental-strip-types --env-file=.env tools/arena_ux.ts
 *
 * 5173 · 게임 API(8787) · 대전 서버(2567) 필요. 시험 계정을 만들고 끝나면 지운다. 두 `PART`는 계정이 따로라 동시에 돌려도 된다.
 * - lobby   방 목록(심은 줄 · 꽉 참 · 빈 목록) · 방 만들기 · 차례 정하기를 열 언어로, 덜 찬 부대, 방을 나가기 · 방장이 바뀌기
 * - battle  시작 → 첫 싸움 → 다음 싸움(남은 장수가 이어진다) → 새로고침 뒤 다시 붙기 → 항복 → 결과 둘
 */
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import type { Page } from 'playwright';
import { getProfile, saveProfileTrusted } from '../packages/server-api/src/profileStore.ts';
import { pool } from '../packages/server-api/src/db.ts';
import { GUIDE_IDS, MERIT_PER_WIN, attackSquadOf, createProfile, markGuideSeen, meritOf, setCampTeam } from '../packages/meta/src/index.ts';
import type { PlayerProfile } from '../packages/meta/src/index.ts';
import type { BattleState } from '../packages/rules/src/index.ts';
import { withGarrisons } from '../packages/meta/test/fixtures.ts';
import { grown } from '../packages/meta/test/wavesPlay.ts';
import { nextIntent } from './arenaPlay.ts';
import { MIN_SPEC } from './minSpec.ts';
import { shotDir } from './shotDir.ts';

const BASE = process.env['BASE'] ?? 'http://localhost:5173';
const PART = process.env['PART'] ?? 'lobby';
const SUPABASE_URL = process.env['SUPABASE_URL']!;
const KEY = process.env['SUPABASE_SECRET_KEY']!;
const SHOTS = process.env['SHOTS'] ?? shotDir('arena_ux');
const HOUR = { day: 12, dusk: 18, night: 22 }[process.env['BAND'] ?? 'day'] ?? 12;
const LANGS = ['en', 'ja', 'zh_Hans', 'zh_Hant', 'es_419', 'it', 'pt_BR', 'pt_PT', 'mn', 'ko'];
const admin = { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' };
const errors: string[] = [];
const uids: string[] = [];
let failed = false;
const check = (good: boolean, m: string): void => { if (good) console.log(`  ✓ ${m}`); else { failed = true; console.error(`  ✗ ${m}`); } };
const browser = await chromium.launch();

interface Seat { uid: string; city: string; page: Page; board: { rows: unknown }; i18n: () => string }

async function seat(name: string, seed: number, size: 3 | 5, level: number, team = size): Promise<Seat> {
  const email = `arena-ux-${randomUUID()}@samchess.test`;
  const password = randomUUID();
  const uid = (await (await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
    method: 'POST', headers: admin, body: JSON.stringify({ email, password, email_confirm: true }),
  })).json() as { id: string }).id;
  uids.push(uid);
  const city = `${name}${randomUUID().slice(0, 4)}`;
  let p: PlayerProfile = withGarrisons({ ...createProfile(city, seed), cityLevel: 3, grain: 20 }, { attack: size });
  p = { ...p, tutorial: { done: ['basic-1', 'basic-2', 'basic-3', 'basic-duel', 'basic-debate'] } };
  const picks = attackSquadOf(p)!.picks;
  p = setCampTeam(grown(p, picks.map((x) => x.officer), level), picks.slice(0, team));
  for (const id of GUIDE_IDS) p = markGuideSeen(p, id);
  await saveProfileTrusted(uid, p);

  const page = await (await browser.newContext({ viewport: { width: MIN_SPEC.width, height: MIN_SPEC.height }, deviceScaleFactor: 2 })).newPage();
  let i18nUrl = '';
  /** 심은 방 목록 — 응답만 바꾼다. `null`이면 서버 것 그대로 */
  const board: Seat['board'] = { rows: null };
  await page.route('**/arena/rooms', async (r) => (board.rows ? r.fulfill({ json: board.rows }) : r.continue()));
  page.on('request', (r) => { if (r.url().includes('/src/i18n/index.ts')) i18nUrl = r.url(); });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(m.text()); });
  page.on('response', (r) => { if (r.status() >= 400 && /arena|battle|jungwon/.test(r.url())) errors.push(`${r.status()} ${new URL(r.url()).pathname}`); });
  if (PART === 'lobby') { const d = new Date(); d.setHours(HOUR, 0, 0, 0); await page.clock.setFixedTime(d); }
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.click('[data-action="loginOpen"]');
  await page.fill('[data-field="email"]', email);
  await page.fill('[data-field="password"]', password);
  await page.click('[data-action="enter"]');
  await page.waitForSelector('#frame:not([data-sky]) .scr-main .city-hots', { timeout: 60_000 });
  await page.waitForTimeout(1200);
  await page.click('.field-door', { force: true });
  await page.waitForSelector('.city-pan', { timeout: 5000 });
  await page.waitForTimeout(500);
  await page.mouse.click(MIN_SPEC.width / 2, MIN_SPEC.height * 0.55);
  await page.waitForSelector('.city-hots[data-view="field"]', { timeout: 8000 });
  await page.waitForTimeout(400);
  await enterPlace(page);
  return { uid, city, page, board, i18n: () => i18nUrl };
}

async function enterPlace(page: Page): Promise<void> {
  await page.click('.city-hot[data-place="arena"]', { force: true });
  await page.waitForSelector('.scr-fplace-arena', { timeout: 8000 });
  await page.waitForSelector('.intro-enter', { state: 'detached', timeout: 5000 });
  await page.waitForSelector('.arena-rooms:not([data-state="loading"])', { timeout: 8000 });
}

/** 지금 화면을 열 언어로 — 화면을 넘거나 잘린 글, 겹친 판, 없는 그림을 적는다 */
async function langs(s: Seat, name: string): Promise<void> {
  const bad: string[] = [];
  for (const lang of LANGS) {
    await s.page.evaluate(async ([l, url]) => { (await import(/* @vite-ignore */ url!)).setLang(l); }, [lang, s.i18n()]);
    await s.page.waitForTimeout(250);
    const r = await s.page.evaluate(() => {
      const f = document.querySelector('#frame')!.getBoundingClientRect();
      const q = [...document.querySelectorAll<HTMLElement>('.scr-fplace :is(.place-nm, .place-panel, .lbl, .arena-count, .arena-room > .n, .waves-none, .arena-out, .arena-line h3, .arena-nofoe, .raid-vs, .raid-vs-stands, .modal, .modal-ttl, .frg-confirm-body, label)')];
      const out = q.filter((e) => {
        const b = e.getBoundingClientRect();
        return b.left < f.left - 1 || b.right > f.right + 1 || b.bottom > f.bottom + 1 || !e.matches('.place-panel, .raid-vs, .raid-vs-stands, .modal, .arena-list') && e.scrollWidth > e.clientWidth + 2;
      }).map((e) => `${e.className}「${e.textContent!.slice(0, 24)}」`);
      const ps = [...document.querySelectorAll('.scr-fplace :is(.place-panel, .rdp-top, .arena-out)')].map((e) => e.getBoundingClientRect());
      ps.forEach((p, i) => { if (i > 0 && p.top < ps[i - 1]!.bottom - 1) out.push(`판 ${i} 겹침`); });
      if ([...document.querySelectorAll<HTMLImageElement>('.scr-fplace img')].some((e) => e.complete && !e.naturalWidth)) out.push('없는 그림');
      return out;
    });
    if (r.length) bad.push(`${lang}: ${r.join(', ')}`);
    if (['mn', 'es_419', 'ko'].includes(lang)) await s.page.screenshot({ path: `${SHOTS}/${name}-${lang}.png` });
  }
  check(bad.length === 0, `${name} — 열 언어가 화면 안에 든다 ${bad.join(' | ')}`);
}
const hush = async (page: Page): Promise<void> => {
  for (let i = 0; i < 4 && await page.locator('.stw').count(); i += 1) { await page.click('.stw-bubble', { timeout: 1500, force: true }).catch(() => undefined); await page.waitForTimeout(500); }
};
const make = async (s: Seat, title: string): Promise<void> => {
  await s.page.click('[data-action="arenaMake"]');
  await s.page.fill('#arenaTitle', title);
  await s.page.click('[data-action="arenaCreate"]');
  await s.page.waitForSelector('[data-field="arenaLobby"]', { timeout: 10_000 });
};
const join = async (s: Seat, host: Seat): Promise<void> => {
  await s.page.click(`.arena-room:has-text("${host.city}")`, { timeout: 12_000 });
  await s.page.waitForSelector('[data-modal="arenaJoin"]');
  await s.page.click('[data-action="arenaJoin"]');
  await s.page.waitForSelector('[data-field="arenaLobby"][data-foe="1"]', { timeout: 10_000 });
  await host.page.waitForSelector('[data-field="arenaLobby"][data-foe="1"]', { timeout: 10_000 });
};

try {
  if (PART === 'lobby') {
    const [a, b, c] = await Promise.all([seat('한중', 77, 5, 7), seat('Constant', 78, 3, 4), seat('탁현', 79, 3, 1, 2)]);
    console.log('1. 방 목록');
    check(await c.page.isDisabled('[data-action="arenaMake"]'), '둘뿐인 부대로는 [방 만들기]가 막힌다');
    check(await c.page.waitForSelector('.stw[data-say="arenaWhy"]', { timeout: 6000 }).then(() => true, () => false), '무관이 군막으로 안내한다');
    await c.page.screenshot({ path: `${SHOTS}/1-noteam.png` });
    a.board.rows = { rooms: [], count: 50, cap: 50 };
    await a.page.waitForSelector('.arena-count[data-full="1"]', { timeout: 8000 });
    check(await a.page.isDisabled('[data-action="arenaMake"]') && await a.page.locator('.waves-none').count() === 1, '꽉 차면 붉게 서고 [방 만들기]가 막힌다');
    await langs(a, '1-full');
    const names = ['선봉은 누구냐', '', '가나다라마바사아자차카타', 'WWWWWWWWWWWW', '', '비무대 첫 판', '연승 도전'];
    a.board.rows = { count: 12, cap: 50, rooms: names.map((title, i) => ({ id: `r${i}`, title, cityName: ['허창성', 'Constantinopolis', '長安の都', 'WWWWWWWWWWWW', 'Хархорум хот', '초현성', '업성'][i], size: 3 + i % 3, power: 1180 + i * 137 })) };
    await a.page.waitForSelector('.arena-room', { timeout: 8000 });
    await langs(a, '1-list');
    const h = (): Promise<number> => a.page.evaluate(() => Math.round(document.querySelector('.arena-rooms')!.getBoundingClientRect().height));
    const h1 = await h();
    await a.page.click('.arena-rooms [data-action="nextPage"]');
    check(h1 === await h() && await a.page.locator('.arena-room').count() === 2, '쪽을 넘겨도 판 높이가 같다');
    await a.page.click('.arena-room');
    await a.page.waitForTimeout(400);
    await langs(a, '1-ask');
    await a.page.click('[data-action="arenaJoinBack"]');
    a.board.rows = null;

    console.log('2. 방 만들기 · 차례 정하기');
    await a.page.waitForTimeout(3300);
    await a.page.click('[data-action="arenaMake"]');
    await a.page.fill('#arenaTitle', '열두 글자를 넘기는 긴 제목입니다');
    check((await a.page.inputValue('#arenaTitle')).length === 12, '제목은 열두 자까지');
    await a.page.fill('#arenaTitle', '');
    await a.page.waitForTimeout(400);
    await langs(a, '2-make');
    await a.page.click('[data-action="arenaCreate"]');
    await a.page.waitForSelector('[data-field="arenaLobby"]', { timeout: 10_000 });
    check((await a.page.textContent('.place-nm')) === `${a.city}의 방`, '제목을 비우면 도시 이름의 방');
    check(await a.page.isDisabled('[data-action="arenaStart"]'), '혼자면 시작할 수 없다');
    await langs(a, '2-alone');
    await join(b, a);
    await b.page.waitForTimeout(500);
    await langs(b, '2-guest');
    await langs(a, '2-host');
    const order = (s: Seat): Promise<string[]> => s.page.$$eval('.arena-seat:not([data-empty])', (q) => q.map((e) => (e as HTMLElement).dataset['officer']!));
    const was = await order(a);
    check(await a.page.locator('.arena-swap').count() === 3 && await b.page.locator('.arena-swap').count() === 1, '맨 나중(King) 자리에는 바꾸는 단추가 없다');
    await a.page.click('[data-swap="2"]');
    await a.page.waitForFunction((o) => (document.querySelector('[data-seat="2"]') as HTMLElement).dataset['officer'] === o, was[2]!, { timeout: 5000 });
    check((await order(a)).join() === [was[0], was[2], was[1], was[3], was[4]].join(), '누르면 이웃한 둘이 바뀐다');
    await b.page.click('[data-action="arenaReady"]');
    await a.page.waitForSelector('[data-action="arenaStart"]:not([disabled])', { timeout: 5000 });
    await b.page.waitForSelector('[data-action="arenaReady"][disabled]', { timeout: 5000 });
    check( await b.page.isDisabled('[data-swap="1"]'), '준비하면 기다리는 단추가 되고 차례가 굳는다');
    await langs(b, '2-waiting');
    await langs(a, '2-ready');
    await hush(a.page);
    await a.page.click('.place-home');
    await b.page.waitForSelector('[data-field="arenaLobby"][data-host="1"][data-foe="0"]', { timeout: 8000 });
    check(true, '방장이 나가면 참가자가 방장이 된다');
    await b.page.click('.place-home');
  } else {
    const [a, b] = await Promise.all([seat('한중', 77, 3, 9), seat('허창', 78, 3, 3)]);
    type Pb = { phase: string; state: BattleState; submit: (i: unknown) => boolean };
    const state = (s: Seat): Promise<{ phase: string; state: BattleState } | null> => s.page.evaluate(`(() => { const p = window.__battle?.scene?.debugPlayback; return p ? { phase: p.phase, state: { ...p.state, log: [] } } : null; })()`).catch(() => null) as Promise<{ phase: string; state: BattleState } | null>;
    const boutOf = async (s: Seat): Promise<number> => (await state(s))?.state.arena?.n ?? 0;
    const shown = async (s: Seat, n: number): Promise<void> => {
      await s.page.waitForFunction((k) => (window as unknown as { __battle?: { scene?: { debugPlayback?: Pb } } }).__battle?.scene?.debugPlayback?.state.arena?.n === k, n, { timeout: 40_000 });
      await s.page.waitForSelector('#frame:not([data-booting])', { timeout: 20_000 });
      await s.page.waitForSelector('.waves-cut', { state: 'detached', timeout: 10_000 });
    };
    /** 둘 다 두면서 `stop`이 참이 될 때까지 */
    const play = async (stop: () => Promise<boolean>): Promise<void> => {
      for (const end = Date.now() + 150_000; Date.now() < end;) {
        if (await stop()) return;
        for (const s of [a, b]) {
          const now = await state(s);
          if (now?.phase !== 'awaitingInput' || !now.state.activeUnit) continue;
          const it = JSON.stringify(nextIntent(now.state)); const did = await s.page.evaluate(`window.__battle?.scene?.debugPlayback?.submit(${it})`).catch((e: Error) => e.message); if (process.env['DEBUG']) console.log(s.city, it, did);
        }
        await a.page.waitForTimeout(150);
      }
      throw new Error('제때 안 끝났다');
    };
    console.log('3. 싸움');
    await make(a, '선봉은 누구냐');
    await join(b, a);
    await b.page.click('[data-action="arenaReady"]');
    await a.page.click('[data-action="arenaStart"]:not([disabled])', { timeout: 6000 });
    await Promise.all([a, b].map((s) => s.page.waitForSelector('.arena-cut[data-bout="1"]', { timeout: 15_000 })));
    await a.page.waitForTimeout(600);
    await a.page.screenshot({ path: `${SHOTS}/3-cut.png` });
    await Promise.all([shown(a, 1), shown(b, 1)]);
    check((await getProfile(a.uid))!.grain === 17, '군량 셋이 나갔다');
    await play(async () => (await state(a))?.phase === 'awaitingInput' || (await state(b))?.phase === 'awaitingInput');
    await a.page.waitForTimeout(1500);
    await Promise.all([a.page.screenshot({ path: `${SHOTS}/3-a.png` }), b.page.screenshot({ path: `${SHOTS}/3-b.png` })]);
    let endShot = false;
    await play(async () => {
      if (!endShot && (await state(a))?.state.phase === 'finished') { endShot = true; await a.page.screenshot({ path: `${SHOTS}/3-end.png` }); }
      return await boutOf(a) === 2 || await a.page.locator('.waves-cut[data-bout="next"]').count() > 0;
    });
    await a.page.screenshot({ path: `${SHOTS}/3-next.png` });
    await Promise.all([a, b].map((s) => s.page.waitForSelector('.arena-cut[data-bout="2"]', { timeout: 20_000 })));
    await b.page.waitForTimeout(500);
    await b.page.screenshot({ path: `${SHOTS}/3-cut2.png` });
    await Promise.all([shown(a, 2), shown(b, 2)]);
    const two = (await state(a))!.state;
    check(two.arena!.left.P1 + two.arena!.left.P2 === 5 && await a.page.locator('#frame canvas').count() === 1, `둘째 싸움이 선다 — 남은 장수 ${two.arena!.left.P1} : ${two.arena!.left.P2}`);
    await play(async () => (await state(a))?.phase === 'awaitingInput');
    const day = Number(await a.page.getAttribute('.ib-day', 'data-day'));
    check(day >= Math.floor(two.arena!.before / 10) / 10 && two.arena!.before > 0, `날짜가 이어진다 (앞 싸움 ${(two.arena!.before / 100).toFixed(1)}일 · 지금 ${day}일)`);
    await a.page.screenshot({ path: `${SHOTS}/3-bout2.png` });

    console.log('4. 다시 붙기');
    await b.page.reload({ waitUntil: 'networkidle' });
    await b.page.waitForSelector('.scr-title, .scr-main, #frame.battle', { timeout: 20_000 });
    if (await b.page.locator('.scr-title').count()) await b.page.click('[data-action="loginOpen"]').catch(() => undefined);
    await b.page.waitForSelector('#frame.battle', { timeout: 30_000 });
    await shown(b, await boutOf(a));
    check(true, '새로 고치면 싸우던 자리로 돌아온다');

    console.log('5. 항복 · 결과');
    await play(async () => (await state(b))?.phase === 'awaitingInput');
    await b.page.waitForTimeout(600);
    await b.page.click('#bexit');
    await b.page.waitForSelector('[data-modal="surrender"]');
    await b.page.click('[data-modal="surrender"] [data-action="surrender"]');
    await a.page.waitForSelector('[data-screen="arenaResult"][data-how="win"]', { timeout: 40_000 });
    await b.page.waitForSelector('[data-screen="arenaResult"][data-how="lose"]', { timeout: 40_000 });
    await a.page.waitForSelector(`[data-field="gain-merit"][data-n="${MERIT_PER_WIN}"]`, { timeout: 12_000 });
    await a.page.waitForTimeout(1200);
    await Promise.all([a.page.screenshot({ path: `${SHOTS}/5-win.png` }), b.page.screenshot({ path: `${SHOTS}/5-lose.png` })]);
    const [pa, pb] = [(await getProfile(a.uid))!, (await getProfile(b.uid))!];
    check(meritOf(pa) === MERIT_PER_WIN && meritOf(pb) === 0 && !pa.jungwon?.arena && !pb.jungwon?.arena, '이긴 쪽만 전공을 받는다');
    await a.page.click('[data-action="arenaBack"]');
    await a.page.waitForSelector('.arena-rooms[data-state="ready"]', { timeout: 10_000 });
    check(true, '[비무대로]는 방 목록으로 간다');
  }
  check(errors.length === 0, `콘솔 오류 없음 ${errors.slice(0, 4).join(' | ')}`);
} catch (e) {
  failed = true;
  console.error(e);
  if (errors.length) console.error(errors.slice(0, 6));
  await Promise.all(browser.contexts().map((c, i) => c.pages()[0]?.screenshot({ path: `${SHOTS}/fail-${PART}-${i}.png` }).catch(() => undefined)));
} finally {
  await browser.close();
  for (const uid of uids) {
    await pool.query('delete from profiles where uid = $1', [uid]);
    await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${uid}`, { method: 'DELETE', headers: admin });
  }
  await pool.end();
  console.log(`사진 → ${SHOTS}`);
}
process.exit(failed ? 1 : 0);
