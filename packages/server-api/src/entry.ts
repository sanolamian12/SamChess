/**
 * **입장 자리와 대기열** (2026-12-18 기획자) — 규칙은 meta `entry.ts`의 `entryDecision` 하나이고, 여기는 숫자를 세어 넣는다.
 *
 * - 자리는 `presence.seat_at`(앉은 시각) — 접속 핑이 `last_seen_at`을 밀어 지키고, `SEAT_HOLD_MS` 넘게 핑이 없으면 앉은 수에서 빠진다.
 * - 줄은 `entry_queue`(표 · `sql/schema.sql`) — `ticket` 순서가 줄 순서다. 묻기가 `ENTRY_WAIT_LIVE_MS` 끊긴 사람은 줄에서 빠진 것으로 센다.
 * - **기다리는 사람의 묻기는 DB를 두드리지 않는다** — 1,000명이 5초마다 물으면 초당 200번이다. 앉은 수 · 줄은 1초마다 한 번 읽어
 *   메모리에 받아 두고(프로세스가 여럿이어도 같은 DB를 보므로 같은 줄이다), 「아직 기다린다」는 2초마다 한 문장으로 모아 적는다.
 *   그래서 수는 1초 묵은 어림이고 문턱을 몇 명 넘을 수 있다 — 문턱은 넉넉히 낮게 잡는 값이라 괜찮다.
 * - 문턱(`seat_cap`)은 `game_settings` 표에서 10초마다 읽는다 — 관리자가 서버를 다시 켜지 않고 바꾼다. 줄이 없으면 문턱 없음.
 *
 * **실패하면 들여보낸다** — 자리를 세지 못해 아무도 못 들어오는 것이 붐비는 것보다 나쁘다(`presence.ts`와 같은 결).
 */
import { ENTRY_WAIT_LIVE_MS, SEAT_HOLD_MS, TRAFFIC_MINUTES, entryDecision } from '@samchess/meta';
import type { EntryAnswer, EntryHealth, EntryMinute } from '@samchess/meta';
import { pool } from './db.ts';
import { currentLoad, takeShed } from './overload.ts';

const SNAPSHOT_MS = 1_000;
const FLUSH_MS = 2_000;
const CAP_MS = 10_000;
const SWEEP_MS = 30_000;

// ── 문턱 ──────────────────────────────────────────────

let cap: { value: number | null; at: number } = { value: null, at: 0 };
let capLoading: Promise<number | null> | null = null;

async function readCap(): Promise<number | null> {
  const r = await pool.query<{ value: unknown }>(`select value from game_settings where key = 'seat_cap'`);
  const v = r.rows[0]?.value;
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null;
}

export async function seatCap(): Promise<number | null> {
  if (Date.now() - cap.at < CAP_MS) return cap.value;
  capLoading ??= readCap().then(
    (value) => { cap = { value, at: Date.now() }; return value; },
    (e: unknown) => { console.warn('[entry] 문턱을 못 읽었다 — 앞의 값을 쓴다', e instanceof Error ? e.message : e); cap = { ...cap, at: Date.now() }; return cap.value; },
  ).finally(() => { capLoading = null; });
  return capLoading;
}

/** 관리자가 문턱을 바꾼 뒤 — 이 프로세스는 곧바로 새 값을 읽는다(다른 프로세스는 10초 안에) */
export const forgetCap = (): void => { cap = { ...cap, at: 0 }; };

// ── 앉은 수 · 줄 (1초마다 한 번) ─────────────────────────────

interface Snapshot { at: number; occupancy: number; order: Map<string, number> }
let snap: Snapshot = { at: 0, occupancy: 0, order: new Map() };
let snapLoading: Promise<Snapshot> | null = null;

async function readSnapshot(): Promise<Snapshot> {
  const [seats, queue] = await Promise.all([
    pool.query<{ n: number }>(
      `select count(*)::int as n from presence where seat_at is not null and last_seen_at > now() - make_interval(secs => $1)`,
      [SEAT_HOLD_MS / 1000]),
    pool.query<{ uid: string }>(
      `select uid from entry_queue where asked_at > now() - make_interval(secs => $1) order by ticket`, [ENTRY_WAIT_LIVE_MS / 1000]),
  ]);
  return { at: Date.now(), occupancy: seats.rows[0]?.n ?? 0, order: new Map(queue.rows.map((r, i) => [r.uid, i])) };
}

