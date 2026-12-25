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
import { STARTER_GOLD, STIPEND_GOLD_NOW, STIPEND_MS, canBuyProduct } from '../src/index.ts';
import type { PlayerProfile } from '../src/index.ts';

/** 지급 — 받았으면 계정, 거절이면 던진다(시험의 편의) */
const granted = (p: PlayerProfile, id: string, at: number): PlayerProfile => {
  const r = grantProduct(p, productById(id)!, at, { seed: 1, orderedAt: at });
  if (!r.ok) throw new Error(`거절 ${r.code}`);
  return r.profile;
};

const T0 = Date.UTC(2027, 0, 10, 12);
const DAY = 86_400_000;

describe('상품 표', () => {
  it('id는 고유 · 가격은 양의 정수(최소 단위) · 종류는 아는 것', () => {
    const ids = PRODUCTS.map((p) => p.id);
    assert.equal(new Set(ids).size, ids.length);
    for (const p of PRODUCTS) {
      assert.ok(Number.isInteger(p.price.amount) && p.price.amount > 0, p.id);
      assert.ok(Number.isInteger(p.gold) && (p.kind === 'pass' ? p.gold === 0 : p.gold > 0), p.id);
      assert.match(p.price.currency, /^[A-Z]{3}$/);
      assert.ok((PRODUCT_KINDS as readonly string[]).includes(p.kind));
    }
  });

  it('금화 꾸러미 여섯은 USD — 결정 21 값(60냥만 결정 32의 US$3.29)', () => {
    const gold = PRODUCTS.filter((p) => p.kind === 'gold');
    assert.deepEqual(gold.map((p) => [p.gold, p.price.currency, p.price.amount]),
      [[35, 'USD', 199], [60, 'USD', 329], [130, 'USD', 699], [280, 'USD', 1_399], [450, 'USD', 2_099], [800, 'USD', 3_499]]);
  });

  it('녹봉 30일권 US$4.99 · 명장 초빙 US$1.99 (결정 24 · 25) — 표의 금화는 규칙 상수와 같다', () => {
    const s = productById('stipend30')!, st = productById('starter')!;
    assert.deepEqual([s.kind, s.price.currency, s.price.amount, s.gold], ['stipend', 'USD', 499, STIPEND_GOLD_NOW]);
    assert.deepEqual([st.kind, st.price.currency, st.price.amount, st.gold], ['starter', 'USD', 199, STARTER_GOLD]);
  });

  it('많이 살수록 냥당 싸다 — 금화 꾸러미 표 전체(결정 32)', () => {
    // 값을 표 순서와 무관하게 금화 수로 줄 세워, 이웃마다 「더 비싸고 · 더 많고 · 냥당 더 싸다」.
    // 결정 21의 60냥 US$3.49는 냥당 5.82¢로 35냥(5.69¢)보다 비쌌다 — 결정 32가 US$3.29(5.48¢)로 고쳤다
    const gold = PRODUCTS.filter((p) => p.kind === 'gold').slice().sort((a, b) => a.gold - b.gold);
    assert.ok(gold.length >= 2);
    for (let i = 1; i < gold.length; i++) {
      const a = gold[i - 1]!, b = gold[i]!;
      assert.equal(b.price.currency, a.price.currency, '한 통화로 견준다');
      assert.ok(b.price.amount > a.price.amount && b.gold > a.gold, `${b.id}는 ${a.id}보다 비싸고 많다`);
      assert.ok(b.price.amount / b.gold < a.price.amount / a.gold, `${b.id}의 냥당 값이 ${a.id}보다 싸다`);
    }
  });

  it('지금 파는 것은 금화 · 녹봉 · 명장 초빙 — 패스(결정 17, US$6.99) — 의상은 자리만', () => {
    assert.deepEqual(ON_SALE_KINDS, ['gold', 'stipend', 'starter', 'pass']);
    assert.ok(PRODUCTS.every((p) => onSale(p)));
    assert.equal(onSale(productById('없는상품')), false);
    assert.deepEqual(productById('pass'), { id: 'pass', kind: 'pass', gold: 0, price: { currency: 'USD', amount: 699 } });
    const skin: Product = { id: 'skin', kind: 'skin', gold: 0, price: { currency: 'USD', amount: 199 } };
    assert.equal(onSale(skin), false);
    assert.throws(() => grantProduct(createProfile('결제', 1), skin, T0, { seed: 1, orderedAt: T0 }), /아직 팔지 않는/);
  });

  it('결제창은 Stripe가 받는 범위(30분 ~ 24시간)', () => {
    assert.ok(PAY_CHECKOUT_MINUTES >= 30 && PAY_CHECKOUT_MINUTES <= 24 * 60);
  });
});

