"""홈페이지(packages/site) 그림 굽기 — 게임 그림을 웹에 맞게 줄여 packages/site/public/에 둔다.

    python tools/build_site_images.py

- `img/`   첫 화면(수묵화를 노을에 물들인 합성) · 장수 · 도시 · 이야기 · 일기토 · 기물
- `voice/` 고유기술 대사
원본(assets/)도 나온 것도 git에 없다 — 사이트는 그림이 있는 이 컴퓨터에서 만들어 올린다.
빠진 원본이 있으면 멈춘다(그림 없는 사이트가 조용히 올라가지 않게). 전투 영상은 `tools/site_video.ts`.
"""
import json
import shutil
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image, ImageChops, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
SITE = ROOT / 'packages/site'
OUT = SITE / 'public/img'
VOICE = SITE / 'public/voice'
PUB = ROOT / 'packages/client/public'
LAND = ROOT / 'assets/Backgrounds/landscape'
SHOW = json.loads((SITE / 'src/show.json').read_text(encoding='utf8'))
GEN = ROOT / 'packages/data/generated'
OFFICERS = json.loads((GEN / 'officers.json').read_text(encoding='utf8'))
STARS = [o for o in OFFICERS if o['grade'] == 'S']
VOICES = ('KR', 'EN')

FRAME = (408, 360)  # anims-hd 한 칸 — client의 battle/animSheet.ts와 짝
LOOP = (0, 1, 2, 3)  # 평상 → 사이 세 칸
WALK = (5, 6)


def need(p: Path) -> Path:
    if not p.exists():
        raise SystemExit(f'원본이 없다: {p}')
    return p


def save(im: Image.Image, name: str, quality: int = 80, lossless: bool = False) -> None:
    im.save(OUT / f'{name}.webp', quality=quality, lossless=lossless, method=5)


def fit(im: Image.Image, width: int) -> Image.Image:
    return im if im.width <= width else im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)


def ramp(size: tuple[int, int], stops: list[tuple[float, tuple[int, int, int]]]) -> Image.Image:
    """위에서 아래로 흐르는 색"""
    w, h = size
    col = Image.new('RGB', (1, h))
    for y in range(h):
        t = y / (h - 1)
        a, b = next(((p, q) for p, q in zip(stops, stops[1:]) if p[0] <= t <= q[0]))
        k = (t - a[0]) / (b[0] - a[0])
        col.putpixel((0, y), tuple(round(m + (n - m) * k) for m, n in zip(a[1], b[1])))
    return col.resize((w, h))


DUSK = [(0, (122, 52, 74)), (.3, (214, 92, 62)), (.58, (247, 160, 84)), (.8, (255, 214, 146)), (1, (214, 130, 84))]


def sky(size: tuple[int, int]) -> Image.Image:
    """노을 하늘 — 색은 위 DUSK, 구름의 결만 게임 하늘 그림에서"""
    base = ramp(size, DUSK)
    src = Image.open(need(LAND / 'sky-dusk.jpg.jpg')).convert('RGB')
    cw = min(src.width, round(src.height * size[0] / size[1]))  # 비율대로 잘라 쓴다 — 늘리면 구름이 기둥이 된다
    x = (src.width - cw) // 2
    cloud = src.crop((x, 0, x + cw, src.height)).resize(size, Image.LANCZOS).filter(ImageFilter.GaussianBlur(2))
    return Image.blend(base, ImageChops.soft_light(base, cloud), .8)


def ink() -> Image.Image:
    im = Image.open(need(ROOT / 'assets/Collections/인중여포 마중적토.jpg.jpg')).convert('L')
    return im.point(lambda v: min(255, round(max(0, v - 8) * 255 / 232)))  # 종이를 흰색까지 올려 노을이 그대로 비치게


