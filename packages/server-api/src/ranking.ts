/**
 * 랭킹 — 전투 · 도시화 · 컬렉션 세 분야(2026-11-20 기획자, 옛 도시 · 부대 · 장수를 바꿨다).
 *
 * - `GET /ranking?board=` — 1~10위, 또는 도시 이름 검색(그 도시의 **진짜 등수**로, 열 줄까지). 내 줄도 함께.
 * - `GET /ranking/mine` — 세 분야의 내 순위 · 점수(랭킹 메뉴 · 대자보의 위 판).
 * - `GET /ranking/collection` — 컬렉션 화면의 상단 「순위」 · [랭킹 보기] 팝업(2026-10-13, 그대로).
 *
 * 점수는 계정을 쓸 때마다 `rank_scores` 표에 적혀 있다(2026-12-17, `rankScores.ts`) — 여기는 그 좁은 표를 DB가 줄 세운 것을 받아
 * 보이는 줄만 옮긴다. 그전에는 모든 계정을 통째로 읽어 여기서 세웠고 2,000명에서 잘렸다. 수성 성공은 방어 기록에만 있어 보이는 줄만 센다.
 *
 * 이메일·uid는 응답에 안 싣는다 — 도시명이 이미 공개 식별자다.
 */
import { COLLECTION_RANK_TOP, RANK_TOP } from '@samchess/meta';
import type { BattleRankRow, CityRankRow, CollectionRankRow, MyRank, MyRanks, RankBoard, Ranked } from '@samchess/meta';
import { pool } from './db.ts';
import { heldCounts } from './defense.ts';
import { getProfile } from './profileStore.ts';
import { RANK_ORDER, aheadSql, orderSql } from './rankScores.ts';
import type { RankScore } from './rankScores.ts';

/** 한 분야의 줄 — 등수까지 매긴 것 */
type BoardRow = Ranked<BattleRankRow> | Ranked<CityRankRow> | CollectionRankRow;

type ScoreRow = RankScore & { uid: string; rank: number; hit: boolean };

function boardRow(board: RankBoard, r: ScoreRow, held: ReadonlyMap<string, number>): BoardRow {
  if (board === 'battle') {
    const { plays, wins, draws, losses, kills, points } = r;
    return { cityName: r.city_name, tally: { plays, wins, draws, losses, kills, points }, held: held.get(r.uid) ?? 0, total: points, rank: r.rank };
  }
  if (board === 'city') {
    return { cityName: r.city_name, cityLevel: r.city_level, officers: r.officers, maturity: r.maturity, total: r.city_total, rank: r.rank };
  }
  return { rank: r.rank, cityName: r.city_name, points: r.clx_points, done: r.clx_done, cards: r.clx_cards, items: r.clx_items };
}

export interface RankingAnswer {
  /** 검색이 없으면 1~10위, 있으면 이름에 그 글자가 든 도시들(등수 순, 열 줄까지) */
  rows: BoardRow[];
  /** 내 줄 — 그 분야 줄에 안 서면(전투 0판 · 컬렉션 0점) `null` */
  mine: BoardRow | null;
}

/** `GET /ranking` — 내 도시가 없으면 `null`. `getProfile`이 내 계정을 정산해 쓰므로 방금 쓴 내 값이 반영된다 */
export async function queryRanking(uid: string, board: RankBoard, q?: string, top = RANK_TOP): Promise<RankingAnswer | null> {
  if (!await getProfile(uid)) return null;
  const needle = q?.trim().toLowerCase() ?? '';
  const o = RANK_ORDER[board];
  // 내 줄을 맨 앞에 두고 한 줄 더 받는다 — 등수가 몇이든 한 번에 온다
  const r = await pool.query<ScoreRow>(
    `select * from (
       select s.*, $2 = '' or position($2 in lower(city_name)) > 0 as hit, (row_number() over (order by ${orderSql(board)}))::int as rank
         from rank_scores s where ${o.in}) x
      where (hit and ($2 <> '' or rank <= $3)) or uid = $1
      order by uid = $1 desc, rank limit $3 + 1`,
    [uid, needle, top]);
  const found = r.rows;
  const held = board === 'battle' ? await heldCounts(found.map((x) => x.uid)) : new Map<string, number>();
  const mine = found.find((x) => x.uid === uid);
  return {
    rows: found.filter((x) => x.hit).sort((a, b) => a.rank - b.rank)
      .slice(0, top).filter((x) => needle !== '' || x.rank <= top).map((x) => boardRow(board, x, held)),
    mine: mine ? boardRow(board, mine, held) : null,
  };
}

/** `GET /ranking/mine` — 세 분야의 내 순위 · 점수 */
export async function queryMyRanks(uid: string): Promise<MyRanks | null> {
  if (!await getProfile(uid)) return null;
  // 앞선 사람 수 + 1. 줄에 안 서는 계정은 점수가 0이라 선 계정보다 앞설 수 없지만, 승점 0점 · 1판인 계정이 있어 조건을 함께 건다
  const rank = (b: RankBoard) => `case when me.${RANK_ORDER[b].in} then (count(*) filter (where s.${RANK_ORDER[b].in} and ${aheadSql(b, 's', 'me')}))::int + 1 end as ${b}`;
  const r = await pool.query<RankScore & Record<RankBoard, number | null>>(
    `select me.*, ${rank('battle')}, ${rank('city')}, ${rank('collection')}
       from rank_scores me cross join rank_scores s where me.uid = $1 group by me.uid`, [uid]);
  const me = r.rows[0];
  const pick = (n: number | null | undefined, total: number): MyRank | null => (n ? { rank: n, total } : null);
  return {
    battle: pick(me?.battle, me?.points ?? 0),
    city: pick(me?.city, me?.city_total ?? 0) ?? { rank: 0, total: 0 },
    collection: pick(me?.collection, me?.clx_points ?? 0),
  };
}

/**
 * `GET /ranking/collection` — 컬렉션 순위 1~10등 + 내 순위 (컬렉션 화면의 상단 판 · [랭킹 보기], 2026-10-13).
 * `mine`이 `null`이면 아직 완성한 컬렉션이 없다(점수 0은 줄에 안 선다).
 */
export async function queryCollectionRanking(
  uid: string,
): Promise<{ top: CollectionRankRow[]; mine: CollectionRankRow | null } | null> {
  const out = await queryRanking(uid, 'collection', undefined, COLLECTION_RANK_TOP);
  return out && { top: out.rows as CollectionRankRow[], mine: out.mine as CollectionRankRow | null };
}
