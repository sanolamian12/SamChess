/**
 * 화면 연동 스모크 테스트 — 클릭이 실제 판정으로 이어지는지 확인한다.
 *
 *   node --experimental-strip-types tools/smoke_ui.ts
 *
 * `npm test`(순수 로직)로는 잡히지 않는 층을 본다: 화면 좌표 → 격자 좌표 → `Intent` →
 * 룰 엔진. 좌표 변환이 한 칸 어긋나거나 카메라 줌 계산이 틀리면 여기서 걸린다.
 *
 * **턴은 두 구간이다** (2026-08-12, pptx 29쪽) — 포커스를 받으면 판에 **이동 범위만**
 * 뜨고 커맨드 패널은 없다. 이동(또는 제자리)을 마쳐야 패널이 뜨고, 거기에 `이동`은 없다.
 * 그래서 여기서도 「먼저 판을 눌러 움직이고, 그다음 패널을 본다」 순서로 확인한다.
 *
 * **턴을 끝낼 수 있는지도 확인한다.** 이동만 하고 공격 대상이 없으면 유효한 의도가
 * 「대기」 하나뿐인데, 그 버튼이 없거나 잠겨 있으면 화면이 그대로 멈춘다.
 * 실제로 1차 구현에서 이 교착이 났다.
 *
 * 개발 서버(`npm run dev -w @samchess/client`)가 떠 있어야 한다.
 */

import { UNIQUE_SKILLS, combatantById } from '@samchess/data';
import {
  commandsFor, forecastAttack, illusionChance, legalMovesFor, meditateGain, skillStatus, supplyDepotOf, tacticsRevealed, turnForecast,
  uniqueSkillCost,
} from '@samchess/rules';
import { chromium } from 'playwright';
import { SUPPLY_TAKEN_MS } from '../packages/client/src/battle/poses.ts';
import { FOCUS_CELLS, viewOf } from '../packages/client/src/battle/camera.ts';
import { boardDims } from '../packages/client/src/battle/layout.ts';

const argv = process.argv.slice(2);
const i = argv.indexOf('--url');
const BASE = i >= 0 && argv[i + 1] ? argv[i + 1]! : 'http://localhost:5173';

const fail: (msg: string) => never = (msg) => {
  console.error(`✗ ${msg}`);
  process.exit(1);
};

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(e.message));

await page.goto(`${BASE}/?demo=1&seed=3&mode=3v3&side=P1`, { waitUntil: 'networkidle' });

/** 씬에서 지금 상황을 뽑아 온다. 씬이 쓰는 것과 **같은 경로**로 물어야 의미가 있다. */
const probe = () => page.evaluate(() => {
  const scene = (window as any).__battle?.scene;
  const pb = scene?.debugPlayback;
  if (!pb) return null;
  const s = pb.state;
  const u = s.activeUnit ? s.units[s.activeUnit] : null;
  return {
    phase: pb.phase as string,
    time: s.time as number,
    activeUnit: s.activeUnit as string | null,
    units: Object.values(s.units).map((x: any) => ({ id: x.id as string, officer: x.officer as string, tactics: x.tactics as string[] })),
    moved: (s.activeTurn?.moved ?? false) as boolean,
    pos: u ? { x: u.pos.x as number, y: u.pos.y as number } : null,
    moves: scene.debugLegalMoves() as { x: number; y: number }[],
    // 명령 흐름 (전투 UI 개편 4단계) — `menu` · `move` · `attack` · `list` · `aim` · `confirm`
    flow: scene.debugFlowStep as string,
    boardMode: scene.debugActionMode as string,
    // 명령 돌림판(`#wheel`, 전투 화면 개편 2 · 3단계 — 장수 밑 한 칸) — 지금 서 있는 명령 하나와 켜짐(`.off`면 꺼짐).
    // 옛 명령 판(`#cmd`)은 2026-12-14에 걷었다
    wheel: (() => {
      const root = document.getElementById('wheel') as HTMLElement | null;
      const sym = root?.querySelector('.cw-sym') as HTMLElement | null;
      return {
        shown: !!root && !root.hidden,
        item: root && !root.hidden ? sym?.dataset.item ?? '' : '',
        on: !!sym && !sym.classList.contains('off'),
      };
    })(),
    // 물음 팝업(`#askpop` 안의 `#ctx-flow`, 4단계) — 목록 · 조준 · 확인창 · 고육지책 물음 · 「없습니다」. 띄울 것이 없으면 `empty`
    ctx: {
      view: (document.getElementById('ctx-flow') as HTMLElement)?.dataset.view ?? '',
      kind: (document.getElementById('ctx-flow') as HTMLElement)?.dataset.kind ?? '',
      popup: !document.getElementById('askpop')?.classList.contains('hidden'),
    },
    // 아래 칸 장수 카드(`#ctx-card`) — 내 차례면 지금 차례 장수(`self`), 적 차례면 움직이는 적(`actor`) · 겨눈 장수(`target`)
    card: {
      view: (document.getElementById('ctx-card') as HTMLElement)?.dataset.view ?? '',
      unit: (document.querySelector('#ctx-card .oc') as HTMLElement)?.dataset.unit ?? '',
      skill: (document.querySelector('#ctx-card .oc-skill') as HTMLElement)?.dataset.skill ?? '',
      // 카드가 아래 칸(`#ctx`) 밖으로 나가는 높이 — 칸 안의 `#ctx-card`는 엠블럼이 위 테로 나가도록 넘침을 열어 두어(`--oc-lift`)
      // 카드가 그 안쪽 여백까지 내려와 앉는다. 보이는 판은 `#ctx`라 그것을 넘는지를 잰다
      overflow: (() => {
        const c = document.querySelector('#ctx-card .oc'); const box = document.getElementById('ctx');
        return c && box ? Math.max(0, c.getBoundingClientRect().bottom - box.getBoundingClientRect().bottom) : 0;
      })(),
    },
    // 화면에 실제로 그려진 것을 읽는다. 상태를 다시 계산하면 정보 줄이 죽어도 통과한다.
    // 정보 줄(`#infobar`, 전투 화면 개편 2)이 옛 게임 정보(`#gameinfo`)를 갈음했다 — 일 수 · 타이머/턴 스틸 · 양쪽 SP
    hud: {
      day: (document.querySelector('#infobar .ib-day') as HTMLElement)?.dataset.day ?? '',
      dayLabel: document.querySelector('#infobar .ib-day')?.getAttribute('aria-label') ?? '',
      // SP는 **정수**다 (설계 확정 9)
      north: (document.querySelector('#infobar .bsp[data-side="P2"] .bsp-sp .num') as HTMLElement)?.dataset.sp ?? '',
      south: (document.querySelector('#infobar .bsp[data-side="P1"] .bsp-sp .num') as HTMLElement)?.dataset.sp ?? '',
      timer: (() => {
        const e = document.querySelector('#infobar .ib-timer') as HTMLElement | null;
        return e && !e.hidden ? e.dataset.left ?? '' : '';
      })(),
      steal: (() => {
        const b = document.querySelector('#infobar .ib-steal') as HTMLButtonElement | null;
        return b && !b.hidden ? `${b.dataset.skips}${b.disabled ? '-' : '+'}` : '';
      })(),
      // [나가기](= 항복)는 머리 줄(`#bexit`) — 내 차례에만 켠다
      exit: !(document.getElementById('bexit') as HTMLButtonElement | null)?.disabled,
    },
    // 자동 포커싱 토글 — 글자는 「지금 상태」다(104쪽)
    focus: document.querySelector('#focus .focus-toggle')?.textContent ?? '',
    focusState: (document.querySelector('#focus .focus-toggle') as HTMLElement)?.dataset.state ?? '',
    busy: scene.debugPlayback.busy as boolean,
    camera: scene.debugCameraCue() as { scale: number; cell: { x: number; y: number } | null },
    settled: scene.debugCameraSettled as boolean,
    // 시스템 대화창은 **엔진 이벤트를 문장으로 푼 것**이다. 판이 굴러가는데 여기가
    // 비어 있으면 이벤트가 화면까지 오지 않는다는 뜻이다.
    log: {
      lines: scene.debugLogLines() as string[],
      shown: document.querySelectorAll('#log .log-line').length,
      // [...] (6단계) — 기록이 있고 대기 줄이 다 찍혔을 때만 드러난다
      more: (() => {
        const b = document.querySelector('#log .log-more') as HTMLElement | null;
        return b ? (b.classList.contains('hidden') ? 'hidden' : 'shown') : 'none';
      })(),
      pending: scene.debugLogPending as number,
    },
    wait: scene.debugWaitTimes() as Record<string, number>,
  };
});

// 씬이 뜨고 사람 차례가 올 때까지 대기 (networkidle 시점엔 create()가 안 끝났을 수 있다) — 첫 차례가 AI면 그 연출(고유기술 8초 등)이 먼저 돈다
const deadline = Date.now() + 60_000;
let snap = await probe();
// 차례가 와도 도착 장면(순서 트랙의 결승선 판독 · 평상 동작)이 도는 동안은 `busy`다 — 돌림판은 그 뒤에 선다
while ((snap?.phase !== 'awaitingInput' || snap.busy || !snap.wheel.shown) && Date.now() < deadline) {
  await page.waitForTimeout(200);
  snap = await probe();
}
if (!snap || snap.phase !== 'awaitingInput') fail(`사람 차례가 오지 않았다 (phase=${snap?.phase})`);
console.log(`✓ 사람 차례 — ${snap.activeUnit} at (${snap.pos!.x},${snap.pos!.y}), time ${snap.time}`);
if (snap.moves.length === 0) fail('이동 가능 칸이 없다');

/**
 * 명령 돌림판을 한 바퀴 돌려 읽는다 — 〉를 눌러 가며 가운데 심볼의 `data-item`과 켜짐(`.off`)을 모으고, 처음 명령으로 돌아오면 멈춘다.
 * 돌리기는 심볼만 바꾼다(가운데를 눌러야 들어간다, 4차) — 다 돌고 나면 처음 명령에 다시 선다.
 */
const wheelList = async (): Promise<string[]> => {
  const read = () => page.evaluate(() => {
    const root = document.getElementById('wheel') as HTMLElement;
    const sym = root.querySelector('.cw-sym') as HTMLElement;
    return root.hidden ? null : `${sym.dataset.item}${sym.classList.contains('off') ? '-' : '+'}`;
  });
  // 돌림판은 연출 · 카메라 도착 사이에 한 프레임씩 숨을 수 있다 — 설 때까지 잠깐 기다린 뒤 읽는다
  // (차례가 막 넘어온 프레임 · 도착 장면). 같은 차례의 돌림판이 한 프레임 동안 연속 두 번 선 뒤에 읽는다
  await page.waitForFunction(() => {
    const w = window as any;
    const pb = w.__battle.scene.debugPlayback;
    const ok = pb.phase === 'awaitingInput' && !pb.busy && !(document.getElementById('wheel') as HTMLElement).hidden;
    w.__wheelSteady = ok ? (w.__wheelSteady ?? 0) + 1 : 0;
    return w.__wheelSteady >= 3;
  }, null, { timeout: 20_000, polling: 'raf' }).catch(() => {});
  const first = await read();
  if (!first) {
    const why = await page.evaluate(() => {
      const sc = (window as any).__battle.scene;
      return `${sc.debugPlayback.phase}/busy ${sc.debugPlayback.busy}/flow ${sc.debugFlowStep}/active ${sc.debugPlayback.state.activeUnit}`;
    });
    console.log(`· 돌림판이 안 선다 — ${why}`);
    return [];
  }
  const out = [first];
  for (let i = 0; i < 12; i++) {
    await page.click('#wheel .cw-next');
    await page.waitForTimeout(30);
    const r = await read();
    if (!r || r.slice(0, -1) === first.slice(0, -1)) break;
    out.push(r);
  }
  return out;
};
/** 엔진이 낸 돌림판 — [고유기술] [일기토] [설전](쓸 수 있을 때만 맨 앞) + 여섯. 켜짐은 `commandsFor`(공격 · 아이템은 「열 수 있는가」) */
const WHEEL_SIX = ['move', 'attack', 'castTactic', 'useItem', 'meditate', 'endTurn'] as const;
const engineWheel = (st: any): string[] => {
  const c = commandsFor(st, 'P1');
  if (!c) return [];
  const on: Record<string, boolean> = {
    unique: c.unique, duel: c.duel, debate: c.debate,
    move: c.move, attack: c.attackOpen, castTactic: c.castTactic, useItem: c.useItemOpen, meditate: c.meditate, endTurn: c.endTurn,
  };
  return [...(['unique', 'duel', 'debate'] as const).filter((k) => c[k]), ...WHEEL_SIX].map((k) => `${k}${on[k] ? '+' : '-'}`);
};
/** 돌림판은 돈다 — 처음 명령이 어디든 같은 고리인가 */
const sameRing = (a: string[], b: string[]): boolean =>
  a.length === b.length && a.some((_, i) => [...a.slice(i), ...a.slice(0, i)].join() === b.join());

// ── 명령 돌림판 (전투 화면 개편 2 · 3단계, 2026-12-02) ─────────────
// 차례가 오면 **명령 선택**이다 — 장수 밑 한 칸에 돌림판. 이동 범위는 아직 없다(가운데를 눌러야 깔린다, 4차).
// 아래 칸 장수 카드는 명령 전에 **지금 차례 장수**(`self`) — 장수 팝업과 같은 속 (2026-10-07 기획자 지정).
if (snap.flow !== 'menu' || snap.boardMode !== 'idle') fail(`차례가 왔는데 명령 선택이 아니다 (${snap.flow}/${snap.boardMode})`);
if (!snap.wheel.shown) fail('차례가 왔는데 명령 돌림판이 안 선다');
if (snap.ctx.popup) fail(`명령 전인데 물음 팝업이 떠 있다 (${snap.ctx.view})`);
{
  const ring = await wheelList();
  const want = engineWheel(await page.evaluate(() => (window as any).__battle.scene.debugPlayback.state));
  if (!sameRing(ring, want)) fail(`돌림판의 고리가 엔진과 다르다: 화면 [${ring.join(' ')}] · 엔진 [${want.join(' ')}]`);
  if ((await probe())!.wheel.item !== ring[0]!.slice(0, -1)) fail('돌림판을 한 바퀴 돌렸는데 처음 명령으로 안 돌아온다');
  snap.wheel.item = ring[0]!.slice(0, -1);
  console.log(`✓ 돌림판 — 처음 [${ring[0]}] · 고리 [${ring.join(' ')}] = commandsFor`);
}
if (snap.card.view !== 'self' || snap.card.unit !== snap.activeUnit) {
  fail(`명령 전 장수 카드가 지금 차례 장수가 아니다 (${snap.card.view} · ${snap.card.unit} ≠ ${snap.activeUnit})`);
}
{
  const me = snap.units.find((u) => u.id === snap.activeUnit)!;
  const skill = combatantById.get(me.officer)?.uniqueSkill ?? '';
  if (snap.card.skill !== skill) fail(`장수 카드의 고유기술 줄이 데이터와 다르다: ${snap.card.skill} ≠ ${skill}`);
  if (snap.card.overflow > 1) fail(`아래 칸 장수 카드가 칸(#ctx)을 ${snap.card.overflow}px 넘친다`);
}
if ((await page.evaluate(() => (window as any).__battle.scene.debugChoosableCells().length)) !== 0) {
  fail('명령 전인데 판에 고를 칸이 칠해져 있다 — 이동 범위는 [이동]을 눌러야 깔린다');
}
console.log(`✓ 장수 카드 = 지금 차례 ${snap.activeUnit}(고유기술 = 데이터) · 물음 팝업 없음 · 이동 범위 없음`);

/**
 * 카메라가 멈출 때까지 기다린다.
 *
 * **28쪽에서 카메라가 움직이기 시작했다.** 100%↔200% 전환이 부드럽게 진행되는 동안
 * `worldView`가 매 프레임 달라져서, 그때 좌표를 재면 클릭이 옆 칸으로 간다.
 * 화면 좌표를 만들기 전에 반드시 거친다.
 */
const settle = async (ms = 3000): Promise<void> => {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (await page.evaluate(() => (window as any).__battle?.scene?.debugCameraSettled === true)) return;
    await page.waitForTimeout(60);
  }
};

/**
 * 격자 좌표 → 페이지 픽셀.
 *
 * Phaser의 줌은 원점이 아니라 **카메라 중심** 기준이라 `(world - scroll) * zoom`은 틀린다.
 * 지금 보이는 월드 사각형(`worldView`)에 대한 비율로 환산하는 쪽이 정확하다.
 *
 * **캔버스는 더 이상 화면 전체가 아니다** — 1:2 게임 프레임 가운데의 정사각 칸이라
 * 캔버스가 페이지 어디에 놓였는지(`getBoundingClientRect`)를 더해야 클릭 좌표가 맞는다.
 * 이걸 빼먹으면 클릭이 엉뚱한 칸으로 가고 "이동이 안 된다"로 잡힌다.
 */
const toScreen = (x: number, y: number) => page.evaluate(([px, py]: [number, number]) => {
  const scene = (window as any).__battle.scene;
  const cam = scene.cameras.main;
  const rect = (scene.game.canvas as HTMLCanvasElement).getBoundingClientRect();
  const v = cam.worldView;
  return {
    x: rect.left + ((px * 96 + 48 - v.x) / v.width) * rect.width,
    y: rect.top + ((py * 120 + 60 - v.y) / v.height) * rect.height,
  };
}, [x, y] as [number, number]);

/**
 * 판 위의 칸을 누른다 — 카메라가 멎기를 기다린 뒤 지금 보이는 자리로 환산한다.
 *
 * 카드 줄을 걷은 뒤(전투 UI 개편 2단계, 2026-10-06) 대상·장수를 고르는 통로는 판뿐이다.
 */
const clickCell = async (c: { x: number; y: number }): Promise<string> => {
  await settle();
  const at = await toScreen(c.x, c.y);
  // 그 자리에서 실제로 누르게 되는 것 — 캔버스가 아니면 판 위의 무언가(팝업 등)가 칸을 덮고 있다
  const hit = await page.evaluate(({ x, y }) => {
    const e = document.elementFromPoint(x, y) as HTMLElement | null;
    return e ? (e.tagName === 'CANVAS' ? 'canvas' : `${e.tagName.toLowerCase()}#${e.id}.${[...e.classList].join('.')} < ${e.closest('[id]')?.id ?? ''}`) : 'none';
  }, at);
  await page.mouse.click(at.x, at.y);
  return hit;
};

/** 물음 팝업의 단추 하나를 누른다 — [취소] `cancel` · [확인] `commit` */
const pressCtx = async (action: string): Promise<void> => {
  await page.click(`#ctx-flow button[data-action="${action}"]`);
  await page.waitForTimeout(150);
};

/**
 * 판에서 지금 고를 칸 **밖**의 빈 칸을 누른다 — [이동] · [공격] 중에는 물음 팝업이 없어 물리는 길이 이것뿐이다
 * (전투 화면 개편 2 · 4차 — 「범위 밖을 누르면 명령 선택으로」). 캔버스가 받는 자리만 고른다.
 */
const clickOutside = async (): Promise<void> => {
  await settle();
  const at = await page.evaluate(() => {
    const sc = (window as any).__battle.scene;
    const st = sc.debugPlayback.state;
    const rect = (sc.game.canvas as HTMLCanvasElement).getBoundingClientRect();
    const v = sc.cameras.main.worldView;
    const skip = new Set([
      ...(sc.debugChoosableCells() as { x: number; y: number }[]).map((c) => `${c.x},${c.y}`),
      ...Object.values(st.units as Record<string, any>).filter((u: any) => u.alive).map((u: any) => `${u.pos.x},${u.pos.y}`),
    ]);
    for (let y = 0; y < st.boardSize.y; y++) {
      for (let x = 0; x < st.boardSize.x; x++) {
        if (skip.has(`${x},${y}`)) continue;
        const px = rect.left + ((x * 96 + 48 - v.x) / v.width) * rect.width;
        const py = rect.top + ((y * 120 + 60 - v.y) / v.height) * rect.height;
        if (document.elementFromPoint(px, py)?.tagName === 'CANVAS') return { x: px, y: py };
      }
    }
    return null;
  });
  if (!at) fail('고를 칸 밖의 빈 칸이 화면에 없다');
  await page.mouse.click(at!.x, at!.y);
  await page.waitForTimeout(150);
};

/** 명령 선택으로 되돌린다 — 물음 팝업이 있으면 [취소], 없으면(이동 · 공격) 범위 밖을 누른다 */
const backToMenu = async (): Promise<void> => {
  for (let k = 0; k < 4; k++) {
    const s = await probe();
    if (!s || s.flow === 'menu' || s.phase !== 'awaitingInput') return;
    if (await page.$('#askpop:not(.hidden) #ctx-flow button[data-action="cancel"]')) await pressCtx('cancel');
    else await clickOutside();
  }
};

/**
 * 돌림판의 명령 하나에 들어간다 — 명령 선택으로 돌린 뒤 〉로 그 심볼까지 돌리고 가운데를 누른다(4차 — 돌리기만으로는 안 들어간다).
 * 돌림판은 연출이 도는 동안 · 명령 안에 있는 동안 숨는다 — 설 때까지 기다린다.
 */
const pressCmd = async (item: string): Promise<void> => {
  await backToMenu();
  await page.waitForFunction(() => !(document.getElementById('wheel') as HTMLElement).hidden, null, { timeout: 15_000 })
    .catch(() => fail(`[${item}]을 누르려는데 돌림판이 안 선다`));
  for (let k = 0; k < 12; k++) {
    if (await page.evaluate(() => (document.querySelector('#wheel .cw-sym') as HTMLElement).dataset.item) === item) break;
    await page.click('#wheel .cw-next');
    await page.waitForTimeout(30);
  }
  if (await page.evaluate(() => (document.querySelector('#wheel .cw-sym') as HTMLElement).dataset.item) !== item) {
    fail(`돌림판을 돌려도 [${item}]이 안 선다`);
  }
  await page.click('#wheel .cw-sym');
  await page.waitForTimeout(150);
};

/**
 * 「대기」로 턴을 끝낸다 — 돌림판 [대기] → 확인창 [확인] (4단계부터 대기도 확인창을 지난다, 96쪽).
 * 이동한 뒤 할 것이 없으면 흐름이 이미 「차례를 마칩니다」를 띄워 두었다(`autoWait`) — 그대로 [확인].
 */
const endTurnNow = async (): Promise<void> => {
  const s = await probe();
  if (s?.phase !== 'awaitingInput' || s.busy) return;
  if (!(s.ctx.view === 'confirm' && s.ctx.kind === 'endTurn')) {
    const c = commandsFor(await page.evaluate(() => (window as any).__battle.scene.debugPlayback.state), 'P1');
    if (!c?.endTurn) return;
    await pressCmd('endTurn');
  }
  await pressCtx('commit');
};

/** 그 단계가 올 때까지 기다린다 */
const wait = async (want: string, ms = 20_000) => {
  const until = Date.now() + ms;
  let s = await probe();
  while (s?.phase !== want && Date.now() < until) {
    // AI가 일기토 · 설전을 걸어 오면(2026-11-05~) 거절하고, 합이 열려 있으면 도망한다 — 대결은 `smoke:duel`이 본다.
    // 안 그러면 응답 10초 · 합 열 번을 실시간으로 기다리다 이 검사들의 마감이 먼저 온다
    if ((s?.phase === 'answering' || s?.phase === 'dueling') && !s.busy && want !== s.phase) {
      const intent = s.phase === 'answering' ? { t: 'answerChallenge', accept: false } : { t: 'duelFlee' };
      await page.evaluate((i) => (window as any).__battle.scene.debugPlayback.submit(i), intent);
    }
    await page.waitForTimeout(150);
    s = await probe();
  }
  return s;
};

/**
 * 공격 확인창 (95쪽) — 대상을 고르면 바로 쏘지 않고 「XXX을 공격합니다 · 데미지 · 치명타」를 띄운다.
 * 숫자는 엔진의 `forecastAttack()`과 같아야 하고, [취소]는 대상 선택 → 명령 선택으로 한 단계씩 돌아간다.
 * [공격]을 눌러 대상 칸이 칠해진 상태에서 부른다.
 */
const checkAttackConfirm = async (cells: { x: number; y: number }[]): Promise<void> => {
  const units = () => page.evaluate(() => {
    const st = (window as any).__battle.scene.debugPlayback.state;
    return Object.fromEntries(Object.values(st.units as Record<string, any>).map((u: any) => [u.id, u.hp]));
  });
  const hpBefore = await units();
  await clickCell(cells[0]!);
  await page.waitForTimeout(250);
  const ask = (await probe())!;
  if (ask.ctx.view !== 'confirm' || ask.ctx.kind !== 'attack') fail(`공격 대상을 골랐는데 확인창이 아니다 (${ask.ctx.view}/${ask.ctx.kind})`);
  // 확인창의 숫자 = 엔진이 미리 잰 값
  const want = await page.evaluate(() => {
    const sc = (window as any).__battle.scene;
    return { state: sc.debugPlayback.state, target: sc.debugCameraCue().cell };
  });
  const tgt = Object.values(want.state.units as Record<string, any>)
    .find((u: any) => u.alive && u.pos.x === cells[0]!.x && u.pos.y === cells[0]!.y) as any;
  const f = forecastAttack(want.state, want.state.activeUnit, tgt.id)!;
  const rows = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#ctx-flow .cx-rate')]
    .map((r) => [(r as HTMLElement).dataset.kind, r.querySelector('.v')?.textContent ?? ''])));
  if (f.execute ? rows['execute'] === undefined : rows['damage'] !== `${f.normal}-${f.critical}`) {
    fail(`확인창 데미지가 엔진과 다르다: ${JSON.stringify(rows)} vs ${f.normal}-${f.critical}`);
  }
  if (!f.execute && rows['critical'] !== `${f.criticalRate}%`) fail(`확인창 치명타가 엔진과 다르다: ${rows['critical']} vs ${f.criticalRate}%`);
  if (ask.camera.cell?.x !== tgt.pos.x || ask.camera.cell?.y !== tgt.pos.y) fail('공격 확인창인데 카메라가 대상을 비추지 않는다');
  if (JSON.stringify(await units()) !== JSON.stringify(hpBefore)) fail('확인창만 떴는데 HP가 변했다');
  console.log(`✓ 공격 확인창 — 데미지 ${rows['damage'] ?? '즉사'} · 치명타 ${rows['critical'] ?? '-'} (= forecastAttack) · 카메라가 대상`);

  // [취소]는 한 단계 뒤로 — 대상 선택으로
  await pressCtx('cancel');
  const back = (await probe())!;
  if (back.flow !== 'attack') fail('확인창 [취소]가 대상 선택으로 돌아가지 않는다');
  // 대상 선택에는 물음 팝업이 없다(4차) — 범위 밖을 누르면 명령 선택
  if (back.ctx.popup) fail(`공격 대상 선택인데 물음 팝업이 떠 있다 (${back.ctx.view})`);
  await clickOutside();
  if ((await probe())!.flow !== 'menu') fail('공격 범위 밖을 눌렀는데 명령 선택으로 돌아가지 않는다');
  console.log('✓ 공격 확인창 [취소] → 대상 선택(팝업 없음) → 범위 밖 → 명령 선택, 아무도 맞지 않음');
};

// 돌림판 [이동]을 누르면 이동 범위가 깔린다. 물음 팝업은 없다 — 돌림판이 숨고, 범위 밖을 누르면 명령 선택(4차, 2026-12-02)
await pressCmd('move');
{
  const armed = (await probe())!;
  if (armed.flow !== 'move' || armed.boardMode !== 'move') fail(`[이동]을 눌러도 이동 모드가 아니다 (${armed.flow})`);
  if (armed.ctx.popup) fail(`[이동] 뒤 물음 팝업이 떠 있다 (${armed.ctx.view})`);
  if (armed.wheel.shown) fail('[이동]에 들어갔는데 돌림판이 남아 있다 — 명령 안에서는 숨는다');
  const cells = await page.evaluate(() => (window as any).__battle.scene.debugChoosableCells().length as number);
  if (cells !== armed.moves.length) fail(`칠한 이동 칸(${cells})이 엔진 후보(${armed.moves.length})와 다르다`);
  // 이동은 판 전체로 물러나지 않는다 — 장수를 가로 · 세로 8칸으로 비춘다(4차 5)
  if (armed.camera.scale <= 1 || armed.camera.cell?.x !== armed.pos!.x || armed.camera.cell?.y !== armed.pos!.y) {
    fail(`이동 칸을 고르는데 카메라가 그 장수를 확대해 비추지 않는다 (${JSON.stringify(armed.camera)})`);
  }
  // 범위 밖을 누르면 명령 선택으로 — 이동 범위가 걷히고 돌림판이 다시 선다
  await clickOutside();
  const back = (await probe())!;
  if (back.flow !== 'menu' || !back.wheel.shown || back.card.view !== 'self') {
    fail(`범위 밖을 눌렀는데 명령 선택이 아니다 (${back.flow} · 돌림판 ${back.wheel.shown} · 카드 ${back.card.view})`);
  }
  console.log(`✓ [이동] → 이동 범위 ${cells}칸 · ×${armed.camera.scale} · 돌림판 숨음 · 범위 밖 → 명령 선택`);
}
await pressCmd('move');

const dest = snap.moves[0]!;
await settle();
const screen = await toScreen(dest.x, dest.y);

