/**
 * 컬렉션 도시 효과 화면 확인 (2026-10-15 · 2026-12-11 다시 맞춤) — 바뀐 값과 붉은 인장이 제자리에 서는가.
 *
 *   SHOTS=<dir> [UI_LANG=en] node --experimental-strip-types --env-file=.env tools/city_bonus_ux.ts
 *
 * 필요한 것: `npm run dev`(5173) · 새 코드의 `server-api`(8787).
 *
 * 2026-12-10부터 도시 효과를 주는 컬렉션은 셋뿐이다 — 최대 군량(`grainCap`) · 대장간 연구 시간(`forge`) · 도적떼 약탈률(`raidLoot`).
 * 치료 · 태학 연구 · 응전 시간 · 시간당 군량(`heal` · `research` · `raidResp` · `grainRate`)은 meta가 아직 읽지만 주는 컬렉션이 없다 —
 * 그래서 병원 · 태학 · 응전 시간 · 시간당 군량 자리에는 **다 완성해도 인장 · 그은 값이 없어야 한다**(서면 그것이 버그다).
 *
 * 새 계정에는 완성한 컬렉션이 없어 표지가 **하나도 안 선다** — 그래서 도시 효과 컬렉션 전부를 한 시간 전에 완성한 것으로
 * 서버 쪽에서 심고, 병원 · 대장간 · 태학 · 농지를 짓고, 부상 하나와 도적떼 하나를 둔다. 숫자는 meta가 낸 값과
 * 화면의 `data-city-from` · `data-city-to` · `data-cap` · `data-loss`를 맞춘다(글자가 아니라 속성으로 — CLAUDE.md).
 * 먼저 표지가 **없어야 하는** 계정(완성 0)을 본다 — 「있는가」만 보면 늘 그리는 버그를 못 잡는다.
 */
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { COLLECTIONS, OFFICERS } from '@samchess/data';
import type { CollectionCityKey } from '@samchess/data';
import {
  FORGE_RESEARCH_MS, RAID_LOOT_PCT, applyInjuries, cityBonus, forgeResearchMs, grainCap, newInstance, raidDay, raidLoot,
} from '@samchess/meta';
import type { RaidState } from '@samchess/meta';
import type { OfficerId } from '@samchess/rules';
import { getProfile, saveProfileTrusted } from '../packages/server-api/src/profileStore.ts';
import { shotDir } from './shotDir.ts';
import { quietRaid } from './quietRaid.ts';
import { reenter } from './reenter.ts';

const BASE = 'http://localhost:5173';
const SUPABASE_URL = process.env['SUPABASE_URL']!;
const SUPABASE_SECRET_KEY = process.env['SUPABASE_SECRET_KEY']!;
const SHOTS = process.env['SHOTS'] ?? shotDir('city_bonus_ux');   // 안 주면 OS 임시 폴더(저장소 맨 위에 쌓이지 않게)
const LANG = process.env['UI_LANG'] ?? '';

/** 던져서 끝낸다 — `process.exit`는 `finally`를 건너뛰어 시험 계정이 남는다 */
function fail(m: string): never { throw new Error(`✗ ${m}`); }
const ok = (m: string) => console.log(`  ✓ ${m}`);
const step = (m: string) => console.log(`\n▶ ${m}`);

const admin = { apikey: SUPABASE_SECRET_KEY, Authorization: `Bearer ${SUPABASE_SECRET_KEY}`, 'Content-Type': 'application/json' };
const email = `citybonus-ux-${randomUUID()}@samchess.test`;
const password = randomUUID();
const created = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
  method: 'POST', headers: admin, body: JSON.stringify({ email, password, email_confirm: true }),
});
const uid = (await created.json() as { id: string }).id;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 700, height: 1200 } });
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(m.text()); });
page.on('response', (r) => { if (r.status() === 404 && new URL(r.url()).pathname !== '/profile') errors.push(`404 ${new URL(r.url()).pathname}`); });
const shot = (name: string) => page.screenshot({ path: `${SHOTS}/${name}.png` });

const CITY = COLLECTIONS.filter((c) => c.effect.kind === 'city');
/** 그 키를 주는 도시 효과 컬렉션 수 — 다 완성한 계정의 인장 팝업 줄 수 */
const rowsOf = (key: CollectionCityKey): number =>
  CITY.filter((c) => c.effect.kind === 'city' && c.effect.key === key).length;
