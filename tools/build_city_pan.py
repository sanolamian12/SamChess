"""성 안 ↔ 마을 장면 전환 그림 굽기 (2026-12-14 기획자) — `npm run citypan`

메인의 [마을로] · [궁성으로]가 카메라가 옆으로 걷듯 [마을 | 고갯길 | 성 안]을 흘러가는 연출(`screens/CityPan.tsx`)의 그림이다.
원본은 기획자가 생성형 AI로 받은 것이다 — 프롬프트 `Design/장면전환_성안마을_프롬프트.html`.

    assets/icons/new/장면전환/            →  packages/client/public/citypan/
      고갯길 낮 · 황혼 · 밤.jpeg             pass-{day,dusk,night}.jpg   마을과 성 안 사이의 땅 — 메인 그림과 같은 크기(686×1536)
      운무 벽.jpeg   (순검정 바탕)           mist.png                    이음매 위의 안개 기둥 — 밝기가 불투명도
      안개 자락.jpeg (순검정 바탕)           wisp.png                    앞을 더 빨리 지나가는 안개 줄기
      가마 행렬 걷기 3칸.png                 palanquin.png               걷는 3칸을 한 줄로 — 칸마다 상자 가운데 · 바닥을 맞춘다

**그림이 없으면 건너뛴다** — `assets/`는 git에 없고(기획자 방침), 화면은 그림을 못 받으면 예전처럼 곧장 바뀐다.
"""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'assets' / 'icons' / 'new' / '장면전환'
OUT = ROOT / 'packages' / 'client' / 'public' / 'citypan'

#: 메인 · 마을 그림(`main-*.jpg` 685 · `ext-*.jpg` 686 × 1536)과 같은 크기 — 화면이 같은 `cover`로 깔아 이음매에서 높이가 안 튄다
PASS_SIZE = (686, 1536)
PASS = {'고갯길 낮': 'day', '고갯길 황혼': 'dusk', '고갯길 밤': 'night'}
#: 안개 — 화면 폭의 0.8배 정도로 늘여 쓰므로 700px 판에서도 모자라지 않을 만큼
MIST_W = 640
WISP_W = 1200
#: 가마 한 칸의 높이 — 화면에서 폭 약 62%(700px 판이면 430px 남짓)로 그린다
PAN_H = 360
#: 알파 문턱 — 그림자 끝의 옅은 얼룩까지 상자에 넣지 않는다
ALPHA_CUT = 40


def find(stem: str) -> Path | None:
    for ext in ('.png', '.jpeg', '.jpg', '.webp'):
        p = SRC / f'{stem}{ext}'
        if p.is_file():
            return p
    return None


def cover(im: Image.Image, size: tuple[int, int]) -> Image.Image:
    """`background-size: cover`와 같은 규칙으로 맞춘다 — 넘치는 쪽을 가운데에서 자른다"""
    w, h = size
    s = max(w / im.width, h / im.height)
    r = im.resize((round(im.width * s), round(im.height * s)), Image.LANCZOS)
    x, y = (r.width - w) // 2, (r.height - h) // 2
    return r.crop((x, y, x + w, y + h))


def light_layer(src: Path, width: int) -> Image.Image:
    """순검정 바탕의 흰 안개 → 흰빛 + 알파(밝기). 색은 알파로 나눠 되살린다(검은 바탕과 섞인 회색을 걷는다)"""
    im = Image.open(src).convert('RGB')
    im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
    rgb = np.asarray(im, dtype=np.float32)
    lum = rgb.max(axis=2)
    # 바탕의 잡티(0 ~ 8)는 완전히 투명하게, 나머지는 0 ~ 255로 다시 편다
    alpha = np.clip((lum - 8) * 255 / 247, 0, 255)
    color = np.clip(rgb * 255 / np.maximum(lum, 1)[..., None], 0, 255)
    out = np.dstack([color, alpha]).round().astype(np.uint8)
    return Image.fromarray(out, 'RGBA')


def palanquin(src: Path) -> Image.Image:
    """3칸을 한 줄로 다시 — 칸마다 알파 상자를 재어 가운데 · 바닥을 맞춘다(받은 그림은 칸 안에서 가로로 최대 70px 밀려 있다)"""
    im = Image.open(src).convert('RGBA')
    n = 3
    cw = im.width // n
    cells, boxes = [], []
    for i in range(n):
        c = im.crop((i * cw, 0, (i + 1) * cw, im.height))
        box = c.getchannel('A').point(lambda v: 255 if v > ALPHA_CUT else 0).getbbox()
        if not box:
            raise SystemExit(f'가마 {i + 1}칸이 비어 있다')
        cells.append(c)
        boxes.append(box)
    bw = max(b[2] - b[0] for b in boxes)
    bh = max(b[3] - b[1] for b in boxes)
    pad = 8
    fw, fh = bw + pad * 2, bh + pad * 2
    sheet = Image.new('RGBA', (fw * n, fh), (0, 0, 0, 0))
    for i, (c, b) in enumerate(zip(cells, boxes)):
        piece = c.crop(b)
        x = i * fw + (fw - piece.width) // 2          # 가로 가운데
        y = fh - pad - piece.height                    # 바닥(발 · 그림자)을 한 줄에
        sheet.alpha_composite(piece, (x, y))
    s = PAN_H / fh
    return sheet.resize((round(sheet.width * s), PAN_H), Image.LANCZOS)


def main() -> int:
    if not SRC.is_dir():
        print(f'원본 폴더가 없다 — 건너뛴다: {SRC}')
        return 0
    OUT.mkdir(parents=True, exist_ok=True)
    made: list[str] = []
    for stem, band in PASS.items():
        p = find(stem)
        if not p:
            print(f'  ! {stem} 없음 — 건너뛴다')
            continue
        cover(Image.open(p).convert('RGB'), PASS_SIZE).save(OUT / f'pass-{band}.jpg', quality=86, optimize=True, progressive=True)
        made.append(f'pass-{band}.jpg')
    for stem, name, width in (('운무 벽', 'mist.png', MIST_W), ('안개 자락', 'wisp.png', WISP_W)):
        p = find(stem)
        if not p:
            print(f'  ! {stem} 없음 — 건너뛴다')
            continue
        # 흰빛뿐이라 흑백 + 알파(LA)로 — 색을 다 들면 두 배가 넘는다
        light_layer(p, width).convert('LA').save(OUT / name, optimize=True)
        made.append(name)
    p = find('가마 행렬 걷기 3칸')
    if p:
        # 256색 — 수묵 담채라 띠가 안 보이고 크기는 3분의 1 남짓
        palanquin(p).quantize(256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.FLOYDSTEINBERG).save(OUT / 'palanquin.png', optimize=True)
        made.append('palanquin.png')
    else:
        print('  ! 가마 행렬 걷기 3칸 없음 — 건너뛴다')
    for name in made:
        f = OUT / name
        with Image.open(f) as im:
            print(f'  {name:16s} {im.width}×{im.height}  {f.stat().st_size // 1024} KB')
    print(f'출력 → {OUT}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
