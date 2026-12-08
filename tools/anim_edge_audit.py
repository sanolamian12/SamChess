#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""꼬마 애니메이션 경계선 점검 — 굽기가 몸의 경계를 깎은 장 · 칸을 찾는다(2026-12-03, `Design/꼬마애니메이션_검토.md` J).

    python tools/anim_edge_audit.py [--only 이름 …] [--json 결과.json]

두 가지를 잰다.

1. **받은 그림(`assets/CharsAnim/원본 · 반영됨`)의 바깥 외곽선** — 굽기의 배경 지우기(`build_anim_frames.foreground`)가 남긴 몸 둘레에서
   아직 지워진 채인 외곽선. 바탕(밝기 0 ~ 3)보다 밝은(`OUTLINE_LIT` 이상) 픽셀이 몸에서 `OUTLINE_R`px 안에, 몸에 이어져 남아 있으면
   외곽선이 지워진 것이다. 「잃은 두께」 = 그 넓이 ÷ 몸 둘레 길이(px). 외곽선 되살리기를 건 뒤에는 거의 0이어야 하고, 2 넘게 남으면
   새로 받은 그림이 이 규칙 밖에 있다는 뜻이다(`OUTLINE_SKIP` 장수는 일부러 남겨 둔 것).
2. **액션 시트(`assets/CharsAction`)의 잔디 지우기 구멍** — 잔디 지우기가 지운 픽셀 가운데 남은 몸에 둘러싸인 것(옷단을 잔디로 본 것).
   `GRASS_KEEP_ENCLOSED`가 되돌리므로 0이어야 한다.

바탕이 순검정이 아닌 장(짙은 회색 · 마젠타)은 1을 건너뛴다 — 그 장은 따로 지운다.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
import build_action_sheets as A  # noqa: E402
import build_anim_frames as B  # noqa: E402

EIGHT = np.ones((3, 3), bool)
EXTS = (".png", ".jpg", ".jpeg", ".webp")


def outline_loss(path: Path) -> float | None:
    src = Image.open(path)
    if "A" in src.getbands() or "transparency" in src.info:
        a = np.asarray(src.convert("RGBA")).astype(np.float32)
        rgb = (a[..., :3] * (a[..., 3:] / 255.0)).round().astype(np.uint8)
    else:
        rgb = np.asarray(src.convert("RGB"))
    f = min(1.0, B.SRC_MAX / max(rgb.shape[:2]))
    if f < 1.0:
        rgb = np.asarray(Image.fromarray(rgb).resize((round(rgb.shape[1] * f), round(rgb.shape[0] * f)), Image.LANCZOS))
    mx = rgb.max(-1)
    border = np.concatenate([mx[0], mx[-1], mx[:, 0], mx[:, -1]])
    if np.median(border) >= 12:
        return None
    magic = path.stem.endswith("_마법")
    skip = path.stem.split("_")[0] in B.OUTLINE_SKIP
    r = 0.0 if skip else (B.OUTLINE_R_MAGIC if magic else B.OUTLINE_R) * B.OUTLINE_ON
    fg = B.foreground(rgb, f * f, path.stem in B.TINT_KEEP, r, not magic)
    lit = mx >= B.OUTLINE_LIT
    near = ndimage.distance_transform_edt(~fg) <= B.OUTLINE_R
    left = ndimage.binary_propagation(fg, mask=fg | (lit & near), structure=EIGHT) & ~fg
    edge = int((fg & ~ndimage.binary_erosion(fg, EIGHT)).sum())
    return float(left.sum()) / max(edge, 1)


def grass_holes(path: Path) -> list[tuple[int, int]]:
    rgb, alpha, _ = A.load(path)
    alpha, _ = A.strip_dividers(alpha, rgb)
    if path.stem in A.EDGE_CUT:
        e = A.EDGE_CUT[path.stem]
        alpha = alpha.copy()
        alpha[:, :e] = alpha[:, -e:] = alpha[:e] = alpha[-e:] = 0
    bodies = A.find_bodies(alpha)
    if bodies is None or path.stem in A.GRASS_FREE:
        return []
    owner = A.assign_pixels(alpha, bodies)
    out = []
    for k, body in enumerate(bodies):
        if k not in A.GRASS_CELLS.get(path.stem, range(A.FRAMES)):
            continue
        fg0 = (alpha > 8) & (owner == k)
        kept = A.strip_ground(rgb, fg0, body["foot"], A.GRASS_TOP.get(path.stem), A.GRASS_GR_FOR.get(path.stem),
                              A.GRASS_GB_FOR.get(path.stem))
        if A.GRASS_KEEP_ENCLOSED and path.stem not in A.GRASS_HOLES_SKIP:
            shut = ndimage.binary_fill_holes(ndimage.binary_closing(kept, EIGHT, iterations=2))
            kept |= fg0 & ~kept & shut
        hole = fg0 & ~kept & ndimage.binary_fill_holes(ndimage.binary_closing(kept, EIGHT, iterations=2))
        n = int(hole.sum())
        if n >= 40:
            out.append((k, n))
    return out


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser(description="꼬마 애니메이션 경계선 점검")
    ap.add_argument("--only", nargs="+", metavar="이름")
    ap.add_argument("--json", type=Path)
    args = ap.parse_args()
    only = set(args.only or [])
    files: dict[str, Path] = {}
    for d in ("반영됨", "원본"):
        for p in sorted((ROOT / "assets" / "CharsAnim" / d).glob("*")):
            if p.is_file() and p.suffix.lower() in EXTS and "_" in p.stem and (not only or p.stem.split("_")[0] in only):
                files[p.stem] = p
    report: dict = {"outline": {}, "grass": {}}
    for stem, p in files.items():
        t = outline_loss(p)
        if t is not None and t >= 1.0:
            report["outline"][stem] = round(t, 2)
    for p in sorted((ROOT / "assets" / "CharsAction").glob("*")):
        if p.suffix.lower() in EXTS and (not only or p.stem in only):
            h = grass_holes(p)
            if h:
                report["grass"][p.stem] = h
    print(f"외곽선이 아직 지워진 장(잃은 두께 1px 이상): {len(report['outline'])}")
    for s, t in sorted(report["outline"].items(), key=lambda x: -x[1]):
        print(f"  {s}  {t}px{'  (OUTLINE_SKIP)' if s.split('_')[0] in B.OUTLINE_SKIP else ''}")
    print(f"잔디 지우기 구멍이 남은 액션 시트: {len(report['grass'])}")
    for s, h in report["grass"].items():
        print(f"  {s}  " + " · ".join(f"{k}칸 {n}px" for k, n in h))
    if args.json:
        args.json.write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
