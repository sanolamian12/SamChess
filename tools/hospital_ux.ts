/**
 * 병원 UX 확인 — 입원실 다섯 줄 · 침상을 눌러 환자 고르기 (2026-12-14, 트랙 11h 2026-09-18의 것을 새 흐름으로 다시 씀)
 *
 *   BASE=http://localhost:5173 SHOTS=<dir> LANG_UI=<언어> node --experimental-strip-types --env-file=.env tools/hospital_ux.ts
 *
 * 부상은 시간으로 낫지 않는다(2026-12-14 기획자) — 병원 치료 · 한 판 쉬기 · 장터 요양 셋뿐이라, 이 도구는 「누가 고르기 목록에 서는가」를 본다.
 * 새 계정에는 병원도 부상도 없어 줄의 갈래(공실 · 진료중 · 준비중 · 잠김)가 하나도 안 그려진다 — 병원 Lv3 · 부상 셋
 * (일기토 패배 · 넘친 피해 · 둘 다) · **환자 없는 준비중 방 하나**를 서버 쪽에서 심고 돈다.
 *
 * 1. 현황판 — [입원시키기]가 켜져 있다(다친 장수 · 빈 방이 있다)
 * 2. 입원실 — 줄 다섯 = 준비중 1 · 공실 2 · 잠김 2
 * 3. 공실의 침상 → 고르기 판에 **다친 장수만**(셋) 선다 → 카드의 [선택하기] → 그 줄이 진료중이 되고 서버에 `healingAt`
 * 4. 둘째 공실로 하나 더 → 빈 방이 없어진다 → 그래도 현황판의 [입원실 가기]는 켜져 있고 들어가면 진료중 둘이 보인다
 *    (2026-12-14 기획자 — 옛 [입원시키기]는 빈 방이 없으면 꺼져 누가 누웠는지 볼 수 없었다)
 * 5. 치료(1분)가 끝나면 의원이 「○○의 치료가 끝났습니다.」라고 한 번 말한다(어느 화면에서든 — 여기서는 병원 현황판)
 */
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { OFFICERS } from '@samchess/data';
import { ROOM_CYCLE_MS, newInstance } from '@samchess/meta';
import type { OfficerId } from '@samchess/rules';
import { getProfile, saveProfileTrusted } from '../packages/server-api/src/profileStore.ts';
import { MIN_SPEC } from './minSpec.ts';
import { shotDir } from './shotDir.ts';

const BASE = process.env['BASE'] ?? 'http://localhost:5173';
const SUPABASE_URL = process.env['SUPABASE_URL']!;
const SUPABASE_SECRET_KEY = process.env['SUPABASE_SECRET_KEY']!;
const SHOTS = process.env['SHOTS'] ?? shotDir('hospital_ux');   // 안 주면 OS 임시 폴더(저장소 맨 위에 쌓이지 않게)
const LANG = process.env['LANG_UI'] ?? '';

const errors: string[] = [];
let failed = false;
const fail = (m: string): void => { failed = true; console.error(`  ✗ ${m}`); };
const ok = (m: string) => console.log(`  ✓ ${m}`);
const step = (m: string) => console.log(`\n▶ ${m}`);

