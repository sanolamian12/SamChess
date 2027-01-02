/**
 * **결제를 되돌린다 — 준 것을 거두고, 되돌린 것이 풀리면 돌려준다** (2027-01-02, 수익 모델 ③-3 · 로드맵 결정 43).
 *
 * 환불 · 지불 거절이 확정된 주문에서 서버(`server-api/src/pay/reverse.ts`)가 부른다. 주문마다 **준 것**(`Given`)을 적어 두고 그만큼만 거두며,
 * 실제로 **거둔 것**(`Taken`)을 적어 두었다가 지불 거절에서 이기거나 환불이 실패하면 그만큼 돌려준다.
 *
 * | 상품 | 거두는 것 |
 * |---|---|
 * | 금화 | 그 금화 |
 * | 녹봉 | 산 순간의 금화 + 받은 매일 금화 · 남은 날(군량은 안 본다) |
 * | 패키지 | 금화 · 자재(남은 만큼) · **장수까지**(01-02 기획자) — 레벨업에 쓴 제 카드는 여분 카드로 돌아온다 |
 * | 패스 | 유료 길을 멈춘다(받은 칸은 그대로) |
 *
 * **안 쓴 만큼**(01-02 기획자, 결정 43 ①을 바꿈) — 금화와 녹봉은 낸 값에 비례해 돌려준다(`refundCheck`의 `share`). 패키지 · 패스는 나눌 수 없어 하나도 안 썼을 때만.
 *
 * **거두는 것은 언제나 남은 만큼이다.** **빚**은 카드사에 청한 취소에 정당한 까닭이 없다고 관리자가 판정하고, 알린 뒤 14일이 지나야 남긴다(`leaveDebt`).
 * 얻는 모든 금화가 그대로 빚을 메우고, 쓰기는 「금화가 모자란다」로 막힌다. 음수는 `payDebt`가 있을 때만 정상이다 — 없으면 되접기가 0으로 자르고 불변식이 징후를 낸다.
 *
 * 순수 함수다 — 시각은 밖에서 받는다.
 */
import type { OfficerId } from '@samchess/rules';
import { REFUND_DAYS } from './legal.ts';
import { migrateProfile } from './migrate.ts';
import { isPackId, packOfficers } from './packs.ts';
import { PASS_SLOTS } from './pass.ts';
import { passOwed } from './passScore.ts';
import { cardsSpentOn, gainCard, isSurplusOfficer, poolSeatsFree } from './profile.ts';
import type { ProductKind } from './payment.ts';
import { gameDay } from './day.ts';
import { STIPEND_DAYS, STIPEND_GOLD_DAILY, STIPEND_GOLD_NOW, STIPEND_MS, stipendUntil } from './stipend.ts';
import type { OfficerInstance, PlayerProfile } from './types.ts';

const DAY_MS = 86_400_000;

/** 패키지의 장수가 들어온 꼴 — 새 장수(`pool`) · 여분 카드 · 잉여 카드 · 우편(자리가 없었다) */
export type OfficerCame = 'pool' | 'card' | 'surplus' | 'mail';
export interface GivenOfficer { officer: OfficerId; as: OfficerCame }

/** 주문이 준 것 — 지급하는 트랜잭션이 적는다(`payment_orders.given`) */
export interface Given {
  gold: number;
  materials?: number;
  officers?: GivenOfficer[];
  /** 이 30일권의 구간 — 그 사이의 매일 금화가 이 주문의 것이다 */
  stipend?: { from: number; until: number };
  /** 패스의 시즌 */
  season?: string;
  /** 살 때 이미 받아 둔 유료 칸의 가장 높은 번호 — 환불받고 다시 산 사람만 */
  passFrom?: number;
}

/** 거둔 장수 — 레벨이 있던 장수면 그때의 모습과, 되감으며 여분 카드로 돌려준 수(이기면 둘을 도로 맞바꾼다) */
export interface TakenOfficer extends GivenOfficer { inst?: OfficerInstance; refunded?: number }

/** 거둔 것 — 돌려줄 때 이만큼만 */
export interface Taken {
  gold: number;
  /** `gold` 가운데 빚으로 남긴 몫 — 판정이 바뀌면 이만큼만 되돌린다 */
  debt?: number;
  /** 아직 안 받은 우편으로 있던 매일 금화 — 우편을 회수했다 */
  mailGold?: number;
  materials?: number;
  officers?: TakenOfficer[];
  stipendMs?: number;
  pass?: { season: string; boughtAt: number };
  /** 다시 살 수 있게 지운 묶음 */
  pack?: string;
}

