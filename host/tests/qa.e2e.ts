// The design standard's acceptance gates (TASARIM section 12) on the built host, with
// @handijitcom/qa: every screen, tab and dialog in both themes and the size set. The report goes
// to host/qa-report. The engine adds its screens, dialogs and tasks (program-docs ux/) here.
import { join } from "node:path";

import {
  assertQaPassed,
  DEFAULT_ALLOW,
  defineQa,
  electronHooks,
  engineOf,
  keepScreenList,
  runQa,
} from "@handijitcom/qa";
import type { QaPage, RouteSpec } from "@handijitcom/qa";
import type { Page } from "@playwright/test";

import { PROGRAM } from "../program";
import { dish, leaveTo, menu, openRow, openTable, settings } from "./drive";
import { launchHost, launchReadOnlyHost, passFirstStart, test } from "./launch";
import type { Kind } from "./launch";

/** The engine's own folder, and the folder of the runs' reports. */
const ROOT = join(import.meta.dirname, "../..");
const REPORTS_FOLDER = join(import.meta.dirname, "../qa-report");
const ENGINE = engineOf(ROOT);

/** qa hands its structural page; the program's page is Playwright's. */
const asPage = (page: QaPage): Page => page as unknown as Page;

const section = (name: string) => ({
  name: `Ayarlar: ${name}`,
  open: (page: QaPage): Promise<void> => settings(asPage(page), name),
});

const click = (page: Page, name: string | RegExp) =>
  page
    .getByRole("button", { name, exact: typeof name === "string" })
    .first()
    .click();
const tab = (page: Page, name: RegExp) =>
  page.getByRole("tab", { name }).click();
/** Opens the page of the row with `text` in the list of a menu item, on its tab if named. */
const opening =
  (item: string, text: RegExp, listTab?: RegExp) =>
  async (qaPage: QaPage): Promise<void> => {
    const page = asPage(qaPage);
    await menu(page, item);
    if (listTab !== undefined) await tab(page, listTab);
    await openRow(page, text);
  };
/**
 * The same on the page's first tab: a page keeps the tab it was left on while it stands in the strip,
 * and its dialogs are behind the first one.
 */
const onFirst =
  (open: (page: QaPage) => Promise<void>, first: RegExp) =>
  async (page: QaPage): Promise<void> => {
    await open(page);
    await tab(asPage(page), first);
  };
const dialog = (name: string, ...steps: readonly string[]) => ({
  name,
  open: async (qaPage: QaPage): Promise<void> => {
    const page = asPage(qaPage);
    const [first = name, item] = steps;
    await click(page, first);
    if (item !== undefined)
      await page.getByRole("menuitem", { name: item, exact: true }).click();
  },
});
/** A dialog under the record's "Diğer işlemler". */
const more = (name: string) => dialog(name, "Diğer işlemler", name);

/** A tab of a menu item. */
const at =
  (item: string, listTab: RegExp) =>
  async (page: QaPage): Promise<void> => {
    await leaveTo(asPage(page), item);
    await tab(asPage(page), listTab);
  };
/** A page behind a button of a menu item, on its tab if named. */
const behind =
  (item: string, name: string | RegExp, listTab?: RegExp) =>
  async (qaPage: QaPage): Promise<void> => {
    const page = asPage(qaPage);
    await leaveTo(page, item);
    if (listTab !== undefined) await tab(page, listTab);
    await click(page, name);
  };
/** An open bill; once an earlier press has closed it, a new one on the same table. */
const billAt =
  (table: string, hall: RegExp, plate: string, send: string) =>
  async (qaPage: QaPage): Promise<void> => {
    const page = asPage(qaPage);
    await openTable(page, table, hall);
    const isThere = await page
      .locator(".restaurant-line")
      .filter({ visible: true })
      .first()
      .waitFor({ timeout: 5_000 })
      .then(
        () => true,
        () => false
      );
    if (!isThere) {
      await dish(page, plate).click();
      await click(page, send);
    }
  };