const email = `hospital-ux-${randomUUID()}@samchess.test`;
const password = randomUUID();
const created = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
  method: 'POST',
  headers: { apikey: SUPABASE_SECRET_KEY, Authorization: `Bearer ${SUPABASE_SECRET_KEY}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ email, password, email_confirm: true }),
});
const uid = (await created.json() as { id: string }).id;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: MIN_SPEC.width, height: MIN_SPEC.height }, deviceScaleFactor: 2 });
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(m.text()); });
page.on('response', (r) => { if (r.status() >= 400 && new URL(r.url()).pathname !== '/profile') errors.push(`${r.status()} ${new URL(r.url()).pathname}`); });
const shot = async (name: string) => {
  await page.waitForSelector('.busy-veil', { state: 'detached', timeout: 15_000 }).catch(() => null);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
};
const rowStates = () => page.$$eval('.hsp-wrow', (rows) => rows.map((r) => (r as HTMLElement).dataset['locked'] ? 'locked' : (r as HTMLElement).dataset['state'] ?? '?'));
const login = async (): Promise<void> => {
  await page.click('[data-action="loginOpen"]');
  await page.fill('[data-field="email"]', email);
  await page.fill('[data-field="password"]', password);
  await page.click('[data-action="enter"]');
};

/** 메인 → 성 안 → 병원 현황판 */
async function toHospital(): Promise<void> {
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('.scr-main, .scr-title', { timeout: 20_000 });
  if (await page.$('.scr-title')) {
    // 저장된 세션이 있으면 [입장]만으로 들어가고, 없으면 입력 칸이 뜬다
    await page.click('[data-action="loginOpen"]');
    if (await page.waitForSelector('[data-field="email"]', { timeout: 3000 }).catch(() => null)) {
      await page.fill('[data-field="email"]', email);
      await page.fill('[data-field="password"]', password);
      await page.click('[data-action="enter"]');
    }
  }
  await page.waitForSelector('#frame:not([data-sky]) .scr-main', { timeout: 60_000 });
  await page.waitForTimeout(1500);
  for (let i = 0; i < 6; i += 1) {
    if (!await page.$('[data-place="hospital"]')) await page.click('.city-gate rect', { force: true }).catch(() => undefined);
    await page.waitForTimeout(800);
    await page.click('[data-place="hospital"]', { force: true }).catch(() => undefined);
    if (await page.waitForSelector('.scr-building-hospital [data-action="admit"]', { timeout: 2_500 }).catch(() => null)) break;
  }
  await page.waitForSelector('.scr-building-hospital [data-action="admit"]', { timeout: 5_000 });
  await page.waitForTimeout(500);
}

try {
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.evaluate(() => localStorage.clear());
  if (LANG) await page.evaluate((l) => localStorage.setItem('samchess.lang', l), LANG);
  await page.reload({ waitUntil: 'networkidle' });
  await login();
  await page.waitForSelector('.scr-new, .scr-main', { timeout: 20_000 });
  if (await page.$('.scr-new')) {
    await page.fill('.scr-new .newgame-form input', `병원실험-${randomUUID().slice(0, 4)}`);
    await page.click('.scr-new .newgame-form .btn.primary');
    await page.click('[data-action="openingEnter"]', { timeout: 40_000 });
    await page.waitForSelector('#frame:not([data-arrive]) .scr-main', { timeout: 20_000 });
  }

  step('병원 Lv3 · 장수 10명 · 부상 셋 · 환자 없는 준비중 방 하나를 심는다');
  const stored = (await getProfile(uid))!;
  const roster = { ...stored.roster } as Record<string, ReturnType<typeof newInstance>>;
  for (const o of OFFICERS.filter((o) => o.grade !== 'E').slice(0, 10)) if (!roster[o.id]) roster[o.id] = newInstance(o.id as OfficerId);
  const own = Object.keys(roster);
  const now = Date.now();
  const hurt = own.slice(0, 3);
  roster[hurt[0]!] = { ...roster[hurt[0]!]!, injuredAt: now - 60_000, wounds: { duel: true } };
  roster[hurt[1]!] = { ...roster[hurt[1]!]!, injuredAt: now - 30_000, wounds: { overkill: true } };
  roster[hurt[2]!] = { ...roster[hurt[2]!]!, injuredAt: now, wounds: { debate: true, overkill: true } };
  await saveProfileTrusted(uid, {
    ...stored, cityLevel: 5,
    buildings: { ...stored.buildings, hospital: 3 },
    roster,
    hospitalBusy: [now - 3 * 60_000 + ROOM_CYCLE_MS],   // 3분 전에 누군가 치료를 시작해 이미 나간 방
  } as Parameters<typeof saveProfileTrusted>[1]);
  ok(`장수 ${own.length}명 · 부상 ${hurt.length}`);

  step('1. 현황판');
  await toHospital();
  await shot('hsp-01-home');
  if (!await page.$('[data-action="admit"]:not([disabled])')) fail('다친 장수 · 빈 방이 있는데 [입원시키기]가 꺼져 있다');
  else ok('[입원시키기] 켜짐');

  step('2. 입원실 — 줄 다섯');
  await page.click('[data-action="admit"]');
  await page.waitForSelector('[data-field="wardList"] .hsp-wrow');
  await page.waitForTimeout(400);
  await shot('hsp-02-wards');
  let rows = await rowStates();
  console.log('   ', rows.join(' | '));
  if (rows.length !== 5) fail(`줄이 ${rows.length}개다(다섯이어야)`);
  if (rows.filter((r) => r === 'locked').length !== 2) fail('병원 Lv3인데 잠긴 줄이 둘이 아니다');
  if (rows.filter((r) => r === 'cooldown').length !== 1) fail('심어 둔 준비중 방이 안 보인다');
  if (rows.filter((r) => r === 'empty').length !== 2) fail('공실이 둘이 아니다');
  ok('준비중 1 · 공실 2 · 잠김 2');

  step('3. 공실의 침상 → 다친 장수만 → [선택하기]');
  await page.click('.hsp-wrow[data-state="empty"] [data-action="pickPatient"]');
  await page.waitForSelector('[data-modal="officerPick"] [data-officer]');
  await page.waitForTimeout(500);
  await shot('hsp-03-pick');
  const listed = await page.$$eval('[data-modal="officerPick"] [data-officer]', (els) => els.map((e) => (e as HTMLElement).dataset['officer']!));
  if (listed.length !== 3 || listed.some((id) => !hurt.includes(id))) fail(`고르기 판에 선 장수 [${listed.join(',')}] — 다친 셋이어야`);
  else ok('다친 셋만 선다');
  await page.click(`[data-modal="officerPick"] [data-officer="${hurt[0]}"]`);
  await page.waitForSelector('[data-action="cardSelect"]');
  await page.waitForTimeout(400);
  await shot('hsp-04-card');
  await page.click('[data-action="cardSelect"]');
  await page.waitForSelector(`.hsp-wrow[data-state="healing"][data-officer="${hurt[0]}"]`, { timeout: 10_000 });
  const first = (await getProfile(uid))!.roster[hurt[0] as OfficerId];
  if (first?.healingAt === undefined) fail('서버에 치료 시작이 안 남았다');
  else ok('진료중 줄이 섰고 서버에 healingAt');

  step('4. 둘째 공실 → 빈 방이 없어진다 · [입원실 가기]는 그대로 켜져 있다');
  await page.click('.hsp-wrow[data-state="empty"] [data-action="pickPatient"]');
  await page.waitForSelector('[data-modal="officerPick"] [data-officer]');
  const left = await page.$$eval('[data-modal="officerPick"] [data-officer]', (els) => els.map((e) => (e as HTMLElement).dataset['officer']!));
  if (left.includes(hurt[0]!)) fail('입원한 장수가 다시 고르기 판에 선다');
  await page.click(`[data-modal="officerPick"] [data-officer="${hurt[1]}"]`);
  await page.click('[data-action="cardSelect"]');
  await page.waitForSelector(`.hsp-wrow[data-state="healing"][data-officer="${hurt[1]}"]`, { timeout: 10_000 });
  rows = await rowStates();
  console.log('   ', rows.join(' | '));
  if (rows.filter((r) => r === 'healing').length !== 2 || rows.includes('empty')) fail('진료중 둘 · 공실 없음이 아니다');
  await shot('hsp-05-full');
  await page.click('[data-action="admitBack"]');
  await page.waitForSelector('.scr-building-hospital [data-action="admit"]');
  await page.waitForTimeout(600);
  if (!await page.$('[data-action="admit"]:not([disabled])')) fail('빈 방이 없다고 [입원실 가기]가 꺼졌다 — 늘 들어갈 수 있어야 한다');
  await shot('hsp-06-full-home');
  await page.click('[data-action="admit"]');
  await page.waitForSelector('[data-field="wardList"] .hsp-wrow');
  rows = await rowStates();
  if (rows.filter((r) => r === 'healing').length !== 2) fail('빈 방이 없을 때 들어간 입원실에 진료중 둘이 안 보인다');
  else ok('[입원실 가기] 켜짐 · 들어가면 진료중 둘');
  await page.click('[data-action="admitBack"]');
  await page.waitForSelector('.scr-building-hospital [data-action="admit"]');

  step('5. 치료가 끝나면 의원이 한 번 말한다');
  const said = await page.waitForSelector('.stw[data-say="healDone"] [data-field="guideText"]', { timeout: 90_000 }).catch(() => null);
  const heard = said ? await said.textContent() : null;
  if (!heard) fail('치료가 끝났는데 의원이 말하지 않는다');
  else ok(`의원 — "${heard}"`);
  await shot('hsp-07-healdone');

  if (errors.length) fail(`콘솔 오류 — ${errors.join(' | ')}`);
  console.log(failed ? '\n✗ 병원 UX — 실패가 있다' : '\n✓ 병원 UX 한 바퀴 완주');
} catch (e) {
  fail(e instanceof Error ? e.message.split('\n')[0]! : String(e));
  await page.screenshot({ path: `${SHOTS}/hsp-fail.png` }).catch(() => undefined);
} finally {
  await browser.close();
  await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${uid}`, {
    method: 'DELETE', headers: { apikey: SUPABASE_SECRET_KEY, Authorization: `Bearer ${SUPABASE_SECRET_KEY}` },
  });
  process.exit(failed ? 1 : 0);
}
