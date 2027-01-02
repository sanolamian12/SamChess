/** 결제를 되돌린다 — 거두기 · 빚 · 돌려주기 · 「안 씀」 판정 · 14일 경계 (2027-01-02, `reclaim.ts` · `legal.ts`) */
import type { OfficerId } from '@samchess/rules';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  LEGAL_VERSIONS, NO_MAIL, PACK_GOLD, PACK_MATERIALS, PRODUCTS, STIPEND_MS, applyAdjustment, applyLevelUp, cardsSpentOn, consentNeeded, createProfile, disputeState, draftLegal,
  forgiveDebt, giveBack, givenOf, grantProduct, guardServerOwned, leaveDebt, legalUrl, migrateProfile, newInstance, packOfficers, profileInvariants, reclaim, refundCheck, refundDue, seasonById, shortfall, stipendActive,
} from '../src/index.ts';
import type { Given, PlayerProfile, Product } from '../src/index.ts';

const T0 = Date.UTC(2027, 0, 2, 3);
const DAY = 86_400_000;
const product = (id: string): Product => PRODUCTS.find((p) => p.id === id)!;
const FORCED = { again: false };
const SOFT = { again: true };

function bought(id: string, base: PlayerProfile = createProfile('환불', 1)): { p: PlayerProfile; given: Given; base: PlayerProfile } {
  const got = grantProduct(base, product(id), T0, { orderedAt: T0 });
  assert.ok(got.ok, JSON.stringify(got));
  return { p: got.profile, given: givenOf(base, got.profile, product(id), got.mailed ?? []), base };
}
const order = (id: string, given: Given | null) => ({ kind: product(id).kind, grantedAt: T0, given });
const json = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

describe('금화 꾸러미', () => {
  /** 남은 것을 거둔 뒤 모자란 만큼을 빚으로 */
  const owed = (q: PlayerProfile, given: Given) => {
    const r = reclaim(q, { productId: 'gold130', given }, NO_MAIL, FORCED, T0);
    return leaveDebt(r.profile, r.taken, shortfall(given, NO_MAIL, r.taken));
  };
  it('거두면 사기 전으로, 모자라면 남은 만큼만 · 빚을 남기면 음수이고 저장을 지나도 남는다', () => {
    const { p, given, base } = bought('gold130');
    assert.equal(reclaim(p, { productId: 'gold130', given }, NO_MAIL, FORCED, T0).profile.gold, base.gold);
    const spent = { ...p, gold: 5 };
    assert.equal(reclaim(spent, { productId: 'gold130', given }, NO_MAIL, FORCED, T0).profile.gold, 0);
    const r = owed(spent, given);
    assert.deepEqual([r.profile.gold, r.taken], [5 - given.gold, { gold: given.gold, debt: given.gold - 5 }]);
    const again = migrateProfile(json(r.profile))!;
    assert.equal(again.gold, 5 - given.gold, '되접기가 빚을 지우지 않는다');
    assert.deepEqual(profileInvariants(again), []);
  });
  it('얻는 금화가 빚부터 메우고, 다 메우면 표지가 없어진다 · 클라이언트는 빚을 못 지운다', () => {
    const { p, given } = bought('gold130');
    const debt = owed({ ...p, gold: 0 }, given).profile;
    const some = migrateProfile(applyAdjustment(debt, { kind: 'gold', delta: 10 }, T0))!;
    assert.equal(some.gold, 10 - given.gold);
    const all = migrateProfile(json(applyAdjustment(debt, { kind: 'gold', delta: given.gold + 3 }, T0)))!;
    assert.deepEqual([all.gold, all.payDebt], [3, undefined]);
    assert.equal(guardServerOwned({ ...debt, gold: 99, payDebt: undefined } as unknown as PlayerProfile, debt).payDebt, true);
    assert.throws(() => applyAdjustment(debt, { kind: 'gold', delta: -1 }, T0), /모자라/);
  });
  it('표지 없는 음수 금화는 여전히 0에서 자르고 징후다', () => {
    const p = { ...createProfile('환불', 1), gold: -5 };
    assert.equal(migrateProfile(json(p))!.gold, 0);
    assert.ok(profileInvariants(p).some((b) => b.code === 'negative'));
  });
  it('예외 환불은 남은 만큼만 — 이미 빚이 있어도 더 안 내려간다', () => {
    const { p, given } = bought('gold130');
    const r = reclaim({ ...p, gold: 7 }, { productId: 'gold130', given }, NO_MAIL, SOFT, T0);
    assert.deepEqual([r.profile.gold, r.taken.gold], [0, 7]);
    assert.equal(reclaim({ ...p, gold: -7, payDebt: true }, { productId: 'gold130', given }, NO_MAIL, SOFT, T0).profile.gold, -7);
  });
  it('돌려주면 거두기 전 그대로', () => {
    const { p, given } = bought('gold130');
    const r = owed({ ...p, gold: 5 }, given);
    const off = forgiveDebt(r.profile, json(r.taken));
    assert.deepEqual([off.profile.gold, off.profile.payDebt, off.taken], [0, undefined, { gold: 5 }], '판정이 바뀌면 빚만 없어진다');
    assert.deepEqual(giveBack(off.profile, 'gold130', json(off.taken), T0).profile, migrateProfile({ ...p, gold: 5 }));
    assert.deepEqual(giveBack(r.profile, 'gold130', json(r.taken), T0).profile, migrateProfile({ ...p, gold: 5 }));
  });
});

