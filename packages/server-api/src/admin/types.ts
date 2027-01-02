/**
 * 관리자 API의 응답 모양 — **관리자 화면(SamChessAdmin)이 `import type`으로 직접 읽는 계약이다** (2026-10-20).
 *
 * 화면은 별도 저장소라 예전에는 이 모양을 손으로 옮겨 적었고, 조용히 낡았다(`marketTaken` · `squadSeq`가 빠져 있었다).
 * 이제 여기를 고치면 화면의 `npm run typecheck`가 바로 깨진다.
 *
 * **이 파일은 타입만 둔다** — 값을 들이면(`pg` · `process.env` …) 브라우저 쪽 타입 검사에 서버 코드가 딸려 간다.
 * `@samchess/*`에서 가져오는 것도 전부 `import type`이다.
 *
 * **화면이 실행 중에 써야 하는 상수**(정지 「영구」 · 우편 기한 · 우편 언어 …)는 값이 아니라 **리터럴 타입**으로 내보낸다 —
 * 화면이 같은 값을 적고 `satisfies`로 이 타입에 묶어, 본체가 값을 바꾸면 화면의 typecheck가 깨진다(2026-10-22).
 * 리터럴이 될 수 없는 값(엑셀에서 오는 분 · 계정마다 다른 마감)은 응답에 **시각으로** 싣는다(`UserDetail.autoResolveAt`).
 */
import type { DisputeVerdict, EraNo, EraRoster, Given, RefundCheck, Taken, PackId, PassReward, PayProviderId, ProductKind } from '@samchess/meta';
import type {
  BUILDINGS, CITY_LEVELS, COLLECTIONS, ECONOMY, EQUIPMENT, MARKET_ITEMS, OFFICERS, SEASON_ITEMS, TACTIC_UPGRADES, TACTICS, UNIQUE_SKILLS,
  SkinId,
} from '@samchess/data';
import type { FieldRoomPlace } from '@samchess/meta';
import type { BattleMode, BattlePhase, OfficerId } from '@samchess/rules';
import type {
  ADJUST_BATCH_MAX, AI_BATTLES_MAX, DELETE_BATCH_MAX, Adjustment, AdminPermission, UpgradeCheck, AdminPlayStatus, AdminRole, BAN_DAYS_MAX, CITY_NAME_MAX, CS_BAN_DAYS_MAX, CarriedBattle, CsCheck, CsLimitKind, CsUsage, DefenseResult, FAN_OFFICER_SEATS, MAIL_LANGS,
  LiveRoomSeat, MAIL_LIMITS, MAIL_TTL_DAYS, Mail, MailDraft, MailLang, MailReward, MailText, PlayerProfile, Resolution,
  ProcessHealth, ServiceId, TrafficRecent, TrafficWindow,
} from '@samchess/meta';

export type {
  Adjustment, AdminPermission, AdminPlayStatus, AdminRole, BattleMode, CarriedBattle, DefenseResult, CsLimitKind, CsUsage, Mail, MailDraft, MailLang, MailReward, MailText, PlayerProfile,
  Resolution,
};
// 이상 징후의 이름표 — 화면이 `Record<…>`로 묶는다(2026-11-12)
export type { InvariantCode, LedgerGroup } from '@samchess/meta';
// 결제 — 상품 종류 · 결제사 이름표(2026-12-20, meta `payment.ts`). 화면이 `Record<ProductKind, …>`로 묶는다
export type { PayProviderId, ProductKind } from '@samchess/meta';

/** 한 번에 걸 수 있는 가장 긴 정지(일) = 화면의 「영구」 — 리터럴 `36500` */
export type BanDaysMax = typeof BAN_DAYS_MAX;
/** CS가 걸 수 있는 가장 긴 정지(일) — 이보다 길면 `ban.long` */
export type CsBanDaysMax = typeof CS_BAN_DAYS_MAX;
/** 일괄 지급 한 번의 줄 수 상한 — 리터럴 `50`(2026-11-13). 화면이 같은 값을 적고 `satisfies`로 묶는다 */
export type AdjustBatchMax = typeof ADJUST_BATCH_MAX;
/** 시험 계정 일괄 삭제 한 번의 계정 수 상한 — 리터럴 `200`(2026-11-23). 화면이 이 크기로 나눠 보낸다 */
export type DeleteBatchMax = typeof DELETE_BATCH_MAX;
/** AI 대전 결과 등록 한 번에 칸(승 · 무 · 패)마다 적을 수 있는 판 수 — 리터럴 `100`(2026-11-23). 화면이 `satisfies`로 묶는다 */
export type AiBattlesMax = typeof AI_BATTLES_MAX;
/** 도시 이름 최대 길이 — 게임의 이름 변경과 같은 값(리터럴 `12`) */
export type CityNameMax = typeof CITY_NAME_MAX;
/**
 * 팬 장수를 신청할 수 있는 앞선 사람 수 — 리터럴 `100` (2026-11-12, meta `milestone.ts`). 260명 달성의 순번(`PlayerProfile.milestones`)이
 * 이 안이면 신청 자격이다. 화면이 같은 값을 적고 `satisfies`로 묶는다
 */
export type FanOfficerSeats = typeof FAN_OFFICER_SEATS;

/**
 * 감사 로그 `action`의 전부 — 쓰는 길 다섯(조정 · 정리 / 정지 · 해제 / 우편 보내기 / 우편 회수 / 도시 이름)이 적는 이름이다.
 * 서버의 `insertAudit()`이 이 타입만 받으므로 새 이름을 적으려면 여기가 먼저 늘고, 화면의 `Record<AdminAuditAction, …>`가 깨진다.
 * 조정 · 정리는 `Adjustment` · `Resolution`의 `kind`에서 나오므로 그 종류가 늘어도 함께 는다.
 */
export type AdminAuditAction =
  | `adjust.${Adjustment['kind']}`
  /** 일괄 지급(2026-11-13) — `params: { adjustments: Adjustment[] }`, 주는 쪽만 */
  | 'adjust.batch'
  | `resolve.${Resolution['kind']}`
  | 'ban' | 'unban'
  | 'mail.send' | 'mail.revoke'
  | 'city.rename'
  /** 환불(2027-01-02) — `params: { orderId, product, currency, amount, mode: 'unused' | 'exception', cause? }`(`amount`는 낸 값). 결제사가 거절하면 곧 되돌아간다(주문의 기록에 `refused`) */
  | 'pay.refund'
  /** 결제 막힘 풀기 — `params: { disputes, disputeId? }`(더 세지 않게 한 지불 거절 수) */
  | 'pay.unblock'
  /** 지불 거절 판정 — `params: { orderId, disputeId, verdict, gold }`(`gold`는 되돌린 빚) */
  | 'pay.judge'
  /** 빚 남기기 — `params: { orderId, disputeId, gold }` */
  | 'pay.debt'
  | 'anomaly.resolve'
  | 'account.delete'
  /** 입장 문턱(2026-12-18) — `params: { cap }`, `before` · `after`는 `{ cap }`. 계정에 안 붙는다(`target_uid` 없음) */
  | 'system.seatCap'
  /** 중원의 최대 방 수(2026-12-28) — `params: { place, cap }`, `before` · `after`는 `{ cap }`. 계정에 안 붙는다 */
  | 'system.roomCap'
  /** 점검 예약(2026-12-18) — `params: { id, startAt, endAt }`(ISO), `after`도 같다. 계정에 안 붙는다 */
  | 'system.maintenance'
  /** 점검 예약 취소(시작 전만) — `params: { id }`, `before`는 `{ startAt, endAt }` */
  | 'system.maintenanceCancel';

/** 거르기의 묶음 — 서버가 `adjust`를 `adjust.*`로 넓힌다 */
export type AdminAuditActionGroup = AdminAuditAction extends infer A ? (A extends `${infer G}.${string}` ? G : never) : never;

/** 감사 로그의 자격 — 역할 둘에 `self`(게임 안에서 본인이 지운 계정, 2027-01-02. 그 줄의 `adminEmail`은 `(본인)`) */
export type AuditRole = AdminRole | 'self';

/** 관리자 API를 부른 사람 — 역할은 `admin` · `cs`(2026-10-21c) */
export interface AdminUser {
  uid: string;
  email: string;
  role: AdminRole;
}

/**
 * `GET /admin/me` — 화면은 `permissions`로 단추를 감추거나 잠근다(**막는 것은 서버다**).
 * `cs`는 주는 양에 상한이 걸리는 역할일 때만 — 한 번 상한 · 하루 상한 · 오늘(UTC) 이미 준 양(지급 + 우편 보상).
 */
