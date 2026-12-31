"""중원 그림 굽기 (2026-12-26 기획자) — `npm run jungwon`

원본은 기획자가 생성형 AI로 받은 것이다 — 프롬프트 `Design/중원_배경_프롬프트.md`.

    assets/icons/new/중원/              →  packages/client/public/jungwon/
      field-{day,dusk,night}.jpg          field-*.jpg    중원 메인 — 성 안 그림과 같은 크기(686×1536)
      road-{day,dusk,night}.jpg           road-*.jpg     성 안과 중원 사이의 땅 (`screens/CityPan.tsx`)
      ride-run.png (2 × 2 = 4칸)          cavalry.png    달리는 기마 부대 — 한 줄로 편다
      merit.png                           merit.png      전공(군막의 화폐) 아이콘
      wave-icon.png                       wave.png       배수진의 Wave 아이콘
      rank-focus.png                      rank.png       배수진 순위표의 내 줄 테두리
      swap-frame.png                      swap.png       비무대 — 이웃한 두 자리를 잇는 ㄷ자 받침(9분할)
      order-numbers.png                   order.png      비무대 — 차례 번호 1 ~ 5 (다섯 칸 한 줄)
      plate-{south,north}.png             같은 이름      영웅결집 대기실 — 남군 · 북군 제목 줄
      ready-stamp.png                     같은 이름      영웅결집 대기실 — [준비] 호랑이 인장
      star.png                            같은 이름      옛 전장 — 난이도 별 하나, 초록 바탕을 걷는다 (프롬프트 `Design/중원_안내/별아이콘_프롬프트.html`)
      gate-ride.png                       gate.png       [중원으로] · [궁성으로] 단추
      {곳}-{1,2}-{시간대}.jpg             같은 이름      다섯 곳으로 들어가는 길 (`screens/backdrop.ts`의 `introFrames`)
      {곳}-{시간대}.jpg                   같은 이름      다섯 곳의 화면 배경 — 들어가는 길의 셋째 장 (`screens/FieldScreen.tsx`)

**그림이 없으면 건너뛴다** — `assets/`는 git에 없고, 화면은 사잇길을 못 받으면 흐르지 않고 곧장 바뀐다.
"""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
from PIL import Image

from build_city_pan import ALPHA_CUT, PASS_SIZE, cover
from build_offers import key_out

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'assets' / 'icons' / 'new' / '중원'
OUT = ROOT / 'packages' / 'client' / 'public' / 'jungwon'

BANDS = ('day', 'dusk', 'night')
#: 다섯 곳 — `backdrop.ts`의 `FIELD_PLACES`와 같은 이름
PLACES = ('rally', 'arena', 'laststand', 'ruins', 'camp')
#: 기마 부대 한 칸의 폭 — 화면 폭에 꽉 차게 그린다(700px 판까지)
RIDE_W = 700
GATE_W = 320
#: 여백을 걷고 높이만 맞춰 굽는 것 — 나가는 이름 · 높이
ICONS = {'wave-icon.png': ('wave.png', 160), 'rank-focus.png': ('rank.png', 120), 'swap-frame.png': ('swap.png', 99),
         'plate-south.png': ('plate-south.png', 110), 'plate-north.png': ('plate-north.png', 110), 'ready-stamp.png': ('ready-stamp.png', 180), 'star.png': ('star.png', 96)}
#: 비무대의 차례 번호 1 ~ 5 — 다섯 칸을 등분한 한 장이라 여백을 안 걷는다
ORDER_SIZE = (1400, 280)


def solid(im: Image.Image) -> tuple[int, int, int, int]:
    box = im.getchannel('A').point(lambda v: 255 if v > ALPHA_CUT else 0).getbbox()
    if not box:
        raise SystemExit('그림이 비어 있다')
    return box


def cavalry(src: Path) -> Image.Image:
    """네 칸을 한 줄로. 칸마다 따로 맞추지 않는다 — 먼지 크기가 달라 상자로 맞추면 말이 튄다. 모든 칸을 같은 상자로 자른다"""
    im = Image.open(src).convert('RGBA')
    w, h = im.width // 2, im.height // 2
    cells = [im.crop((x * w, y * h, (x + 1) * w, (y + 1) * h)) for y in (0, 1) for x in (0, 1)]
    boxes = [solid(c) for c in cells]
    box = (min(b[0] for b in boxes), min(b[1] for b in boxes), max(b[2] for b in boxes), max(b[3] for b in boxes))
    fh = round((box[3] - box[1]) * RIDE_W / (box[2] - box[0]))
    sheet = Image.new('RGBA', (RIDE_W * 4, fh), (0, 0, 0, 0))
    for i, c in enumerate(cells):
        sheet.paste(c.crop(box).resize((RIDE_W, fh), Image.LANCZOS), (i * RIDE_W, 0))
    return sheet.quantize(256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.FLOYDSTEINBERG)


def main() -> int:
    if not SRC.is_dir():
        print(f'원본 폴더가 없다 — 건너뛴다: {SRC}')
        return 0
    OUT.mkdir(parents=True, exist_ok=True)
    made: list[Path] = []
    places = [f'{p}{n}' for p in PLACES for n in ('-1', '-2', '')]
    for name in [f'{k}-{b}.jpg' for k in ('field', 'road', *places) for b in BANDS] + ['ride-run.png', 'gate-ride.png', 'merit.png', 'order-numbers.png', *ICONS]:
        src = SRC / name
        if not src.is_file():
            print(f'  ! {name} 없음 — 건너뛴다')
            continue
        if name == 'ride-run.png':
            out = OUT / 'cavalry.png'
            cavalry(src).save(out, optimize=True)
        elif name == 'gate-ride.png':
            out = OUT / 'gate.png'
            im = Image.open(src).convert('RGBA')
            im.resize((GATE_W, round(im.height * GATE_W / im.width)), Image.LANCZOS).save(out, optimize=True)
        elif name == 'order-numbers.png':
            out = OUT / 'order.png'
            Image.open(src).convert('RGBA').resize(ORDER_SIZE, Image.LANCZOS).save(out, optimize=True)
        elif name in ICONS:
            to, h = ICONS[name]
            out = OUT / to
            im = Image.open(src)
            # 별은 초록 바탕째 받았다
            im = Image.fromarray(key_out(np.array(im.convert('RGB'))), 'RGBA') if name == 'star.png' else im.convert('RGBA')
            im = im.crop(solid(im))
            im.resize((round(im.width * h / im.height), h), Image.LANCZOS).save(out, optimize=True)
        elif name == 'merit.png':
            out = OUT / name
            im = Image.open(src).convert('RGBA')
            im = im.crop(im.getbbox())
            im.resize((round(im.width * 160 / im.height), 160), Image.LANCZOS).save(out, optimize=True)
        else:
            out = OUT / name
            cover(Image.open(src).convert('RGB'), PASS_SIZE).save(out, quality=86, optimize=True, progressive=True)
        made.append(out)
    for f in made:
        with Image.open(f) as im:
            print(f'  {f.name:16s} {im.width}×{im.height}  {f.stat().st_size // 1024} KB')
    print(f'출력 → {OUT}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
