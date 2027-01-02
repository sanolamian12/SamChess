/**
 * **결제 라우트** (2026-12-20, 수익 모델 트랙 ③ · 설계안 §6-2) — 게임 API 안에 붙는다(새 Fastify 앱을 안 띄운다 — 요청 맥락 · 버거움 · 트래픽 훅이 이미 걸려 있다).
 *
 * | 길 | 하는 일 | 장부 |
 * |---|---|---|
 * | `GET /pay/config` | 결제를 받는가 · 결제사 · 시험인가 · 공개용 키(화면이 금화 카드를 켤지 · 결제창을 그릴 때) | — |
 * | `POST /pay/order` | 주문 만들기 → 게임 안 결제창(`clientSecret` · 가짜면 `frame`). 금액은 상품 표에서 | 계정 안 바꿈 |
 * | `POST /pay/confirm` | 결제창이 끝난 화면이 「내 주문 어떻게 됐나」 — 결제사에 직접 물어 지급 | 금화 |
 * | `POST /pay/close` | 결제창의 [닫기] — 결제사에서 창을 닫아 곧바로 다시 살 수 있게. 그 순간 결제됐으면 지급 | 금화 |
 * | `POST /pay/webhook/:provider` | 결제사의 알림 — 서명 확인 → 결제사에 다시 물어 지급 · 환불과 지불 거절이면 거두거나 돌려준다 | 금화 · 준 것 |
 * | `GET · POST /pay/fake/:orderId` | 가짜 결제창(개발 — 가짜 결제사일 때만) | 계정 안 바꿈 |
 *
 * **결제에는 로컬 폴백이 없다** — 화면은 서버에 못 닿으면 단추를 막고 말한다. **확정 · 웹훅은 점검 · 버거움 중에도 받는다**(돈이 이미 빠진
 * 사람을 돌려보내지 않는다 — `overload.ts`의 층 4). 새 주문만 점검 30분 전부터 막는다.
 * 결제창은 게임 안에 뜬다(2026-12-27) — 페이지를 안 떠나므로 돌아올 주소도 없다. 화면이 꺼져도 웹훅이 지급한다.
 */
import type { FastifyInstance, FastifyReply } from 'fastify';
import { LEGAL_VERSIONS, PRODUCTS, STARTER_ORDER_HOLD_MINUTES, canBuyProduct, maintenanceGate, onSale, productById } from '@samchess/meta';
import type { ReasonParams } from '@samchess/meta';
import { verifyToken } from '../auth.ts';
import { outagesNow } from '../maintenance.ts';
import { activeProvider, isFake } from './config.ts';
import { fakeCheckoutPage } from './fake.ts';
import { settleOrder } from './grant.ts';
import { getProfile } from '../profileStore.ts';
import { sendPassClose } from '../passCloseMail.ts';
import type { SettleOutcome } from './grant.ts';
import { clearOpenOrders, closeOrder } from './openOrders.ts';
import { failOrder, insertOrder, readOrder, readOrderByPayment, readOrderByTx, recordPayEvent, setTxId } from './orders.ts';
import { ProviderUnavailable } from './provider.ts';
import { payBlocked, syncReversal } from './reverse.ts';

const refuse = (reply: FastifyReply, code: string, reason: string, params?: ReasonParams) =>
  reply.code(400).send({ error: reason, code, ...(params ? { params } : {}) });

/** 확정 · 웹훅의 응답 — 화면이 읽는 모양 */
function outcomeBody(o: SettleOutcome): Record<string, unknown> {
  switch (o.kind) {
    case 'granted': return { status: 'granted', gold: o.gold, profile: o.profile };
    case 'already': return { status: 'granted', gold: o.gold, already: true, ...(o.profile ? { profile: o.profile } : {}) };
    case 'pending': return { status: 'pending' };
    case 'failed': return { status: 'failed', code: o.code };
    case 'held': return { status: 'held' };
    case 'noProfile': return { status: 'held' };
  }
}

