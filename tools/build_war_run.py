#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""선전포고 기다림의 로딩 그림 — 깃발 든 전령이 황야를 달리는 영상에서 한 걸음을 떼어 스프라이트로 굽는다 (2026-12-08 기획자).

    python tools/build_war_run.py [--preview 대조.png]

| 입력 | 출력 | 쓰는 곳 |
|---|---|---|
| `assets/icons/new/선전포고_로딩.mp4` (1280×720 · 24fps · 240프레임) | `public/ui/war-run.webp` `COLS`×`ROWS`칸 (칸당 `CELL_W`×`CELL_H`) | 선전포고 무대(`WarPanel.tsx`의 `WarStage` · `.war-run`) |

────────────────────────────────────────────────────────────────
왜 스프라이트인가
────────────────────────────────────────────────────────────────

주사위(`build_dice.py`)와 같은 길이다 — 웹 · 안드로이드 · iOS에서 똑같이 돌고 소리 · 자동 재생 정책을 안 탄다.
투명은 필요 없다(화면 바탕이 검정이고 영상 가장자리도 먹빛이다). CSS `steps()`가 칸을 넘기며 끝없이 돈다.

────────────────────────────────────────────────────────────────
고리 — 질주 한 걸음(16프레임 = 0.67초)
────────────────────────────────────────────────────────────────

영상은 카메라가 따라가서 배경이 흐르므로 처음과 끝이 꼭 맞는 프레임은 없다. 프레임 차이를 재 보면 `START`에서 16프레임
뒤가 가장 가깝고(평균 밝기 차 13 — 이웃 프레임끼리가 10.5), 그 이음매는 마지막 `BLEND`칸을 고리 앞 프레임과 섞어 지운다
(칸 k = 원본[START+k]과 원본[START+k−16]을 섞는다 — 끝으로 갈수록 앞 프레임 쪽으로). 앞 0.5초(첫 몇 프레임)는 가장자리 먹빛이
아직 안 번져 쓰지 않는다.

가장자리는 검정으로 한 번 더 눕힌다(`EDGE`) — 영상의 먹빛 테두리는 짙은 회색이라 검은 화면 위에서 네모가 비친다.

원본이 없으면 알리고 건너뛴다(에셋 방침 — `assets/`는 git에 없다).
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "assets" / "icons" / "new" / "선전포고_로딩.mp4"
OUT = ROOT / "packages" / "client" / "public" / "ui" / "war-run.webp"

START = 130            # 고리의 첫 프레임(원본)
FRAMES = 16            # 한 걸음
BLEND = 4              # 이음매를 지우는 끝 칸 수
# 칸 크기 · 배치 — 화면의 `.war-run`(`style.css`)과 같은 값이어야 한다: 16칸 한 줄(`steps(16, jump-none)` · 16/24초)
CELL_W, CELL_H = 480, 270
COLS = 16
EDGE = 0.14            # 가장자리를 검정으로 눕히는 폭(칸 폭 · 높이에 대한 비율)
QUALITY = 78


def read_frames(path: Path) -> list[np.ndarray]:
    # 경로에 한글이 있어 OpenCV가 못 여는 환경이 있다 — 바이트로 읽지 않고 그대로 시도하고, 실패하면 알린다
    cap = cv2.VideoCapture(str(path))
    frames: list[np.ndarray] = []
    while True:
        ok, frame = cap.read()
        if not ok:
            break
        frames.append(frame)
    cap.release()
    return frames


def edge_mask(w: int, h: int) -> np.ndarray:
    """가장자리에서 0, 안쪽에서 1 — 가로 · 세로 램프의 곱을 부드럽게(smoothstep)"""
    def ramp(n: int, width: float) -> np.ndarray:
        x = np.arange(n, dtype=np.float32)
        d = np.minimum(x, n - 1 - x) / max(1.0, width)
        d = np.clip(d, 0, 1)
        return d * d * (3 - 2 * d)
    return np.outer(ramp(h, h * EDGE), ramp(w, w * EDGE))[..., None]


def build() -> list[np.ndarray]:
    src = read_frames(SRC)
    if len(src) < START + FRAMES:
        sys.exit(f"영상 프레임이 모자랍니다: {len(src)}")
    mask = edge_mask(CELL_W, CELL_H)
    cells: list[np.ndarray] = []
    for k in range(FRAMES):
        f = src[START + k].astype(np.float32)
        j = k - (FRAMES - BLEND)
        if j >= 0:
            # 끝 칸 — 고리 앞 프레임(START+k−16) 쪽으로 점점 섞는다. 마지막 칸이 거의 앞 프레임이라 첫 칸으로 곧게 이어진다
            t = (j + 1) / (BLEND + 1)
            f = f * (1 - t) + src[START + k - FRAMES].astype(np.float32) * t
        f = cv2.resize(f, (CELL_W, CELL_H), interpolation=cv2.INTER_AREA)
        cells.append(np.clip(f * mask, 0, 255).astype(np.uint8))
    return cells


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--preview", type=Path, help="칸을 한 장에 늘어놓은 대조 그림")
    args = ap.parse_args()
    if not SRC.exists():
        print(f"원본이 없어 건너뜁니다: {SRC}")
        return
    cells = build()
    rows = (len(cells) + COLS - 1) // COLS
    sheet = np.zeros((rows * CELL_H, COLS * CELL_W, 3), np.uint8)
    for i, c in enumerate(cells):
        r, q = divmod(i, COLS)
        sheet[r * CELL_H:(r + 1) * CELL_H, q * CELL_W:(q + 1) * CELL_W] = c
    img = Image.fromarray(cv2.cvtColor(sheet, cv2.COLOR_BGR2RGB))
    OUT.parent.mkdir(parents=True, exist_ok=True)
    img.save(OUT, "WEBP", quality=QUALITY, method=6)
    print(f"✓ {OUT.relative_to(ROOT)} — {len(cells)}칸 {COLS}×{rows} · {OUT.stat().st_size // 1024} KB")
    if args.preview:
        img.resize((img.width // 2, img.height // 2)).save(args.preview)


if __name__ == "__main__":
    main()
