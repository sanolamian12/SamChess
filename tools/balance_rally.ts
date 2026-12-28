/**
 * 영웅결집 재기 — 인원이 다르면 얼마나 기우는가, 한 사람이 몇 번 두는가 (AI끼리).
 *
 *   node --experimental-strip-types tools/balance_rally.ts [--n 60]
 *
 * 같은 두 부대를 자리를 맞바꿔 두 번씩 둔다. 두는 AI는 방이 빈 차례에 쓰는 것과 같다(기본 AI, `rally-room.ts`).
 */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { advanceTime, apply, createBattle, takeTurn } from '@samchess/rules';
import type { Grade, RosterEntry, Side } from '@samchess/rules';
import { makeGradeOpponent, rosterPower } from '@samchess/meta';

const arg = (k: string, d: number): number => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : Number(process.argv[i + 1]); };
const N = arg('n', 60);
/** [적은 쪽 인원, 많은 쪽 인원, 등급, 적은 쪽 레벨, 많은 쪽 레벨] */
const CASES: [number, number, Grade, number, number][] = [
  [3, 3, 'C', 5, 5], [4, 4, 'C', 5, 5], [5, 5, 'C', 5, 5], [3, 4, 'C', 5, 5], [4, 5, 'C', 5, 5], [3, 5, 'C', 5, 5],
  [3, 4, 'C', 7, 5], [3, 5, 'C', 9, 5], [5, 5, 'S', 9, 9],
];
const child = process.argv.indexOf('--child');

function play(P1: RosterEntry[], P2: RosterEntry[], seed: number): { winner: Side | null; turns: number; days: number; outcome: string } {
  let s = createBattle({ matchId: 'b', seed, scenario: 'rally', rosters: { P1, P2 } }), turns = 0;
  for (const side of ['P1', 'P2'] as const) s = apply(s, side, { t: 'ready' }).state;
  for (let k = 0; k < 40_000 && s.phase !== 'finished'; k++) {
    if (s.phase !== 'control') { s = advanceTime(s).state; continue; }
    turns++;
    s = takeTurn(s).state;
  }
  return { winner: s.winner, turns, days: s.time / 100, outcome: String(s.outcome) };
}

if (child >= 0) {
  const [few, many, grade, lf, lm] = CASES[Number(process.argv[child + 1])]!;
  let fewWin = 0, p1 = 0, turns = 0, days = 0, draw = 0, n = 0, gap = 0, supply = 0;
  for (let i = 0; i < N; i++) {
    const a = makeGradeOpponent(few, grade, lf, 100 + i).entries, b = makeGradeOpponent(many, grade, lm, 7000 + i).entries;
    gap += rosterPower(b) - rosterPower(a);
    for (const swap of [false, true]) {
      const r = swap ? play(b, a, 50 + i) : play(a, b, 50 + i);
      n++; if (r.outcome === 'supplyTaken') supply++; turns += r.turns; days += r.days;
      if (r.winner === null) { draw++; fewWin += 0.5; p1 += 0.5; } else { if (r.winner === 'P1') p1++; if ((r.winner === 'P1') !== swap) fewWin++; }
    }
  }
  console.log(JSON.stringify({ few: fewWin / n, p1: p1 / n, turns: turns / n, days: days / n, draw: draw / n, gap: gap / N, supply: supply / n }));
} else {
  const t0 = Date.now(), rows: string[] = [];
  let at = 0;
  await Promise.all(Array.from({ length: 5 }, async () => {
    while (at < CASES.length) {
      const k = at++, [f, m, g, lf, lm] = CASES[k]!;
      await new Promise<void>((done) => {
        const p = spawn(process.execPath, ['--experimental-strip-types', '--no-warnings', fileURLToPath(import.meta.url), '--child', String(k), '--n', String(N)], { stdio: ['ignore', 'pipe', 'inherit'] });
        let buf = ''; p.stdout.on('data', (d) => { buf += d; });
        p.on('close', () => {
          const r = buf ? JSON.parse(buf) : null;
          rows[k] = `${f}명(${g} Lv${lf}) : ${m}명(${g} Lv${lm}) ` + (r ? `전투력 차 ${r.gap.toFixed(0)} · 앞쪽 승 ${(r.few * 100).toFixed(0)}% · 남군 승 ${(r.p1 * 100).toFixed(0)}% · 차례 ${r.turns.toFixed(0)}번(한 사람 ${(r.turns / (f + m)).toFixed(1)}) · ${r.days.toFixed(1)}일 · 군량고로 끝 ${(r.supply * 100).toFixed(0)}% · 무승부 ${(r.draw * 100).toFixed(1)}%` : '실패');
          done();
        });
      });
    }
  }));
  console.log(`${N}쌍씩 · 승률의 오차 ±${(100 * 0.5 / Math.sqrt(2 * N)).toFixed(0)}%p\n${rows.join('\n')}\n${((Date.now() - t0) / 1000).toFixed(0)}초`);
}