export interface AdminMe extends AdminUser {
  permissions: AdminPermission[];
  cs: { once: CsUsage; daily: CsUsage; used: CsUsage; banDaysMax: CsBanDaysMax } | null;
}

/**
 * 역할로 막힌 403 — 역할 자체가 없는 `forbidden`과 다르다(세션은 그대로, 「이 일은 관리자에게」).
 * `message`는 서버가 지은 사람 말이다(화면은 그대로 띄운다).
 */
export interface RoleForbiddenError {
  error: 'role_forbidden';
  need: AdminPermission;
  message: string;
}

/** CS 상한을 넘은 403 — `scope`가 `once`면 한 번 상한, `daily`면 오늘 합계. `used`는 이번 것을 뺀 오늘 양 */
export type CsLimitError = { error: 'cs_limit' } & Omit<Extract<CsCheck, { ok: false }>, 'ok'>;

/** `GET /admin/stats` */
export interface Stats {
  accounts: number;
  testAccounts: number;
  profiles: number;
  signups7d: number;
  active24h: number;
  active7d: number;
  /** 시험 계정을 뺀 합 */
  totals: { gold: number; grain: number; materials: number };
  /** 열린 이상 징후 — 시험 계정 제외(2026-11-12) */
  openAnomalies: number;
}

/**
 * `GET /admin/stats/trend?days=30`(7 ~ 90) — 시험 계정 제외, 하루는 UTC. 대전 수와 그날 대전한 계정 수는 대전 이력(계정당 최근 200판)에서,
 * **일별 접속자(`actives`)는 게임 API의 접속 기록(`daily_active`, 2026-10-22~)**에서 센다.
 */
export interface Trend {
  /**
   * 오래된 날부터, 빈 날도 0으로. `actives` = 그날 게임 API가 그 계정을 한 번이라도 읽은 계정 수.
   * `siege` · `field` = 공성전 · 야전(2026-10-28 — 예전 `ai` · `online`. **순수 AI 대전은 이제 이력에 안 남아 안 센다**)
   */
  days: { day: string; signups: number; battles: number; siege: number; field: number; players: number; actives: number }[];
  /** 접속 기록이 시작된 날(`YYYY-MM-DD`, 시험 계정 포함 가장 이른 줄) — 그 전 날의 `actives` 0은 「없었다」가 아니라 「안 적었다」다. 아직 없으면 `null` */
  activeSince: string | null;
  /** 지금의 도시 레벨 분포 */
  levels: { level: number; count: number }[];
  /** 마지막 로그인이 — 하루 안 · 1~7일 · 7~30일 · 30일 넘게 · 한 번도 없음 */
  lastSignIn: { today: number; week: number; month: number; older: number; never: number };
}

/** `GET /admin/users` 의 `rows[]` */
export interface UserRow {
  uid: string;
  email: string | null;
  createdAt: string;
  lastSignInAt: string | null;
  bannedUntil: string | null;
  isTest: boolean;
  /** 아직 도시를 안 만들었으면(가입만 했으면) `null` */
  cityName: string | null;
  cityLevel: number | null;
  gold: number | null;
  updatedAt: string | null;
}

/** `GET /admin/users` 의 쿼리 문자열 — 전부 생략할 수 있다(최근 가입 순 50명) */
export interface UsersQuery {
  /** 이메일 · 도시 이름 일부, 또는 uid */
  q?: string;
  /** `1`이면 시험 계정(@samchess.test)도 */
  test?: '1';
  /** `banned` 지금 정지 중 · `noCity` 도시를 안 만듦 · `dormant` 30일 넘게 로그인 안 함 */
  filter?: 'banned' | 'noCity' | 'dormant';
  /** 기본 `created` — 값이 없는 줄(도시 없음 · 로그인 없음)은 방향과 상관없이 뒤로 */
  sort?: 'created' | 'lastSignIn' | 'updated' | 'level' | 'gold';
  /** 기본 `desc` */
  dir?: 'asc' | 'desc';
  /** 기본 50, 최대 200 */
  limit?: number;
  offset?: number;
}

/** `GET /admin/users` */
export interface UsersResponse {
  rows: UserRow[];
  /** 거른 전체 수 — 쪽 나누기용 */
  total: number;
}

/** `GET /admin/users/:uid` */
export interface UserDetail {
  uid: string;
  email: string | null;
  createdAt: string;
  lastSignInAt: string | null;
  bannedUntil: string | null;
  /** 지금 정지 중일 때만 — 관리자가 적은 사유(`app_metadata.ban.reason`) */
  banReason: string | null;
  isTest: boolean;
  profileUpdatedAt: string | null;
  /** 서버 시계로 정산한 값. 도시를 안 만들었으면 `null` */
  profile: PlayerProfile | null;
  /**
   * 지금 부상인 장수 — 서버가 `isInjured`로 가른 것. `roster`의 `injuredAt`은 나은 뒤에도 잠시 남아 있어(`syncCity`가
   * 늦게 지운다) 필드만 보면 틀린다. 화면이 회복 규칙을 다시 짓지 않게 여기서 준다.
   * `healsAt`은 **병원에서 치료 중일 때만** 있다 — 부상은 저절로 안 낫는다(2026-12-14). `penalty`는 원인 표가 낸 깎는 양.
   */
  injuries: { officer: string; healsAt: number | null; healing: boolean; penalty: { might: number; intellect: number; leadership: number } }[];
  /**
   * 손대지 않으면 서버가 저절로 정산하는 시각(ms) — 정리 경고의 「그냥 두면 ○시에 같은 처리가 된다」. 정산과 같은 함수가 낸다
   * (`aiAbandonAt` · `raidAutoSurrenderAt`). 화면이 「60분 · 10분」을 다시 적지 않게 — 도적떼 응전 시간은 엑셀 값에 컬렉션이
   * 더해져 계정마다 다르고, 분은 엑셀에서 와서 리터럴 타입이 될 수 없다. 그 상태가 아니면 `null`.
   */
  autoResolveAt: { aiBattle: number | null; raid: number | null };
  /**
   * 궁궐 정원(풀 상한) — 게임과 같은 함수(`poolCap`)가 낸다(2026-11-24). **궁궐이 가득 차면 새 장수 카드를 못 준다**(장수 보관함이 없어졌다 —
   * 본체 `addCard`가 거절한다). 화면이 「빈자리 = 정원 − 풀」로 지급 표를 미리 막는다. 도시를 안 만들었으면 `null`
   */
  poolCap: number | null;
  /**
   * 진행 상태 — 출정 막힘 · 튜토리얼 · 수비군(2026-10-31). 게임과 같은 함수(`sortieGate` …)가 낸 값이라 화면이 규칙을 다시 짓지 않는다.
   * 도시를 안 만들었으면 `null`
   */
  play: AdminPlayStatus | null;
  /**
   * 공성전 상대로 서는 수비군 스냅샷(`defenses` 표) — 계정을 쓸 때마다 서버가 맞춘다. 계정마다 한 줄(2026-12-01 — 그 전에는 모드마다),
   * 수비군이 서지 않으면 빈 배열. `power`는 공성전 목록 · 매칭이 쓰는 값이다
   */
  defenseSnapshots: { squadName: string; power: number; updatedAt: string }[];
  /**
   * 수성에 성공한 판(2026-11-20 부대 전적 — 2026-11-30 부대 통합 전에는 모드마다 `heldByMode`). **게임 병영의 「막은 판」과 같은 함수**(`defenseSummary`)가 낸 수다.
   * 전적은 장수가 아니라 부대로 본다 — 공격은 공격대의 `Squad.record`(전 · 승 · 무 · 패 · 격파), 수비는 이 수 하나.
   * 수성전은 AI가 두므로 수비대의 `record`에는 안 쌓이고 방어 기록(`defense_log`)에서 센다
   */
  held: number;
  /**
   * 누적 승리 — 증축 조건이 읽는 값(meta `battleWinsOf`, 2026-11-23). 공성전 · 야전 · **AI 대전**의 승리이고 전적(`record`)과 다르다 —
   * AI 대전은 전적에 안 세므로. 관리자의 AI 대전 결과 등록(조정 `aiBattles`)이 이 값을 올린다. 도시가 없으면 `0`
   */
  battleWins: number;
  /**
   * 누적 결제(2026-11-13 틀 · 2026-12-20 채움) — 결제 주문 표(`payment_orders`)에서 `readUser()` 한 곳이 낸다.
   * `null`은 **주문 표가 아직 없는 DB**(운영에서 `db:migrate:prod` 전)일 때뿐이다 — 화면은 그때 「연동 전」을 띄운다.
   */
  payments: AdminPayments | null;
  /**
   * 녹봉 · 개간기 · 스타트업 패키지(2026-12-20, 수익 모델 ④⑤ — 본체 meta `stipend.ts`). 게임과 같은 함수가 낸 값이라 화면이 「14일 · 30일」을 다시 적지 않는다.
   * 도시를 안 만들었으면 `null`
   */
  stipend: AdminStipendStatus | null;
  /** 시즌 패스 「출정록」(2026-12-26, 본체 meta `pass.ts`) — 도시를 안 만들었으면 `null` */
  pass: AdminPassStatus | null;
  /**
   * 도시 — 증축 조건 · 건물을 짓는 도시 레벨(2026-11-13, 「도시」 탭 — 남은 건설 기회는 2026-11-23에 없어졌다). 게임과 같은 함수(`upgradeChecklist`)가
   * 낸 값이라 화면이 규칙을 다시 짓지 않는다. 도시를 안 만들었으면 `null`
   */
  city: AdminCityStatus | null;
}

