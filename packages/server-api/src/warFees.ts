/**
 * **선전포고 방의 참가비 기록 — 대전 서버가 갑자기 죽어도 돌려준다** (2026-12-18 기획자, 표 `war_fees`)
 *
 * 방은 대전 서버의 메모리에만 있다. 신호를 받고 꺼지면 방을 닫고 양쪽에 돌려주지만(점검 공지), **신호 없이 죽으면** 방이 그대로 사라져
 * 방이 열릴 때 빠진 참가비 · 아이템이 돌아오지 않았다. 그래서 빠질 때 진영마다 한 줄을 적고(`mark`), 정산 · 환불이 그 줄을 닫는다(`close`) —
 * **둘 다 계정을 고치는 그 트랜잭션에서**(`onWrite`). 대전 서버가 다시 뜨면 닫히지 않은 줄을 찾아 그 진영에 돌려준다(`refundOrphans`).
 *
 * - 줄은 아이템을 뺄 때(`items`) 처음 선다 — 참가비(`spend`)보다 먼저다. 둘 사이에 죽으면 안 낸 참가비까지 돌려주게 되는데, 그 틈은
 *   몇 밀리초이고 잃는 쪽이 플레이어가 아니다. 반대로 두면 그 틈에 낸 것을 잃는다.
 * - 판이 끝나 정산을 다 보낸 뒤 방은 `end`를 부른다 — 자리를 비워 정산을 안 받은 진영(먼저 나가 진 사람)의 줄도 닫는다.
 *   그게 없으면 다음에 대전 서버가 뜰 때 진 판의 참가비를 돌려받는다.
 */
import type { PlayerProfile } from '@samchess/meta';
import type { OfficerId } from '@samchess/rules';
import type { PoolClient } from 'pg';
import { pool } from './db.ts';
import { applyGrainAction } from './profileStore.ts';
import type { OnWrite } from './profileStore.ts';

export type WarSide = 'P1' | 'P2';
export interface WarSeat { id: string; side: WarSide }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 요청 몸의 `war`를 거른다 — 모르는 모양은 `null`(기록 없이 예전처럼 돈다) */
export function warSeatOf(v: unknown): WarSeat | null {
  const w = v as { id?: unknown; side?: unknown } | null;
  return w && typeof w.id === 'string' && UUID.test(w.id) && (w.side === 'P1' || w.side === 'P2') ? { id: w.id, side: w.side } : null;
}

/** 빠졌다 — 줄을 세운다(이미 있으면 그대로) */
export const markFee = (war: WarSeat, uid: string, officers: readonly OfficerId[]): OnWrite => async (tx) => {
  await tx.query(
    `insert into war_fees (war_id, side, uid, officers) values ($1, $2, $3, $4) on conflict (war_id, side) do nothing`,
    [war.id, war.side, uid, JSON.stringify(officers)]);
};

/** 정산 · 환불했다 — 줄을 닫는다(없거나 이미 닫혔으면 그대로) */
export const closeFee = (war: WarSeat, how: 'result' | 'refund'): OnWrite => async (tx) => {
  await tx.query(`update war_fees set settled_at = now(), how = $3 where war_id = $1 and side = $2 and settled_at is null`, [war.id, war.side, how]);
};

/** 판이 끝났다 — 아직 열린 줄을 돌려주지 않고 닫는다. 닫은 줄 수 */
export async function endWarFees(warId: string): Promise<number> {
  const r = await pool.query(`update war_fees set settled_at = now(), how = 'end' where war_id = $1 and settled_at is null`, [warId]);
  return r.rowCount ?? 0;
}

/**
 * **주인 없는 줄을 돌려준다** — 대전 서버가 켤 때 부른다. `beforeMs`(그 서버가 켠 시각)보다 먼저 선 열린 줄은 이제 살아 있는 방이 없다.
 * 줄마다 계정 하나를 고친다: 참가비 · 아이템을 돌려주고(`refund` — 방이 접힐 때와 같은 길) 같은 트랜잭션에서 줄을 닫는다.
 * 그새 다른 쪽이 닫았으면 그 계정 쓰기를 되감는다. 돌려준 줄 수.
 */
export async function refundOrphans(beforeMs: number): Promise<number> {
  const r = await pool.query<{ war_id: string; side: WarSide; uid: string; officers: unknown }>(
    `select war_id::text, side, uid::text, officers from war_fees where settled_at is null and created_at < $1 order by created_at`,
    [new Date(beforeMs)]);
  let done = 0;
  for (const row of r.rows) {
    const officers = (Array.isArray(row.officers) ? row.officers : []).filter((o): o is OfficerId => typeof o === 'string');
    const claim: OnWrite = async (tx: PoolClient) => {
      const u = await tx.query(`update war_fees set settled_at = now(), how = 'orphan' where war_id = $1 and side = $2 and settled_at is null`, [row.war_id, row.side]);
      if (!u.rowCount) throw new AlreadyClosed();
    };
    try {
      const p: PlayerProfile | null = await applyGrainAction(row.uid, Math.max(1, officers.length), 'refund', { officers, onWrite: claim });
      // 계정이 없으면(지워졌다) 줄만 닫는다
      if (!p) await pool.query(`update war_fees set settled_at = now(), how = 'orphan' where war_id = $1 and side = $2 and settled_at is null`, [row.war_id, row.side]);
      else done += 1;
    } catch (e) {
      if (e instanceof AlreadyClosed) continue;
      console.error(`[war-fees] 돌려주지 못했다 — war=${row.war_id} side=${row.side}`, e instanceof Error ? e.message : e);
    }
  }
  if (done) console.warn(`[war-fees] 사라진 선전포고 방 — ${done}개 진영에 참가비 · 아이템을 돌려줬다`);
  return done;
}

class AlreadyClosed extends Error {}
