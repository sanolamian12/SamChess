#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""꼬마 애니메이션의 이동 · 공격 · 피격이 오른쪽을 보는지 재서 뒤집을 곳을 `tools/anim_facing.json`에 적는다 (2026-11-29 기획자).

    python tools/measure_anim_facing.py            # 구운 시트(anims-hd) 전원을 재서 표를 고친다
    python tools/measure_anim_facing.py 간옹 감녕   # 그 장수만
    python tools/measure_anim_facing.py --cells     # 공격 7 · 8 · 9 · 피격 14 ~ 17을 칸 하나씩 → anim_cell_facing.json (2026-12-01)

**규칙(기획자)** — 이동은 오른쪽으로 걷고, 공격은 준비 동작(7 · 8칸)과 공격 자세(9칸)가 모두 오른쪽의 적을 보며, 피격은
**오른쪽을 본 채 맞고 뒤(왼쪽)로 넘어진다** — 누운 칸은 머리가 왼쪽 · 발이 오른쪽, 무릎 꿇는 장수는 오른쪽을 본다.

판정은 YuNet(`assets/models/`, `measure_faces.py`와 같은 모델)의 「코 x − 두 눈 가운데 x」(오른쪽이 +). 가로로 누운 칸은 그림을
90° 돌려 얼굴을 찾고 머리가 몸 가운데의 어느 쪽인지 본다. 서 있는 칸에서 돌린 검출은 쓰지 않는다(엉뚱하게 잡힌다).
- 기준 자세(4 · 9 · 14칸 — 지금 액션 시트의 칸): 코가 왼쪽으로 3px(408 칸 기준) 넘게 비키면 뒤집는다.
- 사이 칸(한 장 — 5 · 6 / 7 · 8 / 15 · 16 · 17): 평균이 왼쪽으로 3px 넘으면 장째 뒤집는다. 피격은 마지막 칸이 누운 그림이면
  그 칸의 머리 쪽 하나로 정한다(선 칸은 맞는 순간 고개를 돌려 흔들린다 — 곽준은 서서 오른쪽을 보다 머리를 오른쪽에 두고 눕는다).
얼굴이 정면이라 ±3px 안이면 그대로 둔다(공격 자세 40여 명이 그렇다 — 친 쪽은 거의 다 오른쪽이었다).

**표는 「지금 구운 시트에서 더 뒤집을 곳」을 기존 표에 XOR로 더한다** — 표대로 구운 시트를 다시 재면 바뀌는 것이 없다.
굽기(`build_anim_frames.py`)가 표를 읽는다. 표를 고친 뒤 그 장수들을 다시 굽는다(`npm run anims -- --only …`).
**다시 굽기 전에 또 재지 않는다** — 시트가 그대로라 같은 곳을 또 「왼쪽」으로 재고 XOR이 표를 되돌린다.
2026-11-29 첫 측정: 공격 기준 1(간옹) · 공격 사이 17 · 이동 사이 1(동소) · 피격 100여 명 — 피격 105명을 뒤집은 모습으로 눈 확인했다.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
MODEL = ROOT / "assets" / "models" / "face_detection_yunet_2023mar.onnx"
OFFICERS = ROOT / "packages" / "data" / "generated" / "officers.json"
SHEETS = ROOT / "packages" / "client" / "public" / "anims-hd"
TABLE = ROOT / "tools" / "anim_facing.json"
EXTRA = {"bandit": "황건적"}          # build_anim_frames.py의 EXTRA_NAMES

CW, CH = 408, 360                    # anims-hd 한 칸
UP = 2                               # 검출 전에 키우는 배율
SCORE = 0.25                         # 검출 문턱 — 0.5에서는 옆얼굴 60여 칸이 안 잡혔다
DIR_MIN = 3.0                        # 「왼쪽」으로 볼 코의 비킴(px, 408 칸)
LYING = 1.15                         # 몸통 폭 > 높이 × 이것이면 누운 칸
# 동작 → (기준 자세 칸, 사이 칸들)
MOTIONS = {"이동": (4, [5, 6]), "공격": (9, [7, 8]), "피격": (14, [15, 16, 17])}

_det = None


def detect(bgr):
    import cv2
    global _det
    h, w = bgr.shape[:2]
    if _det is None:
        _det = cv2.FaceDetectorYN.create(str(MODEL), "", (w, h), SCORE, 0.3, 5000)
    _det.setInputSize((w, h))
    _, f = _det.detect(bgr)
    return None if f is None or len(f) == 0 else max(f, key=lambda r: r[14])


