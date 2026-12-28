/**
 * 싸우는 판의 기록 표 (2026-12-17, `sql/schema.sql`의 `fight_log`) — AI 대전 · 공성전 · 도적떼가 **한 수마다 계정을 통째로 읽고 쓰지 않게** 한다.
 *
 * 그전에는 사람이 낸 의도를 `profiles.data`(장수 60명이면 30KB, 260명이면 117KB) 안에 덧붙였다 — 한 판에 약 60번. DB에서 나가는 양이
 * Supabase 요금의 가장 큰 몫이었다. 이제 싸우는 동안의 의도는 이 표에만 있다.
 *
 *  · **판의 있고 없음은 계정이 정한다**(`aiBattle.status` · `raid.status`). 이 표는 거기서 의도만 떼어 낸 것이다.
 *  · 계정을 읽는 트랜잭션(`profileStore.ts`)이 붙이고(`joinFights`) 쓸 때 다시 뗀다(`splitFights`) — meta의 규칙은 이 표를 모른다.
 *  · 덧붙이기만 `appendFight`가 이 표 한 줄로 끝낸다. 판을 다시 돌려 볼 값(`setup`)을 함께 들고 있어 계정이 필요 없다.
 *    계정이 바뀔 때마다 `setup`도 맞춘다 — 도적떼의 명단은 계정에서 다시 만드는 값이다(`raidSetupOf`).
 *  · 표가 생기기 전에 시작한 판은 계정 안의 의도를 그대로 쓰고, 다음에 쓸 때 이리로 옮겨 온다.
 *
 * **계정의 행을 먼저, 이 표의 행을 나중에 잠근다.** 덧붙이기는 이 표만 만지므로 서로 물리지 않는다.
 * `db.ts`를 부르지 않는다(받은 연결로만) — 회귀가 이 파일을 부를 수 있게.
 */
import { RAID_ABANDON_MS, aiAbandonMs, fightingAi, raidSetupOf } from '@samchess/meta';
import type { AiBattleState, PlayerProfile, RaidSetup } from '@samchess/meta';
import type { Intent } from '@samchess/rules';
import { sameJson } from './sameJson.ts';

/** `Pool` · `PoolClient`에서 여기가 쓰는 부분 */
export interface FightDb {
  query(sql: string, params: unknown[]): Promise<{ rows: unknown[]; rowCount: number | null }>;
}

export type Fight = { key: string; intents: Intent[] } & (
  | { kind: 'ai'; setup: AiBattleState }
  | { kind: 'raid'; setup: RaidSetup });
export type FightKind = Fight['kind'];
type FightOf<K extends FightKind> = Extract<Fight, { kind: K }>;

/** 이 판이 방치로 정산되는 시각 */
export const abandonAt = (f: Fight): number => (f.setup.startedAt ?? 0) + (f.kind === 'ai' ? aiAbandonMs(f.setup) : RAID_ABANDON_MS);

/** 어느 판의 줄인가 — 시드와 시작 시각. 계정의 판과 다르면 지난 판의 줄이다 */
const keyOf = (b: { seed?: unknown; startedAt?: unknown }): string => `${String(b.seed)}-${String(b.startedAt)}`;

interface RawFights {
  aiBattle?: { status?: unknown; seed?: unknown; startedAt?: unknown };
  raid?: { status?: unknown; battle?: { seed?: unknown; startedAt?: unknown } };
}

/** DB에 적힌 계정이 싸우는 중인가 — 아니면 이 표를 안 읽는다 */
export function isFighting(raw: unknown): boolean {
  const p = raw as RawFights | null;
  return p?.aiBattle?.status === 'fighting' || p?.raid?.status === 'fighting';
}

/** 계정에서 의도를 뗀다 — `data`는 `profiles`에, `fights`는 이 표에. 다시 돌릴 값을 못 만드는 판은 떼지 않는다(계정에 그대로) */
export function splitFights(profile: PlayerProfile): { data: PlayerProfile; fights: Fight[] } {
  const fights: Fight[] = [];
  let data = profile;
  const ai = fightingAi(profile);
  if (ai && ai.startedAt !== undefined && ai.entries) {
    const { intents, ...setup } = ai;
    fights.push({ kind: 'ai', key: keyOf(ai), setup, intents: intents ?? [] });
    data = { ...data, aiBattle: setup };
  }
  const raid = profile.raid;
  const raidSetup = raidSetupOf(profile);
  if (raid?.battle && raidSetup) {
    const { intents, ...battle } = raid.battle;
    fights.push({ kind: 'raid', key: keyOf(battle), setup: raidSetup, intents: intents ?? [] });
    data = { ...data, raid: { ...raid, battle } };
  }
  return { data, fights };
}