describe('안 쓴 만큼', () => {
  const at = (id: string, over: Partial<PlayerProfile>, mail = NO_MAIL, ms = 0) => {
    const { p, given } = bought(id);
    return refundCheck({ ...p, ...over }, order(id, given), mail, T0 + ms);
  };
  it('금화 — 남은 금화 ÷ 산 금화, 더 있어도 산 만큼까지', () => {
    const { given } = bought('gold130');
    assert.deepEqual([at('gold130', { gold: given.gold * 9 }).share, at('gold130', { gold: given.gold / 2 }).share], [1, 0.5]);
    for (const gold of [0, -20]) assert.deepEqual([at('gold130', { gold }).share, at('gold130', { gold }).blocks], [0, ['goldSpent']]);
  });
  it('녹봉 — 산 순간은 전부, 날마다 온 것을 다 받아 두었어도 전부, 다 썼으면 남은 날만큼', () => {
    const today = { until: T0 + STIPEND_MS, passes: 1, goldDay: new Date(T0).toISOString().slice(0, 10) };
    assert.equal(at('stipend30', {}).share, 1);
    assert.equal(at('stipend30', { gold: 33, stipend: today }, { ...NO_MAIL, dailyClaimed: 3 }, 1000).share, 1);
    const day10 = { ...today, goldDay: new Date(T0 + 10 * DAY).toISOString().slice(0, 10) };
    assert.equal(at('stipend30', { gold: 0, stipend: day10 }, { ...NO_MAIL, dailyClaimed: 33 }, 10 * DAY).share, (20 * 3) / 120);
    assert.equal(at('stipend30', { gold: 0, stipend: day10 }, { ...NO_MAIL, dailyClaimed: 30, dailyWaiting: 3 }, 10 * DAY).share, (20 * 3 + 3) / 120);
  });
  it('패키지는 나누지 않는다 · 14일이 지나면 까닭(종료 · 영구 정지 · 약관 거절)이 있을 때만', () => {
    assert.deepEqual(at('packHahu', { gold: PACK_GOLD - 1 }).blocks, ['goldSpent']);
    const { p, given } = bought('gold130');
    const late = (anytime: boolean) => refundCheck(p, order('gold130', given), NO_MAIL, T0 + 40 * DAY, anytime).blocks;
    assert.deepEqual([late(false), late(true)], [['late'], []]);
  });
  it('금액 — 최소 단위로 반올림, 전부면 받은 그대로, 조금이라도 남았으면 1은 돌려준다', () => {
    assert.deepEqual([refundDue(129, null), refundDue(129, 1), refundDue(129, 0.5), refundDue(129, 0.001)], [129, 129, 65, 1]);
  });
});

describe('녹봉', () => {
  it('남은 날이 멈추고 받은 매일 금화까지 거둔다 · 안 받은 우편은 거둔 것에 적힌다', () => {
    const { p, given } = bought('stipend30');
    const now = T0 + 3 * DAY;
    const mail = { ...NO_MAIL, dailyClaimed: 6, dailyWaiting: 3 };
    const r = reclaim({ ...p, gold: p.gold + 6 }, { productId: 'stipend30', given }, mail, FORCED, now);
    assert.equal(stipendActive(r.profile, now), false);
    assert.deepEqual([r.taken.gold, r.taken.mailGold, r.taken.stipendMs], [given.gold + 6, 3, STIPEND_MS - 3 * DAY]);
    const later = now + 10 * DAY;
    const back = giveBack(r.profile, 'stipend30', json(r.taken), later).profile;
    assert.equal(back.stipend!.until, later + STIPEND_MS - 3 * DAY, '멈춘 날만큼 지금부터');
    assert.equal(back.gold, p.gold + 9);
  });
  it('받은 금화만 본다 — 군량은 안 본다', () => {
    const { p, given } = bought('stipend30');
    const mail = { ...NO_MAIL, dailyClaimed: 6 };
    assert.deepEqual(refundCheck({ ...p, gold: given.gold + 6, grain: 0 }, order('stipend30', given), mail, T0 + DAY).blocks, []);
    assert.deepEqual(refundCheck({ ...p, gold: given.gold + 5 }, order('stipend30', given), mail, T0 + DAY).blocks, []);
  });
});

