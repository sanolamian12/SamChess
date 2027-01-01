import { defineConfig } from 'astro/config';

// 주소는 도메인을 산 뒤 SITE_URL로 넣는다 — 없으면 정식 주소(canonical) 표지를 안 단다.
export default defineConfig({
  site: process.env.SITE_URL || undefined,
  output: 'static',
  trailingSlash: 'always',
});
