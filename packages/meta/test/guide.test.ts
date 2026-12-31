/**
 * 안내 내관 — 띄울 차례 · 본 것 적기 · 그림의 단 · 클라이언트 소유 · 되접기 (`guide.ts`)
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  BASIC_TUTORIALS, SORTIE_TUTORIALS, GUIDE_IDS, canUpgradeCity, nextTourStop, GUIDE_SCREEN_OF, GUIDE_SCREENS, SERVER_OWNED_FIELDS, applyTutorialDone, cardsToLevelUp, createProfile, guardServerOwned, guideHonor, guideSeen, hasEmperor, markGuideSeen,
  BASICS_TAB, GARRISON_STEPS, GUIDE_STEPS, applyCityUpgrade, applyLevelUp, autoRaid, claimMail, firstRaidWaiting, guardAdvice, guideGiftDue, levelLesson, raidAutoSurrenderAt, raidBlocksSortie, recordGuideGift, setGuards, spawnFirstRaid, syncRaid, townHeld, MAIL_TTL_MS, garrisonMissionPending, guideCue, tourActive, setSquadPolicy, growthCue, migrateProfile, applyRegisterSlot, carryItem, guideQuest, itemLesson, mainLead, uncarryItem, pendingGuide, defenseLead, poolCap, stewardTier, GUIDE_CHAPTERS, GUIDE_MAIN_TOPICS, GUIDE_PLACE, guideShelves,
  academyTopics, applyAckForge, applyAckResearch, applyStartForgeResearch, applyStartResearch, collectForgeResearch, collectResearch, firstForged, forgeCandidates, policyLesson, researchLesson, upgradeDef,
  FORGE_RESEARCH_MS, cityGrown, guideRankLevel, promotionPending,
  levelMaxed, sTutorialNews, readGuide, S_TUTORIAL_OFFICERS, surplusCost,
} from '../src/index.ts';
import type { GuideId, GuideScreen, Mail, PlayerProfile } from '../src/index.ts';
import { COLLECTIONS, MARKET_ITEMS, OFFICERS } from '@samchess/data';
import { withGarrisons } from './fixtures.ts';

const fresh = (): PlayerProfile => createProfile('안내성', 7);
const at = (p: PlayerProfile, cityLevel: number): PlayerProfile => ({ ...p, cityLevel });
const seen = (p: PlayerProfile, ...ids: GuideId[]): PlayerProfile => ids.reduce(markGuideSeen, p);
/** 둘러보기를 다 마친 계정 — 튜토리얼 목록까지 (2026-12-16) */
const TOURED: GuideId[] = [
  'main.intro', 'palace.intro', 'officers.intro', 'officer.card', 'officers.back', 'palace.toCity', 'city.intro', 'city.building', 'city.home',
  'tour.market', 'market.intro', 'market.gold', 'market.toMerc', 'market.merc', 'market.toGoods', 'market.goods', 'market.toItems', 'market.items',
  'tour.board', 'board.intro', 'collection.intro', 'board.toRanking', 'ranking.intro', 'tour.barracks', 'barracks.intro', 'tutorial.list',
];

describe('띄울 차례', () => {
  it('가입 직후 — 성 안이면 인사, 산 너머면 돌아오는 길', () => {
    assert.equal(pendingGuide(fresh(), 'main', { view: 'core', extended: false }), 'main.intro');
    assert.equal(pendingGuide(fresh(), 'main', { view: 'ext', extended: true }), 'town.enter');
  });

  it('인사를 봤으면 Lv1에는 더 할 말이 없다', () => {
    assert.equal(pendingGuide(seen(fresh(), 'main.intro'), 'main', { view: 'core', extended: false }), null);
  });

  it('도시 레벨 — 지금 레벨 이하에서 가장 높은 것 하나', () => {
    const p = seen(fresh(), 'main.intro');
    assert.equal(pendingGuide(at(p, 2), 'main', { view: 'core', extended: false }), 'city.lv2');
    assert.equal(pendingGuide(at(p, 4), 'main', { view: 'core', extended: false }), 'city.lv3');
    assert.equal(pendingGuide(at(p, 10), 'main', { view: 'core', extended: false }), 'city.lv9');
    assert.equal(pendingGuide(at(p, 11), 'main', { view: 'core', extended: false }), 'city.lv11', '황궁 완성 (시나리오 11)');
  });

  it('높은 레벨 안내를 보면 아래 것도 함께 본 것이 된다 — 뒤늦게 Lv2 소식이 오지 않는다', () => {
    const p = seen(at(fresh(), 5), 'main.intro', 'city.lv5');
    assert.ok(guideSeen(p, 'city.lv2') && guideSeen(p, 'city.lv3'));
    assert.equal(guideSeen(p, 'city.lv7'), false);
    assert.equal(pendingGuide(p, 'main', { view: 'core', extended: false }), null);
  });

  it('산 너머 건물이 생기면 [마을로] — 도시 레벨 안내 다음 차례', () => {
    // 첫 강화(시나리오 5)를 마친 뒤다 — 그 전에는 [마을로]가 없다
    const p = { ...seen(at(fresh(), 2), 'main.intro', 'card.leveled'), guideGifts: { levelUp: { at: 1, mail: 1, claimed: true } } } as PlayerProfile;
    assert.equal(pendingGuide(p, 'main', { view: 'core', extended: true }), 'city.lv2');
    assert.equal(pendingGuide(seen(p, 'city.lv2'), 'main', { view: 'core', extended: true }), 'town.open');
    assert.equal(pendingGuide(seen(p, 'city.lv2', 'town.open'), 'main', { view: 'core', extended: true }), null);
  });
});

describe('1차 묶음 — 메인 밖의 화면', () => {
  it('병영 — 기본 튜토리얼 전에는 「잠겼다」, 끝낸 뒤에는 「출정 길이 열렸다」만', () => {
    assert.equal(pendingGuide(fresh(), 'barracks'), 'barracks.intro');
    const done = SORTIE_TUTORIALS.reduce((p, id) => applyTutorialDone(p, id), fresh());
    assert.equal(pendingGuide(done, 'barracks'), 'barracks.sortieOpen');
    // 듣고도 부대를 안 짜고 나갔다 — 한 번 더 [출진 준비]를 짚는다. 같은 방문에는 화면이 거른다(`useGuide`)
    assert.equal(pendingGuide(seen(done, 'barracks.sortieOpen'), 'barracks'), 'barracks.prepare');
    assert.equal(pendingGuide(withGarrisons(seen(done, 'barracks.sortieOpen')), 'barracks'), null);
  });

  it('화면마다 처음 한 번 — 튜토리얼 목록 · 부대 · 출정 · 결과 · 궁궐', () => {
    const cases = [['tutorial', 'tutorial.list'], ['squads', 'squads.intro'], ['sortie', 'sortie.intro'], ['sortieFoe', 'sortie.foe'],
      ['palace', 'palace.intro'], ['collection', 'collection.intro'], ['ranking', 'ranking.intro']] as const;
    for (const [screen, id] of cases) {
      assert.equal(pendingGuide(fresh(), screen), id);
      assert.equal(pendingGuide(seen(fresh(), id), screen), null);
    }
  });

  it('장수 일람 — 레벨업할 수 있는 장수가 생겼을 때만', () => {
    const p = seen(at(fresh(), 3), 'officers.intro', 'officer.card');   // 첫 들어옴의 안내(2026-11-14)는 들었다
    assert.equal(pendingGuide(p, 'officers'), null);
    const id = Object.keys(p.roster)[0]!;
    const ready = { ...p, cards: { ...p.cards, [id]: cardsToLevelUp(1)! } } as PlayerProfile;
    assert.equal(pendingGuide(ready, 'officers'), 'officer.levelup');
    assert.equal(pendingGuide(seen(ready, 'officer.levelup'), 'officers'), null);
  });

  it('모든 안내는 화면 하나에 속하고, 다시 보기 묶음은 처음 지나가는 차례다', () => {
    for (const id of GUIDE_IDS) assert.ok(GUIDE_SCREENS.includes(GUIDE_SCREEN_OF[id]), id);
    assert.equal(GUIDE_SCREENS[0], 'main');
  });
});

describe('동선 재설계 (2026-10-23) — 둘러보기 · 증축 · 궁궐 · 장터 · 대자보 · 건물', () => {
  it('둘러보기 — 궁궐 → 장터 → 대자보 → 병영, 한 곳의 내용을 다 들어야 다음으로 (2026-12-16)', () => {
    assert.equal(nextTourStop(fresh()), null);   // 인사 전에는 가리키지 않는다
    assert.equal(tourActive(fresh()), true, '건물 잠금은 인사 전부터');
    let p = seen(fresh(), 'main.intro');
    assert.equal(nextTourStop(p), 'palace');
    assert.equal(pendingGuide(p, 'main', { view: 'core' }), null);   // 궁궐은 인사가 가리켰다
    p = seen(p, 'palace.intro', 'officer.card', 'city.intro');
    assert.equal(nextTourStop(p), 'palace', '건물 설명이 남았다 — 도중에 나와도 궁궐이 그대로 빛난다');
    p = seen(p, 'city.building');
    assert.equal(pendingGuide(p, 'main', { view: 'core' }), 'tour.market');
    p = seen(p, 'tour.market', 'market.intro', 'market.gold', 'market.merc', 'market.goods');
    assert.equal(nextTourStop(p), 'market');
    p = seen(p, 'market.items', 'board.intro', 'collection.intro', 'ranking.intro');
    assert.equal(nextTourStop(p), 'barracks');
    assert.equal(pendingGuide(p, 'main', { view: 'core' }), 'tour.barracks');
    p = seen(p, 'barracks.intro');
    assert.equal(nextTourStop(p), 'barracks');
    assert.equal(tourActive(seen(p, 'tutorial.list')), false, '튜토리얼 목록까지 가면 모두 풀린다');
  });

  it('둘러보는 중이 아닌 계정 — 기본 판을 하나라도 마쳤거나 도시가 자랐으면 갇히지 않는다', () => {
    assert.equal(tourActive(applyTutorialDone(fresh(), BASICS_TAB[0]!)), false);
    assert.equal(tourActive(at(fresh(), 2)), false);
  });

  it('둘러보기를 끝까지 — 초록 표지만 따라가도 어느 화면에서도 막히지 않는다', () => {
    // 화면마다 말을 다 듣고 표지가 가리키는 곳으로 간다. 표지가 없으면 막힌 것이다
    const door = { officersDoor: 'officers', cityDoor: 'city', officerRow: 'officerCard', cardClose: 'officers', palaceRow: 'cityPeek', peekClose: 'city',
      goldDoor: 'marketGold', mercDoor: 'marketMerc', goodsDoor: 'marketGoods', itemsDoor: 'marketItems', collectionDoor: 'collection', rankingDoor: 'ranking',
      tutorialDoor: 'tutorial' } as const;
    const back = { officers: 'palace', marketGold: 'market', marketMerc: 'market', marketGoods: 'market', collection: 'board' } as Record<string, GuideScreen>;
    let p = fresh();
    let here: GuideScreen = 'main';
    const path: string[] = [];
    for (let i = 0; i < 80 && tourActive(p); i++) {
      for (let id = pendingGuide(p, here, { view: 'core' }); id; id = pendingGuide(p, here, { view: 'core' })) p = markGuideSeen(p, id);
      if (!tourActive(p)) break;
      if (here === 'main') { here = nextTourStop(p)!; path.push(here); continue; }
      const cue = guideCue(p, here);
      assert.ok(cue, `${here}에서 다음에 누를 곳이 없다`);
      here = cue === 'homeBtn' ? 'main' : cue === 'backBtn' ? back[here]! : door[cue as keyof typeof door];
      assert.ok(here, String(cue));
    }
    assert.equal(tourActive(p), false);
    assert.deepEqual(path, ['palace', 'market', 'board', 'barracks']);
    assert.deepEqual(TOURED.filter((id) => !guideSeen(p, id)), [], '건너뛴 안내');
  });

  it('증축할 채비 — 조건이 채워졌을 때 메인에서 처음 한 번만', () => {
    const toured = seen(fresh(), ...TOURED);
    assert.equal(pendingGuide(toured, 'main', { view: 'core' }), null);
    const extra = OFFICERS.filter((o) => !toured.roster[o.id as keyof typeof toured.roster]).slice(0, 20);
    const ready = {
      ...toured, materials: 99, battleWins: 1,
      roster: { ...toured.roster, ...Object.fromEntries(extra.map((o) => [o.id, { ...Object.values(toured.roster)[0]!, officer: o.id }])) },
    } as PlayerProfile;
    assert.ok(canUpgradeCity(ready).ok, JSON.stringify(canUpgradeCity(ready)));
    assert.equal(pendingGuide(ready, 'main', { view: 'core' }), null, '선물 우편을 보내는 중이다 — 축하가 먼저');
    ready.guideGifts = { firstWin: { at: 1, mail: 1, claimed: true } };
    assert.equal(pendingGuide(seen(ready, 'city.giftGo'), 'main', { view: 'core' }), null);
  });

  it('궁궐 — Lv1은 소개만, Lv2부터 건축 · 증축 · 장수 레벨업', () => {
    assert.equal(pendingGuide(fresh(), 'palace'), 'palace.intro');
    assert.equal(pendingGuide(seen(fresh(), ...TOURED), 'palace'), null);
    // 첫 강화(시나리오 5)가 열려 있으면 그것이 먼저이고, 강화해 보면 따로 말하지 않는다
    assert.equal(pendingGuide(seen(at(fresh(), 2), 'palace.intro'), 'palace'), null);
    // Lv3 — 진급 축하를 메인에서 듣기 전에는 궁궐이 말하지 않는다(메인으로 이끈다, 2026-12-18)
    assert.equal(pendingGuide(seen(at(fresh(), 3), 'palace.intro'), 'palace'), null);
    assert.equal(pendingGuide(seen(at(fresh(), 3), 'palace.intro', 'city.lv3'), 'palace'), 'palace.grow');
    assert.equal(pendingGuide(seen(at(fresh(), 2), 'palace.intro', 'card.leveled'), 'palace'), null);
    // Lv2에 처음 궁궐에 왔으면 소개 → 새로 열린 것 차례로
    assert.equal(pendingGuide(at(fresh(), 2), 'palace'), 'palace.intro');
  });

  it('장터 · 대자보 — 처음 한 번, 대자보는 컬렉션을 채울 수 있게 되면 다시', () => {
    assert.equal(pendingGuide(fresh(), 'market'), 'market.intro');
    assert.equal(pendingGuide(fresh(), 'board'), 'board.intro');
    const p = seen(fresh(), ...TOURED);
    const card = COLLECTIONS.flatMap((c) => c.slots).find((s) => s.kind === 'card')!;
    const ready = { ...p, roster: { ...p.roster, [card.id]: { officer: card.id, level: 1, growth: [] } }, cards: { ...p.cards, [card.id]: 3 } } as PlayerProfile;
    assert.equal(pendingGuide(ready, 'board'), 'board.collection');
    assert.equal(pendingGuide(seen(ready, 'board.collection'), 'board'), null);
  });

  it('산 너머 건물 — 지은 것에 처음 들어갈 때만', () => {
    const p = fresh();
    assert.equal(pendingGuide(p, 'building', { building: 'academy' }), null);
    const built = { ...p, buildings: { ...p.buildings, academy: 1 } } as PlayerProfile;
    assert.equal(pendingGuide(built, 'building', { building: 'academy' }), 'building.academy');
    assert.equal(pendingGuide(built, 'building', { building: 'farm' }), null);
    assert.equal(pendingGuide(seen(built, 'building.academy'), 'building', { building: 'academy' }), null);
  });
});

