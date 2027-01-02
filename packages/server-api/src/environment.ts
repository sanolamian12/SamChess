/**
 * 개발 / 운영 구분 (2026-10-22) — `SAMCHESS_ENV`는 `development`(비우면 이것) 또는 `production`.
 *
 * Supabase 프로젝트는 둘로 갈린다 — **지금 쓰는 것이 개발**이고(저장소의 `.env`), **운영은 배포 직전에 새로 만든다**
 * (`.env.production`, git에 안 들어간다. 절차는 `docs/운영_Supabase.md`). 운영 값이 개발용 설정과 섞이는 것을 **떠 있는 동안
 * 조용히** 두지 않도록, 서버가 뜰 때 여기서 한 번 본다 — 틀리면 이유를 다 적고 뜨지 않는다.
 *
 * 순수 함수다(`env`를 인자로) — 회귀가 가짜 환경으로 갈래를 다 민다(`test/environment.test.ts`).
 */
import { LEGAL_VERSIONS, draftLegal, seasonById } from '@samchess/meta';

export type SamchessEnv = 'development' | 'production';

type Env = Record<string, string | undefined>;

/** 비우면 개발. 그 밖의 글자(오타 — `prod` · `Production`)는 개발로 물러나지 않고 문제로 본다 */
export function samchessEnv(env: Env): SamchessEnv | null {
  const v = env['SAMCHESS_ENV'];
  if (v === undefined || v === '' || v === 'development') return 'development';
  return v === 'production' ? 'production' : null;
}

/** 서버의 내부 비밀이 이보다 짧으면 운영에서 거절한다 — `.env.example`의 「아무 문자열」을 그대로 쓰지 않게 */
export const INTERNAL_SECRET_MIN = 32;

/**
 * 게임 API가 이 환경으로 떠도 되는가 — 문제 목록(비면 된다).
 * 운영에서만 보는 것: 개발용 지급이 꺼져 있다 · 클라이언트 주소가 정해져 있다(안 정하면 CORS가 모든 곳에 열린다) · 내부 비밀이 충분히 길다.
 */
export function gameApiProblems(env: Env, legal: Record<string, string> = LEGAL_VERSIONS): string[] {
  const which = samchessEnv(env);
  if (which === null) return [`SAMCHESS_ENV=${env['SAMCHESS_ENV']} — development 또는 production만 된다`];
  if (which === 'development') return [];
  const out: string[] = [];
  if (env['SAMCHESS_DEV_GRANTS'] === '1') out.push('SAMCHESS_DEV_GRANTS=1 — 운영에서 개발용 지급(금화 · 카드를 찍어 내는 길)이 열린다');
  if (env['SAMCHESS_DEV_SEASON']) out.push(DEV_SEASON_PROBLEM);
  if (!env['SAMCHESS_WEB_ORIGIN']) out.push('SAMCHESS_WEB_ORIGIN이 없다 — CORS가 모든 주소에 열린다(게임 화면의 배포 주소를 적는다)');
  if ((env['INTERNAL_API_SECRET'] ?? '').length < INTERNAL_SECRET_MIN) {
    out.push(`INTERNAL_API_SECRET이 ${INTERNAL_SECRET_MIN}자보다 짧다 — 운영용으로 새로 만든다(예: openssl rand -hex 32)`);
  }
  const draft = draftLegal(legal);
  if (draft.length) out.push(`약관 글의 버전이 아직 초안이다(${draft.join(' · ')}) — 공개한 글의 시행일을 meta/src/legal.ts의 LEGAL_VERSIONS에 적는다`);
  return out;
}

const DEV_SEASON_PROBLEM = 'SAMCHESS_DEV_SEASON — 운영에서 시즌이 달력과 다르게 열린다(.env.production에서 그 줄을 지운다)';

/**
 * **개발용 시즌 옮기기** (2026-12-26) — `SAMCHESS_DEV_SEASON=2027-samguk@2026-12-20`이면 그 시즌을 그날(UTC)부터 연 것으로 친다
 * (`@` 뒤가 없으면 오늘). 첫 시즌이 2027-04-04라 그 전에는 출정록을 볼 길이 없다. 게임 API · 관리자 API가 뜰 때 한 번 부른다.
 */
export function devSeasonFrom(env: Env, nowMs: number): { id: string; openAt: number } | null {
  const raw = env['SAMCHESS_DEV_SEASON'];
  if (!raw) return null;
  const [id = '', day] = raw.split('@');
  const openAt = Date.parse(`${day ?? new Date(nowMs).toISOString().slice(0, 10)}T00:00:00Z`);
  if (!seasonById(id) || !Number.isFinite(openAt)) throw new Error(`SAMCHESS_DEV_SEASON=${raw} — 「2027-samguk@2026-12-20」 꼴이다`);
  return { id, openAt };
}

/**
 * 관리자 MFA(TOTP)를 끄는가 (2026-11-20 기획자 — 개발 동안만 끄고 배포 때 다시 켠다).
 * `SAMCHESS_ADMIN_MFA=off`이고 **개발일 때만** 참이다 — 운영에서는 값이 있어도 거짓이고, `adminApiProblems`가 부팅을 막는다.
 */
export function adminMfaOff(env: Env): boolean {
  return env['SAMCHESS_ADMIN_MFA'] === 'off' && samchessEnv(env) === 'development';
}

/** 관리자 API가 이 환경으로 떠도 되는가 — 운영에서 MFA를 끈 채로는 안 뜬다(배포 때 켜는 것을 잊을 수 없게) */
export function adminApiProblems(env: Env): string[] {
  const which = samchessEnv(env);
  if (which === null) return [`SAMCHESS_ENV=${env['SAMCHESS_ENV']} — development 또는 production만 된다`];
  if (which === 'production' && env['SAMCHESS_DEV_SEASON']) return [DEV_SEASON_PROBLEM];
  if (which === 'production' && env['SAMCHESS_ADMIN_MFA'] === 'off') {
    return ['SAMCHESS_ADMIN_MFA=off — 운영에서 관리자 2단계 인증(TOTP)이 꺼진다(.env.production에서 그 줄을 지운다)'];
  }
  return [];
}

/** 부팅 자리에서 — 문제가 있으면 전부 적고 던진다 */
export function assertBootable(label: string, problems: string[]): void {
  if (problems.length === 0) return;
  throw new Error(`${label}을(를) 띄우지 않는다 —\n${problems.map((p) => `  · ${p}`).join('\n')}`);
}
