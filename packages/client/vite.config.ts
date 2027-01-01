import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * 글꼴(`src/fonts.ts`)은 woff2만 싣는다 — `@fontsource`는 조각마다 옛 브라우저용 woff를 함께 적어, 두면 아무도 안 받는 파일 700여 개가 빌드에 든다.
 */
const woff2Only: Plugin = {
  name: 'samchess-woff2-only',
  enforce: 'pre',
  transform(code, id) {
    if (!/@fontsource[\\/].+\.css/.test(id)) return null;
    return { code: code.replace(/,\s*url\([^)]+\.woff\)\s*format\(['"]woff['"]\)/g, ''), map: null };
  },
};

/**
 * 메타 화면(편성·장수 관리)은 React, 전투는 Phaser다.
 * 전투 UI는 DOM을 직접 다루므로 React가 그린 컨테이너 안에서 그대로 돈다 —
 * 「버튼 활성 여부는 validate()에 묻는다」는 계약만 지키면 어느 쪽이든 상관없다.
 */
export default defineConfig({
  plugins: [woff2Only, react()],
  // 작은 글꼴 조각을 CSS에 박지 않는다 — 박으면 안 쓰는 조각까지 모두가 첫 화면에서 받는다
  build: { assetsInlineLimit: (file) => (file.endsWith('.woff2') ? false : undefined) },
  // `.env`는 저장소 루트 하나뿐이다(server-api·server가 같은 파일을 `--env-file`로 읽는다) —
  // `VITE_` 접두사가 붙은 값만 번들에 노출된다.
  envDir: '../..',
});