describe('황제 등극', () => {
  // 헌제(E급)를 거느린 계정 — 풀에 넣는다(보관함도 보유로 센다, `hasEmperor`)
  const withEmperor = (p: PlayerProfile): PlayerProfile => {
    const id = 'heon-je';
    return { ...p, roster: { ...p.roster, [id]: { ...Object.values(p.roster)[0]!, officer: id } } } as PlayerProfile;
  };

  it('헌제가 들어오면 인사 다음, 밀린 레벨 안내보다 먼저 — 호칭은 도시 레벨 그대로(군주가 황제가 되는 것이 아니다)', () => {
    const p = withEmperor(seen(at(fresh(), 5), 'main.intro'));
    assert.ok(hasEmperor(p));
    assert.equal(pendingGuide(p, 'main', { view: 'core', extended: false }), 'emperor');
    assert.equal(guideHonor(p), 3);
    assert.equal(pendingGuide(seen(p, 'emperor'), 'main', { view: 'core', extended: false }), 'city.lv5');
  });

  it('헌제가 없으면 안 나오고, 호칭은 도시 레벨을 따른다', () => {
    const p = seen(at(fresh(), 5), 'main.intro', 'city.lv5');
    assert.equal(pendingGuide(p, 'main', { view: 'core', extended: false }), null);
    assert.equal(guideHonor(p), 3);
  });
});

describe('본 것 적기', () => {
  it('이미 봤으면 같은 객체 — 화면이 「바뀌었으면 저장」으로 쓴다', () => {
    const p = seen(fresh(), 'main.intro');
    assert.equal(markGuideSeen(p, 'main.intro'), p);
  });
});

describe('그림의 단', () => {
  it('도시 레벨 둘씩 한 사람 — 황제(Lv11)도 다섯째', () => {
    assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(stewardTier), [1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 5]);
  });
});

describe('저장', () => {
  it('클라이언트 소유 — PUT으로 올린 값이 그대로 남는다', () => {
    assert.equal((SERVER_OWNED_FIELDS as readonly string[]).includes('guide'), false);
    const server = fresh();
    const incoming = seen(fresh(), 'main.intro');
    assert.deepEqual(guardServerOwned(incoming, server).guide, { seen: ['main.intro'] });
  });

  it('되접기(JSON 왕복)를 지나도 남는다 — 모르는 id · 겹친 id는 버린다', () => {
    const p = seen(at(fresh(), 3), 'main.intro', 'city.lv3');
    const raw = JSON.parse(JSON.stringify(p)) as { guide: { seen: string[] } };
    raw.guide.seen.push('main.intro', 'nope');
    const back = migrateProfile(raw)!;
    assert.deepEqual(back.guide, { seen: ['main.intro', 'city.lv3', 'city.lv2'] });
    assert.ok(back.guide!.seen.every((id) => (GUIDE_IDS as readonly string[]).includes(id)));
  });
});

describe('지난 설명의 3단 분류 (2026-10-23)', () => {
  it('메인 2단 열두 칸에 저마다 안내가 있다 — 빈 색이 없다', () => {
    for (const topic of GUIDE_MAIN_TOPICS) {
      assert.ok(GUIDE_IDS.some((id) => { const p = GUIDE_PLACE[id]; return p.chapter === 'main' && p.topic === topic; }), topic);
    }
    assert.equal(GUIDE_MAIN_TOPICS.length, 12);
  });

  it('1단은 안내가 서는 화면과 맞는다 — 메인 화면의 안내만 2단을 갖는다', () => {
    for (const id of GUIDE_IDS) {
      const place = GUIDE_PLACE[id];
      // 방어 기록 팝업 · 출정록은 메인의 단추가 여는 것이라 메인의 「수성전」 · 「출정록」 갈래다 (2026-12-17 · 12-31)
      assert.equal(place.chapter === 'main', ['main', 'defense', 'pass'].includes(GUIDE_SCREEN_OF[id]), id);
      assert.ok((GUIDE_CHAPTERS as readonly string[]).includes(place.chapter), id);
    }
  });

  it('들은 것만, 표의 차례로 — 안 들은 칸은 없다', () => {
    const p = seen(fresh(), 'board.intro', 'city.lv5', 'main.intro', 'building.forge', 'city.lv2', 'tutorial.list');
    const shelves = guideShelves(p);
    assert.deepEqual(shelves.map((s) => s.chapter), ['main', 'barracks', 'board', 'forge']);
    const main = shelves[0]!;
    assert.deepEqual(main.topics.map((t) => t.topic), ['intro', 'rank1', 'rank2']);
    // Lv5를 들으면 Lv2 · 3도 함께 지나간 것으로 적힌다(`markGuideSeen`) — 2단 안은 대본 차례
    assert.deepEqual(main.ids, ['main.intro', 'city.lv2', 'city.lv3', 'city.lv5']);
    assert.deepEqual(guideShelves(fresh()), []);
  });
});

// ── 첫 증축의 길 (2026-11-13) — 표지는 그 일을 할 때까지, 말은 한 번 ──
describe('첫 증축의 길 — growthCue · palace.upgrade · city.upgrade', () => {
  const readyToUpgrade = (): PlayerProfile => {
    const p = fresh();
    const extra = OFFICERS.filter((o) => !p.roster[o.id as keyof typeof p.roster]).slice(0, 20);
    return {
      ...p, materials: 99, battleWins: 1,
      roster: { ...p.roster, ...Object.fromEntries(extra.map((o) => [o.id, { ...Object.values(p.roster)[0]!, officer: o.id }])) },
    } as PlayerProfile;
  };

  it('Lv1 — 조건이 안 찼으면 없고, 다 차면 upgrade', () => {
    assert.equal(growthCue(fresh()), null);
    assert.equal(growthCue(readyToUpgrade()), 'upgrade');
    // 말을 들었어도(`city.ready`) 표지는 남는다 — 증축할 때까지
    assert.equal(growthCue(seen(readyToUpgrade(), 'city.ready')), 'upgrade');
  });

  it('upgrade — 궁궐은 [도시 관리]를, 도시 관리는 [도시 증축]을 한 번씩 (궁궐 소개를 들은 뒤)', () => {
    const r = seen(readyToUpgrade(), ...TOURED);
    assert.equal(pendingGuide(r, 'palace'), 'palace.upgrade');
    assert.equal(pendingGuide(seen(r, 'palace.upgrade'), 'palace'), null);
    assert.equal(pendingGuide(r, 'city'), 'city.upgrade');
    assert.equal(pendingGuide(seen(r, 'city.upgrade'), 'city'), null);
    // 조건이 안 찼으면 없다 (도시 관리는 조건을 채우는 법을 따로 한 번 말한다 — city.intro, 2026-11-14)
    assert.equal(pendingGuide(seen(fresh(), ...TOURED), 'palace'), null);
    assert.equal(pendingGuide(seen(fresh(), ...TOURED), 'city'), null);
  });

  it('증축하면 표지가 꺼진다 — 건물은 증축이 함께 올렸다(2026-11-23)', () => {
    const r = readyToUpgrade();
    const up = seen(applyCityUpgrade(r, 1_000, ['academy', 'farm', 'forge']), 'city.upgrade', 'city.intro', 'city.upgraded');
    assert.equal(up.cityLevel, 2);
    assert.equal(up.buildings.farm, 1);
    assert.equal(growthCue(up), null);
    assert.equal(pendingGuide(up, 'city'), null);
  });
});

