/**
 * 방어 기록 눈 확인 (2026-12-17) — 머리 줄의 방패 단추 → 목록 → 다시 보기 → 목록으로. 시험 계정은 끝나면 지운다.
 *
 *   BASE=http://localhost:5173 [UI_LANG=mn] [HEAD=1] node --experimental-strip-types --env-file=.env tools/defense_ux.ts <OUT 폴더>
 *
 * 수성군이 없으면 단추가 없고, 세우면 선다 · 안 본 판의 점 · 다섯 줄씩 · 규칙이 바뀐 판은 눈 단추가 없다 · 본 뒤엔 점이 꺼진다.
 * 적이 더 셌으면 「우리보다 +n」 · 80%를 넘겨 뚫린 판은 「중과부적」(2026-12-25).
 * `HEAD=1`이면 머리 줄이 두 줄이 되며 화면마다 새로 잘리는 것이 있는지도 잰다(한 줄일 때와 견준다).
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { BASICS_TAB, GUIDE_IDS, completeTutorial, createProfile, garrisonOf, markGuideSeen, newInstance, rosterPower, toRosterEntries } from '@samchess/meta';
import type { PlayerProfile } from '@samchess/meta';
import { OFFICERS } from '@samchess/data';
import { REPLAY_VERSION, advanceTime, apply, controllingSide, openReplay, takeTurn } from '@samchess/rules';
import type { Intent } from '@samchess/rules';
import { withGarrisons } from '../packages/meta/test/fixtures.ts';
import { pool } from '../packages/server-api/src/db.ts';
import { saveProfileTrusted } from '../packages/server-api/src/profileStore.ts';
import { cleanupUsers, makeUser } from './adminLook.ts';
import { MIN_SPEC_PORTRAIT } from './minSpec.ts';
import { quietRaid } from './quietRaid.ts';
import { reenter } from './reenter.ts';
import { shotDir } from './shotDir.ts';

const OUT = process.argv[2] ?? shotDir('defense_ux');
mkdirSync(OUT, { recursive: true });
const BASE = process.env['BASE'] ?? 'http://localhost:5173';
const LANG = process.env['UI_LANG'] ?? 'ko';
let bad = 0;
const check = (ok: boolean, name: string): void => { console.log(`${ok ? '✓' : '✗'} ${name}`); if (!ok) bad++; };

const u = await makeUser('defense', 'u');
const bare: PlayerProfile = (() => {
  let p = createProfile(`낙안성${Math.floor(Math.random() * 90_000 + 10_000)}`, 7);
  for (const id of GUIDE_IDS) p = markGuideSeen(p, id);
  BASICS_TAB.forEach((id, i) => { p = completeTutorial(p, id, 11 + i).profile; });
  const roster = { ...p.roster };
  for (const o of OFFICERS.slice(0, 20)) roster[o.id as keyof typeof roster] ??= newInstance(o.id as never);
  return quietRaid({ ...p, roster, cityLevel: 6, gold: 480, grain: 30, materials: 60,
    buildings: { ...p.buildings, palace: 5, barracks: 5, market: 5, academy: 3, hospital: 2, forge: 3, farm: 2 } });
})();
const full = withGarrisons(bare);

/** 남군이 [대기]만 두는 공성전 — 이 수가 기록이다 */
function record(seed: number, stopAt = Infinity): { replay: object; mine: number; foe: number } {
  const g = garrisonOf(full)!;
  const P2 = toRosterEntries(full, g.picks);
  const P1 = P2.map((e, i) => ({ ...e, officer: OFFICERS[40 + i]!.id }));
  const rosters = { P1, P2 } as Parameters<typeof openReplay>[0]['rosters'];
  let s = openReplay({ matchId: `siege-${seed}`, seed, humanSide: 'P1', rosters, deploy: null, aiDeploy: null });
  const intents: Intent[] = [{ t: 'ready' }];
  s = apply(s, 'P2', { t: 'ready' }).state;
  s = apply(s, 'P1', { t: 'ready' }).state;
  while (s.phase !== 'finished' && intents.length < stopAt) {
    if (s.phase === 'scout' || s.phase === 'running') { s = advanceTime(s).state; continue; }
    if (controllingSide(s, s.units[s.activeUnit!]!) === 'P1') { s = apply(s, 'P1', { t: 'endTurn' }).state; intents.push({ t: 'endTurn' }); }
    else s = takeTurn(s).state;
  }
  return { replay: { entries: rosters, deploy: { P1: null, P2: null }, intents }, mine: rosterPower(P2), foe: rosterPower(P1) };
}
const whole = record(5), short = record(5, 3);
async function seedLog(): Promise<void> {
  const rows: [string, string | null, string, object, string][] = [
    ['낙양', 'P2', 'settled', whole.replay, REPLAY_VERSION], ['Constantin77', 'P2', 'abandoned', short.replay, REPLAY_VERSION],
    ['업성', 'P1', 'settled', whole.replay, 'old-rules'], ['강릉', null, 'settled', whole.replay, REPLAY_VERSION],
    ['한중', 'P2', 'settled', whole.replay, REPLAY_VERSION], ['수춘', 'P2', 'settled', whole.replay, REPLAY_VERSION], ['허창', 'P1', 'settled', whole.replay, REPLAY_VERSION],
  ];
  for (const [i, [city, winner, reason, replay, version]] of rows.entries()) {
    await pool.query(
      `insert into defense_log (defender_id, attacker_city, seed, winner, reason, attacker_power, defender_power, defender_squad, replay, rules_version, at, seen_at, attacker_size)
       values ($1,$2,5,$3,$4,$5,$6,$7,$8,$9, now() - make_interval(hours => $10), $11, 5)`,
      [u.uid, city, winner, reason, city === '업성' ? whole.mine + 842 : city === '허창' ? whole.mine + 40 : whole.foe + i * 13, whole.mine, full.cityName, JSON.stringify(replay), version, 1 + i * 7, i < 2 ? null : new Date()]);
  }
}

