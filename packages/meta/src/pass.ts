/**
 * **시즌 패스 「출정록」 — 칸 스물 · 받기 · 사기 · 지정권** (2026-12-26, 수익 모델 트랙 ⑥ — 결정 17 · 34, `Design/시즌패스_기획.html` §4).
 *
 * 점수(`passScore.ts`)가 칸에 닿으면 무료 길 · 유료 길의 보상을 **한 칸씩** 받는다(2026-12-28 기획자 — 한꺼번에 받는 길을 걷었다). 유료 길은
 * 패스를 산 사람만이고, 점수는 사기 전에도 쌓인다. **시즌이 닫히면 안 받은 무료 칸은 사라지고, 산 사람의 유료 칸은 우편으로 간다**(`closePass`, 결정 35).
 *
 * **자리가 없으면 받기를 미룬다** — 보관함이 찼으면 아이템 칸, 궁궐이 만석이면 새 장수 칸. 받은 것으로 적지 않으므로 비우고 다시 누르면 된다.
 *
 * **카드 칸의 장수도 시즌마다 정해져 있다**(2026-12-28 기획자 — 고르는 지정권을 안 준다, `seasonCards`). 계정에 남은 지정권(`passTickets`)은
 * 권에 적힌 시즌의 명단에서 고르고, 의상은 **권의 시즌이 지금 열린 시즌일 때만** 연다(결정 18).
 *
 * **무작위는 없다**(결정 34 · 35) — 끝 칸도 유료 전투 아이템 넷도 시즌마다 정해져 있다. 순수 함수다 — 시각은 서버가 넣는다.
 */
import { ITEMS, equipmentById, officerById, seasonItemOf } from '@samchess/data';
import type { ItemData, SeasonItemTier } from '@samchess/data';
import type { Grade, OfficerId } from '@samchess/rules';
import { grainCap } from './city.ts';
import type { MailReward } from './mail.ts';
import { marketCapacity, marketOwnedCount, putInStore } from './market.ts';
import { gainCard, poolSeatsFree } from './profile.ts';
import { PACK_IDS, packOfficers } from './packs.ts';
import { rejectWith } from './reject.ts';
import { ERA_ROSTERS, SEASON_LAUNCH, SEASON_SLOTS, VALENTINE_FREE_C, VALENTINE_PAID_B, eraTurn, seasonAt, seasonById } from './season.ts';
import type { Season } from './season.ts';
import { passAt, passOwed } from './passScore.ts';
import type { MetaResult, PassState, PassTicket, PlayerProfile, ReasonParams } from './types.ts';

/** 금화로 사는 값 — 달러 값은 상품 표(`payment.ts`의 `pass`) */
export const PASS_GOLD = 130;
/** 한 주에 이만큼이면 한 칸 — 칸 점수 = 이것 × 날 수 ÷ 7 */
const POINTS_PER_WEEK = 50;

export type PassTrack = 'free' | 'paid';
export const PASS_TRACKS: readonly PassTrack[] = ['free', 'paid'];

export type PassReward =
  | { kind: 'grainMax' }
  | { kind: 'materials'; count: number }
  | { kind: 'wire'; count: number }
  | { kind: 'seasonItem'; tier: SeasonItemTier }
  /** 유료 전투 아이템 — 시즌마다 정해져 있다(`passBattleItem`) */
  | { kind: 'battleItem'; item: string }
  /** 정해진 장수의 카드 한 장(`seasonCards`) */
  | { kind: 'officer'; officer: OfficerId };

type Row = Exclude<PassReward, { kind: 'officer' | 'battleItem' }> | { kind: 'card' } | { kind: 'battle' };
const G: Row = { kind: 'grainMax' };
const F: Row = { kind: 'battle' };
const M = (count: number): Row => ({ kind: 'materials', count });
const W = (count: number): Row => ({ kind: 'wire', count });
const I = (tier: SeasonItemTier): Row => ({ kind: 'seasonItem', tier });
const C: Row = { kind: 'card' };

/** 칸 스물 — [무료, 유료] (기획 문서 §4 · 끝 칸을 20으로, 17에 S급 하나 더 — 2026-12-28 기획자) */
const TABLE: readonly (readonly [Row, Row])[] = [
  [G, I(1)], [C, C], [M(1), M(2)], [W(1), F], [I(1), I(1)],
  [G, I(2)], [C, C], [M(2), M(4)], [W(2), F], [I(2), I(2)],
  [G, I(3)], [C, C], [M(1), M(2)], [W(1), F], [I(3), I(3)],
  [G, I(4)], [C, C], [M(2), M(4)], [W(1), F], [I(4), C],
];
export const PASS_SLOTS = TABLE.length;
/** 끝 칸 — 유료 20 */
export const PASS_FINALE_SLOT = 20;

