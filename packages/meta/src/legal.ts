/**
 * **약관 · 나이 · 환불의 값** (2027-01-02, 수익 모델 ③-3) — 게임 · 서버 · 홈페이지(`packages/site/src/legal.ts`)가 함께 읽는다.
 *
 * 버전은 **시행일**(`2027-02-01`)이고, 공개일이 정해지기 전에는 `draft`다. 운영(`SAMCHESS_ENV=production`)에서 `draft`면 게임 API가 안 뜬다
 * (`server-api/src/environment.ts`). 글이 바뀌면 그 버전을 바꾼다 — 약관 · 개인정보가 바뀌면 입장 때 다시 묻고, 구매 글은 주문마다 적힌다.
 */
export const LEGAL_VERSIONS = { terms: 'draft', privacy: 'draft', purchase: 'draft' } as const satisfies Record<string, string>;

/** 이용할 수 있는 나이(만) */
export const MIN_AGE = 16;
/** 사람이 청하는 환불의 기간 — 산 때부터 이만큼(결정 43 ①) */
export const REFUND_DAYS = 14;
/** 정당한 까닭이 없는 결제 취소라고 알린 뒤, 모자란 금화를 빚으로 남기기까지 말씀을 듣는 날 */
export const DISPUTE_NOTICE_DAYS = 14;

/** 동의 한 벌 — 계정이 마지막으로 동의한 약관 · 개인정보 버전 */
export interface LegalConsent { terms: string; privacy: string }

/** 다시 물어야 하나 — 동의한 적이 없거나 버전이 다르다 */
export const consentNeeded = (c: LegalConsent | null): boolean =>
  c === null || c.terms !== LEGAL_VERSIONS.terms || c.privacy !== LEGAL_VERSIONS.privacy;

/** 아직 공개 전인 글 — 비어야 운영에 나갈 수 있다 */
export const draftLegal = (v: Record<string, string> = LEGAL_VERSIONS): string[] => Object.keys(v).filter((k) => !/^\d{4}-\d{2}-\d{2}$/.test(v[k]!));

export const LEGAL_SITE = 'https://everyonesamguk.com';
/** 문의 메일 — 홈페이지 `packages/site`와 같은 주소 */
export const SUPPORT_MAIL = 'support@everyonesamguk.com';
export type LegalDoc = 'terms' | 'privacy' | 'refund' | 'contact';
/** 홈페이지의 글 — 지금은 한국어 · 영어뿐이라 그 밖의 언어는 영어를 연다 */
export const legalUrl = (doc: LegalDoc, lang: string): string => `${LEGAL_SITE}/${lang === 'ko' ? 'ko' : 'en'}/${doc}/`;
