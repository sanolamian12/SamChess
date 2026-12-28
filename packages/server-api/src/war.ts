/**
 * 선전포고 = 야전 (2026-10-28, GDD §8.8 단계 4 · 2026-12-01 부대 통합 4단계 ③. 걸음 · 만료 · 걸 수 있는가는 `@samchess/meta`의 `war.ts`).
 *
 *  · 목록(`GET /war/targets`) — 접속 중 · 전투 중 아님 · 열린 선전포고 없음 중 전투력이 가까운 다섯. 최근에 건 사람은 흐리게.
 *  · 걸기(`POST /war/declare`) — 상대만 받는다(내 공격대로 선다). 서버가 그 순간의 접속 · 전투 중 · 쿨다운 · 출전 조건을 보고
 *    **두 사람을 잠근 채**(`pg_advisory_xact_lock`) 한 줄을 넣는다 — 둘이 동시에 같은 도시에 걸어도 하나만 선다.
 *  · 전하기 — 받는 쪽의 접속 핑(`POST /presence`)이 열린 선전포고를 싣고, 전투 중이 아니면 그 순간을 `delivered_at`으로 적는다.
 *    건 쪽의 기다림 2분은 건 순간부터다(기획자 2026-12-01). 걸려 있는 동안 두 화면은 5초마다 `GET /war/:id`로 묻는다.
 *  · 수락 · 거절(`/war/:id/reply`, 받은 쪽 — 그 순간의 공격대로 선다) · 취소(`/war/:id/cancel`, 건 쪽) — 걸음이 맞을 때만.
 *  · 방 열기(`POST /internal/war/:id/open`) — 대전 서버(`BattleRoom`)가 방을 만들며 부른다. **두 명단 · 배치를 여기서 낸다** —
 *    방이 열리는 시각으로(부상 · 태학 개량 · 컬렉션), 서버의 계정에서. 클라이언트가 보낸 편성은 이 방에서 안 쓴다.
 *
 * 만료는 적지 않는다 — 읽을 때 `warStatusAt`이 낸다. 시각은 이 프로세스의 시계 하나로 적고 읽는다(DB의 `now()`와 섞지 않는다).
 */
import type { PoolClient } from 'pg';
import {
  FIELD_LIST_LIMIT, PRESENCE_ONLINE_MS, SEAT_HOLD_MS, WAR_ANSWER_MS, WAR_JOIN_MS, declareGate, fieldTargets, isPresent, isWarOpen, migrateProfile, viewWar,
  warAnswerGate, warAttackView, warCooldownSec, warEnlist, warStatusAt,
} from '@samchess/meta';
import type {
  FieldCandidate, FieldTarget, PlayerProfile, WarCity, WarRecord, WarSquadView, WarStatus, TutorialId, WarView, ReasonParams,
} from '@samchess/meta';
import type { RosterEntry, UnitId, Vec2 } from '@samchess/rules';
import { withCheckout } from './checkout.ts';
import { takeNearest } from './attackPower.ts';
import { pool } from './db.ts';
import { BEGIN } from './dbOptions.ts';
import { getProfile } from './profileStore.ts';
import { maintenanceNotice } from './maintenance.ts';
import { deliverStipendGold } from './stipendMail.ts';
import { deliverSiegeHeld } from './siegeHeldMail.ts';
import { deliverPassHeld } from './passHeld.ts';
import { deliverPassClose } from './passCloseMail.ts';

export type WarAction<T> =
  | ({ ok: true } & T)
  | { ok: false; status: 400 | 404 | 409; reason: string; code?: string; params?: ReasonParams };

interface WarRow {
  id: string;
  attacker: string;
  defender: string;
  status: WarStatus;
  data: { attacker: WarCity; defender: WarCity; attackerSquad: WarSquadView; defenderSquad: WarSquadView | null };
  created_at: Date;
  delivered_at: Date | null;
  accepted_at: Date | null;
  ended_at: Date | null;
}

const ms = (d: Date | null): number | null => (d ? d.getTime() : null);

