#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""크레딧에 뜨는 그림 40장(`assets/credits/`)을 웹용으로 굽는다.

    python tools/build_credits.py [--force]      (npm run credits)

`public/credits/01.jpg` ~ `40.jpg` — **번호가 뜨는 차례다.** 원본 이름은 영상에서 뽑은 장면 이름이라 차례를 말하지 않는다.
차례는 아래 `ORDER`가 정한다: 군의로 열고, 밝은 장면과 어두운 장면을 섞고, 군세 앞의 장수 다음에 두 손을 모은 사람으로 닫는다
(그 마지막 장 밑에 인사말이 선다 — `client/src/screens/credits/`). 차례를 바꾸려면 줄을 옮기고 `--force`로 다시 굽는다.

원본이 640×360이라 크기는 그대로 두고 JPEG로만 바꾼다(키우지 않는다).
"""

from __future__ import annotations

import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'assets' / 'credits'
OUT = ROOT / 'packages' / 'client' / 'public' / 'credits'

ORDER = [
    'EN_1_f002_00.083s', 'CA_3_f070_02.917s', 'EN_3_f134_05.583s', 'CA_6_f239_09.958s', 'CA_4_f062_02.583s',
    'EN_1_f000_00.000s', 'CA_2_f039_01.625s', 'CA_1_f192_08.000s', 'EN_8_f048_02.000s', 'JP_6_f000_00.000s',
    'EN_5_f000_00.000s', 'EN_7_f070_02.917s', 'CA_7_f004_00.167s', 'EN_8_f096_04.000s', 'EN_1_f192_08.000s',
    'JP_5_f144_06.000s', 'KR_1_f116_04.833s', 'EN_1_f225_09.375s', 'EN_5_f176_07.333s', 'CA_8_f156_06.500s',
    'EN_2_f185_07.708s', 'KR_4_f096_04.000s', 'CA_2_f082_03.417s', 'JP_2_f143_05.958s', 'KR_9_f231_09.625s',
    'KR_6_f024_01.000s', 'EN_3_f142_05.917s', 'CA_9_f214_08.917s', 'CA_1_f119_04.958s', 'EN_3_f046_01.917s',
    'CA_8_f191_07.958s', 'JP_2_f177_07.375s', 'PT_4_f054_02.250s', 'EN_5_f191_07.958s', 'CA_5_f173_07.208s',
    'CA_5_f104_04.333s', 'CA_1_f023_00.958s', '아임레디_CA_f192_08.000s', 'KR_2_f240_10.000s', '아임레디_JP_f168_07.000s',
]


def main() -> int:
    sys.stdout.reconfigure(encoding='utf-8')
    force = '--force' in sys.argv
    if not SRC.is_dir():
        print(f'· {SRC.relative_to(ROOT)} 이 없다 — 크레딧 그림을 건너뛴다')
        return 0
    OUT.mkdir(parents=True, exist_ok=True)
    built = skipped = missing = 0
    for n, name in enumerate(ORDER, 1):
        src = SRC / f'{name}.png'
        out = OUT / f'{n:02d}.jpg'
        if not src.is_file():
            print(f'✗ {src.name} 이 없다 — {n}번째 자리가 빈다')
            missing += 1
            continue
        if not force and out.is_file() and out.stat().st_mtime >= src.stat().st_mtime:
            skipped += 1
            continue
        Image.open(src).convert('RGB').save(out, 'JPEG', quality=88, optimize=True, progressive=True)
        built += 1
    for extra in sorted({p.stem for p in SRC.glob('*.png')} - set(ORDER)):
        print(f'· {extra}.png 은 차례(ORDER)에 없다 — 안 뜬다')
    print(f'크레딧 그림: 구움 {built} · 그대로 {skipped} · 없음 {missing}')
    return 1 if missing else 0


if __name__ == '__main__':
    sys.exit(main())
