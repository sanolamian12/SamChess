/**
 * 홈페이지 눈 확인 — 만든 사이트(packages/site/dist)를 제 안에서 띄워 언어마다 · 크기마다 찍는다.
 *   npm run build -w @samchess/site && node --experimental-strip-types tools/site_shot.ts <나갈 폴더> [언어,언어]
 * 깨진 그림 · 가로 넘침 · 콘솔 오류 · 끊긴 안쪽 링크가 있으면 exit 1.
 */
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { chromium } from 'playwright';
import { MIN_SPEC_LANDSCAPE, MIN_SPEC_PORTRAIT } from './minSpec.ts';

const DIST = join(import.meta.dirname, '../packages/site/dist');
const out = process.argv[2];
if (!out || !existsSync(DIST)) throw new Error('쓰는 법: site_shot.ts <나갈 폴더> — 먼저 사이트를 만든다');
mkdirSync(out, { recursive: true });
const TYPES: Record<string, string> = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.webp': 'image/webp', '.woff2': 'font/woff2', '.woff': 'font/woff' };
const fileOf = (url: string): string | null => {
  const p = join(DIST, decodeURIComponent(new URL(url, 'http://x').pathname));
  const f = existsSync(p) && statSync(p).isDirectory() ? join(p, 'index.html') : p;
  return f.startsWith(DIST) && existsSync(f) ? f : null;
};
const server = createServer((q, r) => {
  const f = fileOf(q.url ?? '/');
  if (!f) { r.writeHead(404).end(); return; }
  r.writeHead(200, { 'content-type': TYPES[extname(f)] ?? 'application/octet-stream' }).end(readFileSync(f));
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
      await p.evaluate(() => { document.querySelectorAll('img').forEach((i) => { i.loading = 'eager'; }); });
      await p.waitForLoadState('networkidle');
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
