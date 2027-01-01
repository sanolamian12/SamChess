// 영상 · 대사만 여기를 지난다 — Cloudflare의 정적 파일은 나눠 보내기(Range)를 안 해서 Safari가 재생하지 못한다.
export default {
  async fetch(request, env) {
    const whole = await env.ASSETS.fetch(new Request(request.url, { method: 'GET' }));
    const m = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') ?? '');
    if (!whole.ok || request.method !== 'GET' || !m || (!m[1] && !m[2])) {
      const r = new Response(request.method === 'HEAD' ? null : whole.body, whole);
      r.headers.set('accept-ranges', 'bytes');
      return r;
    }
    const data = await whole.arrayBuffer(), size = data.byteLength;
    const from = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
    const to = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
    if (from > to) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } });
    const headers = new Headers(whole.headers);
    headers.delete('content-encoding');
    headers.set('accept-ranges', 'bytes');
    headers.set('content-range', `bytes ${from}-${to}/${size}`);
    headers.set('content-length', String(to - from + 1));
    return new Response(data.slice(from, to + 1), { status: 206, headers });
  },
};
