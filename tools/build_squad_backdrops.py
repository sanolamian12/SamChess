"""부대 배경 띠 두 장 — 장수가 최대 다섯 서는 줄의 바탕 (2026-12-07 기획자).

야전용 · 공성전용 한 장씩, 가로 3.5 : 세로 1. 출정하기의 상대 상세(적군 줄) · 병영 부대 관리 · 부대 편집이 함께 쓴다.
원본은 기획자가 받아 온 전용 그림(프롬프트는 `Design/부대배경_프롬프트.html`) — 비율이 다르면 위아래 여분을 `CROPS`의 몫대로 덜어 낸다.

    python tools/build_squad_backdrops.py

원본 `assets/Backgrounds/landscape/squad-{field,siege}.png` → 출력 `packages/client/public/backgrounds/squad-{field,siege}.jpg`.
가장자리 흐림은 그림에 굽지 않고 화면(CSS `mask-image`)이 한다 — 칸 크기마다 흐림 폭이 같아야 해서다.
"""

from __future__ import annotations

from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "assets" / "Backgrounds" / "landscape"
OUT = ROOT / "packages" / "client" / "public" / "backgrounds"

RATIO = 3.5
WIDTH = 1050
"""출력 폭 — 700px 프레임의 판 안 폭(약 640px)을 레티나 두 배 가까이 덮는다"""

CROPS: dict[str, tuple[str, float]] = {
    # 출력 이름: (원본, 띠 윗변의 세로 자리 — 잘라 낼 여분 중 위에서 떼는 몫)
    # 기획자가 받아 온 전용 그림(2026-12-07, 2137 × 736 ≈ 2.9 : 1) — 아래 땅은 남기고 하늘을 조금 덜어 3.5 : 1로
    "squad-field": ("squad-field.png", .7),
    "squad-siege": ("squad-siege.png", .7),
}


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for name, (src, top) in CROPS.items():
        path = SRC / src
        if not path.exists():
            print(f"  건너뜀 — 원본 없음: {path}")
            continue
        with Image.open(path) as im:
            im = im.convert("RGB")
            h = min(im.height, round(im.width / RATIO))
            y = round((im.height - h) * top)
            strip = im.crop((0, y, im.width, y + h)).resize((WIDTH, round(WIDTH / RATIO)), Image.LANCZOS)
            dst = OUT / f"{name}.jpg"
            strip.save(dst, quality=86, optimize=True, progressive=True)
            print(f"  {dst.relative_to(ROOT)}  {strip.width}×{strip.height}")


if __name__ == "__main__":
    main()
