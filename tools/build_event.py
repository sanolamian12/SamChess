#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""이벤트 창 꾸미기의 받은 그림 — `assets/icons/new/event/` → `public/season/ui/` · `public/season/title/` · `public/season/intro/` (2026-12-31).

    python tools/build_event.py

| 원본 (프롬프트 `Design/이벤트창_꾸미기_프롬프트.html`) | 출력 |
|---|---|
| `evt-signboard · evt-topplate` (마젠타 바탕) | `season/ui/` 같은 이름 `.png` |
| `evt-arrows` (왼쪽 · 오른쪽 단추) | `season/ui/evt-arrow-{prev|next}.png` |
| `evt-title-{언어}` (흰 붓글씨 네 줄 — 첫 · 다음 · 이번 · 특별) | `season/title/{언어}-{first|next|now|sports}.png` |
| `intro/{갈래}-scene` (3 : 1) · `intro/{갈래}-map` (3 : 4) | `season/intro/` 같은 이름 `.jpg` |

붓글씨는 언어마다 한 장이고 포르투갈어 둘은 `pt` 한 장을 함께 쓴다 — 고르는 자리는 화면의 `eventTitleArt()`(`screens/SeasonArt.tsx`).
크리스마스는 `-b`(유래 판)만 왔으면 그것을 쓴다.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

from build_offers import key_out, save

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "assets/icons/new/event"
OUT = ROOT / "packages/client/public/season"
KINDS = ("first", "next", "now", "sports")
TITLE_W = 720  # 한 언어의 가장 긴 줄


def keyed(src: Path) -> np.ndarray:
    with Image.open(src) as im:
        return key_out(np.array(im.convert("RGB")))


def title_rows(art: np.ndarray) -> list[Image.Image]:
    """네 줄로 가른다 — 윗줄의 삐침과 아랫줄의 머리가 같은 높이에 걸치므로 가로로 자르지 않고, 획 덩이마다 가까운 줄에 준다"""
    a = art[..., 3]
    lab, n = ndimage.label(a > 24, structure=np.ones((3, 3)))
    size = ndimage.sum(a > 24, lab, range(1, n + 1))
    cy = np.array(ndimage.center_of_mass(a > 24, lab, range(1, n + 1)))[:, 0]
    ys = np.where((a > 24).any(axis=1))[0]
    mid = ys[0] + (ys[-1] - ys[0]) * (np.arange(4) + .5) / 4
    for _ in range(20):
        row = np.abs(cy[:, None] - mid).argmin(axis=1)
        mid = np.array([np.average(cy[row == i], weights=size[row == i]) for i in range(4)])
    out = []
    for i in range(4):
        mine = np.isin(lab, np.where(row == i)[0] + 1)
        im = np.dstack([np.full_like(a, 255)] * 3 + [np.where(ndimage.binary_dilation(mine, iterations=2) & ((lab == 0) | mine), a, 0)])
        pic = Image.fromarray(im, "RGBA")
        out.append(pic.crop(pic.getchannel("A").point(lambda v: 255 if v > 24 else 0).getbbox()))
    return out


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    for d in ("ui", "title", "intro"):
        (OUT / d).mkdir(parents=True, exist_ok=True)
    for name, size in {"evt-signboard": 1000, "evt-topplate": 860}.items():
        if (src := SRC / f"{name}.png").exists():
            save(Image.fromarray(keyed(src), "RGBA"), size, OUT / "ui" / f"{name}.png")
    if (src := SRC / "evt-arrows.png").exists():
        both = Image.fromarray(keyed(src), "RGBA")
        mid = both.width // 2
        save(both.crop((0, 0, mid, both.height)), 300, OUT / "ui/evt-arrow-prev.png")
        save(both.crop((mid, 0, both.width, both.height)), 300, OUT / "ui/evt-arrow-next.png")
    for src in sorted(SRC.glob("evt-title-*.png")):
        lang = src.stem.removeprefix("evt-title-")
        rows = title_rows(keyed(src))
        k = min(1, TITLE_W / max(r.width for r in rows))  # 네 줄이 한 배율 — 줄마다 맞추면 짧은 줄이 커진다
        for kind, r in zip(KINDS, rows):
            r.convert("RGBa").resize((round(r.width * k), round(r.height * k)), Image.LANCZOS).convert("RGBA").save(OUT / "title" / f"{lang}-{kind}.png", optimize=True)
        print(f"title {lang} {[r.size for r in rows]}")
    for part, width in (("scene", 1100), ("map", 900)):
        for src in sorted((SRC / "intro").glob(f"*-{part}*.png")):
            skin = src.stem.split("-")[0]
            if src.stem.endswith("-b") and (SRC / "intro" / f"{skin}-{part}.png").exists():
                continue
            dst = OUT / "intro" / f"{skin}-{part}.jpg"
            with Image.open(src) as im:
                im = im.convert("RGB")
                im.resize((width, round(im.height * width / im.width)), Image.LANCZOS).save(dst, quality=84, optimize=True, progressive=True)
            print(f"intro/{dst.name} {dst.stat().st_size // 1024}KB")


if __name__ == "__main__":
    main()
