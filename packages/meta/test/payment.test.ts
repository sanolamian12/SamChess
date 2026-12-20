/**
 * 결제 — 상품 표 · 지급 규칙 · 결제사 응답 맞추기 (2026-12-20, `payment.ts`). 두 번 지급을 막는 것은 DB(서버 `pay/grant.ts`)라
 * 여기가 아니라 `npm run smoke:pay`가 본다 — 여기서는 「한 번 지급하면 계정이 어떻게 되나」와 「위조한 금액을 알아보나」.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ACTION_SOURCES, ON_SALE_KINDS, PAY_CHECKOUT_MINUTES, PRODUCTS, PRODUCT_KINDS, createProfile, grantProduct, ledgerDelta, ledgerValues,
  onSale, paymentMismatch, productById, unexpectedIncreases,
} from '../src/index.ts';
import type { Product } from '../src/index.ts';

describe('상품 표', () => {
  it('id는 고유 · 가격은 양의 정수(최소 단위) · 종류는 아는 것', () => {
    const ids = PRODUCTS.map((p) => p.id);
    assert.equal(new Set(ids).size, ids.length);
    for (const p of PRODUCTS) {
      assert.ok(Number.isInteger(p.price.amount) && p.price.amount > 0, p.id);
      assert.ok(Number.isInteger(p.gold) && p.gold > 0, p.id);
      assert.match(p.price.currency, /^[A-Z]{3}$/);
      assert.ok((PRODUCT_KINDS as readonly string[]).includes(p.kind));
    }
  });

  it('금화 꾸러미 여섯은 2026-12-07 기획자 값 그대로', () => {
    assert.deepEqual(PRODUCTS.map((p) => [p.gold, p.price.amount]), [[35, 3000], [60, 5000], [130, 10000], [280, 20000], [450, 30000], [800, 50000]]);
  });

  it('비쌀수록 금화도 많고 냥당 값은 싸진다(단조)', () => {
    for (let i = 1; i < PRODUCTS.length; i++) {
      const a = PRODUCTS[i - 1]!, b = PRODUCTS[i]!;
      assert.ok(b.price.amount > a.price.amount && b.gold > a.gold);
      assert.ok(b.price.amount / b.gold < a.price.amount / a.gold, `${b.id}의 냥당 값`);
    }
  });

  it('지금 파는 것은 금화뿐 — 나머지 종류는 자리만', () => {
    assert.deepEqual(ON_SALE_KINDS, ['gold']);
    assert.ok(PRODUCTS.every((p) => onSale(p)));
    assert.equal(onSale(productById('없는상품')), false);
    const stipend: Product = { id: 'stipend30', kind: 'stipend', gold: 0, price: { currency: 'KRW', amount: 9900 } };
    assert.equal(onSale(stipend), false);
    assert.throws(() => grantProduct(createProfile('결제', 1), stipend), /아직 팔지 않는/);
  });

  it('결제창은 Stripe가 받는 범위(30분 ~ 24시간)', () => {
    assert.ok(PAY_CHECKOUT_MINUTES >= 30 && PAY_CHECKOUT_MINUTES <= 24 * 60);
  });
});

describe('지급', () => {
  it('금화 꾸러미 하나 = 그 금화만큼, 다른 칸은 그대로', () => {
    const p = createProfile('결제', 1);
    const next = grantProduct(p, productById('gold130')!);
    assert.equal(next.gold, p.gold + 130);
    assert.deepEqual(ledgerDelta(ledgerValues(p), ledgerValues(next)), { gold: 130 });
  });

  it('장부 — 금화는 결제 확정 · 웹훅으로만 늘 수 있고, 주문 만들기는 아무것도 못 늘린다', () => {
    const d = { gold: 35 };
    assert.deepEqual(unexpectedIncreases(d, ACTION_SOURCES['POST /pay/confirm']!), []);
    assert.deepEqual(unexpectedIncreases(d, ACTION_SOURCES['POST /pay/webhook/:provider']!), []);
    assert.deepEqual(unexpectedIncreases(d, ACTION_SOURCES['POST /pay/order']!), ['gold']);
    assert.deepEqual(unexpectedIncreases(d, ACTION_SOURCES['POST /pay/fake/:orderId']!), ['gold']);
    // 결제 길이 금화 말고 다른 것(카드 · 장수)을 늘리면 징후다
    assert.deepEqual(unexpectedIncreases({ 'cards.jo-un': 1 }, ACTION_SOURCES['POST /pay/confirm']!), ['cards']);
  });
});

describe('결제사가 말한 결제가 이 주문의 것인가', () => {
  const order = { orderId: 'sc_1', currency: 'KRW', amount: 50_000 };
  it('같으면 지급(통화 대소문자는 무시 — Stripe는 소문자로 준다)', () => {
    assert.equal(paymentMismatch(order, { orderId: 'sc_1', currency: 'krw', amount: 50_000 }), null);
  });
  it('1,000원 내고 5만 원 꾸러미 — 금액이 다르면 보류', () => {
    assert.equal(paymentMismatch(order, { orderId: 'sc_1', currency: 'KRW', amount: 1_000 }), 'amount');
  });
  it('다른 통화 · 다른 주문의 결제', () => {
    assert.equal(paymentMismatch(order, { orderId: 'sc_1', currency: 'USD', amount: 50_000 }), 'currency');
    assert.equal(paymentMismatch(order, { orderId: 'sc_2', currency: 'KRW', amount: 50_000 }), 'orderId');
    assert.equal(paymentMismatch(order, { orderId: null, currency: 'KRW', amount: 50_000 }), 'orderId');
  });
});
