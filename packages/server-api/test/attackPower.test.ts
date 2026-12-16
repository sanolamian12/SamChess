/** 야전 목록의 「가까운 사람부터 조금씩」 (2026-12-17, `src/attackPower.ts`) — DB 없이 도는 부분. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createProfile, warAttackView } from '@samchess/meta';
import { withGarrisons } from '../../meta/test/fixtures.ts';
import { attackPowerOf, syncAttackPower, takeNearest } from '../src/attackPower.ts';

const city = withGarrisons(createProfile('전투력시험', 7));
const bare = { ...city, squads: [] };

describe('takeNearest', () => {
  const cands = Array.from({ length: 40 }, (_, i) => i);
  it('첫 묶음에서 차면 더 안 읽는다', async () => {
    const seen: number[][] = [];
    const out = await takeNearest(cands, 5, 12, async (c) => { seen.push([...c]); return c; });
    assert.equal(seen.length, 1);
    assert.deepEqual(out.slice(0, 5), [0, 1, 2, 3, 4]);
  });
  it('앞쪽이 다 걸러져도 다음 묶음에서 채운다 · 차례는 그대로', async () => {
    const seen: number[] = [];
    const out = await takeNearest(cands, 5, 5, async (c) => { seen.push(...c); return c.filter((x) => x >= 20); });
    assert.deepEqual(seen, cands.slice(0, 35), '5 · 10 · 20명 — 빠뜨리거나 두 번 읽지 않는다');
    assert.deepEqual(out.slice(0, 5), [20, 21, 22, 23, 24]);
  });
  it('끝까지 봐도 모자라면 있는 만큼 — 멈춘다', async () => {
    assert.deepEqual(await takeNearest(cands, 5, 12, async (c) => c.filter((x) => x === 39)), [39]);
    assert.deepEqual(await takeNearest([], 5, 12, async (c) => c), []);
  });
});

describe('attackPowerOf · syncAttackPower', () => {
  const tx = () => {
    const q: { sql: string; args: unknown[] }[] = [];
    return { q, client: { query: async (sql: string, args: unknown[]) => { q.push({ sql, args }); return { rows: [] }; } } as never };
  };
  it('목록이 보여 주는 전투력과 같은 값 — 공격대가 없으면 null', () => {
    assert.equal(attackPowerOf(city), warAttackView(city)!.power);
    assert.equal(attackPowerOf(bare), null);
    assert.equal(attackPowerOf(null), null);
  });
  it('안 바뀌면 안 쓴다 · 생기면 넣고 · 사라지면 지운다', async () => {
    const same = tx(); await syncAttackPower(same.client, 'u', city, { ...city, gold: 1 }); assert.equal(same.q.length, 0);
    const made = tx(); await syncAttackPower(made.client, 'u', bare, city);
    assert.match(made.q[0]!.sql, /^insert/); assert.deepEqual(made.q[0]!.args, ['u', attackPowerOf(city)]);
    const gone = tx(); await syncAttackPower(gone.client, 'u', city, bare); assert.match(gone.q[0]!.sql, /^delete/);
  });
});
