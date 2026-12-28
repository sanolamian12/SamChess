/**
 * 영웅결집 눈 확인 (2026-12-28, `screens/RallyScreen.tsx` · `RallyBattleScreen.tsx`) — 브라우저 둘(방장 · 참가자) + 소켓 넷
 *
 *   PART=lobby|battle|result BAND=day|dusk|night SHOTS=<dir> node --experimental-strip-types --env-file=.env tools/rally_ux.ts
 *
 * 5173 · 게임 API(8787) · 대전 서버(2567) 필요. 시험 계정을 만들고 끝나면 지운다. 두 `PART`는 계정이 따로라 동시에 돌려도 된다.
 * - lobby   방 목록 · 방 만들기 · 대기실(빈 King · 자리 옮기기 · 장수 교체 · 남의 카드 · 인장 · 30초 · 내보내기)을 열 언어로
 * - result  화면 둘을 끝까지 두어 이긴 · 진 결과와, 내 명령이 열릴 때 남은 초
 * - battle  시작 → 싸움 → 새로고침 뒤 다시 붙기 → 턴 스틸 경고 → 나가기 → 퇴장 결과
 */
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import type { Page } from 'playwright';
import { saveProfileTrusted } from '../packages/server-api/src/profileStore.ts';
import { pool } from '../packages/server-api/src/db.ts';
import { CAMP_SHELF, GUIDE_IDS, carryCampItem, createProfile, markGuideSeen, setCampSolo } from '../packages/meta/src/index.ts';
import type { PlayerProfile, RallyLobbyView } from '../packages/meta/src/index.ts';
import { applyWire } from '../packages/rules/src/index.ts';
import type { BattleState, OfficerId } from '../packages/rules/src/index.ts';
import { itemById } from '@samchess/data';
import { RallyLink } from '../packages/client/src/battle/rallyLink.ts';
import { withGarrisons } from '../packages/meta/test/fixtures.ts';
import { grown } from '../packages/meta/test/wavesPlay.ts';
import { nextIntent } from './arenaPlay.ts';
import { MIN_SPEC } from './minSpec.ts';
import { shotDir } from './shotDir.ts';

const BASE = process.env['BASE'] ?? 'http://localhost:5173';
const WS = process.env['SAMCHESS_SERVER'] ?? 'ws://localhost:2567';
const PART = process.env['PART'] ?? 'lobby';
const SUPABASE_URL = process.env['SUPABASE_URL']!;
const KEY = process.env['SUPABASE_SECRET_KEY']!;
const SHOTS = process.env['SHOTS'] ?? shotDir('rally_ux');
const HOUR = { day: 12, dusk: 18, night: 22 }[process.env['BAND'] ?? 'day'] ?? 12;
const LANGS = ['en', 'ja', 'zh_Hans', 'zh_Hant', 'es_419', 'it', 'pt_BR', 'pt_PT', 'mn', 'ko'];
const admin = { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' };
const errors: string[] = [];
const uids: string[] = [];
let failed = false;
const check = (good: boolean, m: string): void => { if (good) console.log(`  ✓ ${m}`); else { failed = true; console.error(`  ✗ ${m}`); } };
const browser = await chromium.launch();
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

interface Acct { uid: string; city: string; email: string; password: string; roster: OfficerId[] }
async function account(name: string, i: number, level: number): Promise<Acct> {
  const email = `rally-ux-${randomUUID()}@samchess.test`;
  const password = randomUUID();
  const { id: uid } = await (await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, { method: 'POST', headers: admin, body: JSON.stringify({ email, password, email_confirm: true }) })).json() as { id: string };
  uids.push(uid);
  const city = `${name}${randomUUID().slice(0, 4)}`;
  let p: PlayerProfile = withGarrisons({ ...createProfile(city, 77), cityLevel: 3, grain: 20, tutorial: { done: ['basic-1', 'basic-2', 'basic-3', 'basic-duel', 'basic-debate'] } }, { attack: 5 });
  const roster = Object.keys(p.roster).sort() as OfficerId[];
  p = setCampSolo(grown(p, roster, level), roster[i % roster.length]!);
  // 설명이 가장 긴 아이템을 들린다 — 남의 카드가 가장 높아지는 경우
  const item = CAMP_SHELF.map((x) => itemById.get(typeof x === 'string' ? x : (x as { id: string }).id)!).sort((a, b) => b.text.length - a.text.length)[0]!.id;
  p = carryCampItem({ ...p, jungwon: { ...p.jungwon, merit: 0, items: { [item]: [1] } } } as PlayerProfile, roster[i % roster.length]!, item);
  for (const id of GUIDE_IDS) p = markGuideSeen(p, id);
  await saveProfileTrusted(uid, p);
  return { uid, city, email, password, roster };
}

