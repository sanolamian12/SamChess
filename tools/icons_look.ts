/**
 * 아이콘 눈 확인 (2026-10-26, `Design/아이콘_제작목록_이미지프롬프트.md`) — 아이콘을 붙인 화면을 묶음마다 찍는다.
 *
 *   VW=760 VH=1200 SHOTS=<dir> node --experimental-strip-types --env-file=.env tools/icons_look.ts
 *
 * 병영 · 부대 화면은 `squad_ux.ts`가 찍는다 — 여기는 그 도구가 안 지나는 자리(궁궐 장수 일람 · 장수 카드 · 레벨업 판 · 출정).
 * 계정은 장수 20여 명 · 부상 하나 · 병기 하나 · 공격대 · 수비대(칸 둘, 2026-11-30 부대 통합) + 기본 튜토리얼 완료(출정이 열리게).
 * 랭킹은 한 화면에서 꺾쇠로 전투 → 도시화 → 컬렉션(2026-12-09), 출정은 병영 [출정 준비] → [출정] → 지도의 AI 핀 → 상대 판(2026-12-08).
 */
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { OFFICERS } from '@samchess/data';
import { defaultSquadCells, newInstance, SORTIE_TUTORIALS } from '@samchess/meta';
import { withGarrisons } from '../packages/meta/test/fixtures.ts';
import type { RosterPick, Squad } from '@samchess/meta';
import type { OfficerId } from '@samchess/rules';
import { getProfile, saveProfileTrusted } from '../packages/server-api/src/profileStore.ts';
import { shotDir } from './shotDir.ts';
import { MIN_SPEC_PORTRAIT } from './minSpec.ts';
import { quietRaid } from './quietRaid.ts';
import { reenter } from './reenter.ts';

const BASE = process.env['BASE'] ?? 'http://localhost:5173';
const SUPABASE_URL = process.env['SUPABASE_URL']!;
const SUPABASE_SECRET_KEY = process.env['SUPABASE_SECRET_KEY']!;
const SHOTS = process.env['SHOTS'] ?? shotDir('icons_look');   // 안 주면 OS 임시 폴더(저장소 맨 위에 쌓이지 않게)
/** 화면 언어 — 가장 긴 번역(몽골어 `mn`)으로 넘침을 본다. 없으면 한국어 */
const LANG = process.env['LANG_UI'] ?? '';

function fail(m: string): never { console.error(`✗ ${m}`); process.exit(1); }
const ok = (m: string) => console.log(`  ✓ ${m}`);
const step = (m: string) => console.log(`\n▶ ${m}`);