/** `UserDetail.stipend` — 시각은 전부 ms */
export interface AdminStipendStatus {
  /** 농지가 왜 그 속도인가 — `reclaim` 개간기 · `stipend` 녹봉 · `idle` 휴면 도시(농지 시간당 1 · 태학 · 대장간 · 병원이 새 일을 못 한다, 2026-12-28) */
  farmMode: 'reclaim' | 'stipend' | 'idle';
  /** 지금 시간당 군량(게임의 `grainPerHour`) · 농지가 제대로 돌 때의 값(`farmRate`) */
  grainPerHour: number;
  farmRate: number;
  /** 가입 시각(첫 정산이 찍는다) · 개간기 끝 — 아직 안 찍혔으면 `null` */
  joinedAt: number | null;
  reclaimEndsAt: number | null;
  /** 녹봉 끝 시각(한 번도 안 샀으면 `null`) · 남은 날 · 산 30일권 수 · 매일 금화를 마지막으로 받은 날(UTC) */
  until: number | null;
  daysLeft: number;
  passes: number;
  goldDay: string | null;
  /** 매월 채움을 한 달(UTC `YYYY-MM`) */
  refillMonth: string | null;
  /** 산 스타트업 패키지(묶음 id → 산 시각, 2026-12-27) */
  packs: Partial<Record<PackId, number>>;
}

/** `UserDetail.pass` — 게임과 같은 함수가 낸 값 */
export interface AdminPassStatus {
  /** 계정에 적힌 시즌 — 한 번도 안 뛰었으면 `null`. `open`은 그 시즌이 지금 열려 있는가(닫혔으면 안 받은 칸은 사라졌다) */
  season: string | null;
  open: boolean;
  points: number;
  /** 점수가 닿은 칸 수(0 ~ 20) · 받은 칸 번호 */
  reached: number;
  free: number[];
  paid: number[];
  /** 패스를 산 시각 — 안 샀으면 `null` */
  boughtAt: number | null;
  /** 오늘(UTC) 전투로 얻은 점수 · 하루 상한 */
  dayPoints: number;
  dailyCap: number;
  /** 연 의상의 벌 수 */
  outfits: number;
}

export type { EraNo, PassReward } from '@samchess/meta';
export type { SkinId } from '@samchess/data';

/** `GET /admin/season` — 읽기 전용(권한 `view`). 시즌 표는 코드 상수라 화면에서 고치는 것이 없다 */
export interface AdminSeasonResponse {
  now: number;
  /** 지금 열린 시즌 — 쉼이면 `null` */
  current: AdminSeason | null;
  /** 앞으로 열릴 시즌 — 가까운 것부터 셋 */
  upcoming: AdminSeason[];
  /** 개발용으로 옮긴 시즌이 있는가(`SAMCHESS_DEV_SEASON`) */
  test: boolean;
}
export interface AdminSeason {
  id: string;
  skin: SkinId;
  /** 시대 1 ~ 7 — 컬렉션의 시대와 같다 */
  era: EraNo;
  openAt: number;
  /** 닫히는 시각 — 이 순간부터 닫혔다 */
  closeAt: number;
  days: number;
  roster: EraRoster;
  /** 끝 칸(유료 20)의 장수 */
  finale: OfficerId;
  /** 그 시즌의 아이템 넷(id) — 1 → 4단. 화면이 갈래로 찾지 않는다(월드컵 해의 스포츠는 앞 둘이 다르다) */
  items: readonly string[];
  /** 칸 1 ~ 20 — 닿는 점수 · 무료 · 유료 */
  slots: { points: number; free: PassReward; paid: PassReward }[];
}

/** `UserDetail.city` */
export interface AdminCityStatus {
  /** 다음 레벨로 가는 조건 — 진짜 최대면 `null`. `checks`의 `kind`는 `emperor` · `officers` · `topOfficers` · `wins` · `materials` */
  upgrade: { from: number; to: number; checks: UpgradeCheck[] } | null;
  /** 건물을 짓거나 올릴 수 있는 도시 레벨(`BUILD_CITY_LEVEL`) — 그 아래에서는 관리자도 건물을 못 바꾼다 */
  buildCityLevel: number;
}

/**
 * 한 계정의 누적 결제 — 결제가 **확정되어 금화가 들어간** 주문만, 환불은 뺀다. 금액은 전부 **정수 최소 단위**(센트).
 *
 * **환산 통화는 AUD(정산 통화)이고 결제 시점에 고정한다** (2026-11-13 기획자 확정 · 2026-12-20 결정 22 — 그전 KRW) — 주문마다 결제가 확정되는 순간
 * 결제사가 우리 계좌 통화로 바꾼 금액(Stripe 잔액 거래의 `amount`, 수수료 전)을 함께 적어 두고 그 합을 낸다. 볼 때 오늘 환율로 바꾸지 않는다 —
 * 같은 계정의 숫자가 날마다 흔들리고 매출 · 환불 계산과 어긋난다.
 */
export interface AdminPayments {
  /**
   * AUD 환산 합(센트) — 결제 시점에 적어 둔 주문별 AUD 금액의 합, 환불 뺌. **시험 결제(가짜 결제사 · 시험 키)는 합 · 건수 · 마지막 결제에서 뺀다**(2026-12-20).
   * 결제사가 AUD 금액을 아직 안 준 주문은 합에서 빠진다(`byCurrency`에는 보인다)
   */
  aud: number;
  /** 원래 통화별 합 — `currency`는 ISO 4217(`KRW` · `USD` · `AUD` …), `amount`는 그 통화의 최소 단위 */
  byCurrency: { currency: string; amount: number }[];
  /** 확정된 결제 건수(환불된 것 빼고) */
  count: number;
  /** 마지막 결제 시각 — 없으면 `null` */
  lastAt: string | null;
  /** 환불된 AUD 환산 합(센트) — `aud`에서 이미 뺀 값 */
  refundedAud: number;
  /** 시험 결제로 확정된 건수 — 합에서 뺀 것(개발 DB는 전부 이것이다) */
  testCount: number;
  /** 결제 내역 — 최근 50건(「과금」 탭의 표). 확정 · 환불 · 실패 · 아직 결제 안 한 주문을 다 싣는다 */
  recent: AdminPaymentRow[];
}

