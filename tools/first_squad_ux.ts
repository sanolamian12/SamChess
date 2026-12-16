/**
 * ⚠ 2026-12-16 안내 총점검으로 순서가 바뀌어 **더 돌지 않는다** — `npm run look:guide`(`guide_tour_ux.ts`)가 이 길을 대신 걷는다.
 *
 * 첫 편성 눈 확인 (2026-11-13 · 2026-11-14 칸 넷 · 2026-12-11 부대 통합 — 칸 둘 `atk` · `def`) — 부대가 없는 계정으로 **안내를 켜고**(`?guide=1`)
 * 병영 [출진 준비] → 부대 관리 → 공격대 [편성하기] → 부대원(King · Rock · Queen) → [저장하기] → 「배치 화면으로」 [확인] → 배치 미션 → [배치 완료](곧장 저장),
 * 그다음 수성군을 [기본 배치] · [기본 방침]으로 채우고, 다시 열어 수비군 설정 미션(`squadView.garrison` → [저장하기] → 배치 → 「수비 방침」 [확인] →
 * `garrison.intro` · `garrison.save` → 방침 [저장])까지 지나며 무관의 말과 걸음마다 빛나는 자리(`data-guide-cue`) · 배치 미션의 단검(King — 기본 배치가 이미 가운데)을 본다.
 *
 *   npm run look:firstSquad      (= node --env-file=.env tools/first_squad_ux.ts [--out 폴더])
 *
 * 필요한 것: 게임 화면 5173 · 게임 API 8787. 끝나면 계정을 지운다.
 *
 * **안내 글이 가리키는데 화면에 없는 자리**(`squads.intro`의 `squadNew` = 옛 `[data-slot="atk-3v3"]` · `squadView.garrison`의 `garrisonDoor` = 옛 [행동 방침])와
 * **닿지 않는 걸음**(`squadNew.*` · `squadDeploy.swap` · `squadDeploy.pick` · 저장 흐름의 `garrison.done`)은 ⚠로 찍고 지나간다 — 안내 글을 새로 쓰는 세션의 몫이다.
 */
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { OFFICERS } from '@samchess/data';
import { SORTIE_TUTORIALS, createProfile, markGuideSeen, squadDeployment } from '@samchess/meta';
import type { GuideId, PlayerProfile } from '@samchess/meta';
import type { OfficerId } from '@samchess/rules';
import { defaultDeployPos } from '@samchess/rules';
import { pool } from '../packages/server-api/src/db.ts';
import { getProfile, saveProfileTrusted } from '../packages/server-api/src/profileStore.ts';
import { cleanupUsers, makeUser } from './adminLook.ts';
import { quietRaid } from './quietRaid.ts';

const argv = process.argv.slice(2);
const OUT = argv.includes('--out') ? argv[argv.indexOf('--out') + 1]! : join(tmpdir(), 'samchess-squad-look');
mkdirSync(OUT, { recursive: true });
const BASE = process.env['BASE'] ?? 'http://localhost:5173';
const ok = (m: string) => console.log(`✓ ${m}`);
const warn = (m: string) => console.log(`⚠ ${m}`);
function fail(m: string): never { throw new Error(m); }

/** 안내 글이 가리키는데 지금 화면에 없는 자리 — 알고 지나간다(안내 글 다시 쓰기의 몫) */
const DEAD_SPOTS = new Set(['[data-slot="atk-3v3"]', '[data-action="garrisonPolicy"]']);
const ATK = 'atk';
const DEF = 'def';

