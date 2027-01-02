/**
 * **본인이 지우는 계정** · **지운 계정의 사본 지우기** (2027-01-02 기획자, `history/2027-01-02b_홈페이지_개인정보_초안.md`).
 *
 * ① `eraseOwnAccount` — 게임 안 [계정 삭제](`POST /account/delete`). 관리자의 `deleteAccount`(`admin/store.ts`)와 같은 일이다: `auth.users` 한 줄을
 *    지우면 계정의 표가 따라가고, 감사 로그 `account.delete`에 지우기 전 계정 전체가 **같은 트랜잭션**으로 남는다. 자격은 `self`다 —
 *    누른 사람 칸에는 이메일을 안 적는다(적으면 90일 뒤에도 남는다). 결제 기록은 외래 키가 없어 그대로 남는다(5년).
 *
 *    지금 지울 수 없는 때 — 모두 곧 풀린다:
 *     · `account.fighting` 사람과 하는 판(선전포고 · 비무대 · 영웅결집)이 걸려 있다. 상대가 있는 판이라 끝난 뒤에 지운다.
 *       혼자 하는 판(AI 대전 · 공성전 · 도적떼 · 중원)은 막지 않는다 — 계정과 함께 사라진다.
 *     · `account.paying` 결제가 처리 중이다 · `account.justPaid` 방금 결제가 끝나 물건을 받았다(산 줄 모르고 지우지 않게 한 번 멈춘다).
 *       닫고 온 결제창은 여기서 닫는다 — 지운 뒤에 결제되면 줄 곳이 없다.
 *     · `account.staff` 관리자 · CS 계정.
 *
 * ② `purgeErasedCopies` — 지운 지 `ERASED_COPY_DAYS`일이 지난 사본(계정 내용 · 이메일)을 비운다. **감사 줄 자체는 남는다**(누가 · 언제 · 왜).
 *    그 계정에 했던 다른 조정의 전후 값도 그 계정의 내용이라 함께 비운다. **그 계정에게 보낸 개인 우편**도 지우고(전체 우편은 그대로), 감사 줄
 *    `mail.send`에 적힌 우편의 글도 뺀다. 계정 밖 표의 사본(`erasedRecords.ts`)도 지운다 — 이것들은 표지(`purgedAt`)가 아니라 「지운 지 90일이 지났고 지금 없는 계정인가」로 골라, 늦게 온 것도 다음 번에 지운다. 이상 징후 점검과 **따로** 돈다 — 점검이 실패해도 약속한 기한은 지킨다.
 *    마지막 실행 · 실패는 `game_settings`의 `erased_purge`에 적고, 관리자 「시스템 · 점검」이 읽는다(`infraCheck.ts`).
 */
import { ADMIN_ROLES, ERASED_COPY_DAYS, STARTER_ORDER_HOLD_MINUTES, WAR_ANSWER_MS, WAR_JOIN_MS, isWarOpen, warStatusAt } from '@samchess/meta';
import type { PlayerProfile, WarStatus } from '@samchess/meta';
import { withCheckout } from './checkout.ts';
import { pool } from './db.ts';
import { BEGIN } from './dbOptions.ts';
import { keepRecords } from './erasedRecords.ts';
import { activeProvider } from './pay/config.ts';
import { closeOrder } from './pay/openOrders.ts';
import { openOrders } from './pay/orders.ts';

/** 본인이 지운 줄의 「누가」 — 이메일 대신 */
export const SELF_LABEL = '(본인)';
/** 사람과 하는 판이 이보다 오래 걸려 있으면 사라진 방으로 본다 — 대전 서버가 다시 뜰 때까지 삭제를 막지 않는다 */
const FIGHT_STALE_MS = 3 * 60 * 60_000;
const PURGE_EVERY_MS = 60 * 60_000;
const PURGE_KEY = 'erased_purge';

export type EraseResult = { ok: true } | { ok: false; status: 400 | 404 | 409; code: string; reason: string };

const no = (status: 400 | 404 | 409, code: string, reason: string): EraseResult => ({ ok: false, status, code, reason });
const PAYING = no(409, 'account.paying', '결제가 처리 중입니다. 잠시 뒤에 다시 해 주세요');

