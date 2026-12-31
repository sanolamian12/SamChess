/**
 * 옛 전장의 별(난이도)을 재는 도구 (2026-12-31) — 화면의 별 1 ~ 5개는 `packages/meta/src/ruins.ts`의 `RUINS_STARS`에 손으로 옮겨 적는다.
 *
 *   node --experimental-strip-types tools/rate_ruins.ts [판 id,…] [--n 20] [--jobs 8]
 *
 * 내 장수를 S · A · B · C급 × Lv3 · 6 · 9로 바꿔 끼우며 칸마다 N판씩 기준 AI로 두고, 열두 칸의 승률을 똑같이 평균한다.
 * `balance_ruins.ts`는 「판이 규칙에 맞는가」(Lv9 C급)를 보고, 이것은 「처음 온 사람부터 다 키운 사람까지 얼마나 어려운가」를 본다.
 * 치료를 챙겨야 뒤집히는 전장(`HEAL_STAGES`)에서는 「회복」을 배울 수 있는 Lv6 · 9가 다친 대장부터 고친다.
 */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { OFFICERS } from '@samchess/data';
import { advanceTime, createBattle, takeTurn } from '@samchess/rules';
import type { RosterEntry } from '@samchess/rules';
import { RUINS_IDS, ruinsBarred, ruinsConfig, ruinsPiece } from '@samchess/meta';
import { HEAL, HEAL_STAGES, healerTurn } from '../packages/meta/test/ruinsHealer.ts';

const arg = (k: string, d: number): number => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : Number(process.argv[i + 1]); };
const N = arg('n', 20), JOBS = arg('jobs', 8);
const ids = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2].split(',') : [...RUINS_IDS];
const GRADES = ['S', 'A', 'B', 'C'] as const, LEVELS = [3, 6, 9] as const;

function win(id: string, entry: RosterEntry, seed: number): boolean {
  const heals = entry.tactics.includes(HEAL);
  let s = createBattle(ruinsConfig(id, entry, seed));
  for (let i = 0; i < 6000 && s.phase !== 'finished'; i++) {
    s = (s.phase !== 'control' ? advanceTime(s) : heals && s.activeUnit === s.solo ? { state: healerTurn(s) } : takeTurn(s)).state;
  }
  return s.winner === 'P2';
}

if (process.argv.includes('--child')) {
  for (const id of ids) {
    const barred = ruinsBarred(id);
    const cells = GRADES.flatMap((grade) => {
      const pool = OFFICERS.filter((o) => o.grade === grade && !barred.has(o.id));
      return LEVELS.map((level) => {
        const tactics = level >= 4 && HEAL_STAGES.has(id) ? [HEAL] : [];
        const statPicks = Array.from({ length: level - 1 }, (_, i) => (i % 2 ? 'hp' : 'at') as const);
        let w = 0;
        for (let i = 0; i < N; i++) if (win(id, { officer: pool[(i * 7) % pool.length]!.id, piece: ruinsPiece(id), level, statPicks, tactics }, 9000 + i)) w++;
        return w / N;
      });
    });
    console.log(JSON.stringify({ id, cells }));
  }
} else {
  const rows: { id: string; cells: number[] }[] = [];
  await Promise.all(Array.from({ length: Math.min(JOBS, ids.length) }, (_, j) => new Promise<void>((done) => {
    const p = spawn(process.execPath, ['--experimental-strip-types', '--no-warnings', fileURLToPath(import.meta.url), ids.filter((_, i) => i % JOBS === j).join(','), '--child', '--n', String(N)], { stdio: ['ignore', 'pipe', 'inherit'] });
    let buf = ''; p.stdout.on('data', (d) => { buf += d; }); p.on('close', () => { for (const l of buf.split('\n').filter(Boolean)) rows.push(JSON.parse(l)); done(); });
  })));
  const pct = (x: number): string => String(Math.round(x * 100)).padStart(3);
  const mean = (r: { cells: number[] }): number => r.cells.reduce((a, b) => a + b, 0) / r.cells.length;
  console.log(`칸은 ${GRADES.flatMap((g) => LEVELS.map((l) => g + l)).join(' ')} · 칸마다 ${N}판`);
  for (const r of rows.sort((a, b) => mean(b) - mean(a))) {
    // 칸마다의 이항 오차를 합친 평균의 표준오차
    const se = Math.sqrt(r.cells.reduce((a, p) => a + (p * (1 - p)) / N, 0)) / r.cells.length;
    console.log(`${r.id.padEnd(14)} ${pct(mean(r))}% ±${(se * 100).toFixed(1)} | ${r.cells.map(pct).join(' ')}`);
  }
}
