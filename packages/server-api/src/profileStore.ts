/**
 * `profiles` 테이블 CRUD. uid 당 한 행, `PlayerProfile` 전체가 JSONB 한 칼럼이다.
 *
 * **판정은 여기 없다** — `migrateProfile()`(`@samchess/meta`)이 형식을 검증·되접고,
 * 이 파일은 읽고 쓰는 일만 한다. `client/src/meta/storage.ts`와 같은 규약이다
 * (되접기는 meta에, 저장 층에는 I/O만).
 */
import type { PoolClient } from 'pg';
import { pool } from './db.ts';
import { withCheckout } from './checkout.ts';
import { BEGIN } from './dbOptions.ts';
import { syncAttackPower } from './attackPower.ts';
import { syncDefenses } from './defenses.ts';
import { syncRankScore } from './rankScores.ts';
import { syncWavesScore } from './waves.ts';
import { isFighting, joinFights, lockFights, splitFights, writeFights } from './fightLog.ts';
import { sameJson } from './sameJson.ts';
import { outagesNow } from './maintenance.ts';
import { logAbandonedSiege } from './siege.ts';
import { recordReject, writeDeleteLine, writeLedger } from './ledger.ts';
import { writeMarketItems } from './marketItems.ts';
import { stampMilestones } from './milestones.ts';
import {
  ACADEMY_RESEARCH_MS, applyAckResearch, applyCancelResearch, applyResetAcademy, applyStartResearch,
  collectResearch,
  applyBuyMaterials, applyCityUpgrade, applyHeal, applyInjuries,
  applyBuyGrain, applyBuyMarketItem, applyBuyRaidWire, applyCure, applyLevelUp, applyRenameCity, applyRespec, carriedFor, consumeCarried,
  applyBuyCampItem, canBuyCampItem, applyRegisterSlot, applyStartForgeResearch, applyCancelForgeResearch, applyResetForge, applyAckForge, collectForgeResearch, FORGE_RESEARCH_MS, buyGacha, exchangeSurplus, canBuyGrain, canBuyMarketItem, applyBuyMarketBasket, canBuyMarketBasket,
  fitCarry, guardServerOwned, migrateProfile, normalizeCityName, refundGrain, sortieGate, spendGrain, starterProfile,
  settleCarried, spawnFirstRaid, syncAiBattle, syncCity, syncRaid, completeTutorial as completeTutorialRules,
} from '@samchess/meta';
import { RuleRejected, buyPassWithGold, claimPass, gainCard, passRef, pickPassCard, rejection } from '@samchess/meta';
import type { PassGot, PassTicket, PassTrack } from '@samchess/meta';
import { setContextRef } from './requestContext.ts';
import type { Rejection } from '@samchess/meta';
import type { BattleRewards, GachaFate, GachaPullKind, MarketBasket, PlayerProfile, StatPick, SurplusGrade, TutorialId } from '@samchess/meta';
import type { BattleMode, OfficerId } from '@samchess/rules';
import { itemById } from '@samchess/data';
import type { BuildingId } from '@samchess/data';

/**
 * 읽으면서 **되접힌 값 + 서버 시계로 정산한 군량을 그 자리에서 되쓴다.**
 *
 * 되접기는 예전 클라이언트 전용 저장소의 `loadProfile()`("되접었으면 그 자리에서
 * 저장한다")이 하던 일이 옮겨 온 것이고, `syncGrain(profile, Date.now())`는 H3d가
 * 더한 것이다 — **지금 몇 시인지를 클라이언트가 대는 것을 여기서 끊는다.** `city.ts`의
 * `syncGrain`은 순수 함수라 시계는 부르는 쪽이 넣는데, 예전에는 그 자리가
 * `client/src/screens/App.tsx` 하나였다(오프라인 그림의 `bandForHour`와 같은 규약).
 * **`GET /profile`을 부를 때마다 서버 자신의 시계로 다시 정산하는 이 자리가 더해지며**,
 * 참가비 재계산(`applyGrainAction`)·전투 보상 반영도 전부 `getProfile()`을 거치므로
 * 공짜로 최신값 위에서 계산된다. 되접기와 정산 어느 한쪽만 바뀌어도 한 번에 되쓴다.
 */
/**
 * `spawnRaid` — **출몰의 문**이면 참이다 (GDD §5.11). 로그인(`GET /profile`)과 출정의 문
 * (AI 참가비 · 온라인 참가비)만 켠다. 다른 읽기(보상 정산 등)는 마감만 정산하고 새로
 * 출몰시키지 않는다 — 결과 화면에 있는 동안 10분이 흐르기 시작하면 안 되기 때문이다.
 */
export interface ReadOpts { spawnRaid?: boolean }

/**
 * **서버 시계로 정산하는 순서** — 되접은 프로필에 이것만 부른다. 쓰는 자리(`mutateProfile`)와
 * 저장하지 않고 들여다보는 자리(관리자 화면의 `admin/store.ts`)가 **같은 순서**를 지나야
 * 「관리자가 본 값」과 「사람이 들어오면 보일 값」이 갈리지 않는다.
 *
 * 도적떼는 **군량을 정산한 뒤에** 민다 — 약탈의 「지금 군량」과 출몰의 기준 군량이 그 값이다.
 * AI 대전은 그 뒤 — 시작 + 60분이 지난 판을 패배로 정산한다(`syncAiBattle`, 2026-10-15).
 * 둘 다 **점검 구간**(`outagesNow()`, 2026-12-18)을 받는다 — 판 가운데에 점검이 끼었으면 패배 · 약탈이 아니라 무효 + 환불이다.
 * 그래서 이 함수를 부르는 프로세스는 켤 때 `loadOutages()`를 기다린다(게임 API · 관리자 API).
 */
