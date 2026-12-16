/**
 * 온라인 대전 눈 확인 — **브라우저 둘 · 계정 둘 · 진짜 선전포고**로 한 판을 열어 화면을 찍는다.
 *
 *   npm run look:online -- [--out 폴더] [--lang ja]
 *
 * `npm run dev`(5173) · `npm run server-api`(8787) · `npm run server`(2567)가 **떠 있어야 한다**
 * (스모크와 달리 제 안에서 띄우지 않는다 — 지금 고친 화면 · 엔진을 그대로 보려는 도구다).
 *
 * ────────────────────────────────────────────────────────────────
 * 왜 있나 (전투 UI 개편 8단계, 2026-10-07)
 * ────────────────────────────────────────────────────────────────
 *
 * 「탭 둘에 `?seat=1` · `?seat=2`」로 혼자 온라인을 보던 통로는 **H3a(계정 · 로그인)에서 사라졌다** —
 * 탭 둘은 `localStorage`의 세션을 함께 써서 **같은 계정**이 된다. 지금은 계정이 둘 있어야 하고
 * 브라우저 저장소도 둘이어야 한다(Playwright 컨텍스트 둘). 계정은 Supabase Admin API로 만들고
 * 프로필은 서버 함수로 곧바로 심는다. 매칭 대기열은 부대 통합(2026-12-04)에서 걷혔다 — 사람끼리의 판은
 * **선전포고** 하나다: A가 출정 지도(야전 쪽)에서 B의 핀 → [선전포고] → B의 메인 스티커 → 병영 선전포고 판 → [응전].
 *
 * 찍는 것 — 온라인으로만 닿는 갈래 둘:
 * 1. **정찰로 열린 두 화면** — 배치 단계가 없다(2026-12-15 기획자). 두 화면 다 발동 장면 · 주사위 · 남은 시간.
 * 2. **상대 차례에 장수 팝업을 열어 둘 때의 카메라** — B의 차례에 A가 순서 판 줄로 팝업을 열고,
 *    B가 생각하는 동안(몇 초) · B가 움직인 뒤를 연달아 찍는다.
 * 3. **끊긴 대전에 다시 붙기** — A가 판 도중 새로고침한다.
 * 4. **일기토** (GDD §3.11, 설계서 §8 단계 4) — 붙을 때까지 다가가 건다 → 받는 쪽 팝업 · 합 · 공개 · 도망 끝 장면을
 *    **양쪽 화면**으로. 다가가는 수는 룰 엔진(`legalMovesFor` · `challengeTargets`)이 재생기의 상태로 고른다.
 * 끝나면 둘 다 항복 · 계정을 지운다.
 */

import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import type { Browser, Page } from 'playwright';
import { SORTIE_TUTORIALS, createProfile } from '@samchess/meta';
import { withGarrisons } from '../packages/meta/test/fixtures.ts';
import { quietRaid } from './quietRaid.ts';
import { challengeTargets, legalMovesFor } from '@samchess/rules';
import type { BattleState, Side } from '@samchess/rules';
import { pool } from '../packages/server-api/src/db.ts';
import { saveProfileTrusted } from '../packages/server-api/src/profileStore.ts';

const argv = process.argv.slice(2);
const flag = (name: string, fallback: string): string => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] ? argv[i + 1]! : fallback;
};
const BASE = flag('url', 'http://localhost:5173');
// 저장소를 어지르지 않게 기본은 OS 임시 폴더다 — 결과 줄이 경로를 찍어 준다
const OUT = flag('out', join(tmpdir(), 'samchess-online-look'));
const LANG = flag('lang', '');
mkdirSync(OUT, { recursive: true });

const SUPABASE_URL = process.env['SUPABASE_URL'];
const SUPABASE_ANON_KEY = process.env['SUPABASE_ANON_KEY'];
const SUPABASE_SECRET_KEY = process.env['SUPABASE_SECRET_KEY'];
if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SECRET_KEY) {
  console.error('✗ .env에 SUPABASE_URL · SUPABASE_ANON_KEY · SUPABASE_SECRET_KEY가 있어야 한다');
  process.exit(1);
}

const uids: string[] = [];
let browser: Browser | null = null;

