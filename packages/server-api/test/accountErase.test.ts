/** 지운 계정의 사본을 두는 날이 **개인정보 처리방침과 같은가** (2027-01-02) — 한쪽만 고치면 방침이 거짓이 되는데 아무 데서도 안 드러난다. 왕복은 `npm run smoke:erase` */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { KEPT, NOT_KEPT } from '../src/erasedRecords.ts';

// 모듈을 부르면 DB 연결이 선다 — 글자로 읽는다(`ledgerSources.test.ts`와 같은 결)
const read = (p: string): string => readFileSync(new URL(p, import.meta.url), 'utf8');

test('사본 보관 일수 = 방침의 일수', () => {
  const code = /ERASED_COPY_DAYS = (\d+);/.exec(read('../../meta/src/admin.ts'))?.[1];
  const policy = /\bpurge: (\d+)/.exec(read('../../site/src/legal.ts'))?.[1];
  assert.ok(code && policy, '두 값을 읽지 못했다');
  assert.equal(code, policy);
});

test('계정과 함께 사라지는 표는 전부 사본에 담거나, 안 담는 까닭을 적었다', () => {
  const sql = read('../sql/schema.sql').replace(/--.*$/gm, '');
  const tables = [...sql.matchAll(/create table if not exists (\w+) \(([\s\S]*?)\n\);/g)]
    .filter((m) => /references (auth\.users|profiles)\b/.test(m[2]!)).map((m) => m[1]!);
  assert.ok(tables.length >= 19, `표를 ${tables.length}개만 읽었다`);
  const listed = [...Object.keys(KEPT), ...Object.keys(NOT_KEPT)];
  assert.deepEqual([...listed].sort(), [...tables].sort());
});

test('게임 API가 정리를 건다', () => {
  assert.match(read('../src/main.ts'), /^ {2}startPurgeTimer\(\);/m);
});
