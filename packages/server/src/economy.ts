/**
 * 참가비·환불 · 아이템 소모 · 승패 정산 · 선전포고 방 열기를 `server-api`에 시킨다 (H3b).
 *
 * ────────────────────────────────────────────────────────────────
 * 왜 `room-logic.ts`가 아니라 셸(`BattleRoom`)에 있나
 * ────────────────────────────────────────────────────────────────
 *
 * 그것은 순수 함수이고 지금 몇 시인지도 인자로만 받는다 — 가짜 시계로 한 판을
 * 통째로 미는 회귀가 그 순수성에 기댄다. 이 호출은 네트워크 I/O라 순수할 수 없다.
 * 판정이 이미 끝난 **뒤에** 그 결정에 반응해서 부르는 부수효과일 뿐이다 —
 * `out` 통을 뿌리는 것과 같은 자리(§5-79·80, "판정은 한 줄도 안 한다").
 *
 * ────────────────────────────────────────────────────────────────
 * 실패해도 판을 막지 않는다
 * ────────────────────────────────────────────────────────────────
 *
 * `server-api`가 잠깐 죽어 있다고 대전이 멈추면 안 된다(§5-61과 같은 결 —
 * "서버가 꺼져 있어도 게임은 돈다"). 놓친 군량 정산은 낮은 심각도로 받아들인
 * 알려진 공백이다 — 재시도 큐 같은 내구성 장치는 이 세션의 범위 밖이다.
 */
