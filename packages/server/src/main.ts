/**
 * 대전 서버 부팅 — **로컬 개발만** (§5-59).
 *
 * ```
 * npm run server        →  ws://localhost:2567
 * ```
 *
 * 배포(도메인 · TLS(wss) · 프로세스 관리 · CORS)는 별개의 일이고, 그때 바뀌는 것이
 * **코드가 아니라 설정**이도록 주소를 `protocol.ts`의 상수 하나 + 환경변수로 뒀다.
 *
 * **서버가 꺼져 있어도 게임은 돈다** — AI 대전의 판정 주체는 같은 프로세스의 룰
 * 엔진이다(`LocalTransport`). 여기 붙는 것은 사람 대 사람(선전포고)뿐이다(§5-61).
 */

import { createServer } from 'node:http';
import { Server } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { BattleRoom } from './BattleRoom.ts';
import { handleInternal } from './internalHttp.ts';
import { ArenaRoom } from './ArenaRoom.ts';
import { RallyRoom } from './RallyRoom.ts';
import { ARENA_ROOM, BATTLE_ROOM, RALLY_ROOM, SERVER_PORT } from './protocol.ts';
import { closeAllRooms, startMaintenanceWatch } from './maintenance.ts';
import { refundArenaOrphans, refundWarOrphans } from './economy.ts';

/*
 * **`colyseus` 메타 패키지를 안 쓴다.** 그 패키지의 ESM 진입점이 redis 드라이버·
 * 인증까지 **모두 import**해서, 안 쓰는 것까지 설치하지 않으면 부팅이 안 된다.
 * 필요한 둘(`@colyseus/core` · `@colyseus/ws-transport`)만 직접 쓴다 —
 * **방·전송·재접속만 쓴다**(§5-54)는 결정이 의존성에서도 그대로 선다.
 */
// HTTP 서버를 직접 만들어 넘긴다 — 관리자 「전투」 화면이 묻는 `GET /internal/battles`(`internalHttp.ts`)를 받으려고.
// 매치메이킹 경로는 Colyseus가 먼저 가로채고 나머지만 `handleInternal`로 온다
const server = new Server({ transport: new WebSocketTransport({ server: createServer(handleInternal) }) });
// 방은 선전포고의 id로 갈린다 — 같은 id로 `joinOrCreate`한 두 사람이 한 방에 선다(`BattleRoomOptions.war`).
// 대기열(`QueueRoom`)은 2026-12-01에 걷었다 — 야전은 선전포고로 상대를 고른다
server.define(BATTLE_ROOM, BattleRoom).filterBy(['war']);
server.define(ARENA_ROOM, ArenaRoom);
server.define(RALLY_ROOM, RallyRoom);

// 점검(2026-12-18) — 시작 시각에, 그리고 프로세스를 내릴 때(SIGTERM · SIGINT) 열린 방을 닫고 양쪽에 참가비를 돌려준다(`maintenance.ts`).
// `onBeforeShutdown`은 Colyseus가 방을 치우기 **전에** 기다린다 — 그 뒤면 방이 결과 없이 사라진다
server.onBeforeShutdown(async () => {
  const n = await closeAllRooms();
  if (n > 0) console.log(`[maintenance] 서버를 내린다 — 방 ${n}개를 닫고 참가비를 돌려줬다`);
});
startMaintenanceWatch();

/*
 * **신호 없이 죽은 앞 프로세스의 방** (2026-12-18 기획자) — 방은 메모리에만 있어 그대로 사라졌다. 켠 시각보다 먼저 선 열린 참가비 기록
 * (`war_fees`)에 참가비 · 아이템을 돌려준다(게임 API `/internal/war/orphans`). 방을 받기 전에 한 번 해 보고, 게임 API에 못 닿으면 30초마다 다시.
 * 서버는 한 대라는 전제다 — 대전 서버가 여럿이 되면 기록에 서버 이름을 달아 제 것만 돌려줘야 한다.
 */
const bootAt = Date.now();
const sweep = async (): Promise<boolean> => {
  // 비무대와 영웅결집도 같다 — 낸 것이 계정에 줄로 남아 있다(`jungwon.arena`)
  const [n, arena] = await Promise.all([refundWarOrphans(bootAt), refundArenaOrphans(bootAt)]);
  if (n === null || arena === null) return false;
  if (arena > 0) console.warn(`[arena] 사라진 중원 방 — ${arena}명에게 군량 · 아이템을 돌려줬다`);
  if (n > 0) console.warn(`[war] 사라진 선전포고 방 — ${n}개 진영에 참가비 · 아이템을 돌려줬다`);
  return true;
};
if (!(await sweep())) {
  console.warn('[war] 사라진 방 정리를 못 했다 — 게임 API에 닿으면 다시 한다');
  const retry = setInterval(() => { void sweep().then((ok) => { if (ok) clearInterval(retry); }); }, 30_000);
  retry.unref?.();
}

void server.listen(SERVER_PORT).then(() => {
  console.log(`[samchess] 대전 서버 — ws://localhost:${SERVER_PORT}`);
});