export function syncAtServer(migrated: PlayerProfile, now: number, opts: ReadOpts = {}): PlayerProfile {
  const outages = outagesNow();
  return syncAiBattle(syncRaid(syncCity(migrated, now), now, { spawn: opts.spawnRaid === true, outages }), now, outages);
}

/**
 * 같은 트랜잭션 안에서 **쓴 직후, 커밋 전에** 부르는 자리 (2026-10-20, 관리자 감사 로그).
 * `prev`는 되접기 전 DB 원본, `next`는 방금 쓴 값. 던지면 쓰기까지 함께 되감긴다 —
 * 「로그 없이 바뀐 계정」이 생기지 않는다. **실제로 쓴 때만** 불린다.
 */
export type OnWrite = (tx: PoolClient, prev: unknown, next: PlayerProfile) => Promise<void>;

export async function getProfile(uid: string, opts: ReadOpts = {}): Promise<PlayerProfile | null> {
  return mutateProfile(uid, (current) => ({ next: current, value: current }), opts);
}

/**
 * 한 계정 행의 **「읽고 → 고치고 → 쓰기」를 행 잠금 안에서** 한다 (2026-09-14).
 *
 * ★ 이 자리가 없을 때 `smoke:meta`가 2026-09-04부터 「거절 군량이 server-api에 안
 * 남았다」에서 멈춰 있었다. 화면이 [다시 찾기]를 누르면 **같은 순간에** 둘이 나간다 —
 * 로컬 계산을 올리는 `PUT /profile`과, 대기열이 부르는 `POST /internal/grain`. 둘 다
 * 행을 읽고 고쳐서 통째로 쓰므로, `PUT`이 군량 4를 읽은 뒤 거절이 3을 쓰고 `PUT`이
 * 제가 읽은 4를 **되써** 거절이 사라졌다(`guardServerOwned`는 「읽은 서버 값」을 지킬
 * 뿐이라 그 사이의 쓰기를 모른다). 거절만이 아니다 — 자재·대장간 주문·전투 보상도
 * 겹치는 `PUT` 하나에 똑같이 삼켜질 수 있었고, **화면에는 「가끔 값이 되돌아간다」로만
 * 보인다.** 그래서 쓰는 자리 전부가 이 함수 하나를 지난다.
 *
 * `fn`은 순수해야 한다(잠금을 쥔 채 도므로 I/O를 넣지 않는다). 던지면 되감고 그대로
 * 올린다. `next`가 읽은 행과 같으면 쓰지 않는다 — 읽기(`getProfile`)도 여기를 지나지만
 * 대부분 한 줄 읽고 끝난다. 트랜잭션 풀러(6543)에서도 `begin`~`commit`은 한 연결에
 * 묶이므로 그대로 선다.
 */
export async function mutateProfile<T>(
  uid: string,
  fn: (current: PlayerProfile | null) => { next: PlayerProfile | null; value: T },
  opts: ReadOpts & { onWrite?: OnWrite } = {},
): Promise<T> {
  // 꺼낸 연결의 끊김은 풀의 리스너가 못 받는다 — 없으면 프로세스가 내려간다(`checkout.ts`)
  return withCheckout(() => pool.connect(), '계정 트랜잭션', (client) => transact(client, uid, fn, opts));
}

async function transact<T>(
  client: PoolClient,
  uid: string,
  fn: (current: PlayerProfile | null) => { next: PlayerProfile | null; value: T },
  opts: ReadOpts & { onWrite?: OnWrite },
): Promise<T> {
  try {
    await client.query(BEGIN);
    const r = await client.query<{ data: unknown }>('select data from profiles where uid = $1 for update', [uid]);
    const row = r.rows[0];
    // 싸우는 중이면 낸 의도는 `fight_log`에 있다 — 여기서 붙이고 쓸 때 다시 뗀다(2026-12-17, `fightLog.ts`)
    const held = row && isFighting(row.data) ? await lockFights(client, uid) : [];
    const migrated = row ? migrateProfile(joinFights(row.data, held)) : null;
    const now = Date.now();
    const current = migrated ? syncAtServer(migrated, now, opts) : null;
    const out = fn(current);
    const { value } = out;
    // 260명 달성 — 이번 쓰기로 닿았으면 순번을 받아 적는다(2026-11-12, `milestones.ts`). 같은 트랜잭션이다
    const next = out.next ? await stampMilestones(client, uid, out.next, now) : out.next;
    const split = next ? splitFights(next) : null;
    // `onWrite`가 있으면 바뀐 것이 없어도 쓴다 — 관리자의 조정은 값이 그대로여도 감사 로그가 남아야 한다
    if (next && split && (!row || opts.onWrite || !sameJson(split.data, row.data))) {
      await client.query(
        `insert into profiles (uid, data, updated_at) values ($1, $2, now())
         on conflict (uid) do update set data = excluded.data, updated_at = now()`,
        [uid, JSON.stringify(split.data)],
      );
      // 수비군 스냅샷 — 같은 트랜잭션에서(2026-10-27, `defenses.ts`). 바뀐 것이 없으면 쓰지 않는다
      await syncDefenses(client, uid, migrated, next);
      // 공격대 전투력 — 야전 목록이 고르는 차례(2026-12-17, `attackPower.ts`)
      await syncAttackPower(client, uid, migrated, next);
      // 순위 점수 — 랭킹 · 도시 목록이 읽는다(2026-12-17, `rankScores.ts`)
      await syncRankScore(client, uid, migrated, next);
      // 배수진의 이달 순위 — 끊긴 판은 읽기가 정산하므로 여기서 본다(2026-12-28, `waves.ts`)
      await syncWavesScore(client, uid, migrated, next);
      // 방치로 끝난 공성전의 방어 기록 — 60분 정산은 **읽기**가 일으키므로 여기서 본다(`siege.ts`)
      await logAbandonedSiege(client, uid, migrated, next);
      // 변화 장부 — 정산(sync)과 요청이 한 일(action)을 갈라 적는다(2026-11-12, `ledger.ts`)
      await writeLedger(client, uid, migrated, current, next);
      // 시장 아이템 낱개 추적표 — 산 것 · 쓴 것 · 낸 금화(2026-11-12, `marketItems.ts`)
      await writeMarketItems(client, uid, migrated, current, next);
      if (opts.onWrite) await opts.onWrite(client, row?.data ?? null, next);
    }
    if (split) await writeFights(client, uid, held, split.fights);
    await client.query('commit');
    return value;
  } catch (e) {
    await client.query('rollback').catch(() => {});
    throw isCityNameClash(e) ? new CityNameTakenError() : e;
  }
}

