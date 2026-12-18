/** 1시간마다 도는 이상 징후 점검 한 번의 값 (2026-12-18) — 걸린 시간 · 그동안 서버가 멈춘 가장 긴 순간 · 메모리 */
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { scanAnomalies } from '../../packages/server-api/src/anomaly.ts';
import { pool } from '../../packages/server-api/src/db.ts';
const lag = monitorEventLoopDelay({ resolution: 10 }); lag.enable();
const t = performance.now(); let top = 0; const m = setInterval(() => { top = Math.max(top, process.memoryUsage().rss); }, 50);
const r = await scanAnomalies();
await new Promise((x) => setTimeout(x, 100)); clearInterval(m);
const size = (await pool.query(`select round(sum(length(data::text)) / 1e6)::int as mb from profiles`)).rows[0].mb;
console.log(`본 계정 ${r?.accounts}(DB 전체 ${size}MB) · ${((performance.now() - t) / 1000).toFixed(1)}초 · 가장 길게 멈춘 순간 ${(lag.max / 1e9).toFixed(1)}초 · 메모리 ${(top / 1e6).toFixed(0)}MB`);
await pool.end();
