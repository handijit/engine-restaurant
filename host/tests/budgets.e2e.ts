// The main tasks of the three kinds of place, on the sample, each inside its budget of clicks
// (program-docs ux/restaurant.md section 4), on a computer without internet (S14). Keys are free:
// what counts is reaching for the mouse.
import { existsSync } from "node:fs";
import { join } from "node:path";

import { qaFolder } from "@handijitcom/qa";
import { expect } from "@playwright/test";
import type { ElectronApplication, Page } from "@playwright/test";

import {
  answerDialogs,
  at,
  box,
  button,
  chip,
  choose,
  closed,
  company,
  contact,
  dialog,
  dish,
  field,
  menu,
  more,
  openRow,
  openTable,
  order,
  pick,
  said,
  select,
  tab,
  table,
  takeMoney,
} from "./drive";
import { launchHost, passFirstStart, test } from "./launch";
import type { Kind } from "./launch";

/** The presses of the mouse a task takes. */
const within = async (
  page: Page,
  budget: number,
  task: () => Promise<void>
): Promise<void> => {
  const count = () =>
    page.evaluate(() => {
      const at = window as unknown as { presses?: number };
      if (at.presses === undefined) {
        at.presses = 0;
        window.addEventListener(
          "pointerdown",
          () => (at.presses = (at.presses ?? 0) + 1),
          true
        );
      }
      return at.presses;
    });
  const before = await count();
  await task();
  const presses = (await count()) - before;
  expect(presses, `${String(presses)} presses`).toBeLessThanOrEqual(budget);
};

type Task = {
  readonly name: string;
  readonly budget: number;
  readonly kind?: Kind;
  readonly isSample?: boolean;
  /** Brings the user to where the task begins. */
  readonly ready?: (page: Page, app: ElectronApplication) => Promise<void>;
  readonly run: (page: Page) => Promise<void>;
};
/** One task on data of its own. */
const task = ({
  budget,
  isSample = true,
  kind = "restaurant",
  name,
  ready,
  run,
}: Task): void => {
  test(name, async () => {
    const { app, page } = await launchHost({ isOffline: true });
    page.setDefaultTimeout(8_000);
    await passFirstStart(page, { company: "Lezzet Durağı", isSample, kind });
    await ready?.(page, app);
    await within(page, budget, () => run(page));
    await app.close();
  });
};

task({
  name: "A1: two dishes to a table, one with an option, sent to the kitchen",
  budget: 6,
  run: async (page) => {
    await table(page, "Masa 1").click();
    await dish(page, "Ayran").click();
    await dish(page, "Adana kebap").click();
    await chip(dialog(page), "Az pişmiş");
    await button(dialog(page), "Ekle").click();
    await closed(page);
    await button(page, "Mutfağa gönder").click();
    await said(page, "Mutfağa gönderildi.");
  },
});

task({
  name: "A2: a bill divided between two, one in cash and one by card with a tip",
  budget: 7,
  ready: (page) => openTable(page, "Bahçe 2", /^Bahçe/),
  run: async (page) => {
    await button(page, "Ödeme al").click();
    await chip(dialog(page), "Kişiye göre");
    await select(page, box(dialog(page), /^2\. ödeme/), "Kart");
    await dialog(page)
      .getByRole("textbox", { name: "Bahşiş" })
      .last()
      .fill("50");
    await button(dialog(page), "Ödemeyi al").click();
    await said(page, "Ödeme alındı, sipariş kapandı.");
    await at(page, "Masalar");
  },
});

task({
  name: "A3: a café's coffee is sold with its option and its stamp",
  budget: 5,
  kind: "cafe",
  run: async (page) => {
    await dish(page, "Espresso").click();
    await chip(dialog(page), /^Orta/);
    await button(dialog(page), "Ekle").click();
    await closed(page);
    await contact(page, "Ayşe Yılmaz", /^Damga kartı/);
    await page.keyboard.press("F4");
    await button(dialog(page), "Ödemeyi al").click();
    await said(page, /^Ödeme alındı, sipariş kapandı/);
  },
});

task({
  name: "A4: a menu is sold to take away, with its number on the slip",
  budget: 5,
  kind: "fast_food",
  run: async (page) => {
    await chip(page, "Paket");
    await chip(page, "Menüler");
    await dish(page, "Hamburger Menü").click();
    await button(dialog(page), "Ekle").click();
    await closed(page);
    await page.keyboard.press("F4");
    await button(dialog(page), "Ödemeyi al").click();
    await said(page, /^Ödeme alındı, sipariş kapandı/);
  },
});

task({
  name: "A5: an order by phone goes out with the courier and is delivered",
  budget: 10,
  kind: "fast_food",
  ready: (page) => menu(page, "Paket servis"),
  run: async (page) => {
    await button(page, "Yeni paket sipariş").click();
    await contact(page, "Zeynep Demir");
    await dish(page, "Çikolatalı sufle").click();
    await dish(page, "Kola").click();
    await button(page, "Mutfağa gönder").click();
    await said(page, "Mutfağa gönderildi.");
    await button(page, "Kuryeye ver").click();
    await chip(dialog(page), "Hakan Er");
    await button(dialog(page), "Kuryeye ver").click();
    await closed(page);
    await button(page, "Teslim edildi").click();
    await button(dialog(page), "Ödemeyi al").click();
    await closed(page);
    await at(page, "Paket servis");
  },
});

