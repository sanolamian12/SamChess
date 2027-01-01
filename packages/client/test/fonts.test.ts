/** 글꼴은 게임 안에 있다 (2027-01-02) — 밖에서 받지 않는가 · 나눠 주는 글꼴마다 저작권 글이 있는가. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const require = createRequire(import.meta.url);
const imports = [...read('src/fonts.ts').matchAll(/^import '(@fontsource\/[^']+)';/gm)].map((m) => m[1]!);

test('화면이 Google Fonts를 부르지 않는다', () => {
  // 주석에는 적어도 된다 — 주소(`//fonts.…`)로 부르는 것만 본다
  const files = ['index.html', ...readdirSync(join(ROOT, 'src'), { recursive: true, encoding: 'utf8' })
    .filter((f) => /\.(ts|tsx|css)$/.test(f)).map((f) => join('src', f))];
  assert.ok(files.length > 100, `훑은 파일이 ${files.length}개뿐이다`);
  for (const f of files) assert.doesNotMatch(read(f), /\/\/fonts\.(googleapis|gstatic)\.com/, f);
});

test('싣는 글꼴마다 고지에 저작권 줄이 있다', () => {
  const notice = read('public/fonts/LICENSES.txt');
  assert.match(notice, /SIL OPEN FONT LICENSE Version 1\.1/);
  assert.equal(imports.length, 10);
  for (const spec of imports) {
    const css = readFileSync(require.resolve(spec), 'utf8');
    const family = /font-family: '([^']+)'/.exec(css)![1]!;
    assert.match(notice, new RegExp(`^${family}\\r?\\n(Copyright|\\(c\\))`, 'm'), family);
    // 조각으로 나뉜 글꼴인가 — 범위 없는 @font-face는 통째로 받게 한다
    const faces = css.split('@font-face').slice(1);
    for (const face of faces) assert.match(face, /unicode-range:/, spec);
  }
});
