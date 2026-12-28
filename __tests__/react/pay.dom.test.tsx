import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { OrderView } from "@handijitcom/engine-restaurant";
import { expect, it, vi } from "vitest";

import { openVenue } from "../support/restaurant";
import type { Venue } from "../support/restaurant";
import { click, fill, openProgram } from "../support/screen";

const inDialog = async () => within(await screen.findByRole("dialog"));
const press = async (name: string | RegExp): Promise<void> => {
  fireEvent.click(await (await inDialog()).findByRole("button", { name }));
};
const submit = async (name: string): Promise<void> => {
  await press(name);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
};
const chip = async (name: string | RegExp): Promise<void> => {
  fireEvent.click(await (await inDialog()).findByRole("radio", { name }));
};
const choose = async (box: string | RegExp, option: string): Promise<void> => {
  fireEvent.click(await screen.findByRole("combobox", { name: box }));
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const more = async (name: string): Promise<void> => {
  fireEvent.keyDown(await screen.findByRole("spinbutton", { name }), {
    key: "ArrowUp",
  });
};
const menu = async (item: string): Promise<void> => {
  await click("Diğer işlemler");
  fireEvent.click(await screen.findByRole("menuitem", { name: item }));
};
const tab = async (name: string): Promise<void> => {
  fireEvent.click(await screen.findByRole("tab", { name: new RegExp(name) }));
};
const ordersOf = (venue: Venue): readonly OrderView[] =>
  venue
    .read<{ id: string }>("SELECT id FROM restaurant_order ORDER BY no")
    .map(({ id }) => venue.call<OrderView>("orders.get", { order: id }));
/** The order of a dish at the counter, paid with a tender's kind. */
const paid = (
  venue: Venue,
  price: number,
  kind = "cash",
  more = {},
  card = {}
) => {
  const { order } = venue.call<{ order: OrderView }>("orders.line.add", {
    order: null,
    open: { kind: "counter" },
    line: { product: venue.product("Köfte", price, card).id, qty: 20_000 },
  });
  const tender = venue
    .call<readonly { id: string; kind: string }[]>("treasury.tenders")
    .find((each) => each.kind === kind);
  venue.call("billing.pay", {
    order: order.id,
    payments: [{ tender: tender?.id, amount: order.due }],
    ...more,
  });
  return order.id;
};

it("divides a table's bill between two, one in cash and one by card with a tip, in few clicks", async () => {
  const venue = openVenue();
  venue.table("Masa 1");
  venue.product("Kebap", 40_000);
  const till = vi.fn(() => ({ hasPrinter: true, error: null }));
  await openProgram("Masalar", { venue, till });
  await click(/^Masa 1/);
  await click(/^Kebap/);
  await click("Mutfağa gönder");
  await click("Hesap yazdır");
  await waitFor(() =>
    expect(till).toHaveBeenCalledWith("bill", expect.any(String))
  );
  // A2: at most seven clicks from the open order.
  await click("Ödeme al");
  await chip("Kişiye göre");
  await choose(/^2\. ödeme/, "Kart");
  const [, tip] = await (
    await inDialog()
  ).findAllByRole("textbox", { name: "Bahşiş" });
  fireEvent.change(tip as HTMLElement, { target: { value: "50" } });
  expect(screen.getByText(/Bahşiş ciroya girmez/)).toBeTruthy();
  await submit("Ödemeyi al");
  await screen.findByText("Ödeme alındı, sipariş kapandı.");
  await screen.findByRole("heading", { name: "Masalar" });
  expect(ordersOf(venue)[0]).toMatchObject({
    status: "paid",
    total: 40_000,
    tips: 5_000,
  });
  expect(till).toHaveBeenCalledWith("drawer");
  expect(venue.read("SELECT share, amount FROM restaurant_payment")).toEqual([
    { share: "1. kişi", amount: 20_000 },
    { share: "2. kişi", amount: 20_000 },
  ]);
});

it("takes some dishes first and the rest later, with the change to give back", async () => {
  const venue = openVenue();
  venue.product("Tost", 9_000);
  venue.product("Çay", 2_000);
  const till = vi.fn(() => ({ hasPrinter: false, error: null }));
  await openProgram("Satış", { venue, till });
  await click(/^Tost/);
  await click(/^Çay/);
  await click(/^Çay/);
  await click("Ödeme al");
  await chip("Ürüne göre");
  await more("Ödenen adet: Çay");
  await screen.findByText(/hesapta açık kalır/);
  await submit("Ödemeyi al");
  await screen.findByText(/Ödeme alındı\. Kalan/);
  expect(ordersOf(venue)[0]).toMatchObject({ paid: 2_000, due: 11_000 });

  await click("Ödeme al");
  await fill(/^1\. ödeme/, "200");
  await submit("Ödemeyi al");
  const message = await screen.findByText(/Para üstü .*90,00/);
  expect(ordersOf(venue)[0]?.status).toBe("paid");
  // The screen is ready for the next guest.
  await screen.findByRole("radio", { name: "Paket" });
  // No printer is chosen for the till: the slip is shown to be printed.
  fireEvent.click(
    within(message.closest("[role=status]") as HTMLElement).getByRole(
      "button",
      { name: "Dökümü yazdır" }
    )
  );
  await screen.findByRole("heading", { name: /^Ödeme dökümü/ });
});

it("writes a debt to a customer added on the spot, asks why past the limit, and collects it", async () => {
  const venue = openVenue();
  venue.product("Döner", 60_000);
  await openProgram("Satış", { venue });
  await click(/^Döner/);
  await click("Ödeme al");
  await choose(/^1\. ödeme/, "Veresiye");
  await press("Yeni müşteri");
  const [, card] = await screen.findAllByRole("dialog");
  fireEvent.change(
    within(card as HTMLElement).getByRole("textbox", { name: /^Ad/ }),
    { target: { value: "Ayşe Yılmaz" } }
  );
  fireEvent.click(
    within(card as HTMLElement).getByRole("button", { name: "Kaydet" })
  );
  await waitFor(() => expect(screen.getAllByRole("dialog")).toHaveLength(1));
  const [customer] = venue.rows("party.contact");
  venue.save(
    "party.contact",
    { name: "Ayşe Yılmaz", kind: "customer", credit_limit: 50_000 },
    customer
  );
  await press("Ödemeyi al");
  await screen.findByText(/Veresiye limiti/);
  await chip("Ödeme sözü verildi");
  await submit("Ödemeyi al");
  expect(ordersOf(venue)[0]).toMatchObject({
    status: "paid",
    contactName: "Ayşe Yılmaz",
  });

  fireEvent.click(screen.getByRole("link", { name: "Müşteriler" }));
  await tab("Borçlular");
  fireEvent.click(await screen.findByText("Ayşe Yılmaz"));
  await screen.findByText("Açık borçlar");
  await click("Tahsil et");
  await fill(/Tutar/, "250");
  await submit("Tahsil et");
  await waitFor(() =>
    expect(venue.rows("party.contact")[0]).toMatchObject({ balance: 35_000 })
  );
  await tab("Siparişler");
  fireEvent.click(await screen.findByText("Sipariş 1"));
  await screen.findByText(/Kalan borç/);
});

it("puts a payment right, gives a dish back and cuts the invoice of a paid order", async () => {
  const venue = openVenue();
  const order = paid(venue, 15_000);
  venue.save("party.contact", {
    name: "Deniz Ltd.",
    kind: "customer",
    tax_number: "1234567890",
    tax_office: "Kadıköy",
    address: "Moda Cad. 1",
    district: "Kadıköy",
    city: "İstanbul",
  });
  await openProgram("Kasa", { venue });
  fireEvent.click(await screen.findByText("Sipariş 1"));
  await tab("Ödemeler");
  await click(/^Türünü düzelt/);
  await chip("Kart");
  await fill(/^Neden/, "Kartla ödendi");
  await submit("Düzelt");
  await screen.findByText(/geri alındı/);

  await menu("Fatura hazırla");
  await choose(/^Müşteri/, "Deniz Ltd.");
  await press("Taslağı hazırla");
  await click("Faturayı kes");
  await screen.findByText("Fatura kesildi.");
  expect(venue.rows("billing.invoice")[0]).toMatchObject({ payable: 30_000 });

  await menu("Faturayı iptal et");
  await press("Faturayı iptal et");
  await screen.findByText("Fatura iptal edildi.");
  expect(venue.rows("billing.invoice")[0]).toMatchObject({
    status: "cancelled",
  });
  fireEvent.click(screen.getByRole("link", { name: "Kasa" }));
  fireEvent.click(await screen.findByText("Sipariş 1"));
  await menu("Fatura hazırla");
  // The customer the first one brought went with it.
  await choose(/^Müşteri/, "Deniz Ltd.");
  await press("Taslağı hazırla");
  await click("Faturayı kes");
  await screen.findByText("Fatura kesildi.");

  fireEvent.click(screen.getByRole("link", { name: "Kasa" }));
  fireEvent.click(await screen.findByText("Sipariş 1"));
  await menu("İade et");
  await more("İade adedi: Köfte");
  await screen.findByText(/İade tutarı/);
  await chip("Kart");
  await chip("Müşteri beğenmedi").catch(() => chip(/./));
  await submit("İade et");
  await screen.findByRole("heading", { name: "İade 2" });
  expect(venue.call("orders.detail", { order })).toMatchObject({
    refunds: [{ total: -15_000 }],
  });
  await menu("İade faturası hazırla");
  await click("Faturayı kes");
  await screen.findByText("Fatura kesildi.");
});

it("writes the till's own movements, takes one back, opens the drawer and shares the tips", async () => {
  const venue = openVenue();
  paid(venue, 10_000);
  venue.save("staff.employee", { name: "Ali Kaya", duty: "waiter" });
  venue.save("staff.employee", { name: "Can Demir", duty: "waiter" });
  const { order } = venue.call<{ order: OrderView }>("orders.line.add", {
    order: null,
    line: { product: venue.product("Çorba", 5_000).id },
  });
  const [cash] = venue.call<readonly { id: string }[]>("treasury.tenders");
  venue.call("billing.pay", {
    order: order.id,
    payments: [{ tender: cash?.id, amount: 5_000, tip: 3_000 }],
  });
  venue.call("core.settings.save", {
    key: "devices.drawer",
    value: { host: "192.168.1.50", port: 9_100 },
  });
  const till = vi.fn(() => ({ hasPrinter: true, error: null }));
  await openProgram("Kasa", { venue, till });
  await tab("Kasa hareketleri");
  await screen.findByText(/dağıtılacak bahşiş/);
  await click("Kasa giriş ve çıkış");
  await fill(/^Tutar/, "40");
  await fill(/^Açıklama/, "Manav");
  await submit("Kaydet");
  await click(/^Geri al: Gider/);
  await fill(/Neden/, "Yanlış yazıldı");
  await submit("Geri al");
  await screen.findByText(/Gider \(geri alındı\)/);
  await click("Çekmeceyi aç");
  await chip("Para bozma");
  await submit("Aç");
  expect(till).toHaveBeenCalledWith("drawer");

  await tab("Bahşiş dağıtımı");
  await click("Bahşişi dağıt");
  await chip("Çalışma süresine göre");
  await fill("Çalıştığı saat: Ali Kaya", "8");
  await fill("Çalıştığı saat: Can Demir", "4");
  await submit("Dağıt");
  await screen.findByText("Ali Kaya");
  expect(
    venue.read("SELECT amount FROM restaurant_tip_share ORDER BY amount")
  ).toEqual([{ amount: 1_000 }, { amount: 2_000 }]);
  await click("Geri al: Can Demir");
  await fill(/Neden/, "Erken çıktı");
  await submit("Geri al");
  await screen.findByText("Can Demir (geri alındı)");
});

it("finds a card by its phone, joins two and removes one without movements", async () => {
  const venue = openVenue();
  venue.save("party.contact", {
    name: "Ece Ak",
    kind: "customer",
    phone: "0532 111 22 33",
  });
  venue.save("party.contact", { name: "Ece Akın", kind: "customer" });
  await openProgram("Müşteriler", { venue });
  await screen.findByText("Ece Akın");
  fireEvent.change(
    await screen
      .findByRole("searchbox")
      .catch(() => screen.getByRole("combobox", { name: /ara/ })),
    {
      target: { value: "0532 111" },
    }
  );
  await waitFor(() => expect(screen.queryByText("Ece Akın")).toBeNull());
  fireEvent.click(await screen.findByText("Ece Ak"));
  await menu("Birleştir");
  await choose("Birleştirilecek kayıt", "Ece Akın");
  await screen.findByText("Birleştirmeden önce kontrol edin");
  await screen.findByText("Kalan kayıt: Ece Ak. Kapanan kayıt: Ece Akın.");
  // Not yet said to be sure: nothing is joined, and the dialog says what is missing.
  fireEvent.click(screen.getByRole("button", { name: "Birleştir" }));
  await screen.findByText("Taşınacakları kontrol edip onaylayın.");
  fireEvent.click(screen.getByRole("checkbox", { name: /Kontrol ettim/ }));
  await submit("Birleştir");
  await screen.findByText("İki kayıt birleştirildi.");
  screen.getByRole("button", { name: "Geri al" });
  await waitFor(() => expect(venue.rows("party.contact")).toHaveLength(1));
  await menu("Sil");
  await press("Kaydı sil");
  await screen.findByText("Kayıt silindi.");
  await waitFor(() => expect(venue.rows("party.contact")).toHaveLength(0));
});

it("makes two cards one and takes it back from the menu of the one that stayed", async () => {
  const venue = openVenue();
  for (const name of ["Ayşe Yılmaz", "Ayşe Yılmz"])
    venue.save("party.contact", { name, kind: "customer" });
  await openProgram("Müşteriler", { venue });
  fireEvent.click(await screen.findByText("Ayşe Yılmaz"));
  await screen.findByText("Hesap durumu");
  await click("Diğer işlemler");
  await screen.findByRole("menuitem", { name: "Birleştir" });
  expect(
    screen.queryByRole("menuitem", { name: "Birleştirmeyi geri al" })
  ).toBeNull();
  fireEvent.click(screen.getByRole("menuitem", { name: "Birleştir" }));
  await choose(/^Birleştirilecek kayıt/, "Ayşe Yılmz");
  fireEvent.click(await screen.findByRole("checkbox", { name: /Kontrol/ }));
  await submit("Birleştir");
  await screen.findByText("İki kayıt birleştirildi.");
  expect(venue.rows("party.contact")).toHaveLength(1);

  await menu("Birleştirmeyi geri al");
  await screen.findByText(/Ayşe Yılmz yeniden açılır/);
  await press("Birleştirmeyi geri al");
  await screen.findByText(/Birleştirme geri alındı, Ayşe Yılmz/);
  // The message of the merge offers nothing any more.
  await waitFor(() =>
    expect(screen.queryByText("İki kayıt birleştirildi.")).toBeNull()
  );
  expect(venue.rows("party.contact")).toHaveLength(2);
});

it("says why the payment does not open when the ways to pay cannot be read", async () => {
  const venue = openVenue();
  venue.table("Masa 1");
  venue.product("Kebap", 40_000);
  let isBroken = true;
  await openProgram("Masalar", {
    venue,
    until: (channel) =>
      isBroken && channel === "treasury.tenders"
        ? Promise.reject(new Error("no answer"))
        : undefined,
  });
  await click(/^Masa 1/);
  await click(/^Kebap/);
  await click("Ödeme al");
  await screen.findByText("Bilgiler okunamadı. Yeniden deneyin.");
  isBroken = false;
  await click("Ödeme al");
  await inDialog();
});

it("asks why a dish has no VAT as its invoice is issued", async () => {
  const venue = openVenue();
  paid(venue, 15_000, "cash", {}, { vat_rate: 0 });
  venue.save("party.contact", { name: "Deniz Ltd.", kind: "customer" });
  await openProgram("Kasa", { venue });
  fireEvent.click(await screen.findByText("Sipariş 1"));
  await menu("Fatura hazırla");
  await choose(/^Müşteri/, "Deniz Ltd.");
  await press("Taslağı hazırla");
  await click("Faturayı kes");
  fireEvent.click(
    await (
      await inDialog()
    ).findByRole("combobox", { name: /KDV istisna kodu/ })
  );
  fireEvent.click(await screen.findByRole("option", { name: /^335/ }));
  await submit("Faturayı kes");
  await screen.findByText("Fatura kesildi.");
  expect(venue.rows("billing.invoice")[0]).toMatchObject({
    number: expect.any(String),
  });
});
