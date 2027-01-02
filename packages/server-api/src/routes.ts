/**
 * 계정 API 라우트. `/profile`(사용자 인증) + `/internal/grain`(서버 간 공유 비밀, H3b).
 */
import { randomInt } from 'node:crypto';
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { InjuryHit, Intent, OfficerId } from '@samchess/rules';
import { parseWounds } from '@samchess/rules';
import type {
  BattleOutcome, MarketBasket, RosterPick, StatPick,
} from '@samchess/meta';
import type { RankBoard, ReasonParams } from '@samchess/meta';
import { RANK_BOARDS, SEASON_TUNING, maintenanceGate } from '@samchess/meta';
import { maintenanceNotice, outagesNow } from './maintenance.ts';
import { LADDER_KINDS, RECORD_FILTERS, SIEGE_TABS, gachaOdds, isGachaPullKind, isSurplusGrade, isTutorialId, replayTutorial } from '@samchess/meta';
import type { LadderKind, RecordFilter, SiegeTab } from '@samchess/meta';
import { officerById } from '@samchess/data';
import type { BuildingId } from '@samchess/data';
import { verifyToken } from './auth.ts';
import { eraseOwnAccount } from './accountErase.ts';
import { registerBanReply } from './ban.ts';
import { verifyInternalSecret } from './internalAuth.ts';
import {
  CITY_NAME_TAKEN, CityNameTakenError, applyAcademyAction, applyCollectionAction, applyAccountAction, applyCityAction, applyForgeAction, applyGrainAction,
  RaidBlockedError, completeTutorial, deleteProfile, exchangeSurplusCards, getProfile, pullGacha, saveProfile,
} from './profileStore.ts';
import { appendRaidIntentsAction, autoRaidAction, settleRaidAction, startRaidAction, surrenderRaidAction } from './raid.ts';
import type { RaidActionResult } from './raid.ts';
import { GRAIN_ACTIONS } from './profileStore.ts';
import type { GrainAction } from './profileStore.ts';
import { appendAiIntentsAction, matchLadderAction, openLaddersAction, revealAiDuelAction, settleAiAction, startAiAction } from './aiBattle.ts';
import type { AiAction } from './aiBattle.ts';
import { myRuinsRanks, startRuinsAction } from './ruins.ts';
import { startWavesAction, wavesRanking } from './waves.ts';
import { arenaEndAction, arenaRooms, arenaSeatAction, arenaStartAction, rallyHeroAction, rallyRooms, rallySeatAction, rallyStartAction, refundArenaOrphans, roomCaps } from './arena.ts';
import type { ArenaStartSeat, RallyStartSeat } from './arena.ts';
import { settleOutcome } from './battleResult.ts';
import { listSiegeTargets, matchSiegeAction } from './siege.ts';
import { queryCollectionRanking, queryMyRanks, queryRanking } from './ranking.ts';
import { sendGuideGift } from './guideGift.ts';
import { claimMailAction, listMail, readMailAction } from './mail.ts';
import type { MailActionResult } from './mail.ts';
import { recordActive } from './activity.ts';
import { recordReject } from './ledger.ts';
import { warmUser } from './replayWarm.ts';
import { enterAction, leaveAction } from './entry.ts';
import { BUSY, busyReply, staleWhenBusy } from './overload.ts';
import { closeFee, endWarFees, markFee, refundOrphans, warSeatOf } from './warFees.ts';
import { defenseReplay, listDefense, markDefenseSeen, unseenDefense } from './defense.ts';
import { deliverSiegeHeld } from './siegeHeldMail.ts';
import { registerPayRoutes } from './pay/routes.ts';
import { registerConsentRoutes } from './consent.ts';
import { clearOpenOrders } from './pay/openOrders.ts';
import { activeProvider } from './pay/config.ts';
import { PASS_TRACKS, STARTER_ORDER_HOLD_MINUTES } from '@samchess/meta';
import type { PassTrack } from '@samchess/meta';
import { applyPassAction } from './profileStore.ts';
import { sendPassClose } from './passCloseMail.ts';
import { scoreHeldNow } from './passHeld.ts';
import type { PassAction } from './profileStore.ts';
import {
  cancelWarAction, declareWarAction, getWarAction, listFieldTargetsAction, openWarRoomAction, pingAction, replyWarAction,
} from './war.ts';

import { hideGachaSeed } from './hideSeed.ts';

/**
 * 규칙의 거절을 응답 몸으로 — **코드 · 값까지 싣는다** (2026-11-20). 예전에는 문장(`error`)만 실어, 번역 문구가 있어도
 * 화면이 열 언어 전부에서 한국어를 띄웠다. 받는 쪽은 클라이언트 `meta/city.ts`의 `post()`.
 */
const refusal = (r: { reason: string; code?: string | undefined; params?: ReasonParams | undefined }) =>
  ({ error: r.reason, ...(r.code ? { code: r.code } : {}), ...(r.params ? { params: r.params } : {}) });

