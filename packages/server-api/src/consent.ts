/**
 * **약관 · 개인정보 · 만 나이에 동의한 기록** (2027-01-02, 수익 모델 ③-3) — 들어올 때 한 번 묻는다. 동의한 적이 없거나 글의 버전이 바뀌었으면 다시.
 * 도시를 짓기 전에도 묻기 때문에 계정 본문이 아니라 표(`account_consents`)에 적는다.
 *
 * 개발의 시험 계정(`@samchess.test`)은 안 묻는다 — 화면을 도는 도구가 전부 그 계정이다. 동의 화면을 볼 계정은 이메일을 `consent`로 시작한다.
 */
import type { FastifyInstance } from 'fastify';
import { LEGAL_VERSIONS, MIN_AGE, consentNeeded } from '@samchess/meta';
import type { LegalConsent } from '@samchess/meta';
import { verifyToken } from './auth.ts';
import { pool } from './db.ts';
import { samchessEnv } from './environment.ts';

export async function lastConsent(uid: string): Promise<LegalConsent | null> {
  const r = await pool.query<LegalConsent>('select terms, privacy from account_consents where uid = $1 order by id desc limit 1', [uid]);
  return r.rows[0] ?? null;
}

async function exempt(uid: string): Promise<boolean> {
  if (samchessEnv(process.env) === 'production') return false;
  const email = (await pool.query<{ email: string | null }>('select email from auth.users where id = $1', [uid])).rows[0]?.email;
  return !!email?.endsWith('@samchess.test') && !email.startsWith('consent');
}

export function registerConsentRoutes(app: FastifyInstance): void {
  app.get('/legal/consent', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    return { needed: consentNeeded(await lastConsent(user.uid)) && !(await exempt(user.uid)), versions: LEGAL_VERSIONS };
  });

  /** 화면이 보여 준 버전을 함께 보낸다 — 서버의 버전과 다르면(낡은 화면) 안 적는다 */
  app.post('/legal/consent', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const b = (req.body ?? {}) as { terms?: unknown; privacy?: unknown; age?: unknown };
    if (b.age !== true || b.terms !== LEGAL_VERSIONS.terms || b.privacy !== LEGAL_VERSIONS.privacy) {
      return reply.code(409).send({ error: '약관이 바뀌었습니다. 게임을 다시 열어 주세요', code: 'legal.stale' });
    }
    await pool.query('insert into account_consents (uid, terms, privacy, min_age) values ($1, $2, $3, $4)', [user.uid, b.terms, b.privacy, MIN_AGE]);
    return { needed: false, versions: LEGAL_VERSIONS };
  });
}