const toRecord = (r: WarRow): WarRecord => ({
  id: r.id, status: r.status,
  attacker: r.data.attacker, defender: r.data.defender, attackerSquad: r.data.attackerSquad, defenderSquad: r.data.defenderSquad,
  createdAt: r.created_at.getTime(), deliveredAt: ms(r.delivered_at),
  acceptedAt: ms(r.accepted_at), endedAt: ms(r.ended_at),
});

const fail = (status: 400 | 404 | 409, code: string, reason: string, params?: ReasonParams) =>
  ({ ok: false as const, status, code, reason, ...(params ? { params } : {}) });

/** 한 트랜잭션 — 잠근 두 사람의 열린 선전포고를 보고 쓰는 동안 남이 끼지 못한다 */
async function inTx<T>(uids: readonly string[], fn: (tx: PoolClient) => Promise<T>): Promise<T> {
  return withCheckout(() => pool.connect(), '선전포고 트랜잭션', async (tx) => {
    await tx.query(BEGIN);
    try {
      for (const u of [...new Set(uids)].sort()) await tx.query('select pg_advisory_xact_lock(hashtext($1))', [`war:${u}`]);
      const out = await fn(tx);
      await tx.query('commit');
      return out;
    } catch (e) {
      await tx.query('rollback').catch(() => {});
      throw e;
    }
  });
}

/** 그 사람이 걸었거나 받은, 아직 열린 선전포고 — 한 사람에 하나뿐이다 */
async function openWarOf(q: PoolClient | typeof pool, uid: string, nowMs: number): Promise<WarRecord | null> {
  const r = await q.query<WarRow>(
    `select * from wars where (attacker = $1 or defender = $1) and status in ('sent', 'delivered', 'accepted')
      order by created_at desc limit 5`, [uid]);
  return r.rows.map(toRecord).find((w) => isWarOpen(warStatusAt(w, nowMs))) ?? null;
}

async function warById(q: PoolClient | typeof pool, id: string): Promise<WarRecord | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const r = await q.query<WarRow>('select * from wars where id = $1', [id]);
  return r.rows[0] ? toRecord(r.rows[0]) : null;
}

/** 걸음을 옮겨 적는다 — 시각 칸은 이름으로 고른다 */
async function writeStatus(
  tx: PoolClient, id: string, status: WarStatus, at: 'delivered_at' | 'accepted_at' | 'ended_at', nowMs: number,
  data?: WarRow['data'],
): Promise<void> {
  await tx.query(
    `update wars set status = $2, ${at} = $3${data ? ', data = $4' : ''} where id = $1`,
    data ? [id, status, new Date(nowMs), JSON.stringify(data)] : [id, status, new Date(nowMs)],
  );
}

/** 남의 계정은 되쓰지 않고 읽기만 한다(도시 목록과 같은 결) */
async function peekProfile(q: PoolClient | typeof pool, uid: string): Promise<PlayerProfile | null> {
  const r = await q.query<{ data: unknown }>('select data from profiles where uid = $1', [uid]);
  return r.rows[0] ? migrateProfile(r.rows[0].data) : null;
}

async function presenceOf(q: PoolClient | typeof pool, uid: string, nowMs: number): Promise<{ online: boolean; busy: boolean }> {
  const r = await q.query<{ last_seen_at: Date; busy: boolean }>('select last_seen_at, busy from presence where uid = $1', [uid]);
  const row = r.rows[0];
  const online = isPresent(row ? row.last_seen_at.getTime() : null, nowMs);
  return { online, busy: online && Boolean(row?.busy) };
}

const cityOf = (uid: string, p: PlayerProfile): WarCity => ({ uid, cityName: p.cityName, cityLevel: Math.floor(p.cityLevel) });

// ═══════════════════════════════════════════════════════════════

/**
 * 접속 핑 — 시각을 서버 시계로 적고, **열린 선전포고를 돌려준다.** 받는 쪽이고 전투 중이 아니면 이 순간이 「화면에 뜬 순간」이다.
 * 실패해도 게임은 돈다(핑이 빠진 것과 같다).
 */
export interface PingAnswer {
  war: WarView | null;
  seated: boolean;
  /** 다가오는 점검 — 남은 ms(2026-12-18, `maintenance.ts`). 화면이 위에 알리고, 점검 중 서버에 못 닿으면 「점검 중」을 띄운다 */
  maintenance: { startInMs: number; endInMs: number } | null;
}

