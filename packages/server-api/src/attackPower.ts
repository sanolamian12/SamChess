/**
 * 공격대 전투력 표 (2026-12-17, `sql/schema.sql`의 `attack_power`) — 야전 목록이 **접속자 전원의 계정을 읽지 않고** 가까운 사람을 고르게 한다.
 *
 * 계정을 쓰는 트랜잭션 안에서 맞춘다(`profileStore.ts` — 수비군의 `defenses.ts`와 같은 자리 · 같은 규약). 전투력은 meta의 `warAttackView()`가
 * 내고 여기는 숫자를 옮겨 적기만 한다. **고르는 차례에만 쓴다** — 목록에 실리는 전투력 · 명단은 그 순간의 계정에서 다시 낸다(`war.ts`).
 */
import type { Pool, PoolClient } from 'pg';
import { migrateProfile, warAttackView } from '@samchess/meta';
import type { PlayerProfile } from '@samchess/meta';

/** 그 계정의 공격대 전투력 — 성립하지 않으면 `null`(줄이 없다) */
export function attackPowerOf(profile: PlayerProfile | null): number | null {
  if (!profile) return null;
  try {
    return warAttackView(profile)?.power ?? null;
  } catch {
    return null;
  }
}

/** `before` → `after`로 바뀌었을 때만 쓴다 — 계정 쓰기는 AI 대전의 수 하나마다 온다. `force`는 읽지 않고 덮어쓰는 길(`saveProfileTrusted`) */
export async function syncAttackPower(
  tx: PoolClient, uid: string, before: PlayerProfile | null, after: PlayerProfile, opts: { force?: boolean } = {},
): Promise<void> {
  const next = attackPowerOf(after);
  if (!opts.force && next === attackPowerOf(before)) return;
  if (next === null) { await tx.query('delete from attack_power where uid = $1', [uid]); return; }
  await tx.query(
    'insert into attack_power (uid, power) values ($1, $2) on conflict (uid) do update set power = excluded.power', [uid, next]);
}

/** 한 번에 읽는 계정 수 — `refreshAttackPower`가 전체를 한꺼번에 메모리에 올리지 않게 */
const REFRESH_PAGE = 500;

/**
 * 모든 계정을 지금 계수로 다시 재어 다른 줄만 고친다 — `npm run db:migrate`가 부른다. 이 표 전의 계정은 줄이 없고,
 * 계수(`SQUAD_POWER_MODEL`)가 바뀌어도 계정이 그대로면 `syncAttackPower`가 안 쓴다(쓰기 전 · 후를 둘 다 새 계수로 잰다). 다시 돌려도 안전하다.
 */
export async function refreshAttackPower(db: Pool): Promise<{ scanned: number; fixed: number }> {
  let after = '00000000-0000-0000-0000-000000000000';
  let scanned = 0;
  let fixed = 0;
  for (;;) {
    const rows = (await db.query<{ uid: string; data: unknown; power: number | null }>(
      `select p.uid, p.data, a.power from profiles p left join attack_power a on a.uid = p.uid
        where p.uid > $1 order by p.uid limit $2`, [after, REFRESH_PAGE])).rows;
    if (rows.length === 0) return { scanned, fixed };
    for (const r of rows) {
      const now = attackPowerOf(migrateProfile(r.data));
      if (now === r.power) continue;
      // 그사이 계정이 써서 줄이 바뀌었으면 건드리지 않는다 — 읽은 그 값일 때만
      const done = now === null ? await db.query('delete from attack_power where uid = $1 and power = $2', [r.uid, r.power])
        : r.power === null ? await db.query(
          'insert into attack_power (uid, power) select $1, $2 where exists (select 1 from profiles where uid = $1) on conflict do nothing', [r.uid, now])
          : await db.query('update attack_power set power = $2 where uid = $1 and power = $3', [r.uid, now, r.power]);
      fixed += done.rowCount ?? 0;
    }
    scanned += rows.length;
    after = rows[rows.length - 1]!.uid;
  }
}

/**
 * 가까운 차례로 선 후보를 `step`명 읽어 `want`명이 차면 멈춘다 — 대개 첫 묶음에서 끝난다.
 * 모자라면 두 배씩 더 읽으므로(왕복 수가 사람 수만큼 늘지 않는다), 앞쪽에 지금 싸울 수 없는 사람이 몰려 있어도 목록이 비지 않는다.
 */
export async function takeNearest<C, T>(
  cands: readonly C[], want: number, step: number, load: (chunk: readonly C[]) => Promise<readonly T[]>,
): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0, n = step; i < cands.length && out.length < want; i += n, n *= 2) {
    // `i += n`은 방금 읽은 만큼이다 — 그 뒤에 묶음을 키운다
    out.push(...await load(cands.slice(i, i + n)));
  }
  return out;
}
