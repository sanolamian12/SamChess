/**
 * 순위 점수 표 (2026-12-17, `sql/schema.sql`의 `rank_scores`) — 랭킹 · 공성전 도시 목록이 **모든 계정을 통째로 읽지 않게** 한다.
 *
 * 계정을 쓰는 트랜잭션 안에서 맞춘다(`profileStore.ts` — `defenses.ts` · `attackPower.ts`와 같은 자리). 점수는 meta가 내고
 * (`battleRankRow` · `cityRankRow` · `collectionRankRow`) 여기는 옮겨 적기만 한다. 점수 가운데 시간이 흘러 저절로 바뀌는 것은 없다 —
 * 그런 값을 랭킹에 들이면 이 표는 그 계정이 다시 써질 때까지 낡는다.
 *
 * 차례를 정하는 규칙의 정본은 meta의 `sortBattleRows` · `sortCityRows` · `collectionRankRows`이고, 아래 `RANK_ORDER`는 그것을 SQL로 옮긴 것이다 —
 * 둘이 같은 차례를 내는지 `test/rankScores.test.ts`가 본다.
 */
import type { Pool, PoolClient } from 'pg';
import { battleRankRow, cityRankRow, collectionRankRow, migrateProfile } from '@samchess/meta';
import type { PlayerProfile, RankBoard } from '@samchess/meta';

/** 표의 한 줄(uid 빼고) — 칸 이름이 곧 열 이름이다 */
export interface RankScore {
  city_name: string;
  // 전투 — 공격대 전적(수성 성공은 방어 기록에서 그때 센다, `defense.ts`)
  points: number; plays: number; wins: number; draws: number; losses: number; kills: number;
  // 도시화
  city_total: number; city_level: number; officers: number; maturity: number;
  // 컬렉션
  clx_points: number; clx_done: number; clx_cards: number; clx_items: number; clx_at: number;
}

export function rankScoreOf(profile: PlayerProfile): RankScore {
  const b = battleRankRow(profile);
  const c = cityRankRow(profile);
  const x = collectionRankRow(profile);
  return {
    city_name: profile.cityName,
    points: b.total, plays: b.tally.plays, wins: b.tally.wins, draws: b.tally.draws, losses: b.tally.losses, kills: b.tally.kills,
    city_total: c.total, city_level: c.cityLevel, officers: c.officers, maturity: c.maturity,
    clx_points: x.points, clx_done: x.done, clx_cards: x.cards, clx_items: x.items, clx_at: x.lastAt,
  };
}

/** 분야마다 — 줄에 서는 조건(열 하나의 비교, 도시화는 모두 선다) · 차례(앞의 것이 같으면 다음 것) */
export const RANK_ORDER: Record<RankBoard, { in: string; by: readonly (readonly [keyof RankScore, 'asc' | 'desc'])[] }> = {
  battle: { in: 'plays > 0', by: [['points', 'desc'], ['wins', 'desc'], ['kills', 'desc'], ['city_name', 'asc']] },
  city: { in: 'city_level > 0', by: [['city_total', 'desc'], ['city_level', 'desc'], ['city_name', 'asc']] },
  collection: { in: 'clx_points > 0', by: [['clx_points', 'desc'], ['clx_done', 'desc'], ['clx_at', 'asc'], ['city_name', 'asc']] },
};

/** SQL의 `order by` — 이름은 글자 코드 차례(`"C"`)로, meta의 비교와 같다 */
export const orderSql = (board: RankBoard): string =>
  RANK_ORDER[board].by.map(([k, d]) => `${k}${k === 'city_name' ? ' collate "C"' : ''} ${d}`).join(', ');

