"""안내 총점검판 굽기 — `tools/guide_walk.ts`의 결과(walk/)와 튜토리얼 말풍선 사진(tut/)을 `Design/안내_총점검/`의 HTML 한 장으로.

    python tools/build_guide_board.py <walk 폴더> <tut 폴더>

그림은 shots/(git 밖), 기획자의 판정 · 고친 글 · 메모는 브라우저(localStorage)에만 남고 [피드백 복사]로 꺼낸다.
"""
import html
import json
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'Design' / '안내_총점검'
WALK, TUT = Path(sys.argv[1]), Path(sys.argv[2])
WHO = {'steward': '내관', 'army': '무관', 'school': '학사'}
STATUS = {'new': '새로 넣음', 'edit': '고침', 'keep': '그대로'}

# 튜토리얼 전장에서 고칠 장 — 열쇠 → (제안 글 목록, 까닭). 두 장이 되면 목록이 둘이다
TUT_FIX = {
    'tut.b1.welcome': (['만인의 삼국지에\n오신 것을 환영합니다!'], '게임 이름이 옛 이름(삼국 약식 체스)입니다.'),
    'tut.b2.item2': (['아이템은 장터의 [전투 아이템]에서 살 수 있습니다.'], '기획자가 고친 글입니다.'),
    'tut.b2.done2': (['힘을 합쳐 도적을 물리쳤습니다!\n다음은 고유기술입니다.'], '뒤에 일기토 · 설전이 더 있어 「마지막」이 아닙니다.'),
    'tut.b3.next2': (['다음은 일기토와 설전입니다.\n둘까지 마치시면 [출진 준비]가 열립니다.'], '단추 이름이 바뀌었습니다([출정하기] → [출진 준비]).'),
    'tut.bd.r2b': (['이제 공격권을 쥔 채 이기면\n상대 전의를 내 무력(98)만큼 깎습니다.\n다시 고르십시오!'], '조운의 무력은 98입니다. 84는 지력입니다.'),
    'tut.bd.done2': (['일기토는 한 판에 한 번만 신청합니다.\n받는 쪽이 공격권을 쥐고 시작하니\n내 무력이 앞설 때 신청하십시오.'], '네 줄이라 말풍선을 넘칩니다.'),
    'tut.bt.r1c': (['명분 · 실리 · 대세 중 하나를 고릅니다.\n공격하는 쪽이 같은 논점을 고르면 찌르고, 다르면 공격권이 넘어갑니다.'], '기획자가 고친 글입니다.'),
    'tut.bt.wound': (['설전 효과 동안 책략은 MP 없이 쓰고, 반드시 성공합니다.', '진 도적 두목은 부상을 입어\n지력이 크게 깎였습니다.'], '기획자가 고친 글입니다.'),
    'tut.bt.done2': (['설전은 한 판에 한 번만 신청합니다.\n받는 쪽이 공격권을 쥐고 시작하니\n내 지력이 앞설 때 신청하십시오.'], '네 줄이라 말풍선을 넘칩니다.'),
    'tut.b1.welcome2': (['장수마다 체스 기물 하나의\n움직임을 맡습니다. 조운과 함께\n여섯 기물을 익혀 보시지요.'], '말투'),
    'tut.go.move': (['장수 발밑의 [이동]을 누르고,\n빛나는 칸을 고르십시오.'], '말투'),
    'tut.b1.King.rule': (['King — 8방향으로 한 칸 움직이고, 8방향 한 칸을 공격합니다. 대전에서 내 King이 쓰러지면 그 자리에서 집니다.'], '기획자가 고친 글입니다.'),
    'tut.b1.King.done2': (['잘하셨습니다! 대전에서는 적 King을 쓰러뜨리거나, 적 진영 끝 군량고로 들어가면 이깁니다.'], '기획자가 고친 글입니다.'),
    'tut.b1.Rock.wrong': (['멀리 가는 기물은 칸을 잘못\n고르기 쉽습니다. 일부러 엉뚱한\n칸으로 가 보시지요.'], '말투'),
    'tut.b1.Rock.again': (['이제 제대로 가 보시지요.'], '말투'),
    'tut.b1.Bishop.done': (['좋습니다!\n다음은 Knight입니다.'], '말투'),
    'tut.b1.Knight.done': (['좋습니다!\n다음은 Queen입니다.'], '말투'),
    'tut.b1.Pawn.attack': (['두 칸 앞의 도적을 겨냥하십시오.\n[공격]!'], '말투'),
    'tut.b2.tactic2': (['[책략] → 「증폭」 → 조운을\n고르십시오.'], '말투'),
    'tut.b2.item': (['조운이 다쳤습니다.\n아이템으로 도와주시지요.'], '말투'),
    'tut.b2.item.move': (['탕약은 바로 옆 아군에게만 씁니다. 먼저 조운 옆으로 가십시오.'], '기획자가 고친 글입니다.'),
    'tut.b2.finish': (['마무리입니다.\n칸에 간 뒤 [공격]하십시오.'], '말투'),
    'tut.b3.wait': (['SP가 찰 때까지 [대기]로\n차례를 넘기십시오.'], '말투'),
    'tut.b3.cast': (['「일당백」을 쓰십시오!\n0.3일 뒤 발동합니다.'], '말투'),
    'tut.b3.crit': (['일당백 발동!\n도적을 공격하십시오!'], '말투'),
    'tut.b3.again': (['아직 일당백의 효과가 있습니다.\n다시 공격하십시오!'], '말투'),
    'tut.bd.welcome': (['도적 두목이 조운 바로 위에\n붙어 섰습니다. 일기토로\n승부를 내 보시지요.'], '말투'),
    'tut.bd.go': (['Knight는 상하좌우로 붙은 적에게 일기토를 겁니다.\n[일기토 신청]을 누르십시오.'], '기획자가 고친 글입니다.'),
    'tut.bd.r1c': (['공격권이 없을 때 이기면 공격권을\n빼앗습니다. 카운트가 끝나기 전에\n손 모양을 고르십시오!'], '말투'),
    'tut.bd.r3b': (['한 번 더 이기면 전의가\n0이 됩니다. 고르십시오!'], '말투'),
    'tut.bt.welcome': (['도적 두목이 유엽 바로 위에\n붙어 섰습니다. 말로 꺾어 보시지요.'], '말투'),
    'tut.bt.go': (['[설전 신청]을 누르십시오.'], '말투'),
    'tut.bt.r1d': (['지금 공격권은 받는 쪽인\n도적 두목에게 있습니다.\n논점을 고르십시오!'], '말투'),
    'tut.bt.r2b': (['이제 두목이 기댄 논점을 맞히면\n정신력을 내 지력(85)만큼 깎습니다. 고르십시오!'], '기획자가 고친 글입니다.'),
    'tut.bt.r3b': (['한 번 더 맞히면 정신력이\n0이 됩니다. 고르십시오!'], '말투'),
    'tut.b2.welcome2': ([], '기획자가 고친 글입니다.'),
    'tut.b3.next': ([], '기획자가 고친 글입니다.'),
    'tut.bd.wound': (['잠시 동안 공격은 반드시 크리티컬이 되고, 공격으로 받는 피해는 절반이 됩니다.\n진 도적 두목은 부상을 입어 무력이 크게 깎였습니다.'], '기획자가 고친 글입니다.'),
    'tut.bt.when': (['Bishop 장수는 차례 맨 앞, 이동하기 전에 상하좌우로 붙은 적에게 설전을 겁니다.'], '기획자가 고친 글입니다.'),
    'tut.bt.open': (['이제 [출진 준비]가 열렸습니다.\n건투를 빕니다!'], '단추 이름이 바뀌었습니다.'),
}
BATTLES = [
    ('basic-1', '전장 1', '기본 1 「기물 여섯」', '2-02', ''),
    ('basic-2', '전장 2', '기본 2 「책략과 아이템」', '2-03', ''),
    ('basic-3', '전장 3', '기본 3 「고유기술」', '2-04', ''),
    ('basic-duel', '전장 4', '「일기토」', '2-05', ''),
    ('basic-debate', '전장 5', '「설전」', '2-06', '지금은 학사가 말합니다. 말씀대로 무관으로 바꿉니다(그림은 바꾸기 전).'),
]
DECIDED = [  # 기획자 결정 2026-12-16 — (제목, 정해진 것, 반영한 곳)
    ('전투 아이템', '잠그지 않고 간단히 소개만 합니다. 철조망은 농지를 지은 뒤부터 살 수 있습니다. 확인해 보니 게임이 이미 그렇게 되어 있어 규칙은 고칠 것이 없고, 농지를 지었을 때 알리는 말만 시나리오 4부터 넣습니다.', '1-17 · 1-17b · 1-17c'),
    ('첫 승리 선물', '다섯 판을 마쳤을 때가 아니라, 첫 승리까지 거두어 자재 말고 모든 증축 요건을 채웠을 때 메인 화면에서 건축 자재 5를 드립니다.', '2-07 · 3-26'),
    ('장수 상세를 나가는 길', '지금 화면대로 ✔를 가리킵니다.', '1-05'),
    ('배치 미션', '자리 바꾸기 걸음을 빼고, 장수 하나를 원하는 칸에 세워 보게 합니다.', '3-09 · 3-09b'),
    ('수비 방침의 짝', '기본값은 두고, 수성군에 있는 기물만 한 걸음씩 골라 보게 합니다.', '3-15 ~ 3-20'),
    ('부대 이름', '「공격대」 · 「수성군」으로 통일합니다. 화면 이름 「수비군 설정」도 「수성군 설정」이 됩니다.', '3-02부터'),
    ('무관의 말투', '「~하십시오」로 통일합니다. 권하는 말은 「~하시지요」입니다.', '전장 1 ~ 5'),
    ('시나리오 1의 길', '메인 화면에서는 이끄는 건물만 초록 네온으로 빛나고 다른 건물은 눌리지 않습니다. 그래서 도중에 [도시로]로 나오면 보던 건물이 그대로 빛나고, 다시 들어가면 남은 걸음부터 잇습니다. 튜토리얼 목록(1-25)까지 가면 모두 풀립니다.', '1-02 · 1-11 · 1-18 · 1-23'),
]
# 이 판에서 앞 판과 달라진 묶음 — 거르기 [이번에 바뀜]
CHANGED = {'전장 2', '2-03', '전장 3', '전장 4', '전장 5', '2-06', '2-07', '3-01', '3-25', '3-26'}
e = html.escape