const before = snap.pos!;
await page.mouse.click(screen.x, screen.y);
// 칸을 누르면 장수가 미리 걸어가 서고 「이동을 확정하시겠습니까?」 [취소][확정] (2026-10-09) — 엔진에는 아직 안 갔다
{
  const previewAt = () => page.evaluate((id) => (window as any).__battle.scene.debugPoseCell(id), snap.activeUnit);
  await page.waitForFunction(() => (document.getElementById('ctx-flow') as HTMLElement)?.dataset.kind === 'move', null, { timeout: 5000 })
    .catch(() => {});
  let ask = (await probe())!;
  if (ask.ctx.view !== 'confirm' || ask.ctx.kind !== 'move' || !ask.ctx.popup) fail(`칸을 눌렀는데 이동 확정을 묻지 않는다 (${ask.ctx.view}/${ask.ctx.kind})`);
  if (ask.pos?.x !== before.x || ask.pos?.y !== before.y) fail('확정 전인데 엔진의 자리가 벌써 바뀌었다');
  // 두 층 — 위 [취소] · 맨 아래 [확정], 폭 전체 (2026-10-09). 확인창은 전부 한 꼴(5차, 2026-12-03)
  const moveStack = await page.evaluate(() => {
    const box = (a: string) => (document.querySelector(`#ctx-flow button[data-action="${a}"]`) as HTMLElement).getBoundingClientRect();
    const row = (document.querySelector('#ctx-flow .cx-buttons') as HTMLElement).getBoundingClientRect();
    const ok = box('commit'), no = box('cancel');
    return { okBelow: no.bottom <= ok.top + 1, full: Math.min(ok.width, no.width) >= row.width - 2, sameH: Math.abs(ok.height - no.height) < 1 };
  });
  if (!moveStack.okBelow || !moveStack.full || !moveStack.sameH) fail(`이동 확정 단추가 두 층 · 같은 크기가 아니다: ${JSON.stringify(moveStack)}`);
  await page.waitForFunction(([id, x, y]) => {
    const c = (window as any).__battle.scene.debugPoseCell(id);
    return c && c.x === x && c.y === y;
  }, [snap.activeUnit, dest.x, dest.y] as const, { timeout: 5000 }).catch(() => {});
  const shown = await previewAt();
  if (shown?.x !== dest.x || shown?.y !== dest.y) fail(`미리보기 장수가 도착 칸에 서 있지 않다 (${JSON.stringify(shown)})`);
  // [취소] → 곧바로 출발점으로, 다시 위치 선택
  await pressCtx('cancel');
  ask = (await probe())!;
  if (ask.flow !== 'move') fail(`이동 확정 [취소] 뒤 위치 선택으로 돌아가지 않았다 (${ask.flow})`);
  if ((await previewAt()) !== null) fail('[취소]했는데 장수가 출발점으로 돌아오지 않았다');
  // [취소]하면 카메라가 출발 칸으로 붙는다(5차) — 옛 화면의 좌표를 쓰지 않고 다시 잰다
  await clickCell(dest);
  await page.waitForFunction(() => (document.getElementById('ctx-flow') as HTMLElement)?.dataset.kind === 'move', null, { timeout: 5000 })
    .catch(() => {});
  await pressCtx('commit');
  console.log(`✓ 이동 칸 → 미리 걸어가 서고 「이동을 확정…」 · [취소] → 출발점 · 다시 → [확정]`);
}
// 고정 시간으로 기다리지 않는다 — 연출 시간표가 바뀌면(2026-08-13에 +0.3초) 조용히
// 어긋난다. `settle()`은 자세·대화·카메라가 모두 멎기를 기다린다.
await settle();
await page.waitForFunction(() => {
  const pb = (window as any).__battle.scene.debugPlayback;
  return pb.phase === 'awaitingInput' && !pb.busy;
}, null, { timeout: 10_000 }).catch(() => {});

const after = (await probe())!;
if (after?.pos?.x !== dest.x || after.pos.y !== dest.y) {
  fail(`클릭이 이동으로 이어지지 않았다: (${before.x},${before.y}) → 기대 (${dest.x},${dest.y}), 실제 (${after?.pos?.x},${after?.pos?.y})`);
}
console.log(`✓ 클릭 → [확정] → 이동 — (${before.x},${before.y}) → (${dest.x},${dest.y})`);
if (!after.moved) fail('activeTurn.moved가 서지 않았다');

/*
 * 이동한 뒤 — 할 것이 남았으면 명령 선택(돌림판의 [이동]은 꺼짐), 칠 적이 닿으면 [공격]을 미리 눌러 두고(2026-10-28),
 * 아무것도 없으면 「차례를 마칩니다」를 미리 띄운다(`autoWait`, 2026-10-12). 셋 중 무엇인지는 엔진이 정한다.
 */
{
  const c = commandsFor(await page.evaluate(() => (window as any).__battle.scene.debugPlayback.state), 'P1')!;
  const idle = !(c.attack || c.meditate || c.castTactic || c.useItem || c.unique);
  const want = c.attack ? 'attack' : idle ? 'confirm' : 'menu';
  if (after.flow !== want) fail(`이동한 뒤 흐름이 ${after.flow}다 — 엔진으로는 ${want}여야 한다`);
  if (want === 'confirm' && after.ctx.kind !== 'endTurn') fail(`할 것이 없는데 「차례를 마칩니다」가 아니다 (${after.ctx.kind})`);
  if (want === 'menu') {
    const ring = await wheelList();
    if (!ring.includes('move-')) fail(`실제로 움직인 뒤인데 돌림판의 [이동]이 켜져 있다: [${ring.join(' ')}]`);
  }
  console.log(`✓ 이동 후 → ${want === 'confirm' ? '「차례를 마칩니다」 미리 띄움' : want === 'attack' ? '[공격] 미리 누름' : '명령 선택 (이동 꺼짐)'} = 엔진`);
  // 이동만 한 상태에서 턴을 끝낼 수 있어야 한다 — 공격 대상이 없고 MP도 가득이면 유효한 의도가 「대기」 하나뿐이라, 이게 잠기면 교착이다
  if (!c.endTurn) fail('「대기」가 잠겨 있다 — 이동만 하면 화면이 멈춘다');
}
const t0 = after.time;
// 대기 → 확인창 「차례를 마칩니다」 (96쪽). [확인] 전에는 시간이 안 흐른다
if (!(after.ctx.view === 'confirm' && after.ctx.kind === 'endTurn')) await pressCmd('endTurn');
{
  const ask = (await probe())!;
  if (ask.ctx.view !== 'confirm' || ask.ctx.kind !== 'endTurn') fail(`[대기] 뒤 확인창이 아니다 (${ask.ctx.view}/${ask.ctx.kind})`);
  if (ask.time !== t0 || ask.activeUnit !== after.activeUnit) fail('[대기] 확인창만 떴는데 차례가 넘어갔다');
  // 두 층 — 위 [취소] · 맨 아래 [확인], 한 단추가 폭 전체 (2026-10-09 — 진행하는 단추가 맨 아래). 「있는가」가 아니라 「제자리에 있는가」를 잰다
  const stack = await page.evaluate(() => {
    const box = (a: string) => (document.querySelector(`#ctx-flow button[data-action="${a}"]`) as HTMLElement).getBoundingClientRect();
    const row = (document.querySelector('#ctx-flow .cx-buttons') as HTMLElement).getBoundingClientRect();
    const ok = box('commit'), no = box('cancel');
    return { okBelow: no.bottom <= ok.top + 1, full: Math.min(ok.width, no.width) >= row.width - 2 };
  });
  if (!stack.okBelow || !stack.full) fail(`「차례를 마칩니다」 단추가 두 층이 아니다: ${JSON.stringify(stack)}`);
}
await pressCtx('commit');
await page.waitForTimeout(2500);
const ended = (await probe())!;
if (!ended || ended.time <= t0) fail(`턴 종료 후에도 시간이 흐르지 않았다 (${t0} → ${ended?.time})`);
console.log(`✓ [대기] → 확인 「차례를 마칩니다」 → 시간 진행 (${t0} → ${ended.time}), 다음 제어권 ${ended.activeUnit}`);

// ── 정보 줄 (전투 화면 개편 2 · 1단계 · 2차, 2026-12-02) ──────────
// [일 수] [타이머 | 턴 스틸] [북군 SP · 신청권 · 덱] [남군 SP · 신청권 · 덱] — 옛 게임 정보(`#gameinfo`, pptx 93쪽)를 갈음했다.
// 내 차례면 타이머(AI 대전은 마감이 없다 — `data-left="-"`), 상대 차례면 턴 스틸(내가 가져온 횟수 · AI 대전은 언제나 꺼짐).
// [나가기](= 항복)는 머리 줄(`#bexit`)로 갔고 내 차례에만 켠다.
/** 정보 줄을 엔진과 맞춘다 — 상태를 다시 계산하지 않고 그려진 `data-*`를 읽는다 */
const checkInfoBar = async (where: string): Promise<string> => {
  const s = (await probe())!;
  const st = await page.evaluate(() => {
    const pb = (window as any).__battle.scene.debugPlayback;
    return { p1: pb.state.sp.P1 as number, p2: pb.state.sp.P2 as number, skips: pb.state.skips.P1 as number, busy: pb.busy as boolean };
  });
  const hud = s.hud;
  if (!/^\d+\.\d$/.test(hud.day) || !hud.dayLabel) fail(`${where} — 정보 줄 일 수가 이상하다: "${hud.day}" · "${hud.dayLabel}"`);
  if (Number(hud.north) !== Math.floor(st.p2) || Number(hud.south) !== Math.floor(st.p1)) {
    fail(`${where} — 정보 줄 SP가 상태와 다르다 — 화면 북${hud.north}/남${hud.south}, 실제 P2 ${st.p2}/P1 ${st.p1}`);
  }
  if (s.phase === 'awaitingInput') {
    if (hud.timer !== '-' || hud.steal !== '') fail(`${where} — 내 차례인데 정보 줄이 타이머 「-」가 아니다 (타이머 ${hud.timer} · 턴 스틸 ${hud.steal})`);
    if (hud.exit !== !st.busy) fail(`${where} — 내 차례인데 [나가기]가 ${hud.exit ? '켜져' : '꺼져'} 있다 (연출 ${st.busy})`);
  } else if (s.phase === 'aiThinking') {
    // AI 대전에는 제어 마감이 없다 — [턴 가져오기]는 언제나 꺼져 있다 (확정 8)
    if (hud.steal !== `${st.skips}-`) fail(`${where} — 상대 차례인데 턴 스틸이 「${st.skips}/3 · 꺼짐」이 아니다: "${hud.steal}"`);
    if (hud.exit) fail(`${where} — 상대 차례인데 [나가기]가 켜져 있다`);
  }
  return `${hud.dayLabel} · 북 SP ${hud.north} · 남 SP ${hud.south} · ${hud.timer ? `타이머 ${hud.timer}` : `턴 스틸 ${hud.steal}`}`;
};
{
  const where = await checkInfoBar('턴을 넘긴 뒤');
  if (await page.locator('#hud, #gameinfo').count() > 0) fail('옛 상단 HUD(#hud) · 게임 정보(#gameinfo)가 남아 있다');
  console.log(`✓ 정보 줄 — ${where}`);
}

// ── 차례 줄 · 순서 트랙 (전투 화면 개편 2 · 1단계 · 2차) ─────────────
// 차례 줄 = 「차례」 · [도시 이름(아군 쪽빛 · 적군 주홍)] · [기물 + 장수 이름] — 엔진의 `activeUnit`.
// 순서 트랙 = 장수가 오른쪽에서 결승선(왼쪽)으로 달린다 — 남은 WT가 곧 거리. 순서 공(`data-rank`)은 지금 차례가 1, 나머지는 WT 순.
// 옛 순서 판(`#order`)은 배치 · 정찰에만 선다.
{
  const mine = await wait('awaitingInput', 60_000);
  if (mine?.phase !== 'awaitingInput') fail('순서 트랙을 볼 내 차례가 오지 않았다');
  // 결승선 판독(도착 장면)이 끝나 트랙이 선 뒤에 잰다 — 연출 길이를 적지 않고 트랙의 걸음을 본다
  await page.waitForFunction(() => {
    const sc = (window as any).__battle.scene;
    return !sc.debugPlayback.busy && sc.race.debugStep().step === 'arrived';
  }, null, { timeout: 10_000 }).catch(() => {});
  await page.waitForTimeout(400);
  const tr = await page.evaluate(() => {
    const sc = (window as any).__battle.scene;
    const st = sc.debugPlayback.state;
    const runners = [...document.querySelectorAll('#race .rt-runner')].map((e) => {
      const r = e as HTMLElement;
      return { unit: r.dataset.unit ?? '', side: r.dataset.side ?? '', rank: Number(r.dataset.rank), active: r.dataset.active === '1',
        off: r.dataset.off === '1', left: parseFloat(r.style.left), piece: (r.querySelector('[data-piece]') as HTMLElement | null)?.dataset.piece ?? '' };
    });
    const line = document.querySelector('#turnline .tl-unit') as HTMLElement | null;
    const city = document.querySelector('#turnline .tl-city') as HTMLElement | null;
    return {
      state: st, runners,
      line: { unit: line?.dataset.unit ?? '', side: line?.dataset.side ?? '', city: city?.dataset.side ?? '', cityHidden: !!city?.hidden,
        name: document.querySelector('#turnline .tl-city-name')?.textContent ?? '' },
      orderShown: getComputedStyle(document.getElementById('order')!).display !== 'none',
    };
  });
  const st = tr.state;
  const alive = Object.values(st.units as Record<string, any>).filter((u: any) => u.alive).map((u: any) => u.id as string);
  // 차례 줄
  if (tr.line.unit !== st.activeUnit) fail(`차례 줄의 장수(${tr.line.unit})가 지금 차례(${st.activeUnit})가 아니다`);
  if (tr.line.side !== 'mine' || tr.line.city !== 'mine' || tr.line.cityHidden || !tr.line.name) fail(`내 차례인데 차례 줄이 아군 도시가 아니다: ${JSON.stringify(tr.line)}`);
  // 순서 트랙 — 산 장수 전원이 달린다
  if (tr.runners.map((r) => r.unit).sort().join() !== [...alive].sort().join()) {
    fail(`순서 트랙의 기물이 산 장수 전원이 아니다: 화면 [${tr.runners.map((r) => r.unit)}] · 엔진 [${alive}]`);
  }
  const ranked = [...tr.runners].sort((a, b) => a.rank - b.rank);
  if (ranked.map((r) => r.rank).join() !== ranked.map((_, i) => i + 1).join()) fail(`순서 공이 1부터 이어지지 않는다: ${ranked.map((r) => r.rank)}`);
  if (ranked[0]!.unit !== st.activeUnit || !ranked[0]!.active) fail(`순서 공 1이 지금 차례(${st.activeUnit})가 아니다: ${ranked[0]!.unit}`);
  if (tr.runners.filter((r) => r.active).length !== 1) fail('결승선 네온이 한 기물에만 서야 한다');
  // 나머지는 엔진의 WT 순 — 같은 WT는 어느 쪽이 먼저여도 된다
  for (let i = 2; i < ranked.length; i++) {
    const a = st.units[ranked[i - 1]!.unit].wt, b = st.units[ranked[i]!.unit].wt;
    if (a > b + 1e-6) fail(`순서 공이 엔진 WT 순이 아니다: ${ranked[i - 1]!.unit}(${a}) 뒤에 ${ranked[i]!.unit}(${b})`);
  }
  for (const r of tr.runners) {
    if (r.piece !== st.units[r.unit].piece) fail(`${r.unit} 기물 아이콘이 다르다: ${r.piece}`);
    if (r.side !== (st.units[r.unit].side === 'P1' ? 'mine' : 'foe')) fail(`${r.unit} 진영 색이 틀렸다: ${r.side}`);
  }
  // 자리 — 결승선에 가까울수록 왼쪽. WT 순으로 자리도 오른쪽으로(축 너머 금테 원은 오른쪽 끝에 함께 선다)
  for (let i = 1; i < ranked.length; i++) {
    if (ranked[i]!.left < ranked[i - 1]!.left - 0.01) fail(`순서 트랙에서 ${ranked[i]!.unit}이 앞 순서(${ranked[i - 1]!.unit})보다 왼쪽에 섰다`);
  }
  if (tr.orderShown) fail('전투 중인데 옛 순서 판(#order)이 보인다 — 배치 · 정찰에만 선다');
  console.log(`✓ 차례 줄 = ${st.activeUnit}(아군 「${tr.line.name}」) · 순서 트랙 ${tr.runners.length}기 — 공 1 = 지금 차례, 나머지 = 엔진 WT 순 · 자리도 그 순`);

  // 기물을 누르면 카메라가 그 장수에게 가고 장수 팝업이 뜬다 (옛 순서 판의 줄과 같은 길 — 2026-10-06 기획자 확정)
  // 축 너머(`data-off`)의 기물은 오른쪽 끝에 겹쳐 선다 — 맨 위에 보이는(누를 수 있는) 기물 하나를 고른다
  const pickId = await page.evaluate((ids) => ids.find((id) => {
    const el = document.querySelector(`#race .rt-runner[data-unit="${id}"]`) as HTMLElement;
    const b = el.getBoundingClientRect();
    return document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)?.closest('.rt-runner') === el;
  }) ?? null, ranked.slice(1).map((r) => r.unit));
  if (!pickId) fail('순서 트랙에서 누를 수 있는(가려지지 않은) 다른 기물이 없다');
  const pick = ranked.find((r) => r.unit === pickId)!;
  await page.click(`#race .rt-runner[data-unit="${pick.unit}"]`);
  await page.waitForTimeout(300);
  const focused = await page.evaluate((id) => {
    const scene = (window as any).__battle.scene;
    return {
      focus: scene.debugOrderFocus as string | null,
      cue: scene.debugCameraCue() as { scale: number; cell: { x: number; y: number } | null },
      pos: scene.debugPlayback.state.units[id].pos as { x: number; y: number },
      popup: (() => {
        const p = document.getElementById('unitpop') as HTMLElement;
        return p.classList.contains('hidden') ? '' : p.dataset.unit ?? '';
      })(),
      ring: !!document.querySelector(`#race .rt-runner.focused[data-unit="${id}"]`),
    };
  }, pick.unit);
  if (focused.focus !== pick.unit) fail(`순서 트랙 기물을 눌렀는데 카메라 대상이 ${focused.focus}이다`);
  if (!focused.cue.cell || focused.cue.cell.x !== focused.pos.x || focused.cue.cell.y !== focused.pos.y) {
    fail(`카메라가 그 장수(${focused.pos.x},${focused.pos.y})를 겨누지 않는다: ${JSON.stringify(focused.cue)}`);
  }
  if (focused.cue.scale <= 1) fail(`기물을 눌렀는데 확대되지 않았다 (scale ${focused.cue.scale})`);
  if (focused.popup !== pick.unit) fail(`기물을 눌렀는데 그 장수의 팝업이 안 떴다 (${focused.popup})`);
  if (!focused.ring) fail('고른 기물에 테가 없다');
  await page.click(`#race .rt-runner[data-unit="${pick.unit}"]`);
  await page.waitForTimeout(200);
  if (await page.evaluate(() => (window as any).__battle.scene.debugOrderFocus) !== null) fail('같은 기물을 다시 눌러도 카메라 고정이 안 풀린다');
  if (await page.evaluate(() => !document.getElementById('unitpop')!.classList.contains('hidden'))) fail('같은 기물을 다시 눌렀는데 장수 팝업이 남아 있다');
  console.log(`✓ 순서 트랙 기물 → 카메라 ${pick.unit} (${focused.pos.x},${focused.pos.y}) ×${focused.cue.scale} + 장수 팝업, 다시 누르면 둘 다 풀림`);
  console.log(`✓ 정보 줄(내 차례) — ${await checkInfoBar('내 차례')}`);
}

// ── 화면 칸 (전투 화면 개편 2, 2026-12-02) ─────────────────────
// 머리 줄 / 위 칸(정보 줄 · 차례 줄 · 순서 트랙) / 판 / 아래 칸(장수 카드). 물음 팝업 · 돌림판 · 장수 팝업은 **판 안**에 뜬다.
// 옛 판(명령 판 · 순서 판)은 전투 중 숨고, 걷은 판(`#gameinfo` · `#control` · `#dialog` · `#prep` · `#inspect`)은 없다.
{
  const stage = await page.evaluate(() => {
    const r = (id: string) => {
      const el = document.getElementById(id);
      if (!el || getComputedStyle(el).display === 'none') return null;
      const b = el.getBoundingClientRect();
      return { top: b.top, bottom: b.bottom, left: b.left, right: b.right, w: b.width, h: b.height };
    };
    const inside = (id: string, host: string) => !!document.getElementById(id)?.closest(`#${host}`);
    return {
      bhead: r('bhead'), top: r('top'), infobar: r('infobar'), turnline: r('turnline'), race: r('race'),
      board: r('board'), bottom: r('bottom'), ctx: r('ctx'), cmd: r('cmd'), order: r('order'),
      homes: { prep: inside('ctx-prep', 'board'), flow: inside('ctx-flow', 'askpop'), ask: inside('askpop', 'board'),
        wheel: inside('wheel', 'board'), card: inside('ctx-card', 'bottom') },
      gone: ['gameinfo', 'control', 'dialog', 'prep', 'inspect', 'cmd'].filter((id) => document.getElementById(id)),
      strips: document.querySelectorAll('.strip, .uc, #cards-north, #cards-south').length,
    };
  });
  for (const k of ['bhead', 'top', 'infobar', 'turnline', 'race', 'board', 'bottom', 'ctx'] as const) {
    const b = stage[k];
    if (!b || b.w < 10 || b.h < 10) fail(`화면의 #${k} 칸이 서 있지 않다: ${JSON.stringify(b)}`);
  }
  if (stage.cmd || stage.order) fail(`전투 중인데 명령 판 · 순서 판이 보인다 (cmd ${!!stage.cmd} · order ${!!stage.order})`);
  const { bhead, infobar, turnline, race, board, bottom } = stage as Required<{ [K in keyof typeof stage]: NonNullable<(typeof stage)[K]> }>;
  const seq = [bhead, infobar, turnline, race, board, bottom];
  for (let i = 1; i < seq.length; i++) {
    if (seq[i - 1]!.bottom > seq[i]!.top + 1) fail(`머리 줄 · 정보 줄 · 차례 줄 · 순서 트랙 · 판 · 아래 칸이 위에서 아래로 겹치지 않고 서지 않는다 (${i - 1}번 바닥 ${seq[i - 1]!.bottom} > ${i}번 위 ${seq[i]!.top})`);
  }
  // 아래 칸의 장수 정보 판은 프레임의 좌우 끝 · 바닥까지 (2026-12-15 기획자)
  const fr = await page.evaluate(() => { const b = document.getElementById('frame')!.getBoundingClientRect(); return { l: b.left, r: b.right, b: b.bottom }; });
  const ctx = stage.ctx!;
  if (Math.abs(ctx.left - fr.l) > 1 || Math.abs(ctx.right - fr.r) > 1 || Math.abs(ctx.bottom - fr.b) > 1) fail(`장수 정보 판이 화면 좌우 · 바닥에 안 붙는다: ${JSON.stringify({ ctx, fr })}`);
  if (stage.strips > 0) fail(`카드 줄이 남아 있다 (${stage.strips}개)`);
  if (Object.values(stage.homes).some((x) => !x)) fail(`칸의 자리가 어긋난다: ${JSON.stringify(stage.homes)}`);
  if (stage.gone.length > 0) fail(`걷은 옛 판이 남아 있다: #${stage.gone.join(', #')}`);
  console.log(`✓ 화면 칸 — 머리 ${bhead.h.toFixed(0)} · 정보 ${infobar.h.toFixed(0)} · 차례 ${turnline.h.toFixed(0)} · 트랙 ${race.h.toFixed(0)} · 판 ${board.w.toFixed(0)}×${board.h.toFixed(0)} · 아래 ${bottom.h.toFixed(0)}px, 물음 · 돌림판은 판 안`);
}
// ── 시스템 메시지 (pptx 98쪽 · 전투 UI 개편 6단계) ─────────────
// 이벤트 → 문장 변환이 죽으면 여기서 걸린다. 판은 굴러가는데 메시지만 비는 상태다.
// 판 왼쪽 위에 **최대 3줄**, 첫 줄은 [...](전투 기록) — 찍히는 동안 숨는다.
{
  /*
   * **새 줄이 뜰 때까지 기다린다** — 줄은 4초 뒤 사라진다. 턴을 넘긴 뒤 다음 차례가
   * 또 사람이면(2026-09-27 동점 순번으로 seed 3의 순서가 바뀌어 그렇게 됐다) 아무도
   * 행동하지 않아 이동 때 뜬 줄만 사라진 채로 남는다 — 「기록에만 있다」가
   * 거짓으로 걸린다. 사람 차례면 넘겨서 AI가 움직이게 한다.
   *
   * 기다리는 동안 [...]의 두 갈래(대기 줄이 있을 때 숨음 · 다 찍히면 드러남)를 **둘 다 본** 것을 센다 —
   * 한쪽만 보고 통과하면 「늘 숨김」이나 「늘 보임」으로 깨져도 안 잡힌다.
   */
  const until = Date.now() + 20000;
  let seen = ended.log;
  // 동시에 뜬 줄 수는 **페이지 안에서 프레임마다** 잰다 — 밖에서 60ms마다 들여다보면 쌓인 순간을 놓쳐
  // 「최대 1줄」로 나오고, 그러면 「3줄을 넘지 않는다」가 아무것도 확인하지 않는다(실측: 실제로는 대개 3줄이 떠 있다)
  await page.evaluate(() => {
    const w = window as any;
    w.__logMax = 0; w.__logStop = false;
    const tick = () => {
      w.__logMax = Math.max(w.__logMax, document.querySelectorAll('#log .log-line').length);
      if (!w.__logStop) requestAnimationFrame(tick);
    };
    tick();
  });
  let maxShown = 0;
  const moreSeen = { hiddenWhilePending: false, shownWhenDrained: false, shownWhilePending: false };
  const note = (l: typeof seen): void => {
    if (l.pending > 0 && l.more === 'hidden') moreSeen.hiddenWhilePending = true;
    if (l.pending > 0 && l.more === 'shown') moreSeen.shownWhilePending = true;
    if (l.pending === 0 && l.lines.length > 0 && l.more === 'shown') moreSeen.shownWhenDrained = true;
  };
  note(seen);
  while ((seen.lines.length === 0 || maxShown < 2 || !moreSeen.hiddenWhilePending || !moreSeen.shownWhenDrained)
    && Date.now() < until) {
    await endTurnNow();
    // 대기 줄이 생기는 순간을 놓치지 않게 촘촘히 본다 — 한 행동의 말은 1초 남짓에 다 찍힌다
    for (let k = 0; k < 10; k++) {
      await page.waitForTimeout(60);
      seen = (await probe())!.log;
      note(seen);
    }
    maxShown = await page.evaluate(() => (window as any).__logMax as number);
  }
  await page.evaluate(() => { (window as any).__logStop = true; });
  if (seen.lines.length === 0) fail('행동이 있었는데 시스템 메시지가 비어 있다');
  if (maxShown === 0) fail('메시지가 기록에만 있고 화면에 그려지지 않았다');
  // **동시에 최대 3줄** (98쪽) — 넷째 줄이 오면 맨 위가 빠진다
  if (maxShown > 3) fail(`메시지가 ${maxShown}줄 떠 있다 — 동시에 최대 3줄이다`);
  if (maxShown < 2) fail('메시지가 한 줄씩만 떴다 — 쌓이는(밀어 올리는) 모습을 못 봤다');
  if (seen.more === 'none') fail('메시지 자리에 [...]가 없다');
  if (moreSeen.shownWhilePending) fail('[...]가 메시지가 찍히는 동안에도 보인다 — 다 찍힌 뒤에만 드러나야 한다');
  if (!moreSeen.hiddenWhilePending) fail('대기 줄이 있는 순간을 못 봤다 — [...]가 숨는지 확인하지 못했다');
  if (!moreSeen.shownWhenDrained) fail('메시지를 다 찍었는데 [...]가 드러나지 않는다');
  console.log(`✓ 시스템 메시지 ${seen.lines.length}줄 기록 (화면 최대 ${maxShown}줄) · [...]는 찍히는 동안 숨고 다 찍히면 드러남 — "${seen.lines[seen.lines.length - 1]}"`);

  /*
   * **새 줄은 아래에 붙고 위를 밀어 올린다** (98쪽) — 화면의 마지막 줄 = 기록의 마지막 줄.
   * 그리고 자리 — 판 **왼쪽 위**, 자동 포커싱 토글은 판 안 **오른쪽 위 미니맵 밑**(전투 화면 개편 2 · 2차 7).
   */
  const box = await page.evaluate(() => {
    const log = document.getElementById('log')!;
    const board = document.getElementById('board')!.getBoundingClientRect();
    const r = log.getBoundingClientRect();
    const lines = [...log.querySelectorAll('.log-line')].map((e) => e.textContent ?? '');
    const focus = document.querySelector('#focus .focus-toggle')!.getBoundingClientRect();
    const more = log.querySelector('.log-more')!;
    return {
      lines,
      left: (r.left - board.left) / board.width,
      top: (r.top - board.top) / board.height,
      // 첫 줄이 [...]다 — 메시지 줄들보다 위
      moreFirst: log.firstElementChild === more,
      // 자동 포커싱은 판 안 오른쪽 위 — 미니맵 밑 (전투 화면 개편 2 · 2차 7, 2026-12-02)
      focusRight: (board.right - focus.right) / board.width,
      focusTop: (focus.top - board.top) / board.height,
      underMap: (() => { const m = document.getElementById('minimap')!.getBoundingClientRect(); return m.height > 10 && m.bottom <= focus.top + 1 && !!document.getElementById('focus')!.closest('#bmini'); })(),
      overlap: !(r.bottom <= focus.top || r.top >= focus.bottom || r.right <= focus.left || r.left >= focus.right),
      passes: getComputedStyle(log).pointerEvents === 'none',
      moreClicks: getComputedStyle(more).pointerEvents !== 'none',
    };
  });
  const last = (await probe())!.log.lines;
  if (box.lines.length > 0 && box.lines[box.lines.length - 1] !== last[last.length - 1]) {
    fail(`화면의 마지막 줄이 기록의 마지막 줄이 아니다 — 새 줄은 아래에 붙는다 ("${box.lines.at(-1)}" vs "${last.at(-1)}")`);
  }
  if (box.left > 0.06 || box.top > 0.08) fail(`메시지가 판 왼쪽 위에 있지 않다 (left ${box.left.toFixed(3)}, top ${box.top.toFixed(3)})`);
  if (!box.moreFirst) fail('[...]가 메시지 자리의 첫 줄이 아니다');
  if (box.focusRight > 0.1 || box.focusTop > 0.4 || !box.underMap) {
    fail(`자동 포커싱 토글이 판 오른쪽 위 미니맵 밑에 있지 않다 (right ${box.focusRight.toFixed(3)}, top ${box.focusTop.toFixed(3)}, 미니맵 밑 ${box.underMap})`);
  }
  if (box.overlap) fail('메시지가 자동 포커싱 토글과 겹친다');
  if (!box.passes) fail('메시지가 판 클릭을 삼킨다 — pointer-events가 none이어야 한다');
  if (!box.moreClicks) fail('[...]가 눌리지 않는다');
  console.log('✓ 메시지는 판 왼쪽 위(첫 줄 [...]) · 새 줄은 아래 · 토글은 오른쪽 위 미니맵 밑 · 클릭은 통과');

  // [...]를 누르면 전투 기록이 펼쳐진다. [항복]은 게임 정보로 나갔다 (설계 확정 7)
  await page.waitForFunction(() => {
    const b = document.querySelector('#log .log-more');
    return !!b && !b.classList.contains('hidden');
  }, null, { timeout: 15000 }).catch(() => fail('[...]가 드러나지 않아 누를 수 없다'));
  await page.click('#log .log-more');
  await page.waitForTimeout(200);
  const hist = await page.evaluate(() => ({
    open: document.getElementById('history')?.classList.contains('hidden') === false,
    lines: document.querySelectorAll('#history .hist-line').length,
    surrender: !!document.querySelector('#history .hist-surrender'),
  }));
  if (!hist.open) fail('[...]를 눌러도 전투 기록이 열리지 않는다');
  if (hist.surrender) fail('전투 기록에 「항복」이 남아 있다 — 게임 정보로 옮겼다');
  await page.click('#history .hist-close');
  await page.waitForTimeout(150);
  if (await page.evaluate(() => !document.getElementById('history')?.classList.contains('hidden'))) {
    fail('전투 기록이 닫히지 않는다');
  }
  console.log(`✓ [...] → 전투 기록 — ${hist.lines}줄 (항복은 게임 정보로), 열고 닫기`);
}

