/**
 * 야전 — 선전포고 (2026-10-28, GDD §8.8 단계 4 · 2026-12-01 부대 통합 4단계 ③에서 걸음을 줄였다 — 기획자)
 *
 * 야전은 **접속 중인 사람에게 선전포고를 거는 것**이다. [출정하기] → 지금 게임을 켜 두고 전투 중이 아닌 사람 중
 * **전투력이 가까운 다섯**(`fieldTargets`) → 하나를 골라 [예] → 상대가 [수락]하면 곧 전투. 한 장의 선전포고가 지나는 걸음:
 *
 * ```
 * sent       건 쪽이 [예] — 상대의 다음 접속 핑에 실려 간다(최대 PRESENCE_PING_MS)
 * delivered  상대 화면에 떴다
 * accepted   상대가 [수락] — 두 사람이 WAR_JOIN_MS 안에 대전 방(`BattleRoom`)에 들어온다
 * started    방이 열렸다 — 그다음은 온라인 대전 그대로(참가비 · 이탈 표 · 환불 · 정산)
 * declined · cancelled · expired   끝
 * ```
 *
 * - **건 쪽이 기다리는 것은 [예]부터 최대 2분**(`WAR_ANSWER_MS`) — 전해지기 전이든 뒤든 그 안에 수락이 없으면 `expired`.
 * - **두 사람 다 공격대로 선다** — 받는 쪽은 고르지 않고 [수락]만 누른다(그 순간의 공격대가 선다). 예전에는 받는 쪽이
 *   수비대로 [응전]하고 건 쪽이 그 부대를 보고 다시 [수락]했다(`replied` — 걸었다).
 * - **같은 상대에게는 마지막 선전포고가 끝난 뒤 5분**(`WAR_COOLDOWN_MS`) — 거절 · 시간 초과 · 취소뿐 아니라 판이 선 것도.
 *   목록에서는 그 사람을 흐리게 보인다(`FieldTarget.cooldownSec`).
 *
 * **만료는 저장하지 않고 읽을 때 낸다**(`warStatusAt`) — 시간으로 넘어가는 걸음을 누가 「적어 줘야」 하면 아무도 안 들르는
 * 선전포고가 영원히 열려 있다. 서버는 쓸 때만 그 결과를 적는다. meta는 시계를 안 읽는다 — 시각은 서버 시계를 받는다.
 *
 * **보여 주는 부대와 싸우는 부대가 같다** — 명단 · 배치는 클라이언트가 대지 않는다. 서버가 계정의 공격대에서
 * 낸다(`warSquadView` · `warEnlist`). 건 쪽은 남군(P1), 받는 쪽은 북군(P2)이다.
 */
import type { OfficerId, RosterEntry, Side, UnitId, Vec2 } from '@samchess/rules';
import { fightingAi } from './aiBattle.ts';
import { canStartMatch } from './match.ts';
import { rosterPower } from './power.ts';
import { toRosterEntries, validateRoster } from './roster.ts';
import { PRESENCE_PING_MS } from './siege.ts';
import { attackSquadOf, squadById, squadDeployment } from './squads.ts';
import { garrisonGate } from './garrison.ts';
import { healingBlocksSortie } from './city.ts';
import { sortieGate, sortieTutorialsDone } from './tutorial.ts';
import type { MetaResult, PlayerProfile } from './types.ts';

/** 건 쪽이 [예]를 누른 순간부터 상대의 [수락]까지 (기획자 2026-12-01) */
export const WAR_ANSWER_MS = 120_000;
/** [수락] 뒤 두 사람이 대전 방에 들어오기까지 — 안 오면 방이 접히고 참가비는 안 나간다 */
export const WAR_JOIN_MS = 30_000;
/** 같은 상대에게 다시 걸기까지 — 마지막 선전포고가 끝난 뒤부터 (기획자 확정 5분, 2026-12-01 판이 선 것도 센다) */
export const WAR_COOLDOWN_MS = 5 * 60_000;
/** 선전포고가 걸려 있는 동안 두 화면이 서버에 묻는 간격 */
export const WAR_POLL_MS = 5_000;
/** 야전 목록에 보이는 사람 수 — 전투력이 가까운 차례 */
export const FIELD_LIST_LIMIT = 5;

/** 값들의 관계가 규칙이다 — 회귀가 고정한다 */
export const WAR_INVARIANTS = [
  ['기다리는 동안 상대의 핑이 여러 번 온다(전해진다)', PRESENCE_PING_MS * 3 <= WAR_ANSWER_MS],
  ['기다리는 동안 두 화면이 여러 번 묻는다', WAR_POLL_MS * 3 <= WAR_ANSWER_MS],
  ['방에 들어오는 사이 두 화면이 수락을 알아챈다', WAR_POLL_MS * 2 <= WAR_JOIN_MS],
] as const;