// ── 첫 편성 · 첫 수성군 · 방침 (2026-11-13, 12-16 시나리오 3) ──
describe('첫 편성에서 방침까지', () => {
  const basics = (): PlayerProfile => SORTIE_TUTORIALS.reduce(applyTutorialDone, seen(fresh(), ...TOURED));
  const noDefense = (p: PlayerProfile): PlayerProfile => { const q = withGarrisons(p); return { ...q, squads: q.squads.filter((s) => s.role !== 'defense') }; };

  it('부대 관리 — 소개 → (공격대를 짠 뒤) 수성군 → (둘 다 서면) 출진', () => {
    const p = basics();
    assert.equal(pendingGuide(p, 'squads'), 'squads.intro');
    const a = seen(p, 'squads.intro');
    assert.equal(pendingGuide(a, 'squads'), null, '공격대가 설 때까지는 초록 표지만');
    assert.equal(pendingGuide(noDefense(a), 'squads'), 'squads.defense');
    const both = withGarrisons(a);
    assert.equal(pendingGuide(both, 'squads'), 'squads.march');
    assert.equal(pendingGuide(seen(both, 'sortie.intro'), 'squads'), null, '출정을 이미 봤으면 더 이끌지 않는다');
  });

  it('부대 편집 — 공격대는 King → Rock → Queen → 배치, 완성된 공격대가 있으면 조용하다', () => {
    const p = basics();
    assert.equal(pendingGuide(p, 'squadEdit', { role: 'attack', filled: 0 }), 'squadEdit.king');
    assert.equal(pendingGuide(p, 'officerPick'), 'officerPick.intro');
    assert.equal(pendingGuide(p, 'squadEdit', { role: 'attack', filled: 1 }), 'squadEdit.rock');
    assert.equal(pendingGuide(p, 'squadEdit', { role: 'attack', filled: 2 }), 'squadEdit.queen');
    for (const filled of [3, 5]) assert.equal(pendingGuide(p, 'squadEdit', { role: 'attack', filled }), 'squadEdit.deploy');
    assert.equal(pendingGuide(p, 'squadSaveAsk', { role: 'attack' }), 'squadEdit.saveAsk');
    assert.equal(pendingGuide(noDefense(p), 'squadEdit', { role: 'attack', filled: 0 }), null);
    assert.equal(pendingGuide(noDefense(p), 'squadEdit', { role: 'defense', filled: 0 }), 'squadEdit.garrison');
    assert.equal(pendingGuide(withGarrisons(p), 'squadEdit', { role: 'defense', filled: 0 }), null);
  });

  it('배치 — 소개 → King을 누르면 한 마디 → 세워 봐야 끝 마디. 수성군은 제 말 하나', () => {
    const p = basics();
    const at = (x: PlayerProfile, ctx: object): GuideId | null => pendingGuide(x, 'squadDeploy', { role: 'attack', ...ctx });
    assert.equal(at(p, { placed: true }), 'squadDeploy.intro', '소개부터');
    const a = seen(p, 'squadDeploy.intro');
    assert.equal(at(a, {}), null, '아직 안 눌렀다 — 표지만');
    assert.equal(at(a, { placing: true }), 'squadDeploy.pick');
    const b = seen(a, 'squadDeploy.pick');
    assert.equal(at(b, { placing: true }), null);
    assert.equal(at(b, { placed: true }), 'squadDeploy.done');
    assert.equal(at(seen(b, 'squadDeploy.done'), { placed: true }), null);
    assert.equal(pendingGuide(p, 'squadDeploy', { role: 'defense' }), 'squadDeploy.garrison');
    assert.equal(pendingGuide(withGarrisons(p), 'squadDeploy', { role: 'attack' }), null, '완성된 공격대가 있으면 조용하다');
  });

  it('방침 — 물음 → 수성군에 있는 기물마다 하나씩 → 다 정하면 저장, 끝 마디를 들으면 닫힌다', () => {
    const p = withGarrisons(basics());
    assert.equal(garrisonMissionPending(p), true);
    assert.equal(pendingGuide(p, 'policyAsk'), 'garrison.ask');
    for (const { piece, id } of GARRISON_STEPS) assert.equal(pendingGuide(p, 'garrison', { piece }), id);
    assert.equal(pendingGuide(p, 'garrison', { piece: null }), 'garrison.save');
    const heard = seen(p, 'garrison.save');
    assert.equal(garrisonMissionPending(heard), false);
    assert.equal(pendingGuide(heard, 'garrison', { piece: 'King' }), null);
    const sq = p.squads.find((s) => s.id === 'def')!;
    const saved = setSquadPolicy(p, sq.id, { stances: { [sq.picks[0]!.piece]: 'hold' } });
    assert.equal(garrisonMissionPending(saved), false, '방침을 저장했는데 걸음이 열려 있다');
  });
});

