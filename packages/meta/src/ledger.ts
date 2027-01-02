/**
 * **변화 장부 · 이상 징후의 판정** (2026-11-12, 설계 `history/2026-11-12_이상징후_설계.md`).
 *
 * 계정을 쓰는 길은 전부 서버의 `transact()` 하나를 지난다. 거기서 쓰기 전 · 후의 계정을 이 파일에 넘기면
 *  · `ledgerValues()` — 감시하는 값만 뽑고
 *  · `ledgerDelta()` — 바뀐 만큼을 평평한 표(`{'gold': +300, 'cards.jo-un': +2}`)로 내고
 *  · `unexpectedIncreases()` — 그 길로는 늘 수 없는 값이 늘었는지 본다(① 출처 없는 변화).
 * `profileInvariants()`(② 불변식)과 `creationViolations()`(새 계정이 시작 꾸러미와 다른가)도 여기다.
 *
 * meta에 둔 까닭은 다른 규칙과 같다 — 시계 · DB 없이 `npm test`가 판정을 고정한다. 장부를 적고 점검을 돌리는 것은 서버다.
 */
import { GROWTH, OFFICERS, buildingById, itemById, officerById } from '@samchess/data';
import type { BuildingId } from '@samchess/data';
import type { OfficerId } from '@samchess/rules';
import { BUILD_CITY_LEVEL, MAX_CITY_LEVEL, initialBuildings } from './city.ts';
import { gachaDeckBase } from './gacha.ts';
import { createProfile, officerLevelCap } from './profile.ts';
import type { PlayerProfile } from './types.ts';
import type { Adjustment } from './admin.ts';

// ═══════════════════════════════════════════════════════════════
// 1. 감시하는 값
// ═══════════════════════════════════════════════════════════════

/**
 * 감시하는 값의 **묶음** — 「늘릴 수 있는 길」 표가 이 단위로 적힌다.
 *
 * | 묶음 | 칸 |
 * |---|---|
 * | `gold` · `grain` · `materials` · `cityLevel` | 같은 이름의 숫자 |
 * | `cards` | `cards.{장수}` — 여분 카드 |
 * | `pool` | `pool.{장수}` — 풀에 있으면 1 |
 * | `level` | `level.{장수}` — 풀에 있는 장수가 **Lv1 위로 올린 수**(새로 든 Lv1 장수는 0 — 풀에 드는 것과 레벨이 오르는 것을 가른다) |
 * | `buildings` | `buildings.{건물}` — 레벨 |
 * | `market` | `market.{아이템}` — 가진 것 + 들고 나간 것(들고 나가는 것은 옮김이라 합으로 본다) |
 * | `forge` | 옛 대장간 자루(`forge.{병기 키}`) — **2026-11-28에 없어졌다**(병기도 `market.*`의 낱개). 옛 장부 줄을 읽으려고 이름만 남긴다 |
 * | `collection` | `collection.{컬렉션}` — 채운 칸 수 |
 * | `surplus` | 잉여 카드 수 (2026-11-24) |
 * | `wire` | 가진 철조망 수 (2026-12-14) |
 * | `pass` | `pass.{시즌}` — 출정록 패스를 샀으면 1 (2026-12-26) |
 * | `merit` · `camp` | 중원의 전공 · `camp.{아이템}` — 군막 보관함 (2026-12-27, `camp.ts`) |
 * | `record` | `record.{갈래}/{모드}` — 계정 전적의 **승점**(랭킹의 정렬 값, 2026-11-12 — 저장 하나로 위조할 수 있었다) |
 */
export type LedgerGroup =
  | 'gold' | 'grain' | 'materials' | 'cityLevel'
  | 'cards' | 'pool' | 'level' | 'buildings' | 'market' | 'forge' | 'collection' | 'record' | 'surplus' | 'wire' | 'reset' | 'pass' | 'merit' | 'camp';

export const LEDGER_GROUPS: readonly LedgerGroup[] = [
  'gold', 'grain', 'materials', 'cityLevel',
  'cards', 'pool', 'level', 'buildings', 'market', 'forge', 'collection', 'record', 'surplus', 'wire', 'reset', 'pass', 'merit', 'camp',
];

/** 감시하는 값 — 평평한 표. 0인 칸은 없다(없는 것과 0을 같게 본다) */
export type LedgerValues = Readonly<Record<string, number>>;

