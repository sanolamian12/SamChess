#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""꼬마 애니메이션 다시 받기 작업판 — 2026-11-30 검토 피드백(`Design/꼬마애니메이션_검토.md`)에서 Gemini로 새로 받을 것만 장수별로.

    python tools/build_anim_rework.py        → assets/CharsAnim/rework.html · ref2/
    작업판: npm run anim:page 로 띄운 뒤 http://127.0.0.1:5180/rework.html

첫 작업판(`build_anim_prompts.py` → `index.html`)과 같은 꼴이다 — 그림 복사 · 프롬프트 복사 · 저장 이름 · 완료 표시 · 받은 결과 보기.
다른 점:
- 참고 그림은 **구운 시트**(`anims-hd`, 2026-11-29에 이동 · 공격 · 피격을 전원 오른쪽으로 맞춘 것)의 칸에서 자른다(`ref2/`).
  액션 시트(`ref/`)는 장수마다 보는 쪽이 달라 「오른쪽」 지시와 부딪힌다.
- 공격 세 장은 **셋째 장이 공격 자세(9칸)를 대신한다**(헌제와 같은 길 — `build_anim_frames.py`의 `GRID_FOR`).
  무기 갈래(주먹 · 창 · 도검 · 두루마리 · 부채 · 지팡이 · 활)는 `tools/anim_idle.tsv`의 든 것에서 고르고, 작업판에서 바꿀 수 있다.
