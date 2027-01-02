/**
 * 관리자 API의 DB 접근 — 계정 검색 · 계정 읽기 · 감사 로그와 함께 쓰기 · 전체 집계.
 *
 * 읽기는 **저장하지 않는다.** 게임의 `getProfile()`은 읽으면서 군량 정산 · 도적떼 출몰을
 * 되쓰지만, 관리자가 들여다본 것만으로 계정이 바뀌면 안 된다 — 정산은 메모리에서만 해서
 * 「지금 들어오면 보일 값」을 보여 준다(도적떼는 출몰시키지 않는다).
 */
import { withCheckout } from '../checkout.ts';
import { pool } from '../db.ts';
import type { PoolClient } from 'pg';
import { seasonItemsOf } from '@samchess/data';
import { CityNameTakenError, mutateProfile, syncAtServer } from '../profileStore.ts';
import {
  ERA_ROSTERS, PASS_POINTS, PASS_SLOTS, SEASON_TUNING, gameDay, nextSeason, passReached, passRewardOf, passSlotPoints, seasonAt, seasonById,
} from '@samchess/meta';
import type { FieldRoomPlace, Season } from '@samchess/meta';
import { FIELD_ROOMS_DEFAULT, validRoomCap } from '@samchess/meta';
import { roomCapKey } from '../arena.ts';
import { isFighting, joinFights, readFights } from '../fightLog.ts';
import { keepRecords } from '../erasedRecords.ts';
import { grantsOfAccount } from '../grants.ts';
import { defenseSummary } from '../defense.ts';
import { deleteMaintenance, insertMaintenance, refreshOutages } from '../maintenance.ts';
import {
  ADMIN_ROLES, MAIL_TTL_MS, adminPlayStatus, aiAbandonAt, poolCap, defenseResultOf, applyForceRenameCity, changedProfileFields, forceRenameMail, normalizeCityName, csCheck, csDayStartMs, csUsageFromAudit, hasPermission, injuryHealsAt, injuryPenaltyOf, isGrantCapped,
  isInjured, migrateProfile, raidAutoSurrenderAt, MAINTENANCE_LEAD_MS, roleForbiddenMessage, BUILD_CITY_LEVEL, upgradeChecklist, battleWinsOf, farmMode, farmRate, grainPerHour, reclaimEndsAt, stipendDaysLeft, stipendUntil, GAME_DAY_TZ,
} from '@samchess/meta';
import type { Adjustment, CsUsage, DefenseResult, MailDraft, MailReward, MailText, PlayerProfile } from '@samchess/meta';
import { replayable } from '@samchess/rules';
import type {
  AdminAnomaly, AdminAuditAction, AdminDefenseResponse, AdminPaymentRow, AdminPassStatus, AdminPayments, AdminSeason, AdminSeasonResponse, AdminStipendStatus, PayProviderId, ProductKind, AdminMaintenanceList, AdminMaintenanceRow, MaintenanceResponse, AdminDefenseRow, AdminGrantCheck, AdminLedgerRow, AdminMarketUnit, AdminMail, AdminRole, AnomalyKind, AnomalyListResponse, AnomalyStatus, LedgerScope, DefenseSide, AdminUser, AuditRole, AuditRow, CsLimitError, MailAudience, RoleForbiddenError, MailStatus, Stats, Trend, UserDetail, UserRow,
} from './types.ts';

/** 시험 계정 — 스모크 · 확인 도구가 만드는 주소. 목록에서 가려 보이게 표시만 한다 */
export const isTestEmail = (email: string | null): boolean => !!email && email.endsWith('@samchess.test');

/** 서버 시계로 정산한 「지금 값」 — 게임이 쓰는 정산과 같은 함수(`syncAtServer`)다. 도적떼는 출몰시키지 않는다 */
export function synced(raw: unknown, now: number): PlayerProfile | null {
  const migrated = migrateProfile(raw);
  return migrated ? syncAtServer(migrated, now) : null;
}

// ── 검색 ──────────────────────────────────────────────────────

/** 정렬 칸 — 화면의 이름 → SQL. **이 표 밖의 값은 SQL에 닿지 않는다**(라우트가 이 키로만 거른다) */
export const USER_SORTS = {
  created: 'u.created_at',
  lastSignIn: 'u.last_sign_in_at',
  updated: 'p.updated_at',
  level: `(p.data->>'cityLevel')::int`,
  gold: `(p.data->>'gold')::int`,
} as const;
export type UserSort = keyof typeof USER_SORTS;

/** 휴면 — 마지막 로그인이 이보다 오래됐거나 없다 */
export const DORMANT_DAYS = 30;

export interface UserSearch {
  q: string;
  includeTest: boolean;
  /** `banned` 지금 정지 중 · `noCity` 도시를 안 만듦 · `dormant` 30일 넘게 로그인 안 함 */
  filter?: 'banned' | 'noCity' | 'dormant';
  sort: UserSort;
  dir: 'asc' | 'desc';
  limit: number;
  offset: number;
}

/** `ilike`의 `%` · `_` · `\`를 글자로 — 검색어에 섞여도 와일드카드가 되지 않게 */
const likeEscape = (s: string): string => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/**
 * 이메일 · 도시 이름 일부 · uid로 찾는다. 빈 검색어면 전부. 정렬 · 거르기 · 쪽(offset)을 받고, **거른 전체 수**를 함께 준다.
 *
 * **`auth.users`를 기준으로 붙인다** — 가입만 하고 도시를 안 만든 계정도 보여야 한다
 * (가입 오프닝 중에 멈춘 사람 문의). `auth` 스키마는 직접 연결(postgres 역할)로만 읽힌다.
 * 정렬 값이 없는 줄(도시 없음 · 로그인 없음)은 방향과 상관없이 뒤로 보낸다.
 */
/** 검색 · 거르기 조건 — 목록과 「끝을 넘긴 쪽」의 전체 수 세기가 함께 쓴다. 자리 인자는 $1 검색어 · $2 그 글자 처리 ·
 * $3 시험 계정 포함 · $4 거르기 · $5 휴면 일수 */
const USER_WHERE = `
      where ($1 = '' or u.email ilike '%' || $2 || '%' or p.data->>'cityName' ilike '%' || $2 || '%' or u.id::text = $1)
        and ($3 or u.email is null or u.email not like '%@samchess.test')
        and ($4::text is null
             or ($4 = 'banned' and u.banned_until > now())
             or ($4 = 'noCity' and p.uid is null)
             or ($4 = 'dormant' and (u.last_sign_in_at is null or u.last_sign_in_at < now() - make_interval(days => $5::int))))`;

export async function searchUsers(s: UserSearch): Promise<{ rows: UserRow[]; total: number }> {
  const term = s.q.trim();
  const where = [term, likeEscape(term), s.includeTest, s.filter ?? null, DORMANT_DAYS];
  const order = `${USER_SORTS[s.sort]} ${s.dir === 'asc' ? 'asc' : 'desc'} nulls last, u.created_at desc`;
  const r = await pool.query<{
    uid: string; email: string | null; created_at: Date; last_sign_in_at: Date | null; banned_until: Date | null;
    city_name: string | null; city_level: number | null; gold: number | null; updated_at: Date | null; total: string;
  }>(
    `select u.id as uid, u.email, u.created_at, u.last_sign_in_at, u.banned_until,
            p.data->>'cityName' as city_name, (p.data->>'cityLevel')::int as city_level,
            (p.data->>'gold')::int as gold, p.updated_at, count(*) over () as total
       from auth.users u
       left join profiles p on p.uid = u.id
      ${USER_WHERE}
      order by ${order}
      limit $6 offset $7`,
    [...where, s.limit, s.offset],
  );
  // 전체 수는 줄마다 실려 오므로(`count(*) over ()`) 끝을 넘긴 쪽에는 없다 — 그때만 따로 센다
  let total = Number(r.rows[0]?.total ?? 0);
  if (r.rows.length === 0 && s.offset > 0) {
    const c = await pool.query<{ total: string }>(
      `select count(*) as total from auth.users u left join profiles p on p.uid = u.id ${USER_WHERE}`, where);
    total = Number(c.rows[0]!.total);
  }
  return {
    total,
    rows: r.rows.map((row) => ({
      uid: row.uid,
      email: row.email,
      createdAt: row.created_at.toISOString(),
      lastSignInAt: row.last_sign_in_at?.toISOString() ?? null,
      bannedUntil: row.banned_until?.toISOString() ?? null,
      isTest: isTestEmail(row.email),
      cityName: row.city_name,
      cityLevel: row.city_level,
      gold: row.gold,
      updatedAt: row.updated_at?.toISOString() ?? null,
    })),
  };
}

// ── 계정 하나 ─────────────────────────────────────────────────