/** 스타트업 패키지로 파는 장수 — 돈 주고 산 카드가 패스에서 또 나오지 않게 뒤로 미룬다 */
const sold = (id: OfficerId): boolean => PACK_IDS.some((p) => packOfficers(p).includes(id));

/**
 * **카드 칸의 장수** — 무료 2 · 7 · 12 · 17 = D · C · B · A, 유료 2 · 7 · 12 · 17 · 20 = B · A · S · S · 끝 칸.
 * 유료 17은 끝 칸을 뺀 S 가운데 **지력이 가장 높은 사람**, 유료 12는 끝 칸 다음 차례의 S(2027 관도: 장료 · 곽가 · 관우).
 * A · B는 시대가 다시 설 때마다 두 사람씩 돌고, 한 시즌에 같은 장수가 두 번 나오지 않는다.
 */
export function seasonCards(season: Season): Record<`${PassTrack}${number}`, OfficerId> {
  const roster = ERA_ROSTERS[season.era];
  const turn = eraTurn(season);
  const two = (list: readonly OfficerId[], skip: readonly OfficerId[] = []): [OfficerId, OfficerId] => {
    const left = list.filter((o) => !skip.includes(o));
    const own = left.filter((o) => !sold(o));
    const pool = own.length >= 2 ? own : left;
    return [pool[(turn * 2) % pool.length]!, pool[(turn * 2 + 1) % pool.length]!];
  };
  const one = (list: readonly OfficerId[]): OfficerId => list[turn % list.length]!;
  const wise = roster.S.filter((o) => o !== season.finale).reduce((a, b) => (intel(b) > intel(a) ? b : a));
  // 끝 칸 다음 차례부터 — 끝 칸이 명단 밖(헌제)이면 시대가 선 차례부터
  const from = roster.S.includes(season.finale) ? roster.S.indexOf(season.finale) + 1 : turn;
  const next = [...roster.S.slice(from % roster.S.length), ...roster.S.slice(0, from % roster.S.length)]
    .find((o) => o !== season.finale && o !== wise)!;
  const guest = season.skin === 'valentine';
  const [bPaid, bFree] = two(roster.B, guest ? [VALENTINE_PAID_B] : []);
  const [aPaid, aFree] = two(roster.A);
  return {
    free2: one(roster.D), free7: guest ? VALENTINE_FREE_C : one(roster.C), free12: bFree, free17: aFree,
    paid2: guest ? VALENTINE_PAID_B : bPaid, paid7: aPaid, paid12: next, paid17: wise, paid20: season.finale,
  };
}
const intel = (id: OfficerId): number => officerById.get(id)!.intellect;

/** 유료 전투 아이템 후보 — 장터 · 대장간의 Lv3 ~ 5 열여덟. 이용자의 건물 레벨과 무관 */
export const PASS_BATTLE_ITEMS: readonly ItemData[] = ITEMS.filter((x) => x.unlockLevel >= 3);
const battleTier = (level: number): readonly ItemData[] => PASS_BATTLE_ITEMS.filter((x) => x.unlockLevel === level);

/**
 * **유료 전투 아이템 넷은 시즌마다 미리 정해져 있다** (결정 35 — 유료 패스 안의 무작위를 걷었다). 4칸 Lv3 · 9 · 14칸 Lv4 · 19칸 Lv5로 뒤로 갈수록 좋고,
 * 시즌마다 각 레벨의 여섯을 하나씩 돈다. 한 해가 일곱 시즌이라 같은 갈래도 해마다 다른 넷이다.
 */
function passBattleItem(season: Pick<Season, 'year' | 'slot'>, slot: number): string {
  const n = (season.year - SEASON_LAUNCH.year) * SEASON_SLOTS + season.slot - SEASON_LAUNCH.slot;
  const [level, shift] = slot === 4 ? [3, 0] : slot === 9 ? [4, 0] : slot === 14 ? [4, 3] : [5, 0];
  const list = battleTier(level);
  return list[(n + shift) % list.length]!.id;
}