export function registerPayRoutes(root: FastifyInstance): void {
  root.get('/pay/config', async () => {
    const p = activeProvider();
    return { enabled: p !== null, provider: p?.id ?? null, test: p?.test ?? false, publicKey: p?.publicKey ?? null, products: PRODUCTS.filter((x) => onSale(x)).map((x) => x.id) };
  });

  root.post('/pay/order', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const b = (req.body ?? {}) as { product?: unknown; locale?: unknown; consent?: unknown };
    const product = typeof b.product === 'string' ? productById(b.product) : undefined;
    if (!onSale(product)) return refuse(reply, 'pay.notOnSale', '지금 팔지 않는 상품입니다');
    const provider = activeProvider();
    if (!provider) return refuse(reply, 'pay.unavailable', '지금은 결제할 수 없습니다');
    const gate = maintenanceGate(outagesNow(), Date.now());
    if (!gate.ok) return refuse(reply, 'pay.maintenance', '곧 점검이 있어 지금은 결제할 수 없습니다', { min: Number(gate.params?.['min'] ?? 0) });

    // 지불 거절이 둘이면 결제만 막는다(결정 43 ③) — 관리자가 푼다
    if (await payBlocked(user.uid)) return refuse(reply, 'pay.blocked', '이 계정은 지금 결제할 수 없습니다. 문의해 주세요');
    // 구매 확인창이 보여 준 글의 버전 — 없거나 낡았으면 주문을 안 만든다. 주문에 때와 함께 적는다
    if (b.consent !== LEGAL_VERSIONS.purchase) return refuse(reply, 'legal.stale', '약관이 바뀌었습니다. 게임을 다시 열어 주세요');

    // 스타트업 패키지는 묶음마다 한 번 · 녹봉은 남아 있는 동안 한 장 · 출정록은 시즌마다 한 번 — 결제창을 열기 전에 막는다. 닫고 온 앞 결제창은 결제사에서 닫고
    // 새로 연다(2026-12-26, `openOrders.ts`). 보조일 뿐이다 — 그래도 둘이 다 결제되면 두 번째 지급이 거절되어 `failed once`(`grant.ts`)
    const once = product.kind === 'starter' || product.kind === 'stipend' || product.kind === 'pass';
    const cleared = !once || await clearOpenOrders(user.uid, product.kind, provider);
    // 지난 시즌의 못 받은 유료 칸이 남아 있으면 먼저 보낸다(`passCloseMail.ts`) — 새 패스가 그 기록을 덮는다
    if (product.kind === 'pass') await sendPassClose(user.uid, Date.now());
    // 앞 창을 닫으려는 순간 이미 결제돼 지급됐을 수 있다 — 살 수 있는지는 정리한 **뒤에** 본다
    const profile = await getProfile(user.uid);
    if (!profile) return reply.code(404).send({ error: 'no profile' });
    const can = canBuyProduct(profile, product, Date.now());
    if (!can.ok) return refuse(reply, can.code ?? 'pay.notOnSale', can.reason, can.params);
    if (!cleared) {
      return product.kind === 'pass'
        ? refuse(reply, 'pay.passOpen', '결제를 마치지 않은 출정록 주문이 있습니다. 30분 뒤에 다시 해 주세요', { min: STARTER_ORDER_HOLD_MINUTES })
        : refuse(reply, 'pay.tooMany', '결제를 마치지 않은 주문이 있습니다. 잠시 뒤에 다시 해 주세요');
    }
    const order = await insertOrder(user.uid, product, provider, LEGAL_VERSIONS.purchase);
    if (!order) return refuse(reply, 'pay.tooMany', '결제를 마치지 않은 주문이 많습니다. 잠시 뒤에 다시 해 주세요');
    const self = `${req.protocol}://${req.headers.host ?? 'localhost'}`;
    try {
      const { txId, window } = await provider.checkout(order, self, typeof b.locale === 'string' ? b.locale : null);
      await setTxId(order.order_id, txId);
      await recordPayEvent({ provider: provider.id, eventId: null, orderId: order.order_id, kind: 'checkout', body: { txId }, outcome: 'created' });
      return { orderId: order.order_id, ...window };
    } catch (e) {
      if (!(e instanceof ProviderUnavailable)) throw e;
      req.log.error(e, `[pay] 결제창을 못 만들었다 — ${order.order_id}`);
      await failOrder(order.order_id, 'checkout');
      await recordPayEvent({ provider: provider.id, eventId: null, orderId: order.order_id, kind: 'checkout', body: { error: e.message }, outcome: 'error:checkout' });
      return refuse(reply, 'pay.unavailable', '지금은 결제할 수 없습니다');
    }
  });

  root.post('/pay/confirm', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const orderId = (req.body as { order?: unknown } | null)?.order;
    const order = typeof orderId === 'string' ? await readOrder(orderId) : null;
    // 남의 주문은 「없다」와 같게 — 있는지 없는지도 알려 주지 않는다
    if (!order || order.uid !== user.uid) return reply.code(404).send({ error: 'no order' });
    // 이미 지급됐으면 결제사에 다시 묻지 않는다 — 같은 응답(멱등)
    if (order.status === 'granted') return outcomeBody({ kind: 'already', profile: await getProfile(user.uid), gold: order.gold });
    const provider = activeProvider();
    if (!provider || provider.id !== order.provider) return outcomeBody({ kind: 'pending' });
    let paid;
    try {
      paid = await provider.lookup(order);
    } catch (e) {
      if (!(e instanceof ProviderUnavailable)) throw e;
      // 결제사가 잠깐 안 받는다 — 웹훅이 뒤에 지급한다. 화면은 「확인 중」
      return { status: 'pending' };
    }
    const out = await settleOrder(order, paid);
    await recordPayEvent({ provider: provider.id, eventId: null, orderId: order.order_id, kind: 'confirm', body: paid.raw, outcome: out.kind });
    return outcomeBody(out);
  });

  /** 결제창의 [닫기] — 이미 끝난 주문이면 그 결말을 그대로 돌려준다(멱등) */
  root.post('/pay/close', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const orderId = (req.body as { order?: unknown } | null)?.order;
    const order = typeof orderId === 'string' ? await readOrder(orderId) : null;
    if (!order || order.uid !== user.uid) return reply.code(404).send({ error: 'no order' });
    if (order.status === 'granted') return outcomeBody({ kind: 'already', profile: await getProfile(user.uid), gold: order.gold });
    if (order.status !== 'created') return outcomeBody({ kind: 'failed', code: order.fail_code ?? 'failed' });
    return outcomeBody(await closeOrder(order, activeProvider()));
  });

  // 웹훅 — 서명을 몸통 **원문**으로 확인해야 해서 JSON 파서를 이 범위에서만 「글자 그대로」로 바꾼다
  root.register(async (app) => {
    app.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => done(null, body));
    app.post('/pay/webhook/:provider', async (req, reply) => {
      const which = (req.params as { provider: string }).provider;
      const provider = activeProvider();
      if (!provider || provider.id !== which) return reply.code(404).send({ error: 'no provider' });
      const raw = typeof req.body === 'string' ? req.body : '';
      let notice;
      try {
        notice = provider.parseWebhook(req.headers, raw, Date.now());
      } catch {
        notice = null;
      }
      // 서명이 틀렸다 — 결제사는 다시 보내지 않아도 된다(위조 · 낡은 비밀)
      if (!notice) return reply.code(400).send({ error: 'signature' });
      // 환불 · 지불 거절 — 결제 번호로 주문을 찾아 결제사의 지금 상태에 맞춘다(`reverse.ts`). 못 물으면 500 → 결제사가 다시 보낸다
      if (notice.paymentId) {
        const back = await readOrderByPayment(provider, notice.paymentId);
        const out = back ? await syncReversal(back.order_id, provider) : 'noop';
        await recordPayEvent({ provider: provider.id, eventId: notice.eventId, orderId: back?.order_id ?? null, kind: 'webhook', body: notice.body, outcome: out });
        return { received: true, status: out };
      }
      const order = notice.txId ? await readOrderByTx(provider.id, notice.txId) : null;
      if (!order) {
        await recordPayEvent({ provider: provider.id, eventId: notice.eventId, orderId: null, kind: 'webhook', body: notice.body, outcome: 'noop' });
        return { received: true };
      }
      // 몸통은 안 믿는다 — 결제사에 다시 묻는다. 못 물으면 500 → 결제사가 다시 보낸다
      const paid = await provider.lookup(order);
      const out = await settleOrder(order, paid);
      await recordPayEvent({ provider: provider.id, eventId: notice.eventId, orderId: order.order_id, kind: 'webhook', body: notice.body, outcome: out.kind });
      return { received: true, status: out.kind };
    });
  });

  // ── 가짜 결제창 (개발) ───────────────────────────────────────
  root.get('/pay/fake/:orderId', async (req, reply) => {
    const p = activeProvider();
    const id = (req.params as { orderId: string }).orderId;
    const s = isFake(p) ? p.session(id) : undefined;
    if (!s) return reply.code(404).send({ error: 'no fake session' });
    return reply.type('text/html; charset=utf-8').send(fakeCheckoutPage(id, s));
  });

  root.post('/pay/fake/:orderId', async (req, reply) => {
    const p = activeProvider();
    if (!isFake(p)) return reply.code(404).send({ error: 'no fake provider' });
    const id = (req.params as { orderId: string }).orderId;
    const b = (req.body ?? {}) as { action?: unknown; amount?: unknown };
    const amount = typeof b.amount === 'number' && Number.isInteger(b.amount) ? b.amount : undefined;
    const done = b.action === 'pay' ? p.pay(id, amount) : b.action === 'fail' && p.fail(id);
    if (!done) return reply.code(409).send({ error: '이미 끝난 결제창이다' });
    return { done };
  });
}

/** 관리자 · 도구가 주문 하나를 다시 마무리한다(결제사에 다시 묻고 지급) — 지금은 스모크만 */
export async function recheckOrder(orderId: string): Promise<SettleOutcome | null> {
  const order = await readOrder(orderId);
  const provider = activeProvider();
  if (!order || !provider || provider.id !== order.provider) return null;
  return settleOrder(order, await provider.lookup(order));
}
