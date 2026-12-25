/**
 * 공성전 눈 확인 · 흐름 검사 (2026-10-27, GDD §8.8 단계 2 · 2026-12-11 출정 지도에 맞춤) — **시험 계정 넷 · 진짜 DB**로 한 판을 끝까지 민다.
 *
 *   npm run smoke:siege-ux -- [--url http://localhost:5173] [--out 폴더]
 *
 * dev 화면과 그 화면이 부르는 server-api가 **새 코드로** 떠 있어야 한다(스모크처럼 제 안에서 띄우지 않는다).
 *
 * 계정 — 공격(A, 도시 Lv2) · 같은 레벨 수비(D, Lv2, 수비대의 북군 배치를 **기본과 다르게**) · 낮은 도시(L, Lv1) · 높은 도시(U, Lv3)
 *        · 접속 중인 같은 레벨(O, Lv2, 수비대 전투력이 **D보다 낮은** 시드 — 위에 서는 까닭이 정렬이어야 한다). 모두 오늘 도적떼는 막은 것으로
 *  1. 서버 목록 — 추천에 D만, 상위 도전에 U만, L은 어디에도 없다(`listSiegeTargets` — SQL + `pickSiegeRows`)
 *  1-1. 접속 표시(단계 3) — O가 `online`이고 추천의 접속 중 도시 묶음(맨 위)에 선다 · `/siege/match`가 O를 `siege.online`으로 거절한다
 *  2. 화면 — 병영 → [부대 관리] → [출정하기] → 출정 지도. A의 핑이 `presence`에 닿았다 · 접속 중 O는 1쪽 야전에만([선전포고]) ·
 *     2쪽 공성전에 D · U(두 레벨을 함께), L · O · 나는 없다 · D의 자리 = 서버 값(전투력 · 인원 · 센가 약한가)
 *  2-1. O의 마지막 핑을 2분 전으로 → [다시 찾기]하면 공성전 쪽에 [출전]으로 · 그 상세를 든 채 O가 다시 접속하면 [출전]이
 *       서버에서 거절되고 상세가 닫히며 지도를 다시 받아 O가 빠진다(판도 군량도 그대로)
 *  3. D의 상세(공성전 판 · 전투력 · 보상 갈래) → [출전] → 판 — 북군 장수가 **D가 저장한 배치**에 섰다 · 서버에 굳힌 판에 방어자 · 참가비 = 부대 인원 몫
 *  4. 항복 → 결과 · 이력은 공성전(상대 = D) · `defense_log`에 D의 승리(P2) 한 줄 · 그 판의 수와 배치가 실렸다
 *  5. 같은 도시는 하루(UTC) 한 번 — 바로 다시 치면 `/siege/match`가 `siege.againToday`(판 · 군량 그대로) · 목록의 `foughtToday` · 지도에 흐리게 남고
 *     상세는 보이되 [전투]가 꺼진다 · 버려 둔 판도 한 번 · 기록이 어제 것이면 다시 칠 수 있다
 *  6. 막아 낸 상 — 날이 바뀌기 전엔 없고, 바뀐 뒤 겹쳐 두 번 불러도 우편 한 통(군량 = 막은 판 수 · 7일) · 뚫린 판 · 도입 전 판은 안 센다
 * 끝나면(실패해도) 계정을 지운다 — 방어 기록은 `on delete cascade`로 함께 사라진다.
 */

import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import type { Browser, Page } from 'playwright';
import { SIEGE_HELD_FROM_MS, SIEGE_HELD_MAIL_TTL_MS, SORTIE_TUTORIALS, PRESENCE_ONLINE_MS, createProfile, gameDayStartMs, nextGameDayMs, rosterPower, toRosterEntries, defaultSquadCells, garrisonOf, garrisonSnapshot, squadAt, squadGrainCost, withDeployment } from '@samchess/meta';
import type { PlayerProfile } from '@samchess/meta';
import { pool } from '../packages/server-api/src/db.ts';
import { getProfile, saveProfileTrusted } from '../packages/server-api/src/profileStore.ts';
import { listSiegeTargets, matchSiegeAction } from '../packages/server-api/src/siege.ts';
import { deliverSiegeHeld, sendSiegeHeld } from '../packages/server-api/src/siegeHeldMail.ts';
import { defenseSummary } from '../packages/server-api/src/defense.ts';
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
const OUT = flag('out', join(tmpdir(), 'samchess-siege-ux'));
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

