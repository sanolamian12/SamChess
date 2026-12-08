#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""서버를 기다리는 로딩 그림 열두 자리 — 받은 꼬마 그림을 스프라이트 띠로 굽는다 (2026-12-08 기획자).

    python tools/build_loaders.py [--preview 대조.png]

| 입력 | 출력 | 쓰는 곳 |
|---|---|---|
| `assets/icons/new/로딩_{2..12}/` | `public/loading/{이름}.webp` | `screens/LoadScene.tsx` · `style.css`의 `.ld-*` |

────────────────────────────────────────────────────────────────
굽는 법
────────────────────────────────────────────────────────────────

받은 4칸 시트는 **같은 폭 넷으로 자르고**, 네 칸의 알파를 합친 경계상자 하나로 **네 칸을 똑같이** 잘라 가로로
다시 잇는다 — 칸마다 따로 자르면 발 자리가 칸마다 달라져 제자리에서 흔들린다. 높이는 `CELL_H`로 맞춘다
(화면에서의 크기는 CSS가 정한다 — 그림마다 몸이 차지하는 비율이 달라 굽는 쪽이 키를 맞추지 않는다).

칸의 경계에 그림이 걸쳐 있으면(받은 시트가 등분이 아니면) 알린다 — 그때는 옆 칸이 딸려 온다.

매의 날갯짓(`날갯짓 반복.mp4`)은 초록 바탕 영상이라 초록을 걷고(`key_green`) 한 바퀴(`HAWK_LOOP`)를 띠로 굽는다.

원본이 없으면 알리고 건너뛴다(에셋 방침 — `assets/`는 git에 없다).
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "assets" / "icons" / "new"
OUT = ROOT / "packages" / "client" / "public" / "loading"

CELL_H = 300           # 띠 한 칸의 높이(px) — 화면에서 가장 크게 그려도 5rem(700px 판에서 약 135px)의 두 배
QUALITY = 86

# 출력 이름 → (원본 폴더 번호, 파일 이름, 칸 수). 칸 수 1은 한 장 그림
SHEETS: dict[str, tuple[int, str, int]] = {
    "hawk-glide": (2, "활공 자세.png", 1),
    "hawk-rise": (2, "날아오르는 자세.png", 1),
    "staff-walk": (3, "B_스태프_걷기4칸.png", 4),
    "jang-bi-walk": (3, "장비_소풍걷기.png", 4),
    "gwan-u-walk": (3, "관우_소풍걷기.png", 4),
    "yu-bi-walk": (3, "유비_소풍걷기.png", 4),
    "peak": (4, "바위봉우리.png", 1),
    "bang-tong-scope": (4, "방통_두리번4칸.png", 4),
    "yu-bi-shades": (4, "유비_선글라스4칸.png", 4),
    "je-gal-ryang-map": (4, "제갈량_지도살피기4칸.png", 4),
    "cart-run": (5, "짐수레_달리기4칸.png", 4),
    "ha-hu-don-walk": (6, "하후돈.png", 4),
    "ha-hu-yeon-walk": (6, "하후연.png", 4),
    "heo-jeo-walk": (6, "허저.png", 4),
    "frame-hang": (7, "액자옮기기4칸.png", 4),
    "yang-ang-barbell": (8, "양앙_바벨4칸.png", 4),
    "chae-hun-dumbbell": (8, "채훈_덤벨4칸.png", 4),  # 칸이 등분이 아니다 — GAP_SHEETS
    "jang-wi-rope": (8, "장위_줄넘기4칸.png", 4),
    "sun-uk-read": (9, "순욱_책장넘기기4칸.png", 4),
    "board-write": (9, "곽가_가후_쓰기4컷.png", 4),
    "forge-watch": (10, "구경하기4칸.png", 4),
    "forge-weld": (10, "용접불꽃4칸.png", 4),
    "no-suk-mortar": (11, "노숙_약찧기4칸.png", 4),
    "yuk-son-syringe": (11, "육손_주사기4칸.png", 4),
    "ju-yu-xray": (11, "주유_엑스레이4칸.png", 4),
    "podium-lights": (12, "무대조명4칸.png", 4),
}

# 받은 시트가 등분이 아니라(그림 사이 간격이 칸마다 다르다) 빈 세로줄로 그림을 갈라 **발 자리**로 맞추는 시트
GAP_SHEETS: set[str] = {"chae-hun-dumbbell"}
# 맨 오른쪽 사람을 오른쪽으로 떼어 놓는 띠 — 이름 → 그 사람 폭의 몇 배만큼 (2026-12-09 기획자: 사마의를 한 사람만큼)
PART_RIGHT: dict[str, float] = {"frame-hang": 1.0}

HAWK_VIDEO = (2, "날갯짓 반복.mp4")
HAWK_LOOP = (112, 39)  # 영상에서 처음과 끝이 가장 닮은 한 바퀴(시작 프레임, 길이) — 프레임 차이로 잰 값
HAWK_FRAMES = 20       # 한 바퀴를 몇 칸으로 — 화면의 `.ld-hawk-flap`(steps(20) · 1.625초)과 같은 값