/** 칸 이름의 묶음 — `cards.jo-un` → `cards` */
export const groupOf = (key: string): LedgerGroup => {
  const dot = key.indexOf('.');
  return (dot < 0 ? key : key.slice(0, dot)) as LedgerGroup;
};

/** 계정에서 감시하는 값만 뽑는다 */
export function ledgerValues(p: PlayerProfile): LedgerValues {
  const out: Record<string, number> = {};
  const put = (key: string, n: number | undefined): void => {
    if (typeof n === 'number' && n !== 0) out[key] = (out[key] ?? 0) + n;
  };
  put('gold', p.gold);
  put('grain', p.grain);
  put('materials', p.materials);
  put('cityLevel', p.cityLevel);
  put('surplus', p.surplusCards);
  put('wire', p.raidWire);
  // 무료 연구 초기화(2026-12-18) — 우편 · 관리자 지급으로만 는다
  put('reset.academy', p.freeResets?.academy);
  put('reset.forge', p.freeResets?.forge);
  // 산 패스(2026-12-26, `pass.ts`)
  if (p.pass?.boughtAt !== undefined) put(`pass.${p.pass.season}`, 1);
  for (const [id, n] of Object.entries(p.cards ?? {})) put(`cards.${id}`, n);
  for (const [id, inst] of Object.entries(p.roster ?? {})) {
    put(`pool.${id}`, 1);
    put(`level.${id}`, inst.level - 1);
  }
  for (const [id, lv] of Object.entries(p.buildings ?? {})) put(`buildings.${id}`, lv);
  for (const [id, n] of Object.entries(p.marketOwned ?? {})) put(`market.${id}`, n);
  for (const c of p.marketInPlay ?? []) put(`market.${c.item}`, 1);
  put('merit', p.jungwon?.merit);
  for (const [id, at] of Object.entries(p.jungwon?.items ?? {})) put(`camp.${id}`, at?.length);
  for (const [id, slots] of Object.entries(p.collection?.slots ?? {})) put(`collection.${id}`, slots.length);
  for (const [key, tally] of Object.entries(p.record ?? {})) put(`record.${key}`, tally.points);
  return out;
}

/** 바뀐 만큼 — `after − before`, 0인 칸은 뺀다. 바뀐 것이 없으면 `null`. `before`가 `null`이면 새 계정이다 */
export function ledgerDelta(before: LedgerValues | null, after: LedgerValues): Record<string, number> | null {
  const out: Record<string, number> = {};
  const keys = new Set([...Object.keys(before ?? {}), ...Object.keys(after)]);
  for (const k of keys) {
    const d = (after[k] ?? 0) - (before?.[k] ?? 0);
    if (d !== 0) out[k] = d;
  }
  return Object.keys(out).length ? out : null;
}

/**
 * **장부 밖에서 바뀐 만큼** — 그 계정 장부의 마지막 `after`와 지금 값의 차이(①-b). 군량은 뺀다 — 군량 충전만의 정산은 장부에 안 적어
 * 마지막 `after`와 늘 어긋난다. 같으면 `null`.
 */
export function outsideDelta(last: LedgerValues, now: LedgerValues): Record<string, number> | null {
  const d = ledgerDelta(last, now);
  if (!d) return null;
  const out = Object.fromEntries(Object.entries(d).filter(([k]) => groupOf(k) !== 'grain'));
  return Object.keys(out).length ? out : null;
}

/** 늘어난 묶음 */
export const increasedGroups = (delta: Readonly<Record<string, number>>): Set<LedgerGroup> =>
  new Set(Object.entries(delta).filter(([, d]) => d > 0).map(([k]) => groupOf(k)));

// ═══════════════════════════════════════════════════════════════
// 2. 늘릴 수 있는 길 — ① 출처 없는 변화
// ═══════════════════════════════════════════════════════════════

/** 전투가 주는 것 — 군량 · 재료 · 카드(처음 받은 장수는 풀에 든다 · Lv9 장수의 카드는 잉여 카드) · 이긴 판의 승점. **금화는 없다** */
const BATTLE: readonly LedgerGroup[] = ['grain', 'materials', 'cards', 'pool', 'record', 'surplus'];
/** 출정록의 칸이 주는 것 — 군량 MAX · 자재 · 철조망 · 아이템 · 카드(처음이면 풀, Lv9면 잉여) (2026-12-26, `pass.ts`) */
const PASS_SLOT: readonly LedgerGroup[] = ['grain', 'materials', 'wire', 'market', 'cards', 'pool', 'surplus'];
/** 결제 확정이 늘리는 것 — 금화(꾸러미 · 녹봉 · 스타트업 패키지) · 자재 · 장수(패키지) · 군량(녹봉을 산 순간 상한까지, 결정 32) · 패스와 그 순간 닿은 유료 칸 */
const PAY: readonly LedgerGroup[] = ['gold', 'pass', ...PASS_SLOT];

