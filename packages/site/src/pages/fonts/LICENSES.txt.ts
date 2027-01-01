// 사이트가 싣는 두 글꼴의 저작권 줄과 OFL 전문 — public/은 만들 때마다 새로 생겨 git에 없으므로 여기서 낸다.
// 글꼴을 더하면 fontLicenses.txt에도 더한다.
import text from '../../fontLicenses.txt?raw';
export const GET = () => new Response(text, { headers: { 'content-type': 'text/plain; charset=utf-8' } });