def shot(src: Path) -> str:
    name = src.stem.replace('tut.', '') + '.jpg'
    im = Image.open(src).convert('RGB')
    im.save(OUT / 'shots' / name, quality=80, optimize=True)
    return f'shots/{name}'


def rows(t: str) -> int:
    return max(2, t.count('\n') + 1)


def frame(cid: str, n: int, img: str | None, text: str, now: str | None = None, why: str = '', changed: bool = False) -> str:
    pic = f'<button class="pic" data-zoom="{img}"><img loading="lazy" src="{img}" alt="{cid} {n}번째 장"></button>' if img else '<div class="pic none">앞 장을 둘로 나눈 것이라 그림이 없습니다</div>'
    was = f'<p class="was"><b>지금</b>{e(now)}</p>' if now else ''
    y = f'<p class="why">{e(why)}</p>' if why else ''
    return (f'<li class="fr{" chg" if changed else ""}">{pic}<textarea data-k="{cid}#{n}" data-o="{e(text)}" rows="{rows(text)}" '
            f'aria-label="{cid} {n}번째 말풍선 글">{e(text)}</textarea>{was}{y}</li>')


def mark(cid: str) -> str:
    return ' data-new="1"' if cid in CHANGED else ''


def judge(cid: str) -> str:
    return (f'<div class="judge" data-j="{cid}"><button data-v="ok">좋다</button><button data-v="fix">고칠 것</button>'
            f'<textarea data-m="{cid}" rows="1" placeholder="메모" aria-label="{cid} 메모"></textarea></div>')