def bbox(alpha: np.ndarray, cut: int = 8) -> tuple[int, int, int, int]:
    ys, xs = np.nonzero(alpha > cut)
    if len(xs) == 0:
        return 0, 0, alpha.shape[0], alpha.shape[1]
    return int(ys.min()), int(xs.min()), int(ys.max()) + 1, int(xs.max()) + 1


def strip_from_cells(cells: list[np.ndarray]) -> Image.Image:
    """칸들을 합친 경계상자 하나로 똑같이 잘라 높이 `CELL_H`로 맞추고 가로로 잇는다."""
    union = np.zeros(cells[0].shape[:2], dtype=np.uint8)
    for c in cells:
        union = np.maximum(union, c[:, :, 3])
    top, left, bottom, right = bbox(union)
    pad = 4
    top, left = max(0, top - pad), max(0, left - pad)
    bottom, right = min(union.shape[0], bottom + pad), min(union.shape[1], right + pad)
    h = bottom - top
    w = round((right - left) * CELL_H / h)
    out = Image.new("RGBA", (w * len(cells), CELL_H), (0, 0, 0, 0))
    for i, c in enumerate(cells):
        im = Image.fromarray(c[top:bottom, left:right], "RGBA").resize((w, CELL_H), Image.LANCZOS)
        out.paste(im, (i * w, 0))
    return out


def part_right(strip: Image.Image, n: int, times: float) -> Image.Image:
    """칸마다 맨 오른쪽 덩어리(연결된 픽셀 — 그 사람과 손에 든 것)를 그 폭의 `times`배만큼 오른쪽으로 옮긴다. 칸이 그만큼 넓어진다."""
    import cv2
    a = np.array(strip)
    w = a.shape[1] // n
    cells = [a[:, i * w:(i + 1) * w] for i in range(n)]
    found = []
    for c in cells:
        cnt, lab, st, _ = cv2.connectedComponentsWithStats((c[:, :, 3] > 8).astype(np.uint8), connectivity=8)
        big = [k for k in range(1, cnt) if st[k][4] > 0.05 * (c[:, :, 3] > 8).sum()]
        right = max(big, key=lambda k: st[k][0])
        x0 = st[right][0]
        # 그 사람 곁의 부스러기(떨어진 조각)도 함께 — 왼쪽 끝이 그 사람 안에 있는 작은 덩어리
        mask = (lab == right) | np.isin(lab, [k for k in range(1, cnt) if k not in big and st[k][0] >= x0])
        found.append((mask, st[right][2]))
    dx = round(max(wd for _, wd in found) * times)
    out = np.zeros((a.shape[0], (w + dx) * n, 4), dtype=np.uint8)
    for i, (c, (mask, _)) in enumerate(zip(cells, found)):
        base = i * (w + dx)
        rest = c.copy()
        rest[mask] = 0
        out[:, base:base + w] = rest
        moved = np.zeros_like(c)
        moved[mask] = c[mask]
        region = out[:, base + dx:base + dx + w]
        keep = moved[:, :, 3:4] > 0
        out[:, base + dx:base + dx + w] = np.where(keep, moved, region)
    return Image.fromarray(out, "RGBA")


def split_sheet(rgba: np.ndarray, n: int, name: str, warn: list[str]) -> list[np.ndarray]:
    w = rgba.shape[1]
    edges = [round(w * i / n) for i in range(n + 1)]
    for e in edges[1:-1]:
        col = rgba[:, max(0, e - 1):e + 1, 3]
        if (col > 40).sum() > 6:
            warn.append(f"{name}: 칸 경계({e}px)에 그림이 걸쳐 있다 — 등분이 아닐 수 있다")
    cells = [rgba[:, edges[i]:edges[i + 1]] for i in range(n)]
    cw = min(c.shape[1] for c in cells)
    return [c[:, :cw] for c in cells]


