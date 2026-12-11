/**
 * 수비군 방침 눈 확인 · 흐름 검사 (2026-10-30, GDD §8.8 단계 6 · 2026-12-11 방침 화면 개편 · 출정 지도에 맞춤) — **시험 계정 둘 · 진짜 DB**로 민다.
 *
 *   npm run smoke:policy-ux -- [--url http://localhost:5173] [--out 폴더]   (UI_LANG=mn 이면 그 언어 화면으로 — 글자가 줄에서 잘리는가는 언어마다 다르다)
 *
 * dev 화면과 그 화면이 부르는 server-api가 **새 코드로** 떠 있어야 한다(스모크처럼 제 안에서 띄우지 않는다).
 *
 * 계정 — 수비(D, 도시 Lv2, 수비대 King = 고유기술 장수 · 둘째 · 셋째가 Lv2로 증폭 · 공포를 안다) · 공격(A, Lv2). 둘 다 오늘 도적떼는 막은 것으로
 *  1. 방침 화면 — 병영 → 수성군 편집 → [저장하기] → [배치하기] → [수비 방침 설정] → 물음 [방침 설정] (방침은 부대 저장 흐름 안에 있다, 12-03)
 *     · 머리 판 장수 카드 = 부대원 · 행동: 둘째 장수를 호위로(King 아닌 기물엔 수성이 꺼져 있다)
 *     · 책략: 셋째 장수의 1순위 빈 칸 → 책략 판(이 장수가 배운 것만, 고르기 전 [등록] 꺼짐) → 공포 등록 → 최소 확률 +10
 *     · 고유기술: 첫 줄(King) SP 하한 +1 → [저장] = 부대 · 배치 · 방침을 한 번에 저장하고 부대 관리로
 *  2. 서버 — 계정의 부대 방침이 화면 그대로 · `defenses` 스냅샷 = `resolvePolicy()`(키 차례는 jsonb가 바꾸므로 맞춰 견준다)
 *  3. 저장하지 않고 나가면 묻고 배치 편집으로(저장 안 됨) · 새 책략 알림 — 책략을 하나 더 배우면 다시 들어올 때 한 번 뜨고, 닫으면 다시 안 뜬다
 *  4. 공성전 — A가 출정 지도 공성전 쪽에서 D를 친다. 상세는 공성전 판(방침은 안 보인다) · 판은 수성전(성채 9칸 · 북군 군량고 없음) ·
 *     판 · 서버에 굳힌 방침 = 스냅샷 · 항복 → 방어 기록에 판 종류(siege)와 방침 · 서버 재생(정산)이 같은 판을 냈다(이력이 남았다)
 * 끝나면(실패해도) 계정을 지운다.
 */

import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import type { Browser, BrowserContext, Page } from 'playwright';
import { SORTIE_TUTORIALS, createProfile, effectivePolicy, garrisonOf, newInstance, officerDuty, resolvePolicy } from '@samchess/meta';
import type { PlayerProfile, SquadPolicy } from '@samchess/meta';
import type { OfficerId, TacticId } from '@samchess/rules';
import { OFFICERS } from '@samchess/data';
import { pool } from '../packages/server-api/src/db.ts';
import { getProfile, saveProfileTrusted } from '../packages/server-api/src/profileStore.ts';
import { withGarrisons } from '../packages/meta/test/fixtures.ts';
import { MIN_SPEC_PORTRAIT } from './minSpec.ts';
import { quietRaid } from './quietRaid.ts';
import { reenter } from './reenter.ts';

const argv = process.argv.slice(2);
const flag = (name: string, fallback: string): string => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] ? argv[i + 1]! : fallback;
};
const BASE = flag('url', 'http://localhost:5173');
const OUT = flag('out', join(tmpdir(), 'samchess-policy-ux'));
mkdirSync(OUT, { recursive: true });