/** 그 시즌 그 칸의 보상 — 시즌마다 갈리는 것(장수 · 전투 아이템)을 푼다. 화면 · 관리자도 이것을 읽는다 */
export function passRewardOf(season: Season, slot: number, track: PassTrack): PassReward {
  const row = TABLE[slot - 1]![track === 'free' ? 0 : 1];
  if (row.kind === 'card') return { kind: 'officer', officer: seasonCards(season)[`${track}${slot}`]! };
  if (row.kind === 'battle') return { kind: 'battleItem', item: passBattleItem(season, slot) };
  return row;
}

/** 그 칸에 닿는 점수 — 시즌 날 수에 비례(28일이면 칸마다 200, 끝 4000). 소수는 마지막에 한 번만 반올림한다 */
export const passSlotPoints = (season: Pick<Season, 'days'>, slot: number): number =>
  Math.round((POINTS_PER_WEEK * season.days * slot) / 7);

/** 점수가 닿은 칸 수 (0 ~ 20) */
export function passReached(season: Pick<Season, 'days'>, points: number): number {
  let n = 0;
  while (n < PASS_SLOTS && points >= passSlotPoints(season, n + 1)) n += 1;
  return n;
}

const fail = (reason: string, code: string, params?: ReasonParams): Extract<MetaResult, { ok: false }> =>
  ({ ok: false, reason, code, ...(params ? { params } : {}) });
const closed = (): Extract<MetaResult, { ok: false }> => fail('지금 열린 시즌이 없습니다', 'pass.closed');

/** 새 장수를 들일 자리가 없나 — 이미 가진 장수면 언제나 된다 */
const noSeat = (profile: PlayerProfile, officer: OfficerId): boolean => !profile.roster[officer] && poolSeatsFree(profile) <= 0;

/** 그 칸을 지금 받을 수 있나 — 화면이 단추를 켤 때도 이것을 부른다 */
export function canClaimPass(profile: PlayerProfile, slot: number, track: PassTrack, nowMs: number): MetaResult {
  const season = seasonAt(nowMs);
  const pass = passAt(profile, nowMs);
  if (!season || !pass) return closed();
  if (!Number.isInteger(slot) || slot < 1 || slot > PASS_SLOTS) return fail('없는 칸입니다', 'pass.unknownSlot');
  if (pass[track].includes(slot)) return fail('이미 받은 칸입니다', 'pass.claimed');
  if (track === 'paid' && pass.boughtAt === undefined) return fail('출정록 패스가 있어야 받습니다', 'pass.notBought');
  const need = passSlotPoints(season, slot);
  if (pass.points < need) return fail(`점수가 모자랍니다 — ${pass.points}/${need}`, 'pass.notReached', { have: pass.points, need });
  const reward = passRewardOf(season, slot, track);
  if (reward.kind === 'seasonItem' || reward.kind === 'battleItem') {
    const have = marketOwnedCount(profile), max = marketCapacity(profile);
    if (have >= max) return fail(`보관함이 가득 찼습니다 (${have}/${max})`, 'market.full', { have, max });
  }
  if (reward.kind === 'officer' && noSeat(profile, reward.officer)) {
    return fail('궁궐이 가득 찼습니다 — 빈자리가 생기면 받습니다', 'officer.noSeat');
  }
  return { ok: true };
}

/** 받은 것 — 화면의 축하가 읽는다 */
export interface PassGot {
  slot: number;
  track: PassTrack;
  reward: PassReward;
  /** 들어온 아이템(시즌 아이템 · 전투 아이템) */
  item?: string;
  /** 군량 MAX로 실제로 찬 양 */
  grain?: number;
}

/** 칸 하나를 받는다. 거부는 던진다 */
export function claimPass(
  profile: PlayerProfile, slot: number, track: PassTrack, nowMs: number,
): { profile: PlayerProfile; got: PassGot } {
  const ok = canClaimPass(profile, slot, track, nowMs);
  if (!ok.ok) rejectWith(ok);
  const season = seasonAt(nowMs)!;
  const pass = passAt(profile, nowMs)!;
  const reward = passRewardOf(season, slot, track);
  const got: PassGot = { slot, track, reward };
  let next: PlayerProfile = { ...profile, pass: { ...pass, [track]: [...pass[track], slot].sort((a, b) => a - b) } };
  switch (reward.kind) {
    case 'grainMax': {
      const grain = Math.max(next.grain, grainCap(next));
      got.grain = grain - next.grain;
      next = { ...next, grain };
      break;
    }
    case 'materials': next = { ...next, materials: next.materials + reward.count }; break;
    case 'wire': next = { ...next, raidWire: (next.raidWire ?? 0) + reward.count }; break;
    case 'seasonItem': got.item = seasonItemOf(season.skin, reward.tier).id; break;
    case 'battleItem': got.item = reward.item; break;
    case 'officer': next = gainCard(next, reward.officer, 1, nowMs); break;
  }
  if (got.item) next = putInStore(next, got.item, nowMs);
  return { profile: next, got };
}

