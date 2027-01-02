/**
 * 출정록 스모크 (2026-12-26, 수익 모델 ⑥-1) — **진짜 Supabase Auth · Postgres** + 가짜 결제사. 앱은 제 안에서 띄운다.
 *
 *   npm run smoke:pass
 *
 * 순수 회귀(`meta/test/pass.test.ts`)가 못 보는 것 — **동시에 온 요청**이다. 같은 칸 받기 다섯 · 금화로 사기 다섯 · 달러 결제 둘을 한꺼번에 보내
 * 한 번씩만 되는지 본다. 막는 것은 `mutateProfile()`의 행 잠금 안에서 도는 규칙(`pass.claimed` · `pass.owned`)이다.
 * 그 밖에: 저장(`PUT`)으로 점수를 못 올린다 · 의상 · 장부의 짝(`ref`)과 지급 대조 · 낱개 추적표의 출처 · 관리자 계정 상세.
 *
 * 첫 시즌이 2027-04-04라 **이 프로세스 안에서만** 시즌을 어제부터 연 것으로 친다(`SEASON_TUNING`). 끝나면 계정 · 주문을 지운다.
 */
import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import Fastify from 'fastify';
import {
  LEGAL_VERSIONS, PASS_GOLD, SEASON_TUNING, createProfile, freshPass, passSlotPoints, seasonById,
} from '@samchess/meta';
import type { PlayerProfile } from '@samchess/meta';
import { samchessEnv } from '../src/environment.ts';
import { pool } from '../src/db.ts';
import { grantsOfAccount } from '../src/grants.ts';
import { saveProfileTrusted } from '../src/profileStore.ts';
import { registerRoutes } from '../src/routes.ts';
import { attachRequestContext } from '../src/requestContext.ts';
import { useProvider } from '../src/pay/config.ts';
import { fakeProvider } from '../src/pay/fake.ts';
import { readSeasons, readUser } from '../src/admin/store.ts';
import { sendPassClose } from '../src/passCloseMail.ts';
import { scoreHeldNow } from '../src/passHeld.ts';

if (samchessEnv(process.env) !== 'development') throw new Error('smoke:pass는 개발 DB에서만 돈다');
const SUPABASE_URL = process.env['SUPABASE_URL']!;
const ANON = process.env['SUPABASE_ANON_KEY']!;
const SECRET = process.env['SUPABASE_SECRET_KEY']!;
if (!SUPABASE_URL || !ANON || !SECRET) throw new Error('SUPABASE_URL/SUPABASE_ANON_KEY/SUPABASE_SECRET_KEY가 없다');

const ID = '2027-samguk';
SEASON_TUNING.test = { id: ID, openAt: Date.now() - 86_400_000 };
const S = seasonById(ID)!;
const FULL = passSlotPoints(S, 20);

const ok = (msg: string): void => console.log(`✓ ${msg}`);
const headers = { apikey: SECRET, Authorization: `Bearer ${SECRET}`, 'Content-Type': 'application/json' };

async function makeUser(): Promise<{ uid: string; token: string }> {
  const email = `smoke-pass-${randomUUID()}@samchess.test`, password = randomUUID();
  const c = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, { method: 'POST', headers, body: JSON.stringify({ email, password, email_confirm: true }) });
  if (!c.ok) throw new Error(`계정 생성 실패 — ${c.status} ${await c.text()}`);
  const uid = ((await c.json()) as { id: string }).id;
  made.push(uid);
  const l = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST', headers: { apikey: ANON, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }),
  });
  if (!l.ok) throw new Error(`로그인 실패 — ${l.status}`);
  return { uid, token: ((await l.json()) as { access_token: string }).access_token };
}

const app = Fastify();
useProvider(fakeProvider());
attachRequestContext(app);
registerRoutes(app);
await app.ready();

async function call(method: 'GET' | 'POST' | 'PUT', url: string, token: string | null, body?: unknown) {
  const r = await app.inject({
    method, url, ...(body !== undefined ? { payload: body as object } : {}),
    headers: { origin: 'http://localhost:5173', ...(token ? { authorization: `Bearer ${token}` } : {}) },
  });
  return { status: r.statusCode, body: r.json() as Record<string, unknown> };
}
const stored = async (uid: string): Promise<PlayerProfile> =>
  (await pool.query<{ data: PlayerProfile }>('select data from profiles where uid = $1', [uid])).rows[0]!.data;
const codes = (rs: { status: number; body: Record<string, unknown> }[]) => rs.map((r) => (r.status === 200 ? 'ok' : r.body['code'])).sort();