export function registerRoutes(app: FastifyInstance): void {
  // 모집 시드(`gachaPool`)는 어느 응답에도 안 실린다(2027-01-02, `hideSeed.ts`)
  hideGachaSeed(app);
  // 정지된 계정 → 403 account_banned (`verifyToken`이 던진다, `ban.ts`)
  registerBanReply(app);

  // 결제 — 주문 · 확정 · 웹훅 · 가짜 결제창 (2026-12-20, `pay/routes.ts`)
  registerPayRoutes(app);
  registerConsentRoutes(app);

  app.get('/profile', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });

    // 로그인은 **출몰의 문**이다 — 날이 바뀐 뒤 첫 접속에 도적떼가 온다 (GDD §5.11)
    // 자리를 비운 사이 막아 낸 판의 출정록 점수 — 읽기 전에 세어야 이 응답에 실린다(2026-12-28)
    await scoreHeldNow(user.uid, Date.now());
    const profile = await getProfile(user.uid, { spawnRaid: true });
    // 일별 접속 — 도시를 아직 안 만든 계정도 센다(가입 직후 이름 짓는 화면도 접속이다). 실패해도 읽기는 그대로
    await recordActive(user.uid);
    if (!profile) return reply.code(404).send({ error: 'not found' });
    // 막아 낸 판의 군량 우편 — 방어자 본인이 들어온 이 자리와 핑에서만(`getProfile`은 남의 처리에서도 불린다)
    await deliverSiegeHeld(user.uid, Date.now());
    return profile;
  });

  /**
   * 있으면 덮어쓰고 없으면 만든다(upsert) — 로그인 뒤 "서버에 없으면 로컬 걸
   * 한 번 올린다"(가져오기)와 평소 저장이 **같은 엔드포인트**다. 둘을 가르면
   * 클라이언트가 "이번이 처음인가"를 스스로 판단해야 하는데, 서버가 upsert면
   * 그 판단이 필요 없다.
   *
   * **`grain`·`grainAt`은 여기서 안 믿는다** (H3d, `profileStore.saveProfile()` 참조) —
   * 시간 충전·전투 보상 둘 다 정본이 따로 있다.
   */
  app.put('/profile', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });

    // 첫 저장(도시 생성)에서 이름이 다른 계정과 겹치면 409 — 그 뒤로는 이름이 서버
    // 소유라(`guardServerOwned`) 여기서 겹칠 일이 없다. 바꾸는 길은 `/city/rename`이다
    let profile;
    try {
      profile = await saveProfile(user.uid, req.body);
    } catch (e) {
      if (e instanceof CityNameTakenError) return reply.code(409).send({ error: CITY_NAME_TAKEN });
      throw e;
    }
    if (!profile) return reply.code(400).send({ error: 'invalid profile' });
    return profile;
  });

  /**
   * 도시 행위 — 증축(고른 건물을 함께 올린다, 2026-11-23 — 옛 `/city/build`가 합쳐졌다) · 치료 (2026-09-04).
   *
   * `PUT /profile`이 `materials`·`buildings`·`hospitalBusy`·부상을
   * 통째로 버리므로(H3d의 `grain`과 같은 자리), **그 값을 바꾸는 행위마다 전용
   * 경로가 필요하다** — 안 만들면 「증축했는데 레벨은 그대로」로 조용히 삼킨다.
   *
   * 클라이언트가 보내는 것은 **「무엇을」뿐**이다. 판정도 계산도 시각도 전부
   * 서버가 하고(`applyCityAction`), 규칙이 거부하면 **그 이유를 그대로 돌려준다** —
   * 화면이 이유를 다시 지어내지 않게(§8.5 「왜 안 되는지도 그쪽이 말한다」).
   */
  /**
   * **AI 대전** (2026-10-15, `aiBattle.ts` 머리말) — 상대 찾기 · 시작 · 덧붙이기 · 정산. 예전 `/battle/fee`(참가비만 걷던 자리)는
   * 시작(`/battle/ai-start`)이 대신한다 — 참가비와 함께 「이 판을 시작했다」를 적어야 같은 판을 두 번 정산하지 못한다.
   */
  /**
   * **곧 점검이면 새 판을 막는다** (2026-12-18 기획자, meta `maintenance.ts`) — 시작 30분 전부터 끝날 때까지. AI 대전 · 공성전 · 단계전의
   * 시작(`/battle/ai-start`) · 도적떼 [지금 전투] · 선전포고 걸기 · 수락이 본다. 하던 판은 막지 않는다. 막았으면 응답을 보낸 것이다.
   */
  const maintenanceBlocks = (reply: import('fastify').FastifyReply): boolean => {
    const g = maintenanceGate(outagesNow(), Date.now());
    if (g.ok) return false;
    void reply.code(409).send({ error: g.reason, code: g.code, ...(g.params ? { params: g.params } : {}) });
    return true;
  };

  const sendAi = <T extends object>(reply: import('fastify').FastifyReply, r: AiAction<T>) => {
    if (r.ok) { const { ok: _ok, ...body } = r; return body; }
    void recordReject(r.code); // 수상한 거절만 적는다(`REJECT_WATCH`, 2026-11-12)
    return reply.code(r.status).send({ error: r.reason, ...(r.code ? { code: r.code } : {}), ...(r.params ? { params: r.params } : {}) });
  };

  /**
   * **AI 상대의 판** (2026-12-01 → 2026-12-07 출정하기 지도) — 갈래(`field` · `siege`)와 칸의 단계(`stage`)만 보낸다. 명단은 서버가 계정의 공격대로 낸다.
   * 정한 뒤는 AI 대전의 시작 · 덧붙이기 · 정산(`/battle/ai-*`) 그대로다. 다섯 칸 · 격파는 계정(`profile.ladder`)에 있다.
   */
  app.post('/ladder/match', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const b = (req.body ?? {}) as Partial<{ kind: string; stage: number }>;
    if (!LADDER_KINDS.includes(b.kind as LadderKind) || !Number.isInteger(b.stage) || b.stage! < 1) return reply.code(400).send({ error: 'invalid body' });
    return sendAi(reply, await matchLadderAction(user.uid, b.kind as LadderKind, b.stage!));
  });

  /** 출정 화면에 들어올 때 AI 상대 두 갈래의 벌을 연다 · 채운다 (2026-12-06 · 12-07 기획자) — 처음부터 진짜 상대가 지도에 서게 */
  app.post('/ladder/open', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    return sendAi(reply, await openLaddersAction(user.uid));
  });

  /**
   * **공성전** (2026-10-27, GDD §8.8 단계 2, `siege.ts`) — 도시 목록과 상대 정하기. 정한 뒤는 AI 대전의 시작 · 덧붙이기 ·
   * 정산(`/battle/ai-*`) 그대로다. 보내는 것은 「누구를」뿐이고 수비군은 서버가 표에서 그 순간의 것을 읽는다.
   */
  app.get('/siege/targets', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const q = req.query as Partial<{ tab: string }>;
    if (!SIEGE_TABS.includes(q.tab as SiegeTab)) return reply.code(400).send({ error: 'invalid query' });
    const rows = await staleWhenBusy(`siege:${user.uid}:${q.tab}`, () => listSiegeTargets(user.uid, q.tab as SiegeTab));
    if (rows === BUSY) return busyReply(reply);
    if (!rows) return reply.code(404).send({ error: 'no profile' });
    return { rows };
  });

  /**
   * 접속 상태 핑 (2026-10-28, GDD §8.8 단계 3 · 4, `war.ts`) — 화면이 보이는 동안 30초마다. 시각은 서버가 찍는다.
   * `busy`는 전투 · 튜토리얼 화면이라는 클라의 말이다(자칭해 얻는 것이 거절과 같아 믿는다). 응답에 **열린 선전포고**를 싣는다 —
   * 받은 쪽이면 이 순간이 「화면에 뜬 순간」이다.
   */
  app.post('/presence', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const b = (req.body ?? {}) as Partial<{ busy: boolean; tutorial: unknown }>;
    // 튜토리얼 판의 id — 관리자 「전투」 화면만 읽는다. 모르는 id는 없는 것으로(자칭해 얻는 것이 없다)
    // `seated` — 입장 자리가 아직 있는가(2026-12-18). 핑이 3분 넘게 끊겼다 돌아왔으면 `false`이고 화면이 `/enter`로 다시 묻는다
    return pingAction(user.uid, b.busy === true, isTutorialId(b.tutorial) ? b.tutorial : null);
  });

  /**
   * **입장** (2026-12-18 기획자, `entry.ts`) — 들어올 때 한 번, 줄에 섰으면 `ENTRY_POLL_MS`마다 같은 묻기. 앉았거나 「대기 n번」이다.
   * 나가기는 창을 닫을 때 · 로그아웃할 때 — 자리를 곧바로 내놓는다(안 와도 핑이 끊겨 3분 뒤 빠진다).
   */
  app.post('/enter', async (req, reply) => {
    // 계정 확인을 15초 기억해 쓴다 — 줄에 선 사람의 5초 묻기가 DB를 안 두드리게(`auth.ts`의 `okMemo`)
    const user = await verifyToken(req.headers.authorization, true);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    return enterAction(user.uid);
  });

  app.post('/leave', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    await leaveAction(user.uid);
    return {};
  });

  /**
   * **선전포고 = 야전** (2026-10-28, GDD §8.8 단계 4 · 2026-12-01 부대 통합 4단계 ③, `war.ts`) — 목록 · 걸기 · 묻기 · 수락/거절 · 취소.
   * 보내는 것은 상대뿐이고 명단은 서버가 두 계정의 공격대에서 낸다. 걸려 있는 동안 두 화면이 5초마다 `GET /war/:id`로 묻는다.
   */
  /**
   * **방어 기록** (2026-10-28, GDD §8.8 단계 5, `defense.ts`) — 목록 · 다시 보기 · 안 본 판 · 다 봤다. 방어자 본인의 줄만 읽는다.
   */
  app.get('/defense', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    return listDefense(user.uid);
  });

  app.get('/defense/unseen', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    return unseenDefense(user.uid);
  });

  app.post('/defense/seen', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    await markDefenseSeen(user.uid);
    return {};
  });

  app.get('/defense/:id/replay', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const r = await defenseReplay(user.uid, Number((req.params as { id: string }).id));
    if (r === null) return reply.code(404).send({ error: 'not found', code: 'defense.notFound' });
    // 규칙이 바뀐 판 — 지금의 엔진으로 다시 두면 다른 판이 나온다(목록이 이미 꺼 두지만 직접 부르는 길도 막는다)
    if (r === 'stale') return reply.code(409).send({ error: 'rules changed', code: 'defense.stale' });
    return r;
  });

  // 야전 목록 — 접속 중인 사람 중 전투력이 가까운 다섯([새로 고침]도 이것). `/war/:id`보다 먼저 맞는다(정적 경로)
  app.get('/war/targets', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const r = await staleWhenBusy(`war:${user.uid}`, () => listFieldTargetsAction(user.uid));
    if (r === BUSY) return busyReply(reply);
    return sendAi(reply, r);
  });

  app.post('/war/declare', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    // 부대는 받지 않는다 — 언제나 공격대다(2026-12-01). 화면이 아직 `squadId`를 보내도 버린다
    const b = req.body as Partial<{ defenderId: string }>;
    if (typeof b.defenderId !== 'string') return reply.code(400).send({ error: 'invalid body' });
    if (maintenanceBlocks(reply)) return reply;
    return sendAi(reply, await declareWarAction(user.uid, b.defenderId));
  });

  app.get('/war/:id', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    return sendAi(reply, await getWarAction(user.uid, (req.params as { id: string }).id));
  });

  // 받은 쪽 — [수락](공격대로 선다) · [거절]
  app.post('/war/:id/reply', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const b = req.body as Partial<{ accept: boolean }>;
    if (typeof b.accept !== 'boolean') return reply.code(400).send({ error: 'invalid body' });
    // 거절은 막지 않는다 — 막으면 점검 전 30분 동안 선전포고가 마감까지 떠 있다
    if (b.accept && maintenanceBlocks(reply)) return reply;
    return sendAi(reply, await replyWarAction(user.uid, (req.params as { id: string }).id, b.accept));
  });

  // 건 쪽 — 수락되기 전까지 [취소]
  app.post('/war/:id/cancel', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    return sendAi(reply, await cancelWarAction(user.uid, (req.params as { id: string }).id));
  });

  app.post('/siege/match', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const b = req.body as Partial<{ defenderId: string; picks: RosterPick[]; squadId: string | null }>;
    if (typeof b.defenderId !== 'string' || !Array.isArray(b.picks)) {
      return reply.code(400).send({ error: 'invalid body' });
    }
    return sendAi(reply, await matchSiegeAction(user.uid, b.defenderId, b.picks, typeof b.squadId === 'string' ? b.squadId : null));
  });

  app.post('/battle/ai-start', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    if (maintenanceBlocks(reply)) return reply;
    return sendAi(reply, await startAiAction(user.uid));
  });

  // 옛 전장(2026-12-28) — 시작만 따로다. 싸우는 동안과 정산은 아래 AI 대전의 길을 지난다
  app.post('/ruins/start', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const b = (req.body ?? {}) as Partial<{ id: string; officer: OfficerId }>;
    if (typeof b.id !== 'string' || typeof b.officer !== 'string') return reply.code(400).send({ error: 'invalid body' });
    if (maintenanceBlocks(reply)) return reply;
    return sendAi(reply, await startRuinsAction(user.uid, b.id, b.officer));
  });

  app.get('/ruins/ranks', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    return { ranks: await myRuinsRanks(user.uid) };
  });

  // 배수진(2026-12-28) — 부대는 군막에 저장된 것이라 받을 값이 없다
  app.post('/waves/start', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    if (maintenanceBlocks(reply)) return reply;
    return sendAi(reply, await startWavesAction(user.uid));
  });

  app.get('/waves/ranking', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    return wavesRanking(user.uid);
  });

  app.get('/rally/rooms', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    return await rallyRooms() ?? reply.code(503).send({ error: '대전 서버에 닿지 못했다' });
  });

  // 비무대의 방 목록(2026-12-28) — 방을 만들고 들어가는 것은 대전 서버에 곧장 붙는다
  app.get('/arena/rooms', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const list = await arenaRooms();
    return list ?? reply.code(503).send({ error: '대전 서버에 닿지 못했다' });
  });

  // 싸우는 동안 낸 의도를 덧붙인다 — 끊긴 자리에서 이어 두기 위해서다(도적떼의 `/raid/intents`와 같다)
  app.post('/battle/ai-intents', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const b = req.body as Partial<{ from: number; intents: Intent[] }>;
    if (typeof b.from !== 'number' || !Array.isArray(b.intents)) return reply.code(400).send({ error: 'invalid body' });
    return sendAi(reply, await appendAiIntentsAction(user.uid, b.from, b.intents));
  });

  /*
   * 끊긴 판에 다시 들어간다 — 서버가 그 판을 미리 재생해 기억해 둔다(2026-12-18, `replayWarm.ts`). 화면은 「다시 진입 중」 로딩 동안
   * 이것을 기다린다. 아무것도 쓰지 않고, 실패해도 다음 수가 처음부터 재생될 뿐이다
   */
  app.post('/battle/warm', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    return { warmed: await warmUser(user.uid) };
  });

  // 일기토 · 설전의 카운트가 끝났다 — 그때까지의 수를 받고 서버가 AI 패(와 안 낸 사람 패)를 정해 공개를 적는다(GDD §3.11 R16)
  app.post('/battle/duel-reveal', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const b = req.body as Partial<{ from: number; intents: Intent[] }>;
    if (typeof b.from !== 'number' || !Array.isArray(b.intents)) return reply.code(400).send({ error: 'invalid body' });
    return sendAi(reply, await revealAiDuelAction(user.uid, b.from, b.intents));
  });

  /**
   * 도적떼 (GDD §5.11) — 시작 · 결과 · 항복. 시드와 시각은 서버가 넣고, 결과는 사람이 낸
   * 의도만 받아 **재생해서** 믿는다(`raid.ts` 머리말). 규칙이 거부하면 이유 코드를 함께 돌린다.
   */
  const sendRaid = (reply: import('fastify').FastifyReply, r: RaidActionResult) =>
    (r.ok ? r.profile : (void recordReject(r.code), reply.code(r.status)).send({ error: r.reason, ...(r.code ? { code: r.code } : {}) }));

  // ── 우편함 (2026-10-21, `mail.ts`) — 보내기 · 회수는 관리자 API다 ──
  app.get('/mail', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    return { mails: await listMail(user.uid) };
  });

  const sendMail = (reply: import('fastify').FastifyReply, r: MailActionResult) =>
    (r.ok ? { profile: r.profile, mail: r.mail, grainLost: r.grainLost }
      : reply.code(r.status).send({ error: r.reason, ...(r.code ? { code: r.code } : {}) }));
  const mailId = (raw: unknown): number | null => {
    const n = Number(raw);
    return Number.isInteger(n) && n > 0 ? n : null;
  };

  app.post('/mail/:id/read', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const id = mailId((req.params as { id?: string }).id);
    if (id === null) return reply.code(400).send({ error: 'invalid id' });
    return sendMail(reply, await readMailAction(user.uid, id));
  });

  app.post('/mail/:id/claim', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const id = mailId((req.params as { id?: string }).id);
    if (id === null) return reply.code(400).send({ error: 'invalid id' });
    return sendMail(reply, await claimMailAction(user.uid, id));
  });

  app.post('/raid/start', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    // 철조망을 칠지 (2026-12-14) — 몸이 없거나 `wire`가 참이 아니면 안 친다
    const b = (req.body ?? {}) as Partial<{ wire: unknown }>;
    if (maintenanceBlocks(reply)) return reply;
    return sendRaid(reply, await startRaidAction(user.uid, b.wire === true));
  });

  app.post('/raid/surrender', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    return sendRaid(reply, await surrenderRaidAction(user.uid));
  });

  // [자동 전투] — 전투력으로 결말(2026-11-27). `expectWin`은 화면이 보여 준 예측
  app.post('/raid/auto', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const b = (req.body ?? {}) as Partial<{ expectWin: boolean }>;
    return sendRaid(reply, await autoRaidAction(user.uid, typeof b.expectWin === 'boolean' ? b.expectWin : undefined));
  });

  // 싸우는 동안 낸 의도를 덧붙인다 — 끊긴 자리에서 이어 두기 위해서다(`raid.ts`, 2026-10-15)
  app.post('/raid/intents', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const b = req.body as Partial<{ from: number; intents: Intent[] }>;
    if (typeof b.from !== 'number' || !Array.isArray(b.intents)) return reply.code(400).send({ error: 'invalid body' });
    // 매 수마다 오는 요청이라 계정을 통째로 돌려주지 않는다 — 저장된 길이만
    const r = await appendRaidIntentsAction(user.uid, b.from, b.intents);
    if (!r.ok) return sendRaid(reply, r);
    return { have: r.have };
  });

  app.post('/raid/result', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const b = req.body as Partial<{ humanIntents: Intent[] }>;
    if (!Array.isArray(b.humanIntents)) return reply.code(400).send({ error: 'invalid body' });
    return sendRaid(reply, await settleRaidAction(user.uid, b.humanIntents));
  });

  app.post('/city/upgrade', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    // 고른 건물 — 모양만 본다. **수 · 겹침 · id가 진짜인지는 `checkUpgradePicks()`가 본다** — 여기서 목록을 한 벌 더 적으면 건물이 늘 때 한쪽만 낡는다
    const b = (req.body ?? {}) as Partial<{ buildings: unknown }>;
    const picks = Array.isArray(b.buildings) && b.buildings.every((x) => typeof x === 'string') ? b.buildings as BuildingId[] : null;
    if (!picks) return reply.code(400).send({ error: 'invalid body' });
    const r = await applyCityAction(user.uid, { kind: 'upgrade', picks });
    if (!r.ok) return reply.code(r.status).send(refusal(r));
    return r.profile;
  });

  app.post('/city/heal', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const b = req.body as Partial<{ officer: OfficerId }>;
    if (!b.officer) return reply.code(400).send({ error: 'invalid body' });
    const r = await applyCityAction(user.uid, { kind: 'heal', officer: b.officer });
    if (!r.ok) return reply.code(r.status).send(refusal(r));
    return r.profile;
  });

  /**
   * **건축 자재 구매** (2026-09-04). 장터의 「거래」에서 부르지만 판정은 도시
   * 규칙(`applyBuyMaterials`)이고, 바꾸는 것이 `materials`(서버 소유 필드)라
   * `/city/*` 셋과 같은 기계를 탄다 — 로컬로 계산해 `PUT`으로 올리면 자재가
   * 조용히 삼켜지고 금화만 준다.
   *
   * **얼마나 사는지는 클라이언트가 안 고른다** — 묶음 크기·값은 규칙 상수
   * (`MATERIAL_PACK`·`materialPackCost()`)라 몸통이 비어 있다. 개수를 받으면
   * 그 값을 서버가 다시 검증해야 하는데, 검증할 것이 「양수인가」뿐이라면
   * 그냥 안 받는 편이 표면이 좁다.
   */
  app.post('/market/materials', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const r = await applyCityAction(user.uid, { kind: 'buyMaterials' });
    if (!r.ok) return reply.code(r.status).send(refusal(r));
    return r.profile;
  });

  // ── 대장간 — 병기 연구 (2026-11-28, `meta/forge.ts`) ─────────────────────
  //
  // `forge`가 서버 소유라(`PUT`이 버린다) 바꾸는 길이 이 셋뿐이다. 보내는 것은 「무엇을」뿐이고 시각은 서버가 찍는다.
  // 옛 `POST /forge/order`(금화를 내고 자루 하나 제조)는 이 개편으로 없어졌다 — 옛 클라이언트는 404로 멈춘다.

  /** 연구 시작 — 그 레벨의 몫만큼 병기 id. 몫 · 후보 · 차례 · 동시 진행은 `canStartForgeResearch()`가 본다 */
  app.post('/forge/research', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const b = req.body as Partial<{ items: unknown }>;
    const items = Array.isArray(b.items) && b.items.length <= 5 && b.items.every((x) => typeof x === 'string') ? b.items as string[] : null;
    if (!items) return reply.code(400).send({ error: 'invalid body' });
    const r = await applyForgeAction(user.uid, { kind: 'research', items });
    if (!r.ok) return reply.code(r.status).send(refusal(r));
    return r.profile;
  });

  /** 진행 중인 연구 취소 — 무료라 돌려줄 것이 없다. 그 레벨은 다시 고를 수 있다 */
  app.post('/forge/cancel', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const r = await applyForgeAction(user.uid, { kind: 'cancel' });
    if (!r.ok) return reply.code(r.status).send(refusal(r));
    return r.profile;
  });

  /** 축하 화면을 봤다 — `notice`를 비운다(그때부터 장터에 진열된다). 비어 있어도 200 */
  app.post('/forge/ack', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const r = await applyForgeAction(user.uid, { kind: 'ack' });
    if (!r.ok) return reply.code(r.status).send(refusal(r));
    return r.profile;
  });

  /**
   * 연구 초기화 — 금화 10 (2026-12-14, 장터 [도시 물자]에서 사고 바로 쓴다). 끝낸 연구를 전부 비우고,
   * 전에 끝냈던 레벨까지는 다시 고르면 기다림 없이 끝난다(`applyResetForge`)
   */
  app.post('/forge/reset', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const r = await applyForgeAction(user.uid, { kind: 'reset' });
    if (!r.ok) return reply.code(r.status).send(refusal(r));
    return r.profile;
  });

  // ── 컬렉션 — 칸 하나 채우기 (2026-10-13) ─────────────────────────────
  //
  // `collection`과 거기 드는 카드 · 병기 · 아이템이 전부 서버 소유다. 판정은 `canRegisterSlot()`이고
  // 되돌리는 길은 없다(기획 확정).
  app.post('/collection/register', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const b = req.body as Partial<{ id: string; slot: number }>;
    if (typeof b.id !== 'string' || typeof b.slot !== 'number') return reply.code(400).send({ error: 'invalid body' });
    const r = await applyCollectionAction(user.uid, { id: b.id, slot: b.slot });
    if (!r.ok) return reply.code(r.status).send(refusal(r));
    return r.profile;
  });

  // ── 태학 — 책략 개량 연구 (2026-09-22, GDD §5.12) ─────────────────────
  //
  // `academy`가 서버 소유라(`PUT`이 버린다) 바꾸는 길이 이 넷뿐이다. 보내는 것은 「무엇을」
  // 뿐이고 시각은 서버가 찍는다 — 클라이언트 시계로 1시간을 당길 수 없다.

  /** 연구 시작 — 개량형 id 하나. 레벨·동시 진행·이미 끝낸 레벨은 `canStartResearch()`가 본다 */
  app.post('/academy/research', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const b = req.body as Partial<{ tactic: string }>;
    if (typeof b.tactic !== 'string') return reply.code(400).send({ error: 'invalid body' });
    const r = await applyAcademyAction(user.uid, { kind: 'research', tactic: b.tactic });
    if (!r.ok) return reply.code(r.status).send(refusal(r));
    return r.profile;
  });

  /** 진행 중인 연구 취소 — 무료라 돌려줄 것이 없다. 그 레벨은 다시 고를 수 있다 */
  app.post('/academy/cancel', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const r = await applyAcademyAction(user.uid, { kind: 'cancel' });
    if (!r.ok) return reply.code(r.status).send(refusal(r));
    return r.profile;
  });

  /** 축하 팝업을 봤다 — `notice`를 비운다. 비어 있어도 200(두 번 눌려도 된다) */
  app.post('/academy/ack', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const r = await applyAcademyAction(user.uid, { kind: 'ack' });
    if (!r.ok) return reply.code(r.status).send(refusal(r));
    return r.profile;
  });

  /**
   * 연구 되돌리기 — 금화 10냥(둔갑천서와 같은 값). **상점에서 파는 칸은 아직 없다** —
   * 기획자 지시로 서버 경로만 먼저 섰다(2026-09-22).
   */
  app.post('/academy/reset', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const r = await applyAcademyAction(user.uid, { kind: 'reset' });
    if (!r.ok) return reply.code(r.status).send(refusal(r));
    return r.profile;
  });

  /**
   * 튜토리얼을 끝냈다 (G3, 2026-10-22). 보내는 것은 판 id와 **판마다 이긴 시도의 수**(`logs`, 2026-11-30 부대 통합 4단계) —
   * 서버가 다시 두어(`replayTutorial`) 판마다 이겼을 때만 적는다. 못 이긴 기록은 422 `tutorial.replay`.
   * 재생은 계정을 잠그기 **전에** 한다(계정과 무관한 계산이다). 잠긴 판(앞 판을 안 끝냈다) · 안 보이는 판(그 S급이 없다)은 409.
   * 돌려주는 것은 `{ profile, rewards }` — 처음 끝낸 판이면 받은 보상, 다시 한 판이면 `null` (2026-11-11).
   */
  app.post('/tutorial/complete', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const body = req.body as { id?: unknown; logs?: unknown } | null;
    const id = body?.id;
    if (!isTutorialId(id)) return reply.code(400).send({ error: 'unknown tutorial' });
    const replay = replayTutorial(id, body?.logs);
    if (!replay.ok) {
      req.log.warn({ tutorial: id, reason: replay.reason }, '튜토리얼 재생 검증 실패');
      return reply.code(422).send(refusal({ reason: replay.reason, code: 'tutorial.replay' }));
    }
    const r = await completeTutorial(user.uid, id, randomInt(1, 2 ** 31 - 1));
    if (!r.ok) return reply.code(r.status).send(refusal(r));
    return { profile: r.profile, rewards: r.rewards };
  });

  // ── 계정 거래 — 금화를 쓰거나 받는 수 (2026-09-14, A1) ───────────────────
  //
  // **`gold`·`gachaPool`이 서버 소유가 되었다**(`meta/authority.ts`) — 그전에는 가챠·도시
  // 이름·재설계가 로컬로 계산해 `PUT`으로 올렸고, API를 직접 부르면 금화를 마음대로
  // 적을 수 있었다. `/market/materials`·`/academy/*`와 같은 결로, 보내는 것은 「무엇을」뿐이다.

  /**
   * 가챠 한 판. **시드는 서버가 만든다** — 첫 가챠에서만 쓰이고(`drawGacha()`), 클라이언트가
   * 고를 수 있으면 좋은 배열이 나오는 시드를 골라 올 수 있다. 뽑은 장수가 프로필과 함께 간다.
   */
  app.post('/market/gacha', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const b = req.body as Partial<{ kind: unknown }>;
    if (!isGachaPullKind(b.kind)) return reply.code(400).send({ error: 'invalid body' });
    const r = await pullGacha(user.uid, b.kind, randomInt(1, 2 ** 31 - 1));
    if (!r.ok) return reply.code(r.status).send(refusal(r));
    return { profile: r.profile, drawn: r.drawn, fates: r.fates, exhausted: r.exhausted };
  });

  /** 지금의 모집 확률 — 장수마다 남은 카드와 확률 · 등급 합계 (2027-01-02). 기기에는 시드가 없어 서버가 낸다 */
  app.get('/market/odds', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const profile = await getProfile(user.uid);
    return profile ? gachaOdds(profile) : reply.code(404).send({ error: 'no profile' });
  });

  /**
   * **잉여 카드로 모집** (2026-11-24 — 카드 정리를 대신한다). 보내는 것은 등급뿐이고, 받는 장수는 서버가 시드로 고른다 —
   * 클라이언트가 고를 수 있으면 원하는 장수가 나올 때까지 다시 보낸다.
   */
  app.post('/market/surplus', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const b = req.body as Partial<{ grade: unknown }>;
    if (!isSurplusGrade(b.grade)) return reply.code(400).send({ error: 'invalid body' });
    const r = await exchangeSurplusCards(user.uid, b.grade, randomInt(1, 2 ** 31 - 1));
    if (!r.ok) return reply.code(r.status).send(refusal(r));
    return { profile: r.profile, officer: r.officer };
  });

  /**
   * 군량 사기 (2026-09-23) — 자재와 같은 결이고, **`grain`이 서버 소유라** 전용
   * 경로가 있어야 한다. 시간 충전은 `canBuyGrain`/`applyBuyGrain`이 서버 시계로
   * 먼저 정산한다.
   */
  app.post('/market/grain', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const r = await applyAccountAction(user.uid, { kind: 'buyGrain' });
    if (!r.ok) return reply.code(r.status).send(refusal(r));
    return r.profile;
  });

  /** 요양 (2026-12-14) — 금화 1, 사는 순간 그 장수의 부상이 낫는다. 판정은 `canCure()` */
  app.post('/market/cure', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const b = req.body as Partial<{ officer: string }>;
    if (typeof b.officer !== 'string' || !officerById.has(b.officer as OfficerId)) return reply.code(400).send({ error: 'invalid body' });
    const r = await applyAccountAction(user.uid, { kind: 'cure', officer: b.officer as OfficerId });
    if (!r.ok) return reply.code(r.status).send(refusal(r));
    return r.profile;
  });

  /** 철조망 하나 사기 (2026-12-14) — 금화 1. 도적단 퇴치 [지금 전투]에서 하나 쓴다. 판정은 `canBuyRaidWire()` */
  app.post('/market/wire', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const r = await applyAccountAction(user.uid, { kind: 'buyWire' });
    if (!r.ok) return reply.code(r.status).send(refusal(r));
    return r.profile;
  });

  // ── 출정록 (2026-12-26, meta `pass.ts`) ──
  const passRoute = async (uid: string, action: PassAction, reply: FastifyReply): Promise<unknown> => {
    // 지난 시즌의 못 받은 유료 칸이 남아 있으면 먼저 보낸다 — 새 시즌의 쓰기가 그 기록을 덮는다
    await sendPassClose(uid, Date.now());
    const r = await applyPassAction(uid, action);
    if (!r.ok) return reply.code(r.status).send(refusal(r));
    return { profile: r.profile, got: r.got };
  };

  /** 개발용으로 옮긴 시즌(`SAMCHESS_DEV_SEASON`) — 개발 화면이 서버와 같은 시즌을 보게. 운영은 그 값이 있으면 안 뜨므로 언제나 `null` */
  app.get('/season/dev', async () => ({ test: SEASON_TUNING.test }));

  /** 칸 하나 받기 — `{slot: 1~20, track: 'free' | 'paid'}`. 판정은 `canClaimPass()` */
  app.post('/pass/claim', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const b = (req.body ?? {}) as Partial<{ slot: unknown; track: unknown }>;
    if (!Number.isInteger(b.slot) || !PASS_TRACKS.includes(b.track as PassTrack)) return reply.code(400).send({ error: 'invalid body' });
    return passRoute(user.uid, { kind: 'claim', slot: b.slot as number, track: b.track as PassTrack }, reply);
  });

  /**
   * 금화로 패스 사기 — 닿아 있는 유료 칸을 함께 받는다. 열어 둔 달러 결제창은 먼저 닫는다(못 닫으면 안 받는다) — 둘 다 끝나면 뒤의 결제를 환불해야 한다
   */
  app.post('/pass/buy', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    if (!await clearOpenOrders(user.uid, 'pass', activeProvider())) {
      return reply.code(400).send(refusal({
        reason: '결제를 마치지 않은 출정록 주문이 있습니다. 30분 뒤에 다시 해 주세요', code: 'pay.passOpen', params: { min: STARTER_ORDER_HOLD_MINUTES },
      }));
    }
    return passRoute(user.uid, { kind: 'buy' }, reply);
  });

  /**
   * 시장 아이템 한 개 사기 (2026-09-23, GDD §6.5).
   *
   * 막는 것은 금화와 보관함 상한뿐이다 — 하루 매물(재고)은 2026-11-27에 걷었다(기획자). 둘 다 같은 요청 안에서 본다.
   */
  app.post('/market/item', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const b = req.body as Partial<{ item: string }>;
    if (typeof b.item !== 'string') return reply.code(400).send({ error: 'invalid body' });
    const r = await applyAccountAction(user.uid, { kind: 'buyItem', item: b.item });
    if (!r.ok) return reply.code(r.status).send(refusal(r));
    return r.profile;
  });

  /**
   * 시장 아이템 **여럿을 한 번에** (2026-09-24, pptx 83쪽 [결제하기]). 한 개씩 부르면
   * 가운데서 실패했을 때 반만 산 채로 남는다 — 한 트랜잭션 안에서 전부 사거나 아무것도 안 산다.
   */
  app.post('/market/items', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const b = req.body as Partial<{ basket: Record<string, unknown> }>;
    if (!b.basket || typeof b.basket !== 'object' || Array.isArray(b.basket)) {
      return reply.code(400).send({ error: 'invalid body' });
    }
    const basket: MarketBasket = {};
    for (const [id, n] of Object.entries(b.basket)) {
      if (!Number.isInteger(n) || (n as number) < 0 || (n as number) > 99) return reply.code(400).send({ error: 'invalid basket' });
      basket[id] = n as number;
    }
    const r = await applyAccountAction(user.uid, { kind: 'buyItems', basket });
    if (!r.ok) return reply.code(r.status).send(refusal(r));
    return r.profile;
  });

  /** 군막 상점 (2026-12-27) — 전공을 내고 중원 아이템 하나. 장터와 끊긴 따로의 보관함이다(`meta/camp.ts`) */
  app.post('/camp/item', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const b = (req.body ?? {}) as Partial<{ item: string }>;
    if (typeof b.item !== 'string') return reply.code(400).send({ error: 'invalid body' });
    const r = await applyAccountAction(user.uid, { kind: 'buyCamp', item: b.item });
    if (!r.ok) return reply.code(r.status).send(refusal(r));
    return r.profile;
  });

  /** 도시 이름 변경 — 금화를 낸다. 쿨다운 시각도 서버 시계로 찍힌다 */
  app.post('/city/rename', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const b = req.body as Partial<{ name: string }>;
    if (typeof b.name !== 'string') return reply.code(400).send({ error: 'invalid body' });
    const r = await applyAccountAction(user.uid, { kind: 'rename', name: b.name });
    if (!r.ok) return reply.code(r.status).send(refusal(r));
    return r.profile;
  });

  /** 안내의 선물 — 지금 보낼 것이 있으면 우편으로 보낸다. 없으면 계정 그대로(`guideGift.ts`, 2026-12-17) */
  app.post('/guide/gift', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const profile = await sendGuideGift(user.uid);
    return profile ?? reply.code(404).send({ error: 'no profile' });
  });

  /** 재설계(둔갑천서) — 금화를 내고 쓴 카드를 돌려받는다 */
  app.post('/officer/respec', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const b = req.body as Partial<{ officer: OfficerId }>;
    if (typeof b.officer !== 'string') return reply.code(400).send({ error: 'invalid body' });
    const r = await applyAccountAction(user.uid, { kind: 'respec', officer: b.officer });
    if (!r.ok) return reply.code(r.status).send(refusal(r));
    return r.profile;
  });

  /**
   * **레벨업** (2026-09-14, A2) — `roster`·`cards`가 서버 소유가 되었다. 능력 하나 · 학파
   * 하나만 보낸다(책략 id는 데이터가 정한다 — `applyLevelUp()` 머리말). 그전에는 API를 직접
   * 불러 레벨을 적을 수 있어 **장수 레벨 상한(도시 레벨)이 무력했다.**
   */
  app.post('/officer/levelup', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const b = req.body as Partial<{ officer: OfficerId; stat: StatPick; school: 'support' | 'illusion' }>;
    if (
      typeof b.officer !== 'string'
      || (b.stat !== 'hp' && b.stat !== 'mp' && b.stat !== 'at')
      || (b.school !== 'support' && b.school !== 'illusion')
    ) {
      return reply.code(400).send({ error: 'invalid body' });
    }
    const r = await applyAccountAction(user.uid, { kind: 'levelUp', officer: b.officer, stat: b.stat, school: b.school });
    if (!r.ok) return reply.code(r.status).send(refusal(r));
    return r.profile;
  });

  /**
   * **개발용 지급**(금화 · 장수 카드 · 강제 부상) — **`SAMCHESS_DEV_GRANTS=1`일 때만** 받는다.
   *
   * 금화가 들어오는 길이 아직 이것뿐이다(금화팩 결제 전). 기본은 **닫혀 있다** — 배포에
   * 켜 두면 그 자체가 금화를 찍어 내는 치팅 경로다. 꺼져 있을 때 404가 아니라
   * **400으로 이유를 준다** — 클라이언트는 404를 「서버가 낡아 이 길을 모른다」로 읽는다.
   */
  /**
   * 개발용 지급이 켜져 있는가 (2026-09-18) — 화면이 개발용 단추를 **켜져 있을 때만** 그리려고 묻는다.
   * 꺼진 서버에서 단추를 눌러 「꺼져 있다」를 받는 것은 시험이 끝난 뒤에도 단추가 남아 있는 것으로
   * 읽혔다(기획자 지적). 값은 스위치 하나뿐이라 인증 없이 답한다.
   */
  app.get('/dev/status', async () => ({ grants: process.env['SAMCHESS_DEV_GRANTS'] === '1' }));

  app.post('/dev/grant', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    if (process.env['SAMCHESS_DEV_GRANTS'] !== '1') {
      return reply.code(400).send({ error: '개발용 지급이 꺼져 있다 — server-api를 SAMCHESS_DEV_GRANTS=1로 띄운다' });
    }
    const b = req.body as Partial<{
      gold: number; officer: OfficerId; cards: number; injure: OfficerId[]; finishResearch: boolean;
    }>;
    const gold = b.gold ?? 0;
    const cards = b.cards ?? 0;
    const inRange = (n: unknown, max: number): boolean => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= max;
    if (!inRange(gold, 100_000) || !inRange(cards, 100)) return reply.code(400).send({ error: 'invalid body' });
    if (cards > 0 && (typeof b.officer !== 'string' || !officerById.has(b.officer))) {
      return reply.code(400).send({ error: 'unknown officer' });
    }
    // 병원 시험용 강제 부상 (2026-09-18) — 보유하지 않은 장수는 `applyInjuries()`가 건너뛴다
    const injure = b.injure ?? [];
    if (!Array.isArray(injure) || injure.length > 10 || !injure.every((id) => typeof id === 'string' && officerById.has(id))) {
      return reply.code(400).send({ error: 'invalid injure' });
    }
    const r = await applyAccountAction(user.uid, {
      kind: 'devGrant', gold, officer: b.officer ?? null, cards, injure, finishResearch: b.finishResearch === true,
    });
    if (!r.ok) return reply.code(r.status).send(refusal(r));
    return r.profile;
  });

  /**
   * 계정 초기화(테스트용) — 지금 프로필을 지우고 새 도시 생성 흐름으로 되돌린다.
   * `deleteProfile()`은 원래 스모크·테스트 정리용이었는데, 화면에서 도시를 다시
   * 만들어 테스트하려 해도 되돌아갈 방법이 없어 여기 그대로 얹었다.
   */
  // 도시 삭제 — **운영에서도 연다**(2026-11-13 기획자 확정). 화면의 단추는 개발 빌드에만 있지만(2026-10-16) 서버 길은 막지 않는다 — 막자는 제안은 이미 나왔다 접혔다
  app.delete('/profile', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });

    await deleteProfile(user.uid);
    return { ok: true };
  });

  /**
   * 계정 삭제 (2027-01-02 기획자) — 로그인 계정째 지운다. 지우는 것은 **토큰의 계정**뿐이다(본문으로 누구인지 안 받는다).
   * 본문 `{ confirm }` = 그 계정의 이메일. 지금 지울 수 없으면 409 + 까닭(`accountErase.ts`)
   */
  app.post('/account/delete', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const confirm = (req.body as { confirm?: unknown } | null)?.confirm;
    const r = await eraseOwnAccount(user.uid, typeof confirm === 'string' ? confirm : '');
    return r.ok ? { ok: true } : reply.code(r.status).send({ error: r.reason, code: r.code });
  });

  /**
   * 랭킹 — 전투 · 도시화 · 컬렉션 (2026-11-20). 1~10위, `q`가 있으면 도시 이름 검색(그 도시의 진짜 등수로 열 줄까지), 내 줄도 함께.
   * 전투 랭킹은 하나다(2026-11-30 부대 통합 — 옛 `mode` 쿼리는 받아도 버린다). `/profile`과 같은 인증 수준(로그인한 유저면 누구나 조회).
   * 경로를 `/ranking/:board`로 안 둔 것은 `/ranking/collection`(컬렉션 화면용, 모양이 다르다)과 겹치지 않게다.
   */
  app.get('/ranking', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });

    const query = req.query as Record<string, string | undefined>;
    const board = query['board'];
    if (!RANK_BOARDS.includes(board as RankBoard)) return reply.code(400).send({ error: 'invalid board' });
    const out = await staleWhenBusy(`rank:${user.uid}:${board}:${query['q'] ?? ''}`, () => queryRanking(user.uid, board as RankBoard, query['q']));
    if (out === BUSY) return busyReply(reply);
    if (!out) return reply.code(404).send({ error: 'no profile' });
    return out;
  });

  /** 세 분야의 내 순위 · 점수 — 랭킹 메뉴 · 대자보의 위 판(2026-11-20). 전투는 두 모드 합 */
  app.get('/ranking/mine', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const ranks = await staleWhenBusy(`mine:${user.uid}`, () => queryMyRanks(user.uid));
    if (ranks === BUSY) return busyReply(reply);
    if (!ranks) return reply.code(404).send({ error: 'no profile' });
    return { ranks };
  });

  /**
   * 컬렉션 순위 — 1~10등과 내 순위를 한 번에(`queryCollectionRanking`, 2026-10-13). 컬렉션 화면의 상단 판
   * 「순위」와 [랭킹 보기] 팝업이 이 한 번으로 함께 찬다. 인증은 `/ranking`과 같다.
   */
  app.get('/ranking/collection', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    const out = await staleWhenBusy(`col:${user.uid}`, () => queryCollectionRanking(user.uid));
    if (out === BUSY) return busyReply(reply);
    if (!out) return reply.code(404).send({ error: 'no profile' });
    return out;
  });

  /**
   * 참가비 · 환불 · 아이템 소모 — **내부 전용**(서버 간 공유 비밀, 사용자 토큰이
   * 아니다). `packages/server`(Colyseus)의 `BattleRoom`이 방이 열리는 · 접히는 그 순간에
   * 직접 부른다(H3b). 요청 본문의 `size`(인원) · `action`만 쓰고 **`grain` 값은 아예
   * 받지 않는다** — 서버가 가진 프로필에서 다시 계산한다.
   */
  /**
   * 다가오는 점검 (2026-12-18, `maintenance.ts`) — 대전 서버가 10초마다 묻는다. 점검이 시작되면 그쪽이 열린 방을 닫고 양쪽에 참가비를
   * 돌려준다(`BattleRoom.closeForMaintenance`). 남은 ms로 준다(두 프로세스의 시계가 어긋나도 같은 순간을 본다).
   */
  app.get('/internal/maintenance', async (req, reply) => {
    if (!verifyInternalSecret(req.headers['x-internal-secret'] as string | undefined)) {
      return reply.code(401).send({ error: 'unauthorized' });
    }
    return { maintenance: maintenanceNotice(Date.now()) };
  });

  app.post('/internal/grain', async (req, reply) => {
    if (!verifyInternalSecret(req.headers['x-internal-secret'] as string | undefined)) {
      return reply.code(401).send({ error: 'unauthorized' });
    }
    // 군량은 나가는 부대의 인원수만큼(2026-11-30 부대 통합) — 대전 서버가 `size`를 싣는다
    const body = req.body as { uid?: string; size?: number; action?: GrainAction; officers?: OfficerId[]; war?: unknown };
    const size = typeof body.size === 'number' && Number.isInteger(body.size) && body.size > 0 ? body.size : null;
    if (!body.uid || size === null || !GRAIN_ACTIONS.includes(body.action as GrainAction)) return reply.code(400).send({ error: 'invalid body' });
    // **누가 나가는지**는 방이 명단을 낸 뒤에 싣는다 — 아이템을 그 장수들에게서 뺀다
    const officers = Array.isArray(body.officers) ? body.officers.filter((o) => typeof o === 'string') : [];

    try {
      let carried: Partial<Record<OfficerId, string>> = {};
      // 선전포고 방이면 참가비 기록을 같은 트랜잭션에서 — 빠질 때 세우고 돌려줄 때 닫는다(`warFees.ts`, 2026-12-18)
      const war = warSeatOf(body.war);
      const onWrite = !war ? undefined : body.action === 'refund' ? closeFee(war, 'refund') : markFee(war, body.uid, officers);
      const profile = await applyGrainAction(body.uid, size, body.action as GrainAction, { officers, onCarried: (c) => { carried = c; }, ...(onWrite ? { onWrite } : {}) });
      if (!profile) return reply.code(404).send({ error: 'not found' });
      // 실제로 빠진 것 — 온라인 방은 클라이언트 명단의 아이템을 안 믿고 이것만 판에 싣는다(2026-11-12)
      return { ok: true, carried };
    } catch (e) {
      return reply.code(409).send({ error: e instanceof Error ? e.message : 'conflict' });
    }
  });

  /**
   * AI 대전 결과 — 사람이 낸 의도만 받아 **같은 시드로 재생**해 검증한 뒤 보상을
   * 반영한다(§5-96). 사용자 토큰이다 — `PUT /profile`과 같은 인증. 무승부도 여기서
   * 반영한다(패배와 같은 보상, 2026-10-27).
   */
  app.post('/battle/ai-result', async (req, reply) => {
    const user = await verifyToken(req.headers.authorization);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    // 사람이 낸 의도만 받는다 — 시드 · 상대 · 명단 · 배치는 시작할 때 서버가 적어 둔 것이다(`aiBattle.ts`)
    const b = req.body as Partial<{ humanIntents: Intent[] }>;
    if (!Array.isArray(b.humanIntents)) return reply.code(400).send({ error: 'invalid body' });
    return sendAi(reply, await settleAiAction(user.uid, b.humanIntents));
  });

  /**
   * 선전포고의 방 열기 — **내부 전용** (2026-10-28, `war.ts`). 대전 서버(`BattleRoom`)가 수락된 선전포고의 방을 만들며 부른다.
   * 두 명단 · 배치를 서버의 계정에서 방이 열리는 시각으로 낸다 — 이 방은 클라이언트가 보낸 편성을 안 쓴다.
   */
  app.post('/internal/war/:id/open', async (req, reply) => {
    if (!verifyInternalSecret(req.headers['x-internal-secret'] as string | undefined)) {
      return reply.code(401).send({ error: 'unauthorized' });
    }
    return sendAi(reply, await openWarRoomAction((req.params as { id: string }).id));
  });

  /**
   * 온라인 대전 승/패 반영 — **내부 전용** (서버 간 공유 비밀, H3d).
   * `packages/server`(Colyseus)의 `BattleRoom`이 `room.battle.phase === 'finished'`가
   * 되는 그 순간, **자신이 이미 판정을 끝낸 상태**에서 각 진영의 결과를 직접 통보한다 —
   * `/battle/ai-result`처럼 재생해서 검증할 필요가 없다(Colyseus 자신이 판정
   * 주체였다). 무승부(`winner === null`, 실측 0.02%)도 여기로 온다 — 패배와 같은 보상이라
   * 고를 것이 없다(2026-10-27, 예전에는 택1 뒤 `/battle/draw-result`).
   */
  /**
   * 선전포고 판이 끝났다 — **내부 전용** (2026-12-18, `warFees.ts`). 정산 · 환불을 다 보낸 뒤 방이 부른다 — 자리를 비워 정산을 안 받은 진영의
   * 참가비 기록도 닫는다(안 닫으면 대전 서버가 다시 뜰 때 진 판의 참가비를 돌려준다).
   */
  app.post('/internal/war/:id/end', async (req, reply) => {
    if (!verifyInternalSecret(req.headers['x-internal-secret'] as string | undefined)) {
      return reply.code(401).send({ error: 'unauthorized' });
    }
    const id = (req.params as { id: string }).id;
    if (!warSeatOf({ id, side: 'P1' })) return reply.code(400).send({ error: 'invalid id' });
    return { closed: await endWarFees(id) };
  });

  /**
   * 사라진 선전포고 방의 참가비를 돌려준다 — **내부 전용** (2026-12-18 기획자). 대전 서버가 켤 때 그 시각(`before`)을 싣고 부른다 —
   * 그보다 먼저 선 열린 기록은 살아 있는 방이 없다(신호 없이 죽었다).
   */
  app.post('/internal/war/orphans', async (req, reply) => {
    if (!verifyInternalSecret(req.headers['x-internal-secret'] as string | undefined)) {
      return reply.code(401).send({ error: 'unauthorized' });
    }
    const before = (req.body as { before?: unknown } | null)?.before;
    if (typeof before !== 'number' || !Number.isFinite(before)) return reply.code(400).send({ error: 'invalid body' });
    return { refunded: await refundOrphans(Math.min(before, Date.now())) };
  });

  // ── 비무대 (2026-12-28, `arena.ts`) — 전부 대전 서버의 `ArenaRoom`이 부른다 ──
  app.get('/internal/arena/caps', async (req, reply) => {
    if (!verifyInternalSecret(req.headers['x-internal-secret'] as string | undefined)) return reply.code(401).send({ error: 'unauthorized' });
    return roomCaps();
  });
  app.post('/internal/arena/seat', async (req, reply) => {
    if (!verifyInternalSecret(req.headers['x-internal-secret'] as string | undefined)) return reply.code(401).send({ error: 'unauthorized' });
    const uid = (req.body as { uid?: unknown } | null)?.uid;
    if (typeof uid !== 'string') return reply.code(400).send({ error: 'invalid body' });
    if (maintenanceBlocks(reply)) return reply;
    return sendAi(reply, await arenaSeatAction(uid));
  });
  app.post('/internal/arena/start', async (req, reply) => {
    if (!verifyInternalSecret(req.headers['x-internal-secret'] as string | undefined)) return reply.code(401).send({ error: 'unauthorized' });
    const b = req.body as { match?: unknown; seats?: Record<'P1' | 'P2', ArenaStartSeat> } | null;
    const good = (s: ArenaStartSeat | undefined): boolean => typeof s?.uid === 'string' && Array.isArray(s.order) && s.order.every((o) => typeof o === 'string');
    if (typeof b?.match !== 'string' || !good(b.seats?.P1) || !good(b.seats?.P2)) return reply.code(400).send({ error: 'invalid body' });
    if (maintenanceBlocks(reply)) return reply;
    const r = await arenaStartAction(b.match, b.seats!);
    if (r.ok) return { entries: r.entries };
    return reply.code(409).send({ error: r.reason, side: r.side, ...(r.code ? { code: r.code } : {}), ...(r.params ? { params: r.params } : {}) });
  });
  // 영웅결집(`RallyRoom`) — 정산 · 환불은 비무대의 `end` · `orphans`를 그대로 쓴다
  app.post('/internal/rally/seat', async (req, reply) => {
    if (!verifyInternalSecret(req.headers['x-internal-secret'] as string | undefined)) return reply.code(401).send({ error: 'unauthorized' });
    const uid = (req.body as { uid?: unknown } | null)?.uid;
    if (typeof uid !== 'string') return reply.code(400).send({ error: 'invalid body' });
    if (maintenanceBlocks(reply)) return reply;
    return sendAi(reply, await rallySeatAction(uid));
  });
  app.post('/internal/rally/hero', async (req, reply) => {
    if (!verifyInternalSecret(req.headers['x-internal-secret'] as string | undefined)) return reply.code(401).send({ error: 'unauthorized' });
    const b = req.body as { uid?: unknown; officer?: unknown } | null;
    if (typeof b?.uid !== 'string' || typeof b.officer !== 'string') return reply.code(400).send({ error: 'invalid body' });
    return sendAi(reply, await rallyHeroAction(b.uid, b.officer as RallyStartSeat['officer']));
  });
  app.post('/internal/rally/start', async (req, reply) => {
    if (!verifyInternalSecret(req.headers['x-internal-secret'] as string | undefined)) return reply.code(401).send({ error: 'unauthorized' });
    const b = req.body as { match?: unknown; seats?: RallyStartSeat[] } | null;
    const good = Array.isArray(b?.seats) && b.seats.every((s) => [s?.uid, s?.officer, s?.piece].every((v) => typeof v === 'string'));
    if (typeof b?.match !== 'string' || !good) return reply.code(400).send({ error: 'invalid body' });
    if (maintenanceBlocks(reply)) return reply;
    const r = await rallyStartAction(b.match, b.seats!);
    if (r.ok) return { entries: r.entries };
    return reply.code(409).send({ error: r.reason, uid: r.uid, ...(r.code ? { code: r.code } : {}), ...(r.params ? { params: r.params } : {}) });
  });
  app.post('/internal/arena/end', async (req, reply) => {
    if (!verifyInternalSecret(req.headers['x-internal-secret'] as string | undefined)) return reply.code(401).send({ error: 'unauthorized' });
    const b = req.body as { match?: unknown; uid?: unknown; how?: unknown } | null;
    const how = (['win', 'lose', 'draw', 'void'] as const).find((h) => h === b?.how);
    if (typeof b?.match !== 'string' || typeof b.uid !== 'string' || !how) return reply.code(400).send({ error: 'invalid body' });
    return { merit: await arenaEndAction(b.match, b.uid, how) };
  });
  app.post('/internal/arena/orphans', async (req, reply) => {
    if (!verifyInternalSecret(req.headers['x-internal-secret'] as string | undefined)) return reply.code(401).send({ error: 'unauthorized' });
    const before = (req.body as { before?: unknown } | null)?.before;
    if (typeof before !== 'number' || !Number.isFinite(before)) return reply.code(400).send({ error: 'invalid body' });
    return { refunded: await refundArenaOrphans(Math.min(before, Date.now())) };
  });

  app.post('/internal/battle-result', async (req, reply) => {
    if (!verifyInternalSecret(req.headers['x-internal-secret'] as string | undefined)) {
      return reply.code(401).send({ error: 'unauthorized' });
    }
    const b = req.body as Partial<{
      uid: string; result: 'win' | 'draw' | 'lose'; seed: number;
      picks: RosterPick[]; kills: Record<string, number>; injuries: unknown[];
      power: { mine: number; theirs: number };
      opponentId: string | null; mySquad: string | null; theirSquad: string | null;
    }>;
    if (
      !b.uid || (b.result !== 'win' && b.result !== 'draw' && b.result !== 'lose')
      || typeof b.seed !== 'number' || !Array.isArray(b.picks) || !b.power
    ) {
      return reply.code(400).send({ error: 'invalid body' });
    }
    const outcome: BattleOutcome = {
      // 방에 붙어 사람과 둔 판(대기열 · 선전포고)은 야전이다 (2026-10-28)
      result: b.result, opponent: 'field', picks: b.picks,
      ...(b.kills ? { kills: b.kills } : {}),
      // 이 판에서 다친 장수와 원인 — 승패와 무관하다 (GDD §5.7, 2026-12-14). 서버 간 요청이라도 모양은 다시 만든다
      ...(Array.isArray(b.injuries) ? { injuries: injuryHitsOf(b.injuries) } : {}),
      power: b.power, at: Date.now(),
      opponentId: b.opponentId ?? null, mySquad: b.mySquad ?? null, theirSquad: b.theirSquad ?? null,
    };
    const war = warSeatOf((req.body as { war?: unknown }).war);
    const settled = await settleOutcome(b.uid, outcome, b.seed, war ? closeFee(war, 'result') : undefined);
    if (!settled.ok) return reply.code(settled.status).send({ error: settled.reason });
    return { rewards: settled.rewards };
  });
}

/** 판 결과의 부상 목록을 다시 만든다 — 모르는 장수 · 원인은 버린다 */
function injuryHitsOf(raw: readonly unknown[]): InjuryHit[] {
  const out: InjuryHit[] = [];
  for (const x of raw) {
    const r = x as { officer?: unknown; wounds?: unknown } | null;
    const wounds = parseWounds(r?.wounds);
    if (typeof r?.officer === 'string' && officerById.has(r.officer) && wounds) out.push({ officer: r.officer as OfficerId, wounds });
  }
  return out;
}