/** 던져서 멈춘다 — 계정은 맨 끝 `finally`의 `cleanup()`이 지운다 */
function fail(msg: string): never { throw new Error(msg); }

async function cleanup(): Promise<void> {
  await browser?.close().catch(() => {});
  await Promise.all(uids.map((uid) => fetch(`${SUPABASE_URL}/auth/v1/admin/users/${uid}`, {
    method: 'DELETE',
    headers: { apikey: SUPABASE_SECRET_KEY!, Authorization: `Bearer ${SUPABASE_SECRET_KEY}` },
  })));
  await pool.end().catch(() => {});
  if (uids.length) console.log(`✓ 테스트 계정 ${uids.length}개 정리`);
}

interface Seat { uid: string; email: string; password: string }

/** 계정 하나 — 기본 튜토리얼을 끝냈고 공격대(5명 — 일기토를 거는 Knight가 서게) · 수비대가 선 Lv2 도시, 오늘 도적떼는 막은 것으로 */
async function seat(tag: string, seed: number): Promise<Seat> {
  const email = `look-${tag}-${randomUUID()}@samchess.test`;
  const password = randomUUID();
  const res = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
    method: 'POST',
    headers: { apikey: SUPABASE_SECRET_KEY!, Authorization: `Bearer ${SUPABASE_SECRET_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, email_confirm: true }),
  });
  if (!res.ok) fail(`「${tag}」 계정 생성 실패 — ${res.status} ${await res.text()}`);
  const { id } = await res.json() as { id: string };
  uids.push(id);
  const base = createProfile(`눈확인-${tag}-${randomUUID().slice(0, 4)}`, seed);
  await saveProfileTrusted(id, quietRaid(withGarrisons({ ...base, cityLevel: 2, grain: 20, grainAt: Date.now(), tutorial: { done: [...SORTIE_TUTORIALS] } }, { attack: 5 })));
  return { uid: id, email, password };
}

/** 간판 → 로그인 → 메인(입장 하늘이 내려앉은 뒤) */
async function login(page: Page, who: Seat): Promise<void> {
  await page.goto(BASE, { waitUntil: 'networkidle' });
  if (LANG) {
    await page.evaluate((l) => localStorage.setItem('samchess.lang', l), LANG);
    await page.reload({ waitUntil: 'networkidle' });
  }
  await page.click('.scr-title [data-action="loginOpen"]');
  await page.fill('[data-modal="login"] [data-field="email"]', who.email);
  await page.fill('[data-modal="login"] [data-field="password"]', who.password);
  await page.click('[data-modal="login"] [data-action="enter"]');
  await page.waitForSelector('#frame:not([data-sky]):not([data-arrive]) .scr-main', { timeout: 30_000 }).catch(() => fail('로그인했는데 메인이 안 뜬다'));
  await page.waitForTimeout(600);
}

const phaseOf = (page: Page): Promise<string> =>
  page.evaluate(() => (window as any).__battle?.scene?.debugPlayback?.phase ?? '');

async function shot(page: Page, name: string): Promise<void> {
  const frame = await page.$('#frame');
  await (frame ?? page).screenshot({ path: join(OUT, `${name}.png`) });
  console.log(`  📷 ${name}.png`);
}

// ── 한 판 ─────────────────────────────────────────────────────

try {

const A = await seat('A', 7);
const B = await seat('B', 9);
console.log('✓ 계정 둘 · 공격대 · 수비대');

browser = await chromium.launch();
// 판이 700px — 프레임이 1:2라 세로 1400
const viewport = { width: 1000, height: 1400 };
const pa = await (await browser.newContext({ viewport })).newPage();
const pb = await (await browser.newContext({ viewport })).newPage();
for (const [p, n] of [[pa, 'A'], [pb, 'B']] as const) {
  p.on('console', (m) => {
    if (m.type() !== 'error') return;
    // 아직 안 구운 시전 오라(`cast-S/A/B/E`)는 넘어간다 — 파일이 정말 없을 때만 (`smoke_meta`와 같은 규약)
    const missing = /image vfx:([\w-]+)$/.exec(m.text());
    if (m.text().startsWith('Failed to process file') && missing
        && !existsSync(`packages/client/public/vfx/${missing[1]}.png`)) return;
    console.log(`  [${n} 콘솔] ${m.text().slice(0, 160)}`);
  });
}

await Promise.all([login(pa, A), login(pb, B)]);
// A — 병영 [출진 준비] → [출진하기] → 출정 지도 첫 쪽(야전, 접속 중인 사람) → B의 핀 → [선전포고]
await pa.click('.scr-main [data-place="barracks"]', { force: true });
await pa.click('[data-action="prepare"]');
await pa.click('[data-action="march"]');
await pa.waitForSelector('[data-screen="sortie"][data-page="field"][data-load="ok"]', { timeout: 20_000 }).catch(() => fail('출정 지도가 안 선다'));
const pinB = `.mch-pin[data-target="${B.uid}"]`;
for (let i = 0; i < 5 && !await pa.$(pinB); i++) {
  await pa.waitForTimeout(1_500);
  await pa.click('[data-action="reseek"]');
  await pa.waitForSelector('[data-screen="sortie"][data-load="ok"]', { timeout: 15_000 }).catch(() => {});
}
if (!await pa.$(pinB)) fail('접속 중인 B가 야전 지도에 없다 — 계정 API(8787)가 떠 있나?');
await pa.click(pinB);
await pa.click('[data-modal="foe"] [data-action="declare"]:not([disabled])', { timeout: 5_000 });
await pa.waitForSelector('[data-modal="warStage"][data-war-role="attacker"]', { timeout: 10_000 }).catch(() => fail('[선전포고]를 눌렀는데 기다림 무대가 안 선다'));
// B — 다음 핑을 기다리지 않고 곧장(화면이 다시 보인 것과 같은 길) → 메인 스티커 → 병영 선전포고 판 → [응전]
await pb.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
await pb.waitForSelector('[data-action="warGo"]', { timeout: 40_000 }).catch(() => fail('B의 메인에 [선전포고] 스티커가 안 뜬다'));
await shot(pa, '01-war-sent');
await pb.click('[data-action="warGo"]');
await pb.waitForSelector('[data-modal="warInbox"] [data-action="warFight"]', { timeout: 10_000 }).catch(() => fail('스티커를 눌렀는데 선전포고 판이 안 뜬다'));
await shot(pb, '01b-war-inbox');
await pb.click('[data-modal="warInbox"] [data-action="warFight"]');
for (const p of [pa, pb]) {
  await p.waitForFunction(() => (window as any).__battle?.scene?.debugPlayback?.phase === 'scouting', null, { timeout: 40_000 })
    .catch(() => fail('전투 화면의 정찰 단계로 안 들어간다 — 대전 서버(2567)가 떠 있나?'));
}
console.log('✓ 선전포고 → 응전 → 두 화면 정찰');
await pa.waitForTimeout(1500);
await shot(pa, '02-scout-A');
await shot(pb, '02-scout-B');

// 1. 정찰
for (const p of [pa, pb]) {
  if (await p.locator('#ctx-prep button[data-action="ready"]:visible').count()) fail('배치가 없는데 [준비완료]가 보인다');
}
// A만 [전투 시작] → 「상대를 기다리는 중」 → B도 누르면 곧장 전투
await pa.click('#ctx-prep button[data-action="begin"]');
await pa.waitForSelector('#ctx-prep button.wait-foe:disabled', { timeout: 5_000 }).catch(() => fail('A가 눌렀는데 「상대를 기다리는 중」이 안 선다'));
await pa.waitForTimeout(1500);
if (await phaseOf(pa) !== 'scouting') fail('한쪽만 눌렀는데 정찰이 끝났다');
if (await pb.locator('#ctx-prep button.wait-foe').count()) fail('안 누른 B의 단추가 기다리는 중이다');
await shot(pa, '03-wait-foe-A');
await pb.click('#ctx-prep button[data-action="begin"]');
for (const p of [pa, pb]) {
  await p.waitForFunction(() => (document.getElementById('ctx-prep') as HTMLElement).dataset.phase === '', null, { timeout: 8_000 })
    .catch(() => fail('둘 다 눌렀는데 전투가 안 열린다'));
}
console.log('✓ 정찰 — 한쪽만 누르면 기다린다 → 둘 다 누르면 전투');

// 2. 상대 차례 — 사람 쪽 진영과 지금 차례를 재생기에서 읽는다
const sideOf = (p: Page): Promise<string> => p.evaluate(() => (window as any).__battle.scene.debugPlayback.humanSide);
const sa = await sideOf(pa);
let waiter: Page | null = null;
let thinker: Page | null = null;
for (let i = 0; i < 200 && !waiter; i++) {
  const [fa, fb] = await Promise.all([phaseOf(pa), phaseOf(pb)]);
  if (fa === 'aiThinking' && fb === 'awaitingInput') { waiter = pa; thinker = pb; }
  else if (fb === 'aiThinking' && fa === 'awaitingInput') { waiter = pb; thinker = pa; }
  else if (fa === 'awaitingInput') {
    // 상대 차례를 기다리며 A의 차례는 넘긴다 — [대기] → 확인
    await pa.evaluate(() => (window as any).__battle.scene.debugPlayback.submit({ t: 'endTurn' }));
  }
  await pa.waitForTimeout(250);
}
if (!waiter || !thinker) fail('「한쪽은 기다리고 한쪽은 생각하는」 순간에 닿지 않았다');
console.log(`✓ 상대 차례 — 기다리는 쪽 ${waiter === pa ? 'A' : 'B'}(${waiter === pa ? sa : '상대'})`);
await waiter!.waitForTimeout(800);
await shot(waiter!, '05-their-turn');

// 순서 트랙에서 지금 차례가 아닌 장수를 눌러 팝업을 연다
const opened = await waiter!.evaluate(() => {
  const row = document.querySelector<HTMLElement>('#race .rt-runner[data-unit]:not([data-active="1"])');
  row?.click();
  return row?.dataset.unit ?? '';
});
if (!opened) fail('순서 트랙에 장수가 없다');
for (const ms of [400, 3000, 7000]) {
  await waiter!.waitForTimeout(ms === 400 ? 400 : ms - 400);
  await shot(waiter!, `06-their-turn-popup-${ms}ms`);
}
// 생각하던 쪽이 차례를 넘긴다 — 그 뒤 카메라가 어디로 가는지
// (명상은 MP가 가득이면 서버가 거절한다 — 거절은 화면에 안 돌아오므로 늘 받는 [대기]로 넘긴다)
await thinker!.evaluate(() => (window as any).__battle.scene.debugPlayback.submit({ t: 'endTurn' }));
for (const ms of [300, 1500, 3500]) {
  await waiter!.waitForTimeout(ms === 300 ? 300 : ms === 1500 ? 1200 : 2000);
  await shot(waiter!, `07-after-their-move-${ms}ms`);
}
const cam = await waiter!.evaluate(() => {
  const sc = (window as any).__battle.scene;
  const v = sc.cameras.main.worldView;
  return { popup: document.getElementById('unitpop')?.dataset.unit ?? '', zoom: sc.cameras.main.zoom, x: Math.round(v.x), y: Math.round(v.y) };
});
console.log(`✓ 팝업 ${cam.popup || '(닫힘)'} · 카메라 zoom ${cam.zoom.toFixed(2)} @ (${cam.x},${cam.y})`);

// 3. 끊긴 대전에 다시 붙기 (2026-10-15) — A가 판 도중 새로고침한다(브라우저를 껐다 켠 것과 같다)
const ticket = await pa.evaluate(() => localStorage.getItem('samchess.online.resume'));
if (!ticket) fail('온라인 판인데 다시 붙을 표가 기기에 없다');
const timeBefore = await pb.evaluate(() => (window as any).__battle.scene.debugPlayback.state.time);
await pa.reload({ waitUntil: 'domcontentloaded' });
// 새로고침은 간판에 선다(2026-12-08) — [입장]을 누르면 끊긴 판으로 곧장 붙는다
await pa.waitForSelector('[data-action="loginOpen"]:not([disabled])', { timeout: 20_000 }).then((b) => b.click()).catch(() => {});
// 가리개는 붙는 동안만 뜬다 — 빠르면 못 볼 수 있어 「봤는지」만 적는다(판정은 아래 「같은 판으로 돌아왔나」)
const veil = await pa.waitForSelector('.busy-veil', { timeout: 8_000 }).then(() => true, () => false);
if (veil) await shot(pa, '08a-rejoining');
await pa.waitForFunction(() => {
  const pb = (window as any).__battle?.scene?.debugPlayback;
  return !!pb && pb.phase !== 'deploying' && pb.phase !== '';
}, null, { timeout: 30_000 }).catch(() => fail('새로고침 뒤 전투 화면으로 돌아오지 않는다'));
const back = await pa.evaluate(() => ({
  side: (window as any).__battle.scene.debugPlayback.humanSide,
  time: (window as any).__battle.scene.debugPlayback.state.time,
}));
if (back.side !== sa) fail(`다시 붙었는데 진영이 바뀌었다 — ${sa} → ${back.side}`);
if (back.time < timeBefore) fail(`다시 붙은 판이 끊기기 전보다 앞이다 — ${back.time} < ${timeBefore}`);
await pa.waitForTimeout(1500);
await shot(pa, '08b-rejoined');
console.log(`✓ 새로고침 → ${veil ? '「다시 붙는 중」 → ' : ''}같은 판(${back.side}, 시각 ${back.time})`);

// 4. 일기토 — 붙을 때까지 다가가 건다. 건 다음은 **화면의 단추**로 받고 · 내고 · 도망한다
const stateOf = (p: Page): Promise<BattleState> => p.evaluate(() => (window as any).__battle.scene.debugPlayback.state);
const submitOn = (p: Page, intent: unknown): Promise<boolean> =>
  p.evaluate((i) => (window as any).__battle.scene.debugPlayback.submit(i), intent);
const ownerOf = (st: BattleState): Side | null => {
  const u = st.activeUnit ? st.units[st.activeUnit] : undefined;
  return u ? (u.control ? st.units[u.control.by]!.side : u.side) : null;
};
/** 다가갈 적까지의 거리 — 판이 15 × 25라(2026-11-30) 아무 적이나 쫓으면 Knight가 판 끝 열에서 맴돈다. 양쪽 Knight가 서로를 향해 간다 */
const nearestFoe = (st: BattleState, at: { x: number; y: number }, side: Side): number =>
  Math.min(...Object.values(st.units).filter((u) => u.alive && u.side !== side && u.piece === 'Knight').map((u) => Math.abs(u.pos.x - at.x) + Math.abs(u.pos.y - at.y)));
let challenger: Page | null = null;
for (let i = 0; i < 2400 && !challenger; i++) {
  for (const p of [pa, pb]) {
    if (await phaseOf(p) !== 'awaitingInput') continue;
    const st = await stateOf(p);
    const side = await sideOf(p) as Side;
    if (ownerOf(st) !== side) continue;
    const unit = st.units[st.activeUnit!]!;
    const target = unit.control ? undefined : challengeTargets(st, side, 'duel')[0];
    if (target && await submitOn(p, { t: 'challenge', kind: 'duel', target })) { challenger = p; break; }
    // 일기토는 Knight만 건다 — Knight만 적에게 다가가고 나머지는 차례를 넘긴다(다른 장수가 싸워 판이 먼저 끝나지 않게)
    if (!st.activeTurn?.moved && unit.piece === 'Knight') {
      const best = legalMovesFor(st, unit.id).map((to) => ({ to, d: nearestFoe(st, to, side) })).sort((a, b) => a.d - b.d)[0];
      if (best && best.d < nearestFoe(st, unit.pos, side)) { await submitOn(p, { t: 'move', to: best.to }); continue; }
    }
    await submitOn(p, { t: 'endTurn' });
  }
  if (!challenger) await pa.waitForTimeout(250);
}
if (!challenger) fail('일기토를 걸 자리에 닿지 않았다');
const defender = challenger === pa ? pb : pa;
const cn = challenger === pa ? 'A' : 'B';
const dn = challenger === pa ? 'B' : 'A';
await defender.waitForSelector('#duel[data-view="offer"]', { timeout: 10_000 }).catch(() => fail('받는 쪽에 신청 팝업이 안 뜬다'));
await defender.waitForTimeout(600);
await shot(defender, `09-duel-offer-${dn}`);
await shot(challenger!, `09-duel-wait-${cn}`);
// 받는 팝업에는 [거절]만 있다 — 10초를 기다리면 저절로 받는다 (2026-12-16)
await defender.waitForSelector('#duel[data-view="round"]', { timeout: 20_000 });
await Promise.all([challenger!, defender].map((p) => p.waitForSelector('#duel[data-view="round"]', { timeout: 10_000 })))
  .catch(() => fail('수락했는데 합 화면이 안 열린다 — 방이 대결을 안 민다'));
await challenger!.click('#duel .dl-pick:not([disabled]) >> nth=0');
await challenger!.waitForTimeout(300);
await shot(challenger!, `10-duel-picked-${cn}`);
await shot(defender, `10-duel-round-${dn}`);
// 받는 쪽도 패를 낸다 — 첫 합은 준비 장면(DUEL_INTRO_MS 17초) + 첫 카운트(3초) 뒤에야 공개된다
await defender.click('#duel .dl-pick:not([disabled]) >> nth=0').catch(() => {});
await Promise.all([challenger!, defender].map((p) => p.waitForSelector('#duel .dl-reveal, #duel .dl-end', { timeout: 30_000 })))
  .catch(() => fail('카운트가 끝났는데 공개가 안 온다 — 방이 카운트 마감을 안 넘긴다'));
await shot(challenger!, `11-duel-reveal-${cn}`);
await shot(defender, `11-duel-reveal-${dn}`);
const fled = await defender.waitForSelector('#duel button[data-action="flee"]:not([disabled])', { timeout: 8_000 })
  .then((b) => b.click()).then(() => true, () => false);
await Promise.all([challenger!, defender].map((p) => p.waitForSelector('#duel .dl-end', { timeout: 60_000 })));
await shot(challenger!, `12-duel-end-${cn}`);
await shot(defender, `12-duel-end-${dn}`);
await Promise.all([challenger!, defender].map((p) => p.waitForSelector('#duel[data-open="0"]', { timeout: 15_000, state: 'attached' })));
const used = await challenger!.evaluate(() => (window as any).__battle.scene.debugPlayback.state.duelUsed);
console.log(`✓ 일기토 — ${cn}가 걸고 ${dn}가 화면에서 수락 → 합 → 공개 → ${fled ? '도망' : '끝까지'} · 층이 닫혔다 (신청권 ${JSON.stringify(used)})`);

// 끝 — 둘 다 항복을 시도(내 차례인 쪽만 받아 준다) 뒤 결과 화면
for (let i = 0; i < 80; i++) {
  const [fa, fb] = await Promise.all([phaseOf(pa), phaseOf(pb)]);
  if (fa === 'finished' || fb === 'finished') break;
  for (const [p, f] of [[pa, fa], [pb, fb]] as const) {
    if (f === 'awaitingInput') await p.evaluate(() => (window as any).__battle.scene.debugPlayback.submit({ t: 'surrender' }));
  }
  await pa.waitForTimeout(250);
}
await pa.waitForTimeout(2500);
// 결과 화면으로 넘어가면(보상 통보를 몇 초 기다린다) 표가 지워진다
const where = await pa.waitForFunction(() => !localStorage.getItem('samchess.online.resume'), null, { timeout: 20_000 })
  .then(() => null, () => pa.evaluate(() => ({ frame: document.getElementById('frame')?.className, screen: (document.querySelector('[data-screen]') as HTMLElement | null)?.dataset.screen, phase: (window as any).__battle?.scene?.debugPlayback?.phase })));
if (where) fail(`판이 끝났는데 다시 붙을 표가 남았다 — ${JSON.stringify(where)}`);
await shot(pa, '08-result-A');
await shot(pb, '08-result-B');
console.log(`완주 — 스크린샷은 ${OUT}/`);
} catch (e) {
  console.error(`✗ ${(e as Error).message.split(/\r?\n/)[0]}`);
  process.exitCode = 1;
} finally {
  await cleanup();
}