describe('지급', () => {
  it('금화 꾸러미 하나 = 그 금화만큼, 다른 칸은 그대로', () => {
    const p = createProfile('결제', 1);
    const next = granted(p, 'gold130', T0);
    assert.equal(next.gold, p.gold + 130);
    assert.deepEqual(ledgerDelta(ledgerValues(p), ledgerValues(next)), { gold: 130 });
  });

  it('녹봉 — 금화 30 + 30일, 남아 있으면 이어 붙는다', () => {
    const p = createProfile('결제', 1);
    const a = granted(p, 'stipend30', T0);
    assert.equal(a.gold, p.gold + 30);
    assert.equal(a.stipend?.until, T0 + STIPEND_MS);
    const b = granted(a, 'stipend30', T0 + DAY);
    assert.equal(b.stipend?.until, T0 + 2 * STIPEND_MS, '남은 29일 뒤에 30일');
    assert.equal(b.stipend?.passes, 2);
  });

  it('명장 초빙 — 지정권 A 2 · 금화 30 · 자재 20, 두 번째는 사기 전에 막고 지급에서도 거절(once)', () => {
    const p = createProfile('결제', 1);
    const starter = productById('starter')!;
    assert.equal(canBuyProduct(p, starter, T0).ok, true);
    const a = granted(p, 'starter', T0);
    assert.deepEqual(ledgerDelta(ledgerValues(p), ledgerValues(a)), { gold: 30, materials: 20, 'ticket.A': 2 });
    assert.equal(a.starterAt, T0);
    const no = canBuyProduct(a, starter, T0);
    assert.equal(no.ok, false);
    assert.equal(!no.ok && no.code, 'pay.once');
    assert.deepEqual(grantProduct(a, starter, T0 + 1, { seed: 1, orderedAt: T0 }), { ok: false, code: 'once' });
    assert.equal(canBuyProduct(a, productById('stipend30')!, T0).ok, true, '녹봉은 몇 번이고');
  });

  it('장부 — 금화는 결제 확정 · 웹훅으로만 늘 수 있고, 주문 만들기는 아무것도 못 늘린다', () => {
    const d = { gold: 35 };
    assert.deepEqual(unexpectedIncreases(d, ACTION_SOURCES['POST /pay/confirm']!), []);
    assert.deepEqual(unexpectedIncreases(d, ACTION_SOURCES['POST /pay/webhook/:provider']!), []);
    assert.deepEqual(unexpectedIncreases(d, ACTION_SOURCES['POST /pay/order']!), ['gold']);
    assert.deepEqual(unexpectedIncreases(d, ACTION_SOURCES['POST /pay/fake/:orderId']!), ['gold']);
    // 결제 길이 그 상품들이 안 주는 것(장수 레벨 · 도시 레벨)을 늘리면 징후다. 카드 · 아이템은 패스를 산 순간 닿은 유료 칸이 준다(2026-12-26)
    assert.deepEqual(unexpectedIncreases({ 'level.jo-un': 1, cityLevel: 1 }, ACTION_SOURCES['POST /pay/confirm']!), ['level', 'cityLevel']);
    assert.deepEqual(unexpectedIncreases({ 'pass.2027-samguk': 1, 'market.maek-bow': 1, 'cards.jo-un': 1 }, ACTION_SOURCES['POST /pay/confirm']!), []);
    assert.deepEqual(unexpectedIncreases({ materials: 20, 'ticket.A': 2 }, ACTION_SOURCES['POST /pay/confirm']!), []);
    // 녹봉 — 산 순간 군량을 상한까지(결정 32). 주문 만들기 · 가짜 결제창은 못 늘린다
    assert.deepEqual(unexpectedIncreases({ gold: 30, grain: 80 }, ACTION_SOURCES['POST /pay/confirm']!), []);
    assert.deepEqual(unexpectedIncreases({ gold: 30, grain: 80 }, ACTION_SOURCES['POST /pay/webhook/:provider']!), []);
    assert.deepEqual(unexpectedIncreases({ grain: 80 }, ACTION_SOURCES['POST /pay/order']!), ['grain']);
    assert.deepEqual(unexpectedIncreases({ 'cards.jo-un': 1 }, ACTION_SOURCES['POST /market/pick']!), []);
    assert.deepEqual(unexpectedIncreases({ 'ticket.A': 1 }, ACTION_SOURCES['POST /market/pick']!), ['ticket']);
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
