/**
 * 싸우는 판의 기록 표 (2026-12-17, `fightLog.ts`) — 뗐다 붙여도 같은 계정인가 · 덧붙이기가 계정에 대고 한 것과 같은가.
 * 가짜 DB는 이 파일이 쓰는 문장 셋만 안다. 값은 `jsonb`처럼 **키 순서를 바꿔** 돌려준다.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import {
  AI_ABANDON_MS, SORTIE_TUTORIALS, aiBattleState, appendAiIntents, appendRaidIntents, appendToAi, appendToRaid, createProfile, initialBuildings, matchAiBattle,
  migrateProfile, newInstance, raidIntentsOf, resumeRaidState, setGuards, settleAiBattleIntents, startAiBattle, startRaid, syncAiBattle,
} from '@samchess/meta';
import type { PlayerProfile } from '@samchess/meta';
import type { Intent, OfficerId } from '@samchess/rules';
import { withGarrisons } from '../../meta/test/fixtures.ts';
import { appendFight, isFighting, joinFights, splitFights, writeFights } from '../src/fightLog.ts';
import type { Fight, FightDb } from '../src/fightLog.ts';
import { sameJson } from '../src/sameJson.ts';

const T0 = Date.UTC(2026, 11, 17, 3, 0, 0);
const O = (id: string): OfficerId => id as OfficerId;

/** `jsonb`를 지난 값 — 키가 길이 · 글자 순서로 선다 */
function jsonb<T>(v: T): T {
  const sort = (x: unknown): unknown => (Array.isArray(x) ? x.map(sort) : x && typeof x === 'object'
    ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.length - b.length || (a < b ? -1 : 1)).map(([k, y]) => [k, sort(y)])) : x);
  return sort(JSON.parse(JSON.stringify(v))) as T;
}

function city(): PlayerProfile {
  const base = createProfile('기록성', 7);
  const roster = { ...base.roster };
  for (const id of ['yu-bi', 'gwan-u', 'jang-bi']) roster[O(id)] = newInstance(O(id));
  return withGarrisons({ ...base, roster, grain: 40, grainAt: T0, tutorial: { done: [...SORTIE_TUTORIALS] } });
}
function aiFight(): PlayerProfile {
  const m = matchAiBattle(city(), [{ piece: 'King', officer: O('yu-bi') }, { piece: 'Knight', officer: O('gwan-u') }, { piece: 'Pawn', officer: O('jang-bi') }], null, 4242);
  assert.ok(m.ok);
  const s = startAiBattle(m.profile, T0);
  assert.ok(s.ok, s.ok ? '' : s.reason);
  return s.profile;
}
function raidFight(): PlayerProfile {
  const p: PlayerProfile = {
    ...city(), squads: [], buildings: { ...initialBuildings(), barracks: 5, farm: 2 },
    raid: { day: '2026-12-17', bandits: 2, spawnedAt: T0 - 60_000, grainAtSpawn: 40, status: 'pending' },
  };
  return startRaid(setGuards(p, [{ piece: 'King', officer: O('yu-bi') }, { piece: 'Rock', officer: O('gwan-u') }]), T0, 99);
}
/** 실제로 둘 수 있는 수 n개 */
function play(state: (log: Intent[]) => ReturnType<typeof aiBattleState>, n: number): Intent[] {
  const out: Intent[] = [];
  while (out.length < n) {
    const r = state(out);
    assert.ok(r.ok);
    if (r.state.phase === 'finished') break;
    out.push(r.state.phase === 'deploy' ? { t: 'ready' } : { t: 'endTurn' });
  }
  return out;
}

/** 한 계정의 `fight_log` */
class FakeDb implements FightDb {
  rows = new Map<string, Fight>();
  writes = 0;
  /** 읽고 나서 쓰기 전에 끼어드는 일 */
  between: (() => void) | null = null;
  async query(sql: string, p: unknown[]): Promise<{ rows: unknown[]; rowCount: number | null }> {
    if (sql.startsWith('select')) {
      const r = this.rows.get(p[1] as string);
      const rows = r ? [jsonb(r)] : [];
      const f = this.between; this.between = null; f?.();
      return { rows, rowCount: rows.length };
    }
    this.writes++;
    if (sql.startsWith('delete')) return { rows: [], rowCount: this.rows.delete(p[1] as string) ? 1 : 0 };
    if (sql.startsWith('insert')) {
      this.rows.set(p[1] as string, { kind: p[1], key: p[2], setup: JSON.parse(p[3] as string), intents: JSON.parse(p[4] as string) } as Fight);
      return { rows: [], rowCount: 1 };
    }
    assert.ok(sql.startsWith('update'), sql);
    const r = this.rows.get(p[1] as string);
    if (!r || r.key !== p[2] || r.intents.length !== p[4]) return { rows: [], rowCount: 0 };
    r.intents = [...r.intents, ...(JSON.parse(p[3] as string) as Intent[])];
    return { rows: [], rowCount: 1 };
  }
}
const quickAi = (db: FakeDb, from: number, intents: Intent[], now = T0 + 1000) =>
  appendFight<'ai', string>(db, 'u', 'ai', now, (f) => {
    const r = appendToAi({ ...f.setup, intents: f.intents }, from, intents);
    return r.ok ? { value: `have ${r.ai.intents!.length}`, fresh: r.ai.intents!.slice(f.intents.length) } : { value: r.code, fresh: [] };
  });

