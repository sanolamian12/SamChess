/**
 * 대전 방 — **Colyseus 껍데기.** 판정은 한 줄도 안 한다.
 *
 * 하는 일은 넷뿐이다: 자리를 배정하고 · 사건을 `room-logic`의 `step()`으로 넘기고 ·
 * `out`을 진영별로 뿌리고 · 250ms마다 시계를 한 번 본다.
 *
 * ────────────────────────────────────────────────────────────────
 * `@colyseus/schema`를 쓰지 않는다 ★
 * ────────────────────────────────────────────────────────────────
 *
 * Schema로 `BattleState`를 다시 적으면 **상태가 두 벌**이 되어 스택 선택의 1순위
 * 기준(「룰 엔진을 서버와 클라가 같은 코드로 돌린다」)이 깨진다. 덤으로 데코레이터가
 * 사라지는데, **Node 타입 스트리핑은 데코레이터를 못 넘긴다** — 이 저장소에서는
 * 설계 취향이 아니라 **물리적 제약**이다(§5-54).
 *
 * 그래서 방은 상태를 동기화하지 않고 **메시지만** 주고받는다. 실을 것은 이미
 * `@samchess/rules`의 `wire.ts`가 정해 뒀다(로그를 뺀 스냅샷 + 이벤트 + 남은 ms).
 *
 * ────────────────────────────────────────────────────────────────
 * 재접속은 Colyseus가 해 준다 — 우리는 「돌아왔다」만 받는다
 * ────────────────────────────────────────────────────────────────
 *
 * `allowReconnection`이 유예를 재고, 돌아오면 `joined`가, 안 돌아오면 `gone`이
 * `step()`으로 간다. **유예의 길이는 여기서 정하지 않는다** — `RECONNECT_GRACE_MS`
 * 하나가 정하고, 그 값은 넘기기 3번의 하한에 묶여 있다(§5-69).
 */

import { Room } from '@colyseus/core';
import type { Client } from '@colyseus/core';
import { RECONNECT_GRACE_MS, countInjuries, countKills } from '@samchess/rules';
import type { Side } from '@samchess/rules';
import { WAR_JOIN_MS, rosterPower } from '@samchess/meta';
import type { LiveRoomSummary } from '@samchess/meta';
import { openRoom, roomSummary, step } from './room-logic.ts';
import type { RoomState, StepResult } from './room-logic.ts';
import type { ClientMessage, Enlist, Opened, Settled } from './protocol.ts';
import { now } from './clock.ts';
import { countEvent } from './traffic.ts';
import { verifyAccessToken } from './auth.ts';
import type { AuthedUser } from './auth.ts';
import { chargeGrain, consumeItems, endWar, openWar, settleBattleResult } from './economy.ts';
import type { WarSeat } from './economy.ts';
import { itemById } from '@samchess/data';
import type { WarSeats } from './economy.ts';

/**
 * 방을 만들 때 넘기는 것 — **수락된 선전포고의 id** (2026-10-28, GDD §8.8 단계 4). 두 사람이 그 id로 `joinOrCreate`한다
 * (`filterBy(['war'])`, 같은 id면 같은 방). 방을 만들며 `server-api`가 두 명단을 낸다 — **누가 앉는가 · 무엇으로 싸우는가를
 * 클라이언트가 못 정한다.** 2026-12-01부터 **선전포고 방뿐이다** — 대기열이 좌석을 예약하던 방 · 개발용 고정 방은 걷었다
 * (클라이언트가 제 명단을 대는 방은 아무나 만들어 제 명단으로 정산받을 수 있었다).
 */
export interface BattleRoomOptions {
  war: string;
  seed?: number;
}

/** 방이 시계를 보는 주기. 마감을 재는 것 말고는 하는 일이 없다 */
const TICK_MS = 250;

export class BattleRoom extends Room {
  override maxClients = 2;

