"""홈페이지(packages/site) 그림 굽기 — 게임 그림을 웹에 맞게 줄여 packages/site/public/img/에 둔다.

    python tools/build_site_images.py

원본(assets/)도 나온 것도 git에 없다 — 사이트는 그림이 있는 이 컴퓨터에서 만들어 올린다.
빠진 원본이 있으면 멈춘다(그림 없는 사이트가 조용히 올라가지 않게).
"""
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'packages/site/public/img'
PUB = ROOT / 'packages/client/public'
LAND = ROOT / 'assets/Backgrounds/landscape'
# 나오는 이름: (원본, 가장 넓은 폭, 도트 그림인가)
JOBS = {
    'hero-wide': (LAND / 'main-dusk.jpg.jpg', 1456, False),
    'hero-tall': (PUB / 'backgrounds/main-dusk.jpg', 687, False),
    'scene-battle': (LAND / 'squad-siege.png', 1100, False),
    'scene-city': (LAND / 'ext-day.jpg.jpg', 1100, False),
    'scene-tale': (PUB / 'collections/baek-je-seong-tak-go.jpg', 1100, False),
    **{f'officer-{k}': (PUB / f'portraits/{k}.png', 96, True) for k in ('yu-bi', 'gwan-u', 'jo-jo', 'yeo-po', 'son-gwon')},
}


def main() -> None:
    missing = [str(s) for s, _, _ in JOBS.values() if not s.exists()]
    if missing:
        raise SystemExit('원본이 없다:\n' + '\n'.join(missing))
    OUT.mkdir(parents=True, exist_ok=True)
    for name, (src, width, pixel) in JOBS.items():
        im = Image.open(src).convert('RGBA' if pixel else 'RGB')
        if im.width > width:  # 키우지는 않는다
            im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
        im.save(OUT / f'{name}.webp', lossless=pixel, quality=82, method=6)
    total = sum(p.stat().st_size for p in OUT.glob('*.webp'))
    print(f'{len(JOBS)}장 · {total / 1024:.0f} KB → {OUT.relative_to(ROOT)}')


if __name__ == '__main__':
    main()