/** 결제 주문 한 줄 — 「과금」 탭의 표(2026-11-13 틀 · 2026-12-20 `payment_orders` 한 줄) */
export interface AdminPaymentRow {
  /** 우리 주문 번호 */
  orderId: string;
  /** 주문을 만든 시각 · 결제가 확정된 시각(아직이면 `null`) */
  createdAt: string;
  paidAt: string | null;
  /** 상품 id(meta `PRODUCTS` — `gold130` …) · 그 주문이 준(줄) 금화 */
  pack: string;
  gold: number;
  /** 상품 종류 — `gold` · `stipend` · `starter` · `pass` · `skin`(`starter`는 스타트업 패키지 셋, 2026-12-27) */
  kind: ProductKind;
  /** 원래 통화(ISO 4217)와 그 최소 단위 금액 */
  currency: string;
  amount: number;
  /** 결제 시점에 고정한 AUD 금액(센트) — 확정 전이거나 결제사가 아직 안 줬으면 `null` */
  aud: number | null;
  /** 그 결제의 환율(원래 통화 1 = AUD 몇) — 결제사의 잔액 거래 값. AUD 결제 · 아직 모름이면 `null` */
  fxRate: number | null;
  /** 결제사(`fake` 가짜 · `stripe` Stripe Checkout, 2026-12-20)와 그쪽 증표(Stripe면 Checkout 세션 id `cs_…`) */
  provider: PayProviderId;
  providerTxId: string | null;
  /**
   * 상태 — `paid`(결제됨 · 지급 전)는 DB에 머무는 상태가 아니다(지급과 확인이 한 트랜잭션). 지금은 아무도 안 낸다 —
   * Stripe는 결제창을 만들 때 증표가 달려 「증표가 있다」로 결제됨을 가를 수 없어서다. 지급 전에 멈춘 주문은 `failCode`로 본다
   */
  status: 'created' | 'paid' | 'granted' | 'refunded' | 'failed';
  /**
   * 까닭 — 실패면 `expired`(결제창 만료) · `checkout`(결제창을 못 만듦) · 결제사 코드, **아직 `created`인데 있으면 보류**
   * (`mismatch:amount` · `mismatch:currency` · `mismatch:orderId` — 결제사가 말한 결제가 주문과 달라 지급하지 않았다)
   */
  failCode: string | null;
  /** 환불 시각 · 환불된 AUD(센트) — 없으면 `null` */
  refundedAt: string | null;
  refundedAud: number | null;
  /** 시험 결제(결제사 시험 키) */
  test: boolean;
}

// ── 방어 · 공격 기록 (2026-10-31) — 공성전 한 판이 `defense_log` 한 줄. 게임의 방어 기록 화면과 같은 표 ──

/** 이 계정이 막은 판(`defender`) · 친 판(`attacker`) */
export type DefenseSide = 'defender' | 'attacker';

/** `GET /admin/users/:uid/defenses`의 쿼리 — `side` 기본 `defender`, `before`는 이 id보다 오래된 것(다음 쪽) */
export interface DefenseQuery {
  side?: DefenseSide;
  before?: number;
}

export interface AdminDefenseRow {
  id: number;
  /** 판이 끝난 시각 */
  at: string;
  /**
   * **방어자에게서 본** 결말(`defenseResultOf`) — 공격 기록 쪽에서 읽을 때도 그대로다(`fell` = 공격자가 이겼다).
   * `abandoned`는 공격자가 60분 방치했거나 관리자가 정리한 판(방어 승)
   */
  result: DefenseResult;
  defenderUid: string;
  /** 방어자의 **지금** 도시 이름 — 계정이 지워졌으면 행도 없다(`on delete cascade`) */
  defenderCity: string | null;
  /** 공격자가 지워졌으면 `null`(`on delete set null`) — 도시 이름은 그때 적은 것이 남는다 */
  attackerUid: string | null;
  attackerCity: string;
  attackerPower: number;
  defenderPower: number;
  /** 그때 막은 수비군의 이름 */
  defenderSquad: string;
  /** 공격자가 둔 수의 개수 */
  moves: number;
  /**
   * 수성전 판(성채 · 60일 수비 승, 단계 6)이었나 — 방침이 실린 판. 아니면 옛 야전 판.
   * 결말의 이유(왕 격파 · 60일 버팀 …)는 표에 없다 — 게임의 다시 보기로 둔다
   */
  siegeBoard: boolean;
  /** 게임에서 지금 다시 볼 수 있는가 — 규칙 버전이 같을 때만(`replayable`) */
  replayable: boolean;
  /** 방어자가 방어 기록 목록을 연 뒤의 줄인가 */
  seen: boolean;
}

export interface AdminDefenseResponse {
  /** 최신부터 한 쪽 */
  rows: AdminDefenseRow[];
  /** 그 쪽(`side`)의 전부를 결말마다 센 것 — 쪽과 상관없다 */
  summary: Record<DefenseResult, number>;
}

/**
 * `POST /admin/users/:uid/adjust` — 본문은 `Adjustment & { reason: string }`. 주는 쪽이면 `grant`, 거두는 쪽이면 `revoke` 권한
 *   (CS는 `RoleForbiddenError`), CS가 상한을 넘으면 `CsLimitError`
 * `POST /admin/users/:uid/adjust/batch` — 본문은 `AdjustBatchRequest`. **주는 쪽만**(권한 `grant`), 한 트랜잭션 · 감사 로그
 *   `adjust.batch` 한 줄. CS 상한은 줄을 더한 합으로 잰다(2026-11-13, 장수 탭의 「장수 카드 지급」 표)
 * `POST /admin/users/:uid/resolve` — 본문은 `Resolution & { reason: string }` (멈춘 상태 지금 정리)
 */
/** `POST /admin/users/:uid/adjust/batch`의 본문 — 줄은 전부 주는 쪽, 같은 대상은 한 줄 */
export interface AdjustBatchRequest {
  adjustments: Adjustment[];
  reason: string;
}

export interface AdjustResponse {
  profile: PlayerProfile;
  auditId: number;
}

/**
 * `POST /admin/users/:uid/ban` — 본문 `{ days, reason }`(`days` 1 ~ `BanDaysMax`, 그 끝이 화면의 「영구」). CS는 `CS_BAN_DAYS_MAX`일까지
 * `POST /admin/users/:uid/unban` — 본문 `{ reason }`
 */
/**
 * `POST /admin/users/:uid/rename` — 본문 `{ name, reason }`. 권한 `rename`. 이름을 바꾸고 3일 대기를 비우고, 같은 트랜잭션에서
 * 그 계정에 알림 우편(보상 없는 공지, **사유가 그대로 보인다**)을 넣는다. 다른 도시가 쓰는 이름이면 409(대소문자 무시).
 * 감사 로그는 `city.rename` 한 줄(`params: { name, mailId }`) — 따로 `mail.send` 줄을 적지 않는다.
 */
export interface RenameResponse extends AdjustResponse {
  mailId: number;
}

export interface BanResponse {
  /** 해제면 `null` */
  bannedUntil: string | null;
  auditId: number;
}

/**
 * `GET /admin/audit` 의 `rows[]` — `action`은 `AdminAuditAction`.
 * 거르기는 `AuditQuery`(쿼리 문자열), 최신부터 한 쪽에 `limit`(기본 50)개.
 */
export interface AuditQuery {
  target?: string;
  /** 관리자 이메일 — 정확히 같은 것(`GET /admin/audit/admins`에서 고른다) */
  admin?: string;
  /** `ban` · `adjust.gold`처럼 하나, 또는 `adjust` · `resolve`처럼 묶음 */
  action?: AdminAuditAction | AdminAuditActionGroup;
  /** 그 자격으로 한 것만 */
  role?: AuditRole;
  /** ISO 꼴(`2026-10-21T00:00:00.000Z`)만 — `from` 이상 `to` 미만 */
  from?: string;
  to?: string;
  /** 이 id보다 오래된 것(다음 쪽) */
  before?: number;
}

/** `GET /admin/audit/admins` — 감사 로그에 나온 관리자 이메일(거르기 목록) */
export interface AuditAdminsResponse {
  admins: string[];
}

export interface AuditRow {
  id: number;
  at: string;
  adminEmail: string;
  /** 그때의 자격 — 역할 나누기(2026-10-21c) 전의 줄은 전부 `admin` */
  adminRole: AuditRole;
  targetUid: string | null;
  targetCity: string | null;
  /** DB 칸은 `text`라 이 화면보다 새 서버가 적은 이름이 올 수도 있다 — 화면은 모르는 이름이면 원문을 띄운다 */
  action: AdminAuditAction;
  params: unknown;
  reason: string;
  before: unknown;
  after: unknown;
}

/** `GET /admin/gamedata` — `@samchess/data`를 그대로 싣는다(`academyTopics`만 Map → 객체) */
export interface AdminGameData {
  officers: typeof OFFICERS;
  uniqueSkills: typeof UNIQUE_SKILLS;
  tactics: typeof TACTICS;
  tacticUpgrades: typeof TACTIC_UPGRADES;
  /** 태학 레벨 → 책략 id 목록 */
  academyTopics: Record<string, readonly string[]>;
  equipment: typeof EQUIPMENT;
  marketItems: typeof MARKET_ITEMS;
  /** 시즌 아이템 32종 (2026-12-26) — 그 갈래의 시즌에만 판다. 가진 것 · 추적표의 이름을 찾을 때도 읽는다 */
  seasonItems: typeof SEASON_ITEMS;
  collections: typeof COLLECTIONS;
  buildings: typeof BUILDINGS;
  cityLevels: typeof CITY_LEVELS;
  economy: typeof ECONOMY;
}

