/**
 * 튜토리얼 눈 확인 — `?tutorial=basic-1|2|3|duel|debate`를 **대본대로 눌러** 끝까지 가며 장면을 찍는다 (G3, 2026-10-22).
 *
 * 로그인 · 서버가 필요 없다(`TutorialDemo` — 완료는 서버에 안 적는다). 개발 서버(5173)만 떠 있으면 된다.
 *
 *   node --experimental-strip-types tools/tutorial_ux.ts            # 셋 다
 *   node --experimental-strip-types tools/tutorial_ux.ts basic-2    # 하나만
 *   UI_LANG=en node --experimental-strip-types tools/tutorial_ux.ts basic-1   # 그 언어 화면으로 (2026-11-11, 튜토리얼 번역)
 *
 * 누를 것은 화면이 건 잠금(`scene.debugCommandLimit`)이 정한다 — 안내가 켠 명령 · 칸 · 대상 그대로다. 그래서 이 도구가
 * 끝까지 가면 「안내대로 누르면 끝난다」가 화면에서도 선다(회귀 `tutorialBattles.test.ts`는 엔진에서 같은 것을 본다).
 * 확인하는 것: 안내 창이 뜬다 · 창이 떠 있는 동안 명령 칸이 전부 꺼진다 · 닫으면 켠 명령만 켜진다 · 이동 칸이 하나뿐이다 ·
 * 마지막 판의 끝맺음 창이 뜬다. 찍은 그림은 OS 임시 폴더에 남는다. 검사는 화면 글자가 아니라 `data-*`로 건다.
 *
 * **초록 깜빡임** (2026-11-11 기본 튜토리얼부터 · S급도 2026-12-03 기획자) — 명령 하나만 켠 단계에서 이 도구가 누르는 단추 · 줄 · 칸 · 장수가 **바로 그
 * 깜빡이던 것**인지 본다(깜빡이는 단추는 언제나 하나). 처음 깜빡인 꼴마다 한 장씩 찍는다.
 */

import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import type { Page } from 'playwright';
import { BASICS_TAB, BASIC_REWARD_GRADES, S_TUTORIAL_OFFICERS, lineKey, sTutorialId, scenesOf, tutorialReady, tutorialStages } from '../packages/meta/src/index.ts';
import { apply, controllingSide, legalMovesFor, legalTargetsFor } from '../packages/rules/src/index.ts';
import { play } from '../packages/meta/test/tutorialPlay.ts';
import type { BattleState, UnitId } from '../packages/rules/src/index.ts';
import type { TutorialId } from '../packages/meta/src/index.ts';

const BASE = process.env.APP_URL ?? 'http://localhost:5173';
const LANG = process.env.UI_LANG;
const OUT = join(tmpdir(), LANG ? `samchess-tutorial-ux-${LANG}` : 'samchess-tutorial-ux');
mkdirSync(OUT, { recursive: true });
// 판이 선 S급까지 — 끝맺음 열쇠(마지막 판의 마지막 안내)는 데이터가 안다
const ALL = ['basic-1', 'basic-2', 'basic-3', 'basic-duel', 'basic-debate', ...S_TUTORIAL_OFFICERS.map(sTutorialId).filter(tutorialReady)];
const which = process.argv.slice(2).filter((a) => ALL.includes(a));
const stageHasScene = (id: string): boolean => tutorialStages(id as TutorialId).some((st) => scenesOf(st).some((sc) => sc.burn));
/** 엔진으로 대본대로 두었을 때 시간이 HP를 깎거나 채우는가 — 그러면 화면에도 아이콘 + 숫자가 떠야 한다(`tickPopup`, 2026-11-09) */
const TICK_REASONS = new Set(['dot', 'terrain:fire', 'terrain:holy']);
const stageTicks = (id: string): boolean => !id.startsWith('basic') && tutorialStages(id as TutorialId).some((st) => {
  try { return play(st).log.some((e) => e.e === 'hpChanged' && TICK_REASONS.has(e.reason) && (e.reason !== 'terrain:holy' || e.delta > 0)); } catch { return false; }
});
const lastLine = (id: string): string => lineKey(tutorialStages(id as TutorialId).at(-1)!.outro.at(-1)!);

let failed = 0;
const check = (ok: boolean, msg: string): void => {
  console.log(`${ok ? '✓' : '✗'} ${msg}`);
  if (!ok) failed++;
};

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 700, height: 1400 } });
// 화면 언어 — 게임 설정이 쓰는 그 열쇠를 페이지보다 먼저 심는다
if (LANG) await page.addInitScript((l) => { try { localStorage.setItem('samchess.lang', l); } catch { /* */ } }, LANG);
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

const settle = async (ms = 3000): Promise<void> => {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (await page.evaluate(() => (window as any).__battle?.scene?.debugCameraSettled === true)) return;
    await page.waitForTimeout(60);
  }
};

