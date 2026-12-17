/**
 * 다시 보기 눈 확인 (2026-12-17 기획자) — 수성전 한 판을 열어 머리 줄의 단추 셋(◀◀ · 자동 재생 · ▶▶)을 실제로 누른다. 시험 계정은 끝나면 지운다.
 *
 *   BASE=http://localhost:5173 [UI_LANG=mn] node --experimental-strip-types --env-file=.env tools/replay_ux.ts <OUT 폴더>
 *
 * 재생 중에는 양옆이 꺼져 있다 · 가운데를 누르면 잿빛으로 멈추고 아무것도 안 흐른다 · ▶▶ 한 번에 한 수 · ◀◀로 같은 장면에 돌아온다(장수 자리 · HP ·
 * 기록 줄) · 장수 카드와 차례 줄의 기물 색이 같은 편이다 · 다시 틀면 이어서 흐른다 · 끝까지 놓아 보고 되짚는다 · 일기토의 합도 한 장면이다.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { BASICS_TAB, GUIDE_IDS, completeTutorial, createProfile, markGuideSeen } from '@samchess/meta';
import type { PlayerProfile } from '@samchess/meta';
import {
  advanceTime, apply, challengeTargets, controllingSide, defaultSkillRules, defaultTacticRules, duelAiIntent, legalMovesFor, legalTargetsFor, openReplay, revealWithSeed, takeTurn, validate,
} from '@samchess/rules';
import type { BattleState, DefensePolicy, Intent, RosterEntry } from '@samchess/rules';
import { R } from '../packages/rules/test/fixtures.ts';
import { saveProfileTrusted } from '../packages/server-api/src/profileStore.ts';
import { cleanupUsers, makeUser } from './adminLook.ts';
import { MIN_SPEC_PORTRAIT } from './minSpec.ts';
import { quietRaid } from './quietRaid.ts';
import { shotDir } from './shotDir.ts';

const OUT = process.argv[2] ?? shotDir('replay_ux');
mkdirSync(OUT, { recursive: true });
const BASE = process.env['BASE'] ?? 'http://localhost:5173';
const LANG = process.env['UI_LANG'] ?? 'ko';
let bad = 0;
const check = (ok: boolean, name: string): void => { console.log(`${ok ? '✓' : '✗'} ${name}`); if (!ok) bad++; };

const LV5 = ['hp', 'mp', 'at', 'hp'] as const;
const T = (...ids: string[]): RosterEntry['tactics'] => ids as RosterEntry['tactics'];
const r = (o: string, p: RosterEntry['piece'], ...t: string[]): RosterEntry => R(o, p, 5, [...LV5], T(...t));
const rosters = {
  P1: [r('yu-bi', 'King', 'jeung-pok', 'hoe-bok', 'ban-gam', 'gyeol-gye'), r('gwan-u', 'Rock', 'gong-po', 'ban-gam', 'hoe-bok', 'tal-jin'), r('jo-sik', 'Pawn', 'jeung-pok', 'chim-muk', 'ham-jeong', 'tal-jin'), r('jang-bi', 'Knight', 'gong-po', 'chim-muk', 'hoe-bok', 'gyeol-gye'), r('jo-un', 'Bishop', 'jeung-pok', 'ban-gam', 'ham-jeong', 'tal-jin')],
  P2: [r('jo-jo', 'King', 'jeung-pok', 'ban-gam', 'hoe-bok', 'gyeol-gye'), r('jang-hap', 'Bishop', 'gong-po', 'chim-muk', 'ham-jeong', 'tal-jin'), r('ga-hu', 'Queen', 'jeung-pok', 'ban-gam', 'hoe-bok', 'gyeol-gye'), r('ha-hu-don', 'Rock', 'gong-po', 'ban-gam', 'hoe-bok', 'tal-jin'), r('heo-jeo', 'Knight', 'jeung-pok', 'chim-muk', 'ham-jeong', 'gyeol-gye')],
};
const policy: DefensePolicy = {
  stances: { King: 'hold', Bishop: 'advance', Queen: 'advance', Rock: 'advance', Knight: 'assassinate' },
  tactics: defaultTacticRules(new Set(rosters.P2.flatMap((e) => e.tactics))), skills: defaultSkillRules(rosters.P2.map((e) => e.officer)),
};

/** 공격자는 가까운 적에게 다가가 친다 — 그 수가 기록이다 */
function record(seed: number): { intents: Intent[]; duels: number; moves: number } {
  let s: BattleState = openReplay({ matchId: `siege-${seed}`, seed, humanSide: 'P1', rosters, deploy: null, aiDeploy: null, scenario: 'siege', aiPolicy: policy });
  const intents: Intent[] = []; let duels = 0;
  const me = (i: Intent): void => { s = apply(s, 'P1', i).state; intents.push(i); };
  s = apply(s, 'P2', { t: 'ready' }).state; me({ t: 'ready' });
  for (let n = 0; n < 3_000 && s.phase !== 'finished'; n++) {
    if (s.phase === 'scout' || s.phase === 'running') { s = advanceTime(s).state; continue; }
    if (s.phase === 'duel') {
      const ai = duelAiIntent(s, 'P2');
      if (ai) { s = apply(s, 'P2', ai).state; continue; }
      if (s.duel!.step === 'offer') { me({ t: 'answerChallenge', accept: true }); continue; }
      s = revealWithSeed(s).state; intents.push({ t: 'duelReveal' } as Intent); continue;
    }
    const u = s.units[s.activeUnit!]!;
    if (controllingSide(s, u) !== 'P1') { const x = takeTurn(s, { duels: true }); duels += x.events.filter((e) => e.e === 'challengeOffered').length; s = x.state; continue; }
    const foes = Object.values(s.units).filter((x) => x.alive && x.side === 'P2');
    const dist = (p: { x: number; y: number }): number => Math.min(...foes.map((f) => Math.max(Math.abs(f.pos.x - p.x), Math.abs(f.pos.y - p.y))));
    const strike = (): boolean => {
      const target = legalTargetsFor(s, u.id)[0];
      const i: Intent | null = target ? { t: 'attack', targets: [target] } : null;
      if (!i || !validate(s, 'P1', i).ok) return false;
      me(i); return true;
    };
    // 붙었으면 대결을 건다 — 대결의 걸음도 놓아 볼 수 있는지 봐야 한다
    const kind = (['duel', 'debate'] as const).find((k) => challengeTargets(s, 'P1', k).length > 0);
    if (kind && duels < 2) { duels++; me({ t: 'challenge', kind, target: challengeTargets(s, 'P1', kind)[0]! }); continue; }
    if (strike()) continue;
    const to = [...legalMovesFor(s, u.id)].sort((a, b) => dist(a) - dist(b))[0];
    if (to && validate(s, 'P1', { t: 'move', to }).ok) me({ t: 'move', to });
    if (s.phase === 'control' && s.activeUnit === u.id && !strike()) me({ t: 'endTurn' });
  }
  return { intents, duels, moves: intents.length };
}
let seed = 13; let rec = record(seed);
for (let k = 1; k < 60 && rec.duels === 0; k++) { seed = 13 + k; rec = record(seed); }
console.log(`판 seed ${seed} · 공격자 수 ${rec.moves} · 대결 ${rec.duels}`);

