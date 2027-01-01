#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""시즌 패스 의상 — 갈래 하나의 Gemini 작업판(액션 시트 260벌)을 만든다 (2026-12-20).

    python tools/build_skin_prompts.py [한국삼국] [--only 관우] [--no-ref]    # 폴더 이름 = SKINS의 열쇠

기획의 정본은 `Design/시즌패스_기획.html` §7(의상), 이 세션의 인계는 `Design/시즌패스_그림_인계.md`.
옷 문장(주인공 개별 · 나머지 공통 + 진영 색)은 그 문서 §7-6 ~ §7-8을 옮긴 것이다 — **고칠 때는 둘 다.**
**평행 삼국**(한국 삼국 · 세 왕국 전쟁 · 전국 세 영걸, 2026-12-25 5차)은 공통 문장이 **나라마다 한 벌**이고, 장수가 어느 나라 옷을
입는지는 진영 → 위 · 촉 · 오 쪽 표(`SIDE_OF`, 기획 문서 §7-4)가 정한다. 이벤트 줄도 갈래마다(`EVENT_HOLIDAY` · `EVENT_HISTORY`).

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
import re
import zlib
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

# ───────────────────────────── 바탕 — 둘 (2026-12-25) ─────────────────────────────
# 굽는 도구(build_action_sheets.py)는 바탕색을 **파일에서 읽어** 풀므로(`_bg_color`) 단색이면 무엇이든 굽는다.
# 바탕은 같은 색의 옷만 지운다 — 지금 시트를 물들여 잰 값(history 2026-12-25d): 진분홍 옷은 마젠타에서 몸의 29 ~ 31%,
# 초록 옷은 초록에서 22 ~ 25%, 파랑 옷은 파랑에서 15 ~ 20%가 지워지고 나머지 짝은 1 ~ 3%. 그래서 기본은 마젠타,
# **분홍 · 보라가 든 옷은 초록 바탕**이다(파랑은 남색 · 청록 군복을 지워서 안 쓴다). 옷 문장의 낱말로 고르고(`bg_of`),
# 둘 다 든 옷(분홍 + 초록)은 ⚠ — 문장을 고치거나 `BG_FORCE`에 손으로 적는다.
_BG_TAIL = ("no gradient, no vignette, no floor, no grass, no ground patch, no shadow under the feet, no scenery, "
            "no frame borders, no panel separators, no text. Keep the outline clean and crisp against the background, "
            "with no glow or haze around the body (magic particles excepted), and use no {avoid} anywhere on the character.")
BACKGROUNDS = {
    "magenta": {"rgb": (255, 0, 255), "ko": "마젠타", "css": "#ff00ff",
                "line": "Background: one flat solid pure magenta (#FF00FF) filling the whole image, completely uniform — "
                        + _BG_TAIL.format(avoid="magenta, hot pink or bright violet"),
                # 이 낱말이 옷 문장에 있으면 마젠타 바탕을 못 쓴다(그 색이 바탕과 함께 지워진다)
                "kills": ("pink", "magenta", "fuchsia", "violet", "lilac", "lavender", "mauve", "rose-", "purple")},
    "green": {"rgb": (0, 255, 0), "ko": "초록", "css": "#00ff00",
              "line": "Background: one flat solid pure chroma-key green (#00FF00) filling the whole image, completely uniform — "
                      + _BG_TAIL.format(avoid="bright green, lime or neon green"),
              "kills": ("green", "lime", "emerald", "jade", "olive", "mint", "shamrock", "clover")},
}
BG_ORDER = ("magenta", "green")
# 어두운 보라는 마젠타에서 덜 지워진다(보라 6% · 진분홍 30%) — 초록과 함께 든 옷이면 그 보라는 마젠타 쪽에 진다
WEAK_KILL = ("deep purple", "dark purple")
BG_FORCE: dict[str, str] = {}   # {"갈래 폴더/장수 이름": "green"} — 낱말 판정을 덮는 손 표
# 12-25 색 규칙(망토 · 속옷은 원래 그림의 색 그대로, `COLOR_RULE`) 뒤로는 옷 색의 일부가 **참고 그림**에서 온다 —
# 낱말만 보면 원래 옷에 보라가 섞인 장수(하후돈 9.9% · 동탁 7.1% · 조조 5.8% …)가 마젠타 바탕에 선다. 그래서
# 참고 그림의 몸 픽셀 중 선명한(채도 > .45 · 명도 > .35) 마젠타 쪽(색상 270 ~ 340°) · 초록 쪽(85 ~ 160°) 비율도 본다.
REF_KILL_PCT = 3.0    # 이 비율(%) 이상이면 그 바탕을 못 쓴다 — 260명 중 마젠타 쪽 27명 · 둘 다 4명(12-25 실측)
REF_HUES = {"magenta": (270, 340), "green": (85, 160)}


def ref_hue_pct(oid: str, name: str = "") -> dict[str, float]:
    """참고 그림(지금 액션 시트) 몸 픽셀 중 바탕마다 지워질 만한 선명한 색의 비율(%)"""
    import numpy as np
    im = _sheet_of(oid, name)   # 등현 · 마속은 다시 그린 애니 칸 — 참고 그림과 같은 그림으로 잰다
    a = np.asarray(im)
    body = a[..., 3] > 127
    hsv = np.asarray(im.convert("RGB").convert("HSV")).astype(float)[body]
    h, sat, val = hsv[:, 0] * 360 / 255, hsv[:, 1] / 255, hsv[:, 2] / 255
    vivid = (sat > .45) & (val > .35)
    return {k: float((vivid & (h >= lo) & (h <= hi)).mean() * 100) for k, (lo, hi) in REF_HUES.items()}


def _has(text: str, words) -> bool:
    t = text.lower()
    for w in WEAK_KILL:
        t = t.replace(w, "")
    return any(w in t for w in words)


def bg_of(skin_name: str, name: str, outfit_en: str, ref_pct: dict[str, float] | None = None) -> tuple[str, bool]:
    """(바탕 열쇠, 맞는 바탕이 없는가) — 앞의 바탕부터 그 옷(문장의 낱말 + 참고 그림의 색)을 안 지우는 첫 바탕"""
    forced = BG_FORCE.get(f"{skin_name}/{name}")
    if forced:
        return forced, False
    for k in BG_ORDER:
        if not _has(outfit_en, BACKGROUNDS[k]["kills"]) and (ref_pct or {}).get(k, 0) < REF_KILL_PCT:
            return k, False
    return BG_ORDER[0], True


# ───────────────────────────── 갈래 id ─────────────────────────────
# 그림 규약의 정본(⑦ 의상 세션이 계정 · artKey에 쓴다 — Design/시즌패스_그림_인계.md §8).
# 폴더 이름(사람이 보는 것) → id(코드 · 파일 이름). 차례 = 옷장 쪽 차례(기획 문서 §7-1, 12-25 5차):
# 1쪽 기본 + 평행 삼국 셋 · 2쪽 오늘의 날 넷 · 3쪽 특별 대회. 새해한복(newyear) · 근로자의날(labor) · 수능(exam)은 12-25에 시즌에서 빠졌다.
SKIN_IDS = {
    "한국삼국": "samguk",
    "세왕국전쟁": "britain",
    "전국세영걸": "sengoku",
    "그리스페르시아": "hellas",   # 12-31 평행 삼국 넷째 — 대회 없는 해에만 여름 자리에 선다(2027 · 2031 …)
    "밸런타인": "valentine",
    "여름휴가": "summer",
    "한가위": "hangawi",
    "크리스마스": "winter",
    "스포츠": "sports",
}

