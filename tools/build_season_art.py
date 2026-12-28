#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""이벤트 창 · 출정록에 크게 서는 의상 장수 — `assets/Skins/{폴더}/반영됨/`의 원본 시트 첫 칸 → `public/season/{갈래}/` (2026-12-28, 출정록 피드백).

    python tools/build_season_art.py

판 위의 꼬마 시트(칸 240px)를 늘리면 흐려서, 받은 원본(칸 약 900px)에서 평상 자세만 다시 뜬다. 원본은 읽기만 한다.
- `{장수id}.webp` — 선 모습 (이벤트 창 · 유료 칸 여는 창)
- `badge.webp`   — 끝 칸 장수의 얼굴 · 상반신 (메인의 둥근 배지)
갈래를 더하면 `SETS`에 적고 화면의 `SEASON_ART`(`screens/SeasonArt.tsx`)에도 적는다.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

from build_offers import key_out

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "packages/client/public/season"
HEIGHT = 560  # 이벤트 창에서 약 150px × 3배, 유료 칸 창에서 조금 더 크게
# 갈래 → (원본 폴더, {장수: 파일 이름}, 끝 칸 장수, 배지로 자를 (위, 아래, 가로 가운데) — 선 모습에 대한 비율)
SETS = {"samguk": ("한국삼국", {"관우": "고백신_관우", "장료": "고백신_장료4", "곽가": "고백신_곽가"}, "관우", (0.0, 0.56, 0.585))}


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    ids = {o["name"]: o["id"] for o in json.loads((ROOT / "packages/data/generated/officers.json").read_text(encoding="utf-8"))}
    for skin, (folder, files, finale, (top, bottom, mid)) in SETS.items():
        (OUT / skin).mkdir(parents=True, exist_ok=True)
        for name, stem in files.items():
            with Image.open(next((ROOT / "assets/Skins" / folder / "반영됨").glob(f"{stem}.*"))) as im:
                cell = im.convert("RGB").crop((0, 0, im.width // 5, im.height))
            art = Image.fromarray(key_out(np.array(cell)), "RGBA")
            art = art.crop(art.getchannel("A").point(lambda v: 255 if v > 24 else 0).getbbox())
            if name == finale:
                side = round(art.height * (bottom - top))
                left = round(art.width * mid - side / 2)
                bust = art.crop((left, round(art.height * top), left + side, round(art.height * top) + side))
                bust.resize((240, 240), Image.LANCZOS).save(OUT / skin / "badge.webp", quality=90)
            k = HEIGHT / art.height
            art = art.convert("RGBa").resize((round(art.width * k), HEIGHT), Image.LANCZOS).convert("RGBA")
            dst = OUT / skin / f"{ids[name]}.webp"
            art.save(dst, quality=90)
            print(f"{skin}/{dst.name} {art.size} {dst.stat().st_size // 1024}KB")


if __name__ == "__main__":
    main()
