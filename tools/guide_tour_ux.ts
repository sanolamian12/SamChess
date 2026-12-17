/**
 * 처음 온 사람의 길 — **초록 표지만 따라** 시나리오 1 ~ 3을 끝까지 걷는다 (2026-12-16, 안내 총점검)
 *
 *   SHOTS=<dir> BASE=http://localhost:5173 UI_LANG=ko node --experimental-strip-types --env-file=.env tools/guide_tour_ux.ts
 *
 * ① 둘러보기 메인 → 궁궐 → 장터 → 대자보 → 병영 → 튜토리얼 목록  ② 목록의 정리 네 번 · 출진 준비(판은 마친 것으로 심는다)
 * ③ 공격대 → 배치 → 수성군 → 배치 → 방침 → 출진 → 상대 → 전투(항복) → 결과 → 첫 승리 선물(승리를 심는다) → 궁궐
 *
 * 새 시험 계정을 만들고 끝나면 지운다. 필요한 것: Vite · 게임 API(**지금 코드로 띄운 것** — 안내 id를 모르는 서버는 「들었다」를 버린다).
 * 보는 것 — 마디마다: 세 줄 안 · 가리킨 자리가 빛난다 · 말풍선이 그 자리를 안 덮는다(일부러 덮는 `home` 마디는 빼고).
 * 걸음마다: 말이 끝나면 다음에 누를 곳이 초록으로 **하나** 서 있다. 둘러보는 동안 다른 건물은 안 눌린다. 없으면 멈춘 자리를 남기고 실패한다.
 */
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { OFFICERS } from '@samchess/data';
import { BASICS_TAB, canUpgradeCity, completeTutorial } from '@samchess/meta';
import type { PlayerProfile } from '@samchess/meta';
import { pool } from '../packages/server-api/src/db.ts';
import { getProfile, saveProfileTrusted } from '../packages/server-api/src/profileStore.ts';
import { MIN_SPEC, MIN_SPEC_PORTRAIT } from './minSpec.ts';
import { reenter } from './reenter.ts';