# ───────────────────────────── 평행 삼국의 나라 ─────────────────────────────
# 진영 짝(기획 문서 §7-4, 12-25 기획자) — 위 · 촉 · 오 쪽. 나라는 갈래마다 SKINS[…]["nations"]가 정한다.
# 짝을 바꾸려면 이 표 한 장만 고친다. 표에 없는 진영(무소속 · 마등 · 공손찬 · 도겸 · 공융 · 황제)은 오 쪽(116 · 72 · 72로 고르게).
SIDE_OF = {
    "조조군": "wei", "원소군": "wei", "원술군": "wei", "여포군": "wei", "동탁군": "wei",
    "유비군": "shu", "유장군": "shu", "유표군": "shu", "장로군": "shu",
    "손권군": "wu",
}
OTHER_SIDE = "wu"

# ───────────────────────────── 진영 색 ─────────────────────────────
# 문서 §7-5 표. 모든 갈래가 같이 쓴다 — 판 위에서 같은 진영이 한눈에 묶인다.
FACTION_COLOR = {
    "조조군": ("navy blue", "남색"),
    "유비군": ("forest green", "초록"),
    "손권군": ("crimson red", "진홍"),
    "원소군": ("golden yellow", "노랑"), "원술군": ("golden yellow", "노랑"),
    "여포군": ("black and purple", "검정 · 보라"), "동탁군": ("black and purple", "검정 · 보라"),   # 12-25 두 바탕 — 초록 바탕이라 「deep」을 걷었다
    "유장군": ("teal", "청록"), "유표군": ("teal", "청록"), "장로군": ("teal", "청록"),
}
OTHER_COLOR = ("cream white", "크림 흰색")   # 무소속 · 마등 · 공손찬 · 도겸 · 공융 · 황제

# ───────────────────────────── 틀 ─────────────────────────────

FRAME = """{HEAD}

Redraw this exact pixel-art chibi character sheet with a NEW OUTFIT ONLY.

Keep exactly the same: the pixel-art rendering and resolution, the chibi proportions (big head, small body), \
the face, hairstyle, beard, skin tone, outline thickness, coloring style, the weapon or item the character holds, \
and every one of the five poses — same silhouette, same position inside each panel, same size.
Pixel size: match the reference's fine pixel grid exactly — the same small pixels and the same amount of detail in the face, hands and clothes. \
Do not enlarge the pixels, do not make it blockier or lower-resolution, and do not simplify the shapes into chunky blocks.
Facing: copy the facing of each reference pose exactly — the same body angle and head direction in every panel. \
Never mirror or flip any pose; the walking and attacking poses face RIGHT as in the reference.
The five panels, left to right: 1 idle stance · 2 walking · 3 attacking with the weapon · \
4 casting / meditating (gathering energy in place) · 5 getting hit.

Change only the clothing (and headwear, if the outfit calls for it) to: {OUTFIT}
{COLORS}{EVENT}

Layout: one wide horizontal strip (about 5 : 1), five equal panels side by side, each character centered in \
its panel with the full body from head to feet, a clear empty gap between panels, nothing crossing into a \
neighbouring panel, no borders between panels.
{BG}"""

# 참고 그림이 지난 갈래의 꼬마 애니(확정한 0 ~ 17칸)에서 뜬 다섯 칸일 때의 머리(기획자 12-31 — 세 왕국 전쟁부터).
# 그 그림은 지난 갈래의 옷을 입고 있으니 그 옷을 하나도 남기지 말라고 함께 적는다.
FRAME_MOTION_HEAD = ("Attached image: five frames taken from this character's finished animation — idle, walking, attacking, "
                     "casting and getting hit — the reference for the poses, size, face and drawing style. In it the character "
                     "still wears LAST season's event costume: replace that costume completely — keep none of its armor, helmet, "
                     "cap, neck guard, fur mantle, straps, medallions or belt.")
FRAME_HEAD = "Attached image: the current 5-pose action strip of this character — the reference."

# 색 규칙(12-25 기획자, 관우 첫 그림을 보고) — ① 투구와 갑옷은 한 벌의 같은 색(Gemini가 속옷을 투구 색에 맞추고
# 갑옷은 따로 칠했다) ② 망토 · 갑옷 안의 옷은 원래 캐릭터의 색 그대로(관우: 초록 → 보라로 바뀌었다). 그래서 이 줄을 쓰는 갈래의
# 문장은 갑옷 · 옷에 색 낱말을 안 적는다 — 진영 색은 원래 그림이 이미 지니고 있다. 날 · 대회 갈래(옷을 통째로 갈아입는다)는 안 쓴다.
COLOR_RULE = ("Colors: the cape or cloak and the clothes worn under the armor keep exactly the colors of the reference "
              "character. The helmet (or hat) and the armor are one matching set — the armor is exactly the same color "
              "as the helmet. Do not repaint the clothes to match the helmet.\n")

# 날 · 대회 갈래의 이벤트 줄(§7-5 틀 그대로)과 평행 삼국의 줄(12-25 — 실재 민족의 옷이라 우스움은 몸짓 · 소품에서,
# 국기 · 종교 휘장 · 실제 가문 문장은 그리지 않는다, history 2026-12-25 §3)
# 총으로 바꾼 장수의 꼬마 공격 줄(01-01) — 본 칸에서 옛 소품을 휘두르거나 활을 쏘던 자리에서 총을 쏜다
PISTOL = ("수발총 권총", "a 17th-century flintlock pistol with a wooden grip and brass fittings (it replaces the horsehair whisk)",
          "Where the frames below swing the old whisk, fire the pistol instead: a small muzzle flash and a puff of white smoke, no other effect.")
MUSKET = ("Where the frames below draw and shoot the bow, aim the musket at the shoulder and fire it instead: a small muzzle flash and a puff "
          "of white smoke — no bow, no arrows, no quiver.")

EVENT_HOLIDAY = ("The outfit should look cute and a little funny, like a holiday event costume in a mobile game.\n"
                 "No text, no letters, no logos, no real brand names, no national flags.")
EVENT_HISTORY = ("The outfit should look cute and a little funny, like a historical costume event in a mobile game — "
                 "draw the traditional costume itself carefully and respectfully, with its recognizable details; "
                 "the humour comes only from the character's pose, expression and props, never from mocking the culture.\n"
                 "No text, no letters, no logos, no national flags, no religious symbols, no real family crests.")

# 고구려 장수의 차림(2026-12-26 기획자 — 드라마 「문무」 사진 셋): 목 가리개 · 털 망토 · 멜빵 · 금 장식 줄 · 금판 허리띠
GOGURYEO_GEAR = 'a tall, stiff, rounded neck guard that stands up high around the back and sides of the neck like a flared collar, a shaggy black fur mantle over the shoulders, leather shoulder straps (suspenders) running down over the chest armor, a vertical row of round gold medallion studs down the chest, and a wide leather belt set with round gold plaques'
GOGURYEO_GEAR_KO = '높이 선 둥근 목 가리개 · 어깨의 검은 털 망토 · 가슴 위로 내려오는 가죽 멜빵 · 가슴 한가운데 둥근 금 장식 줄 · 둥근 금판 박은 넓은 가죽 허리띠'
# 고구려 문관의 차림(2026-12-26 기획자 — 무덤 벽화 묘주 그림): 넓은 소매 두루마기 · 짙은 선 · 체크 허리띠 · 그물 관모
GOGURYEO_OFFICIAL = "a Goguryeo court official's outfit from the old tomb murals, clearly different from the reference outfit, with no armor at all: a long robe with very wide sleeves and a crossed collar, broad contrasting dark trim on the collar, cuffs and hem, a woven belt with a small checkered pattern tied at the waist with long hanging ends, and a tall black lacquered gauze cap whose top is a stiff black mesh crown, a net-like openwork crest rising high above the head"

