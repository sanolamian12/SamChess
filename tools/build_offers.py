#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""금화 충전 판의 묶음 상품 그림 — `assets/icons/new/offer/{offer-상품 · deal-꾸밈}.*` → `public/market/` 같은 이름 `.png` (2026-12-27, 수익 모델 ③-4).

    python tools/build_offers.py

받은 그림은 단색 바탕(초록 또는 마젠타 — 네 귀퉁이를 보고 가린다)이고, 바탕 빛깔이 센 만큼 투명하게 걷는다.
팔과 몸 사이처럼 안에 갇힌 바탕도 걷는다(바깥과 이어진 것만 걷지 않는다). 가장자리에 밴 바탕 빛은 눌러 뺀다.
여러 안으로 받은 것(`deal-ribbon-a` …)은 꼬리(`-a`)를 떼고 굽는다 — 폴더에는 고른 안 하나만 둔다.
도시 작동 인장(`seal-work-*`)은 한 장에 정상(왼쪽) · 휴면(오른쪽)이 나란하다 → 반으로 갈라 `public/icons/city/seal-work-{on|off}.png`(2026-12-28, `WorkSeal.tsx`).

그림이 없으면 건너뛴다. 꾸밈(`deal-title` 제목 띠 · `deal-ribbon` 띠지 · `deal-sold` 도장)을 받았으면 `OfferView.tsx`의 `HAS_DEAL`에도 이름을 적는다.
"""
import re
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "assets/icons/new/offer"
OUT = ROOT / "packages/client/public/market"
SIZE = 400  # 칸이 iPhone 15에서 약 100px × 3배
SEAL_OUT = ROOT / "packages/client/public/icons/city"
SEAL_SIZE = 160  # 인장은 약 30px × 3배, 메인에서 조금 더 크게
DEAL_SIZE = {"deal-title": 1000}  # 제목 띠는 칸 폭(약 300px)을 다 쓴다. 나머지 꾸밈은 `SIZE`
LOCK_CUT = 0.692  # 자물쇠 판에서 글자 자리(아래 칸)가 시작하는 높이 — 위 · 아래를 갈라 아래 칸만 글 길이만큼 늘린다
LO, HI = 60, 170  # 바탕 빛깔의 세기 — LO 아래는 그림, HI 위는 바탕


def key_out(rgb: np.ndarray) -> np.ndarray:
    c = rgb.astype(np.float32)
    r, g, b = c[..., 0], c[..., 1], c[..., 2]
    corner = np.median(np.concatenate([c[:8, :8].reshape(-1, 3), c[-8:, -8:].reshape(-1, 3), c[:8, -8:].reshape(-1, 3), c[-8:, :8].reshape(-1, 3)]), axis=0)
    green = corner[1] > 200 and corner[0] < 80 and corner[2] < 80
    magenta = corner[1] < 80 and corner[0] > 200 and corner[2] > 200
    if not green and not magenta:
        raise SystemExit(f"바탕이 초록도 마젠타도 아니다: {corner}")
    k = g - np.maximum(r, b) if green else np.minimum(r, b) - g
    alpha = 1 - np.clip((k - LO) / (HI - LO), 0, 1)
    near = ndimage.binary_dilation(alpha < 1, iterations=4)  # 바탕 곁에서만 물든 빛을 뺀다 — 옷 빛깔은 그대로
    spill = np.where(near, np.maximum(k, 0), 0)
    if green:
        g = g - spill
    else:
        r, b = r - spill, b - spill
    a = alpha * 255
    lab, n = ndimage.label(a > 24)  # 떨어진 부스러기
    if n:
        size = ndimage.sum(a > 24, lab, range(1, n + 1))
        a[np.isin(lab, [i + 1 for i, s in enumerate(size) if s < 150])] = 0
    return np.dstack([r, g, b, a]).clip(0, 255).astype(np.uint8)


def save(out: Image.Image, size: int, dst: Path) -> None:
    out = out.crop(out.getchannel("A").point(lambda v: 255 if v > 24 else 0).getbbox())
    k = min(1, size / max(out.size))
    out = out.convert("RGBa").resize((round(out.width * k), round(out.height * k)), Image.LANCZOS).convert("RGBA")
    out.save(dst, optimize=True)
    print(f"{dst.name} {out.size} {dst.stat().st_size // 1024}KB")


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    for src in sorted([*SRC.glob("offer-*.*"), *SRC.glob("deal-*.*")]):
        with Image.open(src) as im:
            out = Image.fromarray(key_out(np.array(im.convert("RGB"))), "RGBA")
        name = re.sub(r"-[a-d]$", "", src.stem)
        if name == "deal-locked":
            out = out.crop(out.getchannel("A").point(lambda v: 255 if v > 24 else 0).getbbox())
            cut = round(out.height * LOCK_CUT)
            save(out.crop((0, 0, out.width, cut)), SIZE, OUT / "deal-locked.png")
            save(out.crop((0, cut, out.width, out.height)), SIZE, OUT / "deal-locked-plate.png")
            continue
        save(out, DEAL_SIZE.get(name, SIZE), OUT / f"{name}.png")
    for src in SRC.glob("seal-work-*.*"):
        with Image.open(src) as im:
            both = Image.fromarray(key_out(np.array(im.convert("RGB"))), "RGBA")
        mid = both.width // 2
        for name, box in (("on", (0, 0, mid, both.height)), ("off", (mid, 0, both.width, both.height))):
            save(both.crop(box), SEAL_SIZE, SEAL_OUT / f"seal-work-{name}.png")


if __name__ == "__main__":
    main()
