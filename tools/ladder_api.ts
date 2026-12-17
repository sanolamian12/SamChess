/**
 * AI 상대 다섯 — API 확인 (2026-12-01 부대 통합 4단계 ② → 2026-12-07 출정하기 지도의 다섯 칸, `meta/ladder.ts`). 게임 API만.
 *
 * 시험 계정 하나를 만들어 공격대(다섯) · 수비대를 심고:
 *  1. `POST /ladder/open` — 두 갈래에 다섯 칸씩(첫 칸 D급 Lv1 다섯, 칸마다 + 20 · 지명 겹침 없음 · 내 장수 없음), 다시 열어도 같다
 *  2. `POST /ladder/match` 셋째 칸 — 그 칸의 상대, 다시 골라도 같고 시드만 새로, 군량은 안 나간다
 *  3. `/battle/ai-start` — 참가비 = 인원수
 *  4. `/battle/ai-result`(항복) — 벌 그대로, 이력 · 전적에 안 남는다
 *  5. 공성전 갈래 — 상대에 방침이 실리고 판은 성채 판
 *  6. 모르는 갈래 · 단계 없음은 400, 벌 밖의 칸은 `ladder.gone`
 * 끝나면 계정을 지운다. 이긴 칸의 격파 · 다음 벌은 회귀(`meta/test/ladder.test.ts`)가 진짜 판으로 본다.
 *
 *   node --experimental-strip-types --env-file=.env tools/ladder_api.ts   (게임 API 8787 필요)
 */
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { LADDER_FIRST_GRADE, LADDER_FIRST_LEVEL, LADDER_KINDS, LADDER_SET, LADDER_SIZE, LADDER_STEP, SORTIE_TUTORIALS, addSquad, aiBattleState, createProfile, ladderOf, newInstance, rosterPower, toRosterEntries } from '@samchess/meta';
import { officerById } from '@samchess/data';
import type { MatchOpponent, PlayerProfile } from '@samchess/meta';
import type { OfficerId, PieceType } from '@samchess/rules';
import { getProfile, saveProfileTrusted } from '../packages/server-api/src/profileStore.ts';
import { withGarrisons } from '../packages/meta/test/fixtures.ts';
import { quietRaid } from './quietRaid.ts';

const API = process.env['SAMCHESS_API'] ?? 'http://localhost:8787';
const SUPABASE_URL = process.env['SUPABASE_URL']!;
const SECRET = process.env['SUPABASE_SECRET_KEY']!;
const ANON = process.env['SUPABASE_ANON_KEY']!;

