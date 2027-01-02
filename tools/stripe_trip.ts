/**
 * Stripe 진짜 왕복 도구 (2026-12-26, 수익 모델 ③-2) — 사람이 결제창에서 카드를 넣는 동안 계정을 심고, 결과를 읽고, 치운다.
 *
 *   node --experimental-strip-types --env-file=.env tools/stripe_trip.ts setup            시험 계정(안내를 다 본 상태)을 심고 로그인 값을 찍는다
 *   … tools/stripe_trip.ts order <email> <password> <상품>                                 화면 없이 주문만(결제창은 게임 안에만 뜬다, 2026-12-27)
 *   … tools/stripe_trip.ts expire <주문>                                                   그 결제창을 만료시킨다(30분을 안 기다린다) → 웹훅이 failed로
 *   … tools/stripe_trip.ts show <uid>                                                      주문 · 사건 · 계정 · 장부 + Stripe에 직접 물은 세션
 *   … tools/stripe_trip.ts recheck <주문>                                                  결제사에 다시 묻는다(`recheckOrder` — 빈 AUD를 채운다)
 *   … tools/stripe_trip.ts clean <uid>                                                     주문 · 사건 · 우편 · 계정을 지운다
 *
 * 필요한 것: `.env`의 `SAMCHESS_PAY_PROVIDER=stripe` · 시험 키 · `npm run server-api` · `npm run dev` ·
 *   `stripe listen --events checkout.session.completed,checkout.session.async_payment_succeeded,checkout.session.async_payment_failed,checkout.session.expired --forward-to localhost:8787/pay/webhook/stripe`
 *   (CLI 1.57은 `--events`가 없으면 곧바로 끝난다).
 * **시험 키가 아니면 멈춘다. 키는 어디에도 찍지 않는다.**
 */
import { randomBytes } from 'node:crypto';
import { BASICS_TAB, GUIDE_IDS, LEGAL_VERSIONS, completeTutorial, createProfile, markGuideSeen } from '@samchess/meta';
import type { PlayerProfile } from '@samchess/meta';
import { refuseProduction } from './devOnly.ts';
import { quietRaid } from './quietRaid.ts';
import { pool } from '../packages/server-api/src/db.ts';
import { saveProfileTrusted } from '../packages/server-api/src/profileStore.ts';

refuseProduction('stripe_trip');
const KEY = process.env['STRIPE_SECRET_KEY'] ?? '';
if (!/^(sk|rk)_test_/.test(KEY)) throw new Error('Stripe 시험 키(sk_test_)가 아니다 — 이 도구는 시험 키로만 돈다');
const SUPABASE_URL = process.env['SUPABASE_URL']!;
const ANON = process.env['SUPABASE_ANON_KEY']!;
const SECRET = process.env['SUPABASE_SECRET_KEY']!;
const API = process.env['API'] ?? 'http://localhost:8787';
const ORIGIN = process.env['BASE'] ?? 'http://localhost:5173';
const adminHeaders = { apikey: SECRET, Authorization: `Bearer ${SECRET}`, 'Content-Type': 'application/json' };

async function stripe(path: string, method = 'GET'): Promise<Record<string, unknown>> {
  const r = await fetch(`https://api.stripe.com/v1${path}`, { method, headers: { Authorization: `Bearer ${KEY}` } });
  return (await r.json()) as Record<string, unknown>;
}