/** 아무것이나 — 관리자 지급 · 개발용 지급 · 우편 보상 */
const ANY: readonly LedgerGroup[] = LEDGER_GROUPS;

/**
 * **요청이 한 일(`action`)로 늘 수 있는 묶음** — 열쇠는 라우트(`{메서드} {경로}`, Fastify의 경로 그대로).
 *
 * 여기 없는 라우트로 감시하는 값이 늘면 징후다(GET도 — 읽기는 「요청이 한 일」이 없다. 읽는 순간의 정산은 `sync`다).
 * **모든 쓰기 라우트가 표에 있어야 한다** — 게임 API · 관리자 API의 쓰기 라우트를 훑는 회귀가 지킨다
 * (`server-api/test/ledgerSources.test.ts`). 줄이는 쪽은 안 본다 — 쓰는 길이 많고 해가 없다.
 * 값은 각 라우트가 부르는 meta 함수가 실제로 늘리는 것이고, 대표 함수는 `meta/test/ledger.test.ts`가 대조한다.
 */
export const ACTION_SOURCES: Readonly<Record<string, readonly LedgerGroup[]>> = {
  // 계정 — 저장은 서버 소유 칸을 버린다(`guardServerOwned`). 새 계정은 따로 본다(`creationViolations`)
  'PUT /profile': [],
  'DELETE /profile': [],
  // 계정째 지운다(2027-01-02, `accountErase.ts`) — 장부도 함께 사라진다
  'POST /account/delete': [],
  // 핑 — 녹봉 매일 금화 우편의 날을 적는다(2026-12-20, `stipendMail.ts`). 금화는 우편 받기에서 늘어 여기는 못 늘린다.
  // 닫힌 시즌의 못 받은 유료 칸도 우편으로 간다(2026-12-26, `passCloseMail.ts`)
  'POST /presence': [],
  'POST /enter': [],
  'POST /leave': [],
  // 대전 — 상대 찾기 · 시작은 군량을 낸다, 정산이 보상을 준다
  'POST /battle/ai-start': [],
  'POST /battle/ai-intents': [],
  'POST /battle/duel-reveal': [],
  // 끊긴 판에 다시 들어가며 서버의 재생 기억을 데운다 — 읽기만 한다(2026-12-18, `replayWarm.ts`)
  'POST /battle/warm': [],
  // 옛 전장 · 배수진은 전공 (2026-12-28)
  'POST /battle/ai-result': [...BATTLE, 'merit'],
  'POST /ruins/start': [],
  'POST /waves/start': [],
  'POST /siege/match': [],
  'POST /ladder/match': [],
  'POST /ladder/open': [],
  'POST /defense/seen': [],
  'POST /war/declare': [],
  'POST /war/:id/reply': [],
  'POST /war/:id/cancel': [],
  // 도적떼 — 이기면 보상, 지면 약탈(줄어듦)
  'POST /raid/start': [],
  'POST /raid/surrender': BATTLE,
  // 자동 전투 — 이겨도 보상이 없고 지면 군량만 준다. 늘리는 것이 없다
  'POST /raid/auto': [],
  'POST /raid/intents': [],
  'POST /raid/result': BATTLE,
  // 우편 — 보상은 관리자가 적은 것이다(`MailReward` = 지급의 종류)
  'POST /mail/:id/read': [],
  'POST /mail/:id/claim': ANY,
  // 도시
  // 증축이 고른 건물을 함께 올린다(2026-11-23 — 옛 `POST /city/build`가 합쳐졌다). 궁궐이 오르면 보관함의 장수가 풀로 든다
  'POST /city/upgrade': ['cityLevel', 'buildings', 'pool'],
  'POST /city/heal': [],
  // 안내의 선물 — 우편을 보낼 뿐이다. 늘리는 것은 우편 받기(2026-12-17)
  'POST /guide/gift': [],
  'POST /city/rename': [],
  // 대장간 연구 — 진열대를 열 뿐 보유를 늘리지 않는다(사는 것은 `/market/item`)
  'POST /forge/research': [],
  'POST /forge/cancel': [],
  'POST /forge/ack': [],
  'POST /forge/reset': [],
  'POST /collection/register': ['collection'],
  'POST /academy/research': [],
  'POST /academy/cancel': [],
  'POST /academy/ack': [],
  'POST /academy/reset': [],
  'POST /tutorial/complete': BATTLE,
  // 장터 — 금화를 내고 산다
  'POST /market/materials': ['materials'],
  'POST /market/grain': ['grain'],
  // 요양 — 금화를 내고 부상을 푼다(늘리는 감시 값이 없다) · 철조망 — 금화를 내고 철조망 하나 (2026-12-14)
  'POST /market/cure': [],
  'POST /market/wire': ['wire'],
  // 출정록(2026-12-26) — 칸 받기 · 금화로 사기(닿은 유료 칸을 함께)
  'POST /pass/claim': PASS_SLOT,
  'POST /pass/buy': ['pass', ...PASS_SLOT],
  'POST /market/item': ['market'],
  'POST /market/items': ['market'],
  // 군막 상점 — 전공을 내고 중원 아이템을 산다. 전공은 싸움터의 정산(`/battle/ai-result`)이 늘린다
  'POST /camp/item': ['camp'],
  // 가챠 — Lv9 장수의 카드는 잉여 카드 (2026-11-24)
  'POST /market/gacha': ['cards', 'pool', 'surplus'],
  // 잉여 카드로 모집 — 잉여 카드를 내고 보유 장수의 카드 1장(보관함 장수는 풀에 들 수 있다). 옛 `/market/recycle`을 대신한다
  'POST /market/surplus': ['cards', 'pool'],
  // 장수 — 레벨업은 카드를 쓰고, 재설계는 쓴 카드를 돌려준다
  'POST /officer/levelup': ['level', 'surplus'],
  'POST /officer/respec': ['cards'],
  // 결제 (2026-12-20, `server-api/src/pay/`) — 금화가 결제로 늘어나는 길은 확정 · 웹훅 둘이고, 둘 다 같은 `grantOrder()`를 부른다.
  // 장부 줄의 `ref`는 `pay:{주문}`이다. 주문 만들기 · 가짜 결제창의 [결제하기]는 계정을 안 바꾼다
  'POST /pay/order': [],
  // 녹봉 · 스타트업 패키지 — 금화 + 패키지의 자재 · 장수
  'POST /pay/confirm': PAY,
  // 환불 · 지불 거절도 이 길이다(2027-01-02, `pay/reverse.ts`) — 거둘 때 레벨업에 쓴 카드가 돌아오고, 이기면 거둔 것(레벨까지)이 돌아온다. 맞추기 작업도 이 이름으로
  'POST /pay/webhook/:provider': [...PAY, 'level'],
  // 결제창을 닫는다(2026-12-27) — 닫으려는 순간 이미 결제됐으면 그 자리에서 지급한다
  'POST /pay/close': PAY,
  'POST /pay/fake/:orderId': [],
  // 약관 동의 — 계정을 안 바꾼다(`consent.ts`)
  'POST /legal/consent': [],
  // 관리자의 환불 — 거두고, 결제사가 거절하면 되돌린다. 결제 막힘 풀기는 계정을 안 바꾼다
  'POST /admin/payments/:orderId/refund': [...PAY, 'level'],
  'POST /admin/users/:uid/pay-unblock': [],
  // 지불 거절의 판정을 「까닭이 있다」로 바꾸면 남긴 빚이 돌아온다 · 빚 남기기는 줄이기만
  'POST /admin/disputes/:id/judge': ['gold'],
  'POST /admin/disputes/:id/debt': [],
  // 개발용 — 운영에서 이 길로 바뀌면 언제나 징후다(`DEV_SOURCES`)
  'POST /dev/grant': ANY,
  // 서버 사이 — 대전 서버(Colyseus)가 부른다. 환불은 군량 · 들고 나간 아이템을 돌려준다
  'POST /internal/grain': ['grain', 'market'],
  'POST /internal/battle-result': BATTLE,
  'POST /internal/war/:id/open': [],
  // 선전포고 판 끝 · 사라진 방의 참가비 · 아이템 돌려주기 (2026-12-18 — 대전 서버가 갑자기 죽었을 때, `warFees.ts`)
  'POST /internal/war/:id/end': [],
  'POST /internal/war/orphans': ['grain', 'market'],
  // 비무대(2026-12-28, `arena.ts`) — 이기면 전공, 무효면 군량 · 중원 아이템. 시작도 한쪽이 거절되면 다른 쪽에 돌려준다
  'POST /internal/arena/seat': [],
  'POST /internal/arena/start': ['grain', 'camp'],
  // 영웅결집(`rally.ts`) — 앉기 · 장수 고르기는 읽기만 한다. 정산은 비무대의 `end`
  'POST /internal/rally/seat': [],
  'POST /internal/rally/hero': [],
  'POST /internal/rally/start': ['grain', 'camp'],
  'POST /internal/arena/end': ['grain', 'camp', 'merit'],
  'POST /internal/arena/orphans': ['grain', 'camp'],
  // 관리자 — 지급은 무엇이든(감사 로그가 남는다), 정리는 환불 · 방치 패배의 보상
  'POST /admin/users/:uid/adjust': ANY,
  'POST /admin/users/:uid/adjust/batch': ANY,
  'POST /admin/users/:uid/resolve': [...BATTLE, 'market'],
  'POST /admin/users/:uid/ban': [],
  'POST /admin/users/:uid/unban': [],
  'POST /admin/users/:uid/rename': [],
  'POST /admin/mail': [],
  'POST /admin/mail/:id/revoke': [],
  // 징후를 닫을 뿐 계정을 안 고친다
  'POST /admin/anomalies/:id/resolve': [],
  // 입장 문턱(2026-12-18) — 계정을 안 고친다
  'POST /admin/system/seat-cap': [],
  'POST /admin/system/room-cap': [],
  'POST /admin/system/maintenance': [],
  'POST /admin/system/maintenance/:id/cancel': [],
  // 계정을 지운다 — 늘릴 것이 없다(장부 줄도 함께 지워진다)
  'POST /admin/users/:uid/delete': [],
  'POST /admin/users/delete-batch': [],
};

