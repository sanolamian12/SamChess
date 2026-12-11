/**
 * 컬렉션 UX 확인 — 목록 · 거르기 · 쪽 넘김 · 상세 · 칸 등록 · 완성 축하 · 낙관 (2026-10-13, `Design/컬렉션_기획.md` §7 ·
 * 2026-12-11 다시 맞춤 — 12-09 ~ 12-10의 화면 개편: 순위 · [랭킹 보기] · 검색 · 정렬 · 옛 쪽 줄(`collection-pager`)을 걷고
 * 상단 판 네 칸 · 위아래 꺾쇠(`PageArrow`) · 좌우 꺾쇠 거르기(전체 · 진행 중 · 수집 완료) · 죽간 위 종이 + 수집 판 다섯 자리)
 *
 *   SHOTS=<dir> [BASE=http://localhost:5173] [API_PORT=8797] [UI_LANG=en] [STROKE=a] node --env-file=.env tools/collection_ux.ts
 *
 * `UI_LANG`을 주면 그 언어 화면으로 돈다(2026-10-14, 컬렉션 다국어) — 제목이 줄에서 잘리는가는 언어마다 다르다.
 * 등록 확인창의 크기는 언어와 무관하게 같아야 해서 끝에서 열 언어를 한 번씩 돌려 잰다(Vite 개발 서버의 `/src/i18n/index.ts`를 불러 `setLang`).
 *
 * 필요한 것: `npm run dev`(5173 — `BASE`로 바꿀 수 있다) · 새 코드의 `server-api`. `API_PORT`를 주면 브라우저의 계정 API 요청
 * (8787)을 그 포트로 돌린다 — 이미 떠 있는 낡은 서버를 내리지 않고 새 경로(`/collection/register`)를
 * 시험할 때 쓴다.
 *
 * 시험 계정을 Admin API로 만들고 계정을 서버 쪽에서 심는다 — **도원결의를 지금 바로 채울 수 있게**
 * (유비 · 관우 · 장비 여분 1장씩), 여포 컬렉션은 물건만 있고 여포 카드는 보관함에 한 장(=본체뿐)으로,
 * 그리고 두 개는 이미 완성 · 둘은 등록 중으로. 끝나면 계정을 지운다.
 */
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { COLLECTIONS } from '@samchess/data';
import { newInstance } from '@samchess/meta';
import type { OfficerId } from '@samchess/rules';
import { getProfile, saveProfileTrusted } from '../packages/server-api/src/profileStore.ts';
import { quietRaid } from './quietRaid.ts';
import { reenter } from './reenter.ts';
import { shotDir } from './shotDir.ts';

const BASE = process.env['BASE'] ?? 'http://localhost:5173';
const API_PORT = process.env['API_PORT'];
const SUPABASE_URL = process.env['SUPABASE_URL']!;
const SUPABASE_SECRET_KEY = process.env['SUPABASE_SECRET_KEY']!;
const SHOTS = process.env['SHOTS'] ?? shotDir('collection_ux');   // 안 주면 OS 임시 폴더(저장소 맨 위에 쌓이지 않게)
const LIST = '[data-field="collection-list"]';

function fail(m: string): never { throw new Error(m); }
const ok = (m: string) => console.log(`  ✓ ${m}`);
const step = (m: string) => console.log(`\n▶ ${m}`);
const byTitle = (title: string) => COLLECTIONS.find((c) => c.title === title) ?? fail(`컬렉션 「${title}」이 데이터에 없다`);

