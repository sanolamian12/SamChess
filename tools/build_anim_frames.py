#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""꼬마 장수 애니메이션 시트 굽기 — Gemini로 받은 사이 칸 + 지금 다섯 자세 → 장수마다 18칸 (2026-11-16).

    npm run anims [-- --only 가후 간옹] [--preview 대조.png]
    npm run anims -- --new --preview 대조.png    # 원본/에 새로 들어온 장수만
    npm run anims -- --archive                   # 원본/의 그림을 반영됨/으로 옮겨 원본/을 비운다(굽지 않는다)
    python tools/build_anim_frames.py --skin samguk --new   # 시즌 의상(2026-12-28) — assets/Skins/{폴더}/꼬마/원본 → 구움/anims(-hd)/{id}@samguk
                                                           # 바탕은 검정 · 마젠타 · 초록 · 파랑 · 흰색 무엇이든, `{이름}_공격(전용)`은 세 칸(셋째가 공격 자세)

**원본/은 받은 편지함이다**(2026-11-16 기획자) — 기획자가 새 그림을 넣고 「반영해 줘」 하면 `--new`로 굽고, 확인이 끝나면
`--archive`로 `반영됨/`에 옮겨 비운다. 굽기는 언제나 `원본/` → `반영됨/` 순으로 찾으므로 옮긴 뒤에도 전원 다시 굽기가 된다.
같은 이름이 이미 `반영됨/`에 있으면 옛 것은 `반영됨/_교체됨/{이름}_{동작}_{시각}`으로 비켜 둔다(지우지 않는다).

| 입력 | 쓰임 |
|---|---|
| `assets/CharsAnim/원본/{이름}_{평상|이동|공격|마법|피격}.jpg` | 기획자가 새로 받아 둔 사이 칸(검정 바탕). 한 장 안의 칸은 같은 쪽을 본다 |
| `assets/CharsAnim/원본/{이름}_칸{N}.jpg` | 칸 하나만 다시 받은 그림(2026-12-01) — 그 칸(N)을 그 칸 동작의 기준으로 놓는다 |
| `assets/CharsAnim/반영됨/` (같은 이름) | 구워서 확인을 마친 원본 — `원본/`에 같은 것이 없을 때 읽는다 |
| `packages/client/public/actions-hd/{id}.webp` (`npm run actions`가 먼저) | 지금 다섯 자세(240² × 5) — 시트의 0 · 4 · 9 · 14칸, 크기 · 발 자리 · 방향의 기준 |

출력 `packages/client/public/anims/{id}.png` — 187 × 165 × 18칸(아래 가운데 110²가 지금 시트의 칸, 위 55px은 머리 위 여백, 양옆 38.5px씩은 옆 여백) — 전투 판.
     `packages/client/public/anims-hd/{id}.webp` — 408 × 360 × 18칸, 같은 그림의 큰 것 — 메뉴의 장수 그림(`OfficerActionArt`, 뽑기 · 오프닝 · 장수 카드).(`ANIM` 표가 칸 번호, `client/src/battle/poses.ts`의 `ANIM`과 같다).
**원본이 없는 동작은 지금 자세를 되풀이해 채운다(stub)** — 화면은 언제나 같은 18칸을 읽고, 원본이 오면 그 장수만 다시 굽는다.

굽기의 판단:
- 바탕: 가장자리에서 이어진 어두운 곳(`BLACK`)을 지운다. 안쪽에 갇힌 넓은 순검정(팔과 몸 사이 틈)도 지운다.
- 칸 가르기: 줄 · 열마다 「기대 자리 근처에서 그림이 가장 적은 세로(가로)줄」을 경계로 잡는다.
- 크기: 원본 한 장에 배율 하나 — **사람 키**(몸통 꼭대기 ~ 발, 무기 · 치켜든 팔 끝을 뺀다)가 그 동작의 기준 자세와 같아지게
  (2026-11-29 기획자 — 머리 크기만 맞추자 Gemini가 몸을 길게 그린 칸에서 키가 순간 커졌다). 몸통은 몸 덩어리를 원판으로 열어
  가는 것을 떼어 낸 것(`core_of`), 선 칸들의 가운데값. 피격은 키가 뜻이 없어 몸통 넓이 비와 「첫 칸 키 ÷ 평상 키」의 기하평균.
  머리 크기(SIFT)는 재서 기록만 한다(15% 넘게 어긋나면 「머리와 어긋남」).
- 가운데: **몸통 중심**을 기준 자세의 몸통 중심에 — 휘두른 무기 쪽으로 몸이 밀리지 않고, 쓰러지는 칸도 제자리에서 쓰러진다(2026-11-29).
  발: 몸 덩어리의 바닥을 기준 자세의 몸 바닥에(피격은 떨어뜨린 무기까지). 지금 시트의 발은 장수마다 그림자 위로 0~20px 떠 있다 —
  칸의 95%(`FOOT`)에 박으면 평상 동작 때 몸이 내려앉았다 올라왔다(감택 17px, 2026-11-16). 그림자는 `FOOT`(지금 시트의 그림자 자리) 그대로.
- 머리 위 여백(`HEAD`): 치켜든 무기가 칸 위로 나가도 되게(2026-11-16 기획자 — 동작은 차례인 장수 하나가 잠깐 하므로
  윗칸 · 판 밖으로 삐져나가도 어색하지 않다). 판은 아래 정사각을 지금 자리에 맞추고 여백을 칸 위로 내밀어 그린다
  (`BattleScene`의 `FRAME_H` · 원점). 지금 다섯 자세는 여백을 안 쓴다.
- 옆 여백(`SIDE`): 같은 까닭으로 양옆에도(2026-11-17 기획자 — 관우 · 기령처럼 창을 휘두르거나 뻗고 넘어지는 장수). 이것이
  없을 때는 옆으로 넘친 칸을 안쪽으로 밀어 넣어 **몸이 옆으로 튀거나**(관우 피격 52px) 장 전체를 줄였다(기령 피격 ×0.90).
- 칸 넘침: 여백까지 넘는 것은 **잘린다** — 줄이지도, 안쪽으로 밀지도 않는다(밀면 몸이 옆으로 튄다). 잘린 양은 `--report`에 남는다.
  여백은 전원을 구워 잘림이 0이 되는 만큼(2026-11-29 — 위 120 · 양옆 84).
- 손 보정: `tools/anim_frames_fix.tsv`(이름 · 동작 · 배율 곱)가 원본 한 장의 배율에 곱해진다. 지금은 비어 있다(옛 감녕 · 간옹 보정은 2026-11-29에 걷었다).
- 방향: 칸을 기준 자세 · 그 좌우 반전과 견줘 반전 쪽이 더 닮은 칸이 많으면 그 장 전체를 뒤집는다(한 장 안은 같은 쪽).
  그 위에 **이동 · 공격 · 피격은 전원 오른쪽**(2026-11-29 기획자 — 피격은 오른쪽을 본 채 뒤로 넘어진다): `tools/anim_facing.json`
  (`measure_anim_facing.py`가 얼굴 방향으로 재서 적는다)이 기준 자세(몸통 중심 축으로 반전) · 받은 장을 더 뒤집는다.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_action_sheets import shadow_layer  # noqa: E402 — 지금 시트와 같은 발밑 그림자

ROOT = Path(__file__).resolve().parent.parent
OFFICERS = ROOT / "packages" / "data" / "generated" / "officers.json"
SRC = ROOT / "assets" / "CharsAnim" / "원본"
DONE = ROOT / "assets" / "CharsAnim" / "반영됨"
EXTS = ("jpg", "jpeg", "png", "webp")
# 대조판용으로 다른 폴더에 구울 때 — ANIM_ACTIONS_HD(읽는 지금 자세) · ANIM_OUT(구운 시트, 그 밑에 anims · anims-hd)
HD = Path(os.environ.get("ANIM_ACTIONS_HD") or ROOT / "packages" / "client" / "public" / "actions-hd")
OUT = Path(os.environ["ANIM_OUT"]) / "anims" if os.environ.get("ANIM_OUT") else ROOT / "packages" / "client" / "public" / "anims"
OUT_HD = Path(os.environ["ANIM_OUT"]) / "anims-hd" if os.environ.get("ANIM_OUT") else ROOT / "packages" / "client" / "public" / "anims-hd"
HD_QUALITY = 88     # build_action_sheets.py의 큰 시트와 같은 값
# 시즌 의상(`--skin {갈래id}`, 2026-12-28) — 읽는 지금 자세 · 쓰는 시트 이름에 붙는 꼬리(`gwan-u@samguk`). 비면 지금 장수 그대로
TAIL = ""
SKIN = False
MOTION_COPY = False   # 갈래가 확정 애니의 동작을 베껴 받는다(`motion_from`, 세 왕국 전쟁부터) — 그때는 `_평상` · `_이동` · `_공격` · `_피격`이 `(전용)` 꼴이다
# 공격을 세 칸으로 받은 장(`{이름}_공격(전용)`, 2026-12-28 기획자 — 의상 꼬마 관우 · 노숙 · 마초): 옛 공격 자세는 버리고 셋째 칸이 그 자리(9칸)를 대신한다
ATK_SPECIAL = "(전용)"
SPECIAL_GRID = {"공격": (1, 3), "피격": (1, 4), "이동": (1, 3), "평상": (1, 4)}   # `(전용)`이 붙은 장의 꼴 — 피격은 엄안(12-29) · 이동은 제갈량 수레(12-30)부터 — 이동 셋째까지 4 ~ 6칸을 대신한다
# 바탕 빛깔(검정 · 마젠타가 아닌 것)로 지울 때 가장자리 빛깔에서의 거리(채널 차의 최댓값) — 빛깔 짙은 바탕 · 흰 바탕
CHROMA_TOL = (90, 50)
HUE_COS = 0.9   # 빛깔 짙은 바탕에서 「바탕 쪽 빛깔」의 문턱 — 바탕과 섞인 가장자리는 0.95 넘게, 남색 · 보라 천은 0.3 안팎
# 장마다 빛깔 바탕의 문턱(파일 이름 → 값) — 바탕과 가까운 옷 빛깔이 바탕으로 지워진 장(이엄 평상: 짙은 청록 소매가 파란 바탕에서 90 안, 12-30)
KEY_TOL = {"이엄_평상": 55}
NAVY_TOL = 24   # 짙은 남색 바탕 — 바탕 빛깔에서 이만큼 안이 「어둠」
_key_tol: int | None = None
MAGENTA_GAP = 60   # 마젠타 바탕의 「R · B 중 작은 쪽 − G」 — 바탕 ~250 · 가장자리 번짐 150 안팎 · 밝은 보라 천 50 남짓
SHADOW_COS = 0.998   # 바탕과 같은 빛깔의 그늘 — 0.95 · 0.99면 마젠타 바탕 위의 보라 천(사마가 상투, 86 · 22 · 103 = 0.993)까지 바탕이 됐다(12-29)
PART_SHARE = 0.3    # 의상 칸 가르기 — 덩어리가 그 칸에 이만큼 넘게 들어야 그 칸이 조각을 갖는다

CELL = 240          # 굽는 해상도(지금 시트와 같은 칸) — 마지막에 110으로 줄인다
SIZE = 110
HEAD = 120          # 머리 위 여백(굽는 해상도) — 칸 높이 360 = 240 × 1.5, 줄이면 110 × 165. animSheet.ts의 FRAME_H와 짝
                    # (72 → 120, 2026-11-29 기획자 「무기가 잘리지 않게」 — 감녕 평상의 치켜든 철퇴가 칸 위로 45px 나갔다)
SIDE = 84           # 양옆 여백(굽는 해상도) — 칸 폭 408 = 240 × 1.7, 줄이면 187 (72 → 84, 2026-11-29 — 관우 · 여몽 피격 칼끝이 10px 나갔다). 휘두른 창 · 넘어지며 뻗은 창이 칸 옆으로 나가도
                    # 몸이 밀리거나 장이 줄지 않게(2026-11-17 기획자 — 관우 · 기령). animSheet.ts의 FRAME_W와 짝
CELL_H = CELL + HEAD
CELL_W = CELL + 2 * SIDE
SIZE_H = round(SIZE * CELL_H / CELL)
SIZE_W = round(SIZE * CELL_W / CELL)
FOOT_SQ = round(CELL * 0.95)   # build_action_sheets.py의 「발끝 = 칸의 95%」(정사각 안에서)
FOOT = HEAD + FOOT_SQ          # 여백을 얹은 칸에서
BLACK = 26          # 바탕으로 볼 밝기(최댓값 채널) — JPEG 잡티를 넘는 만큼
HOLE_BLACK = 14     # 안쪽에 갇힌 틈은 더 어두워야 바탕으로 본다
HOLE_MIN = 250      # 갇힌 틈의 최소 넓이(원본 픽셀) — 머리카락 · 옷의 어두운 칸을 지키려고
HOLE_THICK = 30     # 갇힌 틈의 최소 두께(원본 픽셀, 안에 들어가는 가장 큰 원의 지름) — 2026-12-01
LINE_HALF = 0.008   # 바탕 중 이 반지름(원본 높이에 대한 비, 약 12px)의 원이 안 들어가는 가는 곳은 몸으로 되돌린다 — 갑옷 ·
                    # 허리띠의 순검정 테두리 줄이 바깥 검정과 이어져 바탕으로 빠지면 몸이 가로로 끊긴다 (2026-11-16 고람 · 고순
                    # 이동: 가장 큰 덩어리(머리 · 어깨)를 몸으로 보고 발에 맞춰 다리가 칸 밖으로 나갔다. 줄 두께는 22px 이하,
                    # 진짜 틈은 40~53px — 감녕 평상 · 고순 이동)
SPECK_MIN = 24      # 이보다 작은 덩어리는 잡티
SRC_MAX = 1600      # 원본을 이 긴 변까지 줄여 읽는다(2026-11-29 — 칸 하나가 240의 두 배 넘게 남는다)
SPECK_THIN = 0.012  # 몸과 떨어진 가늘고 긴 덩어리의 두께 상한(원본 높이에 대한 비) — 붙은 창대 · 끈은 몸과 한 덩어리라 안 걸린다

# 칸 번호 — 0 · 4 · 9 · 14는 지금 자세(actions-hd의 0~4칸), 나머지는 원본 이미지의 칸
# (이름, 원본 동작, 그 원본의 몇째 칸, 없을 때 채울 지금 자세)
ANIM = [
    ("idle", None, None, 0),
    ("idle1", "평상", 0, 0), ("idle2", "평상", 1, 0), ("idle3", "평상", 2, 0),
    ("walk", None, None, 1),
    ("walk1", "이동", 0, 1), ("walk2", "이동", 1, 1),
    ("atk1", "공격", 0, 2), ("atk2", "공격", 1, 2),
    ("attack", None, None, 2),
    ("cast1", "마법", 0, 3), ("cast2", "마법", 1, 3), ("cast3", "마법", 2, 3), ("cast4", "마법", 3, 3),
    ("hurt", None, None, 4),
    ("fall1", "피격", 0, 4), ("fall2", "피격", 1, 4), ("fall3", "피격", 2, 4),
]
GRID = {"평상": (1, 3), "이동": (1, 2), "공격": (1, 2), "마법": (2, 2), "피격": (1, 3)}
# 칸 수가 다른 장(이름, 동작) → (줄, 칸). 공격이 3칸이면 셋째 칸이 공격 자세(`attack`)를 대신한다
# (헌제: 내시가 튀어나와 몸통 박치기 — 지금 공격 자세에는 내시가 없다, 2026-11-28 기획자 · build_anim_prompts.py의 SPECIAL)
GRID_FOR: dict[tuple[str, str], tuple[int, int]] = {("헌제", "공격"): (1, 3)}
# 둘이 함께 나오는 장 — 몸 덩어리 전체의 무게 중심으로 놓으면 튀어나간 내시 때문에 주인공이 뒤로 밀려 보인다.
# 칸마다 주인공의 꼭대기(헌제의 면류관 — 내시보다 늘 위에 있다)를 평상 자세의 꼭대기 자리에 놓는다 — 주인공은 서 있고
# 내시만 나간다(헌제, 2026-11-28 기획자). 머리 특징점으로 찾아 보니 Gemini의 얼굴이 평상 자세와 달라 세 칸 다 못 찾았다
ANCHOR_HEAD: set[tuple[str, str]] = {("헌제", "공격")}
FIX = ROOT / "tools" / "anim_frames_fix.tsv"
BASE = {"평상": 0, "이동": 1, "공격": 2, "마법": 3, "피격": 4}   # 크기 · 방향의 기준 자세(지금 시트의 칸)

