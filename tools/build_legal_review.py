"""홈페이지 법적 초안을 여러 AI에게 검토받을 물음 글 — Design/법률검토_물음글.html

글은 초안 빌드(packages/site에서 SITE_DRAFT=1 npx astro build)가 만든 쪽에서 그대로 읽는다. 초안을 고치면 빌드하고 다시 돌린다.
운영자 이름과 ABN은 넣지 않는다 — SITE_SELLER 없이 만든 초안이어야 한다.
"""
import html, re, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / 'packages/site/dist'
PAGES = ['pricing', 'refund', 'terms', 'privacy', 'contact', 'odds']

def text(lang, page):
    f = DIST / lang / page / 'index.html'
    if not f.exists(): sys.exit(f'{f}가 없다 — SITE_DRAFT=1로 먼저 만든다')
    s = re.search(r'<main[^>]*>(.*?)</main>', f.read_text(encoding='utf8'), re.S).group(1)
    s = re.sub(r'<(script|style|svg)\b.*?</\1>', '', s, flags=re.S)
    if page == 'odds': s = re.sub(r'<h3.*', '', s, flags=re.S)  # 장수 126명의 이름은 뺀다
    s = re.sub(r'<h1[^>]*>', '\n# ', s); s = re.sub(r'<h[23][^>]*>', '\n\n## ', s); s = re.sub(r'<li[^>]*>', '\n- ', s)
    s = re.sub(r'</t[dh]>', ' | ', s); s = re.sub(r'<(p|tr|div|section|article|br)\b[^>]*>', '\n', s)
    s = html.unescape(re.sub(r'<[^>]+>', '', s))
    s = re.sub(r'[ \t]+', ' ', s); s = re.sub(r' ?\n ?', '\n', s)
    s = re.sub(r'(?<=\S)US\$', ': US$', s); s = re.sub(r'\n## [^\n]*\s*$', '', s)  # 값 앞을 띄우고, 명단을 뺀 빈 제목을 지운다
    return re.sub(r'\n{3,}', '\n\n', s).strip()

ASK = '''당신은 온라인 게임의 약관과 소비자 보호, 개인정보 법을 살피는 검토자입니다. 아래 게임의 홈페이지에 올릴 글 초안을 비판적으로 검토해 주십시오. 칭찬이나 요약은 필요 없습니다. 같은 글을 다른 AI들에게도 보내고, 답을 견주어 고칩니다.

[게임과 사업]
- 삼국지 장수로 싸우는 Windows PC용 온라인 전략 게임. 무료로 시작하고 게임 안에서 유료 상품을 판다.
- 운영자는 호주의 개인사업자(sole trader, ABN 있음) 한 명. 한국에는 사업체가 없다.
- 아직 출시 전. 2027년 상반기에 호주와 한국부터 열고, 그 뒤 다른 나라로 넓힌다.
- 게임은 우리 홈페이지에서 내려받는다. Steam이나 앱 스토어를 쓰지 않는다.
- 결제는 Stripe. Stripe가 판매자가 되어 세금과 결제 분쟁을 맡는 Managed Payments를 쓰고 싶지만, 우리 상품을 받아 주는지는 묻는 중이다.
- 만 16세부터. 가입할 때 스스로 확인한다(신분증 확인은 없다).
- 금화를 내고 장수 카드를 무작위 차례로 뽑는다. 모든 계정이 똑같은 카드 묶음을 받고 차례만 다르며, 끝까지 뽑으면 누구나 같은 카드를 갖는다.
- 금화는 현금으로 바꾸거나 다른 이용자에게 넘길 수 없다.
- 서버와 데이터는 일본 도쿄에 둘 예정이다.

[구매할 때와 가입할 때 받는 동의]
- 구매: 환불 글의 「살 때 동의하는 것」에 있는 글. 확인란은 비어 있고 이용자가 직접 누른다. 그 옆에 「성년이 아니라면 보호자의 동의를 받아야 합니다」라고 적는다.
- 가입(ko): 「만 16세 이상이며 이용약관에 동의하고 개인정보 처리방침을 확인했습니다.」
- 가입(en): "I am at least 16 years old, I agree to the Terms of Service, and I have read the Privacy Policy."

[꼭 답해 주실 물음]
1. 호주: 소비자법의 불공정 약관 규정에 걸릴 조항이 있는가. 특히 금화가 0 아래로 내려가는 것, 두 번째 지불 거절 뒤 결제를 막는 것, 계정 정지, 약관 변경, 종료 조항.
2. 호주: 직접 내려받게 하는 PC 게임도 등급 분류를 받아야 하는가. 이 모집 방식이 「확률로 얻는 유료 상품」에 드는가.
3. 한국: 전자상거래법의 청약철회에 이 환불 규정과 구매 동의 글이 맞는가. 통신판매업 신고와 사업자 정보 표시(주소, 전화번호)가 해외 개인사업자에게도 필요한가.
4. 한국: 게임산업법의 등급 분류, 확률 표시, 국내대리인이 필요한가. 뽑을수록 확률이 바뀌는 방식을 지금처럼 적으면 되는가. 등급 분류 없이 한국에서 열 수 있는가.
5. 한국: 미성년자의 결제 취소를 지금 글이 바르게 다루는가. 만 16세와 17, 18세에게 보호자 동의를 어떻게 받아야 하는가.
6. 개인정보: 호주 개인정보법과 한국 개인정보보호법(국외 이전 고지, 국내대리인, 동의 받는 방식)에 모자란 것은 무엇인가. 운영자가 작은 사업자인 것이 달라지게 하는가.
7. 구매 동의 글이 사실을 바르게 말하는가. 14일 환불 약속과 부딪혀 이용자를 헷갈리게 하지 않는가.
8. 공개하거나 출시하기 전에 반드시 사람 변호사에게 물어야 할 것은 무엇인가. 급한 차례로 다섯까지.
9. 나중에 유럽연합, 영국, 미국, 일본을 열 때 크게 바꿔야 할 것은 무엇인가. 짧게.

[답하는 법]
- 한국어로 쓴다. 지금 시행 중인 법과 당국의 글을 찾아보고 주소(URL)를 단다. 찾아보지 못했으면 「기억에 기댄 답」이라고 적는다.
- 법 이름이나 조항을 지어내지 않는다. 모르면 모른다고 적는다.
- 먼저 찾은 문제를 심각한 차례로 적는다. 하나마다 아래를 채운다.
  · 문장: 문제가 되는 초안의 문장 그대로
  · 까닭: 왜 문제인가, 어느 나라의 어느 법인가
  · 출처: 주소
  · 심각도: 공개 전에 꼭 / 출시 전에 꼭 / 나중에
  · 고칠 글: 영어와 한국어
  · 확신: 높음 / 중간 / 낮음
- 그다음 위의 물음 아홉에 번호대로 짧게 답한다.
- 문제없는 조항은 적지 않는다. 억지로 문제를 만들지 않는다.
- 영어 글이 기준이고 한국어는 번역이다. 두 글의 뜻이 다르면 그것도 문제로 적는다.

아래가 초안 전체다. 운영자 이름과 ABN 자리는 비워 두었다.
'''
LINKS = [('ChatGPT', 'https://chatgpt.com/'), ('Gemini', 'https://gemini.google.com/'), ('Grok', 'https://grok.com/'), ('Perplexity', 'https://www.perplexity.ai/'), ('Manus', 'https://manus.im/')]

