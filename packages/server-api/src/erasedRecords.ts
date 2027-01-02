/**
 * **지운 계정의 기록 사본** (2027-01-02 기획자) — 계정을 지우면 계정 본문(`profiles.data`) 밖의 표들도 cascade로 사라진다.
 * 90일 안에 되살릴 수 있게 지우기 직전의 줄을 `erased_records`에 담는다. 계정 본문 · 이메일은 감사 줄의 `before`에 있다(`accountErase.ts`).
 *
 * 감사 줄에 함께 싣지 않는 까닭 — 장부 · 방어 기록은 오래 한 계정이면 몇 MB라, 감사 로그 목록이 줄마다 그것을 읽게 된다.
 *
 * **계정에 거는 표를 새로 만들면 `KEPT`나 `NOT_KEPT`에 적는다** — 안 적으면 `test/accountErase.test.ts`가 떨어진다.
 * 되살릴 때는 `jsonb_populate_recordset(null::<표>, records->'<열쇠>')`로 DB 안에서 편다 — JS로 읽으면 `defense_log.seed`(bigint)가 뭉개질 수 있다.
 */
import type { PoolClient } from 'pg';

/** 담는 줄 — 열쇠는 표 이름, 값은 그 계정의 줄을 고르는 조건(`$1` = uid) */
export const KEPT: Readonly<Record<string, string>> = {
  mail_claims: 'uid = $1',
  daily_active: 'uid = $1',
  defense_log: 'defender_id = $1',
  wars: 'attacker = $1 or defender = $1',
  war_fees: 'uid = $1',
  ruins_scores: 'uid = $1',
  waves_scores: 'uid = $1',
  account_ledger: 'uid = $1',
  account_rejects: 'uid = $1',
  anomalies: 'uid = $1',
  market_items: 'uid = $1',
  roster_milestones: 'uid = $1',
  fight_log: 'uid = $1',
  account_consents: 'uid = $1',
};

/** 안 담는 표와 까닭 */
export const NOT_KEPT: Readonly<Record<string, string>> = {
  profiles: '감사 줄의 before에 있다',
  defenses: '계정을 쓸 때 다시 낸다(syncDefenses)',
  attack_power: '계정을 쓸 때 다시 낸다',
  rank_scores: '계정을 쓸 때 다시 낸다',
  presence: '접속하면 다시 생긴다',
  entry_queue: '접속하면 다시 생긴다',
};

/**
 * 지우는 트랜잭션 안에서, `auth.users` 줄을 잠근 뒤 · 지우기 전에 부른다. 잠근 동안에는 그 계정을 가리키는 새 줄이 못 들어와 빠지는 것이 없다.
 * `attacked` — 이 계정이 공격한 남의 방어 기록 번호. 그 줄은 남고 `attacker_id`만 비므로 번호만 있으면 다시 잇는다.
 */
export async function keepRecords(tx: Pick<PoolClient, 'query'>, uid: string, auditId: number): Promise<void> {
  const parts = Object.entries(KEPT).map(([table, where]) =>
    `'${table}', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from ${table} t where ${where})`);
  await tx.query(
    `insert into erased_records (audit_id, records)
     select $2, jsonb_build_object(${parts.join(', ')},
       'attacked', (select coalesce(jsonb_agg(id), '[]'::jsonb) from defense_log where attacker_id = $1))`, [uid, auditId]);
}