// WT 게이지는 **상태가 아니라 시간**으로 움직인다.
// `advanceTime()`이 다음 제어권까지 한 번에 점프하므로 `unit.wt`를 그대로 그리면 게이지가
// 순간이동한다. 화면이 따라잡지 못한 만큼을 되돌려 더해야 실시간으로 차오른다 —
// 그 보정이 빠지면 여기서 "줄지 않는다"로 잡힌다.
// 시간이 흐르는 구간은 0.3초 남짓이라 밖에서 폴링하면 놓친다. 페이지 안에서
// 프레임마다 표본을 모은 뒤 한 번에 받아온다. `target`(그 구간의 목표 시각)이 같은
// 표본끼리가 한 구간이다 — 구간이 바뀌면 잔여 WT는 당연히 다시 커진다.
const watchWait = (ms: number) => page.evaluate((limit) => new Promise<{ target: number; max: number }[]>((resolve) => {
  const scene = (window as any).__battle.scene;
  const out: { target: number; max: number }[] = [];
  const t0 = performance.now();
  const tick = (): void => {
    const pb = scene.debugPlayback;
    if (pb.phase === 'advancing') {
      const remain = Object.values(scene.debugWaitTimes()) as number[];
      if (remain.length) out.push({ target: pb.state.time, max: Math.max(...remain) });
    } else if (out.length >= 2) {
      // 한 구간을 다 잡았다 — 연출 길이(상대의 수는 장수를 먼저 비추고 1초, 2026-10-09)를 여기 다시 적지 않고 단계로 끊는다
      resolve(out);
      return;
    }
    if (performance.now() - t0 < limit) requestAnimationFrame(tick);
    else resolve(out);
  };
  requestAnimationFrame(tick);
}), ms);

let window_: { target: number; max: number }[] = [];
for (let attempt = 0; attempt < 5 && window_.length < 2; attempt++) {
  // 사람 차례면 턴을 넘겨 시간이 흐르게 만든다 (그냥 기다리면 입력 대기로 멈춰 있다)
  await endTurnNow();
  const samples = await watchWait(15000);
  const groups = new Map<number, number[]>();
  for (const s of samples) groups.set(s.target, [...(groups.get(s.target) ?? []), s.max]);
  const longest = [...groups.entries()].sort((a, b) => b[1].length - a[1].length)[0];
  if (longest && longest[1].length >= 2) window_ = longest[1].map((max) => ({ target: longest[0], max }));
}
if (window_.length < 2) fail('시간이 흐르는 구간을 잡지 못했다');
const first = window_[0]!.max;
const last = window_[window_.length - 1]!.max;
if (!(last < first)) {
  fail(`WT 게이지가 시간이 흘러도 줄지 않는다 (${first.toFixed(1)} → ${last.toFixed(1)}) — displayTime 보정이 빠졌다`);
}
console.log(`✓ WT 게이지 실시간 감소 — 잔여 최대 ${first.toFixed(1)} → ${last.toFixed(1)} (표본 ${window_.length})`);

// ── 내 차례의 돌림판 (GDD §3.10 · 전투 화면 개편 2 · 3단계) ──────────
// 「내가 제어권」에서 돌림판이 실제로 서 있는지 본다. 켜짐은 클라이언트가 아니라 엔진(`commandsFor`)이 정하므로,
// 여기서 확인하는 것은 **엔진이 켜 준 것이 화면에도 켜져 있는가**다.
/** 내 차례 — 연출이 끝나 돌림판이 설 때까지 */
const myTurn = async (ms = 60_000) => {
  const until = Date.now() + ms;
  let s = await wait('awaitingInput', ms);
  while (s && (s.phase !== 'awaitingInput' || s.busy || (s.flow === 'menu' && !s.wheel.shown)) && Date.now() < until) {
    await page.waitForTimeout(150);
    s = s.phase === 'awaitingInput' ? await probe() : await wait('awaitingInput', Math.max(1000, until - Date.now()));
  }
  return s;
};

let mineSnap = await myTurn();
if (mineSnap?.phase !== 'awaitingInput') fail('내 차례가 다시 오지 않았다');
await backToMenu();
mineSnap = (await probe())!;
{
  const ring = await wheelList();
  const want = engineWheel(await page.evaluate(() => (window as any).__battle.scene.debugPlayback.state));
  if (!sameRing(ring, want)) fail(`내 차례 돌림판이 엔진과 다르다: 화면 [${ring.join(' ')}] · 엔진 [${want.join(' ')}]`);
  // [공격]만 「열 수 있는가」(대상이 없어도 열린다, 확정 1)
  if (!ring.includes('attack+')) fail('[공격]이 꺼져 있다 — 대상이 없어도 열려야 한다(사거리 보기)');
  if (!(await probe())!.hud.exit) fail('내 차례인데 [나가기]가 꺼져 있다');
  console.log(`✓ 돌림판(내 차례) — [${ring.join(' ')}] = commandsFor · [나가기] 켜짐`);
}

// ── 돌림판과 물음 팝업의 자리 (전투 화면 개편 2 · 3 · 4단계) ─────────
// 돌림판은 **지금 차례 장수 밑 한 칸**, 물음 팝업(확인창)은 **판 안**에 뜬다 — 판 밖으로 나가거나 손가락에 안 닿게 작으면 안 된다.
{
  await settle();
  // 돌린 쪽으로 심볼이 밀려 들어오는 짧은 움직임(`nudge`)이 끝난 뒤에 잰다 — 길이를 적지 않고 그 애니메이션이 끝나기를 본다
  await page.waitForFunction(() => document.querySelector('#wheel .cw-sym')!.getAnimations().length === 0, null, { timeout: 3000 }).catch(() => {});
  const me = mineSnap.pos!;
  const unitAt = await toScreen(me.x, me.y);
  const geom = await page.evaluate(() => {
    const r = (sel: string) => { const b = document.querySelector(sel)!.getBoundingClientRect(); return { top: b.top, bottom: b.bottom, left: b.left, right: b.right, w: b.width, h: b.height }; };
    return { wheel: r('#wheel'), sym: r('#wheel .cw-sym'), prev: r('#wheel .cw-prev'), next: r('#wheel .cw-next'), board: r('#board') };
  });
  const midX = (geom.sym.left + geom.sym.right) / 2;
  const cell = await page.evaluate(() => {
    const sc = (window as any).__battle.scene;
    return (120 / sc.cameras.main.worldView.height) * (sc.game.canvas as HTMLCanvasElement).getBoundingClientRect().height;
  });
  if (Math.abs(midX - unitAt.x) > cell * 0.6) fail(`돌림판이 장수 밑에 있지 않다 (심볼 가운데 x ${midX.toFixed(0)} · 장수 x ${unitAt.x.toFixed(0)})`);
  if (geom.sym.top < unitAt.y) fail(`돌림판이 장수보다 위에 섰다 (심볼 위 ${geom.sym.top.toFixed(0)} · 장수 가운데 y ${unitAt.y.toFixed(0)})`);
  if (!(geom.prev.right <= geom.sym.left + 1 && geom.sym.right <= geom.next.left + 1)) fail('돌림판이 〈 심볼 〉 순서가 아니다');
  if (geom.sym.h < 28) fail(`돌림판 심볼이 너무 작다 (${geom.sym.h.toFixed(0)}px) — 손가락이 닿을 크기가 아니다`);
  for (const k of ['prev', 'sym', 'next'] as const) {
    const b = geom[k];
    if (b.left < geom.board.left - 1 || b.right > geom.board.right + 1 || b.bottom > geom.board.bottom + 1) fail(`돌림판 ${k}이 판 밖으로 나갔다`);
  }
  // 확인창 하나를 띄워 판 안에 드는지 본다 — [대기]의 「차례를 마칩니다」
  await pressCmd('endTurn');
  const pop = await page.evaluate(() => {
    const p = document.getElementById('askpop')!; const b = p.getBoundingClientRect(); const board = document.getElementById('board')!.getBoundingClientRect();
    return { shown: !p.classList.contains('hidden'), inside: b.left >= board.left - 1 && b.right <= board.right + 1 && b.top >= board.top - 1 && b.bottom <= board.bottom + 1,
      h: b.height, over: (() => { const f = document.getElementById('ctx-flow')!; return f.scrollHeight - f.clientHeight; })() };
  });
  if (!pop.shown || !pop.inside || pop.h < 40) fail(`확인창이 판 안에 안 뜬다: ${JSON.stringify(pop)}`);
  if (pop.over > 1) fail(`확인창 속이 ${pop.over}px 넘친다`);
  await pressCtx('cancel');
  if ((await probe())!.flow !== 'menu') fail('「차례를 마칩니다」 [취소]가 명령 선택으로 돌아가지 않는다');
  console.log(`✓ 돌림판 — 장수 밑 〈 심볼(${geom.sym.h.toFixed(0)}px) 〉 · 판 안 / 확인창 판 안 · [취소] → 명령 선택`);
}

// ── 카메라 (pptx 28쪽) ───────────────────────────────────────
// 「내 캐릭터의 차례가 되어 포커스를 받았을 때」 제어권 기물을 가로 · 세로 8칸으로 확대해 비춘다(4차 5).
{
  const now = (await probe())!;
  if (now.camera.scale <= 1) fail(`내 차례인데 확대되지 않았다 (${now.camera.scale}배)`);
  if (now.camera.cell?.x !== now.pos!.x || now.camera.cell?.y !== now.pos!.y) {
    fail(`카메라가 제어권 기물을 겨누지 않는다 — 카메라 ${JSON.stringify(now.camera.cell)}, 기물 ${JSON.stringify(now.pos)}`);
  }
  await settle();
  const zoom = await page.evaluate(() => {
    const sc = (window as any).__battle.scene;
    return { now: sc.cameras.main.zoom as number, w: sc.scale.width as number, h: sc.scale.height as number,
      size: sc.debugPlayback.state.boardSize as { x: number; y: number } };
  });
  // 배율은 기획자가 눈으로 조정하는 값이라 숫자를 박지 않는다 — 씬이 쓰는 그 함수(`viewOf`)에 큐를 넣어 낸 배율과 맞춘다.
  // 내 차례 확대는 「가로 · 세로 8칸」(`FOCUS_CELLS`, 4차 5 — 2026-12-02)이고 100%는 판 전체가 들어가는 배율이다
  const dims = boardDims(zoom.size);
  const fit = Math.min(zoom.w / dims.w, zoom.h / dims.h);
  const want = viewOf({ from: 0, scale: now.camera.scale, cell: now.camera.cell, cells: FOCUS_CELLS }, fit, zoom.w, zoom.h, dims).zoom;
  if (Math.abs(zoom.now - want) > 1e-3) {
    fail(`실제 줌이 큐(${now.camera.scale}배 · ${FOCUS_CELLS}칸)와 다르다 (${zoom.now.toFixed(4)} vs ${want.toFixed(4)})`);
  }
  console.log(`✓ 카메라 — 내 차례 ${FOCUS_CELLS}칸 포커스 (${now.camera.cell!.x},${now.camera.cell!.y}), 줌 ${zoom.now.toFixed(3)}`);
}

/*
 * 자동 포커싱 토글 (2026-08-12 기획자 지정).
 *
 * 화면을 한 번 건드리면 수동 모드로 넘어가 자동 포커싱이 멎는데, **되돌릴 길이 눈에
 * 보이지 않았다** — 「그 뒤로 줌인이 안 된다」로만 나타났다. 글자는 **「지금 상태」**다(2026-10-09, pptx 104쪽 —
 * 그 전에는 「누르면 되는 것」이었다): 자동이면 「켬」(노란 글자), 수동이면 「끔」(회색 글자) — 칩은 둘 다 나무색(2026-12-03).
 */
{
  const read = () => page.evaluate(() => ({
    label: document.querySelector('#focus .focus-toggle')?.textContent ?? '',
    state: (document.querySelector('#focus .focus-toggle') as HTMLElement)?.dataset.state ?? '',
    manual: (window as any).__battle.scene.debugManualCamera as boolean,
  }));
  const tap = async () => {
    await page.click('#focus button[data-action="toggleFocus"]');
    await page.waitForTimeout(200);
    return read();
  };

  const auto = await read();
  if (auto.manual || auto.state !== 'auto' || auto.label !== '켬') {
    fail(`자동 상태의 토글이 이상하다: "${auto.label}" (${auto.state}, manual=${auto.manual})`);
  }
  // 끄면 수동으로 넘어가고 글자가 지금 상태 「OFF」로 바뀐다
  const manual = await tap();
  if (!manual.manual || manual.state !== 'manual' || manual.label !== '끔') {
    fail(`수동 상태의 토글이 이상하다: "${manual.label}" (${manual.state}, manual=${manual.manual})`);
  }
  // 다시 켜면 자동으로 돌아온다
  const back = await tap();
  if (back.manual || back.state !== 'auto') {
    fail(`「끔」을 눌러도 자동으로 돌아오지 않는다 (manual=${back.manual})`);
  }
  console.log('✓ 자동 포커싱 토글 — 자동 「켬」 → 눌러 수동 「끔」 → 눌러 자동');
}

/*
 * [공격]을 눌러야 공격 범위가 뜬다 (2026-08-12 확정) — **대상이 없어도 열린다** (2026-10-06 확정 1).
 *
 * 누르기 전에는 칠할 것이 없고, 누르면 사거리와 대상만 남는다. 대상이 없으면 맥락 판이 「없다」를 말하고
 * [취소] 하나다. 대상을 고르면 **확인창**(95쪽 — 데미지 · 치명타)이 뜬다. 숫자는 엔진의 `forecastAttack()`이다.
 */
{
  const before = await page.evaluate(() =>
    (window as any).__battle.scene.debugChoosableCells() as { x: number; y: number }[]);
  if (before.length > 0) {
    fail(`명령 선택인데 아무것도 안 눌렀는데 고를 칸이 ${before.length}개 있다`);
  }
  await pressCmd('attack');
  const armed = await page.evaluate(() => ({
    mode: (window as any).__battle.scene.debugActionMode as string,
    cells: (window as any).__battle.scene.debugChoosableCells() as { x: number; y: number }[],
    marks: (window as any).__battle.scene.debugMarkCommands() as number,
  }));
  if (armed.mode !== 'attack') fail('「공격」을 눌러도 모드가 켜지지 않는다');
  // 대상이 없어도 **사거리는 보여야 한다** — 그게 「공격」을 항상 열어 둔 이유다
  if (armed.marks === 0) fail('「공격」을 눌렀는데 판에 아무것도 칠해지지 않았다');
  console.log(`✓ 「공격」 → 공격 범위 표시 (대상 후보 ${armed.cells.length}칸)`);

  // 공격 중에도 **포커스가 그 기물에 머문다** (2026-08-12 기획자 지정) —
  // 공격 대상은 언제나 가까운 칸이라 확대한 채로도 다 보인다
  const camIn = (await probe())!;
  if (camIn.camera.scale <= 1) fail('「공격」을 눌렀더니 화면이 판 전체로 물러났다');
  if (camIn.wheel.shown) fail('[공격]에 들어갔는데 돌림판이 남아 있다 — 명령 안에서는 숨는다');
  console.log(`✓ 「공격」 중에도 포커스 유지 (${camIn.camera.scale * 100}%) · 돌림판 숨음`);

  if (armed.cells.length === 0) {
    // 대상이 없을 때만 물음 팝업이 「공격 범위 안에 적이 없습니다」 + [취소]를 말한다(4단계 — 대상이 있으면 팝업 없이 판에서 고른다)
    if (camIn.ctx.view !== 'attack' || camIn.ctx.kind !== 'none' || !camIn.ctx.popup) fail(`적이 없는데 물음 팝업이 「공격할 대상이 없다」를 말하지 않는다 (${camIn.ctx.view}/${camIn.ctx.kind})`);
    await pressCtx('cancel');
    if ((await probe())!.flow !== 'menu') fail('[취소]를 눌러도 명령 선택으로 돌아오지 않는다');
    console.log('✓ 공격 범위에 적이 없음 → 물음 팝업 「없습니다」 + [취소] → 명령 선택');
  } else {
    if (camIn.ctx.popup) fail(`공격 대상이 있는데 물음 팝업이 떠 있다 (${camIn.ctx.view}) — 판에서 고른다`);
    await checkAttackConfirm(armed.cells);
  }
}

// 상대 차례는 AI가 350ms만에 두고 지나가서 밖에서 폴링하면 놓친다.
// 프레임마다 들여다보며 상대 차례의 첫 프레임과, 상대가 대상을 겨눈 순간을 떠 온다.
const catchOpponent = (ms: number) => page.evaluate((limit) => new Promise<{
  first: { card: string; unit: string; ctx: string; actor: string; wheel: boolean; steal: string };
  aimed: { card: string; unit: string; aimedAt: string } | null;
} | null>((resolve) => {
  const scene = (window as any).__battle.scene;
  const t0 = performance.now();
  let first: any = null;
  let aimed: any = null;
  const read = () => ({
    card: (document.getElementById('ctx-card') as HTMLElement).dataset.view ?? '',
    unit: (document.querySelector('#ctx-card .oc') as HTMLElement)?.dataset.unit ?? '',
    ctx: document.getElementById('askpop')!.classList.contains('hidden') ? 'hidden' : (document.getElementById('ctx-flow') as HTMLElement).dataset.view ?? '',
  });
  const tick = (): void => {
    const thinking = scene.debugPlayback.phase === 'aiThinking';
    if (thinking && !first) {
      first = {
        ...read(), actor: scene.debugPlayback.state.activeUnit ?? '',
        wheel: !(document.getElementById('wheel') as HTMLElement).hidden,
        // 상대 차례의 정보 줄은 턴 스틸 — **같은 프레임에** 읽는다
        steal: (() => {
          const b = document.querySelector('#infobar .ib-steal') as HTMLButtonElement | null;
          return b && !b.hidden ? `${b.dataset.skips}${b.disabled ? '-' : '+'}` : '';
        })(),
      };
    }
    if (thinking && first && !aimed && scene.debugAimedAt) aimed = { ...read(), aimedAt: scene.debugAimedAt };
    if (first && (!thinking || aimed)) { resolve({ first, aimed }); return; }
    if (performance.now() - t0 < limit) requestAnimationFrame(tick);
    else resolve(first ? { first, aimed } : null);
  };
  requestAnimationFrame(tick);
}), ms);

// 내 차례면 넘겨서 상대 차례가 오게 만든다. 상대가 장수를 겨누는 차례가 올 때까지 몇 번 돈다
{
  let seenFirst = false;
  let seenAimed = false;
  for (let attempt = 0; attempt < 10 && !(seenFirst && seenAimed); attempt++) {
    await endTurnNow();
    const away = await catchOpponent(5000);
    if (!away) continue;
    const f = away.first;
    if (!seenFirst) {
      // 아래 칸 = 움직이는 적의 카드 (97쪽 · 5단계) · 물음 팝업 없음 · 돌림판 없음
      if (f.card !== 'actor' || !f.unit || (f.actor && f.unit !== f.actor)) fail(`상대 차례 장수 카드가 그 적의 카드가 아니다 (${f.card}, ${f.unit} vs ${f.actor})`);
      if (f.wheel) fail('상대 차례에 돌림판이 보인다');
      if (f.ctx !== 'hidden') fail(`상대 차례인데 물음 팝업이 떠 있다 (${f.ctx})`);
      // AI 대전에는 제어 마감이 없다 — [턴 가져오기](턴 스틸)는 꺼져 있어야 한다 (확정 8)
      if (!f.steal.endsWith('-')) fail(`AI 대전 상대 차례인데 턴 스틸이 꺼진 단추가 아니다: "${f.steal}"`);
      console.log(`✓ 상대 차례 — 장수 카드 = ${f.unit} · 돌림판 · 물음 팝업 없음 · 턴 스틸 [${f.steal}]`);
      seenFirst = true;
    }
    if (away.aimed) {
      // 적이 겨눈 순간에도 아래 칸은 **움직이는 적**의 카드 그대로다 — 엔진이 차례를 끝내도(`activeUnit = null`) 연출 동안은 남는다.
      // 겨눈 장수의 카드(`target`)는 움직이는 적이 없을 때만 선다(5단계 — 옛 두 칸을 한 칸으로)
      if (away.aimed.card !== 'actor' || !away.aimed.unit) fail(`적이 겨누는 동안 아래 칸의 적 카드가 사라졌다 (${away.aimed.card} · ${away.aimed.unit})`);
      if (away.aimed.unit === away.aimed.aimedAt) fail(`적이 겨누는 동안 아래 칸이 겨눈 장수(${away.aimed.aimedAt})로 바뀌었다 — 움직이는 적이 먼저다`);
      console.log(`✓ 상대가 ${away.aimed.aimedAt}을 겨눔 — 아래 칸은 움직이는 적 ${away.aimed.unit} 그대로`);
      seenAimed = true;
    }
  }
  if (!seenFirst) fail('상대 차례를 잡지 못했다');
  if (!seenAimed) fail('상대가 장수를 겨누는 차례를 10번 안에 못 봤다 — 겨누는 동안의 카드 검사가 안 돈다');
}

// ── 머리 줄의 [나가기] = 항복 (전투 화면 개편 2 · 1단계 — 게임 정보의 [항복]을 옮겨 왔다) ──
// **내 차례를 기다린 뒤에** 누른다 — 그 밖의 때는 꺼져 있다(예전엔 눌려도 조용히 버려졌다).
{
  const mine = await myTurn();
  if (mine?.phase !== 'awaitingInput') fail('[나가기]를 누를 내 차례가 오지 않았다');
  if (!mine!.hud.exit) fail('내 차례인데 [나가기]가 켜져 있지 않다');
  // 되돌릴 수 없어 한 번 더 묻는다 — 브라우저 기본 창이 아니라 판 위 목판 팝업(2026-10-10). 「있는가」와 「제자리인가」를 함께 본다
  page.once('dialog', (d) => { fail(`[항복]이 아직 브라우저 기본 창을 띄운다: ${d.message()}`); void d.dismiss(); });
  await page.click('#bexit');
  await page.waitForSelector('[data-modal="surrender"] .gi-ask', { timeout: 3000 })
    .catch(() => fail('[항복]을 눌렀는데 물음 팝업이 안 뜬다'));
  const ask = await page.evaluate(() => {
    const box = document.querySelector('[data-modal="surrender"] .gi-ask')!.getBoundingClientRect();
    const board = document.getElementById('board')!.getBoundingClientRect();
    const cx = box.left + box.width / 2, cy = box.top + box.height / 2;
    return { inBoard: cx > board.left && cx < board.right && cy > board.top && cy < board.bottom,
      centered: Math.abs(cx - (board.left + board.width / 2)) < board.width * 0.05,
      order: [...document.querySelectorAll('[data-modal="surrender"] .gi-ask-acts button')].map((b) => (b as HTMLElement).dataset.action).join(',') };
  });
  if (!ask.inBoard || !ask.centered) fail(`항복 물음이 판 가운데에 안 있다: ${JSON.stringify(ask)}`);
  if (ask.order !== 'cancel,surrender') fail(`항복 물음의 단추 순서가 맥락 판과 다르다(진행이 맨 아래): ${ask.order}`);
  // [취소]는 아무것도 안 낸다 — 판이 그대로다
  await page.click('[data-modal="surrender"] button[data-action="cancel"]');
  await page.waitForTimeout(200);
  const kept = await page.evaluate(() => ({
    open: !!document.querySelector('[data-modal="surrender"]'),
    phase: (window as any).__battle.scene.debugPlayback.state.phase as string,
  }));
  if (kept.open || kept.phase === 'finished') fail(`항복 물음의 [취소]가 판을 건드렸다: ${JSON.stringify(kept)}`);
  console.log('✓ [나가기] 물음 — 판 가운데 목판 · [취소]는 그대로 닫힌다');
  await page.click('#bexit');
  await page.click('[data-modal="surrender"] button[data-action="surrender"]');
  await page.waitForTimeout(500);
  const gave = await page.evaluate(() => {
    const st = (window as any).__battle.scene.debugPlayback.state;
    return { phase: st.phase as string, winner: st.winner as string | null, outcome: st.outcome as string };
  });
  if (gave.phase !== 'finished' || gave.winner !== 'P2') fail(`[항복]이 판을 끝내지 않았다: ${JSON.stringify(gave)}`);
  console.log(`✓ [나가기] → [항복] → 판 끝 (${gave.outcome}, 승자 ${gave.winner})`);
}

// ── 배치 중의 위 칸 (pptx 90쪽 · 전투 UI 개편 3단계) ───────────
/** 장수마다 **첫 차례**만 — 빠른 장수가 느린 장수의 첫 차례 전에 한 번 더 도는 판이 있어 예보를 사람 수만큼만 읽으면 느린 장수가 빠진다 */
function firstTurns(state: Parameters<typeof turnForecast>[0], alive: number): ReturnType<typeof turnForecast> {
  const seen = new Set<string>();
  return turnForecast(state, alive * 4).filter((s) => !seen.has(s.unit) && !!seen.add(s.unit));
}
/** 순서 팝업이 그린 것 — 숫자 · 꼬마 · 흑백 꼬마 · 점선 (자리는 가운데로 잰다) */
const readOrder = () => page.evaluate(() => {
  const r = (e: Element) => e.getBoundingClientRect();
  const cx = (e: Element) => (r(e).left + r(e).right) / 2;
  const q = (sel: string) => document.querySelector(`#order ${sel}`)!;
  const o = r(document.querySelector('#order')!); const f = r(document.querySelector('#frame')!);
  const num = (sel: string) => ({ text: q(sel).textContent ?? '', x: cx(q(sel)), y: (r(q(sel)).top + r(q(sel)).bottom) / 2 });
  return { open: !document.getElementById('order')!.classList.contains('hidden'),
    w: o.width / f.width, h: o.height / f.height, mid: Math.abs((o.top + o.bottom) / 2 - (f.top + f.bottom) / 2),
    zero: num('.ord-zero'), near: num('.ord-near'), far: num('.ord-far'), finish: cx(q('.ord-finish')),
    // 못 박힌 두 끝 — 앞은 방패 오른쪽에서 기물 아이콘 하나 띄운 꼬마의 가운데, 뒤는 줄 오른쪽 끝에 붙은 꼬마의 가운데
    ends: { front: r(q('.ord-n')).right + r(q('.ord-runner .pc-icon')).width + r(q('.ord-runner')).width / 2,
      back: r(q('.ord-row')).right - r(q('.ord-runner')).width / 2 },
    lanes: document.querySelectorAll('#order .ord-track-lane').length,
    note: r(q('.ord-note')).height > 0 && q('.ord-note').scrollHeight <= q('.ord-note').clientHeight, check: !!q('.pop-check'),
    dashes: [...document.querySelectorAll<HTMLElement>('#order .ord-dash')].map((d) => ({ unit: d.dataset.unit, x: cx(d),
      toBottom: Math.abs(r(d).bottom - r(q('.ord-track')).bottom) < 3,
      under: !!(d.compareDocumentPosition(q('.ord-row')) & Node.DOCUMENT_POSITION_FOLLOWING) })),
    runners: [...document.querySelectorAll<HTMLElement>('#order .ord-row')].map((row) => {
      const run = row.querySelector('.ord-runner:not(.ord-again)')!; const b = r(run); const n = row.querySelector('.ord-n')!;
      const again = row.querySelector('.ord-again'); const mini = run.querySelector('.ord-mini');
      return { unit: row.dataset.unit, side: row.dataset.side, x: cx(run), foot: b.bottom,
        inside: b.right <= o.right && b.bottom <= o.bottom, onFinish: Math.abs(cx(n) - cx(q('.ord-finish'))) < 1.5,
        neon: !!mini && getComputedStyle(mini).animationName === 'ord-neon',
        walk: getComputedStyle(run.querySelector('.ord-mini-frame')!).animationName === 'ord-walk', piece: !!run.querySelector('.pc-icon'),
        again: again ? { x: cx(again), gray: getComputedStyle(again.querySelector('.ord-mini')!).filter.includes('grayscale'), badge: again.querySelector('.ord-2nd')?.textContent ?? '',
          neon: getComputedStyle(again.querySelector('.ord-mini')!).animationName === 'ord-neon' } : null };
    }) };
});
/**
 * 순서 팝업 = 엔진 예보 — 결승선이 0.00, 가장 빠른 장수는 방패에서 기물 아이콘 하나 띄운 자리 · 가장 느린 장수는 트랙 끝에 못 박히고
 * 나머지는 그 사이에 대기시간대로 선다.
 * 가장 느린 장수의 첫 차례보다 먼저 오는 둘째 차례만 흑백 꼬마 + 바닥까지의 점선(꼬마 밑)
 */
