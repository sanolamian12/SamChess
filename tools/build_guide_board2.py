"""안내 총점검판 2 굽기 — 도중에 만나는 일 다섯(게임에 들어간 것) + 놓친 여섯 상황(초안)을 `Design/안내_총점검_2/`의 HTML 한 장으로 (2026-12-17).

    python tools/build_guide_board2.py <guide-optional-ko 폴더> <guide_optional_ux 출력 기록> <guide_draft_walk 폴더>

틀은 시나리오 1 ~ 3의 판(`tools/guide_board.html`)을 그대로 쓴다. 그림은 shots/(git 밖), 판정 · 고친 글 · 메모는 브라우저에만 남는다.
"""
import html
import json
import re
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'Design' / '안내_총점검_2'
OPT, LOG, DRAFT = (Path(a) for a in sys.argv[1:4])
WHO = {'steward': '내관', 'army': '무관'}

# 게임에 들어간 다섯 — (번호, 안내 id, 화면, 제목, 언제, 기획자 원문, 다음, 다르게 넣은 곳)
LIVE = {
    '1': [
        ('1-1', 'main.injury', '메인 화면', '부상의 증상과 낫는 길 셋', '전투에서 다친 장수가 생긴 뒤 처음 메인 화면으로 돌아왔을 때',
         ['메인 화면으로 돌아왔을 때 부상의 증상을 안내', '장터의 아이템으로 치료, 마을을 확장해 병원을 짓고 회복', '장수를 멤버에서 제외하고 전투를 다녀오면 회복'], '뜻대로 한다', '장터의 치료는 [전투 아이템]이 아니라 [도시 물자]의 「요양」이라 그 이름으로 적었습니다.'),
    ],
    '2': [
        ('2-1', 'merc.emperor', '장터 › 용병 시장', '황제가 오셨다', '모집에서 황제가 나오고 결과 화면을 닫았을 때', ['황제가 이 도시에 머물게 됩니다. 메인 화면으로 가시지요.'], '[도시로]를 누른다', ''),
        ('2-2', 'emperor', '메인 화면', '궁궐이 황궁으로', '황제를 모신 뒤 처음 메인 화면에 나왔을 때',
         ['축하드립니다. 궁궐이 황궁으로 바뀌었습니다.', '본래 도시의 레벨은 최대 9까지 올라갈 수 있으나, 황제가 있으면 레벨 10까지 가능합니다.', '황제는 전투도 참전할 수 있습니다. 궁궐로 가시지요.'], '[황궁]을 누른다',
         '숫자를 다르게 넣었습니다. 지금 게임 규칙은 「황제 없이 Lv10, 황제가 계시면 Lv11」입니다. 9와 10으로 바꾸고 싶으시면 글이 아니라 도시 규칙을 고쳐야 하니 말씀해 주세요.'),
        ('2-3', 'palace.emperor', '궁궐', '「황제」 표지', '이어서 궁궐에 들어왔을 때', ['상단 패널에 「황제」가 켜진 것을 안내'], '[장수 일람]을 누른다', ''),
        ('2-4', 'officers.emperor', '궁궐 › 장수 일람', '황제가 있는 쪽으로', '이어서 장수 일람에 들어왔을 때', ['황제가 있는 쪽으로 넘겨 주고, 그 줄을 파란 네온으로 강조', '장수 상세보기를 눌러 보라고 유도'], '황제의 줄을 누른다', '말하는 동안은 파랑, 말이 끝나고 누를 때까지는 초록입니다(시나리오 1 ~ 3과 같은 약속).'),
        ('2-5', 'card.emperor', '궁궐 › 장수 일람 › 장수 상세', '황제의 힘과 고유기술', '황제의 장수 상세를 열었을 때',
         ['황제의 전투력은 지금은 매우 약하지만 컬렉션을 통해 강화할 수 있습니다.', '황제의 고유기술은 SP 를 7 소모합니다. 고유기술을 확인해주세요.'], '뜻대로 한다', '황제의 무력 · 지력 · 통솔을 올리는 컬렉션은 아직 없습니다. 만드시기 전까지는 첫 장이 앞서가는 말이 됩니다.'),
    ],
    '3': [
        ('3-1', 'merc.register', '장터 › 용병 시장', '등록할 수 있게 되었다', '모집으로 등록할 수 있는 컬렉션이 처음 생겼을 때', ['컬렉션을 등록할 수 있게 되었습니다. 메인 화면으로 가시지요.'], '[도시로]를 누른다', ''),
        ('3-2', 'main.register', '메인 화면', '대자보로', '이어서 메인 화면에 나왔을 때', ['대자보 > 컬렉션 화면으로 이동하도록 유도'], '[대자보]를 누른다', '첫 증축으로 이끄는 중이면 이 안내는 그 일이 끝날 때까지 기다립니다. 한 번에 한 곳만 빛나게 하기 위해서입니다.'),
        ('3-3', 'board.collection', '대자보', '컬렉션으로', '이어서 대자보에 들어왔을 때', ['대자보 > 컬렉션 화면으로 이동하도록 유도'], '[컬렉션]을 누른다', ''),
        ('3-4', 'collection.register', '대자보 › 컬렉션', '노랑 · 초록과 좌우 꺾쇠', '이어서 컬렉션에 들어왔을 때',
         ['등록할 수 있는 컬렉션은 노란색, 완성시킬 수 있는 컬렉션은 초록색', '꺾쇠를 누르면 등록할 수 있는 컬렉션과 완성된 컬렉션만 모아볼 수 있다', '등록할 수 있는 컬렉션을 누르도록 유도'], '빛나는 컬렉션을 누른다',
         '꺾쇠를 눌러 나오는 두 갈래는 「진행 중」과 「수집 완료」입니다. 「등록할 수 있는 것만」 모으는 갈래는 게임에 없어 글을 실제 화면에 맞췄습니다.'),
        ('3-5', 'collection.cardRegister', '대자보 › 컬렉션 › 상세', '설명만 한다', '컬렉션 상세를 처음 열었을 때', ['장수 카드는 그 장수의 레벨을 올릴 때도 사용됩니다.', '한번 등록하면 취소할 수 없으니, 효과를 보고 신중히 판단하시기 바랍니다.'], '등록하거나, 그냥 닫는다', ''),
        ('3-6', 'collection.registerEnd', '대자보 › 컬렉션', '마무리', '상세를 닫고 돌아왔을 때 (등록했든 안 했든)',
         ['이상으로 첫 컬렉션 등록을 소개드렸습니다.', '이제부터는 컬렉션 등록을 하실 수 있을 때마다 매번 알려드리지 않습니다.', '컬렉션 등록에 관심 있으실 때 여기를 방문해주시기 바랍니다.'], '뜻대로 한다', ''),
    ],
    '4': [
        ('4-1', 'merc.complete', '장터 › 용병 시장', '완성할 수 있게 되었다', '모집으로 완성할 수 있는 컬렉션이 처음 생겼을 때', ['완성할 수 있는 컬렉션이 있습니다. 메인 화면으로 가시지요.'], '[도시로]를 누른다', ''),
        ('4-2', 'main.complete', '메인 화면', '대자보로', '이어서 메인 화면에 나왔을 때', ['대자보 > 컬렉션 화면으로 이동하도록 유도'], '[대자보]를 누른다', ''),
        ('4-3', 'board.complete', '대자보', '컬렉션으로', '이어서 대자보에 들어왔을 때', ['대자보 > 컬렉션 화면으로 이동하도록 유도'], '[컬렉션]을 누른다', ''),
        ('4-4', 'collection.complete', '대자보 › 컬렉션', '완성할 수 있는 컬렉션', '이어서 컬렉션에 들어왔을 때', ['완성할 수 있는 컬렉션을 누르도록 유도'], '빛나는 컬렉션을 누른다', ''),
        ('4-5', 'collection.cardComplete', '대자보 › 컬렉션 › 상세', '판단은 주공께', '컬렉션 상세를 열었을 때', ['이 컬렉션을 완성할 지는 주공께서 판단해주시기 바랍니다.'], '완성하거나, 그냥 닫는다', '「주공」은 도시가 커지면 장군 · 대장군처럼 그때의 호칭으로 바뀝니다.'),
        ('4-6', 'collection.completeEnd', '대자보 › 컬렉션', '마무리', '상세를 닫고 돌아왔을 때 (완성했든 안 했든)',
         ['이상으로 첫 컬렉션 완성을 소개드렸습니다.', '이제부터는 컬렉션 완성을 하실 수 있을 때마다 매번 알려드리지 않습니다.', '컬렉션을 완성하시면 영구적으로 효과를 누리실 수 있습니다.'], '뜻대로 한다', ''),
    ],
    '5': [
        ('5-1', 'market.bought', '장터 › 전투 아이템', '첫 구매', '전투 아이템을 처음 사고 구매 완료 화면을 닫았을 때', ['처음으로 전투아이템을 구매하셨습니다. 보관함으로 가시지요.'], '[보관함]을 누른다', ''),
        ('5-2', 'storage.item', '장터 › 보관함', '산 아이템 확인', '이어서 보관함에 들어왔을 때', ['구매한 아이템을 확인하고 누르도록 유도'], '아이템을 누른다', ''),
        ('5-3', 'storage.pick', '장터 › 보관함 › 장수 고르기', '장수에게 지급', '장수 고르기가 열렸을 때', ['아이템을 장수에게 지급하는 방법'], '장수를 고르고 [확인]', ''),
        ('5-4', 'storage.given', '장터 › 보관함', '장수 얼굴 표시와 회수', '지급하고 돌아왔을 때', ['아이템 우측 하단에 장수의 마크가 표시되는 것', '지급된 아이템을 해제하는 방법'], '아이템을 다시 눌러 회수한다', ''),
        ('5-5', 'storage.revoked', '장터 › 보관함', '이번에는 장수 쪽에서', '회수하고 돌아왔을 때', ['장수 관점에서 장착하는 법을 알려주기 위해 궁궐로 유도'], '[도시로]를 누른다', ''),
        ('5-6', 'main.items', '메인 화면', '궁궐로', '이어서 메인 화면에 나왔을 때', ['궁궐로 가도록 유도'], '[궁궐] → [장수 일람]을 누른다', ''),
        ('5-7', 'officers.items', '궁궐 › 장수 일람', '장수 고르기', '이어서 장수 일람에 들어왔을 때', ['아무 장수 선택을 유도'], '장수를 누른다', ''),
        ('5-8', 'card.items', '궁궐 › 장수 일람 › 장수 상세', '[아이템] 단추', '장수 상세를 열었을 때', ['「아이템」 버튼을 누르게 유도'], '[아이템]을 누른다', ''),
        ('5-9', 'held.pick', '궁궐 › 장수 상세 › 아이템', '아이템 쥐여 주기', '아이템 고르기가 열렸을 때', ['구매한 아이템을 선택하도록'], '아이템을 고르고 [설정 완료]', ''),
        ('5-10', 'card.itemHeld', '궁궐 › 장수 일람 › 장수 상세', '장착된 것 확인', '아이템을 쥐여 주고 돌아왔을 때', ['패널을 닫았을 때 아이템이 장착된 것이 확인되도록', '다시 아이템 버튼을 눌러 해제하는 법'], '[아이템]을 다시 누른다', ''),
        ('5-11', 'held.revoke', '궁궐 › 장수 상세 › 아이템', '회수', '아이템 고르기를 다시 열었을 때', ['아이템을 해제하는 법'], '[회수] → [닫기]', ''),
        ('5-12', 'items.end', '궁궐 › 장수 일람 › 장수 상세', '아끼지 말고 쓰시라', '회수하고 돌아왔을 때', ['전투에 들고 가면 안 써도 가지고 돌아올 수 없으니, 아끼지 말고 꼭 사용하라고 강조'], '뜻대로 한다', ''),
    ],
}
GROUPS = [
    ('1', '옵셔널 1', '첫 부상', '전투에서 장수가 처음 다쳤을 때. 메인 화면에서 석 장.'),
    ('2', '옵셔널 2', '황제 옹립', '용병 시장 → 메인 → 궁궐 → 장수 일람 → 황제의 장수 상세.'),
    ('3', '옵셔널 3', '첫 컬렉션 등록', '용병 시장 → 메인 → 대자보 → 컬렉션 → 상세 → 마무리.'),
    ('4', '옵셔널 4', '첫 컬렉션 완성', '등록과 같은 길을 짧게.'),
    ('5', '옵셔널 5', '첫 전투 아이템', '보관함에서 지급 · 회수, 이어서 궁궐의 장수 상세에서 한 번 더.'),
    ('6', '초안 6', '첫 패배', '처음 졌을 때 위로하고, 병영에서 이길 방도를 셋 알려 드립니다.'),
    ('7', '초안 7', '군량 부족', '군량이 모자라 출진할 수 없을 때. 기다리면 찬다는 것을 먼저, 사는 법을 나중에.'),
    ('8', '초안 8', '첫 방어 기록', '자리를 비운 사이 처음 공격받았을 때. 빼앗기는 것이 없다는 것부터 안심시킵니다.'),
    ('9', '초안 9', '첫 선전포고', '접속 중에 다른 플레이어가 겨루자고 했을 때. 응전과 거절의 뜻.'),
    ('10', '초안 10', '이미 있는 장수를 또 뽑음', '카드가 쌓인다는 것과 그 쓰임새.'),
    ('11', '초안 11', '궁궐 자리가 다 참', '모집이 막혔을 때 궁궐을 키우는 길로 이끕니다.'),
]
ASK = [  # 정해진 것 — (제목, 정한 것, 관련 묶음)
    ('도시 최대 레벨', '게임 규칙 그대로 10과 11로 둡니다.', '2-2'),
    ('방어 기록 목록', '새로 만들었습니다. 맨 윗줄 우편 왼쪽의 성문 그림을 누르면 열리고, 수성군을 세운 뒤부터 보입니다.', '8-1 · 8-2'),
    ('장수 카드 안내의 범위', '카드의 쓰임새만 말하고, 올리는 법은 시나리오 5에 맡깁니다.', '10-1'),
    ('겹칠 때의 차례', '선전포고 → 첫 부상 → 방어 기록 → 첫 패배 차례로, 한 번에 하나만 합니다. 나머지는 다음에 메인 화면으로 나왔을 때 합니다.', '6-1 · 8-1 · 9-1'),
]