import type { InjuryHit, OfficerId, RosterEntry, Side } from '@samchess/rules';
import { FIELD_ROOMS_DEFAULT } from '@samchess/meta';
import type { ArenaEnd, ArenaRefusal, ArenaSeat, BattleRewards, FieldRoomPlace, RallyHero, RallySeat, RosterPick } from '@samchess/meta';
import type { Enlist } from './protocol.ts';

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name}이 없다 — .env를 확인할 것`);
  return v;
}

const SERVER_API_URL = requireEnv('SERVER_API_URL');
const INTERNAL_API_SECRET = requireEnv('INTERNAL_API_SECRET');

export type GrainAction = 'spend' | 'refund' | 'items';

/**
 * 이 판이 어느 선전포고의 어느 진영인가 — 게임 API가 참가비 기록(`war_fees`)을 계정 쓰기와 같은 트랜잭션에서 세우고 닫는다(2026-12-18).
 * 대전 서버가 갑자기 죽어 방이 사라지면, 다시 뜰 때 닫히지 않은 기록에 돌려준다(`refundWarOrphans`).
 */
export interface WarSeat { id: string; side: 'P1' | 'P2' }

/**
 * 참가비·환불, 그리고 **시장 아이템 소모**(`items`, 2026-09-23).
 *
 * 참가비 · 환불은 **나가는 부대의 인원**(`size`)만큼이다(2026-11-30 부대 통합).
 * `officers`는 `items`와 `spend`에서만 뜻이 있다 — 참가비는 인원 수만 알면 되지만
 * 아이템은 「누가 들고 나가나」를 알아야 뺄 수 있다. **무엇을 들었는지는 안 보낸다**:
 * 그건 서버가 가진 `marketCarry`가 정한다(보내면 아이템을 찍어 낼 수 있다).
 */
export async function chargeGrain(
  uid: string, size: number, action: GrainAction, officers: readonly OfficerId[] = [], war: WarSeat | null = null,
): Promise<void> {
  // `officers`는 참가비 · 환불에도 싣는다 — 컬렉션 「출전 군량 −n」이 그 명단으로 정해진다(2026-12-10)
  try {
    const res = await fetch(`${SERVER_API_URL}/internal/grain`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-internal-secret': INTERNAL_API_SECRET },
      body: JSON.stringify({ uid, size, action, officers, ...(war ? { war } : {}) }),
    });
    if (!res.ok) console.error(`[grain] ${action} 실패 — uid=${uid} size=${size} status=${res.status}`);
  } catch (err) {
    console.error(`[grain] ${action} 호출 실패 — uid=${uid} size=${size}`, err);
  }
}

/**
 * 온라인 방의 **시장 아이템 소모** — 실제로 빠진 것 `{장수: 아이템}`을 돌려받는다 (2026-11-12, 구멍 막기).
 * 방은 클라이언트 명단의 `held` 중 아이템은 안 믿고 이것만 판에 싣는다 — 안 그러면 산 적 없는 아이템을 명단에 적어 들고 나간다.
 * 닿지 못하면 `null` — 부르는 쪽이 아이템을 하나도 안 싣는다(못 뺀 것을 쓰게 두면 공짜다).
 */
export async function consumeItems(
  uid: string, officers: readonly OfficerId[], war: WarSeat | null = null,
): Promise<Partial<Record<OfficerId, string>> | null> {
  try {
    const res = await fetch(`${SERVER_API_URL}/internal/grain`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-internal-secret': INTERNAL_API_SECRET },
      body: JSON.stringify({ uid, size: officers.length, action: 'items', officers, ...(war ? { war } : {}) }),
      // 방이 이 응답을 기다려 열린다 — 게임 API가 멈춰 있으면 아이템 없이 연다
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      console.error(`[grain] items 실패 — uid=${uid} status=${res.status}`);
      return null;
    }
    const body = (await res.json()) as { carried?: Partial<Record<OfficerId, string>> };
    return body.carried ?? {};
  } catch (err) {
    console.error(`[grain] items 호출 실패 — uid=${uid}`, err);
    return null;
  }
}

export interface BattleResultReport {
  uid: string;
  result: 'win' | 'draw' | 'lose';
  seed: number;
  picks: RosterPick[];
  kills: Record<string, number>;
  /** 이 판에서 다친 그 진영 장수와 원인(`countInjuries`) — 부상이 여기서 매겨진다 (GDD §5.7, 2026-12-14) */
  injuries: InjuryHit[];
  power: { mine: number; theirs: number };
  opponentId: string | null;
  mySquad: string | null;
  theirSquad: string | null;
  /** 선전포고의 진영 — 정산과 같은 트랜잭션에서 참가비 기록을 닫는다(2026-12-18) */
  war?: WarSeat;
}

/**
 * 온라인 대전 승/패를 서버가 직접 반영시킨다 (H3d) — `BattleRoom`이 이미 판정을
 * 끝낸 `room.battle`을 갖고 있으므로, `chargeGrain`과 같은 자리에서(§5-79·80,
 * "판정은 한 줄도 안 한다") 그 결과를 통보만 한다. **실패해도 판을 막지 않는다** —
 * `server-api`가 죽어 있으면 그 판의 보상 반영만 놓치고(클라이언트가 예전 방식으로
 * 물러난다), 대전 자체는 그대로 끝난다(§5-61과 같은 결).
 */
export async function settleBattleResult(report: BattleResultReport): Promise<BattleRewards | null> {
  try {
    const res = await fetch(`${SERVER_API_URL}/internal/battle-result`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-internal-secret': INTERNAL_API_SECRET },
      body: JSON.stringify(report),
    });
    if (!res.ok) {
      console.error(`[battle-result] 반영 실패 — uid=${report.uid} status=${res.status}`);
      return null;
    }
    const body = (await res.json()) as { rewards: BattleRewards };
    return body.rewards;
  } catch (err) {
    console.error(`[battle-result] 호출 실패 — uid=${report.uid}`, err);
    return null;
  }
}

/** 선전포고 방에 서는 두 사람 — `server-api`의 `WarEnlist`와 같은 모양(서로 import하지 않는다) */
export interface WarSeats {
  P1: Enlist;
  P2: Enlist;
}

/**
 * 수락된 선전포고의 방을 연다 (2026-10-28, GDD §8.8 단계 4) — `server-api`가 선전포고를 `started`로 옮기고 **두 명단을 낸다.**
 * 이 방은 클라이언트가 보낸 편성을 안 쓴다. 닿지 못하거나 거절되면 `null` — 방을 만들지 않는다(참가비도 안 나간다).
 */
export async function openWar(id: string): Promise<WarSeats | null> {
  try {
    const res = await fetch(`${SERVER_API_URL}/internal/war/${encodeURIComponent(id)}/open`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-internal-secret': INTERNAL_API_SECRET },
      body: '{}',
    });
    if (!res.ok) {
      console.error(`[war] 방 열기 거절 — war=${id} status=${res.status}`);
      return null;
    }
    return (await res.json()) as WarSeats;
  } catch (err) {
    console.error(`[war] 방 열기 호출 실패 — war=${id}`, err);
    return null;
  }
}

/**
 * 선전포고 판이 끝났다 — 정산을 다 보낸 뒤(2026-12-18). 자리를 비워 정산을 안 받은 진영의 참가비 기록도 닫는다. 실패해도 판은 그대로다.
 */
export async function endWar(id: string): Promise<void> {
  try {
    const res = await fetch(`${SERVER_API_URL}/internal/war/${encodeURIComponent(id)}/end`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-internal-secret': INTERNAL_API_SECRET },
      body: '{}', signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) console.error(`[war] 끝 기록 실패 — war=${id} status=${res.status}`);
  } catch (err) {
    console.error(`[war] 끝 기록 호출 실패 — war=${id}`, err);
  }
}

/**
 * **사라진 선전포고 방의 참가비 · 아이템을 돌려받게 한다** (2026-12-18 기획자) — 켤 때 부른다. `beforeMs`(켠 시각)보다 먼저 선 열린 기록은
 * 신호 없이 죽은 앞 프로세스의 방이다. 돌려준 진영 수, 못 닿으면 `null`.
 */
export async function refundWarOrphans(beforeMs: number): Promise<number | null> {
  try {
    const res = await fetch(`${SERVER_API_URL}/internal/war/orphans`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-internal-secret': INTERNAL_API_SECRET },
      body: JSON.stringify({ before: beforeMs }), signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) return null;
    return ((await res.json()) as { refunded?: number }).refunded ?? 0;
  } catch {
    return null;
  }
}

/**
 * 다가오는 점검 — 남은 ms (2026-12-18, `maintenance.ts`). 없거나 못 닿으면 `null`.
 */
export async function maintenanceNotice(): Promise<{ startInMs: number; endInMs: number } | null> {
  try {
    const res = await fetch(`${SERVER_API_URL}/internal/maintenance`, {
      headers: { 'x-internal-secret': INTERNAL_API_SECRET },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { maintenance?: { startInMs: number; endInMs: number } | null };
    return body.maintenance ?? null;
  } catch {
    return null;
  }
}

// ── 비무대 (2026-12-28, 게임 API의 `arena.ts`) ──────────────────────

const post = async (path: string, body: object, timeoutMs = 10_000): Promise<{ ok: boolean; body: Record<string, unknown> } | null> => {
  try {
    const res = await fetch(`${SERVER_API_URL}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-internal-secret': INTERNAL_API_SECRET },
      body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs),
    });
    return { ok: res.ok, body: (await res.json().catch(() => ({}))) as Record<string, unknown> };
  } catch (err) {
    console.error(`[arena] ${path} 호출 실패`, err instanceof Error ? err.message : err);
    return null;
  }
};
const UNREACHABLE: ArenaRefusal = { reason: '서버에 닿지 못했습니다. 잠시 뒤에 다시 해 주십시오', code: 'arena.unreachable' };
const refusalOf = (b: Record<string, unknown>): ArenaRefusal => ({
  reason: typeof b['error'] === 'string' ? b['error'] : UNREACHABLE.reason,
  ...(typeof b['code'] === 'string' ? { code: b['code'] } : {}), ...(b['params'] ? { params: b['params'] as NonNullable<ArenaRefusal['params']> } : {}),
});