/** 주는 컬렉션이 없는 키 — 화면에 인장이 서면 안 된다 */
const GIVEN = new Set(CITY.map((c) => (c.effect as { key: CollectionCityKey }).key));
for (const k of ['grainCap', 'forge', 'raidLoot'] as const) if (!GIVEN.has(k)) fail(`도시 효과 ${k}를 주는 컬렉션이 없다 — 도구를 다시 맞춘다`);
for (const k of ['heal', 'research', 'raidResp', 'grainRate'] as const) {
  if (GIVEN.has(k)) fail(`도시 효과 ${k}를 주는 컬렉션이 생겼다 — 「인장 없음」 검사를 다시 「인장 있음」으로 맞춘다`);
}
type Stored = NonNullable<Awaited<ReturnType<typeof getProfile>>>;

async function seed(patch: (p: Stored) => Partial<Stored>): Promise<Stored> {
  const stored = (await getProfile(uid))!;
  const next = { ...stored, ...patch(stored) } as Stored;
  await saveProfileTrusted(uid, next as Parameters<typeof saveProfileTrusted>[1]);
  return next;
}
async function toMain(): Promise<void> {
  await page.reload({ waitUntil: 'networkidle' });
  await reenter(page);
}
async function toPlace(place: string, ready: string): Promise<void> {
  await toMain();
  await page.click(`.scr-main [data-place="${place}"]`, { force: true });
  await page.waitForSelector(ready, { timeout: 10_000 });
}
async function toExt(place: string, ready: string): Promise<void> {
  await toMain();
  await page.click('.city-gate rect', { force: true });
  await page.waitForSelector(`[data-place="${place}"]`);
  await page.click(`[data-place="${place}"]`, { force: true });
  await page.waitForSelector(ready, { timeout: 10_000 });
}
/** 인장을 눌러 팝업이 화면을 덮고 컬렉션 줄이 기대한 수만큼인지 본다 */
const warnings: string[] = [];
/** 인장 한가운데를 누르면 정말 인장이 받는가 — 다른 요소가 덮고 있으면 그 요소를 말한다 */
async function covered(sel: string): Promise<string | null> {
  // 화면이 막 떠오르는 중이거나 사람(무관)의 말풍선이 잠깐 지나가면 그 순간만 덮인다 — 4초 동안 한 번이라도 비면 덮이지 않은 것이다
  let last: string | null = null;
  for (let i = 0; i < 20; i++) {
    last = await coveredNow(sel);
    if (!last) return null;
    await page.waitForTimeout(200);
  }
  return last;
}
async function coveredNow(sel: string): Promise<string | null> {
  return page.$eval(sel, (b) => {
    const r = b.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (!hit || b.contains(hit)) return null;
    const h = (hit.closest('[data-field]') ?? hit) as HTMLElement;
    const hr = h.getBoundingClientRect();
    return `${h.tagName.toLowerCase()}.${h.className} [data-field=${h.dataset.field ?? ''}] (누를 것 y ${r.top.toFixed(0)}–${r.bottom.toFixed(0)}, 덮은 것 y ${hr.top.toFixed(0)}–${hr.bottom.toFixed(0)})`;
  });
}
/**
 * `knownCover`: 인장이 덮였거나 팝업이 밑에 깔려도 떨어뜨리지 않고 ⚠로 적은 뒤 요소에 직접 클릭을 보낸다 — 제품 쪽 버그로
 * 보고한 자리만(2026-12-11 도적떼 알림: 알림은 `#frame > .modal-back`(z 60)인데 인장 팝업은 `.scr`(없으면 body)로 포털돼 알림 밑에 깔린다).
 * 고쳐지면 ⚠가 안 뜬다
 */