function checkOrder(ord: Awaited<ReturnType<typeof readOrder>>, state: Parameters<typeof turnForecast>[0], alive: number): number {
  if (!ord.open) fail('[순서 보기]를 눌렀는데 순서 팝업이 안 뜬다');
  if (Math.abs(ord.w - 0.9) > 0.02 || Math.abs(ord.h - 0.8) > 0.02 || ord.mid > 2) fail(`순서 팝업이 화면 한가운데 90% × 80%가 아니다: ${JSON.stringify(ord)}`);
  const first = firstTurns(state, alive); const max = first[first.length - 1]!.at;
  const min = first[0]!.at;
  const want = (at: number) => ord.ends.front + (ord.ends.back - ord.ends.front) * (at - min) / (max - min);
  if (ord.zero.text !== '0.00' || Math.abs(ord.zero.x - ord.finish) > 1.5) fail(`결승선 위에 0.00이 없다: ${JSON.stringify(ord.zero)}`);
  if (ord.near.text !== (first[0]!.at / 100).toFixed(2) || ord.far.text !== (max / 100).toFixed(2)) fail(`대기시간 ${ord.near.text} · ${ord.far.text}가 엔진(${first[0]!.at} · ${max})과 다르다`);
  if (Math.abs(ord.near.x - want(min)) > 1.5 || Math.abs(ord.far.x - want(max)) > 1.5) fail('대기시간 숫자가 그 장수 위에 없다');
  if (Math.abs(ord.zero.y - ord.near.y) > 1 || Math.abs(ord.zero.y - ord.far.y) > 1) fail('대기시간 숫자 셋이 한 줄이 아니다');
  if (ord.lanes !== ord.runners.length) fail(`레인 ${ord.lanes}개 — 장수는 ${ord.runners.length}명`);
  const slots = turnForecast(state, alive * 4);
  let ghosts = 0;
  ord.runners.forEach((r, i) => {
    if (Math.abs(r.x - want(first[i]!.at)) > 1.5) fail(`순서 팝업의 ${r.unit} 자리 ${r.x} — 대기시간대로면 ${want(first[i]!.at)}`);
    if (!r.inside || !r.onFinish || !r.walk || !r.piece) fail(`순서 팝업의 줄이 어긋난다: ${JSON.stringify(r)}`);
    if (r.neon !== (r.side === 'mine')) fail(`초록 네온은 우리 편만이다: ${JSON.stringify(r)}`);
    if (i > 0 && r.foot <= ord.runners[i - 1]!.foot) fail('순서 팝업의 줄이 위에서 아래로 안 선다');
    const second = slots.filter((s) => s.unit === r.unit)[1];
    const due = !!second && slots.indexOf(second) < slots.findIndex((s) => s.unit === first[first.length - 1]!.unit);
    const dash = ord.dashes.find((d) => d.unit === r.unit);
    if (due !== !!r.again || due !== !!dash) fail(`${r.unit}의 둘째 차례(${second?.at})와 흑백 꼬마 · 점선이 안 맞는다: ${JSON.stringify({ again: r.again, dash })}`);
    if (!due) return;
    ghosts++;
    if (Math.abs(r.again!.x - want(second!.at)) > 1.5 || !r.again!.gray || r.again!.neon || r.again!.badge !== '2nd') fail(`흑백 꼬마가 둘째 차례 자리에 없다: ${JSON.stringify(r.again)}`);
    if (Math.abs(dash!.x - r.again!.x) > 1.5 || !dash!.toBottom || !dash!.under) fail(`점선이 어긋난다: ${JSON.stringify(dash)}`);
  });
  return ghosts;
}
// 배치 · 정찰 중엔 순서 판이 제 칸(`#top`) 전체를 쓰고(두 열 1~5 · 6~10) 게임 정보가 숨는다. 그 칸은 이때 판 **아래**에 선다(100쪽 — 위 · 아래 맞바꿈).
// 주사위가 도는 동안 동점 줄이 반짝인다 (2026-10-06 기획자 확정). seed 1 · 3v3에 동점이 있다.
// 데모는 기본 배치로 곧장 전투에 들어가므로 `?deploy=1`로 배치 단계부터 연다.
{
  // 주사위(약 5.4초)가 `networkidle`보다 먼저 끝날 수 있다 — 문서가 서자마자 지켜본다
  await page.goto(`${BASE}/?demo=1&seed=1&mode=3v3&side=P1&deploy=1`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => (window as any).__battle?.scene?.debugDice?.active === true, null, { timeout: 15_000 });
  const dep = await page.evaluate(() => {
    const scene = (window as any).__battle.scene;
    const st = scene.debugPlayback.state;
    const r = (sel: string) => document.querySelector(sel)!.getBoundingClientRect();
    const wt = new Map<number, number>();
    for (const u of Object.values(st.units) as { wt: number }[]) wt.set(u.wt, (wt.get(u.wt) ?? 0) + 1);
    return {
      phase: scene.debugPlayback.phase as string,
      rows: scene.debugOrder() as { unit: string }[],
      alive: (Object.values(st.units) as { alive: boolean }[]).filter((u) => u.alive).length,
      mode: (document.getElementById('top') as HTMLElement).dataset.mode,
      // 배치 · 정찰도 위 칸은 전투와 같다 (2026-12-14 기획자) — 정보 줄 · 차례 줄 · 순서 트랙이 선다
      infoShown: ['infobar', 'turnline', 'race'].filter((id) => getComputedStyle(document.getElementById(id)!).display !== 'none'),
      flash: [...document.querySelectorAll('#order .ord-row.flash')].map((e) => (e as HTMLElement).dataset.unit),
      tied: [...wt.values()].filter((n) => n > 1).reduce((a, b) => a + b, 0),
      state: st,
    };
  });
  if (dep.phase !== 'deploying') fail(`?deploy=1인데 배치 단계가 아니다: ${dep.phase}`);
  if (dep.rows.length !== dep.alive) fail(`배치 중 순서 판이 ${dep.rows.length}줄 — 전원(${dep.alive})이어야 한다`);
  if (dep.rows.map((r) => r.unit).join(',') !== firstTurns(dep.state, dep.alive).map((w) => w.unit).join(',')) {
    fail('배치 중 순서 판이 엔진 예보와 다르다');
  }
  if (dep.mode !== 'battle' || dep.infoShown.length !== 3) fail(`배치 중 위 칸이 전투와 다르다 — 보이는 것 [${dep.infoShown.join(' ')}] (mode ${dep.mode})`);
  if (dep.tied === 0) fail('seed 1에 동점이 없다 — 반짝임 검사가 돌지 않는다');
  if (dep.flash.length !== dep.tied) fail(`주사위가 도는데 반짝이는 줄이 ${dep.flash.length}개 — 동점은 ${dep.tied}명`);
  await page.waitForFunction(() => (window as any).__battle.scene.debugDice.active === false, null, { timeout: 15_000 });
  await page.waitForTimeout(100);
  if (await page.locator('#order .ord-row.flash').count() > 0) fail('주사위가 끝났는데 줄이 계속 반짝인다');
  // [순서 보기] → 프레임 한가운데 순서 팝업 — 화면의 90% × 80%, 육상 트랙 (2026-12-15 기획자)
  await prepPress('order');
  const ord = await readOrder();
  checkOrder(ord, dep.state, dep.alive);
  if (!ord.note || !ord.check) fail(`순서 팝업의 설명 · 체크가 없다: ${JSON.stringify(ord)}`);
  await page.click('#order .ord-note');
  if (await page.evaluate(() => !document.getElementById('order')!.classList.contains('hidden'))) fail('순서 팝업의 빈 곳을 눌렀는데 안 닫힌다');
  await prepPress('order');
  await page.click('#order .pop-check');
  if (await page.evaluate(() => !document.getElementById('order')!.classList.contains('hidden'))) fail('순서 팝업의 체크를 눌렀는데 안 닫힌다');
  await prepTurnTo('go');
  console.log(`✓ 배치 중 위 칸 = 전투와 같음 · 순서 ${dep.rows.length}줄 = 엔진 예보 · 주사위 중 동점 ${dep.tied}줄 반짝임 · [순서 보기] → 화면 90% × 80% 육상 트랙(0.00 · ${ord.near.text} · ${ord.far.text} = 엔진 · 걷는 꼬마 · 아군만 네온) · 빈 곳 · 체크 → 닫힘`);
}
// 둘째 차례 — 빠른 장수가 가장 느린 장수보다 먼저 한 번 더 도는 판은 드물다(데모 시드 6,000판 중 7판). 5v5 · seed 332가 그 판이다
{
  await page.goto(`${BASE}/?demo=1&seed=332&mode=5v5&side=P1&deploy=1`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => {
    const s = (window as any).__battle?.scene;
    return s?.debugPlayback?.phase === 'deploying' && !s.debugDice.active && !!document.querySelector('#ctx-prep .pp-btn:not(:disabled)');
  }, null, { timeout: 30_000 });
  await prepPress('order');
  const st = await page.evaluate(() => (window as any).__battle.scene.debugPlayback.state);
  const ghosts = checkOrder(await readOrder(), st, 10);
  if (ghosts === 0) fail('seed 332에 둘째 차례가 없다 — 흑백 꼬마 검사가 돌지 않는다');
  console.log(`✓ 순서 팝업의 둘째 차례 — 흑백 꼬마 ${ghosts} · 점선이 바닥까지(꼬마 밑)`);
  // 다음 검사는 앞 판(seed 1 · 3v3)을 이어 쓴다
  await page.goto(`${BASE}/?demo=1&seed=1&mode=3v3&side=P1&deploy=1`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => {
    const s = (window as any).__battle?.scene;
    return s?.debugPlayback?.phase === 'deploying' && !s.debugDice.active && !!document.querySelector('#ctx-prep .pp-btn:not(:disabled)');
  }, null, { timeout: 30_000 });
}

// ── 배치 · 정찰 화면 (2026-12-14 기획자 — 전투와 같은 꼴) ───────
// 판 한가운데 단추 하나 + 양옆 꺾쇠: [준비완료|전투 시작] · [책략 확인] · [순서 보기] · [고유기술 보기]. 뒤의 셋은 판 위 팝업.
// 아래 칸 = 판에서 누른 장수 카드(안 눌렀으면 내 첫 장수). 남은 시간 = 정보 줄 시계.
// [책략 확인]의 켜짐은 엔진의 `tacticsRevealed` — **내 편에 척후기가 있는가**(기획자 확정). 꺼진 갈래와 켜진 갈래를
// **둘 다** 지난다 — 켜진 갈래는 `?items=cheok-hu-gi`(남군 전원이 척후기)로 닿는다(「닿을 수 없는 갈래」를 안 만든다).
/** 엔진의 답 — 화면의 [책략 확인] 켜짐과 맞춘다(받은 유닛에 지참물 `held`가 실려 있다) */
const revealedTo = (units: { id: string }[]): boolean =>
  tacticsRevealed({ units: Object.fromEntries(units.map((u) => [u.id, u])) } as never, 'P1');
/** 판 가운데 단추를 꺾쇠로 돌려 `item`에 세운다 — 한 번에 하나만 보인다 */
async function prepTurnTo(item: 'go' | 'intel' | 'order' | 'skills'): Promise<void> {
  for (let i = 0; i < 4 && await page.$eval('#ctx-prep', (e) => (e as HTMLElement).dataset.item) !== item; i++) {
    await page.click('#ctx-prep .pp-next');
  }
  if (await page.$eval('#ctx-prep', (e) => (e as HTMLElement).dataset.item) !== item) fail(`꺾쇠를 돌려도 [${item}]이 안 선다`);
}
/** 그 단추를 누른다 — 팝업 셋은 여닫이 */
async function prepPress(item: 'intel' | 'order' | 'skills'): Promise<void> {
  await prepTurnTo(item);
  await page.click(`#ctx-prep button[data-action="${item}"]`);
}
/** 배치 중 화면을 읽는다 — 줄 · 단추 · 팝업을 `data-*`로 */
const prepProbe = () => page.evaluate(() => {
  const scene = (window as any).__battle.scene;
  const st = scene.debugPlayback.state;
  const cmd = document.getElementById('prepskills')!.getBoundingClientRect();
  const btn = (a: string) => document.querySelector(`#ctx-prep button[data-action="${a}"]`) as HTMLButtonElement | null;
  return {
    phase: scene.debugPlayback.phase as string,
    units: Object.values(st.units) as { id: string; side: string; officer: string; tactics: string[] }[],
    oldCmd: !!document.getElementById('cmd'),
    // 고유기술 팝업 — 한 단 (2026-12-15 기획자). 줄 = [내 꼬마] [라벨] [적 꼬마]
    rows: [...document.querySelectorAll('#prepskills .sk-row')].map((r) => {
      const b = r.getBoundingClientRect();
      const kids = [...r.children] as HTMLElement[];
      const at = kids.findIndex((k) => k.matches('button.sk-art'));
      return {
        unit: (r as HTMLElement).dataset.unit ?? '', skill: (r as HTMLElement).dataset.skill ?? '',
        side: (r as HTMLElement).dataset.side ?? '',
        // 라벨 — 고유기술이 없으면 꺼진다(`data-off`). 꼬마 그림은 언제나 눌린다(아래 칸 카드)
        off: (r as HTMLElement).hasAttribute('data-off'),
        art: at, artW: kids[0]!.getBoundingClientRect().width, bannerW: kids[2]!.getBoundingClientRect().left - kids[0]!.getBoundingClientRect().right,
        // 등급 프레임의 갈래 · 우리 편 초록 네온 (2026-12-15 기획자)
        frame: kids[1]!.dataset.tierGroup ?? '', neon: kids.some((k) => { const i = k.querySelector('img'); return k.matches('button.sk-art') && !!i && getComputedStyle(i).animationName === 'ord-neon'; }),
        // 줄이 팝업 안에 다 들어오는가 — 700px에서 5번째 줄이 잘렸던 자리
        inside: b.top >= cmd.top - 1 && b.bottom <= cmd.bottom + 1 && b.height > 12,
      };
    }),
    count: (() => { const c = document.getElementById('prepcount')!; return { text: c.textContent ?? '', shown: c.getClientRects().length > 0 && getComputedStyle(c).visibility !== 'hidden' }; })(),
    prepPhase: (document.getElementById('ctx-prep') as HTMLElement).dataset.phase ?? '',
    // 위 칸 · 판 · 아래 칸 차례가 전투와 같다 (옛 맞바꾸기는 걷었다)
    ordered: (() => {
      const y = (id: string) => document.getElementById(id)!.getBoundingClientRect().top;
      return y('top') < y('board') && y('board') < y('bottom');
    })(),
    stage: (document.getElementById('frame') as HTMLElement | null)?.dataset.stage ?? '',
    prepFlag: !!document.getElementById('frame')?.hasAttribute('data-prep'),
    // 남은 시간 — 정보 줄 시계 (옛 판 가운데 카운트는 칸째 없다)
    clock: (document.querySelector('#infobar .ib-timer') as HTMLElement | null)?.dataset.left ?? 'missing',
    oldClock: !!document.getElementById('countdown'),
    card: { view: (document.getElementById('ctx-card') as HTMLElement).dataset.view ?? '',
      unit: (document.querySelector('#ctx-card [data-unit]') as HTMLElement | null)?.dataset.unit ?? '' },
    unitPop: !document.getElementById('unitpop')!.classList.contains('hidden'),
    heads: [...document.querySelectorAll('#order .ord-thead')].length,
    // 판 가운데 — 꺾쇠 · 넷 · 꺾쇠, 보이는 단추는 하나
    acts: [...document.querySelectorAll('#ctx-prep button')].map((b) => (b as HTMLElement).dataset.action ?? ''),
    // 꺾쇠로 날려 보내는 중인 단추(`.pp-leaving`, 0.17초)는 뺀다 — 나가는 길이라 「서 있는」 단추가 아니다
    visible: [...document.querySelectorAll('#ctx-prep .pp-btn:not(.pp-leaving)')].filter((b) => (b as HTMLElement).getClientRects().length > 0)
      .map((b) => (b as HTMLElement).dataset.action ?? ''),
    item: (document.getElementById('ctx-prep') as HTMLElement).dataset.item ?? '',
    prepShown: getComputedStyle(document.getElementById('ctx-prep')!).display !== 'none',
    // 전투의 물음 팝업(`#askpop` 안의 `#ctx-flow`)은 배치 중 안 뜬다
    flowShown: document.getElementById('askpop')!.getClientRects().length > 0,
    go: btn('ready') ? { a: 'ready', off: btn('ready')!.disabled } : btn('begin') ? { a: 'begin', off: btn('begin')!.disabled } : null,
    intel: btn('intel') ? { off: btn('intel')!.disabled, why: btn('intel')!.title } : null,
    intelOpen: !document.getElementById('intel')!.classList.contains('hidden'),
    skillsOpen: !document.getElementById('prepskills')!.classList.contains('hidden'),
    intelRows: [...document.querySelectorAll('#intel .intel-tactics')].map((e) => ({
      unit: (e as HTMLElement).dataset.unit ?? '',
      col: (e.closest('.intel-col') as HTMLElement).dataset.side ?? '',
      tactics: [...e.querySelectorAll('.intel-tac')].map((c) => (c as HTMLElement).dataset.tactic ?? ''),
      slots: e.childElementCount,
      int: Number(e.closest('.intel-row')!.querySelector('.intel-int-n')!.textContent),
      broken: [...e.closest('.intel-row')!.querySelectorAll('img')].filter((g) => g.complete && g.naturalWidth === 0).length,
    })),
  };
});
{
  // 위 칸 검사가 연 판(seed 1 · 3v3 · 척후기 없음) 그대로 — 주사위는 이미 걷혔다
  let p = await prepProbe();
  if (!p.ordered || p.stage !== 'battle' || !p.prepFlag) fail(`배치 중 칸 차례가 전투와 다르다 (stage ${p.stage} · data-prep ${p.prepFlag} · 위→판→아래 ${p.ordered})`);
  if (p.oldClock) fail('걷은 판 가운데 카운트(#countdown)가 남아 있다');
  if (!/^\d+$/.test(p.clock)) fail(`배치 중 정보 줄 시계가 남은 시간을 안 센다: ${p.clock}`);
  // 판 가운데 카운트 「N초 전」 (2026-12-15) — 정보 줄 시계와 같은 수
  if (!p.count.shown || !/^\d+초 전$/.test(p.count.text) || Math.abs(parseInt(p.count.text, 10) - Number(p.clock)) > 1) {
    fail(`판 가운데 카운트가 정보 줄 시계(${p.clock})와 다르다: ${JSON.stringify(p.count)}`);
  }
  if (p.oldCmd) fail('걷은 명령 판(#cmd)이 남아 있다');
  if (p.acts.join(',') !== 'prev,ready,intel,order,skills,next') fail(`판 가운데 단추가 [${p.acts}] — 꺾쇠 · 준비완료 · 책략 확인 · 순서 보기 · 고유기술 보기 · 꺾쇠여야 한다`);
  if (p.item !== 'go' || p.visible.join(',') !== 'ready') fail(`처음 보이는 단추가 [준비완료] 하나가 아니다: ${p.item} / [${p.visible}]`);
  // 아래 칸 — 안 눌렀으면 내 첫 장수
  const firstMine = p.units.find((u) => u.side === 'P1')!.id;
  if (p.card.view !== 'picked' || p.card.unit !== firstMine) fail(`배치 중 아래 칸이 내 첫 장수 카드가 아니다: ${JSON.stringify(p.card)}`);
  // 꺾쇠 — 앞으로 한 바퀴 돌면 제자리, 뒤로 한 칸이면 마지막([고유기술 보기])
  for (const want of ['intel', 'order', 'skills', 'go']) {
    await page.click('#ctx-prep .pp-next');
    const got = await page.$eval('#ctx-prep', (e) => (e as HTMLElement).dataset.item);
    if (got !== want) fail(`꺾쇠 ▶ 가 [${want}]로 안 간다: ${got}`);
  }
  await page.click('#ctx-prep .pp-prev');
  if (await page.$eval('#ctx-prep', (e) => (e as HTMLElement).dataset.item) !== 'skills') fail('꺾쇠 ◀ 가 끝으로 안 돈다');

  // [고유기술 보기] → 판 위 고유기술 팝업
  await prepPress('skills');
  p = await prepProbe();
  if (!p.skillsOpen) fail('[고유기술 보기]를 눌렀는데 고유기술 팝업이 안 뜬다');
  if (p.rows.map((r) => r.unit).sort().join(',') !== p.units.map((u) => u.id).sort().join(',')) {
    fail(`고유기술 목록의 줄이 판의 전원이 아니다: ${p.rows.map((r) => r.unit)}`);
  }
  for (const r of p.rows) {
    const u = p.units.find((x) => x.id === r.unit)!;
    const skill = combatantById.get(u.officer)?.uniqueSkill ?? '';
    if (r.skill !== skill) fail(`${r.unit}의 고유기술 줄이 데이터와 다르다: ${r.skill} ≠ ${skill}`);
    if (r.off !== !skill) fail(`${r.unit} — 고유기술이 ${skill ? '있는데 꺼져' : '없는데 켜져'} 있다`);
    if (!r.inside) fail(`${r.unit}의 줄이 고유기술 팝업 밖으로 넘친다`);
    // 꼬마 그림은 제 진영 쪽 — 아군은 라벨 왼쪽(첫 칸), 적군은 오른쪽(끝 칸). 한 줄은 1 : 5 : 1
    if (r.side !== (u.side === 'P1' ? 'mine' : 'foe') || r.art !== (u.side === 'P1' ? 0 : 2)) fail(`${r.unit}의 꼬마 그림이 제 진영 쪽에 없다: ${JSON.stringify(r)}`);
    if (Math.abs(r.bannerW / r.artW - 5) > 0.6) fail(`고유기술 줄이 1 : 5 : 1이 아니다: ${JSON.stringify(r)}`);
    const tier = UNIQUE_SKILLS.find((x) => x.id === r.skill)?.tier ?? '';
    const frame = ({ S: 's-e', E: 's-e', A: 'a', B: 'b' } as Record<string, string>)[tier] ?? '';
    if (r.frame !== frame) fail(`${r.unit}의 라벨 프레임이 등급(${tier || '없음'})과 다르다: ${JSON.stringify(r)}`);
    if (r.neon !== (r.side === 'mine')) fail(`고유기술 팝업의 초록 네온은 우리 편만이다: ${JSON.stringify(r)}`);
  }
  // 순서 — SP가 적은 것부터, 같으면 쓸 차례가 먼저 오는 것부터. 고유기술이 없는 장수는 맨 아래(차례 순)
  {
    const st = await page.evaluate(() => (window as any).__battle.scene.debugPlayback.state);
    const alive = (Object.values(st.units) as { alive: boolean }[]).filter((u) => u.alive).length;
    const turn = new Map(firstTurns(st, alive).map((s, i) => [s.unit, i] as const));
    const key = (id: string) => {
      const sk = combatantById.get(st.units[id].officer)?.uniqueSkill;
      return [sk ? uniqueSkillCost(st.units[id]) ?? 99 : Infinity, turn.get(id as never) ?? Infinity] as const;
    };
    const want = p.rows.map((r) => r.unit).sort((a, b) => key(a)[0] - key(b)[0] || key(a)[1] - key(b)[1]);
    if (p.rows.map((r) => r.unit).join(',') !== want.join(',')) fail(`고유기술 목록이 SP · 차례 순이 아니다: ${p.rows.map((r) => r.unit)} ≠ ${want}`);
  }
  // 머리 줄 — 왼쪽 벽에 아군(사람이 남군 P1)의 도시, 오른쪽 벽에 적군의 도시(데모는 진영 이름) (2026-12-15 기획자)
  const armies = await page.evaluate(() => {
    const c = document.querySelector('#prepskills .sk-head-row')!.getBoundingClientRect();
    return [...document.querySelectorAll<HTMLElement>('#prepskills .sk-army')].map((a) => {
      const ab = a.getBoundingClientRect();
      return { army: a.dataset.army ?? '', side: a.dataset.side ?? '', text: a.textContent ?? '', left: ab.left - c.left, right: c.right - ab.right };
    });
  });
  if (armies.map((x) => `${x.army}/${x.side}`).join(',') !== 'P1/mine,P2/foe' || armies.some((x) => !x.text)
    || armies[0]!.left > armies[0]!.right || armies[1]!.right > armies[1]!.left) {
    fail(`고유기술 팝업 머리 줄의 도시 이름이 어긋난다: ${JSON.stringify(armies)}`);
  }
  // 명패 「고유기술」 — 판때기 **위 테** 가운데. 위 끝 가까이 있고 **어느 줄도 가리지 않는다**
  const plate = await page.evaluate(() => {
    const p = document.querySelector('#prepskills .sk-plate'); const c = document.getElementById('prepskills')!.getBoundingClientRect();
    const b = p?.getBoundingClientRect();
    if (!b) return null;
    const covered = [...document.querySelectorAll('#prepskills .sk-row')].filter((r) => {
      const q = r.getBoundingClientRect();
      return q.top < b.bottom - 1 && q.bottom > b.top + 1 && q.left < b.right - 1 && q.right > b.left + 1;
    }).length;
    const f = document.getElementById('frame')!.getBoundingClientRect();
    return { text: p!.textContent, w: c.width / f.width, h: c.height / f.height, high: b.top < c.top + b.height / 2, covered,
      check: !!document.querySelector('#prepskills .pop-check'),
      mid: Math.abs((b.left + b.right) / 2 - (c.left + c.right) / 2) };
  });
  if (!plate || !plate.text || !plate.high || plate.covered > 0 || plate.mid > 2 || !plate.check) fail(`고유기술 명패가 위 테 가운데에 없거나 줄을 가린다(또는 체크가 없다): ${JSON.stringify(plate)}`);
  if (Math.abs(plate!.w - 0.9) > 0.02 || Math.abs(plate!.h - 0.8) > 0.02) fail(`고유기술 팝업이 화면의 90% × 80%가 아니다: ${JSON.stringify(plate)}`);
  // 라벨 → 고유기술 팝업 (메타의 SkillModal과 같은 껍데기 · 발동 영상 단추는 없다, 100쪽 4)
  const withSkill = p.rows.find((r) => !r.off);
  if (!withSkill) fail('seed 1 · 3v3에 고유기술 있는 장수가 없다 — 설명 검사가 돌지 않는다');
  await page.click(`#prepskills .sk-row[data-unit="${withSkill!.unit}"] .sk-banner`);
  const pop = await page.evaluate(() => {
    const root = document.getElementById('skillpop')!;
    return { open: !root.classList.contains('hidden'), skill: root.dataset.skill ?? '',
      shell: !!root.querySelector('.modal.ofc-skill-modal'), preview: !!root.querySelector('[data-action="preview"]'),
      back: !!root.querySelector('[data-action="close"]') };
  });
  if (!pop.open || pop.skill !== withSkill!.skill || !pop.shell) fail(`라벨을 눌렀는데 고유기술 팝업이 안 뜬다: ${JSON.stringify(pop)}`);
  if (pop.preview) fail('전투 판 위의 고유기술 팝업에 [발동 영상 보기]가 있다 (100쪽 4 — 없어야 한다)');
  await page.click('#skillpop [data-action="close"]');
  if (await page.evaluate(() => !document.getElementById('skillpop')!.classList.contains('hidden'))) fail('[뒤로]를 눌렀는데 고유기술 팝업이 안 닫힌다');
  // 꼬마 그림 → 그 장수가 아래 칸 카드에, 고유기술 팝업은 닫힌다. 장수 팝업은 배치 중 안 뜬다
  const anyRow = p.rows.find((r) => r.side === 'foe')!;
  await page.click(`#prepskills .sk-row[data-unit="${anyRow.unit}"] button.sk-art`);
  await page.waitForTimeout(100);
  p = await prepProbe();
  if (p.card.unit !== anyRow.unit || p.skillsOpen || p.unitPop) fail(`꼬마 그림을 눌렀는데 아래 칸 카드가 그 장수가 아니다: ${JSON.stringify({ card: p.card, skills: p.skillsOpen, pop: p.unitPop })}`);

  // 물음 팝업(#askpop)은 배치 중 숨는다
  if (p.prepPhase !== 'deploying' || !p.prepShown || p.flowShown) {
    fail(`배치 중 판 가운데가 어긋난다 (phase ${p.prepPhase} · prep ${p.prepShown} · flow ${p.flowShown})`);
  }
  if (p.go?.a !== 'ready' || p.go.off) fail(`[준비완료]가 없거나 꺼져 있다: ${JSON.stringify(p.go)}`);
  // 척후기가 없다 → 꺼짐 + 꺼진 이유. 엔진의 답과 같아야 한다
  const blind = revealedTo(p.units);
  if (blind || !p.intel || !p.intel.off) fail(`척후기가 없는데 [책략 확인]이 켜져 있다 (엔진 ${blind} · ${JSON.stringify(p.intel)})`);
  if (!p.intel.why) fail('[책략 확인]이 꺼진 이유(title)를 안 적는다');
  await prepTurnTo('go');
  console.log(`✓ 배치 화면(2026-12-14) — 위 칸 · 판 · 아래 칸 전투 그대로 · 시계 ${p.clock}초(정보 줄) = 판 가운데 「${p.count.text}」 · 판 가운데 [준비완료] + 꺾쇠 넷 돌기 · [고유기술 보기] 한 단 ${p.rows.length}줄 (데이터와 일치 · SP · 차례 순 · 1 : 5 : 1 · 칸 안) → 라벨 = 고유기술 팝업(영상 없음) · 꼬마 = 아래 칸 카드 · [책략 확인] 꺼짐(척후기 없음)`);
}

