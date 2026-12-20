#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""시즌 패스 의상 — 갈래 하나의 Gemini 작업판(액션 시트 260벌)을 만든다 (2026-12-20).

    python tools/build_skin_prompts.py [스포츠] [--only 관우] [--no-ref]

기획의 정본은 `Design/시즌패스_기획.html` §7(의상), 이 세션의 인계는 `Design/시즌패스_그림_인계.md`.
옷 문장(주인공 개별 · 나머지 공통 + 진영 색)은 그 문서 §7-5 · §7-6을 옮긴 것이다 — **고칠 때는 둘 다.**

| 입력 | 쓰임 |
|---|---|
| `packages/data/generated/officers.json` | 이름 · 영문 이름 · 등급 · 진영(→ 진영 색) |
| `packages/client/public/actions-hd/{id}.webp` | 지금 다섯 자세(240² × 5칸, 잔디 · 바탕을 걷어 낸 것) → 참고 그림 |

출력은 `assets/Skins/{갈래}/`(git 밖)이다:

    assets/Skins/스포츠/
      index.html  열기.bat  README.md
      ref/{이름}.png     Gemini에 붙이는 참고 그림(지금 다섯 자세, 바탕색 위 2배)
      원본/              받은 그림을 두는 받은 편지함 — {이름}.png|jpg (꼬마 애니와 같은 방식)
      반영됨/            굽고 확인을 마친 원본(원본/에서 옮겨 온다)

한 벌 = **액션 시트 한 장**(이 판) + 꼬마 애니 요청 다섯(시트를 구운 뒤 — `build_anim_prompts.py`의 틀 그대로,
참고 그림만 새 시트). 원본 이름에는 갈래를 안 붙인다 — 폴더가 갈래다. 굽는 쪽이 `{장수id}@{갈래}`로 낸다
(화면이 찾는 규칙 `artKey(officerId, skin)`은 ⑦ 의상 세션이 정한다).

**틀에서 §7-5와 달리 적은 것**(2026-12-20, 도구 · 원본을 읽고):
- 화풍을 「픽셀 아트 꼬마」로 못 박는다 — 원본 290장이 전부 픽셀 아트인데 §7-5 틀에는 그 말이 없었다.
- 방향: 「전원 오른쪽」이 아니라 **자세마다 참고 그림의 방향 그대로 · 뒤집기 금지**. 지금 띠의 평상 · 책략 · 피격 칸은
  정면이거나 왼쪽을 보는 장수가 많다(관우 피격은 왼쪽). 판이 오른쪽을 보는 것은 이동 · 공격 칸이고(CLAUDE.md
  `facingOf()`), 「전원 오른쪽」이라 적으면 Gemini가 평상 · 피격 칸까지 돌려 그려 「자세는 그대로」와 부딪힌다.
- 바닥: 「발밑 그림자」를 빼고 **바닥 · 잔디 · 그림자 없음**. 그림자는 굽는 도구가 코드로 그린다(260명이 같다).
- 크기: 1535 × 310 px을 못 박지 않는다 — Gemini는 픽셀 크기를 못 지키고, 굽는 도구는 크기를 안 가린다
  (칸을 `round(W·i/5)`로 나누고 몸통 다섯을 찾아 높이를 맞춘다). 대신 「5 : 1 가로 띠 · 칸 사이 넓은 틈」.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
OFFICERS = ROOT / "packages" / "data" / "generated" / "officers.json"
HD = ROOT / "packages" / "client" / "public" / "actions-hd"
OUT_ROOT = ROOT / "assets" / "Skins"
PAGE = ROOT / "tools" / "skin_prompts_page.html"   # → OUT/index.html
PORT = 5181                                         # 꼬마 애니 작업판(5180)과 함께 띄울 수 있게

REF_SCALE = 2

# ───────────────────────────── 바탕 ─────────────────────────────
# 굽는 도구(build_action_sheets.py)는 마젠타 합성본 · 알파 PNG · 검정 바탕 셋을 받는다.
# 마젠타를 고른 까닭은 이 파일 머리말이 아니라 README(아래)와 history 2026-12-20d에 적었다.
BG_RGB = (255, 0, 255)
BG_LINE = ("Background: one flat solid pure magenta (#FF00FF) filling the whole image, completely uniform — "
           "no gradient, no vignette, no floor, no grass, no ground patch, no shadow under the feet, no scenery, "
           "no frame borders, no panel separators, no text. Keep the outline clean and crisp against the magenta, "
           "with no glow or haze around the body (magic particles excepted), and use no magenta, hot pink or "
           "bright violet anywhere on the character.")

