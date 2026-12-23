// The kitchen's screen in a window of its own (engine document section 6.1), as on a second monitor:
// what the till sends stands there at once, what is ready there is ready at the till, and the
// window stays without the menu and closes with the program.
import { expect } from "@playwright/test";

import { button, dish, menu, openTable, order, said, table } from "./drive";
import { launchHost, passFirstStart, test } from "./launch";

test("the kitchen's own window follows the till, and the till follows it", async () => {
  test.setTimeout(120_000);
  const { app, page } = await launchHost();
  page.setDefaultTimeout(8_000);
  await passFirstStart(page, { company: "Lezzet Durağı", isSample: true });
  await openTable(page, "Masa 2");
  await button(page, "Mutfak ekranı").click();
  const [kitchen] = await Promise.all([
    app.waitForEvent("window"),
    button(page, "Ayrı pencerede aç").click(),
  ]);
  await said(page, /ayrı pencerede açıldı/);
  await expect(
    kitchen.getByRole("heading", { name: "Mutfak ekranı" }).first()
  ).toBeVisible();
  await expect(kitchen.getByRole("link", { name: "Satış" })).toHaveCount(0);
  await expect(button(kitchen, "Ayrı pencerede aç")).toHaveCount(0);

  // Asked for again it comes forward; there is one of it.
  await button(page, "Ayrı pencerede aç").click();
  await menu(page, "Masalar");
  await openTable(page, "Masa 2");
  await dish(page, "Mercimek çorbası").click();
  await button(page, "Mutfağa gönder").click();
  // Sooner than the screen reads by itself: the write tells the other window.
  const card = kitchen.getByRole("article", { name: /^Masa 2,/ });
  await button(card, /^Hazır: Mercimek/).click({ timeout: 5_000 });
  await expect(
    order(page).locator(".restaurant-line", { hasText: "Mercimek" })
  ).toContainText("Hazır");
  await menu(page, "Masalar");
  await expect(table(page, "Masa 2")).toBeVisible();
  // The program's own page and that window, no third.
  expect(
    app.windows().filter((each) => each.url().endsWith("/mutfak"))
  ).toHaveLength(1);

  const gone = kitchen.waitForEvent("close");
  await app.close();
  await gone;
});
