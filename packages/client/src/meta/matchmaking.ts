/**
 * 온라인 상대를 찾는 자리 — **대기열 이음매다** (F · 45쪽 · H2b).
 *
 * `storage.ts`가 「온라인이 붙으면 이 파일만 서버 API가 된다」인 것과 같은 자리다.
 *
 * ────────────────────────────────────────────────────────────────
 * 세 상태 — 찾는 중 → 찾음(확인 대기) → 방이 열린다
 * ────────────────────────────────────────────────────────────────
 *
 * ```
 * search()    대기열 방에 붙어 'search'를 보낸다
 * 'matched'   상대를 찾았다 — 아직 방은 안 열렸다. onFound(opponent)
 * confirmReady()  [전투준비] — 상대도 확인하면 'reservation'이 온다
 * decline()       [다시 찾기] — 서버가 나를 대기열 맨 앞으로, 상대도 패널티 없이
 *                 맨 앞으로 되돌린다(§5-63). onDeclinedByOpponent()도 같은 통로다
 * 'reservation'   좌석 예약 — `connectReservedBattle()`로 **기존 `BattleRoom`**에
 *                 붙는다. `enlist`부터는 개발용 고정 방과 완전히 같은 절차다
 * ```
 *
 * **매칭 폭은 안 넓힌다**(§5-62) — 서버가 `isAdjacentPower()`로 고르고,
 * AI 상대(`makeAiOpponent`)와 **같은 눈금**이다(§7.1).
 *
 * ────────────────────────────────────────────────────────────────
 * 개발용 통로 — `?match=fast`만 남는다
 * ────────────────────────────────────────────────────────────────
 *
 * `?match=room`·`?match=online`은 지웠다 — 대기열이 실제로 도는 지금은 흉내가
 * 필요 없다(§5-52가 걱정하던 「도는 적 없는 검사」는 스모크가 대기열을 직접 지나며
 * 막는다). `?match=fast`만 남는다 — 검색 자체는 그대로 두고 **못 찾았을 때 AI로
 * 넘어가는 시간만** 줄인다(스모크가 AI 갈래를 30초 기다리지 않기 위한 것).
 */

import { Client } from 'colyseus.js';
import type { Room } from 'colyseus.js';
import { ACCOUNT_BANNED, ONLINE_SEARCH_MS, makeAiOpponent } from '@samchess/meta';
import type { MatchOpponent } from '@samchess/meta';
import type { BattleMode, OfficerId, RosterEntry, UnitId, Vec2 } from '@samchess/rules';
import { connectReservedBattle, serverUrl } from '../battle/online.ts';
import type { Reservation } from '../battle/online.ts';
import type { BattleTransport } from '../battle/transport.ts';
import { currentSession, getAccessToken } from './auth.ts';
import { reportBan } from './ban.ts';
import { authedFetch } from './storage.ts';

const QUEUE_ROOM = 'queue';

/** 개발용 통로를 읽는 **유일한 자리**. `?demo=1`과 같은 결이다 */
const devMatch = (): string => new URLSearchParams(location.search).get('match') ?? '';

/**
 * `?match=fast`일 때 못 찾고 AI로 넘어가기까지의 시간.
 *
 * H3a부터 대기열 접속이 `QueueRoom.onAuth`를 지난다 — Supabase `/auth/v1/user`를
 * 실제로 호출하는 왕복이 붙어(§5-91) 예전 400ms로는 그 왕복만으로 넘칠 수 있다.
 */
const FAST_MS = 3_000;

/** 이번 탐색이 실제로 기다릴 시간(ms). **화면이 30초를 다시 적지 않는다** */
export const searchMs = (): number => (devMatch() === 'fast' ? FAST_MS : ONLINE_SEARCH_MS);