let code = 0;
try {
  const u = await makeUser('squadux', 'u');
  // 튜토리얼 · 둘러보기는 끝냈고 부대는 하나도 없는 계정 — 병영 안내도 들은 것으로. 공격대 셋 + 수성군 셋이 겹치지 않게 장수를 여덟로
  let p: PlayerProfile = { ...createProfile(`편성길-${randomUUID().slice(0, 4)}`, 6), tutorial: { done: [...SORTIE_TUTORIALS] }, grainAt: Date.now() };
  const any = Object.values(p.roster)[0]!;
  const extra = OFFICERS.filter((o) => o.grade !== 'E' && o.id !== 'heon-je' && !p.roster[o.id as OfficerId]).slice(0, 3);
  p = { ...p, roster: { ...p.roster, ...Object.fromEntries(extra.map((o) => [o.id, { ...any, officer: o.id, level: 1, growth: [] }])) } } as PlayerProfile;
  const heard: GuideId[] = ['main.intro', 'palace.intro', 'market.intro', 'board.intro', 'barracks.intro', 'barracks.sortieOpen', 'tour.market', 'tour.board', 'tour.barracks'];
  p = quietRaid(heard.reduce(markGuideSeen, p));
  await saveProfileTrusted(u.uid, p);

  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 623, height: 1150 } });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const shot = (name: string) => page.screenshot({ path: join(OUT, `squad-${name}.png`) });
  /** 안내 `want`를 끝까지 듣는다 — 마지막 마디가 `spot`을 빛내는지(죽은 자리면 ⚠) */
  const hear = async (want: string, name: string, spot?: string): Promise<void> => {
    await page.waitForSelector(`.stw[data-guide="${want}"][data-phase="in"]`, { timeout: 15_000 })
      .catch(async () => fail(`안내 ${want}가 안 선다 — 서 있는 것: ${await page.getAttribute('.stw', 'data-guide').catch(() => '없음')}`));
    const n = Number(await page.getAttribute('.stw', 'data-guide-lines'));
    for (let i = 0; i < n; i++) {
      await page.waitForTimeout(450);
      if (i === n - 1) {
        await shot(name);
        if (spot && !await page.$(`${spot}[data-guide-glow]`)) {
          if (!DEAD_SPOTS.has(spot)) fail(`${want}의 마지막 마디가 ${spot}를 안 가리킨다`);
          if (await page.$(spot)) fail(`${spot}가 다시 생겼다 — DEAD_SPOTS에서 빼고 빛을 본다`);
          warn(`${want}의 마지막 마디가 가리키는 ${spot}가 화면에 없다(안내 글 다시 쓰기의 몫)`);
        }
      }
      await page.click('[data-action="guideNext"]', { force: true });
    }
    await page.waitForSelector('.stw', { state: 'detached', timeout: 5_000 });
  };
  const cued = (sel: string) => page.$(`${sel}[data-guide-cue]`);
  const speaker = () => page.getAttribute('.stw-man', 'src');
  /** 줄의 「부대원 지정」 → 장수 일람에서 아직 어디에도 안 선 장수 → 카드의 [선택하기] */
  const used = new Set<string>();
  const choose = async (row: number): Promise<void> => {
    await page.click(`[data-action="pickOfficer"][data-row="${row}"]`);
    await page.waitForSelector('[data-modal="officerPick"] .ofc-row[data-officer]');
    const ids = await page.$$eval('[data-modal="officerPick"] .ofc-row[data-officer]', (els) => els.map((e) => (e as HTMLElement).dataset.officer!));
    const id = ids.find((x) => !used.has(x) && x !== 'heon-je') ?? fail(`고를 장수가 없다 — ${ids.join(',')}`);
    used.add(id);
    await page.click(`[data-modal="officerPick"] .ofc-row[data-officer="${id}"]`);
    await page.click('.ofcard [data-action="cardSelect"]');
    await page.waitForSelector('[data-modal="officerPick"]', { state: 'detached' });
  };
  const pick = async (row: number): Promise<void> => {
    if (!await cued(`[data-action="pickOfficer"][data-row="${row}"]`)) fail(`${row}번째 줄 [부대원 지정]이 안 빛난다`);
    await choose(row);
  };
  const toSquads = async (): Promise<void> => {
    await page.waitForSelector('[data-screen="squads"]', { timeout: 10_000 });
    await page.waitForTimeout(1_200);   // 저장 큐가 PUT을 보내는 동안
  };

  await page.goto(`${BASE}/?guide=1`, { waitUntil: 'networkidle' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'networkidle' });
  await page.click('[data-action="loginOpen"]');
  await page.fill('[data-field="email"]', u.email);
  await page.fill('[data-field="password"]', u.password);
  await page.click('[data-action="enter"]');
  await page.waitForSelector('#frame:not([data-sky]):not([data-arrive]) .scr-main', { timeout: 30_000 });
  await page.waitForTimeout(800);

  // ── 부대 관리: 무관이 말하고 공격대 [편성하기]가 빛난다 ──
  await page.click('.city-hot[data-place="barracks"]', { force: true });
  await page.click('[data-action="prepare"]');
  await page.waitForSelector('.stw[data-guide="squads.intro"]', { timeout: 15_000 });
  const who = await speaker();
  if (!who?.includes('guide-army')) fail(`부대 관리 안내가 무관이 아니다 — ${who}`);
  await hear('squads.intro', '1-list', '[data-slot="atk-3v3"]');
  if (!await cued('[data-action="fill"][data-role="attack"]')) fail('공격대 [편성하기]가 안 빛난다');
  if (await page.$('[data-guide-cue]:not([data-action="fill"][data-role="attack"])')) fail('공격대 말고 다른 단추도 빛난다');
  ok(`부대 관리 — 무관(${who}) · squads.intro · 공격대 [편성하기]가 빛난다`);

  // ── 부대원: King → Rock → Queen → [저장하기] ──
  await page.click('[data-action="fill"][data-role="attack"]');
  await page.waitForSelector(`[data-screen="squadEdit"][data-squad="${ATK}"][data-new="1"]`);
  await hear('squadEdit.king', '4-king', '[data-action="pickOfficer"][data-row="0"]');
  await pick(0);
  await hear('squadEdit.rock', '5-rock', '[data-action="pickOfficer"][data-row="1"]');
  await pick(1);
  await hear('squadEdit.queen', '6-queen', '[data-action="pickOfficer"][data-row="2"]');
  await pick(2);
  await hear('squadEdit.deploy', '7-toDeploy', '[data-action="saveSquad"]');
  // 셋이 찼다(`FIRST_SQUAD_SIZE`) — 안내가 [부대 배치]로 넘어가므로 표지도 [부대 배치하기]로 옮긴다. 넷째 줄에 남지 않는다(2026-12-11 —
  // 예전에는 다섯이 찰 때까지 넷째 줄을 가리켜 안내와 표지가 다른 곳을 말했다)
  if (!await cued('[data-action="saveSquad"]')) fail('셋째 줄을 채웠는데 [부대 배치하기]에 표지가 없다');
  if (await cued('[data-action="pickOfficer"][data-row="3"]')) fail('셋째 줄을 채운 뒤에도 넷째 줄에 표지가 남았다');
  ok('부대원 — King · Rock · Queen 차례로 [부대 지정]이 빛나고 무관이 이끈다 · 셋이 차면 표지가 [부대 배치하기]로');

  // ── [저장하기] → 「배치 화면으로」: 미션 중이면 [기본 배치]는 막히고 [확인]이 빛난다 ──
  await page.click('[data-action="saveSquad"]');
  await page.waitForSelector('[data-modal="saveAsk"]');
  if (!await page.$('[data-modal="saveAsk"] [data-action="saveDefault"][disabled]')) fail('미션 중인데 [기본 배치]가 켜져 있다');
  if (!await cued('[data-modal="saveAsk"] [data-action="saveToDeploy"]')) fail('[확인](배치로)이 안 빛난다');
  await shot('8-saveAsk');
  await page.click('[data-action="saveToDeploy"]');

  // ── 배치: King이 이미 가운데라 바꾸기 걸음(`squadDeploy.swap` · `.pick`) 없이 곧장 「King을 눌러 보기」 ──
  const zoomed = () => page.getAttribute('.sqb-view', 'data-zoom');
  await hear('squadDeploy.range', '9-range', '.sqb-cell[data-mission]');
  if (await zoomed() !== '1') fail('King 누르기 동안 남군 쪽 창이 아니다');
  if (await page.$('[data-action="deployPlace"][data-guide-cue]')) fail('King이 이미 가운데인데 카드가 빛난다(바꾸기 마디가 남았다)');
  const center = defaultDeployPos(3, 'P1', 1);
  const kingAt = await page.$eval('.sqb-cell[data-team="ours"][data-piece="King"]', (c) => `${(c as HTMLElement).dataset.x},${(c as HTMLElement).dataset.y}`);
  if (kingAt !== `${center.x},${center.y}`) fail(`기본 배치의 King이 가운데(${center.x},${center.y})가 아니라 ${kingAt}다`);
  if (await page.getAttribute('.sqb-cell[data-mission]', 'data-piece') !== 'King') fail('단검이 King에 없다');
  if (await cued('[data-action="deploySave"]')) fail('King을 눌러 보기 전에 [배치 완료]가 빛난다');
  // 「세 번 눌러 옮긴다」(2026-12-03) — 첫 누름은 King을 들고(움직일 칸 없음 · 단검 그대로), 같은 칸을 다시 누르면 그 자리에 서며 움직일 칸이 뜬다
  await page.click('.sqb-cell[data-mission]');
  await page.waitForTimeout(200);
  if (await page.getAttribute('.sqb-board', 'data-placing') !== 'King') fail('King을 한 번 눌렀는데 들지 않았다');
  if (await page.$('.sqb-cell.range')) fail('King을 들기만 했는데 움직일 칸이 떴다');
  if (await page.getAttribute('.sqb-cell[data-mission]', 'data-piece') !== 'King') fail('King을 든 뒤 단검이 King에서 떠났다');
  await page.click('.sqb-cell[data-mission]');
  await page.waitForTimeout(200);
  const rangeN = await page.$$eval('.sqb-cell.range', (els) => els.length);
  if (rangeN === 0) fail('King을 눌렀는데 움직일 칸이 안 보인다');
  await page.waitForSelector('.stw[data-guide="squadDeploy.done"][data-phase="in"]', { timeout: 15_000 });
  if (await zoomed() !== '0') fail('끝 마디인데 판 전체로 안 돌아왔다');
  await page.waitForTimeout(700);   // 판이 줄어드는 동안
  // 끝 마디 넷 — 움직일 칸 · 가상의 상대 · 우리 군량고 · [배치 완료]
  const doneSpots = [null, '.sqb-cell[data-team="enemy"]', '.sqb-cell[data-depot="ours"]', '[data-action="deploySave"]'];
  for (let k = 0; k < doneSpots.length; k++) {
    if (k > 0) await page.click('[data-action="guideNext"]', { force: true });
    await page.waitForTimeout(450);
    const sel = doneSpots[k];
    if (sel && !await page.$(`${sel}[data-guide-glow]`)) fail(`squadDeploy.done의 ${k + 1}번째 마디가 ${sel}를 안 가리킨다`);
    await shot(`9b-done-${k + 1}`);
  }
  await page.click('[data-action="guideNext"]', { force: true });
  await page.waitForSelector('.stw', { state: 'detached', timeout: 5_000 });
  if (!await cued('[data-action="deploySave"]')) fail('[배치 완료]가 안 빛난다');
  ok(`배치 — 남군 쪽 창 · 기본 배치 King (${kingAt}) · King 누르기 ${rangeN}칸(squadDeploy.range) · 판 전체로 돌아와 상대 · 군량고 · [배치 완료]`);

  // ── [배치 완료] → 공격대는 곧장 저장하고 부대 관리로(미션 중에는 「기본 배치로 설정됩니다」를 묻지 않는다) ──
  await page.click('[data-action="deploySave"]');
  await toSquads();
  if (await page.$('[data-guide-cue]')) fail('공격대를 저장했는데 표지가 남았다');
  const s1 = (await getProfile(u.uid))!;
  const sq = s1.squads.find((s) => s.id === ATK) ?? fail(`공격대(${ATK})가 저장되지 않았다 — ${s1.squads.map((s) => s.id).join(',')}`);
  // 손대지 않은 배치는 `null`로 저장될 수 있다 — 판에 서는 자리는 `squadDeployment`가 낸다(부대의 기본 배치, King 가운데)
  const king = squadDeployment(s1, sq, 'P1')?.find((d) => d.unit === 'P1-King')?.pos;
  if (!king || king.x !== center.x || king.y !== center.y) fail(`저장된 공격대의 King이 가운데가 아니다 — ${JSON.stringify(sq.deploy)}`);
  ok(`[배치 완료] → 저장 · 부대 관리 · 표지 없음 · 저장된 공격대 King (${king.x},${king.y}) = 가운데`);

  // ── 수성군을 안내 없이 채운다 — [기본 배치] · 배치 확인 · [기본 방침] ──
  await page.click('[data-action="fill"][data-role="defense"]');
  await page.waitForSelector(`[data-screen="squadEdit"][data-squad="${DEF}"][data-new="1"]`);
  for (let row = 0; row < 3; row++) await choose(row);
  await page.waitForTimeout(800);
  if (await page.$('.stw')) fail(`수성군 편집에서 첫 편성 안내가 또 섰다 — ${await page.getAttribute('.stw', 'data-guide')}`);
  await page.click('[data-action="saveSquad"]');
  await page.click('[data-modal="saveAsk"] [data-action="saveToDeploy"]');
  await page.click('[data-action="deploySave"]');
  await page.click('[data-action="deployDefaultOk"]');
  await page.waitForSelector('[data-modal="policyAsk"]');
  if (await page.$('[data-modal="policyAsk"] [data-action="policyDefault"][disabled]')) fail('수비군이 아직 없는데 [기본 방침]이 막혀 있다');
  await page.click('[data-modal="policyAsk"] [data-action="policyDefault"]');
  await toSquads();
  if ((await getProfile(u.uid))!.squads.find((s) => s.id === DEF)?.policy) fail('[기본 방침]인데 방침이 계정에 들어갔다');
  ok('수성군 — 안내 없이 셋 · [기본 배치] · [기본 방침]으로 저장(방침 없음)');

  // ── 다시 열면 수비군 설정 미션: squadView.garrison → [저장하기] 표지 → 배치 → 「수비 방침」 [확인] ──
  await page.click('[data-action="open"][data-role="defense"]');
  await page.waitForSelector(`[data-screen="squadEdit"][data-squad="${DEF}"][data-new="0"]`);
  await hear('squadView.garrison', '11-garrison-door', '[data-action="garrisonPolicy"]');
  if (!await cued('[data-action="saveSquad"]')) fail('수비군 설정 미션인데 [저장하기]가 안 빛난다');
  await page.click('[data-action="saveSquad"]');
  await page.click('[data-modal="saveAsk"] [data-action="saveToDeploy"]');
  await page.click('[data-action="deploySave"]');
  await page.waitForSelector('[data-modal="policyAsk"]');
  if (!await page.$('[data-modal="policyAsk"] [data-action="policyDefault"][disabled]')) fail('수비군 설정 미션인데 [기본 방침]이 켜져 있다');
  if (!await cued('[data-modal="policyAsk"] [data-action="policyOpen"]')) fail('[확인](방침으로)이 안 빛난다');
  await shot('11b-policyAsk');
  await page.click('[data-action="policyOpen"]');
  ok('수성군 다시 열기 — squadView.garrison · [저장하기] 표지 · 배치 → 「수비 방침」 [기본 방침] 막힘 · [확인] 빛남');

  // ── 수비군 설정: 첫 기물의 다른 행동 → [저장] → 부대 · 배치 · 방침을 한 번에 저장하고 부대 관리로 ──
  await page.waitForSelector(`[data-screen="garrisonPolicy"][data-squad="${DEF}"]`);
  await hear('garrison.intro', '12-garrison-intro', '.gpl-body [data-action="stance"]');
  const stance = await page.$('.gpl-body [data-action="stance"][data-guide-cue]') ?? fail('첫 기물의 행동 단추가 안 빛난다');
  if (await cued('[data-action="savePolicy"]')) fail('바꾸기 전인데 [저장]이 빛난다');
  await stance.click();
  await hear('garrison.save', '13-garrison-save', '[data-action="savePolicy"]');
  if (!await cued('[data-action="savePolicy"]')) fail('행동을 바꿨는데 [저장]이 안 빛난다');
  await page.click('[data-action="savePolicy"]');
  await toSquads();
  await page.waitForTimeout(800);
  if (await page.$('.stw[data-guide="garrison.done"]')) fail('garrison.done이 섰다 — 닿지 않는 걸음 목록에서 뺀다');
  warn('garrison.done — 저장 흐름의 방침 [저장]은 곧장 부대 관리로 가서(`onSaved`) 서지 않는다(안내 글 다시 쓰기의 몫)');
  const after = (await getProfile(u.uid))!;
  if (!after.squads.find((s) => s.id === DEF)?.policy) fail('저장했는데 방침이 수성군에 없다');
  if (await page.$('[data-guide-cue]')) fail('미션이 끝났는데 표지가 남았다');
  const want: GuideId[] = ['squads.intro', 'squadEdit.king', 'squadEdit.rock', 'squadEdit.queen', 'squadEdit.deploy', 'squadDeploy.range', 'squadDeploy.done', 'squadView.garrison', 'garrison.intro', 'garrison.save'];
  const missing = want.filter((g) => !after.guide?.seen.includes(g));
  if (missing.length) fail(`들은 안내가 계정에 없다 — ${missing.join(',')}`);
  if (errors.length) fail(`화면 오류 — ${errors.join(' | ')}`);
  await browser.close();
  ok(`수비군 설정 — garrison.intro(첫 기물 행동) → garrison.save([저장]) → 방침 저장됨 · 표지 없음 · 들은 안내 ${want.length}개 (${OUT})`);
} catch (e) {
  console.error(`✗ ${e instanceof Error ? e.message : e}`);
  code = 1;
} finally {
  await cleanupUsers();
  await pool.end().catch(() => {});
}
process.exit(code);