interface Seat { a: Acct; page: Page; board: { rows: unknown }; i18n: () => string }
async function open(a: Acct): Promise<Seat> {
  const page = await (await browser.newContext({ viewport: { width: MIN_SPEC.width, height: MIN_SPEC.height }, deviceScaleFactor: 2 })).newPage();
  let i18nUrl = '';
  const board: Seat['board'] = { rows: null };
  await page.route('**/rally/rooms', async (r) => (board.rows ? r.fulfill({ json: board.rows }) : r.continue()));
  page.on('request', (r) => { if (r.url().includes('/src/i18n/index.ts')) i18nUrl = r.url(); });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(m.text()); });
  page.on('response', (r) => { if (r.status() >= 400 && /rally|battle|jungwon/.test(r.url())) errors.push(`${r.status()} ${new URL(r.url()).pathname}`); });
  if (PART === 'lobby') { const d = new Date(); d.setHours(HOUR, 0, 0, 0); await page.clock.setFixedTime(d); }
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.click('[data-action="loginOpen"]');
  await page.fill('[data-field="email"]', a.email);
  await page.fill('[data-field="password"]', a.password);
  await page.click('[data-action="enter"]');
  await page.waitForSelector('#frame:not([data-sky]) .scr-main .city-hots', { timeout: 60_000 });
  await page.waitForTimeout(1200);
  await page.click('.field-door', { force: true });
  await page.waitForSelector('.city-pan', { timeout: 5000 });
  await page.waitForTimeout(500);
  await page.mouse.click(MIN_SPEC.width / 2, MIN_SPEC.height * 0.55);
  await page.waitForSelector('.city-hots[data-view="field"]', { timeout: 8000 });
  await page.waitForTimeout(400);
  await page.click('.city-hot[data-place="rally"]', { force: true });
  await page.waitForSelector('.scr-fplace-rally', { timeout: 8000 });
  await page.waitForSelector('.intro-enter', { state: 'detached', timeout: 5000 });
  await page.waitForSelector('.arena-rooms:not([data-state="loading"])', { timeout: 8000 });
  return { a, page, board, i18n: () => i18nUrl };
}

/** 화면 없는 참가자 */
interface Bot { a: Acct; link: RallyLink; view: RallyLobbyView | null; opened: boolean; gone: unknown }
async function bot(a: Acct, room: string): Promise<Bot> {
  const { access_token: token } = await (await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST', headers: { apikey: process.env['SUPABASE_ANON_KEY']!, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: a.email, password: a.password }),
  })).json() as { access_token: string };
  const link = await RallyLink.join(room, WS, token);
  const b: Bot = { a, link, view: null, opened: false, gone: undefined };
  link.hooks = { onLobby: (v) => { b.view = v; }, onOpened: () => { b.opened = true; }, onGone: (w) => { b.gone = w ?? 'dropped'; } };
  link.resync();
  for (const end = Date.now() + 8000; !b.view && Date.now() < end;) await sleep(50);
  return b;
}