body = ASK
for lang, name in (('en', '영어(기준)'), ('ko', '한국어')):
    for p in PAGES: body += f'\n\n======== {name} · {p} ========\n{text(lang, p)}'
if 'ABN' in body and not re.search(r'\[[^\]]*ABN[^\]]*\]', body): sys.exit('운영자 이름이 들어간 빌드다 — SITE_SELLER 없이 다시 만든다')

out = ROOT / 'Design/법률검토_물음글.html'
out.write_text(f'''<!DOCTYPE html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>법률 검토 — 여러 AI에게 보낼 글</title>
<style>
body{{margin:0;font:16px/1.65 "Malgun Gothic",system-ui,sans-serif;color:#2a1a10;background:#faf6ec;word-break:keep-all}}
main{{max-width:820px;margin:0 auto;padding:2rem 1.2rem 7rem}}h1{{font-size:1.7rem;margin:0 0 .4rem}}li{{margin:.4rem 0}}a{{color:#8f1f17}}
.ai a{{display:inline-block;margin:.2rem .5rem .2rem 0;padding:.4rem .9rem;background:#fff;border:1px solid #ddcfae;border-radius:6px}}
textarea{{width:100%;height:60vh;box-sizing:border-box;padding:.8rem;font:14px/1.55 inherit;border:1px solid #ddcfae;border-radius:6px;background:#fff}}
#bar{{position:fixed;inset:auto 0 0;text-align:center;padding:.8rem;background:#21101f}}button{{padding:.65rem 1.5rem;font:inherit;font-weight:700;color:#fff;background:#b3261c;border:0;border-radius:6px;cursor:pointer}}
</style></head><body><main>
<h1>여러 AI에게 보낼 검토 글</h1>
<ol>
<li>아래 [물음 글 복사]를 누릅니다.</li>
<li>다섯 곳에서 각각 <b>새 대화</b>를 열고 붙여 넣어 보냅니다. 웹 검색이나 깊은 조사(Deep Research)를 켤 수 있으면 켜 주세요.</li>
<li>받은 답은 고치지 말고, 어느 AI의 답인지 첫 줄에 적어 홈페이지 세션에 하나씩 붙여 주세요.</li>
</ol>
<p class="ai">{''.join(f'<a href="{u}" target="_blank" rel="noopener">{n}</a>' for n, u in LINKS)}</p>
<p>이름, ABN, 개인 메일은 들어 있지 않습니다. 답에도 붙이지 않으셔도 됩니다. 여러 AI의 답을 모아도 변호사의 검토를 대신하지는 못합니다.</p>
<textarea readonly aria-label="물음 글">{html.escape(body)}</textarea>
</main><div id="bar"><button type="button">물음 글 복사</button></div>
<script>
const a=document.querySelector('textarea'),b=document.querySelector('button');
b.onclick=async()=>{{try{{await navigator.clipboard.writeText(a.value)}}catch{{a.select();document.execCommand('copy')}}b.textContent='복사됨';setTimeout(()=>b.textContent='물음 글 복사',1200)}};
</script></body></html>
''', encoding='utf8', newline='\n')
print(out, len(body), '자')