/**
 * 도시 이름이 다른 계정과 겹쳤다 (2026-09-19) — DB의 고유 인덱스(`profiles_city_name_key`,
 * `sql/schema.sql`)가 거절한 것을 이 이름으로 바꿔 올린다. 라우트가 409로 돌린다.
 *
 * **미리 조회해서 거절하지 않고 인덱스에 맡긴다** — 조회와 쓰기 사이에 다른 사람이 같은
 * 이름을 쓰면 조회는 통과한다. 인덱스는 동시에 들어와도 하나만 받는다.
 */
export class CityNameTakenError extends Error {
  constructor() { super('city_name_taken'); this.name = 'CityNameTakenError'; }
}
/** 라우트가 돌려주는 오류 문자열 — 클라이언트가 이 값으로 알아본다 */
export const CITY_NAME_TAKEN = 'city_name_taken';

const isCityNameClash = (e: unknown): boolean =>
  typeof e === 'object' && e !== null
  && (e as { code?: string }).code === '23505'
  && (e as { constraint?: string }).constraint === 'profiles_city_name_key';

/**
 * 서버가 **이미 직접 계산한** 프로필을 잠금 없이 그대로 덮어쓴다 — **스모크·도구 전용**이다.
 * 제품 경로는 전부 `mutateProfile()`을 지난다(읽은 것 위에서 고쳐야 겹친 쓰기를 안 삼킨다).
 */
export async function saveProfileTrusted(uid: string, profile: PlayerProfile): Promise<PlayerProfile> {
  return withCheckout(() => pool.connect(), '계정 덮어쓰기', async (client) => {
    try {
      await client.query(BEGIN);
      const { data, fights } = splitFights(profile);
      await client.query(
        `insert into profiles (uid, data, updated_at) values ($1, $2, now())
         on conflict (uid) do update set data = excluded.data, updated_at = now()`,
        [uid, JSON.stringify(data)],
      );
      await client.query('delete from fight_log where uid = $1', [uid]);
      await writeFights(client, uid, [], fights);
      // 읽지 않고 덮어쓰므로 전과 비교할 것이 없다 — 수비군 줄도 통째로 맞춘다(시험 계정이 공성전 목록에 서게)
      await syncDefenses(client, uid, null, profile, { force: true });
      await syncAttackPower(client, uid, null, profile, { force: true });
      await syncRankScore(client, uid, null, profile);
      await client.query('commit');
      return profile;
    } catch (e) {
      await client.query('rollback').catch(() => {});
      throw e;
    }
  });
}

/**
 * `PUT /profile` 전용 — 클라이언트가 프로필 전체를 통째로 올린다(upsert).
 *
 * **`grain`·`grainAt`은 안 믿는다** (H3d). 시간 충전의 유일한 정본은 `getProfile()`의
 * 서버 시계 정산이고, 전투 보상의 유일한 정본은 `saveProfileTrusted()`로 오는 서버
 * 계산이다 — 그 둘을 거치지 않고 `PUT`으로 들어오는 `grain`은 클라이언트의 주장일
 * 뿐이라 조용히 버리고 **서버가 이미 갖고 있는 값을 그대로 지킨다.** 지킬 기존 행이
 * 없는 경우(로그인 뒤 로컬 캐시를 처음 올리는 「1회 이전」)에는 지킬 정본이 없으므로
 * 클라이언트 값을 그대로 받는다 — 그 경계 자체가 이미 `loadProfile()`의 1회 이전과
 * 같은 신뢰 수준이다.
 */
