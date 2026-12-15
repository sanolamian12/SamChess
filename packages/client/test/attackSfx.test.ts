/**
 * 평타 효과음 회귀 — 표(`audio/attackSfx.ts`)는 그림을 눈으로 보고 적은 것이라
 * 「누가 무슨 무기인가」는 여기서 못 지킨다. 지키는 것은 **표가 실제 장수를 가리키는가**다 —
 * 철자가 틀린 id는 오류 없이 `battle_attack`으로 떨어져 「그 장수만 소리가 안 바뀐다」로만 보인다.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { combatantById } from '@samchess/data';

import { ATTACK_WEAPON, SIGNATURE, attackSfxFor, attackSfxFrame, attackSfxFrom } from '../src/audio/attackSfx.ts';
import { artKey } from '../src/ui/art.ts';

const COMBATANTS = [...combatantById.values()];

test('표의 열쇠는 전부 실제 그림 열쇠다', () => {
  const keys = new Set(COMBATANTS.map((o) => artKey(o.id)));
  for (const k of [...ATTACK_WEAPON.keys(), ...SIGNATURE.keys()]) assert.ok(keys.has(k), `없는 그림 열쇠: ${k}`);
});

test('기획자가 이름으로 짚은 자리', () => {
  assert.equal(attackSfxFor('gam-nyeong'), 'attack_chain');
  assert.equal(attackSfxFor('ha-hu-yeon'), 'attack_arrow');
  assert.equal(attackSfxFor('hwang-chung'), 'attack_arrow'); // 새 공격 그림이 활 (2026-12-01)
  assert.equal(attackSfxFor('ma-cho'), 'attack_spear');
  assert.equal(attackSfxFor('jo-jo'), 'attack_sword');
  assert.equal(attackSfxFor('je-gal-ryang'), 'attack_fist'); // 부채
});

test('대도 · 도끼는 무거운 날의 소리 — 앞을 덜고 첫 칸부터 (2026-12-15)', () => {
  for (const id of ['jang-ryo', 'bang-deok', 'seo-hwang', 'mun-chu']) {
    assert.equal(attackSfxFor(id), 'attack_heavy', id);
    assert.equal(attackSfxFrame(id), 0, id);
    assert.ok(attackSfxFrom(id) > 0, id);
  }
  // 전용음이 앞선다 · 다른 무기는 처음부터, 맞는 순간에
  assert.equal(attackSfxFrom('gwan-u'), 0);
  assert.equal(attackSfxFrame('ma-cho'), null);
});

test('한 장수는 한 무기 — 표끼리 겹치지 않는다', () => {
  const src = readFileSync(new URL('../src/audio/attackSfx.ts', import.meta.url), 'utf8');
  const ids = [...src.matchAll(/^const [A-Z]+ = \[([\s\S]*?)\];/gm)].flatMap((m) => [...m[1]!.matchAll(/'([^']+)'/g)].map((x) => x[1]!));
  assert.equal(ids.length, ATTACK_WEAPON.size, '겹친 id가 있다');
});

test('여포 · 관우 · 장비 · 조운은 전용 공격음', () => {
  assert.equal(attackSfxFor('jo-un'), 'signature_jo-un');
  assert.equal(attackSfxFor('yeo-po'), 'signature_yeo-po');
  assert.equal(attackSfxFor('gwan-u'), 'signature_gwan-u');
  assert.equal(attackSfxFor('jang-bi'), 'signature_jang-bi');
});

test('표에 없는 무기는 예전 소리 그대로', () => {
  assert.equal(attackSfxFor('chae-hun'), 'battle_attack'); // 채찍
  assert.equal(attackSfxFor('beop-jeong'), 'battle_attack'); // 두루마리
});

test('도적은 그림 한 벌(bandit)을 함께 써서 소리도 같다', () => {
  const bandits = COMBATANTS.filter((o) => artKey(o.id) === 'bandit');
  assert.ok(bandits.length > 0);
  for (const b of bandits) assert.equal(attackSfxFor(b.id), 'attack_sword');
});