/** 앉을 수 있는가 — 부대 · 군량 · 도적떼 · 점검을 게임 API가 본다 */
export async function seatInArena(uid: string): Promise<{ seat: ArenaSeat } | { refused: ArenaRefusal }> {
  const r = await post('/internal/arena/seat', { uid });
  if (!r) return { refused: UNREACHABLE };
  return r.ok ? { seat: r.body['seat'] as ArenaSeat } : { refused: refusalOf(r.body) };
}

/** 양쪽의 군량 · 아이템을 빼고 명단을 받는다. 거절되면 **아무것도 안 빠졌다** — `side`는 거절된 쪽(모르면 `null`) */
export async function startArenaMatch(match: string, seats: Record<Side, { uid: string; order: OfficerId[] }>):
  Promise<{ entries: Record<Side, RosterEntry[]> } | { refused: ArenaRefusal; side: Side | null }> {
  const r = await post('/internal/arena/start', { match, seats });
  if (r?.ok) return { entries: r.body['entries'] as Record<Side, RosterEntry[]> };
  // 답을 못 받았으면 빠졌는지 모른다 — 돌려주라고 해 둔다(안 빠졌으면 아무 일도 없다)
  if (!r) for (const s of ['P1', 'P2'] as const) void endArenaMatch(match, seats[s].uid, 'void');
  return { refused: r ? refusalOf(r.body) : UNREACHABLE, side: (r?.body['side'] as Side | undefined) ?? null };
}

