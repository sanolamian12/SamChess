export * from './types.ts';
export * from './timing.ts';
export * from './wire.ts';
export * from './held.ts';
export * from './pieces.ts';
export * from './rng.ts';
export * from './battle.ts';
// 시전 UI가 「무엇을 조준해야 하는가」(aimingSpec)와 실제 MP 코스트를 물어보려면 필요하다.
// 클라이언트가 조준 규약을 다시 구현하지 않게 하는 것이 목적이다.
export * from './effects.ts';
export * from './scripts.ts';
export * from './ai.ts';
export * from './gameAi.ts';
// 일기토 · 설전 AI (GDD §3.11) — 신청 · 수락 · 도망 판단과 측정용 가중치
export * from './duelAi.ts';
export * from './replay.ts';
// 리플레이 버전 — 방어 기록을 지금의 엔진으로 다시 둘 수 있는가 (GDD §8.8 단계 5)
export * from './replayVersion.ts';
// 도적떼 방어전(GDD §5.11) — 서버의 재생 검증과 클라이언트가 같은 도적 편성·판을 만든다
export * from './raid.ts';
export * from './waves.ts';
export * from './arena.ts';
export * from './wounds.ts';
// 전투 화면이 묻는 것 — 명령 여섯 칸 · 고유기술 상태 · 명상 회복량 · 순서 예보 (2026-09-27)
export * from './commands.ts';
// 수성전 판 · 수비군 방침(GDD §8.8 단계 6) — 방침 화면 · meta가 규칙 표(고를 수 있는 것 · 기본값)를 읽는다
export * from './siege.ts';
export * from './policy.ts';
