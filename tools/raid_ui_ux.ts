/**
 * 도적떼 알림 · 농지 · 도적단 퇴치 화면 눈 확인 (2026-11-20 기획자 개편 → 2026-12-10 퇴치 화면 · 보초병 배치 화면).
 *
 *   npm run server-api · npm run dev 가 떠 있어야 한다
 *   node --experimental-strip-types --env-file=.env tools/raid_ui_ux.ts
 *
 * 시험 계정에 농지 Lv3 · 보초병 · 도적을 심고:
 *  1. 메인 알림 — 단추는 [농지로 가기] 하나뿐(항복 · 지금 전투 · 자동 전투 · 닫기 없음) → 농지
 *  2. 농지 바닥 판 — [도적단 퇴치](도적단이 있으면 켜짐) · [보초병 배치]
 *  3. 퇴치 화면 — 언어 열 개 × 방식 둘(직접 전투 · AI 자동): 넘침 없음 · 가운데 판 높이가 언어 · 방식마다 같다 ·
 *     보상 승리 시 · 패배 시 두 칸 · 직접 전투는 승리 보상이 있고 AI 자동은 「보상 없음」 · AI 자동만 승패 예상
 *  4. AI 자동 실행 — 이기는 판(보초병 셋 대 도적 하나) · 지는 판(하나 대 다섯): 결과 · 저장(`auto` · 약탈 = 패배 칸의 수) ·
 *     이기면 방어 횟수 + 1 · [확인] → 농지, [도적단 퇴치] 꺼짐
 *  5. 보초병 없음 — [전투]가 「보초병이 없습니다」를 묻고 [취소]는 닫기만, [항복]은 약탈 연출 → 결과 → 농지(`surrendered`)
 *  6. 메인 [토벌] 스티커 → 농지 · 보초병 배치 화면의 방어 횟수 = 계정 값
 * 사진은 OS 임시 폴더(`SHOTS`로 바꾼다). 크기는 최소사양(`MIN_SPEC_PORTRAIT`).
 */
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { SORTIE_TUTORIALS, newInstance, officerDuty, raidDay, raidWinsOf, setGuards } from '../packages/meta/src/index.ts';
import type { OfficerId, PieceType } from '@samchess/rules';
import { getProfile, saveProfileTrusted } from '../packages/server-api/src/profileStore.ts';
import { pool } from '../packages/server-api/src/db.ts';
import { withGarrisons } from '../packages/meta/test/fixtures.ts';
import { MIN_SPEC_PORTRAIT } from './minSpec.ts';
import { reenter } from './reenter.ts';
import { shotDir } from './shotDir.ts';

const BASE = 'http://localhost:5173';
const SUPABASE_URL = process.env['SUPABASE_URL']!;
const SUPABASE_SECRET_KEY = process.env['SUPABASE_SECRET_KEY']!;
const SHOTS = process.env['SHOTS'] ?? shotDir('raid_ui');
const LANGS = (process.env['LANGS'] ?? 'ko,en,es_419,it,ja,mn,pt_BR,pt_PT,zh_Hans,zh_Hant').split(',');

const ok = (m: string) => console.log(`  ✓ ${m}`);
let failed = 0;
const bad = (m: string) => { failed++; console.error(`  ✗ ${m}`); };
const step = (m: string) => console.log(`\n▶ ${m}`);