const BASE = process.env['BASE'] ?? 'http://localhost:5173';
const URL_ = process.env['SUPABASE_URL']!;
const KEY = process.env['SUPABASE_SECRET_KEY']!;
const LANG = process.env['UI_LANG'] ?? 'ko';
const SHOTS = join(process.env['SHOTS'] ?? tmpdir(), `guide-tour-${LANG}`);
mkdirSync(SHOTS, { recursive: true });
const HEAD = { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' };
function fail(m: string): never { throw new Error(m); }

const email = `guide-tour-${randomUUID()}@samchess.test`;
const password = randomUUID();
const uid = (await (await fetch(`${URL_}/auth/v1/admin/users`, { method: 'POST', headers: HEAD, body: JSON.stringify({ email, password, email_confirm: true }) })).json() as { id: string }).id;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: MIN_SPEC_PORTRAIT, deviceScaleFactor: MIN_SPEC.dpr / 1.5 });
const problems: string[] = [];
const heard: string[] = [];
page.on('pageerror', (e) => problems.push(`오류: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) problems.push(`콘솔: ${m.text()}`); });
let n = 0;
const shot = async (name: string): Promise<void> => { await page.screenshot({ path: join(SHOTS, `${String(++n).padStart(3, '0')}-${name}.jpg`), type: 'jpeg', quality: 70 }); };

/** 서 있는 안내를 끝까지 듣는다 — 마디마다 검사 */
async function drain(wait = 2_200): Promise<void> {
  for (;;) {
    const stw = await page.waitForSelector('.stw[data-guide][data-phase="in"]', { timeout: wait }).catch(() => null);
    if (!stw) return;
    const id = (await stw.getAttribute('data-guide'))!;
    const total = Number(await stw.getAttribute('data-guide-lines'));
    heard.push(id);
    for (let i = 0; i < total; i++) {
      await page.waitForSelector(`.stw[data-guide="${id}"][data-guide-line="${i}"]`, { timeout: 5_000 });
      await page.waitForTimeout(i === 0 ? 900 : 480);
      const r = await page.evaluate(() => {
        const tx = document.querySelector<HTMLElement>('.stw[data-guide] .stw-text')!;
        const b = document.querySelector('.stw[data-guide] .stw-bubble')!.getBoundingClientRect();
        const f = document.getElementById('frame')!.getBoundingClientRect();
        const spot = document.getElementById('frame')!.dataset.guideSpot ?? null;
        const lit = [...document.querySelectorAll('[data-guide-glow]')].filter((e) => e.getBoundingClientRect().width > 0);
        const g = lit[0]?.getBoundingClientRect();
        // 위에 다른 것이 덮고 있으면 사람 눈에 안 보인다
        const hidden = g && spot !== 'nearFoe' ? (() => { const at = document.elementFromPoint(g.x + g.width / 2, g.y + g.height / 2); return !!at && !at.closest('[data-guide-glow], .stw, .city-hots, svg') && !lit[0]!.contains(at) && !at.contains(lit[0]!); })() : false;
        return {
          text: tx.textContent ?? '', spot, lit: lit.length, hidden,
          lines: Math.round(tx.getBoundingClientRect().height / parseFloat(getComputedStyle(tx).lineHeight)),
          covered: !!g && Math.min(b.bottom, g.bottom) - Math.max(b.top, g.top) > 6 && Math.min(b.right, g.right) - Math.max(b.left, g.left) > g.width * .4,
          out: b.top < f.top || b.bottom > f.bottom || tx.scrollWidth > tx.clientWidth + 1,
        };
      });
      await shot(`${id}.${i + 1}`);
      const at = `${id} ${i + 1}/${total}`;
      if (r.lines > 3) problems.push(`${at}: ${r.lines}줄`);
      if (r.spot && r.lit === 0) problems.push(`${at}: ${r.spot}가 화면에 없다`);
      if (r.hidden) problems.push(`${at}: ${r.spot}가 다른 것에 가려 있다`);
      if (r.covered && !['garrison.ask', 'market.toGoods', 'market.toItems'].includes(id)) problems.push(`${at}: 말풍선이 ${r.spot}를 덮는다`);
      if (r.out) problems.push(`${at}: 말풍선이 넘친다`);
      console.log(`   「${at}」 ${r.text.replace(/\n/g, ' / ')}${r.spot ? ` → ${r.spot}` : ''}`);
      await page.click('.stw[data-guide] [data-action="guideNext"]', { force: true });
    }
    await page.waitForSelector(`.stw[data-guide="${id}"]`, { state: 'detached', timeout: 5_000 });
  }
}

/** 지금 초록으로 부르는 곳을 누른다 — 누른 것의 이름을 돌려준다 */
async function follow(): Promise<string> {
  // 서버에서 받는 화면(대자보 · 랭킹)은 늦게 선다 — 표지나 말이 설 때까지
  await page.waitForSelector('[data-guide-cue], [data-guide-target], .stw[data-guide][data-phase="in"]', { timeout: 10_000 }).catch(() => undefined);
  if (await page.$('.stw[data-guide][data-phase="in"]')) { await drain(); return '(말)'; }
  const pick = await page.evaluate(() => {
    document.querySelectorAll('[data-tour-click]').forEach((e) => e.removeAttribute('data-tour-click'));
    const target = document.querySelector<SVGElement>('[data-guide-target]');
    if (document.querySelector('.scr-main') && target) {
      const name = document.querySelector('[data-tour-only]')?.getAttribute('data-tour-only') ?? 'palace';
      document.querySelector(`.city-hot[data-place="${name}"]`)!.setAttribute('data-tour-click', '');
      return { name: `건물 ${name}`, n: 1 };
    }
    const top = [...document.querySelectorAll<HTMLElement>('[data-guide-cue]')].filter((e) => {
      const r = e.getBoundingClientRect();
      if (r.width === 0 || (e as HTMLButtonElement).disabled) return false;
      const at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return !!at && (e.contains(at) || at.contains(e));
    });
    top[0]?.setAttribute('data-tour-click', '');
    return top[0] ? { name: top[0].dataset['action'] ?? top[0].className, n: top.length } : null;
  });
  if (!pick) { await shot('stuck'); fail(`다음에 누를 초록 표지가 없다 (마지막 안내 ${heard.at(-1)})`); }
  if (pick.n > 1) problems.push(`초록 표지가 ${pick.n}개다 — ${pick.name}`);
  console.log(`▷ ${pick.name}`);
  await page.click('[data-tour-click]', { force: true });
  await page.waitForTimeout(900);
  return pick.name;
}
const click = async (sel: string): Promise<void> => { await page.locator(sel).first().click({ timeout: 10_000 }); await page.waitForTimeout(800); };
/** 조건이 될 때까지 「말 듣고 → 초록을 누른다」 */
const walkUntil = async (done: () => Promise<boolean>, max = 60): Promise<void> => {
  for (let i = 0; i < max; i++) { await drain(); if (await done()) return; await follow(); }
  fail('걸음이 끝나지 않는다');
};
const has = (sel: string) => async (): Promise<boolean> => (await page.$(sel)) !== null;
const heardIt = (id: string) => async (): Promise<boolean> => heard.includes(id);
const patch = async (f: (p: PlayerProfile) => PlayerProfile): Promise<void> => {
  await page.waitForTimeout(1_500);
  await saveProfileTrusted(uid, f((await getProfile(uid))!));
  await page.goto(`${BASE}/?guide=1`, { waitUntil: 'networkidle' });
  await reenter(page);
};
const place = async (id: string): Promise<void> => { await page.click(`.city-hot[data-place="${id}"]`, { force: true }); await page.waitForSelector('.scr-main', { state: 'detached' }); };

let code = 0;
try {
  await page.goto(`${BASE}/?guide=1`, { waitUntil: 'networkidle' });
  await page.evaluate((l) => { localStorage.clear(); localStorage.setItem('samchess.lang', l); }, LANG);
  await page.reload({ waitUntil: 'networkidle' });
  await page.click('[data-action="loginOpen"]');
  await page.fill('[data-field="email"]', email);
  await page.fill('[data-field="password"]', password);
  await page.click('[data-action="enter"]');
  await page.waitForSelector('.scr-new .newgame-form input', { timeout: 30_000 });
  for (let i = 0; i < 6 && !(await page.$('.scr-new .newgame-form .btn.primary:not([disabled])')); i++) {
    await page.fill('.scr-new .newgame-form input', `길성${Math.floor(Math.random() * 90_000 + 10_000)}`);
    await page.waitForTimeout(500);
  }
  await page.click('.scr-new .newgame-form .btn.primary');
  await page.click('[data-action="openingEnter"]', { timeout: 60_000 });
  await page.waitForSelector('#frame:not([data-sky]):not([data-arrive]) .scr-main', { timeout: 30_000 });

  console.log('▶ ① 둘러보기');
  const locked = await page.$$eval('.city-hot[aria-disabled="true"]', (e) => e.map((x) => (x as SVGElement).dataset['place']));
  if (locked.sort().join() !== 'barracks,market,ranking') fail(`잠긴 건물이 ${locked.join()}다`);
  await walkUntil(heardIt('tutorial.list'));

  console.log('▶ ② 튜토리얼 목록의 정리');
  for (let i = 0; i < BASICS_TAB.length; i++) {
    await patch((p) => completeTutorial(p, BASICS_TAB[i]!, 11 + i).profile);
    if (await page.$('[data-tour-only]')) fail('기본 판을 마쳤는데 건물이 잠겨 있다');
    await place('barracks');
    await page.waitForTimeout(600);
    await click('[data-action="tutorial"]');
    await drain(4_000);
    const want = i < BASICS_TAB.length - 1 ? `tutorial.recap${i + 1}` : 'tutorial.allDone';
    if (heard.at(-1) !== want) fail(`${want}가 아니라 ${heard.at(-1)}`);
  }
  console.log('▶ ③ 출진 준비 → 부대 → 방침');
  await walkUntil(has('[data-modal="officerPick"]'));
  /** 고르기 판 — 초록 줄을 누르면 상세가 열리고, 그 안의 [선택하기]는 사람이 누른다 */
  const used: string[] = [];
  const pickOne = async (): Promise<void> => {
    await drain();
    // 아직 아무 데도 안 세운 맨 위 장수 — 이미 선 장수를 고르면 「변경할까요?」가 뜬다(이 도구가 보는 길이 아니다)
    const ids = await page.$$eval('[data-modal="officerPick"] .ofc-rows > .ofc-row[data-officer]', (e) => e.map((x) => (x as HTMLElement).dataset['officer']!));
    const free = ids.find((id) => !used.includes(id)) ?? fail('세울 장수가 없다');
    used.push(free);
    await click(`[data-modal="officerPick"] .ofc-row[data-officer="${free}"]`);
    await shot('pick-card');
    if (await page.$('[data-modal="officerPick"]')) await page.locator('.ofcard [data-action="cardPick"], .ofcard [data-action="cardAct"], .ofcard .btn.primary').last().click();
    await page.waitForTimeout(700);
    if (await page.$('[data-modal="itemAsk"]')) await click('[data-modal="itemAsk"] .btn.primary');
  };
  const fill = async (): Promise<void> => {
    for (let i = 0; i < 8 && (await page.$('[data-modal="officerPick"]')); i++) {
      await pickOne();
      await drain();
      if (await page.$('.scr-squad-members .sqe-row[data-empty] [data-guide-cue]')) await follow();
    }
  };
  await fill();
  await walkUntil(has('.scr-squad-deploy'));
  await walkUntil(async () => (await page.$('.sqb-board[data-placing="King"]')) !== null);
  await drain();
  await page.click('.sqb-cell[data-team="ours"][data-piece="King"]', { force: true });   // 제자리
  await page.waitForTimeout(600);
  await walkUntil(has('.scr-squads'));
  await walkUntil(has('[data-modal="officerPick"]'));
  // 수성군은 공격대에 서지 않은 장수로 채운다 — 다섯 중 셋을 썼으니 둘은 남고 하나는 공격대에서 온다
  await fill();
  await walkUntil(has('.gpl-body'));
  for (let i = 0; i < 6; i++) {
    await drain();
    const cue = await page.$eval('[data-guide-cue]', (e) => (e as HTMLElement).dataset['action'] ?? '').catch(() => '');
    if (cue !== 'stance') break;
    await follow();
    await page.waitForTimeout(500);
  }
  await walkUntil(has('.scr-squads'));
  await shot('squads-both');
  if (await page.$('[data-action="march"][disabled]')) { console.log('   (공격대가 덜 찼다 — 공격대에서 장수를 뺐다. 다시 채운다)'); await walkUntil(has('[data-modal="officerPick"]')); await fill(); await walkUntil(async () => !(await page.$('[data-action="march"][disabled]')) && (await page.$('.scr-squads')) !== null); }
  await walkUntil(has('[data-action="openFoe"]'));
  await drain(5_000);
  await click('[data-action="openFoe"][data-slot="0"]');
  await drain(4_000);
  if (heard.at(-1) !== 'sortie.foe') fail(`상대 안내가 아니라 ${heard.at(-1)}`);
  await click('[data-action="foeReady"]');
  await page.waitForFunction(() => !!(window as any).__battle?.scene?.debugPlayback, null, { timeout: 60_000 });
  // 이 판이 첫 증축 조건을 채우는 판이 되게 — 장수 열둘 · 승리 하나를 싸우는 동안 서버에 심는다(정산의 응답에 실려 온다)
  {
    const p = (await getProfile(uid))!;
    const more = OFFICERS.filter((o) => ['B', 'C', 'D'].includes(o.grade) && !(o.id in p.roster)).slice(0, 12);
    await saveProfileTrusted(uid, { ...p, battleWins: 1, roster: { ...p.roster, ...Object.fromEntries(more.map((o) => [o.id, { officer: o.id, level: 1, growth: [] }])) } } as PlayerProfile);
  }
  for (let i = 0; i < 60; i++) {
    const f = await page.evaluate(() => { const b = (window as any).__battle.scene.debugPlayback; if (b.phase === 'awaitingInput') b.submit({ t: 'surrender' }); return b.phase as string; }).catch(() => 'gone');
    if (f === 'finished' || f === 'gone' || await page.$('.brs-frame')) break;
    if (i === 3) await page.evaluate(() => document.querySelector<HTMLElement>('[data-action="deployReady"], [data-action="begin"], [data-action="scoutDone"]')?.click());
    await page.waitForTimeout(1_500);
  }
  await page.waitForSelector('.brs-frame', { timeout: 60_000 });
  for (let i = 0; i < 25 && !heard.includes('result.gift'); i++) {
    await drain(1_500);
    if (heard.includes('result.gift')) break;
    await page.evaluate(() => (document.querySelector<HTMLElement>('.cel-back[data-phase="show"] .cel-hit') ?? document.querySelector<HTMLElement>('.brs-frame [data-action="next"]'))?.click());
    await page.waitForTimeout(900);
  }
  if (!heard.includes('result.gift')) fail('결과에서 선물 이야기를 안 했다');

  if (!heard.includes('result.gift')) fail('결과에서 선물 이야기를 안 했다');

  console.log('▶ 첫 승리 선물 — 우편으로 (2026-12-17). 그다음은 look:guideOptional의 growth가 걷는다');
  const before = (await getProfile(uid))!.materials;
  await page.locator('.brs-frame button:visible').filter({ hasText: '도시로' }).first().click();   // 단추가 하나뿐이라 초록 표지가 없다
  await drain(12_000);
  if (heard.at(-1) !== 'city.gift') fail(`선물 안내가 아니라 ${heard.at(-1)}`);
  await click('[data-action="mail"]');
  await click('.mail-row[data-gift="1"]');
  await click('[data-action="mailClaim"]');
  await page.waitForSelector('[data-field="mailGift"][data-claimed="1"]', { timeout: 15_000 });
  await click('[data-action="mailBack"]');
  await click('[data-action="mailClose"]');
  await drain(5_000);
  if (heard.at(-1) !== 'city.giftGo') fail(`선물 뒤 안내가 ${heard.at(-1)}`);
  const after = (await getProfile(uid))!;
  if (!canUpgradeCity(after).ok || after.guideGifts?.firstWin?.claimed !== true) fail(`선물이 서버에 안 남았다 ${before} → ${after.materials}`);
  await follow();
  await drain(4_000);
  if (heard.at(-1) !== 'palace.upgrade') fail(`궁궐 안내가 ${heard.at(-1)}`);
  const twice = heard.filter((id, i) => heard.indexOf(id) !== i);
  if (twice.length) problems.push(`두 번 나온 안내: ${twice.join(', ')}`);
} catch (e) {
  console.error(`✗ ${e instanceof Error ? e.stack : String(e)}`);
  await shot('failed').catch(() => undefined);
  code = 1;
} finally {
  if (problems.length) { console.log(`⚠ ${problems.length}건\n  ${problems.join('\n  ')}`); code = 1; } else if (!code) console.log(`✓ 끝까지 걸었다 — 안내 ${heard.length}개, 사진 ${n}장 (${SHOTS})`);
  await browser.close();
  await pool.query('delete from profiles where uid = $1', [uid]).catch((e: unknown) => console.warn(e));
  await fetch(`${URL_}/auth/v1/admin/users/${uid}`, { method: 'DELETE', headers: HEAD });
  await pool.end().catch(() => undefined);
}
process.exit(code);