# ── 2026-12-01 재작업(`Design/꼬마애니메이션_검토.md` A 묶음 — `build_anim_rework.py`가 요청한 그림) ──
# 칸 수가 늘어난 장은 늘어난 첫 칸(공격은 마지막 칸)이 **지금 자세 칸까지 대신한다**:
#   공격 3 → 7 · 8 · 9 / 이동 3 → 4 · 5 · 6 / 피격 4 → 14 ~ 17 / 마속(전면 새로)은 평상 첫 칸이 0칸도.
# 이 그림들은 프롬프트가 「언제나 오른쪽」을 못 박았으므로 방향 자동 판정 · `TURN`의 「사이」를 안 건다(`TRUST`) — 옛 그림에 맞춰
# 잰 표가 새 그림을 거꾸로 돌린다. 요청 목록은 작업판 도구 하나가 정하고 여기서는 읽기만 한다.
from build_anim_rework import ATTACK3 as _ATK3, FULL as _FULL, R4_KEEP0 as _KEEP0, WALK2 as _WALK2, WALK3 as _WALK3  # noqa: E402

for _n in _ATK3:
    GRID_FOR[(_n, "공격")] = (1, 3)
for _n in _WALK3:
    GRID_FOR[(_n, "이동")] = (1, 3)
for _n in [*_FULL, *_KEEP0]:   # 4차(2026-12-11) 전체 새로 — 등현 · 마속은 0칸을 따로(마속 `_칸0`, 등현은 지금 0칸)
    GRID_FOR.update({(_n, "이동"): (1, 3), (_n, "공격"): (1, 3), (_n, "피격"): (1, 4)})
TRUST: set[tuple[str, str]] = ({(n, "공격") for n in _ATK3} | {(n, "이동") for n in [*_WALK3, *_WALK2]}
                               | {(n, m) for n in [*_FULL, *_KEEP0] for m in GRID})
FULL_IDLE0 = set(_FULL) - set(_KEEP0)   # 평상 첫 칸이 0칸(지금 자세)도 대신한다 — 4차의 0칸 기준 장수는 빼고
# 2차(검토 문서 G) — 1차 꼴이 아니던 장수가 새 꼴로 다시 온다. 받기 전(`R2_SINCE`보다 옛 파일)은 옛 꼴로 자른다
from build_anim_rework import R2_ATTACK3 as _R2A, R2_HURT4 as _R2H, R2_SINCE, R2_WALK3 as _R2W  # noqa: E402
from build_anim_rework import R3_ATTACK3 as _R3A, R3_SINCE, R3_WALK3 as _R3W  # noqa: E402
R2_PENDING: dict[tuple[str, str], int] = {}   # (이름, 동작) → 이 시각보다 옛 파일은 옛 꼴로
for _ns, _m, _g, _t in ((_R2A, "공격", (1, 3), R2_SINCE), (_R2W, "이동", (1, 3), R2_SINCE), (_R2H, "피격", (1, 4), R2_SINCE),
                        (_R3A, "공격", (1, 3), R3_SINCE), (_R3W, "이동", (1, 3), R3_SINCE)):
    for _n in _ns:
        if (_n, _m) not in GRID_FOR:
            R2_PENDING[(_n, _m)] = _t
            GRID_FOR[(_n, _m)] = _g
            TRUST.add((_n, _m))

# 칸 번호 → 그 칸이 속한 동작(칸 하나만 받은 그림 `{이름}_칸{N}`의 크기 기준)
CELL_MOTION = {0: "평상", 1: "평상", 2: "평상", 3: "평상", 4: "이동", 5: "이동", 6: "이동", 7: "공격", 8: "공격",
               9: "공격", 10: "마법", 11: "마법", 12: "마법", 13: "마법", 14: "피격", 15: "피격", 16: "피격", 17: "피격"}
# 동작의 사이 칸 · 지금 자세 칸 (시트 칸 번호)
MOTION_CELLS = {"평상": [1, 2, 3], "이동": [5, 6], "공격": [7, 8], "마법": [10, 11, 12, 13], "피격": [15, 16, 17]}
POSE_CELL = {"평상": 0, "이동": 4, "공격": 9, "피격": 14}

# 칸 하나씩 좌우 뒤집기 — 다 구운 칸을 몸통 중심 축으로 (검토 문서 E, 2026-11-30 기획자가 재생판에서 짚은 칸)
CELL_FLIP: dict[str, set[int]] = {
    "두습": {15}, "마초": {15}, "미방": {15, 16}, "법정": {14}, "사정": {14}, "서성": {14}, "손건": {15, 16},
    "뇌동": {9},
    "송비": {14}, "송헌": {14}, "여광": {14}, "장완": {14}, "장임": {14}, "저수": {14}, "정봉": {14}, "정욱": {14},
    "주창": {14}, "주태": {14}, "학소": {14}, "허사": {14},
    "왕위": {15, 16}, "후루": {8},
}
# 2차(검토 문서 H, 2026-12-01) — **1차를 구운 그림을 보고** 짚은 칸이라 위 표와 XOR(1차에 뒤집은 칸을 다시 짚으면 되돌아간다).
# 후루 8은 1차 표에 「후류」로 잘못 적혀 한 번도 안 걸렸다 — 위 표의 이름을 고쳤으니 여기 다시 적지 않는다
CELL_FLIP2: dict[str, set[int]] = {
    "기령": {7, 8, 9, 14, 15, 16, 17}, "동소": {14, 15}, "서서": {7},
    "방덕": {15}, "법정": {14, 15, 16, 17}, "서영": {14, 15, 16}, "장료": {15, 16, 17}, "장임": {14, 15, 16, 17},
    "장획": {14}, "정욱": {14, 15, 16, 17}, "학소": {14, 15, 16, 17}, "후성": {14},
}
# 칸 하나씩 오른쪽 보기 — `measure_anim_facing.py --cells`가 구운 시트를 재서 적는다(위 `CELL_FLIP`과 XOR, 2026-12-01 기획자
# 「공격 · 피격 방향을 한쪽으로」). 다시 굽기 전에 또 재지 않는다 — 같은 칸을 또 「왼쪽」으로 재 표가 되돌아간다
CELL_FACING = ROOT / "tools" / "anim_cell_facing.json"
CELL_TURN: dict[str, list[int]] = json.loads(CELL_FACING.read_text(encoding="utf-8")) if CELL_FACING.exists() else {}
# 공격 8 ↔ 9 — 사이 칸이 공격 자세보다 더 「친」 그림인 장수 (검토 문서 E2)
SWAP_89 = {"장료", "정보", "주창", "모개", "번궁"}   # 모개는 2차(검토 문서 H) · 번궁은 4차(2026-12-11)
# 발밑에 그려진 땅(물웅덩이 · 마법진 바닥)을 지우는 칸 — 발 언저리 띠에서 푸른빛이 도는 픽셀만 (검토 문서 F — 마량 마법 13)
GROUND_ERASE = {("마량", 13)}
GROUND_BAND = (40, 12)   # 발(`FOOT`) 위 · 아래로 이만큼(굽는 해상도)
# 3차(검토 문서 I, 2026-12-02) — 2차까지 구운 그림을 보고 짚은 칸. 위 표들과 XOR(기령은 2차 뒤집기를 도로 되돌린다)
# 동소 공격 7 ~ 9는 1차 · 2차 표에서 뺐다 — 3차에 공격 세 장을 새로 받아(오른쪽을 본다) 옛 그림에 맞춘 뒤집기가 새 그림을 왼쪽으로 돌렸다
CELL_FLIP3 = {"기령": {7, 8, 9, 14, 15, 16, 17}, "뇌동": {7, 8, 9, 15, 16, 17}, "장완": {14, 15, 16, 17}, "관해": {1, 2, 3},
              # 4차(2026-12-11 기획자)
              "강유": {1, 2, 3}, "고창": {1, 2, 3}, "공손월": {1, 2, 3}, "관흥": {1, 2, 3},
              "동량": {1, 3}, "마연": {1, 2, 3}, "맹숙": {1}, "모개": {1}, "문추": {1, 2, 3},
              "봉기": {1, 2, 3}, "비관": {14}, "사마의": {1}, "손견": {1, 2, 3}, "손유": {1, 2, 3}, "송헌": {1, 2, 3},
              "유장": {1, 2, 3}, "이규": {1, 2, 3}, "이명": {1, 2, 3},
              "장위": {1, 2, 3}, "장포": {1, 2, 3}, "진림": {1, 2, 3},
              "진손": {1, 2, 3}, "진식": {1, 2, 3}, "채양": {1, 2, 3}, "채훈": {1, 2, 3}, "하후은": {1, 2, 3}, "허사": {1, 2, 3},
              "진진": {1}, "초촉": {1}, "여몽": {1, 2, 3}}
# 칸 하나만 키우기(몸통 중심 · 발 자리를 축으로) — 동작째 배율(`anim_frames_fix.tsv`)을 걸면 다른 칸까지 커진다(검토 문서 I).
# 값이 둘이면 (가로, 세로). 몸에만 걸고 발밑 그림자는 그대로 둔다(2026-12-11)
CELL_SCALE: dict[tuple[str, int], float | tuple[float, float]] = {
    ("허저", 9): 1.1,
    # 4차(2026-12-11 기획자) — 고순 공격은 바닥부터 그려 키를 맞추느라 평상보다 커졌다
    ("고순", 7): (0.8, 0.9), ("고순", 8): (0.8, 0.9), ("고순", 9): (0.8, 0.9),
    ("곽적", 4): (0.8, 1.0), ("관평", 0): (0.9, 1.0), ("방덕", 0): (1.0, 1.1),
    ("엄안", 1): (1.1, 1.0), ("엄안", 2): (1.1, 1.0), ("엄안", 3): (1.1, 1.0),
    ("우번", 7): 1.1, ("우번", 8): 1.1, ("우번", 9): 1.1,
    ("장연", 17): 1.1, ("장흠", 17): 1.1,
}
# 칸 하나만 옮기기(몸만, px · 굽는 해상도) — (dx, dy), dx가 "가운데"면 같은 동작 다른 칸의 몸통 중심(가운데값)에 맞춘다(2026-12-11 기획자)
# 쓰러진 마지막 칸이 그림자 위에 떠 보이면 dy로 내린다(누운 몸의 바닥이 발 자리에 놓여 그림자 가운데보다 높다)
CELL_NUDGE: dict[tuple[str, int], tuple[float | str, float]] = {
    ("경무", 2): ("가운데", 0), ("고패", 17): (0, 12), ("곽준", 17): (0, 12),
    ("냉포", 17): (0, 12), ("노소", 17): (0, 12), ("만총", 17): (0, 12), ("맹숙", 17): (0, 12), ("번궁", 17): (0, 12),
    # 떨어뜨린 무기가 몸보다 아래에 놓여 그것이 발 자리에 닿은 칸 — 몸 바닥을 그림자 가운데(≈345)까지, 무기는 칸 밖으로 잘려도 된다(기획자)
    ("보즐", 17): (0, 25), ("사정", 17): (0, 30), ("송비", 17): (0, 28), ("순상", 17): (0, 38),
    # 4차 둘째 묶음 — 몸 바닥을 ≈343에 맞춰 잰 값
    ("신명", 17): (0, 30), ("악진", 17): (0, 43), ("양망", 17): (0, 51), ("양송", 17): (0, 28), ("양수", 17): (0, 31), ("엄준", 17): (0, 27),
    ("여광", 17): (0, 50), ("여범", 17): (0, 33), ("오의", 17): (0, 36), ("왕찬", 17): (0, 31), ("왕철", 17): (0, 28), ("왕해", 17): (0, 35),
    ("우금", 17): (0, 31), ("우번", 17): (0, 37), ("유괴", 17): (0, 43), ("유벽", 17): (0, 31), ("유장", 17): (0, 31), ("육적", 17): (0, 28),
    ("이규", 17): (0, 39), ("이명", 17): (0, 39), ("이전", 17): (0, 47), ("이풍", 17): (0, 38),
    # 우번 공격 7 ~ 9는 발이 그림자 위(≈335)에 떠 있어 키운 뒤 내린다
    ("우번", 7): (0, 10), ("우번", 8): (0, 10), ("우번", 9): (0, 10),
    # 4차 셋째 묶음 — 같은 잣대(몸 바닥 ≈343)
    ("장송", 17): (0, 37), ("장위", 17): (0, 38), ("장윤", 17): (0, 25), ("장획", 17): (0, 36), ("조루", 17): (0, 29), ("조성", 17): (0, 33),
    ("주령", 17): (0, 29), ("주비", 17): (0, 31), ("주연", 17): (0, 27), ("진교", 17): (0, 41), ("진등", 17): (0, 38), ("진림", 17): (0, 27),
    ("진무", 17): (0, 31),
    # 4차 넷째 묶음
    ("진손", 17): (0, 23), ("차주", 17): (0, 32), ("채양", 17): (0, 35), ("채중", 17): (0, 37), ("채훈", 17): (0, 47), ("축융", 17): (0, 30),
    ("하후은", 17): (0, 31), ("학맹", 17): (0, 32), ("한당", 17): (0, 27), ("한호", 17): (0, 50), ("후성", 17): (0, 29), ("황건적", 17): (0, 30),
    ("등현", 17): (0, 21), ("마속", 17): (0, 35),   # 4차 전체 새로(2026-12-11) — 같은 규칙
}


def check_names() -> None:
    """손으로 적은 표의 이름이 명단에 있는가 — 「후류」(후루)처럼 틀린 이름은 아무 말 없이 안 걸렸다(2026-12-01)."""
    names = {o["name"] for o in json.loads(OFFICERS.read_text(encoding="utf-8"))} | set(EXTRA_NAMES.values())
    used = {*CELL_FLIP, *CELL_FLIP2, *CELL_FLIP3, *OUTLINE_SKIP, *(n for n, _ in CELL_SCALE), *(n for n, _ in CELL_NUDGE), *CELL_TURN, *SWAP_89, *(n for n, _ in GROUND_ERASE), *(n for n, _ in EVEN_SIZE),
            *(n for n, _ in DROP_BOTTOM), *(s.split("_")[0] for s in TINT_KEEP | SPLIT_BY_PART)}
    bad = sorted(used - names)
    if bad:
        raise SystemExit(f"굽기 표에 명단에 없는 이름 — {bad}")


def load_fix() -> dict[tuple[str, str], float]:
    """(이름, 동작) → 배율 곱. 표가 없으면 비어 있다. 모르는 동작은 말한다(오타가 조용히 안 걸리지 않게)."""
    out: dict[tuple[str, str], float] = {}
    if not FIX.exists():
        return out
    for n, line in enumerate(FIX.read_text(encoding="utf-8").splitlines(), 1):
        if not line.strip() or line.startswith("#") or line.startswith("이름	"):
            continue
        name, motion, mul = (c.strip() for c in line.split("	")[:3])
        if motion not in GRID:
            raise SystemExit(f"{FIX.name}:{n}: 모르는 동작 「{motion}」 — {' · '.join(GRID)}")
        out[(name, motion)] = float(mul)
    return out


FIXES = load_fix()

# 받은 원본의 칸 순서를 바꿔 싣는 장(이름, 동작) → 원본 칸 번호를 실을 순서로. 원본 그림은 그대로 두고 굽기에서만 바꾼다
# (가후 평상: 평상 → 원본 1 → 원본 3 → 원본 2 → 평상이 자연스럽다 — 2026-11-17 기획자)
ORDER: dict[tuple[str, str], tuple[int, ...]] = {
    ("가후", "평상"): (0, 2, 1),
    ("황건적", "평상"): (2, 0, 1),   # 칸 3 → 1 → 2 (2026-12-03 기획자)
    ("황건적", "공격"): (1, 0),   # 칸 8 → 7 → 9(9칸은 액션 시트)
}

# 방향 자동 판정이 틀리는 장 — 뒤집지 않는다(동탁 평상: 받은 칸이 기준 자세와 같은 쪽인데 반전 쪽이 더 닮게 재여
# 세 칸이 반대쪽을 봤다 — 2026-11-17 기획자)
# 명단 밖 그림의 작업 이름(원본/의 파일 이름) — build_anim_prompts.py의 EXTRA와 같은 이름
EXTRA_NAMES = {"bandit": "황건적"}
NO_FLIP: set[tuple[str, str]] = {("동탁", "평상"), ("헌제", "공격")}   # 헌제 공격: 둘이 함께라 방향 판정이 흔들린다

