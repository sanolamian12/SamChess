/**
 * 나만의 AI 단계전 — API 확인 (2026-12-01 부대 통합 4단계 ②, `meta/ladder.ts`). 화면은 5단계라 아직 없다 — 게임 API만.
 *
 * 시험 계정 하나를 만들어 공격대(다섯) · 수비대를 심고:
 *  1. `POST /ladder/match` 야전 — 1단계가 열린다(상대 ≈ 내 전투력 − 100), 다시 찾아도 같은 상대
 *  2. `/battle/ai-start` — 참가비 = 인원수
 *  3. `/battle/ai-result`(항복) — 같은 단계 · 같은 상대, 이력 · 전적에 안 남는다
 *  4. 공성전 갈래 — 상대에 방침이 실리고 판은 성채 판
 *  5. 모르는 갈래는 400
 * 끝나면 계정을 지운다. 이긴 판의 다음 단계는 회귀(`meta/test/ladder.test.ts`)가 진짜 판으로 본다.
 *
 *   node --experimental-strip-types --env-file=.env tools/ladder_api.ts   (게임 API 8787 필요)
 */
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { SORTIE_TUTORIALS, addSquad, aiBattleState, createProfile, ladderOf, newInstance, rosterPower, toRosterEntries } from '@samchess/meta';
import type { MatchOpponent, PlayerProfile } from '@samchess/meta';
import type { OfficerId, PieceType } from '@samchess/rules';
import { getProfile, saveProfileTrusted } from '../packages/server-api/src/profileStore.ts';
import { withGarrisons } from '../packages/meta/test/fixtures.ts';

const API = 'http://localhost:8787';
const SUPABASE_URL = process.env['SUPABASE_URL']!;
const SECRET = process.env['SUPABASE_SECRET_KEY']!;
const ANON = process.env['SUPABASE_ANON_KEY']!;

const fail = (m: string): never => { throw new Error(`✗ ${m}`); };
const ok = (m: string) => console.log(`  ✓ ${m}`);
const step = (m: string) => console.log(`\n▶ ${m}`);
const O = (id: string): OfficerId => id as OfficerId;
const ATTACK: [PieceType, string][] = [['King', 'yu-bi'], ['Knight', 'gwan-u'], ['Rock', 'jang-bi'], ['Bishop', 'jo-un'], ['Queen', 'ma-cho']];

