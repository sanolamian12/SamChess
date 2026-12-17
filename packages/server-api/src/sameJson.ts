/**
 * 쓰려는 값이 DB에 있는 값과 같은가 (2026-12-17) — **키의 순서는 보지 않는다.**
 *
 * `jsonb`는 키를 제 순서로 바꿔 돌려준다. 글자로 견주면(`JSON.stringify`) 바뀐 것이 없어도 언제나 다르다고 나와,
 * 그전에는 계정을 **읽기만 해도 매번 통째로 다시 썼다.** 오류도 없고 값도 맞아 아무 데도 안 보인다.
 */
import { isDeepStrictEqual } from 'node:util';

export const sameJson = (next: unknown, stored: unknown): boolean =>
  isDeepStrictEqual(JSON.parse(JSON.stringify(next)), stored);
