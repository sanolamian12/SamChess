/** 부하 시험 — 사람끼리의 판 N개 (2026-12-17). 선전포고 → 수락 → 방 → 둘 다 3 ~ 8초 생각하며 끝까지. `node … war.ts <판> <재는 초> <첫 계정>` */
import { Client } from 'colyseus.js';
import { applyWire, controllingSide } from '@samchess/rules';
import type { BattleState, ServerMsg, Side } from '@samchess/rules';
import type { WarView } from '@samchess/meta';
import { BATTLE, Meter, caller, rnd, sleep, tokenOf, uidOf } from './common.ts';
import { choose } from './player.ts';

const [N, SEC, FROM] = [Number(process.argv[2]), Number(process.argv[3] ?? 120), Number(process.argv[4] ?? 0)];
const meter = new Meter(); const echo: Meter = new Meter();
let live = 0; let ended = 0; let settled = 0; let failed = 0; let got = 0;
const why = new Map<string, number>(); const fail = (s: string): void => { failed++; why.set(s, (why.get(s) ?? 0) + 1); };

async function seat(i: number, war: string): Promise<void> {
  const c = new Client(BATTLE); c.auth.token = tokenOf(i);
  let room: Awaited<ReturnType<typeof c.joinOrCreate>> | null = null;
  for (let k = 0; !room; k++) {
    try { room = await c.joinOrCreate('battle', { war }); } catch (e) { if (k >= 5) { fail(`join ${e instanceof Error ? e.message : ''}`); return; } await sleep(1_500); }
  }
  const r = room; let side: Side = 'P1'; let s: BattleState | null = null; let turn = ''; let sentAt = 0;
  const act = (): void => {
    if (!s || s.phase === 'finished') return;
    const mine = s.phase === 'duel' ? true : s.phase === 'control' && s.activeUnit && controllingSide(s, s.units[s.activeUnit]!) === side;
    const key = `${s.phase}/${s.activeUnit}/${s.time}/${s.activeTurn?.moved}/${s.duel?.step ?? ''}`;
    if (!mine || key === turn) return;
    turn = key; const at = s;
    setTimeout(() => { if (s === at || s?.phase === at.phase) { try { sentAt = performance.now(); r.send('intent', { intent: choose(s!) }); } catch { /* 그새 바뀌었다 */ } } }, rnd(3_000, 8_000));
  };
  const take = (m: ServerMsg): void => {
    got++;
    if (sentAt) { echo.add('수 → 되돌아옴', performance.now() - sentAt, 200); sentAt = 0; }
    s = applyWire({ log: [] } as unknown as BattleState, m); act();
  };
  r.onMessage('opened', (o: { side: Side; first: ServerMsg }) => { side = o.side; if (side === 'P1') live++; take(o.first); r.send('begin', {}); });
  r.onMessage('sync', take); r.onMessage('settled', () => { settled++; void r.leave(); }); r.onMessage('noShow', () => fail('noShow'));
  r.onMessage('*', () => {});
  r.onLeave(() => { if (side === 'P1' && s) { live--; if (s.phase === 'finished') ended++; } });
  r.send('enlist', { enlist: { playerId: '', entries: [], squadName: null, power: 0, deploy: null } });
}
async function pair(k: number): Promise<void> {
  await sleep(rnd(0, 40_000));
  const [a, b] = [FROM + k * 2, FROM + k * 2 + 1];
  const A = caller(meter, tokenOf(a)); const B = caller(meter, tokenOf(b));
  for (const [x, i] of [[A, a], [B, b]] as const) { void i; await x('POST', '/presence', { busy: false }); setInterval(() => void x('POST', '/presence', { busy: true }), 10_000); }
  const d = await A<{ war: WarView; code?: string }>('POST', '/war/declare', { defenderId: uidOf(b) });
  if (d.status !== 200) { fail(`declare ${d.body?.code ?? d.status}`); return; }
  await B('POST', '/presence', { busy: false });
  const y = await B<{ code?: string }>('POST', `/war/${d.body!.war.id}/reply`, { accept: true }, '/war/:id/reply');
  if (y.status !== 200) { fail(`reply ${y.body?.code ?? y.status}`); return; }
  await Promise.all([seat(a, d.body!.war.id), seat(b, d.body!.war.id)]);
}
for (let k = 0; k < N; k++) void pair(k).catch((e) => fail(String(e)));
await sleep(90_000);
console.log(`MEASURE ${new Date().toISOString()} ${N}`);
meter.on = echo.on = true; const g0 = got; const l0 = live;
await sleep(SEC * 1000);
meter.on = echo.on = false;
console.log(`END ${new Date().toISOString()}`);
console.log(JSON.stringify({ rooms: N, live: [l0, live], ended, settled, failed, why: Object.fromEntries(why), msgPerSec: Math.round((got - g0) / SEC), echo: echo.report(SEC)['all'], http: meter.report(SEC) }));
process.exit(0);