export async function pingAction(uid: string, busy: boolean, tutorial: TutorialId | null = null): Promise<PingAnswer> {
  const nowMs = Date.now();
  try {
    // 튜토리얼 판(관리자 「전투」 화면, 2026-11-13) — 판이 바뀔 때만 시작 시각을 다시 찍는다(같은 판의 핑은 그대로 둔다)
    // 입장 자리(2026-12-18, `entry.ts`) — 앞 핑이 `SEAT_HOLD_MS` 안이면 자리를 지키고, 넘었으면 잃는다. 잃었으면 화면이 다시 묻는다(`POST /enter`)
    const r = await pool.query<{ seated: boolean }>(
      `insert into presence (uid, last_seen_at, busy, tutorial, tutorial_at)
         values ($1, $2::timestamptz, $3, $4::text, case when $4::text is null then null else $2::timestamptz end)
         on conflict (uid) do update set last_seen_at = excluded.last_seen_at, busy = excluded.busy, tutorial = excluded.tutorial,
           tutorial_at = case when excluded.tutorial is null then null
                              when presence.tutorial is distinct from excluded.tutorial then excluded.last_seen_at
                              else presence.tutorial_at end,
           seat_at = case when presence.last_seen_at > excluded.last_seen_at - make_interval(secs => $5) then presence.seat_at end
         returning seat_at is not null as seated`,
      [uid, new Date(nowMs), busy, tutorial, SEAT_HOLD_MS / 1000],
    );
    const seated = r.rows[0]?.seated ?? false;
    // 녹봉 매일 금화(2026-12-20, `stipendMail.ts`) — 그날 처음 본 순간 우편 한 통. 못 보내도 핑은 그대로(다음 핑이 다시 본다)
    await deliverStipendGold(uid, nowMs).catch((e: unknown) => console.warn('녹봉 우편 실패 — 다음 핑에', e instanceof Error ? e.message : e));
    // 막아 낸 판의 군량(2026-12-25, `siegeHeldMail.ts`) — 켜 둔 채 날이 바뀐 사람에게도 닿게 핑에서도 본다
    await deliverSiegeHeld(uid, nowMs);
    await deliverPassHeld(uid, nowMs);
    // 닫힌 시즌의 못 받은 유료 칸(2026-12-26, `passCloseMail.ts`)
    await deliverPassClose(uid, nowMs).catch((e: unknown) => console.warn('출정록 마무리 우편 실패 — 다음 핑에', e instanceof Error ? e.message : e));
    return { war: await deliveredWar(uid, busy, nowMs), seated, maintenance: maintenanceNotice(nowMs) };
  } catch (e) {
    console.warn('접속 핑 처리 실패 — 게임은 그대로', e instanceof Error ? e.message : e);
    // 못 셌으면 앉은 것으로 — 핑 실패로 사람을 줄에 세우지 않는다
    return { war: null, seated: true, maintenance: maintenanceNotice(nowMs) };
  }
}

/** 핑에 실어 보낼 선전포고 — 받은 쪽이면 이 순간이 「화면에 뜬 순간」이다 */
async function deliveredWar(uid: string, busy: boolean, nowMs: number): Promise<WarView | null> {
  const open = await openWarOf(pool, uid, nowMs);
  if (!open) return null;
  if (open.defender.uid === uid && warStatusAt(open, nowMs) === 'sent') {
    if (busy) return null;   // 전투 중에는 띄우지 않는다 — 끝나고 한도 안이면 그때 뜬다
    return inTx([open.attacker.uid, uid], async (tx) => {
      const again = await warById(tx, open.id);
      if (!again || warStatusAt(again, nowMs) !== 'sent') return again ? viewWar(again, uid, nowMs) : null;
      await writeStatus(tx, open.id, 'delivered', 'delivered_at', nowMs);
      return viewWar({ ...again, status: 'delivered', deliveredAt: nowMs }, uid, nowMs);
    });
  }
  return viewWar(open, uid, nowMs);
}