/** 지금 화면을 열 언어로 — 화면을 넘거나 잘린 글, 겹친 판, 없는 그림을 적는다 */
async function langs(s: Seat, name: string): Promise<void> {
  const bad: string[] = [];
  for (const lang of LANGS) {
    await s.page.evaluate(async ([l, url]) => { (await import(/* @vite-ignore */ url!)).setLang(l); }, [lang, s.i18n()]);
    await s.page.waitForTimeout(250);
    const r = await s.page.evaluate(() => {
      const f = document.querySelector('#frame')!.getBoundingClientRect();
      const q = [...document.querySelectorAll<HTMLElement>('.scr-fplace :is(.place-nm, .place-panel, .lbl, .arena-count, .arena-room > .n, .arena-room > .p, .waves-none, .arena-out, .modal, .modal-ttl, .frg-confirm-body, label, .rly-plate, .rly-half, .rly-seat, .rly-noking, .rly-pick, .rly-kick, .rly-city .w, .rly-item)')];
      const out = q.filter((e) => {
        const b = e.getBoundingClientRect();
        return b.left < f.left - 1 || b.right > f.right + 1 || b.bottom > f.bottom + 1 || !e.matches('.place-panel, .modal') && e.scrollWidth > e.clientWidth + 2;
      }).map((e) => `${e.className}「${e.textContent!.slice(0, 24)}」`);
      const ps = [...document.querySelectorAll('.scr-fplace :is(.place-panel, .arena-out)')].map((e) => e.getBoundingClientRect());
      ps.forEach((p, i) => { if (i > 0 && p.top < ps[i - 1]!.bottom - 1) out.push(`판 ${i} 겹침`); });
      if ([...document.querySelectorAll<HTMLImageElement>('.scr-fplace img')].some((e) => e.complete && !e.naturalWidth)) out.push('없는 그림');
      return out;
    });
    if (r.length) bad.push(`${lang}: ${r.join(', ')}`);
    if (['mn', 'es_419', 'ko'].includes(lang)) await s.page.screenshot({ path: `${SHOTS}/${name}-${lang}.png` });
  }
  check(bad.length === 0, `${name} — 열 언어가 화면 안에 든다 ${bad.join(' | ')}`);
}
const seatOf = (side: string, piece: string): string => `[data-seat="${side}-${piece}"]`;
const roomId = async (s: Seat): Promise<string> => s.page.evaluate(async (city) => {
  const id = document.querySelector<HTMLElement>(`.arena-room[data-room]`);
  return [...document.querySelectorAll<HTMLElement>('.arena-room')].find((e) => e.textContent!.includes(city!))?.dataset['room'] ?? id?.dataset['room'] ?? '';
}, HOST);
let HOST = '';

/** 방장이 만들고 참가자가 화면으로 들어간다 */
async function pair(host: Seat, guest: Seat): Promise<string> {
  HOST = host.a.city;
  await host.page.click('[data-action="arenaMake"]');
  await host.page.click('[data-action="arenaCreate"]');
  await host.page.waitForSelector('[data-field="rallyVs"]', { timeout: 10_000 });
  await guest.page.waitForSelector(`.arena-room:has-text("${HOST}")`, { timeout: 12_000 });
  const id = await roomId(guest);
  await guest.page.click(`.arena-room:has-text("${HOST}")`);
  await guest.page.click('[data-action="arenaJoin"]');
  await guest.page.waitForSelector('[data-field="rallyVs"]', { timeout: 10_000 });
  return id;
}