const email = `raid-ui-${randomUUID()}@samchess.test`;
const password = randomUUID();
const createRes = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
  method: 'POST',
  headers: { apikey: SUPABASE_SECRET_KEY, Authorization: `Bearer ${SUPABASE_SECRET_KEY}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ email, password, email_confirm: true }),
});
if (!createRes.ok) throw new Error(`계정 생성 실패 — ${createRes.status}`);
const uid = (await createRes.json() as { id: string }).id;
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: MIN_SPEC_PORTRAIT, deviceScaleFactor: 2 });
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('Failed to load resource')) errors.push(m.text()); });
const shot = async (name: string) => { await page.screenshot({ path: `${SHOTS}/${name}.png` }); console.log(`  📷 ${SHOTS}/${name}.png`); };

/** 보초병 `guards`명 · 도적 `bandits`명 — 농지 레벨은 둘 중 큰 쪽(보초병 칸 = 농지 레벨). 공격대 · 수비대는 계정의 앞 장수로 */
async function seed(guards: number, bandits = guards || 3): Promise<void> {
  const stored = (await getProfile(uid))!;
  const farm = Math.max(3, guards, bandits);
  let p = withGarrisons({ ...stored, cityLevel: Math.max(3, farm), grain: 60, buildings: { ...stored.buildings, barracks: 2, farm } });
  const roster = { ...p.roster };
  const extra = ['yu-bi', 'gwan-u', 'jang-bi', 'jo-un', 'ma-cho', 'hwang-chung', 'jo-jo', 'jang-ryo', 'ju-yu'] as OfficerId[];
  for (const id of extra) if (!roster[id]) roster[id] = newInstance(id);
  p = { ...p, roster, farmGuards: [] };
  const pieces: PieceType[] = ['King', 'Rock', 'Bishop', 'Knight', 'Pawn'];
  // 다른 자리(공격대 · 수비대)에 선 장수는 보초병이 못 된다 — 비어 있는 장수만 고른다(한 장수는 한 자리에만, 2026-11-30)
  const free = extra.filter((id) => officerDuty(p, id) === null);
  if (guards) p = setGuards(p, free.slice(0, guards).map((officer, i) => ({ piece: pieces[i]!, officer })));
  p = { ...p, raid: { day: raidDay(Date.now()), bandits, spawnedAt: Date.now(), grainAtSpawn: p.grain, status: 'pending' } };
  await saveProfileTrusted(uid, { ...p, tutorial: { done: [...SORTIE_TUTORIALS] } });
}

/** 새로고침 → 메인 알림 → [농지로 가기] → 농지 */
async function toFarm(lang = 'ko'): Promise<void> {
  await page.evaluate((l) => localStorage.setItem('samchess.lang', l), lang);
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('[data-action="loginOpen"], .scr-main', { timeout: 30_000 });
  if (await page.$('[data-action="loginOpen"]:not([disabled])')) await page.click('[data-action="loginOpen"]');
  await page.waitForSelector('[data-modal="raidAlert"] [data-action="raidToFarm"]', { timeout: 30_000 });
  await page.waitForTimeout(500);
  await page.click('[data-action="raidToFarm"]');
  await page.waitForSelector('.scr-building-farm [data-action="raidOpen"]', { timeout: 10_000 });
  await page.waitForTimeout(300);
}

/** 퇴치 화면 — 넘친 글자 · 판 자리 */
const measure = () => page.evaluate(() => {
  const ON = '.rdp-mode-body[data-on="1"]';
  const h = (s: string) => Math.round(document.querySelector(s)?.getBoundingClientRect().height ?? -1);
  const over: string[] = [];
  // 글을 품은 요소만 — 판 몸(`.place-body`)의 상자 높이는 장식 테 때문에 몇 px 넘게 재어지지만 잘리는 글자가 없다
  const hasText = (el: HTMLElement) => [...el.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? '').trim() !== '');
  for (const el of document.querySelectorAll<HTMLElement>('.scr-raid-prep *')) {
    if (!hasText(el)) continue;
    if (el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflow === 'hidden') over.push(`${el.className}:${el.scrollWidth}>${el.clientWidth}`);
    if (el.clientHeight > 0 && el.scrollHeight > el.clientHeight + 1 && getComputedStyle(el).overflow === 'hidden') over.push(`${el.className}↕${el.scrollHeight}>${el.clientHeight}`);
  }
  const frame = document.querySelector('#frame')!.getBoundingClientRect();
  const cmd = document.querySelector('.rdp-cmd')!.getBoundingClientRect();
  return {
    mode: h('[data-field="mode"]'), top: h('[data-field="vs"]'),
    // 두 방식의 몸을 한 칸에 겹쳐 깐다(판 높이를 고정하려고) — 보이는 쪽(`data-on="1"`)만 본다
    secs: [...document.querySelectorAll<HTMLElement>(`${ON} [data-field="reward"] [data-result]`)].map((e) => e.dataset.result).join(','),
    winNone: !!document.querySelector(`${ON} [data-field="reward"] [data-result="win"] [data-kind="none"]`),
    loss: Number(document.querySelector<HTMLElement>(`${ON} [data-field="reward"] [data-result="lose"] [data-loss]`)?.dataset.loss ?? -1),
    expect: document.querySelector<HTMLElement>(`${ON} [data-field="expect"]`)?.dataset.win ?? '',
    name: document.querySelector<HTMLElement>('[data-field="modeName"]')?.dataset.mode ?? '',
    acts: [...document.querySelectorAll<HTMLElement>('.rdp-cmd button')].map((b) => b.dataset.action).join(','),
    inFrame: cmd.bottom <= frame.bottom + 1,
    over: over.slice(0, 4),
  };
});

/** 퇴치 화면에서 [전투] → 연출 → 결과 → [확인] → 농지. 돌려주는 것: 결과의 승패 */
async function runAndBack(tag: string, ask = false): Promise<string> {
  await page.click('[data-action="raidPrepFight"]');
  if (ask) {
    await page.waitForSelector('[data-modal="raidNoGuards"]');
    await page.waitForTimeout(300);
    await shot(`${tag}-ask`);
    await page.click('[data-action="raidSurrender"]');
  }
  await page.waitForSelector('.rdp-stage[data-fight="1"]', { timeout: 10_000 });
  // 가운데 판이 부드럽게 사라진다
  await page.waitForSelector('[data-field="mode"].rdp-out', { timeout: 3_000 }).catch(() => bad(`${tag}: 가운데 판이 사라지지 않는다`));
  await page.waitForTimeout(1500);
  await shot(`${tag}-run`);
  if (!await page.$('.rdp-result[data-done="1"]') && await page.$('[data-action="raidOk"]:not([disabled])')) bad(`${tag}: 연출 중인데 [확인]이 켜져 있다`);
  await page.waitForSelector('.rdp-result[data-done="1"]', { timeout: 20_000 });
  await page.waitForTimeout(300);
  const won = (await page.getAttribute('[data-field="result"]', 'data-win')) ?? '';
  await shot(`${tag}-done`);
  await page.click('[data-action="raidOk"]');
  await page.waitForSelector('.scr-building-farm [data-action="raidOpen"]:disabled', { timeout: 10_000 });
  return won;
}

try {
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'networkidle' });
  await page.click('[data-action="loginOpen"]');
  await page.fill('[data-field="email"]', email);
  await page.fill('[data-field="password"]', password);
  await page.click('[data-action="enter"]');
  await page.waitForSelector('.scr-new, .scr-main', { timeout: 20_000 });
  if (await page.$('.scr-new')) {
    await page.fill('.scr-new .newgame-form input', `토벌-${randomUUID().slice(0, 4)}`);
    await page.click('.scr-new .newgame-form .btn.primary');
    await page.click('[data-action="openingEnter"]', { timeout: 40_000 });
    await page.waitForSelector('#frame:not([data-arrive]) .scr-main', { timeout: 20_000 });
  }
  ok('도시가 섰다');

  step('1 · 2. 메인 알림 → 농지');
  await seed(3, 3);
  await page.reload({ waitUntil: 'networkidle' });
  await reenter(page).catch(() => undefined);
  await page.waitForSelector('[data-modal="raidAlert"]', { timeout: 30_000 });
  await page.waitForTimeout(500);
  const alertActs = await page.$$eval('[data-modal="raidAlert"] button', (e) => e.map((b) => (b as HTMLElement).dataset.action).filter(Boolean).join(','));
  if (alertActs !== 'raidToFarm') bad(`알림 단추가 [${alertActs}]다 — [농지로 가기] 하나여야`); else ok('알림 단추는 [농지로 가기] 하나');
  await shot('alert');
  await page.click('[data-action="raidToFarm"]');
  await page.waitForSelector('.scr-building-farm', { timeout: 10_000 });
  await page.waitForTimeout(400);
  const farmActs = await page.$$eval('.scr-building-farm .cmd-panel button', (e) => e.map((b) => `${(b as HTMLElement).dataset.action}${(b as HTMLButtonElement).disabled ? ':off' : ''}`).join(','));
  if (farmActs !== 'raidOpen,openGuards') bad(`농지 바닥 판이 [${farmActs}]다`); else ok(`농지 바닥 판 [${farmActs}]`);
  // 농지에 있는 동안은 메인 알림이 안 뜬다
  if (await page.$('[data-modal="raidAlert"]')) bad('농지인데 도적떼 알림이 떠 있다');
  await shot('farm');

  step('3. 퇴치 화면 — 언어 × 방식');
  const heights = new Map<string, number>();
  for (const lang of LANGS) {
    await toFarm(lang);
    await page.click('[data-action="raidOpen"]');
    await page.waitForSelector('.scr-raid-prep', { timeout: 10_000 });
    await page.waitForTimeout(500);
    for (const mode of ['direct', 'auto'] as const) {
      if (mode === 'auto') { await page.click('[data-action="raidModeNext"]'); await page.waitForTimeout(450); }
      const m = await measure();
      const issues: string[] = [...m.over];
      if (m.name !== mode) issues.push(`방식 ${m.name}`);
      if (m.secs !== 'win,lose') issues.push(`보상 칸 [${m.secs}]`);
      if (mode === 'direct' ? m.winNone : !m.winNone) issues.push(`승리 보상 「없음」 ${m.winNone}`);
      if (mode === 'direct' ? m.expect !== '' : m.expect !== '1') issues.push(`승패 예상 「${m.expect}」(보초병 셋 대 도적 셋은 승리 예상)`);
      if (m.loss <= 0) issues.push(`패배 칸의 군량 ${m.loss}`);
      if (m.acts !== 'raidPrepFight,raidPrepBack') issues.push(`바닥 판 [${m.acts}]`);
      if (!m.inFrame) issues.push('바닥 판이 화면 밖');
      heights.set(`${lang}/${mode}`, m.mode);
      if (issues.length) bad(`${lang} ${mode} — ${issues.join(' / ')}`); else ok(`${lang} ${mode} — 넘침 없음 · 가운데 판 ${m.mode}px · 패배 시 −${m.loss}`);
      await shot(`prep-${mode}-${lang}`);
    }
    // 꺾쇠는 돌아 나온다 — [이전]으로 직접 전투
    await page.click('[data-action="raidModePrev"]');
    await page.waitForTimeout(450);
    if ((await page.getAttribute('[data-field="modeName"]', 'data-mode')) !== 'direct') bad(`${lang}: [이전]이 직접 전투로 안 돌아온다`);
  }
  const hs = new Set(heights.values());
  if (hs.size !== 1) bad(`가운데 판 높이가 언어 · 방식마다 다르다 ${JSON.stringify(Object.fromEntries(heights))}`);
  else ok(`가운데 판 높이 ${[...hs][0]}px — 언어 ${LANGS.length} × 방식 둘 같음`);

  step('4. AI 자동 — 이기는 판 · 지는 판');
  for (const [tag, g, bn, want] of [['auto-win', 3, 1, '1'], ['auto-lose', 1, 5, '0']] as const) {
    await seed(g, bn);
    const winsBefore = raidWinsOf((await getProfile(uid))!);
    await toFarm();
    await page.click('[data-action="raidOpen"]');
    await page.waitForSelector('.scr-raid-prep');
    await page.click('[data-action="raidModeNext"]');
    await page.waitForTimeout(450);
    const pre = await measure();
    if (pre.expect !== want) bad(`${tag}: 예상이 ${pre.expect}`);
    const won = await runAndBack(tag);
    const stored = (await getProfile(uid))!;
    const status = want === '1' ? 'won' : 'lost';
    const issues: string[] = [];
    if (won !== want) issues.push(`결과 ${won}`);
    if (stored.raid?.status !== status || stored.raid.auto !== true) issues.push(`저장 ${stored.raid?.status} auto=${stored.raid?.auto}`);
    if (want === '0' && (stored.raid?.loot ?? 0) !== pre.loss) issues.push(`약탈 ${stored.raid?.loot} ≠ 패배 칸 ${pre.loss}`);
    if (want === '1' && (stored.raid?.loot ?? 0) !== 0) issues.push(`이겼는데 약탈 ${stored.raid?.loot}`);
    if (raidWinsOf(stored) !== winsBefore + (want === '1' ? 1 : 0)) issues.push(`방어 횟수 ${winsBefore} → ${raidWinsOf(stored)}`);
    if (issues.length) bad(`${tag} — ${issues.join(' / ')}`);
    else ok(`${tag} — ${status} · 약탈 ${stored.raid?.loot ?? 0} · 방어 횟수 ${raidWinsOf(stored)} · 농지로, [도적단 퇴치] 꺼짐`);
  }

  step('5. 보초병 없음 — 묻고 항복하면 약탈');
  await seed(0, 3);
  await toFarm();
  await page.click('[data-action="raidOpen"]');
  await page.waitForSelector('.scr-raid-prep');
  await page.waitForTimeout(400);
  const lossShown = (await measure()).loss;
  // [취소]는 닫기만 한다
  await page.click('[data-action="raidPrepFight"]');
  await page.waitForSelector('[data-modal="raidNoGuards"]');
  await page.click('[data-action="raidAskCancel"]');
  await page.waitForSelector('[data-modal="raidNoGuards"]', { state: 'detached' });
  if ((await getProfile(uid))!.raid?.status !== 'pending') bad('[취소]인데 도적떼가 정산됐다');
  const won0 = await runAndBack('none', true);
  const s0 = (await getProfile(uid))!;
  if (won0 !== '0' || s0.raid?.status !== 'surrendered' || s0.raid.loot !== lossShown) bad(`항복 — 결과 ${won0} · ${s0.raid?.status} · 약탈 ${s0.raid?.loot}(표시 ${lossShown})`);
  else ok(`항복 — surrendered · 약탈 ${s0.raid.loot} · 농지로`);

  step('6. 메인 [토벌] → 농지 · 보초병 배치 화면');
  await seed(3, 3);
  await page.evaluate(() => localStorage.setItem('samchess.lang', 'ko'));
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('[data-action="loginOpen"], .scr-main', { timeout: 30_000 });
  if (await page.$('[data-action="loginOpen"]:not([disabled])')) await page.click('[data-action="loginOpen"]');
  // 알림은 닫을 수 없다 — [농지로 가기]로 한 번 지나 도시로 돌아오면 그날은 다시 안 선다. 그때 메인의 [토벌] 스티커가 농지로 간다
  await page.waitForSelector('[data-modal="raidAlert"] [data-action="raidToFarm"]', { timeout: 30_000 });
  await page.click('[data-action="raidToFarm"]');
  await page.waitForSelector('.scr-building-farm');
  await page.click('[data-action="home"]');
  await page.waitForSelector('.scr-main', { timeout: 10_000 });
  await page.waitForTimeout(800);
  if (await page.$('[data-modal="raidAlert"]')) bad('농지를 다녀왔는데 알림이 다시 섰다');
  await page.click('.scr-main .city-raid-btn[data-action="raidFight"]', { timeout: 5_000 });
  await page.waitForSelector('.scr-building-farm', { timeout: 10_000 });
  ok('[토벌] 스티커 → 농지');
  await page.click('[data-action="openGuards"]');
  await page.waitForSelector('[data-view="guards"] [data-field="guardLine"]');
  await page.waitForTimeout(300);
  const line = await page.evaluate(() => ({
    wins: Number(document.querySelector<HTMLElement>('[data-field="raidWins"]')?.dataset.n ?? -1),
    n: Number(document.querySelector<HTMLElement>('[data-field="guardLine"]')?.dataset.n ?? -1),
    state: document.querySelector<HTMLElement>('[data-field="guardLine"]')?.dataset.state ?? '',
  }));
  const acct = (await getProfile(uid))!;
  if (line.wins !== raidWinsOf(acct) || line.n !== 3) bad(`보초병 배치 위 줄 ${JSON.stringify(line)} — 계정 방어 횟수 ${raidWinsOf(acct)}`);
  else ok(`보초병 배치 위 줄 — 보초병 ${line.n} · ${line.state} · 방어 횟수 ${line.wins}`);
  await shot('guards');
  await page.click('[data-action="guardsBack"]');
  await page.waitForSelector('.scr-building-farm [data-action="raidOpen"]');

  if (errors.length) bad(`콘솔 오류 — ${errors.slice(0, 5).join(' | ')}`);
} catch (e) {
  bad(String(e));
  await page.screenshot({ path: `${SHOTS}/fail.png` }).catch(() => {});
} finally {
  await browser.close().catch(() => {});
  await pool.query('delete from profiles where uid = $1', [uid]).catch(() => {});
  await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${uid}`, {
    method: 'DELETE', headers: { apikey: SUPABASE_SECRET_KEY, Authorization: `Bearer ${SUPABASE_SECRET_KEY}` },
  });
  await pool.end().catch(() => {});
  console.log(failed ? `\n✗ ${failed}건` : '\n✓ 끝');
  process.exit(failed ? 1 : 0);
}