const bill = billAt("Bahçe 3", /^Bahçe/, "Künefe", "Mutfağa gönder");
/** Another bill, ten liras of it paid: what was taken is listed, and asked about as it is cancelled. */
const partlyPaid = async (qaPage: QaPage): Promise<void> => {
  await billAt("Bahçe 4", /^Bahçe/, "Künefe", "Mutfağa gönder")(qaPage);
  const page = asPage(qaPage);
  const taken = page.getByText("Alınan", { exact: true });
  if ((await taken.filter({ visible: true }).count()) > 0) return;
  await click(page, "Ödeme al");
  const asked = page.getByRole("dialog");
  await asked.getByRole("textbox", { name: /^1\. ödeme/ }).fill("10");
  await asked.getByRole("button", { name: "Ödemeyi al" }).click();
  await asked.waitFor({ state: "hidden" });
};
/** What is chosen of the open bill's own menu. */
const ofBill = (name: string) => dialog(name, "Adisyon işlemleri", name);
/** What is chosen of its first line's menu. */
const ofLine = (name: string) => ({
  name,
  open: async (qaPage: QaPage): Promise<void> => {
    const page = asPage(qaPage);
    await click(page, /^İşlemler: /);
    await page.getByRole("menuitem", { name, exact: true }).click();
  },
});
/** A dialog behind a button whose name goes on with whose it is. */
const starting = (name: string, first: RegExp) => ({
  name,
  open: (page: QaPage) => click(asPage(page), first),
});
/** A dialog behind a card's "Düzenle". */
const card = (title: string) => dialog(title, `Düzenle: ${title}`);

/** The small lists and the rules beside a page's records: its menu item, its tab, its dialogs. */
const PANELS: readonly (readonly [string, string, ...string[]])[] = [
  [
    "Masalar",
    "Salon düzeni",
    "Toplu masa ekle",
    "Yeni salon",
    "Salonu düzenle",
  ],
  ["Masalar", "Kurallar"],
  ["Paket servis", "Kuryedeki para"],
  ["Paket servis", "Teslimat bölgeleri", "Yeni bölge"],
  ["Paket servis", "Kurallar"],
  ["Rezervasyonlar", "Liste"],
  ["Rezervasyonlar", "Kurallar"],
  ["Menü", "Reçeteler"],
  ["Menü", "Seçenekler", "Yeni seçenek grubu"],
  ["Menü", "Gruplar", "Yeni grup"],
  ["Menü", "Hazırlık noktaları", "Yeni hazırlık noktası"],
  ["Menü", "Hazır notlar", "Yeni not"],
  ["Menü", "Kurallar"],
  ["Stok", "Alınacaklar"],
  ["Stok", "Siparişler"],
  ["Stok", "Mal kabul"],
  ["Stok", "Sayım"],
  ["Stok", "Depolar", "Yeni depo"],
  ["Müşteriler", "Tedarikçiler", "Yeni tedarikçi"],
  ["Kasa", "Kart alacakları", "Bankaya yattı: Kart"],
  // Neither first nor second in their group: there the bar's figures are pressed, shown and then
  // hidden, and "Veresiye" and "Kasa" lead to these two.
  ["Müşteriler", "Borçlular"],
  ["Kasa", "Kasa hareketleri", "Kasa giriş ve çıkış"],
  ["Kasa", "Faturalar"],
  ["Kasa", "Bahşiş dağıtımı", "Bahşişi dağıt"],
  ["Kasa", "Gün sonu"],
  ["Kasa", "Kurallar", "Yeni ödeme türü", "Yeni neden"],
];
/** Ayarlar's closed list. */
const SETTINGS = [
  "Firma",
  "Belge seçenekleri",
  "Mesaj metinleri",
  "Belge serileri",
  "Cihazlar",
  "İçe ve dışa aktarma",
  "Yedekleme",
  "Örnek veri",
  "Lisans",
  "Görünüm",
] as const;
const REPORTS = [
  "Günlük satış",
  "Ödeme türleri",
  "Ürün ve grup satışı",
  "İptal, ikram ve indirimler",
  "Gün sonu kasa özeti",
] as const;

/** The screens that only write: their way in is greyed while the program is read-only. */
const WRITING = [
  "Bir kısmı ödenmiş adisyon",
  "Yeni paket sipariş",
  "Yeni tedarikçi siparişi",
  "Yeni mal kabul",
  "Gün sonu yap",
];