/** `a`가 `b`보다 앞에 서는가(SQL) — 내 등수는 「나보다 앞선 사람 수 + 1」이라 정렬 없이 한 번 훑어 센다 */
export const aheadSql = (board: RankBoard, a: string, b: string): string =>
  RANK_ORDER[board].by.reduceRight((rest, [k, d]) => {
    const c = k === 'city_name' ? ' collate "C"' : '';
    return `(${a}.${k}${c} ${d === 'desc' ? '>' : '<'} ${b}.${k} or (${a}.${k} = ${b}.${k} and ${rest}))`;
  }, 'false');

/** 열 — `RankScore`의 칸 전부(빠뜨리거나 더 적으면 타입이 깨진다) */
const COLS = Object.keys({
  city_name: 1, points: 1, plays: 1, wins: 1, draws: 1, losses: 1, kills: 1, city_total: 1, city_level: 1, officers: 1, maturity: 1,
  clx_points: 1, clx_done: 1, clx_cards: 1, clx_items: 1, clx_at: 1,
} satisfies Record<keyof RankScore, 1>) as (keyof RankScore)[];
const VALUES = COLS.map((_, i) => `$${i + 2}`).join(', ');
const ON_CONFLICT = `on conflict (uid) do update set ${COLS.map((c) => `${c} = excluded.${c}`).join(', ')}`;
const values = (s: RankScore): (string | number)[] => COLS.map((c) => s[c]);

/** `before` → `after`로 바뀌었을 때만 쓴다 — 계정 쓰기는 AI 대전의 수 하나마다 온다. `before`가 `null`이면(새 계정 · 덮어쓰기) 언제나 쓴다 */
export async function syncRankScore(tx: PoolClient, uid: string, before: PlayerProfile | null, after: PlayerProfile): Promise<void> {
  const next = values(rankScoreOf(after));
  if (before && JSON.stringify(next) === JSON.stringify(values(rankScoreOf(before)))) return;
  await tx.query(`insert into rank_scores (uid, ${COLS.join(', ')}) values ($1, ${VALUES}) ${ON_CONFLICT}`, [uid, ...next]);
}

/** 한 번에 읽는 계정 수 */
const REFRESH_PAGE = 500;

/**
 * 모든 계정의 점수를 다시 내어 다른 줄만 고친다 — `npm run db:migrate`가 부른다. 이 표 전의 계정 · 점수 공식(`CITY_RANK_WEIGHTS` ·
 * 컬렉션 점수)이 바뀐 뒤의 계정을 채운다. 다시 돌려도 안전하다.
 */
export async function refreshRankScores(db: Pool): Promise<{ scanned: number; fixed: number }> {
  let after = '00000000-0000-0000-0000-000000000000';
  let scanned = 0;
  let fixed = 0;
  for (;;) {
    const rows = (await db.query<{ uid: string; data: unknown; stamp: string; score: RankScore | null }>(
      `select p.uid, p.data, p.updated_at::text as stamp, to_jsonb(r) as score
         from profiles p left join rank_scores r on r.uid = p.uid where p.uid > $1 order by p.uid limit $2`, [after, REFRESH_PAGE])).rows;
    if (rows.length === 0) return { scanned, fixed };
    for (const row of rows) {
      const profile = migrateProfile(row.data);
      if (!profile) continue;
      const now = values(rankScoreOf(profile));
      if (row.score && JSON.stringify(now) === JSON.stringify(values(row.score))) continue;
      // 그사이 계정이 써졌으면 그 트랜잭션이 이미 맞췄다 — 읽은 그 계정일 때만
      const n = COLS.length + 2;
      const done = await db.query(
        `with p as (select uid from profiles where uid = $1 and updated_at = $${n}::timestamptz for update)
         insert into rank_scores (uid, ${COLS.join(', ')})
         select p.uid, ${COLS.map((c, i) => `$${i + 2}::${c === 'city_name' ? 'text' : 'double precision'}`).join(', ')} from p ${ON_CONFLICT}`,
        [row.uid, ...now, row.stamp]);
      fixed += done.rowCount ?? 0;
    }
    scanned += rows.length;
    after = rows[rows.length - 1]!.uid;
  }
}