/** 지급 앞뒤의 계정에서 「준 것」을 낸다 */
export function givenOf(before: PlayerProfile, after: PlayerProfile, product: { id: string; kind: ProductKind }, mailed: readonly OfficerId[]): Given {
  const given: Given = { gold: after.gold - before.gold };
  if (product.kind === 'starter' && isPackId(product.id)) {
    given.materials = after.materials - before.materials;
    given.officers = packOfficers(product.id).map((officer) => ({
      officer,
      as: mailed.includes(officer) ? 'mail' : !before.roster[officer] ? 'pool' : isSurplusOfficer(before, officer) ? 'surplus' : 'card',
    }));
  }
  if (product.kind === 'stipend') {
    const until = stipendUntil(after)!;
    given.stipend = { from: until - STIPEND_MS, until };
  }
  if (product.kind === 'pass' && after.pass) {
    given.season = after.pass.season;
    const from = Math.max(0, ...after.pass.paid);
    if (from > 0) given.passFrom = from;
  }
  return given;
}

/** 우편의 사정 — 서버가 표에서 읽어 넣는다(계정에는 없다) */
export interface MailFacts {
  /** 받은 · 아직 안 받은 녹봉 매일 금화 */
  dailyClaimed: number;
  dailyWaiting: number;
  /** 못 든 장수의 우편을 받았나 */
  packClaimed: boolean;
}
export const NO_MAIL: MailFacts = { dailyClaimed: 0, dailyWaiting: 0, packClaimed: false };

// ── 사람이 청하는 환불 — 할 수 있나 ────────────────────────────

/** 왜 안 되나 — 관리자 화면이 이름을 붙인다(`Record<RefundBlock, …>`) */
export type RefundBlock = 'late' | 'goldSpent' | 'materialsSpent' | 'officerUsed' | 'passClaimed' | 'passClosed' | 'noRecord';
export interface RefundCheck {
  ok: boolean;
  blocks: RefundBlock[];
  /** 이때까지 청할 수 있다 */
  until: number;
  /** 받은 금화 · 지금 금화 */
  gold: { need: number; have: number };
  /** 돌려줄 몫(0 ~ 1) — 낸 값에 곱한다(`refundDue`). 금화 · 녹봉 · 패스만 1보다 작을 수 있다 */
  share: number;
}

/** 그 장수를 썼나 — 레벨을 올렸거나 · 다쳤거나 · 산 뒤의 대전 이력에 섰다. AI 대전은 이력에 안 남아 안 보인다 */
function officerUsed(p: PlayerProfile, g: GivenOfficer, sinceMs: number, mail: MailFacts): boolean {
  if (g.as === 'mail' && !mail.packClaimed) return false;
  if (g.as === 'surplus') return (p.surplusCards ?? 0) < 1;
  if (g.as === 'card') return (p.cards[g.officer] ?? 0) < 1;
  const inst = p.roster[g.officer];
  if (!inst) return true;
  return inst.level > 1 || inst.injuredAt !== undefined || p.matches.some((m) => m.at >= sinceMs && m.picks.some((x) => x.officer === g.officer));
}

/**
 * 안 쓴 몫 — 금화는 남은 금화 ÷ 산 금화, 녹봉은 (받은 금화 가운데 남은 것 + 아직 안 온 날의 금화) ÷ 30일 동안의 금화.
 * 남은 날은 온전한 하루만 세고, 오늘 몫을 아직 안 보냈으면 하루를 더한다.
 * 패스는 (20 − 받은 유료 칸의 가장 높은 번호) ÷ 20 (2027-01-02 기획자). 환불받고 다시 산 것이면 살 때 이미 받아 둔 칸은 빼고 잰다
 */
