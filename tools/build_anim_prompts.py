#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""꼬마 장수 애니메이션 보완 — 장수 260명의 Gemini 프롬프트와 참고 그림을 만든다 (2판, 2026-11-16).

    python tools/build_anim_prompts.py [--only 관우] [--no-ref]
    python tools/build_anim_prompts.py --skin samguk [--only 관우]   # 시즌 의상(2026-12-22) → assets/Skins/{폴더}/꼬마/

**시즌 의상**(`--skin {갈래id}`, 규약 `Design/시즌패스_그림_인계.md` §8): 요청 다섯의 틀은 그대로이고 **참고 그림만** 구운 의상 시트
(`assets/Skins/{폴더}/구움/actions-hd/{id}@{갈래id}.webp` ← `build_action_sheets.py --skin`)에서 딴다. 그 시트가 있는 장수만 판에 오른다.
`style()`의 「same outfit」은 그대로 맞다 — 참고 그림이 이미 새 옷이다. 도적은 의상이 없다.

| 입력 | 쓰임 |
|---|---|
| `packages/data/generated/officers.json` | 이름 · 영문 이름 · 등급(쓰러짐 자세가 등급으로 갈린다) |
| `tools/anim_idle.tsv` | 장수마다 손에 든 것 · 평상 동작 — **사람이 고치는 표** |
| `packages/client/public/actions-hd/{id}.webp` | 지금 동작 띠(240² × 5칸) → 검정 바탕 참고 그림 |

출력은 `assets/CharsAnim/`(git 밖)이다:

    assets/CharsAnim/
      index.html  열기.bat  README.md
      ref/{이름}.png      요청 A에 붙이는 참고 그림(지금 다섯 자세, 검정 바탕 2배)
      ref/{이름}_walk · _attack · _magic.png   요청 C · D · E에 붙이는 그 동작의 자세
      raw/                생성 결과를 사람이 두는 곳 — {이름}_평상동작 · _쓰러짐 · _걸음 · _공격동작 · _마법

**1판(11-15)에서 바꾼 것** — 4명을 시켜 본 결과(raw/의 {이름}_{동작}.jpg):
- Gemini는 받은 자세를 그대로 베낀다 → 이미 있는 자세(평상 · 이동 · 공격 · 피격)는 **그리게 하지 않고 사이 칸만** 시킨다.
  평상 3칸 · 이동 2칸 · 공격 2칸 · 피격 3칸(피격 자세 뒤 → 쓰러짐) · 마법 4칸.
- 몸 방향이 칸마다 틀어졌다 → 줄마다 「어느 자세의 방향을 따르는가」를 못 박고, 뒤집기를 금한다.
- 마법 칸끼리 효과가 붙었다 → 2×2 격자 + 칸 사이 넓은 여백, 효과는 제 칸 밖으로 못 나간다.
- 무료 한도가 금방 찼다 → 장수 하나 = **새 대화 하나 · 그림 한 장 · 요청 넷**(A 평상 · B 쓰러짐 · C 이동+공격 · D 마법) → 다섯(아래).
  평상과 피격은 한 장에 묶었더니 평상 첫 칸이 평상을 베끼고 피격 줄이 무릎을 안 꿇어 다시 갈랐다(11-16 가후).
  이동과 공격도 묶음에서 이동이 평상 · 이동 자세를 베끼고 공격에 피격 표정이 섞여 갈랐고, 그 둘과 마법에는
  그 동작의 자세만 크게 한 장 더 붙인다 — 요청 다섯 · 그림 넷.
  둘째 · 셋째 요청은 글만 보낸다. 묶음이 망가지면 그 동작만 따로 다시 뽑는 프롬프트도 함께 낸다.

