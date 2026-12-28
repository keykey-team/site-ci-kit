// Повторна оплата після незавершеної (08618): покупець доходить до сторінки
// банку, не платить, повертається на сайт і оформлює ще раз. Платити він має за
// те саме замовлення й ту саму суму — другого замовлення не з'являється.
// Гість і покупець з кабінетом перевіряються окремо: замовлення в них
// створюються різними запитами.
//
// Лише stage з тестовим токеном банку. «Змінив кошик» і «минув строк повтору»
// (там замовлення має бути новим) — це юніт-тести сайту, не цей сценарій.
import { expect, test } from "../lib/fixtures.mjs";
import {
  ONLINE_PAYMENT_TEST_TIMEOUT_MS,
  PAYMENT_CONFIRMATION_POLL_INTERVALS_MS,
  PAYMENT_CONFIRMATION_TIMEOUT_MS,
} from "../config/regressionScenarios.config.mjs";
import { findPaymentProviderPayPage } from "../lib/paymentProviders.mjs";
import { readStoredOrder } from "../lib/siteApi.mjs";

const PAYMENT_RETRY_NOT_CONNECTED_REASON =
  "в onlinePaymentScenario нет paymentRetry.orderCreationUrlPattern или провайдер оплаты не поддерживается" +
  " (docs/site-contract.md §10) — тест пропущен";

function findPaymentRetrySetup(onlinePaymentScenario, siteAdapter) {
  const orderCreationUrlPattern = onlinePaymentScenario.paymentRetry?.orderCreationUrlPattern;
  const payPage = findPaymentProviderPayPage(onlinePaymentScenario.paymentProvider, siteAdapter);
  return orderCreationUrlPattern && payPage ? { orderCreationUrlPattern, payPage } : null;
}

function collectOrderCreationRequests(page, orderCreationUrlPattern) {
  const orderCreationUrls = [];
  page.on("request", (sentRequest) => {
    const isOrderCreation = sentRequest.method() === "POST" && orderCreationUrlPattern.test(sentRequest.url());
    if (isOrderCreation) orderCreationUrls.push(sentRequest.url());
  });
  return orderCreationUrls;
}

async function expectRetryPaysSameOrder({
  page,
  request,
  siteConfig,
  siteAdapter,
  testOrderToken,
  paymentRetrySetup,
  fillCheckout,
}) {
  const { orderCreationUrlPattern, payPage } = paymentRetrySetup;
  const orderCreationUrls = collectOrderCreationRequests(page, orderCreationUrlPattern);

  const { sku } = await test.step("положить тестовый товар в корзину", () =>
    siteAdapter.addTestProductToCart(page, siteConfig),
  );

  const submitOrderAndReadInvoiceUah = async () => {
    await siteAdapter.openCheckout(page);
    await fillCheckout();
    await siteAdapter.chooseOnlineCardPayment(page);
    await siteAdapter.submitOrderForOnlinePayment(page);
    await payPage.expectPayPage(page);
    return payPage.readInvoiceAmountUah(page);
  };

  const firstInvoiceUah = await test.step("дойти до банка и не платить", submitOrderAndReadInvoiceUah);

  await test.step("вернуться на сайт и оформить ещё раз — сумма та же", async () => {
    const retryInvoiceUah = await submitOrderAndReadInvoiceUah();
    expect(retryInvoiceUah, "сумма повторного счёта отличается от первой").toBe(firstInvoiceUah);
  });
  await test.step("оплатить тестовой картой и вернуться на сайт", async () => {
    await payPage.payWithTestCard(page);
    await payPage.returnToStore(page);
    await siteAdapter.expectOrderPlaced(page);
  });

  expect(orderCreationUrls, "запрос на создание заказа должен быть ровно один").toHaveLength(1);

  const orderNumber = await siteAdapter.readPlacedOrderNumber(page);
  test.info().annotations.push({ type: "order", description: orderNumber });

  await test.step("оплачен тот же заказ на ту же сумму", async () => {
    const readOrder = () => readStoredOrder(request, siteConfig, { orderNumber, testOrderToken });
    // Банк повідомляє сайт про оплату окремим запитом — чекаємо, доки дійде.
    await expect
      .poll(async () => (await readOrder()).payment?.isPaid, {
        message: "заказ не стал оплаченным: сайт не получил или не принял подтверждение банка",
        timeout: PAYMENT_CONFIRMATION_TIMEOUT_MS,
        intervals: PAYMENT_CONFIRMATION_POLL_INTERVALS_MS,
      })
      .toBe(true);

    const storedOrder = await readOrder();
    expect(storedOrder.payment.totalToPayAmount, "сумма к оплате в базе").toBe(firstInvoiceUah);
    expect(storedOrder.items.map((storedItem) => storedItem.sku), "товар в заказе").toEqual([sku]);
  });
}

test("повторная оплата гостя — тот же заказ и та же сумма @regression", async ({
  page,
  request,
  siteConfig,
  siteAdapter,
  onlinePaymentScenario,
  testOrderToken,
  buyer,
}) => {
  test.setTimeout(ONLINE_PAYMENT_TEST_TIMEOUT_MS);
  const paymentRetrySetup = findPaymentRetrySetup(onlinePaymentScenario, siteAdapter);
  test.skip(!paymentRetrySetup, PAYMENT_RETRY_NOT_CONNECTED_REASON);

  const fillCheckout = async () => {
    await siteAdapter.fillGuestBuyer(page, buyer);
    await siteAdapter.chooseNovaPoshtaBranch(page, siteConfig.novaPoshta);
  };
  await expectRetryPaysSameOrder({
    page,
    request,
    siteConfig,
    siteAdapter,
    testOrderToken,
    paymentRetrySetup,
    fillCheckout,
  });
});

test("повторная оплата из кабинета — тот же заказ и та же сумма @regression", async ({
  page,
  request,
  siteConfig,
  siteAdapter,
  onlinePaymentScenario,
  customerCredentials,
  testOrderToken,
  buyer,
}) => {
  test.setTimeout(ONLINE_PAYMENT_TEST_TIMEOUT_MS);
  const paymentRetrySetup = findPaymentRetrySetup(onlinePaymentScenario, siteAdapter);
  test.skip(!paymentRetrySetup, PAYMENT_RETRY_NOT_CONNECTED_REASON);

  await test.step("войти по телефону и коду", () => siteAdapter.loginCustomer(page, customerCredentials));

  const fillCheckout = async () => {
    // Як у onlinePayment.spec.mjs: сайт без автозаповнення форми каже про це сам (07435).
    if (onlinePaymentScenario.isCheckoutAutofilled === false) {
      await siteAdapter.fillGuestBuyer(page, buyer);
      await siteAdapter.chooseNovaPoshtaBranch(page, siteConfig.novaPoshta);
    } else {
      await siteAdapter.expectCheckoutAutofilled(page);
    }
  };
  await expectRetryPaysSameOrder({
    page,
    request,
    siteConfig,
    siteAdapter,
    testOrderToken,
    paymentRetrySetup,
    fillCheckout,
  });
});
