/**
 * 태학 UX 확인 — 현황판 · 연구하기 · 취소 · 완료 축하 팝업 (GDD §5.12, 2026-09-22)
 *
 *   VW=760 VH=1200 SHOTS=<dir> node --experimental-strip-types --env-file=.env tools/academy_ux.ts
 *
 * 필요한 것: `npm run dev`(5173) · `npm run server-api`(8787). 개발용 지급(`SAMCHESS_DEV_GRANTS=1`)이
 * 켜져 있으면 「연구 즉시 완료」 단추로, 꺼져 있으면 서버 쪽에서 시작 시각을 당겨 끝낸다.
 *
 * 새 계정에는 태학도, 회복을 익힌 장수도 없어 「N명에게 일괄 적용」이 0명으로만 그려진다.
 * 그래서 **태학 Lv3 · 회복을 익힌 Lv4 장수 하나**를 서버 쪽에서 심고 돈다.
 *
 * 마지막 절은 **태학이 아닌 화면(메인)에서** 팝업이 뜨는가를 본다 — 끝나기 5초 전으로 당겨 두고
 * 새로고침 없이 기다린다. App의 「끝나는 순간에 한 번 더 정산」 시계가 안 돌면 여기서 걸린다.
 */
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { OFFICERS, TACTICS } from '@samchess/data';
import { ACADEMY_RESEARCH_MS, ACADEMY_RESET_GOLD, applyResetAcademy, newInstance } from '@samchess/meta';
import type { OfficerId, TacticId } from '@samchess/rules';
import { getProfile, saveProfileTrusted } from '../packages/server-api/src/profileStore.ts';
import { shotDir } from './shotDir.ts';

const BASE = 'http://localhost:5173';
const SUPABASE_URL = process.env['SUPABASE_URL']!;
const SUPABASE_SECRET_KEY = process.env['SUPABASE_SECRET_KEY']!;
const SHOTS = process.env['SHOTS'] ?? shotDir('academy_ux');   // 안 주면 OS 임시 폴더(저장소 맨 위에 쌓이지 않게)
const LANG = process.env['LANG_UI'] ?? '';

const fail = (m: string): never => { console.error(`✗ ${m}`); process.exit(1); };
const ok = (m: string) => console.log(`  ✓ ${m}`);
const step = (m: string) => console.log(`\n▶ ${m}`);
const T = (name: string): TacticId => TACTICS.find((t) => t.name === name)!.id as TacticId;

