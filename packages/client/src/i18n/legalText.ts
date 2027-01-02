/**
 * **동의 글** (2027-01-02, 수익 모델 ③-3) — 가입 · 입장 · 구매의 법률 문장은 여기 하나에만 있다. 나이 · 날 수는 `@samchess/meta`의 상수를 끼운다.
 *
 * **초안이다.** 글이 확정되기 전이라 정본 둘(한국어 · 영어)만 두고, 나머지 여덟 언어는 홈페이지의 글처럼 영어를 보인다.
 * 글을 바꾸면 meta `LEGAL_VERSIONS`의 그 버전도 바꾼다 — 무엇에 동의했는지가 버전으로 적힌다.
 */
import { MIN_AGE, REFUND_DAYS } from '@samchess/meta';
import type { Lang } from './index.ts';

const TEXT = {
  ko: {
    age: `만 ${MIN_AGE}세 이상입니다.`,
    join: '이용약관에 동의하고 개인정보 처리방침을 확인했습니다.',
    purchase: `결제하면 상품을 곧바로 계정에 넣어 주십시오. 환불 규정을 읽었습니다. 쓰지 않은 만큼은 산 날부터 ${REFUND_DAYS}일 안에 환불 규정에 따라 환불받을 수 있으며, 이 동의로 사는 곳의 법이 주는 권리가 줄지 않습니다.`,
    adult: '저는 성년입니다(한국 만 19세, 호주 만 18세부터. 다른 곳은 그곳의 법을 따릅니다).',
  },
  en: {
    age: `I am at least ${MIN_AGE} years old.`,
    join: 'I agree to the Terms of Service and have read the Privacy Policy.',
    purchase: `Please add my purchase to my account as soon as I pay. I have read the refund policy. I can get a refund for what I have not used within ${REFUND_DAYS} days of purchase, as set out in that policy. Agreeing to this does not reduce my rights under the law where I live.`,
    adult: 'I am an adult: at least 19 in Korea, 18 in Australia, or the age of majority where I live.',
  },
} as const;

export type LegalTextKey = keyof typeof TEXT.ko;
export const legalText = (key: LegalTextKey, lang: Lang): string => TEXT[lang === 'ko' ? 'ko' : 'en'][key];
