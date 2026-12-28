/**
 * **지금 어느 결제사를 쓰나** (2026-12-20) — `SAMCHESS_PAY_PROVIDER` = `fake` · `stripe` · `off`.
 * 비우면 개발은 가짜(장터의 금화 카드를 결제사 계정 없이 시험), 운영은 꺼짐. 운영에서 가짜 · 키 없는 Stripe는
 * 서버가 안 뜬다(`payProblems` — `environment.ts`의 `gameApiProblems`가 함께 본다).
 *
 * 순수 함수(`env`를 인자로)라 회귀가 갈래를 다 민다. 어댑터는 서버가 뜰 때 한 번 만든다(`activeProvider`).
 */
import type { PayProviderId } from '@samchess/meta';
import { samchessEnv } from '../environment.ts';
import { fakeProvider } from './fake.ts';
import type { FakeProvider } from './fake.ts';
import type { PaymentProvider } from './provider.ts';
import { stripeConfigFrom, stripeProvider } from './stripe.ts';

type Env = Record<string, string | undefined>;

export function payProviderChoice(env: Env): PayProviderId | 'off' | null {
  const v = env['SAMCHESS_PAY_PROVIDER'];
  if (v === undefined || v === '') return samchessEnv(env) === 'production' ? 'off' : 'fake';
  return v === 'fake' || v === 'stripe' || v === 'off' ? v : null;
}

/** 결제 설정의 문제 — 비면 된다 */
export function payProblems(env: Env): string[] {
  const choice = payProviderChoice(env);
  if (choice === null) return [`SAMCHESS_PAY_PROVIDER=${env['SAMCHESS_PAY_PROVIDER']} — fake · stripe · off만 된다`];
  const out: string[] = [];
  const prod = samchessEnv(env) === 'production';
  if (prod && choice === 'fake') out.push('SAMCHESS_PAY_PROVIDER=fake — 운영에서 가짜 결제사(돈 없이 금화가 나온다)가 열린다');
  if (choice === 'stripe') {
    let cfg;
    try {
      cfg = stripeConfigFrom(env);
    } catch (e) {
      return [(e as Error).message];
    }
    if (!cfg) out.push('STRIPE_SECRET_KEY가 없다 — 결제사를 stripe로 골랐다');
    else if (!cfg.webhookSecret.startsWith('whsec_')) {
      out.push('STRIPE_WEBHOOK_SECRET(whsec_…)이 없다 — 결제창을 닫고 떠난 사람의 금화를 웹훅이 못 준다');
    }
    // 공개용 키 — 없으면 결제창이 안 그려지고, 비밀 키와 시험 · 진짜가 갈리면 창이 뜨자마자 죽는다. 까닭에 키 값을 적지 않는다
    if (cfg) {
      if (!/^pk_(test|live)_/.test(cfg.publishableKey)) out.push('STRIPE_PUBLISHABLE_KEY(pk_…)가 없다 — 게임 안 결제창을 못 그린다');
      else if (cfg.publishableKey.startsWith('pk_test_') !== /^(sk|rk)_test_/.test(cfg.secretKey)) {
        out.push('STRIPE_PUBLISHABLE_KEY와 STRIPE_SECRET_KEY가 하나는 시험 키, 하나는 진짜 키다');
      }
    }
    if (prod && cfg && !/^(sk|rk)_live_/.test(cfg.secretKey) && env['SAMCHESS_PAY_TEST_OK'] !== '1') {
      out.push('운영인데 Stripe 시험 키다 — 실결제 전 시험이면 SAMCHESS_PAY_TEST_OK=1을 함께 둔다');
    }
  }
  return out;
}

let active: PaymentProvider | null | undefined;

/** 서버가 쓰는 결제사 — 꺼져 있으면 `null`. 한 번 만들어 둔다(가짜 결제사의 기억이 요청 사이에 이어진다) */
export function activeProvider(): PaymentProvider | null {
  if (active !== undefined) return active;
  const choice = payProviderChoice(process.env);
  active = choice === 'fake' ? fakeProvider()
    : choice === 'stripe' ? (() => { const cfg = stripeConfigFrom(process.env); return cfg ? stripeProvider(cfg) : null; })()
    : null;
  return active;
}

/** 회귀 · 스모크가 결제사를 갈아 끼운다 */
export function useProvider(p: PaymentProvider | null): void { active = p; }

export const isFake = (p: PaymentProvider | null): p is FakeProvider => p?.id === 'fake';