/** 격자 → 페이지 픽셀 (`smoke_ui.ts`의 `toScreen`과 같은 식) */
const clickCell = async (c: { x: number; y: number }): Promise<void> => {
  await settle();
  await expectGlow(`칸 ${c.x},${c.y}`, () => page.evaluate(([x, y]) => {
    const sc = (window as any).__battle.scene;
    const { hint, board } = sc.debugTutorialHint;
    const at = hint?.at === 'cell' ? hint.cell : hint?.at === 'unit' ? sc.currentState.units[hint.unit]?.pos : null;
    return board && !!at && at.x === x && at.y === y && document.querySelectorAll('.tut-hint').length === 0;
  }, [c.x, c.y]));
  await page.waitForTimeout(80);
  const where = () => page.evaluate(([px, py]) => {
    const scene = (window as any).__battle.scene;
    const cam = scene.cameras.main;
    const rect = (scene.game.canvas as HTMLCanvasElement).getBoundingClientRect();
    const v = cam.worldView;
    const x = rect.left + ((px! * 96 + 48 - v.x) / v.width) * rect.width;
    const y = rect.top + ((py! * 120 + 60 - v.y) / v.height) * rect.height;
    const on = document.elementFromPoint(x, y) as HTMLElement | null;
    return { x, y, under: !on ? '화면 밖' : on.tagName === 'CANVAS' ? null : `#${on.closest('[id]')?.id ?? '?'}` };
  }, [c.x, c.y]);
  let at = await where();
  const covered = at.under;
  if (covered) {
    // 칸이 미니맵 · 포커싱 단추 밑에 깔렸다 — 그대로 누르면 그 단추가 눌린다. 사람처럼 미니맵에서 그 칸을 눌러 화면을 옮긴다
    // (판을 끌면 그 눌림이 [이동] · [공격]을 물린다). 어느 판의 어느 칸이 그런지는 끝에 적는다
    coveredCells.push(`${c.x},${c.y} ← ${covered}`);
    const mini = await page.evaluate(([x, y]) => {
      const r = document.querySelector('#minimap svg')!.getBoundingClientRect();
      const b = (window as any).__battle.scene.currentState.boardSize as { x: number; y: number };
      return { x: r.left + ((x! + 0.5) / b.x) * r.width, y: r.top + ((y! + 0.5) / b.y) * r.height };
    }, [c.x, c.y]);
    await page.mouse.click(mini.x, mini.y);
    await page.waitForTimeout(300);
    at = await where();
    if (at.under) await page.screenshot({ path: join(OUT, 'stuck.png') });
    if (at.under) throw new Error(`칸 ${c.x},${c.y}이 미니맵으로 옮겨도 ${at.under}에 덮여 있다`);
  }
  await page.mouse.click(at.x, at.y);
  await page.waitForTimeout(150);
  // 미니맵을 누르면 자동 포커싱이 꺼진다 — 다시 켜 둔다(끈 채면 뒤의 카메라 검사가 엉뚱한 것을 본다)
  if (covered && await page.$('#focus .focus-toggle[data-state="manual"]')) { await page.click('#focus .focus-toggle'); await settle(); }
};
/** 판 위의 것(미니맵 · 포커싱 단추)에 가운데가 덮여 있던 칸 — `run()`이 판마다 비운다 */
const coveredCells: string[] = [];

// ── 금빛 깜빡임 (2026-11-11) — `run()`이 판마다 비운다 ──
let glowId = '';
const glowMisses: string[] = [];
const glowKinds = new Set<string>();
/** 명령 하나만 켠 단계인가 — 그때만 깜빡인다(안내 창 · 스스로 해 보는 차례 · 대본 밖은 안 깜빡인다) */
const singleStep = (): Promise<boolean> => page.evaluate(() => (window as any).__battle?.scene?.debugCommandLimit?.allow?.length === 1);
/** 누르기 직전 — 그것이 깜빡이는가. 그린 뒤 한두 프레임이 걸리므로 잠깐 기다려 본다 */
const expectGlow = async (what: string, probe: () => Promise<boolean>): Promise<void> => {
  const lit = (): Promise<{ n: number; board: boolean; at: string | null }> => page.evaluate(() => {
    const h = (window as any).__battle?.scene?.debugTutorialHint;
    return { n: document.querySelectorAll('.tut-hint').length, board: !!h?.board, at: h?.hint?.at ?? null };
  });
  if (!(await singleStep())) return;
  // 고를 칸 · 장수가 여럿이면 깜빡이지 않는 것이 규칙이다(`CommandFlow.hint` — 여포 판의 붙어 선 적 셋)
  const many = await page.evaluate(() => ((window as any).__battle?.scene?.debugChoosableCells?.() ?? []).length > 1);
  for (let i = 0; i < 12; i++) {
    const l = await lit();
    if (many && what.startsWith('칸 ') && l.n === 0 && !l.board && l.at === null) return;
    if (l.n <= 1 && await probe()) {
      if (l.at && !glowKinds.has(l.at)) { glowKinds.add(l.at); await page.screenshot({ path: join(OUT, `${glowId}-glow-${l.at}.png`) }); }
      return;
    }
    await page.waitForTimeout(50);
  }
  glowMisses.push(`${what} (${JSON.stringify(await lit())})`);
};

const press = async (sel: string): Promise<void> => {
  await expectGlow(sel, () => page.evaluate((s) => !!document.querySelector(s)?.classList.contains('tut-hint'), sel));
  try {
    // 일기토 · 설전의 안내는 사람 + 두루마리이고 ✔가 두근거린다(`stw-next-beat`) — 「멈출 때까지」 기다리면 끝이 없다(guide_ux와 같다)
    await page.click(sel, { timeout: 8000, force: sel.includes('tutorialNext') && !!(await page.$('.tut-stw')) });
  } catch (e) {
    await page.screenshot({ path: join(OUT, 'stuck.png') });
    const view = await page.evaluate(() => ({
      ctx: document.querySelector<HTMLElement>('#ctx-flow')?.dataset.view ?? null,
      cells: (window as any).__battle?.scene?.debugChoosableCells?.() ?? null,
      phase: (window as any).__battle?.scene?.debugPlayback?.phase ?? null,
      wheel: document.getElementById('wheel')?.hidden ? null : document.querySelector<HTMLElement>('#wheel .cw-sym')?.dataset.item ?? null,
    }));
    throw new Error(`${sel}를 못 눌렀다 — ${JSON.stringify(view)} (그림 ${join(OUT, 'stuck.png')})`, { cause: e });
  }
  await page.waitForTimeout(150);
};

/** 사람의 입력을 기다리는가 — 연출이 멎고 내 차례 */
const awaiting = (p: Page) => p.evaluate(() => {
  const pb = (window as any).__battle?.scene?.debugPlayback;
  return !!pb && pb.phase === 'awaitingInput' && !pb.busy;
});