// ── 튜토리얼 목록의 정리 · 첫 결과 · 첫 승리 선물 (2026-12-16 시나리오 2 · 3) ──
describe('튜토리얼 목록 · 첫 결과 · 첫 승리 선물', () => {
  it('목록 — 마친 판마다 정리 + 다음 판, 다섯을 마치면 병영으로, 병영 말을 들은 뒤에는 쪽 넘김', () => {
    let p = seen(fresh(), ...TOURED);
    assert.equal(pendingGuide(p, 'tutorial'), null);
    for (let n = 1; n < BASICS_TAB.length; n++) {
      p = applyTutorialDone(p, BASICS_TAB[n - 1]!);
      assert.equal(pendingGuide(p, 'tutorial'), `tutorial.recap${n}`);
    }
    p = applyTutorialDone(p, BASICS_TAB.at(-1)!);
    assert.equal(pendingGuide(p, 'tutorial'), 'tutorial.allDone');
    p = seen(p, 'tutorial.allDone');
    assert.equal(guideCue(p, 'tutorial'), 'backBtn');
    assert.equal(pendingGuide(p, 'barracks'), 'barracks.sortieOpen');
    p = seen(p, 'barracks.sortieOpen');
    assert.equal(guideCue(p, 'barracks'), 'prepareDoor');
    assert.equal(guideCue(withGarrisons(p), 'barracks'), null);
    assert.equal(pendingGuide(p, 'tutorial'), 'tutorial.pages');
  });

  it('첫 결과 — 보상 한 마디 바로 다음에만 [도시로]. 옛 계정에 뒤늦게 안 나온다', () => {
    assert.equal(pendingGuide(fresh(), 'result'), 'result.first');
    const p = seen(fresh(), 'result.first');
    assert.equal(pendingGuide(p, 'result'), 'result.home');
    assert.equal(pendingGuide(seen(p, 'result.home'), 'result'), null);
    assert.equal(pendingGuide(seen(p, 'sortie.foe'), 'result'), null);
  });

  /** 첫 승리까지 온 계정 — 자재만 모자라다 */
  const won = (materials: number): PlayerProfile => {
    const p = seen(fresh(), ...TOURED);
    const extra = OFFICERS.filter((o) => !p.roster[o.id as keyof typeof p.roster]).slice(0, 20);
    return { ...p, battleWins: 1, materials,
      roster: { ...p.roster, ...Object.fromEntries(extra.map((o) => [o.id, { ...Object.values(p.roster)[0]!, officer: o.id }])) } } as PlayerProfile;
  };
  const need = (): number => { for (let m = 0; ; m++) if (canUpgradeCity(won(m)).ok) return m; };

  /** 서버가 하는 일 — 우편을 보내고(`sendGuideGift`) 사람이 받는다(`claimMail`) */
  const send = (p: PlayerProfile, mail: number, now: number): PlayerProfile => recordGuideGift(p, guideGiftDue(p, now)!, mail, now);
  const take = (p: PlayerProfile, sent: PlayerProfile, id: number, now: number): PlayerProfile => {
    const due = guideGiftDue(p, now)!;
    const mail = { id, sentAt: now, expiresAt: now + MAIL_TTL_MS, targetUid: null, title: { ko: '선물' }, body: { ko: '선물' }, rewards: [due.reward], revokedAt: null } as Mail;
    const r = claimMail(sent, mail, now);
    assert.ok(r.ok);
    return r.profile;
  };
  const main = (p: PlayerProfile, ctx = {}): GuideId | null => pendingGuide(p, 'main', { view: 'core', ...ctx });

  it('첫 증축의 선물 — 자재 말고 조건이 다 차면 증축에 드는 자재를 통째로 우편에, 한 번만', () => {
    const p = won(0);
    assert.deepEqual(guideGiftDue(p)?.reward, { kind: 'materials', delta: need() });
    assert.ok(guideGiftDue(won(need())), '자재가 이미 차 있어도 준다 — 축하 선물이다');
    assert.equal(guideGiftDue({ ...p, battleWins: 0 }), null);
    // 결과 화면 — 첫 보상 이야기 다음에 「메인에서 기다린다」
    assert.equal(pendingGuide(p, 'result'), 'result.first');
    assert.equal(pendingGuide(seen(p, 'result.first'), 'result'), 'result.gift');
    assert.equal(pendingGuide(seen(p, 'result.first', 'result.gift'), 'result'), null);
    // 메인 — 보내는 동안 조용하고, 보내면 우편함을 가리킨다
    assert.equal(main(p), null);
    const sent = send(p, 9, 100);
    assert.equal(guideGiftDue(sent, 200), null, '두 번 안 보낸다');
    assert.equal(main(sent), 'city.gift');
    const heard = seen(sent, 'city.gift');
    assert.equal(main(heard), null, '받기 전에 다음 말이 나오면 안 된다');
    assert.equal(guideCue(heard, 'main'), 'mail');
    assert.equal(mainLead(heard), null);
    const got = take(p, heard, 9, 300);
    assert.equal(canUpgradeCity(got).ok, true);
    assert.equal(main(got), 'city.giftGo');
    assert.equal(mainLead(got), 'palace');
    assert.equal(main(seen(got, 'city.giftGo')), null, '같은 말(city.ready)을 잇지 않는다');
    // 되접기를 지나도 남고, 저장(PUT)으로 못 지운다. 옛 선물(firstWinGiftAt)은 받은 것으로 읽는다
    assert.deepEqual(migrateProfile(JSON.parse(JSON.stringify(got)))!.guideGifts, got.guideGifts);
    assert.deepEqual(guardServerOwned({ ...got, guideGifts: {} }, got).guideGifts, got.guideGifts);
    const old = migrateProfile(JSON.parse(JSON.stringify({ ...p, firstWinGiftAt: 123 })))!;
    assert.equal(guideGiftDue(old), null);
    // 안 받고 기한이 지나면 다시
    assert.ok(guideGiftDue(sent, 100 + MAIL_TTL_MS));
    assert.equal(guideGiftDue(got, 100 + MAIL_TTL_MS), null);
  });

  it('첫 증축 → 첫 강화 → 마을 → 첫 도적떼 — 한 걸음씩 (시나리오 4 ~ 6)', () => {
    let p = seen(take(won(0), send(won(0), 1, 100), 1, 200), 'city.gift', 'city.giftGo', 'palace.upgrade', 'city.upgrade');
    assert.equal(pendingGuide(p, 'cityUpgrade'), 'upgrade.pick');
    p = seen(p, 'upgrade.pick');
    p = spawnFirstRaid(applyCityUpgrade(p, 1_000, ['farm', 'forge', 'academy']), 1_000);
    assert.ok(firstRaidWaiting(p.raid));

    // ⑤ 첫 강화 — 선물 우편 · [마을로]는 아직 없다
    assert.equal(levelLesson(p), 'send');
    assert.equal(townHeld(p), true);
    assert.equal(pendingGuide(p, 'city'), 'city.upgraded');
    p = seen(p, 'city.upgraded');
    assert.equal(guideCue(p, 'city'), 'homeBtn');
    assert.equal(main(p), 'city.lv2');
    p = seen(p, 'city.lv2');
    const due = guideGiftDue(p)!;
    assert.equal(due.reward.kind, 'cards');
    assert.equal(OFFICERS.find((o) => o.id === due.officer)!.grade, 'S');
    // 튜토리얼의 1장이 있든 없든 3장 (2026-12-17 기획자)
    assert.equal((due.reward as { delta: number }).delta, 3);
    assert.equal((guideGiftDue({ ...p, cards: { ...p.cards, [due.officer!]: 1 } })!.reward as { delta: number }).delta, 3);
    const sent = send(p, 2, 2_000);
    assert.equal(main(sent), 'level.gift');
    p = take(p, seen(sent, 'level.gift'), 2, 3_000);
    assert.equal(levelLesson(p), 'lead');
    assert.equal(main(p), 'main.level');
    assert.equal(mainLead(p), 'palace');
    p = seen(p, 'main.level');
    assert.equal(pendingGuide(p, 'palace'), 'palace.level');
    assert.equal(guideCue(p, 'palace'), 'officersDoor');
    p = seen(p, 'palace.level');
    assert.equal(pendingGuide(p, 'officers'), 'officers.level');
    p = seen(p, 'officers.level');
    assert.equal(guideCue(p, 'officers'), 'levelRow');
    assert.equal(pendingGuide(p, 'officerCard', { lesson: false }), null);
    assert.equal(pendingGuide(p, 'officerCard', { lesson: true }), 'card.level');
    assert.equal(pendingGuide(p, 'levelUp', { lesson: true }), 'levelUp.pick');
    p = seen(p, 'card.level', 'levelUp.pick');
    assert.equal(guideCue(p, 'officerCard', { lesson: true }), 'cardLevels');
    p = applyLevelUp(p, due.officer!, 'hp', 'support');
    assert.equal(levelLesson(p), 'done');
    assert.equal(pendingGuide(p, 'officerCard', { lesson: true }), 'card.leveled');
    p = seen(p, 'card.leveled');
    assert.equal(guideCue(p, 'officerCard', { lesson: true }), 'cardClose');
    assert.equal(guideCue(p, 'officers'), 'homeBtn');

    // ⑥ 마을 — 이제 [마을로]
    assert.equal(townHeld(p), false);
    assert.equal(main(p, { extended: true }), 'town.open');
    p = seen(p, 'town.open');
    assert.equal(guideCue(p, 'main'), 'gate');
    assert.equal(pendingGuide(p, 'main', { view: 'ext' }), 'town.enter');
    p = seen(p, 'town.enter');
    assert.equal(guideCue(p, 'main', { view: 'ext' }), 'farmHot');
    const farm = { building: 'farm' };
    assert.equal(pendingGuide(p, 'building', farm), 'raid.first');
    p = seen(p, 'raid.first');
    assert.equal(guideCue(p, 'building', farm), 'guardsOpen');
    assert.equal(pendingGuide(p, 'farmGuards', farm), 'raid.guard');
    p = seen(p, 'raid.guard');
    assert.equal(guideCue(p, 'farmGuards', farm), 'guardSlot');
    assert.equal(pendingGuide(p, 'guardPick', farm), 'raid.pick');
    const advice = guardAdvice(p)!;
    assert.ok(advice.power > advice.foe, `${advice.power} ≤ ${advice.foe}`);
    p = setGuards(seen(p, 'raid.pick'), [{ piece: 'King', officer: advice.officer }]);
    assert.equal(pendingGuide(p, 'farmGuards', farm), 'raid.ready');
    p = seen(p, 'raid.ready');
    assert.equal(guideCue(p, 'farmGuards', farm), 'guardsBack');
    assert.equal(pendingGuide(p, 'building', farm), 'raid.go');
    p = seen(p, 'raid.go');
    assert.equal(guideCue(p, 'building', farm), 'raidOpen');
    assert.equal(pendingGuide(p, 'raidPrep'), 'raid.auto');
    p = seen(p, 'raid.auto');
    assert.equal(guideCue(p, 'raidPrep'), 'raidFight');
    p = autoRaid(p, 5_000);
    assert.equal(p.raid!.status, 'won');
    // 결말의 [확인] 전에는 도적단 퇴치 화면이 말하지 않는다
    assert.equal(pendingGuide(p, 'raidPrep'), null);
    assert.equal(pendingGuide(p, 'raidPrep', { fought: true }), 'raid.after');
    assert.equal(pendingGuide(migrateProfile(JSON.parse(JSON.stringify(p)))!, 'building', farm), 'raid.after');
    p = seen(p, 'raid.after');
    assert.equal(pendingGuide(p, 'building', farm), null, '농지 소개를 또 하지 않는다');

    // 철조망 선물 — 치른 뒤에만, 이야기를 듣는 동안 보내 두고 농지를 나오면(마을이든 성 안이든) 말한다 (2026-12-17 기획자)
    const ext = { view: 'ext' } as const;
    assert.equal(guideGiftDue({ ...p, raid: { ...p.raid!, status: 'pending' } }), null);
    assert.deepEqual(guideGiftDue(p)?.reward, { kind: 'wire', delta: 3 });
    assert.equal(levelLesson(p), null);
    assert.equal(pendingGuide(p, 'main', ext), null, '보내는 동안은 조용하다');
    const wired = send(p, 3, 6_000);
    assert.equal(pendingGuide(wired, 'main', ext), 'wire.gift');
    assert.equal(main(wired, { extended: true }), 'wire.gift');
    const told = seen(wired, 'wire.gift');
    assert.equal(pendingGuide(told, 'main', ext), null);
    assert.equal(guideCue(told, 'main', ext), 'mail');
    assert.equal(guideCue(told, 'main'), 'mail');
    p = take(p, told, 3, 7_000);
    assert.equal(p.raidWire, 3);
    assert.equal(guideCue(p, 'main', ext), 'forgeHot', '철조망까지 받았으면 다음 건물로');
    assert.deepEqual(migrateProfile(JSON.parse(JSON.stringify(p)))!.guideGifts, p.guideGifts);
    assert.equal(guideGiftDue(p, 6_000 + MAIL_TTL_MS), null, '받았으면 다시 안 보낸다');
    // 안 받고 기한이 지나면, 첫 도적떼의 자국이 사라졌어도 다시
    assert.equal(guideGiftDue({ ...told, raid: undefined } as unknown as PlayerProfile, 6_000 + MAIL_TTL_MS)?.kind, 'firstRaid');
  });

  // ── 시나리오 7 ~ 9 · 첫 제조 · 첫 연구 · 수성군의 방침 (2026-12-17 기획자) ──
  const ext = { view: 'ext' } as const;
  const forge = { building: 'forge' };
  const academy = { building: 'academy' };
  /** 첫 도적떼의 이야기와 철조망 선물까지 끝낸 마을 */
  const village = (): PlayerProfile => ({
    ...seen(applyCityUpgrade(won(need()), 1_000, ['farm', 'forge', 'academy']), 'city.lv2', 'card.leveled', 'town.open', 'town.enter', 'raid.after', 'wire.gift'),
    guideGifts: { firstWin: { at: 1, mail: 1, claimed: true }, levelUp: { at: 1, mail: 2, claimed: true }, firstRaid: { at: 1, mail: 3, claimed: true } },
  }) as PlayerProfile;
  const startForge = (p: PlayerProfile): PlayerProfile => applyStartForgeResearch(p, [forgeCandidates(p, 1)[1]!.id], 1_000);
  const startAcademy = (p: PlayerProfile): PlayerProfile => applyStartResearch(p, academyTopics(1)[0]!.id, 1_000);

  it('대장간 → 태학 → 장터의 초기화 — 한 걸음씩 (시나리오 7 ~ 9)', () => {
    let p = village();
    // 철조망 우편이 기다리는 동안은 대장간으로 안 이끈다
    const waiting = { ...p, guideGifts: { ...p.guideGifts, firstRaid: { at: 1, mail: 3 } } } as PlayerProfile;
    assert.equal(pendingGuide(waiting, 'main', ext), null);
    assert.equal(guideCue(waiting, 'main', ext), 'mail');
    assert.equal(pendingGuide(p, 'main', ext), 'town.forge');
    assert.equal(guideCue(p, 'main'), 'gate', '성 안에 있으면 마을로');
    p = seen(p, 'town.forge');
    assert.equal(guideCue(p, 'main', ext), 'forgeHot');
    assert.equal(pendingGuide(p, 'building', forge), 'building.forge');
    p = seen(p, 'building.forge');
    assert.equal(guideCue(p, 'building', forge), 'researchDoor');
    assert.equal(pendingGuide(p, 'forgeRoom', forge), 'forge.room');
    p = seen(p, 'forge.room');
    assert.equal(guideCue(p, 'forgeRoom', forge), 'startBtn');
    p = startForge(p);
    assert.equal(pendingGuide(p, 'building', forge), 'forge.started');
    p = seen(p, 'forge.started');
    assert.equal(guideCue(p, 'building', forge), 'homeBtn');

    assert.equal(pendingGuide(p, 'main', ext), 'town.academy');
    p = seen(p, 'town.academy');
    assert.equal(guideCue(p, 'main', ext), 'academyHot');
    assert.equal(pendingGuide(p, 'building', academy), 'building.academy');
    p = seen(p, 'building.academy');
    assert.equal(pendingGuide(p, 'academyRoom', academy), 'academy.room');
    p = startAcademy(seen(p, 'academy.room'));
    assert.equal(pendingGuide(p, 'building', academy), 'academy.started');
    assert.notEqual(guideQuest(p), 'market', '태학의 말을 다 듣기 전에는 장터로 안 이끈다');
    p = seen(p, 'academy.started');
    assert.equal(guideCue(p, 'building', academy), 'homeBtn');

    assert.equal(guideQuest(p), 'market');
    assert.equal(pendingGuide(p, 'main', ext), 'town.market');
    p = seen(p, 'town.market');
    assert.equal(guideCue(p, 'main', ext), 'gate');
    assert.equal(mainLead(p), 'market');
    assert.equal(pendingGuide(p, 'main'), 'main.market');
    p = seen(p, 'main.market');
    assert.equal(pendingGuide(p, 'market'), 'market.toReset');
    p = seen(p, 'market.toReset');
    assert.equal(guideCue(p, 'market'), 'goodsDoor');
    assert.equal(pendingGuide(p, 'marketGoods'), 'goods.reset');
    p = seen(p, 'goods.reset');
    assert.notEqual(guideQuest(p), 'market');
    assert.equal(pendingGuide(p, 'main', ext), null);
    assert.equal(guideCue(p, 'main', ext), null);
  });

  it('첫 제조 — 축하를 본 뒤 금화 우편, 그 병기를 사면 끝', () => {
    let p = collectForgeResearch(startForge(seen(village(), 'building.forge', 'forge.room', 'forge.started')), 1_000 + FORGE_RESEARCH_MS);
    assert.equal(guideGiftDue(p), null, '축하를 보기 전에는 안 보낸다');
    assert.equal(pendingGuide(p, 'building', forge), null);
    p = applyAckForge(p);
    assert.deepEqual(guideGiftDue(p), { kind: 'firstForge', reward: { kind: 'gold', delta: 2 } });
    assert.equal(pendingGuide(p, 'building', forge), 'forge.first');
    p = seen(p, 'forge.first');
    assert.equal(guideCue(p, 'building', forge), 'homeBtn');
    assert.equal(guideCue(p, 'main', ext), 'gate', '성 안의 선물이 태학보다 먼저');
    const sent = send(p, 4, 9_000);
    assert.equal(pendingGuide(sent, 'main'), 'craft.gift');
    const told = seen(sent, 'craft.gift');
    assert.equal(guideCue(told, 'main'), 'mail');
    const gold = p.gold;
    p = take(p, told, 4, 10_000);
    assert.equal(p.gold, gold + 2);
    assert.deepEqual(migrateProfile(JSON.parse(JSON.stringify(p)))!.guideGifts, p.guideGifts);
    assert.equal(guideQuest(p), 'craft');
    assert.equal(mainLead(p), 'market');
    assert.equal(pendingGuide(p, 'main'), 'main.craft');
    assert.equal(pendingGuide(p, 'market'), 'market.toForged');
    p = seen(p, 'main.craft', 'market.toForged');
    assert.equal(guideCue(p, 'market'), 'itemsDoor');
    assert.equal(firstForged(p), forgeCandidates(p, 1)[1]!.id);
    assert.equal(pendingGuide(p, 'marketItems'), 'items.forged');
    p = seen(p, 'items.forged');
    assert.equal(guideCue(p, 'marketItems'), 'forgedItem');
    assert.equal(guideCue(p, 'marketItems', { bought: true }), null);
    assert.notEqual(guideQuest(p), 'craft');
    // 이미 여럿 만든 계정에는 뒤늦게 보내지 않는다
    const two = { ...village(), forge: { done: [1, 2].map((level) => ({ level, items: [forgeCandidates(p, level)[0]!.id], doneAt: 1 })) } } as PlayerProfile;
    assert.equal(guideGiftDue(two), null);
  });

  it('첫 연구 — 그 책략을 익힌 장수가 있을 때만 상세까지, 없으면 학사가 한마디', () => {
    const topic = academyTopics(1)[0]!;
    const base = upgradeDef(topic.id)!.base! as never;
    const fin = (p: PlayerProfile): PlayerProfile => collectResearch(startAcademy(p), 1_000_000);
    const start = seen(village(), 'building.academy', 'academy.room', 'academy.started');
    const nobody = applyAckResearch(fin(start));
    assert.equal(researchLesson(nobody), null);
    assert.equal(pendingGuide(nobody, 'main'), null);
    assert.equal(pendingGuide(nobody, 'building', academy), 'academy.nobody');

    const who = Object.keys(start.roster)[0]! as keyof PlayerProfile['roster'];
    const inst = start.roster[who]!;
    const knows = { ...start, roster: { ...start.roster, [who]: { ...inst, level: 2, growth: [{ stat: 'hp', tactics: [base] }] } } } as PlayerProfile;
    assert.equal(researchLesson(fin(knows)), null, '축하를 보기 전');
    let p = applyAckResearch(fin(knows));
    assert.deepEqual(researchLesson(p), { tactic: topic.id, officer: who });
    assert.equal(pendingGuide(p, 'building', academy), null);
    assert.equal(pendingGuide(p, 'main'), 'research.done');
    assert.equal(pendingGuide(p, 'main', ext), 'research.done');
    p = seen(p, 'research.done');
    assert.equal(pendingGuide(p, 'main'), 'main.research');
    assert.equal(mainLead(p), 'palace');
    p = seen(p, 'main.research');
    assert.equal(guideCue(p, 'palace'), 'officersDoor');
    assert.equal(pendingGuide(p, 'officers'), 'officers.research');
    p = seen(p, 'officers.research');
    assert.equal(guideCue(p, 'officers'), 'researchRow');
    assert.equal(pendingGuide(p, 'officerCard', { knows: false }), null);
    assert.equal(pendingGuide(p, 'officerCard', { knows: true }), 'card.research');
    assert.notEqual(guideQuest(seen(p, 'card.research')), 'research');
  });

  it('수성군의 책략 · 고유기술 — 장수를 올린 뒤 병영에서, 두 판을 다 보면 끝', () => {
    const base = seen(BASICS_TAB.reduce((q, id) => applyTutorialDone(q, id), withGarrisons(village())), 'barracks.intro', 'barracks.sortieOpen', 'sortie.intro', 'squads.intro', 'squads.march', 'garrison.intro', 'garrison.save');
    const p0 = setSquadPolicy(base, 'def', { stances: { King: 'hold' } } as never);
    assert.equal(policyLesson(p0), Object.values(p0.roster).some((o) => o.level >= 2));
    const who = Object.keys(p0.roster)[0]! as keyof PlayerProfile['roster'];
    let p = { ...p0, roster: { ...p0.roster, [who]: { ...p0.roster[who]!, level: 2, growth: [{ stat: 'hp', tactics: ['heal'] }] } } } as unknown as PlayerProfile;
    assert.equal(policyLesson(p), true);
    assert.equal(pendingGuide(p, 'barracks'), 'barracks.policy');
    p = seen(p, 'barracks.policy');
    assert.equal(guideCue(p, 'barracks'), 'prepareDoor');
    assert.equal(pendingGuide(p, 'squads'), 'squads.policy');
    p = seen(p, 'squads.policy');
    assert.equal(guideCue(p, 'squads'), 'defenseDoor');
    assert.equal(pendingGuide(p, 'squadEdit', { role: 'defense', filled: 3 }), 'squadEdit.policy');
    p = seen(p, 'squadEdit.policy');
    assert.equal(pendingGuide(p, 'garrison', { tab: 'stance' }), 'garrison.more');
    p = seen(p, 'garrison.more');
    assert.equal(guideCue(p, 'garrison', { tab: 'stance' }), 'policyNext');
    assert.equal(guideCue(p, 'garrison', { tab: 'tactic' }), null, '그 판의 말을 듣기 전');
    assert.equal(pendingGuide(p, 'garrison', { tab: 'tactic' }), 'garrison.tactic');
    p = seen(p, 'garrison.tactic');
    assert.equal(guideCue(p, 'garrison', { tab: 'tactic' }), 'policyNext');
    p = seen(p, 'garrison.skill');
    assert.equal(policyLesson(p), false);
    assert.equal(guideCue(p, 'barracks'), null);
  });

  it('첫 도적떼는 기다린다 — 자동 항복이 없고 출정을 안 막고, 며칠 뒤 물리친 그날은 또 안 온다', () => {
    const DAY = 86_400_000;
    const p = spawnFirstRaid(applyCityUpgrade(won(need()), DAY, ['farm', 'forge', 'academy']), DAY);
    assert.equal(raidAutoSurrenderAt(p), null);
    assert.equal(raidBlocksSortie(p).ok, true);
    const later = syncRaid(p, 4 * DAY, { spawn: true });
    assert.ok(firstRaidWaiting(later.raid));
    const done = autoRaid(setGuards(later, [{ piece: 'King', officer: guardAdvice(later)!.officer }]), 4 * DAY);
    assert.equal(syncRaid(done, 4 * DAY + 1_000, { spawn: true }).raid!.first, true);
    const next = syncRaid(done, 5 * DAY, { spawn: true }).raid!;
    assert.equal(next.first, undefined);
    assert.equal(next.status, 'pending');
    // 이미 도적떼를 겪은 계정은 그대로
    assert.equal(spawnFirstRaid(done, 9 * DAY), done);
  });

  it('강화할 S급이 없으면 마을을 안 감춘다 · [마을로]를 이미 배웠으면 도로 안 감춘다', () => {
    const p = applyCityUpgrade(won(need()), 1_000, ['farm', 'forge', 'academy']);
    assert.equal(townHeld(p), true);
    assert.equal(townHeld(seen(p, 'town.open')), false);
    const noS = { ...p, roster: Object.fromEntries(Object.entries(p.roster).filter(([id]) => OFFICERS.find((o) => o.id === id)!.grade !== 'S')) } as PlayerProfile;
    assert.equal(townHeld(noS), false);
  });

  it('길 안내 걸음은 지난 설명에 안 남는다', () => {
    const p = seen(fresh(), ...GUIDE_IDS);
    const shown = guideShelves(p).flatMap((s) => s.ids);
    assert.deepEqual(shown.filter((id) => GUIDE_STEPS.has(id)), []);
    assert.equal(shown.length, GUIDE_IDS.length - GUIDE_STEPS.size);
  });
});

