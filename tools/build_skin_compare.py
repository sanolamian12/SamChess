"""시즌 의상 대조판 — 지금 판 위 그림(위)과 구운 의상(아래)을 장수마다 나란히.

    python tools/build_skin_compare.py 한국삼국

`assets/Skins/{폴더}/대조.html`을 만든다. 작업판 서버(열기.bat, 5181)가 그 폴더를 내보내므로
`http://127.0.0.1:5181/대조.html`로 연다. 지금 그림은 `대조_옛/`에 복사해 둔다(서버가 폴더 밖을 못 읽는다).

장수마다 [좋음] · [다시]를 눌러 두면 브라우저에 남고, [다시 목록 복사]로 이름을 모아 붙여 넣을 수 있다.
몸이 지워진 정도(구운 그림의 불투명 픽셀 ÷ 지금 그림의 것)를 함께 적는다 — 바탕이 옷을 지웠는지 가늠하는 숫자.
"""
from __future__ import annotations

import json
import shutil
import sys
import unicodedata
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
OFFICERS = ROOT / "packages" / "data" / "generated" / "officers.json"
LIVE_HD = ROOT / "packages" / "client" / "public" / "actions-hd"


def opaque(p: Path) -> int:
    a = Image.open(p).convert("RGBA").getchannel("A")
    return sum(a.histogram()[129:])


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    sys.path.insert(0, str(ROOT / "tools"))
    from build_skin_prompts import SKIN_IDS
    folder = sys.argv[1] if len(sys.argv) > 1 else "한국삼국"
    skin_id = SKIN_IDS[folder]
    base = ROOT / "assets" / "Skins" / folder
    baked = base / "구움" / "actions-hd"
    old = base / "대조_옛"
    old.mkdir(exist_ok=True)
    page = (base / "index.html").read_text(encoding="utf-8")
    raw = page.split("const DATA = ", 1)[1]
    board, _ = json.JSONDecoder().raw_decode(raw)
    meta = {d["name"]: d for d in board}
    officers = json.loads(OFFICERS.read_text(encoding="utf-8"))
    rows = []
    for o in officers:
        f = baked / f"{o['id']}@{skin_id}.webp"
        if not f.is_file():
            continue
        live = LIVE_HD / f"{o['id']}.webp"
        if live.is_file():
            shutil.copy2(live, old / live.name)
        keep = round(100 * opaque(f) / max(1, opaque(live))) if live.is_file() else None
        m = meta.get(o["name"], {})
        rows.append({"id": o["id"], "name": o["name"], "grade": o["grade"], "nation": m.get("nation", ""),
                     "bg": m.get("bg", ""), "outfit": m.get("outfitKo", ""), "keep": keep,
                     "old": f"대조_옛/{o['id']}.webp" if live.is_file() else "",
                     "new": f"구움/actions-hd/{f.name}"})
    order = {n: i for i, n in enumerate(meta)}
    rows.sort(key=lambda r: order.get(r["name"], 9999))
    html = (ROOT / "tools" / "skin_compare_page.html").read_text(encoding="utf-8")
    html = html.replace("/*DATA*/[]", json.dumps(rows, ensure_ascii=False)).replace("{FOLDER}", folder)
    (base / "대조.html").write_text(html, encoding="utf-8")
    low = [f"{r['name']} {r['keep']}%" for r in rows if r["keep"] is not None and r["keep"] < 85]
    print(f"대조판 {len(rows)}명 → {base / '대조.html'}")
    if low:
        print("몸이 많이 줄어 보이는 장수(지금 그림 대비 85% 밑):", ", ".join(low))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