/** 계정 하나 — 기본 튜토리얼을 끝냈고 공격대 · 수비대(각 3명)가 선 도시, 오늘 도적떼는 막은 것으로 */
async function account(tag: string, level: number, shape: (p: PlayerProfile) => PlayerProfile = (p) => p, seed = 7 + level):
  Promise<{ uid: string; email: string; password: string; profile: PlayerProfile }> {
  const email = `siege-${tag}-${randomUUID()}@samchess.test`;
  const password = randomUUID();
  const res = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
    method: 'POST',
    headers: { apikey: SUPABASE_SECRET_KEY!, Authorization: `Bearer ${SUPABASE_SECRET_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, email_confirm: true }),
  });
  if (!res.ok) fail(`「${tag}」 계정 생성 실패 — ${res.status} ${await res.text()}`);
  const { id } = await res.json() as { id: string };
  uids.push(id);
  const base = createProfile(`공성-${tag}-${randomUUID().slice(0, 4)}`, seed);
  const profile = shape(quietRaid(withGarrisons({
    ...base, cityLevel: level, grain: 20, grainAt: Date.now(), tutorial: { done: [...SORTIE_TUTORIALS] },
  })));
  await saveProfileTrusted(id, profile);
  return { uid: id, email, password, profile };
}

/** 수비대의 북군 배치 — 첫 두 장수의 자리를 맞바꾼다(기본 배치와 다르게) */
function swapNorth(p: PlayerProfile): PlayerProfile {
  const squad = garrisonOf(p)!;
  const cells = defaultSquadCells('P2', squad.picks);
  const swapped = cells.map((c, i) => (i === 0 ? { ...c, x: cells[1]!.x, y: cells[1]!.y } : i === 1 ? { ...c, x: cells[0]!.x, y: cells[0]!.y } : c));
  return { ...p, squads: p.squads.map((s) => (s.id === squad.id ? withDeployment(s, 'P2', swapped) : s)) };
}

/** 수비대 전투력 — 계정을 만들기 전에 시드를 고르려고(서버가 표에 쓰는 것과 같은 `garrisonSnapshot`) */
const power3 = (seed: number): number => garrisonSnapshot(withGarrisons(createProfile('x', seed)))!.power;

/** 마지막 핑을 적는다 — `agoMs`만큼 지난 시각으로(0이면 지금). 시각은 DB 시계다(서버가 핑을 찍는 것과 같다) */
async function seen(uid: string, agoMs: number): Promise<void> {
  await pool.query(
    `insert into presence (uid, last_seen_at) values ($1, now() - make_interval(secs => $2))
       on conflict (uid) do update set last_seen_at = excluded.last_seen_at`,
    [uid, agoMs / 1000],
  );
}

/** 저장이 서버에 닿을 때까지 */
async function until<T>(read: () => Promise<T>, good: (v: T) => boolean, what: string, ms = 15_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await read();
    if (good(v)) return v;
    if (Date.now() > end) return fail(`${what} — 기다려도 안 바뀐다`);
    await new Promise((r) => setTimeout(r, 400));
  }
}

async function shot(page: Page, name: string): Promise<void> {
  const frame = await page.$('#frame');
  await (frame ?? page).screenshot({ path: join(OUT, `${name}.png`) });
}

try {
  const A = await account('A', 2);
  const D = await account('D', 2, swapNorth);
  const L = await account('L', 1);
  const U = await account('U', 3);
  // O — D보다 전투력이 낮은 시드. 높으면 「맨 위」가 정렬 없이도 참이 되어 검사가 아무것도 안 본다
  const oSeed = Array.from({ length: 60 }, (_, i) => i + 1).find((sd) => power3(sd) < power3(7 + 2));
  if (oSeed === undefined) fail('D보다 약한 수비군 시드를 못 찾았다');
  const O = await account('O', 2, (p) => p, oSeed);
  await seen(O.uid, 0);
  const aPicks = squadAt(A.profile, 'attack')!.picks;

  // ── 1. 서버 목록 ──
  const rec = (await listSiegeTargets(A.uid, 'recommended'))!;
  const upp = (await listSiegeTargets(A.uid, 'upper'))!;
  const ids = (rows: { defenderId: string }[]) => new Set(rows.map((r) => r.defenderId));
  if (!ids(rec).has(D.uid)) fail('같은 레벨 도시(D)가 추천에 없다');
  if (ids(rec).has(U.uid) || ids(rec).has(L.uid)) fail('추천에 다른 레벨 도시가 섞였다');
  if (!ids(upp).has(U.uid)) fail('높은 도시(U)가 상위 도전에 없다');
  if (ids(upp).has(D.uid) || ids(upp).has(L.uid)) fail('상위 도전에 같거나 낮은 도시가 섞였다');
  if (ids(rec).has(A.uid) || ids(upp).has(A.uid)) fail('내 도시가 목록에 있다');
  if (rec.some((r) => r.cityLevel !== 2) || upp.some((r) => r.cityLevel <= 2)) fail('갈래의 도시 레벨이 규칙과 다르다');
  const dRow = rec.find((r) => r.defenderId === D.uid)!;
  ok(`서버 목록 — 추천 ${rec.length}곳(D 포함 · 전투력 ${dRow.power}) · 상위 도전 ${upp.length}곳(U 포함) · 낮은 도시 L은 어디에도 없다`);

  // ── 1-1. 접속 표시 ──
  const oRow = rec.find((r) => r.defenderId === O.uid);
  if (!oRow?.online) fail(`접속 중인 O가 online이 아니다 — ${JSON.stringify(oRow && { online: oRow.online })}`);
  if (dRow.online) fail('핑이 없는 D가 online이다');
  if (oRow!.power >= dRow.power) fail(`O(${oRow!.power})가 D(${dRow.power})보다 약하지 않다 — 정렬을 못 본다`);
  const oAt = rec.indexOf(oRow!);
  if (rec.slice(0, oAt).some((r) => !r.online)) fail(`O 앞에 미접속 도시가 있다 — 접속 중인 도시가 위가 아니다 (O는 ${oAt + 1}번째)`);
  if (rec.indexOf(dRow) < oAt) fail('전투력이 높은 미접속 D가 접속 중인 O보다 위다');
  const myPower = rosterPower(toRosterEntries(A.profile, aPicks));
  for (const [tab, rows] of [['추천', rec], ['상위 도전', upp]] as const) {
    const key = (r: typeof rows[number]): number => (r.cityLevel * 2 + (r.online ? 0 : 1)) * 1e6 + Math.abs(r.power - myPower);
    if (rows.some((r, i) => i > 0 && key(rows[i - 1]!) > key(r))) fail(`${tab}이 레벨 → 접속 중 → 내 공격대(${myPower})와 가까운 순이 아니다`);
  }
  const refused = await matchSiegeAction(A.uid, O.uid, aPicks, null);
  if (refused.ok || refused.code !== 'siege.online') fail(`접속 중인 O를 공성전으로 칠 수 있다 — ${JSON.stringify(refused)}`);
  ok(`접속 표시 — O(전투력 ${oRow!.power} < D ${dRow.power})가 online으로 ${oAt + 1}번째(앞은 전부 접속 중) · /siege/match가 siege.online으로 거절`);

  // ── 2. 화면 — 병영 → [부대 관리] → [출정하기] → 출정 지도(1쪽 야전 · 2쪽 공성전) ──
  browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: MIN_SPEC_PORTRAIT })).newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.click('.scr-title [data-action="loginOpen"]');
  await page.fill('[data-modal="login"] [data-field="email"]', A.email);
  await page.fill('[data-modal="login"] [data-field="password"]', A.password);
  await page.click('[data-modal="login"] [data-action="enter"]');
  await page.waitForSelector('#frame:not([data-sky]):not([data-arrive]) .scr-main', { timeout: 30_000 }).catch(() => fail('로그인했는데 메인이 안 뜬다'));
  await page.waitForTimeout(600);
  await page.click('.scr-main [data-place="barracks"]', { force: true });
  await page.click('[data-action="prepare"]');
  await page.click('[data-action="march"]');
  await page.waitForSelector('[data-screen="sortie"][data-page="field"][data-load="ok"]', { timeout: 20_000 }).catch(() => fail('출정 지도가 안 선다'));
  const pinged = await pool.query(`select 1 from presence where uid = $1 and last_seen_at > now() - interval '2 minutes'`, [A.uid]);
  if (!pinged.rowCount) fail('로그인한 A의 핑이 presence에 없다');
  const pin = (uid: string): string => `.mch-pin[data-target="${uid}"]`;
  /** 다시 찾는다 — 두 목록을 새로 받고 로딩이 끝날 때까지 */
  const reseek = async (): Promise<void> => {
    await page.click('[data-action="reseek"]');
    await page.waitForSelector('[data-screen="sortie"][data-load="loading"]', { timeout: 3_000 }).catch(() => {});
    await page.waitForSelector('[data-screen="sortie"][data-load="ok"]', { timeout: 15_000 }).catch(() => fail('[다시 찾기] 뒤 지도가 안 선다'));
  };
  const toPage = async (to: 'field' | 'siege'): Promise<void> => {
    if (await page.$(`.mch-list[data-page="${to}"]`)) return;
    await page.click(`.mch-list [data-action="${to === 'siege' ? 'nextPage' : 'prevPage'}"]`);
    await page.waitForSelector(`.mch-list[data-page="${to}"]`, { timeout: 3_000 }).catch(() => fail(`꺾쇠가 ${to} 쪽으로 안 넘긴다`));
  };

  // 접속 중인 O는 야전 쪽(선전포고)에만 선다 — 공성전 쪽에는 없다
  if (!await page.$(pin(O.uid))) fail('접속 중인 O가 야전 지도에 없다');
  await page.click(pin(O.uid));
  await page.waitForSelector('[data-modal="foe"][data-kind="field"] [data-action="declare"]:not([disabled])', { timeout: 5_000 })
    .catch(() => fail('O의 상세가 야전(선전포고) 모양이 아니다'));
  if (await page.$('[data-modal="foe"] [data-action="foeReady"]')) fail('접속 중인 O의 상세에 [출전]이 있다');
  await shot(page, 's1-field-online');
  await page.click('[data-action="foeClose"]');
  await toPage('siege');
  const onSiege = async (): Promise<Record<string, boolean>> => ({
    D: !!await page.$(pin(D.uid)), U: !!await page.$(pin(U.uid)), L: !!await page.$(pin(L.uid)), O: !!await page.$(pin(O.uid)), A: !!await page.$(pin(A.uid)),
  });
  const s0 = await onSiege();
  if (!s0.D || !s0.U || s0.L || s0.O || s0.A) fail(`공성전 지도 — 같은 레벨 D · 높은 U만 있어야 한다(낮은 L · 접속 중 O · 나는 없다) — ${JSON.stringify(s0)}`);
  const shown = await page.evaluate((sel) => {
    const b = document.querySelector(sel)!;
    return { power: Number(b.getAttribute('data-power')), tier: b.getAttribute('data-tier'), size: Number(b.querySelector('[data-field="size"]')!.textContent) };
  }, pin(D.uid));
  if (shown.power !== dRow.power || shown.size !== 3 || !shown.tier) fail(`D의 자리가 서버 값과 다르다 — ${JSON.stringify(shown)}`);
  await shot(page, 's2-siege-map');
  ok(`출정 지도 — A의 핑이 닿았다 · 접속 중 O는 야전 쪽에 [선전포고] · 공성전 쪽에 D(${shown.power} · ${shown.size}명 · ${shown.tier}) · U, L · O는 없다`);

  // ── 2-1. 접속이 끊기면 공성전 쪽으로 · 그 상세를 든 채 다시 접속하면 서버가 「방금 접속」으로 거절 ──
  await seen(O.uid, PRESENCE_ONLINE_MS + 5_000);
  const recOff = (await listSiegeTargets(A.uid, 'recommended'))!;
  if (recOff.find((r) => r.defenderId === O.uid)?.online !== false) fail('마지막 핑이 2분 전인데 O가 아직 online이다');
  await reseek();
  await toPage('siege');
  if (!await page.$(pin(O.uid))) fail('미접속이 된 O가 공성전 지도에 안 선다');
  await page.click(pin(O.uid));
  await page.waitForSelector('[data-modal="foe"][data-kind="siege"] [data-action="foeReady"]:not([disabled])', { timeout: 5_000 })
    .catch(() => fail('미접속이 된 O의 상세에 [출전]이 없다'));
  const grainStale = (await getProfile(A.uid))!.grain;
  await seen(O.uid, 0);
  await page.click('[data-modal="foe"] [data-action="foeReady"]');
  // 서버가 `siege.online`으로 거절하면 상세를 닫고 지도를 다시 받는다(`onGone`) — O는 야전 쪽으로 옮겨 가 공성전 쪽에서 사라진다
  await page.waitForSelector('[data-modal="foe"]', { state: 'detached', timeout: 10_000 })
    .catch(() => fail('낡은 지도로 접속 중인 O를 눌렀는데 상세가 안 닫힌다'));
  await page.waitForSelector('[data-screen="sortie"][data-load="ok"]', { timeout: 15_000 });
  await page.waitForSelector(pin(O.uid), { state: 'detached', timeout: 5_000 }).catch(() => fail('거절 뒤 다시 받은 공성전 지도에 O가 남았다'));
  const afterStale = (await getProfile(A.uid))!;
  if (afterStale.aiBattle || afterStale.grain !== grainStale) fail('거절됐는데 판이 서거나 군량이 나갔다');
  await shot(page, 's3-stale');
  ok('접속이 끊긴 O는 공성전 쪽에 [출전] · 상세를 든 채 다시 접속하면 서버가 거절 → 상세가 닫히고 지도를 다시 받아 O가 빠진다(판 · 군량 그대로)');

  // ── 3. D를 친다 ──
  await page.click(pin(D.uid));
  await page.waitForSelector('[data-modal="foe"][data-kind="siege"][data-board="siege"]', { timeout: 5_000 }).catch(() => fail('D의 상세가 공성전 판이 아니다'));
  const card = await page.evaluate(() => ({
    power: Number(document.querySelector('[data-modal="foe"] .mch-foe')?.getAttribute('data-power')),
    tier: document.querySelector('[data-modal="foe"] [data-field="reward"]')?.getAttribute('data-tier'),
    rows: document.querySelectorAll('[data-modal="foe"] [data-field="conditions"] li').length,
  }));
  if (card.power !== dRow.power || card.tier !== shown.tier || card.rows === 0) fail(`D의 상세가 지도와 다르다 — ${JSON.stringify(card)}`);
  await shot(page, 's4-target');
  const grainBefore = (await getProfile(A.uid))!.grain;
  const fee = squadGrainCost(A.profile, aPicks.map((x) => x.officer));
  await page.click('[data-modal="foe"] [data-action="foeReady"]');
  await page.waitForFunction(() => (window as any).__battle?.scene?.debugPlayback?.state, undefined, { timeout: 20_000 })
    .catch(() => fail('[출전]을 눌렀는데 판이 안 선다'));
  ok(`상세(전투력 ${card.power} · 보상 ${card.tier} · 조건 ${card.rows}줄) → [출전] → 판`);

  // ── 3-1. 판 ──
  const fighting = (await getProfile(A.uid))!.aiBattle;
  if (fighting?.status !== 'fighting' || fighting.defender?.uid !== D.uid) fail(`서버에 굳힌 판에 방어자가 없다 — ${JSON.stringify(fighting?.defender)}`);
  if ((await getProfile(A.uid))!.grain !== grainBefore - fee) fail(`참가비(${fee})가 안 나갔다`);
  const deploy = fighting!.defender!.deploy;
  if (!deploy) fail('D의 북군 배치가 판에 안 실렸다');
  const placed = await page.evaluate(() => {
    const s = (window as any).__battle.scene.debugPlayback.state;
    return Object.fromEntries(Object.values(s.units as Record<string, any>).filter((u: any) => u.side === 'P2').map((u: any) => [u.id, u.pos]));
  });
  for (const d of deploy!) {
    if (JSON.stringify(placed[d.unit]) !== JSON.stringify(d.pos)) fail(`${d.unit}이 D의 배치에 안 섰다 — ${JSON.stringify(placed[d.unit])} ≠ ${JSON.stringify(d.pos)}`);
  }
  await page.waitForTimeout(1_500);
  await shot(page, 's5-battle');
  ok(`판 — 참가비 −${fee} · 방어자 D · 북군 ${deploy!.length}명이 D가 저장한 자리에 섰다`);

  // ── 4. 항복 → 정산 · 방어 기록 ──
  await page.click('#ctx-prep button.go');
  await page.waitForFunction(() => (window as any).__battle?.scene?.debugPlayback?.phase === 'awaitingInput'
    && (window as any).__battle.scene.debugPlayback.state.phase === 'control', undefined, { timeout: 60_000 })
    .catch(() => fail('준비를 마쳤는데 내 차례가 안 온다'));
  // [항복]은 위 머리 막대의 나가기 문(`#bexit`)이다 — 게임 정보 칸에서 옮겨 왔다
  await page.click('#bexit:not([disabled])');
  await page.click('[data-modal="surrender"] button[data-action="surrender"]', { timeout: 5_000 }).catch(() => fail('[항복] 물음 팝업이 안 뜬다'));
  await page.waitForSelector('[data-screen="result"]', { timeout: 30_000 }).catch(() => fail('항복했는데 결과 화면이 안 뜬다'));
  await page.waitForTimeout(800);
  await shot(page, 's6-result');
  const after = await until(async () => (await getProfile(A.uid))!, (p) => !p.aiBattle, '정산 뒤 판 지우기');
  const row = after.matches.at(-1)!;
  if (row.opponent !== 'siege' || row.opponentId !== D.uid || row.result !== 'lose') fail(`이력이 공성전 · 상대 D · 패배가 아니다 — ${JSON.stringify(row)}`);
  const log = (await pool.query<{ attacker_id: string; winner: string | null; reason: string; replay: any; attacker_city: string }>(
    'select attacker_id, winner, reason, replay, attacker_city from defense_log where defender_id = $1', [D.uid])).rows;
  if (log.length !== 1) fail(`방어 기록이 한 줄이 아니다 — ${log.length}줄`);
  const l = log[0]!;
  if (l.attacker_id !== A.uid || l.winner !== 'P2' || l.reason !== 'settled' || l.attacker_city !== A.profile.cityName) {
    fail(`방어 기록이 이상하다 — ${JSON.stringify({ ...l, replay: undefined })}`);
  }
  if (!l.replay?.deploy?.P2 || !Array.isArray(l.replay?.intents) || l.replay.intents.at(-1)?.t !== 'surrender') fail('방어 기록에 그 판의 배치 · 수가 안 실렸다');
  ok(`항복 → 결과 · 이력(공성전 · 상대 D · 패배) · 방어 기록 한 줄(수비 승 P2 · 수 ${l.replay.intents.length}개 · 배치 실림)`);

  // ── 5. 같은 도시는 하루 한 번 ──
  const grainAfter = (await getProfile(A.uid))!.grain;
  const again = await matchSiegeAction(A.uid, D.uid, aPicks, null);
  if (again.ok || again.code !== 'siege.againToday' || again.status !== 409) fail(`오늘 친 D를 또 칠 수 있다 — ${JSON.stringify(again)}`);
  const same = (await getProfile(A.uid))!;
  if (same.aiBattle || same.grain !== grainAfter) fail('거절됐는데 판이 서거나 군량이 나갔다');
  const recNow = (await listSiegeTargets(A.uid, 'recommended'))!;
  if (!recNow.find((r) => r.defenderId === D.uid)?.foughtToday) fail('목록의 D에 foughtToday가 없다');
  if (recNow.some((r) => r.foughtToday && r.defenderId !== D.uid)) fail('안 친 도시에 foughtToday가 섰다');
  await page.reload({ waitUntil: 'networkidle' });
  await reenter(page);
  await page.waitForSelector('#frame:not([data-sky]):not([data-arrive]) .scr-main', { timeout: 30_000 });
  await page.waitForTimeout(600);
  await page.evaluate(() => (window as any).__screen.go({ name: 'sortie' }));
  await page.waitForSelector('[data-screen="sortie"][data-load="ok"]', { timeout: 20_000 }).catch(() => fail('다시 연 출정 지도가 안 선다'));
  await toPage('siege');
  await page.click(`${pin(D.uid)}[data-fought="1"]`, { timeout: 5_000 }).catch(() => fail('오늘 친 D가 지도에 흐리게 안 남았다'));
  await page.waitForSelector('[data-modal="foe"] [data-action="foeReady"][disabled]', { timeout: 5_000 }).catch(() => fail('오늘 친 D의 상세에 [전투]가 켜져 있다'));
  await page.waitForSelector('.stw[data-say="foeError"][data-phase="in"]', { timeout: 5_000 }).catch(() => fail('무관이 까닭을 안 말한다'));
  await page.waitForTimeout(900);
  await shot(page, 's7-again-today');
  // 버려 둔 판도 한 번 · 어제 것은 안 센다 — 그 한 줄을 고쳐 가며 본다
  await pool.query(`update defense_log set reason = 'abandoned' where defender_id = $1`, [D.uid]);
  const left = await matchSiegeAction(A.uid, D.uid, aPicks, null);
  if (left.ok || left.code !== 'siege.againToday') fail('버려 둔 판을 한 번으로 안 센다');
  await pool.query('update defense_log set at = $2 where defender_id = $1', [D.uid, new Date(gameDayStartMs(Date.now()) - 1)]);
  const nextDay = await matchSiegeAction(A.uid, D.uid, aPicks, null);
  if (!nextDay.ok) fail(`어제 친 D를 오늘 못 친다 — ${JSON.stringify(nextDay)}`);
  ok('같은 도시 하루 한 번 — 다시 치면 409(판 · 군량 그대로) · 지도에 흐리게 · 상세의 [전투] 꺼짐 · 버려 둔 판도 한 번 · 어제 것은 안 센다');

  // ── 6. 막아 낸 상 — 시각을 넣어 부른다(내일). 줄 여섯: 4 · 5명 공격대의 막음 · 버려 둠은 세고, 뚫림 · 도입 전 · 3명 공격대(막음 · 버려 둠)는 안 센다(결정 33)
  await pool.query('delete from defense_log where defender_id = $1', [U.uid]);
  const now = Date.now(), today = Math.max(gameDayStartMs(now), SIEGE_HELD_FROM_MS), tomorrow = nextGameDayMs(now);
  for (const [winner, reason, at, size] of [['P2', 'settled', today, 4], ['P2', 'abandoned', today + 1000, 5], ['P1', 'settled', today, 5], ['P2', 'settled', SIEGE_HELD_FROM_MS - 1, 5],
    ['P2', 'settled', today + 2000, 3], ['P2', 'abandoned', today + 3000, 3]] as const) {
    await pool.query(
      `insert into defense_log (defender_id, attacker_city, seed, winner, reason, attacker_power, defender_power, defender_squad, replay, at, attacker_size)
       values ($1, '시험', 1, $2, $3, 900, 900, '수비', '{}', $4, $5)`, [U.uid, winner, reason, new Date(at), size]);
  }
  // 3명 판의 막음도 수성 성공 셈에는 든다 — 바뀌는 것은 상뿐이다
  const sum = await defenseSummary(U.uid);
  if (sum.held !== 5) fail(`수성 성공 셈 — ${sum.held} (막음 · 버려 둠 다섯이어야 한다)`);
  const mails = async () => (await pool.query<{ rewards: unknown; ttl: number }>(
    `select rewards, extract(epoch from (expires_at - sent_at))::float8 * 1000 as ttl from mail where target_uid = $1 and sent_by = 'siege:held'`, [U.uid])).rows;
  if (await sendSiegeHeld(U.uid, tomorrow - 1) !== 0 || (await mails()).length) fail('날이 안 바뀌었는데 상이 나갔다');
  const sent = await Promise.all([sendSiegeHeld(U.uid, tomorrow), sendSiegeHeld(U.uid, tomorrow), deliverSiegeHeld(U.uid, tomorrow)]);
  const got = await mails();
  if (got.length !== 1 || sent.reduce((a, b) => a + b, 0) !== 2) fail(`겹쳐 불렀더니 우편 ${got.length}통 · 센 판 ${sent.join('+')}`);
  if (JSON.stringify(got[0]!.rewards) !== '[{"kind":"grain","delta":2}]' || got[0]!.ttl !== SIEGE_HELD_MAIL_TTL_MS) fail(`우편이 다르다 — ${JSON.stringify(got[0])}`);
  await pool.query('delete from mail where target_uid = any($1::uuid[])', [uids]);
  const left3 = (await pool.query<{ n: string }>(
    `select count(*) as n from defense_log where defender_id = $1 and attacker_size < 4 and rewarded_at is null`, [U.uid])).rows[0]!.n;
  if (left3 !== '2') fail(`3명 판의 줄은 상을 안 받은 채로 남는다 — ${left3}`);
  ok('막아 낸 상 — 그날은 없고, 날이 바뀐 뒤 셋이 겹쳐도 한 통(4명 막음 + 5명 버려 둠 = 군량 2 · 7일) · 뚫린 판 · 도입 전 · 3명 공격대 판은 안 센다(수성 성공 셈에는 든다)');
  if (errors.length) fail(`페이지 오류 — ${errors.join(' | ')}`);
  console.log(`\n사진: ${OUT}`);
} catch (e) {
  if (!(e instanceof Stop)) { failed = true; console.error(e); }
  const page = browser?.contexts()[0]?.pages()[0];
  if (page) await shot(page, 'zz-failed').catch(() => {});
} finally {
  await cleanup();
  process.exit(failed ? 1 : 0);
}
