# 2. 시스템 엔지니어

## 개요

**게임의 규칙과 성장·경제를 「결정적인 코드」로 만드는 사람.** 이 게임의 심장이다.
같은 시드와 같은 입력이면 언제 어디서 돌려도 같은 결과가 나와야 한다 — 그래서 서버가 판이 끝난 뒤
**다시 돌려 보는 것만으로** 치팅을 잡을 수 있다. 이 성질을 지키는 것이 이 포지션의 첫 번째 책임이다.

출시 전까지는 **서버 일도 이 자리에 붙어 있다.** 서버는 이 사람이 만든 순수 함수를 부르는 껍데기라서,
판정을 아는 사람이 껍데기도 같이 쥐는 편이 자연스럽다. 출시 직전 서버 엔지니어가 갈라져 나간다.

## 역할

| 축 | 하는 일 |
|---|---|
| **룰 엔진** (`packages/rules`) | CTB 스케줄러(대기 시간이 0이 된 유닛이 제어권을 얻는다), 이동·공격·크리티컬 판정, 고유기술·책략 효과의 해석기(Effect DSL), 지형, 아이템, AI의 수, 판 재생 |
| **메타 시스템** (`packages/meta`) | 장수 성장(레벨업·재설계), 부대 편성, 군량 시간 충전, 도시·건물·부상, 전적 집계, 가챠, 계정 저장 형식과 옛 형식 되접기(`migrateProfile`) |
| **데이터 파이프라인** (`packages/data`, `tools/extract_data.py`) | 엑셀을 JSON으로 추출하고 검증한다. 기물 위협 범위를 Python과 TypeScript가 **각자** 다시 계산해 서로 대조한다 |
| (밸런스 도구) | 수천 판 시뮬레이터, 전투력 회귀 도구(`power_fit.ts`) — **숫자는 기획자가 읽고, 도구는 이 사람이 만든다** |

## 지키는 규칙

- 룰 엔진과 meta에서는 `Date.now()`·`Math.random()`을 쓰지 않는다. 시각과 시드는 밖에서 받는다.
- 개별 스킬을 엔진에 하드코딩하지 않는다. 데이터(Effect DSL)로 적고, 데이터로 접히지 않는 것만 `scriptId` 핸들러로 둔다.
- 화면이 미리 보여 주는 숫자(공격 예상, 책략 성공률, 레벨업 증분)도 엔진 함수가 낸다.

## 다른 포지션과의 계약

- **← 게임 디자이너**: 수치는 엑셀에서 온다. 코드에 다시 적지 않는다.
- **→ 서버 엔지니어**: 결정적인 엔진과 순수한 meta 함수를 넘긴다. 서버는 그것을 다시 계산할 뿐 규칙을 따로 갖지 않는다.
- **→ 클라이언트 엔지니어**: 화면이 판정하지 않도록, 화면이 필요한 판단(누를 수 있나, 결과가 어떻게 되나)을 함수로 내준다.

## 이 자리에 필요한 역량

TypeScript, 순수 함수 설계, 결정적 시뮬레이션, 테스트 습관. 간단한 통계(회귀·표준오차)를 도구로 만들 수 있는 정도.

## 월간 업무

### 2026년 8월 (W01~W05)

> 룰 엔진을 처음부터 세웠고, 성장·전적·군량·가챠·도시 건물로 meta 패키지를 채웠다. 저장 형식은 v1에서 v5까지 다섯 번 바뀌었고, 매번 옛 계정을 되접었다.

| 주차 | 기간 | 주요 업무 |
|---|---|---|
| W01 | 08-02 ~ 08-08 | CTB 스케줄러·책략 18종·고유기술 40종 · 스케줄러 정지 버그 수정, 로그 얕은 복사로 90배 빨라짐 · 기준 AI와 밸런스 하네스 · `packages/meta` 신설 · 추출기의 연출 이미지 대조 |
| W02 | 08-09 ~ 08-15 | 화면이 보여 줄 계산을 엔진에(`forecastAttack`·`illusionChance`) · AI가 책략을 쓰게 · 지형 메타를 엔진으로 이전 · 「오라매핑」 시트 → `visualEffects.json` |
| W03 | 08-16 ~ 08-22 | 성장 스택과 `migrateProfile`, 저장 형식 v2 → v3 · 교차 전적 집계 · 군량 시간 충전 `syncGrain` · 부대·배치 프리셋 · 전투력 기반 AI 상대(14초 → 0.42초) · `power.ts` · `timing.ts` · AI 판 재생 `replayLocalMatch` |
| W04 | 08-23 ~ 08-29 | `gacha.ts`(시드와 뽑은 수만 저장) · 가챠 구매 계층 · 도시 이름 변경 · 랭킹 행 함수 · 열전 언어별 추출 |
| W05 | 08-30 ~ 09-05 | 지원책 확률·크리티컬 공식 · 지형 판정 · 부상 반영(`officerStats`) · 저장 형식 v4·v5 · 이름 정정·다국어 필드·`buildings.json` 추출 |

### 2026년 9월 (W06~W09)

