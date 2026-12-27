/**
 * 옛 전장의 난이도 — 양쪽 다 기준 AI로 두어, 그냥 두면 역사대로 되는가 · Lv9 C급 한 명이 끼면 뒤집히는가를 잰다.
 *
 *   node --experimental-strip-types tools/balance_ruins.ts [판 id,…] [--n 20] [--jobs 6]
 *
 * 기준(기획 확정): 내 장수가 없으면 역사대로 우리 편이 지고(드물게 뒤집히는 것은 20번에 1번까지), Lv9 C급이 끼면 20번 가운데 5번 이상 이긴다.
 * C급은 능력이 고른 여섯을 돌아가며 넣는다(한 장수의 고유기술에 기준이 쏠리지 않게). 성장은 공격 다섯 · HP 셋, 책략 없음.
 */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { advanceTime, createBattle, takeTurn } from '@samchess/rules';
import type { OfficerId, RosterEntry } from '@samchess/rules';
import { RUINS_IDS, ruinsBarred, ruinsConfig } from '@samchess/meta';

const arg = (k: string, d: number): number => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : Number(process.argv[i + 1]); };
const N = arg('n', 20), JOBS = arg('jobs', 6);
const only = process.argv[2]?.startsWith('--') ? undefined : process.argv[2]?.split(',');
const ids = only ?? [...RUINS_IDS];
// 육손처럼 아직 안 연 판은 여기 없다
const HEROES = ['i-jeon', 'wi-sok', 'yu-byeok', 'dong-so', 'gong-son-chan', 'beon-gung', 'ak-chwi', 'gwak-jun', 'son-yu'];
const hero = (o: string): RosterEntry => ({ officer: o as OfficerId, piece: 'Pawn', level: 9, statPicks: ['at', 'hp', 'at', 'hp', 'at', 'hp', 'at', 'at'], tactics: [] });

function play(id: string, h: RosterEntry | null, seed: number): { win: boolean; days: number; reason: string; heroAlive: boolean } {
  let s = createBattle(ruinsConfig(id, h, seed));
  for (let i = 0; i < 6000 && s.phase !== 'finished'; i++) s = (s.phase === 'control' ? takeTurn(s) : advanceTime(s)).state;
  const end = [...s.log].reverse().find((e) => e.e === 'battleEnded') as { reason?: string } | undefined;
  return { win: s.winner === 'P2', days: s.time / 100, reason: end?.reason ?? s.phase, heroAlive: !!h && Object.values(s.units).some((u) => u.officer === h.officer && u.alive) };
}

if (process.argv.includes('--child')) {
  for (const id of ids) {
    const barred = ruinsBarred(id), pool = HEROES.filter((o) => !barred.has(o as OfficerId)).slice(0, 6);
    const run = (h: boolean) => Array.from({ length: N }, (_, i) => play(id, h ? hero(pool[i % pool.length]!) : null, 1000 + i));
    const sum = (r: ReturnType<typeof run>) => {
      const why: Record<string, number> = {};
      for (const x of r) { const k = `${x.win ? '승' : '패'}:${x.reason}`; why[k] = (why[k] ?? 0) + 1; }
      return { w: r.filter((x) => x.win).length, d: r.reduce((a, x) => a + x.days, 0) / r.length, why };
    };
    try { console.log(JSON.stringify({ id, a: sum(run(false)), b: sum(run(true)) })); } catch (e) { console.log(JSON.stringify({ id, err: (e as Error).message })); }
  }
} else {
  const t0 = Date.now(), rows: Record<string, unknown>[] = [];
  await Promise.all(Array.from({ length: Math.min(JOBS, ids.length) }, (_, j) => new Promise<void>((done) => {
    const p = spawn(process.execPath, ['--experimental-strip-types', '--no-warnings', fileURLToPath(import.meta.url), ids.filter((_, i) => i % JOBS === j).join(','), '--child', '--n', String(N)], { stdio: ['ignore', 'pipe', 'inherit'] });
    let buf = ''; p.stdout.on('data', (d) => { buf += d; }); p.on('close', () => { for (const l of buf.split('\n').filter(Boolean)) rows.push(JSON.parse(l)); done(); });
  })));
  const f = (x: { w: number; d: number; why: object }) => `${String(x.w).padStart(2)}/${N} ${x.d.toFixed(1)}일 ${JSON.stringify(x.why)}`;
  for (const id of ids) {
    const r = rows.find((x) => x.id === id) as { err?: string; a: never; b: never } | undefined;
    if (!r || r.err) { console.log(`${id.padEnd(14)} 오류 ${r?.err}`); continue; }
    const a = r.a as { w: number }, b = r.b as { w: number };
    console.log(`${a.w <= N / 20 && b.w >= N / 4 ? '○' : '✗'} ${id.padEnd(14)} 그냥 ${f(r.a)} | C급 ${f(r.b)}`);
  }
  console.log(`${((Date.now() - t0) / 1000).toFixed(0)}초`);
}