/**
 * 매칭 화면의 [AI 대전하기]가 켜지기까지(ms) — 2026-10-07 기획자 지정 5초.
 *
 * **AI 상대를 만드는 데 걸리는 시간이 아니다** — `makeAiOpponent`는 순수 계산이라 10ms 안쪽이다(실측).
 * 5초는 「그동안은 온라인 상대를 먼저 찾아 본다」는 기다림이다 — 곧바로 켜면 다들 AI로 빠져
 * 온라인 대기열이 빈다(기획자 확인). `?match=fast`는 1초 — 「못 찾고 AI로」(3초)보다 먼저 켜져야
 * 스모크가 **누르는 갈래**를 지난다.
 */
export const aiReadyMs = (): number => (devMatch() === 'fast' ? 1_000 : 5_000);

/** 상대를 찾을 때 서버에 내미는 것 — 내 편성과 저장된 배치 */
export interface SearchOptions {
  mode: BattleMode;
  myPower: number;
  entries: RosterEntry[];
  /** 남에게 보이는 부대 이름 — 도시 이름(아이디가 곧 부대명, 2026-11-14) */
  squadName: string | null;
  /** 내 부대의 칸 id — 서버 정산이 부대 전적을 이 칸에 센다 */
  squadId?: string | null;
  /** 저장된 배치 프리셋. **어긋나면 서버가 조용히 안 깐다**(§5-45) */
  deploy: { unit: UnitId; pos: Vec2 }[] | null;
  /** 이미 내가 쓴 장수 — AI 대체 상대가 같은 사람을 데려오지 않게 */
  exclude: readonly OfficerId[];
  /** AI 대체 상대의 시드 */
  seed: number;
}

export interface OnlineSearchCallbacks {
  /** 상대를 찾았다 — [전투준비]/[다시 찾기]를 보여 준다 */
  onFound: (opponent: MatchOpponent) => void;
  /** 상대가 거절했다(또는 사라졌다) — 자동으로 다시 대기열에 섰다. 안내문만 띄운다 */
  onDeclinedByOpponent: () => void;
  /** 둘 다 확인해 방이 열렸다 — 전투 화면으로 넘길 준비가 됐다 */
  onReady: (opponent: MatchOpponent, transport: BattleTransport) => void;
  /** 서버가 없거나 시간 안에 못 찾았다 — 부르는 쪽이 AI로 넘어간다 */
  onTimeout: () => void;
}

export interface OnlineSearch {
  /** [전투준비] — 지금 매칭된 상대를 받아들인다. 상대가 안 찾아졌으면 아무 일도 없다 */
  confirmReady(): void;
  /** [다시 찾기] — 지금 매칭된 상대를 거절한다(§5-63) */
  decline(): void;
  /** 나간다 — 대기열/확인 대기에서 빠진다. 이후로는 어떤 콜백도 안 온다 */
  close(): void;
}

/**
 * 대기열 방에 붙어 온라인 상대를 찾는다. **콜백이 전부다** — MatchScreen이 세
 * 상태(찾는 중 · 찾음 · 방 열림)를 이 콜백으로 그린다.
 *
 * 서버가 꺼져 있으면 접속이 실패하고 `searchMs()` 안에 `onTimeout()`이 온다 —
 * 온라인이 안 되는 것 때문에 게임이 멈추면 안 된다(§5-61).
 */