// ── 사기 ─────────────────────────────────────────────────────

/** 이번 시즌 패스를 살 수 있나 — 값은 안 본다(달러는 결제사가, 금화는 `canBuyPassWithGold`가) */
export function canOpenPass(profile: PlayerProfile, nowMs: number): MetaResult {
  const pass = passAt(profile, nowMs);
  if (!pass) return closed();
  return pass.boughtAt === undefined ? { ok: true } : fail('이번 시즌의 출정록 패스가 이미 있습니다', 'pass.owned');
}

/** 패스를 연다 — 금화 · 결제 두 길이 함께 부른다. 닿은 유료 칸은 화면에서 하나씩 받는다. 거부는 던진다 */
export function openPass(profile: PlayerProfile, nowMs: number): PlayerProfile {
  const ok = canOpenPass(profile, nowMs);
  if (!ok.ok) rejectWith(ok);
  return { ...profile, pass: { ...passAt(profile, nowMs)!, boughtAt: Math.floor(nowMs) } };
}

export function canBuyPassWithGold(profile: PlayerProfile, nowMs: number): MetaResult {
  const ok = canOpenPass(profile, nowMs);
  if (!ok.ok) return ok;
  return profile.gold >= PASS_GOLD ? ok
    : fail(`금화가 모자랍니다 (${profile.gold}/${PASS_GOLD})`, 'market.notEnoughGold', { have: profile.gold, need: PASS_GOLD });
}

export function buyPassWithGold(profile: PlayerProfile, nowMs: number): PlayerProfile {
  const ok = canBuyPassWithGold(profile, nowMs);
  if (!ok.ok) rejectWith(ok);
  return openPass({ ...profile, gold: profile.gold - PASS_GOLD }, nowMs);
}

// ── 닫힌 뒤 ──────────────────────────────────────────────────

/**
 * **시즌이 닫힐 때 못 받은 유료 칸** (결정 35 — 돈 낸 보상이 사라지지 않게). 닿았는데 안 받은 유료 칸을 우편의 보상으로 옮긴다.
 *
 * 우편은 **갈래마다 한 통**이다 — 우편은 담긴 것을 한꺼번에 받으므로, 한 통에 섞으면 궁궐이 만석인 사람이 아이템까지 못 받는다.
 * 군량 MAX는 지금 창고 상한만큼 — 받을 때 넘치는 몫은 우편의 규칙대로 버린다.
 * `closed`를 적으므로 한 번뿐이다. 할 일이 없으면(안 샀다 · 아직 안 닫혔다 · 이미 했다) `null`.
 */
export function closePass(profile: PlayerProfile, nowMs: number): { profile: PlayerProfile; mails: MailReward[][] } | null {
  if (!passOwed(profile, nowMs)) return null;
  const pass = profile.pass!;
  const season = seasonById(pass.season)!;
  const officers: MailReward[] = [], items: MailReward[] = [], goods: MailReward[] = [];
  const count = { grain: 0, materials: 0, wire: 0 };
  const held = new Map<string, number>();
  for (let slot = 1; slot <= passReached(season, pass.points); slot++) {
    if (pass.paid.includes(slot)) continue;
    const r = passRewardOf(season, slot, 'paid');
    switch (r.kind) {
      case 'grainMax': count.grain = grainCap(profile); break;
      case 'materials': case 'wire': count[r.kind] += r.count; break;
      case 'officer': officers.push({ kind: 'cards', officer: r.officer, delta: 1 }); break;
      case 'seasonItem': case 'battleItem': {
        const id = r.kind === 'battleItem' ? r.item : seasonItemOf(season.skin, r.tier).id;
        held.set(id, (held.get(id) ?? 0) + 1);
      }
    }
  }
  for (const [id, n] of held) items.push(equipmentById.has(id) ? { kind: 'equipmentGrant', equipmentId: id, count: n } : { kind: 'item', item: id, delta: n });
  for (const kind of ['grain', 'materials', 'wire'] as const) if (count[kind] > 0) goods.push({ kind, delta: count[kind] });
  return {
    profile: { ...profile, pass: { ...pass, closed: true } },
    mails: [officers, items, goods].filter((m) => m.length > 0),
  };
}