export async function readUser(uid: string): Promise<UserDetail | null> {
  const r = await pool.query<{
    uid: string; email: string | null; created_at: Date; last_sign_in_at: Date | null; banned_until: Date | null;
    ban_reason: string | null; data: unknown; updated_at: Date | null;
  }>(
    `select u.id as uid, u.email, u.created_at, u.last_sign_in_at, u.banned_until,
            u.raw_app_meta_data->'ban'->>'reason' as ban_reason, p.data, p.updated_at
       from auth.users u left join profiles p on p.uid = u.id
      where u.id = $1`,
    [uid],
  );
  const row = r.rows[0];
  if (!row) return null;
  const now = Date.now();
  // 싸우는 중이면 낸 의도는 따로 있다(`fight_log`) — 안 붙이면 방치 정산의 전과 · 부상이 게임과 다르게 보인다
  const fights = isFighting(row.data) ? (await readFights(pool, [uid])).get(uid) ?? [] : [];
  const profile = row.data ? synced(joinFights(row.data, fights), now) : null;
  const snaps = await pool.query<{ squad_name: string; power: number; updated_at: Date }>(
    'select squad_name, power, updated_at from defenses where uid = $1', [uid]);
  return {
    uid: row.uid,
    email: row.email,
    createdAt: row.created_at.toISOString(),
    lastSignInAt: row.last_sign_in_at?.toISOString() ?? null,
    bannedUntil: row.banned_until?.toISOString() ?? null,
    banReason: row.banned_until && row.banned_until > new Date() ? row.ban_reason : null,
    isTest: isTestEmail(row.email),
    profileUpdatedAt: row.updated_at?.toISOString() ?? null,
    profile,
    injuries: Object.entries(profile?.roster ?? {})
      .filter(([, inst]) => isInjured(inst, now))
      .map(([officer, inst]) => ({ officer, healsAt: injuryHealsAt(inst), healing: inst.healingAt !== undefined, penalty: injuryPenaltyOf(inst) })),
    autoResolveAt: { aiBattle: profile ? aiAbandonAt(profile) : null, raid: profile ? raidAutoSurrenderAt(profile) : null },
    poolCap: profile ? poolCap(profile) : null,
    play: profile ? adminPlayStatus(profile) : null,
    defenseSnapshots: snaps.rows.map((x) => ({ squadName: x.squad_name, power: x.power, updatedAt: x.updated_at.toISOString() })),
    // 수성에 성공한 판 — 게임 병영과 같은 함수(2026-11-20 부대 전적)
    held: (await defenseSummary(uid)).held,
    // 누적 승리 — 증축 조건과 같은 함수(2026-11-23, AI 대전 결과 등록이 올린다)
    battleWins: profile ? battleWinsOf(profile) : 0,
    // 누적 결제 — 결제 주문 표에서(2026-12-20). 확정 · 환불 뺀 합, AUD는 주문에 적어 둔 결제 시점 금액의 합(2026-12-20 결정 22 — 그전 KRW), 시험 결제는 합에서 뺀다
    payments: await readPayments(uid),
    stipend: profile ? stipendStatus(profile, now) : null,
    pass: profile ? passStatus(profile, now) : null,
    city: profile ? { upgrade: upgradeChecklist(profile), buildCityLevel: BUILD_CITY_LEVEL } : null,
  };
}

// ── 녹봉 · 개간기 · 스타트업 패키지 (2026-12-20, 수익 모델 ④⑤) — 게임과 같은 함수(meta `stipend.ts` · `grainPerHour`) ──

function stipendStatus(p: PlayerProfile, now: number): AdminStipendStatus {
  return {
    farmMode: farmMode(p, now),
    grainPerHour: grainPerHour(p, now),
    farmRate: farmRate(p),
    joinedAt: p.joinedAt ?? null,
    reclaimEndsAt: reclaimEndsAt(p),
    until: stipendUntil(p),
    daysLeft: stipendDaysLeft(p, now),
    passes: p.stipend?.passes ?? 0,
    goldDay: p.stipend?.goldDay ?? null,
    refillMonth: p.refillMonth ?? null,
    packs: { ...(p.packs ?? {}) },
  };
}

// ── 시즌 패스 「출정록」 (2026-12-26, 수익 모델 ⑥) ─────────────

function passStatus(p: PlayerProfile, now: number): AdminPassStatus {
  const pass = p.pass;
  const season = pass ? seasonById(pass.season) : null;
  const today = pass?.day === gameDay(now);
  return {
    season: pass?.season ?? null,
    open: !!pass && seasonAt(now)?.id === pass.season,
    points: pass?.points ?? 0,
    reached: pass && season ? passReached(season, pass.points) : 0,
    free: pass?.free ?? [], paid: pass?.paid ?? [],
    boughtAt: pass?.boughtAt ?? null,
    dayPoints: pass && today ? pass.dayPoints : 0,
    dailyCap: PASS_POINTS.dailyCap,
    outfits: Object.values(p.skins?.owned ?? {}).reduce((n, list) => n + (list?.length ?? 0), 0),
  };
}

const adminSeason = (s: Season): AdminSeason => ({
  id: s.id, skin: s.skin, era: s.era, openAt: s.openAt, closeAt: s.closeAt, days: s.days, finale: s.finale, roster: ERA_ROSTERS[s.era],
  items: seasonItemsOf(s.edition).map((x) => x.id),
  slots: Array.from({ length: PASS_SLOTS }, (_, i) => ({
    points: passSlotPoints(s, i + 1), free: passRewardOf(s, i + 1, 'free'), paid: passRewardOf(s, i + 1, 'paid'),
  })),
});

/** 「시즌」 메뉴 — 지금 · 앞으로 셋. DB를 안 읽는다(시즌 표는 코드 상수) */
export function readSeasons(now: number): AdminSeasonResponse {
  const upcoming: AdminSeason[] = [];
  for (let at = now; upcoming.length < 3;) {
    const s = nextSeason(at);
    upcoming.push(adminSeason(s));
    at = s.openAt;
  }
  const current = seasonAt(now);
  return { now, current: current ? adminSeason(current) : null, upcoming, test: SEASON_TUNING.test !== null };
}

// ── 누적 결제 (2026-12-20) ────────────────────────────────────
//
// `payment_orders`(본체 `src/pay/`)를 읽기만 한다. 합 · 건수 · 마지막 결제는 **시험 결제를 뺀** 확정 주문(`granted` · `refunded`)에서,
// 표는 최근 50건 전부. 주문 표가 없는 DB(운영에서 `db:migrate:prod` 전)면 `null` — 화면이 「연동 전」을 띄운다.

const PAYMENT_ROWS = 50;

async function readPayments(uid: string): Promise<AdminPayments | null> {
  let rows;
  try {
    rows = (await pool.query<{
      order_id: string; created_at: Date; granted_at: Date | null; product_id: string; kind: ProductKind; gold: number; currency: string;
      amount: number; aud: number | null; fx_rate: number | null; provider: PayProviderId; provider_tx_id: string | null; status: AdminPaymentRow['status'];
      fail_code: string | null; refunded_at: Date | null; refunded_aud: number | null; test: boolean;
    }>(
      `select order_id, created_at, granted_at, product_id, kind, gold, currency, amount::float8 as amount, aud::float8 as aud, fx_rate, provider,
              provider_tx_id, status, fail_code, refunded_at, refunded_aud::float8 as refunded_aud, test
         from payment_orders where uid = $1 order by created_at desc`, [uid])).rows;
  } catch (e) {
    if ((e as { code?: string }).code === '42P01') return null;   // 표가 없다
    throw e;
  }
  const real = rows.filter((r) => !r.test && (r.status === 'granted' || r.status === 'refunded'));
  const kept = real.filter((r) => r.status === 'granted');
  const byCurrency = new Map<string, number>();
  for (const r of kept) byCurrency.set(r.currency, (byCurrency.get(r.currency) ?? 0) + r.amount);
  const last = real.reduce<Date | null>((m, r) => (r.granted_at && (!m || r.granted_at > m) ? r.granted_at : m), null);
  return {
    aud: kept.reduce((n, r) => n + (r.aud ?? 0), 0),
    byCurrency: [...byCurrency].map(([currency, amount]) => ({ currency, amount })),
    count: kept.length,
    lastAt: last?.toISOString() ?? null,
    refundedAud: real.reduce((n, r) => n + (r.refunded_aud ?? 0), 0),
    testCount: rows.filter((r) => r.test && (r.status === 'granted' || r.status === 'refunded')).length,
    recent: rows.slice(0, PAYMENT_ROWS).map((r) => ({
      orderId: r.order_id,
      createdAt: r.created_at.toISOString(),
      paidAt: r.granted_at?.toISOString() ?? null,
      pack: r.product_id,
      gold: r.gold,
      kind: r.kind,
      currency: r.currency,
      amount: r.amount,
      aud: r.aud,
      fxRate: r.fx_rate,
      provider: r.provider,
      providerTxId: r.provider_tx_id,
      status: r.status,
      failCode: r.fail_code,
      refundedAt: r.refunded_at?.toISOString() ?? null,
      refundedAud: r.refunded_aud,
      test: r.test,
    })),
  };
}