const email = `collection-ux-${randomUUID()}@samchess.test`;
const password = randomUUID();
const created = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
  method: 'POST',
  headers: { apikey: SUPABASE_SECRET_KEY, Authorization: `Bearer ${SUPABASE_SECRET_KEY}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ email, password, email_confirm: true }),
});
const uid = (await created.json() as { id: string }).id;

const browser = await chromium.launch();
const page = await browser.newPage({
  viewport: { width: Number(process.env['VW'] ?? 700), height: Number(process.env['VH'] ?? 1100) },
});
const UI_LANG = process.env['UI_LANG'];
if (UI_LANG) await page.addInitScript((l) => { try { localStorage.setItem('samchess.lang', l); } catch { /* 없다 */ } }, UI_LANG);
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(m.text()); });
if (API_PORT) {
  await page.route('http://localhost:8787/**', (route) =>
    route.continue({ url: route.request().url().replace('localhost:8787', `localhost:${API_PORT}`) }));
}
const shot = (name: string) => page.screenshot({ path: `${SHOTS}/${name}.png` });
const state = (sel: string) => page.getAttribute(sel, 'data-state');

/** 목록 쪽 넘김 — 위아래 꺾쇠(`PageArrow`). 쪽 번호가 없어 첫 줄이 바뀌는 것으로 넘어간 것을 안다 */
async function turn(dir: 'prev' | 'next'): Promise<void> {
  const before = await page.getAttribute(`${LIST} .clx-row >> nth=0`, 'data-collection');
  await page.click(`${LIST} .page-arrow[data-action="${dir}Page"]`);
  await page.waitForFunction(([sel, b]) =>
    document.querySelector(`${sel} .clx-row`)?.getAttribute('data-collection') !== b, [LIST, before] as const, { timeout: 5000 });
}
async function toFirstPage(): Promise<void> {
  while (await page.$(`${LIST} [data-action="prevPage"]:not([disabled])`)) await turn('prev');
}
/** 그 컬렉션의 줄이 있는 쪽으로 — 검색이 걷혀(12-09) 첫 쪽부터 넘겨 찾는다 */
async function findRow(id: string): Promise<void> {
  if (await page.$(`${LIST} .clx-row[data-collection="${id}"]`)) return;
  await toFirstPage();
  while (!(await page.$(`${LIST} .clx-row[data-collection="${id}"]`))) {
    if (!(await page.$(`${LIST} [data-action="nextPage"]:not([disabled])`))) fail(`목록 어느 쪽에도 ${id} 줄이 없다`);
    await turn('next');
  }
}
async function openDetail(id: string): Promise<void> {
  await findRow(id);
  await page.click(`${LIST} .clx-row[data-collection="${id}"]`);
  await page.waitForSelector(`[data-modal="collection"] .clx-paper[data-collection="${id}"]`, { timeout: 5000 });
}
async function closeDetail(): Promise<void> {
  await page.click('[data-action="closeCollection"]');
  await page.waitForSelector('[data-modal="collection"]', { state: 'detached', timeout: 5000 });
}

try {
  // `STROKE=a`면 시대 칩을 A(검은 획을 물들인 것)로 — 기획자가 A · B를 견주는 동안의 통로(`CollectionScreen`의 `ERA_STROKE`)
  await page.goto(process.env['STROKE'] ? `${BASE}/?stroke=${process.env['STROKE']}` : BASE, { waitUntil: 'networkidle' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'networkidle' });
  await page.click('[data-action="loginOpen"]');
  await page.fill('[data-field="email"]', email);
  await page.fill('[data-field="password"]', password);
  await page.click('[data-action="enter"]');
  await page.waitForSelector('.scr-new, .scr-main', { timeout: 20_000 });
  if (await page.$('.scr-new')) {
    await page.fill('.scr-new .newgame-form input', `수집실험-${randomUUID().slice(0, 4)}`);
    await page.click('.scr-new .newgame-form .btn.primary');
    // 가입 오프닝(대사 · 장수 W 대형, 약 14초)을 지나야 메인이다 — 끝의 [성 안으로 들어가기]
    await page.click('[data-action="openingEnter"]', { timeout: 40_000 });
    await page.waitForSelector('#frame:not([data-arrive]) .scr-main', { timeout: 10_000 }); // 메인이 자리 잡는 1초 연출이 끝난 뒤
  }

  step('계정을 심는다 — 도원결의를 바로 채울 수 있게, 둘은 완성 · 둘은 등록 중');
  const stored = (await getProfile(uid))!;
  const DOWON = byTitle('도원결의');
  const LUBU = byTitle('인중여포 마중적토');
  const done1 = byTitle('황건적 토벌'); const done2 = byTitle('계교 전투');
  const part = byTitle('관도대전');
  // 칸이 가장 많은 컬렉션 — 셋은 등록됨 · 넷째는 낼 수 있음(여분 1장 = 보관함이면 본체라 2장) · 나머지는 막힘
  const MOST = [...COLLECTIONS].sort((a, b) => b.slots.length - a.slots.length)[0]!;
  // 여포 컬렉션의 물건 칸 — 12-10에 방천화극이 빠져 적토마(아이템) 하나다. 이름을 박지 않고 데이터에서 읽는다
  const lubuGoods = LUBU.slots.filter((s) => s.kind !== 'card').map((s) => s.id);
  if (lubuGoods.length === 0) fail('인중여포 마중적토에 병기 · 아이템 칸이 없다 — 시험 설계를 다시 본다');
  const roster = { ...stored.roster };
  for (const id of ['yu-bi', 'gwan-u', 'jang-bi', 'jin-gung', 'go-sun'] as OfficerId[]) roster[id] = newInstance(id);
  // 여포는 **보관함의 본체 한 장뿐**이어야 칸이 막힌다 — 새 계정의 시작 장수는 무작위라 여포가 풀에 들어 있으면 심은 카드가
  // 여분이 되어 칸이 열린다(2026-10-14, 일본어 실행에서 두 번 연속 — 언어가 아니라 계정 탓이었다)
  delete roster['yeo-po' as OfficerId];
  await saveProfileTrusted(uid, quietRaid({
    ...stored,
    roster,
    cards: { ...stored.cards, ['yu-bi' as OfficerId]: 1, ['gwan-u' as OfficerId]: 1, ['jang-bi' as OfficerId]: 1,
      ['yeo-po' as OfficerId]: 1, ['jin-gung' as OfficerId]: 2, [MOST.slots[3]!.id as OfficerId]: 2 },
    // 병기 · 아이템도 보관함의 낱개다(2026-11-28)
    marketOwned: { ...stored.marketOwned, ...Object.fromEntries(lubuGoods.map((id) => [id, 1])) },
    collection: {
      slots: {
        [done1.id]: done1.slots.map((_, i) => i), [done2.id]: done2.slots.map((_, i) => i),
        [part.id]: [0, 1, 2], [MOST.id]: [0, 1, 2],
      },
      completedAt: { [done1.id]: Date.now() - 3600_000, [done2.id]: Date.now() - 60_000 },
    },
  }));
  await page.reload({ waitUntil: 'networkidle' });
  await reenter(page);

  step('메인 → 대자보 → 컬렉션');
  await page.click('[data-place="ranking"]', { force: true });
  await page.waitForSelector('[data-screen="board"]', { timeout: 15_000 });
  await page.waitForSelector('.rk-loading', { state: 'detached', timeout: 15_000 }).catch(() => {});
  await shot('clx-00-board');
  await page.click('[data-action="collection"]');
  await page.waitForSelector('[data-screen="collection"]');
  await page.waitForSelector(`${LIST}[data-steady="1"]`, { timeout: 10_000 });
  await shot('clx-01-list');
  {
    // 상단 판 네 칸(12-09 — 옛 순위 · [랭킹 보기] · 검색 · 정렬은 걷었다)
    const done = (await page.textContent('[data-field="collection-summary"] [data-field="done"] b'))?.replace(/\s/g, '');
    if (done !== `2/${COLLECTIONS.length}`) fail(`상단 판 완성 수가 「2 / ${COLLECTIONS.length}」가 아니다 — ${done}`);
    const pts = Number((await page.textContent('[data-field="collection-summary"] [data-field="points"] b'))?.replace(/[^\d]/g, ''));
    if (pts !== done1.points + done2.points) fail(`상단 판 승점이 ${pts}다 — 완성 둘의 합 ${done1.points + done2.points}이어야 한다`);
    ok(`상단 판 — 완성 ${done} · 승점 ${pts}`);
  }
  // 들어오면 「지금 채울 수 있는」 첫 줄의 쪽으로 넘긴다(11-23) — 그 쪽에 금빛 · 초록 네온 줄이 있다
  if (!(await page.$(`${LIST} .clx-row[data-beckon]`))) fail('들어온 쪽에 채울 수 있는 줄(data-beckon)이 없다 — 첫 그런 줄의 쪽으로 넘겨야 한다');
  ok('들어온 쪽 = 채울 수 있는 줄이 있는 쪽');
  await findRow(done1.id);
  if (await state(`.clx-row[data-collection="${done1.id}"]`) !== 'done') fail('완성한 컬렉션이 「완료」로 안 그려진다');
  if (!(await page.$(`.clx-row[data-collection="${done1.id}"] [data-field="clear"]`))) fail('완성한 줄에 체크 표시(clear)가 없다');
  await findRow(DOWON.id);
  if (await state(`.clx-row[data-collection="${DOWON.id}"]`) !== 'none') fail('도원결의가 「등록 전」이 아니다');
  if (await page.getAttribute(`.clx-row[data-collection="${DOWON.id}"]`, 'data-beckon') !== 'complete') fail('도원결의(지금 다 채울 수 있음)가 초록 네온(complete)이 아니다');
  await findRow(part.id);
  if (await state(`.clx-row[data-collection="${part.id}"]`) !== 'partial') fail('관도대전이 「진행」이 아니다');
  ok('목록 — 상태 셋(none · partial · done) · 완성 체크 · 채울 수 있는 줄 네온이 속성으로 선다');

  step('목록 전 쪽 — 제목이 줄에 드는가 · 한 쪽이 판에 드는가 · 쪽을 넘겨도 판 높이가 그대로인가');
  {
    await toFirstPage();
    const cut: string[] = [];
    const heights = new Set<number>();
    let seen = 0, worstOver = 0, fullPages = 0, pages = 0, perPage = 0;
    for (;;) {
      pages++;
      const m = await page.evaluate((sel) => {
        const list = document.querySelector(sel) as HTMLElement;
        const box = list.querySelector('.clx-rows') as HTMLElement;
        const rows = [...box.querySelectorAll('.clx-row')];
        return {
          n: rows.length,
          h: Math.round(list.getBoundingClientRect().height),
          // 마지막 줄의 밑변이 줄 칸 안에 드는가 — 판 · 줄 칸의 scrollHeight는 못 쓴다: 판에는 일부러 테 밖에 걸친 위아래 꺾쇠
          // (`.page-arrow-row`, absolute)가, 줄 칸에는 네온 자리 밑 여백(`.clx-rows` padding-bottom .25rem)이 잡힌다(12-11 실측 — 줄은 들고 여백만 4px 눌린다)
          over: rows.length ? Math.ceil(rows[rows.length - 1]!.getBoundingClientRect().bottom - box.getBoundingClientRect().bottom) : 0,
          cut: rows.map((r) => r.querySelector('.clx-title') as HTMLElement)
            .filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent ?? ''),
        };
      }, LIST);
      seen += m.n;
      perPage = Math.max(perPage, m.n);
      heights.add(m.h);
      cut.push(...m.cut);
      if (m.n === perPage) { fullPages++; worstOver = Math.max(worstOver, m.over); }
      if (!(await page.$(`${LIST} [data-action="nextPage"]:not([disabled])`))) break;
      await turn('next');
    }
    if (seen !== COLLECTIONS.length) fail(`쪽을 다 넘겨 본 줄이 ${seen}개다 — ${COLLECTIONS.length}개여야 한다`);
    if (pages !== Math.ceil(COLLECTIONS.length / perPage)) fail(`${pages}쪽 — 한 쪽 ${perPage}줄이면 ${Math.ceil(COLLECTIONS.length / perPage)}쪽이어야 한다`);
    if (worstOver > 0) fail(`꽉 찬 쪽이 판을 ${worstOver}px 넘친다 — 한 쪽 줄 수를 줄여야 한다`);
    if (cut.length) fail(`제목이 줄에서 잘린다 ${cut.length}건 — ${cut.join(' · ')}`);
    const hs = [...heights];
    if (Math.max(...hs) - Math.min(...hs) > 1) fail(`쪽마다 목록 판 높이가 다르다 — ${hs.join(' · ')}px (useSteadyPage)`);
    ok(`${pages}쪽 ${seen}줄(한 쪽 ${perPage}) — 잘린 제목 0 · 꽉 찬 쪽 ${fullPages}개 넘침 0 · 판 높이 ${hs[0]}px 고정`);
    await shot('clx-01a-list-last');
    await toFirstPage();
  }

  step('거르기 — 종이 좌우 꺾쇠로 전체 → 진행 중 → 수집 완료 → 전체 (12-09, 옛 검색 · 정렬 자리)');
  {
    const shownIds = async (): Promise<{ id: string; st: string }[]> =>
      page.$$eval(`${LIST} .clx-row`, (rs) => rs.map((r) => ({ id: r.getAttribute('data-collection')!, st: r.getAttribute('data-state')! })));
    const filterTo = async (dir: 'Next' | 'Prev', want: string): Promise<void> => {
      await page.click(`${LIST} [data-action="filter${dir}"]`);
      await page.waitForSelector(`${LIST} [data-field="filterTitle"][data-filter="${want}"]`, { timeout: 5000 });
    };
    await filterTo('Next', 'partial');
    const partial = await shownIds();
    await shot('clx-02-filter-partial');
    if (partial.length !== 2 || partial.some((r) => r.st !== 'partial')
      || !partial.some((r) => r.id === part.id) || !partial.some((r) => r.id === MOST.id)) {
      fail(`「진행 중」 갈래가 심은 둘(관도대전 · ${MOST.title})이 아니다 — ${JSON.stringify(partial)}`);
    }
    await filterTo('Next', 'done');
    const done = await shownIds();
    if (done.length !== 2 || done.some((r) => r.st !== 'done')) fail(`「수집 완료」 갈래가 완성 둘이 아니다 — ${JSON.stringify(done)}`);
    if (await page.$(`${LIST} [data-action="nextPage"]`)) fail('한 쪽뿐인 갈래에 쪽 꺾쇠가 그려진다');
    await filterTo('Next', 'all');
    await filterTo('Prev', 'done');
    await filterTo('Prev', 'partial');
    await filterTo('Prev', 'all');
    ok(`진행 중 ${partial.length}줄 · 수집 완료 ${done.length}줄 · 꺾쇠 양방향으로 한 바퀴`);
  }

  step('상세 — 인중여포 마중적토 (카드는 보관함 본체뿐 → 막힘, 진궁 여분 · 물건은 낼 수 있음)');
  await openDetail(LUBU.id);
  await page.waitForTimeout(600);
  await shot('clx-04-lubu');
  const lubuStates = await page.$$eval('.clx-slots .clx-slot[data-slot]', (bs) => bs.map((b) => b.getAttribute('data-slot-state')));
  if (lubuStates.length !== LUBU.slots.length) fail(`칸이 ${lubuStates.length}개다 — ${LUBU.slots.length}개여야 한다`);
  if (lubuStates[0] !== 'blocked') fail(`보관함 본체뿐인 여포 카드가 막히지 않았다 — ${lubuStates}`);
  LUBU.slots.forEach((s, i) => {
    if (s.kind !== 'card' && lubuStates[i] !== 'ready') fail(`${s.id} 칸이 「낼 수 있음」이 아니다 — ${lubuStates[i]}`);
  });
  if (await page.getAttribute('.clx-reg [data-field="state"]', 'data-state') !== 'none') fail('수집 판 상태가 「수집 전」(none)이 아니다');
  const blanks = await page.$$eval('.clx-slots .clx-slot-blank', (b) => b.length);
  if (blanks !== 5 - LUBU.slots.length) fail(`빈 자리가 ${blanks}개 — 언제나 다섯 자리여야 한다`);
  if (await page.$('.clx-paper [data-field="seal"]')) fail('완성 전 컬렉션에 낙관이 찍혀 있다');
  ok(`여포 칸 상태 ${lubuStates.join(' · ')} · 수집 전 · 다섯 자리`);
  await closeDetail();

  step('도원결의 — [취소] 한 번, 그 뒤 세 칸을 차례로 등록해 완성');
  await openDetail(DOWON.id);
  await page.waitForTimeout(600);
  await shot('clx-05-dowon-before');
  {
    await page.click('.clx-slot[data-slot="0"]');
    await page.waitForSelector('[data-modal="collection-register"]');
    await page.waitForTimeout(400);
    await shot('clx-06-ask');
    const have = (await page.textContent('[data-modal="collection-register"] [data-field="have"]'))?.replace(/\s/g, '');
    if (have !== '1→0') fail(`확인창의 수가 「1 → 0」이 아니다 — ${have}`);
    if (!(await page.$('[data-modal="collection-register"] .clx-ask-what[data-kind="card"] .clx-ask-card'))) fail('카드 칸 확인창에 카드 아이콘이 없다');
    const yes = (await page.$('[data-action="confirmRegister"]'))!; const no = (await page.$('[data-action="cancelRegister"]'))!;
    if ((await yes.boundingBox())!.y >= (await no.boundingBox())!.y) fail('[등록]이 [취소] 위에 있지 않다');
    await no.click();
    await page.waitForSelector('[data-modal="collection-register"]', { state: 'detached', timeout: 5000 });
    if (await page.getAttribute('.clx-slot[data-slot="0"]', 'data-slot-state') !== 'ready') fail('[취소] 뒤 칸이 ready가 아니다');
    ok('확인창 — [꼬마][카드] 1 → 0 · [등록] 위 · [취소] 아래 · 취소하면 그대로');
  }
  for (let i = 0; i < 3; i++) {
    await page.click(`.clx-slot[data-slot="${i}"]`);
    await page.waitForSelector('[data-modal="collection-register"]');
    await page.click('[data-action="confirmRegister"]');
    await page.waitForSelector('[data-modal="collection-register"]', { state: 'detached', timeout: 15_000 });
    if (i < 2) {
      const st = await page.getAttribute(`.clx-slot[data-slot="${i}"]`, 'data-slot-state');
      if (st !== 'done') fail(`${i}번 칸이 등록 뒤 done이 아니다 — ${st}`);
      if (await page.getAttribute('.clx-reg [data-field="state"]', 'data-state') !== 'partial') fail(`${i + 1}칸 뒤 수집 판 상태가 「진행」이 아니다`);
    }
  }
  // 마지막 칸이면 7초 축하가 뜬다(2026-12-11, b8dcd1b) — 액자 등급 · 이름을 보고 닫으면 그제야 도장이 찍힌다
  await page.waitForSelector('[data-modal="collectionDone"]', { timeout: 15_000 });
  if (await page.getAttribute('[data-field="collectionFrame"]', 'data-grade') !== '2') fail('도원결의(epic)의 액자가 2등급이 아니다');
  if (await page.getAttribute('[data-field="collectionName"]', 'data-collection') !== DOWON.id) fail('축하의 이름 줄이 도원결의가 아니다');
  await shot('clx-07a-celebrate');
  await page.click('[data-action="collectionDoneOk"]');
  await page.waitForSelector('[data-modal="collectionDone"]', { state: 'detached', timeout: 5000 });
  ok('마지막 칸 → 컬렉션 완성 축하(은룡 액자 · 이름) → 닫기');
  await page.waitForSelector('.clx-paper[data-state="done"] [data-field="complete"]');
  await page.waitForSelector('.clx-paper [data-field="seal"][data-stamp="1"]');
  await page.waitForTimeout(1000);
  await shot('clx-07-dowon-done');
  {
    const states = await page.$$eval('.clx-slots .clx-slot[data-slot]', (bs) => bs.map((b) => b.getAttribute('data-slot-state')));
    if (states.some((s) => s !== 'done')) fail(`완성 뒤 칸 상태 — ${states}`);
    const glows = await page.$$eval('.clx-slot[data-slot-state="done"] .clx-slot-glow', (g) => g.length);
    if (glows !== DOWON.slots.length) fail(`등록된 칸 뒤 섬광이 ${glows}개 — ${DOWON.slots.length}개여야 한다`);
    if (await page.getAttribute('.clx-reg [data-field="state"]', 'data-state') !== 'done') fail('수집 판 상태가 「완료」가 아니다');
    const gap = await page.evaluate(() => {
      const a = document.querySelector('.clx-paper [data-field="complete"]')!.getBoundingClientRect();
      const b = document.querySelector('.clx-paper [data-field="seal"]')!.getBoundingClientRect();
      return Math.abs(a.bottom - b.bottom);
    });
    if (gap > 2) fail(`「등록 완료」 아랫변과 낙관 아랫변이 ${gap.toFixed(1)}px 어긋난다`);
    ok(`세 칸 등록 → 등록 완료 · 낙관(아랫변 차 ${gap.toFixed(1)}px) · 칸 뒤 섬광 ${glows} · 수집 판 완료`);
  }

  const after = (await getProfile(uid))!;
  if (after.collection?.completedAt[DOWON.id] === undefined) fail('서버 계정에 완성 시각이 없다');
  if ((after.cards['yu-bi' as OfficerId] ?? 0) !== 0) fail('유비 여분 카드가 안 줄었다');
  if (!after.roster['yu-bi' as OfficerId]) fail('유비 본체가 사라졌다');
  ok('서버 계정 — 완성 시각 · 카드 소모 · 본체 그대로');

  await closeDetail();
  await findRow(DOWON.id);
  if (await state(`.clx-row[data-collection="${DOWON.id}"]`) !== 'done') fail('목록의 도원결의가 「완료」로 안 바뀌었다');
  if (await page.getAttribute(`.clx-row[data-collection="${DOWON.id}"]`, 'data-beckon') !== null) fail('완성한 도원결의 줄이 아직 깜빡인다(data-beckon)');
  const doneNow = (await page.textContent('[data-field="collection-summary"] [data-field="done"] b'))?.replace(/\s/g, '');
  if (doneNow !== `3/${COLLECTIONS.length}`) fail(`상단 판 완성 수가 3이 안 됐다 — ${doneNow}`);
  await shot('clx-08-list-after');
  ok(`목록 — 도원결의 완료 · 상단 판 ${doneNow}`);

  step('가장 긴 상세 설명 · 가장 많은 칸 — 종이 안에 드는가(스크롤이 없으니 넘치면 잘린다)');
  const LONGEST = [...COLLECTIONS].sort((a, b) => b.lore.length - a.lore.length)[0]!;
  for (const [tag, c] of [['longest', LONGEST], ['most-slots', MOST]] as const) {
    await openDetail(c.id);
    await page.waitForTimeout(800);
    await shot(`clx-09-${tag}`);
    const over = await page.$eval('.clx-paper-body', (el) => el.scrollHeight - el.clientHeight);
    if (over > 1) fail(`${c.title} — 종이 안이 ${over}px 넘친다(잘린다)`);
    ok(`${c.title} — 상세 설명 ${c.lore.length}자 · 칸 ${c.slots.length} · 넘침 0`);
    if (tag === 'longest') await closeDetail();
  }

  step('등록 확인창 — 열 언어에서 판 크기가 같은가 (12-10 기획자)');
  {
    // MOST의 넷째 칸은 여분 1장으로 낼 수 있다 — 열기만 하고 [취소]
    await page.click('.clx-slot[data-slot="3"]');
    await page.waitForSelector('[data-modal="collection-register"]');
    const sizes: string[] = [];
    const startLang = await page.evaluate(() => document.documentElement.dataset['lang'] ?? 'ko');
    // 화면이 쓰는 그 i18n 모듈(같은 URL = 같은 인스턴스)의 `setLang`을 창에 건다 — `evaluate` 안의 동적 import는
    // 이 화면에서 「Resulting promise was garbage collected」로 떨어졌다(간판 화면에서는 돈다, 12-11)
    await page.addScriptTag({ type: 'module', content: "import { setLang } from '/src/i18n/index.ts'; window.__clxSetLang = setLang;" });
    await page.waitForFunction(() => typeof (window as unknown as { __clxSetLang?: unknown }).__clxSetLang === 'function');
    const setLang = (l: string) => page.evaluate((lang) => (window as unknown as { __clxSetLang: (x: string) => void }).__clxSetLang(lang), l);
    for (const l of ['ko', 'en', 'es_419', 'it', 'ja', 'mn', 'pt_BR', 'pt_PT', 'zh_Hans', 'zh_Hant']) {
      await setLang(l);
      await page.waitForFunction((lang) => document.documentElement.dataset['lang'] === lang, l);
      await page.waitForTimeout(250);
      const r = await page.$eval('[data-modal="collection-register"]', (el) => {
        const b = el.getBoundingClientRect();
        const warn = el.querySelector('.clx-ask-warn') as HTMLElement;
        return { w: Math.round(b.width), h: Math.round(b.height), cut: warn.scrollHeight > warn.clientHeight + 1 };
      });
      if (r.cut) fail(`${l} — 확인창 경고 글이 칸에서 잘린다`);
      sizes.push(`${l} ${r.w}×${r.h}`);
      if (l === 'mn') await shot('clx-10-ask-mn');
    }
    const uniq = new Set(sizes.map((s) => s.split(' ')[1]));
    if (uniq.size !== 1) fail(`언어마다 확인창 크기가 다르다 — ${sizes.join(' · ')}`);
    ok(`열 언어 모두 ${[...uniq][0]} · 경고 글 안 잘림`);
    await setLang(startLang);
    await page.click('[data-action="cancelRegister"]');
    await page.waitForSelector('[data-modal="collection-register"]', { state: 'detached', timeout: 5000 });
    await closeDetail();
  }
  if (errors.length) fail(`콘솔 오류 ${errors.length}건:\n${errors.join('\n')}`);
  console.log('\n완주 — 문제 없음');
} catch (e) {
  console.error(`✗ ${e instanceof Error ? e.message : e}`);
  await shot('clx-99-fail').catch(() => {});
  if (errors.length) console.error(errors.join('\n'));
  process.exitCode = 1;
} finally {
  await browser.close();
  await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${uid}`, {
    method: 'DELETE', headers: { apikey: SUPABASE_SECRET_KEY, Authorization: `Bearer ${SUPABASE_SECRET_KEY}` },
  });
  const { deleteProfile } = await import('../packages/server-api/src/profileStore.ts');
  await deleteProfile(uid).catch(() => {});
  process.exit();
}
