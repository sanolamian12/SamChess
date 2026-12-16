/**
 * 전투 화면의 팝업 모음 — 전투에서 뜨는 창을 하나씩 실제로 띄워 찍고 HTML 한 장으로 묶는다 (2026-12-16 기획자).
 *
 *   npm run board:battlePopups                     # 전부 → Design/전투팝업_모음.html
 *   npm run board:battlePopups -- --only B         # 번호가 B로 시작하는 것만 찍고 나머지는 앞서 찍은 것을 쓴다
 *   npm run board:battlePopups -- --url http://localhost:5173
 *
 * 개발 서버(5173)만 있으면 된다 — 데모 판 · 튜토리얼 데모 · 결과 데모라 로그인 · DB를 안 쓴다.
 * 크기는 최소사양(iPhone 15 세로). 드문 상태(고육지책 물음 · 상대 둘 이상 등)는 판의 값을 잠깐 바꿔 띄운다 — 카드에 「상태를 만들어 띄움」이라 적는다.
 * 전투에 새 팝업을 더하면 여기 `SHOTS`에도 한 줄 더한다.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import type { Page } from 'playwright';
import { MIN_SPEC, MIN_SPEC_PORTRAIT } from './minSpec.ts';

const argv = process.argv.slice(2);
const flag = (name: string, fallback: string): string => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] ? argv[i + 1]! : fallback;
};
const BASE = flag('url', 'http://localhost:5173');
const ONLY = flag('only', '');
const OUT = flag('out', 'Design/전투팝업_모음.html');
const TMP = join(tmpdir(), 'samchess-battle-popups');
mkdirSync(TMP, { recursive: true });

interface Shot {
  id: string;
  title: string;
  /** 언제 뜨는가 */
  when: string;
  /** 데모로는 닿지 않아 판의 값을 바꿔 띄웠다 */
  forced?: boolean;
  open: (p: Page) => Promise<void>;
}

/* 씬 안을 만지는 짧은 길 — `F` 명령 흐름 · `S` 판 · `me` 지금 차례 장수 */
const inScene = (p: Page, body: string): Promise<unknown> => p.evaluate(`(() => {
  const sc = window.__battle.scene, F = sc.flow, S = sc.debugPlayback.state, me = S.units[S.activeUnit];
  const foes = Object.values(S.units).filter((u) => u.side === 'P2' && u.alive);
  const mates = Object.values(S.units).filter((u) => u.side === 'P1' && u.alive && u.id !== S.activeUnit);
  ${body}
})()`);
const demo = (p: Page, q: string): Promise<unknown> => p.goto(`${BASE}/?demo=1&${q}`, { waitUntil: 'domcontentloaded' });
const myTurn = async (p: Page, q: string): Promise<void> => {
  await demo(p, q);
  await p.waitForFunction(() => {
    const pb = (window as any).__battle?.scene?.debugPlayback;
    return pb?.phase === 'awaitingInput' && !pb.busy && !document.getElementById('wheel')!.hidden;
  }, null, { timeout: 60_000 });
};
const prep = async (p: Page, q = 'seed=3&mode=5v5&deploy=1'): Promise<void> => {
  await demo(p, q);
  await p.waitForFunction(() => {
    const s = (window as any).__battle?.scene;
    return s?.debugPlayback?.phase === 'deploying' && !s.debugDice.active && !s.debugCollectionFx && !!document.querySelector('#ctx-prep .pp-btn:not(:disabled)');
  }, null, { timeout: 60_000 });
};
const prepOpen = async (p: Page, item: string): Promise<void> => {
  for (let i = 0; i < 5 && await p.$eval('#ctx-prep', (e) => (e as HTMLElement).dataset.item) !== item; i++) {
    await p.click('#ctx-prep .pp-next');
    await p.waitForTimeout(350);
  }
  await p.click(`#ctx-prep button[data-action="${item}"]`);
  await p.waitForTimeout(1_200);   // 팝업이 다 선 뒤에 속을 누른다
};
const flow = (p: Page, view: string): Promise<unknown> => p.waitForSelector(`#ctx-flow[data-view="${view}"]`, { timeout: 8_000 });