const email = `ladder-api-${randomUUID()}@samchess.test`;
const password = randomUUID();
const created = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
  method: 'POST',
  headers: { apikey: SECRET, Authorization: `Bearer ${SECRET}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ email, password, email_confirm: true }),
});
const uid = (await created.json() as { id: string }).id;

let code = 0;
try {
  const login = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST', headers: { apikey: ANON, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }),
  });
  const token = (await login.json() as { access_token: string }).access_token;
  const call = async (method: string, path: string, body?: unknown) => {
    const r = await fetch(`${API}${path}`, {
      method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: r.status, body: await r.json().catch(() => null) as Record<string, unknown> | null };
  };

  step('0. 시험 계정 — 공격대 다섯 · 수비대 · 튜토리얼 끝');
  const put = await call('PUT', '/profile', createProfile(`단계${randomUUID().slice(0, 6)}`, 42));
  if (put.status !== 200) fail(`PUT /profile → ${put.status}`);
  let p = (await getProfile(uid))!;
  const roster = { ...p.roster };
  for (const [, id] of ATTACK) roster[O(id)] = newInstance(O(id));
  p = { ...p, roster, grain: 40, tutorial: { done: [...SORTIE_TUTORIALS] } };
  p = addSquad(p, { role: 'attack', picks: ATTACK.map(([piece, id]) => ({ piece, officer: O(id) })) }).profile;
  await saveProfileTrusted(uid, withGarrisons(p));
  const mine = rosterPower(toRosterEntries(p, ATTACK.map(([piece, id]) => ({ piece, officer: O(id) }))));
  ok(`공격대 전투력 ${mine}`);

  step('1. 야전 갈래 — 1단계가 열린다');
  const m1 = await call('POST', '/ladder/match', { kind: 'field' });
  if (m1.status !== 200) fail(`POST /ladder/match → ${m1.status} ${JSON.stringify(m1.body)}`);
  const foe1 = m1.body!['opponent'] as MatchOpponent;
  const after1 = (await getProfile(uid))!;
  const lad1 = ladderOf(after1, 'field');
  if (lad1.stage !== 1 || !lad1.foe) fail(`1단계가 열려야 — ${JSON.stringify(lad1)}`);
  if (Math.abs(foe1.power - (mine - 100)) > 25) fail(`상대 ${foe1.power} · 목표 ${mine - 100}`);
  if (foe1.kind !== 'ai' || foe1.entries.length !== ATTACK.length) fail(`상대 모양 — ${foe1.kind} · ${foe1.entries.length}명`);
  ok(`1단계 · 상대 전투력 ${foe1.power}(목표 ${mine - 100}) · ${foe1.entries.length}명 · 군량 ${after1.grain}`);
  const m1b = await call('POST', '/ladder/match', { kind: 'field' });
  if (!isDeepStrictEqual((m1b.body!['opponent'] as MatchOpponent).entries, foe1.entries)) fail('다시 찾으면 같은 상대여야 한다');
  if (m1b.body!['seed'] === m1.body!['seed']) fail('판의 시드는 새로 뽑아야 한다');
  ok('다시 찾아도 같은 상대 · 판의 시드만 새로');

  step('2. 시작 — 참가비 = 인원수');
  const grainBefore = (await getProfile(uid))!.grain;
  const s1 = await call('POST', '/battle/ai-start', {});
  if (s1.status !== 200) fail(`ai-start → ${s1.status} ${JSON.stringify(s1.body)}`);
  const grainAfter = (s1.body!['profile'] as PlayerProfile).grain;
  if (grainBefore - grainAfter !== ATTACK.length) fail(`참가비 ${grainBefore - grainAfter} — ${ATTACK.length}이어야`);
  ok(`군량 ${grainBefore} → ${grainAfter}`);

  step('3. 항복 — 같은 단계 · 같은 상대, 이력 · 전적엔 안 남는다');
  const r1 = await call('POST', '/battle/ai-result', { humanIntents: [{ t: 'ready' }, { t: 'surrender' }] });
  if (r1.status !== 200) fail(`ai-result → ${r1.status} ${JSON.stringify(r1.body)}`);
  const after3 = (await getProfile(uid))!;
  if (!isDeepStrictEqual(ladderOf(after3, 'field'), lad1)) fail('지면 같은 단계 · 같은 상대여야 한다');
  if (after3.matches.length !== 0) fail('이력에 남았다');
  if (after3.aiBattle) fail('판이 지워지지 않았다');
  ok('1단계 그대로 · 이력 0 · 판 지워짐');

  step('4. 공성전 갈래 — 기본 방침 · 성채 판');
  const m2 = await call('POST', '/ladder/match', { kind: 'siege' });
  if (m2.status !== 200) fail(`siege match → ${m2.status} ${JSON.stringify(m2.body)}`);
  const s2 = await call('POST', '/battle/ai-start', {});
  if (s2.status !== 200) fail(`siege ai-start → ${s2.status}`);
  const ai = (s2.body!['profile'] as PlayerProfile).aiBattle!;
  if (!ai.ladder?.policy || ai.ladder.kind !== 'siege') fail(`방침이 실려야 — ${JSON.stringify(ai.ladder)}`);
  const st = aiBattleState(ai);
  if (!st.ok || st.state.scenario !== 'siege') fail('성채 판이어야 한다');
  const r2 = await call('POST', '/battle/ai-result', { humanIntents: [{ t: 'ready' }, { t: 'surrender' }] });
  if (r2.status !== 200) fail(`siege ai-result → ${r2.status} ${JSON.stringify(r2.body)}`);
  ok(`방침(행동 ${Object.keys(ai.ladder.policy.stances).length} · 책략 ${ai.ladder.policy.tactics.length} · 고유기술 ${ai.ladder.policy.skills.length}) · 성채 판 · 정산 통과`);

  step('5. 모르는 갈래');
  const bad = await call('POST', '/ladder/match', { kind: 'nope' });
  if (bad.status !== 400) fail(`400이어야 — ${bad.status}`);
  ok('400');
  console.log('\n✓ AI 단계전 API 확인 끝');
} catch (e) {
  console.error(e);
  code = 1;
} finally {
  await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${uid}`, {
    method: 'DELETE', headers: { apikey: SECRET, Authorization: `Bearer ${SECRET}` },
  });
  process.exit(code);
}