// ── 우편 (2026-10-21) — 모양 · 검사는 `@samchess/meta`의 `mail.ts`(본체의 계약). 여기는 관리자 쪽 응답만 ──

/**
 * 화면이 실행 중에 쓰는 우편 상수의 **타입** — 값은 화면이 적고 `satisfies`로 이 타입에 묶는다.
 * 리터럴 타입이라 본체가 언어를 더하거나 상한을 바꾸면 화면의 typecheck가 깨진다(화면은 값을 들이지 않는다).
 */
export type MailLangs = typeof MAIL_LANGS;
export type MailLimits = typeof MAIL_LIMITS;
/** 받을 수 있는 기한(일) — 리터럴 `30`. 기한 자체는 서버가 `MAIL_TTL_MS`로 적고 화면은 문장에만 쓴다 */
export type MailTtlDays = typeof MAIL_TTL_DAYS;

/** 목록 거르기 — 살아 있음(회수 안 됨 · 기한 전) · 기한 지남 · 회수됨 */
export type MailStatus = 'live' | 'expired' | 'revoked';

/** `GET /admin/mail`의 쿼리 */
export interface MailQuery {
  status?: MailStatus;
  /** 그 계정에게 보낸 것만(전체 우편은 빠진다) */
  target?: string;
  /** 다음 쪽 — 이 번호보다 오래된 것 */
  before?: number;
}

/** `GET /admin/mail`의 `rows[]` — 우편 한 통 + 보낸 사람 · 받는 사람 · 읽은/받은 수 */
export interface AdminMail extends Mail {
  /** 보낸 관리자 이메일 */
  sentBy: string;
  /** 한 사람 우편이면 그 계정(지워졌으면 `null`), 전체면 `null` */
  targetEmail: string | null;
  targetCity: string | null;
  /**
   * 읽은 · 받은 계정 수 — **기한 전에만** 센다(계정의 `mailbox` 줄은 기한이 지나면 걷혀 셀 수 없다 → `null`).
   * 읽은 수는 받은 수를 품는다(받으면 읽은 것이다). 회수된 우편도 기한 전이면 센다(이미 받은 것은 그대로라서).
   */
  readCount: number | null;
  claimedCount: number | null;
}

export interface MailListResponse {
  rows: AdminMail[];
}

/**
 * `GET /admin/mail/audience` — 지금 전체 우편을 보내면 받을 수 있는 계정 수. 보낸 뒤 가입한 계정은 못 받으므로
 * 이것이 최대 인원이다. 시험 계정(@samchess.test)도 받으므로 따로 센다.
 */
export interface MailAudience {
  accounts: number;
  testAccounts: number;
}

/**
 * `POST /admin/mail`(본문 = `MailDraft` + `reason`) · `POST /admin/mail/:id/revoke`(본문 = `reason`)의 응답.
 * 회수는 「아직 안 받은 사람에게서 감춘다」 — **이미 받은 보상은 계정에서 거두지 않는다**(거둘 일은 지급 · 회수로 따로).
 */
export interface MailResponse {
  mail: AdminMail;
  auditId: number;
}

// ── 이상 징후 (2026-11-12, 본체 `history/2026-11-12_이상징후_설계.md`) ──────────────────────
//
// 게임 API가 1시간마다 점검(`server-api/src/anomaly.ts`)해 올린 것을 관리자가 보고 처리한다. 자동 정지 · 회수는 없다 —
// 조치는 기존 패널(회수 · 정지)로 하고, 여기서는 「정상」 · 「조치함」으로 닫는다(사유 필수 · 감사 로그 `anomaly.resolve`).

/**
 * 징후의 종류 —
 * `source` 그 길로는 늘 수 없는 값이 늘었다 · `create` 새 계정이 시작 꾸러미와 다르다 · `dev` 운영에서 개발용 지급 ·
 * `outside` 장부 밖에서 바뀌었다(DB 직접 수정 등) · `invariant` 있을 수 없는 상태 · `reject` 수상한 거절이 문턱 이상 ·
 * `market` 시장 아이템 추적표가 걸었다(2026-11-12) — 열쇠 `{gold|noSource|phantom}:{아이템 id}`, 근거 `{ units, route, … }` ·
 * `grant` 지급 대조가 안 맞는다(2026-11-12) — 열쇠 `{missing|mismatch|orphan}:{audit:id|mail:id|ledger:id}`, 근거 `{ ref, kind, label, expected, actual, ledgerIds, at }`
 */
export type AnomalyKind = 'source' | 'create' | 'dev' | 'outside' | 'invariant' | 'reject' | 'market' | 'grant' | 'dispute';
export type AnomalyStatus = 'open' | 'ok' | 'fixed';

export interface AdminAnomaly {
  id: number;
  uid: string;
  email: string | null;
  cityName: string | null;
  /** `@samchess.test` 계정 */
  test: boolean;
  kind: AnomalyKind;
  /** 무엇이 — `source`는 `{라우트}:{묶음}`, `invariant`는 `{코드}:{칸}`, `reject`는 거절 코드, 나머지는 종류 이름 */
  key: string;
  /**
   * 근거 — 종류마다 모양이 다르다(서버가 적은 그대로).
   * `source` · `create` · `dev` · `outside`(쓰는 순간): `{ ledgerId, source, phase, delta, unexpected }`,
   * `outside`(점검이 본 것): `{ lastLedgerId, delta }`, `invariant`: `{ code, key, detail?, stored }`, `reject`: `{ count, limit, sources }`
   */
  detail: Record<string, unknown>;
  firstSeen: string;
  lastSeen: string;
  /** 같은 일로 걸린 횟수 — 열려 있는 동안 점검마다 다시 걸리면 는다 */
  hits: number;
  status: AnomalyStatus;
  resolvedByEmail: string | null;
  resolvedAt: string | null;
  reason: string | null;
}

/** `GET /admin/anomalies`의 쿼리 — `status` 기본 `open`(`all`이면 전부), `test` 기본 거짓(시험 계정 빼기), `before`는 이 id보다 오래된 것 */
export interface AnomalyQuery {
  status?: AnomalyStatus | 'all';
  kind?: AnomalyKind;
  uid?: string;
  test?: boolean;
  before?: number;
}

/** 점검 한 번 */
export interface AnomalyScan {
  startedAt: string;
  finishedAt: string | null;
  accounts: number;
  /** 새로 연 징후 */
  found: number;
  error: string | null;
}

export interface AnomalyListResponse {
  /** 마지막에 본 것부터 한 쪽 */
  rows: AdminAnomaly[];
  /** 열린 징후 — 거르기와 상관없이, 시험 계정 제외 */
  open: number;
  /** 마지막 점검(실패한 것 포함) — 한 번도 안 돌았으면 `null` */
  lastScan: AnomalyScan | null;
}

/** `POST /admin/anomalies/:id/resolve` — 본문 `{ status: 'ok' | 'fixed', reason }`, 권한 `anomaly` */
export interface ResolveAnomalyResponse {
  anomaly: AdminAnomaly;
  auditId: number;
}

/** 변화 장부 한 줄 — 계정 상세의 「변화 내역」 */
export interface AdminLedgerRow {
  id: number;
  at: string;
  /** 어느 길로 — 라우트(`POST /market/gacha`), 요청 밖이면 `tool`, 점검이 적은 기준 줄은 `scan` */
  source: string;
  /**
   * `sync` 읽는 순간의 정산 · `action` 그 요청이 한 일 · `create` 새 계정(새 도시) · `baseline` 점검 · 쓰기가 적은 기준 ·
   * `delete` 도시 삭제(2026-11-13 — 바뀐 만큼은 지운 도시의 값 전부, 옛 이름 · 레벨은 `note`)
   */
  phase: 'sync' | 'action' | 'create' | 'baseline' | 'delete';
  /** 바뀐 만큼 — `{ gold: 300, 'cards.jo-un': 2 }` */
  delta: Record<string, number>;
  /** 쓰는 순간의 판정 — 정상이면 `null` */
  unexpected: string[] | null;
  /** 짝 — 관리자 지급이면 `audit:{감사 로그 id}`, 우편 받기면 `mail:{우편 id}`(2026-11-12부터). 화면이 「감사 #n」으로 가리킨다(2026-11-13) */
  ref: string | null;
  /** `delete` 줄만 — 지운 도시의 이름 · 레벨(장부의 값은 숫자뿐이라 이름은 여기에만 남는다). 다른 줄은 `null` */
  note: { cityName: string | null; cityLevel: number | null } | null;
}