// 첫 판 점검으로 채운 빈자리 (2026-11-14, history/2026-11-14_내관안내_빈자리점검.md)
describe('처음 만나는 화면 · 사건 — 2026-11-14 점검', () => {
  it('도시 관리 — 조건이 안 찼으면 city.intro 한 번, 찼으면 원래 길(city.upgrade)', () => {
    assert.equal(pendingGuide(fresh(), 'city'), 'city.intro');
    assert.equal(pendingGuide(seen(fresh(), ...TOURED), 'city'), null);
    const ready = { ...seen(fresh(), ...TOURED), materials: 99, battleWins: 1, roster: Object.fromEntries(OFFICERS.slice(0, 20).map((o) => [o.id, { ...Object.values(fresh().roster)[0]!, officer: o.id }])) } as PlayerProfile;
    assert.equal(canUpgradeCity(ready).ok, true);
    assert.equal(pendingGuide(ready, 'city'), 'city.upgrade');
  });

  it('첫 부상은 메인에서 한 번 — 장수 일람은 레벨업만 말한다 (2026-12-17)', () => {
    const p = fresh();
    const id = Object.keys(p.roster)[0]!;
    const hurt = { ...p, roster: { ...p.roster, [id]: { ...p.roster[id as keyof typeof p.roster]!, injuredAt: 1 } } } as PlayerProfile;
    assert.equal(pendingGuide(p, 'officers'), 'officers.intro', '처음 들어오면 장수를 눌러 보라');
    const toured = (x: PlayerProfile): PlayerProfile => seen(x, ...TOURED);
    assert.equal(pendingGuide(toured(p), 'officers'), null);
    assert.equal(pendingGuide(toured(hurt), 'officers'), null);
    assert.equal(pendingGuide(toured(hurt), 'main', { view: 'core' }), 'main.injury');
    assert.equal(pendingGuide(seen(toured(hurt), 'main.injury'), 'main', { view: 'core' }), null);
    const both = at({ ...hurt, cards: { ...hurt.cards, [id]: cardsToLevelUp(1) } } as PlayerProfile, 3);
    assert.equal(pendingGuide(toured(both), 'officers'), 'officer.levelup');
    assert.equal(pendingGuide(seen(toured(both), 'officer.levelup'), 'officers'), null);
  });

  it('공성전 · 장터 안 — 처음 한 번, 장터 안은 장터 소개를 들은 뒤에만', () => {
    assert.equal(pendingGuide(fresh(), 'siege'), 'siege.intro');
    assert.equal(pendingGuide(fresh(), 'marketMerc'), null);
    const m = seen(fresh(), 'market.intro');
    assert.equal(pendingGuide(m, 'marketMerc'), 'market.merc');
    assert.equal(pendingGuide(m, 'marketItems'), 'market.items');
    assert.equal(pendingGuide(seen(m, 'market.merc', 'market.items'), 'marketMerc'), null);
  });
});

// 2026-11-14 둘째 지정 — 증축 안내는 매번 · 전투 기초 다섯 · 장터 Lv2 · 장수 일람과 상세
describe('2026-11-14 둘째 지정', () => {
  const stocked = (p: PlayerProfile): PlayerProfile => {
    const extra = OFFICERS.filter((o) => !p.roster[o.id as keyof typeof p.roster]).slice(0, 40);
    return { ...p, materials: 999, battleWins: 999, roster: { ...p.roster, ...Object.fromEntries(extra.map((o) => [o.id, { ...Object.values(p.roster)[0]!, officer: o.id }])) } } as PlayerProfile;
  };
  const toured = (p: PlayerProfile): PlayerProfile => seen(p, ...TOURED);

  it('「증축할 채비」는 증축마다 — 증축하면 들은 기록에서 지워지고, 다음 레벨 조건이 차면 다시 나온다', () => {
    // 첫 증축의 말은 선물 쪽이 한다(시나리오 4) — 이 말은 두 번째 증축부터
    const lv1 = { ...toured(stocked(fresh())), guideGifts: { firstWin: { at: 1, mail: 1, claimed: true } } } as PlayerProfile;
    assert.equal(pendingGuide(lv1, 'main', { view: 'core' }), 'city.giftGo');
    const up = applyCityUpgrade(seen(lv1, 'city.ready', 'city.lv2'), 1_000, ['academy', 'farm', 'forge']);
    assert.equal(guideSeen(up, 'city.ready'), false, '증축하면 다시 들을 수 있다');
    assert.equal(guideSeen(up, 'main.intro'), true, '다른 들은 기록은 그대로');
    // Lv2 — 건물은 증축이 함께 올렸다. 다음 조건이 차 있으면 곧바로 다시 말한다
    const lv2 = { ...seen(up, 'card.leveled', 'town.open'), guideGifts: { ...up.guideGifts, levelUp: { at: 1, mail: 2, claimed: true } } } as PlayerProfile;
    assert.equal(canUpgradeCity(lv2).ok, true, JSON.stringify(canUpgradeCity(lv2)));
    assert.equal(pendingGuide(lv2, 'main', { view: 'core', extended: true }), 'city.ready');
    assert.equal(growthCue(lv2), 'upgrade', 'Lv2에서도 표지가 선다');
  });

  it('누적 승리가 모자라면 「증축할 채비」가 안 나온다', () => {
    const p = { ...toured(stocked(fresh())), battleWins: 0 };
    assert.equal(canUpgradeCity(p).ok, false);
    assert.equal(pendingGuide(p, 'main', { view: 'core' }), null);
  });

  it('병영 — 기본 셋만 끝냈으면 아직 「잠겼다」, 일기토 · 설전까지 끝내야 「출정 길이 열렸다」', () => {
    const three = BASIC_TUTORIALS.reduce(applyTutorialDone, fresh());
    assert.equal(pendingGuide(three, 'barracks'), 'barracks.intro');
    assert.equal(pendingGuide(seen(three, 'barracks.intro'), 'barracks'), null);
    const five = SORTIE_TUTORIALS.reduce(applyTutorialDone, fresh());
    assert.equal(pendingGuide(seen(five, 'barracks.intro'), 'barracks'), 'barracks.sortieOpen');
  });

  it('장터 — 소개 뒤 홈에서는 더 말하지 않고(아이템을 Lv1부터 판다, 2026-11-28), 보관함은 처음 들어갈 때', () => {
    const m = seen(fresh(), ...TOURED);
    assert.equal(pendingGuide(m, 'market'), null);
    const lv2 = { ...m, buildings: { ...m.buildings, market: 2 } } as PlayerProfile;
    assert.equal(pendingGuide(lv2, 'market'), null);
    assert.equal(pendingGuide(m, 'marketStorage'), null, '빈 보관함에서는 가리킬 단추가 없다');
    const owned = { ...m, marketOwned: { [MARKET_ITEMS[0]!.id]: 1 } } as PlayerProfile;
    assert.equal(pendingGuide(owned, 'marketStorage'), 'storage.item');
  });

  it('장수 일람 → 상세 — 상세를 한 번 열어 봤으면 일람의 첫 안내는 건너뛴다', () => {
    assert.equal(pendingGuide(fresh(), 'officers'), 'officers.intro');
    assert.equal(pendingGuide(fresh(), 'officerCard'), 'officer.card');
    assert.equal(pendingGuide(seen(fresh(), 'officer.card'), 'officers'), 'officers.back', '둘러보는 중이면 돌아가는 길');
    assert.equal(pendingGuide(seen(fresh(), ...TOURED), 'officers'), null);
    assert.equal(pendingGuide(seen(fresh(), 'officer.card'), 'officerCard'), null);
    // 「하나 눌러 보소서」 뒤 상세를 열기 전에는 다른 말(부상 등)을 잇지 않는다
    const hurt = seen({ ...fresh(), roster: Object.fromEntries(Object.entries(fresh().roster).map(([k, v]) => [k, { ...v, injuredAt: 1 }])) } as PlayerProfile, 'officers.intro');
    assert.equal(pendingGuide(hurt, 'officers'), null);
  });
});

/**
 * 도중에 만날 수 있는 일 다섯 (2026-12-17 기획자) — 첫 증축 전에 닿을 수 있는 다섯 갈래를 **처음부터 끝까지** 걷는다.
 * 걸음마다 「이 화면에서 이 말」과 「다음에 누를 곳」을 함께 본다 — 한쪽만 어긋나면 말은 하는데 빛나는 곳이 없다.
 */