const browser = await chromium.launch();
try {
  await saveProfileTrusted(u.uid, bare);
  const page = await browser.newPage({ viewport: MIN_SPEC_PORTRAIT, deviceScaleFactor: 2 });
  page.setDefaultTimeout(25_000);
  page.on('pageerror', (e) => check(false, `화면 오류: ${e.message}`));
  const shot = (n: string): Promise<unknown> => page.screenshot({ path: join(OUT, `${n}.jpg`), type: 'jpeg', quality: 82 });
  const go = (s: object): Promise<unknown> => page.evaluate((x) => (window as unknown as { __screen: { go: (v: unknown) => void } }).__screen.go(x), s);
  const ready = async (): Promise<void> => { await page.waitForSelector('#frame:not([data-sky]):not([data-arrive]) .scr-main'); await page.waitForLoadState('networkidle'); await page.waitForTimeout(900); };

  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.evaluate((l) => localStorage.setItem('samchess.lang', l), LANG);
  await page.reload({ waitUntil: 'networkidle' });
  await page.click('[data-action="loginOpen"]');
  await page.fill('[data-field="email"]', u.email);
  await page.fill('[data-field="password"]', u.password);
  await page.click('[data-action="enter"]');
  await ready();
  check(await page.locator('[data-action="mail"]').count() === 1 && await page.locator('[data-action="defense"]').count() === 0, '수성군이 없으면 방패 단추가 없다');
  await shot('01-main-none');

  await saveProfileTrusted(u.uid, full);
  await page.reload({ waitUntil: 'networkidle' }); await reenter(page); await ready();
  check(await page.locator('[data-action="defense"]').count() === 1, '수성군을 세우면 단추가 선다');
  check(await page.locator('[data-action="defense"][data-unread="0"]').count() === 1, '기록이 없으면 점이 없다');
  await page.click('[data-action="defense"]');
  await page.waitForSelector('[data-modal="defense"][data-total="0"]'); await page.waitForLoadState('networkidle'); await page.waitForTimeout(1_500); await shot('02-empty');   // 「다 봤다」가 나간 뒤에 줄을 심는다
  await page.click('[data-action="defenseClose"]');

  await seedLog();
  await go({ name: 'place', place: 'palace' }); await page.waitForTimeout(700); await go({ name: 'main' });
  await page.waitForSelector('[data-action="defense"][data-unread="2"]'); check(true, '안 본 판 둘 — 붉은 점');
  const xs = await page.$$eval('.scr-head button', (els) => els.map((e) => [(e as HTMLElement).dataset['action'], Math.round(e.getBoundingClientRect().left)]));
  check(xs.map((x) => x[0]).join() === 'creditsOpen,defense,mail,info,settings', `맨 윗줄 차례 ${JSON.stringify(xs)}`);
  const rows2 = await page.evaluate(() => document.querySelector('.scr-head .brand')!.getBoundingClientRect().top >= document.querySelector('.head-tool')!.getBoundingClientRect().bottom - 1);
  check(rows2, '게임 이름은 단추 아랫줄');
  await page.waitForTimeout(500); await shot('03-main');

  await page.click('[data-action="defense"]');
  await page.waitForSelector('.dfs-row'); await page.waitForTimeout(700); await shot('04-list');
  check(await page.locator('.dfs-row').count() === 5, '한 쪽에 다섯');
  check(await page.locator('[data-modal="defense"]').getAttribute('data-held') === '4', '막은 판 넷(이탈 포함)');
  const over = await page.$$eval('.dfs-row', (els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1 || [...e.querySelectorAll('.dfs-city, .dfs-at, .dfs-pw')].some((s) => s.scrollWidth > s.clientWidth + 1)).length);
  check(over === 0, '줄이 안 넘친다');
  const strong = page.locator('.dfs-row[data-result="fell"][data-outmatched="1"]');
  check(await strong.count() === 1 && /842/.test(await strong.locator('[data-field="gap"]').innerText()), '중과부적으로 뚫린 판 — 「우리보다 +842」');
  const hit = await page.$$eval('.dfs-row', (els) => els.filter((e) => { const g = e.querySelector('.dfs-gap'), a = e.querySelector('.dfs-at'); return g && a && g.getBoundingClientRect().left < a.getBoundingClientRect().right + 2; }).length);
  check(hit === 0, '「우리보다 +n」이 시각과 안 겹친다');
  const h1 = await page.locator('[data-modal="defense"]').evaluate((e) => e.getBoundingClientRect().height);
  await page.click('[data-modal="defense"] [data-action="nextPage"]'); await page.waitForTimeout(300);
  const h2 = await page.locator('[data-modal="defense"]').evaluate((e) => e.getBoundingClientRect().height);
  check(await page.locator('.dfs-row').count() === 2 && Math.abs(h1 - h2) < 1, '둘째 쪽 — 두 줄, 판 높이 그대로'); await shot('05-page2');
  await page.click('[data-modal="defense"] [data-action="prevPage"]');
  check(await page.locator('.dfs-row[data-replayable="0"]').count() === 1 && await page.locator('.dfs-row[data-replayable="0"] .dfs-view').count() === 0, '규칙이 바뀐 판에는 눈 단추가 없다');

  await page.click('.dfs-row[data-result="held"] .dfs-view');
  await page.waitForSelector('[data-screen="defenseReplay"]'); await page.waitForTimeout(6_000); await shot('07-replay');
  const p0 = await page.evaluate(() => (window as unknown as { __replay: { current: { time: number } } }).__replay.current.time);
  await page.waitForTimeout(5_000);
  const p1 = await page.evaluate(() => (window as unknown as { __replay: { current: { time: number } } }).__replay.current.time);
  check(p1 > p0, `판이 저절로 흐른다 ${p0} → ${p1}`); await shot('08-replay');
  await page.click('[data-action="replayBack"]');
  await page.waitForSelector('[data-modal="defense"] .dfs-row'); await page.waitForTimeout(600); check(true, '[목록으로] — 보던 목록으로'); await shot('09-back');
  await page.click('.dfs-row[data-result="abandoned"] .dfs-view');
  await page.waitForSelector('[data-screen="defenseReplay"][data-end="cut"]', { timeout: 120_000 }); await shot('10-cut'); check(true, '자리를 뜬 판 — 둔 데까지');
  await page.click('[data-action="replayBack"]');
  await page.click('[data-action="defenseClose"]');
  check(await page.locator('[data-action="defense"][data-unread="0"]').count() === 1, '본 뒤에는 점이 꺼진다');
  const unseen = await pool.query('select count(*)::int n from defense_log where defender_id = $1 and seen_at is null', [u.uid]);
  check(unseen.rows[0].n === 0, '서버에도 다 본 것으로');

  if (process.env['HEAD']) {
    const def = full.squads.find((s) => s.id === 'def')!;
    const id = def.picks[0]!.officer;
    const result = { name: 'result', size: 5, result: 'win', outcome: '', rewards: { grain: 3, materials: 1, cards: [{ officer: id, grade: 'C' }] }, record: { result: 'win', opponent: 'ai', picks: def.picks, kills: {} }, power: { mine: 812, theirs: 840 }, seed: 1, voided: null };
    const list: [string, object, string?][] = [
      ['main', { name: 'main' }], ['ext', { name: 'main', view: 'ext' }], ['palace', { name: 'place', place: 'palace' }], ['officers', { name: 'officers' }], ['officer', { name: 'officers', officer: id }],
      ['city', { name: 'city' }], ['barracks', { name: 'place', place: 'barracks' }], ['tutorials', { name: 'tutorials' }], ['squads', { name: 'squads' }], ['squadEdit', { name: 'squadEdit', draft: def, base: def }],
      ['policy', { name: 'garrisonPolicy', id: 'def' }], ['sortie', { name: 'sortie' }], ['market', { name: 'market' }], ['market-merc', { name: 'market' }, 'openMerc'], ['market-items', { name: 'market' }, 'openItems'],
      ['market-goods', { name: 'market' }, 'openGoods'], ['market-gold', { name: 'market' }, 'openGold'], ['board', { name: 'board' }], ['ranking', { name: 'ranking', from: 'main' }], ['collection', { name: 'collection' }],
      ['academy', { name: 'building', building: 'academy' }], ['academy-pick', { name: 'building', building: 'academy' }, 'openResearch'], ['farm', { name: 'building', building: 'farm' }], ['farm-guards', { name: 'building', building: 'farm' }, 'openGuards'],
      ['hospital', { name: 'building', building: 'hospital' }], ['forge', { name: 'building', building: 'forge' }], ['forge-research', { name: 'building', building: 'forge' }, 'openResearch'], ['raidPrep', { name: 'raidPrep' }], ['result', result],
    ];
    /** 화면 밖으로 나가거나 칸에서 넘친 것 — `선택자 → 넘친 px` */
    const measure = (): Promise<Record<string, number>> => page.evaluate(() => {
      const out: Record<string, number> = {};
      const f = document.getElementById('frame')!.getBoundingClientRect();
      for (const e of document.querySelectorAll<HTMLElement>('.scr *')) {
        if (e.closest('.scr-art, .stw, svg')) continue;
        const r = e.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        const key = `${e.tagName.toLowerCase()}.${[...e.classList].join('.')}`;
        if (r.bottom > f.bottom + 1 && r.top < f.bottom + 400) out[`아래로 ${key}`] = Math.max(out[`아래로 ${key}`] ?? 0, Math.round(r.bottom - f.bottom));
        if (e.scrollHeight > e.clientHeight + 2 && e.clientHeight > 0 && getComputedStyle(e).display !== 'inline') out[`칸 ${key}`] = Math.max(out[`칸 ${key}`] ?? 0, e.scrollHeight - e.clientHeight);
      }
      return out;
    });
    for (const [name, s, act] of list) {
      await go({ name: 'main' }); await page.waitForTimeout(250); await go(s);
      await page.waitForLoadState('networkidle'); await page.waitForTimeout(1_500);
      if (act) { await page.evaluate((a) => document.querySelector<HTMLElement>(`.scr [data-action="${a}"]`)?.click(), act); await page.waitForTimeout(1_200); }
      const now = await measure();
      await shot(`h-${name}`);
      await page.evaluate(() => { document.querySelector('.scr-head')?.removeAttribute('data-rows'); window.dispatchEvent(new Event('resize')); });
      await page.waitForTimeout(400);
      const was = await measure();
      const more = Object.entries(now).filter(([k, v]) => v > (was[k] ?? 0) + 2).map(([k, v]) => `${k} ${was[k] ?? 0}→${v}`);
      console.log(`${more.length ? '!' : ' '} ${name}${more.length ? `\n    ${more.join('\n    ')}` : ''}`);
      await go({ name: 'title' }); await page.waitForTimeout(100);
    }
  }
} finally {
  await browser.close();
  await cleanupUsers().catch((e: Error) => console.log(`정리 실패: ${e.message}`));
  await pool.end();
}
console.log(bad ? `✗ ${bad}건` : '✓ 전부');
process.exit(bad ? 1 : 0);