/**
 * 변화 장부 거르기(2026-11-12) — 계정 상세의 「대장간」 · 「상점」 탭이 그 시설의 행동만 본다.
 * `forge` = 대장간 경로(`POST /forge/…`)이거나 병기 칸(`forge.*`)이 바뀐 줄, `market` = 장터 경로(`POST /market/…`)이거나 아이템 칸(`market.*`)이 바뀐 줄
 * (관리자 지급 · 판에서 쓴 아이템도 칸이 바뀌어 함께 걸린다). 없으면 전부.
 */
export type LedgerScope = 'forge' | 'market';

/** `GET /admin/users/:uid/ledger?before=&scope=` — 최신부터 한 쪽 */
export interface LedgerResponse {
  rows: AdminLedgerRow[];
}

// ── 시장 아이템 낱개 추적표 (2026-11-12, `market_items`) ────────────────────────

/** 어디서 왔나 — 구매 · 관리자 지급 · 우편 · 개발용 지급 · 추적표 전부터 있던 것 · 장부 밖 · 그 밖의 길 · 낱개 없이 사용 */
export type MarketUnitOrigin = 'buy' | 'admin' | 'mail' | 'pass' | 'dev' | 'baseline' | 'outside' | 'other' | 'none';
/** 보유 중 · 판에 나가 있음 · 사용(굳음) · 빠짐(컬렉션 등록 · 관리자 회수) */
export type MarketUnitStatus = 'held' | 'inPlay' | 'used' | 'removed';
/** 걸린 것 — 금화가 값만큼 안 줄었다 · 구매 · 지급이 아닌 길로 늘었다 · 가진 것 없이 판에 나갔다 */
export type MarketUnitFlag = 'gold' | 'noSource' | 'phantom';

/**
 * 시장 아이템 **낱개 하나** — 게임은 개수로만 세고, 이 표는 계정을 쓰는 트랜잭션이 쓰기 전 · 후를 견주어 낱개로 적는다(관리자만 본다).
 * 「어느 낱개가 나갔나」는 이 표의 규칙이다 — 판에 나간 것은 그 장수가 들던 낱개, 빠진 것은 아무도 안 든 오래된 것부터.
 */
export interface AdminMarketUnit {
  /** `{아이템 id}#{번호}` — 계정 안에서 고유 */
  unit: string;
  item: string;
  origin: MarketUnitOrigin;
  /** 들어오게 한 요청 경로(`POST /market/items` …) · `baseline` · `outside` · `sync` */
  route: string;
  /** 이 표에 들어온 시각 */
  gotAt: string;
  /** 구매일 — 구매면 산 시각, 처음 본 것이면 계정에 남은 구매 시각(없으면 `null`) */
  boughtAt: string | null;
  /** 구매면 그 낱개를 산 순간의 금화 전 → 후(장바구니는 차례로 뺀다)와 값 */
  goldBefore: number | null;
  goldAfter: number | null;
  price: number | null;
  /** 지금(또는 마지막) 들고 갈 장수 */
  holder: string | null;
  /** 양도일 — 들고 갈 장수가 마지막으로 바뀐 시각(내려놓은 것도) */
  handedAt: string | null;
  status: MarketUnitStatus;
  /** 사용일 · 사용자 — 판에 나간 시각과 든 장수. 판이 무르면 지워진다 */
  usedAt: string | null;
  usedBy: string | null;
  /** 판 종류(`ai` · `online` · `raid`) */
  usedBattle: string | null;
  /** 사용으로 굳은 · 빠진 시각과 경로 */
  endedAt: string | null;
  endRoute: string | null;
  flag: MarketUnitFlag | null;
  /** 지급이면 그 짝 — `audit:{감사 로그 id}` · `mail:{우편 id}`(2026-11-12). 구매 · 그 전의 지급은 `null` */
  ref: string | null;
}

// ── 지급 대조 (2026-11-12) ──────────────────────────────────────────

export type { GrantStatus } from '@samchess/meta';

/**
 * 지급 한 건 — 관리자 지급(감사 로그 `adjust.*`)이나 우편 받기가 **약속한 양**(`expected`)과 같은 쓰기의 장부 줄이 **실제로 바꾼 양**(`actual`).
 * 칸은 장부 칸을 접은 것이다 — `gold` · `grain` · `materials` · `cards.{장수}`(풀에 든 본체도 한 장) · `market.{아이템}` · `forge.{병기}`(자루를 합친 수).
 * `status`: `ok` · `capped`(우편 군량이 창고 상한에 걸려 덜 들어감 — 정상) · `missing`(장부 줄 없음) · `mismatch`(양이 다름) · `orphan`(지급 길의 장부 줄인데 짝 없음) ·
 * `before`(장부가 생기기 전의 지급 — 견줄 수 없다, 징후 아님)
 */
export interface AdminGrantCheck {
  /** `audit:{id}` · `mail:{id}` · `pass:{시즌}:{칸}:{길}`(출정록), 짝 없는 줄은 `null` */
  ref: string | null;
  at: string;
  kind: 'audit' | 'mail' | 'pass';
  /** 감사 로그 이름(`adjust.item`) · 우편 제목 */
  label: string;
  expected: Record<string, number>;
  actual: Record<string, number> | null;
  status: import('@samchess/meta').GrantStatus;
  ledgerIds: number[];
}

/** `GET /admin/users/:uid/grants` — 최근 감사 로그 200건 + 지급 길의 장부 줄, 최근부터 */
export interface GrantsResponse {
  rows: AdminGrantCheck[];
}

/** `GET /admin/users/:uid/market-items` — 살아 있는 것(보유 · 판에 나감)이 먼저, 그다음 끝난 것 최근부터. 최대 500줄 */
export interface MarketUnitsResponse {
  units: AdminMarketUnit[];
  /** 500줄에서 잘렸다 */
  truncated: boolean;
}

// ── 계정 삭제 (2026-11-12) ──────────────────────────────────────────

/**
 * `POST /admin/users/:uid/delete` — 본문 `{ reason, confirm }`, 권한 `delete`(관리자만). `confirm`은 그 계정의 **이메일 그대로**
 * (이메일이 없는 계정은 uid) — 잘못 누른 단추 하나로 계정이 사라지지 않게 서버가 다시 본다.
 * `auth.users` 줄을 지우고(계정의 표는 전부 `on delete cascade` · `set null`) 감사 로그 `account.delete`를 **같은 트랜잭션**에 적는다 —
 * `before`에 지우기 전 계정 전체(`{ email, createdAt, profile }`)가 남아 손으로 되살릴 근거가 된다. **90일 뒤 비운다**(2027-01-02, `accountErase.ts`) —
 * 줄은 남고 `before`와 `params.email`이 사라지며 `params.purgedAt`(ISO)이 선다. 관리자 · CS · 자기 계정은 400.
 */
export interface DeleteAccountResponse {
  auditId: number;
}

/**
 * `POST /admin/users/delete-batch` — **시험 계정 일괄 삭제** (2026-11-23 기획자). 본문 `{ uids, reason, confirm }`, 관리자만(`delete`).
 * `uids`는 1 ~ `DeleteBatchMax`개 · 겹침 없음, `confirm`은 `삭제 {uids 수}`(meta `deleteBatchConfirm`). **시험 계정(`@samchess.test`)만 지운다** —
 * 실제 계정이 섞이면 그 줄만 거절한다. 한 계정 = 한 트랜잭션 · 감사 로그 `account.delete` 한 줄(한 계정씩 지울 때와 같다) —
 * 하나가 실패해도 나머지는 지운다.
 */
export interface DeleteBatchResponse {
  deleted: { uid: string; email: string | null; auditId: number }[];
  failed: { uid: string; reason: string }[];
}

// ── 전투 현황 (2026-11-13) ──────────────────────────────────────────

/** 관리자 「전투」의 탭 넷 — 야전(사람 대 사람 · 선전포고 · AI 대전) · 공성전 · 도적떼 · 튜토리얼 */
export type AdminBattleKind = 'field' | 'siege' | 'raid' | 'tutorial';

/** 야전의 갈래 — 선전포고(사람 대 사람) · AI 대전. 대기열은 2026-12-01에 걷었다 */
export type AdminFieldVia = 'war' | 'ai' | 'arena' | 'rally';

