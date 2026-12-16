/**
 * ⚠ 총점검 **전의** 안내를 찍은 도구다(점검판의 그림). 2026-12-16 구현 뒤로 순서가 달라 그대로는 안 돈다 — 지금 안내는 `guide_tour_ux.ts`가 걷는다.
 *
 * 안내 총점검 — 새 계정으로 시나리오 1 · 2 · 3을 진짜 화면에서 걸으며 (2026-12-16)
 *  ① 지금 서는 안내를 그대로 듣고 적는다(글 · 가리킨 자리가 화면에 있는가)
 *  ② 같은 자리에 **제안 말풍선**을 같은 꼴(`.stw`)로 얹어 장마다 찍는다 — 게임 코드는 안 건드린다
 * 결과는 `OUT`의 `walk.json` + 그림. 점검판은 `tools/build_guide_board.py`가 굽는다.
 *
 *   node --experimental-strip-types --env-file=.env tools/guide_walk.ts <OUT 폴더>
 *
 * 필요한 것: 게임 화면 5173 · 게임 API 8787. 시험 계정은 끝나면 지운다. 단추는 `data-*`로만 찾는다.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { BASICS_TAB, completeTutorial, upgradeChecklist } from '@samchess/meta';
import type { PlayerProfile } from '@samchess/meta';
import { pool } from '../packages/server-api/src/db.ts';
import { getProfile, saveProfileTrusted } from '../packages/server-api/src/profileStore.ts';
import { cleanupUsers, makeUser } from './adminLook.ts';
import { reenter } from './reenter.ts';

const OUT = process.argv[2] ?? '.';
mkdirSync(OUT, { recursive: true });
const BASE = process.env['BASE'] ?? 'http://localhost:5173';

type Status = 'keep' | 'edit' | 'new';
interface Pg { text: string; spot?: string; img?: string; lines?: number; lit?: boolean; covered?: boolean; /** 시나리오 1의 메인 — 이 건물만 초록, 나머지는 잠근다 */ only?: string; /** 가리킨 자리를 가려도 비켜 서지 않는다 — ✔로 닫은 뒤에 누른다 */ home?: boolean }
interface Now { id: string; lines: { text: string; spot: string | null; lit: boolean }[] }
interface Stop {
  id: string; scene: string; screen: string; title: string; who: 'steward' | 'army'; when: string; status: Status;
  now: Now[]; pages: Pg[]; next: string; note?: string;
}
const stops: Stop[] = [];
const problems: string[] = [];

