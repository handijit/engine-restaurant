// Every kind of Ayarlar › İçe ve dışa aktarma taken to its end in the real program, from a .csv and
// from an .xlsx: the preview, the rows on their own list, then taken back.
import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { writeXlsx } from "@handijitcom/data/sheet";
import { qaFolder } from "@handijitcom/qa";
import { expect } from "@playwright/test";

import { answerDialogs, button, menu, said, settings, tab } from "./drive";
import { launchHost, passFirstStart, test } from "./launch";

type Kind = {
  /** The kind's name in the first step. */
  readonly name: string;
  readonly header: readonly string[];
  readonly row: readonly string[];
  /** Where the row is seen after, and by what. */
  readonly at: readonly [item: string, listTab?: RegExp];
  readonly seen: RegExp | string;
};

const KINDS: readonly Kind[] = [
  {
    name: "Ürün grupları",
    header: ["Grup", "Hazırlandığı yer"],
    row: ["Kahvaltılar", "Mutfak"],
    at: ["Menü", /^Gruplar/],
    seen: "Kahvaltılar",
  },
  {
    name: "Ürünler",
    header: ["Ürün adı", "Grup", "Satış fiyatı", "KDV", "Barkod"],
    row: ["Acılı şalgam", "Soğuk içecekler", "55,00", "10", "8690000000012"],
    at: ["Menü", /^Ürünler/],
    seen: "Acılı şalgam",
  },
  {
    name: "Malzemeler",
    header: [
      "Malzeme",
      "Birim",
      "Kritik seviye",
      "Alış fiyatı",
      "KDV",
      "Depo",
      "Açılış stoğu",
    ],
    row: ["Arnavut biberi", "kg", "2", "45,50", "1", "Soğuk oda", "3,5"],
    at: ["Stok"],
    seen: "Arnavut biberi",
  },
  {
    name: "Reçeteler",
    header: ["Ürün", "Çıkan miktar", "Malzemeler"],
    // The sample's own: what the steps before brought in was taken back.
    row: ["Atom", "1", "Yoğurt | 0,15 | 5"],
    at: ["Menü", /^Reçeteler/],
    // Its price and, once it has a recipe, what it costs.
    seen: /^Atom.*TL.*TL/u,
  },
  {
    name: "Masalar",
    header: ["Salon", "Masa", "Kişi"],
    row: ["Bahçe", "Çardak 1", "8"],
    at: ["Masalar", /^Bahçe/],
    seen: "Çardak 1",
  },
  {
    name: "Personel",
    header: ["Ad soyad", "Görev", "Telefon"],
    row: ["Tülay Er", "Garson", "0532 555 10 02"],
    at: ["Personel"],
    seen: "Tülay Er",
  },
  {
    name: "Müşteriler",
    header: ["Ad soyad", "Telefon", "Mahalle", "Teslimat adresi", "Borç"],
    row: ["Aylin Doğru", "0532 555 10 01", "Moda", "Moda Cad. 3", "350,00"],
    at: ["Müşteriler"],
    seen: "Aylin Doğru",
  },
];

/** A cell as Excel keeps it: a day as a date, a number (a price, a barcode) as a number. */
const typed = (text: string): Date | number | string => {
  const day = /^(\d{2})\.(\d{2})\.(\d{4})$/u.exec(text);
  if (day !== null)
    return new Date(
      Date.UTC(Number(day[3]), Number(day[2]) - 1, Number(day[1]))
    );
  return /^\d+(,\d+)?$/u.test(text) ? Number(text.replace(",", ".")) : text;
};

for (const type of ["csv", "xlsx"] as const)
  test(`every kind of import comes in from a .${type} and is taken back`, async () => {
    test.setTimeout(5 * 60_000);
    const folder = qaFolder("qa-imports-");
    const { app, page } = await launchHost();
    page.setDefaultTimeout(10_000);
    await passFirstStart(page, { company: "Lezzet Durağı", isSample: true });
    for (const { name, header, row, at, seen } of KINDS)
      await test.step(name, async () => {
        const file = join(
          folder,
          `${String(KINDS.findIndex((kind) => kind.name === name))}.${type}`
        );
        writeFileSync(
          file,
          type === "csv"
            ? `\uFEFF${header.join(";")}\n${row.join(";")}\n`
            : writeXlsx([
                {
                  name: "Sayfa1",
                  columns: header.map((label) => ({ header: label })),
                  rows: [row.map(typed)],
                },
              ])
        );
        await answerDialogs(app, { open: file, save: file });
        await settings(page, "İçe ve dışa aktarma");
        await button(page, "İçe aktarmayı başlat").click();
        // Every kind offered is tried here, so each has a screen of the program that shows it.
        await expect(page.getByRole("radio")).toHaveText(
          KINDS.map((kind) => kind.name)
        );
        await page.getByRole("radio", { name, exact: true }).click();
        await button(page, "Dosya seç").click();
        await button(page, "İleri").click();
        await button(page, "İleri").click();
        await said(page, /1 yeni kayıt eklenecek/);
        await button(page, "İçe aktar").click();
        await expect(button(page, "İçe aktar")).toHaveCount(0);
        const look = async (): Promise<void> => {
          await menu(page, at[0]);
          if (at[1] !== undefined) await tab(page, at[1]);
        };
        await look();
        await expect(
          page.getByText(seen).filter({ visible: true }).first()
        ).toBeVisible();
        await button(page, "Geri al").click();
        await said(page, /İçe aktarma geri alındı/);
        // The screen in front lets it go by itself, and it is not there on coming back either.
        await expect(
          page.getByText(seen).filter({ visible: true })
        ).toHaveCount(0);
        await look();
        await expect(
          page.getByText(seen).filter({ visible: true })
        ).toHaveCount(0);
      });
    await app.close();
  });