const [cmd, a, b, c] = process.argv.slice(2);
try {
  if (cmd === 'setup') {
    const tag = randomBytes(3).toString('hex');
    const email = `stripe-trip-${tag}@samchess.test`;
    const password = `trip-${randomBytes(4).toString('hex')}`;
    const r = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
      method: 'POST', headers: adminHeaders, body: JSON.stringify({ email, password, email_confirm: true }),
    });
    if (!r.ok) throw new Error(`계정 생성 실패 — ${r.status} ${await r.text()}`);
    const uid = ((await r.json()) as { id: string }).id;
    // 안내 · 튜토리얼을 마친 도시 Lv6 — 사람이 들어오자마자 장터로 갈 수 있게(안내가 메인의 다른 건물을 막는다)
    let p = createProfile(`왕복성${tag}`, 21);
    for (const id of GUIDE_IDS) p = markGuideSeen(p, id);
    BASICS_TAB.forEach((id, i) => { p = completeTutorial(p, id, 11 + i).profile; });
    await saveProfileTrusted(uid, quietRaid({ ...p, cityLevel: 6, gold: 0, buildings: { ...p.buildings, palace: 5, barracks: 5, market: 5 } } as PlayerProfile));
    console.log(JSON.stringify({ uid, email, password }, null, 1));
  } else if (cmd === 'order') {
    const l = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
      method: 'POST', headers: { apikey: ANON, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: a, password: b }),
    });
    const token = ((await l.json()) as { access_token: string }).access_token;
    const r = await fetch(`${API}/pay/order`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, origin: ORIGIN, 'Content-Type': 'application/json' },
      body: JSON.stringify({ product: c, consent: LEGAL_VERSIONS.purchase, locale: process.env['UI_LANG'] ?? 'ko' }),
    });
    // 결제창의 열쇠(clientSecret)는 찍지 않는다
    const b2 = (await r.json()) as Record<string, unknown>;
    console.log(r.status, JSON.stringify({ ...b2, ...(b2['clientSecret'] ? { clientSecret: '…' } : {}) }));
  } else if (cmd === 'expire') {
    const tx = (await pool.query<{ provider_tx_id: string }>('select provider_tx_id from payment_orders where order_id = $1', [a])).rows[0]!.provider_tx_id;
    const s = await stripe(`/checkout/sessions/${tx}/expire`, 'POST');
    console.log('Stripe:', s['status'] ?? s['error']);
  } else if (cmd === 'show') {
    const orders = (await pool.query(
      `select order_id, product_id, amount::float8 as amount, currency, status, fail_code, aud::float8 as aud, fx_rate, test, provider_tx_id, created_at, granted_at
         from payment_orders where uid = $1 order by created_at`, [a])).rows as Record<string, unknown>[];
    for (const o of orders) {
      const { provider_tx_id: tx, ...rest } = o;
      console.log('\n■', JSON.stringify(rest));
      const ev = await pool.query(`select kind, outcome, body->>'type' as type, at from payment_events where order_id = $1 order by at`, [o['order_id']]);
      for (const e of ev.rows as { kind: string; outcome: string; type: string | null; at: Date }[]) console.log(`   ${e.at.toISOString()} ${e.kind} ${e.type ?? ''} → ${e.outcome}`);
      if (!tx) continue;
      const s = await stripe(`/checkout/sessions/${tx as string}?expand[]=payment_intent.latest_charge.balance_transaction`);
      const ch = ((s['payment_intent'] as Record<string, unknown> | null)?.['latest_charge'] ?? null) as Record<string, unknown> | null;
      const bt = ch?.['balance_transaction'] as Record<string, unknown> | string | null | undefined;
      console.log('   세션', JSON.stringify({
        status: s['status'], paid: s['payment_status'], currency: s['currency'], subtotal: s['amount_subtotal'], total: s['amount_total'],
        presentment: s['presentment_details'], adaptive: s['adaptive_pricing'], managed: s['managed_payments'], locale: s['locale'],
      }));
      if (ch) {
        console.log('   청구', JSON.stringify({ currency: ch['currency'], amount: ch['amount'], presentment: ch['presentment_details'], country: ((ch['payment_method_details'] as Record<string, unknown> | undefined)?.['card'] as Record<string, unknown> | undefined)?.['country'] }));
        console.log('   잔액거래', bt && typeof bt === 'object' ? JSON.stringify({ amount: bt['amount'], currency: bt['currency'], exchange_rate: bt['exchange_rate'], fee: bt['fee'], net: bt['net'], type: bt['type'] }) : `안 펼쳐짐(${String(bt)})`);
      }
    }
    const p = (await pool.query<{ data: PlayerProfile }>('select data from profiles where uid = $1', [a])).rows[0]?.data;
    console.log('\n계정', JSON.stringify({ gold: p?.gold, materials: p?.materials, grain: p?.grain, stipendUntil: p?.stipendUntil, packs: p?.packs }));
    const led = await pool.query('select source, ref, delta, unexpected from account_ledger where uid = $1 order by id', [a]);
    for (const l of led.rows) console.log('장부', JSON.stringify(l));
  } else if (cmd === 'recheck') {
    const { recheckOrder } = await import('../packages/server-api/src/pay/routes.ts');
    console.log((await recheckOrder(a!))?.kind);
  } else if (cmd === 'clean') {
    await pool.query('delete from payment_events where order_id in (select order_id from payment_orders where uid = $1)', [a]);
    await pool.query('delete from payment_orders where uid = $1', [a]);
    await pool.query('delete from mail where target_uid = $1', [a]);
    const r = await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${a}`, { method: 'DELETE', headers: adminHeaders });
    console.log('정리', r.status);
  } else {
    console.log('setup · order · expire · show · recheck · clean');
  }
} finally {
  await pool.end();
}