/** 열어 둔 결제창을 모두 닫는다 — 못 닫으면 그 까닭 */
async function closeCheckouts(uid: string): Promise<EraseResult | null> {
  for (const order of await openOrders(uid, null, STARTER_ORDER_HOLD_MINUTES)) {
    const out = await closeOrder(order, activeProvider());
    if (out.kind === 'granted' || out.kind === 'already') return no(409, 'account.justPaid', '방금 결제가 끝나 상품이 들어왔습니다. 확인한 뒤 다시 해 주세요');
    if (out.kind !== 'failed') return PAYING;
  }
  return null;
}

/** `confirm`은 그 계정의 이메일(없으면 uid) — 화면이 두 번 묻지만, 잘못 나간 요청 하나로 지워지지 않게 서버도 본다 */
export async function eraseOwnAccount(uid: string, confirm: string): Promise<EraseResult> {
  // 확인 글자가 틀린 요청은 결제창도 안 닫는다
  const me = (await pool.query<{ email: string | null }>('select email from auth.users where id = $1', [uid])).rows[0];
  if (!me) return no(404, 'account.gone', '없는 계정입니다');
  if (confirm.trim().toLowerCase() !== (me.email ?? uid).toLowerCase()) return no(400, 'account.confirm', '확인 글자가 계정과 다릅니다');
  const pay = await closeCheckouts(uid);
  if (pay) return pay;

  return withCheckout(() => pool.connect(), '본인 계정 삭제', async (tx): Promise<EraseResult> => {
    try {
      await tx.query(BEGIN);
      const stop = async (r: EraseResult): Promise<EraseResult> => { await tx.query('rollback'); return r; };
      // 잠그는 순서는 다른 쓰기와 같다 — 선전포고(`war.ts`) → 계정 행(`mutateProfile`) → `auth.users`. 거꾸로면 서로 기다리다 멈춘다
      await tx.query('select pg_advisory_xact_lock(hashtext($1))', [`war:${uid}`]);
      const data = (await tx.query<{ data: PlayerProfile }>('select data from profiles where uid = $1 for update', [uid])).rows[0]?.data ?? null;
      const cur = (await tx.query<{ email: string | null; role: string | null; created_at: Date }>(
        `select email, raw_app_meta_data->>'role' as role, created_at from auth.users where id = $1 for update`, [uid])).rows[0];
      if (!cur) return await stop(no(404, 'account.gone', '없는 계정입니다'));
      if ((ADMIN_ROLES as readonly (string | null)[]).includes(cur.role)) return await stop(no(409, 'account.staff', '운영 계정은 여기서 지울 수 없습니다'));

      const now = Date.now();
      const wars = (await tx.query<{ status: WarStatus; created_at: Date; accepted_at: Date | null; live: boolean }>(
        `select w.status, w.created_at, w.accepted_at,
                exists (select 1 from war_fees f where f.war_id = w.id and f.settled_at is null) as live
           from wars w where (w.attacker = $1 or w.defender = $1) and w.created_at > $2`,
        [uid, new Date(now - FIGHT_STALE_MS - WAR_ANSWER_MS - WAR_JOIN_MS)])).rows;
      const atWar = wars.some((w) => w.live || isWarOpen(warStatusAt(
        { status: w.status, createdAt: w.created_at.getTime(), acceptedAt: w.accepted_at?.getTime() ?? null }, now)));
      const inRoom = (data?.jungwon?.arena ?? []).some((a) => a.at > now - FIGHT_STALE_MS);
      if (atWar || inRoom) return await stop(no(409, 'account.fighting', '다른 사람과 하는 대전이 끝나지 않았습니다. 끝난 뒤에 다시 해 주세요'));
      // 위에서 닫은 뒤 다른 기기가 새 결제창을 열었다
      const opened = await tx.query(
        `select 1 from payment_orders where uid = $1 and status = 'created' and created_at > now() - make_interval(mins => $2) limit 1`,
        [uid, STARTER_ORDER_HOLD_MINUTES]);
      if (opened.rowCount) return await stop(PAYING);

      const audit = (await tx.query<{ id: string }>(
        `insert into admin_audit_log (admin_uid, admin_email, admin_role, target_uid, action, params, reason, before)
         values ($1, $2, 'self', $1, 'account.delete', $3, '본인이 게임 안에서 지웠다', $4) returning id`,
        [uid, SELF_LABEL, JSON.stringify({ email: cur.email }),
          JSON.stringify({ email: cur.email, createdAt: cur.created_at.toISOString(), profile: data })])).rows[0]!;
      await keepRecords(tx, uid, Number(audit.id));
      await tx.query('delete from auth.users where id = $1', [uid]);
      await tx.query('commit');
      return { ok: true };
    } catch (e) {
      await tx.query('rollback').catch(() => {});
      throw e;
    }
  });
}

