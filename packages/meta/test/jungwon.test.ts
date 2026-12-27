import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createProfile, jungwonOpen, markGuideSeen, pendingGuide } from '../src/index.ts';
import type { GuideId, PlayerProfile } from '../src/index.ts';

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
