import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { GUIDE_IDS, MERIT_PER_WIN, createProfile, fieldHeld, guideCue, jungwonOpen, markGuideSeen, pendingGuide, setCampSolo, setCampTeam } from '../src/index.ts';
import type { OfficerId } from '@samchess/rules';
import type { GuideId, PlayerProfile } from '../src/index.ts';
import { withGarrisons } from './fixtures.ts';

test('중원은 도시 레벨 3부터 열린다', () => {
  assert.equal(jungwonOpen({ cityLevel: 2 }), false);
  for (const cityLevel of [3, 4, 9]) assert.equal(jungwonOpen({ cityLevel }), true);
});

test('[중원으로]의 첫 소개 — 단추가 서 있을 때 한 번만', () => {
  const heard: GuideId[] = ['main.intro', 'city.lv3', 'town.open'];
  const p = heard.reduce(markGuideSeen, { ...createProfile('시험', 7), cityLevel: 3 } as PlayerProfile);
  const main = (q: PlayerProfile, fieldGate: boolean): GuideId | null => pendingGuide(q, 'main', { view: 'core', fieldGate });
  assert.equal(main(p, true), 'field.open');
  assert.notEqual(main(p, false), 'field.open', '알림에 가려 단추가 없으면 가리킬 것이 없다');
  assert.notEqual(main(markGuideSeen(p, 'field.open'), true), 'field.open');
});

/** 안내를 다 들은 Lv3 계정 — 중원 · 출정록의 것만 안 들었다 */
const fresh = (): PlayerProfile => GUIDE_IDS.filter((id) => !/^(field|camp|ruins|waves|arena|rally|pass)\./.test(id))
  .reduce(markGuideSeen, { ...createProfile('시험', 7), cityLevel: 3 } as PlayerProfile);
const said = (p: PlayerProfile, screen: Parameters<typeof pendingGuide>[1], ctx = {}): [GuideId | null, string | null] => {
  const id = pendingGuide(p, screen, ctx);
  return [id, guideCue(id ? markGuideSeen(p, id) : p, screen)];
};
const hear = (p: PlayerProfile, ...ids: GuideId[]): PlayerProfile => ids.reduce(markGuideSeen, p);

test('[중원으로]는 커진 곳을 다 보고 상을 받은 뒤에 보인다 (2026-12-31)', () => {
  const p: PlayerProfile = { ...fresh(), grownTour: { level: 3, ids: ['farm'] } };
  assert.equal(fieldHeld(p), true);
  assert.equal(fieldHeld(fresh()), false, '커진 곳을 모르는 계정은 받을 상이 없으니 막지 않는다');
  assert.equal(fieldHeld({ ...p, guideGifts: { cityTour: { mailId: 'm', claimed: true } } } as unknown as PlayerProfile), false);
  assert.equal(fieldHeld({ ...p, cityLevel: 4 }), false, '더 증축하면 둘러보기 상이 닫히니 막히지 않는다');
  assert.equal(fieldHeld(hear(p, 'field.open')), false);
  assert.equal(fieldHeld({ ...p, jungwon: { merit: 0 } }), false);
});

test('중원의 첫 길 — 장수 → 부대 → 상점 → 마음대로 (2026-12-31)', () => {
  let p = fresh();
  assert.deepEqual(said(p, 'field'), ['field.enter', 'campHot']); p = hear(p, 'field.enter');
  assert.deepEqual(said(p, 'camp'), ['camp.intro', 'campUnitsDoor']); p = hear(p, 'camp.intro');
  assert.deepEqual(said(p, 'campUnits'), ['camp.solo', 'campSoloBtn']); p = hear(p, 'camp.solo');
  p = setCampSolo(p, Object.keys(p.roster)[0] as OfficerId);
  assert.deepEqual(said(p, 'campUnits'), ['camp.team', 'campTeamBtn']); p = hear(p, 'camp.team');
  p = setCampTeam(p, withGarrisons(p).squads.find((s) => s.id === 'atk')!.picks);
  assert.deepEqual(said(p, 'campUnits'), ['camp.ready', 'campBack']); p = hear(p, 'camp.ready');
  assert.deepEqual(said(p, 'camp'), [null, 'campShopDoor']);
  assert.deepEqual(said(p, 'campShop'), ['camp.shop', 'homeBtn']); p = hear(p, 'camp.shop');
  assert.deepEqual(said(p, 'camp'), [null, 'homeBtn']);
  assert.deepEqual(said(p, 'field'), ['field.free', null]); p = hear(p, 'field.free');
  assert.deepEqual(said(p, 'field'), [null, null]);
  // 첫 승리 → 전공 쓰기
  assert.deepEqual(said(p, 'ruins'), ['ruins.intro', 'ruinsGo']); p = hear(p, 'ruins.intro');
  assert.equal(pendingGuide(p, 'ruins', { after: 'lost' }), 'ruins.lost');
  p = { ...p, jungwon: { merit: MERIT_PER_WIN, ruins: { 'tae-sa-ja': { score: 100 } } } } as unknown as PlayerProfile;
  assert.equal(pendingGuide(p, 'ruins'), null, '결과에서 돌아올 때만 말한다');
  assert.equal(pendingGuide(p, 'ruins', { after: 'won' }), 'ruins.won'); p = hear(p, 'ruins.won');
  assert.equal(guideCue(p, 'field'), 'campHot');
  assert.deepEqual(said(p, 'camp'), ['camp.merit', 'campShopDoor']); p = hear(p, 'camp.merit');
  assert.equal(guideCue({ ...p, jungwon: { ...p.jungwon!, merit: 0 } }, 'camp'), null, '다 쓰면 그친다');
});

test('옛 전장을 이겨 본 사람은 이끌지 않고 소개만', () => {
  const p = { ...fresh(), jungwon: { merit: 0, ruins: { 'tae-sa-ja': { score: 100 } } } } as unknown as PlayerProfile;
  assert.deepEqual(said(p, 'field'), ['field.enter', null]);
  assert.deepEqual(said(p, 'camp'), ['camp.intro', null]);
  assert.deepEqual(said(p, 'campUnits'), [null, null]);
  for (const [screen, id] of [['laststand', 'waves.intro'], ['arena', 'arena.intro'], ['rally', 'rally.intro'], ['pass', 'pass.intro']] as const) {
    assert.deepEqual(said(p, screen), [id, null]);
    assert.equal(pendingGuide(hear(p, id), screen), null);
  }
});
