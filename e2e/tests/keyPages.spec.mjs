// Доступність ключових сторінок (06640): головна, категорія, товар, пошук і
// будь-які додаткові з keyPages у site.config.mjs. З 06641 — ще й без помилок
// у консолі браузера. З 08617 сторінка з shouldScrollToBottom гортається до низу
// і перевіряється ще й на екрані телефону.
import { devices } from "@playwright/test";

import { CONSOLE_SETTLE_DELAY_MS, HTTP_ERROR_STATUS_MIN, PHONE_DEVICE_NAME } from "../config/pageChecks.config.mjs";
import { collectPageErrors, readConsoleErrorIgnorePatterns } from "../lib/consoleErrors.mjs";
import { expect, test } from "../lib/fixtures.mjs";
import { expectNoErrorScreen, scrollPageToBottom } from "../lib/pageChecks.mjs";
import { loadSiteConfig } from "../lib/siteConfig.mjs";

// Тест на кожну сторінку — щоб у звіті було видно, яка саме впала.
const siteConfig = await loadSiteConfig();
const keyPageEntries = Object.entries(siteConfig.keyPages);
const scrolledKeyPageEntries = keyPageEntries.filter(([, keyPage]) => keyPage.shouldScrollToBottom);

// Рушій задає проєкт запуску: defaultBrowserType у test.use всередині describe
// Playwright не приймає.
const { defaultBrowserType, ...phoneScreenProfile } = devices[PHONE_DEVICE_NAME];

async function expectKeyPageWithoutErrors({ page, baseURL, targetEnvironment }, keyPage) {
  const readPageErrors = collectPageErrors(page, {
    siteOrigin: new URL(baseURL).origin,
    ignorePatternSources: readConsoleErrorIgnorePatterns(siteConfig, targetEnvironment),
  });
  const pageResponse = await page.goto(keyPage.path);

  expect(pageResponse, `${keyPage.path}: нет ответа сервера`).not.toBeNull();
  expect(pageResponse.status(), `${keyPage.path}: код ответа`).toBeLessThan(HTTP_ERROR_STATUS_MIN);
  // Адаптивна верстка часто тримає дві копії блоку (десктоп і мобільна),
  // одна з них прихована — шукаємо видиму.
  await expect(
    page.locator(keyPage.readySelector).filter({ visible: true }).first(),
    `${keyPage.path}: не появился «${keyPage.readySelector}»`,
  ).toBeVisible();
  if (keyPage.shouldScrollToBottom) {
    expect(await scrollPageToBottom(page), `${keyPage.path}: не удалось прокрутить до низа`).toBe(true);
  }
  // Помилка гідратації з'являється вже після першого рендеру, а помилка нижнього
  // блока — після того, як до нього догорнули.
  await page.waitForTimeout(CONSOLE_SETTLE_DELAY_MS);
  await expectNoErrorScreen(page);
  expect(readPageErrors(), `${keyPage.path}: ошибки в консоли браузера`).toEqual([]);
}

test.describe("Ключевые страницы", () => {
  for (const [keyPageName, keyPage] of keyPageEntries) {
    test(`${keyPageName} (${keyPage.path}) открывается без ошибки @smoke @prod-safe`, async ({
      page,
      baseURL,
      targetEnvironment,
    }) => {
      await expectKeyPageWithoutErrors({ page, baseURL, targetEnvironment }, keyPage);
    });
  }
});

test.describe("Ключевые страницы на телефоне", () => {
  test.use(phoneScreenProfile);

  for (const [keyPageName, keyPage] of scrolledKeyPageEntries) {
    test(`${keyPageName} (${keyPage.path}) на телефоне открывается без ошибки @smoke @prod-safe`, async ({
      page,
      baseURL,
      targetEnvironment,
    }) => {
      await expectKeyPageWithoutErrors({ page, baseURL, targetEnvironment }, keyPage);
    });
  }
});