const guideKey = (): Promise<string | null> =>
  page.evaluate(() => document.querySelector<HTMLElement>('[data-modal="tutorialGuide"]')?.dataset.key ?? null);

// ── 명령 돌림판(`#wheel`, `ui/commandWheel.ts`) — 장수 밑 한 칸. 명령은 전부 여기서 들어간다 (전투 화면 개편 2) ──
/** 지금 서 있는 명령 · 켜짐 · 안내가 하나로 고정했는가(꺾쇠가 없다). 숨어 있으면 `null` */
const wheelNow = (): Promise<{ item: string; on: boolean; fixed: boolean } | null> => page.evaluate(() => {
  const root = document.getElementById('wheel');
  const sym = root?.querySelector<HTMLElement>('.cw-sym');
  return !root || root.hidden || !sym ? null : { item: sym.dataset.item ?? '', on: !sym.classList.contains('off'), fixed: root.hasAttribute('data-fixed') };
});
const wheelNext = async (): Promise<void> => {
  await page.click('#wheel .cw-next', { timeout: 8000 });
  await page.waitForTimeout(30);
};

/** 지금 누를 수 있는 명령 — 한 바퀴 돌려 켜진 것을 모은다(돌리기만으로는 아무것도 안 들어간다). 돌림판이 숨었으면 없다 */
const enabledCmds = async (): Promise<string[]> => {
  const first = await wheelNow();
  if (!first) return [];
  const on = first.on ? [first.item] : [];
  if (first.fixed) return on;   // 꺾쇠가 없다 — 사람도 이 하나밖에 못 누른다
  for (let i = 0; i < 12; i++) {
    await wheelNext();
    const w = await wheelNow();
    if (!w || w.item === first.item) break;
    if (w.on) on.push(w.item);
  }
  return on;
};

/** 명령에 들어간다 — 그 심볼까지 돌린 뒤 가운데를 누른다 */
const pressCmd = async (item: string): Promise<void> => {
  await settle();
  for (let i = 0; i < 12; i++) {
    const w = await wheelNow();
    if (!w || w.item === item || w.fixed) break;
    await wheelNext();
  }
  await press(`#wheel .cw-sym[data-item="${item}"]:not(.off)`);
};

