/** 순위 점수 표 (2026-12-17, `src/rankScores.ts`) — DB 없이 도는 부분. SQL의 차례가 meta의 줄 세우기와 같은가가 요점이다. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { COLLECTIONS } from '@samchess/data';
import { createProfile, migrateProfile, sortBattleRows, sortCityRows, battleRankRow, cityRankRow, collectionRankRows } from '@samchess/meta';
import type { PlayerProfile, RankBoard } from '@samchess/meta';
import { withGarrisons } from '../../meta/test/fixtures.ts';
import { RANK_ORDER, rankScoreOf, syncRankScore } from '../src/rankScores.ts';
import type { RankScore } from '../src/rankScores.ts';

/** 동점이 많이 나오게 — 값의 폭을 좁혀 다음 기준까지 내려가게 한다(안 그러면 첫 기준만 시험된다) */
const cities: PlayerProfile[] = Array.from({ length: 120 }, (_, i) => {
  const base = withGarrisons(createProfile(`${'하가나다라'[i % 5]}성${(i * 37) % 120}`, 7));
  const wins = i % 3;
  const record = { field: { plays: i % 4, wins, draws: 0, losses: 0, kills: (i >> 2) % 2, points: (i % 2) * 50 } };
  const done = Object.fromEntries(COLLECTIONS.slice(0, i % 4).map((c) => [c.id, 1000 + (i % 7)]));
  return {
    ...base, cityLevel: 1 + (i % 3),
    squads: base.squads.map((s) => (s.id === 'atk' ? { ...s, record } : s)),
    collection: { ...base.collection, slots: {}, completedAt: done },
  } as PlayerProfile;
});

/** `RANK_ORDER`를 그대로 해석한 비교 — DB가 하는 일 */
const inSqlOrder = (board: RankBoard, standing: (s: RankScore) => boolean): string[] => cities.map(rankScoreOf).filter(standing)
  .sort((a, b) => {
    for (const [k, d] of RANK_ORDER[board].by) if (a[k] !== b[k]) return (a[k] < b[k] ? -1 : 1) * (d === 'asc' ? 1 : -1);
    return 0;
  }).map((s) => s.city_name);

describe('RANK_ORDER는 meta의 줄 세우기와 같은 차례다', () => {
  it('전투', () => assert.deepEqual(inSqlOrder('battle', (s) => s.plays > 0),
    sortBattleRows(cities.map((p) => battleRankRow(p)).filter((r) => r.tally.plays > 0)).map((r) => r.cityName)));
  it('도시화', () => assert.deepEqual(inSqlOrder('city', () => true), sortCityRows(cities.map(cityRankRow)).map((r) => r.cityName)));
  it('컬렉션', () => {
    const want = collectionRankRows(cities).map((r) => r.cityName);
    assert.ok(want.length > 50, '완성한 도시가 있어야 뜻이 있다');
    assert.deepEqual(inSqlOrder('collection', (s) => s.clx_points > 0), want);
  });
});

describe('syncRankScore', () => {
  const tx = () => {
    const q: { sql: string; args: unknown[] }[] = [];
    return { q, client: { query: async (sql: string, args: unknown[]) => { q.push({ sql, args }); return { rows: [] }; } } as never };
  };
  const city = cities[7]!;
  it('순위에 안 드는 것만 바뀌면 안 쓴다 · 점수나 이름이 바뀌면 쓴다 · 전을 모르면 쓴다', async () => {
    const same = tx(); await syncRankScore(same.client, 'u', city, { ...city, gold: 999 }); assert.equal(same.q.length, 0);
    for (const next of [{ ...city, cityLevel: 9 }, { ...city, cityName: '새이름' }]) {
      const t = tx(); await syncRankScore(t.client, 'u', city, next); assert.equal(t.q.length, 1);
    }
    const fresh = tx(); await syncRankScore(fresh.client, 'u', null, city);
    assert.equal(fresh.q[0]!.args.length, Object.keys(rankScoreOf(city)).length + 1);
  });
  it('되접은 새 계정도 값이 다 숫자다 — 비거나 NaN이면 계정 쓰기가 실패한다', () => {
    const { city_name, ...nums } = rankScoreOf(migrateProfile(JSON.parse(JSON.stringify(createProfile('새성', 1))))!);
    assert.equal(city_name, '새성');
    for (const [k, v] of Object.entries(nums)) assert.ok(Number.isFinite(v), k);
  });
  it('칸 이름이 schema.sql의 열과 같다', () => {
    const sql = readFileSync(new URL('../sql/schema.sql', import.meta.url), 'utf8');
    const body = /create table if not exists rank_scores \(([\s\S]*?)\n\);/.exec(sql)![1]!;
    const cols = [...body.matchAll(/^ {2}(\w+) /gm)].map((m) => m[1]).filter((c) => c !== 'uid');
    assert.deepEqual(cols, Object.keys(rankScoreOf(city)));
  });
});