// ── 배치 중 장수를 누르면 (pptx 90쪽 · 전투 UI 개편 6단계) ─────
// 아군 = **금테(옮기기 선택)와 아래 칸 카드가 함께** (2026-12-14 — 장수 팝업 대신 아래 칸). 같은 아군 다시 → 둘 다 꺼짐 · 진영 안 빈 칸 → 옮기고 둘 다 꺼짐.
// 적 = 카드만(금테는 그대로). 카메라는 배치 내내 판 전체다(6단계 확정 3 — 옮길 자리가 진영 끝까지 퍼진다).
// `popup`은 고른 장수(씬의 `selected`) — 꺼지면 아래 칸은 내 첫 장수로 돌아간다. 장수 팝업은 배치 중 언제나 닫혀 있다
{
  const dsc = () => page.evaluate(() => {
    const sc = (window as any).__battle.scene;
    const card = (document.querySelector('#ctx-card [data-unit]') as HTMLElement | null)?.dataset.unit ?? '';
    const sel = (sc.selected as string | null) ?? '';
    return { deploying: sc.debugDeploying as string | null, popup: sel, cardOk: !sel || card === sel,
      unitPop: !document.getElementById('unitpop')!.classList.contains('hidden'),
      cue: sc.debugCameraCue() as { scale: number } };
  });
  const units = await page.evaluate(() => Object.values((window as any).__battle.scene.debugPlayback.state.units as Record<string, any>)
    .map((u: any) => ({ id: u.id as string, side: u.side as string, x: u.pos.x as number, y: u.pos.y as number })));
  const mine = units.find((u) => u.side === 'P1')!;
  const foe = units.find((u) => u.side === 'P2')!;
  await clickCell(mine);
  await page.waitForTimeout(150);
  let d = await dsc();
  if (d.deploying !== mine.id || d.popup !== mine.id || !d.cardOk || d.unitPop) fail(`배치 중 아군을 눌렀는데 금테 · 아래 칸 카드가 함께 안 선다: ${JSON.stringify(d)}`);
  if (d.cue.scale !== 1) fail(`배치 중 팝업을 열었는데 카메라가 확대됐다 (×${d.cue.scale}) — 배치 내내 판 전체다`);
  // 적을 누르면 적 팝업 — 금테는 남는다
  await clickCell(foe);
  await page.waitForTimeout(150);
  d = await dsc();
  if (d.popup !== foe.id || d.deploying !== mine.id || !d.cardOk || d.unitPop) fail(`배치 중 적을 눌렀는데 적 카드 + 금테 유지가 아니다: ${JSON.stringify(d)}`);
  // 같은 아군을 두 번 → 고르고, 다시 누르면 둘 다 꺼진다
  await clickCell(mine);
  await page.waitForTimeout(150);
  d = await dsc();
  if (d.deploying !== null || d.popup !== '') fail(`고른 아군을 다시 눌렀는데 금테 · 팝업이 안 꺼진다: ${JSON.stringify(d)}`);
  await clickCell(mine);
  await page.waitForTimeout(150);
  // 진영 안 빈 칸으로 옮기면 둘 다 꺼진다 — 내 진영(아래 5행)에서 빈 칸을 고른다
  const dest = await page.evaluate((id) => {
    const st = (window as any).__battle.scene.debugPlayback.state;
    const u = st.units[id];
    const taken = new Set(Object.values(st.units as Record<string, any>).map((x: any) => `${x.pos.x},${x.pos.y}`));
    for (const [dx, dy] of [[1, 0], [-1, 0], [2, 0], [-2, 0], [0, 1], [0, -1]]) {
      const x = u.pos.x + dx!, y = u.pos.y + dy!;
      if (x >= 0 && x < st.boardSize.x && y >= st.boardSize.y - 5 && y < st.boardSize.y && !taken.has(`${x},${y}`)) return { x, y };
    }
    return null;
  }, mine.id);
  if (!dest) fail('옮겨 볼 빈 칸이 진영 안에 없다');
  await clickCell(dest!);
  await page.waitForTimeout(250);
  d = await dsc();
  const moved = await page.evaluate((id) => (window as any).__battle.scene.debugPlayback.state.units[id].pos, mine.id);
  if (moved.x !== dest!.x || moved.y !== dest!.y) fail(`빈 칸을 눌렀는데 옮겨지지 않았다 (${moved.x},${moved.y})`);
  if (d.deploying !== null || d.popup !== '') fail(`옮긴 뒤에도 금테 · 팝업이 남아 있다: ${JSON.stringify(d)}`);
  console.log(`✓ 배치 중 아군 → 금테 + 아래 칸 카드(카메라는 판 전체 · 장수 팝업 없음) · 적 → 적 카드(금테 유지) · 다시 → 둘 다 꺼짐 · 빈 칸 → 옮기고 둘 다 꺼짐`);
}
{
  // 켜진 갈래 — 남군 전원이 척후기. 5v5라야 「다섯 줄이 칸 안에 드는가」도 본다.
  // `late=3000` — 상대가 내 [준비완료] 3초 뒤에 준비한다. 대기(`waiting`)는 온라인 두 탭으로만 닿던 갈래다(8단계)
  await page.goto(`${BASE}/?demo=1&seed=1&mode=5v5&side=P1&deploy=1&late=3000&items=cheok-hu-gi`, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => (window as any).__battle?.scene?.debugPlayback?.phase === 'deploying', null, { timeout: 15_000 });
  await prepPress('skills');
  let p = await prepProbe();
  if (p.rows.length !== 10 || p.rows.some((r) => !r.inside)) {
    fail(`5v5 고유기술 목록이 열 줄로 칸 안에 안 든다: ${JSON.stringify(p.rows.map((r) => r.inside))}`);
  }
  await page.click('#prepskills', { position: { x: 6, y: 6 } });
  if ((await prepProbe()).skillsOpen) fail('고유기술 팝업의 빈 곳을 눌렀는데 안 닫힌다');
  await prepPress('skills');
  await page.click('#prepskills .pop-check');
  if ((await prepProbe()).skillsOpen) fail('고유기술 팝업의 체크를 눌렀는데 안 닫힌다');
  if (!revealedTo(p.units) || !p.intel || p.intel.off) fail(`척후기를 들었는데 [책략 확인]이 꺼져 있다: ${JSON.stringify(p.intel)}`);
  await prepPress('intel');
  p = await prepProbe();
  const foes = p.units.filter((u) => u.side === 'P2');
  if (!p.intelOpen) fail('[책략 확인]을 눌렀는데 적 책략 팝업이 안 뜬다');
  if (p.intelRows.map((r) => r.unit).sort().join(',') !== p.units.map((u) => u.id).sort().join(',')) {
    fail(`책략 팝업의 칸이 양쪽 전원이 아니다: ${p.intelRows.map((r) => r.unit)}`);
  }
  for (const r of p.intelRows) {
    const u = p.units.find((x) => x.id === r.unit)!;
    if (r.col !== (u.side === 'P1' ? 'mine' : 'foe')) fail(`${r.unit}이 ${r.col} 단에 섰다 — 왼쪽이 우리 편이다`);
    if (r.tactics.join(',') !== u.tactics.join(',')) fail(`${r.unit}의 책략 그림이 상태와 다르다: ${r.tactics} ≠ ${u.tactics}`);
    if (r.slots !== 8) fail(`${r.unit}의 책략 자리가 여덟이 아니다: ${r.slots}`);
    if (!(r.int > 0) || r.broken > 0) fail(`${r.unit} — 지력 · 그림이 비었다: ${JSON.stringify(r)}`);
  }
  if (p.intelRows.filter((r) => r.col === 'foe').every((r) => r.tactics.length === 0)) fail('적이 책략을 하나도 안 들었다 — 그림 → 설명 검사가 돌지 않는다');
  // 다섯 장수의 책략 자리가 전부 제 칸 · 팝업 안에 들고, 우리 편은 왼쪽 · 적은 오른쪽에 붙는다 (2026-12-15)
  const cut = await page.evaluate(() => {
    const box = document.getElementById('intel')!.getBoundingClientRect();
    return [...document.querySelectorAll('#intel .intel-row')].filter((r) => {
      const b = r.getBoundingClientRect();
      const q = [...r.querySelectorAll('.intel-tactics > *, .intel-mini, .intel-int')].map((c) => c.getBoundingClientRect());
      const mini = r.querySelector('.intel-mini')!.getBoundingClientRect(); const int = r.querySelector('.intel-int')!.getBoundingClientRect();
      const first = r.querySelector('.intel-tactics > *')!.getBoundingClientRect();
      const mine = (r.parentElement as HTMLElement).dataset.side === 'mine';
      const hug = mine ? mini.left < b.left + 2 && mini.right < int.left && first.left < b.left + 4 : mini.right > b.right - 2 && int.right < mini.left && first.right > b.right - 4;
      return !hug || b.bottom > box.bottom || q.some((c) => c.bottom > b.bottom + 1 || c.right > b.right + 1 || c.left < b.left - 1);
    }).map((r) => (r as HTMLElement).dataset.unit);
  });
  if (cut.length > 0) fail(`책략 팝업에서 잘리거나 벽에 안 붙은 장수: ${cut}`);
  // 우리 편 꼬마만 초록 네온 (2026-12-15 기획자)
  const neon = await page.evaluate(() => [...document.querySelectorAll('#intel .intel-col')].map((c) => [...c.querySelectorAll('.intel-mini > img')]
    .map((g) => getComputedStyle(g).animationName === 'ord-neon')));
  if (neon[0]!.length === 0 || neon[0]!.some((x) => !x) || neon[1]!.some((x) => x)) fail(`책략 팝업의 네온이 우리 편에만 있지 않다: ${JSON.stringify(neon)}`);
  // 책략을 누르면 설명 팝업이 그 위에 하나 더 (91쪽)
  await page.click('#intel .intel-tac');
  const tacticTip = await page.evaluate(() => ({
    tip: !document.getElementById('tip')!.classList.contains('hidden') && !!document.querySelector('#tip .tip-name.tactic')
      && (() => { const b = document.querySelector('#tip .tip-name')!.getBoundingClientRect(); return !!document.elementFromPoint(b.left + 3, b.top + 3)?.closest('#tip'); })(),
    intel: !document.getElementById('intel')!.classList.contains('hidden'),
  }));
  if (!tacticTip.tip || !tacticTip.intel) fail(`책략 그림 → 설명 팝업이 팝업 위에 안 뜬다: ${JSON.stringify(tacticTip)}`);
  await page.click('#tip .tip-close');
  await page.click('#intel .pop-check');
  if ((await prepProbe()).intelOpen) fail('적 책략 팝업이 체크로 안 닫힌다');
  // **판 아무 데나 누르면 닫힌다** (6단계 확정 5) — 팝업이 판 대부분을 덮으므로 그 밖으로 드러난 판 칸을 누른다
  await prepPress('intel');
  if (!(await prepProbe()).intelOpen) fail('[책략 확인]을 다시 눌렀는데 팝업이 안 뜬다');
  const bare = await page.evaluate(() => {
    const sc = (window as any).__battle.scene;
    const st = sc.debugPlayback.state;
    const rect = (sc.game.canvas as HTMLCanvasElement).getBoundingClientRect();
    const v = sc.cameras.main.worldView;
    const taken = new Set(Object.values(st.units as Record<string, any>).map((x: any) => `${x.pos.x},${x.pos.y}`));
    for (let y = st.boardSize.y - 1; y >= 0; y--) {
      for (let x = 0; x < st.boardSize.x; x++) {
        if (taken.has(`${x},${y}`)) continue;
        const px = rect.left + ((x * 96 + 48 - v.x) / v.width) * rect.width;
        const py = rect.top + ((y * 120 + 60 - v.y) / v.height) * rect.height;
        if (document.elementFromPoint(px, py)?.id === 'prepshade') return { x: px, y: py };
      }
    }
    return null;
  });
  if (!bare) fail('책략 팝업 밖의 판이 어두운 뒷배경(#prepshade)에 덮이지 않았다');
  await page.mouse.click(bare!.x, bare!.y);
  await page.waitForTimeout(150);
  if ((await prepProbe()).intelOpen) fail('판을 눌렀는데 적 책략 팝업이 안 닫힌다 (6단계 확정 5)');
  if (await page.locator('#prepshade').isVisible()) fail('팝업이 닫혔는데 어두운 뒷배경이 남았다');
  console.log('✓ 판 아무 데나 → 적 책략 팝업 닫힘');

  // 정찰 — 같은 자리에서 [전투 시작]으로. 팝업을 열어 둔 채 시작하면 함께 걷힌다
  await prepTurnTo('go');
  await page.click('#ctx-prep button[data-action="ready"]');
  // 대기 — 내가 먼저 준비를 마쳤다. 상대가 아직이라 배치 단계 안에 머문다(전선 `waiting` → 재생기 `deploying`)
  await page.waitForFunction(() => (document.getElementById('ctx-prep') as HTMLElement).dataset.phase === 'waiting', null, { timeout: 5_000 })
    .catch(() => fail('[준비완료]를 눌렀는데 대기 화면이 안 선다 (?late=3000)'));
  p = await prepProbe();
  const waitPhase = await page.evaluate(() => (window as any).__battle.scene.debugPlayback.phase);
  if (waitPhase !== 'deploying') fail(`대기 중인데 재생기 단계가 ${waitPhase}다 — 상대를 안 기다리고 넘어갔다`);
  if (p.go?.a !== 'ready' || !p.go.off) fail(`대기 중인데 [준비완료]가 다시 눌린다: ${JSON.stringify(p.go)}`);
  if (!p.intel || p.intel.off) fail('대기 중에 [책략 확인]이 꺼졌다 — 척후기를 들었으면 기다리는 동안에도 본다');
  console.log(`✓ 배치 대기(waiting) — [준비완료] 꺼짐 · [책략 확인] 켜짐 → 상대 준비 뒤 정찰`);
  // 판은 다음 프레임에 다시 그린다 — 재생기의 단계가 아니라 **그려진 판**을 기다린다
  await page.waitForFunction(() => (document.getElementById('ctx-prep') as HTMLElement).dataset.phase === 'scouting', null, { timeout: 10_000 });
  p = await prepProbe();
  if (p.prepPhase !== 'scouting' || p.go?.a !== 'begin' || p.go.off || p.intel?.off !== false || !/^\d+$/.test(p.clock)) {
    fail(`정찰 중 판 가운데가 어긋난다: ${JSON.stringify({ phase: p.prepPhase, go: p.go, intel: p.intel, clock: p.clock })}`);
  }
  // 팝업을 열어 둔 채 시작 — 팝업이 판 가운데를 덮어 손으로는 못 누르니 DOM으로 누른다(걷히는가만 본다)
  await prepPress('intel');
  await page.evaluate(() => (document.querySelector('#ctx-prep button[data-action="begin"]') as HTMLButtonElement).click());
  await page.waitForFunction(() => !['deploying', 'scouting'].includes((window as any).__battle.scene.debugPlayback.phase), null, { timeout: 10_000 });
  await page.waitForTimeout(100);
  p = await prepProbe();
  if (p.intelOpen) fail('전투가 시작됐는데 적 책략 팝업이 남아 있다');
  if (p.prepShown || p.prepPhase !== '') fail(`전투가 시작됐는데 배치 판이 남아 있다 (phase ${p.prepPhase})`);
  if (p.skillsOpen || p.card.view === 'picked') fail('전투가 시작됐는데 배치의 고유기술 팝업 · 고른 장수 카드가 남아 있다');
  console.log(`✓ [책략 확인] 켜짐(척후기) → 양쪽 두 단(적 ${foes.length}명) [꼬마 + 기물][지력][책략 여덟 자리] = 상태 · 그림 → 설명 · 다섯 칸 안 · 체크 닫기 → 정찰 [전투 시작] → 배치 판 · 팝업 걷힘`);
}

// ── 턴 흐름 (GDD §3.4 · pptx 29쪽 · 전투 화면 개편 2 · 3단계) ─────────
// 고유기술을 쓸 수 있으면 돌림판의 **맨 앞 칸이자 처음 명령**이 [고유기술]이다(옛 「고유기술 물음」 팝업을 갈음했다, 2026-12-02).
// SP가 모이길 기다리지 않도록 ?sp=로 채워 두고 새 판을 연다.

await page.goto(`${BASE}/?demo=1&seed=3&mode=3v3&side=P1&sp=25`, { waitUntil: 'networkidle' });
// SP가 가득이라 AI가 먼저 서면 고유기술 연출(`SKILL_FX_MS` 8초)이 먼저 돈다 — 넉넉히 기다린다
let s = await myTurn(60_000);
if (s?.phase !== 'awaitingInput') fail(`새 판에서 내 차례가 오지 않았다 (${s?.phase} · ${s?.activeUnit})`);

/** 지금 차례에 고유기술을 쓸 수 있는가(엔진) · 돌림판의 처음 명령 · 아래 칸 카드 */
const ask = async () => {
  const p = (await probe())!;
  const st = await page.evaluate(() => (window as any).__battle.scene.debugPlayback.state);
  const c = p.phase === 'awaitingInput' && !p.busy ? commandsFor(st, 'P1') : null;
  return { shown: !!c?.unique && p.wheel.shown, first: p.wheel.item, card: p.card, active: p.activeUnit ?? '', officer: st.activeUnit ? st.units[st.activeUnit].officer as string : '' };
};

// 고유기술이 있는 장수가 제어권을 잡을 때까지 턴을 넘긴다
let prompt = await ask();
for (let i = 0; i < 8 && !prompt.shown; i++) {
  await endTurnNow();
  await myTurn();
  prompt = await ask();
}
if (!prompt.shown) fail('SP를 채웠는데도 고유기술을 쓸 수 있는 내 차례가 오지 않았다');
// 처음 명령은 [고유기술] — 고유기술 → 일기토/설전 → … 순으로 고른다(3단계 7)
if (prompt.first !== 'unique') fail(`고유기술을 쓸 수 있는데 돌림판의 처음 명령이 [${prompt.first}]이다`);
{
  const ring = await wheelList();
  const want = engineWheel(await page.evaluate(() => (window as any).__battle.scene.debugPlayback.state));
  if (ring.join() !== want.join()) fail(`고유기술 차례의 돌림판이 [고유기술]부터 엔진 순서가 아니다: 화면 [${ring.join(' ')}] · 엔진 [${want.join(' ')}]`);
  // 무엇인지는 아래 칸 장수 카드의 고유기술 아이콘이 보여 주고, 누르면 그 장수의 고유기술 소개(4차 6)
  const skill = combatantById.get(prompt.officer)?.uniqueSkill ?? '';
  if (prompt.card.view !== 'self' || prompt.card.unit !== prompt.active || prompt.card.skill !== skill) {
    fail(`고유기술 차례에 아래 칸이 내 장수 카드(고유기술 ${skill})가 아니다: ${JSON.stringify(prompt.card)}`);
  }
  await page.click('#ctx-card .oc-skill .oc-label');
  await page.waitForTimeout(150);
  const pop = await page.evaluate(() => {
    const root = document.getElementById('skillpop')!;
    return { open: !root.classList.contains('hidden'), skill: root.dataset.skill ?? '' };
  });
  if (!pop.open || pop.skill !== skill) fail(`장수 카드의 고유기술 아이콘을 눌렀는데 그 기술의 팝업이 안 뜬다: ${JSON.stringify(pop)}`);
  await page.click('#skillpop [data-action="close"]');
  await page.waitForTimeout(150);
  console.log(`✓ [1] 고유기술 차례 — 돌림판 처음 [고유기술] · 고리 [${ring.join(' ')}] = 엔진 · 카드의 고유기술 아이콘 → ${skill} 소개`);
}

// 쓰지 않으려면 돌린다 — 〉 한 번에 다음 명령으로(돌리기만으로는 아무것도 안 쏜다)
await page.click('#wheel .cw-next');
await page.waitForTimeout(150);
s = (await probe())!;
if (s.wheel.item === 'unique' || s.flow !== 'menu') fail(`〉를 눌렀는데 [고유기술]에서 넘어가지 않는다 (${s.wheel.item} · ${s.flow})`);
if (s.boardMode !== 'idle') fail('돌리기만 했는데 판에 무언가 깔렸다 — 가운데를 눌러야 들어간다');
if (!engineWheel(await page.evaluate(() => (window as any).__battle.scene.debugPlayback.state)).includes('castTactic+')) fail('「책략」이 잠겨 있다');
console.log(`✓ [1] 〉 → [${s.wheel.item}] · 아무것도 안 쏨`);
const kept = s.pos!;

// [3] 책략 — 목록(맥락 판) → 조준 → 확인창 → 시전. 상태이상이 실제로 붙는지까지 본다.
await pressCmd('castTactic');
await page.waitForTimeout(150);
const tacState = await page.evaluate(() => {
  const st = (window as any).__battle.scene.debugPlayback.state;
  const u = st.units[st.activeUnit];
  return {
    known: u.tactics as string[],
    rows: [...document.querySelectorAll('#ctx-flow .cx-row[data-tactic]')]
      .map((b) => ({ id: (b as HTMLElement).dataset.tactic ?? '', on: !(b as HTMLButtonElement).disabled })),
    slots: document.querySelectorAll('#ctx-flow .cx-row.cx-slot').length,
    view: (document.getElementById('ctx-flow') as HTMLElement).dataset.view ?? '',
    popup: !document.getElementById('askpop')!.classList.contains('hidden'),
  };
});
const list = tacState.rows;
if (tacState.view !== 'list' || !tacState.popup) fail(`[책략]을 눌렀는데 물음 팝업에 책략 목록이 없다 (${tacState.view}, 팝업 ${tacState.popup})`);
// 목록 = 그 장수가 배운 책략 그대로(순서까지), 빈 칸은 8칸을 채운다 (2026-12-06 — 두 열 × 네 줄을 늘 미리 깐다)
if (list.map((t) => t.id).join() !== tacState.known.join()) {
  fail(`책략 목록이 장수의 책략과 다르다 — [${list.map((t) => t.id)}] vs [${tacState.known}]`);
}
if (list.length + tacState.slots !== 8) fail(`책략 칸이 8칸이 아니다 — 책략 ${list.length} + 빈 칸 ${tacState.slots}`);
const usable = list.find((t) => t.on);
if (!usable) fail(`쓸 수 있는 책략이 하나도 없다: ${JSON.stringify(list)}`);
console.log(`✓ [3] 책략 목록(물음 팝업) ${list.length}종 + 빈 칸 ${tacState.slots} (사용 가능 ${list.filter((t) => t.on).length}종)`);

const mpBefore = await page.evaluate(() => {
  const st = (window as any).__battle.scene.debugPlayback.state;
  return st.units[st.activeUnit].mp as number;
});
const caster = (await probe())!.activeUnit!;

await page.click(`#ctx-flow .cx-row[data-tactic="${usable!.id}"]`);
await page.waitForTimeout(150);
const aim = await page.evaluate(() => {
  const p = document.getElementById('ctx-flow') as HTMLElement;
  const d = p.querySelector('.cx-tac-desc') as HTMLElement | null;
  return {
    cells: (window as any).__battle.scene.debugAimCells() as { x: number; y: number }[],
    marks: (window as any).__battle.scene.debugMarkCommands() as number,
    view: p.dataset.view ?? '', aimKind: p.dataset.aim ?? '',
    descTactic: d?.dataset.tactic ?? '',
    mp: d?.querySelector('.lv-tactic-mp')?.textContent ?? '',
    text: d?.querySelector('.lv-tactic-text')?.textContent ?? '',
    x: !!p.querySelector('.cx-x[data-action="cancel"]'),
  };
});
// 「대상을 선택해주세요」 + [X], 그 밑에 책략 설명 두루마리(이름 (MP) · 효과문 · 발동 조건) — 2026-12-06
if (aim.view !== 'aim' || aim.aimKind !== 'tactic') fail(`조준 중인데 물음 팝업이 책략 조준이 아니다 (${aim.view}/${aim.aimKind})`);
if (aim.descTactic !== usable!.id) fail(`조준 중 설명 두루마리가 고른 책략이 아니다 (${aim.descTactic} vs ${usable!.id})`);
if (!/^\(MP: \d+\)$/.test(aim.mp) || aim.text.length < 4) fail(`조준 중 설명에 MP · 효과문이 없다: "${aim.mp}" "${aim.text}"`);
if (!aim.x) fail('책략 조준 판에 [X](취소)가 없다');
if (aim.cells.length === 0) fail(`「${usable!.id}」 조준 후보가 하나도 칠해지지 않았다`);
// 조준 후보는 **유닛이 서 있는 칸**이다. 칸을 채우기만 하면 초상화(depth 10)가 그대로 덮어
// 화면에서는 아무것도 안 보인다. 유닛 위층(depth 15)에 테두리를 그렸는지 확인한다.
if (aim.marks === 0) fail('조준 후보가 유닛 위에 표시되지 않는다 — 초상화에 가려 보이지 않는다');
console.log(`✓ [3] 조준 — 후보 ${aim.cells.length}칸(유닛 위 표시 확인), 설명 두루마리 ${aim.mp} + [X]`);

/*
 * 대상은 판에서 고르거나 **순서 트랙의 말**로 고른다(2026-10-06 기획자 확정 — 옛 카드 줄 · 순서 판의 줄이 하던 일,
 * 전투 화면 개편 2에서 순서 판이 순서 트랙이 됐다 — `focusFromOrder`).
 */
await settle();
const picked = await page.evaluate((cells) => {
  const sc = (window as any).__battle.scene;
  const st = sc.debugPlayback.state;
  const rect = (sc.game.canvas as HTMLCanvasElement).getBoundingClientRect();
  const v = sc.cameras.main.worldView;
  const rows = new Set([...document.querySelectorAll('#race .rt-runner[data-unit]')].map((r) => (r as HTMLElement).dataset.unit));
  const at = cells.map((c) => {
    const x = rect.left + ((c.x * 96 + 48 - v.x) / v.width) * rect.width;
    const y = rect.top + ((c.y * 120 + 60 - v.y) / v.height) * rect.height;
    // 조준 판(물음 팝업)은 판 위에 떠 있어 후보 칸을 덮을 수 있다 — 판에서 실제로 눌리는 칸인가
    const open = document.elementFromPoint(x, y)?.tagName === 'CANVAS';
    return { c, open, u: Object.values(st.units as Record<string, any>).find((u: any) => u.alive && u.pos.x === c.x && u.pos.y === c.y) as any };
  }).filter((a) => a.u);
  const hit = at.find((a) => a.open && rows.has(a.u.id)) ?? at.find((a) => a.open) ?? at[0];
  return hit ? { cell: hit.c, id: hit.u.id as string, inOrder: rows.has(hit.u.id), open: hit.open,
    covered: at.filter((a) => !a.open).length, total: at.length } : null;
}, aim.cells);
if (!picked) fail(`조준 후보 (${aim.cells[0]!.x},${aim.cells[0]!.y})에 기물이 없다`);
const target = picked!.cell;
const targetId = picked!.id;
// 후보가 전부 조준 판 밑이면 판에서 고를 수 없다 — 그때는 순서 트랙의 말로 고른다(사람도 같은 길을 쓴다)
let targetHit = 'race';
if (picked!.open) targetHit = await clickCell(target);
else await page.evaluate((id) => (document.querySelector(`#race .rt-runner[data-unit="${id}"]`) as HTMLElement).click(), targetId);
if (picked!.covered) console.log(`· 조준 후보 ${picked!.total}칸 중 ${picked!.covered}칸이 조준 판(물음 팝업) 밑에 깔렸다${picked!.open ? '' : ' — 순서 트랙으로 고름'}`);
await page.waitForTimeout(300);