/** 운영에서는 쓰이면 안 되는 길 */
export const DEV_SOURCES: readonly string[] = ['POST /dev/grant'];

/**
 * **읽는 순간의 정산(`sync`)으로 늘 수 있는 묶음** — 길이 아니라 **무엇이 정산됐나**로 본다(`syncAtServer`).
 *  · 군량은 시간으로 늘 찬다
 *  · 전투 보상은 AI 대전 · 도적떼가 그 순간 정산됐을 때만(60분 방치 패배 · 도적떼 자동 항복 · 점검으로 무효 + 환불)
 */
export function syncAllowed(before: PlayerProfile, after: PlayerProfile): Set<LedgerGroup> {
  const ok = new Set<LedgerGroup>(['grain']);
  // 매월 채움(2026-12-20, `stipend.ts`)은 군량이라 위 줄이 덮는다. 녹봉 매일 금화는 정산이 아니라 우편이다
  const aiSettled = before.aiBattle?.status === 'fighting' && after.aiBattle?.status !== 'fighting';
  const raidSettled = JSON.stringify(before.raid ?? null) !== JSON.stringify(after.raid ?? null);
  if (aiSettled || raidSettled) for (const g of [...BATTLE, 'market'] as LedgerGroup[]) ok.add(g);
  // 점검으로 무효가 된 옛 전장은 들고 간 중원 아이템을 돌려준다 (2026-12-28)
  if (aiSettled && before.aiBattle?.ruins) ok.add('camp');
  // 배수진은 끊긴 채 시간이 지나거나 점검으로 무효가 되어도 넘긴 Wave만큼 전공을 받는다
  if (aiSettled && before.aiBattle?.waves) { ok.add('camp'); ok.add('merit'); }
  // 점검으로 물러간 도적떼는 친 철조망을 돌려준다(`raid.ts`의 `withdraw`, 2026-12-18)
  if (raidSettled && after.raid?.status === 'withdrawn') ok.add('wire');
  return ok;
}