function fail(m: string): never { throw new Error(`✗ ${m}`); }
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
  // 오늘 도적떼는 이미 물리친 것으로 — 살아 있으면 출정의 문(`/battle/ai-start`)이 막는다
  await saveProfileTrusted(uid, quietRaid(withGarrisons(p)));
  const mine = rosterPower(toRosterEntries(p, ATTACK.map(([piece, id]) => ({ piece, officer: O(id) }))));
  ok(`공격대 전투력 ${mine}`);

  step('1. 출정 화면을 열면 두 갈래의 벌이 선다 — 다섯 칸, 첫 칸은 D급 Lv1 다섯, 칸마다 + 20');
  const open = await call('POST', '/ladder/open', {});
  if (open.status !== 200) fail(`POST /ladder/open → ${open.status} ${JSON.stringify(open.body)}`);
  const opened = (await getProfile(uid))!;
  for (const kind of LADDER_KINDS) {
    const set = ladderOf(opened, kind);
    if (!set || set.stage !== 1 || set.foes.length !== LADDER_SET) fail(`${kind}: 1단계부터 다섯 칸이어야 — ${JSON.stringify(set && { stage: set.stage, n: set.foes.length })}`);
    const first = set.foes[0]!;
    if (first.entries.length !== LADDER_SIZE || first.entries.some((e) => officerById.get(e.officer)?.grade !== LADDER_FIRST_GRADE || e.level !== LADDER_FIRST_LEVEL)) {
      fail(`${kind}: 첫 칸이 ${LADDER_FIRST_GRADE}급 Lv${LADDER_FIRST_LEVEL} 다섯이 아니다`);
    }
    // 뒤 칸은 앞 칸 + 20을 목표로 가장 가까운 다섯 — 오차가 안 쌓이게 바로 앞 칸의 실제 값에서 잰다
    const steps = set.foes.slice(1).map((f, i) => f.power - set.foes[i]!.power);
    if (steps.some((d) => Math.abs(d - LADDER_STEP) > 15)) fail(`${kind}: 칸 사이 차이가 [${steps.join(',')}] — ${LADDER_STEP} 근처여야`);
    if (kind === 'siege' ? set.foes.some((f) => !f.policy) : set.foes.some((f) => f.policy)) fail(`${kind}: 방침은 공성전 갈래에만`);
    if (new Set(set.foes.map((f) => f.town)).size !== LADDER_SET) fail(`${kind}: 지명이 겹친다`);
    const mineIds = new Set(ATTACK.map(([, id]) => id));
    if (set.foes.some((f) => f.entries.some((e) => mineIds.has(e.officer)))) fail(`${kind}: 내 장수가 상대에 섰다`);
    ok(`${kind}: 전투력 [${set.foes.map((f) => f.power).join(' → ')}] · 지명 [${set.foes.map((f) => f.town).join(',')}]`);
  }
  const again = await call('POST', '/ladder/open', {});
  if (!isDeepStrictEqual((await getProfile(uid))!.ladder, opened.ladder) || again.status !== 200) fail('다시 열어도 같은 벌이어야 한다');
  ok('다시 열어도 같은 벌');

  step('2. 셋째 칸을 고른다 — 그 칸의 상대 그대로, 다시 골라도 같고 판의 시드만 새로');
  const lad1 = ladderOf(opened, 'field')!;
  const m1 = await call('POST', '/ladder/match', { kind: 'field', stage: 3 });
  if (m1.status !== 200) fail(`POST /ladder/match → ${m1.status} ${JSON.stringify(m1.body)}`);
  const foe1 = m1.body!['opponent'] as MatchOpponent;
  if (foe1.kind !== 'ai' || !isDeepStrictEqual(foe1.entries, lad1.foes[2]!.entries) || foe1.power !== lad1.foes[2]!.power) fail(`셋째 칸의 상대가 아니다 — ${foe1.kind} · ${foe1.power}`);
  const m1b = await call('POST', '/ladder/match', { kind: 'field', stage: 3 });
  if (!isDeepStrictEqual((m1b.body!['opponent'] as MatchOpponent).entries, foe1.entries)) fail('다시 고르면 같은 상대여야 한다');
  if (m1b.body!['seed'] === m1.body!['seed']) fail('판의 시드는 새로 뽑아야 한다');
  if ((await getProfile(uid))!.grain !== opened.grain) fail('고르기만 해서는 군량이 안 나간다');
  ok(`셋째 칸 전투력 ${foe1.power} · ${foe1.entries.length}명 · 군량 그대로 ${opened.grain}`);

  step('3. 시작 — 참가비 = 인원수');
  const grainBefore = (await getProfile(uid))!.grain;
  const s1 = await call('POST', '/battle/ai-start', {});
  if (s1.status !== 200) fail(`ai-start → ${s1.status} ${JSON.stringify(s1.body)}`);
  const grainAfter = (s1.body!['profile'] as PlayerProfile).grain;
  if (grainBefore - grainAfter !== ATTACK.length) fail(`참가비 ${grainBefore - grainAfter} — ${ATTACK.length}이어야`);
  ok(`군량 ${grainBefore} → ${grainAfter}`);

  step('4. 항복 — 벌 그대로(격파 없음), 이력 · 전적엔 안 남는다');
  const r1 = await call('POST', '/battle/ai-result', { humanIntents: [{ t: 'ready' }, { t: 'surrender' }] });
  if (r1.status !== 200) fail(`ai-result → ${r1.status} ${JSON.stringify(r1.body)}`);
  const after4 = (await getProfile(uid))!;
  if (!isDeepStrictEqual(ladderOf(after4, 'field'), lad1)) fail('지면 벌이 그대로여야 한다');
  if (after4.matches.length !== 0) fail('이력에 남았다');
  if (after4.aiBattle) fail('판이 지워지지 않았다');
  ok('벌 그대로 · 이력 0 · 판 지워짐');

  step('5. 공성전 갈래 — 기본 방침 · 성채 판');
  const m2 = await call('POST', '/ladder/match', { kind: 'siege', stage: 1 });
  if (m2.status !== 200) fail(`siege match → ${m2.status} ${JSON.stringify(m2.body)}`);
  const s2 = await call('POST', '/battle/ai-start', {});
  if (s2.status !== 200) fail(`siege ai-start → ${s2.status}`);
  const ai = (s2.body!['profile'] as PlayerProfile).aiBattle!;
  const pol = ai.ladder?.policy;
  if (!pol || ai.ladder!.kind !== 'siege' || ai.ladder!.stage !== 1) fail(`방침이 실려야 — ${JSON.stringify(ai.ladder)}`);
  const st = aiBattleState(ai);
  if (!st.ok || st.state.scenario !== 'siege') fail('성채 판이어야 한다');
  const r2 = await call('POST', '/battle/ai-result', { humanIntents: [{ t: 'ready' }, { t: 'surrender' }] });
  if (r2.status !== 200) fail(`siege ai-result → ${r2.status} ${JSON.stringify(r2.body)}`);
  ok(`방침(행동 ${Object.keys(pol!.stances).length} · 책략 ${pol!.tactics.length} · 고유기술 ${pol!.skills.length}) · 성채 판 · 정산 통과`);

  step('6. 거절 — 모르는 갈래 · 단계 없음은 400, 벌 밖의 칸은 「없는 상대」');
  const bad = await call('POST', '/ladder/match', { kind: 'nope', stage: 1 });
  const bad2 = await call('POST', '/ladder/match', { kind: 'field' });
  const gone = await call('POST', '/ladder/match', { kind: 'field', stage: 1 + LADDER_SET });
  if (bad.status !== 400 || bad2.status !== 400) fail(`400이어야 — ${bad.status} · ${bad2.status}`);
  if (gone.status === 200 || gone.body?.['code'] !== 'ladder.gone') fail(`벌 밖의 칸 — ${gone.status} ${JSON.stringify(gone.body)}`);
  ok(`400 · 400 · ${gone.status} ladder.gone`);
  console.log('\n✓ AI 상대 다섯 API 확인 끝');
} catch (e) {
  console.error(e);
  code = 1;
} finally {
  await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${uid}`, {
    method: 'DELETE', headers: { apikey: SECRET, Authorization: `Bearer ${SECRET}` },
  });
  process.exit(code);
}
