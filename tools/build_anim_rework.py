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
채중 초촉 축융 태사자 포륭 하후걸 하후덕 하후돈 하후은 학맹 학소 한맹 한영 한호 허유 허저 형도영 호진 황개 황충 후성 마연 유비 장획 손권 관우 마등""".split()
WALK3 = "관우 고창 맹숙 미축 방통 동량 동소 제갈량 유비".split()
WALK2 = "이회 전풍 제갈근 조루 조조 조홍 주태 진궁 진림 진손 한영 한현 한호 형도영 장윤".split()
REDO: dict[str, list[str]] = {}            # 동작 통째로 (마속은 아래 FULL로 옮겼다)
CELLS = {("맹숙", 8), ("기령", 9), ("유현", 0), ("황개", 14), ("관평", 14)}

# ── 2차(2026-12-01, 새 그림을 구운 뒤 — 검토 문서 G). 작업판은 2차만 보인다. 굽기는 1차 + 2차를 함께 읽는다
R2_ATTACK3 = ("고람 고순 곽준 동량 두습 마량 마초 법정 사마사 사마소 사마의 서상 손건 악진 오조 조성 조운 진림 "
              "화웅").split()
R2_WALK3 = "감녕 곽적 관우 관흥 장송 장윤 조조".split()
R2_HURT4 = ["동탁"]
R2_MAGIC4 = ["법정"]          # 원본부터 허리 아래가 잘려 발이 없다
R2_CELLS = {("황권", 14)}     # 액션 시트 칸부터 다리 한쪽이 상했다
# 마속 — 초록 옷 · 검은 머리가 배경 지우기에 상해(머리 테두리 · 마법 칸에 구멍) 색을 바꿔 다시 그린다. 평상을 먼저 받고
# 그 평상을 참고로 나머지 넷(FULL)을 받는다
R2_REDESIGN = {"마속"}
# 굽기가 이 시각 뒤에 놓인 그림만 2차 꼴(공격 셋 · 이동 셋 · 피격 넷)로 자른다 — 그 전 그림은 옛 꼴(공격 둘 · 이동 둘 · 피격 셋)이다
R2_SINCE = 1796119246
R2_NAMES = set(R2_ATTACK3) | set(R2_WALK3) | set(R2_HURT4) | R2_REDESIGN | set(R2_MAGIC4) | {n for n, _ in R2_CELLS}

# ── 3차(2026-12-02, 검토 문서 I). 작업판은 3차만 보인다. 받기 전(`R3_SINCE`보다 옛 파일)은 옛 꼴로 자른다
R3_ATTACK3 = ["동소", "오의"]   # 오의: 공격 자세(9칸) 칼끝이 액션 시트 240² 칸에서 양쪽 다 잘려 있다
R3_WALK3 = ["채중"]
R3_SINCE = 1796171608
R3_NAMES = set(R3_ATTACK3) | set(R3_WALK3)

# ── 4차(2026-12-11, 검토 문서 K). 작업판은 4차만 보인다. 평상은 옛 꼴과 같은 세 장이라 옛 그림도 그대로 잘린다
R4_IDLE3 = ["두습", "마대", "여몽", "여범"]
# 평상 동작을 표(anim_idle.tsv) 대신 이것으로 (2026-12-11 기획자)
R4_IDLE_EN = {
    "여몽": "rests the large axe on his shoulder with one hand and reads a book held open in the other hand, eyes "
            "moving over the page, nodding a little as he reads",
    "두습": "raises one hand flat like a visor (the edge of the hand) above his brow and looks around — first to the "
            "left, then to the right, scanning the distance (only the head turns; the body keeps facing right)",
    "여범": "rolls up his bamboo slips, clasps his hands behind his back holding them and bows his head in thought, "
            "then lifts his head to look up at the sky",
    "마속": "taps the rolled bamboo scroll against his open palm and nods confidently, the red cape swaying a little",
    "마대": "lifts the spear, plants its butt end in the ground while snapping to a stiff attention stance, then "
            "salutes with his free hand while still gripping the planted spear",
}
# 칸0을 기준으로 모든 동작을 새로 받는 장수 — 등현은 지금 0칸(2 ~ 2.5등신)을 그대로 지키고, 다른 칸의 머리가 작아진 것을 바로잡는다.
# 마속은 카드 초상에서 새 디자인(붉은 망토 · 파란 갑옷)으로 ① 0칸을 먼저 받고 → ② 그 0칸으로 나머지 동작(2026-12-11 기획자)
R4_KEEP0 = {"등현", "마속"}
R4_REDESIGN = {"마속"}
# 작업판에서 뺀 옛 공격 요청 — 두습 2차 공격은 더 안 받는다(2026-12-11 기획자)
R4_DROP_ATTACK = {"두습"}
R4_NAMES = set(R4_IDLE3) | R4_KEEP0

# 기획자가 준 까닭 — 작업판 머리에 보인다
WHY: dict[str, list[str]] = {}
def why(names, text):
    for n in (names.split() if isinstance(names, str) else names):
        WHY.setdefault(n, []).append(text)
why(ATTACK3[:-5], "공격: 둘째 · 셋째 장이 거의 같다 → 연속 세 장으로")
why("마연", "공격: 세 장 전부 쌍칼을 휘두르는 모션으로")
why("유비", "공격: 쌍검을 든다 → 오른손 검으로 베며 왼손 검으로 막는다 → 왼손 검으로 찌르며 오른손 검으로 막는다")
why("장획", "공격: 쌍검을 교차로 휘두르는 모션으로")
why("장비", "공격: 장팔사모를 땅에 꽂는다 → 숨을 힘껏 들이마셔 가슴이 부푼다 → 사자후를 내뱉는다")
why("마속", "옛 그림의 하체가 뭉개져 새로 받아도 따라 훼손됐다 → 새로 받은 평상 3칸만 보고 나머지를 전부 새로 (2026-11-30)")
why("관우 고창 맹숙 미축 방통", "이동: 두 장이 거의 같다 → 연속 세 장으로")
why("관우 동량 동소", "이동: 셋 다 비슷하다 → 새로")
why("관우", "공격: 골프 준비 자세(두 손을 어깨너비로) → 땅을 쓸며 스윙, 마찰 자리에 용머리 → 올려치기, 청룡이 앞으로 (전용 음원 관우_공격)")
why(WALK2[:14], "이동: 걸음 두 장(5 · 6칸)을 새로")
why("유비", "이동: 세 장으로 받았다(사이 두 장 요청이었다)")
why("제갈량", "이동: 몇 번을 뽑아도 걸음이 같다 → 걷지 않고 바퀴 의자(사륜거)를 타고 가는 세 장으로")
why("장윤", "이동: 걸음 사이 얼굴 크기가 출렁인다 → 얼굴 크기 고정, 키 높이만 칸마다 다르게")
why("마등", "공격: 첫 장(7)이 셋째(9)와 같다 → 첫 장만 받았더니 같은 그림이 와서 세 장 통째로")
why("맹숙", "공격: 둘째 장(8)을 타자가 직구를 맞추듯 도끼날이 앞에 있는 그림으로")
why("기령", "공격: 마지막 장(9)이 잘렸다 → 새로")
why("유현", "평상 0칸만 머리가 너무 크다 → 다른 칸에 맞춰 새로")
why("황개", "피격 14칸에 창날이 양쪽에 있다 → 한쪽만 있는 그림으로")
why("여포", "공격: 방천화극을 머리 위에서 헬리콥터처럼 돌린다 → 망치질처럼 양손으로 치켜든다 → 땅을 내리쳐 번개 (전용 음원 여포_공격)")
why("태사자", "공격: 평상이 쌍창인데 창 하나로 적혀 있었다 → 쌍창 二자 자세 > 가로로 휘둘러 X자 검격 > 오른손 창으로 막고 왼손 창으로 찌르기")
why("관평", "피격 14칸만 두건이 흰색이다 → 다른 칸처럼 파란 두건으로")

# 2차 까닭 — 1차 까닭은 작업판에 안 보인다(WHY2만)
WHY2: dict[str, list[str]] = {}
def why2(names, text):
    for n in (names.split() if isinstance(names, str) else names):
        WHY2.setdefault(n, []).append(text)
why2(R2_ATTACK3, "2차 — 공격 세 장을 다시")
why2(R2_WALK3, "2차 — 이동 세 장을 다시")
why2("법정", "2차 — 마법 네 장을 다시 — 원본부터 허리 아래가 잘려 발이 없다")
why2("황권", "2차 — 피격 14칸 하나를 다시 — 다리 한쪽이 상했다")
why2("동탁", "2차 — 피격 네 장(14 ~ 17칸)을 다시 — 얼굴이 상했다")
why2(["동소"], "3차 — 공격 세 장을 다시")
why2(["오의"], "3차 — 공격 세 장을 다시 — 공격 자세(9칸)의 칼끝이 옛 액션 시트에서 잘려 있다")
why2(R3_WALK3, "3차 — 이동 세 장을 다시")
why2(R4_IDLE3, "4차 — 평상 세 장(1 ~ 3칸)을 다시")
why2(["마속"], "4차 — 디자인부터 새로: 카드 초상의 얼굴 · 머리에 붉은 망토 · 파란 갑옷. "
     "① 0칸(기본 자세)을 먼저 받아 원본/마속_칸0 으로 저장 → 알려 주시면 그 0칸으로 ②(평상 · 이동 · 공격 · 마법 · 피격)의 참고 그림을 다시 만든다")
why2(["등현"], "4차 — 동작 전부 새로: 0칸을 기준으로 다른 칸의 머리가 너무 작아졌다. 0칸 모습(2 ~ 2.5등신)을 그대로 지키며 평상 · 이동 · 공격 · 마법 · 피격")
why2("마속(2차)", "2차 — 초록 옷 · 검은 머리가 지우기에 상한다 → 머리는 짙은 갈색, 옷은 밝은 비취색으로 다시 그린다. "
     "① 평상을 먼저 받아 원본/에 저장 → 알려 주시면 그 평상으로 나머지 넷의 참고 그림을 다시 만든다")

# ───────────────────────────── 공격 세 장 — 무기 갈래 ─────────────────────────────

CATS = {   # 갈래 → (한국어, 세 장)
    "fist": ("주먹", (
        "HANDS UP — a boxer's guard: both fists raised in front of the face, elbows in, weight on the back foot",
        "LEFT-HAND JAB. Only the LEFT arm is extended: the left fist punches straight out to the right at full reach. "
        "The RIGHT arm is NOT extended — the right fist stays tucked at the chin",
        "RIGHT-HAND HOOK. Only the RIGHT arm attacks; the LEFT arm is NOT extended. "
        "LEFT arm: pulled all the way back, elbow bent, left fist at the chin. "
        "RIGHT arm: swung forward and around to the right in a horizontal hook, elbow bent about 90 degrees at "
        "shoulder height, the right fist out in front at the enemy's head height — the right fist is the forward-most "
        "point of the body. "
        "Body: hips and shoulders twisted hard toward the right so the right shoulder is now in front, the right heel "
        "lifted and pivoting, a curved motion-blur arc behind the right fist. "
        "This is NOT a jab, NOT a guard pose and NOT a raised arm — the right fist must clearly hit forward")),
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
        "READY — holding the twin swords, one in EACH hand, both raised in front of the body with the blades "
        "pointing toward the right, feet planted ready to strike",
        "RIGHT-HAND SLASH + LEFT GUARD — the RIGHT-hand sword swings in a big slashing arc toward the right (the "
        "attack), while the LEFT-hand sword is held up across the front of the body in a defensive guard, blade "
        "angled to block. Only the right sword attacks in this frame",
        "LEFT-HAND THRUST + RIGHT GUARD — the LEFT-hand sword thrusts straight forward toward the right with the "
        "left arm fully extended and the sword tip as the forward-most point (the attack), while the RIGHT-hand "
        "sword is pulled back and held up near the body in a defensive guard. Only the left sword attacks in this "
        "frame"), "the character wields TWIN SWORDS, one in each hand. Frame 2 = RIGHT sword slashes, LEFT sword "
        "guards. Frame 3 = LEFT sword thrusts, RIGHT sword guards. The two frames must look clearly different — "
        "the attacking hand switches from right to left"),
    # 2026-11-30 기획자 — 다른 장수들의 새 공격에 비해 움직임이 밋밋하다. 2026-12-01 — 골프 스윙으로 땅을 긁어 청룡을 불러낸다
    "관우": ("언월도 · 청룡(전용)", (
        "GOLF ADDRESS — he holds the Green Dragon Crescent Blade with BOTH hands like a golfer addressing a ball on "
        "the ground: the HANDS ARE SPREAD APART about shoulder-width on the long shaft (NOT together), the blade "
        "resting low near the ground in front of his feet, the knees slightly bent, the upper body bent forward "
        "over the blade, eyes down on the ground, perfectly still and focused",
        "GROUND SWEEP — he swings the glaive low along the ground toward the right as if sweeping the earth, the "
        "blade scraping the ground: sparks, dust and a streak of friction fly where the blade touches the ground, "
        "and from that friction point the HEAD of a green dragon begins to appear (just the dragon's head emerging "
        "from the sparks at the blade), the body twisted into the swing, the hands still spread on the shaft",
        "RISING UPPERCUT SWING — he follows through, swinging the glaive UP from low to high toward the right, the "
        "blade now high above in front, the body stretched upward, the beard and robe streaming. The GREEN DRAGON "
        "born from the friction charges FORWARD toward the right: its fierce face, its front claws reaching "
        "forward and a little of its scaly body are visible, rising out of a trail of sparks and wind along the "
        "ground — the most powerful, heroic pose of all"),
        "this is a SPECIAL attack. The character wields the Green Dragon Crescent Blade (a long-handled glaive with "
        "a big curved blade) with BOTH hands spread about shoulder-width apart in every frame. The green dragon is "
        "a glowing green spirit effect with clean outlines, drawn in the same art style — only its head in frame 2; "
        "head, front claws and a little of the body in frame 3. The dragon and all effects stay inside each cell "
        "with a margin"),
    # 2026-12-01 기획자 — 방천화극을 머리 위에서 돌리고, 망치 게임처럼 내리쳐 번개를 부른다
    "여포": ("방천화극 · 번개(전용)", (
        "HELICOPTER SPIN — he spins the Sky Piercer halberd (a long halberd with a crescent side blade) above his "
        "head like a helicopter rotor, one hand high on the shaft, the halberd horizontal over his head with "
        "circular motion-blur rings around it, the feet planted wide, a fierce grin",
        "HAMMER WIND-UP — he grips the halberd with BOTH hands near the end of the shaft like a hoe or a carnival "
        "high-striker hammer, swung up and BACK over his head, the blade high behind him, the body arched back, "
        "ready to smash down with full force",
        "GROUND SMASH + LIGHTNING — he slams the halberd straight DOWN onto the ground in front of him toward the "
        "right like a hammer blow, the body bent forward over it, the blade striking the ground; at the impact "
        "point a bolt of LIGHTNING strikes: jagged bright lightning bolts flash down and burst outward, cracks and "
        "dust explode from the ground — the most powerful pose of all"),
        "this is a SPECIAL attack. The character wields the Sky Piercer halberd (Fang Tian Hua Ji) in all 3 frames. "
        "The lightning is a bright yellow-white and electric-blue effect with clean outlines, drawn in the same art "
        "style, and stays inside the cell with a margin. No text or letters"),
    # 2026-11-30 기획자 — 무기를 휘두르지 않고 사자후(고함)로 친다
    "장비": ("사자후(전용)", (
        "PLANT THE SPEAR — he drives the Serpent Spear (a long spear with a wavy snake-shaped blade) point-down into "
        "the ground beside him with one hand; the spear stands upright, stuck in the ground, and he lets go of it or "
        "rests a hand on its shaft, feet planted wide, glaring toward the right",
        "DEEP BREATH IN — he inhales as hard as he can: the chest and belly visibly SWOLLEN and puffed out, the "
        "shoulders raised high, the head tilted slightly back, mouth closed or nostrils flared, fists clenched at "
        "his sides, the whole body tense and bigger than normal like a drawn bow. The spear still stands in the "
        "ground beside him",
        "LION'S ROAR — he leans toward the right and ROARS with the mouth wide open, the jaw dropped, the eyes "
        "blazing, the beard and hair blown back, the chest thrust forward, the arms flung out or fists pumped. A "
        "powerful shockwave bursts from his mouth toward the right: several bold concentric sound-wave arcs and "
        "speed lines spreading out wide, so the deafening, thunderous sound is felt at a glance — the most "
        "impactful pose of all. The spear still stands in the ground beside him"),
        "this attack is NOT a weapon swing — it is a LION'S ROAR (a battle shout that blasts the enemy). The Serpent "
        "Spear is planted in the ground in frame 1 and STAYS standing there in frames 2 and 3, the same spear in "
        "the same place (this replaces the usual rule that the weapon stays in the hands). Frame 2 = the big "
        "in-breath with a swollen chest, frame 3 = the roar with the sound-wave effect. The sound waves are drawn "
        "as clean effect lines in the colours of the character art (no text, no letters)"),
    # 2026-12-01 기획자 — 평상 그림이 쌍창인데 창 갈래 프롬프트는 창 하나였다
    "태사자": ("쌍창(전용)", (
        "TWIN SPEAR STANCE — he holds TWO short spears, one in EACH hand, both pointing toward the right and held "
        "horizontally PARALLEL like the Chinese character 二 (two level lines, one above the other): the RIGHT hand "
        "holds the UPPER spear at shoulder height, the LEFT hand holds the LOWER spear at waist height, the knees "
        "bent in a ready combat stance",
        "CROSSING SWING — he swings BOTH spears sideways in wide horizontal arcs toward the right at the same time, "
        "the two arcs crossing each other, so a big glowing X-shaped slash trail appears in the air right in front "
        "of him (two crossing motion-blur slash lines forming an X), the body twisted into the swing",
        "GUARD + THRUST — the RIGHT hand holds its spear up across the front of the body as a defensive guard "
        "(the shaft angled to block), while the LEFT hand drives the other spear straight forward toward the right "
        "in a thrust at full reach, the left spear tip the forward-most point, a straight motion streak behind it, "
        "a deep forward stance"),
        "the character wields TWIN SPEARS, one in EACH hand, in all 3 frames — never a single spear and never both "
        "spears in one hand. Frame 1 = the two spears level and parallel (二), right hand upper, left hand lower. "
        "Frame 2 = an X-shaped slash trail in front of him. Frame 3 = RIGHT spear guards, LEFT spear thrusts"),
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
# 2026-11-30 기획자 — 손견 공격의 신발이 검게 뭉개져 나왔다(원래는 청록 · 금 정강이에 갈색 신발). 검은 바탕을 지우는 굽기가
# 몸 안의 검은 덩어리까지 지우므로 발 · 신발을 참고 그림 색 그대로, 바탕보다 밝게 그리라고 모든 요청에 적는다.
FEET = ("FEET: draw both feet and boots completely, with the SAME colours and details as in the attached image — do "
        "not darken them. No part of the character (boots, soles, hair, armour, shadows) may be pure black or merge "
        "into the black background: dark parts are dark brown / dark grey with visible highlights, inside a clean "
        "outline. No holes, gaps or black patches inside the body.")


def text(o, row, img_label, body, rows, cols, extra=""):
    return (f"Attached image: {img_label} of this character, cut from its finished animation sheet (black "
            f"background).\n\n{HEAD}\n\n{style(o, row)}{(' ' + extra) if extra else ''}\n\n{body}\n\n{FEET}\n\n{RIGHT}\n\n"
            f"{grid(rows, cols)}\n\n{BG}")


# 2026-11-30 기획자 — 맨손 장수의 둘째 · 셋째 장이 둘 다 레프트 잽으로 나왔다. 셋째는 반대 손의 라이트 훅으로 못 박는다.
# 곽적은 셋째 장이 「오른손 가드를 머리로 올린 레프트 잽」으로 나왔다 → 셋째 장은 왼팔을 거두고 오른 주먹이 맨 앞.
FIST_EXTRA = ("THE MOST IMPORTANT RULE: frame 2 = LEFT-HAND JAB, frame 3 = RIGHT-HAND HOOK. "
              "In frame 2 the LEFT arm is the extended one. In frame 3 the LEFT arm is pulled back to the chin and the "
              "RIGHT fist is the one thrown forward. Frame 3 must never show the left arm extended and must never "
              "show the right arm only raised as a guard. If frame 3 has the left arm forward, redraw frame 3.")


# 2026-12-01 기획자 — 100명쯤 받고 보니 같은 갈래의 공격이 거의 다 비슷하다. 장합부터(가나다순 — 작업판 순서) 창 · 칼 · 주먹은
# 다른 세 장으로: 창 = 양손으로 쥠 > 다리 찌르기 > 머리 찌르기 · 칼 = 한 손으로 쥠 > 다리 베기 > 머리 베기 · 주먹 = 소림 준비 > 정권 > 발차기.
CATS2_FROM = "장합"
CATS2 = {
    "fist": ("주먹", (
        "SHAOLIN READY STANCE — a kung-fu ready stance: a low, wide horse-riding stance (knees bent, feet planted "
        "wide), the front hand open and held forward at chest height like a blade, the rear fist chambered at the "
        "hip, eyes fixed on the enemy on the right",
        "STRAIGHT PUNCH — a kung-fu straight punch: one fist driven straight forward to the right at shoulder height "
        "with the arm fully extended, the fist the forward-most point, the other fist pulled back to the hip, a "
        "deep forward bow stance (front knee bent, back leg straight), a straight motion streak behind the fist",
        "KICK — a high side kick: standing on ONE leg, the other leg lifted and kicked straight out to the right at "
        "full extension with the foot at the enemy's chest or head height, the sole or heel of the foot the "
        "forward-most point, the arms held up for balance, a motion-blur arc along the kicking leg")),
    "spear": ("창", (
        "BOTH-HANDS GRIP — the polearm held firmly in BOTH hands at waist height, the blade pointing to the right, "
        "the knees bent, the body coiled back, ready to thrust",
        "LOW THRUST AT THE LEGS — the polearm thrust forward and DOWNWARD to the right at full reach, aimed at the "
        "enemy's legs: the blade low, near knee height, the body leaning forward and low, the front foot stepping "
        "in, a straight motion streak behind the blade",
        "HIGH THRUST AT THE HEAD — the polearm thrust forward and UPWARD to the right at full reach, aimed at the "
        "enemy's head: the blade high, above head height, the body stretched up and forward, the back leg pushing "
        "off, a straight motion streak behind the blade")),
    "blade": ("도검 · 도끼", (
        "ONE-HAND GRIP — the weapon held in ONE hand in front of the body, the blade pointing forward to the "
        "right, the other hand free at the side or held up for balance, the knees bent, ready to strike",
        "LOW SLASH AT THE LEGS — the weapon swung LOW in a sweeping arc toward the right, aimed at the enemy's "
        "legs: the blade near knee height, the body crouched low and leaning forward, a low motion-blur arc",
        "HIGH SLASH AT THE HEAD — the weapon swung HIGH in a big arc toward the right, aimed at the enemy's head: "
        "the blade at head height or above, the body rising and stretched into the swing, a high motion-blur arc")),
}
FIST2_EXTRA = ("THE MOST IMPORTANT RULE: frame 2 is a PUNCH (an arm extended, both feet on the ground), frame 3 is a "
               "KICK (one leg kicked out to the right, standing on the other leg). Frame 3 must never be another "
               "punch.")
LOWHIGH_EXTRA = ("THE MOST IMPORTANT RULE: frame 2 attacks LOW (at the enemy's legs, the weapon near knee height), "
                 "frame 3 attacks HIGH (at the enemy's head, the weapon at head height or above). The weapon's height "
                 "must be clearly different between frame 2 and frame 3.")


def cats_for(name: str) -> dict:
    return CATS | CATS2 if name >= CATS2_FROM else CATS


def attack3(o, row, cat):
    if o["name"] in SPECIAL_ATTACK:
        _, (a, b, c), extra = SPECIAL_ATTACK[o["name"]]
    elif o["name"] >= CATS2_FROM and cat in CATS2:
        _, (a, b, c) = CATS2[cat]
        extra = FIST2_EXTRA if cat == "fist" else LOWHIGH_EXTRA
    else:
        _, (a, b, c) = CATS[cat]
        extra = FIST_EXTRA if cat == "fist" else ""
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


# 2026-12-01 기획자 — 제갈량은 몇 번을 뽑아도 걸음이 같게 나온다 → 걷지 않고 제갈량의 바퀴 의자(사륜거)를 타고 간다.
WHEELCHAIR = {"제갈량"}


def walk3(o, row):
    if o["name"] in WHEELCHAIR:
        body = (
            "MOVE CYCLE (3 frames) — these REPLACE the old walk poses; the game loops frame 1 → 2 → 3 → 2 → 1 … "
            "This character does NOT walk: he travels SEATED in his famous wooden WHEELED CHAIR (the small "
            "four-wheeled carriage-chair of the Three Kingdoms strategist — a wooden armchair on two large spoked "
            "wheels with a low back rest, in a SIDE VIEW so the big wheel is clearly visible), rolling toward the "
            "right, in place (not travelling). He sits upright and calm in the chair, legs tucked inside, holding "
            "his feather fan in one hand. Frame 1: the chair at rest, the wheel spokes in one position, the fan held "
            "at the chest. Frame 2: the chair rolling forward, the wheel spokes clearly ROTATED a third of a turn, "
            "a small bump of the chair, the robe and sleeves swaying back, a few short speed lines behind the "
            "wheel. Frame 3: the spokes rotated another third of a turn, the fan waved gently forward, the sleeves "
            "and robe streaming back. The three frames must differ in the wheel spokes, the fan and the robe. The "
            "chair and the character keep the SAME size and position in every frame; the whole chair and both "
            "wheels stay inside each cell with a margin. The chair is warm wood with clean outlines — not black.")
        return text(o, row, "the idle pose (left) and the OLD walk pose (right)", body, 1, 3)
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


# 평상 동작에 참고 그림에 없는 새 소품이 드는 장수 — 「글과 그림이 다르면 그림을 따른다」 때문에 적어 두기만 하면 빠진다
# (2026-12-11 여몽 첫 결과에 책이 아예 없었다). 소품을 따로 못 박고 칸마다 무엇을 쥐는지 적는다
IDLE_NEW_PROP = {
    "여몽": (
        "NEW PROP — THE MOST IMPORTANT RULE: in this animation he ALSO holds an OPEN BOOK (a bound book with light "
        "beige pages and a dark blue cover, held open). The book is NOT in the attached image — it is a new prop that "
        "MUST be drawn, clearly visible, in ALL 3 frames, in his LEFT hand in front of his chest, while his RIGHT hand "
        "holds the large axe resting on his shoulder (the axe head behind his shoulder, the handle down along his "
        "arm). Never draw a frame without the book.",
        "Frame 1: the axe lifted onto his right shoulder, the open book raised in his left hand, his eyes lowered to "
        "the page. Frame 2 (peak): reading intently, the book held a little higher and closer to his face, head bent "
        "forward over the page, a small nod. Frame 3: still holding the book open and the axe on the shoulder, he "
        "looks up from the page, halfway back to the attached pose."),
}


# 칸마다 무엇을 그리는지 못 박는 평상 — 일반 문구(「1칸 중반 · 2칸 절정 · 3칸 되돌아옴」)로는 동작이 흐려진다(2026-12-11)
IDLE_FRAMES = {
    "두습": (
        "Frame 1: his RIGHT hand raised flat to his brow like a visor (the edge of the hand touching the forehead, "
        "palm down, shading the eyes), the left arm at his side, looking straight ahead to the right into the "
        "distance. Frame 2 (peak): the hand still at the brow, he leans forward and rises a little on his toes, "
        "squinting hard, the head turned slightly up as he peers far away to the right. Frame 3: the hand still at "
        "the brow, he turns only his HEAD to glance back over his left shoulder (the body and feet still facing "
        "right), scanning the other way. The visor hand stays at the brow in ALL 3 frames — no nodding, no folded "
        "arms."),
    "마대": (
        "The spear is held in his LEFT hand in ALL 3 frames — he never lets go of it. "
        "Frame 1 (LIFT): he lifts the spear straight up with his left hand, the shaft vertical and the blade pointing "
        "UP, the butt end (the bottom end of the shaft) raised clearly off the ground at about knee height, ready to "
        "be driven down; his right arm is at his side. "
        "Frame 2 (PLANT + ATTENTION): he drives the butt end of the spear down into the ground beside his left foot "
        "with a firm thump (a small puff of dust where it hits), the shaft standing vertical with the blade up, his "
        "left hand gripping the shaft at shoulder height; at the same moment he snaps to a stiff, rigid ATTENTION "
        "stance — back straight, chest out, chin up, heels together, his right arm held straight down along his side. "
        "Frame 3 (SALUTE): exactly the frame 2 stance, the spear still planted upright and still gripped in his left "
        "hand, and now his RIGHT hand is raised to his brow in a crisp military salute (fingers together and straight, "
        "the edge of the hand touching the brow, the elbow out to the side)."),
    "여범": (
        "Frame 1 (ROLL UP): he rolls up / folds the open bamboo slips with both hands in front of his chest — the "
        "strips gathered into a closed, rolled bundle tied shut, his eyes on the bundle. "
        "Frame 2 (HANDS BEHIND + HEAD DOWN): both hands are now clasped BEHIND his back, holding the closed bundle of "
        "bamboo slips there (only a small end of the bundle may peek out behind his waist); his head is bowed forward "
        "and down, eyes looking at the ground, as if deep in thought; he stands upright and still. "
        "Frame 3 (HEAD UP TO THE SKY): exactly the frame 2 stance with the hands still clasped behind his back holding "
        "the bundle, but now his head is tilted far back and his face turned UP toward the sky, eyes looking upward. "
        "In frames 2 and 3 neither hand is visible in front of the body; the head is the only thing that moves between "
        "frame 2 and frame 3."),
}


def idle3(o, row):
    if o["name"] in IDLE_FRAMES:
        body = (
            f"IDLE FLOURISH (3 frames) — played once when it becomes this character's turn: {row['idle_en']}. The "
            "attached idle pose plays right before frame 1 and right after frame 3, so do NOT draw the idle pose "
            f"itself. {IDLE_FRAMES[o['name']]} Big, easy-to-read movement; the character stays on the spot.")
        return text(o, row, "the idle pose", body, 1, 3)
    if o["name"] in IDLE_NEW_PROP:
        rule, frames = IDLE_NEW_PROP[o["name"]]
        body = (
            f"IDLE FLOURISH (3 frames) — played once when it becomes this character's turn: {row['idle_en']}. The "
            "attached idle pose plays right before frame 1 and right after frame 3, so do NOT draw the idle pose "
            f"itself. {frames} The character stays on the spot.\n\n{rule}")
        return text(o, row, "the idle pose", body, 1, 3, extra="EXCEPTION to that rule: the open book described below is a NEW prop — draw it even though it is not in the picture.")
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
    elif n == "관평":   # 14 — 두건 색 (2026-11-30 기획자)
        lab, body = "the OLD hit pose (left) and the idle pose (right)", (
            "ONE FRAME — redraw the HIT pose (left of the attached image): flinching from a blow that came from the "
            "right, still facing right, same pose and expression. Fix the HEADBAND: in the old hit pose it is WHITE, "
            "which is wrong — it must be the same BLUE headband as in the idle pose (right of the attached image), "
            "same colour, same knot and trailing ends. Everything else stays as in the old hit pose.")
    elif n == "황권":   # 14 — 다리 (2026-12-01 기획자)
        lab, body = "the OLD hit pose (left) and the next frame (right)", (
            "ONE FRAME — redraw the HIT pose (left of the attached image): flinching from a blow that came from the "
            "right, still facing right, same pose, expression, robe and colours. Fix the LEGS: in the old hit pose one "
            "leg is broken off — draw BOTH legs and both boots completely, standing and sliding back a little, the "
            "whole body inside the image with a margin.")
    else:   # 14
        lab, body = "the OLD hit pose (left) and the next frame (right)", (
            "ONE FRAME — redraw the HIT pose (left of the attached image): flinching from a blow that came from the "
            "right, still facing right. Keep the pose and expression, but the spear has ONLY ONE blade, at its tip — "
            "the extra blade on the other end of the shaft must be gone (the butt end is plain).")
    return text(o, row, lab, body, 1, 1)


REF_CELLS = {"attack3": (0, 9), "hurt4": (0, 14), "magic4": (0, 10), "walk3": (0, 4), "walk2": (4,), "idle3": (0,), "hurt3": (14,),
             7: (8, 9), 8: (7, 9), 9: (0, 7, 8), 0: (1, 2, 3), 14: (14, 15)}
REF_FOR = {("관평", 14): (14, 0)}   # 이 장수의 칸 하나는 참고 그림을 따로 — 두건 색을 평상에서 보인다


REF_BG = (0, 0, 0, 255)   # 검정 — 11-30에 잠깐 회색으로 했다가 기획자 요청으로 되돌림


# 2026-11-30 기획자 — 마속은 옛 그림(이동 · 공격 · 피격)의 하체가 뭉개져, 그걸 참고로 주면 새로 받아도 하체가 훼손돼 왔다.
# 새로 받은 평상 3칸(원본/마속_평상.jpg)만 참고 그림으로 주고 나머지 동작을 전부 새로 그리게 한다 — 옛 시트는 안 쓴다.
FULL = {"마속": "마속_평상.jpg"}
FULL_HOLD = {"마속": "a bamboo-slip scroll (a rolled bundle of bamboo strips)", "등현": "a rolled scroll"}


def full_ref(name: str) -> Image.Image:
    # 평상 그림 — 원본/ · 반영됨/ 중 가장 최근 것(2차에 마속 평상을 다시 받으면 그것이 참고가 된다)
    stem = Path(FULL[name]).stem
    cand = [p for d in ("원본", "반영됨") for e in ("png", "jpg", "jpeg", "webp") for p in [OUT / d / f"{stem}.{e}"] if p.exists()]
    im = Image.open(max(cand, key=lambda p: p.stat().st_mtime)).convert("RGB")
    w = 1600
    return im.resize((w, round(im.height * w / im.width)), Image.LANCZOS) if im.width > w else im


def keep0_ref(name: str, sheet: np.ndarray) -> Image.Image:
    """4차 — 0칸 기준 장수의 참고 그림. 마속은 새로 받은 원본/마속_칸0(없으면 카드 초상 — ①을 받은 뒤 다시 만든다), 등현은 지금 0칸."""
    if name in R4_REDESIGN:
        cand = [p for d in ("원본", "반영됨") for e in ("png", "jpg", "jpeg", "webp") for p in [OUT / d / f"{name}_칸0.{e}"] if p.exists()]
        return Image.open(max(cand, key=lambda p: p.stat().st_mtime)).convert("RGB") if cand else portrait_ref(name)
    return ref_image(sheet, (0,))


def full_text(o, row, body, rows, cols):
    hold = FULL_HOLD[o["name"]]
    if o["name"] in R4_KEEP0:
        return (
            "Attached image: this character's STANDING POSE (frame 0, black background). It is the ONLY reference. Draw "
            "the SAME character exactly as in it: same face, hairstyle and hair ornament, same outfit, armour, cape and "
            f"boots, EXACTLY the same colours, the same pixel-art style and outline. The character holds {hold}, as in "
            "the attached image.\n\nPROPORTIONS — THE MOST IMPORTANT RULE: keep the attached image's chibi proportions, "
            "about 2 to 2.5 heads tall. The head must be exactly as BIG relative to the body as in the attached image in "
            "EVERY frame — never shrink the head, never make the body taller or more realistic. Every frame is the same "
            "character at the same size as the attached image.\n\n"
            f"{HEAD}\n\n{body}\n\n{FEET}\n\n{RIGHT}\n\n{grid(rows, cols)}\n\n{BG}")
    return (
        "Attached image: this character's NEW idle animation (3 frames, black background). It is the ONLY reference — "
        "there is no other picture of this character. Draw the SAME character exactly as in it: same face, hairstyle "
        "and hair ornament, same robe with gold trim, same sash, same trousers and boots, EXACTLY the same colours, same "
        f"chibi proportions and the same pixel-art style and outline. The character holds {hold}, as in the "
        "attached image. Make the character the same size as in the attached image.\n\n"
        f"{HEAD}\n\n{body}\n\n{FEET}\n\n{RIGHT}\n\n{grid(rows, cols)}\n\n{BG}")


def full_stand(o, row):
    return full_text(o, row, (
        "STANDING POSE (1 frame) — the plain, calm idle stance the game shows while the character waits: standing "
        "upright, relaxed, the scroll held at the chest as in the attached image, body turned slightly toward the "
        "right. Not one of the three attached frames — the quiet base pose they start from and return to."), 1, 1)


def full_walk(o, row):
    return full_text(o, row, (
        "WALK CYCLE (3 frames) — the game loops frame 1 → 2 → 3 → 2 → 1 … A strict SIDE VIEW walking toward the "
        "right, walking in place (not travelling). Frame 1: CONTACT — the RIGHT leg stepped forward, heel down, the "
        "other leg behind, arms swinging opposite to the legs. Frame 2: PASSING — the standing leg straight under the "
        "body, the other leg lifted and passing it, the body at its highest point. Frame 3: CONTACT with the OTHER "
        "foot — the LEFT leg now forward and the arm swing reversed. Both legs and both boots are clearly visible "
        "below the robe in every frame. The head is the SAME size in every frame; only the body bobs a little. The "
        "scroll is carried the same way in all three frames."), 1, 3)


def full_idle(o, row):
    return full_text(o, row, (
        f"IDLE FLOURISH (3 frames) — played once when it becomes this character's turn: {row['idle_en']}. The "
        "attached standing pose plays right before frame 1 and right after frame 3, so do NOT draw the standing pose "
        "itself. Frame 1: already a good way into the action. Frame 2: the peak. Frame 3: winding down, halfway back. "
        "Big, easy-to-read movement; the character stays on the spot."), 1, 3)


def full_attack(o, row):
    _, (a, b, c) = CATS["scroll"]
    return full_text(o, row, (
        "ATTACK (3 frames, one continuous motion) — the game plays idle → frame 1 → frame 2 → frame 3, and frame 3 is "
        "held the longest, so make it the strongest, most readable pose. The rolled bamboo scroll is used like a "
        f"short club. Frame 1: {a}. Frame 2: {b}. Frame 3 (final attack pose): {c}. "
        "The three frames must be clearly different — big, exaggerated game-animation movement, readable at a small "
        "sprite size, with a wide stance so both legs and boots show. The scroll stays the same object in the same "
        "hand(s); both arms keep natural shapes. The whole scroll and every motion effect stay inside the frame's own "
        "cell with a margin. Fierce, focused expression; no hit sparks, no pained face."), 1, 3)


def full_magic(o, row):
    return full_text(o, row, (
        "SPELL-CASTING LOOP (4 frames, a 2 × 2 grid) — the character stands firmly, the bamboo scroll raised and "
        "unrolled a little in one hand, the other hand forming a sign in front of the chest, eyes half-closed in "
        "concentration. A ring of soft GREEN magic light and small glowing glyphs circles the character. Across the "
        "4 frames the character murmurs an incantation: mouth opening and closing, hands shifting slightly, sleeves "
        "and hair lifted by a faint magical breeze. The ring and particles drift, rotate and twinkle — each frame "
        "they move a little along the circle, some sparkle brighter while others fade. Frame 4 loops back into "
        "frame 1. The body pose stays basically the same, feet planted, both boots visible. Keep the whole effect "
        "compact around the character: every particle of a frame stays inside that frame's own cell."), 2, 2)


def full_hurt(o, row):
    k = fall_kind(o["grade"])
    a, b = FALL_MID[k]
    return full_text(o, row, (
        "HIT AND GOING DOWN (4 frames) — the blow came from the RIGHT, so the character keeps facing right and falls "
        "BACKWARD to the LEFT. Frame 1 (hit pose): struck — the body jolted back to the left, pained face with eyes "
        "squeezed shut and teeth gritted, the arms thrown out, a small burst of impact dust on the right side of the "
        "body; both legs still visible, the feet sliding back. "
        f"Frame 2: {a}. Frame 3: {b}. Frame 4 (final pose): the character {FALL[k]}."
        f"{FALL_HEIGHT[k].replace('frame 3', 'frame 4').replace('the three frames', 'frames 2 to 4')} If the "
        "character lies down, the HEAD is on the LEFT and the feet on the right."), 1, 4)


def magic4(o, row):
    """2차 — 마법 네 장(10 ~ 13칸). 법정: 원본부터 허리 아래가 잘렸다."""
    body = (
        "SPELL-CASTING LOOP (4 frames, a 2 × 2 grid) — redraw the attached spell-casting animation (right of the "
        "attached image): the same pose, held item, magic effect and colours, looping frame 1 → 4 → 1 with small "
        "changes (mouth, hands, sleeves, the effect drifting and twinkling). IMPORTANT: the WHOLE character must be "
        "visible in every frame, from the top of the head down to the FEET — both legs and both boots fully drawn "
        "and standing on the ground, with a little empty space below the feet. The old frames cut the body off at "
        "the waist; that must not happen. The held item and the effect may not hide the legs. Every particle of a "
        "frame stays inside that frame's own cell.")
    return text(o, row, "the idle pose (left) and the OLD spell-casting pose (right)", body, 2, 2)


def hurt4(o, row):
    """2차 — 피격 네 장(14 ~ 17칸 전부). 동탁: 옛 피격 그림의 얼굴이 상해 맞는 자세부터 새로."""
    k = fall_kind(o["grade"])
    a, b = FALL_MID[k]
    body = (
        "HIT AND GOING DOWN (4 frames) — these 4 frames REPLACE the old hit pose shown on the right of the attached "
        "image (it is there only to show the character; do not copy its face). The blow came from the RIGHT, so the "
        "character keeps facing right and falls BACKWARD to the LEFT. Frame 1 (hit pose): struck — the body jolted "
        "back to the left, a pained face with eyes squeezed shut and teeth gritted, drawn cleanly with the SAME face "
        "as in the idle pose, the arms thrown out, a small burst of impact dust on the right side of the body. "
        f"Frame 2: {a}. Frame 3: {b}. Frame 4 (final pose): the character {FALL[k]}."
        f"{FALL_HEIGHT[k].replace('frame 3', 'frame 4').replace('the three frames', 'frames 2 to 4')} If the "
        "character lies down, the HEAD is on the LEFT and the feet on the right. The face, beard and hair must be "
        "complete in every frame — no holes, no missing pieces.")
    return text(o, row, "the idle pose (left) and the OLD hit pose (right)", body, 1, 4)


# 2차 — 마속을 지우기에 덜 상하는 색으로 다시 그린다. 옛 평상(3칸)을 참고로 주고 같은 평상 3칸을 색만 바꿔 받는다
REDESIGN_TEXT = {"마속": (
    "the HAIR is DARK BROWN (not black) with clearly visible lighter brown highlight strands, the topknot ornament "
    "gold; the robe is a BRIGHT JADE GREEN (a light, clear green, clearly lighter than now) with pale green "
    "highlights and gold trim; the sash and trousers a warm mid brown; no part of the character is near-black")}


def redesign_idle(o, row):
    body = (
        "IDLE (3 frames) — redraw the attached 3 idle frames: the SAME character, the SAME three poses, the same face, "
        "hairstyle, bamboo-slip scroll, proportions, size and pixel-art style. ONLY the colours change, so the "
        f"character separates cleanly from a black background: {REDESIGN_TEXT[o['name']]}. Every outline is clean "
        "and closed, with no gaps in the hair or the robe.")
    return (f"Attached image: this character's idle animation (3 frames, black background).\n\n{HEAD}\n\n{body}\n\n"
            f"{FEET}\n\n{RIGHT}\n\n{grid(1, 3)}\n\n{BG}")


PORTRAIT = ROOT / "assets" / "Chars"


def portrait_ref(name: str) -> Image.Image:
    """카드 초상을 검정 바탕에 — 4차 마속 새 디자인의 유일한 참고."""
    im = Image.open(PORTRAIT / f"{name}.png").convert("RGBA")
    bg = Image.new("RGBA", im.size, (0, 0, 0, 255))
    bg.alpha_composite(im)
    out = bg.convert("RGB")
    return out.resize((out.width * 2, out.height * 2), Image.NEAREST) if out.width < 800 else out


def redesign4_stand(o, row):
    """4차 — 마속을 카드 초상에서 새로: 붉은 망토 · 파란 갑옷. 0칸 하나를 먼저 받고 그것으로 나머지 동작."""
    body = (
        "NEW CHARACTER DESIGN — STANDING POSE (1 frame). The attached image is this character's card portrait. Keep "
        "his FACE and HAIR exactly as in the portrait: a young strategist-general with dark brown hair in a topknot "
        "held by a gold hair ornament, firm eyebrows and a calm, confident face. CHANGE HIS OUTFIT: he now wears "
        "BLUE ARMOUR — a blue lamellar breastplate and blue shoulder guards with gold trim and rivets, a brown leather "
        "belt, blue armoured skirt panels over light trousers, and brown boots — and a long RED CAPE hanging from the "
        "shoulders down behind him to about the calves. He holds a rolled bamboo-slip scroll in one hand, as in the "
        "portrait.\n\nPROPORTIONS: a chibi game sprite about 2 to 2.5 heads tall, like the portrait — a big head and "
        "a short, clear body with arms, waist, legs and feet; the lower body is fully drawn, both legs and both boots "
        "clearly separated, nothing smeared or melted.\n\nPOSE: the plain, calm standing pose the game shows while "
        "the character waits — standing upright and relaxed, the scroll held at the chest, the body turned slightly "
        "toward the right, the cape hanging behind. Use clean, closed dark outlines everywhere so the figure separates "
        "from a black background; the hair is dark BROWN with lighter brown strands and the armour shadows are dark "
        "blue — never pure black.")
    return (f"Attached image: this character's card portrait.\n\n{HEAD}\n\n{body}\n\n{FEET}\n\n{RIGHT}\n\n"
            f"{grid(1, 1)}\n\n{BG}")


def ref_image(sheet: np.ndarray, cells) -> Image.Image:
    # 칸들의 몸이 든 자리(합)만 남긴다 — 408 × 360 칸은 여백이 커서 그대로 붙이면 Gemini가 꼬마를 작게 그린다
    parts = [sheet[:, c * CW:(c + 1) * CW] for c in cells]
    ys, xs = np.nonzero(np.maximum.reduce([p[..., 3] for p in parts]) > 20)
    pad = 16
    y0, y1 = max(0, ys.min() - pad), min(CH, ys.max() + pad + 1)
    x0, x1 = max(0, xs.min() - pad), min(CW, xs.max() + pad + 1)
    strip = np.concatenate([p[y0:y1, x0:x1] for p in parts], axis=1)
    im = Image.fromarray(strip, "RGBA")
    bg = Image.new("RGBA", im.size, REF_BG)
    bg.alpha_composite(im)
    out = bg.convert("RGB")
    return out.resize((int(out.width * REF_SCALE), int(out.height * REF_SCALE)), Image.LANCZOS)


def main() -> int:
    officers = {o["name"]: o for o in json.loads(OFFICERS.read_text(encoding="utf-8"))}
    with TABLE.open(encoding="utf-8", newline="") as f:
        rd = csv.reader(f, delimiter="\t")
        next(rd)
        table = {r[0]: {"holds": r[1], "idle_en": r[3], "holds_ko": r[4] if len(r) > 4 else r[1]} for r in rd if r}
    names = R4_NAMES
    bad = sorted(n for n in names if n not in officers)
    if bad:
        print(f"명단에 없는 이름 — {bad}", file=sys.stderr)
        return 1
    (OUT / "ref2").mkdir(parents=True, exist_ok=True)
    data = []
    for name in sorted(names):
        o, row = officers[name], dict(table[name])
        if name in R4_IDLE_EN:
            row["idle_en"] = R4_IDLE_EN[name]
        sheet = np.asarray(Image.open(SHEETS / f"{o['id']}.webp").convert("RGBA"))
        reqs = []

        def add(key, save, kind, label, what, txt, variants=None, cat=None):
            img = f"ref2/{name}_{kind}.png"
            ref = full_ref(name) if name in FULL else ref_image(sheet, REF_FOR.get((name, kind), REF_CELLS[kind]))
            ref.save(OUT / img)
            reqs.append({"key": key, "save": save, "img": img, "imgLabel": label, "what": what, "text": txt,
                         **({"variants": variants, "cat": cat} if variants else {})})

        if name in R4_KEEP0:
            if name in R4_REDESIGN:
                img = f"ref2/{name}_portrait.png"
                portrait_ref(name).save(OUT / img)
                reqs.append({"key": "4차 칸0", "save": f"{name}_칸0", "img": img, "imgLabel": "카드 초상",
                             "what": "<b>① 0칸 기본 자세 1칸</b> — 새 디자인: 붉은 망토 · 파란 갑옷 (먼저 받는다)",
                             "text": redesign4_stand(o, row)})
                lab = "0칸 (이것만 참고 — ①을 받은 뒤 다시 만든다)"
            else:
                lab = "지금 0칸 (이 모습 · 2 ~ 2.5등신을 지킨다)"
            img = f"ref2/{name}_keep0.png"
            keep0_ref(name, sheet).save(OUT / img)
            for key, what, fn in (("평상", "<b>② 평상 3칸</b> — 1 · 2 · 3칸", full_idle),
                                  ("이동", "<b>② 이동 3칸</b> — 4 · 5 · 6칸 전부", full_walk),
                                  ("공격", "<b>② 공격 3칸</b> — 7 · 8 · 9칸 전부", full_attack),
                                  ("마법", "<b>② 마법 4칸</b> (2 × 2) — 10 ~ 13칸 전부", full_magic),
                                  ("피격", "<b>② 피격 4칸</b> — 14 ~ 17칸 전부", full_hurt)):
                if name not in R4_REDESIGN:
                    what = what.replace("② ", "")
                reqs.append({"key": f"4차 {key}", "save": f"{name}_{key}", "img": img, "imgLabel": lab,
                             "what": what, "text": fn(o, row)})
        if name in R4_IDLE3:
            add("4차 평상", f"{name}_평상", "idle3", "평상 자세",
                "<b>평상 3칸</b> — 1 · 2 · 3칸 (0칸 평상 자세 뒤에 이어진다)", idle3(o, row))
        if name in R2_REDESIGN and name not in R4_REDESIGN:
            add("2차 평상", f"{name}_평상", "full", "옛 평상 3칸",
                "<b>① 평상 3칸</b> — 같은 자세, 색만 바꿔서 (먼저 받는다)", redesign_idle(o, row))
            lab = "평상 3칸 (이것만 참고 — ①을 받은 뒤 다시 만든다)"
            add("2차 칸0", f"{name}_칸0", "full", lab, "<b>② 평상 기본 자세 1칸</b> — 0칸", full_stand(o, row))
            add("2차 이동", f"{name}_이동", "full", lab, "<b>② 이동 3칸</b> — 4 · 5 · 6칸 전부", full_walk(o, row))
            add("2차 공격", f"{name}_공격", "full", lab, "<b>② 공격 3칸</b> — 7 · 8 · 9칸 전부", full_attack(o, row))
            add("2차 마법", f"{name}_마법", "full", lab, "<b>② 마법 4칸</b> (2 × 2) — 10 ~ 13칸 전부", full_magic(o, row))
            add("2차 피격", f"{name}_피격", "full", lab, "<b>② 피격 4칸</b> — 14 ~ 17칸 전부", full_hurt(o, row))
        if name in R2_WALK3:
            add("2차 이동", f"{name}_이동", "walk3", "평상 · 옛 이동 자세",
                "<b>이동 3칸</b> — 4 · 5 · 6칸을 모두 대신한다 (옆모습, 오른쪽으로)", walk3(o, row))
        if name in R3_WALK3:
            add("3차 이동", f"{name}_이동", "walk3", "평상 · 옛 이동 자세",
                "<b>이동 3칸</b> — 4 · 5 · 6칸을 모두 대신한다 (옆모습, 오른쪽으로)", walk3(o, row))
        if (name in R2_ATTACK3 or name in R3_ATTACK3) and name not in R4_DROP_ATTACK:
            if name in SPECIAL_ATTACK:
                lab = SPECIAL_ATTACK[name][0]
                variants, cat = {lab: attack3(o, row, None)}, lab
            else:
                cs = cats_for(name)
                cat = cs[weapon_cat(row["holds"], name)][0]
                variants = {cs[c][0]: attack3(o, row, c) for c in cs}
            add(("3차" if name in R3_ATTACK3 else "2차") + " 공격", f"{name}_공격", "attack3", "평상 · 옛 공격 자세",
                "<b>공격 3칸</b> — 평상 → 새 3칸, <b>셋째 칸이 공격 자세(9칸)를 대신한다</b>", variants[cat], variants, cat)
        if name in R2_MAGIC4:
            add("2차 마법", f"{name}_마법", "magic4", "평상 · 옛 마법 자세",
                "<b>마법 4칸</b> (2 × 2) — 10 ~ 13칸 전부, <b>발까지</b>", magic4(o, row))
        for n, c in sorted(R2_CELLS):
            if n == name:
                add(f"2차 칸{c}", f"{name}_칸{c}", c, "옛 피격 · 다음 칸", f"<b>{c}칸 하나</b>", single(o, row, c))
        if name in R2_HURT4:
            add("2차 피격", f"{name}_피격", "hurt4", "평상 · 옛 피격 자세",
                "<b>피격 4칸</b> — 14칸(맞는 자세)부터 17칸까지 전부, 오른쪽을 본 채 뒤(왼쪽)로", hurt4(o, row))
        data.append({"name": name, "en": o["nameI18n"]["en"], "grade": o["grade"], "id": o["id"],
                     "holdsKo": row["holds_ko"], "why": WHY2.get(name, []), "req": reqs})
    page = PAGE.read_text(encoding="utf-8").replace(
        "/*DATA*/null", json.dumps(data, ensure_ascii=False).replace("</", "<\\/"))
    (OUT / "rework.html").write_text(page, encoding="utf-8")
    n = sum(len(o["req"]) for o in data)
    print(f"장수 {len(data)}명 · 요청 {n}개 → {OUT / 'rework.html'}  (http://127.0.0.1:5180/rework.html)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