def stop_card(s: dict) -> str:
    cid = s['id']
    frames = ''.join(frame(cid, i + 1, shot(WALK / f'{cid}-{i + 1}.jpg'), p['text']) for i, p in enumerate(s['pages']))
    lines = [ln['text'] for n in s['now'] for ln in n['lines']]
    now = (f'<details><summary>지금 나오는 글 {len(lines)}장</summary><ol>' + ''.join(f'<li>{e(x)}</li>' for x in lines) + '</ol></details>') if lines else '<p class="nonow">지금은 여기서 아무 말도 없습니다</p>'
    note = f'<p class="note">{e(s["note"])}</p>' if s.get('note') else ''
    return (f'<article class="card" id="c{cid}" data-s="{s["status"]}"{mark(cid)}><header><span class="id">{cid}</span><h4>{e(s["title"])}</h4>'
            f'<span class="st {s["status"]}">{STATUS[s["status"]]}</span></header>'
            f'<p class="meta"><b>{WHO[s["who"]]}</b> · {e(s["when"])}</p><ul class="strip">{frames}</ul>'
            f'<p class="next">{e(s.get("next") or "")}</p>{now}{note}{judge(cid)}</article>')


def battle_card(b: tuple, pages: list) -> str:
    key, cid, title, _, note = b
    out, n, fixed, gone = [], 0, 0, []
    for p in pages:
        fix = TUT_FIX.get(p['key'])
        img = shot(TUT / p['img'])
        texts = fix[0] if fix else [p['text']]
        if fix and not fix[0]:
            gone.append(p['text'])
            continue
        fixed += bool(fix)
        why = '' if not fix else '말투를 「~하십시오」로 맞춥니다.' if fix[1] == '말투' else fix[1]
        for i, t in enumerate(texts):
            n += 1
            out.append(frame(cid, n, img if i == 0 else None, t, p['text'] if fix and i == 0 else None, why if i == 0 else '', bool(fix)))
    st = 'edit' if fixed or note else 'keep'
    note = ' '.join(filter(None, [note, f'지운 장: 「{"」 · 「".join(gone)}」' if gone else '']))
    more = f'<p class="note">{e(note)}</p>' if note else ''
    return (f'<article class="card" id="c{cid.replace(" ", "")}" data-s="{st}"{mark(cid)}><header><span class="id">{cid}</span><h4>{e(title)}</h4>'
            f'<span class="st {st}">{STATUS[st]}{f" {fixed}장" if fixed else ""}</span></header>'
            f'<p class="meta"><b>무관</b> · 전장에서 차례대로 {n}장. 노란 띠가 고칠 장이고 나머지는 지금 글 그대로입니다.</p>'
            f'<ul class="strip">{"".join(out)}</ul>{more}{judge(cid)}</article>')


