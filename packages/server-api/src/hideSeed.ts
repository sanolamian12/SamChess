/**
 * **모집 시드는 기기로 안 나간다** (2027-01-02, 수익 모델 ⑨).
 *
 * 계정의 `gachaPool`은 `{ seed, drawn }`이고 섞는 함수는 공개된 클라이언트 코드에도 있다 — 시드를 받은 기기는 다음 카드를 셈할 수 있었다.
 * 계정을 돌려주는 라우트가 수십 곳이라(계정이 맨 위 · `profile` 안) 라우트마다 빼지 않고 **응답을 글자로 바꾸는 한 곳**에서 어느 깊이든 뺀다.
 *
 * - 읽는 자리(`getProfile` · `mutateProfile`)에서 빼면 안 된다 — 저장까지 지워져 다음 모집이 배열을 새로 섞는다.
 * - 화면은 `gachaPool`을 안 읽는다. `PUT /profile`에 이 칸이 없어도 서버 값이 남는다(`guardServerOwned`).
 * - 관리자 API는 이것을 안 건다 — 「가챠」 탭이 시드로 다음 칸을 보여 준다.
 */
import type { FastifyInstance } from 'fastify';

export function hideGachaSeed(app: FastifyInstance): void {
  app.setReplySerializer((payload) => JSON.stringify(payload, (key, value: unknown) => (key === 'gachaPool' ? undefined : value)));
}
