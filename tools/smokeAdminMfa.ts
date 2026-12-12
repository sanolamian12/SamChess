/**
 * `smoke:admin`은 관리자 2단계 인증(TOTP)을 **켠 채로** 본다 — 개발 `.env`가 `SAMCHESS_ADMIN_MFA=off`로 꺼 둬도.
 *
 * 관리자 API는 그 값을 **모듈을 읽는 순간** 한 번 읽는다(`server-api/src/admin/auth.ts`의 `MFA_OFF`). 그래서 스모크 본문에서 바꾸면 늦고,
 * 이 파일을 스모크의 **첫 import**로 두어 관리자 모듈보다 먼저 평가되게 한다(ESM은 import 순서대로 평가한다).
 * 2026-12-12 — 개발에서 MFA를 끈 뒤로 스모크가 「aal1은 mfa_required」에서 떨어지고 있었다.
 */
process.env['SAMCHESS_ADMIN_MFA'] = 'on';
