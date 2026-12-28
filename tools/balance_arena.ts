/**
 * 비무대 1:1 연승전 재기 — 판 크기마다 얼마나 길고, 자리 · 기물 · 차례가 얼마나 유불리한가.
 *
 *   node --experimental-strip-types tools/balance_arena.ts [--n 60]
 *
 * 같은 두 부대를 자리를 맞바꿔 두 번씩 두어, 부대의 세기가 자리의 유불리로 읽히지 않게 한다.
 */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ARENA_FIELD, advanceTime, arenaResult, arenaTime, kingLast, nextBout, openArena, takeTurn } from '@samchess/rules';
import type { ArenaLines, Grade, RosterEntry, Side } from '@samchess/rules';
import { makeGradeOpponent } from '@samchess/meta';

const arg = (k: string, d: number): number => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : Number(process.argv[i + 1]); };
const N = arg('n', 60);
const BOARDS: [number, number, number][] = [[7, 7, 1], [9, 9, 1], [11, 9, 1]];
const TEAMS: [string, number, Grade, number][] = [['D급 Lv2 셋', 3, 'D', 2], ['B급 Lv6 다섯', 5, 'B', 6], ['S급 Lv9 다섯', 5, 'S', 9]];
const child = process.argv.indexOf('--child');

function play(raw: ArenaLines, seed: number, seen?: (win: RosterEntry, lose: RosterEntry) => void) {
  const lines = { P1: kingLast(raw.P1), P2: kingLast(raw.P2) };
  let s = openArena({ matchId: 'b', seed, lines }), turns = 0, bouts = 0, limit = 0;
  const at = { P1: 0, P2: 0 };
  for (let k = 0; k < 40_000; k++) {
    if (s.phase === 'finished') {
      bouts++;
      if (s.outcome === 'timeLimit' || s.outcome === 'draw') limit++;
      if (s.winner) { const w = s.winner, l: Side = w === 'P1' ? 'P2' : 'P1'; seen?.(lines[w][at[w]]!, lines[l][at[l]]!); at[l]++; } else { at.P1++; at.P2++; }
      const r = arenaResult(s);
      if (r) return { winner: r.winner, turns, bouts, limit, days: arenaTime(s) / 100 };
      s = nextBout(s, lines);
      continue;
    }
    if (s.phase === 'control') turns++;
    s = (s.phase === 'control' ? takeTurn(s) : advanceTime(s)).state;
  }
  throw new Error(`안 끝난다 seed=${seed}`);
}

if (child >= 0) {
  const [b, t] = process.argv[child + 1]!.split(',').map(Number) as [number, number];
  const [x, y, edge] = BOARDS[b]!;
  Object.assign(ARENA_FIELD, { board: { x, y }, y: { P1: y - 1 - edge, P2: edge } });
  const [, size, grade, level] = TEAMS[t]!;
  let p1 = 0, games = 0, turns = 0, bouts = 0, limit = 0, days = 0, weak = 0, weakN = 0;
  const piece: Record<string, [number, number]> = {};
  for (let i = 0; i < N; i++) {
    const a = makeGradeOpponent(size, grade, level, 100 + i).entries, z = makeGradeOpponent(size, grade, level, 7000 + i).entries;
    for (const lines of [{ P1: a, P2: z }, { P1: z, P2: a }]) {
      const r = play(lines, 50 + i, (w, l) => { (piece[w.piece] ??= [0, 0])[0]++; (piece[w.piece]!)[1]++; (piece[l.piece] ??= [0, 0])[1]++; });
      games++; p1 += r.winner === 'P1' ? 1 : r.winner ? 0 : 0.5; turns += r.turns; bouts += r.bouts; limit += r.limit; days += r.days;
    }
    // 차례만 바꾼다 — 강한 쪽(Queen · Rock)을 뒤로 vs 앞으로. 같은 부대끼리
    const rank = (e: RosterEntry): number => ['Pawn', 'Knight', 'King', 'Bishop', 'Rock', 'Queen'].indexOf(e.piece);
    const up = [...a].sort((m, n) => rank(m) - rank(n)), down = [...up].reverse();
    for (const [lines, me] of [[{ P1: up, P2: down }, 'P1'], [{ P1: down, P2: up }, 'P2']] as const) { const r = play(lines, 900 + i); weakN++; weak += r.winner === me ? 1 : r.winner ? 0 : 0.5; }
  }
  console.log(JSON.stringify({ p1: p1 / games, turns: turns / games, bouts: bouts / games, limit: limit / bouts, days: days / games, weak: weak / weakN, piece }));
} else {
  const t0 = Date.now();
  const jobs = BOARDS.flatMap((_, b) => TEAMS.map((_t, t) => [b, t] as const)), rows: string[] = [];
  let at = 0;
  await Promise.all(Array.from({ length: 5 }, async () => {
    while (at < jobs.length) {
      const k = at++, [b, t] = jobs[k]!;
      await new Promise<void>((done) => {
        const p = spawn(process.execPath, ['--experimental-strip-types', '--no-warnings', fileURLToPath(import.meta.url), '--child', `${b},${t}`, '--n', String(N)], { stdio: ['ignore', 'pipe', 'inherit'] });
        let buf = ''; p.stdout.on('data', (d) => { buf += d; });
        p.on('close', () => {
          if (!buf) { rows[k] = `${BOARDS[b]} ${TEAMS[t]![0]} 실패`; done(); return; }
          const r = JSON.parse(buf);
          rows[k] = `${BOARDS[b]![0]}×${BOARDS[b]![1]} ${TEAMS[t]![0].padEnd(11)} 남군 승 ${(r.p1 * 100).toFixed(0)}% · 싸움 ${r.bouts.toFixed(1)} · 양쪽 차례 ${r.turns.toFixed(0)}번 · ${r.days.toFixed(1)}일 · 날짜 끝 ${(r.limit * 100).toFixed(1)}% · 약한 기물 먼저 ${(r.weak * 100).toFixed(0)}% | ${Object.entries(r.piece as Record<string, [number, number]>).map(([n, [w, g]]) => `${n} ${(w / g * 100).toFixed(0)}`).join(' ')}`;
          done();
        });
      });
    }
  }));
  console.log(`${N}쌍씩 · 승률의 오차 ±${(100 * 0.5 / Math.sqrt(2 * N)).toFixed(0)}%p\n${rows.join('\n')}\n${((Date.now() - t0) / 1000).toFixed(0)}초`);
}
