#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""icons/ 의 UI 소재(입력 필드·버튼 프레임·아이콘·간판 배경)를 웹용으로 굽는다.

    python tools/build_ui.py [--force] [--sheet 대조.png]

| 원본 | 출력 | 쓰는 곳 |
|---|---|---|
| `textfield.png` | `public/ui/field-frame.png` | `.field` 배경 (두루마리 프레임) |
| `button_primary.png` | `public/ui/btn-primary.png` | `.btn.primary` 배경 (옥색 목판) |
| `button_secondary.png` | `public/ui/btn-secondary.png` | `.btn`(기본) 배경 (참나무 목판) |
| `button_ghost.png` | `public/ui/btn-ghost.png` | `.btn.ghost` 배경 (대나무 테두리) |
| `button_forcedcancel.png` | `public/ui/btn-forcedcancel.png` | 대장간 [제작 취소] (2026-09-10) |
| `button_alart.png` | `public/ui/btn-alert.png` | 농지 [도적단 퇴치] (2026-09-21) |
| `button_settings.png` 등 6종 | `public/icons/{id}.png` 128² | 아이콘 버튼 — `settings`만 화면에 붙었다(아래 참조) |
| `panel_settings.png`·`plate_settings.png`·`chip_*.png` | `public/ui/…` | 환경설정 팝업 (2026-08-25) |
| `../new/고유스킬_{S_E,A,B}.png` | `public/ui/panel-skill-{se,a,b}.jpg` | 고유기술 팝업 판 — 등급 셋, 비율 그대로 통째로(2026-11-19, 옛 `panel_skill_*` 둘을 갈음) |
| `panel_ledger.png`·`plate_wide.png` | `public/ui/panel-ledger.png`·`plate-wide.png` | 랭킹 표·「내 정보」 패널 · 화면 제목 바 (2026-08-27) |
| `frame_gold_1.png` | `public/ui/frame-gold-1.png` | 장터 뽑기 방식 칸의 금빛 밧줄 테두리 — `.mkt-pull` (2026-09-24) |
| `frame_gold_2.png` | `public/ui/frame-gold-2.png` | 전투 아이템·보관함 줄의 아이템 그림 액자 — `.mkt-irow .c-art` (2026-09-24) |
| `medal_*.png`·`seal_mine2.png`·`tab_*.png`·`icon_search.png` | `public/icons/{id}.png` 128² | 랭킹 1·2·3위 메달 · 「내 정보」 인장 · 랭킹 메뉴 3아이콘 · 검색 (2026-08-27) |
| `scroll.png`·`scroll_open_{1,2,3}.png` | `public/ui/scroll*.png` (안 자른다) | 매칭 대기 화면의 격언 두루마리 — 펴지는 세 칸 + 다 편 한 장 (2026-09-18) |
| `create_city.png`/`.jpg` | `public/backgrounds/new-city.jpg` | 도시 이름 짓기 화면 배경 |
| `battle_plate_map.jpg` | `public/ui/plate-battle-map.png` | 전투 지도 판의 나무 테 — 검은 바탕 · 가운데 구멍을 걷는다 (2026-10-08) |
| `detail-paper.png.jpg` | `public/ui/panel-detail-bamboo.png` | 컬렉션 상세 판 — 죽간 위의 종이, 9분할 (2026-10-14) |
| `slot-empty.jpg`·`slot-done.jpg` | `public/ui/slot-{empty,done}.png` 폭 360 | 컬렉션 등록 칸 — 빈 칸 · 등록됨 (2026-10-14) |
| `slot-first2.jpg` | `public/ui/slot-first.png` 폭 1400 | 가입 오프닝 W 대형 판 — 같은 틀을 2:1로 그린 것, 통째로 깐다 (2026-10-19) |
| `전투-책략 개량` | `public/ui/badge-upgrade.png` (폭 96) | 태학 개량 책략 마름모 — 없으면 CSS 임시 표지 (2026-10-14). 컬렉션 인장은 진영 덱 둘(`CELL_SHEETS`)로 갈렸다(2026-10-16) |
| `era-stroke.jpg`·`era-stroke-{색}.jpg` | `public/ui/era-stroke-{a,b}-{1~8}.png` 폭 800 | 컬렉션 시대 칩의 붓 「一」 — A 물들임 · B 색마다 (2026-10-14) |
| `대자보 패널.jpg` | `public/ui/panel-board-paper.png` · `-wide.png` | 컬렉션 목록 판 — 대자보에서 떼어 온 종이 한 장, 검은 바탕을 걷는다 (2026-10-14). 시계 방향 90도로 눕힌 `-wide`는 발동 장면의 라벨 받침 (2026-10-16) |
| `battle_plate_table.jpg` | `public/ui/battle-table.jpg` | 전투 화면 전체 바탕 — 군막 탁자 (2026-10-08) |
| `track_clay.jpeg` | `public/ui/track-clay.jpg` | 순서 팝업의 육상 트랙 바닥 — 흙만, 레인 줄은 CSS가 긋는다 (2026-12-15) |
| `Grade.png`(등급 배지 6개 가로 묶음) | `public/icons/grade-{d,c,b,a,s,e}.png` 128² | 이름 앞뒤의 등급 글자를 대신하는 배지 — `.gr[data-grade]` (2026-09-22) |
| `전투-항복.jpg`·`전투-준비.jpg` | `public/icons/raid-{surrender,prepare}.png` 128² | 도적떼 알림의 [항복] 백기 · [전투 준비] 뿔피리 — 흰 바탕 JPG (2026-10-15) |
| `mail.jpg`·`info.jpg` | `public/icons/{mail,info}.png` 128² | 메인 머리의 기어 왼쪽 — 우편함 · 사용안내. 검은 바탕 JPG (2026-10-21) |
| `../Backgrounds/Lv1-2.png` … `Lv9-10.png` | `public/ui/steward-{1..5}.png` | 안내 내관 — 도시 레벨 둘씩 한 사람, 알파 그대로 옮긴다 (2026-10-22) |
| `../Backgrounds/병영Lv1-2.png` … `병영Lv9-10.png` · `태학` · `농지` · `약방` · `대장간` | `public/ui/guide-army-{1..5}.png` · `guide-{인물}.png` 390×552 | 내관 대신 서는 인물 — 병영(도시 레벨 둘씩) · 태학 · 농지 · 약방 · 대장간 (2026-11-13) |
| `guide_target.png` | `public/ui/guide-target.png` 160² | 둘러보기의 가리킴 아이콘 — 메인의 다음 곳 위에서 들썩인다. 없으면 화면이 금빛 고리를 그려 대신한다 (2026-10-23) |
| `../new/수성기록 패널.jpeg` · `../new/수성기록.jpeg` · `수성기록 본문.png` | `public/ui/panel-defense-shield.png` · `public/icons/defense-log.png` · `public/ui/paper-defense.png` | 수성 기록 — 방패 판 · 머리 줄 단추 · 네 변이 흐린 종이 (2026-12-17) |
| `../new/크레딧.jpeg` | `public/icons/credits.png` 128² | 메인 머리 줄 왼쪽 끝 — 크레딧 보기(주름상자 사진기). 검은 바탕 JPG (2026-12-17) |
| `stamp2.png`(3프레임 스프라이트) | `public/icons/levelup-stamp.png` | 레벨업 대상 도장 애니메이션 — `.ofc-levelup-seal` (2026-09-02, `stamp.png`에서 교체) |

프레임 3종·필드 1종은 `assets/icons/market/`의 아이콘류와 같은 이유로 **알파 경계상자로
트리밍만** 한다(9분할은 안 한다) — `build_frames.py`의 카드 액자와 달리 이 그림들은
이미 그 자체로 독립된 완성 에셋(양피지·목판이 캔버스에 꽉 차 있다)이라 자를 조각이
따로 없다. **9분할은 CSS 쪽(`border-image`)이 그림을 그대로 받아서 한다** — 카드
액자처럼 Python이 미리 아홉 조각으로 잘라 붙일 필요가 없다(원본에 카드 액자의
`person.png`처럼 무관한 요소가 섞여 있지 않다).

아이콘 6종은 `assets/icons/market/`의 아이콘과 같은 방식(알파 경계상자 → 정사각 채움 →
축소)으로 굽는다. **`settings`만 화면에 붙었다** (2026-08-26, `ScreenChrome`의
기어 버튼) — `<img src="icons/settings.png">`가 404면 예전의 인라인 SVG
(`GearIcon`)로 물러난다(에셋을 못 받은 사람 화면에서 설정 버튼 자체가 사라지면
안 되므로, 이유는 `ScreenChrome.tsx`의 주석 참조). 나머지 다섯(뒤로·확인·닫기·
전투·기록)은 아직 들어갈 자리가 없다 — 나중에 화면이 생기면 `public/icons/`에서
가져다 쓴다.