function unusedShare(p: PlayerProfile, kind: ProductKind, given: Given, mail: MailFacts, nowMs: number): number {
  const left = Math.min(Math.max(p.gold, 0), given.gold + mail.dailyClaimed);
  if (kind === 'gold') return given.gold > 0 ? left / given.gold : 0;
  if (kind === 'pass') {
    const from = given.passFrom ?? 0;
    return from >= PASS_SLOTS ? 1 : (PASS_SLOTS - Math.max(from, ...(p.pass?.paid ?? []))) / (PASS_SLOTS - from);
  }
  if (kind !== 'stipend' || !given.stipend) return 1;
  const ahead = given.stipend.until - Math.max(nowMs, given.stipend.from);
  const today = p.stipend?.goldDay === gameDay(nowMs) ? 0 : 1;
  const days = ahead > 0 ? Math.min(STIPEND_DAYS, Math.floor(ahead / DAY_MS) + today) : 0;
  return Math.min(1, (left + mail.dailyWaiting + days * STIPEND_GOLD_DAILY) / (STIPEND_GOLD_NOW + STIPEND_DAYS * STIPEND_GOLD_DAILY));
}

/** 돌려줄 금액 — 결제사가 받은 금액(그 통화의 최소 단위)에서 */
export const refundDue = (charged: number, share: number | null): number => (share === null || share >= 1 ? charged : Math.max(1, Math.round(charged * share)));

/**
 * **14일 안 · 안 쓴 만큼**(결정 43 ①, 01-02에 비례로 바뀜) — 패키지는 하나도 안 썼을 때만, 닫힌 시즌의 패스는 안 된다. 화면은 이 답을 그대로 보인다.
 * `anytime` — 게임 종료 · 영구 정지 · 바뀐 약관 거절이라 14일을 안 본다
 */
export function refundCheck(
  p: PlayerProfile, order: { kind: ProductKind; grantedAt: number; given: Given | null }, mail: MailFacts, nowMs: number, anytime = false,
): RefundCheck {
  const until = order.grantedAt + REFUND_DAYS * DAY_MS;
  const given = order.given;
  const need = (given?.gold ?? 0) + mail.dailyClaimed;
  const blocks: RefundBlock[] = [];
  const share = given ? unusedShare(p, order.kind, given, mail, nowMs) : 0;
  if (nowMs > until && !anytime) blocks.push('late');
  if (!given) blocks.push('noRecord');
  else {
    if (order.kind === 'gold' || order.kind === 'stipend' ? share <= 0 : p.gold < need) blocks.push('goldSpent');
    if (p.materials < (given.materials ?? 0)) blocks.push('materialsSpent');
    if (given.officers?.some((g) => officerUsed(p, g, order.grantedAt, mail))) blocks.push('officerUsed');
    if (order.kind === 'pass') {
      if (!p.pass || p.pass.season !== given.season || p.pass.closed || passOwed(p, nowMs)) blocks.push('passClosed');
      else if (share <= 0) blocks.push('passClaimed');
    }
  }
  return { ok: blocks.length === 0, blocks, until, gold: { need, have: p.gold }, share };
}

// ── 거두기 ──────────────────────────────────────────────────

/** 장수 한 장을 거둔다 — 거둘 것이 없으면 `null` */
function takeOfficer(p: PlayerProfile, g: GivenOfficer, mail: MailFacts): { p: PlayerProfile; inst?: OfficerInstance; refunded?: number } | null {
  // 우편으로 기다리던 장수 — 안 받았으면 서버가 우편을 회수하고, 받았으면 새 장수로 든 것으로 본다
  if (g.as === 'mail' && !mail.packClaimed) return { p };
  const inst = p.roster[g.officer];
  const have = p.cards[g.officer] ?? 0;
  // 우편을 받을 때 이미 거느리던 장수면 여분 카드로 들어갔다 — 그 카드부터
  const asCard = g.as === 'mail' && have > 0;
  const put = (n: number): Record<OfficerId, number> => {
    const { [g.officer]: _old, ...rest } = p.cards;
    return n > 0 ? { ...rest, [g.officer]: n } : rest;
  };
  if ((g.as === 'pool' || g.as === 'mail') && !asCard) {
    if (!inst) return null;
    const { [g.officer]: _gone, ...roster } = p.roster;
    // 레벨업에 쓴 카드는 이 묶음이 준 것이 아니다 — 여분 카드로 돌려준다(재설계와 같은 셈). 그 카드가 있으면 되접기가 한 장으로 장수를
    // Lv1로 다시 들인다 — 이 묶음을 안 샀을 때와 같다(제 카드로 얻은 장수)
    const refunded = cardsSpentOn(inst.level);
    return { p: { ...p, roster, cards: put(have + refunded) }, inst, refunded };
  }
  if (have > 0) return { p: { ...p, cards: put(have - 1) } };
  if ((p.surplusCards ?? 0) > 0 && (g.as === 'surplus' || (inst && isSurplusOfficer(p, g.officer)))) {
    return { p: { ...p, surplusCards: p.surplusCards! - 1 } };
  }
  if (g.as === 'card' && inst && inst.level > 1) {
    // 카드를 레벨업에 썼다 — 되감아 한 장을 뺀다
    const refunded = cardsSpentOn(inst.level) - 1;
    return { p: { ...p, roster: { ...p.roster, [g.officer]: { ...inst, level: 1, growth: [] } }, cards: put(refunded) }, inst, refunded };
  }
  return null;
}