# 오른쪽 보기 — 이동 · 공격 · 피격은 전원 오른쪽을 본다(2026-11-29 기획자. 피격은 오른쪽을 본 채 맞고 뒤로 넘어진다).
# `tools/measure_anim_facing.py`가 구운 시트를 재서 적는 표 {이름: {동작: ["기준", "사이"]}} — 「기준」은 지금 자세(4 · 9 · 14칸)를
# 몸통 중심을 축으로 좌우 반전, 「사이」는 받은 장의 칸을 장째 뒤집는다(위 방향 판정 · NO_FLIP 뒤에 한 번 더).
FACING = ROOT / "tools" / "anim_facing.json"
TURN: dict[str, dict[str, list[str]]] = json.loads(FACING.read_text(encoding="utf-8")) if FACING.exists() else {}

# ───────────────────────────── 지금 자세 ─────────────────────────────

def body_of(alpha: np.ndarray) -> np.ndarray:
    """가장 큰 덩어리(몸 + 든 것) — 그림자 · 효과 조각을 뺀 몸."""
    lab, n = ndimage.label(alpha > 160)
    if n == 0:
        return alpha > 160
    sizes = ndimage.sum(np.ones_like(lab), lab, range(1, n + 1))
    return lab == (1 + int(np.argmax(sizes)))


BODY_ROW = 0.35     # 몸통 키는 「폭이 가장 넓은 줄의 이만큼 이상인 줄」만 센다 — 머리 위로 든 무기 · 부채를 빼려고


def measure(mask: np.ndarray, trunk: bool = False) -> tuple[float, float, float]:
    """(몸통 키, 무게 중심 x, 바닥 y). 키는 가는 것(치켜든 무기 · 사슬)을 뺀 몸통의 위아래다 — 첫 시험에서
    무기를 치켜든 평상 칸이 그만큼 작게 구워졌다(감녕 · 간옹)."""
    ys, xs = np.nonzero(mask)
    w = mask.sum(1)
    rows = np.nonzero(w >= w.max() * BODY_ROW)[0] if trunk else np.nonzero(w)[0]
    return float(rows.max() - rows.min() + 1), float(xs.mean()), float(ys.max())


def signature(rgba: np.ndarray) -> np.ndarray:
    """방향을 견주는 지문 — 몸 둘레 상자를 32×32 회색으로."""
    m = body_of(rgba[..., 3])
    ys, xs = np.nonzero(m)
    crop = rgba[ys.min():ys.max() + 1, xs.min():xs.max() + 1].astype(np.float32)
    g = (crop[..., :3].mean(-1) * (crop[..., 3] / 255.0)).astype(np.uint8)
    v = np.asarray(Image.fromarray(g).resize((32, 32), Image.BILINEAR), np.float32)
    return (v - v.mean()) / (v.std() + 1e-6)

# ───────────────────────────── 원본 자르기 ─────────────────────────────

# 바탕(0 ~ 1)보다 조금 밝은 **빛깔 있는** 어둠(검은 남색 머리 (1, 3, 18) — 염포 공격)을 몸으로 남기는 장 — `{이름}_{동작}`.
# 모든 장에 걸지 않는 것은 JPEG 테두리 번짐까지 몸으로 남아 칸마다 어두운 테두리가 달라질 수 있어서다(검토 문서 H, 2026-12-01)
TINT_KEEP = {"염포_공격", "장완_공격", "민순_공격", "장막_이동", "주령_이동", "한맹_이동", "법정_마법"}
# 칸을 세로줄로 자르지 않고 **덩어리째** 나누는 장 — 한 칸의 창날이 옆 칸 자리까지 뻗은 그림(주창 평상: 3칸의 창날이 2칸 쪽에
# 딸려 오고 3칸에는 없었다, 검토 문서 H, 2026-12-01)
SPLIT_BY_PART = {"주창_평상"}
TINT = 10           # 이만큼 넘게 빛깔(최댓값 − 최솟값 채널)이 있으면 어두워도 바탕이 아니다


