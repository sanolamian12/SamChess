/**
 * 병영 UX 확인 — 병영 메인 · 부대 관리 · 부대 편집(농지 틀) · 배치 편집 · 아이템 (2026-12-11 오늘 화면으로 다시 맞춤 — 부대 통합 뒤)
 *
 *   SHOTS=<dir> [LANG_UI=mn] [VW=393 VH=852] node --env-file=.env tools/squad_ux.ts
 *
 * 필요한 것: 게임 화면 5173 · 게임 API 8787. 시험 계정을 하나 만들고 끝나면(실패해도) 지운다.
 *
 * 새 계정의 장수 다섯 명으로는 **안 그려지는 갈래**가 많다 — 부상 표시, 병기 칸, 칸 둘(공격대 3명 · 수비대 5명),
 * 농지 보초병, 배치 물려주기(저장된 배치가 있어야 한다). 그래서 계정을 서버 쪽에서 미리 채워 두고 한 바퀴를 돈다.
 * 판정은 짧게만 하고 요점은 **스크린샷**이다 — 스모크(`smoke_meta.ts`)가 흐름을 고정한다.
 *
 * 한 바퀴: 병영 메인(부대 두 줄 · 방어 기록 모름) → 부대 관리(두 칸 · [출진하기]) → 공격대 편집(줄 · 부상 · 기물 바꾸기)
 * → [부대 배치하기] → 배치 편집(옛 Rock 자리에 Knight · 옮기기 · [배치 완료]가 부대째 저장) → 아이템 고르기(병기 · 탕약 · 회수)
 * → 부대원 빼기(덜 찬 부대 저장) → 수비대(아이템 꺼짐 · 저장하지 않고 나가기) → 공격대 비우기 → 빈 칸 채우기(소속 변경 둘 · 기본 배치).
 *
 * 걷힌 검사(그 화면이 없어졌다 — 부대 통합 2026-11-30 · 병영 개편 12-01 ~ 12-10): 병영 현황판의 모드별 전적 줄(3vs3 · 5vs5 간격 · 네 자리 글자) ·
 * 칸 넷 · 모드 아이콘, 부대 관리의 안내 줄 · 단 머리 · 「준비」 열 · 꼬마 왼쪽 앞 기물 아이콘, 부대 편집의 「구성원 변경 (n/m 명)」 제목 ·
 * 「자리 없음」 줄 · 명령 2×2([배치] · [AI 방침]) · 「[배치 완료]만으로는 저장 안 됨」(이제 배치 완료가 저장이다).
 */
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { EQUIPMENT, OFFICERS, officerById } from '@samchess/data';
import { SORTIE_TUTORIALS, createProfile, defaultSquadCells, newInstance } from '@samchess/meta';
import type { PlayerProfile, RosterPick, Squad } from '@samchess/meta';
import type { OfficerId } from '@samchess/rules';
import { pool } from '../packages/server-api/src/db.ts';
import { getProfile, saveProfileTrusted } from '../packages/server-api/src/profileStore.ts';
import { MIN_SPEC_PORTRAIT } from './minSpec.ts';
import { quietRaid } from './quietRaid.ts';
import { shotDir } from './shotDir.ts';

const BASE = process.env['BASE'] ?? 'http://localhost:5173';
const SUPABASE_URL = process.env['SUPABASE_URL']!;
const SUPABASE_SECRET_KEY = process.env['SUPABASE_SECRET_KEY']!;
const SHOTS = process.env['SHOTS'] ?? shotDir('squad_ux');   // 안 주면 OS 임시 폴더(저장소 맨 위에 쌓이지 않게)
mkdirSync(SHOTS, { recursive: true });
/** 화면 언어 — 가장 긴 번역(몽골어 `mn`)으로 넘침을 본다. 없으면 한국어 */
const LANG = process.env['LANG_UI'] ?? '';

/** 실패는 던진다 — 끝의 `finally`가 시험 계정을 지우게(옛 도구는 `process.exit`로 나가 계정이 남았다) */
function fail(m: string): never { throw new Error(m); }
const ok = (m: string) => console.log(`  ✓ ${m}`);
const step = (m: string) => console.log(`\n▶ ${m}`);

/** 문구 — 지금 화면 언어의 것(없으면 한국어로 물러난다, `t()`와 같다). 글자를 보는 검사는 이것으로 언어를 따라간다 */
const STR_DIR = 'packages/client/src/i18n/strings/';
const readStrings = (lang: string) => JSON.parse(readFileSync(`${STR_DIR}${lang}.json`, 'utf8')) as Record<string, string>;
const KO = readStrings('ko');
const CUR = LANG ? readStrings(LANG) : KO;
const S = (key: string, vars: Record<string, string | number> = {}): string =>
  (CUR[key] ?? KO[key] ?? fail(`문구 키 ${key}가 없다`)).replace(/\{(\w+)\}/g, (_, n: string) => String(vars[n] ?? `{${n}}`));
/** 열 언어의 문구 — 「어느 언어에서도 한 줄에 드는가」를 볼 때 */
const ALL_STRINGS = readdirSync(STR_DIR).filter((f) => f.endsWith('.json'))
  .map((f) => ({ lang: f.replace('.json', ''), j: readStrings(f.replace('.json', '')) }));