task({
  name: "A6: an order moves to another table, and a dish is taken back with a reason",
  budget: 6,
  ready: (page) => openTable(page, "Bahçe 1", /^Bahçe/),
  run: async (page) => {
    await pick(page, "Adisyon işlemleri", "Masa değiştir");
    // The dialog opens in its only field.
    await expect(box(dialog(page), "Yeni masa")).toBeFocused();
    await page.keyboard.press("Enter");
    await page.keyboard.type("Masa 3");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("listbox")).toHaveCount(0);
    await button(dialog(page), "Masayı değiştir").click();
    await at(page, "Masa 3");
    await button(page, /^İptal et: /).click();
    await chip(dialog(page), "Yanlış girildi");
    await button(dialog(page), "İptal et").click();
    await said(page, "Satır iptal edildi.");
  },
});

task({
  name: "A7: a delivery of two materials is written from its invoice",
  budget: 8,
  ready: (page) => menu(page, "Stok"),
  run: async (page) => {
    await tab(page, /^Mal kabul/);
    await button(page, "Yeni mal kabul").click();
    await contact(page, "Örnek Gıda", /^Tedarikçi/);
    await field(page, /^Belge no/).fill("B-2051");
    for (const [name, qty, price] of [
      ["Yoğurt", "20", "72,50"],
      ["Biber", "5", "55"],
    ] as const) {
      await choose(page, box(page, /^Malzeme/), name);
      await field(page, /^Gelen miktar/).fill(qty);
      await field(page, /^Birim fiyat/).fill(price);
      await button(page, "Listeye ekle").click();
    }
    await button(page, "Kaydet").click();
    await at(page, "Mal kabul B-2051");
  },
});

/** Pays every order the sample left open, so that nothing is in the day end's way. */
const settleAll = async (page: Page): Promise<void> => {
  for (const name of ["Bahçe 1", "Bahçe 2", "Bahçe 3", "Bahçe 4"]) {
    await openTable(page, name, /^Bahçe/);
    await takeMoney(page);
    await at(page, "Masalar");
  }
};

task({
  name: "A8: the day is closed and its paper printed",
  budget: 5,
  ready: async (page) => {
    await settleAll(page);
    await menu(page, "Kasa");
  },
  run: async (page) => {
    await tab(page, /^Gün sonu/);
    await button(page, "Gün sonu yap").click();
    await field(page, /Sayılan/).fill("60.000,00");
    await button(page, "İleri").click();
    await field(page, /^Fark nedeni/).fill("Sayım farkı");
    await button(page, "Kasayı kapat").click();
    await button(page, "Tutanağı yazdır").click();
    await at(page, /^Gün sonu/);
  },
});

task({
  name: "A9: a bill is left as a debt, which is collected later",
  budget: 8,
  ready: (page) => openTable(page, "Bahçe 3", /^Bahçe/),
  run: async (page) => {
    await page.keyboard.press("F4");
    await select(page, box(dialog(page), /^1\. ödeme/), "Veresiye");
    await choose(page, box(dialog(page), /^Müşteri/), "Mehmet Kaya");
    await button(dialog(page), "Ödemeyi al").click();
    await closed(page);
    await menu(page, "Müşteriler");
    await openRow(page, /Mehmet Kaya/);
    await button(page, "Tahsil et").click();
    await button(dialog(page), "Tahsil et").click();
    await closed(page);
    await said(page, "Hesabı kapalı");
  },
});

const xml = join(qaFolder("qa-xml-"), "fatura.xml");
task({
  name: "A10: a paid order's invoice is cut and saved as an e-Fatura",
  budget: 6,
  ready: async (page, app) => {
    await company(page);
    await answerDialogs(app, { open: xml, save: xml });
    await menu(page, "Müşteriler");
    await button(page, "Yeni müşteri").click();
    const card = dialog(page);
    await field(card, /^Ad(?!r)/).fill("Deniz Gıda Ltd.");
    await field(card, /^Vergi no/).fill("1234567890");
    await field(card, /^Vergi dairesi/).fill("Kadıköy");
    await field(card, /^Adres/).fill("Moda Cad. 1");
    await button(card, "Kaydet").click();
    await at(page, "Deniz Gıda Ltd.");
    await button(page, "Düzenle: Bilgiler").click();
    await field(dialog(page), /^İlçe/).fill("Kadıköy");
    await field(dialog(page), /^İl(?!çe)/).fill("İstanbul");
    await button(dialog(page), "Kaydet").click();
    await closed(page);
    await button(page, "Düzenle: Fatura ve veresiye").click();
    await dialog(page)
      .getByRole("switch", { name: "e-Fatura mükellefi" })
      .press("Space");
    await button(dialog(page), "Kaydet").click();
    await closed(page);
    await openTable(page, "Bahçe 4", /^Bahçe/);
    await pick(page, "Adisyon işlemleri", "Kişi, garson, müşteri ve not");
    await contact(page, "Deniz Gıda");
    await button(dialog(page), "Kaydet").click();
    await closed(page);
    await expect(order(page)).toContainText("Deniz Gıda");
    await takeMoney(page);
    await menu(page, "Kasa");
    await openRow(page, /Bahçe 4/);
  },
  run: async (page) => {
    await more(page, "Fatura hazırla");
    // Whom it is written to is asked, the order's customer standing there.
    await button(dialog(page), "Taslağı hazırla").click();
    await button(page, "Faturayı kes").click();
    await said(page, "Fatura kesildi.");
    await button(page, "e-Fatura XML olarak kaydet").click();
    await expect.poll(() => existsSync(xml)).toBe(true);
  },
});