async function snapshot(): Promise<Snapshot> {
  if (Date.now() - snap.at < SNAPSHOT_MS) return snap;
  snapLoading ??= readSnapshot().then((s) => (snap = s)).finally(() => { snapLoading = null; });
  return snapLoading;
}

// ── 「아직 기다린다」 모아 적기 ───────────────────────────────

const asked = new Set<string>();
setInterval(() => {
  if (!asked.size) return;
  const uids = [...asked];
  asked.clear();
  pool.query(`update entry_queue set asked_at = now() where uid = any($1::uuid[])`, [uids])
    .catch((e: unknown) => console.warn('[entry] 기다림을 못 적었다 — 다음 묻기가 다시 적는다', e instanceof Error ? e.message : e));
}, FLUSH_MS).unref();

// ── 청소 — 오래 떠난 줄 · 잃은 자리 ─────────────────────────────

setInterval(() => {
  void Promise.all([
    pool.query(`delete from entry_queue where asked_at < now() - make_interval(secs => $1)`, [(ENTRY_WAIT_LIVE_MS * 3) / 1000]),
    pool.query(`update presence set seat_at = null where seat_at is not null and last_seen_at < now() - make_interval(secs => $1)`, [SEAT_HOLD_MS / 1000]),
  ]).catch((e: unknown) => console.warn('[entry] 청소 실패 — 세는 쪽은 시각으로 거르므로 그대로 돈다', e instanceof Error ? e.message : e));
}, SWEEP_MS).unref();

// ── 묻기 · 나가기 ───────────────────────────────────────

async function seatedNow(uid: string): Promise<boolean> {
  const r = await pool.query<{ seated: boolean }>(
    `select seat_at is not null and last_seen_at > now() - make_interval(secs => $2) as seated from presence where uid = $1`,
    [uid, SEAT_HOLD_MS / 1000]);
  return r.rows[0]?.seated ?? false;
}

/** 싸우던 판이 있다 — AI 대전 · 공성전(`aiBattle`) · 도적떼(`raid`). 계정 전체를 읽지 않고 두 칸만 */
async function fightingNow(uid: string): Promise<boolean> {
  const r = await pool.query<{ fighting: boolean }>(
    `select coalesce(data->'aiBattle'->>'status' = 'fighting', false) or coalesce(data->'raid'->>'status' = 'fighting', false) as fighting
       from profiles where uid = $1`, [uid]);
  return r.rows[0]?.fighting ?? false;
}

async function sit(uid: string): Promise<void> {
  await pool.query(
    `insert into presence (uid, last_seen_at, seat_at) values ($1, now(), now())
       on conflict (uid) do update set last_seen_at = now(), seat_at = now()`, [uid]);
  await pool.query(`delete from entry_queue where uid = $1`, [uid]);
  // 다음 읽기까지 이 프로세스가 아는 수를 맞춘다 — 1초 안에 몰린 사람이 같은 빈자리를 함께 받지 않게
  snap.occupancy += 1;
  snap.order.delete(uid);
}

/**
 * `POST /enter` — 들어올 때 한 번, 기다리는 동안 `ENTRY_POLL_MS`마다. 같은 묻기를 되풀이해도 된다(앉았으면 그대로 앉아 있다).
 * 줄에 선 사람은 DB를 안 읽는다 — 앉은 수 · 줄은 받아 둔 것으로, 「아직 기다린다」는 모아서 적는다.
 */