def hero() -> None:
    w, h = 3000, 991
    save(ImageChops.multiply(sky((w, h)), ink().resize((w, h), Image.LANCZOS).convert('RGB')), 'hero-wide', 82)
    # 세로 — 여포만 크게. 위는 하늘, 가장자리는 종이 흰색으로 풀어 잘린 티를 없앤다
    src = ink()
    cut = src.crop((round(src.width * .262), 0, round(src.width * .668), src.height))
    W, H = 1080, 2000
    cw = 1180
    cut = cut.resize((cw, round(cut.height * cw / cut.width)), Image.LANCZOS)
    mask = Image.new('L', cut.size, 0)
    mask.paste(255, (40, 30, cw - 40, cut.height))
    cut = Image.composite(cut, Image.new('L', cut.size, 255), mask.filter(ImageFilter.GaussianBlur(26)))
    page = Image.new('L', (W, H), 255)
    page.paste(cut, ((W - cw) // 2, 905))
    save(ImageChops.multiply(sky((W, H)), page.convert('RGB')), 'hero-tall', 80)


def strip(officer: str, frames: tuple[int, ...], scale: float) -> Image.Image:
    sheet = Image.open(need(PUB / f'anims-hd/{officer}.webp')).convert('RGBA')
    fw, fh = FRAME
    out = Image.new('RGBA', (fw * len(frames), fh))
    for i, f in enumerate(frames):
        out.paste(sheet.crop((f * fw, 0, (f + 1) * fw, fh)), (i * fw, 0))
    return out.resize((round(fw * scale) * len(frames), round(fh * scale)), Image.LANCZOS)


def star(o: dict) -> None:
    oid, skill = o['id'], o['uniqueSkill']
    im = Image.open(need(PUB / f'battle/{oid}.jpg')).convert('L')
    save(fit(im, 760), f'ink-{oid}', 80)
    save(fit(im, 120), f'face-{oid}', 72)
    save(strip(oid, LOOP, .9), f'loop-{oid}', 84)
    for n in range(1, 5):
        save(Image.open(need(PUB / f'skills/action/{skill}/{n}.jpg')).convert('RGB'), f'skill-{skill}-{n}', 74)
    for v in VOICES:
        shutil.copyfile(need(PUB / f'skillvoice/{skill}.{v}.mp3'), VOICE / f'{skill}.{v}.mp3')


def rest() -> None:
    for band in ('day', 'dusk', 'night'):
        save(Image.open(need(LAND / f'main-{band}.jpg.jpg')).convert('RGB'), f'city-{band}-wide', 82)
        save(Image.open(need(PUB / f'backgrounds/main-{band}.jpg')).convert('RGB'), f'city-{band}-tall', 80)
    for s in SHOW['stories']:
        im = Image.open(need(PUB / f'collections/{s}.jpg')).convert('RGB')
        save(im, f'story-{s}', 80)
    for n in range(1, 6):
        save(Image.open(need(PUB / f"duel/scene/{SHOW['duel']}-{n}.jpg")).convert('RGB'), f'duel-{n}', 80)
    for p in ('king', 'rock', 'queen', 'bishop', 'knight', 'pawn'):
        save(Image.open(need(PUB / f'ui/pieces/{p}-mine.png')).convert('RGBA'), f'piece-{p}', 88)
    save(Image.open(need(PUB / 'ui/chessmap.png')).convert('RGB').crop((150, 190, 600, 640)).resize((900, 900), Image.LANCZOS), 'board', 78)
    for oid in SHOW['march']:
        save(strip(oid, WALK, .55), f'walk-{oid}', 86)


def main() -> None:
    sys.stdout.reconfigure(encoding='utf-8')
    for d in (OUT, VOICE):
        d.mkdir(parents=True, exist_ok=True)
        for old in d.iterdir():
            old.unlink()
    with ThreadPoolExecutor(6) as ex:
        jobs = [ex.submit(hero), ex.submit(rest), *(ex.submit(star, o) for o in STARS)]
        for j in jobs:
            j.result()
    for d in (OUT, VOICE):
        fs = list(d.iterdir())
        print(f'{d.relative_to(ROOT)} — {len(fs)}개 · {sum(f.stat().st_size for f in fs) / 1048576:.1f} MB')


if __name__ == '__main__':
    main()
