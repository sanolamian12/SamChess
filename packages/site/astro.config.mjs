import { defineConfig } from 'astro/config';

// 문의 주소(support@)도 이 도메인에서 낸다 — layouts/Page.astro
export default defineConfig({
  site: 'https://everyonesamguk.com',
  output: 'static',
  trailingSlash: 'always',
});
