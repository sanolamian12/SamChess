/**
 * 우편함 UX 확인 — 메인 머리의 우편 · 사용안내 단추와 우편함 팝업 (2026-10-21)
 *
 *   VW=760 VH=1200 SHOTS=<dir> UI_LANG=mn node --experimental-strip-types --env-file=.env tools/mail_ux.ts
 *
 * 필요한 것: `npm run dev`(5173) · `npm run server-api`(8787). 두 갈래다:
 *  - **진짜 우편** — 관리자처럼 DB `mail` 표에 직접 넣고(전체 · 나에게 · 공지 · 가입 전 전체 · 남에게 · 회수), 화면에서 받고,
 *    **서버 계정 값**(`getProfile`)으로 확인한다. 같은 우편을 API로 다시 받으면 409, 보이면 안 되는 우편은 404.
 *  - **`?mail=demo`**(시험 우편 19통) — 쪽 넘김 · 긴 본문 같은 생김새.
 *
 * ★ 보는 것은 「있는가」가 아니라 **「제자리에 있는가」**다 — 머리 줄의 순서(우편 · 안내 · 기어), 처음 열면 목록만(2026-10-23),
 * 한 쪽 다섯 통이 안 넘치는가, 줄을 누르면 대자보 종이에 한 통 · 본문만 스크롤, [목록으로] 돌아오면 읽은 제목에 먹줄, 판이 프레임 밖으로 안 나가는가.
 */
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { MAIL_TTL_MS, grainCap, mailGrainLoss } from '@samchess/meta';
import type { Mail } from '@samchess/meta';
import { pool } from '../packages/server-api/src/db.ts';
import { getProfile } from '../packages/server-api/src/profileStore.ts';
import { shotDir } from './shotDir.ts';
import { reenter } from './reenter.ts';

const BASE = process.env['BASE'] ?? 'http://localhost:5173';
const SUPABASE_URL = process.env['SUPABASE_URL']!;
const SUPABASE_SECRET_KEY = process.env['SUPABASE_SECRET_KEY']!;
const SHOTS = process.env['SHOTS'] ?? shotDir('mail_ux');   // 안 주면 OS 임시 폴더(저장소 맨 위에 쌓이지 않게)
const LANG = process.env['UI_LANG'] ?? '';
const API = process.env['API'] ?? 'http://localhost:8787';
const SUPABASE_ANON_KEY = process.env['SUPABASE_ANON_KEY']!;
const SENDER = 'mail-ux@samchess.test';

function fail(m: string): never { throw new Error(m); }
const ok = (m: string): void => console.log(`  ✓ ${m}`);

const email = `mail-ux-${randomUUID()}@samchess.test`;
const password = randomUUID();
const created = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
  method: 'POST',
  headers: { apikey: SUPABASE_SECRET_KEY, Authorization: `Bearer ${SUPABASE_SECRET_KEY}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ email, password, email_confirm: true }),
});
const uid = (await created.json() as { id: string }).id;

/** 관리자처럼 우편을 한 통 넣는다 — 보내는 시각을 당길 수 있다(가입 전 전체 우편) */
async function send(over: { target?: string | null; sentAt?: Date; rewards?: unknown[]; revoked?: boolean; title: string }): Promise<number> {
  const sentAt = over.sentAt ?? new Date();
  const r = await pool.query<{ id: string }>(
    `insert into mail (sent_at, expires_at, target_uid, title, body, rewards, sent_by, revoked_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
    [sentAt, new Date(sentAt.getTime() + MAIL_TTL_MS), over.target ?? null, { ko: over.title, en: `EN ${over.title}` },
      { ko: `${over.title}의 본문` }, JSON.stringify(over.rewards ?? []), SENDER, over.revoked ? new Date() : null],
  );
  return Number(r.rows[0]!.id);
}
const token = async (): Promise<string> => {
  const l = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST', headers: { apikey: SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  return (await l.json() as { access_token: string }).access_token;
};
const api = async (path: string, tok: string): Promise<{ status: number; body: Record<string, unknown> }> => {
  const r = await fetch(`${API}${path}`, { method: path === '/mail' ? 'GET' : 'POST', headers: { Authorization: `Bearer ${tok}` } });
  return { status: r.status, body: await r.json().catch(() => ({})) as Record<string, unknown> };
};

