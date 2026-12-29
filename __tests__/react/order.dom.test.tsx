import {
  createEvent,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { OrderView } from "@handijitcom/engine-restaurant";
import { expect, it, vi } from "vitest";

import { openVenue } from "../support/restaurant";
import type { Venue } from "../support/restaurant";
import { click, fill, openProgram, takeBack } from "../support/screen";

const panel = (): HTMLElement =>
  screen.getByRole("complementary", { name: "Adisyon" });
/** What the order says; the panel is drawn anew after "Geri al". */
const inPanel = (text: string): Promise<HTMLElement> =>
  waitFor(() => within(panel()).getByText(text));
/** Presses a line's or the order's "İşlemler" and chooses one. */
const act = async (of: string, item: string): Promise<void> => {
  await click(of);
  fireEvent.click(await screen.findByRole("menuitem", { name: item }));
};
const submit = async (name: string): Promise<void> => {
  const dialog = await screen.findByRole("dialog");
  fireEvent.click(within(dialog).getByRole("button", { name }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
};
const chip = async (name: string | RegExp, role = "radio"): Promise<void> => {
  const dialog = await screen.findByRole("dialog");
  fireEvent.click(await within(dialog).findByRole(role, { name }));
};
/** The arrow in the field "Adet", which also takes a typed number. */
const count = async (key: "ArrowDown" | "ArrowUp"): Promise<void> => {
  fireEvent.keyDown(await screen.findByRole("spinbutton", { name: "Adet" }), {
    key,
  });
};
const kitchenOf = (venue: Venue): string | undefined =>
  venue.rows("kitchen.station").find((row) => row["name"] === "Mutfak")?.id;
const ordersOf = (venue: Venue): readonly OrderView[] =>
  venue
    .read<{ id: string }>("SELECT id FROM restaurant_order ORDER BY no")
    .map(({ id }) => venue.call<OrderView>("orders.get", { order: id }));

it("opens a table with quick presses, sends it and shows it on the plan and in the kitchen", async () => {
  const venue = openVenue();
  venue.table("Masa 1");
  venue.product("Ayran", 3_000, { station: kitchenOf(venue) });
  const slips = vi.fn(() => ({ onBackup: ["Bar"], failed: ["Mutfak"] }));
  await openProgram("Masalar", { venue, slips });
  await click(/^Masa 1/);
  const dish = await screen.findByRole("button", { name: /^Ayran/ });
  // Three presses faster than the first answer: one order, one line of three.
  fireEvent.click(dish);
  fireEvent.click(dish);
  fireEvent.click(dish);
  await waitFor(() => expect(ordersOf(venue)[0]?.total).toBe(9_000));
  expect(ordersOf(venue)).toHaveLength(1);
  await click("Artır: Ayran");
  await waitFor(() => expect(ordersOf(venue)[0]?.total).toBe(12_000));

  // Pressed more often than there are left: the line goes, and comes back with "Geri al".
  const less = screen.getByRole("button", { name: "Azalt: Ayran" });
  for (let press = 0; press < 6; press += 1) fireEvent.click(less);
  await screen.findByText("Ayran silindi.");
  await inPanel("Henüz ürün yok.");
  await takeBack("Ayran silindi.");
  await inPanel("Ayran");
  await click("Mutfağa gönder");
  await waitFor(() => expect(slips).toHaveBeenCalledTimes(1));
  expect(await screen.findByText(/Bar fişi yedek yazıcıdan/)).toBeTruthy();
  expect(screen.getByText(/Mutfak fişi basılamadı/)).toBeTruthy();
});

it("asks a dish its portion, options and note, and a menu its dishes", async () => {
  const venue = openVenue();
  venue.table("Masa 1");
  const cooked = venue.save("catalog.option-group", {
    name: "Pişme",
    min_select: 1,
    max_select: 1,
    options: [
      { name: "Az", effect: "choose" },
      { name: "Çok", effect: "choose" },
    ],
  });
  const extras = venue.save("catalog.option-group", {
    name: "Ekstra",
    min_select: 0,
    max_select: 2,
    options: [
      { name: "Kaşar", effect: "add", price_delta: 1_500 },
      { name: "Küçük boy", effect: "choose", price_delta: -500 },
    ],
  });
  const steak = venue.product("Bonfile", 60_000, {
    option_groups: [cooked.id, extras.id],
    has_portions: true,
    portions: [
      { name: "Tam", price: 60_000 },
      { name: "Yarım", price: 35_000 },
    ],
  });
  const cola = venue.product("Kola", 4_000);
  const lemonade = venue.product("Limonata", 5_000);
  venue.save("catalog.menu", {
    name: "Et Menü",
    group: venue.group(),
    price: 65_000,
    choices: [
      { part: "Yemek", product: steak.id },
      { part: "İçecek", product: cola.id },
      { part: "İçecek", product: lemonade.id, extra: 1_000 },
    ],
  });
  await openProgram("Masalar", { venue });
  await click(/^Masa 1/);
  await click(/^Bonfile/);
  // The engine says what is missing; the dialog stays.
  fireEvent.click(await screen.findByRole("button", { name: "Ekle" }));
  expect(await screen.findByText(/“Pişme” için en az 1 seçim/)).toBeTruthy();
  await chip(/^Yarım/);
  await chip("Az");
  await chip(/^Kaşar \+15,00/, "button").catch(() =>
    chip(/^Kaşar \+/, "checkbox")
  );
  await count("ArrowUp");
  await fill("Mutfağa not", "Sossuz");
  await submit("Ekle");
  await waitFor(() =>
    expect(ordersOf(venue)[0]?.lines[0]).toMatchObject({
      portion: "Yarım",
      note: "Sossuz",
      amount: 73_000,
    })
  );
  await click(/^Et Menü/);
  await chip("Çok");
  await chip(/^Limonata/);
  await submit("Ekle");
  await waitFor(() => expect(ordersOf(venue)[0]?.lines).toHaveLength(2));
  expect(ordersOf(venue)[0]?.lines[1]).toMatchObject({
    unitPrice: 66_000,
    parts: [
      { name: "Bonfile", options: [{ name: "Çok" }] },
      { name: "Limonata" },
    ],
  });
});

it("gives free, makes cheaper, takes back and cancels with a reason", async () => {
  const venue = openVenue();
  venue.table("Masa 1");
  venue.product("Çorba", 10_000);
  venue.product("Pilav", 8_000);
  await openProgram("Masalar", { venue });
  await click(/^Masa 1/);
  await click(/^Çorba/);
  await click(/^Çorba/);
  await click(/^Pilav/);
  await inPanel("Pilav");
  const total = (kurus: number) =>
    waitFor(() => expect(ordersOf(venue)[0]?.total).toBe(kurus));

  await act("İşlemler: Pilav", "İkram et");
  await chip("İşletmenin ikramı");
  await submit("İkram et");
  await total(20_000);
  await act("İşlemler: Pilav", "İkramı kaldır");
  await total(28_000);
  await act("İşlemler: Çorba", "İndirim yap");
  await fill(/^İndirim/, "10");
  await chip("Sürekli müşteri");
  await submit("İndirimi uygula");
  await total(26_000);
  await act("İşlemler: Çorba", "İndirimi kaldır");
  await total(28_000);
  // Off the whole of it: a share follows the order, and nobody is asked why.
  await act("Adisyon işlemleri", "İskonto yap");
  await fill(/^İskonto/, "%10");
  await submit("İskontoyu uygula");
  await total(25_200);
  await inPanel("İskonto (%10)");
  await takeBack("İskonto uygulandı.");
  await total(28_000);
  await act("Adisyon işlemleri", "İskonto yap");
  await fill(/^İskonto/, "28");
  await chip("Personel yemeği");
  await submit("İskontoyu uygula");
  await total(25_200);
  await act("Adisyon işlemleri", "İskontoyu kaldır");
  await total(28_000);
  await takeBack("İskonto kaldırıldı.");
  await total(25_200);
  await act("Adisyon işlemleri", "İskontoyu değiştir");
  const change = await screen.findByRole("dialog");
  expect(
    within(change).getByRole<HTMLInputElement>("textbox", { name: /^İskonto/ })
      .value
  ).toBe("28,00");
  fireEvent.click(within(change).getByRole("button", { name: "Vazgeç" }));
  await act("İşlemler: Pilav", "Fiyatı değiştir");
  await fill(/^Yeni birim fiyat/, "70");
  await chip("Anlaşmalı fiyat");
  await submit("Fiyatı değiştir");
  await waitFor(() =>
    expect(ordersOf(venue)[0]?.lines[1]?.unitPrice).toBe(7_000)
  );

  await click("Mutfağa gönder");
  await screen.findByText("Mutfağa gönderildi.");
  // One is taken back unless more are meant.
  await act("İşlemler: Çorba", "İptal et");
  // Without a reason nothing is taken back.
  const dialog = await screen.findByRole("dialog");
  fireEvent.click(within(dialog).getByRole("button", { name: "İptal et" }));
  expect(await screen.findByText("Bir neden seçin.")).toBeTruthy();
  await chip("Yanlış girildi");
  // What was refused is not said any more once it is put right.
  expect(screen.queryByText("Bir neden seçin.")).toBeNull();
  await submit("İptal et");
  expect(await inPanel("1 adet iptal edildi")).toBeTruthy();

  await act("Adisyon işlemleri", "Adisyon iptali");
  await fill("Açıklama", "Masa kalktı");
  await chip("Müşteri vazgeçti");
  await submit("İptal et");
  await inPanel("Henüz ürün yok.");
  expect(ordersOf(venue)[0]?.status).toBe("cancelled");
  await takeBack("İptal edildi.");
  await inPanel("Pilav");
  expect(ordersOf(venue)[0]?.status).toBe("open");
});

it("holds a course back, writes who serves and marks what is ready as served", async () => {
  const venue = openVenue();
  venue.table("Masa 1");
  venue.product("Kebap", 20_000, { station: kitchenOf(venue) });
  venue.product("Çorba", 8_000);
  const { id: waiter } = venue.save("staff.employee", {
    name: "Ayşe Yılmaz",
    duty: "waiter",
  });
  await openProgram("Masalar", { venue });
  await click(/^Masa 1/);
  await click(/^Kebap/);
  await click(/^Çorba/);
  await inPanel("Çorba");
  await act("İşlemler: Kebap", "Not ve servis sırası");
  await chip("Az pişmiş", "button").catch(() => chip("Az pişmiş", "checkbox"));
  fireEvent.click(await screen.findByRole("combobox", { name: /Servis/ }));
  fireEvent.click(await screen.findByRole("option", { name: "Ana yemek" }));
  fireEvent.click(screen.getByRole("checkbox", { name: /Beklet/ }));
  await submit("Kaydet");
  await click("Mutfağa gönder");
  await click("Ana yemek: Mutfağa gönder");
  await waitFor(() =>
    expect(ordersOf(venue)[0]?.lines[0]).toMatchObject({
      note: "Az pişmiş",
      course: 2,
      status: "sent",
    })
  );

  await click("Mutfak ekranı");
  await screen.findByRole("article", { name: "Masa 1, Mutfak" });
  fireEvent.click(screen.getByRole("radio", { name: "Bar" }));
  expect(await screen.findByText("Hazırlanacak ürün yok.")).toBeTruthy();
  fireEvent.click(screen.getByRole("radio", { name: "Mutfak" }));
  await click("Hazır: Kebap");
  await click("Hepsi servis edildi");
  await takeBack("Servis edildi: hepsi.");
  await screen.findByRole("button", { name: "Servis edildi: Kebap" });
  fireEvent.click(screen.getByRole("link", { name: "Masalar" }));
  await screen.findByRole("button", { name: /^Masa 1.*Siparişi hazır/ });
  await click(/^Masa 1/);
  await click("Hazırlar servis edildi");
  const isMarked = (status: string): Promise<void> =>
    waitFor(() => expect(ordersOf(venue)[0]?.lines[0]?.status).toBe(status));
  await isMarked("served");
  // Pressed by mistake, it is put right on the line itself, long after the message is gone.
  await act("İşlemler: Kebap", "Servis edilmedi");
  await isMarked("ready");
  await click("Hazırlar servis edildi");
  await isMarked("served");

  await act("Adisyon işlemleri", "Kişi, garson, müşteri ve not");
  await fill("Kişi", "3");
  fireEvent.click(await screen.findByRole("combobox", { name: "Garson" }));
  fireEvent.click(await screen.findByRole("option", { name: "Ayşe Yılmaz" }));
  await fill("Not", "Pencere kenarı");
  await submit("Kaydet");
  expect(await screen.findByText(/3 kişi · Ayşe Yılmaz/)).toBeTruthy();
  expect(ordersOf(venue)[0]).toMatchObject({ waiterId: waiter, guests: 3 });
});

it("moves an order, some of its lines and joins two", async () => {
  const venue = openVenue();
  for (const name of ["Masa 1", "Masa 2", "Masa 3"]) venue.table(name);
  venue.product("Çorba", 10_000);
  await openProgram("Masalar", { venue });
  await click(/^Masa 1/);
  await click(/^Çorba/);
  await click(/^Çorba/);
  await inPanel("Çorba");
  const to = async (field: string, name: string): Promise<void> => {
    fireEvent.click(await screen.findByRole("combobox", { name: field }));
    fireEvent.click(await screen.findByRole("option", { name }));
  };
  await act("Adisyon işlemleri", "Masa değiştir");
  await to("Yeni masa", "Masa 2");
  await submit("Masayı değiştir");
  await screen.findByRole("heading", { name: "Masa 2" });

  await act("İşlemler: Çorba", "Başka adisyona taşı");
  await count("ArrowDown");
  await to("Nereye", "Masa 3");
  await submit("Taşı");
  await waitFor(() => expect(ordersOf(venue)).toHaveLength(2));
  expect(ordersOf(venue).map(({ total }) => total)).toEqual([10_000, 10_000]);

  await act("Adisyon işlemleri", "Başka adisyonla birleştir");
  await to("Hangi adisyonla birleştirilsin?", "Masa 3");
  await submit("Birleştir");
  await screen.findByRole("heading", { name: "Masa 3" });
  await waitFor(() =>
    expect(ordersOf(venue).map(({ status }) => status)).toEqual([
      "merged",
      "open",
    ])
  );
});

it("sells at the counter, one order after the other, and searches the menu", async () => {
  const venue = openVenue();
  venue.product("Tost", 9_000, { pinned: true });
  venue.product("İskender", 30_000, { group: venue.group("Kebaplar") });
  await openProgram("Satış", { venue });
  expect(await screen.findByRole("button", { name: /^Tost/ })).toBeTruthy();
  fireEvent.click(await screen.findByRole("radio", { name: "Paket" }));
  await click(/^Tost/);
  await click("Yeni sipariş");
  await screen.findByRole("radio", { name: "Burada" });
  fireEvent.change(await screen.findByRole("combobox", { name: "Ürün ara" }), {
    target: { value: "ISKEN" },
  });
  await click(/^İskender/);
  await waitFor(() =>
    expect(ordersOf(venue).map(({ kind }) => kind)).toEqual([
      "takeaway",
      "counter",
    ])
  );
  fireEvent.click(await screen.findByRole("radio", { name: /^Sipariş 1/ }));
  expect(await inPanel("Tost")).toBeTruthy();
});

/** The keyboard's own clock: how fast the machine runs the test says nothing of the hand. */
let keyClock = 1_000_000;
const pressAfter = (ms: number, key: string, onto: Element): void => {
  keyClock += ms;
  const event = createEvent.keyDown(onto, { key });
  Object.defineProperty(event, "timeStamp", { value: keyClock });
  fireEvent(onto, event);
};
/** Keys as a barcode reader sends them: a burst, then Enter. */
const scan = (code: string, onto: Element = document.body): void => {
  for (const [index, key] of [...code, "Enter"].entries())
    pressAfter(index === 0 ? 500 : 5, key, onto);
};

it("sells by barcode and by Enter in the search", async () => {
  const venue = openVenue();
  venue.table("Masa 1");
  venue.product("Ayran", 3_000);
  venue.product("Kola", 4_000);
  venue.product("Kola Zero", 4_500);
  venue.product("Şişe Su", 2_000, { barcode: "8690000000012" });
  await openProgram("Masalar", { venue });
  await click(/^Masa 1/);
  await screen.findByRole("button", { name: /^Ayran/ });
  const total = (): number | undefined => ordersOf(venue)[0]?.total;
  scan("8690000000012");
  await waitFor(() => expect(total()).toBe(2_000));
  scan("8690000000999");
  await screen.findByText("“8690000000999” bulunamadı.");

  const search = screen.getByPlaceholderText<HTMLInputElement>("Ürün ara");
  const type = (text: string): void => {
    fireEvent.change(search, { target: { value: text } });
    fireEvent.keyDown(search, { key: "Enter" });
  };
  type("ayr");
  await waitFor(() => expect(total()).toBe(5_000));
  expect(search.value).toBe("");
  // Two colas: nothing is guessed.
  type("kola");
  expect(search.value).toBe("kola");
  type("8690000000012");
  await waitFor(() => expect(total()).toBe(7_000));
  expect(search.value).toBe("");

  // A code read over an open dialog is not lost silently.
  await act("Adisyon işlemleri", "İskonto yap");
  await screen.findByRole("dialog");
  scan("8690000000012");
  await screen.findByText(/eklenmedi; önce açık pencereyi/);
  expect(total()).toBe(7_000);
  await click("Vazgeç");

  // Nor one read with the keyboard in the customer's box, which keeps what it held.
  await act("Adisyon işlemleri", "Kişi, garson, müşteri ve not");
  const customer = await screen.findByRole("combobox", { name: /^Müşteri/ });
  customer.focus();
  scan("8690000000999", customer);
  await screen.findByText(/^8690000000999 eklenmedi/);
  expect(customer).toHaveProperty("value", "");
  expect(total()).toBe(7_000);
});

it("adds as many as the number typed before the product", async () => {
  const venue = openVenue();
  venue.table("Masa 1");
  venue.product("Ayran", 3_000);
  venue.product("Şişe Su", 2_000, { barcode: "8690000000012" });
  await openProgram("Masalar", { venue });
  await click(/^Masa 1/);
  const dish = await screen.findByRole("button", { name: /^Ayran/ });
  const total = (): number | undefined => ordersOf(venue)[0]?.total;
  /** A key as a person presses it, well after the one before. */
  const press = (key: string): void => pressAfter(200, key, document.body);
  press("0");
  expect(screen.queryByText(/^Sıradaki üründen/)).toBeNull();
  press("1");
  press("2");
  await screen.findByText("Sıradaki üründen 12 adet");
  press("Backspace");
  press("0");
  await screen.findByText("Sıradaki üründen 10 adet");
  fireEvent.click(dish);
  await waitFor(() => expect(total()).toBe(30_000));
  expect(screen.queryByText(/^Sıradaki üründen/)).toBeNull();
  // The next one is one again.
  fireEvent.click(dish);
  await waitFor(() => expect(total()).toBe(33_000));

  // The reader's digits are a code; the number typed before them is for what it reads.
  press("3");
  scan("8690000000012");
  await waitFor(() => expect(total()).toBe(39_000));

  // Given up with the button, with Escape, and never read from a field.
  press("4");
  await click("Vazgeç");
  press("5");
  press("Escape");
  pressAfter(200, "7", screen.getByPlaceholderText("Ürün ara"));
  expect(screen.queryByText(/^Sıradaki üründen/)).toBeNull();
  fireEvent.click(dish);
  await waitFor(() => expect(total()).toBe(42_000));
});