/** `splitFights`의 반대 — 되접기 **전** 원본에 의도를 도로 붙인다. 지난 판의 줄이면 안 붙인다 */
export function joinFights(raw: unknown, fights: readonly Fight[]): unknown {
  if (fights.length === 0) return raw;
  const p = raw as RawFights;
  let out: RawFights = p;
  for (const f of fights) {
    if (f.kind === 'ai' && p.aiBattle?.status === 'fighting' && keyOf(p.aiBattle) === f.key) {
      out = { ...out, aiBattle: { ...p.aiBattle, intents: f.intents } as NonNullable<RawFights['aiBattle']> };
    }
    if (f.kind === 'raid' && p.raid?.status === 'fighting' && p.raid.battle && keyOf(p.raid.battle) === f.key) {
      out = { ...out, raid: { ...p.raid, battle: { ...p.raid.battle, intents: f.intents } as NonNullable<NonNullable<RawFights['raid']>['battle']> } };
    }
  }
  return out;
}

/** 계정의 행을 잠근 트랜잭션에서 — 그 계정의 줄을 잠그고 읽는다 */
export async function lockFights(tx: FightDb, uid: string): Promise<Fight[]> {
  return (await tx.query('select kind, key, setup, intents from fight_log where uid = $1 order by kind for update', [uid])).rows as Fight[];
}

/** 쓰지 않고 들여다보는 자리(관리자) — 계정마다의 줄 */
export async function readFights(db: FightDb, uids: readonly string[]): Promise<Map<string, Fight[]>> {
  const out = new Map<string, Fight[]>();
  if (uids.length === 0) return out;
  const rows = (await db.query('select uid, kind, key, setup, intents from fight_log where uid = any($1::uuid[])', [uids])).rows as (Fight & { uid: string })[];
  for (const { uid, ...fight } of rows) out.set(uid, [...(out.get(uid) ?? []), fight as Fight]);
  return out;
}

/** 계정을 쓴 트랜잭션에서 — 표를 계정과 맞춘다. 끝난 판은 지우고, 그대로인 줄은 안 쓴다 */
export async function writeFights(tx: FightDb, uid: string, before: readonly Fight[], after: readonly Fight[]): Promise<void> {
  for (const b of before) {
    if (!after.some((a) => a.kind === b.kind)) await tx.query('delete from fight_log where uid = $1 and kind = $2', [uid, b.kind]);
  }
  for (const a of after) {
    const b = before.find((x) => x.kind === a.kind);
    if (b && b.key === a.key && sameJson(a.setup, b.setup) && sameJson(a.intents, b.intents)) continue;
    await tx.query(
      `insert into fight_log (uid, kind, key, setup, intents) values ($1, $2, $3, $4, $5)
       on conflict (uid, kind) do update set key = excluded.key, setup = excluded.setup, intents = excluded.intents`,
      [uid, a.kind, a.key, JSON.stringify(a.setup), JSON.stringify(a.intents)]);
  }
}

/** 겹친 덧붙이기를 다시 해 보는 횟수 — 화면은 한 번에 하나만 보내므로 보통 첫 번에 끝난다 */
const APPEND_TRIES = 3;

/**
 * 싸우는 판에 덧붙인다 — **계정을 읽지 않는다.** `step`이 규칙(meta)을 부르고 **새로 붙는 수만** `fresh`로 돌려준다.
 * 잠그지 않는다: 읽은 그 길이일 때만 붙이고, 그새 바뀌었으면 다시 읽는다(재생하는 동안 줄을 붙들지 않는다).
 *
 * `null`이면 여기서 답할 수 없는 판이다 — 줄이 없거나(끝났다 · 이 표 전의 판) 방치 60분이 지났다. 부르는 쪽이 계정을 읽는 길로 간다.
 */
export async function appendFight<K extends FightKind, T>(
  db: FightDb, uid: string, kind: K, nowMs: number,
  step: (fight: FightOf<K>) => { value: T; fresh: readonly Intent[] },
): Promise<T | null> {
  for (let i = 0; i < APPEND_TRIES; i++) {
    const row = (await db.query('select kind, key, setup, intents from fight_log where uid = $1 and kind = $2', [uid, kind])).rows[0];
    if (!row) return null;
    const fight = row as FightOf<K>;
    if (nowMs >= abandonAt(fight as Fight)) return null;
    const { value, fresh } = step(fight);
    if (fresh.length === 0) return value;
    const done = await db.query(
      `update fight_log set intents = intents || $4::jsonb
        where uid = $1 and kind = $2 and key = $3 and jsonb_array_length(intents) = $5`,
      [uid, kind, fight.key, JSON.stringify(fresh), fight.intents.length]);
    if (done.rowCount) return value;
  }
  return null;
}