/**
 * 주문이 준 것을 남은 만큼 거둔다. `again` — 그 묶음을 다시 살 수 있게 하나(관리자의 환불만).
 * **부르기 전에 그 순간까지 정산돼 있어야 한다**(녹봉의 남은 날이 준다 — 요율이 바뀌는 자리).
 */
export function reclaim(
  profile: PlayerProfile, order: { productId: string; given: Given }, mail: MailFacts, opts: { again: boolean }, nowMs: number,
): { profile: PlayerProfile; taken: Taken } {
  const { given, productId } = order;
  const want = given.gold + mail.dailyClaimed;
  const gold = Math.min(Math.max(profile.gold, 0), want);
  const taken: Taken = { gold };
  let p: PlayerProfile = { ...profile, gold: profile.gold - gold };
  if (mail.dailyWaiting > 0) taken.mailGold = mail.dailyWaiting;
  if (given.materials) {
    taken.materials = Math.min(p.materials, given.materials);
    p = { ...p, materials: p.materials - taken.materials };
  }
  if (given.officers) {
    taken.officers = [];
    for (const g of given.officers) {
      const got = takeOfficer(p, g, mail);
      if (!got) continue;
      p = got.p;
      taken.officers.push({ ...g, ...(got.inst && got.refunded !== undefined ? { inst: got.inst, refunded: got.refunded } : {}) });
    }
  }
  if (given.stipend && p.stipend) {
    const now = Math.floor(nowMs);
    const until = p.stipend.until > now ? Math.max(now, p.stipend.until - STIPEND_MS) : p.stipend.until;
    taken.stipendMs = p.stipend.until - until;
    p = { ...p, stipend: { ...p.stipend, until, passes: Math.max(0, (p.stipend.passes ?? 0) - 1) } };
  }
  if (given.season && p.pass?.season === given.season && p.pass.boughtAt !== undefined) {
    const { boughtAt, ...rest } = p.pass;
    taken.pass = { season: given.season, boughtAt };
    p = { ...p, pass: rest };
  }
  if (opts.again && isPackId(productId) && p.packs?.[productId] !== undefined) {
    const { [productId]: _old, ...packs } = p.packs;
    taken.pack = productId;
    p = { ...p, packs };
  }
  return { profile: settled(p), taken };
}

/** 빚 표지를 맞추고, 빠진 장수를 가리키던 칸(부대 · 파수꾼 · 들려 보낼 것 …)을 되접기가 걷게 한다 */
function settled(p: PlayerProfile): PlayerProfile {
  const { payDebt: _old, ...rest } = p;
  const next = migrateProfile(p.gold < 0 ? { ...rest, payDebt: true } : rest);
  if (!next) throw new Error('거둔 계정을 되접지 못했다');
  return next;
}

// ── 빚 ──────────────────────────────────────────────────────

/** 이미 써서 못 거둔 금화 */
export const shortfall = (given: Given, mail: MailFacts, taken: Taken): number => Math.max(0, given.gold + mail.dailyClaimed - taken.gold);

/** 못 거둔 금화를 빚으로 남긴다 — 판정 · 14일은 부르는 쪽이 본다. 지불 거절에서 이기면 `giveBack`이 함께 돌려준다 */
export function leaveDebt(profile: PlayerProfile, taken: Taken, short: number): { profile: PlayerProfile; taken: Taken } {
  return { profile: settled({ ...profile, gold: profile.gold - short }), taken: { ...taken, gold: taken.gold + short, debt: short } };
}

/** 빚을 거둬들인다 — 정당한 까닭이 있었다고 판정이 바뀌었다 */
export function forgiveDebt(profile: PlayerProfile, taken: Taken): { profile: PlayerProfile; taken: Taken } {
  const { debt = 0, ...rest } = taken;
  return { profile: settled({ ...profile, gold: profile.gold + debt }), taken: { ...rest, gold: taken.gold - debt } };
}