  private room: RoomState | null = null;
  private seed = 1;
  /** 자리에 앉은 사람 — `sessionId`가 아니라 **진영**이 키다 */
  private readonly seats = new Map<Side, Client>();
  private readonly enlists = new Map<Side, Enlist>();
  /** 승/패 보상을 이미 통보했는가 — `finished`는 그 뒤로도 계속 `dispatch`를
   * 지나가므로(재접속 등) **한 판에 한 번만** 부르려고 지킨다 */
  private settled = false;
  /** 끝난 판의 정산이 가는 중 — 점검으로 내릴 때 기다린다 */
  private settling: Promise<void> | null = null;
  /** 두 자리 — 건 쪽이 남군(P1), 받은 쪽이 북군(P2). 명단도 이것이다(방을 만들며 정해진다) */
  private war: WarSeats | null = null;
  /** 둘이 모여 아이템을 빼는 중 — 그동안 온 편성으로 방을 두 번 열지 않는다 */
  private opening = false;
  /** 관리자 「전투」 화면이 읽는 것 — 선전포고 id · 방이 열린 시각(`summary()`) */
  private warId: string | null = null;
  private openedAt = 0;

  override async onCreate(options: BattleRoomOptions): Promise<void> {
    // 선전포고가 없는 방은 만들지 않는다 — 클라는 `joinOrCreate`의 실패로 받는다
    if (typeof options.war !== 'string') throw new Error('war.required');
    const war = await openWar(options.war);
    // 방을 만들지 않는다 — 이미 끝났거나 부대가 성립하지 않는다
    if (!war) throw new Error('war.stale');
    this.war = war;
    this.warId = options.war;
    // 두 사람이 다 오지 않으면 접는다 — 방이 안 열렸으니 참가비도 안 나갔다
    this.clock.setTimeout(() => {
      if (this.room) return;
      for (const c of this.seats.values()) c.send('noShow', {});
      void this.disconnect();
    }, WAR_JOIN_MS);
    // 시드는 **서버가 정한다** — 난수의 유일한 소비자가 서버라야 갈릴 수 없다(GDD §10)
    this.seed = options.seed ?? Math.floor(Math.random() * 1_000_000);

    this.onMessage('*', (client, type, payload) => {
      const side = this.sideOf(client);
      if (!side) return;
      const msg = { t: type as string, ...(payload as object) } as ClientMessage;
      // **`msg.enlist.playerId`는 안 믿는다** — `onAuth`가 검증한 uid로 덮는다
      if (msg.t === 'enlist') { this.enlist(side, { ...msg.enlist, playerId: this.uidOf(client) }); return; }
      if (msg.t === 'intent' && this.room) {
        void this.dispatch(step(this.room, { t: 'intent', side, intent: msg.intent }, now()));
      }
      if (msg.t === 'begin' && this.room) void this.dispatch(step(this.room, { t: 'begin', side }, now()));
      // 다시 붙은 쪽이 리스너를 걸고 청한다 — 「돌아왔다」와 같은 처리라 스냅샷 한 통이 간다(`protocol.ts`)
      if (msg.t === 'resync' && this.room) void this.dispatch(step(this.room, { t: 'joined', side }, now()));
    });

    this.setSimulationInterval(() => {
      if (!this.room || this.room.closed) return;
      void this.dispatch(step(this.room, { t: 'tick' }, now()));
    }, TICK_MS);
  }

  /** 액세스 토큰을 검증한다 — 그 uid가 선전포고의 두 사람 중 하나여야 앉는다(`onJoin`) */
  static override async onAuth(token: string): Promise<AuthedUser | null> {
    return verifyAccessToken(token);
  }

  override onJoin(client: Client, _options: unknown, auth: AuthedUser): void {
    // 자리는 선전포고가 정했다 — 건 쪽이 남군(P1), 받은 쪽이 북군(P2). 남은 이 방에 못 앉는다
    const war = this.war!;
    const side: Side | null = auth.uid === war.P1.playerId ? 'P1' : auth.uid === war.P2.playerId ? 'P2' : null;
    if (!side || this.seats.has(side)) throw new Error('war.seat');
    this.seats.set(side, client);
    client.userData = { side, uid: auth.uid };
    if (this.room) void this.dispatch(step(this.room, { t: 'joined', side }, now()));
  }

