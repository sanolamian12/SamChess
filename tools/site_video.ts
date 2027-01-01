/**
 * 홈페이지의 전투 영상 — 데모 판(양쪽 AI)을 세로 화면으로 녹화해 packages/site/public/video/battle-{언어}.mp4 · .webp(첫 장면)로 둔다.
 *   node --experimental-strip-types tools/site_video.ts <Vite 주소> [언어,언어] [시드]
 * 서버 · 로그인 없이 Vite만 있으면 된다. ffmpeg가 있어야 한다. 게임 화면이 바뀌면 다시 찍는다.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';

const [url, langs = 'ko,en', seed = '7'] = process.argv.slice(2);
if (!url) throw new Error('쓰는 법: site_video.ts <Vite 주소> [언어,언어] [시드]');
const OUT = join(import.meta.dirname, '../packages/site/public/video');
mkdirSync(OUT, { recursive: true });
const SIZE = { width: 600, height: 1200 };
const SKIP_S = 1.5, LENGTH_S = 34;

const browser = await chromium.launch();
try {
  for (const lang of langs.split(',')) {
    const dir = mkdtempSync(join(tmpdir(), 'site-video-'));
    const page = await browser.newPage({ viewport: SIZE });
    await page.addInitScript((l) => localStorage.setItem('samchess.lang', l), lang);
    await page.goto(`${url}/?demo=1&auto=1&seed=${seed}&mode=5v5&sp=25&orient=portrait`);
    await page.waitForFunction(() => Boolean((window as unknown as { __battle?: { scene?: { debugPlayback?: { state?: unknown } } } }).__battle?.scene?.debugPlayback?.state));
    const cdp = await page.context().newCDPSession(page);
    const shots: { file: string; at: number }[] = [];
    cdp.on('Page.screencastFrame', (f) => {
      const file = `${String(shots.length).padStart(5, '0')}.jpg`;
      writeFileSync(join(dir, file), Buffer.from(f.data, 'base64'));
      shots.push({ file, at: f.metadata.timestamp ?? Date.now() / 1000 });
      void cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId });
    });
    await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 88, maxWidth: SIZE.width, maxHeight: SIZE.height });
    await page.waitForTimeout((SKIP_S + LENGTH_S) * 1000);
    await cdp.send('Page.stopScreencast');
    await page.close();
    // 장마다 머문 시간을 그대로 적는다 — 화면이 안 바뀌면 통이 안 온다
    writeFileSync(join(dir, 'list.txt'), shots.map((s, i) => `file '${s.file}'\nduration ${((shots[i + 1]?.at ?? s.at + .1) - s.at).toFixed(4)}`).join('\n'));
    const out = join(OUT, `battle-${lang}`);
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'concat', '-i', join(dir, 'list.txt'), '-ss', String(SKIP_S), '-t', String(LENGTH_S), '-vf', 'fps=30,scale=540:-2', '-c:v', 'libx264', '-crf', '27', '-preset', 'slow', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', `${out}.mp4`]);
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', '6', '-i', `${out}.mp4`, '-frames:v', '1', `${out}.webp`]);
    console.log(`${lang} — ${shots.length}장 · 초당 ${(shots.length / (SKIP_S + LENGTH_S)).toFixed(0)}장`);
    rmSync(dir, { recursive: true, force: true });
  }
} finally { await browser.close(); }