/** 정산에 다시 해 보는 횟수 — 끝내 못 닿으면 계정에 줄이 남고, 대전 서버가 다시 뜰 때 돌려준다 */
const END_TRIES = 5;

/** 한 사람을 정산한다 — 받은 전공. 같은 판을 여러 번 불러도 한 번만 바뀐다 */
export async function endArenaMatch(match: string, uid: string, how: ArenaEnd): Promise<number | null> {
  for (let i = 0; i < END_TRIES; i++) {
    if (i > 0) await new Promise((r) => setTimeout(r, i * 2_000));
    const r = await post('/internal/arena/end', { match, uid, how });
    if (r?.ok) return Number(r.body['merit']) || 0;
  }
  console.error(`[arena] 정산하지 못했다 — match=${match} uid=${uid} how=${how}`);
  return null;
}

export async function refundArenaOrphans(beforeMs: number): Promise<number | null> {
  const r = await post('/internal/arena/orphans', { before: beforeMs }, 30_000);
  return r?.ok ? Number(r.body['refunded']) || 0 : null;
}

// ── 영웅결집 (게임 API의 `arena.ts`) — 정산 · 환불은 위의 비무대 것을 그대로 쓴다 ──

export async function seatInRally(uid: string): Promise<{ seat: RallySeat } | { refused: ArenaRefusal }> {
  const r = await post('/internal/rally/seat', { uid });
  if (!r) return { refused: UNREACHABLE };
  return r.ok ? { seat: r.body['seat'] as RallySeat } : { refused: refusalOf(r.body) };
}

/** 대기실에서 장수를 바꾼다 — 계정에서 그 장수를 다시 낸다 */
export async function heroForRally(uid: string, officer: OfficerId): Promise<{ hero: RallyHero } | { refused: ArenaRefusal }> {
  const r = await post('/internal/rally/hero', { uid, officer });
  if (!r) return { refused: UNREACHABLE };
  return r.ok ? { hero: r.body['hero'] as RallyHero } : { refused: refusalOf(r.body) };
}

/** 모두의 군량 · 아이템을 빼고 명단을 받는다(보낸 차례 그대로). 한 사람이라도 거절되면 **아무것도 안 빠졌다** — `uid`는 거절된 사람 */
export async function startRallyMatch(match: string, seats: readonly { uid: string; officer: OfficerId; piece: RosterEntry['piece'] }[]):
  Promise<{ entries: RosterEntry[] } | { refused: ArenaRefusal; uid: string | null }> {
  const r = await post('/internal/rally/start', { match, seats }, 20_000);
  if (r?.ok) return { entries: r.body['entries'] as RosterEntry[] };
  if (!r) for (const s of seats) void endArenaMatch(match, s.uid, 'void');
  return { refused: r ? refusalOf(r.body) : UNREACHABLE, uid: (r?.body['uid'] as string | undefined) ?? null };
}

const CAPS_MS = 10_000;
let caps: { at: number; value: Record<FieldRoomPlace, number> } = { at: 0, value: { arena: FIELD_ROOMS_DEFAULT, rally: FIELD_ROOMS_DEFAULT } };

/** 최대 방 수 — 관리자가 바꾸면 10초 안에 따라온다. 못 닿으면 앞의 값을 쓴다 */
export async function arenaCaps(): Promise<Record<FieldRoomPlace, number>> {
  if (Date.now() - caps.at < CAPS_MS) return caps.value;
  try {
    const res = await fetch(`${SERVER_API_URL}/internal/arena/caps`, { headers: { 'x-internal-secret': INTERNAL_API_SECRET }, signal: AbortSignal.timeout(3_000) });
    if (res.ok) caps.value = (await res.json()) as Record<FieldRoomPlace, number>;
  } catch { /* 앞의 값 */ }
  caps.at = Date.now();
  return caps.value;
}