  override async onLeave(client: Client, consented?: boolean): Promise<void> {
    const side = this.sideOf(client);
    const uid = this.uidOf(client);
    if (!side) return;
    /*
     * **끊긴 것과 나간 것을 구별하지 않는다.** 둘 다 「사라졌다」의 후보이고,
     * 판정은 유예가 한다 — 「사라졌다는 재접속 유예를 넘겨 안 돌아왔다는 뜻」(GDD §3.9).
     * 스스로 나간 사람(`consented`)은 돌아올 생각이 없으므로 기다리지 않는다.
     */
    if (this.room) void this.dispatch(step(this.room, { t: 'gone', side }, now()));
    // 관리자 「시스템 · 트래픽」의 사건 — 판정은 위의 `step()`이 하고 여기는 세기만 한다(`traffic.ts`)
    countEvent(consented ? 'seat.leave' : 'seat.drop');
    if (consented) return;
    try {
      await this.allowReconnection(client, RECONNECT_GRACE_MS / 1000);
      countEvent('seat.back');
      this.seats.set(side, client);
      client.userData = { side, uid };
      if (this.room) void this.dispatch(step(this.room, { t: 'joined', side }, now()));
    } catch {
      // 안 돌아왔다. `step()`의 유예 판정이 이미 알고 있다 — 여기서 할 일이 없다
      countEvent('seat.lost');
    }
  }

  /** 「들어왔다」를 받아 두고, **둘이 다 모이면 방을 연다** */
  private enlist(side: Side, _e: Enlist): void {
    // 클라이언트가 보낸 편성은 안 쓴다 — 서버가 계정에서 낸 명단 · 배치(`openWar`)
    this.enlists.set(side, this.war![side]);
    if (this.room || this.opening || this.enlists.size < 2) return;
    this.opening = true;
    void this.open();
  }

  /**
   * 둘이 다 모였다 — **아이템을 먼저 빼고** 방을 연다 (2026-11-12). 빠진 것이 곧 판에 실리는 것이다: 명단(`entries`)은
   * 클라이언트가 보낸 것이라 그 `held` 중 시장 아이템은 서버가 실제로 뺀 것으로 갈아 끼운다(병기는 그대로).
   * 예전에는 방을 먼저 열고 소모를 따로 불러, 산 적 없는 아이템을 명단에 적으면 그대로 판에 실렸다.
   */
  private async open(): Promise<void> {
    const [e1, e2] = [this.enlists.get('P1')!, this.enlists.get('P2')!];
    const [c1, c2] = await Promise.all(([['P1', e1], ['P2', e2]] as const).map(([s, e]) => consumeItems(e.playerId, e.entries.map((r) => r.officer), this.seatOf(s))));
    const p1 = withCarried(e1, c1 ?? null);
    const p2 = withCarried(e2, c2 ?? null);
    this.openedAt = now();
    countEvent('room.open');
    this.room = openRoom(this.roomId, this.seed, { P1: p1, P2: p2 }, now(),
      // 안 낸 대결 패를 채우는 난수 — 판의 시드(전선에 실린다)와 따로 뽑는다 (GDD §3.11 R16)
      Math.floor(Math.random() * 2 ** 31));

    /*
     * **시장 아이템과 참가비는 방이 열리는 순간 빠진다** (2026-09-23, GDD §6.5 · §8.8) — 양쪽 다.
     * 무엇이 빠지는지는 서버가 가진 `marketCarry`가 정하며, 그 빠진 것이 판에 실린다
     * (위 `consumeItems` → `withCarried`, 2026-11-12). 참가비는 그 부대의 인원수다. 방이 접히면 `chargeGrain(…, 'refund')`이 함께 돌려준다.
     */
    // 나가는 장수도 싣는다 — 컬렉션 「출전 군량 −n」을 서버가 그 명단으로 잰다(2026-12-10)
    // 참가비 기록(`war_fees`)도 함께 — 대전 서버가 갑자기 죽으면 다시 뜰 때 돌려준다(2026-12-18)
    for (const [s, e] of [['P1', p1], ['P2', p2]] as const) void chargeGrain(e.playerId, e.entries.length, 'spend', e.entries.map((x) => x.officer), this.seatOf(s));

    /*
     * **상대는 값으로 간다** — 화면이 「누구와 싸우는가」를 다시 만들지 않는다.
     * F가 오프라인에서 굳힌 계약(`MatchOpponent`)이 서버에서도 그대로 선다.
     */
    for (const [s, client] of this.seats) {
      const foe = s === 'P1' ? p2 : p1;
      const res = step(this.room, { t: 'joined', side: s }, now());
      const first = res.out.filter((o) => o.to === s).at(-1)!.msg;
      const opened: Opened = {
        side: s,
        opponent: { id: foe.playerId, squadName: foe.squadName, entries: foe.entries, power: foe.power },
        first,
      };
      client.send('opened', opened);
      this.room = res.room;
    }
  }