// ── 사본 지우기 ───────────────────────────────────────────────

/** 마지막 실행 — `okAt`은 성공한 것만. 실패하면 `error`가 차고 `okAt`은 그대로다 */
export interface PurgeRun { okAt: string | null; purged: number; error: string | null }

const writeRun = (run: PurgeRun): Promise<unknown> => pool.query(
  `insert into game_settings (key, value, updated_at) values ($1, $2::jsonb, now())
   on conflict (key) do update set value = excluded.value, updated_at = now()`, [PURGE_KEY, JSON.stringify(run)]);

export async function lastPurge(): Promise<PurgeRun | null> {
  return (await pool.query<{ value: PurgeRun }>('select value from game_settings where key = $1', [PURGE_KEY])).rows[0]?.value ?? null;
}

/** 아직 사본이 남은 삭제 줄 — 수와 가장 오래된 것 */
export async function erasedCopies(): Promise<{ count: number; oldest: Date | null }> {
  const r = (await pool.query<{ n: string; oldest: Date | null }>(
    `select count(*) as n, min(at) as oldest from admin_audit_log where action = 'account.delete' and not params ? 'purgedAt'`)).rows[0]!;
  return { count: Number(r.n), oldest: r.oldest };
}

/** 기한이 지난 사본을 비운다 — 비운 계정 수. 여러 대가 함께 불러도 한 번만 비운다(`purgedAt`이 표지다) */
export async function purgeErasedCopies(): Promise<number> {
  try {
    const r = await pool.query<{ n: string }>(
      `with due as (
         select distinct target_uid as uid from admin_audit_log d
          where action = 'account.delete' and at < now() - make_interval(days => $1) and target_uid is not null
            and not exists (select 1 from auth.users u where u.id = d.target_uid)
       ), gone as (
         update admin_audit_log
            set before = null, after = null,
                params = (params - 'email') || jsonb_build_object('purgedAt', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
          where action = 'account.delete' and not params ? 'purgedAt' and at < now() - make_interval(days => $1)
          returning target_uid
       ), rest as (
         update admin_audit_log l
            set before = null, after = null,
                params = case when l.action = 'mail.send' then l.params - 'title' - 'body' else l.params end
           from due
          where l.target_uid = due.uid and l.action <> 'account.delete'
            and (l.before is not null or l.after is not null or (l.action = 'mail.send' and l.params ?| array['title', 'body']))
       ), letters as (
         delete from mail m using due where m.target_uid = due.uid
       ), records as (
         delete from erased_records r using admin_audit_log l where l.id = r.audit_id and l.at < now() - make_interval(days => $1)
       )
       select count(*) as n from gone`, [ERASED_COPY_DAYS]);
    const purged = Number(r.rows[0]!.n);
    await writeRun({ okAt: new Date().toISOString(), purged, error: null });
    return purged;
  } catch (e) {
    const prev = await lastPurge().catch(() => null);
    await writeRun({ okAt: prev?.okAt ?? null, purged: 0, error: String(e) }).catch(() => {});
    throw e;
  }
}

/** 게임 API가 1시간마다 — 뜬 지 1분 30초 뒤 처음. 시험용 서버(`SAMCHESS_ANOMALY_SCAN=off`)에서는 안 돈다 */
export function startPurgeTimer(): void {
  if (process.env['SAMCHESS_ANOMALY_SCAN'] === 'off') return;
  const run = (): void => {
    purgeErasedCopies()
      .then((n) => { if (n > 0) console.log(`[erase] 지운 지 ${ERASED_COPY_DAYS}일이 지난 계정 ${n}개의 사본을 비웠다`); })
      .catch((e) => console.error('[erase] 사본 지우기 실패', e));
  };
  setTimeout(run, 90_000).unref();
  setInterval(run, PURGE_EVERY_MS).unref();
}
