/**
 * **이상 징후 점검** (2026-11-12, 설계 `history/2026-11-12_이상징후_설계.md` · 판정은 `@samchess/meta`의 `ledger.ts`).
 *
 * 1시간마다 게임 API가 돌린다(`startAnomalyTimer`, 관리자 API는 늘 떠 있지 않다). 손으로는 `npm run anomaly:scan`.
 * **나눠 읽는다**(2026-12-18) — 지난 점검 뒤에 바뀐 계정 + 차례로 도는 몫(`SWEEP_PER_SCAN`)을 `CHUNK`개씩. 전 계정을 한꺼번에 올리던 때는
 * 큰 계정 5,000개에서 게임이 4초 서고 30,000개면 서버가 죽었다(`history/2026-12-18_부하시험.md` §5).
 * 찾는 것 —
 *  · ① 출처 없는 변화: 장부 줄 중 **쓰는 순간 판정이 걸린 것**(`unexpected`) — 지난 점검 뒤의 줄만
 *  · ①-b 장부 밖 변화: 계정의 지금 값이 그 계정 장부의 마지막 `after`와 다르다(DB 직접 수정 · 장부를 안 지나는 도구). 군량은 빼고 본다 —
 *    군량 충전만의 정산은 장부에 안 적는다. 장부가 없는 계정(장부 전부터 있던 계정)은 **기준 줄만 적는다**(징후 아님)
 *  · ② 불변식 위반: 본 계정에 `profileInvariants()`
 *  · ④ 수상한 거절: 지난 점검 뒤(≈ 1시간)의 거절을 계정 · 코드마다 세어 문턱(`REJECT_WATCH`) 이상
 *  · ⑥ 지급 대조(2026-11-12): 지난 점검 뒤의 관리자 지급 · 우편 받기가 약속한 양만큼 들어갔나, 짝 없는 지급 길의 줄은 없나(`grants.ts`)
 * 같은 계정 · 종류 · 무엇이 열려 있으면 새 줄을 안 만들고 `last_seen` · `hits`만 민다. 자동 정지 · 회수는 없다 — 관리자가 보고 처리한다.
 *
 * **한 트랜잭션 + 트랜잭션 잠금**(`pg_try_advisory_xact_lock`) — 게임 API가 여러 대 떠도 한 번만 돈다. 세션 잠금은 트랜잭션 풀러(6543)에서
 * 연결이 바뀌어 안 선다. 보관 기간(90일)이 지난 장부 · 거절도 여기서 지운다 — 계정마다 마지막 장부 줄은 남긴다(①-b의 기준).
 */
import type { PoolClient } from 'pg';
import { PROFILE_VERSION, REJECT_WATCH, ledgerValues, migrateProfile, outsideDelta, profileInvariants } from '@samchess/meta';
import type { InvariantBreak, LedgerValues, PlayerProfile } from '@samchess/meta';
import { pool } from './db.ts';
import { withCheckout } from './checkout.ts';
import { grantsInWindow } from './grants.ts';

/** 점검 잠금 열쇠 — 다른 잠금과 안 겹치는 아무 수 */
const LOCK_KEY = 0x5ca7_a40d;
/** 장부 · 거절 · 점검 기록 보관 — 관리자 「시스템 · 점검」이 「정리가 도는가」를 이것으로 잰다(`infraCheck.ts`) */
export const KEEP_DAYS = 90;
/** 점검 사이 */
export const SCAN_EVERY_MS = 60 * 60 * 1000;
/** 한 번에 읽는 계정 수 — 큰 계정(약 40KB)이면 8MB */
const CHUNK = 200;
/** 이만큼 보고 다른 요청에 차례를 넘긴다 */
const YIELD_EVERY = 25;
/** 바뀌지 않은 계정도 점검마다 이만큼씩 차례로 본다 — 계정 48,000개가 하루에 한 바퀴 */
const SWEEP_PER_SCAN = 2_000;
/**
 * 「지난 점검 뒤에 바뀐」의 여유 — 지난 점검이 시작될 때 아직 안 끝난 쓰기는 그 점검에 안 보였고, `updated_at`은 그 쓰기의 시작 시각이라
 * 이번 점검의 「뒤」보다 앞일 수 있다. 계정 쓰기는 길어야 몇 초다
 */