/**
 * **야전 목록** (2026-12-01) — 접속 중 · 전투 중 아님 · 열린 선전포고 없음 · 내가 아닌 사람 중 내 공격대 전투력에 가까운 다섯
 * (`fieldTargets`). 내가 최근에 건 사람은 흐리게(`cooldownSec`). [새로 고침]은 이것을 다시 부른다.
 *
 * **접속자 전원의 계정을 읽지 않는다** (2026-12-17) — `attack_power` 표로 가까운 차례를 세우고, 앞에서부터 `FIELD_STEP`명만 읽어
 * 다섯이 차면 멈춘다(모자랄 때만 더 — 끊는 수는 없다. 가까운 사람이 다 군량 부족이어도 더 먼 사람이 보여야 한다). 전투력 · 명단 · 응전할 수 있는가는 읽은 계정에서 지금 낸다(표는 차례만 정한다).
 */
export async function listFieldTargetsAction(uid: string): Promise<WarAction<{ myPower: number | null; rows: FieldTarget[] }>> {
  const nowMs = Date.now();
  const me = await getProfile(uid);
  if (!me) return fail(404, 'war.noProfile', 'no profile');
  const mine = warAttackView(me);
  if (!mine) return { ok: true, myPower: null, rows: [] };
  return { ok: true, myPower: mine.power, rows: await nearestTargets(pool, uid, mine.power, nowMs) };
}

/** 처음에 계정을 읽는 수 — 다섯을 채우는 데 대개 이 한 번이면 된다. 모자라면 두 배씩 더 읽는다(`takeNearest`) */
const FIELD_STEP = 15;

/** 목록의 줄들 — 확인 도구가 같은 길을 지나도록 연결을 인자로 받는다 */
export async function nearestTargets(q: PoolClient | typeof pool, uid: string, myPower: number, nowMs: number): Promise<FieldTarget[]> {
  const near = await q.query<{ uid: string }>(
    `select s.uid from presence s join attack_power a on a.uid = s.uid
      where s.last_seen_at > $1 and not s.busy and s.uid <> $2
      order by abs(a.power - $3::int), s.uid`, [new Date(nowMs - PRESENCE_ONLINE_MS), uid, myPower]);
  const cands = await takeNearest(near.rows.map((r) => r.uid), FIELD_LIST_LIMIT, FIELD_STEP, (uids) => readyCandidates(q, uid, uids, nowMs));
  return fieldTargets(myPower, cands, nowMs);
}

/** 이 사람들 중 지금 선전포고를 받을 수 있는 사람 — `uids`의 차례는 안 지킨다(세우는 것은 `fieldTargets`) */
async function readyCandidates(q: PoolClient | typeof pool, uid: string, uids: readonly string[], nowMs: number): Promise<FieldCandidate[]> {
  const r = await q.query<{ uid: string; data: unknown }>('select uid, data from profiles where uid = any($1)', [uids]);
  // 열린 선전포고가 있는 사람(누구에게 걸었든 받았든)은 빠진다 — 이미 다른 판을 기다리는 중이다
  const open = await q.query<WarRow>(
    `select * from wars where (attacker = any($1) or defender = any($1)) and status in ('sent', 'delivered', 'accepted')
      and created_at > $2`, [uids, new Date(nowMs - WAR_ANSWER_MS - WAR_JOIN_MS)]);
  const engaged = new Set<string>();
  for (const w of open.rows.map(toRecord)) {
    if (isWarOpen(warStatusAt(w, nowMs))) { engaged.add(w.attacker.uid); engaged.add(w.defender.uid); }
  }
  // 내가 이 사람들에게 건 마지막 선전포고 — 쿨다운
  const mineRows = await q.query<WarRow>(
    `select distinct on (defender) * from wars where attacker = $1 and defender = any($2) order by defender, created_at desc`, [uid, uids]);
  const last = new Map(mineRows.rows.map((w) => [w.defender, toRecord(w)]));
  return r.rows
    .filter((x) => !engaged.has(x.uid))
    .map((x) => ({ uid: x.uid, profile: migrateProfile(x.data), lastWar: last.get(x.uid) ?? null }))
    .filter((c): c is FieldCandidate => c.profile !== null)
    // 지금 응전할 수 없는 사람(AI 대전이 남음 · 도적떼와 싸우는 중 · 군량 부족 …)은 띄우지 않는다(2026-12-08 기획자)
    .filter((c) => { const v = warAttackView(c.profile); return v !== null && warAnswerGate(c.profile, v.entries.length, v.entries.map((e) => e.officer)).ok; });
}

