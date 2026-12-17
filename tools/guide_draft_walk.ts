/**
 * 안내 총점검 2 — 놓친 여섯 상황의 **초안**을 실제 화면에 얹어 찍는다 (2026-12-17). 게임 코드는 안 건드린다.
 * 결과는 `OUT`의 `walk.json` + 그림. 점검판은 `tools/build_guide_board2.py`가 굽는다.
 *
 *   BASE=http://localhost:5173 node --experimental-strip-types --env-file=.env tools/guide_draft_walk.ts <OUT 폴더>
 *
 * 시험 계정은 끝나면 지운다. 방어 기록 · 선전포고는 서버 답을 흉내 낸다(상대가 있어야 생기는 일이라서).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { OFFICERS } from '@samchess/data';
import { BASICS_TAB, GRAIN_PACK, GUIDE_IDS, completeTutorial, createProfile, grainPackCost, markGuideSeen, poolCap, warAttackView } from '@samchess/meta';
import type { PlayerProfile, WarView } from '@samchess/meta';
import { withGarrisons } from '../packages/meta/test/fixtures.ts';
import { pool } from '../packages/server-api/src/db.ts';
import { saveProfileTrusted } from '../packages/server-api/src/profileStore.ts';
import { cleanupUsers, makeUser } from './adminLook.ts';
import { reenter } from './reenter.ts';

const OUT = process.argv[2] ?? '.';
mkdirSync(OUT, { recursive: true });
const BASE = process.env['BASE'] ?? 'http://localhost:5173';
interface Pg { text: string; spot?: string; only?: string; img?: string }
interface Stop { id: string; scene: string; screen: string; title: string; who: 'steward' | 'army'; when: string; pages: Pg[]; next: string; note?: string }
const stops: Stop[] = [];
const problems: string[] = [];

const u = await makeUser('guidedraft', 'u');
const clean: PlayerProfile = (() => {
  let p = createProfile(`낙안성${Math.floor(Math.random() * 90_000 + 10_000)}`, 7);
  for (const id of GUIDE_IDS) p = markGuideSeen(p, id);
  BASICS_TAB.forEach((id, i) => { p = completeTutorial(p, id, 11 + i).profile; });
  return { ...withGarrisons(p), gold: 50, grain: 14 };
})();

let code = 0;
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 1.5 });
  page.setDefaultTimeout(20_000);
  page.on('pageerror', (e) => problems.push(`화면 오류: ${e.message}`));

  /** 제안 말풍선 한 장 — 자리 · 비켜 서기는 `Steward.tsx`의 `dodge`와 같은 셈(`guide_walk.ts`에서 옮김) */
  const bubble = (who: string, p: Pg) => page.evaluate(({ who, text, spot, only }) => {
    const frame = document.getElementById('frame')!;
    if (!document.getElementById('gw-css')) {
      const s = document.createElement('style');
      s.id = 'gw-css';
      s.textContent = '.stw:not(.gw){display:none!important}.gw *{animation:none!important;transition:none!important}[data-guide-glow]{animation-play-state:paused!important;animation-delay:-.55s!important}';
      document.head.append(s);
    }
    document.querySelectorAll('.gw').forEach((e) => e.remove());
    document.querySelectorAll('[data-guide-glow]').forEach((e) => e.removeAttribute('data-guide-glow'));
    if (only) {
      const svg = frame.querySelector('svg.city-hots')!;
      const hot = svg.querySelector(`.city-hot[data-place="${only}"]`)!;
      const a = (k: string): string => hot.getAttribute(k)!;
      const box = `x="${a('x')}" y="${a('y')}" width="${a('width')}" height="${a('height')}" rx="18"`;
      const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      g.setAttribute('class', 'gw');
      g.innerHTML = `<rect ${box} fill="none" stroke="#3ddc6a" stroke-width="7" style="filter:drop-shadow(0 0 14px #3ddc6a) drop-shadow(0 0 5px #d9ffe2)"/>`;
      svg.append(g);
    }
    const w = document.createElement('div');
    w.className = 'stw gw';
    w.dataset['phase'] = 'in';
    w.dataset['above'] = '';
    w.innerHTML = `<div class="stw-drag"><div class="stw-bubble"><p class="stw-text"></p><button class="stw-next"><img src="icons/confirm.png"></button></div><img class="stw-man" src="${who === 'army' ? 'ui/guide-army-1.png' : 'ui/steward-1.png'}"></div>`;
    const tx = w.querySelector<HTMLElement>('.stw-text')!;
    tx.textContent = text;
    frame.append(w);
    const b = w.querySelector<HTMLElement>('.stw-bubble')!;
    const el = spot ? frame.querySelector(spot) : null;
    let covered = false;
    if (el) {
      if (!only) el.setAttribute('data-guide-glow', '');
      const f = frame.getBoundingClientRect(); const r = el.getBoundingClientRect();
      const h = b.offsetHeight; const home = f.width * 0.45; const top = r.top - f.top; const bottom = r.bottom - f.top;
      if (!(bottom <= f.height - home - h || top >= f.height - home)) {
        b.style.bottom = top - 10 - h >= f.width * 0.18 ? `${f.height - (top - 10)}px` : `${Math.max(0, f.height - (bottom + 10 + h))}px`;
      }
      const c = b.getBoundingClientRect(); const m = w.querySelector('.stw-man')!.getBoundingClientRect();
      const hit = (a: DOMRect): boolean => Math.min(a.bottom, r.bottom) - Math.max(a.top, r.top) > 6 && Math.min(a.right, r.right) - Math.max(a.left, r.left) > r.width * 0.5;
      covered = hit(c) || hit(m);
    }
    return { lines: Math.round(tx.getBoundingClientRect().height / parseFloat(getComputedStyle(tx).lineHeight)), lit: !spot || !!el, covered };
  }, { who, text: p.text, spot: p.spot ?? (p.only ? `.city-hot[data-place="${p.only}"]` : ''), only: p.only ?? '' });

  const stop = async (s: Stop): Promise<void> => {
    for (let i = 0; i < s.pages.length; i++) {
      const p = s.pages[i]!;
      const r = await bubble(s.who, p);
      await page.waitForTimeout(180);
      p.img = `${s.id}-${i + 1}.jpg`;
      await page.screenshot({ path: join(OUT, p.img), type: 'jpeg', quality: 78 });
      if (r.lines > 3) problems.push(`${s.id}-${i + 1}: ${r.lines}줄`);
      if (!r.lit) problems.push(`${s.id}-${i + 1}: ${p.spot}가 화면에 없다`);
      if (r.covered) problems.push(`${s.id}-${i + 1}: 빛나는 자리를 가린다`);
    }
    await page.evaluate(() => {
      document.querySelectorAll('.gw').forEach((e) => e.remove());
      document.querySelectorAll('[data-guide-glow]').forEach((e) => e.removeAttribute('data-guide-glow'));
    });
    stops.push(s);
    writeFileSync(join(OUT, 'walk.json'), JSON.stringify({ stops, problems }, null, 1));
    console.log(`✓ ${s.id} ${s.title} — ${s.pages.length}장`);
  };

  const enter = async (p: PlayerProfile): Promise<void> => {
    await page.waitForTimeout(1_200);
    await page.goto('about:blank');
    await saveProfileTrusted(u.uid, p);
    await page.goto(`${BASE}/?guide=1`, { waitUntil: 'networkidle' });
    await reenter(page);
    await page.waitForTimeout(900);
  };
  const place = async (id: string): Promise<void> => {
    await page.click(`.city-hot[data-place="${id}"]`, { force: true });
    await page.waitForSelector('.scr-main', { state: 'detached' });
    await page.waitForTimeout(900);
  };
  const click = async (sel: string): Promise<void> => { await page.locator(sel).first().click({ force: true }); await page.waitForTimeout(900); };

  // ── 로그인 ──
  await saveProfileTrusted(u.uid, clean);
  await page.goto(`${BASE}/?guide=1`, { waitUntil: 'networkidle' });
  await page.click('[data-action="loginOpen"]');
  await page.fill('[data-field="email"]', u.email);
  await page.fill('[data-field="password"]', u.password);
  await page.click('[data-action="enter"]');
  await page.waitForSelector('#frame:not([data-sky]):not([data-arrive]) .scr-main', { timeout: 40_000 });

  // ════════ 6 첫 패배 ════════
  await page.waitForTimeout(800);
  await stop({ id: '6-1', scene: '6', screen: '메인 화면', title: '위로하고 병영으로', who: 'steward', when: '온라인 · 오프라인 전투에서 처음 지고 메인 화면으로 돌아왔을 때',
    pages: [
      { text: '주공, 한 번의 패배로\n낙담하지 마소서.\n져도 장수 카드는 남았습니다.' },
      { text: '병영의 무관이 이길 방도를\n말씀드리겠다 합니다.\n병영으로 가시지요.', only: 'barracks' },
    ], next: '[병영]을 누른다', note: '다친 장수가 있으면 「첫 부상」 안내를 먼저 하고, 그다음에 메인 화면으로 돌아왔을 때 이 안내를 합니다. 패배 보상은 강한 상대 · 약한 상대 모두 장수 카드 1장입니다.' });
  await place('barracks');
  await stop({ id: '6-2', scene: '6', screen: '병영', title: '이길 방도 셋', who: 'army', when: '첫 패배 뒤 병영에 들어왔을 때',
    pages: [
      { text: '이길 방도는 셋입니다.\n첫째는 장수입니다. 이 줄을 눌러\n더 나은 장수로 바꾸십시오.', spot: '.bar-force[data-role="attack"]' },
      { text: '둘째는 배치입니다.\n[부대 배치하기]에서 장수가 설\n자리를 바꿔 보십시오.', spot: '.bar-force[data-role="attack"]' },
      { text: '셋째는 상대입니다.\n[출진 준비]에서 우리보다\n전투력이 낮은 상대를 고르십시오.', spot: '[data-action="prepare"]' },
      { text: '다만 너무 약한 상대를 이기면\n보상이 적습니다.\n다음에는 꼭 이기십시오!' },
    ], next: '뜻대로 한다 (초록으로 이끌지 않는다)' });

  // ════════ 7 군량 부족 ════════
  await enter({ ...clean, grain: 1, grainAt: Date.now() });
  await place('barracks');
  await stop({ id: '7-1', scene: '7', screen: '병영', title: '군량이 모자랄 때', who: 'army', when: '공격대가 나갈 군량이 모자란 채로 병영에 처음 들어왔을 때',
    pages: [
      { text: '군량이 모자라 출진하실 수 없습니다.\n출진할 때마다 장수 한 명에\n군량 하나가 듭니다.', spot: '.bar-grain' },
      { text: '군량은 가만히 계셔도\n한 시간에 하나씩 찹니다.\n농지를 지으면 더 빨리 찹니다.', spot: '.bar-grain' },
      { text: '급하시면 장터의 [도시 물자]에서\n사실 수도 있습니다.' },
    ], next: '뜻대로 한다', note: '지금도 병영에 들어오면 무관이 「군량이 모자라 출정하실 수 없습니다.」 한 줄을 말합니다. 처음 한 번만 이 안내로 바꾸고, 그다음부터는 지금처럼 한 줄만 합니다.' });
  await click('[data-action="home"]');
  await page.waitForSelector('.scr-main');
  await page.waitForTimeout(900);
  await place('market');
  await click('[data-action="openGoods"]');
  await stop({ id: '7-2', scene: '7', screen: '장터 › 도시 물자', title: '군량을 살 수 있는 때', who: 'steward', when: '7-1을 들은 뒤, 군량이 아직 모자란 채로 도시 물자에 처음 들어왔을 때',
    pages: [
      { text: `금화 ${grainPackCost()}개로 군량 ${GRAIN_PACK}을\n사실 수 있습니다.`, spot: '[data-good="grain"]' },
      { text: '창고가 거의 비었을 때만 팝니다.\n병영이 커지면 군량을\n더 많이 쌓아 두실 수 있습니다.', spot: '[data-field="grainNow"]' },
    ], next: '뜻대로 한다 (사라고 이끌지 않는다)', note: '규칙은 「창고에 빈자리가 16 이상」입니다. 병영 Lv1은 창고가 20이라 군량이 4 이하일 때 살 수 있습니다. 숫자까지 말하면 어려워서 「거의 비었을 때」로 풀었습니다.' });

  // ════════ 8 첫 방어 기록 ════════
  const raid = (id: number, city: string, result: string, h: number, power: number): object => ({
    id, attackerCity: city, result, attackerPower: power, defenderPower: 409, defenderSquad: clean.cityName, at: Date.now() - h * 3_600_000, moves: 40, replayable: true, seen: false });
  await page.route('**/defense', (r) => r.fulfill({ json: { rows: [raid(2, '낙양성', 'held', 3, 398), raid(1, '업성', 'fell', 9, 455)], summary: { total: 2, held: 1 } } }));
  await page.route('**/defense/seen', (r) => r.fulfill({ json: {} }));
  await enter(clean);
  await page.waitForSelector('[data-action="defense"][data-unread="2"]');
  await stop({ id: '8-1', scene: '8', screen: '메인 화면', title: '자리를 비운 사이의 공격', who: 'steward', when: '자리를 비운 사이 다른 플레이어에게 처음 공격받고, 다시 접속했을 때',
    pages: [
      { text: '주공, 자리를 비우신 사이\n다른 도시가 우리 성을\n2번 공격했습니다.' },
      { text: '수성군이 1번 막아 냈습니다.\n성이 뚫려도 빼앗기는 것은 없으니\n안심하소서.' },
      { text: '이 성문 그림을 누르시면\n누가 언제 공격했는지\n보실 수 있습니다.', spot: '[data-action="defense"]' },
    ], next: '성문 그림을 누른다', note: '둘째 장은 결과에 따라 달라집니다. 모두 막았으면 「수성군이 모두 막아 냈습니다.」, 하나도 못 막았으면 「아쉽게도 막아 내지 못했습니다.」로 시작합니다.' });
  await click('[data-action="defense"]');
  await page.waitForSelector('.dfs-row');
  await stop({ id: '8-2', scene: '8', screen: '방어 기록', title: '기록 보는 법과 다시 보기', who: 'steward', when: '8-1을 들은 뒤 방어 기록을 열었을 때',
    pages: [
      { text: '초록은 막아 낸 싸움,\n붉은색은 뚫린 싸움입니다.', spot: '.dfs-row' },
      { text: '이 눈 그림을 누르시면\n그 싸움을 처음부터\n다시 보실 수 있습니다.', spot: '.dfs-view' },
      { text: '더 굳게 지키려면\n병영의 수성군에서 장수와 배치,\n수비 방침을 바꾸소서.' },
      { text: '주공께서 접속해 계신 동안에는\n아무도 우리 성을 치지 못합니다.' },
    ], next: '뜻대로 한다', note: '말씀하신 성문 단추와 방어 기록 화면을 게임에 넣고, 이 안내를 그 화면에 맞춰 고쳤습니다. 사진의 화면은 실제 게임 화면이고, 기록 두 줄만 예로 넣은 것입니다.' });
  await click('[data-action="defenseClose"]');
  await page.unroute('**/defense/seen');
  await page.unroute('**/defense');

  // ════════ 9 첫 선전포고를 받음 ════════
  const foe = { ...withGarrisons(createProfile('허창성', 21)), cityName: '허창성' };
  const war: WarView = {
    id: 'draft', role: 'defender', status: 'delivered', remainingMs: 108_000,
    attacker: { uid: 'x', cityName: '허창성', cityLevel: 1 }, defender: { uid: u.uid, cityName: clean.cityName, cityLevel: 1 },
    attackerSquad: warAttackView(foe)!, defenderSquad: null,
  };
  let warOn = false;
  await page.route('**/presence', (r) => (warOn && r.request().method() === 'POST' ? r.fulfill({ json: { war } }) : r.fallback()));
  await page.route('**/war/draft', (r) => r.fulfill({ json: { war } }));
  await enter(clean);
  warOn = true;
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForTimeout(1_800);
  await stop({ id: '9-1', scene: '9', screen: '메인 화면', title: '선전포고가 왔다', who: 'army', when: '접속해 있는 동안 처음으로 선전포고를 받았을 때 (어느 화면에서든)',
    pages: [
      { text: '주공! 선전포고를 받았습니다.\n다른 도시가 지금 바로\n겨루자고 합니다.' },
      { text: '병영으로 와 주십시오.\n2분 안에 답하시면 됩니다.', only: 'barracks' },
    ], next: '[병영]을 누른다', note: '지금은 「주공! 선전포고를 받았습니다. 병영으로 와주세요.」 한 줄입니다. 처음 한 번만 두 장으로 늘리고, 그다음부터는 지금처럼 한 줄만 합니다.' });
  await place('barracks');
  await page.waitForSelector('[data-modal="warInbox"]');
  await page.waitForTimeout(1_200);
  await stop({ id: '9-2', scene: '9', screen: '병영 › 선전포고', title: '응전과 거절', who: 'army', when: '선전포고 판을 처음 열었을 때',
    pages: [
      { text: '상대의 장수와 전투력을 보시고\n우리 공격대와 견주어 보십시오.', spot: '.war-inbox-mine' },
      { text: '[응전]을 누르면 군량을 내고\n곧바로 싸움이 시작됩니다.', spot: '[data-action="warFight"]' },
      { text: '[거절]하셔도 잃는 것은 없습니다.\n뜻대로 정하십시오.', spot: '[data-action="warDecline"]' },
    ], next: '[응전] 또는 [거절]을 누른다', note: '안내를 듣는 동안에도 2분은 계속 흐릅니다(상대가 기다리고 있어서 멈출 수 없습니다). 그래서 석 장으로 짧게 했고, 남은 시간이 30초보다 적으면 이 안내는 건너뛰고 다음 선전포고 때 합니다.' });
  warOn = false;

  // ════════ 10 이미 있는 장수를 또 뽑음 ════════
  await enter(clean);
  await place('market');
  await click('[data-action="openMerc"]');
  await stop({ id: '10-1', scene: '10', screen: '장터 › 용병 시장', title: '같은 장수의 카드', who: 'steward', when: '모집에서 이미 거느린 장수가 처음 나오고, 결과 화면을 닫았을 때',
    pages: [
      { text: '이미 거느리신 장수가 또 왔습니다.\n이럴 때는 그 장수의 카드가\n한 장 쌓입니다.' },
      { text: '카드를 모으면 그 장수의 레벨을\n올리거나 컬렉션에\n등록하실 수 있습니다.' },
      { text: '모은 카드는 궁궐의 [장수 일람]에서\n보실 수 있습니다.' },
    ], next: '뜻대로 한다', note: '여쭐 것: 도시 Lv1에서는 장수도 Lv1까지라, 첫 증축 전에는 카드가 모여도 레벨을 못 올립니다. 그래서 여기서는 쓰임새만 말하고, 올리는 법은 시나리오 5(장수 레벨업)에서 이끌면 어떨까요? 같은 때에 컬렉션 등록 조건이 채워지면 「첫 컬렉션 등록」 안내를 먼저 합니다.' });

  // ════════ 11 궁궐 자리가 다 참 ════════
  const cap = poolCap(clean);
  const more = OFFICERS.filter((o) => !clean.roster[o.id] && (o.grade === 'D' || o.grade === 'C')).slice(0, cap - Object.keys(clean.roster).length);
  const full = { ...clean, roster: { ...clean.roster, ...Object.fromEntries(more.map((o) => [o.id, { officer: o.id, level: 1, growth: [] }])) } } as PlayerProfile;
  await enter(full);
  await place('market');
  await click('[data-action="openMerc"]');
  await stop({ id: '11-1', scene: '11', screen: '장터 › 용병 시장', title: '자리가 모자라 모집이 막혔다', who: 'steward', when: '궁궐의 빈자리가 없어 장수 모집이 모두 막힌 채로 용병 시장에 처음 들어왔을 때',
    pages: [
      { text: '궁궐에 빈자리가 없어\n새 장수를 모집하실 수 없습니다.', spot: '[data-action="pull-one"]' },
      { text: '궁궐이 커지면 자리가 늘어납니다.\n메인 화면으로 가시지요.', spot: '[data-action="home"]' },
    ], next: '[도시로]를 누른다' });
  await click('[data-action="home"]');
  await page.waitForSelector('.scr-main');
  await page.waitForTimeout(900);
  await stop({ id: '11-2', scene: '11', screen: '메인 화면', title: '궁궐로', who: 'steward', when: '11-1을 듣고 메인 화면으로 나왔을 때',
    pages: [{ text: '궁궐로 드시지요.', only: 'palace' }], next: '[궁궐]을 누른다' });
  await place('palace');
  await stop({ id: '11-3', scene: '11', screen: '궁궐', title: '궁궐의 자리 수', who: 'steward', when: '11-2에 이어 궁궐에 들어왔을 때',
    pages: [
      { text: `여기가 거느리신 장수의 수입니다.\n지금은 ${cap}명까지 머물 수 있습니다.`, spot: '.plc-cell[data-field="pool"]' },
      { text: '[도시 관리]를 눌러 주소서.', spot: '[data-action="city"]' },
    ], next: '[도시 관리]를 누른다' });
  await click('[data-action="city"]');
  await stop({ id: '11-4', scene: '11', screen: '궁궐 › 도시 관리', title: '증축할 때 궁궐을 고르기', who: 'steward', when: '11-3에 이어 도시 관리에 들어왔을 때',
    pages: [
      { text: '도시를 증축하실 때 함께 올릴\n건물로 궁궐을 고르시면\n50명이 더 머물 수 있습니다.', spot: '.cty-bld[data-building="palace"]' },
      { text: '위쪽 칸이 증축 조건입니다.\n붉은 글씨를 먼저 채우소서.', spot: '[data-field="conds"]' },
      { text: '자리가 찬 동안에도 전투에서는\n이미 거느리신 장수의 카드를\n받으실 수 있습니다.' },
    ], next: '뜻대로 한다', note: '증축 조건이 이미 다 채워져 있으면 둘째 장은 「[증축]을 누르고 궁궐을 고르소서.」로 바뀝니다. 장수 60명이 차는 것은 대개 첫 증축보다 뒤입니다.' });
} catch (e) {
  console.error(`✗ ${e instanceof Error ? e.stack : String(e)}`);
  code = 1;
} finally {
  if (problems.length) { console.log(`⚠ ${problems.length}건\n  ${problems.join('\n  ')}`); code = 1; }
  await browser.close();
  await cleanupUsers();
  await pool.end().catch(() => undefined);
}
process.exit(code);