const CHANGED_MARGIN_MS = 10 * 60 * 1000;

export interface ScanResult {
  scanId: number;
  /** 본 계정 수 */
  accounts: number;
  /** 새로 열린 징후 */
  opened: number;
  /** 이미 열려 있던 징후에 다시 걸린 것 */
  bumped: number;
  ledgerTo: number;
  rejectsTo: number;
}

/** `market`은 시장 아이템 추적표가, `dispute`는 지불 거절이 둘이 되는 순간 결제 층(`pay/reverse.ts`)이 연다 — 점검이 아니라 */
export type Kind = 'source' | 'create' | 'dev' | 'outside' | 'invariant' | 'reject' | 'market' | 'grant' | 'dispute';

/** 징후 한 줄 — 열려 있는 같은 줄이 있으면 민다. 새로 열었으면 참 */
export async function raise(tx: PoolClient, uid: string, kind: Kind, key: string, detail: unknown): Promise<boolean> {
  const r = await tx.query<{ inserted: boolean }>(
    `insert into anomalies (uid, kind, key, detail) values ($1, $2, $3, $4)
     on conflict (uid, kind, key) where status = 'open'
     do update set last_seen = now(), hits = anomalies.hits + 1, detail = excluded.detail
     returning (xmax = 0) as inserted`,
    [uid, kind, key, JSON.stringify(detail)],
  );
  return r.rows[0]!.inserted;
}

/** 저장된 값이 모양부터 어긋나 판정이 던지면 그것도 깨진 것이다 */
function safeInvariants(p: PlayerProfile): InvariantBreak[] {
  try {
    return profileInvariants(p);
  } catch (e) {
    return [{ code: 'shape', key: 'profile', detail: String(e) }];
  }
}

/** 계정 묶음 하나에서 쓸 것 — 한 번에 보낸다(징후 · 기준 줄마다 DB를 오가면 깨진 계정이 많을 때 점검이 몇 분이 된다) */
interface Batch { raises: { uid: string; kind: Kind; key: string; detail: unknown }[]; baselines: { uid: string; values: LedgerValues }[] }

/** 계정 하나 — ①-b 장부 밖 변화 · ② 불변식. 쓸 것은 `batch`에 모은다 */
function checkAccount(a: { uid: string; data: unknown; after: LedgerValues | null; ledger_id: string | null }, batch: Batch): void {
  const profile = migrateProfile(a.data);
  if (!profile) return;
  // **불변식은 저장된 값 그대로에 본다** — 되접기(`migrateProfile`)는 읽을 때마다 깨진 것을 조용히 고친다(레벨은 성장 스택에서 다시 내고,
  // 도시 · 건물 레벨은 범위로 자른다). 고친 뒤에 보면 아무것도 안 걸린다. 저장 형식이 지금 버전이 아닌 옛 줄은 다르게 생긴 것이 정상이라
  // 되접은 값으로 본다.
  const stored = a.data as { version?: unknown };
  const target = stored?.version === PROFILE_VERSION ? (a.data as PlayerProfile) : profile;
  for (const b of safeInvariants(target)) {
    batch.raises.push({ uid: a.uid, kind: 'invariant', key: `${b.code}:${b.key}`, detail: { ...b, stored: target !== profile } });
  }
  const now = ledgerValues(profile);
  if (!a.after) { batch.baselines.push({ uid: a.uid, values: now }); return; }
  const diff = outsideDelta(a.after, now);
  if (diff) {
    batch.raises.push({ uid: a.uid, kind: 'outside', key: 'outside', detail: { lastLedgerId: Number(a.ledger_id), diff } });
    // 지금 값을 새 기준으로 — 같은 변화를 점검마다 다시 알리지 않는다(열린 징후는 그대로 남는다)
    batch.baselines.push({ uid: a.uid, values: now });
  }
}

