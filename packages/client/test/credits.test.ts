/** 크레딧 — 열 언어의 글이 빠짐없이 있는가 · 시간표가 곡과 맞는가 (2026-12-17) */

import assert from 'node:assert/strict';
import test from 'node:test';

import { LANGS } from '../src/i18n/index.ts';
import { COLS, CREDIT_KEYS, creditCells } from '../src/screens/credits/creditsText.ts';
import type { CreditKey } from '../src/screens/credits/creditsText.ts';
import {
  CREATOR, END_AT, ROLL_END, ROLL_START, SECTIONS, STILLS, STILL_S, THANKS_AT, rollOffset, stillAt,
} from '../src/screens/credits/creditsRoll.ts';
import type { Credit } from '../src/screens/credits/creditsRoll.ts';

test('글마다 열 언어가 다 있고, 한국어 칸 밖에 한글이 없다', () => {
  assert.deepEqual([...COLS].sort(), LANGS.map((l) => l.id).sort());
  for (const key of CREDIT_KEYS) {
    const cells = creditCells(key);
    assert.equal(cells.length, COLS.length, `${key}: ${cells.length}칸`);
    cells.forEach((c, i) => {
      assert.ok(c.trim() === c && c !== '', `${key}/${COLS[i]}: 빈 칸이거나 앞뒤에 빈칸이 있다`);
      if (COLS[i] !== 'ko') assert.doesNotMatch(c, /[가-힣]/, `${key}/${COLS[i]}: 한글이 남았다`);
      // 칸이 하나 밀리면 여기서 걸린다 — 키릴 문자는 몽골어 칸에만, 가나는 일본어 칸에만
      assert.equal(/[Ѐ-ӿ]/.test(c), COLS[i] === 'mn' && /[Ѐ-ӿ]/.test(c), `${key}/${COLS[i]}: 키릴 문자`);
      if (COLS[i] !== 'ja') assert.doesNotMatch(c, /[ぁ-んァ-ヶ]/, `${key}/${COLS[i]}: 가나`);
    });
    assert.match(cells[COLS.indexOf('mn')]!, /[Ѐ-ӿ]/, `${key}/mn: 키릴 문자가 없다`);
  }
});

test('만든 사람의 이름은 번역표에 없고 명단에 그대로 선다', () => {
  assert.equal(CREATOR, 'Jungeun Jeong');
  for (const key of CREDIT_KEYS) assert.ok(!creditCells(key).some((c) => /jungeun|정은/i.test(c)), key);
});

test('번역표의 글은 전부 명단에 쓰인다', () => {
  const used = new Set<CreditKey>(['exit', 'thanks']);
  const see = (c: Credit): void => {
    if (typeof c === 'string') return;
    used.add('text' in c ? c.text : c.session);
  };
  for (const s of SECTIONS) {
    used.add(s.title);
    if (s.kind === 'roles') for (const e of s.entries) { if (e.role) used.add(e.role); e.by.forEach(see); }
    if (s.kind === 'names') s.names.forEach(see);
    if (s.kind === 'pairs') s.pairs.flat().forEach(see);
    if (s.kind === 'cast') used.add(s.sub);
  }
  assert.deepEqual(CREDIT_KEYS.filter((k) => !used.has(k)), []);
});

test('그림은 2초에 떠올라 5초 머물고 1초에 사라진다', () => {
  for (const i of [0, 7, STILLS - 1]) {
    const at = i * STILL_S;
    assert.deepEqual([stillAt(at).index, stillAt(at).opacity], [i, 0]);
    for (const p of [2, 4, 6.99]) assert.equal(stillAt(at + p).opacity, 1, `${i}번째 ${p}초`);
    assert.ok(stillAt(at + 1).opacity > 0 && stillAt(at + 1).opacity < 1);
    assert.ok(stillAt(at + 7.95).opacity < 0.05);
  }
  assert.equal(stillAt(END_AT).opacity, 0);
});

test('명단은 300초에 다 나가고, 남은 20초에 그림과 인사말이 선다', () => {
  assert.equal(ROLL_END, 300);
  assert.equal(STILLS * STILL_S, 320);
  assert.ok(THANKS_AT > ROLL_END && THANKS_AT < STILLS * STILL_S && END_AT >= STILLS * STILL_S);
  // 길이가 달라도(언어마다) 시작은 화면 바닥, 끝은 화면 위
  for (const h of [9000, 14000]) {
    assert.equal(rollOffset(ROLL_START, h, 852), 852);
    assert.equal(rollOffset(ROLL_END, h, 852), -h);
  }
});