def is_lying(alpha: np.ndarray) -> bool:
    """누운 칸 — **몸통**(무기 · 창대를 뗀 것, 굽기의 `core_of`)이 가로로 길다. 몸 덩어리 전체로 재면 긴 창을 든 선 칸이 누운 칸이 된다
    (동소 이동 · 공격 — 돌린 얼굴 검출로 엉뚱한 쪽을 냈다)."""
    sys.path.insert(0, str(ROOT / "tools"))
    from build_anim_frames import core_of
    ys, xs = np.nonzero(core_of(alpha))
    return len(xs) > 0 and (xs.max() - xs.min() + 1) > (ys.max() - ys.min() + 1) * LYING


def facing(cell: np.ndarray) -> float | None:
    """오른쪽을 보면 +, 왼쪽이면 −(px). 누운 칸은 머리가 왼쪽이면 +8 · 오른쪽이면 −8. 못 찾으면 None."""
    import cv2
    alpha = cell[..., 3]
    ys, xs = np.nonzero(alpha > 40)
    if len(xs) == 0:
        return None
    lying = is_lying(alpha)
    a = alpha[..., None].astype(np.float32) / 255
    rgb = (cell[..., :3].astype(np.float32) * a + 128 * (1 - a)).astype(np.uint8)
    bgr = cv2.resize(cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR), None, fx=UP, fy=UP, interpolation=cv2.INTER_CUBIC)
    h, w = bgr.shape[:2]
    best = None
    for rot in ((0, 90, 270) if lying else (0,)):
        img = bgr if rot == 0 else cv2.rotate(bgr, cv2.ROTATE_90_CLOCKWISE if rot == 90 else cv2.ROTATE_90_COUNTERCLOCKWISE)
        f = detect(img)
        if f is not None and (best is None or f[14] > best[1][14]):
            best = (rot, f)
    if best is None:
        return None
    rot, f = best

    def back(x, y):                  # 돌린 그림의 좌표 → 원래 좌표
        if rot == 0:
            return x, y
        return (y, h - 1 - x) if rot == 90 else (w - 1 - y, x)
    if lying:
        hx, _ = back(f[0] + f[2] / 2, f[1] + f[3] / 2)
        return 8.0 if hx / UP < xs.mean() else -8.0
    return float(f[8] - (f[4] + f[6]) / 2) / UP


def decide(sheet: np.ndarray) -> dict[str, list[str]]:
    """이 시트에서 더 뒤집을 곳 — {동작: ["기준", "사이"]}."""
    cell = lambda c: sheet[:, c * CW:(c + 1) * CW]   # noqa: E731
    out: dict[str, list[str]] = {}
    for m, (b, cs) in MOTIONS.items():
        got = []
        fb = facing(cell(b))
        if fb is not None and fb <= -DIR_MIN:
            got.append("기준")
        vs = {c: facing(cell(c)) for c in cs}
        last_lying = is_lying(cell(cs[-1])[..., 3])
        if m == "피격" and last_lying and vs[cs[-1]] is not None:
            turn = vs[cs[-1]] < 0
        else:
            known = [v for v in vs.values() if v is not None]
            turn = bool(known) and sum(known) / len(known) <= -DIR_MIN
        if turn:
            got.append("사이")
        if got:
            out[m] = got
    return out


CELL_TABLE = ROOT / "tools" / "anim_cell_facing.json"
# 칸마다 — 공격 7 · 8 · 9, 피격 14 ~ 17 (2026-12-01 기획자 「공격 · 피격 방향을 한쪽으로 통일」)
CELL_CHECK = [7, 8, 9, 14, 15, 16, 17]


CELL_DIR_MIN = 5.0   # 칸 하나는 장 평균보다 흔들린다 — 3px로 재니 오른쪽을 보는 칸이 절반 넘게 걸렸다(2026-12-01 눈 확인)