async function run(id: string): Promise<void> {
  console.log(`\n── ${id} ──`);
  await page.goto(`${BASE}/?tutorial=${id}`);
  const seenKeys: string[] = [];
  let shots = 0;
  let lockedWhileGuide = true;
  glowId = id;
  glowMisses.length = 0;
  coveredCells.length = 0;
  glowKinds.clear();
  let actions = 0;
  let stuckSince: number | null = null;
  let finaleShots = 0;
  let moveShots = 0;
  let healShots = 0;
  let uniqueShots = 0;
  const t0 = Date.now();
  const deadline = Date.now() + 900_000;   // 긴 판(곽가 · 가후 · 마초)은 연출을 다 보며 누르면 몇 분이 든다

  let burnShots = 0;
  let buoyShots = 0;
  let buoysSeen = -1;
  let tickShots = 0;
  // 내 차례에 아직 감춰진 배지 · 링 — 지연 끝에 터진 고유기술의 링이 다음 명령 뒤에야 떴다(2026-11-09 육손 판)
  const veiled: string[] = [];
  // 적 차례 앞의 자동 포커싱 (2026-11-09) — 처음 맞는 적 차례에 화면을 손으로 옮긴 척(OFF)하고, 적이 수를 두는 순간
  // 단추가 ON이고 카메라가 판 전체에 닿아 있는지 본다. 페이지 안의 rAF로 잰다 — 밖에서 들여다보면 그 순간을 놓친다
  let refocus: { manual: boolean; settled: boolean; label: string | null; waitedMs: number } | null | undefined;
  while (Date.now() < deadline) {
    // 판 도중의 장면(방통 판의 화계) — 불길이 붙는 순간부터 몇 장 찍는다
    if (burnShots === 0 && await page.evaluate(() => ((window as any).__battle?.scene?.debugBurns?.length ?? 0) > 0)) {
      for (; burnShots < 4; burnShots++) {
        await page.screenshot({ path: join(OUT, `${id}-burn-${burnShots}.png`) });
        await page.waitForTimeout(500);
      }
    }
    // 판 도중에 세운 부표(`GuideTurn.buoys`) — 떠오른 직후를 찍는다(안내 창이 뜨기 전에 보여야 한다)
    if (buoyShots < 2) {
      const nb = await page.evaluate(() => ((window as any).__battle?.scene?.debugBuoys ?? 0) as number);
      if (buoysSeen < 0) buoysSeen = nb;
      else if (nb > buoysSeen) { buoysSeen = nb; await page.waitForTimeout(600); await page.screenshot({ path: join(OUT, `${id}-buoy-${buoyShots++}.png`) }); }
    }
    // 시간 HP(성채 회복 · 식소사번 · 화소연영) — 처음 뜬 몇 번을 찍는다
    if (tickShots < 3) {
      const n = await page.evaluate(() => ((window as any).__battle?.scene?.debugTickPopups?.length ?? 0));
      if (n > tickShots) { await page.waitForTimeout(250); await page.screenshot({ path: join(OUT, `${id}-tick-${tickShots}.png`) }); tickShots = n; }
    }
    const key = await guideKey();
    if (key) {
      if (!seenKeys.includes(key)) {
        seenKeys.push(key);
        if (process.env['UX_TIMES']) console.log(`  ${((Date.now() - t0) / 1000).toFixed(1)}s ${key}`);
        if (shots < 40) await page.screenshot({ path: join(OUT, `${id}-${String(shots++).padStart(2, '0')}-${key}.png`) });
      }
      // 창이 떠 있는 동안 명령 칸은 전부 꺼져 있어야 한다
      if ((await enabledCmds()).length > 0) { lockedWhileGuide = false; if (process.env['UX_DEBUG']) console.log(`  열린 명령 [${(await enabledCmds()).join(' ')}] — 안내 ${key}`); }
      // 마지막 판의 끝맺음 — 누르면 승리 두루마리가 뜬다(2026-11-11 기획자, 데모는 새 계정에 첫 클리어 보상을 계산해 보인다).
      // 「승리」 장 → 보상 장(카드 공개를 지나) → [튜토리얼 목록으로]까지 보고 끝낸다
      if (key === lastLine(id)) {
        await press('[data-modal="tutorialGuide"] button[data-action="tutorialNext"]');
        const won = await page.waitForSelector('[data-screen="tutorialResult"][data-page="title"]', { timeout: 8_000 }).then(() => true, () => false);
        check(won, `${id} — 이기면 승리 두루마리가 뜬다`);
        if (won) {
          // 「승 리」 → 「임무 완료」가 하나씩 튀어나온다(2026-11-26) — 다 선 뒤 읽는다
          await page.waitForSelector('[data-screen="tutorialResult"][data-settled="1"]', { timeout: 10_000 }).catch(() => {});
          await page.screenshot({ path: join(OUT, `${id}-result-title.png`) });
          const why = await page.evaluate(() =>
            document.querySelector('[data-screen="tutorialResult"] .brs-beat:not([data-wait]) [data-field="tutorial"]')?.getAttribute('data-outcome') ?? '');
          check(why === 'objective', `${id} — 사유는 「임무 완료」 (${why})`);
          if (!id.startsWith('basic') && await page.$('[data-screen="tutorialResult"] [data-already="1"]')) {
            // 데모의 새 계정에 그 S급 장수가 없으면 보상 없이 승리 장면만 선다(`TutorialDemo`의 `fresh`) — 마침 있으면 아래 보상 장까지 본다
            const back = await page.waitForSelector('[data-screen="tutorialResult"] [data-action="tutorials"]', { timeout: 10_000 }).then(() => true, () => false);
            check(back, `${id} — [튜토리얼 목록으로]가 선다`);
            break;
          }
          // 장을 넘긴다 — 캐릭터 보상(장수 모집 결과와 같은 무대)이 먼저, 닫으면 「보상」 장이 한꺼번에 찍힌다(2026-11-27)
          await page.click('[data-screen="tutorialResult"] [data-action="next"]');
          const reveal = await page.waitForSelector('.brs-gacha [data-modal="rewardCards"]', { timeout: 8_000 }).then(() => true, () => false);
          if (reveal) {
            await page.waitForTimeout(900);
            await page.screenshot({ path: join(OUT, `${id}-result-card.png`) });
          }
          const reward = await page.waitForFunction(() => {
            const gacha = document.querySelector<HTMLElement>('.brs-gacha [data-action]');
            if (gacha) gacha.click();
            return !!document.querySelector('[data-screen="tutorialResult"][data-page="reward"] .brs-beat:not([data-wait]) [data-field="rewards"]');
          }, null, { timeout: 20_000, polling: 400 }).then(() => true, () => false);
          await page.waitForTimeout(1_200);
          await page.screenshot({ path: join(OUT, `${id}-result-reward.png`) });
          const got = await page.evaluate(() => ({
            cards: [...document.querySelectorAll<HTMLElement>('[data-field="rewards"] [data-field="card"][data-grade]')].map((c) => c.dataset.grade),
            back: !!document.querySelector('[data-screen="tutorialResult"] [data-action="tutorials"]'),
          }));
          const gains = await page.evaluate(() => ({
            grain: document.querySelector('.brs-beat:not([data-wait]) [data-field="grain"]')?.textContent ?? '',
            materials: document.querySelector('.brs-beat:not([data-wait]) [data-field="materials"]')?.textContent ?? '',
          }));
          check(reward && got.back, `${id} — 보상 장 · [튜토리얼 목록으로] (${JSON.stringify(got)})`);
          if (id.startsWith('basic')) {
            // 데모 계정은 앞 판을 다 끝낸 새 계정이라 n번째 판 = n번째 등급(D → C → B → A → S, 2026-11-30 부대 통합 3단계)
            const grade = BASIC_REWARD_GRADES[BASICS_TAB.indexOf(id as typeof BASICS_TAB[number])];
            check(got.cards.length === 1 && got.cards[0] === grade && gains.grain === '+1' && gains.materials === '+1',
              `${id} — 첫 클리어 보상은 ${grade}급 장수 하나 · 군량 +1 · 자재 +1`);
          }
        }
        break;
      }
      if (key === 'tut.lost') { check(false, `${id} — 안내대로 눌렀는데 졌다`); return; }
      await press('[data-modal="tutorialGuide"] button[data-action="tutorialNext"]');
      continue;
    }
    // 판이 끝났는데 안내가 아직 안 떴다 — 끝 장면(`playFinale`)이 도는 중이다. 프레임 사진으로 남긴다
    if (await page.evaluate(() => (window as any).__battle?.scene?.currentState?.phase === 'finished')) {
      if (finaleShots < 6) await page.screenshot({ path: join(OUT, `${id}-finale-${finaleShots++}.png`) });
      await page.waitForTimeout(450);
      continue;
    }
    if (refocus === undefined && await page.evaluate(() => {
      const pb = (window as any).__battle?.scene?.debugPlayback;
      return pb?.phase === 'aiThinking' && !pb.busy;
    })) {
      refocus = await page.evaluate(() => new Promise((done) => {
        const sc = (window as any).__battle.scene;
        const len0 = sc.currentState.log.length;
        const t0 = performance.now();
        let before = { manual: true, settled: false, label: null as string | null };
        sc.debugFreeCamera();
        sc.cameras.main.scrollX += 400;
        const tick = (): void => {
          if (sc.currentState.log.length > len0) {
            done({ ...before, waitedMs: Math.round(performance.now() - t0) });   // 적이 둔 그 프레임은 카메라가 이미 적에게 출발한다 — 바로 앞 프레임을 본다
          } else if (performance.now() - t0 > 8000) done(null);
          else { before = { manual: sc.debugManualCamera, settled: sc.rig.settled, label: document.querySelector<HTMLElement>('.focus-toggle')?.dataset.state ?? null }; requestAnimationFrame(tick); }
        };
        requestAnimationFrame(tick);
      }));
      continue;
    }
    if (!(await awaiting(page))) { await page.waitForTimeout(120); continue; }
    for (const v of await page.evaluate(() => {
      const sc = (window as any).__battle.scene;
      const p = sc.poses;   // 배지(`statusVeil`)와 링(`isHidden` — 감춤 큐)은 따로 감춘다. 둘 다 본다
      return [...Object.keys(sc.currentState.units).flatMap((u: string) => [...p.statusVeil(u).hidden].map((k) => `${u}:${k}`)),
        ...p.hide.filter((h: { until: number }) => p.t < h.until).map((h: { unit: string; vfx: string }) => `${h.unit}:${h.vfx}`)];
    })) if (!veiled.includes(v)) veiled.push(v);
    // 안내 층은 120ms마다 살핀다 — 차례가 막 바뀐 순간에는 옛 잠금이 남아 있다. 판 · 잠금이 잠시 멎은 것을 보고 누른다
    const snap = () => page.evaluate(() => {
      const sc = (window as any).__battle.scene;
      return JSON.stringify([sc.currentState.activeUnit, sc.currentState.time, sc.currentState.activeTurn, sc.debugCommandLimit]);
    });
    const before = await snap();
    await page.waitForTimeout(400);
    if ((await guideKey()) || !(await awaiting(page)) || (await snap()) !== before) continue;
    const limit = await page.evaluate(() => (window as any).__battle.scene.debugCommandLimit as
      { allow: string[]; moveTo: { x: number; y: number } | null; target: string | null; bitter: string | null } | null);
    // 안내 층이 아직 단계를 안 열었다 — 다음 살핌을 기다린다
    if (limit && limit.allow.length === 0) { await page.waitForTimeout(150); continue; }
    const allow = limit?.allow ?? ['move', 'attack', 'endTurn'];
    // 명령에 들어가 있으면(이동 뒤 저절로 열린 [공격] · [대기] — `autoWait`) 돌림판은 숨는다. 명령 선택인데 물음도 돌림판도
    // 없으면 아직 안 선 틈이다 — 기다리되, 오래 안 서면 사람이 누를 것이 없는 판이다(먹통)
    const step = await page.evaluate(() => (window as any).__battle.scene.debugFlowStep as string);
    const bitterAsk = await page.evaluate(() => document.querySelector<HTMLElement>('#ctx-flow')?.dataset.kind === 'bitter');
    if (step === 'menu' && !bitterAsk && !(await wheelNow())) {
      stuckSince ??= Date.now();
      if (Date.now() - stuckSince > 20_000) { check(false, `${id} — 내 차례인데 20초 동안 명령 돌림판이 안 선다`); break; }
      continue;
    }
    stuckSince = null;
    const on = step === 'menu' && !bitterAsk ? await enabledCmds() : [];
    // [대기]는 잠금의 비상구라 켠 명령 밖이어도 켜질 수 있다(할 것이 없을 때만 — `CommandFlow.commands`)
    if (limit) check(on.every((c) => allow.includes(c) || c === 'endTurn'), `${id} — 켜진 명령 [${on.join(' ')}]이 안내가 켠 [${allow.join(' ')}] 안이다`);
    actions++;
    // 주유 「고육지책」의 차례 물음 — 안내가 정한 답(없으면 「아니오」). 고유기술 · 대결은 물음 없이 돌림판의 맨 앞 칸이다
    if (bitterAsk) { await press(`#ctx-flow button[data-action="${limit?.bitter === 'yes' ? 'bitterYes' : 'bitterNo'}"]`); continue; }
    // 긴 판(곽가 · 가후 — 대본 뒤 자유 차례가 스무 번 넘게 온다)도 끝까지 간다
    if (actions > 150) break;

    const scene = (fn: string) => page.evaluate((f) => (window as any).__battle.scene[f](), fn);
    const duelKind = allow.find((a) => a === 'duel' || a === 'debate');
    if (duelKind) {
      // 일기토 · 설전 판 (2026-11-12) — 돌림판의 [일기토/설전] → 확인창 → 대결 층이 끝까지. 패는 대결 층이 미리 골라 둔다
      await page.screenshot({ path: join(OUT, `${id}-ask.png`) });
      await pressCmd(duelKind);
      await page.screenshot({ path: join(OUT, `${id}-confirm.png`) });
      await press('#ctx-flow button[data-action="commit"]');
      let duelShots = 0;
      let fleeLive = false;
      const until = Date.now() + 120_000;
      // 대결이 끝날 때까지 — 합마다 멈춰 선 대결 위에 뜨는 안내(2026-11-12 기획자)는 넘기며, 그동안 카운트가 멎어 있는지 본다
      let heldShown = 0;
      let countWhileHeld = false;
      while (Date.now() < until && await page.evaluate(() => {
        const s = (window as any).__battle.scene.currentState;
        return s.phase === 'duel' || (document.querySelector('#duel') as HTMLElement | null)?.dataset.open === '1';
      })) {
        if (await page.$('#duel button[data-action="flee"]:not([disabled])')) fleeLive = true;
        const k = await guideKey();
        if (k) {
          if (!seenKeys.includes(k)) {
            seenKeys.push(k);
            heldShown++;
            await page.screenshot({ path: join(OUT, `${id}-${String(shots++).padStart(2, '0')}-${k}.png`) });
            // 서 있는 동안 — 1.5초를 기다려도 카운트 숫자가 안 바뀐다
            const c0 = await page.evaluate(() => document.querySelector('#duel .dl-count')?.textContent ?? '');
            await page.waitForTimeout(1500);
            if ((await page.evaluate(() => document.querySelector('#duel .dl-count')?.textContent ?? '')) !== c0) countWhileHeld = true;
          }
          // 안내 창의 [다음]은 금빛 대상이 아니다 — 판의 잠금(대결 하나)이 남아 있어 금빛 검사를 거치면 거짓으로 떨어진다
          await page.click('[data-modal="tutorialGuide"] button[data-action="tutorialNext"]', { force: !!(await page.$('.tut-stw')) });
          await page.waitForTimeout(150);
          continue;
        }
        if (duelShots < 14) await page.screenshot({ path: join(OUT, `${id}-duel-${String(duelShots++).padStart(2, '0')}.png`) });
        await page.waitForTimeout(700);
      }
      check(heldShown > 0 && !countWhileHeld, `${id} — 대결 안에서 멈춰 서 안내가 뜨고(${heldShown}장), 그동안 카운트가 멎는다`);
      check(!fleeLive, `${id} — 튜토리얼 대결에서는 [도망]이 꺼져 있다`);
      const rounds = await page.evaluate(() => ((window as any).__battle.scene.currentState.log as { e: string; result?: string }[])
        .filter((e) => e.e === 'duelRound').map((e) => e.result));
      check(JSON.stringify(rounds) === '["turnover","hit","hit"]', `${id} — 대결이 공격권 빼앗기 → 피해 → 피해로 끝난다 (${rounds.join(' ')})`);
      continue;
    }
    if (allow.includes('move') && limit?.moveTo) {
      await pressCmd('move');
      // 갈 수 있는 칸 전부는 옅게, 정한 칸만 진하게(2026-10-24) — 판마다 첫 [이동]을 한 장 찍는다
      if (moveShots++ === 0) { await settle(); await page.screenshot({ path: join(OUT, `${id}-move-hint.png`) }); }
      const cells = await scene('debugChoosableCells') as { x: number; y: number }[];
      check(cells.length === 1 && cells[0]!.x === limit.moveTo.x && cells[0]!.y === limit.moveTo.y, `${id} — 이동 칸은 정해 둔 한 칸 (${limit.moveTo.x},${limit.moveTo.y})`);
      await clickCell(limit.moveTo);   // 묻지 않고 곧장 간다 (2026-12-16 기획자)
    } else if (allow.includes('undoMove')) {
      // 잘못 간 이동 — 돌림판 끝의 [되돌리기] (기본 1 Rock)
      const at = await page.evaluate(() => { const s = (window as any).__battle.scene.currentState; return { ...s.activeTurn.undo }; });
      await page.screenshot({ path: join(OUT, `${id}-undo.png`) });
      await pressCmd('undoMove');
      const back = await page.waitForFunction((to) => {
        const s = (window as any).__battle.scene.currentState;
        const p = s.units[s.activeUnit]?.pos;
        return p && p.x === to.x && p.y === to.y && !s.activeTurn.moved;
      }, at, { timeout: 5_000 }).then(() => true, () => false);
      check(back, `${id} — [되돌리기]를 누르면 이동 전 칸(${at.x},${at.y})으로 돌아간다`);
    } else if (on.includes('endTurn') && !allow.includes('endTurn')) {
      // 비상구 — 안내가 켠 명령으로 더 할 것이 없다(탕약을 쓴 뒤 · 칠 적이 안 닿는다). 돌림판이 [대기]에 서 있어야 사람도 누른다
      await pressCmd('endTurn');
      await press('#ctx-flow button[data-action="commit"]');
    } else if (allow.includes('castTactic') || allow.includes('useItem')) {
      const tactic = allow.includes('castTactic');
      await pressCmd(tactic ? 'castTactic' : 'useItem');
      if (tactic) await press('#ctx-flow .cx-row[data-tactic]:not([disabled])');   // 아이템은 목록 없이 곧장 조준이다
      if (limit?.target) {
        const pos = await page.evaluate((u) => (window as any).__battle.scene.currentState.units[u].pos, limit.target);
        await clickCell(pos);
      }
      const glints = await page.evaluate(() => (window as any).__battle.scene.debugHealGlints.length as number);
      await press('#ctx-flow button[data-action="commit"]');
      // 회복을 걸었으면 시전 자세 1초 뒤 대상 위로 반짝임이 돈다(2026-11-02) — 처음 한 번은 그 순간을 찍는다.
      // **대상의 HP가 실제로 오른 수만** 본다(2026-11-08) — 공포 · 증폭처럼 회복이 아닌 책략에도 반짝임을 요구해 가후 판 · 기본 2가 거짓으로 떨어졌다
      const healedByTactic = tactic && limit?.target ? await page.waitForFunction((u) => {
        const log = (window as any).__battle.scene.currentState.log as { e: string; unit?: string; delta?: number }[];
        const at = log.map((e) => e.e).lastIndexOf('tacticCast');
        return at >= 0 && log.slice(at + 1).some((e) => e.e === 'hpChanged' && e.unit === u && (e.delta ?? 0) > 0);
      }, limit.target, { timeout: 3000 }).then(() => true).catch(() => false) : false;
      if (healedByTactic && limit?.target) {
        const t0 = Date.now();
        if (healShots === 0) {
          for (let k = 0; k < 6; k++) {
            await page.waitForTimeout(k === 0 ? 900 : 400);
            await page.screenshot({ path: join(OUT, `${id}-heal-${k}.png`) });
          }
        }
        healShots++;
        const fired = await page.waitForFunction((n) => (window as any).__battle.scene.debugHealGlints.length > n, glints, { timeout: 8000 })
          .then(() => page.evaluate(() => (window as any).__battle.scene.debugHealGlints.at(-1))).catch(() => null);
        check(fired?.unit === limit.target, `${id} — 회복을 받은 ${limit.target}에게 반짝임이 돈다 (${fired ? `${fired.ms}ms · 누른 뒤 ${Date.now() - t0}ms 안` : '없음'})`);
      }
    } else if (allow.includes('unique')) {
      const skillGlints = await page.evaluate(() => (window as any).__battle.scene.debugHealGlints.length as number);
      await pressCmd('unique');
      // 대상을 고르는 고유기술(영웅론) — 안내가 정한 그 장수를 누르면 확인창(누구에게 무엇을)이 선다 → [확인]
      if (limit?.target) {
        const pos = await page.evaluate((u) => (window as any).__battle.scene.currentState.units[u].pos, limit.target);
        if (uniqueShots++ === 0) { await settle(); await page.screenshot({ path: join(OUT, `${id}-unique-aim.png`) }); }
        await clickCell(pos);
        const panel = await page.evaluate(() => {
          const el = document.querySelector<HTMLElement>('#ctx-flow');
          return `${el?.dataset.view ?? ''}/${el?.dataset.kind ?? ''}`;
        });
        check(panel === 'confirm/unique', `${id} — 고유기술 대상을 고르면 확인창이 선다 (${panel})`);
        await page.screenshot({ path: join(OUT, `${id}-unique-confirm.png`) });
        await press('#ctx-flow button[data-action="commit"]');
        // [확인]을 누른 뒤 발동 연출이 도는 동안 확인창([사용] · [취소])이 남아 있으면 「아직 누를 수 있다」로 읽힌다(2026-10-27 기획자)
        const left = await page.evaluate(() => new Promise<string[]>((done) => {
          const seen = new Set<string>();
          const t0 = performance.now();
          const tick = (): void => {
            const el = document.querySelector<HTMLElement>('#ctx-flow');
            if (el?.querySelector('button[data-action="commit"]')) seen.add(`${el.dataset.view}@${Math.round(performance.now() - t0)}`);
            if (performance.now() - t0 < 2500) requestAnimationFrame(tick); else done([...seen].slice(0, 3));
          };
          tick();
        }));
        check(left.length === 0, `${id} — [확인]을 누른 뒤 연출 동안 확인창이 걷혀 있다${left.length ? ` (${left.join(', ')})` : ''}`);
      }
      // 고유기술로 HP가 올랐으면 두루마리 연출이 걷힌 뒤 초록 반짝임이 돈다(2026-11-03 기획자 — 지곤상증 · 한천감우)
      const healedBySkill = await page.waitForFunction(() => {
        const log = (window as any).__battle.scene.currentState.log as { e: string; delta?: number; reason?: string }[];
        const at = log.map((e) => e.e).lastIndexOf('uniqueSkillCast');
        return at >= 0 ? log.slice(at + 1).some((e) => e.e === 'hpChanged' && (e.delta ?? 0) > 0 && e.reason?.startsWith('skill:')) : false;
      }, null, { timeout: 3000 }).then(() => true).catch(() => false);
      if (healedBySkill) {
        const fired = await page.waitForFunction((n) => (window as any).__battle.scene.debugHealGlints.length > n, skillGlints, { timeout: 15000 })
          .then(() => page.evaluate(() => (window as any).__battle.scene.debugHealGlints.slice(-1)[0])).catch(() => null);
        check(fired?.kind === 'green', `${id} — 고유기술로 회복한 장수 위에 초록 반짝임이 돈다 (${fired ? `${fired.unit} · ${fired.ms}ms` : '없음'})`);
        await page.screenshot({ path: join(OUT, `${id}-unique-heal.png`) });
      }
    } else if (allow.includes('attack') && (step === 'attack' || on.includes('attack') || on.includes('move'))) {
      // **회귀의 손과 같은 판단** — 화면의 판을 그대로 가져와 엔진으로 「어디로 가서 누구를 칠지」를 고른다(가장 약한 적,
      // 대본이 정한 장수가 있으면 그 장수). 예전에는 판에서 처음 보이는 적에게 다가가다 정한 대상을 못 쳐 졌다
      const st = await page.evaluate(() => JSON.parse(JSON.stringify((window as any).__battle.scene.currentState))) as BattleState;
      const me = st.activeUnit!;
      const only = limit?.target ?? null;
      const hits = (x: BattleState): UnitId[] => legalTargetsFor(x, me).filter((u) => !only || u === only);
      const weakest = (x: BattleState, ts: UnitId[]): UnitId => [...ts].sort((a, b) => x.units[a]!.hp - x.units[b]!.hp)[0]!;
      let target: UnitId | null = hits(st).length ? weakest(st, hits(st)) : null;
      if (process.env['UX_DEBUG']) console.log(`  [${actions}] ${me} t${st.time} moved=${st.activeTurn?.moved} on=${on.join(',')} target=${target} pos=${JSON.stringify(st.units[me]!.pos)}`);
      if (!target && on.includes('move') && !st.activeTurn?.moved) {
        const tile = legalMovesFor(st, me).find((to) => hits(apply(st, controllingSide(st, st.units[me]!), { t: 'move', to }).state).length > 0);
        // 이번에 못 닿으면 가장 가까운 적(대본이 정한 장수가 있으면 그 장수)에게 다가간다 — 사람도 그렇게 한다
        const foes = Object.values(st.units).filter((u) => u.alive && controllingSide(st, u) !== 'P1' && (!only || u.id === only));
        const dist = (p: { x: number; y: number }): number => Math.min(...foes.map((f) => Math.abs(f.pos.x - p.x) + Math.abs(f.pos.y - p.y)));
        const step = tile ?? [...legalMovesFor(st, me)].sort((a, b) => dist(a) - dist(b))[0];
        if (step && (tile || dist(step) < dist(st.units[me]!.pos))) {
          await pressCmd('move');
          await clickCell(step);
          continue;   // 다음 살핌에서 친다(못 닿으면 비상구 [대기])
        }
      }
      if (target) {
        // 이동한 뒤 칠 적이 닿으면 화면이 [공격]에 미리 들어가 있다(2026-10-28)
        if (step !== 'attack') await pressCmd('attack');
        await clickCell(st.units[target]!.pos);
        await press('#ctx-flow button[data-action="commit"]');
      } else {
        // 칠 것이 없다 — [대기](잠금의 비상구가 켜 준다)
        if (!(await page.$('#ctx-flow button[data-action="commit"]'))) await pressCmd('endTurn');
        await press('#ctx-flow button[data-action="commit"]');
      }
    } else if (step === 'confirm' || on.includes('endTurn')) {
      // 이동한 뒤 할 것이 없으면 화면이 [대기]를 미리 띄운다 — 확인창이 이미 서 있을 수 있다
      if (!(await page.$('#ctx-flow button[data-action="commit"]'))) await pressCmd('endTurn');
      await press('#ctx-flow button[data-action="commit"]');
    } else {
      await page.waitForTimeout(200);
    }
  }
  const last = seenKeys[seenKeys.length - 1] ?? '';
  if (last !== lastLine(id)) {
    // 왜 멈췄는가 — 판의 단계 · 시각 · 차례 · 재생기 · 누른 수 · 남은 시간, 그리고 그 순간의 화면
    const why = await page.evaluate(() => {
      const sc = (window as any).__battle?.scene;
      const st = sc?.currentState;
      return { phase: st?.phase, time: st?.time, active: st?.activeUnit, winner: st?.winner, outcome: st?.outcome,
        playback: sc?.debugPlayback?.phase, busy: sc?.debugPlayback?.busy, limit: sc?.debugCommandLimit };
    });
    console.log(`  멈춘 자리: ${JSON.stringify(why)} · 누른 수 ${actions} · 남은 시간 ${Math.round((deadline - Date.now()) / 1000)}초`);
    await page.screenshot({ path: join(OUT, `${id}-stopped.png`) });
  }
  check(last === lastLine(id), `${id} — 끝맺음 창까지 갔다 (마지막 안내 ${last})`);
  if (stageHasScene(id)) check(burnShots > 0, `${id} — 장면의 불길이 붙었다`);
  if (refocus !== undefined) {
    check(!!refocus && !refocus.manual && refocus.settled && refocus.label === 'auto' && refocus.waitedMs >= 600,
      `${id} — 화면을 잡아 둔 채 적 차례가 오면 자동 포커싱을 켜고 카메라가 닿은 뒤에 적이 둔다 (${JSON.stringify(refocus)})`);
  }
  if (stageTicks(id)) {
    const kinds = await page.evaluate(() => [...new Set(((window as any).__battle?.scene?.debugTickPopups ?? []).map((p: { kind: string }) => p.kind))]);
    check(tickShots > 0, `${id} — 시간이 깎거나 채운 HP에 아이콘 + 숫자가 떴다 (${kinds.join(' · ') || '없음'})`);
  }
  check(veiled.length === 0, `${id} — 내 차례에 감춰진 배지 · 링이 없다${veiled.length ? ` (${veiled.slice(0, 4).join(', ')})` : ''}`);
  check(lockedWhileGuide, `${id} — 안내 창이 떠 있는 동안 명령 칸이 전부 꺼져 있다`);
  check(glowMisses.length === 0, `${id} — 명령 하나만 켠 단계에서 누른 것은 전부 초록으로 깜빡이던 것이다${glowMisses.length ? ` (${glowMisses.slice(0, 3).join(' | ')})` : ''}`);
  if (id.startsWith('basic')) {
    // 기본 3의 이동 · 공격은 스스로 해 보는 차례뿐이라(켠 명령 셋) 칸 · 장수는 안 깜빡인다
    // 일기토 · 설전 판은 이동이 없다(붙어 선 채 건다) — 칸 대신 돌림판의 [일기토/설전]이 깜빡인다
    const want = id === 'basic-3' ? ['command', 'unique', 'commit']
      : id === 'basic-duel' || id === 'basic-debate' ? ['challenge', 'commit']
      : ['command', 'cell', 'unit', 'commit', ...(id === 'basic-2' ? ['tactic'] : [])];
    check(want.every((k) => glowKinds.has(k)), `${id} — 깜빡인 꼴 [${[...glowKinds].join(' ')}]에 [${want.join(' ')}]이 다 있다`);
  }
  // 차례 목소리는 그 차례의 안내가 닫힌 뒤에(2026-11-10 기획자, 제갈량 판 — 주유가 말하는 동안 제갈량의 목소리가 들렸다)
  const voiced = await page.evaluate(() => ((window as any).__battle?.scene?.debugVoiced ?? []) as { officer: string; underGuide: boolean }[]);
  const loud = voiced.filter((v) => v.underGuide);
  check(loud.length === 0, `${id} — 차례 목소리가 안내 창 아래에서 나지 않는다 (${voiced.length}번 중 ${loud.length}번${loud.length ? `: ${loud.map((v) => v.officer).join(', ')}` : ''})`);
  if (coveredCells.length) console.log(`  · 덮여 있던 칸 — 미니맵으로 화면을 옮겨 눌렀다: ${coveredCells.join(' | ')}`);
  console.log(`  안내 ${seenKeys.length}장: ${seenKeys.join(' → ')}`);
}

for (const id of which.length ? which : ALL) await run(id);
check(errors.length === 0, `콘솔 오류 없음${errors.length ? ` — ${errors.slice(0, 3).join(' | ')}` : ''}`);
console.log(`\n그림: ${OUT}`);
await browser.close();
process.exit(failed ? 1 : 0);