describe('도중에 만날 수 있는 일 (2026-12-17)', () => {
  const toured = (): PlayerProfile => seen(fresh(), ...TOURED);
  const pend = (p: PlayerProfile, screen: GuideScreen, ctx = {}) => pendingGuide(p, screen, { view: 'core', ...ctx });
  const withOfficer = (p: PlayerProfile, id: string): PlayerProfile =>
    ({ ...p, roster: { ...p.roster, [id]: { ...Object.values(p.roster)[0]!, officer: id } } }) as PlayerProfile;
  /** 그 컬렉션의 칸을 앞에서부터 `n`개 채울 수 있게 — 카드 칸만 있는 컬렉션 */
  const cardOnly = COLLECTIONS.find((c) => c.slots.length > 1 && c.slots.every((s) => s.kind === 'card' && OFFICERS.find((o) => o.id === s.id)?.grade !== 'E'))!;
  const stock = (p: PlayerProfile, n: number): PlayerProfile =>
    cardOnly.slots.slice(0, n).reduce((q, s) => ({ ...withOfficer(q, s.id), cards: { ...q.cards, [s.id]: 3 } }) as PlayerProfile, p);

  it('황제 — 용병 시장 → 메인 → 궁궐 → 장수 일람 → 상세, 가리킴도 궁궐로', () => {
    let p = withOfficer(toured(), 'heon-je');
    assert.equal(guideQuest(p), 'emperor');
    assert.equal(pend(p, 'marketMerc'), 'merc.emperor');
    p = seen(p, 'merc.emperor');
    assert.equal(guideCue(p, 'marketMerc'), 'homeBtn');
    assert.equal(mainLead(p), 'palace');
    assert.equal(pend(p, 'main'), 'emperor');
    p = seen(p, 'emperor');
    assert.equal(guideCue(p, 'marketMerc'), null, '메인에서 들었으면 장터가 다시 안 이끈다');
    assert.equal(pend(p, 'palace'), 'palace.emperor');
    p = seen(p, 'palace.emperor');
    assert.equal(guideCue(p, 'palace'), 'officersDoor');
    assert.equal(pend(p, 'officers'), 'officers.emperor');
    p = seen(p, 'officers.emperor');
    assert.equal(guideCue(p, 'officers'), 'emperorRow');
    assert.equal(pend(p, 'officerCard', { emperor: false }), null, '다른 장수를 열면 말하지 않는다');
    assert.equal(pend(p, 'officerCard', { emperor: true }), 'card.emperor');
    p = seen(p, 'card.emperor');
    assert.equal(guideQuest(p), null);
    assert.equal(guideCue(p, 'officers'), null);
  });

  it('첫 등록 — 상세에서는 설명만, 등록하든 안 하든 끝 마디가 한 번', () => {
    let p = stock(toured(), 1);
    assert.equal(guideQuest(p), 'register');
    assert.equal(pend(p, 'marketMerc'), 'merc.register');
    p = seen(p, 'merc.register');
    assert.equal(guideCue(p, 'marketMerc'), 'homeBtn');
    assert.equal(mainLead(p), 'board');
    assert.equal(pend(p, 'main'), 'main.register');
    p = seen(p, 'main.register');
    assert.equal(guideCue(p, 'board'), 'collectionDoor');
    p = seen(p, 'board.collection');
    assert.equal(pend(p, 'collection'), 'collection.register');
    p = seen(p, 'collection.register');
    assert.equal(pend(p, 'collectionCard', { canRegister: false }), null);
    assert.equal(pend(p, 'collectionCard', { canRegister: true }), 'collection.cardRegister');
    p = seen(p, 'collection.cardRegister');
    assert.equal(mainLead(p), null, '설명을 들었으면 메인이 다시 대자보로 안 부른다');
    const registered = applyRegisterSlot(p, cardOnly.id, 0, 1_000);
    for (const q of [p, registered]) assert.equal(pend(q, 'collection'), 'collection.registerEnd');
    for (const q of [p, registered]) assert.equal(pend(seen(q, 'collection.registerEnd'), 'collection'), null);
    assert.equal(pend(seen(stock(p, 1), 'collection.registerEnd'), 'marketMerc'), null, '다시는 알리지 않는다');
  });

  it('첫 완성 — 완성할 수 있는 컬렉션이 생기면, 이미 완성해 본 계정에는 안 나온다', () => {
    const all = stock(seen(toured(), 'collection.cardRegister', 'collection.registerEnd'), cardOnly.slots.length);
    assert.equal(guideQuest(all), 'complete');
    let p = all;
    for (const [screen, id, ctx] of [['marketMerc', 'merc.complete', {}], ['main', 'main.complete', {}], ['board', 'board.complete', {}],
      ['collection', 'collection.complete', {}], ['collectionCard', 'collection.cardComplete', { canComplete: true }],
      ['collection', 'collection.completeEnd', {}]] as const) {
      assert.equal(pend(p, screen, ctx), id);
      p = seen(p, id);
    }
    assert.equal(pend(p, 'collection'), null);
    const done = cardOnly.slots.reduce((q, _s, i) => applyRegisterSlot(q, cardOnly.id, i, 1_000), all);
    assert.equal(guideQuest(done) === 'complete', false);
  });

  it('첫 전투 아이템 — 보관함에서 들리고 거두고, 궁궐의 장수 상세에서 한 번 더', () => {
    const item = MARKET_ITEMS[0]!.id;
    let p = { ...toured(), marketOwned: { [item]: 1 } } as PlayerProfile;
    const who = Object.keys(p.roster)[0]! as keyof typeof p.roster;
    assert.equal(pend(p, 'marketItems'), null, '이번 방문에 산 것이 아니면 판매대에서는 조용하다');
    assert.equal(pend(p, 'marketItems', { bought: true }), 'market.bought');
    p = seen(p, 'market.bought');
    assert.equal(guideCue(p, 'marketItems'), 'storageDoor');
    assert.equal(pend(p, 'marketStorage'), 'storage.item');
    p = seen(p, 'storage.item');
    assert.equal(guideCue(p, 'marketItems'), null);
    assert.equal(guideCue(p, 'marketStorage'), 'storeItem');
    assert.equal(pend(p, 'storagePick'), 'storage.pick');
    p = carryItem(seen(p, 'storage.pick'), who, item);
    assert.equal(pend(p, 'marketStorage'), 'storage.given');
    p = seen(p, 'storage.given');
    assert.equal(guideCue(p, 'marketStorage'), 'storeHeld');
    p = uncarryItem(p, who);
    assert.equal(itemLesson(p), true);
    assert.equal(pend(p, 'marketStorage'), 'storage.revoked');
    p = seen(p, 'storage.revoked');
    assert.equal(itemLesson(p), false);
    assert.equal(guideCue(p, 'marketStorage'), 'homeBtn');
    assert.equal(guideQuest(p), 'items');
    assert.equal(mainLead(p), 'palace');
    assert.equal(pend(p, 'main'), 'main.items');
    p = seen(p, 'main.items');
    assert.equal(guideCue(p, 'palace'), 'officersDoor');
    assert.equal(pend(p, 'officers'), 'officers.items');
    p = seen(p, 'officers.items');
    assert.equal(pend(p, 'officerCard', { canHold: false }), null, '수성군 장수는 아이템을 못 든다');
    assert.equal(pend(p, 'officerCard', { canHold: true }), 'card.items');
    p = seen(p, 'card.items');
    assert.equal(guideCue(p, 'officerCard', { canHold: true }), 'cardItems');
    assert.equal(pend(p, 'heldPick', { held: false }), 'held.pick');
    p = seen(p, 'held.pick');
    assert.equal(guideCue(p, 'heldPick', { held: false }), 'heldCell');
    assert.equal(guideCue(p, 'heldPick', { held: true }), 'heldDone');
    assert.equal(pend(p, 'officerCard', { canHold: true, held: true }), 'card.itemHeld');
    p = seen(p, 'card.itemHeld');
    assert.equal(pend(p, 'heldPick', { held: true }), 'held.revoke');
    p = seen(p, 'held.revoke');
    assert.equal(guideCue(p, 'heldPick', { held: true }), 'heldRevoke');
    assert.equal(guideCue(p, 'heldPick', { held: false }), 'heldDone');
    assert.equal(pend(p, 'officerCard', { canHold: true }), 'items.end');
    p = seen(p, 'items.end');
    assert.equal(guideQuest(p), null);
    assert.equal(guideCue(p, 'palace'), null);
  });

  it('둘러보는 동안에는 어느 것도 안 나온다 — 건물이 잠겨 있어 이끌 수 없다', () => {
    const p = stock(withOfficer(seen(fresh(), 'main.intro', 'market.intro', 'market.merc'), 'heon-je'), 1);
    assert.equal(guideQuest(p), null);
    assert.equal(pend(p, 'marketMerc'), null);
    assert.notEqual(pend(p, 'main'), 'emperor');
  });

  it('첫 승리 선물 · 증축의 길이 열려 있으면 컬렉션은 기다린다 — 용병 시장에서 이미 들었으면 그쪽이 먼저', () => {
    // 첫 승리까지 온 계정 — 장수 · 승리는 찼고 자재만 하나 모자라다
    const won = (m: number): PlayerProfile => OFFICERS.filter((o) => o.grade !== 'E').slice(0, 20)
      .reduce((q, o) => (q.roster[o.id as keyof typeof q.roster] ? q : withOfficer(q, o.id)), { ...stock(toured(), 1), battleWins: 1, materials: m } as PlayerProfile);
    let m = 0;
    while (!canUpgradeCity(won(m)).ok && m < 99) m++;
    const p = recordGuideGift(won(m - 1), guideGiftDue(won(m - 1))!, 3, 100);
    assert.equal(guideQuest(p), null);
    assert.equal(pend(p, 'main'), 'city.gift');
    assert.equal(guideQuest(seen(p, 'merc.register')), 'register');
    assert.equal(guideQuest(seen(p, 'merc.register', 'city.gift')), null);
  });
});