def foreground(rgb: np.ndarray, area: float = 1.0, tint: bool = False, outline: float = 0.0, chunk: bool = False) -> np.ndarray:
    """area — 원본을 줄여 읽었을 때 넓이 비(`SRC_MAX`). 넓이 문턱(`HOLE_MIN` · `SPECK_MIN`)이 원본 픽셀로 적혀 있어서.
    tint — `TINT_KEEP`"""
    mx = rgb.max(-1)
    border = np.concatenate([rgb[0], rgb[-1], rgb[:, 0], rgb[:, -1]]).astype(int)
    bmed = np.median(border, 0)
    if bmed[0] > 170 and bmed[2] > 170 and bmed[1] < 90 and not SKIN:   # 의상은 아래 빛깔 길로 — 무기와 몸 사이에 갇힌 마젠타까지 지운다(뇌동 공격, 12-28)
        # 마젠타 바탕(2026-12-02 기획자 — 황권 칸14: 검은 머리가 검정 바탕과 함께 지워질까 봐) — 빛깔로 가른다.
        # 「R · B 중 작은 쪽 − G」가 바탕 ~250 · 몸 0 이하로 둘로 갈린다. 검은 외곽선은 0이라 남고, 피(붉은빛)도 B가 낮아 남는다
        key = (np.minimum(rgb[..., 0], rgb[..., 2]).astype(int) - rgb[..., 1]) > 100
        lab, _ = ndimage.label(key)
        edge = np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))
        return _clean(~np.isin(lab, edge[edge > 0]), rgb, area)
    # 짙은 남색 바탕(우번 이동 · 진교, 12-30) — 검정 길은 무채색만 봐 판째 남았고, 빛깔 길은 바탕과 같은 빛깔의 외곽선까지 지워 몸이 조각났다.
    # 검정 길로 보내되 「어둠」을 바탕 빛깔과의 거리로 잰다 — 원이 지나가는 넓은 길로만 넓혀 가는 외곽선은 남는다
    navy = bmed.max() < 70 and bmed.max() >= 30 and bmed.max() - bmed.min() >= 20
    dnav = np.abs(rgb.astype(int) - bmed).max(-1) if navy else None
    if bmed.max() >= 70:
        # 초록 · 파랑 · 흰색 바탕(2026-12-28 기획자 — 의상 꼬마를 캐릭터의 색에 안 겹치는 바탕으로 받았다). 가장자리 빛깔에서
        # 가까운 곳을 가장자리부터 잇는다 — 몸 안의 같은 빛깔은 외곽선에 막혀 남는다
        tol = CHROMA_TOL[0] if bmed.max() - bmed.min() > 100 else CHROMA_TOL[1]
        tol = _key_tol or tol
        d = np.abs(rgb.astype(int) - bmed).max(-1)
        key = d < tol
        if bmed[0] > 170 and bmed[2] > 170 and bmed[1] < 90:   # 마젠타 — 초록이 확실히 낮은 것만(밝은 보라 천이 바탕이 됐다, 사마가 상투 12-29)
            key &= (np.minimum(rgb[..., 0], rgb[..., 2]).astype(int) - rgb[..., 1]) > MAGENTA_GAP
        if bmed.max() - bmed.min() > 100:   # 빛깔 짙은 바탕 — 같은 빛깔의 그늘(바탕에 드리운 발밑 그림자)도 바탕(간옹 공격, 12-28)
            t = (bmed - bmed.min()).astype(float)
            q = (rgb.astype(int) - rgb.min(-1, keepdims=True)).astype(float)
            cos = (q @ t) / (np.linalg.norm(q, axis=-1) * np.linalg.norm(t) + 1e-6)
            # 거리만으로는 초록 바탕(19 · 130 · 53)에서 밝은 남색(59 · 59 · 111)이 71로 바탕이 됐다(가후 모자, 01-02) — 바탕 쪽 빛깔만
            key &= cos > HUE_COS
            key |= (cos > SHADOW_COS) & (q.max(-1) > 60) & (rgb.max(-1) <= bmed.max() + 10)   # 바탕보다 밝은 것은 그림자가 아니다(이엄 평상의 옅은 하늘색 망토, 12-30)
        lab, _ = ndimage.label(key)
        edge = np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))
        bg = np.isin(lab, edge[edge > 0])
        # 팔과 몸 사이에 갇힌 넓은 바탕(더 가까운 빛깔만)
        hole_lab, hn = ndimage.label((d < tol // 2) & ~bg)
        if hn:
            sizes = ndimage.sum(np.ones_like(hole_lab), hole_lab, range(1, hn + 1))
            bg |= np.isin(hole_lab, np.nonzero(sizes >= HOLE_MIN * area)[0] + 1)
        return _clean(~bg, rgb, area)
    # 바탕이 순검정이 아닌 장 — 가장자리의 밝기만큼 문턱을 올린다(2026-11-25, 왕평 피격: 바탕이 38~39의 짙은 회색이라
    # 네모 판째 몸으로 잡혔다). 무채색 바탕일 때만(가장자리까지 그린 장은 안 건드린다)
    border = np.concatenate([rgb[0], rgb[-1], rgb[:, 0], rgb[:, -1]]).astype(int)
    lift = 0
    bmx = np.median(border.max(-1))
    if BLACK - 8 < bmx < 70 and np.median(border.max(-1) - border.min(-1)) <= 6:
        lift = int(bmx) + 12 - BLACK
    dark = mx <= BLACK + lift if not navy else dnav < NAVY_TOL
    # 바탕이 순검정이 아니면(가장자리 밝기 12 이상) 바탕보다 **더 검은** 것은 바탕이 아니다 — 검은 머리(0 ~ 5)가 짙은 바탕(14 ~ 17)과
    # 함께 지워졌다(장막 이동, 검토 문서 H, 2026-12-01)
    floor = mx >= int(bmx) - 8 if bmx >= 12 and not navy else np.ones_like(mx, bool)
    dark &= floor
    if tint:
        dark &= (mx.astype(int) - rgb.min(-1)) <= TINT
    # 가장자리에서 **원(`LINE_HALF`)이 지나갈 수 있는 길로만** 바탕을 넓힌다 — 어두운 곳을 통째로 이어 보면 검은 수염 · 눈썹이
    # 가는 외곽선을 타고 바깥 바탕과 이어져 함께 지워졌다(검토 문서 B — 고람 · 동탁 얼굴, 2026-12-01)
    r0 = rgb.shape[0] * LINE_HALF
    lab, _ = ndimage.label(ndimage.distance_transform_edt(dark) > r0)
    edge = np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))
    bg = (ndimage.distance_transform_edt(~np.isin(lab, edge[edge > 0])) <= r0) & dark
    # 가장자리에 닿은 가는 어둠(테두리 줄 · 칸 사이 좁은 틈)도 바탕 — 원이 못 들어가도 가장자리와 바로 이어진 것
    lab2, _ = ndimage.label(dark & ~bg)
    edge2 = np.unique(np.concatenate([lab2[0], lab2[-1], lab2[:, 0], lab2[:, -1]]))
    bg |= np.isin(lab2, edge2[edge2 > 0])
    # 안쪽에 갇힌 넓고 **두꺼운** 순검정(팔과 몸 사이의 틈). 두께를 안 보면 검은 수염 · 눈 · 갑옷 줄이 넓이만으로 틈이 되어
    # 뚫렸다(검토 문서 B — 고람 · 고순 · 강유 …, 2026-12-01). 실측: 진짜 틈 두께 45~50px · 뚫린 곳 21px 이하(원본 픽셀)
    hole_lab, hn = ndimage.label(((mx <= HOLE_BLACK + lift) if not navy else dnav < NAVY_TOL // 2) & ~bg & floor)
    if hn:
        sizes = ndimage.sum(np.ones_like(hole_lab), hole_lab, range(1, hn + 1))
        thick = 2 * np.asarray(ndimage.maximum(ndimage.distance_transform_edt(hole_lab > 0), hole_lab, range(1, hn + 1)))
        big = np.nonzero((sizes >= HOLE_MIN * area) & (thick >= HOLE_THICK * np.sqrt(area)))[0] + 1
        bg |= np.isin(hole_lab, big)
    # 열기(opening) — 바탕을 r만큼 깎았다 다시 r만큼 불리면 원이 안 들어가는 가는 줄만 사라진다
    r = rgb.shape[0] * LINE_HALF
    core = ndimage.distance_transform_edt(bg) > r
    bg = ndimage.distance_transform_edt(~core) <= r
    fg = _clean(~bg, rgb, area)
    if outline > 0 and bmx < 12:
        fg = recover_outline(rgb, fg, outline, chunk)
    return fg


# 외곽선 되살리기(검토 문서 J, 2026-12-03) — 이 그림체의 바깥 외곽선은 짙은 남색 · 검정(밝기 10 ~ 25)이라 「밝기 `BLACK` 이하 =
# 바탕」에 함께 걸려, 바탕에 닿은 바깥 둘레에서 거의 다 지워졌다(안쪽 선만 남았다). 원본의 진짜 바탕은 0 ~ 3(가장자리 잡티 최대 5)이다.
# 몸에 이어져 있고 바탕보다 밝은(`OUTLINE_LIT` 이상) 픽셀을 몸에서 `OUTLINE_R`px 안까지 몸으로 되돌린다. 바탕이 순검정이 아닌 장
# (짙은 회색 · 마젠타)은 건너뛴다 — 그 장은 따로 지운다
OUTLINE_LIT = 9
OUTLINE_ON = 0 if os.environ.get("ANIM_OUTLINE") == "0" else 1   # 대조판의 「지금」 쪽을 구울 때만 끈다
OUTLINE_R = 10.0          # 원본(`SRC_MAX`로 줄인 것) px — 외곽선 한 「도트」 남짓
OUTLINE_R_MAGIC = float(os.environ.get("ANIM_OUTLINE_MAGIC_R", OUTLINE_R))   # 마법 장 — 빛 효과의 어두운 번짐까지 살아나 무거워진다
# 되살리지 않는 장수 — 대조판에서 지금 그림이 낫다고 고른 넷(2026-12-03 기획자)
OUTLINE_SKIP = {"사마의", "고창", "민순", "유기"}
CHUNK_LIT = 14            # 덩어리 되살리기 — 되살린 몸에 이어진 이만큼 밝은 것(머리 · 수염)을
CHUNK_R = 40.0            # 몸에서 이만큼 안까지


def recover_outline(rgb: np.ndarray, fg: np.ndarray, r: float, chunk: bool) -> np.ndarray:
    eight = np.ones((3, 3), bool)
    mx = rgb.max(-1)
    lit = mx >= OUTLINE_LIT
    near = ndimage.distance_transform_edt(~fg) <= r
    out = fg | ndimage.binary_propagation(fg, mask=fg | (lit & near), structure=eight)
    if chunk:
        near2 = ndimage.distance_transform_edt(~out) <= CHUNK_R
        out = ndimage.binary_propagation(out, mask=out | ((mx >= CHUNK_LIT) & near2), structure=eight)
    return out


def _clean(fg: np.ndarray, rgb: np.ndarray, area: float) -> np.ndarray:
    """잡티 덩어리를 떼어 낸다 — 작은 것 · 몸과 떨어진 가늘고 긴 것."""
    lab, n = ndimage.label(fg)
    if n:
        sizes = ndimage.sum(np.ones_like(lab), lab, range(1, n + 1))
        # 몸과 떨어진 가늘고 긴 덩어리(두께 < 원본 높이 × SPECK_THIN, 길이 ≥ 두께 × 15)도 잡티 — 투명 PNG 아래에 그어진
        # 4px 흰 줄(관평 피격). 반짝이 점 같은 효과는 길쭉하지 않아 남는다
        thick = np.asarray(ndimage.maximum(ndimage.distance_transform_edt(lab > 0), lab, range(1, n + 1))) * 2
        span = np.array([max(s[0].stop - s[0].start, s[1].stop - s[1].start) for s in ndimage.find_objects(lab)])
        line = (thick < rgb.shape[0] * SPECK_THIN) & (span >= thick * 15)
        keep = (sizes >= max(4.0, SPECK_MIN * area)) & ~line
        fg &= np.isin(lab, np.nonzero(keep)[0] + 1)
    return fg


def cuts(profile: np.ndarray, n: int) -> list[int]:
    """기대 자리(등분) 근처에서 그림이 가장 적은 줄 — 그런 줄이 여럿이면 빈 띠의 가운데."""
    L = len(profile)
    out = [0]
    for i in range(1, n):
        c = round(i * L / n)
        w = round(L / n * 0.35)
        seg = profile[c - w:c + w]
        lo = seg.min()
        idx = np.nonzero(seg <= lo)[0]
        # 가장 긴 연속 구간의 가운데
        runs = np.split(idx, np.nonzero(np.diff(idx) > 1)[0] + 1)
        best = max(runs, key=len)
        out.append(c - w + int(best[len(best) // 2]))
    out.append(L)
    return out


def bg_panels(rgb: np.ndarray) -> list[tuple[int, int]]:
    """바탕 빛깔이 다른 세로 판들(검정 두 칸 옆에 초록 한 칸을 붙인 장 — 사마가 공격(전용), 12-30). 위 · 아래 가장자리 줄이
    **같은 자리에서 함께** 빛깔이 크게 바뀌는 곳을 판의 경계로 — 한 판뿐이면 [(0, 폭)]"""
    w = rgb.shape[1]
    top, bot = rgb[1].astype(int), rgb[-2].astype(int)
    def jumps(row: np.ndarray) -> set[int]:
        out = set()
        for x in range(8, w - 8):
            a, c = np.median(row[x - 8:x], 0), np.median(row[x:x + 8], 0)
            if np.abs(a - c).max() > 120 and np.abs(row[max(0, x - 40):x - 8] - a).max(-1).mean() < 30 \
                    and np.abs(row[x + 8:x + 40] - c).max(-1).mean() < 30:
                out.add(x)
        return out
    tj, bj = jumps(top), jumps(bot)
    cuts_x = sorted({x for x in tj if any(abs(x - y) <= 6 for y in bj)})
    merged: list[int] = []
    for x in cuts_x:
        if not merged or x - merged[-1] > 20:
            merged.append(x)
    edges = [0, *[x for x in merged if 0.1 * w < x < 0.9 * w], w]
    return list(zip(edges[:-1], edges[1:]))


def split_cells(path: Path, rows: int, cols: int, outline: bool = True) -> list[np.ndarray]:
    global _key_tol
    _key_tol = KEY_TOL.get(path.stem)
    src = Image.open(path)
    if "A" in src.getbands() or "transparency" in src.info:
        # 투명 바탕 PNG — 검정 위에 합성해 다른 장(검정 바탕 jpg)과 같은 조건으로 읽는다. RGB만 읽으면 거의 투명한
        # 얼룩 · 줄이 제 색으로 살아난다 (2026-11-17 관평 피격: 발밑에 흰 가로줄)
        a = np.asarray(src.convert("RGBA")).astype(np.float32)
        rgb = (a[..., :3] * (a[..., 3:] / 255.0)).round().astype(np.uint8)
    else:
        rgb = np.asarray(src.convert("RGB"))
    f = min(1.0, SRC_MAX / max(rgb.shape[:2]))
    if f < 1.0:   # 큰 원본(2752 × 1536 …)은 줄여 읽는다 — 칸은 결국 240으로 줄고, 배경 지우기가 원본 크기로는 장수 하나에 1분이 넘었다
        rgb = np.asarray(Image.fromarray(rgb).resize((round(rgb.shape[1] * f), round(rgb.shape[0] * f)), Image.LANCZOS))
    magic = path.stem.endswith("_마법")
    outline = outline and path.stem.split("_")[0] not in OUTLINE_SKIP
    args = (f * f, path.stem in TINT_KEEP, (OUTLINE_R_MAGIC if magic else OUTLINE_R) * OUTLINE_ON * outline, not magic)
    panels = bg_panels(rgb)
    if len(panels) > 1:   # 판마다 제 바탕 빛깔로 지운다 — 한 장의 가장자리 가운데값으로는 다른 빛깔 판이 통째로 남았다
        fg = np.concatenate([foreground(np.ascontiguousarray(rgb[:, x0:x1]), *args) for x0, x1 in panels], axis=1)
        for x0, _ in panels[1:]:   # 판 경계의 몇 px(빛깔이 섞인 이음매)는 바탕
            fg[:, max(0, x0 - 3):x0 + 3] = False
    else:
        fg = foreground(rgb, *args)
    ys = cuts(fg.sum(1), rows)
    cells = []
    for r in range(rows):
        band = fg[ys[r]:ys[r + 1]]
        xs = cuts(band.sum(0), cols)
        if path.stem in SPLIT_BY_PART:
            # 덩어리째 칸에 — 덩어리마다 픽셀이 가장 많이 든 칸으로(옆 칸까지 뻗은 창날이 그 칸에 딸려 가지 않게)
            lab, n = ndimage.label(band, structure=np.ones((3, 3)))
            home = np.zeros(n + 1, int)
            for k in range(1, n + 1):
                cnt = [int((lab[:, xs[c]:xs[c + 1]] == k).sum()) for c in range(cols)]
                home[k] = int(np.argmax(cnt))
            im = rgb[ys[r]:ys[r + 1]]
            for c in range(cols):
                m = (lab > 0) & (home[lab] == c)
                yy, xx = np.nonzero(m)
                rgba = np.dstack([im, (m * 255).astype(np.uint8)])
                cells.append(rgba[yy.min():yy.max() + 1, xx.min():xx.max() + 1])
            continue
        if SKIN:
            # 의상(2026-12-28 기획자 — 마초 공격 첫 칸에 옆 칸 망토 끝이 딸려 왔다): 경계를 넘은 덩어리 조각은 그 덩어리가 주로 사는 칸으로.
            # 칸마다 「그 칸에 든 몫」이 `PART_SHARE` 넘는 덩어리만 제 칸 안의 조각을 갖고, 몫이 작은 조각은 덩어리의 집(가장 많이 든 칸)이 갖는다 —
            # 붙어 선 두 사람처럼 양쪽에 크게 걸친 덩어리는 지금처럼 경계에서 자른다
            lab, n = ndimage.label(band, structure=np.ones((3, 3)))
            colof = np.zeros(band.shape[1], int)
            for c in range(cols):
                colof[xs[c]:xs[c + 1]] = c
            cnt = np.zeros((n + 1, cols))
            for c in range(cols):
                cnt[:, c] = np.bincount(lab[:, xs[c]:xs[c + 1]].ravel(), minlength=n + 1)
            share = cnt / np.maximum(cnt.sum(1, keepdims=True), 1)
            home = cnt.argmax(1)
            pc = np.broadcast_to(colof, band.shape)
            im = rgb[ys[r]:ys[r + 1]]
            for c in range(cols):
                own = share[lab, pc] >= PART_SHARE
                m = (lab > 0) & (((pc == c) & own) | ((pc != c) & ~own & (home[lab] == c)))
                yy, xx = np.nonzero(m)
                rgba = np.dstack([im, (m * 255).astype(np.uint8)])
                cells.append(rgba[yy.min():yy.max() + 1, xx.min():xx.max() + 1])
            continue
        for c in range(cols):
            m = fg[ys[r]:ys[r + 1], xs[c]:xs[c + 1]]
            im = rgb[ys[r]:ys[r + 1], xs[c]:xs[c + 1]]
            rgba = np.dstack([im, (m * 255).astype(np.uint8)])
            yy, xx = np.nonzero(m)
            cells.append(rgba[yy.min():yy.max() + 1, xx.min():xx.max() + 1])
    return cells

# ───────────────────────────── 맞추기 ─────────────────────────────

# ───────────────────────────── 머리 크기 ─────────────────────────────
# 크기의 기준은 머리다(2026-11-25 기획자 — 칼을 휘둘러 그림 면적이 커지는 장에서 사람이 작아졌다). 몸 덩어리 키는
# 치켜든 칼 · 뻗은 창까지 키로 재서(이동 · 공격) 그만큼 사람을 줄였고, 칸 밖으로 나간 칼은 장 전체를 또 줄였다
# (관우 · 기령 · 조조 공격 머리 0.85배 안팎). 기준 자세의 머리를 SIFT 특징점으로 원본 칸에서 찾아 닮음 변환의 배율을 잰다 —
# Gemini가 다시 그린 머리라도 투구 · 얼굴 무늬가 같아 맞는 점이 수십~수백 개 잡힌다. 맞는 점이 적은 칸(쓰러지며 기운 머리,
# 웅크린 정면)은 안 믿고, 믿을 칸이 하나도 없는 장은 예전처럼 몸 키(+ 손 보정)로 잰다.
HEAD_UP = 3          # 특징점을 잡기 전에 키우는 배 — 240 해상도의 머리는 100px 안팎이라 그대로는 점이 적다
HEAD_INLIERS = 12    # 이만큼 이상 맞아야 그 칸의 머리 배율을 믿는다(실측: 맞는 칸 19~280 · 틀린 칸 2~11)
HEAD_TILT = 30        # 도 — 이보다 기운 머리 측정은 버린다(누운 칸의 눌린 얼굴)
_SIFT = None


def _gray8(rgba: np.ndarray) -> np.ndarray:
    import cv2
    a = rgba[..., 3:4].astype(np.float32) / 255.0
    g = (rgba[..., :3].astype(np.float32) * a).mean(-1) + (1.0 - a[..., 0]) * 128.0   # 바탕은 중간 회색
    g = np.clip(g, 0, 255).astype(np.uint8)
    return cv2.resize(g, None, fx=HEAD_UP, fy=HEAD_UP, interpolation=cv2.INTER_CUBIC)


def head_crop(base_rgba: np.ndarray) -> np.ndarray:
    """기준 자세의 머리 — 몸통 줄(가는 무기를 뺀 줄)의 위 45%."""
    m = body_of(base_rgba[..., 3])
    w = m.sum(1)
    rows = np.nonzero(w >= w.max() * BODY_ROW)[0]
    top, bot = int(rows.min()), int(rows.max())
    hb = top + int((bot - top) * 0.45)
    xs = np.nonzero(m[top:hb].any(0))[0]
    return base_rgba[max(0, top - 6):hb, max(0, xs.min() - 6):xs.max() + 7]


def feats(img: np.ndarray) -> tuple:
    """SIFT 특징점 — 같은 그림을 여러 머리와 견줄 때 한 번만 잰다(2026-11-29, 장수 하나에 같은 칸을 열 번 넘게 쟀다)."""
    import cv2
    global _SIFT
    if _SIFT is None:
        _SIFT = cv2.SIFT_create()
    return _SIFT.detectAndCompute(_gray8(img), None)


def head_ratio(head, frame) -> tuple[float | None, int]:
    """frame 속 머리가 head의 몇 배인지(같은 해상도로 놓인 둘) — (배율, 맞는 점 수). 못 재면 (None, 점 수).
    둘 다 그림이거나 `feats()`가 낸 특징점."""
    import cv2
    ka, da = feats(head) if isinstance(head, np.ndarray) else head
    kb, db = feats(frame) if isinstance(frame, np.ndarray) else frame
    if da is None or db is None or len(ka) < 4 or len(kb) < 4:
        return None, 0
    pairs = cv2.BFMatcher().knnMatch(da, db, k=2)
    good = [p[0] for p in pairs if len(p) == 2 and p[0].distance < 0.8 * p[1].distance]
    if len(good) < 4:
        return None, len(good)
    pa = np.float32([ka[g.queryIdx].pt for g in good])
    pb = np.float32([kb[g.trainIdx].pt for g in good])
    M, inl = cv2.estimateAffinePartial2D(pa, pb, method=cv2.RANSAC, ransacReprojThreshold=6)
    if M is None:
        return None, 0
    n = int(inl.sum())
    # 크게 기운 머리(쓰러져 누운 칸)는 옆으로 눌린 얼굴이라 배율이 틀린다 — 주연 피격이 그 한 칸으로 ×1.23이 됐다(2026-11-27)
    if abs(np.degrees(np.arctan2(M[1, 0], M[0, 0]))) > HEAD_TILT:
        return None, n
    return (float(np.hypot(M[0, 0], M[1, 0])) if n >= HEAD_INLIERS else None), n


TOP_BAND = 0.06   # 꼭대기 띠의 두께(몸 키에 대한 비) — 면류관 판만 들어오게


def top_of(alpha: np.ndarray) -> tuple[float, float]:
    """몸의 꼭대기 — (꼭대기 띠의 가로 가운데, 꼭대기 줄). `ANCHOR_HEAD`가 주인공 자리를 잡는다."""
    m = body_of(alpha)
    ys = np.nonzero(m.any(1))[0]
    top, bot = int(ys.min()), int(ys.max())
    band = m[top:top + max(2, round((bot - top) * TOP_BAND))]
    xs = np.nonzero(band.any(0))[0]
    return (float(xs.min() + xs.max()) / 2, float(top))


def resized(cell: np.ndarray, scale: float) -> Image.Image:
    h, w = cell.shape[:2]
    nw, nh = max(1, round(w * scale)), max(1, round(h * scale))
    return Image.fromarray(cell, "RGBA").convert("RGBa").resize((nw, nh), Image.LANCZOS).convert("RGBA")


# ───────────────────────────── 사람 키 · 몸통 ─────────────────────────────
# 크기와 자리의 기준은 「사람」이다(2026-11-29 기획자) — 머리 크기만 맞추면 Gemini가 몸을 길게 그린 칸에서 키가 순간 커졌고,
# 몸 덩어리 전체의 무게 중심에 놓으면 휘두른 칼 · 뻗은 창 쪽으로 몸이 이리저리 밀렸다. 몸 덩어리를 원판으로 열어(opening)
# 가는 것(무기 · 창대 · 치켜든 팔 끝 · 효과 줄기)을 떼어 낸 「몸통」으로 잰다 — 키는 몸통 꼭대기(머리 · 투구)부터 발까지,
# 가로 자리는 몸통의 무게 중심.
CORE_K = 0.055      # 여는 원판의 반지름 — 몸 덩어리 넓이의 제곱근에 대한 비(무기 길이에 덜 흔들린다)
UPRIGHT = 0.9       # 몸통 키 ÷ 폭이 이 이상이면 「선 칸」 — 키로 배율을 잰다(쓰러져 누운 칸 · 엎드린 칸은 안 잰다)


def _disk(r: float) -> np.ndarray:
    r = max(1, int(round(r)))
    y, x = np.ogrid[-r:r + 1, -r:r + 1]
    return x * x + y * y <= r * r


CORE_PART = 0.2     # 열고 남은 덩어리 중 가장 큰 것의 이만큼 이상은 다 몸통 — 목이 가늘면 머리가 떨어져 나간다(장막 이동: 머리를
                    # 빼고 키를 재 몸이 1.7배로 커졌다). 철퇴 공 · 도끼날 같은 무기 덩어리는 이보다 작다


def core_of(alpha: np.ndarray) -> np.ndarray:
    """몸통 — 가장 큰 덩어리를 원판으로 열고 남은 큰 덩어리들."""
    m = body_of(alpha)
    c = ndimage.binary_opening(m, structure=_disk(np.sqrt(m.sum()) * CORE_K))
    lab, n = ndimage.label(c)
    if n == 0:
        return m
    sizes = ndimage.sum(np.ones_like(lab), lab, range(1, n + 1))
    return np.isin(lab, np.nonzero(sizes >= sizes.max() * CORE_PART)[0] + 1)


def person(alpha: np.ndarray) -> dict:
    """사람 — 키(몸통 꼭대기 ~ 발), 몸통 가로 중심, 선 칸인가, 든 것의 쪽(-1 왼 · 0 없음 · +1 오른)."""
    c = core_of(alpha)
    m = body_of(alpha)
    ys, xs = np.nonzero(c)
    top, bot = int(ys.min()), int(np.nonzero(m.any(1))[0].max())   # 발은 몸 덩어리의 바닥(발끝이 가늘어 몸통에서 빠진다)
    cw = int(xs.max() - xs.min() + 1)
    # 든 것 — 몸통 밖의 몸 덩어리(무기 · 부채 …)가 몸통 중심의 어느 쪽에 몰려 있나
    rest = m & ~ndimage.binary_dilation(c, iterations=2)
    side = 0
    if rest.sum() > 0.04 * m.sum():
        d = (float(np.nonzero(rest)[1].mean()) - float(xs.mean())) / cw
        side = 0 if abs(d) < 0.15 else (1 if d > 0 else -1)
    return {"h": float(bot - top + 1), "cx": float(xs.mean()), "top": float(top), "area": float(c.sum()),
            "upright": (bot - top + 1) / cw >= UPRIGHT, "side": side}


def scale_about(img: np.ndarray, cx: float, foot: float, k: float | tuple[float, float]) -> np.ndarray:
    """칸을 (cx, foot)을 축으로 k배(둘이면 가로 · 세로) — 넘치는 것은 잘린다(`CELL_SCALE`)."""
    kx, ky = k if isinstance(k, tuple) else (k, k)
    h, w = img.shape[:2]
    im = Image.fromarray(img, "RGBA").resize((round(w * kx), round(h * ky)), Image.LANCZOS)
    out = Image.new("RGBA", (w, h))
    out.paste(im, (round(cx - cx * kx), round(foot - foot * ky)))
    return np.asarray(out)


def shift_img(img: np.ndarray, dx: int, dy: int) -> np.ndarray:
    """칸을 (dx, dy)만큼 옮긴다 — 밀려 나간 곳은 비운다(`CELL_NUDGE`)."""
    h, w = img.shape[:2]
    out = np.zeros_like(img)
    out[max(0, dy):min(h, h + dy), max(0, dx):min(w, w + dx)] = img[max(0, -dy):min(h, h - dy), max(0, -dx):min(w, w - dx)]
    return out


# 몸 층과 그림자 층 — 칸을 놓은 뒤에 몸만 손보려면(`CELL_SCALE` · `CELL_NUDGE`) 그림자를 떼어 둬야 한다. 놓은 칸의 id로 찾는다
LAYERS: dict[int, tuple[np.ndarray, np.ndarray, np.ndarray]] = {}   # id → (몸, 그림자, 그 칸) — 칸을 들고 있어 id가 재사용되지 않는다


def over_shadow(body: np.ndarray, sh: np.ndarray) -> np.ndarray:
    """몸 층(RGBA)을 그림자 알파(0 ~ 1) 위에 — `place()`의 합성과 같다."""
    c = body.astype(np.float32)
    al = c[..., 3] / 255.0
    out_a = al + sh * (1.0 - al)
    rgb = c[..., :3] * al[..., None] / np.maximum(out_a, 1e-5)[..., None]
    return np.dstack([rgb, out_a * 255.0]).round().clip(0, 255).astype(np.uint8)


def retouch(frame: np.ndarray, fn) -> np.ndarray:
    """놓은 칸의 몸 층에만 fn을 걸고 그림자 위에 다시 얹는다. 몸 층을 모르는 칸(stub)은 칸째 건다."""
    got = LAYERS.get(id(frame))
    if got is None or got[2] is not frame:
        return fn(frame)
    body, sh, _ = got
    nb = fn(body)
    out = over_shadow(nb, sh)
    LAYERS[id(out)] = (nb, sh, out)
    return out


def body_alpha(frame: np.ndarray) -> np.ndarray:
    """칸의 몸 알파 — 그림자를 뺀 것(몸 층을 모르면 칸째)."""
    got = LAYERS.get(id(frame))
    return (got[0] if got and got[2] is frame else frame)[..., 3]


def mirror_about(img: np.ndarray, cx: float) -> np.ndarray:
    """좌우 반전 — 축은 몸통 중심 `cx`(칸 가운데로 뒤집으면 몸이 옆으로 옮겨 다른 칸과 어긋난다). 밀려 나간 곳은 비운다."""
    w = img.shape[1]
    shift = int(round(2 * cx - (w - 1)))
    f = img[:, ::-1]
    out = np.zeros_like(img)
    if shift >= 0:
        out[:, shift:] = f[:, :w - shift]
    else:
        out[:, :w + shift] = f[:, -shift:]
    MIRRORED[id(out)] = (img, cx, out)
    return out


# 뒤집은 칸의 뒤집기 전 그림 — 뒤집으며 칸 밖으로 밀려 잘린 무기 끝을 옮길 때 되살린다(관우 피격 14칸 언월도, 2026-12-28)
MIRRORED: dict[int, tuple] = {}


# 칸 바닥까지 내리는 칸 — (이름, 동작) → 그 장의 칸 자리들. 몸 대신 **가장 낮은 것**(땅을 짚은 창끝)을 칸 바닥에 —
# 창끝이 발보다 아래로 그려져 창끝을 바닥에 놓으면 창을 타고 떠 있는 듯했다(축융 평상 3, 검토 문서 H, 2026-12-01)
# 한 장 안에서 칸마다 크기를 맞추는 장 — 보통은 한 장에 배율 하나(동작의 몸짓으로 키가 바뀌어도 그대로 둔다)
EVEN_SIZE = {("경무", "마법"), ("기령", "마법"), ("맹달", "마법")}
DROP_BOTTOM: dict[tuple[str, str], set[int]] = {("축융", "평상"): {2}}


def place(cell: np.ndarray, scale: float, anchor_x: float, foot: float, rec: dict, shadow_x: float, shadow_w: float,
          head_anchor: tuple[float, float] | None = None, floor_all: bool = False, drop: bool = False) -> np.ndarray:
    """원본 칸을 배율대로 줄여 칸에 — 몸 바닥은 기준 자세의 발 자리, **몸통 중심은 기준 자세의 몸통 중심**(2026-11-29 — 휘두른
    무기로 몸이 밀리지 않게, 쓰러지는 칸도 제자리에서). 칸 밖으로 나가는 것은 잘리고 그 양을 rec에 남긴다 — 안쪽으로 밀어
    넣지 않는다(밀면 몸이 옆으로 튄다)."""
    im = resized(cell, scale)
    a = np.asarray(im)
    p = person(a[..., 3])
    # 바닥은 큰 덩어리 전부에서 — 쓰러져 누운 칸은 몸이 여러 덩어리로 나뉜다(2026-11-25, 공융 · 만총 피격 마지막 칸)
    lab, n = ndimage.label(a[..., 3] > 160)
    sizes = ndimage.sum(np.ones_like(lab), lab, range(1, n + 1))
    # 피격(`floor_all`)은 떨어뜨린 무기 · 두루마리까지 — 누운 몸보다 아래에 놓인 것이 칸 밖으로 빠졌다(허유 · 주비 마지막 칸)
    big = np.isin(lab, np.nonzero(sizes >= sizes.max() * (0.01 if floor_all else 0.08))[0] + 1)
    bottom = float(np.nonzero(big.any(1))[0].max())
    ox, oy = round(anchor_x - p["cx"]), round(foot - bottom)
    if drop:
        oy = CELL_H - 1 - int(np.nonzero((a[..., 3] > 24).any(1))[0].max())
    if head_anchor is not None:   # `ANCHOR_HEAD` — 주인공 꼭대기를 (평상 자세의) 그 자리에
        tx, ty = top_of(a[..., 3])
        ox, oy = round(head_anchor[0] - tx), round(head_anchor[1] - ty)
    vis = a[..., 3] > 24
    yy, xx = np.nonzero(vis)
    rec["over"] = [max(0, -(ox + int(xx.min()))), max(0, ox + int(xx.max()) + 1 - CELL_W),
                   max(0, -(oy + int(yy.min()))), max(0, oy + int(yy.max()) + 1 - CELL_H)]   # 왼 · 오른 · 위 · 아래
    total = float(a[..., 3].sum())
    x0, y0 = max(0, -ox), max(0, -oy)
    x1, y1 = min(im.width, CELL_W - ox), min(im.height, CELL_H - oy)
    kept = float(a[y0:y1, x0:x1, 3].sum()) if x1 > x0 and y1 > y0 else 0.0
    rec["lost"] = round(100 * (1.0 - kept / max(total, 1.0)), 2)
    canvas = Image.new("RGBA", (CELL_W, CELL_H))
    if x1 > x0 and y1 > y0:
        canvas.alpha_composite(im.crop((x0, y0, x1, y1)), (ox + x0, oy + y0))
    # 발밑 그림자 — 지금 자세에는 있고 Gemini 칸에는 없다(프롬프트가 막는다). 크기는 장수의 평상 자세 폭으로 하나
    body = np.asarray(canvas)
    sh = np.pad(shadow_layer((CELL, CELL_W), shadow_x, FOOT_SQ, shadow_w), ((HEAD, 0), (0, 0)))
    out = over_shadow(body, sh)
    LAYERS[id(out)] = (body, sh, out)
    PLACED[id(out)] = (im, ox, oy, sh, out)
    return out


# 놓은 칸의 잘리기 전 그림 — 놓은 뒤 옮길 때(의상 머리 맞춤) 칸 밖으로 잘렸던 무기 끝을 되살린다(관우 피격 언월도, 2026-12-28)
PLACED: dict[int, tuple] = {}


def move_cell(frame: np.ndarray, dx: int) -> np.ndarray:
    """칸을 가로로 dx 옮긴다 — `place()`로 놓은 칸이면 잘리기 전 그림에서 다시 놓고(그림자도 함께), 아니면 칸째 민다."""
    got = PLACED.get(id(frame))
    if got is None or got[4] is not frame:
        mir = MIRRORED.get(id(frame))
        if mir is not None and mir[2] is frame:   # 뒤집은 칸 — 축을 dx/2 옮겨 다시 뒤집으면 잘렸던 끝이 돌아온다
            return mirror_about(mir[0], mir[1] + dx / 2)
        return shift_img(frame, dx, 0)
    im, ox, oy, sh, _ = got
    ox += dx
    x0, y0 = max(0, -ox), max(0, -oy)
    x1, y1 = min(im.width, CELL_W - ox), min(im.height, CELL_H - oy)
    canvas = Image.new("RGBA", (CELL_W, CELL_H))
    if x1 > x0 and y1 > y0:
        canvas.alpha_composite(im.crop((x0, y0, x1, y1)), (ox + x0, oy + y0))
    body = np.asarray(canvas)
    sh2 = shift_img(sh[..., None], dx, 0)[..., 0]
    out = over_shadow(body, sh2)
    LAYERS[id(out)] = (body, sh2, out)
    PLACED[id(out)] = (im, ox, oy, sh2, out)
    return out


HEAD_CLAMP = 1.15   # 키(피격은 넓이)로 잰 배율이 머리로 잰 배율에서 이만큼 넘게 벗어나면 기록에 「머리와 어긋남」


def motion_frames(name: str, motion: str, base_rgba: np.ndarray, rec: dict, shadow_w: float,
                  refs: list[tuple[tuple, float]], head_anchor: tuple[float, float] | None = None,
                  idle_rgba: np.ndarray | None = None, sig_rgba: np.ndarray | None = None,
                  stem: str | None = None, grid: tuple[int, int] | None = None) -> list[np.ndarray] | None:
    """refs — 머리를 찾을 기준 머리들(머리 특징점, 이 동작 기준 자세 머리에 대한 크기 비).
    stem · grid — 칸 하나만 받은 그림(`{이름}_칸{N}`)을 그 칸의 동작 기준으로 놓을 때."""
    stem = stem or f"{name}_{motion}"
    path = None
    special = False
    if motion in SPECIAL_GRID and grid is None:   # `{이름}_공격(전용)` 세 칸(셋째가 공격 자세) · `_피격(전용)` 네 칸(첫째가 피격 자세)
        path = next((p for d in (SRC, DONE) for p in (d / f"{stem}{ATK_SPECIAL}.{e}" for e in EXTS) if p.exists()), None)
        special = path is not None
    path = path or next((p for d in (SRC, DONE) for p in (d / f"{stem}.{e}" for e in EXTS) if p.exists()), None)
    if path is None:
        return None
    if MOTION_COPY and motion in SPECIAL_GRID and grid is None:
        special = True   # 이름에 `(전용)`이 없어도 그 꼴이다
    rows, cols = SPECIAL_GRID[motion] if special else grid or GRID_FOR.get((name, motion), GRID[motion])
    trust = grid is not None or (name, motion) in TRUST
    if grid is None and (name, motion) in R2_PENDING and path.stat().st_mtime < R2_PENDING[(name, motion)]:
        rows, cols = GRID[motion]   # 2차 그림이 아직 안 왔다 — 옛 그림을 옛 꼴로
        trust = False
    cells = split_cells(path, rows, cols)
    # 방향 — 기준 자세와 견줘 반전이 더 닮은 칸이 많으면 그 장 전체를 뒤집는다(재작업 그림은 안 건다 — `TRUST`)
    sig = signature(base_rgba if sig_rgba is None else sig_rgba)   # 뒤집기 전 기준 자세 — `TURN`은 그 결과에 더하는 표다
    # 판정은 외곽선을 되살리기 전 칸으로 한다 — 되살린 외곽선에 판정이 바뀌어 맞춰 둔 장이 뒤집혔다(검토 문서 J, 2026-12-03).
    # 손으로 맞춘 표(`TURN` · `NO_FLIP` · `CELL_TURN`)가 모두 그 판정 위에 서 있다
    judge = split_cells(path, rows, cols, outline=False) if OUTLINE_ON and not trust else cells
    if len(judge) != len(cells):
        judge = cells
    flips = sum(float((signature(c) * sig).mean()) < float((signature(c[:, ::-1]) * sig).mean()) for c in judge)
    flip = flips * 2 > len(cells) and (name, motion) not in NO_FLIP and not trust
    if "사이" in TURN.get(name, {}).get(motion, []) and not trust and not SKIN:
        flip = not flip
        rec["turn"] = True
    if flip:
        cells = [np.ascontiguousarray(c[:, ::-1]) for c in cells]
    # 사람 키 — 선 칸들의 「기준 자세 키 ÷ 칸 키」 가운데값. 한 장에 배율 하나.
    # 피격은 키가 뜻이 없다(비틀거리다 쓰러진다) — 몸통 넓이의 비로 잰다(눕든 서든 몸의 넓이는 그대로다. 첫 칸 키로 쟀더니
    # 동탁 피격이 두 배 가까이 커졌다 — 기준인 피격 자세는 몸을 숙였고 첫 칸은 팔을 벌리고 섰다)
    base = person(base_rgba[..., 3])
    ps = [person(c[..., 3]) for c in cells]
    if motion == "피격":
        pool = list(range(len(ps)))
        s_height = float(np.median([np.sqrt(base["area"] / q["area"]) for q in ps]))
        # 첫 칸이 아직 서 있으면 그 키를 평상 자세의 키와도 견준다 — 넓이는 몸통에서 팔이 빠지고 안 빠지고에 흔들린다(동탁 피격:
        # 피격 자세는 팔을 뻗고 숙였고 첫 칸은 팔을 벌리고 섰다 — 넓이로는 1.2배 크고 키로는 0.8배 작았다). 둘의 기하평균
        if idle_rgba is not None and ps[0]["upright"]:
            s_height = float(np.sqrt(s_height * person(idle_rgba[..., 3])["h"] / ps[0]["h"]))
    else:
        pool = [i for i, q in enumerate(ps) if q["upright"]] or list(range(len(ps)))
        s_height = float(np.median([base["h"] / ps[i]["h"] for i in pool]))
    # 머리 크기 — 키로 놓아 본 칸에서 머리가 기준 자세의 몇 배인지(맞는 점이 넉넉한 칸만)
    ratios = []
    for c in cells:
        ff = feats(np.asarray(resized(c, s_height)))
        tries = [(head_ratio(h, ff), k) for h, k in refs]
        (r, _), k = max(tries, key=lambda t: t[0][1])
        ratios.append(r * k if r is not None else None)
    sure = [r for r in ratios if r is not None and 0.5 < r < 2.0]
    s_head = s_height / float(np.median(sure)) if sure else None
    scale, how = s_height, "넓이" if motion == "피격" else "키"
    if s_head is not None and not s_head / HEAD_CLAMP <= scale <= s_head * HEAD_CLAMP:
        # 머리는 기록만 한다 — 크기는 언제나 사람 키(2026-11-29 기획자). 「어긋나면 작은 쪽」도 해 봤는데 송헌 평상에서 틀린 머리
        # 쪽을 골라 사람이 작아졌다(장막 이동이 그 규칙이 필요했던 까닭은 몸통에서 머리가 떨어져 나간 것이었고 `CORE_PART`가 고쳤다)
        how += "(머리와 어긋남)"
    mul = FIXES.get((name, motion))
    if mul:
        scale *= mul
        how += f" · 손 보정 ×{mul}"
    rec.update(cells=len(cells), flip=flip, turn=rec.get("turn", False), scale=round(scale, 4), s_height=round(s_height, 4),
               s_head=round(s_head, 4) if s_head else None, how=how, head_cells=len(sure),
               pool=len(pool), cell=[{} for _ in cells])
    foot = float(np.nonzero(body_of(base_rgba[..., 3]).any(1))[0].max())
    shadow_x = measure(body_of(base_rgba[..., 3]))[1]   # 지금 자세에 구워진 그림자와 같은 자리
    anchor_x = base["cx"]
    if motion == "공격" and grid is None and (trust or special) and idle_rgba is not None:
        # 새 공격 세 장은 평상 자세의 몸통 중심에 — 옛 공격 자세(앞으로 뛰어든 자세)에 맞추면 평상 → 공격 첫 칸에서 몸이
        # 뒤로 30 ~ 66px 물러났다(창 장수, 검토 문서 H 「창 공격이 뒤로 밀린다」, 2026-12-01). 셋째 칸이 그 자세를 대신하니 옛 자리를 따를 까닭이 없다
        anchor_x = person(idle_rgba[..., 3])["cx"]
        shadow_x = measure(body_of(idle_rgba[..., 3]))[1]
        rec["anchor"] = "평상"
    if head_anchor is not None:
        shadow_x = head_anchor[0]
    drops = DROP_BOTTOM.get((name, motion), set()) if grid is None else set()
    each = [1.0] * len(cells)
    if (name, motion) in EVEN_SIZE and grid is None:
        # 칸마다 키를 가운데값에 — Gemini가 마법 앞 두 장을 크게 그렸다(경무 · 기령 · 맹달, 검토 문서 H, 2026-12-01)
        med = float(np.median([q["h"] for q in ps]))
        each = [med / q["h"] for q in ps]
        rec["each"] = [round(e, 3) for e in each]
    return [place(c, scale * each[i], anchor_x, foot, rec["cell"][i], shadow_x, shadow_w, head_anchor, motion == "피격", i in drops)
            for i, c in enumerate(cells)]

# ───────────────────────────── 장수 하나 ─────────────────────────────

# ───────────────────────────── 든 것의 손 · 칸 순서 ─────────────────────────────
# 오른손에 든 것이 다음 칸에 왼손으로 갔다가 다시 오른손으로 오면 동작이 튄다(2026-11-29 기획자 — 고개 방향보다 이것이 먼저).
# 칸마다 「몸통 밖의 몸 덩어리(든 것)가 몸통의 어느 쪽에 있나」를 재고, 화면이 트는 순서(`client/src/battle/animSheet.ts`의
# `ANIM`)에서 쪽이 바뀌는 횟수가 가장 적은 칸 순서를 고른다. 바뀌는 횟수가 지금 순서보다 **줄 때만** 바꾼다(같으면 Gemini가
# 그린 순서 — 동작의 이야기 — 를 지킨다). 손으로 정한 순서(`ORDER`)가 있으면 그것이 이긴다.
# **지금은 기록만 한다**(`order_hint`) — 아래 `build()` 참조.
# 동작마다 (지금 자세 칸 → 사이 칸 i)로 이어 붙인 재생 순서. "B"는 기준 자세, 숫자는 사이 칸의 자리
PLAY = {
    "평상": ["B", 0, 1, 2, 0, 1, 2, "B"],       # flourish: 평상 → 1 2 3 1 2 3 → 평상
    "공격": ["B0", 0, 1, "B", 0, 1, "B"],       # windup: 평상 → 7 8 9 7 8 → 9 (B0 = 평상 자세)
    "마법": [0, 1, 2, 3, 0],                    # cast: 10 11 12 13 되풀이
    "피격": ["B", 0, 1, 2],                     # fall: 피격 → 15 16 17
}
FIXED = {"마법": {0}, "피격": {2}}              # 자리를 안 옮기는 칸 — 책략 첫 칸은 책략 자세(POSE.cast), 쓰러짐 끝은 누운 칸


def hand_flips(seq: list[int]) -> int:
    """쪽(-1 · +1)이 바뀐 횟수 — 0(든 것이 안 보임)은 건너뛰고 앞뒤를 잇는다."""
    s = [v for v in seq if v]
    return sum(a != b for a, b in zip(s, s[1:]))


def best_order(motion: str, sides: list[int], base_side: int, idle_side: int) -> tuple[int, ...] | None:
    import itertools
    play = PLAY.get(motion)
    if play is None:
        return None
    n = len(sides)
    fixed = FIXED.get(motion, set())
    free = [k for k in range(n) if k not in fixed]

    def cost(order):
        return hand_flips([base_side if t == "B" else idle_side if t == "B0" else sides[order[t]] for t in play])
    now = tuple(range(n))
    best, best_c = now, cost(now)
    for perm in itertools.permutations(free):
        order = list(range(n))
        for k, v in zip(free, perm):
            order[k] = v
        c = cost(tuple(order))
        if c < best_c:
            best, best_c = tuple(order), c
    return best if best != now else None


EDGE_BAND = 12      # 옆 칸 경계 줄을 찾는 가장자리 띠(240 칸)


def clean_pose(p: np.ndarray) -> np.ndarray:
    """지금 자세 칸에 떨어져 있는 가는 세로줄을 지운다 — 액션 시트에 옆 칸 경계가 점선으로 딸려 온 칸(노숙 · 감녕 피격,
    검토 문서 C, 2026-12-01). 몸과 안 붙은 폭 4px 이하의 조각들이 한 세로줄에 모여 합쳐 40px 넘게 늘어선 것만(점선은 점 하나하나가
    따로 떨어진 조각이다). 칸(240) 양쪽 가장자리 띠(`EDGE_BAND`) 안의 줄만 본다."""
    lab, n = ndimage.label(p[..., 3] > 0, structure=np.ones((3, 3)))
    if n < 2:
        return p
    thin = [(k, sl) for k, sl in enumerate(ndimage.find_objects(lab), 1)
            if sl[1].stop - sl[1].start <= 4 and (lab[sl] == k).sum() <= 400]
    out = p.copy()
    w = p.shape[1]
    for x in sorted({(sl[1].start + sl[1].stop) // 2 for _, sl in thin}):
        if EDGE_BAND <= x < w - EDGE_BAND:   # 칸 가장자리의 줄만 — 몸 옆의 외곽선 조각은 그대로(법정 평상)
            continue
        col = [(k, sl) for k, sl in thin if abs((sl[1].start + sl[1].stop) // 2 - x) <= 2]
        if sum(sl[0].stop - sl[0].start for _, sl in col) >= 40:
            for k, _ in col:
                out[lab == k] = 0
    return out


def build(o: dict) -> tuple[np.ndarray, dict, list[str]]:
    LAYERS.clear()
    PLACED.clear()
    MIRRORED.clear()
    sheet = np.asarray(Image.open(HD / f"{o['id']}{TAIL}.webp").convert("RGBA"))
    # 지금 다섯 자세(240²) 위 · 양옆에 여백을 얹는다 — 크기 · 발 · 몸통 중심을 재는 기준도 이 칸
    poses = [np.pad(clean_pose(sheet[:, i * CELL:(i + 1) * CELL]), ((HEAD, 0), (SIDE, SIDE), (0, 0))) for i in range(5)]
    report: dict = {"name": o["name"], "id": o["id"], "motion": {}}
    # 그림자 폭의 기준 — 평상 자세 몸 폭(240² 칸). 지금 시트는 원본 몸 폭으로 쟀으니 닮은 크기가 된다
    xs = np.nonzero(body_of(poses[0][..., 3]).any(0))[0]
    shadow_w = float(xs.max() - xs.min() + 1)
    got: dict[str, list[np.ndarray] | None] = {}
    raw = list(poses)                      # 방향 판정은 뒤집기 전 기준 자세와 (`TURN`의 뜻)
    turn = TURN.get(o["name"], {})
    for m, k in BASE.items():
        if "기준" in turn.get(m, []):
            poses[k] = mirror_about(poses[k], person(poses[k][..., 3])["cx"])
    head_f = [feats(head_crop(p)) for p in poses]
    pose_f = [feats(p) for p in poses]
    pose_side = [person(p[..., 3])["side"] for p in poses]
    for m in GRID:
        rec: dict = {}
        report["motion"][m] = rec
        try:
            # 기준 머리들 — 이 동작의 기준 자세 머리(비 1)와, 그 자세에서 크기 비를 잴 수 있는 다른 자세의 머리
            b = BASE[m]
            refs = [(head_f[b], 1.0)]
            for k in range(5):
                if k != b:
                    r, _ = head_ratio(head_f[b], pose_f[k])   # 자세 k 속 머리 ÷ 기준 자세 머리
                    if r is not None and 0.6 < r < 1.6:
                        refs.append((head_f[k], r))
            anchor = top_of(poses[0][..., 3]) if (o["name"], m) in ANCHOR_HEAD else None   # 평상 자세의 꼭대기 자리
            # 의상은 받은 장을 **돌린 뒤의** 기준 자세와 견준다 — `TURN`의 「사이」(옛 그림을 잰 표)를 안 걸므로, 받은 장이 기준 자세를 따른다
            got[m] = motion_frames(o["name"], m, poses[b], rec, shadow_w, refs, anchor, poses[0], poses[b] if SKIN else raw[b])
            if "기준" in turn.get(m, []):
                rec["turn_base"] = True
            if got[m]:
                sides = [person(f[..., 3])["side"] for f in got[m]]
                rec["sides"] = sides
                order = ORDER.get((o["name"], m))
                if order:
                    rec["order"] = list(order)
                    rec["order_by"] = "손"
                elif (o["name"], m) not in GRID_FOR:
                    # 바꾸지 않고 기록만 — 「든 것의 쪽」은 휘두르는 동작(뒤 → 앞)과 손이 바뀐 것을 못 가른다. 자동으로 바꾼 넷
                    # (축융 평상 · 도겸 · 송비 · 여상 공격)이 원래보다 낫다고 할 수 없었다(2026-11-29). 손으로 고를 때 `ORDER`에
                    hint = best_order(m, sides, pose_side[b], pose_side[0])
                    if hint:
                        rec["order_hint"] = list(hint)
                if order:
                    got[m] = [got[m][j] for j in order]
        except Exception as e:   # 한 장이 망가져도 나머지는 굽는다 — 그 동작은 stub
            rec["error"] = f"{type(e).__name__}: {e}"
            got[m] = None
    report["pose_side"] = pose_side
    # 18칸 — 지금 자세로 채워 두고 받은 그림으로 덮는다
    frames: list[np.ndarray] = [poses[fb] for _, _, _, fb in ANIM]
    real: list[str] = []
    for m, g in got.items():
        if not g:
            continue
        mid = MOTION_CELLS[m]
        if len(g) == len(mid):
            targets = list(mid)
        elif len(g) == len(mid) + 1 and m in POSE_CELL:
            # 늘어난 칸이 지금 자세 칸까지 — 공격은 마지막 칸이 공격 자세(9), 이동 · 피격은 첫 칸이 4 · 14
            targets = [*mid, POSE_CELL[m]] if m == "공격" else [POSE_CELL[m], *mid]
        else:
            report["motion"][m]["error"] = f"칸 수가 안 맞는다 — {len(g)}칸"
            continue
        for t, f in zip(targets, g):
            frames[t] = f
        if m == "평상" and o["name"] in FULL_IDLE0:
            frames[0] = g[0]
        real.append(m)
    # 칸 하나만 받은 그림 `{이름}_칸{N}` — 그 칸의 동작 기준으로 놓는다
    for n in range(len(ANIM)):
        m = CELL_MOTION[n]
        rec = {}
        try:
            one = motion_frames(o["name"], m, poses[BASE[m]], rec, shadow_w, [(head_f[BASE[m]], 1.0)], None, poses[0],
                                raw[BASE[m]], stem=f"{o['name']}_칸{n}", grid=(1, 1))
        except Exception as e:
            report["motion"][f"칸{n}"] = {"error": f"{type(e).__name__}: {e}"}
            continue
        if one:
            report["motion"][f"칸{n}"] = rec
            frames[n] = one[0]
            real.append(m)
    # 검토 문서 E2 · E — 8 ↔ 9, 칸 하나씩 뒤집기(다 놓인 칸에)
    for (nm, n) in GROUND_ERASE:
        if nm == o["name"]:
            f = frames[n].copy()
            band = f[FOOT - GROUND_BAND[0]:FOOT + GROUND_BAND[1]]
            r, g, b = (band[..., k].astype(int) for k in range(3))
            band[(b > r + 25) & (band[..., 3] > 0)] = 0
            frames[n] = f
            report.setdefault("ground_erase", []).append(n)
    if o["name"] in SWAP_89:
        frames[8], frames[9] = frames[9], frames[8]
        report["swap89"] = True
    for (nm, n), k in CELL_SCALE.items():
        if nm == o["name"]:
            frames[n] = retouch(frames[n], lambda b: scale_about(b, person(b[..., 3])["cx"], FOOT, k))
            report.setdefault("cell_scale", {})[n] = k
    for (nm, n), (dx, dy) in CELL_NUDGE.items():
        if nm == o["name"]:
            if dx == "가운데":
                m = CELL_MOTION[n]
                others = [person(body_alpha(frames[j]))["cx"] for j in range(len(ANIM)) if CELL_MOTION[j] == m and j != n]
                dx = float(np.median(others)) - person(body_alpha(frames[n]))["cx"]
            frames[n] = retouch(frames[n], lambda b: shift_img(b, int(round(dx)), int(round(dy))))
            report.setdefault("cell_nudge", {})[n] = [round(float(dx)), round(float(dy))]
    for n in sorted(set(CELL_FLIP.get(o["name"], ())) ^ set(CELL_TURN.get(o["name"], ())) ^ CELL_FLIP2.get(o["name"], set())
                    ^ CELL_FLIP3.get(o["name"], set())):
        frames[n] = mirror_about(frames[n], person(frames[n][..., 3])["cx"])
        report.setdefault("cell_flip", []).append(n)
    if SKIN:
        skin_retouch(o, frames, poses, raw, shadow_w, report)
    return np.concatenate(frames, axis=1), report, sorted(set(real), key=list(GRID).index)


# ───────────────────────────── 의상 손질 (2026-12-28 기획자) ─────────────────────────────

POSE_CELLS = {0: 0, 4: 1, 9: 2, 14: 4}   # 시트 칸 번호 → 지금 다섯 자세의 자리
EDGE_HIT = 3        # 지금 자세가 240 칸 가장자리에 이만큼 넘게 닿았으면 잘린 것
# 의상 꼬마의 손질 표 — 갈래 id → 장수 → 값(기획자가 재생판에서 짚은 것). 지금 꼬마의 표(`CELL_FLIP` …)는 옛 그림을 보고 적은 것이라 안 쓴다
SKIN_CELL_FLIP: dict[str, dict[str, set[int]]] = {"samguk": {   # 칸 하나씩 좌우 뒤집기(몸통 중심 축) — 12-28
    "곽가": {0}, "문추": {0},
    "고람": {14}, "노숙": {14}, "뇌동": {14}, "법정": {14},
    "간옹": {0}, "감녕": {0, 14},
    "관우": {16, 17},
    "마초": {7, 8, 9},   # 전용 공격이 왼쪽을 봤다 — 이동 · 공격은 전원 오른쪽
    # 12-29 비위 ~ 요화
    "비위": {0}, "손권": {0, 7, 8},
    "사마소": {14}, "사마의": {14}, "서상": {14}, "순욱": {14, 7, 8},
    "순우경": {7, 8},
    # 12-30 사마가 ~ 육손
    "우번": {7, 8}, "원소": {15}, "유비": {7, 8, 14}, "육손": {14},
    "이엄": {14}, "이유": {0, 7, 8, 9}, "장료": {14}, "장비": {7, 8, 9}, "장완": {0, 14}, "장임": {14},
    # 12-30 장포 ~ 하후연
    **{nm: {14} for nm in ("전풍", "정보", "제갈근", "제갈량", "조인", "조진", "주창", "하후돈")},
    "축융": {14, 7, 8, 9}, "주태": {17}, "진궁": {7, 8},
    # 12-31 학소 ~ 황충
    "학소": {14}, "허사": {0, 14}, "허저": {7, 8, 9, 14},
}}
SKIN_CELL_SCALE: dict[str, dict[str, dict[int, float | tuple[float, float]]]] = {"samguk": {   # 칸 하나씩 키우기(몸만, 발 자리 축, 둘이면 가로 · 세로) — 12-28
    "마등": {n: 1.1 for n in (0, 1, 2, 3, 10, 11, 12, 13, 15, 16, 17)},
    "방덕": {n: 1.08 for n in (0, 10, 11, 12, 13)} | {0: 1.134, 9: 0.97},   # 1.2 → × 0.9 (12-28 둘째) · 0칸 × 1.05 · 9칸 × 0.97(12-31 확정 뒤)
    "관흥": {4: (0.9, 1.0)},   # 이동 첫 칸이 순간 뚱뚱해 보였다 — 너비만(12-28, 키는 되돌림)
    # 12-29 비위 ~ 요화
    **{nm: {n: 1.05 for n in (1, 2, 3, 5, 6, 7, 8)} for nm in ("심배", "양망", "양수")},
    "사마소": {3: 0.95}, "서서": {9: 0.9},
    "여포": {n: 1.2 for n in range(18)},   # 머리 장식 때문에 전체가 작게 뽑혔다
    # 12-30 사마가 ~ 육손
    "엄안": {n: 1.05 for n in (7, 8, 9)}, "위연": {5: 1.05, 6: 1.05}, "유표": {7: 1.1, 8: 1.1},
    "이엄": {2: 0.97}, "장료": {8: 1.05, 9: 1.05},
    # 12-30 장포 ~ 하후연 — 둘이면 (가로, 세로)
    **{nm: {4: (1.05, 1.0), 5: (1.071, 1.0), 6: (1.05, 1.0)} for nm in ("주태", "태사자")},   # 5칸 1.05 × 1.02(둘째)
    "축융": {4: (1.05, 1.0), 5: (1.1356, 1.0), 6: (1.0815, 1.0)},   # 5칸 1.05 × 1.03 × 1.05 · 6칸 1.03 × 1.05(셋째)
    "정욱": {n: 1.05 for n in (1, 2, 3, 5, 6, 7, 8, 10, 11, 12, 13)},
    "조창": {5: (1.05, 1.0), 6: (1.05, 1.0)},
    "주창": {1: (1.1, 1.0), 2: (1.1, 1.0), 3: (1.1, 1.0), 7: 1.26, 8: 1.26},   # 1.2 × 1.05(둘째)
    "하후돈": {4: (1.0, 1.03), 5: (1.0, 0.95), 6: (1.0, 0.95), 7: 1.1, 8: 1.1, 9: 1.1},
    # 12-31 학소 ~ 황충
    "화웅": {7: 1.1, 8: 1.1, 9: 1.1},
    "허저": {n: 1.05 for n in range(14)},   # 0 ~ 13칸(피격 빼고) — 1.1은 관우 · 장비 · 여포 곁에서 너무 컸다
    "장비": {n: 1.03 for n in range(7)},   # 0 ~ 6칸(평상 · 이동)
}}
# 칸 옮기기(가로 px, − 왼쪽) — 머리 맞춤 뒤에. 놓기 전 그림에서 다시 놓아 잘렸던 끝도 되살린다(`move_cell`)
SKIN_CELL_NUDGE: dict[str, dict[str, dict[int, int | tuple[int, int]]]] = {"samguk": {
    "문빙": {n: -48 for n in (14, 15, 16, 17)},   # 피격이 오른쪽으로 쏠렸다 — 투구 너비(95px)만큼 왼쪽으로 옮겼다가 그 절반을 되돌림(12-28)
    "방덕": {n: -47 for n in (14, 15, 16, 17)} | {7: -14, 8: -43},   # 피격이 오른쪽으로 쏠렸다 — 문빙을 되돌린 만큼(47px) 왼쪽으로(12-28) · 7 · 8칸 앞발을 9칸 앞발에(12-31 전체 검수)
    # 12-29 비위 ~ 요화
    "손견": {n: -43 for n in (14, 15, 16, 17)}, "여몽": {n: -43 for n in (14, 15, 16, 17)} | {10: -6, 11: 4, 12: -12, 13: -8},   # 피격 머리 너비(86px)의 절반 · 마법은 모은 두 손(빛 구슬)을 칸 가운데로
    "여포": {9: 60},   # 9칸 창이 7 · 8칸보다 왼쪽에 — 창 자리를 맞춘다
    "장료": {9: 58},   # 12-30 — 앞발을 7칸에
    "주창": {7: -24, 8: -25, 9: 27},   # 12-30 — 7 ~ 9칸 오른발을 한 자리에, 둘째에 신발 하나(27px)만큼 오른쪽으로 — 발 맞춤은 창 자루 끝을 발로 읽었다
    "축융": {7: 50, 8: -35},   # 12-30 셋째 — 7 · 8칸 앞발을 9칸 앞발(217 ~ 240px)에
    "주태": {7: 21},   # 12-30 둘째 — 7칸 앞발을 8칸 앞발에(발 맞춤은 칼끝을 발로 읽었다)
    "태사자": {7: -43},   # 12-30 — 머리 너비(86px)의 절반, 걸어 나오며 치는 공격
    "이엄": {8: (0, -55), 9: (0, -55)},   # 12-30 — 머리 높이(110px)의 절반만큼 위로
    "헌제": {7: 27, 9: 32},   # 12-31 — 7 · 9칸 앞발(옷자락)을 8칸에 — 발 맞춤은 곁의 병사 발을 읽었다
    "관우": {7: -41, 8: 3, 9: 13},   # 12-31 전체 검수 — 7 · 8칸 앞발을 9칸 앞발에, 셋을 함께 오른쪽으로(9칸 용이 칸 끝에 닿을 때까지 13px) · 7칸은 언월도 끝이 안 잘리게 8px 더
    "마초": {7: -66, 8: 26, 9: 26},   # 12-31 전체 검수 — 7칸 앞발을 8칸 앞발에, 셋을 함께 오른쪽으로(9칸 호랑이가 칸 끝에 닿을 때까지 26px) · 7칸은 창 자루 끝이 안 잘리게 8px 더
}}
# 머리 맞춤 — 칸 → 「평상」(0칸 머리 자리) · 「가운데」(칸 가운데 — 재생판의 가운데 선) · (칸, …)(그 칸들의 오른발 자리 — 맞춘 뒤의). 머리는 0칸의 머리 그림을 본으로 떠 찾는다(`head_at`)
_CAST = {n: "평상" for n in (10, 11, 12, 13)}
SKIN_HEAD_AT: dict[str, dict[str, dict[int, str]]] = {"samguk": {
    "간옹": _CAST, "곽가": _CAST, "노숙": _CAST, "능통": _CAST,   # 마법 네 칸을 이어 틀면 흔들렸다
    "관우": {**_CAST, 16: "가운데", 17: "가운데", 14: (16, 17), 15: (16, 17)},   # 피격이 오른쪽으로 쏠렸다 — 14 · 15는 16 · 17의 오른발 자리에(12-28 5차)
    "문추": {n: "가운데" for n in (0, 1, 2, 3)},                     # 평상이 왼쪽으로 치우쳤다
}}
SKIN_DROP_PART: dict[str, set[tuple[str, int]]] = {"samguk": {("법정", 14),
    ("사마의", 9), ("서황", 9)}}   # 12-29 — 의상 원본에서부터 잘린 검기(몸과 떨어진 조각)   # 몸과 떨어진 큰 조각을 지운다 — 의상 원본에서부터 잘린 두루마리
# 칸의 마젠타 빛 지우기 — 바탕 빛깔로 그린 효과선(제갈량 수레 바퀴, 12-30)
SKIN_PURGE_MAGENTA: dict[str, dict[str, set[int]]] = {"samguk": {"제갈량": {4, 5, 6}}}
DROP_PART_MIN = 500  # 이만큼(px, 408 × 360 칸) 넘는 떨어진 조각만 — 꽃잎 · 반짝이는 남긴다
# 발 맞춤(늦은) — 공격 머리 맞춤 뒤에, 칸 → (칸, …)의 오른발 자리에(12-29 사마사 8칸: 앞발이 7 · 9칸과 어긋났다)
SKIN_FOOT_LATE: dict[str, dict[str, dict[int, tuple]]] = {"samguk": {   # 앞에 "왼"이 있으면 왼발로
    "사마사": {8: (7, 9)},
    "사마가": {8: (7, 9)},   # 12-30 — 8칸이 왼쪽으로 밀렸다, 굽힌 앞발을 7 · 9칸에
    "정봉": {9: ("왼", 8)},   # 12-30 — 9칸 왼발을 8칸 왼발에
    "장료": {3: (1,), 8: (7,)},
    # 12-31 학소 ~ 황충
    "황충": {9: (8,)},   # 9칸 앞발을 8칸 앞발에   # 12-30 — 3 · 8칸이 왼쪽으로 밀렸다(9칸은 칼 궤적 끝을 발로 읽어 옮기기 표로)
}}
# 칸 순서 — 맨 끝에, 새 칸 → 옛 칸(기획자가 재생판의 번호로 짚은 것. 다른 손질은 다 옛 번호로 적는다)
SKIN_CELL_ORDER: dict[str, dict[str, dict[int, int]]] = {"samguk": {
    "서황": {8: 7, 9: 8, 7: 9}, "왕보": {8: 7, 9: 8, 7: 9},   # 7 → 8 · 8 → 9 · 9 → 7
    "서상": {8: 9, 9: 8}, "양수": {8: 9, 9: 8},
    "손견": {7: 9, 9: 7},
    "순유": {7: 8, 8: 7}, "양회": {7: 8, 8: 7},
    "유엽": {8: 7, 9: 8, 7: 9},   # 12-30 — 9 → 7 · 7 → 8 · 8 → 9
    "이적": {9: 7, 7: 8, 8: 9},   # 12-30 — 7 → 9 · 8 → 7 · 9 → 8
    "장로": {8: 9, 9: 8}, "장송": {8: 9, 9: 8}, "장수": {8: 9, 9: 8},
    "전풍": {8: 9, 9: 8}, "조인": {8: 9, 9: 8},   # 12-30
}}
EDGE_ROOM = 6       # 머리 맞춤으로 옮긴 칸이 칸 가장자리에서 이만큼은 떨어져야 한다 — 닿으면 넓은 칸(관우 · 마초)이라 옮기지 않는다


def head_x(alpha: np.ndarray) -> float:
    """머리 가로 중심 — 몸통(가는 무기를 뺀 것)의 위쪽 30% 띠."""
    c = core_of(alpha)
    ys, _ = np.nonzero(c)
    top, h = int(ys.min()), int(ys.max() - ys.min() + 1)
    return float(np.nonzero(c[top:top + max(1, int(h * 0.3))])[1].mean())


def _gray(f: np.ndarray) -> np.ndarray:
    a = f[..., 3:4].astype(np.float32) / 255.0
    return (f[..., :3].astype(np.float32) * a + 128.0 * (1.0 - a)).mean(-1).astype(np.float32)


def right_foot_x(alpha: np.ndarray) -> float:
    """화면 오른쪽 발의 가로 가운데 — 발바닥 몇 줄 위에서 가장 오른쪽의 짧은 덩어리(땅에 놓인 긴 무기는 뺀다)."""
    a = alpha > 230
    bot = int(np.nonzero(a.any(1))[0].max())
    best = None
    for y in range(bot - 2, bot - 7, -1):
        lab, k = ndimage.label(a[y])
        for i in range(1, k + 1):
            xs = np.nonzero(lab == i)[0]
            if 6 <= len(xs) <= 40 and (best is None or xs.max() > best[1]):
                best = (int(xs.min()), int(xs.max()))
    return (best[0] + best[1]) / 2 if best else float(np.nonzero(a[bot])[0].max())


def head_box(frame: np.ndarray) -> tuple[int, int, int, int]:
    """0칸의 머리 상자(x0, y0, x1, y1) — 몸통 꼭대기에서 키의 30%, 폭은 키의 40%를 머리 가운데(`head_x`)에."""
    al = body_alpha(frame)
    c = core_of(al)
    ys, _ = np.nonzero(c)
    top, h = int(ys.min()), int(ys.max() - ys.min() + 1)
    cx, w = head_x(al), int(h * 0.4)
    return max(0, int(cx - w / 2)), top, min(CELL_W, int(cx + w / 2)), top + int(h * 0.3)


def head_at(frame: np.ndarray, ref: np.ndarray, box: tuple[int, int, int, int]) -> float | None:
    """ref(0칸)의 머리를 frame에서 찾아 그 가로 중심을 낸다 — SIFT 특징점의 닮음 변환(`head_ratio`와 같은 짝짓기). 몸통 띠로 재면
    머리 높이의 효과 · 무기에 끌렸다(관우 마법의 덩굴). 좌우로 돌아선 칸을 위해 거울상 머리와도 견준다. 맞는 점이 모자라면 None."""
    import cv2
    x0, y0, x1, y1 = box
    crop = ref[y0:y1, x0:x1]
    kb, db = feats(frame)
    if db is None or len(kb) < 4:
        return None
    best = None
    for mirror in (False, True):
        c = np.ascontiguousarray(crop[:, ::-1]) if mirror else crop
        ka, da = feats(c)
        if da is None or len(ka) < 4:
            continue
        pairs = cv2.BFMatcher().knnMatch(da, db, k=2)
        good = [q[0] for q in pairs if len(q) == 2 and q[0].distance < 0.8 * q[1].distance]
        if len(good) < 4:
            continue
        pa = np.float32([ka[g.queryIdx].pt for g in good])
        pb = np.float32([kb[g.trainIdx].pt for g in good])
        M, inl = cv2.estimateAffinePartial2D(pa, pb, method=cv2.RANSAC, ransacReprojThreshold=6)
        if M is None:
            continue
        n = int(inl.sum())
        cx, cy = (x1 - x0) / 2 * HEAD_UP, (y1 - y0) / 2 * HEAD_UP
        x = (M[0, 0] * cx + M[0, 1] * cy + M[0, 2]) / HEAD_UP
        if n >= HEAD_MATCH and (best is None or n > best[0]):
            best = (n, float(x))
    return best[1] if best else None


IN_PULL = 10   # 「가운데」 칸이 칸 끝에 닿으면 이만큼까지 안쪽으로 더 당긴다
HEAD_MATCH = 8   # 맞는 점이 이만큼 이상이어야 머리를 찾은 것으로 본다


def outfit_source(name: str) -> Path | None:
    """의상 시트의 원본 그림(`{폴더}/원본` → `반영됨`) — 이름 앞말(`고백신_`)과 다시 받은 번호(`장료4`)를 걷고 찾는다."""
    base = SRC.parent.parent
    for d in (base / "원본", base / "반영됨"):
        for p in sorted(d.glob("*")) if d.exists() else []:
            if p.suffix.lower().lstrip(".") in EXTS and p.stem.split("_")[-1].rstrip("0123456789") == name:
                return p
    return None


def skin_retouch(o: dict, frames: list[np.ndarray], poses: list[np.ndarray], raw: list[np.ndarray], shadow_w: float, report: dict) -> None:
    name = o["name"]
    # ① 잘린 지금 자세 — 의상 시트(240 칸)가 휘두른 궤적 · 무기 끝을 잘랐다(감녕 공격). 의상 원본에서 그 자세를 다시 떠 넓은 칸에 놓는다
    src = None
    for n, k in POSE_CELLS.items():
        if frames[n] is not poses[k]:   # 받은 그림이 이 칸을 대신했다(전용 공격의 셋째 칸)
            continue
        a = raw[k][..., 3]
        sq = a[HEAD:HEAD + CELL, SIDE:SIDE + CELL] > 24
        if max(sq[:, 0].sum(), sq[:, -1].sum(), sq[0].sum()) <= EDGE_HIT:
            continue
        if src is None:
            path = outfit_source(name)
            if path is None:
                report.setdefault("repose", {})[n] = "의상 원본 없음"
                break
            try:
                src = split_cells(path, 1, 5, outline=False)
            except ValueError:   # 칸을 못 찾은 의상 원본(바탕이 다른 색) — 다시 뜨지 않고 지금 칸 그대로
                src = []
            if len(src) != 5:
                report.setdefault("repose", {})[n] = f"의상 원본 칸 {len(src)}개"
                break
        base = person(a)
        foot = float(np.nonzero(body_of(a).any(1))[0].max())
        rec: dict = {}
        f = place(src[k], base["h"] / person(src[k][..., 3])["h"], base["cx"], foot, rec,
                  measure(body_of(a))[1], shadow_w)
        if poses[k] is not raw[k]:   # `TURN`의 「기준」으로 돌린 자세
            f = mirror_about(f, person(body_alpha(f))["cx"])
        frames[n] = f
        report.setdefault("repose", {})[n] = rec.get("lost", 0)
    # ② 손질 표(기획자가 재생판에서 짚은 칸) — 지우기 → 키우기 → 뒤집기, 머리 맞춤보다 먼저(평상 0칸이 머리 맞춤의 기준이다)
    sid = TAIL.lstrip("@")
    for n in SKIN_PURGE_MAGENTA.get(sid, {}).get(name, set()):
        f = frames[n].copy()
        mg = (np.minimum(f[..., 0], f[..., 2]).astype(int) - f[..., 1]) > 40
        f[mg & (f[..., 3] > 0)] = 0
        frames[n] = f
        report.setdefault("purge_magenta", []).append(n)
    for (nm, n) in SKIN_DROP_PART.get(sid, set()):
        if nm == name:
            def drop(b: np.ndarray) -> np.ndarray:
                lab, k = ndimage.label(b[..., 3] > 24, structure=np.ones((3, 3)))
                if k < 2:
                    return b
                s = ndimage.sum(np.ones_like(lab), lab, range(1, k + 1))
                gone = [i + 1 for i in range(k) if s[i] >= DROP_PART_MIN and i != int(np.argmax(s))]
                out = b.copy()
                out[np.isin(lab, gone)] = 0
                return out
            frames[n] = retouch(frames[n], drop)
            report.setdefault("drop_part", []).append(n)
    for n, k in SKIN_CELL_SCALE.get(sid, {}).get(name, {}).items():
        frames[n] = retouch(frames[n], lambda b, k=k: scale_about(b, person(b[..., 3])["cx"], FOOT, k))
        report.setdefault("cell_scale", {})[n] = k
    for n in sorted(SKIN_CELL_FLIP.get(sid, {}).get(name, set())):
        frames[n] = retouch(frames[n], lambda b: mirror_about(b, person(b[..., 3])["cx"]))
        report.setdefault("cell_flip", []).append(n)
    # ③ 표에 적은 칸의 머리를 평상 머리 자리 · 칸 가운데에 — 0칸의 머리 그림을 본으로 찾는다. 0칸을 먼저(「평상」의 기준이 0칸이다)
    want = SKIN_HEAD_AT.get(sid, {}).get(name, {})
    if want:
        ref, box = frames[0], head_box(frames[0])
        hx_ref = (box[0] + box[2]) / 2
        done: dict = {}
        order = sorted(want, key=lambda n: (n != 0, isinstance(want[n], tuple)))   # 다른 칸을 따르는 칸(튜플)은 그 칸들 뒤에
        # 못 찾은 칸은 끝에 한 번 더 — 그사이 옆 칸이 맞춰졌다(아래 옆 칸 맞추기)
        for n in order + [m for m in order if m != 0]:
            if n in done and done[n] != "못 찾음":
                continue
            # 「가운데」는 몸통 머리(`head_x`)로 — 피격 · 평상은 표정이 0칸과 달라 그림 맞추기가 빗나갔다(관우 피격, 12-28).
            # 「평상」(마법)은 0칸 머리 그림으로 — 머리 높이의 효과 · 무기가 몸통 띠를 끌었다
            hx = (right_foot_x(body_alpha(frames[n])) if isinstance(want[n], tuple)
                  else head_x(body_alpha(frames[n])) if want[n] == "가운데"
                  else hx_ref if n == 0 else head_at(frames[n], ref, box))
            if hx is None:   # 0칸과 못 맞으면 이미 맞춘 같은 동작의 옆 칸과(머리가 평상 자리에 있다) — 곽가 마법 10칸
                for m in sorted(done, key=lambda m: abs(m - n)):
                    if m and isinstance(done[m], int) and want.get(m) == want[n] and abs(m - n) <= 3:
                        hx = head_at(frames[n], frames[m], box)
                        if hx is not None:
                            break
            if hx is None:
                done[n] = "못 찾음"
                continue
            target = (float(np.mean([right_foot_x(body_alpha(frames[m])) for m in want[n]])) if isinstance(want[n], tuple)
                      else CELL_W / 2 if want[n] == "가운데" else hx_ref)
            dx = round(target - hx)
            moved = move_cell(frames[n], dx)
            if want[n] == "가운데":   # 칸 끝에 닿은 무기는 IN_PULL px 안에서 안쪽으로 더 — 머리는 가운데에서 그만큼만 비킨다(관우 피격 언월도)
                for _ in range(IN_PULL):
                    xs = np.nonzero((body_alpha(moved) > 24).any(0))[0]
                    step = -1 if xs.max() >= CELL_W - 1 else 1 if xs.min() <= 0 else 0
                    if not step or (xs.max() >= CELL_W - 1 and xs.min() <= 0):
                        break
                    dx += step
                    moved = move_cell(frames[n], dx)
            frames[n] = moved
            done[n] = dx
            if n == 0:   # 0칸이 옮겨졌다 — 본 · 「평상」 자리도 따라간다
                ref, box = frames[0], (box[0] + dx, box[1], box[2] + dx, box[3])
                hx_ref += dx
        report["cast_head"] = done
    attack_head_anchor(frames, report)
    # ⑤ 옮기기 · 발 맞춤 · 순서 — 공격 머리 맞춤 뒤에(앞에 두면 머리 맞춤이 되돌렸다, 여포 9칸 12-29)
    for n, dx in SKIN_CELL_NUDGE.get(sid, {}).get(name, {}).items():
        dx, dy = dx if isinstance(dx, tuple) else (dx, 0)   # (가로, 세로) — 세로는 − 위로(이엄 8 · 9칸, 12-30)
        frames[n] = move_cell(frames[n], dx) if dx else frames[n]
        if dy:   # 몸만 올린다 — 그림자는 바닥에(뛰어오른 칸)
            lay = LAYERS.get(id(frames[n]))
            frames[n] = over_shadow(shift_img(lay[0], 0, dy), lay[1]) if lay and lay[2] is frames[n] else shift_img(frames[n], 0, dy)
        report.setdefault("cell_nudge", {})[n] = [dx, dy] if dy else dx
    for n, ms in SKIN_FOOT_LATE.get(sid, {}).get(name, {}).items():
        foot = right_foot_x
        if ms and ms[0] == "왼":
            foot, ms = (lambda al: al.shape[1] - 1 - right_foot_x(al[:, ::-1])), ms[1:]
        dx = round(float(np.mean([foot(body_alpha(frames[m])) for m in ms])) - foot(body_alpha(frames[n])))
        frames[n] = move_cell(frames[n], dx)
        report.setdefault("foot_late", {})[n] = dx
    order = SKIN_CELL_ORDER.get(sid, {}).get(name, {})
    if order:
        old = list(frames)
        for n, m in order.items():
            frames[n] = old[m]
        report["cell_order"] = order


def attack_head_anchor(frames: list[np.ndarray], report: dict) -> None:
    hx0 = head_x(body_alpha(frames[0]))
    # ④ 공격은 머리를 평상 자세의 머리 자리에 — 몸통 중심으로 놓으면 몸을 젖힌 칸에서 사람이 뒤로 밀려 보였다(가후).
    # 세 칸(7 · 8 · 9)이 다 칸 안에 들 때만 — 하나라도 칸 밖으로 나가면(관우 · 마초의 넓은 마지막 칸) 그 장수는 그대로 둔다
    moves = {}
    for n in (7, 8, 9):
        dx = round(hx0 - head_x(body_alpha(frames[n])))
        xs = np.nonzero((frames[n][..., 3] > 24).any(0))[0]
        if xs.min() + dx < EDGE_ROOM or xs.max() + dx > CELL_W - 1 - EDGE_ROOM or xs.min() == 0 or xs.max() == CELL_W - 1:
            report["head_anchor"] = f"칸 밖 — 그대로({n}칸)"
            return
        moves[n] = dx
    for n, dx in moves.items():
        frames[n] = move_cell(frames[n], dx)
    report["head_anchor"] = moves


def summary(rep: dict) -> str:
    """굽기 기록 한 줄 — 동작마다 배율 · 기준 · 뒤집기 · 순서 · 잘림."""
    out = []
    for m, r in rep["motion"].items():
        if not r:
            continue
        if "error" in r:
            out.append(f"{m}: 실패 — {r['error']}")
            continue
        t = f"{m} ×{r['scale']:.2f}({r['how']})"
        if r["flip"]:
            t += " 뒤집음"
        if r.get("turn") or r.get("turn_base"):
            t += " 오른쪽으로(" + " · ".join(k for k, v in (("기준", r.get("turn_base")), ("사이", r.get("turn"))) if v) + ")"
        if "order" in r:
            t += f" 순서 {'-'.join(str(j + 1) for j in r['order'])}({r['order_by']})"
        cut = [f"{k + 1}칸 {c['lost']}%" for k, c in enumerate(r["cell"]) if c.get("lost", 0) > 0.2]
        if cut:
            t += f" 잘림 {' · '.join(cut)}"
        out.append(t)
    if rep.get("swap89"):
        out.append("8 ↔ 9")
    if rep.get("cell_flip"):
        out.append("칸 뒤집음 " + " · ".join(map(str, rep["cell_flip"])))
    if rep.get("repose"):
        out.append("다시 뜬 자세 " + " · ".join(f"{k}칸({v})" for k, v in rep["repose"].items()))
    if rep.get("head_anchor"):
        out.append(f"머리 맞춤 {rep['head_anchor']}")
    for k, t in (("cast_head", "표 머리 맞춤"), ("cell_scale", "칸 키움"), ("drop_part", "조각 지움"), ("cell_nudge", "칸 옮김"), ("foot_late", "발 맞춤"), ("cell_order", "칸 순서")):
        if rep.get(k):
            out.append(f"{t} {rep[k]}")
    return "; ".join(out)


def inbox() -> tuple[dict[str, list[Path]], list[Path]]:
    """원본/의 그림 — (장수 이름 → 파일들, 이름 꼴이 안 맞는 파일들). 꼴은 `{이름}_{동작}.{확장자}`."""
    names = {o["name"] for o in json.loads(OFFICERS.read_text(encoding="utf-8"))} | set(EXTRA_NAMES.values()) | set(EXTRA_NAMES.values())
    found: dict[str, list[Path]] = {}
    odd: list[Path] = []
    for p in sorted(SRC.glob("*")) if SRC.exists() else []:
        if not p.is_file():
            continue
        name, _, motion = p.stem.rpartition("_")
        motion = motion.removesuffix(ATK_SPECIAL) if motion.removesuffix(ATK_SPECIAL) in SPECIAL_GRID else motion
        one = motion.startswith("칸") and motion[1:].isdigit() and int(motion[1:]) < len(ANIM)   # 칸 하나(`{이름}_칸{N}`)
        if p.suffix.lower().lstrip(".") in EXTS and (motion in GRID or one) and name in names:
            found.setdefault(name, []).append(p)
        else:
            odd.append(p)
    return found, odd


def archive() -> int:
    """원본/ → 반영됨/. 같은 이름이 있으면 옛 것을 _교체됨/으로 비켜 둔다. 꼴이 안 맞는 파일은 그대로 두고 말한다."""
    import datetime
    found, odd = inbox()
    stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
    moved = 0
    for files in found.values():
        for p in files:
            DONE.mkdir(parents=True, exist_ok=True)
            for e in EXTS:   # 확장자가 달라도 같은 그림이다 — 옛 것은 비켜 둔다
                old = DONE / f"{p.stem}.{e}"
                if old.exists():
                    (DONE / "_교체됨").mkdir(exist_ok=True)
                    old.rename(DONE / "_교체됨" / f"{p.stem}_{stamp}{old.suffix}")
                    print(f"  옛 것 비켜 둠: {old.name} → _교체됨/")
            p.rename(DONE / p.name)
            moved += 1
    print(f"반영됨/으로 옮김 {moved}장 ({' · '.join(found) or '없음'})")
    for p in odd:
        print(f"  ⚠ 이름 꼴이 안 맞아 그대로 둠: {p.name} — {{장수 이름}}_{{{'|'.join(GRID)}}}.jpg")
    return 0


def use_skin(skin_id: str) -> None:
    """시즌 의상으로 굽는다(2026-12-28) — 받은 편지함은 `assets/Skins/{폴더}/꼬마/원본`, 지금 자세는 구운 의상 시트,
    결과는 `assets/Skins/{폴더}/구움/anims(-hd)/{id}@{갈래id}`. 손으로 맞춘 표는 전부 옛 그림(지금 장수의 꼬마)을 보고 적은 것이라 비운다 —
    남기는 것은 지금 자세를 오른쪽으로 돌리는 `TURN`의 「기준」뿐(의상 시트의 자세는 지금 시트와 같은 쪽을 본다)."""
    global SRC, DONE, HD, OUT, OUT_HD, TAIL, SKIN, MOTION_COPY
    from build_skin_prompts import SKIN_IDS, SKINS
    folder = {v: k for k, v in SKIN_IDS.items()}.get(skin_id)
    if folder is None:
        raise SystemExit(f"모르는 갈래 id: {skin_id} · 있는 것: {', '.join(SKIN_IDS.values())}")
    base = ROOT / "assets" / "Skins" / folder
    SRC, DONE = base / "꼬마" / "원본", base / "꼬마" / "반영됨"
    HD, OUT, OUT_HD = base / "구움" / "actions-hd", base / "구움" / "anims", base / "구움" / "anims-hd"
    TAIL, SKIN = "@" + skin_id, True
    MOTION_COPY = bool(SKINS[folder].get("motion_from"))   # 작업판(build_anim_prompts.py `MOTION_REQS`)이 평상 4 · 이동 3 · 공격 3 · 피격 4칸으로 청한다
    for t in (GRID_FOR, TRUST, R2_PENDING, ORDER, NO_FLIP, ANCHOR_HEAD, FULL_IDLE0, CELL_FLIP, CELL_FLIP2, CELL_FLIP3, CELL_TURN,
              SWAP_89, GROUND_ERASE, CELL_SCALE, CELL_NUDGE, FIXES, EVEN_SIZE, DROP_BOTTOM, TINT_KEEP, SPLIT_BY_PART):
        t.clear()


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", nargs="+", metavar="이름")
    ap.add_argument("--preview", type=Path, help="원본이 있는 장수의 240² 대조 시트를 여기에")
    ap.add_argument("--report", type=Path, help="장수 · 동작 · 칸마다 잰 값(배율 · 잘림 · 든 것의 쪽 · 순서)을 JSON으로")
    ap.add_argument("--new", action="store_true", help="원본/에 들어 있는 장수만 굽는다")
    ap.add_argument("--archive", action="store_true", help="원본/의 그림을 반영됨/으로 옮긴다(굽지 않는다)")
    ap.add_argument("--skin", metavar="갈래id", help="시즌 의상 — assets/Skins/{폴더}/꼬마/원본 → 구움/anims(-hd)/{id}@{갈래id}")
    a = ap.parse_args()
    check_names()
    if a.skin:
        use_skin(a.skin)
    if a.archive:
        return archive()
    if a.new:
        found, odd = inbox()
        for p in odd:
            print(f"⚠ 이름 꼴이 안 맞아 건너뜀: {p.name} — {{장수 이름}}_{{{'|'.join(GRID)}}}.jpg")
        if not found:
            print("원본/에 새 그림이 없다")
            return 0
        a.only = sorted(set(a.only or []) | set(found))
        print(f"새로 들어온 장수: {' · '.join(f'{n}({len(f)}장)' for n, f in sorted(found.items()))}")
    by_id = {o["id"]: o for o in json.loads(OFFICERS.read_text(encoding="utf-8"))}
    OUT.mkdir(parents=True, exist_ok=True)
    OUT_HD.mkdir(parents=True, exist_ok=True)
    previews, done, reports = [], [], []
    # 지금 시트가 있는 것 전부 — 장수 260명 + 명단 밖의 그림(도적 `bandit`)도 stub으로 채운다(화면이 18칸만 읽게)
    sheets = sorted(p.stem.removesuffix(TAIL) for p in HD.glob(f"*{TAIL}.webp"))
    todo = [by_id.get(k, {"id": k, "name": EXTRA_NAMES.get(k, k)}) for k in sheets]
    for o in todo:
        if a.only and o["name"] not in a.only:
            continue
        big, rep, real = build(o)
        reports.append(rep)
        im = Image.fromarray(big, "RGBA").convert("RGBa")
        im.resize((SIZE_W * len(ANIM), SIZE_H), Image.LANCZOS).convert("RGBA").save(OUT / f"{o['id']}{TAIL}.png", optimize=True)
        Image.fromarray(big, "RGBA").save(OUT_HD / f"{o['id']}{TAIL}.webp", "WEBP", quality=HD_QUALITY, alpha_quality=100, method=6)
        if real:
            done.append(o["name"])
            print(f"{o['name']}: {summary(rep)}", flush=True)
            previews.append(Image.fromarray(big, "RGBA"))
    stub = sum(1 for o in todo if not a.only or o["name"] in a.only) - len(done)
    print(f"원본이 있는 장수 {len(done)}명 · stub {stub}명 → {OUT}")
    if a.report:
        a.report.write_text(json.dumps(reports, ensure_ascii=False, indent=1), encoding="utf-8")
    if a.preview and previews:
        W = previews[0].width
        out = Image.new("RGBA", (W, CELL_H * len(previews)), (60, 60, 70, 255))
        for i, p in enumerate(previews):
            out.alpha_composite(p, (0, i * CELL_H))
        out.save(a.preview)
    return 0


if __name__ == "__main__":
    sys.exit(main())
