// What a user reads while a large file opens: the window is never empty and shows nothing wrong.
import { expect } from "@playwright/test";
import type { ElectronApplication } from "@playwright/test";

import { launchHost, passFirstStart, test } from "./launch";

/** Every answer of the data process comes this late (ms), as behind a large file's first work. */
const LATE = 2500;

type Handler = (...args: readonly unknown[]) => unknown;

const slowDown = (app: ElectronApplication, late: number): Promise<void> =>
  app.evaluate(({ ipcMain }, wait) => {
    const { _invokeHandlers: handlers } = ipcMain as unknown as {
      readonly _invokeHandlers: Map<string, Handler>;
    };
    for (const [channel, handler] of [...handlers.entries()])
      handlers.set(channel, async (...args) => {
        const answer = await handler(...args);
        await new Promise((resolve) => setTimeout(resolve, wait));
        return answer;
      });
  }, late);

test("a file that opens slowly shows that it loads, and no other kind's menu", async () => {
  test.setTimeout(120_000);
  const first = await launchHost();
  await passFirstStart(first.page, {
    company: "Demir Kafe",
    isSample: true,
    kind: "cafe",
  });
  await first.app.close();
  const { app, page } = await launchHost({ folder: first.folder });
  await page.getByRole("heading", { name: "Satış" }).first().waitFor();
  await slowDown(app, LATE);
  await page.reload();
  const settings = page.getByText("Ayarlar", { exact: true }).first();
  await settings.waitFor();
  await expect(page.locator('main [aria-busy="true"]').first()).toBeVisible();
  await expect(page.getByText("Rezervasyonlar", { exact: true })).toHaveCount(
    0
  );
  await expect(
    page.getByRole("heading", { name: "Satış" }).first()
  ).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Rezervasyonlar", { exact: true })).toHaveCount(
    0
  );
  await app.close();
});