export async function saveProfile(uid: string, raw: unknown): Promise<PlayerProfile | null> {
  const incoming = migrateProfile(raw);
  if (!incoming) return null;
  let overCarry = false;
  const saved = await mutateProfile(uid, (current) => {
    // 첫 저장(도시 생성)은 **이름만** 받는다 — 서버 소유 칸(금화 · 장수 · 카드 · 도시 레벨 · 전적 …)은 서버가 그 이름으로 다시 지은
    // 시작 꾸러미에서 온다(2026-11-12, `starterProfile` — 클라이언트의 가입 오프닝도 같은 함수라 장수 다섯이 같다).
    // 그 뒤로는 `cityName`도 서버 소유다. 겹치면 고유 인덱스가 거절하고 `CityNameTakenError`로 올라간다
    const guarded = guardServerOwned(incoming, current ?? starterProfile(incoming.cityName));
    // 들려 보낼 아이템(클라이언트 것)은 **서버의 보유**에 맞춰 걷는다(2026-11-12, `fitCarry`) — 되접기는 클라이언트가 자칭한
    // `marketOwned`에 맞춰 걸렀으므로, 서버 보유로 바꿔 끼운 지금 한 번 더 본다
    const next = fitCarry(guarded);
    // 걷어 냈나는 **보낸 그대로**와 견준다 — 되접기가 이미 클라이언트가 자칭한 보유에 맞춰 걸렀을 수 있다
    overCarry = carryCount(raw, next) > Object.keys(next.marketCarry ?? {}).length;
    return { next, value: next };
  });
  // 정상 화면은 가진 만큼만 들려 보낸다 — 걷어 낸 저장은 지켜본다(판이 시작되며 소모된 직후의 낡은 저장도 여기 걸려 문턱을 둔다)
  if (overCarry) await recordReject('market.overCarry');
  return saved;
}

/** 보낸 저장의 들려 보낼 아이템 중 뜻이 있는 줄(계정의 장수 · 아는 아이템) 수 */
function carryCount(raw: unknown, profile: PlayerProfile): number {
  const carry = (raw as { marketCarry?: unknown } | null)?.marketCarry;
  if (!carry || typeof carry !== 'object') return 0;
  return Object.entries(carry).filter(([o, it]) => profile.roster[o as OfficerId] && typeof it === 'string' && itemById.has(it)).length;
}

export const GRAIN_ACTIONS = ['spend', 'refund', 'items'] as const;
export type GrainAction = typeof GRAIN_ACTIONS[number];

/**
 * 참가비·환불을 **서버가 직접** 재계산한다 (H3b) — 클라이언트가 보낸 값은
 * 아예 안 본다. `@samchess/meta`의 같은 순수 함수(`spendGrain`·`refundGrain`)를 **서버가 DB에서 읽은 프로필**에 적용할 뿐이다 — `PUT /profile`처럼
 * 클라이언트가 만든 전체 블록을 받는 것이 아니라, 여기서 새로 지어 저장한다.
 *
 * 부족한 군량으로 낼 수 없는 요청은 `spendGrain`이 그대로 던진다 —
 * 부르는 쪽(`packages/server`의 Colyseus 셸)이 잡아서 로그만 남기고 판을 막지 않는다.
 */
export async function applyGrainAction(
  uid: string,
  /** 나가는 부대의 인원 — 참가비 · 환불이 이만큼이다(2026-11-30 부대 통합) */
  size: number,
  action: GrainAction,
  opts: {
    gateRaid?: boolean; officers?: readonly OfficerId[];
    /** 이번에 실제로 빠진 아이템 `{장수: 아이템}`을 받는다 — 온라인 방이 판에 실을 것을 이것으로 정한다(2026-11-12) */
    onCarried?: (carried: Partial<Record<OfficerId, string>>) => void;
    /** 같은 트랜잭션에서 — 선전포고 방의 참가비 기록(`warFees.ts`, 2026-12-18) */
    onWrite?: OnWrite;
  } = {},
): Promise<PlayerProfile | null> {
  const out = await mutateProfile<PlayerProfile | null | RaidBlockedError>(uid, (profile) => {
    if (!profile) return { next: null, value: null };
    // **AI 참가비는 도적떼가 막는다** (GDD §5.11). 온라인 참가비(`/internal/grain`)는 방이
    // 이미 열린 뒤라 막지 않고 출몰만 시킨다 — 거기서 거절해도 판은 그대로 돈다(H3b)
    if (action === 'spend' && opts.gateRaid) {
      // 기본 튜토리얼도 같은 문을 막는다(`sortieGate`) — 거절 코드는 막은 쪽의 것이다
      const gate = sortieGate(profile);
      // 막혔어도 **방금 출몰한 도적떼는 저장한다**(`next: profile`) — 안 그러면 쓰지 않은 채
      // 끝나 다음 조회에서 새로 출몰하고, 10분이 다시 선다
      if (!gate.ok) return { next: profile, value: new RaidBlockedError(gate.reason, gate.code) };
    }
    // `items`는 **군량을 안 건드린다** — 방이 열리는 순간 `spend`(참가비)와 따로 부른다(아이템이 먼저 빠져야 판에 싣는다)
    let next = action === 'items' ? profile
      : action === 'spend' ? spendGrain(profile, size, opts.officers ?? [])
      : refundGrain(profile, size, opts.officers ?? []);
    // **시장 아이템도 참가비와 같은 자리에서 오간다** (2026-09-23, GDD §6.5) —
    // 판이 열리면 빠지고, 성립하지 않아 참가비를 돌려주는 판에서는 함께 돌아온다.
    if (action === 'spend' || action === 'items') {
      // 빠지는 것은 `carriedFor` 그대로다 — 되접기 · 저장이 `fitCarry`로 보유에 맞춰 둔 값이라 가진 것만 든다
      opts.onCarried?.(carriedFor(next, opts.officers ?? []));
      next = consumeCarried(next, opts.officers ?? [], 'online');
    }
    else if (action === 'refund') next = settleCarried(next, false, 'online');
    return { next, value: next };
  }, { spawnRaid: action === 'spend', ...(opts.onWrite ? { onWrite: opts.onWrite } : {}) });
  // 거절은 트랜잭션이 **커밋된 뒤에** 던진다 — 안에서 던지면 방금 출몰한 도적떼까지 되감긴다
  if (out instanceof RaidBlockedError) throw out;
  return out;
}