const SUPABASE_URL = process.env['SUPABASE_URL'];
const SUPABASE_SECRET_KEY = process.env['SUPABASE_SECRET_KEY'];
if (!SUPABASE_URL || !SUPABASE_SECRET_KEY) {
  console.error('✗ .env에 SUPABASE_URL · SUPABASE_SECRET_KEY가 있어야 한다');
  process.exit(1);
}

const uids: string[] = [];
let browser: Browser | null = null;
let failed = false;
const ok = (msg: string): void => console.log(`✓ ${msg}`);
class Stop extends Error {}
function fail(msg: string): never { failed = true; console.error(`✗ ${msg}`); throw new Stop(msg); }

async function cleanup(): Promise<void> {
  await browser?.close().catch(() => {});
  await Promise.all(uids.map((uid) => fetch(`${SUPABASE_URL}/auth/v1/admin/users/${uid}`, {
    method: 'DELETE',
    headers: { apikey: SUPABASE_SECRET_KEY!, Authorization: `Bearer ${SUPABASE_SECRET_KEY}` },
  })));
  await pool.end().catch(() => {});
  if (uids.length) console.log(`✓ 시험 계정 ${uids.length}개 정리`);
}

/** 장수 하나를 Lv(배운 책략 수 + 1)로 — 성장 스택을 직접 쌓는다(길이 = 레벨 − 1) */
function teach(p: PlayerProfile, officer: OfficerId, tactics: TacticId[]): PlayerProfile {
  const inst = p.roster[officer]!;
  const growth = tactics.map((t) => ({ stat: 'hp' as const, tactics: [t] }));
  return { ...p, roster: { ...p.roster, [officer]: { ...inst, level: growth.length + 1, growth } } };
}