describe('패키지', () => {
  const [a, b] = packOfficers('packHahu') as readonly [OfficerId, OfficerId];
  /** 진짜 레벨업으로 키운다 — 카드를 넉넉히 주고 쓰고 남은 것은 버린다 */
  const grow = (p: PlayerProfile, id: OfficerId, level: number): PlayerProfile => {
    let q: PlayerProfile = { ...p, cityLevel: 11, cards: { ...p.cards, [id]: 200 } };
    while (q.roster[id]!.level < level) q = applyLevelUp(q, id, 'hp' as never, 'support');
    return { ...q, cityLevel: p.cityLevel, cards: p.cards };
  };

  it('금화 · 자재 · 장수 둘을 다 거두고, 강제면 다시 못 산다 · 안 쓴 환불이면 다시 산다', () => {
    const { p, given, base } = bought('packHahu');
    const r = reclaim(p, { productId: 'packHahu', given }, NO_MAIL, FORCED, T0);
    assert.deepEqual([r.profile.gold, r.profile.materials, r.profile.roster[a], r.profile.roster[b]], [base.gold, base.materials, undefined, undefined]);
    assert.deepEqual([r.taken.gold, r.taken.materials], [PACK_GOLD, PACK_MATERIALS]);
    assert.ok(r.profile.packs?.packHahu);
    assert.equal(reclaim(p, { productId: 'packHahu', given }, NO_MAIL, SOFT, T0).profile.packs?.packHahu, undefined);
  });
  it('키운 장수도 거두고 쓴 카드는 돌려준다 — 이기면 레벨 · 성장 · 카드가 그대로 돌아온다', () => {
    const got = bought('packHahu');
    const p = migrateProfile({ ...grow(got.p, a, 4), cards: { [a]: 2 } as never })!;
    const r = reclaim(p, { productId: 'packHahu', given: got.given }, NO_MAIL, FORCED, T0);
    assert.equal(p.roster[a]!.level, 4, '시험의 성장이 되접기를 지난다');
    assert.deepEqual([r.profile.roster[a]?.level, r.profile.cards[a]], [1, 2 + cardsSpentOn(4) - 1], '제 카드로 얻은 Lv1만 남는다');
    const back = giveBack(r.profile, 'packHahu', json(r.taken), T0 + DAY);
    assert.deepEqual(back.mailed, []);
    assert.deepEqual(back.profile, p);
    // 여분 카드가 하나도 없었어도
    const bare = migrateProfile({ ...p, cards: {} })!;
    const r0 = reclaim(bare, { productId: 'packHahu', given: got.given }, NO_MAIL, FORCED, T0);
    assert.deepEqual(giveBack(r0.profile, 'packHahu', json(r0.taken), T0).profile, bare);
  });
  it('부대에 선 장수를 거두면 그 칸이 빈다', () => {
    const { p, given } = bought('packHahu');
    const squad = { id: 'def', picks: [{ piece: 'King', officer: a }], record: {} };
    const inSquad = migrateProfile({ ...p, squads: [squad] as never })!;
    assert.equal(inSquad.squads[0]?.picks.length, 1, '시험의 부대가 되접기를 지난다');
    const r = reclaim(inSquad, { productId: 'packHahu', given }, NO_MAIL, FORCED, T0).profile;
    assert.ok(!JSON.stringify(r.squads).includes(a));
  });
  it('이미 거느린 장수였으면 카드 한 장만 거둔다 — 카드를 레벨업에 썼으면 되감고, 돌려주면 되살아난다', () => {
    const base = createProfile('환불', 1);
    const owned = { ...base, roster: { ...base.roster, [a]: newInstance(a) } };
    const { p, given } = bought('packHahu', owned);
    assert.deepEqual(given.officers!.map((g) => g.as), ['card', 'pool']);
    const r = reclaim(p, { productId: 'packHahu', given }, NO_MAIL, FORCED, T0).profile;
    assert.deepEqual([r.roster[a]?.level, r.cards[a]], [1, undefined]);
    const used = migrateProfile({ ...grow(p, a, 3), cards: {} })!;
    const u = reclaim(used, { productId: 'packHahu', given }, NO_MAIL, FORCED, T0);
    assert.deepEqual([u.profile.roster[a]?.level, u.profile.cards[a]], [1, cardsSpentOn(3) - 1]);
    assert.deepEqual(giveBack(u.profile, 'packHahu', json(u.taken), T0).profile, used);
  });
  it('「안 씀」 — 그대로면 되고, 키웠거나 · 자재 · 금화를 썼으면 안 된다', () => {
    const { p, given } = bought('packHahu');
    const why = (q: PlayerProfile) => refundCheck(q, order('packHahu', given), NO_MAIL, T0 + DAY).blocks;
    assert.deepEqual(why(p), []);
    assert.deepEqual(why(grow(p, a, 2)), ['officerUsed']);
    assert.deepEqual(why({ ...p, materials: PACK_MATERIALS - 1 }), ['materialsSpent']);
    assert.deepEqual(why({ ...p, gold: PACK_GOLD - 1 }), ['goldSpent']);
  });
});

