/**
 * 전투 화면의 DOM 자리.
 *
 * 전투 UI(HUD·대화창·커맨드 패널·팝업)는 DOM을 직접 다루고 **id로 자리를 찾는다.**
 * 그래서 React가 하는 일은 이 자리를 그려 주는 것뿐이고, 붙는 것은 `bootBattle`이 한다.
 * 전투 UI를 React로 다시 쓰지 않는 이유는 이미 돌고 있고, 중요한 계약
 * (「버튼 활성 여부는 validate()에 묻는다」)이 프레임워크와 무관하기 때문이다.
 *
 * 실전(`BattleScreen`)과 데모(`DemoBattle`)가 같은 자리를 쓰므로 여기 한 곳에 둔다.
 *
 * **세 칸 무대** (전투 UI 개편, pptx 89~98쪽 — `docs/전투UI개편/설계.md` §0 · §3) → **개편 2** (2026-12-02, `docs/전투UI개편2/설계.md`).
 *
 * ```
 * ┌──────────────────────────────────┐
 * │ #bhead  만인의 삼국지      [나가기][기어] │  머리 줄 — 메타 화면과 같은 것
 * │ #top    #infobar 정보 줄                 │  일 수 · 타이머/턴 스틸 · 양쪽 SP · 컬렉션 덱 (머리 줄 높이)
 * │         #turnline 차례 줄                │  차례 : [도시 이름] [기물 장수 이름]
 * │         #race    순서 트랙               │  WT 달리기 + 순서 공 (배치 · 정찰에는 #order)
 * ├──────────────────────────────────┤
 * │ #board  판 + #bmini(미니맵 · 자동 포커싱) · #wheel · #log …│
 * ├──────────────────────────────────┤
 * │ #bottom #ctx 장수 카드 (너비 전부)       │
 * └──────────────────────────────────┘
 * ```
 *
 * 옛 명령 판 `#cmd`는 돌림판(`#wheel`)이 갈음해 2026-12-14에 걷었다. 2단계가 옛 판들을 칸에 **임시로** 담았고, `#hud` → `#gameinfo`(3단계) · `#control` · `#dialog` → `#cmd` · `#ctx-flow`(4단계) ·
 * `#prep` → `#cmd`의 고유기술 목록 + `#ctx-prep`(5단계)로 갈음했다. 임시 자리는 이제 없다.
 *
 * **배치 · 정찰도 전투와 같은 꼴이다** (2026-12-14 기획자 — 그전 2026-10-07 ~ 12-13에는 위 칸과 아래 칸이 자리를 맞바꿨다).
 * 위 = 정보 줄 · 차례 줄 · 순서 트랙(남은 시간은 정보 줄의 시계), 아래 = 판에서 누른 장수 카드. 판 한가운데 = 단추 하나와 양옆 꺾쇠
 * (`#ctx-prep`) — 꺾쇠로 넷을 돌린다. 순서(`#order`) · 고유기술(`#prepskills`) · 적 책략(`#intel`)은 판 위 팝업이다. `#frame[data-prep]`이 그 동안 선다.
 * `ui/deployPanel.ts` 머리 참조.
 */

import { useState } from 'react';
import { t } from '../i18n/index.ts';
import { currentSession } from '../meta/auth.ts';
import { SettingsModal } from './SettingsModal.tsx';