/** 선전포고를 건다 — 보내는 것은 「누구에게」뿐이다. 내 공격대로 선다 */
export async function declareWarAction(uid: string, defenderId: string): Promise<WarAction<{ war: WarView }>> {
  if (defenderId === uid) return fail(400, 'siege.self', '내 도시에는 걸 수 없다');
  const nowMs = Date.now();
  const me = await getProfile(uid);   // 내 계정은 정산까지 거친 값(군량)
  if (!me) return fail(404, 'war.noProfile', 'no profile');
  return inTx([uid, defenderId], async (tx) => {
    const them = await peekProfile(tx, defenderId);
    if (!them) return fail(404, 'siege.noTarget', '그 도시가 없다');
    const presence = await presenceOf(tx, defenderId, nowMs);
    const last = await tx.query<WarRow>(
      'select * from wars where attacker = $1 and defender = $2 order by created_at desc limit 1', [uid, defenderId]);
    const lastRec = last.rows[0] ? toRecord(last.rows[0]) : null;
    const squad = warAttackView(me);
    if (!squad) return fail(400, 'war.badSquad', '공격대가 성립하지 않는다');
    const theirs = warAttackView(them);
    const gate = declareGate({
      attacker: me, size: squad.entries.length, officers: squad.entries.map((e) => e.officer),
      defenderOnline: presence.online, defenderBusy: presence.busy, defenderHasSquad: theirs !== null,
      // 응전할 수 없는 사람에게는 걸지 못한다 — 목록에서 빠졌어도 그새 바뀌었을 수 있다(2026-12-08 기획자)
      defenderReady: theirs !== null && warAnswerGate(them, theirs.entries.length, theirs.entries.map((e) => e.officer)).ok,
      attackerOpen: (await openWarOf(tx, uid, nowMs)) !== null,
      defenderOpen: (await openWarOf(tx, defenderId, nowMs)) !== null,
      cooldownSec: lastRec && !isWarOpen(warStatusAt(lastRec, nowMs)) ? warCooldownSec(lastRec, nowMs) : null,
      nowMs,
    });
    if (!gate.ok) return fail(409, gate.code ?? 'war.rejected', gate.reason, gate.params);
    const data: WarRow['data'] = { attacker: cityOf(uid, me), defender: cityOf(defenderId, them), attackerSquad: squad, defenderSquad: null };
    const r = await tx.query<WarRow>(
      `insert into wars (attacker, defender, status, data, created_at) values ($1, $2, 'sent', $3, $4) returning *`,
      [uid, defenderId, JSON.stringify(data), new Date(nowMs)]);
    return { ok: true as const, war: viewWar(toRecord(r.rows[0]!), uid, nowMs) };
  });
}

/** 한 장 — 건 사람 · 받은 사람만 본다 */
export async function getWarAction(uid: string, id: string): Promise<WarAction<{ war: WarView }>> {
  const w = await warById(pool, id);
  if (!w || (w.attacker.uid !== uid && w.defender.uid !== uid)) return fail(404, 'war.notFound', '그 선전포고가 없다');
  return { ok: true, war: viewWar(w, uid, Date.now()) };
}