let code = 0;
const browser = await chromium.launch();
try {
  const u = await makeUser('guidewalk', 'u');
  const city = `낙안${'성주현진관산천문'[Math.floor(Math.random() * 8)]!}`;
  const page = await browser.newPage({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 1.5 });
  page.setDefaultTimeout(20_000);
  page.on('pageerror', (e) => problems.push(`화면 오류: ${e.message}`));

  /** 지금 서는 안내를 끝까지 듣는다 — `ms` 안에 안 서면 없는 것 */
  const drain = async (ms = 3_500): Promise<Now[]> => {
    const out: Now[] = [];
    for (;;) {
      const on = await page.waitForSelector('#frame .stw[data-guide][data-phase="in"]', { timeout: out.length ? 1_500 : ms }).catch(() => null);
      if (!on) return out;
      const id = (await page.getAttribute('.stw[data-guide]', 'data-guide'))!;
      const n = Number(await page.getAttribute('.stw[data-guide]', 'data-guide-lines'));
      const now: Now = { id, lines: [] };
      for (let i = 0; i < n; i++) {
        await page.waitForTimeout(500);
        now.lines.push(await page.evaluate(() => ({
          text: document.querySelector('.stw[data-guide] .stw-text')?.textContent ?? '',
          spot: document.getElementById('frame')!.dataset['guideSpot'] ?? null,
          lit: !!document.querySelector('[data-guide-glow]'),
        })));
        await page.click('.stw[data-guide] [data-action="guideNext"]', { force: true });
      }
      await page.waitForSelector('#frame .stw[data-guide]', { state: 'detached', timeout: 5_000 }).catch(() => {});
      out.push(now);
    }
  };

  /** 제안 말풍선 한 장 — 자리 · 비켜 서기는 `Steward.tsx`의 `dodge`와 같은 셈 */
  const bubble = async (who: string, p: Pg): Promise<{ lines: number; lit: boolean; covered: boolean }> => page.evaluate(({ who, text, spot, only, home: stay }) => {
    const frame = document.getElementById('frame')!;
    if (!document.getElementById('gw-css')) {
      const s = document.createElement('style');
      s.id = 'gw-css';
      s.textContent = '.gw *{animation:none!important;transition:none!important}[data-guide-glow]{animation-play-state:paused!important;animation-delay:-.55s!important}';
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
      g.innerHTML = `<defs><filter id="gw-b" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="16"/></filter><mask id="gw-m"><rect x="-2000" y="-2000" width="8000" height="8000" fill="#fff"/><rect ${box} fill="#000" filter="url(#gw-b)"/></mask></defs>`
        + '<rect x="-2000" y="-2000" width="8000" height="8000" fill="#0b0d10" fill-opacity=".58" mask="url(#gw-m)"/>'
        + `<rect ${box} fill="none" stroke="#3ddc6a" stroke-width="7" style="filter:drop-shadow(0 0 14px #3ddc6a) drop-shadow(0 0 5px #d9ffe2)"/>`;
      svg.append(g);
      svg.append(...[...svg.querySelectorAll('.guide-target')]);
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
      if (!stay && !(bottom <= f.height - home - h || top >= f.height - home)) {
        b.style.bottom = top - 10 - h >= f.width * 0.18 ? `${f.height - (top - 10)}px` : `${Math.max(0, f.height - (bottom + 10 + h))}px`;
      }
      const c = b.getBoundingClientRect(); const m = w.querySelector('.stw-man')!.getBoundingClientRect();
      const hit = (a: DOMRect): boolean => Math.min(a.bottom, r.bottom) - Math.max(a.top, r.top) > 6 && Math.min(a.right, r.right) - Math.max(a.left, r.left) > r.width * 0.5;
      covered = !stay && (hit(c) || hit(m));
    }
    return { lines: Math.round(tx.getBoundingClientRect().height / parseFloat(getComputedStyle(tx).lineHeight)), lit: !spot || !!el, covered };
  }, { who, text: p.text, spot: p.spot ?? '', only: p.only ?? '', home: !!p.home });
  const unbubble = () => page.evaluate(() => {
    document.querySelectorAll('.gw').forEach((e) => e.remove());
    document.querySelectorAll('[data-guide-glow]').forEach((e) => e.removeAttribute('data-guide-glow'));
  });

  const stop = async (s: Omit<Stop, 'now'> & { now?: Now[] }, wait = 3_500): Promise<void> => {
    const now = s.now ?? await drain(wait);
    const rec: Stop = { ...s, now };
    for (let i = 0; i < s.pages.length; i++) {
      const p = s.pages[i]!;
      const r = await bubble(s.who, p);
      await page.waitForTimeout(180);
      Object.assign(p, r, { img: `${s.id}-${i + 1}.jpg` });
      await page.screenshot({ path: join(OUT, p.img!), type: 'jpeg', quality: 78 });
      if (r.lines > 3) problems.push(`${s.id}-${i + 1}: ${r.lines}줄`);
      if (!r.lit) problems.push(`${s.id}-${i + 1}: ${p.spot}가 화면에 없다`);
      if (r.covered) problems.push(`${s.id}-${i + 1}: 빛나는 자리를 가린다`);
    }
    await unbubble();
    stops.push(rec);
    writeFileSync(join(OUT, 'walk.json'), JSON.stringify({ city, stops, problems }, null, 1));
    if (s.id === process.env['UNTIL']) throw new Error('UNTIL까지 찍었다');
    console.log(`✓ ${s.id} ${s.title} — 지금 [${now.map((n) => `${n.id}×${n.lines.length}`).join(', ')}] · 제안 ${s.pages.length}장`);
  };

  /** 서 있는 안내(한 마디 `Say` 포함)를 치우고 누른다 */
  const click = async (sel: string): Promise<void> => {
    await page.locator(sel).first().click({ force: true });
    await page.waitForTimeout(700);
  };
  const toCity = async (): Promise<void> => {
    await click('[data-action="home"]');
    await page.waitForSelector('.scr-main');
    await page.waitForTimeout(900);
  };
  const place = async (id: string): Promise<void> => {
    await page.click(`.city-hot[data-place="${id}"]`, { force: true });
    await page.waitForSelector('.scr-main', { state: 'detached' });
    await page.waitForSelector('#frame [data-modal="rankingLoading"]', { state: 'detached' }).catch(() => {});
    await page.waitForTimeout(700);
  };

  // ── 가입 ──
  // 다섯 명일 때 배치 미션은 King을 가운데(M13)에서 H13으로 빼내려 한다(알려진 흠) — 그 걸음을 적은 뒤에는 「이미 바꿨다」로 넘겨 다음 걸음을 찍는다
  await page.route('**/screens/deployMission.ts*', async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, body: (await res.text()).replace('function swapDone(cells, g) {', 'function swapDone(cells, g) { if (window.__walkSwapDone) return true;') });
  });
  await page.goto(`${BASE}/?guide=1`, { waitUntil: 'networkidle' });
  await page.click('[data-action="loginOpen"]');
  await page.fill('[data-field="email"]', u.email);
  await page.fill('[data-field="password"]', u.password);
  await page.click('[data-action="enter"]');
  await page.waitForSelector('.scr-new .newgame-form input', { timeout: 30_000 });
  for (let i = 0; i < 6 && !(await page.$('.scr-new .newgame-form .btn.primary:not([disabled])')); i++) {
    await page.fill('.scr-new .newgame-form input', city);
    await page.waitForTimeout(500);
  }
  await page.click('.scr-new .newgame-form .btn.primary');
  await page.click('[data-action="openingEnter"]', { timeout: 60_000 });
  await page.waitForSelector('#frame:not([data-sky]):not([data-arrive]) .scr-main', { timeout: 30_000 });

  // ════════ 시나리오 1 ════════
  const S1 = '1';
  await stop({ id: '1-01', scene: S1, screen: '메인 화면', title: '첫 인사', who: 'steward', status: 'edit', when: '도시 이름을 짓고 처음 들어왔을 때',
    pages: [
      { text: '주공! 처음 인사드립니다.\n이 도시의 안내를 맡은 내관입니다.' },
      { text: `이곳이 우리 도시, ${city}입니다.\n먼저 화면 위쪽의 단추 셋부터\n짚어 드리겠습니다.` },
    ], next: '✔를 누르면 우편함으로 이어진다' }, 12_000);
  await stop({ id: '1-02', scene: S1, screen: '메인 화면', title: '머리 단추 셋 — 우편함 · 사용 안내 · 환경 설정', who: 'steward', status: 'new', when: '첫 인사에 이어서', now: [],
    pages: [
      { text: '이것은 우편함입니다.\n소식과 선물이 이곳으로 옵니다.', spot: '[data-action="mail"]' },
      { text: '이것은 사용 안내입니다.\n지금까지 들으신 설명을\n언제든 다시 보실 수 있습니다.', spot: '[data-action="info"]' },
      { text: '이것은 환경 설정입니다.\n소리와 더빙, 언어, 화면 방향을\n바꾸실 수 있습니다.', spot: '[data-action="settings"]' },
      { text: '이제 궁궐부터 둘러보시지요.\n빛나는 곳을 누르소서.', spot: '.city-hot[data-place="palace"]', only: 'palace' },
    ], next: '[궁궐]을 누른다', note: '둘러보는 동안 메인 화면에서는 이끄는 건물만 초록빛으로 빛나고 다른 건물은 눌리지 않습니다. 튜토리얼 목록(1-25)까지 가면 모두 풀립니다. 우편함 · 환경 설정 안내는 지금 없습니다. 사용 안내만 첫 인사 셋째 장에 있습니다.' });

  await place('palace');
  await stop({ id: '1-03', scene: S1, screen: '궁궐', title: '궁궐 — 장수 일람으로', who: 'steward', status: 'edit', when: '궁궐에 처음 들어왔을 때',
    pages: [
      { text: '궁궐입니다. 장수를 돌보고\n도시를 키우는 곳입니다.' },
      { text: '먼저 [장수 일람]을 눌러\n거느리신 장수들을 보시지요.', spot: '[data-action="officers"]' },
    ], next: '[장수 일람]을 누른다', note: '지금 글의 「능력과 전적을 보십니다」에서 장수 전적은 11-20에 없어졌습니다.' });
  await click('[data-action="officers"]');
  await stop({ id: '1-04', scene: S1, screen: '궁궐 › 장수 일람', title: '맨 위의 장수 하나', who: 'steward', status: 'edit', when: '장수 일람에 처음 들어왔을 때',
    pages: [
      { text: '우리 장수들입니다.\n이름 앞 구슬의 색이 등급입니다.\n보라 · 빨강 · 파랑 · 초록 · 회색 순입니다.' },
      { text: '맨 위의 장수를 눌러 보소서.', spot: '.ofc-rows .ofc-row' },
    ], next: '맨 위 장수를 누른다', note: '지금은 모든 줄이 함께 빛납니다. 맨 위 한 줄만 빛나게 바꿉니다. 그리고 지금 글의 「등급순으로 놓입니다」는 사실과 다릅니다 — 처음 열리는 차례는 이름순입니다.' });
  await click('.ofc-rows .ofc-row');
  await page.waitForSelector('.ofcard');
  await stop({ id: '1-05', scene: S1, screen: '궁궐 › 장수 일람 › 장수 상세', title: '장수 상세 읽는 법', who: 'steward', status: 'edit', when: '장수 상세를 처음 열었을 때',
    pages: [
      { text: '장수의 상세 정보를 봅니다.\n먼저, 무력 · 지력 · 통솔입니다.', spot: '.ofcard .ofcard-bar-abl' },
      { text: '무력은 크리티컬, 지력은 책략,\n통솔은 차례의 빠르기를 정합니다.', spot: '.ofcard .ofcard-bar-abl' },
      { text: '레벨과 HP · MP · AT입니다.\nHP가 0이 되면 후퇴하고, MP로\n책략을 쓰며, AT만큼 피해를 줍니다.', spot: '.ofcard .ofcard-bar-lv' },
      { text: '고유기술이 서는 자리입니다.\nB급 이상의 장수만 지니고 있습니다.', spot: '.ofcard .ofcard-skillbanner, .ofcard .ofcard-noskill' },
      { text: '카드가 모이면 [강화]로\n레벨을 올리실 수 있습니다.', spot: '.ofcard [data-action="levels"]' },
      { text: '다 보셨으면 위의 체크를 눌러\n닫으소서.', spot: '.ofcard [data-action="closeCard"]' },
    ], next: '오른쪽 위 ✔로 닫는다', note: '이 팝업에는 [뒤로 가기] 단추가 없고 오른쪽 위 ✔로 닫습니다(뒤에 비치는 [뒤로 가기]는 장수 일람의 것). 고쳐 주신 첫 장은 네 줄이라(한 장은 석 줄까지) 글은 그대로 두 장으로 나눴습니다. 등급 구슬은 앞 화면으로 옮기고 책략 줄 설명을 빼고(첫 장수는 Lv1이라 책략 줄이 비어 있습니다), 나가는 길을 넣었습니다.' });
  await page.evaluate(() => { const b = [...document.querySelectorAll<HTMLElement>('.ofcard [data-action="closeCard"]')].at(-1); b?.click(); });
  await page.waitForSelector('.ofcard', { state: 'detached' });
  await page.waitForTimeout(500);
  await stop({ id: '1-06', scene: S1, screen: '궁궐 › 장수 일람', title: '도시 관리로 이끌기', who: 'steward', status: 'new', when: '장수 상세를 닫고 돌아왔을 때',
    pages: [{ text: '이번에는 도시를 보러 가시지요.\n[뒤로 가기]를 누르소서.', spot: '[data-action="backBottom"]' }], next: '[뒤로 가기]를 누른다' }, 2_500);
  await click('[data-action="backBottom"]');
  await stop({ id: '1-07', scene: S1, screen: '궁궐', title: '도시 관리로 이끌기', who: 'steward', status: 'new', when: '장수 일람에서 돌아왔을 때',
    pages: [{ text: '[도시 관리]를 눌러 주소서.', spot: '[data-action="city"]' }], next: '[도시 관리]를 누른다' }, 2_500);
  await click('[data-action="city"]');
  await stop({ id: '1-08', scene: S1, screen: '궁궐 › 도시 관리', title: '도시를 키우는 곳', who: 'steward', status: 'edit', when: '도시 관리에 처음 들어왔을 때',
    pages: [
      { text: '도시를 키우는 곳입니다.\n[증축]하면 도시 레벨이 오르고\n건물도 함께 커집니다.', spot: '[data-action="upgrade"]' },
      { text: '위쪽 칸이 증축 조건입니다.\n모자란 것은 붉은 글씨입니다.', spot: '[data-field="conds"]' },
      { text: '아래는 우리 건물들입니다.\n궁궐 줄 끝의 단추를 눌러 보소서.', spot: '.cty-bld[data-building="palace"] [data-action="viewBuilding"]' },
    ], next: '궁궐 줄의 [자세히]를 누른다' });
  await click('.cty-bld[data-building="palace"] [data-action="viewBuilding"]');
  await stop({ id: '1-09', scene: S1, screen: '궁궐 › 도시 관리 › 건물 설명', title: '건물 설명 팝업 — 궁궐', who: 'steward', status: 'new', when: '건물 설명을 처음 열었을 때',
    pages: [
      { text: '건물마다 하는 일이 적혀 있습니다.\n궁궐이 커지면 장수를 더 많이\n거느리실 수 있습니다.' },
      { text: '체크를 눌러 닫으소서.', spot: '[data-action="closeBuilding"]' },
    ], next: '✔로 팝업을 닫는다' }, 2_000);
  await click('[data-action="closeBuilding"]');
  await stop({ id: '1-10', scene: S1, screen: '궁궐 › 도시 관리', title: '[도시로] 가르치기', who: 'steward', status: 'new', when: '건물 설명을 닫았을 때',
    pages: [{ text: '왼쪽 위 [도시로]를 누르시면\n어느 화면에서든 한 번에\n도시로 돌아갑니다. 눌러 보소서.', spot: '[data-action="home"]' }], next: '[도시로]를 누른다' }, 2_000);

  await toCity();
  await stop({ id: '1-11', scene: S1, screen: '메인 화면', title: '다음은 장터', who: 'steward', status: 'edit', when: '궁궐을 보고 돌아왔을 때',
    pages: [{ text: '다음은 장터입니다.\n빛나는 곳을 누르소서.', spot: '.city-hot[data-place="market"]', only: 'market' }], next: '[장터]를 누른다' });
  await place('market');
  await stop({ id: '1-12', scene: S1, screen: '장터', title: '장터 — 금화 충전부터', who: 'steward', status: 'edit', when: '장터에 처음 들어왔을 때',
    pages: [
      { text: '장터입니다. 금화로 장수와 물자를\n구하는 곳입니다.' },
      { text: '먼저 [금화 충전]을 보시지요.', spot: '[data-action="openGold"]' },
    ], next: '[금화 충전]을 누른다' });
  await click('[data-action="openGold"]');
  await stop({ id: '1-13', scene: S1, screen: '장터 › 금화 충전', title: '금화 충전', who: 'steward', status: 'new', when: '금화 충전에 처음 들어왔을 때',
    pages: [
      { text: '금화를 채우는 곳입니다.\n필요하실 때 들르시면 됩니다.' },
      { text: '[뒤로 가기]를 누르소서.', spot: '[data-action="backHome"]' },
    ], next: '[뒤로 가기]를 누른다' }, 2_500);
  await click('[data-action="backHome"]');
  await stop({ id: '1-14', scene: S1, screen: '장터', title: '용병 시장으로', who: 'steward', status: 'new', when: '금화 충전에서 돌아왔을 때',
    pages: [{ text: '이번에는 [용병 시장]입니다.', spot: '[data-action="openMerc"]' }], next: '[용병 시장]을 누른다' }, 2_000);
  await click('[data-action="openMerc"]');
  await stop({ id: '1-15', scene: S1, screen: '장터 › 용병 시장', title: '용병 시장', who: 'steward', status: 'edit', when: '용병 시장에 처음 들어왔을 때',
    pages: [
      { text: '금화로 장수를 모집합니다.\n처음 만난 장수는 궁궐로 들어옵니다.', spot: '[data-action="pull-one"]' },
      { text: '이미 거느린 장수가 나오면\n그 장수를 키우는 카드가 됩니다.' },
      { text: '[뒤로 가기]를 누르소서.', spot: '[data-action="backHome"]' },
    ], next: '[뒤로 가기]를 누른다', note: '잉여 카드(Lv9 장수의 카드) 설명은 처음 하는 사람에게 이르므로, 실제로 생겼을 때 따로 말하도록 뺐습니다.' });
  await click('[data-action="backHome"]');
  await stop({ id: '1-16', scene: S1, screen: '장터', title: '도시 물자로', who: 'steward', status: 'new', when: '용병 시장에서 돌아왔을 때',
    pages: [{ text: '[도시 물자]도 보시지요.', spot: '[data-action="openGoods"]', home: true }], next: '✔로 두루마리를 닫고 [도시 물자]를 누른다', note: '두루마리는 단추를 피하지 않고 내관 머리 바로 위, 늘 서던 자리에 섭니다. ✔로 두루마리를 먼저 닫으면 단추가 드러나 초록빛으로 빛나고, 그때 누릅니다.' }, 2_000);
  await click('[data-action="openGoods"]');
  await stop({ id: '1-17', scene: S1, screen: '장터 › 도시 물자', title: '도시 물자', who: 'steward', status: 'new', when: '도시 물자에 처음 들어왔을 때',
    pages: [
      { text: '증축에 드는 건축 자재와\n출정에 드는 군량을 파는 곳입니다.' },
      { text: '[뒤로 가기]를 누르소서.', spot: '[data-action="backHome"]' },
    ], next: '[뒤로 가기]를 누른다', note: '철조망은 아래 꺾쇠를 넘긴 둘째 쪽에 있고, 농지를 지은 뒤부터 살 수 있습니다(이미 그런 규칙입니다). 처음 하는 사람에게는 이른 말이라 여기서는 꺼내지 않고, 농지를 지었을 때(시나리오 4부터) 「이제 철조망을 사실 수 있습니다」로 알립니다.' }, 2_500);
  await click('[data-action="backHome"]');
  await stop({ id: '1-17b', scene: S1, screen: '장터', title: '전투 아이템으로', who: 'steward', status: 'new', when: '도시 물자에서 돌아왔을 때',
    pages: [{ text: '끝으로 [전투 아이템]입니다.', spot: '[data-action="openItems"]', home: true }], next: '✔로 두루마리를 닫고 [전투 아이템]을 누른다', note: '두루마리는 단추를 피하지 않고 내관 머리 바로 위, 늘 서던 자리에 섭니다. ✔로 두루마리를 먼저 닫으면 단추가 드러나 초록빛으로 빛나고, 그때 누릅니다.' }, 2_000);
  await click('[data-action="openItems"]');
  await page.waitForTimeout(600);
  await stop({ id: '1-17c', scene: S1, screen: '장터 › 전투 아이템', title: '전투 아이템', who: 'steward', status: 'edit', when: '전투 아이템에 처음 들어왔을 때',
    pages: [
      { text: '장수가 싸움터에 들고 갈\n물건을 파는 곳입니다.\n장수 한 명이 하나씩 지닙니다.' },
      { text: '쓰는 법은 병영의 튜토리얼에서\n익히실 수 있습니다.' },
      { text: '[도시로]로 나가시지요.', spot: '[data-action="home"]' },
    ], next: '[도시로]를 누른다', note: '지금 글은 보관함 · 지급 · 병기까지 한꺼번에 말합니다. 그 말은 아이템을 처음 샀을 때로 미루고(시나리오 4부터), 여기서는 소개만 합니다.' }, 2_500);

  await toCity();
  await stop({ id: '1-18', scene: S1, screen: '메인 화면', title: '다음은 대자보', who: 'steward', status: 'edit', when: '장터를 보고 돌아왔을 때',
    pages: [{ text: '이번에는 대자보입니다.\n빛나는 곳을 누르소서.', spot: '.city-hot[data-place="ranking"]', only: 'ranking' }], next: '[대자보]를 누른다' });
  await place('ranking');
  await stop({ id: '1-19', scene: S1, screen: '대자보', title: '대자보 — 컬렉션부터', who: 'steward', status: 'edit', when: '대자보에 처음 들어왔을 때',
    pages: [
      { text: '대자보입니다. 위에는\n우리 도시의 순위가 적힙니다.' },
      { text: '[컬렉션]부터 보시지요.', spot: '[data-action="collection"]' },
    ], next: '[컬렉션]을 누른다' }, 6_000);
  await click('[data-action="collection"]');
  await page.waitForTimeout(800);
  await stop({ id: '1-20', scene: S1, screen: '대자보 › 컬렉션', title: '컬렉션', who: 'steward', status: 'new', when: '컬렉션에 처음 들어왔을 때',
    pages: [
      { text: '장수 카드와 병기, 아이템을 모아\n삼국의 이야기를 완성하는 곳입니다.' },
      { text: '하나를 완성하실 때마다\n전투나 도시에 이로움이 붙습니다.' },
      { text: '[뒤로 가기]를 누르소서.', spot: '[data-action="backBottom"], [data-action="backBoard"], [data-action="backRanking"]' },
    ], next: '[뒤로 가기]를 누른다' }, 2_500);
  await click('[data-action="backBottom"], [data-action="backBoard"], [data-action="backRanking"]');
  await stop({ id: '1-21', scene: S1, screen: '대자보', title: '랭킹으로', who: 'steward', status: 'new', when: '컬렉션에서 돌아왔을 때',
    pages: [{ text: '이제 [랭킹]을 눌러 보소서.', spot: '[data-action="ranking"]' }], next: '[랭킹]을 누른다' }, 2_500);
  await click('[data-action="ranking"]');
  await page.waitForTimeout(800);
  await stop({ id: '1-22', scene: S1, screen: '대자보 › 랭킹', title: '랭킹', who: 'steward', status: 'new', when: '랭킹에 처음 들어왔을 때',
    pages: [
      { text: '도시 · 전투 · 컬렉션 세 갈래로\n다른 도시와 순위를 겨룹니다.' },
      { text: '[도시로]로 나가시지요.', spot: '[data-action="home"]' },
    ], next: '[도시로]를 누른다' }, 2_500);

  await toCity();
  await stop({ id: '1-23', scene: S1, screen: '메인 화면', title: '마지막은 병영', who: 'steward', status: 'edit', when: '대자보를 보고 돌아왔을 때',
    pages: [{ text: '마지막은 병영입니다.\n그곳의 무관이 맞이할 것입니다.', spot: '.city-hot[data-place="barracks"]', only: 'barracks' }], next: '[병영]을 누른다' });
  await place('barracks');
  await stop({ id: '1-24', scene: S1, screen: '병영', title: '무관의 첫 인사', who: 'army', status: 'edit', when: '병영에 처음 들어왔을 때',
    pages: [
      { text: '어서 오십시오, 주공!\n싸움은 무관인 제가 안내하겠습니다.' },
      { text: '[출진 준비]는 아직 잠겨 있습니다.\n튜토리얼 다섯 판을 마치시면\n열립니다.', spot: '[data-action="prepare"]' },
      { text: '[튜토리얼]을 눌러 보십시오.', spot: '[data-action="tutorial"]' },
    ], next: '[튜토리얼]을 누른다', note: '지금 글은 없어진 단추 이름 [출정하기] · [튜토리얼 시나리오]를 말합니다.' });
  await click('[data-action="tutorial"]');
  await stop({ id: '1-25', scene: S1, screen: '병영 › 튜토리얼', title: '다섯 판 소개 · 둘러보기 끝', who: 'army', status: 'edit', when: '튜토리얼 목록에 처음 들어왔을 때',
    pages: [
      { text: '전투 기초 다섯 판입니다.\n한 판을 마치면 다음 판이 열립니다.', spot: '[data-tutorial="basic-1"]' },
      { text: '한 판을 처음 마치실 때마다\n새 장수가 한 명씩 들어옵니다.' },
      { text: '둘러보기는 여기까지입니다.\n바로 시작하셔도 좋고, [도시로]로\n나가 더 살피셔도 좋습니다.', spot: '[data-action="home"]' },
    ], next: '여기서 이끌기를 끝낸다 — 판을 고르든 나가든 사용자의 선택', note: '지금 둘째 장이 가리키는 [S급 장수 튜토리얼] 갈래 단추는 화면에서 없어졌습니다. 「새 장수가 들어온다」는 지금 규칙 그대로입니다(D → C → B → A → S 차례로 한 명씩).' });

  // ════════ 시나리오 2 — 목록의 종합 · 다음 소개 ════════
  const S2 = '2';
  /** 판을 서버에서 끝낸 것으로 적고(보상까지 진짜 규칙으로) 목록으로 돌아온다 */
  const finish = async (k: number, toList: boolean): Promise<void> => {
    await page.waitForTimeout(1_500);
    const p = (await getProfile(u.uid))!;
    await saveProfileTrusted(u.uid, completeTutorial(p, BASICS_TAB[k]!, 100 + k).profile as PlayerProfile);
    await page.reload({ waitUntil: 'networkidle' });
    await reenter(page);
    await page.waitForTimeout(800);
    await drain(1_500);
    await place('barracks');
    if (!toList) return;
    await page.waitForTimeout(400);
    await click('[data-action="tutorial"]');
  };
  const RECAP: [string, string[], string?][] = [
    ['기본 1 「기물 여섯」을 마친 뒤', ['수고하셨습니다!\n여섯 기물의 걸음과 공격을\n모두 익히셨습니다.', '다음은 책략과 아이템입니다.\n두 장수가 서로 도와 싸웁니다.']],
    ['기본 2 「책략과 아이템」을 마친 뒤', ['좋습니다! 책략으로 힘을 싣고\n탕약으로 동료를 살리셨습니다.', '다음은 고유기술입니다.\nB급 이상 장수가 지닌 비장의 수입니다.']],
    ['기본 3 「고유기술」을 마친 뒤', ['훌륭합니다! SP를 모아\n고유기술을 쓰는 법을 익히셨습니다.', '다음은 일기토입니다.\nKnight 장수가 적과 일대일로\n겨룹니다.']],
    ['「일기토」를 마친 뒤', ['멋진 승부였습니다!\n일기토는 한 판에 한 번뿐이니\n때를 잘 고르십시오.', '마지막은 설전입니다.\nBishop 장수가 말로 겨룹니다.']],
  ];
  for (let k = 0; k < 4; k++) {
    await finish(k, true);
    const [when, texts] = RECAP[k]!;
    await stop({ id: `2-0${k + 2}`, scene: S2, screen: '병영 › 튜토리얼', title: when.replace(/을 마친 뒤|를 마친 뒤/, ' 종합 → 다음 판'), who: 'army', status: 'new', when: `${when} 목록으로 돌아왔을 때`,
      pages: [{ text: texts[0]!, spot: `[data-tutorial="${BASICS_TAB[k]}"]` }, { text: texts[1]!, spot: `[data-tutorial="${BASICS_TAB[k + 1]}"]` }],
      next: '다음 판을 누른다(안 눌러도 된다)' }, 2_000);
  }
  await finish(4, true);
  await stop({ id: '2-06', scene: S2, screen: '병영 › 튜토리얼', title: '다섯 판을 모두 마쳤다', who: 'army', status: 'new', when: '「설전」을 마친 뒤 목록으로 돌아왔을 때',
    pages: [
      { text: '설전까지 해내셨습니다!\n전투 기초 다섯 판을 모두 마치셨습니다.' },
      { text: '[뒤로 가기]를 눌러\n병영으로 돌아가시지요.', spot: '[data-action="back"]' },
    ], next: '[뒤로 가기]를 누른다' }, 2_000);
  await click('[data-action="back"]');
  await stop({ id: '2-07', scene: S2, screen: '병영', title: 'S급 튜토리얼 · 출진 준비', who: 'army', status: 'edit', when: '다섯 판을 마치고 병영에 돌아왔을 때',
    pages: [
      { text: '튜토리얼 판이 바뀌었습니다.\n이제 S급 장수의 고유기술을\n익히는 판입니다.', spot: '[data-action="tutorialNext"]' },
      { text: '새 S급 장수를 얻으실 때마다\n그 장수의 판이 하나씩 열립니다.', spot: '[data-action="tutorialNext"]' },
      { text: '마친 판도 [튜토리얼]에서 다시\n하실 수 있습니다. 다만 보상은\n처음 한 번뿐입니다.', spot: '[data-action="tutorial"]' },
      { text: '이제 [출진 준비]를 하실 수\n있습니다. 첫 부대를 꾸리러\n가시지요.', spot: '[data-action="prepare"]' },
    ], next: '[출진 준비]를 누른다 → 3-02', note: '선물이 첫 승리 뒤로 옮겨 가서 [도시로] 나가게 하는 장을 뺐습니다. 도시에 들르지 않고 바로 출진 준비로 이어집니다. 선물은 3-26에 있습니다. 지금 서는 안내는 「3대3 · 5대5 수비대」를 말하는 옛 글입니다.' });
  await toCity();

  // ════════ 시나리오 3-1 ════════
  const S3 = '3-1';
  await place('barracks');
  await stop({ id: '3-01', scene: S3, screen: '병영', title: '출진 준비로', who: 'army', status: 'new', when: '2-07에서 바로 누르지 않고 나갔다가, 부대 없이 병영에 다시 왔을 때',
    pages: [{ text: '출진할 부대를 꾸리시지요.\n[출진 준비]를 누르십시오.', spot: '[data-action="prepare"]' }], next: '[출진 준비]를 누른다' }, 2_500);
  await click('[data-action="prepare"]');
  await page.waitForSelector('[data-screen="squads"]');
  await stop({ id: '3-02', scene: S3, screen: '병영 › 부대 관리', title: '공격대와 수성군', who: 'army', status: 'edit', when: '부대 관리에 처음 들어왔을 때',
    pages: [
      { text: '부대는 둘입니다. 공격대는\n적을 치러 나가고, 수성군은\n우리 성을 지킵니다.' },
      { text: '한 부대는 세 명에서 다섯 명이고,\n한 장수는 한 부대에만 섭니다.' },
      { text: '공격대부터 꾸리시지요.\n빛나는 단추를 누르십시오.', spot: '[data-action="fill"][data-role="attack"]' },
    ], next: '[공격대 관리]를 누른다', note: '지금 글은 「3대3 · 5대5 두 가지」 「한 장수가 두 부대에 함께 들 수 있다」로, 둘 다 지금 규칙과 반대입니다.' });

  /** 줄에 장수를 세운다 — 아직 어디에도 안 선 장수 */
  const used = new Set<string>();
  const openPick = async (row: number): Promise<string> => {
    await click(`[data-action="pickOfficer"][data-row="${row}"]`);
    await page.waitForSelector('[data-modal="officerPick"] .ofc-row[data-officer]');
    const read = () => page.$$eval('[data-modal="officerPick"] .ofc-row[data-officer]', (els) => els.map((e) => (e as HTMLElement).dataset['officer']!));
    let ids = await read();
    // 한 쪽이 다 이미 선 장수면 다음 쪽으로
    for (let i = 0; i < 3 && ids.every((x) => used.has(x)); i++) {
      await page.click('[data-modal="officerPick"] [data-action="nextPage"]');
      await page.waitForTimeout(500);
      ids = await read();
    }
    const id = ids.find((x) => !used.has(x)) ?? ids[0]!;
    used.add(id);
    return id;
  };
  const take = async (id: string): Promise<void> => {
    await click(`[data-modal="officerPick"] .ofc-row[data-officer="${id}"]`);
    await page.click('.ofcard [data-action="cardSelect"]');
    await page.waitForSelector('[data-modal="officerPick"]', { state: 'detached' });
    await page.waitForTimeout(600);
  };
  const EDIT = '병영 › 부대 관리 › 부대 편집(공격대)';
  await click('[data-action="fill"][data-role="attack"]');
  await page.waitForSelector('[data-screen="squadEdit"]');
  await stop({ id: '3-03', scene: S3, screen: EDIT, title: 'King 세우기', who: 'army', status: 'edit', when: '공격대 편집에 처음 들어왔을 때',
    pages: [
      { text: '기물마다 장수를 한 명씩 세웁니다.\nKing이 쓰러지면 그 판은 집니다.' },
      { text: 'King을 맡을 장수를 고르십시오.\n[부대원 지정]을 누르십시오.', spot: '[data-action="pickOfficer"][data-row="0"]' },
    ], next: '첫 줄 [부대원 지정]을 누른다', note: '지금 글의 [선택] 단추는 [부대원 지정]으로 이름이 바뀌었습니다.' });
  let id = await openPick(0);
  await stop({ id: '3-04', scene: S3, screen: `${EDIT} › 장수 고르기`, title: '장수 고르기', who: 'army', status: 'new', when: '장수 고르기 판이 처음 열렸을 때',
    pages: [{ text: '장수를 누르면 능력이 보입니다.\n마음에 들면 [선택하기]로\n세우십시오.', spot: `[data-modal="officerPick"] .ofc-row[data-officer="${id}"]` }],
    next: '장수를 누르고 → 장수 상세의 [선택하기]', note: '제가 덧붙인 걸음입니다. 지금은 이 판에서 아무 말이 없습니다.' }, 2_000);
  await take(id);
  await stop({ id: '3-05', scene: S3, screen: EDIT, title: 'Rock 세우기', who: 'army', status: 'edit', when: 'King을 세운 뒤',
    pages: [{ text: '다음은 Rock입니다. 멀리까지\n곧게 나아가는 기물입니다.', spot: '[data-action="pickOfficer"][data-row="1"]' }], next: '둘째 줄 [부대원 지정]' });
  await take(await openPick(1));
  await stop({ id: '3-06', scene: S3, screen: EDIT, title: 'Queen 세우기 · 기물 바꾸기', who: 'army', status: 'edit', when: 'Rock을 세운 뒤',
    pages: [
      { text: '셋째 자리는 Queen입니다.\n이 단추를 누르면 다른 기물로\n바꿀 수 있습니다.', spot: '[data-action="swapPiece"][data-field="piece-2"]' },
      { text: '자리를 정하셨으면\n장수를 고르십시오.', spot: '[data-action="pickOfficer"][data-row="2"]' },
    ], next: '셋째 줄 [부대원 지정]' });
  await take(await openPick(2));
  const nowDeploy = await drain();
  await stop({ id: '3-07', scene: S3, screen: EDIT, title: '나머지 두 자리 · 저장', who: 'army', status: 'edit', when: '세 명을 세운 뒤', now: nowDeploy,
    pages: [
      { text: '세 명이면 싸울 수 있습니다.\n남은 두 자리까지 채우시면\n더 든든합니다.', spot: '[data-action="pickOfficer"][data-row="3"]' },
      { text: '다 되셨으면 [부대 배치하기]를\n누르십시오.', spot: '[data-action="saveSquad"]' },
    ], next: '(두 자리를 더 채우고) [부대 배치하기]를 누른다', note: '새 계정은 다섯 판을 마치면 장수가 딱 열 명이라 공격대 다섯 · 수성군 다섯이 꼭 맞습니다.' });
  await take(await openPick(3));
  await take(await openPick(4));
  await click('[data-action="saveSquad"]');
  await page.waitForSelector('[data-modal="saveAsk"]');
  await stop({ id: '3-08', scene: S3, screen: `${EDIT} › 저장 물음`, title: '배치로 넘어가기', who: 'army', status: 'new', when: '[부대 배치하기]를 처음 눌렀을 때',
    pages: [{ text: '장수가 설 자리도 직접\n정해 보시지요.\n[확인]을 누르십시오.', spot: '[data-action="saveToDeploy"]' }], next: '[확인]을 누른다', note: '첫 편성 동안 [생략(기본 배치)]은 지금도 꺼져 있습니다. 말만 덧붙입니다.' }, 2_000);
  await click('[data-action="saveToDeploy"]');
  const DEP = '병영 › 부대 관리 › 부대 배치(공격대)';
  const n1 = await drain();
  await stop({ id: '3-09', scene: S3, screen: DEP, title: '장수 옮겨 보기', who: 'army', status: 'edit', when: '공격대 배치에 처음 들어왔을 때', now: n1,
    pages: [
      { text: '전투가 열릴 때 장수가\n설 자리를 정하는 곳입니다.' },
      { text: '장수를 누르고 설 칸을 누르면\n그 자리로 옮깁니다.\n먼저 King을 눌러 보십시오.', spot: '.sqb-cell[data-team="ours"][data-piece="King"]' },
    ], next: 'King을 누른다', note: '지금 안내에는 흠이 있습니다. 다섯 명이면 King이 이미 가운데(M13)에 서 있는데도 「왼쪽에 섰으니 가운데로 옮기자」고 말하고, 단검은 왼쪽 칸(H13)을 가리켜 King을 가운데에서 빼내게 합니다. 그래서 자리 바꾸기 걸음을 빼고, 어디든 원하는 칸에 세워 보게 했습니다.' });
  console.log('배치 미션이 가리키는 곳:', await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.scr-squad-deploy [data-mission], .scr-squad-deploy [data-guide-cue]')].map((e) => `${e.className} ${e.dataset['piece'] ?? ''}`)));
  await page.evaluate(() => { (window as unknown as { __walkSwapDone: boolean }).__walkSwapDone = true; });
  const KING = '.sqb-cell[data-team="ours"][data-piece="King"]';
  await page.click(KING);
  await page.waitForTimeout(600);
  const n1b = await drain(4_000);
  await stop({ id: '3-09b', scene: S3, screen: DEP, title: '설 칸 고르기', who: 'army', status: 'edit', when: 'King을 눌렀을 때', now: n1b,
    pages: [{ text: '푸른 칸이 우리 구역입니다.\n설 칸을 누르십시오. 제자리를\n누르시면 그대로 섭니다.', spot: KING }],
    next: '칸을 누른다', note: '지금 글은 「King을 누르면 움직일 칸이 보인다」인데, 실제로는 King을 누르고 설 칸까지 눌러야 보입니다(세 번 눌러 옮기기로 바뀌었습니다).' });
  await page.click(KING);
  await page.waitForTimeout(600);
  const n2 = await drain(6_000);
  // 안내를 넘기는 누름이 이동 범위를 끈다 — 다시 세워 되살린다
  for (let i = 0; i < 4 && !(await page.$('.sqb-cell.range')); i++) { await page.click(KING); await page.waitForTimeout(500); }
  await stop({ id: '3-10', scene: S3, screen: DEP, title: '적의 자리 · 군량고 · 배치 완료', who: 'army', status: 'edit', when: 'King을 세운 뒤', now: n2,
    pages: [
      { text: '빛나는 칸이 King이\n움직일 수 있는 칸입니다.\nKing은 뒤에서 지키는 편이 좋습니다.', spot: '.sqb-cell.range' },
      { text: '위쪽 글자는 적이 처음 서는 자리를\n보여 주는 본보기입니다.', spot: '.sqb-cell[data-team="enemy"]' },
      { text: '맨 끝 가운데는 우리 군량고입니다.\n적이 들어와 멈추면 집니다.', spot: '.sqb-cell[data-depot="ours"]' },
      { text: '자리가 정해지면\n[배치 완료]를 누르십시오.', spot: '[data-action="deploySave"]' },
    ], next: '[배치 완료]를 누른다', note: '지금 마지막 장은 없어진 [저장 및 뒤로가기] 단추를 누르라고 합니다.' });
  await click('[data-action="deploySave"]');
  if (await page.$('[data-action="deployDefaultOk"]')) await click('[data-action="deployDefaultOk"]');
  await page.waitForSelector('[data-screen="squads"]');
  await page.waitForTimeout(900);
  await stop({ id: '3-11', scene: S3, screen: '병영 › 부대 관리', title: '이번에는 수성군', who: 'army', status: 'new', when: '공격대를 저장하고 돌아왔을 때',
    pages: [{ text: '공격대가 섰습니다!\n이번에는 우리 성을 지킬\n수성군입니다.', spot: '[data-action="fill"][data-role="defense"]' }], next: '[수성군 관리]를 누른다', note: '지금은 공격대를 마친 뒤 수성군으로 이끄는 말이 없습니다. 수성군이 없으면 [출진하기]가 켜지지 않습니다.' }, 2_500);
  await click('[data-action="fill"][data-role="defense"]');
  await page.waitForSelector('[data-screen="squadEdit"]');
  const EDIT2 = '병영 › 부대 관리 › 부대 편집(수성군)';
  await stop({ id: '3-12', scene: S3, screen: EDIT2, title: '수성군 세우기', who: 'army', status: 'new', when: '수성군 편집에 처음 들어왔을 때',
    pages: [
      { text: '수성군은 주공께서 안 계실 때도\n스스로 성을 지킵니다.' },
      { text: '공격대에 선 장수를 고르시면\n공격대에서 빠집니다.\n쉬는 장수를 세우십시오.', spot: '[data-action="pickOfficer"][data-row="0"]' },
      { text: '수성군은 아이템을 들지 않습니다.\n다 세우셨으면\n[부대 배치하기]를 누르십시오.', spot: '[data-action="saveSquad"]' },
    ], next: '장수를 세우고 [부대 배치하기]' }, 2_500);
  for (let r = 0; r < 5; r++) {
    id = await openPick(r);
    await take(id);
  }
  await click('[data-action="saveSquad"]');
  await click('[data-modal="saveAsk"] [data-action="saveToDeploy"]');
  await page.waitForTimeout(600);
  await stop({ id: '3-13', scene: S3, screen: '병영 › 부대 관리 › 부대 배치(수성군)', title: '성채 지키기', who: 'army', status: 'new', when: '수성군 배치에 처음 들어왔을 때',
    pages: [
      { text: '수성군의 배치입니다.\n가운데 성채 안에 있으면\n체력이 조금씩 회복됩니다.' },
      { text: '적을 모두 물리치거나 60일을\n버티면 우리가 이깁니다.' },
      { text: '자리가 정해지면\n[수비 방침 설정]을 누르십시오.', spot: '[data-action="deploySave"]' },
    ], next: '[수비 방침 설정]을 누른다' }, 2_500);
  await click('[data-action="deploySave"]');
  if (await page.$('[data-action="deployDefaultOk"]')) await click('[data-action="deployDefaultOk"]');
  await page.waitForSelector('[data-modal="policyAsk"]');
  await stop({ id: '3-14', scene: S3, screen: `${EDIT2} › 방침 물음`, title: '방침으로 넘어가기', who: 'army', status: 'new', when: '수성군 배치를 마쳤을 때',
    pages: [{ text: '어떻게 싸울지도 정해 두시지요.\n[확인]을 누르십시오.', spot: '[data-action="policyOpen"]' }], next: '[확인]을 누른다', note: '지금은 첫 저장에서 [생략(기본 방침)]도 눌립니다. 안내하는 동안에는 막는 편이 좋습니다.' }, 2_000);
  await click('[data-action="policyOpen"]');
  await page.waitForSelector('[data-screen="garrisonPolicy"]');
  const POL = '병영 › 부대 관리 › 수성군 설정';
  const st = (choice: string): string => `.gpl-body [data-action="stance"][data-choice="${choice}"]`;
  const who = (piece: string): string => `[data-action="policyWho"][data-piece="${piece}"]`;
  await stop({ id: '3-15', scene: S3, screen: POL, title: 'King은 수성', who: 'army', status: 'edit', when: '수성군 설정에 처음 들어왔을 때',
    pages: [
      { text: '수성군은 여기서 정한 방침대로\n스스로 싸웁니다.' },
      { text: 'King은 [수성]이 좋습니다.\n성채를 떠나지 않고 지킵니다.', spot: st('hold') },
    ], next: 'King의 [수성]을 누른다(이미 골라져 있다)', note: '화면 이름 「수비군 설정」도 「수성군 설정」으로 바꿉니다(그림은 바꾸기 전).' });
  const STEP: [string, string, string, string][] = [
    ['Rock', 'occupy', '점령', 'Rock은 [점령]입니다.\n적의 군량고를 노립니다.'],
    ['Queen', 'advance', '진군', 'Queen은 [진군]입니다.\n적 King에게 나아가며\n마주친 적을 물리칩니다.'],
    ['Bishop', 'advance', '진군', 'Bishop도 [진군]입니다.\nQueen과 함께 나아갑니다.'],
    ['Knight', 'occupy', '점령', 'Knight는 [점령]입니다.\nRock과 함께 군량고를 노립니다.'],
  ];
  let sn = 16;
  for (const [piece, choice, ko, text] of STEP) {
    await click(who(piece));
    await stop({ id: `3-${sn}`, scene: S3, screen: POL, title: `${piece}${piece === 'Knight' ? '는' : '은'} ${ko}`, who: 'army', status: 'new', when: `수성군에 ${piece}${piece === 'Knight' ? '가' : '이'} 있을 때 — 앞 기물을 정한 다음`,
      pages: [{ text, spot: st(choice) }], next: `${piece} 카드가 저절로 골라지고 → [${ko}]을 누른다` }, 1_200);
    sn++;
    await click(st(choice));
  }
  const nSave = await drain(2_000);
  await stop({ id: '3-20', scene: S3, screen: POL, title: '책략 · 고유기술은 기본대로 · 저장', who: 'army', status: 'edit', when: '마지막 기물의 행동까지 정했을 때', now: nSave,
    pages: [
      { text: '꺾쇠로 넘기면 책략과 고유기술의\n방침도 정할 수 있습니다.\n두시면 기본대로 씁니다.', spot: '[data-action="policyTurnNext"]' },
      { text: '[저장]을 눌러 마무리하십시오.', spot: '[data-action="savePolicy"]' },
    ], next: '[저장]을 누른다', note: 'Pawn이 있으면 이 앞에 「Pawn은 [암살]입니다. 빈틈으로 적 King만 노립니다.」 한 걸음이 더 섭니다(이번 화면에는 Pawn이 없어 그림이 없습니다).' });
  await click('[data-action="savePolicy"]');
  await page.waitForSelector('[data-screen="squads"]');
  await page.waitForTimeout(1_200);
  await stop({ id: '3-21', scene: S3, screen: '병영 › 부대 관리', title: '출진하기', who: 'army', status: 'new', when: '두 부대가 모두 섰을 때',
    pages: [{ text: '두 부대가 모두 섰습니다!\n이제 싸우러 가시지요.\n[출진하기]를 누르십시오.', spot: '[data-action="march"]' }], next: '[출진하기]를 누른다', note: '지금은 병영 첫 화면으로 돌아가야 「출진할 수 있다」는 말이 섭니다. 그 글도 옛 3인팀 · 5인팀을 말합니다.' }, 2_500);
  await click('[data-action="march"]');
  await page.waitForSelector('[data-action="openFoe"]', { timeout: 30_000 }).catch(() => problems.push('출정 지도에 상대가 없다'));
  await page.waitForTimeout(2_000);
  // AI 상대 중 우리(약 800)와 전투력이 가장 가까운 쪽 — 사람이면 단추가 [선전포고]다
  const foeId = await page.$$eval('[data-action="openFoe"][data-ai="1"]:not([disabled])', (els) => els.map((e) => (e as HTMLElement).dataset)
    .sort((a, b) => Math.abs(Number(a['power']) - 800) - Math.abs(Number(b['power']) - 800))[0]?.['target'] ?? '');
  const FOE = `[data-action="openFoe"][data-target="${foeId}"]`;
  await stop({ id: '3-22', scene: S3, screen: '병영 › 출정하기', title: '온라인 전투 — 상대 고르기', who: 'army', status: 'edit', when: '출정하기에 처음 들어왔을 때',
    pages: [
      { text: '온라인 전투입니다.\n지도의 표시 하나가\n상대 도시 하나입니다.' },
      { text: '수는 상대의 전투력입니다.\n우리와 비슷한 상대를\n눌러 보십시오.', spot: FOE },
    ], next: '상대를 누른다', note: '꺾쇠를 넘기면 나오는 오프라인 전투(공성전)는 여기서 말하지 않고, 그 쪽을 처음 넘겼을 때 따로 말하는 편이 좋습니다(시나리오 4~6).' }, 5_000);
  await click(FOE);
  await page.waitForSelector('[data-modal="foe"]');
  await page.waitForTimeout(900);
  await stop({ id: '3-23', scene: S3, screen: '병영 › 출정하기 › 상대 살피기', title: '첫 전투 걸기', who: 'army', status: 'new', when: '상대를 처음 눌렀을 때',
    pages: [
      { text: '상대의 장수와 보상을 살피십시오.' },
      { text: '[전투]를 누르면 군량을 내고\n싸움이 시작됩니다. 건투를 빕니다!', spot: '[data-action="foeReady"], [data-action="declare"]' },
    ], next: '[전투]를 누른다 → 첫 대전', note: '상대가 사람이면 단추가 [선전포고]입니다. 그때 둘째 장은 「[선전포고]를 보내면 상대가 받아들일 때 싸움이 시작됩니다.」로 바뀝니다.' }, 2_000);
  await click('[data-action="foeClose"]');

  // ════════ 시나리오 3-2 ════════
  await toCity();
  await drain(1_500);
  await place('barracks');
  const nB = await drain(3_500);
  await click('[data-action="tutorial"]');
  await stop({ id: '3-31', scene: '3-2', screen: '병영 › 튜토리얼', title: '꺾쇠로 기본 ↔ S급', who: 'army', status: 'new', when: '다섯 판을 마친 뒤 튜토리얼 목록에 다시 들어왔을 때 · 또는 병영에서 바로 S급 판을 하고 목록으로 돌아왔을 때(둘 중 먼저 온 쪽에서 한 번)', now: nB,
    pages: [
      { text: '꺾쇠가 열렸습니다. 누르시면\n기본 튜토리얼과 S급 장수\n튜토리얼을 오갈 수 있습니다.', spot: '.tut-list [data-action="nextPage"]:not([disabled]), .tut-list [data-action="prevPage"]:not([disabled])' },
      { text: 'S급 판을 처음 마치시면\n그 장수의 카드를 한 장 얻습니다.' },
    ], next: '꺾쇠를 넘겨 본다(안 눌러도 된다)', note: '왼쪽 「지금」 칸은 병영 첫 화면에서 서는 안내입니다. 그 글은 없어진 「S급 갈래」를 가리킵니다.' }, 1_500);

  // 첫 전투 결과 — 로그인 없이 보는 통로
  await page.goto(`${BASE}/?result=win`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(3_500);
  for (let i = 0; i < 12 && !(await page.$('.brs-beat:not([data-wait]) [data-field="rewards"]')); i++) {
    await page.evaluate(() => { (document.querySelector<HTMLElement>('.brs-gacha [data-action]') ?? document.querySelector<HTMLElement>('[data-action="next"]'))?.click(); });
    await page.waitForTimeout(1_200);
  }
  await page.waitForTimeout(1_500);
  await stop({ id: '3-24', scene: S3, screen: '전투 결과', title: '첫 전투를 마쳤다', who: 'army', status: 'edit', when: '첫 대전의 결과 두루마리에서',
    now: [{ id: 'result.first', lines: [
      { text: '수고하셨습니다, 주공.\n싸움이 끝나면 장수 카드와 군량을,\n이기시면 증축 자재까지 얻습니다.', spot: 'rewards', lit: true },
      { text: '카드와 자재가 모이면\n도시를 증축할 수 있습니다.', spot: null, lit: false }] }],
    pages: [
      { text: '수고하셨습니다, 주공!\n장수 카드는 그 장수를 키우고,\n자재는 도시를 키웁니다.', spot: '[data-field="rewards"]' },
    ], next: '화면을 눌러 넘긴다', note: '제가 덧붙인 걸음입니다(지금도 있는 안내라 함께 고칩니다). 그림은 결과 화면 견본입니다. 질 때도 서므로 「이기셨습니다」라고 쓰지 않았습니다.' }, 500);
  for (let i = 0; i < 12 && !(await page.isVisible('[data-action="home"]')); i++) {
    await page.evaluate(() => document.querySelector<HTMLElement>('[data-action="next"]')?.click());
    await page.waitForTimeout(1_200);
  }
  await page.waitForTimeout(1_000);
  await stop({ id: '3-25', scene: S3, screen: '전투 결과 › 전과', title: '도시로 돌아가기', who: 'army', status: 'new', when: '결과의 마지막 장이 펼쳐졌을 때',
    pages: [{ text: '[도시로]를 눌러 돌아가시지요.\n이제부터는 뜻대로 하십시오.', spot: '[data-action="home"]' }], next: '[도시로] → 이겼으면 3-26, 졌으면 여기서 이끌기를 끝낸다', note: '졌을 때는 뜻대로 하시게 두고, 첫 승리를 거둔 뒤 메인 화면에서 3-26이 섭니다.' }, 500);

  // 첫 승리 선물 — 이긴 것으로 적고 메인으로 (자재만 남은 상태)
  const won = (await getProfile(u.uid))!;
  console.log('다섯 판 뒤 자재', won.materials, JSON.stringify(upgradeChecklist({ ...won, battleWins: 1, materials: won.materials + 5 })?.checks));
  await saveProfileTrusted(u.uid, { ...won, battleWins: 1 } as PlayerProfile);
  await page.goto(`${BASE}/?guide=1`, { waitUntil: 'networkidle' });
  await reenter(page);
  await page.waitForTimeout(800);
  await stop({ id: '3-26', scene: S3, screen: '메인 화면', title: '첫 승리 선물 — 건축 자재 5', who: 'steward', status: 'new', when: '첫 승리를 거두어 자재 말고는 Lv2 증축 요건(장수 10 · 승리 1)을 다 채우고 메인 화면에 왔을 때',
    pages: [
      { text: '주공! 첫 승리를 감축드립니다.\n축하의 뜻으로 건축 자재 5개를\n올리겠습니다.' },
      { text: '이로써 도시를 증축할 채비가\n모두 갖추어졌습니다.\n궁궐로 가시지요.', spot: '.city-hot[data-place="palace"]' },
    ], next: '[궁궐]을 누른다 → 첫 증축(시나리오 4)', note: '첫째 장을 ✔로 닫으면 화면 가운데에 「건축 자재 +5」 축하 판이 뜨고, 그 판을 닫으면 둘째 장이 섭니다. 우편함을 거치지 않고 그 자리에서 드립니다(새로 만들 기능, 계정마다 한 번). 다섯 판에서 모은 자재 5에 선물 5를 더해 10/10이 되므로 곧바로 Lv2로 증축할 수 있습니다.' });
} catch (e) {
  console.error(`✗ ${e instanceof Error ? e.stack : e}`);
  const pg = browser.contexts()[0]?.pages()[0];
  await pg?.screenshot({ path: join(OUT, 'stuck.png') }).catch(() => {});
  code = 1;
} finally {
  console.log(problems.length ? `⚠ ${problems.length}건\n${problems.join('\n')}` : '문제 없음');
  await browser.close();
  await cleanupUsers();
  await pool.end().catch(() => {});
}
process.exit(code);