/**
 * 출정이 막혔다 — 라우트가 409와 이유 코드로 돌린다. 이름은 도적떼 때의 것이지만 기본 튜토리얼도 여기로 온다
 * (`sortieGate`, 코드 `tutorial.required`).
 */
export class RaidBlockedError extends Error {
  readonly code: string;
  constructor(reason: string, code = 'raid.blocksSortie') { super(reason); this.name = 'RaidBlockedError'; this.code = code; }
}

// ── 도시 행위 (2026-09-04) ─────────────────────────────────────
//
// **`PUT`이 버리는 필드마다 전용 경로가 있어야 한다.** 버리기만 하고 경로를 안
// 만들면 「증축했는데 자재만 줄고 레벨은 그대로」처럼 조용히 삼킨다 — 무승부
// 군량 택1이 `/battle/draw-result`를 새로 만든 것과 같은 자리다(H3d).
//
// 셋 다 같은 모양이다: **서버가 DB에서 읽은 프로필**에 `@samchess/meta`의 순수
// 함수를 적용할 뿐이고, 클라이언트가 보내는 것은 「무엇을」뿐이다. 시각은 서버가
// 넣는다 — 클라이언트 시계로 군량·치료 시간을 흔들 수 없다.

export type CityAction =
  | { kind: 'upgrade'; picks: BuildingId[] }
  | { kind: 'heal'; officer: OfficerId }
  // **장터에서 부르지만 여기 있다** — 바꾸는 것이 `materials`(서버 소유 필드)라
  // 같은 기계를 그대로 탄다. 금화(`gold`)는 서버 소유가 아니지만, 자재를 늘리는
  // 쪽이 서버라 **내는 쪽도 같은 자리에서 함께** 깎아야 어긋나지 않는다
  | { kind: 'buyMaterials' };

/** 규칙이 거부하면 그 이유를 그대로 올린다 — 「왜 안 되는지 말한다」가 API에도 선다 */
export type CityActionResult =
  | { ok: true; profile: PlayerProfile }
  | ({ ok: false; status: number } & Rejection);

export async function applyCityAction(uid: string, action: CityAction): Promise<CityActionResult> {
  const now = Date.now();
  return mutateProfile<CityActionResult>(uid, (profile) => {
    if (!profile) return { next: null, value: { ok: false, status: 404, reason: 'no profile' } };
    try {
      const next = action.kind === 'upgrade' ? spawnFirstRaid(applyCityUpgrade(profile, now, action.picks), now)
        : action.kind === 'buyMaterials' ? applyBuyMaterials(profile, now)
        : applyHeal(profile, action.officer, now);
      return { next, value: { ok: true, profile: next } };
    } catch (e) {
      // `canUpgradeCity`·`checkUpgradePicks`·`canHeal`이 던진 사람 말이다. 400으로 그대로 돌린다
      return { next: null, value: { ok: false, status: 400, ...rejection(e, 'invalid action') } };
    }
  });
}

// ── 대장간 연구 (2026-11-28, `meta/forge.ts`) ─────────────────────────────
//
// `forge`는 서버 소유다(진열대가 곧 「무엇을 살 수 있나」) — `PUT`이 버리므로 바꾸는 길이 여기 셋뿐이다.
// 무료라 금화가 안 움직인다. 끝난 연구를 거두는 것은 경로가 아니라 `syncCity()`다(태학과 같은 결) —
// `mutateProfile()`이 매번 먼저 정산하므로 취소가 이미 끝난 연구를 지우는 일이 없다.

export type ForgeAction =
  | { kind: 'research'; items: string[] }
  | { kind: 'cancel' }
  /** 축하 화면을 봤다 — 그때부터 장터에 진열된다 */
  | { kind: 'ack' }
  /** 연구 초기화 (2026-12-14) — 금화(서버 소유)를 내므로 여기서 함께 깎는다 */
  | { kind: 'reset' };

export async function applyForgeAction(uid: string, action: ForgeAction): Promise<CityActionResult> {
  const now = Date.now();
  return mutateProfile<CityActionResult>(uid, (profile) => {
    if (!profile) return { next: null, value: { ok: false, status: 404, reason: 'no profile' } };
    try {
      const next = action.kind === 'research' ? applyStartForgeResearch(profile, action.items, now)
        : action.kind === 'cancel' ? applyCancelForgeResearch(profile, now)
        : action.kind === 'ack' ? applyAckForge(profile)
        : applyResetForge(profile, now);
      return { next, value: { ok: true, profile: next } };
    } catch (e) {
      // `canStartForgeResearch` · `canCancelForgeResearch`가 던진 사람 말이다
      return { next: null, value: { ok: false, status: 400, ...rejection(e, 'invalid action') } };
    }
  });
}

