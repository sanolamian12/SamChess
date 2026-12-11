# 2026-12-11f 부대 통합 6단계 ③ — `smoke_online`을 선전포고 흐름으로 새로

## 왜

부대 통합 4단계 ④(12-01)가 대기열(`QueueRoom`)과 클라이언트가 제 편성을 대는 방(`connectBattle` · `connectReservedBattle`)을 걷어,
대전 방은 **수락된 선전포고의 방뿐**이 되었다(`BattleRoom`의 `war` 옵션 — 방을 만들며 게임 API가 두 공격대를 계정에서 낸다).
`smoke_online`은 그 뒤로 타입 검사 8건이 깨진 채 한 번도 돌지 않았다.

## 한 일

- `tools/smoke_online.ts`를 다시 썼다.
  - 자리마다 진짜 Supabase 계정 · 도시(`PUT /profile`) · 출정 튜토리얼 전부 · 공격대 5명 + 수비대(`withGarrisons` — Knight가 있어야 일기토).
  - 접속 핑 → 건 쪽 `POST /war/declare` → **받는 쪽 핑이 싣고 와야**(`sent` → `delivered`) → `POST /war/:id/reply {accept}` → 둘이 같은 id로 `connectWarBattle`.
  - 대전 서버는 지금처럼 제 안에서 띄운다(2599, `filterBy(['war'])`). **게임 API(8787)는 떠 있어야 한다** — 없으면 첫 줄에서 그렇게 말하고 멈춘다.
  - 남은 검사: 건 쪽 P1 · 받은 쪽 P2 · 상대 이름 = 도시 이름 · 5명 · 첫 통 · `waiting` · 진영마다 다른 마감 · 정찰을 서버가 잼 · 끊김 → 열쇠로 재접속 ·
    일기토(받는 쪽 전선에 공개 전 패가 안 실림 · 받는 쪽 패는 방이 채움 · 도망) · 양쪽이 같은 판(승자 · 시각 · rngCursor · 재접속한 쪽 로그 = 상대 꼬리) · 이탈 유예.
  - 바뀐 것: 판이 15 × 25라 **Knight만** 상대 Knight 쪽으로 걷는다(옛 3v3 판은 아무나 가장 가까운 적에게). 대결 뒤에는 **제 차례인 쪽이 항복**해 판을 닫는다 —
    [대기]만으로 시간 끝까지 돌리면 몇 분이 걸린다. 이탈 검사는 같은 둘이 5분 쿨다운이라 새 둘로 건다.
  - 대기열 검사(짝짓기 · 확인 · 좌석 예약 · 거절 · 재매칭)는 그 방과 함께 없어졌다.
  - 실패하면 서버 · 시험 계정을 치우고 끝낸다(옛것은 `process.exit`로 계정이 남았다).
- `connectWarBattle(warId, opts, url, token?)` — 토큰을 줄 수 있게(안 주면 지금처럼 브라우저 로그인). 브라우저 밖의 스모크가 계정마다 준다.
- CLAUDE.md 명령 목록의 `smoke:online` 줄.

## 확인

- `npm run smoke:online` 두 번 연달아 통과(약 2분씩) — 일기토는 한 번은 P2, 한 번은 P1이 걸었다.
- 도구 폴더 타입 검사의 오류는 이제 `smoke_meta` 25 · `smoke_ui` 68만.

## 남은 것

- `smoke_meta` → `smoke_ui`(한 세션에 하나), 그 뒤 HANDOFF §2 · §7로 6단계를 닫는다.
