/**
 * 관리자 API 부팅 — 계정 API(`../main.ts`, 8787)와 **따로 도는 프로세스**다 (2026-10-20).
 *
 * ```
 * npm run admin-api        →  http://localhost:8788
 * ```
 *
 * 따로 두는 이유:
 * - 운영에서 이 포트만 사내망 · VPN 뒤로 숨길 수 있다 — 게임 API는 세상에 열려 있어야 한다.
 * - CORS 허용 주소가 다르다 — 이쪽은 관리자 화면(SamChessAdmin) 하나뿐이다.
 * - 같은 `profiles` 행을 같은 잠금(`for update`)으로 고치므로 두 프로세스가 서로를 덮어쓰지 않는다.
 */
import Fastify from 'fastify';
import cors from '@fastify/cors';
import { registerAdminRoutes } from './routes.ts';
import { attachRequestContext } from '../requestContext.ts';
import { attachTraffic } from '../health.ts';
import { SEASON_TUNING } from '@samchess/meta';
import { adminApiProblems, adminMfaOff, assertBootable, devSeasonFrom } from '../environment.ts';
import { loadOutages } from '../maintenance.ts';

// 운영에서 2단계 인증을 끈 채로는 안 뜬다(2026-11-20)
assertBootable('관리자 API', adminApiProblems(process.env));

const PORT = Number(process.env['SAMCHESS_ADMIN_PORT'] ?? 8788);
/** 관리자 화면의 주소. 쉼표로 여럿 */
const ORIGINS = (process.env['SAMCHESS_ADMIN_ORIGIN'] ?? 'http://localhost:5174').split(',').map((s) => s.trim());

const app = Fastify({ logger: true });
// `methods`를 반드시 적는다 — 빠지면 브라우저가 프리플라이트만 통과시키고 진짜 요청을 조용히 막는다(`../main.ts` 머리말)
await app.register(cors, { origin: ORIGINS, methods: ['GET', 'POST'] });
// 관리자 조치도 변화 장부에 라우트로 남는다(2026-11-12, `../requestContext.ts`)
attachRequestContext(app);
// 관리자 API 자신의 트래픽도 1분 칸에 — 「시스템 · 트래픽」의 셋째 줄(2026-11-13, `../health.ts`)
attachTraffic(app);
registerAdminRoutes(app);
// 개발용 시즌 옮기기 — 게임 API와 같은 값이라야 「시즌」 메뉴 · 계정 상세가 같은 시즌을 본다(운영이면 `adminApiProblems`가 이미 멈췄다)
SEASON_TUNING.test = devSeasonFrom(process.env, Date.now());
// 점검 구간 — 관리자가 들여다보고 고치는 계정도 게임과 같은 정산을 지난다(`syncAtServer`, `../maintenance.ts`)
await loadOutages();

// 기본은 이 기계 안에서만 받는다 — 밖에 열 때는 `SAMCHESS_ADMIN_HOST=0.0.0.0`을 일부러 적는다
const HOST = process.env['SAMCHESS_ADMIN_HOST'] ?? '127.0.0.1';
app.listen({ port: PORT, host: HOST }).then(() => {
  console.log(`✓ 관리자 API — http://localhost:${PORT} (허용 화면: ${ORIGINS.join(', ')})`);
  if (adminMfaOff(process.env)) console.log('⚠ 관리자 2단계 인증(TOTP) 꺼짐 — SAMCHESS_ADMIN_MFA=off (개발 전용, 운영에서는 안 뜬다)');
});