/** Every screen of the engine; the read-only turn opens no dialog, its ways in are greyed. */
const RESTAURANT: readonly RouteSpec[] = [
  { name: "Bugün", open: { menu: "Bugün" } },
  { name: "Masalar", open: { menu: "Masalar" }, tabs: ["İç salon", "Bahçe"] },
  {
    name: "Boş masa",
    open: async (page: QaPage) => {
      await openTable(asPage(page), "Masa 9", /^İç salon/);
    },
    dialogs: [
      {
        name: "Adana kebap",
        open: (page) => dish(asPage(page), "Adana kebap").click(),
      },
    ],
  },
  {
    name: "Açık adisyon",
    open: bill,
    dialogs: [
      dialog("Ödeme al"),
      ofBill("Kişi, garson, müşteri ve not"),
      ofBill("İskonto yap"),
      ofBill("Masa değiştir"),
      ofBill("Ürün taşı"),
      ofBill("Başka adisyonla birleştir"),
      ofBill("Adisyon iptali"),
      ofLine("İkram et"),
      ofLine("İndirim yap"),
      ofLine("Fiyatı değiştir"),
      ofLine("Başka adisyona taşı"),
      starting("İptal et", /^İptal et: /),
    ],
  },
  {
    name: "Bir kısmı ödenmiş adisyon",
    open: partlyPaid,
    dialogs: [ofBill("Alınan ödemeler"), ofBill("Adisyon iptali")],
  },
  { name: "Satış", open: { menu: "Satış" } },
  { name: "Mutfak ekranı", open: behind("Satış", "Mutfak ekranı") },
  {
    name: "Paket servis",
    open: at("Paket servis", /^Tümü/),
    tabs: ["Yeni", "Tümü"],
  },
  {
    name: "Yeni paket sipariş",
    open: behind("Paket servis", "Yeni paket sipariş", /^Tümü/),
  },
  {
    name: "Rezervasyonlar",
    open: at("Rezervasyonlar", /^Gün/),
    dialogs: [dialog("Yeni rezervasyon")],
  },
  {
    name: "Menü",
    open: at("Menü", /^Ürünler/),
    tabs: ["Ürünler", "Menüler"],
    dialogs: [dialog("Yeni ürün"), more("Silinen ürünler")],
  },
  {
    name: "Ürün",
    open: onFirst(opening("Menü", /Adana kebap/, /^Ürünler/), /^Özet/),
    tabs: ["Özet", "Reçete"],
    dialogs: [
      card("Ürün bilgileri"),
      card("Mutfak ve satış ekranı"),
      card("Seçenekler ve içerik"),
    ],
  },
  {
    name: "Stok",
    // By its tab: the program opens a menu item on the tab it was left on, and qa walks every screen
    // before it presses the first button.
    open: at("Stok", /^Malzemeler/),
    dialogs: [dialog("Yeni malzeme"), dialog("Süz")],
  },
  {
    name: "Malzeme",
    open: onFirst(opening("Stok", /Beyaz peynir/, /^Malzemeler/), /^Özet/),
    tabs: ["Özet", "Hareketler"],
    dialogs: [
      dialog("Stok düzelt"),
      dialog("Fire yaz"),
      card("Malzeme bilgileri"),
      card("Alış bilgileri"),
    ],
  },
  {
    name: "Mal kabul",
    open: opening("Stok", /A-1024/, /^Mal kabul/),
    dialogs: [dialog("Tedarikçiye iade et"), dialog("Geri al")],
  },
  {
    name: "Yeni mal kabul",
    open: behind("Stok", "Yeni mal kabul", /^Mal kabul/),
  },
  {
    name: "Tedarikçi siparişi",
    open: opening("Stok", /Örnek Gıda/, /^Siparişler/),
  },
  {
    name: "Yeni tedarikçi siparişi",
    open: behind("Stok", "Yeni sipariş", /^Siparişler/),
  },
  {
    name: "Kampanyalar",
    open: { menu: "Kampanyalar" },
    dialogs: [dialog("Yeni kampanya")],
  },
  {
    name: "Müşteriler",
    open: at("Müşteriler", /^Müşteriler/),
    dialogs: [dialog("Yeni müşteri")],
  },
  {
    name: "Borçlu müşteri",
    open: onFirst(opening("Müşteriler", /Burak Koç/, /^Müşteriler/), /^Özet/),
    tabs: ["Özet", "Hesap dökümü", "Adresler", "Siparişler"],
    dialogs: [
      dialog("Tahsil et"),
      card("Bilgiler"),
      card("Fatura ve veresiye"),
      more("Birleştir"),
      more("Sil"),
    ],
  },
  {
    name: "Tedarikçi",
    open: opening("Müşteriler", /Örnek Gıda/, /^Tedarikçiler/),
    tabs: ["Özet", "Hesap dökümü"],
  },
  { name: "Kasa", open: at("Kasa", /^Adisyonlar/) },
  {
    name: "Ödenmiş adisyon",
    open: async (qaPage: QaPage) => {
      const page = asPage(qaPage);
      await at("Kasa", /^Adisyonlar/)(qaPage);
      await openRow(page, /Masa 8.*Ödendi/);
    },
    tabs: ["Özet", "Ödemeler"],
    dialogs: [more("Fatura hazırla"), more("İade et")],
  },
  { name: "Gün sonu yap", open: behind("Kasa", "Gün sonu yap", /^Gün sonu/) },
  {
    name: "Personel",
    open: { menu: "Personel" },
    tabs: ["Çalışanlar", "Ayrılanlar", "Tümü"],
    dialogs: [dialog("Yeni çalışan")],
  },
  { name: "Raporlar", open: { menu: "Raporlar" } },
  ...REPORTS.map((name) => ({
    name: `Rapor: ${name}`,
    open: behind("Raporlar", new RegExp(`^${name}`)),
  })),
  ...PANELS.map(([item, name, ...dialogs]) => ({
    name: `${item}: ${name}`,
    open: at(item, new RegExp(`^${name}`)),
    dialogs: dialogs.map((each) => dialog(each)),
  })),
  ...SETTINGS.map(section),
];
/** What a fast food place has and a restaurant has not. */
const FAST_FOOD: readonly RouteSpec[] = [
  {
    name: "Tezgâh",
    open: { menu: "Satış" },
    dialogs: [
      {
        name: "Hamburger Menü",
        open: async (qaPage) => {
          const page = asPage(qaPage);
          await page.getByRole("radio", { name: "Menüler" }).click();
          await dish(page, "Hamburger Menü").click();
        },
      },
    ],
  },
  {
    name: "Paketler",
    open: { menu: "Paket servis" },
    tabs: ["Hazırlanıyor", "Yolda"],
  },
  {
    name: "Hazırlanan paketler",
    open: at("Paket servis", /^Hazırlanıyor/),
    dialogs: [starting("Kuryeye ver", /^Kuryeye ver/)],
  },
  {
    name: "Yoldaki paket",
    open: opening("Paket servis", /Yolda/, /^Yolda/),
    dialogs: [
      dialog("Teslimat bilgileri", "Teslimat işlemleri", "Teslimat bilgileri"),
      dialog("Mesaj yaz", "Teslimat işlemleri", "Mesaj yaz"),
      dialog("Kuryeyi değiştir", "Teslimat işlemleri", "Kuryeyi değiştir"),
    ],
  },
  {
    name: "Kampanyalar ve damgalar",
    open: { menu: "Kampanyalar" },
    tabs: ["Kampanyalar", "Damga kartları", "Damgası olanlar"],
  },
  {
    name: "Kampanya",
    open: opening("Kampanyalar", /Öğle indirimi/, /^Kampanyalar/),
    dialogs: [card("İndirim"), card("Hangi ürünlerde"), card("Ne zaman")],
  },
  {
    name: "Damga kartları",
    open: at("Kampanyalar", /^Damga kartları/),
    dialogs: [dialog("Yeni damga kartı")],
  },
  {
    name: "Menüler",
    open: at("Menü", /^Menüler/),
    dialogs: [dialog("Yeni menü")],
  },
  { name: "Menü kartı", open: opening("Menü", /Hamburger Menü/, /^Menüler/) },
];
/** What a café shows its own way: its words, its counter beside its tables, its stamps. */
const CAFE: readonly RouteSpec[] = [
  { name: "Kafe: Bugün", open: { menu: "Bugün" } },
  { name: "Kafe: Masalar", open: at("Masalar", /^İç salon/) },
  {
    name: "Kafe: Tezgâh",
    open: { menu: "Satış" },
    dialogs: [
      {
        name: "Espresso",
        open: (page) => dish(asPage(page), "Espresso").click(),
      },
    ],
  },
  {
    name: "Kafe: Masadaki sipariş",
    open: billAt("Masa 1", /^İç salon/, "Brownie", "Hazırlığa gönder"),
    dialogs: [dialog("Ödeme al")],
  },
  { name: "Kafe: Mutfak ekranı", open: behind("Satış", "Mutfak ekranı") },
  {
    name: "Kafe: Damgalar",
    open: { menu: "Kampanyalar" },
    tabs: ["Kampanyalar", "Damga kartları", "Damgası olanlar"],
  },
  {
    name: "Kafe: Müşteri",
    open: opening("Müşteriler", /Ayşe Yılmaz/, /^Müşteriler/),
    tabs: ["Özet", "Damga kartı", "Siparişler"],
  },
  { name: "Kafe: Kasa", open: { menu: "Kasa" } },
  { name: "Kafe: Personel", open: { menu: "Personel" } },
  { name: "Kafe: Raporlar", open: { menu: "Raporlar" } },
];
const PLACES: Readonly<Record<Kind, readonly RouteSpec[]>> = {
  restaurant: RESTAURANT,
  cafe: CAFE,
  fast_food: FAST_FOOD,
};
const places = Object.entries(PLACES) as [Kind, readonly RouteSpec[]][];
/** The same without what only writes. */
const readOnly = RESTAURANT.filter(({ name }) => !WRITING.includes(name)).map(
  (route) => ({ ...route, dialogs: [] })
);