describe('계정에서 떼고 붙이기', () => {
  for (const [name, make] of [['AI 대전', aiFight], ['도적떼', raidFight]] as const) {
    it(`${name} — 의도가 계정 쪽에 안 남고, DB를 지나 붙이면 처음과 같다`, () => {
      const p0 = make();
      const log = name === 'AI 대전' ? play((l) => aiBattleState({ ...p0.aiBattle!, intents: l }), 4) : play((l) => resumeRaidState(p0, l), 4);
      const app = name === 'AI 대전' ? appendAiIntents(p0, 0, log) : appendRaidIntents(p0, 0, log);
      assert.ok(app.ok);
      const { data, fights } = splitFights(app.profile);
      assert.equal(fights.length, 1);
      assert.equal(fights[0]!.intents.length, 4);
      assert.ok(!JSON.stringify(data).includes('"endTurn"'), '계정에 의도가 남았다');
      assert.ok(isFighting(data));
      const back = migrateProfile(joinFights(jsonb(data), jsonb(fights)));
      assert.ok(sameJson(migrateProfile(jsonb(app.profile)), JSON.parse(JSON.stringify(back))));
      // 다시 떼면 DB에 있던 그대로 — 읽기만 했을 때 되쓰지 않는다
      assert.ok(sameJson(splitFights(back!).data, jsonb(splitFights(migrateProfile(jsonb(data))!).data)));
    });
  }
  it('지난 판의 줄은 안 붙인다 · 표가 생기기 전의 판은 계정 안의 의도를 쓴다', () => {
    const p = aiFight();
    const old: Fight[] = splitFights(p).fights.map((f) => ({ ...f, key: '1-1', intents: [{ t: 'surrender' }] }));
    assert.equal(migrateProfile(joinFights(jsonb(p), old))!.aiBattle!.intents!.length, 0);
    const legacy = { ...p, aiBattle: { ...p.aiBattle!, intents: [{ t: 'ready' } as Intent] } };
    assert.equal(migrateProfile(joinFights(jsonb(legacy), []))!.aiBattle!.intents!.length, 1);
    assert.equal(splitFights(legacy).fights[0]!.intents.length, 1, '다음에 쓸 때 표로 옮긴다');
  });
  it('싸우지 않는 계정은 그대로', () => {
    const p = city();
    const s = splitFights(p);
    assert.equal(s.data, p);
    assert.deepEqual(s.fights, []);
    assert.equal(isFighting(p), false);
  });
});