const email = `academy-ux-${randomUUID()}@samchess.test`;
const password = randomUUID();
const created = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
  method: 'POST',
  headers: { apikey: SUPABASE_SECRET_KEY, Authorization: `Bearer ${SUPABASE_SECRET_KEY}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ email, password, email_confirm: true }),
});
const uid = (await created.json() as { id: string }).id;

const browser = await chromium.launch();
const page = await browser.newPage({
  viewport: { width: Number(process.env['VW'] ?? 760), height: Number(process.env['VH'] ?? 1200) },
});
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(m.text()); });
page.on('response', (r) => { if (r.status() === 404 && new URL(r.url()).pathname !== '/profile') errors.push(`404 ${new URL(r.url()).pathname}`); });
const shot = (name: string) => page.screenshot({ path: `${SHOTS}/${name}.png` });

async function toAcademy(): Promise<void> {
  await page.waitForSelector('.scr-main', { timeout: 20_000 });
  // 도시 그림 층은 흘러가듯 움직여(`.scr-art`의 드리프트) Playwright가 「안정되지 않았다」로
  // 끝없이 기다린다 — 성문도 핫스팟도 강제로 누른다
  await page.click('.city-gate rect', { force: true });
  await page.waitForSelector('[data-place="academy"]');
  await page.click('[data-place="academy"]', { force: true });
  await page.waitForSelector('.scr-building-academy [data-field="status"]');
}
const current = () => page.getAttribute('[data-field="current"]', 'data-state');
/** 새로고침은 로그인 세션을 이어 주지 않는다 — 간판에서 [입장]부터 다시(저장된 세션이면 입력 칸 없이 들어간다) */
async function relogin(): Promise<void> {
  await page.click('[data-action="loginOpen"]');
  await page.waitForSelector('[data-field="email"], .scr-main', { timeout: 20_000 });
  if (await page.$('[data-field="email"]')) {
    await page.fill('[data-field="email"]', email);
    await page.fill('[data-field="password"]', password);
    await page.click('[data-action="enter"]');
  }
  await page.waitForSelector('#frame:not([data-sky]):not([data-arrive]) .scr-main', { timeout: 30_000 });
}
/** [연구하기] 화면(2026-12-12 — 팝업이 아니라 화면의 둘째 모습) */
const RS = '[data-field="research"]';
/**
 * [연구 시작] → 확인 팝업 → [확인]. 팝업 — 무엇으로 업그레이드(1.2배) / 다른 둘은 못 한다 / 장터에서 초기화 / ⏳ 10분(첫 줄과 같은 크기,
 * 즉시면 「즉시 완료」 — 2026-12-14 기획자, 단추의 「(즉시 완료)」를 옮겼다). 단추에는 시간도 즉시도 안 적는다 (2026-12-13 기획자)
 */
async function startResearch(): Promise<void> {
  const instant = await page.getAttribute('[data-action="startResearch"]', 'data-instant') === '1';
  await page.click('[data-action="startResearch"]');
  await page.waitForSelector('[data-modal="academyStart"] .acd-start-info[data-all-lang="1"]');
  const info = await page.$eval('[data-modal="academyStart"] .acd-start-info', (el) => {
    const kids = [...el.children].map((c) => c.getAttribute('data-field'));
    const size = (f: string) => parseFloat(getComputedStyle(el.querySelector(`[data-field="${f}"]`)!).fontSize);
    const time = el.querySelector('[data-field="startTime"]');
    return { kids, ratio: size('startWhat') / size('startOnly'), timeSame: !time || size('startTime') === size('startWhat'),
      timeText: time?.textContent ?? '', timer: !!el.closest('.modal')!.querySelector('.acd-timer'), timeInstant: time?.getAttribute('data-instant') ?? '',
      label: document.querySelector('[data-action="startResearch"] .lbl')?.textContent ?? '',
      h: el.closest('.modal')!.getBoundingClientRect().height };
  });
  const want = 'startWhat,startOnly,startReset,startTime';
  if (info.kids.join() !== want) fail(`시작 팝업 줄 — ${info.kids}`);
  if (Math.abs(info.ratio - 1.2) > .02) fail(`첫 줄이 1.2배가 아니다 — ${info.ratio.toFixed(3)}`);
  if (!info.timer) fail('시작 팝업에 모래시계가 없다');
  if ((info.timeInstant === '1') !== instant) fail(`시간 줄의 즉시 표시 ${info.timeInstant} — 단추는 즉시 ${instant}`);
  if (/\(/.test(info.label)) fail(`[연구 시작] 단추에 괄호 글이 붙었다 — ${info.label}`);
  if (!info.timeSame) fail('시간 줄이 첫 줄과 크기가 다르다');
  console.log(`  · 시작 팝업 높이 ${info.h.toFixed(1)}px (${instant ? `즉시 「${info.timeText}」` : `기다림 「${info.timeText}」`}) · 첫 줄 ×${info.ratio.toFixed(2)}`);
  await shot(instant ? 'acd-start-confirm-instant' : 'acd-start-confirm');
  await page.click('[data-modal="academyStart"] [data-action="startYes"]');
}
/** 맨 위 두루마리를 그 주제로 — 오른쪽 겹 꺾쇠로 넘긴다(맨 위 장 = 고른 주제) */
async function pickTopic(id: string): Promise<void> {
  for (let k = 0; k < 3; k++) {
    if (await page.getAttribute(RS, 'data-picked') === id) return;
    await page.click(`${RS} [data-action="deckNext"]`);
  }
  if (await page.getAttribute(RS, 'data-picked') !== id) fail(`두루마리를 넘겨도 ${id}가 안 나온다`);
}

try {
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.evaluate(() => localStorage.clear());
  if (LANG) await page.evaluate((l) => localStorage.setItem('samchess.lang', l), LANG);
  await page.reload({ waitUntil: 'networkidle' });
  await page.click('[data-action="loginOpen"]');
  await page.waitForSelector('[data-modal="login"]', { timeout: 10_000 });
  await page.fill('[data-field="email"]', email);
  await page.fill('[data-field="password"]', password);
  await page.click('[data-action="enter"]');
  await page.waitForSelector('.scr-new, .scr-main', { timeout: 20_000 });
  if (await page.$('.scr-new')) {
    await page.fill('.scr-new .newgame-form input', `태학실험-${randomUUID().slice(0, 4)}`);
    await page.click('.scr-new .newgame-form .btn.primary');
    // 가입 오프닝(대사 · 장수 W 대형, 약 14초)을 지나야 메인이다 — 끝의 [성 안으로 들어가기]
    await page.click('[data-action="openingEnter"]', { timeout: 40_000 });
    await page.waitForSelector('#frame:not([data-arrive]) .scr-main', { timeout: 10_000 }); // 메인이 자리 잡는 1초 연출이 끝난 뒤
    await page.waitForSelector('.scr-main', { timeout: 20_000 });
  }

  step('태학 Lv3 · 회복을 익힌 Lv4 장수 하나를 심는다');
  const stored = (await getProfile(uid))!;
  const who = OFFICERS.find((o) => o.grade === 'B')!.id as OfficerId;
  const inst = {
    ...newInstance(who), level: 4,
    growth: [
      { stat: 'hp' as const, tactics: [T('증폭')] },
      { stat: 'hp' as const, tactics: [T('반감')] },
      { stat: 'hp' as const, tactics: [T('회복')] },
    ],
  };
  await saveProfileTrusted(uid, {
    ...stored, cityLevel: 5, buildings: { ...stored.buildings, academy: 3 },
    roster: { ...stored.roster, [who]: inst },
  });
  await page.reload({ waitUntil: 'networkidle' });
  await relogin();
  await toAcademy();
  await shot('acd-01-home');
  const lvText = await page.getAttribute('[data-field="level"] .bld-lv', 'data-level');   // 건물 레벨은 배지 그림(2026-11-19)
  if (!lvText?.includes('3')) fail(`태학 레벨이 안 보인다 — ${lvText}`);
  if (await current() !== 'idle') fail('연구 중이 아닌데 「없음」이 아니다');
  if (await page.$('[data-field="researched"] .acd-chip')) fail('연구한 적이 없는데 칩이 있다');
  if (!await page.$('[data-action="openResearch"].primary:not([disabled])')) fail('[연구하기]가 옥색 목판이 아니다');
  // [완료된 연구] 단추는 걷었다(2026-10-23) — 끝낸 연구는 현황판 엠블럼을 눌러 본다
  if (await page.$('[data-action="openDone"]')) fail('[완료된 연구] 단추가 남아 있다');
  ok(`${lvText} · 연구된 책략 없음 · 연구 중 없음 · 바닥에는 [연구하기]뿐`);

  step('[연구하기] — 위 판(현황판 첫 줄) · 「[Lv1] 연구하기 … [엠블럼]」 · 포갠 두루마리 셋 · MP 변화 · 바뀐 곳');
  await page.click('[data-action="openResearch"]');
  await page.waitForSelector(`${RS} .acd-deck-sizer[data-all-lang="1"]`, { state: 'attached' });
  await shot('acd-02-pick');
  if (await page.$('[data-modal="academyPick"]')) fail('[연구하기]가 팝업으로 떴다 — 화면이어야 한다');
  if (await page.getAttribute(RS, 'data-level') !== '1') fail('Lv1이 아닌 레벨이 열렸다');
  if (await page.getAttribute(`${RS} .acd-rs-lv`, 'data-level') !== '1') fail('제목 줄의 레벨 배지가 Lv1이 아니다');
  if (!await page.$('.acd-status-top [data-field="researched"]') || await page.$('.acd-status-top [data-field="current"]')) fail('위 판이 현황판의 첫 줄만이 아니다');
  const topics = await page.$$eval(`${RS} .acd-deck-sizer .acd-topic`, (els) => els.map((e) => (e as HTMLElement).dataset.tactic));
  if (topics.join(',') !== 'jeung-pok-plus,ban-gam-plus,gong-po-plus') fail(`Lv1 주제 셋이 아니다 — ${topics}`);
  // 들어오면 첫째 주제가 맨 위 · 제목 줄 오른쪽 엠블럼도 그것
  if (await page.getAttribute(RS, 'data-picked') !== 'jeung-pok-plus') fail('처음에 첫째 주제가 골라져 있지 않다');
  if (!await page.$(`${RS} .acd-rs-emblem[data-tactic="jeung-pok-plus"]`)) fail('제목 줄 엠블럼이 증폭+가 아니다');
  const amp = `${RS} .acd-sheet[data-depth="0"][data-tactic="jeung-pok-plus"]`;
  const ampMp = await page.textContent(`${amp} .acd-mp`);
  if (!ampMp?.includes('1') || !ampMp.includes('→') || !ampMp.includes('2')) fail(`MP 변화가 안 보인다 — ${ampMp}`);
  if (await page.$(`${RS} .acd-school, ${RS} .lv-check`)) fail('학파 표식 · 체크 나무판이 남아 있다');
  const oldNew = [await page.textContent(`${amp} .acd-old`), await page.textContent(`${amp} .acd-new`)];
  if (oldNew.join('>') !== '1>2') fail(`바뀐 곳이 「1 → 2」가 아니다 — ${oldNew}`);
  // 겹 꺾쇠 — 오른쪽은 다음 장, 왼쪽은 거꾸로. 맨 위 장이 곧 고른 주제
  await page.click(`${RS} [data-action="deckNext"]`);
  if (await page.getAttribute(RS, 'data-picked') !== 'ban-gam-plus') fail('오른쪽 꺾쇠가 둘째 주제로 안 넘긴다');
  await page.click(`${RS} [data-action="deckPrev"]`);
  await page.click(`${RS} [data-action="deckPrev"]`);
  if (await page.getAttribute(RS, 'data-picked') !== 'gong-po-plus') fail('왼쪽 꺾쇠가 거꾸로 안 돈다');
  if (!await page.$(`${RS} .acd-rs-emblem[data-tactic="gong-po-plus"]`)) fail('넘겨도 제목 줄 엠블럼이 안 따라온다');
  await pickTopic('jeung-pok-plus');
  if (!await page.$('.acd-rs-cmd.cmd-std[data-n="2"] [data-action="startResearch"]:not([disabled]) ~ [data-action="closePick"]')) fail('바닥 판이 [연구 시작] · [뒤로 가기]가 아니다');
  ok(`Lv1 · 셋 · 처음은 증폭+ · ${ampMp} · ~~1~~2 · 꺾쇠 앞뒤 · 바닥 판 둘`);
  {
    // 엠블럼은 제목 줄 오른쪽 끝 · 배지는 제목 글 왼쪽 · 두루마리 높이는 열 언어의 가장 큰 값으로 박혔다 · 모래시계 그림이 **실제로 읽혔다**
    const lay = await page.evaluate(() => {
      const box = (sel: string) => document.querySelector(sel)!.getBoundingClientRect();
      const head = box('.acd-rs-head');
      const emb = box('.acd-rs-emblem');
      const lv = box('.acd-rs-lv');
      const ttl = box('.acd-rs-ttl');
      const sizer = document.querySelector('.acd-deck-sizer') as HTMLElement;
      return {
        embOff: Math.abs(head.right - emb.right), lvLeft: lv.right <= ttl.left + 1,
        fixed: sizer.style.minHeight,
      };
    });
    if (lay.embOff > 2) fail(`엠블럼이 제목 줄 오른쪽 끝이 아니다 — ${lay.embOff}px`);
    if (!lay.lvLeft) fail('레벨 배지가 「연구하기」 왼쪽이 아니다');
    if (!lay.fixed) fail('두루마리 높이가 열 언어로 안 박혔다');
    ok(`엠블럼 오른쪽(${lay.embOff.toFixed(1)}px) · 배지 왼쪽 · 두루마리 ${lay.fixed}`);
  }

  step('증폭+(맨 위) → [연구 시작] → 현황판에 「연구 중」');
  await shot('acd-03-picked');
  const startLabel = await page.textContent('[data-action="startResearch"]');
  if (startLabel?.includes('1')) fail(`[연구 시작] 단추에 시간이 남아 있다 — ${startLabel}`);
  if (await page.$('[data-action="startResearch"] .acd-timer')) fail('[연구 시작]에 모래시계가 남아 있다');
  if (await page.getAttribute('[data-action="startResearch"]', 'data-instant') === '1') fail('처음 연구가 즉시로 나왔다');
  await startResearch();
  await page.waitForSelector(RS, { state: 'detached', timeout: 10_000 });
  await page.waitForFunction(() => document.querySelector('[data-field="current"]')?.getAttribute('data-state') === 'researching');
  const cur = await page.textContent('[data-field="current"]');
  await shot('acd-04-researching');
  ok(`「${startLabel}」 → 연구 중 — "${cur}"`);
  if ((await getProfile(uid))!.academy?.research?.tactic !== 'jeung-pok-plus') fail('서버에 연구가 안 남았다');
  // 연구 중에는 [연구하기] 자리가 붉은 [연구 취소]다 · 현황판의 작은 [취소]와 안내문은 없다 (2026-09-22 지정)
  if (await page.$('[data-action="openResearch"]')) fail('연구 중인데 [연구하기]가 남아 있다');
  if (!await page.$('.acd-home [data-action="cancelResearch"].acd-cancel-research')) fail('바닥 판에 [연구 취소]가 없다');
  if (await page.$('.acd-status [data-action="cancelResearch"]')) fail('현황판에 작은 [취소]가 남아 있다');
  if (await page.$('.stw[data-say="researchBlocked"] [data-field="guideText"]')) fail('연구 중 안내문이 남아 있다');
  const cancelArt = await page.$eval('.acd-home [data-action="cancelResearch"]', (e) => getComputedStyle(e).borderImageSource);
  if (!cancelArt.includes('btn-forcedcancel')) fail(`[연구 취소]가 붉은 목판이 아니다 — ${cancelArt}`);
  ok(`서버의 research가 증폭+ · 바닥 판은 붉은 [연구 취소](${await page.textContent('.acd-home [data-action="cancelResearch"]')}) · 현황판 [취소]·안내문 없음`);

  step('취소 → 「없음」으로 돌아간다');
  await page.click('[data-action="cancelResearch"]');
  await page.waitForSelector('[data-modal="academyCancel"]');
  await page.waitForSelector('[data-modal="academyCancel"] .acd-cancel-body[data-all-lang="1"]');
  await shot('acd-cancel-confirm');
  console.log(`  · 취소 팝업 높이 ${await page.$eval('[data-modal="academyCancel"] .modal', (e) => e.getBoundingClientRect().height.toFixed(1))}px`);
  {
    const c = await page.$eval('[data-modal="academyCancel"]', (m) => {
      const acts = [...m.querySelectorAll('.frg-confirm-acts .btn')].map((b) => b.getAttribute('data-action'));
      const yes = m.querySelector('[data-action="confirmCancel"]')!;
      const box = m.querySelector('.modal')!.getBoundingClientRect().width;
      return { acts, art: getComputedStyle(yes).borderImageSource, ratio: box / document.querySelector('#frame')!.getBoundingClientRect().width,
        lines: (m.querySelector('.acd-cancel-body')!.textContent ?? '').split('\n').length };
    });
    if (c.acts.join() !== 'keepResearch,confirmCancel') fail(`취소 팝업 단추 순서 — ${c.acts}`);
    if (!c.art.includes('btn-forcedcancel')) fail(`취소 팝업 [확인]이 붉은 두루마리가 아니다 — ${c.art}`);
    if (Math.abs(c.ratio - .8) > .03) fail(`취소 팝업 폭이 화면의 80%가 아니다 — ${c.ratio.toFixed(3)}`);
    if (c.lines !== 2) fail(`취소 안내가 두 줄이 아니다 — ${c.lines}`);
    ok(`취소 팝업: [뒤로 가기] 위 · 붉은 [확인] 아래 · 폭 ${(c.ratio * 100).toFixed(1)}% · 안내 두 줄`);
  }
  await page.click('[data-action="confirmCancel"]');
  await page.waitForFunction(() => document.querySelector('[data-field="current"]')?.getAttribute('data-state') === 'idle');
  if ((await getProfile(uid))!.academy?.research) fail('취소했는데 서버에 연구가 남아 있다');
  ok('취소 — 화면·서버 둘 다 비었다');

  step('다시 증폭+ → 끝낸다 → 축하 팝업');
  await page.click('[data-action="openResearch"]');
  await pickTopic('jeung-pok-plus');
  await startResearch();
  await page.waitForFunction(() => document.querySelector('[data-field="current"]')?.getAttribute('data-state') === 'researching');
  {
    // 태학에는 개발용 [연구 즉시 완료]가 없다(2026-12-03 기획자 — 걷었다) — 서버 쪽에서 시작 시각을 당기고 새로고침한다. 새로고침은 **메인**에
    // 내려놓는다 — 메인에서는 축하가 **안 뜨고** 학사가 부른다. 태학에 들어가야 축하가 뜬다(2026-12-13 기획자 — 대장간과 같은 걸음)
    if (await page.$('[data-dev="finishResearch"]')) fail('태학에 개발용 [연구 즉시 완료]가 다시 보인다');
    const p = (await getProfile(uid))!;
    await saveProfileTrusted(uid, { ...p, academy: { ...p.academy!, research: { ...p.academy!.research!, startedAt: Date.now() - ACADEMY_RESEARCH_MS } } });
    await page.reload({ waitUntil: 'networkidle' });
    await relogin();
  }
  await page.waitForSelector('.stw[data-say="academyReady"]', { timeout: 15_000 }).catch(() => fail('메인에서 학사가 안 불렀다'));
  if (await page.$('.cel-back')) fail('메인에서 축하가 떴다 — 태학에서만 떠야 한다');
  if (await page.getAttribute('[data-field="academyTimer"]', 'data-academy') !== 'done') fail('메인 알림이 [연구 완료]가 아니다');
  await page.waitForTimeout(1_500);
  await shot('acd-05z-call');
  ok('메인 — 축하 없이 학사의 부름 · 알림 [태학 · 연구 완료]');
  await page.click('[data-action="academyGo"]');
  await page.waitForSelector('.scr-building-academy', { timeout: 15_000 });
  // 도입부(북두칠성, 2026-11-22) — 모으는 5초 동안은 태학 장면이다. 빛줄이 반쯤 이어진 때를 한 장
  // 실제 시계로 기다리면 사진이 늦게 찍혀 무대가 나온다 — 장면의 움직임을 3.9초(번지는 한가운데)에 세워 찍고 다시 돌린다(무대가 열리는 시각은 그대로 5초)
  await page.waitForSelector('.cel-back[data-phase="charge"][data-intro="academy"]', { timeout: 15_000 });
  await page.evaluate(() => document.querySelector('.cin-academy')!.getAnimations({ subtree: true }).forEach((a) => { a.pause(); a.currentTime = 3_900; }));
  await shot('acd-05a-intro');
  await page.evaluate(() => document.querySelector('.cin-academy')?.getAnimations({ subtree: true }).forEach((a) => a.play()));
  await page.waitForSelector('[data-modal="academyNotice"]', { timeout: 15_000 });
  await shot('acd-05-notice');
  {
    // 아래는 붓선 한 줄 「Lv1 증폭+」뿐 — 옥색 획 · 태학 화면의 명조(대장간 · 강화 완료와 같은 글꼴)
    const n = await page.$eval('[data-modal="academyNotice"]', (m) => {
      const row = m.querySelector<HTMLElement>('[data-field="doneItem"]')!;
      return { text: row.textContent, level: row.dataset.level, stroke: getComputedStyle(row, '::before').borderImageSource,
        rows: m.querySelectorAll('.cel > :not(.cel-stage):not(.cel-ttl):not(.cel-tap)').length,
        font: getComputedStyle(m.querySelector('.cel-ttl')!).fontFamily, screenFont: getComputedStyle(document.querySelector('.scr-building-academy')!).fontFamily,
        art: m.querySelector<HTMLImageElement>('.cel-art-img')!.getAttribute('src') };
    });
    if (!LANG && n.text !== 'Lv1 증폭+') fail(`붓선 줄 글 — ${n.text}`);
    if (n.level !== '1' || !n.stroke.includes('era-stroke-b-5')) fail(`Lv1 붓선이 옥색이 아니다 — ${n.level} ${n.stroke}`);
    if (n.rows !== 1) fail(`붓선 줄 밖의 줄이 남았다 — ${n.rows}`);
    if (n.font !== n.screenFont) fail(`축하 글꼴이 태학 화면과 다르다 — ${n.font} / ${n.screenFont}`);
    if (n.art !== 'ui/scroll.png') fail(`두루마리 그림 — ${n.art}`);
    ok(`축하 — 「${n.text}」 옥색 붓선 한 줄 · 글꼴 ${n.font.split(',')[0]} · ${n.art}`);
  }
  await page.waitForTimeout(1_500);   // 축하 화면(`Celebrate`)의 섬광 · 엠블럼 쾅이 끝난 뒤
  await shot('academy-notice');
  {
    // 엠블럼이 두루마리 종이 안에 다 든다(종이 = 그림의 x 16~85% · y 11~89%)
    const r = await page.$eval('[data-modal="academyNotice"]', (m) => {
      const a = m.querySelector('.cel-art-img')!.getBoundingClientRect();
      const e = m.querySelector('.acd-cel-emblem')!.getBoundingClientRect();
      // object-fit: contain — 그림 500×360이 상자 안에 실제로 그려진 자리
      const k = Math.min(a.width / 500, a.height / 360); const w = 500 * k, h = 360 * k;
      const x0 = a.left + (a.width - w) / 2, y0 = a.top + (a.height - h) / 2;
      return { inX: e.left >= x0 + w * .16 && e.right <= x0 + w * .85, inY: e.top >= y0 + h * .11 && e.bottom <= y0 + h * .89 };
    });
    if (!r.inX || !r.inY) fail(`엠블럼이 두루마리 종이 밖으로 나간다 — ${JSON.stringify(r)}`);
    ok('엠블럼이 두루마리 종이 안');
  }
  await page.click('[data-action="academyNoticeOk"]');
  await page.waitForSelector('[data-modal="academyNotice"]', { state: 'detached', timeout: 10_000 });
  const server2 = (await getProfile(uid))!;
  if (server2.academy?.notice?.length) fail('[확인]했는데 서버의 notice가 남았다');
  if (!server2.academy?.done.some((d) => d.tactic === 'jeung-pok-plus')) fail('서버의 done에 증폭+가 없다');
  if (!await page.$('.scr-building-academy')) await toAcademy();
  if (!await page.$('[data-field="researched"] .acd-chip[data-tactic="jeung-pok-plus"]')) fail('현황판에 증폭+ 칩이 없다');
  ok('확인 → 서버 notice 비움 · done에 증폭+ · 현황판 칩');

  step('현황판 엠블럼 → 끝낸 연구 한 장 (2026-10-23 — 옛 [완료된 연구] 판)');
  await page.click('[data-field="researched"] [data-action="peekDone"][data-tactic="jeung-pok-plus"]');
  await page.waitForSelector('[data-modal="academyDone"] .acd-peek[data-tactic="jeung-pok-plus"] .acd-new');
  if (!await page.$('[data-modal="academyDone"] .acd-peek.tac-scroll [data-field="cond"]')) fail('엠블럼 두루마리에 발동 조건 줄이 없다');
  await page.waitForSelector('.scr-building-academy', { state: 'visible' });
  await page.waitForTimeout(1500);   // 로딩 장면이 걷힌 뒤 찍는다
  await shot('acd-06-done');
  {
    // 두루마리만(나무 판 없이) 현황판 **바로 아래**에 — 위로 겹치지 않고 멀리 떨어지지도 않는다
    if (await page.$('[data-modal="academyDone"] .place-panel')) fail('끝낸 연구가 나무 판째 떴다 — 두루마리만이어야 한다');
    const status = await page.$eval('[data-field="status"]', (e) => e.getBoundingClientRect().bottom);
    const peek = await page.$eval('[data-modal="academyDone"] .acd-peek', (e) => e.getBoundingClientRect().top);
    const gap = peek - status;
    if (gap < 0 || gap > 40) fail(`두루마리가 현황판 바로 아래가 아니다 — 간격 ${gap.toFixed(1)}px`);
    if (await page.$('[data-modal="academyDone"] .acd-school')) fail('두루마리에 학파 표식이 남아 있다');
    await page.click('[data-modal="academyDone"] [data-action="closeDone"]');
    await page.waitForSelector('[data-modal="academyDone"]', { state: 'detached', timeout: 3_000 })
      .catch(() => fail('체크를 눌렀는데 두루마리가 안 접힌다'));
    ok(`증폭+ 한 장 — 현황판 아래 ${gap.toFixed(1)}px · MP 변화 · 바뀐 곳 · 체크로 접힌다`);
  }

  step('다음은 Lv2 — 제목이 따라온다');
  await page.click('[data-action="openResearch"]');
  await page.waitForSelector(`${RS}[data-level="2"]`);
  const t2 = await page.$$eval(`${RS} .acd-deck-sizer .acd-topic`, (els) => els.map((e) => (e as HTMLElement).dataset.tactic));
  if (t2.join(',') !== 'hoe-bok-plus,gyeol-gye-plus,chim-muk-plus') fail(`Lv2 주제 셋이 아니다 — ${t2}`);
  await shot('acd-07-pick-lv2');
  if (await page.getAttribute(`${RS} .acd-rs-lv`, 'data-level') !== '2') fail('제목 줄 배지가 Lv2를 안 따라온다');
  ok('[Lv2] 연구하기 · 회복+ · 결계+ · 침묵+');

  step('메인에서 기다리면 학사가 부른다(축하는 안 뜬다) → 태학에 들어가면 축하 — 새로고침 없이 (끝나기 25초 전으로 당긴다)');
  await pickTopic('hoe-bok-plus');
  await startResearch();
  await page.waitForFunction(() => document.querySelector('[data-field="current"]')?.getAttribute('data-state') === 'researching');
  {
    const p = (await getProfile(uid))!;
    // 메인의 알림 묶음 순서도 함께 본다 — 대장간 연구를 하나 걸어 둔다(도적단 · 태학 · 대장간 순, 2026-12-13 기획자)
    await saveProfileTrusted(uid, { ...p,
      academy: { ...p.academy!, research: { ...p.academy!.research!, startedAt: Date.now() - ACADEMY_RESEARCH_MS + 25_000 } },
      forge: { done: [], ...p.forge, research: { level: 1, items: ['dae-gam-do'], startedAt: Date.now() } } });
  }
  await page.reload({ waitUntil: 'networkidle' });
  await relogin();
  if (await page.$('[data-modal="academyNotice"]')) fail('아직 안 끝났는데 팝업이 떴다');
  {
    await page.waitForSelector('.city-alerts [data-field="academyTimer"]', { timeout: 5_000 }).catch(async (e) => { await shot('acd-07-fail'); throw e; });
    const order = await page.$$eval('.city-alerts > *', (els) => els.map((e) => e.getAttribute('data-field')));
    const left = await page.textContent('[data-field="academyLeft"]');
    await shot('acd-07-main-timer');
    if (order.join() !== 'academyTimer,forgeTimer') fail(`메인 알림 순서 — ${order}`);
    if (!/^0:[0-2]\d$/.test(left ?? '')) fail(`태학 남은 시간 — ${left}`);
    ok(`메인 알림 [태학 ${left}] → [대장간] 순`);
    // 누르면 한 걸음씩 — 산 너머로 돌고 → 태학 자리가 반짝이고 → 태학에 들어간다 (2026-12-13 기획자)
    if (!LANG && await page.textContent('[data-field="academyTimer"] .lbl') !== '태학') fail('알림 이름이 「태학」이 아니다');
    await page.click('[data-action="academyTimer"]');
    await page.waitForSelector('.city-hot[data-place="academy"][data-guide="1"]', { timeout: 3_000 });
    await page.waitForSelector('.scr-building-academy', { timeout: 15_000 });
    ok('[태학] → 산 너머 · 태학 자리 반짝임 → 태학');
    // 태학 밖(메인)에서 끝나면 학사가 부르는가를 보는 절이다 — 머리의 [도시로]로 다시 나간다
    await page.click('[data-action="home"]');
    await page.waitForSelector('.scr-main', { timeout: 10_000 });
  }
  await page.waitForSelector('.stw[data-say="academyReady"]', { timeout: 40_000 }).catch(() => fail('메인에서 끝났는데 학사가 안 불렀다'));
  await page.waitForTimeout(1_200);
  if (await page.$('.cel-back')) fail('메인에서 축하가 떴다 — 태학에서만 떠야 한다');
  await shot('acd-08-call-main');
  ok('메인에서 끝남 → 학사의 부름(축하 없음)');
  await page.click('[data-action="academyGo"]');
  await page.waitForSelector('[data-modal="academyNotice"] [data-tactic="hoe-bok-plus"]', { timeout: 40_000 });
  if (!await page.$('.scr-building-academy')) fail('축하가 태학이 아닌 곳에서 떴다');
  if (await page.getAttribute('[data-modal="academyNotice"] [data-field="doneItem"]', 'data-level') !== '2') fail('Lv2 붓선 줄이 아니다');
  await page.waitForTimeout(1_500);
  await shot('acd-08-notice-academy');
  ok('태학에 들어가자 회복+ 축하 · Lv2(쪽빛) 붓선');
  await page.click('[data-action="academyNoticeOk"]');
  await page.waitForSelector('[data-modal="academyNotice"]', { state: 'detached', timeout: 10_000 });

  step('되돌리기(둔갑천서 같은 아이템) 뒤 — Lv1부터 · 끝냈던 레벨(둘)까지는 기다림 없이, 그 위는 10분');
  {
    // 상점 칸이 아직 없어 서버의 같은 규칙(`applyResetAcademy`)을 직접 부른다 — `POST /academy/reset`이 부르는 그 함수
    const p = (await getProfile(uid))!;
    await saveProfileTrusted(uid, applyResetAcademy({ ...p, gold: Math.max(p.gold, ACADEMY_RESET_GOLD) }, Date.now()));
  }
  await page.reload({ waitUntil: 'networkidle' });
  await relogin();
  await toAcademy();
  if (await page.$('[data-field="researched"] .acd-chip')) fail('되돌렸는데 칩이 남아 있다');
  await page.click('[data-action="openResearch"]');
  await page.waitForSelector(`${RS}[data-level="1"]`);
  const instantLabel = await page.textContent('[data-action="startResearch"]');
  if (await page.getAttribute('[data-action="startResearch"]', 'data-instant') !== '1') fail('되돌린 뒤 Lv1이 즉시가 아니다');
  await shot('acd-09-pick-instant');
  await pickTopic('ban-gam-plus');
  await startResearch();
  await page.waitForSelector('[data-modal="academyNotice"] [data-tactic="ban-gam-plus"]', { timeout: 10_000 });
  if (await current() !== 'idle') fail('즉시 연구인데 「연구 중」이 됐다');
  ok(`「${instantLabel}」 → 곧바로 축하 팝업 · 연구 중 아님`);
  await page.click('[data-action="academyNoticeOk"]');
  await page.waitForSelector('[data-modal="academyNotice"]', { state: 'detached', timeout: 10_000 });
  if (!await page.$('[data-field="researched"] .acd-chip[data-tactic="ban-gam-plus"]')) fail('반감+ 칩이 없다');
  ok('반감+ 칩 — 다음은 Lv2부터 다시');
  // 되돌리기 전에 끝낸 것은 Lv1·Lv2 둘 — Lv2도 즉시, Lv3(태학 Lv3이지만 안 해 봤다)은 10분
  await page.click('[data-action="openResearch"]');
  await page.waitForSelector(`${RS}[data-level="2"]`);
  if (await page.getAttribute('[data-action="startResearch"]', 'data-instant') !== '1') fail('끝냈던 Lv2인데 즉시가 아니다');
  await pickTopic('chim-muk-plus');
  await startResearch();
  await page.waitForSelector('[data-modal="academyNotice"] [data-tactic="chim-muk-plus"]', { timeout: 10_000 });
  await page.click('[data-action="academyNoticeOk"]');
  await page.waitForSelector('[data-modal="academyNotice"]', { state: 'detached', timeout: 10_000 });
  await page.click('[data-action="openResearch"]');
  await page.waitForSelector(`${RS}[data-level="3"]`);
  if (await page.getAttribute('[data-action="startResearch"]', 'data-instant') === '1') fail('안 해 본 Lv3인데 즉시다');
  await shot('acd-10-pick-lv3-wait');
  await page.click('[data-action="closePick"]');
  ok('Lv2 즉시 · 안 해 본 Lv3은 기다림');

  if (errors.length) fail(`콘솔 오류 — ${errors.join(' | ')}`);
  console.log('\n✓ 태학 UX 한 바퀴 완주');
} finally {
  await browser.close();
  await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${uid}`, {
    method: 'DELETE', headers: { apikey: SUPABASE_SECRET_KEY, Authorization: `Bearer ${SUPABASE_SECRET_KEY}` },
  });
}
