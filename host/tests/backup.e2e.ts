// S13: the place's data moves to another computer in the backup taken on closing, whole and
// without a password: the open bill, the debt and the reservations are there; its Excel file is
// written and read back in the import's trial, which changes nothing.
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

import { qaFolder } from "@handijitcom/qa";
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import {
  answerDialogs,
  button,
  dialog,
  dish,
  leaveTo,
  menu,
  openRow,
  openTable,
  order,
  said,
  settings,
  tab,
} from "./drive";
import { launchHost, passFirstStart, test } from "./launch";

/** The backups taken on closing. */
const backupsIn = (folder: string): string[] =>
  readdirSync(folder, { recursive: true, encoding: "utf8" })
    .filter((name) => name.endsWith("_otomatik.zip"))
    .map((name) => join(folder, name));

/** The backups "Tüm verileri sil" and a restore take first. */
const safeBackups = (folder: string): string[] =>
  readdirSync(folder, { recursive: true, encoding: "utf8" }).filter(
    (name) => name.endsWith(".zip") && !name.endsWith("_otomatik.zip")
  );
/** What Ayarlar › Lisans says of the license. */
const license = async (page: Page): Promise<string> => {
  await settings(page, "Lisans");
  // Every section stands on the one page: only the license's is read.
  const section = page.locator(".hd-license-settings").last();
  await expect(section).toContainText("Yerel kopya");
  return section.innerText();
};
/** "Tüm verileri sil", confirmed twice. */
const eraseAll = async (page: Page): Promise<void> => {
  await settings(page, "Yedekleme");
  await button(page, "Tüm verileri sil").click();
  await button(dialog(page), "Devam et").click();
  await dialog(page)
    .getByRole("textbox", { name: /SİL yazın/ })
    .fill("SİL");
  await button(dialog(page), "Hepsini sil").click();
};
/** Brings back the backup the deletion took, from the list. */
const restoreErased = async (page: Page): Promise<void> => {
  await settings(page, "Yedekleme");
  await button(
    page.getByRole("row", { name: /Sıfırlama öncesi/ }).first(),
    "Geri yükle"
  ).click();
  await button(dialog(page), "Geri yükle").click();
  await expect(
    page.getByText("Yedek geri yüklendi.").filter({ visible: true })
  ).toBeVisible({
    timeout: 60_000,
  });
};

test("S13: the data opens whole on another computer and goes out to Excel", async () => {
  test.setTimeout(360_000);
  const desk = qaFolder("qa-restaurant-");
  const { app, page, folder } = await launchHost();
  page.setDefaultTimeout(10_000);
  await passFirstStart(page, { company: "Lezzet Durağı", isSample: true });

  await test.step("a table is open while the program is closed", async () => {
    await openTable(page, "Masa 7");
    await dish(page, "Künefe").click();
    await expect(order(page)).toContainText("240,00 TL");
    await menu(page, "Masalar");
  });

  const before = backupsIn(folder);
  await app.close();
  const taken = backupsIn(folder).filter((name) => !before.includes(name));
  expect(taken).toHaveLength(1);

  const other = await launchHost();
  other.page.setDefaultTimeout(10_000);
  await passFirstStart(other.page, {
    company: "Başka",
    isSample: false,
    kind: "cafe",
  });

  await test.step("the backup is restored on the other computer", async () => {
    await answerDialogs(other.app, { open: taken[0] as string, save: desk });
    await settings(other.page, "Yedekleme");
    await button(other.page, /Dosyadan geri yükle/).click();
    await button(other.page, "Yedeği seç").click();
    await expect(
      other.page.getByText("Yedek geri yüklendi.").filter({ visible: true })
    ).toBeVisible({
      timeout: 60_000,
    });
    // The other computer was set up as a café: the place that came is a restaurant.
    await openTable(other.page, "Masa 7");
    await expect(order(other.page)).toContainText("Künefe");
    await menu(other.page, "Rezervasyonlar");
    await tab(other.page, /^Liste/);
    await said(other.page, "Bekleniyor");
    await menu(other.page, "Müşteriler");
    await tab(other.page, /^Borçlular/);
    await openRow(other.page, /Burak Koç/);
    await said(other.page, /1\.050,00 TL/);
  });

  await test.step("every record goes to one Excel file, which the import reads in its trial", async () => {
    const book = join(desk, "restoran.xlsx");
    await answerDialogs(other.app, { open: book, save: book });
    await settings(other.page, "İçe ve dışa aktarma");
    await button(other.page, "Excel dosyası oluştur").click();
    await expect.poll(() => existsSync(book)).toBe(true);
    expect(statSync(book).size).toBeGreaterThan(5_000);
    await button(other.page, "İçe aktarmayı başlat").click();
    await other.page.getByRole("radio", { name: "Müşteriler" }).click();
    await button(other.page, "Dosya seç").click();
    await button(other.page, "İleri").click();
    await button(other.page, "İleri").click();
    // The trial knows them: nobody is written twice.
    await said(other.page, /güncellenecek|zaten|değişmeyecek/);
  });

  await test.step("everything is deleted and the program starts anew", async () => {
    await leaveTo(other.page, "Masalar");
    const licensed = await license(other.page);
    const kept = safeBackups(other.folder);
    await eraseAll(other.page);
    await passFirstStart(other.page, {
      company: "Yeni Lokanta",
      isSample: false,
      kind: "restaurant",
    });
    expect(safeBackups(other.folder)).toHaveLength(kept.length + 1);
    expect(await license(other.page)).toBe(licensed);
    // No customer is left, and the kind is asked again.
    await menu(other.page, "Müşteriler");
    await expect(
      other.page.getByText("Burak Koç").filter({ visible: true })
    ).toHaveCount(0);
  });

  await test.step("the backup it took first brings everything back", async () => {
    await restoreErased(other.page);
    await openTable(other.page, "Masa 7");
    await expect(order(other.page)).toContainText("Künefe");
    await menu(other.page, "Müşteriler");
    await tab(other.page, /^Borçlular/);
    await openRow(other.page, /Burak Koç/);
    await said(other.page, /1\.050,00 TL/);
  });
  await other.app.close();
});