describe('패스', () => {
  const pass = { season: '2027-samguk', points: 0, day: '', dayPoints: 0, free: [1], paid: [] as number[], boughtAt: T0 };
  const given: Given = { gold: 0, season: '2027-samguk' };
  it('유료 길을 멈추고 받은 칸은 남긴다 · 돌려주면 산 시각까지', () => {
    const p = migrateProfile({ ...createProfile('환불', 1), pass: { ...pass, paid: [1, 2] } })!;
    const r = reclaim(p, { productId: 'pass', given }, NO_MAIL, FORCED, T0);
    assert.deepEqual([r.profile.pass?.boughtAt, r.profile.pass?.paid], [undefined, [1, 2]]);
    assert.deepEqual(giveBack(r.profile, 'pass', json(r.taken), T0).profile, p);
  });
  it('(20 − 받은 가장 높은 칸) ÷ 20 · 끝 칸까지 받았거나 · 시즌이 바뀌었거나 닫혔으면 안 된다 (2027-01-02 기획자)', () => {
    const at = (x: object, g: Given = given, ms = T0) => {
      const r = refundCheck({ ...createProfile('환불', 1), pass: { ...pass, ...x } } as PlayerProfile, { kind: 'pass', grantedAt: T0, given: g }, NO_MAIL, ms, true);
      return [r.share, r.blocks];
    };
    assert.deepEqual(at({}), [1, []]);
    assert.deepEqual(at({ paid: [1, 2, 3, 4, 5] }), [0.75, []]);
    assert.deepEqual(at({ paid: [7] }), [0.65, []], '건너뛰어 받은 옛 계정도 번호로 센다');
    assert.deepEqual(at({ paid: [20] }), [0, ['passClaimed']]);
    assert.deepEqual(at({ season: '2027-greece' })[1], ['passClosed']);
    assert.deepEqual(at({}, given, seasonById('2027-samguk')!.closeAt)[1], ['passClosed'], '닫기 우편이 나가기 전이라도');
    // 5번까지 받고 환불받은 뒤 다시 샀다 — 그 다섯은 첫 결제의 몫이다
    assert.deepEqual([at({ paid: [1, 2, 3, 4, 5] }, { ...given, passFrom: 5 }), at({ paid: [1, 2, 3, 4, 5, 6, 7, 8] }, { ...given, passFrom: 5 })], [[1, []], [0.8, []]]);
  });
});

describe('판정', () => {
  it('14일 — 그 순간까지 되고 1밀리초 뒤는 안 된다', () => {
    const { p, given } = bought('gold130');
    const at = (ms: number) => refundCheck(p, order('gold130', given), NO_MAIL, T0 + ms);
    assert.equal(at(14 * DAY).ok, true);
    assert.deepEqual(at(14 * DAY + 1).blocks, ['late']);
    assert.deepEqual(refundCheck(p, order('gold130', null), NO_MAIL, T0).blocks, ['noRecord']);
  });
  it('지불 거절의 상태 — 문의는 안 세고, 모르는 글자는 돈이 빠진 것으로 본다', () => {
    const seen = ['warning_needs_response', 'warning_closed', 'prevented', 'needs_response', 'appeal_under_review', '새것', 'won', 'lost'].map(disputeState);
    assert.deepEqual(seen, ['none', 'none', 'none', 'open', 'open', 'open', 'won', 'lost']);
  });
  it('동의 — 없거나 버전이 다르면 다시 묻는다 · 시행일이 아니면 초안 · 글 주소', () => {
    assert.equal(consentNeeded(null), true);
    assert.equal(consentNeeded({ terms: LEGAL_VERSIONS.terms, privacy: LEGAL_VERSIONS.privacy }), false);
    assert.equal(consentNeeded({ terms: '2020-01-01', privacy: LEGAL_VERSIONS.privacy }), true);
    assert.deepEqual(draftLegal({ a: 'draft', b: '2027-02-01' }), ['a']);
    assert.deepEqual([legalUrl('terms', 'ko'), legalUrl('refund', 'mn')], ['https://everyonesamguk.com/ko/terms/', 'https://everyonesamguk.com/en/refund/']);
  });
});
