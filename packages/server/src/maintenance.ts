/**
 * **점검 — 대전 서버 쪽** (2026-12-18 기획자, 규칙은 meta `maintenance.ts` · 예약은 게임 API의 `outages` 표)
 *
 * 사람끼리의 방은 메모리에만 있어, 서버가 내려가면 그대로 사라진다 — 참가비 · 아이템은 방이 열릴 때 이미 빠졌는데 정산도 환불도
 * 없었다(2026-12-18 확인). 그래서 둘을 막는다:
 *
 * 1. **점검 시작 시각** — 게임 API에 10초마다 다가오는 점검을 묻고, 시작 시각이 되면 열린 방을 모두 닫는다(`closeAllRooms`).
 * 2. **프로세스를 내릴 때**(SIGTERM · SIGINT) — 같은 일을 한 뒤 내려간다(`main.ts`의 `onBeforeShutdown`). 끄는 순서가 시작 시각보다
 *    조금 일러도 손해가 안 난다.
 *
 * 닫힌 방은 마지막 통에 `close: { reason: 'maintenance' }`를 싣고, 받는 쪽은 결과 없이 환불 화면을 띄운다. 새 판은 30분 전부터
 * 게임 API가 막는다(선전포고 걸기 · 수락) — 이 파일은 남은 방만 다룬다.
 *
 * **미리 알리지 못한 재시작**(프로세스가 죽음)은 여기서 못 막는다 — 정책은 따로 정한다(`docs/운영준비_인수인계.md` §3).
 */
import { matchMaker } from '@colyseus/core';
import { ArenaRoom } from './ArenaRoom.ts';
import { RallyRoom } from './RallyRoom.ts';
import { BattleRoom } from './BattleRoom.ts';
import { BATTLE_ROOM } from './protocol.ts';
import { maintenanceNotice } from './economy.ts';

const POLL_MS = 10_000;

/** 열린 방을 모두 점검으로 닫는다 — 돌려주기가 끝날 때까지 기다린다. 닫은 방 수 */
export async function closeAllRooms(): Promise<number> {
  const listed = await matchMaker.query({ name: BATTLE_ROOM });
  const rooms = listed.map((c) => matchMaker.getLocalRoomById(c.roomId)).filter((r): r is BattleRoom => r instanceof BattleRoom);
  const field = Promise.all([ArenaRoom.closeAll(), RallyRoom.closeAll()]);
  await Promise.all(rooms.map((r) => r.closeForMaintenance().catch((e: unknown) => {
    console.error(`[maintenance] 방 ${r.roomId}을 닫다 실패`, e);
  })));
  return rooms.length + (await field).reduce((n, x) => n + x, 0);
}

/**
 * 이미 닫으려고 잡아 둔 점검 — **끝 시각**으로 알아본다(남은 ms를 이 프로세스의 시계로 바꾼 것). 시작 시각으로 재면 점검 중에는
 * 「지금」을 따라 움직여 같은 점검에 몇 번이고 다시 건다.
 */
let armedFor: number | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;

async function poll(): Promise<void> {
  const m = await maintenanceNotice();
  if (!m || m.endInMs <= 0) return;
  // 다음 물음까지 시작하면 그 순간에 닫는다 — 시작한 뒤에 처음 물었으면 곧바로
  if (m.startInMs > POLL_MS) return;
  const end = Date.now() + m.endInMs;
  if (armedFor !== null && Math.abs(armedFor - end) < POLL_MS) return;
  armedFor = end;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    void closeAllRooms().then((n) => console.log(`[maintenance] 점검 시작 — 방 ${n}개를 닫고 참가비를 돌려줬다`));
  }, Math.max(0, m.startInMs));
}

/** 켤 때 부른다 — 게임 API에 10초마다 묻는다. 못 닿으면 다음에 다시 */
export function startMaintenanceWatch(): void {
  const tick = (): void => { void poll().catch(() => undefined); };
  tick();
  setInterval(tick, POLL_MS).unref?.();
}