// ── 지정권 ───────────────────────────────────────────────────

/** 그 권으로 고를 수 있는 장수 — 권에 적힌 시즌의 시대 명단 */
export function passTicketTargets(ticket: PassTicket): readonly OfficerId[] {
  const season = seasonById(ticket.season);
  return season ? ERA_ROSTERS[season.era][ticket.grade as Exclude<Grade, 'E'>] ?? [] : [];
}

const ticketIndex = (profile: PlayerProfile, t: PassTicket): number =>
  (profile.passTickets ?? []).findIndex((x) => x.season === t.season && x.grade === t.grade);

export function canPickPassCard(profile: PlayerProfile, ticket: PassTicket, officer: OfficerId): MetaResult {
  if (ticketIndex(profile, ticket) < 0) return fail('지정권이 없습니다', 'pick.noTicket');
  if (!passTicketTargets(ticket).includes(officer)) return fail('그 시대의 명단에 없는 장수입니다', 'pass.notInRoster');
  if (noSeat(profile, officer)) return fail('궁궐이 가득 찼습니다 — 이미 거느린 장수만 고를 수 있습니다', 'officer.noSeat');
  return { ok: true };
}

/** 지정권 하나를 쓰고 그 장수의 카드 한 장 */
export function pickPassCard(profile: PlayerProfile, ticket: PassTicket, officer: OfficerId, nowMs: number): PlayerProfile {
  const ok = canPickPassCard(profile, ticket, officer);
  if (!ok.ok) rejectWith(ok);
  const left = (profile.passTickets ?? []).filter((_, i) => i !== ticketIndex(profile, ticket));
  const { passTickets: _old, ...rest } = profile;
  const paid: PlayerProfile = left.length > 0 ? { ...rest, passTickets: left } : rest;
  // 의상은 권의 시즌이 **지금** 열려 있을 때만 — 다른 시즌에 쓰면 그 시즌의 옷도 안 연다
  return gainCard(paid, officer, 1, seasonAt(nowMs)?.id === ticket.season ? nowMs : null);
}

// ── 장부의 짝 — 칸이 약속한 양과 실제로 늘어난 양 (지급 대조) ──────

/** 장부 줄의 `ref` — `pass:{시즌}:{칸,칸…}:{free|paid}`. 산 순간 받은 칸이 없으면 칸 자리가 비어 있다 */
export const passRef = (season: string, slots: readonly number[], track: PassTrack): string => `pass:${season}:${slots.join(',')}:${track}`;

/**
 * 그 `ref`가 약속한 양 — 묶음마다 센다(어느 아이템 · 어느 장수인지는 안 가른다). 모르는 `ref`면 `null`.
 * 군량 MAX는 받는 순간의 빈 창고만큼이라 약속한 수가 없어 안 견준다. `bought`면 금화 값도.
 */
export function passGrantExpected(ref: string, bought: boolean): Record<string, number> | null {
  const m = /^pass:([^:]+):([\d,]*):(free|paid)$/.exec(ref);
  const season = m ? seasonById(m[1]!) : null;
  if (!m || !season) return null;
  const out: Record<string, number> = {};
  const add = (k: string, n: number): void => { out[k] = (out[k] ?? 0) + n; };
  if (bought) add('gold', -PASS_GOLD);
  for (const slot of m[2]!.split(',').filter(Boolean).map(Number)) {
    if (slot < 1 || slot > PASS_SLOTS) return null;
    const r = passRewardOf(season, slot, m[3] as PassTrack);
    if (r.kind === 'materials' || r.kind === 'wire') add(r.kind, r.count);
    else if (r.kind === 'seasonItem' || r.kind === 'battleItem') add('market', 1);
    else if (r.kind === 'officer') add('cards', 1);
  }
  return out;
}

/** 장부 줄의 `delta`를 위와 같은 묶음으로 — 풀에 든 장수 · 잉여 카드가 된 장도 카드 한 장이다 */
export function passGrantActual(delta: Readonly<Record<string, number>>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, n] of Object.entries(delta)) {
    const g = k.split('.')[0]!;
    const key = g === 'pool' || g === 'surplus' ? 'cards' : g;
    if (!['gold', 'materials', 'wire', 'market', 'ticket', 'cards'].includes(key)) continue;
    out[key] = (out[key] ?? 0) + n;
    if (out[key] === 0) delete out[key];
  }
  return out;
}