def e(s: str) -> str:
    return html.escape(s, quote=True)


def shot(src: Path, name: str) -> str:
    im = Image.open(src).convert('RGB')
    if im.width > 590:
        im = im.resize((590, round(im.height * 590 / im.width)), Image.LANCZOS)
    im.save(OUT / 'shots' / name, quality=80)
    return f'shots/{name}'


def frame(cid: str, n: int, img: str, text: str) -> str:
    rows = max(2, text.count('\n') + 1)
    return (f'<li class="fr"><button class="pic" data-zoom="{img}"><img loading="lazy" src="{img}" alt="{cid} {n}번째 장"></button>'
            f'<textarea data-k="{cid}#{n}" data-o="{e(text)}" rows="{rows}" aria-label="{cid} {n}번째 말풍선 글">{e(text)}</textarea></li>')


def card(cid: str, title: str, who: str, when: str, frames: list, nxt: str, orig: list, note: str, live: bool) -> str:
    was = f'<details open><summary>주신 원문</summary><ol>{"".join(f"<li>{e(x)}</li>" for x in orig)}</ol></details>' if orig else ''
    st = ('keep', '게임에 넣음') if live else ('new', '초안')
    return (f'<article class="card" id="c{cid}" data-s="{st[0]}"><header><span class="id">{cid}</span><h4>{e(title)}</h4><span class="st {st[0]}">{st[1]}</span></header>'
            f'<p class="meta"><b>{WHO[who]}</b> · {e(when)}</p><ul class="strip">{"".join(frames)}</ul><p class="next">{e(nxt)}</p>{was}'
            + (f'<p class="note">{e(note)}</p>' if note else '')
            + f'<div class="judge" data-j="{cid}"><button data-v="ok">좋다</button><button data-v="fix">고칠 것</button>'
              f'<textarea data-m="{cid}" rows="1" placeholder="메모" aria-label="{cid} 메모"></textarea></div></article>')