// ── 돌려주기 ────────────────────────────────────────────────

/**
 * 거둘 때의 모습으로 되돌린다 — 그때 돌려준 카드를 도로 걷고 레벨 · 성장을 살린다(부상은 안 되살린다).
 * 그 사이 카드를 썼거나 같은 장수를 새로 키웠거나 자리가 없으면 `null` — 부르는 쪽이 카드 한 장으로 준다
 */
function restoreOfficer(p: PlayerProfile, officer: OfficerId, inst: OfficerInstance, refunded: number): PlayerProfile | null {
  const now = p.roster[officer];
  // 장수째 거뒀는데 지금 Lv1로 서 있으면(돌려준 카드로 다시 들었다) 그 한 장도 센다. 되감기만 한 것이면 그 장수는 처음부터 있던 이다
  const have = (p.cards[officer] ?? 0) + (now && refunded === cardsSpentOn(inst.level) ? 1 : 0);
  if (have < refunded || (now ? now.level > 1 : poolSeatsFree(p) < 1)) return null;
  const { injuredAt: _hurt, healingAt: _heal, healCut: _cut, ...well } = inst;
  const { [officer]: _old, ...cards } = p.cards;
  const left = have - refunded;
  return { ...p, roster: { ...p.roster, [officer]: well }, cards: left > 0 ? { ...cards, [officer]: left } : cards };
}

/** 거둔 것을 돌려준다 — 지불 거절에서 이겼거나 환불이 실패했다. `mailed`는 궁궐에 자리가 없어 우편으로 보낼 장수 */
export function giveBack(profile: PlayerProfile, productId: string, taken: Taken, nowMs: number): { profile: PlayerProfile; mailed: OfficerId[] } {
  const now = Math.floor(nowMs);
  let p: PlayerProfile = { ...profile, gold: profile.gold + taken.gold + (taken.mailGold ?? 0), materials: profile.materials + (taken.materials ?? 0) };
  const mailed: OfficerId[] = [];
  for (const { officer, inst, refunded } of taken.officers ?? []) {
    const back = inst && restoreOfficer(p, officer, inst, refunded ?? 0);
    if (back) p = back;
    else if (p.roster[officer] || poolSeatsFree(p) > 0) p = gainCard(p, officer, 1, null);
    else mailed.push(officer);
  }
  if (taken.stipendMs !== undefined) {
    p = { ...p, stipend: { ...p.stipend, until: Math.max(stipendUntil(p) ?? 0, now) + taken.stipendMs, passes: (p.stipend?.passes ?? 0) + 1 } };
  }
  // 그 사이 새 시즌이 시작됐으면 돌려줄 길이 없다 — 지난 시즌의 기록은 이미 덮였다
  const pass = taken.pass;
  if (pass && p.pass?.season === pass.season && p.pass.boughtAt === undefined) p = { ...p, pass: { ...p.pass, boughtAt: pass.boughtAt } };
  if (taken.pack && isPackId(taken.pack) && productId === taken.pack) p = { ...p, packs: { ...p.packs, [taken.pack]: p.packs?.[taken.pack] ?? now } };
  return { profile: settled(p), mailed };
}

/** 지금 빚이 있나 — 얼마 */
export const goldDebt = (p: Pick<PlayerProfile, 'gold'>): number => Math.max(0, -p.gold);

// ── 지불 거절 — 몇 번이면 결제를 막나 ───────────────────────────

/** 관리자가 「정당한 까닭이 없다」고 판정한 지불 거절이 이만큼이면 결제만 막는다(결정 43 ③, 01-02 고침) — 이긴 것 · 관리자가 푼 것은 뺀다 */
export const DISPUTES_TO_BLOCK = 2;
export type DisputeVerdict = 'justified' | 'unjustified';

/**
 * 결제사가 말한 지불 거절의 상태 → 우리가 보는 것. 모르는 글자는 `open`(돈이 빠졌을 수 있다).
 * `none`은 돈이 안 빠진 것 — 은행의 문의(`warning_*`) · 정식 거절이 되기 전에 막힌 것(`prevented`)
 */
export type DisputeState = 'none' | 'open' | 'won' | 'lost';
export function disputeState(status: string): DisputeState {
  if (status.startsWith('warning_') || status === 'prevented') return 'none';
  return status === 'won' ? 'won' : status === 'lost' ? 'lost' : 'open';
}