// ── 방어 · 공격 기록 (2026-10-31) ─────────────────────────────
//
// 게임의 방어 기록 화면(`../defense.ts`)과 같은 표 · 같은 결말 셈(`defenseResultOf`) · 같은 「다시 볼 수 있는가」(`replayable`).
// 읽기만 한다 — `seen_at`도 안 건드린다(관리자가 열었다고 방어자의 「안 본 판」 알림이 사라지면 안 된다).
// 공격 쪽(`attacker_id`)에는 색인이 없다 — 관리자가 한 계정을 열 때만 도는 쿼리라 두지 않았다.

/** 한 쪽 — 게임의 목록과 같은 수 */
export const DEFENSE_ADMIN_PAGE = 30;

export async function listDefenseLog(uid: string, side: DefenseSide, beforeId: number | null): Promise<AdminDefenseResponse> {
  const col = side === 'defender' ? 'l.defender_id' : 'l.attacker_id';
  const r = await pool.query<{
    id: string; at: Date; winner: 'P1' | 'P2' | null; reason: 'settled' | 'abandoned';
    defender_id: string; defender_city: string | null; attacker_id: string | null; attacker_city: string;
    attacker_power: number; defender_power: number; defender_squad: string; moves: number; siege_board: boolean;
    rules_version: string | null; seen_at: Date | null;
  }>(
    `select l.id, l.at, l.winner, l.reason, l.defender_id, p.data->>'cityName' as defender_city, l.attacker_id, l.attacker_city,
            l.attacker_power, l.defender_power, l.defender_squad, coalesce(jsonb_array_length(l.replay->'intents'), 0) as moves,
            l.replay->>'scenario' = 'siege' as siege_board, l.rules_version, l.seen_at
       from defense_log l left join profiles p on p.uid = l.defender_id
      where ${col} = $1 and ($2::bigint is null or l.id < $2)
      order by l.id desc
      limit ${DEFENSE_ADMIN_PAGE}`,
    [uid, beforeId],
  );
  const c = await pool.query<{ winner: 'P1' | 'P2' | null; reason: 'settled' | 'abandoned'; n: string }>(
    `select winner, reason, count(*) as n from defense_log l where ${col} = $1 group by 1, 2`, [uid]);
  const summary: Record<DefenseResult, number> = { held: 0, fell: 0, draw: 0, abandoned: 0 };
  for (const x of c.rows) summary[defenseResultOf(x.winner, x.reason)] += Number(x.n);
  return {
    summary,
    rows: r.rows.map((x): AdminDefenseRow => ({
      id: Number(x.id), at: x.at.toISOString(), result: defenseResultOf(x.winner, x.reason),
      defenderUid: x.defender_id, defenderCity: x.defender_city, attackerUid: x.attacker_id, attackerCity: x.attacker_city,
      attackerPower: x.attacker_power, defenderPower: x.defender_power, defenderSquad: x.defender_squad, moves: x.moves,
      siegeBoard: x.siege_board === true, replayable: replayable(x.rules_version), seen: x.seen_at !== null,
    })),
  };
}

// ── 감사 로그와 함께 쓰기 ─────────────────────────────────────

type Query = Pick<PoolClient, 'query'>;