/*
 * 시전 확인창 — 「책략을 사용합니다」 + 엠블럼 「(확률%)」 + [취소][확인] (94쪽 · 2026-12-03).
 * 확률은 엔진의 `illusionChance()`가 낸 값이라 화면이 따로 계산하지 않는다.
 */
{
  const box = await page.evaluate(() => {
    const p = document.getElementById('ctx-flow') as HTMLElement;
    return {
      view: p.dataset.view ?? '', kind: p.dataset.kind ?? '',
      title: p.querySelector('.cx-q')?.textContent ?? '',
      text: p.querySelector('.cx-text, .cx-tac-desc')?.textContent ?? '',
      rate: p.querySelector('.cx-pick[data-kind="tactic"] .v')?.textContent ?? '',
      emblem: !!p.querySelector('.cx-pick[data-kind="tactic"] .ic img'),
      buttons: [...p.querySelectorAll('.cx-buttons button')].map((b) => (b as HTMLElement).dataset.action ?? ''),
      popup: !document.getElementById('askpop')!.classList.contains('hidden'),
    };
  });
  if (box.view !== 'confirm' || box.kind !== 'tactic') fail(`대상을 골랐는데 시전 확인창이 아니다 (${box.view}/${box.kind}) — 누른 자리 ${targetHit} · 칸 (${target.x},${target.y})`);
  if (!box.popup) fail('시전 확인창이 떴는데 물음 팝업이 숨어 있다');
  // 설명은 조준 단계에서 보였다 — 확인창은 성공 확률만(2026-10-16, 설명까지 두니 칸 안에서 스크롤이 생겼다)
  if (box.text) fail(`확인창에 효과 설명이 남아 있다: "${box.text}"`);
  if (!/^\(\d+%\)$/.test(box.rate)) fail(`환술인데 성공 확률이 없다: "${box.rate}"`);
  const want = illusionChance(await page.evaluate(() => (window as any).__battle.scene.debugPlayback.state), caster as any, usable!.id as any, targetId as any);
  if (want === null || box.rate !== `(${want}%)`) fail(`확인창 확률 ${box.rate} ≠ 엔진 illusionChance ${want}%`);
  if (!box.emblem) fail('확인창에 책략 엠블럼이 없다');
  if (!box.buttons.includes('commit') || !box.buttons.includes('cancel')) {
    fail(`[취소][확인]이 아니다: [${box.buttons.join(' ')}]`);
  }
  // 확인창이 뜬 동안 카메라는 **대상**을 비춘다
  const cam = (await probe())!.camera;
  if (cam.cell?.x !== target.x || cam.cell?.y !== target.y) {
    fail(`확인창 중 카메라가 대상을 안 비춘다 — ${JSON.stringify(cam.cell)} vs (${target.x},${target.y})`);
  }
  console.log(`✓ [3] 확인창 — 「${box.title}」 성공 확률 ${box.rate}, 대상 포커스`);

  // [취소]는 아무것도 쏘지 않고 조준으로 돌아간다
  await pressCtx('cancel');
  const back = await page.evaluate(() => ({
    view: (document.getElementById('ctx-flow') as HTMLElement).dataset.view ?? '',
    mode: (window as any).__battle.scene.debugActionMode as string,
    mp: (() => {
      const st = (window as any).__battle.scene.debugPlayback.state;
      return st.units[st.activeUnit].mp as number;
    })(),
  }));
  if (back.view === 'confirm') fail('[취소]를 눌러도 확인창이 남아 있다');
  if (back.mode !== 'aim') fail(`[취소] 뒤에도 조준 상태여야 한다 (지금 ${back.mode})`);
  if (back.mp !== mpBefore) fail(`[취소]했는데 MP가 줄었다 (${mpBefore} → ${back.mp})`);
  console.log('✓ [3] [취소] → 아무것도 쏘지 않고 조준으로 복귀');

  // 이번엔 **순서 트랙의 말**로 대상을 고른다. 후보가 하나도 트랙에 없으면 이 갈래가 안 돈다 — 조용히 넘기지 않고 말한다.
  // 트랙 끝에 쌓인 말이 겹쳐 있을 수 있어 말 자체의 클릭을 낸다(겹침은 순서 트랙 검사가 따로 본다)
  if (!picked!.inOrder) fail('조준 후보가 순서 트랙에 하나도 없다 — 말로 대상 지정 검사가 안 돈다');
  await page.evaluate((id) => (document.querySelector(`#race .rt-runner[data-unit="${id}"]`) as HTMLElement).click(), targetId);
  await page.waitForTimeout(200);
  const viaRow = (await probe())!;
  if (viaRow.ctx.view !== 'confirm') fail('조준 중 후보의 순서 트랙 말을 눌렀는데 확인창이 안 뜬다 (확정 4)');
  if (viaRow.camera.cell?.x !== target.x || viaRow.camera.cell?.y !== target.y) fail('말로 고른 대상을 카메라가 안 비춘다');
  console.log('✓ [3] 조준 중 순서 트랙의 말 → 대상 지정 (옛 카드 줄의 길)');
  await pressCtx('commit');
  await page.waitForTimeout(400);
}
{
  const after = (await probe())!;
  if (after.pos && (after.pos.x !== kept.x || after.pos.y !== kept.y)) {
    fail('이동을 고르지 않았는데 기물이 움직였다');
  }
}

// 환술은 **저항당할 수 있다**. 저항당하면 상태이상이 안 붙지만 MP는 소모된다
// (GDD §3.7 확정). 그래서 "상태가 붙었는가"가 아니라 **MP가 줄었는가**로 시전 성사를 본다.
const shot = await page.evaluate((id) => {
  const st = (window as any).__battle.scene.debugPlayback.state;
  return {
    mp: st.units[id].mp as number,
    statuses: Object.values(st.units as Record<string, any>)
      .flatMap((u: any) => u.statuses.map((x: any) => `${u.id}:${x.status}`)) as string[],
  };
}, caster);
if (shot.mp >= mpBefore) {
  fail(`책략을 시전했는데 MP가 그대로다 (${mpBefore} → ${shot.mp}) — 클릭이 의도로 이어지지 않았다`);
}
console.log(`✓ [3] 시전 → MP ${mpBefore}→${shot.mp}, 판 위의 상태이상 [${shot.statuses.join(' ') || '없음 — 저항'}]`);

/*
 * 연출 중에는 명령을 낼 수 없다 (2026-08-12 기획자 지적 · 4단계에서 「물러난다」 → 「꺼진다」).
 *
 * 턴은 연출이 끝나야 넘어가므로 그동안 `phase`는 여전히 `awaitingInput`이다.
 * 그대로 두면 대상을 고른 **직후에 패널이 한 번 더 떴다가** 사라져 두 번 깜빡인다.
 * 밖에서 폴링하면 놓치므로 프레임마다 들여다보다 연출 구간의 패널을 그대로 떠 온다.
 */
{
  const flash = await page.evaluate(() => new Promise<{ frames: number; shown: number }>((resolve) => {
    const sc = (window as any).__battle.scene;
    let frames = 0;
    let shown = 0;
    const t0 = performance.now();
    const tick = (): void => {
      if (sc.debugPlayback.busy) {
        frames++;
        // 연출 동안에는 **누를 수 있는 명령이 없어야** 한다 — 돌림판(`#wheel`)이 서 있거나 물음 팝업에 단추가 남으면 깜빡임이다
        const w = document.getElementById('wheel') as HTMLElement | null;
        if ((w && !w.hidden) || document.querySelector('#askpop:not(.hidden) #ctx-flow button')) shown++;
      }
      if (performance.now() - t0 < 4000) requestAnimationFrame(tick);
      else resolve({ frames, shown });
    };
    requestAnimationFrame(tick);
  }));
  if (flash.frames === 0) {
    console.log('· 연출 중 패널 — 연출 구간을 잡지 못해 건너뜀');
  } else if (flash.shown > 0) {
    fail(`연출이 도는 동안 누를 수 있는 명령이 ${flash.shown}/${flash.frames} 프레임 있었다`);
  } else {
    console.log(`✓ 연출 중에는 명령 칸이 꺼진다 (${flash.frames}프레임 확인)`);
  }
}

// ── 확인창 둘 — 공격 대상 · 명상 (95 · 96쪽, 전투 UI 개편 4단계) ─────────
// 앞의 검사들은 공격 대상이 없거나 MP가 가득인 차례에 걸려 **이 두 갈래가 안 돌 수 있다**.
// 칠 적이 생기고 MP가 빈 차례가 올 때까지 차례를 넘겨 가며 둘 다 실제로 본다.
{
  let atk = false;
  let med = false;
  // 40은 **내 차례** 수다 — 연출이 도는 동안의 헛바퀴(`busy`)는 세지 않는다(그것만으로 40이 차 버렸다)
  let turns = 0;
  for (let guard = 0; guard < 400 && turns < 40 && !(atk && med); guard++) {
    // 60초 — 목표를 따라 걷는 AI(2026-10-19)는 상대 차례에 걷고 막아서는 수가 많아 연출이 30초를 넘기기도 한다
    if ((await wait('awaitingInput', 60_000))?.phase !== 'awaitingInput') break;
    let cur = (await probe())!;
    if (cur.busy) { await page.waitForTimeout(300); continue; }
    const mt = await myTurn(10_000);
    if (mt?.phase !== 'awaitingInput' || mt.busy) continue;
    cur = mt;
    turns++;
    const st = await page.evaluate(() => (window as any).__battle.scene.debugPlayback.state);
    const c = commandsFor(st, 'P1');
    if (!atk && c?.attack) {
      // 이동한 뒤면 화면이 [공격]을 이미 눌러 두었을 수 있다(2026-10-28) — 다시 누르면 물러난다
      if (cur.flow !== 'attack') await pressCmd('attack');
      const cells = await page.evaluate(() => (window as any).__battle.scene.debugChoosableCells() as { x: number; y: number }[]);
      await checkAttackConfirm(cells);
      atk = true;
    }
    if (!med && c?.meditate) {
      await pressCmd('meditate');
      const box = await page.evaluate(() => ({
        kind: (document.getElementById('ctx-flow') as HTMLElement).dataset.kind ?? '',
        text: document.querySelector('#ctx-flow .cx-q')?.textContent ?? '',
      }));
      const gain = meditateGain(st, st.activeUnit);
      if (box.kind !== 'meditate' || !box.text.includes(String(gain))) {
        fail(`명상 확인창이 「MP를 ${gain} 회복합니다」가 아니다: ${JSON.stringify(box)}`);
      }
      await pressCtx('cancel');
      if ((await probe())!.flow !== 'menu') fail('명상 확인창 [취소]가 명령 선택으로 돌아가지 않는다');
      console.log(`✓ 명상 확인창 — 「${box.text}」 (= meditateGain ${gain}) · [취소] → 명령 선택`);
      med = true;
    }
    /*
     * 칠 적이 없으면 **가장 가까운 적 쪽으로 한 걸음** 걸어 둔다 (2026-10-19). 예전 AI는 가장 가까운 적에게
     * 달려와 가만있어도 곧 붙었지만, 지금 AI는 King을 지키고 군량고로 돌아 들어가서 넘기기만 하면 칠 적이 생기기
     * 전에 판이 끝난다(군량고 탈취). 걸음은 엔진이 고르고 재생기에 그대로 낸다 — 이동 화면은 앞의 검사가 본다.
     */
    if (!atk && !c?.attack && c?.move) {
      const me = st.units[st.activeUnit];
      const foes = Object.values(st.units as Record<string, any>).filter((u: any) => u.alive && u.side !== me.side);
      const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
      const goal = foes.sort((a: any, b: any) => dist(me.pos, a.pos) - dist(me.pos, b.pos))[0];
      const step = goal && legalMovesFor(st, st.activeUnit).sort((a, b) => dist(a, goal.pos) - dist(b, goal.pos))[0];
      if (step && dist(step, goal.pos) < dist(me.pos, goal.pos)) {
        // 화면의 [이동] 흐름은 앞의 검사가 본다 — 여기서는 칸이 팝업 밑에 깔려 누른 것이 안 닿는 일이 있어 재생기에 곧장 낸다
        await page.evaluate((to) => (window as any).__battle.scene.debugPlayback.submit({ t: 'move', to }), step);
        await wait('awaitingInput', 60_000);
        // 화면을 안 거친 수라 명령 흐름이 확인창에 남을 수 있다 — 명령 선택으로 되돌린 뒤 이어 간다
        if ((await probe())?.phase === 'awaitingInput') await backToMenu();
        const after = await page.evaluate(() => (window as any).__battle.scene.debugPlayback.state);
        if (after.activeUnit === st.activeUnit && commandsFor(after, 'P1')?.attack) continue;   // 다음 바퀴가 공격 확인창을 본다
      }
    }
    if (!(atk && med)) {
      await endTurnNow();
    }
  }
  if (!atk) fail('칠 적이 있는 내 차례가 40번 안에 안 왔다 — 공격 확인창 검사가 안 돈다');
  if (!med) fail('명상할 수 있는 내 차례가 40번 안에 안 왔다 — 명상 확인창 검사가 안 돈다');
}

// ── 배지 4종 · 클릭 검사 (GDD §3.10 · §3.9) ──────────────────
// 타일 배지는 버프·디버프 **개수**만 점으로 보여준다. 그 개수가 엔진 상태와 어긋나면
// 화면이 거짓말을 하는 것이므로, 여기서 둘을 직접 대조한다.

const badges = await page.evaluate(() => {
  const sc = (window as any).__battle.scene;
  const st = sc.debugPlayback.state;
  const drawn = sc.debugTileBadges() as Record<string, { grade: string; buffs: number; debuffs: number }>;
  const meta = (window as any).__battle.statusMeta as Record<string, { kind: string }>;
  return Object.values(st.units as Record<string, any>).map((u: any) => {
    const b = u.statuses.filter((s: any) => meta[s.status]?.kind === 'buff').length;
    const d = u.statuses.length - b + (u.control ? 1 : 0);
    return { id: u.id, alive: u.alive, want: { b, d }, got: drawn[u.id] };
  });
});
for (const u of badges) {
  if (!u.alive || !u.got) continue;
  if (u.got.buffs !== u.want.b || u.got.debuffs !== u.want.d) {
    fail(`${u.id} 배지가 상태와 다르다 — 화면 ${u.got.buffs}/${u.got.debuffs}, 실제 ${u.want.b}/${u.want.d}`);
  }
  if (!/^[SABCDE]\d$/.test(u.got.grade)) fail(`${u.id} 급+레벨 배지가 이상하다: "${u.got.grade}"`);
}
const totals = badges.filter((u) => u.got).reduce(
  (n, u) => ({ b: n.b + u.got!.buffs, d: n.d + u.got!.debuffs }), { b: 0, d: 0 });
console.log(`✓ 타일 배지 — 급+레벨 표기 확인, 버프 ${totals.b} · 디버프 ${totals.d}개가 상태와 일치`);

/*
 * 상대 기물은 **판에서** 눌러 열어 본다 (pptx 98쪽 「장수를 누르면 정보 팝업」).
 *
 * 예전에는 카드가 그 통로였다(28쪽 — 카드를 누르면 카메라가 그 기물로 갔다). 카드 줄을
 * 걷은 2단계부터는 판뿐이라, 내 차례의 확대(200%) 밖에 선 적은 화면을 판 전체로
 * 되돌린 뒤 누른다 — 사람은 자동 포커싱 토글로 같은 일을 한다.
 */
/*
 * **고유기술이 있는 적을 먼저 고른다** (2026-09-07). 아래의 기술 설명·발동 시간
 * 검사가 팝업에 고유기술이 있을 때만 도는데, 아무나 고르면 C·D급 134명이 걸려
 * **검사가 통째로 건너뛰어진다** — 실제로 허유(D급)가 뽑혀 한 번도 안 돌았다.
 * 「아직 안 붙은 갈래에 걸린 검사는 도는 적이 없다」와 같은 자리다.
 */
// 판의 장수는 **내 차례에** 눌러 본다 — 상대 차례의 판 클릭은 받지 않는다. 시간에 기대지 않고 기다린다
// (4단계에서 책략 확인 단계가 하나 늘자 여기 도착하는 시각이 상대 차례로 밀려 조용히 떨어졌다)
if ((await wait('awaitingInput'))?.phase !== 'awaitingInput') fail('살펴보기를 해 볼 내 차례가 오지 않았다');
const other = await page.evaluate((withSkill: string[]) => {
  const st = (window as any).__battle.scene.debugPlayback.state;
  const units = Object.values(st.units as Record<string, any>);
  const alive = (x: any) => x.alive && x.id !== st.activeUnit;
  const u = (units.find((x: any) => x.alive && x.side === 'P2' && withSkill.includes(x.officer))
    ?? units.find((x: any) => alive(x) && withSkill.includes(x.officer))
    ?? units.find((x: any) => x.alive && x.side === 'P2')
    ?? units.find(alive)) as any;
  return u ? { id: u.id as string, x: u.pos.x as number, y: u.pos.y as number } : null;
}, UNIQUE_SKILLS.flatMap((k) => k.holders));
if (!other) fail('들여다볼 다른 유닛이 없다');
await settle(6000);      // 앞선 책략 연출이 아직 돌고 있으면 카메라는 그 계획을 따라간다
await page.evaluate(() => {
  const sc = (window as any).__battle.scene;
  sc.resetView();
  sc.debugFreeCamera();
});
// **옮긴 카메라가 실제로 판 전체를 비출 때까지** 기다린다 — `worldView`는 다음 프레임에 다시 잰다.
// 4단계부터 내 차례는 확대(명령 선택)로 시작해 여기서 카메라가 실제로 움직인다(예전엔 이동 단계라
// 이미 판 전체였다). 옛 화면으로 좌표를 잡으면 엉뚱한 칸을 눌러 「팝업이 안 뜬다」로 떨어진다.
await page.waitForFunction(() => {
  const sc = (window as any).__battle.scene;
  const v = sc.cameras.main.worldView; const b = sc.debugPlayback.state.boardSize;
  // 판은 25×15칸(2400×1800px — 부대 통합 1.5단계). 판 크기는 상태에서 읽는다
  return v.width >= b.x * 96 - 10 && v.height >= b.y * 120 - 10;
}, null, { timeout: 5000 }).catch(() => fail('판 전체로 되돌린 카메라가 판 전체를 비추지 않는다'));
const clickAt = await toScreen(other.x, other.y);
await page.mouse.click(clickAt.x, clickAt.y);
await page.waitForTimeout(250);

/** 장수 팝업(`#unitpop`, 98쪽 · 6단계)이 지금 그린 것 */
const readPopup = () => page.evaluate(() => {
  const p = document.getElementById('unitpop') as HTMLElement;
  const card = p.querySelector('.oc') as HTMLElement | null;
  const skill = p.querySelector('.oc-skill:not(.oc-noskill)') as HTMLElement | null;
  return {
    open: !p.classList.contains('hidden'),
    unit: p.dataset.unit ?? '',
    pos: p.dataset.pos ?? '',
    cardUnit: card?.dataset.unit ?? '',
    side: card?.dataset.side ?? '',
    // 기물은 그림이다(105쪽) — 글자가 아니라 속성으로 본다
    piece: (p.querySelector('.oc-piece') as HTMLElement | null)?.dataset.piece ?? '',
    name: p.querySelector('.oc-name')?.textContent ?? '',
    level: `Lv${p.querySelector('.oc-lv')?.getAttribute('data-level') ?? ''}`,   // 레벨은 배지 그림(2026-11-18) — 속성으로 본다
    // 등급은 그림이다(2026-09-22) — 글자가 아니라 속성으로 본다
    grade: (p.querySelector('.oc-head .gr') as HTMLElement | null)?.dataset.grade ?? '',
    at: p.querySelector('.oc-stat.at b')?.textContent ?? '',
    skill: skill ? { state: skill.dataset.state ?? '', id: skill.dataset.skill ?? '', name: (skill.querySelector('.oc-label') as HTMLElement)?.title ?? '' } : null,
    // 팝업은 넘침을 연다(`overflow: visible` — 엠블럼이 위 테에 걸치게 카드를 `--oc-lift`만큼 올린다, 2026-10-09). 그래서
    // scrollHeight로 재면 그 올림만큼 늘 넘친다 — 스크롤 막대는 생길 수 없고(넘침이 visible), 보이는 판은 팝업 상자라 카드 바닥이
    // 그 상자 밖으로 나가는지를 잰다(아래 칸의 장수 카드와 같은 잣대)
    overflow: (() => {
      if (/auto|scroll/.test(getComputedStyle(p).overflow)) return p.scrollHeight - p.clientHeight;
      return card ? Math.max(0, Math.round(card.getBoundingClientRect().bottom - p.getBoundingClientRect().bottom)) : 0;
    })(),
    // × 가 없다 — 판 아무 데나 누르면 닫힌다 (98쪽)
    closeButton: p.querySelectorAll('button[data-action^="close"], .ins-close').length,
  };
});
let popup = await readPopup();
if (!popup.open) {
  const why = await page.evaluate((at) => {
    const sc = (window as any).__battle.scene;
    const hit = document.elementFromPoint(at.x, at.y) as HTMLElement | null;
    return { phase: sc.debugPlayback.phase, busy: sc.debugPlayback.busy, flow: sc.debugFlowStep,
      active: sc.debugPlayback.state.activeUnit, popup: sc.debugPopup,
      hit: hit ? `${hit.tagName}#${hit.id}.${hit.className}` : null, view: { ...sc.cameras.main.worldView } };
  }, clickAt);
  fail(`기물을 눌러도 장수 팝업이 뜨지 않는다 — ${JSON.stringify({ ...why, other })}`);
}
if (popup.unit !== other!.id || popup.cardUnit !== other!.id) fail(`누른 장수(${other!.id})가 아닌 팝업이 떴다: ${popup.unit}/${popup.cardUnit}`);
if (!/^(King|Rock|Bishop|Knight|Queen|Pawn)$/.test(popup.piece)) fail(`팝업에 기물명이 없다: "${popup.piece}"`);
if (popup.name.length === 0) fail('팝업에 장수명이 없다');
if (!/^Lv\d+$/.test(popup.level)) fail(`팝업 레벨이 이상하다: "${popup.level}"`);
if (!/^[SABCDE]$/.test(popup.grade)) fail(`팝업 등급이 이상하다: "${popup.grade}"`);
if (!/^\d+-\d+$/.test(popup.at)) fail(`AT가 「평타-크리티컬」 범위가 아니다: "${popup.at}"`);
if (popup.closeButton > 0) fail('장수 팝업에 닫기 단추가 있다 — 판 아무 데나 누르면 닫힌다(98쪽)');
// 고유기술 상태 = 엔진의 `skillStatus` (1단계가 남긴 「살펴보기만 제 계산」을 6단계에서 걷었다)
const engineState = await page.evaluate(() => (window as any).__battle.scene.debugPlayback.state);
const wantSkill = skillStatus(engineState, other!.id as never);
if (wantSkill === 'none' ? popup.skill !== null : popup.skill?.state !== wantSkill) {
  fail(`팝업의 고유기술 상태가 엔진과 다르다 — 화면 ${popup.skill?.state ?? '없음'} · 엔진 ${wantSkill}`);
}
// 습득 책략 줄은 105쪽 카드에 없다(2026-10-09) — 적 책략이 노출될 자리 자체가 없다. 카드는 스크롤 없이 들어온다
const popShape = await page.evaluate(() => {
  const p = document.getElementById('unitpop')!;
  return { h: p.getBoundingClientRect().height / document.getElementById('board')!.getBoundingClientRect().width,
    scroll: [...p.querySelectorAll('.oc-skill-ic')].some((e) => e.getClientRects().length > 0) };
});
if (Math.abs(popShape.h - 0.49) > 0.01) fail(`장수 팝업의 높이가 판 폭의 0.49가 아니다 (${popShape.h.toFixed(3)})`);
if (popShape.scroll) fail('장수 팝업에 작은 두루마리 아이콘이 보인다 — 아래 칸 카드의 것이다');
if (popup.overflow > 1) fail(`장수 팝업의 카드가 팝업 상자 밖으로 ${popup.overflow}px 넘친다`);

/*
 * **카메라가 그 장수를 왼쪽 가운데로 비추고(6단계 확정 2), 팝업은 그 장수를 가리지 않는다.**
 * 판 끝의 장수는 카메라가 못 밀어 팝업이 왼쪽으로 비켜 선다 — 어느 쪽이든 「안 가린다」가 먼저다.
 */
await settle(6000);
const placed = await page.evaluate((id) => {
  const sc = (window as any).__battle.scene;
  const u = sc.debugPlayback.state.units[id];
  const rect = (sc.game.canvas as HTMLCanvasElement).getBoundingClientRect();
  const v = sc.cameras.main.worldView;
  const ux = rect.left + ((u.pos.x * 96 + 48 - v.x) / v.width) * rect.width;
  const uy = rect.top + ((u.pos.y * 120 + 60 - v.y) / v.height) * rect.height;
  const p = document.getElementById('unitpop')!.getBoundingClientRect();
  const board = document.getElementById('board')!.getBoundingClientRect();
  return {
    cue: sc.debugCameraCue(), pos: u.pos,
    covered: ux >= p.left && ux <= p.right && uy >= p.top && uy <= p.bottom,
    side: (document.getElementById('unitpop') as HTMLElement).dataset.pos,
    popupMid: ((p.top + p.bottom) / 2 - board.top) / board.height,
    unitX: (ux - board.left) / board.width,
  };
}, other!.id);
if (placed.cue.cell?.x !== placed.pos.x || placed.cue.cell?.y !== placed.pos.y || placed.cue.scale <= 1) {
  fail(`팝업을 열었는데 카메라가 그 장수를 확대해 비추지 않는다: ${JSON.stringify(placed.cue)}`);
}
if (placed.cue.lean <= 0) fail('팝업을 열었는데 카메라가 장수를 왼쪽으로 비켜 세우지 않는다');
if (placed.covered) fail(`장수 팝업이 그 장수를 가린다 (팝업 ${placed.side}, 장수 화면 x ${placed.unitX.toFixed(2)})`);
if (Math.abs(placed.popupMid - 0.5) > 0.06) fail(`장수 팝업이 판 세로 가운데에 있지 않다 (${placed.popupMid.toFixed(2)})`);
if ((placed.unitX > 0.5) !== (placed.side === 'left')) fail(`팝업이 장수의 반대편에 서지 않았다 (장수 x ${placed.unitX.toFixed(2)}, 팝업 ${placed.side})`);
console.log(`✓ 장수 팝업 — [${popup.grade}] ${popup.piece} ${popup.name} ${popup.level}, AT ${popup.at}, 고유기술 ${popup.skill?.state ?? '없음'} = 엔진, 스크롤 없음, ×없음`);
console.log(`✓ 장수 팝업 자리 — ${placed.side} 가운데, 카메라 ×${placed.cue.scale} lean ${placed.cue.lean}, 장수(화면 x ${placed.unitX.toFixed(2)})를 안 가림`);

// 고유기술 라벨을 누르면 **고유기술 팝업**(배치 화면의 라벨과 같은 창, 발동 영상 없음)이 뜬다 (105쪽, 2026-10-09)
if (popup.skill) {
  await page.click('#unitpop .oc-label');
  await page.waitForTimeout(150);
  const sp = await page.evaluate(() => {
    const root = document.getElementById('skillpop')!;
    return { open: !root.classList.contains('hidden'), skill: root.dataset.skill ?? '',
      delay: root.querySelector('[data-field="castDelay"]')?.textContent ?? '',
      video: root.querySelectorAll('[data-action="play"], video').length };
  });
  if (!sp.open || sp.skill !== popup.skill.id) fail(`고유기술 라벨을 눌러도 그 기술의 팝업이 안 뜬다: ${JSON.stringify(sp)}`);
  if (!sp.delay) fail('고유기술 팝업에 발동 시간 칸이 없다');
  if (sp.video > 0) fail('전투 중 고유기술 팝업에 발동 영상 단추가 있다 (105쪽 — 막아 둔다)');
  await page.click('#skillpop [data-action="close"]').catch(() => page.keyboard.press('Escape'));
  await page.waitForTimeout(150);
  console.log(`✓ 고유기술 라벨 → 고유기술 팝업 — ${popup.skill.name} · ${sp.delay.replace(/\s+/g, ' ').trim()} · 영상 없음`);
}

/*
 * **판 아무 데나 누르면 닫힌다** (98쪽 · 6단계 확정 5) — 장수 팝업도, 그 위에 띄운 설명 팝업도.
 * 그 장수 곁의 **빈 칸**을 누른다(지금 화면 안 · 팝업 밖). 명령을 고르기 전이라 흐름은 이 칸을 안 받는다.
 */
const emptyAt = await page.evaluate((id) => {
  const sc = (window as any).__battle.scene;
  const st = sc.debugPlayback.state;
  const u = st.units[id];
  const rect = (sc.game.canvas as HTMLCanvasElement).getBoundingClientRect();
  const v = sc.cameras.main.worldView;
  const taken = new Set(Object.values(st.units as Record<string, any>).filter((x: any) => x.alive).map((x: any) => `${x.pos.x},${x.pos.y}`));
  const offsets = [[-1, 0], [0, 1], [0, -1], [-1, 1], [-1, -1], [1, 0], [-2, 0], [0, 2], [0, -2], [1, 1], [1, -1]];
  for (const [dx, dy] of offsets) {
    const x = u.pos.x + dx!, y = u.pos.y + dy!;
    if (x < 0 || y < 0 || x >= st.boardSize.x || y >= st.boardSize.y || taken.has(`${x},${y}`)) continue;
    const px = rect.left + ((x * 96 + 48 - v.x) / v.width) * rect.width;
    const py = rect.top + ((y * 120 + 60 - v.y) / v.height) * rect.height;
    // 판 위의 창(팝업 · 설명)이 아니라 **캔버스**가 받는 자리여야 한다
    if (document.elementFromPoint(px, py)?.tagName !== 'CANVAS') continue;
    return { x: px, y: py };
  }
  return null;
}, other!.id);
if (!emptyAt) fail('장수 곁에 누를 빈 칸이 화면에 없다');
await page.mouse.click(emptyAt!.x, emptyAt!.y);
await page.waitForTimeout(200);
const afterEmpty = await page.evaluate(() => ({
  popup: !document.getElementById('unitpop')!.classList.contains('hidden'),
  tip: !document.getElementById('tip')!.classList.contains('hidden'),
}));
if (afterEmpty.popup) fail('빈 칸을 눌렀는데 장수 팝업이 남아 있다 (98쪽 「판 아무 데나 클릭하면 닫기」)');
if (afterEmpty.tip) fail('판을 눌렀는데 설명 팝업이 남아 있다 (6단계 확정 5)');
console.log(`✓ 빈 칸 → 장수 팝업${popup.skill ? ' · 설명 팝업' : ''} 함께 닫힘`);

// **같은 장수를 다시 누르면 닫힌다** — 판 전체로 되돌려 연 뒤, 카메라가 옮겨 준 자리에서 한 번 더 누른다
await page.evaluate(() => { const sc = (window as any).__battle.scene; sc.resetView(); sc.debugFreeCamera(); });
await page.waitForFunction(() => {
  const sc = (window as any).__battle.scene; const b = sc.debugPlayback.state.boardSize;
  return sc.cameras.main.worldView.width >= b.x * 96 - 10 && sc.cameras.main.worldView.height >= b.y * 120 - 10;
}, null, { timeout: 5000 });
await clickCell(other!);
await page.waitForTimeout(200);
popup = await readPopup();
if (!popup.open || popup.unit !== other!.id) fail('다시 눌렀는데 장수 팝업이 안 뜬다');
await settle(6000);
await clickCell(other!);
await page.waitForTimeout(200);
popup = await readPopup();
if (popup.open) fail('같은 장수를 다시 눌렀는데 팝업이 안 닫힌다');
console.log('✓ 같은 장수 다시 → 장수 팝업 닫힘');
// 살펴보려고 멈춰 둔 카메라를 자동으로 돌려 놓는다 — 뒤의 연출 검사는 카메라가 따라가야 한다
await page.evaluate(() => (window as any).__battle.scene.resetView());