/** 묶음을 쓴다 — `raise`와 같은 뜻을 한 문장으로. 한 문장 안에 같은 열쇠가 두 번 오면 Postgres가 거절하므로 먼저 하나로 접는다 */
async function flush(tx: PoolClient, batch: Batch, count: (fresh: boolean) => void): Promise<void> {
  const once = new Map(batch.raises.map((r) => [`${r.uid}|${r.kind}|${r.key}`, r]));
  const rows = [...once.values()];
  if (rows.length > 0) {
    const r = await tx.query<{ inserted: boolean }>(
      `insert into anomalies (uid, kind, key, detail)
       select * from unnest($1::uuid[], $2::text[], $3::text[], $4::jsonb[])
       on conflict (uid, kind, key) where status = 'open'
       do update set last_seen = now(), hits = anomalies.hits + 1, detail = excluded.detail
       returning (xmax = 0) as inserted`,
      [rows.map((x) => x.uid), rows.map((x) => x.kind), rows.map((x) => x.key), rows.map((x) => JSON.stringify(x.detail))],
    );
    for (const row of r.rows) count(row.inserted);
  }
  if (batch.baselines.length > 0) {
    await tx.query(
      `insert into account_ledger (uid, source, phase, delta, after)
       select u, 'scan', 'baseline', '{}', v from unnest($1::uuid[], $2::jsonb[]) as t(u, v)`,
      [batch.baselines.map((x) => x.uid), batch.baselines.map((x) => JSON.stringify(x.values))],
    );
  }
}

/** 점검을 부르는 쪽이 넣는 것 — `pause`는 계정 묶음마다 부른다(게임 API는 버거우면 잠깐 기다린다, `main.ts`) */
export interface ScanOptions { pause?: () => Promise<void> }

