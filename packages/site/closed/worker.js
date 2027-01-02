// 준비 중 쪽 (2027-01-02 기획자 — 등급 기관의 답이 올 때까지 닫아 둔다). 게임의 그림 · 영상 · 값 · 출시일을 싣지 않는다.
const PAGE = `<!doctype html>
<html lang="en">
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>Everyone’s Three Kingdoms · 만인의 삼국지</title>
<style>
body { display: grid; place-content: center; gap: 2.5rem; box-sizing: border-box; min-height: 100vh; min-height: 100svh; margin: 0; padding: 2rem 1.5rem; color: #f0dfc0; background: #21101f; font: 1.0625rem/1.7 system-ui, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif; text-align: center; word-break: keep-all; }
h1 { margin: 0 0 .5rem; font: 400 1.9rem/1.3 Georgia, "Nanum Myeongjo", "Batang", serif; color: #fff4dc; }
p { margin: 0; } a { color: #f0c46c; text-underline-offset: .25em; }
</style>
<main style="display:contents">
<section><h1>Everyone’s Three Kingdoms</h1><p>This website is not available yet. We are still preparing it.</p></section>
<section lang="ko"><h1>만인의 삼국지</h1><p>홈페이지를 준비하고 있습니다. 아직 이용할 수 없습니다.</p></section>
<p><a href="mailto:support@everyonesamguk.com">support@everyonesamguk.com</a></p>
</main>
</html>`;
export default {
  async fetch(request) {
    const file = /\.[a-z0-9]+$/i.test(new URL(request.url).pathname);
    const headers = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' };
    return file ? new Response(null, { status: 404, headers: { 'cache-control': 'no-store' } }) : new Response(request.method === 'HEAD' ? null : PAGE, { headers });
  },
};