const u = await makeUser('replay', 'u');
const profile: PlayerProfile = (() => {
  let p = createProfile(`낙안성${Math.floor(Math.random() * 90_000 + 10_000)}`, 7);
  for (const id of GUIDE_IDS) p = markGuideSeen(p, id);
  BASICS_TAB.forEach((id, i) => { p = completeTutorial(p, id, 11 + i).profile; });
  return quietRaid(p);
})();

interface W {
  __screen: { go(s: object): void };
  __replay: { current: BattleState; exhausted: boolean };
  __battle: { scene: { currentState: BattleState; debugLogLines(): string[]; debugPlayback: { phase: string; frozen: boolean; displayTime: number } } };
}
const browser = await chromium.launch();
try {
  await saveProfileTrusted(u.uid, profile);
  const page = await browser.newPage({ viewport: MIN_SPEC_PORTRAIT, deviceScaleFactor: 2 });
  page.setDefaultTimeout(30_000);
  page.on('pageerror', (e) => check(false, `화면 오류: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') check(false, `콘솔: ${m.text()} ${m.location().url}`); });
  const shot = (n: string): Promise<unknown> => page.screenshot({ path: join(OUT, `${n}.jpg`), type: 'jpeg', quality: 85 });
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.evaluate((l) => localStorage.setItem('samchess.lang', l), LANG);
  await page.reload({ waitUntil: 'networkidle' });
  await page.click('[data-action="loginOpen"]');
  await page.fill('[data-field="email"]', u.email); await page.fill('[data-field="password"]', u.password);
  await page.click('[data-action="enter"]');
  await page.waitForSelector('#frame:not([data-sky]):not([data-arrive]) .scr-main');

  const data = { seed, replay: { entries: rosters, deploy: { P1: null, P2: null }, intents: rec.intents, scenario: 'siege', policy } };
  await page.evaluate((d) => (window as unknown as W).__screen.go({ name: 'defenseReplay', data: d, names: { P1: '낙양성', P2: '낙안성' }, back: { name: 'main' } }), data);
  await page.waitForSelector('[data-screen="defenseReplay"]');
  await page.waitForSelector('[data-action="replayAuto"]:not(:disabled)'); await page.waitForTimeout(500);
  check(await page.locator('#ctx-prep').isHidden() && await page.locator('#prepcount').isHidden(), '[전투 시작]도 「N초 전」도 안 선다');
  const bar = (): Promise<{ playing: string; prev: boolean; next: boolean }> => page.evaluate(() => ({
    playing: document.querySelector<HTMLElement>('.dfr-bar')!.dataset['playing']!,
    prev: !document.querySelector<HTMLButtonElement>('[data-action="replayPrev"]')!.disabled, next: !document.querySelector<HTMLButtonElement>('[data-action="replayNext"]')!.disabled,
  }));
  /** 지금 장면 — 화면의 장수 자리 · HP · 기록 줄 수 · 시각 */
  const scene = (): Promise<string> => page.evaluate(() => {
    const w = window as unknown as W; const s = w.__battle.scene.currentState;
    return JSON.stringify([s.time, s.phase, Object.values(s.units).map((x) => `${x.id}:${x.pos.x},${x.pos.y}:${x.hp}`), w.__battle.scene.debugLogLines().length]);
  });
  const lastLine = (): Promise<string> => page.evaluate(() => (window as unknown as W).__battle.scene.debugLogLines().at(-1) ?? '');
  const press = async (a: string): Promise<void> => { await page.click(`[data-action="${a}"]`); await page.waitForTimeout(120); };

  await page.waitForFunction(() => (window as unknown as W).__battle.scene.debugLogLines().length > 0, undefined, { timeout: 60_000 }); await page.waitForTimeout(300);
  let b = await bar();
  check(b.playing === '1' && !b.prev && !b.next, '재생 중 — 양옆 꺾쇠는 꺼져 있다'); await shot('01-playing');

  await press('replayAuto'); b = await bar();
  check(b.playing === '0' && b.prev && b.next, '가운데를 누르면 멈추고 양옆이 켜진다');
  check(await page.$eval('[data-action="replayAuto"] img', (e) => getComputedStyle(e).filter.includes('grayscale(1)')), '가운데 아이콘이 잿빛이다');
  const s0 = await scene(); await page.waitForTimeout(3_000);
  check(await scene() === s0, '3초를 두어도 아무것도 안 흐른다'); await shot('02-paused');

  const seen = [s0]; const lines = [await lastLine()];
  for (let i = 0; i < 12; i++) { await press('replayNext'); seen.push(await scene()); lines.push(await lastLine()); await shot(`03-next-${String(i + 1).padStart(2, '0')}`); }
  check(new Set(seen).size === seen.length, `▶▶ 열두 번 — 장면이 매번 바뀐다\n    ${lines.join('\n    ')}`);
  // 기물 색 — 차례 줄과 아래 장수 카드가 같은 편이다
  const colours = await page.evaluate(() => {
    const piece = document.querySelector<HTMLImageElement>('#ctx-card .oc-piece'); const line = document.querySelector<HTMLElement>('#turnline .pc-icon');
    return { card: piece?.src.match(/-(mine|foe)\.png/)?.[1], side: document.querySelector<HTMLElement>('#ctx-card .oc')?.dataset['side'], line: line?.dataset['side'] };
  });
  check(colours.card === (colours.side === 'P2' ? 'mine' : 'foe') && colours.card === colours.line, `기물 색 — 카드 ${colours.card} · 차례 줄 ${colours.line} (${colours.side})`);
  let same = true;
  for (let i = seen.length - 2; i >= 0; i--) { await press('replayPrev'); same &&= await scene() === seen[i]; }
  check(same, '◀◀ 열두 번 — 지나온 장면 그대로 돌아온다'); await shot('04-back');
  for (let i = 0; i < 80 && (await bar()).prev; i++) await press('replayPrev');
  b = await bar(); check(!b.prev && b.next, '첫 장면 — ◀◀가 꺼진다'); await shot('05-first');

  await press('replayAuto'); await page.waitForTimeout(6_000);
  b = await bar(); check(b.playing === '1' && !b.prev && !b.next && await page.evaluate(() => (window as unknown as W).__battle.scene.debugPlayback.displayTime > 0), '다시 틀면 이어서 흐른다'); await shot('06-resumed');
  await press('replayAuto');

  let steps = 0; let duel = 0;
  for (; steps < 2_000 && (await bar()).next; steps++) {
    await page.click('[data-action="replayNext"]');
    if (await page.evaluate(() => document.getElementById('duel')!.dataset['open'] === '1')) { duel++; if (duel <= 12) { await page.waitForTimeout(250); await shot(`07-duel-${duel}`); } }
  }
  check(await page.evaluate(() => (window as unknown as W).__replay.current.phase === 'finished'), `끝까지 ${steps}수 · 대결 장면 ${duel}`);
  check(rec.duels === 0 || duel > 0, '대결의 걸음도 한 장면이다');
  check(await page.locator('.dfr-done').count() === 0, '손으로 닿은 끝에는 팝업이 판을 안 가린다'); await page.waitForTimeout(300); await shot('08-last');
  check(await page.locator('[data-action="replayAuto"]').isDisabled(), '더 흐를 것이 없으면 가운데도 꺼진다');
  await press('replayPrev'); await press('replayPrev'); await shot('09-before-last');
  await press('replayAuto');
  await page.waitForSelector('.dfr-done', { timeout: 90_000 }); await page.waitForTimeout(400); await shot('10-done');
  b = await bar(); check(b.playing === '0' && b.prev && !b.next, '흘러서 닿은 끝 — 팝업이 서고 ◀◀만 켜진다');
  const endLines: number[] = [];
  for (const l of ['en', 'ja', 'es_419', 'it', 'pt_BR', 'pt_PT', 'zh_Hans', 'zh_Hant', 'mn', LANG]) {
    for (const k of ['cut', 'done']) {
      const q = await page.evaluate(async ([x, key]) => {
        const s = await (await fetch(`/src/i18n/strings/${x}.json?raw`)).text();
        const str = (n: string): string => new RegExp(`defense\\.replay\\.${n}\\\\?":\\s*\\\\?"(.*?)\\\\?"`).exec(s)?.[1] ?? '';
        const box = document.querySelector<HTMLElement>('.dfr-done')!; const p = box.querySelector('p')!; const btn = box.querySelector('button')!;
        document.documentElement.dataset['lang'] = x!; p.textContent = str(key!); await document.fonts.ready; await new Promise((ok) => setTimeout(ok, 120)); btn.textContent = str('back');
        const B = box.getBoundingClientRect(), P = p.getBoundingClientRect(), T = btn.getBoundingClientRect(); const c = getComputedStyle(box);
        const rg = document.createRange(); rg.selectNodeContents(btn); const g = rg.getBoundingClientRect();
        const pr = document.createRange(); pr.selectNodeContents(p); const tx = pr.getBoundingClientRect(); const n = (v: number): number => Math.round(v * 10) / 10;
        return { text: p.textContent, w: n(B.width / innerWidth * 100), h: n(B.height / innerHeight * 100), btnH: n(T.height),
          gaps: [T.left - B.left - parseFloat(c.borderLeftWidth), B.right - T.right - parseFloat(c.borderRightWidth), B.bottom - T.bottom - parseFloat(c.borderBottomWidth), T.top - P.bottom, P.top - B.top - parseFloat(c.borderTopWidth)].map(n), lines: Math.round(tx.height / parseFloat(getComputedStyle(p).lineHeight)), room3: Math.round(P.height / parseFloat(getComputedStyle(p).lineHeight)), off: n(tx.top - P.top - (P.bottom - tx.bottom)),
          label: n(g.width), room: n(T.width), top: n(P.top - B.top), right: P.right <= B.right && p.scrollWidth <= p.clientWidth };
      }, [l, k]);
      check(!!q.text && new Set(q.gaps).size === 1 && q.label < q.room * 0.75 && q.lines <= q.room3 && Math.abs(q.off) < 2 && q.right, `끝 팝업 ${l} ${k} ${JSON.stringify(q)}`);
      endLines.push(q.lines); if (k === 'cut' || l === LANG) await shot(`10-${l}-${k}`);
    }
  }
  check(Math.max(...endLines) === 3, `글 자리가 가장 긴 언어와 같다 ${Math.max(...endLines)}줄`);
  await press('replayPrev'); check(await page.locator('.dfr-done').count() === 0, '◀◀를 누르면 팝업이 걷히고 되짚어 본다'); await shot('11-after-done');
  const cut = await page.$$eval('#bhead .brand, .dfr-bar button, #bhead .gear', (els) => els.map((e) => { const q = e.getBoundingClientRect(); return [Math.round(q.left), Math.round(q.right)]; }));
  check(cut[0]![1]! < cut[2]![0]!, `게임 이름이 꺾쇠에 안 닿는다 ${JSON.stringify(cut)}`);
  for (const l of ['en', 'ja', 'es_419', 'it', 'pt_BR', 'pt_PT', 'zh_Hans', 'zh_Hant', 'mn', 'ko']) {
    const w = await page.evaluate(async (x) => {
      const s = await (await fetch(`/src/i18n/strings/${x}.json?raw`)).text();
      const name = /"game\.title": \\?"(.*?)\\?"/.exec(s.replaceAll('\\"', '"'))?.[1] ?? '';
      const h = document.querySelector<HTMLElement>('#bhead .brand')!; const keep = h.textContent; h.textContent = name;
      const range = document.createRange(); range.selectNodeContents(h); const r = range.getBoundingClientRect().right; h.textContent = keep;
      return { name, r: Math.round(r) };
    }, l);
    check(w.name !== '' && w.r < cut[2]![0]!, `머리 줄 ${l} 「${w.name}」 ${w.r} < ${cut[2]![0]}`);
  }
  await page.click('[data-action="replayBack"]');
  await page.waitForSelector('.scr-main'); check(true, '나가기 문');
} catch (e) { console.error(e); bad++; } finally {
  await browser.close();
  await cleanupUsers();
  console.log(bad ? `\n${bad}건 실패` : '\n전부 통과', OUT);
  process.exit(bad ? 1 : 0);
}
