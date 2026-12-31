#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""출정록 · 이벤트 창 · 시즌 아이템의 받은 그림 — `assets/icons/new/pass/` → `public/season/` · `public/market-items/` (2026-12-28).

    python tools/build_pass.py

| 원본 | 출력 |
|---|---|
| `pass-panel · event-icon · pass-claim · pass-max · pass-cell-{free|paid}` (단색 바탕) | `public/season/ui/` 같은 이름 `.png` |
| `pass-medals` (왼쪽 달성 · 오른쪽 미달성) | `public/season/ui/pass-medal-{on|off}.png` |
| `season-ribbon-*` (왼쪽 위 귀퉁이 띠지 — 귀퉁이에 맞춰 둔다) | `public/season/ui/season-ribbon-*.png` |
| `pass-bg` · `event-bg-{갈래}` (꽉 찬 그림) | `public/season/ui/pass-bg.jpg` · `public/season/{갈래}/bg.jpg` |
| `season_{갈래}` (2 × 2, 검은 바탕 — 왼쪽 위부터 1 ~ 4단) | `public/market-items/{id}.png` · `medal-{id}.png` |
| `season_sports2` (가로 2 × 1, 검은 바탕 — 월드컵 해에 1 · 3금을 갈아 끼우는 둘, `WORLD_CUP` 표 차례) | 같은 자리 |