const email = `icons-look-${randomUUID()}@samchess.test`;
const password = randomUUID();
const created = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
  method: 'POST',
  headers: { apikey: SUPABASE_SECRET_KEY, Authorization: `Bearer ${SUPABASE_SECRET_KEY}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ email, password, email_confirm: true }),
});
const uid = (await created.json() as { id: string }).id;

const browser = await chromium.launch();
const page = await browser.newPage({
  viewport: process.env['VW'] ? { width: Number(process.env['VW']), height: Number(process.env['VH'] ?? 1200) } : MIN_SPEC_PORTRAIT,
});
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(m.text()); });
// 404는 **어느 파일인지** 적는다 — 콘솔 문구만으로는 경로가 안 나온다
// 새 계정의 첫 `GET /profile`은 도시가 아직 없어 404가 정상이다(새 게임 화면으로 간다)
page.on('response', (r) => { if (r.status() === 404 && new URL(r.url()).pathname !== '/profile') errors.push(`404 ${new URL(r.url()).pathname}`); });
const shot = (name: string) => page.screenshot({ path: `${SHOTS}/${name}.png` });
const MAIN = '#frame:not([data-sky]):not([data-arrive]) .scr-main';
/** 새로 읽어 메인으로 — 새로고침은 입장 간판에서 선다([입장] 한 번) */
async function toMain(): Promise<void> {
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await reenter(page);
  await page.waitForSelector(MAIN, { timeout: 20_000 });
}

try {
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'networkidle' });
  await page.click('[data-action="loginOpen"]');
  await page.waitForSelector('[data-modal="login"]', { timeout: 10_000 });
  await page.fill('[data-field="email"]', email);
  await page.fill('[data-field="password"]', password);
  await page.click('[data-action="enter"]');
  await page.waitForSelector('.scr-new, .scr-main', { timeout: 20_000 });
  if (await page.$('.scr-new')) {
    await page.fill('.scr-new .newgame-form input', `아이콘-${randomUUID().slice(0, 4)}`);
    await page.click('.scr-new .newgame-form .btn.primary');
    // 가입 오프닝(대사 · 장수 W 대형, 약 14초)을 지나야 메인이다 — 끝의 [성 안으로 들어가기]
    await page.click('[data-action="openingEnter"]', { timeout: 40_000 });
    await page.waitForSelector('#frame:not([data-arrive]) .scr-main', { timeout: 20_000 }); // 메인이 자리 잡는 1초 연출이 끝난 뒤
  }
  // 메인이 서며 내는 저장(`PUT /profile`, 군량 정산 등)이 아래에서 심는 값보다 늦게 닿으면
  // 부대를 덮는다 — 그 저장이 다 끝난 뒤에 심는다. 경주라서 빼고 돌려도 대개 통과한다(2026-10-19)
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(1_000);

  step('장수 20여 명 · 공격대 · 수비대 · 부상 하나 · 병기 하나를 심는다');
  const stored = await getProfile(uid);
  const roster = { ...stored!.roster } as Record<string, ReturnType<typeof newInstance>>;
  const ids = OFFICERS.map((o) => o.id as OfficerId);
  for (const id of ids.slice(0, 20)) if (!roster[id]) roster[id] = newInstance(id);
  // 튜토리얼 소개 패널을 볼 S급 — 목표가 여러 꼴인 판(장비: 버티기 + 패배 조건 · 가후: 지정 적 · 조운: 도달)
  for (const id of ['jang-bi', 'ga-hu', 'jo-un'] as OfficerId[]) if (!roster[id]) roster[id] = newInstance(id);
  const own = Object.keys(roster) as OfficerId[];
  const now = Date.now();
  roster[own[1]!] = { ...roster[own[1]!]!, injuredAt: now };
  // 칸 둘 (2026-11-30 부대 통합) — 공격대 · 수비대 각 5명, 한 장수는 한 자리에만
  const picks5 = (o: number): RosterPick[] => (['King', 'Rock', 'Bishop', 'Knight', 'Queen'] as const)
    .map((piece, k) => ({ piece, officer: own[o + k]! }));
  const squads: Squad[] = (['attack', 'defense'] as const).map((role, i) => {
    const picks = picks5(i * 5);
    return {
      id: role === 'attack' ? 'atk' : 'def', role, picks,
      deploy: { P1: defaultSquadCells('P1', picks), P2: null },
      record: i === 0 ? { field: { plays: 9, wins: 3, draws: 2, losses: 4, kills: 12, points: 150 } } : {},
      createdAt: now - (6 - i) * 60_000,
    } as Squad;
  });
  await saveProfileTrusted(uid, quietRaid(withGarrisons({
    ...stored!, cityLevel: 11, buildings: { ...stored!.buildings, palace: 11 },
    roster, squads,
    // 출정은 전투 기초 다섯(기본 셋 + 일기토 · 설전)을 끝내야 열린다
    tutorial: { done: [...SORTIE_TUTORIALS] },
    // 병기도 보관함의 1회용 낱개 — 들려 보낸다(2026-11-28)
    marketOwned: { 'dae-gam-do': 1 }, marketCarry: { [own[0]!]: 'dae-gam-do' },
    matches: [{ seq: 1, at: now, opponent: 'siege', opponentId: null, mySquad: 'atk', theirSquad: null, myPower: 0, theirPower: 0, chance: 0.5, result: 'win', picks: [] }],
    matchSeq: 2,
  } as Parameters<typeof saveProfileTrusted>[1])));
  ok(`장수 ${own.length}명 · 부대 2 · 부상 ${own[1]} · 대감도 ${own[0]}`);

  await page.reload({ waitUntil: 'networkidle' });
  await reenter(page);

  step('궁궐 — 장수 일람 · 장수 카드 · 레벨업 판');
  await page.click('.scr-main [data-place="palace"]', { force: true });
  await page.click('[data-action="officers"]');
  await page.waitForSelector('[data-screen="officer-list"]');
  await shot('a1-officer-list');
  // 다친 장수(own[1])의 카드 — 목록 차례가 판마다 달라 이름으로 찾는다
  const hurtName = OFFICERS.find((o) => o.id === own[1])!.name;
  await page.fill('input[data-field="search"]', hurtName);
  await page.waitForTimeout(300);
  await page.click(`[data-officer="${own[1]}"]`);
  await page.waitForTimeout(600);
  await shot('a2-officer-card');
  const lv = await page.$('[data-action="levels"]');
  if (lv && await lv.isEnabled()) {
    await lv.click();
    await page.waitForSelector('[data-screen="levelup-panel"]');
    await page.waitForTimeout(400);
    await shot('a3-levelup');
  } else console.log('  · 장수 카드의 [강화]가 없거나 꺼져 있다(카드 모자람 · 도시 상한)');
  // 장수 카드 — 맨 윗줄 전적(출전 · 승 · 무 · 패 · 격파). [전적 보기] 판은 2026-11-19에 걷었다
  await toMain();
  await page.click('.scr-main [data-place="palace"]', { force: true });
  await page.click('[data-action="officers"]');
  await page.waitForSelector('[data-screen="officer-list"]');
  await page.click('.ofc-rows [data-officer]');
  await page.waitForTimeout(500);
  await shot('a2b-officer-card-first');
  ok('궁궐');

  step('대자보 — 랭킹 셋(한 화면 · 꺾쇠로 전투 → 도시화 → 컬렉션)');
  await toMain();
  await page.click('.scr-main [data-place="ranking"]', { force: true });
  await page.click('[data-action="ranking"]');
  await page.waitForSelector('[data-screen="ranking"]');
  for (const [board, name] of [['battle', 'c1-rank-battle'], ['city', 'c2-rank-city'], ['collection', 'c3-rank-collection']] as const) {
    if (name !== 'c1-rank-battle') await page.click('[data-field="rankBoard"] [data-action="nextPage"]');
    await page.waitForSelector(`[data-field="rankBoard"][data-board="${board}"]`, { timeout: 20_000 })
      .catch(() => fail(`랭킹 판이 ${board}로 안 넘어간다`));
    // 「불러오는 중」 가리개가 걷히고 줄이 선 뒤에 찍는다
    await page.waitForSelector('.rk-row:not(.rk-thead)', { timeout: 20_000 }).catch(() => {});
    await page.waitForTimeout(800);
    await shot(name);
  }
  ok('랭킹');

  step('병영 — 튜토리얼 소개 패널');
  await toMain();
  await page.click('.scr-main [data-place="barracks"]', { force: true });
  await page.waitForSelector('.scr-place-barracks');
  await page.click('[data-action="tutorial"]');
  await page.waitForSelector('[data-screen="tutorials"]');
  await page.waitForSelector('[data-tutorial]');
  await shot('t0-tutorial-list');
  // 기본 셋은 첫 쪽, S급은 다음 쪽들 — 판의 꺾쇠로 넘기며 찾는다(한 쪽 5줄)
  for (const id of ['basic-1', 's-jang-bi', 's-ga-hu', 's-jo-un']) {
    while (await page.$('.tut-list [data-action="prevPage"]:not([disabled])')) await page.click('.tut-list [data-action="prevPage"]');
    let btn = await page.$(`[data-tutorial="${id}"]:not([disabled])`);
    while (!btn && await page.$('.tut-list [data-action="nextPage"]:not([disabled])')) {
      await page.click('.tut-list [data-action="nextPage"]');
      btn = await page.$(`[data-tutorial="${id}"]:not([disabled])`);
    }
    if (!btn) { console.log(`  · ${id} 단추가 없거나 잠겼다`); continue; }
    await btn.click();
    await page.waitForSelector('[data-modal="tutorialIntro"]');
    // 목표 메달이 다 받아진 뒤에 찍는다 — 처음 여는 그림은 한 박자 늦다
    await page.waitForFunction(() => [...document.querySelectorAll<HTMLImageElement>('[data-modal="tutorialIntro"] img')].every((i) => i.complete), null, { timeout: 5_000 }).catch(() => {});
    await shot(`t-intro-${id}`);
    await page.click('[data-action="introBack"]');
  }
  ok('튜토리얼 소개');

  step('병영 — 출정 (공격대 → 지도 → AI 상대)');
  await toMain();
  await page.click('.scr-main [data-place="barracks"]', { force: true });
  await page.waitForSelector('.scr-place-barracks');
  await page.click('[data-action="prepare"]');
  await page.click('[data-action="march"]');
  await page.waitForSelector('.mch-map');
  await page.waitForFunction(() => document.querySelector('[data-load]')?.getAttribute('data-load') !== 'loading', null, { timeout: 20_000 }).catch(() => {});
  await page.waitForTimeout(800);
  await shot('b1-sortie-map');
  const aiPin = await page.waitForSelector('.mch-pin[data-ai="1"]:not([disabled])', { timeout: 20_000 }).catch(() => null);
  if (!aiPin) fail('출정 지도에 AI 상대 핀이 없다');
  await aiPin.click();
  await page.waitForSelector('[data-modal="foe"] [data-field="foeTitle"][data-ai="1"]', { timeout: 15_000 });
  await page.waitForTimeout(500);
  await shot('b2-foe-ai');
  ok('출정 · AI 상대 판');

  if (errors.length) fail(`콘솔 오류 — ${errors.join(' | ')}`);
  console.log('\n✓ 아이콘 눈 확인 한 바퀴');
} finally {
  await browser.close();
  await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${uid}`, {
    method: 'DELETE', headers: { apikey: SUPABASE_SECRET_KEY, Authorization: `Bearer ${SUPABASE_SECRET_KEY}` },
  });
}