export type WarStatus = 'sent' | 'delivered' | 'accepted' | 'started' | 'declined' | 'cancelled' | 'expired';

/** 아직 끝나지 않은 걸음 — 한 사람은 이런 선전포고를 **하나만** 걸고, **하나만** 받는다 */
export const isWarOpen = (s: WarStatus): boolean => s === 'sent' || s === 'delivered' || s === 'accepted';

/** 거절 · 취소 · 시간 초과로 끝났다 — 화면이 까닭을 적는다 */
export const isWarRefused = (s: WarStatus): boolean => s === 'declined' || s === 'cancelled' || s === 'expired';

/** 서로에게 보여 주는 부대 — 명단 · 전투력은 시각 없이(목록과 같은 눈금) */
export interface WarSquadView {
  squadId: string;
  squadName: string;
  power: number;
  entries: RosterEntry[];
}

/** 도시 — 이름이 공개 식별자다(랭킹 · 도시 목록과 같다) */
export interface WarCity {
  uid: string;
  cityName: string;
  cityLevel: number;
}

/** 선전포고 한 장 — 서버의 `wars` 표 한 줄 */
export interface WarRecord {
  id: string;
  attacker: WarCity;
  defender: WarCity;
  attackerSquad: WarSquadView;
  /** 받는 쪽이 [수락]한 순간의 공격대 — 수락 전에는 `null` */
  defenderSquad: WarSquadView | null;
  /** 적힌 걸음 — 시간으로 넘어간 것은 `warStatusAt`이 낸다. 옛 줄의 `replied`는 스키마가 `expired`로 옮겼다 */
  status: WarStatus;
  createdAt: number;
  deliveredAt: number | null;
  acceptedAt: number | null;
  endedAt: number | null;
}

/** 걸음을 내는 데 드는 것만 — 계정 삭제는 줄 전체를 안 읽는다 */
export type WarClock = Pick<WarRecord, 'status' | 'createdAt' | 'acceptedAt'>;

/** 시간 제한이 끝나는 순간 — 열린 걸음에만 뜻이 있다 */
const deadlineOf = (w: WarClock): number =>
  (w.status === 'accepted' ? (w.acceptedAt ?? w.createdAt) + WAR_JOIN_MS : w.createdAt + WAR_ANSWER_MS);

/** 지금의 걸음 — 적힌 걸음에 시간을 대 본다 */
export function warStatusAt(w: WarClock, nowMs: number): WarStatus {
  if (isWarOpen(w.status) && nowMs >= deadlineOf(w)) return 'expired';
  return w.status;
}

/** 지금 걸음이 끝나기까지(ms) — 시간 제한이 없는 걸음이면 `null` */
export function warRemainingMs(w: WarRecord, nowMs: number): number | null {
  return isWarOpen(warStatusAt(w, nowMs)) ? Math.max(0, deadlineOf(w) - nowMs) : null;
}

/** 끝난 시각 — 적힌 것이 없으면 시간 제한이 끝난 순간 */
export function warEndedAt(w: WarRecord, nowMs: number): number | null {
  if (w.endedAt !== null) return w.endedAt;
  return warStatusAt(w, nowMs) === 'expired' ? deadlineOf(w) : null;
}

/**
 * 같은 상대에게 다시 걸 수 있기까지 남은 초 — 그 상대에게 건 **마지막** 선전포고로 잰다. 없거나 지났으면 `null`.
 * 아직 열려 있는 것은 여기서 세지 않는다(`war.pending`이 막는다).
 */
export function warCooldownSec(last: WarRecord | null, nowMs: number): number | null {
  if (!last) return null;
  const ended = warEndedAt(last, nowMs);
  if (ended === null) return null;
  const left = ended + WAR_COOLDOWN_MS - nowMs;
  return left > 0 ? Math.ceil(left / 1000) : null;
}

/** 한 사람이 보는 선전포고 — 화면이 그리는 것 전부 */
export interface WarView {
  id: string;
  /** 내가 건 쪽인가 받은 쪽인가 */
  role: 'attacker' | 'defender';
  status: WarStatus;
  /** 지금 걸음이 끝나기까지(ms) — 절대시각이 아니라 남은 값(시계 어긋남, 전투 전선과 같은 규약) */
  remainingMs: number | null;
  attacker: WarCity;
  defender: WarCity;
  attackerSquad: WarSquadView;
  defenderSquad: WarSquadView | null;
}

export function viewWar(w: WarRecord, uid: string, nowMs: number): WarView {
  return {
    id: w.id, role: w.attacker.uid === uid ? 'attacker' : 'defender',
    status: warStatusAt(w, nowMs), remainingMs: warRemainingMs(w, nowMs),
    attacker: w.attacker, defender: w.defender, attackerSquad: w.attackerSquad, defenderSquad: w.defenderSquad,
  };
}