def split_by_gaps(rgba: np.ndarray, n: int, name: str, warn: list[str]) -> list[np.ndarray]:
    """빈 세로줄로 그림 `n`개를 가르고, 그림마다 바닥 10% 줄의 가운데(발 · 의자 다리)를 같은 자리에 맞춘 같은 크기 칸으로 돌려준다."""
    a = rgba[:, :, 3]
    filled = (a > 40).sum(0) > 0
    segs: list[tuple[int, int]] = []
    x = 0
    w = len(filled)
    while x < w:
        if filled[x]:
            s0 = x
            while x < w and filled[x]:
                x += 1
            segs.append((s0, x))
        else:
            x += 1
    # 가까운 조각(같은 그림의 떨어진 부분)은 잇는다 — 가장 넓은 틈 n−1개만 칸 경계로 본다
    gaps = sorted(range(len(segs) - 1), key=lambda i: segs[i + 1][0] - segs[i][1], reverse=True)[: n - 1]
    cuts = sorted(gaps)
    groups: list[tuple[int, int]] = []
    start = 0
    for c in cuts:
        groups.append((segs[start][0], segs[c][1]))
        start = c + 1
    groups.append((segs[start][0], segs[-1][1]))
    if len(groups) != n:
        warn.append(f"{name}: 그림을 {n}개로 못 갈랐다({len(groups)}개)")
    pieces = []
    for l, r in groups:
        sub = a[:, l:r]
        top, _, bottom, _ = bbox(sub)
        foot = sub[bottom - max(1, (bottom - top) // 10):bottom]
        xs = np.nonzero(foot > 40)[1]
        anchor = l + (int(xs.mean()) if len(xs) else (r - l) // 2)
        pieces.append((l, r, anchor))
    left = max(anc - l for l, r, anc in pieces)
    right = max(r - anc for l, r, anc in pieces)
    cells = []
    for l, r, anc in pieces:
        c = np.zeros((a.shape[0], left + right, 4), dtype=np.uint8)
        off = left - (anc - l)
        c[:, off:off + (r - l)] = rgba[:, l:r]
        cells.append(c)
    return cells


def key_green(bgr: np.ndarray) -> np.ndarray:
    """초록 바탕을 걷는다 — 초록이 빨강 · 파랑보다 얼마나 앞서는가로 알파를 내고, 가장자리의 초록 번짐을 누른다."""
    b, g, r = [bgr[:, :, i].astype(np.float32) for i in range(3)]
    lead = g - np.maximum(r, b)
    a = np.clip(1 - (lead - 18) / 50, 0, 1)
    g2 = np.minimum(g, np.maximum(r, b) + 6)  # 초록 번짐 누르기
    out = np.zeros((*bgr.shape[:2], 4), dtype=np.uint8)
    out[:, :, 0], out[:, :, 1], out[:, :, 2] = r.astype(np.uint8), g2.astype(np.uint8), b.astype(np.uint8)
    out[:, :, 3] = (a * 255).astype(np.uint8)
    return out


def build_hawk_flap(path: Path) -> Image.Image | None:
    import cv2
    import shutil
    import tempfile
    # OpenCV는 한글 경로를 못 여는 환경이 있다 — 임시 폴더에 영문 이름으로 옮겨 연다
    with tempfile.TemporaryDirectory() as tmp:
        p = Path(tmp) / "hawk.mp4"
        shutil.copyfile(path, p)
        cap = cv2.VideoCapture(str(p))
        frames = []
        while True:
            ok, f = cap.read()
            if not ok:
                break
            frames.append(f)
        cap.release()
    start, length = HAWK_LOOP
    if len(frames) < start + length:
        return None
    picks = [frames[start + round(i * length / HAWK_FRAMES)] for i in range(HAWK_FRAMES)]
    return strip_from_cells([key_green(f) for f in picks])


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")  # Windows 콘솔(cp949)에서 ⚠ 같은 글자로 죽지 않게
    ap = argparse.ArgumentParser()
    ap.add_argument("--preview", help="띠를 모두 세로로 쌓은 대조 그림")
    args = ap.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    made: list[Path] = []
    missing: list[str] = []
    warn: list[str] = []

    for name, (folder, file, n) in SHEETS.items():
        src = SRC / f"로딩_{folder}" / file
        if not src.exists():
            missing.append(f"로딩_{folder}/{file}")
            continue
        rgba = np.array(Image.open(src).convert("RGBA"))
        cells = ([rgba] if n == 1 else split_by_gaps(rgba, n, name, warn) if name in GAP_SHEETS
                 else split_sheet(rgba, n, name, warn))
        dst = OUT / f"{name}.webp"
        im = strip_from_cells(cells)
        if name in PART_RIGHT:
            im = part_right(im, n, PART_RIGHT[name])
        im.save(dst, "WEBP", quality=QUALITY, method=6)
        made.append(dst)
        print(f"{dst.name}: {n}칸 · 칸 {im.width // n}×{im.height}")

    vf = SRC / f"로딩_{HAWK_VIDEO[0]}" / HAWK_VIDEO[1]
    if vf.exists():
        im = build_hawk_flap(vf)
        if im is None:
            warn.append("매 날갯짓 영상이 짧다 — HAWK_LOOP를 다시 잰다")
        else:
            dst = OUT / "hawk-flap.webp"
            im.save(dst, "WEBP", quality=QUALITY, method=6)
            made.append(dst)
            print(f"{dst.name}: {HAWK_FRAMES}칸 · 칸 {im.width // HAWK_FRAMES}×{im.height}")
    else:
        missing.append(f"로딩_{HAWK_VIDEO[0]}/{HAWK_VIDEO[1]}")

    for m in missing:
        print(f"⚠ 원본 없음 — 건너뜀: {m}")
    for w in warn:
        print(f"⚠ {w}")

    if args.preview and made:
        ims = [Image.open(p) for p in made]
        scale = 0.25
        W = max(round(i.width * scale) for i in ims)
        H = sum(round(i.height * scale) + 6 for i in ims)
        sheet = Image.new("RGBA", (W, H), (40, 40, 44, 255))
        y = 0
        for i in ims:
            s = i.resize((round(i.width * scale), round(i.height * scale)))
            sheet.alpha_composite(s, (0, y))
            y += s.height + 6
        sheet.save(args.preview)
    return 0


if __name__ == "__main__":
    sys.exit(main())
