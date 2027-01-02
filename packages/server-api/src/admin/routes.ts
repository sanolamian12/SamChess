/**
 * 관리자 API 라우트 — 전부 `/admin/*`이고 전부 `requireAdmin(…, perm)`을 지난다(역할 · MFA는 `verifyAdmin()`, 권한은 `ROLE_PERMISSIONS`).
 * **권한을 보는 자리는 `requireAdmin` · `permit` 둘뿐이다** — 본문을 봐야 권한이 갈리는 경로(조정 · 정지 · 우편 보내기)는
 * `requireAdmin(…, null)`로 들인 뒤 본문을 읽고 `permit`을 부른다. 그 밖의 경로는 들어올 때 정한다.
 *
 * 응답 모양은 `./types.ts` — 관리자 화면이 `import type`으로 읽는 계약이라 여기서도 그 모양에 맞춰 돌려준다.
 *
 * 쓰는 길(지급 · 정리 · 정지 · 우편 보내기 · 회수)은 전부 **사유가 없으면 받지 않는다** —
 * 감사 로그(`admin_audit_log`)에 남길 「왜」가 비면 나중에 아무도 그 조정을 설명하지 못한다.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  ACADEMY_TOPICS, BUILDINGS, CITY_LEVELS, COLLECTIONS, ECONOMY, EQUIPMENT, MARKET_ITEMS, OFFICERS, SEASON_ITEMS,
  TACTIC_UPGRADES, TACTICS, UNIQUE_SKILLS,
} from '@samchess/data';
import {
  BAN_DAYS_MAX, CS_BAN_DAYS_MAX, CS_DAILY_LIMITS, CS_LIMITS, ROLE_PERMISSIONS, adjustPermission, applyAdjustment, applyResolution, batchPermissions,
  banPermission, hasPermission, isAdminRole, isGrant, isGrantCapped, mailPermission, parseAdjustment, parseAdjustmentBatch, parseMailDraft, parseResolution,
  roleForbiddenMessage, DELETE_BATCH_MAX, deleteBatchConfirm, SEAT_CAP_MAX, validSeatCap, FIELD_ROOMS_MAX, FIELD_ROOM_PLACES, validRoomCap, MAINTENANCE_MAX_MS,
} from '@samchess/meta';
import type { AdminPermission } from '@samchess/meta';
import { verifyAdmin } from './auth.ts';
import type {
  AdjustResponse, AdminDefenseResponse, AdminGameData, DeleteAccountResponse, DeleteBatchResponse, AnomalyKind, AnomalyListResponse, GrantsResponse, LedgerResponse, MarketUnitsResponse, ResolveAnomalyResponse, AdminMe, AdminUser, AuditRow, BanResponse, MailAudience, MailListResponse, MailResponse, MailStatus,
  RenameResponse, RoleForbiddenError, RoomCapResponse, SeatCapResponse, UsersResponse, AdminMaintenanceList, MaintenanceResponse,
} from './types.ts';
import {
  USER_SORTS, deleteAccount, forceRenameCity, listAnomalies, listAudit, listGrants, listLedger, listMarketUnits, resolveAnomaly, listAuditAdmins, listDefenseLog, listMail, mutateWithAudit, readCsUsage, readMailAudience, readSeasons, readStats, readTrend,
  readUser, revokeMail, searchUsers, sendMail, setBan, setSeatCap, setRoomCap, listMaintenance, scheduleMaintenance, cancelMaintenance,
} from './store.ts';
import type { UserSort } from './store.ts';
import { listLiveBattles } from './battles.ts';
import { readGacha } from './gacha.ts';
import { debt, judge, listPayments, readPayment, refundPayment, unblockPay } from './payments.ts';
import { REFUND_CAUSES, UNUSED_CAUSES } from './types.ts';
import type { AdminPaymentsQuery, DisputeActionResponse, PayUnblockResponse, RefundCause, RefundResponse, UnusedCause } from './types.ts';
import { readSystemChecks, readSystemStatus, readSystemTraffic } from './system.ts';
import type { AdminBattlesResponse, AdminGachaResponse, AdminSystemChecks, AdminSystemStatus, AdminSystemTraffic } from './types.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REASON_MAX = 500;
const ANOMALY_KINDS: readonly AnomalyKind[] = ['source', 'create', 'dev', 'outside', 'invariant', 'reject'];

/**
 * 관리자 · CS가 아니거나 그 권한(`perm`)이 없으면 응답을 보내고 `null` — 라우트는 `if (!admin) return;` 한 줄로 멈춘다.
 * `perm`이 `null`이면 들이기만 한다 — 그 라우트는 본문을 읽은 뒤 **반드시** `permit`을 부른다.
 */
async function requireAdmin(req: FastifyRequest, reply: FastifyReply, perm: AdminPermission | null): Promise<AdminUser | null> {
  const r = await verifyAdmin(req.headers.authorization);
  if (r === 'unauthorized') { void reply.code(401).send({ error: 'unauthorized' }); return null; }
  if (r === 'forbidden') { void reply.code(403).send({ error: 'forbidden' }); return null; }
  // 관리자인데 이 세션이 MFA(TOTP)를 안 지났다 — 화면은 이것을 보고 코드 입력(처음이면 등록)으로 간다
  if (r === 'mfa_required') { void reply.code(403).send({ error: 'mfa_required' }); return null; }
  return perm === null || permit(reply, r, perm) ? r : null;
}

/**
 * 역할에 그 권한이 없으면 403 `role_forbidden`(+ 필요한 권한 · 사람 말)을 보내고 `false`. 역할 자체가 없는 `forbidden`과
 * 갈라 둔다 — 화면은 세션을 버리지 않고 「이 일은 관리자에게」를 띄운다.
 */