export async function enterAction(uid: string): Promise<EntryAnswer> {
  try {
    const [capNow, s] = await Promise.all([seatCap(), snapshot()]);
    const ahead = s.order.get(uid) ?? null;
    // 줄에 서 있으면 앉아 있지 않다 — 이미 앉은 사람인지는 줄 밖에서 처음 물을 때만 본다
    const seated = ahead === null && await seatedNow(uid);
    const facts = { seated, cap: capNow, occupancy: s.occupancy, ahead, waiting: s.order.size - (ahead === null ? 0 : 1), overloaded: currentLoad() >= 1 };
    let answer = entryDecision({ ...facts, fighting: false });
    // 싸우던 판은 줄을 안 선다 — 자리가 없을 때 줄 밖에서 처음 물을 때만 계정을 읽는다(기다리는 동안 판이 새로 생길 수 없다)
    if (!answer.seated && ahead === null && await fightingNow(uid)) answer = { seated: true };
    if (answer.seated) {
      // 이미 앉은 사람은 핑처럼 시각만 민다
      if (seated) await pool.query(`update presence set last_seen_at = now() where uid = $1`, [uid]);
      else await sit(uid);
      return answer;
    }
    if (ahead === null) {
      // 줄 끝에 선다 — 금방 떠났다 돌아온 사람은 옛 번호를 그대로 쥔다(청소 전이면)
      await pool.query(
        `insert into entry_queue (uid) values ($1) on conflict (uid) do update set asked_at = now()`, [uid]);
      snap.order.set(uid, snap.order.size);
    } else {
      asked.add(uid);
    }
    return answer;
  } catch (e) {
    console.warn('[entry] 자리를 세지 못했다 — 들여보낸다', e instanceof Error ? e.message : e);
    return { seated: true };
  }
}

/** `POST /leave` — 창을 닫거나 로그아웃할 때. 자리와 줄을 곧바로 내놓는다 */
export async function leaveAction(uid: string): Promise<void> {
  try {
    const r = await pool.query(`update presence set seat_at = null where uid = $1 and seat_at is not null`, [uid]);
    await pool.query(`delete from entry_queue where uid = $1`, [uid]);
    if (r.rowCount) snap.occupancy = Math.max(0, snap.occupancy - 1);
    snap.order.delete(uid);
    asked.delete(uid);
  } catch (e) {
    console.warn('[entry] 나가기를 못 적었다 — 핑이 끊겨 3분 뒤 빠진다', e instanceof Error ? e.message : e);
  }
}

// ── 관리자 「시스템」 — 분마다 가장 높았던 값 ───────────────────────

const minutes: EntryMinute[] = [];
const MINUTE_MS = 60_000;
function note(occupancy: number, waiting: number, load: number, shed: number): void {
  const at = Math.floor(Date.now() / MINUTE_MS) * MINUTE_MS;
  let m = minutes[minutes.length - 1];
  if (!m || m.at < at) {
    m = { at, occupancy: 0, waiting: 0, load: 0, shed: 0 };
    minutes.push(m);
    while (minutes.length > TRAFFIC_MINUTES) minutes.shift();
  }
  m.occupancy = Math.max(m.occupancy, occupancy);
  m.waiting = Math.max(m.waiting, waiting);
  m.load = Math.max(m.load, load);
  m.shed += shed;
}

// 5초마다 한 번 적는다 — 아무도 안 물어도 그래프가 이어지게. 앉은 수는 받아 둔 것을 쓴다(묵었으면 새로 읽는다)
setInterval(() => {
  void snapshot().then(
    (s) => note(s.occupancy, s.order.size, currentLoad(), takeShed()),
    () => note(snap.occupancy, snap.order.size, currentLoad(), takeShed()),
  );
}, 5_000).unref();

export async function entryHealth(): Promise<EntryHealth> {
  const [capNow, s] = await Promise.all([seatCap().catch(() => cap.value), snapshot().catch(() => snap)]);
  const end = Math.floor(Date.now() / MINUTE_MS) * MINUTE_MS;
  const byAt = new Map(minutes.map((m) => [m.at, m]));
  const filled: EntryMinute[] = [];
  for (let i = TRAFFIC_MINUTES - 1; i >= 0; i -= 1) {
    const at = end - i * MINUTE_MS;
    filled.push(byAt.get(at) ?? { at, occupancy: 0, waiting: 0, load: 0, shed: 0 });
  }
  return { cap: capNow, occupancy: s.occupancy, waiting: s.order.size, load: currentLoad(), minutes: filled };
}