> 시전 지연·판 크기 가변·아이템 같은 큰 엔진 확장을 했다. 대장간·태학·시장·도적떼의 meta 모듈을 새로 만들었고, 화면용 판정을 엔진으로 모으기 시작했다.

| 주차 | 기간 | 주요 업무 |
|---|---|---|
| W06 | 09-06 ~ 09-12 | 시전 지연(`casting` + `grantControl`) · 자기 중심 범위 `selfArea` · `forge.ts` 신설, 제조 기간을 주 → 분으로 · 장비 추출과 양방향 대조 |
| W07 | 09-13 ~ 09-19 | 보유 장수 셈과 증축 조건 · 레벨 상한·카드 가중치·`recycle.ts` · 저장 형식 v6 · 부대 레벨 필드 삭제 · 부상 필드를 버리던 되접기 버그 · 추출기에 증축 조건·리사이클 |
| W08 | 09-20 ~ 09-26 | 판 크기가 판마다 다른 전투(`boardSize`·`raid.ts`) · 3주간 전투에 반영되지 않던 병기 효과 · `useItem`·영웅론 봉인 · `meta/raid`·`academy`·`market` 신설 |
| W09 | 09-27 ~ 10-03 | 동점 순번 `turnRank` · `commands.ts` 신설(화면용 판정 모음) · 순서 예보 `turnForecast` |

### 2026년 10월 (W10~W13)

> 화면이 규칙을 다시 적지 않도록 판정을 엔진으로 더 모았다. 컬렉션 · 끊긴 판 이어 하기 · 군량고 · 튜토리얼 판 목표 · 관리자 · 우편 계약이 meta와 rules에 섰고, 마지막 주에 공성전 · 야전의 규칙(수비군 · 방어 기록 · 수성전 판 · 방침 AI)과 저장 형식 v7이 들어왔다.

| 주차 | 기간 | 주요 업무 |
|---|---|---|
| W10 | 10-04 ~ 10-10 | 화면용 판정 추가(`attackOpen` · `useItemOpen` · `tacticsRevealed`) · 이벤트의 `target?` · 효과 출처 `origin` · 옛 시각 효과 표 여덟 → `STATUS_FX_RINGS` · 데모 흉내 통로 |
| W11 | 10-11 ~ 10-17 | `extract_collections()` · `collection.ts` · `cityBonus.ts`(판정 시각은 「시작한 때」) · `RosterEntry.bonuses` · `uniqueSkillCost()` · `replayPrefix()` · `intentLog.ts` · AI 대전 시작을 서버가 굳히는 `aiBattle.ts` · SP 바닥 · 격언 추출 |
| W12 | 10-18 ~ 10-24 | 군량고 탈취 · 목표 AI · 막힘 풀기 BFS · `POWER_MODELS` 재반영 · King 없는 판 · `ScenarioSetup` · 판 목표 `goals` · `admin.ts` · `mail.ts` · `CarriedBattle` · `sortieGate` · `guide.ts` · 컬렉션 중복 검사 |
| W13 | 10-25 ~ 10-31 | `garrison` · `siege` · `war` · `defense` · `garrisonPolicy` 신설 · 공성전 = AI 대전 + `defender` · `openReplay()` · `REPLAY_VERSION`과 황금 재생 · 수성전 판 · 방침 AI · 보상 네 줄 `rewardTier()` · 승점 `winPoints()` · 저장 형식 v7 · `balance:siege` · `ENGINE_REVISION` 2 |

### 2026년 11월 (W14~W18)

> 일기토 · 설전 엔진과 대결 AI, 기록만으로 같은 판을 다시 두는 재생을 세웠다. 저장 형식이 v8(칸 넷) → v9(모드 없음)로 두 번 바뀌었고, 장터 · 대장간 · 도시 규칙이 meta에서 새로 섰다. `ENGINE_REVISION`은 3에서 8까지 올랐다.

| 주차 | 기간 | 주요 업무 |
|---|---|---|
| W14 | 11-01 ~ 11-07 | `duel.ts` · `duelAi.ts` · 기록만으로 같은 판 · `countWounded` · `ENGINE_REVISION` 3 · 4 · `POWER_MODELS` 재측정 |
| W15 | 11-08 ~ 11-14 | R25 · `ENGINE_REVISION` 5 · 장부 판정 · `starterProfile` · `fitCarry` · `gachaPool` 되접기 · 저장 형식 v8 |
| W16 | 11-15 ~ 11-21 | 덜 찬 부대 저장 문 · `defaultSquadCells` · `deployCells` · `rotate180` · 장수 전적 칸 걷음 · 랭킹 세 분야 |
| W17 | 11-22 ~ 11-28 | `applyCityUpgrade` 건물 셋 · `surplus.ts` · `ItemData` 한 꼴 · `forge.ts` 연구 · `RuleRejected` · `WIN_CARDS` · `ENGINE_REVISION` 6 · 7 |
| W18 | 11-29 ~ 12-05 | 엔진 3 ~ 5명 · 15행 · `rosterPower` · meta 모드 걷기(v9) · `tutorialReplay` · `ladder.ts` · `war.ts` 개편 |