/**
 * **그 길로는 늘 수 없는 묶음** — 비었으면 정상. `action`은 라우트로(`ACTION_SOURCES` — 표에 없는 라우트는 아무것도 못 늘린다),
 * `sync`는 정산된 것으로(`syncAllowed`) 본다.
 */
export function unexpectedIncreases(
  delta: Readonly<Record<string, number>>,
  allowed: ReadonlySet<LedgerGroup> | readonly LedgerGroup[],
): LedgerGroup[] {
  const ok = new Set(allowed);
  return [...increasedGroups(delta)].filter((g) => !ok.has(g));
}

// ═══════════════════════════════════════════════════════════════
// 3. 새 계정 — 시작 꾸러미와 같은가
// ═══════════════════════════════════════════════════════════════

/**
 * **새 계정이 시작 꾸러미 밖의 것을 들고 왔나** — 첫 `PUT /profile`은 클라이언트가 만든 계정을 그대로 받는다(2026-11-12 기준).
 * `createProfile()`이 내는 것과 견주어 다른 칸을 돌려준다(비었으면 정상). 장수는 「등급마다 한 명 · Lv1 · 카드 없음」이면
 * 누구든 된다 — 시드는 클라이언트가 골라서 같은 사람을 다시 만들 수 없다.
 */