- 이동 세 장은 4 · 5 · 6칸을 모두 대신한다. 칸 하나만 다시 받는 것은 `{이름}_칸{n}`으로 저장한다.
받은 그림은 `assets/CharsAnim/원본/`에 둔다 — 굽기가 새 꼴(공격 셋 · 이동 셋 · 칸 하나)을 읽게 고치는 것은 그림이 모인 뒤에 한다.
"""

from __future__ import annotations

import csv
import json
import re
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_anim_prompts import BG, FALL, FALL_HEIGHT, FALL_MID, fall_kind, grid, style  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
OFFICERS = ROOT / "packages" / "data" / "generated" / "officers.json"
TABLE = ROOT / "tools" / "anim_idle.tsv"
SHEETS = ROOT / "packages" / "client" / "public" / "anims-hd"
OUT = ROOT / "assets" / "CharsAnim"
PAGE = ROOT / "tools" / "anim_rework_page.html"
CW, CH = 408, 360
REF_SCALE = 2

# ───────────────────────────── 피드백 (Design/꼬마애니메이션_검토.md의 A 묶음) ─────────────────────────────

ATTACK3 = """고패 공손월 곽가 곽도 곽사 곽적 관평 괴월 국의 마충 만총 모개 문빙 문추 미방 미축 민순 방덕 방통 번궁 봉기 비관 사마가 서영 서황 설종
손견 손관 손환 송비 송충 송헌 순상 신명 악진 악취 안량 양앙 양임 양현 양회 엄강 엄안 엄준 여건 여광 여몽 여포 염포 오란 오반 왕찬 왕철 왕충
왕해 요화 우금 우번 원소 위속 유기 유장 유종 유현 이각 이규 이이 이적 이전 이풍 이회 장기 장막 장무 장비 장소 장송 장수 장완 장위 장윤 장합
장흠 저수 전풍 제갈근 제갈량 조범 조비 조성 조순 조잠 조조 조진 조홍 조휴 주강 주비 주연 주유 주태 진기 진등 진무 진식 진응 진진 차주 채모
채중 초촉 축융 태사자 포륭 하후걸 하후덕 하후돈 하후은 학맹 학소 한맹 한영 한호 허유 허저 형도영 호진 황개 황충 후성 마연 유비 장획 마속""".split()
WALK3 = "관우 고창 맹숙 미축 방통 동량 동소".split()
WALK2 = "유비 이회 전풍 제갈근 제갈량 조루 조조 조홍 주태 진궁 진림 진손 한영 한현 한호 형도영 장윤 마속".split()
REDO = {"마속": ["평상", "피격"]}            # 동작 통째로 (공격 · 이동은 위 목록에 함께 넣었다)
CELLS = {("마등", 7), ("맹숙", 8), ("기령", 9), ("유현", 0), ("황개", 14)}

# 기획자가 준 까닭 — 작업판 머리에 보인다
WHY: dict[str, list[str]] = {}
def why(names, text):
    for n in (names.split() if isinstance(names, str) else names):
        WHY.setdefault(n, []).append(text)
why(ATTACK3[:-4], "공격: 둘째 · 셋째 장이 거의 같다 → 연속 세 장으로")
why("마연", "공격: 세 장 전부 쌍칼을 휘두르는 모션으로")
why("유비", "공격: 쌍검을 둘 다 쓰는 모션으로")
why("장획", "공격: 쌍검을 교차로 휘두르는 모션으로")
why("마속", "마법을 뺀 전부(평상 · 이동 · 공격 · 피격)에 훼손이 보인다 → 새로")
why("관우 고창 맹숙 미축 방통", "이동: 두 장이 거의 같다 → 연속 세 장으로")
why("관우 동량 동소", "이동: 셋 다 비슷하다 → 새로")
why(WALK2[:16], "이동: 걸음 두 장(5 · 6칸)을 새로")
why("장윤", "이동: 걸음 사이 얼굴 크기가 출렁인다 → 얼굴 크기 고정, 키 높이만 칸마다 다르게")
why("마등", "공격: 첫 장(7)이 셋째(9)와 같다 → 첫 장만 새로")
why("맹숙", "공격: 둘째 장(8)을 타자가 직구를 맞추듯 도끼날이 앞에 있는 그림으로")
why("기령", "공격: 마지막 장(9)이 잘렸다 → 새로")
why("유현", "평상 0칸만 머리가 너무 크다 → 다른 칸에 맞춰 새로")
why("황개", "피격 14칸에 창날이 양쪽에 있다 → 한쪽만 있는 그림으로")

# ───────────────────────────── 공격 세 장 — 무기 갈래 ─────────────────────────────

CATS = {   # 갈래 → (한국어, 세 장)
    "fist": ("주먹", (
        "HANDS UP — a boxer's guard: both fists raised in front of the face, elbows in, weight on the back foot",
        "LEFT HOOK — the LEFT fist swings in a wide horizontal arc toward the enemy on the right, the shoulders "
        "twisting into the punch, a short motion-blur arc behind the fist",
        "RIGHT HOOK landing — the RIGHT fist fully extended toward the right at head height, the whole body rotated "
        "forward into the blow, a motion-blur arc behind the fist")),
    "spear": ("창", (
        "READY — the polearm held firmly in both hands, the blade pointing to the right, the body coiled back, "
        "weight on the back foot",
        "THRUST — the polearm driven straight forward to the right at full reach, the front foot stepping in, a "
        "straight motion streak behind the blade",
        "SIDE SWEEP — the polearm swung sideways in a wide horizontal arc across the front at chest height, the body "
        "twisted into the swing, a wide motion-blur arc along the blade's path")),
    "blade": ("도검 · 도끼", (
        "READY — the weapon raised high above and behind the head in a firm grip, the body leaning back, ready to "
        "strike",
        "VERTICAL CUT — the weapon swung straight down from top to bottom in front of the body toward the enemy on "
        "the right, the weapon now low, a vertical motion-blur arc",
        "HORIZONTAL CUT — the weapon swung sideways in a wide horizontal arc at chest height toward the right, the "
        "body twisted into the swing, a horizontal motion-blur arc")),
    "scroll": ("두루마리", (
        "BATTER'S STANCE — the rolled-up scroll (or document) gripped with BOTH hands and held up over the back "
        "shoulder like a baseball batter waiting for the pitch",
        "HORIZONTAL SWING — swinging the rolled scroll with both hands in a level horizontal arc toward the right, "
        "like a bat, a horizontal motion-blur arc",
        "OVERHEAD SMACK — bringing the rolled scroll down vertically as if smacking the enemy on the head, the "
        "scroll now low in front toward the right, a vertical motion-blur arc")),
    "fan": ("부채", (
        "the fan RAISED HIGH in one hand above the head, the body drawing back",
        "MID-SWING — the arm sweeping the fan forward and down, halfway through the swing, a motion-blur arc",
        "FULL SWING — the arm fully extended forward to the right at the end of the swing, and a GUST OF WIND "
        "(a few white curved wind streaks) blowing out in front of the fan toward the right")),
    "staff": ("지팡이", (
        "READY — the staff held in both hands, angled forward, the body coiled back",
        "THRUST — the staff jabbed straight forward to the right at full reach, a straight motion streak",
        "OVERHEAD STRIKE — the staff brought down from high above to low in front toward the right, a vertical "
        "motion-blur arc")),
    "bow": ("활", (
        "DRAWING AN ARROW — the bow in the front hand, the other hand pulling one arrow out of the quiver on the back",
        "NOCKING — the bow raised and pointing to the right, the arrow set on the string, starting to draw",
        "JUST RELEASED — the drawing hand snapped back past the ear and opening, the bowstring still vibrating, the "
        "arrow just leaving toward the right with a short motion streak")),
}
SPECIAL_ATTACK = {
    "마연": ("쌍칼(전용)", (
        "READY — a pair of matching blades, one in EACH hand, crossed in front of the chest, the body crouched",
        "FIRST SLASH — the front-hand blade slashes diagonally down toward the right while the other blade is "
        "pulled back, a motion-blur arc",
        "SECOND SLASH — the other blade sweeps horizontally toward the right, both arms now spread, both blades "
        "visible, a wide motion-blur arc"), "the character wields TWIN BLADES (two matching swords, one in each hand)"),
    "유비": ("쌍검(전용)", (
        "READY — the twin swords raised, one in EACH hand, both blades pointing toward the right",
        "LEFT SWORD — the left-hand sword slashes down toward the right while the right-hand sword is held high",
        "RIGHT SWORD — the right-hand sword sweeps horizontally toward the right while the left-hand sword guards, "
        "BOTH swords clearly in use"), "the character wields TWIN SWORDS, one in each hand, and uses both"),
    "장획": ("쌍검 교차(전용)", (
        "READY — the twin hook swords crossed in an X in front of the chest",
        "ONE BLADE — one sword slashes diagonally from upper left to lower right, the other drawn back",
        "THE OTHER BLADE — the other sword slashes along the OPPOSITE diagonal, so the two strokes together form "
        "an X toward the right, motion-blur arcs"), "the character wields TWIN HOOK SWORDS, one in each hand"),
}


# 표(든 것)는 빈손인데 지금 공격 그림에는 칼이 있는 장수 — 그림을 따른다(2026-11-30 눈 확인)
CAT_FIX = {"송충": "blade", "진진": "blade", "채중": "blade", "한영": "blade"}


def weapon_cat(holds: str, name: str = "") -> str:
    if name in CAT_FIX:
        return CAT_FIX[name]
    h = holds.lower()
    if re.search(r"scroll|document|bamboo|account book|abacus", h):
        return "scroll"
    if re.search(r"\bfan\b|whisk", h):
        return "fan"
    if re.search(r"spear|halberd|glaive|trident|guandao|\bji\b", h):
        return "spear"
    if re.search(r"sword|axe|sabre|broadsword|club|hammer|weapon|whip", h):
        return "blade"
    if re.search(r"\bbow\b", h):
        return "bow"
    if "staff" in h:
        return "staff"
    return "fist"


RIGHT = ("Facing: in EVERY frame the character faces RIGHT — face, chest and feet turned toward the right side of "
         "the image; the enemy is off-frame on the right. Never mirror or flip the character, never turn around "
         "between frames.")
HEAD = ("IMPORTANT: the background must be solid pure BLACK (#000000) — never white, never grey, never transparent.")


def text(o, row, img_label, body, rows, cols, extra=""):
    return (f"Attached image: {img_label} of this character, cut from its finished animation sheet (black "
            f"background).\n\n{HEAD}\n\n{style(o, row)}{(' ' + extra) if extra else ''}\n\n{body}\n\n{RIGHT}\n\n"
            f"{grid(rows, cols)}\n\n{BG}")


def attack3(o, row, cat):
    if o["name"] in SPECIAL_ATTACK:
        _, (a, b, c), extra = SPECIAL_ATTACK[o["name"]]
    else:
        _, (a, b, c) = CATS[cat]
        extra = ""
    body = (
        "ATTACK (3 frames, one continuous motion) — these 3 frames REPLACE the old attack pose shown on the right of "
        "the attached image (it is there only to show the weapon and grip; do not copy it). The game plays idle → "
        "frame 1 → frame 2 → frame 3, and frame 3 is held the longest, so make it the strongest, most readable pose. "
        f"Frame 1: {a}. Frame 2: {b}. Frame 3 (final attack pose): {c}. "
        "The three frames must be clearly different from each other — big, exaggerated game-animation movement, "
        "readable at a small sprite size. The weapon stays the same object in the same hand(s) through all 3 frames, "
        "and both arms keep natural shapes (one elbow each, no extra or missing hands). The whole weapon and every "
        "motion effect stay inside the frame's own cell with a margin. Fierce, focused expression; no hit sparks, "
        "no pained face.")
    return text(o, row, "the idle pose (left) and the OLD attack pose (right)", body, 1, 3, extra)


def walk3(o, row):
    body = (
        "WALK CYCLE (3 frames) — these REPLACE the old walk poses; the game loops frame 1 → 2 → 3 → 2 → 1 … A strict "
        "SIDE VIEW walking toward the right, walking in place (not travelling). "
        "Frame 1: CONTACT — the RIGHT leg stepped forward, heel down, the other leg behind, arms swinging opposite "
        "to the legs. Frame 2: PASSING — the standing leg straight under the body, the other leg lifted and passing "
        "it, the body at its highest point. Frame 3: CONTACT with the OTHER foot — the LEFT leg now forward and the "
        "arm swing reversed. The legs and arms must be clearly different in all three frames — never three similar "
        "poses. The head is the SAME size in every frame; only the body bobs up and down a little. The weapon or "
        "held item is carried the same way in all three frames.")
    return text(o, row, "the idle pose (left) and the OLD walk pose (right)", body, 1, 3)


def walk2(o, row):
    body = (
        "WALK (2 frames) — the attached image is the walk pose: a SIDE VIEW of one step toward the right. These 2 "
        "new frames complete its walk cycle (the game plays walk pose → frame 1 → frame 2 → frame 1 → walk pose …). "
        "Walking in place, not travelling. Do NOT redraw the attached pose. "
        "Frame 1: PASSING — the standing leg straight under the body, the other leg lifted and swinging past it, "
        "the body slightly raised. Frame 2: CONTACT with the OTHER foot forward — the leg that is behind in the "
        "attached pose is now in front, the arm swing reversed. Both frames clearly different from the attached "
        "pose and from each other. The weapon or held item is carried the same way as in the attached pose.")
    if o["name"] == "장윤":
        body += (" VERY IMPORTANT: the head (face, hat, hair) must be EXACTLY the same size in both frames and the "
                 "same size as in the attached pose — do not zoom in or out. Only the body height changes slightly "
                 "between frames (a little higher in the passing frame).")
    return text(o, row, "the walk pose", body, 1, 2)


def idle3(o, row):
    body = (
        f"IDLE FLOURISH (3 frames) — played once when it becomes this character's turn: {row['idle_en']}. The "
        "attached idle pose plays right before frame 1 and right after frame 3, so do NOT draw the idle pose itself. "
        "Frame 1: already a good way into the action. Frame 2: the peak. Frame 3: winding down, halfway back. Big, "
        "easy-to-read movement; the character stays on the spot.")
    return text(o, row, "the idle pose", body, 1, 3)


def hurt3(o, row):
    k = fall_kind(o["grade"])
    a, b = FALL_MID[k]
    body = (
        "GOING DOWN (3 frames) — what happens right AFTER the attached hit pose (do not draw it). The blow came from "
        f"the RIGHT, so the character keeps facing right and falls BACKWARD to the LEFT. Frame 1: {a}. Frame 2: {b}. "
        f"Frame 3 (final pose): the character {FALL[k]}.{FALL_HEIGHT[k]} If the character lies down, the HEAD is on "
        "the LEFT and the feet on the right.")
    return text(o, row, "the hit pose", body, 1, 3)


def single(o, row, cell):
    n = o["name"]
    if cell == 7:
        lab, body = "attack frames 2 and 3 (left to right)", (
            "ONE FRAME — the FIRST attack frame (the wind-up) that comes right before the two attached frames. The "
            "weapon pulled back, the body coiled, eyes on the enemy on the right. It must look clearly different from "
            "both attached frames, especially from the last one.")
    elif cell == 8:
        lab, body = "attack frame 1 (left) and the final attack pose (right)", (
            "ONE FRAME — the MIDDLE attack frame between the two attached frames: swinging the axe like a baseball "
            "batter hitting a fastball — both hands on the handle, hips rotated, and the AXE HEAD out IN FRONT of the "
            "body at the moment of impact, level and pointing to the right. Clearly different from both attached frames.")
    elif cell == 9:
        lab, body = "the idle pose and attack frames 1 and 2 (left to right)", (
            "ONE FRAME — the FINAL attack pose that follows the attached frames: the strike landing toward the "
            "right, the strongest and most readable pose. The WHOLE weapon — shaft and every blade tip — must fit "
            "inside the image with a clear margin on all four sides; nothing may be cut off at the edge.")
    elif cell == 0:
        lab, body = "the idle animation frames (left to right)", (
            "ONE FRAME — the plain IDLE standing pose, relaxed and calm, holding the same items. The head and body "
            "must be EXACTLY the same size and proportions as in the attached frames — the head must NOT be bigger. "
            "Facing the same way as the attached frames.")
    else:   # 14
        lab, body = "the OLD hit pose (left) and the next frame (right)", (
            "ONE FRAME — redraw the HIT pose (left of the attached image): flinching from a blow that came from the "
            "right, still facing right. Keep the pose and expression, but the spear has ONLY ONE blade, at its tip — "
            "the extra blade on the other end of the shaft must be gone (the butt end is plain).")
    return text(o, row, lab, body, 1, 1)


REF_CELLS = {"attack3": (0, 9), "walk3": (0, 4), "walk2": (4,), "idle3": (0,), "hurt3": (14,),
             7: (8, 9), 8: (7, 9), 9: (0, 7, 8), 0: (1, 2, 3), 14: (14, 15)}


def ref_image(sheet: np.ndarray, cells) -> Image.Image:
    # 칸들의 몸이 든 자리(합)만 남긴다 — 408 × 360 칸은 여백이 커서 그대로 붙이면 Gemini가 꼬마를 작게 그린다
    parts = [sheet[:, c * CW:(c + 1) * CW] for c in cells]
    ys, xs = np.nonzero(np.maximum.reduce([p[..., 3] for p in parts]) > 20)
    pad = 16
    y0, y1 = max(0, ys.min() - pad), min(CH, ys.max() + pad + 1)
    x0, x1 = max(0, xs.min() - pad), min(CW, xs.max() + pad + 1)
    strip = np.concatenate([p[y0:y1, x0:x1] for p in parts], axis=1)
    im = Image.fromarray(strip, "RGBA")
    bg = Image.new("RGBA", im.size, (0, 0, 0, 255))
    bg.alpha_composite(im)
    out = bg.convert("RGB")
    return out.resize((int(out.width * REF_SCALE), int(out.height * REF_SCALE)), Image.LANCZOS)


def main() -> int:
    officers = {o["name"]: o for o in json.loads(OFFICERS.read_text(encoding="utf-8"))}
    with TABLE.open(encoding="utf-8", newline="") as f:
        rd = csv.reader(f, delimiter="\t")
        next(rd)
        table = {r[0]: {"holds": r[1], "idle_en": r[3], "holds_ko": r[4] if len(r) > 4 else r[1]} for r in rd if r}
    names = set(ATTACK3) | set(WALK3) | set(WALK2) | set(REDO) | {n for n, _ in CELLS}
    bad = sorted(n for n in names if n not in officers)
    if bad:
        print(f"명단에 없는 이름 — {bad}", file=sys.stderr)
        return 1
    (OUT / "ref2").mkdir(parents=True, exist_ok=True)
    data = []
    for name in sorted(names):
        o, row = officers[name], table[name]
        sheet = np.asarray(Image.open(SHEETS / f"{o['id']}.webp").convert("RGBA"))
        reqs = []

        def add(key, save, kind, label, what, txt, variants=None, cat=None):
            img = f"ref2/{name}_{kind}.png"
            ref_image(sheet, REF_CELLS[kind]).save(OUT / img)
            reqs.append({"key": key, "save": save, "img": img, "imgLabel": label, "what": what, "text": txt,
                         **({"variants": variants, "cat": cat} if variants else {})})

        if name in REDO and "평상" in REDO[name]:
            add("평상", f"{name}_평상", "idle3", "평상 자세", "<b>평상 3칸</b> — 평상 → 새 3칸 → 평상", idle3(o, row))
        if name in WALK3:
            add("이동", f"{name}_이동", "walk3", "평상 · 옛 이동 자세",
                "<b>이동 3칸</b> — 4 · 5 · 6칸을 모두 대신한다 (옆모습, 오른쪽으로)", walk3(o, row))
        elif name in WALK2:
            add("이동", f"{name}_이동", "walk2", "이동 자세",
                "<b>이동 2칸</b> — 이동 → 새1 → 새2 → 새1 (5 · 6칸)", walk2(o, row))
        if name in ATTACK3:
            if name in SPECIAL_ATTACK:
                lab = SPECIAL_ATTACK[name][0]
                variants, cat = {lab: attack3(o, row, None)}, lab
            else:
                cat = CATS[weapon_cat(row["holds"], name)][0]
                variants = {CATS[c][0]: attack3(o, row, c) for c in CATS}
            add("공격", f"{name}_공격", "attack3", "평상 · 옛 공격 자세",
                "<b>공격 3칸</b> — 평상 → 새 3칸, <b>셋째 칸이 공격 자세(9칸)를 대신한다</b>", variants[cat], variants, cat)
        for n, c in sorted(CELLS):
            if n == name:
                add(f"칸{c}", f"{name}_칸{c}", c, {7: "공격 2 · 3칸", 8: "공격 1칸 · 공격 자세", 9: "평상 · 공격 1 · 2칸",
                                                 0: "평상 1 · 2 · 3칸", 14: "옛 피격 · 다음 칸"}[c],
                    f"<b>{c}칸 하나</b>", single(o, row, c))
        if name in REDO and "피격" in REDO[name]:
            add("피격", f"{name}_피격", "hurt3", "피격 자세",
                "<b>피격 다음 3칸</b> — 오른쪽을 본 채 뒤(왼쪽)로, 누우면 머리가 왼쪽", hurt3(o, row))
        data.append({"name": name, "en": o["nameI18n"]["en"], "grade": o["grade"], "id": o["id"],
                     "holdsKo": row["holds_ko"], "why": WHY.get(name, []), "req": reqs})
    page = PAGE.read_text(encoding="utf-8").replace(
        "/*DATA*/null", json.dumps(data, ensure_ascii=False).replace("</", "<\\/"))
    (OUT / "rework.html").write_text(page, encoding="utf-8")
    n = sum(len(o["req"]) for o in data)
    print(f"장수 {len(data)}명 · 요청 {n}개 → {OUT / 'rework.html'}  (http://127.0.0.1:5180/rework.html)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