# ───────────────────────────── 갈래 id ─────────────────────────────
# 그림 규약의 정본(⑦ 의상 세션이 계정 · artKey에 쓴다 — Design/시즌패스_그림_인계.md §8).
# 차례 = 옷장 2 × 4의 둘째 칸부터(첫 칸은 기본 옷, 기획 문서 §7-1). 폴더 이름(사람이 보는 것) → id(코드 · 파일 이름).
SKIN_IDS = {
    "새해한복": "newyear",
    "밸런타인": "valentine",
    "스포츠": "sports",
    "근로자의날": "labor",
    "여름휴가": "summer",
    "수능": "exam",
    "크리스마스": "winter",
}

# ───────────────────────────── 진영 색 ─────────────────────────────
# 문서 §7-5 표. 모든 갈래가 같이 쓴다 — 판 위에서 같은 진영이 한눈에 묶인다.
FACTION_COLOR = {
    "조조군": ("navy blue", "남색"),
    "유비군": ("forest green", "초록"),
    "손권군": ("crimson red", "진홍"),
    "원소군": ("golden yellow", "노랑"), "원술군": ("golden yellow", "노랑"),
    "여포군": ("black and deep purple", "검정 · 보라"), "동탁군": ("black and deep purple", "검정 · 보라"),
    "유장군": ("teal", "청록"), "유표군": ("teal", "청록"), "장로군": ("teal", "청록"),
}
OTHER_COLOR = ("cream white", "크림 흰색")   # 무소속 · 마등 · 공손찬 · 도겸 · 공융 · 황제

# ───────────────────────────── 틀 ─────────────────────────────

FRAME = """Attached image: the current 5-pose action strip of this character — the reference.

Redraw this exact pixel-art chibi character sheet with a NEW OUTFIT ONLY.

Keep exactly the same: the pixel-art rendering and resolution, the chibi proportions (big head, small body), \
the face, hairstyle, beard, skin tone, outline thickness, coloring style, the weapon or item the character holds, \
and every one of the five poses — same silhouette, same position inside each panel, same size.
Facing: copy the facing of each reference pose exactly — the same body angle and head direction in every panel. \
Never mirror or flip any pose; the walking and attacking poses face RIGHT as in the reference.
The five panels, left to right: 1 idle stance · 2 walking · 3 attacking with the weapon · \
4 casting / meditating (gathering energy in place) · 5 getting hit.

Change only the clothing (and headwear, if the outfit calls for it) to: {OUTFIT}
The outfit should look cute and a little funny, like a holiday event costume in a mobile game.
No text, no letters, no logos, no real brand names, no national flags.

Layout: one wide horizontal strip (about 5 : 1), five equal panels side by side, each character centered in \
its panel with the full body from head to feet, a clear empty gap between panels, nothing crossing into a \
neighbouring panel, no borders between panels.
{BG}"""