  /** 관리자 「전투」 화면의 한 줄 — 아직 둘이 안 모였으면(방이 안 열렸으면) `null`. 판정은 `roomSummary()`가 한다 */
  summary(): LiveRoomSummary | null {
    return this.room ? roomSummary(this.room, this.roomId, this.warId, this.openedAt) : null;
  }

  private sideOf(client: Client): Side | undefined {
    return (client.userData as { side?: Side } | undefined)?.side;
  }

  private uidOf(client: Client | undefined): string {
    return (client?.userData as { uid?: string } | undefined)?.uid ?? '';
  }

  /**
   * `out`을 진영별로 뿌린다. **방이 접혔으면 그 통이 마지막이다.**
   *
   * `closed.refund`도 여기서 재계산시킨다(H3b) — `RoomClose`는 **성립하지 않은 판**
   * (양쪽 이탈 · 양쪽 유휴)에만 실리고, 클라이언트는 이걸 그대로
   * 믿고 제 계정에 적용했었다(`wire.ts`의 경고 주석 참조). 서버가 직접 정산한다.
   */
  private dispatch(res: StepResult): Promise<void> {
    this.room = res.room;
    for (const o of res.out) this.seats.get(o.to)?.send('sync', o.msg);
    if (res.closed) {
      // 누구에게 돌려주나는 앉은 사람이 아니라 **명단**으로 — 끊겨 자리를 비운 사람도 돌려받을 수 있다(점검으로 닫을 때)
      const refunds = res.closed.refund.map((side) => {
        const e = this.room!.seats[side].enlist;
        return e.playerId ? chargeGrain(e.playerId, e.entries.length, 'refund', e.entries.map((x) => x.officer), this.seatOf(side)) : Promise.resolve();
      });
      void this.disconnect();
      return Promise.all(refunds).then(() => undefined);
    }
    /*
     * **성립한 판이 끝났다** — 항복이든 자연 종료든 `room.battle.phase === 'finished'`가
     * 되는 순간은 여기 한 곳뿐이다(`RoomClose`가 실리는 「성립하지 않은 판」과는
     * 다른 갈래, §3.9). 진짜 무승부(`winner === null`, 실측 0.02%)도 여기서 정산한다 —
     * 패배와 같은 보상이라 고를 것이 없다(2026-10-27, 예전에는 택1 뒤 `/battle/draw-result`).
     */
    if (!this.settled && this.room.battle.phase === 'finished') {
      this.settled = true;
      this.settling = this.settleFinished();
      return this.settling;
    }
    return Promise.resolve();
  }