/** Where a tile or a row of Bugün lands: the list its number counts, by how its label begins (`\b` takes "ı" and "ş" for no letters). */
const LANDINGS: readonly (readonly [RegExp, string])[] = [
  // The figures of the bar at the foot, before the tiles whose names begin alike.
  [/^Dolu masa(?=\s|$)/u, "Masalar"],
  [/^Açık (?:adisyon|sipariş) tutarı(?=\s|$)/u, "Kasa"],
  [/^Bugünkü satış(?=\s|$)/u, "Kasa"],
  [/^Kasa (?=[\d•])/u, "Kasa"],
  [/^Veresiye(?=\s|$)/u, "Müşteriler"],
  [/^Açık (?:adisyon|sipariş)(?=,|\s|$)/u, "Masalar"],
  [/^Teslim edilecek paket(?=\s|$)/u, "Paket servis"],
  [/^Beklenen rezervasyon(?=\s|$)/u, "Rezervasyonlar"],
  [/^Vadesi geçen borçlu(?=\s|$)/u, "Müşteriler"],
  [/^Azalan malzeme(?=\s|$)/u, "Stok"],
  // An order's number in a statement; the record is named "Adisyon 1".
  [/^\d+$/u, "Kasa"],
];
/** The labels hold numbers that change with the hour, so they are looked up by their beginning. */
const targetsOf = (kind: Kind): Record<string, string> =>
  new Proxy<Record<string, string>>(
    {},
    {
      get: (_, label) =>
        // The guest awaited in a restaurant's sample; elsewhere a customer with a page.
        kind === "restaurant" && label === "Ayşe Yılmaz"
          ? "Rezervasyonlar"
          : LANDINGS.find(([begins]) => begins.test(String(label)))?.[1],
    }
  );