// ── 고유기술 발동 연출 (pptx 23·24쪽) ────────────────────────
// 물음에 「예」 → 연출 배너가 뜨고 그동안 판이 멈춘다. 연출이 안 뜨면 무엇이 터졌는지
// 알 수 없고, 멈추지 않으면 볼 겨를도 없이 다음 상태로 넘어간다.

await page.goto(`${BASE}/?demo=1&seed=3&mode=3v3&side=P1&sp=25`, { waitUntil: 'networkidle' });
// 첫 차례가 AI면 고유기술 연출(8초)이 먼저 돈다 — 위 「새 판」과 같은 사정
// 돌림판이 설 때까지(차례 연출 · 카메라 도착 뒤) — 그 전에는 [고유기술]을 셀 수 없다
s = await myTurn(60_000);
if (s?.phase !== 'awaitingInput') fail(`연출 확인용 판에서 내 차례가 오지 않았다 (${s?.phase} · ${s?.activeUnit})`);

prompt = await ask();
for (let i = 0; i < 8 && !prompt.shown; i++) {
  await endTurnNow();
  await myTurn(60_000);
  prompt = await ask();
}
if (!prompt.shown) fail('연출 확인용 판에서 [고유기술]을 쓸 수 있는 내 차례가 오지 않았다');

// 물음은 없어졌다 — 돌림판의 첫 심볼 [고유기술]을 누른다(전투 화면 개편 2)
await pressCmd('unique');
// 조준이 필요한 기술이면 후보 한 칸을 골라 준다 (필요 없는 기술은 이미 시전됐다)
const aimCells = await page.evaluate(() =>
  (window as any).__battle.scene.debugAimCells() as { x: number; y: number }[]);
if (aimCells.length > 0) {
  // 카메라가 멎은 뒤에 잰다(`clickCell`) — 조준에 들면 카메라가 판 전체로 물러나는 중이라, 바로 재면 옛 화면의 좌표를 누른다(2026-11-28)
  await clickCell(aimCells[0]!);
  await page.waitForTimeout(200);
  // 대상을 고르면 확인창이 선다(2026-10-24 기획자 — 「누구에게 무엇을 시전합니다」) — 고유기술 확인창인지 보고 [확인]
  // 조준 중에도 data-kind는 unique다 — 「확인창인가」는 data-view가 말한다(둘을 같이 봐야 헐겁지 않다)
  const panel = await page.evaluate(() => {
    const el = document.querySelector<HTMLElement>('#ctx-flow');
    return `${el?.dataset.view ?? ''}/${el?.dataset.kind ?? ''}`;
  });
  if (panel !== 'confirm/unique') fail(`고유기술 대상을 고르면 확인창(confirm/unique)이어야 한다 — 지금 "${panel}"`);
  await pressCtx('commit');
  console.log('✓ 고유기술 대상 → 확인창(누구에게 무엇을) → [확인]');
}

// 연출은 **4단**이다 (2026-09-15 두루마리, 2026-10-23 8초): 떠오르기 → 기술 장면 → 라벨+효과 → 가라앉기.
// **단 길이를 여기 다시 적지 않는다** — 실제 단계(`#fx[data-stage]`)가 바뀌기를 기다린다.
// 2026-08-26~09-07에 고정 대기가 연출 길이를 못 따라와 뒤따르는 검사 20여 건이 안 돌았다.
// 길이·칸 순서는 `packages/client/test/skillFx.test.ts`가 고정한다.
const waitStage = (want: string, timeout = 6000): Promise<boolean> => page.waitForFunction(
  (w) => document.getElementById('fx')?.dataset.stage === w, want, { timeout },
).then(() => true, () => false);

const face = await page.evaluate(() => ({
  shown: document.getElementById('fx')?.classList.contains('hidden') === false,
  stage: document.getElementById('fx')?.dataset.stage ?? '',
  // 옛 두루마리 띠(`.fx-scroll`의 16칸)는 세로로 펼치는 죽간이 되었다(2026-12) — 종이 `.fx-sheet` · 굴대 `.fx-roll`
  sheet: (() => { const r = document.querySelector('#fx .fx-sheet')?.getBoundingClientRect(); return !!r && r.width > 0 && r.height > 0; })(),
  frozen: (window as any).__battle.scene.debugPlayback.state.time as number,
  logged: (window as any).__battle.scene.debugLogPending as number,
}));
if (!face.shown) fail('고유기술을 발동했는데 연출이 뜨지 않는다');
// 1단(떠오르기)은 0.5초뿐이라 클릭 뒤 들여다보는 사이에 2단으로 넘어가 있을 수 있다 — 둘 다 「시작했다」로 본다
if (face.stage !== 'rise' && face.stage !== 'action') fail(`1단은 두루마리 떠오르기여야 한다 (지금 "${face.stage}")`);
if (!face.sheet) fail('고유기술 연출에 죽간(.fx-sheet)이 없다');
console.log(`✓ 고유기술 연출 시작(${face.stage}) — 죽간이 떠오름`);

// 연출 중에는 시간이 흐르지 않아야 한다 (고유기술은 턴을 소비하지 않는다 — GDD §3.4)
await page.waitForTimeout(700);
const during = await page.evaluate(() => ({
  time: (window as any).__battle.scene.debugPlayback.state.time as number,
  pending: (window as any).__battle.scene.debugLogPending as number,
}));
if (during.time !== face.frozen) fail(`연출 중에 시간이 흘렀다 (${face.frozen} → ${during.time})`);
// **대화도 멈춰 있어야 한다** — 어두워진 배경에서 말풍선이 지나가면 글자가 묻힌다
if (face.logged > 0 && during.pending < face.logged) {
  fail(`연출 중에 대화가 흘렀다 (밀린 줄 ${face.logged} → ${during.pending})`);
}
console.log('✓ 연출 중 판·대화 모두 정지 확인');

if (!await waitStage('action')) fail('2단(기술 장면)으로 넘어가지 않는다');
const scene = await page.evaluate(() => {
  const shown = [...document.querySelectorAll<HTMLImageElement>('#fx .fx-action')].filter((e) => !e.hidden);
  // 죽간은 1단에서 펼쳐진다 — 2단이면 굴대가 끝(top 100%)에 닿아 있다
  const reveal = parseFloat(document.querySelector<HTMLElement>('#fx .fx-roll')?.style.top ?? '');
  return {
    shown: shown.length,
    unrolled: reveal >= 99,
    art: shown[0] ? shown[0].naturalWidth > 0 : false,
  };
});
if (scene.shown !== 1) fail(`기술 장면은 한 장만 보여야 한다 (지금 ${scene.shown}장)`);
if (!scene.unrolled) fail('2단에서 죽간이 다 펴져 있지 않다(굴대 .fx-roll이 끝에 안 닿았다)');
console.log(`✓ 고유기술 연출 2단 — 기술 장면${scene.art ? '' : ' (그림 없음 — 빈 종이)'}`);

if (!await waitStage('caption')) fail('3단(라벨 + 효과)으로 넘어가지 않는다');
// 3단 앞머리 1초는 4번 장면이 사라지며 설명이 떠오르는 겹침이다(2026-09-18) — 다 떠오른 뒤에 본다.
// 길이를 적지 않고 설명 칸의 불투명도가 1에 닿기를 기다린다
await page.waitForFunction(
  () => document.querySelector<HTMLElement>('#fx .fx-card')?.style.opacity === '1', undefined, { timeout: 4000 },
).catch(() => { /* 아래 검사가 사연과 함께 실패시킨다 */ });
const caption = await page.evaluate(() => {
  const card = document.querySelector<HTMLElement>('#fx .fx-card');
  return {
    visible: !!card && getComputedStyle(card).display !== 'none',
    actions: [...document.querySelectorAll<HTMLElement>('#fx .fx-action')].filter((e) => !e.hidden).length,
    label: !document.querySelector<HTMLElement>('#fx .fx-head')?.dataset.noart,
    // 종이 위 세 칸 (2026-12-02 죽간) — 위 라벨 · 가운데 장면 · 아래 효과 설명. 라벨은 이제 종이 **안** 맨 위다
    labelAbove: (() => {
      const r = (sel: string) => document.querySelector(`#fx ${sel}`)?.getBoundingClientRect();
      const head = r('.fx-head'); const scene = r('.fx-scene'); const card = r('.fx-card'); const paper = r('.fx-paper');
      return !!head && !!scene && !!card && !!paper && head.height > 0
        && head.top >= paper.top - 1 && head.bottom <= scene.top + 1 && scene.bottom <= card.top + 1 && card.bottom <= paper.bottom + 1;
    })(),
    seal: (() => {
      const seal = document.querySelector<HTMLImageElement>('#fx .fx-seal');
      return !!seal && getComputedStyle(seal).display !== 'none';
    })(),
    desc: document.querySelector('#fx .fx-desc')?.textContent ?? '',
  };
});
if (!caption.visible) fail('3단인데 라벨·설명 칸이 안 보인다');
// 죽간은 칸이 따로라 4번 장면이 3단 · 4단 내내 **남는다**(2026-12-02 — 걷으면 종이 한가운데가 빈다. 옛 두루마리는 같은 칸이라 맞바뀌었다)
if (caption.actions !== 1) fail(`3단에서 기술 장면이 마지막 한 장으로 남지 않았다 (${caption.actions}장)`);
if (caption.desc.length < 5) fail(`효과 설명이 비어 있다: "${caption.desc}"`);
if (!caption.labelAbove) fail('3단의 종이 위 세 칸이 라벨 → 장면 → 효과 설명 순서로 종이 안에 서 있지 않다');
if (!caption.seal) fail('3단에 도장이 안 보인다');
console.log(`✓ 고유기술 연출 3단 — ${caption.desc.slice(0, 24)}…`
  + `${caption.label ? '' : ' (라벨 없음 — 이름 글자)'}`);

if (!await waitStage('sink')) fail('4단(가라앉기)으로 넘어가지 않는다');
// 4단은 가라앉았다 → 아래에서 위로 말려 올라가고 → 다 말린 뭉치가 날아가며 걷힌다(2026-12 죽간). 길이를 적지 않고
// 굴대가 올라가기(.fx-roll top < 99%)와 걷히기(#fx opacity < 1)를 차례로 기다린다
const rolled = await page.waitForFunction(
  () => parseFloat(document.querySelector<HTMLElement>('#fx .fx-roll')?.style.top ?? '100') < 99, undefined, { timeout: 4000 },
).then(() => true, () => false);
if (!rolled) fail('4단에서 죽간이 말려 올라가지 않는다(굴대가 끝에 머문다)');
await page.waitForFunction(
  () => Number(document.getElementById('fx')?.style.opacity || '1') < 1, undefined, { timeout: 4000 },
).catch(() => { /* 아래 검사가 사연과 함께 실패시킨다 */ });
const fading = await page.evaluate(() => Number(document.getElementById('fx')?.style.opacity || '1'));
// 라벨은 가라앉는 동안에도 남아 두루마리와 함께 사라진다 (2026-09-18 · 10-23) — 3단에서 걷히면 안 된다
const headInRoll = await page.evaluate(() => {
  const head = document.querySelector<HTMLElement>('#fx .fx-head');
  return !!head && getComputedStyle(head).display !== 'none' && head.style.opacity !== '0';
});
if (!headInRoll) fail('4단(가라앉기)에서 라벨이 먼저 사라졌다 — 두루마리와 함께 사라져야 한다');
if (!(fading < 1)) fail(`가라앉는 동안 투명해지지 않는다 (opacity ${fading})`);
console.log(`✓ 고유기술 연출 4단 — 말려 올라가며 걷힘 (opacity ${fading.toFixed(2)}) · 라벨은 끝까지 남음`);

await page.waitForFunction(
  () => document.getElementById('fx')?.classList.contains('hidden') !== false,
  undefined, { timeout: 6000 },
).catch(() => { /* 아래에서 사연과 함께 실패시킨다 */ });
if (await page.evaluate(() => document.getElementById('fx')?.classList.contains('hidden') === false)) {
  fail('연출 4단이 다 끝났는데 걷히지 않는다');
}
console.log('✓ 연출 종료 → 판 재개');

// ── 버프/디버프 배지 설명 ─────────────────────────────────────
// 배지를 누르면 그 뜻이 팝업으로 뜬다. 이름·설명의 출처는 엔진의 STATUS_META다.
// 배지는 장수 카드 위 테의 **엠블럼**(`.oc-emblems .em`, 105쪽)이고, 판에서 장수를 누르면 뜨는 장수 팝업이 그 카드를 띄운다.
//
// **개편 전부터 대개 건너뛰던 검사였다** — 「그 순간 누군가 상태를 들고 있어야」 돌았고 데모 판에서는 운이었다
// (곽가 「유언계책」이 마침 걸려 있을 때만). 6단계에서 `?status=1`(남군 군주가 버프·디버프 하나씩을 든 채 시작)로
// **언제나** 돌게 했다 — 「안 도는 갈래」를 흉내 통로로 닫는 같은 처방이다.
await page.goto(`${BASE}/?demo=1&seed=3&mode=3v3&side=P1&status=1`, { waitUntil: 'networkidle' });
if ((await wait('awaitingInput', 60_000))?.phase !== 'awaitingInput') fail('?status=1 판에서 내 차례가 오지 않았다');
await page.evaluate(() => { const sc = (window as any).__battle.scene; sc.resetView(); sc.debugFreeCamera(); });
await page.waitForFunction(() => {
  const sc = (window as any).__battle.scene; const b = sc.debugPlayback.state.boardSize;
  return sc.cameras.main.worldView.width >= b.x * 96 - 10 && sc.cameras.main.worldView.height >= b.y * 120 - 10;
}, null, { timeout: 5000 });
const king = await page.evaluate(() => {
  const u = (window as any).__battle.scene.debugPlayback.state.units['P1-King'];
  return { x: u.pos.x as number, y: u.pos.y as number, statuses: (u.statuses as any[]).map((s) => s.status as string) };
});
if (king.statuses.length < 2) fail(`?status=1 인데 남군 군주의 상태가 ${king.statuses.length}개다`);
await clickCell(king);
await page.waitForTimeout(250);
// 군주가 지금 차례면 판에서 눌러도 장수 팝업이 안 뜬다(2026-12-14 — 돌림판이 [대기]로) — 그때 카드는 아래 칸에 이미 있다
const chipHost = await page.evaluate(() => (document.getElementById('unitpop')!.classList.contains('hidden') ? '#ctx-card' : '#unitpop'));
const chips = await page.evaluate((host) => [...document.querySelectorAll(`${host} [data-unit="P1-King"] .oc-emblems .em, ${host}[data-unit="P1-King"] .oc-emblems .em`)]
  .map((e) => ({ status: (e as HTMLElement).dataset.status ?? '', kind: (e as HTMLElement).dataset.kind ?? '' })), chipHost);
if (chips.length < 2) fail(`군주 카드(${chipHost})에 상태 배지가 ${chips.length}개다 — 버프·디버프 하나씩 있어야 한다`);
if (!chips.some((c) => c.kind === 'buff') || !chips.some((c) => c.kind === 'debuff')) {
  fail(`배지의 버프/디버프 구분이 틀렸다: ${JSON.stringify(chips)}`);
}
for (const s of king.statuses) {
  if (!chips.some((c) => c.status === s)) fail(`상태 「${s}」의 배지가 팝업에 없다`);
}
await page.click(`${chipHost} .oc-emblems .em`);
await page.waitForTimeout(150);
const tip = await page.evaluate(() => ({
  open: document.getElementById('tip')?.classList.contains('hidden') === false,
  name: document.querySelector('#tip .tip-name')?.textContent ?? '',
  body: document.querySelector('#tip .tip-body')?.textContent ?? '',
}));
if (!tip.open) fail('상태 배지를 눌러도 설명이 뜨지 않는다');
if (tip.body.length < 5) fail(`상태 설명이 비어 있다: "${tip.body}"`);
await page.click('#tip .tip-close');
// 설명 팝업은 × 로 닫힌다 — 열어 둔 채 지나가면 판 위를 덮어 뒤의 판 클릭을 삼킨다(실제로 그랬다).
// 예전엔 고유기술 물음의 배너로 쟀다 — 배너를 2026-10-09에 걷어 여기로 옮겼다
if (await page.evaluate(() => !document.getElementById('tip')!.classList.contains('hidden'))) fail('설명 팝업이 × 로 안 닫힌다');
console.log(`✓ 상태 배지 설명 — 배지 ${chips.length}개(버프·디버프) · 「${tip.name}」 ${tip.body.slice(0, 24)}… · × 로 닫힘`);

// ── 지형 그림 (2026-08-14) ───────────────────────────────────
// 「화면이 그린 지형 = 엔진의 지형」. 타일 배지를 엔진 상태와 맞대어 보는 것과 같은 결이다.
//
// 데모 편성에는 「화계」·「수계」·「수성지주」가 없어 판을 돌려도 지형이 생기지 않는다.
// `?terrain=1`이 판 한가운데에 세 칸과 **성채 3×3**을 놓아 주는 확인용 통로다.
//
// 성채 조각 열넷은 여기 이름으로 세지 않는다 — 「엔진의 칸이 전부 그려졌는가」가
// 그것을 대신 잡는다(조각 하나가 안 구워졌으면 그 칸이 화면에서 빠진다). 이름을
// 세 번째로 적어 두면 지형이 하나 늘 때 여기만 낡는다.
//
// **그림이 없으면 건너뛴다.** 에셋은 리포에 없어서(`npm run terrain`을 돌리기 전에는)
// 텍스처가 통째로 404다 — 그때 여기서 막으면 그림 없는 환경에서 스모크가 못 돈다.

await page.goto(`${BASE}/?demo=1&seed=3&mode=3v3&side=P1&terrain=1`, { waitUntil: 'networkidle' });
await page.waitForTimeout(600);
const ground = await page.evaluate(() => {
  const scene = (window as any).__battle.scene;
  const state = scene.debugPlayback.state;
  return {
    // 화면이 실제로 그린 것 — 씬이 들고 있는 이미지에서 뽑는다
    drawn: scene.debugTerrainTiles() as { x: number; y: number; terrain: string }[],
    // 엔진의 권위 상태
    engine: (state.terrain as any[]).map((t) => ({ x: t.pos.x, y: t.pos.y, terrain: t.terrain })),
    loaded: ['fire', 'water', 'holy'].filter((t) => scene.textures.exists(`terrain:${t}`)),
  };
});
if (ground.loaded.length === 0) {
  console.log('· 지형 그림 — 텍스처가 없어 건너뜀 (npm run terrain 이 아직 안 돌았다)');
} else {
  if (ground.loaded.length !== 3) fail(`지형 그림 3종 중 ${ground.loaded.length}종만 받았다`);
  if (ground.engine.length === 0) fail('?terrain=1 인데 엔진에 지형이 하나도 없다');
  const key = (t: { x: number; y: number; terrain: string }): string => `${t.x},${t.y}:${t.terrain}`;
  const drawn = new Set(ground.drawn.map(key));
  for (const tile of ground.engine) {
    if (!drawn.has(key(tile))) {
      fail(`엔진의 지형이 화면에 없다 — ${key(tile)} (성채 조각이면 npm run terrain 을 다시 돌린다)`);
    }
  }
  if (drawn.size !== ground.engine.length) {
    fail(`화면에 없는 지형이 남아 있다 (화면 ${drawn.size} · 엔진 ${ground.engine.length})`);
  }
  console.log(`✓ 지형 그림 — ${ground.engine.map(key).join(' · ')}`);
}

// 판에 깔린 지도 — 셀에 맞춰 자를 것이 없는 한 장이라 크기만 본다
// 판 크기는 상태에서 — 25×15칸 = 2400×1800 (부대 통합 1.5단계, 2026-11-30)
const boardMap = await page.evaluate(() => {
  const sc = (window as any).__battle.scene; const b = sc.debugPlayback.state.boardSize;
  const m = sc.debugBoardMap() as { width: number; height: number } | null;
  return m ? { ...m, w: b.x * 96, h: b.y * 120 } : null;
});
if (!boardMap) console.log('· 판 지도 — 그림이 없어 건너뜀');
else if (boardMap.width !== boardMap.w || boardMap.height !== boardMap.h) {
  fail(`판 지도가 판 크기와 다르다 — ${boardMap.width}×${boardMap.height} (판 ${boardMap.w}×${boardMap.h})`);
} else console.log(`✓ 판 지도 — ${boardMap.w}×${boardMap.h} 판 전체를 덮는다`);

// 군량고 (2026-10-19, GDD §3.9) — 화면이 세운 자리가 엔진의 `supplyDepotOf()`와 같은가.
// 그림은 리포에 없어 못 받았을 수 있다 — 그때도 **받침은 서야 한다**(목표 칸이 아예 안 보이면 안 된다)
{
  const seen = await page.evaluate(() => {
    const scene = (window as any).__battle.scene;
    const s = scene.debugPlayback.state;
    return { board: { scenario: s.scenario, boardSize: s.boardSize }, drawn: scene.debugSupplyDepots() as { side: string; x: number; y: number; art: boolean }[] };
  });
  for (const side of ['P1', 'P2'] as const) {
    const want = supplyDepotOf(seen.board, side)!;
    const got = seen.drawn.find((d) => d.side === side);
    if (!got || got.x !== want.x || got.y !== want.y) {
      fail(`${side} 군량고 자리가 엔진과 다르다 — 화면 ${JSON.stringify(got)} · 엔진 ${JSON.stringify(want)}`);
    }
  }
  const art = seen.drawn.every((d) => d.art);
  console.log(`✓ 군량고 — ${seen.drawn.map((d) => `${d.side} (${d.x},${d.y})`).join(' · ')}${art ? '' : ' (그림 없음 — 받침만)'}`);
}

/*
 * ── 군량고 탈취 장면 (2026-10-19) ──
 *
 * 탈취는 **누군가 적 군량고까지 걸어 들어가야** 돌아서, 데모 판에서는 한참 걸리거나 King 격파로 먼저 끝나는
 * 「도달할 수 없는 갈래」였다(헤드리스 `poses.test.ts`만 시각표를 고정했다). 흉내 통로 `?supply=1`이 남군 장수
 * 하나를 북군 군량고 앞에 세우고 먼저 차례를 준다 — 사람이 [이동]으로 들어가고, 장면을 **페이지 안 rAF 표본**으로 잰다
 * (밖에서 들여다보면 1.4초짜리 장면의 뛰는 순간을 놓친다 — 「메시지 최대 3줄」이 그렇게 헛통과했다).
 *   카메라 — 군량고 열로 다가가 확대되었는가 · 받침 — 승자(남군) 색으로 · 그림 — 크게 뛰었는가(그림이 있을 때) ·
 *   머묾 — 뛰기 시작부터 판을 결과로 넘길 때까지 `SUPPLY_TAKEN_MS` 가까이.
 */
