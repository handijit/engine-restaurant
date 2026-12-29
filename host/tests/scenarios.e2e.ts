// The acceptance scenarios (engine document section 9) a user walks through the screens, on a
// computer without internet (S14); what they count to the kuruş is the unit scenarios'. After
// them, what a slow answer and a double click must not do.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { qaFolder } from "@handijitcom/qa";
import { expect } from "@playwright/test";
import type { ElectronApplication, Page } from "@playwright/test";

import {
  addAsked,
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

/** One scenario on a sample of its own, with no internet. */
const scenario = (
  name: string,
  run: (page: Page, app: ElectronApplication) => Promise<void>,
  kind: Kind = "restaurant"
): void => {
  test(name, async () => {
    test.setTimeout(120_000);
    const { app, page } = await launchHost({ isOffline: true });
    page.setDefaultTimeout(8_000);
    await passFirstStart(page, {
      company: "Lezzet Durağı",
      isSample: true,
      kind,
    });
    await run(page, app);
    await app.close();
  });
};
const send = async (page: Page): Promise<void> => {
  await button(page, "Mutfağa gönder").click();
  await said(page, "Mutfağa gönderildi.");
};

scenario(
  "S01: a table is served in courses, one dish is a gift, one is taken back",
  async (page) => {
    await openTable(page, "Masa 2");
    await dish(page, "Mercimek çorbası").click();
    await dish(page, "Ayran").click();
    await addAsked(page, "Adana kebap");
    await pick(page, /^İşlemler: Adana kebap/, "Not ve servis sırası");
    await select(page, box(dialog(page), /^Servis/), "Ana yemek");
    await dialog(page)
      .getByRole("checkbox", { name: /Beklet/ })
      .check();
    await button(dialog(page), "Kaydet").click();
    await closed(page);
    await send(page);
    await expect(order(page)).toContainText("Bekletiliyor");

    await button(page, "Mutfak ekranı").click();
    await button(page, /^Hazır: Mercimek/).click();
    await menu(page, "Masalar");
    await table(page, "Masa 2").click();
    await button(page, "Hazırlar servis edildi").click();
    await button(page, "Ana yemek: Mutfağa gönder").click();
    await expect(order(page)).not.toContainText("Bekletiliyor");

    await pick(page, /^İşlemler: Mercimek/, "İkram et");
    await chip(dialog(page), "İşletmenin ikramı");
    await button(dialog(page), "İkram et").click();
    await closed(page);
    await button(page, /^İptal et: Ayran/).click();
    await button(dialog(page), "İptal et").click();
    await said(page, "Bir neden seçin.");
    await chip(dialog(page), "Yanlış girildi");
    await button(dialog(page), "İptal et").click();
    await closed(page);
    await expect(order(page)).toContainText("Toplam430,00 TL");

    await button(page, "Hesap yazdır").click();
    // No printer is chosen for the till: the paper is shown.
    await at(page, /^Hesap dökümü/);
    await button(dialog(page), "Kapat").click();
    await closed(page);
    await openTable(page, "Masa 2");
    await button(page, "Ödeme al").click();
    await chip(dialog(page), "Kişiye göre");
    await select(page, box(dialog(page), /^2\. ödeme/), "Yemek kartı");
    await button(dialog(page), "Ödemeyi al").click();
    await at(page, "Masalar");
    await expect(table(page, "Masa 2")).toContainText("4 kişi");
  }
);

scenario(
  "S02: two tables are joined and a dish goes to a third",
  async (page) => {
    await openTable(page, "Bahçe 1", /^Bahçe/);
    await pick(page, "Adisyon işlemleri", "Başka adisyonla birleştir");
    await choose(
      page,
      box(dialog(page), "Hangi adisyonla birleştirilsin?"),
      "Bahçe 2"
    );
    await button(dialog(page), "Birleştir").click();
    await at(page, "Bahçe 2");
    await pick(page, /^İşlemler: /, "Başka adisyona taşı");
    await choose(page, box(dialog(page), "Nereye"), "Masa 5");
    await button(dialog(page), "Taşı").click();
    await closed(page);
    await menu(page, "Masalar");
    await tab(page, /^İç salon/);
    await expect(table(page, "Masa 5")).toContainText("TL");
    await tab(page, /^Bahçe/);
    // The two stand together: their bill is shown on both.
    for (const name of ["Bahçe 1", "Bahçe 2"])
      await expect(table(page, name)).toContainText(/\d TL/);
  }
);

scenario(
  "S05: a packet goes outside the zones with a reason, and the courier brings less",
  async (page) => {
    await menu(page, "Paket servis");
    await tab(page, /^Teslimat bölgeleri/);
    await button(page, "Yeni bölge").click();
    await field(dialog(page), /^Ad/).fill("Merkez");
    await button(dialog(page), /ekle/i).click();
    await field(dialog(page), /Mahalle/).fill("Moda");
    await button(dialog(page), "Kaydet").click();
    await closed(page);
    await tab(page, /^Yeni/);
    await button(page, "Yeni paket sipariş").click();
    await contact(page, "Ayşe Yılmaz");
    await button(page, "Yeni adres").click();
    await field(dialog(page), /^Mahalle/).fill("Suadiye");
    await field(dialog(page), /^Adres(?! (adı|tarifi))/).fill(
      "Çınar Sok. No 5"
    );
    await button(dialog(page), "Kaydet").click();
    await closed(page);
    await said(page, /bölge dışı|Bölge dışı/);
    await chip(page, "Sürekli müşteri");
    await dish(page, "Künefe").click();
    await send(page);
    await button(page, "Kuryeye ver").click();
    await chip(dialog(page), "Hakan Er");
    await button(dialog(page), "Kuryeye ver").click();
    await closed(page);
    await button(page, "Teslim edildi").click();
    await button(dialog(page), "Ödemeyi al").click();
    await closed(page);
    await at(page, "Paket servis");

    // The day does not end while a courier still has the place's money.
    await menu(page, "Kasa");
    await tab(page, /^Gün sonu/);
    await button(page, "Gün sonu yap").click();
    await said(page, /kurye/i);
    await menu(page, "Paket servis");
    await tab(page, /^Kuryedeki para/);
    await button(page, "Parayı teslim al: Hakan Er").click();
    await field(dialog(page), /^Teslim edilen nakit/).fill("220");
    await said(page, /20,00.*eksik/);
    await button(dialog(page), "Parayı teslim al").click();
    await closed(page);
    await said(page, "Bugün teslim alınan paralar");
  }
);

scenario("S08: the day waits for its open bills, then closes", async (page) => {
  await menu(page, "Kasa");
  await tab(page, /^Gün sonu/);
  await button(page, "Gün sonu yap").click();
  await said(page, /4 açık adisyon var/);
  for (const name of ["Bahçe 1", "Bahçe 2", "Bahçe 3", "Bahçe 4"]) {
    await openTable(page, name, /^Bahçe/);
    await takeMoney(page);
    await at(page, "Masalar");
  }
  await menu(page, "Kasa");
  await tab(page, /^Gün sonu/);
  await button(page, "Gün sonu yap").click();
  await field(page, /Sayılan/).fill("1.000,00");
  // A difference is not closed without a word on it.
  await field(page, /^Fark nedeni/).fill("Bankaya yatırıldı");
  await button(page, "Kasayı kapat").click();
  // A count this far from the till's sum may be a slip of the hand.
  await said(page, /TL farklı\. Yine de kapatılsın mı/);
  await button(dialog(page), "Evet, yine de").click();
  await closed(page);
  await said(page, "Bankaya yatırıldı");
  await button(page, "Gün sonu yap").click();
  await said(page, "Kapatılacak gün yok.");
});

scenario(
  "S10: a debt is asked of nobody, and found again by name",
  async (page) => {
    await openTable(page, "Bahçe 4", /^Bahçe/);
    await button(page, "Ödeme al").click();
    await select(page, box(dialog(page), /^1\. ödeme/), "Veresiye");
    // A debt is somebody's.
    await button(dialog(page), "Ödemeyi al").click();
    await expect(
      dialog(page).getByText("Veresiye için müşteri seçin.")
    ).toBeVisible();
    await contact(page, "Burak Koç");
    await button(dialog(page), "Ödemeyi al").click();
    await closed(page);
    await menu(page, "Müşteriler");
    await tab(page, /^Borçlular/);
    await openRow(page, /Burak Koç/);
    await tab(page, /^Hesap dökümü/);
    await said(page, "Açık borçlar");
    await button(page, "Tahsil et").click();
    await field(dialog(page), /^Tutar/).fill("100");
    await button(dialog(page), "Tahsil et").click();
    await closed(page);
    await said(page, /100,00 TL/);
  }
);

scenario("S11: a table is kept, and its guests are seated", async (page) => {
  await menu(page, "Rezervasyonlar");
  await button(page, "Yeni rezervasyon").click();
  await contact(page, "Mehmet Kaya");
  // The day's last minute: never past, whatever the hour the test runs at.
  await dialog(page).getByLabel(/^Saat/).fill("23:59");
  await field(dialog(page), /^Kişi/).fill("6");
  await button(dialog(page), /^Masa 3/).click();
  await button(dialog(page), /^Masa 4/).click();
  await button(dialog(page), "Kaydet").click();
  await closed(page);
  await pick(page, "İşlemler: Mehmet Kaya", "Geldiler, masayı aç");
  // It asks which table only when none was kept.
  await said(page, "Masa açıldı.");
  await menu(page, "Masalar");
  await table(page, "Masa 3").click();
  await expect(order(page)).toContainText("Mehmet Kaya");
});

scenario(
  "S18: the tips of the day are shared by the hours worked",
  async (page) => {
    await openTable(page, "Bahçe 1", /^Bahçe/);
    await button(page, "Ödeme al").click();
    await field(dialog(page), "Bahşiş").fill("200");
    await button(dialog(page), "Ödemeyi al").click();
    await closed(page);
    await menu(page, "Kasa");
    await tab(page, /^Bahşiş dağıtımı/);
    await button(page, "Bahşişi dağıt").click();
    const box = dialog(page);
    await chip(box, "Çalışma süresine göre");
    // With what the week left: 900,00 TL of it now.
    await field(box, /^Dağıtılacak tutar/).fill("900");
    for (const name of [
      "Ali Kaya",
      "Hakan Er",
      "Ozan Kurt",
      "Selin Ateş",
      "Yusuf Bal",
    ])
      await box.getByRole("checkbox", { name }).uncheck();
    for (const [name, hours] of [
      ["Can Aksoy", "8"],
      ["Deniz Polat", "6"],
      ["Ece Tunç", "4"],
    ] as const)
      await field(dialog(page), `Çalıştığı saat: ${name}`).fill(hours);
    await button(dialog(page), "Dağıt").click();
    await closed(page);
    await expect(
      page.getByRole("row", { name: /Can Aksoy.*400,00 TL/ })
    ).toBeVisible();
  }
);

scenario(
  "S19: an invoice says what its e-document lacks, and is saved once it is written",
  async (page, app) => {
    const file = join(qaFolder("qa-xml-"), "arsiv.xml");
    await answerDialogs(app, { open: file, save: file });
    await company(page);
    await openTable(page, "Bahçe 3", /^Bahçe/);
    await takeMoney(page);
    await menu(page, "Kasa");
    await openRow(page, /Bahçe 3/);
    await more(page, "Fatura hazırla");
    await contact(page, "Ayşe Yılmaz");
    await button(dialog(page), "Taslağı hazırla").click();
    await button(page, "Faturayı kes").click();
    await said(page, "Fatura kesildi.");
    // The part stays closed for a place that only prints: the passive button says to open it.
    await page.getByText("e-Belge", { exact: true }).click();
    await said(page, /Müşteri bilgisi eksik ya da hatalı: .*ilçe ve il/);
    await expect(
      page
        .getByRole("button")
        .filter({ hasText: "e-Fatura XML olarak kaydet" })
        .first()
    ).toBeDisabled();
    await menu(page, "Müşteriler");
    await openRow(page, /Ayşe Yılmaz/);
    await button(page, "Düzenle: Bilgiler").click();
    await field(dialog(page), /^Adres/).fill("Moda Cad. 1");
    await field(dialog(page), /^İlçe/).fill("Kadıköy");
    await field(dialog(page), /^İl(?!çe)/).fill("İstanbul");
    await button(dialog(page), "Kaydet").click();
    await closed(page);
    await menu(page, "Kasa");
    await tab(page, /^Faturalar/);
    await openRow(page, /Ayşe Yılmaz/);
    await button(page, "e-Fatura XML olarak kaydet").click();
    await expect.poll(() => existsSync(file)).toBe(true);
    expect(readFileSync(file, "utf8")).toContain("Kadıköy");
  }
);

scenario("a refund of a paid order is an order of its own", async (page) => {
  await openTable(page, "Bahçe 4", /^Bahçe/);
  await takeMoney(page);
  await menu(page, "Kasa");
  await openRow(page, /Bahçe 4/);
  await more(page, "İade et");
  const box = dialog(page);
  await box.getByRole("spinbutton").first().press("ArrowUp");
  await chip(box, "Nakit");
  await chip(box, "Müşteri beğenmedi");
  await button(box, "İade et").click();
  await at(page, /^İade \d+/);
});

/**
 * Makes every answer of the data process take half a second from here on. Electron keeps its
 * handlers on a private map; the number says that there still are any.
 */
const slowDown = (app: ElectronApplication): Promise<number> =>
  app.evaluate(({ ipcMain }) => {
    type Handler = (...args: unknown[]) => unknown;
    const { _invokeHandlers: handlers } = ipcMain as unknown as {
      _invokeHandlers: Map<string, Handler>;
    };
    for (const [channel, handler] of [...handlers])
      handlers.set(channel, async (...args) => {
        await new Promise((go) => setTimeout(go, 500));
        return handler(...args);
      });
    return handlers.size;
  });

scenario(
  "who leaves before a payment has answered is not taken back to the tables",
  async (page, app) => {
    await openTable(page, "Bahçe 1", /^Bahçe/);
    await button(page, "Ödeme al").click();
    expect(await slowDown(app)).toBeGreaterThan(0);
    await button(dialog(page), "Ödemeyi al").click();
    await said(page, "Ödeme alındı, sipariş kapandı.");
    await menu(page, "Stok");
    await at(page, "Stok");
    await page.waitForTimeout(1_200);
    await at(page, "Stok");
  }
);

scenario(
  "quick presses on slow answers make one order, one slip and one payment",
  async (page, app) => {
    await openTable(page, "Masa 6");
    await slowDown(app);
    for (let press = 0; press < 3; press += 1)
      await dish(page, "Ayran").click();
    await expect(order(page)).toContainText("150,00 TL");
    await button(page, "Mutfağa gönder").dblclick({ delay: 40 });
    await said(page, "Mutfağa gönderildi.");
    await button(page, "Ödeme al").click();
    await button(dialog(page), "Ödemeyi al").dblclick({ delay: 40 });
    await said(page, "Ödeme alındı, sipariş kapandı.");
    await menu(page, "Kasa");
    await tab(page, /^Kasa hareketleri/);
    await expect(
      page.getByRole("row", { name: /Satış.*Masa 6.*150,00/ })
    ).toHaveCount(1);
  }
);