export interface AdminBattlePlayer {
  uid: string;
  email: string | null;
  cityName: string | null;
  test: boolean;
}

/** 판에 선 한 쪽 — 명단 · 전투력. 사람 대 사람 판이면 접속 · 살아 있는 수까지(대전 서버가 낸 값) */
export interface AdminBattleSide {
  /** 사람이면 그 계정, AI · 도적이면 `null` */
  player: AdminBattlePlayer | null;
  squadName: string | null;
  power: number | null;
  officers: OfficerId[];
  /** 사람 대 사람 판만 — 대전 서버가 낸 것 */
  room?: Pick<LiveRoomSeat, 'connected' | 'alive' | 'total'>;
  /** 영웅결집(`via: 'rally'`)만 — 같은 편의 나머지 사람들. `player`는 King의 임자다 */
  mates?: AdminBattlePlayer[];
}

/**
 * 지금 벌어지고 있는 판 하나. **읽기만 한다** — 계정을 정산하지 않는다(방치된 판도 그대로 보이고 `autoEndAt`이 지나 있다).
 * 어디서 읽나: 사람 대 사람은 대전 서버(Colyseus)의 방, AI 대전 · 공성전은 `profiles.data.aiBattle`, 도적떼는 `profiles.data.raid`,
 * 튜토리얼은 접속 핑(`presence.tutorial` — 튜토리얼은 서버에 판이 없다).
 */
export interface AdminLiveBattle {
  kind: AdminBattleKind;
  /** 야전만 — 다른 탭은 `null` */
  via: AdminFieldVia | null;
  /** 줄 열쇠 — 방 id 또는 `{kind}:{uid}` */
  key: string;
  /** 판이 열린 시각(튜토리얼은 그 판의 첫 핑) */
  startedAt: string | null;
  /** 판을 연 쪽(사람 대 사람이면 남군) */
  attacker: AdminBattleSide;
  /** 상대 — 북군 · AI · 공성전의 수비군. 튜토리얼은 `null` */
  defender: AdminBattleSide | null;
  /** 사람 대 사람 판의 단계(대전 서버) — 나머지는 서버가 판을 돌리지 않아 `null` */
  phase: BattlePhase | null;
  /** 서버에 덧붙여 둔 사람의 수(AI 대전 · 공성전 · 도적떼) */
  moves: number | null;
  /** 손대지 않으면 서버가 패배 · 항복으로 정산하는 시각 — 지났으면 그 계정을 다음에 읽을 때 정산된다(방치) */
  autoEndAt: string | null;
  /** 공성전 — 수비 방침이 실린 수성전 판인가(성채 · 60일 수비 승) */
  siegeFort?: boolean;
  /** 비무대(`via: 'arena'`) — 몇째 싸움인가 */
  arena?: number;
  /** 도적떼 — 도적 수 */
  bandits?: number;
  /** 튜토리얼 — 판 id(`basic-1` · `s-{장수 id}` …) */
  tutorial?: string;
  /** 튜토리얼 — 마지막 핑 */
  lastSeen?: string;
}

/** `GET /admin/battles` — 탭 넷의 줄을 한 번에(판 수가 적다). 시험 계정도 싣고 `test`로 가린다 */
export interface AdminBattlesResponse {
  at: string;
  rows: AdminLiveBattle[];
  /** 대전 서버에 닿았나 — 못 닿았으면 사람 대 사람 판(대기열 · 선전포고)이 빠져 있다 */
  rooms: { ok: true } | { ok: false; error: string };
}

// ── 가챠 배열 (2026-11-13) ──────────────────────────────────────────

/**
 * `GET /admin/users/:uid/gacha?page=N` — 계정의 **가챠 배열**(meta `shuffledGachaDeck(seed)`)을 한 쪽씩. 쪽은 1부터,
 * 안 주면 **다음에 뽑힐 칸이 든 쪽**. 배열은 첫 가챠 때 섞이므로(`gachaPool`이 생긴다) 그 전 계정은 `started: false`이고 칸이 없다.
 * 칸의 번호 `index`는 0부터 — `index < drawn`이면 이미 뽑혔고, `index === drawn`이 다음 한 장이다.
 */
export interface AdminGachaResponse {
  started: boolean;
  /** 지금까지 뽑은 장 수 = 다음 칸의 번호 */
  drawn: number;
  /** 배열 전체 길이(가챠 등급 장수 × 장수당 슬롯) */
  total: number;
  page: number;
  pages: number;
  /** 한 쪽 칸 수 — 서버가 정한다 */
  pageSize: number;
  slots: { index: number; officer: OfficerId }[];
  /** 지금까지 뽑은 것의 등급별 장 수 */
  drawnByGrade: Record<string, number>;
  /** 한 번에 여러 장 뽑기(상점의 묶음 뽑기)의 장 수 — 화면이 「다음 묶음」 범위를 옅게 칠한다 */
  multiCount: number;
}

// ── 시스템 (2026-11-13) — 서버 상태 · 트래픽 · 인프라 점검, 권한 `system`(관리자만) ─────────────────

export type { BattleEvent, EntryHealth, EntryMinute, ProcessHealth, ServiceId, TrafficMinute, TrafficRecent, TrafficRoute, TrafficWindow } from '@samchess/meta';

/** 상태 탭의 한 줄 — 서버 셋은 그 프로세스가 낸 값, DB · Auth는 관리자 API가 직접 두드린 값 */
export type SystemTarget = ServiceId | 'db' | 'auth';

export interface SystemServiceRow {
  id: SystemTarget;
  ok: boolean;
  /** 관리자 API에서 그것까지 한 번 왕복한 ms — 못 닿으면 `null` */
  latencyMs: number | null;
  /** 못 닿았거나 이상하게 답한 이유(사람 말) */
  error: string | null;
  /** 서버 셋만 — 트래픽 창은 빼고 최근 5분 합(`recent`)만 싣는다(창 전체는 `GET /admin/system/traffic`) */
  process: (Omit<ProcessHealth, 'traffic'> & { recent: TrafficRecent }) | null;
  /** DB만 — Postgres 판 · 지금 연결 수 / 최대 */
  database: { version: string; connections: number; maxConnections: number } | null;
  /** Auth만 — GoTrue 판 */
  auth: { version: string } | null;
}

/** `GET /admin/system/status` — 순서는 게임 API · 대전 서버 · 관리자 API · DB · Auth */
export interface AdminSystemStatus {
  at: string;
  services: SystemServiceRow[];
}

/**
 * `POST /admin/system/seat-cap` — 본문 `{ cap: number | null, reason }`, 권한 `system`. 입장 문턱(동시에 앉을 수 있는 사람 수)을 바꾼다 —
 * `null`은 문턱 없음, 0은 아무도 새로 못 들어온다(점검 직전). 게임 API가 10초 안에 읽는다(`server-api/src/entry.ts`).
 * 지금 값 · 앉은 수 · 대기 인원은 상태의 게임 API 줄(`process.entry`)에 있다.
 */
export interface SeatCapResponse {
  cap: number | null;
  auditId: number;
}

/**
 * `POST /admin/system/room-cap` — 본문 `{ place: 'arena' | 'rally', cap, reason }`, 권한 `system` (2026-12-28). 중원의 최대 방 수를 바꾼다 —
 * 비무대(`arena`)와 영웅결집(`rally`)을 따로 센다. 0이면 새 방을 못 만든다(열린 방은 그대로). 대전 서버가 10초 안에 읽는다.
 * 지금 값 · 열린 방은 상태의 대전 서버 줄(`process.battle.field`)에 있다.
 */
export interface RoomCapResponse {
  place: FieldRoomPlace;
  cap: number;
  auditId: number;
}

/**
 * 점검 한 줄 (2026-12-18 기획자, 본체 `server-api/src/maintenance.ts` · 표 `outages`). `phase`는 서버 시계로 낸 지금의 걸음 —
 * `upcoming` 아직 · `blocking` 새 판을 막는 중(시작 `leadMinutes`분 전부터) · `during` 점검 중 · `past` 끝남.
 * `kind: 'crash'`는 미리 알리지 못한 재시작의 자리(아직 아무도 안 적는다). `note`는 넣을 때의 사유다.
 */
export interface AdminMaintenanceRow {
  id: string;
  kind: 'maintenance' | 'crash';
  startAt: string;
  endAt: string;
  note: string;
  phase: 'upcoming' | 'blocking' | 'during' | 'past';
  /** 시작 전이라 지울 수 있다 */
  cancellable: boolean;
}

