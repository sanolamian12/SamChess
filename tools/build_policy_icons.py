"""수비 방침의 행동 아이콘 다섯을 굽는다 (2026-12-03 기획자).

원본: `assets/icons/ui/policy/{hold,escort,occupy,advance,assassinate}.jpg` — 생성 AI가 검은 바탕에 물건만 그린 것
(주문서 `Design/수비방침_행동아이콘_프롬프트.html`, 접두 A). 바탕을 걷고 다른 메달 아이콘과 **같은 금빛 고리**를 씌운다 —
테 · 바탕 원 · 그림자는 `build_icons_composed.py`의 `medal()`을 그대로 빌린다(그 파일은 안 고친다).

출력: `packages/client/public/icons/policy/stance-{행동}.png` — 화면은 `gameIcon.ts`의 `stance-*`로 부른다.
흑백(이 기물이 못 고르는 행동)은 화면이 CSS로 한다 — 그림은 컬러 한 벌만.

    python tools/build_policy_icons.py [--sheet 대조시트.png]
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_icons_composed as bic  # noqa: E402

SRC = bic.ICONS / "policy"
OUT = bic.PUB / "icons" / "policy"

# 행동 → (바탕색, 그림이 원을 채우는 비율, 위아래 비키기, 바탕 걷기) — 바탕색은 그 행동의 붓선 색(`build_ui.py`의 ERA_STROKE_COLORS, 2026-12-03 기획자).
# 걷기: soft = 어두운 가장자리를 밝기로 반투명(빛 번짐을 남긴다), hard = 순수한 검정만(그림 안의 검은 실루엣 · 천을 지킨다)
STANCES: dict[str, tuple[tuple[int, int, int], float, int, str]] = {
    "hold": ((45, 74, 138), .86, 0, "soft"),          # 쪽빛 #2d4a8a — 성문을 닫은 망루
    "escort": ((79, 100, 120), .84, 0, "hard"),       # 청회색 #4f6478 — 큰 방패 뒤의 장수(검은 실루엣이 바탕과 함께 걷히지 않게)
    "occupy": ((47, 127, 110), .86, 0, "soft"),       # 옥색 #2f7f6e — 군량고 + 꽂힌 깃발
    "advance": ((168, 121, 46), 1.0, -10, "soft"),    # 누런 황토 #a8792e — 걷는 다리 + 칼. 원본의 몸통 위 단면을 원 밖으로 밀어 올린다
    "assassinate": ((192, 70, 28), .80, 0, "hard"),   # 주홍 #c0461c — 왕관을 찌른 단검(검은 천 리본을 지킨다)
}


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser()
    ap.add_argument("--sheet", help="눈으로 볼 대조 시트를 이 경로에 쓴다")
    args = ap.parse_args()
    if not bic.PUB.is_dir() or not bic.RING_SRC.exists() or not SRC.is_dir():
        print("재료(public/ · 메달 테 원본 · assets/icons/ui/policy/)가 없어 건너뛴다")
        return 0
    bic.RING, bic.INNER, bic.HELMET = bic.load_ring()
    OUT.mkdir(parents=True, exist_ok=True)
    made: list[tuple[str, Image.Image]] = []
    for name, (bg, fill, dy, key) in STANCES.items():
        src = SRC / f"{name}.jpg"
        if not src.exists():
            print(f"  없음: {src.name} — 건너뛴다")
            continue
        raw = Image.open(src).convert("RGB")
        obj = bic.trim(bic.knock_black(raw, level=18) if key == "hard" else bic.key_black_soft(raw), floor=24)
        im = bic.medal(obj, bg=bg, fill=fill, dy=dy)
        im = im.resize((256, 256), Image.LANCZOS)
        im.save(OUT / f"stance-{name}.png", optimize=True)
        made.append((name, im))
    print(f"{len(made)}장 → {OUT.relative_to(bic.ROOT)}")
    if args.sheet and made:
        sheet = Image.new("RGB", (len(made) * 270, 270), (120, 92, 60))
        for i, (_, im) in enumerate(made):
            sheet.paste(im, (i * 270 + 7, 7), im)
        sheet.save(args.sheet)
        print(f"대조 시트 → {args.sheet}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