// ── 컬렉션 (2026-10-13, `meta/collection.ts`) ─────────────────────────────
//
// 채울 때 쓰는 카드 · 병기 · 아이템이 전부 서버 소유이고 `collection`도 서버 소유라 `PUT`이 버린다 —
// 채우는 길은 여기 하나다. 보내는 것은 「어느 컬렉션의 몇 번 칸」뿐이고 완성 시각은 서버가 찍는다.

export async function applyCollectionAction(uid: string, action: { id: string; slot: number }): Promise<CityActionResult> {
  const now = Date.now();
  return mutateProfile<CityActionResult>(uid, (profile) => {
    if (!profile) return { next: null, value: { ok: false, status: 404, reason: 'no profile' } };
    try {
      const next = applyRegisterSlot(profile, action.id, action.slot, now);
      return { next, value: { ok: true, profile: next } };
    } catch (e) {
      // `canRegisterSlot`이 던진 사람 말이다(여분 없음 · 지급 중 · 들려 보낼 예정 …)
      return { next: null, value: { ok: false, status: 400, ...rejection(e, 'invalid action') } };
    }
  });
}

// ── 태학 — 책략 개량 연구 (2026-09-22, GDD §5.12) ─────────────────────────
//
// `academy`는 서버 소유다(연구가 전투의 책략을 바꾼다) — `PUT`이 버리므로 바꾸는 길이
// 여기 넷뿐이다. 끝난 연구를 거두는 것은 경로가 아니라 `syncCity()`다: 이 파일의
// `mutateProfile()`이 매번 먼저 정산하므로 **취소가 이미 끝난 연구를 지우는 일**이 없다.

export type AcademyAction =
  | { kind: 'research'; tactic: string }
  | { kind: 'cancel' }
  | { kind: 'ack' }
  /** 되돌리기 — 금화(서버 소유)를 내므로 여기서 함께 깎는다 */
  | { kind: 'reset' };

export async function applyAcademyAction(uid: string, action: AcademyAction): Promise<CityActionResult> {
  const now = Date.now();
  return mutateProfile<CityActionResult>(uid, (profile) => {
    if (!profile) return { next: null, value: { ok: false, status: 404, reason: 'no profile' } };
    try {
      const next = action.kind === 'research' ? applyStartResearch(profile, action.tactic, now)
        : action.kind === 'cancel' ? applyCancelResearch(profile, now)
        : action.kind === 'ack' ? applyAckResearch(profile)
        : applyResetAcademy(profile, now);
      return { next, value: { ok: true, profile: next } };
    } catch (e) {
      // `canStartResearch`·`canCancelResearch`·`canResetAcademy`가 던진 사람 말이다
      return { next: null, value: { ok: false, status: 400, ...rejection(e, 'invalid action') } };
    }
  });
}

export type TutorialCompleteResult =
  | { ok: true; profile: PlayerProfile; rewards: BattleRewards | null }
  | ({ ok: false; status: number } & Rejection);

/**
 * **튜토리얼을 끝냈다고 적고, 처음이면 보상을 준다** (G3 2026-10-22 · 보상 2026-11-11, `meta/tutorial.ts`의 `completeTutorial`).
 * 시드는 서버가 만든다(가챠와 같은 결 — 고를 수 있으면 좋은 카드가 나오는 시드를 골라 온다). 순서(잠긴 판 · 안 보이는 판)는 meta가 본다.
 * 판을 정말 이겼는지는 라우트가 잠그기 전에 본다(`replayTutorial`, 2026-11-30) — 여기 오면 이긴 판이다.
 */
export async function completeTutorial(uid: string, id: TutorialId, seed: number): Promise<TutorialCompleteResult> {
  return mutateProfile<TutorialCompleteResult>(uid, (profile) => {
    if (!profile) return { next: null, value: { ok: false, status: 404, reason: 'no profile' } };
    try {
      const { profile: next, rewards } = completeTutorialRules(profile, id, seed, Date.now());
      // 이미 끝낸 판을 다시 끝내면 같은 값이 돌아온다 — 쓸 것이 없다
      return { next: next === profile ? null : next, value: { ok: true, profile: next, rewards } };
    } catch (e) {
      return { next: null, value: { ok: false, status: 409, ...rejection(e, 'locked') } };
    }
  });
}

// ── 계정 거래 — 가챠 · 도시 이름 · 재설계 · 개발용 지급 (2026-09-14, A1) ─────
//
// **`gold`·`gachaPool`이 서버 소유가 되었다**(`meta/authority.ts`). 그전에는 셋 다
// 로컬로 계산해 `PUT`으로 올렸고, API를 직접 부르면 금화를 마음대로 적을 수 있었다.
// 모양은 도시 행위와 같다 — 서버가 잠근 행 위에서 meta의 순수 함수를 부르고,
// 클라이언트는 「무엇을」만 보낸다. 규칙이 거부하면 그 말을 그대로 올린다.

export type GachaPullOutcome =
  | { ok: true; profile: PlayerProfile; drawn: OfficerId[]; fates: GachaFate[]; exhausted: boolean }
  | ({ ok: false; status: number } & Rejection);