async function scan(tx: PoolClient, opts: ScanOptions): Promise<ScanResult | null> {
  await tx.query('begin');
  const locked = (await tx.query<{ ok: boolean }>('select pg_try_advisory_xact_lock($1) as ok', [LOCK_KEY])).rows[0]!.ok;
  if (!locked) { await tx.query('rollback'); return null; }

  const prev = (await tx.query<{ ledger_to: string; rejects_to: string; audit_to: string; started_at: Date; sweep_to: string | null }>(
    'select ledger_to, rejects_to, audit_to, started_at, sweep_to from anomaly_scans where finished_at is not null and error is null order by id desc limit 1')).rows[0];
  const auditFrom = Number(prev?.audit_to ?? 0);
  const ledgerFrom = Number(prev?.ledger_to ?? 0);
  const rejectsFrom = Number(prev?.rejects_to ?? 0);
  const scanId = Number((await tx.query<{ id: string }>('insert into anomaly_scans default values returning id')).rows[0]!.id);
  let opened = 0;
  let bumped = 0;
  const count = (fresh: boolean): void => { if (fresh) opened += 1; else bumped += 1; };

  // ① 출처 없는 변화 — 쓰는 순간 걸린 장부 줄
  const ledgerTo = Number((await tx.query<{ m: string | null }>('select max(id) as m from account_ledger')).rows[0]!.m ?? ledgerFrom);
  const flagged = (await tx.query<{ id: string; uid: string; source: string; phase: string; delta: Record<string, number>; unexpected: string[] }>(
    'select id, uid, source, phase, delta, unexpected from account_ledger where id > $1 and id <= $2 and unexpected is not null order by id',
    [ledgerFrom, ledgerTo])).rows;
  for (const row of flagged) {
    const detail = { ledgerId: Number(row.id), source: row.source, phase: row.phase, delta: row.delta, unexpected: row.unexpected };
    if (row.phase === 'create') count(await raise(tx, row.uid, 'create', 'create', detail));
    // 쓰는 순간 본 장부 밖 변화 — 그 쓰기 직전에 누군가 장부를 안 지나고 바꿨다(`ledger.ts`의 `writeLedger`)
    else if (row.unexpected.includes('outside')) count(await raise(tx, row.uid, 'outside', 'outside', detail));
    else {
      if (row.unexpected.includes('dev')) count(await raise(tx, row.uid, 'dev', row.source, detail));
      for (const g of row.unexpected.filter((u) => u !== 'dev')) count(await raise(tx, row.uid, 'source', `${row.source}:${g}`, detail));
    }
  }

  // ①-b 장부 밖 변화 · ② 불변식 — **나눠 읽는다**(2026-12-18 부하 시험: 큰 계정 5,000개를 한꺼번에 올리자 게임이 4초 섰고 30,000개면 메모리가 모자라
  // 서버가 죽었다). 볼 계정은 「지난 점검 뒤에 바뀐 계정」 + 「한 바퀴 도는 몫」(`SWEEP_PER_SCAN` — 바뀌지 않은 계정도 언젠가는 새 규칙으로 본다).
  // 바뀐 때는 `profiles.updated_at`이고, DB를 손으로 고쳐도 트리거가 민다(`schema.sql`의 `profiles_touch`) — 장부 밖 변화가 바로 그것이다.
  const since = prev?.started_at ? new Date(prev.started_at.getTime() - CHANGED_MARGIN_MS) : null;
  const changed = since
    ? (await tx.query<{ uid: string }>('select uid from profiles where updated_at >= $1', [since])).rows.map((r) => r.uid)
    : null;   // 첫 점검 — 전부
  const sweepFrom = changed ? (prev?.sweep_to ?? null) : null;
  const sweepPart = async (from: string | null, limit: number): Promise<string[]> => (await tx.query<{ uid: string }>(
    'select uid from profiles where ($1::uuid is null or uid > $1) order by uid limit $2', [from, limit])).rows.map((r) => r.uid);
  const sweep = changed ? await sweepPart(sweepFrom, SWEEP_PER_SCAN) : [];
  // 끝에 닿았으면 모자란 몫은 처음부터 — 한 바퀴를 돌아 이어 간다
  if (changed && sweepFrom !== null && sweep.length < SWEEP_PER_SCAN) {
    sweep.push(...(await sweepPart(null, SWEEP_PER_SCAN - sweep.length)).filter((u) => u <= sweepFrom));
  }
  const sweepTo = sweep.length > 0 ? sweep[sweep.length - 1]! : null;
  const uids = changed
    ? [...new Set([...changed, ...sweep])]
    : (await tx.query<{ uid: string }>('select uid from profiles')).rows.map((r) => r.uid);

  let accounts = 0;
  for (let i = 0; i < uids.length; i += CHUNK) {
    await opts.pause?.();
    const rows = (await tx.query<{ uid: string; data: unknown; after: LedgerValues | null; ledger_id: string | null }>(
      `select p.uid, p.data, l.after, l.id as ledger_id from profiles p
         left join lateral (select after, id from account_ledger where uid = p.uid order by id desc limit 1) l on true
        where p.uid = any($1::uuid[])`, [uids.slice(i, i + CHUNK)])).rows;
    const batch: Batch = { raises: [], baselines: [] };
    for (const [n, a] of rows.entries()) {
      // 한 계정이 1ms 안팎이다 — 몇십 개마다 다른 요청에 차례를 넘긴다
      if (n > 0 && n % YIELD_EVERY === 0) await new Promise((r) => { setImmediate(r); });
      accounts += 1;
      checkAccount(a, batch);
    }
    await flush(tx, batch, count);
  }

  // ④ 수상한 거절 — 지난 점검 뒤
  const rejectsTo = Number((await tx.query<{ m: string | null }>('select max(id) as m from account_rejects')).rows[0]!.m ?? rejectsFrom);
  const rejects = (await tx.query<{ uid: string; code: string; n: string; sources: string[] }>(
    `select uid, code, count(*) as n, array_agg(distinct source) as sources from account_rejects
      where id > $1 and id <= $2 group by uid, code`, [rejectsFrom, rejectsTo])).rows;
  for (const r of rejects) {
    const limit = REJECT_WATCH[r.code];
    if (limit !== undefined && Number(r.n) >= limit) {
      count(await raise(tx, r.uid, 'reject', r.code, { count: Number(r.n), limit, sources: r.sources }));
    }
  }

  // ⑥ 지급 대조 — 지난 점검 뒤의 관리자 지급 · 우편 받기가 약속한 양만큼 들어갔나(`grants.ts`). 군량이 창고 상한에 걸린 것(capped)은 정상
  const auditTo = Number((await tx.query<{ m: string | null }>('select max(id) as m from admin_audit_log')).rows[0]!.m ?? auditFrom);
  for (const g of await grantsInWindow(tx, auditFrom, auditTo, ledgerFrom, ledgerTo)) {
    if (g.status === 'ok' || g.status === 'capped' || g.status === 'before') continue;
    count(await raise(tx, g.uid, 'grant', `${g.status}:${g.ref ?? `ledger:${g.ledgerIds[0]}`}`,
      { ref: g.ref, kind: g.kind, label: g.label, expected: g.expected, actual: g.actual, ledgerIds: g.ledgerIds, at: g.at.toISOString() }));
  }

  // 보관 — 계정마다 마지막 장부 줄은 남긴다
  await tx.query(
    `delete from account_ledger where at < now() - make_interval(days => $1)
       and id not in (select max(id) from account_ledger group by uid)`, [KEEP_DAYS]);
  await tx.query('delete from account_rejects where at < now() - make_interval(days => $1)', [KEEP_DAYS]);
  await tx.query('delete from anomaly_scans where started_at < now() - make_interval(days => $1)', [KEEP_DAYS]);

  await tx.query(
    'update anomaly_scans set finished_at = now(), ledger_to = $2, rejects_to = $3, accounts = $4, found = $5, audit_to = $6, sweep_to = $7 where id = $1',
    [scanId, ledgerTo, rejectsTo, accounts, opened, auditTo, sweepTo],
  );
  await tx.query('commit');
  return { scanId, accounts, opened, bumped, ledgerTo, rejectsTo };
}