function permit(reply: FastifyReply, admin: AdminUser, perm: AdminPermission): boolean {
  if (hasPermission(admin.role, perm)) return true;
  void reply.code(403).send({
    error: 'role_forbidden', need: perm, message: roleForbiddenMessage(perm),
  } satisfies RoleForbiddenError);
  return false;
}

/** 거절을 응답으로 — `detail`(`cs_limit`의 종류 · 상한 · 오늘 양)은 본문에 펼쳐 싣는다 */
const refuse = (reply: FastifyReply, r: { status: number; reason: string; detail?: object }) =>
  reply.code(r.status).send({ error: r.reason, ...r.detail });

/** 사유 — 감사 로그의 「왜」. 틀리면 사람 말 */
function parseReason(body: Record<string, unknown> | undefined): string | { error: string } {
  const reason = typeof body?.['reason'] === 'string' ? body['reason'].trim() : '';
  if (!reason) return { error: '사유(reason)가 필요하다' };
  if (reason.length > REASON_MAX) return { error: `사유는 ${REASON_MAX}자까지` };
  return reason;
}

/** `from` · `to`는 ISO 꼴만 — `Date.parse`는 받아도 Postgres의 timestamptz가 못 읽는 꼴이 있어 500이 났다 */
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

const clampInt = (v: string | undefined, def: number, max: number): number => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? Math.min(n, max) : def;
};

