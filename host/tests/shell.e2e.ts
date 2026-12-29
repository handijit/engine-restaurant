// The parts every program shares, driven in the built host as a user does.
import { readdirSync } from "node:fs";

import { expect } from "@playwright/test";

import {
  at,
  button,
  chip,
  closed,
  dialog,
  dish,
  field,
  menu,
  openRow,
  openTab,
  openTable,
  order,
  said,
  settings,
  tab,
} from "./drive";
import { launchHost, launchReadOnlyHost, passFirstStart, test } from "./launch";

test("the shared parts work in the built host", async () => {
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Lokantası", isSample: false });

  await test.step("the company typed at the first start is in Ayarlar and is changed there", async () => {
    await settings(page, "Firma");
    await expect(page.getByRole("textbox", { name: /Firma adı/ })).toHaveValue(
      "Demir Lokantası"
    );
    await page
      .getByRole("textbox", { name: "İl", exact: true })
      .fill("Kocaeli");
    await button(page, "Kaydet").click();
    await said(page, "Firma bilgileri kaydedildi.");
  });

  await test.step("every menu item opens", async () => {
    for (const name of [
      "Bugün",
      "Masalar",
      "Satış",
      "Paket servis",
      "Rezervasyonlar",
      "Menü",
      "Stok",
      "Kampanyalar",
      "Müşteriler",
      "Kasa",
      "Personel",
      "Raporlar",
    ]) {
      await menu(page, name);
      await at(page, name);
    }
  });

  await test.step("the keys open what they are for, from any page", async () => {
    for (const [key, name] of [
      ["F2", "Satış"],
      ["F3", "Paket servis"],
      ["F6", "Masalar"],
      ["F9", "Kasa"],
    ] as const) {
      await page.keyboard.press(key);
      await at(page, name);
    }
  });
  await app.close();
});

test("a fast food place has no tables, a café has its own first page", async () => {
  const first = await launchHost();
  await passFirstStart(first.page, {
    company: "Köşe Büfe",
    isSample: false,
    kind: "fast_food",
  });
  for (const name of ["Masalar", "Rezervasyonlar"])
    await expect(
      first.page.getByRole("link", { name, exact: true })
    ).toHaveCount(0);
  await first.app.close();
  const second = await launchHost();
  await passFirstStart(second.page, {
    company: "Köşe Kafe",
    isSample: false,
    kind: "cafe",
  });
  await expect(
    second.page.getByRole("link", { name: "Masalar", exact: true })
  ).toHaveCount(1);
  await second.app.close();
});

// A day's work is in a backup however the program is closed.
test("closing the program takes a backup", async () => {
  const { app, page, folder } = await launchHost();
  await passFirstStart(page, { company: "Demir Lokantası", isSample: false });
  const backups = (): string[] =>
    readdirSync(folder, { recursive: true, encoding: "utf8" }).filter((name) =>
      /backups[\\/][^\\/]+\.zip$/.test(name)
    );
  const before = backups().length;
  await app.close();
  expect(backups().length).toBeGreaterThan(before);
});

