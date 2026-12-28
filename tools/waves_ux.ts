/**
 * 배수진 눈 확인 (2026-12-28, `screens/WavesScreen.tsx` · `WavesBattleScreen.tsx`)
 *
 *   BAND=day|dusk|night SHOTS=<dir> node --experimental-strip-types --env-file=.env tools/waves_ux.ts
 *
 * 5173 · 게임 API(8787) 필요. 시험 계정을 만들고 끝나면 지운다. 약 2분.
 * 1. 메인 — 빈 순위표 · 덜 찬 부대 · 열두 줄을 심은 순위표(쪽 넘김 · 내 줄)를 열 언어로  2. 출진 — 군량, 첫 Wave
 * 3. 첫 Wave의 막바지부터 이어 두어 둘째 Wave로 넘어가고, 새로 고치면 둘째 Wave로 돌아온다  4. 물러나면 넘긴 만큼 정산 — 전공 · 순위 표 · 메인의 내 줄
 * `PART=main`이면 1만, `PART=battle`이면 2 ~ 4만 한다 — 둘은 계정이 따로라 동시에 돌려도 된다.
 */
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { getProfile, saveProfileTrusted } from '../packages/server-api/src/profileStore.ts';
import { pool } from '../packages/server-api/src/db.ts';
import { GUIDE_IDS, MERIT_PER_WAVE, attackSquadOf, createProfile, markGuideSeen, meritOf, setCampTeam, startWavesRun, waveMonth } from '../packages/meta/src/index.ts';
import type { PlayerProfile } from '../packages/meta/src/index.ts';
import { withGarrisons } from '../packages/meta/test/fixtures.ts';
import { grown, playWaves } from '../packages/meta/test/wavesPlay.ts';
import { MIN_SPEC } from './minSpec.ts';
import { shotDir } from './shotDir.ts';

const BASE = process.env['BASE'] ?? 'http://localhost:5173';
const SUPABASE_URL = process.env['SUPABASE_URL']!;
const KEY = process.env['SUPABASE_SECRET_KEY']!;
const SHOTS = process.env['SHOTS'] ?? shotDir('waves_ux');
const HOUR = { day: 12, dusk: 18, night: 22 }[process.env['BAND'] ?? 'day'] ?? 12;
const LANGS = ['en', 'ja', 'zh_Hans', 'zh_Hant', 'es_419', 'it', 'pt_BR', 'pt_PT', 'mn', 'ko'];
const admin = { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' };
const errors: string[] = [];
let failed = false;
const check = (good: boolean, m: string): void => { if (good) console.log(`  ✓ ${m}`); else { failed = true; console.error(`  ✗ ${m}`); } };

const email = `waves-ux-${randomUUID()}@samchess.test`;
const password = randomUUID();
const uid = (await (await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
  method: 'POST', headers: admin, body: JSON.stringify({ email, password, email_confirm: true }),
})).json() as { id: string }).id;
const browser = await chromium.launch();

