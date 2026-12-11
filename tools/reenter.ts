/**
 * 새로고침 뒤 메인으로 다시 들어가기 (2026-12-10, 부대 통합 6단계 — 도구 맞춤)
 *
 * 12-08부터 저장된 세션이 있어도 새로고침하면 **간판(타이틀)에 선다** — [입장](`loginOpen`) 한 번이면 로그인 창 없이 곧장 들어간다.
 * 그전의 도구들은 「새로고침하면 메인으로 곧장」을 기대해 `.scr-main`을 기다리다 멈췄다. 새로고침한 자리에서 이것 하나를 부른다.
 * 하늘 층(`data-sky`)이 걷힐 때까지 기다린다 — 그 동안 메인이 가려져 있어 클릭이 기다린다.
 */
import type { Page } from 'playwright';

export async function reenter(page: Page, timeout = 30_000): Promise<void> {
  await page.waitForSelector('[data-action="loginOpen"], .scr-main', { timeout });
  const enter = await page.$('[data-action="loginOpen"]:not([disabled])');
  if (enter) {
    await page.waitForSelector('[data-action="loginOpen"]:not([disabled])', { timeout });
    await page.click('[data-action="loginOpen"]');
  }
  await page.waitForSelector('#frame:not([data-sky]):not([data-arrive]) .scr-main', { timeout });
}