describe('덧붙이기 — 계정을 안 읽고', () => {
  it('계정에 대고 덧붙인 것과 같은 기록 · 정산이 받는다', async () => {
    const p = aiFight();
    const log = play((l) => aiBattleState({ ...p.aiBattle!, intents: l }), 5);
    const db = new FakeDb();
    await writeFights(db, 'u', [], splitFights(p).fights);
    for (let i = 0; i < log.length; i++) assert.equal(await quickAi(db, i, [log[i]!]), `have ${i + 1}`);
    const direct = appendAiIntents(p, 0, log);
    assert.ok(direct.ok);
    const joined = migrateProfile(joinFights(jsonb(splitFights(p).data), [jsonb(db.rows.get('ai')!)]))!;
    assert.deepEqual(joined.aiBattle!.intents, direct.profile.aiBattle!.intents);
    const a = settleAiBattleIntents(joined, [...log, { t: 'surrender' }], T0 + 60_000);
    const b = settleAiBattleIntents(migrateProfile(jsonb(direct.profile))!, [...log, { t: 'surrender' }], T0 + 60_000);
    assert.ok(a.ok && b.ok);
    assert.deepEqual(a.rewards, b.rewards);
    assert.deepEqual(migrateProfile(jsonb(a.profile)), migrateProfile(jsonb(b.profile)));
    // 방치 정산도 표의 의도로 센다
    assert.equal(syncAiBattle(joined, T0 + AI_ABANDON_MS).aiBattle!.intents!.length, 5);
  });
  it('이어지지 않는 수 · 못 두는 수는 거절하고 쓰지 않는다 · 같은 요청이 다시 오면 쓰지 않는다', async () => {
    const db = new FakeDb();
    await writeFights(db, 'u', [], splitFights(aiFight()).fights);
    const w = db.writes;
    assert.equal(await quickAi(db, 9, [{ t: 'ready' }]), 'ai.intentsGap');
    assert.equal(await quickAi(db, 0, [{ t: 'ready' }, { t: 'move', to: { x: 99, y: 99 } }]), 'ai.intentsRejected');
    assert.equal(await quickAi(db, 0, [{ t: 'duelReveal' }]), 'ai.revealByServer');
    assert.equal(db.writes, w);
    assert.equal(await quickAi(db, 0, [{ t: 'ready' }]), 'have 1');
    assert.equal(await quickAi(db, 0, [{ t: 'ready' }]), 'have 1');
    assert.equal(db.writes, w + 1);
  });
  it('그새 다른 요청이 붙였으면 다시 읽어 맞춘다 — 같은 수가 두 번 안 붙는다', async () => {
    const db = new FakeDb();
    await writeFights(db, 'u', [], splitFights(aiFight()).fights);
    db.between = () => { db.rows.get('ai')!.intents.push({ t: 'ready' }); };
    assert.equal(await quickAi(db, 0, [{ t: 'ready' }]), 'have 1');
    assert.equal(db.rows.get('ai')!.intents.length, 1);
  });
  it('읽는 사이 정산이 줄을 지웠거나, 줄이 없거나, 60분이 지났으면 계정을 읽는 길로 보낸다', async () => {
    const db = new FakeDb();
    assert.equal(await quickAi(db, 0, [{ t: 'ready' }]), null);
    const { fights } = splitFights(aiFight());
    await writeFights(db, 'u', [], fights);
    assert.equal(await quickAi(db, 0, [{ t: 'ready' }], T0 + AI_ABANDON_MS), null);
    db.between = () => { db.rows.clear(); };
    assert.equal(await quickAi(db, 0, [{ t: 'ready' }]), null);
  });
  it('도적떼도 같다', async () => {
    const p = raidFight();
    const log = play((l) => resumeRaidState(p, l), 3);
    const db = new FakeDb();
    await writeFights(db, 'u', [], splitFights(p).fights);
    const have = await appendFight<'raid', number>(db, 'u', 'raid', T0 + 1000, (f) => {
      const r = appendToRaid(f.setup.config, f.intents, 0, log);
      assert.ok(r.ok, r.ok ? '' : r.reason);
      return { value: r.intents.length, fresh: r.intents.slice(f.intents.length) };
    });
    assert.equal(have, 3);
    const direct = appendRaidIntents(p, 0, log);
    assert.ok(direct.ok);
    assert.deepEqual(db.rows.get('raid')!.intents, raidIntentsOf(direct.profile.raid));
  });
});

describe('계정을 쓸 때 표를 맞춘다', () => {
  it('그대로면 안 쓰고, 끝난 판은 지운다', async () => {
    const db = new FakeDb();
    const { fights } = splitFights(aiFight());
    await writeFights(db, 'u', [], fights);
    await writeFights(db, 'u', jsonb(fights), fights);
    assert.equal(db.writes, 1);
    await writeFights(db, 'u', jsonb(fights), []);
    assert.equal(db.rows.size, 0);
  });
  it('싸우는 동안 장수가 크면 도적떼의 판도 따라간다(명단을 계정에서 다시 만든다)', () => {
    const p = raidFight();
    const { [O('yu-bi')]: king } = p.roster;
    const up: PlayerProfile = { ...p, roster: { ...p.roster, [O('yu-bi')]: { ...king!, level: 2, growth: [{ stat: 'might', tactic: null }] as unknown as NonNullable<typeof king>['growth'] } } };
    const [was, now] = [splitFights(p).fights, splitFights(up).fights];
    assert.equal(sameJson(now[0]!.setup, jsonb(was[0]!.setup)), false);
    assert.equal(now[0]!.key, was[0]!.key);
  });
});

describe('sameJson', () => {
  it('키 순서는 안 보고 값은 본다 · undefined 칸은 없는 칸이다', () => {
    assert.ok(sameJson({ bb: 1, a: { d: [1, 2], cc: undefined } }, { a: { d: [1, 2] }, bb: 1 }));
    assert.ok(!sameJson({ a: [1, 2] }, { a: [2, 1] }));
    assert.ok(!sameJson({ a: 1, b: 2 }, { a: 1 }));
  });
  it('★ DB를 지난 계정은 바뀐 것이 없으면 같다 — 읽기만 해도 되쓰던 것', () => {
    const p = city();
    assert.notEqual(JSON.stringify(migrateProfile(jsonb(p))), JSON.stringify(jsonb(p)));
    const stored = jsonb(migrateProfile(jsonb(p)));
    assert.ok(sameJson(migrateProfile(stored), stored));
  });
});

it('표 정의 — RLS가 켜져 있고 계정과 함께 지워진다', () => {
  const sql = readFileSync(new URL('../sql/schema.sql', import.meta.url), 'utf8');
  const body = /create table if not exists fight_log \(([\s\S]*?)\n\);/.exec(sql)![1]!;
  assert.match(body, /references profiles\(uid\) on delete cascade/);
  assert.match(sql, /alter table fight_log enable row level security;/);
});