/** 걸려 온 대결을 받는다 — 팝업에는 [거절]만 있어(10초면 저절로 시작) 기다리지 않고 의도를 낸다 */
const accept = async (p: Page): Promise<void> => {
  await p.waitForSelector('#duel[data-view="offer"]', { timeout: 30_000 });
  await inScene(p, `sc.debugPlayback.submit({ t: 'answerChallenge', accept: true });`);
};

/** 내 장수 옆에 적이 붙은 자리 — 공격 · 책략 · 대결이 다 열린다 */
const ADJ = 'duel=1&seed=2&sp=25';
const VS = (o: string): string => `${ADJ}&vs=${o},yeo-po`;
const tactic = (id: string): string => `F.press('castTactic', S, 'P1'); me.tactics.includes('${id}') || me.tactics.push('${id}'); me.mp = 5; F.pickTactic(S, 'P1', '${id}');`;

/** 결과 두루마리의 장 — 0 첫 장(승패) · 1 장수 카드 · 2 마지막 장 */
const result = async (p: Page, kind: string, stage: 0 | 1 | 2): Promise<void> => {
  await p.goto(`${BASE}/?result=${kind}&n=5`, { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('.brs-frame[data-settled="1"]');
  if (stage === 0) return;
  for (let i = 0; i < 30; i++) {
    const card = await p.$('[data-action="rewardCardsOk"]');
    if (card) {
      await p.waitForTimeout(1_500);
      if (stage === 1) return;
      await card.click();
      await p.waitForTimeout(1_500);
    } else if (await p.$('.brs-frame[data-last="1"]')) {
      await p.waitForTimeout(1_200);
      return;
    } else {
      await p.click('.brs-stage').catch(() => {});
      await p.waitForTimeout(700);
    }
  }
  throw new Error('마지막 장에 안 닿는다');
};

const SHOTS: Shot[] = [
  // ── A. 전투 준비 ──
  { id: 'A1', title: '순서', when: '전투 준비 — [순서 보기]', open: async (p) => { await prep(p); await prepOpen(p, 'order'); await p.waitForSelector('#order .pop-check', { state: 'visible' }); } },
  { id: 'A2', title: '고유기술 보기', when: '전투 준비 — [고유기술 보기]', open: async (p) => { await prep(p); await prepOpen(p, 'skills'); await p.waitForSelector('#prepskills .sk-row', { state: 'visible' }); } },
  { id: 'A3', title: '고유기술 소개', when: '고유기술 보기의 라벨 · 전투 중 장수 카드의 고유기술 그림', open: async (p) => { await prep(p); await prepOpen(p, 'skills'); await p.click('#prepskills .sk-row:not([data-off]) .sk-banner'); await p.waitForSelector('#skillpop:not(.hidden) [data-action="close"]'); } },
  { id: 'A4', title: '책략', when: '전투 준비 — [책략 확인] (척후기 있음)', open: async (p) => { await prep(p, 'seed=3&mode=5v5&deploy=1&items=cheok-hu-gi'); await prepOpen(p, 'intel'); await p.waitForSelector('#intel .intel-row', { state: 'visible' }); } },
  { id: 'A5', title: '책략 설명', when: '책략 팝업의 책략 그림을 누르면', open: async (p) => { await prep(p, 'seed=3&mode=5v5&deploy=1&items=cheok-hu-gi'); await prepOpen(p, 'intel'); await p.click('#intel .intel-tac'); await p.waitForSelector('#tip:not(.hidden)'); } },
  // ── B. 명령 ──
  { id: 'B1', title: '이동 뒤 — 되돌리기', when: '[이동]으로 칸을 누르면 묻지 않고 곧장 간다 — 끝에 [되돌리기]가 켜진다', open: async (p) => { await myTurn(p, ADJ); await inScene(p, `F.press('move', S, 'P1'); const c = sc.debugLegalMoves().find((c) => c.x !== me.pos.x || c.y !== me.pos.y); sc.debugPlayback.submit(F.pickCell(S, 'P1', c, null).intent);`); await p.waitForFunction(() => { const pb = (window as any).__battle.scene.debugPlayback; return !pb.busy && !!pb.state.activeTurn?.undo && !document.getElementById('wheel')!.hidden; }, null, { timeout: 15_000 });
    for (let i = 0; i < 10 && await p.getAttribute('#wheel', 'data-item') !== 'undoMove'; i++) { await p.click('#wheel .cw-prev'); await p.waitForTimeout(400); } } },
  { id: 'B2', title: '공격 확인', when: '[공격] → 적을 고르면', open: async (p) => { await myTurn(p, ADJ); await inScene(p, `F.press('attack', S, 'P1'); const t = F.attackTargets(S, me.id)[0]; F.pickCell(S, 'P1', S.units[t].pos, t);`); await flow(p, 'confirm'); } },
  { id: 'B3', title: '공격 — 대상 없음', when: '[공격]인데 사거리에 적이 없으면 (1.75초)', open: async (p) => { await myTurn(p, 'seed=3'); await inScene(p, `F.press('attack', S, 'P1');`); await p.waitForSelector('#nofoe:not([hidden])'); } },
  { id: 'B4', title: '책략 목록', when: '[책략] (Lv9 — 여덟 칸)', open: async (p) => { await myTurn(p, ADJ); await inScene(p, `F.press('castTactic', S, 'P1');`); await flow(p, 'list'); } },
  { id: 'B5', title: '책략 목록 — 덜 배운 장수', when: '[책략] (셋만 배움 — 나머지는 빈 칸)', forced: true, open: async (p) => { await myTurn(p, ADJ); await inScene(p, `me.tactics = me.tactics.slice(0, 3); F.press('castTactic', S, 'P1');`); await flow(p, 'list'); } },
  { id: 'B6', title: '책략 조준 — 적', when: '적에게 거는 책략을 고르면', open: async (p) => { await myTurn(p, ADJ); await inScene(p, tactic('gong-po')); await flow(p, 'aim'); } },
  { id: 'B7', title: '책략 조준 — 아군', when: '아군에게 거는 책략을 고르면', forced: true, open: async (p) => { await myTurn(p, ADJ); await inScene(p, tactic('hoe-bok')); await flow(p, 'aim'); } },
  { id: 'B8', title: '책략 조준 — 칸', when: '칸을 겨누는 책략(화계)을 고르면', forced: true, open: async (p) => { await myTurn(p, ADJ); await inScene(p, tactic('hwa-gye')); await flow(p, 'aim'); } },
  { id: 'B9', title: '책략 조준 — 대상 없음', when: '범위 안에 겨눌 장수가 없으면 (1.75초)', forced: true, open: async (p) => { await myTurn(p, ADJ); await inScene(p, `${tactic('gong-po')} F.go({ k: 'none', side: 'enemy', range: 1 });`); await p.waitForSelector('#nofoe:not([hidden])'); } },
  { id: 'B10', title: '책략 확인 — 장수', when: '책략의 대상을 고르면 (성공 확률)', open: async (p) => { await myTurn(p, ADJ); await inScene(p, `${tactic('gong-po')} F.pickUnit(F.step.targets[0]);`); await flow(p, 'confirm'); } },
  { id: 'B11', title: '책략 확인 — 칸', when: '책략의 칸을 고르면', forced: true, open: async (p) => { await myTurn(p, ADJ); await inScene(p, `${tactic('hwa-gye')} F.pickCell(S, 'P1', F.step.targets.find((c) => c.x === me.pos.x && c.y === me.pos.y + 2) ?? F.step.targets[0], null);`); await flow(p, 'confirm'); } },
  { id: 'B13', title: '아이템 조준', when: '대상이 있는 아이템(폭약)을 고르면', open: async (p) => { await myTurn(p, `${ADJ}&items=pok-yak`); await inScene(p, `F.press('useItem', S, 'P1');`); await flow(p, 'aim'); } },
  { id: 'B14', title: '아이템 확인 — 장수', when: '아이템의 대상을 고르면', open: async (p) => { await myTurn(p, `${ADJ}&items=pok-yak`); await inScene(p, `F.press('useItem', S, 'P1'); F.pickUnit(F.step.targets[0]);`); await flow(p, 'confirm'); } },
  { id: 'B15', title: '아이템 확인', when: '대상 없이 쓰는 아이템(영기)을 고르면', open: async (p) => { await myTurn(p, 'duel=1&seed=2&sp=1&items=yeong-gi'); await inScene(p, `F.press('useItem', S, 'P1');`); await flow(p, 'confirm'); } },
  { id: 'B16', title: '고유기술 조준', when: '대상이 있는 고유기술을 쓰면', open: async (p) => { await myTurn(p, VS('sa-ma-ui')); await inScene(p, `F.useUnique(S, 'P1');`); await flow(p, 'aim'); } },
  { id: 'B17', title: '고유기술 확인', when: '고유기술의 대상을 고르면', open: async (p) => { await myTurn(p, VS('sa-ma-ui')); await inScene(p, `F.useUnique(S, 'P1'); const t = F.step.targets[0]; typeof t === 'string' ? F.pickUnit(t) : F.pickCell(S, 'P1', t, null);`); await flow(p, 'confirm'); } },
  { id: 'B18', title: '명상 확인', when: '[명상]', forced: true, open: async (p) => { await myTurn(p, ADJ); await inScene(p, `me.mp = 0; F.press('meditate', S, 'P1');`); await flow(p, 'confirm'); } },
  { id: 'B19', title: '대기 확인', when: '[대기]', open: async (p) => { await myTurn(p, ADJ); await inScene(p, `F.press('endTurn', S, 'P1');`); await flow(p, 'confirm'); } },
  { id: 'B20', title: '고육지책 물음', when: '주유가 「고육지책」을 쓴 뒤 — 주유의 차례마다', forced: true, open: async (p) => { await myTurn(p, VS('ju-yu')); await inScene(p, `me.statuses.push({ status: 'bitterBond', expiresAt: S.time + 2000, sourceUnit: mates[0].id }); F.go({ k: 'menu' });`); await flow(p, 'ask'); } },
  // ── C. 일기토 · 설전 ──
  { id: 'C1', title: '일기토 신청 확인', when: '[일기토]', open: async (p) => { await myTurn(p, `duel=1&seed=2&vs=gwan-u,yeo-po`); await inScene(p, `F.startChallenge(S, 'P1', 'duel');`); await flow(p, 'confirm'); } },
  { id: 'C2', title: '설전 신청 확인', when: '[설전]', open: async (p) => { await myTurn(p, 'duel=1&kind=debate&seed=2'); await inScene(p, `F.startChallenge(S, 'P1', 'debate');`); await flow(p, 'confirm'); } },
  { id: 'C3', title: '상대 고르기', when: '붙어 있는 적이 둘 이상일 때', forced: true, open: async (p) => { await myTurn(p, 'duel=1&seed=2'); await inScene(p, `const o = foes.filter((u) => Math.abs(u.pos.x - me.pos.x) + Math.abs(u.pos.y - me.pos.y) !== 1)[0]; o.pos = { x: me.pos.x - 1, y: me.pos.y }; F.startChallenge(S, 'P1', 'duel');`); await flow(p, 'challenge'); } },
  { id: 'C4', title: '상대의 답을 기다림', when: '내가 신청한 뒤', open: async (p) => { await myTurn(p, 'duel=1&seed=2&vs=gwan-u,yeo-po&slowAnswer=9000'); await inScene(p, `F.startChallenge(S, 'P1', 'duel');`); await p.click('#ctx-flow button[data-action="commit"]'); await p.waitForSelector('#duel[data-view="wait"]'); } },
  { id: 'C5', title: '일기토를 받음', when: '적이 일기토를 걸어 오면', open: async (p) => { await demo(p, 'duel=2&seed=2'); await p.waitForSelector('#duel[data-view="offer"]', { timeout: 30_000 }); } },
  { id: 'C6', title: '설전을 받음', when: '적이 설전을 걸어 오면', open: async (p) => { await demo(p, 'duel=2&kind=debate&seed=2'); await p.waitForSelector('#duel[data-view="offer"]', { timeout: 30_000 }); } },
  { id: 'C7', title: '일기토 — 패 고르기', when: '일기토 합 (카운트)', open: async (p) => { await demo(p, 'duel=2&seed=2'); await accept(p); await p.waitForFunction(() => /\d/.test(document.querySelector('#duel .dl-count')?.textContent ?? ''), null, { timeout: 30_000 }); } },
  { id: 'C8', title: '일기토 — 공개', when: '카운트가 끝나면', open: async (p) => { await demo(p, 'duel=2&seed=2'); await accept(p); await p.waitForSelector('#duel .dl-reveal', { timeout: 40_000 }); await p.waitForTimeout(500); } },
  { id: 'C9', title: '설전 — 패 고르기', when: '설전 합 (카운트)', open: async (p) => { await demo(p, 'duel=2&kind=debate&seed=2'); await accept(p); await p.waitForFunction(() => /\d/.test(document.querySelector('#duel .dl-count')?.textContent ?? ''), null, { timeout: 30_000 }); } },
  { id: 'C10', title: '대결 끝', when: '승패가 나면 (도망쳐 진 모습)', open: async (p) => { await demo(p, 'duel=2&seed=2'); await accept(p); await p.click('#duel button[data-action="flee"]:not([disabled])', { timeout: 20_000 }); await p.waitForSelector('#duel .dl-end', { timeout: 8_000 }); await p.waitForTimeout(500); } },
  // ── D. 정보 ──
  { id: 'D1', title: '장수 정보 — 아군', when: '판에서 아군을 누르면', open: async (p) => { await myTurn(p, 'seed=3&mode=5v5&status=1'); await inScene(p, `sc.selectUnit(mates[0].id);`); await p.waitForSelector('#unitpop:not(.hidden)'); } },
  { id: 'D2', title: '장수 정보 — 적', when: '판에서 적을 누르면', open: async (p) => { await myTurn(p, 'seed=3&mode=5v5'); await inScene(p, `sc.selectUnit(foes[0].id);`); await p.waitForSelector('#unitpop:not(.hidden)'); } },
  { id: 'D3', title: '상태 설명', when: '장수 정보 · 카드의 버프/디버프 그림을 누르면', forced: true, open: async (p) => { await myTurn(p, 'seed=3&mode=5v5'); await inScene(p, `sc.tip.show('counterattack', '');`); await p.waitForSelector('#tip:not(.hidden)'); } },
  { id: 'D4', title: '군량고 설명', when: '빈 군량고 칸을 누르면', forced: true, open: async (p) => { await myTurn(p, 'seed=3&mode=5v5'); await p.evaluate(async () => { const at = (f: string) => import(f); const { t } = await at('/src/i18n/index.ts'); const { armyName } = await at('/src/i18n/engineLabel.ts'); (window as any).__battle.scene.tip.showRaw('skill', t('battle.supply.name', { army: armyName('P2') }), t('battle.supply.P2.win')); }); await p.waitForSelector('#tip:not(.hidden)'); } },
  { id: 'D5', title: '컬렉션 — 이 장수', when: '장수 카드의 컬렉션 인장을 누르면', open: async (p) => { await myTurn(p, 'seed=1&mode=5v5&collections=1'); await p.click('#ctx-card .cb-fx'); await p.waitForSelector('.cfx-pop-x', { state: 'visible' }); } },
  { id: 'D6', title: '컬렉션 — 우리 편 전부', when: '위 정보 줄의 컬렉션 덱을 누르면', open: async (p) => { await myTurn(p, 'seed=1&mode=5v5&collections=1'); await p.click('.cfx-deck[data-side="P1"]'); await p.waitForSelector('.cfx-pop-x', { state: 'visible' }); } },
  { id: 'D7', title: '전투 기록', when: '왼쪽 위 메시지의 [...]', open: async (p) => { await myTurn(p, 'seed=3&mode=3v3'); await p.waitForFunction(() => { const b = document.querySelector('#log .log-more'); return !!b && !b.classList.contains('hidden'); }, null, { timeout: 20_000 }); await p.click('#log .log-more'); await p.waitForSelector('#history:not(.hidden)'); } },
  { id: 'D8', title: '항복 물음', when: '오른쪽 위 [나가기]', open: async (p) => { await myTurn(p, 'seed=3'); await p.click('#bexit'); await p.waitForSelector('[data-modal="surrender"]'); } },
  { id: 'D9', title: '설정', when: '오른쪽 위 기어', open: async (p) => { await myTurn(p, 'seed=3'); await p.click('#bhead .gear'); await p.waitForSelector('[data-modal="settings"]'); } },
  // ── E. 판을 덮는 연출 ──
  { id: 'E1', title: '고유기술 발동', when: '누가 고유기술을 쓰면 (죽간)', open: async (p) => { await myTurn(p, VS('sa-ma-ui')); await inScene(p, `F.useUnique(S, 'P1'); const t = F.step.targets[0]; typeof t === 'string' ? F.pickUnit(t) : F.pickCell(S, 'P1', t, null);`); await p.click('#ctx-flow button[data-action="commit"]'); await p.waitForTimeout(7_600); } },
  { id: 'E2', title: '컬렉션 발동', when: '전투가 열릴 때 완성한 컬렉션이 있으면', open: async (p) => { await demo(p, 'seed=1&mode=5v5&deploy=1&collections=1'); await p.waitForFunction(() => document.getElementById('cfx')?.dataset.active === 'on', null, { timeout: 30_000 }); await p.waitForTimeout(2_600); } },
  { id: 'E3', title: '순서 주사위', when: '전투가 열릴 때 빠르기가 같은 장수가 있으면', open: async (p) => { await demo(p, 'seed=3&mode=5v5&deploy=1&dice=1'); await p.waitForFunction(() => (window as any).__battle?.scene?.debugDice?.active === true, null, { timeout: 30_000 }); await p.waitForTimeout(700); } },
  // ── F. 튜토리얼 ──
  { id: 'F1', title: '튜토리얼 안내', when: '전투 기초 튜토리얼의 안내', open: async (p) => { await p.goto(`${BASE}/?tutorial=basic-1`, { waitUntil: 'domcontentloaded' }); await p.waitForSelector('[data-modal="tutorialGuide"]', { timeout: 40_000 }); await p.waitForTimeout(1_500); } },
  { id: 'F2', title: '인물의 대사', when: 'S급 튜토리얼의 대사', open: async (p) => { await p.goto(`${BASE}/?tutorial=s-jo-jo`, { waitUntil: 'domcontentloaded' }); for (let i = 0; i < 12; i++) { await p.waitForSelector('[data-modal="tutorialGuide"]', { timeout: 40_000 }); await p.waitForTimeout(700); if (await p.$('.tut-say')) return; await p.click('[data-action="tutorialNext"]'); } } },
  { id: 'F3', title: '튜토리얼 나가기 물음', when: '튜토리얼에서 [나가기]', forced: true, open: async (p) => { await p.goto(`${BASE}/?tutorial=basic-1`, { waitUntil: 'domcontentloaded' }); await p.waitForSelector('[data-modal="tutorialGuide"]', { timeout: 40_000 }); await inScene(p, `sc.info.openAsk();`); await p.waitForSelector('[data-modal="surrender"]'); await p.evaluate(() => { document.querySelectorAll<HTMLElement>('[data-modal="tutorialGuide"]').forEach((e) => { e.style.display = 'none'; }); }); } },
  // ── G. 결과 ──
  ...([['win', '승리 — 사람과의 야전', 0], ['win', '승리 — 장수 카드', 1], ['win', '승리 — 전과', 2], ['siege', '승리 — 공성전', 0], ['lose', '패배', 0], ['lose', '패배 — 장수 카드', 1], ['draw', '무승부', 0],
    ['raid', '도적떼를 막아 냄', 0], ['raidLost', '도적떼에 약탈당함', 0], ['tutorial', '튜토리얼 승리', 0]] as const).map(([k, title, stage], i): Shot => (
    { id: `G${i + 1}`, title, when: ['판이 끝나면 — 첫 장', '화면을 누르면 — 카드를 받는 장', '그다음 — 마지막 장'][stage]!, open: (p) => result(p, k, stage) })),
];

const GROUPS: Record<string, string> = {
  A: '전투 준비', B: '명령 — 고르기와 확인', C: '일기토 · 설전', D: '정보 · 설정', E: '판을 덮는 연출', F: '튜토리얼', G: '결과 두루마리',
};

const browser = await chromium.launch();
const failed = new Map<string, string>();
const todo = SHOTS.filter((s) => !ONLY || ONLY.split(',').some((o) => s.id === o || (o.length === 1 && s.id.startsWith(o))));
let next = 0;
await Promise.all(Array.from({ length: 2 }, async () => {
  for (let s = todo[next++]; s; s = todo[next++]) {
    const ctx = await browser.newContext({ viewport: MIN_SPEC_PORTRAIT, deviceScaleFactor: 2 });
    const p = await ctx.newPage();
    p.setDefaultTimeout(30_000);
    try {
      await s.open(p);
      await p.waitForTimeout(900);
      console.log(`✓ ${s.id} ${s.title}`);
    } catch (e) {
      failed.set(s.id, (e as Error).message.split('\n')[0]!);
      console.log(`✗ ${s.id} ${s.title} — ${failed.get(s.id)}`);
    }
    await p.screenshot({ path: join(TMP, `${s.id}.jpg`), type: 'jpeg', quality: 82 });
    await ctx.close();
  }
}));
await browser.close();

const esc = (t: string): string => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const card = (s: Shot): string => {
  const f = join(TMP, `${s.id}.jpg`);
  if (failed.has(s.id) || !existsSync(f)) return '';
  return `<figure id="${s.id}"><button type="button" aria-label="${s.id} ${esc(s.title)} 크게 보기"><img loading="lazy" alt="${esc(s.title)}" src="data:image/jpeg;base64,${readFileSync(f).toString('base64')}"></button>
<figcaption><b><i>${s.id}</i>${esc(s.title)}</b><span>${esc(s.when)}</span>${s.forced ? '<em>상태를 만들어 띄움</em>' : ''}</figcaption></figure>`;
};
const body = Object.entries(GROUPS).map(([g, name]) => {
  const cards = SHOTS.filter((s) => s.id[0] === g).map(card).filter(Boolean);
  return cards.length ? `<section id="g${g}"><h2>${g}. ${name}</h2><div class="grid">${cards.join('\n')}</div></section>` : '';
}).join('\n');
writeFileSync(OUT, `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>전투 팝업 모음</title><style>
:root{color-scheme:dark}*{box-sizing:border-box}body{margin:0;background:#1d1b19;color:#eee7da;font:16px/1.5 "Malgun Gothic",system-ui,sans-serif}
header{padding:28px 28px 8px}h1{margin:0 0 6px;font-size:26px}header p{margin:0;color:#b9ae9c}
nav{position:sticky;top:0;z-index:2;display:flex;flex-wrap:wrap;gap:6px 18px;padding:12px 28px;background:#1d1b19;border-bottom:1px solid #3b362f}
nav a{color:#e4c27c;text-decoration:none}nav a:hover{text-decoration:underline}
section{padding:22px 28px;scroll-margin-top:56px}h2{margin:0 0 14px;font-size:20px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(270px,1fr));gap:26px 20px}
figure{margin:0;scroll-margin-top:70px}figure button{display:block;width:100%;padding:0;border:0;background:none;cursor:zoom-in}figure img{display:block;width:100%;border-radius:6px}
button:focus-visible,a:focus-visible{outline:3px solid #e4c27c;outline-offset:2px}
figcaption{padding-top:8px}figcaption b,figcaption span,figcaption em{display:block}figcaption i{font-style:normal;color:#e4c27c;margin-right:8px}figcaption span{color:#b9ae9c;font-size:14px}figcaption em{color:#8fb7a6;font-size:13px;font-style:normal}
dialog{padding:0;border:0;background:none;max-width:none;max-height:none}dialog::backdrop{background:#000d}dialog img{display:block;height:94vh;max-width:96vw;object-fit:contain;cursor:zoom-out}dialog p{margin:0;text-align:center;font-size:16px;color:#eee7da}
</style></head><body><header><h1>전투 팝업 모음</h1><p>iPhone 15 크기(${MIN_SPEC.width} × ${MIN_SPEC.height}). 그림을 누르면 크게 보이고, 크게 본 채로 ← → 로 넘깁니다.</p></header>
<nav>${Object.entries(GROUPS).map(([g, n]) => `<a href="#g${g}">${g}. ${n}</a>`).join('')}</nav>
${body}<dialog><img alt=""><p></p></dialog><script>
const d=document.querySelector('dialog'),b=d.querySelector('img'),c=d.querySelector('p'),a=[...document.querySelectorAll('figure')];let n=0;
const show=i=>{n=(i+a.length)%a.length;b.src=a[n].querySelector('img').src;c.textContent=a[n].querySelector('b').textContent.replace(/^([A-Z]\\d+)/,'$1 ')};
a.forEach((f,i)=>f.querySelector('button').onclick=()=>{show(i);d.showModal()});d.onclick=()=>d.close();
d.onkeydown=e=>{if(e.key==='ArrowRight')show(n+1);if(e.key==='ArrowLeft')show(n-1)};
</script></body></html>`);
console.log(`\n${OUT} — ${SHOTS.length - failed.size}장${failed.size ? ` · 못 찍음 ${[...failed.keys()].join(' ')}` : ''}`);
process.exit(failed.size ? 1 : 0);