/** 감사 로그 한 줄 — 쓰는 길 넷(조정 · 정리 / 정지 · 해제 / 우편 보내기 / 우편 회수)이 전부 여기를 지난다. 그때의 자격(`admin_role`)도 */
export async function insertAudit(
  tx: Query, admin: AdminUser,
  e: { targetUid: string | null; action: AdminAuditAction; params: object; reason: string; before: unknown; after: unknown },
): Promise<number> {
  const a = await tx.query<{ id: string }>(
    `insert into admin_audit_log (admin_uid, admin_email, admin_role, target_uid, action, params, reason, before, after)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
    [admin.uid, admin.email, admin.role, e.targetUid, e.action, JSON.stringify(e.params), e.reason,
      e.before === null ? null : JSON.stringify(e.before), e.after === null ? null : JSON.stringify(e.after)],
  );
  const id = Number(a.rows[0]!.id);
  if (e.targetUid) await linkAudit(tx, e.targetUid, id);
  return id;
}

/**
 * **감사 로그와 그 쓰기의 장부 줄 · 아이템 낱개를 잇는다** (2026-11-12, 지급 대조). 셋은 같은 트랜잭션이고 Postgres의 `now()`는 트랜잭션의
 * 시작 시각이라, 이 트랜잭션이 적은 줄은 `at = now()`로 정확히 골라진다. 장부는 요청이 한 일(`action`)만, 낱개는 관리자 지급으로 생긴 것만.
 */
async function linkAudit(tx: Query, uid: string, auditId: number): Promise<void> {
  const ref = `audit:${auditId}`;
  await tx.query(`update account_ledger set ref = $2 where uid = $1 and at = now() and phase = 'action' and ref is null`, [uid, ref]);
  await tx.query(`update market_items set ref = $2 where uid = $1 and got_at = now() and origin = 'admin' and ref is null`, [uid, ref]);
}

/** 거절 — `detail`은 응답 본문에 함께 싣는 것(`cs_limit`의 종류 · 상한 · 오늘 양) */
type Refusal = { ok: false; status: number; reason: string; detail?: object };

export type AuditedResult =
  | { ok: true; profile: PlayerProfile; auditId: number }
  | Refusal;

// ── CS 하루 합계 (2026-10-21c) ────────────────────────────────
//
// **따로 세는 표를 두지 않는다** — 감사 로그가 이미 정본이다. 오늘(UTC) 그 사람이 **CS 자격으로** 남긴 `adjust.*` · `mail.send`의
// 주는 양을 더한다(셈은 `csUsageFromAudit`). 관리자였던 시간에 준 것은 세지 않는다.
//
// **세기 전에 그 CS의 요청을 줄 세운다**(`pg_advisory_xact_lock`) — 안 잠그면 동시에 들어온 두 요청이 같은 「오늘 양」을 읽고 둘 다
// 통과한다. 잠금은 트랜잭션이 끝날 때 풀리고, 감사 로그 줄은 같은 트랜잭션에서 적히므로 다음 요청은 그 줄까지 보고 센다.
// 잠그는 순서는 언제나 「계정 행(있으면) → 이 잠금」이다(우편은 계정 행을 안 잡는다) — 서로 기다리며 멈추지 않는다.

async function csUsedToday(q: Query, adminUid: string, nowMs: number): Promise<CsUsage> {
  const r = await q.query<{ action: string; params: unknown }>(
    `select action, params from admin_audit_log
      where admin_uid = $1 and admin_role = 'cs' and at >= to_timestamp($2::double precision / 1000)
        and (action like 'adjust.%' or action = 'mail.send')`,
    [adminUid, csDayStartMs(nowMs)],
  );
  return csUsageFromAudit(r.rows);
}

/** 화면이 「오늘 남은 양」을 그리는 데 — 읽기만 한다(잠그지 않는다) */
export const readCsUsage = (admin: AdminUser): Promise<CsUsage> => csUsedToday(pool, admin.uid, Date.now());

/** 상한에 걸리는 역할이면 잠그고 세서 판정한다. 넘으면 거절, 아니면 `null` */
async function csGate(tx: Query, admin: AdminUser, grants: readonly Adjustment[]): Promise<Refusal | null> {
  if (!isGrantCapped(admin.role) || grants.length === 0) return null;
  await tx.query(`select pg_advisory_xact_lock(hashtext('admin-cs:' || $1::text))`, [admin.uid]);
  const r = csCheck(grants, await csUsedToday(tx, admin.uid, Date.now()));
  if (r.ok) return null;
  const { ok: _ok, ...rest } = r;
  return { ok: false, status: 403, reason: 'cs_limit', detail: rest satisfies Omit<CsLimitError, 'error'> };
}

/** `onWrite` 안에서 거절할 때 — 던져서 트랜잭션을 되돌리고 `mutateWithAudit`이 받아 거절로 바꾼다 */
class AuditRefused extends Error {
  readonly refusal: Refusal;
  constructor(refusal: Refusal) { super(refusal.reason); this.refusal = refusal; }
}

/**
 * 한 계정을 고치고 **같은 트랜잭션에서** 감사 로그를 적는다 — 게임의 모든 쓰기와 같은
 * `mutateProfile()`(행 잠금 · 되접기 · 서버 시계 정산)을 지나고, 로그는 그 `onWrite` 훅이 적는다.
 * 규칙이 거부하면(`fn`이 던지면) 아무것도 쓰지 않고 로그도 남지 않는다.
 *
 * `grants`는 이 조정이 주는 것 — CS면 로그를 적기 직전에 하루 합계를 잠근 채 세고(`csGate`), 넘으면 계정 쓰기까지 되돌린다.
 */
/** 감사 로그 한 줄의 내용. `inTx`는 같은 트랜잭션에서 함께 할 일(도시 이름의 알림 우편) — 돌려준 것은 `params`에 더해 적는다 */
interface AuditEntry {
  action: AdminAuditAction;
  params: object;
  reason: string;
  grants?: readonly Adjustment[];
  inTx?: (tx: Query, prev: PlayerProfile | null, next: PlayerProfile) => Promise<object>;
}

export async function mutateWithAudit(
  uid: string,
  admin: AdminUser,
  entry: AuditEntry,
  fn: (current: PlayerProfile, now: number) => PlayerProfile,
): Promise<AuditedResult> {
  try {
    return await mutateWithAuditTx(uid, admin, entry, fn);
  } catch (e) {
    if (e instanceof AuditRefused) return e.refusal;
    // 도시 이름이 다른 계정과 겹쳤다 — 게임의 `/city/rename`과 같은 고유 인덱스가 거절했고 트랜잭션은 되감겼다(우편 · 로그도 없다)
    if (e instanceof CityNameTakenError) return { ok: false, status: 409, reason: '다른 도시가 이미 쓰는 이름이다(대소문자 무시)' };
    throw e;
  }
}

async function mutateWithAuditTx(
  uid: string,
  admin: AdminUser,
  entry: AuditEntry,
  fn: (current: PlayerProfile, now: number) => PlayerProfile,
): Promise<AuditedResult> {
  const now = Date.now();
  let auditId = 0;
  const value = await mutateProfile<AuditedResult>(uid, (current) => {
    if (!current) return { next: null, value: { ok: false, status: 404, reason: '도시를 만든 계정이 아니다' } };
    try {
      const next = fn(current, now);
      return { next, value: { ok: true, profile: next, auditId: 0 } };
    } catch (e) {
      return { next: null, value: { ok: false, status: 400, reason: e instanceof Error ? e.message : 'invalid action' } };
    }
  }, {
    onWrite: async (tx, prev, next) => {
      const refused = await csGate(tx, admin, entry.grants ?? []);
      if (refused) throw new AuditRefused(refused);
      // 정산으로 바뀐 몫(군량 충전 등)도 diff에 섞인다 — 게임이 다음 읽기에 어차피 되쓸 값이라 그대로 둔다
      const before = migrateProfile(prev);
      const diff = before ? changedProfileFields(before, next) : { before: null, after: next };
      const extra = entry.inTx ? await entry.inTx(tx, before, next) : {};
      auditId = await insertAudit(tx, admin, {
        targetUid: uid, action: entry.action, params: { ...entry.params, ...extra }, reason: entry.reason, before: diff.before, after: diff.after,
      });
    },
  });
  return value.ok ? { ...value, auditId } : value;
}

// ── 도시 이름 강제 변경 (2026-10-22) ───────────────────────────

export type RenameResult =
  | { ok: true; profile: PlayerProfile; auditId: number; mailId: number }
  | Refusal;

/**
 * 이름을 바꾸고(3일 대기를 비운다) 같은 트랜잭션에서 알림 우편을 넣는다 — 규칙은 `meta`의 `applyForceRenameCity` · `forceRenameMail`.
 * 이름이 겹치면 고유 인덱스가 계정 쓰기에서 거절해 우편 · 로그도 남지 않는다(409). 우편은 보상이 없어 CS 상한과 무관하다.
 */
export async function forceRenameCity(uid: string, admin: AdminUser, name: string, reason: string): Promise<RenameResult> {
  let mailId = 0;
  const r = await mutateWithAudit(uid, admin, {
    action: 'city.rename', params: { name: normalizeCityName(name) }, reason,
    inTx: async (tx, prev, next) => {
      mailId = await insertMailTx(tx, admin, forceRenameMail(uid, prev?.cityName ?? '', next.cityName, reason));
      return { mailId };
    },
  }, (current) => applyForceRenameCity(current, name));
  return r.ok ? { ...r, mailId } : r;
}

// ── 계정 정지 ─────────────────────────────────────────────────
//
// 한 번에 걸 수 있는 가장 긴 정지(`BAN_DAYS_MAX`, 화면의 「영구」)는 `@samchess/meta`의 `admin.ts`에 있다 — 화면이 리터럴 타입으로 묶는다.

export type BanResult =
  | { ok: true; bannedUntil: string | null; auditId: number }
  | Refusal;

/**
 * 정지(`days`) · 해제(`null`). **`auth.users`를 직접 고치고 감사 로그를 같은 트랜잭션에서 적는다** — Supabase
 * Admin API(`ban_duration`)도 같은 칸(`banned_until`)을 쓰지만, 외부 호출과 DB 기록은 한 트랜잭션에 못 묶는다.
 * Supabase는 로그인 · 토큰 갱신 · `/auth/v1/user`마다 이 칸을 본다(정지 전 토큰도 바로 403 `user_banned`, 2026-10-20 실측).
 *
 * 사유는 `app_metadata.ban.reason`에 둔다 — 게임 API가 403 응답에 실어 게임 화면이 보여 준다(`../ban.ts`).
 * 정지가 끝나면 Supabase가 알아서 풀어 주므로 그때 남는 `ban` 칸은 읽는 쪽이 `banned_until`로 거른다.
 */
export async function setBan(uid: string, admin: AdminUser, days: number | null, reason: string): Promise<BanResult> {
  // 꺼낸 연결의 끊김 리스너 · 끊긴 연결 버리기는 `withCheckout`이 한다(`mutateProfile`과 같은 도우미)
  return withCheckout(() => pool.connect(), '관리자 정지 트랜잭션', (client) => banTx(client, uid, admin, days, reason));
}

async function banTx(
  client: PoolClient, uid: string, admin: AdminUser, days: number | null, reason: string,
): Promise<BanResult> {
  try {
    await client.query('begin');
    // `shortens` — 지금 정지 중인데 새로 끝나는 시각(`now() + days`)이 지금 끝나는 시각보다 이르다. 같은 DB 시계로 잠근 행에서 본다
    const cur = await client.query<{ banned_until: Date | null; role: string | null; shortens: boolean | null }>(
      `select banned_until, raw_app_meta_data->>'role' as role,
              banned_until > now() and now() + make_interval(days => $2::int) < banned_until as shortens
         from auth.users where id = $1 for update`, [uid, days]);
    const row = cur.rows[0];
    const fail = async (status: number, why: string): Promise<BanResult> => {
      await client.query('rollback');
      return { ok: false, status, reason: why };
    };
    if (!row) return await fail(404, '없는 계정이다');
    const banned = !!row.banned_until && row.banned_until > new Date();
    if (days !== null) {
      if (uid === admin.uid) return await fail(400, '자기 계정은 정지할 수 없다');
      // 관리자 하나가 털리면 다른 관리자를 잠글 수 있게 되지 않게 — 역할을 먼저 거둔다(역할은 화면에서 못 바꾼다). CS도 같다
      if ((ADMIN_ROLES as readonly (string | null)[]).includes(row.role)) {
        return await fail(400, '관리자 · CS 계정은 정지할 수 없다 — 먼저 npm run admin:role로 역할을 거둔다');
      }
      // 끝나는 시각을 앞당기는 정지는 사실상 해제다 — 영구를 1일로 줄이지 못하게 unban 권한을 요구한다(본체 검토, 2026-10-21c)
      if (row.shortens && !hasPermission(admin.role, 'unban')) {
        await client.query('rollback');
        const detail: Omit<RoleForbiddenError, 'error'> = { need: 'unban', message: `지금 정지가 더 길다 — ${roleForbiddenMessage('unban')}` };
        return { ok: false, status: 403, reason: 'role_forbidden', detail };
      }
    } else if (!banned) {
      return await fail(400, '정지된 계정이 아니다');
    }

    const upd = await client.query<{ banned_until: Date | null }>(
      days !== null
        ? `update auth.users
              set banned_until = now() + make_interval(days => $2::int),
                  raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb)
                    || jsonb_build_object('ban', jsonb_build_object('reason', $3::text, 'at', now(), 'by', $4::text)),
                  updated_at = now()
            where id = $1 returning banned_until`
        : `update auth.users
              set banned_until = null, raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) - 'ban', updated_at = now()
            where id = $1 returning banned_until`,
      days !== null ? [uid, days, reason, admin.email] : [uid],
    );
    const until = upd.rows[0]!.banned_until?.toISOString() ?? null;
    const auditId = await insertAudit(client, admin, {
      targetUid: uid, action: days !== null ? 'ban' : 'unban', params: days !== null ? { days } : {}, reason,
      before: { bannedUntil: banned ? row.banned_until!.toISOString() : null }, after: { bannedUntil: until },
    });
    await client.query('commit');
    return { ok: true, bannedUntil: until, auditId };
  } catch (e) {
    await client.query('rollback').catch(() => {});
    throw e;
  }
}

// ── 감사 로그 읽기 ────────────────────────────────────────────

export interface AuditFilter {
  targetUid?: string;
  /** 관리자 이메일 — 목록(`listAuditAdmins`)에서 고른 값과 **정확히 같은** 것 */
  admin?: string;
  /** `ban` · `adjust.gold`처럼 하나, 또는 `adjust` · `resolve`처럼 묶음(그 아래 전부) */
  action?: string;
  /** 그 자격으로 한 것만 */
  role?: AuditRole;
  /** ISO — `from` 이상 `to` 미만 */
  from?: string;
  to?: string;
  limit: number;
  beforeId?: number;
}

/** 최신부터. `beforeId`를 주면 그보다 오래된 것(다음 쪽) */
export async function listAudit(opts: AuditFilter): Promise<AuditRow[]> {
  const r = await pool.query<{
    id: string; at: Date; admin_email: string; admin_role: AuditRole; target_uid: string | null; city: string | null;
    // 적는 길이 `insertAudit()` 하나이고 그 인자가 `AdminAuditAction`이라 그대로 믿는다(`admin_role`과 같은 결)
    action: AdminAuditAction; params: unknown; reason: string; before: unknown; after: unknown;
  }>(
    `select l.id, l.at, l.admin_email, l.admin_role, l.target_uid, p.data->>'cityName' as city,
            l.action, l.params, l.reason, l.before, l.after
       from admin_audit_log l left join profiles p on p.uid = l.target_uid
      where ($1::uuid is null or l.target_uid = $1) and ($3::bigint is null or l.id < $3)
        and ($4::text is null or l.admin_email = $4)
        and ($5::text is null or l.action = $5 or l.action like $5 || '.%')
        and ($6::timestamptz is null or l.at >= $6) and ($7::timestamptz is null or l.at < $7)
        and ($8::text is null or l.admin_role = $8)
      order by l.id desc
      limit $2`,
    [opts.targetUid ?? null, opts.limit, opts.beforeId ?? null, opts.admin ?? null, opts.action ?? null,
      opts.from ?? null, opts.to ?? null, opts.role ?? null],
  );
  return r.rows.map((row) => ({
    id: Number(row.id), at: row.at.toISOString(), adminEmail: row.admin_email, adminRole: row.admin_role, targetUid: row.target_uid,
    targetCity: row.city, action: row.action, params: row.params, reason: row.reason, before: row.before, after: row.after,
  }));
}

/** 감사 로그에 한 번이라도 나온 관리자 — 화면의 거르기 목록 */
export async function listAuditAdmins(): Promise<string[]> {
  const r = await pool.query<{ admin_email: string }>(`select distinct admin_email from admin_audit_log order by admin_email`);
  return r.rows.map((row) => row.admin_email);
}

// ── 전체 집계 ─────────────────────────────────────────────────

/** 하루의 경계 — 게임의 「하루」(도적떼 · 하루 첫 승리 · 녹봉, meta `day.ts`)와 같은 UTC (2026-12-20 결정 12 — 그전 KST) */
const DAY_TZ = GAME_DAY_TZ;
/** 시험 계정을 뺀다 — 이메일이 없는 계정(소셜 · 익명)은 실계정이다 */
const REAL = `coalesce(u.email, '') not like '%@samchess.test'`;

export async function readStats(): Promise<Stats> {
  const r = await pool.query<{
    accounts: string; test_accounts: string; profiles: string; signups_7d: string; active_24h: string; active_7d: string;
    gold: string | null; grain: string | null; materials: string | null; open_anomalies: string;
  }>(
    `select count(*) as accounts,
            count(*) filter (where u.email like '%@samchess.test') as test_accounts,
            count(p.uid) as profiles,
            count(*) filter (where u.created_at > now() - interval '7 days') as signups_7d,
            count(*) filter (where u.last_sign_in_at > now() - interval '1 day') as active_24h,
            count(*) filter (where u.last_sign_in_at > now() - interval '7 days') as active_7d,
            sum((p.data->>'gold')::bigint) filter (where ${REAL}) as gold,
            sum((p.data->>'grain')::bigint) filter (where ${REAL}) as grain,
            sum((p.data->>'materials')::bigint) filter (where ${REAL}) as materials,
            (select count(*) from anomalies a join auth.users au on au.id = a.uid
              where a.status = 'open' and coalesce(au.email, '') not like '%@samchess.test') as open_anomalies
       from auth.users u left join profiles p on p.uid = u.id`,
  );
  const s = r.rows[0]!;
  return {
    accounts: Number(s.accounts), testAccounts: Number(s.test_accounts), profiles: Number(s.profiles),
    signups7d: Number(s.signups_7d), active24h: Number(s.active_24h), active7d: Number(s.active_7d),
    totals: { gold: Number(s.gold ?? 0), grain: Number(s.grain ?? 0), materials: Number(s.materials ?? 0) },
    openAnomalies: Number(s.open_anomalies),
  };
}

// ── 추이 ──────────────────────────────────────────────────────

/**
 * 최근 `days`일의 추이 — 시험 계정 제외, 하루는 UTC.
 *
 * **접속 기록은 없다.** Supabase가 남기는 것은 계정마다 「마지막 로그인」 하나뿐이라 일별 접속자는 셀 수 없다 —
 * 대신 계정마다 남는 대전 이력(`matches[]`, 계정당 최근 `MATCH_LOG_CAP`=200판)으로 일별 대전 수와 그날 대전한
 * 계정 수를 센다. 한 계정이 기간 안에 200판을 넘게 두면 오래된 날이 덜 잡힌다(화면이 알린다).
 */
export async function readTrend(days: number): Promise<Trend> {
  const [daily, levels, recency, since] = await Promise.all([
    pool.query<{ day: string; signups: string; battles: string; siege: string; field: string; players: string; actives: string }>(
      `with d as (
         select generate_series((now() at time zone $2)::date - ($1::int - 1), (now() at time zone $2)::date, interval '1 day')::date as day
       ),
       s as (
         select (u.created_at at time zone $2)::date as day, count(*) as n
           from auth.users u where ${REAL} and u.created_at >= now() - make_interval(days => $1::int + 1) group by 1
       ),
       m as (
         select (to_timestamp((x->>'at')::bigint / 1000.0) at time zone $2)::date as day, x->>'opponent' as opp, p.uid
           from profiles p join auth.users u on u.id = p.uid
           cross join lateral jsonb_array_elements(coalesce(p.data->'matches', '[]'::jsonb)) x
          where ${REAL} and (x->>'at')::bigint >= extract(epoch from now() - make_interval(days => $1::int + 1)) * 1000
       ),
       b as (
         select day, count(*) as battles, count(*) filter (where opp = 'siege') as siege,
                -- 아직 되접히지 않은 옛 줄(v6의 online)도 야전이다 — 계정을 한 번 읽으면 field로 다시 적힌다
                count(*) filter (where opp in ('field', 'online')) as field, count(distinct uid) as players
           from m group by day
       ),
       a as (
         select da.day, count(*) as n
           from daily_active da join auth.users u on u.id = da.uid
          where ${REAL} and da.day >= (now() at time zone $2)::date - ($1::int - 1) group by 1
       )
       select to_char(d.day, 'YYYY-MM-DD') as day, coalesce(s.n, 0) as signups, coalesce(b.battles, 0) as battles,
              coalesce(b.siege, 0) as siege, coalesce(b.field, 0) as field, coalesce(b.players, 0) as players, coalesce(a.n, 0) as actives
         from d left join s on s.day = d.day left join b on b.day = d.day left join a on a.day = d.day
        order by d.day`,
      [days, DAY_TZ],
    ),
    pool.query<{ level: number; n: string }>(
      `select (p.data->>'cityLevel')::int as level, count(*) as n
         from profiles p join auth.users u on u.id = p.uid where ${REAL} group by 1 order by 1`,
    ),
    pool.query<{ today: string; week: string; month: string; older: string; never: string }>(
      `select count(*) filter (where u.last_sign_in_at >= now() - interval '1 day') as today,
              count(*) filter (where u.last_sign_in_at < now() - interval '1 day' and u.last_sign_in_at >= now() - interval '7 days') as week,
              count(*) filter (where u.last_sign_in_at < now() - interval '7 days' and u.last_sign_in_at >= now() - interval '30 days') as month,
              count(*) filter (where u.last_sign_in_at < now() - interval '30 days') as older,
              count(*) filter (where u.last_sign_in_at is null) as never
         from auth.users u where ${REAL}`,
    ),
    pool.query<{ since: string | null }>(`select to_char(min(day), 'YYYY-MM-DD') as since from daily_active`),
  ]);
  const r = recency.rows[0]!;
  return {
    days: daily.rows.map((row) => ({
      day: row.day, signups: Number(row.signups), battles: Number(row.battles),
      siege: Number(row.siege), field: Number(row.field), players: Number(row.players), actives: Number(row.actives),
    })),
    activeSince: since.rows[0]?.since ?? null,
    levels: levels.rows.map((row) => ({ level: row.level, count: Number(row.n) })),
    lastSignIn: {
      today: Number(r.today), week: Number(r.week), month: Number(r.month), older: Number(r.older), never: Number(r.never),
    },
  };
}

// ── 우편 (2026-10-21) ─────────────────────────────────────────
//
// 모양 · 보내기 검사 · 받기 판정은 본체의 `@samchess/meta` `mail.ts`, 받는 쪽 쿼리는 `../mail.ts`(게임 API)다.
// 여기는 보내는 쪽 — `mail` 표에 한 줄 넣고(수천 계정을 고치지 않는다) 같은 트랜잭션에 감사 로그를 적는다.
// **보낸 시각 · 기한은 DB의 `now()`로 적는다** — 게임 쪽이 전체 우편을 `auth.users.created_at`(DB 시각)과 견주어
// 「보낸 시각보다 먼저 가입한 계정」만 보이게 하므로, 같은 시계여야 가입 직후의 우편이 어긋나지 않는다.

interface MailRow {
  id: string; sent_at: Date; expires_at: Date; target_uid: string | null; title: MailText; body: MailText;
  rewards: MailReward[]; revoked_at: Date | null; sent_by: string; target_email: string | null; target_city: string | null;
}

const MAIL_COLS = `m.id, m.sent_at, m.expires_at, m.target_uid, m.title, m.body, m.rewards, m.revoked_at, m.sent_by,
  u.email as target_email, p.data->>'cityName' as target_city`;
const MAIL_FROM = `mail m left join auth.users u on u.id = m.target_uid left join profiles p on p.uid = m.target_uid`;

const STATUS_WHERE: Record<MailStatus, string> = {
  live: 'm.revoked_at is null and m.expires_at > now()',
  expired: 'm.revoked_at is null and m.expires_at <= now()',
  revoked: 'm.revoked_at is not null',
};

/**
 * 읽은 · 받은 계정 수 — 읽음은 계정마다 `mailbox` 줄을 펼쳐 한 번에 센다(우편마다 전체를 훑지 않는다). **받음은 `mail_claims`에서**
 * (2026-11-13 — 받기의 정본, 도시를 지운 계정의 받기도 남는다). 기한이 지난 우편은 읽음 줄이 걷혀 가므로 둘 다 세지 않는다(`null`).
 */
async function withCounts(client: Pick<PoolClient, 'query'>, rows: MailRow[]): Promise<AdminMail[]> {
  const now = Date.now();
  const liveIds = rows.filter((r) => r.expires_at.getTime() > now).map((r) => Number(r.id));
  const counts = new Map<number, { read: number; claimed: number }>();
  if (liveIds.length > 0) {
    const c = await client.query<{ id: string; read: string }>(
      `select (e->>'id')::bigint as id, count(*) as read
         from profiles p, jsonb_array_elements(coalesce(p.data->'mailbox', '[]'::jsonb)) e
        where (e->>'id')::bigint = any($1::bigint[])
        group by 1`,
      [liveIds],
    );
    for (const r of c.rows) counts.set(Number(r.id), { read: Number(r.read), claimed: 0 });
    const k = await client.query<{ id: string; n: string }>(
      'select mail_id as id, count(*) as n from mail_claims where mail_id = any($1::bigint[]) group by 1', [liveIds]);
    for (const r of k.rows) {
      const id = Number(r.id);
      counts.set(id, { read: counts.get(id)?.read ?? 0, claimed: Number(r.n) });
    }
  }
  return rows.map((r) => {
    const live = r.expires_at.getTime() > now;
    const n = counts.get(Number(r.id));
    return {
      id: Number(r.id), sentAt: r.sent_at.getTime(), expiresAt: r.expires_at.getTime(), targetUid: r.target_uid,
      title: r.title, body: r.body, rewards: r.rewards, revokedAt: r.revoked_at?.getTime() ?? null,
      sentBy: r.sent_by, targetEmail: r.target_email, targetCity: r.target_city,
      readCount: live ? n?.read ?? 0 : null, claimedCount: live ? n?.claimed ?? 0 : null,
    };
  });
}

export interface MailFilter {
  status?: MailStatus;
  targetUid?: string;
  beforeId?: number;
  limit: number;
}

/** 보낸 우편 — 최신부터 */
export async function listMail(f: MailFilter): Promise<AdminMail[]> {
  const r = await pool.query<MailRow>(
    `select ${MAIL_COLS} from ${MAIL_FROM}
      where ${f.status ? STATUS_WHERE[f.status] : 'true'}
        and ($1::uuid is null or m.target_uid = $1) and ($2::bigint is null or m.id < $2)
      order by m.id desc
      limit $3`,
    [f.targetUid ?? null, f.beforeId ?? null, f.limit],
  );
  return withCounts(pool, r.rows);
}

/** 지금 전체 우편을 보내면 받을 수 있는 계정 — 게임 쪽 조건(`created_at <= sent_at`)과 같은 시계로 */
export async function readMailAudience(): Promise<MailAudience> {
  const r = await pool.query<{ accounts: string; test: string }>(
    `select count(*) filter (where ${REAL}) as accounts, count(*) filter (where not (${REAL})) as test
       from auth.users u where u.created_at <= now()`,
  );
  return { accounts: Number(r.rows[0]!.accounts), testAccounts: Number(r.rows[0]!.test) };
}

export type MailResult =
  | { ok: true; mail: AdminMail; auditId: number }
  | Refusal;

/**
 * 보낸다 — `draft`는 `parseMailDraft`를 지난 것. 한 사람 우편이면 그 계정이 있어야 한다.
 * CS면 보상을 **지급과 같은 하루 합계**로 잰다(`csGate` — 같은 잠금 · 같은 셈).
 */
export async function sendMail(admin: AdminUser, draft: MailDraft, reason: string): Promise<MailResult> {
  return withCheckout(() => pool.connect(), '관리자 우편 보내기 트랜잭션', async (client): Promise<MailResult> => {
    try {
      await client.query('begin');
      if (draft.targetUid !== null) {
        const u = await client.query('select 1 from auth.users where id = $1', [draft.targetUid]);
        if (u.rowCount === 0) {
          await client.query('rollback');
          return { ok: false, status: 404, reason: '없는 계정이다' };
        }
      }
      const refused = await csGate(client, admin, draft.rewards);
      if (refused) {
        await client.query('rollback');
        return refused;
      }
      const id = await insertMailTx(client, admin, draft);
      const auditId = await insertAudit(client, admin, {
        targetUid: draft.targetUid, action: 'mail.send', params: { mailId: id, ...draft }, reason, before: null, after: null,
      });
      const mail = await readMailTx(client, id);
      await client.query('commit');
      return { ok: true, mail, auditId };
    } catch (e) {
      await client.query('rollback').catch(() => {});
      throw e;
    }
  });
}

/** 우편 한 통을 넣는다 — 관리자의 보내기와 도시 이름 알림이 함께 쓴다. 기한은 DB 시계로 `MAIL_TTL_MS` */
async function insertMailTx(tx: Query, admin: AdminUser, draft: MailDraft): Promise<number> {
  const ins = await tx.query<{ id: string }>(
    `insert into mail (sent_at, expires_at, target_uid, title, body, rewards, sent_by)
     values (now(), now() + make_interval(secs => $1::double precision / 1000), $2, $3, $4, $5, $6) returning id`,
    [MAIL_TTL_MS, draft.targetUid, JSON.stringify(draft.title), JSON.stringify(draft.body), JSON.stringify(draft.rewards), admin.email],
  );
  return Number(ins.rows[0]!.id);
}

/**
 * 회수 — `revoked_at`을 찍는다. 목록에서 빠지고 더는 못 받는다. **이미 받은 보상은 그대로다**(계정을 고치지 않는다).
 * 이미 회수했거나 기한이 지난 우편은 거절한다(바뀌는 것이 없다).
 */
export async function revokeMail(admin: AdminUser, id: number, reason: string): Promise<MailResult> {
  return withCheckout(() => pool.connect(), '관리자 우편 회수 트랜잭션', async (client): Promise<MailResult> => {
    try {
      await client.query('begin');
      const cur = await client.query<{ target_uid: string | null; revoked_at: Date | null; live: boolean }>(
        'select target_uid, revoked_at, expires_at > now() as live from mail where id = $1 for update', [id]);
      const row = cur.rows[0];
      const fail = async (status: number, reason: string): Promise<MailResult> => {
        await client.query('rollback');
        return { ok: false, status, reason };
      };
      if (!row) return await fail(404, '없는 우편이다');
      if (row.revoked_at) return await fail(400, '이미 회수한 우편이다');
      if (!row.live) return await fail(400, '기한이 지난 우편이다 — 이미 아무도 못 받는다');
      const upd = await client.query<{ revoked_at: Date }>(
        'update mail set revoked_at = now() where id = $1 returning revoked_at', [id]);
      const auditId = await insertAudit(client, admin, {
        targetUid: row.target_uid, action: 'mail.revoke', params: { mailId: id }, reason,
        before: { revokedAt: null }, after: { revokedAt: upd.rows[0]!.revoked_at.toISOString() },
      });
      const mail = await readMailTx(client, id);
      await client.query('commit');
      return { ok: true, mail, auditId };
    } catch (e) {
      await client.query('rollback').catch(() => {});
      throw e;
    }
  });
}

async function readMailTx(client: PoolClient, id: number): Promise<AdminMail> {
  const r = await client.query<MailRow>(`select ${MAIL_COLS} from ${MAIL_FROM} where m.id = $1`, [id]);
  return (await withCounts(client, r.rows))[0]!;
}

// ── 이상 징후 · 변화 장부 (2026-11-12, `../anomaly.ts` · `../ledger.ts`) ─────────────────────

/** 한 쪽 줄 수 */
export const ANOMALY_PAGE = 50;
export const LEDGER_PAGE = 50;

interface AnomalyDbRow {
  id: string; uid: string; email: string | null; city_name: string | null; kind: AnomalyKind; key: string;
  detail: Record<string, unknown>; first_seen: Date; last_seen: Date; hits: number; status: AnomalyStatus;
  resolved_email: string | null; resolved_at: Date | null; reason: string | null;
}

const ANOMALY_SELECT = `
  select a.id, a.uid, u.email, p.data->>'cityName' as city_name, a.kind, a.key, a.detail, a.first_seen, a.last_seen, a.hits,
         a.status, r.email as resolved_email, a.resolved_at, a.reason
    from anomalies a
    left join auth.users u on u.id = a.uid
    left join profiles p on p.uid = a.uid
    left join auth.users r on r.id = a.resolved_by`;

const toAnomaly = (x: AnomalyDbRow): AdminAnomaly => ({
  id: Number(x.id), uid: x.uid, email: x.email, cityName: x.city_name, test: isTestEmail(x.email),
  kind: x.kind, key: x.key, detail: x.detail, firstSeen: x.first_seen.toISOString(), lastSeen: x.last_seen.toISOString(),
  hits: x.hits, status: x.status, resolvedByEmail: x.resolved_email, resolvedAt: x.resolved_at?.toISOString() ?? null, reason: x.reason,
});

export interface AnomalyFilter {
  status: AnomalyStatus | 'all';
  kind: AnomalyKind | null;
  uid: string | null;
  test: boolean;
  before: number | null;
}

/** 징후 목록 — 열린 것은 마지막에 본 순서, 닫힌 것까지 볼 때도 id 역순으로 한 쪽 */
export async function listAnomalies(f: AnomalyFilter): Promise<AnomalyListResponse> {
  const r = await pool.query<AnomalyDbRow>(
    `${ANOMALY_SELECT}
      where ($1 = 'all' or a.status = $1)
        and ($2::text is null or a.kind = $2)
        and ($3::uuid is null or a.uid = $3)
        and ($4 or coalesce(u.email, '') not like '%@samchess.test')
        and ($5::bigint is null or a.id < $5)
      order by a.id desc
      limit ${ANOMALY_PAGE}`,
    [f.status, f.kind, f.uid, f.test, f.before],
  );
  const open = await pool.query<{ n: string }>(
    `select count(*) as n from anomalies a left join auth.users u on u.id = a.uid
      where a.status = 'open' and coalesce(u.email, '') not like '%@samchess.test'`);
  const scan = (await pool.query<{ started_at: Date; finished_at: Date | null; accounts: number; found: number; error: string | null }>(
    'select started_at, finished_at, accounts, found, error from anomaly_scans order by id desc limit 1')).rows[0];
  return {
    rows: r.rows.map(toAnomaly),
    open: Number(open.rows[0]!.n),
    lastScan: scan ? {
      startedAt: scan.started_at.toISOString(), finishedAt: scan.finished_at?.toISOString() ?? null,
      accounts: scan.accounts, found: scan.found, error: scan.error,
    } : null,
  };
}

export type AnomalyResolveResult =
  | { ok: true; anomaly: AdminAnomaly; auditId: number }
  | Refusal;

/**
 * 징후를 닫는다 — 「정상으로 판정」(`ok`) · 「조치함」(`fixed`). 감사 로그 `anomaly.resolve`와 **같은 트랜잭션**.
 * 계정은 안 고친다 — 회수 · 정지는 기존 패널로 하고 그 감사 로그가 따로 남는다.
 */
export async function resolveAnomaly(admin: AdminUser, id: number, status: 'ok' | 'fixed', reason: string): Promise<AnomalyResolveResult> {
  return withCheckout(() => pool.connect(), '이상 징후 처리 트랜잭션', async (client): Promise<AnomalyResolveResult> => {
    try {
      await client.query('begin');
      const cur = (await client.query<{ uid: string; kind: AnomalyKind; key: string; status: AnomalyStatus }>(
        'select uid, kind, key, status from anomalies where id = $1 for update', [id])).rows[0];
      if (!cur || cur.status !== 'open') {
        await client.query('rollback');
        return cur ? { ok: false, status: 400, reason: '이미 처리한 징후다' } : { ok: false, status: 404, reason: '없는 징후다' };
      }
      await client.query(
        'update anomalies set status = $2, resolved_by = $3, resolved_at = now(), reason = $4 where id = $1',
        [id, status, admin.uid, reason]);
      const auditId = await insertAudit(client, admin, {
        targetUid: cur.uid, action: 'anomaly.resolve', params: { anomalyId: id, kind: cur.kind, key: cur.key, status }, reason,
        before: { status: 'open' }, after: { status },
      });
      const row = (await client.query<AnomalyDbRow>(`${ANOMALY_SELECT} where a.id = $1`, [id])).rows[0]!;
      await client.query('commit');
      return { ok: true, anomaly: toAnomaly(row), auditId };
    } catch (e) {
      await client.query('rollback').catch(() => {});
      throw e;
    }
  });
}

/**
 * 입장 문턱을 바꾼다 (2026-12-18 기획자 — 「붐빈다」 문턱 근처를 오가면 서버를 늘린다, 그 사이 문턱을 손으로 맞춘다).
 * 감사 로그와 같은 트랜잭션 — 로그 없이 바뀐 문턱이 없다. 게임 API는 10초마다 읽는다(`entry.ts`의 `seatCap`).
 */
export async function setSeatCap(admin: AdminUser, cap: number | null, reason: string): Promise<{ cap: number | null; auditId: number }> {
  return withCheckout(() => pool.connect(), '입장 문턱 트랜잭션', async (client) => {
    try {
      await client.query('begin');
      const before = (await client.query<{ value: unknown }>(`select value from game_settings where key = 'seat_cap' for update`)).rows[0]?.value;
      const was = typeof before === 'number' ? before : null;
      if (cap === null) await client.query(`delete from game_settings where key = 'seat_cap'`);
      else {
        await client.query(
          `insert into game_settings (key, value, updated_at) values ('seat_cap', $1::jsonb, now())
             on conflict (key) do update set value = excluded.value, updated_at = now()`, [JSON.stringify(cap)]);
      }
      const auditId = await insertAudit(client, admin, {
        targetUid: null, action: 'system.seatCap', params: { cap }, reason, before: { cap: was }, after: { cap },
      });
      await client.query('commit');
      return { cap, auditId };
    } catch (e) {
      await client.query('rollback').catch(() => {});
      throw e;
    }
  });
}

/** 중원의 최대 방 수를 바꾼다 (2026-12-28 기획자, `../arena.ts`의 `roomCaps`) — 입장 문턱처럼 감사 로그와 같은 트랜잭션. 대전 서버가 10초마다 읽는다 */
export async function setRoomCap(admin: AdminUser, place: FieldRoomPlace, cap: number, reason: string): Promise<{ place: FieldRoomPlace; cap: number; auditId: number }> {
  return withCheckout(() => pool.connect(), '최대 방 수 트랜잭션', async (client) => {
    try {
      await client.query('begin');
      const key = roomCapKey(place);
      const before = (await client.query<{ value: unknown }>('select value from game_settings where key = $1 for update', [key])).rows[0]?.value;
      await client.query(
        `insert into game_settings (key, value, updated_at) values ($1, $2::jsonb, now())
           on conflict (key) do update set value = excluded.value, updated_at = now()`, [key, JSON.stringify(cap)]);
      const auditId = await insertAudit(client, admin, {
        targetUid: null, action: 'system.roomCap', params: { place, cap }, reason,
        before: { cap: validRoomCap(before) ? before : FIELD_ROOMS_DEFAULT }, after: { cap },
      });
      await client.query('commit');
      return { place, cap, auditId };
    } catch (e) {
      await client.query('rollback').catch(() => {});
      throw e;
    }
  });
}

/**
 * 점검 목록 (2026-12-18, `../maintenance.ts`) — 최근 30일과 앞으로의 구간. 걸음은 **DB 시계**가 아니라 이 프로세스의 시계로 낸다
 * (게임 API의 판정도 그 프로세스의 시계다 — 같은 기계라 같다).
 */
export async function listMaintenance(): Promise<AdminMaintenanceList> {
  const r = await pool.query<{ id: string; kind: string; start_at: Date; end_at: Date; note: string }>(
    `select id::text, kind, start_at, end_at, note from outages where end_at > now() - interval '30 days' order by start_at`);
  const now = Date.now();
  const lead = MAINTENANCE_LEAD_MS;
  return {
    at: new Date(now).toISOString(),
    leadMinutes: lead / 60_000,
    rows: r.rows.map((x) => {
      const start = x.start_at.getTime();
      const end = x.end_at.getTime();
      const phase: AdminMaintenanceRow['phase'] = now >= end ? 'past' : now >= start ? 'during'
        : x.kind === 'maintenance' && now >= start - lead ? 'blocking' : 'upcoming';
      return {
        id: x.id, kind: x.kind === 'crash' ? 'crash' : 'maintenance', startAt: x.start_at.toISOString(), endAt: x.end_at.toISOString(),
        note: x.note, phase, cancellable: x.kind === 'maintenance' && now < start,
      };
    }),
  };
}

/** 점검을 넣는다 — 감사 로그와 같은 트랜잭션. 게임 API는 10초 안에 읽는다(`../maintenance.ts`) */
export async function scheduleMaintenance(admin: AdminUser, startAt: number, endAt: number, reason: string): Promise<MaintenanceResponse> {
  const out = await withCheckout(() => pool.connect(), '점검 예약 트랜잭션', async (client) => {
    try {
      await client.query('begin');
      const id = await insertMaintenance(client, startAt, endAt, reason);
      const span = { startAt: new Date(startAt).toISOString(), endAt: new Date(endAt).toISOString() };
      const auditId = await insertAudit(client, admin, {
        targetUid: null, action: 'system.maintenance', params: { id, ...span }, reason, before: null, after: span,
      });
      await client.query('commit');
      return { id, auditId };
    } catch (e) {
      await client.query('rollback').catch(() => {});
      throw e;
    }
  });
  await refreshOutages();
  return out;
}

/** 시작 전의 점검을 지운다 — 없거나 이미 시작했으면 `null` */
export async function cancelMaintenance(admin: AdminUser, id: string, reason: string): Promise<MaintenanceResponse | null> {
  const out = await withCheckout(() => pool.connect(), '점검 취소 트랜잭션', async (client) => {
    try {
      await client.query('begin');
      const gone = await deleteMaintenance(client, id);
      if (!gone) { await client.query('rollback'); return null; }
      const auditId = await insertAudit(client, admin, {
        targetUid: null, action: 'system.maintenanceCancel', params: { id }, reason,
        before: { startAt: new Date(gone.startAt).toISOString(), endAt: new Date(gone.endAt).toISOString() }, after: null,
      });
      await client.query('commit');
      return { id, auditId };
    } catch (e) {
      await client.query('rollback').catch(() => {});
      throw e;
    }
  });
  await refreshOutages();
  return out;
}

/** 한 계정의 변화 장부 — 최신부터 한 쪽 */
/** 거르기마다 「그 시설의 경로 · 그 시설의 칸」 — `LedgerScope` 머리말 */
const LEDGER_SCOPE: Record<LedgerScope, { route: string; key: string }> = {
  forge: { route: 'POST /forge/%', key: 'forge.%' },
  market: { route: 'POST /market/%', key: 'market.%' },
};

export async function listLedger(uid: string, beforeId: number | null, scope: LedgerScope | null = null): Promise<AdminLedgerRow[]> {
  const s = scope ? LEDGER_SCOPE[scope] : null;
  const r = await pool.query<{
    id: string; at: Date; source: string; phase: AdminLedgerRow['phase']; delta: Record<string, number>; unexpected: string[] | null; ref: string | null;
    note: AdminLedgerRow['note'];
  }>(
    `select id, at, source, phase, delta, unexpected, ref, note from account_ledger
      where uid = $1 and ($2::bigint is null or id < $2)
        and ($3::text is null or source like $3 or exists (select 1 from jsonb_object_keys(delta) k where k like $4))
      order by id desc limit ${LEDGER_PAGE}`,
    [uid, beforeId, s?.route ?? null, s?.key ?? null],
  );
  return r.rows.map((x) => ({
    id: Number(x.id), at: x.at.toISOString(), source: x.source, phase: x.phase, delta: x.delta, unexpected: x.unexpected, ref: x.ref,
    note: x.note ?? null,
  }));
}

// ── 시장 아이템 낱개 추적표 (2026-11-12) ────────────────────────────

const UNIT_PAGE = 500;
const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);

/** 한 계정의 시장 아이템 낱개 — 살아 있는 것 먼저(번호 순), 끝난 것은 최근부터 */
export async function listMarketUnits(uid: string): Promise<{ units: AdminMarketUnit[]; truncated: boolean }> {
  const r = await pool.query<{
    unit: string; item: string; origin: AdminMarketUnit['origin']; route: string; got_at: Date; bought_at: Date | null;
    gold_before: number | null; gold_after: number | null; price: number | null; holder: string | null; handed_at: Date | null;
    status: AdminMarketUnit['status']; used_at: Date | null; used_by: string | null; used_battle: string | null;
    ended_at: Date | null; end_route: string | null; flag: AdminMarketUnit['flag']; ref: string | null;
  }>(
    `select * from market_items where uid = $1
      order by (status in ('held', 'inPlay')) desc, case when status in ('held', 'inPlay') then 0 else extract(epoch from ended_at) end desc,
               item, seq
      limit ${UNIT_PAGE + 1}`, [uid]);
  const units = r.rows.slice(0, UNIT_PAGE).map((x): AdminMarketUnit => ({
    unit: x.unit, item: x.item, origin: x.origin, route: x.route, gotAt: x.got_at.toISOString(), boughtAt: iso(x.bought_at),
    goldBefore: x.gold_before, goldAfter: x.gold_after, price: x.price, holder: x.holder, handedAt: iso(x.handed_at),
    status: x.status, usedAt: iso(x.used_at), usedBy: x.used_by, usedBattle: x.used_battle, endedAt: iso(x.ended_at), endRoute: x.end_route,
    flag: x.flag, ref: x.ref,
  }));
  return { units, truncated: r.rows.length > UNIT_PAGE };
}

/** 한 계정의 지급 대조 — 관리자 지급 · 우편 받기마다 약속한 양과 실제로 들어간 양(`grants.ts`) */
export async function listGrants(uid: string): Promise<AdminGrantCheck[]> {
  return (await grantsOfAccount(pool, uid)).map((g) => ({
    ref: g.ref, at: g.at.toISOString(), kind: g.kind, label: g.label, expected: g.expected, actual: g.actual, status: g.status, ledgerIds: g.ledgerIds,
  }));
}

// ── 계정 삭제 (2026-11-12) ────────────────────────────────────

export type DeleteResult = { ok: true; auditId: number; email: string | null } | Refusal;

/**
 * **계정을 지운다** — `auth.users` 한 줄을 지우면 계정의 표가 전부 따라간다(`on delete cascade`, 방어 기록의 공격자 · 260명 달성은 `set null`).
 * 감사 로그는 **같은 트랜잭션**이고 `target_uid`에 외래 키가 없어 지운 뒤에도 남는다 — `before`에 지우기 전 계정 전체를 싣고, 함께 사라지는 표들의 줄은 `erased_records`에 담는다(`erasedRecords.ts`).
 * 그 사본은 90일 뒤 비운다(`accountErase.ts`의 `purgeErasedCopies`) — 줄은 남는다. 본인이 게임 안에서 지우는 길은 `eraseOwnAccount`.
 * 정지(`banTx`)처럼 `auth.users`를 SQL로 직접 다룬다(REST로 지우면 감사 로그와 한 트랜잭션이 못 된다).
 * `confirm`은 이메일(없으면 uid)과 같아야 한다 — 화면이 이미 묻지만 서버가 다시 본다.
 * 일괄 삭제(`{ testOnly: true }`, 2026-11-23)는 확인 글자를 요청 하나에 한 번 받는 대신 **시험 계정(`isTestEmail`)만** 지운다.
 */
export async function deleteAccount(
  uid: string, admin: AdminUser, reason: string, check: { confirm: string } | { testOnly: true },
): Promise<DeleteResult> {
  return withCheckout(() => pool.connect(), '관리자 계정 삭제 트랜잭션', async (client): Promise<DeleteResult> => {
    try {
      await client.query('begin');
      const cur = (await client.query<{ email: string | null; role: string | null; created_at: Date; data: unknown }>(
        `select u.email, u.raw_app_meta_data->>'role' as role, u.created_at, p.data
           from auth.users u left join profiles p on p.uid = u.id
          where u.id = $1 for update of u`, [uid])).rows[0];
      const fail = async (status: number, why: string): Promise<DeleteResult> => {
        await client.query('rollback');
        return { ok: false, status, reason: why };
      };
      if (!cur) return await fail(404, '없는 계정이다');
      if (uid === admin.uid) return await fail(400, '자기 계정은 지울 수 없다');
      if ((ADMIN_ROLES as readonly (string | null)[]).includes(cur.role)) {
        return await fail(400, '관리자 · CS 계정은 지울 수 없다 — 먼저 npm run admin:role로 역할을 거둔다');
      }
      if ('confirm' in check) {
        if (check.confirm.trim() !== (cur.email ?? uid)) return await fail(400, '확인 글자가 그 계정의 이메일과 다르다');
      } else if (!isTestEmail(cur.email)) {
        return await fail(400, '시험 계정(@samchess.test)이 아니다 — 일괄 삭제는 시험 계정만 지운다');
      }
      const auditId = await insertAudit(client, admin, {
        targetUid: uid, action: 'account.delete', params: { email: cur.email }, reason,
        before: { email: cur.email, createdAt: cur.created_at.toISOString(), profile: cur.data ?? null }, after: null,
      });
      await keepRecords(client, uid, auditId);
      await client.query('delete from auth.users where id = $1', [uid]);
      await client.query('commit');
      return { ok: true, auditId, email: cur.email };
    } catch (e) {
      await client.query('rollback').catch(() => {});
      throw e;
    }
  });
}
