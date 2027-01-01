/**
 * 클라이언트 진입점.
 *
 * 메타 화면은 React, 전투는 Phaser다. 두 층을 잇는 것은 `screens/App.tsx`이고
 * 여기서는 React를 붙이기만 한다.
 *
 * 전투만 바로 보고 싶을 때를 위한 통로는 그대로 남겨 뒀다 — URL에 `?demo=1`을 붙이면
 * 계정·편성을 건너뛰고 예전처럼 데모 편성으로 한 판이 뜬다.
 * 화면 회귀 확인(`smoke:ui` · `shot`)이 이 길을 쓴다.
 *
 *   ?demo=1&seed=42&mode=5v5&side=P2   조작할 진영
 *   ?demo=1&auto=1                     양쪽 다 AI (관전)
 *   ?demo=1&sp=15                      시작 SP — 고유기술을 기다리지 않고 확인
 *   ?demo=1&terrain=1                  판 한가운데에 화계·수계·성지 — 지형 그림 확인
 *   ?demo=1&items=yeong-gi             남군 전원이 그 시장 아이템을 지참 — [아이템] 확인
 *   ?demo=1&status=1                   남군 군주가 버프·디버프 하나씩을 든 채 시작 — 상태 배지 확인
 *   ?demo=1&deploy=1&late=1            상대가 내 [준비완료] 2.5초 뒤에 준비 — 배치 대기(waiting) 확인
 *   ?demo=1&siege=1&mode=3v3&level=1   수성전 연습 — 나는 남군(공격), 북군은 기본 방침 AI, 전투력을 맞춘 명단 · [적 방침] 팝업 (level 1 · 2)
 *   ?loading=market                    서버 왕복 로딩 장면만 로그인 없이 — `screens/LoadingDemo.tsx` (누르면 끝 연출)
 *   ?credits=290&lang=en               크레딧만 로그인 없이 — 290초부터 (`screens/credits/CreditsDemo.tsx`)
 *   ?result=win                        결과 두루마리만 로그인 없이 — `screens/ResultDemo.tsx`(win · siege · lose · draw · raid · raidLost · tutorial)
 *   ?demo=1&supply=1                   남군 장수가 적 군량고 앞에서 먼저 움직인다 — 탈취 장면 확인 (`2`면 북군 AI가 들어간다)
 */

import { Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './screens/App.tsx';
import { DemoBattle } from './screens/DemoBattle.tsx';
import { TutorialDemo } from './screens/TutorialDemo.tsx';
import { ResultDemo } from './screens/ResultDemo.tsx';
import { LoadingDemo } from './screens/LoadingDemo.tsx';
import './fonts.ts';
import './style.css';
// 가로 모드 가안(2026-11-14) — `:root[data-orient="landscape"]` 아래에서만 걸린다. 세로 화면은 그대로다
import './landscape.css';
import { applyOrientation, readOrientation } from './screens/orientation.ts';

const params = new URLSearchParams(location.search);
const CreditsDemo = lazy(() => import('./screens/credits/CreditsDemo.tsx').then((m) => ({ default: m.CreditsDemo })));
// 방향은 첫 그리기 전에 단다 — 프레임이 세로로 한 번 섰다가 가로로 튀지 않게 (`?orient=landscape`)
applyOrientation(readOrientation());
// `?tutorial=basic-1` — 튜토리얼 판을 로그인 없이 (`TutorialDemo`, G3)

/*
 * StrictMode를 쓰지 않는다. 개발 모드에서 effect를 두 번 실행하는데, 전투 화면의 effect가
 * Phaser 게임을 띄우는 일이라 캔버스가 둘 생기고 첫 번째가 유령으로 남는다.
 * React 쪽 문제가 아니라 "외부 라이브러리를 effect에서 띄운다"는 구조의 문제다.
 */
createRoot(document.getElementById('root')!).render(
  params.has('demo') ? <DemoBattle params={params} />
    : params.has('tutorial') ? <TutorialDemo params={params} />
    : params.has('result') ? <ResultDemo params={params} />
    : params.has('loading') ? <LoadingDemo params={params} />
    : params.has('credits') ? <Suspense fallback={null}><CreditsDemo params={params} /></Suspense>
    : <App />,
);
