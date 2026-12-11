/**
 * 안내 내관 눈 확인 — 새 동선 전체(2026-10-23): 인사 → 둘러보기(궁궐 · 장터 · 대자보) → 병영 → 증축 → Lv2 궁궐 → 마을 · 건물 → 진급 · 황제 → 다시 보기
 *
 *   SHOTS=<dir> node --experimental-strip-types --env-file=.env tools/guide_ux.ts
 *
 * 자동화 브라우저에서는 안내가 꺼져 있어(`guideScript.ts`의 `guidesEnabled`) `?guide=1`로 연다.
 * 필요한 것: `npm run dev`(5173) · `npm run server-api`(8787 — **안내 id를 더했으면 다시 띄운 것**). 시험 계정을 만들고 끝나면 지운다.
 * 보는 것: 내관이 들어오고(오른쪽 아래, 목소리) · 마디마다 가리킨 자리가 **빛나고 말풍선에 안 덮이며** · 물러나고 · **본 것이 서버에 남는가**,
 * 둘러보기의 가리킴 아이콘이 다음 곳 위에 서는가, 레벨이 오르면 다른 사람이 나오는가, 병영 · 건물에는 그 자리의 사람이 서는가(그림 · 목소리), 밀어서 건너뛰기, [사용 안내]의 화면별 묶음.
 * 계정 상태(튜토리얼 완료 · 장수 · 자재 · 레벨 · 건물 · 카드)는 서버 쪽에서 심는다. 검사는 화면 글자가 아니라 `data-*`로 건다.
 * **⑩ 첫 결과는 판을 끝까지 두지 않아 여기서 못 본다**(회귀만).
 *
 * 2026-12-11 부대 통합 맞춤 — 병영은 [출진 준비](튜토리얼 전엔 잠김 · 그 까닭을 무관이 먼저 한 마디) → 부대 관리 → [출진하기] → 출정 지도.
 * 안내 글이 가리키는데 화면에 없는 자리는 `DEAD_SPOTS`(⚠로 찍고 지나간다) — 안내 글은 UI가 끝난 뒤 다른 세션이 다시 쓴다.
 */
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { chromium } from 'playwright';
import { COLLECTIONS, OFFICERS } from '@samchess/data';
import { SORTIE_TUTORIALS, guideShelves } from '@samchess/meta';
import type { GuideId } from '@samchess/meta';
import type { PlayerProfile } from '@samchess/meta';
import { pool } from '../packages/server-api/src/db.ts';
import { getProfile, saveProfileTrusted } from '../packages/server-api/src/profileStore.ts';
import { withGarrisons } from '../packages/meta/test/fixtures.ts';
import { quietRaid } from './quietRaid.ts';
import { reenter } from './reenter.ts';

const BASE = process.env['BASE'] ?? 'http://localhost:5173';
const SUPABASE_URL = process.env['SUPABASE_URL']!;
const SUPABASE_SECRET_KEY = process.env['SUPABASE_SECRET_KEY']!;
const SHOTS = process.env['SHOTS'] ?? tmpdir();

function fail(m: string): never { throw new Error(m); }
const ok = (m: string): void => console.log(`  ✓ ${m}`);
const warn = (m: string): void => console.log(`  ⚠ ${m}`);
/**
 * 안내 글이 가리키는데 지금 화면에 없는 자리(`guideScript.ts`의 `SPOT_SELECTOR` 이름) — 알고 지나간다. 안내 글은 UI가 끝난 뒤
 * 다른 세션이 다시 쓴다(2026-12-11). 그 자리가 다시 생기면 이 목록에서 뺀다 — 빛을 다시 본다
 */
const DEAD_SPOTS = new Set(['squadNew', 'pickMode', 'sTutorial']);
const deadSeen = new Set<string>();

