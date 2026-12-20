#!/usr/bin/env python3
"""
삼국 약식 체스 — 엑셀 → JSON 추출 파이프라인

원본 `삼국지 약식체스.xlsx`는 **읽기만 한다**. 절대 수정하지 않는다.
정규화(이름 통일, 중복 제거)는 전부 이 스크립트에서 처리하므로,
엑셀을 다시 고쳐도 재실행만 하면 된다.

의존성 없음 (Python 표준 라이브러리만). `python tools/extract_data.py`

출력: packages/data/generated/*.json
종료 코드: 검증 실패 시 1
"""

from __future__ import annotations

import csv
import json
import re
import sys
import unicodedata
import xml.etree.ElementTree as ET
import zipfile
from collections import Counter, defaultdict
from pathlib import Path

# ────────────────────────────────────────────────────────────────
# 경로
# ────────────────────────────────────────────────────────────────

TOOLS = Path(__file__).resolve().parent
ROOT = TOOLS.parent                          # 프로젝트 루트
XLSX = ROOT / "docs" / "삼국지 약식체스.xlsx"
CHARS = ROOT / "assets" / "Chars"
SKILL_ART = ROOT / "assets" / "icons" / "skills" / "label"
SKILL_ACTION = ROOT / "assets" / "icons" / "skills" / "actionbook"
STATUS_FX = ROOT / "assets" / "icons" / "status"
LANGUAGES = ROOT / "assets" / "Languages"
BIO_CSV = LANGUAGES / "sam_people.csv"
OUT = ROOT / "packages" / "data" / "generated"

NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
REL = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"

# ────────────────────────────────────────────────────────────────
# 정규화 규칙 (GDD §9) — 표준은 Chars/ 폴더 파일명
# ────────────────────────────────────────────────────────────────

NAME_FIXES = {
    "관훙": "관흥",
    # 李傕는 '이각'이 바른 독음이다. 초상화가 '이곽.png'였던 탓에 "Chars 폴더 기준"
    # 규칙이 오탈자를 표준으로 삼았는데, 2026-08-07에 **이각으로 되돌렸다**
    # (초상화 파일명도 함께 바꿨다). 엑셀 장수 시트가 원래부터 '이각'이라 매핑이 필요 없다.
    "장노": "장로",
    # 張遼의 바른 독음은 '장료'다. 엑셀 장수 시트와 초상화가 '장요'였는데
    # 2026-08-04에 **장료로 통일**하기로 확정했다 (초상화 파일명도 함께 바꿨다).
    # 스킬 시트는 원래부터 '장료'라 이제 양쪽이 같다 — 스킬명 「장료지제」와도 맞는다.
    "장요": "장료",
    # 2026-08-31, G1 장수 열전(`sam_people.csv`) 작성 중 8명의 독음이 엑셀·초상화
    # 파일명과 어긋난 것을 발견 — CSV 쪽(기획자 상식 기준 독음)을 표준으로 확정하고
    # `assets/Chars/`의 초상화 파일명도 함께 리네임했다.
    "주영": "주령",
    "한조": "한호",
    "장흥": "장흠",
    "송겸": "송헌",
    "왕개": "왕해",
    "왕누": "왕루",
    "금선": "김선",
    "포용": "포륭",
    # 2026-11-28 기획자 — 閔純의 바른 독음은 '민순'이다(閔을 關으로 읽은 것). 다른 아홉 언어(Min Chun · 閔純)와 경무 열전이 이미
    # 민순이었다. 엑셀 · `sam_people.csv`는 읽기 전용이라 여기서 바꾸고, `assets/`의 원본 그림 파일 이름은 함께 리네임했다.
    # **id는 `gwan-sun` 그대로다**(`OFFICER_ID_PINS`) — 계정의 보유 장수와 구워 둔 그림 · 목소리가 그 id를 열쇠로 쓴다.
    "관순": "민순",
}
# 이름을 고쳐도 id는 옛것을 지키는 장수 — id는 저장된 계정 · 구운 에셋(`public/*/{id}.*`) · 코드의 id 목록이 쓰는 열쇠다.
# (8월의 독음 정정들은 출시 전 · 에셋을 굽기 전이라 id도 함께 바뀌었다.)
OFFICER_ID_PINS = {"민순": "gwan-sun"}
FACTION_FIXES = {"장노군": "장로군"}

# 스킬 이름 정정 — (바른 이름, 바른 한자 또는 None).
# 한자까지 바꾸는 것과 한글만 바꾸는 것은 성격이 다르므로 둘을 구분해 적는다.
SKILL_NAME_FIXES = {
    # 한자가 맞고 한글 표기만 틀린 경우 (2026-07-31 확정)
    "구류지책": ("구호탄랑", None),      # 한자 驅虎吞狼 기준. 엑셀의 '구류지책'이 오기
    # 한글·한자가 서로 맞지만 **다른 고사를 가리키던** 경우 (기획자 결정 2026-08-03).
    # 엑셀의 拔其睛啖之("그 눈알을 뽑아 삼키다")는 연의 서술문이고,
    # 하후돈의 고사는 관용구 拔矢啖睛(발시담정)이다. 이쪽을 표준으로 삼는다.
    "발기정담지": ("발시담정", "拔矢啖睛"),
}

# ────────────────────────────────────────────────────────────────
# 효과 서술 정정 — **밸런스를 바꿨는데 설명이 안 따라온 것** (2026-09-07)
# ────────────────────────────────────────────────────────────────
#
# 부저추신의 효과를 `-1 → -4`로 올렸는데(GDD §11-1을 닫으며), 서술 문장은 엑셀과
# `assets/Languages/sam_skills.csv`에 있고 **둘 다 읽기 전용**이라 열 언어 전부
# 「1」로 남았다. 화면에는 「SP 값을 1 내린다」로 뜨는데 실제로는 4가 깎인다 —
# **엔진과 설명이 어긋나면 화면은 아무 말도 안 한다.** UI 스모크가 잡았다.
#
# `SKILL_NAME_FIXES`(이름 오기 정정)와 같은 자리이고 같은 규약이다: 원본을 안 고치고
# 여기서 정규화한다. **짝은 「옛 문장 → 새 문장」 통째로** 적는다 — 「1을 4로」 같은
# 숫자 치환은 다른 자리의 1까지 바꾼다.
#
# ★ **원본이 고쳐지면 스스로 알린다** — 아래 짝 중 하나도 안 맞으면
# `note()`가 「이 정정은 이제 필요 없다」고 찍는다. 안 그러면 원본이 갱신된 뒤에도
# 이 표가 남아 다음 사람을 헷갈리게 한다.
SKILL_TEXT_FIXES: dict[str, list[tuple[str, str]]] = {
    # 2026-11-25 기획자 — 되살린 고유기술은 SP 0으로 다시 쓴다(엔진 `freeUniqueSkill`). 옛 글 「두 번 사용할 수 있음」은 처음부터
    # 엔진과 달랐다 — 안 쓴 아군은 2회가 되지 않고(이미 쓴 아군만 되살린다) 제갈량 본인은 빠진다
    "차동풍": [
        ("모든 아군이 이번 게임에서 고유 스킬을 두 번 사용할 수 있음",
         "고유기술을 이미 쓴 아군 전원이 SP 0으로 한 번 더 쓸 수 있음 (제갈량 제외)"),
        ("All allies can use their unique skill twice this game.",
         "Every ally who has already used their unique skill can use it once more at SP 0 (except Zhuge Liang)."),
        ("Todos os aliados podem usar sua habilidade única duas vezes nesta partida.",
         "Todos os aliados que já usaram sua habilidade única podem usá-la mais uma vez com SP 0 (exceto Zhuge Liang)."),
        ("Todos os aliados podem usar a sua habilidade única duas vezes nesta partida.",
         "Todos os aliados que já usaram a sua habilidade única podem usá-la mais uma vez com SP 0 (exceto Zhuge Liang)."),
        ("全ての味方が、このゲーム中に固有スキルを2回使用できるようになる。",
         "固有スキルを使用済みの味方全員が、SP 0でもう1回使用できる（諸葛亮を除く）。"),
        ("本局中，所有我方單位的專屬技能可使用2次。",
         "已使用專屬技能的所有我方單位，可再以SP 0使用1次（諸葛亮除外）。"),
        ("本局中，所有我方单位的专属技能可使用2次。",
         "已使用专属技能的所有我方单位，可再以SP 0使用1次（诸葛亮除外）。"),
        ("Tutti gli alleati possono usare la propria abilità unica due volte in questa partita.",
         "Tutti gli alleati che hanno già usato la propria abilità unica possono usarla ancora una volta con SP 0 (escluso Zhuge Liang)."),
        ("Todos los aliados pueden usar su habilidad única dos veces en esta partida.",
         "Todos los aliados que ya usaron su habilidad única pueden usarla una vez más con SP 0 (excepto Zhuge Liang)."),
        ("Энэ тоглолтод бүх нөхөд өөрийн давхардаагүй ур чадвараа хоёр удаа ашиглаж чадна.",
         "Давхардаагүй ур чадвараа аль хэдийн ашигласан бүх нөхөд түүнийг SP 0-ээр дахин нэг удаа ашиглаж чадна (Чжугэ Лянаас бусад)."),
    ],
    # 2026-11-10 기획자 — 짝을 지정해 주유가 친다(옛 「피해 절반 + 대신 맞기」를 갈아 끼웠다)
    "고육지책": [
        ("아군 1명을 지정. 2.9일 동안 그가 받는 데미지가 절반이 됨, 모든 적군의 공격 데미지를 그가 대신 받음",
         "아군 1명을 지정. 주유가 그 아군을 치면 1일간 Critical 100% · 적의 공격 대상이 되지 않음"),
        ("Designate one ally. For 2.9 days, damage they take is halved, and they take all incoming enemy attack damage in place of the others.",
         "Designate one ally. When Zhou Yu strikes them, they get Critical 100% and cannot be targeted by enemies for 1 day."),
        ("Designe um aliado. Durante 2.9 dias, o dano que ele recebe é reduzido à metade, e ele recebe todo o dano de ataque de inimigos no lugar dos outros.",
         "Designe um aliado. Quando Zhou Yu o golpeia, ele tem Critical 100% e não pode ser alvo dos inimigos por 1 dia."),
        ("Designe um aliado. Durante 2.9 dias, o dano que sofre é reduzido a metade, e recebe todo o dano de ataque de inimigos no lugar dos outros.",
         "Designe um aliado. Quando Zhou Yu o golpeia, tem Critical 100% e não pode ser alvo dos inimigos durante 1 dia."),
        ("味方1体を指定する。2.9日間、その味方が受けるダメージが半分になり、全ての敵の攻撃ダメージを代わりに受ける。",
         "味方1体を指定。周瑜がその味方を打つと、1日間Critical 100%・敵の攻撃対象にならない。"),
        ("指定1名我方單位。2.9天內，該單位受到的傷害減半，並代替其餘我方單位承受敵軍全部攻擊傷害。",
         "指定1名我方單位。周瑜攻擊該單位後，1天內Critical 100%，且不會成為敵軍的攻擊目標。"),
        ("指定1名我方单位。2.9天内，该单位受到的伤害减半，并代替其余我方单位承受敌军全部攻击伤害。",
         "指定1名我方单位。周瑜攻击该单位后，1天内Critical 100%，且不会成为敌军的攻击目标。"),
        ("Designa un alleato. Per 2.9 giorni, il danno che subisce è dimezzato e assorbe al posto degli altri tutto il danno degli attacchi nemici.",
         "Designa un alleato. Quando Zhou Yu lo colpisce, ha Critical 100% e non può essere bersagliato dai nemici per 1 giorno."),
        ("Designa a un aliado. Durante 2.9 días, el daño que recibe se reduce a la mitad, y recibe en su lugar todo el daño de ataque de los enemigos.",
         "Designa a un aliado. Cuando Zhou Yu lo golpea, tiene Critical 100% y los enemigos no pueden elegirlo como objetivo durante 1 día."),
        ("1 нөхрийг зааж өг. 2.9 хоногийн турш түүний хүлээн авах хохирол хоёр дахин буурч, бусдын оронд бүх дайсны довтолгооны хохирлыг тэр хүлээн авна.",
         "1 нөхрийг зааж өг. Чжоу Юй түүнийг цохивол 1 өдөр Critical 100% болж, дайсны довтлох бай болохгүй."),
    ],
    # 2026-11-09 기획자 — 이동 + 공격 → 「책략까지」(명상 · 책략 · 아이템). 고유기술 · 일기토 · 설전은 안 된다. 횟수는 한 번 그대로. 설명은 짧게(11-10 기획자)
    "구호탄랑": [
        ("가장 가까운 차례의 적군 2명을 내 유닛처럼 컨트롤 (이동+공격)",
         "가장 턴이 가까운 적 2명을 각각 한 번씩 조종함"),
        ("Control the 2 enemies whose turns come next as if they were my own units (move + attack).",
         "Takes control of the 2 enemies whose turns come next, once each."),
        ("Controle os 2 inimigos com o próximo turno mais próximo como se fossem minhas unidades (mover + atacar).",
         "Controla uma vez cada um dos 2 inimigos com o turno mais próximo."),
        ("Controle os 2 inimigos com o turno mais próximo como se fossem as minhas unidades (mover + atacar).",
         "Controla uma vez cada um dos 2 inimigos com o turno mais próximo."),
        ("次に番が来る敵2体を、自分のユニットのように操作する(移動+攻撃)。",
         "番が最も近い敵2体を、それぞれ1回ずつ操る。"),
        ("將回合最接近的2名敵軍如同自己的單位般操控(可移動並攻擊)。",
         "操控回合最接近的2名敵軍，各一次。"),
        ("将回合最接近的2名敌军如同自己的单位般操控(可移动并攻击)。",
         "操控回合最接近的2名敌军，各一次。"),
        ("Controlla i 2 nemici il cui turno è più vicino come se fossero mie unità (movimento + attacco).",
         "Controlla una volta ciascuno i 2 nemici il cui turno è più vicino."),
        ("Controla a los 2 enemigos cuyo turno esté más próximo como si fueran mis unidades (mover + atacar).",
         "Controla una vez a cada uno de los 2 enemigos cuyo turno esté más próximo."),
        ("Ээлж хамгийн ойрхон ирэх 2 дайсныг өөрийн нэгж мэт удирдана (нүүх + довтлох).",
         "Ээлж хамгийн ойрхон 2 дайсныг тус бүр нэг удаа удирдана."),
    ],
    # 2026-11-09 기획자 — 전 적군 최대 HP 10% × 3 → 적 군주 줄 ±2 가로 전체에 불(터질 때 2 · 1일마다 2 · 4.9일). 아군도 태운다
    "화소연영": [
        ("2.9일 동안 1일마다 전 적군이 자신 최대 HP의 10%씩 감소",
         "적 King 위치를 기준으로, 4.9일동안 적군 진영에 불을 지름."),
        ("For 2.9 days, once per day, all enemies lose 10% of their maximum HP.",
         "Centered on the enemy King's position, sets the enemy camp on fire for 4.9 days."),
        ("Durante 2.9 dias, uma vez por dia, todos os inimigos perdem 10% do seu HP máximo.",
         "Com base na posição do King inimigo, incendeia o acampamento inimigo por 4.9 dias."),
        ("2.9日間、1日ごとに全ての敵の最大HPの10%が減少する。",
         "敵Kingの位置を基準に、4.9日間敵陣に火を放つ。"),
        ("2.9天內，每天所有敵軍損失其最大HP的10%。",
         "以敵方King的位置為基準，在敵軍陣營放火4.9天。"),
        ("2.9天内，每天所有敌军损失其最大HP的10%。",
         "以敌方King的位置为基准，在敌军阵营放火4.9天。"),
        ("Per 2.9 giorni, una volta al giorno, tutti i nemici perdono il 10% del loro HP massimo.",
         "Prendendo come riferimento la posizione del King nemico, appicca il fuoco all'accampamento nemico per 4.9 giorni."),
        ("Durante 2.9 días, una vez al día, todos los enemigos pierden 10% de su HP máximo.",
         "Tomando como referencia la posición del King enemigo, prende fuego al campamento enemigo durante 4.9 días."),
        ("2.9 хоногийн турш өдөр бүр бүх дайсан өөрийн дээд HP-гийн 10%-ийг алдана.",
         "Дайсны King-ийн байрлалыг төв болгон, дайсны хуаранд 4.9 хоног гал тавина."),
    ],
    # 2026-10-26 재설계 — 무작위 1명 → 시전할 때 지정한 1명(곽가 편에만 보인다)
    "유언계책": [
        ("시전 후, 곽가 사망하면, 이로부터 2.9일 후 적 군주 제외한 적 렌덤 1명 사망",
         "군주를 제외한 적 1명에게 표식을 남김. 곽가가 사망하면 2.9일 후 그 적이 사망. 표식은 상대에게 보이지 않음"),
        ("After casting, if Guo Jia dies, 2.9 days later one random enemy (excluding the enemy lord) dies.",
         "Marks one enemy other than the Lord. If Guo Jia dies, that enemy dies 2.9 days later. The mark is hidden from the opponent."),
        ("Após usar, se Guo Jia morrer, 2.9 dias depois um inimigo aleatório (exceto o lorde inimigo) morre.",
         "Marca um inimigo que não seja o lorde. Se Guo Jia morrer, esse inimigo morre 2.9 dias depois. A marca fica oculta para o adversário."),
        ("Depois de usar, se Guo Jia morrer, 2.9 dias depois um inimigo aleatório (exceto o senhor inimigo) morre.",
         "Marca um inimigo que não seja o senhor. Se Guo Jia morrer, esse inimigo morre 2.9 dias depois. A marca fica oculta para o adversário."),
        ("発動後、郭嘉が死亡した場合、その2.9日後に敵軍主以外の敵からランダムに1体が死亡する。",
         "君主以外の敵1体に印を付ける。郭嘉が死亡すると、その2.9日後にその敵が死亡する。印は相手には見えない。"),
        ("施展後，若郭嘉死亡，2.9天後敵方除君主外隨機1名單位死亡。",
         "在君主以外的1名敵人身上留下印記。郭嘉死亡後2.9天，該敵人死亡。印記對方看不見。"),
        ("施展后，若郭嘉死亡，2.9天后敌方除君主外随机1名单位死亡。",
         "在君主以外的1名敌人身上留下印记。郭嘉死亡后2.9天，该敌人死亡。印记对方看不见。"),
        ("Dopo il lancio, se Guo Jia muore, 2.9 giorni dopo un nemico casuale (escluso il signore nemico) muore.",
         "Marchia un nemico che non sia il signore. Se Guo Jia muore, quel nemico muore 2.9 giorni dopo. Il marchio è nascosto all'avversario."),
        ("Tras usarla, si Guo Jia muere, 2.9 días después un enemigo aleatorio (excepto el señor enemigo) muere.",
         "Marca a un enemigo que no sea el señor. Si Guo Jia muere, ese enemigo muere 2.9 días después. La marca queda oculta para el rival."),
        ("Ашигласны дараа Го Жиа нас барвал, үүнээс 2.9 хоногийн дараа дайсны эзнээс бусад санамсаргүй 1 дайсан нас барна.",
         "Эзнээс бусад 1 дайсанд тэмдэг үлдээнэ. Го Жиа нас барвал 2.9 хоногийн дараа тэр дайсан нас барна. Тэмдэг өрсөлдөгчид харагдахгүй."),
    ],
    "부저추신": [
        ("적의 SP 값을 1 내린다.", "적의 SP 값을 4 내린다."),
        ("Lowers the target enemy's SP by 1.", "Lowers the target enemy's SP by 4."),
        ("Reduz o SP do inimigo alvo em 1.", "Reduz o SP do inimigo alvo em 4."),
        ("Reduz o SP do inimigo-alvo em 1.", "Reduz o SP do inimigo-alvo em 4."),
        ("敵のSPを1下げる。", "敵のSPを4下げる。"),
        ("使敵方目標的SP降低1。", "使敵方目標的SP降低4。"),
        ("使敌方目标的SP降低1。", "使敌方目标的SP降低4。"),
        ("Riduce di 1 l'SP del nemico bersaglio.", "Riduce di 4 l'SP del nemico bersaglio."),
        ("Reduce en 1 el SP del enemigo objetivo.", "Reduce en 4 el SP del enemigo objetivo."),
        ("Дайсны SP-г 1-ээр бууруулна.", "Дайсны SP-г 4-ээр бууруулна."),
    ],
    # 2026-11-03 기획자 — HP 1 → 최대 HP의 20%(대회복과 같은 양)
    "한천감우": [
        ("자신 포함 주변 8방향에 있는 아군들이 HP 1씩 회복",
         "자신 포함 주변 8방향에 있는 아군들이 HP 회복 (최대 체력의 20%)"),
        ("Allies within the 8 surrounding tiles (including self) each recover 1 HP.",
         "Allies within the 8 surrounding tiles (including self) each recover 20% of their maximum HP."),
        ("Aliados nas 8 casas ao redor (incluindo eu) recuperam 1 HP cada.",
         "Aliados nas 8 casas ao redor (incluindo eu) recuperam 20% do HP máximo cada."),
        ("Os aliados nas 8 casas em redor (incluindo eu) recuperam 1 HP cada.",
         "Os aliados nas 8 casas em redor (incluindo eu) recuperam 20% do HP máximo cada."),
        ("自分を含む周囲8方向の味方がHPを1ずつ回復する。",
         "自分を含む周囲8方向の味方がHPを回復する(最大HPの20%)。"),
        ("自身及周圍8格內的我方單位各回復1點HP。",
         "自身及周圍8格內的我方單位各回復HP(最大HP的20%)。"),
        ("自身及周围8格内的我方单位各回复1点HP。",
         "自身及周围8格内的我方单位各回复HP(最大HP的20%)。"),
        ("Gli alleati nelle 8 caselle circostanti (me incluso) recuperano 1 HP ciascuno.",
         "Gli alleati nelle 8 caselle circostanti (me incluso) recuperano ciascuno il 20% dell'HP massimo."),
        ("Los aliados en las 8 casillas circundantes (incluyéndome) recuperan 1 HP cada uno.",
         "Los aliados en las 8 casillas circundantes (incluyéndome) recuperan cada uno el 20% del HP máximo."),
        ("Өөрийгөө оролцуулан эргэн тойрны 8 нүдэн дэх нөхдүүд тус бүр 1 HP сэргээнэ.",
         "Өөрийгөө оролцуулан эргэн тойрны 8 нүдэн дэх нөхдүүд тус бүр дээд HP-гийн 20%-ийг сэргээнэ."),
    ],
    # 2026-11-02 기획자 — 적 전체 MP 0 → 서서 자신과 적 전체가 게임 끝까지 책략 불가
    "신재조영 심재촉": [
        ("적군 전체의 MP를 0으로 만듦",
         "서서 자신과 적군 전체가 게임이 끝날 때까지 책략을 쓸 수 없음"),
        ("Reduces the MP of all enemies to 0.",
         "Xu Shu himself and all enemies cannot use tactics until the end of the game."),
        ("Reduz o MP de todos os inimigos a 0.",
         "O próprio Xu Shu e todos os inimigos não podem usar táticas até o fim do jogo."),
        ("敵全体のMPを0にする。",
         "徐庶自身と敵全体は、ゲーム終了まで策略を使えない。"),
        ("使所有敵軍的MP歸零。",
         "徐庶自身與所有敵軍直到遊戲結束都無法使用策略。"),
        ("使所有敌军的MP归零。",
         "徐庶自身与所有敌军直到游戏结束都无法使用策略。"),
        ("Riduce a 0 l'MP di tutti i nemici.",
         "Xu Shu stesso e tutti i nemici non possono usare tattiche fino alla fine della partita."),
        ("Reduce a 0 el MP de todos los enemigos.",
         "El propio Xu Shu y todos los enemigos no pueden usar tácticas hasta el final del juego."),
        ("Бүх дайсны MP-г 0 болгоно.",
         "Сюй Шу өөрөө болон бүх дайсан тоглоом дуустал арга ашиглаж чадахгүй."),
    ],
    # 2026-09-10 상향 — 1칸 → 자신 중심 3×3 성채. 원본(엑셀·sam_skills.csv)은
    # 여전히 「맵 중 1칸」이라, 열 언어 전부 여기서 갈아 끼운다.
    "수성지주": [
        ("맵 중 1칸에 0.9일마다 HP 1씩 회복되는 지형을 만듦",
         "자신을 중심으로 한 3×3칸에 0.9일마다 HP 1씩 회복되는 성채를 세움"),
        ("Creates a terrain on one tile of the map that restores 1 HP every 0.9 days.",
         "Raises a fortress on the 3x3 tiles centered on the caster that restores 1 HP every 0.9 days."),
        ("Cria um terreno em uma casa do mapa que restaura 1 HP a cada 0.9 dia.",
         "Ergue uma fortaleza nas 3x3 casas centradas no conjurador que restaura 1 HP a cada 0.9 dia."),
        ("Cria um terreno numa casa do mapa que restaura 1 HP a cada 0.9 dia.",
         "Ergue uma fortaleza nas 3x3 casas centradas no conjurador que restaura 1 HP a cada 0.9 dia."),
        ("マップ上の1マスに、0.9日ごとにHPを1回復する地形を作り出す。",
         "自身を中心とした3×3マスに、0.9日ごとにHPを1回復する城塞を築く。"),
        ("在地圖上的1格製造出每0.9天回復1點HP的地形。",
         "以自身為中心的3×3格上築起每0.9天回復1點HP的城塞。"),
        ("在地图上的1格制造出每0.9天回复1点HP的地形。",
         "以自身为中心的3×3格上筑起每0.9天回复1点HP的城塞。"),
        ("Crea su una casella della mappa un terreno che ripristina 1 HP ogni 0.9 giorni.",
         "Erige sulle 3x3 caselle centrate sul lanciatore una fortezza che ripristina 1 HP ogni 0.9 giorni."),
        ("Crea en una casilla del mapa un terreno que restaura 1 HP cada 0.9 días.",
         "Erige en las 3x3 casillas centradas en el lanzador una fortaleza que restaura 1 HP cada 0.9 días."),
        ("Газрын зураг дээрх 1 нүдэнд 0.9 хоног тутамд 1 HP сэргээдэг газар үүсгэнэ.",
         "Өөрийгөө төвд авсан 3x3 нүдэнд 0.9 хоног тутамд 1 HP сэргээдэг цайз босгоно."),
    ],
    # 2026-10-28 기획자 — 30% → 50%. 고사(창고 둘 중 하나 = 집안 재산의 절반)와도 맞는다
    "지곤상증": [
        ("모든 아군들의 HP 회복 (최대 체력의 30%)", "모든 아군들의 HP 회복 (최대 체력의 50%)"),
        ("All allies recover HP (30% of their maximum HP).", "All allies recover HP (50% of their maximum HP)."),
        ("Todos os aliados recuperam HP (30% do HP máximo).", "Todos os aliados recuperam HP (50% do HP máximo)."),
        ("全ての味方がHPを回復する(最大HPの30%)。", "全ての味方がHPを回復する(最大HPの50%)。"),
        ("所有我方單位回復HP(最大HP的30%)。", "所有我方單位回復HP(最大HP的50%)。"),
        ("所有我方单位回复HP(最大HP的30%)。", "所有我方单位回复HP(最大HP的50%)。"),
        ("Tutti gli alleati recuperano HP (30% dell'HP massimo).", "Tutti gli alleati recuperano HP (50% dell'HP massimo)."),
        ("Todos los aliados recuperan HP (30% del HP máximo).", "Todos los aliados recuperan HP (50% del HP máximo)."),
        ("Бүх нөхөд HP сэргээнэ (дээд HP-гийн 30%).", "Бүх нөхөд HP сэргээнэ (дээд HP-гийн 50%)."),
    ],
    # 2026-10-30 기획자: 최대 HP ×2 · 지금 HP 그대로 → ×1.5 · 가득 채움
    # 2026-11-09 기획자: 아군 지정 · ×1.5 → **자신만 · HP 전부 회복** — 다 죽어 가는 아군에게 걸면 「1.5배로 부활」이라 3대4가 됐다
    "세한지송백": [
        ("아군을 선택. 이번 게임동안 최대 HP가 2배가 됨. 현재 HP는 그대로", "자신의 HP가 전부 회복된다."),
        ("Choose an ally. For the rest of this game, their maximum HP is doubled; current HP stays the same.", "Fully restores own HP."),
        ("Escolha um aliado. Pelo resto desta partida, o HP máximo dele é dobrado; o HP atual permanece o mesmo.", "Recupera todo o próprio HP."),
        ("Escolha um aliado. Pelo resto desta partida, o HP máximo dele fica duplicado; o HP atual mantém-se igual.", "Recupera todo o próprio HP."),
        ("味方を1体選ぶ。今回のゲームの間、その最大HPが2倍になる。現在のHPはそのまま。", "自身のHPが全回復する。"),
        ("選擇1名我方單位。本局中，其最大HP變為2倍，當前HP不變。", "自身HP全部回復。"),
        ("选择1名我方单位。本局中，其最大HP变为2倍，当前HP不变。", "自身HP全部回复。"),
        ("Scegli un alleato. Per il resto di questa partita, il suo HP massimo raddoppia; l'HP attuale resta invariato.", "Ripristina del tutto il proprio HP."),
        ("Elige a un aliado. Por el resto de esta partida, su HP máximo se duplica; el HP actual permanece igual.", "Recupera todo su propio HP."),
        ("Нэг нөхрийг сонго. Энэ тоглолтын туршид түүний дээд HP хоёр дахин нэмэгдэнэ; одоогийн HP хэвээр үлдэнэ.", "Өөрийн HP бүрэн сэргэнэ."),
    ],
}


# ────────────────────────────────────────────────────────────────
# 고유기술 재설계 — **기술 자체를 갈아 끼운 것** (2026-09-25)
# ────────────────────────────────────────────────────────────────
#
# 위 두 표는 원본의 **오기**를 바로잡는 것이고, 이것은 기획자가 기술을 **바꾼** 것이다.
# 이름이 바뀌면 id(로마자 슬러그)도 바뀌어 `sam_skills.csv`의 이름·효과·유래 열
# 언어가 **하나도 안 붙는다**(그 표는 id로 잇는다). 그래서 이름·한자·효과 서술(엑셀)과
# 열 언어(CSV) 셋을 여기서 한 벌로 들고 간다.
#
# 키는 **엑셀에 적힌 옛 이름**이다. `SKILL_EFFECTS`·`SKILL_CAST_DELAY`는 새 이름으로 적는다.
#
# ★ **원본이 따라오면 스스로 알린다** — 엑셀에 옛 이름이 없으면 「엑셀이 갱신됐다」,
# CSV에 새 id가 있으면 「CSV가 갱신됐다」고 찍는다. 그때 이 항목을 지운다.
SKILL_REDESIGNS: dict[str, dict] = {
    # 조조 — 「화용도 의석조조」(사망 시 1회 부활) → 「영웅론」(적 1명 고유기술 봉인).
    # 옛 기술은 관우가 주인공인 일화라 조조가 무엇을 해내는 기술이 아니었다.
    # 봉인은 게임 끝까지 · 시전 중이면 무산 · 고유기술이 남은 적만 지정(기획자 확정).
    "화용도 의석조조": {
        "name": "영웅론",
        "hanja": "英雄論",
        "text": "고유기술이 남은 적 1명을 지정. 게임이 끝날 때까지 그 적은 고유기술을 쓸 수 없음. 시전 중이면 무산됨",
        "nameI18n": {
            "ko": "영웅론", "en": "Yeong-ung-ron", "pt_BR": "Yeong-ung-ron", "pt_PT": "Yeong-ung-ron",
            "ja": "英雄論", "zh_Hant": "英雄論", "zh_Hans": "英雄论",
            "it": "Yeong-ung-ron", "es_419": "Yeong-ung-ron", "mn": "Ён-ун-рон",
        },
        "textI18n": {
            "ko": "고유기술이 남은 적 1명을 지정. 게임이 끝날 때까지 그 적은 고유기술을 쓸 수 없음. 시전 중이면 무산됨",
            "en": "Choose one enemy that still has its unique skill. That enemy cannot use its unique skill until the end of the game. If it is casting one, the cast fizzles.",
            "pt_BR": "Escolha um inimigo que ainda tenha a habilidade única. Até o fim do jogo, esse inimigo não pode usar a habilidade única. Se estiver conjurando, a conjuração é anulada.",
            "pt_PT": "Escolha um inimigo que ainda tenha a habilidade única. Até ao fim do jogo, esse inimigo não pode usar a habilidade única. Se estiver a conjurá-la, a conjuração é anulada.",
            "ja": "固有技が残っている敵1体を指定する。ゲーム終了までその敵は固有技を使えない。発動待機中なら不発に終わる。",
            "zh_Hant": "指定1名尚未用盡固有技的敵人。直到遊戲結束，該敵人都無法使用固有技。若正在施展，則施展落空。",
            "zh_Hans": "指定1名尚未用尽固有技的敌人。直到游戏结束，该敌人都无法使用固有技。若正在施展，则施展落空。",
            "it": "Scegli un nemico che abbia ancora la sua abilità unica. Fino alla fine della partita quel nemico non può usarla. Se la sta lanciando, il lancio svanisce.",
            "es_419": "Elige a un enemigo que aún tenga su habilidad única. Hasta el final del juego, ese enemigo no puede usarla. Si la está lanzando, el lanzamiento se desvanece.",
            "mn": "Өвөрмөц ур чадвар нь үлдсэн 1 дайсныг сонгоно. Тоглоом дуустал тэр дайсан өвөрмөц ур чадвараа ашиглаж чадахгүй. Хэрэв ашиглаж байгаа бол талаар өнгөрнө.",
        },
        "origin": {
            "ko": "[정사(영웅 문답과 떨어뜨린 수저) + 연의 창작(청매자주의 무대)] 허도에 몸을 의탁한 유비는 채소밭이나 가꾸며 큰 뜻이 없는 사람처럼 지냈다. 조조는 그를 불러 푸른 매실에 술을 데우며 천하의 영웅이 누구냐고 물었고, 유비가 꼽는 이름을 하나하나 깎아내린 끝에 말했다. \"지금 천하의 영웅은 오직 그대와 이 조조뿐이오.\" 유비는 들고 있던 수저를 떨어뜨렸다. 감춰 둔 뜻을 꿰뚫린 자는 더는 제 뜻대로 움직일 수 없었다.",
            "en": "[Official History (the talk of heroes and the dropped chopsticks) + Romance of the Three Kingdoms — literary invention (the green plums and warmed wine)] Sheltering under Cao Cao in Xuchang, Liu Bei tended a vegetable garden as if he had no ambitions at all. Cao Cao invited him over green plums and warmed wine and asked who the heroes of the realm were. One by one he tore down every name Liu Bei offered, then said: \"The only heroes under heaven today are you and I.\" Liu Bei dropped his chopsticks. A man whose hidden purpose has been seen through can no longer move as he pleases.",
            "pt_BR": "[História oficial (a conversa sobre heróis e os hashis derrubados) + Romance dos Três Reinos — invenção literária (as ameixas verdes e o vinho aquecido)] Abrigado sob Cao Cao em Xuchang, Liu Bei cuidava de uma horta como se não tivesse ambição alguma. Cao Cao o convidou para ameixas verdes e vinho aquecido e perguntou quem eram os heróis do reino. Derrubou um a um os nomes que Liu Bei citava e então disse: \"Hoje, os únicos heróis sob o céu são você e eu.\" Liu Bei deixou cair os hashis. Quem tem o propósito oculto desvendado já não pode agir como quer.",
            "pt_PT": "[História oficial (a conversa sobre heróis e os pauzinhos derrubados) + Romance dos Três Reinos — invenção literária (as ameixas verdes e o vinho aquecido)] Abrigado sob Cao Cao em Xuchang, Liu Bei cuidava de uma horta como se não tivesse ambição nenhuma. Cao Cao convidou-o para ameixas verdes e vinho aquecido e perguntou-lhe quem eram os heróis do reino. Derrubou um a um os nomes que Liu Bei citava e depois disse: \"Hoje, os únicos heróis sob o céu sois vós e eu.\" Liu Bei deixou cair os pauzinhos. Quem vê o seu propósito oculto desvendado já não pode agir a seu bel-prazer.",
            "ja": "[正史（英雄問答と取り落とした箸）＋演義（創作、青梅と温めた酒の舞台）] 許都で曹操に身を寄せた劉備は、畑を耕して大志などない者のように過ごしていた。曹操は彼を招き、青梅を肴に酒を温めながら天下の英雄は誰かと問うた。劉備が挙げる名を一つずつ退けたのち、曹操は言った。「今、天下の英雄は、君と操のみだ」。劉備は手にした箸を取り落とした。隠した志を見抜かれた者は、もはや思うままには動けない。",
            "zh_Hant": "[正史（論英雄與失匕箸）＋演義（文學創作，青梅煮酒之景）] 寄身許都的劉備終日種菜，彷彿胸無大志。曹操邀他青梅煮酒，問天下英雄為誰，把劉備所舉之名一一駁倒，然後說道：「今天下英雄，惟使君與操耳。」劉備手中匕箸應聲而落。心志被看穿的人，再也無法隨心而動。",
            "zh_Hans": "[正史（论英雄与失匕箸）＋演义（文学创作，青梅煮酒之景）] 寄身许都的刘备终日种菜，仿佛胸无大志。曹操邀他青梅煮酒，问天下英雄为谁，把刘备所举之名一一驳倒，然后说道：「今天下英雄，惟使君与操耳。」刘备手中匕箸应声而落。心志被看穿的人，再也无法随心而动。",
            "it": "[Storia ufficiale (Sanguozhi) (il discorso sugli eroi e le bacchette cadute) + Romanzo dei Tre Regni — invenzione letteraria (le prugne verdi e il vino scaldato)] Ospite di Cao Cao a Xuchang, Liu Bei coltivava un orto come se non avesse alcuna ambizione. Cao Cao lo invitò a prugne verdi e vino scaldato e gli chiese chi fossero gli eroi del regno. Demolì uno per uno i nomi proposti da Liu Bei, poi disse: «Oggi gli unici eroi sotto il cielo siete voi e io.» A Liu Bei caddero le bacchette. Chi ha visto smascherato il proprio intento nascosto non può più muoversi a suo piacimento.",
            "es_419": "[Historia oficial (la charla sobre héroes y los palillos caídos) + Romance de los Tres Reinos — invención literaria (las ciruelas verdes y el vino tibio)] Refugiado bajo Cao Cao en Xuchang, Liu Bei cuidaba una huerta como si no tuviera ambición alguna. Cao Cao lo invitó a ciruelas verdes y vino tibio y le preguntó quiénes eran los héroes del reino. Echó abajo uno por uno los nombres que Liu Bei ofrecía y luego dijo: «Hoy los únicos héroes bajo el cielo son usted y yo.» A Liu Bei se le cayeron los palillos. Quien ve descubierto su propósito oculto ya no puede moverse a su antojo.",
            "mn": "[Албан түүх(баатрын яриа ба унагасан савх) + Романы зохиомол(ногоон чавга, халаасан дарсны дүр зураг)] Сюйчанд Цао Цаод хоргодсон Лю Бэй том зорилгогүй хүн мэт хүнсний ногоо тарьж суув. Цао Цао түүнийг урьж, ногоон чавгатай дарс халаан, тэнгэр доорх баатар хэн бэ гэж асуув. Лю Бэйн нэрлэсэн хүн бүрийг нэг нэгээр нь няцаасны эцэст хэлэв: \"Одоо тэнгэр доорх баатар гэвэл зөвхөн та бид хоёр л байна.\" Лю Бэй барьж байсан савхаа унагав. Нууж байсан зорилгоо тайлуулсан хүн цаашид хүссэнээрээ хөдөлж чадахгүй.",
        },
    },
}


_REDESIGNED: set[str] = set()
"""이번 추출에서 실제로 갈아 끼운 옛 이름들 — 「엑셀이 갱신됐다」를 알리는 데 쓴다."""


def apply_skill_redesign_row(row: dict) -> None:
    """엑셀 한 행의 이름·한자·효과 서술을 재설계로 갈아 끼운다.
    `extract_skills()`가 id를 만들기 **전에** 부른다 — id가 새 이름에서 나와야 한다."""
    new = SKILL_REDESIGNS.get(row["name"])
    if not new:
        return
    note(f"[스킬] '{row['name']}' → '{new['name']}({new['hanja']})' 재설계 — 이름·효과를 "
         f"SKILL_REDESIGNS에서 가져온다 (원본 엑셀은 아직 옛 기술이다)")
    _REDESIGNED.add(row["name"])
    row["name"], row["hanja"], row["text"] = new["name"], new["hanja"], new["text"]


def attach_skill_redesigns(skills: list[dict]) -> None:
    """재설계된 기술에 열 언어 이름·효과·유래를 붙인다. `attach_skill_lore()` **뒤**에 부른다.

    CSV가 새 id로 이미 채워 두었다면 **덮지 않고** 알린다 — 그때가 이 표를 지울 때다."""
    for old, new in SKILL_REDESIGNS.items():
        if old not in _REDESIGNED:
            note(f"[스킬] 엑셀에 '{old}'이(가) 더는 없다 — 원본이 갱신됐다면 SKILL_REDESIGNS에서 지운다")
            continue
        target = next((s for s in skills if s["name"] == new["name"]), None)
        if target is None:
            fail(f"[스킬] 재설계한 '{new['name']}'을(를) 스킬 목록에서 찾지 못했다")
            continue
        for field in ("nameI18n", "textI18n", "origin"):
            if field in target:
                note(f"[스킬] '{new['name']}'의 {field}를 CSV가 이미 채웠다 — "
                     f"SKILL_REDESIGNS의 번역을 지울 때다")
                continue
            target[field] = dict(new[field])


def apply_skill_text_fixes(skills: list[dict]) -> None:
    """`text`와 `textI18n` 열 언어에 위 짝을 적용한다. `attach_skill_lore()` **뒤**에
    불러야 한다 — 그 전에는 `textI18n`이 아직 안 붙어 있다."""
    for name, pairs in SKILL_TEXT_FIXES.items():
        target = next((s for s in skills if s["name"] == name), None)
        if target is None:
            fail(f"[스킬] SKILL_TEXT_FIXES의 '{name}'에 대응하는 스킬이 없다")
            continue
        table = dict(pairs)
        hits = 0
        if target.get("text") in table:
            target["text"] = table[target["text"]]
            hits += 1
        for lang, val in (target.get("textI18n") or {}).items():
            if val in table:
                target["textI18n"][lang] = table[val]
                hits += 1
        if hits:
            note(f"[스킬] '{name}' 효과 서술을 {hits}건 정정 — 원본(엑셀·sam_skills.csv)이 "
                 f"밸런스 변경을 아직 안 따라왔다")
        else:
            note(f"[스킬] '{name}' 효과 서술 정정이 한 건도 안 걸렸다 — 원본이 갱신됐다면 "
                 f"SKILL_TEXT_FIXES에서 지운다")


# 고유기술 지속 일수를 고친 것 (2026-11-10 기획자) — 효과(위 표)의 duration과 함께 설명의 숫자를 열 언어 전부 바꾼다.
# 문장은 그대로이고 숫자만 다르므로 번역 짝을 늘어놓지 않는다. 원본(엑셀 · sam_skills.csv)이 새 숫자를 따라오면 스스로 알린다.
SKILL_DURATION_TEXT: dict[str, tuple[str, str]] = {
    "간뇌도지": ("2.9", "3.9"), "변화무쌍": ("2.9", "3.9"),
    "백기겁위영": ("1.9", "2.9"), "백의도강": ("1.9", "2.9"), "단기도강": ("1.9", "2.9"), "가후지책": ("1.9", "2.9"),
    "백보천양": ("1.9", "2.9"),
}


def apply_skill_duration_text(skills: list[dict]) -> None:
    """`SKILL_DURATION_TEXT` — 설명(`text` · `textI18n`)의 일수를 바꾼다. `apply_skill_text_fixes()` 뒤에 부른다."""
    for name, (old, new) in SKILL_DURATION_TEXT.items():
        target = next((s for s in skills if s["name"] == name), None)
        if target is None:
            fail(f"[스킬] SKILL_DURATION_TEXT의 '{name}'에 대응하는 스킬이 없다")
            continue
        texts = [("text", target.get("text"))] + [(lang, v) for lang, v in (target.get("textI18n") or {}).items()]
        missing = [k for k, v in texts if not v or old not in v]
        if missing:
            already = all(v and new in v for k, v in texts if k in missing)
            if already:
                note(f"[스킬] '{name}' 설명이 이미 {new}일이다 — 원본이 따라왔으면 SKILL_DURATION_TEXT에서 지운다")
            else:
                fail(f"[스킬] '{name}' 설명에 {old}이 없는 언어: {', '.join(missing)}")
            continue
        target["text"] = target["text"].replace(old, new)
        for lang in list((target.get("textI18n") or {}).keys()):
            val = target["textI18n"][lang].replace(old, new)
            # 포르투갈어는 2 미만이 단수(1.9 dia)라 2를 넘으면 복수로 — 「2.9 dia」가 남았다(2026-11-10)
            if lang.startswith("pt") and float(old) < 2 <= float(new):
                val = re.sub(rf"{re.escape(new)} dia(?!s)", f"{new} dias", val)
            target["textI18n"][lang] = val
        note(f"[스킬] '{name}' 설명의 지속 {old}일 → {new}일 ({len(texts)}건)")


# 고유기술 SP 코스트 (GDD §3.6)
SP_COST = {"S": 6, "A": 5, "B": 4, "E": 7}

# 등급 환산 점수 (GDD §7)
GRADE_SCORE = {"S": 10, "A": 8, "B": 6, "C": 4, "D": 2, "E": 0}


def fix_name(n: str) -> str:
    return NAME_FIXES.get(n, n)


# ────────────────────────────────────────────────────────────────
# 설명문의 시간 표기 (GDD §2·§3.3) — 2026-08-07 확정
# ────────────────────────────────────────────────────────────────
#
# `time`은 엔진의 내부 단위다. 엑셀 스킬 시트와 아래 TACTICS는 원문 그대로
# "time 190 동안"이라고 적혀 있는데, **플레이어에게는 일(日)로만 보여준다.**
# time 100 = 게임 내 1일이므로 100으로 나누면 된다.
#
# 원문을 고치지 않고 출력 직전에 바꾸는 이유:
#   · 엑셀은 읽기 전용이라 애초에 손댈 수 없다
#   · TACTICS는 PPT 원문을 그대로 옮긴 것이라 대조할 때 원문형이 편하다
# 그래서 `time` 표기는 데이터 소스에만 남고, 생성물과 화면에는 나오지 않는다.

TIME_PER_DAY = 100

# 뒤의 「마다」는 붙여 쓰므로 같이 먹는다 ("time 200 마다" → "2일마다").
# 「동안」·「안에」·「후」는 띄어 쓰는 자리라 공백을 남긴 채 놔둔다.
_TIME_RE = re.compile(r"\btime\s*(\d+)(\s*마다)?")

# 대기시간 증감. WT는 절대시간과 **같은 단위**라 100 = 1일로 똑같이 나눈다.
# 영문 "waiting time"이 설명문에만 남아 있어 `WT`로 통일한다 — GDD §2 용어표,
# §3.7 책략표, 유닛 타일의 세 번째 바가 전부 `WT`다. 플레이어가 설명에서 읽은 말과
# 화면에서 보는 바의 이름이 같아야 한다.
_WT_RE = re.compile(r"\bwaiting\s+time\s*([+\-])\s*(\d+)")

MINUS = "−"      # − (U+2212). GDD 표기와 맞춘다. ASCII 하이픈은 폭이 달라 섞이면 눈에 띈다


def _days(n: int) -> str:
    """100 → "1", 190 → "1.9", 50 → "0.5". 소수점은 필요할 때만 남긴다."""
    return f"{n / TIME_PER_DAY:g}"


def to_days(text: str) -> str:
    """설명문의 `time N` · `waiting time ±N`을 일(日) 표기로 바꾼다."""
    text = _WT_RE.sub(
        lambda m: f"WT {MINUS if m.group(1) == '-' else '+'}{_days(int(m.group(2)))}일",
        text,
    )
    return _TIME_RE.sub(
        lambda m: f"{_days(int(m.group(1)))}일" + ("마다" if m.group(2) else ""),
        text,
    )


# ────────────────────────────────────────────────────────────────
# 한글 → 로마자 슬러그 (표시명이 바뀌어도 id는 유지되도록 분리)
# ────────────────────────────────────────────────────────────────

CHO = ["g", "kk", "n", "d", "tt", "r", "m", "b", "pp", "s", "ss", "",
       "j", "jj", "ch", "k", "t", "p", "h"]
JUNG = ["a", "ae", "ya", "yae", "eo", "e", "yeo", "ye", "o", "wa", "wae",
        "oe", "yo", "u", "wo", "we", "wi", "yu", "eu", "ui", "i"]
JONG = ["", "k", "k", "k", "n", "n", "n", "t", "l", "k", "m", "p", "l", "l",
        "l", "l", "m", "p", "p", "t", "t", "ng", "t", "t", "k", "t", "p", "t"]


def romanize(text: str) -> str:
    """음절 단위 개정 로마자 표기. 결정적이며 표음 동화는 적용하지 않는다."""
    parts: list[str] = []
    for ch in text:
        code = ord(ch)
        if 0xAC00 <= code <= 0xD7A3:
            idx = code - 0xAC00
            parts.append(CHO[idx // 588] + JUNG[(idx % 588) // 28] + JONG[idx % 28])
        elif ch.isalnum():
            parts.append(ch.lower())
    slug = "-".join(p for p in parts if p)
    return re.sub(r"-{2,}", "-", slug).strip("-")


# ────────────────────────────────────────────────────────────────
# 최소 xlsx 리더
# ────────────────────────────────────────────────────────────────

def col_index(ref: str) -> int:
    n = 0
    for ch in re.match(r"([A-Z]+)", ref).group(1):
        n = n * 26 + (ord(ch) - 64)
    return n - 1


class Workbook:
    def __init__(self, path: Path):
        self.z = zipfile.ZipFile(path)
        # 공유 문자열 표는 **없을 수 있다.** 엑셀이 쓴 통에는 늘 있지만, 문자열을
        # 셀 안에 그대로 적는(`inlineStr`) 도구가 만든 통에는 이 항목 자체가 없다
        # — `docs/대장간 장비.xlsx`가 그렇다. 없으면 빈 표로 두고 `inlineStr`
        # 갈래가 값을 낸다.
        try:
            self.shared = [
                "".join(t.text or "" for t in si.iter(NS + "t"))
                for si in ET.fromstring(self.z.read("xl/sharedStrings.xml")).findall(NS + "si")
            ]
        except KeyError:
            self.shared = []
        rels = {
            r.get("Id"): r.get("Target")
            for r in ET.fromstring(self.z.read("xl/_rels/workbook.xml.rels"))
        }
        self.sheets: dict[str, str] = {}
        for sh in ET.fromstring(self.z.read("xl/workbook.xml")).iter(NS + "sheet"):
            target = rels[sh.get(REL + "id")].lstrip("/")
            self.sheets[sh.get("name")] = target if target.startswith("xl/") else "xl/" + target

    def cells(self, sheet_name: str) -> dict[str, str]:
        """{'A1': '값'} 형태. 빈 셀은 포함하지 않는다."""
        root = ET.fromstring(self.z.read(self.sheets[sheet_name]))
        out: dict[str, str] = {}
        for c in root.iter(NS + "c"):
            v = c.find(NS + "v")
            if c.get("t") == "s":
                val = self.shared[int(v.text)] if v is not None else ""
            elif c.get("t") == "inlineStr":
                val = "".join(x.text or "" for x in c.iter(NS + "t"))
            else:
                val = v.text if v is not None else ""
            val = unicodedata.normalize("NFC", (val or "")).strip()
            if val:
                out[c.get("r")] = val
        return out

    def rows(self, sheet_name: str) -> list[list[str]]:
        root = ET.fromstring(self.z.read(self.sheets[sheet_name]))
        out: list[list[str]] = []
        for row in root.iter(NS + "row"):
            cells: dict[int, str] = {}
            for c in row.findall(NS + "c"):
                v = c.find(NS + "v")
                if c.get("t") == "s":
                    val = self.shared[int(v.text)] if v is not None else ""
                elif c.get("t") == "inlineStr":
                    val = "".join(x.text or "" for x in c.iter(NS + "t"))
                else:
                    val = v.text if v is not None else ""
                val = unicodedata.normalize("NFC", (val or "")).strip()
                if val:
                    cells[col_index(c.get("r"))] = val
            out.append([cells.get(i, "") for i in range(max(cells) + 1)] if cells else [])
        return out


# ────────────────────────────────────────────────────────────────
# 기물 마스크 (GDD §3.2, 2026-07-31 확정)
# ────────────────────────────────────────────────────────────────

ORTH = [(1, 0), (-1, 0), (0, 1), (0, -1)]
DIAG = [(1, 1), (1, -1), (-1, 1), (-1, -1)]
ALL8 = ORTH + DIAG
KNIGHT = [(1, 2), (-1, 2), (1, -2), (-1, -2), (2, 1), (2, -1), (-2, 1), (-2, -1)]


def ray(dirs, n):
    return [(dx * k, dy * k) for dx, dy in dirs for k in range(1, n + 1)]


def diamond(n):
    """맨해튼 거리 1~n 마름모 (원점 제외)."""
    return [(x, y) for x in range(-n, n + 1) for y in range(-n, n + 1) if 0 < abs(x) + abs(y) <= n]


# Pawn은 2026-09-22에 「직교 1~2칸 · 최대 2명」에서 「원거리 — 마름모 ≤2 · 1명」으로 바뀌었다
# (위협 범위 33 → 37). 두 대상 공격이 태학 증폭+의 충전 둘을 한 번에 다 쓰던 문제가 함께 없어졌다.
PIECES = {
    "King":   dict(move=ALL8,         blocked=False, attack=ALL8,         targets=1, threat=25),
    "Rock":   dict(move=ray(ORTH, 4), blocked=True,  attack=DIAG,         targets=1, threat=41),
    "Bishop": dict(move=ray(DIAG, 4), blocked=True,  attack=ORTH,         targets=1, threat=37),
    "Knight": dict(move=KNIGHT,       blocked=False, attack=ORTH,         targets=1, threat=25),
    "Queen":  dict(move=ray(ALL8, 3), blocked=True,  attack=[(0, 1), (0, -1)], targets=1, threat=39),
    "Pawn":   dict(move=ALL8,         blocked=False, attack=diamond(2),  targets=1, threat=37),
}


SKILL_ART_PENDING: set[str] = set()   # 영웅론(2026-09-25)은 그림이 다 들어와 뺐다
"""그림(라벨·장면 넉 장)을 **기다리는 중인** 기술. 없어도 빌드를 막지 않고 알리기만 한다.

재설계(`SKILL_REDESIGNS`)로 새 기술이 생기면 그림은 기획자가 뒤따라 만든다 — 그 사이에
`npm run extract`가 막히면 효과 작업까지 멈춘다. **그림이 들어오면 스스로 알린다** —
그때 여기서 뺀다(빼야 다음에 이름이 어긋났을 때 다시 빌드가 막힌다)."""

SKILL_ART_RETIRED = {"화용도의석조조"}
"""재설계로 **없어진** 기술의 그림 이름(공백 제거). 남아 있어도 빌드를 막지 않고 치우라고 알린다."""


def check_skill_art(skills: list[dict], by_name: dict) -> None:
    """
    `assets/icons/skills/label/` 고유기술 라벨을 스킬 데이터와 대조한다 (2026-08-03 추가).
    2026-09-15에 `SpecialSkills/` 바로 아래에서 `label/`로 옮겨졌고, 같은 날 붙은
    **기술 장면(`actionbook/`)도 여기서 함께 본다** — 아래 `check_skill_action`.

    파일명 규약(기획자 지정): `장수이름 기술이름.jpg`.
    마지막 띄어쓰기 앞이 보유자, 뒤가 기술명이다. 여러 장수가 공유하는 A·B급 기술은
    이름을 쉼표로 잇고 마지막 이름 뒤에 띄어쓰기 + 기술명.

    **기술명에 공백이 있는 3종**(신재조영 심재촉 · 인중여포 마중적토, 옛 화용도 의석조조)은
    이 규약과 충돌한다. 실제 파일은 공백을 지워 붙여 쓰므로 **양쪽 다 공백을 지우고** 비교한다.

    **화면이 이 이미지를 쓰기 시작했으므로(2026-08-04, 전투 씬 3차) 어긋나면 빌드를 막는다.**
    이름이 어긋난 기술은 발동 연출에서 배너가 빠져 글자만 뜬다. 어긋난 항목은 하나씩
    안내로 남기고, 하나라도 있으면 마지막에 검증 실패로 올린다 — 초상화 대조와 같은 강도다.
    폴더 자체가 없으면(에셋은 리포에 없다) 예전처럼 조용히 건너뛴다.
    """
    if not SKILL_ART.is_dir():
        note(f"[연출] {SKILL_ART} 를 찾을 수 없어 대조를 건너뛴다")
        return

    files = sorted(p for p in SKILL_ART.iterdir() if p.suffix.lower() in {".jpg", ".jpeg", ".png"})
    if not files:
        note(f"[연출] {SKILL_ART} 가 비어 있어 대조를 건너뛴다")
        return

    squash = lambda s: s.replace(" ", "")                       # noqa: E731
    by_squashed = {squash(s["name"]): s for s in skills}
    id_to_name = {o["id"]: o["name"] for o in by_name.values()}
    seen: set[str] = set()
    problems = 0

    for path in files:
        stem = unicodedata.normalize("NFC", path.stem)
        if " " not in stem:
            note(f"[연출] '{path.name}' — 띄어쓰기가 없어 보유자/기술명을 나눌 수 없다")
            problems += 1
            continue

        who, skill_name = stem.rsplit(" ", 1)
        skill = by_squashed.get(squash(skill_name))
        if skill is None and squash(skill_name) in SKILL_ART_RETIRED:
            note(f"[연출] '{path.name}' — 재설계로 없어진 기술이다. 치워도 된다")
            continue
        if skill is None:
            note(f"[연출] '{path.name}' — '{skill_name}' 이라는 고유기술이 없다")
            problems += 1
            continue
        seen.add(skill["id"])

        if "." in who:
            note(f"[연출] '{path.name}' — 이름 구분자가 쉼표가 아닌 곳이 있다")
            problems += 1
        listed = {n.strip() for n in who.replace(".", ",").split(",") if n.strip()}
        actual = {id_to_name[h] for h in skill["holders"] if h in id_to_name}
        for extra in sorted(listed - actual):
            hint = f" ('{NAME_FIXES[extra]}' 인가?)" if extra in NAME_FIXES else ""
            note(f"[연출] 「{skill['name']}」 — 파일에만 있는 이름 '{extra}'{hint}")
            problems += 1
        for miss in sorted(actual - listed):
            note(f"[연출] 「{skill['name']}」 — 파일명에 빠진 이름 '{miss}'")
            problems += 1

    for orphan in sorted(s["name"] for s in skills if s["id"] not in seen):
        if orphan in SKILL_ART_PENDING:
            note(f"[연출] 「{orphan}」 의 라벨을 기다리는 중 — 들어오기 전까지 배너 없이 글자만 뜬다")
            continue
        note(f"[연출] 「{orphan}」 의 이미지가 없다")
        problems += 1
    for arrived in sorted(s["name"] for s in skills if s["id"] in seen and s["name"] in SKILL_ART_PENDING):
        note(f"[연출] 「{arrived}」 의 라벨이 들어왔다 — 장면까지 다 들어왔으면 SKILL_ART_PENDING에서 뺀다")

    note(f"[연출] 이미지 {len(files)}장 / 고유기술 {len(skills)}종 — "
         + ("어긋남 없음" if problems == 0 else f"확인할 것 {problems}건"))
    if problems:
        fail(f"[연출] 연출 이미지가 {problems}건 어긋난다 — 위 안내 참조 "
             f"(화면이 이 이미지를 쓰므로 어긋나면 배너가 빠진다)")

    check_skill_action(skills)


SKILL_ACTION_FRAMES = 4
"""기술 장면 칸 수 — `tools/build_portraits.py`의 `ACTION_FRAMES`와 같다."""


def check_skill_action(skills: list[dict]) -> None:
    """
    `assets/icons/skills/actionbook/{기술명}/{기술명}_{1..4}` 기술 장면을 대조한다 (2026-09-15).

    고유기술 연출 2단이 이 넉 장을 1초·0.5초·0.5초·1초로 넘긴다(`client/src/ui/skillFx.ts`).
    폴더 이름은 기술명에서 공백을 뺀 것이다(라벨과 같은 규칙). 확장자는 png·jpg가 섞여
    있어 가리지 않고, 그림이 아닌 파일(기획자의 작업 파일 등)은 세지 않는다.

    **처음 대조에서 1건이 어긋났다** — 폴더가 「병기신속」이었다(데이터는 「병귀신속」).
    기획자가 폴더 이름을 고쳤다. 어긋나면 그 기술의 2단이 빈 종이로 3초 흐른다.
    """
    if not SKILL_ACTION.is_dir():
        note(f"[기술 장면] {SKILL_ACTION} 를 찾을 수 없어 대조를 건너뛴다")
        return
    squash = lambda s: s.replace(" ", "")                       # noqa: E731
    by_squashed = {squash(s["name"]): s for s in skills}
    seen: set[str] = set()
    problems = 0
    for folder in sorted(p for p in SKILL_ACTION.iterdir() if p.is_dir()):
        name = unicodedata.normalize("NFC", folder.name)
        skill = by_squashed.get(squash(name))
        if skill is None and squash(name) in SKILL_ART_RETIRED:
            note(f"[기술 장면] 폴더 '{name}' — 재설계로 없어진 기술이다. 치워도 된다")
            continue
        if skill is None:
            note(f"[기술 장면] 폴더 '{name}' — 그런 고유기술이 없다")
            problems += 1
            continue
        seen.add(skill["id"])
        have = {
            unicodedata.normalize("NFC", p.stem)
            for p in folder.iterdir() if p.suffix.lower() in {".jpg", ".jpeg", ".png"}
        }
        for n in range(1, SKILL_ACTION_FRAMES + 1):
            if f"{name}_{n}" not in have:
                note(f"[기술 장면] 「{skill['name']}」 — '{name}_{n}' 이 없다")
                problems += 1
    for orphan in sorted(s["name"] for s in skills if s["id"] not in seen):
        if orphan in SKILL_ART_PENDING:
            note(f"[기술 장면] 「{orphan}」 의 장면을 기다리는 중 — 들어오기 전까지 연출 2단이 빈 종이다")
            continue
        note(f"[기술 장면] 「{orphan}」 의 폴더가 없다")
        problems += 1
    note(f"[기술 장면] 폴더 {len(seen)}개 / 고유기술 {len(skills)}종 — "
         + ("어긋남 없음" if problems == 0 else f"확인할 것 {problems}건"))
    if problems:
        fail(f"[기술 장면] {problems}건 어긋난다 — 위 안내 참조 (그 기술의 연출 2단이 빈 종이가 된다)")


def threat_range(move, attack) -> int:
    """이동 후 공격까지의 합집합 (원점 포함)."""
    positions = [(0, 0)] + list(move)
    cells = {(px + dx, py + dy) for px, py in positions for dx, dy in attack}
    cells.add((0, 0))
    return len(cells)


# ────────────────────────────────────────────────────────────────
# 책략 (GDD §3.7) — PPT 출처, 엑셀에 없음
# ────────────────────────────────────────────────────────────────

TACTICS = [
    # (레벨, 계열, 이름, MP, 설명)
    (2, "support",  "증폭",   1, "아군 1명의 1회 공격을 Critical 100%로 만든다"),
    (3, "support",  "반감",   1, "아군 1명이 1번 받는 데미지가 절반이 된다"),
    (4, "support",  "회복",   2, "8방향 내 아군 1명의 HP를 최대 체력의 20% 회복"),
    (5, "support",  "결계",   2, "time 200 동안 아군 1명이 환술에 걸리지 않는다. 모든 환술 무효"),
    # Lv6·7은 「화계 하나 / 진화 하나」다 (2026-09-03 재정리, GDD §12). 예전에는
    # 「화계+진화」가 Lv6에 한 쌍, 「수계+매립」이 Lv7에 한 쌍이었다 — 수계가
    # **진입 불가 지형**이라 판을 막아 결착이 안 나는 판이 생길 수 있어 수계·매립을
    # 통째로 지웠고, 남은 진화를 Lv7로 올려 레벨마다 지원 하나가 됐다. MP는 둘 다
    # 그대로(화계 2 · 진화 1).
    (6, "support",  "화계",   2, "1×1 영역에 time 100마다 HP 1씩 감소하는 지형 생성"),   # 피해는 2로 — TACTIC_TEXT_FIXES
    (7, "support",  "진화",   1, "화계 지형 제거"),
    (8, "support",  "선공",   3, "아군 1명의 waiting time -100"),
    (9, "support",  "대회복", 3, "8방향 내 아군 전원의 HP를 최대 체력의 20% 회복"),
    (2, "illusion", "공포",   1, "time 200 동안 적군 1명의 공격력이 절반이 된다"),
    (3, "illusion", "침묵",   1, "time 200 동안 적군 1명이 버프/환술을 사용할 수 없다"),
    (4, "illusion", "함정",   2, "적군 1명의 waiting time +50, HP 1 감소"),
    (5, "illusion", "탈진",   2, "time 200마다 HP 1 감소 (결계로만 해제)"),
    (6, "illusion", "유인",   2, "적군 1명을 컨트롤: 이동만 가능"),
    (7, "illusion", "경직",   3, "적군 1명의 waiting time +100"),
    (8, "illusion", "질병",   3, "time 100마다 HP 1 감소 (결계로만 해제)"),
    (9, "illusion", "초선",   3, "적군 1명을 컨트롤: 이동+공격"),
]

# Effect DSL (packages/rules/src/types.ts의 Effect 유니온) — 룰 엔진이 그대로 해석한다.
# 여기가 책략 사양의 단일 출처다. 엔진에 하드코딩하지 않는다.
#
#   duration 없음 = 해제 전까지 영구  |  charges = N회 소모형  |  period = DoT 정산 주기
#
# 판단이 들어간 곳 (원문에 명시가 없어 정한 것):
#   · "8방향 내" = 체비쇼프 거리 1
#   · 회복량 20%는 내림 (데미지 규약과 동일). Lv1 최대 HP 10 → 2
#   · 대회복은 시전자 자신도 포함한다
#   · 화계는 유닛이 선 칸에도 깔 수 있다
#   · 화계·성지(수성지주) 둘 다 이미 지형이 있는 칸은 덮어쓰지 못한다 (한쪽 지형으로
#     다른 쪽을 지우는 것 방지 — 성지↔화계 양방향)
#   · 진입 불가 지형(`water`)을 만드는 책략은 없다 — 「수계」를 지운 뒤로 엔진의
#     `water`는 남아 있지만(손대면 이동·경로 판정 전부가 흔들린다) 아무도 안 만든다
TACTIC_EFFECTS = {
    "증폭":   [{"t": "applyStatus", "target": {"kind": "allyOne"},
                "status": "critical100", "charges": 1}],
    "반감":   [{"t": "applyStatus", "target": {"kind": "allyOne"},
                "status": "incomingDamageHalf", "charges": 1}],
    "회복":   [{"t": "heal", "target": {"kind": "allyOne", "withinRadius": 1}, "pctMaxHp": 0.2}],
    "결계":   [{"t": "applyStatus", "target": {"kind": "allyOne"},
                "status": "illusionImmune", "duration": 200},
               # 「탈진·질병은 결계로만 해제」 (GDD §3.7)
               {"t": "removeStatus", "target": {"kind": "allyOne"}, "status": "dot"}],
    "화계":   [{"t": "createTerrain", "target": {"kind": "tile", "filter": "noTerrain"}, "terrain": "fire"}],
    "진화":   [{"t": "removeTerrain", "target": {"kind": "tile"}, "terrain": "fire"}],
    "선공":   [{"t": "modifyWt", "target": {"kind": "allyOne"}, "delta": -100}],
    "대회복": [{"t": "heal", "target": {"kind": "alliesInRadius", "radius": 1, "includeSelf": True},
                "pctMaxHp": 0.2}],

    "공포":   [{"t": "applyStatus", "target": {"kind": "enemyOne"},
                "status": "outgoingDamageHalf", "duration": 200}],
    "침묵":   [{"t": "applyStatus", "target": {"kind": "enemyOne"},
                "status": "silence", "duration": 200}],
    "함정":   [{"t": "modifyWt", "target": {"kind": "enemyOne"}, "delta": 50},
               {"t": "damage", "target": {"kind": "enemyOne"}, "flat": 1}],
    "탈진":   [{"t": "applyStatus", "target": {"kind": "enemyOne"},
                "status": "dot", "magnitude": 1, "period": 200}],
    "유인":   [{"t": "controlEnemy", "target": {"kind": "enemyOne"}, "mode": "moveOnly", "uses": 1}],
    "경직":   [{"t": "modifyWt", "target": {"kind": "enemyOne"}, "delta": 100}],
    "질병":   [{"t": "applyStatus", "target": {"kind": "enemyOne"},
                "status": "dot", "magnitude": 1, "period": 100}],
    "초선":   [{"t": "controlEnemy", "target": {"kind": "enemyOne"}, "mode": "moveAndAttack", "uses": 1}],
}

# ────────────────────────────────────────────────────────────────
# 태학 — 책략 개량 연구 (2026-09-22 기획자 확정, GDD §5.12)
# ────────────────────────────────────────────────────────────────
#
# **계정 단위다.** 태학에서 「회복+」를 연구하면 회복을 익힌 장수 **전원**이 전투에서
# 회복+를 쓴다 — 장수가 따로 익히는 것이 없고 성장 스택(`growth`)도 안 바뀐다. 바꿔
# 끼우는 자리는 `meta/roster.ts`의 `toRosterEntries()` 하나다.
#
# 태학 레벨마다 **주제 하나**를 연다(3중 택1). 레벨 L의 주제는 태학 Lv ≥ L이면 순서와
# 무관하게 연구할 수 있고, 레벨마다 1개만 고른다 — 그래서 태학 Lv5에서 개량은 **5개**다.
# 「진화+」는 기획 검토에서 빠졌다(화계가 있을 때만 쓸모가 있어 택1의 선택지가 못 됐다).
#
# ★ **개량형은 `TACTICS`에 넣지 않는다** — 레벨업 화면이 `tacticsForLevel()`로 그 배열을
# 훑어 선택지를 낸다. 대신 엔진이 책략을 찾는 `tacticById`에는 들어간다(`@samchess/data`).
# id는 `{원본 id}-plus`, `level`·`school`은 원본을 잇는다(AI가 level로 정렬한다).
# 이름은 **원본 이름 + 「+」**라 열 언어가 저절로 따라온다 — 설명만 새로 적는다.
# 한 번 연구에 드는 **실제** 시간(분). 연구는 무료이고 동시에 하나만 진행한다.
ACADEMY_RESEARCH_MINUTES = 10   # 2026-12-13 기획자 — 1시간 → 10분 (대장간 FORGE_RESEARCH_MINUTES와 같은 값)

ACADEMY_TOPICS: dict[int, list[str]] = {
    1: ["증폭", "반감", "공포"],
    2: ["회복", "결계", "침묵"],
    3: ["화계", "함정", "탈진"],
    4: ["유인", "선공", "경직"],
    5: ["질병", "대회복", "초선"],
}

# `{원본 이름: (MP, 한국어 설명, Effect DSL, 다국어 설명 | None)}`
# 설명이 원본과 **글자까지 같으면**(MP만 내린 것) 다국어를 `None`으로 두고 원본 것을 잇는다.
# 한국어 설명은 원본과 같은 문체·같은 엔진 표기(`time`·`waiting time`)로 적는다 —
# `to_days()`가 원본과 같은 자리에서 「일」로 바꾼다.
TACTIC_UPGRADES: dict[str, tuple[int, str, list[dict], dict[str, str] | None]] = {
    "증폭": (2, "아군 1명의 2회 공격을 Critical 100%로 만든다",
             [{"t": "applyStatus", "target": {"kind": "allyOne"},
               "status": "critical100", "charges": 2}],
             {
                 "en": "Makes one ally's next 2 attacks guaranteed Criticals (100%).",
                 "pt_BR": "Torna os próximos 2 ataques de 1 aliado Criticals garantidos (100%).",
                 "pt_PT": "Torna os próximos 2 ataques de 1 aliado em Criticals garantidos (100%).",
                 "ja": "味方1体の攻撃2回をCritical 100%にする。",
                 "zh_Hant": "使我方1名單位的2次攻擊必定發動Critical(100%)。",
                 "zh_Hans": "使我方1名单位的2次攻击必定触发Critical(100%)。",
                 "it": "Rende Critical al 100% due attacchi di un alleato.",
                 "es_419": "Convierte 2 ataques de 1 aliado en Critical garantizados (100%).",
                 "mn": "Нэг холбоотны 2 удаагийн довтолгоог 100% Critical болгоно.",
             }),
    "반감": (2, "아군 1명이 2번 받는 데미지가 절반이 된다",
             [{"t": "applyStatus", "target": {"kind": "allyOne"},
               "status": "incomingDamageHalf", "charges": 2}],
             {
                 "en": "Halves the damage one ally takes from the next 2 hits.",
                 "pt_BR": "Reduz à metade o dano que 1 aliado recebe duas vezes.",
                 "pt_PT": "Reduz para metade o dano que 1 aliado recebe duas vezes.",
                 "ja": "味方1体が2回受けるダメージが半分になる。",
                 "zh_Hant": "我方1名單位受到的2次傷害減半。",
                 "zh_Hans": "我方1名单位受到的2次伤害减半。",
                 "it": "Dimezza il danno che un alleato subisce due volte.",
                 "es_419": "Reduce a la mitad el daño que 1 aliado recibe dos veces.",
                 "mn": "Нэг холбоотны 2 удаа хүлээх хохирол хоёр дахин буурна.",
             }),
    "공포": (1, "time 300 동안 적군 1명의 공격력이 절반이 된다",
             [{"t": "applyStatus", "target": {"kind": "enemyOne"},
               "status": "outgoingDamageHalf", "duration": 300}],
             {
                 "en": "For 3 days, one enemy's attack power is halved.",
                 "pt_BR": "Durante 3 dias, o ataque de 1 inimigo cai pela metade.",
                 "pt_PT": "Durante 3 dias, o ataque de 1 inimigo é reduzido a metade.",
                 "ja": "3日間、敵1体の攻撃力が半分になる。",
                 "zh_Hant": "3天內，敵方1名單位的攻擊力減半。",
                 "zh_Hans": "3天内，敌方1名单位的攻击力减半。",
                 "it": "Per 3 giorni, l'attacco di un nemico è dimezzato.",
                 "es_419": "Durante 3 días, el ataque de 1 enemigo se reduce a la mitad.",
                 "mn": "3 хоногийн турш нэг дайсны довтолгооны хүч хоёр дахин буурна.",
             }),
    "회복": (2, "8방향 내 아군 1명의 HP를 최대 체력의 30% 회복",
             [{"t": "heal", "target": {"kind": "allyOne", "withinRadius": 1}, "pctMaxHp": 0.3}],
             {
                 "en": "Restores 30% of max HP to one ally within the 8 surrounding squares.",
                 "pt_BR": "Restaura 30% do HP máximo de 1 aliado nas 8 casas adjacentes.",
                 "pt_PT": "Restaura 30% do HP máximo de 1 aliado nas 8 casas adjacentes.",
                 "ja": "周囲8方向内の味方1体のHPを、最大HPの30%回復する。",
                 "zh_Hant": "回復周圍八方向內我方1名單位的HP，回復量為其最大HP的30%。",
                 "zh_Hans": "恢复周围八方向内我方1名单位的HP，恢复量为其最大HP的30%。",
                 "it": "Ripristina il 30% degli HP massimi a un alleato entro le 8 caselle adiacenti.",
                 "es_419": "Restaura el 30% del HP máximo de 1 aliado dentro de las 8 casillas adyacentes.",
                 "mn": "Хажуугийн 8 чиглэлийн доторх нэг холбоотны HP-г дээд HP-ийн 30%-иар сэргээнэ.",
             }),
    "결계": (2, "time 300 동안 아군 1명이 환술에 걸리지 않는다. 모든 환술 무효",
             [{"t": "applyStatus", "target": {"kind": "allyOne"},
               "status": "illusionImmune", "duration": 300},
              {"t": "removeStatus", "target": {"kind": "allyOne"}, "status": "dot"}],
             {
                 "en": "For 3 days, one ally cannot be affected by illusions — every illusion is nullified.",
                 "pt_BR": "Durante 3 dias, 1 aliado não pode ser afetado por ilusões — todas as ilusões são anuladas.",
                 "pt_PT": "Durante 3 dias, 1 aliado não pode ser afetado por ilusões — todas as ilusões são anuladas.",
                 "ja": "3日間、味方1体は幻術にかからない。すべての幻術を無効化する。",
                 "zh_Hant": "3天內，我方1名單位不會中幻術；所有幻術皆無效。",
                 "zh_Hans": "3天内，我方1名单位不会中幻术；所有幻术皆无效。",
                 "it": "Per 3 giorni, un alleato non può essere colpito dalle illusioni: ogni illusione viene annullata.",
                 "es_419": "Durante 3 días, 1 aliado no puede ser afectado por ilusiones; todas las ilusiones se anulan.",
                 "mn": "3 хоногийн турш нэг холбоотон ид шидэд өртөхгүй; бүх ид шид хүчингүй болно.",
             }),
    "침묵": (1, "time 300 동안 적군 1명이 책략을 사용할 수 없다",   # 2026-11-20 기획자 — 「버프/환술」 → 「책략」(기본 침묵과 함께, TACTIC_TEXT_FIXES)
             [{"t": "applyStatus", "target": {"kind": "enemyOne"},
               "status": "silence", "duration": 300}],
             {
                 "en": "For 3 days, one enemy cannot use tactics.",
                 "pt_BR": "Durante 3 dias, 1 inimigo não pode usar táticas.",
                 "pt_PT": "Durante 3 dias, 1 inimigo não pode usar táticas.",
                 "ja": "3日間、敵1体は策略を使用できない。",
                 "zh_Hant": "3天內，敵方1名單位無法使用策略。",
                 "zh_Hans": "3天内，敌方1名单位无法使用策略。",
                 "it": "Per 3 giorni, un nemico non può usare tattiche.",
                 "es_419": "Durante 3 días, 1 enemigo no puede usar tácticas.",
                 "mn": "3 хоногийн турш нэг дайсан стратеги ашиглаж чадахгүй.",
             }),
    "화계": (1, "1×1 영역에 time 100마다 HP 2씩 감소하는 지형 생성",
             [{"t": "createTerrain", "target": {"kind": "tile", "filter": "noTerrain"}, "terrain": "fire"}],
             None),
    "함정": (2, "적군 1명의 waiting time +70, HP 2 감소",
             [{"t": "modifyWt", "target": {"kind": "enemyOne"}, "delta": 70},
              {"t": "damage", "target": {"kind": "enemyOne"}, "flat": 2}],
             {
                 "en": "Increases one enemy's WT by 0.7 days and reduces their HP by 2.",
                 "pt_BR": "Aumenta em 0.7 dia o WT de 1 inimigo e reduz 2 de HP.",
                 "pt_PT": "Aumenta em 0.7 dia o WT de 1 inimigo e reduz 2 de HP.",
                 "ja": "敵1体のWTを0.7日増加させ、HPを2減少させる。",
                 "zh_Hant": "敵方1名單位的WT增加0.7天，HP減少2。",
                 "zh_Hans": "敌方1名单位的WT增加0.7天，HP减少2。",
                 "it": "Aumenta di 0.7 giorni il WT di un nemico e ne riduce gli HP di 2.",
                 "es_419": "Aumenta en 0.7 días el WT de 1 enemigo y le reduce 2 de HP.",
                 "mn": "Нэг дайсны WT-г 0.7 хоногоор нэмэгдүүлж, HP-г 2-оор бууруулна.",
             }),
    # 처음 이틀은 원본보다 약하다(첫 피해가 3일째) — 장기전에서 강한 것을 택했다(기획자 확정)
    "탈진": (2, "time 300마다 HP 2 감소 (결계로만 해제)",
             [{"t": "applyStatus", "target": {"kind": "enemyOne"},
               "status": "dot", "magnitude": 2, "period": 300}],
             {
                 "en": "Loses 2 HP every 3 days (dispelled only by Ward).",
                 "pt_BR": "Perde 2 de HP a cada 3 dias (só é removido por Barreira).",
                 "pt_PT": "Perde 2 de HP a cada 3 dias (só é removido por Barreira).",
                 "ja": "3日ごとにHPが2減少する(結界でのみ解除)。",
                 "zh_Hant": "每3天HP減少2(僅能以結界解除)。",
                 "zh_Hans": "每3天HP减少2(仅能以结界解除)。",
                 "it": "Perde 2 HP ogni 3 giorni (annullabile solo con Barriera).",
                 "es_419": "Pierde 2 de HP cada 3 días (solo se disipa con Barrera).",
                 "mn": "3 хоног тутам HP 2 буурна (зөвхөн Хаалтаар арилна).",
             }),
    "유인": (1, "적군 1명을 컨트롤: 이동만 가능",
             [{"t": "controlEnemy", "target": {"kind": "enemyOne"}, "mode": "moveOnly", "uses": 1}],
             None),
    "선공": (2, "아군 1명의 waiting time -100",
             [{"t": "modifyWt", "target": {"kind": "allyOne"}, "delta": -100}],
             None),
    "경직": (2, "적군 1명의 waiting time +100",
             [{"t": "modifyWt", "target": {"kind": "enemyOne"}, "delta": 100}],
             None),
    "질병": (2, "time 100마다 HP 1 감소 (결계로만 해제)",
             [{"t": "applyStatus", "target": {"kind": "enemyOne"},
               "status": "dot", "magnitude": 1, "period": 100}],
             None),
    "대회복": (3, "8방향 내 아군 전원의 HP를 최대 체력의 30% 회복",
               [{"t": "heal", "target": {"kind": "alliesInRadius", "radius": 1, "includeSelf": True},
                 "pctMaxHp": 0.3}],
               {
                   "en": "Restores 30% of max HP to every ally within the 8 surrounding squares.",
                   "pt_BR": "Restaura 30% do HP máximo de todos os aliados nas 8 casas adjacentes.",
                   "pt_PT": "Restaura 30% do HP máximo de todos os aliados nas 8 casas adjacentes.",
                   "ja": "周囲8方向内の味方全体のHPを、最大HPの30%回復する。",
                   "zh_Hant": "回復周圍八方向內我方全體單位的HP，回復量為各自最大HP的30%。",
                   "zh_Hans": "恢复周围八方向内我方全体单位的HP，恢复量为各自最大HP的30%。",
                   "it": "Ripristina il 30% degli HP massimi a tutti gli alleati entro le 8 caselle adiacenti.",
                   "es_419": "Restaura el 30% del HP máximo de todos los aliados dentro de las 8 casillas adyacentes.",
                   "mn": "Хажуугийн 8 чиглэлийн доторх бүх холбоотны HP-г дээд HP-ийн 30%-иар сэргээнэ.",
               }),
    "초선": (2, "적군 1명을 컨트롤: 이동+공격",
             [{"t": "controlEnemy", "target": {"kind": "enemyOne"}, "mode": "moveAndAttack", "uses": 1}],
             None),
}

# ────────────────────────────────────────────────────────────────
# 고유기술 효과 (GDD §4.4) — 책략과 같은 Effect DSL
# ────────────────────────────────────────────────────────────────
#
# A/B/E급 10종은 원문이 기계적이라 전부 데이터로 접힌다.
# S급 30종 중 정형인 것도 여기에 적고, 서사형(부활·아군화 등)만 SKILL_SCRIPTS로 뺀다.
# 스킬 이름을 키로 쓴다 — id는 로마자 슬러그라 눈으로 대조하기 어렵다.

SKILL_EFFECTS = {
    # ── A급 4종 ──────────────────────────────────────────────
    "용맹전진": [{"t": "applyStatus", "target": {"kind": "self"},
                  "status": "incomingDamageHalf", "duration": 190}],
    "일당백":   [{"t": "applyStatus", "target": {"kind": "self"},
                  "status": "critical100", "duration": 190}],
    "명경지수": [{"t": "applyStatus", "target": {"kind": "self"},
                  "status": "zeroMpCost", "duration": 190}],
    "신기묘산": [{"t": "applyStatus", "target": {"kind": "self"},
                  "status": "illusionAlways", "duration": 90}],

    # ── B급 5종 ──────────────────────────────────────────────
    # 부저추신: SP 4를 써서 적 SP를 4 깎는다 — **낸 만큼 지운다**(2026-09-07).
    # 원래 -1이라 교환비 4:1로 명백히 손해였다(GDD §11-1 관찰 대상이었다).
    # 고유기술은 턴을 소비하지 않으므로 턴 비용이 0이고, SP는 진영 공용 풀이라
    # B급이 낸 4가 상대 **S급의 계획**(sp 6)을 지운다. 쌓아도 `modifySp`가 0에서
    # clamp되고 사용횟수가 1이라 자기 제한적이다.
    "부저추신": [{"t": "modifySp", "side": "enemy", "delta": -4}],
    # 2026-11-03 기획자 — HP 1 → 최대 HP의 20%. 「SP가 차면 대회복을 한 번 공짜로」(대회복과 범위 · 양이 같다)
    "한천감우": [{"t": "heal", "target": {"kind": "alliesInRadius", "radius": 1, "includeSelf": True},
                  "pctMaxHp": 0.2}],
    "십면매복": [{"t": "modifyWt", "target": {"kind": "enemyOne", "anywhere": True}, "delta": 90}],
    "일격필살": [{"t": "applyStatus", "target": {"kind": "self"},
                  "status": "critical100", "duration": 90}],
    "신속":     [{"t": "modifyWt", "target": {"kind": "self"}, "delta": -50, "turns": 1}],

    # ── E급 1종 ──────────────────────────────────────────────
    # 헌제. 능력치 1/1/1에 SP 7로 time 990 무적 — GDD §11-6 관찰 대상
    "황제옹립": [{"t": "applyStatus", "target": {"kind": "self"},
                  "status": "untargetable", "duration": 990}],

    # ── S급 (정형) ───────────────────────────────────────────
    # 자기 강화형 — A급과 구조는 같고 지속시간·조합이 다르다
    "백기겁위영": [{"t": "applyStatus", "target": {"kind": "self"},
                    "status": "freeMove", "duration": 290}],
    "백의도강":   [{"t": "applyStatus", "target": {"kind": "self"},
                    "status": "untargetable", "duration": 290}],
    "발시담정":   [{"t": "applyStatus", "target": {"kind": "self"},
                    "status": "incomingDamageHalf", "duration": 490}],
    "용호상박":   [{"t": "applyStatus", "target": {"kind": "self"},
                    "status": "critical100", "duration": 490}],
    "간뇌도지":   [{"t": "applyStatus", "target": {"kind": "self"},
                    "status": "critical100", "duration": 390},
                   {"t": "applyStatus", "target": {"kind": "self"},
                    "status": "incomingDamageHalf", "duration": 390}],
    # 서황 — 시전 턴의 WT는 그대로, 이후 3턴의 기준값이 −50 (GDD §12 B2)
    "병귀신속":   [{"t": "modifyWt", "target": {"kind": "self"}, "delta": -50, "turns": 3}],

    # 아군 전체 강화형
    "가후지책":   [{"t": "applyStatus", "target": {"kind": "allAllies"},
                    "status": "illusionAlways", "duration": 290}],
    "강동지호":   [{"t": "applyStatus", "target": {"kind": "allAllies"},
                    "status": "critical100", "duration": 190}],
    "지곤상증":   [{"t": "heal", "target": {"kind": "allAllies"}, "pctMaxHp": 0.5}],   # 2026-10-28 0.3 → 0.5
    # 2026-10-30 기획자: ×2 · 지금 HP 그대로 → ×1.5 · 가득 채움 (쓰는 순간 결과가 나게 — 깎였을수록 많이 찬다)
    "세한지송백": [{"t": "heal", "target": {"kind": "self"}, "pctMaxHp": 1}],

    # 적 전체 제어형
    "장판하뢰":   [{"t": "modifyWt", "target": {"kind": "allEnemies"}, "delta": 150}],
    # 2026-11-02 기획자: 적 전체 MP 0 → 서서 자신과 적 전체가 게임 끝까지 책략 불가(침묵 · 해제 불가).
    # MP 0은 명상으로 되모으거나 명경지수(MP 0 소모)로 빠져나갔다. 삼고초려로 데려온 적에게도 그대로 남는다(상태는 장수에 붙는다)
    "신재조영 심재촉": [{"t": "applyStatus", "target": {"kind": "allEnemies"},
                         "status": "silence", "cleansable": False},
                        {"t": "applyStatus", "target": {"kind": "self"},
                         "status": "silence", "cleansable": False}],
    "연환계":     [{"t": "controlEnemy", "target": {"kind": "allEnemies"},
                    "mode": "moveOnly", "uses": 1}],
    # 2026-11-09 기획자: 이동 + 공격 → **「책략까지」** — 그 적의 명상 · 책략 · 아이템도 쓴다. 효과는 순욱 편의 눈(엔진 `actingAs`).
    # 고유기술 · 일기토 · 설전은 막는다(같은 날 「모두」로 열었다가 대결 두 장수를 한 사람이 두는 꼴이 나서 좁혔다). 횟수는 한 번 그대로
    "구호탄랑":   [{"t": "controlEnemy", "target": {"kind": "nextEnemiesInTurnOrder", "count": 2},
                    "mode": "withTactics", "uses": 1}],
    # 육손 (2026-11-09 기획자 — 옛 「전 적군 최대 HP 10% × 3」은 S급 30개 중 피해량 1 · 2위였다).
    # 적 군주 줄 ±2줄의 가로 전체에 불 4.9일. 붙는 순간 그 칸의 장수 전원 HP 2(아군 포함), 그 뒤는 불 칸의 정산
    # (1일마다 2 — FORMULA.fireDamage)이 맡아 +100 · +200 · +300 · +400 네 번. 다 맞으면 10 = Lv1 King의 HP.
    # 성지 · 성채는 못 덮고 화계는 덮는다. 군량고에도 붙는다. 「진화」로 끌 수 있다(지형이 같다)
    "화소연영":   [{"t": "damage", "target": {"kind": "enemyKingRows", "radius": 2}, "flat": 2},
                   {"t": "createTerrain", "target": {"kind": "enemyKingRows", "radius": 2},
                    "terrain": "fire", "duration": 490}],
    # 사마의 — 게임 끝까지. 「결계」로 못 지운다 (GDD §12 A3)
    "식소사번":   [{"t": "applyStatus", "target": {"kind": "enemyOne"}, "status": "dot",
                    "magnitude": 1, "period": 110, "cleansable": False}],

    # 지형
    # 자신을 중심으로 한 3×3 성채 (2026-09-10 상향). 조준이 없다 — 중심은 언제나
    # 손권이 선 칸이다. `filter: "noTerrain"`이 **범위 전체**에 걸려, 3×3 안에
    # 화계·수계·다른 성지가 하나라도 있으면 못 쓴다(불을 끄고 나서 지어야 한다).
    # 판 밖으로 나가는 칸은 조용히 잘린다 — 구석에서도 그릴 수 있는 만큼은 짓는다.
    "수성지주":   [{"t": "createTerrain", "target": {"kind": "selfArea", "radius": 1, "filter": "noTerrain"},
                 "terrain": "holy"}],

    # ── S급 (엔진 배선이 붙는 것) ────────────────────────────
    # 황충 — 190 동안 매 턴 원거리 저격 + 확정 크리티컬 (GDD §12 B1)
    "백보천양":   [{"t": "applyStatus", "target": {"kind": "self"},
                    "status": "attackAnywhere", "duration": 290},
                   {"t": "applyStatus", "target": {"kind": "self"},
                    "status": "critical100", "duration": 290}],
    # 장합 — 피격 시 반격. 사거리 무시, 반격은 반격을 부르지 않는다 (§12 A4)
    "변화무쌍":   [{"t": "applyStatus", "target": {"kind": "self"},
                    "status": "counterattack", "duration": 390}],
    # 허저 — magnitude가 반경. 매 순간 거리를 다시 잰다 (§12 A1)
    "단기도강":   [{"t": "applyStatus", "target": {"kind": "self"},
                    "status": "auraIncomingHalf", "duration": 290, "magnitude": 1}],
    # 여포 — 어디든 1회 이동(charges 1) + 반경 2칸 적 공격력 절반
    "인중여포 마중적토": [
        {"t": "applyStatus", "target": {"kind": "self"}, "status": "freeMove", "charges": 1},
        {"t": "applyStatus", "target": {"kind": "self"},
         "status": "auraOutgoingHalf", "duration": 290, "magnitude": 2}],
    # 장료 — 즉시 전 적군 1회 공격
    "장료지제":   [{"t": "attackAllEnemiesOnce"}],
    # 주유 — 지정 아군이 데미지 절반 + 모든 적 공격을 대신 받는다 (§12 B4)
    # 2026-11-10 기획자 — 짝을 지정. 이후 주유는 차례마다 짝을 칠지 고른다(화면의 물음, 평타), 맞은 짝은 1일 크리 100% · 적의 공격 대상 안 됨. 주유 쪽 표식은 스크립트(bitterBond), 실제 개입은 공격 판정이 한다
    "고육지책":   [{"t": "applyStatus", "target": {"kind": "allyOne", "notSelf": True},
                    "status": "bitterPartner"}],
    # 강유 — 490 동안 공격마다 AT +1, 최대 +9. charges를 상한으로 쓴다 (§12 B5)
    "구벌중원":   [{"t": "applyStatus", "target": {"kind": "self"}, "status": "attackStacking",
                    "duration": 490, "magnitude": 0, "charges": 9}],

    # ── S급 (엔진 훅이 처리하는 것) ──────────────────────────
    # 시전은 표식만 남기고, 실제 개입은 훅이 한다.
    # 관우 — 190 안에 처음 때린 대상은 즉사. King 포함 (§12 A5, 2026-10-16 개정)
    "온주참화웅": [{"t": "applyStatus", "target": {"kind": "self"},
                    "status": "instantKillNext", "duration": 190}],
    # 유비 — 490 안에 3회 때린 적이 아군이 된다. charges가 필요 타수
    "삼고초려":   [{"t": "applyStatus", "target": {"kind": "self"},
                    "status": "convertOnHit", "duration": 490, "charges": 3}],
    # 곽가 — 적 1명에게 표식을 붙이고, 곽가가 사망하면 magnitude(=290) 뒤 그 적이 사망
    # (2026-10-26 기획자 확정 — 옛 「군주 제외 무작위 1명」). 표식은 곽가 편에만 보인다.
    # 군주 · 소패왕전에 묶인 적 · 이미 표식을 붙인 적은 고를 수 없다(`deathMarkable`).
    # 차동풍으로 두 번 쓰면 표식이 둘이고 둘 다 죽는다. 표식 붙은 적이 먼저 죽으면 버린 것.
    "유언계책":   [{"t": "applyStatus", "target": {"kind": "self"},
                    "status": "deathCurse", "magnitude": 290},
                   {"t": "applyStatus", "target": {"kind": "enemyOne", "requires": "deathMarkable"},
                    "status": "deathMark", "cleansable": False}],
    # 태사자 — 대상 쪽 표식은 여기서 건다. 이게 곧 "적 1명을 겨눈다"는 선언이기도 하다.
    # 시전자 쪽 표식(상대를 가리키는)은 DSL로 접히지 않아 duel 스크립트가 맡는다.
    "소패왕전":   [{"t": "applyStatus", "target": {"kind": "enemyOne"}, "status": "mustTarget"}],
    # 조조 「영웅론」 (2026-09-25, 옛 「화용도 의석조조」를 갈아 끼웠다 — SKILL_REDESIGNS).
    # 고유기술이 남은(사용 횟수가 있거나 시전 중인) 적 1명을 **게임 끝까지** 봉인하고,
    # 시전 중이면 그 자리에서 무산시킨다. 이미 쓴 적은 조준에서 빠진다(`requires`) —
    # 봉인이 아무 일도 안 하는 헛발을 규칙으로 막는다. 봉인은 「결계」로 안 풀린다.
    # 시전 지연은 없다 — 발동 직전의 적을 끊는 카운터라 제가 늦으면 뜻이 없다.
    "영웅론":     [{"t": "applyStatus", "target": {"kind": "enemyOne", "requires": "uniqueSkillLeft"},
                    "status": "skillSealed", "cleansable": False},
                   {"t": "cancelCasting", "target": {"kind": "enemyOne", "requires": "uniqueSkillLeft"}}],
}

# ────────────────────────────────────────────────────────────────
# 시전 지연 (2026-09-07 확정)
# ────────────────────────────────────────────────────────────────
#
# **「고유기술을 시전하는 데는 시간이 걸린다.」** 시전하면 그 자리에서 턴이 끝나고
# WT가 `CAST_DELAY`로 고정된다. 그 시간이 지나 **자기 차례가 돌아오는 순간**에
# 비로소 효과가 발동하고, 지속시간도 **그때부터** 센다.
#
# 그래서 지연은 지속시간을 깎지 않는다 — 전체가 절대시간 축에서 30만큼 평행이동할
# 뿐이라 **버프 상태로 하는 행동 횟수가 변하지 않는다**. 무는 비용은 템포 30 하나이고,
# 아래 13종 보유자의 wtBase가 90~161이라 자기 사이클의 19~33%다.
# **가장 많이 무는 것이 관우(90 → 33%)** — 손보려던 대상이다.
#
# 얻는 것은 그 30 사이에 상대가 갖는 선택지다:
#   · 도망(관우·유비만 위치가 뜻을 갖는다)  · 여몽/헌제의 무적(`untargetable`)
#   · 십면매복(+90)·장판하뢰(+150)로 **시전 자체를 밀어내기**
#   · 시전 중 암살 — **죽으면 무산되고 SP·사용횟수는 안 돌려준다**
#
# **거는 기준**은 「이 기술을 켜고 곧바로 적을 때리는가」다. 그래서 Critical 100%·
# 환술 100% 계열이 전부 들어온다(켜고 그 턴에 바로 친다). 반대로 데미지 반감 ·
# 이동 · 무적 · 회복 · WT 조정 · 사망 시 발동은 지연 없이 즉시다.
#
# **빠진 것 중 헷갈리는 셋**(전부 「지연해도 상호작용이 안 생기거나 기술이 죽는다」):
#   · 식소사번(사마의) — DoT 주기가 110이라 첫 피해가 어차피 1.1일 뒤다
#   · 소패왕전(태사자) — `enemyOne`이 사거리 무제한이라 도망칠 곳이 없다
#   · 신재조영 심재촉(서서) — 30 안에 적이 책략을 먼저 써 버린다(2026-11-02 침묵으로 바뀌었어도 같다 — 막을 것을 먼저 막는 카운터)
CAST_DELAY = 30

SKILL_CAST_DELAY = {
    # 켜고 그 턴에 바로 때리는 것들 — 확정사 · 확정 크리 · 확정 환술
    "온주참화웅",   # 관우 — 다음 1타 확정사. 이 규칙을 만든 장본인이다
    "삼고초려",     # 유비 — 3회 때리면 아군화
    "백보천양",     # 황충 — 어디든 저격 + 확정 크리
    "장료지제",     # 장료 — 즉시 전 적군 1회 공격
    "화소연영",     # 육손 — 적 군주 줄 ±2에 불 (터지는 순간의 King 자리)
    "간뇌도지",     # 조운 — 확정 크리 + 피해 반감
    "용호상박",     # 마초 — 확정 크리 490
    "강동지호",     # 손견 — 전 아군 확정 크리
    "가후지책",     # 가후 — 전 아군 확정 환술
    "구벌중원",     # 강유 — 공격마다 AT 누적
    "신기묘산",     # A급 6명 — 확정 환술
    "일당백",       # A급 10명 — 확정 크리 190
    "일격필살",     # B급 10명 — 확정 크리 90
}

# 데이터로 접히지 않는 서사형 스킬 → packages/rules/src/scripts.ts의 핸들러 키.
# 여기 이름이 올라오면 엔진 쪽에도 같은 키의 핸들러가 있어야 한다.
SKILL_SCRIPTS: dict[str, str] = {
    "소패왕전": "duel",
    "차동풍":   "restoreAllyUniqueSkills",
    "고육지책": "bitterBond",
}

# ────────────────────────────────────────────────────────────────
# 경제 (GDD §6) — PPT 출처, 엑셀에 없음
# ────────────────────────────────────────────────────────────────

ECONOMY = {
    # 금화 꾸러미(옛 `goldPacks` — 10 · 60 · 120냥)는 2026-12-20에 걷었다. 상품 표의 정본은 `packages/meta/src/payment.ts`의 `PRODUCTS`
    # (결제 서버가 주문 금액을 거기서 정한다 — 수익 모델 트랙 ③)
    "grainPerGold": 20,
    "materialsPerGold": 1,
    # 상점 가챠 — "계정별 유한 랜덤 어레이" (history/2026-08-21_트랙9_가격정책_초안.md §4).
    # 전투 보상에서 **새로** 들어오는 등급(B·C·D)과 겹치는 건 B 하나뿐 — 새 S·A·E는 전투로
    # 안 들어온다(2026-09-14부터 이미 가진 S·A·E의 카드는 승리 보상에서 나온다).
    # C·D는 전투 보상·리사이클·도시 확장으로 이미 순환하므로 가챠 풀에서 뺐다.
    "gachaGrades": ["S", "A", "B", "E"],
    # 단발/연속 뽑기 가격(골드). 최소보장(pity) 없음 — 등급별 인원수가 이미 S+A 55.6%로
    # 후하게 나와 연속 뽑기가 전부 최하위일 확률이 사실상 0이라 불필요하다고 판단했다.
    # **10연 → 8연** (2026-09-24 기획자 지정, pptx 79쪽) — 결과 화면에 열 명을 늘어놓으면
    # 좁아 보인다. 값은 할인율 10%를 그대로 지킨 72냥(8 × 10 × 0.9). 키 이름을 `ten`에서
    # `multi`로 바꿨다 — 수가 또 바뀌어도 이름이 거짓말을 하지 않게.
    # **1명 · 3명 · 5명 모집** (2026-11-24 기획자 — 용병 시장 개편). 단발/8연을 대신한다.
    #   1명 10냥 · 3명 25냥 · 5명 40냥. 키 이름이 곧 수라 수가 바뀌면 키도 바꾼다.
    "gachaPull": {"one": {"gold": 10, "count": 1}, "three": {"gold": 25, "count": 3}, "five": {"gold": 40, "count": 5}},
    # 장수 1명당 슬롯 수 = 레벨 9까지 드는 카드 누적 수(growth.json 경유, 여기 옮겨
    # 적지 않는다)의 배수. 2배는 레벨업 후 남는 리사이클용 여유분.
    "gachaSlotMultiplier": 2,
    # 고정 확률표가 없다 — 등급별 확률은 그 등급에 속한 장수 수가 정하므로(위 모델),
    # 정적인 rate가 아니라 officers.json의 등급 분포에서 매번 계산해 낸다.
    # 잉여 카드로 모집 (2026-11-24 기획자 — 카드 정리를 대신한다, GDD §6.3). 값은 잉여 카드 장수.
    #   잉여 카드 = Lv9(최대) 장수에게 더 들어온 카드 · 풀이 가득 찬 채 뽑은 새 장수. 받는 것은
    #   보유한 그 등급 장수 중 아직 최대 레벨이 아닌 한 명(무작위)의 카드 1장. E(헌제)는 헌제를 거느릴 때만.
    "surplusExchange": {"A": 5, "S": 10, "E": 20},
    "respecItemGold": 10,
    # 전투 보상 — 2026-10-27 기획자 확정 (GDD §6.4, 2026-09-14 표를 통째로 바꿈). 추첨은 등급 **가중치**다.
    #   상대가 **센가 약한가**로 네 줄이 갈린다 — 센 상대 = 상대 전투력 ≥ 내 전투력 − MATCH_BAND
    #   (`power.ts`, 예상 승률 55% 이하. 비슷한 상대도 센 쪽이다). **무승부는 패배와 같다** — 택1이 없어졌다.
    #   `cards`는 한 칸이 한 장이다: 보유한 `ownedGrades` + 아직 없는 `newGrades`에서 1장.
    #     센 상대에게 승   보유 전원 + 새 B·C 1장 · D 전원 1장 · 자재 1 · 군량 2
    #     약한 상대에게 승 보유 B 이하 + 새 C 1장 · D 전원 1장 · 군량 1      ← 도적떼 승리도 이 줄
    #     센 상대에게 무·패 보유 B 이하 + D 전원 1장 · 군량 1
    #     약한 상대에게 무·패 보유 C 이하 + D 전원 1장
    #   「B급 이하」에 E(헌제)는 들지 않는다. 군량은 모드와 무관하다(기획자 확정).
    # **새 S·A·E는 여전히 가챠로만 들어온다** — 승리에서 나오는 S·A·E는 이미 가진 장수의 카드뿐이다.
    "battleRewards": {
        "gradeWeight": {"S": 1, "A": 2, "B": 3, "C": 4, "D": 5, "E": 1},
        "strongWin": {"cards": [{"ownedGrades": ["S", "A", "B", "C", "D", "E"], "newGrades": ["B", "C"]},
                                {"ownedGrades": ["D"], "newGrades": ["D"]}],
                      "materials": 1, "grain": 2},
        "weakWin": {"cards": [{"ownedGrades": ["B", "C", "D"], "newGrades": ["C"]},
                              {"ownedGrades": ["D"], "newGrades": ["D"]}],
                    "materials": 0, "grain": 1},
        "strongLose": {"cards": [{"ownedGrades": ["B", "C", "D"], "newGrades": ["D"]}],
                       "materials": 0, "grain": 1},
        "weakLose": {"cards": [{"ownedGrades": ["C", "D"], "newGrades": ["D"]}],
                     "materials": 0, "grain": 0},
    },
}

# ────────────────────────────────────────────────────────────────
# 도적떼 — 농지 방어전 (GDD §5.11, 2026-09-21 기획자 지정)
# ────────────────────────────────────────────────────────────────
# 엑셀에 시트가 없다 — 기획자가 대화로 정한 값이라 여기가 정본이다(`ECONOMY`와 같은 자리).
# 엑셀에 「도적떼」 시트가 들어오면 여기를 지우고 그것을 읽는다.
#
#   · 도적 수 = 출몰 시 농지 레벨. `banditPieces`의 앞에서부터 그 수만큼 선다 —
#     그래서 **길이가 농지 최대 레벨과 같아야 하고 첫 칸은 King**이다(아래 `check_raid`).
#   · 능력치는 모두 같다. 레벨 = 농지 레벨이고, 레벨업마다 `growth`를 **번갈아** 찍는다
#     (Lv3 = HP·AT, Lv4 = HP·AT·HP). 책략·고유기술은 없다.
#   · 약탈 = 출몰 순간 군량의 `lootPct`% — **도적 수와 무관한 한 번의 비율**이다(2026-10-15 기획자 확정, 옛 「도적 하나당
#     10%」를 뒤집음). 항복 · 시간 초과면 그대로, 패배면 「살아 있는 도적 / 출몰한 도적」 비율만큼. 컬렉션(raidLoot)이 %p로 깎는다.
#   · 시간 값(분)은 서버와 클라이언트가 **같은 파일을 읽는다** — 두 벌로 적으면 한쪽만 낡는다.
RAID = {
    "bandit": {"might": 30, "intellect": 30, "leadership": 30, "grade": "D", "growth": ["hp", "at"]},
    "banditPieces": ["King", "Queen", "Rock", "Bishop", "Knight"],
    # 그림 — 2026-09-21 기획자 제공(`assets/farmland-battle/`). **도적 다섯이 한 벌을 함께 쓴다** —
    # 굽는 도구가 `id` 이름으로 한 번만 굽고(portraits/bandit.png 등), 장수 데이터의 `art`가 그걸 가리킨다.
    # 원본 경로는 `assets/` 기준이다. 없으면 건너뛴다(에셋 방침 — `assets/`는 git에 없다).
    "art": {
        "id": "bandit",
        "chars": "farmland-battle/Chars/도적떼.png",
        "inBattle": "farmland-battle/CharsInBattle/도적떼_초상화.jpg",
        "action": "farmland-battle/CharsAction/도적떼_5.png",
        # 전용 판 지도 — 장식 테두리 안쪽(원본 px)을 판 비율(25:15 칸 = 4:3)로 **가운데를 잘라** 쓴다.
        # 늘이면 산과 성이 찌그러진다(대전 판의 지도와 같은 규칙). 오른쪽 위 빈 표 · 왼쪽 아래 범례는 잘려 나간다
        "map": "farmland-battle/map/city_battle.jpg",
        "mapInner": [98, 92, 2544, 1502],
    },
    "banditNames": {
        "King": "도적 두목", "Queen": "도적 부두목", "Rock": "도적 창수",
        "Bishop": "도적 책사", "Knight": "도적 기병",
    },
    "lootPct": 30,
    # 출몰부터 자동 항복까지 · 그중 마지막 알림을 다시 띄우는 몫
    "responseMinutes": 10,
    "lastCallMinutes": 1,
    # [지금 전투] 뒤에 결과가 이만큼 안 오면 항복으로 정산한다 — 지는 판을 끊어도 이득이 없다
    "abandonMinutes": 60,
    # 「하루」의 경계 — KST 0시
    "dayUtcOffsetHours": 9,
}


def check_raid(buildings: dict) -> None:
    farm = next((b for b in buildings["buildings"] if b["id"] == "farm"), None)
    if farm is None:
        fail("[도적떼] 농지 건물이 없다")
        return
    pieces = RAID["banditPieces"]
    if len(pieces) != farm["maxLevel"]:
        fail(f"[도적떼] 도적 기물 {len(pieces)}개 ≠ 농지 최대 레벨 {farm['maxLevel']} — 도적 수가 농지 레벨이다")
    if not pieces or pieces[0] != "King":
        fail("[도적떼] 첫 도적은 King이어야 한다 — Lv1의 한 명이 곧 도적 King이다")
    if len(set(pieces)) != len(pieces):
        fail("[도적떼] 도적 기물이 겹친다 — 한 진영에 기물은 종류당 하나다")
    if set(RAID["banditNames"]) != set(pieces):
        fail("[도적떼] 도적 이름표가 기물과 어긋난다")
    if not 0 < RAID["lootPct"] <= 100:
        fail("[도적떼] 약탈률은 0 초과 100 이하여야 한다")
    art = RAID["art"]
    for key in ("chars", "inBattle", "action", "map"):
        src = ROOT / "assets" / art[key]
        if (ROOT / "assets").is_dir() and not src.is_file():
            fail(f"[도적떼] 그림 원본이 없다 — assets/{art[key]}")
    if RAID["lastCallMinutes"] >= RAID["responseMinutes"]:
        fail("[도적떼] 마지막 알림이 응답 시간보다 길다")


# ────────────────────────────────────────────────────────────────
# 추출
# ────────────────────────────────────────────────────────────────

problems: list[str] = []
notes: list[str] = []


def fail(msg: str) -> None:
    problems.append(msg)


def note(msg: str) -> None:
    notes.append(msg)


def extract_officers(wb: Workbook) -> list[dict]:
    officers = []
    for r in wb.rows("장수"):
        if len(r) < 8 or not r[0] or r[0] == "이름":
            continue
        name = fix_name(r[0])
        might, intel, lead = int(r[1]), int(r[2]), int(r[3])
        total, best, faction, grade = int(r[4]), int(r[5]), r[6], r[7]

        if total != might + intel + lead:
            fail(f"[장수] {name}: 합계 {total} ≠ {might + intel + lead}")
        if best != max(might, intel, lead):
            fail(f"[장수] {name}: 최고점 {best} ≠ {max(might, intel, lead)}")
        if grade not in GRADE_SCORE:
            fail(f"[장수] {name}: 알 수 없는 등급 {grade!r}")

        officers.append({
            "id": OFFICER_ID_PINS.get(name) or romanize(name),
            "name": name,
            "grade": grade,
            "might": might,
            "intellect": intel,
            "leadership": lead,
            "faction": FACTION_FIXES.get(faction, faction),
            "portrait": f"assets/Chars/{name}.png",
            "wtBase": 190 - lead,          # GDD §3.3
            "uniqueSkill": None,           # 아래에서 연결
        })
    return officers


# CSV 열 접미사 → 클라이언트 `Lang`(`packages/client/src/i18n/index.ts`) 코드.
# CSV는 BCP-47 스타일 하이픈(`pt-BR`·`es-419`·`zh-Hant`)을 쓰고, 클라이언트
# 열 개 언어 코드는 밑줄이다 — 여기서 한 번만 옮긴다.
BIO_LANGS: dict[str, str] = {
    "ko": "ko", "en": "en", "pt-BR": "pt_BR", "pt-PT": "pt_PT", "ja": "ja",
    "zh-Hant": "zh_Hant", "zh-Hans": "zh_Hans", "it": "it", "es-419": "es_419", "mn": "mn",
}


def extract_bios() -> dict[str, dict[str, dict[str, str]]]:
    """
    `assets/Languages/sam_people.csv`의 인물 열전 — G1(작업계획), `OfficerData.story`/
    `courtesyName`의 소스. **열 개 언어를 전부** 연결한다(2026-08-27 — "장수 열전도
    다국어 지원", CSV에 처음부터 `bio_en`·`bio_ja`… 아홉 벌이 다 있었는데 한국어
    한 벌만 쓰던 것을 마저 배선했다. 218명 전원, 열 언어 다 채워져 있다 —
    실측으로 확인).

    처음엔 `roster_kr.md`(사람이 읽는 산문)를 정규식으로 긁었는데, 이 CSV가
    **같은 218명을 이미 `name_ko`/`courtesy_ko`/`bio_ko` 열로 갈라 둔** 훨씬 안전한
    소스라 옮겼다 — 산문에서 "이름 (자)"를 다시 쪼갤 필요가 없다. `docs/*.xlsx`와
    같은 **읽기 전용 원본**이다.

    반환값은 한국어 이름을 키로, `{nameI18n: {lang: 값}, courtesyName: {lang: 값},
    story: {lang: 값}}` — 언어별 값 자체도 **있는 만큼만** 담는다(한 언어라도
    비어 있으면 그 언어 키가 빠진다 — 화면에서 한국어로 물러나는 자리는
    `officerById`를 읽는 클라이언트가 맡는다, `t()`의 "없으면 한국어로" 규약과
    같은 결). `name_ko`는 `nameI18n`에 안 담는다 — `OfficerData.name`이 이미
    그 값이라(id·Map 키로 쓰는 기준 언어), 굳이 맵 안에도 넣으면 두 자리가
    같은 값을 따로 관리하게 된다.
    """
    if not BIO_CSV.exists():
        note(f"[열전] {BIO_CSV} 를 찾을 수 없어 건너뛴다")
        return {}
    with BIO_CSV.open(encoding="utf-8-sig", newline="") as f:
        rows = list(csv.DictReader(f))
    out: dict[str, dict[str, dict[str, str]]] = {}
    for row in rows:
        name = fix_name((row.get("name_ko") or "").strip())
        if not name:
            continue
        name_by_lang: dict[str, str] = {}
        courtesy_by_lang: dict[str, str] = {}
        story_by_lang: dict[str, str] = {}
        for csv_suffix, lang in BIO_LANGS.items():
            if lang != "ko":
                other_name = (row.get(f"name_{csv_suffix}") or "").strip()
                if other_name:
                    name_by_lang[lang] = other_name
            courtesy = (row.get(f"courtesy_{csv_suffix}") or "").strip()
            story = (row.get(f"bio_{csv_suffix}") or "").strip()
            if courtesy:
                courtesy_by_lang[lang] = courtesy
            if story:
                story_by_lang[lang] = story
        if story_by_lang.get("ko"):
            out[name] = {
                "nameI18n": name_by_lang,
                "courtesyName": courtesy_by_lang,
                "story": story_by_lang,
            }
    return out


def attach_bios(officers: list[dict]) -> None:
    """`officers`에 `nameI18n`·`story`·`courtesyName`을 있는 만큼만 채운다
    (언어별 맵으로). 없는 장수는 그 필드 없이 남는다 — `OfficerData.story?`가
    이미 그 물러남을 계약으로 두고 있다(packages/data/src/index.ts)."""
    bios = extract_bios()
    if not bios:
        return
    officer_names = {o["name"] for o in officers}
    for o in officers:
        entry = bios.get(o["name"])
        if entry:
            if entry["nameI18n"]:
                o["nameI18n"] = entry["nameI18n"]
            if entry["courtesyName"]:
                o["courtesyName"] = entry["courtesyName"]
            o["story"] = entry["story"]
    missing = sorted(o["name"] for o in officers if "story" not in o)
    unmatched = sorted(set(bios) - officer_names)
    note(f"[열전] {len(officers) - len(missing)}/{len(officers)}명 연결(열 언어) — "
         f"누락 {len(missing)}명: {', '.join(missing)}")
    if unmatched:
        note(f"[열전] 열전에는 있지만 장수 이름과 안 맞는 {len(unmatched)}건 "
             f"(표기 차이로 보인다 — 확인 필요): {', '.join(unmatched)}")


SKILL_LORE_CSV = LANGUAGES / "sam_skills.csv"


def extract_skill_lore() -> tuple[dict[str, dict[str, str]], dict[str, dict[str, str]], dict[str, dict[str, str]]]:
    """
    `assets/Languages/sam_skills.csv`의 고유기술 열전 — `origin_{lang}`은
    `UniqueSkillDef.origin`, `name_{lang}`은 `nameI18n`, `text_{lang}`은
    `textI18n`의 소스다. 장수 열전(`extract_bios`)과 같은 규약이다: **열 개
    언어를 전부** 연결하고, 없는 언어는 그 키가 빠진다. `docs/*.xlsx`와 같은
    **읽기 전용 원본**이다. `origin`은 S급 30종 + E급 1종(고사가 있는 것)만
    채워져 있다 — 정형 효과뿐인 A/B급 9종은 고사가 없다. `name`/`text`는
    **40종 전부** 채워져 있다(스킬명·효과 서술은 등급과 무관하게 화면에 뜬다).

    스킬명(한글, `name_ko`)이 아니라 `id`(로마자 슬러그) 열로 스킬을 식별한다 —
    표시명은 재설계·오탈자 정정으로 바뀔 수 있어도 슬러그는 안정적이기 때문이다.

    반환값은 `(origin, name, text)` 세 쌍 — 각각 skill id를 키로, `{lang: 값}`.
    """
    if not SKILL_LORE_CSV.exists():
        note(f"[고유기술 열전] {SKILL_LORE_CSV} 를 찾을 수 없어 건너뛴다")
        return {}, {}, {}
    with SKILL_LORE_CSV.open(encoding="utf-8-sig", newline="") as f:
        rows = list(csv.DictReader(f))

    def collect(prefix: str, require_ko: bool) -> dict[str, dict[str, str]]:
        out: dict[str, dict[str, str]] = {}
        for row in rows:
            skill_id = (row.get("id") or "").strip()
            if not skill_id:
                continue
            by_lang: dict[str, str] = {}
            for csv_suffix, lang in BIO_LANGS.items():
                value = (row.get(f"{prefix}_{csv_suffix}") or "").strip()
                if value:
                    by_lang[lang] = value
            if by_lang.get("ko") or not require_ko:
                if by_lang:
                    out[skill_id] = by_lang
        return out

    return collect("origin", True), collect("name", True), collect("text", True)


def attach_skill_lore(skills: list[dict]) -> None:
    """`skills`에 `origin`·`nameI18n`·`textI18n`을 있는 만큼만 채운다(언어별
    맵으로). 없는 스킬은 그 필드 없이 남는다 — `UniqueSkillDef`의 세 필드가
    모두 optional인 것이 이미 그 물러남을 계약으로 두고 있다
    (packages/data/src/index.ts)."""
    origin_lore, name_lore, text_lore = extract_skill_lore()
    if not (origin_lore or name_lore or text_lore):
        return
    skill_ids = {s["id"] for s in skills}
    for s in skills:
        origin = origin_lore.get(s["id"])
        if origin:
            s["origin"] = origin
        name_i18n = name_lore.get(s["id"])
        if name_i18n:
            s["nameI18n"] = name_i18n
        text_i18n = text_lore.get(s["id"])
        if text_i18n:
            s["textI18n"] = text_i18n
    have_origin = sum(1 for s in skills if "origin" in s)
    have_name = sum(1 for s in skills if "nameI18n" in s)
    have_text = sum(1 for s in skills if "textI18n" in s)
    unmatched = sorted((set(origin_lore) | set(name_lore) | set(text_lore)) - skill_ids)
    note(f"[고유기술 열전] 유래 {have_origin}/{len(skills)}종(S+E급만 대상, "
         f"{sum(1 for s in skills if s['tier'] in ('S', 'E'))}종 중 {have_origin}종) · "
         f"이름 {have_name}/{len(skills)}종 · 효과 {have_text}/{len(skills)}종 연결(열 언어)")
    if unmatched:
        note(f"[고유기술 열전] 열전에는 있지만 스킬 id와 안 맞는 {len(unmatched)}건 "
             f"(id 변경으로 보인다 — 확인 필요): {', '.join(unmatched)}")


# 고유기술 유래를 줄인 것 (2026-11-20 기획자) — 고유기술 팝업의 판 그림이 비율을 지켜 고정 크기라, 유래가 긴 몇 종이
# 서양 언어 · 몽골어에서 판을 넘쳐 스크롤이 생겼다(`tools/skill_popup_fit.ts`가 잰다). **서양 언어 다섯 · 몽골어에서 넘친 기술만** 줄였다 —
# 한국어 · 일본어 · 중국어는 다 들어가 원문 그대로다. 줄인 뜻은 언어마다 같고 `_ko`가 그 한국어다(원문에서 구절을 덜어 낸 것 — 화면에는 안 쓴다).
# 원본(`sam_skills.csv` · 영웅론은 위 `SKILL_REDESIGNS`)은 읽기 전용이라 여기서 갈아 끼운다. 짝의 앞은 **원문의 첫머리**다 —
# 원문이 바뀌면(그 첫머리로 시작하지 않으면) 스스로 알린다. 그때는 줄인 글도 새 원문에 맞춰 다시 본다.
SKILL_ORIGIN_TRIMS: dict[str, dict[str, object]] = {
    "yeong-ung-ron": {   # 조조 「영웅론」 — 머리의 출처를 줄이고(괄호 속 장면 이름), 「이름을 하나하나 깎아내린」 구절과 끝의 교훈 문장을 뺀다
        "_ko": "[정사 + 연의 창작] 허도에 몸을 의탁한 유비는 채소밭이나 가꾸며 큰 뜻이 없는 사람처럼 지냈다. 조조는 그를 불러 푸른 매실에 술을 데우며 천하의 영웅이 누구냐고 묻고는 말했다. \"지금 천하의 영웅은 오직 그대와 이 조조뿐이오.\" 유비는 들고 있던 수저를 떨어뜨렸다.",
        "en": ("[Official History (the talk of heroes",
               "[Official History + Romance of the Three Kingdoms — literary invention] Sheltering under Cao Cao in Xuchang, Liu Bei tended a vegetable garden as if he had no ambitions at all. Cao Cao invited him over green plums and warmed wine, asked who the heroes of the realm were, and said: \"The only heroes under heaven today are you and I.\" Liu Bei dropped his chopsticks."),
        "es_419": ("[Historia oficial (la charla sobre héroes",
                   "[Historia oficial + Romance de los Tres Reinos — invención literaria] Refugiado bajo Cao Cao en Xuchang, Liu Bei cuidaba una huerta como si no tuviera ambición alguna. Cao Cao lo invitó a ciruelas verdes y vino tibio, le preguntó quiénes eran los héroes del reino y dijo: «Hoy los únicos héroes bajo el cielo son usted y yo.» A Liu Bei se le cayeron los palillos."),
        "it": ("[Storia ufficiale (Sanguozhi) (il discorso sugli eroi",
               "[Storia ufficiale + Romanzo dei Tre Regni — invenzione letteraria] Ospite di Cao Cao a Xuchang, Liu Bei coltivava un orto come se non avesse alcuna ambizione. Cao Cao lo invitò a prugne verdi e vino scaldato, gli chiese chi fossero gli eroi del regno e disse: «Oggi gli unici eroi sotto il cielo siete voi e io.» A Liu Bei caddero le bacchette."),
        "mn": ("[Албан түүх(баатрын яриа",
               "[Албан түүх + Романы зохиомол] Сюйчанд Цао Цаод хоргодсон Лю Бэй том зорилгогүй хүн мэт хүнсний ногоо тарьж суув. Цао Цао түүнийг урьж, ногоон чавгатай дарс халаан, тэнгэр доорх баатар хэн бэ гэж асуугаад хэлэв: \"Одоо тэнгэр доорх баатар гэвэл зөвхөн та бид хоёр л байна.\" Лю Бэй барьж байсан савхаа унагав."),
        "pt_BR": ("[História oficial (a conversa sobre heróis e os hashis",
                  "[História oficial + Romance dos Três Reinos — invenção literária] Abrigado sob Cao Cao em Xuchang, Liu Bei cuidava de uma horta como se não tivesse ambição alguma. Cao Cao o convidou para ameixas verdes e vinho aquecido, perguntou quem eram os heróis do reino e disse: \"Hoje, os únicos heróis sob o céu são você e eu.\" Liu Bei deixou cair os hashis."),
        "pt_PT": ("[História oficial (a conversa sobre heróis e os pauzinhos",
                  "[História oficial + Romance dos Três Reinos — invenção literária] Abrigado sob Cao Cao em Xuchang, Liu Bei cuidava de uma horta como se não tivesse ambição nenhuma. Cao Cao convidou-o para ameixas verdes e vinho aquecido, perguntou-lhe quem eram os heróis do reino e disse: \"Hoje, os únicos heróis sob o céu sois vós e eu.\" Liu Bei deixou cair os pauzinhos."),
    },
    "on-ju-cham-hwa-ung": {   # 관우 「온주참화웅」 — 원소가 코웃음친 문장과 「아직 이름 없던」을 뺀다
        "_ko": "[연의 창작, 정사에서는 손견의 공적] 동탁의 부장 화웅에게 제후들의 장수가 잇달아 목이 떨어지자 관우가 나서겠다 청했다. 조조는 뜨거운 술 한 잔을 따라 그를 배웅했다. 관우가 돌아왔을 때 술은 아직 식지 않았고, 화웅의 목은 이미 그의 손에 들려 있었다.",
        "en": ("[Romance of the Three Kingdoms — literary invention; in the Official History the feat belongs to Sun Jian]",
               "[Romance of the Three Kingdoms — literary invention; in the Official History the feat belongs to Sun Jian] One after another, the coalition's champions fell to Dong Zhuo's general Hua Xiong, until Guan Yu asked to go. Cao Cao poured him a cup of warm wine to see him off. By the time Guan Yu returned, the wine had not yet gone cold, and Hua Xiong's head was already in his hand."),
        "es_419": ("[Romance de los Tres Reinos — invención literaria; en la Historia oficial la hazaña",
                   "[Romance de los Tres Reinos — invención literaria; en la Historia oficial la hazaña pertenece a Sun Jian] Cuando el general de Dong Zhuo, Hua Xiong, ya había cobrado las cabezas de un general tras otro entre los señores aliados, Guan Yu pidió permiso para enfrentarlo. Cao Cao le sirvió una copa de vino caliente antes de despedirlo. Cuando Guan Yu regresó, el vino ni siquiera se había enfriado — y la cabeza de Hua Xiong ya pendía de su mano."),
        "it": ("[Romanzo dei Tre Regni — invenzione letteraria; nella Storia ufficiale il merito",
               "[Romanzo dei Tre Regni — invenzione letteraria; nella Storia ufficiale il merito è di Sun Jian] Quando i generali dei signori della guerra caddero uno dopo l'altro per mano di Hua Xiong, luogotenente di Dong Zhuo, Guan Yu si fece avanti. Cao Cao gli versò una coppa di vino caldo per congedarlo. Quando Guan Yu tornò, il vino era ancora caldo e la testa di Hua Xiong era già in mano sua."),
        "mn": ("[Романы зохиомол, Албан түүхэнд энэ гавьяа",
               "[Романы зохиомол, Албан түүхэнд энэ гавьяа Сунь Цзянийх] Дун Чжогийн жанжин Хуа Сюньд ноёдын цэргийн жанжид дараалан толгойгоо алдахад, Гуань Юй өөрийгөө гарах болтугай хэмээн хүсэв. Цао Цао дулаахан архины аяга барьж түүнийг үдэв. Гуань Юй буцаж ирэхэд архи ердөө хараахан хөрөөгүй байсан бөгөөд Хуа Сюньгийн толгой аль хэдийн түүний гарт байлаа."),
        "pt_BR": ("[Romance dos Três Reinos — invenção literária, na história oficial o feito é de Sun Jian] Um general",
                  "[Romance dos Três Reinos — invenção literária, na história oficial o feito é de Sun Jian] Um general dos senhores da guerra após outro caiu decapitado diante de Hua Xiong, oficial de Dong Zhuo, até que Guan Yu se ofereceu para enfrentá-lo. Cao Cao serviu-lhe uma taça de vinho quente para a despedida. Quando Guan Yu voltou, o vinho ainda não tinha esfriado — e a cabeça de Hua Xiong já pendia em sua mão."),
        "pt_PT": ("[Romance dos Três Reinos — invenção literária, na história oficial o feito é de Sun Jian] Um general",
                  "[Romance dos Três Reinos — invenção literária, na história oficial o feito é de Sun Jian] Um general dos senhores da guerra após outro caiu diante de Hua Xiong, oficial de Dong Zhuo, até que Guan Yu se ofereceu para o enfrentar. Cao Cao serviu-lhe uma taça de vinho quente. Quando Guan Yu regressou, o vinho ainda estava quente — e a cabeça de Hua Xiong já lhe pendia da mão."),
    },
    "gan-noe-do-ji": {   # 조운 「간뇌도지」 — 미부인과 우물 이야기를 빼고 「아두를 품에 안았다」만 남긴다
        "_ko": "[연의, 장판파 활약 자체는 정사] 장판파에서 유비의 일행이 뿔뿔이 흩어지자, 조운은 홀로 말을 돌려 적진 한복판으로 뛰어들어 어린 아두를 품에 안았다. 조조군 수십 겹을 창 하나로 뚫고 나오며 되뇐 말은 하나였다 — \"이 몸이 간과 뇌를 땅에 쏟더라도.\"",
        "en": ("[Romance of the Three Kingdoms — literary; the feat at Changban",
               "[Romance of the Three Kingdoms — literary; the feat at Changban itself is Official History] When Liu Bei's column scattered at Changban, Zhao Yun alone wheeled his horse back into the heart of the enemy and gathered the infant Ah Dou into his arms. Cutting through dozens of ranks of Cao Cao's army with a single spear, he repeated one vow the whole way through — \"though my liver and brain be spilled upon this ground.\""),
        "es_419": ("[Romance de los Tres Reinos — la hazaña en Changban",
                   "[Romance de los Tres Reinos — la hazaña en Changban proviene de la Historia oficial] Cuando la comitiva de Liu Bei se dispersó en Changban, Zhao Yun dio media vuelta él solo, se lanzó al corazón de las líneas enemigas y tomó en brazos al pequeño Adou. Con una sola lanza atravesó decenas de filas de Cao Cao, repitiendo una sola frase: «aunque mi hígado y mi cerebro cubran esta tierra»."),
        "it": ("[Romanzo dei Tre Regni — invenzione letteraria; le gesta a Changban",
               "[Romanzo dei Tre Regni — invenzione letteraria; le gesta a Changban in sé sono storia ufficiale] Quando il seguito di Liu Bei si disperse a Changban, Zhao Yun fece voltare da solo il proprio cavallo, si gettò nel cuore delle linee nemiche e strinse al petto il piccolo Adou. Aprendosi la strada con una sola lancia attraverso decine di file di soldati di Cao Cao, ripeteva un solo pensiero: «Fosse anche per spargere al suolo fegato e cervello»."),
        "mn": ("[Роман, Чанбаны тулаанд",
               "[Роман, Чанбаны тулаанд гаргасан гавьяа нь Албан түүх] Чанбань дор Лю Бэйн бүлэг тарж бутрахад, Чжао Юнь ганцаараа морио эргүүлж дайсны голд дайрч ороод бяцхан А Доуг тэвэрч авав. Цао Цаогийн цэргийн хэдэн арван давхаргыг ганц жадаар цоолж гарахдаа зөвхөн нэг л зүйлийг давтав — \"Энэ бие элэг тархиа газарт асгасан ч гэсэн.\""),
        "pt_BR": ("[Romance dos Três Reinos — mas a proeza em Changban é histórica] Quando a comitiva de Liu Bei se dispersou em Changban, Zhao Yun sozinho",
                  "[Romance dos Três Reinos — mas a proeza em Changban é histórica] Quando a comitiva de Liu Bei se dispersou em Changban, Zhao Yun sozinho virou o cavalo, mergulhou no meio das tropas inimigas e abraçou contra o peito o pequeno A Dou. Rasgando dezenas de fileiras do exército de Cao Cao com uma única lança, repetia uma única frase — \"ainda que eu derrame fígado e cérebro pelo chão.\""),
        "pt_PT": ("[Romance dos Três Reinos — mas a proeza em Changban é histórica] Quando a comitiva de Liu Bei se dispersou em Changban, Zhao Yun, sozinho",
                  "[Romance dos Três Reinos — mas a proeza em Changban é histórica] Quando a comitiva de Liu Bei se dispersou em Changban, Zhao Yun, sozinho, virou o cavalo, mergulhou no meio das tropas inimigas e abraçou contra o peito o pequeno A Dou. Rasgando dezenas de fileiras do exército de Cao Cao com uma única lança, repetia uma só frase — \"ainda que eu derrame fígado e cérebro pelo chão.\""),
    },
    "go-yuk-ji-chaek": {   # 주유 「고육지책」 — 「곤장 백 대」와 「등 뒤의 상처만큼 진한 신뢰」를 뺀다
        "_ko": "[정사(항복 서신)+연의(태형 장면)] 화공을 앞두고 주유는 노장 황개와 짜고 군영회의에서 일부러 그를 매질했다. 살이 터진 몸으로 황개는 조조에게 항복 편지를 보냈다. 조조는 그것을 믿었고, 그 대가는 불타는 함대였다.",
        "en": ("[Official History (the surrender letter) + Romance embellishment (the flogging scene)]",
               "[Official History (the surrender letter) + Romance embellishment (the flogging scene)] Before the fire attack, Zhou Yu conspired with the veteran Huang Gai to have him flogged before the assembled officers. His flesh split open, Huang Gai then sent Cao Cao a letter of surrender. Cao Cao believed it. The price of that belief was his burning fleet."),
        "es_419": ("[Historia oficial (la carta de rendición) + Romance de los Tres Reinos — la escena del castigo]",
                   "[Historia oficial (la carta de rendición) + Romance de los Tres Reinos — la escena del castigo] Antes del ataque de fuego, Zhou Yu se confabuló con el veterano Huang Gai para azotarlo deliberadamente en pleno consejo de guerra. Con la espalda desgarrada, Huang Gai envió a Cao Cao una carta de rendición. Cao Cao la creyó — y el precio fue una flota entera envuelta en llamas."),
        "it": ("[Storia ufficiale (la lettera di resa) + Romanzo dei Tre Regni (la scena della fustigazione)]",
               "[Storia ufficiale (la lettera di resa) + Romanzo dei Tre Regni (la scena della fustigazione)] Prima dell'attacco col fuoco, Zhou Yu si accordò col vecchio generale Huang Gai per farlo frustare pubblicamente durante un consiglio di guerra. Con il corpo lacerato, Huang Gai inviò poi a Cao Cao una lettera di resa. Cao Cao ci credette — e ne pagò il prezzo con la sua intera flotta in fiamme."),
        "mn": ("[Албан түүх(бууж өгөх бичиг)+Роман(ташуурдах үзэгдэл)]",
               "[Албан түүх(бууж өгөх бичиг)+Роман(ташуурдах үзэгдэл)] Галт довтолгооны өмнө Чжоу Юй ахмад жанжин Хуан Гайтай далд хуйвалдаж, цэргийн зөвлөлдөх хурал дээр санаатайгаар түүнийг ташуурдав. Арьс нь хагарсан Хуан Гай Цао Цаод бууж өгөх захидал илгээв. Цао Цао үүнд итгэсэн бөгөөд түүний үнэ бол шатаж буй флот байв."),
        "pt_BR": ("[História oficial (a carta de rendição) + Romance dos Três Reinos (a cena do castigo)] Antes do ataque de fogo, Zhou Yu combinou com o velho general Huang Gai e, em pleno conselho de guerra, mandou açoitá-lo de propósito. Cem golpes de bastão depois, com a carne aberta, a carta de rendição que Huang Gai enviou a Cao Cao carregava uma confiança tão densa quanto as feridas nas costas. Cao Cao acreditou —",
                  "[História oficial (a carta de rendição) + Romance dos Três Reinos (a cena do castigo)] Antes do ataque de fogo, Zhou Yu combinou com o velho general Huang Gai e, em pleno conselho de guerra, mandou açoitá-lo de propósito. Com a carne aberta, Huang Gai enviou a Cao Cao uma carta de rendição. Cao Cao acreditou — e o preço foi a frota inteira em chamas."),
        "pt_PT": ("[História oficial (a carta de rendição) + Romance dos Três Reinos (a cena do castigo)] Antes do ataque de fogo, Zhou Yu combinou com o velho general Huang Gai e, em pleno conselho de guerra, mandou açoitá-lo de propósito. Cem golpes de bastão depois, com a carne aberta, a carta de rendição que Huang Gai enviou a Cao Cao carregava uma confiança tão densa quanto as feridas nas costas. Cao Cao acreditou nela",
                  "[História oficial (a carta de rendição) + Romance dos Três Reinos (a cena do castigo)] Antes do ataque de fogo, Zhou Yu combinou com o velho general Huang Gai e, em pleno conselho de guerra, mandou açoitá-lo de propósito. Com a carne aberta, Huang Gai enviou a Cao Cao uma carta de rendição. Cao Cao acreditou nela — e o preço foi a frota inteira em chamas."),
    },
    "baek-bo-cheon-yang": {   # 황충 「백보천양」 — 「목숨을 노렸다면 그 자리에서 끝났을 거리」를 뺀다
        "_ko": "[연의, 원류는 양유기 고사] 장사성 아래서 관우와 마주친 황충은 짐짓 패주하다 조교 앞에서 몸을 돌려 활시위를 당겼다. 화살은 정확히 관우의 투구 끈만을 끊어놓았다. \"백 걸음 밖 버들잎을 꿰뚫는다\"던 명궁의 이름이, 이날 이후로 황충의 것이 되었다.",
        "pt_BR": ("[Romance dos Três Reinos — origem na lenda de Yang Youji] Diante de Guan Yu, ao pé de Changsha, Huang Zhong fingiu a fuga — e, junto à ponte, girou o corpo e retesou o arco. A flecha cortou apenas a correia do elmo de Guan Yu; se quisesse",
                  "[Romance dos Três Reinos — origem na lenda de Yang Youji] Diante de Guan Yu, ao pé de Changsha, Huang Zhong fingiu a fuga — e, junto à ponte, girou o corpo e retesou o arco. A flecha cortou apenas a correia do elmo de Guan Yu. O nome do arqueiro lendário que \"fura uma folha de salgueiro a cem passos\" passou, daquele dia em diante, a ser dele."),
        "pt_PT": ("[Romance dos Três Reinos — origem na lenda de Yang Youji] Diante de Guan Yu, ao pé de Changsha, Huang Zhong fingiu a fuga — e, junto à ponte, girou o corpo e retesou o arco. A flecha cortou apenas a correia do elmo de Guan Yu; quisesse",
                  "[Romance dos Três Reinos — origem na lenda de Yang Youji] Diante de Guan Yu, ao pé de Changsha, Huang Zhong fingiu a fuga — e, junto à ponte, girou o corpo e retesou o arco. A flecha cortou apenas a correia do elmo de Guan Yu. O nome do arqueiro lendário que \"fura uma folha de salgueiro a cem passos\" passou, a partir desse dia, a ser dele."),
        "en": ("[Romance of the Three Kingdoms — literary; the idiom itself traces to the legend of Yang Youji]",
               "[Romance of the Three Kingdoms — literary; the idiom itself traces to the legend of Yang Youji] Beneath Changsha, facing Guan Yu, Huang Zhong feigned defeat — then wheeled about before the bridge and drew his bow. The arrow sheared cleanly through the strap of Guan Yu's helmet, nothing more. The old marksman's title, \"he who pierces a willow leaf from a hundred paces,\" belonged to Huang Zhong from that day on."),
        "es_419": ("[Romance de los Tres Reinos — invención literaria, origen en la leyenda de Yang Youji]",
                   "[Romance de los Tres Reinos — invención literaria, origen en la leyenda de Yang Youji] Bajo los muros de Changsha, Huang Zhong se topó con Guan Yu. Fingió huir, pero justo frente al puente giró en su silla y tensó el arco. La flecha cortó únicamente la correa del yelmo de Guan Yu. Desde ese día, el título del arquero legendario que «atraviesa una hoja de sauce a cien pasos» pasó a ser suyo."),
        "it": ("[Romanzo dei Tre Regni — invenzione letteraria; origine nella leggenda di Yang Youji]",
               "[Romanzo dei Tre Regni — invenzione letteraria; origine nella leggenda di Yang Youji] Sotto le mura di Changsha, Huang Zhong si trovò faccia a faccia con Guan Yu. Finse una ritirata, ma davanti al ponte si voltò di scatto e tese l'arco. La freccia recise solo il laccio dell'elmo di Guan Yu. Da quel giorno, il nome del leggendario arciere capace di «trafiggere un salice a cento passi» divenne il suo."),
        "mn": ("[Роман, эх сурвалж нь Ян Юйзигийн үлгэр]",
               "[Роман, эх сурвалж нь Ян Юйзигийн үлгэр] Чанша хотын дор Гуань Юйтэй тулгарсан Хуан Чжун дүр эсгэн ухарч, гүүрний өмнө эргэж нумаа татав. Сум яг Гуань Юйгийн дуулгын уяаг л таслав. \"Зуун алхамын цаанаас улиасны навчийг цоолдог\" гэсэн авьяаслаг харваачийн нэр, энэ өдрөөс хойш Хуан Чжунгийнх болов."),
    },
    "yu-eon-gye-chaek": {   # 곽가 「유언계책」(이탈리아어만 넘쳤다) — 머리를 줄이고 「곽가는 눈을 감았다」를 뺀다
        "_ko": "[정사(계책)+통설(유언 형태)] 병으로 쓰러지기 직전, 곽가는 마지막 진언을 남겼다 — \"급히 치면 저들이 뭉치고, 늦추면 스스로 죽인다.\" 조조가 군을 물리자, 정말로 얼마 지나지 않아 원씨 형제의 목이 스스로 배달되어 왔다.",
        "es_419": ("[Historia oficial (la estratagema) + tradición popular (la forma de testamento)]",
                   "[Historia oficial (la estratagema) + tradición popular (la forma de testamento)] Momentos antes de sucumbir a la enfermedad, Guo Jia dejó su último consejo: «atacadlos deprisa y se unirán; dadles tiempo y se destruirán entre ellos». Cao Cao retiró sus tropas, y no pasó mucho tiempo antes de que las cabezas de los hermanos Yuan llegaran por su propia mano."),
        "it": ("[Storia ufficiale (Sanguozhi) (lo stratagemma)",
               "[Storia ufficiale (lo stratagemma) + tradizione diffusa (le ultime parole)] Poco prima di soccombere alla malattia, Guo Jia lasciò il suo ultimo consiglio: «Attaccateli subito, e si uniranno; concedete loro tempo, e si distruggeranno da soli». Cao Cao ritirò le truppe, e non passò molto tempo prima che le teste dei fratelli Yuan arrivassero, recapitate da sole."),
    },
    "in-jung-yeo-po-ma-jung-jeok-to": {   # 여포 「인중여포 마중적토」(몽골어만 넘쳤다) — 끝의 「여러 주인을 전전하는 내내」 문장을 뺀다
        "_ko": "[배송지주 인용] \"사람 중엔 여포요, 말 중엔 적토마라\" — 당대 사람들은 이 둘을 한데 묶어 불렀다. 무력으로는 누구도 그를 넘어서지 못했고, 그가 탄 준마 또한 마찬가지였다.",
        "mn": ("[Пэй Сунчжигийн тайлбараас иш татсан]",
               "[Пэй Сунчжигийн тайлбараас иш татсан] Тухайн үеийн хүмүүс \"Хүмүүсийн дунд Люй Бу, адуунуудын дунд Улаан Туулай\" гэж эдгээр хоёрыг хамтад нь дуудаж байв. Хүчний хувьд хэн ч түүнийг давж чадаагүй, түүний унасан хурдан морь ч мөн адил байлаа."),
    },
    # ── 아래 9종은 한 줄 이하로 넘치던 것 (2026-11-20 둘째 묶음) ──
    "hwang-je-ong-rip": {   # 헌제 「황제옹립」 — 「병력도 영지도 없었지만 그 이름만은」 문장을 뺀다
        "_ko": "[정사] 동탁이 소제를 폐하고 옹립한 순간부터, 헌제의 곁을 지킨 자는 계속 바뀌었다 — 동탁이 죽자 이각과 곽사가, 그들이 스러지자 조조가 그를 거두었다. \"천자를 끼고 제후에게 호령한다\"는 말이 세상에 떠돈 것도 이 때문이었다.",
        "es_419": ("[Historia oficial (Sanguozhi)] Desde el momento en que Dong Zhuo depuso",
                   "[Historia oficial (Sanguozhi)] Desde el momento en que Dong Zhuo depuso al joven emperador Shao y entronizó a Xian en su lugar, quienes rodeaban a este último no dejaron de cambiar — cuando Dong Zhuo cayó, fueron Li Jue y Guo Si; cuando ellos se desvanecieron, fue Cao Cao quien lo recogió. De ahí nació el dicho que recorrió el mundo entero: «sostener al Hijo del Cielo para dar órdenes a los señores feudales»."),
        "it": ("[Storia ufficiale (Sanguozhi)] Dal momento in cui Dong Zhuo depose",
               "[Storia ufficiale (Sanguozhi)] Dal momento in cui Dong Zhuo depose il giovane Shao Di e lo insediò sul trono, chi vegliava al fianco dell'Imperatore Xian continuò a cambiare — morto Dong Zhuo, furono Li Jue e Guo Si a raccoglierlo, e quando anche loro caddero fu Cao Cao a prenderlo sotto la sua ala. Fu così che nacque il detto: «Tenere l'Imperatore in pugno per comandare ai signori della guerra»."),
    },
    "baek-gi-geop-wi-yeong": {   # 감녕 「백기겁위영」 — 「배불리 먹인 뒤」 · 「목책을 뽑고」를 뺀다
        "_ko": "[정사] 조조의 대군이 유수를 압박하자, 감녕은 정예 백여 명을 손수 뽑아 한밤중에 곧장 적진 한복판으로 쳐들어갔다. 수십 명을 베고는 유유히 돌아왔고, 조조군이 뒤늦게 북을 울렸을 땐 이미 아군 진영이었다.",
        "es_419": ("[Historia oficial (Sanguozhi)] Cuando el gran ejército de Cao Cao presionaba Ruxu",
                   "[Historia oficial (Sanguozhi)] Cuando el gran ejército de Cao Cao presionaba Ruxu, Gan Ning escogió con su propia mano a un centenar de soldados de élite y, en plena noche, cargó derecho contra el corazón del campamento enemigo. Degolló a decenas de hombres y regresó sin prisa — cuando las tropas de Cao Cao por fin hicieron sonar los tambores de alarma, él ya estaba de vuelta en su propio campamento."),
    },
    "byeong-gwi-sin-sok": {   # 서황 「병귀신속」 — 「그 말대로 움직인 군은 오환을 급습해 무너뜨렸다」를 뺀다
        "_ko": "[정사, 발화자는 곽가] 오환 정벌을 앞두고 보급부대에 발이 묶이자, 곽가는 치중을 버리고 가볍게 무장한 채 치달으라 진언했다 — \"용병은 신속함을 귀하게 여긴다.\" 번성을 향해 밤낮없이 군을 몰아친 서황의 진군도, 이 한마디가 가리키는 그대로였다.",
        "es_419": ("[Historia oficial (Sanguozhi), palabras originales de Guo Jia]",
                   "[Historia oficial (Sanguozhi), palabras originales de Guo Jia] Con la campaña contra los Wuhuan estancada por los carros de suministros, Guo Jia aconsejó abandonar el bagaje y avanzar ligeros: «en la guerra, lo que vale es la velocidad». La marcha de Xu Huang hacia Fancheng, día y noche sin descanso, no fue sino esa misma máxima hecha carne."),
        "it": ("[Storia ufficiale (Sanguozhi), le parole sono di Guo Jia]",
               "[Storia ufficiale (Sanguozhi), le parole sono di Guo Jia] Con la campagna contro i Wuhuan bloccata dai carriaggi di rifornimento, Guo Jia consigliò di abbandonarli e avanzare a marce forzate, leggeri — «in guerra, la rapidità è la virtù suprema». Quando Xu Huang spinse i suoi uomini verso Fancheng senza sosta, notte e giorno, non fece che incarnare quella stessa parola."),
        "pt_BR": ("[História oficial (Sanguozhi) — a frase é de Guo Jia] Antes da campanha contra os Wuhuan, com a bagagem travando",
                  "[História oficial (Sanguozhi) — a frase é de Guo Jia] Antes da campanha contra os Wuhuan, com a bagagem travando o avanço, Guo Jia aconselhou abandonar o trem de suprimentos e cavalgar leve — \"na guerra, a rapidez é o que vale.\" A marcha implacável de Xu Huang rumo a Fancheng, dia e noite sem parar, foi exatamente o que essa frase apontava."),
        "pt_PT": ("[História oficial (Sanguozhi) — a frase é de Guo Jia] Antes da campanha contra os Wuhuan, com a bagagem a travar",
                  "[História oficial (Sanguozhi) — a frase é de Guo Jia] Antes da campanha contra os Wuhuan, com a bagagem a travar o avanço, Guo Jia aconselhou abandonar o trem de suprimentos e cavalgar leve — \"na guerra, a rapidez é o que vale.\" A marcha implacável de Xu Huang rumo a Fancheng, dia e noite sem parar, foi exatamente aquilo que essa frase apontava."),
    },
    "hwa-so-yeon-yeong": {   # 육손 「화소연영」 — 「맞서 싸우는 대신」 · 「여름 무더위에 지친」을 뺀다
        "_ko": "[정사] 관우와 장비의 원수를 갚겠다며 유비가 대군을 몰고 오자, 젊은 도독 육손은 물러서고 또 물러섰다. 촉한군이 산림 속에 백여 리 진영을 늘어세운 순간을 육손은 놓치지 않았다. 불길은 하룻밤 사이 그 긴 진영을 처음부터 끝까지 집어삼켰다.",
        "es_419": ("[Historia oficial (Sanguozhi)] Cuando Liu Bei lanzó su gran ejército",
                   "[Historia oficial (Sanguozhi)] Cuando Liu Bei lanzó su gran ejército jurando vengar a Guan Yu y Zhang Fei, el joven comandante Lu Xun retrocedió una y otra vez. No dejó pasar el instante en que las tropas de Shu extendieron sus campamentos a lo largo de cientos de li entre los bosques. Las llamas devoraron esa larga cadena de campamentos, de principio a fin, en una sola noche."),
        "pt_BR": ("[História oficial (Sanguozhi)] Quando Liu Bei lançou um grande exército jurando vingar Guan Yu e Zhang Fei, o jovem comandante Lu Xun, em vez de enfrentá-lo",
                  "[História oficial (Sanguozhi)] Quando Liu Bei lançou um grande exército jurando vingar Guan Yu e Zhang Fei, o jovem comandante Lu Xun recuou — e recuou de novo. O momento em que as tropas de Shu-Han se estenderam por mais de cem li em acampamentos entre a floresta, Lu Xun não deixou escapar. As chamas engoliram aquela longa linha de campos, do início ao fim, numa única noite."),
        "pt_PT": ("[História oficial (Sanguozhi)] Quando Liu Bei lançou um grande exército jurando vingar Guan Yu e Zhang Fei, o jovem comandante Lu Xun, em vez de o enfrentar",
                  "[História oficial (Sanguozhi)] Quando Liu Bei lançou um grande exército jurando vingar Guan Yu e Zhang Fei, o jovem comandante Lu Xun recuou — e recuou de novo. O momento em que as tropas de Shu-Han se estenderam por mais de cem li em acampamentos entre a floresta, Lu Xun não o deixou escapar. As chamas engoliram aquela longa linha de campos, do princípio ao fim, numa única noite."),
    },
    "se-han-ji-song-baek": {   # 방덕 「세한지송백」 — 「항복을 권하는」을 뺀다(머리의 Sanguozhi도)
        "_ko": "[정사(행적)+『논어』(성어)] 관우와 맞서야 했던 방덕은 관을 짊어지고 전장에 나섰다 — 살아 돌아오지 않겠다는 뜻이었다. 홍수에 휩쓸려 사로잡히고도 관우 앞에서 끝내 무릎 꿇지 않았다. \"추운 겨울이 와서야 소나무와 잣나무가 늦게 시듦을 안다\"던 옛말이, 이날 이후 그의 이름과 함께 불렸다.",
        "es_419": ("[Historia oficial (los hechos) + las Analectas de Confucio (el proverbio)]",
                   "[Historia oficial (los hechos) + las Analectas de Confucio (el proverbio)] Obligado a enfrentar a Guan Yu, Pang De marchó al campo de batalla cargando su propio ataúd — una promesa de no volver con vida. Arrastrado por la inundación y capturado, se negó hasta el final a doblar la rodilla ante Guan Yu. El viejo dicho — «solo cuando llega el frío del invierno se sabe que el pino y el ciprés son los últimos en marchitarse» — quedó desde ese día unido a su nombre."),
        "pt_BR": ("[História oficial (Sanguozhi, os feitos) + os Analectos de Confúcio (a expressão)] Obrigado a enfrentar Guan Yu, Pang De partiu para a batalha carregando",
                  "[História oficial (os feitos) + os Analectos de Confúcio (a expressão)] Obrigado a enfrentar Guan Yu, Pang De partiu para a batalha carregando seu próprio caixão — um sinal de que não voltaria com vida. Arrastado pela enchente e capturado, recusou-se a ajoelhar diante de Guan Yu até o fim. O velho dito — \"só no rigor do inverno se sabe que o pinheiro e o cipreste murcham por último\" — passou, desde esse dia, a ser pronunciado junto ao seu nome."),
        "pt_PT": ("[História oficial (Sanguozhi, os feitos) + os Analectos de Confúcio (a expressão)] Obrigado a enfrentar Guan Yu, Pang De partiu para a batalha a carregar",
                  "[História oficial (os feitos) + os Analectos de Confúcio (a expressão)] Obrigado a enfrentar Guan Yu, Pang De partiu para a batalha a carregar o próprio caixão — sinal de que não voltaria com vida. Arrastado pela cheia e capturado, recusou-se a ajoelhar diante de Guan Yu até ao fim. O velho dito — \"só no rigor do inverno se sabe que o pinheiro e o cipreste murcham por último\" — passou, desde esse dia, a pronunciar-se junto ao seu nome."),
    },
    "baek-ui-do-gang": {   # 여몽 「백의도강」(이탈리아어만) — 「경보는 단 한 번도 울리지 않았고」를 뺀다
        "_ko": "[정사] 관우가 번성을 노리고 북으로 올라간 사이, 여몽은 정예병을 배 밑창에 숨기고 노 젓는 병사들에게 흰옷을 입혀 장삿배로 위장시켰다. 강변 봉수대를 하나씩 소리 없이 덮쳐 나가는 그 배는, 관우 쪽에서 보기엔 그저 오가는 상선일 뿐이었다. 형주는 그렇게 통째로 넘어갔다.",
        "it": ("[Storia ufficiale (Sanguozhi)] Mentre Guan Yu risaliva verso nord",
               "[Storia ufficiale] Mentre Guan Yu risaliva verso nord per assediare Fancheng, Lu Meng nascose le sue truppe scelte nella stiva delle navi e vestì i rematori con abiti bianchi, travestendo tutto da flotta mercantile. Nave dopo nave, colpirono in silenzio le torri di segnalazione lungo il fiume — agli occhi degli uomini di Guan Yu sembravano solo battelli di passaggio. E Jingzhou cadde intera, così, senza rumore."),
    },
    "byeon-hwa-mu-ssang": {   # 장합 「변화무쌍」(몽골어만) — 「원소를 떠나 조조에게 온 뒤」를 뺀다
        "_ko": "[정사, 인물 총평] 장합은 오자양장의 한 명으로 자리 잡았고, 제갈량의 북벌에서 촉군의 수를 가장 잘 읽어내는 위나라 쪽 유일한 대항마로 꼽혔다. 정형화된 틀에 갇히지 않고 상황 따라 바꾸는 그 용병술이, 그의 이름 앞에 항상 따라붙었다.",
        "mn": ("[Албан түүх, хүний ерөнхий үнэлгээ] Чжан Хэ Юань Шаог",
               "[Албан түүх, хүний ерөнхий үнэлгээ] Чжан Хэ Вэй улсын таван агуу жанжны нэг болж, Чжугэ Лянгийн хойд аян дайнд Шу улсын цэргийн байдлыг хамгийн сайн уншдаг Вэй талын цорын ганц өрсөлдөгч гэж тооцогддог байв. Тогтсон хэлбэрт баригдалгүй, нөхцөл байдлаас хамааран өөрчлөгддөг тэр цэргийн ур чадвар түүний нэрийн өмнө үргэлж дагаж явдаг байлаа."),
    },
    "gu-beol-jung-won": {   # 강유 「구벌중원」(몽골어만) — 「국력의 차이도, 조정의 견제도 그를 멈추진 못했다」를 뺀다
        "_ko": "[정사(북벌)+후대 요약(숫자)] 제갈량이 남긴 뜻을 홀로 짊어진 강유는 위나라를 향해 몇 번이고 다시 칼을 뽑았다. 이기지 못해도 물러섰다가 또 나아갔다. 그렇게 거듭된 출정이 \"아홉 번 중원을 정벌했다\"는 이름으로 남았다.",
        "mn": ("[Албан түүх(хойд аян дайн)+хожмын хураангуй(тоо)]",
               "[Албан түүх(хойд аян дайн)+хожмын хураангуй(тоо)] Чжугэ Лянгийн үлдээсэн зорилгыг ганцаараа үүрсэн Цзян Вэй Вэй улс руу дахин дахин илд сугалав. Ялалгүй ухарсан ч дахин урагшилдаг байв. Ийнхүү давтагдсан аян дайн \"Төв Талыг есөн удаа дайлсан\" гэдэг нэрээр үлджээ."),
    },
    "yeon-hwan-gye": {   # 방통 「연환계」 — 「널판을 깔면」 · 「조조는 그 말을 그대로 따랐다」를 뺀다
        "_ko": "[연의 창작] 조조 진영에 몸을 숨긴 방통은, 뱃멀미로 지친 북방 수군을 구실 삼아 계책 하나를 던졌다 — 배를 전부 쇠사슬로 엮으면 마치 평지처럼 안정될 것이라고. 훗날 황개의 불길이 닥쳤을 때, 사슬로 묶인 배들은 단 한 척도 달아나지 못했다.",
        "pt_BR": ("[Romance dos Três Reinos — invenção literária] Infiltrado no campo de Cao Cao, Pang Tong usou como pretexto o enjoo da marinha do norte para lançar um plano — prender todos os barcos com correntes e estender tábuas por cima, e ficariam estáveis como terra firme. Cao Cao seguiu o conselho à risca.",
                  "[Romance dos Três Reinos — invenção literária] Infiltrado no campo de Cao Cao, Pang Tong usou como pretexto o enjoo da marinha do norte para lançar um plano — prender todos os barcos com correntes, e ficariam estáveis como terra firme. Quando o fogo de Huang Gai enfim chegou, nenhum daqueles barcos acorrentados conseguiu fugir."),
        "pt_PT": ("[Romance dos Três Reinos — invenção literária] Infiltrado no campo de Cao Cao, Pang Tong usou como pretexto o enjoo da marinha do norte para lançar um plano — prender todos os barcos com correntes e estender tábuas por cima, e ficariam estáveis como terra firme. Cao Cao seguiu o conselho à letra.",
                  "[Romance dos Três Reinos — invenção literária] Infiltrado no campo de Cao Cao, Pang Tong usou como pretexto o enjoo da marinha do norte para lançar um plano — prender todos os barcos com correntes, e ficariam estáveis como terra firme. Quando o fogo de Huang Gai enfim chegou, nenhum daqueles barcos acorrentados conseguiu fugir."),
    },
}


# 한국어 열전 · 고유기술 유래를 쉬운 말로 풀어 쓴 것 (2026-11-28 기획자 — 초등학교 5~6학년 눈높이, 「~했다」 그대로,
# 어려운 한자어는 쉬운 말로 바꾸거나 처음 한 번 괄호로 푼다). **한국어 칸만** 갈아 끼운다 — 다른 아홉 언어는 원문 그대로다.
# 원본(`sam_people.csv` · `sam_skills.csv` · 영웅론은 `SKILL_REDESIGNS`)은 읽기 전용이라 여기서 바꾼다. 표에는 원문을 통째로
# 적어 두고, 원문이 바뀌었으면 갈아 끼우지 않고 알린다 — 그때는 쉬운 글도 새 원문에 맞춰 다시 쓴다.
PLAIN_KO = TOOLS / "plain_ko.json"


# 열전 · 유래의 사실 오류를 바로잡은 것 (2026-11-28 기획자 — 「맞는 쪽으로, 다른 아홉 언어도 같이」). 정사 기준으로 확인했다:
# 서성(가짜 성벽은 유수가 아니라 조비가 광릉에 왔을 때) · 곽준(가맹관을 한 달이 아니라 한 해 가까이) · 염포(마초 이간과 무관 —
# 장로의 칭왕을 말리고 파중으로 물러났다 항복하라 권했다) · 엄준(장수가 아니라 군을 사양한 학자) · 마연(관도가 아니라 업에서 항복) ·
# 주비(성문교위는 오경 — 주비는 독군교위) · 이풍(대장군 기록 없음 — 기양에서 교유 등과 남아 막다 죽었다) ·
# 가후지책(「다시 쫓으면 이긴다」는 조조가 아니라 장수에게 한 말, 편지는 위조가 아니라 군데군데 지운 것).
# 한국어는 쉬운 글(`plain_ko.json`)이 이미 고친 내용이라 여기에는 **아홉 언어만** 있다. 원문이 바뀌면 갈아 끼우지 않고 알린다.
LORE_FIXES = TOOLS / "lore_fixes.json"


# 생몰년 (2026-11-28 기획자) — 펼친 열전 판의 제목 옆 「(155 ~ 220 AD)」. 정사(『삼국지』 · 배송지 주 · 『후한서』 · 『진서』)로 확인되는
# 해만 적고 모르는 쪽은 null이다(연의 · 게임에만 있는 인물은 둘 다 null → 화면은 「Unknown」). 장수의 한국어 이름이 열쇠이고
# `note`는 근거를 적어 둔 것(화면에는 안 쓴다). 260명 전원이 있어야 한다 — 장수가 늘면 여기에도 더한다.
OFFICER_LIFE = TOOLS / "officer_life.json"


def attach_life(officers: list[dict]) -> None:
    """`officers[].life = {born, died}`를 `tools/officer_life.json`에서 붙인다."""
    if not OFFICER_LIFE.exists():
        note(f"[생몰년] {OFFICER_LIFE} 가 없어 건너뛴다")
        return
    table = json.loads(OFFICER_LIFE.read_text(encoding="utf-8"))
    names = {o["name"] for o in officers}
    for extra in sorted(set(table) - names):
        fail(f"[생몰년] '{extra}'에 대응하는 장수가 없다")
    known = 0
    for o in officers:
        row = table.get(o["name"])
        if row is None:
            fail(f"[생몰년] '{o['name']}'의 생몰년이 없다(모르면 null로 적는다)")
            continue
        born, died = row.get("born"), row.get("died")
        if born is not None and died is not None and born >= died:
            fail(f"[생몰년] '{o['name']}' {born} ~ {died}")
        o["life"] = {"born": born, "died": died}
        known += born is not None or died is not None
    note(f"[생몰년] {known}/{len(officers)}명이 한 해라도 확인됨(나머지는 Unknown)")


def apply_lore_fixes(officers: list[dict], skills: list[dict]) -> None:
    """`story` · `origin`의 아홉 언어를 `tools/lore_fixes.json`으로 바로잡는다. `apply_skill_origin_trims()` **뒤**에 부른다
    (줄인 유래가 원문이다)."""
    if not LORE_FIXES.exists():
        note(f"[사실 정정] {LORE_FIXES} 가 없어 건너뛴다")
        return
    table = json.loads(LORE_FIXES.read_text(encoding="utf-8"))
    hits = 0
    for items, key, field, section in ((officers, "name", "story", "bios"), (skills, "id", "origin", "origins")):
        by_key = {it[key]: it for it in items}
        for k, langs in table.get(section, {}).items():
            target = by_key.get(k)
            if target is None:
                fail(f"[사실 정정] '{k}'에 대응하는 항목이 없다")
                continue
            texts = target.get(field) or {}
            for lang, pair in langs.items():
                if lang == "ko":
                    fail(f"[사실 정정] '{k}' 한국어는 plain_ko.json에서 고친다")
                elif texts.get(lang) != pair["원문"]:
                    note(f"[사실 정정] '{k}' {lang}의 원문이 바뀌었다 — lore_fixes.json을 새 원문에 맞춰 다시 본다(지금은 원문 그대로)")
                else:
                    texts[lang] = pair["고친글"]
                    hits += 1
    note(f"[사실 정정] 열전 · 유래 {hits}건(아홉 언어)을 바로잡았다")


def apply_plain_ko(officers: list[dict], skills: list[dict]) -> None:
    """`officers[].story.ko` · `skills[].origin.ko`를 `tools/plain_ko.json`의 쉬운 글로 바꾼다.
    `attach_bios()` · `attach_skill_lore()` · `attach_skill_redesigns()` **뒤**에 부른다."""
    if not PLAIN_KO.exists():
        note(f"[쉬운 말] {PLAIN_KO} 가 없어 건너뛴다")
        return
    table = json.loads(PLAIN_KO.read_text(encoding="utf-8"))
    for kind, items, key, field in (("열전", officers, "name", "story"), ("유래", skills, "id", "origin")):
        by_key = {it[key]: it for it in items}
        hits = 0
        for k, pair in table.get("bios" if field == "story" else "origins", {}).items():
            target = by_key.get(k)
            if target is None:
                fail(f"[쉬운 말] {kind} '{k}'에 대응하는 항목이 없다")
                continue
            texts = target.get(field) or {}
            if texts.get("ko") != pair["원문"]:
                note(f"[쉬운 말] {kind} '{k}'의 원문이 바뀌었다 — 쉬운 글(plain_ko.json)을 새 원문에 맞춰 다시 쓴다(지금은 원문 그대로)")
                continue
            texts["ko"] = pair["쉬운글"]
            hits += 1
        have = sum(1 for it in items if (it.get(field) or {}).get("ko"))
        note(f"[쉬운 말] 한국어 {kind} {hits}/{have}건을 쉬운 글로")


def apply_skill_origin_trims(skills: list[dict]) -> None:
    """위 표로 유래를 갈아 끼운다. `attach_skill_redesigns()` **뒤**에 부른다(영웅론의 유래가 그때 붙는다)."""
    for skill_id, langs in SKILL_ORIGIN_TRIMS.items():
        target = next((s for s in skills if s["id"] == skill_id), None)
        if target is None:
            fail(f"[스킬] SKILL_ORIGIN_TRIMS의 '{skill_id}'에 대응하는 스킬이 없다")
            continue
        origin = target.get("origin") or {}
        hits = 0
        for lang, pair in langs.items():
            if lang.startswith("_"):
                continue
            head, new = pair  # type: ignore[misc]
            cur = origin.get(lang)
            if cur == new:
                note(f"[스킬] '{skill_id}' {lang} 유래를 원본이 이미 줄였다 — SKILL_ORIGIN_TRIMS에서 지운다")
            elif cur and cur.startswith(head):
                origin[lang] = new
                hits += 1
            else:
                note(f"[스킬] '{skill_id}' {lang} 유래의 원문이 바뀌었다 — 줄인 글(SKILL_ORIGIN_TRIMS)을 새 원문에 맞춰 다시 본다(지금은 원문 그대로)")
        if hits:
            note(f"[스킬] '{skill_id}' 유래를 {hits}개 언어에서 줄였다 — 고유기술 팝업에 들게(SKILL_ORIGIN_TRIMS)")


TACTIC_LORE_CSV = LANGUAGES / "sam_tactics.csv"

# 책략 설명 정정 — `SKILL_TEXT_FIXES`와 같은 규약(원본 엑셀 · CSV는 읽기 전용, 짝은 「옛 문장 → 새 문장」 통째로,
# 원본이 고쳐지면 스스로 알린다). `attach_tactic_lore()` **뒤**에 부른다 — 그 함수가 CSV의 ko와 원본 설명을 대조한다.
TACTIC_TEXT_FIXES: dict[str, list[tuple[str, str]]] = {
    # 2026-11-20 기획자 — 「버프/환술」 → 「책략」. 막는 것이 지원책 · 환술 둘 다라 곧 책략 전부다(고유기술은 안 막는다)
    "침묵": [
        ('2일 동안 적군 1명이 버프/환술을 사용할 수 없다',
         '2일 동안 적군 1명이 책략을 사용할 수 없다'),
        ('For 2 days, one enemy cannot use support tactics or illusions.',
         'For 2 days, one enemy cannot use tactics.'),
        ('Durante 2 dias, 1 inimigo não pode usar táticas de apoio nem ilusões.',
         'Durante 2 dias, 1 inimigo não pode usar táticas.'),
        ('2日間、敵1体は支援策・幻術を使用できない。',
         '2日間、敵1体は策略を使用できない。'),
        ('2天內，敵方1名單位無法使用支援策與幻術。',
         '2天內，敵方1名單位無法使用策略。'),
        ('2天内，敌方1名单位无法使用支援策与幻术。',
         '2天内，敌方1名单位无法使用策略。'),
        ('Per 2 giorni, un nemico non può usare tattiche di supporto né illusioni.',
         'Per 2 giorni, un nemico non può usare tattiche.'),
        ('Durante 2 días, 1 enemigo no puede usar tácticas de apoyo ni ilusiones.',
         'Durante 2 días, 1 enemigo no puede usar tácticas.'),
        ('2 хоногийн турш нэг дайсан дэмжлэгийн стратеги болон ид шид ашиглаж чадахгүй.',
         '2 хоногийн турш нэг дайсан стратеги ашиглаж чадахгүй.'),
    ],
    # 2026-11-09 기획자 — 화계 피해 1 → 2 (육손 「화소연영」의 불과 같은 불). 주기도 0.9일 → 1일로 설명과 맞췄다(FORMULA.firePeriod)
    "화계": [
        ("1×1 영역에 1일마다 HP 1씩 감소하는 지형 생성",
         "1×1 영역에 1일마다 HP 2씩 감소하는 지형 생성"),
        ("Creates terrain on a 1×1 area that drains 1 HP per day.",
         "Creates terrain on a 1×1 area that drains 2 HP per day."),
        ("Cria em uma área 1×1 um terreno que reduz 1 de HP por dia.",
         "Cria em uma área 1×1 um terreno que reduz 2 de HP por dia."),
        ("Cria numa área 1×1 um terreno que reduz 1 de HP por dia.",
         "Cria numa área 1×1 um terreno que reduz 2 de HP por dia."),
        ("1×1の範囲に、1日ごとにHPが1減少する地形を生成する。",
         "1×1の範囲に、1日ごとにHPが2減少する地形を生成する。"),
        ("於1×1範圍生成地形，每1天使其上的單位HP減少1。",
         "於1×1範圍生成地形，每1天使其上的單位HP減少2。"),
        ("于1×1范围生成地形，每1天使其上的单位HP减少1。",
         "于1×1范围生成地形，每1天使其上的单位HP减少2。"),
        ("Crea su un'area 1×1 un terreno che sottrae 1 HP al giorno.",
         "Crea su un'area 1×1 un terreno che sottrae 2 HP al giorno."),
        ("Crea en un área de 1×1 un terreno que reduce 1 de HP por día.",
         "Crea en un área de 1×1 un terreno que reduce 2 de HP por día."),
        ("1×1 талбайд өдөр бүр HP-г 1-ээр бууруулах газар үүсгэнэ.",
         "1×1 талбайд өдөр бүр HP-г 2-оор бууруулах газар үүсгэнэ."),
    ],
}


def apply_tactic_text_fixes(tactics: list[dict]) -> None:
    for name, pairs in TACTIC_TEXT_FIXES.items():
        target = next((t for t in tactics if t["name"] == name), None)
        if target is None:
            fail(f"[책략] TACTIC_TEXT_FIXES의 '{name}'에 대응하는 책략이 없다")
            continue
        table = dict(pairs)
        hits = 0
        if target.get("text") in table:
            target["text"] = table[target["text"]]
            hits += 1
        for lang, val in (target.get("textI18n") or {}).items():
            if val in table:
                target["textI18n"][lang] = table[val]
                hits += 1
        if hits:
            note(f"[책략] '{name}' 효과 서술을 {hits}건 정정 — 원본(엑셀·sam_tactics.csv)이 밸런스 변경을 아직 안 따라왔다")
        else:
            note(f"[책략] '{name}' 효과 서술 정정이 한 건도 안 걸렸다 — 원본이 갱신됐다면 TACTIC_TEXT_FIXES에서 지운다")


def attach_tactic_lore(tactics: list[dict]) -> None:
    """
    `assets/Languages/sam_tactics.csv`의 책략 다국어 — `name_{lang}`은
    `TacticData.nameI18n`, `text_{lang}`은 `textI18n`의 소스다. 고유기술 열전
    (`attach_skill_lore`)과 **같은 규약**이다: 열 개 언어를 전부 연결하고,
    없는 언어는 그 키가 빠지며(화면이 한국어로 물러난다), 스킬을 고르는 열은
    표시명이 아니라 **`id`**(로마자 슬러그)다. `docs/*.xlsx`와 같은 읽기 전용
    원본이고, 없으면 조용히 건너뛴다(그때는 화면이 전부 한국어로 물러난다).

    책략에는 유래(`origin`)가 없어 `name`·`text` 두 벌뿐이다 — 그래서
    `extract_skill_lore`처럼 세 벌을 모으는 함수를 따로 두지 않고 여기서 바로
    붙인다. **`ko`는 안 담는다** — `TacticData.name`/`text`가 이미 그 값이라
    (엑셀이 정본), 맵 안에도 넣으면 두 자리가 같은 값을 따로 관리하게 된다.
    대신 CSV의 `ko`가 엑셀과 어긋나면 **그 자리에서 알린다** — CSV를 손보다
    한국어 원문을 건드리면 번역이 다른 문장을 옮긴 것이 되기 때문이다.
    """
    if not TACTIC_LORE_CSV.exists():
        note(f"[책략 다국어] {TACTIC_LORE_CSV} 를 찾을 수 없어 건너뛴다")
        return
    with TACTIC_LORE_CSV.open(encoding="utf-8-sig", newline="") as f:
        rows = {(r.get("id") or "").strip(): r for r in csv.DictReader(f)}
    by_id = {t["id"]: t for t in tactics}
    have_name = have_text = 0
    for tid, row in rows.items():
        t = by_id.get(tid)
        if not t:
            continue
        for field, prefix in (("nameI18n", "name"), ("textI18n", "text")):
            by_lang: dict[str, str] = {}
            for csv_suffix, lang in BIO_LANGS.items():
                value = (row.get(f"{prefix}_{csv_suffix}") or "").strip()
                if lang == "ko":
                    base = t["name"] if prefix == "name" else t["text"]
                    if value and value != base:
                        fail(f"[책략 다국어] '{tid}'의 {prefix}_ko가 엑셀과 다르다 — "
                             f"CSV: {value!r} / 엑셀: {base!r}")
                    continue
                if value:
                    by_lang[lang] = value
            if by_lang:
                t[field] = by_lang
                if field == "nameI18n":
                    have_name += 1
                else:
                    have_text += 1
    unmatched = sorted(set(rows) - set(by_id))
    note(f"[책략 다국어] 이름 {have_name}/{len(tactics)}종 · "
         f"효과 {have_text}/{len(tactics)}종 연결(열 언어)")
    if unmatched:
        note(f"[책략 다국어] CSV에는 있지만 책략 id와 안 맞는 {len(unmatched)}건 "
             f"(id 변경으로 보인다 — 확인 필요): {', '.join(unmatched)}")


def extract_skills(wb: Workbook, by_name: dict[str, dict]) -> list[dict]:
    """
    티어별 스킬 정의를 추출한다.
    A/B급은 여러 장수가 같은 스킬을 공유하므로 스킬 자체는 중복 제거하여 1건으로 만들고,
    보유 장수 목록은 officer.uniqueSkill 쪽에 기록한다.
    """
    seen_rows: dict[str, list[dict]] = defaultdict(list)
    for r in wb.rows("고유 스킬"):
        if len(r) < 3 or r[0] not in SP_COST or not r[1]:
            continue
        seen_rows[fix_name(r[1])].append({
            "tier": r[0],
            "name": (r[2] if len(r) > 2 else "").strip(),
            "hanja": (r[3] if len(r) > 3 else "").strip(),
            "text": (r[4] if len(r) > 4 else "").strip(),
        })

    skills: dict[str, dict] = {}

    for officer_name, rows in sorted(seen_rows.items()):
        officer = by_name.get(officer_name)
        if officer is None:
            fail(f"[스킬] '{officer_name}' 은 장수 시트에 없다")
            continue

        # 중복 행 해소: 장수 시트의 등급과 티어가 일치하는 행만 채택한다.
        matching = [row for row in rows if row["tier"] == officer["grade"]]
        if len(rows) > 1:
            dropped = [f"{r['tier']}/{r['name']}" for r in rows if r not in matching]
            note(f"[스킬] '{officer_name}' 중복 {len(rows)}행 → 등급 {officer['grade']} 기준으로 "
                 f"{len(matching)}행 채택, 제외: {', '.join(dropped)}")
        if len(matching) != 1:
            fail(f"[스킬] '{officer_name}': 등급 {officer['grade']}에 맞는 행이 "
                 f"{len(matching)}개 (기대 1개)")
            continue

        row = matching[0]
        if not row["name"]:
            fail(f"[스킬] '{officer_name}': 스킬 이름이 비어 있다")
            continue

        fixed = SKILL_NAME_FIXES.get(row["name"])
        if fixed:
            new_name, new_hanja = fixed
            if new_hanja:
                note(f"[스킬] '{row['name']}({row['hanja']})' → '{new_name}({new_hanja})' 로 정정")
                row["hanja"] = new_hanja
            else:
                note(f"[스킬] '{row['name']}' → '{new_name}' 로 정정 (한자 {row['hanja']} 기준)")
            row["name"] = new_name
        apply_skill_redesign_row(row)

        skill_id = romanize(row["name"])
        existing = skills.get(skill_id)
        if existing is None:
            skills[skill_id] = {
                "id": skill_id,
                "name": row["name"],
                "hanja": row["hanja"],
                "tier": row["tier"],
                "spCost": SP_COST[row["tier"]],
                "text": to_days(row["text"]),      # 엑셀의 "time 190 동안" → "1.9일 동안"
                "effects": SKILL_EFFECTS.get(row["name"], []),
                "scriptId": SKILL_SCRIPTS.get(row["name"]),   # 서사형 S급 전용
                # 시전 지연(절대시간). 0이면 종전대로 즉시 발동하고 턴도 안 끝난다
                "castDelay": CAST_DELAY if row["name"] in SKILL_CAST_DELAY else 0,
                "holders": [],
            }
        elif existing["tier"] != row["tier"]:
            fail(f"[스킬] '{row['name']}' 이 서로 다른 티어로 등장: "
                 f"{existing['tier']} vs {row['tier']}")

        skills[skill_id]["holders"].append(officer["id"])
        officer["uniqueSkill"] = skill_id

    # 키 오타를 조용히 흘려보내지 않는다 — 이름에 공백이 섞인 스킬이 있어 특히 쉽다
    known = {s["name"] for s in skills.values()}
    for orphan in sorted(set(SKILL_EFFECTS) - known):
        fail(f"[스킬] SKILL_EFFECTS의 '{orphan}'에 대응하는 스킬이 없다")
    for orphan in sorted(set(SKILL_SCRIPTS) - known):
        fail(f"[스킬] SKILL_SCRIPTS의 '{orphan}'에 대응하는 스킬이 없다")
    for orphan in sorted(SKILL_CAST_DELAY - known):
        fail(f"[스킬] SKILL_CAST_DELAY의 '{orphan}'에 대응하는 스킬이 없다")

    for s in skills.values():
        s["holders"].sort()
    return sorted(skills.values(), key=lambda s: (s["tier"], -len(s["holders"]), s["id"]))


def extract_growth(wb: Workbook) -> dict:
    """
    레벨업 테이블.

    **성공 확률은 뽑지 않는다** — 2026-08-04에 레벨업 실패를 없애고 전 레벨 100%로
    확정했다(GDD §4.3 · §12). 쓰지 않는 값을 생성물에 남기면 "확률이 있는데 왜 안 쓰나"로
    읽혀 더 헷갈린다.

    **J열(성공 확률)은 이제 없어도 된다** (2026-08-12). 원래는 엑셀에 90/70/50/30%가
    남아 있어 여기서 걸러 냈는데, 기획자가 그 열을 지웠다. 둘 다 받아들인다 —
    남아 있으면 무시했다고 알리고, 없으면 조용히 100%로 본다.
    """
    c = wb.cells("게임 환경")
    level_up = []
    dropped = []
    for row in range(22, 30):                      # G22:J29
        raw = c.get(f"J{row}")
        rate = float(raw) if raw not in (None, "") else 1.0
        if rate < 1.0:
            dropped.append(f"Lv{int(c[f'G{row}'])} {rate:.0%}")
        level_up.append({
            "level": int(c[f"G{row}"]),
            "cardsRequired": int(c[f"H{row}"]),
        })
    if [x["level"] for x in level_up] != list(range(2, 10)):
        fail("[성장] 레벨업 테이블이 2~9가 아니다")
    if dropped:
        note(f"[성장] 레벨업 실패는 없앴다 — 엑셀의 성공 확률 {', '.join(dropped)}을 무시한다")
    return {
        "base": {"hp": 10, "mp": 5, "at": 2},          # GDD §4.2 (PPT 출처)
        "statChoices": [{"hp": 5}, {"mp": 2}, {"at": 0.5}],
        "maxLevel": 9,
        "levelUp": level_up,
    }


# ────────────────────────────────────────────────────────────────
# 도시 · 건물 (GDD §5 — 2026-09-04 전면 개편, pptx 54~59쪽)
# ────────────────────────────────────────────────────────────────
#
# 정본은 엑셀 「도시 건물」 시트다. 옛 사양은 「게임 환경」의 표 하나가 증축 자재 ·
# 생산량 · 상한 · 풀 · 부대 상한을 **전부** 정했는데, 이제 도시 레벨이 정하는 것은
# **증축 자재와 건물 해금 게이트 둘뿐**이고 나머지는 건물 일곱이 정한다.
#
# **셀 주소를 박지 않고 블록 표지(`[1]`~`[4]`)로 찾는다.** 「게임 환경」은
# `B34:F42`처럼 주소로 읽는데, 그러면 기획자가 줄 하나를 끼워 넣는 순간 조용히
# 다른 값을 읽는다. 새 시트는 그 지뢰를 물려받지 않는다.

CITY_SHEET = "도시 건물"
BUILDING_MAX_LEVEL = 5
BUILDING_KINDS = {"기본": "basic", "추가": "extra"}

# 「효과」 열의 한국어를 코드가 쓰는 키로 옮긴다. **정규화는 여기서 한다** —
# 엑셀에 영문 키를 적게 하면 기획자가 못 읽고, TS가 한국어 키를 쓰면 화면 글자와
# 규칙이 한 이름에 섞인다.
BUILDING_EFFECT_KEYS = {
    "캐릭터 풀": "characterPool",
    "최대 군량": "grainCap",
    "시간당 군량": "grainPerHour",
    "치료 room": "hospitalRooms",
    "훈련 보정": "trainingBonus",
}

# 상수 블록에서 반드시 나와야 하는 것들. **빠지면 기본값으로 때우지 않고 죽는다** —
# 「없으면 0」으로 넘기면 부상이 즉시 낫거나 room이 영원히 바쁘다.
CITY_CONSTANTS = ("emperorCityLevel", "buildCityLevel", "buildActionsPerUpgrade", "squadCap",
                  "injuryPenalty", "injuryRecoverMin", "healMin", "roomCooldownMin")


# ── 증축의 보유 장수 조건 (2026-09-14 기획자 지정) ★ ──
#
# `{도착 레벨: (총원, S·A급 인원)}`. 「보유」는 **풀 + 보관함의 서로 다른 장수**다 —
# 풀만 세면 풀이 B~D급으로 차 있을 때 뽑은 S·A가 보관함으로 빠져 **영원히 못 올리는
# 계정**이 생긴다(시뮬레이션에서 전투를 먼저 하는 계정 100%가 Lv3→4에서 멈췄다).
# S·A 요구가 Lv4부터인 것은 **무과금이 Lv3에서 멈추는 것이 의도**이기 때문이다
# (S·A는 가챠로만 들어온다). 황궁 레벨(Lv11)은 장수 수가 아니라 **헌제 보유**가 조건이라
# 여기 없다.
#
# **엑셀 「도시 건물」 시트 [1]에 열이 아직 없어 여기 적는다** — 황궁 Lv11 줄을 추출기가
# 잇는 것과 같은 자리다. 엑셀에 열이 생기면 아래 `extract_city`가 알린다.
CITY_OFFICER_REQUIREMENTS: dict[int, tuple[int, int]] = {
    2: (10, 0),
    3: (20, 0),
    4: (30, 3),
    5: (40, 4),
    6: (60, 6),
    7: (80, 8),
    8: (100, 10),
    9: (120, 12),
    10: (140, 15),
}

# ── 증축의 누적 승리 조건 (2026-11-14 기획자 지정) ★ ──
#
# `{도착 레벨: 누적 승리}`. **공성전 · 야전 · AI 대전의 승리를 다 센다** — 전적(`record`)은 AI 대전을 안 세지만
# 칠 도시가 없을 때 [자동 매칭]이 AI로 떨어지므로, AI 승리를 빼면 Lv1→2(1승)에서 막히는 계정이 생긴다.
# 그래서 계정의 따로 센 값(`PlayerProfile.battleWins`)을 본다. 도적떼 · 튜토리얼은 안 센다.
# 첫 증축에 1승을 둔 까닭 — 농지(도적떼)는 Lv2부터 지으니, 도적떼를 맞기 전에 적어도 한 번은 싸워 본다.
# 황궁 레벨(Lv11)은 헌제가 조건이라 여기 없다. 엑셀에 열이 없어 장수 조건과 같은 자리에 적는다.
CITY_WIN_REQUIREMENTS: dict[int, int] = {
    2: 1,
    3: 5,
    4: 10,
    5: 20,
    6: 30,
    7: 40,
    8: 60,
    9: 80,
    10: 100,
}


def _int(cell: str):
    """빈 칸은 `None`. 「없음」과 「0」은 다른 뜻이라 섞지 않는다."""
    return int(cell) if cell not in (None, "") else None


def _city_blocks(wb: Workbook) -> dict[str, list[list[str]]]:
    """
    시트를 `[1]`~`[4]` 표지로 갈라 준다. 표지 줄과 그 다음 머리글 줄은 버리고
    **내용 줄만** 돌려준다. 빈 줄은 애초에 시트에 없다(추출기의 `rows()`가 뺀다).
    """
    out: dict[str, list[list[str]]] = {}
    key = None
    for row in wb.rows(CITY_SHEET):
        if not row:
            continue
        head = row[0]
        m = re.match(r"\[(\d)\]", head)
        if m:
            key = m.group(1)
            out[key] = []
            continue
        if key is None:
            continue                       # 시트 제목 줄
        if out[key] == [] and head in ("레벨", "건물", "항목"):
            continue                       # 머리글 줄
        out[key].append(row)
    missing = [k for k in "1234" if k not in out]
    if missing:
        fail(f"[도시] 「{CITY_SHEET}」 시트에 블록 [{']·['.join(missing)}] 이 없다")
    return out


def extract_city(wb: Workbook, officer_count: int, top_count: int) -> tuple[list[dict], dict]:
    """
    「도시 건물」 시트 → `city.json`(도시 레벨) · `buildings.json`(건물 + 상수).

    **검사가 설계 의도 자체를 지킨다 ★** 「기본값과 같은 값을 확인하면 아무것도
    확인하지 않는 것」의 반대편이다 — 아래 둘은 GDD §5가 **뜻으로** 정한 것이라
    숫자가 흔들리면 사양이 흔들린 것이다.

      · 궁궐 Lv5 캐릭터 풀 == 장수 수      「최종 목표는 전 장수 수집」(§5.4)
      · 황궁 레벨을 요구하는 칸이 정확히 5개  「Lv10이 다섯을 한꺼번에 연다」(§5.3)
    """
    blocks = _city_blocks(wb)

    # ── [4] 상수 — 먼저 읽는다. `emperorCityLevel`이 [1]의 검사에 필요하다 ──
    constants: dict[str, int] = {}
    for row in blocks["4"]:
        cid = row[1] if len(row) > 1 else ""
        val = _int(row[2] if len(row) > 2 else "")
        if not cid or val is None:
            fail(f"[도시] 상수 줄이 비었다 — {row}")
        else:
            constants[cid] = val
    for want in CITY_CONSTANTS:
        if want not in constants:
            fail(f"[도시] 상수 '{want}' 가 없다")
    max_city = constants.get("emperorCityLevel", 0)

    # ── [1] 도시 레벨 ──
    city = []
    for row in blocks["1"]:
        level = _int(row[0])
        if level is None:
            fail(f"[도시] 레벨 칸이 비었다 — {row}")
            continue
        city.append({
            "level": level,
            "materialsToUpgrade": _int(row[1] if len(row) > 1 else ""),
            "requiresEmperor": False,      # 아래에서 황궁 레벨을 정한 뒤 한 번에 찍는다
        })
    if [c["level"] for c in city] != list(range(1, len(city) + 1)):
        fail(f"[도시] 레벨이 1부터 이어지지 않는다 — {[c['level'] for c in city]}")

    # ── 황궁은 표 **끝 다음 한 칸**이다 ★ (2026-09-04 기획자 지정) ──
    #
    # 「도시 레벨 10까지는 황제 없이 간다. Lv10에서 황제를 보유하고 있으면 한 번 더
    # 증축해 **황궁**이 되고 도시 레벨이 11이 된다 — 그때 남는 다섯 칸이 열린다.」
    #
    # 엑셀 표는 아직 Lv10까지이고 상수 `emperorCityLevel`도 10이라, **한 칸을 여기서
    # 잇는다** — 자재 값은 마지막 레벨과 같다(기획자 지정 「레벨 9와 동일」 = 50).
    # 새 숫자를 짓는 것이 아니라 **표의 마지막 값을 그대로 쓴다.** 엑셀이 갱신되면
    # (Lv11 줄 + 상수 11) 이 갈래는 저절로 안 돈다 — 조건이 안 맞기 때문이다.
    if max_city == len(city):
        max_city += 1
        constants["emperorCityLevel"] = max_city
        city.append({
            "level": max_city,
            "materialsToUpgrade": city[-1]["materialsToUpgrade"],
            "requiresEmperor": True,
        })
        note(f"[도시] 황궁 레벨을 Lv{max_city}로 이었다 — 엑셀 표는 Lv{max_city - 1}까지다 "
             f"(자재 {city[-1]['materialsToUpgrade']}, 마지막 레벨과 같은 값)")
    # **황궁이 있어야 갈 수 있는 레벨** — 화면이 `11`을 적지 않게 데이터로 낸다
    for c in city:
        c["requiresEmperor"] = c["level"] >= max_city
    if city and city[0]["materialsToUpgrade"] is not None:
        fail("[도시] Lv1에 증축 자재가 적혀 있다 — 시작 레벨이라 드는 것이 없다")
    if any(c["materialsToUpgrade"] is None for c in city[1:]):
        fail("[도시] Lv2 이상인데 증축 자재가 빈 레벨이 있다")
    if len(city) != max_city:
        fail(f"[도시] 레벨 표가 {len(city)}까지인데 황궁 레벨은 {max_city}다")

    # ── 보유 장수 조건 (위 `CITY_OFFICER_REQUIREMENTS`) ──
    if any(len([v for v in row if v not in (None, "")]) > 2 for row in blocks["1"]):
        note("[도시] 「도시 건물」 [1]에 열이 더 있다 — 필요 장수가 엑셀로 들어왔다면 "
             "`CITY_OFFICER_REQUIREMENTS`를 거기서 읽도록 옮길 때다")
    want_levels = list(range(2, max_city))           # Lv1은 시작, 황궁은 헌제가 조건
    if sorted(CITY_OFFICER_REQUIREMENTS) != want_levels:
        fail(f"[도시] 필요 장수 표가 Lv2~Lv{max_city - 1}을 덮지 않는다 — "
             f"{sorted(CITY_OFFICER_REQUIREMENTS)}")
    prev = (0, 0)
    for lv in want_levels:
        total, top = CITY_OFFICER_REQUIREMENTS.get(lv, prev)
        if total < prev[0] or top < prev[1]:
            fail(f"[도시] Lv{lv}의 필요 장수가 앞 레벨보다 적다 — {(total, top)} < {prev}")
        if total > officer_count or top > top_count or top > total:
            fail(f"[도시] Lv{lv}의 필요 장수 {(total, top)}가 가질 수 있는 인원을 넘는다 "
                 f"(장수 {officer_count} · S·A {top_count})")
        prev = (total, top)
    for c in city:
        total, top = CITY_OFFICER_REQUIREMENTS.get(c["level"], (None, None))
        c["officersToUpgrade"] = total
        c["topOfficersToUpgrade"] = top
    # ── 누적 승리 조건 (위 `CITY_WIN_REQUIREMENTS`) ──
    if sorted(CITY_WIN_REQUIREMENTS) != want_levels:
        fail(f"[도시] 누적 승리 표가 Lv2~Lv{max_city - 1}을 덮지 않는다 — {sorted(CITY_WIN_REQUIREMENTS)}")
    if any(CITY_WIN_REQUIREMENTS[a] > CITY_WIN_REQUIREMENTS[b] for a, b in zip(want_levels, want_levels[1:])):
        fail("[도시] 누적 승리 조건이 레벨을 따라 줄어든다")
    for c in city:
        c["winsToUpgrade"] = CITY_WIN_REQUIREMENTS.get(c["level"])

    # ── [2] 건물 + [3] 효과 ──
    #
    # **해금 표가 아니다** (2026-09-04에 바로잡음). pptx 57쪽의 격자는 「기회를 3회씩
    # 쓰면 어디까지 가나」를 순서대로 놓아 본 **시뮬레이션**이지 레벨별 해금 조건이
    # 아니었다. 진짜 규칙은 훨씬 짧다 — **도시 `buildCityLevel` 이상이면 무엇이든
    # 짓거나 올릴 수 있고, 남은 제한은 건설 기회뿐이다.**
    build_rows = {r[1]: r for r in blocks["2"] if len(r) > 1}
    effect_rows = {r[1]: r for r in blocks["3"] if len(r) > 1}
    if set(build_rows) != set(effect_rows):
        fail(f"[도시] 건물 표와 효과 표의 건물이 다르다 — "
             f"{sorted(set(build_rows) ^ set(effect_rows))}")

    buildings = []
    for bid, row in build_rows.items():
        name, kind_ko = row[0], (row[2] if len(row) > 2 else "")
        if kind_ko not in BUILDING_KINDS:
            fail(f"[도시] '{name}' 의 종류를 모르겠다 — {kind_ko!r}")
        max_level = _int(row[3] if len(row) > 3 else "")
        if not max_level or max_level < 1:
            fail(f"[도시] '{name}' 의 최대 레벨이 없다")
            max_level = 1

        erow = effect_rows[bid]
        label = erow[2] if len(erow) > 2 else ""
        values = [_int(erow[5 + i] if len(erow) > 5 + i else "") for i in range(max_level)]
        if label in BUILDING_EFFECT_KEYS:
            if any(v is None for v in values):
                fail(f"[도시] '{name}' 의 효과 값이 Lv1~Lv{max_level}에 다 차 있지 않다 — {values}")
            if values != sorted(set(values)):
                fail(f"[도시] '{name}' 의 효과 값이 오름차순이 아니다 — {values}")
            effect = {
                "key": BUILDING_EFFECT_KEYS[label],
                "label": label,
                "unit": erow[3] if len(erow) > 3 else "",
                # 안 지었을 때의 값. 기본 건물은 언제나 있으므로 `null`이다
                "absent": _int(erow[4] if len(erow) > 4 else ""),
                "values": values,
            }
        elif any(v is not None for v in values):
            fail(f"[도시] '{name}' 의 효과 '{label}' 을 모르겠는데 값이 적혀 있다")
            effect = None
        else:
            effect = None                  # 시장·대장간 — 품목 표가 아직 없다

        buildings.append({
            "id": bid,
            "name": name,
            "kind": BUILDING_KINDS.get(kind_ko, "basic"),
            "maxLevel": max_level,
            # **값이 없어도 쓰임은 적는다** — 시장·대장간은 품목 표가 아직 없어
            # `effect`가 `null`인데, 화면에서 그 줄만 텅 비면 「고장인가」로 읽힌다
            "purpose": label,
            # **안 지었을 때 보여 줄 한 줄.** 「훈련 보정 0 → 2」는 아직 그 건물이
            # 뭘 하는지 모르는 사람에게 아무 말도 안 한다 — 「장수 훈련 가능」이라야
            # 짓고 싶은지 판단이 선다. 없으면 화면이 지금 규칙대로 값을 적는다.
            "blurb": (row[4] if len(row) > 4 else "") or None,
            "effect": effect,
        })

    # ── 설계 의도를 데이터가 지키게 하는 두 검사 ★ ──
    palace = next((b for b in buildings if b["id"] == "palace"), None)
    if palace is None or palace["effect"] is None:
        fail("[도시] 궁궐의 캐릭터 풀 표가 없다")
    elif palace["effect"]["values"][-1] != officer_count:
        fail(f"[도시] 궁궐 최대 레벨의 캐릭터 풀이 장수 수와 다르다 — "
             f"{palace['effect']['values'][-1]} ≠ {officer_count}. "
             f"「최종 목표는 전 장수 수집」(GDD §5.4)이 깨진다")

    # **「황제 없이 갈 수 있는 끝에서 다섯이 남는다」는 기회 수에서 나온다 ★** (GDD §5.2)
    #
    #   총 칸 = 기본 3종 × 4(Lv2~5) + 추가 4종 × 5(Lv1~5) = 32
    #   Lv10까지 받는 기회 = 3 × 9(증축 횟수)                = 27
    #   남는 칸 = 5                                          ← 황궁(Lv11)이 여는 것
    #
    # pptx 57쪽이 보여 주려던 것이 바로 이 5다. 세 상수(건물 최대 레벨 · 증축당 기회 ·
    # 황궁 레벨) 중 어느 하나만 바꿔도 이 수가 흔들리는데, **화면에는 「끝까지 못
    # 지었네」로만 보인다.** 그래서 셋의 관계를 여기서 붙잡는다.
    #
    # **시작 기회는 없다** (2026-09-04 두 번째 지정) — Lv1에서는 지을 수가 없어
    # 「3회 있는데 못 쓴다」가 화면에 뜨기만 했다. 그래서 받는 기회는 **증축 횟수**
    # 곱하기다: 황제 없는 상한(`max_city - 1`)까지 오르는 데 `max_city - 2`번 올린다.
    slots = sum(b["maxLevel"] - (1 if b["kind"] == "basic" else 0) for b in buildings)
    top = max_city - 1                       # 황제 없이 갈 수 있는 마지막 레벨
    granted = constants.get("buildActionsPerUpgrade", 0) * (top - 1)
    if slots - granted != 5:
        fail(f"[도시] 도시 Lv{top}까지 남는 칸이 {slots - granted}개다 — "
             f"5개여야 한다 (총 {slots}칸, 받는 기회 {granted}회. GDD §5.2)")

    total = sum(c["materialsToUpgrade"] or 0 for c in city)
    note(f"[도시] Lv{max_city}(황궁)까지 증축 자재 누적 {total} · 건물 {len(buildings)}종 "
         f"· 총 {slots}칸 중 Lv{top}까지 {granted}칸 · 황궁이 여는 {slots - granted}칸")
    return city, {"buildings": buildings, "constants": constants}


def extract_team_scores(wb: Workbook) -> list[dict]:
    c = wb.cells("게임 환경")
    out = []
    for row in range(46, 59):                      # B46:E58
        combos = [x.strip().replace(" ", "") for x in c[f"D{row}"].split("\n") if x.strip()]
        combos = [x.rstrip(",") for x in combos]
        out.append({
            "rank": int(c[f"B{row}"].rstrip("위")),
            "score": int(c[f"C{row}"].rstrip("점")),
            "combos": combos,
            "comboCount": int(c[f"E{row}"].rstrip("개")),
        })
        if len(combos) != out[-1]["comboCount"]:
            fail(f"[팀점수] {out[-1]['rank']}위: 조합 {len(combos)}개 ≠ 표기 {out[-1]['comboCount']}개")
        for combo in combos:
            got = sum(GRADE_SCORE[g] for g in combo.split("+"))
            if got != out[-1]["score"]:
                fail(f"[팀점수] {combo} = {got}점 ≠ 표기 {out[-1]['score']}점")
    return out


# ────────────────────────────────────────────────────────────────
# 대장간 장비 (2026-09-07 확정) — 원본이 **다른 통**이다
# ────────────────────────────────────────────────────────────────
#
# `docs/대장간 장비.xlsx`는 `삼국지 약식체스.xlsx`와 별개 파일이다. 합치지 않은
# 이유는 원본이 읽기 전용이고 기획자가 장비만 따로 손대기 때문이다 — 한 통에
# 넣으면 장비 한 줄을 고치려고 260명짜리 원본을 열어야 한다. **없으면 실패가
# 아니라 건너뛴다**(`assets/`가 없으면 대조를 건너뛰는 것과 같은 규약).
#
# ★ **규칙 값(갈래 · 레벨 · 값 · 효과 · 효과 문장)의 정본은 `ITEM_RULES`다** (2026-11-28, 대장간 연구 개편).
# 엑셀의 「해금레벨」 · 「가격」 · 「효과」 열은 읽지 않는다 — 효과와 문장을 **같은 줄에** 적어 갈라지지 않게 한다
# (부저추신 사고의 짝을 대조 대신 자리로 막는다).

EQUIP_XLSX = ROOT / "docs" / "대장간 장비.xlsx"
EQUIP_SHEET = "대장간"
EQUIP_HEADERS = ["번호", "이름", "종류", "해금레벨", "가격", "효과",
                 "이미지 생성 프롬프트", "해설"]
# 해설의 나머지 아홉 언어 (2026-09-10). **`ko`는 없다** — 「해설」 열이 이미 그
# 값이다(`story`·`origin`과 같은 규약). 열 이름의 꼬리는 `StoryLang`
# (`packages/data/src/index.ts`)과 **같은 값**이라야 한다.
#
# **머리글 검사에는 안 넣는다** — `EQUIP_HEADERS`는 「이 순서가 그대로인가」를
# 보는 것이고, 이쪽은 **있으면 읽고 없으면 건너뛴다**(번역이 아직 없는 언어는
# 열째로 없을 수 있고, 그것은 실패가 아니다 — 화면이 `loreI18n?.[lang] ?? lore`로
# 한국어에 물러난다).
EQUIP_LORE_LANGS = ["en", "ja", "zh_Hant", "zh_Hans", "pt_BR", "pt_PT",
                    "it", "es_419", "mn"]

# ── 병기 해설 — 짧은 판 (2026-12-14 기획자) ──────────────────────────────────
# 제조실 판(대장간 [제조하기])에 효과 판이 들어서며 해설 자리가 한국어 약 넉 줄로 줄어, 기획자가 열다섯 해설을 한두 문장으로 다시 썼다.
# 기획자는 이제 엑셀을 안 보므로(2026-11-24) 정본은 여기다 — 엑셀의 「해설」 · 「해설_{lang}」 열(옛 긴 글)을 **덮는다**.
# 아홉 언어도 짧은 판에 맞춰 함께 옮겼다(인명 · 용어 표기는 옛 번역을 따른다). 엑셀의 한국어가 이 글과 같아지면 이 정정은 필요 없다고 알린다.
FORGE_LORE: dict[str, dict[str, str]] = {
    "dae-gam-do": {
        "ko": "화웅 · 안량 · 관흥이 휘두른 것으로 연의에 묘사되는 큰 칼.",
        "en": "The broad saber the Romance puts in the hands of Hua Xiong, Yan Liang and Guan Xing.",
        "ja": "華雄・顔良・関興が振るったと演義が描く大刀。",
        "zh_Hant": "演義中華雄、顏良、關興揮舞的大刀。",
        "zh_Hans": "演义中华雄、颜良、关兴挥舞的大刀。",
        "pt_BR": "O sabre largo que o Romance põe nas mãos de Hua Xiong, Yan Liang e Guan Xing.",
        "pt_PT": "O sabre largo que o Romance põe nas mãos de Hua Xiong, Yan Liang e Guan Xing.",
        "it": "Il sciabolone che il Romanzo mette in mano a Hua Xiong, Yan Liang e Guan Xing.",
        "es_419": "El sable ancho que el Romance pone en manos de Hua Xiong, Yan Liang y Guan Xing.",
        "mn": "Хуа Сюн, Янь Лян, Гуань Син нарын далайсан хэмээн Романд өгүүлдэг том илд.",
    },
    "su-geuk": {
        "ko": "던지는 짧은 극. 손책과 태사자가 맞붙었을 때 쓰였다는 기록이 있다.",
        "en": "A short throwing halberd. The histories record it in the clash between Sun Ce and Taishi Ci.",
        "ja": "投げるための短い戟。孫策と太史慈が組み合ったときに用いられたと記される。",
        "zh_Hant": "用來投擲的短戟。史載孫策與太史慈交手時曾用到它。",
        "zh_Hans": "用来投掷的短戟。史载孙策与太史慈交手时曾用到它。",
        "pt_BR": "Uma alabarda curta de arremesso. Os registros a citam no embate entre Sun Ce e Taishi Ci.",
        "pt_PT": "Uma alabarda curta de arremesso. Os registos citam-na no embate entre Sun Ce e Taishi Ci.",
        "it": "Una corta alabarda da lancio. Le cronache la ricordano nello scontro tra Sun Ce e Taishi Ci.",
        "es_419": "Una alabarda corta arrojadiza. Los registros la citan en el choque entre Sun Ce y Taishi Ci.",
        "mn": "Шидэхэд зориулсан богино жад. Сунь Цэ, Тайши Цы хоёр барилдахад хэрэглэгдсэн тухай тэмдэглэл бий.",
    },
    "eom-sim-gyeong": {
        "ko": "갑옷 가슴 한복판에 덧대어 심장을 보호하는 둥근 청동 판.",
        "en": "A round bronze plate strapped over the centre of the chest to guard the heart.",
        "ja": "鎧の胸の中央に重ねて心臓を守る円い青銅の板。",
        "zh_Hant": "疊在鎧甲胸口正中、護住心口的圓形青銅板。",
        "zh_Hans": "叠在铠甲胸口正中、护住心口的圆形青铜板。",
        "pt_BR": "Uma placa redonda de bronze presa ao centro do peito para proteger o coração.",
        "pt_PT": "Uma placa redonda de bronze presa ao centro do peito para proteger o coração.",
        "it": "Una piastra rotonda di bronzo fissata al centro del petto a difesa del cuore.",
        "es_419": "Una placa redonda de bronce sujeta al centro del pecho para proteger el corazón.",
        "mn": "Хуягны цээжний голд нааж зүрхийг хамгаалдаг дугуй хүрэл ялтас.",
    },
    "yu-seong-chu": {
        "ko": "품에 숨겼다가 추격전에서 뒤돌아 던지는 기습 무기로 사슬 끝 쇠공이 달렸다.",
        "en": "An iron ball on a chain, hidden in the robe and flung backwards mid-pursuit — a weapon of ambush.",
        "ja": "懐に隠しておき追撃の最中に振り向いて投げる不意打ちの武器で、鎖の先に鉄球が付く。",
        "zh_Hant": "藏於懷中、追擊時回身擲出的奇襲兵器，鏈端繫著鐵球。",
        "zh_Hans": "藏于怀中、追击时回身掷出的奇袭兵器，链端系着铁球。",
        "pt_BR": "Uma bola de ferro na ponta de uma corrente, escondida no manto e lançada para trás em plena perseguição.",
        "pt_PT": "Uma bola de ferro na ponta de uma corrente, escondida no manto e lançada para trás em plena perseguição.",
        "it": "Una palla di ferro in capo a una catena, nascosta nella veste e scagliata all'indietro durante l'inseguimento.",
        "es_419": "Una bola de hierro al extremo de una cadena, oculta en la túnica y lanzada hacia atrás en plena persecución.",
        "mn": "Энгэртээ нуугаад хөөцөлдөөний дундуур эргэж шиддэг гэнэдүүлэх зэвсэг, гинжний үзүүрт төмөр бөмбөгтэй.",
    },
    "sam-cheom-yang-in-do": {
        "ko": "끝이 세 갈래로 갈라지고 양쪽 모두에 날이 서 있어 찌르기와 베기가 가능하다.",
        "en": "The head splits into three points and both edges are sharpened, so it both thrusts and cuts.",
        "ja": "先が三つに分かれ両側に刃が立っているので、突きも斬りもできる。",
        "zh_Hant": "鋒端分為三岔且兩側開刃，可刺亦可砍。",
        "zh_Hans": "锋端分为三岔且两侧开刃，可刺亦可砍。",
        "pt_BR": "A ponta se divide em três e os dois lados têm fio, então serve para estocar e cortar.",
        "pt_PT": "A ponta divide-se em três e os dois lados têm gume, pelo que serve para estocar e cortar.",
        "it": "La punta si divide in tre e entrambi i lati sono affilati, così colpisce di punta e di taglio.",
        "es_419": "La punta se divide en tres y ambos lados tienen filo, así que sirve para estocar y cortar.",
        "mn": "Үзүүр нь гурав салж, хоёр тал нь ирлэгдсэн тул хатгаж ч, огтолж ч болно.",
    },
    "du-mu": {
        "ko": "쇳조각을 미늘처럼 엮어 만든 투구. 손책과 태사자가 맞붙었을 때 쓰였다는 기록이 있다.",
        "en": "A helmet laced from overlapping iron scales. The histories record it in the clash between Sun Ce and Taishi Ci.",
        "ja": "鉄片を鱗のように綴じ合わせた兜。孫策と太史慈が組み合ったときに用いられたと記される。",
        "zh_Hant": "以鐵片如鱗片般編綴而成的頭盔。史載孫策與太史慈交手時曾用到它。",
        "zh_Hans": "以铁片如鳞片般编缀而成的头盔。史载孙策与太史慈交手时曾用到它。",
        "pt_BR": "Um elmo de escamas de ferro entrelaçadas. Os registros o citam no embate entre Sun Ce e Taishi Ci.",
        "pt_PT": "Um elmo de escamas de ferro entrelaçadas. Os registos citam-no no embate entre Sun Ce e Taishi Ci.",
        "it": "Un elmo di scaglie di ferro intrecciate. Le cronache lo ricordano nello scontro tra Sun Ce e Taishi Ci.",
        "es_419": "Un yelmo de escamas de hierro entrelazadas. Los registros lo citan en el choque entre Sun Ce y Taishi Ci.",
        "mn": "Төмөр ялтсыг хайрс мэт сүлжсэн дуулга. Сунь Цэ, Тайши Цы хоёр барилдахад хэрэглэгдсэн тухай тэмдэглэл бий.",
    },
    "chil-seong-bo-do": {
        "ko": "왕윤이 동탁을 죽이라며 조조에게 준 단도. 암살에 실패하자 헌납하러 왔다고 둘러댔다.",
        "en": "The dagger Wang Yun gave Cao Cao to kill Dong Zhuo. When the attempt failed, Cao Cao claimed he had come to present it.",
        "ja": "王允が董卓を討てと曹操に渡した短刀。暗殺に失敗すると、献上しに来たのだと言い繕った。",
        "zh_Hant": "王允交給曹操、要他刺殺董卓的短刀。行刺不成，便託辭說是前來獻刀。",
        "zh_Hans": "王允交给曹操、要他刺杀董卓的短刀。行刺不成，便托辞说是前来献刀。",
        "pt_BR": "A adaga que Wang Yun deu a Cao Cao para matar Dong Zhuo. Falhado o golpe, Cao Cao disse que viera presenteá-la.",
        "pt_PT": "A adaga que Wang Yun deu a Cao Cao para matar Dong Zhuo. Falhado o golpe, Cao Cao disse que viera oferecê-la.",
        "it": "Il pugnale che Wang Yun diede a Cao Cao per uccidere Dong Zhuo. Fallito il colpo, Cao Cao disse di essere venuto a donarlo.",
        "es_419": "La daga que Wang Yun dio a Cao Cao para matar a Dong Zhuo. Fallido el intento, Cao Cao dijo que venía a obsequiarla.",
        "mn": "Ван Юнь Дун Жоог алахыг даалгаж Цао Цаод өгсөн богино хутга. Чадаагүй тул өргөн барихаар ирлээ хэмээн шалтаглажээ.",
    },
    "gae-san-dae-bu": {
        "ko": "\"산을 연다\"는 의미로, 서황이 썼다고 알려진 큰 도끼.",
        "en": "Its name means \"opening mountains\": the great axe known as Xu Huang's weapon.",
        "ja": "「山を開く」の意で、徐晃が用いたと伝わる大斧。",
        "zh_Hant": "取「開山」之意，相傳為徐晃所用的大斧。",
        "zh_Hans": "取「开山」之意，相传为徐晃所用的大斧。",
        "pt_BR": "O nome quer dizer \"abrir montanhas\": o grande machado de Xu Huang.",
        "pt_PT": "O nome quer dizer \"abrir montanhas\": o grande machado de Xu Huang.",
        "it": "Il nome significa \"aprire le montagne\": la grande ascia nota come arma di Xu Huang.",
        "es_419": "Su nombre significa \"abrir montañas\": el gran hacha conocida como arma de Xu Huang.",
        "mn": "«Уул нээх» гэсэн утгатай, Сюй Хуаны алдарт том сүх.",
    },
    "sa-ja-tu-gu": {
        "ko": "마초가 은빛 갑옷에 맞춰 썼던 사자 투구. 연의는 그 차림을 두고 \"금마초\"라 불렀다.",
        "en": "The lion helm Ma Chao wore to match his silver armour — the array the Romance called the Splendid Ma Chao.",
        "ja": "馬超が銀の鎧に合わせて被った獅子の兜。演義はその装いを「錦馬超」と呼んだ。",
        "zh_Hant": "馬超配著銀甲所戴的獅盔。演義稱其裝束為「錦馬超」。",
        "zh_Hans": "马超配着银甲所戴的狮盔。演义称其装束为「锦马超」。",
        "pt_BR": "O elmo de leão que Ma Chao usava com a armadura de prata — traje que o Romance chamou de Ma Chao Esplêndido.",
        "pt_PT": "O elmo de leão que Ma Chao usava com a armadura de prata — traje a que o Romance chamou Ma Chao Esplêndido.",
        "it": "L'elmo leonino che Ma Chao portava con l'armatura d'argento — la foggia che il Romanzo chiamò Ma Chao lo Splendido.",
        "es_419": "El yelmo de león que Ma Chao llevaba con la armadura de plata — atavío que el Romance llamó Ma Chao el Espléndido.",
        "mn": "Ма Чао мөнгөн хуягтайгаа зохицуулан өмссөн арслан дуулга. Романд энэ хувцаслалтыг «Гоёмсог Ма Чао» гэжээ.",
    },
    "cheong-gang-geom": {
        "ko": "조조의 두 보검 중 하나로, 하후은이 지니고 있던 것을 장판에서 조운이 빼앗았다.",
        "en": "One of Cao Cao's two treasured swords, carried by Xiahou En until Zhao Yun took it at Changban.",
        "ja": "曹操の二振りの宝剣の一つで、夏侯恩が帯びていたものを長坂で趙雲が奪った。",
        "zh_Hant": "曹操兩口寶劍之一，原由夏侯恩佩帶，長坂坡上為趙雲所奪。",
        "zh_Hans": "曹操两口宝剑之一，原由夏侯恩佩带，长坂坡上为赵云所夺。",
        "pt_BR": "Uma das duas espadas preciosas de Cao Cao, levada por Xiahou En até Zhao Yun tomá-la em Changban.",
        "pt_PT": "Uma das duas espadas preciosas de Cao Cao, levada por Xiahou En até Zhao Yun a tomar em Changban.",
        "it": "Una delle due spade preziose di Cao Cao, portata da Xiahou En finché Zhao Yun non la prese a Changban.",
        "es_419": "Una de las dos espadas preciosas de Cao Cao, portada por Xiahou En hasta que Zhao Yun se la quitó en Changban.",
        "mn": "Цао Цаогийн хоёр эрдэнэ илдний нэг бөгөөд Сяхоу Энь зүүж явсныг Чанбаньд Жао Юнь булаажээ.",
    },
    "ui-cheon-geom": {
        "ko": "조조의 두 보검 중 하나로, 조조가 몸에 지녔던 보검. \"하늘에 기댄다\"는 뜻이다.",
        "en": "One of Cao Cao's two treasured swords, the one he kept on his own person. Its name means \"leaning on heaven\".",
        "ja": "曹操の二振りの宝剣の一つで、曹操が身に帯びていた宝剣。「天に倚る」の意である。",
        "zh_Hant": "曹操兩口寶劍之一，為曹操隨身佩帶。其名意為「倚於天」。",
        "zh_Hans": "曹操两口宝剑之一，为曹操随身佩带。其名意为「倚于天」。",
        "pt_BR": "Uma das duas espadas preciosas de Cao Cao, a que ele trazia consigo. O nome quer dizer \"apoiada no céu\".",
        "pt_PT": "Uma das duas espadas preciosas de Cao Cao, a que ele trazia consigo. O nome quer dizer \"apoiada no céu\".",
        "it": "Una delle due spade preziose di Cao Cao, quella che teneva su di sé. Il nome significa \"appoggiata al cielo\".",
        "es_419": "Una de las dos espadas preciosas de Cao Cao, la que llevaba consigo. Su nombre significa \"apoyada en el cielo\".",
        "mn": "Цао Цаогийн хоёр эрдэнэ илдний нэг, биедээ авч явсан нь. Нэр нь «тэнгэрт түшсэн» гэсэн утгатай.",
    },
    "su-myeon-tan-du-yeon-hwan-gae": {
        "ko": "여포의 차림을 묘사하며 든 갑옷. 짐승 얼굴이 어깨를 삼키는 형상.",
        "en": "The armour described in the account of Lü Bu's array, with beasts' faces swallowing the shoulders.",
        "ja": "呂布の装いを描くにあたって挙げられた鎧。獣の顔が肩を呑む形。",
        "zh_Hant": "描述呂布裝束時所舉的鎧甲，獸面吞肩之形。",
        "zh_Hans": "描述吕布装束时所举的铠甲，兽面吞肩之形。",
        "pt_BR": "A armadura descrita no traje de Lü Bu, com rostos de feras a engolir os ombros.",
        "pt_PT": "A armadura descrita no traje de Lü Bu, com rostos de feras a engolir os ombros.",
        "it": "L'armatura descritta nella foggia di Lü Bu, con volti di belve che inghiottono le spalle.",
        "es_419": "La armadura descrita en el atavío de Lü Bu, con rostros de fieras que se tragan los hombros.",
        "mn": "Лү Бүгийн хувцаслалтыг дүрслэхдээ дурдсан хуяг, мөрийг араатны царай залгих хэлбэртэй.",
    },
    "cheong-ryong-eon-wol-do": {
        "ko": "관우의 무기. 별칭은 냉염거(冷艶鋸)이며 무게 82근으로 작중 최중량이다.",
        "en": "Guan Yu's weapon, also called the Cold Splendid Saw; at eighty-two catties it is the heaviest in the tale.",
        "ja": "関羽の武器。別名を冷艶鋸といい、重さ八十二斤で作中最重である。",
        "zh_Hant": "關羽的兵器，別名冷艷鋸，重八十二斤，為書中最重。",
        "zh_Hans": "关羽的兵器，别名冷艳锯，重八十二斤，为书中最重。",
        "pt_BR": "A arma de Guan Yu, também chamada Serra do Frio Esplendor; com oitenta e dois cates, é a mais pesada da obra.",
        "pt_PT": "A arma de Guan Yu, também chamada Serra do Frio Esplendor; com oitenta e dois cates, é a mais pesada da obra.",
        "it": "L'arma di Guan Yu, detta anche Sega del Freddo Splendore; con ottantadue catti è la più pesante dell'opera.",
        "es_419": "El arma de Guan Yu, llamada también Sierra del Frío Esplendor; con ochenta y dos catis, es la más pesada de la obra.",
        "mn": "Гуань Юйгийн зэвсэг. Өөр нэр нь Хүйтэн Гоо Хөрөө, наян хоёр жин жинтэй, зохиол дахь хамгийн хүнд нь.",
    },
    "jang-pal-sa-mo": {
        "ko": "장비의 무기. 길이 1장 8척(약 4.1m)에 창날이 뱀처럼 좌우로 구불거린다.",
        "en": "Zhang Fei's weapon. One zhang eight chi long (about 4.1 m), its blade winds side to side like a snake.",
        "ja": "張飛の武器。長さ一丈八尺（約4.1m）、穂先が蛇のように左右にうねる。",
        "zh_Hant": "張飛的兵器。長一丈八尺（約4.1公尺），矛刃如蛇般左右盤曲。",
        "zh_Hans": "张飞的兵器。长一丈八尺（约4.1米），矛刃如蛇般左右盘曲。",
        "pt_BR": "A arma de Zhang Fei. Com um zhang e oito chi (cerca de 4,1 m), a lâmina serpenteia de um lado a outro.",
        "pt_PT": "A arma de Zhang Fei. Com um zhang e oito chi (cerca de 4,1 m), a lâmina serpenteia de um lado ao outro.",
        "it": "L'arma di Zhang Fei. Lunga un zhang e otto chi (circa 4,1 m), la lama serpeggia da un lato all'altro.",
        "es_419": "El arma de Zhang Fei. De un zhang y ocho chi (unos 4,1 m), su hoja serpentea de lado a lado.",
        "mn": "Жан Фэйгийн зэвсэг. Нэг жан найман чи (ойролцоогоор 4.1 м) урт, жадны ир нь могой мэт хоёр тийш мурийна.",
    },
    "bang-cheon-hwa-geuk": {
        "ko": "여포의 무기. 곧은 창끝 양옆에 초승달 극이 있고 찌르기, 걸어당기기, 베기가 모두 된다.",
        "en": "Lü Bu's weapon: crescent branches flank a straight point, good for thrusting, hooking and cutting alike.",
        "ja": "呂布の武器。まっすぐな穂先の両脇に月牙があり、突き・引っ掛け・斬りのいずれもできる。",
        "zh_Hant": "呂布的兵器。筆直的鋒尖兩旁各有月牙，刺、鉤、砍皆可。",
        "zh_Hans": "吕布的兵器。笔直的锋尖两旁各有月牙，刺、钩、砍皆可。",
        "pt_BR": "A arma de Lü Bu: ramos em crescente ladeiam uma ponta reta, e serve para estocar, enganchar e cortar.",
        "pt_PT": "A arma de Lü Bu: ramos em crescente ladeiam uma ponta reta, e serve para estocar, enganchar e cortar.",
        "it": "L'arma di Lü Bu: rami a mezzaluna affiancano una punta diritta, buona per colpire di punta, agganciare e tagliare.",
        "es_419": "El arma de Lü Bu: ramas en media luna flanquean una punta recta, y sirve para estocar, enganchar y cortar.",
        "mn": "Лү Бүгийн зэвсэг. Шулуун үзүүрийн хоёр талд хавирган сар мөчиртэй, хатгах, дэгээдэх, огтлох гурав бүгд бүтнэ.",
    },
}
# 이름의 다른 아홉 언어(`이름_{lang}` 열)도 같은 목록을 쓴다 — 해설과 같은 규약이고
# **`ko`는 없다**(「이름」 열의 「한글 (漢字)」에서 뽑은 한글이 이미 그 값이다).
# 이름은 **품목마다 다른 값**이라 효과 문장(`EQUIP_TEXT_I18N`, 등급이 정한다)과
# 달리 엑셀 행에 붙는 것이 맞다 — 해설과 같은 자리다.
EQUIP_KIND = {"무기": "weapon", "방어구": "armor"}

# 프롬프트에 섞이면 안 되는 글자 — 「영어로만」이 규칙이다(2026-09-07 기획자 지정).
# 대시·따옴표 같은 문장부호는 통과시키고 **한글·한자·가나만** 막는다.
_CJK_RE = re.compile(r"[가-힣぀-ヿ一-鿿]")

# ────────────────────────────────────────────────────────────────
# 효과 문장의 나머지 아홉 언어 (2026-09-10)
# ────────────────────────────────────────────────────────────────
#
# ⚠ 2026-11-28부터 **문장이 그대로인 무기 Lv1~3(결정타 +5 · +10 · +20%p)만** 이 번역을 잇는다(`ITEM_RULES`의 `i18n`).
# 나머지 줄은 새 문장의 번역이 들어올 때 함께 걷는다.
#
# **해설(`loreI18n`)과 달리 여기는 엑셀이 아니다.** 해설은 품목마다 다른 글이라
# 엑셀 행에 붙는 것이 맞지만, 효과 문장은 **등급이 정한다** — 같은 (종류, 레벨)이면
# 15종 어디서나 같은 문장이었다(2026-11-27까지). 엑셀에
# `효과_{lang}` 열로 넣으면 같은 문장을 행마다 1~3번 베껴 적게 되고, 한 행만
# 고치면 조용히 갈라지는데 **화면에는 아무 표시도 안 난다.**
#
# 값의 정본이 애초에 코드 쪽(지금은 `ITEM_RULES`)이라는 것도 같은 방향이다 —
# CLAUDE.md의 「효과의 정본은 표이고 엑셀 문장은 화면 글자다」.
#
# ★ **용어** (2026-09-10 기획자 지정) — 말이 길어지는 것을 줄이는 것이 목적이다.
#
# ★ **「확률」을 뜻하는 낱말은 안 적는다** (2026-09-10 두 번째 지정) — 값에 붙는
# `%p`(퍼센트포인트)가 이미 확률이라 「결정타 **확률** +5%p」는 같은 말을 두 번
# 한다. 어느 언어에서나 `%p`는 그대로라 **아홉 언어 전부** 같은 규칙으로 뗐다
# (`Critical rate` → `Critical`, `会心率` → `会心`, `Taxa crítica` → `Crítico` …).
# 피해 쪽은 `+1`이라 단위가 달라 낱말을 남긴다 — 그래서 Lv4의 「결정타 +20%p,
# 결정타 피해 +1」이 **`%p`와 `+1`로** 갈려 읽힌다.
#
# | | 결정타(확률) | 결정타 피해 | 평타 피해 |
# |---|---|---|---|
# | ko | 결정타 | 결정타 피해 | 평타 피해 |
# | en | Critical | Critical dmg | Normal dmg |
# | ja | 会心 | 会心ダメージ | 通常ダメージ |
# | zh | 暴擊/暴击 | 暴擊傷害/暴击伤害 | 普通傷害/普通伤害 |
# | pt · it · es | Crítico/Critico | Dano/Danno/Daño crítico | … normal |
# | mn | Онч | Онч хохирол | Энгийн хохирол |
#
# **CJK는 외래어를 안 쓴다** — 「クリティカル」·「크리티컬」 대신 그 언어에서
# 실제로 쓰는 한자어로 간다(일본어 会心 · 중국어 暴擊). 라틴 문자권은 각 언어의
# 평범한 말을 쓰되 짧은 쪽을 고른다.
#
# **방어구는 Lv1 엄심경의 꼴을 그대로 옮긴다** — 「HP+{n} {베리어}, 회복되지 않음.」
EQUIP_TEXT_I18N: dict[tuple[str, int], dict[str, str]] = {
    ("weapon", 1): {
        "en": "Critical +5%p",
        "ja": "会心 +5%p",
        "zh_Hant": "暴擊 +5%p",
        "zh_Hans": "暴击 +5%p",
        "pt_BR": "Crítico +5%p",
        "pt_PT": "Crítico +5%p",
        "it": "Critico +5%p",
        "es_419": "Crítico +5%p",
        "mn": "Онч +5%p",
    },
    ("weapon", 2): {
        "en": "Critical +10%p",
        "ja": "会心 +10%p",
        "zh_Hant": "暴擊 +10%p",
        "zh_Hans": "暴击 +10%p",
        "pt_BR": "Crítico +10%p",
        "pt_PT": "Crítico +10%p",
        "it": "Critico +10%p",
        "es_419": "Crítico +10%p",
        "mn": "Онч +10%p",
    },
    ("weapon", 3): {
        "en": "Critical +20%p",
        "ja": "会心 +20%p",
        "zh_Hant": "暴擊 +20%p",
        "zh_Hans": "暴击 +20%p",
        "pt_BR": "Crítico +20%p",
        "pt_PT": "Crítico +20%p",
        "it": "Critico +20%p",
        "es_419": "Crítico +20%p",
        "mn": "Онч +20%p",
    },
    ("weapon", 4): {
        "en": "Critical +20%p, Max dmg +1",
        "ja": "会心 +20%p、最大ダメージ +1",
        "zh_Hant": "暴擊 +20%p，最大傷害 +1",
        "zh_Hans": "暴击 +20%p，最大伤害 +1",
        "pt_BR": "Crítico +20%p, Dano máx. +1",
        "pt_PT": "Crítico +20%p, Dano máx. +1",
        "it": "Critico +20%p, Danno max +1",
        "es_419": "Crítico +20%p, Daño máx. +1",
        "mn": "Онч +20%p, Дээд хохирол +1",
    },
    ("weapon", 5): {
        "en": "Critical +30%p, Normal dmg +1 (Crit +2)",
        "ja": "会心 +30%p、通常ダメージ +1（会心 +2）",
        "zh_Hant": "暴擊 +30%p，普通傷害 +1（暴擊 +2）",
        "zh_Hans": "暴击 +30%p，普通伤害 +1（暴击 +2）",
        "pt_BR": "Crítico +30%p, Dano normal +1 (crít. +2)",
        "pt_PT": "Crítico +30%p, Dano normal +1 (crít. +2)",
        "it": "Critico +30%p, Danno normale +1 (crit. +2)",
        "es_419": "Crítico +30%p, Daño normal +1 (crít. +2)",
        "mn": "Онч +30%p, Энгийн хохирол +1 (онч +2)",
    },
    ("armor", 1): {
        "en": "HP+3 barrier, does not regenerate.",
        "ja": "HP+3 バリア、回復しない。",
        "zh_Hant": "HP+3 護盾，不會恢復。",
        "zh_Hans": "HP+3 护盾，不会恢复。",
        "pt_BR": "Barreira de HP+3, não regenera.",
        "pt_PT": "Barreira de HP+3, não regenera.",
        "it": "Barriera HP+3, non si rigenera.",
        "es_419": "Barrera de HP+3, no se regenera.",
        "mn": "HP+3 хамгаалалт, сэргэхгүй.",
    },
    ("armor", 2): {
        "en": "HP+6 barrier, does not regenerate.",
        "ja": "HP+6 バリア、回復しない。",
        "zh_Hant": "HP+6 護盾，不會恢復。",
        "zh_Hans": "HP+6 护盾，不会恢复。",
        "pt_BR": "Barreira de HP+6, não regenera.",
        "pt_PT": "Barreira de HP+6, não regenera.",
        "it": "Barriera HP+6, non si rigenera.",
        "es_419": "Barrera de HP+6, no se regenera.",
        "mn": "HP+6 хамгаалалт, сэргэхгүй.",
    },
    ("armor", 3): {
        "en": "HP+9 barrier, does not regenerate.",
        "ja": "HP+9 バリア、回復しない。",
        "zh_Hant": "HP+9 護盾，不會恢復。",
        "zh_Hans": "HP+9 护盾，不会恢复。",
        "pt_BR": "Barreira de HP+9, não regenera.",
        "pt_PT": "Barreira de HP+9, não regenera.",
        "it": "Barriera HP+9, non si rigenera.",
        "es_419": "Barrera de HP+9, no se regenera.",
        "mn": "HP+9 хамгаалалт, сэргэхгүй.",
    },
    ("armor", 4): {
        "en": "HP+12 barrier, does not regenerate.",
        "ja": "HP+12 バリア、回復しない。",
        "zh_Hant": "HP+12 護盾，不會恢復。",
        "zh_Hans": "HP+12 护盾，不会恢复。",
        "pt_BR": "Barreira de HP+12, não regenera.",
        "pt_PT": "Barreira de HP+12, não regenera.",
        "it": "Barriera HP+12, non si rigenera.",
        "es_419": "Barrera de HP+12, no se regenera.",
        "mn": "HP+12 хамгаалалт, сэргэхгүй.",
    },
}


# 장비 이름의 다국어 정정 — {한국어 이름: {언어: (원본, 바꿀 값)}}. 원본 엑셀은 읽기 전용이다.
# 짝으로 적어 원본이 바뀌면 「이 정정은 이제 필요 없다」고 알린다(`EQUIP_TEXT_FIXES`와 같은 규약).
EQUIP_NAME_FIXES: dict[str, dict[str, tuple[str, str]]] = {
    # 대장간 병기구 지급 목록의 이름 칸은 두 줄인데 휴대폰 폭에서 세 줄로 접혀 잘렸다(2026-11-20 기획자 — 「Máscara-Fera」)
    "수면탄두연환개": {
        "pt_BR": ("Cota Máscara-Fera", "Máscara-Fera"),
        "pt_PT": ("Cota Máscara-Fera", "Máscara-Fera"),
    },
}


def apply_equip_text_fixes(equipment: list[dict]) -> None:
    """이름의 다국어 정정을 적용한다. `extract_equipment()` 뒤에 부른다."""
    for name, by_lang in EQUIP_NAME_FIXES.items():
        target = next((e for e in equipment if e["name"] == name), None)
        if target is None:
            fail(f"[장비] EQUIP_NAME_FIXES의 '{name}'에 대응하는 장비가 없다")
            continue
        names = target.get("nameI18n", {})
        for lang, (before, after) in by_lang.items():
            if names.get(lang) == before:
                names[lang] = after
                note(f"[장비] '{name}' {lang} 이름을 정정했다 — {before} → {after}")
            else:
                note(f"[장비] '{name}' {lang} 이름 정정이 안 걸렸다 — 원본이 갱신됐다면 "
                     f"EQUIP_NAME_FIXES에서 지운다")


def extract_equipment(forge_max_level: int) -> list[dict]:
    """
    대장간 병기 표 — 이름 · 한자 · 그림 프롬프트 · 해설은 엑셀, **규칙 값은 `ITEM_RULES`**(2026-11-28).

    엑셀의 「종류」만 읽고(무기 · 방어구) 「해금레벨」 · 「가격」 · 「효과」 열은 **읽지 않는다** — 기획자가 엑셀을
    더 보지 않고(2026-11-24), 대장간 연구 개편으로 효과의 꼴(Active · Passive)이 엑셀 칸에 담기지 않게 됐다.
    """
    if not EQUIP_XLSX.exists():
        note(f"[장비] {EQUIP_XLSX.name} 이 없어 대장간 상품을 건너뛴다")
        return []
    rows = Workbook(EQUIP_XLSX).rows(EQUIP_SHEET)
    if not rows or rows[0][:len(EQUIP_HEADERS)] != EQUIP_HEADERS:
        fail(f"[장비] 「{EQUIP_SHEET}」 시트의 머리글이 다르다: {rows[0] if rows else '빈 시트'}")
        return []
    out = [
        build_item("장비", "forge", row, rows[0], forge_max_level, prompt_at=6, lore_at=7)
        for row in rows[1:] if row and row[0]
    ]
    return finish_items("장비", "forge", [e for e in out if e], forge_max_level)


# ────────────────────────────────────────────────────────────────
# 시장 아이템 — 1회용 지참품 (2026-09-23 신설, GDD §6.5)
# ────────────────────────────────────────────────────────────────
#
# 대장간(`extract_equipment`)과 **같은 길**이다(2026-11-28) — 규칙 값은 아래 `ITEM_RULES`, 엑셀은 이름 · 해설 · 그림 프롬프트.
# 번호(`no`)는 그림 시트(`assets/icons/ui/market_items.png`)의 4×4 자리라 **엑셀 번호 그대로** 둔다 — 진열 순서는
# 해금 레벨과 `order`가 정한다(2026-11-28 레벨마다 셋으로 다시 짜며 부류 × 레벨 칸 검사를 걷었다).
MARKET_XLSX = ROOT / "docs" / "시장 아이템.xlsx"
MARKET_SHEET = "시장"
MARKET_HEADERS = ["번호", "이름", "부류", "종류", "해금레벨", "가격", "효과",
                  "이미지 생성 프롬프트", "해설"]
# 해설·이름의 나머지 아홉 언어는 대장간과 **같은 목록**을 쓴다(`EQUIP_LORE_LANGS`).
MARKET_GROUP = {"약": "potion", "책": "book", "말": "horse", "도구": "tool"}
# 효과 한 줄의 나머지 아홉 언어 (2026-09-24). 대장간의 `EQUIP_TEXT_I18N`과 같은 까닭으로
# **엑셀이 아니라 여기**다 — 위 한국어 문장의 정본이 이미 이 파일이라, 번역을 엑셀 열로
# 두면 한국어를 고칠 때 번역만 다른 곳에 남는다. 이름(`이름_{lang}`)은 품목마다 다른
# 고유명사라 엑셀 행에 있다. 빠진 것은 실패가 아니라 한국어로 물러난다.
#
# 용어는 화면 문구 표(`i18n/strings/*.json`)를 따른다 — 책략은 策略(ja·zh) · стратеги(mn),
# 정찰은 偵察/侦察. 「8방향 내」는 CJK에서 「周囲8マス」「周圍8格內」, 라틴 문자권에서는
# 「adjacent」 한 낱말이다(엔진의 반경 1이 곧 대각선을 포함한 여덟 칸이다).
MARKET_ITEM_TEXT_I18N: dict[str, dict[str, str]] = {
    "tang-yak": {
        "en": "1 adjacent ally: HP +5",
        "ja": "周囲8マスの味方1人のHP +5",
        "zh_Hant": "周圍8格內友軍1人 HP +5",
        "zh_Hans": "周围8格内友军1人 HP +5",
        "pt_BR": "1 aliado adjacente: HP +5",
        "pt_PT": "1 aliado adjacente: HP +5",
        "it": "1 alleato adiacente: HP +5",
        "es_419": "1 aliado adyacente: HP +5",
        "mn": "Хажуугийн 1 холбоотон: HP +5",
    },
    "cha": {
        "en": "1 adjacent ally: MP fully restored",
        "ja": "周囲8マスの味方1人のMPを全回復",
        "zh_Hant": "周圍8格內友軍1人 MP全部恢復",
        "zh_Hans": "周围8格内友军1人 MP全部恢复",
        "pt_BR": "1 aliado adjacente: MP totalmente restaurado",
        "pt_PT": "1 aliado adjacente: MP totalmente restaurado",
        "it": "1 alleato adiacente: MP completamente ripristinati",
        "es_419": "1 aliado adyacente: MP restaurado por completo",
        "mn": "Хажуугийн 1 холбоотон: MP бүрэн сэргэнэ",
    },
    "mok-u-yu-ma": {
        "en": "All adjacent allies: HP +5",
        "ja": "周囲8マスの味方全員のHP +5",
        "zh_Hant": "周圍8格內全體友軍 HP +5",
        "zh_Hans": "周围8格内全体友军 HP +5",
        "pt_BR": "Todos os aliados adjacentes: HP +5",
        "pt_PT": "Todos os aliados adjacentes: HP +5",
        "it": "Tutti gli alleati adiacenti: HP +5",
        "es_419": "Todos los aliados adyacentes: HP +5",
        "mn": "Хажуугийн бүх холбоотон: HP +5",
    },
    "ma-bi-san": {
        "en": "Damage taken 0 (duration 90)",
        "ja": "持続90の間、受けるダメージ0",
        "zh_Hant": "持續90期間受到的傷害為0",
        "zh_Hans": "持续90期间受到的伤害为0",
        "pt_BR": "Dano recebido 0 (duração 90)",
        "pt_PT": "Dano recebido 0 (duração 90)",
        "it": "Danni subiti 0 (durata 90)",
        "es_419": "Daño recibido 0 (duración 90)",
        "mn": "Авах хохирол 0 (үргэлжлэх 90)",
    },
    "cheong-nang-seo": {
        "en": "Bearer suffers no injury from this battle",
        "ja": "装備した武将はこの戦闘で負傷しない",
        "zh_Hant": "裝備武將在本場戰鬥中不會負傷",
        "zh_Hans": "装备武将在本场战斗中不会负伤",
        "pt_BR": "O portador não se fere nesta batalha",
        "pt_PT": "O portador não se fere nesta batalha",
        "it": "Il portatore non subisce ferite in questa battaglia",
        "es_419": "El portador no sufre heridas en esta batalla",
        "mn": "Эзэмшигч энэ тулалдаанд шархдахгүй",
    },
    "tae-pyeong-yo-sul": {
        "en": "Tactic MP cost −1 (1 MP becomes 0)",
        "ja": "策略のMP消費 −1（MP1は0）",
        "zh_Hant": "策略MP消耗 −1（MP1變為0）",
        "zh_Hans": "策略MP消耗 −1（MP1变为0）",
        "pt_BR": "Custo de MP das táticas −1 (MP 1 vira 0)",
        "pt_PT": "Custo de MP das táticas −1 (MP 1 passa a 0)",
        "it": "Costo MP delle tattiche −1 (MP 1 diventa 0)",
        "es_419": "Costo de MP de tácticas −1 (MP 1 pasa a 0)",
        "mn": "Стратегийн MP зардал −1 (MP 1 нь 0)",
    },
    "yuk-do-sam-ryak": {
        "en": "30% chance to counter when hit",
        "ja": "被弾時30%の確率で反撃",
        "zh_Hant": "受擊時30%機率反擊",
        "zh_Hans": "受击时30%几率反击",
        "pt_BR": "30% de chance de contra-atacar ao ser atingido",
        "pt_PT": "30% de probabilidade de contra-atacar ao ser atingido",
        "it": "30% di probabilità di contrattaccare se colpito",
        "es_419": "30% de probabilidad de contraatacar al ser golpeado",
        "mn": "Цохиулахад 30% магадлалтай сөрөг довтолно",
    },
    "son-ja-byeong-beop-seo": {
        "en": "After final calc: damage dealt +1 · damage taken −1 (min 0)",
        "ja": "最終計算後、与ダメージ +1・被ダメージ −1（下限0）",
        "zh_Hant": "最終計算後 造成傷害 +1 · 受到傷害 −1（下限0）",
        "zh_Hans": "最终计算后 造成伤害 +1 · 受到伤害 −1（下限0）",
        "pt_BR": "Após o cálculo final: dano causado +1 · dano recebido −1 (mín. 0)",
        "pt_PT": "Após o cálculo final: dano causado +1 · dano recebido −1 (mín. 0)",
        "it": "Dopo il calcolo finale: danni inflitti +1 · danni subiti −1 (min. 0)",
        "es_419": "Tras el cálculo final: daño infligido +1 · daño recibido −1 (mín. 0)",
        "mn": "Эцсийн тооцооны дараа: учруулах хохирол +1 · авах хохирол −1 (доод 0)",
    },
    "dae-wan-ma": {
        "en": "Bearer's WT −10",
        "ja": "装備した武将のWT −10",
        "zh_Hant": "裝備武將的WT −10",
        "zh_Hans": "装备武将的WT −10",
        "pt_BR": "WT do portador −10",
        "pt_PT": "WT do portador −10",
        "it": "WT del portatore −10",
        "es_419": "WT del portador −10",
        "mn": "Эзэмшигчийн WT −10",
    },
    "jeok-ro": {
        "en": "WT −10, once holds at HP 1 when HP would hit 0",
        "ja": "WT −10、HPが0になる時に一度だけHP1で耐える",
        "zh_Hant": "WT −10，HP歸0時一次以HP1撐住",
        "zh_Hans": "WT −10，HP归0时一次以HP1撑住",
        "pt_BR": "WT −10, uma vez resiste com HP 1 ao chegar a 0",
        "pt_PT": "WT −10, uma vez resiste com HP 1 ao chegar a 0",
        "it": "WT −10, una volta resiste con HP 1 quando arriva a 0",
        "es_419": "WT −10, una vez resiste con HP 1 al llegar a 0",
        "mn": "WT −10, HP 0 болоход нэг удаа HP 1-ээр тэсэнэ",
    },
    "jeol-yeong": {
        "en": "WT −10, becomes −15 when bearer's HP is half or less",
        "ja": "WT −10、装備者のHPが半分以下なら −15に変わる",
        "zh_Hant": "WT −10，裝備者HP一半以下時變為 −15",
        "zh_Hans": "WT −10，装备者HP一半以下时变为 −15",
        "pt_BR": "WT −10, vira −15 com o HP do portador pela metade ou menos",
        "pt_PT": "WT −10, passa a −15 com o HP do portador a metade ou menos",
        "it": "WT −10, diventa −15 se gli HP del portatore sono a metà o meno",
        "es_419": "WT −10, pasa a −15 si el HP del portador es la mitad o menos",
        "mn": "WT −10, эзэмшигчийн HP хагас буюу түүнээс доош бол −15 болно",
    },
    "jeok-to-ma": {lang: "WT −20" for lang in EQUIP_LORE_LANGS},
    "cheok-hu-gi": {
        "en": "Reveals enemy officers' tactics during scouting",
        "ja": "偵察段階で相手武将の保有策略を公開",
        "zh_Hant": "偵察階段公開對方武將持有的策略",
        "zh_Hans": "侦察阶段公开对方武将持有的策略",
        "pt_BR": "Revela as táticas dos oficiais inimigos no reconhecimento",
        "pt_PT": "Revela as táticas dos oficiais inimigos no reconhecimento",
        "it": "Rivela le tattiche degli ufficiali nemici durante la ricognizione",
        "es_419": "Revela las tácticas de los oficiales enemigos en el reconocimiento",
        "mn": "Тагнуулын үед дайсны жанжнуудын стратегийг илрүүлнэ",
    },
    "pok-yak": {
        "en": "5 damage to 1 adjacent enemy (ignores halving)",
        "ja": "周囲8マスの敵1人に5ダメージ（半減無視）",
        "zh_Hant": "對周圍8格內敵軍1人造成5傷害（無視減半）",
        "zh_Hans": "对周围8格内敌军1人造成5伤害（无视减半）",
        "pt_BR": "5 de dano a 1 inimigo adjacente (ignora redução pela metade)",
        "pt_PT": "5 de dano a 1 inimigo adjacente (ignora redução para metade)",
        "it": "5 danni a 1 nemico adiacente (ignora il dimezzamento)",
        "es_419": "5 de daño a 1 enemigo adyacente (ignora la reducción a la mitad)",
        "mn": "Хажуугийн 1 дайсанд 5 хохирол (хагасалтыг үл тооно)",
    },
    "u-seon": {
        "en": "Tactic success · Illusion resist +10%p",
        "ja": "策略成功率・幻術抵抗 +10%p",
        "zh_Hant": "策略成功率 · 幻術抵抗 +10%p",
        "zh_Hans": "策略成功率 · 幻术抵抗 +10%p",
        "pt_BR": "Sucesso de táticas · Resistência a ilusão +10%p",
        "pt_PT": "Sucesso de táticas · Resistência a ilusão +10%p",
        "it": "Successo tattiche · Resistenza illusioni +10%p",
        "es_419": "Éxito de tácticas · Resistencia a ilusión +10%p",
        "mn": "Стратегийн амжилт · Илбийн эсэргүүцэл +10%p",
    },
    "yeong-gi": {
        "en": "Army SP +3",
        "ja": "陣営SP +3",
        "zh_Hant": "陣營SP +3",
        "zh_Hans": "阵营SP +3",
        "pt_BR": "SP do exército +3",
        "pt_PT": "SP do exército +3",
        "it": "SP dell'esercito +3",
        "es_419": "SP del ejército +3",
        "mn": "Талын SP +3",
    },
}


# ────────────────────────────────────────────────────────────────
# 전투 아이템 규칙 — 장터 아이템 + 대장간 병기 (2026-11-28 기획자, 대장간 연구 개편) ★
# ────────────────────────────────────────────────────────────────
#
# **규칙 값의 정본은 이 표 하나다.** 갈래(Active · Passive) · 해금 레벨 · 진열 순서 · 값 · 효과(엔진 DSL 또는 Passive 값) ·
# 효과 문장(한국어)을 품목마다 적는다. 엑셀은 이름 · 한자 · 그림 프롬프트 · 해설 · 다국어 이름만 준다 — 기획자가
# 엑셀을 더 보지 않는다(2026-11-24)는 것과, Active 효과가 엔진 DSL이라 엑셀 칸에 담기지 않는다는 것이 까닭이다.
# 예전의 「엑셀 문장 = 표 문장」 대조(부저추신 사고의 짝)는 **한 자리에 함께 적는 것**으로 대신한다 — 효과와 문장이
# 같은 줄에 있다.
#
# 「n일」 지속은 엔진 눈금 90 · 190 · 290(1 · 2 · 3사이클)이다(2026-11-28 기획자). WT를 바꾸는 둘(대완마 · 적토마)은
# `modifyWt`의 `turns`(앞으로 n번의 차례 끝)로 적는다 — 3사이클 = 내 차례 세 번이다.
#
# **아이템이 거는 상태는 아이템 전용 이름(`item…`)이다** — 같은 상태를 다시 걸면 덮어쓰는 규칙(`applyStatus`)이라,
# 손자병법서가 조운 「간뇌도지」의 반감을 덮으면 1/4이 안 되고, 수극이 「일당백」의 지속형 결정타를 1회형으로 바꾼다.
#
# 다국어 효과 문장(`i18n`)은 **문장이 그대로인 품목만** 옛 번역을 잇는다. 새 문장은 표가 확정된 뒤 한 번에 번역한다
# (그때까지 화면은 한국어로 물러난다).
_D1, _D2, _D3 = 90, 190, 290

ITEM_RULES: dict[str, dict] = {
    # ── 장터 (source: market) ──────────────────────────────────
    "tang-yak": dict(source="market", kind="active", level=1, order=0, gold=1,
        effects=[{"t": "heal", "target": {"kind": "allyOne", "withinRadius": 1}, "flat": 5}],
        text="8방향 내 아군 1명의 HP +5", i18n="tang-yak"),
    "cha": dict(source="market", kind="active", level=1, order=1, gold=1,
        # `setMp`가 `maxMp`로 잘라 준다 — 「전량」을 뜻하는 값이 DSL에 없어 넉넉한 수를 넣는다
        effects=[{"t": "setMp", "target": {"kind": "allyOne", "withinRadius": 1}, "value": 99}],
        text="8방향 내 아군 1명의 MP 전량 회복", i18n="cha"),
    "cheok-hu-gi": dict(source="market", kind="passive", level=1, order=2, gold=1,
        passive={"revealTactics": True},
        text="정찰 단계에서 상대 장수들의 보유 책략 공개", i18n="cheok-hu-gi"),
    "dae-wan-ma": dict(source="market", kind="active", level=2, order=0, gold=2,
        effects=[{"t": "modifyWt", "target": {"kind": "self"}, "delta": -10, "turns": 3}],
        text="사용 후 3일간 WT −10"),
    "tae-pyeong-yo-sul": dict(source="market", kind="active", level=2, order=1, gold=2,
        effects=[{"t": "applyStatus", "target": {"kind": "self"}, "status": "itemZeroMp", "duration": _D3}],
        text="사용 후 3일간 책략 MP 소모 0"),
    "jeok-ro": dict(source="market", kind="passive", level=2, order=2, gold=3,
        passive={"wtDeltaLowHp": -20},
        text="HP가 절반 이하일 때 WT −20"),
    "cheong-nang-seo": dict(source="market", kind="passive", level=3, order=0, gold=3,
        passive={"noInjury": True},
        text="아군 전원이 이 전투에서 부상을 입지 않음"),
    "pok-yak": dict(source="market", kind="active", level=3, order=1, gold=3,
        # 반감을 안 탄다 — `{t:'damage'}`는 `damageUnit()`을 직접 부르고 반감은 `resolveAttack` 쪽에만 걸린다
        effects=[{"t": "damage", "target": {"kind": "enemyOne", "withinRadius": 1}, "flat": 5}],
        text="8방향 내 적군 1명에게 5 데미지 (반감 무시)", i18n="pok-yak"),
    "u-seon": dict(source="market", kind="passive", level=3, order=2, gold=4,
        passive={"tacticChanceBonus": 10},
        text="책략 성공률 · 환술 저항 +10%p", i18n="u-seon"),
    "yeong-gi": dict(source="market", kind="active", level=4, order=0, gold=4,
        effects=[{"t": "modifySp", "side": "self", "delta": 3}],
        text="진영 SP +3", i18n="yeong-gi"),
    "yuk-do-sam-ryak": dict(source="market", kind="active", level=4, order=1, gold=5,
        effects=[{"t": "applyStatus", "target": {"kind": "self"}, "status": "itemCounter", "duration": _D2}],
        text="사용 후 2일간 피격 시 반격"),
    "mok-u-yu-ma": dict(source="market", kind="active", level=4, order=2, gold=5,
        effects=[{"t": "heal", "target": {"kind": "alliesInRadius", "radius": 1, "includeSelf": True}, "flat": 5}],
        text="8방향 내 아군 전원의 HP +5", i18n="mok-u-yu-ma"),
    "jeok-to-ma": dict(source="market", kind="active", level=5, order=0, gold=8,
        effects=[{"t": "modifyWt", "target": {"kind": "self"}, "delta": -30, "turns": 3}],
        text="사용 후 3일간 WT −30"),
    "ma-bi-san": dict(source="market", kind="active", level=5, order=1, gold=8,
        effects=[{"t": "heal", "target": {"kind": "allyOne", "withinRadius": 1}, "pctMaxHp": 0.5}],
        text="8방향 내 아군 1명의 HP 50% 회복"),
    "son-ja-byeong-beop-seo": dict(source="market", kind="active", level=5, order=2, gold=10,
        # 다른 반감과 **겹친다**(2026-11-28 기획자 — 간뇌도지와 함께면 1/4)
        effects=[{"t": "applyStatus", "target": {"kind": "self"}, "status": "itemIncomingHalf", "duration": _D3}],
        text="사용 후 3일간 받는 데미지 반감 (다른 반감과 겹침)"),

    # ── 대장간 병기 (source: forge) — 연구하면 장터에 진열된다 ──
    "dae-gam-do": dict(source="forge", kind="passive", level=1, order=0, gold=1,
        passive={"criticalRate": 5}, text="결정타 +5%p", i18n=("weapon", 1)),
    "su-geuk": dict(source="forge", kind="active", level=1, order=1, gold=2,
        effects=[{"t": "strike", "target": {"kind": "enemyOne", "withinRadius": 1}, "critical": True}],
        text="8방향 내 적군 1명을 결정타로 공격"),
    "eom-sim-gyeong": dict(source="forge", kind="passive", level=1, order=2, gold=2,
        passive={"hp": 3}, text="HP +3"),
    "yu-seong-chu": dict(source="forge", kind="active", level=2, order=0, gold=2,
        effects=[{"t": "strike", "target": {"kind": "enemyOne", "lines": {"dirs": 8, "length": 2}}}],
        text="8방향 두 칸 이내 적군 1명을 공격"),
    "sam-cheom-yang-in-do": dict(source="forge", kind="passive", level=2, order=1, gold=2,
        passive={"criticalRate": 10}, text="결정타 +10%p", i18n=("weapon", 2)),
    "du-mu": dict(source="forge", kind="passive", level=2, order=2, gold=3,
        passive={"hp": 6}, text="HP +6"),
    "chil-seong-bo-do": dict(source="forge", kind="passive", level=3, order=0, gold=4,
        passive={"criticalRate": 20}, text="결정타 +20%p", i18n=("weapon", 3)),
    "gae-san-dae-bu": dict(source="forge", kind="active", level=3, order=1, gold=4,
        effects=[{"t": "strike", "target": {"kind": "enemyOne", "withinRadius": 1}, "critical": True,
                  "knockback": {"blockedDamage": 3}}],
        text="8방향 내 적군 1명을 결정타로 치고 한 칸 밀어냄 (못 밀면 데미지 +3)"),
    "sa-ja-tu-gu": dict(source="forge", kind="passive", level=3, order=2, gold=5,
        passive={"hp": 10}, text="HP +10"),
    "cheong-gang-geom": dict(source="forge", kind="passive", level=4, order=0, gold=6,
        passive={"criticalRate": 30}, text="결정타 +30%p"),
    "ui-cheon-geom": dict(source="forge", kind="active", level=4, order=1, gold=8,
        effects=[{"t": "applyStatus", "target": {"kind": "allAllies"}, "status": "itemCritAll", "duration": _D1}],
        text="사용 즉시 1일간 아군 전원 결정타 100%"),
    "su-myeon-tan-du-yeon-hwan-gae": dict(source="forge", kind="passive", level=4, order=2, gold=8,
        passive={"hp": 15}, text="HP +15"),
    "cheong-ryong-eon-wol-do": dict(source="forge", kind="active", level=5, order=0, gold=12,
        effects=[{"t": "strike", "target": {"kind": "enemiesInRadius", "radius": 1}, "critical": True}],
        text="8방향 내 적군 전원을 결정타로 공격"),
    "jang-pal-sa-mo": dict(source="forge", kind="active", level=5, order=1, gold=12,
        effects=[{"t": "strike", "target": {"kind": "enemiesInLines", "dirs": 4, "length": 2}, "critical": True}],
        text="4방향 두 칸 안의 적군 전원을 결정타로 공격"),
    "bang-cheon-hwa-geuk": dict(source="forge", kind="passive", level=5, order=2, gold=16,
        passive={"criticalRate": 50}, text="결정타 +50%p"),
}

# 레벨마다 셋 — 장터는 장터 Lv1~5, 병기는 대장간 Lv1~5 (2026-11-28 기획자)
ITEMS_PER_LEVEL = 3


# 2026-11-28 새 효과 문장의 아홉 언어 (기획자 확정 표). 용어는 옛 번역과 맞춘다 — 8방향 내 = adjacent · 결정타 = Critical/会心/暴擊/Онч ·
# 「n일간」 = n days/日間/天內/хоног. `i18n` 키로 옛 번역을 잇는 품목은 위 두 표가 쓰고, 여기는 나머지다. 문장(`text`)을 고치면 여기도 고친다
ITEM_TEXT_I18N: dict[str, dict[str, str]] = {
    "su-geuk": {"en": "Critical strike on 1 adjacent enemy", "ja": "周囲8マスの敵1人を会心で攻撃", "zh_Hant": "以暴擊攻擊周圍8格內敵軍1人", "zh_Hans": "以暴击攻击周围8格内敌军1人", "pt_BR": "Ataque crítico em 1 inimigo adjacente", "pt_PT": "Ataque crítico a 1 inimigo adjacente", "it": "Attacco critico a 1 nemico adiacente", "es_419": "Ataque crítico a 1 enemigo adyacente", "mn": "Хажуугийн 1 дайсныг онч цохилтоор довтолно"},
    "eom-sim-gyeong": {"en": "HP +3", "ja": "HP +3", "zh_Hant": "HP +3", "zh_Hans": "HP +3", "pt_BR": "HP +3", "pt_PT": "HP +3", "it": "HP +3", "es_419": "HP +3", "mn": "HP +3"},
    "yu-seong-chu": {"en": "Attack 1 enemy up to 2 tiles away in 8 directions", "ja": "8方向2マス以内の敵1人を攻撃", "zh_Hant": "攻擊8方向2格內敵軍1人", "zh_Hans": "攻击8方向2格内敌军1人", "pt_BR": "Ataca 1 inimigo a até 2 casas nas 8 direções", "pt_PT": "Ataca 1 inimigo até 2 casas nas 8 direções", "it": "Attacca 1 nemico fino a 2 caselle nelle 8 direzioni", "es_419": "Ataca a 1 enemigo a hasta 2 casillas en las 8 direcciones", "mn": "8 чигт 2 нүд хүртэлх 1 дайсанд довтолно"},
    "du-mu": {"en": "HP +6", "ja": "HP +6", "zh_Hant": "HP +6", "zh_Hans": "HP +6", "pt_BR": "HP +6", "pt_PT": "HP +6", "it": "HP +6", "es_419": "HP +6", "mn": "HP +6"},
    "gae-san-dae-bu": {"en": "Critical strike on 1 adjacent enemy and push it 1 tile (+3 damage if it can't be pushed)", "ja": "周囲8マスの敵1人を会心で攻撃し1マス押し出す（押せなければダメージ+3）", "zh_Hant": "以暴擊攻擊周圍8格內敵軍1人並擊退1格（無法擊退則傷害+3）", "zh_Hans": "以暴击攻击周围8格内敌军1人并击退1格（无法击退则伤害+3）", "pt_BR": "Ataque crítico em 1 inimigo adjacente e o empurra 1 casa (+3 de dano se não puder empurrar)", "pt_PT": "Ataque crítico a 1 inimigo adjacente e empurra-o 1 casa (+3 de dano se não puder ser empurrado)", "it": "Attacco critico a 1 nemico adiacente e lo spinge di 1 casella (+3 danni se non può essere spinto)", "es_419": "Ataque crítico a 1 enemigo adyacente y lo empuja 1 casilla (+3 de daño si no puede empujarlo)", "mn": "Хажуугийн 1 дайсныг онч цохилтоор довтолж 1 нүд түлхэнэ (түлхэж чадахгүй бол хохирол +3)"},
    "sa-ja-tu-gu": {"en": "HP +10", "ja": "HP +10", "zh_Hant": "HP +10", "zh_Hans": "HP +10", "pt_BR": "HP +10", "pt_PT": "HP +10", "it": "HP +10", "es_419": "HP +10", "mn": "HP +10"},
    "cheong-gang-geom": {"en": "Critical +30%p", "ja": "会心 +30%p", "zh_Hant": "暴擊 +30%p", "zh_Hans": "暴击 +30%p", "pt_BR": "Crítico +30%p", "pt_PT": "Crítico +30%p", "it": "Critico +30%p", "es_419": "Crítico +30%p", "mn": "Онч +30%p"},
    "ui-cheon-geom": {"en": "On use: all allies Critical 100% for 1 day", "ja": "使用直後から1日間、味方全員の会心100%", "zh_Hant": "使用後立即生效，1天內全體友軍暴擊100%", "zh_Hans": "使用后立即生效，1天内全体友军暴击100%", "pt_BR": "Ao usar: crítico 100% para todos os aliados por 1 dia", "pt_PT": "Ao usar: crítico 100% para todos os aliados durante 1 dia", "it": "All'uso: critico 100% per tutti gli alleati per 1 giorno", "es_419": "Al usarlo: crítico 100% para todos los aliados durante 1 día", "mn": "Хэрэглэсэн даруй 1 хоногийн турш бүх холбоотны онч 100%"},
    "su-myeon-tan-du-yeon-hwan-gae": {"en": "HP +15", "ja": "HP +15", "zh_Hant": "HP +15", "zh_Hans": "HP +15", "pt_BR": "HP +15", "pt_PT": "HP +15", "it": "HP +15", "es_419": "HP +15", "mn": "HP +15"},
    "cheong-ryong-eon-wol-do": {"en": "Critical strike on all adjacent enemies", "ja": "周囲8マスの敵全員を会心で攻撃", "zh_Hant": "以暴擊攻擊周圍8格內全體敵軍", "zh_Hans": "以暴击攻击周围8格内全体敌军", "pt_BR": "Ataque crítico em todos os inimigos adjacentes", "pt_PT": "Ataque crítico a todos os inimigos adjacentes", "it": "Attacco critico a tutti i nemici adiacenti", "es_419": "Ataque crítico a todos los enemigos adyacentes", "mn": "Хажуугийн бүх дайсныг онч цохилтоор довтолно"},
    "jang-pal-sa-mo": {"en": "Critical strike on all enemies up to 2 tiles away in 4 directions", "ja": "4方向2マス以内の敵全員を会心で攻撃", "zh_Hant": "以暴擊攻擊4方向2格內全體敵軍", "zh_Hans": "以暴击攻击4方向2格内全体敌军", "pt_BR": "Ataque crítico em todos os inimigos a até 2 casas nas 4 direções", "pt_PT": "Ataque crítico a todos os inimigos até 2 casas nas 4 direções", "it": "Attacco critico a tutti i nemici fino a 2 caselle nelle 4 direzioni", "es_419": "Ataque crítico a todos los enemigos a hasta 2 casillas en las 4 direcciones", "mn": "4 чигт 2 нүд хүртэлх бүх дайсныг онч цохилтоор довтолно"},
    "bang-cheon-hwa-geuk": {"en": "Critical +50%p", "ja": "会心 +50%p", "zh_Hant": "暴擊 +50%p", "zh_Hans": "暴击 +50%p", "pt_BR": "Crítico +50%p", "pt_PT": "Crítico +50%p", "it": "Critico +50%p", "es_419": "Crítico +50%p", "mn": "Онч +50%p"},
    "ma-bi-san": {"en": "1 adjacent ally: restores 50% HP", "ja": "周囲8マスの味方1人のHPを50%回復", "zh_Hant": "周圍8格內友軍1人 恢復50% HP", "zh_Hans": "周围8格内友军1人 恢复50% HP", "pt_BR": "1 aliado adjacente: recupera 50% do HP", "pt_PT": "1 aliado adjacente: recupera 50% do HP", "it": "1 alleato adiacente: recupera il 50% degli HP", "es_419": "1 aliado adyacente: recupera el 50% de HP", "mn": "Хажуугийн 1 холбоотон: HP-ийн 50% сэргэнэ"},
    "cheong-nang-seo": {"en": "No ally is injured in this battle", "ja": "この戦闘で味方全員が負傷しない", "zh_Hant": "本場戰鬥全體友軍不會負傷", "zh_Hans": "本场战斗全体友军不会负伤", "pt_BR": "Nenhum aliado se fere nesta batalha", "pt_PT": "Nenhum aliado se fere nesta batalha", "it": "Nessun alleato subisce ferite in questa battaglia", "es_419": "Ningún aliado sufre heridas en esta batalla", "mn": "Энэ тулаанд бүх холбоотон шархдахгүй"},
    "tae-pyeong-yo-sul": {"en": "After use, tactics cost 0 MP for 3 days", "ja": "使用後3日間、策略のMP消費0", "zh_Hant": "使用後3天內策略MP消耗0", "zh_Hans": "使用后3天内策略MP消耗0", "pt_BR": "Após usar, táticas custam 0 MP por 3 dias", "pt_PT": "Após usar, as táticas custam 0 MP durante 3 dias", "it": "Dopo l'uso, tattiche a 0 MP per 3 giorni", "es_419": "Tras usarlo, las tácticas cuestan 0 MP durante 3 días", "mn": "Хэрэглэсний дараа 3 хоногийн турш стратегийн MP зарцуулалт 0"},
    "yuk-do-sam-ryak": {"en": "After use, counterattacks when hit for 2 days", "ja": "使用後2日間、攻撃を受けると反撃", "zh_Hant": "使用後2天內受到攻擊時反擊", "zh_Hans": "使用后2天内受到攻击时反击", "pt_BR": "Após usar, revida ao ser atingido por 2 dias", "pt_PT": "Após usar, riposta ao ser atingido durante 2 dias", "it": "Dopo l'uso, contrattacca quando colpito per 2 giorni", "es_419": "Tras usarlo, contraataca al ser golpeado durante 2 días", "mn": "Хэрэглэсний дараа 2 хоногийн турш цохиулахад хариу цохино"},
    "son-ja-byeong-beop-seo": {"en": "After use, damage taken halved for 3 days (stacks with other halving)", "ja": "使用後3日間、被ダメージ半減（他の半減と重なる）", "zh_Hant": "使用後3天內受到傷害減半（與其他減半疊加）", "zh_Hans": "使用后3天内受到伤害减半（与其他减半叠加）", "pt_BR": "Após usar, dano recebido pela metade por 3 dias (acumula com outras reduções)", "pt_PT": "Após usar, dano recebido para metade durante 3 dias (acumula com outras reduções)", "it": "Dopo l'uso, danni subiti dimezzati per 3 giorni (si somma agli altri dimezzamenti)", "es_419": "Tras usarlo, daño recibido a la mitad durante 3 días (se acumula con otras reducciones)", "mn": "Хэрэглэсний дараа 3 хоногийн турш хүлээх хохирол хагас (бусад хагасалттай давхарна)"},
    "dae-wan-ma": {"en": "WT −10 for 3 days", "ja": "使用後3日間 WT −10", "zh_Hant": "使用後3天內 WT −10", "zh_Hans": "使用后3天内 WT −10", "pt_BR": "WT −10 por 3 dias", "pt_PT": "WT −10 durante 3 dias", "it": "WT −10 per 3 giorni", "es_419": "WT −10 durante 3 días", "mn": "3 хоногийн турш WT −10"},
    "jeok-ro": {"en": "WT −20 while HP is at half or below", "ja": "HPが半分以下のとき WT −20", "zh_Hant": "HP在一半以下時 WT −20", "zh_Hans": "HP在一半以下时 WT −20", "pt_BR": "WT −20 com HP pela metade ou menos", "pt_PT": "WT −20 com HP a metade ou menos", "it": "WT −20 con HP a metà o meno", "es_419": "WT −20 con HP a la mitad o menos", "mn": "HP хагас буюу түүнээс бага үед WT −20"},
    "jeok-to-ma": {"en": "WT −30 for 3 days", "ja": "使用後3日間 WT −30", "zh_Hant": "使用後3天內 WT −30", "zh_Hans": "使用后3天内 WT −30", "pt_BR": "WT −30 por 3 dias", "pt_PT": "WT −30 durante 3 dias", "it": "WT −30 per 3 giorni", "es_419": "WT −30 durante 3 días", "mn": "3 хоногийн турш WT −30"},
}


def build_item(tag: str, source: str, row: list, head: list, max_level: int,
               prompt_at: int, lore_at: int) -> dict | None:
    """엑셀 행 하나 + `ITEM_RULES` → 생성물 한 줄. 규칙에 없는 행은 건너뛴다(장터의 절영)."""
    padded = row + [""] * (len(head) - len(row))
    no, raw_name = padded[0], padded[1]
    prompt, lore = padded[prompt_at], padded[lore_at]
    m = re.match(r"^(.+?)\s*\((.+)\)$", raw_name)
    if not m:
        fail(f"[{tag}] {no}번 이름이 「한글 (漢字)」 꼴이 아니다 — '{raw_name}'")
        return None
    name, hanja = m.group(1).strip(), m.group(2).strip()
    item_id = romanize(name)
    rule = ITEM_RULES.get(item_id)
    if rule is None:
        note(f"[{tag}] '{name}'({item_id})은 ITEM_RULES에 없어 뺐다 (팔지 않는다)")
        return None
    if rule["source"] != source:
        fail(f"[{tag}] '{name}': ITEM_RULES의 source가 {rule['source']}다")
        return None
    if source == "forge":
        group = EQUIP_KIND.get(padded[2])
        if group is None:
            fail(f"[{tag}] '{name}': 종류가 무기·방어구가 아니다 — '{padded[2]}'")
            return None
    else:
        group = MARKET_GROUP.get(padded[2])
        if group is None:
            fail(f"[{tag}] '{name}': 부류가 약·책·말·도구가 아니다 — '{padded[2]}'")
            return None
    kind, level = rule["kind"], rule["level"]
    if not 1 <= level <= max_level:
        fail(f"[{tag}] '{name}': 해금 레벨 {level}이 Lv1~{max_level} 밖이다")
    if rule["gold"] <= 0:
        fail(f"[{tag}] '{name}': 값이 {rule['gold']}이다")
    if kind == "active" and not rule.get("effects"):
        fail(f"[{tag}] '{name}': Active인데 effects가 없다")
    if kind == "passive" and not rule.get("passive"):
        fail(f"[{tag}] '{name}': Passive인데 passive가 없다")
    if kind == "active" and "passive" in rule or kind == "passive" and "effects" in rule:
        fail(f"[{tag}] '{name}': {kind}인데 반대쪽 효과도 적혔다")
    if bad := _CJK_RE.findall(prompt):
        fail(f"[{tag}] '{name}': 이미지 프롬프트에 한글·한자가 섞였다 — {''.join(sorted(set(bad)))}")
    if not lore:
        fail(f"[{tag}] '{name}': 해설이 비어 있다")

    lore_i18n = {lang: v for lang in EQUIP_LORE_LANGS
                 if f"해설_{lang}" in head and (v := str(padded[head.index(f"해설_{lang}")]).strip())}
    if source == "forge":
        short = FORGE_LORE.get(item_id)
        if short is None:
            fail(f"[{tag}] '{name}': FORGE_LORE(짧은 해설)에 없다")
        elif set(short) != {"ko", *EQUIP_LORE_LANGS}:
            fail(f"[{tag}] '{name}': FORGE_LORE의 열 언어가 다 없다 — {sorted(short)}")
        else:
            if lore.strip() == short["ko"]:
                note(f"[{tag}] '{name}': 엑셀 해설이 FORGE_LORE와 같아졌다 — 그 정정은 이제 필요 없다")
            lore = short["ko"]
            lore_i18n = {lang: short[lang] for lang in EQUIP_LORE_LANGS}
    name_i18n = {lang: v for lang in EQUIP_LORE_LANGS
                 if f"이름_{lang}" in head and (v := str(padded[head.index(f"이름_{lang}")]).strip())}
    key = rule.get("i18n")
    text_i18n = (EQUIP_TEXT_I18N.get(key) if isinstance(key, tuple)
                 else MARKET_ITEM_TEXT_I18N.get(key) if key else ITEM_TEXT_I18N.get(item_id))
    if not text_i18n or set(text_i18n) != set(EQUIP_LORE_LANGS):
        fail(f"[{tag}] '{name}': 효과 문장의 아홉 언어가 다 없다 — {sorted(text_i18n or {})}")
    return {
        "id": item_id,
        "no": int(no),
        "order": rule["order"],
        "name": name,
        "hanja": hanja,
        "source": source,
        "group": group,
        "kind": kind,
        "unlockLevel": level,
        "gold": rule["gold"],
        **({"effects": [dict(e) for e in rule["effects"]]} if kind == "active" else {}),
        **({"passive": dict(rule["passive"])} if kind == "passive" else {}),
        "text": rule["text"],
        **({"textI18n": dict(text_i18n)} if text_i18n else {}),
        "imagePrompt": prompt,
        "lore": lore,
        # 비어 있으면 키째로 안 담는다 — 화면이 한국어로 물러나는 길을 막지 않는다
        **({"nameI18n": name_i18n} if name_i18n else {}),
        **({"loreI18n": lore_i18n} if lore_i18n else {}),
    }


def finish_items(tag: str, source: str, out: list[dict], max_level: int) -> list[dict]:
    """번호 · id 겹침 · 레벨마다 셋 · 규칙 표가 다 쓰였는가를 본다."""
    for iid, n in Counter(e["id"] for e in out).items():
        if n > 1:
            fail(f"[{tag}] id 슬러그 충돌 '{iid}' ×{n}")
    for iid, n in Counter(e["no"] for e in out).items():
        if n > 1:
            fail(f"[{tag}] 번호 겹침 {iid} ×{n}")
    for lv in range(1, max_level + 1):
        at = sorted(e["order"] for e in out if e["unlockLevel"] == lv)
        if at != list(range(ITEMS_PER_LEVEL)):
            fail(f"[{tag}] Lv{lv}의 진열 순서가 0..{ITEMS_PER_LEVEL - 1}이 아니다 — {at}")
    got = {e["id"] for e in out}
    if missing := [i for i, r in ITEM_RULES.items() if r["source"] == source and i not in got]:
        fail(f"[{tag}] ITEM_RULES에 있는데 엑셀에 없는 품목 — {', '.join(missing)}")
    counts = Counter(e["kind"] for e in out)
    note(f"[{tag}] {len(out)}종 (Passive {counts['passive']} · Active {counts['active']})")
    return sorted(out, key=lambda e: e["no"])


def extract_market_items(market_max_level: int) -> list[dict]:
    """장터 아이템 표 — 대장간 병기와 같은 길(`build_item`)이다. `ITEM_RULES`에 없는 행(절영)은 건너뛴다."""
    if not MARKET_XLSX.exists():
        note(f"[시장] {MARKET_XLSX.name} 이 없어 시장 상품을 건너뛴다")
        return []
    rows = Workbook(MARKET_XLSX).rows(MARKET_SHEET)
    if not rows or rows[0][:len(MARKET_HEADERS)] != MARKET_HEADERS:
        fail(f"[시장] 「{MARKET_SHEET}」 시트의 머리글이 다르다: {rows[0] if rows else '빈 시트'}")
        return []
    out = [
        build_item("시장", "market", row, rows[0], market_max_level, prompt_at=7, lore_at=8)
        for row in rows[1:] if row and row[0]
    ]
    return finish_items("시장", "market", [e for e in out if e], market_max_level)


# ────────────────────────────────────────────────────────────────
# 로딩 격언 (pptx 74쪽, 2026-10-11) — `docs/격언.xlsx`
# ────────────────────────────────────────────────────────────────
#
# 매칭 대기의 두루마리(`client/src/screens/QuoteScroll.tsx`)가 8초마다 돌려 보인다.
# 기획자가 『정관정요』 독서 노트에서 출전을 찾을 수 있는 문장만 골랐다.
# **출전이 생명인 자리라 문장을 지어내지 않는다** — 빈 출전은 실패다.
#
# 「원문」 열은 번역용 참고(한문)이고 내보내지 않는다. 번역 열은 장비 해설과 같은
# 규약이다 — `본문_{lang}` · `출전_{lang}`, **있으면 읽고 없으면 한국어로 물러난다.**
#
# **길이는 경고만 한다.** 두루마리 종이에는 본문이 **4줄**까지 들어가고 5줄이면 종이
# 밖으로 넘친다(2026-10-11, 실제 칸 규격 + Song Myung으로 렌더해 잼). 줄 수는 글꼴과
# 줄바꿈이 정해서 여기서 정확히 셀 수 없다 — 글자 폭을 어림해(한글·한자·가나 1em,
# 그 밖 0.5em) 측정에서 5줄이 났던 길이(약 46em)보다 조금 아래에서 알린다.
QUOTES_XLSX = ROOT / "docs" / "격언.xlsx"
QUOTES_SHEET = "격언"
QUOTES_HEADERS = ["번호", "본문", "출전", "원문"]
# 본문 한 줄 = 종이 폭 / 7.4cqw ≈ 13.5em, 4줄에서 줄바꿈 손실을 빼면 ≈ 45em
QUOTE_TEXT_EM_MAX = 45
# 출전은 6.2cqw라 한 줄 ≈ 16em — 두 줄까지 본다
QUOTE_SOURCE_EM_MAX = 30
_WIDE_RE = re.compile(r"[ᄀ-ᇿ　-ヿ㄰-㆏㐀-鿿가-힯豈-﫿＀-￯]")


def _em_width(s: str) -> float:
    wide = len(_WIDE_RE.findall(s))
    return wide + (len(s) - wide) * 0.5


def extract_quotes() -> list[dict]:
    if not QUOTES_XLSX.exists():
        note(f"[격언] {QUOTES_XLSX.name} 이 없어 격언을 건너뛴다")
        return []

    rows = Workbook(QUOTES_XLSX).rows(QUOTES_SHEET)
    if not rows or rows[0][:len(QUOTES_HEADERS)] != QUOTES_HEADERS:
        fail(f"[격언] 「{QUOTES_SHEET}」 시트의 머리글이 다르다: {rows[0] if rows else '빈 시트'}")
        return []

    # 번역 열은 **이름으로** 찾는다 (장비 해설과 같은 규약)
    text_at = {lang: rows[0].index(f"본문_{lang}")
               for lang in EQUIP_LORE_LANGS if f"본문_{lang}" in rows[0]}
    source_at = {lang: rows[0].index(f"출전_{lang}")
                 for lang in EQUIP_LORE_LANGS if f"출전_{lang}" in rows[0]}

    out: list[dict] = []
    for row in rows[1:]:
        if not row or not row[0]:
            continue
        padded = row + [""] * (len(rows[0]) - len(row))
        no, text, source = padded[0], padded[1], padded[2]
        text_i18n = {lang: v for lang, at in text_at.items() if (v := str(padded[at]).strip())}
        source_i18n = {lang: v for lang, at in source_at.items() if (v := str(padded[at]).strip())}

        if not text:
            fail(f"[격언] {no}번 본문이 비어 있다")
            continue
        if not source:
            fail(f"[격언] {no}번 「{text}」의 출전이 비어 있다 — 출전 없는 격언은 싣지 않는다")
            continue
        for lang in sorted(set(text_i18n) ^ set(source_i18n)):
            fail(f"[격언] {no}번: {lang} 본문과 출전 중 하나만 있다 — 둘은 함께 번역한다")

        for lang, t in [("ko", text), *text_i18n.items()]:
            if (w := _em_width(t)) > QUOTE_TEXT_EM_MAX:
                note(f"[격언] {no}번 {lang} 본문이 길다(≈{w:.0f}em > {QUOTE_TEXT_EM_MAX}) "
                     f"— 두루마리에서 5줄로 넘칠 수 있다: {t}")
        for lang, s in [("ko", source), *source_i18n.items()]:
            if (w := _em_width(s)) > QUOTE_SOURCE_EM_MAX:
                note(f"[격언] {no}번 {lang} 출전이 길다(≈{w:.0f}em > {QUOTE_SOURCE_EM_MAX}): {s}")

        out.append({
            "no": int(no),
            "text": text,
            "source": source,
            # 비어 있으면 키째로 안 담는다 — 화면이 한국어로 물러나는 길을 막지 않는다
            **({"textI18n": text_i18n} if text_i18n else {}),
            **({"sourceI18n": source_i18n} if source_i18n else {}),
        })

    if [q["no"] for q in out] != list(range(1, len(out) + 1)):
        fail(f"[격언] 번호가 1부터 연속이 아니다 — {[q['no'] for q in out]}")
    langs = Counter(l for q in out for l in q.get("textI18n", {}))
    note(f"[격언] {len(out)}개 · 번역 " + (", ".join(f"{l} {n}" for l, n in sorted(langs.items())) or "없음 (한국어로 물러난다)"))
    return out


# ────────────────────────────────────────────────────────────────
# 컬렉션 — 대자보 [컬렉션 보기] (2026-10-13 기획 확정, `Design/컬렉션_기획.md`)
# ────────────────────────────────────────────────────────────────
#
# 원본은 `docs/컬렉션.xlsx` — 「컬렉션」(한 줄에 컬렉션 하나) · 「칸」(한 줄에 칸 하나) ·
# 「비용표」(단가 · 등급 경계) 세 시트를 읽는다. **엑셀의 수식 칸(달성 조건 · 칸 수 · 비용 ·
# 등급 · 점수)은 읽지 않는다** — 엑셀이 마지막으로 계산해 둔 값이라, 비용표만 고치고 다시
# 계산하지 않은 채 저장하면 낡은 값이 실린다. 여기서 「칸」과 「비용표」로 **다시 잰다.**
#
# 검사가 지키는 규칙(기획자 확정):
#   · 한 컬렉션에 같은 장수 카드는 **1장뿐**이다(3차) — 칸 하나 = 장수 하나 = 카드 1장.
#   · **같은 장수 × 같은 능력치를 받는 컬렉션은 하나뿐이다** — 관우가 다섯 컬렉션에서 효과를
#     받아도 HP · 무력 · AT · 통솔 · 지력으로 갈린다. 겹치면 한 장수만 계속 세진다.
#   · 고유기술 SP · 진영 SP는 **전설 이상**만 단다.
#   · ~~능력치 값의 등급별 상한~~ — 2026-12-10 걷었다(기획자가 +5 · MP+2를 직접 정했다, 아래 손질표).
#   · 칸은 카드 · 병기 · 아이템을 합쳐 **5개까지**(`COLLECTION_MAX_SLOTS`, 2026-10-13) — 두루마리에 한 줄로 선다.
#   · 등급은 **비용 합으로만** 낸다(2026-10-14 기획자 확정). 하루 동안 「등급 지정」 열로 5칸 상한 전의 등급을
#     지켰다가 걷었다 — 비용 34짜리가 천하 500이 되는 어긋남이 생겨서다. 대신 경계를 5칸에 맞췄다(전설 34 · 천하 50).
#
# 그림(`assets/Collections/{타이틀}.jpg`)은 **아직 그리는 중**이라 없으면 알리기만 한다.
COLLECTION_XLSX = ROOT / "docs" / "컬렉션.xlsx"
COLLECTION_ART = ROOT / "assets" / "Collections"
COLLECTION_HEADERS = ["#", "장", "타이틀", "한자", "달성 조건", "설명", "상세 설명", "칸 수", "비용",
                      "등급", "점수", "효과 (읽는 글)", "효과 종류", "대상", "능력치", "값",
                      "함께 참전", "함께 최소", "적진에", "도시 키"]
COLLECTION_MAX_SLOTS = 5
COLLECTION_DISPLAY_HEADERS = ["#", "타이틀", "한글 제목"]
# 「다국어」 시트의 열 이름 앞부분 → 데이터 필드 (`제목_en` → `displayTitleI18n.en`)
COLLECTION_I18N_FIELDS = {"displayTitleI18n": "제목", "descI18n": "설명", "loreI18n": "상세"}
COLLECTION_SLOT_HEADERS = ["컬렉션 #", "칸 #", "종류", "대상", "수"]
COLLECTION_SLOT_KIND = {"카드": "card", "병기": "weapon", "아이템": "item"}
COLLECTION_TIERS = ["일반", "희귀", "영웅", "전설", "천하"]
COLLECTION_TIER_ID = {"일반": "common", "희귀": "rare", "영웅": "epic", "전설": "legend", "천하": "realm"}
COLLECTION_STAT = {"무력": "might", "지력": "intellect", "통솔": "leadership", "HP": "hp", "MP": "mp", "AT": "at"}
COLLECTION_CITY_KEYS = {"grainRate", "grainCap", "forge", "heal", "research", "raidLoot", "raidResp"}
_CIRCLED = "①②③④⑤⑥⑦⑧⑨"
# 그림 파일 이름 끝의 확장자 — 생성 도구가 `.jpg.jpg` · `.jp.jpg`처럼 겹쳐 붙여 내보낸다(2026-10-13 실측)
COLLECTION_ART_EXT = re.compile(r"(\.(jpe?g|jp|png|webp))+$", re.I)


def collection_art_title(filename: str) -> str:
    """그림 파일 이름 → 컬렉션 타이틀. 겹친 확장자를 모두 떼어 낸다 (`build_collections.py`와 같은 규칙)"""
    return COLLECTION_ART_EXT.sub("", unicodedata.normalize("NFC", filename)).strip()


def _split_names(cell: str) -> list[str]:
    return [n.strip() for n in cell.split("·") if n.strip()] if cell else []


# 팔지 않게 된 아이템이 컬렉션 칸에 있으면 바꿔 낄 것 — 엑셀은 읽기 전용이다 (2026-11-28, 절영을 장터에서 뺐다 —
# 레벨마다 셋으로 다시 짜며 말 넷 중 겹치는 하나). 「완성의 밤」(29번)의 말이다. 기획자 확정(2026-11-28).
COLLECTION_ITEM_SUBST: dict[str, str] = {"절영": "대완마"}

# 컬렉션 칸의 비용은 「아이템 해금 레벨 × 단가」인데, 2026-11-28 장터를 레벨마다 셋으로 다시 짜며 해금 레벨이 바뀐 아이템이
# 있다 — 그대로 두면 컬렉션 등급이 조용히 바뀐다(정군산이 전설 → 영웅으로 떨어져 고유기술SP 효과가 막혔다). 컬렉션
# 밸런스는 그 개편의 범위 밖이라 **옛 해금 레벨로 비용을 고정한다.** {엑셀의 이름: 옛 해금 레벨}
COLLECTION_COST_LEVEL: dict[str, int] = {"태평요술": 3, "적로": 3, "우선": 4, "영기": 5, "절영": 4}

# ── 컬렉션 손질 (2026-12-10 기획자) ─────────────────────────────────
# 엑셀은 읽기 전용이고 기획자는 이제 엑셀을 안 본다(2026-11-24) — 구성원 · 효과 손질은 여기 적는다.
# 열쇠는 엑셀의 번호이고 한글 제목이 맞는지 함께 본다(줄이 어긋나면 실패). 칸은 「종류 이름」(종류를 빼면 카드).
#   drop · add — 구성원 빼기 · 더하기 / fx — 효과를 통째로 바꾼다 (읽는 글은 여기서 조립한다)
#   fx 꼴: ("능력치", 대상, 능력치, 값, 조건) · ("고유기술SP", 대상, 조건) · ("진영SP", 값, 조건) · ("참가비", 값, 조건)
#   고유기술SP의 읽는 글은 기술 이름 · 비용을 알아야 해서 효과를 만든 자리에서 조립한다. 등급 하한(전설 이상)도 손질표 줄은 안 본다 —
#   기획자가 영웅(「술이 식기 전에」)에 직접 달았다(2026-12-10)
#   조건: {"with": [...], "min": n, "vs": [...]}
# 값의 등급별 상한(옛 `COLLECTION_STAT_CAP`)은 이 손질로 걷었다 — 기획자가 +5 · MP+2를 직접 정했다.
COLLECTION_REMOVE: dict[int, str] = {30: "쫓지 말라 할 때 쫓아라"}
# 무력 · 지력 · 통솔 +2 → +5 (2026-12-10 기획자) — 효과는 엑셀 그대로 두고 값과 읽는 글의 「+2」만 바꾼다(제목으로 찾는다).
# 엑셀의 그 줄이 이미 +2가 아니면 실패한다 — 원본이 바뀌었으면 이 표를 다시 본다
# 다국어 글 줄이기 (2026-12-10) — 완성한 컬렉션은 종이 바닥에 「등록 완료」 줄이 서서, 가장 긴 글(포르투갈어 「도원결의」 상세)이 19px 넘쳤다.
# 열쇠는 (엑셀 번호, 칸, 언어), 값은 (원문, 고친 글). 원문이 엑셀과 다르면 실패한다 — 번역이 바뀌었으면 이 정정이 아직 필요한지 다시 본다
COLLECTION_I18N_FIXES: dict[tuple[int, str, str], tuple[str, str]] = {
    (1, "loreI18n", "pt_PT"): (
        "No ano em que os Turbantes Amarelos se levantaram, Liu Bei, Guan Yu e Zhang Fei, de Zhuoxian, juraram-se irmãos no pomar de pessegueiros atrás da casa de Zhang Fei. Não tinham nascido no mesmo dia, mas desejavam morrer no mesmo dia — e esse juramento uniu-os para toda a vida.",
        "No ano da revolta dos Turbantes Amarelos, Liu Bei, Guan Yu e Zhang Fei juraram-se irmãos no pomar de pessegueiros atrás da casa de Zhang Fei. Não nasceram no mesmo dia, mas desejavam morrer juntos — juramento que os uniu para sempre.",
    ),
}
COLLECTION_STAT_RAISE: dict[str, int] = {t: 5 for t in (
    "세 영웅, 여포와 싸우다", "조조, 동탁을 노리다", "우물 속의 옥새", "강동의 호랑이 지다", "백마를 꺾은 쇠뇌",
    "술 취한 장비", "홀로 포위를 뚫다", "여포, 백문루에 묶이다", "두 얼굴의 부자", "안은 장소에게, 밖은 주유에게",
    "아들과 명마를 잃은 밤", "천하의 영웅은 그대와 나뿐", "이길 이유 열 가지", "조조의 장자방", "적로, 강을 뛰어넘다",
    "여덟 문의 진법",
)}
COLLECTION_EDITS: dict[int, dict] = {
    3: {"title": "술이 식기 전에", "fx": ("고유기술SP", ["관우"], {"vs": ["화웅"]})},
    5: {"title": "열여덟 제후, 동탁을 치다", "drop": ["동탁"], "add": ["조조", "손견", "공손찬", "원술"],
        "fx": ("능력치", ["원소"], "통솔", 5, {})},
    6: {"title": "불타는 낙양", "add": ["헌제"], "fx": ("능력치", ["동탁"], "HP", 2, {})},
    8: {"title": "진궁, 조조를 떠나다", "fx": ("능력치", ["진궁"], "통솔", 5, {"vs": ["조조"]})},
    9: {"title": "조홍, 말을 내주다", "drop": ["동탁"]},
    11: {"title": "강동의 호랑이 지다", "drop": ["유표"]},
    12: {"title": "흰 말의 기병대", "add": ["엄강"], "fx": ("능력치", ["공손찬"], "통솔", 5, {})},
    14: {"title": "서로를 물어뜯은 두 장수", "drop": ["동탁", "여포"]},
    16: {"title": "땅을 일궈 군량을 쌓다", "fx": ("참가비", 1, {"with": ["한호"]})},
    17: {"title": "세 번 사양한 서주", "drop": ["조조"], "fx": ("능력치", ["유비"], "통솔", 5, {})},
    18: {"title": "술 취한 장비", "drop": ["여포"]},
    19: {"title": "백오십 보의 화살", "drop": ["원술"]},
    21: {"title": "사람 중엔 여포, 말 중엔 적토", "drop": ["병기 방천화극"], "add": ["장료"]},
    27: {"title": "손책과 태사자, 맞붙다", "add": ["병기 두무"], "fx": ("능력치", ["태사자"], "무력", 5, {})},
    32: {"title": "옷 띠 속의 밀서", "fx": ("능력치", ["유비"], "무력", 5, {"with": ["헌제"]})},
    33: {"title": "관우의 세 가지 약속", "drop": ["유비"], "fx": ("능력치", ["장료"], "지력", 5, {})},
    35: {"title": "조조의 장자방", "drop": ["원소"]},
    36: {"title": "듣지 않는 주군", "fx": ("능력치", ["전풍", "저수", "심배", "봉기", "곽도"], "MP", 1, {"with": ["원소"]})},
    37: {"title": "안량과 문추", "fx": ("능력치", ["안량", "문추"], "무력", 5, {"with": ["원소"]})},
    38: {"title": "관도대전", "fx": ("능력치", ["관우"], "무력", 5, {"with": ["조조", "관우"], "vs": ["안량", "문추"]})},
    39: {"title": "군량고를 불태우다", "fx": ("능력치", ["허유"], "지력", 5, {"with": ["조조"]})},
    40: {"title": "다섯 관문, 여섯 장수", "drop": ["병기 청룡언월도"], "add": ["장료", "하후돈"],
         "fx": ("능력치", ["관우"], "통솔", 5, {})},
    41: {"title": "형제, 다시 모이다", "fx": ("능력치", ["주창"], "통솔", 5, {"with": ["관우"]})},
    # 초선차전 — 대장간 제조 시간 −10% → 10분을 1분으로(−90%) (2026-12-13 기획자). 읽는 글은 `collectionText.ts`가 조립하는 꼴
    57: {"title": "풀배로 화살을 빌리다", "fx": ("도시", "forge", 90, "대장간 제조 시간 10분 → 1분", {})},
    42: {"title": "화살을 뽑아 눈을 삼키다", "fx": ("능력치", ["하후돈"], "무력", 5, {})},
    46: {"title": "서서의 어머니", "drop": ["제갈량"]},
    48: {"title": "제갈량의 첫 계책", "fx": ("능력치", ["제갈량"], "MP", 2, {"vs": ["하후돈"]})},
    49: {"title": "형주를 바치다", "drop": ["조조"], "fx": ("능력치", ["채모"], "지력", 5, {})},
    50: {"title": "백만 대군 속의 조운", "drop": ["조조"], "fx": ("능력치", ["조운"], "HP", 5, {"with": ["유선"]})},
    53: {"title": "노숙, 동맹을 맺다", "fx": ("능력치", ["노숙"], "지력", 5, {})},
    54: {"title": "말로 선비들을 꺾다", "fx": ("능력치", ["제갈량"], "통솔", 5, {})},
    55: {"title": "책상을 베다", "fx": ("능력치", ["손권"], "무력", 5, {})},
    56: {"title": "술자리의 가짜 편지", "fx": ("능력치", ["주유"], "통솔", 5, {})},
    60: {"title": "동남풍을 부르다", "drop": ["노숙"], "add": ["조운"]},
    63: {"title": "주유, 화살을 맞다", "fx": ("능력치", ["조인"], "통솔", 5, {"vs": ["주유"]})},
    65: {"title": "예순의 황충", "add": ["아이템 대완마"], "fx": ("능력치", ["황충"], "무력", 5, {"vs": ["관우"]})},
    67: {"title": "조식의 노래", "fx": ("능력치", ["조식"], "지력", 5, {})},
    68: {"title": "수염을 자른 조조", "fx": ("능력치", ["마초"], "통솔", 5, {"with": ["마대"]})},
    69: {"title": "지도 한 장", "drop": ["조조"], "fx": ("능력치", ["장송"], "지력", 5, {"with": ["유비"]})},
    70: {"title": "봉황이 떨어지다", "fx": ("능력치", ["장임"], "무력", 5, {"vs": ["방통"]})},
    72: {"title": "횃불 아래의 승부", "fx": ("능력치", ["마초"], "HP", 2, {"vs": ["장비"]})},
    73: {"title": "난세에 어울리지 않던 주인", "fx": ("능력치", ["유장"], "통솔", 5, {})},
    74: {"title": "칼 한 자루면 충분하다", "fx": ("능력치", ["노숙"], "통솔", 5, {"vs": ["관우"]})},
    75: {"title": "아들을 낳으려면 손권처럼", "fx": ("능력치", ["손권"], "통솔", 5, {})},
    76: {"title": "빈 찬합", "fx": ("능력치", ["순욱"], "통솔", 5, {})},
    77: {"title": "기병 백 명의 야습", "fx": ("능력치", ["감녕"], "통솔", 5, {})},
    79: {"title": "괄목상대", "fx": ("능력치", ["여몽"], "통솔", 5, {})},
    81: {"title": "계륵", "fx": ("능력치", ["양수"], "지력", 5, {})},
    82: {"title": "일곱 군을 삼킨 물", "drop": ["조조"], "add": ["조인", "만총"], "fx": ("능력치", ["관우"], "지력", 5, {})},
    85: {"title": "관우가 붙잡히다", "fx": ("능력치", ["관평", "주창"], "HP", 2, {"with": ["관우"]})},
    86: {"title": "사백 년이 끝나다", "fx": ("능력치", ["조비"], "지력", 5, {})},
    88: {"title": "아버지의 이름으로", "fx": ("능력치", ["관흥", "장포"], "무력", 5, {"with": ["관흥", "장포"]})},
    89: {"title": "감녕을 쓰러뜨린 화살", "fx": ("능력치", ["사마가"], "무력", 5, {"vs": ["감녕"]})},
    91: {"title": "유비가 운명하다", "drop": ["조비"]},
    92: {"title": "서성의 가짜 성벽", "fx": ("능력치", ["서성"], "지력", 5, {})},
    93: {"title": "일곱 번 잡고 일곱 번 놓아주다", "fx": ("능력치", ["축융", "오란"], "통솔", 5, {"with": ["제갈량"]})},
    94: {"title": "출사표", "add": ["조운", "위연", "마속"], "fx": ("능력치", ["조운"], "통솔", 5, {"with": ["제갈량"]})},
    95: {"title": "쌀 다섯 말의 교단", "drop": ["조조"], "add": ["염포", "양앙", "양임"], "fx": ("능력치", ["장로"], "통솔", 5, {})},
    96: {"title": "제갈량, 강유를 만나다", "fx": ("능력치", ["강유"], "통솔", 5, {})},
    97: {"title": "산 위에 진을 치다", "fx": ("능력치", ["왕평"], "지력", 5, {"with": ["마속"]})},
    98: {"title": "거문고를 타는 제갈량", "add": ["사마소"]},
    99: {"title": "스무 날을 버틴 성", "fx": ("능력치", ["학소"], "지력", 5, {})},
    100: {"title": "나무로 만든 소와 말", "fx": ("참가비", 1, {"with": ["제갈량"]})},
    101: {"title": "장합, 화살비에 쓰러지다", "add": ["제갈량", "위연", "마충"], "fx": ("능력치", ["위연"], "통솔", 5, {"vs": ["장합"]})},
    102: {"title": "누가 감히 나를 죽이랴", "drop": ["제갈량"], "fx": ("능력치", ["마대"], "무력", 5, {"vs": ["위연"]})},
    103: {"title": "하늘이 내린 소나기", "fx": ("능력치", ["사마의", "사마사"], "HP", 2, {"vs": ["제갈량"]})},
    104: {"title": "죽은 자가 산 자를 물리치다", "fx": ("진영SP", 2, {"with": ["제갈량"], "vs": ["사마의"]})},
    105: {"title": "늙은 이리가 일어나다", "fx": ("능력치", ["사마의"], "통솔", 5, {"with": ["사마사", "사마소"]})},
    106: {"title": "아홉 번의 북벌", "add": ["비위", "유선"], "fx": ("능력치", ["강유"], "HP", 2, {})},
    107: {"title": "제갈량 이후의 촉", "drop": ["제갈량"], "fx": ("능력치", ["장완"], "지력", 5, {"with": ["비위"]})},
    110: {"title": "강동의 네 도독", "fx": ("진영SP", 1, {"with": ["주유", "노숙", "여몽", "육손"], "min": 2})},
    111: {"title": "조조의 책사들", "fx": ("진영SP", 1, {"with": ["순욱", "순유", "곽가", "가후", "사마의"], "min": 3})},
    112: {"title": "손씨 3대를 지킨 장수들", "fx": ("진영SP", 1, {"with": ["정보", "황개", "한당", "주태", "감녕"], "min": 3})},
    114: {"title": "하후 형제", "fx": ("능력치", ["하후연"], "무력", 5, {"with": ["하후돈"]})},
    115: {"title": "다섯 형제 중의 백미", "fx": ("능력치", ["마량"], "지력", 5, {"with": ["마속"]})},
    116: {"title": "서량을 달린 마씨 일가", "fx": ("능력치", ["마등"], "통솔", 5, {"with": ["마초"]})},
    117: {"title": "두 아들 사이에서", "fx": ("능력치", ["유표"], "통솔", 5, {"with": ["유기", "유종"]})},
}


# ── 엑셀에 없는 컬렉션 (2026-12-17 기획자) ─────────────────────────────
# 장수의 생김새로 만든 「열전」 넷. 번호는 엑셀의 마지막(117) 뒤로 잇는다 — 앞에 끼우면 손질표의 번호가 어긋난다.
# 엑셀 세 시트(「컬렉션」 · 「한글 제목」 · 「다국어」)와 「칸」의 줄을 여기서 만들어 뒤에 붙이므로 **검사는 엑셀 줄과 똑같이 받는다.**
#   title — 타이틀이자 화면 제목(그림 파일 이름 · id의 열쇠) / members — 칸(「종류 이름」, 종류를 빼면 카드)
#   fx — 손질표와 같은 꼴 / i18n — {언어: (제목, 설명, 상세)} / hans — 간체 화면의 한자 제목
COLLECTION_ADD: dict[int, dict] = {
    118: {
        "era": "⑧ 열전", "title": "빛나는 네 사람", "hanja": "光頭四傑", "hans": "光头四杰",
        "members": ["정욱", "양앙", "장위", "채훈"], "fx": ("능력치", ["헌제"], "무력", 50, {}),
        "desc": "밤길에 등불이 필요 없는 네 사람.",
        "lore": "투구를 쓰면 미끄러지고, 벗으면 적이 눈을 뜨지 못한다. 폐하께서 그 빛을 등지고 서시니, 적이 눈을 감은 사이에 한 대 때리실 수 있게 되었다.",
        "i18n": {
            "en": ("Four Shining Heads", "Four men who need no lantern at night.",
                   "Helmets slide right off them; without helmets, the enemy cannot keep his eyes open. With that glow behind him, His Majesty can land a punch while the enemy squints."),
            "ja": ("輝ける四人", "夜道に灯りのいらない四人。",
                   "兜をかぶれば滑り落ち、脱げば敵は目を開けていられない。陛下はその輝きを背に立ち、敵が目をつぶった隙に一発お見舞いできるようになった。"),
            "zh_Hant": ("閃亮四人組", "走夜路不必提燈的四個人。",
                        "戴上頭盔會滑落，摘下頭盔，敵人便睜不開眼。陛下背對那道光芒而立，趁敵人閉眼，終於能揍上一拳。"),
            "zh_Hans": ("闪亮四人组", "走夜路不必提灯的四个人。",
                        "戴上头盔会滑落，摘下头盔，敌人便睁不开眼。陛下背对那道光芒而立，趁敌人闭眼，终于能揍上一拳。"),
            "pt_BR": ("Os Quatro Reluzentes", "Quatro homens que dispensam lanterna à noite.",
                      "De elmo, ele escorrega; sem elmo, o inimigo não consegue abrir os olhos. Com esse brilho às costas, Sua Majestade acerta um soco enquanto o inimigo pisca."),
            "pt_PT": ("Os Quatro Reluzentes", "Quatro homens que dispensam lanterna à noite.",
                      "Com elmo, ele escorrega; sem elmo, o inimigo não consegue abrir os olhos. Com esse brilho atrás de si, Sua Majestade acerta um murro enquanto o inimigo pestaneja."),
            "it": ("I quattro splendenti", "Quattro uomini che di notte non hanno bisogno di lanterna.",
                   "Se mettono l'elmo, scivola via; se lo tolgono, il nemico non riesce a tenere gli occhi aperti. Con quel bagliore alle spalle, Sua Maestà può sferrare un pugno mentre il nemico li strizza."),
            "es_419": ("Los cuatro relucientes", "Cuatro hombres que no necesitan farol de noche.",
                       "Si se ponen el casco, se les resbala; si se lo quitan, el enemigo no puede abrir los ojos. Con ese brillo a la espalda, Su Majestad logra dar un golpe mientras el enemigo parpadea."),
            "mn": ("Гялалзсан дөрвөн толгой", "Шөнийн замд дэнлүү хэрэггүй дөрвөн хүн.",
                   "Дуулга өмсвөл гулсаад унана, тайлбал дайсан нүдээ нээж чадахгүй. Эзэн хаан тэр гэрлийг ардаа авч зогсоод, дайсныг нүдээ анисан хооронд нэг сайн цохидог болжээ."),
        },
    },
    119: {
        "era": "⑧ 열전", "title": "풍성한 다섯 사람", "hanja": "美髮五傑", "hans": "美发五杰",
        "members": ["주유", "문추", "채중", "학맹", "마충"], "fx": ("능력치", ["헌제"], "통솔", 50, {}),
        "desc": "헤어스타일이 시대를 앞서간 다섯 사람.",
        "lore": "시대 유행에 구애받지 않고 본인만의 스타일을 개척해 온 사람들. 폐하도 이들을 본받아 더 민첩하게 움직인다.",
        "i18n": {
            "en": ("Five Magnificent Manes", "Five men whose hairstyles were ahead of their time.",
                   "They ignored the fashions of the age and blazed a trail in style all their own. Following their example, His Majesty now moves with a livelier step."),
            "ja": ("豊かなる五人", "髪型が時代を先取りしていた五人。",
                   "時代の流行にとらわれず、自分だけのスタイルを切り開いてきた者たち。陛下も彼らを見習い、いっそう身軽に動かれる。"),
            "zh_Hant": ("秀髮五人組", "髮型走在時代前面的五個人。",
                        "他們不受潮流拘束，開創了只屬於自己的風格。陛下也以他們為榜樣，行動更加敏捷。"),
            "zh_Hans": ("秀发五人组", "发型走在时代前面的五个人。",
                        "他们不受潮流拘束，开创了只属于自己的风格。陛下也以他们为榜样，行动更加敏捷。"),
            "pt_BR": ("Os Cinco Cabeludos", "Cinco homens com penteados à frente do seu tempo.",
                      "Sem ligar para a moda da época, cada um abriu caminho com um estilo só seu. Seguindo o exemplo deles, Sua Majestade se move com mais agilidade."),
            "pt_PT": ("Os Cinco Cabeludos", "Cinco homens com penteados à frente do seu tempo.",
                      "Sem ligar às modas da época, cada um abriu caminho com um estilo só seu. Seguindo-lhes o exemplo, Sua Majestade move-se com mais agilidade."),
            "it": ("Le cinque chiome", "Cinque uomini dalle acconciature in anticipo sui tempi.",
                   "Incuranti delle mode dell'epoca, si sono creati uno stile tutto loro. Seguendo il loro esempio, Sua Maestà si muove con maggiore agilità."),
            "es_419": ("Los cinco melenudos", "Cinco hombres con peinados adelantados a su época.",
                       "Sin dejarse llevar por la moda, cada uno se abrió camino con un estilo propio. Siguiendo su ejemplo, Su Majestad se mueve con más agilidad."),
            "mn": ("Өтгөн үстэй таван эр", "Үсний засалт нь цагаасаа түрүүлсэн таван хүн.",
                   "Цаг үеийн загварт баригдалгүй, зөвхөн өөрийн гэсэн хэв маягийг бий болгосон хүмүүс. Эзэн хаан ч тэднээс үлгэр авч, улам шаламгай хөдөлдөг болов."),
        },
    },
    120: {
        "era": "⑧ 열전", "title": "범인은 이 안에 있다", "hanja": "犯人就在其中", "hans": "犯人就在其中",
        "members": ["저수", "조하", "고순", "한섬", "유선"], "fx": ("능력치", ["헌제"], "지력", 50, {}),
        "desc": "의문의 사건 현장에 있던 다섯 사람.",
        "lore": "폐하께서 즐겨 보는 추리 만화의 한 장면을 신하들이 그대로 재현 중이다. 폐하의 총명함이 발달한다.",
        "i18n": {
            "en": ("The Culprit Is Among Us", "Five people at the scene of a mysterious case.",
                   "His Majesty's subjects are acting out a scene from his favorite detective comic, down to the last detail. His Majesty's wits grow sharper."),
            "ja": ("犯人はこの中にいる", "謎の事件の現場に居合わせた五人。",
                   "陛下が愛読する推理漫画の一場面を、臣下たちがそのまま再現している最中である。陛下の聡明さに磨きがかかる。"),
            "zh_Hant": ("犯人就在我們之中", "身在神祕案件現場的五個人。",
                        "臣子們正在原樣重現陛下愛看的推理漫畫中的一幕。陛下的頭腦越來越聰明。"),
            "zh_Hans": ("犯人就在我们之中", "身在神秘案件现场的五个人。",
                        "臣子们正在原样重现陛下爱看的推理漫画中的一幕。陛下的头脑越来越聪明。"),
            "pt_BR": ("O Culpado Está Entre Nós", "Cinco pessoas na cena de um caso misterioso.",
                      "Os súditos encenam, tal e qual, uma cena do quadrinho de detetive favorito de Sua Majestade. A perspicácia de Sua Majestade se aguça."),
            "pt_PT": ("O Culpado Está Entre Nós", "Cinco pessoas no local de um caso misterioso.",
                      "Os súbditos encenam, tal e qual, uma cena da banda desenhada policial preferida de Sua Majestade. A perspicácia de Sua Majestade apura-se."),
            "it": ("Il colpevole è tra noi", "Cinque persone sulla scena di un caso misterioso.",
                   "I sudditi stanno ricreando alla lettera una scena del fumetto poliziesco preferito di Sua Maestà. L'ingegno di Sua Maestà si affina."),
            "es_419": ("El culpable está entre nosotros", "Cinco personas en la escena de un caso misterioso.",
                       "Los súbditos recrean, tal cual, una escena de la historieta de detectives favorita de Su Majestad. El ingenio de Su Majestad se agudiza."),
            "mn": ("Гэмтэн энд байна", "Учир битүүлэг хэргийн газарт байсан таван хүн.",
                   "Эзэн хааны дуртай мөрдөгчийн зурагт номын нэг хэсгийг түшмэд нь яг хэвээр нь тоглож байна. Эзэн хааны ухаан улам хурцалдана."),
        },
    },
    121: {
        "era": "⑧ 열전", "title": "선녀들과 나무꾼들", "hanja": "仙女樵夫", "hans": "仙女樵夫",
        "members": ["이명", "축융", "맹숙", "요화", "서황"], "fx": ("참가비", 1, {"with": ["헌제"]}),
        "desc": "그런데 서로 짝이 안 맞다.",
        "lore": "어떻게 하면 모두 사이좋게 잘 지낼 수 있을까. 폐하께서 기지를 발휘한다.",
        "i18n": {
            "en": ("Fairies and Woodcutters", "Only, the numbers don't pair up.",
                   "How can they all get along happily? His Majesty puts his quick wit to work."),
            "ja": ("天女と木こり", "ところが、組み合わせの数が合わない。",
                   "どうすればみんな仲良く暮らせるだろうか。陛下が機転を利かせる。"),
            "zh_Hant": ("仙女們與樵夫們", "可是，人數湊不成對。",
                        "怎樣才能讓大家和睦相處呢？陛下發揮了他的機智。"),
            "zh_Hans": ("仙女们与樵夫们", "可是，人数凑不成对。",
                        "怎样才能让大家和睦相处呢？陛下发挥了他的机智。"),
            "pt_BR": ("Fadas e Lenhadores", "Só que a conta dos pares não fecha.",
                      "Como fazer para que todos convivam em harmonia? Sua Majestade recorre à sua esperteza."),
            "pt_PT": ("Fadas e Lenhadores", "Só que as contas dos pares não batem certo.",
                      "Como fazer para que todos convivam em harmonia? Sua Majestade recorre ao seu engenho."),
            "it": ("Le fate e i taglialegna", "Peccato che le coppie non tornino.",
                   "Come si può far andare tutti d'amore e d'accordo? Sua Maestà ricorre al suo ingegno."),
            "es_419": ("Las hadas y los leñadores", "Pero las parejas no cuadran.",
                       "¿Cómo lograr que todos se lleven bien? Su Majestad recurre a su ingenio."),
            "mn": ("Дагинас ба модчид", "Гэвч хос хосоороо таарахгүй байна.",
                   "Яавал бүгд эвтэй сайхан байж чадах вэ? Эзэн хаан авхаалж самбаагаа гаргана."),
        },
    },
}


def _edit_slot(spec: str) -> tuple[str, str]:
    """「병기 두무」 → (병기, 두무) · 「헌제」 → (카드, 헌제)"""
    kind, _, name = spec.partition(" ")
    return (kind, name) if name else ("카드", spec)


def _edit_cells(fx: tuple) -> dict[str, str]:
    """손질표의 효과 → 엑셀 「컬렉션」 시트의 칸 값 (읽는 글은 화면의 한국어 틀 그대로 조립 — `collectionText.ts`)"""
    kind = fx[0]
    cond = fx[-1]
    w, v, n = "·".join(cond.get("with", [])), "·".join(cond.get("vs", [])), cond.get("min")
    if w and v:
        said = f"{w} 함께 참전, 적진에 {v} 시"
    elif w and n:
        said = f"{w} 중 {n}명 이상 함께 참전 시"
    elif w:
        said = f"{w} 함께 참전 시"
    elif v:
        said = f"적진에 {v} 시"
    else:
        said = ""
    cells = {"효과 종류": kind, "대상": "", "능력치": "", "값": "", "함께 참전": w,
             "함께 최소": str(n) if n else "", "적진에": v, "도시 키": ""}
    if kind == "능력치":
        _k, who, stat, value, _c = fx
        body = f"{'·'.join(who)} {stat}+{value}"
        cells.update({"대상": "·".join(who), "능력치": stat, "값": str(value),
                      "효과 (읽는 글)": f"{said} {body}" if said else body})
    elif kind == "고유기술SP":
        cells.update({"대상": "·".join(fx[1]), "효과 (읽는 글)": f"@{said}"})   # 「@조건」 — 효과를 만든 자리가 마저 조립한다
    elif kind == "진영SP":
        cells.update({"값": str(fx[1]), "효과 (읽는 글)": f"{said} 진영 SP +{fx[1]}로 시작"})
    elif kind == "참가비":
        cells.update({"값": str(fx[1]), "효과 (읽는 글)": f"{said} 출전 군량 −{fx[1]}"})
    elif kind == "도시":
        _k, key, value, text, _c = fx
        cells.update({"도시 키": key, "값": str(value), "효과 (읽는 글)": text})
    else:
        fail(f"[컬렉션] 손질표의 효과 종류 「{kind}」를 모른다")
    return cells



def extract_collections(officers: list[dict], skills: list[dict], equipment: list[dict],
                        market_items: list[dict]) -> list[dict]:
    if not COLLECTION_XLSX.exists():
        note(f"[컬렉션] {COLLECTION_XLSX.name} 이 없어 컬렉션을 건너뛴다")
        return []
    wb = Workbook(COLLECTION_XLSX)
    for sheet in ("컬렉션", "칸", "비용표"):
        if sheet not in wb.sheets:
            fail(f"[컬렉션] 「{sheet}」 시트가 없다")
            return []

    officer_by_name = {o["name"]: o for o in officers}
    skill_by_id = {s["id"]: s for s in skills}
    weapon_by_name = {e["name"]: e for e in equipment}
    item_by_name = {m["name"]: m for m in market_items}

    # ── 비용표 — 단가와 등급 경계는 엑셀의 입력 칸이 정본이다 ──
    unit: dict[str, int] = {}
    tiers: list[tuple[str, int, int]] = []
    in_tiers = False
    for row in wb.rows("비용표")[1:]:
        cells = (row + ["", "", ""])[:3]
        if cells[0] == "등급표":
            in_tiers = True
            continue
        if in_tiers:
            if cells[0] in COLLECTION_TIERS:
                tiers.append((cells[0], int(float(cells[1])), int(float(cells[2]))))
        elif cells[0] in ("카드 단가", "품목 배수"):
            unit[cells[1]] = int(float(cells[2]))
    if [t[0] for t in tiers] != COLLECTION_TIERS:
        fail(f"[컬렉션] 비용표의 등급표가 {COLLECTION_TIERS} 순서가 아니다 — {[t[0] for t in tiers]}")
        return []
    for key in ("S", "A", "B", "C", "D", "E", "병기", "아이템"):
        if key not in unit:
            fail(f"[컬렉션] 비용표에 「{key}」 단가가 없다")
            return []

    def tier_of(cost: int) -> tuple[str, int]:
        name, points = tiers[0][0], tiers[0][2]
        for t_name, floor, t_points in tiers:
            if cost >= floor:
                name, points = t_name, t_points
        return name, points

    # ── 칸 ──
    slot_rows = wb.rows("칸")
    if not slot_rows or slot_rows[0][:len(COLLECTION_SLOT_HEADERS)] != COLLECTION_SLOT_HEADERS:
        fail(f"[컬렉션] 「칸」 시트의 머리글이 다르다: {slot_rows[0] if slot_rows else '빈 시트'}")
        return []
    slots_of: dict[int, list[dict]] = {}
    last_no = 0
    # 손질표(2026-12-10) — 지운 컬렉션 · 뺄 칸을 거르고 더할 칸을 그 컬렉션 끝에 붙인다(번호 순은 다시 세운다)
    slot_body: list[list[str]] = []
    dropped: set[tuple[int, str, str]] = set()
    for row in slot_rows[1:]:
        if not row or not row[0]:
            continue
        r_no = int(float(row[0]))
        if r_no in COLLECTION_REMOVE:
            continue
        drops = {_edit_slot(d) for d in COLLECTION_EDITS.get(r_no, {}).get("drop", [])}
        if (row[2], row[3]) in drops:
            dropped.add((r_no, row[2], row[3]))
            continue
        slot_body.append(row)
    for r_no, e in COLLECTION_EDITS.items():
        for d in e.get("drop", []):
            if (r_no, *_edit_slot(d)) not in dropped:
                fail(f"[컬렉션] 손질표 {r_no}번: 빼려는 칸 「{d}」이 없다")
        for a in e.get("add", []):
            slot_body.append([str(r_no), "", *_edit_slot(a), "1"])
    for a_no, a in COLLECTION_ADD.items():
        for m_spec in a["members"]:
            slot_body.append([str(a_no), "", *_edit_slot(m_spec), "1"])
    slot_body.sort(key=lambda r: int(float(r[0])))
    for row in slot_body:
        no, _k, raw_kind, name, raw_n = (row + [""] * 5)[:5]
        no = int(float(no))
        if no < last_no:
            fail(f"[컬렉션] 「칸」 시트가 컬렉션 번호 순이 아니다 — {last_no} 뒤에 {no} "
                 f"(엑셀의 달성 조건 글이 잘못 모인다)")
        last_no = no
        kind = COLLECTION_SLOT_KIND.get(raw_kind)
        n = int(float(raw_n or 1))
        if kind is None:
            fail(f"[컬렉션] {no}번 칸 「{name}」: 종류가 카드 · 병기 · 아이템이 아니다 — '{raw_kind}'")
            continue
        if kind == "card":
            o = officer_by_name.get(name)
            if o is None:
                fail(f"[컬렉션] {no}번 칸: 장수 「{name}」를 모른다")
                continue
            if n != 1:
                fail(f"[컬렉션] {no}번 칸 「{name}」: 카드가 {n}장이다 — 한 컬렉션에 장수 카드는 1장뿐이다")
            slot = {"kind": "card", "id": o["id"], "cost": unit[o["grade"]]}
        else:
            table = weapon_by_name if kind == "weapon" else item_by_name
            cost_level = COLLECTION_COST_LEVEL.get(name)
            if (sub := COLLECTION_ITEM_SUBST.get(name)) and name not in table:
                note(f"[컬렉션] {no}번 칸: 「{name}」은 팔지 않아 「{sub}」로 바꿨다 (COLLECTION_ITEM_SUBST)")
                name = sub
            it = table.get(name)
            if it is None:
                fail(f"[컬렉션] {no}번 칸: {raw_kind} 「{name}」을 모른다")
                continue
            if n != 1:
                fail(f"[컬렉션] {no}번 칸 「{name}」: 수가 {n}이다 — 칸 하나에 품목 하나다")
            slot = {"kind": kind, "id": it["id"],
                    "cost": (cost_level or it["unlockLevel"]) * unit["병기" if kind == "weapon" else "아이템"]}
        slots_of.setdefault(no, []).append(slot)

    # ── 컬렉션 ──
    rows = wb.rows("컬렉션")
    if not rows or rows[0][:len(COLLECTION_HEADERS)] != COLLECTION_HEADERS:
        fail(f"[컬렉션] 「컬렉션」 시트의 머리글이 다르다: {rows[0] if rows else '빈 시트'}")
        return []
    H = {h: i for i, h in enumerate(COLLECTION_HEADERS)}
    xlsx_last = max(int(float(r[0])) for r in rows[1:] if r and r[0])
    if list(COLLECTION_ADD) != list(range(xlsx_last + 1, xlsx_last + 1 + len(COLLECTION_ADD))):
        fail(f"[컬렉션] 추가표의 번호 {list(COLLECTION_ADD)}가 엑셀의 마지막 {xlsx_last}번 뒤로 이어지지 않는다")
        return []
    for a_no, a in COLLECTION_ADD.items():
        cells = {"#": str(a_no), "장": a["era"], "타이틀": a["title"], "한자": a["hanja"],
                 "설명": a["desc"], "상세 설명": a["lore"], **_edit_cells(a["fx"])}
        rows.append([cells.get(h, "") for h in COLLECTION_HEADERS])

    # ── 한글 제목 — 화면에 거는 제목 (2026-10-14 기획자 지정) ──
    # 「타이틀」(한자어)은 그대로 열쇠다 — id · 그림 파일 이름 · 검색이 그것을 본다. 목록 · 두루마리는 뜻을 푼
    # 이 제목을 건다. 한자 제목이 어렵다는 반응에 따라 시트를 따로 두었고 원래 열은 지우지 않았다.
    display_of: dict[int, tuple[str, str]] = {}
    if "한글 제목" not in wb.sheets:
        fail("[컬렉션] 「한글 제목」 시트가 없다")
    else:
        d_rows = wb.rows("한글 제목")
        if not d_rows or d_rows[0][:len(COLLECTION_DISPLAY_HEADERS)] != COLLECTION_DISPLAY_HEADERS:
            fail(f"[컬렉션] 「한글 제목」 시트의 머리글이 다르다: {d_rows[0] if d_rows else '빈 시트'}")
        for row in d_rows[1:]:
            if not row or not row[0]:
                continue
            d_no, d_title, d_text = (row + ["", "", ""])[:3]
            display_of[int(float(d_no))] = (d_title, d_text.strip())
    for a_no, a in COLLECTION_ADD.items():
        display_of[a_no] = (a["title"], a["title"])

    # ── 다국어 — 제목 · 설명 · 상세 설명의 다른 아홉 언어 (2026-10-14) ──
    # 장비 해설과 같은 방식이다: 열은 **이름으로** 찾고(`제목_en` …), 비어 있어도 실패가 아니다(화면이 한국어로 물러난다).
    # `ko`는 안 담는다 — `displayTitle` · `desc` · `lore`가 그 값이다. 효과 글은 번역하지 않는다(화면이 `effect`에서 조립한다).
    # 간체 화면의 한자 제목만 `한자_zh_Hans` 열로 따로 받는다(桃園結義 → 桃园结义).
    i18n_of: dict[int, dict[str, dict[str, str]]] = {}
    if "다국어" not in wb.sheets:
        note("[컬렉션] 「다국어」 시트가 없다 — 아홉 언어 모두 한국어로 물러난다")
    else:
        l_rows = wb.rows("다국어")
        head = l_rows[0] if l_rows else []
        if head[:2] != ["#", "타이틀"]:
            fail(f"[컬렉션] 「다국어」 시트의 머리글이 「#」 · 「타이틀」로 시작하지 않는다: {head[:2]}")
        cols = {(field, lang): head.index(f"{label}_{lang}")
                for field, label in COLLECTION_I18N_FIELDS.items()
                for lang in EQUIP_LORE_LANGS if f"{label}_{lang}" in head}
        if "한자_zh_Hans" in head:
            cols[("hanjaI18n", "zh_Hans")] = head.index("한자_zh_Hans")
        for row in l_rows[1:]:
            if not row or not row[0]:
                continue
            cells = row + [""] * (len(head) - len(row))
            entry: dict[str, dict[str, str]] = {"_title": {"ko": cells[1]}}
            for (field, lang), at in cols.items():
                if cells[at].strip():
                    entry.setdefault(field, {})[lang] = cells[at].strip()
            i18n_of[int(float(cells[0]))] = entry
        for (no, field, lang), (was, now) in COLLECTION_I18N_FIXES.items():
            got = i18n_of.get(no, {}).get(field, {}).get(lang)
            if got != was:
                fail(f"[컬렉션] 다국어 줄이기: {no}번 {field} {lang}의 원문이 다르다 — 번역이 바뀌었으면 이 정정이 아직 필요한지 본다")
            i18n_of[no][field][lang] = now
    for a_no, a in COLLECTION_ADD.items():
        if sorted(a["i18n"]) != sorted(EQUIP_LORE_LANGS):
            fail(f"[컬렉션] 추가표 {a_no}번: 아홉 언어가 다 있지 않다 — {sorted(a['i18n'])}")
        i18n_of[a_no] = {"_title": {"ko": a["title"]}, "hanjaI18n": {"zh_Hans": a["hans"]}}
        for lang, texts in a["i18n"].items():
            for field, text in zip(COLLECTION_I18N_FIELDS, texts, strict=True):
                i18n_of[a_no].setdefault(field, {})[lang] = text

    def ids_of(cell: str, where: str) -> list[str]:
        out_ids = []
        for n in _split_names(cell):
            o = officer_by_name.get(n)
            if o is None:
                fail(f"[컬렉션] {where}: 장수 「{n}」를 모른다")
            else:
                out_ids.append(o["id"])
        return out_ids

    out: list[dict] = []
    removed_titles: set[str] = set()
    gains: dict[tuple[str, str], list[str]] = {}
    seen_ids: dict[str, str] = {}
    for row in rows[1:]:
        if not row or not row[0]:
            continue
        c = (row + [""] * len(COLLECTION_HEADERS))[:len(COLLECTION_HEADERS)]
        no = int(float(c[H["#"]]))
        title = c[H["타이틀"]]
        where = f"{no}번 「{title}」"
        # 손질표(2026-12-10) — 지운 컬렉션은 건너뛰고(번호는 뒤에서 다시 매긴다), 바뀐 효과는 엑셀 칸 값으로 덮는다
        shown = display_of.get(no, ("", ""))[1]
        if no in COLLECTION_REMOVE:
            if shown != COLLECTION_REMOVE[no]:
                fail(f"[컬렉션] 손질표: 지울 {no}번이 「{COLLECTION_REMOVE[no]}」가 아니라 「{shown}」이다")
            display_of.pop(no, None)
            i18n_of.pop(no, None)
            removed_titles.add(title)
            continue
        if (edit := COLLECTION_EDITS.get(no)) is not None:
            if shown != edit["title"]:
                fail(f"[컬렉션] 손질표: {no}번이 「{edit['title']}」가 아니라 「{shown}」이다")
            if "fx" in edit:
                for col, val in _edit_cells(edit["fx"]).items():
                    c[H[col]] = val
        if (raise_to := COLLECTION_STAT_RAISE.get(shown)) is not None:
            stat, val, said = c[H["능력치"]], str(c[H["값"]]).strip(), c[H["효과 (읽는 글)"]]
            if c[H["효과 종류"]] != "능력치" or stat not in ("무력", "지력", "통솔") or val not in ("2", "2.0") \
                    or said.count(f"{stat}+2") != 1:
                fail(f"[컬렉션] 능력치 올림표: 「{shown}」이 「{stat} +2」가 아니다({c[H['효과 종류']]} · {val} · {said}) — 표를 다시 본다")
            c[H["값"]] = str(raise_to)
            c[H["효과 (읽는 글)"]] = said.replace(f"{stat}+2", f"{stat}+{raise_to}")
        cid = romanize(title)
        if cid in seen_ids:
            fail(f"[컬렉션] {where}: id {cid}가 「{seen_ids[cid]}」와 겹친다")
        seen_ids[cid] = title

        m = re.match(r"^([" + _CIRCLED + r"])\s*(.+?)\s*(?:\((.+)\))?$", c[H["장"]])
        if not m:
            fail(f"[컬렉션] {where}: 장 「{c[H['장']]}」이 「① 이름 (연도)」 꼴이 아니다")
            continue
        era = _CIRCLED.index(m.group(1)) + 1

        # 칸은 카드 → 병기 → 아이템 순으로 — 홀더가 그 순서로 선다. 칸 번호가 등록의 열쇠라
        # **이 순서를 바꾸면 이미 채운 계정의 칸이 어긋난다**(완성된 것은 그대로지만 부분 등록이 밀린다)
        slots = sorted(slots_of.pop(no, []), key=lambda s: ["card", "weapon", "item"].index(s["kind"]))
        if not slots:
            fail(f"[컬렉션] {where}: 칸이 하나도 없다")
            continue
        cards = [s["id"] for s in slots if s["kind"] == "card"]
        if len(cards) != len(set(cards)):
            fail(f"[컬렉션] {where}: 같은 장수 칸이 둘이다")
        if len(slots) > COLLECTION_MAX_SLOTS:
            fail(f"[컬렉션] {where}: 칸이 {len(slots)}개다 — 카드 · 병기 · 아이템을 합쳐 {COLLECTION_MAX_SLOTS}개까지")
        cost = sum(s["cost"] for s in slots)
        tier, points = tier_of(cost)

        for col in ("한자", "설명", "상세 설명", "효과 (읽는 글)"):
            if not c[H[col]]:
                fail(f"[컬렉션] {where}: 「{col}」이 비어 있다")
        d_title, display = display_of.pop(no, ("", ""))
        if d_title != title:
            fail(f"[컬렉션] {where}: 「한글 제목」 시트의 {no}번 타이틀이 「{d_title}」이다 — 두 시트의 줄이 어긋났다")
        if not display:
            fail(f"[컬렉션] {where}: 한글 제목이 비어 있다")
        i18n = i18n_of.pop(no, {})
        if i18n and i18n["_title"]["ko"] != title:
            fail(f"[컬렉션] {where}: 「다국어」 시트의 {no}번 타이틀이 「{i18n['_title']['ko']}」이다 — 두 시트의 줄이 어긋났다")
        i18n.pop("_title", None)

        kind = c[H["효과 종류"]]
        cond: dict = {}
        if c[H["함께 참전"]]:
            cond["with"] = ids_of(c[H["함께 참전"]], where)
        if c[H["함께 최소"]]:
            cond["min"] = int(float(c[H["함께 최소"]]))
        if c[H["적진에"]]:
            cond["vs"] = ids_of(c[H["적진에"]], where)
        value = float(c[H["값"]]) if c[H["값"]] else 0
        value = int(value) if value == int(value) else value

        if kind == "능력치":
            stat = COLLECTION_STAT.get(c[H["능력치"]])
            if stat is None:
                fail(f"[컬렉션] {where}: 능력치 「{c[H['능력치']]}」를 모른다")
                continue
            who = ids_of(c[H["대상"]], where)
            for w in who:
                gains.setdefault((w, stat), []).append(title)
            effect = {"kind": "stat", "who": who, "stat": stat, "value": value, **cond}
        elif kind == "고유기술SP":
            who = ids_of(c[H["대상"]], where)
            skill = next((officer_by_name[n]["uniqueSkill"] for n in _split_names(c[H["대상"]])
                          if n in officer_by_name), None)
            if len(who) != 1 or not skill or skill not in skill_by_id:
                fail(f"[컬렉션] {where}: 고유기술 SP는 고유기술이 있는 장수 한 명에게만 단다")
                continue
            gains.setdefault((who[0], "sp"), []).append(title)
            effect = {"kind": "skillSp", "who": who, "skill": skill, "delta": -1, **cond}
            if c[H["효과 (읽는 글)"]].startswith("@"):
                sk = skill_by_id[skill]
                body = f"{_split_names(c[H['대상']])[0]}의 「{sk['name']}」 SP {sk['spCost']} → {sk['spCost'] - 1}"
                said = c[H["효과 (읽는 글)"]][1:]
                c[H["효과 (읽는 글)"]] = f"{said} {body}" if said else body
        elif kind == "진영SP":
            # 값은 1이 기본이고 손질표가 2를 쓴다(2026-12-10 「죽은 자가 산 자를 물리치다」)
            effect = {"kind": "teamSp", "value": value or 1, **cond}
        elif kind == "참가비":
            # 출전 군량 감면 (2026-12-10) — 조건(`with`)이 제 부대에 서면 참가비에서 뺀다(`meta/roster.ts` `squadGrainCost`)
            if not cond.get("with") or not value:
                fail(f"[컬렉션] {where}: 참가비 효과는 「함께 참전」과 값이 있어야 한다")
            effect = {"kind": "grainFee", "value": value, **cond}
        elif kind == "도시":
            key = c[H["도시 키"]]
            if key not in COLLECTION_CITY_KEYS:
                fail(f"[컬렉션] {where}: 도시 키 「{key}」를 모른다")
                continue
            effect = {"kind": "city", "key": key, "value": value}
        else:
            fail(f"[컬렉션] {where}: 효과 종류 「{kind}」를 모른다")
            continue
        if (effect["kind"] in ("skillSp", "teamSp") and COLLECTION_TIERS.index(tier) < COLLECTION_TIERS.index("전설")
                and "fx" not in (COLLECTION_EDITS.get(no) or {})):
            fail(f"[컬렉션] {where}: {kind} 효과는 전설 이상만 단다 — 지금 {tier}(비용 {cost})")

        out.append({
            "id": cid,
            "no": len(out) + 1,
            "era": era,
            "eraLabel": m.group(2).strip(),
            **({"eraYears": m.group(3).strip()} if m.group(3) else {}),
            "title": title,
            "displayTitle": display,
            "hanja": c[H["한자"]],
            "desc": c[H["설명"]],
            "lore": c[H["상세 설명"]],
            "slots": [{"kind": s["kind"], "id": s["id"]} for s in slots],
            "cost": cost,
            "tier": COLLECTION_TIER_ID[tier],
            "points": points,
            "effect": effect,
            "effectText": c[H["효과 (읽는 글)"]],
            **{field: m for field, m in i18n.items() if m},
        })

    for no in sorted(i18n_of):
        fail(f"[컬렉션] 「다국어」 시트에 {no}번이 있는데 「컬렉션」 시트에는 그 번호가 없다")
    if out:
        filled = {lang: sum(1 for x in out if lang in x.get("displayTitleI18n", {}) and lang in x.get("loreI18n", {}))
                  for lang in EQUIP_LORE_LANGS}
        note("[컬렉션] 번역 " + ", ".join(f"{lang} {n}" for lang, n in filled.items()))
    for no in sorted(display_of):
        fail(f"[컬렉션] 「한글 제목」 시트에 {no}번이 있는데 「컬렉션」 시트에는 그 번호가 없다")
    for no in sorted(slots_of):
        fail(f"[컬렉션] 「칸」 시트에 {no}번 컬렉션의 칸이 있는데 「컬렉션」 시트에는 그 번호가 없다")
    if [x["no"] for x in out] != list(range(1, len(out) + 1)):
        fail("[컬렉션] 번호가 1부터 연속이 아니다")
    if removed_titles:
        note(f"[컬렉션] 손질표로 지운 것 {len(removed_titles)}개 — 뒤 번호가 당겨졌다")
    for (who, stat), titles in sorted(gains.items()):
        if len(titles) > 1:
            fail(f"[컬렉션] {who}의 {stat}을 올리는 컬렉션이 둘 이상이다 — {', '.join(titles)}")
    # 구성원이 같은 컬렉션은 둘일 수 없다 (2026-10-19 기획자 지정) — 순서만 다르고 칸이 같은 컬렉션이 세 쌍
    # (「안량과 문추」↔「관도대전」 · 「책상을 베다」↔「유수구」 · 「천수의 강유」↔「구벌중원」) 있었다. 같은 카드로 둘이 함께 차서
    # 하나는 거저 얻는다. 종류 · 대상 · 수까지 같으면 같은 구성으로 본다(병기 · 아이템 칸도 함께 센다)
    same_members: defaultdict[frozenset, list[str]] = defaultdict(list)
    for x in out:
        same_members[frozenset((s["kind"], s["id"], s.get("count", 1)) for s in x["slots"])].append(f"{x['no']}번 「{x['displayTitle']}」")
    for titles in same_members.values():
        if len(titles) > 1:
            fail(f"[컬렉션] 구성원이 같은 컬렉션이 둘 이상이다 — {' · '.join(titles)}")
    # 약탈률을 깎는 컬렉션을 다 모아도 0% 밑으로는 못 간다 — 넘으면 효과 하나가 조용히 헛것이 된다
    loot_cut = sum(x["effect"]["value"] for x in out if x["effect"].get("key") == "raidLoot")
    if loot_cut > RAID["lootPct"]:
        fail(f"[컬렉션] 약탈률 감소의 합 {loot_cut}%p가 기본 약탈률 {RAID['lootPct']}%를 넘는다")

    if COLLECTION_ART.is_dir():
        art = {collection_art_title(p.name) for p in COLLECTION_ART.iterdir() if p.is_file()}
        missing = [x["title"] for x in out if x["title"] not in art]
        note(f"[컬렉션] 라벨 그림 {len(out) - len(missing)}/{len(out)}장"
             + (f" — 아직 없는 것 {len(missing)}건(그리는 중)" if missing else ""))
        for o in sorted(art - {x["title"] for x in out} - removed_titles):
            fail(f"[컬렉션] 그림 「{o}」에 맞는 컬렉션 타이틀이 없다")
    else:
        note(f"[컬렉션] {COLLECTION_ART} 가 없어 그림 대조를 건너뛴다")

    tally = Counter(x["tier"] for x in out)
    note(f"[컬렉션] {len(out)}개 · " + ", ".join(f"{t} {tally[COLLECTION_TIER_ID[t]]}" for t in COLLECTION_TIERS)
         + f" · 만점 {sum(x['points'] for x in out)}")
    return out


def build_pieces() -> list[dict]:
    out = []
    for name, p in PIECES.items():
        computed = threat_range(p["move"], p["attack"])
        if computed != p["threat"]:
            fail(f"[기물] {name}: 위협 범위 계산 {computed} ≠ 기대 {p['threat']}")
        out.append({
            "type": name,
            "moveMask": [{"x": x, "y": y} for x, y in sorted(set(p["move"]))],
            "moveBlocked": p["blocked"],
            "attackMask": [{"x": x, "y": y} for x, y in sorted(set(p["attack"]))],
            "maxTargets": p["targets"],
            "threatRange": computed,
        })
    return out


# ────────────────────────────────────────────────────────────────
# 시각 효과 (visual effect) — 판 위 장수 뒤에 까는 링
# ────────────────────────────────────────────────────────────────
#
# 「오라」라고 부르지 말 것 ★
# ---------------------------
# 엔진에는 이미 **오라(aura)**가 있다 — `auraIncomingHalf` / `auraOutgoingHalf` 와
# `state.ts`의 `aurasOn()`. 여포·허저의 **반경 효과**를 가리키는 판정 용어다.
# 여기서 다루는 것은 화면에 겹쳐 그리는 **그림**이라 완전히 다른 것이고,
# 기획자와 `visualEffect`로 부르기로 했다 (2026-08-13). 엑셀 시트 이름만
# 「오라매핑」으로 남아 있다.
#
# 다섯 갈래로 접었다 ★ (2026-10-08 기획자 확정)
# ---------------------------------------------
# 예전엔 상태마다 그림이 따로였다(숫자 `1`~`23` + 장수별 예외 + 일회성 알파벳 `A`~`G`).
# 판 위에서 「무슨 뜻인가」보다 「뭔가 많이 붙어 있다」로 읽혀 **뜻의 갈래만** 남겼다.
# 무엇이 걸렸는지는 장수 팝업의 상태 배지가 글로 알려 준다.
#
# | 갈래 | 그림 | 뜻 |
# |---|---|---|
# | 시전 중 | `cast-{등급}` | 고유기술을 시전하고 발동을 기다리는 중 (`unit.casting`) |
# | 고유기술 · 나쁨 | `14` | 고유기술이 건 해로운 효과 (봉인 · 조종 · 삼고초려 표식 · 여포 오라 …) |
# | 책략 · 나쁨 | `2` | 환술 등 책략이 건 해로운 효과 |
# | 고유기술 · 좋음 | `17` | 고유기술이 건 이로운 효과 (제 몸에 건 것 포함) |
# | 책략 · 좋음 | `1` | 지원책 등 책략 · 아이템이 건 이로운 효과 |
#
# 좋고 나쁨은 엔진의 `STATUS_META.kind`, 출처는 엔진이 거는 순간 남기는 `origin`(`'skill'`)이다
# — 같은 상태가 책략과 고유기술 양쪽에서 온다(크리티컬 · 반감 · 지속 피해 · 조종). 표의 **순서가
# 우선순위**다: 여럿이면 이 순서로 3초씩 돌린다(`client/src/battle/visualEffect.ts`).
#
# 일회성(`A`~`G`)은 쓰지 않는다 — 판 위 연출을 다시 보기로 했다(같은 날 기획자). 성지 칸의 링은
# 칸 그림이 이미 말하므로 없앴다. 「세는」 상태(삼고초려 표식 · AT 누적)는 링이 아니라 장수 왼쪽 위
# 고유기술 동그라미에 숫자로 뜬다 — 그림이 아니라 화면 코드의 일이다.
STATUS_FX_RINGS = {
    "skillDebuff": "14",
    "tacticDebuff": "2",
    "skillBuff": "17",
    "tacticBuff": "1",
}

# 시전 중 오라 — **등급별로 그림이 다르다** (기획자 지정 2026-09-07). 원본은 `cast-*-new.jpg`라
# `build_status_fx.py`가 4칸 띠로 굽는다. 고유기술이 없는 C · D는 링이 없다.
STATUS_FX_BY_CASTING = {"S": "cast-S", "A": "cast-A", "B": "cast-B", "E": "cast-E"}


def build_visual_effects(skills: list[dict], tactics: list[dict]) -> dict:
    """
    시각 효과 매핑을 굳혀 `visualEffects.json`으로 내보낸다.

    `instantWt` — 「선공」 · 「함정」 · 「십면매복」처럼 **그 자리에서 WT만 밀고 흔적을 남기지 않는** 것들.
    `modifyWt`에 `turns`가 있으면 `wtModifiers`에 남아 링을 걸 자리가 있지만(병귀신속 · 신속), 없으면
    효과(「다음 차례가 당겨졌다/밀렸다」)가 그 차례가 올 때까지 유효한데 판에 아무 흔적이 없다. 그래서
    화면이 **다음 차례까지** 링을 물고 있는다(2026-08-13 기획자 확정 — 그때는 당기는 것만이었고, 일회성
    `D`를 걷으며 미는 것도 같은 규칙에 넣었다). 키는 엔진 이벤트의 이유(`tactic:{id}` · `skill:{id}`),
    값은 당기면 `buff` · 밀면 `debuff`.

    **여기서 뽑는 이유** — 「선공」에 `turns`가 붙는 날 이 목록에서 저절로 빠진다. 화면에 id를 적어 두면
    그때 조용히 어긋난다.
    """
    def instant(kind: str, items: list[dict]) -> dict[str, str]:
        out = {}
        for item in items:
            for e in item.get("effects") or []:
                if e.get("t") == "modifyWt" and "turns" not in e and e.get("delta", 0) != 0:
                    out[f"{kind}:{item['id']}"] = "buff" if e["delta"] < 0 else "debuff"
        return out

    return {
        "persistent": {
            "rings": STATUS_FX_RINGS,
            "byCasting": STATUS_FX_BY_CASTING,
            "instantWt": {**instant("skill", skills), **instant("tactic", tactics)},
        },
    }


def check_status_fx(vfx: dict) -> None:
    """
    다섯 갈래가 가리키는 그림이 `assets/icons/status/`에 있는가 (없으면 그 갈래만 조용히 안 그려진다).

    예전엔 「아무도 안 쓰는 그림」도 경고했지만, 갈래를 접은 뒤로는 대부분이 안 쓰인다 — 안 쓰는 것은
    세기만 한다. 폴더가 없으면(에셋은 리포에 없다) 초상화 · 연출과 같이 조용히 건너뛴다.
    """
    if not STATUS_FX.is_dir():
        note(f"[시각효과] {STATUS_FX} 를 찾을 수 없어 그림 대조를 건너뛴다")
        return
    have = {unicodedata.normalize("NFC", p.stem) for p in STATUS_FX.iterdir() if p.suffix in (".png", ".jpg")}
    have = {h[: -len("-new")] if h.endswith("-new") else h for h in have}
    used = set(vfx["persistent"]["rings"].values()) | set(vfx["persistent"]["byCasting"].values())
    for missing in sorted(used - have):
        fail(f"[시각효과] '{missing}' 그림이 없다 — 갈래가 가리키는 그림이 빠졌다")
    note(f"[시각효과] 링 {len(used)}종(강화 · 약화 × 책략 · 고유기술 + 시전 등급 {len(vfx['persistent']['byCasting'])}) "
         f"— 폴더의 나머지 {len(have - used)}장은 쓰지 않는다")


def build_tactics() -> list[dict]:
    out = []
    for level, school, name, mp, text in TACTICS:
        effects = TACTIC_EFFECTS.get(name)
        if not effects:
            fail(f"[책략] '{name}'의 Effect DSL이 비어 있다")
        out.append({
            "id": romanize(name),
            "name": name,
            "school": school,
            "level": level,
            "mpCost": mp,
            "text": to_days(text),                # PPT 원문의 "time 200 동안" → "2일 동안"
            "requiresResistCheck": school == "illusion",
            "effects": effects or [],
        })
    for orphan in sorted(set(TACTIC_EFFECTS) - {t[2] for t in TACTICS}):
        fail(f"[책략] TACTIC_EFFECTS의 '{orphan}'에 대응하는 책략이 없다")
    return out


def build_tactic_upgrades(tactics: list[dict], academy_max: int) -> dict:
    """
    태학 개량형 → `tacticUpgrades.json` (위 `ACADEMY_TOPICS`·`TACTIC_UPGRADES`).

    **원본 다국어가 붙은 뒤에** 부른다(`attach_tactic_lore()` 뒤) — 이름은 원본 이름에
    「+」를 붙여 만들고, 설명이 원본과 같은 개량형은 원본 번역을 그대로 잇는다.

    검사 셋:
      · 주제 표가 태학 Lv1~최대 레벨을 **빠짐없이** 덮는가 — 한 레벨이라도 비면 그 레벨
        증축이 아무것도 안 연다(화면에는 「주제가 없다」로만 보인다)
      · 주제 표와 개량 표가 **같은 책략들**인가 — 한쪽에만 있으면 고를 수 없는 개량이나
        정의가 없는 주제가 생긴다
      · 개량형이 원본보다 **나빠지지 않았는가**(MP) — 「+」가 붙었는데 비싸지기만 하면
        기획 의도와 반대다. 증폭+·반감+는 MP가 오르지만 **충전도 두 배**라 예외로 둔다
    """
    by_name = {t["name"]: t for t in tactics}
    topic_levels = sorted(ACADEMY_TOPICS)
    if topic_levels != list(range(1, academy_max + 1)):
        fail(f"[태학] 연구 주제가 Lv1~Lv{academy_max}를 덮지 않는다 — {topic_levels}")
    in_topics = [n for lv in topic_levels for n in ACADEMY_TOPICS[lv]]
    if len(in_topics) != len(set(in_topics)):
        fail(f"[태학] 한 책략이 두 레벨의 주제에 들어 있다 — {in_topics}")
    if set(in_topics) != set(TACTIC_UPGRADES):
        fail(f"[태학] 주제 표와 개량 표가 다르다 — {sorted(set(in_topics) ^ set(TACTIC_UPGRADES))}")

    doubled = {"증폭", "반감"}                       # MP가 오르는 대신 충전이 두 배
    upgrades = []
    topics: dict[str, list[str]] = {}
    for lv in topic_levels:
        topics[str(lv)] = []
        for name in ACADEMY_TOPICS[lv]:
            base = by_name.get(name)
            spec = TACTIC_UPGRADES.get(name)
            if not base or not spec:
                fail(f"[태학] '{name}' 의 원본이나 개량 정의가 없다")
                continue
            mp, text, effects, text_i18n = spec
            if mp > base["mpCost"] and name not in doubled:
                fail(f"[태학] '{name}+' 의 MP({mp})가 원본({base['mpCost']})보다 비싸다")
            text = to_days(text)
            if text_i18n is None and text != base["text"]:
                fail(f"[태학] '{name}+' 의 설명이 원본과 다른데 다국어가 없다 — {text!r}")
            up = {
                "id": f"{base['id']}-plus",
                "name": f"{name}+",
                "school": base["school"],
                "level": base["level"],
                "mpCost": mp,
                "text": text,
                "requiresResistCheck": base["requiresResistCheck"],
                "effects": effects,
                "base": base["id"],
                "academyLevel": lv,
            }
            if base.get("nameI18n"):
                up["nameI18n"] = {k: f"{v}+" for k, v in base["nameI18n"].items()}
            if text_i18n is not None:
                up["textI18n"] = dict(text_i18n)
            elif base.get("textI18n"):
                up["textI18n"] = dict(base["textI18n"])
            upgrades.append(up)
            topics[str(lv)].append(up["id"])
    note(f"[태학] 책략 개량 {len(upgrades)}종 · 태학 Lv1~Lv{academy_max} 주제 "
         + " / ".join(str(len(topics[str(lv)])) for lv in topic_levels))
    return {"researchMinutes": ACADEMY_RESEARCH_MINUTES, "upgrades": upgrades, "topics": topics}


# 엑셀 「도시 건물」 [3]의 태학 줄은 아직 옛 사양이다 — 「훈련 보정 2/4/6/8/10」(무·지·통을
# 올리는 훈련). 2026-09-22에 **책략 개량 연구**로 바뀌어 태학의 값은 「연 주제 수」가 됐다.
# 엑셀은 읽기 전용이라 여기서 덮어쓰고, 엑셀이 「연구 주제」로 갱신되면 아래가 **스스로
# 알린다**(`SKILL_TEXT_FIXES`와 같은 규약).
ACADEMY_EFFECT_OLD_LABEL = "훈련 보정"
ACADEMY_EFFECT = {"key": "researchTopics", "label": "연구 주제", "unit": "개", "absent": 0}
ACADEMY_PURPOSE = "책략 개량 연구"
ACADEMY_BLURB = "책략 개량 연구 가능"


def fix_academy_effect(buildings: dict) -> None:
    academy = next((b for b in buildings["buildings"] if b["id"] == "academy"), None)
    if academy is None:
        fail("[태학] 건물 표에 태학(academy)이 없다")
        return
    effect = academy.get("effect")
    if effect and effect.get("key") == ACADEMY_EFFECT["key"]:
        note("[태학] 엑셀의 태학 효과가 이미 「연구 주제」다 — `fix_academy_effect()`는 이제 필요 없다")
        return
    if not effect or effect.get("label") != ACADEMY_EFFECT_OLD_LABEL:
        fail(f"[태학] 태학 효과가 예상한 옛 값({ACADEMY_EFFECT_OLD_LABEL})도 새 값도 아니다 — {effect}")
        return
    academy["effect"] = {**ACADEMY_EFFECT, "values": list(range(1, academy["maxLevel"] + 1))}
    academy["purpose"] = ACADEMY_PURPOSE
    academy["blurb"] = ACADEMY_BLURB
    note(f"[태학] 엑셀의 「{ACADEMY_EFFECT_OLD_LABEL}」을 「연구 주제 1~{academy['maxLevel']}」로 덮어썼다 "
         "— 엑셀 「도시 건물」 [2]·[3]의 태학 줄을 고치면 이 덮어쓰기가 필요 없어진다")


def extend_vfx_for_upgrades(vfx: dict, upgrades: list[dict]) -> None:
    """개량형은 원본과 **같은 갈래**다 — 「선공+」도 다음 차례까지 링을 문다."""
    instant = vfx["persistent"]["instantWt"]
    for up in upgrades:
        kind = instant.get(f"tactic:{up['base']}")
        if kind:
            instant[f"tactic:{up['id']}"] = kind
    vfx["persistent"]["instantWt"] = dict(sorted(instant.items()))


# ────────────────────────────────────────────────────────────────
# main
# ────────────────────────────────────────────────────────────────

def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")

    if not XLSX.exists():
        print(f"원본을 찾을 수 없다: {XLSX}", file=sys.stderr)
        return 1

    wb = Workbook(XLSX)

    officers = extract_officers(wb)
    by_name = {o["name"]: o for o in officers}
    attach_bios(officers)

    # id 충돌 검사
    id_counts = Counter(o["id"] for o in officers)
    for oid, n in id_counts.items():
        if n > 1:
            fail(f"[id] 슬러그 충돌 '{oid}' ×{n}: "
                 f"{[o['name'] for o in officers if o['id'] == oid]}")

    skills = extract_skills(wb, by_name)
    attach_skill_lore(skills)
    attach_skill_redesigns(skills)
    apply_skill_text_fixes(skills)
    apply_skill_duration_text(skills)
    apply_skill_origin_trims(skills)
    apply_lore_fixes(officers, skills)
    apply_plain_ko(officers, skills)
    attach_life(officers)
    pieces = build_pieces()
    tactics = build_tactics()
    attach_tactic_lore(tactics)
    apply_tactic_text_fixes(tactics)
    growth = extract_growth(wb)
    city, buildings = extract_city(
        wb, len(officers), sum(1 for o in officers if o.get("grade") in ("S", "A")))
    fix_academy_effect(buildings)
    academy = next(b for b in buildings["buildings"] if b["id"] == "academy")
    tactic_upgrades = build_tactic_upgrades(tactics, academy["maxLevel"])
    check_raid(buildings)
    team_scores = extract_team_scores(wb)
    # 대장간의 `maxLevel`을 넘겨 「영원히 안 열리는 상품」을 막는다 — 건물 표가
    # 정본이라 여기서 5를 다시 적지 않는다
    forge = next(b for b in buildings["buildings"] if b["id"] == "forge")
    equipment = extract_equipment(forge["maxLevel"])
    apply_equip_text_fixes(equipment)
    # 시장도 같은 이유로 `maxLevel`을 넘긴다 — 건물 표가 정본이다
    market = next(b for b in buildings["buildings"] if b["id"] == "market")
    market_items = extract_market_items(market["maxLevel"])
    quotes = extract_quotes()
    collections = extract_collections(officers, skills, equipment, market_items)

    # ── 이미지 대조 ──────────────────────────────────────────────
    images = {p.stem for p in CHARS.glob("*.png")} if CHARS.is_dir() else set()
    names = set(by_name)
    if not images:
        note(f"[이미지] {CHARS} 를 찾을 수 없어 대조를 건너뛴다")
    else:
        for missing in sorted(names - images):
            fail(f"[이미지] '{missing}' 의 초상화가 없다")
        for orphan in sorted(images - names):
            fail(f"[이미지] '{orphan}.png' 에 대응하는 장수가 없다")

    check_skill_art(skills, by_name)

    visual_effects = build_visual_effects(skills, tactics)
    check_status_fx(visual_effects)
    extend_vfx_for_upgrades(visual_effects, tactic_upgrades["upgrades"])

    # ── 스킬 보유 대상 검증 ──────────────────────────────────────
    should_have = {o["name"] for o in officers if o["grade"] in SP_COST}
    does_have = {o["name"] for o in officers if o["uniqueSkill"]}
    for n in sorted(should_have - does_have):
        fail(f"[스킬] '{n}' ({by_name[n]['grade']}급) 에 고유기술이 없다")
    for n in sorted(does_have - should_have):
        fail(f"[스킬] '{n}' ({by_name[n]['grade']}급) 은 고유기술을 가질 수 없다")

    # ── 설명문 시간 표기 검증 ────────────────────────────────────
    # 화면에 나가는 설명에 엔진 단위 `time`이 새면 안 된다. 엑셀에 새 스킬이
    # 추가되면서 `to_days()`가 못 잡는 표기가 들어오는 것을 여기서 막는다.
    converted = 0
    for item in [*skills, *tactics, *tactic_upgrades["upgrades"]]:
        leftover = _TIME_RE.search(item["text"]) or "waiting time" in item["text"]
        if leftover:
            fail(f"[설명] '{item['name']}' 의 설명에 엔진 표기가 남아 있다: {item['text']}")
        elif re.search(r"\d+(\.\d+)?일", item["text"]):
            converted += 1
    note(f"[설명] 시간·WT 표기를 일(日) 단위로 변환 — {converted}건 (time 100 = WT 100 = 1일)")

    # ── 출력 ────────────────────────────────────────────────────
    OUT.mkdir(parents=True, exist_ok=True)
    grade_dist = Counter(o["grade"] for o in officers)

    report = {
        "generatedFrom": XLSX.name,
        "counts": {
            "officers": len(officers),
            "uniqueSkills": len(skills),
            "pieces": len(pieces),
            "tactics": len(tactics),
            "tacticUpgrades": len(tactic_upgrades["upgrades"]),
            "cityLevels": len(city),
            "buildings": len(buildings["buildings"]),
            "equipment": len(equipment),
            "quotes": len(quotes),
            "collections": len(collections),
            "portraits": len(images),
        },
        "gradeDistribution": dict(sorted(grade_dist.items())),
        "skillsByTier": dict(sorted(Counter(s["tier"] for s in skills).items())),
        "normalization": {
            "nameFixes": NAME_FIXES,
            "factionFixes": FACTION_FIXES,
        },
        "notes": notes,
        "problems": problems,
        "ok": not problems,
    }

    files = {
        "officers.json": officers,
        "uniqueSkills.json": skills,
        "pieces.json": pieces,
        "tactics.json": tactics,
        "tacticUpgrades.json": tactic_upgrades,
        "visualEffects.json": visual_effects,
        "growth.json": growth,
        "city.json": city,
        "buildings.json": buildings,
        "teamScores.json": team_scores,
        "equipment.json": equipment,
        "marketItems.json": market_items,
        "quotes.json": quotes,
        "collections.json": collections,
        "economy.json": ECONOMY,
        "raid.json": RAID,
        "build-report.json": report,
    }
    for filename, payload in files.items():
        (OUT / filename).write_text(
            json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
        )

    # ── 요약 ────────────────────────────────────────────────────
    print(f"출력 → {OUT}")
    print(f"  장수 {len(officers)}  고유기술 {len(skills)}  기물 {len(pieces)}  "
          f"책략 {len(tactics)}  도시 {len(city)}레벨  건물 {len(buildings['buildings'])}종  "
          f"장비 {len(equipment)}종  시장 {len(market_items)}종")
    print(f"  등급 분포 {dict(sorted(grade_dist.items()))}")
    print(f"  티어별 스킬 {dict(sorted(Counter(s['tier'] for s in skills).items()))}")
    for s in skills:
        if len(s["holders"]) > 1:
            print(f"    [{s['tier']}] {s['name']} ×{len(s['holders'])}")

    if notes:
        print("\n참고:")
        for m in notes:
            print(f"  · {m}")

    if problems:
        print(f"\n검증 실패 {len(problems)}건:", file=sys.stderr)
        for m in problems:
            print(f"  ✗ {m}", file=sys.stderr)
        return 1

    print("\n검증 통과 — 문제 없음")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