export function registerAdminRoutes(app: FastifyInstance): void {
  /** 화면이 로그인 직후 「이 계정이 관리자인가 · 무엇을 할 수 있나」를 묻는다. CS면 오늘 준 양도 */
  app.get('/admin/me', async (req, reply): Promise<AdminMe | undefined> => {
    const admin = await requireAdmin(req, reply, 'view');
    if (!admin) return;
    return {
      ...admin,
      permissions: [...ROLE_PERMISSIONS[admin.role]],
      cs: isGrantCapped(admin.role)
        ? { once: CS_LIMITS, daily: CS_DAILY_LIMITS, used: await readCsUsage(admin), banDaysMax: CS_BAN_DAYS_MAX }
        : null,
    };
  });

  app.get('/admin/stats', async (req, reply) => {
    if (!await requireAdmin(req, reply, 'view')) return;
    return readStats();
  });

  /** 최근 `?days=`(7 ~ 90, 기본 30)일의 추이 — 모양은 `Trend`(`./types.ts`) */
  app.get('/admin/stats/trend', async (req, reply) => {
    if (!await requireAdmin(req, reply, 'view')) return;
    const raw = (req.query as Record<string, string | undefined>)['days'];
    const days = raw === undefined ? 30 : Number(raw);
    if (!Number.isInteger(days) || days < 7 || days > 90) return reply.code(400).send({ error: 'days는 7~90' });
    return readTrend(days);
  });

  /**
   * 유저 목록 — 모양은 `UsersQuery` → `UsersResponse`(`./types.ts`). `?q=` 이메일 · 도시 이름 일부 · uid,
   * `?test=1`이면 시험 계정(@samchess.test)도, `?filter=banned|noCity|dormant`, `?sort=` · `?dir=asc|desc`, `?offset=`.
   */
  app.get('/admin/users', async (req, reply) => {
    if (!await requireAdmin(req, reply, 'view')) return;
    const query = req.query as Record<string, string | undefined>;
    const filter = query['filter'] || undefined;
    if (filter !== undefined && filter !== 'banned' && filter !== 'noCity' && filter !== 'dormant') {
      return reply.code(400).send({ error: 'invalid filter' });
    }
    const sort = query['sort'] || 'created';
    if (!Object.hasOwn(USER_SORTS, sort)) return reply.code(400).send({ error: 'invalid sort' });
    const dir = query['dir'] || 'desc';
    if (dir !== 'asc' && dir !== 'desc') return reply.code(400).send({ error: 'invalid dir' });
    const offset = query['offset'] !== undefined ? Number(query['offset']) : 0;
    if (!Number.isInteger(offset) || offset < 0) return reply.code(400).send({ error: 'invalid offset' });
    const r = await searchUsers({
      q: query['q'] ?? '', includeTest: query['test'] === '1', ...(filter ? { filter } : {}),
      sort: sort as UserSort, dir, limit: clampInt(query['limit'], 50, 200), offset,
    });
    return r satisfies UsersResponse;
  });

  app.get('/admin/users/:uid', async (req, reply) => {
    if (!await requireAdmin(req, reply, 'view')) return;
    const { uid } = req.params as { uid: string };
    if (!UUID.test(uid)) return reply.code(400).send({ error: 'invalid uid' });
    const user = await readUser(uid);
    if (!user) return reply.code(404).send({ error: 'not found' });
    return user;
  });

  /**
   * 방어 · 공격 기록 — 공성전 한 판이 `defense_log` 한 줄. `?side=defender|attacker`(기본 defender) · `?before=id`(다음 쪽).
   * 읽기만 한다(방어자의 「안 본 판」 표지도 그대로). 모양은 `AdminDefenseResponse`
   */
  app.get('/admin/users/:uid/defenses', async (req, reply) => {
    if (!await requireAdmin(req, reply, 'view')) return;
    const { uid } = req.params as { uid: string };
    if (!UUID.test(uid)) return reply.code(400).send({ error: 'invalid uid' });
    const query = req.query as Record<string, string | undefined>;
    const side = query['side'] || 'defender';
    if (side !== 'defender' && side !== 'attacker') return reply.code(400).send({ error: 'invalid side' });
    const before = query['before'] !== undefined ? Number(query['before']) : null;
    if (before !== null && !Number.isSafeInteger(before)) return reply.code(400).send({ error: 'invalid before' });
    return (await listDefenseLog(uid, side, before)) satisfies AdminDefenseResponse;
  });

  /**
   * 지급 · 회수. 본문은 `@samchess/meta`(`meta/src/admin.ts`)의 `Adjustment` + `reason`.
   * 규칙이 거부하면 그 말을 400으로 그대로 돌린다(서버가 이유를 다시 짓지 않는다).
   */
  app.post('/admin/users/:uid/adjust', async (req, reply) => {
    const admin = await requireAdmin(req, reply, null);
    if (!admin) return;
    const { uid } = req.params as { uid: string };
    if (!UUID.test(uid)) return reply.code(400).send({ error: 'invalid uid' });

    const body = req.body as Record<string, unknown> | undefined;
    const reason = parseReason(body);
    if (typeof reason !== 'string') return reply.code(400).send(reason);

    const adj = parseAdjustment(body);
    if (typeof adj === 'string') return reply.code(400).send({ error: adj });
    // **본문을 보고** 권한을 정한다 — 같은 경로라도 주는 쪽은 grant, 거두는 쪽은 revoke
    if (!permit(reply, admin, adjustPermission(adj))) return;

    const r = await mutateWithAudit(uid, admin,
      { action: `adjust.${adj.kind}`, params: adj, reason, grants: isGrant(adj) ? [adj] : [] },
      (profile, now) => applyAdjustment(profile, adj, now));
    if (!r.ok) return refuse(reply, r);
    return { profile: r.profile, auditId: r.auditId } satisfies AdjustResponse;
  });

  /**
   * 일괄 지급 (2026-11-13) — 여러 줄을 **한 트랜잭션 · 감사 로그 한 줄**(`adjust.batch`)로. 주는 쪽 · 건물 올리기만 받고, 권한은 **줄마다**
   * (`batchPermissions` — 재화는 `grant`, 건물은 `city`). CS 상한은 재화 줄을 다 넘겨(`grants`) 합으로 잰다 — 줄을 나눠 한 번 상한을 피하지 못한다.
   * 한 줄이라도 거절되면 전부 안 된다.
   */
  app.post('/admin/users/:uid/adjust/batch', async (req, reply) => {
    const admin = await requireAdmin(req, reply, null);
    if (!admin) return;
    const { uid } = req.params as { uid: string };
    if (!UUID.test(uid)) return reply.code(400).send({ error: 'invalid uid' });
    const body = req.body as Record<string, unknown> | undefined;
    const reason = parseReason(body);
    if (typeof reason !== 'string') return reply.code(400).send(reason);
    const adjs = parseAdjustmentBatch(body);
    if (typeof adjs === 'string') return reply.code(400).send({ error: adjs });
    for (const perm of batchPermissions(adjs)) if (!permit(reply, admin, perm)) return;
    const r = await mutateWithAudit(uid, admin,
      { action: 'adjust.batch', params: { adjustments: adjs }, reason, grants: adjs.filter(isGrant) },
      (profile, now) => adjs.reduce((p, adj) => applyAdjustment(p, adj, now), profile));
    if (!r.ok) return refuse(reply, r);
    return { profile: r.profile, auditId: r.auditId } satisfies AdjustResponse;
  });

  /**
   * 멈춘 상태 지금 정리 — AI 대전 · 도적떼 · 태학 연구 · 부상 · 판 도중 빠진 아이템. 규칙은 `meta/src/admin.ts`의
   * `applyResolution`(게임에 있는 처리를 그대로 부른다). 지급 · 회수와 같은 길(행 잠금 · 감사 로그 · 사유 필수)이다.
   */
  app.post('/admin/users/:uid/resolve', async (req, reply) => {
    const admin = await requireAdmin(req, reply, 'resolve');
    if (!admin) return;
    const { uid } = req.params as { uid: string };
    if (!UUID.test(uid)) return reply.code(400).send({ error: 'invalid uid' });
    const body = req.body as Record<string, unknown> | undefined;
    const reason = parseReason(body);
    if (typeof reason !== 'string') return reply.code(400).send(reason);
    const res = parseResolution(body);
    if (typeof res === 'string') return reply.code(400).send({ error: res });
    const r = await mutateWithAudit(uid, admin, { action: `resolve.${res.kind}`, params: res, reason },
      (profile, now) => applyResolution(profile, res, now));
    if (!r.ok) return refuse(reply, r);
    return { profile: r.profile, auditId: r.auditId } satisfies AdjustResponse;
  });

  /**
   * 계정 정지 · 해제 — 게임 API는 403 `account_banned`(+ 기간 · 사유), 대전 서버는 대기열 · 방에 못 들이고,
   * 정지 전에 시작된 판의 보상은 정산이 거절한다(`../ban.ts` · `../battleResult.ts`). 사유는 필수.
   */
  app.post('/admin/users/:uid/ban', async (req, reply) => {
    const admin = await requireAdmin(req, reply, null);
    if (!admin) return;
    const { uid } = req.params as { uid: string };
    if (!UUID.test(uid)) return reply.code(400).send({ error: 'invalid uid' });
    const body = req.body as Record<string, unknown> | undefined;
    const reason = parseReason(body);
    if (typeof reason !== 'string') return reply.code(400).send(reason);
    const days = body?.['days'];
    if (!Number.isInteger(days) || (days as number) < 1 || (days as number) > BAN_DAYS_MAX) {
      return reply.code(400).send({ error: `days는 1~${BAN_DAYS_MAX}의 정수` });
    }
    // 일수를 보고 권한을 정한다 — CS는 `CS_BAN_DAYS_MAX`일까지(영구 ✗). 이미 정지된 계정을 앞당기면 unban도(`setBan` 안에서)
    if (!permit(reply, admin, banPermission(days as number))) return;
    const r = await setBan(uid, admin, days as number, reason);
    if (!r.ok) return refuse(reply, r);
    return { bannedUntil: r.bannedUntil, auditId: r.auditId } satisfies BanResponse;
  });

  app.post('/admin/users/:uid/unban', async (req, reply) => {
    const admin = await requireAdmin(req, reply, 'unban');
    if (!admin) return;
    const { uid } = req.params as { uid: string };
    if (!UUID.test(uid)) return reply.code(400).send({ error: 'invalid uid' });
    const reason = parseReason(req.body as Record<string, unknown> | undefined);
    if (typeof reason !== 'string') return reply.code(400).send(reason);
    const r = await setBan(uid, admin, null, reason);
    if (!r.ok) return refuse(reply, r);
    return { bannedUntil: r.bannedUntil, auditId: r.auditId } satisfies BanResponse;
  });

  /** 도시 이름 강제 변경 — 3일 대기를 비우고 알림 우편(사유가 보인다)을 함께. 모양은 `RenameResponse` */
  app.post('/admin/users/:uid/rename', async (req, reply) => {
    const admin = await requireAdmin(req, reply, 'rename');
    if (!admin) return;
    const { uid } = req.params as { uid: string };
    if (!UUID.test(uid)) return reply.code(400).send({ error: 'invalid uid' });
    const body = req.body as Record<string, unknown> | undefined;
    const reason = parseReason(body);
    if (typeof reason !== 'string') return reply.code(400).send(reason);
    const name = body?.['name'];
    if (typeof name !== 'string') return reply.code(400).send({ error: '새 도시 이름(name)이 없다' });
    const r = await forceRenameCity(uid, admin, name, reason);
    if (!r.ok) return refuse(reply, r);
    return { profile: r.profile, auditId: r.auditId, mailId: r.mailId } satisfies RenameResponse;
  });

  /**
   * `?target=uid`면 그 계정 것만. `?before=id`로 다음 쪽. 거르기: `?admin=`(관리자 이메일, 정확히 같은 것) · `?action=`(`ban` · `adjust.gold`
   * 하나, 또는 `adjust` · `resolve` 묶음) · `?role=admin|cs|self`(그 자격으로 한 것 — `self`는 본인이 지운 계정) · `?from=` · `?to=`(ISO, from 이상 to 미만). CS도 전부 본다
   */
  app.get('/admin/audit', async (req, reply) => {
    if (!await requireAdmin(req, reply, 'view')) return;
    const query = req.query as Record<string, string | undefined>;
    const target = query['target'];
    if (target !== undefined && !UUID.test(target)) return reply.code(400).send({ error: 'invalid target' });
    const before = query['before'] !== undefined ? Number(query['before']) : undefined;
    if (before !== undefined && !Number.isInteger(before)) return reply.code(400).send({ error: 'invalid before' });
    const action = query['action'] || undefined;
    if (action !== undefined && !/^[a-z]+(\.[a-zA-Z]+)?$/.test(action)) return reply.code(400).send({ error: 'invalid action' });
    const from = query['from'] || undefined;
    const to = query['to'] || undefined;
    for (const t of [from, to]) if (t !== undefined && (!ISO_TIME.test(t) || Number.isNaN(Date.parse(t)))) return reply.code(400).send({ error: 'invalid from/to' });
    const role = query['role'] || undefined;
    if (role !== undefined && role !== 'self' && !isAdminRole(role)) return reply.code(400).send({ error: 'invalid role' });
    const admin = query['admin']?.trim() || undefined;
    const rows: AuditRow[] = await listAudit({
      ...(target ? { targetUid: target } : {}), limit: clampInt(query['limit'], 50, 200), ...(before ? { beforeId: before } : {}),
      ...(admin ? { admin } : {}), ...(action ? { action } : {}), ...(role ? { role } : {}), ...(from ? { from } : {}), ...(to ? { to } : {}),
    });
    return { rows };
  });

  // ── 우편 (2026-10-21) — 모양 · 검사는 `@samchess/meta`의 `mail.ts`(본체의 계약), 받는 쪽은 게임 API `/mail` ──

  /** 보낸 우편 — `?status=live|expired|revoked` · `?target=uid`(그 계정에게 보낸 것만) · `?before=id`(다음 쪽) */
  app.get('/admin/mail', async (req, reply) => {
    if (!await requireAdmin(req, reply, 'view')) return;
    const query = req.query as Record<string, string | undefined>;
    const status = query['status'] || undefined;
    if (status !== undefined && status !== 'live' && status !== 'expired' && status !== 'revoked') {
      return reply.code(400).send({ error: 'invalid status' });
    }
    const target = query['target'] || undefined;
    if (target !== undefined && !UUID.test(target)) return reply.code(400).send({ error: 'invalid target' });
    const before = query['before'] !== undefined ? Number(query['before']) : undefined;
    if (before !== undefined && !Number.isInteger(before)) return reply.code(400).send({ error: 'invalid before' });
    const rows = await listMail({
      ...(status ? { status: status as MailStatus } : {}), ...(target ? { targetUid: target } : {}),
      ...(before !== undefined ? { beforeId: before } : {}), limit: clampInt(query['limit'], 50, 200),
    });
    return { rows } satisfies MailListResponse;
  });

  /** 지금 전체 우편을 보내면 받을 수 있는 계정 수 — 화면의 보내기 확인 단계 */
  app.get('/admin/mail/audience', async (req, reply) => {
    if (!await requireAdmin(req, reply, 'view')) return;
    return (await readMailAudience()) satisfies MailAudience;
  });

  /**
   * 보내기 — 본문은 `MailDraft`(`targetUid` · `title` · `body` · `rewards`) + `reason`. 검사는 `parseMailDraft` 하나이고
   * 틀리면 그 말을 400으로 그대로 돌린다. `mail` 표에 한 줄 + 감사 로그 `mail.send`를 한 트랜잭션에서.
   */
  app.post('/admin/mail', async (req, reply) => {
    const admin = await requireAdmin(req, reply, null);
    if (!admin) return;
    const body = req.body as Record<string, unknown> | undefined;
    const reason = parseReason(body);
    if (typeof reason !== 'string') return reply.code(400).send(reason);
    const draft = parseMailDraft(body);
    if (typeof draft === 'string') return reply.code(400).send({ error: draft });
    // 받는 사람을 보고 권한을 정한다 — 전부면 mail.all. CS의 보상 상한은 `sendMail` 안에서 지급과 같은 하루 합계로
    if (!permit(reply, admin, mailPermission(draft))) return;
    const r = await sendMail(admin, draft, reason);
    if (!r.ok) return refuse(reply, r);
    return { mail: r.mail, auditId: r.auditId } satisfies MailResponse;
  });

  /** 회수 — 아직 안 받은 사람에게서 감춘다. **이미 받은 보상은 거두지 않는다**(거둘 일은 지급 · 회수로). 사유 필수 */
  app.post('/admin/mail/:id/revoke', async (req, reply) => {
    const admin = await requireAdmin(req, reply, 'mail.revoke');
    if (!admin) return;
    const id = Number((req.params as { id: string }).id);
    if (!Number.isInteger(id) || id <= 0) return reply.code(400).send({ error: 'invalid id' });
    const reason = parseReason(req.body as Record<string, unknown> | undefined);
    if (typeof reason !== 'string') return reply.code(400).send(reason);
    const r = await revokeMail(admin, id, reason);
    if (!r.ok) return refuse(reply, r);
    return { mail: r.mail, auditId: r.auditId } satisfies MailResponse;
  });

  // ── 결제 (2027-01-02, `payments.ts`) ──────────────────────────
  app.get('/admin/payments', async (req, reply) => {
    const admin = await requireAdmin(req, reply, 'view');
    if (!admin) return;
    const q = req.query as Record<string, string | undefined>;
    if (q['status'] && !['created', 'granted', 'refunded', 'failed', 'dispute'].includes(q['status'])) return reply.code(400).send({ error: 'invalid status' });
    if (q['before'] && !ISO_TIME.test(q['before'])) return reply.code(400).send({ error: 'invalid before' });
    return listPayments({
      ...(q['q']?.trim() ? { q: q['q'].trim().slice(0, 120) } : {}), ...(q['status'] ? { status: q['status'] as NonNullable<AdminPaymentsQuery['status']> } : {}),
      test: q['test'] === '1', ...(q['before'] ? { before: q['before'] } : {}),
    }, hasPermission(admin.role, 'refund'));
  });

  app.get('/admin/payments/:orderId', async (req, reply) => {
    if (!await requireAdmin(req, reply, 'view')) return;
    return await readPayment((req.params as { orderId: string }).orderId) ?? reply.code(404).send({ error: '그런 주문이 없다' });
  });

  /** 환불 — `mode`가 `unused`면 서버가 안 쓴 만큼과 14일을 본다(`cause`가 게임 종료 · 영구 정지 · 약관 거절이면 14일은 안 본다), `exception`이면 `cause`(약관의 예외 넷) */
  app.post('/admin/payments/:orderId/refund', async (req, reply) => {
    const admin = await requireAdmin(req, reply, 'refund');
    if (!admin) return;
    const { orderId } = req.params as { orderId: string };
    const body = req.body as Record<string, unknown> | undefined;
    const reason = parseReason(body);
    if (typeof reason !== 'string') return reply.code(400).send(reason);
    const cause = body?.['cause'];
    const mode = body?.['mode'] === 'unused' && (cause === undefined || UNUSED_CAUSES.includes(cause as UnusedCause))
      ? { kind: 'unused' as const, ...(cause ? { cause: cause as UnusedCause } : {}) }
      : body?.['mode'] === 'exception' && REFUND_CAUSES.includes(cause as RefundCause) ? { kind: 'exception' as const, cause: cause as RefundCause } : null;
    if (!mode) return reply.code(400).send({ error: 'invalid mode' });
    const r = await refundPayment(orderId, admin, mode, reason);
    switch (r.kind) {
      case 'refunded': return { pending: r.pending, payment: (await readPayment(orderId))! } satisfies RefundResponse;
      case 'noOrder': return reply.code(404).send({ error: '그런 주문이 없다' });
      case 'noProvider': return reply.code(409).send({ error: '이 서버는 그 결제사를 쓰지 않는다 — 관리자 API의 결제사 환경 변수를 확인한다' });
      case 'already': return reply.code(409).send({ error: '이미 환불된 주문이다' });
      case 'unpaid': return reply.code(409).send({ error: '돈이 들어오지 않은 주문이다' });
      case 'blocked': return reply.code(409).send({ error: '안 쓴 것으로 환불할 수 없다', check: r.check });
      case 'refused': return reply.code(502).send({ error: `결제사가 환불을 거절했다 — 거둔 것은 되돌렸다. ${r.message}` });
    }
  });

  app.post('/admin/users/:uid/pay-unblock', async (req, reply) => {
    const admin = await requireAdmin(req, reply, 'refund');
    if (!admin) return;
    const { uid } = req.params as { uid: string };
    if (!UUID.test(uid)) return reply.code(400).send({ error: 'invalid uid' });
    const reason = parseReason(req.body as Record<string, unknown> | undefined);
    if (typeof reason !== 'string') return reply.code(400).send(reason);
    const only = (req.body as { disputeId?: unknown } | undefined)?.disputeId;
    const disputes = await unblockPay(uid, admin, reason, typeof only === 'string' ? only : null);
    return disputes ? { disputes } satisfies PayUnblockResponse : reply.code(409).send({ error: '세고 있는 지불 거절이 없다' });
  });

  app.post('/admin/disputes/:id/judge', async (req, reply) => {
    const admin = await requireAdmin(req, reply, 'refund');
    if (!admin) return;
    const body = req.body as Record<string, unknown> | undefined;
    const reason = parseReason(body);
    if (typeof reason !== 'string') return reply.code(400).send(reason);
    const verdict = body?.['verdict'];
    if (verdict !== 'justified' && verdict !== 'unjustified') return reply.code(400).send({ error: 'invalid verdict' });
    const r = await judge((req.params as { id: string }).id, verdict, admin, reason);
    switch (r.result) {
      case 'ok': return { gold: r.gold } satisfies DisputeActionResponse;
      case 'notFound': return reply.code(404).send({ error: '그런 지불 거절이 없다' });
      case 'closed': return reply.code(409).send({ error: '우리가 이겼거나 은행의 문의뿐이라 판정할 것이 없다' });
      case 'same': return reply.code(409).send({ error: '이미 그렇게 판정했다' });
      case 'moved': return reply.code(409).send({ error: '그 사이 바뀌었다 — 다시 연다' });
    }
  });

  app.post('/admin/disputes/:id/debt', async (req, reply) => {
    const admin = await requireAdmin(req, reply, 'refund');
    if (!admin) return;
    const reason = parseReason(req.body as Record<string, unknown> | undefined);
    if (typeof reason !== 'string') return reply.code(400).send(reason);
    const r = await debt((req.params as { id: string }).id, admin, reason);
    switch (r.kind) {
      case 'ok': return { gold: r.gold } satisfies DisputeActionResponse;
      case 'notFound': return reply.code(404).send({ error: '그런 지불 거절이 없다' });
      case 'notJudged': return reply.code(409).send({ error: '「정당한 까닭이 없다」고 판정한 것만 빚을 남긴다' });
      case 'early': return reply.code(409).send({ error: '알린 뒤 14일이 지나지 않았다' });
      case 'nothing': return reply.code(409).send({ error: '남길 빚이 없다' });
      case 'moved': return reply.code(409).send({ error: '그 사이 바뀌었다 — 다시 연다' });
    }
  });

  /**
   * 계정 삭제 (2026-11-12) — 관리자만(`delete`). 본문 `{ reason, confirm }`, `confirm`은 그 계정의 이메일 그대로(없으면 uid).
   * 지우기 전 계정 전체가 감사 로그 `before`에 남는다(`deleteAccount`)
   */
  app.post('/admin/users/:uid/delete', async (req, reply) => {
    const admin = await requireAdmin(req, reply, 'delete');
    if (!admin) return;
    const { uid } = req.params as { uid: string };
    if (!UUID.test(uid)) return reply.code(400).send({ error: 'invalid uid' });
    const body = req.body as Record<string, unknown> | undefined;
    const reason = parseReason(body);
    if (typeof reason !== 'string') return reply.code(400).send(reason);
    const confirm = body?.['confirm'];
    if (typeof confirm !== 'string' || !confirm.trim()) return reply.code(400).send({ error: '확인 글자(confirm)가 없다 — 그 계정의 이메일을 적는다' });
    const r = await deleteAccount(uid, admin, reason, { confirm });
    if (!r.ok) return refuse(reply, r);
    return { auditId: r.auditId } satisfies DeleteAccountResponse;
  });

  /**
   * 시험 계정 일괄 삭제 (2026-11-23 기획자) — 관리자만(`delete`). 본문 `{ uids, reason, confirm }`(`confirm` = `삭제 {수}`).
   * **시험 계정만** 지우고, 한 계정씩 제 트랜잭션 · 감사 로그로(한 계정 삭제와 같은 함수) — 실패한 줄은 이유와 함께 돌려준다
   */
  app.post('/admin/users/delete-batch', async (req, reply) => {
    const admin = await requireAdmin(req, reply, 'delete');
    if (!admin) return;
    const body = req.body as Record<string, unknown> | undefined;
    const reason = parseReason(body);
    if (typeof reason !== 'string') return reply.code(400).send(reason);
    const uids = body?.['uids'];
    if (!Array.isArray(uids) || uids.length === 0) return reply.code(400).send({ error: 'uids가 비어 있다' });
    if (uids.length > DELETE_BATCH_MAX) return reply.code(400).send({ error: `한 번에 ${DELETE_BATCH_MAX}개까지` });
    if (!uids.every((u): u is string => typeof u === 'string' && UUID.test(u))) return reply.code(400).send({ error: 'invalid uid' });
    if (new Set(uids).size !== uids.length) return reply.code(400).send({ error: '같은 계정이 두 번 있다' });
    if (body?.['confirm'] !== deleteBatchConfirm(uids.length)) {
      return reply.code(400).send({ error: `확인 글자가 다르다 — 「${deleteBatchConfirm(uids.length)}」를 적는다` });
    }
    const out: DeleteBatchResponse = { deleted: [], failed: [] };
    for (const uid of uids) {
      const r = await deleteAccount(uid, admin, reason, { testOnly: true });
      if (r.ok) out.deleted.push({ uid, email: r.email, auditId: r.auditId });
      else out.failed.push({ uid, reason: r.reason });
    }
    return out;
  });

  // ── 이상 징후 (2026-11-12, `../anomaly.ts`) — 보기는 `view`, 닫기는 `anomaly`(관리자 · CS) ──

  /** 징후 목록 — `?status=open|ok|fixed|all`(기본 open) · `?kind=` · `?uid=` · `?test=1`(시험 계정도) · `?before=id`(다음 쪽) */
  app.get('/admin/anomalies', async (req, reply) => {
    if (!await requireAdmin(req, reply, 'view')) return;
    const q = req.query as Record<string, string | undefined>;
    const status = q['status'] || 'open';
    if (!['open', 'ok', 'fixed', 'all'].includes(status)) return reply.code(400).send({ error: 'invalid status' });
    const kind = q['kind'] || null;
    if (kind !== null && !ANOMALY_KINDS.includes(kind as AnomalyKind)) return reply.code(400).send({ error: 'invalid kind' });
    const uid = q['uid'] || null;
    if (uid !== null && !UUID.test(uid)) return reply.code(400).send({ error: 'invalid uid' });
    const before = q['before'] !== undefined ? Number(q['before']) : null;
    if (before !== null && !Number.isSafeInteger(before)) return reply.code(400).send({ error: 'invalid before' });
    return (await listAnomalies({
      status: status as 'open' | 'ok' | 'fixed' | 'all', kind: kind as AnomalyKind | null, uid, test: q['test'] === '1', before,
    })) satisfies AnomalyListResponse;
  });

  /** 징후 닫기 — 본문 `{ status: 'ok' | 'fixed', reason }`. 계정은 안 고친다(조치는 회수 · 정지 패널로) */
  app.post('/admin/anomalies/:id/resolve', async (req, reply) => {
    const admin = await requireAdmin(req, reply, 'anomaly');
    if (!admin) return;
    const id = Number((req.params as { id: string }).id);
    if (!Number.isInteger(id) || id <= 0) return reply.code(400).send({ error: 'invalid id' });
    const body = req.body as Record<string, unknown> | undefined;
    const reason = parseReason(body);
    if (typeof reason !== 'string') return reply.code(400).send(reason);
    const status = body?.['status'];
    if (status !== 'ok' && status !== 'fixed') return reply.code(400).send({ error: '처리(status)는 ok · fixed 중 하나' });
    const r = await resolveAnomaly(admin, id, status, reason);
    if (!r.ok) return refuse(reply, r);
    return { anomaly: r.anomaly, auditId: r.auditId } satisfies ResolveAnomalyResponse;
  });

  /** 한 계정의 변화 장부 — 계정 상세의 「변화 내역」. `?before=id`로 다음 쪽, `?scope=forge|market`이면 그 시설의 행동만(「대장간」 · 「상점」 탭) */
  app.get('/admin/users/:uid/ledger', async (req, reply) => {
    if (!await requireAdmin(req, reply, 'view')) return;
    const { uid } = req.params as { uid: string };
    if (!UUID.test(uid)) return reply.code(400).send({ error: 'invalid uid' });
    const q = req.query as Record<string, string | undefined>;
    const before = q['before'] !== undefined ? Number(q['before']) : null;
    if (before !== null && !Number.isSafeInteger(before)) return reply.code(400).send({ error: 'invalid before' });
    const scope = q['scope'] || null;
    if (scope !== null && scope !== 'forge' && scope !== 'market') return reply.code(400).send({ error: 'invalid scope' });
    return { rows: await listLedger(uid, before, scope) } satisfies LedgerResponse;
  });

  /** 「시즌」 메뉴(2026-12-26) — 지금 · 앞으로 셋의 날짜 · 명단 · 끝 칸 · 칸 표. 읽기만 */
  app.get('/admin/season', async (req, reply) => {
    if (!await requireAdmin(req, reply, 'view')) return;
    return readSeasons(Date.now());
  });

  /** 한 계정의 시장 아이템 낱개 추적표 — 계정 상세의 「상점」 탭(2026-11-12, `marketItems.ts`) */
  app.get('/admin/users/:uid/market-items', async (req, reply) => {
    if (!await requireAdmin(req, reply, 'view')) return;
    const { uid } = req.params as { uid: string };
    if (!UUID.test(uid)) return reply.code(400).send({ error: 'invalid uid' });
    return await listMarketUnits(uid) satisfies MarketUnitsResponse;
  });

  /** 한 계정의 지급 대조 — 계정 상세의 「지급 대조」 탭(2026-11-12, `grants.ts`) */
  /** 가챠 배열 (2026-11-13, `gacha.ts`) — 한 쪽 200칸, `page`가 없으면 다음 칸이 든 쪽. 읽기만 한다 */
  app.get('/admin/users/:uid/gacha', async (req, reply): Promise<AdminGachaResponse | undefined> => {
    if (!await requireAdmin(req, reply, 'view')) return;
    const { uid } = req.params as { uid: string };
    if (!UUID.test(uid)) return reply.code(400).send({ error: 'invalid uid' });
    const raw = (req.query as { page?: string }).page;
    const g = await readGacha(uid, raw !== undefined && /^\d+$/.test(raw) ? Number(raw) : null);
    if (!g) return reply.code(404).send({ error: 'no profile' });
    return g;
  });

  app.get('/admin/users/:uid/grants', async (req, reply) => {
    if (!await requireAdmin(req, reply, 'view')) return;
    const { uid } = req.params as { uid: string };
    if (!UUID.test(uid)) return reply.code(400).send({ error: 'invalid uid' });
    return { rows: await listGrants(uid) } satisfies GrantsResponse;
  });

  /** 감사 로그에 나온 관리자 이메일 — 화면의 거르기 목록 */
  app.get('/admin/audit/admins', async (req, reply) => {
    if (!await requireAdmin(req, reply, 'view')) return;
    return { admins: await listAuditAdmins() };
  });

  /**
   * 게임 데이터 — 화면이 id를 이름으로 풀고 운영 데이터 화면을 그리는 데 쓴다. **읽기 전용이다**
   * (정본은 엑셀 → `npm run extract`). 관리자 화면은 별도 저장소라 `@samchess/data`를 직접 못 들인다.
   */
  /**
   * 전투 현황 (2026-11-13) — 지금 벌어지고 있는 판을 계정과 상관없이(야전 · 공성전 · 도적떼 · 튜토리얼, `battles.ts`). 읽기만 한다.
   * 대전 서버에 못 닿으면 사람 대 사람 판만 빠지고 `rooms.ok: false`로 알린다.
   */
  app.get('/admin/battles', async (req, reply): Promise<AdminBattlesResponse | undefined> => {
    if (!await requireAdmin(req, reply, 'view')) return;
    return listLiveBattles();
  });

  /*
   * 시스템 (2026-11-13, `system.ts`) — 권한 `system`(관리자만). 읽기만 한다.
   * 상태 · 트래픽은 화면이 10 · 30초마다 묻는다. 점검은 DB · Auth를 여러 번 두드려 몇 초 걸리므로 누를 때만.
   */
  app.get('/admin/system/status', async (req, reply): Promise<AdminSystemStatus | undefined> => {
    if (!await requireAdmin(req, reply, 'system')) return;
    return readSystemStatus();
  });

  app.get('/admin/system/traffic', async (req, reply): Promise<AdminSystemTraffic | undefined> => {
    if (!await requireAdmin(req, reply, 'system')) return;
    return readSystemTraffic();
  });

  /** 입장 문턱 (2026-12-18, `store.ts`의 `setSeatCap`) — 본문 `{ cap: number | null, reason }`. 시스템에서 유일하게 쓰는 길이다 */
  app.post('/admin/system/seat-cap', async (req, reply) => {
    const admin = await requireAdmin(req, reply, 'system');
    if (!admin) return;
    const body = req.body as Record<string, unknown> | undefined;
    const reason = parseReason(body);
    if (typeof reason !== 'string') return reply.code(400).send(reason);
    const cap = body?.['cap'];
    if (!validSeatCap(cap)) return reply.code(400).send({ error: `문턱(cap)은 0 ~ ${SEAT_CAP_MAX}의 정수 또는 null` });
    return (await setSeatCap(admin, cap, reason)) satisfies SeatCapResponse;
  });

  /** 중원의 최대 방 수 (2026-12-28, `store.ts`의 `setRoomCap`) — 본문 `{ place, cap, reason }` */
  app.post('/admin/system/room-cap', async (req, reply) => {
    const admin = await requireAdmin(req, reply, 'system');
    if (!admin) return;
    const body = req.body as Record<string, unknown> | undefined;
    const reason = parseReason(body);
    if (typeof reason !== 'string') return reply.code(400).send(reason);
    const place = FIELD_ROOM_PLACES.find((p) => p === body?.['place']);
    const cap = body?.['cap'];
    if (!place || !validRoomCap(cap)) return reply.code(400).send({ error: `곳(place)은 ${FIELD_ROOM_PLACES.join(' · ')}, 최대 방 수(cap)는 0 ~ ${FIELD_ROOMS_MAX}의 정수` });
    return (await setRoomCap(admin, place, cap, reason)) satisfies RoomCapResponse;
  });

  /**
   * 점검 예약 (2026-12-18 기획자, `store.ts`의 `scheduleMaintenance` · 본체 `maintenance.ts`) — 목록 · 넣기 · 시작 전 취소.
   * 넣는 값은 ISO 시각 둘. 시작은 지금보다 뒤, 길이는 24시간까지(그보다 긴 것은 잘못 넣은 것으로 본다).
   */
  app.get('/admin/system/maintenance', async (req, reply): Promise<AdminMaintenanceList | undefined> => {
    if (!await requireAdmin(req, reply, 'system')) return;
    return listMaintenance();
  });

  app.post('/admin/system/maintenance', async (req, reply) => {
    const admin = await requireAdmin(req, reply, 'system');
    if (!admin) return;
    const body = req.body as Record<string, unknown> | undefined;
    const reason = parseReason(body);
    if (typeof reason !== 'string') return reply.code(400).send(reason);
    const [start, end] = [body?.['startAt'], body?.['endAt']].map((v) => (typeof v === 'string' && ISO_TIME.test(v) ? Date.parse(v) : NaN));
    if (!Number.isFinite(start) || !Number.isFinite(end)) return reply.code(400).send({ error: 'startAt · endAt은 ISO 시각' });
    if (start! <= Date.now()) return reply.code(400).send({ error: '시작은 지금보다 뒤여야 한다' });
    if (end! <= start! || end! - start! > MAINTENANCE_MAX_MS) return reply.code(400).send({ error: '끝은 시작보다 뒤, 길이는 24시간까지' });
    return (await scheduleMaintenance(admin, start!, end!, reason)) satisfies MaintenanceResponse;
  });

  app.post('/admin/system/maintenance/:id/cancel', async (req, reply) => {
    const admin = await requireAdmin(req, reply, 'system');
    if (!admin) return;
    const reason = parseReason(req.body as Record<string, unknown> | undefined);
    if (typeof reason !== 'string') return reply.code(400).send(reason);
    const id = (req.params as { id?: string }).id ?? '';
    if (!/^\d+$/.test(id)) return reply.code(400).send({ error: 'id는 정수' });
    const r = await cancelMaintenance(admin, id, reason);
    if (!r) return reply.code(409).send({ error: '없거나 이미 시작한 점검이다 — 시작한 점검은 지우지 않는다' });
    return r satisfies MaintenanceResponse;
  });

  app.get('/admin/system/checks', async (req, reply): Promise<AdminSystemChecks | undefined> => {
    if (!await requireAdmin(req, reply, 'system')) return;
    return readSystemChecks();
  });

  app.get('/admin/gamedata', async (req, reply) => {
    if (!await requireAdmin(req, reply, 'view')) return;
    const data: AdminGameData = {
      officers: OFFICERS, uniqueSkills: UNIQUE_SKILLS, tactics: TACTICS, tacticUpgrades: TACTIC_UPGRADES,
      academyTopics: Object.fromEntries(ACADEMY_TOPICS), equipment: EQUIPMENT, marketItems: MARKET_ITEMS, seasonItems: SEASON_ITEMS,
      collections: COLLECTIONS, buildings: BUILDINGS, cityLevels: CITY_LEVELS, economy: ECONOMY,
    };
    return data;
  });
}