const email = `guide-ux-${randomUUID()}@samchess.test`;
const password = randomUUID();
const created = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
  method: 'POST',
  headers: { apikey: SUPABASE_SECRET_KEY, Authorization: `Bearer ${SUPABASE_SECRET_KEY}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ email, password, email_confirm: true }),
});
const uid = (await created.json() as { id: string }).id;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 700, height: 1400 } });
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(m.text()); });
// 가리킴 아이콘 그림이 없는 저장소에서는 404가 난다 — 「금빛 고리로 대신한다」로 정해 둔 것이다
page.on('response', (r) => {
  const path = new URL(r.url()).pathname;
  if (r.status() === 404 && path !== '/profile' && path !== '/ui/guide-target.png') errors.push(`404 ${path}`);
});
/** 내관이 들어올 때 부른 목소리 — 파일 이름(호칭 단 · 더빙)만 모은다 */
const voices: string[] = [];
page.on('request', (r) => { const m = /\/cityvoice\/(.+)\.mp3$/.exec(new URL(r.url()).pathname); if (m) voices.push(m[1]!); });
const lastVoice = async (): Promise<string | undefined> => { await page.waitForTimeout(200); return voices[voices.length - 1]; };
const shot = (name: string): Promise<Buffer> => page.screenshot({ path: `${SHOTS}/guide-${name}.png` });

/** 내관이 들어와 말풍선이 펴질 때까지 */
const waitIn = async (): Promise<void> => {
  await page.waitForSelector('.stw[data-guide][data-phase="in"]', { timeout: 15_000 });
  await page.waitForTimeout(800);
};
const stewardSrc = (): Promise<string | null> => page.getAttribute('.stw[data-guide] .stw-man', 'src');
/** 서버 계정의 본 안내 — 저장은 화면을 막지 않고 뒤에서 나가므로(쓰기 큐) `want`가 보일 때까지 잠깐 기다린다 */
const seenOnServer = async (want?: string): Promise<string[]> => {
  const until = Date.now() + 5_000;
  for (;;) {
    const seen = (await getProfile(uid))?.guide?.seen ?? [];
    if (!want || seen.includes(want as GuideId) || Date.now() > until) return seen;
    await new Promise((r) => setTimeout(r, 200));
  }
};
const patch = async (fn: (p: PlayerProfile) => PlayerProfile): Promise<void> => {
  await saveProfileTrusted(uid, quietRaid(fn((await getProfile(uid))!)));
  await page.reload({ waitUntil: 'networkidle' });
  await reenter(page);
};

/**
 * 안내가 `id`로 서는지 보고 끝까지 넘긴다 — 마디마다 가리킨 자리가 실제로 빛나고(`data-guide-glow`) 말풍선에 안 덮이는지,
 * 물러난 뒤 빛이 남지 않는지, 서버에 「들었다」가 남는지 본다. 돌려주는 것은 마디마다 가리킨 자리.
 */
async function guide(name: string, id: string, who?: { art: string; voice: string }): Promise<(string | null)[]> {
  await waitIn();
  const got = await page.getAttribute('.stw[data-guide]', 'data-guide');
  if (got !== id) fail(`${name}에서 ${id}가 아니라 ${got}`);
  // 내관 대신 그 자리의 사람이 선다(2026-11-13) — 그림과 목소리를 함께 본다(`guideScript.ts`의 `guideSpeaker`(갈래마다 — `CHAPTER_SPEAKER`))
  if (who) {
    if (!(await stewardSrc())?.endsWith(who.art)) fail(`${name}의 그림이 ${who.art}가 아니라 ${await stewardSrc()}`);
    if (await lastVoice() !== who.voice) fail(`${name}의 목소리가 ${who.voice}가 아니라 ${voices.slice(-2).join(',')}`);
    ok(`${name} — ${who.art} · ${who.voice}`);
  }
  const n = Number(await page.getAttribute('.stw[data-guide]', 'data-guide-lines'));
  const spots: (string | null)[] = [];
  for (let i = 0; i < n; i++) {
    await page.waitForTimeout(500);
    const spot = await page.evaluate(() => document.getElementById('frame')?.dataset.guideSpot ?? null);
    spots.push(spot);
    if (spot) {
      const lit = await page.$$eval('[data-guide-glow]', (els) => els.length);
      if (lit === 0 && DEAD_SPOTS.has(spot)) {
        if (!deadSeen.has(`${id}:${spot}`)) warn(`${name} ${i + 1}마디가 가리키는 ${spot}가 화면에 없다(안내 글 다시 쓰기의 몫)`);
        deadSeen.add(`${id}:${spot}`);
      } else if (lit === 0) fail(`${name} ${i + 1}마디가 ${spot}를 가리키는데 빛나는 것이 없다`);
      else if (DEAD_SPOTS.has(spot)) fail(`${name} — ${spot}가 다시 빛난다. DEAD_SPOTS에서 뺀다`);
    }
    if (spot && !DEAD_SPOTS.has(spot)) {
      // 「있는가」와 「보이는가」는 다른 검사다 — 빛나는 단추가 말풍선 밑에 깔리면 안 된다(`Steward.tsx`의 `dodge`)
      const covered = await page.evaluate(() => {
        const b = document.querySelector('.stw[data-guide] .stw-bubble')!.getBoundingClientRect();
        const g = document.querySelector('[data-guide-glow]')!.getBoundingClientRect();
        return Math.min(b.bottom, g.bottom) - Math.max(b.top, g.top) > 4 && Math.min(b.right, g.right) - Math.max(b.left, g.left) > 4;
      });
      if (covered) fail(`${name} ${i + 1}마디 — 빛나는 ${spot}를 말풍선이 덮는다`);
    }
    await shot(`${name}-${i + 1}`);
    const before = await page.getAttribute('.stw[data-guide]', 'data-guide-line');
    await page.click('.stw[data-guide] [data-action="guideNext"]', { force: true }); // 단추가 두근거려(`stw-next-beat`) 「멈출 때까지」 기다리면 끝이 없다
    // 누름이 먹었는가 — 다음 마디로 갔거나(마지막이면) 물러나기 시작했어야 한다. 안 먹었으면 그 순간을 남기고 한 번 더
    await page.waitForTimeout(250);
    const after = await page.evaluate(() => {
      const s = document.querySelector<HTMLElement>('.stw[data-guide]');
      return s ? `${s.dataset.phase}/${s.dataset.guideLine}` : 'gone';
    });
    if (after === `in/${before}`) {
      const hit = await page.evaluate(() => {
        const r = document.querySelector('.stw[data-guide] [data-action="guideNext"]')!.getBoundingClientRect();
        const el = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return el ? `${el.tagName}.${el.className}` : 'none';
      });
      console.log(`  ⚠ ${name} ${i + 1}마디 — [다음]이 안 먹었다(그 자리의 맨 위: ${hit}). 한 번 더 누른다`);
      await shot(`${name}-${i + 1}-missed`);
      await page.click('.stw[data-guide] [data-action="guideNext"]', { force: true });
    }
  }
  // 밀린 안내가 곧장 이어 설 수 있다(병영의 sortieOpen → sortieReady) — 이 안내가 물러난 것만 본다
  await page.waitForSelector(`.stw[data-guide="${id}"]`, { state: 'detached', timeout: 3_000 });
  if (!(await page.$('.stw[data-guide]')) && await page.$('[data-guide-glow]')) fail(`${name} — 물러났는데 빛이 남았다`);
  if (!(await seenOnServer(id)).includes(id)) fail(`${name} — ${id}가 서버에 안 남았다`);
  ok(`${name} — ${id} ${n}마디 · 가리킨 자리 ${spots.map((s) => s ?? '-').join(' · ')}`);
  return spots;
}

/** 메인의 가리킴 아이콘이 서 있는 곳 — 없으면 `null` */
const tourTarget = (): Promise<string | null> => page.evaluate(() =>
  document.querySelector<SVGElement>('[data-guide-target]')?.dataset.guideTarget ?? null);
/** 머리 판의 [도시로](`home`)는 언제나 메인으로 — 산 너머 건물에서는 산 너머로 (2026-12) */
const toMain = async (): Promise<void> => {
  await page.waitForSelector('.stw[data-guide]', { state: 'detached', timeout: 5_000 }).catch(() => undefined);
  for (let i = 0; i < 4 && !(await page.$('.scr-main')); i++) {
    await page.click('[data-action="home"]', { force: true });   // 머리 판도 배경과 함께 흔들리지 않지만, 물러나는 말풍선이 걷히는 동안 기다리지 않게
    await page.waitForSelector('.scr-main', { timeout: 3_000 }).catch(() => undefined);
  }
  await page.waitForSelector('.scr-main', { timeout: 5_000 });
};
const hot = async (place: string, wait: string): Promise<void> => {
  await page.click(`.city-hot[data-place="${place}"]`, { force: true }); // 배경과 함께 흔들려(드리프트) 멈추지 않는다
  await page.waitForSelector(wait);
};

try {
  console.log('▶ 계정 · 도시 · 가입 오프닝');
  // 자동화 브라우저에서는 안내가 꺼진다(`guidesEnabled`) — `?guide=1`로 켠다. 새로고침도 이 주소를 지킨다
  await page.goto(`${BASE}/?guide=1`, { waitUntil: 'networkidle' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'networkidle' });
  await page.click('[data-action="loginOpen"]');
  await page.fill('[data-field="email"]', email);
  await page.fill('[data-field="password"]', password);
  await page.click('[data-action="enter"]');
  await page.waitForSelector('.scr-new', { timeout: 20_000 });
  // 하늘 층이 걷히는 동안 채운 글이 사라지는 일이 있어 — 단추가 켜질 때까지 다시 채운다
  const cityName = `안내성${Math.floor(Math.random() * 9000 + 1000)}`;
  for (let i = 0; i < 5 && !(await page.$('.scr-new .newgame-form .btn.primary:not([disabled])')); i++) {
    await page.fill('.scr-new .newgame-form input', cityName);
    await page.waitForTimeout(500);
  }
  await page.click('.scr-new .newgame-form .btn.primary');
  await page.click('[data-action="openingEnter"]', { timeout: 40_000 });
  await page.waitForSelector('#frame:not([data-arrive]) .scr-main', { timeout: 10_000 });

  console.log('▶ [가] 둘러보기 — 인사 → 궁궐 → 장터 → 대자보 → 병영');
  await waitIn();
  if (!(await stewardSrc())?.endsWith('steward-1.png')) fail(`Lv1인데 내관 그림이 ${await stewardSrc()}`);
  if (await lastVoice() !== '1.KR') fail(`Lv1 내관이 「주공」(1.KR)이 아니라 ${voices.join(',')}로 불렀다`);
  const [mb, fb] = [(await (await page.$('.stw[data-guide] .stw-man'))!.boundingBox())!, (await (await page.$('#frame'))!.boundingBox())!];
  if (Math.abs(mb.y + mb.height - (fb.y + fb.height)) > 2 || mb.x + mb.width > fb.x + fb.width) fail('내관이 프레임 오른쪽 아래에 붙어 있지 않다');
  ok(`내관 Lv1 그림 · 목소리 1.KR(주공) · 오른쪽 아래 (${Math.round(mb.width)}×${Math.round(mb.height)})`);
  const intro = await guide('intro', 'main.intro');
  if (intro[intro.length - 1] !== 'palace') fail(`인사의 끝이 궁궐을 가리키지 않는다 — ${intro.join(',')}`);
  if (await tourTarget() !== 'palace') fail(`인사 뒤 가리킴 아이콘이 궁궐이 아니라 ${await tourTarget()}`);
  await shot('tour-palace');
  ok('가리킴 아이콘 — 궁궐');
  await page.reload({ waitUntil: 'networkidle' });
  await reenter(page);
  await page.waitForTimeout(2_000);
  if (await page.$('.stw[data-guide]')) fail('새로고침했더니 인사가 다시 나왔다');
  ok('본 것이 서버에 남고, 새로고침해도 다시 안 나온다');

  await hot('palace', '[data-action="officers"]');
  await guide('palace', 'palace.intro');
  await toMain();
  await guide('tour-market', 'tour.market');
  if (await tourTarget() !== 'market') fail(`가리킴 아이콘이 장터가 아니라 ${await tourTarget()}`);
  await page.click('.city-hot[data-place="market"]', { force: true });
  await page.waitForSelector('[data-action="openMerc"]');
  await guide('market', 'market.intro');
  await toMain();
  await guide('tour-board', 'tour.board');
  if (await tourTarget() !== 'board') fail(`가리킴 아이콘이 대자보가 아니라 ${await tourTarget()}`);
  await hot('ranking', '[data-action="collection"]');
  await guide('board', 'board.intro');
  await toMain();
  await guide('tour-barracks', 'tour.barracks');
  if (await tourTarget() !== 'barracks') fail(`가리킴 아이콘이 병영이 아니라 ${await tourTarget()}`);
  await shot('tour-barracks');

  console.log('▶ [나] 병영 — 병영 · 튜토리얼 목록 → 출정 열림 · 부대 관리 · 출정');
  // [출진 준비](`prepare`)는 출정 튜토리얼을 다 끝낼 때까지 잠겨 있다(2026-12-01) — 부대 관리는 그 뒤에 본다
  await hot('barracks', '[data-action="prepare"]');
  // 잠긴 [출진 준비]의 까닭을 무관이 먼저 한 마디로 말한다(`Say` sortieBlocked, 120ms) — 안내(700ms)는 다른 사람이 서 있으면 기다리므로(`HOLD_SELECTOR`)
  // 그 말을 넘겨야 barracks.intro가 선다
  await page.waitForSelector('.stw[data-say="sortieBlocked"][data-say-code="tutorial.required"][data-phase="in"]', { timeout: 10_000 });
  await page.waitForTimeout(600);
  if (await page.$('.stw[data-guide][data-phase="in"]')) fail('까닭 말과 안내가 함께 섰다');
  await page.click('.stw[data-say="sortieBlocked"] [data-action="guideNext"]', { force: true });
  ok('병영 — 잠긴 [출진 준비]의 까닭(sortieBlocked · tutorial.required)이 먼저 서고, 안내는 그 뒤를 기다린다');
  await guide('barracks', 'barracks.intro', { art: 'guide-army-1.png', voice: 'army-1.KR' });
  if (!await page.$('[data-action="prepare"][disabled]')) fail('튜토리얼 전인데 [출진 준비]가 열려 있다');
  await page.click('[data-action="tutorial"]:not([data-tutorial])');
  await page.waitForSelector('[data-tutorial="basic-1"]');
  await guide('tutorials', 'tutorial.list');
  await toMain();
  if (await tourTarget() !== null) fail(`둘러보기를 다 돌았는데 가리킴 아이콘이 ${await tourTarget()}에 남았다`);
  ok('둘러보기를 다 돌면 가리킴 아이콘이 사라진다');
  // 출정 튜토리얼을 끝냈다 · 공격대 · 수성군을 하나씩(3명씩) — 수비군이 서야 출정이 열린다. 서버 소유라 서버 쪽에서 적는다
  await patch((p) => ({ ...withGarrisons(p), tutorial: { done: [...SORTIE_TUTORIALS] } }));
  await hot('barracks', '[data-action="prepare"]:not([disabled])');
  await guide('barracks-open', 'barracks.sortieOpen');
  // 수비군까지 서 있어 「출정 준비가 끝났다」가 이어 설 수 있다 — 서면 듣는다
  const ready = await page.waitForSelector('.stw[data-guide][data-phase="in"]', { timeout: 3_000 }).then(() => true).catch(() => false);
  if (ready) await guide('barracks-ready', 'barracks.sortieReady');
  await page.click('[data-action="prepare"]');
  await page.waitForSelector('[data-screen="squads"]');
  await guide('squads', 'squads.intro');
  if (await page.$('[data-guide-cue]')) fail('공격대가 이미 섰는데 부대 관리에 표지가 섰다');
  await page.click('[data-action="march"]');
  await page.waitForSelector('[data-screen="sortie"]');
  await guide('sortie', 'sortie.intro');
  await toMain();

  console.log('▶ [다] 도시 키우기 — 증축할 채비 → Lv2 → 궁궐 → 장수 레벨업');
  // 증축 조건을 채운다 — 장수 20명 더 · 자재 · 전투 승리(Lv2부터 승리 1이 든다)
  await patch((p) => {
    const any = Object.values(p.roster)[0]!;
    const extra = OFFICERS.filter((o) => o.grade !== 'E' && !p.roster[o.id as keyof typeof p.roster]).slice(0, 20);
    return { ...p, materials: 99, battleWins: 99, roster: { ...p.roster, ...Object.fromEntries(extra.map((o) => [o.id, { ...any, officer: o.id, level: 1, growth: [] }])) } } as PlayerProfile;
  });
  await guide('city-ready', 'city.ready');
  await patch((p) => ({ ...p, cityLevel: 2, materials: 0 }));
  await guide('lv2', 'city.lv2');
  await hot('palace', '[data-action="officers"]');
  await guide('palace-grow', 'palace.grow');
  // 거느린 장수 전원에게 카드를 준다 — 한 명만 주면 그 장수가 장수 일람의 둘째 쪽에 서는 날이 있어(25명 · 3쪽) 첫 쪽에 도장이 없다
  await patch((p) => ({ ...p, cards: { ...p.cards, ...Object.fromEntries(Object.keys(p.roster).map((id) => [id, 99])) } }));
  await hot('palace', '[data-action="officers"]');
  await page.click('[data-action="officers"]');
  // 장수 일람의 첫 안내(2026-11-14) — 「장수를 하나 눌러 보소서」 → 상세의 파트마다(팝업 위에 선다) → 닫으면 레벨업
  await guide('officers', 'officers.intro');
  await page.click('.ofc-rows .ofc-row');
  await page.waitForSelector('.ofcard');
  await guide('officer-card', 'officer.card');
  await page.click('.ofcard [data-action="closeCard"]');
  await page.waitForSelector('.ofcard', { state: 'detached' });
  await guide('officers', 'officer.levelup');
  await toMain();

  console.log('▶ 마을 — [마을로] · 지은 건물 · 처음 들어갈 때');
  await patch((p) => ({ ...p, buildings: { ...p.buildings, academy: 1 } }));
  await waitIn();
  if (await page.getAttribute('.stw[data-guide]', 'data-guide') !== 'town.open') fail(`건물을 지었는데 ${await page.getAttribute('.stw[data-guide]', 'data-guide')}`);
  await shot('town-open');
  // 말풍선을 닫지 않고 바로 [마을로]를 누른다 — 판을 막지 않는다
  await page.click('.city-gate', { force: true });
  await page.waitForSelector('.city-hots[data-view="ext"]');
  const enter = await guide('town-enter', 'town.enter');
  if (enter[0] !== 'built') fail(`산 너머 첫 마디가 지은 건물을 가리키지 않는다 — ${enter.join(',')}`);
  await page.click('.city-hot[data-place="farm"]', { force: true });
  await page.waitForTimeout(2_000);
  if (await page.$('.stw[data-guide]')) fail('안 지은 농지에 들어갔는데 안내가 섰다');
  await page.click('[data-action="home"]');
  await page.waitForSelector('.city-hots[data-view="ext"]');
  await page.click('.city-hot[data-place="academy"]', { force: true });
  await guide('academy', 'building.academy', { art: 'guide-school.png', voice: '1.KR' });   // 학사는 그림만 — 목소리는 내관
  ok('안 지은 건물에서는 안 나오고, 지은 건물에 처음 들어가면 나온다');
  await page.click('[data-action="home"]');
  await page.waitForSelector('.city-hots[data-view="ext"]');
  await page.click('.city-gate', { force: true });
  await page.waitForSelector('.city-hots[data-view="core"]');

  console.log('▶ 대자보 — 컬렉션을 채울 수 있게 됐을 때');
  const cardSlot = COLLECTIONS.flatMap((c) => c.slots).find((s) => s.kind === 'card')!;
  await patch((p) => ({ ...p, cards: { ...p.cards, [cardSlot.id]: 3 } }));
  await hot('ranking', '[data-action="collection"]');
  await guide('board-collection', 'board.collection');
  await toMain();

  console.log('▶ 진급 · 황제 등극 · 밀어서 건너뛰기');
  await patch((p) => ({ ...p, cityLevel: 3 }));
  await waitIn();
  if (!(await stewardSrc())?.endsWith('steward-2.png')) fail(`Lv3인데 내관 그림이 ${await stewardSrc()}`);
  if (await lastVoice() !== '2.KR') fail(`Lv3 내관이 「장군」(2.KR)이 아니라 ${voices.join(',')}로 불렀다`);
  await guide('lv3', 'city.lv3');
  await patch((p) => {
    const any = Object.values(p.roster)[0]!;
    return { ...p, roster: { ...p.roster, 'heon-je': { ...any, officer: 'heon-je', level: 1, growth: [] } } } as PlayerProfile;
  });
  await waitIn();
  if (await page.getAttribute('.stw[data-guide]', 'data-guide') !== 'emperor') fail(`헌제를 들였는데 ${await page.getAttribute('.stw[data-guide]', 'data-guide')}`);
  // 군주가 황제가 되는 것이 아니라 황제를 모신다(2026-10-23) — 호칭 · 목소리는 도시 레벨 그대로(Lv3 → 장군)
  const first = (await page.textContent('[data-field="guideText"]')) ?? '';
  if (!first.includes('장군') || !first.includes('모시게') || first.includes('폐하')) fail(`황제를 모신 첫 마디가 이상하다 — 「${first}」`);
  if (await lastVoice() !== '2.KR') fail(`헌제를 모신 계정의 내관이 ${voices.slice(-2).join(',')}로 불렀다 — 도시 레벨(2.KR)이어야 한다`);
  const drag = async (dist: number): Promise<void> => {
    const b = (await (await page.$('.stw[data-guide] .stw-man'))!.boundingBox())!;
    const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) { await page.mouse.move(x + (dist * i) / 8, y); await page.waitForTimeout(30); }
    if (dist > 100) await shot('emperor-dragging');
    await page.mouse.up();
  };
  await drag(40);
  await page.waitForTimeout(400);
  if (await page.getAttribute('.stw[data-guide]', 'data-phase') !== 'in' || await page.getAttribute('.stw[data-guide]', 'data-guide-line') !== '0') fail('조금 끌었는데 안내가 넘어갔다');
  await drag(260);
  await page.waitForSelector('.stw[data-guide]', { state: 'detached', timeout: 3_000 });
  if (!(await seenOnServer('emperor')).includes('emperor')) fail('밀어서 건너뛰었는데 「들었다」로 안 남았다');
  ok('Lv3 steward-2 · 2.KR · 헌제를 모셨다(호칭 · 목소리는 도시 레벨 그대로) · 조금 끌면 제자리 · 멀리 밀면 건너뛰고 들은 것으로 남는다');

  console.log('▶ [사용 안내] — 3단 분류(메인 화면 · 건물 → 메인의 여덟 갈래 → 안내) · 다시 듣기 · 등장 · 퇴장 연출');
  await page.click('[data-action="info"]');
  await page.waitForSelector('[data-modal="guideReplay"]');
  const R = '[data-modal="guideReplay"]';
  const attrs = (sel: string, key: string) => page.$$eval(sel, (els, k) => els.map((e) => (e as HTMLElement).dataset[k] ?? ''), key);
  const shelves = guideShelves({ guide: { seen: await seenOnServer() as GuideId[] } } as PlayerProfile);
  const main = shelves.find((x) => x.chapter === 'main')!;
  // 처음 열면 메인 화면의 2단이 펼쳐지고, 첫 갈래(첫 인사)의 안내가 오른쪽에 — 붓질은 그 갈래의 색(첫 인사 = 5 옥색)
  if (await page.getAttribute(`${R} [data-field="guideChapters"]`, 'data-level') !== '2') fail('처음 열었는데 메인 화면의 2단이 아니다');
  const topics = await attrs(`${R} [data-guide-topic]`, 'guideTopic');
  if (topics.join(',') !== main.topics.map((g) => g.topic).join(',')) fail(`2단 ${topics.join(',')} ≠ ${main.topics.map((g) => g.topic).join(',')}`);
  const items = await attrs(`${R} [data-guide]`, 'guide');
  if (items.join(',') !== main.topics[0]!.ids.join(',')) fail(`첫 갈래의 안내 ${items.join(',')} ≠ ${main.topics[0]!.ids.join(',')}`);
  const bg = await page.$eval(`${R} [data-guide]`, (e) => getComputedStyle(e).backgroundImage);
  if (!bg.includes('era-stroke-b-5')) fail(`첫 인사 단추의 바탕이 옥색 붓질이 아니다 — ${bg}`);
  await shot('replay-list');
  // 다른 갈래 — 단추 색이 그 갈래 것으로 바뀐다
  if (main.topics.length > 1) {
    const g = main.topics[1]!;
    await page.click(`${R} [data-guide-topic="${g.topic}"]`);
    const ids = await attrs(`${R} [data-guide]`, 'guide');
    if (ids.join(',') !== g.ids.slice(0, 5).join(',')) fail(`${g.topic} 갈래의 안내 ${ids.join(',')} ≠ ${g.ids.join(',')}`);
  }
  // 「처음으로」 — 1단(메인 화면 · 건물). 건물은 1단에서 곧장 3단이고 다섯 개씩 쪽을 넘긴다
  await page.click(`${R} [data-action="guideChaptersBack"]`);
  const groups = await attrs(`${R} [data-guide-group]`, 'guideGroup');
  if (groups.join(',') !== shelves.map((x) => x.chapter).join(',')) fail(`1단 ${groups.join(',')} ≠ ${shelves.map((x) => x.chapter).join(',')}`);
  const building = shelves.find((x) => x.chapter !== 'main');
  if (building) {
    await page.click(`${R} [data-guide-group="${building.chapter}"]`);
    const ids = await attrs(`${R} [data-guide]`, 'guide');
    if (ids.join(',') !== building.ids.slice(0, 8).join(',')) fail(`${building.chapter}의 안내 ${ids.join(',')} ≠ ${building.ids.join(',')}`);
    if (building.ids.length > 8 && !await page.$(`${R} [data-field="guidePager"]`)) fail('여덟 개가 넘는데 쪽 넘김이 없다');
    await shot('replay-building');
  }
  await page.click(`${R} [data-guide-group="main"]`);
  await page.click(`${R} [data-guide="main.intro"]`);
  // 들어오는 연출 — 내관의 가로 자리 · 투명도. 오른쪽 바깥에서 왼쪽으로, 흐렸다 진해져야 한다(기다리는 동안은 숨어 있다)
  const xs: { x: number; o: number }[] = [];
  for (let i = 0; i < 9; i++) {
    xs.push(await page.evaluate(() => {
      const m = document.querySelector<HTMLElement>('.stw[data-guide] .stw-man');
      return m && getComputedStyle(m).visibility !== 'hidden' ? { x: Math.round(m.getBoundingClientRect().x), o: Number(getComputedStyle(m).opacity) } : { x: -1, o: 0 };
    }));
    await page.waitForTimeout(90);
  }
  const moving = xs.filter((s) => s.x > 0);
  if (!(moving.length > 2 && moving[0]!.x > moving[moving.length - 1]!.x && moving[0]!.o < 1)) fail(`들어오는 연출이 안 보인다 — ${JSON.stringify(xs)}`);
  await waitIn();
  if (Number(await page.getAttribute('.stw[data-guide]', 'data-guide-lines')) !== intro.length) fail('다시 듣기가 인사 전체가 아니다');
  for (let i = 0; i < intro.length; i++) { await page.click('.stw[data-guide] [data-action="guideNext"]', { force: true }); await page.waitForTimeout(120); }
  const outs: number[] = [];
  for (let i = 0; i < 4; i++) {
    outs.push(await page.evaluate(() => Math.round(document.querySelector('.stw[data-guide] .stw-man')?.getBoundingClientRect().x ?? -1)));
    await page.waitForTimeout(90);
  }
  const outMoving = outs.filter((x) => x > 0);
  if (outMoving.length > 1 && outMoving[0]! >= outMoving[outMoving.length - 1]!) fail(`물러나는 연출이 오른쪽이 아니다 — ${outs.join(',')}`);
  await page.waitForSelector('.stw[data-guide]', { state: 'detached', timeout: 3_000 });
  ok(`1단 ${groups.join(' · ')} · 메인 2단 ${topics.join(' · ')} · 들어온다 x ${moving.map((s) => s.x).join('→')} · 물러난다 x ${outs.join('→')}`);

  // 건물 안에서 열면 그 건물 칸이 펼쳐져 있다(2026-10-23 기획자) — 장터. 칸 테두리는 금빛 밧줄
  console.log('▶ 장터에서 [사용 안내] — 장터 칸이 펼쳐져 있다');
  await page.waitForSelector('.stw[data-guide]', { state: 'detached', timeout: 10_000 }).catch(() => undefined);
  await page.click('.city-hot[data-place="market"]', { force: true });
  await page.waitForSelector('.scr-market', { timeout: 10_000 });
  await page.waitForSelector('.stw[data-guide]', { state: 'detached', timeout: 10_000 }).catch(() => undefined);
  await page.click('.scr-market [data-action="info"]');
  await page.waitForSelector(`${R} [data-guide-group="market"].on`, { timeout: 3_000 })
    .catch(() => fail('장터에서 열었는데 장터 칸이 펼쳐져 있지 않다'));
  const marketItems = await attrs(`${R} [data-guide]`, 'guide');
  if (marketItems.join(',') !== 'market.intro') fail(`장터 칸의 안내가 ${marketItems.join(',')}`);
  const rope = await page.$eval(`${R} .gdr-row`, (e) => getComputedStyle(e).borderImageSource);
  if (!rope.includes('frame-gold-1')) fail(`칸 테두리가 금빛 밧줄이 아니다 — ${rope}`);
  await shot('replay-market');
  // 왼쪽 칸이 아홉(1단 아홉 · 「처음으로」 + 메인 여덟)이어도 굴리지 않는다 — 이 계정은 칸이 적어, 첫 줄을 아홉까지 복제해 잰다
  const over = await page.$eval(`${R} [data-field="guideChapters"]`, (ul) => {
    const li = ul.querySelector('li')!;
    while (ul.children.length < 9) ul.appendChild(li.cloneNode(true));
    return ul.scrollHeight - ul.clientHeight;
  });
  if (over > 1) fail(`왼쪽 칸이 아홉이면 ${over}px 넘쳐 굴러간다`);
  await shot('replay-nine');
  await page.click('[data-action="guideReplayClose"]');
  ok('장터 칸이 펼쳐져 있다 · market.intro · 칸 테두리 금빛 밧줄');

  if (errors.length) fail(`콘솔 · 404 — ${errors.join(' | ')}`);
  if (deadSeen.size) console.log(`  ⚠ 화면에 없는 자리를 가리키는 안내 마디 — ${[...deadSeen].join(' · ')}`);
  console.log(`\n✓ 안내 내관 UX 끝 — 그림 ${SHOTS}/guide-*.png`);
} catch (e) {
  console.error(`✗ ${e instanceof Error ? e.message : e}`);
  await shot('fail').catch(() => undefined);
  process.exitCode = 1;
} finally {
  await browser.close();
  await pool.query('delete from profiles where uid = $1', [uid]).catch(() => undefined);
  await pool.end();
  await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${uid}`, {
    method: 'DELETE',
    headers: { apikey: SUPABASE_SECRET_KEY, Authorization: `Bearer ${SUPABASE_SECRET_KEY}` },
  });
}