export function searchOnline(opts: SearchOptions, cb: OnlineSearchCallbacks): OnlineSearch {
  let closed = false;
  let left = false;   // **대기열 방을 이미 나갔는가** — 두 번 나가면 소켓이 「이미 닫히는 중」이라고 불평한다
  let matchId: string | null = null;
  let room: Room | null = null;

  const leaveQueue = (): void => {
    if (left) return;
    left = true;
    void room?.leave();
  };

  /*
   * **찾는 동안에만** 시간 제한을 둔다 — 한 번이라도 매칭되면(그 뒤 거절이
   * 오가더라도) 더는 「못 찾아서 AI로」가 아니다. 안 그러면 「금방 찾았는데 상대가
   * 거절해서 다시 도는 사이 원래 타이머가 끝나 AI로 떨어지는」 이상한 경험이 된다.
   */
  const timer = setTimeout(() => {
    if (closed || matchId) return;
    closed = true;
    leaveQueue();
    cb.onTimeout();
  }, searchMs());

  const finish = (): void => { closed = true; clearTimeout(timer); };

  void (async () => {
    try {
      const client = new Client(serverUrl());
      // `QueueRoom.onAuth`가 이 토큰으로 신원을 검증한다 — 못 받으면(로그인이 없으면)
      // 접속 자체가 `AUTH_FAILED`로 거절된다(§5-91)
      const token = await getAccessToken();
      if (token) client.auth.token = token;
      const r = await client.joinOrCreate(QUEUE_ROOM, {});
      if (closed) { void r.leave(); return; }
      room = r;

      r.onMessage('matched', (msg: { matchId: string; opponent: OpponentWire }) => {
        if (closed) return;
        clearTimeout(timer);
        matchId = msg.matchId;
        cb.onFound(fromWire(msg.opponent));
      });

      r.onMessage('declined', () => {
        if (closed) return;
        matchId = null;
        cb.onDeclinedByOpponent();
      });

      r.onMessage('reservation', (msg: { reservation: Reservation }) => {
        if (closed) return;
        void (async () => {
          const landed = await connectReservedBattle(msg.reservation, { ...enlistOf(opts), mode: opts.mode });
          if (closed) { landed.transport.close(); return; }
          finish();
          leaveQueue();   // 대전 방으로 넘어갔다 — 대기열 접속은 이제 볼일이 없다
          cb.onReady(landed.opponent, landed.transport);
        })();
      });

      r.send('search', { search: { mode: opts.mode, power: opts.myPower, enlist: enlistOf(opts) } });
    } catch (e) {
      if (closed) return;
      finish();
      // 정지된 계정 — `QueueRoom.onAuth`가 `ServerError(403, 'account_banned')`로 거절한다. 「못 찾아서 AI로」 물러나지 않는다.
      // 대기열은 기간 · 사유를 안 실으므로 계정 API에 한 번 물어 채운다(그 응답도 정지라 `authedFetch`가 알린다)
      if ((e as { code?: unknown }).code === 403 && (e as Error).message === ACCOUNT_BANNED) {
        reportBan({ until: null, reason: null });
        void authedFetch('/profile').catch(() => { /* 정지 응답이면 이미 알렸다 */ });
        return;
      }
      cb.onTimeout();
    }
  })();

  return {
    confirmReady: () => { if (matchId) room?.send('confirm', { matchId }); },
    decline: () => { if (matchId) { room?.send('decline', { matchId }); matchId = null; } },
    close: () => { finish(); leaveQueue(); },
  };
}

interface OpponentWire { id: string; squadName: string | null; entries: RosterEntry[]; power: number }

const fromWire = (o: OpponentWire): MatchOpponent => ({
  kind: 'online', id: o.id, squadName: o.squadName, entries: o.entries, power: o.power,
});

/**
 * `playerId`는 **자리표시자다** — `QueueRoom`이 `onAuth`로 검증한 uid로 항상 덮어쓴다
 * (§5-91). 그래도 지금 아는 값(로그인된 uid)을 적어 두는 편이 통을 읽을 때 헷갈리지 않는다.
 */
const enlistOf = (opts: SearchOptions): {
  playerId: string; entries: RosterEntry[]; squadName: string | null; squadId: string | null; power: number;
  deploy: { unit: UnitId; pos: Vec2 }[] | null;
} => ({
  playerId: currentSession()?.uid ?? '', entries: opts.entries, squadName: opts.squadName, squadId: opts.squadId ?? null,
  power: opts.myPower, deploy: opts.deploy,
});

/**
 * 못 찾았을 때(또는 서버가 없을 때) AI 상대를 **내 전투력에 맞춰** 만든다 —
 * `searchOnline`의 `onTimeout`에서 부르는 쪽 몫이다.
 */
export function fallbackAiOpponent(opts: SearchOptions): MatchOpponent {
  return makeAiOpponent(opts.entries.length, opts.myPower, opts.seed, opts.exclude);
}
