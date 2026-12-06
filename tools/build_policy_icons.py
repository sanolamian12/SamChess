"""수비 방침의 행동 아이콘 다섯을 굽는다 (2026-12-03 기획자).

원본: `assets/icons/ui/policy/{hold,escort,occupy,advance,assassinate}.jpg` — 생성 AI가 검은 바탕에 물건만 그린 것
(주문서 `Design/수비방침_행동아이콘_프롬프트.html`, 접두 A). 바탕을 걷고 다른 메달 아이콘과 **같은 금빛 고리**를 씌운다 —
테 · 바탕 원 · 그림자는 `build_icons_composed.py`의 `medal()`을 그대로 빌린다(그 파일은 안 고친다).

출력: `packages/client/public/icons/policy/stance-{행동}.png` — 화면은 `gameIcon.ts`의 `stance-*`로 부른다.
흑백(이 기물이 못 고르는 행동)은 화면이 CSS로 한다 — 그림은 컬러 한 벌만.

덧붙여 굽는 둘 (2026-12-04 기획자):
- `public/icons/policy/tactic-empty.png` — 책략 판의 빈 칸(아직 안 배운 자리). `assets/icons/ui/magics.png`의 **오른쪽 아이콘**(보랏빛 눈)을 흑백으로
- `public/icons/policy/rank-gt.png` — 순위 사이 꺾쇠 하나(`ui/turn/chevron.png`의 위 갈매기를 오른쪽으로, `build_rank_gt()`)
- `public/icons/policy/chevron-blue.png` — 포갠 종이를 넘기는 겹 꺾쇠(`ui/turn/chevron.png`의 붉은 속을 파랗게, `build_deck_chevron()`)
- `public/icons/aim/*.png` — 책략 대상 글(「[아군]에게」)의 그림 글자(2026-12-04 기획자, `build_aim_icons()`).
  이미 구운 그림(`public/`)에서 만든다 — 아군 = 붉은 기물(`ui/pieces/*-foe`), 적군 = 공격대 쪽 청동 기물(`*-mine` 그대로),
  군(軍) = 기물 셋을 겹친 것, HP 절반 = `stat-hp`의 하트 윗부분을 어둡게(`goal-hpbelow` 메달 속 그림과 같은 꼴).
  그대로 쓰는 것(King 둘 · 성채 가운데 · 군량고 · 이동 · 공격 · HP · MP)은 굽지 않고 화면이 원래 경로로 부른다(`screens/aimText.tsx`)
- `public/ui/era-stroke-ink.png` — 진군의 저장될 이름 붓선. `era-stroke.jpg`(흰 바탕의 검은 획)를 물들이지 않고 먹색 그대로
  (자르기 · 폭은 `build_ui.py`의 다른 붓선과 같은 함수 — 그 파일은 안 고친다)

    python tools/build_policy_icons.py [--sheet 대조시트.png]
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_icons_composed as bic  # noqa: E402
import build_ui as bui  # noqa: E402

SRC = bic.ICONS / "policy"
OUT = bic.PUB / "icons" / "policy"

# 행동 → (바탕색, 그림이 원을 채우는 비율, 위아래 비키기, 바탕 걷기) — 바탕색은 그 행동의 붓선 색(`build_ui.py`의 ERA_STROKE_COLORS, 2026-12-03 기획자).
# 걷기: soft = 어두운 가장자리를 밝기로 반투명(빛 번짐을 남긴다), hard = 순수한 검정만(그림 안의 검은 실루엣 · 천을 지킨다)
STANCES: dict[str, tuple[tuple[int, int, int], float, int, str]] = {
    "hold": ((45, 74, 138), .86, 0, "soft"),          # 쪽빛 #2d4a8a — 성문을 닫은 망루
    "escort": ((79, 100, 120), .84, 0, "hard"),       # 청회색 #4f6478 — 큰 방패 뒤의 장수(검은 실루엣이 바탕과 함께 걷히지 않게)
    "occupy": ((47, 127, 110), .86, 0, "soft"),       # 옥색 #2f7f6e — 군량고 + 꽂힌 깃발
    "advance": ((14, 12, 10), 1.0, -10, "soft"),      # 검정(2026-12-04 기획자 — 붓선도 먹색 `era-stroke-ink.png`) — 걷는 다리 + 칼. 원본의 몸통 위 단면을 원 밖으로 밀어 올린다
    "assassinate": ((192, 70, 28), .80, 0, "hard"),   # 주홍 #c0461c — 왕관을 찌른 단검(검은 천 리본을 지킨다)
}


AIM_OUT = bic.PUB / "icons" / "aim"


def _army(pieces: list[Image.Image]) -> Image.Image:
    """기물 셋을 겹친 「군(軍)」 — 뒤 왼쪽 · 뒤 오른쪽 · 앞 가운데(앞이 조금 크다)"""
    size = 128
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    spots = [(.62, -30, -14), (.62, 30, -14), (.72, 0, 14)]
    for im, (k, dx, dy) in zip(pieces, spots):
        t = im.convert("RGBA").resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)
        canvas.alpha_composite(t, ((size - t.width) // 2 + dx, (size - t.height) // 2 + dy))
    return canvas.crop(canvas.getchannel("A").point(lambda v: 255 if v > 8 else 0).getbbox())


def _hp_half(heart: Image.Image) -> Image.Image:
    """HP 절반 — 하트의 윗부분(그림 높이의 52% 위)을 어둡게(`goal-hpbelow` 메달 속 그림처럼 물이 반만 찬 하트)"""
    im = heart.convert("RGBA")
    box = im.getchannel("A").point(lambda v: 255 if v > 60 else 0).getbbox()
    cut = round(box[1] + (box[3] - box[1]) * .52)
    top = im.crop((0, 0, im.width, cut))
    r, g, b, a = top.split()
    dark = Image.merge("RGBA", (r.point(lambda v: v * .38), g.point(lambda v: v * .3), b.point(lambda v: v * .3), a))
    out = im.copy()
    out.paste(dark, (0, 0))
    return out


def build_aim_icons() -> None:
    pieces = bic.PUB / "ui" / "pieces"
    hp = bic.PUB / "icons" / "stat" / "stat-hp.png"
    if not pieces.is_dir() or not hp.exists():
        print("재료(public/ui/pieces · stat-hp)가 없어 대상 그림 글자를 건너뛴다")
        return
    AIM_OUT.mkdir(parents=True, exist_ok=True)
    red = lambda n: Image.open(pieces / f"{n}-foe.png").convert("RGBA")   # noqa: E731
    blue = lambda n: Image.open(pieces / f"{n}-mine.png").convert("RGBA")   # noqa: E731 — 청동 · 공격대 쪽 그림 그대로
    out = {
        "army-ally": _army([red("rock"), red("knight"), red("pawn")]),
        "army-foe": _army([blue("rock"), blue("knight"), blue("pawn")]),
        "hp-half": _hp_half(Image.open(hp)),
    }
    for name, im in out.items():
        im.save(AIM_OUT / f"{name}.png", optimize=True)
    print(f"대상 그림 글자 {len(out)}장 → {AIM_OUT.relative_to(bic.ROOT)}")


def build_rank_gt() -> None:
    """순위 사이 꺾쇠 하나(2026-12-05 기획자) — `ui/turn/chevron.png`(겹 갈매기, 아래를 본다)의 **위 갈매기 하나**만 떼어 오른쪽을 보게 돌린다.
    두 갈매기는 알파로 이어지지 않은 덩어리 둘이라 연결 성분으로 가른다 → `public/icons/policy/rank-gt.png`"""
    from collections import deque
    src = bic.PUB / "ui" / "turn" / "chevron.png"
    if not src.exists():
        print("재료(public/ui/turn/chevron.png)가 없어 순위 꺾쇠를 건너뛴다")
        return
    im = Image.open(src).convert("RGBA")
    w, h = im.size
    a = im.getchannel("A").load()
    seen: set[tuple[int, int]] = set()
    parts: list[set[tuple[int, int]]] = []
    for y in range(h):
        for x in range(w):
            if a[x, y] > 10 and (x, y) not in seen:
                part = {(x, y)}
                seen.add((x, y))
                q = deque([(x, y)])
                while q:
                    cx, cy = q.popleft()
                    for nx, ny in ((cx + 1, cy), (cx - 1, cy), (cx, cy + 1), (cx, cy - 1)):
                        if 0 <= nx < w and 0 <= ny < h and (nx, ny) not in seen and a[nx, ny] > 10:
                            seen.add((nx, ny))
                            part.add((nx, ny))
                            q.append((nx, ny))
                parts.append(part)
    top = min((p for p in parts if len(p) > 200), key=lambda p: min(y for _, y in p))
    out = Image.new("RGBA", im.size, (0, 0, 0, 0))
    px, opx = im.load(), out.load()
    for x, y in top:
        opx[x, y] = px[x, y]
    out = out.crop(out.getbbox()).rotate(90, expand=True)   # 아래 → 오른쪽(반시계 90도)
    (OUT / "rank-gt.png").parent.mkdir(parents=True, exist_ok=True)
    out.save(OUT / "rank-gt.png", optimize=True)
    print(f"순위 꺾쇠 → {(OUT / 'rank-gt.png').relative_to(bic.ROOT)}")


def build_deck_chevron() -> None:
    """포갠 종이를 넘기는 겹 꺾쇠(2026-12-05 기획자) — `ui/turn/chevron.png`(금테 · 붉은 속, 아래를 본다)의 **붉은 속만** 파랗게.
    금테(R ≈ G > B)는 그대로 두고, R이 G · B보다 한참 큰 붉은 화소만 R ↔ B를 바꿔 밝기를 지킨 채 파랑으로 → `public/icons/policy/chevron-blue.png`"""
    src = bic.PUB / "ui" / "turn" / "chevron.png"
    if not src.exists():
        print("재료(public/ui/turn/chevron.png)가 없어 겹 꺾쇠를 건너뛴다")
        return
    im = Image.open(src).convert("RGBA")
    px = im.load()
    for y in range(im.height):
        for x in range(im.width):
            r, g, b, a = px[x, y]
            if a and r - g > 50 and r - b > 30:
                px[x, y] = (g, min(255, g + (r - g) * 45 // 100), r, a)
    OUT.mkdir(parents=True, exist_ok=True)
    im.save(OUT / "chevron-blue.png", optimize=True)
    print(f"겹 꺾쇠 → {(OUT / 'chevron-blue.png').relative_to(bic.ROOT)}")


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
    # 책략 빈 칸 — magics.png(투명 바탕, 아이콘 둘)의 오른쪽 절반을 바짝 자르고 흑백
    magics = bic.ICONS / "magics.png"
    if magics.exists():
        im = Image.open(magics).convert("RGBA")
        right = im.crop((im.width // 2, 0, im.width, im.height))
        right = right.crop(right.getchannel("A").point(lambda v: 255 if v > 8 else 0).getbbox())
        right.thumbnail((256, 256), Image.LANCZOS)
        r, g, b, a = right.split()
        grey = Image.merge("RGB", (r, g, b)).convert("L")
        Image.merge("RGBA", (grey, grey, grey, a)).save(OUT / "tactic-empty.png", optimize=True)
        print("빈 칸 → tactic-empty.png")
    else:
        print(f"  없음: {magics.name} — 빈 칸을 건너뛴다")
    ink = bui.SRC / "era-stroke.jpg"
    if ink.exists():
        bui.build_era_stroke(bui.tint_on_white(bui.load(ink), "#1a1410")).save(bui.OUT_UI / "era-stroke-ink.png")
        print("붓선 → era-stroke-ink.png")
    build_aim_icons()
    build_rank_gt()
    build_deck_chevron()
    if args.sheet and made:
        sheet = Image.new("RGB", (len(made) * 270, 270), (120, 92, 60))
        for i, (_, im) in enumerate(made):
            sheet.paste(im, (i * 270 + 7, 7), im)
        sheet.save(args.sheet)
        print(f"대조 시트 → {args.sheet}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
