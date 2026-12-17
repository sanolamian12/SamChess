/** 한 수를 덧붙일 때 서버가 쓰는 시간 — DB 없이 규칙만. 판을 처음부터 다시 두므로 뒤로 갈수록 는다 */
import { appendToAi, matchLadder, openLadders, startAiBattle } from '@samchess/meta';
import { replayMemo, setReplayMemo } from '@samchess/rules';
import type { Intent } from '@samchess/rules';
import { makeAccount } from './accounts.ts';
import { play } from './player.ts';

const GAMES = Number(process.argv[2] ?? 20);
// MEMO=1이면 서버처럼 재생 기억을 켠다(2026-12-18, `server-api/src/replayWarm.ts`) — 끄고 켠 두 값을 견준다
const memo = process.env['MEMO'] === '1' ? replayMemo(GAMES + 1) : null;
setReplayMemo(memo);
const heap0 = (globalThis.gc?.(), process.memoryUsage().heapUsed);
const per: number[] = []; const worst: number[] = []; const total: number[] = []; const moves: number[] = []; const won: number[] = [];
for (let g = 0; g < GAMES; g++) {
  const p0 = openLadders(makeAccount(g), g);
  const kind = g % 2 ? 'siege' as const : 'field' as const;
  const m = matchLadder(p0, kind, 1 + (g % 5), 1000 + g);
  if (!m.ok) throw new Error(m.reason);
  const st = startAiBattle(m.profile, Date.now());
  if (!st.ok) throw new Error(st.reason);
  const it = play(st.ai);
  const log: Intent[] = []; let sum = 0; let max = 0;
  for (let r = it.next(); ; r = it.next()) {
    if (r.done) { won.push(r.value.winner === 'P1' ? 1 : 0); break; }
    const t = performance.now();
    const a = appendToAi({ ...st.ai, intents: log }, log.length, [r.value]);
    const ms = performance.now() - t;
    if (!a.ok) throw new Error(a.reason);
    log.push(r.value); per.push(ms); sum += ms; max = Math.max(max, ms);
  }
  total.push(sum); worst.push(max); moves.push(log.length);
}
const q = (a: number[], p: number): string => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))]!.toFixed(1);
for (const [n, a] of [['한 수(ms)', per], ['판의 가장 느린 수(ms)', worst], ['한 판 합계(ms)', total], ['한 판의 수', moves]] as const) {
  console.log(`${n} — 중앙 ${q(a, 0.5)} · 95% ${q(a, 0.95)} · 최대 ${q(a, 1)} · 평균 ${(a.reduce((x, y) => x + y, 0) / a.length).toFixed(1)}`);
}
console.log(`이긴 판 ${won.reduce((a, b) => a + b, 0)}/${GAMES}`);
if (memo) {
  globalThis.gc?.();
  console.log(`기억 ${memo.size()}판 · 판 하나 약 ${Math.round((process.memoryUsage().heapUsed - heap0) / memo.size() / 1024)}KB${globalThis.gc ? '' : '(--expose-gc 없이 잰 값 — 거칠다)'}`);
}
