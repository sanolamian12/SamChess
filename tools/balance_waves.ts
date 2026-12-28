/**
 * 배수진의 세기 — 성장 단계가 다른 부대 여섯을 기준 AI가 두어, 몇 Wave까지 넘기는가를 잰다.
 *
 *   node --experimental-strip-types tools/balance_waves.ts [--n 24] [--jobs 6] [--first 180] [--step 80] [--four 6] [--five 10]
 *
 * 사람은 기준 AI보다 잘 두므로 실제로는 이보다 조금 더 간다. 달을 바꿔 가며 재서 한 달의 적 구성에 쏠리지 않게 한다.
 */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WAVE_FIELD, advanceTime, takeTurn, wavesCleared, wavesTime } from '@samchess/rules';
import { WAVE_CURVE, followWave, makeGradeOpponent, startWaves } from '@samchess/meta';
import type { Grade } from '@samchess/rules';

const arg = (k: string, d: number): number => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : Number(process.argv[i + 1]); };
const N = arg('n', 24), JOBS = arg('jobs', 6);
WAVE_CURVE.first = arg('first', WAVE_CURVE.first);
WAVE_CURVE.step = arg('step', WAVE_CURVE.step);
WAVE_CURVE.four = arg('four', WAVE_CURVE.four);
WAVE_CURVE.five = arg('five', WAVE_CURVE.five);
if (process.env['FIELD']) { const [x, y, m, f] = process.env['FIELD'].split(',').map(Number); Object.assign(WAVE_FIELD, { board: { x, y }, mineY: m, foeY: f }); }
const TEAMS: [string, number, Grade, number][] = [
  ['D급 Lv1 셋', 3, 'D', 1], ['D급 Lv3 다섯', 5, 'D', 3], ['C급 Lv5 다섯', 5, 'C', 5],
  ['B급 Lv7 다섯', 5, 'B', 7], ['A급 Lv9 다섯', 5, 'A', 9], ['S급 Lv9 다섯', 5, 'S', 9],
];

const child = process.argv.indexOf('--child');
if (child >= 0) {
  const [, size, grade, level] = TEAMS[Number(process.argv[child + 1])]!;
  const out: { w: number; d: number; ms: number; turns: number; why: string }[] = [];
  for (let i = 0; i < N; i++) {
    const t0 = Date.now();
    const mine = makeGradeOpponent(size, grade, level, 500 + i).entries;
    const month = `2027-${String((i % 12) + 1).padStart(2, '0')}`;
    let s = startWaves(month, 9000 + i, mine), turns = 0;
    for (let k = 0; k < 60_000; k++) {
      if (s.phase === 'finished') { const next = followWave(month, s, mine); if (!next) break; s = next; continue; }
      if (s.phase === 'control' && s.units[s.activeUnit!]!.side === 'P1') turns++;
      s = (s.phase === 'control' ? takeTurn(s) : advanceTime(s)).state;
    }
    out.push({ w: wavesCleared(s), d: wavesTime(s) / 100, ms: Date.now() - t0, turns, why: s.outcome ?? s.phase });
  }
  console.log(JSON.stringify(out));
} else {
  const t0 = Date.now();
  const rows: string[] = [];
  let at = 0;
  const work = async (): Promise<void> => {
    while (at < TEAMS.length) {
      const i = at++;
      await new Promise<void>((done) => {
        const p = spawn(process.execPath, ['--experimental-strip-types', '--no-warnings', fileURLToPath(import.meta.url), '--child', String(i), '--n', String(N), '--first', String(WAVE_CURVE.first), '--step', String(WAVE_CURVE.step), '--four', String(WAVE_CURVE.four), '--five', String(WAVE_CURVE.five)], { stdio: ['ignore', 'pipe', 'inherit'] });
        let buf = ''; p.stdout.on('data', (d) => { buf += d; });
        p.on('close', () => {
          const r = JSON.parse(buf) as { w: number; d: number; ms: number; turns: number; why: string }[];
          const w = r.map((x) => x.w).sort((a, b) => a - b), q = (f: number): number => w[Math.min(w.length - 1, Math.floor(w.length * f))]!;
          const mean = (f: (x: typeof r[number]) => number): string => (r.reduce((a, x) => a + f(x), 0) / r.length).toFixed(1);
          const why: Record<string, number> = {}; for (const x of r) why[x.why] = (why[x.why] ?? 0) + 1;
          rows[i] = `${TEAMS[i]![0].padEnd(12)} Wave 평균 ${mean((x) => x.w).padStart(4)} · 낮은 쪽 ${q(0.1)} · 가운데 ${q(0.5)} · 높은 쪽 ${q(0.9)} | ${mean((x) => x.d)}일 · 내 차례 ${mean((x) => x.turns)}번 | ${JSON.stringify(why)}`;
          done();
        });
      });
    }
  };
  await Promise.all(Array.from({ length: JOBS }, work));
  console.log(`첫 Wave ${WAVE_CURVE.first} · 한 Wave마다 +${WAVE_CURVE.step} · ${N}번씩`);
  console.log(rows.join('\n'));
  console.log(`${((Date.now() - t0) / 1000).toFixed(0)}초`);
}