/** 받은 쪽 — [수락](`true`, 그 순간의 내 공격대로 선다) 또는 [거절](`false`). 상대 화면에 뜬 뒤에만 */
export async function replyWarAction(uid: string, id: string, accept: boolean): Promise<WarAction<{ war: WarView }>> {
  const nowMs = Date.now();
  const me = accept ? await getProfile(uid) : null;
  const w0 = await warById(pool, id);
  if (!w0 || w0.defender.uid !== uid) return fail(404, 'war.notFound', '그 선전포고가 없다');
  return inTx([w0.attacker.uid, uid], async (tx) => {
    const w = (await warById(tx, id))!;
    if (warStatusAt(w, nowMs) !== 'delivered') return fail(409, 'war.stale', '이미 끝났거나 답한 선전포고다');
    if (!accept) {
      await writeStatus(tx, id, 'declined', 'ended_at', nowMs);
      return { ok: true as const, war: viewWar({ ...w, status: 'declined', endedAt: nowMs }, uid, nowMs) };
    }
    if (!me) return fail(404, 'war.noProfile', 'no profile');
    const squad = warAttackView(me);
    if (!squad) return fail(400, 'war.badSquad', '공격대가 성립하지 않는다');
    // 응전의 문 — 도적떼가 출몰만 했으면 통과한다(화면이 한 번 더 물었다). 출정 목록 · 선전포고와 같은 것(2026-12-08)
    const ready = warAnswerGate(me, squad.entries.length, squad.entries.map((e) => e.officer));
    if (!ready.ok) return fail(409, ready.code ?? 'war.rejected', ready.reason, ready.params);
    const data: WarRow['data'] = { attacker: w.attacker, defender: w.defender, attackerSquad: w.attackerSquad, defenderSquad: squad };
    await writeStatus(tx, id, 'accepted', 'accepted_at', nowMs, data);
    return { ok: true as const, war: viewWar({ ...w, status: 'accepted', acceptedAt: nowMs, defenderSquad: squad }, uid, nowMs) };
  });
}

/** 건 쪽 — 기다리다 [취소] (수락되기 전까지). 화면을 떠날 때도 부른다 */
export async function cancelWarAction(uid: string, id: string): Promise<WarAction<{ war: WarView }>> {
  const nowMs = Date.now();
  const w0 = await warById(pool, id);
  if (!w0 || w0.attacker.uid !== uid) return fail(404, 'war.notFound', '그 선전포고가 없다');
  return inTx([uid, w0.defender.uid], async (tx) => {
    const w = (await warById(tx, id))!;
    const status = warStatusAt(w, nowMs);
    if (status !== 'sent' && status !== 'delivered') return fail(409, 'war.stale', '이미 끝났거나 수락된 선전포고다');
    await writeStatus(tx, id, 'cancelled', 'ended_at', nowMs);
    return { ok: true as const, war: viewWar({ ...w, status: 'cancelled', endedAt: nowMs }, uid, nowMs) };
  });
}

/** 대전 방이 받는 것 — `packages/server`의 `Enlist`와 같은 모양(서로 import하지 않으므로 여기 다시 적는다) */
export interface WarEnlist {
  playerId: string;
  entries: RosterEntry[];
  squadName: string | null;
  squadId: string | null;
  power: number;
  deploy: { unit: UnitId; pos: Vec2 }[] | null;
}

/**
 * 방을 연다 — **내부 전용.** 수락된 선전포고를 `started`로 옮기고 두 명단을 낸다. 건 쪽이 남군(P1), 받은 쪽이 북군(P2).
 * 부대가 그새 성립하지 않으면 끝낸다(`expired`) — 방을 안 연다.
 */
export async function openWarRoomAction(id: string): Promise<WarAction<{ P1: WarEnlist; P2: WarEnlist }>> {
  const nowMs = Date.now();
  const w0 = await warById(pool, id);
  if (!w0) return fail(404, 'war.notFound', '그 선전포고가 없다');
  const [a, d] = await Promise.all([getProfile(w0.attacker.uid), getProfile(w0.defender.uid)]);
  return inTx([w0.attacker.uid, w0.defender.uid], async (tx) => {
    const w = (await warById(tx, id))!;
    if (warStatusAt(w, nowMs) !== 'accepted' || !w.defenderSquad) return fail(409, 'war.stale', '열 수 있는 선전포고가 아니다');
    const p1 = a && warEnlist(a, w.attackerSquad.squadId, 'P1', nowMs);
    const p2 = d && warEnlist(d, w.defenderSquad.squadId, 'P2', nowMs);
    if (!p1 || !p2) {
      await writeStatus(tx, id, 'expired', 'ended_at', nowMs);
      return fail(409, 'war.badSquad', '부대가 그새 성립하지 않는다');
    }
    await writeStatus(tx, id, 'started', 'ended_at', nowMs);
    return { ok: true as const, P1: { playerId: w.attacker.uid, squadId: w.attackerSquad.squadId, ...p1 }, P2: { playerId: w.defender.uid, squadId: w.defenderSquad.squadId, ...p2 } };
  });
}