SKINS = {
    "스포츠": {
        "title": "스포츠(월드컵 · WBC · NBA)",
        "due": "2027-03-01",
        "season": "③ 관도 × 스포츠 (2027-04-01)",
        "common": ("a sports outfit: a {COLOR} team jersey with only a plain number on the back, "
                   "matching shorts, sneakers and a sweat headband"),
        "common_ko": "{COLOR} 팀 유니폼(등번호만) · 반바지 · 운동화 · 땀 머리띠",
        # 주인공 = ③ 관도 명단 13 + 헌제 (문서 §7-5)
        "heroes": {
            "관우": ("초록 농구 유니폼 · 긴 수염을 묶음",
                     "a green basketball jersey and long shorts, high-top sneakers, a sweatband on the wrist, his very "
                     "long beard neatly tied up so it does not get in the way"),
            "장료": ("남색 축구 공격수 킷 · 무릎 보호대",
                     "a navy blue soccer striker kit with shin guards and cleats, a soccer ball tucked under one arm, "
                     "looking fast and confident"),
            "곽가": ("감독 정장 · 작전판 클립보드 · 호루라기",
                     "a team manager's tracksuit jacket over a shirt and tie, holding a tactics clipboard covered with "
                     "arrows, a whistle around the neck"),
            "하후돈": ("야구 포수 장비 — 안대 위에 포수 마스크",
                     "full baseball catcher's gear — chest protector, shin guards and a catcher's mitt, with the "
                     "catcher's mask worn right over his eyepatch"),
            "안량": ("노란 야구 유니폼 투수",
                     "a golden yellow baseball uniform and cap as a pitcher, a baseball glove on one hand, mid wind-up "
                     "energy"),
            "문추": ("노란 야구 유니폼 타자 · 헬멧",
                     "a golden yellow baseball uniform as a batter, a batting helmet and batting gloves, swinging energy"),
            "전풍": ("해설위원 — 헤드셋 · 정장 · 「내 말을 들었어야지」 표정",
                     "a TV sports commentator's suit with a headset microphone, holding a stack of notes, with an "
                     "\"I told you so\" expression"),
            "저수": ("줄무늬 심판 셔츠 · 호루라기 · 옐로카드",
                     "a black-and-white striped referee shirt, a whistle in his mouth, holding up a blank yellow card"),
            "심배": ("구단 프런트 정장 · 계약서 서류철",
                     "a stiff team front-office suit with a lanyard pass, carrying a thick folder of player contracts"),
            "곽도": ("노란 응원단 — 폼폼",
                     "a golden yellow cheer squad outfit, waving two big pom-poms a little too enthusiastically"),
            "순우경": ("경기장 매점 판매원 — 핫도그 쟁반(오소의 군량)",
                     "a stadium snack vendor's striped apron and paper hat, carrying a big tray of hot dogs and drinks "
                     "— guarding the food supply"),
            "원소": ("구단주 — 화려한 정장 · 노란 머플러 · 금 트로피",
                     "a flashy team owner's suit with a golden yellow supporters' scarf, proudly holding a big golden "
                     "trophy"),
            "허유": ("반은 노랑 반은 남색인 유니폼 — 이적 중",
                     "a sports jersey that is half golden yellow and half navy blue, split down the middle — he is "
                     "changing teams mid-game"),
            "헌제": ("시구자 — 흰 정장 · 너무 큰 야구 모자",
                     "a white suit with a baseball cap that is much too big for him, about to throw the ceremonial "
                     "first pitch, nervous"),
        },
    },
}


def color_of(o: dict) -> tuple[str, str]:
    return FACTION_COLOR.get(o["faction"], OTHER_COLOR)


def outfit_of(skin: dict, o: dict) -> tuple[str, str, bool]:
    """(영문 문장, 한국어 뜻, 주인공인가)"""
    if o["name"] in skin["heroes"]:
        ko, en = skin["heroes"][o["name"]]
        return en, ko, True
    en_c, ko_c = color_of(o)
    return skin["common"].format(COLOR=en_c), skin["common_ko"].format(COLOR=ko_c), False


def prompt_of(outfit: str) -> str:
    return FRAME.format(OUTFIT=outfit, BG=BG_LINE)


def ref_image(oid: str) -> Image.Image:
    sheet = Image.open(HD / f"{oid}.webp").convert("RGBA")
    bg = Image.new("RGBA", sheet.size, BG_RGB + (255,))
    bg.alpha_composite(sheet)
    out = bg.convert("RGB")
    return out.resize((out.width * REF_SCALE, out.height * REF_SCALE), Image.LANCZOS)