def main() -> None:
    (OUT / 'shots').mkdir(parents=True, exist_ok=True)
    for old in (OUT / 'shots').glob('*.jpg'):
        old.unlink()
    said: dict[str, dict[int, str]] = {}
    for m in re.finditer(r'「(\S+) (\d+)/\d+」 (.*?)(?: → \S+)?$', LOG.read_text('utf8'), re.M):
        said.setdefault(m[1], {})[int(m[2])] = m[3].replace(' / ', '\n')
    pics = {}
    for f in sorted(OPT.glob('*.jpg'), key=lambda f: f.stat().st_mtime):
        pics[f.stem.split('-', 1)[1]] = f  # 같은 장면이 여러 번이면 마지막에 찍은 것
    drafts = json.loads((DRAFT / 'walk.json').read_text('utf8'))['stops']
    shown = {x[1] for xs in LIVE.values() for x in xs}
    if miss := set(said) ^ shown:
        raise SystemExit(f'판과 걷기가 다르다: {miss}')
    body, nav, total = [], [], 0
    for sid, name, title, lead in GROUPS:
        body.append(f'<section id="s{sid}"><h2>{name}<small>{title}</small></h2><p class="lead">{lead}</p>')
        links, last = [], None
        rows = ([(c, sc, t, 'steward', w, [(said[g][i], pics[f'{g}.{i}']) for i in sorted(said[g])], nx, o, nt, True) for c, g, sc, t, w, o, nx, nt in LIVE[sid]]
                if sid in LIVE else
                [(s['id'], s['screen'], s['title'], s['who'], s['when'], [(p['text'], DRAFT / p['img']) for p in s['pages']], s['next'], [], s.get('note', ''), False) for s in drafts if s['scene'] == sid])
        for c, sc, t, who, w, pages, nx, o, nt, live in rows:
            if sc != last:
                body.append(f'<h3>{e(sc)}</h3>')
                last = sc
            frames = [frame(c, i, shot(p, f'{c}-{i}.jpg'), tx) for i, (tx, p) in enumerate(pages, 1)]
            body.append(card(c, t, who, w, frames, nx, o, nt, live))
            links.append(f'<a href="#c{c}"><i>{c}</i>{e(t)}</a>')
            total += 1
        body.append('</section>')
        nav.append(f'<details open><summary>{name} · {title}</summary>{"".join(links)}</details>')
    ask = ''.join(f'<li class="dec" data-d="{i}"><h4>{i}. {e(t)}</h4><p>{e(d)}</p><textarea data-m="정함 {i}" rows="1" placeholder="다르게 하려면 적어 주세요" aria-label="정한 것 {i} 메모"></textarea>'
                  f'<small>관련: {e(r)}</small></li>' for i, (t, d, r) in enumerate(ASK, 1))
    page = (ROOT / 'tools' / 'guide_board.html').read_text('utf8')

    def swap(pat: str, new: str) -> None:
        nonlocal page
        page, k = re.subn(pat, lambda _: new, page, flags=re.S)
        if k != 1:
            raise SystemExit(f'틀이 바뀌었다({k}): {pat}')
    swap(r'<title>.*?</title>', '<title>안내 총점검 2 — 도중에 만나는 일</title>')
    swap(r'<h1>.*?</h2>(?=<ul class="decs">)', '<h1>안내 총점검 2 — 도중에 만나는 일</h1>'
         '<p class="lead"><b>옵셔널 1 ~ 5</b>는 주신 시나리오가 게임에 들어간 모습입니다. 사진은 실제 게임 화면이고, 묶음마다 주신 원문과 다르게 넣은 곳을 함께 적었습니다.</p>'
         '<p class="lead"><b>초안 6 ~ 11</b>은 놓치신 여섯 상황의 제안입니다. 실제 화면에 말풍선만 얹은 것이고 게임에는 아직 넣지 않았습니다(8번의 방어 기록 화면만 넣었습니다).</p>'
         '<p class="lead">그림 아래 글은 바로 고쳐 쓰실 수 있고, 글을 모두 지우면 그 장을 빼라는 뜻이 됩니다. 다 보신 뒤 위의 [피드백 복사]를 눌러 대화창에 붙여 주세요.</p>'
         '<h2>정해진 것<small>주신 답 그대로</small></h2>')
    swap(r'<button data-f="new">.*?(?=<button data-f="todo">)', '<button data-f="keep">게임에 넣음</button><button data-f="new">초안</button>')
    swap(r"samchess-guide-board-1", 'samchess-guide-board-2')
    swap(r'// 이미 반영한 고침.*?(?=let filter=)', '')
    swap(r"\[안내 총점검 피드백\]", '[안내 총점검 2 피드백]')
    for k, v in {'NAV': ''.join(nav), 'DEC': ask, 'BODY': ''.join(body), 'TOTAL': str(total), 'NDEC': str(len(ASK))}.items():
        page = page.replace(f'<!--{k}-->', v)
    if '<!--' in page:
        raise SystemExit('채우지 않은 자리가 남았다')
    (OUT / 'index.html').write_text(page, 'utf8', newline='\n')
    n = len(list((OUT / 'shots').iterdir()))
    print(f'묶음 {total} · 그림 {n}장')


main()