const no = (code: string, reason: string): MetaResult => ({ ok: false, code, reason });

/** 그 부대가 지금 성립하는가 — 성립하면 보여 줄 모양 */
export function warSquadView(profile: PlayerProfile, squadId: string): WarSquadView | null {
  const squad = squadById(profile, squadId);
  if (!squad || !validateRoster(profile, squad.picks, false).ok) return null;
  const entries = toRosterEntries(profile, squad.picks);
  return { squadId: squad.id, squadName: profile.cityName, power: rosterPower(entries), entries };
}

/** 그 사람의 공격대 — 야전에 서는 부대. 성립하지 않으면 `null` */
export function warAttackView(profile: PlayerProfile): WarSquadView | null {
  const squad = attackSquadOf(profile);
  return squad ? warSquadView(profile, squad.id) : null;
}

/**
 * 판에 서는 명단 — **방이 열리는 순간의 시각으로** 낸다(부상 · 태학 개량 · 컬렉션, AI 대전의 시작과 같다).
 * 배치는 그 진영의 프리셋, 어긋나면 `null`(기본 배치). 부대가 그새 성립하지 않으면 `null` — 방을 안 연다.
 */
export function warEnlist(profile: PlayerProfile, squadId: string, side: Side, nowMs: number): {
  entries: RosterEntry[]; squadName: string; power: number; deploy: { unit: UnitId; pos: Vec2 }[] | null;
} | null {
  const squad = squadById(profile, squadId);
  if (!squad || !validateRoster(profile, squad.picks, false).ok) return null;
  const entries = toRosterEntries(profile, squad.picks, nowMs);
  return { entries, squadName: profile.cityName, power: rosterPower(entries), deploy: squadDeployment(profile, squad, side) };
}

/** 출전할 수 있는 사람인가 — 걸 때 · 수락할 때 같은 것을 본다. 참가비(나가는 부대의 인원 `size`)는 방이 열릴 때 낸다 */
export function warReadyGate(profile: PlayerProfile, size: number, officers: readonly string[] = [], nowMs?: number): MetaResult {
  const gate = sortieGate(profile);
  if (!gate.ok) return gate;
  // 입원한 장수가 있는 공격대는 못 건다(2026-12-14 기획자) — 시각을 받은 자리(서버의 선전포고)만 본다
  if (nowMs !== undefined) {
    const healing = healingBlocksSortie(profile, officers, nowMs);
    if (!healing.ok) return healing;
  }
  if (fightingAi(profile)) return no('ai.inProgress', '끝나지 않은 AI 대전이 있습니다');
  const grain = canStartMatch(profile, size, officers);
  if (!grain.ok) return { ...grain, code: 'war.noGrain' };
  return { ok: true };
}

/**
 * 받은 쪽이 **응전할 수 있는 사람인가** (2026-12-08 기획자) — 출정 목록 · 선전포고 · 응전 셋이 같은 것을 본다.
 * 출정의 문(`warReadyGate`)과 다른 것은 하나 — **도적떼가 출몰만 했으면 막지 않는다.** 그때 응전할지는 받은 사람이 고른다
 * (화면이 「도적떼를 두고 응전하시겠습니까?」를 한 번 더 묻는다). 도적떼와 **싸우는 중**이면 막는다.
 * `size`는 받은 쪽 공격대의 인원(참가비).
 */
export function warAnswerGate(profile: PlayerProfile, size: number, officers: readonly string[] = []): MetaResult {
  if (!sortieTutorialsDone(profile)) return no('tutorial.required', '전투 기초 튜토리얼을 먼저 마치셔야 합니다');
  const garrison = garrisonGate(profile);
  if (!garrison.ok) return garrison;
  if (profile.raid?.status === 'fighting') return no('raid.fighting', '도적떼와 싸우는 중입니다');
  if (fightingAi(profile)) return no('ai.inProgress', '끝나지 않은 AI 대전이 있습니다');
  const grain = canStartMatch(profile, size, officers);
  if (!grain.ok) return { ...grain, code: 'war.noGrain' };
  return { ok: true };
}