await page.goto(`${BASE}/?demo=1&seed=3&mode=3v3&side=P1&supply=1`, { waitUntil: 'networkidle' });
{
  if ((await myTurn(15_000))?.wheel.shown !== true) fail('?supply=1 — 내 차례가 안 온다');
  const start = await page.evaluate(() => {
    const sc = (window as any).__battle.scene;
    const s = sc.debugPlayback.state;
    return { state: s, depots: sc.debugSupplyDepots() as { side: string; color: number; alpha: number; scale: number; art: boolean }[], view: (document.getElementById('ctx-flow') as HTMLElement)?.dataset.view };
  });
  const depot = supplyDepotOf(start.state, 'P2')!;
  if (!legalMovesFor(start.state, start.state.activeUnit).some((m) => m.x === depot.x && m.y === depot.y)) {
    fail(`?supply=1 — 지금 차례(${start.state.activeUnit})가 북군 군량고(${depot.x},${depot.y})에 닿지 않는다`);
  }
  const winColor = start.depots.find((d) => d.side === 'P1')!.color;
  const before = start.depots.find((d) => d.side === 'P2')!;
  if (before.color === winColor) fail('탈취 전인데 북군 군량고 받침이 벌써 남군 색이다');
  await pressCmd('move');
  await clickCell(depot);
  await page.waitForFunction(() => (document.getElementById('ctx-flow') as HTMLElement)?.dataset.kind === 'move', null, { timeout: 5000 })
    .catch(() => fail('군량고 칸을 눌렀는데 이동 확정을 묻지 않는다'));
  // 표본은 [확정] 직전부터 — 판이 끝나 결과로 넘길 때(`debugFinishedAt`)까지
  await page.evaluate(() => {
    const w = window as any;
    const sc = w.__battle.scene;
    w.__supply = [];
    const tick = () => {
      const v = sc.cameras.main.worldView;
      const d = sc.debugSupplyDepots().find((x: any) => x.side === 'P2');
      const b = sc.debugPlayback.state.boardSize;
      // 판 전체를 비추는 배율 — 「크게」의 잣대(이동 미리보기가 이미 도착 칸을 가까이 비춰서, [확정] 직전 배율은 잣대가 못 된다)
      const fit = Math.min(sc.scale.width / (b.x * 96), sc.scale.height / (b.y * 120));
      w.__supply.push({ t: performance.now(), cx: (v.x + v.width / 2) / 96 - 0.5, zoom: sc.cameras.main.zoom, fit, color: d.color, alpha: d.alpha, scale: d.scale, fin: sc.debugFinishedAt });
      if (sc.debugFinishedAt === null && w.__supply.length < 1200) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await pressCtx('commit');
  await page.waitForFunction(() => (window as any).__battle.scene.debugFinishedAt !== null, null, { timeout: 15_000 })
    .catch(() => fail('군량고에 들어갔는데 판이 결과로 넘어가지 않는다'));
  const end = await page.evaluate(() => {
    const s = (window as any).__battle.scene.debugPlayback.state;
    return { outcome: s.outcome as string, winner: s.winner as string, fin: (window as any).__battle.scene.debugFinishedAt as number, frames: (window as any).__supply as any[] };
  });
  if (end.outcome !== 'supplyTaken' || end.winner !== 'P1') fail(`군량고에 들어갔는데 결말이 ${end.outcome}/${end.winner}다`);
  const hit = end.frames.find((f) => f.color === winColor);
  if (!hit) fail('탈취했는데 북군 군량고 받침이 남군 색으로 안 바뀐다');
  if (hit.alpha <= before.alpha) fail(`탈취한 받침이 더 진해지지 않는다 (${before.alpha} → ${hit.alpha})`);
  const zoom0 = end.frames[0].fit;
  if (Math.abs(hit.cx - depot.x) > 1 || hit.zoom < zoom0 * 1.5) {
    fail(`뛰는 순간 카메라가 군량고를 크게 비추지 않는다 — 중심 x ${hit.cx.toFixed(1)}(군량고 ${depot.x}) · 확대 판 전체 ${zoom0.toFixed(2)} → ${hit.zoom.toFixed(2)}`);
  }
  const peak = Math.max(...end.frames.map((f) => f.scale));
  if (before.art && peak < 1.2) fail(`탈취했는데 군량고 그림이 뛰지 않는다 (최대 ×${peak.toFixed(2)})`);
  const linger = end.fin - hit.t;
  if (linger < SUPPLY_TAKEN_MS - 150) fail(`탈취 장면이 ${Math.round(linger)}ms 만에 결과로 넘어간다 — ${SUPPLY_TAKEN_MS}ms 머물러야 한다`);
  console.log(`✓ 군량고 탈취 장면 — 카메라 군량고(x ${hit.cx.toFixed(1)}) · 확대 판 전체 ${zoom0.toFixed(2)}→${hit.zoom.toFixed(2)} · 받침 남군 색 ${before.alpha}→${hit.alpha} · 그림 ×${before.art ? peak.toFixed(2) : '- (그림 없음)'} · 머묾 ${Math.round(linger)}ms`);
}

/*
 * ── 시장 아이템 — 커맨드 패널의 [아이템] (2026-09-23, GDD §6.5) ──
 *
 * 액티브 아이템은 **장터에서 사서 출전 준비에서 들려 보내야** 판에 오른다. 계정을
 * 건너뛰는 데모에는 그 길이 없어 이 단추가 **한 번도 안 뜨는** 갈래였다 —
 * 「도달할 수 없는 상태에 걸린 검사는 도는 적이 없다」(§5-52)라, 흉내 통로
 * (`?items=`)를 검사와 **함께** 만들었다.
 *
 * 영기(진영 SP +3)를 쓰는 것은 **조준이 없어서**가 아니라 **결과가 화면 숫자로
 * 보여서**다 — HUD의 SP가 실제로 오르는 것까지 본다. 조준이 필요한 쪽(탕약·폭약)의
 * 후보 고르기는 책략과 **같은 코드**를 지나므로 위의 책략 조준 검사가 이미 지난다.
 */

await page.goto(`${BASE}/?demo=1&seed=3&mode=3v3&side=P1&items=yeong-gi`, { waitUntil: 'networkidle' });
await page.waitForFunction(
  () => (window as any).__battle?.scene?.debugPlayback?.phase === 'awaitingInput',
  // 이 판(seed=3 · 영기)은 사람 차례 전에 적 차례가 넷이다(초선 매혹 셋) — 실측 약 20초
  null, { timeout: 45_000 },
).catch(() => fail('아이템 판 — 사람 차례가 오지 않았다'));

if ((await myTurn(25_000))?.wheel.shown !== true) fail('아이템 판 — 돌림판이 안 선다');
{
  const ring = await wheelList();
  if (!ring.includes('useItem+')) fail(`아이템을 들고 나왔는데 [아이템]이 잠겼다: [${ring.join(' ')}]`);
}

const spNow = (): Promise<number> => page.evaluate(() =>
  (window as any).__battle.scene.debugPlayback.state.sp.P1 as number);
const spBefore = await spNow();

// ① [아이템] → 목록 한 줄(94쪽 목업 · 확정 3) — 무엇을 들었는지 **누르기 전에** 보인다
await pressCmd('useItem');
const itemRow = await page.evaluate(() => {
  const r = document.querySelector('#ctx-flow .cx-row[data-item]') as HTMLButtonElement | null;
  return r ? { id: r.dataset.item ?? '', text: r.textContent ?? '', on: !r.disabled,
    rows: document.querySelectorAll('#ctx-flow .cx-row').length } : null;
});
if (!itemRow) fail('[아이템]을 눌렀는데 맥락 판에 아이템 줄이 없다');
if (itemRow!.rows !== 1 || itemRow!.id !== 'yeong-gi' || !itemRow!.text.includes('영기') || !itemRow!.on) {
  fail(`아이템 목록이 한 줄짜리 영기가 아니다: ${JSON.stringify(itemRow)}`);
}
// ② 줄을 누르면 확인창 — 쓰면 사라지는 것이라 되돌릴 자리가 있어야 한다
await page.click('#ctx-flow .cx-row[data-item]');
await page.waitForTimeout(150);
{
  // 확인창은 「아이템을 사용합니다」 + 아이템 그림 하나 (2026-12-03 기획자 — 설명은 목록에서 이미 보였다)
  const box = await page.evaluate(() => {
    const p = document.getElementById('ctx-flow') as HTMLElement;
    return { view: p.dataset.view ?? '', kind: p.dataset.kind ?? '',
      art: (p.querySelector('.cx-pick[data-kind="item"] img') as HTMLImageElement | null)?.getAttribute('src') ?? '' };
  });
  if (box.view !== 'confirm' || box.kind !== 'item') fail(`아이템 줄을 눌렀는데 확인창이 안 뜬다 (${box.view}/${box.kind})`);
  if (box.art !== 'market-items/yeong-gi.png') fail(`아이템 확인창의 그림이 영기가 아니다: "${box.art}"`);
}
if (!itemRow!.text.includes('진영 SP +3')) fail(`아이템 줄에 효과(진영 SP +3)가 없다 — "${itemRow!.text}"`);

// ③ [취소] — 아직 안 썼다. 한 단계 뒤(목록)로 돌아온다
await pressCtx('cancel');
if ((await probe())!.flow !== 'list') fail('아이템 확인창 [취소]가 목록으로 돌아가지 않는다');
if (await spNow() !== spBefore) fail('취소했는데 아이템이 쓰였다');

// ④ 다시 눌러 [확인] — 이번에는 실제로 돈다
await page.click('#ctx-flow .cx-row[data-item]');
await page.waitForTimeout(150);
await pressCtx('commit');
await page.waitForFunction(
  (before) => (window as any).__battle.scene.debugPlayback.state.sp.P1 > before,
  spBefore, { timeout: 5000 },
).catch(() => fail('아이템을 확정했는데 SP가 안 올랐다'));

const spAfter = await spNow();
if (spAfter !== Math.min(spBefore + 3, 15)) fail(`영기가 SP를 +3 안 올렸다 — ${spBefore} → ${spAfter}`);

// ④ 한 판에 한 번 — 엔진에 표식이 남고, 대화창이 무슨 일인지 말한다
const usedMark = await page.evaluate(() => {
  const s = (window as any).__battle.scene.debugPlayback.state;
  return Object.values(s.units).filter((u: any) => u.itemUsed).map((u: any) => u.id as string);
});
if (usedMark.length !== 1) fail(`「썼다」 표식이 ${usedMark.length}개다 — 하나여야 한다`);
// ⑤ 차례를 끝내지 않는다(2026-11-28 기획자) — 같은 장수가 그대로 쥐고, [아이템]만 꺼지고 [대기]는 남는다
// 연출이 도는 동안에는 명령 칸이 꺼져 있다(위 「연출 중에는 명령 칸이 꺼진다」) — [대기]가 다시 켜질 때까지 기다린다
const afterItem = await page.waitForFunction((who) => {
  const pb = (window as any).__battle.scene.debugPlayback;
  const wheel = document.getElementById('wheel') as HTMLElement;
  return pb.phase === 'awaitingInput' && !pb.busy && pb.state.activeUnit === who && !wheel.hidden ? true : null;
}, usedMark[0], { timeout: 10_000 }).then(() => probe()).catch(async () => {
  const pb = await page.evaluate(() => {
    const p = (window as any).__battle.scene.debugPlayback;
    return { phase: p.phase, active: p.state.activeUnit, step: (window as any).__battle.scene.debugFlowStep };
  });
  fail(`아이템을 쓴 뒤 10초 안에 돌림판이 다시 안 선다 — ${JSON.stringify(pb)} · 쓴 장수 ${usedMark[0]}`);
  return null;
});
if (!afterItem) fail('아이템을 쓰자 차례가 넘어갔다 — 아이템은 차례를 끝내지 않는다');
{
  const ring = await wheelList();
  if (ring.includes('useItem+')) fail(`아이템을 쓴 뒤에도 [아이템]이 켜져 있다: [${ring.join(' ')}]`);
  if (!ring.includes('endTurn+')) fail(`아이템을 쓴 뒤 [대기]가 없다: [${ring.join(' ')}]`);
}
/*
 * **대화창은 줄을 천천히 흘린다**(`systemLog`의 pacing) — 판정이 끝난 그 순간에
 * 읽으면 아직 큐에 있다. 「몇 ms면 되겠지」로 재지 말고 **실제로 나타날 때까지**
 * 기다린다(연출 길이를 스모크에 다시 적지 않는다, §5-53).
 */
await page.waitForFunction(
  () => ((window as any).__battle.scene.debugLogLines() as string[])
    .some((l) => l.includes('영기') && l.includes('썼다')),
  null, { timeout: 10_000 },
).catch(async () => {
  const lines = await page.evaluate(() =>
    (window as any).__battle.scene.debugLogLines() as string[]);
  fail(`대화창에 아이템을 쓴 줄이 없다: ${lines.slice(-3).join(' | ')}`);
});
console.log(`✓ 시장 아이템 — [아이템] → 확인창 → 취소 → 확정, SP ${spBefore} → ${spAfter} · 차례가 이어진다`);

/*
 * ── 다국어 — 전투 화면을 **일본어로 다시 띄워** 한글이 남았는지 본다 (2026-09-11) ──
 *
 * 단위 검사(`eventText.test.ts`)는 로그 문장만 지난다. HUD·배지·카드·살펴보기는
 * DOM을 그려야 나오므로, 실제로 그리는 유일한 검사인 여기서 본다.
 *
 * **위의 검사들을 이 언어로 다시 돌리지는 않는다** — 그것들은 「북군」·「공포」 같은
 * 한국어 글자를 일부러 못 박고 있고(그게 그 검사들의 요점이다), 언어마다 다시 적으면
 * 문구를 고칠 때마다 열 벌을 고쳐야 한다. 여기서 묻는 것은 한 가지다:
 * **번역되지 않고 한국어로 조용히 물러난 자리가 있는가.**
 *
 * 한글이 아닌 한자(고유기술의 `hanja` — 釜底抽薪)는 번역 대상이 아니라 그대로 둔다.
 */
const jaPage = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const jaErrors: string[] = [];
jaPage.on('pageerror', (e) => jaErrors.push(e.message));
// 언어는 `localStorage`가 정본이다(`i18n/index.ts`의 `loadLang`) — 화면을 띄우기
// **전에** 심어야 첫 렌더부터 그 언어다.
await jaPage.addInitScript(() => localStorage.setItem('samchess.lang', 'ja'));
await jaPage.goto(`${BASE}/?demo=1&seed=3&mode=3v3&side=P1`, { waitUntil: 'networkidle' });
await jaPage.waitForFunction(() => (window as any).__battle?.scene?.debugPlayback, null, { timeout: 20000 });

// 판의 기물을 눌러 장수 팝업까지 띄운다 — 안 열면 그 안의 문구는 검사에 안 걸린다
// 내 차례를 기다린 뒤 **적**을 누른다 — 판의 클릭은 내 차례·정찰에만 받고, 차례인 내 장수를
// 누르면 「제자리 대기」가 된다(CLAUDE.md 「조용히 무시하는 경로는 없는 것처럼 보인다」).
await jaPage.waitForFunction(() => (window as any).__battle.scene.debugPlayback.phase === 'awaitingInput',
  null, { timeout: 60000 });
{
  // **판 전체로 되돌린 뒤 한 프레임 기다린다** — `worldView`는 카메라가 다음 프레임에
  // 다시 계산한다. 같은 `evaluate` 안에서 읽으면 확대돼 있던 옛 화면으로 좌표를 잡아
  // 판 밖(y < 0)을 누른다 — 내 차례 확대가 언제 끝나는지에 따라 붙었다 떨어지는 검사였다(2026-10-06).
  await jaPage.evaluate(() => {
    const scene = (window as any).__battle.scene;
    scene.resetView();
    scene.debugFreeCamera();
  });
  await jaPage.waitForTimeout(150);
  const at = await jaPage.evaluate(() => {
    const scene = (window as any).__battle.scene;
    const u =Object.values(scene.debugPlayback.state.units as Record<string, any>)
      .find((x: any) => x.alive && x.side === 'P2') as any;
    const rect = (scene.game.canvas as HTMLCanvasElement).getBoundingClientRect();
    const v = scene.cameras.main.worldView;
    return {
      x: rect.left + ((u.pos.x * 96 + 48 - v.x) / v.width) * rect.width,
      y: rect.top + ((u.pos.y * 120 + 60 - v.y) / v.height) * rect.height,
    };
  });
  await jaPage.mouse.click(at.x, at.y);
}
await jaPage.waitForSelector('#unitpop:not(.hidden)', { timeout: 5000 });

const leak = await jaPage.evaluate(() => {
  const hangul = /[가-힣]/;
  const out: string[] = [];
  // **뿌리의 직계 텍스트만 훑으면 아무것도 안 본다** — 옛 `#hud`의 글자는 손자
  // (`.hud-top > .phase`)에 있어서, 직계만 보면 이 검사가 늘 통과한다(실제로 그랬다).
  // 그래서 뿌리 **안의 모든 원소**를 돌며 각자의 제 텍스트를 본다.
  // `title`(툴팁)까지 보는 이유도 같다 — 화면 글자만 훑으면 배지·카드의 설명문이 빠진다.
  /*
   * **전투 화면 전부를 훑는다.** 1차(로그 + 상시 표시 화면)에서는 `#control`·`#focus`가
   * 아직 한국어라 일부러 뺐고, **그 둘을 이 목록에 보태는 것이 2차의 완료 조건**이었다.
   * 2026-09-11 같은 날 2차를 끝내며 보탰다 — 이제 빠진 뿌리는 없다.
   *
   * ⚠ **이 훑기가 보는 것은 「지금 실제로 그려진 것」뿐이다.** 확인창·조준 안내처럼
   * 특정 상태에서만 나오는 문구는 여기까지 안 온다 — 그쪽은 `battleStrings.test.ts`가
   * 「아홉 언어에 키가 다 있는가」로 막는다. 둘의 역할이 갈리는 지점이다.
   */
  // 전투 화면 개편 2 — 옛 게임 정보(#gameinfo) · 명령 판은 정보 줄 · 차례 줄 · 순서 트랙 · 돌림판 · 물음 팝업 · 미니맵 칸이 됐다
  for (const root of document.querySelectorAll('#log, #unitpop, #focus, #intel, #order, #ctx, #askpop, #wheel, #infobar, #turnline, #race, #bmini, #bexit')) {
    for (const el of [root, ...root.querySelectorAll('*')]) {
      const own = [...el.childNodes]
        .filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent ?? '').join('');
      const tip = (el as HTMLElement).title ?? '';
      for (const s of [own, tip]) if (hangul.test(s)) out.push(s.trim().slice(0, 60));
    }
  }
  return [...new Set(out)];
});
if (leak.length) fail(`일본어 화면에 한글이 남았다 (${leak.length}건): ${leak.join(' | ')}`);
if (jaErrors.length) fail(`일본어 화면 콘솔 오류 ${jaErrors.length}건: ${jaErrors[0]}`);
// 「없는가」만 보면 화면이 통째로 비어도 통과한다 — 실제로 번역이 들어갔는지 함께 본다.
// 진영 이름은 차례 줄(`#turnline .tl-city`, 데모는 도시 이름이 없어 진영 이름) — 지금 차례 진영 하나만 선다
const jaHud = await jaPage.evaluate(() => [
  (document.querySelector('#turnline .tl-city') as HTMLElement | null)?.title ?? '',
  document.querySelector('#infobar .ib-day')?.getAttribute('aria-label') ?? '',
]);
if (!/^(北軍|南軍)$/.test(jaHud[0]!) || !jaHud[1]) {
  fail(`일본어 차례 줄 진영 이름 · 일 수 표지가 안 나온다: [${jaHud.join(' ')}]`);
}
console.log(`✓ 다국어 — 일본어로 전투 화면 재확인, 한글 잔여 0건 (HUD ${jaHud.join(' · ')})`);
await jaPage.close();

// ── 컬렉션 전투 효과 (2026-10-14) — 인장 · SP 칸 · 발동 장면 · 덱 (장면 · 덱은 2026-10-16) ──
// 효과는 계정에서 컬렉션을 완성해야 실리므로 데모에는 「도달할 수 없는 갈래」다 — `?collections=1`이 이야기의 인물을 세운다.
// 셋 다 엔진이 판을 만들 때 남긴 `UnitState.bonuses`와 맞춘다(화면 글자가 아니라 `data-*`로)
{
  const cp = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const cErrors: string[] = [];
  cp.on('pageerror', (e) => cErrors.push(e.message));
  await cp.goto(`${BASE}/?demo=1&seed=1&mode=5v5&side=P1&deploy=1&collections=1`, { waitUntil: 'networkidle' });
  await cp.waitForFunction(() => (window as any).__battle?.scene?.debugPlayback, null, { timeout: 20000 });
  // 발동 장면 (2026-10-16, pptx 106~112쪽) — 배치가 열리자마자 덱에서 라벨이 나온다. 준비 시간은 장면이 끝난 뒤부터 센다
  await cp.waitForFunction(() => document.getElementById('cfx')!.dataset.active === 'on', null, { timeout: 20000 });
  const intro = await cp.evaluate(() => {
    const sc = (window as any).__battle.scene;
    return {
      cards: [...document.querySelectorAll<HTMLElement>('#cfx .cfx-card')].map((c) => `${c.dataset.side}|${c.dataset.collection}`),
      held: sc.debugCollectionFx && !sc.debugCameraSettled,
      remaining: sc.debugPlayback.remainingSec as number,
      clockHidden: document.getElementById('ctx-prep')!.classList.contains('dimmed'),
      readyOff: !!document.querySelector<HTMLButtonElement>('#ctx-prep button[data-action="ready"]')?.disabled,
    };
  });
  const engine = await cp.evaluate(() => {
    const s = (window as any).__battle.scene.debugPlayback.state;
    return { sp: s.sp, units: Object.fromEntries(Object.values(s.units).map((u: any) => [u.id, u.bonuses ?? []])) } as
      { sp: { P1: number; P2: number }; units: Record<string, { source: string; kind: string; delta?: number }[]> };
  });
  if (engine.sp.P1 !== 1) fail(`오호대장군(관우 · 장비 · 조운 · 마초)이 섰는데 남군 SP가 ${engine.sp.P1}로 시작한다`);
  // 장면의 장 = 엔진의 bonuses(진영마다 컬렉션 한 장), 북군을 다 보이고 남군
  const fired = [...new Set(Object.entries(engine.units).flatMap(([id, bs]) => bs.map((b) => `${id.slice(0, 2)}|${b.source}`)))];
  if (intro.cards.length !== fired.length || fired.some((f) => !intro.cards.includes(f))) {
    fail(`발동 장면의 장이 엔진과 다르다 — 장면 ${intro.cards.length}장 · 엔진 ${fired.length}개`);
  }
  if (!intro.cards.some((c) => c.startsWith('P2')) || !intro.cards.some((c) => c.startsWith('P1'))) fail('발동 장면에 한쪽 진영만 섰다 — 순서 검사가 안 돈다');
  if (intro.cards.findIndex((c) => c.startsWith('P1')) < intro.cards.findLastIndex((c) => c.startsWith('P2'))) {
    fail(`발동 장면이 북군을 다 보이기 전에 남군을 보였다: ${intro.cards.join(' ')}`);
  }
  if (!intro.held) fail('발동 장면이 도는데 판이 멈추지 않았다');
  if (!intro.clockHidden || !intro.readyOff) fail(`장면 동안 판 가운데 단추 · [준비완료]가 살아 있다 — 숨김 ${intro.clockHidden} · 꺼짐 ${intro.readyOff}`);
  if (intro.remaining <= 59) fail(`장면이 도는데 배치 마감이 ${intro.remaining}초다 — 장면 길이가 마감에 안 들었다`);
  await cp.waitForFunction(() => document.getElementById('cfx')!.dataset.active === '', null, { timeout: intro.cards.length * 1500 + 8000 });
  await cp.waitForFunction(() => !document.getElementById('ctx-prep')!.classList.contains('dimmed')
    && !(window as any).__battle.scene.debugDice?.active, null, { timeout: 20000 });
  const afterIntro = await cp.evaluate(() => ({
    remaining: (window as any).__battle.scene.debugPlayback.remainingSec as number,
    readyOn: !document.querySelector<HTMLButtonElement>('#ctx-prep button[data-action="ready"]')!.disabled,
  }));
  if (afterIntro.remaining < 54 || afterIntro.remaining > 59 || !afterIntro.readyOn) {
    fail(`장면이 걷힌 뒤 배치가 ${afterIntro.remaining}초 · [준비완료] ${afterIntro.readyOn} — 59초부터 세야 한다`);
  }
  console.log(`✓ 컬렉션 발동 장면 — ${intro.cards.length}장(북군 먼저) = 엔진, 도는 동안 판 · 판 가운데 단추 · [준비완료] 정지(마감 ${intro.remaining}초) → 걷힌 뒤 ${afterIntro.remaining}초`);
  // 덱은 정보 줄(`#infobar`의 SP 묶음 끝, 전투 화면 개편 2) — 배치 중에도 정보 줄이 서므로 함께 보인다 (2026-12-14). 목록은 전투가 열린 뒤 본다
  if (!await cp.evaluate(() => [...document.querySelectorAll<HTMLElement>('.cfx-deck')].every((d) => d.getClientRects().length > 0))) {
    fail('배치 중인데 정보 줄의 컬렉션 덱이 안 보인다 — 위 칸은 전투와 같다');
  }
  // 인장 하나가 컬렉션 효과 전부(능력치 · 진영 SP · 고유기술 SP)를 맡는다 — 옥색 마름모는 태학 개량 책략으로 갔다(2026-10-14)
  const fxOf = (id: string) => [...new Set(engine.units[id]!.map((b) => b.source))].join(',');
  // 배치 중 장수 카드는 아래 칸이다 — [고유기술 보기] 팝업의 꼬마 그림을 누르면 그 장수가 선다 (2026-12-14)
  const cpSkills = async (): Promise<void> => {
    while (await cp.$eval('#ctx-prep', (e) => (e as HTMLElement).dataset.item) !== 'skills') await cp.click('#ctx-prep .pp-next');
    await cp.click('#ctx-prep button[data-action="skills"]');
  };
  for (const id of ['P1-King', 'P2-King']) {
    await cpSkills();
    await cp.click(`#prepskills .sk-row[data-unit="${id}"] button.sk-art`);
    await cp.waitForTimeout(150);
    const card = await cp.evaluate(() => {
      const pop = document.getElementById('ctx-card')!;
      const fx = pop.querySelector<HTMLElement>('.oc-frame [data-bonus="collection"]');
      const sp = pop.querySelector<HTMLElement>('.oc-sp');
      return { fx: fx?.dataset.source ?? '', art: fx?.querySelector('img')?.getAttribute('src') ?? '', was: sp?.querySelector('.oc-sp-was')?.textContent ?? '', sp: sp?.textContent ?? '' };
    });
    if (card.fx !== fxOf(id)) fail(`${id} 카드의 컬렉션 인장이 엔진과 다르다 — 화면 [${card.fx}] · 엔진 [${fxOf(id)}]`);
    // 인장 그림은 그 장수 진영의 덱 — 북군 붉은 함 · 남군 푸른 함
    const deck = id.startsWith('P2') ? 'collection-north' : 'collection-south';
    if (card.fx && !card.art.includes(deck)) fail(`${id} 카드의 컬렉션 인장이 제 진영 덱 그림(${deck})이 아니다: ${card.art}`);
    // 인장을 누르면 덱 목록과 같은 판에 그 장수의 것만(2026-10-16)
    if (card.fx) {
      await cp.click('#ctx-card .oc-frame [data-bonus="collection"]');
      await cp.waitForTimeout(200);
      const own = await cp.evaluate(() => {
        const pop = document.querySelector<HTMLElement>('#cfx .cfx-pop')!;
        const ids: string[] = [];
        // 넷이 넘으면 쪽을 넘겨야 한다 — 여기서는 첫 쪽과 쪽 수만 보고, 넷 이하인 장수만 끝까지 맞춘다
        for (const r of pop.querySelectorAll<HTMLElement>('.cfx-pop-row')) ids.push(r.dataset.collection!);
        return { open: !pop.hidden, key: pop.dataset.key ?? '', ids, pages: Number(pop.dataset.pages) };
      });
      const want = fxOf(id).split(',');
      if (!own.open || own.key !== `unit:${id}`) fail(`${id} 인장을 눌렀는데 그 장수의 컬렉션 판이 안 떴다: ${JSON.stringify(own)}`);
      else if (own.pages === 1 && own.ids.slice().sort().join() !== want.slice().sort().join()) {
        fail(`${id} 인장 판의 컬렉션이 엔진과 다르다 — 화면 [${own.ids}] · 엔진 [${want}]`);
      }
      // 판이 장수 카드를 덮으므로 닫는 길은 × (또는 판 누르기)
      await cp.click('#cfx .cfx-pop-x');
      await cp.waitForTimeout(120);
      if (!(await cp.evaluate(() => document.querySelector<HTMLElement>('#cfx .cfx-pop')!.hidden))) fail(`${id} 인장 판의 × 를 눌렀는데 안 닫힌다`);
    }
    const sk = engine.units[id]!.filter((b) => b.kind === 'skillSp');
    if (sk.length) {
      const delta = sk.reduce((n, b) => n + (b.delta ?? 0), 0);
      const now = Number(card.sp.trim().split(/\s+/).at(-1));
      if (now !== Number(card.was) + delta) fail(`${id} SP 칸이 엔진과 다르다 — ${JSON.stringify(card)} · 엔진 delta ${delta}`);
    } else if (card.was) fail(`${id}은 고유기술 변형이 없는데 SP 칸에 줄이 그어졌다: ${JSON.stringify(card)}`);
  }
  // 상대 카드에도 선다 — 북군 군주(조조)는 적진의 유비 · 관우로 켜졌다
  if (!fxOf('P2-King')) fail('북군 군주에게 켜진 컬렉션이 없다 — 「상대에게도 보인다」 검사가 돌지 않는다');
  console.log(`✓ 컬렉션 인장 — 남군 [${fxOf('P1-King')}] · 북군 [${fxOf('P2-King')}] = 엔진 bonuses · 제 진영 덱 그림 · 누르면 그 장수 것만(덱 목록 판), SP 칸 = 데이터 − 1, 진영 SP 1로 시작`);

  while (await cp.$eval('#ctx-prep', (e) => (e as HTMLElement).dataset.item) !== 'go') await cp.click('#ctx-prep .pp-next');
  await cp.click('#ctx-prep button[data-action="ready"]');
  // 정찰 시간을 기다리지 않고 [전투 시작] — 예전엔 전투로 넘어가는 순간의 띠를 40초 기다리며 정찰을 흘려보냈다
  await cp.waitForSelector('#ctx-prep button[data-action="begin"]', { timeout: 20000 });
  await cp.click('#ctx-prep button[data-action="begin"]');
  if (cErrors.length) fail(`컬렉션 판 콘솔 오류: ${cErrors[0]}`);
  await cp.waitForFunction(() => {
    const pb = (window as any).__battle.scene.debugPlayback;
    return pb.phase !== 'deploying' && pb.phase !== 'scouting' && [...document.querySelectorAll<HTMLElement>('.cfx-deck')].every((d) => d.getClientRects().length > 0);
  }, null, { timeout: 30000 }).catch(() => fail('전투가 열렸는데 정보 줄의 컬렉션 덱이 안 선다'));
  // 덱 — 누르면 그 진영에 켜진 컬렉션 목록. 상대 덱도 열린다. **굴리지 않고 쪽을 넘긴다**(2026-10-16) — 쪽마다 넘침 0을 본다
  for (const side of ['P2', 'P1'] as const) {
    await cp.click(`.cfx-deck[data-side="${side}"]`);
    await cp.waitForTimeout(150);
    const rows: string[] = [];
    let pages = 0;
    for (let guard = 0; guard < 20; guard++) {
      const pg = await cp.evaluate((sd) => {
        const pop = document.querySelector<HTMLElement>('#cfx .cfx-pop')!;
        const list = pop.querySelector<HTMLElement>('.cfx-pop-list')!;
        return pop.hidden || pop.dataset.side !== sd ? null : {
          rows: [...list.querySelectorAll<HTMLElement>('.cfx-pop-row')].map((r) => `${sd}|${r.dataset.collection}`),
          over: list.scrollHeight - list.clientHeight, page: Number(pop.dataset.page), pages: Number(pop.dataset.pages),
          // 이름은 한 줄(접지 않는다) — 글자 높이의 두 배에 못 미쳐야 한다
          wrapped: [...list.querySelectorAll<HTMLElement>('.cfx-pop-name')].filter((n) => n.offsetHeight > parseFloat(getComputedStyle(n).fontSize) * 1.9).length,
          hasNext: !pop.querySelector<HTMLButtonElement>('.cfx-pg[data-action="pageNext"]')!.disabled,
        };
      }, side);
      if (!pg) { fail(`${side} 덱을 눌렀는데 그 진영 목록이 안 떴다`); break; }
      if (pg.over > 0) fail(`${side} 덱 목록 ${pg.page}쪽이 ${pg.over}px 넘친다 — 굴려야 보인다`);
      if (pg.rows.length > 4) fail(`${side} 덱 목록 ${pg.page}쪽에 ${pg.rows.length}줄 — 한 쪽은 넷까지(기획자)`);
      if (pg.wrapped) fail(`${side} 덱 목록 ${pg.page}쪽에 두 줄로 접힌 이름 ${pg.wrapped}개`);
      rows.push(...pg.rows);
      pages = pg.pages;
      if (!pg.hasNext) break;
      await cp.click('#cfx .cfx-pg[data-action="pageNext"]');
      await cp.waitForTimeout(80);
    }
    const want = fired.filter((f) => f.startsWith(side));
    // 순서는 엔진의 `firedCollections`(유닛 id 순)라 여기 펴 놓은 순서와 다르다 — 모음으로 본다
    if ([...rows].sort().join() !== [...want].sort().join()) fail(`${side} 덱 목록이 엔진과 다르다 — 화면 [${rows.join(' ')}] · 엔진 [${want.join(' ')}]`);
    if (side === 'P1' && pages < 2) fail(`남군 ${want.length}장인데 쪽이 ${pages}개 — 쪽 넘김 검사가 안 돈다`);
    if (side === 'P2') {
      await cp.click(`.cfx-deck[data-side="${side}"]`);
      await cp.waitForTimeout(100);
    }
  }
  await cp.click(`.cfx-deck[data-side="P1"]`);
  await cp.waitForTimeout(100);
  if (!(await cp.evaluate(() => document.querySelector<HTMLElement>('#cfx .cfx-pop')!.hidden))) fail('덱을 다시 눌렀는데 목록이 안 닫힌다');
  console.log(`✓ 컬렉션 덱 — 북군 ${fired.filter((f) => f.startsWith('P2')).length}장 · 남군 ${fired.filter((f) => f.startsWith('P1')).length}장 = 엔진(쪽을 넘겨 모아서), 쪽마다 넷 이하 · 넘침 0 · 이름 한 줄, 다시 누르면 닫힘`);
  // 태학 개량 책략 — 이 데모는 남군 책략을 하나 걸러 개량형으로 갈아 끼웠다. 적 책략 팝업은 북군 것이라, 배치 판의 정본 대신
  // 엔진 상태와 맞춰 「개량형이면 마름모가 있다」를 [책략] 목록에서 본다
  // 돌림판(`#wheel`)이 서면 [책략]까지 돌려 가운데를 누른다 — 옛 명령 판(#cmd)은 전투 중 숨는다
  await cp.waitForFunction(() => {
    const pb = (window as any).__battle.scene.debugPlayback;
    return pb.phase === 'awaitingInput' && !pb.busy && !(document.getElementById('wheel') as HTMLElement).hidden;
  }, null, { timeout: 30000 });
  for (let k = 0; k < 12; k++) {
    if (await cp.evaluate(() => (document.querySelector('#wheel .cw-sym') as HTMLElement).dataset.item) === 'castTactic') break;
    await cp.click('#wheel .cw-next');
    await cp.waitForTimeout(30);
  }
  await cp.click('#wheel .cw-sym');
  await cp.waitForTimeout(250);
  const marks = await cp.evaluate(() => [...document.querySelectorAll<HTMLElement>('#ctx-flow .cx-row[data-tactic]')]
    .map((r) => ({ id: r.dataset.tactic!, mark: !!r.querySelector('.um') })));
  if (marks.length === 0) fail('[책략]을 눌렀는데 책략 목록이 없다 — 마름모 검사가 돌지 않는다');
  const wrong = marks.filter((m) => m.mark !== m.id.endsWith('-plus'));
  if (wrong.length) fail(`개량 표지가 데이터와 다르다: ${JSON.stringify(wrong)}`);
  if (!marks.some((m) => m.mark) || marks.every((m) => m.mark)) fail(`개량형과 원본이 섞여 있지 않다 — 둘 중 한쪽 검사가 안 돈다: ${JSON.stringify(marks)}`);
  console.log(`✓ 태학 개량 마름모 — 책략 ${marks.length}개 중 개량형 ${marks.filter((m) => m.mark).length}개에만`);
  await cp.close();
}

if (errors.length) fail(`콘솔 오류 ${errors.length}건: ${errors[0]}`);
console.log('\n화면 연동 스모크 통과');
await browser.close();