배경(`create_city`)은 다른 배경 그림들처럼 JPG로 굽는다 — 세로로 긴 그림이라
PNG로 두면 용량이 크다.
"""

from __future__ import annotations

import argparse
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image

TOOLS = Path(__file__).resolve().parent
ROOT = TOOLS.parent
SRC = ROOT / "assets" / "icons" / "ui"
OUT_UI = ROOT / "packages" / "client" / "public" / "ui"
OUT_ICONS = ROOT / "packages" / "client" / "public" / "icons"
OUT_BG = ROOT / "packages" / "client" / "public" / "backgrounds"

ALPHA_FLOOR = 8
"""경계상자를 잡을 때 무시할 알파. 그림자·번짐이 1~2로 깔려 있다(`build_market.py`와 같다)."""

ICON_SIZE = 128
"""아이콘 한 변(px). 작은 버튼 안에 얹을 크기라 재화 아이콘(160)보다 조금 작게 잡았다."""

FRAME_MAX_WIDTH = 960
"""필드·버튼 프레임의 폭 상한(px). 화면 폭(320~700)보다 넉넉히 커서 대부분 원본 그대로 나간다."""

BG_MAX_WIDTH = 1080
"""도시 이름 짓기 배경의 폭 상한. `backgrounds/`의 다른 화면 배경과 같은 자릿수다."""

JPEG_QUALITY = 88
"""`build_backgrounds.py`와 같은 화질 — 수채화풍이라 이 값이면 손실이 눈에 안 띈다."""

# 원본 stem(확장자 없이) → 출력 파일명. 프레임류는 그대로 트리밍만 한다.
FRAMES: dict[str, str] = {
    "textfield": "field-frame.png",
    "button_primary": "btn-primary.png",
    "button_secondary": "btn-secondary.png",
    "button_ghost": "btn-ghost.png",
    # 대장간의 붉은 판(2026-09-10) — [제작 취소]용으로 받았고, 그 단추가 없어진
    # 2026-09-25부터는 [장비 회수]만 쓴다(`style.css`의
    # `.scr-building-forge .btn[data-action="revoke"]` 참조).
    "button_forcedcancel": "btn-forcedcancel.png",
    # 농지의 [도적단 퇴치](2026-09-21) — 금빛 두루마리 판. 도적떼가 와 있을 때만
    # 화면 가운데 제 판에 뜨는 단추라 **통째로 깐다**(`style.css`의 `.frm-alert`).
    # 양끝 두루마리 축이 늘어나면 안 되므로 상자 비율을 그림(약 3.5:1)에 맞춘다.
    "button_alart": "btn-alert.png",
    # 쪽 넘김 단추 둘(2026-09-11) — 목록마다 글자([이전]·[다음]·[처음]·[마지막])
    # 를 쓰던 자리를 **화살표 모양 목판**으로 바꾼다. 아이콘이 아니라 **단추
    # 자체**라 `ICONS`(128² 정사각 캔버스)가 아니라 여기다 — 정사각으로 깔면
    # 위아래 여백이 붙어 판이 납작해 보인다. 그리고 **원본은 오른쪽 방향 둘
    # 뿐이다**(「다음」 갈색 · 「끝으로」 초록) — 왼쪽은 CSS에서 좌우로 뒤집어
    # 쓴다(`style.css`의 `.pg-btn[data-dir]`), 뒤집힌 그림을 따로 굽지 않는다.
    "to_next": "pager-next.png",
    "to_end": "pager-end.png",
    # 목판 팝업 넷(2026-08-25 자리만 마련) — `assets/icons/ui/`에 아직 없어도
    # 빌드는 그대로 된다(위 SRC 없을 때와 같은 「없으면 건너뛴다」). 받으면
    # `style.css`의 「목판 팝업 화풍」절(`.modal.mod-plank`)에서 연결한다 —
    # 이름은 환경설정에서 왔지만 2026-09-11부터 간판의 언어·크레딧·입장 팝업도
    # 같은 그림을 쓴다.
    "panel_settings": "panel-settings.png",
    "plate_settings": "plate-settings.png",
    "chip_neutral": "chip-neutral.png",
    "chip_selected": "chip-selected.png",
    # (고유기술 팝업 배경 `panel_skill_a_b` · `panel_skill_s_e`는 2026-11-19에 등급 셋의 새 판 `SKILL_PANELS`로 갈음했다.)
    # 그중 A·B 판은 2026-11-20에 레벨업 고르기의 「새 책략」 판으로 다시 쓴다(`style.css`의 `.lvu-sec[data-sec="tactic"]`)
    "panel_skill_a_b": "panel-skill-ab.png",
    # 랭킹 3화면·장수 카드 화풍 확장(2026-08-27) — `style.css`의 「랭킹 3화면 ·
    # 장수 카드 화풍 확장」절. `panel_ledger`가 그 절의 `panel_settings.png`
    # 임시 배선을 대체하고, `plate_wide`는 `place-nm`(화면 제목 바)에 새로 붙는다.
    "panel_ledger": "panel-ledger.png",
    "plate_wide": "plate-wide.png",
    # 금빛 밧줄 테두리(2026-09-24) — 장터 뽑기 방식 판의 두 칸([단발]·[8연]).
    # 안쪽이 투명하고 밧줄이 약 10px라 `border-image` 9분할로 받는다(`.mkt-pull`)
    "frame_gold_1": "frame-gold-1.png",
    # 금빛 밧줄 테두리 둘째(2026-09-24) — 전투 아이템·보관함 줄의 아이템 그림 액자.
    # 작은 정사각 한 칸이라 9분할 없이 그림 위에 **통째로 씌운다**(`.mkt-irow .c-art::after`)
    "frame_gold_2": "frame-gold-2.png",
    # 뒤로가기 화살표 원본을 **정사각으로 눌러 깎지 않고** 원래 비율 그대로도
    # 낸다(2026-08-27 세 번째 피드백) — 랭킹의 뒤로 버튼이 목판 배경 없이 이
    # 화살표 그림 하나로만 서는 자리라, 아래 `ICONS`의 `back`(128² 정사각,
    # 다른 화면에서 작은 아이콘으로 쓸 자리)과는 별개로 필요하다.
    "button_backarrow": "btn-backarrow.png",
    # (장수 일람의 레벨업 대상 줄 테두리 `levelup_frame` → `levelup-frame.png`는 2026-09-02에 화면에서
    # 걷었고(이름 옆 도장 애니메이션만 남았다 — `style.css`의 `.ofc-rows` 아래 주석) 원본도 없어 2026-10-24에 뺐다.)
    # 레벨업 「고르기」의 HP·MP·AT 칸 테두리(2026-09-03) — 기존 목판 버튼을
    # 그대로 씌우니 가독성이 떨어진다는 피드백으로 전용 액자를 새로 받았다.
    "stat_frame_raw": "stat-frame.png",
    # 도시 화면 넷(2026-09-04, `docs/PROMPT.md`의 프롬프트로 받았다).
    # **두 안 중 하나를 고른다** (2026-09-04) — 같은 프롬프트로 받은 `panel_done.png`
    # (짙은 주홍 + 금박 넝쿨)과 `panel_done2.png`(붉은 나뭇결 + 금박 모란)이 둘 다
    # 있다. 지금은 **앞엣것**이다 — 뒤엣것은 바로 아래 로딩 판(`panel_busy`)과
    # 재질·문양이 거의 같아, 나란히 보면 「축하」와 「기다림」이 구별되지 않는다.
    # 바꾸려면 **이 줄의 키만** `panel_done2`로 고치면 된다(CSS·화면은 그대로).
    "panel_done": "panel-done.png",        # 증축 완료 축하 팝업 (`.cty-done`)
    "panel_busy": "panel-busy.png",        # 로딩 가리개 판 (`.busy-box`)
    # 건물 관리의 두 단추 — **9분할이 아니라 통째로 깔린다**(`style.css`의 `.cty-bld`
    # 절 참조). 왼쪽 그림 액자가 늘어나면 안 되기 때문이다. 트리밍만 한다는 점은
    # 다른 프레임과 같다.
    "button_build": "btn-build.png",       # 짓기 — 연장 궤짝
    "button_upgrade": "btn-upgrade.png",   # 증축 — 도르래와 벽돌
    # 성 ↔ 마을을 오가는 문의 그림(2026-09-05) — 가마와 두 교군꾼. **아이콘
    # (`ICONS`, 128² 정사각)이 아니라 여기 있다** — 메인 그림 위에 SVG `<image>`로
    # 크게 얹히는 자리라(폭이 그림의 22%, 700px 프레임에서 150px 남짓) 128로
    # 줄여 두면 늘려 쓰게 된다. 트리밍만 하고 원본 크기 그대로 나간다.
    "button_pagemove": "gate-move.png",
    # 매칭 대기 화면의 격언 두루마리(2026-09-18, pptx 74쪽). 펴지는 세 장 +
    # 다 편 한 장이 **같은 500×360 캔버스·같은 자리**에 그려져 있어 겹쳐 두고
    # 차례로 켠다 — 그래서 아래 `FRAME_NO_TRIM`에 넣었다(각자 자르면 칸마다
    # 크기가 달라져 펴지는 동안 두루마리가 들썩인다). 글자·도장이 앉는 종이
    # 안쪽 자리는 `style.css`의 `.srl-` 절이 **이 캔버스 기준 %**로 잡는다.
    "scroll": "scroll.png",
    "scroll_open_1": "scroll-open-1.png",
    "scroll_open_2": "scroll-open-2.png",
    "scroll_open_3": "scroll-open-3.png",
    # 전투 화면 판때기 둘 · 배치 화면 단추 둘(2026-10-07, pptx 100쪽 7·8 — `docs/PROMPT.md`의 프롬프트로 받았다).
    # 넷 다 9분할(`border-image`)로 늘려 쓴다 — 순서 판은 배치 중 2:1, 전투 중 1:1로 모양이 바뀐다.
    # 9분할 값은 `style.css`의 「전투 판때기」절이 이 그림에서 잰 값으로 적는다.
    "panel_battle_skill": "panel-battle-skill.png",   # 고유기술 패널 — 네 귀퉁이에 칼 · 활 · 창 · 방패
    "panel_battle_order": "panel-battle-order.png",   # 순서 판 — 귀퉁이 붉은 술이 길게 늘어진다
    "button_battle_intel": "btn-battle-intel.png",    # [책략 확인] — 쪽빛
    "button_battle_ready": "btn-battle-ready.png",    # [준비완료] · [전투 시작] — 비취
    # 순서 판의 한 줄 = 칼 한 자루(2026-10-08, pptx 101쪽). 칼날 가운데만 늘이는 가로 3분할(`style.css`의 `.ord-row::before`)
    "battle_panel_order": "order-sword.png",
    # 전투 중 아래 칸(2026-10-08) — 명령 판 · 맥락 판이 함께 쓰는 판때기와 명령 단추 여섯이 함께 쓰는 단추.
    # Gemini로 받아 **JPG에 검은 바탕**이다 — `knock_out_black()`이 바깥 검정을 걷는다(`FRAME_BLACK_BG`).
    "panel_battle_command": "panel-battle-command.png",
    "button_battle_command": "btn-battle-command.png",
    # 지도 판 테두리(2026-10-08) — 위아래 판때기와 한 벌이 되게 지도에도 같은 화풍의 얇은 나무 테를 두른다.
    # **속이 빈 액자**라 가운데 검정도 걷는다(`FRAME_HOLLOW`).
    "battle_plate_map": "plate-battle-map.png",
    # 장수 팝업 판때기(2026-10-09) — 옻칠 나무 테 · 가죽 속 · 네 귀퉁이 쇠장식. 판 위에 뜨는 `#unitpop`
    "battle_panel_officier": "panel-battle-officer.png",
    # 대전 결과 화면의 두루마리(2026-10-12, Gemini Pro) — 결말마다 한 장. 무승부와 성립하지 않은 판이
    # `draw`를 함께 쓴다(기획자 지정). 펼침 연출은 이 그림 하나를 세 겹(종이 · 왼쪽 축 · 오른쪽 축)으로
    # 잘라 보여 주고, 축의 자리는 `style.css`의 「대전 결과」 절이 **이 그림에서 잰 %**로 적는다.
    "battle_end_win": "result-scroll-win.png",
    "battle_end_draw": "result-scroll-draw.png",
    "battle_end_lose": "result-scroll-lose.png",
    # 컬렉션 목록 판(2026-10-14) — 대자보에서 떼어 온 방문 한 장. 찢긴 끝 · 왼쪽 핀 구멍 둘 · 검은 바탕 JPG.
    # 9분할하지 않고 판에 통째로 깐다 — 종이 비율(약 0.72)이 판(약 0.74)과 거의 같다(`style.css` 「컬렉션」 절)
    "대자보 패널": "panel-board-paper.png",
    # 컬렉션 상세 판(2026-10-14) — 죽간 위에 얹은 종이 한 장. 9분할로 위아래를 늘린다(대쪽이 세로라 티가 안 난다).
    # 원본 이름이 `detail-paper.png.jpg`로 왔다 — 줄기를 그대로 적는다. 대쪽 사이의 짙은 선이 있어 밝기 걷기가 아니라
    # 가장자리 걷기(`knock_out_black`)다
    "detail-paper.png": "panel-detail-bamboo.png",
    # 컬렉션 등록 칸(2026-10-14) — 붉은 옻칠 테 · 금 귀퉁이. 빈 칸은 미색 종이, 등록됨은 붉은 비단 구름무늬. 두 장이 같은 틀이라
    # 각자 경계상자로 잘라도 같은 크기가 나온다(굽고 나서 확인한다). 화면에선 폭 약 100px라 작게 굽는다(`FRAME_WIDTH`)
    "slot-empty": "slot-empty.png",
    "slot-done": "slot-done.png",
    # 가입 오프닝의 W 대형 판(2026-10-19, `NewGameScreen`) — 등록 칸과 같은 틀(붉은 옻칠 테 · 금 귀퉁이 · 구름무늬 비단).
    # 처음 받은 `slot-first.png`(세로)는 9분할로 2:1에 폈더니 **안쪽 구름무늬가 찌그러져** 기획자가 2:1로 다시 그렸다(`slot-first2.jpg`).
    # 판에 통째로 깐다(9분할 안 함). 검은 바탕 JPG라 바깥 검정(좌우 약 21px)을 걷는다
    "slot-first2": "slot-first.png",
    # 태학 개량 책략의 옥색 마름모(2026-10-14, 책략 목록, `ui/upgradeMark.ts`) — 검은 바탕 JPG로 왔다. 그림이 없으면 CSS 임시 표지.
    # 같이 왔던 붉은 인장(`전투-컬렉션`)은 진영 덱 둘(`전투-컬렉션 (남군/북군)`, `CELL_SHEETS`)로 갈렸고, 발동 알림 띠
    # (`banner-collection`)는 발동 장면(pptx 106~112쪽)이 대신해 안 쓴다(2026-10-16)
    "전투-책략 개량": "badge-upgrade.png",
    # S급 튜토리얼의 대사 패널(2026-10-26, `Design/튜토리얼_대사패널_이미지프롬프트.md`) — 왼쪽 초상 액자(가운데가 뚫린 정사각형)와
    # 오른쪽 대사 판(9분할로 가로를 늘린다). 장수 판(`panel-battle-officer`)과 같은 옻칠 테 · 가죽 · 쇠 귀퉁이. 검은 바탕 JPG로 왔다
    "dialog_portrait": "dialog-portrait.png",
    "dialog_line": "dialog-line.png",
    # 레벨업 고르기의 책략 토글 테(2026-11-20 기획자) — 붉은 옻칠 테 · 금 귀퉁이, 속이 빈 액자. 검은 바탕 JPG라 바깥 · 가운데 검정을 걷는다
    "책략_패널": "frame-tactic.png",
    # 축하 화면의 주인공 그림(2026-11-20 기획자, `축하 예시.pptx`) — 강화 완료의 팔뚝 · 증축 완료의 비계 탑. 투명 PNG로 왔다
    "celebrate_levelup": "cel-levelup.png",
    "celebrate_build": "cel-build.png",
    # 구매 완료(금화) — 뒤의 보물 상자 · 앞에 내려찍히는 금화 주머니, 연구 완료(태학) — 뒤의 두루마리(앞은 그 책략의 엠블럼)
    "celebrate_chest": "cel-chest.png",
    "celebrate_goldbag": "cel-goldbag.png",
    "celebrate_scroll": "cel-scroll.png",
    # 제작 완료(대장간) — 뒤의 모루. 대장간 [병기구 제작] 아이콘의 원본(`facility/ic_forge_craft.png`)을 그대로 크게 굽는다(기획자 지정 —
    # 사본을 두면 아이콘을 다시 그릴 때 한쪽만 낡는다). 앞에는 그 병기 그림(`blacksmith/{id}.png`, 투명)이 내려찍힌다
    "facility/ic_forge_craft": "cel-forge.png",
    # 장수 모집(2026-11-25 기획자) — 뒤의 계정 문장. 환경설정 [계정] 아이콘의 원본을 그대로 크게 굽는다(모루와 같은 까닭). 앞에 뽑힌 장수들이 선다
    "control/ic_set_account": "cel-recruit.png",
    # 전투 아이템 구매(2026-11-27 기획자) — 뒤의 물자 상자. 장터 [재고] 아이콘의 원본을 그대로 크게 굽는다(모루와 같은 까닭). 앞에 산 아이템의 금테 메달이 튀어나온다
    "shop/ic_mk_stock": "cel-stock.png",
}

# 폭 상한을 따로 두는 그림 — 화면에서 아주 작게 그려지는데 `FRAME_MAX_WIDTH`(960)로 구우면 낭비다
FRAME_WIDTH: dict[str, int] = {"slot-empty": 360, "slot-done": 360, "slot-first2": 1400, "전투-책략 개량": 96,
                             "dialog_portrait": 480, "dialog_line": 1600, "책략_패널": 600,
                             "celebrate_levelup": 512, "celebrate_build": 512,
                             "celebrate_chest": 512, "celebrate_goldbag": 512, "celebrate_scroll": 256,
                             "facility/ic_forge_craft": 512, "control/ic_set_account": 512,
                             "shop/ic_mk_stock": 512}

# **투명 칸 없이 검은 바탕으로 온 프레임** (2026-10-08). 생성 AI(Gemini)가 알파를 못 내서 JPG에 검정으로 둘렀다.
# 캔버스 가장자리에서 이어진 검정만 걷는다 — 판 안쪽의 짙은 옻칠(거의 검정)은 테두리에 막혀 안 닿는다.
# 원본 확장자는 `.png`가 있으면 그쪽이 이긴다(다시 받을 때 투명 PNG로 오면 이 단계가 저절로 빠진다).
FRAME_BLACK_BG: set[str] = {"panel_battle_command", "button_battle_command", "battle_plate_map", "battle_panel_officier",
                             "battle_end_win", "battle_end_draw", "battle_end_lose", "대자보 패널", "detail-paper.png",
                             "slot-empty", "slot-done", "slot-first2", "전투-책략 개량",
                             "dialog_portrait", "dialog_line", "책략_패널"}

# 검정을 **밝기로** 걷는 판(2026-10-14) — 가장자리에서 이어진 검정만 걷는(`knock_out_black`) 대신 `key_black`.
# 밝은 종이라 판 안에 어두운 것이 없고, 종이 안의 **갇힌 검정**(핀 구멍 · 찢긴 홈)도 뚫려야 뒤 배경이 비친다.
# 가장자리 걷기는 테두리에 반투명 검정 점(rim 128)을 남겨 찢긴 끝이 회색 점선처럼 보였다
FRAME_KEY_BLACK: set[str] = {"대자보 패널"}

# **구운 판을 돌려 한 장 더** (2026-10-16 기획자) — 컬렉션 발동 장면의 라벨 받침은 대자보 종이를 시계 방향 90도로 눕힌 것이다.
# 왼쪽 핀 구멍 둘이 위 변 양 끝으로 간다(목업 106~112쪽의 위 귀퉁이 핀). 원본은 하나이므로 판에서 돌린다 — 따로 받으면 두 장이 어긋난다
FRAME_TURNED: dict[str, str] = {"panel-board-paper.png": "panel-board-paper-wide.png"}

# **속이 빈 액자** — 바깥뿐 아니라 가운데 구멍의 검정도 걷는다(`knock_out_black(hollow=True)`).
# 바깥만 걷는 판때기와 달리 가운데가 캔버스 가장자리와 안 이어져 있어 따로 찾아야 한다.
FRAME_HOLLOW: set[str] = {"battle_plate_map", "dialog_portrait", "책략_패널"}

# 컬렉션 시대 칩의 붓 획(2026-10-14, 의뢰서 ⑥) — 굵은 「一」 위에 시대 이름을 얹는다. 두 벌을 굽고 화면이 고른다.
#  · B `era-stroke-b-{n}.png` — 시대마다 색을 넣어 따로 받은 여덟 장(검은 바탕 JPG). 획이 장마다 조금씩 달라 심심함을 던다(기획자)
#  · A `era-stroke-a-{n}.png` — 흰 바탕의 검은 획 한 장(`era-stroke.jpg`)을 여덟 색으로 물들인 것. 모양이 같고 색이 정확하다
# 원본 이름의 색 낱말 → 시대 번호(`collection.era.{n}`). A의 색은 의뢰서 ⑥ 표의 값이다
ERA_STROKE_COLORS: dict[str, tuple[int, str]] = {
    "누런 황토": (1, "#a8792e"), "녹슨 갈색": (2, "#8a4a2a"), "청회색": (3, "#4f6478"), "주홍": (4, "#c0461c"),
    "옥색": (5, "#2f7f6e"), "짙은 자주": (6, "#6a2f6a"), "쪽빛": (7, "#2d4a8a"), "금": (8, "#c99a24"),
}
ERA_STROKE_WIDTH = 800
"""굽는 폭. 칩은 화면에서 높이 약 30px · 폭 120~230px이라 이것으로 넉넉하다."""

# 전투 화면 전체 바탕(2026-10-08) — 군막 탁자. 투명이 필요 없어 JPG로 굽는다. 원본 → `public/ui/` 이름
BACKDROPS: dict[str, str] = {
    "battle_plate_table": "battle-table.jpg",
    "track_clay": "track-clay.jpg",   # 순서 팝업의 트랙 바닥 (2026-12-15)
}

# **검은 바탕 위의 빛 그림 → 밝기가 곧 투명도인 PNG** (2026-10-19, 가입 오프닝의 장수 등장 섬광 `blink.jpg`).
# 검정을 걷는 판때기 방식(`knock_out_black`)은 빛줄기의 옅은 끝을 자르거나 회색 테를 남긴다 — 빛은 「얼마나 밝은가」가 곧
# 「얼마나 보이는가」라서 알파 = 밝기(RGB 최댓값), 색 = 원래 색 ÷ 알파로 편다. 그러면 어떤 바탕 위에 얹어도 「더하기」처럼
# 밝히기만 하고 검은 네모가 안 생긴다(`mix-blend-mode: screen`은 애니메이션이 만든 쌓임 맥락 안에서 바탕이 비어 검정이 그대로 남는다).
GLOWS: dict[str, tuple[str, int]] = {
    "blink": ("glow-blink.png", 640),
    # 후광(2026-10-23 기획자 지정) — S급 장수 · Lv4 병기 · 아이템은 자주, E급 황제 · 최고 레벨은 금. 같은 꼴(16:9)이다
    "blink_purple": ("glow-blink-purple.png", 640),
    "blink_gold": ("glow-blink-gold.png", 640),
    # 등급 후광 셋(2026-11-25 기획자) — A급 붉은 · B급 푸른 · C급 초록(흰 별빛은 D급). 정사각으로 왔다 — 아래 굽기가 16:9로 양옆에 검정을 덧대
    # 다른 별빛과 같은 꼴 · 같은 크기로 맞춘다(화면의 `.blink-halo`가 640:357로 깐다 — 정사각을 그대로 펴면 빛줄기가 눌린다)
    "blink_red": ("glow-blink-red.png", 640),
    "blink_blue": ("glow-blink-blue.png", 640),
    "blink_green": ("glow-blink-green.png", 640),
}

GLOW_FADE = (0.55, 0.97)
"""섬광의 가장자리 지우개 (2026-11-27 기획자 — 「돌릴 때 가장자리에 사각형 티가 난다」). 그림이 가로로 길어 세로로 뻗은 빛줄기가
위 · 아래 변에서 칼로 자른 듯 끊겨 있었고(흰 별빛은 맨 윗줄 밝기 49), 돌면 그 끊긴 줄이 마름모 테두리로 보였다. 그림에 내접하는
타원 반지름의 비율로 (안쪽, 바깥쪽) — 안쪽까지는 그대로, 바깥쪽에서 0이 되게 부드럽게 줄인다. 타원 밖(네 모서리)은 전부 0.
타원만으로는 흰 별빛에 넓게 깔린 옅은 안개(반지름 절반에서 밝기 중앙값 32)가 16:9 꼴 그대로 남아 돌 때 길쭉한 판으로 보여서,
바깥으로 갈수록 옅은 값을 깎는 바닥(`GLOW_HAZE`)도 함께 뺀다 — 밝은 빛줄기는 남고 안개만 걷힌다"""

GLOW_HAZE = (0.4, 0.8, 30.0)
"""(깎기 시작하는 반지름, 다 깎는 반지름, 그때 바닥 밝기) — 이 밝기 밑은 0, 위는 0~255로 다시 편다"""

GLOW_MATCH: dict[str, str] = {"blink_red": "blink_purple", "blink_blue": "blink_purple", "blink_green": "blink_purple"}
"""S급(자주)처럼 은은하게 맞추는 섬광 (2026-12-04 기획자 — 「A · B · C급 섬광이 S급보다 강하다」). 원본이 채도 0.8로 짙고
(자주는 0.45, 파스텔) 푸른 · 초록은 빛줄기도 촘촘해 같은 화면에서 훨씬 세게 보였다. 굽기가 기준 그림에 두 가지를 맞춘다 —
투명도로 가중한 **채도**(빛의 색을 흰 쪽으로 푼다), 그다음 나무 바탕(`GLOW_MATCH_BG`) 위에 얹었을 때 바탕과의 **평균 차이**
(투명도에 배율을 곱한다). 숫자를 손으로 적지 않으니 원본이 바뀌어도 따라온다. 기준은 표에서 먼저 구워져야 한다(`GLOWS` 순서)"""

GLOW_MATCH_BG = np.array([120.0, 90.0, 60.0], dtype=np.float32)
"""세기를 재는 바탕 — 화면의 판때기 · 나무 색쯤"""


def _glow_strength(color: np.ndarray, alpha: np.ndarray) -> tuple[float, float]:
    """(투명도로 가중한 채도, 바탕 위에 얹었을 때 바탕과의 평균 차이)"""
    a = alpha / 255.0
    mx, mn = color.max(axis=2), color.min(axis=2)
    sat = np.where(mx > 0, (mx - mn) / np.maximum(mx, 1.0), 0.0)
    weighted_sat = float((sat * a).sum() / max(a.sum(), 1e-6))
    comp = color * a[..., None] + GLOW_MATCH_BG * (1 - a[..., None])
    return weighted_sat, float(np.abs(comp - GLOW_MATCH_BG).sum(axis=2).mean())


def glow_match(color: np.ndarray, alpha: np.ndarray, ref: tuple[float, float]) -> tuple[np.ndarray, np.ndarray]:
    """`color` · `alpha`를 기준 세기 `ref`(`_glow_strength`)에 맞춘다 — `GLOW_MATCH` 참조"""
    sat, _ = _glow_strength(color, alpha)
    if sat > ref[0] > 0:
        mx = color.max(axis=2, keepdims=True)
        color = mx - (mx - color) * (ref[0] / sat)
    lo, hi = 0.0, 1.0
    for _ in range(30):
        g = (lo + hi) / 2
        if _glow_strength(color, alpha * g)[1] > ref[1]:
            hi = g
        else:
            lo = g
    return color, alpha * lo


def _smooth(t: np.ndarray) -> np.ndarray:
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


def glow_fade(alpha: np.ndarray) -> np.ndarray:
    """섬광의 밝기(= 투명도)에서 가장자리 · 바깥 안개를 지운다 — `GLOW_FADE` · `GLOW_HAZE` 참조"""
    h, w = alpha.shape
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    r = np.hypot((x + .5 - w / 2) / (w / 2), (y + .5 - h / 2) / (h / 2))
    h0, h1, level = GLOW_HAZE
    floor = level * _smooth((r - h0) / (h1 - h0))
    cleared = np.clip((alpha - floor) * 255.0 / (255.0 - floor), 0, 255)
    lo, hi = GLOW_FADE
    return cleared * _smooth((hi - r) / (hi - lo))


BLACK_BG_LEVEL = 28
"""이보다 어두운(RGB 최댓값) 픽셀을 「바탕일 수 있다」로 본다. JPEG 잡음이 바탕에 10~20으로 깔린다."""


# 레벨업 도장 애니메이션(2026-09-02, `stamp2.png`로 교체) — 원본 한 장에 가로로 3프레임이
# 나란히 있다("맨 왼쪽부터 순서대로 0.5초씩 재생하면 자연스러운 도장"). 프레임을
# 각자 알파 경계상자로 트리밍하면 프레임마다 잘리는 여백이 달라져 애니메이션 중에
# 도장이 미세하게 흔들린다(지터) — 그래서 `build_sprite()`는 **세 프레임의
# 합집합 상자**로 셋을 동시에 자른다(개별 트리밍이 아니다). 출력은 정사각
# 프레임 3장을 가로로 이어 붙인 한 장(`ICON_SIZE * 3` 너비) — CSS가
# `background-size: 300% 100%` + `steps(3)`로 되감는다(`style.css`의
# `.ofc-levelup-seal` 참조). id는 `.ofc-levelup-seal`이 참조하는 이름 그대로
# `levelup-stamp`로 둔다(기존 정적 `seal-mine`과는 별개 파일 — 그건 "내 정보"
# 인장으로 여전히 그대로 쓴다).
SPRITES: dict[str, tuple[str, int]] = {
    "stamp2": ("levelup-stamp", 3),
    # 로딩 애니메이션(2026-09-04) — 가로로 **6프레임**. 도장과 같은 기법이라
    # 새 코드가 없다: 합집합 상자로 잘라 정사각 6장을 잇고, CSS가
    # `background-size: 600% 100%` + `steps(6)`으로 되감는다(`.busy-spin`).
    # 프레임 수를 바꾸면 **여기와 CSS의 셋(`600%`·`steps`·끝 지점 120%)이 함께**
    # 바뀌어야 한다 — 한쪽만 고치면 중간 프레임이 겹쳐 보인다(도장에서 실측).
    "loading_spin": ("loading-spin", 6),
}

# **한 쌍으로 겹쳐 그린 프레임은 따로 안 자른다.** `chip_neutral`·`chip_selected`는
# 같은 600×398 캔버스에, 같은 자리에, 같은 여백으로 그려져 있다(포토샵에서 겹쳐
# 확인됨, 2026-08-25) — 즉 원본이 이미 짝이 맞는다. 그런데 알파 경계상자로 각자
# 따로 트리밍하면 옥색 칩 바깥의 은은한 빛번짐(glow)이 알파 8보다 높아 상자에
# 걸리는 정도가 그림마다 달라지고, 그 결과 두 PNG의 최종 크기·종횡비가 달라져서
# 화면에서 배경음악·화면 모드 줄의 두 칩 높이가 어긋났다(처음엔 「번짐만 문턱값을
# 높여 잘라내면 된다」고 고쳤는데, 그러면 원본이 이미 맞춰 둔 짝을 다시 깨뜨린다 —
# 트리밍 자체를 건너뛰는 게 맞다). `FRAMES`의 나머지(필드·버튼·패널·명패)는
# 하나씩 독립된 그림이라 여전히 알파 경계상자로 여백을 접는다.
FRAME_NO_TRIM: set[str] = {
    "chip_neutral", "chip_selected",
    # 두루마리 넷도 같은 이유 — 한 캔버스에 겹쳐 그린 연속 칸이다(위 `FRAMES` 참조)
    "scroll", "scroll_open_1", "scroll_open_2", "scroll_open_3",
}

# **색만 다른 짝은 같은 상자로 자른다** (2026-09-14). `button_forcedcancel`은
# `button_primary`와 **같은 871×259 캔버스에 같은 모양**으로 그려져 있고 색만
# 다르다(알파가 다른 픽셀 1.5% — 가장자리 결 정도). 그런데 붉은 쪽 왼쪽 위
# 가장자리에 **알파 8짜리 점 하나**가 있어, 각자 경계상자로 자르면 붉은 쪽만
# 상자가 캔버스 끝까지 커졌다(828×225 대 846×244). 그러면 판이 그림 안에서
# 서로 다른 자리에 앉아 CSS의 9분할 값도 따로 잡아야 했고, 같은 상자에 그려도
# 판 크기가 달라 보였다 — 사람 눈에는 「같은 그림인데 왜 크기가 달라?」다.
#
# 초록 쪽(`btn-primary`)은 `.btn.primary`로 여러 화면이 이미 쓰므로 **그대로
# 두고**, 붉은 쪽을 **초록 쪽의 상자로** 자른다. 짝이 맞으면 CSS는 두 그림에
# 같은 9분할 값을 쓴다(`style.css`의 `.frg-row` 단추 절). `chip_*`처럼 아예 안
# 자르는 방법은 초록 쪽을 쓰는 모든 화면의 단추를 옮기게 되어 고르지 않았다.
FRAME_CROP_LIKE: dict[str, str] = {"button_forcedcancel": "button_primary"}

# **한 장에 가로로 늘어놓은 아이콘 묶음** (2026-09-22) — 원본 stem → 칸마다의 출력 id.
# `Grade.png`는 등급 배지 여섯이 D·C·B·A·S·E 순으로 서 있다. 스프라이트(`SPRITES`)와
# 달리 **칸이 등분이 아니고**(1003px ÷ 6이 칸 경계와 안 맞는다) S의 보랏빛 번짐과
# E의 날개가 서로 닿아 알파 0인 틈도 없다 — 그래서 `build_strip()`이 「등분 자리
# 근처에서 알파 합이 가장 작은 열」을 경계로 잡는다(`build_backgrounds.py`의
# `cut_points()`와 같은 생각). 칸마다 따로 경계상자를 잡아 키우면 황제(E, 날개)만
# 작아 보이고 D가 커 보여 — **원본의 크기 관계 그대로** 같은 한 변의 정사각에 앉힌다.
# 화면은 `style.css`의 「등급 아이콘」절이 `.gr[data-grade]`로 배선한다.
STRIPS: dict[str, list[str]] = {
    "Grade": ["grade-d", "grade-c", "grade-b", "grade-a", "grade-s", "grade-e"],
    # 책략 엠블럼(2026-10-09, pptx 105쪽) — 장수 패널 위 테에 박는 걸린 상태. 왼쪽부터 **책략 레벨 순서**(2~9)이고
    # 출력 이름은 책략 id다. 화면은 `ui/statusChips.ts`의 `emblemFor()`가 상태 → 책략 id로 찾는다
    "magic_neg": [f"emblem-{t}" for t in ["gong-po", "chim-muk", "ham-jeong", "tal-jin", "yu-in", "gyeong-jik", "jil-byeong", "cho-seon"]],
    "magic_pos": [f"emblem-{t}" for t in ["jeung-pok", "ban-gam", "hoe-bok", "gyeol-gye", "hwa-gye", "jin-hwa", "seon-gong", "dae-hoe-bok"]],
    # 학파 표식(2026-10-23) — 왼쪽 지원책(손 위의 하트) · 오른쪽 환술(보랏빛 눈). 태학 · 장수 상세의 [지원책] · [환술] 글자를 대신한다.
    # 화면은 `screens/TacticIcon.tsx`의 `SchoolIcon`이 `icons/school-{support|illusion}.png`로 찾는다
    "magics": ["school-support", "school-illusion"],
}

# **여러 줄로 늘어놓은 아이콘 묶음** (2026-10-07) — 줄마다 `STRIPS`와 같이 자른다.
# 기물 아이콘(pptx 100쪽 3, `docs/PROMPT.md`): 윗줄 아군 · 아랫줄 적군, 왼쪽부터 킹 · 퀸 · 룩 · 비숍 · 나이트 · 폰.
# 줄 경계도 「등분 자리 근처에서 알파 합이 가장 작은 행」이다. 출력은 `public/ui/pieces/` —
# 화면은 `ui/pieceIcon.ts`가 `{기물}-{mine|foe}.png`로 찾는다. 정사각 한 변은 **모든 줄에 공통**이라
# 원본의 크기 관계가 그대로 남는다(킹이 가장 크고 폰이 가장 작다 — 그 차이도 기물을 가르는 단서다).
PIECE_ORDER = ["king", "queen", "rock", "bishop", "knight", "pawn"]
GRIDS: dict[str, list[list[str]]] = {
    "pieces_sheet": [[f"pieces/{p}-mine" for p in PIECE_ORDER], [f"pieces/{p}-foe" for p in PIECE_ORDER]],
    # 순서 번호 방패(2026-10-08, pptx 101쪽) — 가로 5 · 세로 2, 1~5가 윗줄. 칼자루 위에 얹는다
    "battle_numbers": [[f"numbers/{n}" for n in range(1, 6)], [f"numbers/{n}" for n in range(6, 11)]],
    # 명령 단추 아이콘(2026-10-09) — 가로 3 · 세로 2: 이동 · 공격 · 명상 / 책략 · 아이템 · 대기. 단추 글자 왼쪽에 선다
    "battle_command_button": [["cmd/move", "cmd/attack", "cmd/meditate"], ["cmd/castTactic", "cmd/useItem", "cmd/endTurn"]],
    # 고유기술이 거는 상태의 엠블럼(2026-10-09, pptx 105쪽) — 책략 엠블럼(`magic_neg` · `magic_pos`)에 없는 것들.
    # 출력 이름은 **엔진의 상태 id**(`STATUS_META`)이고, 엔진에 없는 둘은 화면의 이름이다:
    # `burn` = 고유기술이 건 지속 피해(최대 HP 비율 · 결계로 안 풀림), `commandeered` = 영구 조종(유비 「삼고초려」로 넘어간 지휘권).
    # 화면은 `ui/statusChips.ts`의 `emblemFor()`가 찾는다
    "magic_skill_pos": [
        [f"emblems/{s}" for s in ["incomingDamageZero", "untargetable", "illusionAlways", "freeMove", "counterattack", "zeroMpCost", "damageRedirect"]],
        [f"emblems/{s}" for s in ["attackAnywhere", "attackStacking", "instantKillNext", "auraIncomingHalf", "auraOutgoingHalf", "convertOnHit", "deathCurse"]],
    ],
    "magic_skill_neg": [[f"emblems/{s}" for s in ["convertProgress", "mustTarget", "skillSealed", "burn", "commandeered"]]],
    # 차례 표지(2026-10-12, Gemini Pro) — 내 장수 머리 위에서 아래를 가리키며 돈다. 왼쪽부터 단검 · 화살촉 · 겹 갈매기 · 깃발.
    # 지금은 단검을 쓴다(`BattleScene.ts`의 `TURN_MARKER_URL`). 겹 갈매기(`turn/chevron`)는 장수 일람의 레벨업 표지다(2026-11-20, `.ofc-lv-up`). 나머지(`turn/arrowhead` · `turn/banner`)는
    # 바꿔 끼울 후보로 굽다가 2026-10-24에 뺐다 — 되살리려면 빈 id(`""`) 자리에 그 이름을 다시 적는다
    "battle_myturn": [["turn/dagger", "", "turn/chevron", "turn/banner"]],
}

# **칸 구분선이 그려진 시트** (2026-10-10, 전투 게임 정보 판 — `ui/gameInfo.ts`) — 원본 stem → (줄, 칸, 칸마다 id(읽는 순서), 크기 묶음).
# Gemini가 바탕을 검정이 아니라 **어두운 남색 그러데이션**으로 깔고 칸 사이에 **구분선**을 그어 왔다. 구분선은 윤곽이 뚜렷해
# `key_edge()`가 그림으로 남기고, 그러면 덩어리로 가르는 `GRIDS`가 선까지 한 칸으로 잡는다. 그래서 **칸을 등분하되 구분선에서
# `CELL_INSET`만큼 들여** 자르고(칸 안의 그림은 구분선에서 한참 떨어져 있다) 칸마다 따로 바탕을 걷는다.
# **크기 묶음** 안의 것은 정사각 한 변을 공유한다 — 깃발 둘, 턴오버 점 셋(빈 홈 · 녹청 · 구리)은 같은 크기로 서야 한다.
# 묶음에 없는 것은 제 크기로 꽉 찬다. 출력은 `public/ui/gi/`. id가 빈 칸(`""`)은 건너뛴다 — 다른 그림으로 갈아 낀 칸이다.
CELL_INSET = 0.04
CELL_SHEETS: dict[str, tuple[int, int, list[str], list[list[str]]]] = {
    "battle_system_flags_north_south": (1, 2, ["gi/army-north", "gi/army-south"], [["gi/army-north", "gi/army-south"]]),
    # 왼쪽 위의 「영전을 낚아채는 손」은 작게 보여 「모래시계를 움켜쥔 주먹」(`_hand`)으로 갈았다(2026-10-10 기획자)
    "battle_system_turnover": (2, 2, ["", "gi/pip-empty", "gi/pip-ally", "gi/pip-foe"],
                               [["gi/pip-empty", "gi/pip-ally", "gi/pip-foe"]]),
    "battle_system_turnover_hand": (1, 1, ["gi/turnover"], []),
    "battle_system_badge_me": (1, 1, ["gi/me"], []),
    # 전투 n일차 원반 — `battle_system_days2`로 갈았다(2026-10-16 기획자 지정). 옛 `battle_system_days`는 안 쓴다
    "battle_system_days2": (1, 1, ["gi/days"], []),
    "battle_system_timer": (1, 1, ["gi/timer"], []),
    # 진영 SP 향로 (2026-10-16 기획자) — 게임 정보 판은 진영마다(남군 파랑 · 북군 붉은 불), 장수 카드 · 고유기술 목록은 기본(옥빛)
    "SP": (1, 1, ["gi/sp"], []),
    "SP_남군": (1, 1, ["gi/sp-south"], []),
    "SP_북군": (1, 1, ["gi/sp-north"], []),
    # 컬렉션 덱 (2026-10-16 기획자) — 판 오른쪽 위 북군(붉은 함) · 오른쪽 아래 남군(푸른 함). 발동 장면의 라벨이 여기서 나오고,
    # 장수 카드의 컬렉션 인장도 그 장수 진영의 것을 쓴다. 검은 바탕으로 왔다
    "전투-컬렉션 (남군)": (1, 1, ["gi/collection-south"], []),
    "전투-컬렉션 (북군)": (1, 1, ["gi/collection-north"], []),
}
# **원 테까지만 남기는 칸** (2026-10-10 기획자 지정) — 구슬 홈은 정사각 쇠판 위에 놋쇠 원 테가 박힌 그림으로 왔다.
# 쇠판을 걷고 원 테 바깥을 투명하게 자른다(`circle_crop()`). 반지름은 놋쇠 색 화소의 바깥 끝에서 잰다.
CELL_CIRCLE: set[str] = {"gi/pip-empty", "gi/pip-ally", "gi/pip-foe"}

# **고른 바탕 위의 빛나는 그림** (2026-10-16, SP 향로 셋) — `key_edge()`는 윤곽 세기로 가르므로 **매끈한 불꽃 속을 바탕으로 보고
# 걷어 냈다**(옥빛 불이 거의 사라졌다). 바탕이 고른 남색이라 그 색과의 거리로 투명도를 매기고(`key_flat_bg`), 반투명 자리는 색을
# 되살려 빛번짐이 어느 바탕 위에서나 같은 색으로 보이게 한다
CELL_FLAT_BG: set[str] = {"gi/sp", "gi/sp-south", "gi/sp-north"}
FLAT_BG_LO, FLAT_BG_HI = 14.0, 70.0
"""바탕색과의 RGB 거리가 `LO` 이하면 투명, `HI` 이상이면 불투명, 사이는 선형 — 빛번짐 · 검은 윤곽선이 반투명으로 남는다."""

# **검은 바탕 JPG로 온 아이콘 묶음** (2026-10-09) — `key_black()`이 밝기로 알파를 매긴다.
# 판때기(`FRAME_BLACK_BG`)처럼 「가장자리에서 이어진 검정」만 걷으면 안 된다: 모래시계 기둥 사이처럼 **갇힌 검정**이 남고,
# 명상 아이콘의 **빛번짐**은 검정으로 녹아들어 경계를 그으면 둥근 판이 생긴다. 윤곽선(≈50)은 바탕(0~10)보다 확실히 밝다.
GRID_BLACK_BG: set[str] = {"battle_command_button", "battle_myturn"}

# **바탕이 그러데이션인 JPG 묶음** (2026-10-09) — `magic_skill_pos`는 위가 검정 · 아래가 흰색으로 번지는 바탕에 왔다.
# 밝기로 가르면 아래 줄의 흰 바탕이 남는다. 바탕은 **완만하게** 변하고 엠블럼 테는 **뚜렷한 윤곽**이라 `key_edge()`가 윤곽선 세기로 가른다
GRID_EDGE_BG: set[str] = {"magic_skill_pos", "magic_skill_neg"}
KEY_BLACK_LO, KEY_BLACK_HI = 12, 40
"""RGB 최댓값이 `LO` 이하면 투명, `HI` 이상이면 불투명, 사이는 선형 — 빛번짐이 반투명으로 남는다."""

# **흰 바탕 JPG로 온 아이콘**(2026-10-15) — `knock_out_white`로 바탕을 걷는다. `.png`가 있으면 그쪽이 이긴다
ICON_WHITE_BG: set[str] = {"전투-항복", "전투-준비"}
WHITE_BG_LEVEL = 245
"""RGB 최솟값이 이 이상이면 「바탕일 수 있다」. 깃발 천 · 뿔의 밝은 곳은 이보다 어둡거나 아주 작은 점이다."""
WHITE_HOLE_MIN = 200
"""가장자리와 안 이어진 흰 덩어리라도 이보다 크면 바탕이다 — 깃대와 천 사이 · 뿔피리 끈 고리 안."""

# **검은 바탕 JPG로 온 아이콘**(2026-10-21, 메인 머리의 우편함 · 사용안내) — `knock_out_black_icon`으로 걷는다.
# 밝기로 걷는 `key_black`을 안 쓰는 까닭: 그림의 짙은 윤곽선이 바탕에 닿아 있어 윤곽까지 반투명이 된다.
# 바탕은 실측 RGB 최댓값 7 이하(2048² 두 장)이고 윤곽은 그보다 밝다 — **가장자리에서 이어진** 순흑만 걷는다
# ★ 판때기의 `knock_out_black` · `BLACK_BG_LEVEL`(28)과 이름이 같아 그것을 덮어썼었다(2026-10-24에 갈랐다) —
# 그동안 `--force`가 액자 단계에서 죽었고, 판때기는 28 대신 10으로 걷히고 있었다.
ICON_BLACK_BG: set[str] = {"mail", "info"}
ICON_BLACK_LEVEL = 10
"""RGB 최댓값이 이 이하이고 가장자리와 이어졌으면 바탕이다."""


# **환경설정의 소리 과녁**(2026-10-23) — 원본 stem → (`public/ui/volume/` 이름, 긴 변 px). 아이콘(128² 정사각)이 아니라 **제 비율 그대로**
# 바짝 자른다: 활과 과녁의 자리를 화면이 그림 비율로 잡는다. 1~4는 흰 바탕 PNG(알파가 전부 255)라 `knock_out_white`로 걷고,
# 5(화살 박힌 과녁)는 이미 투명이다. 화면은 `screens/VolumeRange.tsx`
VOLUME_ART: dict[str, tuple[str, int]] = {
    "volume_1": ("bow", 360), "volume_2": ("bow-shot", 360), "volume_3": ("arrow", 360),
    "volume_4": ("target", 360), "volume_5": ("target-hit", 900),
}

# 원본 stem → 아이콘 id. `_justicon`처럼 남은 접미사도 여기서 흡수한다.
ICON_CHAPTERS = ("stat", "record", "outcome", "officer", "city", "facility", "shop", "seal", "control", "mark")
"""아이콘 의뢰서의 장(§2~§11)과 1:1인 폴더 — `assets/icons/ui/{장}/` → `public/icons/{장}/`."""

TUTORIAL_ICON_SRC = ROOT / "assets" / "icons" / "new"
TUTORIAL_ICONS: dict[str, str] = {
    # 튜토리얼 목록 — 전투 기초 「고유기술」의 얼굴 (2026-11-11 기획자, 새로 그린 그림) → `public/icons/tutorial/unique.png`
    "튜토리얼_고유기술": "unique",
    # 다음 목표 표의 바탕 — 붉은 투구 메달 (2026-11-11 기획자, 순서 판의 검에서 바꿨다) → `public/icons/tutorial/next.png`
    "튜토리얼_다음": "next",
}
"""`assets/icons/new/`에 온 튜토리얼 아이콘 — 원본 이름(한글) → 출력 이름. 나머지는 이미 굽는 그림을 그대로 쓴다(`gameIcon.ts`의 `tut-*`)."""

# 장수 레벨 배지 (2026-11-18 기획자) — 한 장에 5 × 2, Lv1 ~ Lv10. 검은 바탕 RGB로 왔다(가장자리에 이어진 순흑만 걷는다).
# 배지마다 떨어진 덩어리라 등분하지 않고 **알파의 덩어리**로 자른다 — 위 줄 · 아래 줄의 배지 높이가 조금씩 달라
# 등분하면 옆 배지의 장식이 딸려 온다(「띠로 이어 그린 그림은 등분해 자르지 않는다」). 제 비율 그대로(세로가 길다) 높이 `LEVEL_BADGE_H`로.
# → `public/icons/level/lv-{1..10}.png`, 화면은 `screens/LevelBadge.tsx`
LEVEL_BADGE_SRC = TUTORIAL_ICON_SRC / "장수 레벨.png"
LEVEL_BADGE_COUNT = 10
LEVEL_BADGE_H = 120
# 장수 배지는 **가로 폭**을 맞춘다 (2026-12-04 기획자 — 「Lv3이 Lv1보다 작아 보인다」 · 「날씬한 것 · 뚱뚱한 것이 있다」).
# Lv2부터 위에 보석, Lv5부터 아래에 뾰족한 끝이 붙어, 그림 높이를 120px로 맞추면 레벨이 높을수록 몸통이 작고 폭이 좁아졌다(98 → 80px).
# 몸통 높이를 맞춰 봤더니 원본 몸통의 가로세로 비가 장마다 달라 폭이 90~98px로 갈렸다 — 그래서 폭을 맞춘다(몸통 폭 = 그림 폭).
# 폭은 옛 Lv1의 폭(98px). 캔버스 높이는 열 장이 같고(가장 높은 Lv9에 맞춰 150px) 몸통(`badge_body_rows`)의 세로 가운데가 캔버스
# 가운데에 오게 위아래를 투명하게 채운다 — 화면은 높이로 그려도 폭이 같고, 줄 간격은 가장 높은 장에 맞춰진다.
# 옛 120px 높이 그림에서 바꾸며 화면의 배지 높이를 150 / 120 = 1.25배로 올렸다(`style.css`의 `.lv-badge` 규칙들 · `.city-badge > img`). 건물 배지(bld-*)는 옛 법(전체 높이 120) 그대로.
LEVEL_BADGE_W = 98
# 도시 Lv11(황궁) 배지 (2026-12-18 기획자) — 장수 레벨은 10까지라 열 장 판에 없다. 한 장으로 와서 같은 법(폭 98px · 몸통 가운데)으로 자르고
# 캔버스 높이를 열 장과 같게 위아래로 채운다 → `public/icons/level/lv-11.png`. 쓰는 곳은 도시 레벨 배지뿐(`CityLevelBadge`)
LEVEL11_BADGE_SRC = TUTORIAL_ICON_SRC / "레벨 11.png"

# 건물 레벨 배지 (2026-11-19 기획자) — 한 장에 5 × 1, Lv1 ~ Lv5(건물 최대 레벨). 장수 레벨 배지와 같은 법으로 자른다
# → `public/icons/level/bld-{1..5}.png`, 화면은 `screens/LevelBadge.tsx`의 `BuildingLevelBadge`
BUILDING_LEVEL_SRC = TUTORIAL_ICON_SRC / "건물 레벨.png"
BUILDING_LEVEL_COUNT = 5

# 고유기술 팝업 판 (2026-11-19 기획자) — 등급마다 한 장(S·E 자주 금룡 · A 진홍 은룡 · B 남색 구리룡), 887×1774(1 : 2).
# 화면이 **비율 그대로 통째로** 깐다(`style.css`의 `.modal.ofc-skill-modal`). 불투명 RGB라 JPG로, 크기는 그대로.
# 예전 두 장(`ui/panel_skill_a_b` · `panel_skill_s_e` → `panel-skill-{ab,se}.png`, 9분할 · 960×1432)을 갈음했다.
SKILL_PANELS: dict[str, str] = {
    "고유스킬_S_E": "panel-skill-se.jpg",
    "고유스킬_A": "panel-skill-a.jpg",
    "고유스킬_B": "panel-skill-b.jpg",
}


# 장수 상세의 고유기술 배너 테두리 (2026-11-27 기획자) — 고유기술 팝업 판과 같은 등급 셋(`skillPanelGroup` — S·E / A / B).
# 가운데가 뚫린 RGBA라 PNG, 폭만 줄인다. 배너는 그 구멍에 맞춰 앉는다(`style.css`의 `.ofcard-skillframe` — 구멍 자리를 잰 값)
SKILL_FRAMES: dict[str, str] = {
    "고유스킬_S_E_프레임": "skill-frame-se.png",
    "고유스킬_A_프레임": "skill-frame-a.png",
    "고유스킬_B_프레임": "skill-frame-b.png",
}
SKILL_FRAME_WIDTH = 1100


ICONS: dict[str, str] = {
    "button_settings": "settings",
    "button_backarrow": "back",
    "button_close": "close",
    "button_confirm": "confirm",
    "button_sword-cross": "battle",
    "button_scroll_justicon": "records",
    # 랭킹 3화면·장수 카드 화풍 확장(2026-08-27) — `style.css`의 「랭킹 3화면 ·
    # 장수 카드 화풍 확장」절이 이 여덟(위 둘 + 이 여섯)을 배선한다.
    "medal_gold": "medal-gold",
    "medal_silver": "medal-silver",
    "medal_bronze": "medal-bronze",
    # 원본이 `seal_mine.png` → `seal_mine2.png`로 이름이 바뀌었다(2026-08-27,
    # 사용자가 "파일명이 헷갈릴 수 있다"며 새 이름으로 다시 올렸다) — 출력
    # id(`seal-mine`)는 그대로 둔다, `style.css`가 그 이름을 참조한다.
    "seal_mine2": "seal-mine",
    "tab_city": "tab-city",
    "tab_squad": "tab-squad",
    "tab_officer": "tab-officer",
    "icon_search": "search",
    # 도적떼 알림 단추 셋의 왼쪽 그림(2026-10-15) — [지금 전투]는 위의 `battle`(쌍칼)을 함께 쓴다
    "전투-항복": "raid-surrender",
    "전투-준비": "raid-prepare",
    # 메인 머리의 기어 왼쪽 두 단추(2026-10-21) — 우편함(죽간 서신) · 사용안내(펼친 책). 검은 바탕 JPG
    "mail": "mail",
    "info": "info",
    # 로딩 원반 — **한 장짜리**다(2026-09-11 지정). 예전 `loading_spin`은 6프레임
    # 스프라이트였는데, 프레임을 되감는 대신 **병기 후광과 같은 방식**으로 한
    # 장을 돌린다(`.busy-spin`의 `18s steps(180)` = 0.1초에 2도). 그래서
    # `SPRITES`가 아니라 여기다. 옛 6프레임(`loading-spin.png`)은 안 쓰지만
    # 배선은 남겨 둔다 — 되돌리기 쉽게.
    "loading_spin2": "loading-spin2",
    # 장수 카드의 삼능력 줄(무력·지력·통솔) — 번역마다 낱말 길이가 달라 줄바꿈이
    # 들쭉날쭉하던 것을 언어 중립적인 아이콘으로 바꾼다(2026-08-27 열일곱 번째
    # 지정). 검은 배경이 박혀 있던 첫 시도를 알파 있는 금테 프레임과 합성해
    # 고쳤었는데(`stat_might.png` 등, `stat_frame_raw` 합성본), **테두리가
    # 그림 자리를 너무 먹어 물체가 작아 보인다**는 열여덟 번째 피드백으로
    # 프레임 없이 원본(`_raw`)을 그대로 쓴다 — 정사각 캔버스 안에서 물체가
    # 차지하는 비율이 더 크다. 프레임 합성본(`stat_might.png` 등)은 이제 이
    # 매핑에서 안 쓰지만 자산 폴더에는 남아 있다(다시 필요해지면 되돌리기 쉽게).
    "stat_might_raw": "stat-might",
    "stat_intellect_raw": "stat-intellect",
    "stat_leadership_raw": "stat-leadership",
}

# 안내 내관(2026-10-22, pptx 113~116쪽) — 도시 레벨 둘씩 한 사람이다(`meta/guide.ts`의 `stewardTier`).
# 원본은 `assets/icons/ui/`가 아니라 **`assets/Backgrounds/`**에 있다(기획자가 둔 자리). 알파가 있는 PNG라
# `build_backgrounds.py`(JPG로 굽는다)로 보내면 바탕이 검게 칠해진다 — 그래서 여기서 그대로 옮긴다.
STEWARD_SRC = ROOT / "assets" / "Backgrounds"
STEWARDS: dict[str, str] = {
    "Lv1-2": "steward-1.png",
    "Lv3-4": "steward-2.png",
    "Lv5-6": "steward-3.png",
    "Lv7-8": "steward-4.png",
    "Lv9-10": "steward-5.png",
}
# 내관 대신 서는 인물(2026-11-13 기획자) — 원본은 1054×1492로 크게 왔고 비율이 내관(390×552)과 같아 그 크기로 줄인다.
# 원본 이름은 2026-11-13 저녁에 한글로 바뀌었다(에셋 폴더를 잃고 다시 받으며). 투명 없이 **검은 바탕 RGB**로 왔다 — `knock_out_black_figure()`가 걷는다(투명 PNG로 다시 오면 저절로 빠진다).
# 어느 안내를 누가 하는지는 `client/src/screens/guideScript.ts`의 `guideSpeaker`(갈래마다 — `CHAPTER_SPEAKER`).
GUIDE_FIGURES: dict[str, str] = {
    "병영Lv1-2": "guide-army-1.png",
    "병영Lv3-4": "guide-army-2.png",
    "병영Lv5-6": "guide-army-3.png",
    "병영Lv7-8": "guide-army-4.png",
    "병영Lv9-10": "guide-army-5.png",
    "태학": "guide-school.png",
    "농지": "guide-farm.png",
    "약방": "guide-doctor.png",
    "대장간": "guide-blacksmith.png",
}
GUIDE_FIGURE_SIZE = (390, 552)

# 배경 원본은 확장자가 오갈 수 있어(png→jpg로 다시 받는 식) 둘 다 찾아본다.
BACKGROUND_CANDIDATES = ["create_city.png", "create_city.jpg"]


def load(path: Path) -> np.ndarray:
    with Image.open(path) as im:
        return np.array(im.convert("RGBA"))


# **테를 갈아 끼우는 엠블럼** (2026-11-23 기획자) — 생성 AI가 청동 테까지 그려 온 메달에서 **안쪽 그림만** 둥글게 오려,
# 기존 상태 엠블럼(`REFRAME_RIM`, `magic_skill_pos`에서 구운 것)의 금빛 테 · 보석 밑에 넣는다. 테 밖으로 튀어 나간 것(일기토의 칼끝 불꽃)은
# 오리면서 떨어지고 금테가 덮는다. 원본 stem → 출력 id. 원본 이름은 「일기토 효과」 · 「설전 효과」(assets/icons/new에서 옮김)
REFRAMED_EMBLEMS: dict[str, str] = {"emblem_duel_boon": "emblems/duelBoon", "emblem_debate_boon": "emblems/debateBoon"}
REFRAME_RIM = "emblems/illusionAlways"
"""테를 빌려 올 엠블럼 — `magic_skill_pos`의 열넷은 테 자리가 같다(안쪽 원 중심 (64, 64.5) · 반지름 48.5, 128² 기준)."""
REFRAME_CENTER, REFRAME_INNER = (64.0, 64.5), 48.5
REFRAME_GEM = ((64.0, 114.0), 11.5)
"""아래 보석 자리 — 마름모 `|x−64| + |y−114| ≤ 11.5`. 안쪽 원과 겹치므로 따로 지킨다."""
REFRAME_CUT = 0.77
"""원본의 안쪽 그림 반지름 = 바깥 테 반지름 × 이 값. 두 장 다 안쪽 가장자리가 0.78쯤 — 조금 안으로 잘라 옛 청동 테의 안쪽 턱을 안 들인다."""


def fit_medallion(rgb: np.ndarray) -> tuple[float, float, float]:
    """검은 바탕 위 둥근 메달의 바깥 테 원(중심 x, y, 반지름). 각도마다 가장 먼 밝은 점을 모아 원을 맞추고,
    어긋난 점(테 밖으로 튄 불꽃)을 덜어 가며 다시 맞춘다."""
    m = rgb.max(axis=2) > 40
    ys, xs = np.nonzero(m)
    c0 = ((xs.min() + xs.max()) / 2, (ys.min() + ys.max()) / 2)
    reach = int(max(rgb.shape[:2]))
    pts = []
    for t in np.radians(np.arange(0, 360, 1)):
        rs = np.arange(0, reach)
        px = (c0[0] + rs * np.cos(t)).astype(int)
        py = (c0[1] + rs * np.sin(t)).astype(int)
        ok = (px >= 0) & (px < rgb.shape[1]) & (py >= 0) & (py < rgb.shape[0])
        hit = np.nonzero(m[py[ok], px[ok]])[0]
        if len(hit):
            i = hit.max()
            pts.append((px[ok][i], py[ok][i]))
    p = np.array(pts, float)
    a = np.c_[2 * p[:, 0], 2 * p[:, 1], np.ones(len(p))]
    b = (p ** 2).sum(axis=1)
    keep = np.ones(len(p), bool)
    for _ in range(6):
        c = np.linalg.lstsq(a[keep], b[keep], rcond=None)[0]
        cx, cy = c[0], c[1]
        r = float(np.sqrt(c[2] + cx * cx + cy * cy))
        res = np.abs(np.hypot(p[:, 0] - cx, p[:, 1] - cy) - r)
        keep = res <= np.percentile(res, 75)
    return float(cx), float(cy), r


def reframe_emblem(src: Path, rim_path: Path) -> Image.Image:
    """`REFRAMED_EMBLEMS` 참조 — 원본의 안쪽 원을 테 자리의 안쪽 원에 맞춰 줄이고, 그 위에 빌린 테 · 보석을 얹는다."""
    rgb = np.asarray(Image.open(src).convert("RGB"))
    cx, cy, r_out = fit_medallion(rgb)
    r_in = r_out * REFRAME_CUT
    rim = Image.open(rim_path).convert("RGBA")
    size = rim.size[0]
    (tx, ty), tr = REFRAME_CENTER, REFRAME_INNER
    art_r = tr + 1.5                     # 테의 안쪽 검은 선 밑까지 깔아 틈이 안 보이게
    scale = r_in / art_r
    box = (cx - tx * scale, cy - ty * scale, cx + (size - tx) * scale, cy + (size - ty) * scale)
    art = Image.open(src).convert("RGBA").resize((size, size), Image.LANCZOS, box=box)
    yy, xx = np.indices((size, size)).astype(np.float32) + 0.5
    dist = np.hypot(xx - tx, yy - ty)
    a = np.asarray(art).copy()
    a[:, :, 3] = (np.clip(art_r + 0.5 - dist, 0, 1) * 255).astype(np.uint8)
    # 테 층 — 안쪽 원 밖 + 보석 마름모만 남긴다
    (gx, gy), gr = REFRAME_GEM
    # 안쪽 원 가장자리 한 줄(48.5 ~ 49.3)은 빌린 엠블럼의 안쪽 그림 색(보라)이 묻어 있다 — 새 그림이 덮게 테를 그 바깥부터 쓴다
    keep = (dist >= tr + 0.8) | (np.abs(xx - gx) + np.abs(yy - gy) <= gr)
    rim_a = np.asarray(rim).copy()
    rim_a[~keep, 3] = 0
    out = Image.fromarray(a, "RGBA")
    out.alpha_composite(Image.fromarray(rim_a, "RGBA"))
    return out


def bbox(alpha: np.ndarray) -> tuple[int, int, int, int]:
    """`(top, left, bottom, right)` — 알파가 있는 최소 사각형. 끝은 배타적이다."""
    rows = np.where(alpha.max(axis=1) > ALPHA_FLOOR)[0]
    cols = np.where(alpha.max(axis=0) > ALPHA_FLOOR)[0]
    if rows.size == 0 or cols.size == 0:
        return 0, 0, alpha.shape[0], alpha.shape[1]
    return int(rows[0]), int(cols[0]), int(rows[-1]) + 1, int(cols[-1]) + 1


def square(rgba: np.ndarray, box: tuple[int, int, int, int]) -> Image.Image:
    """경계상자로 자르고 가운데 정렬한 정사각형으로 채운다(`build_market.py`와 같다)."""
    top, left, bottom, right = box
    crop = rgba[top:bottom, left:right]
    h, w = crop.shape[:2]
    side = max(h, w)
    canvas = np.zeros((side, side, 4), dtype=np.uint8)
    y = (side - h) // 2
    x = (side - w) // 2
    canvas[y:y + h, x:x + w] = crop
    return Image.fromarray(canvas, "RGBA")


def resize_alpha(im: Image.Image, size: tuple[int, int]) -> Image.Image:
    """`RGBa`(프리멀티플라이)를 거쳐 반투명 가장자리에 검은 테가 안 생기게 줄인다."""
    if im.width <= size[0] and im.height <= size[1]:
        return im
    return im.convert("RGBa").resize(size, Image.LANCZOS).convert("RGBA")


def fit_resize(im: Image.Image, max_width: int) -> Image.Image:
    """비율을 유지한 채 폭만 줄인다. 키우지는 않는다."""
    if im.width <= max_width:
        return im
    ratio = max_width / im.width
    return im.resize((max_width, round(im.height * ratio)), Image.LANCZOS)


def opaque(path: Path) -> bool:
    """투명한 픽셀이 하나도 없는가 — `.png`로 왔어도 검은 바탕이 칠해져 있으면 JPG처럼 걷는다
    (2026-10-19 `slot-first.png`: 확장자만 PNG였다). 투명 PNG로 다시 오면 저절로 빠진다."""
    im = Image.open(path)
    return im.mode != "RGBA" or im.getchannel("A").getextrema()[0] == 255


def knock_out_black(rgba: np.ndarray, hollow: bool = False) -> np.ndarray:
    """캔버스 가장자리에 닿은 어두운 덩어리를 투명하게 만든다 — `FRAME_BLACK_BG` 참조.

    경계는 1px 번지게(알파 반) 해서 계단이 안 보이게 한다. 판 안쪽의 어두운 곳은
    가장자리와 이어져 있지 않으면 그대로 남는다.

    `hollow`면 **가운데 구멍**도 걷는다(`FRAME_HOLLOW`) — 가장자리에 안 닿은 어두운 덩어리 중 가운데 점을 품은 것.
    바깥과 같은 이유로 테 안쪽 홈이 붙어 나오지 않게, 덩어리를 **열어서**(opening) 가는 돌기를 떼고 가운데에 이어진 것만 쓴다."""
    from scipy import ndimage  # `remove_char_background.py`와 같은 의존 — 이 그림에서만 부른다

    dark = rgba[:, :, :3].max(axis=2) < BLACK_BG_LEVEL
    labels, _ = ndimage.label(dark)
    edge = np.unique(np.concatenate([labels[0], labels[-1], labels[:, 0], labels[:, -1]]))
    reach = np.isin(labels, edge[edge > 0])
    # ★ 테 안쪽의 검은 홈(테와 판 사이)이 몇 px 틈으로 바깥과 이어져 있어, 이어진 검정을 다 걷으면 판 안에
    # 줄이 뚫린다(2026-10-08 첫 굽기). 판 쪽을 **닫고 구멍을 메워** 바깥 윤곽을 만든 뒤 그 밖만 걷는다.
    gap = max(4, round(min(dark.shape) * 0.006))
    shape = ndimage.binary_fill_holes(ndimage.binary_closing(~reach, iterations=gap))
    bg = reach & ~shape
    if hollow:
        # 가운데 검정은 테의 틈으로 바깥과 이어져 `reach`에 들기도 한다 — 그러면 위의 윤곽 메우기가 판으로 되메운다.
        # 그래서 「바깥이 아닌」이 아니라 **윤곽 안쪽의 어두운 것**에서 찾는다
        inner = dark & shape
        core = ndimage.binary_opening(inner, iterations=gap)
        lab, _ = ndimage.label(core)
        mid = lab[lab.shape[0] // 2, lab.shape[1] // 2]
        if mid > 0:
            bg = bg | (lab == mid)
    out = rgba.copy()
    out[bg, 3] = 0
    rim = ndimage.binary_dilation(bg) & ~bg
    out[rim, 3] = 128
    return out


def knock_out_black_figure(rgba: np.ndarray) -> np.ndarray:
    """사람 그림의 검은 바탕을 걷는다(2026-11-13, 내관 대신 서는 인물 — `GUIDE_FIGURES`). 순흑(`ICON_BLACK_LEVEL`)만 바탕 후보로 보고
    가장자리에 이어진 것만 걷되, 옷 안쪽 그림자가 **가는 틈으로 바깥과 이어져** 뚫리지 않게 몸을 닫고 메운 윤곽 밖만 걷는다
    (`knock_out_black`과 같은 꾀 — `knock_out_black_icon`으로는 병사 팔 옆 · 학사 옷자락 · 대장장이 앞치마 밑이 뚫렸다).
    몸은 그림 아래 끝에 닿아 있어 닫기가 바닥에서 떨어지지 않게 아래로 덧대고 닫는다."""
    from scipy import ndimage

    gap = 8
    dark = rgba[:, :, :3].max(axis=2) <= ICON_BLACK_LEVEL
    labels, _ = ndimage.label(dark)
    edge = np.unique(np.concatenate([labels[0], labels[-1], labels[:, 0], labels[:, -1]]))
    reach = np.isin(labels, edge[edge > 0])
    body = np.pad(~reach, ((0, gap * 2), (0, 0)), mode="edge")
    shape = ndimage.binary_fill_holes(ndimage.binary_closing(body, iterations=gap))[: reach.shape[0]]
    bg = reach & ~shape
    out = rgba.copy()
    out[bg, 3] = 0
    rim = ndimage.binary_dilation(bg) & ~bg
    out[rim, 3] = 128
    return out


def knock_out_white(rgba: np.ndarray) -> np.ndarray:
    """흰 바탕을 걷는다 — `ICON_WHITE_BG` 참조. 가장자리에 닿은 흰 덩어리와 **갇힌 큰 흰 덩어리**(`WHITE_HOLE_MIN`)를 걷고
    경계는 1px 반투명으로 번진다. 그림에는 검은 윤곽선이 둘러 있어 천 안의 밝은 곳까지 번지지 않는다."""
    from scipy import ndimage

    light = rgba[:, :, :3].min(axis=2) >= WHITE_BG_LEVEL
    labels, n = ndimage.label(light)
    edge = np.unique(np.concatenate([labels[0], labels[-1], labels[:, 0], labels[:, -1]]))
    sizes = ndimage.sum(light, labels, range(1, n + 1))
    big = np.flatnonzero(sizes >= WHITE_HOLE_MIN) + 1
    bg = np.isin(labels, np.union1d(edge[edge > 0], big))
    out = rgba.copy()
    out[bg, 3] = 0
    rim = ndimage.binary_dilation(bg) & ~bg
    out[rim, 3] = 128
    return out


def knock_out_black_icon(rgba: np.ndarray) -> np.ndarray:
    """검은 바탕을 걷는다 — `ICON_BLACK_BG` 참조. 가장자리에 닿은 순흑 덩어리만 걷고 경계는 1px 반투명으로 번진다
    (`knock_out_white`의 거울). 그림 안의 검은 곳(책 그림의 먹선)은 바탕과 안 이어져 남는다."""
    from scipy import ndimage

    dark = rgba[:, :, :3].max(axis=2) <= ICON_BLACK_LEVEL
    labels, _ = ndimage.label(dark)
    edge = np.unique(np.concatenate([labels[0], labels[-1], labels[:, 0], labels[:, -1]]))
    bg = np.isin(labels, edge[edge > 0])
    out = rgba.copy()
    out[bg, 3] = 0
    rim = ndimage.binary_dilation(bg) & ~bg
    out[rim, 3] = 128
    return out


def key_black(rgba: np.ndarray) -> np.ndarray:
    """검은 바탕을 밝기로 걷는다 — `GRID_BLACK_BG` 참조. 반투명 자리는 색을 펴(unpremultiply) 검게 탁해지지 않게 한다."""
    m = rgba[:, :, :3].max(axis=2).astype(np.float32)
    a = np.clip((m - KEY_BLACK_LO) / (KEY_BLACK_HI - KEY_BLACK_LO), 0, 1)
    out = rgba.copy()
    soft = (a > 0) & (a < 1)
    rgb = rgba[:, :, :3].astype(np.float32)
    scale = np.where(soft, np.minimum(1 / np.maximum(a, 1e-3), 255 / np.maximum(m, 1)), 1)
    out[:, :, :3] = np.clip(rgb * scale[:, :, None], 0, 255).astype(np.uint8)
    out[:, :, 3] = (a * 255).astype(np.uint8)
    return out


def unmix_on_black(rgba: np.ndarray) -> np.ndarray:
    """검은 바탕 위의 **한 가지 색** 획에서 바탕을 걷는다 — 픽셀 = 알파 × 획 색으로 보고 알파를 푼다.

    `key_black`(밝기)으로 걷으면 쪽빛 · 자주처럼 어두운 획은 속까지 반투명이 된다. 획 색(속의 중앙값)에 대어 재면
    어두운 색도 속은 불투명하고, 갈필 사이의 검정만 빠진다."""
    rgb = rgba[:, :, :3].astype(np.float32)
    m = rgb.max(axis=2)
    core = rgb[m > np.percentile(m[m > 40], 50)] if (m > 40).any() else rgb.reshape(-1, 3)
    c = np.median(core, axis=0)
    a = np.clip((rgb @ c) / max(float(c @ c), 1.0), 0, 1)
    a = np.clip((a - 0.08) / 0.72, 0, 1)
    out = np.zeros_like(rgba)
    safe = np.maximum(a, 1e-3)[:, :, None]
    out[:, :, :3] = np.clip(np.where(a[:, :, None] > 0, rgb / np.maximum(safe, 0.6), 0), 0, 255).astype(np.uint8)
    out[:, :, 3] = (a * 255).astype(np.uint8)
    return out


def tint_on_white(rgba: np.ndarray, color: str) -> np.ndarray:
    """흰 바탕의 검은 먹 획을 `color`로 물들인다 — 알파 = 먹의 진하기, 색은 진할수록 조금 어둡게(먹의 결을 남긴다)."""
    rgb = rgba[:, :, :3].astype(np.float32)
    d = 1 - rgb.min(axis=2) / 255
    a = np.clip((d - 0.10) / 0.70, 0, 1)
    base = np.array([int(color[i:i + 2], 16) for i in (1, 3, 5)], dtype=np.float32)
    shade = (1.12 - 0.24 * np.clip(d, 0, 1))[:, :, None]
    out = np.zeros_like(rgba)
    out[:, :, :3] = np.clip(base * shade, 0, 255).astype(np.uint8)
    out[:, :, 3] = (a * 255).astype(np.uint8)
    return out


def build_era_stroke(rgba: np.ndarray) -> Image.Image:
    top, left, bottom, right = bbox(rgba[:, :, 3])
    im = Image.fromarray(rgba[top:bottom, left:right], "RGBA")
    return resize_alpha(im, (ERA_STROKE_WIDTH, round(im.height * ERA_STROKE_WIDTH / im.width)))


def build_frame(path: Path, trim: bool = True, crop_from: Path | None = None,
                black_bg: bool = False, hollow: bool = False, key: bool = False,
                max_width: int = 0) -> Image.Image:
    """경계상자로 트리밍하고(9분할은 CSS가 한다) 폭 상한에 맞춰 줄인다.

    `trim=False`면 자르지 않고 원본 캔버스 그대로 쓴다 — `FRAME_NO_TRIM` 참조.
    `crop_from`이 있으면 **그 그림의** 경계상자로 자른다 — `FRAME_CROP_LIKE` 참조."""
    rgba = load(path)
    if black_bg:
        rgba = key_black(rgba) if key else knock_out_black(rgba, hollow=hollow)
    if trim:
        ref = load(crop_from) if crop_from is not None else rgba
        top, left, bottom, right = bbox(ref[:, :, 3])
        rgba = rgba[top:bottom, left:right]
    im = Image.fromarray(rgba, "RGBA")
    cap = max_width or FRAME_MAX_WIDTH
    return resize_alpha(im, (min(im.width, cap), round(im.height * min(1, cap / im.width))))


def build_icon(path: Path, white_bg: bool = False, black_bg: bool = False) -> Image.Image:
    rgba = load(path)
    if white_bg:
        rgba = knock_out_white(rgba)
    if black_bg:
        rgba = knock_out_black_icon(rgba)
    return resize_alpha(square(rgba, bbox(rgba[:, :, 3])), (ICON_SIZE, ICON_SIZE))


def build_sprite(path: Path, frames: int) -> Image.Image:
    """가로로 나란한 `frames`장을 **같은 상자**로 잘라 정사각 프레임을 잇는다.

    프레임마다 따로 경계상자를 잡으면(=`build_icon`을 프레임별로 부르면) 잘리는
    여백이 미세하게 달라져 재생 중 그림이 흔들린다 — 그래서 상자는 프레임들의
    합집합 하나만 쓴다."""
    rgba = load(path)
    h, w = rgba.shape[:2]
    fw = w // frames
    cols = [rgba[:, i * fw:(i + 1) * fw] for i in range(frames)]
    boxes = [bbox(c[:, :, 3]) for c in cols]
    top = min(b[0] for b in boxes)
    left = min(b[1] for b in boxes)
    bottom = max(b[2] for b in boxes)
    right = max(b[3] for b in boxes)
    ch, cw = bottom - top, right - left
    side = max(ch, cw)
    # ★ **원본보다 키우지 않는다** (2026-09-04). `resize_alpha()`는 줄이기만 하므로,
    # 원본 프레임이 `ICON_SIZE`보다 작으면 그림은 그대로인 채 128칸의 **왼쪽 위
    # 구석**에 붙는다 — 로딩 스프라이트(원본 한 칸 56px)가 실제로 그랬다. 재생하면
    # 그림이 칸 귀퉁이에서만 깜빡이고, **CSS는 아무 오류도 안 낸다.**
    # 칸을 그림 크기에 맞춘다 — 없는 화소를 지어내는 것보다 낫다.
    cell = min(ICON_SIZE, side)
    sheet = Image.new("RGBA", (cell * frames, cell), (0, 0, 0, 0))
    for i, col in enumerate(cols):
        crop = col[top:bottom, left:right]
        canvas = np.zeros((side, side, 4), dtype=np.uint8)
        y, x = (side - ch) // 2, (side - cw) // 2
        canvas[y:y + ch, x:x + cw] = crop
        frame = resize_alpha(Image.fromarray(canvas, "RGBA"), (cell, cell))
        sheet.paste(frame, (i * cell, 0), frame)
    return sheet


def build_strip(path: Path, count: int) -> list[Image.Image]:
    """가로로 늘어놓은 `count`개를 경계 열에서 갈라 **같은 크기의** 정사각 아이콘으로 낸다.

    경계는 등분 자리 ±칸의 1/3 안에서 알파 합이 가장 작은 열이다 — 번짐이 이웃
    칸에 닿아 있어도 가장 옅은 자리에서 자른다. 세로 상자는 모든 칸의 합집합,
    한 변은 가장 큰 칸에 맞춘다(`STRIPS` 머리말 참조)."""
    crops, height = strip_crops(load(path), count)
    return square_cells(crops, max(height, max(c.shape[1] for c in crops)))


def strip_crops(rgba: np.ndarray, count: int) -> tuple[list[np.ndarray], int]:
    """한 줄을 `count`칸으로 가른 조각들과 그 줄의 높이(모든 칸의 합집합 세로 상자)."""
    alpha = rgba[:, :, 3]
    top, left, bottom, right = bbox(alpha)
    col = alpha[top:bottom].astype(np.int64).sum(axis=0)
    cell = (right - left) / count
    cuts = [left]
    for k in range(1, count):
        guess = round(left + k * cell)
        lo, hi = guess - round(cell / 3), guess + round(cell / 3)
        cuts.append(lo + int(col[lo:hi].argmin()))
    cuts.append(right)
    crops = []
    for a, b in zip(cuts, cuts[1:]):
        _, l, _, r = bbox(alpha[top:bottom, a:b])
        crops.append(rgba[top:bottom, a + l:a + r])
    return crops, bottom - top


def square_cells(crops: list[np.ndarray], side: int) -> list[Image.Image]:
    """조각마다 같은 한 변의 정사각 가운데에 앉혀 `ICON_SIZE`로 줄인다."""
    out = []
    for crop in crops:
        h, w = crop.shape[:2]
        canvas = np.zeros((side, side, 4), dtype=np.uint8)
        y, x = (side - h) // 2, (side - w) // 2
        canvas[y:y + h, x:x + w] = crop
        out.append(resize_alpha(Image.fromarray(canvas, "RGBA"), (ICON_SIZE, ICON_SIZE)))
    return out


def key_edge(rgba: np.ndarray) -> np.ndarray:
    """그러데이션 바탕을 걷는다 — `GRID_EDGE_BG` 참조. 흐린 뒤 윤곽선 세기가 약한 곳 중 **캔버스 가장자리에 이어진 것**이 바탕이다.
    엠블럼은 테가 감싸 안쪽이 바탕과 안 이어진다(구멍은 메운다). 윤곽선이 흐림으로 번진 만큼 깎고 1px 부드럽게 둔다."""
    from scipy import ndimage

    rgb = rgba[:, :, :3].astype(np.float32)
    soft = ndimage.gaussian_filter(rgb, sigma=(1.5, 1.5, 0))
    mag = np.max([np.hypot(ndimage.sobel(soft[:, :, c], 0), ndimage.sobel(soft[:, :, c], 1)) for c in range(3)], axis=0)
    flat = mag < 24
    labels, _ = ndimage.label(flat)
    edge = np.unique(np.concatenate([labels[0], labels[-1], labels[:, 0], labels[:, -1]]))
    bg = np.isin(labels, edge[edge > 0])
    fg = ndimage.binary_fill_holes(~bg)
    fg = ndimage.binary_opening(fg, iterations=3)
    fg = ndimage.binary_erosion(fg, iterations=4)
    alpha = np.clip(ndimage.gaussian_filter(fg.astype(np.float32), 0.8) * 255, 0, 255).astype(np.uint8)
    out = rgba.copy()
    out[:, :, 3] = alpha
    return out


def build_grid(path: Path, rows: int, count: int, black_bg: bool = False, edge_bg: bool = False) -> list[list[Image.Image]]:
    """`rows`줄 × `count`칸 묶음. 줄 경계는 등분 자리 ±줄의 1/3 안에서 알파 합이 가장 작은 행이다.
    정사각 한 변은 **모든 줄에 공통** — 윗줄(아군)과 아랫줄(적군)의 같은 기물이 같은 크기로 나와야 한다."""
    rgba = load(path)
    if black_bg:
        rgba = key_black(rgba)
    if edge_bg:
        rgba = key_edge(rgba)
    alpha = rgba[:, :, 3]
    top, _, bottom, _ = bbox(alpha)
    row = alpha.astype(np.int64).sum(axis=1)
    cell = (bottom - top) / rows
    cuts = [top]
    for k in range(1, rows):
        guess = round(top + k * cell)
        lo, hi = guess - round(cell / 3), guess + round(cell / 3)
        cuts.append(lo + int(row[lo:hi].argmin()))
    cuts.append(bottom)
    lines = [strip_crops(rgba[a:b], count) for a, b in zip(cuts, cuts[1:])]
    side = max(max(h, max(c.shape[1] for c in crops)) for crops, h in lines)
    return [square_cells(crops, side) for crops, _ in lines]


def circle_crop(rgba: np.ndarray) -> np.ndarray:
    """그림 가운데의 놋쇠 원 테 바깥을 투명하게 — `CELL_CIRCLE` 참조.
    중심은 그림 경계상자의 가운데, 반지름은 놋쇠(누런 · 채도 있는) 화소 거리의 99.5 백분위(튀는 점 하나에 안 끌려가게)."""
    top, left, bottom, right = bbox(rgba[:, :, 3])
    cy, cx = (top + bottom) / 2, (left + right) / 2
    hsv = np.asarray(Image.fromarray(rgba[:, :, :3]).convert("HSV")).astype(np.float32)
    h, s, v = hsv[:, :, 0] * 360 / 255, hsv[:, :, 1] / 255, hsv[:, :, 2] / 255
    brass = (h > 25) & (h < 60) & (s > 0.3) & (v > 0.35) & (rgba[:, :, 3] > 0)
    yy, xx = np.indices(brass.shape)
    dist = np.hypot(yy - cy, xx - cx)
    r = float(np.percentile(dist[brass], 99.5))
    out = rgba.copy()
    edge = np.clip(r + 0.5 - dist, 0, 1)            # 1px 부드러운 가장자리
    out[:, :, 3] = (out[:, :, 3] * edge).astype(np.uint8)
    return out


def key_flat_bg(rgba: np.ndarray) -> np.ndarray:
    """`CELL_FLAT_BG` 참조 — 테두리 화소의 중앙값을 바탕색으로 보고, 그 색과의 거리로 알파를 매긴 뒤 색을 되섞는다(`F = B + (P − B) / a`)."""
    rgb = rgba[:, :, :3].astype(np.float32)
    border = np.concatenate([rgb[0], rgb[-1], rgb[:, 0], rgb[:, -1]])
    bg = np.median(border, axis=0)
    dist = np.sqrt(((rgb - bg) ** 2).sum(axis=2))
    a = np.clip((dist - FLAT_BG_LO) / (FLAT_BG_HI - FLAT_BG_LO), 0, 1)
    safe = np.maximum(a, 1e-3)[:, :, None]
    fg = np.clip(bg + (rgb - bg) / safe, 0, 255)
    out = np.zeros_like(rgba)
    out[:, :, :3] = fg.astype(np.uint8)
    out[:, :, 3] = (a * 255).astype(np.uint8)
    return out


def build_cells(path: Path, rows: int, cols: int, ids: list[str], groups: list[list[str]]) -> dict[str, Image.Image]:
    """`CELL_SHEETS` 참조 — 등분한 칸을 구분선에서 들여 자르고, 칸마다 `key_edge()`로 바탕을 걷어 정사각에 앉힌다."""
    rgba = load(path)
    h, w = rgba.shape[:2]
    crops: dict[str, np.ndarray] = {}
    for k, icon_id in enumerate(ids):
        if not icon_id:
            continue
        r, c = divmod(k, cols)
        y0, y1 = round(h * r / rows), round(h * (r + 1) / rows)
        x0, x1 = round(w * c / cols), round(w * (c + 1) / cols)
        dy, dx = round((y1 - y0) * CELL_INSET), round((x1 - x0) * CELL_INSET)
        piece = np.ascontiguousarray(rgba[y0 + dy:y1 - dy, x0 + dx:x1 - dx])
        cell = key_flat_bg(piece) if icon_id in CELL_FLAT_BG else key_edge(piece)
        if icon_id in CELL_CIRCLE:
            cell = circle_crop(cell)
        top, left, bottom, right = bbox(cell[:, :, 3])
        crops[icon_id] = cell[top:bottom, left:right]
    ids = [i for i in ids if i]
    side_of = {i: max(crops[i].shape[:2]) for i in ids}
    for group in groups:
        side = max(side_of[i] for i in group)
        for i in group:
            side_of[i] = side
    return {i: square_cells([crops[i]], side_of[i])[0] for i in ids}


# 장수 상세의 그림 · 능력치 판 (2026-11-19 기획자) — 컬렉션 빈 칸(`slot-empty.jpg`, 세로 · 위 종이 · 아래 좁은 띠)을 **오른쪽으로 90도** 돌려
# 왼쪽 띠 : 오른쪽 종이를 4 : 6으로 편다. 테 · 금 귀퉁이 · 가운데 칸막이는 제 폭 그대로 두고 **띠와 종이만 가로로 늘린다**(통째로 늘이면 귀퉁이가 찌그러진다).
# 자르는 자리는 돌린 그림 폭의 비율(굽힌 `slot-empty.png` 492px 폭에서 잰 값 — 귀퉁이 끝 46 · 띠 끝 105 · 칸막이 끝 120 · 오른쪽 귀퉁이 시작 450).
# → `public/ui/slot-card.png`(높이 `SLOT_CARD_H`, 비율 `SLOT_CARD_RATIO`), 화면은 `.ofcard-layout`
SLOT_CARD_SRC = SRC / "slot-empty.jpg"
SLOT_CARD_H = 720
SLOT_CARD_RATIO = 2.75   # 2.2에서 높이 0.8배 (2026-11-19 기획자 — 몽골어 여포의 열전이 판 안에서 내렸다)
SLOT_CARD_CUTS = (46 / 492, 105 / 492, 120 / 492, 450 / 492)


def build_slot_card(path: Path) -> Image.Image:
    base = build_frame(path, black_bg=True, max_width=4000).rotate(-90, expand=True)
    base = resize_alpha(base, (round(base.width * SLOT_CARD_H / base.height), SLOT_CARD_H))
    w = base.width
    a, b, c, d = (round(w * f) for f in SLOT_CARD_CUTS)
    target = round(SLOT_CARD_H * SLOT_CARD_RATIO)
    fixed = a + (c - b) + (w - d)
    divider_mid = target * 0.4                       # 칸막이 한가운데가 판의 40%
    band = round(divider_mid - a - (c - b) / 2)
    paper = target - fixed - band
    out = Image.new("RGBA", (target, SLOT_CARD_H))
    x = 0
    for (x0, x1), width in (((0, a), a), ((a, b), band), ((b, c), c - b), ((c, d), paper), ((d, w), w - d)):
        piece = base.crop((x0, 0, x1, SLOT_CARD_H))
        if piece.width != width:
            piece = piece.resize((width, SLOT_CARD_H), Image.LANCZOS)
        out.paste(piece, (x, 0))
        x += width
    return out


def build_level_badges(path: Path, count: int = LEVEL_BADGE_COUNT, rows: int = 2,
                       width: int | None = None) -> list[Image.Image]:
    """`LEVEL_BADGE_SRC` 참조 — 바탕을 걷고, 큰 알파 덩어리 열 개를 줄(위→아래) · 칸(왼→오른) 차례로 잘라 크기를 맞춘다.
    `width`가 없으면 그림 전체 높이를 `LEVEL_BADGE_H`로(건물 배지), 있으면 폭을 그 값으로(장수 배지)."""
    from scipy import ndimage

    rgba = knock_out_black_icon(load(path))
    solid = ndimage.binary_fill_holes(rgba[:, :, 3] > 0)
    labels, n = ndimage.label(solid)
    sizes = ndimage.sum(solid, labels, range(1, n + 1))
    keep = (np.argsort(sizes)[::-1][:count] + 1).tolist()
    boxes = ndimage.find_objects(labels)
    found = [(boxes[i - 1], i) for i in keep]
    row_h = rgba.shape[0] / rows
    found.sort(key=lambda b: (int(((b[0][0].start + b[0][0].stop) / 2) // row_h), b[0][1].start))
    pieces: list[Image.Image] = []
    for (ys, xs), i in found:
        piece = rgba[ys, xs].copy()
        piece[labels[ys, xs] != i, 3] = 0        # 상자에 걸친 옆 배지 조각은 지운다
        pieces.append(Image.fromarray(piece))
    if width is None:
        return [resize_alpha(im, (round(im.width * LEVEL_BADGE_H / im.height), LEVEL_BADGE_H)) for im in pieces]
    # 폭 맞추기 — 장마다 그림 폭이 `width`가 되게 줄이고(원본보다 키우지 않는다), 몸통의 세로 가운데를 캔버스 가운데에 둔다.
    # 캔버스 높이는 열 장이 같다 — 장식이 가장 멀리 나간 장에 맞춘다. 그래서 화면이 높이로 그려도 폭이 같고,
    # 배지 자리는 언제나 가장 높은 장만큼이다(줄 간격이 레벨마다 흔들리지 않는다).
    scaled: list[tuple[Image.Image, float]] = []
    for im in pieces:
        if im.width < width:
            raise SystemExit(f"레벨 배지: 폭 {im.width}px를 {width}px로 맞추려면 키워야 한다 — LEVEL_BADGE_W를 낮춘다")
        top, bottom = badge_body_rows(np.asarray(im))
        s = width / im.width
        small = resize_alpha(im, (width, round(im.height * s)))
        scaled.append((small, (top + bottom) / 2 * s))
    canvas_h = 2 * math.ceil(max(max(c, im.height - c) for im, c in scaled))
    out: list[Image.Image] = []
    for small, c in scaled:
        canvas = Image.new("RGBA", (width, canvas_h), (0, 0, 0, 0))
        canvas.paste(small, (0, round(canvas_h / 2 - c)))
        out.append(canvas)
    return out


def badge_body_rows(rgba: np.ndarray) -> tuple[int, int]:
    """배지 몸통의 위 · 아래 줄 — 불투명(알파 > 40) 폭이 그 그림 최대 폭의 70% 이상인 줄들. 보석 · 뾰족한 끝은 좁아서 빠진다."""
    widths = (rgba[:, :, 3] > 40).sum(axis=1)
    rows = np.where(widths >= 0.7 * widths.max())[0]
    return int(rows.min()), int(rows.max()) + 1


def find_background() -> Path | None:
    for name in BACKGROUND_CANDIDATES:
        p = SRC / name
        if p.is_file():
            return p
    return None


# 수성 기록 팝업(2026-12-17 기획자, `DefenseModal.tsx`) — 방패 판 · 머리 줄 단추 · 기록이 놓이는 종이
DEFENSE_SHIELD_SRC = TUTORIAL_ICON_SRC / "수성기록 패널.jpeg"
DEFENSE_ICON_SRC = TUTORIAL_ICON_SRC / "수성기록.jpeg"
DEFENSE_PAPER_SRC = SRC / "수성기록 본문.png"
DEFENSE_SHIELD_WIDTH = 1200
CREDITS_ICON_SRC = TUTORIAL_ICON_SRC / "크레딧.jpeg"


def build_defense_shield(path: Path, width: int = 0) -> Image.Image:
    """검은 바탕의 방패를 걷어 윤곽대로 자른다. `width`가 0이면 128² 아이콘."""
    rgba = knock_out_black_figure(load(path))
    top, left, bottom, right = bbox(rgba[:, :, 3])
    if not width:
        return resize_alpha(square(rgba, (top, left, bottom, right)), (ICON_SIZE, ICON_SIZE))
    crop = Image.fromarray(rgba[top:bottom, left:right], "RGBA")
    return resize_alpha(crop, (width, round(crop.height * width / crop.width)))


def build_credits_icon(path: Path) -> Image.Image:
    """검은 바탕의 사진기를 걷어 칸 한가운데에. 윤곽만 걷으면 붉은 끈 고리 안의 바탕이 검게 남아 그 구멍도 비운다."""
    from scipy import ndimage

    src = load(path)
    rgba = knock_out_black_figure(src)
    h, w = rgba.shape[:2]
    holes, _ = ndimage.label(src[:, :, :3].max(axis=2) < 14)
    # 고리는 그림의 오른쪽 — 주름상자 안쪽의 검은 그늘은 그대로 둔다
    ids, counts = np.unique(holes[int(h * .5):int(h * .75), int(w * .8):int(w * .88)], return_counts=True)
    for i, n in zip(ids, counts):
        if i and n > 400:
            rgba[ndimage.binary_dilation(holes == i, iterations=3), 3] = 0
    top, left, bottom, right = bbox(rgba[:, :, 3])
    crop = Image.fromarray(rgba[top:bottom, left:right], "RGBA")
    k = ICON_SIZE / max(crop.size)
    crop = resize_alpha(crop, (round(crop.width * k), round(crop.height * k)))
    out = Image.new("RGBA", (ICON_SIZE, ICON_SIZE))
    out.paste(crop, ((ICON_SIZE - crop.width) // 2, (ICON_SIZE - crop.height) // 2))
    return out


def build_defense_paper(path: Path) -> Image.Image:
    """네 변이 부드럽게 사라지는 종이. 원본의 양옆 말린 띠와 찢긴 위아래를 잘라 내고, 가로로 긴 그림을 세로 판에 쓰려고 돌린다.
    원본이 작아(357px) 세 배로 키운 뒤 흐린다 — 키우지 않고 흐리면 가장자리에 계단이 선다."""
    import cv2

    rgba = load(path)
    holes = (rgba[:, :, 3] < 250).astype(np.uint8)
    rgb = cv2.inpaint(rgba[:, :, :3].copy(), cv2.dilate(holes, np.ones((5, 5), np.uint8)), 5, cv2.INPAINT_TELEA)
    rgb = rgb[10:274, 26:332]
    im = Image.fromarray(rgb, "RGB").rotate(90, expand=True)
    im = im.resize((im.width * 3, im.height * 3), Image.LANCZOS)
    h, w = im.height, im.width
    fade = 0.085 * w
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    dx = np.clip(np.minimum(x, w - 1 - x) / fade, 0, 1)
    dy = np.clip(np.minimum(y, h - 1 - y) / fade, 0, 1)
    a = _smooth(dx) * _smooth(dy)
    return Image.fromarray(np.dstack([np.asarray(im), (a * 255).astype(np.uint8)]), "RGBA")


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser()
    ap.add_argument("--force", action="store_true", help="이미 있는 것도 다시 굽는다")
    ap.add_argument("--sheet", help="눈으로 볼 대조 시트를 이 경로에 쓴다(아이콘류만)")
    args = ap.parse_args()

    if not SRC.is_dir():
        print(f"{SRC} 가 없어 건너뛴다 — 그림 없이도 빌드는 정상이다")
        return 0

    OUT_UI.mkdir(parents=True, exist_ok=True)
    OUT_ICONS.mkdir(parents=True, exist_ok=True)
    OUT_BG.mkdir(parents=True, exist_ok=True)

    made_frames: list[str] = []
    made_icons: list[tuple[str, Image.Image]] = []
    made_bg: str | None = None
    skipped = 0
    missing: list[str] = []

    def up_to_date(dst: Path, src: Path) -> bool:
        return dst.exists() and not args.force and dst.stat().st_mtime >= src.stat().st_mtime

    # ── 필드·버튼 프레임 ──
    for stem, out_name in FRAMES.items():
        src = SRC / f"{stem}.png"
        if not src.exists() and stem in FRAME_BLACK_BG:
            src = SRC / f"{stem}.jpg"
        if not src.exists():
            missing.append(f"{stem}.png")
            continue
        dst = OUT_UI / out_name
        if up_to_date(dst, src):
            skipped += 1
            continue
        like = FRAME_CROP_LIKE.get(stem)
        build_frame(
            src, trim=stem not in FRAME_NO_TRIM,
            crop_from=SRC / f"{like}.png" if like else None,
            black_bg=stem in FRAME_BLACK_BG and (src.suffix == ".jpg" or opaque(src)),
            hollow=stem in FRAME_HOLLOW,
            key=stem in FRAME_KEY_BLACK,
            max_width=FRAME_WIDTH.get(stem, 0),
        ).save(dst)
        made_frames.append(out_name)
    for base_name, out_name in FRAME_TURNED.items():
        base, dst = OUT_UI / base_name, OUT_UI / out_name
        if not base.exists():
            continue
        if up_to_date(dst, base):
            skipped += 1
            continue
        Image.open(base).rotate(-90, expand=True).save(dst)
        made_frames.append(out_name)

    # ── 아이콘 6종 ──
    for stem, icon_id in ICONS.items():
        src = SRC / f"{stem}.png"
        if not src.exists() and (stem in ICON_WHITE_BG or stem in ICON_BLACK_BG):
            src = SRC / f"{stem}.jpg"
        if not src.exists():
            missing.append(f"{stem}.png")
            continue
        dst = OUT_ICONS / f"{icon_id}.png"
        if up_to_date(dst, src):
            skipped += 1
            continue
        im = build_icon(
            src,
            white_bg=stem in ICON_WHITE_BG and src.suffix == ".jpg",
            black_bg=stem in ICON_BLACK_BG and src.suffix == ".jpg",
        )
        im.save(dst)
        made_icons.append((icon_id, im))

    # ── 장 폴더의 아이콘 (2026-10-26, `Design/아이콘_제작목록_이미지프롬프트.md` §2~§11) ──
    # `assets/icons/ui/{장}/ic_{이름}.png`(투명, 256 · 512²) → `public/icons/{장}/{이름}.png` 128².
    # 이름은 `ic_`를 떼고 밑줄을 하이픈으로(`ic_stat_hp` → `icons/stat/stat-hp.png`) — 의뢰서의 id로 grep하면 바로 나온다.
    # 장 폴더는 `build_icons_composed.py`의 `category()`가 정한다. `_src/`(생성 AI 원본)는 굽지 않는다.
    for chapter in ICON_CHAPTERS:
        folder = SRC / chapter
        if not folder.is_dir():
            continue
        (OUT_ICONS / chapter).mkdir(parents=True, exist_ok=True)
        for src in sorted(folder.glob("ic_*.png")):
            name = src.stem.removeprefix("ic_").replace("_", "-")
            dst = OUT_ICONS / chapter / f"{name}.png"
            if up_to_date(dst, src):
                skipped += 1
                continue
            im = build_icon(src)
            im.save(dst)
            made_icons.append((f"{chapter}/{name}", im))

    # ── 튜토리얼 목록 아이콘 (2026-11-11) ──
    (OUT_ICONS / "tutorial").mkdir(parents=True, exist_ok=True)
    for stem, name in TUTORIAL_ICONS.items():
        src = TUTORIAL_ICON_SRC / f"{stem}.png"
        if not src.exists():
            missing.append(f"new/{stem}.png")
            continue
        dst = OUT_ICONS / "tutorial" / f"{name}.png"
        if up_to_date(dst, src):
            skipped += 1
            continue
        im = build_icon(src)
        im.save(dst)
        made_icons.append((f"tutorial/{name}", im))

    # ── 랭킹 순위 열의 시상대 (2026-12-09 기획자) — 가로로 넓어 정사각형에 넣지 않고 높이 128로 ──
    src = TUTORIAL_ICON_SRC / "순위아이콘.png"
    dst = OUT_ICONS / "rank-podium.png"
    if not src.exists():
        missing.append("new/순위아이콘.png")
    elif up_to_date(dst, src):
        skipped += 1
    else:
        rgba = load(src)
        top, left, bottom, right = bbox(rgba[:, :, 3])
        crop = Image.fromarray(rgba[top:bottom, left:right], "RGBA")
        im = resize_alpha(crop, (round(crop.width * 128 / crop.height), 128))
        im.save(dst)
        made_icons.append(("rank-podium", im))

    # ── 수성 기록 팝업 · 크레딧 단추 (2026-12-17 기획자) ──
    for src, dst, bake in (
        (DEFENSE_SHIELD_SRC, OUT_UI / "panel-defense-shield.png", lambda p: build_defense_shield(p, DEFENSE_SHIELD_WIDTH)),
        (DEFENSE_PAPER_SRC, OUT_UI / "paper-defense.png", build_defense_paper),
        (DEFENSE_ICON_SRC, OUT_ICONS / "defense-log.png", build_defense_shield),
        (CREDITS_ICON_SRC, OUT_ICONS / "credits.png", build_credits_icon),
    ):
        if not src.exists():
            missing.append(src.name)
        elif up_to_date(dst, src):
            skipped += 1
        else:
            bake(src).save(dst)
            made_frames.append(dst.name)

    # ── 랭킹 검색 줄 (2026-12-09 기획자) ──
    # 글칸 — `textfield.png`를 테두리 없이 잘라 높이 120으로. 양끝 나무 축(높이 195에서 폭 70)이 그대로 서게 CSS가
    # `border-image: … 0 43 fill`(120 높이에서 축 폭 43)로 깔고 가로 두께를 높이에 비례해 준다 → `.rkm-search .rkm-input`
    # 찾은 도시 한 줄의 종이 — `대자보 패널.jpg`(검은 바탕)에서 종이만 걷어 폭 600으로 → `.rkm-one` 밑에 9분할로 깐다
    # 태학 [연구하기]의 두루마리(2026-12-12 기획자) — 같은 `textfield.png`를 테두리 없이 **원본 크기 그대로** 잘라 `scroll-card.png`로.
    # 키가 큰 상자에 9분할로 펴므로 양끝 나무 축은 옆 조각(폭 66 · 60)이 통째로 품고, CSS가 네 변을 같은 비율(.02rem/px)로 줄여
    # 축이 종이 높이에 눌려 가늘어지지 않는다 → `.acd-paper`
    for stem, out_name, fit in (("textfield.png", "rank-field.png", ("h", 120)), ("대자보 패널.jpg", "rank-paper.png", ("w", 600)),
                                ("textfield.png", "scroll-card.png", None)):
        src = SRC / stem
        dst = OUT_UI / out_name
        if not src.exists():
            missing.append(f"ui/{stem}")
            continue
        if up_to_date(dst, src):
            skipped += 1
            continue
        rgba = load(src)
        if src.suffix == ".jpg":
            rgba = knock_out_black_icon(rgba)
        top, left, bottom, right = bbox(rgba[:, :, 3])
        crop = Image.fromarray(rgba[top:bottom, left:right], "RGBA")
        if fit is None:
            im = crop
        else:
            axis, n = fit
            size = (round(crop.width * n / crop.height), n) if axis == "h" else (n, round(crop.height * n / crop.width))
            im = resize_alpha(crop, size)
        im.save(dst)
        made_frames.append(out_name)

    # ── 장수 레벨 배지 — 알파 덩어리로 열 장 ──
    if not LEVEL_BADGE_SRC.exists():
        missing.append(f"new/{LEVEL_BADGE_SRC.name}")
    elif not all(up_to_date(OUT_ICONS / "level" / f"lv-{k}.png", LEVEL_BADGE_SRC) for k in range(1, LEVEL_BADGE_COUNT + 1)):
        for k, im in enumerate(build_level_badges(LEVEL_BADGE_SRC, width=LEVEL_BADGE_W), start=1):
            (OUT_ICONS / "level").mkdir(parents=True, exist_ok=True)
            im.save(OUT_ICONS / "level" / f"lv-{k}.png")
            made_icons.append((f"level/lv-{k}", im))
    else:
        skipped += LEVEL_BADGE_COUNT
    lv11 = OUT_ICONS / "level" / "lv-11.png"
    if not LEVEL11_BADGE_SRC.exists():
        missing.append(f"new/{LEVEL11_BADGE_SRC.name}")
    elif not up_to_date(lv11, LEVEL11_BADGE_SRC) or not up_to_date(lv11, LEVEL_BADGE_SRC):
        (im,) = build_level_badges(LEVEL11_BADGE_SRC, count=1, rows=1, width=LEVEL_BADGE_W)
        h = Image.open(OUT_ICONS / "level" / "lv-10.png").height
        if im.height > h:
            raise SystemExit(f"레벨 11 배지: 높이 {im.height}px가 열 장의 {h}px보다 크다")
        canvas = Image.new("RGBA", (im.width, h), (0, 0, 0, 0))
        canvas.paste(im, (0, (h - im.height) // 2))
        canvas.save(lv11)
        made_icons.append(("level/lv-11", canvas))
    else:
        skipped += 1

    # ── 장수 상세의 그림 · 능력치 판 — 등록 칸을 돌려 4 : 6 ──
    if not SLOT_CARD_SRC.exists():
        missing.append(SLOT_CARD_SRC.name)
    elif not up_to_date(OUT_UI / "slot-card.png", SLOT_CARD_SRC):
        build_slot_card(SLOT_CARD_SRC).save(OUT_UI / "slot-card.png")
        made_frames.append("slot-card.png")
    else:
        skipped += 1

    # ── 고유기술 팝업 판 — 등급 셋, 통째로 ──
    for stem, name in SKILL_PANELS.items():
        src = TUTORIAL_ICON_SRC / f"{stem}.png"
        if not src.exists():
            missing.append(f"new/{stem}.png")
        elif not up_to_date(OUT_UI / name, src):
            Image.open(src).convert("RGB").save(OUT_UI / name, quality=88, optimize=True)
            made_frames.append(name)
        else:
            skipped += 1

    # ── 고유기술 배너 테두리 — 등급 셋 ──
    for stem, name in SKILL_FRAMES.items():
        src = TUTORIAL_ICON_SRC / f"{stem}.png"
        if not src.exists():
            missing.append(f"new/{stem}.png")
        elif not up_to_date(OUT_UI / name, src):
            im = Image.open(src).convert("RGBA")
            im = im.resize((SKILL_FRAME_WIDTH, round(im.height * SKILL_FRAME_WIDTH / im.width)), Image.LANCZOS)
            im.save(OUT_UI / name, optimize=True)
            made_frames.append(name)
        else:
            skipped += 1

    # ── 건물 레벨 배지 — 한 줄 다섯 장 ──
    if not BUILDING_LEVEL_SRC.exists():
        missing.append(f"new/{BUILDING_LEVEL_SRC.name}")
    elif not all(up_to_date(OUT_ICONS / "level" / f"bld-{k}.png", BUILDING_LEVEL_SRC) for k in range(1, BUILDING_LEVEL_COUNT + 1)):
        for k, im in enumerate(build_level_badges(BUILDING_LEVEL_SRC, BUILDING_LEVEL_COUNT, 1), start=1):
            (OUT_ICONS / "level").mkdir(parents=True, exist_ok=True)
            im.save(OUT_ICONS / "level" / f"bld-{k}.png")
            made_icons.append((f"level/bld-{k}", im))
    else:
        skipped += BUILDING_LEVEL_COUNT

    # ── 소리 과녁 — 제 비율 그대로 ──
    (OUT_UI / "volume").mkdir(parents=True, exist_ok=True)
    for stem, (out_name, side) in VOLUME_ART.items():
        src = SRC / f"{stem}.png"
        if not src.exists():
            missing.append(f"{stem}.png")
            continue
        dst = OUT_UI / "volume" / f"{out_name}.png"
        if up_to_date(dst, src):
            skipped += 1
            continue
        rgba = load(src)
        if rgba[:, :, 3].min() == 255:
            rgba = knock_out_white(rgba)
        top, left, bottom, right = bbox(rgba[:, :, 3])
        im = Image.fromarray(rgba[top:bottom, left:right], "RGBA")
        k = side / max(im.size)
        if k < 1:
            im = resize_alpha(im, (round(im.width * k), round(im.height * k)))
        im.save(dst, optimize=True)
        made_frames.append(f"volume/{out_name}.png")

    # ── 한 장에 늘어놓은 아이콘 묶음(등급 배지) ──
    for stem, ids in STRIPS.items():
        src = SRC / f"{stem}.png"
        if not src.exists():
            missing.append(f"{stem}.png")
            continue
        if all(up_to_date(OUT_ICONS / f"{i}.png", src) for i in ids):
            skipped += len(ids)
            continue
        for icon_id, im in zip(ids, build_strip(src, len(ids))):
            im.save(OUT_ICONS / f"{icon_id}.png")
            made_icons.append((icon_id, im))

    # ── 여러 줄 묶음(기물 아이콘) ──
    for stem, grid in GRIDS.items():
        src = SRC / f"{stem}.png"
        if not src.exists() and (stem in GRID_BLACK_BG or stem in GRID_EDGE_BG):
            src = SRC / f"{stem}.jpg"
        if not src.exists():
            missing.append(f"{stem}.png")
            continue
        ids = [i for line in grid for i in line if i]
        if all(up_to_date(OUT_UI / f"{i}.png", src) for i in ids):
            skipped += len(ids)
            continue
        for sub in {i.split("/")[0] for i in ids if "/" in i}:
            (OUT_UI / sub).mkdir(parents=True, exist_ok=True)
        for line, ims in zip(grid, build_grid(src, len(grid), len(grid[0]), black_bg=stem in GRID_BLACK_BG and src.suffix == ".jpg",
                                         edge_bg=stem in GRID_EDGE_BG and src.suffix == ".jpg")):
            for icon_id, im in zip(line, ims):
                if not icon_id:          # 빈 id(`""`)는 칸 자리만 지키고 안 굽는다 — `CELL_SHEETS`와 같은 약속
                    continue
                im.save(OUT_UI / f"{icon_id}.png")
                made_icons.append((icon_id, im))

    # ── 테를 갈아 끼우는 엠블럼 — 빌릴 테가 위 `GRIDS`에서 이미 구워져 있어야 한다 ──
    rim_path = OUT_UI / f"{REFRAME_RIM}.png"
    for stem, icon_id in REFRAMED_EMBLEMS.items():
        src = SRC / f"{stem}.jpg"
        if not src.exists() or not rim_path.exists():
            missing.append(f"{stem}.jpg" if not src.exists() else f"{REFRAME_RIM}.png(빌릴 테)")
            continue
        dst = OUT_UI / f"{icon_id}.png"
        if up_to_date(dst, src) and up_to_date(dst, rim_path):
            skipped += 1
            continue
        im = reframe_emblem(src, rim_path)
        im.save(dst)
        made_icons.append((icon_id, im))

    # ── 칸 구분선이 그려진 시트(게임 정보 판) ──
    for stem, (rows, cols, ids, groups) in CELL_SHEETS.items():
        src = next((p for p in (SRC / f"{stem}.png", SRC / f"{stem}.jpg") if p.exists()), None)
        if src is None:
            missing.append(f"{stem}.png/.jpg")
            continue
        if all(up_to_date(OUT_UI / f"{i}.png", src) for i in ids if i):
            skipped += len(ids)
            continue
        for sub in {i.split("/")[0] for i in ids if "/" in i}:
            (OUT_UI / sub).mkdir(parents=True, exist_ok=True)
        for icon_id, im in build_cells(src, rows, cols, ids, groups).items():
            im.save(OUT_UI / f"{icon_id}.png")
            made_icons.append((icon_id, im))

    # ── 레벨업 도장 스프라이트 ──
    made_sprites: list[str] = []
    for stem, (icon_id, frames) in SPRITES.items():
        src = SRC / f"{stem}.png"
        if not src.exists():
            missing.append(f"{stem}.png")
            continue
        dst = OUT_ICONS / f"{icon_id}.png"
        if up_to_date(dst, src):
            skipped += 1
            continue
        build_sprite(src, frames).save(dst)
        made_sprites.append(icon_id)

    # ── 도시 이름 짓기 배경 ──
    bg_src = find_background()
    if bg_src is None:
        missing.append(" / ".join(BACKGROUND_CANDIDATES))
    else:
        dst = OUT_BG / "new-city.jpg"
        if not up_to_date(dst, bg_src):
            with Image.open(bg_src) as im:
                fit_resize(im.convert("RGB"), BG_MAX_WIDTH).save(dst, quality=JPEG_QUALITY, optimize=True, progressive=True)
            made_bg = "new-city.jpg"
        else:
            skipped += 1

    # ── 컬렉션 시대 칩의 붓 획 — B(색마다 받은 여덟 장) · A(검은 획 한 장을 물들임) ──
    for word, (era, color) in ERA_STROKE_COLORS.items():
        src_b = SRC / f"era-stroke-{word}.jpg"
        if src_b.exists():
            dst = OUT_UI / f"era-stroke-b-{era}.png"
            if not up_to_date(dst, src_b):
                build_era_stroke(unmix_on_black(load(src_b))).save(dst)
                made_frames.append(dst.name)
            else:
                skipped += 1
        else:
            missing.append(src_b.name)
        src_a = SRC / "era-stroke.jpg"
        if src_a.exists():
            dst = OUT_UI / f"era-stroke-a-{era}.png"
            if not up_to_date(dst, src_a):
                build_era_stroke(tint_on_white(load(src_a), color)).save(dst)
                made_frames.append(dst.name)
            else:
                skipped += 1

    # ── 전투 화면 바탕(군막 탁자) ──
    for stem, out_name in BACKDROPS.items():
        src = next((p for p in (SRC / f"{stem}.png", SRC / f"{stem}.jpg", SRC / f"{stem}.jpeg") if p.exists()), None)
        if src is None:
            missing.append(f"{stem}.png/.jpg")
            continue
        dst = OUT_UI / out_name
        if up_to_date(dst, src):
            skipped += 1
            continue
        with Image.open(src) as im:
            fit_resize(im.convert("RGB"), BG_MAX_WIDTH).save(dst, quality=JPEG_QUALITY, optimize=True, progressive=True)
        made_frames.append(out_name)

    # ── 안내 내관 — 알파 그대로, 크기도 그대로(390×552, 700px 판에서 약 200px 폭이라 2배 화면까지 버틴다) ──
    for stem, out_name in STEWARDS.items():
        src = STEWARD_SRC / f"{stem}.png"
        if not src.exists():
            missing.append(f"Backgrounds/{stem}.png")
            continue
        dst = OUT_UI / out_name
        if up_to_date(dst, src):
            skipped += 1
            continue
        with Image.open(src) as im:
            im.convert("RGBA").save(dst, optimize=True)
        made_frames.append(out_name)

    for stem, out_name in GUIDE_FIGURES.items():
        src = STEWARD_SRC / f"{stem}.png"
        if not src.exists():
            missing.append(f"Backgrounds/{stem}.png")
            continue
        dst = OUT_UI / out_name
        if up_to_date(dst, src):
            skipped += 1
            continue
        rgba = load(src)
        if opaque(src):
            rgba = knock_out_black_figure(rgba)
        Image.fromarray(rgba).resize(GUIDE_FIGURE_SIZE, Image.LANCZOS).save(dst, optimize=True)
        made_frames.append(out_name)

    # ── 둘러보기 가리킴 아이콘 — 알파 경계로 다듬어 160² 정사각(아이콘과 같은 방식). 없으면 건너뛴다 ──
    target_src = SRC / "guide_target.png"
    if target_src.exists():
        dst = OUT_UI / "guide-target.png"
        if up_to_date(dst, target_src):
            skipped += 1
        else:
            rgba = load(target_src)
            square(rgba, bbox(rgba[..., 3])).resize((160, 160), Image.LANCZOS).save(dst, optimize=True)
            made_frames.append(dst.name)

    # ── 빛 그림 — 밝기를 투명도로 ──
    for stem, (out_name, width) in GLOWS.items():
        src = next((p for p in (SRC / f"{stem}.png", SRC / f"{stem}.jpg") if p.exists()), None)
        if src is None:
            missing.append(f"{stem}.png/.jpg")
            continue
        dst = OUT_UI / out_name
        ref_name = GLOWS[GLOW_MATCH[stem]][0] if stem in GLOW_MATCH else None
        if up_to_date(dst, src) and (ref_name is None or up_to_date(dst, OUT_UI / ref_name)):
            skipped += 1
            continue
        with Image.open(src) as im:
            pic = im.convert("RGB")
        # 16:9보다 좁으면(정사각 등) 양옆에 검정을 덧대 16:9로 — 빛은 가운데 그대로, 검정은 밝기 = 투명도라 비친다
        want_w = round(pic.height * 640 / 357)
        if pic.width < want_w - 2:
            pad = Image.new("RGB", (want_w, pic.height), (0, 0, 0))
            pad.paste(pic, ((want_w - pic.width) // 2, 0))
            pic = pad
        rgb = np.asarray(fit_resize(pic, width), dtype=np.float32)
        bright = rgb.max(axis=2)
        # 색은 원래 밝기로 편다 — 지운 뒤의 투명도로 나누면 옅어진 자리가 하얗게 탄다
        color = np.where(bright[..., None] > 0, rgb * 255.0 / np.maximum(bright[..., None], 1.0), 0)
        alpha = glow_fade(bright)
        if ref_name is not None:
            with Image.open(OUT_UI / ref_name) as im:
                ref = np.asarray(im.convert("RGBA"), dtype=np.float32)
            color, alpha = glow_match(color, alpha, _glow_strength(ref[..., :3], ref[..., 3]))
        out = np.dstack([np.clip(color, 0, 255), alpha]).astype(np.uint8)
        Image.fromarray(out, "RGBA").save(dst, optimize=True)
        made_frames.append(out_name)

    print(f"출력 → {OUT_UI} · {OUT_ICONS} · {OUT_BG}")
    print(f"  프레임 {len(made_frames)}종 · 아이콘 {len(made_icons)}종 · 스프라이트 {len(made_sprites)}종 · "
          f"배경 {'1종' if made_bg else '0종'}"
          + (f" (그대로 둔 것 {skipped}개)" if skipped else ""))
    if made_frames:
        print(f"  구운 프레임: {' '.join(made_frames)}")
    if made_icons:
        print(f"  구운 아이콘: {' '.join(n for n, _ in made_icons)}")
    if made_sprites:
        print(f"  구운 스프라이트: {' '.join(made_sprites)}")
    if made_bg:
        print(f"  구운 배경: {made_bg}")
    if missing:
        print(f"  ! 못 찾은 원본: {' · '.join(missing)}")

    if args.sheet and made_icons:
        cols = max(im.width for _, im in made_icons)
        sheet = Image.new("RGBA", (cols, sum(im.height for _, im in made_icons)), (24, 26, 30, 255))
        y = 0
        for _, im in made_icons:
            sheet.alpha_composite(im, (0, y))
            y += im.height
        sheet.save(args.sheet)
        print(f"  대조 시트 → {args.sheet}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