갈래의 아이템 id와 차례는 `packages/data/src/seasonItems.ts`의 표를 읽는다. 그림이 온 갈래는 화면의 `SEASON_ART`
(`screens/SeasonArt.tsx`)에도 적는다.
"""
import re
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

from build_market_items import build_medals
from build_offers import key_out, save

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "assets/icons/new/pass"
OUT = ROOT / "packages/client/public/season"
UI = OUT / "ui"
ITEMS = ROOT / "packages/client/public/market-items"
# 화면에 서는 크기의 약 3배
SIZE = {"pass-panel": 620, "event-icon": 200, "pass-claim": 420, "pass-max": 320, "pass-cell-free": 640, "pass-cell-paid": 640}
ITEM_SIZE = 300
# 아래쪽이 검정에 잠긴 그림 — 깊이 걷으면 밑동이 뜯긴다. 겉의 몇 화소만 걷는다 (눈으로 보고 골랐다)
DARK = {"courtesy-chocolate", "santa-sack", "lucky-pouch", "warmed-sandals", "bagpipes", "golden-tea-room", "christmas-stocking", "maek-bow", "gilt-incense-burner"}


def keyed(src: Path) -> Image.Image:
    with Image.open(src) as im:
        return Image.fromarray(key_out(np.array(im.convert("RGB"))), "RGBA")


def off_black(cell: np.ndarray, deep_cut: bool) -> Image.Image:
    """검은 바탕을 걷는다 — 바깥과 이어진 검정과 안에 갇힌 넓은 검정(새장 · 고리 안). 그 곁의 어두운 빛(연기 · 후광)은 센 만큼만 남긴다"""
    c = cell.astype(np.float32)
    v = c.max(axis=2)
    lab, n = ndimage.label(v < 14)
    size = ndimage.sum(np.ones_like(v), lab, range(1, n + 1))
    edge = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
    deep = ndimage.mean(v, lab, range(1, n + 1))
    bg = np.isin(lab, [i + 1 for i in range(n) if (i + 1) in edge or (size[i] > 260 and deep[i] < 4)])
    # 바탕에서 그림 쪽으로 밝아지는 동안만 번져 들어간다 — 후광 · 연기는 다 닿고, 테의 밝은 줄을 넘어 짙은 속으로는 못 들어간다
    lum = ndimage.gaussian_filter(v, 1.2)
    seen = bg.copy()
    top = 150 if deep_cut else 80
    for _ in range(45 if deep_cut else 7):
        low = ndimage.minimum_filter(np.where(seen, lum, 999), size=3)
        more = ~seen & (v < top) & (low < 999) & (lum >= low - .5)
        if not more.any():
            break
        seen |= more
    soft = seen & ~bg
    a = np.where(bg, 0, np.where(soft, np.clip((v - 8) / (top - 8), 0, 1), 1))
    rgb = np.clip(c / np.maximum(a, .12)[..., None], 0, 255) * soft[..., None] + c * ~soft[..., None]
    lab, n = ndimage.label(a > .1)
    if n:
        s = ndimage.sum(a > .1, lab, range(1, n + 1))
        a[np.isin(lab, [i + 1 for i, k in enumerate(s) if k < 40])] = 0
    return Image.fromarray(np.dstack([rgb, a * 255]).clip(0, 255).astype(np.uint8), "RGBA")


def season_ids() -> dict[str, list[str]]:
    src = (ROOT / "packages/data/src/seasonItems.ts").read_text(encoding="utf-8")
    table = src[src.index("const TABLE"):src.index("export const SEASON_ITEMS")]
    parts = re.split(r"\n  (\w+): \[\n", table)[1:]
    return {k: re.findall(r"\n?    \['([a-z-]+)', '", body) for k, body in zip(parts[::2], parts[1::2])}


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    UI.mkdir(parents=True, exist_ok=True)
    for name, size in SIZE.items():
        if (src := SRC / f"{name}.png").exists():
            save(keyed(src), size, UI / f"{name}.png")
    if (src := SRC / "pass-medals.png").exists():
        both = keyed(src)
        mid = both.width // 2
        save(both.crop((0, 0, mid, both.height)), 160, UI / "pass-medal-on.png")
        save(both.crop((mid, 0, both.width, both.height)), 160, UI / "pass-medal-off.png")
    for src in sorted(SRC.glob("season-ribbon-*.png")):
        art = np.array(keyed(src))
        with Image.open(src) as im:
            raw = np.array(im.convert("RGB"))
        # 메달 안의 풀빛 잎까지 바탕으로 읽히지 않게 — 바깥과 이어지지 않은 자리는 원본 그대로
        inside = ndimage.binary_fill_holes(art[..., 3] > 128) & (art[..., 3] < 255)
        inside = ndimage.binary_dilation(inside, iterations=5) & ndimage.binary_erosion(ndimage.binary_fill_holes(art[..., 3] > 128), iterations=6)
        art[inside, :3], art[inside, 3] = raw[inside], 255
        im = Image.fromarray(art, "RGBA")
        box = im.getchannel("A").point(lambda v: 255 if v > 24 else 0).getbbox()
        side = max(box[2], box[3])
        im.crop((0, 0, side, side)).convert("RGBa").resize((300, 300), Image.LANCZOS).convert("RGBA").save(UI / src.name, optimize=True)
        print(f"{src.name} ← {side}px")
    for src, dst, width in [(SRC / "pass-bg.png", UI / "pass-bg.jpg", 941), *((p, OUT / p.stem.removeprefix("event-bg-") / "bg.jpg", 1100) for p in SRC.glob("event-bg-*.png"))]:
        if src.exists():
            dst.parent.mkdir(parents=True, exist_ok=True)
            with Image.open(src) as im:
                im = im.convert("RGB")
                im.resize((width, round(im.height * width / im.width)), Image.LANCZOS).save(dst, quality=86, optimize=True, progressive=True)
            print(f"{dst.relative_to(OUT)} {dst.stat().st_size // 1024}KB")
    made = []
    src_text = (ROOT / "packages/data/src/seasonItems.ts").read_text(encoding="utf-8")
    for season, ids in season_ids().items():
        if not (src := SRC / f"season_{season}.png").exists():
            continue
        assert len(ids) == 4, (season, ids)
        with Image.open(src) as im:
            sheet = np.array(im.convert("RGB"))
        h, w = sheet.shape[0] // 2, sheet.shape[1] // 2
        for i, item in enumerate(ids):
            r, c = divmod(i, 2)
            save(off_black(sheet[r * h:(r + 1) * h, c * w:(c + 1) * w], item not in DARK), ITEM_SIZE, ITEMS / f"{item}.png")
            made.append({"id": item})
    # 월드컵 해 둘 — 스포츠 넷 중 1 · 3금 자리를 갈아 끼운다(seasonItems.ts의 `WORLD_CUP`). 가로 한 줄
    if (src := SRC / "season_sports2.png").exists():
        body = src_text[src_text.index("const WORLD_CUP"):src_text.index("const TABLE")]
        ids = re.findall(r"\['([a-z-]+)', '", body)
        assert len(ids) == 2, ids
        with Image.open(src) as im:
            sheet = np.array(im.convert("RGB"))
        w = sheet.shape[1] // 2
        for c, item in enumerate(ids):
            save(off_black(sheet[:, c * w:(c + 1) * w], item not in DARK), ITEM_SIZE, ITEMS / f"{item}.png")
            made.append({"id": item})
    print("\n".join(build_medals(made, True)))


if __name__ == "__main__":
    main()