/** `seed`는 라우트가 넣는다 — 이 계정의 **첫** 가챠에서만 쓰인다(`drawGacha()` 머리말) */
export async function pullGacha(uid: string, kind: GachaPullKind, seed: number): Promise<GachaPullOutcome> {
  return mutateProfile<GachaPullOutcome>(uid, (profile) => {
    if (!profile) return { next: null, value: { ok: false, status: 404, reason: 'no profile' } };
    try {
      const r = buyGacha(profile, kind, seed, Date.now());
      return { next: r.profile, value: { ok: true, profile: r.profile, drawn: r.drawn, fates: r.fates, exhausted: r.exhausted } };
    } catch (e) {
      return { next: null, value: { ok: false, status: 400, ...rejection(e, 'invalid pull') } };
    }
  });
}

export type SurplusExchangeOutcome =
  | { ok: true; profile: PlayerProfile; officer: OfficerId }
  | ({ ok: false; status: number } & Rejection);

/** 잉여 카드로 모집 (2026-11-24) — 받는 장수를 고르는 `seed`는 라우트가 넣는다. 판정은 `canExchangeSurplus()` */
export async function exchangeSurplusCards(uid: string, grade: SurplusGrade, seed: number): Promise<SurplusExchangeOutcome> {
  return mutateProfile<SurplusExchangeOutcome>(uid, (profile) => {
    if (!profile) return { next: null, value: { ok: false, status: 404, reason: 'no profile' } };
    try {
      const r = exchangeSurplus(profile, grade, seed, Date.now());
      return { next: r.profile, value: { ok: true, profile: r.profile, officer: r.officer } };
    } catch (e) {
      return { next: null, value: { ok: false, status: 400, ...rejection(e, 'invalid exchange') } };
    }
  });
}

// ── 출정록 (2026-12-26, 수익 모델 ⑥ — meta `pass.ts`) ─────────────

export type PassAction =
  | { kind: 'claim'; slot: number; track: PassTrack }
  | { kind: 'buy' }
  | { kind: 'pick'; ticket: PassTicket; officer: OfficerId };

export type PassActionResult =
  | { ok: true; profile: PlayerProfile; got: PassGot[] }
  | ({ ok: false; status: number } & Rejection);

/**
 * 칸 받기 · 금화로 패스 사기 · 지정권 쓰기. 두 번 받기 · 두 번 사기는 행 잠금 안의 규칙이 막는다.
 * 장부의 짝(`passRef`)은 받은 칸이 정해지는 이 안에서 적는다 — 지급 대조가 읽는다.
 */
export async function applyPassAction(uid: string, action: PassAction): Promise<PassActionResult> {
  return mutateProfile<PassActionResult>(uid, (profile) => {
    if (!profile) return { next: null, value: { ok: false, status: 404, reason: 'no profile' } };
    const now = Date.now();
    try {
      if (action.kind === 'pick') {
        const next = pickPassCard(profile, action.ticket, action.officer, now);
        return { next, value: { ok: true, profile: next, got: [] } };
      }
      if (action.kind === 'buy') {
        const next = buyPassWithGold(profile, now);
        setContextRef(passRef(next.pass!.season, [], 'paid'));
        return { next, value: { ok: true, profile: next, got: [] } };
      }
      const r = claimPass(profile, action.slot, action.track, now);
      setContextRef(passRef(r.profile.pass!.season, [r.got.slot], action.track));
      return { next: r.profile, value: { ok: true, profile: r.profile, got: [r.got] } };
    } catch (e) {
      return { next: null, value: { ok: false, status: 400, ...rejection(e, 'invalid pass action') } };
    }
  });
}

export type AccountAction =
  | { kind: 'rename'; name: string }
  | { kind: 'respec'; officer: OfficerId }
  /** 레벨업 (A2) — 능력 하나 · 학파 하나. 도시 레벨 상한도 `canLevelUp()`이 여기서 본다 */
  | { kind: 'levelUp'; officer: OfficerId; stat: StatPick; school: 'support' | 'illusion' }
  /**
   * 시장 아이템 한 개 사기 (2026-09-23, GDD §6.5).
   *
   * 금화·하루 매물·보유 총량 셋을 **서버 시계로** 본다 — 하루 매물이 날짜에
   * 걸려 있어 클라이언트가 재면 시계를 되감아 계속 살 수 있다.
   */
  | { kind: 'buyItem'; item: string }
  /** 군막 상점 (2026-12-27, `camp.ts`) — 전공을 내고 중원 아이템 하나 */
  | { kind: 'buyCamp'; item: string }
  /** 장바구니 (2026-09-24) — **전부 사거나 아무것도 안 산다**(`canBuyMarketBasket`) */
  | { kind: 'buyItems'; basket: MarketBasket }
  /**
   * 군량 사기 (2026-09-23, GDD §6.2). `grain`이 서버 소유라 전용 경로가 있어야
   * 한다 — `PUT`은 `grain`을 통째로 버린다(H3d).
   */
  | { kind: 'buyGrain' }
  /** 요양 (2026-12-14) — 금화 1을 내고 그 자리에서 부상을 푼다(`applyCure`) */
  | { kind: 'cure'; officer: OfficerId }
  /** 철조망 하나 사기 (2026-12-14) — 금화 1, 재고(`raidWire`)가 서버 소유다 */
  | { kind: 'buyWire' }
  /** 개발용 — 라우트가 `SAMCHESS_DEV_GRANTS=1`일 때만 부른다. 값의 범위도 라우트가 본다.
      `injure`는 병원 시험용 강제 부상(2026-09-18) — 전투의 퇴각과 같은 `applyInjuries()`를 서버 시계로 */
  | {
    kind: 'devGrant'; gold: number; officer: OfficerId | null; cards: number; injure: OfficerId[];
    /** 태학 시험용(2026-09-22) — 진행 중인 연구를 **지금 끝난 것으로** 민다. 1시간을 기다릴 수 없다 */
    finishResearch: boolean;
  };