export function creationViolations(p: PlayerProfile): string[] {
  const start = ledgerValues(createProfile(p.cityName ?? '', 1));
  const got = ledgerValues(p);
  const bad: string[] = [];
  for (const k of new Set([...Object.keys(start), ...Object.keys(got)])) {
    const g = groupOf(k);
    if (g === 'pool' || g === 'level') continue;
    // 군량은 시작 값 이하면 된다(첫 저장 전에 판을 열어 참가비를 냈을 수 있다)
    if (g === 'grain' ? (got[k] ?? 0) > (start[k] ?? 0) : (got[k] ?? 0) !== (start[k] ?? 0)) bad.push(k);
  }
  const roster = Object.values(p.roster ?? {});
  const grades = roster.map((i) => officerById.get(i.officer)?.grade).sort().join('');
  if (roster.length !== 5 || grades !== 'ABCDS' || roster.some((i) => i.level !== 1)) bad.push('pool');
  return bad;
}

// ═══════════════════════════════════════════════════════════════
// 4. 불변식 — ② 있을 수 없는 상태
// ═══════════════════════════════════════════════════════════════

/** 불변식 위반 한 줄 — `code`가 종류, `key`가 어느 칸 */
/**
 * 불변식의 종류 — 관리자 화면이 이름을 붙인다(`Record<InvariantCode, …>` — 늘면 그 화면의 typecheck가 깨진다).
 * `shape`는 판정 자체가 던진 것(저장된 값이 모양부터 어긋났다 — 서버의 점검이 낸다)
 */
export type InvariantCode =
  | 'negative' | 'cityLevel' | 'unknownId' | 'buildingLevel' | 'rosterSize' | 'level' | 'growth' | 'levelCap' | 'gacha' | 'shape';

export interface InvariantBreak { code: InvariantCode; key: string; detail?: string }

const isCount = (n: unknown): boolean => typeof n === 'number' && Number.isInteger(n) && n >= 0;
const isAmount = (n: unknown): boolean => typeof n === 'number' && Number.isFinite(n) && n >= 0;

/**
 * **있을 수 없는 상태** — 비었으면 정상. 상한은 숫자를 새로 적지 않고 데이터 · 기존 함수에서 낸다.
 * 군량의 상한은 안 본다 — 시장 구매 · 전투 보상 · 환불 · 지급이 상한을 넘겨 줄 수 있다.
 */