README = """# 시즌 패스 의상 — {title} 원본 (Gemini 생성)

`python tools/build_skin_prompts.py {name}`가 만든 폴더다. 작업판: `열기.bat` 더블클릭 → http://127.0.0.1:{port}/
기획 · 옷 문장의 정본은 `Design/시즌패스_기획.html` §7, 인계는 `Design/시즌패스_그림_인계.md`.

장수 하나 = **Gemini 새 대화 하나 · 요청 하나**(참고 그림 + 프롬프트) → 받은 그림을 `원본/{{이름}}.png`(jpg도 됨)로.

- 참고 그림 `ref/{{이름}}.png`는 지금 다섯 자세를 **마젠타** 위에 2배로 놓은 것이다(잔디 · 그림자는 걷어 냄).
- 받은 그림의 바탕은 **단색 마젠타**여야 한다 — 굽는 도구가 마젠타를 풀어 반투명 가장자리까지 살린다.
  검정 · 흰 바탕이 오면 다시 받는다(검정은 받기는 하지만 어두운 윤곽 · 검은 옷이 바탕과 함께 지워진다).
- 「반영해 줘」라고 하면 `원본/`에 든 것을 굽고 대조판을 보고, 괜찮으면 `반영됨/`으로 옮긴다.
- 꼬마 애니 요청 다섯은 시트를 구운 뒤 따로(그 참고 그림이 새 시트라서).

주인공({heroes}명)은 개별 문장, 나머지는 공통 문장 + 진영 색이다. 마감 {due}.
"""


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser()
    ap.add_argument("skin", nargs="?", default="스포츠", choices=list(SKINS))
    ap.add_argument("--only", help="이 장수 이름만 참고 그림을 다시 굽는다")
    ap.add_argument("--no-ref", action="store_true", help="참고 그림을 다시 굽지 않는다")
    a = ap.parse_args()

    skin = SKINS[a.skin]
    assert a.skin in SKIN_IDS, f"갈래 id 표(SKIN_IDS)에 없는 갈래: {a.skin}"
    officers = json.loads(OFFICERS.read_text(encoding="utf-8"))
    names = {o["name"] for o in officers}
    stray = sorted(set(skin["heroes"]) - names)
    if stray:
        print(f"주인공 이름이 명단에 없다: {stray}", file=sys.stderr)
        return 1
    no_hd = [o["name"] for o in officers if not (HD / f"{o['id']}.webp").is_file()]
    if no_hd and not a.no_ref:
        print(f"지금 시트가 없는 장수 {len(no_hd)}명 — 먼저 npm run actions: {no_hd[:8]}", file=sys.stderr)
        return 1

    out = OUT_ROOT / a.skin
    for d in ("ref", "원본", "반영됨"):
        (out / d).mkdir(parents=True, exist_ok=True)

    data = []
    n = 0
    for o in officers:
        en, ko, hero = outfit_of(skin, o)
        col_en, col_ko = color_of(o)
        data.append({"name": o["name"], "en": o["nameI18n"]["en"], "grade": o["grade"], "faction": o["faction"],
                     "color": col_ko, "colorEn": col_en, "hero": hero, "outfitKo": ko, "outfitEn": en,
                     "text": prompt_of(en)})
        if a.no_ref or (a.only and o["name"] != a.only):
            continue
        ref_image(o["id"]).save(out / "ref" / f"{o['name']}.png")
        n += 1
    # 주인공을 앞에(문서 §7-5 표의 차례), 그 뒤는 명단 차례
    order = list(skin["heroes"])
    data.sort(key=lambda d: (0, order.index(d["name"])) if d["hero"] else (1, 0))

    meta = {"skin": a.skin, "id": SKIN_IDS[a.skin], "title": skin["title"], "due": skin["due"], "season": skin["season"],
            "common": skin["common"], "colors": sorted({(v[1], v[0]) for v in FACTION_COLOR.values()} | {OTHER_COLOR[::-1]})}
    page = (PAGE.read_text(encoding="utf-8")
            .replace("/*DATA*/null", json.dumps(data, ensure_ascii=False).replace("</", "<\\/"))
            .replace("/*META*/null", json.dumps(meta, ensure_ascii=False).replace("</", "<\\/")))
    (out / "index.html").write_text(page, encoding="utf-8")
    (out / "README.md").write_text(README.format(title=skin["title"], name=a.skin, port=PORT,
                                                 heroes=len(skin["heroes"]), due=skin["due"]), encoding="utf-8")
    rel = out.relative_to(ROOT).as_posix().replace("/", "\\")
    (out / "열기.bat").write_bytes(
        f"@echo off\r\ncd /d %~dp0..\\..\\..\r\npython tools\\serve_anim_page.py --dir {rel} --port {PORT}\r\npause\r\n"
        .encode("cp949"))
    print(f"참고 그림 {n}장 · 프롬프트 {len(data)}명(주인공 {len(skin['heroes'])}) → {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