try {
  let seed: PlayerProfile = withGarrisons({ ...createProfile(`배수진-${randomUUID().slice(0, 4)}`, 77), cityLevel: 3, grain: 20 }, { attack: 5 });
  seed = { ...seed, tutorial: { done: ['basic-1', 'basic-2', 'basic-3', 'basic-duel', 'basic-debate'] } };
  const picks = attackSquadOf(seed)!.picks;
  const ready5 = setCampTeam(grown(seed, picks.map((p) => p.officer), 9), picks);
  seed = setCampTeam(ready5, picks.slice(0, 2));
  for (const id of GUIDE_IDS) seed = markGuideSeen(seed, id);
  await saveProfileTrusted(uid, seed);
  const now = async (): Promise<PlayerProfile> => (await getProfile(uid))!;

  const page = await browser.newPage({ viewport: { width: MIN_SPEC.width, height: MIN_SPEC.height }, deviceScaleFactor: 2 });
  let i18nUrl = '';
  /** 심은 순위표 — 진짜 표에 가짜 도시를 넣지 않고 응답만 바꾼다. `null`이면 서버 것 그대로 */
  let board: unknown = null;
  await page.route('**/waves/ranking', async (r) => (board ? r.fulfill({ json: board }) : r.continue()));
  page.on('request', (r) => { if (r.url().includes('/src/i18n/index.ts')) i18nUrl = r.url(); });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(m.text()); });
  page.on('response', (r) => { if (r.status() >= 400 && /waves|battle|jungwon/.test(r.url())) errors.push(`${r.status()} ${new URL(r.url()).pathname}`); });
  const d = new Date(); d.setHours(HOUR, 0, 0, 0);
  await page.clock.setFixedTime(d);

  const click = (sel: string): Promise<void> => page.click(sel, { timeout: 8000 });
  const count = (sel: string): Promise<number> => page.locator(sel).count();
  const enterPlace = async (): Promise<void> => {
    await page.click('.city-hot[data-place="laststand"]', { force: true });
    await page.waitForSelector('.scr-fplace-laststand', { timeout: 8000 });
    await page.waitForSelector('.intro-enter', { state: 'detached', timeout: 5000 });
    await page.waitForSelector('.waves-panel:not([data-state="loading"])', { timeout: 8000 });
  };
  const toWaves = async (): Promise<void> => {
    await page.waitForSelector('#frame:not([data-sky]) .scr-main .city-hots', { timeout: 60_000 });
    await page.waitForTimeout(1200);
    await page.click('.field-door', { force: true });
    await page.waitForSelector('.city-pan', { timeout: 5000 });
    await page.waitForTimeout(500);
    await page.mouse.click(MIN_SPEC.width / 2, MIN_SPEC.height * 0.55);
    await page.waitForSelector('.city-hots[data-view="field"]', { timeout: 8000 });
    await page.waitForTimeout(400);
    await enterPlace();
  };
  /** 지금 화면을 열 언어로 — 판 · 단추 · 글이 화면을 넘거나 서로 겹치면 적는다 */
  const langs = async (name: string): Promise<void> => {
    const bad: string[] = [];
    for (const lang of LANGS) {
      await page.evaluate(async ([l, url]) => { (await import(/* @vite-ignore */ url!)).setLang(l); }, [lang, i18nUrl]);
      await page.waitForTimeout(250);
      const r = await page.evaluate(() => {
        const f = document.querySelector('#frame')!.getBoundingClientRect();
        const q = [...document.querySelectorAll<HTMLElement>('.scr-fplace .place-nm, .scr-fplace .place-panel, .scr-fplace .place-body .lbl, .waves-head > span, .waves-row > *, .waves-none')];
        const out = q.filter((e) => { const b = e.getBoundingClientRect(); return b.left < f.left - 1 || b.right > f.right + 1 || b.bottom > f.bottom + 1 || !e.matches('.place-panel') && e.scrollWidth > e.clientWidth + 2; }).map((e) => `${e.className}「${e.textContent!.slice(0, 20)}」`);
        const ps = [...document.querySelectorAll('.scr-fplace .place-panel')].map((e) => e.getBoundingClientRect());
        ps.forEach((p, i) => { if (i > 0 && p.top < ps[i - 1]!.bottom - 1) out.push(`판 ${i} 겹침`); });
        if ([...document.querySelectorAll<HTMLImageElement>('.scr-fplace img')].some((e) => e.complete && !e.naturalWidth)) out.push('없는 그림');
        return out;
      });
      if (r.length) bad.push(`${lang}: ${r.join(', ')}`);
      if (lang === 'mn' || lang === 'ko') await page.screenshot({ path: `${SHOTS}/${name}-${lang}.png` });
    }
    check(bad.length === 0, `${name} — 열 언어가 화면 안에 든다 ${bad.join(' | ')}`);
  };
  /** 말풍선은 누르면 닫힌다 */
  const hush = async (): Promise<void> => {
    for (let i = 0; i < 4 && await count('.stw'); i += 1) { await page.click('.stw-bubble', { timeout: 1500, force: true }).catch(() => undefined); await page.waitForTimeout(500); }
  };
  const back = async (): Promise<void> => {
    await click('.place-home');
    await page.waitForSelector('.city-hots[data-view="field"]', { timeout: 8000 });
    await page.waitForTimeout(900);
  };
  const reload = async (): Promise<void> => {
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.scr-title, .scr-main, #frame.battle', { timeout: 20_000 });
    if (await count('.scr-title')) await click('[data-action="loginOpen"]').catch(() => undefined);
  };

  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.click('[data-action="loginOpen"]');
  await page.fill('[data-field="email"]', email);
  await page.fill('[data-field="password"]', password);
  await click('[data-action="enter"]');

  const month = waveMonth(Date.now());
  if (process.env['PART'] !== 'battle') {
  console.log('1. 메인');
  board = { month, rows: [], mine: null };
  await toWaves();
  check(await count('.waves-none') === 1 && await count('.waves-row') === 0, '기록이 없으면 그렇게 말한다');
  check(await page.isDisabled('[data-action="wavesGo"]'), '둘뿐인 부대로는 [출진하기]가 막힌다');
  check(await page.waitForSelector('.stw[data-say="wavesWhy"]', { timeout: 6000 }).then(() => true, () => false), '무관이 군막으로 안내한다');
  await page.waitForTimeout(800);
  await langs('1-empty');
  await hush();
  const names = ['허창성', '시상성', 'Constantinopolis', '長安の都', '초현성', '업성', 'Хархорум хот', '강릉성', '양양성', '수춘성', '건업성', '한중성'];
  const rows = names.map((cityName, i) => ({ rank: i + 1, cityName, waves: 31 - i * 2, time: 8850 - i * 415 }));
  board = { month, rows, mine: { ...rows[0]!, rank: 137, cityName: '내성', waves: 4, time: 1290 } };
  await back(); await enterPlace(); await page.waitForTimeout(700);
  check(await count('.waves-row') === 6 && await page.getAttribute('.waves-row:last-child', 'data-mine') === '1', '이 쪽에 없는 내 줄은 맨 아래에 붙는다');
  await langs('1-board');
  await hush();
  const h = (): Promise<number> => page.evaluate(() => Math.round(document.querySelector('.waves-panel')!.getBoundingClientRect().height));
  const hs = [await h()];
  await click('.waves-panel [data-action="nextPage"]'); hs.push(await h());
  await click('.waves-panel [data-action="nextPage"]'); hs.push(await h());
  check(new Set(hs).size === 1, `쪽을 넘겨도 판 높이가 같다 ${hs.join(' · ')}`);
  await page.screenshot({ path: `${SHOTS}/1-last.png` });
  board = { month, rows, mine: rows[1]! };
  await back(); await enterPlace(); await page.waitForTimeout(700);
  check(await count('.waves-row') === 5 && await page.getAttribute('.waves-row[data-mine]', 'data-rank') === '2', '이 쪽에 있으면 그 자리에서 강조된다');
  await page.screenshot({ path: `${SHOTS}/1-mine.png` });
  }

  if (process.env['PART'] !== 'main') {
    board = null;
    type Pb = { phase: string; submit: (i: unknown) => boolean; state: { phase: string; wave?: { n: number; before: number }; units: Record<string, { side: string; alive: boolean }>; activeUnit: string | null } };
    const pb = <T,>(f: (p: Pb) => T): Promise<T> => page.evaluate(`(${String(f)})(window.__battle.scene.debugPlayback)`) as Promise<T>;
    const ready = async (n: number): Promise<void> => {
      await page.waitForFunction((k) => (window as unknown as { __battle?: { scene?: { debugPlayback?: Pb } } }).__battle?.scene?.debugPlayback?.state.wave?.n === k, n, { timeout: 40_000 });
      await page.waitForSelector('#frame:not([data-booting])', { timeout: 20_000 });
      await page.waitForSelector('.waves-cut', { state: 'detached', timeout: 8000 });
    };
    const myTurn = (): Promise<unknown> => page.waitForFunction(() => (window as unknown as { __battle: { scene: { debugPlayback: Pb } } }).__battle?.scene?.debugPlayback?.phase === 'awaitingInput', undefined, { timeout: 60_000 });

    console.log('2. 출진');
    let p = await now();
    p = { ...p, jungwonParty: ready5.jungwonParty! };
    await saveProfileTrusted(uid, p);
    if (await count('.city-hots, .scr-fplace')) await reload();
    await toWaves();
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${SHOTS}/2-main.png` });
    await click('[data-action="wavesGo"]');
    await page.waitForSelector('.waves-cut[data-wave="1"]', { timeout: 20_000 });
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${SHOTS}/2-cut.png` });
    await ready(1);
    check((await now()).grain === 15, '군량 다섯이 나갔다');
    await myTurn();
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${SHOTS}/2-turn.png` });
    check(await page.getAttribute('.ib-wave', 'data-wave') === '1' && await page.isHidden('.ib-timer:not(.ib-wave)'), '정보 줄에 Wave가 선다');

    console.log('3. 둘째 Wave로');
    const fresh = startWavesRun({ ...(await now()), aiBattle: undefined } as unknown as PlayerProfile, 1, Date.now());
    if (!fresh.ok) throw new Error(fresh.reason);
    const run = playWaves(fresh.ai, 3);
    if (!run.cuts[2]) throw new Error('첫 Wave를 못 넘기는 시드다');
    const from = run.cuts[2] - 1;
    await saveProfileTrusted(uid, { ...fresh.profile, aiBattle: { ...fresh.ai, intents: run.log.slice(0, from) } });
    await reload();
    await ready(1);
    /** 적어 둔 수를 그대로 낸다 — 재생기가 받아들일 때까지 */
    const send = async (i: number): Promise<void> => {
      for (let k = 0; k < 300; k += 1) {
        const ok = await page.evaluate(`(() => { const p = window.__battle?.scene?.debugPlayback; return p?.phase === 'awaitingInput' && p.submit(${JSON.stringify(run.log[i])}); })()`).catch(() => false);
        if (ok) return;
        await page.waitForTimeout(150);
      }
      throw new Error(`${i}번째 수를 못 냈다`);
    };
    await send(from);
    await page.waitForSelector('.waves-cut[data-wave="2"]', { timeout: 40_000 });
    await ready(2);
    check(true, '적을 다 쓰러뜨리면 둘째 Wave가 선다');
    check(await page.locator('#frame canvas').count() === 1, '앞 판의 화면이 안 남는다');
    await myTurn();
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${SHOTS}/3-wave2.png` });
    const before = await pb((x) => x.state.wave!.before);
    const day = Number(await page.getAttribute('.ib-day', 'data-day'));
    check(day >= Math.floor(before / 10) / 10, `날짜가 이어진다 (앞 Wave ${(before / 100).toFixed(1)}일 · 지금 ${day}일)`);
    await send(from + 1);
    for (let i = 0; i < 20 && ((await now()).aiBattle?.intents?.length ?? 0) < from + 2; i += 1) await page.waitForTimeout(250);
    check((await now()).aiBattle?.intents?.length === from + 2, 'Wave를 넘은 뒤의 수도 서버에 이어 붙는다');
    await reload();
    await ready(2);
    check(true, '새로 고치면 둘째 Wave로 돌아온다');

    console.log('4. 물러나기');
    await myTurn();
    await page.waitForTimeout(800);
    await click('#bexit');
    await page.waitForSelector('[data-modal="surrender"]');
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${SHOTS}/4-ask.png` });
    await click('[data-modal="surrender"] [data-action="surrender"]');
    await page.waitForSelector('[data-screen="wavesResult"][data-waves="1"]', { timeout: 30_000 });
    await page.waitForSelector(`[data-field="gain-merit"][data-n="${MERIT_PER_WAVE}"]`, { timeout: 12_000 });
    await page.waitForTimeout(1200);
    await page.screenshot({ path: `${SHOTS}/4-result.png` });
    const end = await now();
    const row = (await pool.query<{ waves: number; time: number }>('select waves, time from waves_scores where uid = $1 and month = $2', [uid, month])).rows[0];
    check(meritOf(end) === MERIT_PER_WAVE && !end.aiBattle, `넘긴 하나만큼 전공 ${meritOf(end)}`);
    check(row?.waves === 1 && row.time === end.jungwon!.waves!.now.time, '순위 표에 한 줄');
    await click('[data-action="wavesBack"]');
    await page.waitForSelector('.waves-row[data-mine]', { timeout: 10_000 });
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${SHOTS}/4-main.png` });
    check(true, '돌아오면 순위표에 내 줄이 있다');
  }
  check(errors.length === 0, `콘솔 오류 없음 ${errors.slice(0, 4).join(' | ')}`);
} catch (e) {
  failed = true;
  console.error(e);
  if (errors.length) console.error(errors.slice(0, 6));
  await browser.contexts()[0]?.pages()[0]?.screenshot({ path: `${SHOTS}/fail.png` }).catch(() => undefined);
} finally {
  await browser.close();
  await pool.query('delete from profiles where uid = $1', [uid]);
  await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${uid}`, { method: 'DELETE', headers: admin });
  await pool.end();
  console.log(`사진 → ${SHOTS}`);
}
process.exit(failed ? 1 : 0);