배경은 **순검정(#000000)** 이다(2026-11-15 기획자 — 마젠타는 걸러 내는 데 손이 많이 갔다).
"""

from __future__ import annotations

import argparse
import csv
import json
import re
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
OFFICERS = ROOT / "packages" / "data" / "generated" / "officers.json"
TABLE = ROOT / "tools" / "anim_idle.tsv"
HD = ROOT / "packages" / "client" / "public" / "actions-hd"
OUT = ROOT / "assets" / "CharsAnim"
# 메뉴 꼬마의 장수별 크기 보정표(Design/꼬마그림_크기보정_전달.md) — 정본은 화면 코드, 여기서는 읽기만 한다
STAND_SCALE_SRC = ROOT / "packages" / "client" / "src" / "screens" / "OfficerArt.tsx"
PAGE = ROOT / "tools" / "anim_prompts_page.html"   # → OUT/index.html
# 명단(260명) 밖의 꼬마 — 작업판 맨 끝에 붙는다. 그림은 `actions-hd/{id}.webp`, 표(anim_idle.tsv)에는 이름으로 한 줄
# (황건적 = 도적떼 방어전의 도적 다섯이 함께 쓰는 `bandit` 그림, 2026-11-28 기획자)
EXTRA = [{"id": "bandit", "name": "황건적", "nameI18n": {"en": "a Yellow Turban bandit"}, "grade": "D",
          "role": "a nameless rank-and-file rebel soldier of the Three Kingdoms era"}]

REF_SCALE = 2       # 참고 그림은 두 배로 키워 준다(Gemini가 작은 그림의 무늬를 뭉갠다)

# ───────────────────────────── 공통 문장 ─────────────────────────────

POSES = ("this character's 5 existing poses, left to right: pose 1 = idle, pose 2 = walk, pose 3 = attack, "
         "pose 4 = spell casting, pose 5 = hit")

def bg_text(c: tuple = None) -> str:
    """바탕 문장 — 동작을 베끼는 판은 장수마다 옷에 없는 빛깔(`pick_bg`), 옛 판은 검정"""
    name, hx = (c or ("pure black", "#000000"))[:2]
    return BG.replace("pure black (#000000)", f"{name} ({hx})").replace("the black background", f"the {name} background")


BG = (
    "Background: solid flat pure black (#000000) filling the whole image, completely uniform. "
    "No gradient, no vignette, no floor, no ground shadow under the feet, no scenery, no frame borders, "
    "no grid lines, no panel separators, no text, no numbers, no labels, no watermark. "
    "Keep the character's outline clean and crisp against the black background, with no glow or haze around the "
    "body (magic particles excepted)."
)

FACING = (
    "Facing: the 5 reference poses do not all face the same way. In each row, copy the facing of the pose named "
    "for that row exactly — the same body angle, the head turned the same way, the same hand holding the weapon. "
    "Never mirror or flip the character horizontally, and never let the character turn around between frames."
)

NEW_ONLY = (
    "Do NOT redraw the reference poses themselves — they already exist and will be placed before/after these "
    "frames by the game. Draw only the NEW in-between frames described below. Every new frame must be clearly "
    "different from the reference poses and from the other new frames."
)


# 장수마다 화풍을 더 붙잡는 한 문장 — 잔무늬가 많아 Gemini가 매끈하게 다시 그리는 장수(기획자 12-29)
STYLE_LOCK = {
    "위연": ("Style lock: the armor is covered in many small gold scales. Draw them exactly the way the reference does — "
             "chunky pixel clusters at the SAME pixel size as the reference, flat 2–3 tone gold shading inside a dark outline. "
             "No smooth gradients, no painterly or high-resolution rendering, no anti-aliasing, no added fine detail or shine; "
             "if in doubt, simplify the scales rather than refine them."),
}


def style(o: dict, row: dict) -> str:
    holds = row["holds"]
    if holds.startswith("nothing"):
        inner = holds[holds.find("(") + 1 : holds.rfind(")")] if "(" in holds else ""
        gear = f"The character is empty-handed{f' ({inner})' if inner else ''}."
    else:
        gear = f"Key props and features: {holds}."
    return (
        "Pixel-art chibi sprite frames of the SAME character as in the reference sheet: "
        f"{o['nameI18n']['en']}, {o.get('role', 'a Three Kingdoms era officer')}. {gear} "
        "Keep exactly the same character design: same face, hairstyle, headwear, outfit, armor, colors and palette, "
        "same weapon, same outline thickness, same pixel-art rendering and the same big-head chibi proportions. "
        "The attached reference picture is the only source of how this character looks: if anything written here "
        "(props, weapon, clothing) disagrees with the picture, follow the picture."
        + (f" {STYLE_LOCK[o['name']]}" if o["name"] in STYLE_LOCK else "")
    )


def grid(rows: int, cols: int, gap: str = "black") -> str:
    shape = (f"ONE single horizontal row of {cols} frames" if rows == 1 else
             f"a grid of {rows} rows × {cols} columns, read left to right, top to bottom")
    return (
        f"Layout: {shape}. Every frame sits in its own cell of equal size, with a wide empty {gap} gap between "
        "cells (at least a quarter of a cell) — nothing, not even an effect or a dropped weapon, crosses into another "
        "cell. Every frame shows the full body from head to feet, centered in its cell. Scale: exactly the same "
        "size as the reference sheet in every frame — same head size, same body height; never bigger, smaller or "
        "wider. Within a row the feet rest on the same ground line (unless the motion itself lowers the body)."
    )

# ───────────────────────────── 동작(줄) ─────────────────────────────
# 줄 하나 = 동작 하나. 묶음 요청은 줄 둘을 한 장에, 따로 요청은 줄 하나만.

FALL = {
    "kneel": ("drops down onto ONE KNEE, head bowed, one hand or the weapon planted on the ground for support — "
              "defeated but dignified; the character does NOT lie down"),
    "fall": ("has collapsed and lies on the ground on the side or back, the weapon or held item dropped beside "
             "the body; the whole lying body fits inside its cell"),
    "bow": ("stays standing but bends forward deeply at the waist, head hanging down, arms hanging limp — utterly "
            "defeated; does NOT kneel and does NOT fall"),
}
FALL_MID = {
    "kneel": ("staggering back from the blow, knees bending — the head already a little lower than standing height",
              "sinking down, one knee almost touching the ground — the head clearly lower, about at three quarters of "
              "standing height"),
    "fall": ("staggering backward from the blow, losing balance, the body tilting backward",
             "toppling backward toward the ground, mid-fall, the body tilted far back at a steep angle"),
    "bow": ("staggering back from the blow, shoulders slumping",
            "the upper body folding forward, the head lower than in frame 1"),
}
# 2판 첫 시험(가후, 11-16): 피격 줄이 서 있는 채 고개만 숙였다 — 「얼마나 낮아지는가」를 숫자로 적는다
FALL_HEIGHT = {
    "kneel": " In frame 3 one knee is ON the ground and the head is at about two thirds of standing height — "
             "the three frames get visibly lower step by step.",
    "fall": " In frame 3 the body is horizontal on the ground — the three frames get visibly lower step by step.",
    "bow": " In frame 3 the head is far below the shoulders, at about chest height of the standing pose.",
}
FALL_KO = {"kneel": "무릎 꿇음(A급 이상)", "fall": "넘어짐(B급 이하)", "bow": "허리 굽힘(E급)"}


def fall_kind(grade: str) -> str:
    if grade in ("S", "A"):
        return "kneel"
    if grade == "E":
        return "bow"
    return "fall"


def s_idle(o, row):
    return 3, (
        f"IDLE FLOURISH (3 frames) — played once when it becomes this character's turn: {row['idle_en']}. "
        "Pose 1 (idle) plays right before frame 1 and again right after frame 3, so the motion leaves the idle pose "
        "and comes back to it — so do NOT draw the idle pose: frame 1 must not look like pose 1 (if it does, it is "
        "wrong). Frame 1: already a good way into the action, the held item or arms clearly moved away from where "
        "they are in pose 1. "
        "Frame 2: the peak of the action. Frame 3: winding down, halfway back to the idle pose. "
        "Make the movement big and easy to read at small sprite size (exaggerated like game animation): the "
        "held item, arms or head travel a clearly visible distance between frames, not a subtle shift. "
        "The character stays on the spot. Facing: exactly as pose 1 (idle) in all 3 frames."
    )


def s_hit(o, row):
    k = fall_kind(o["grade"])
    a, b = FALL_MID[k]
    return 3, (
        "GOING DOWN (3 frames) — what happens right AFTER pose 5 (hit), which plays just before frame 1 (do not "
        f"draw pose 5 itself, and do not draw the idle pose). Frame 1: {a}. Frame 2: {b}. "
        f"Frame 3 (final pose): the character {FALL[k]}.{FALL_HEIGHT[k]} "
        "Facing: exactly as pose 5 (hit) in all 3 frames; the character falls back away from the blow without "
        "turning around."
    )


def s_walk(o, row):
    return 2, (
        "WALK (2 frames) — the newly attached image is pose 2 (walk): a SIDE VIEW of one step. These 2 new frames "
        "complete its walk cycle (the game plays pose 2 → frame 1 → frame 2 → frame 1 → pose 2…). Both frames are a "
        "side view exactly like the attached walk pose — NOT a front view, NOT the idle pose. Walking in place, not "
        "travelling. "
        "Frame 1: PASSING pose — the standing leg straight under the body, the other leg lifted and swinging past "
        "it, knees close together, body slightly raised. "
        "Frame 2: CONTACT with the OTHER foot forward — the leg that is behind in pose 2 is now stepping in front, "
        "and the arm swing is reversed. The legs must be visibly different from pose 2 in both frames. "
        "The weapon or held item is carried the same way as in pose 2. Facing: exactly as pose 2 (walk)."
    )


def s_attack(o, row):
    w = row["holds"]
    weapon = "bare fists" if w.startswith("nothing") else w
    return 2, (
        f"ATTACK (2 frames) using {weapon} — the newly attached image shows pose 1 (idle, left) and pose 3 (attack, "
        "right). These 2 new frames connect them: idle plays before frame 1, the attack pose plays after frame 2. "
        "Frame 1: WIND-UP — weight shifted back, the weapon (or fist) pulled back, body coiled, eyes on the target. "
        "Frame 2: the STRIKE starting — lunging forward, halfway between the wind-up and pose 3, a short motion-blur "
        "arc. The weapon is held in the SAME hand with the SAME grip as in pose 3, the same arm swings in both frames, "
        "and both arms keep natural, anatomically consistent shapes (one elbow each, no extra or missing hands). "
        "Facial expression: fierce and focused like pose 3 — NOT the pained expression of pose 5 (hit), and no hit "
        "sparks; nothing from pose 5 belongs in these frames. Facing: exactly as pose 3 (attack)."
    )


def s_magic(o, row):
    return 4, (
        "SPELL-CASTING LOOP (4 frames, a 2 × 2 grid) — the newly attached image is pose 4 (casting). Frame 1 is like "
        "pose 4 with the same magic effect (same colors, same kind of glyphs, sparks, orbs or swirls). Across the 4 "
        "frames the character murmurs an incantation: mouth opening and closing, eyes half-closed in concentration, "
        "hands shifting slightly, sleeves and hair lifted by a faint magical breeze. The particles and symbols drift, "
        "rotate and twinkle — each frame they move a little along a circular path, some sparkle brighter while "
        "others fade. Frame 4 loops back into frame 1. The body pose stays basically the same. Keep the whole effect "
        "compact around the character: every particle of a frame stays inside that frame's own cell. "
        "Facing: exactly as pose 4."
    )


SECTIONS = {"평상": s_idle, "피격": s_hit, "이동": s_walk, "공격": s_attack, "마법": s_magic}


# 장수 하나만 다르게 — 헌제(2026-11-28 기획자): 맨손 황제라 공격은 갑자기 튀어나온 내시가 몸통 박치기를 하고(3칸 — 셋째 칸이
# 공격 자세를 대신한다, build_anim_frames.py의 `GRID_FOR`), 쓰러질 때는 뒤에 놓인 의자에 털썩 주저앉는다
def s_attack_heonje(o, row):
    return 3, (
        "ATTACK (3 frames) — the young emperor cannot fight, so a palace EUNUCH does it for him: the newly attached "
        "image shows pose 1 (idle, left) and pose 3 (attack, right) of the emperor. Idle plays before frame 1, and "
        "frame 3 REPLACES pose 3 as the final attack pose. "
        "The eunuch: a chubby middle-aged palace eunuch in a plain dark court robe and small black cap, beardless, "
        "drawn in the SAME pixel-art chibi style and at the SAME scale as the emperor (a little shorter than him). "
        "Frame 1: the emperor points forward (toward the right) with an alarmed, commanding face; the eunuch suddenly "
        "pops out from behind the emperor, only half visible at his back, wide-eyed and eager. "
        "Frame 2: the eunuch dashes forward past the emperor, head lowered, both arms tucked in, a short dust trail "
        "behind his feet. "
        "Frame 3 (final attack pose): the eunuch is in a full flying shoulder BODY SLAM to the right, leaving the "
        "ground with a motion-blur arc, while the emperor stands just behind him cheering him on with one fist raised. "
        "Both figures stay together inside each cell, the emperor's head and body the same size as in the reference. "
        "No pained expression and no hit sparks from pose 5. Facing: both face right, exactly as pose 3 (attack)."
    )


def s_hit_heonje(o, row):
    return 3, (
        "GOING DOWN (3 frames) — what happens right AFTER pose 5 (hit), which plays just before frame 1 (do not "
        "draw pose 5 itself, and do not draw the idle pose). A simple imperial wooden chair (a small throne-like "
        "armchair) stands just behind the emperor, drawn in the same pixel-art style. "
        "Frame 1: staggering back from the blow toward the chair, arms flailing, the chair visible behind him. "
        "Frame 2: losing his balance and dropping backward, his seat just above the chair. "
        "Frame 3 (final pose): he has plopped down SITTING in the chair, slumped back, dazed and exhausted, crown "
        "slightly askew, arms hanging over the armrests — his head clearly lower than standing height. "
        "The chair stays in the same place in all 3 frames and fits inside each cell. "
        "Facing: exactly as pose 5 (hit) in all 3 frames; he falls back away from the blow without turning around."
    )


# 공격을 세 칸으로 다시 받는 장수 — 의상 공격 자세의 검기가 칸 끝에서 잘렸거나(되살릴 수 없다) 엉뚱한 소품이 든 장수.
# 셋째 칸이 공격 자세를 대신한다(받은 그림은 `{이름}_공격(전용)` — build_anim_frames.py가 세 칸으로 굽는다, 기획자 12-29).
# 값은 그 장수에게만 더하는 한 문장(없으면 빈 글)
ATK3 = {
    "사마가": "",
    "엄안": "",
    "여몽": "",
    "육손": "",   # 12-30
    "요화": ("He attacks with the AXE only. The bow stays slung on his back exactly as in pose 1 (idle) in all 3 "
             "frames — never in his hands, never in front of his body, never drawn as a curve next to the axe. "
             "The only arc in the picture is the axe's own short slash trail."),
}


def s_attack3(o, row):
    w = row["holds"]
    weapon = "bare fists" if w.startswith("nothing") else w
    extra = ATK3.get(o["name"], "")
    return 3, (
        f"ATTACK (3 frames) using {weapon} — the newly attached image shows pose 1 (idle, left) and pose 3 (attack, "
        "right). Idle plays before frame 1, and frame 3 REPLACES pose 3 as the final attack pose (pose 3 itself will "
        "not be used, because its slash trail is cut off at the picture edge). "
        "Frame 1: WIND-UP — weight shifted back, the weapon pulled back, body coiled, eyes on the target. "
        "Frame 2: the STRIKE starting — lunging forward, halfway between the wind-up and the final pose. "
        "Frame 3 (final attack pose): the full strike, like pose 3 — the same body pose, the same hand and grip — "
        "but redrawn so that EVERYTHING fits inside frame 3's own cell: the whole weapon from end to tip, and the "
        "slash trail drawn as ONE short, compact crescent hugging the weapon's path, close to the body. Leave a clear "
        "empty margin of background between the trail and every edge of the cell (about one tenth of the cell "
        "width); if the trail would reach an edge, make it smaller and tighter instead of letting it touch or cross "
        "the edge. Do NOT copy the long, cut-off trail of pose 3. No trail or weapon part may spill into a "
        "neighbouring cell. "
        + (f"{extra} " if extra else "")
        + "The weapon is held in the SAME hand with the SAME grip in all 3 frames, and both arms keep natural, "
        "anatomically consistent shapes (one elbow each, no extra or missing hands). Facial expression: fierce and "
        "focused like pose 3 — NOT the pained expression of pose 5 (hit), and no hit sparks. "
        "Facing: exactly as pose 3 (attack)."
    )


# 피격을 네 칸으로 다시 받는 장수 — 첫 칸이 피격 자세(14칸)를 대신한다(받은 그림은 `{이름}_피격(전용)`, 기획자 12-29 엄안)
HIT4 = {"엄안", "장비"}   # 장비 12-30


def s_hit4(o, row):
    k = fall_kind(o["grade"])
    a, b = FALL_MID[k]
    return 4, (
        "HIT AND GOING DOWN (4 frames) — frame 1 REPLACES pose 5 (hit) as the hit pose, so draw it too (pose 5 itself "
        "will not be used). Do not draw the idle pose. "
        "Frame 1 (hit pose): the moment the blow lands — flinching back, pained expression, a small hit spark, like "
        "pose 5 but facing the SAME way as pose 3 (attack). "
        f"Frame 2: {a}. Frame 3: {b}. "
        f"Frame 4 (final pose): the character {FALL[k]}.{FALL_HEIGHT[k].replace('frame 3', 'frame 4').replace('three frames', 'last three frames')} "
        "The weapon stays in the same hand until it is planted or dropped, and stays whole and fully inside each "
        "cell. Facing: all 4 frames face the SAME way as pose 3 (attack) — the character falls back away from the "
        "blow without turning around."
    )


# 다시 받을 것 — 작업판의 목록 · 장수 머리에 한 줄로 뜬다(받아 반영하면 그 줄을 지운다, 기획자 12-30).
# 파일 이름은 굽는 도구가 읽는 이름(`{이름}_{평상|이동|공격|마법|피격}`, 칸 수가 다르면 `(전용)`)
REDO: dict[str, str] = {}

# 평상을 네 칸으로 다시 받는 장수 — 첫 칸이 평상 자세(0칸)를 대신한다(받은 그림은 `{이름}_평상(전용)`, 기획자 12-30 주태)
IDLE4 = {"주태"}


def s_idle4(o, row):
    return 4, (
        "IDLE (4 frames) — frame 1 REPLACES pose 1 (idle) as the standing idle pose, so draw it too (pose 1 itself "
        "will not be used): the same calm standing pose as pose 1, same outfit, same size, same facing. "
        f"Frames 2 to 4: the idle flourish played once when it becomes this character's turn: {row['idle_en']}. "
        "Frame 2: already a good way into the action. Frame 3: the peak. Frame 4: winding down, halfway back to frame 1. "
        "Make the movement big and easy to read at small sprite size. The character stays on the spot and keeps the "
        "same height in all 4 frames. Facing: exactly as pose 1 (idle) in all 4 frames."
    )


SPECIAL = {"헌제": {"공격": s_attack_heonje, "피격": s_hit_heonje},
           **{n: {"공격": s_attack3} for n in ATK3}}
for _n in HIT4:
    SPECIAL.setdefault(_n, {})["피격"] = s_hit4
for _n in IDLE4:
    SPECIAL.setdefault(_n, {})["평상"] = s_idle4
# 작업판의 요청 설명 · 쓰러짐 줄 (SPECIAL과 함께 고친다)
SPECIAL_WHAT = {"헌제": {"B": "<b>피격 다음 3칸</b> — 피격 → 새 3칸, 마지막은 <b>뒤의 의자에 털썩 앉음</b>",
                         "D": "<b>공격 3칸</b> — 평상 → 새 3칸, 내시가 튀어나와 몸통 박치기 · <b>셋째 칸이 공격 자세를 대신한다</b>"}}
SPECIAL_WHAT.update({n: {**({"B": "<b>피격 4칸(전용)</b> — <b>첫 칸이 피격 자세를 대신한다</b> → 쓰러짐 3칸 · 공격 자세와 같은 쪽"} if n in HIT4 else {}), "D": "<b>공격 3칸(전용)</b> — 평상 → 새 3칸 · <b>셋째 칸이 공격 자세를 대신한다</b> · 검기는 칸 안에 짧게"
                         + (" · 활은 등에" if n == "요화" else "")} for n in ATK3})
SPECIAL_WHAT.update({n: {**SPECIAL_WHAT.get(n, {}), "B": "<b>피격 4칸(전용)</b> — <b>첫 칸이 피격 자세를 대신한다</b> → 쓰러짐 3칸 · 공격 자세와 같은 쪽"} for n in HIT4})
SPECIAL_WHAT.update({n: {**SPECIAL_WHAT.get(n, {}), "A": "<b>평상 4칸(전용)</b> — <b>첫 칸이 평상 자세를 대신한다</b> → 몸짓 3칸"} for n in IDLE4})
SPECIAL_FALL = {"헌제": "의자에 털썩 앉음(전용)"}

# 요청 = 생성 한 번. 장수 하나 = 새 대화 하나에서 A → E.
# 그림: A에 다섯 자세 띠 전체, C · D · E에 그 동작의 자세만 크게 한 장 더(11-16 가후 — 이동 · 공격을 한 장에 묶었더니
# 이동 줄이 평상 · 이동 자세를 베꼈고 공격 칸에 피격 표정이 섞였다. 띠가 대화 앞쪽에 멀어지면 자세 번호를 헷갈린다).
REQUESTS = [
    ("A", "평상동작", "평상", "sheet"),
    ("B", "쓰러짐", "피격", None),
    ("C", "걸음", "이동", "walk"),
    ("D", "공격동작", "공격", "attack"),
    ("E", "마법", "마법", "magic"),
]
IMG_EN = {
    "walk": "pose 2 (walk), enlarged",
    "attack": "pose 1 (idle, left) and pose 3 (attack, right) side by side",
    "magic": "pose 4 (spell casting), enlarged",
}
IMG_KO = {"sheet": "다섯 자세 띠", "walk": "이동 자세", "attack": "평상 · 공격 자세", "magic": "마법 자세"}


def request_text(o, row, part: str, img: str | None) -> str:
    n, body = SPECIAL.get(o["name"], {}).get(part, SECTIONS[part])(o, row)
    rows, cols = (2, 2) if part == "마법" else (1, n)
    if img == "sheet":
        head = f"Attached image: the reference sheet — {POSES}.\n\n"
    else:
        head = f"Same character and the same reference sheet as before in this conversation — {POSES}. "
        head += (f"Newly attached image: {IMG_EN[img]}.\n\n" if img else
                 "(If the sheet is not in this conversation, it is attached again.)\n\n")
    head += ("IMPORTANT: the background must be solid pure BLACK (#000000) — never white, never grey, never "
             "transparent.\n\n")
    return (f"{head}{style(o, row)}\n\n{NEW_ONLY}\n\n{body}\n\n{FACING}\n\n{grid(rows, cols)}\n\n{bg_text()}")

# ───────────────────────────── 참고 그림 ─────────────────────────────

CELL = 240      # actions-hd 한 칸
CROPS = {"walk": (1,), "attack": (0, 2), "magic": (3,)}


def on_black(img: Image.Image) -> Image.Image:
    bg = Image.new("RGBA", img.size, (0, 0, 0, 255))
    bg.alpha_composite(img)
    out = bg.convert("RGB")
    return out.resize((out.width * REF_SCALE, out.height * REF_SCALE), Image.LANCZOS)


# 참고 그림의 픽셀을 또렷한 네모로 다시 세우는 장수 — 참고 그림이 흐릿해 Gemini가 픽셀 아트로 안 읽는다(위연, 기획자 12-29)
CRISP_REF = {"위연": 4}   # 이름 → 픽셀 한 칸의 크기(px, 참고 그림 기준)


def crisp(im: Image.Image, k: int) -> Image.Image:
    """흐릿한 픽셀 그림을 k px 네모 칸으로 — 칸마다 평균색, 가장 가까운 이웃으로 키운다(색 수는 안 줄인다 — 줄이면 마법 효과의 색이 빠졌다)"""
    rgb = im.convert("RGB")
    small = rgb.resize((rgb.width // k, rgb.height // k), Image.BOX)
    return small.resize((small.width * k, small.height * k), Image.NEAREST)


def ref_images(oid: str, hd: Path = HD) -> dict[str, Image.Image]:
    sheet = Image.open(hd / f"{oid}.webp").convert("RGBA")
    out = {"sheet": on_black(sheet)}
    for k, cells in CROPS.items():
        strip = Image.new("RGBA", (CELL * len(cells), CELL))
        for j, c in enumerate(cells):
            strip.paste(sheet.crop((c * CELL, 0, (c + 1) * CELL, CELL)), (j * CELL, 0))
        out[k] = on_black(strip)
    return out

# ───────────────────────────── 동작을 베끼는 판(세 왕국 전쟁부터) ─────────────────────────────
# 지난 갈래에서 확정한 꼬마 애니(18칸, 손질까지 끝난 것)를 동작의 본으로 붙이고, 새 옷의 자세 한 칸과 함께 「이 칸들을 이 옷으로
# 다시 그려라」고 한다(기획자 12-31). 사이 칸을 새로 짓게 하던 판(위)은 칸마다 방향 · 순서 · 크기가 흔들려 한국 삼국에서 손질이
# 128명 중 절반 넘게 들었다 — 이미 맞춰 둔 칸을 베끼면 그 손질을 다시 안 한다. 요청 다섯이 모두 그 동작의 칸을 통째로 받는다
# (`(전용)` — build_anim_frames.py의 `SPECIAL_GRID`, 마법은 원래 넷이다). 갈래의 `motion_from`(build_skin_prompts.py의 SKINS)이 켠다.
# (요청, 동작, 저장 꼬리, 새 옷 시트의 자세 칸, 본으로 붙일 애니 칸, 받을 격자)
MOTION_REQS = [
    ("A", "평상", "평상(전용)", 0, (0, 1, 2, 3), (1, 4)),
    ("B", "피격", "피격(전용)", 4, (14, 15, 16, 17), (1, 4)),
    ("C", "이동", "이동(전용)", 1, (4, 5, 6), (1, 3)),
    ("D", "공격", "공격(전용)", 2, (7, 8, 9), (1, 3)),
    ("E", "마법", "마법", 3, (10, 11, 12, 13), (2, 2)),
]
MOTION_EN = {"평상": "idle (played when it becomes this character's turn)", "피격": "getting hit and going down",
             "이동": "walking cycle", "공격": "attack", "마법": "spell-casting loop"}
MOTION_KO = {"평상": "평상 4칸", "피격": "피격 4칸", "이동": "이동 3칸", "공격": "공격 3칸", "마법": "마법 4칸(2×2)"}
ANIM_CELL = (408, 360)
ANIM_ORIGIN = (84, 120)   # 액션 시트 칸(240)이 애니 칸 안에 놓이는 자리 — 새 옷 자세를 애니 칸과 같은 크기로 보인다
MOTION_GAP = 20   # 칸 사이 · 둘레 틈(애니 칸 px) — 칸은 사람 · 무기 · 효과가 든 자리만 남긴다(01-01 기획자: 틈이 넓으면 사람이 작아지거나 그림이 커진다)
MOTION_PAD = 6    # 잘라 낸 상자 둘레에 남기는 여백(애니 칸 px)


def motion_sheet(oid: str, src_skin: str) -> Image.Image:
    """본으로 쓸 18칸 — 지난 갈래의 확정 애니, 없는 장수(그 해 명단의 C · D)는 지금 꼬마 애니"""
    from build_skin_prompts import SKIN_IDS
    folder = {v: k for k, v in SKIN_IDS.items()}[src_skin]
    p = ROOT / "assets" / "Skins" / folder / "구움" / "anims-hd" / f"{oid}@{src_skin}.webp"
    return Image.open(p if p.is_file() else ROOT / "packages" / "client" / "public" / "anims-hd" / f"{oid}.webp").convert("RGBA")


def _box(im: Image.Image) -> tuple[int, int, int, int] | None:
    return im.getchannel("A").point(lambda v: 255 if v > 8 else 0).getbbox()


def motion_ref(outfit: Image.Image, anim: Image.Image, pose: int, cells, shape) -> Image.Image:
    """위 줄 = 새 옷의 그 자세 · 아래 = 본으로 베낄 칸들(받을 격자 꼴 그대로), 검정 바탕 2배.
    칸을 통째로(408 × 360) 두면 사람 둘레가 비어 그림이 커진다(01-01 기획자) — 아래 칸들은 **다 함께 잰 한 상자**로 잘라
    칸 폭 · 칸 안의 자리가 서로 같게 둔다(「같은 자리에 그려라」가 그대로 선다). 위 사람은 제 상자로 자르고 아래 칸과 같은 배율이다."""
    cw, ch = ANIM_CELL
    rows, cols = shape
    frames = [anim.crop((c * cw, 0, (c + 1) * cw, ch)) for c in cells]
    boxes = [b for b in map(_box, frames) if b]
    p = MOTION_PAD
    x0, y0 = max(0, min(b[0] for b in boxes) - p), max(0, min(b[1] for b in boxes) - p)
    x1, y1 = min(cw, max(b[2] for b in boxes) + p), min(ch, max(b[3] for b in boxes) + p)
    frames = [f.crop((x0, y0, x1, y1)) for f in frames]
    top = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
    top.alpha_composite(outfit.crop((pose * CELL, 0, (pose + 1) * CELL, CELL)), ANIM_ORIGIN)
    tb = _box(top) or (0, 0, cw, ch)
    top = top.crop((max(0, tb[0] - p), max(0, tb[1] - p), min(cw, tb[2] + p), min(ch, tb[3] + p)))
    fw, fh = x1 - x0, y1 - y0
    g = MOTION_GAP
    w = max(fw * cols + g * (cols - 1), top.width) + g * 2
    h = g + top.height + g + fh * rows + g * (rows - 1) + g
    out = Image.new("RGBA", (w, h), (0, 0, 0, 255))
    out.alpha_composite(top, ((w - top.width) // 2, g))
    left = (w - (fw * cols + g * (cols - 1))) // 2
    for i, f in enumerate(frames):
        r, k = divmod(i, cols)
        out.alpha_composite(f, (left + k * (fw + g), g + top.height + g + r * (fh + g)))
    out = out.convert("RGB")
    return out.resize((out.width * REF_SCALE, out.height * REF_SCALE), Image.LANCZOS)


# 갈래 × 장수 × 동작마다 효과의 모양을 바꾸는 한 문장 — 그대로 베끼면 Gemini가 남의 작품으로 보고 거절하는 판
# (01-02 노숙 마법: 세 왕국의 붉은 망토 + 빛나는 룬 문자 원 + 두 손가락 손짓이 닥터 스트레인지처럼 보여 「third-party content」로 다섯 번 거절)
MOTION_FIX = {
    "britain": {
        ("노숙", "마법"): ("Effect change for this row only: do NOT draw the glowing ring of runes or any circle, mandala, sigil or "
                          "symbol. Instead, around the raised hand, draw a loose swirl of small teal-green sparkles and a few drifting "
                          "leaves, in the same place and size as the ring below. The raised hand is an open palm, not two fingers."),
    },
}


def motion_text(o: dict, row: dict, part: str, n: int, shape, bg: tuple) -> str:
    rows, cols = shape
    where = "the row below it" if rows == 1 else f"the {rows} × {cols} grid below it"
    holds = row["holds"]
    gear = "" if holds.startswith("nothing") else f" Key props: {holds}."
    if part == "공격" and row.get("swap"):   # 갈래가 든 것을 바꾼 장수(SKINS의 anim_props) — 본 칸의 옛 동작 대신
        gear += " " + row["swap"]
    lock = f" {STYLE_LOCK[o['name']]}" if o["name"] in STYLE_LOCK else ""
    fix = row.get("fix", {}).get(part)
    return (
        f"Attached image — TOP (one figure): {o['nameI18n']['en']} as they look NOW, in the new outfit. It is the only "
        "source of how the character looks: face, hairstyle, headwear, outfit, colors, weapon and held items." + gear + "\n"
        f"BELOW ({where}): {n} frames of this character's finished {MOTION_EN[part]} animation, still drawn in LAST "
        "season's costume. They are the only source of the motion.\n\n"
        f"IMPORTANT: the background must be solid {bg[0]} ({bg[1]}) — never any other colour, never transparent.\n\n"
        f"Redraw those {n} frames one by one with the TOP character. In every frame copy the frame below exactly: the "
        "same pose, body angle, facing and head direction, the same size and the same position inside the cell, the "
        "weapon in the same place, and every effect (slash trail, magic particles, summoned beast, companion figure or "
        "prop, hit spark, dust) the same" + (" — except the held item and the attack effect, which change as the Key props "
        "line above says" if part == "공격" and row.get("swap") else " — except as the Effect change below says" if fix else "") + ". Change ONLY the character's look, to match the TOP figure — none of last "
        "season's costume (its armor, helmet, cap, neck guard, fur mantle, straps, medallions or belt) may remain. "
        "Do not add the TOP figure as an extra frame, do not reorder the frames, and never mirror or flip a frame.\n\n"
        "Pixel-art chibi sprite frames: the same pixel-art rendering, the same fine pixel grid and outline thickness as "
        "the attached image, the same big-head chibi proportions. Do not enlarge the pixels or smooth them into a "
        "painterly or high-resolution look." + lock + "\n\n" + (f"{fix}\n\n" if fix else "") +
        f"{grid(rows, cols, bg[0])}\n\n{bg_text(bg)}\n\n"
        f"Background colour: make the whole background solid {bg[0]} ({bg[1]}) — it is chosen to be a colour this "
        "character does not use. Do not change any of the character's own colours."
    )


# 동작을 베끼는 판의 바탕 — 장수마다 옷 · 효과에 없는 빛깔 하나(01-01 기획자: 받은 그림에서 사람을 깔끔히 떼려고 한국 삼국 때
# 손으로 「배경을 초록색으로」를 붙였다). 굽기(build_anim_frames.py)는 다섯 바탕을 다 안다. (영어, 값, 한국어, RGB)
BG_CHOICES = [("chroma green", "#00B140", "초록", (0, 177, 64)), ("magenta", "#FF00FF", "마젠타", (255, 0, 255)),
              ("pure blue", "#0000FF", "파랑", (0, 0, 255)), ("pure white", "#FFFFFF", "흰색", (255, 255, 255)),
              ("pure black", "#000000", "검정", (0, 0, 0))]
BG_LEAN = 40   # 그 바탕 쪽으로 이만큼 기운 옷 빛깔을 「바탕과 헷갈린다」로 센다 — 굽기가 바탕을 가르는 잣대와 같은 꼴
               # (마젠타는 「R · B 중 작은 쪽 − G」 — 밝은 보라 천이 마젠타 바탕에 지워졌다, 사마가 상투 12-29)


def _lean(rgb, i: int):
    r, g, b = rgb[:, 0], rgb[:, 1], rgb[:, 2]
    return [g - np.maximum(r, b), np.minimum(r, b) - g, b - np.maximum(r, g),
            rgb.min(-1) - 215 + BG_LEAN, 40 + BG_LEAN - rgb.max(-1)][i]


def pick_bg(outfit_hd: Path) -> tuple:
    """새 옷 시트(다섯 자세 · 효과까지)에서 그 바탕 쪽으로 기운 빛깔이 가장 적은 것 — 같으면 BG_CHOICES 차례.
    외곽선이 검정이라 검정은 거의 안 뽑힌다."""
    a = np.asarray(Image.open(outfit_hd).convert("RGBA"), dtype=np.int32)
    px = a[a[..., 3] > 128][:, :3]
    share = [round(float((_lean(px, i) > BG_LEAN).mean()), 3) for i in range(len(BG_CHOICES))]
    return BG_CHOICES[min(range(len(share)), key=lambda i: (share[i], i))]


def motion_data(o: dict, row: dict, bg: tuple) -> list[dict]:
    return [{"key": k, "save": f"{o['name']}_{tag}", "parts": [part], "img": f"m{k}",
             "imgLabel": f"새 옷 + {MOTION_KO[part]}", "single": [],
             "what": f"<b>{MOTION_KO[part]}(전용)</b> — 위 칸의 새 옷으로 아래 칸들을 그대로 다시 그린다 · 바탕 <b>{bg[2]}</b>",
             "text": motion_text(o, row, part, len(cells), shape, bg)}
            for k, part, tag, _, cells, shape in MOTION_REQS]


def motion_refs(oid: str, outfit_hd: Path, src_skin: str) -> dict[str, Image.Image]:
    outfit = Image.open(outfit_hd).convert("RGBA")
    anim = motion_sheet(oid, src_skin)
    # 위 칸은 언제나 새 옷의 평상 자세 — 그 동작의 자세를 올리면 헌제 공격(내시가 없다)처럼 아래 칸과 엇갈려 헷갈린다
    refs = {f"m{k}": motion_ref(outfit, anim, 0, cells, shape) for k, _, _, _, cells, shape in MOTION_REQS}
    sheet = Image.new("RGBA", outfit.size, (0, 0, 0, 255))   # 판 머리의 「지금 다섯 자세」 — 새 옷 시트(검정 바탕)
    sheet.alpha_composite(outfit)
    refs["sheet"] = sheet.convert("RGB")
    return refs

# ───────────────────────────── 쓰기 ─────────────────────────────

def stand_scale() -> dict[str, float]:
    """OfficerArt.tsx의 `STAND_SCALE` 표 — 면적이 큰 장수를 메뉴에서 줄이는 배율. 표가 없으면 빈 것."""
    if not STAND_SCALE_SRC.exists():
        return {}
    src = STAND_SCALE_SRC.read_text(encoding="utf-8")
    m = re.search(r"STAND_SCALE[^=]*=\s*\{(.*?)\};", src, re.S)
    return {k: float(v) for k, v in re.findall(r"'([a-z-]+)':\s*([0-9.]+)", m.group(1))} if m else {}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", help="이 장수 이름만 참고 그림을 다시 굽는다")
    ap.add_argument("--no-ref", action="store_true", help="참고 그림을 다시 굽지 않는다")
    ap.add_argument("--skin", metavar="갈래id", help="시즌 의상 — 구운 의상 시트로 assets/Skins/{폴더}/꼬마/에 판을 만든다")
    ap.add_argument("--motion-from", metavar="갈래id", help="(--skin) 동작을 이 갈래의 확정 애니에서 베낀다 — 없으면 갈래의 motion_from")
    ap.add_argument("--out", type=Path, help="판을 이 폴더에(시험용)")
    a = ap.parse_args()

    global OUT
    hd, tail, port = HD, "", 5180
    motion_from = None
    officers = json.loads(OFFICERS.read_text(encoding="utf-8")) + EXTRA
    if a.skin:
        from build_skin_prompts import SKIN_IDS   # 갈래 id의 정본
        folder = {v: k for k, v in SKIN_IDS.items()}.get(a.skin)
        if folder is None:
            print(f"모르는 갈래 id: {a.skin} · 있는 것: {', '.join(SKIN_IDS.values())}", file=sys.stderr)
            return 1
        skin = ROOT / "assets" / "Skins" / folder
        hd, tail, port, OUT = skin / "구움" / "actions-hd", "@" + a.skin, 5182, skin / "꼬마"
        from build_skin_prompts import SKINS
        motion_from = a.motion_from or SKINS[folder].get("motion_from")
    if a.out:
        OUT = a.out
    scale = stand_scale()
    with TABLE.open(encoding="utf-8", newline="") as f:
        rd = csv.reader(f, delimiter="\t")
        next(rd)
        table = {r[0]: {"holds": r[1], "idle_ko": r[2], "idle_en": r[3], "holds_ko": r[4] if len(r) > 4 else r[1]} for r in rd if r}
    missing = [o["name"] for o in officers if o["name"] not in table]
    extra = sorted(set(table) - {o["name"] for o in officers})
    if missing or extra:
        print(f"표와 장수 명단이 어긋난다 — 표에 없음 {missing} · 명단에 없음 {extra}", file=sys.stderr)
        return 1
    if a.skin:   # 표는 전원으로 맞춰 본 뒤, 구운 의상 시트가 있는 장수만 남긴다(도적은 의상이 없다)
        officers = [o for o in officers if o["id"] not in {e["id"] for e in EXTRA}
                    and (hd / f"{o['id']}{tail}.webp").is_file()]
        if not officers:
            print(f"구운 의상 시트가 없다 · 먼저 python tools/build_action_sheets.py --skin {a.skin} ({hd})", file=sys.stderr)
            return 1

    (OUT / "ref").mkdir(parents=True, exist_ok=True)
    (OUT / "raw").mkdir(parents=True, exist_ok=True)
    n = 0
    data = []
    for o in officers:
        row = table[o["name"]]
        if a.skin and o["name"] in SKINS[folder].get("anim_props", {}):   # 그 갈래에서 든 것을 바꿨다(세 왕국 01-01)
            ko, en, swap = SKINS[folder]["anim_props"][o["name"]]
            row = {**row, "holds": en, "holds_ko": ko, "swap": swap}
        if a.skin and (fx := {k[1]: v for k, v in MOTION_FIX.get(a.skin, {}).items() if k[0] == o["name"]}):
            row = {**row, "fix": fx}
        bg = pick_bg(hd / f"{o['id']}{tail}.webp") if motion_from else None
        reqs = motion_data(o, row, bg) if motion_from else [{"key": k, "save": f"{o['name']}_{'공격(전용)' if k == 'D' and o['name'] in ATK3 else '피격(전용)' if k == 'B' and o['name'] in HIT4 else '평상(전용)' if k == 'A' and o['name'] in IDLE4 else tag}",
                 "parts": [part], "img": img,
                 "imgLabel": IMG_KO.get(img or ""), "text": request_text(o, row, part, img), "single": [],
                 **({"what": w} if (w := SPECIAL_WHAT.get(o["name"], {}).get(k)) else {})}
                for k, tag, part, img in REQUESTS]
        data.append({"name": o["name"], "en": o["nameI18n"]["en"], "grade": o["grade"], "scale": scale.get(o["id"]),
                     "idle": row["idle_ko"], "holdsKo": row["holds_ko"],
                     "fall": SPECIAL_FALL.get(o["name"], FALL_KO[fall_kind(o["grade"])]), "req": reqs,
                     **({"bgKo": bg[2]} if bg else {}),
                     **({"todo": REDO[o["name"]]} if o["name"] in REDO else {})})
        if a.no_ref or (a.only and o["name"] != a.only):
            continue
        refs = (motion_refs(o["id"], hd / f"{o['id']}{tail}.webp", motion_from) if motion_from
                else ref_images(o["id"] + tail, hd))
        for k, im in refs.items():
            if o["name"] in CRISP_REF:
                im = crisp(im, CRISP_REF[o["name"]])
            im.save(OUT / "ref" / (f"{o['name']}.png" if k == "sheet" else f"{o['name']}_{k}.png"))
        n += 1
    (OUT / "README.md").write_text(README, encoding="utf-8")
    page = PAGE.read_text(encoding="utf-8").replace(
        "/*DATA*/null", json.dumps(data, ensure_ascii=False).replace("</", "<\\/"))
    (OUT / "index.html").write_text(page, encoding="utf-8")
    # 더블클릭으로 작업판을 띄우는 단추(그림 복사는 http에서만 된다 — tools/serve_anim_page.py)
    if a.skin:
        # 한글 폴더 이름을 bat에 적지 않는다 — UTF-8 명령 창에서 깨진다(build_skin_prompts.py와 같은 까닭)
        (OUT / "열기.bat").write_bytes(f"@echo off\r\ncd /d \"%~dp0..\\..\\..\\..\"\r\npython tools\\serve_anim_page.py --dir \"%~dp0.\" --port {port}\r\npause\r\n"
                                     .encode("ascii"))
    else:
        (OUT / "열기.bat").write_bytes("@echo off\r\ncd /d %~dp0..\\..\r\npython tools\\serve_anim_page.py\r\npause\r\n".encode())
    print(f"참고 그림 {n}장 · 프롬프트 {len(data)}명 × {len(REQUESTS)}요청 → {OUT}")
    return 0


README = """# 꼬마 장수 애니메이션 원본 (Gemini 생성) — 2판

`python tools/build_anim_prompts.py`가 만든 폴더다. 작업판: `열기.bat` 더블클릭(또는 `npm run anim:page`).

장수 하나 = **Gemini 새 대화 하나 · 요청 다섯**:

| 요청 | 붙이는 그림 | 칸 | 저장(raw/) |
|---|---|---|---|
| A | `ref/{이름}.png`(다섯 자세 띠) | 평상 중간 3칸(평상 자체는 안 그린다) | `{이름}_평상동작` |
| B | 없음(글만) | 피격 다음 3칸(피격 자체는 안 그린다, 마지막 = 쓰러짐) | `{이름}_쓰러짐` |
| C | `ref/{이름}_walk.png` | 이동 2칸 | `{이름}_걸음` |
| D | `ref/{이름}_attack.png`(평상 · 공격) | 공격 2칸 | `{이름}_공격동작` |
| E | `ref/{이름}_magic.png` | 마법 4칸(2×2) | `{이름}_마법` |

이미 있는 자세(평상 · 이동 · 공격 · 피격)는 그리게 하지 않는다 — 잘라 쓸 때 지금 띠의 칸을 앞뒤에 붙인다:
평상 = 평상 · 새1 · 새2 · 새3 · 평상 / 이동 = 이동 · 새1 · 새2 · 새1 / 공격 = 평상 · 새1 · 새2 · 공격 /
피격 = 피격 · 새1 · 새2 · 새3(쓰러짐) / 마법 = 새 4칸 반복.

쓰러짐: S · A급 무릎 꿇음 · B · C · D급 넘어짐 · E급(헌제) 허리 굽힘. 배경은 순검정(#000000).
raw/는 다시 돌려도 건드리지 않는다. 1판의 동작별 폴더(1_평상 … 5_피격)는 더 안 쓴다.
"""

if __name__ == "__main__":
    sys.exit(main())