// ORTAK section 11: without a valid license every write is greyed and says why; reading, printing,
// exports and backups stay open.
test("the program is read-only while its license is not valid", async () => {
  const { app, page } = await launchReadOnlyHost("Demir Lokantası");
  await settings(page, "Firma");
  const save = button(page, "Kaydet");
  await expect(save).toBeDisabled();
  await save.locator('xpath=ancestor::*[@tabindex="0"][1]').focus();
  await expect(page.getByRole("tooltip")).toBeVisible();
  await settings(page, "Yedekleme");
  await expect(button(page, "Şimdi yedek al")).toBeEnabled();
  // By its words: a greyed button may draw its reason beside them, which joins its name.
  const greyed = (name: string) =>
    expect(
      page.getByRole("button").filter({ hasText: name }).first()
    ).toBeDisabled();
  await openTable(page, "Bahçe 2", /^Bahçe/);
  await greyed("Ödeme al");
  await menu(page, "Paket servis");
  await greyed("Yeni paket sipariş");
  await menu(page, "Rezervasyonlar");
  await greyed("Yeni rezervasyon");
  await expect(button(page, "Günü yazdır")).toBeEnabled();
  await menu(page, "Menü");
  await greyed("Yeni ürün");
  await expect(button(page, "Fiyat listesini yazdır")).toBeEnabled();
  await tab(page, /^Gruplar/);
  await greyed("Yeni grup");
  await menu(page, "Stok");
  await greyed("Yeni malzeme");
  await tab(page, /^Alınacaklar/);
  await expect(button(page, "Listeyi yazdır")).toBeEnabled();
  await tab(page, /^Mal kabul/);
  await greyed("Yeni mal kabul");
  await tab(page, /^Sayım/);
  await greyed("Sayım başlat");
  await menu(page, "Kampanyalar");
  await greyed("Yeni kampanya");
  await menu(page, "Müşteriler");
  await greyed("Yeni müşteri");
  await openRow(page, /Burak Koç/);
  await greyed("Tahsil et");
  await button(page, "Diğer işlemler").click();
  for (const name of ["Birleştir", "Sil"])
    await expect(
      page.getByRole("menuitem").filter({ hasText: name })
    ).toBeDisabled();
  await page.keyboard.press("Escape");
  await menu(page, "Kasa");
  await tab(page, /^Kasa hareketleri/);
  await greyed("Kasa giriş ve çıkış");
  await tab(page, /^Bahşiş/);
  await greyed("Bahşişi dağıt");
  await tab(page, /^Gün sonu/);
  await greyed("Gün sonu yap");
  await expect(button(page, /^Tutanağı yazdır/)).toBeEnabled();
  await menu(page, "Personel");
  await greyed("Yeni çalışan");
  await app.close();
});

test("what is typed on a page waits in its tab, and closing the tab asks", async () => {
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Lokantası", isSample: true });
  await menu(page, "Stok");
  await tab(page, /^Mal kabul/);
  await button(page, "Yeni mal kabul").click();
  await field(page, /^Belge no/).fill("B-7");
  // Another page opens beside it and asks nothing.
  await menu(page, "Kasa");
  await at(page, "Kasa");
  await closed(page);
  await openTab(page, "Yeni mal kabul").click();
  await expect(field(page, /^Belge no/)).toHaveValue("B-7");
  const close = openTab(page, "Yeni mal kabul sekmesini kapat");
  await close.click();
  await button(dialog(page), "Ekranda kal").click();
  await expect(field(page, /^Belge no/)).toHaveValue("B-7");
  await close.click();
  await button(dialog(page), /^Sil ve/).click();
  await closed(page);
  await expect(close).toHaveCount(0);

  // An order is written as it is pressed: leaving it asks nothing.
  await openTable(page, "Masa 1");
  await dish(page, "Ayran").click();
  await expect(order(page)).toContainText("Gönderilmedi");
  await menu(page, "Kasa");
  await at(page, "Kasa");
  await closed(page);

  await menu(page, "Menü");
  await tab(page, /^Hazır notlar/);
  await button(page, /^Yeni/).click();
  await field(dialog(page), /^Not/).fill("Bol limonlu");
  await button(dialog(page), "Kaydet").click();
  await closed(page);
  await said(page, "Bol limonlu");
  await app.close();
});

test("a changed Ayarlar waits in its tab, asks once when closed, and is then as it was", async () => {
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Lokantası", isSample: true });
  const name = page.getByRole("textbox", { name: /Firma adı/ });
  await settings(page, "Firma");
  await name.fill("Yeni ad");
  await menu(page, "Kasa");
  await at(page, "Kasa");
  await closed(page);
  await menu(page, "Ayarlar");
  await expect(name).toHaveValue("Yeni ad");
  await openTab(page, "Ayarlar sekmesini kapat").click();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await button(dialog(page), /^Sil ve/).click();
  await closed(page);
  // What was not saved is gone, so nothing is asked again.
  await menu(page, "Ayarlar");
  await expect(name).toHaveValue("Demir Lokantası");
  await closed(page);
  await app.close();
});

test("a choice of a dish is asked again when it is missing", async () => {
  const { app, page } = await launchHost();
  await passFirstStart(page, {
    company: "Köşe Kafe",
    isSample: true,
    kind: "cafe",
  });
  await dish(page, "Espresso").click();
  await button(dialog(page), "Ekle").click();
  await said(page, /“Kahve boyu” için en az 1 seçim/);
  await chip(dialog(page), /^Küçük/);
  await button(dialog(page), "Ekle").click();
  await closed(page);
  await expect(order(page)).toContainText("Espresso");
  await app.close();
});