// 더 찾은 여섯 (2026-12-17 기획자, Design/안내_총점검_2)
describe('도중에 만날 수 있는 일 — 더 찾은 여섯', () => {
  const toured = (): PlayerProfile => {
    const p = seen(fresh(), ...TOURED, 'barracks.sortieOpen', 'barracks.prepare');
    return BASICS_TAB.reduce((q, id) => applyTutorialDone(q, id), p);
  };
  const pend = (p: PlayerProfile, screen: GuideScreen, ctx = {}): GuideId | null => pendingGuide(p, screen, { view: 'core', ...ctx });
  const hurt = (p: PlayerProfile): PlayerProfile => {
    const id = Object.keys(p.roster)[0]! as keyof typeof p.roster;
    return { ...p, roster: { ...p.roster, [id]: { ...p.roster[id]!, injuredAt: 1 } } } as PlayerProfile;
  };
  /** 궁궐이 꽉 찬 계정 — 황제 · 컬렉션의 길이 끼지 않게 카드는 안 준다 */
  const full = (p: PlayerProfile): PlayerProfile => {
    const base = Object.values(p.roster)[0]!;
    const extra = OFFICERS.filter((o) => o.grade !== 'E' && !p.roster[o.id as keyof typeof p.roster]).slice(0, poolCap(p) - Object.keys(p.roster).length);
    return { ...p, roster: { ...p.roster, ...Object.fromEntries(extra.map((o) => [o.id, { ...base, officer: o.id }])) } } as PlayerProfile;
  };

  it('메인 — 첫 부상 → 자리를 비운 사이 → 첫 패배, 저마다 한 번', () => {
    let p = hurt(toured());
    const ctx = { lost: true, attacks: 2 };
    for (const id of ['main.injury', 'main.defense', 'main.defeat'] as const) {
      assert.equal(pend(p, 'main', ctx), id);
      p = seen(p, id);
    }
    assert.equal(pend(p, 'main', ctx), null);
    assert.equal(pend(toured(), 'main'), null, '지지도 공격받지도 않았으면 조용하다');
    assert.equal(pend(seen(fresh(), 'main.intro'), 'main', ctx), null, '둘러보는 동안은 기다린다');
  });

  it('방어 기록 — 성문 단추가 열어 볼 때까지 빛나고, 그동안 건물은 안 가리킨다', () => {
    let p = toured();
    assert.equal(pend(p, 'defense', { attacks: 2 }), null, '메인의 말을 들은 뒤에');
    p = seen(p, 'main.defense');
    assert.equal(defenseLead(p), true);
    assert.equal(guideCue(p, 'main'), 'defenseBtn');
    assert.equal(mainLead(p), null);
    assert.equal(pend(p, 'defense', { attacks: 0 }), null, '빈 목록에서는 가리킬 줄이 없다');
    assert.equal(pend(p, 'defense', { attacks: 2 }), 'defense.list');
    assert.equal(guideCue(seen(p, 'defense.list'), 'main'), null);
  });

  it('군량 — 공격대가 나갈 군량이 모자랄 때 병영, 그다음 도시 물자', () => {
    const p = withGarrisons(toured());
    const poor = { ...p, grain: 0 } as PlayerProfile;
    assert.equal(pend({ ...p, grain: 20 } as PlayerProfile, 'barracks'), null);
    assert.equal(pend(poor, 'marketGoods'), null, '병영에서 듣기 전');
    assert.equal(pend(poor, 'barracks'), 'grain.short');
    const told = seen(poor, 'grain.short');
    assert.equal(pend(told, 'barracks'), null);
    assert.equal(pend(told, 'marketGoods'), 'goods.grain');
    assert.equal(pend({ ...told, grain: 20 } as PlayerProfile, 'marketGoods'), null, '채워졌으면 할 말이 없다');
  });

  it('궁궐이 가득 찼다 — 용병 시장 → 메인 → 궁궐 → 도시 관리', () => {
    let p = full(toured());
    assert.equal(guideQuest(p), null, '용병 시장에서 듣기 전에는 안 이끈다');
    assert.equal(pend(p, 'marketMerc'), 'merc.full');
    p = seen(p, 'merc.full');
    assert.equal(guideCue(p, 'marketMerc'), 'homeBtn');
    assert.equal(mainLead(p), 'palace');
    assert.equal(pend(p, 'main'), 'main.full');
    p = seen(p, 'main.full');
    assert.equal(guideCue(p, 'marketMerc'), null);
    assert.equal(pend(p, 'palace'), 'palace.full');
    p = seen(p, 'palace.full');
    assert.equal(guideCue(p, 'palace'), 'cityDoor');
    assert.equal(pend(p, 'city'), 'city.full');
    p = seen(p, 'city.full');
    assert.equal(guideQuest(p), null);
    assert.equal(pend({ ...full(toured()), buildings: { ...toured().buildings, palace: 5 } } as PlayerProfile, 'marketMerc'), null, '더 키울 수 없으면 이끌 곳이 없다');
  });

  it('같은 장수의 카드 — 이번 모집에서 나왔을 때, 컬렉션의 길이 먼저', () => {
    assert.equal(pend(toured(), 'marketMerc'), null);
    assert.equal(pend(toured(), 'marketMerc', { dup: true }), 'merc.dup');
    assert.equal(pend(seen(toured(), 'merc.dup'), 'marketMerc', { dup: true }), null);
  });

  it('선전포고 — 부름과 판, 저마다 한 번', () => {
    assert.equal(pend(toured(), 'warCall'), 'war.call');
    assert.equal(pend(seen(toured(), 'war.call'), 'warCall'), null);
    assert.equal(pend(toured(), 'warInbox'), 'war.inbox');
  });
});

describe('시나리오 10 — 둘째 증축 · 진급 · 새로 커진 곳 둘러보기 (2026-12-18 기획자)', () => {
  /** 첫 증축(농지 · 대장간 · 태학)까지 마친 도시 Lv2 */
  const lv2 = (): PlayerProfile => ({ ...seen(fresh(), ...TOURED, 'city.lv2', 'card.leveled', 'palace.upgrade', 'city.upgrade'), cityLevel: 2,
    buildings: { ...fresh().buildings, academy: 1, farm: 1, forge: 1 } });
  /** 둘째 증축 — 궁궐 · 병영 · 병원을 골랐다 */
  const lv3 = (): PlayerProfile => ({ ...lv2(), cityLevel: 3, buildings: { ...lv2().buildings, palace: 2, barracks: 2, hospital: 1 } });

  it('첫 증축을 마치면 궁궐 · 도시 관리의 「누르소서」를 둘째 증축에 다시 듣는다', () => {
    const base = fresh();
    const extra = OFFICERS.filter((o) => !base.roster[o.id as keyof typeof base.roster]).slice(0, 20);
    const ready = { ...base, materials: 99, battleWins: 1,
      roster: { ...base.roster, ...Object.fromEntries(extra.map((o) => [o.id, { ...Object.values(base.roster)[0]!, officer: o.id }])) } } as PlayerProfile;
    const r = seen(ready, ...TOURED, 'palace.upgrade', 'city.upgrade');
    const up = applyCityUpgrade(r, 1_000, ['academy', 'farm', 'forge']);
    assert.equal(guideSeen(up, 'palace.upgrade'), false);
    assert.equal(guideSeen(up, 'city.upgrade'), false);
    assert.equal(guideSeen(applyCityUpgrade(seen(r, 'city.promoted'), 1_000, ['academy', 'farm', 'forge']), 'city.promoted'), false, '진급 축하도 증축마다 다시');
  });

  it('증축 판 — 진급 레벨로 오르면 궁궐이 정해져 있다는 말(한 번)', () => {
    assert.equal(pendingGuide(lv2(), 'cityUpgrade'), 'upgrade.palace');
    assert.equal(pendingGuide(seen(lv2(), 'upgrade.palace'), 'cityUpgrade'), null);
    assert.equal(pendingGuide({ ...lv3(), cityLevel: 3 }, 'cityUpgrade'), 'upgrade.free', 'Lv4로 오르는 증축은 궁궐이 정해져 있지 않다 — 셋 다 마음대로 (시나리오 11)');
  });

  it('진급 — 도시 관리가 메인으로 이끌고, 메인의 축하 전까지 옷 · 호칭은 앞 단', () => {
    const p = lv3();
    assert.equal(promotionPending(p), 3);
    assert.equal(guideRankLevel(p), 2);
    assert.equal(stewardTier(guideRankLevel(p)), 1);
    assert.equal(pendingGuide(p, 'city'), 'city.promoted');
    assert.equal(guideCue(seen(p, 'city.promoted'), 'city'), 'homeBtn');
    assert.equal(pendingGuide(p, 'palace'), null);
    assert.equal(guideCue(seen(p, 'city.promoted'), 'palace'), 'homeBtn');
    assert.equal(pendingGuide(p, 'main', { view: 'core' }), 'city.lv3');
    const after = seen(p, 'city.promoted', 'city.lv3');
    assert.equal(promotionPending(after), null);
    assert.equal(guideRankLevel(after), 3);
    assert.equal(stewardTier(guideRankLevel(after)), 2);
    assert.equal(guideCue(after, 'city'), null);
  });

  it('새로 커진 곳 — 건물마다 처음 들르면 한 마디, 다 들르면 자재 10', () => {
    let p = seen(lv3(), 'city.promoted', 'city.lv3');
    assert.deepEqual(cityGrown(p), ['palace', 'barracks', 'hospital']);
    assert.equal(pendingGuide(p, 'palace'), 'grown.palace');
    assert.equal(pendingGuide(p, 'market'), null, '안 커진 곳은 말하지 않는다');
    assert.equal(pendingGuide(p, 'building', { building: 'hospital' }), 'building.hospital');
    assert.equal(guideCue(seen(p, 'building.hospital'), 'building', { building: 'hospital' }), 'admitDoor');
    assert.equal(pendingGuide(seen(p, 'building.hospital'), 'hospitalWard'), 'hospital.ward');
    assert.equal(guideCue(seen(p, 'building.hospital', 'hospital.ward'), 'building', { building: 'hospital' }), null);
    assert.equal(guideGiftDue(p), null);
    p = seen(p, 'grown.palace', 'grown.barracks', 'building.hospital');
    assert.deepEqual(guideGiftDue(p, 1_000), { kind: 'cityTour', reward: { kind: 'materials', delta: 10 } });
    const sent = recordGuideGift(p, guideGiftDue(p, 1_000)!, 9, 1_000);
    assert.equal(pendingGuide(sent, 'main', { view: 'core' }), 'grown.gift');
    assert.equal(guideCue(sent, 'main', { view: 'core' }), 'mail');
    assert.equal(guideGiftDue(sent, 2_000), null, '한 번만 보낸다');
    // 진급 축하를 듣기 전에는 둘러보기가 안 열린다 · Lv4가 되면 닫힌다
    assert.equal(pendingGuide(lv3(), 'barracks'), pendingGuide({ ...lv3(), cityLevel: 2 } as PlayerProfile, 'barracks'));
    assert.deepEqual(cityGrown({ ...p, cityLevel: 4 } as PlayerProfile), []);
  });

  it('진급 Lv5 · 7 · 9 — 증축이 커진 곳을 적고, 레벨마다 새 둘러보기와 제 선물', () => {
    const base = fresh();
    const extra = OFFICERS.filter((o) => !base.roster[o.id as keyof typeof base.roster]).slice(0, 40);
    // Lv4 → Lv5로 올릴 수 있는 도시 — 앞 둘러보기의 한 마디는 들었다
    const lv4 = seen({ ...base, cityLevel: 4, materials: 999, battleWins: 999,
      buildings: { ...base.buildings, palace: 2, barracks: 2, market: 2, academy: 2, farm: 2, forge: 1, hospital: 1 },
      roster: { ...base.roster, ...Object.fromEntries(extra.map((o) => [o.id, { ...Object.values(base.roster)[0]!, officer: o.id }])) } } as PlayerProfile,
    ...TOURED, 'city.lv3', 'grown.palace', 'grown.gift', 'building.hospital');
    const up = applyCityUpgrade(lv4, 1_000, ['palace', 'forge', 'hospital']);
    assert.equal(up.cityLevel, 5);
    assert.deepEqual(up.grownTour, { level: 5, ids: ['palace', 'hospital', 'forge'] });
    assert.equal(guideSeen(up, 'grown.palace'), false, '레벨마다 다시 듣는다');
    let p = seen(up, 'city.promoted', 'city.lv5');
    assert.deepEqual(cityGrown(p), ['palace', 'hospital', 'forge']);
    assert.equal(pendingGuide(p, 'building', { building: 'hospital' }), 'grown.hospital', '이미 있던 병원이 커졌다');
    p = seen(p, 'grown.palace', 'grown.forge', 'grown.hospital');
    assert.deepEqual(guideGiftDue(p, 1_000), { kind: 'cityTour5', reward: { kind: 'wire', delta: 10 } });
    assert.equal(guideGiftDue({ ...p, cityLevel: 7, grownTour: { level: 7, ids: ['palace'] } } as PlayerProfile, 1_000), null, '진급 축하(city.lv7)를 듣기 전');
    const at7 = seen({ ...p, cityLevel: 7, grownTour: { level: 7, ids: ['palace'] } } as PlayerProfile, 'city.lv7');
    assert.deepEqual(guideGiftDue(at7, 1_000), { kind: 'cityTour7', reward: { kind: 'academyReset', delta: 1 } });
    // Lv4는 진급이 아니라 둘러보기는 없지만, 커진 곳은 적는다 — 도시 관리가 말한다 (시나리오 11)
    const at4 = applyCityUpgrade({ ...lv4, cityLevel: 3 } as PlayerProfile, 1_000, ['palace', 'forge', 'hospital']);
    assert.deepEqual(at4.grownTour, { level: 4, ids: ['palace', 'hospital', 'forge'] });
    assert.deepEqual(cityGrown(at4), [], '둘러보기는 진급 레벨에서만');
  });
});