export function profileInvariants(p: PlayerProfile): InvariantBreak[] {
  const out: InvariantBreak[] = [];
  const add = (code: InvariantCode, key: string, detail?: string): void => {
    out.push(detail === undefined ? { code, key } : { code, key, detail });
  };
  // 잔액 — 군량은 시간 충전이 소수를 낼 수 있어(컬렉션 요율) 정수를 안 묻는다
  // 음수 금화는 환불 · 지불 거절이 남긴 빚일 때만 정상이다(`payDebt`)
  if (!isCount(p.gold) && !(p.payDebt && Number.isInteger(p.gold))) add('negative', 'gold', String(p.gold));
  if (!isCount(p.materials)) add('negative', 'materials', String(p.materials));
  if (!isAmount(p.grain)) add('negative', 'grain', String(p.grain));
  // 도시 레벨
  if (!Number.isInteger(p.cityLevel) || p.cityLevel < 1 || p.cityLevel > MAX_CITY_LEVEL) add('cityLevel', 'cityLevel', String(p.cityLevel));
  // 건물 — 최대 레벨, 그리고 도시가 짓는 레벨에 못 닿았으면 처음 그대로
  const initial = initialBuildings();
  for (const [id, lv] of Object.entries(p.buildings ?? {})) {
    const data = buildingById.get(id as BuildingId);
    if (!data) { add('unknownId', `buildings.${id}`); continue; }
    if (!isCount(lv) || lv > data.maxLevel) add('buildingLevel', `buildings.${id}`, `${lv} > ${data.maxLevel}`);
    else if (p.cityLevel < BUILD_CITY_LEVEL && lv !== initial[id as BuildingId]) add('buildingLevel', `buildings.${id}`, `도시 Lv${p.cityLevel}에서 ${lv}`);
  }
  // 장수 — 있는 장수 · 레벨 범위 · 성장 스택의 짝(CLAUDE.md 「`growth.length === level − 1`은 언제나 참」)
  const roster = Object.entries(p.roster ?? {});
  if (roster.length > OFFICERS.length) add('rosterSize', 'pool', `${roster.length} > ${OFFICERS.length}`);
  for (const [id, inst] of roster) {
    if (!officerById.has(id as OfficerId) || inst.officer !== id) { add('unknownId', `pool.${id}`); continue; }
    if (!Number.isInteger(inst.level) || inst.level < 1 || inst.level > GROWTH.maxLevel) add('level', `level.${id}`, String(inst.level));
    else if ((inst.growth?.length ?? 0) !== inst.level - 1) add('growth', `level.${id}`, `Lv${inst.level} · 성장 ${inst.growth?.length ?? 0}`);
    // 도시가 허락하는 레벨을 넘었다 — 레벨업만 레벨을 올리고, 레벨업은 이 상한을 먼저 본다(`canLevelUp`)
    if (Number.isInteger(inst.level) && inst.level > officerLevelCap(p)) add('levelCap', `level.${id}`, `Lv${inst.level} > 도시 Lv${p.cityLevel}의 상한 ${officerLevelCap(p)}`);
  }
  for (const [id, n] of Object.entries(p.cards ?? {})) {
    if (!officerById.has(id as OfficerId)) add('unknownId', `cards.${id}`);
    else if (!isCount(n)) add('negative', `cards.${id}`, String(n));
  }
  // 아이템 · 병기
  for (const [id, n] of Object.entries(p.marketOwned ?? {})) {
    if (!itemById.has(id)) add('unknownId', `market.${id}`);
    else if (!isCount(n)) add('negative', `market.${id}`, String(n));
  }
  // 가챠 — 뽑은 수가 덱보다 클 수 없다
  const drawn = p.gachaPool?.drawn ?? 0;
  if (!isCount(drawn) || drawn > gachaDeckBase().length) add('gacha', 'gachaPool', `${drawn} > ${gachaDeckBase().length}`);
  return out;
}


// ═══════════════════════════════════════════════════════════════
// 5. 거절 — ④ 수상한 시도
// ═══════════════════════════════════════════════════════════════

/**
 * **지켜보는 거절과 문턱** — 같은 계정에서 1시간 안에 이만큼 나면 징후다(기획자 확정 2026-11-12).
 * 정상 클라이언트로는 거의 안 나오는 것만 둔다 — 참가비 모자람 같은 평범한 거절은 안 센다.
 */
export const REJECT_WATCH: Readonly<Record<string, number>> = {
  // 대결의 공개를 사람이 적었다 — 정상 클라이언트는 절대 안 보낸다(GDD §3.11 R16)
  'ai.revealByServer': 1,
  // 재생이 결말과 안 맞는다 — 버전이 엇갈린 판 하나는 있을 수 있다
  'ai.replayFailed': 2,
  'raid.replayFailed': 2,
  // 수 덧붙이기 거절 — 네트워크 재전송으로 가끔 난다
  'ai.intentsRejected': 5,
  'ai.intentsGap': 5,
  'raid.intentsRejected': 5,
  'raid.intentsGap': 5,
  // 가진 것보다 많이 들려 보낸 저장 — 서버가 걷어 냈다(`fitCarry`). 판 시작 직후의 낡은 저장 한두 번은 정상이다
  'market.overCarry': 3,
};