/** 선전포고를 걸 수 있는가 — 서버가 그 순간의 값을 모아 부른다 */
export interface DeclareFacts {
  attacker: PlayerProfile;
  /** 거는 쪽 부대(공격대)의 인원 — 참가비를 본다 */
  size: number;
  /** 나가는 장수 — 참가비의 컬렉션 감면(`squadGrainCost`)을 잰다 */
  officers?: readonly string[];
  /** 상대가 지금 접속 중인가 · 전투 중인가(핑이 실어 온 값) */
  defenderOnline: boolean;
  defenderBusy: boolean;
  /** 상대의 공격대가 성립하는가 — 아니면 수락해도 설 부대가 없다 */
  defenderHasSquad: boolean;
  /** 상대가 지금 응전할 수 있는가(`warAnswerGate`) — 못 하면 걸지 못한다(2026-12-08 기획자) */
  defenderReady: boolean;
  /** 내가 건 · 상대가 받은 열린 선전포고가 있는가 */
  attackerOpen: boolean;
  defenderOpen: boolean;
  /** 이 상대에게 다시 걸 수 있기까지 남은 초(`warCooldownSec`) */
  cooldownSec: number | null;
  /** 지금 시각(서버 시계) — 입원한 장수를 본다(`healingBlocksSortie`) */
  nowMs?: number;
}

/**
 * 걸 수 있는가. **도시 레벨은 보지 않는다**(2026-12-01) — 그것은 공성전(남의 성을 치는 판)의 규칙이고, 야전은 전투력이 가까운 사람을 고른다.
 */
export function declareGate(f: DeclareFacts): MetaResult {
  if (!f.defenderOnline) return no('war.offline', '그 도시는 방금 접속을 끊었습니다');
  if (f.defenderBusy) return no('war.busy', '그 도시는 지금 전투 중입니다');
  if (!f.defenderHasSquad) return no('war.noFoeSquad', '그 도시는 지금 공격대가 없습니다');
  if (!f.defenderReady) return no('war.foeUnready', '그 도시는 지금 응전할 수 없습니다');
  if (f.attackerOpen) return no('war.pending', '걸어 두신 선전포고가 이미 있습니다');
  if (f.defenderOpen) return no('war.engaged', '그 도시는 다른 선전포고를 받고 있습니다');
  if (f.cooldownSec !== null) {
    return { ok: false, code: 'war.cooldown', reason: '같은 도시에는 잠시 뒤 다시 거실 수 있습니다', params: { sec: f.cooldownSec } };
  }
  return warReadyGate(f.attacker, f.size, f.officers ?? [], f.nowMs);
}

// ── 야전 목록 ──────────────────────────────────────────────────

/** 목록의 한 줄 — 도시 이름 · 부대 인원 · 전투력 · 야전 승수 · 승률 · King 장수 */
export interface FieldTarget {
  uid: string;
  cityName: string;
  /** 공격대 인원(3 ~ 5) */
  size: number;
  power: number;
  /** 야전 전적 — 판 수 · 승수. 승률은 화면이 `wins / plays`(판이 없으면 「—」) */
  plays: number;
  wins: number;
  /** 공격대의 King 장수 — 미니 아이콘 */
  king: OfficerId;
  /** 공격대 명단 — 선전포고 전에 보여 준다(장수 · 기물 · 레벨, 2026-12-06 기획자). 시각 없이(목록 전투력과 같은 눈금) */
  entries: RosterEntry[];
  /** 내가 최근에 건 상대면 다시 걸 수 있기까지 남은 초 — 화면은 흐리게(누를 수 없게) 보인다 */
  cooldownSec: number | null;
}

/** 목록 후보 — 서버가 「접속 중 · 전투 중 아님 · 열린 선전포고 없음 · 내가 아님」으로 거른 사람들 */
export interface FieldCandidate {
  uid: string;
  profile: PlayerProfile;
  /** 내가 이 사람에게 건 마지막 선전포고 */
  lastWar: WarRecord | null;
}

/**
 * **야전 목록** — 공격대가 성립하는 사람 중 **내 전투력에 가까운 차례로** 다섯(`FIELD_LIST_LIMIT`). 쿨다운 중인 사람도
 * 빼지 않고 흐리게 싣는다(기획자 — 새로 고쳐도 그대로 흐리다). 같은 거리면 도시 이름 차례(결정적).
 */
export function fieldTargets(myPower: number, cands: readonly FieldCandidate[], nowMs: number): FieldTarget[] {
  const rows: FieldTarget[] = [];
  for (const c of cands) {
    const squad = attackSquadOf(c.profile);
    const view = squad ? warSquadView(c.profile, squad.id) : null;
    if (!squad || !view) continue;
    const king = squad.picks.find((p) => p.piece === 'King');
    if (!king) continue;
    const field = c.profile.record['field'];
    rows.push({
      uid: c.uid, cityName: c.profile.cityName, size: squad.picks.length, power: view.power,
      plays: field?.plays ?? 0, wins: field?.wins ?? 0, king: king.officer, entries: view.entries,
      cooldownSec: warCooldownSec(c.lastWar, nowMs),
    });
  }
  return rows
    .sort((a, b) => Math.abs(a.power - myPower) - Math.abs(b.power - myPower) || a.cityName.localeCompare(b.cityName))
    .slice(0, FIELD_LIST_LIMIT);
}