/** `GET /admin/system/maintenance` — 최근 30일과 앞으로의 구간, 시작 차례. `leadMinutes`는 새 판을 막기 시작하는 분(지금 30) */
export interface AdminMaintenanceList {
  at: string;
  leadMinutes: number;
  rows: AdminMaintenanceRow[];
}

/**
 * `POST /admin/system/maintenance` — 본문 `{ startAt, endAt, reason }`(ISO), 권한 `system`. 시작은 지금보다 뒤, 길이는 24시간까지.
 * 넣는 순간부터 접속 핑이 화면에 알리고(3시간 전부터 띠), 시작 30분 전부터 새 판을 막는다. 시작 때 진행 중인 판은 무효 + 환불.
 * `POST /admin/system/maintenance/:id/cancel` — 본문 `{ reason }`. 시작 전의 것만 지운다(시작한 구간은 끊긴 판의 판정이라 남는다).
 */
export interface MaintenanceResponse {
  id: string;
  auditId: number;
}

/** `GET /admin/system/traffic` — 서버 셋의 최근 60분 창. 못 닿은 서버는 `window: null` */
export interface AdminSystemTraffic {
  at: string;
  services: {
    id: ServiceId;
    ok: boolean;
    error: string | null;
    /** 그 프로세스가 켜진 시각(epoch ms) — 창이 이보다 앞이면 「안 셌다」다 */
    startedAt: number | null;
    window: TrafficWindow | null;
  }[];
}

/** 점검 한 줄의 묶음 — 환경 · DB · Auth · 백그라운드 작업 */
export type InfraGroup = 'env' | 'db' | 'auth' | 'jobs';

/**
 * 점검 한 줄 — `fail`은 고쳐야 하는 것, `warn`은 지금은 돌지만 볼 것, `info`는 사람이 눈으로 맞출 사실(프로젝트 ref 같은).
 * CLI(`npm run db:check`)와 관리자 「시스템 · 점검」이 **같은 함수**(`server-api/src/infraCheck.ts`)로 낸다.
 */
export interface InfraCheck {
  id: string;
  group: InfraGroup;
  status: 'ok' | 'warn' | 'fail' | 'info';
  title: string;
  detail: string | null;
}

/** `GET /admin/system/checks` — 누를 때 돈다(Auth · DB를 여러 번 두드려 몇 초 걸린다) */
export interface AdminSystemChecks {
  at: string;
  durationMs: number;
  checks: InfraCheck[];
}

// ── 결제 (2027-01-02, 수익 모델 ③-3 · `payments.ts`) ─────────────────────
//
// 주문을 찾아 환불하고, 지불 거절로 막힌 결제를 풀고, 매출(AUD)을 본다. 환불 · 풀기 · 매출은 권한 `refund`(관리자), 나머지는 `view`.

/** 약관의 예외 넷 — 14일이 지났거나 이미 썼어도 돌려주고, 모자란 금화를 빚으로 남기지 않는다 */
export const REFUND_CAUSES = ['notDelivered', 'defect', 'notMine', 'minor'] as const;
export type RefundCause = typeof REFUND_CAUSES[number];
/** 14일이 지나도 안 쓴 만큼 돌려주는 까닭 — 게임 종료 · 영구 정지(부정하게 얻은 것은 빼고) · 바뀐 약관 거절 */
export const UNUSED_CAUSES = ['closing', 'banned', 'terms'] as const;
export type UnusedCause = typeof UNUSED_CAUSES[number];

export interface AdminPayOrder extends AdminPaymentRow {
  uid: string;
  /** 지워진 계정이면 `null` */
  email: string | null;
  cityName: string | null;
  /** 시험 계정(`@samchess.test`) — 시험 결제(`test`)와 다르다 */
  testAccount: boolean;
  paymentId: string | null;
  /** 누가 돌렸나 — `unused` 안 쓴 만큼(14일이 지난 것이면 까닭이 있다) · `exception` 예외 넷 · `refunded`인데 `null`이면 강제(`refundCause`가 `provider` 결제사의 환불 · `dispute` 지불 거절) */
  refundMode: 'unused' | 'exception' | null;
  refundCause: RefundCause | UnusedCause | 'provider' | 'dispute' | null;
  /** 돌려준 몫(0 ~ 1) — `null`이면 전부 */
  refundShare: number | null;
  /** 결제사가 말한 환불 합(결제 통화) — `amount`보다 적으면 부분 환불이고 상품은 그대로다 */
  refundedAmount: number | null;
  /** 지불 거절 — 은행의 문의는 안 적는다 */
  dispute: 'open' | 'won' | 'lost' | null;
  /** 구매 확인창에서 동의한 때와 글의 버전 */
  consentAt: string | null;
  consentVersion: string | null;
}

/** `GET /admin/payments`의 쿼리 — `test=1`이면 시험 결제까지, `before`는 `createdAt` */
export interface AdminPaymentsQuery { q?: string; status?: 'created' | 'granted' | 'refunded' | 'failed' | 'dispute'; test?: boolean; before?: string }

/** 한 달(UTC) — 들어온 것은 결제된 달, 돌려준 것은 돌려준 달. 전부 AUD 센트. `audUnknown`은 결제사가 AUD를 아직 안 준 건수 */
export interface AdminPayMonth { month: string; count: number; aud: number; refunds: number; refundedAud: number; audUnknown: number }

/** 놓친 웹훅 맞추기(30분마다)의 마지막 실행 */
export interface AdminPayReconcile { at: string; ok: boolean; asked: number; changed: number; failed: number; error: string | null; lastOkAt: string | null }

export interface AdminPaymentsResponse {
  rows: AdminPayOrder[];
  more: boolean;
  /** 권한 `refund`가 없으면 `null` */
  months: AdminPayMonth[] | null;
  /** 한 번도 안 돌았으면 `null` */
  reconcile: AdminPayReconcile | null;
  /** 이 서버가 쓰는 결제사 — 꺼져 있으면 `null`(환불을 못 한다) */
  provider: PayProviderId | null;
}

export interface AdminPayDispute {
  id: string; orderId: string;
  /** 결제사의 글자 그대로 */
  status: string;
  /** `none`은 은행의 문의 — 돈이 안 빠졌고 안 센다 */
  state: 'none' | 'open' | 'won' | 'lost';
  amount: number; currency: string; openedAt: string; updatedAt: string;
  /** 관리자가 더 세지 않게 한 때 */
  forgivenAt: string | null;
  /** 정당한 까닭이 있었나 — `null`이면 아직 판정하지 않았다. 막는 횟수에는 `unjustified`만 센다 */
  verdict: DisputeVerdict | null;
  judgedAt: string | null;
  /** 이때부터 모자란 금화를 빚으로 남길 수 있다(알린 뒤 14일) — `unjustified`만 */
  debtFrom: string | null;
  /** 남긴 빚 */
  debt: number | null;
}

/** `GET /admin/payments/:orderId` */
export interface AdminPayOrderDetail {
  order: AdminPayOrder;
  /** 지급이 준 것 · 거둔 것 */
  given: Given | null;
  taken: Taken | null;
  /** 안 쓴 것으로 환불할 수 있나 — 서버의 판정. 지급된 주문이 아니거나 계정이 없으면 `null` */
  check: RefundCheck | null;
  /** 지금 금화 — 음수면 빚 */
  goldNow: number | null;
  /** 이 계정의 새 결제가 막혀 있다 · 이 계정의 지불 거절 전부 */
  blocked: boolean;
  disputes: AdminPayDispute[];
  events: { at: string; kind: string; type: string | null; outcome: string | null }[];
}

/** `POST /admin/payments/:orderId/refund` — 본문 `{ mode, cause?, reason }`(`unused`의 `cause`는 `UnusedCause`). `pending`이면 거뒀는데 결제사의 답을 못 받았다(30분 안에 맞춘다) */
export interface RefundResponse { pending: boolean; payment: AdminPayOrderDetail }
/** `POST /admin/users/:uid/pay-unblock` — 본문 `{ reason, disputeId? }`, `disputeId`면 그 하나만 안 센다 */
export interface PayUnblockResponse { disputes: number }
/** `POST /admin/disputes/:id/judge` — 본문 `{ verdict, reason }`(「없다」면 손님에게 알리는 우편이 간다) · `POST /admin/disputes/:id/debt` — 본문 `{ reason }`. `gold`는 되돌린 · 남긴 빚 */
export interface DisputeActionResponse { gold: number }