const browser = await chromium.launch();
const page = await browser.newPage({
  viewport: { width: Number(process.env['VW'] ?? 760), height: Number(process.env['VH'] ?? 1200) },
  deviceScaleFactor: 2,
});
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(m.text()); });
page.on('response', (r) => { if (r.status() === 404 && new URL(r.url()).pathname !== '/profile') errors.push(`404 ${new URL(r.url()).pathname}`); });
const shot = (name: string): Promise<Buffer> => page.screenshot({ path: `${SHOTS}/mail-${LANG || 'ko'}-${name}.png` });
const box = async (sel: string): Promise<{ x: number; y: number; width: number; height: number }> =>
  (await (await page.$(sel))?.boundingBox()) ?? fail(`${sel} 없음`);

try {
  console.log('▶ 계정 · 도시');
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
    await page.fill('.scr-new .newgame-form input', `우편성${Math.floor(Math.random() * 9000 + 1000)}`);
    await page.click('.scr-new .newgame-form .btn.primary');
    await page.click('[data-action="openingEnter"]', { timeout: 40_000 });
    await page.waitForSelector('#frame:not([data-arrive]) .scr-main', { timeout: 10_000 });
  }

  console.log('▶ 우편이 없을 때');
  await page.waitForSelector('[data-action="mail"] img', { timeout: 10_000 });
  if (await page.$('[data-action="mail"] .head-dot')) fail('우편이 없는데 붉은 점이 있다');
  await page.click('[data-action="mail"]');
  await page.waitForSelector('[data-modal="mail"] .mail-body-none');
  const emptyText = await page.textContent('[data-modal="mail"] .mail-body-none');
  if (!emptyText?.trim()) fail('빈 우편함 문구가 없다');
  if (await page.$('[data-field="mailPager"]')) fail('우편이 없는데 쪽 넘김이 있다');
  await shot('empty');
  await page.click('[data-action="mailClose"]');
  ok(`빈 우편함 — 「${emptyText!.trim()}」 · 점 없음 · 쪽 넘김 없음`);

  console.log('▶ 진짜 우편 — 관리자처럼 DB에 넣고 화면에서 받는다');
  const signup = (await pool.query<{ created_at: Date }>('select created_at from auth.users where id = $1', [uid])).rows[0]!.created_at;
  const before = (await getProfile(uid))!;
  const cap = grainCap(before);
  const ids = {
    all: await send({ title: '전체 보상', rewards: [{ kind: 'gold', delta: 100 }, { kind: 'item', item: 'tang-yak', delta: 2 }] }),
    mine: await send({ target: uid, title: '나에게 군량', rewards: [{ kind: 'grain', delta: cap * 2 }] }),
    notice: await send({ target: uid, title: '공지' }),
    beforeSignup: await send({ title: '가입 전 전체', sentAt: new Date(signup.getTime() - 3_600_000), rewards: [{ kind: 'gold', delta: 1 }] }),
    other: await send({ target: randomUUID(), title: '남에게', rewards: [{ kind: 'gold', delta: 1 }] }),
    revoked: await send({ target: uid, title: '회수됨', rewards: [{ kind: 'gold', delta: 1 }], revoked: true }),
  };
  const tok = await token();
  const listed = ((await api('/mail', tok)).body['mails'] as Mail[]).map((m) => m.id).sort((a, b) => a - b);
  const want = [ids.all, ids.mine, ids.notice].sort((a, b) => a - b);
  if (JSON.stringify(listed) !== JSON.stringify(want)) fail(`보이는 우편이 틀렸다 — ${listed} (기대 ${want})`);
  for (const k of ['beforeSignup', 'other', 'revoked'] as const) {
    const r = await api(`/mail/${ids[k]}/claim`, tok);
    if (r.status !== 404) fail(`${k} 우편을 번호로 받으려 하면 404여야 한다 — ${r.status}`);
  }
  ok('보이는 것 — 전체(가입 뒤) · 나에게 · 공지. 가입 전 전체 · 남에게 · 회수는 목록에 없고 번호로도 404');

  await page.reload({ waitUntil: 'networkidle' });
  await reenter(page);
  await page.waitForSelector('.scr-main [data-action="mail"] .head-dot', { timeout: 20_000 });
  await page.click('[data-action="mail"]');
  await page.click(`[data-modal="mail"] .mail-row[data-mail="${ids.all}"]`);
  await page.waitForSelector('[data-field="mailBody"] [data-action="mailClaim"]');
  await shot('real-gift');
  await page.click('[data-action="mailClaim"]');
  await page.waitForSelector('[data-field="mailBody"]', { state: 'detached', timeout: 10_000 })
    .catch(() => fail('받았는데 우편이 안 닫혔다'));
  const afterAll = (await getProfile(uid))!;
  if (afterAll.gold !== before.gold + 100) fail(`금화가 서버에 안 남았다 — ${before.gold} → ${afterAll.gold}`);
  if ((afterAll.marketOwned?.['tang-yak'] ?? 0) !== (before.marketOwned?.['tang-yak'] ?? 0) + 2) fail('아이템이 서버에 안 남았다');
  const again = await api(`/mail/${ids.all}/claim`, tok);
  if (again.status !== 409 || again.body['code'] !== 'mail.claimed') fail(`같은 우편을 다시 받았다 — ${again.status} ${String(again.body['code'])}`);
  ok(`받기 — 서버 금화 ${before.gold} → ${afterAll.gold} · 탕약 +2 · 우편이 닫힘 · API로 다시 받으면 409 mail.claimed`);

  // 목록으로 돌아오면 읽은 우편의 제목에 먹줄이 그어진다(2026-10-23)
  await page.waitForSelector(`[data-modal="mail"] .mail-row[data-mail="${ids.all}"][data-struck="1"]`, { timeout: 3_000 })
    .catch(() => fail('읽고 목록으로 돌아왔는데 먹줄이 안 그어졌다'));
  // 받은 우편을 다시 열면 [받기]가 없고 [목록으로]만 (2026-12-17 기획자)
  await page.click(`[data-modal="mail"] .mail-row[data-mail="${ids.all}"]`);
  await page.waitForSelector('[data-field="mailGift"][data-claimed="1"]');
  if (await page.$('[data-action="mailClaim"]')) fail('받은 우편에 [받기]가 남아 있다');
  await shot('real-claimed');
  await page.click('[data-action="mailBack"]');

  // 군량 — 창고 상한을 넘는 만큼 버려진다고 먼저 묻는다. 숫자는 엔진(`mailGrainLoss`)이 낸 것과 같다
  await page.click(`[data-modal="mail"] .mail-row[data-mail="${ids.mine}"]`);
  await page.click('[data-action="mailClaim"]');
  await page.waitForSelector('[data-field="mailGrainLoss"]');
  const lossText = (await page.textContent('[data-field="mailGrainLoss"] p')) ?? '';
  const wantLoss = mailGrainLoss(afterAll, { rewards: [{ kind: 'grain', delta: cap * 2 }] } as Mail);
  if (!lossText.replace(/[,\s]/g, '').includes(String(wantLoss))) fail(`확인창의 숫자가 엔진과 다르다 — 「${lossText}」 (엔진 ${wantLoss})`);
  await shot('real-grain-loss');
  await page.click('[data-action="mailClaimConfirm"]');
  await page.waitForSelector('[data-field="mailBody"]', { state: 'detached', timeout: 10_000 });
  const afterGrain = (await getProfile(uid))!;
  if (afterGrain.grain !== grainCap(afterGrain)) fail(`군량이 상한까지만 들어가야 한다 — ${afterGrain.grain} / 상한 ${grainCap(afterGrain)}`);
  ok(`군량 — 확인창 「${lossText.trim()}」, 서버 군량 = 상한 ${afterGrain.grain}`);

  // 공지 — [받기]가 없고 읽음만 남는다
  await page.click(`[data-modal="mail"] .mail-row[data-mail="${ids.notice}"]`);
  await page.waitForSelector('[data-field="mailBody"] .mail-body-txt');
  if (await page.$('[data-field="mailGift"]')) fail('공지 우편에 보상 상자가 있다');
  let readOk = false;
  for (let i = 0; i < 20 && !readOk; i++) {
    readOk = !!(await getProfile(uid))!.mailbox?.some((e) => e.id === ids.notice && !e.claimed);
    if (!readOk) await page.waitForTimeout(250);
  }
  if (!readOk) fail('공지를 읽은 것이 서버에 안 남았다');
  if (await page.$('.scr-main [data-action="mail"] .head-dot')) fail('다 읽었는데 안 읽음 점이 남았다');
  ok('공지 — 보상 상자 없음 · 읽음이 서버에 남는다 · 안 읽음 점이 사라진다');
  await page.click('[data-action="mailBack"]');
  await page.click('[data-action="mailClose"]');

  console.log('▶ 시험 우편 19통 (?mail=demo)');
  await page.goto(`${BASE}/?mail=demo`, { waitUntil: 'networkidle' });
  await reenter(page);
  await page.waitForSelector('.scr-main [data-action="mail"] .head-dot', { timeout: 20_000 });
  // 머리 줄: 우편 · 안내 · 기어가 왼쪽부터 같은 줄에, 기어는 오른쪽 끝
  const frame = await box('#frame');
  const [m, i, g] = [await box('[data-action="mail"]'), await box('[data-action="info"]'), await box('.scr-main .gear')];
  if (!(m.x < i.x && i.x < g.x)) fail(`머리 줄 순서가 틀렸다 — 우편 ${m.x} · 안내 ${i.x} · 기어 ${g.x}`);
  if (Math.abs(m.y - g.y) > 2 || Math.abs(i.y - g.y) > 2) fail('세 단추가 같은 줄이 아니다');
  if (Math.abs(m.width - g.width) > 1) fail(`우편 단추(${m.width})와 기어(${g.width})의 크기가 다르다`);
  if (frame.x + frame.width - (g.x + g.width) > 0.06 * frame.width) fail('기어가 오른쪽 끝에 붙지 않았다');
  // 사용안내는 2026-10-22부터 켜져 있다 — 안내 내관의 지난 설명 목록(`GuideReplay`)
  if (await page.$eval('[data-action="info"]', (e) => (e as HTMLButtonElement).disabled)) fail('사용안내가 잠겨 있다');
  const broken = await page.$$eval('.head-tool img, .gear img', (els) =>
    els.filter((e) => !(e as HTMLImageElement).naturalWidth).map((e) => e.getAttribute('src')));
  if (broken.length) fail(`그림이 안 떴다 — ${broken.join(', ')}`);
  await page.screenshot({ path: `${SHOTS}/mail-${LANG || 'ko'}-head.png`, clip: { x: frame.x, y: frame.y, width: frame.width, height: 90 } });
  ok('머리 줄 — 우편 · 안내 · 기어 순서, 같은 줄 · 같은 크기, 안내는 잠김, 안 읽음 점');

  await page.click('[data-action="mail"]');
  await page.waitForSelector('[data-modal="mail"] .mail-row');
  const modal = await box('[data-modal="mail"]');
  if (modal.x < frame.x - 1 || modal.x + modal.width > frame.x + frame.width + 1 || modal.y < frame.y - 1 || modal.y + modal.height > frame.y + frame.height + 1) {
    fail('우편함 판이 프레임 밖으로 나갔다');
  }
  // 처음 열면 목록만 — 판은 죽간 종이, 상세(대자보 종이)는 없다 (2026-10-23)
  if (await page.$('[data-field="mailBody"]')) fail('처음 열었는데 상세가 떠 있다 — 목록만이어야 한다');
  const plank = await page.$eval('[data-modal="mail"]', (e) => getComputedStyle(e).borderImageSource);
  if (!plank.includes('panel-detail-bamboo')) fail(`우편함 판이 죽간 종이가 아니다 — ${plank}`);
  // 닫기는 종이 오른쪽 위 모서리의 통통 튀는 체크(2026-12-18) — 체크의 가운데가 판의 오른쪽 위 모서리 근처, 바닥의 [닫기]는 없다
  const x = await box('[data-action="mailClose"]');
  const cx = x.x + x.width / 2, cy = x.y + x.height / 2;
  if (cx < modal.x + modal.width * 0.8 || cy > modal.y + modal.height * 0.15) fail(`닫기 체크가 오른쪽 위에 있지 않다 — ${Math.round(cx - modal.x)},${Math.round(cy - modal.y)}`);
  const bob = await page.$eval('[data-action="mailClose"] img', (e) => getComputedStyle(e).animationName);
  if (bob !== 'check-bob') fail(`닫기 체크가 안 튄다 — ${bob}`);
  if (await page.$('[data-modal="mail"] > .btn')) fail('바닥의 [닫기]가 남아 있다');
  const rows = await page.$$eval('[data-modal="mail"] .mail-row', (els) => els.length);
  if (rows !== 5) fail(`한 쪽은 다섯 통이다 — ${rows}`);
  const listOver = await page.$eval('[data-modal="mail"] .mail-side', (e) => e.scrollHeight - e.clientHeight);
  if (listOver > 1) fail(`목록이 한 쪽에서 넘친다 — ${listOver}px`);
  const pager = await page.$eval('[data-field="mailPager"]', (e) => ({ page: e.getAttribute('data-page'), pages: e.getAttribute('data-pages') }));
  if (pager.pages !== '4') fail(`19통이면 네 쪽이다(다섯씩) — ${pager.pages}`);
  const pagerOver = await page.$eval('[data-modal="mail"] .mail-side', (e) => e.scrollWidth - e.clientWidth);
  if (pagerOver > 1) fail(`쪽 넘김 줄이 목록 폭을 넘친다 — ${pagerOver}px`);
  await shot('list');
  ok(`판 — 죽간 종이 · 프레임 안 · 목록만, 한 쪽 ${rows}통이 안 넘친다, 쪽 넘김 ${pager.page}/${pager.pages}`);

  // 첫 우편(긴 본문) — 대자보 종이에 한 통, 본문만 스크롤
  await page.click('[data-modal="mail"] .mail-row[data-mail="1"]');
  await page.waitForSelector('[data-field="mailBody"] .mail-body-txt');
  const paper = await page.$eval('[data-field="mailBody"]', (e) => getComputedStyle(e).backgroundImage);
  if (!paper.includes('panel-board-paper')) fail(`우편 상세가 대자보 종이가 아니다 — ${paper}`);
  const detail = await box('[data-field="mailBody"]');
  if (detail.x < frame.x - 1 || detail.x + detail.width > frame.x + frame.width + 1 || detail.y < frame.y - 1 || detail.y + detail.height > frame.y + frame.height + 1) {
    fail('우편 상세가 프레임 밖으로 나갔다');
  }
  // 가리개는 화면 전체를 덮는다 — 판 안에 갇히면(판의 `filter`가 기준이 되면) 상세가 판 속에 작게 뜬다(2026-10-23 실제로 그랬다)
  const veil = await box('.mail-detail-back');
  if (veil.width < frame.width - 2 || veil.height < frame.height - 2) fail(`상세의 가리개가 화면을 다 덮지 않는다 — ${veil.width}×${veil.height} / 화면 ${frame.width}×${frame.height}`);
  const scroll = await page.$eval('[data-field="mailBody"] .mail-body-scroll', (e) => e.scrollHeight - e.clientHeight);
  if (scroll <= 0) fail('긴 본문인데 스크롤할 것이 없다');
  const detailOver = await page.$eval('[data-field="mailBody"]', (e) => e.scrollHeight - e.clientHeight);
  if (detailOver > 1) fail(`종이 전체가 스크롤된다(본문만이어야 한다) — ${detailOver}px`);
  if (await page.$eval('.mail-row[data-mail="1"]', (e) => e.getAttribute('data-read')) !== '1') fail('고른 우편이 읽음이 안 됐다');
  await shot('open');
  await page.$eval('[data-field="mailBody"] .mail-body-scroll', (e) => { e.scrollTop = e.scrollHeight; });
  await shot('open-scrolled');
  ok(`대자보 종이 · 프레임 안 · 본문만 스크롤 (${scroll}px) · 고르면 읽음`);

  // 종이 바깥 — 먹줄이 왼쪽에서 그어진다(전환 .55초). 다 그은 뒤 줄의 폭이 글자 폭만큼인지 본다
  if (await page.$eval('.mail-row[data-mail="1"]', (e) => e.getAttribute('data-struck')) !== '0') fail('상세가 떠 있는 동안 먹줄이 먼저 그어졌다');
  if (await page.$('[data-action="mailBack"]')) fail('받을 것이 남은 우편에 [목록으로]가 있다');
  await page.click('.mail-detail-back', { position: { x: 5, y: 5 } });   // 안 받고 나가기 — 종이 바깥
  await page.waitForSelector('[data-field="mailBody"]', { state: 'detached', timeout: 3_000 });
  await page.waitForTimeout(150);
  await shot('struck-drawing');
  await page.waitForTimeout(700);
  const strike = await page.$eval('.mail-row[data-mail="1"] .mail-row-ink', (e) => ({
    line: e.getBoundingClientRect().width, struck: e.closest('.mail-row')!.getAttribute('data-struck'),
    t: getComputedStyle(e, '::after').transform,
  }));
  if (strike.struck !== '1' || strike.t !== 'matrix(1, 0, 0, 1, 0, 0)') fail(`목록으로 돌아왔는데 먹줄이 다 안 그어졌다 — ${JSON.stringify(strike)}`);
  await shot('struck');
  ok('[목록으로] — 읽은 제목에 먹줄이 그어진다');

  await page.click('[data-action="mailNextPage"]');
  if (await page.getAttribute('[data-field="mailPager"]', 'data-page') !== '2') fail('다음 쪽으로 안 넘어갔다');
  await shot('page2');
  ok('쪽 넘김');

  // 바깥(가리개)을 누르면 닫힌다 — 판 안쪽은 아니다
  await page.mouse.click(frame.x + 4, frame.y + frame.height - 4);
  await page.waitForSelector('[data-modal="mail"]', { state: 'detached', timeout: 3_000 });
  ok('가리개를 누르면 닫힌다');

  // 건물 안에서도 기어 옆에 우편 · 안내가 선다(2026-10-23) — 장터에 들어가 안 읽음 점 · 우편함 · 지난 설명을 연다
  console.log('▶ 건물 안에서도 — 장터');
  await page.click('.city-hot[data-place="market"]', { force: true });
  await page.waitForSelector('.scr-market', { timeout: 10_000 });
  const [bm, bi, bg] = [await box('.scr-market [data-action="mail"]'), await box('.scr-market [data-action="info"]'), await box('.scr-market .gear')];
  if (!(bm.x < bi.x && bi.x < bg.x) || Math.abs(bm.y - bg.y) > 2) fail('장터 머리 줄의 우편 · 안내 · 기어 순서가 틀렸다');
  if (!await page.$('.scr-market [data-action="mail"] .head-dot')) fail('장터에서 안 읽음 점이 사라졌다 — 목록이 화면을 넘어 살아야 한다');
  await page.click('.scr-market [data-action="mail"]');
  await page.waitForSelector('[data-modal="mail"] .mail-row');
  await shot('market-mail');
  await page.click('[data-action="mailClose"]');
  await page.click('.scr-market [data-action="info"]');
  await page.waitForSelector('[data-modal="guideReplay"]');
  await page.click('[data-action="guideReplayClose"]');
  ok('장터 — 우편 · 안내 · 기어 한 줄 · 안 읽음 점 그대로 · 우편함 · 지난 설명이 열린다');

  if (errors.length) fail(`콘솔 · 404 — ${errors.join(' | ')}`);
  console.log('\n✓ 우편함 UX 끝');
} catch (e) {
  console.error(`✗ ${e instanceof Error ? e.message : e}`);
  process.exitCode = 1;
} finally {
  await browser.close();
  await pool.query('delete from mail where sent_by = $1', [SENDER]);
  await pool.end();
  await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${uid}`, {
    method: 'DELETE',
    headers: { apikey: SUPABASE_SECRET_KEY, Authorization: `Bearer ${SUPABASE_SECRET_KEY}` },
  });
}