/**
 * **점검 한 번.** 다른 점검이 돌고 있으면 `null`. 실패하면 되감고, 점검 기록에 오류를 한 줄 남긴 뒤 다시 던진다.
 */
export async function scanAnomalies(opts: ScanOptions = {}): Promise<ScanResult | null> {
  try {
    return await withCheckout(() => pool.connect(), '이상 징후 점검', async (client) => {
      try {
        return await scan(client, opts);
      } catch (e) {
        await client.query('rollback').catch(() => {});
        throw e;
      }
    });
  } catch (e) {
    await pool.query('insert into anomaly_scans (finished_at, error) values (now(), $1)', [String(e)]).catch(() => {});
    throw e;
  }
}

/** 버거울 때 묶음 사이에 기다리는 끝 — 그 뒤로는 버거워도 이어 간다(점검이 영영 안 끝나면 그것도 문제다) */
const PAUSE_LIMIT_MS = 2 * 60 * 1000;

/**
 * 게임 API가 1시간마다 점검을 돌린다 — 뜬 지 1분 뒤 처음. `SAMCHESS_ANOMALY_SCAN=off`면 안 돌린다(시험용 서버).
 * `busy` — 게임이 버거운가(`overload.ts`의 `currentLoad`). 버거우면 다음 계정 묶음 전에 1초씩 기다린다, 한 점검에 모두 `PAUSE_LIMIT_MS`까지
 */
export function startAnomalyTimer(busy: () => boolean = () => false): void {
  if (process.env['SAMCHESS_ANOMALY_SCAN'] === 'off') return;
  const run = (): void => {
    let waited = 0;
    const pause = async (): Promise<void> => {
      while (busy() && waited < PAUSE_LIMIT_MS) { await new Promise((r) => { setTimeout(r, 1_000); }); waited += 1_000; }
    };
    scanAnomalies({ pause })
      .then((r) => { if (r) console.log(`[anomaly] 점검 #${r.scanId} — 계정 ${r.accounts} · 새 징후 ${r.opened} · 다시 걸림 ${r.bumped}`); })
      .catch((e) => console.error('[anomaly] 점검 실패', e));
  };
  setTimeout(run, 60_000).unref();
  setInterval(run, SCAN_EVERY_MS).unref();
}