// ── 시험 계정 ──
const email = `squad-ux-${randomUUID()}@samchess.test`;
const password = randomUUID();
const created = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
  method: 'POST',
  headers: { apikey: SUPABASE_SECRET_KEY, Authorization: `Bearer ${SUPABASE_SECRET_KEY}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ email, password, email_confirm: true }),
});
if (!created.ok) { console.error(`✗ 계정 생성 실패 ${created.status} ${await created.text()}`); process.exit(1); }
const uid = (await created.json() as { id: string }).id;

const browser = await chromium.launch();
const page = await browser.newPage({
  viewport: { width: Number(process.env['VW'] ?? MIN_SPEC_PORTRAIT.width), height: Number(process.env['VH'] ?? MIN_SPEC_PORTRAIT.height) },
});
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(m.text()); });
// 404는 **어느 파일인지** 적는다 — 콘솔 문구만으로는 경로가 안 나온다
page.on('response', (r) => { if (r.status() === 404) errors.push(`404 ${new URL(r.url()).pathname}`); });
const shot = (name: string) => page.screenshot({ path: `${SHOTS}/${name}.png` });
/** 화면이 지금 그리는 계정(`window.__profile.current`)의 칸 */
const squadNow = (id: string) => page.evaluate((sid) =>
  ((window as any).__profile.current.squads as Squad[]).find((s) => s.id === sid) ?? null, id);
const profileNow = () => page.evaluate(() => (window as any).__profile.current as PlayerProfile);

let exitCode = 0;
try {
  step('계정 — 장수 20명 · 공격대 3명(부상 하나 · 고친 배치 · 대감도) · 수비대 5명 · 농지 보초병 하나 · 병기 15종 + 탕약 둘');
  // 헌제(E)는 King에 못 선다 — 심는 장수는 E급 밖에서. 처음 받는 다섯은 어디에도 안 세운다(빈 칸 채우기의 「소속 없음」 후보)
  let p: PlayerProfile = createProfile(`병영실험-${randomUUID().slice(0, 4)}`, 7);
  const own = OFFICERS.filter((o) => o.grade !== 'E' && !p.roster[o.id as OfficerId]).slice(0, 20).map((o) => o.id as OfficerId);
  const roster = { ...p.roster };
  for (const id of own) roster[id] = newInstance(id);
  const now = Date.now();
  roster[own[1]!] = { ...roster[own[1]!]!, injuredAt: now };
  const atkPicks: RosterPick[] = [
    { piece: 'King', officer: own[0]! }, { piece: 'Rock', officer: own[1]! }, { piece: 'Queen', officer: own[2]! },
  ];
  const defPicks: RosterPick[] = (['King', 'Rock', 'Bishop', 'Knight', 'Queen'] as const).map((piece, i) => ({ piece, officer: own[3 + i]! }));
  const squads: Squad[] = [
    {
      id: 'atk', role: 'attack', picks: atkPicks,
      // 기본 배치에서 한 줄 앞으로 — 「저장된 배치를 물려받는가」가 기본 배치와 같은 값을 보지 않게
      deploy: { P1: defaultSquadCells('P1', atkPicks).map((c) => ({ ...c, y: c.y - 1 })), P2: null },
      record: { field: { plays: 9, wins: 3, draws: 2, losses: 4, kills: 12, points: 0 } },
      createdAt: now - 6 * 60_000,
    },
    { id: 'def', role: 'defense', picks: defPicks, deploy: { P1: null, P2: null }, record: {}, createdAt: now - 5 * 60_000 },
  ];
  p = quietRaid({
    ...p,
    roster, squads, grain: 60,
    tutorial: { done: [...SORTIE_TUTORIALS] },
    cityLevel: 11, buildings: { ...p.buildings, palace: 11 },
    farmGuards: [{ piece: 'Rock', officer: own[8]! }],
    // 병기 15종 전부 — 고르기 팝업이 두 쪽(8 + 7)이 되는지 잰다. 대감도는 공격대 King이 든다. 병기도 보관함의 낱개다(2026-11-28)
    marketOwned: { ...Object.fromEntries(EQUIPMENT.map((e) => [e.id, 1])), 'tang-yak': 2 },
    marketCarry: { [own[0]!]: 'dae-gam-do' },
  }, now);
  await saveProfileTrusted(uid, p);
  const DEF_OFFICER = own[3 + 1]!;   // 수비대 Rock — 빈 칸 채우기에서 「소속 변경」으로 데려온다
  const GUARD = own[8]!;
  ok(`장수 ${Object.keys(roster).length}명 · 공격대 ${atkPicks.map((x) => x.officer).join(',')} · 부상 ${own[1]} · 보초병 ${GUARD}`);

  step('로그인 — 간판 [입장] → 로그인 창 → 메인');
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.evaluate((l) => { localStorage.clear(); if (l) localStorage.setItem('samchess.lang', l); }, LANG);
  await page.reload({ waitUntil: 'networkidle' });
  await page.click('[data-action="loginOpen"]');
  await page.waitForSelector('[data-modal="login"]', { timeout: 10_000 });
  await page.fill('[data-field="email"]', email);
  await page.fill('[data-field="password"]', password);
  await page.click('[data-action="enter"]');
  await page.waitForSelector('#frame:not([data-sky]):not([data-arrive]) .scr-main', { timeout: 30_000 });
  await page.waitForLoadState('networkidle');
  ok('메인');

  const toBarracks = async (): Promise<void> => {
    await page.click('.scr-main [data-place="barracks"]', { force: true });
    await page.waitForSelector('.scr-place-barracks [data-action="editSquad"][data-role="defense"]');
  };

  step('병영 메인 — 부대 두 줄(`ForceLine`): 공격대 승리 수 · 승률, 수비대 수성 성공(방어 기록) · [출진 준비]');
  await toBarracks();
  // 방어 기록은 서버 왕복이다 — 닿으면 수가 선다(새 계정은 0)
  await page.waitForSelector('[data-action="editSquad"][data-role="defense"][data-n="0"]', { timeout: 10_000 })
    .catch(() => fail('수비대 줄의 수성 성공이 0으로 안 선다(방어 기록에 닿았는데)'));
  await page.waitForTimeout(600);
  await shot('01-barracks');
  const lines = await page.$$eval('.scr-place-barracks [data-action="editSquad"]', (els) => els.map((e) => {
    const d = (e as HTMLElement).dataset;
    return { role: d.role, state: d.state, n: d.n, rate: d.rate, power: Number(d.power || 0),
      count: e.querySelector('[data-field="count"]')?.textContent, disabled: (e as HTMLButtonElement).disabled,
      spill: (e as HTMLElement).scrollWidth > (e as HTMLElement).clientWidth + 1 };
  }));
  const [la, ld] = lines;
  if (lines.length !== 2 || la?.role !== 'attack' || ld?.role !== 'defense') fail(`부대 줄이 ${JSON.stringify(lines)}다`);
  // 심은 전적은 공격대의 9전 3승 — 승리 수 3 · 승률 3/9
  if (la.state !== 'done' || la.count !== '3' || la.n !== '3' || Math.abs(Number(la.rate) - 3 / 9) > 1e-9 || la.power <= 0) fail(`공격대 줄이 ${JSON.stringify(la)}다`);
  if (ld.state !== 'done' || ld.count !== '5' || ld.power <= 0) fail(`수비대 줄이 ${JSON.stringify(ld)}다`);
  if (lines.some((l) => l.disabled)) fail('튜토리얼을 마쳤는데 부대 줄이 꺼져 있다');
  if (lines.some((l) => l.spill)) fail('부대 줄이 가로로 넘친다');
  if (!await page.isEnabled('[data-action="prepare"]')) fail('튜토리얼을 마쳤는데 [출진 준비]가 꺼져 있다');
  ok(`공격대 ${la.count}명 · 전투력 ${la.power} · 승 ${la.n} · 수비대 ${ld.count}명 · 전투력 ${ld.power} · 수성 ${ld.n}`);
  // 「모름」 갈래 — 방어 기록 요청을 막고 병영에 다시 들어가면 수비대의 수는 「—」 하나만(앞자리 0 없이), 비율도 「—%」
  await page.route('**/defense', (r) => r.fulfill({ status: 503, body: '' }));
  await page.click('.place-bar [data-action="home"]');
  await page.waitForSelector('#frame:not([data-sky]):not([data-arrive]) .scr-main');
  await toBarracks();
  await page.waitForTimeout(800);
  const unknown = await page.$eval('[data-action="editSquad"][data-role="defense"]', (e) => ({
    n: (e as HTMLElement).dataset.n, v: e.querySelector('.bar-force-v .v')?.textContent, pct: e.querySelector('.bar-force-v .pct')?.textContent,
  }));
  await page.unroute('**/defense');
  if (unknown.n !== '' || unknown.v !== '—' || unknown.pct !== '—%') fail(`방어 기록에 못 닿았을 때 수비대 줄이 ${JSON.stringify(unknown)}다(「—」 · 「—%」)`);
  ok('방어 기록에 못 닿으면 수비대의 수는 「—」 · 「—%」');

  step('부대 관리 — [출진 준비] → 두 칸(공격대 남군 · 수비대 북군 띠) · 완성 표지 · [출진하기]');
  await page.click('[data-action="prepare"]');
  await page.waitForSelector('[data-screen="squads"]');
  await page.waitForTimeout(1_000);
  await shot('02-list');
  const strips = () => page.$$eval('.scr-squads .sql-strip', (els) => els.map((e) => ({
    role: (e as HTMLElement).dataset.role, state: (e as HTMLElement).dataset.state, slot: (e as HTMLElement).dataset.slot,
    cells: e.querySelectorAll('.tms-cell').length, unformed: !!e.querySelector('.sql-unformed'),
    pieces: [...e.querySelectorAll<HTMLImageElement>('.tms-piece')].map((i) => i.src.split('/').pop()),
  })));
  const goes = () => page.$$eval('.scr-squads .sql-go', (els) => els.map((e) => ({
    role: (e as HTMLElement).dataset.role, action: (e as HTMLElement).dataset.action, state: (e as HTMLElement).dataset.state,
    mark: e.querySelector('[data-field="mark"]')?.getAttribute('data-state'),
  })));
  const list1 = await strips();
  if (list1.map((s) => `${s.slot}:${s.state}:${s.cells}`).join(',') !== 'atk:done:3,def:done:5') fail(`칸이 ${JSON.stringify(list1)}다`);
  if (!list1[0]!.pieces.every((x) => x?.includes('-mine.')) || !list1[1]!.pieces.every((x) => x?.includes('-foe.'))) fail(`기물 색이 공격대 남군 · 수비대 북군이 아니다 — ${JSON.stringify(list1)}`);
  const go1 = await goes();
  if (go1.map((g) => `${g.role}:${g.action}:${g.mark}`).join(',') !== 'attack:open:done,defense:open:done') fail(`칸 단추가 ${JSON.stringify(go1)}다`);
  if (!await page.isEnabled('[data-action="march"]')) fail('두 칸이 다 섰는데 [출진하기]가 꺼져 있다');
  if (!await page.$('.scr-squads .tms-cell .sqd-stand-glow')) fail('부대 관리 칸에 후광이 하나도 없다 — 심은 장수에 S · A급이 있다');
  const spill = await page.$$eval('.scr-squads .sql-strip', (els) => els.filter((e) => {
    const c = e.getBoundingClientRect();
    return [...e.querySelectorAll('.tms-cell')].some((x) => { const r = x.getBoundingClientRect(); return r.left < c.left - 0.5 || r.right > c.right + 0.5; });
  }).map((e) => (e as HTMLElement).dataset.slot));
  if (spill.length) fail(`칸 안이 넘친다 — ${spill.join(', ')}`);
  ok('공격대 3 · 수비대 5 · 완성 표지 둘 · [출진하기] 켜짐 · 넘침 없음');

  step('부대 편집 — 공격대: 맨 위 그 줄(ForceLine) · 다섯 줄(셋 참 · 둘 빈 자리) · 부상 · 병기 · 명령 [부대 배치하기] · [뒤로 가기]');
  await page.click('[data-action="open"][data-role="attack"]');
  await page.waitForSelector('[data-screen="squadEdit"][data-squad="atk"][data-new="0"]');
  await page.waitForTimeout(600);
  await shot('03-edit');
  const ed = await page.evaluate(() => {
    const top = document.querySelector<HTMLButtonElement>('.sqe-top [data-action="editSquad"]');
    return {
      top: top ? `${top.dataset.role}:${top.dataset.state}:${top.disabled ? 0 : 1}` : '-',
      rows: [...document.querySelectorAll<HTMLElement>('.sqe-members .sqe-row')].map((e) => (e.dataset.locked ? 'x' : e.dataset.officer ? 'o' : e.dataset.empty ? '_' : '?')).join(''),
      open: document.querySelectorAll('.sqe-members [data-action="pickOfficer"]').length,
      king: !!document.querySelector('.sqe-row[data-row="0"] .pc-medal-king') && !document.querySelector('.sqe-row[data-row="0"] [data-action="swapPiece"]'),
      swaps: document.querySelectorAll('.sqe-members [data-action="swapPiece"]').length,
      hurt: [...document.querySelectorAll<HTMLElement>('.sqe-row[data-officer] [data-field="status"]')].map((e) => e.dataset.injured).join(''),
      held: [...document.querySelectorAll<HTMLElement>('.sqe-row[data-officer] [data-field="held"]')].map((e) => {
        const it = e.querySelector<HTMLElement>('.sqe-item');
        return it ? `${it.dataset.item}${it.querySelector('.blink-box') ? '+' : ''}` : '-';
      }).join(','),
      acts: [...document.querySelectorAll<HTMLElement>('.sqe-acts .btn')].map((b) => b.dataset.action).join(','),
    };
  });
  if (ed.top !== 'attack:done:0') fail(`맨 위 줄이 ${ed.top}다 — 공격대 · 완성 · 눌리지 않는 줄`);
  if (ed.rows !== 'ooo__' || ed.open !== 2) fail(`줄이 「${ed.rows}」(빈 자리 단추 ${ed.open})다 — 다섯 줄에 셋 참 · 둘 「부대원 지정」`);
  if (!ed.king || ed.swaps !== 4) fail(`King 줄은 못 바꾸고 나머지 넷만 기물을 바꾼다 — King ${ed.king} · 바꾸기 단추 ${ed.swaps}`);
  if (ed.hurt !== '010') fail(`상태 칸이 「${ed.hurt}」다 — Rock(${own[1]})만 부상`);
  if (ed.held !== 'dae-gam-do+,-,-') fail(`병기구 칸이 「${ed.held}」다 — King만 대감도(후광)`);
  if (ed.acts !== 'saveSquad,backBottom') fail(`명령이 [${ed.acts}]다`);
  // 명령 글자 — 열 언어 어디서도 잘리지 않고 글자 하한(0.9rem) 밑으로 안 간다(`FitLabel`이 줄여도) (2026-11-27 하한)
  const fitByLang = await page.evaluate(async () => {
    const i18n = await import('/src/i18n/index.ts' as string);
    const before = i18n.currentLang();
    const root = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const out: { lang: string; px: number[]; cut: string[]; floor: number }[] = [];
    for (const { id } of i18n.LANGS) {
      i18n.setLang(id);
      await new Promise((r) => setTimeout(r, 250));
      const lbls = [...document.querySelectorAll<HTMLElement>('.sqe-acts .btn .lbl')];
      out.push({
        lang: id, floor: Math.round(root * 0.9 * 10) / 10,
        px: lbls.map((l) => Math.round(parseFloat(getComputedStyle(l).fontSize) * 10) / 10),
        cut: lbls.filter((l) => l.scrollWidth > l.clientWidth + 1).map((l) => l.textContent ?? ''),
      });
    }
    i18n.setLang(before);
    await new Promise((r) => setTimeout(r, 250));
    return out;
  });
  for (const f of fitByLang) {
    if (f.cut.length) fail(`부대 편집 명령 글자가 ${f.lang}에서 잘린다: ${f.cut.join(' / ')}`);
    if (f.px.some((px) => px < f.floor - 0.1)) fail(`부대 편집 명령 글자가 ${f.lang}에서 하한(${f.floor}px) 밑이다: ${f.px.join(', ')}`);
  }
  ok(`줄 ${ed.rows} · 부상 ${ed.hurt} · 병기 ${ed.held} · 명령 글자 ${fitByLang.map((f) => `${f.lang} ${f.px.join('/')}`).join(' · ')}`);

  step('기물 바꾸기 — Rock 줄을 Knight로 (농지와 같은 팝업)');
  await page.click('[data-field="piece-1"]');
  await page.waitForSelector('[data-modal="swapPiece"]');
  await page.waitForTimeout(600);   // 목판 · 금테 그림이 처음 읽히는 동안
  await shot('04-edit-swap');
  const swapOn = await page.$$eval('[data-modal="swapPiece"] .frm-swap-pc', (els) => els.map((e) => `${(e as HTMLElement).dataset.piece}:${(e as HTMLElement).dataset.on}`).join(','));
  if (!swapOn.split(',').includes('Rock:1')) fail(`기물 팝업이 [${swapOn}]다 — 지금 기물(Rock)이 켜져 있어야`);
  if (swapOn.includes('King')) fail('기물 팝업에 King이 있다');
  await page.click('[data-modal="swapPiece"] [data-piece="Knight"]');
  if (await page.getAttribute('.sqe-row[data-row="1"]', 'data-piece') !== 'Knight') fail('Rock 줄이 Knight가 되지 않았다');
  if (await page.getAttribute('[data-screen="squadEdit"]', 'data-dirty') !== '1') fail('기물을 바꿨는데 고친 것으로 안 친다');
  ok(`팝업 [${swapOn}] · Rock → Knight`);

  step('[부대 배치하기] → 「부대 배치」 물음 → 배치 편집: 옛 Rock 자리에 Knight, 옮기고 [배치 완료] = 부대째 저장');
  const before = (await squadNow('atk'))!.deploy.P1!;
  const rockAt = before.find((c) => c.piece === 'Rock')!;
  await page.click('[data-action="saveSquad"]');
  await page.waitForSelector('[data-modal="saveAsk"]');
  await page.waitForTimeout(400);
  await shot('05-save-ask');
  if (!await page.isEnabled('[data-action="saveDefault"]') || !await page.isEnabled('[data-action="saveToDeploy"]')) fail('저장 물음의 단추가 꺼져 있다');
  await page.click('[data-action="saveToDeploy"]');
  await page.waitForSelector('[data-screen="squadDeploy"][data-role="attack"][data-side="P1"]');
  await page.waitForTimeout(500);
  await shot('06-deploy');
  // 판은 창(15 × 8)만 그린다 — 옛 Rock 자리가 창 밖일 수 있어 장수 카드의 좌표(`cellName`)로 본다
  const cellName = (c: { x: number; y: number }) => `${String.fromCharCode(65 + c.x)}${c.y + 1}`;
  const knightAt = (await page.textContent('[data-action="deployPlace"][data-piece="Knight"] [data-field="at"]'))?.trim();
  if (knightAt !== cellName(rockAt)) fail(`Knight 카드의 자리가 ${knightAt}다 — 옛 Rock 자리 ${cellName(rockAt)}여야`);
  const cards = await page.$$eval('[data-action="deployPlace"]', (els) => els.map((e) => (e as HTMLElement).dataset.piece).join(','));
  if (cards !== 'King,Knight,Queen') fail(`장수 카드가 [${cards}]다`);
  // Knight 카드 → 빈 우리 칸 하나
  await page.click('[data-action="deployPlace"][data-piece="Knight"]');
  const target = await page.$('.sqb-cell[data-zone="ours"][data-team=""]:not([data-depot])');
  if (!target) fail('비어 있는 우리 칸이 창 안에 없다');
  const tx = Number(await target.getAttribute('data-x')); const ty = Number(await target.getAttribute('data-y'));
  await target.click();
  await page.waitForTimeout(100);
  if (!await page.$(`.sqb-cell[data-x="${tx}"][data-y="${ty}"][data-piece="Knight"]`)) fail('칸을 눌렀는데 옮겨지지 않았다');
  if (!await page.$('.sqb-cell.range')) fail('옮긴 뒤 움직일 칸이 안 보인다');
  await shot('07-deploy-moved');
  if ((await page.textContent('[data-action="deploySave"] .lbl'))?.trim() !== S('squad.deploy.done')) fail('공격대 배치의 마지막 단추가 「배치 완료」가 아니다');
  await page.click('[data-action="deploySave"]');
  await page.waitForSelector('[data-screen="squads"]');
  const atk1 = (await squadNow('atk'))!;
  if (atk1.picks.map((x) => x.piece).join(',') !== 'King,Knight,Queen') fail(`저장된 공격대가 ${JSON.stringify(atk1.picks)}다`);
  const kn = atk1.deploy.P1?.find((c) => c.piece === 'Knight');
  if (!kn || kn.x !== tx || kn.y !== ty) fail(`저장된 Knight 자리가 ${JSON.stringify(kn)}다 — (${tx},${ty})여야`);
  ok(`Knight가 옛 Rock 자리(${rockAt.x},${rockAt.y})에 섰고 (${tx},${ty})로 옮겨 저장 · 부대 관리로`);

  step('아이템 — King 카드의 [아이템] → 병기 · 아이템 고르기: 탕약 → 회수 → 탕약 → [설정 완료]');
  await page.click('[data-action="open"][data-role="attack"]');
  await page.waitForSelector('[data-screen="squadEdit"][data-squad="atk"]');
  await page.click('.sqe-row[data-piece="King"][data-officer]');
  await page.waitForSelector('.ofcard [data-action="heldOpen"]');
  if (await page.$('.ofcard [data-field="equip"]')) fail('장수 카드에 병기 줄이 남아 있다');
  // 카드 단추 — [아이템] · 붉은 [해제하기]([강화] 자리에 선다 `inLevelsSlot`). 닫기는 오른쪽 위 체크 (2026-11-27 공용 장수 상세)
  const cardActs = await page.$$eval('.ofcard .btn[data-action]', (els) => els.map((e) => (e as HTMLElement).dataset.action).join(','));
  if (cardActs !== 'heldOpen,cardRelease') fail(`카드 단추가 [${cardActs}]다 — [아이템] · [해제하기]`);
  if (await page.getAttribute('.ofcard [data-action="heldOpen"]', 'data-held') !== 'dae-gam-do') fail('[아이템] 단추가 든 대감도를 안 보인다');
  if (!await page.isEnabled('.ofcard [data-action="heldOpen"]')) fail('공격대 장수의 [아이템]이 꺼져 있다');
  await page.waitForTimeout(500);
  await shot('08-card');
  await page.click('.ofcard [data-action="heldOpen"]');
  await page.waitForSelector('[data-modal="heldPick"]');
  // 처음 탭은 병기(병기를 들었다) — 든 병기가 켜진다
  if (await page.getAttribute('[data-modal="heldPick"] .sqh-tab[data-on="1"]', 'data-tab') !== 'weapon') fail('병기를 든 장수인데 병기 탭으로 안 열린다');
  if (await page.getAttribute('[data-modal="heldPick"] .sqh-cell[data-equip="dae-gam-do"]', 'data-on') !== '1') fail('고르기 팝업의 병기 탭에서 든 병기가 안 켜진다');
  // 한 쪽에 넷 × 두 줄 = 8, 병기 15종은 두 쪽. 「n개」 — 전부 하나씩(대감도는 이 장수가 든 그 하나)
  const cellsOf = () => page.$$eval('[data-modal="heldPick"] .sqh-cell', (els) => els.map((e) => (e.querySelector('.sqh-cap') as HTMLElement).textContent ?? ''));
  const pg = await page.$eval('[data-modal="heldPick"] [data-field="heldPager"]', (e) => `${(e as HTMLElement).dataset.page}/${(e as HTMLElement).dataset.pages}`);
  if (pg === '2/2') await page.click('[data-modal="heldPick"] [data-action="heldPrevPage"]');   // 든 병기가 둘째 쪽이면 거기서 열린다
  const p1 = await cellsOf();
  const grid1 = await page.$eval('[data-modal="heldPick"] .sqh-grid', (g) => getComputedStyle(g).gridTemplateColumns.split(' ').length);
  const box1 = await page.$eval('[data-modal="heldPick"] .modal', (m) => m.getBoundingClientRect().height);
  await page.click('[data-modal="heldPick"] [data-action="heldNextPage"]');
  const p2 = await cellsOf();
  const box2 = await page.$eval('[data-modal="heldPick"] .modal', (m) => m.getBoundingClientRect().height);
  await page.click('[data-modal="heldPick"] [data-action="heldPrevPage"]');
  if (!pg.endsWith('/2') || p1.length !== 8 || p2.length !== EQUIPMENT.length - 8 || grid1 !== 4) fail(`쪽 ${pg} · 칸 ${p1.length}+${p2.length} · 열 ${grid1} — 넷 × 두 줄, 두 쪽이어야`);
  if ([...p1, ...p2].some((c) => c !== S('squad.items.left', { n: 1 }))) fail(`병기 칸 글자가 [${[...p1, ...p2].join(',')}]다 — 전부 「${S('squad.items.left', { n: 1 })}」여야`);
  if (Math.abs(box1 - box2) > 1) fail(`쪽을 넘기자 팝업 높이가 ${box1} → ${box2}로 바뀐다`);
  {
    // 탭 — 동전은 왼쪽 끝 · 이름은 열 언어 어디서도 한 줄, 「…」로 안 잘린다 · 금테 (2026-11-17 기획자)
    const names = ALL_STRINGS.map(({ lang, j }) => ({ lang, labels: ['squad.held.tab.weapon', 'squad.held.tab.item'].map((k) => j[k] ?? KO[k]!) }));
    const tabs = await page.evaluate((all) => {
      const tabEls = [...document.querySelectorAll('[data-modal="heldPick"] .sqh-tab')] as HTMLElement[];
      const lbls = tabEls.map((e) => e.querySelector('.sqh-tab-lbl') as HTMLElement);
      const keep = lbls.map((l) => l.textContent);
      const cut = all.flatMap((n) => n.labels.map((text, i) => {
        lbls[i]!.textContent = text;
        return lbls[i]!.scrollWidth > lbls[i]!.clientWidth + 0.5 || lbls[i]!.getClientRects().length > 1 ? `${n.lang}:${text}` : null;
      }).filter((x): x is string => x !== null));
      lbls.forEach((l, i) => { l.textContent = keep[i]!; });
      const left = tabEls.every((e) => (e.querySelector('.gic') as HTMLElement).getBoundingClientRect().left - e.getBoundingClientRect().left < 12);
      const frame = tabEls.map((e) => getComputedStyle(e).borderImageSource);
      // 쪽 넘김 단추 — 화살표 목판(`::before`) 한 장만. 단추 자체의 배경 · 테 그림은 없다
      const pgs = [...document.querySelectorAll('[data-modal="heldPick"] .pg-btn')].map((b) => {
        const cs = getComputedStyle(b);
        return `${cs.backgroundImage}|${cs.borderImageSource}|${getComputedStyle(b, '::before').backgroundImage.includes('pager-next') ? 'arrow' : '-'}`;
      });
      return { cut, left, frame, pgs };
    }, names);
    if (tabs.cut.length) fail(`탭 이름이 잘린다 — ${tabs.cut.join(', ')}`);
    if (!tabs.left || !tabs.frame.every((f) => f.includes('frame-gold-2'))) fail(`탭 — 동전 왼쪽 ${tabs.left} · 금테 ${tabs.frame.join(' / ')}`);
    if (tabs.pgs.some((x) => x !== 'none|none|arrow')) fail(`쪽 넘김 단추에 그림이 겹친다 — ${tabs.pgs.join(' / ')}`);
  }
  {
    // 칸마다 후광 · 머리 「보유」는 지닌 것 칸 위, 「회수」는 회수 칸 위 (2026-11-17 기획자)
    const look = await page.evaluate(() => {
      const m = document.querySelector('[data-modal="heldPick"]')!;
      const cells = [...m.querySelectorAll('.sqh-cell')];
      const cx = (e: Element) => { const r = e.getBoundingClientRect(); return r.left + r.width / 2; };
      const [own, rev] = [...m.querySelectorAll('.sqh-now-head > span')];
      return {
        glow: cells.filter((c) => c.querySelector('.blink-box')).length, cells: cells.length,
        head: `${own?.textContent}/${rev?.textContent}`,
        dOwn: Math.abs(cx(own!) - cx(m.querySelector('.sqh-now > .sqh-tile')!)),
        dRev: Math.abs(cx(rev!) - cx(m.querySelector('[data-action="heldRevoke"]')!)),
      };
    });
    if (look.glow !== look.cells) fail(`후광이 ${look.glow}/${look.cells}칸에만 있다`);
    if (look.head !== `${S('squad.held.head.own')}/${S('squad.held.head.revoke')}` || look.dOwn > 2 || look.dRev > 2) fail(`머리 줄 ${JSON.stringify(look)}`);
  }
  // 지닌 것 밑 줄은 효과 설명(「병기」 · 「아이템」이 아니다) · 이름 줄은 설명 길이와 상관없이 같은 높이(설명 칸은 언제나 두 줄 자리)
  const heldTxt = await page.textContent('[data-modal="heldPick"] [data-field="heldText"]');
  const nameTop = () => page.$eval('[data-modal="heldPick"] [data-field="heldName"]', (e) => e.getBoundingClientRect().top);
  const top1 = await nameTop();
  await page.$eval('[data-modal="heldPick"] [data-field="heldText"]', (e) => { (e as HTMLElement).dataset.keep = e.textContent ?? ''; e.textContent = 'x'; });
  const top2 = await nameTop();
  await page.$eval('[data-modal="heldPick"] [data-field="heldText"]', (e) => { e.textContent = 'x '.repeat(200); });
  const top3 = await nameTop();
  await page.$eval('[data-modal="heldPick"] [data-field="heldText"]', (e) => { e.textContent = (e as HTMLElement).dataset.keep ?? ''; });
  if (Math.abs(top1 - top2) > 0.5 || Math.abs(top1 - top3) > 0.5) fail(`설명 길이에 따라 이름 줄이 움직인다 — ${top1} / ${top2} / ${top3}`);
  if (!heldTxt || heldTxt === S('squad.held.tab.weapon') || heldTxt === S('squad.held.tab.item') || heldTxt === S('squad.held.tapGive')) fail(`지닌 것 밑 줄이 「${heldTxt}」다 — 효과 설명이어야`);
  await page.waitForTimeout(500);
  await shot('09-held-weapon');
  await page.click('[data-modal="heldPick"] .sqh-tab[data-tab="item"]');
  const itemCaps = await page.$eval('[data-modal="heldPick"] .sqh-cell[data-item="tang-yak"] .sqh-cap', (e) => e.textContent);
  if (itemCaps !== S('squad.items.left', { n: 2 })) fail(`탕약 칸이 「${itemCaps}」다 — 둘`);
  await page.click('[data-modal="heldPick"] .sqh-cell[data-item="tang-yak"]');
  await page.waitForTimeout(150);
  if (await page.getAttribute('[data-modal="heldPick"] .sqh-now [data-field="heldTile"]', 'data-held') !== 'tang-yak') fail('탕약을 골랐는데 고정 칸이 안 바뀐다');
  // 오른쪽 회수 — 누르면 비었음, 빈손이어도 눌린다(아무 일 없음)
  await page.click('[data-modal="heldPick"] [data-action="heldRevoke"]');
  if (await page.getAttribute('[data-modal="heldPick"] .sqh-now [data-field="heldTile"]', 'data-held') !== '') fail('회수했는데 고정 칸이 안 빈다');
  if (await page.textContent('[data-modal="heldPick"] [data-field="heldName"]') !== S('squad.held.empty')) fail('회수한 뒤 이름 칸이 「비었음」이 아니다');
  if (await page.textContent('[data-modal="heldPick"] [data-field="heldText"]') !== S('squad.held.tapGive')) fail('회수한 뒤 밑 줄이 「아이템을 선택하세요.」가 아니다');
  if (!await page.isEnabled('[data-modal="heldPick"] [data-action="heldRevoke"]')) fail('빈손인데 회수 단추가 꺼졌다');
  await page.waitForTimeout(300);
  await shot('10-held-empty');
  await page.click('[data-modal="heldPick"] .sqh-cell[data-item="tang-yak"]');
  await page.waitForTimeout(150);
  await shot('11-held-item');
  // [설정 완료] — 바뀌었으면 「적용되었습니다」 미니 팝업 → [확인]으로 카드에 (2026-11-17 기획자)
  if (await page.textContent('[data-action="heldClose"] .lbl') !== S('squad.held.done')) fail('고르기 팝업의 아래 단추가 [설정 완료]가 아니다');
  await page.click('[data-action="heldClose"]');
  await page.waitForSelector('[data-modal="heldSaved"]');
  if (await page.textContent('[data-modal="heldSaved"] .sqh-saved-msg') !== S('squad.held.saved')) fail('적용 알림 글이 다르다');
  if (await page.getAttribute('[data-modal="heldSaved"] [data-field="heldSavedName"]', 'data-held') !== 'tang-yak') fail('적용 알림 밑 줄이 탕약이 아니다');
  await page.waitForTimeout(400);
  await shot('12-held-saved');
  await page.click('[data-action="heldSavedOk"]');
  await page.waitForSelector('[data-modal="heldPick"]', { state: 'detached' });
  if (await page.getAttribute('.ofcard [data-action="heldOpen"]', 'data-held') !== 'tang-yak') fail('카드의 [아이템]이 탕약으로 안 바뀐다');
  // 아무것도 안 바꾸고 [설정 완료] — 알림 없이 곧장 카드로
  await page.click('.ofcard [data-action="heldOpen"]');
  await page.waitForSelector('[data-modal="heldPick"]');
  await page.click('[data-action="heldClose"]');
  await page.waitForSelector('[data-modal="heldPick"]', { state: 'detached' });
  if (await page.$('[data-modal="heldSaved"]')) fail('안 바꿨는데 적용 알림이 떴다');
  await page.click('.ofcard [data-action="closeCard"]');
  await page.waitForTimeout(150);
  if (await page.getAttribute('.sqe-row[data-piece="King"] [data-field="held"] .sqe-item', 'data-item') !== 'tang-yak') fail('King 줄 병기구 칸에 탕약이 안 보인다');
  // 계정에는 아직 안 얹혔다 — 초안이다(얹는 것은 [저장])
  if ((await profileNow()).marketCarry?.[own[0]!] !== 'dae-gam-do') fail('[부대 배치하기] 전에 아이템이 계정에 얹혔다 — 초안이어야');
  ok(`카드 단추 [${cardActs}] · 병기 두 쪽 ${p1.length}+${p2.length} · 탕약 → 회수 → 탕약 · 줄에 탕약 · 계정은 아직 대감도`);

  step('부대원 빼기 — Queen 카드의 [해제하기] → 맨 위 줄 경고 · [부대 배치하기]가 곧장 저장(덜 찬 부대)');
  await page.click('.sqe-row[data-row="2"][data-officer]');
  await page.click('.ofcard [data-action="cardRelease"]');
  await page.waitForTimeout(150);
  if (await page.getAttribute('.sqe-row[data-row="2"]', 'data-empty') !== '1') fail('뺀 줄이 빈 자리가 안 됐다');
  if (await page.getAttribute('.sqe-top [data-action="editSquad"]', 'data-state') !== 'partial') fail('덜 찬 부대의 맨 위 줄이 경고가 아니다');
  await shot('13-edit-partial');
  await page.click('[data-action="saveSquad"]');
  await page.waitForSelector('[data-screen="squads"]');
  const saved = await page.evaluate(() => {
    const p = (window as any).__profile.current as PlayerProfile;
    return { sq: p.squads.find((s) => s.id === 'atk'), carry: p.marketCarry };
  });
  if (saved.sq?.picks.length !== 2 || saved.sq.picks[1]!.piece !== 'Knight') fail(`저장된 부대가 ${JSON.stringify(saved.sq?.picks)}다`);
  if (saved.carry?.[own[0]!] !== 'tang-yak') fail('탕약이 저장되지 않았다');
  const go2 = await goes();
  if (go2[0]?.action !== 'open' || go2[0].state !== 'partial' || go2[0].mark !== 'partial') fail(`덜 찬 공격대의 칸 단추가 ${JSON.stringify(go2[0])}다`);
  if (await page.isEnabled('[data-action="march"]')) fail('공격대가 덜 찼는데 [출진하기]가 켜져 있다');
  // 서버도 덜 찬 부대를 버리지 않는다 — 되접기(`migrateProfile`)가 읽을 때마다 지난다. 저장 큐가 다 나갈 때까지 본다
  await page.evaluate(() => (window as any).__profile.flush());
  let server: Squad | undefined;
  for (let i = 0; i < 16; i += 1) {
    server = (await getProfile(uid))!.squads.find((s) => s.id === 'atk');
    if (server?.picks.length === 2) break;
    await page.waitForTimeout(500);
  }
  if (server?.picks.length !== 2) fail(`서버의 덜 찬 부대가 ${JSON.stringify(server?.picks)}다 — 되접기가 버렸다`);
  await shot('14-list-partial');
  ok('덜 찬 부대 · 탕약이 한 번에 저장됐다 · 칸 단추 경고 · [출진하기] 꺼짐 · 서버도 2명');

  step('수비대 — 장수의 [아이템]은 꺼진다 · 빼고 [뒤로 가기]는 묻고, [계속 고치기] · [나가기]면 계정 그대로');
  await page.click('[data-action="open"][data-role="defense"]');
  await page.waitForSelector('[data-screen="squadEdit"][data-squad="def"]');
  if (await page.getAttribute('.sqe-top [data-action="editSquad"]', 'data-role') !== 'defense') fail('수비대 편집의 맨 위 줄이 수비대가 아니다');
  const defPieces = await page.$$eval('.sqe-members .frm-piece', (els) => els.every((e) => (e as HTMLImageElement).src.includes('-foe.')));
  if (!defPieces) fail('수비대 편집의 기물 색이 북군이 아니다');
  await page.click('.sqe-row[data-row="1"][data-officer]');
  await page.waitForSelector('.ofcard [data-action="heldOpen"]');
  if (await page.isEnabled('.ofcard [data-action="heldOpen"]')) fail('수비대 장수의 [아이템]이 켜져 있다 — 수비대는 아이템을 안 든다');
  await page.click('.ofcard [data-action="cardRelease"]');
  await page.waitForTimeout(150);
  await page.click('[data-action="backBottom"]');
  await page.waitForSelector('[data-modal="leaveSquad"]');
  await page.waitForTimeout(700);   // 목판 그림이 처음 읽히는 동안
  await shot('15-leave');
  {
    // 단추 이름 앞의 띄어쓰기가 살아 있다 — 본문 칸이 flex라 글 조각이 따로 서면 「내용은[저장]을」로 붙었다
    const gap = await page.evaluate(() => {
      const nameEl = document.querySelector('[data-field="leaveBtnName"]')!;
      const text = nameEl.previousSibling as Text | null;
      if (!text || !text.length) return 99;   // 단추 이름이 맨 앞인 언어
      const r = document.createRange();
      r.setStart(text, 0); r.setEnd(text, text.length - 1);
      const rects = [...r.getClientRects()];
      const last = rects[rects.length - 1]!;
      const name = nameEl.getBoundingClientRect();
      return Math.abs(last.top - name.top) < 4 ? Math.round(name.left - last.right) : 99;   // 줄이 갈리면 띄어쓰기가 줄 끝에 있다
    });
    if (gap < 2) fail(`「[저장]」 앞 띄어쓰기가 없다 — 간격 ${gap}px`);
    // 팝업 크기는 가장 긴 언어로 못 박았다 — 열 언어의 문구를 끼워 넣어 제목 · 단추가 한 줄에 들고 본문이 두 줄 안 · 높이가 같은지 잰다 (2026-11-17)
    const langs = ALL_STRINGS.map(({ lang, j }) => {
      const g = (k: string) => j[k] ?? KO[k]!;
      return { lang, title: g('squad.leave.title'), body: g('squad.leave.body'), save: `[${g('squad.cmd.saveOnly')}]`, no: g('squad.leave.no'), yes: g('squad.leave.yes') };
    });
    const fit = await page.evaluate((all) => {
      const m = document.querySelector('[data-modal="leaveSquad"] .modal') as HTMLElement;
      const title = m.querySelector('[data-field="leaveTitle"]') as HTMLElement;
      const body = m.querySelector('[data-field="leaveBody"]') as HTMLElement;
      const no = m.querySelector('[data-action="leaveStay"] .lbl') as HTMLElement;
      const yes = m.querySelector('[data-action="leaveYes"] .lbl') as HTMLElement;
      const keep = [body.innerHTML, title.textContent, no.textContent, yes.textContent] as const;
      const out = all.map((l) => {
        title.textContent = l.title; no.textContent = l.no; yes.textContent = l.yes;
        const [b1, b2 = ''] = l.body.split('{btn}');
        body.textContent = '';
        const name = document.createElement('span');
        name.className = 'nobr'; name.textContent = l.save;
        const wrap = document.createElement('span');   // 화면과 같은 한 덩어리(`LeaveBody`)
        wrap.append(b1!, name, b2);
        body.append(wrap);
        const over = (e: HTMLElement) => Math.max(0, Math.ceil(e.scrollWidth - e.clientWidth));
        const lh = parseFloat(getComputedStyle(body).lineHeight);
        return { lang: l.lang, title: over(title), no: over(no.parentElement as HTMLElement) + over(no), yes: over(yes.parentElement as HTMLElement) + over(yes),
          lines: Math.round(body.scrollHeight / lh), h: Math.round(m.getBoundingClientRect().height), split: name.getClientRects().length };
      });
      body.innerHTML = keep[0]; title.textContent = keep[1]; no.textContent = keep[2]; yes.textContent = keep[3];
      return out;
    }, langs);
    console.log(`    언어별 — ${fit.map((f) => `${f.lang} 제목+${f.title} 단추+${f.no}/${f.yes} 본문${f.lines}줄 높이${f.h} 이름${f.split}줄`).join(' · ')}`);
    const bad = fit.filter((f) => f.title > 0 || f.no > 0 || f.yes > 0 || f.lines > 2 || f.split !== 1);
    if (bad.length) fail(`나가기 팝업이 언어에 따라 넘친다 — ${bad.map((f) => f.lang).join(', ')}`);
    if (new Set(fit.map((f) => f.h)).size !== 1) fail(`나가기 팝업 높이가 언어마다 다르다 — ${fit.map((f) => `${f.lang}:${f.h}`).join(' ')}`);
  }
  await page.click('[data-action="leaveStay"]');
  await page.waitForSelector('[data-modal="leaveSquad"]', { state: 'detached' });
  if (!await page.$('[data-screen="squadEdit"][data-squad="def"][data-dirty="1"]')) fail('[계속 고치기] 뒤 편집에 고친 채로 남지 않았다');
  await page.click('[data-action="backBottom"]');
  await page.waitForSelector('[data-modal="leaveSquad"]');
  await page.click('[data-action="leaveYes"]');
  await page.waitForSelector('[data-screen="squads"]');
  if ((await squadNow('def'))?.picks.length !== 5) fail('저장하지 않고 나갔는데 수비대가 바뀌었다');
  ok('[아이템] 꺼짐 · 나가기 물음 · [계속 고치기] · [나가기] · 계정 그대로');

  step('공격대 비우기 — 남은 둘을 빼고 저장하면 칸이 빈다(부대원이 없으면 칸을 비운다)');
  await page.click('[data-action="open"][data-role="attack"]');
  await page.waitForSelector('[data-screen="squadEdit"][data-squad="atk"]');
  for (let i = 0; i < 2; i += 1) {
    await page.click('.sqe-row[data-officer]');
    await page.click('.ofcard [data-action="cardRelease"]');
    await page.waitForTimeout(150);
  }
  if (await page.getAttribute('.sqe-top [data-action="editSquad"]', 'data-state') !== 'empty') fail('다 뺐는데 맨 위 줄이 빈 칸이 아니다');
  await page.click('[data-action="saveSquad"]');
  await page.waitForSelector('[data-screen="squads"]');
  if (await squadNow('atk')) fail('다 빼고 저장했는데 공격대 칸이 남았다');
  const list3 = await strips();
  if (list3[0]?.state !== 'empty' || !list3[0].unformed || list3[0].cells !== 0) fail(`빈 공격대 칸이 ${JSON.stringify(list3[0])}다 — 「미편성」 획`);
  const go3 = await goes();
  if (go3[0]?.action !== 'fill' || go3[0].mark !== 'empty') fail(`빈 공격대의 칸 단추가 ${JSON.stringify(go3[0])}다 — [편성하기]`);
  await shot('16-list-empty');
  ok('공격대 칸 비움 · 「미편성」 · [편성하기]');

  step('빈 칸 채우기 — 다섯 줄 · 장수 고르기(소속 칸) · 수비대 · 보초병 장수는 「소속 변경」 · 기본 배치로 저장');
  await page.click('[data-action="fill"][data-role="attack"]');
  await page.waitForSelector('[data-screen="squadEdit"][data-squad="atk"][data-new="1"]');
  const start = await page.$$eval('.sqe-row[data-piece]', (els) => els.map((e) => `${(e as HTMLElement).dataset.piece}${(e as HTMLElement).dataset.empty ? '_' : ''}`));
  if (start.join(',') !== 'King_,Rock_,Queen_,Bishop_,Knight_') fail(`새 부대의 처음 포지션이 [${start.join(' ')}]다`);
  await shot('17-new-empty');
  /** 줄의 「부대원 지정」 → 장수 고르기에서 `sel`에 맞는 줄(없으면 쪽을 넘긴다) → 카드의 [선택하기]. 고른 장수 id를 돌려준다 */
  const choose = async (row: number, sel: string): Promise<OfficerId> => {
    await page.click(`[data-action="pickOfficer"][data-row="${row}"]`);
    await page.waitForSelector('[data-modal="officerPick"] .ofc-row[data-officer]');
    for (let i = 0; ; i += 1) {
      const hit = page.locator(`[data-modal="officerPick"] .ofc-row[data-officer]${sel}`).first();
      if (await hit.count()) {
        const id = (await hit.getAttribute('data-officer')) as OfficerId;
        await hit.click();
        await page.click('.ofcard [data-action="cardSelect"]');
        return id;
      }
      const next = await page.$('[data-modal="officerPick"] [data-action="nextPage"]:not([disabled])');
      if (!next || i > 10) fail(`장수 고르기에 ${sel} 줄이 없다`);
      await next.click();
      await page.waitForTimeout(150);
    }
  };
  const closed = () => page.waitForSelector('[data-modal="officerPick"]', { state: 'detached' });
  // King — 처음 공격대의 King(E급이 아닌 것을 안다)
  await choose(0, `[data-officer="${own[0]}"]`);
  await closed();
  // 수비대 장수 — 소속 칸이 「수비대」, 고르면 「소속 변경」(지금 자리: 수비대 · 그 기물)
  const fromDef = await choose(1, `[data-officer="${DEF_OFFICER}"]:has([data-field="duty"][data-duty="defense"])`);
  await page.waitForSelector('[data-modal="dupeOfficer"]');
  const now1 = await page.$eval('[data-field="dupeNow"]', (e) => `${(e as HTMLElement).dataset.where}:${(e as HTMLElement).dataset.piece}`);
  if (now1 !== 'defense:Rock') fail(`소속 변경 물음이 「${now1}」다 — 수비대 Rock`);
  await page.waitForTimeout(400);
  await shot('18-dupe-defense');
  await page.click('[data-action="dupeChange"]');
  await closed();
  // 농지 보초병 — 소속 칸이 「보초병」
  await choose(2, `[data-officer="${GUARD}"]:has([data-field="duty"][data-duty="guard"])`);
  await page.waitForSelector('[data-modal="dupeOfficer"]');
  const now2 = await page.$eval('[data-field="dupeNow"]', (e) => (e as HTMLElement).dataset.where);
  if (now2 !== 'guard') fail(`보초병의 소속 변경 물음이 「${now2}」다`);
  await page.click('[data-action="dupeChange"]');
  await closed();
  // 소속 없는 장수 둘 — 고르면 물음 없이 곧장 선다
  for (const row of [3, 4]) {
    await choose(row, ':has([data-field="duty"][data-duty="none"])');
    await closed();
    if (await page.$('[data-modal="dupeOfficer"]')) fail('소속 없는 장수인데 소속 변경을 묻는다');
  }
  await page.waitForTimeout(800);   // 방금 고른 장수의 꼬마 그림이 읽히는 동안
  await shot('19-new-full');
  if (await page.$$eval('.sqe-members .sqe-row[data-officer]', (els) => els.length) !== 5) fail('다섯 줄을 다 채우지 못했다');
  if (await page.getAttribute('.sqe-top [data-action="editSquad"]', 'data-state') !== 'done') fail('다 채웠는데 맨 위 줄이 완성이 아니다');
  // 저장 전에는 계정이 그대로 — 수비대 · 보초병에 그대로 있다
  const pre = await profileNow();
  if (!pre.squads.find((s) => s.id === 'def')?.picks.some((x) => x.officer === fromDef) || !pre.farmGuards?.some((g) => g.officer === GUARD)) fail('저장 전에 수비대 · 보초병에서 장수가 빠졌다');
  await page.click('[data-action="saveSquad"]');
  await page.waitForSelector('[data-modal="saveAsk"]');
  await page.click('[data-action="saveDefault"]');
  await page.waitForSelector('[data-screen="squads"]');
  const fin = await profileNow();
  const atk2 = fin.squads.find((s) => s.id === 'atk');
  const def2 = fin.squads.find((s) => s.id === 'def');
  if (atk2?.picks.length !== 5 || atk2.deploy.P1 !== null) fail(`채운 공격대가 ${JSON.stringify(atk2)}다 — 다섯 명 · 기본 배치(저장 안 함)`);
  if (def2?.picks.length !== 4 || def2.picks.some((x) => x.officer === fromDef)) fail(`수비대에서 데려온 장수가 안 빠졌다 — ${JSON.stringify(def2?.picks)}`);
  if (fin.farmGuards?.some((g) => g.officer === GUARD)) fail('보초병에서 데려온 장수가 안 빠졌다');
  await page.waitForTimeout(1_200);   // 방금 고른 장수의 꼬마 그림이 읽히는 동안
  await shot('20-list-full');
  const list4 = await strips();
  if (list4.map((s) => `${s.slot}:${s.state}:${s.cells}`).join(',') !== 'atk:done:5,def:done:4') fail(`채운 뒤 칸이 ${JSON.stringify(list4)}다`);
  if (!await page.isEnabled('[data-action="march"]')) fail('두 칸이 다 섰는데 [출진하기]가 꺼져 있다');
  ok(`공격대 5 (${officerById.get(fromDef)?.name}은 수비대에서, ${officerById.get(GUARD)?.name}은 보초병에서) · 수비대 4 · 보초병 빠짐 · [출진하기] 켜짐`);

  if (errors.length) fail(`콘솔 오류 — ${errors.join(' | ')}`);
  console.log(`\n✓ 병영 UX 한 바퀴 완주${LANG ? ` (${LANG})` : ''} — 사진 ${SHOTS}`);
} catch (e) {
  console.error(`✗ ${e instanceof Error ? e.message : String(e)}`);
  await shot('zz-fail').catch(() => undefined);
  exitCode = 1;
} finally {
  await browser.close();
  await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${uid}`, {
    method: 'DELETE', headers: { apikey: SUPABASE_SECRET_KEY, Authorization: `Bearer ${SUPABASE_SECRET_KEY}` },
  });
  await pool.end();
}
process.exit(exitCode);