SKINS = {
    # ── ① 평행 삼국 ──
    "한국삼국": {
        "title": "한국 삼국(고구려 · 백제 · 신라)",
        "due": "2027-03-04",
        "slot": 2,   # 한 해 일곱 자리 중 몇째(셈의 SEASONS) — 그해의 시대 = eraAt(마감 해, slot)
        "face": "관우",   # 출정록 끝 칸(결정 34) = 그 시즌의 얼굴 — 작업판 맨 앞, 첫 그림 · 손볼 차례도 맨 앞
        "season": "③ 관도 × 한국 삼국 (2027-04-04 첫 시즌)",
        "event": EVENT_HISTORY,
        "color_rule": True,   # 12-25 — 갑옷 = 투구 색, 망토 · 속옷은 원래 그림 색. 문장에 옷 색을 안 적는다({COLOR} 안 씀)
        # 나라마다 공통 문장 한 벌(기획 문서 §7-6). 신라의 꽃은 분홍 — 그 72명은 초록 바탕으로 받는다(12-25 두 바탕, 그 전에는 흰 꽃이었다)
        "nations": {
            "wei": ("고구려", "a Goguryeo warrior's outfit: heavy, rugged lamellar armor of dark charcoal-black iron with dull "
                              "gunmetal highlights (never bright silver), a matching dark iron rounded helmet with lamellar "
                              "neck flaps and a tall black plume, " + GOGURYEO_GEAR + ", over wide trousers tied at the ankles",
                    "검게 그을린 무쇠 찰갑(암회색 · 거의 검정, 은빛 금지) + 같은 색 둥근 투구(목 드림 · 검은 깃) · " + GOGURYEO_GEAR_KO + " · 발목 묶은 바지"),
            "shu": ("백제", "a Baekje noble's outfit: a silk robe with wide sleeves over light, elegant lamellar armor of "
                            "polished gilt bronze that shines gold, with a matching gilt-bronze helmet bearing a small silver "
                            "flower ornament",
                    "넓은 소매 비단 두루마기 · 가볍고 우아한 금동 찰갑(금빛) + 같은 색 금동 투구(은꽃 관식)"),
            "wu": ("신라", "a Silla hwarang youth's outfit: a silk robe with a sash, a hat with dangling golden "
                           "leaf ornaments, and a small pink flower tucked behind one ear",
                   "비단 두루마기 · 허리띠 · 금 나뭇잎 드리개 모자 · 귀 뒤에 작은 분홍 꽃(화랑)"),
        },
        # 고구려 쪽 B급 이하의 약 1/3은 수렵도 사냥꾼(12-26 기획자 — S · A는 갑옷). 고르기는 id의 crc32라 다시 돌려도 같다
        # 12-26 — 고구려 쪽의 책사(지력이 무력보다 20 넘게 높은 장수)는 갑옷 · 사냥꾼 대신 벽화 문관 차림. 벽화 셋의 덧붙임을 id로 돌린다
        # 주인공(★)은 아니지만 한 사람 문장을 따로 쓰는 장수 — 판의 차례 · 표지는 그대로(12-26 기획자)
        "special": {
            "가후": ("고구려 장군 갑옷(장료 · 안량 · 문추와 같은 검은 무쇠 찰갑) · 투구 없이 상투 그대로",
                     "a Goguryeo general's outfit: heavy lamellar armor of dark charcoal-black iron with dull gunmetal "
                     "highlights (never bright silver), " + GOGURYEO_GEAR + ", over wide trousers tied at the ankles, "
                     "but NO helmet and no cap: keep his own topknot hair exactly as in the reference, calm and cunning"),
            # 무소속이라 신라(화랑 비단옷)였는데 원래 옷과 달라진 것이 너무 작다 — 백제 금동 찰갑, 투구 없이(12-26 기획자)
            "사마가": ("백제 금동 찰갑(관우와 같은 재질) · 투구 없이 원래 머리 그대로",
                     "a Baekje warrior's outfit: a silk robe with wide sleeves over light, elegant lamellar armor of polished "
                     "gilt bronze that shines gold, but NO helmet and no cap: keep his own hair and head exactly as in the "
                     "reference, looking wild and fierce"),
            # 책사라 문관 차림이었는데 고구려 장수 갑옷으로, 머리는 참고 그림의 대감 감투 그대로(12-26 기획자)
            "사마의": ("고구려 장군 갑옷(장료 · 안량 · 문추와 같은 검은 무쇠 찰갑) · 투구 없이 지금 그 대감 감투 그대로",
                     "a Goguryeo general's outfit: heavy lamellar armor of dark charcoal-black iron with dull gunmetal "
                     "highlights (never bright silver), " + GOGURYEO_GEAR + ", over wide trousers tied at the ankles, "
                     "but NO helmet: keep the official's cap he wears in the reference exactly as it is (same shape and "
                     "color), cold and calculating"),
            # 백제 갑옷 · 투구 대신 백제 문관의 관(검은 비단 관 + 은꽃 관식 — 백제 관리의 은화관식)(12-26 기획자)
            "서서": ("백제 금동 찰갑 · 투구 대신 백제 문관 관모(검은 비단 관 + 앞의 은꽃 관식)",
                     "a Baekje outfit: a silk robe with wide sleeves over light, elegant lamellar armor of polished gilt "
                     "bronze that shines gold, but NO helmet: instead a Baekje court official's cap, a soft rounded black "
                     "silk gauze cap with a small silver flower ornament standing up at the front, a scholar who can fight"),
            # 수렵도 사냥꾼인데 활 · 화살통 대신 허리춤 단검, 공격은 원본처럼 주먹(12-26 기획자)
            "양안": ("수렵도 사냥꾼 — 깃 여민 저고리 · 발목 묶은 바지 · 깃털 둘 꽂은 모자 · 허리춤 단검(활 · 화살통 없음) · 공격은 원본처럼 주먹",
                     "a Goguryeo hunter's outfit from the old hunting murals: a fitted jacket with a crossed collar, wide "
                     "trousers tied at the ankles, a hat with two tall feathers, and a short dagger in a sheath tucked at "
                     "his waist (NO bow and NO quiver). In the attack pose he punches with his bare fist exactly as in the "
                     "reference, the dagger staying sheathed at the waist"),
        },
        "special_nation": {"사마가": "백제"},
        # 진영 → 나라 표와 다른 나라 차림을 입는 사람 — 그 나라의 공통 문장(문관 · 사냥꾼 판정도 그 쪽으로)
        "side_of": {"손환": "wu", "원술": "wu", "주연": "wu", "태사자": "wei", "황개": "wu"},   # 원소군(고구려)인데 신라 화랑 차림(12-26 기획자)   # 판에 적는 나라 — 진영 → 나라 표와 다르게 입는 사람
        "official": {"side": "wei", "margin": 20, "variants": [
            (", the robe woven in bold vertical stripes of two shades of his own robe color with a layered collar",
             "쌍영총 — 세로 줄무늬 두루마기 · 겹깃"),
            (", a scarf-like shawl around the shoulders and a pleated front panel hanging from the belt",
             "감신총 — 어깨 숄 · 주름 앞자락"),
            (", his cap with a tall stiff back flap tied under the chin with long cords",
             "수산리 — 뒤로 높이 선 관모 · 턱끈"),
        ]},
        "hunter": {"side": "wei", "grades": "BCD", "every": 3,
                   "en": "a Goguryeo mounted hunter's outfit from the old hunting murals: a fitted jacket with a "
                         "crossed collar, wide trousers tied at the ankles, a hat with two tall feathers, a short "
                         "curved bow in hand and a quiver of arrows at the hip",
                   "ko": "수렵도 사냥꾼 — 깃 여민 저고리 · 발목 묶은 바지 · 깃털 둘 꽂은 모자 · 짧은 활 · 허리 화살통"},
        # 주인공 = ③ 관도 13 + 헌제 (기획 문서 §7-6, 5차). 12-25 색 규칙으로 옷 색 낱말을 걷었다 — 허유만 두 색이 농담이라 남긴다
        "heroes": {
            "관우": ("백제 — 비단 전포 · 금동 찰갑 + 같은 색 은꽃 관식 투구 · 긴 수염 그대로",
                     "a Baekje general's outfit: a silk battle robe over light, elegant lamellar armor of polished gilt "
                     "bronze that shines gold, with a matching gilt-bronze helmet bearing a small silver flower ornament, his very long beard flowing proudly"),
            "장료": ("고구려 — 개마 무사(머리부터 발끝까지 검은 무쇠 찰갑 + 같은 색 깃 투구)",
                     "a Goguryeo heavy cavalry warrior's outfit: heavy lamellar armor of dark charcoal-black iron from head "
                     "to toe (never bright silver) with a matching dark iron plumed helmet, " + GOGURYEO_GEAR + ", looking fast and fearless"),
            "곽가": ("고구려 귀족 — 벽화의 점무늬 저고리 · 그물 관모 · 털부채(태성리) · 술잔",
                     "a Goguryeo nobleman from the old tomb murals: a polka-dot jacket and wide trousers, a tall black gauze cap "
                     "with a stiff black mesh crown, a round fur-tipped fan in one hand and a wine cup in the other, relaxed grin"),
            "하후돈": ("고구려 장군 — 검은 무쇠 찰갑 · 목 가리개 · 털 망토 · 멜빵 · 금판 허리띠 · 안대 그대로",
                     "a fearsome Goguryeo general's outfit: heavy lamellar armor of dark charcoal-black iron (never bright "
                     "silver) with a matching dark iron rounded helmet with lamellar neck flaps and a tall black plume, "
                     + GOGURYEO_GEAR + ", his eyepatch kept, glaring with his one eye"),
            "안량": ("고구려 — 검은 무쇠 찰갑 + 같은 색 투구 · 등에 둥근 방패",
                     "heavy Goguryeo lamellar armor of dark charcoal-black iron (never bright silver) with a matching dark iron helmet, " + GOGURYEO_GEAR + ", and a big round shield strapped to his back, "
                     "chest puffed out"),
            "문추": ("고구려 — 검은 무쇠 갑옷 + 같은 색 투구에 긴 꿩 깃",
                     "heavy Goguryeo armor of dark charcoal-black iron (never bright silver), " + GOGURYEO_GEAR + ", with a matching dark iron helmet topped by very tall pheasant feathers, looking eager for a fight"),
            "전풍": ("고구려 문관(수산리) — 문관 차림 · 뒤로 높이 선 관모와 턱끈 · 「내 말을 들었어야지」 죽간",
                     GOGURYEO_OFFICIAL + ", his cap with a tall stiff back flap tied under the chin with long red cords, holding a bamboo scroll of "
                     "advice that nobody listened to"),
            "저수": ("고구려 책사(쌍영총) — 문관 차림 · 세로 줄무늬 두루마기 · 겹깃 · 강 건너는 길 지도 · 걱정",
                     GOGURYEO_OFFICIAL + ", the robe woven in bold vertical stripes of two shades of his own robe color with a layered collar, "
                     "holding a small map of a river crossing, looking worried"),
            "심배": ("고구려 조정 관리(감신총) — 문관 차림 · 어깨 숄 · 앞에 드리운 주름 앞치마 · 두꺼운 장부",
                     GOGURYEO_OFFICIAL + ", a scarf-like shawl around the shoulders and a pleated front panel hanging from the belt, "
                     "clutching a thick ledger with a stiff face"),
            "곽도": ("고구려 벽화의 춤꾼 — 너무 신나게",
                     "a Goguryeo dancer's polka-dot outfit from the tomb murals, long sleeves flying, "
                     "dancing a little too eagerly"),
            "순우경": ("고구려 창고지기 — 쌀가마니 더미 · 졸음(오소의 군량)",
                     "a Goguryeo storehouse keeper's plain outfit with an apron, carrying a tall stack of "
                     "rice sacks — guarding the food supply, but a little sleepy"),
            "원소": ("고구려 왕 — 화려한 두루마기 · 불꽃 장식 금관 · 턱이 높다",
                     "a Goguryeo king's grand robe and a tall golden crown-hat with flame-shaped ornaments, "
                     "chin held very high"),
            "허유": ("고구려 문관 — 문관 차림 · 한쪽은 노랑 한쪽은 남색(편을 바꾸는 중, 색 규칙의 예외)",
                     GOGURYEO_OFFICIAL + ", but the robe is golden yellow on one side and navy blue on the other, split down the middle — he "
                     "is switching sides (this split robe is the one exception to the color rule)"),
            "헌제": ("신라 어린 왕 — 너무 큰 금관 · 비단",
                     "a Silla boy king's outfit: a silk robe and a golden Silla crown with dangling jade "
                     "ornaments that is much too big for him"),
        },
    },
    "세왕국전쟁": {
        "title": "세 왕국 전쟁(잉글랜드 · 스코틀랜드 · 아일랜드)",
        "due": "2027-04-23",
        "slot": 3,
        "face": "제갈량",
        "season": "④ × 세 왕국 전쟁 (2027-05-23) · 주인공 문장은 그 시즌 앞에",
        "event": EVENT_HISTORY,
        "motion_from": "samguk",   # 참고 그림을 한국 삼국에서 확정한 꼬마 애니(0 ~ 17칸)에서 뜬다(기획자 12-31)
        "nations": {   # 기획 문서 §7-7
            "wei": ("잉글랜드", "an English cavalier's outfit: a {COLOR} doublet with a wide lace collar, tall leather boots "
                               "and a broad-brimmed hat with a big feather",
                    "{COLOR} 더블릿 · 넓은 레이스 깃 · 긴 가죽 장화 · 큰 깃털 챙모자"),
            "shu": ("스코틀랜드", "a Highland Scottish outfit: a {COLOR} tartan kilt with a plaid over one shoulder, a sporran "
                                 "and a round bonnet",
                    "{COLOR} 타탄 킬트 · 어깨 격자 천 · 스포란 · 둥근 보닛"),
            "wu": ("아일랜드", "a 17th-century Irish outfit: a {COLOR} woollen cloak pinned with a big round brooch over a "
                              "linen shirt, and a small shamrock on the chest",
                   "{COLOR} 양모 망토 · 큰 둥근 브로치 · 리넨 셔츠 · 가슴에 작은 세잎클로버"),
        },
        # 든 것을 그 시대 것으로(2027-01-01 기획자 — 1640년대 영국 · 아일랜드에 죽간 · 붓 · 불진 · 활은 없다). 자세는 그대로,
        # 손에 든 것만 바꾼다. 장총 셋은 장수마다 다른 총, 쏠 때 봉황 같은 짐승 기운 없이(황충의 공격 칸에 봉황이 날았다).
        "props": {
            **{n: ("붓 → 깃펜", "the writing brush he holds becomes a long white feather quill pen") for n in ("조식", "진림")},
            **{n: ("죽간 → 가죽 장정 책", "the bamboo-slip scroll he holds becomes a thick leather-bound book") for n in ("서상", "진궁")},
            **{n: ("불진 → 수발총 권총", "the horsehair whisk he holds becomes a 17th-century flintlock pistol with a wooden grip "
                   "and brass fittings; in the attacking pose he fires it one-handed with a small muzzle flash and a puff of "
                   "white smoke") for n in ("순욱", "장소", "허사", "정욱")},
            "축융": ("창은 그대로 · 던지는 단창 → 수발총 권총", "she keeps her long spear, but the short throwing spear becomes a "
                     "17th-century flintlock pistol with a wooden grip and brass fittings; in the attacking pose she fires the "
                     "pistol with a small muzzle flash and a puff of white smoke"),
            "주유": ("활 → 금장 장총", "the bow becomes an expensive-looking 17th-century musket, its long barrel and stock "
                     "covered in engraved gold; in the attacking pose he aims it at the shoulder and fires with a small muzzle "
                     "flash and a puff of white smoke — no quiver, no arrows"),
            "하후연": ("활 → 나무 카빈", "the bow becomes a short 17th-century cavalry carbine with a plain wooden stock and a "
                      "dark iron barrel; in the attacking pose he aims it at the shoulder and fires with a small muzzle flash "
                      "and a puff of white smoke — no quiver, no arrows"),
            "황충": ("활 → 조준경 달린 긴 저격 장총", "the bow becomes a very long 17th-century sniper musket with a long "
                     "brass telescope sight on top of the barrel; in the attacking pose he aims through the sight and fires "
                     "with a small muzzle flash and a puff of white smoke — no phoenix, no bird or animal spirit, no quiver, "
                     "no arrows"),
        },
        # 꼬마 요청판(build_anim_prompts.py --skin britain)의 「손에 든 것」 줄 — 본으로 베끼는 한국 삼국 칸은 옛 소품을 들고 있어
        # 그대로 두면 옛 소품이 돌아온다(01-01). (한국어, 든 것, 공격 칸에서 바꿀 것)
        "anim_props": {
            **{n: ("깃펜", "a long white feather quill pen (it replaces the writing brush seen in the frames below)", "") for n in ("조식", "진림")},
            **{n: ("가죽 장정 책", "a thick leather-bound book (it replaces the bamboo-slip scroll seen in the frames below)", "") for n in ("서상", "진궁")},
            **{n: PISTOL for n in ("순욱", "장소", "허사", "정욱")},
            "축융": ("긴 창 + 수발총 권총", "her long spear and a 17th-century flintlock pistol (the pistol replaces the short throwing spear)",
                     "Where the frames below throw the short spear, fire the pistol instead: a small muzzle flash and a puff of white smoke."),
            "주유": ("금장 장총", "an expensive-looking 17th-century musket covered in engraved gold (it replaces the bow)", MUSKET),
            "하후연": ("나무 카빈", "a short 17th-century cavalry carbine with a plain wooden stock (it replaces the bow)", MUSKET),
            "황충": ("조준경 저격 장총", "a very long 17th-century sniper musket with a long brass telescope sight (it replaces the bow)",
                     MUSKET + " No phoenix, no bird or animal spirit."),
        },
        "heroes": {},
    },
    "전국세영걸": {
        "title": "전국 세 영걸(오다 · 도요토미 · 도쿠가와)",
        "due": "2027-09-18",
        "slot": 6,
        "face": "사마의",
        "season": "⑦ × 전국 세 영걸 (2027-10-18) · 주인공 문장은 그 시즌 앞에",
        "event": EVENT_HISTORY,
        "nations": {   # 기획 문서 §7-7
            "wei": ("오다", "a Sengoku warlord's outfit in a bold style: {COLOR} lacquered armor with a dramatic flowing "
                           "surcoat and a tall crested helmet, looking fierce",
                    "{COLOR} 옻칠 갑옷 · 휘날리는 진바오리 · 높은 장식 투구 · 사나운 얼굴"),
            "shu": ("도요토미", "a Sengoku warlord's outfit in a flashy style: {COLOR} armor with a golden sunburst helmet "
                               "and a little golden gourd hanging from the belt, grinning",
                    "{COLOR} 갑옷 · 금빛 햇살 투구 · 허리에 작은 금 호리병 · 싱글벙글"),
            "wu": ("도쿠가와", "a Sengoku warlord's outfit in a sturdy style: plain {COLOR} lacquered armor, a modest "
                              "helmet, a folding war fan tucked in the belt and a very patient, calm face",
                   "수수한 {COLOR} 옻칠 갑옷 · 소박한 투구 · 허리에 군선 · 아주 참을성 있는 얼굴"),
        },
        "heroes": {},
    },
    # 평행 삼국 넷째(12-31 기획자, history/2026-12-31_시즌패스_그리스페르시아.md · 기획 문서 §7-7b). 여름 자리가 네 해 주기 —
    # 2027 이 갈래 → 2028 스포츠 → 2029 여름휴가 → 2030 스포츠 → 2031 이 갈래. 예민한 곳 다섯 문장(결정 42)을 문장에 지킨다:
    # 페르시아는 악역이 아니다 · 페르세폴리스 부조의 궁정복(가면 · 쇠사슬 · 피어싱 · 괴물 몸 없음) · 스파르타도 맨몸이 아니다 ·
    # 영화는 분위기만(이름 · Λ · 고유 디자인 없음) · 우스움은 몸짓 · 소품에서만. 극적인 명암은 소개 삽화에만 — 시트는 지금 틀.
    "그리스페르시아": {
        "title": "그리스 · 페르시아(페르시아 · 스파르타 · 아테네)",
        "due": "2027-06-11",
        "slot": 4,   # 여름 자리 — 2027은 대회 없는 해라 이 갈래가 선다
        "face": "손권",   # ⑤ 2027 여름 자리의 끝 칸(결정 34)
        "first": ("조조", "관우", "주유", "제갈량"),   # 시험 그림 넷(12-31 기획자) — 꼬마 크기에서 스파르타 · 아테네 · 책사가 갈리는지
        "season": "⑤ × 그리스 · 페르시아 (2027-07-11) · 주인공 문장은 그 시즌 앞에",
        "event": EVENT_HISTORY,
        "motion_from": "samguk",
        "color_rule": True,   # 망토 · 속옷은 원래 그림 색, 투구 = 갑옷. 아테네의 흰 리넨 갑옷 · 학자의 흰 히마티온은 표지라 예외(문장에 적는다)
        "nations": {
            "wei": ("페르시아", "an Achaemenid Persian court costume as on the Persepolis reliefs: a long, flowing pleated "
                               "robe with wide sleeves and finely embroidered borders, a tall fluted cylindrical hat, gold "
                               "armlets and a gold torque, with a coat of small metal scales worn over the robe as armor "
                               "(the tall hat and the scale coat are one matching set) and a tall wicker shield; dignified, "
                               "noble and elegant, never grotesque — no mask, no piercings, no chains, no monstrous features",
                    "페르세폴리스 부조의 궁정복 — 주름 긴 옷 · 넓은 소매 · 수 놓은 단 · 높은 원통 모자 · 금 팔찌 · 금 목걸이 + 옷 위에 비늘 갑옷 · 높은 고리버들 방패(품위 · 가면 · 쇠사슬 없음)"),
            "shu": ("스파르타", "a heroic Spartan hoplite outfit full of courage: a sculpted bronze breastplate over a short "
                               "tunic (not bare-chested), a leather war belt with a skirt of leather strips, bronze greaves, "
                               "a long flowing cloak, a bronze Corinthian helmet with a tall horsehair crest (helmet and "
                               "breastplate the same bronze), and a large round bronze shield with a plain polished face — "
                               "no letters, no symbols on it",
                    "스파르타 중장보병 — 청동 흉갑(맨몸 아님) · 짧은 키톤 · 가죽 띠 치마 · 청동 정강이받이 · 긴 망토(원래 색) · 말총 볏 코린트 투구 · 무늬 없는 둥근 청동 방패"),
            "wu": ("아테네", "an Athenian hoplite outfit of the classical age: a white linen cuirass with shoulder flaps and "
                            "a skirt of leather strips over a short pleated tunic, an open-faced bronze helmet with a crest, "
                            "bronze greaves and a round bronze shield with a small painted owl (the white linen cuirass is "
                            "part of the costume — keep it white)",
                   "아테네 중장보병 — 흰 리넨 흉갑(어깨 덮개 · 가죽 띠 치마, 흰색은 예외) · 주름 짧은 키톤 · 볏 달린 열린 청동 투구 · 정강이받이 · 작은 올빼미 그린 둥근 방패"),
        },
        # 책사(지력 − 무력 > 20)는 쪽마다 갑옷 없는 차림 — 기준은 고구려 문관과 같다. 노장 황충 · 엄안은 전투복(12-31 기획자)
        "officials": {
            "wei": ("an Achaemenid Persian courtier's costume as on the Persepolis reliefs: a long, flowing pleated robe "
                    "with wide sleeves and finely embroidered borders, a soft rounded cloth hood or a tall fluted hat, gold "
                    "armlets and a gold torque, holding a clay tablet, NO armor; dignified, noble and elegant — no mask, "
                    "no piercings, no chains",
                    "페르시아 궁정 신하 — 주름 긴 옷 · 수 놓은 단 · 천 두건 또는 높은 모자 · 금 장신구 · 점토판 · 갑옷 없음"),
            # 12-31 기획자 — 결정판 초안의 「스파르타 노인 튜닉」으로(물음의 뜻은 「책사는 전투복이 아니다」였다)
            "shu": ("a Spartan elder's outfit instead of battle gear: a knee-length tunic fastened on one shoulder, a long "
                    "flowing cloak, bronze greaves and sandals, no helmet, holding a wooden staff or a scroll — the tunic "
                    "and cloak in his own original colors (not white), NO breastplate and no shield",
                    "스파르타 노인 튜닉 — 한쪽 어깨를 여민 무릎 길이 튜닉 · 긴 망토(원래 옷 색, 흰색 아님) · 정강이받이 · 샌들 · 투구 없음 · 지팡이나 두루마리 · 흉갑 · 방패 없음"),
            "wu": ("an Athenian philosopher's outfit: a white himation draped over one shoulder over a long white chiton "
                   "(the white is part of the costume — keep it white), sandals, holding a scroll, NO armor and no helmet",
                   "아테네 학자 — 흰 히마티온 · 흰 키톤(흰색은 예외) · 샌들 · 두루마리 · 갑옷 없음"),
        },
        "official_skip": ("황충", "엄안"),
        "heroes": {},
    },
    # ── ③ 특별 대회 — 2028 대회(마감 2028-06-04)까지 보관. 2028의 주인공은 순환으로 ⑥이라 그때 새로 쓴다 ──
    "스포츠": {
        "title": "스포츠(특별 대회 — 2028 보관)",
        "due": "2028-06-04",
        "slot": 4,   # 대회 해의 여름휴가 자리
        "face": "헌제",   # 2028 여름 자리는 ⑥ 이릉 · 남정 — ⑥ 시즌의 끝 칸은 헌제(결정 34)
        "season": "특별 대회 (2028-07-04) · 아래 주인공은 ③ 관도가 대회 자리에 서는 해의 것",
        "event": EVENT_HOLIDAY,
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


def side_for(skin: dict, o: dict) -> str:
    """그 장수가 서는 쪽(wei · shu · wu) — 갈래의 `side_of`가 먼저, 없으면 진영 → 쪽 표"""
    return skin.get("side_of", {}).get(o["name"]) or SIDE_OF.get(o["faction"], OTHER_SIDE)


def nation_of(skin: dict, o: dict) -> str | None:
    """평행 삼국이면 그 장수가 입는 나라(한국어), 아니면 None"""
    if "nations" not in skin:
        return None
    return skin["nations"][side_for(skin, o)][0]


def common_of(skin: dict, o: dict) -> tuple[str, str]:
    """(영문 공통 문장 틀, 한국어 뜻 틀) — {COLOR}가 남아 있다"""
    if "nations" in skin:
        _, en, ko = skin["nations"][side_for(skin, o)]
        return en, ko
    return skin["common"], skin["common_ko"]


def official_of(skin: dict, o: dict) -> tuple[str, str] | None:
    """고구려 쪽 책사(지력 − 무력 > margin)면 문관 차림 (영문, 한국어) — 주인공은 제 문장이 있어 여기 안 온다"""
    fs = skin.get("officials")
    if fs:   # 쪽마다 한 벌(그리스 · 페르시아) — 기준은 고구려 문관과 같다
        side = side_for(skin, o)
        if side not in fs or o["intellect"] - o["might"] <= 20 or o["name"] in skin.get("official_skip", ()):
            return None
        return fs[side]
    f = skin.get("official")
    if not f or side_for(skin, o) != f["side"] or o["intellect"] - o["might"] <= f["margin"] \
            or o["name"] in f.get("skip", ()):
        return None
    en, ko = f["variants"][zlib.crc32(o["id"].encode()) % len(f["variants"])]
    return GOGURYEO_OFFICIAL + en, "고구려 문관(" + ko + ") — 넓은 소매 두루마기 · 짙은 선 · 체크 허리띠 · 그물 관모 · 갑옷 없음"


def is_hunter(skin: dict, o: dict) -> bool:
    """고구려 쪽 B급 이하 중 수렵도 사냥꾼을 입는 장수인가(약 1/3, id로 고정)"""
    h = skin.get("hunter")
    return bool(h) and side_for(skin, o) == h["side"] and o["grade"] in h["grades"] \
        and zlib.crc32(o["id"].encode()) % h["every"] == 0


def outfit_of(skin: dict, o: dict) -> tuple[str, str, bool]:
    """(영문 문장, 한국어 뜻, 주인공인가)"""
    if o["name"] in skin["heroes"]:
        ko, en = skin["heroes"][o["name"]]
        return en, ko, True
    en_c, ko_c = color_of(o)
    if o["name"] in skin.get("special", {}):
        ko, en = skin["special"][o["name"]]
        return en, ko, False
    off = official_of(skin, o)
    if off:
        return off[0], off[1], False
    if is_hunter(skin, o):
        return skin["hunter"]["en"], skin["hunter"]["ko"], False
    en, ko = common_of(skin, o)
    return en.format(COLOR=en_c), ko.format(COLOR=ko_c), False


def prompt_of(skin: dict, outfit: str, bg: str, prop: str | None = None) -> str:
    """prop — 손에 든 것을 바꾸는 장수(갈래의 `props`): 「든 것은 그대로」를 빼고 바꿀 것을 옷 줄 뒤에 적는다"""
    frame = FRAME
    if prop:
        frame = (frame.replace("coloring style, the weapon or item the character holds, ", "coloring style, ")
                 .replace("{OUTFIT}\n", "{OUTFIT}\nAlso change the held item: " + prop.replace("{", "{{").replace("}", "}}")
                          + ". Keep the hand and arm positions of every pose exactly the same.\n"))
    return frame.format(HEAD=FRAME_MOTION_HEAD if skin.get("motion_from") else FRAME_HEAD, OUTFIT=outfit, COLORS=COLOR_RULE if skin.get("color_rule") else "", EVENT=skin["event"],
                        BG=BACKGROUNDS[bg]["line"])


# 참고 그림을 액션 시트가 아니라 다시 그린 꼬마 애니(anims-hd)의 칸에서 뜨는 장수 — 다섯 자세 차례대로 그 칸 번호.
# 등현 · 마속 · 법정(12-26 기획자): 액션 시트와 몸 · 얼굴 비율이 달라 꼬마 애니를 통째로 다시 그렸다(4차 12-11).
# 애니 HD 칸(408 × 360)은 액션 시트 칸(240)을 크기 그대로 (84, 120)에 얹은 것이다 — 관우 · 조조 · 장비 · 여포 · 등현의
# 평상 몸 상자로 쟀고 모두 같다. 그래서 몸 상자로 맞추지 않고 그 자리에서 잘라 낸다(마속은 평상부터 새 그림이라 상자로 맞추면 틀린다).
ANIM_HD = ROOT / "packages" / "client" / "public" / "anims-hd"
ANIM_CELL = (408, 360)
ANIM_ORIGIN = (84, 120)   # 액션 시트 칸의 왼쪽 위가 애니 칸 안에서 놓이는 자리
REF_FROM_ANIM = {"등현": (0, 4, 9, 12, 14), "마속": (0, 4, 9, 12, 14),
                 "법정": (0, 4, 9, 12, 14)}   # 법정 — 2차(12-03) 마법 · 공격 다시(액션 시트 마법은 허리 아래가 잘려 발이 없다)   # 평상 · 이동 · 공격 · 마법 · 피격


# 지난 갈래의 확정 꼬마 애니에서 뜨는 다섯 칸(평상 · 이동 · 공격 · 마법 · 피격) — 0 평상 자세 · 4 이동 자세 · 9 공격의 끝(친 자리) ·
# 10 마법 첫 칸 · 14 피격 자세. 칸은 408 × 360을 통째로 — 240 상자로 자르면 128명 중 95명의 무기 · 검기가 잘린다(12-31 실측).
# 굽는 도구(build_action_sheets)는 칸마다 몸 키를 재서 맞추므로 칸 꼴이 달라도 된다. 그 갈래 애니가 없는 장수(그 해 명단의 C · D)는
# 지금 꼬마 애니(public/anims-hd)에서 같은 칸을 뜬다.
MOTION_CELLS = (0, 4, 9, 10, 14)
MOTION_GAP = 24   # 칸 사이 · 둘레 틈(애니 칸 px) — 붙으면 굽는 도구가 두 사람을 한 덩어리로 본다


def _motion_sheet(oid: str, src_skin: str) -> Image.Image:
    folder = {v: k for k, v in SKIN_IDS.items()}[src_skin]
    p = OUT_ROOT / folder / "구움" / "anims-hd" / f"{oid}@{src_skin}.webp"
    anim = Image.open(p if p.is_file() else ANIM_HD / f"{oid}.webp").convert("RGBA")
    # 칸을 통째로(408 × 360) 두면 사람 둘레가 비어 그림이 5.7 : 1로 길어지고, Gemini가 같은 크기 안에 그리느라
    # 사람 하나가 작아진다(12-31 기획자). 칸마다 사람 · 무기 · 검기가 든 자리만 꼭 맞게 잘라 MOTION_GAP 틈으로 잇는다 —
    # 위아래는 다섯 칸을 함께 재서 발바닥 줄이 한 높이로 선다. 굽는 도구는 사람을 덩어리로 찾으므로 칸 폭이 달라도 된다.
    cw, ch = ANIM_CELL
    cells = [anim.crop((c * cw, 0, (c + 1) * cw, ch)) for c in MOTION_CELLS]
    boxes = [cell.getchannel("A").point(lambda v: 255 if v > 8 else 0).getbbox() or (0, 0, cw, ch) for cell in cells]
    top, bottom = min(b[1] for b in boxes), max(b[3] for b in boxes)
    g = MOTION_GAP
    w = sum(b[2] - b[0] for b in boxes) + g * (len(cells) + 1)
    out = Image.new("RGBA", (w, bottom - top + g * 2), (0, 0, 0, 0))
    x = g
    for cell, b in zip(cells, boxes):
        out.alpha_composite(cell.crop((b[0], top, b[2], bottom)), (x, g))
        x += b[2] - b[0] + g
    return out


def _sheet_of(oid: str, name: str, motion_from: str | None = None) -> Image.Image:
    """참고 그림의 바탕 — 지금 액션 시트(5칸 × 240), 표에 있으면 애니 칸으로 다시 짠 것, 갈래가 정하면 지난 갈래의 확정 애니"""
    if motion_from:
        return _motion_sheet(oid, motion_from)
    sheet = Image.open(HD / f"{oid}.webp").convert("RGBA")
    cells = REF_FROM_ANIM.get(name)
    if not cells:
        return sheet
    cw, ch = ANIM_CELL
    ox, oy = ANIM_ORIGIN
    anim = Image.open(ANIM_HD / f"{oid}.webp").convert("RGBA")
    side = sheet.height
    out = Image.new("RGBA", sheet.size, (0, 0, 0, 0))
    for i, c in enumerate(cells):
        out.alpha_composite(anim.crop((c * cw + ox, oy, c * cw + ox + side, oy + side)), (i * side, 0))
    return out


def ref_image(oid: str, bg_key: str, name: str = "", motion_from: str | None = None) -> Image.Image:
    """참고 그림도 받을 바탕 위에 놓는다 — Gemini가 바탕을 참고 그림에서 따라 그린다"""
    sheet = _sheet_of(oid, name, motion_from)
    bg = Image.new("RGBA", sheet.size, BACKGROUNDS[bg_key]["rgb"] + (255,))
    bg.alpha_composite(sheet)
    out = bg.convert("RGB")
    return out.resize((out.width * REF_SCALE, out.height * REF_SCALE), Image.LANCZOS)


# ── 누구를 그리나 (12-26 기획자, 로드맵 결정 18) ──
# E · S · A · B급(헌제 · 30 · 40 · 55 = 126명)은 모든 갈래에 전원. C · D급은 그 시즌 시대 명단에 든 사람만(시대마다 2 ~ 4명).
# 명단 · 출시 자리 · 순환의 정본은 ① 세션의 셈(Design/시즌패스_기획_셈.mjs의 ROSTERS · LAUNCH · eraAt) — 여기 다시 적지 않고 그 파일을 읽는다.
ALL_GRADES = "ESAB"
SEM = ROOT / "Design" / "시즌패스_기획_셈.mjs"


def _sem() -> str:
    return SEM.read_text(encoding="utf-8")


def rosters() -> dict[int, dict[str, list[str]]]:
    """셈의 ROSTERS 블록(한 줄에 시대 하나 — `3: { S: ['관우', …], … },`)을 읽는다"""
    block = re.search(r"const ROSTERS = \{(.*?)\n\};", _sem(), re.S)
    assert block, "셈에 ROSTERS가 없다 — Design/시즌패스_기획_셈.mjs"
    out = {}
    for era, body in re.findall(r"^\s*(\d+):\s*\{(.*)\},?\s*$", block.group(1), re.M):
        out[int(era)] = {g: re.findall(r"'([^']+)'", names) for g, names in re.findall(r"([SABCD]):\s*\[([^\]]*)\]", body)}
    assert len(out) == 7, f"시대가 일곱이 아니다: {sorted(out)}"
    return out


def era_at(year: int, slot: int) -> int:
    """셈의 eraAt 그대로 — 해마다 한 칸 민다. 출시 전이면 0"""
    m = re.search(r"const LAUNCH = \{ year: (\d+), slot: (\d+), era: (\d+) \}", _sem())
    assert m, "셈에 LAUNCH가 없다"
    ly, ls, le = map(int, m.groups())
    if year < ly or (year == ly and slot < ls):
        return 0
    return ((slot + (year - ly) + (le - 1 - ls)) % 7 + 7) % 7 + 1


def drawn_of(skin: dict) -> tuple[int, set[str]]:
    """(그 시즌의 시대, 그릴 C · D급 이름) — 시대는 마감 해 기준(마감은 시즌 한 달 전이라 해가 같다)"""
    era = era_at(int(skin["due"][:4]), skin["slot"])
    r = rosters().get(era, {})
    return era, set(r.get("C", [])) | set(r.get("D", []))


README = """# 시즌 패스 의상 — {title} 원본 (Gemini 생성)

`python tools/build_skin_prompts.py {name}`가 만든 폴더다. 작업판: `열기.bat` 더블클릭 → http://127.0.0.1:{port}/
기획 · 옷 문장의 정본은 `Design/시즌패스_기획.html` §7, 인계는 `Design/시즌패스_그림_인계.md`.

장수 하나 = **Gemini 새 대화 하나 · 요청 하나**(참고 그림 + 프롬프트) → 받은 그림을 `원본/{{이름}}.png`(jpg도 됨)로.

- **바탕은 장수마다 둘 중 하나다** — 기본 **마젠타**, 옷에 분홍 · 보라가 들면 **초록**(이 갈래: 마젠타 {n_mag} · 초록 {n_grn}명{n_warn}).
  작업판의 바탕 칩 · 프롬프트 · 참고 그림이 이미 그 바탕이다. 바탕과 같은 색의 옷은 굽기에서 지워지기 때문이다.
- 참고 그림 `ref/{{이름}}.png`는 지금 다섯 자세를 그 바탕 위에 2배로 놓은 것이다(잔디 · 그림자는 걷어 냄).
- 받은 그림의 바탕이 프롬프트의 단색(마젠타 또는 초록)이어야 한다 — 굽는 도구가 바탕색을 풀어 반투명 가장자리까지 살린다.
  검정 · 흰 바탕 · 다른 바탕이 오면 다시 받는다.
- 「반영해 줘」라고 하면 `원본/`에 든 것을 굽고 대조판을 보고, 괜찮으면 `반영됨/`으로 옮긴다.
- 꼬마 애니 요청 다섯은 시트를 구운 뒤 따로(그 참고 그림이 새 시트라서).

**그리는 사람은 {drawn}명이다** — E · S · A · B급 전원 + 이 시즌 시대({era}번 시대) 명단의 C · D(12-26 기획자). 명단 밖 C · D는 판에 없다.

주인공({heroes}명)은 개별 문장, 나머지는 공통 문장 + 진영 색이다(평행 삼국은 공통 문장이 나라마다 한 벌 — 진영 → 나라 표는 도구의 `SIDE_OF`). 마감 {due}.
"""


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser()
    ap.add_argument("skin", nargs="?", default="한국삼국", choices=list(SKINS))
    ap.add_argument("--only", help="이 장수 이름만 참고 그림을 다시 굽는다")
    ap.add_argument("--no-ref", action="store_true", help="참고 그림을 다시 굽지 않는다")
    ap.add_argument("--pick", nargs="+", metavar="이름", help="작업판에 이 장수만 싣는다(다시 받을 판). 'props'면 갈래의 props 전원")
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

    era, cd = drawn_of(skin)
    hero_cd = {n for n in skin["heroes"] if next(o for o in officers if o["name"] == n)["grade"] in "CD"}
    if hero_cd - cd:
        print(f"⚠ 주인공인데 이 시즌 시대({era}번 시대) 명단에 없는 C · D: {sorted(hero_cd - cd)} — 개별 문장이 있어 그대로 그린다")
    # 그릴 사람만 판에 — 명단 밖 C · D는 안 그린다(이미 받은 그림 · 참고 그림은 지우지 않는다, 12-26)
    officers = [o for o in officers if o["grade"] in ALL_GRADES or o["name"] in cd or o["name"] in skin["heroes"]]
    if a.pick:
        pick = set(skin.get("props", {})) if a.pick == ["props"] else set(a.pick)
        officers = [o for o in officers if o["name"] in pick]

    out = OUT_ROOT / a.skin
    for d in ("ref", "원본", "반영됨"):
        (out / d).mkdir(parents=True, exist_ok=True)

    data = []
    n = 0
    warn = []
    for o in officers:
        en, ko, hero = outfit_of(skin, o)
        col_en, col_ko = color_of(o)
        if skin.get("color_rule"):   # 진영 색을 문장에 안 적는다 — 판에는 「원래 그림 색」으로
            col_en, col_ko = "the reference's own colors", "원래 그림 색"
        pct = ref_hue_pct(o["id"], o["name"]) if skin.get("color_rule") else None
        bg, clash = bg_of(a.skin, o["name"], en, pct)
        if clash and "pink flower" in en:
            # 원래 옷에 초록이 많은 신라 쪽(공융 · 노숙 · 도겸 · 우칙 · 장연, 12-25) — 작은 꽃보다 넓은 옷을 지킨다: 꽃만 희게, 마젠타
            en, ko = en.replace("pink flower", "white flower"), ko.replace("분홍 꽃", "흰 꽃")
            bg, clash = bg_of(a.skin, o["name"], en, pct)
            if clash:   # 원래 옷에 두 쪽이 다 넉넉하다(장연 마젠타 3.0 · 초록 4.2) — 덜 지워지는 바탕, 표지는 남긴다
                bg = min(BG_ORDER, key=lambda k: pct.get(k, 0))
        if clash:
            warn.append(o["name"])
        data.append({"name": o["name"], "en": o["nameI18n"]["en"], "grade": o["grade"], "faction": o["faction"],
                     "nation": skin.get("special_nation", {}).get(o["name"]) or nation_of(skin, o), "color": col_ko, "colorEn": col_en, "hero": hero,
                     "bg": BACKGROUNDS[bg]["ko"], "bgCss": BACKGROUNDS[bg]["css"], "bgClash": clash,
                     "outfitKo": ko, "outfitEn": en, "face": o["name"] == skin.get("face"), "text": prompt_of(skin, en, bg, skin.get("props", {}).get(o["name"], (None, None))[1]),
                     "propKo": skin.get("props", {}).get(o["name"], (None, None))[0]})
        if a.no_ref or (a.only and o["name"] != a.only):
            continue
        ref_image(o["id"], bg, o["name"], skin.get("motion_from")).save(out / "ref" / f"{o['name']}.png")
        n += 1
    # 주인공을 앞에(문서 §7-5 표의 차례), 그 뒤는 명단 차례
    order = list(skin["heroes"])
    # 끝 칸(얼굴)은 주인공이 아직 없는 갈래에서도 맨 앞, 그다음 시험 그림(first), 나머지는 명단 차례
    first = list(skin.get("first", ()))
    data.sort(key=lambda d: (0 if d["face"] else 1 + (first.index(d["name"]) if d["name"] in first else len(first)),
                             0 if d["hero"] else 1, order.index(d["name"]) if d["hero"] else 0))

    meta = {"skin": a.skin, "id": SKIN_IDS[a.skin], "title": skin["title"], "due": skin["due"], "season": skin["season"],
            "era": era, "drawn": len(officers),
            "common": ("\n".join(f"{v[0]} = {v[1]}" for v in skin["nations"].values()) if "nations" in skin
                       else skin["common"]),
            "colors": sorted({(v[1], v[0]) for v in FACTION_COLOR.values()} | {OTHER_COLOR[::-1]}),
            "bgs": [[v["ko"], v["css"]] for v in BACKGROUNDS.values()]}
    page = (PAGE.read_text(encoding="utf-8")
            .replace("/*DATA*/null", json.dumps(data, ensure_ascii=False).replace("</", "<\\/"))
            .replace("/*META*/null", json.dumps(meta, ensure_ascii=False).replace("</", "<\\/")))
    (out / "index.html").write_text(page, encoding="utf-8")
    (out / "README.md").write_text(README.format(title=skin["title"], name=a.skin, port=PORT,
                                                 heroes=len(skin["heroes"]), due=skin["due"],
                                                 drawn=len(officers), era=era,
                                                 n_mag=sum(d["bg"] == "마젠타" for d in data),
                                                 n_grn=sum(d["bg"] == "초록" for d in data),
                                                 n_warn=f" · ⚠ 맞는 바탕 없음 {len(warn)}" if warn else ""), encoding="utf-8")
    (out / "열기.bat").write_bytes(
        # 한글 폴더 이름을 bat에 적지 않는다 — 명령 창이 UTF-8(65001)이면 cp949 글자가 깨져 폴더를 못 찾는다(12-25).
        # %~dp0(이 bat가 있는 폴더)는 창의 글자표와 무관하게 바로 넘어간다.
        f"@echo off\r\ncd /d \"%~dp0..\\..\\..\"\r\npython tools\\serve_anim_page.py --dir \"%~dp0.\" --port {PORT}\r\npause\r\n"
        .encode("ascii"))
    by = {k: sum(d["bg"] == v["ko"] for d in data) for k, v in BACKGROUNDS.items()}
    print(f"참고 그림 {n}장 · 프롬프트 {len(data)}명(주인공 {len(skin['heroes'])}) · 바탕 {by} → {out}")
    if warn:
        print(f"⚠ 어느 바탕도 맞지 않는 옷(분홍 · 보라 + 초록) {len(warn)}명 — 문장을 고치거나 BG_FORCE: {warn}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
