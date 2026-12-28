import { expect } from "@playwright/test";
import {
  NOINDEX_PATTERN,
  PAGE_ERROR_SELECTORS,
  PAGE_ERROR_TEXTS,
  ROBOTS_HEADER_NAME,
  ROBOTS_META_SELECTOR,
  SCROLL_MAX_STEPS,
  SCROLL_STEP_PAUSE_MS,
} from "../config/pageChecks.config.mjs";

/** Сторінка не показує екран помилки Next.js (404/500 чи впалий клієнтський рендер). */
export async function expectNoErrorScreen(page) {
  for (const errorSelector of PAGE_ERROR_SELECTORS) {
    await expect(page.locator(errorSelector), `на странице экран ошибки (${errorSelector})`).toHaveCount(0);
  }
  for (const errorText of PAGE_ERROR_TEXTS) {
    await expect(page.getByText(errorText), `на странице текст ошибки «${errorText}»`).toHaveCount(0);
  }
}

/** Директиви robots з meta-тегів відкритої сторінки (robots і googlebot). */
export async function readRobotsMetaDirectives(page) {
  const robotsMetaTags = page.locator(ROBOTS_META_SELECTOR);
  const directives = await robotsMetaTags.evaluateAll((metaTags) =>
    metaTags.map((metaTag) => metaTag.getAttribute("content") ?? ""),
  );
  return directives.join(", ");
}

/** Відповідь і сторінка не забороняють індексацію (ні X-Robots-Tag, ні meta robots). */
export async function expectPageIndexable(page, pageResponse) {
  const robotsHeader = pageResponse.headers()[ROBOTS_HEADER_NAME] ?? "";
  expect(robotsHeader, `${ROBOTS_HEADER_NAME} запрещает индексацию`).not.toMatch(NOINDEX_PATTERN);
  expect(await readRobotsMetaDirectives(page), "meta robots запрещает индексацию").not.toMatch(NOINDEX_PATTERN);
}

/**
 * Гортає сторінку до низу по екрану за крок. false — за SCROLL_MAX_STEPS кроків
 * низу не досягнуто.
 */
export async function scrollPageToBottom(page) {
  for (let scrollStep = 0; scrollStep < SCROLL_MAX_STEPS; scrollStep += 1) {
    await page.evaluate(() => window.scrollBy({ top: window.innerHeight, behavior: "instant" }));
    await page.waitForTimeout(SCROLL_STEP_PAUSE_MS);
    // Перевірка після паузи: блок, що довантажився, міг подовжити сторінку.
    const isBottomReached = await page.evaluate(
      () => window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 1,
    );
    if (isBottomReached) return true;
  }
  return false;
}