def main() -> None:
    (OUT / 'shots').mkdir(parents=True, exist_ok=True)
    for old in (OUT / 'shots').glob('*.jpg'):
        old.unlink()
    walk = json.loads((WALK / 'walk.json').read_text('utf8'))
    tut = json.loads((TUT / 'tut.json').read_text('utf8'))
    used = {p['key'] for ps in tut.values() for p in ps}
    if miss := set(TUT_FIX) - used:
        raise SystemExit(f'전장에 없는 열쇠: {miss}')
    stops = walk['stops']
    before = {b[3]: b for b in BATTLES}
    scenes = [
        ('1', '시나리오 1', '첫 시작', '메인 → 궁궐 → 장터 → 대자보 → 병영. 튜토리얼 목록에서 이끌기를 끝냅니다.'),
        ('2', '시나리오 2', '튜토리얼 다섯 판', '전장마다 무관이 안내하고, 목록으로 돌아올 때마다 마친 판을 정리하고 다음 판을 소개합니다.'),
        ('3-1', '시나리오 3-1', '출진 준비와 첫 출진', '공격대 → 배치 → 수성군 → 배치 → 방침 → 온라인 전투 한 판 → 첫 승리 선물.'),
        ('3-2', '시나리오 3-2', 'S급 장수 튜토리얼', '튜토리얼 목록에 다시 들어왔을 때 한 번 섭니다.'),
    ]
    body, nav, total = [], [], 0
    for sid, name, title, lead in scenes:
        mine = [s for s in stops if s['scene'] == sid]
        body.append(f'<section id="s{sid}"><h2>{name}<small>{title}</small></h2><p class="lead">{lead}</p>')
        links, last = [], None
        for s in mine:
            if s['id'] in before:
                b = before[s['id']]
                body.append(f'<h3>튜토리얼 전장 — {e(b[2])}</h3>' + battle_card(b, tut[b[0]]))
                links.append((b[1].replace(' ', ''), b[1], b[2]))
                last = None
                total += 1
            if s['screen'] != last:
                body.append(f'<h3>{e(s["screen"])}</h3>')
                last = s['screen']
            body.append(stop_card(s))
            links.append((s['id'], s['id'], s['title']))
            total += 1
        body.append('</section>')
        nav.append(f'<details open><summary>{name}</summary>' + ''.join(f'<a href="#c{a}"><i>{b}</i>{e(c)}</a>' for a, b, c in links) + '</details>')
    if miss := CHANGED - {s['id'] for s in stops} - {b[1] for b in BATTLES}:
        raise SystemExit(f'없는 묶음: {miss}')
    dec = ''.join(
        f'<li class="dec" data-d="{i}"><h4>{i}. {e(t)}</h4><p>{e(d)}</p>'
        f'<textarea data-m="정함 {i}" rows="1" placeholder="다르면 적어 주세요" aria-label="정함 {i} 메모"></textarea><small>반영한 곳: {e(ref)}</small></li>'
        for i, (t, d, ref) in enumerate(DECIDED, 1))
    page = (ROOT / 'tools' / 'guide_board.html').read_text('utf8')
    for k, v in {'NAV': ''.join(nav), 'DEC': dec, 'BODY': ''.join(body), 'TOTAL': str(total), 'NDEC': str(len(DECIDED)), 'NCHG': str(len(CHANGED))}.items():
        page = page.replace(f'<!--{k}-->', v)
    (OUT / 'index.html').write_text(page, 'utf8', newline='\n')
    size = sum(f.stat().st_size for f in (OUT / 'shots').iterdir()) / 1e6
    print(f'{OUT / "index.html"} — 묶음 {total} · 그림 {len(list((OUT / "shots").iterdir()))}장 {size:.1f}MB')


main()