async function account(tag: string, shape: (p: PlayerProfile) => PlayerProfile = (p) => p):
  Promise<{ uid: string; email: string; password: string; profile: PlayerProfile }> {
  const email = `policy-${tag}-${randomUUID()}@samchess.test`;
  const password = randomUUID();
  const res = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
    method: 'POST',
    headers: { apikey: SUPABASE_SECRET_KEY!, Authorization: `Bearer ${SUPABASE_SECRET_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, email_confirm: true }),
  });
  if (!res.ok) fail(`「${tag}」 계정 생성 실패 — ${res.status} ${await res.text()}`);
  const { id } = await res.json() as { id: string };
  uids.push(id);
  const base = createProfile(`방침-${tag}-${randomUUID().slice(0, 4)}`, 9);
  const profile = shape(quietRaid(withGarrisons({
    ...base, cityLevel: 2, grain: 20, grainAt: Date.now(), tutorial: { done: [...SORTIE_TUTORIALS] },
  })));
  await saveProfileTrusted(id, profile);
  return { uid: id, email, password, profile };
}

async function shot(page: Page, name: string): Promise<void> {
  const frame = await page.$('#frame');
  await (frame ?? page).screenshot({ path: join(OUT, `${name}.png`) });
}

const UI_LANG = process.env['UI_LANG'];

async function login(ctx: BrowserContext, who: { email: string; password: string }, errors: string[]): Promise<Page> {
  if (UI_LANG) await ctx.addInitScript((l) => { try { localStorage.setItem('samchess.lang', l); } catch { /* 없다 */ } }, UI_LANG);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.click('.scr-title [data-action="loginOpen"]');
  await page.fill('[data-modal="login"] [data-field="email"]', who.email);
  await page.fill('[data-modal="login"] [data-field="password"]', who.password);
  await page.click('[data-modal="login"] [data-action="enter"]');
  await page.waitForSelector('.scr-main', { timeout: 20_000 }).catch(() => fail('로그인했는데 메인이 안 뜬다'));
  await page.waitForFunction(() => !document.getElementById('frame')?.hasAttribute('data-sky'), undefined, { timeout: 15_000 }).catch(() => {});
  await page.waitForTimeout(600);
  return page;
}

/** 저장이 서버에 닿을 때까지 — 저장은 계정 큐가 비동기로 보낸다 */
async function until<T>(read: () => Promise<T>, good: (v: T) => boolean, what: string, ms = 15_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await read();
    if (good(v)) return v;
    if (Date.now() > end) return fail(`${what} — 기다려도 안 바뀐다: ${JSON.stringify(v)?.slice(0, 400)}`);
    await new Promise((r) => setTimeout(r, 400));
  }
}

/** 키 차례를 맞춘 JSON — `jsonb`는 키를 제 차례(길이 · 글자)로 다시 늘어놓아 그대로 견주면 같은 방침도 다르게 나온다 */
const canon = (v: unknown): string => JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x)
  ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, (x as Record<string, unknown>)[k]])) : x));

try {
  let skilled = '' as OfficerId;
  const D = await account('D', (p0) => {
    // King을 고유기술이 있는 장수로 — 고유기술 판은 부대에 고유기술 장수가 있어야 열린다(심은 D급 셋은 없다).
    // 한 장수는 한 자리에만 서므로 어느 부대에도 없는 장수를 고른다(공격대에 선 장수를 넣으면 저장이 수비대에서 뺀다)
    const def0 = garrisonOf(p0)!;
    skilled = OFFICERS.find((o) => o.uniqueSkill && o.grade !== 'E' && officerDuty(p0, o.id as OfficerId) === null)!.id as OfficerId;
    const p: PlayerProfile = {
      ...p0, roster: { ...p0.roster, [skilled]: p0.roster[skilled] ?? newInstance(skilled) },
      squads: p0.squads.map((s) => (s.id !== def0.id ? s : { ...s, picks: s.picks.map((x, i) => (i === 0 ? { ...x, officer: skilled } : x)) })),
    };
    const sq = garrisonOf(p)!;
    return teach(teach(p, sq.picks[1]!.officer, ['jeung-pok' as TacticId]), sq.picks[2]!.officer, ['gong-po' as TacticId]);
  });
  const A = await account('A');
  const dSquad = garrisonOf(D.profile)!;
  const before = effectivePolicy(D.profile, dSquad);
  // 기본 방침에는 책략 줄이 없다(12-03 방침 화면 개편 — 칸에 직접 등록한다)
  if (before.tactics.length !== 0) fail(`D의 기본 책략 방침이 비어 있지 않다 — ${JSON.stringify(before.tactics)}`);
  const second = dSquad.picks[1]!;
  const third = dSquad.picks[2]!;
  const policyOf = async (): Promise<SquadPolicy | undefined> => (await getProfile(D.uid))!.squads.find((s) => s.id === dSquad.id)?.policy;
  const snapOf = async (): Promise<any> => (await pool.query<{ snapshot: any }>('select snapshot from defenses where uid = $1', [D.uid])).rows[0]?.snapshot;

  browser = await chromium.launch();
  const errors: string[] = [];

  /** 병영 → 수성군 편집 → [저장하기] → [배치하기] → 배치 [수비 방침 설정] → 물음 [방침 설정] — 방침 화면은 부대 저장 흐름 안에 있다(12-03) */
  const openPolicy = async (page: Page): Promise<void> => {
    await page.click('.scr-main [data-place="barracks"]', { force: true });
    await page.waitForSelector('.scr-place-barracks');
    await page.click('[data-action="editSquad"][data-role="defense"]');
    await page.waitForSelector(`[data-screen="squadEdit"][data-squad="${dSquad.id}"]`, { timeout: 10_000 }).catch(() => fail('수성군 편집이 안 뜬다'));
    await page.click('[data-action="saveSquad"]');
    await page.click('[data-modal="saveAsk"] [data-action="saveToDeploy"]');
    await page.waitForSelector('[data-screen="squadDeploy"]', { timeout: 10_000 }).catch(() => fail('[배치하기]가 배치 편집을 안 연다'));
    await page.click('[data-action="deploySave"]');
    await page.waitForSelector('[data-modal="policyAsk"]', { timeout: 5_000 }).catch(() => fail('수성군 배치를 마쳤는데 방침을 묻지 않는다'));
    await page.click('[data-modal="policyAsk"] [data-action="policyOpen"]');
    await page.waitForSelector(`[data-screen="garrisonPolicy"][data-squad="${dSquad.id}"][data-tab="stance"]`, { timeout: 10_000 })
      .catch(() => fail('[방침 설정]이 방침 화면을 안 연다'));
  };
  const chance = async (page: Page): Promise<number> => Number(await page.getAttribute('[data-field="chance"]', 'data-value'));

  // ── 1. 방침 화면 ──
  const dCtx = await browser.newContext({ viewport: MIN_SPEC_PORTRAIT });
  let page = await login(dCtx, D, errors);
  await openPolicy(page);
  const who = await page.$$eval('[data-action="policyWho"]', (b) => b.map((x) => x.getAttribute('data-officer')));
  if (who.length !== dSquad.picks.length || !dSquad.picks.every((x) => who.includes(x.officer))) fail(`머리 판의 장수 카드가 부대원과 다르다 — ${who.join(',')}`);
  await shot(page, 'p1-stance');

  // 행동 — 둘째 장수를 호위로(King 아닌 기물에는 수성이 없다)
  await page.click(`[data-action="policyWho"][data-officer="${second.officer}"]`);
  await page.waitForSelector(`.gpl-body[data-officer="${second.officer}"]`, { timeout: 3_000 }).catch(() => fail('장수 카드를 눌렀는데 가운데 판이 안 바뀐다'));
  if (!await page.$('.gpl-st[data-choice="hold"][disabled]')) fail('King 아닌 기물에 수성이 켜져 있다');
  await page.click('.gpl-st[data-choice="escort"]');
  await page.waitForSelector('.gpl-stance-tab[data-stance="escort"]', { timeout: 3_000 }).catch(() => fail('호위를 골랐는데 판이 안 바뀐다'));
  if (await page.getAttribute('[data-screen="garrisonPolicy"]', 'data-dirty') !== '1') fail('고쳤는데 화면이 「고침」을 모른다');
  await shot(page, 'p2-stance-escort');

  // 책략 — 셋째 장수의 1순위 칸이 비어 있다 → 책략 판에서 공포 등록 → 최소 확률 한 눈금 올림
  await page.click(`[data-action="policyWho"][data-officer="${third.officer}"]`);
  await page.click('[data-action="policyTurnNext"]');
  await page.waitForSelector('[data-screen="garrisonPolicy"][data-tab="tactic"]', { timeout: 3_000 }).catch(() => fail('[>]가 책략 판으로 안 넘긴다'));
  await page.waitForSelector(`.gpl-tac-tab[data-officer="${third.officer}"][data-slot="0"][data-learned="1"]:not([data-tactic])`, { timeout: 3_000 })
    .catch(() => fail('셋째 장수의 1순위 칸이 빈 칸(배운 책략 있음)이 아니다'));
  if (await page.getAttribute('[data-field="chance"]', 'data-empty') !== '1') fail('빈 칸인데 확률이 적혀 있다');
  await shot(page, 'p3-tactic-empty');
  await page.click('[data-action="pickSlot"][data-slot="0"]');
  await page.waitForSelector('[data-modal="tacticPick"]', { timeout: 3_000 }).catch(() => fail('순위 칸을 눌렀는데 책략 판이 안 뜬다'));
  const offered = await page.$$eval('[data-modal="tacticPick"] [data-action="pickTactic"]', (b) => b.map((x) => x.getAttribute('data-tactic')));
  if (!offered.includes('gong-po') || offered.includes('jeung-pok')) fail(`책략 판에 이 장수가 배운 것만 있어야 한다 — ${offered.join(',')}`);
  if (!await page.$('[data-modal="tacticPick"] [data-action="pickOk"][disabled]')) fail('아무것도 안 골랐는데 [등록]이 켜져 있다');
  await page.click('[data-modal="tacticPick"] [data-action="pickTactic"][data-tactic="gong-po"]');
  await shot(page, 'p4-tactic-pick');
  await page.click('[data-modal="tacticPick"] [data-action="pickOk"]');
  await page.waitForSelector(`.gpl-tac-tab[data-slot="0"][data-tactic="gong-po"]`, { timeout: 3_000 }).catch(() => fail('[등록]했는데 1순위 칸이 공포가 아니다'));
  const c0 = await chance(page);
  await page.click('[data-action="chanceUp"]');
  const c1 = await chance(page);
  if (c1 !== c0 + 10) fail(`[+]가 확률을 한 눈금(10) 안 올렸다 — ${c0} → ${c1}`);
  await shot(page, 'p4b-tactic');

  // 고유기술 — 열려 있으면 King(첫 장수)의 SP 하한을 1 올린다
  await page.click('[data-action="policyTurnNext"]');
  await page.waitForSelector('[data-screen="garrisonPolicy"][data-tab="skill"]', { timeout: 3_000 });
  let skillOfficer: string | null = null;
  let minSp: number | null = null;
  if (await page.$('[data-field="skillOff"]')) fail(`고유기술 장수(${skilled})가 있는데 고유기술 판이 닫혀 있다`);
  {
    skillOfficer = await page.getAttribute('[data-field="skillRule"]', 'data-officer');
    const sp0 = Number(await page.getAttribute('[data-field="minSp"]', 'data-value'));
    await page.click('[data-action="spUp"]');
    minSp = Number(await page.getAttribute('[data-field="minSp"]', 'data-value'));
    if (skillOfficer !== skilled) fail(`고유기술 판의 첫 줄이 King(${skilled})이 아니다 — ${skillOfficer}`);
    if (minSp !== sp0 + 1) fail(`[+]가 SP 하한을 1 안 올렸다 — ${sp0} → ${minSp}`);
    await shot(page, 'p5-skill');
  }
  // [저장] — 부대 저장 흐름으로 들어왔으니 부대 · 배치 · 방침을 한 번에 저장하고 부대 관리로
  await page.click('[data-action="savePolicy"]');
  await page.waitForSelector('[data-screen="squads"]', { timeout: 10_000 }).catch(() => fail('방침 [저장]이 부대 관리로 안 간다'));
  ok(`방침 화면 — 장수 카드 ${who.length} · 행동(${second.piece} → 호위) · 책략(공포 등록 · ${c0} → ${c1}%) · 고유기술(${skillOfficer ?? '닫힘'}${minSp !== null ? ` SP ≥ ${minSp}` : ''}) · [저장] → 부대 관리`);

  // ── 2. 서버 ──
  const saved = (await until(policyOf, (p) => p?.stances?.[second.piece] === 'escort', '계정의 부대 방침'))!;
  const rule = saved.tactics?.find((r) => r.caster === third.officer && r.tactic === 'gong-po');
  if (rule?.minChance !== c1) fail(`책략 줄이 화면과 다르다 — ${JSON.stringify(rule)}`);
  if (skillOfficer && saved.skills?.find((r) => r.officer === skillOfficer)?.minSp !== minSp) fail(`고유기술 SP 하한이 안 남았다 — ${JSON.stringify(saved.skills)}`);
  const snap = await until(snapOf, (s) => s?.policy?.stances?.[second.piece] === 'escort', '수비군 스냅샷의 방침');
  // 판에 싣는 값은 `resolvePolicy()` 하나가 낸다(성립하지 않는 줄을 빼고 · 빈 칸은 기본)
  const nowD = (await getProfile(D.uid))!;
  if (canon(snap.policy) !== canon(resolvePolicy(nowD, garrisonOf(nowD)!))) {
    fail(`defenses 스냅샷의 방침이 계정에서 낸 방침과 다르다 — ${JSON.stringify(snap.policy).slice(0, 300)}`);
  }
  ok(`서버 — 부대 방침(호위 · 공포 ${c1}% · 본 책략 ${saved.seenTactics?.length ?? 0}개) · defenses 스냅샷 = 계정에서 낸 방침`);

  // ── 3. 나가기 확인 · 새 책략 알림 ──
  await page.click('[data-action="home"]');
  await page.waitForSelector('.scr-main', { timeout: 10_000 });
  await openPolicy(page);
  await page.click(`[data-action="policyWho"][data-officer="${second.officer}"]`);
  await page.click('.gpl-st[data-choice="advance"]');
  await page.click('[data-action="backBottom"]');
  await page.waitForSelector('[data-modal="leavePolicy"]', { timeout: 3_000 }).catch(() => fail('저장하지 않고 나가는데 묻지 않는다'));
  await shot(page, 'p6-leave');
  await page.click('[data-action="leaveConfirm"]');
  await page.waitForSelector('[data-screen="squadDeploy"]', { timeout: 5_000 }).catch(() => fail('[나가기]가 한 걸음 앞(배치 편집)으로 안 간다'));
  await page.waitForTimeout(800);
  if ((await policyOf())?.stances?.[second.piece] !== 'escort') fail('저장하지 않고 나갔는데 바뀐 것이 저장됐다');

  // D가 책략을 하나 더 배운다(셋째 장수 Lv3: 공포 → 반감) — 들어올 때 한 번 뜬다
  const cur = (await getProfile(D.uid))!;
  await saveProfileTrusted(D.uid, teach(cur, third.officer, ['gong-po' as TacticId, 'ban-gam' as TacticId]));
  await page.reload({ waitUntil: 'networkidle' });
  await reenter(page);
  await page.waitForSelector('[data-modal="policyNotice"]', { timeout: 10_000 }).catch(() => fail('새 책략을 배웠는데 알림이 안 뜬다'));
  const noticeText = await page.textContent('[data-modal="policyNotice"] [data-field="tactics"]');
  await shot(page, 'p7-notice');
  await page.click('[data-action="policyClose"]');
  await until(async () => (await policyOf())?.seenTactics ?? [], (seen) => seen.includes('ban-gam' as TacticId), '닫은 뒤 본 책략');
  await page.reload({ waitUntil: 'networkidle' });
  await reenter(page);
  await page.waitForTimeout(2_500);
  if (await page.$('[data-modal="policyNotice"]')) fail('닫았는데 다시 뜬다');
  ok(`나가기 확인 → 배치 편집으로 · 저장 안 됨 · 새 책략 알림(「${noticeText}」) → 닫으면 다시 안 뜬다`);
  await dCtx.close();

  // ── 4. 공성전 ──
  // D는 방금까지 접속해 있었다 — 마지막 핑을 3분 전으로(접속 중인 도시는 공성전 목록에 없다)
  await pool.query(`update presence set last_seen_at = now() - interval '3 minutes' where uid = $1`, [D.uid]);
  const aCtx = await browser.newContext({ viewport: MIN_SPEC_PORTRAIT });
  const ap = await login(aCtx, A, errors);
  await ap.click('.scr-main [data-place="barracks"]', { force: true });
  await ap.click('[data-action="prepare"]');
  await ap.click('[data-action="march"]');
  await ap.waitForSelector('[data-screen="sortie"][data-load="ok"]', { timeout: 20_000 }).catch(() => fail('출정 지도가 안 선다'));
  await ap.click('.mch-list [data-action="nextPage"]');
  await ap.waitForSelector('.mch-list[data-page="siege"]', { timeout: 3_000 }).catch(() => fail('[>]가 공성전 쪽으로 안 넘긴다'));
  await ap.waitForSelector(`.mch-pin[data-target="${D.uid}"]`, { timeout: 5_000 }).catch(() => fail('A의 공성전 지도에 D가 없다'));
  await ap.click(`.mch-pin[data-target="${D.uid}"]`);
  await ap.waitForSelector('[data-modal="foe"][data-kind="siege"][data-board="siege"]', { timeout: 5_000 }).catch(() => fail('상대 상세가 공성전 판으로 안 뜬다'));
  if (await ap.$('[data-modal="foe"] [data-stance], [data-modal="foe"] .gpl-one')) fail('공격자 화면에 수비군 방침이 보인다');
  await shot(ap, 'p8-target');
  await ap.click('[data-modal="foe"] [data-action="foeReady"]');
  await ap.waitForFunction(() => (window as any).__battle?.scene?.debugPlayback?.state, undefined, { timeout: 20_000 })
    .catch(() => fail('[출전]을 눌렀는데 판이 안 선다'));
  const board = await ap.evaluate(() => {
    const s = (window as any).__battle.scene.debugPlayback.state;
    const depots = [...((window as any).__battle.scene.depotViews as Map<string, unknown>).keys()];
    return { scenario: s.scenario, forts: s.terrain.filter((t: any) => t.fort?.side === 'P2').length, policy: s.policy?.P2, depots };
  });
  if (JSON.stringify(board.depots) !== '["P1"]') fail(`군량고 그림이 남군 것 하나가 아니다 — ${JSON.stringify(board.depots)}`);
  if (board.scenario !== 'siege' || board.forts !== 9) fail(`판이 수성전이 아니다 — ${JSON.stringify({ ...board, policy: undefined })}`);
  const snapNow = await snapOf();
  if (canon(board.policy) !== canon(snapNow.policy)) fail('판에 실린 방침이 스냅샷과 다르다');
  const fighting = (await getProfile(A.uid))!.aiBattle;
  if (canon(fighting?.defender?.policy) !== canon(snapNow.policy)) fail('서버에 굳힌 판의 방침이 스냅샷과 다르다');
  await ap.waitForTimeout(1_500);
  await shot(ap, 'p9-battle');
  ok('공성전 — 지도의 D → 상세는 공성전 판(방침은 안 보인다) · 판은 수성전(성채 9칸 · 북군 군량고 없음) · 판 · 서버에 굳힌 방침 = 스냅샷');

  await ap.click('#ctx-prep button.go');
  await ap.waitForFunction(() => (window as any).__battle?.scene?.debugPlayback?.phase === 'awaitingInput'
    && (window as any).__battle.scene.debugPlayback.state.phase === 'control', undefined, { timeout: 90_000 })
    .catch(() => fail('준비를 마쳤는데 내 차례가 안 온다'));
  // [항복]은 위 머리 막대의 나가기 문(`#bexit`)이다 — 게임 정보 칸에서 옮겨 왔다
  await ap.click('#bexit:not([disabled])');
  await ap.click('[data-modal="surrender"] button[data-action="surrender"]', { timeout: 5_000 }).catch(() => fail('[항복] 물음 팝업이 안 뜬다'));
  await ap.waitForSelector('[data-screen="result"]', { timeout: 30_000 }).catch(() => fail('항복했는데 결과 화면이 안 뜬다'));
  const after = await until(async () => (await getProfile(A.uid))!, (p) => !p.aiBattle, '정산 뒤 판 지우기');
  if (after.matches.at(-1)?.opponent !== 'siege') fail(`이력이 공성전이 아니다 — ${after.matches.at(-1)?.opponent}`);
  const log = (await pool.query<{ replay: any; winner: string }>('select replay, winner from defense_log where defender_id = $1', [D.uid])).rows;
  if (log.length !== 1 || log[0]!.replay?.scenario !== 'siege' || canon(log[0]!.replay.policy) !== canon(snapNow.policy)) {
    fail(`방어 기록에 판 종류 · 방침이 안 실렸다 — ${JSON.stringify(log.map((l) => ({ scenario: l.replay?.scenario, hasPolicy: !!l.replay?.policy })))}`);
  }
  ok(`항복 → 서버 재생 정산(이력 공성전) · 방어 기록에 판 종류 siege · 방침 · 수비 승 ${log[0]!.winner}`);
  if (errors.length) fail(`페이지 오류 — ${errors.join(' | ')}`);
  console.log(`\n사진: ${OUT}`);
} catch (e) {
  if (!(e instanceof Stop)) { failed = true; console.error(e); }
  for (const ctx of browser?.contexts() ?? []) {
    const p = ctx.pages()[0];
    if (p) await shot(p, `zz-failed-${browser!.contexts().indexOf(ctx)}`).catch(() => {});
  }
} finally {
  await cleanup();
  process.exit(failed ? 1 : 0);
}