/** 넉넉한 도시 + 끝까지 찬 점수 */
const rich = (): PlayerProfile => {
  const p = createProfile(`스모크출정${randomUUID().slice(0, 6)}`, 31);
  return { ...p, gold: 1000, cityLevel: 9, buildings: { ...p.buildings, palace: 5, market: 5 }, pass: { ...freshPass(ID), points: FULL } };
};

const made: string[] = [];
try {
  // ── 금화로 ──
  const a = await makeUser();
  await saveProfileTrusted(a.uid, rich());

  assert.deepEqual((await call('POST', '/pass/claim', a.token, { slot: 3, track: 'free' })).body['code'], 'pass.order');
  for (const slot of [1, 2]) assert.equal((await call('POST', '/pass/claim', a.token, { slot, track: 'free' })).status, 200);
  const claims = await Promise.all(Array.from({ length: 5 }, () => call('POST', '/pass/claim', a.token, { slot: 3, track: 'free' })));
  assert.deepEqual(codes(claims), ['ok', ...Array(4).fill('pass.claimed')].sort());
  assert.equal((await stored(a.uid)).materials, 1, '자재 1 한 번');
  ok('앞 칸을 건너뛰면 거절 · 같은 칸 받기 다섯을 동시에 → 하나만 되고 자재는 한 번');

  assert.equal((await call('POST', '/pass/claim', a.token, { slot: 3, track: 'paid' })).body['code'], 'pass.notBought');
  assert.equal((await call('POST', '/pass/claim', a.token, { slot: 'x', track: 'free' })).status, 400);
  assert.equal((await call('POST', '/pass/claim', null, { slot: 1, track: 'free' })).status, 401);
  ok('안 산 유료 칸 · 엉뚱한 몸통 · 로그인 없음 → 거절');

  const buys = await Promise.all(Array.from({ length: 5 }, () => call('POST', '/pass/buy', a.token)));
  assert.deepEqual(codes(buys), ['ok', ...Array(4).fill('pass.owned')].sort());
  let p1 = await stored(a.uid);
  assert.equal(p1.gold, 1000 - PASS_GOLD, '금화 130 한 번');
  assert.deepEqual(p1.pass!.paid, [], '사는 것만으로는 칸을 안 받는다');
  // 앞 열여덟을 받아 둔 것으로 — 끝 칸까지 차례로
  const before = Array.from({ length: 19 }, (_, i) => i + 1).filter((s) => s !== 3 && s !== 4);
  assert.equal((await call('POST', '/pass/claim', a.token, { slot: 20, track: 'paid' })).body['code'], 'pass.order');
  await saveProfileTrusted(a.uid, { ...p1, pass: { ...p1.pass!, paid: before } });
  for (const slot of [3, 4]) assert.equal((await call('POST', '/pass/claim', a.token, { slot, track: 'paid' })).status, 200);
  const finale = await Promise.all([1, 2, 3].map(() => call('POST', '/pass/claim', a.token, { slot: 20, track: 'paid' })));
  assert.deepEqual(codes(finale), ['ok', 'pass.claimed', 'pass.claimed']);
  p1 = await stored(a.uid);
  assert.deepEqual([p1.pass!.paid, p1.materials], [Array.from({ length: 20 }, (_, i) => i + 1), 1 + 2]);
  assert.ok(p1.roster[S.finale], '끝 칸의 장수');
  assert.deepEqual(p1.skins?.owned[S.finale], ['samguk']);
  ok('금화로 사기 다섯을 동시에 → 하나만 · 금화 −130 한 번 · 유료 칸은 하나씩 · 끝 칸 장수와 의상');

  // ── 저장으로 우기기 ──
  const put = await call('PUT', '/profile', a.token, { ...p1, pass: { ...p1.pass!, free: [], points: 99_999 } });
  assert.equal(put.status, 200, JSON.stringify(put.body).slice(0, 200));
  const kept = await stored(a.uid);
  assert.deepEqual(kept.pass, p1.pass);
  ok('저장(PUT)으로 점수 · 받은 칸을 못 고친다');

  // ── 장부 · 대조 · 추적표 · 관리자 ──
  const grants = (await grantsOfAccount(pool, a.uid)).filter((g) => g.kind === 'pass');
  // 무료 1(군량 MAX)은 군량이 이미 가득이라 장부에 적을 것이 없다
  assert.equal(grants.length, 6);
  assert.ok(grants.every((g) => g.status === 'ok'), JSON.stringify(grants));
  assert.deepEqual(grants.map((g) => g.ref).sort(), [`pass:${ID}:2:free`, `pass:${ID}:3:free`, `pass:${ID}::paid`, `pass:${ID}:20:paid`, `pass:${ID}:3:paid`, `pass:${ID}:4:paid`].sort());
  const units = (await pool.query<{ origin: string; flag: string | null }>('select origin, flag from market_items where uid = $1', [a.uid])).rows;
  assert.ok(units.length === 1 && units.every((u) => u.origin === 'pass' && u.flag === null), JSON.stringify(units));
  const bad = (await pool.query('select kind, key from anomalies where uid = $1', [a.uid])).rows;
  assert.deepEqual(bad, [], '이상 징후 없음');
  const admin = (await readUser(a.uid))!.pass!;
  assert.deepEqual([admin.season, admin.open, admin.reached, admin.paid.length], [ID, true, 20, 20]);
  assert.equal(readSeasons(Date.now()).current?.id, ID);
  ok('장부의 짝 · 지급 대조 맞음 · 아이템의 출처는 출정록 · 이상 징후 없음 · 관리자 계정 상세');

  // ── 달러로 ──
  const b = await makeUser();
  await saveProfileTrusted(b.uid, rich());
  const order = await call('POST', '/pay/order', b.token, { product: 'pass', consent: LEGAL_VERSIONS.purchase, locale: 'ko' });
  assert.equal(order.status, 200, JSON.stringify(order.body));
  const id0 = order.body['orderId'] as string;
  const again = await call('POST', '/pay/order', b.token, { product: 'pass', consent: LEGAL_VERSIONS.purchase });
  assert.equal(again.status, 200, JSON.stringify(again.body));
  const id1 = again.body['orderId'] as string;
  assert.equal((await call('POST', `/pay/fake/${id0}`, null, { action: 'pay' })).status, 409, '닫힌 결제창으로는 결제가 안 된다');
  ok('결제창을 닫고 다시 누르면 앞 창을 닫고 새로 연다');
  // 달러 결제창을 열어 둔 채 금화로 — 창을 닫고 산다. 이미 결제됐으면 그 결제를 지급하고 금화는 안 받는다
  const d = await makeUser();
  await saveProfileTrusted(d.uid, rich());
  const d1 = (await call('POST', '/pay/order', d.token, { product: 'pass', consent: LEGAL_VERSIONS.purchase })).body['orderId'] as string;
  assert.equal((await call('POST', '/pass/buy', d.token)).status, 200);
  assert.equal((await call('POST', `/pay/fake/${d1}`, null, { action: 'pay' })).status, 409);
  const e = await makeUser();
  await saveProfileTrusted(e.uid, rich());
  const e1 = (await call('POST', '/pay/order', e.token, { product: 'pass', consent: LEGAL_VERSIONS.purchase })).body['orderId'] as string;
  await call('POST', `/pay/fake/${e1}`, null, { action: 'pay' });
  assert.equal((await call('POST', '/pass/buy', e.token)).body['code'], 'pass.owned');
  assert.equal((await stored(e.uid)).gold, 1000, '금화는 그대로');
  ok('달러 결제창을 열어 둔 채 금화로 — 창을 닫고 산다 · 이미 결제됐으면 지급하고 금화는 안 받는다');
  // 창이 둘 열린 채 둘 다 결제된 자리를 만든다 — 앞 주문의 만든 시각을 31분 당기면 둘째 주문이 열린다
  await pool.query(`update payment_orders set created_at = created_at - interval '31 minutes' where order_id = $1`, [id1]);
  const second = await call('POST', '/pay/order', b.token, { product: 'pass', consent: LEGAL_VERSIONS.purchase });
  assert.equal(second.status, 200, JSON.stringify(second.body));
  const id2 = second.body['orderId'] as string;
  for (const id of [id1, id2]) await call('POST', `/pay/fake/${id}`, null, { action: 'pay' });
  const done = await Promise.all([id1, id1, id2, id2].map((id) => call('POST', '/pay/confirm', b.token, { order: id })));
  const rows = (await pool.query<{ order_id: string; status: string; fail_code: string | null }>(
    'select order_id, status, fail_code from payment_orders where uid = $1 and order_id <> $2', [b.uid, id0])).rows;
  assert.deepEqual(rows.map((r) => `${r.status}/${r.fail_code}`).sort(), ['failed/passOnce', 'granted/null'], JSON.stringify(done));
  const q = await stored(b.uid);
  assert.deepEqual([q.gold, q.pass!.paid.length, q.materials], [1000, 0, 0], '금화는 그대로');
  assert.equal((await call('POST', '/pay/order', b.token, { product: 'pass', consent: LEGAL_VERSIONS.purchase })).body['code'], 'pass.owned');
  const refs = (await pool.query<{ ref: string | null }>(`select ref from account_ledger where uid = $1 and phase = 'action' and source like 'POST /pay/%'`, [b.uid])).rows;
  assert.equal(refs.length, 1);
  assert.match(refs[0]!.ref!, /^pay:/);
  assert.deepEqual((await pool.query('select kind, key from anomalies where uid = $1', [b.uid])).rows, []);
  ok('패스 주문 둘이 다 결제되어 동시에 넷이 확정 → 하나만 지급 · 하나는 failed passOnce(환불 대상) · 유료 칸 한 번');

  // ── 수성 성공 — 막은 판마다 2점 ──
  const h = await makeUser();
  await saveProfileTrusted(h.uid, { ...rich(), pass: freshPass(ID) });
  const log = (winner: string, at: number) => pool.query(
    `insert into defense_log (defender_id, attacker_city, seed, winner, reason, attacker_power, defender_power, defender_squad, replay, attacker_size, at)
     values ($1, '시험성', 1, $2, 'settled', 1, 1, 'def', '{}', 3, $3)`, [h.uid, winner, new Date(at)]);
  await log('P2', S.openAt - 1_000);   // 시즌 전 — 안 센다
  await log('P1', Date.now());         // 뚫렸다 — 안 센다
  await log('P2', Date.now()); await log('P2', Date.now());
  const read = async () => ((await call('GET', '/profile', h.token)).body['pass'] as { points: number }).points;
  assert.equal(await read(), 4, '들어오는 응답에 이미 실려 있다');
  await log('P2', Date.now());
  await Promise.all([1, 2, 3, 4].map(() => scoreHeldNow(h.uid, Date.now())));
  assert.equal(await read(), 6);
  assert.deepEqual((await pool.query('select kind, key from anomalies where uid = $1', [h.uid])).rows, []);
  ok('수성 성공 — 이번 시즌에 막은 판만 2점씩 · 동시에 넷이 세도 한 번 · 이상 징후 없음');

  // ── 닫힌 뒤 — 못 받은 유료 칸 ──
  const f = await makeUser();
  await saveProfileTrusted(f.uid, { ...rich(), pass: { ...freshPass(ID), points: FULL, boughtAt: Date.now(), paid: [1] } });
  const later = S.closeAt + 1_000;
  const sent = await Promise.all([1, 2, 3].map(() => sendPassClose(f.uid, later)));
  assert.deepEqual([...sent].sort(), [0, 0, 3]);
  const mails = (await pool.query<{ id: string }>(`select id from mail where target_uid = $1 and sent_by = 'pass:close'`, [f.uid])).rows;
  assert.equal(mails.length, 3);
  for (const m of mails) {
    const got = await call('POST', `/mail/${m.id}/claim`, f.token);
    assert.equal(got.status, 200, JSON.stringify(got.body).slice(0, 200));
  }
  const g = await stored(f.uid);
  assert.ok(g.roster[S.finale] && g.pass!.closed === true);
  assert.ok((await grantsOfAccount(pool, f.uid)).every((x) => x.status === 'ok'));
  ok('시즌이 닫히고 동시에 셋이 마무리 → 우편 셋이 한 번만 · 다 받으면 끝 칸 장수 · 지급 대조 맞음');

  // ── 시즌 밖 ──
  SEASON_TUNING.test = null;
  assert.equal((await call('POST', '/pass/claim', a.token, { slot: 1, track: 'free' })).body['code'], 'pass.closed');
  assert.equal((await call('POST', '/pay/order', a.token, { product: 'pass', consent: LEGAL_VERSIONS.purchase })).body['code'], 'pass.closed');
  ok('시즌이 닫히면 칸 받기 · 주문 모두 거절');
  console.log('\n출정록 스모크 통과');
} finally {
  for (const uid of made) {
    await pool.query('delete from payment_events where order_id in (select order_id from payment_orders where uid = $1)', [uid]);
    await pool.query('delete from payment_orders where uid = $1', [uid]);
    await pool.query('delete from mail where target_uid = $1', [uid]);
    const d = await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${uid}`, { method: 'DELETE', headers });
    if (!d.ok) console.error(`! 시험 계정을 못 지웠다 — ${uid} ${d.status}`);
  }
  await app.close();
  await pool.end();
}