/** "Kart" is a way to pay beside the word it stands with, as it is alone (qa's own exception). */
const allow = [
  ...DEFAULT_ALLOW,
  /· Kart$/u,
  "Kart alacakları",
  "Yemek kartı",
  /^Damga kart(?:ı|ları)$/u,
  /^Damga kartı (?:için müşteri|kullanın|kullanmak)$/u,
  /^\d+ damga kartı$/u,
  "Yeni damga kartı",
  "Kahve kartı",
  "Burger kartı",
  /^Bankaya yattı: Kart$/u,
  /^Kart: bankaya yatan$/u,
  /^Sil: Kart$/u,
  /^Kart silindi\.$/u,
  /^Sonradan değişmez\. Her kart cihazı/u,
  // What the guests owe for their order; never a customer (TASARIM section 9).
  /^(?:[\d.]+,\d\d TL )?Hesap istendi$/u,
  /^Hesap yazdır$/u,
  /^Hesabı böl$/u,
  // The customer's own account.
  /^Hesap durumu$/u,
];

/** `QA_QUICK=1`: one size and theme, while the screens are being written; it lists no screen. */
const quick =
  process.env["QA_QUICK"] === undefined
    ? { engine: ENGINE }
    : {
        viewports: [{ width: 1280, height: 800 }],
        themes: ["light" as const],
      };