describe('시나리오 11 — 셋째 증축부터 · 최고 레벨 건물 · 마지막 증축 · 황궁 (2026-12-18 기획자)', () => {
  /** 장수를 넉넉히 거느린 도시 — 레벨 · 건물만 바꿔 쓴다 */
  const city = (cityLevel: number, buildings: Partial<PlayerProfile['buildings']>, ...ids: GuideId[]): PlayerProfile => {
    const base = fresh();
    const extra = OFFICERS.filter((o) => !base.roster[o.id as keyof typeof base.roster] && o.grade !== 'E').slice(0, 60);
    const p = { ...base, cityLevel, materials: 0, battleWins: 999, buildings: { ...base.buildings, ...buildings },
      roster: { ...base.roster, ...Object.fromEntries(extra.map((o) => [o.id, { ...Object.values(base.roster)[0]!, officer: o.id }])) } } as PlayerProfile;
    return seen(p, ...TOURED, 'city.lv2', 'card.leveled', 'city.lv3', ...ids);
  };
  const mid = { palace: 2, barracks: 2, market: 1, academy: 1, farm: 1, forge: 1, hospital: 1 };

  it('셋째 증축 — 판에서 「셋 다 마음대로」, 마치면 도시 관리가 커진 곳 · 장수 레벨 상한을 (증축마다)', () => {
    const p = { ...city(3, mid), materials: 999 };
    assert.equal(pendingGuide(p, 'cityUpgrade'), 'upgrade.free');
    const up = applyCityUpgrade(p, 1_000, ['market', 'farm', 'forge']);
    assert.equal(promotionPending(up), null, 'Lv4는 진급이 아니다');
    assert.equal(pendingGuide(up, 'city'), 'city.grew');
    assert.equal(guideCue(up, 'city'), null, '메인으로 부르지 않는다');
    const heard = seen(up, 'city.grew');
    assert.equal(guideSeen(applyCityUpgrade({ ...heard, cityLevel: 5, materials: 999 } as PlayerProfile, 2_000, ['market', 'farm', 'forge']), 'city.grew'), false, '증축마다 다시');
    assert.equal(pendingGuide({ ...up, materials: 0, grownTour: { level: 3, ids: ['market'] } } as PlayerProfile, 'city'), 'city.needMaterials', '지난 레벨의 기록이면 말하지 않는다');
  });

  it('새 S급 — 증축해도 전한 소식은 남는다(옛 S급이 「새로 거느린」 장수로 다시 나오지 않는다)', () => {
    const S_NEW = S_TUTORIAL_OFFICERS.find((o) => !fresh().roster[o])!;
    const got = city(5, mid, 'barracks.sortieOpen');
    const p = markGuideSeen({ ...got, materials: 999, roster: { ...got.roster, [S_NEW]: { officer: S_NEW, level: 1, growth: [] } } } as PlayerProfile, 'main.sTutorial');
    assert.ok(p.guide!.sTold!.includes(S_NEW));
    assert.deepEqual(sTutorialNews(p), []);
    assert.ok(canUpgradeCity(p).ok, JSON.stringify(canUpgradeCity(p)));
    const up = applyCityUpgrade(p, 1_000, ['market', 'farm', 'forge']);
    assert.equal(up.cityLevel, 6);
    assert.deepEqual(up.guide!.sTold, p.guide!.sTold);
    assert.deepEqual(sTutorialNews(up), []);
  });

  it('막힌 조건 — 셋째 증축부터 조건마다 처음 한 번, 표의 차례대로', () => {
    const base = fresh();
    // S·A급이 모자라고 자재도 모자란 Lv3 — 장수 수 · 승리는 찼다
    const p = { ...city(3, mid), roster: Object.fromEntries(Object.entries(city(3, mid).roster).filter(([id]) => !['S', 'A'].includes(OFFICERS.find((o) => o.id === id)!.grade))) } as PlayerProfile;
    assert.ok(Object.keys(p.roster).length >= 30, `${Object.keys(base.roster).length}`);
    assert.equal(pendingGuide(p, 'city'), 'city.needTop');
    assert.equal(pendingGuide(seen(p, 'city.needTop'), 'city'), 'city.needMaterials');
    assert.equal(pendingGuide(seen(p, 'city.needTop', 'city.needMaterials'), 'city'), null);
    assert.equal(pendingGuide({ ...p, cityLevel: 2 } as PlayerProfile, 'city'), null, '둘째 증축까지는 그 길이 말한다');
  });

  it('최고 레벨 건물 — 증축 판에서 한 번, 처음 들르면 그 뜻을 한 번(진급 축하를 기다리는 동안은 안 선다)', () => {
    const p = city(5, { ...mid, farm: 5 }, 'city.lv5', 'upgrade.palace', 'building.farm');
    assert.equal(pendingGuide(p, 'cityUpgrade'), 'upgrade.maxed');
    assert.equal(pendingGuide(seen(p, 'upgrade.maxed'), 'cityUpgrade'), null);
    assert.equal(pendingGuide(p, 'building', { building: 'farm' }), 'max.farm');
    assert.equal(pendingGuide(seen(p, 'max.farm'), 'building', { building: 'farm' }), null);
    // 진급 증축으로 다 지었으면 둘러보기의 한 마디가 그 뜻을 말한다 — 「커졌다」와 두 번 말하지 않는다
    const promo = { ...city(7, { ...mid, palace: 5 }), grownTour: { level: 7, ids: ['palace'] } } as PlayerProfile;
    assert.equal(pendingGuide(promo, 'palace'), null, '진급 축하 전');
    const toured = seen(promo, 'city.promoted', 'city.lv7');
    assert.equal(pendingGuide(toured, 'palace'), 'max.palace');
    assert.deepEqual(guideGiftDue(seen(toured, 'max.palace'), 1_000), { kind: 'cityTour7', reward: { kind: 'academyReset', delta: 1 } }, '다 둘러봤다');
  });

  it('마지막 일반 증축(Lv10) — 판에서 「황제 없이 마지막」, 마치면 Lv10의 말, 황제가 없으면 막힌 이유를 다음에', () => {
    assert.equal(pendingGuide({ ...city(9, mid), materials: 999 }, 'cityUpgrade'), 'upgrade.last');
    const at10 = { ...city(10, mid, 'city.lv9'), grownTour: { level: 10, ids: ['market', 'farm', 'forge'] } } as PlayerProfile;
    assert.equal(hasEmperor(at10), false);
    assert.equal(pendingGuide(at10, 'city'), 'city.top');
    assert.equal(pendingGuide(seen(at10, 'city.top'), 'city'), 'city.noEmperor');
    assert.equal(pendingGuide(at10, 'main', { view: 'core' }), null, '황제가 없으면 채비가 끝나지 않는다');
  });

  it('황궁(Lv11) — 메인의 채비 → 판 → 도시 관리의 경하 → 메인의 축하 → 둘러보기 → 연구 초기화 둘', () => {
    const emperor = OFFICERS.find((o) => o.grade === 'E')!;
    const base = city(10, mid, 'city.lv9', 'city.top', 'emperor', 'merc.emperor', 'palace.emperor', 'officers.emperor', 'card.emperor');
    const ready = { ...base, materials: 999, roster: { ...base.roster, [emperor.id]: { ...Object.values(base.roster)[0]!, officer: emperor.id } } } as PlayerProfile;
    assert.ok(canUpgradeCity(ready).ok);
    assert.equal(pendingGuide(ready, 'main', { view: 'core' }), 'city.readyTop');
    assert.equal(pendingGuide(seen(ready, 'city.readyTop'), 'main', { view: 'core' }), null);
    assert.equal(pendingGuide(ready, 'cityUpgrade'), 'upgrade.top');
    const up = applyCityUpgrade(ready, 1_000, []);
    assert.equal(up.cityLevel, 11);
    assert.equal(promotionPending(up), 11);
    assert.equal(stewardTier(guideRankLevel(up)), stewardTier(11), '옷은 이미 끝 단');
    assert.equal(pendingGuide(up, 'city'), 'city.crowned');
    assert.equal(guideCue(seen(up, 'city.crowned'), 'city'), 'homeBtn');
    assert.equal(pendingGuide(seen(up, 'city.crowned'), 'main', { view: 'core' }), 'city.lv11');
    let p = seen(up, 'city.crowned', 'city.lv11');
    assert.deepEqual(cityGrown(p), up.grownTour!.ids);
    assert.equal(pendingGuide(p, 'palace'), 'max.palace');
    p = seen(p, ...up.grownTour!.ids.map((b) => (b === 'hospital' && guideSeen(p, 'building.hospital') ? 'max.hospital' : `max.${b}`) as GuideId));
    assert.deepEqual(guideGiftDue(p, 1_000), { kind: 'cityTour11', reward: { kind: 'cards', officer: 'heon-je', delta: 1 } });
  });
});

describe('총정리에서 찾은 빈자리 (2026-12-18 기획자)', () => {
  const ready = (): PlayerProfile => {
    let p = seen(fresh(), ...TOURED, 'city.lv2', 'card.leveled', 'city.lv3');
    BASICS_TAB.forEach((id) => { p = applyTutorialDone(p, id); });
    return seen(p, 'barracks.sortieOpen');
  };
  const S_NEW = S_TUTORIAL_OFFICERS.find((o) => !fresh().roster[o])!;

  it('하루 첫 승리의 상 — 병영과 상관없이 첫 상이 오면 메인에서 한 번', () => {
    const p = at(ready(), 3);
    assert.notEqual(pendingGuide(p, 'main'), 'main.dailyWin');
    const won = { ...p, dailyWinDay: '2026-12-18' } as PlayerProfile;
    assert.equal(pendingGuide(won, 'main'), 'main.dailyWin');
    assert.notEqual(pendingGuide(seen(won, 'main.dailyWin'), 'main'), 'main.dailyWin');
  });

  it('새 S급 — 얻을 때마다 메인에서, 들은 장수는 다시 안 말한다 · [출진 준비]가 열릴 때 거느린 S급은 이미 전했다', () => {
    const p = ready();
    assert.deepEqual(sTutorialNews(p), [], '처음 거느린 S급은 출진 준비의 말이 전했다');
    const got = { ...p, roster: { ...p.roster, [S_NEW]: { officer: S_NEW, level: 1, growth: [] } } } as PlayerProfile;
    assert.deepEqual(sTutorialNews(got), [S_NEW]);
    assert.equal(pendingGuide(got, 'main'), 'main.sTutorial');
    const told = markGuideSeen(got, 'main.sTutorial');
    assert.deepEqual(sTutorialNews(told), []);
    assert.deepEqual(readGuide(JSON.parse(JSON.stringify(told.guide)))?.sTold, told.guide?.sTold, '저장을 지나도 남는다');
    assert.deepEqual(migrateProfile(JSON.parse(JSON.stringify(told)))?.guide?.sTold, told.guide?.sTold);
    const next = S_TUTORIAL_OFFICERS.find((o) => !told.roster[o])!;
    const again = { ...told, roster: { ...told.roster, [next]: { officer: next, level: 1, growth: [] } } } as PlayerProfile;
    assert.equal(pendingGuide(again, 'main'), 'main.sTutorial', '또 얻으면 또');
    assert.deepEqual(sTutorialNews(applyTutorialDone(got, `s-${S_NEW}`)), [], '이미 마친 판은 말하지 않는다');
  });

  it('최고 레벨 — 장수 상세에서 처음 한 번', () => {
    const p = at(ready(), 3);
    const id = Object.keys(p.roster)[0] as keyof PlayerProfile['roster'];
    const max = { ...p, roster: { ...p.roster, [id]: { ...p.roster[id]!, level: 9 } } } as PlayerProfile;
    assert.equal(levelMaxed(max, id), true);
    assert.equal(pendingGuide(max, 'officerCard', { maxed: true }), 'card.maxed');
    assert.equal(pendingGuide(seen(max, 'card.maxed'), 'officerCard', { maxed: true }), null);
  });

  it('잉여 카드 — A급 한 장 값이 모이면 메인 → 장터 → 용병 시장', () => {
    const p = { ...at(ready(), 3), surplusCards: surplusCost('A') } as PlayerProfile;
    assert.equal(guideQuest(p), 'surplus');
    assert.equal(mainLead(p), 'market');
    assert.equal(pendingGuide(p, 'main'), 'main.surplus');
    const m = seen(p, 'main.surplus');
    assert.equal(pendingGuide(m, 'market'), 'market.toSurplus');
    assert.equal(guideCue(seen(m, 'market.toSurplus'), 'market'), 'mercDoor');
    assert.equal(pendingGuide(seen(m, 'market.toSurplus'), 'marketMerc'), 'merc.surplus');
    assert.equal(guideQuest(seen(m, 'market.toSurplus', 'merc.surplus')), null);
    assert.equal(guideQuest({ ...p, surplusCards: surplusCost('A') - 1 } as PlayerProfile), null);
  });

  it('도적단의 약탈 — 첫 도적단 뒤에 처음 빼앗기면 농지에서 한 번', () => {
    const p = seen({ ...at(ready(), 3), buildings: { ...fresh().buildings, farm: 1 } } as PlayerProfile, 'building.farm', 'raid.after');
    const raid = { day: '2026-12-18', bandits: 1, spawnedAt: 0, grainAtSpawn: 20, status: 'surrendered', loot: 6, settledAt: 1 } as NonNullable<PlayerProfile['raid']>;
    assert.equal(pendingGuide({ ...p, raid } as PlayerProfile, 'building', { building: 'farm' }), 'raid.looted');
    assert.equal(pendingGuide({ ...p, raid: { ...raid, loot: 0 } } as PlayerProfile, 'building', { building: 'farm' }), null);
    assert.equal(pendingGuide({ ...p, raid: { ...raid, status: 'won' } } as PlayerProfile, 'building', { building: 'farm' }), null);
  });
});
