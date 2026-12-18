/**
 * 부하 시험 — 동시에 접속한 사람 N명 (2026-12-17). 실제 화면이 보내는 요청을 같은 간격으로 보낸다.
 *
 *  · 10초마다 접속 핑. 열에 여덟은 AI 대전 중, 둘은 성 안(랭킹 · 목록 · 계정 저장)
 *  · 들어올 때 입장(/enter)부터 — 줄에 서면 5초마다 다시 묻는다. 핑은 앞 응답이 온 뒤 10초 (2026-12-18, 화면과 같게)
 *  · 한 수는 4 ~ 10초 생각한다. 판은 도중부터 시작한다(모두가 첫 수를 두는 순간은 실제에 없다)
 *
 *   node … drive.ts <동시 접속> <재는 초> <첫 계정 번호>
 */
import type { AiBattleState, PlayerProfile } from '@samchess/meta';
import type { Intent } from '@samchess/rules';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { API, Meter, caller, rnd, sleep, tokenOf } from './common.ts';
import { play } from './player.ts';

const [N, SEC, FROM] = [Number(process.argv[2]), Number(process.argv[3] ?? 120), Number(process.argv[4] ?? 0)];
const RAMP = 30_000;
const meter = new Meter();
let stop = false; let fighting = 0; let done = 0; let refused = 0; let queued = 0; let busyAtDoor = 0; let seated = 0; let maxPos = 0;
const reasons = new Map<string, number>();
const lag = monitorEventLoopDelay({ resolution: 10 }); lag.enable();

async function player(i: number): Promise<void> {
  await sleep(rnd(0, RAMP));
  const call = caller(meter, tokenOf(i));
  // 입장 — 화면의 waitForSeat와 같다. 줄에 서면 5초마다 묻는다
  for (let waited = false; !stop;) {
    const e = await call<{ seated: boolean; position?: number }>('POST', '/enter', {});
    if (e.status === 200 && e.body?.seated) break;
    if (e.status === 503) { busyAtDoor++; await sleep(rnd(2_500, 7_500)); continue; }   // 화면과 같이 번호 없이 기다린다
    if (e.status !== 200) break;                                                        // 그 밖의 실패는 서버가 들여보낸 것과 같다
    if (!waited) { waited = true; queued++; }
    maxPos = Math.max(maxPos, e.body?.position ?? 0);
    await sleep(5_000);
  }
  if (stop) return;
  seated++;
  let me = ok(await call<PlayerProfile>('GET', '/profile'));
  await Promise.all([call('GET', '/mail'), call('GET', '/defense/unseen')]);
  let busy = false;
  void (async () => { while (!stop) { await sleep(10_000); if (!stop) await call('POST', '/presence', { busy }); } })();
  for (let round = 0; !stop; round++) {
    if (Math.random() < (round === 0 ? 0.85 : 1)) { busy = true; me = await battle(call, round === 0) ?? me; busy = false; }
    for (let k = 0; k < 10 && !stop; k++) { await sleep(rnd(5_000, 12_000)); if (!stop) me = await town(call, me) ?? me; }
  }
}
type Call = ReturnType<typeof caller>;
const ok = <T,>(r: { status: number; body: T | null }): T | null => (r.status === 200 ? r.body : null);

async function town(call: Call, me: PlayerProfile | null): Promise<PlayerProfile | null> {
  const r = Math.random();
  if (r < 0.35 && me) {
    // 부대의 자리 순서를 뒤집어 진짜로 바뀐 계정을 저장한다
    const squads = me.squads.map((s) => ({ ...s, picks: [...s.picks].reverse() }));
    return ok(await call<PlayerProfile>('PUT', '/profile', { ...me, squads }));
  }
  if (r < 0.5) await call('GET', '/siege/targets?tab=recommended', undefined, '/siege/targets');
  else if (r < 0.65) await call('GET', '/war/targets');
  else if (r < 0.75) { await Promise.all([call('GET', '/ranking?board=city', undefined, '/ranking'), call('GET', '/ranking/mine')]); }
  else if (r < 0.85) await call('GET', '/defense');
  else if (r < 0.95) await call('GET', '/mail');
  else return ok(await call<PlayerProfile>('GET', '/profile'));
  return null;
}

async function battle(call: Call, midway: boolean): Promise<PlayerProfile | null> {
  await call('POST', '/ladder/open', {});
  const kind = Math.random() < 0.5 ? 'field' : 'siege';
  let ai: AiBattleState | null = null;
  for (let stage = 1; stage <= 5 && !ai; stage++) {
    const m = await call<{ code?: string }>('POST', '/ladder/match', { kind, stage });
    if (m.status === 200) {
      const s = await call<{ ai: AiBattleState; code?: string }>('POST', '/battle/ai-start', {});
      if (s.status !== 200) { refused++; reasons.set(s.body?.code ?? '?', (reasons.get(s.body?.code ?? '?') ?? 0) + 1); return null; }
      ai = s.body!.ai;
    }
  }
  if (!ai) { refused++; return null; }
  fighting++;
  try {
    const it = play(ai); const log: Intent[] = []; let sent = 0;
    const skip = midway ? Math.floor(rnd(1, 70)) : 0;
    const send = async (): Promise<void> => {
      const r = await call<{ have: number }>('POST', '/battle/ai-intents', { from: sent, intents: log.slice(sent) });
      if (r.status === 200) sent = r.body!.have;
    };
    for (let r = it.next(); !stop; r = it.next()) {
      if (r.done) {
        await send();
        const e = await call<{ profile: PlayerProfile }>('POST', '/battle/ai-result', { humanIntents: log });
        if (e.status === 200) done++;
        return e.body?.profile ?? null;
      }
      log.push(r.value);
      if (log.length < skip) continue;
      // 이동 뒤의 공격 · 턴 종료는 곧바로 잇는다
      await sleep(r.value.t === 'move' ? rnd(4_000, 10_000) : rnd(1_500, 8_000));
      if (!stop) await send();
    }
    return null;
  } finally { fighting--; }
}

const all = Array.from({ length: N }, (_, i) => player(FROM + i).catch((e) => console.error('사람', i, e)));
await sleep(RAMP + 30_000);
console.log(`MEASURE ${new Date().toISOString()} ${N}`);
const f0 = fighting; lag.reset(); meter.on = true; const t0 = performance.now();
await sleep(SEC * 1000);
meter.on = false; const sec = (performance.now() - t0) / 1000;
console.log(`END ${new Date().toISOString()}`);
const health: any = await fetch(`${API}/internal/health`, { headers: { 'x-internal-secret': process.env['INTERNAL_API_SECRET']! } }).then((r) => r.json()).catch(() => null) as { eventLoop: unknown; db: unknown; memory: unknown } | null;
console.log(JSON.stringify({ players: N, fighting: [f0, fighting], done, refused, entry: { seated, queued, maxPos, busyAtDoor, server: health?.entry && { cap: health.entry.cap, occupancy: health.entry.occupancy, waiting: health.entry.waiting, load: health.entry.load } }, reasons: Object.fromEntries(reasons),
  genLagP99: Math.round(lag.percentile(99) / 1e6), server: health && { loop: health.eventLoop, db: health.db, mem: health.memory }, ...meter.report(sec) }));
stop = true;
setTimeout(() => process.exit(0), 3_000);
void all;
