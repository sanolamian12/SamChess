/** 지운 계정의 사본을 두는 날이 **개인정보 처리방침과 같은가** (2027-01-02) — 한쪽만 고치면 방침이 거짓이 되는데 아무 데서도 안 드러난다. 왕복은 `npm run smoke:erase` */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

// 모듈을 부르면 DB 연결이 선다 — 글자로 읽는다(`ledgerSources.test.ts`와 같은 결)
const read = (p: string): string => readFileSync(new URL(p, import.meta.url), 'utf8');

test('사본 보관 일수 = 방침의 일수', () => {
  const code = /ERASED_COPY_DAYS = (\d+);/.exec(read('../../meta/src/admin.ts'))?.[1];
  const policy = /\bpurge: (\d+)/.exec(read('../../site/src/legal.ts'))?.[1];
  assert.ok(code && policy, '두 값을 읽지 못했다');
  assert.equal(code, policy);
});

test('게임 API가 정리를 건다', () => {
  assert.match(read('../src/main.ts'), /^ {2}startPurgeTimer\(\);/m);
});
