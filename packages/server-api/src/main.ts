/**
 * 계정 API 부팅.
 *
 * `packages/server`(Colyseus)와 **완전히 분리된 프로세스**다 — 계정 CRUD를 대전
 * 방에 얹으면 "Colyseus는 방·전송·재접속만 쓴다"(§5-54)가 깨진다. 이 파일이
 * 배럴이 아니라 부팅 그 자체인 것도 `server/src/main.ts`와 같은 이유다.
 */
import Fastify from 'fastify';
import cors from '@fastify/cors';
import { SEASON_TUNING } from '@samchess/meta';
import { assertBootable, devSeasonFrom, gameApiProblems } from './environment.ts';
import { payProblems } from './pay/config.ts';
import { startLateAudTimer } from './pay/lateAud.ts';
import { startReconcileTimer } from './pay/reconcile.ts';
import { registerRoutes } from './routes.ts';
import { attachRequestContext } from './requestContext.ts';
import { startPurgeTimer } from './accountErase.ts';
import { startAnomalyTimer } from './anomaly.ts';
import { attachTraffic, registerHealth } from './health.ts';
import { attachOverload, currentLoad } from './overload.ts';
import { entryHealth } from './entry.ts';
import { installReplayMemo, warmAll } from './replayWarm.ts';
import { loadOutages } from './maintenance.ts';
import { startHeartbeat } from './heartbeat.ts';

// 운영(`SAMCHESS_ENV=production`)이면 개발용 지급 · 열린 CORS · 짧은 내부 비밀을 거절한다 — `environment.ts`
// 결제사 설정도 함께 — 운영에서 가짜 결제사 · 키 없는 Stripe · 웹훅 비밀 없음(2026-12-20, `pay/config.ts`)
assertBootable('계정 API', [...gameApiProblems(process.env), ...payProblems(process.env)]);
// 개발용 시즌 옮기기 — 운영이면 위에서 이미 멈췄다(2026-12-26)
SEASON_TUNING.test = devSeasonFrom(process.env, Date.now());

const PORT = Number(process.env['SAMCHESS_API_PORT'] ?? 8787);

const app = Fastify({ logger: true });
/*
 * 클라이언트(Vite, 다른 origin)에서 곧바로 호출한다 — 쿠키를 안 쓰므로(Bearer 토큰뿐)
 * `credentials`는 필요 없다. 배포 origin은 `SAMCHESS_WEB_ORIGIN`으로 좁힌다.
 *
 * **`methods`를 반드시 명시한다** — `@fastify/cors`의 기본값이 이 서버에서는
 * `GET,HEAD,POST`로만 잡혀 `PUT`이 빠졌다(라우트를 훑어 추론하는 방식이 등록
 * 순서에 따라 갈리는 듯하다). 빠지면 브라우저가 프리플라이트는 204로 통과시키고
 * **진짜 PUT은 보내지도 않고 조용히 막는다** — 서버 로그에는 아무 흔적도 안 남아
 * "왜 저장이 안 되지"로 한참 헤매게 된다.
 */
/*
 * **`POST`가 여기 있다** — `/battle/ai-result`(AI 대전 재생 검증)는 `/internal/grain`과
 * 달리 브라우저가 직접 부른다. 안 넣으면 `PUT`이 빠졌을 때와 같은 방식으로 조용히
 * 막힌다(위 주석 참조) — 이번엔 미리 넣어 둔다.
 */
await app.register(cors, {
  // 빈 칸(`.env.example`을 그대로 복사한 것)도 「안 정함」 — `??`면 빈 글자가 CORS 주소가 되어 모든 요청이 막힌다
  origin: process.env['SAMCHESS_WEB_ORIGIN'] || true,
  // **`DELETE`가 빠져 있었다** (2026-09-04) — `app.delete('/profile')`(계정 초기화)이
  // 있는데 목록에 없어, 브라우저가 프리플라이트만 통과시키고 **진짜 요청은 보내지도
  // 않고 조용히 막았다.** 「[테스트] 도시 삭제」가 눌리는데 서버 행은 그대로 남아,
  // 새 도시를 만들어도 옛 계정 위에 얹혔다. 위 주석이 `PUT`에 대해 적어 둔 그 함정을
  // **라우트를 더할 때마다** 다시 밟는다 — 라우트와 이 목록은 함께 바뀐다.
  methods: ['GET', 'PUT', 'POST', 'DELETE'],
});
// 요청마다 라우트 · 계정을 맥락에 — 변화 장부가 「어느 길로」를 여기서 읽는다(2026-11-12, `requestContext.ts`)
attachRequestContext(app);
// 버거우면 새 요청을 곧바로 돌려보낸다 — 라우트보다 먼저(2026-12-18, `overload.ts`)
attachOverload(app);
// 응답마다 1분 칸에 — 관리자 「시스템 · 트래픽」(2026-11-13, `health.ts`, 메모리에만)
attachTraffic(app);
registerRoutes(app);
registerHealth(app, entryHealth);

// 점검 구간 — 계정 정산이 읽는다. 요청을 받기 전에(빈 목록으로 정산하면 점검으로 끊긴 판이 패배로 굳는다, `maintenance.ts`)
await loadOutages();
// 「살아 있음」 — 5분 넘게 끊겼으면 그 사이를 갑자기 꺼진 구간으로 적는다(점검 목록 뒤, 요청을 받기 전, `heartbeat.ts`)
await startHeartbeat();

// 재생 기억 — 싸우는 판에 수를 덧붙일 때 처음부터 다시 두지 않는다(2026-12-18 부하 시험, `replayWarm.ts`)
const memoLimit = installReplayMemo();

app.listen({ port: PORT, host: '0.0.0.0' }).then(() => {
  console.log(`✓ 계정 API — http://localhost:${PORT}`);
  // 켜기 전에 하던 판을 미리 재생해 둔다 — 그 판의 다음 수가 처음부터 재생되지 않게. 요청은 그동안에도 돈다
  if (memoLimit > 0) {
    void warmAll().then(
      (r) => console.log(`✓ 재생 기억 — 판 ${memoLimit}개까지, 진행 중인 판 ${r.warmed}/${r.fights}개 데움(${r.ms}ms)`),
      (e: unknown) => console.warn('[replay-warm] 데우지 못했다 — 다음 수가 처음부터 재생될 뿐이다', e));
  }
  // 이상 징후 점검 — 1시간마다(2026-11-12, `anomaly.ts`). 여러 대가 떠도 DB 잠금으로 한 번만 돈다. 버거우면 계정 묶음 사이에 기다린다
  startAnomalyTimer(() => currentLoad() > 0);
  // 지운 지 90일이 지난 계정의 사본 비우기 — 1시간마다(2027-01-02, `accountErase.ts`). 개인정보 처리방침의 약속이다
  startPurgeTimer();
  // 지급할 때 아직 없던 AUD 정산액 — 5분마다(2026-12-26, `pay/lateAud.ts`)
  startLateAudTimer(() => currentLoad() > 0);
  // 놓친 환불 · 지불 거절 웹훅 — 30분마다(2027-01-02, `pay/reconcile.ts`)
  startReconcileTimer(() => currentLoad() > 0);
});