try {
  const accts = await Promise.all(Array.from({ length: 6 }, (_, i) => account(['한중', 'Constant', '탁현', '업성', '건업', '성도'][i]!, i, [7, 5, 9, 4, 6, 8][i]!)));
  const [host, guest] = await Promise.all([open(accts[0]!), open(accts[1]!)]) as [Seat, Seat];
  if (PART === 'lobby') {
    console.log('1. 방 목록 · 방 만들기');
    host.board.rows = { rooms: [], count: 50, cap: 50 };
    await host.page.waitForSelector('.arena-count[data-full="1"]', { timeout: 8000 });
    check(await host.page.isDisabled('[data-action="arenaMake"]'), '꽉 차면 [방 만들기]가 막힌다');
    host.board.rows = { count: 12, cap: 50, rooms: ['오늘은 북군이 이긴다', '', '가나다라마바사아자차카타', 'WWWWWWWWWWWW', '', '한 판'].map((title, i) => ({ id: `r${i}`, title, cityName: ['허창성', 'Constantinopolis', '長安の都', 'WWWWWWWWWWWW', 'Хархорум хот', '초현성'][i], south: 1 + i % 5, north: (i * 2) % 5, open: 9 - i })) };
    await host.page.waitForSelector('.arena-room', { timeout: 8000 });
    await langs(host, '1-list');
    host.board.rows = null;
    await host.page.click('[data-action="arenaMake"]');
    await host.page.waitForTimeout(400);
    await langs(host, '1-make');
    await host.page.click('[data-action="arenaMakeBack"]');
    await host.page.waitForTimeout(3300);

    console.log('2. 대기실');
    const id = await pair(host, guest);
    check(await host.page.locator('.rly-seat').count() === 12 && await host.page.locator(`${seatOf('P1', 'King')}[data-me]`).count() === 1, '자리 열둘 · 방장은 남군 대장');
    check(await host.page.isDisabled('[data-action="rallyStart"]'), '모자라면 [시작하기]가 막힌다');
    await guest.page.click(seatOf('P1', 'Pawn'));
    await guest.page.waitForSelector(`${seatOf('P1', 'Pawn')}[data-me]`, { timeout: 5000 });
    await host.page.waitForSelector('.rly-noking', { timeout: 5000 });
    check(await host.page.locator(seatOf('P2', 'King') + '[data-king]').count() === 1, '북군으로 빈 King 자리가 붉게 선다');
    await langs(host, '2-noking');
    await guest.page.click(seatOf('P2', 'King'));
    await guest.page.waitForSelector(`${seatOf('P2', 'King')}[data-me]`, { timeout: 5000 });
    check(true, '빈자리를 누르면 남군 ↔ 북군으로 옮긴다');

    const bots = [];
    for (const a of accts.slice(2)) bots.push(await bot(a, id));
    await host.page.waitForFunction(() => document.querySelectorAll('.rly-seat[data-officer]').length === 6, undefined, { timeout: 8000 });
    await guest.page.click(`${seatOf('P2', 'King')}`);
    await guest.page.waitForSelector('.ofcard-modal');
    await guest.page.waitForTimeout(500);
    // 내 카드는 화면 전체를 쓴다 — 작은 제목 · 열전까지 한 화면에 드는가
    const over: string[] = [];
    for (const lang of LANGS) {
      await guest.page.evaluate(async ([l, url]) => { (await import(/* @vite-ignore */ url!)).setLang(l); }, [lang, guest.i18n()]);
      await guest.page.waitForTimeout(250);
      const r = await guest.page.evaluate(() => {
        const f = document.querySelector('#frame')!.getBoundingClientRect(), c = document.querySelector<HTMLElement>('.ofcard-modal .ofcard')!, b = c.getBoundingClientRect();
        const low = Math.max(...[...c.children].map((e) => e.getBoundingClientRect().bottom));
        return { fits: b.top >= f.top - 1 && b.bottom <= f.bottom + 1 && low <= b.bottom + 1, heads: c.querySelectorAll('.ofcard-head').length, h: Math.round(b.height), f: Math.round(f.height) };
      });
      if (!r.fits || r.heads < 3) over.push(`${lang} ${JSON.stringify(r)}`);
      if (lang === 'ko') console.log(`  내 카드 ${JSON.stringify(r)}`);
      if (lang === 'mn') await guest.page.screenshot({ path: `${SHOTS}/2-mycard-mn.png` });
    }
    check(over.length === 0, `내 카드 — 열 언어가 한 화면에 든다 ${over.join(' | ')}`);
    await guest.page.evaluate(async (url) => { (await import(/* @vite-ignore */ url)).setLang('ko'); }, guest.i18n());
    await guest.page.waitForTimeout(250);
    await guest.page.screenshot({ path: `${SHOTS}/2-mycard.png` });
    await guest.page.click('.ofcard-modal .btn:last-of-type');
    await guest.page.waitForTimeout(600);
    await guest.page.screenshot({ path: `${SHOTS}/2-pick.png` });
    const taken = await host.page.$$eval('.rly-seat[data-officer]', (q) => q.map((e) => (e as HTMLElement).dataset['officer']!));
    const free = accts[1]!.roster.find((o) => !taken.includes(o));
    if (free) {
      for (let i = 0; i < 6 && !await guest.page.locator(`.ofcpick-back [data-officer="${free}"]`).count(); i += 1) { await guest.page.click('.ofcpick-back [data-action="nextPage"]'); await guest.page.waitForTimeout(250); }
      await guest.page.click(`.ofcpick-back [data-officer="${free}"]`);
      await guest.page.waitForSelector(`.ofcard-modal[data-officer="${free}"]`);
      await guest.page.click('.ofcard-modal .btn:last-of-type');
      await host.page.waitForSelector(`${seatOf('P2', 'King')}[data-officer="${free}"]`, { timeout: 8000 });
      check(true, '장수를 바꾸면 모두에게 바로 보인다');
    } else { await guest.page.keyboard.press('Escape'); check(false, '바꿀 장수가 없다'); }

    await guest.page.click(seatOf('P1', 'King'));
    await guest.page.waitForSelector('.rly-card');
    await guest.page.waitForTimeout(700);
    check(await guest.page.locator('.rly-card .ofcard-lore, .rly-card .ofcard-close, .rly-card [data-action="swap"]').count() === 0, '남의 카드에는 열전 · 교체가 없다');
    await langs(guest, '2-other');
    await guest.page.click('[data-action="rallyBackToRoom"]');

    for (const b of bots.slice(1)) b.link.ready();
    await guest.page.click('[data-action="rallyReady"]');
    await host.page.waitForSelector('.rly-left', { timeout: 5000 });
    check(await host.page.locator('.rly-stamp').count() === 4 && await guest.page.locator('.rly-seat[data-empty]:not(:disabled)').count() === 0, '준비하면 인장이 찍히고 자리를 못 바꾼다');
    await host.page.waitForTimeout(700);
    await langs(host, '2-wait');
    await host.page.waitForSelector('[data-action="rallyKick"]', { timeout: 40_000 });
    check(await guest.page.locator('[data-action="rallyKick"]').count() === 0, '[내보내기]는 방장에게만 뜬다');
    await langs(host, '2-kick');
    await host.page.click('[data-action="rallyKick"]');
    await host.page.waitForFunction(() => document.querySelectorAll('.rly-seat[data-officer]').length === 5, undefined, { timeout: 5000 });
    check((bots[0]!.gone as { code?: string } | undefined)?.code === 'rally.sentOut', '30초 뒤에 내보낸다');
    for (const b of bots) b.link.leave();
    await guest.page.click('.place-home');
    await host.page.click('.place-home');
  } else {
    console.log('3. 싸움');
    const id = await pair(host, guest);
    const bots: Bot[] = [];
    for (const a of accts.slice(2)) bots.push(await bot(a, id));
    for (const b of bots) { if (!b.view!.seats.find((x) => x.me)!.hero) b.link.pick(b.a.roster.find((o) => !b.view!.seats.some((y) => y.hero?.officer === o))!); b.link.ready(); }
    await guest.page.click('[data-action="rallyReady"]');
    await host.page.click('[data-action="rallyStart"]:not([disabled])', { timeout: 8000 });
    await host.page.waitForSelector('.waves-cut[data-rally-cut]', { timeout: 15_000 });
    await host.page.waitForTimeout(500);
    await host.page.screenshot({ path: `${SHOTS}/3-cut.png` });
    for (const b of bots) {
      const f = b.link.fight!;
      let s: BattleState = f.initial;
      let begun = false;
      f.open((m) => {
        s = applyWire(s, m);
        if (s.phase === 'scout' && !begun) { begun = true; f.begin(); }
        const u = s.phase === 'control' ? s.units[s.activeUnit!] : undefined;
        if (!u) return;
        if (u.id === s.solo) { const i = PART === 'result' && f.humanSide === 'P2' ? { t: 'endTurn' as const } : nextIntent(s); if (PART === 'result') setTimeout(() => f.send(i), 1500); else f.send(i); return; }
        const at = s.time;
        if (u.side !== f.humanSide) setTimeout(() => { if (s.time === at && s.phase === 'control') f.send({ t: 'forceSkipTurn' }); }, (m.deadlineInMs ?? 0) + 200);
      });
    }
    type Pb = { phase: string; state: BattleState };
    const phase = (s: Seat): Promise<string | null> => s.page.evaluate(() => (window as unknown as { __battle?: { scene?: { debugPlayback?: Pb } } }).__battle?.scene?.debugPlayback?.phase ?? null).catch(() => null);
    const until = async (what: string, f: () => Promise<boolean>, ms = 60_000): Promise<void> => {
      for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) if (await f()) return;
      throw new Error(`기다려도 안 온다 — ${what}`);
    };
    await Promise.all([host, guest].map(async (s) => {
      await s.page.waitForSelector('#frame:not([data-booting])', { timeout: 30_000 });
      await s.page.waitForSelector('.waves-cut', { state: 'detached', timeout: 10_000 });
    }));
    await host.page.waitForTimeout(800);
    await host.page.screenshot({ path: `${SHOTS}/3-scout.png` });
    check(await host.page.locator('.rly-seat').count() === 0 && await host.page.isEnabled('#bexit'), '언제든 나갈 수 있다');
    // 정찰의 [전투 시작]
    for (const s of [host, guest]) await s.page.evaluate(() => (window as unknown as { __battle: { scene: { debugPlayback: { beginBattle(): void } } } }).__battle.scene.debugPlayback.beginBattle());
    if (PART === 'battle') {
    await until('손을 놓은 방장의 차례', async () => await phase(host) === 'awaitingInput');
    const t0 = Date.now();
    await until('명령 돌림판', async () => host.page.evaluate(() => { const e = document.getElementById('wheel'); return !!e && !e.hidden && e.getBoundingClientRect().height > 0; }), 15_000);
    check(true, `내 차례에 명령이 뜬다 (${Date.now() - t0}ms)`);
    await host.page.waitForTimeout(700);
    await Promise.all([host.page.screenshot({ path: `${SHOTS}/3-mine.png` }), guest.page.screenshot({ path: `${SHOTS}/3-theirs.png` })]);

    }
    if (PART === 'result') {
      // 두 화면을 끝까지 둔다 — 남군(방장)은 싸우고 북군(참가자)은 차례만 넘긴다. 내 명령이 열린 순간 몇 초가 남았는지도 잰다
      const left: number[] = [];
      const drive = async (s: Seat, fight: boolean): Promise<void> => {
        let seen = '';
        for (const end = Date.now() + 300_000; Date.now() < end; await sleep(120)) {
          if (await s.page.locator('[data-screen="rallyResult"]').count()) return;
          const now = await s.page.evaluate(() => {
            const p = (window as unknown as { __battle?: { scene?: { debugPlayback?: Pb & { busy: boolean } } } }).__battle?.scene?.debugPlayback;
            return p && p.phase === 'awaitingInput' && !p.busy ? { s: { ...p.state, log: [] }, clock: document.querySelector('.ib-clock, #infobar')?.textContent ?? '' } : null;
          }).catch(() => null);
          if (!now) continue;
          const key = `${now.s.time}`;
          if (key !== seen) { seen = key; const m = /(\d+)초/.exec(now.clock); if (m && fight) left.push(Number(m[1])); }
          const intent = fight ? nextIntent(now.s as BattleState) : { t: 'endTurn' as const };
          await s.page.evaluate((i) => (window as unknown as { __battle: { scene: { debugPlayback: { submit(x: unknown): void } } } }).__battle.scene.debugPlayback.submit(i), intent).catch(() => undefined);
        }
        throw new Error('판이 안 끝난다');
      };
      await Promise.all([drive(host, true), drive(guest, false)]);
      await sleep(4000);
      for (const s of [host, guest]) {
        const how = await s.page.getAttribute('[data-screen="rallyResult"]', 'data-how');
        await s.page.screenshot({ path: `${SHOTS}/6-${how}.png` });
        console.log(`  결과 ${how}`);
      }
      check(left.length > 0 && Math.min(...left) >= 8, `내 명령이 열릴 때 남은 초 — ${left.join(' ')}`);
      for (const b of bots) b.link.leave();
    } else {
    console.log('4. 다시 붙기');
    await guest.page.reload({ waitUntil: 'networkidle' });
    await guest.page.waitForSelector('.scr-title, #frame.battle, .scr-main', { timeout: 20_000 });
    if (await guest.page.locator('.scr-title').count()) await guest.page.click('[data-action="loginOpen"]').catch(() => undefined);
    await guest.page.waitForSelector('#frame.battle', { timeout: 30_000 });
    await guest.page.waitForSelector('#frame:not([data-booting])', { timeout: 30_000 });
    check(true, '새로 고치면 싸우던 자리로 돌아온다');

    console.log('5. 경고 · 나가기 · 퇴장');
    await host.page.waitForSelector('.rly-toasts p[data-warn="1"]', { timeout: 60_000 });
    await host.page.screenshot({ path: `${SHOTS}/5-warn.png` });
    check(true, '차례를 빼앗기면 붉은 경고가 뜬다');
    await guest.page.click('#bexit');
    await guest.page.waitForSelector('[data-modal="surrender"]');
    await guest.page.waitForTimeout(400);
    await guest.page.screenshot({ path: `${SHOTS}/5-leave.png` });
    await guest.page.click('[data-modal="surrender"] [data-action="surrender"]');
    await guest.page.waitForSelector('.scr-fplace-rally .arena-rooms', { timeout: 15_000 });
    check(true, '나가면 방 목록으로 간다');
    await host.page.waitForSelector('.rly-toasts p[data-warn="0"]', { timeout: 10_000 });
    await host.page.screenshot({ path: `${SHOTS}/5-ai.png` });
    check(true, 'AI가 이어받은 것이 뜬다');
    await host.page.waitForSelector('[data-screen="rallyResult"]', { timeout: 100_000 });
    await host.page.waitForTimeout(3500);
    await host.page.screenshot({ path: `${SHOTS}/5-kicked.png` });
    check(await host.page.getAttribute('[data-screen="rallyResult"]', 'data-how') === 'kicked', '두 번 빼앗기면 퇴장이다');
    await host.page.click('[data-action="rallyBack"]');
    await host.page.waitForSelector('.scr-fplace-rally .arena-rooms', { timeout: 10_000 });
    check(true, '[영웅결집으로]는 방 목록으로 간다');
    for (const b of bots) b.link.leave();
    }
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