export async function applyAccountAction(uid: string, action: AccountAction): Promise<CityActionResult> {
  try {
    return await accountAction(uid, action);
  } catch (e) {
    // 이름 변경이 다른 계정의 이름과 겹쳤다 — 금화도 쿨다운도 안 나갔다(트랜잭션이 되감겼다)
    if (e instanceof CityNameTakenError) return { ok: false, status: 409, reason: CITY_NAME_TAKEN };
    throw e;
  }
}

async function accountAction(uid: string, action: AccountAction): Promise<CityActionResult> {
  const now = Date.now();
  return mutateProfile<CityActionResult>(uid, (profile) => {
    if (!profile) return { next: null, value: { ok: false, status: 404, reason: 'no profile' } };
    try {
      let next: PlayerProfile;
      if (action.kind === 'rename') next = applyRenameCity(profile, action.name, now);
      else if (action.kind === 'respec') next = applyRespec(profile, action.officer);
      else if (action.kind === 'levelUp') next = applyLevelUp(profile, action.officer, action.stat, action.school);
      else if (action.kind === 'buyGrain') {
        const can = canBuyGrain(profile, now);
        if (!can.ok) return { next: null, value: { ok: false, status: 400, ...rejection(new RuleRejected(can)) } };
        next = applyBuyGrain(profile, now);
      }
      else if (action.kind === 'cure') next = applyCure(profile, action.officer, now);
      else if (action.kind === 'buyWire') next = applyBuyRaidWire(profile);
      else if (action.kind === 'buyCamp') {
        const can = canBuyCampItem(profile, action.item);
        if (!can.ok) return { next: null, value: { ok: false, status: 400, ...rejection(new RuleRejected(can)) } };
        next = applyBuyCampItem(profile, action.item, now);
      }
      else if (action.kind === 'buyItem') {
        const can = canBuyMarketItem(profile, action.item, now);
        // 규칙이 거부한 말을 그대로 올린다 — 서버가 이유를 다시 짓지 않는다
        if (!can.ok) return { next: null, value: { ok: false, status: 400, ...rejection(new RuleRejected(can)) } };
        next = applyBuyMarketItem(profile, action.item, now);
      }
      else if (action.kind === 'buyItems') {
        const can = canBuyMarketBasket(profile, action.basket, now);
        if (!can.ok) return { next: null, value: { ok: false, status: 400, ...rejection(new RuleRejected(can)) } };
        next = applyBuyMarketBasket(profile, action.basket, now);
      }
      else {
        next = { ...profile, gold: profile.gold + action.gold };
        if (action.officer && action.cards > 0) next = gainCard(next, action.officer, action.cards, now);
        if (action.injure.length > 0) next = applyInjuries(next, action.injure.map((officer) => ({ officer, wounds: { overkill: true } })), now);
        const r = next.academy?.research;
        if (action.finishResearch && r) {
          // 시작 시각을 연구 시간만큼 당긴 뒤 **정상 경로(`collectResearch`)로** 거둔다 —
          // 개발용이 끝난 연구를 직접 적으면 `doneAt`·`notice`를 따로 지어내게 된다
          next = { ...next, academy: { ...next.academy!, research: { ...r, startedAt: now - ACADEMY_RESEARCH_MS } } };
          next = collectResearch(next, now);
        }
        // 대장간 연구도 같은 스위치로 민다(2026-11-28) — 정상 경로(`collectForgeResearch`)로 거둔다
        const fr = next.forge?.research;
        if (action.finishResearch && fr) {
          next = { ...next, forge: { ...next.forge!, research: { ...fr, startedAt: now - FORGE_RESEARCH_MS } } };
          next = collectForgeResearch(next, now);
        }
      }
      return { next, value: { ok: true, profile: next } };
    } catch (e) {
      // `canRenameCity`·`canRespec`이 던진 사람 말이다. 400으로 그대로 돌린다
      return { next: null, value: { ok: false, status: 400, ...rejection(e, 'invalid action') } };
    }
  });
}

/**
 * 도시 삭제 — `DELETE /profile`(운영에서도 열려 있다, 2026-11-13 기획자 확정)과 스모크 · 도구의 정리가 부른다. 로그인 계정(`auth.users`)은
 * 그대로 두고 도시만 지운다 — 같은 계정으로 새 도시를 다시 세운다. 계정째 지우는 길(관리자 「계정 삭제」)은 cascade로 함께 지워진다.
 */
export async function deleteProfile(uid: string): Promise<void> {
  // 지운 줄(장부 `delete`)과 지우기가 **한 트랜잭션** — 줄이 있으면 도시가 지워졌고, 지워졌으면 줄이 있다(2026-11-13)
  await withCheckout(() => pool.connect(), '도시 삭제', async (client) => {
    try {
      await client.query(BEGIN);
      const row = (await client.query<{ data: unknown }>('select data from profiles where uid = $1 for update', [uid])).rows[0];
      if (row) await writeDeleteLine(client, uid, migrateProfile(row.data), row.data);
      await client.query('delete from defenses where uid = $1', [uid]);
      await client.query('delete from profiles where uid = $1', [uid]);
      await client.query('commit');
    } catch (e) {
      await client.query('rollback').catch(() => {});
      throw e;
    }
  });
}