def decide_cells(sheet: np.ndarray, hand: set[int]) -> list[int]:
    """이 시트에서 더 뒤집을 칸 — 공격은 오른쪽을 보고, 피격은 선 칸은 오른쪽 · 누운 칸(17)은 머리가 왼쪽.
    공격 칸은 눕힘 판정을 안 쓴다(휘두른 무기 · 망토로 몸통이 넓어 「누운 칸」이 되고 돌린 얼굴로 엉뚱한 쪽을 냈다).
    `hand` — 기획자가 눈으로 정한 칸(`build_anim_frames.CELL_FLIP`)은 재지 않는다(맞는 순간 고개를 돌린 칸을 거꾸로 쟀다)."""
    import cv2  # noqa: F401
    cell = lambda c: sheet[:, c * CW:(c + 1) * CW]   # noqa: E731
    out = []
    for c in CELL_CHECK:
        if c in hand:
            continue
        im = cell(c)
        lying = is_lying(im[..., 3])
        if c < 14 and lying:
            continue
        if lying and c != 17:
            continue
        v = facing(im)
        if v is not None and v <= -CELL_DIR_MIN:
            out.append(c)
    return out


def main_cells(only: list[str]) -> int:
    """`--cells` — 칸 하나씩 재서 `anim_cell_facing.json`({이름: [칸]})에 XOR로 더한다. 굽기가 다 놓인 칸을 마지막에 뒤집는다.
    재작업으로 한 동작 안에 옛 칸(4 · 9 · 14)과 새 칸이 섞여 장째 뒤집기(`anim_facing.json`)로는 못 맞춘다."""
    from PIL import Image
    officers = {o["id"]: o["name"] for o in json.loads(OFFICERS.read_text(encoding="utf-8"))} | EXTRA
    by_name = {v: k for k, v in officers.items()}
    ids = [by_name[n] for n in only] if only else sorted(officers)
    table: dict[str, list[int]] = json.loads(CELL_TABLE.read_text(encoding="utf-8")) if CELL_TABLE.exists() else {}
    sys.path.insert(0, str(ROOT / "tools"))
    from build_anim_frames import CELL_FLIP as hand
    changed = []
    for i, oid in enumerate(ids):
        path = SHEETS / f"{oid}.webp"
        if not path.exists():
            continue
        name = officers[oid]
        more = decide_cells(np.asarray(Image.open(path).convert("RGBA")), hand.get(name, set()))
        now = sorted(set(table.get(name, [])) ^ set(more))
        if now:
            table[name] = now
        else:
            table.pop(name, None)
        if more:
            changed.append(f"{name} {' · '.join(map(str, more))}")
        print(f"{i + 1}/{len(ids)} {name} {more or ''}", file=sys.stderr, flush=True)
    CELL_TABLE.write_text(json.dumps(dict(sorted(table.items())), ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"바뀐 장수 {len(changed)} — 표 {len(table)}명 → {CELL_TABLE.relative_to(ROOT)}")
    for c in changed:
        print(" ", c)
    return 0


def main() -> int:
    from PIL import Image
    if "--cells" in sys.argv:
        return main_cells([a for a in sys.argv[1:] if a != "--cells"])
    if not MODEL.exists():
        print(f"모델이 없다 — {MODEL} (measure_faces.py의 MODEL_URL)", file=sys.stderr)
        return 1
    officers = {o["id"]: o["name"] for o in json.loads(OFFICERS.read_text(encoding="utf-8"))} | EXTRA
    by_name = {v: k for k, v in officers.items()}
    only = sys.argv[1:]
    ids = [by_name[n] for n in only] if only else sorted(officers)
    table: dict[str, dict[str, list[str]]] = json.loads(TABLE.read_text(encoding="utf-8")) if TABLE.exists() else {}
    changed = []
    for i, oid in enumerate(ids):
        path = SHEETS / f"{oid}.webp"
        if not path.exists():
            continue
        sheet = np.asarray(Image.open(path).convert("RGBA"))
        more = decide(sheet)
        name = officers[oid]
        now = table.get(name, {})
        for m, parts in more.items():
            cur = set(now.get(m, []))
            now[m] = sorted(cur ^ set(parts), key=["기준", "사이"].index)   # 이미 뒤집었는데 또 왼쪽이면 되돌린다
            if not now[m]:
                del now[m]
            changed.append(f"{name} {m} {'+'.join(parts)}")
        if now:
            table[name] = now
        else:
            table.pop(name, None)
        print(f"{i + 1}/{len(ids)} {name} {more or ''}", file=sys.stderr, flush=True)
    TABLE.write_text(json.dumps(dict(sorted(table.items())), ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"바뀐 곳 {len(changed)} — 표 {len(table)}명 → {TABLE.relative_to(ROOT)}")
    for c in changed:
        print(" ", c)
    return 0


if __name__ == "__main__":
    sys.exit(main())
