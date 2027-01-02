/**
 * 홈페이지 눈 확인 — 만든 사이트(packages/site/dist)를 제 안에서 띄워 언어마다 · 크기마다 찍는다.
 *   npm run build -w @samchess/site && node --experimental-strip-types tools/site_shot.ts <나갈 폴더> [언어,언어]
 * 깨진 그림 · 가로 넘침 · 콘솔 오류 · 끊긴 안쪽 링크가 있으면 exit 1.
 */
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { chromium } from 'playwright';
import { UNRATED } from '../packages/site/src/unrated.ts';
import { MIN_SPEC_LANDSCAPE, MIN_SPEC_PORTRAIT } from './minSpec.ts';

const DIST = join(import.meta.dirname, '../packages/site/dist');
const out = process.argv[2];
if (!out || !existsSync(DIST)) throw new Error('쓰는 법: site_shot.ts <나갈 폴더> — 먼저 사이트를 만든다');
mkdirSync(out, { recursive: true });
const TYPES: Record<string, string> = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.webp': 'image/webp', '.mp4': 'video/mp4', '.mp3': 'audio/mpeg', '.woff2': 'font/woff2', '.woff': 'font/woff' };
const fileOf = (url: string): string | null => {
  const p = join(DIST, decodeURIComponent(new URL(url, 'http://x').pathname));
  const f = existsSync(p) && statSync(p).isDirectory() ? join(p, 'index.html') : p;
  return f.startsWith(DIST) && existsSync(f) ? f : null;
};
const server = createServer((q, r) => {
  const f = fileOf(q.url ?? '/');
  if (!f) { r.writeHead(404).end(); return; }
  const body = readFileSync(f), type = TYPES[extname(f)] ?? 'application/octet-stream';
  const range = /^bytes=(\d+)-(\d*)$/.exec(q.headers.range ?? ''); // 영상 건너뛰기는 나눠 받기가 있어야 된다
  if (!range) { r.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes' }).end(body); return; }
  const from = Number(range[1]), to = range[2] ? Math.min(Number(range[2]), body.length - 1) : body.length - 1;
  r.writeHead(206, { 'content-type': type, 'accept-ranges': 'bytes', 'content-range': `bytes ${from}-${to}/${body.length}` }).end(body.subarray(from, to + 1));
});
await new Promise<void>((ok) => { server.listen(0, '127.0.0.1', ok); });
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
const only = process.argv[3]?.split(',');
const langs = readdirSync(DIST).filter((d) => existsSync(join(DIST, d, 'index.html')) && (!only || only.includes(d)));
const pages = ['', ...readdirSync(join(DIST, langs[0]!)).filter((d) => existsSync(join(DIST, langs[0]!, d, 'index.html'))).map((d) => `${d}/`)];
const SIZES = { pc: { width: 1440, height: 900 }, tall: { width: 1080, height: 1500 }, phone: MIN_SPEC_PORTRAIT, phoneWide: MIN_SPEC_LANDSCAPE };
const bad: string[] = [];
const browser = await chromium.launch();
try {
  for (const [size, viewport] of Object.entries(SIZES)) {
    const ctx = await browser.newContext({ viewport });
    await Promise.all(langs.flatMap((l) => pages.map(async (pg) => {
      const p = await ctx.newPage(), at = `${size} /${l}/${pg}`;
      p.on('console', (m) => { if (m.type() === 'error') bad.push(`${at} 콘솔: ${m.text()}`); });
      await p.goto(`${base}/${l}/${pg}`, { waitUntil: 'networkidle' });
      // 늦게 받는 그림까지 하나씩 끝을 본다 — networkidle은 줄 선 그림을 안 기다린다
      await p.evaluate(() => Promise.all([...document.images].map((i) => { i.loading = 'eager'; return i.complete ? null : new Promise((ok) => { i.onload = i.onerror = ok; }); })));
      const r = await p.evaluate(() => ({
        over: document.documentElement.scrollWidth - innerWidth,
        broken: [...document.images].filter((i) => !i.naturalWidth).map((i) => i.src),
        links: [...document.querySelectorAll('a')].map((a) => a.href),
        hero: document.querySelector<HTMLImageElement>('.hero img')?.currentSrc ?? '',
      }));
      if (r.over > 0) bad.push(`${at} 가로로 ${r.over}px 넘친다`);
      r.broken.forEach((s) => bad.push(`${at} 그림이 없다: ${s}`));
      r.links.filter((h) => h.startsWith(base) && !fileOf(h)).forEach((h) => bad.push(`${at} 끊긴 링크: ${h}`));
      if (r.hero && r.hero.includes('wide') !== viewport.width >= viewport.height) bad.push(`${at} 첫 그림의 방향이 화면과 다르다: ${r.hero}`);
      // 호주 등급 전 표시 — 왼쪽 아래에 보이고, 글이 상자 안에 든다
      const ctc = await p.evaluate(() => { const c = document.querySelector<HTMLElement>('.ctc.corner'); if (!c) return null; const r = c.getBoundingClientRect(); return { left: r.left, gap: innerHeight - r.bottom, fits: c.scrollWidth <= c.clientWidth }; });
      if (UNRATED && (!pg || pg === 'pricing/') && (!ctc || ctc.left > 30 || ctc.gap > 30 || ctc.gap < 0 || !ctc.fits)) bad.push(`${at} 등급 전 표시가 제자리에 없다: ${JSON.stringify(ctc)}`);
      // 만져 본다 — 기물 · 장수 · 도시 하늘 · 영상
      if (!pg) {
        const before = await p.locator('.name b').innerText(), moves = await p.locator('.board .m').count();
        await p.click('.pieces [data-piece="King"]');
        if (await p.locator('.board .m').count() === moves) bad.push(`${at} 기물을 골라도 판이 그대로다`);
        await p.click('.faces [data-id="yeo-po"]');
        await p.waitForFunction((b) => document.querySelector('.name b')!.textContent !== b, before, { timeout: 5000 }).catch(() => bad.push(`${at} 장수를 골라도 그대로다`));
        // 넘어가는 장면의 차례 — 두 바퀴. 겹쳐 넘어갈 때도 앞 장이 온전히 깔려 있어야 첫 장이 안 비친다
        const reels = await p.evaluate(() => ['.skill .reel', '.duel .reel'].flatMap((q) => {
          const im = [...document.querySelectorAll<HTMLElement>(`${q} img`)], n = im.length, out: string[] = [];
          const at = (t: number): number[] => { im.forEach((i) => i.getAnimations().forEach((a) => { a.pause(); a.currentTime = t; })); return im.map((i) => Number(getComputedStyle(i).opacity)); };
          for (let k = 0; k < n * 2; k++) {
            const mid = at(k * 2000 + 1000).lastIndexOf(1) % n, turn = at(k * 2000 + 240).lastIndexOf(1), want = k % n;
            if (mid !== want) out.push(`${q} ${k}째에 ${want + 1}이 아니라 ${mid + 1}번 장면`);
            if (want && turn !== want - 1) out.push(`${q} ${want + 1}번으로 넘어갈 때 ${turn + 1}번이 비친다`);
          }
          im.forEach((i) => i.getAnimations().forEach((a) => { a.currentTime = 0; a.play(); }));
          return out;
        }));
        reels.forEach((s) => bad.push(`${at} ${s}`));
        await p.click('.bands [data-b="night"]');
        if (await p.locator('.city').getAttribute('data-band') !== 'night') bad.push(`${at} 도시의 하늘이 안 바뀐다`);
        await p.locator('.film video').scrollIntoViewIfNeeded();
        await p.waitForFunction(() => document.querySelector<HTMLVideoElement>('.film video')!.currentTime > .2, null, { timeout: 8000 }).catch(() => bad.push(`${at} 전투 영상이 안 돈다`));
        if (UNRATED) {
          const film = (q: string) => p.evaluate((s) => { const c = document.querySelector<HTMLElement>(`.screen ${s}`)!, r = c.getBoundingClientRect(); return { on: getComputedStyle(c).visibility === 'visible', h: r.height, share: r.height / document.querySelector('.film video')!.clientHeight, fits: c.scrollWidth <= c.clientWidth && r.width <= document.querySelector('.film video')!.clientWidth }; }, q);
          const seek = (t: number) => p.evaluate((x) => new Promise<void>((ok) => { const v = document.querySelector<HTMLVideoElement>('.film video')!; v.pause(); v.addEventListener('seeked', () => setTimeout(ok, 60), { once: true }); v.currentTime = x; }), t);
          await seek(1); const open = await film('.opening');
          await p.locator('.film').screenshot({ path: join(out, `${size}_${l}_film_open.png`) });
          await seek(10); const tick = await film('.ticker'), gone = !(await film('.opening')).on;
          await p.locator('.film').screenshot({ path: join(out, `${size}_${l}_film_tick.png`) });
          if (!open.on || open.share < .15 || !open.fits) bad.push(`${at} 영상 처음의 등급 표시: ${JSON.stringify(open)}`);
          if (!tick.on || tick.share < .05 || tick.h < 32 || !tick.fits || !gone) bad.push(`${at} 영상의 등급 띠: ${JSON.stringify({ ...tick, gone })}`);
        }
        // 머리는 내려도 따라오고, 그때는 비치지 않는다. 내려받기는 아직 꺼 둔다
        await p.evaluate(() => scrollTo({ top: 2400, behavior: 'instant' }));
        await p.waitForTimeout(400);
        const top = await p.evaluate(() => { const t = document.querySelector('.top')!; return { y: t.getBoundingClientRect().top, bg: getComputedStyle(t).backgroundColor, h: t.getBoundingClientRect().height, pad: parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) }; });
        if (top.y !== 0 || top.bg !== 'rgb(33, 16, 31)') bad.push(`${at} 머리가 안 따라온다: ${JSON.stringify(top)}`);
        if (Math.abs(top.h - top.pad) > 6) bad.push(`${at} 머리 높이 ${top.h}와 건너뛰는 여백 ${top.pad}가 다르다`);
        if (!await p.locator('.acts button').isDisabled()) bad.push(`${at} 내려받기가 켜져 있다`);
        await p.screenshot({ path: join(out, `${size}_${l}_scrolled.png`) });
        await p.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
        await p.waitForTimeout(400);
      }
      const name = `${size}_${l}_${pg.replace('/', '') || 'home'}`;
      await p.screenshot({ path: join(out, `${name}.png`) });
      await p.screenshot({ path: join(out, `${name}_full.png`), fullPage: true });
      await p.close();
    })));
    await ctx.close();
  }
} finally { await browser.close(); server.close(); }
console.log(`언어 ${langs.join(' · ')} · 쪽 ${pages.length} · 크기 ${Object.keys(SIZES).length} → ${out}`);
bad.forEach((b) => console.log('✗', b));
process.exitCode = bad.length ? 1 : 0;