// ── 지급 대조 (2026-11-12) ─────────────────────────────────────
//
// 관리자 지급(감사 로그 `adjust.*`의 `params` = `Adjustment`) · 우편 받기(그 우편의 `rewards`)가 **약속한 양**과, 같은 쓰기의 장부 줄이
// **실제로 바꾼 양**을 견준다. 감사 로그 · 장부 줄은 같은 트랜잭션이라 서로를 가리킨다(`account_ledger.ref` = `audit:{id}` · `mail:{id}`).

/** 대조의 칸 — 장부 칸을 접는다: 장수 본체(`pool.X`, 카드가 풀에 들어간 한 장)는 `cards.X`, 병기 자루(`forge.X#n`)는 `forge.X` */
export function grantKey(key: string): string | null {
  const g = groupOf(key);
  if (g === 'gold' || g === 'grain' || g === 'materials' || g === 'wire') return g;
  if (g === 'cards' || g === 'market') return key;
  if (g === 'pool') return `cards.${key.slice(5)}`;
  if (g === 'forge') return key.split('#')[0]!;
  return null;   // 레벨 · 건물 · 전적 … — 지급이 바꾸는 칸이 아니다
}

/** 약속한 양 — 지급 · 우편 보상 여럿을 대조의 칸으로 */
export function grantExpected(adjs: readonly Adjustment[]): Record<string, number> {
  const out: Record<string, number> = {};
  const add = (k: string, n: number): void => { out[k] = (out[k] ?? 0) + n; if (out[k] === 0) delete out[k]; };
  for (const a of adjs) {
    switch (a.kind) {
      case 'gold': case 'grain': case 'materials': case 'wire': add(a.kind, a.delta); break;
      case 'cards': add(`cards.${a.officer}`, a.delta); break;
      case 'item': add(`market.${a.item}`, a.delta); break;
      // 병기도 보관함의 낱개다(2026-11-28)
      case 'equipmentGrant': add(`market.${a.equipmentId}`, a.count); break;
      case 'building': break; // 재화가 아니다 — 지급 대조는 건물을 안 견준다(`grants.ts`가 그 줄을 뺀다)
    }
  }
  return out;
}

/** 실제로 바뀐 양 — 장부 줄의 `delta`를 대조의 칸으로 접는다(지급과 무관한 칸은 버린다) */
export function grantActual(delta: Readonly<Record<string, number>>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, n] of Object.entries(delta)) {
    const g = grantKey(k);
    if (!g) continue;
    out[g] = (out[g] ?? 0) + n;
    if (out[g] === 0) delete out[g];
  }
  return out;
}

/**
 * 대조 결과 — `ok` 같다 · `capped` 군량만 창고 상한에 걸려 덜 들어갔다(우편 받기의 규칙) · `missing` 약속은 있는데 계정이 안 바뀌었다 ·
 * `mismatch` 양이 다르다 · `orphan` 계정은 지급 길로 바뀌었는데 짝인 감사 로그 · 우편이 없다 ·
 * `before` 변화 장부가 생기기 전(2026-11-12)의 지급이라 견줄 장부 줄이 없다 — 징후가 아니다
 */
export type GrantStatus = 'ok' | 'capped' | 'missing' | 'mismatch' | 'orphan' | 'before';

/** 견준다 — `actual`이 `null`이면 그 쓰기의 장부 줄이 없다 */
export function grantStatus(expected: Readonly<Record<string, number>>, actual: Readonly<Record<string, number>> | null): GrantStatus {
  if (!actual || Object.keys(actual).length === 0) return Object.keys(expected).length ? 'missing' : 'ok';
  let capped = false;
  for (const k of new Set([...Object.keys(expected), ...Object.keys(actual)])) {
    const e = expected[k] ?? 0, a = actual[k] ?? 0;
    if (e === a) continue;
    if (k === 'grain' && e > 0 && a >= 0 && a < e) { capped = true; continue; }
    return 'mismatch';
  }
  return capped ? 'capped' : 'ok';
}

/** 지급 길 — 이 길로 쓴 장부 줄은 짝(감사 로그 · 우편 · 출정록의 칸 `passRef`)이 있어야 한다 */
export const GRANT_SOURCES: Readonly<Record<string, 'audit' | 'mail' | 'pass'>> = {
  'POST /admin/users/:uid/adjust': 'audit',
  'POST /admin/users/:uid/adjust/batch': 'audit',
  'POST /mail/:id/claim': 'mail',
  'POST /pass/claim': 'pass',
  'POST /pass/buy': 'pass',
};
