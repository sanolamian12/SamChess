/**
 * 관리자 「결제」 눈 확인 (2027-01-02, 수익 모델 ③-3) — 가짜 결제사로 주문을 심고(이 도구 안의 게임 API) 화면에서 환불 · 막힘 풀기를 누른다.
 *
 *   SHOTS=<dir> npm run look:payAdmin      # 5174(관리자 화면) · 8788(관리자 API, 가짜 결제사) 필요. 게임 API는 제 안에서
 */
import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import Fastify from 'fastify';
import { chromium } from 'playwright';
import { LEGAL_VERSIONS, createProfile } from '@samchess/meta';
import { refuseProduction } from './devOnly.ts';
import { shotDir } from './shotDir.ts';
import { adminSession, cleanupUsers, madeUsers, makeAdmin, makeUser } from './adminLook.ts';
import { pool } from '../packages/server-api/src/db.ts';
import { saveProfileTrusted } from '../packages/server-api/src/profileStore.ts';
import { registerRoutes } from '../packages/server-api/src/routes.ts';
import { attachRequestContext } from '../packages/server-api/src/requestContext.ts';
import { useProvider } from '../packages/server-api/src/pay/config.ts';
import { syncReversal } from '../packages/server-api/src/pay/reverse.ts';
import { fakeProvider } from '../packages/server-api/src/pay/fake.ts';

refuseProduction('look:payAdmin');
const BASE = process.env['ADMIN_BASE'] ?? 'http://localhost:5174', SHOTS = process.env['SHOTS'] ?? shotDir('pay_admin_ux');
const fake = fakeProvider();
useProvider(fake);
const app = Fastify();
attachRequestContext(app);
registerRoutes(app);
await app.ready();
const post = async (url: string, token: string, payload: object) => (await app.inject({ method: 'POST', url, payload, headers: { authorization: `Bearer ${token}` } })).json() as Record<string, string>;
const buy = async (token: string, product: string): Promise<string> => {
  const id = (await post('/pay/order', token, { product, consent: LEGAL_VERSIONS.purchase }))['orderId']!;
  fake.pay(id);
  assert.equal((await post('/pay/confirm', token, { order: id }))['status'], 'granted');
  return id;
};
const b = await chromium.launch();
try {
  const [admin, clean, bad] = await Promise.all([makeAdmin('look-pay'), makeUser('look-pay', 'clean'), makeUser('look-pay', 'bad')]);
  await Promise.all([clean, bad].map((u) => saveProfileTrusted(u.uid, createProfile(`결제성${randomUUID().slice(0, 5)}`, 21))));
  const good = await buy(clean.token, 'gold130');
  const one = await buy(bad.token, 'gold130'), two = await buy(bad.token, 'packHahu');
  await Promise.all([one, two].map((id, i) => { fake.setDispute(id, `dp_${randomUUID().slice(0, 8)}${i}`, 'needs_response'); return syncReversal(id, fake, Date.now()); }));

  const page = await (await b.newContext({ viewport: { width: 1440, height: 1100 } })).newPage();
  page.setDefaultTimeout(20_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await adminSession(page, admin);
  await page.goto(`${BASE}/#/payments`, { waitUntil: 'networkidle' });
  const find = async (q: string): Promise<void> => {
    await page.fill('[data-field="q"]', q);
    await page.click('[data-panel="orders"] button[type="submit"]');
  };
  await page.check('[data-field="test"]');
  await find(bad.email);
  await page.waitForSelector(`[data-order="${two}"]`);
  await page.click(`[data-order="${two}"] td:last-child`);
  await page.waitForSelector(`[data-detail="${two}"] table`);
  // 둘 다 「정당한 까닭이 없다」고 판정해야 막힌다
  const judge = `[data-detail="${two}"] [data-form="judge"]`;
  for (const id of await page.locator(`${judge} [data-field="dispute"] option`).evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value))) {
    assert.equal(await page.getByText('결제 막힘', { exact: true }).count(), 0);
    await page.selectOption(`${judge} [data-field="dispute"]`, id);
    await page.selectOption(`${judge} [data-field="verdict"]`, 'unjustified');
    await page.fill(`${judge} [data-field="reason"]`, '대화 기록을 봄');
    await page.locator(judge).getByRole('button', { name: '판정' }).click();
    await page.screenshot({ path: `${SHOTS}/judge.png`, fullPage: true });
    const done = page.waitForResponse((r) => r.url().includes('/judge') && r.ok());
    await page.click(`${judge} [data-action="run"]`);
    await done;
    await page.locator('tr', { hasText: id }).getByText('정당한 까닭이 없다').first().waitFor();
  }
  await page.getByText('결제 막힘', { exact: true }).waitFor();
  console.log('✓ 지불 거절을 판정한다 — 둘째에서 막힌다');
  await page.screenshot({ path: `${SHOTS}/dispute.png`, fullPage: true });
  await page.locator(`[data-detail="${two}"] [data-field="reason"]`).last().fill('손님과 연락해 확인함');
  await page.getByRole('button', { name: '결제 막힘 풀기' }).click();
  await page.click('[data-action="run"]');
  await page.waitForSelector(`[data-detail="${two}"] .ok`);
  await page.getByText('결제 막힘', { exact: true }).waitFor({ state: 'detached' });
  console.log('✓ 지불 거절 둘로 막힌 결제를 푼다');

  await find(good);
  await page.waitForSelector(`[data-order="${good}"]`);
  await page.click(`[data-order="${good}"] td:last-child`);
  await page.waitForSelector(`[data-detail="${good}"] [data-field="check"]`);
  await page.selectOption('[data-field="mode"]', 'unused');
  await page.fill(`[data-detail="${good}"] [data-field="reason"]`, '마음이 바뀌었다고 함');
  await page.getByRole('button', { name: '환불', exact: true }).click();
  await page.screenshot({ path: `${SHOTS}/refund.png`, fullPage: true });
  await page.click('[data-action="run"]');
  await page.waitForSelector(`[data-detail="${good}"] .ok`);
  await page.screenshot({ path: `${SHOTS}/refunded.png`, fullPage: true });
  const r = (await pool.query<{ status: string; refund_mode: string }>('select status, refund_mode from payment_orders where order_id = $1', [good])).rows[0]!;
  assert.deepEqual([r.status, r.refund_mode], ['refunded', 'unused']);
  console.log('✓ 안 쓴 만큼 환불한다');
  await page.goto(`${BASE}/#/audit`, { waitUntil: 'networkidle' });
  await page.getByText('안 쓴 만큼', { exact: false }).first().waitFor();
  await page.screenshot({ path: `${SHOTS}/audit.png` });
  assert.deepEqual(errors, []);
  console.log('✓ 감사 로그에 사람 말로 남는다');
} finally {
  await b.close();
  await app.close();
  await pool.query('delete from payment_events where order_id in (select order_id from payment_orders where uid = any($1::uuid[]))', [madeUsers]);
  await pool.query('delete from payment_disputes where uid = any($1::uuid[])', [madeUsers]);
  await pool.query('delete from payment_orders where uid = any($1::uuid[])', [madeUsers]);
  await cleanupUsers();
  await pool.end();
}