for (const [kind, routes] of places)
  test(`QA gates: ${kind}`, async () => {
    test.setTimeout(30 * 60_000);
    const { app, page } = await launchHost();
    page.setDefaultTimeout(15_000);
    await passFirstStart(page, {
      company: "Demir Lokantası",
      isSample: true,
      kind,
    });
    const qa = defineQa({
      app: { name: PROGRAM.name, surface: "desktop", ...electronHooks(app) },
      allow,
      routes: [...routes],
      ...quick,
    });
    const report = await runQa(page, qa, {
      out: join(REPORTS_FOLDER, `${kind}`),
      checks: ["tour"],
    });
    await app.close();
    assertQaPassed(report);
  });

// Every button of every screen, a few screens at a time: pressing them changes the data, so each
// group starts on a sample of its own. What a button does depends on neither theme nor size.
const GROUP = 5;
for (const [kind, all] of places)
  for (let from = 0; from < all.length; from += GROUP) {
    const group = all.slice(from, from + GROUP);
    test(`QA buttons: ${group.map(({ name }) => name).join(", ")}`, async () => {
      test.setTimeout(30 * 60_000);
      const { app, page } = await launchHost();
      await passFirstStart(page, {
        company: "Demir Lokantası",
        isSample: true,
        kind,
      });
      const qa = defineQa({
        app: { name: PROGRAM.name, surface: "desktop", ...electronHooks(app) },
        engine: ENGINE,
        allow,
        routes: group,
        targets: targetsOf(kind),
        viewports: [{ width: 1280, height: 800 }],
        themes: ["light"],
      });
      const report = await runQa(page, qa, {
        out: join(REPORTS_FOLDER, `buttons-${kind}-${from / GROUP}`),
        checks: ["buttons"],
      });
      await app.close();
      assertQaPassed(report);
    });
  }

// Every field of every dialog, written in the moment it opens: nothing typed is lost.
for (const [kind, all] of places)
  test(`QA typing: ${kind}`, async () => {
    test.setTimeout(30 * 60_000);
    const { app, page } = await launchHost();
    page.setDefaultTimeout(15_000);
    await passFirstStart(page, {
      company: "Demir Lokantası",
      isSample: true,
      kind,
    });
    const qa = defineQa({
      app: { name: PROGRAM.name, surface: "desktop", ...electronHooks(app) },
      engine: ENGINE,
      allow,
      routes: [...all],
      viewports: [{ width: 1280, height: 800 }],
      themes: ["light"],
    });
    const report = await runQa(page, qa, {
      out: join(REPORTS_FOLDER, `typing-${kind}`),
      checks: ["typing"],
    });
    await app.close();
    assertQaPassed(report);
  });

test("QA guided tours", async () => {
  test.setTimeout(10 * 60_000);
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Lokantası", isSample: true });
  const qa = defineQa({
    app: { name: PROGRAM.name, surface: "desktop", ...electronHooks(app) },
    engine: ENGINE,
    allow,
    routes: [{ name: "Bugün", open: (each) => menu(asPage(each), "Bugün") }],
    viewports: [{ width: 1280, height: 800 }],
    themes: ["light"],
    // Every tour Yardım lists, run to its end: a step whose target is not found is a finding.
    tours: {
      open: (each) =>
        asPage(each).getByText("Yardım", { exact: true }).first().click(),
    },
  });
  const report = await runQa(page, qa, {
    out: join(REPORTS_FOLDER, "tours"),
    checks: ["tours"],
  });
  await app.close();
  assertQaPassed(report);
});

test("QA gates of the read-only program", async () => {
  test.setTimeout(30 * 60_000);
  const { app, page } = await launchReadOnlyHost("Demir Lokantası");
  const qa = defineQa({
    app: { name: PROGRAM.name, surface: "desktop", ...electronHooks(app) },
    allow,
    routes: readOnly,
  });
  const report = await runQa(page, qa, {
    out: join(REPORTS_FOLDER, "read-only"),
    // Its buttons are the shell test's: which are greyed, which stay open.
    checks: ["tour"],
  });
  await app.close();
  assertQaPassed(report);
});

// Last: what passed above, for the programs of this engine to leave out of their own runs.
test("QA screen list", () => {
  keepScreenList({
    reports: REPORTS_FOLDER,
    engine: ENGINE,
    program: PROGRAM,
    file: join(ROOT, "qa-screens.json"),
  });
});