  /**
   * **점검으로 닫는다** (2026-12-18 기획자) — 점검이 시작됐거나 서버를 내린다(`maintenance.ts`). 끝나지 않은 판은 결과 없이 접고 양쪽에
   * 참가비 · 아이템을 돌려준다(`step`의 `shutdown`). 아직 둘이 안 모인 방은 나간 것이 없어 그냥 닫는다. 돌려주기가 끝날 때까지 기다린다 —
   * 그 뒤에 프로세스가 내려간다. 끝난 판의 정산이 아직 가는 중이면 그것도 기다린다.
   */
  async closeForMaintenance(): Promise<void> {
    if (!this.room) {
      for (const c of this.seats.values()) c.send('noShow', {});
      await this.disconnect();
      return;
    }
    await this.dispatch(step(this.room, { t: 'shutdown' }, now()));
    await this.settling;
  }

  /**
   * 양쪽 진영에 승/무/패 보상을 통보한다 (H3d) — `BattleRoom` 자신이 이미 판정을 끝낸
   * `room.battle`을 갖고 있으므로 재생 검증(`/battle/ai-result`)이 필요 없다. **판정은
   * 한 줄도 안 한다**(§5-79·80) — `state.winner`를 그대로 읽어 `server-api`에
   * 통보만 할 뿐이다.
   */
  private async settleFinished(): Promise<void> {
    const room = this.room!;
    const winner = room.battle.winner;
    const SIDES: readonly Side[] = ['P1', 'P2'];
    await Promise.all(SIDES.map(async (side) => {
      const uid = this.uidOf(this.seats.get(side));
      if (!uid) return;
      const foe = side === 'P1' ? 'P2' : 'P1';
      const mine = room.seats[side].enlist;
      const theirs = room.seats[foe].enlist;
      const rewards = await settleBattleResult({
        uid, result: winner === null ? 'draw' : side === winner ? 'win' : 'lose', seed: this.seed,
        picks: mine.entries.map((e) => ({ officer: e.officer, piece: e.piece })),
        kills: countKills(room.battle, side),
        // 이 판에서 다친 장수와 원인(2026-12-14 — Overkill · 일기토 · 설전)
        injuries: countInjuries(room.battle, side),
        // 인원 3 ~ 5명 한 모델(2026-11-30 부대 통합) — 선전포고 판은 4명 부대도 선다
        power: { mine: rosterPower(mine.entries), theirs: rosterPower(theirs.entries) },
        opponentId: theirs.playerId, mySquad: mine.squadId ?? null, theirSquad: theirs.squadName,
        ...(this.warId ? { war: { id: this.warId, side } } : {}),
      });
      const settled: Settled = { rewards };
      this.seats.get(side)?.send('settled', settled);
    }));
    // 정산을 다 보냈다 — 자리를 비워 정산을 안 받은 진영의 참가비 기록도 닫는다(안 닫으면 다음에 켤 때 진 판을 돌려준다)
    if (this.warId) await endWar(this.warId);
  }

  /** 이 방의 선전포고 진영 — 참가비 기록의 열쇠 */
  private seatOf(side: Side): WarSeat | null {
    return this.warId ? { id: this.warId, side } : null;
  }
}

/**
 * 명단의 시장 아이템을 **서버가 실제로 뺀 것**으로 갈아 끼운다 (2026-11-12). 뺀 것이 있으면 그것, 명단이 아이템을 적었는데 안 뺐으면 지운다.
 * 병기도 아이템이다(2026-11-28 — 장터 보관함의 1회용). `carried`가 `null`(게임 API에 못 닿음)이면 아이템을 하나도 안 싣는다.
 */
function withCarried(e: Enlist, carried: Partial<Record<string, string>> | null): Enlist {
  const entries = e.entries.map((r) => {
    const item = carried?.[r.officer];
    if (item) return { ...r, held: item };
    if (r.held && itemById.has(r.held)) { const { held: _drop, ...rest } = r; return rest; }
    return r;
  });
  return { ...e, entries };
}