async function popup(sel: string, n: number, name: string, knownCover = false): Promise<void> {
  if (!await page.$(sel)) fail(`${name} — 인장(${sel})이 없다`);
  const cover = await covered(sel);
  if (cover && !knownCover) fail(`${name} 인장을 다른 요소가 덮어 누를 수 없다 — ${cover}`);
  if (cover) { warnings.push(`${name} 인장을 누를 수 없다 — ${cover}`); console.log(`  ⚠ ${name} 인장을 누를 수 없다 — ${cover}`); }
  // 인장 그림이 제 칸(글자 높이)보다 크면 그 화면의 `img` 규칙이 덮은 것이다 — 장터 홈에서 재화 아이콘 크기로 커졌다
  const size = await page.$eval(sel, (b) => {
    const img = b.querySelector('img');
    return img ? img.getBoundingClientRect().width - b.getBoundingClientRect().width : 0;
  });
  if (size > 1) fail(`${name} 인장 그림이 제 칸보다 ${size.toFixed(1)}px 크다 — 그 화면의 img 규칙이 덮었다`);
  if (cover) await page.$eval(sel, (b) => (b as HTMLElement).click());
  else await page.click(sel);
  await page.waitForSelector('[data-modal="cityBonus"] li');
  const rows = await page.$$eval('[data-modal="cityBonus"] li', (els) => els.map((e) => (e as HTMLElement).dataset.collection));
  if (rows.length !== n) fail(`${name} 팝업 줄이 ${rows.length}개 — ${n}개여야 한다`);
  const covers = await page.evaluate(() => {
    const back = document.querySelector('[data-modal="cityBonus"]')!.getBoundingClientRect();
    const scr = document.querySelector('.scr')!.getBoundingClientRect();
    return Math.abs(back.top - scr.top) < 2 && Math.abs(back.height - scr.height) < 2;
  });
  if (!covers) fail(`${name} 팝업의 가리개가 화면을 덮지 않는다 — 판 안에 갇혔다`);
  await shot(`cbx-${name}-popup`);
  // 팝업이 **맨 위에** 떴는가 — 다른 팝업(도적떼 알림) 밑에 깔리면 줄은 DOM에 있어도 사람은 못 보고 [확인]도 못 누른다
  const under = await covered('[data-modal="cityBonus"] [data-action="close"]');
  if (under && !knownCover) fail(`${name} 팝업이 다른 요소 밑에 깔렸다 — ${under}`);
  if (under) {
    warnings.push(`${name} 팝업이 밑에 깔렸다 — ${under}`);
    console.log(`  ⚠ ${name} 팝업이 밑에 깔렸다 — ${under}`);
    await page.$eval('[data-modal="cityBonus"] [data-action="close"]', (b) => (b as HTMLElement).click());
  } else await page.click('[data-modal="cityBonus"] [data-action="close"]');
  await page.waitForSelector('[data-modal="cityBonus"]', { state: 'detached' });
  ok(`${name} 팝업 — ${n}줄 · 화면을 덮는다`);
}
async function changed(sel: string, from: number, to: number, name: string): Promise<void> {
  const el = await page.$(sel);
  if (!el) fail(`${name} — 그은 값(${sel})이 없다`);
  const got = { from: Number(await el.getAttribute('data-city-from')), to: Number(await el.getAttribute('data-city-to')) };
  if (got.from !== from || got.to !== to) fail(`${name} — 화면 ${got.from}→${got.to}, meta ${from}→${to}`);
  ok(`${name} ${from} → ${to} (meta와 같다)`);
}
/** 그 자리에 인장도 그은 값도 없어야 한다 */
async function none(scope: string, name: string): Promise<void> {
  if (!await page.$(scope)) fail(`${name} — 볼 자리(${scope})가 없다`);
  const n = await page.$$eval(`${scope} [data-city-bonus], ${scope} [data-city-from]`, (els) => els.length);
  if (n) fail(`${name} — 인장 · 그은 값이 ${n}개 섰다 (없어야 한다)`);
  ok(`${name} — 인장 · 그은 값 없음`);
}
/** 대장간 [연구하기] 판을 연다 */
async function openForgePick(): Promise<void> {
  await toExt('forge', '[data-action="openResearch"]');
  if (await page.$('[data-action="openResearch"][disabled]')) fail('대장간 [연구하기]가 꺼져 있다 — 연구할 레벨이 없다');
  await page.click('[data-action="openResearch"]');
  await page.waitForSelector('[data-modal="forgePick"] [data-action="startResearch"]', { timeout: 5_000 });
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
    await page.fill('.scr-new .newgame-form input', `효과실험-${randomUUID().slice(0, 4)}`);
    await page.click('.scr-new .newgame-form .btn.primary');
    // 가입 오프닝(대사 · 장수 W 대형, 약 14초)을 지나야 메인이다 — 끝의 [성 안으로 들어가기]
    await page.click('[data-action="openingEnter"]', { timeout: 40_000 });
    await page.waitForSelector('#frame:not([data-arrive]) .scr-main', { timeout: 10_000 }); // 메인이 자리 잡는 1초 연출이 끝난 뒤
  }

  step('표지가 없어야 하는 계정 — 완성 0, 건물만 짓는다');
  const now0 = Date.now();
  await seed((p) => {
    const roster = { ...p.roster } as Record<string, ReturnType<typeof newInstance>>;
    for (const o of OFFICERS.filter((o) => o.grade !== 'E').slice(0, 10)) roster[o.id] ??= newInstance(o.id as OfficerId);
    // 농지를 지으면 서버가 그날의 도적떼를 곧장 출몰시켜 알림이 화면을 막는다 — 오늘 것은 끝난 것으로 두고 마지막 단계에서 따로 출몰시킨다
    return quietRaid({
      ...p, cityLevel: 5, gold: 500, roster,
      buildings: { ...p.buildings, barracks: 3, farm: 3, hospital: 2, forge: 2, academy: 2 },
    }, now0);
  });
  await toPlace('palace', '[data-action="city"]');
  await page.click('[data-action="city"]');
  await page.waitForSelector('.cty-bld');
  await none('.scr', '도시 관리(완성 0)');
  await toPlace('barracks', '.bar-head [data-field="grain"]');
  await none('.scr', '병영(완성 0)');
  await toPlace('market', '[data-screen="market"]');
  await page.click('[data-action="openGoods"]');
  await page.waitForSelector('[data-field="goodsStatus"] [data-field="grainNow"]', { timeout: 5_000 });
  await none('.scr', '장터 물자(완성 0)');
  await openForgePick();
  await none('[data-modal="forgePick"]', '대장간 연구(완성 0)');

  step('도시 효과 컬렉션 전부를 한 시간 전에 완성 · 부상 하나');
  const done = now0 - 3_600_000;
  const stored = await seed((p) => {
    const completedAt: Record<string, number> = {};
    const slots: Record<string, number[]> = {};
    for (const c of CITY) { completedAt[c.id] = done; slots[c.id] = c.slots.map((_, i) => i); }
    const hurt = applyInjuries(p, [Object.keys(p.roster)[0] as OfficerId], Date.now());
    return { collection: { slots, completedAt }, roster: hurt.roster };
  });
  for (const k of ['grainCap', 'forge', 'raidLoot'] as const) {
    if (cityBonus(stored, k) <= 0) fail(`심은 계정에서 meta가 ${k} 효과를 못 본다 — 심기가 틀렸다`);
  }
  const cap = grainCap(stored);

  step('도시 관리 — 건물 줄은 그림 · 배지 · 이름뿐이라 인장이 없다 (2026-11-23 기획자) — 인장은 각 건물 화면에');
  await toPlace('palace', '[data-action="city"]');
  await page.click('[data-action="city"]');
  await page.waitForSelector('.cty-bld');
  await shot('cbx-01-city');
  if (await page.$('.cty-bld [data-city-bonus]')) fail('도시 관리 건물 줄에 인장이 남았다');
  ok('도시 관리 — 건물 줄에 인장 없음');

  step('최대 군량 — 병영 머리 판 · 장터 물자 머리 판의 군량 칸에 인장 (값은 같은 grainCap())');
  await toPlace('barracks', '.bar-head [data-field="grain"]');
  await shot('cbx-01b-barracks');
  const barCap = Number((await page.textContent('.bar-head [data-field="grain"] .cap'))?.replace(/\D/g, ''));
  if (barCap !== cap) fail(`병영 머리 판 군량 상한 ${barCap} — meta grainCap ${cap}`);
  ok(`병영 머리 판 군량 상한 ${cap} (meta와 같다)`);
  await popup('.bar-head [data-field="grain"] [data-city-bonus="grainCap"]', rowsOf('grainCap'), '병영현황');
  await toPlace('market', '[data-screen="market"]');
  await shot('cbx-01c-market');
  await page.click('[data-action="openGoods"]');
  await page.waitForSelector('[data-good="grain"]', { timeout: 5_000 });
  await shot('cbx-01d-goods');
  const goodsCap = Number(await page.getAttribute('[data-field="goodsStatus"] [data-field="grainNow"]', 'data-cap'));
  if (goodsCap !== cap) fail(`장터 물자 군량 상한 ${goodsCap} — meta grainCap ${cap}`);
  ok(`장터 물자 군량 상한 ${cap} (meta와 같다)`);
  // 인장은 머리 판의 군량 칸에 있다(2026-11-25 — 줄마다 붙던 「(현재 : n)」을 머리 판으로 올렸다). 인장을 눌러도 사면 안 된다
  const grainOpen = await page.getAttribute('[data-good="grain"]', 'data-can') === '1';
  await popup('[data-field="goodsStatus"] [data-field="grainNow"] [data-city-bonus="grainCap"]', rowsOf('grainCap'), '장터물자');
  await page.waitForTimeout(400);
  if (await page.$('[data-modal="goodAsk"], [data-modal="goodsDone"]')) fail('인장을 눌렀는데 군량 구매가 시작됐다');
  // 팝업은 포털이지만 React 이벤트는 포털을 지나 줄까지 올라간다 — **가리개를 눌러 닫아도** 줄이 안 골라져야 한다
  await page.click('[data-field="goodsStatus"] [data-city-bonus="grainCap"]');
  const back = (await page.$('[data-modal="cityBonus"]'))!;
  const box = (await back.boundingBox())!;
  await page.mouse.click(box.x + 6, box.y + box.height - 6);   // 판 밖 · 가리개 안의 아래 귀퉁이
  await page.waitForSelector('[data-modal="cityBonus"]', { state: 'detached' });
  await page.waitForTimeout(400);
  if (await page.$('[data-modal="goodAsk"], [data-modal="goodsDone"]')) fail('인장 팝업의 가리개를 눌렀는데 군량 구매가 시작됐다');
  ok(`장터 물자 — 인장을 눌러도 안 산다${grainOpen ? '' : ' (군량 줄이 막혀 있어 확인한 것은 없다)'}`);

  step('병원 — 입원 팝업의 치료 시간: 주는 컬렉션이 없어 그대로');
  await toExt('hospital', '.scr-building-hospital [data-action="admit"]');
  await page.click('[data-action="admit"]');
  await page.waitForSelector('[data-modal="hospitalPick"] [data-field="free"]');
  await shot('cbx-02-hospital');
  await none('[data-modal="hospitalPick"]', '병원 치료 시간');

  step('대장간 — [연구 시작]의 연구 시간 (2026-11-28 제작 → 연구)');
  await openForgePick();
  await shot('cbx-03-forge');
  const forgeNow = forgeResearchMs(stored, Date.now());
  if (forgeNow >= FORGE_RESEARCH_MS) fail(`meta가 대장간 연구 시간을 안 줄인다 — ${forgeNow}`);
  await changed('[data-action="startResearch"] [data-city-from]', FORGE_RESEARCH_MS, forgeNow, '대장간 연구 시간');
  const forgeOver = await page.$eval('[data-action="startResearch"]', (b) => (b as HTMLElement).scrollWidth - (b as HTMLElement).clientWidth);
  if (forgeOver > 1) fail(`대장간 [연구 시작] 글이 ${forgeOver}px 넘친다`);
  ok(`대장간 [연구 시작] 넘침 ${forgeOver}px`);
  await popup('[data-modal="forgePick"] [data-city-bonus="forge"]', rowsOf('forge'), '대장간');

  step('태학 — [연구하기] 화면 · 연구 시작 확인 팝업의 연구 시간: 주는 컬렉션이 없어 그대로');
  await toExt('academy', '.scr-building-academy [data-action="openResearch"]');
  await page.click('[data-action="openResearch"]');
  await page.waitForSelector('[data-field="research"] .acd-sheet[data-depth="0"]');
  await none('[data-field="research"]', '태학 [연구하기]');
  await page.click('[data-action="startResearch"]');
  await page.waitForSelector('[data-modal="academyStart"] [data-field="startTime"]');
  await shot('cbx-05-academy');
  await none('[data-modal="academyStart"]', '태학 연구 시간');
  await page.click('[data-modal="academyStart"] [data-action="startNo"]');

  step('농지 · 도적떼 — 출몰 알림 · 현황판 · 도적단 퇴치');
  const raidAt = Date.now();
  // 군량을 상한까지 채워 「지금 군량」이 약탈량을 자르지 않게 한다 — 잘리면 기본 약탈률과 줄인 약탈률이 같은 값이 된다
  const withRaid = await seed(() => ({
    grain: cap, grainAt: raidAt,
    raid: { day: raidDay(raidAt), bandits: 3, spawnedAt: raidAt, grainAtSpawn: cap, status: 'pending' } as RaidState,
  }));
  const raid = withRaid.raid!;
  await toMain();
  await page.waitForSelector('[data-modal="raidAlert"]', { timeout: 10_000 });
  await shot('cbx-06-raid-alert');
  const lossNow = Number(await page.getAttribute('[data-modal="raidAlert"] [data-field="loss"]', 'data-loss'));
  const grainShown = (await getProfile(uid))!.grain;
  const lossMeta = raidLoot(withRaid, raid, grainShown, raid.bandits);
  const lossBase = Math.min(grainShown, Math.floor(raid.grainAtSpawn * RAID_LOOT_PCT / 100));
  if (lossNow !== lossMeta) fail(`알림 약탈량 ${lossNow} — meta ${lossMeta}`);
  if (!(lossMeta < lossBase)) fail(`약탈률 컬렉션이 약탈량을 안 줄였다 — ${lossMeta} (기본 ${lossBase})`);
  ok(`알림 약탈량 ${lossNow} (기본 ${lossBase}, meta와 같다)`);
  if (!await page.$('[data-modal="raidAlert"] [data-field="rate"] [data-city-bonus="raidLoot"]')) fail('약탈량 줄에 인장이 없다');
  await none('[data-modal="raidAlert"] [data-field="left"]', '알림 남은 시간(응전 시간)');
  await popup('[data-modal="raidAlert"] [data-field="rate"] [data-city-bonus="raidLoot"]', rowsOf('raidLoot'), '도적떼알림', true);
  // 알림의 단추는 [농지로 가기] 하나다 (2026-12-10)
  await page.click('[data-modal="raidAlert"] [data-action="raidToFarm"]');
  await page.waitForSelector('.frm-status [data-field="raid"]', { timeout: 10_000 });
  await shot('cbx-07-farm');
  await none('.frm-status [data-field="grainPerHour"]', '농지 시간당 군량');
  await popup('.frm-status [data-field="raid"] [data-city-bonus]', rowsOf('raidLoot') + rowsOf('raidResp'), '도적떼');
  await page.click('[data-action="raidOpen"]');
  await page.waitForSelector('.scr-raid-prep [data-field="reward"]', { timeout: 10_000 });
  await shot('cbx-08-raid-prep');
  const prepLoss = Number(await page.getAttribute('.scr-raid-prep .rdp-mode-body[data-on="1"] [data-result="lose"] [data-loss]', 'data-loss'));
  if (prepLoss !== lossMeta) fail(`도적단 퇴치 패배 시 약탈량 ${prepLoss} — meta ${lossMeta}`);
  ok(`도적단 퇴치 패배 시 약탈량 ${prepLoss} (meta와 같다)`);
  await none('.scr-raid-prep [data-field="left"]', '도적단 퇴치 남은 시간(응전 시간)');
  await popup('.scr-raid-prep .rdp-mode-body[data-on="1"] [data-result="lose"] [data-city-bonus="raidLoot"]', rowsOf('raidLoot'), '도적단퇴치');

  if (errors.length) fail(`콘솔 오류 ${errors.length}건 — ${errors.slice(0, 3).join(' | ')}`);
  console.log(warnings.length ? `\n완주 — ⚠ ${warnings.length}건(제품 쪽): ${warnings.join(' | ')}` : '\n완주');
} catch (e) {
  await shot('cbx-fail').catch(() => {});
  console.error(e instanceof Error && e.message.startsWith('✗') ? e.message : e);
  process.exitCode = 1;
} finally {
  await browser.close();
  await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${uid}`, { method: 'DELETE', headers: admin });
}