export function BattleStage(): React.JSX.Element {
  const [settings, setSettings] = useState(false);
  const [gearArt, setGearArt] = useState(true);
  return (
    <>
      {/* 머리 줄 — 메타 화면과 같은 것, 우편 · 안내 없이 [나가기] + 기어 (전투 화면 개편 2, 2026-12-02 기획자).
          [나가기]는 씬이 붙인다(`ui/infoBar.ts`) */}
      <header id="bhead" className="scr-head">
        <h1 className="brand">{t('game.title')}</h1>
        <button id="bexit" className="head-tool" data-action="exit" disabled>
          <img src="icons/mark/mk-logout.png" alt="" />
        </button>
        <button className="gear" data-action="settings" aria-label={t('settings.title')} onClick={() => setSettings(true)}>
          {gearArt ? <img src="icons/settings.png" alt="" onError={() => setGearArt(false)} /> : '⚙'}
        </button>
      </header>
      <section id="top">
        <div id="infobar" />  {/* 정보 줄 — 일 수 · 타이머/턴 스틸 · 양쪽 SP · 컬렉션 덱 (`ui/infoBar.ts` · `ui/boardSp.ts`) */}
        <div id="turnline" /> {/* 차례 줄 — 차례 : [도시 이름] [기물 장수 이름] (`ui/turnLine.ts`) */}
        <div id="race" />     {/* 순서 트랙 — WT 달리기 (`ui/raceTrack.ts`) */}
      </section>
      <main id="board">
        <div id="app" />
        <div id="wheel" />    {/* 명령 돌림판 — 내 장수 밑 한 칸 (`ui/commandWheel.ts`) */}
        <div id="bmini">      {/* 판 안 오른쪽 위 — 미니맵 + 자동 포커싱 (전투 화면 개편 2 · 2차) */}
          <div id="minimap" />  {/* `ui/miniMap.ts` */}
          <div id="focus" />    {/* 자동 포커싱 토글 (`ui/focusToggle.ts`) */}
        </div>
        <div id="log" />      {/* 시스템 메시지 — 판 왼쪽 위 3줄 + [...] (pptx 98쪽, `ui/systemLog.ts`) */}
        <div id="ctx-prep" /> {/* 배치 · 정찰 — 판 한가운데 단추 하나 + 양옆 파란 꺾쇠: [준비완료|전투 시작] · [책략 확인] · [순서 보기] · [고유기술 보기] (`ui/deployPanel.ts`) */}
        <div id="prepcount" /> {/* 판 가운데 카운트 「N초 전」 — 단추와 지도 바닥 사이 (`ui/deployPanel.ts`) */}
        <div id="nofoe" hidden /> {/* 말풍선 「적이 없군.」 — 지금 차례 꼬마의 오른쪽 위 (2026-12-16 기획자, `BattleScene.placeNoFoe`) */}
        <div id="aimtip" hidden /> {/* 「대상을 선택해주세요」 — 지도 높이의 3/4 (2026-12-16 기획자, `BattleScene.placeAimTip`) */}
        <div id="askpop">     {/* 물음 팝업 — 묻는 것 · 고르는 것 · 확인창 (전투 화면 개편 2 · 4단계, `ui/contextPanel.ts`) */}
          <div id="ctx-flow" />
        </div>
        <div id="unitpop" />  {/* 장수 팝업 — 판 오른쪽 가운데 (pptx 98쪽, `ui/unitPopup.ts`) */}
        <div id="dice" />     {/* 동점 추첨 주사위 — 배치 화면이 열릴 때 한 번 (pptx 90쪽) */}
        <div id="cfx" />      {/* 컬렉션 발동 알림 — 전투로 넘어가는 순간 한 번 (`ui/collectionFx.ts`) */}
        <div id="tip" />      {/* 버프/디버프·책략 설명 */}
        <div id="history" className="hidden" />  {/* 전투 기록 — [...]로 연다 (설계 확정 7). 씬이 붙기 전에도 숨어 있다 */}
      </main>
      <footer id="bottom">
        <div id="ctx">        {/* 맥락 판 (pptx 90·94~97쪽) */}
          <div id="ctx-card" /> {/* 장수 카드 — 지금 차례 · 움직이는 적 · 적이 겨눈 장수 (`ui/contextPanel.ts`) */}
        </div>
      </footer>
      {/* 고유기술 팝업 — 고유기술 패널의 라벨 (100쪽, `ui/skillPanel.ts`).
          판이 아니라 프레임 전체를 덮는다 — 판(정사각) 안에서는 유래가 긴 기술의 [뒤로]가 스크롤 밖으로 밀렸다 */}
      {/* 순서 · 고유기술 팝업 — 배치 · 정찰의 [순서 보기] · [고유기술 보기]. 판이 아니라 프레임 한가운데에 화면의 90% × 80%로 뜬다
          (2026-12-15 기획자, `ui/orderPanel.ts` · `ui/deployPanel.ts`) */}
      <div id="prepshade" className="hidden" /> {/* 팝업 셋의 어두운 뒷배경 — 누르면 닫힌다 (2026-12-15 기획자) */}
      <div id="order" />
      <div id="prepskills" />
      <div id="intel" />    {/* 적 책략 팝업 — [책략 확인] (pptx 91쪽) */}
      <div id="skillpop" className="modal-back" />
      {/* 고유기술 발동 연출 — 죽간 (2026-12-02부터 판이 아니라 프레임 전체를 덮는다 — 프레임의 94% × 80%, `ui/skillFx.ts`) */}
      <div id="fx" />
      {/* 일기토 · 설전 — 받는 팝업 · 합 화면 (`ui/duelLayer.ts`, GDD §3.11). 프레임 전체를 덮는다 */}
      <div id="duel" />
      {settings && <SettingsModal signedIn={currentSession()?.email ?? null} onClose={() => setSettings(false)} />}
    </>
  );
}
