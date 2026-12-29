import type { DeliveryView, OrderAnswer } from "@handijitcom/engine-restaurant";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { shop, TL } from "../support/shop";
import type { Shop } from "../support/shop";
import { click, fill, openProgram, takeBack } from "../support/screen";

const inDialog = async () => within(await screen.findByRole("dialog"));
const press = async (name: string | RegExp): Promise<void> => {
  fireEvent.click(await (await inDialog()).findByRole("button", { name }));
};
const submit = async (name: string): Promise<void> => {
  await press(name);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
};
const chip = async (name: string | RegExp): Promise<void> => {
  fireEvent.click(await screen.findByRole("radio", { name }));
};
const choose = async (box: string | RegExp, option: string | RegExp) => {
  fireEvent.click(await screen.findByRole("combobox", { name: box }));
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const tab = async (name: string): Promise<void> => {
  fireEvent.click(await screen.findByRole("tab", { name: new RegExp(name) }));
};
const item = async (menu: string | RegExp, name: string): Promise<void> => {
  await click(menu);
  fireEvent.click(await screen.findByRole("menuitem", { name }));
};
const packets = (place: Shop): readonly DeliveryView[] =>
  place.call<{ rows: readonly DeliveryView[] }>("delivery.list", {}).rows;

it("takes an order by phone, gives it to the courier and closes their account (A5)", async () => {
  const place = shop();
  place.product("Pide", 250 * TL, {
    station: place.rows("kitchen.station")[0]?.id,
  });
  place.zone("Merkez", ["Moda"], {
    min_order: 300 * TL,
    fee: 20 * TL,
    eta_min: 40,
  });
  place.customer("Zeki Ak", "0532 999 88 77");
  const till = vi.fn(() => ({ hasPrinter: true, error: null }));
  await openProgram("Paket servis", { venue: place, till });
  await click("Yeni paket sipariş");
  // Nobody is chosen yet: the dish says what is missing.
  await click(/^Pide/);
  await screen.findByText("Müşteriyi seçin.");
  const customer = await screen.findByRole("combobox", { name: /^Müşteri/ });
  fireEvent.click(customer);
  await screen.findByRole("option", { name: "Zeki Ak" });
  fireEvent.change(customer, {
    target: { value: "0532 111 22 33" },
  });
  await waitFor(() =>
    expect(screen.queryByRole("option", { name: "Zeki Ak" })).toBeNull()
  );
  await click("Yeni müşteri");
  expect(
    (
      await (
        await inDialog()
      ).findByRole<HTMLInputElement>("textbox", {
        name: /^Telefon/,
      })
    ).value
  ).toMatch(/532 111 22 33/);
  fireEvent.change(
    (await inDialog()).getByRole("textbox", { name: /^Ad(?!r)/ }),
    { target: { value: "Ayşe Yılmaz" } }
  );
  await submit("Kaydet");
  await click("Yeni adres");
  await fill(/^Mahalle/, "Moda");
  await fill(/^Adres(?! )/, "Çiçek Sok. No 5");
  await submit("Kaydet");
  await screen.findByText(/En az 300,00/);
  await click(/^Pide/);
  await screen.findByText(/en az 300,00.*50,00.*eksik/);
  await screen.findByText("Teslimat ücreti");
  await click("Mutfağa gönder");
  await click("Adres fişi yazdır");
  await waitFor(() =>
    expect(till).toHaveBeenCalledWith("address-slip", expect.any(String))
  );
  expect(packets(place)).toMatchObject([
    { status: "preparing", total: 270 * TL, channel: "Telefon" },
  ]);

  await click("Kuryeye ver");
  await press("Yeni kurye");
  const [, card] = await screen.findAllByRole("dialog");
  fireEvent.change(
    within(card as HTMLElement).getByRole("textbox", { name: /^Ad/ }),
    { target: { value: "Can Kurye" } }
  );
  fireEvent.click(
    within(card as HTMLElement).getByRole("button", { name: "Kaydet" })
  );
  await waitFor(() => expect(screen.getAllByRole("dialog")).toHaveLength(1));
  await submit("Kuryeye ver");
  await screen.findByText(/Kurye Can Kurye/);
  await item("Teslimat işlemleri", "Mesaj yaz");
  await screen.findByDisplayValue(/270,00/);
  await press("Vazgeç");
  await click("Teslim edildi");
  await submit("Ödemeyi al");
  await screen.findByRole("heading", { name: "Paket servis" });
  expect(packets(place)).toMatchObject([{ status: "delivered", due: 0 }]);
  expect(till).not.toHaveBeenCalledWith("drawer");

  await tab("Kuryedeki para");
  await click("Parayı teslim al: Can Kurye");
  await fill(/^Teslim edilen nakit/, "250");
  await screen.findByText(/20,00.*eksik/);
  await submit("Parayı teslim al");
  await screen.findByText("Bugün teslim alınan paralar");
  await click("Yazdır: Can Kurye");
  await waitFor(() =>
    expect(till).toHaveBeenCalledWith("courier-statement", expect.any(String))
  );
  await click("Geri al: Can Kurye");
  await fill(/^Neden/, "Yanlış sayıldı");
  await submit("Geri al");
  await screen.findByText("Geri alındı");
  expect(place.couriers().couriers).toMatchObject([
    { cash: 270 * TL, delivered: 1 },
  ]);
  await click("Para üstü ver: Can Kurye");
  await fill(/^Tutar/, "0");
  await press("Ver");
  await (await inDialog()).findByText("Tutarı yazın.");
});

it("sends two together, changes where one goes, and takes one that came back", async () => {
  const place = shop();
  const { id: ayse } = place.customer("Ayşe Yılmaz");
  const { id: veli } = place.customer("Veli Kaya", "0532 111 22 44");
  const { id: home } = place.address(ayse);
  const { id: other } = place.address(veli, "Suadiye");
  place.address(ayse, "Fikirtepe", { label: "İş" });
  place.courier("Can Kurye");
  place.courier("Ece Kurye");
  const orders = [
    place.bring(ayse, { address: home }),
    place.bring(veli, { address: other }),
  ].map(({ id }) => id);
  for (const order of orders) place.call("orders.send", { order });
  place.zone("Merkez", ["Moda"], { fee: 30 * TL });
  await openProgram("Paket servis", { venue: place });
  await tab("Hazırlanıyor");
  await click("Kuryeye ver: Ayşe Yılmaz");
  await chip("Ece Kurye");
  await press(/Veli Kaya$/);
  await submit("Kuryeye ver");
  expect(packets(place).map(({ courier }) => courier)).toEqual([
    "Ece Kurye",
    "Ece Kurye",
  ]);
  await tab("Yolda");
  fireEvent.click(await screen.findByText("Ayşe Yılmaz"));
  await item("Teslimat işlemleri", "Teslimat bilgileri");
  await choose("Adres", /Fikirtepe/);
  await screen.findByText("Bölge dışına neden gidiyor");
  await chip("Sürekli müşteri");
  await fill("Teslimat ücreti", "15");
  await fill("Kaç dakikada", "50");
  await submit("Kaydet");
  await screen.findByText(/Fikirtepe/);
  expect(place.delivery(orders[0] as string)).toMatchObject({
    total: 215 * TL,
    zone: null,
  });
  await item("Teslimat işlemleri", "Teslimat bilgileri");
  await fill("Kaç dakikada", "60");
  await submit("Kaydet");
  await takeBack("Teslimat bilgileri kaydedildi.");
  await screen.findByText(/^Geri alındı/);
  await item("Teslimat işlemleri", "Geri döndü");
  await screen.findByText("Döndü");
  expect(place.delivery(orders[0] as string).status).toBe("returned");
});

it("brings what was paid before, and hands over one that is fetched", async () => {
  const place = shop();
  const { id: ayse } = place.customer("Ayşe Yılmaz");
  const { id: address } = place.address(ayse);
  const { id: courier } = place.courier("Can Kurye");
  const paid = place.bring(ayse, { address }).id;
  const fetched = place.bring(ayse, {}, { kind: "pickup" }).id;
  for (const order of [paid, fetched]) place.call("orders.send", { order });
  place.call("billing.pay", {
    order: paid,
    payments: [{ tender: place.tender("card"), amount: 200 * TL }],
  });
  place.call("delivery.out", { orders: [paid], courier });
  const till = vi.fn(() => ({ hasPrinter: true, error: null }));
  await openProgram("Paket servis", { venue: place, till });
  await tab("Hazırlanıyor");
  await click("Müşteri aldı: Ayşe Yılmaz");
  await submit("Ödemeyi al");
  await screen.findByText("Teslim alındı.");
  expect(till).toHaveBeenCalledWith("drawer");
  await tab("Yolda");
  const name = await screen.findByText("Ayşe Yılmaz");
  // Paid before: nothing is left to be taken at the door.
  const { cellIndex } = screen.getByRole<HTMLTableCellElement>("columnheader", {
    name: /^Alınacak/,
  });
  expect(name.closest("tr")?.cells[cellIndex]?.textContent).toBe("–");
  fireEvent.click(name);
  await item("Teslimat işlemleri", "Adres fişi yazdır");
  await waitFor(() =>
    expect(till).toHaveBeenCalledWith("address-slip", expect.any(String))
  );
  await click("Teslim edildi");
  await waitFor(() => expect(place.delivery(paid).status).toBe("delivered"));
  await tab("Teslim edildi");
  fireEvent.click(
    (await screen.findAllByText("Ayşe Yılmaz"))[0] as HTMLElement
  );
  await click("Ödeme, iade ve fatura");
  await screen.findByRole("tab", { name: /Ödemeler/ });
});

it("writes a zone and what is done outside of them", async () => {
  const place = shop();
  place.product("Pide", 250 * TL);
  await openProgram("Paket servis", { venue: place });
  await tab("Teslimat bölgeleri");
  await click("Yeni bölge");
  await fill(/^Ad/, "Merkez");
  await fill(/^Teslimat ücreti/, "35");
  await press(/ekle/i);
  await fill(/Mahalle/, "Moda");
  await submit("Kaydet");
  await screen.findByText("Moda");
  expect(place.rows("delivery.zone")).toMatchObject([
    { fee: 35 * TL, neighborhoods: [{ name: "Moda" }] },
  ]);
  await tab("Kurallar");
  await chip("Siparişi alma");
  await click("Kaydet");
  await screen.findByText(/kaydedildi/i);
  const { id: contact } = place.customer("Ali Kaya");
  place.address(contact, "Fikirtepe");
  await tab("Yeni");
  const [add] = await screen.findAllByRole("button", {
    name: "Yeni paket sipariş",
  });
  fireEvent.click(add as HTMLElement);
  await choose(/^Müşteri/, "Ali Kaya");
  await screen.findByText(/sipariş alınmaz/);
});

it("keeps a customer's addresses on their card", async () => {
  const place = shop();
  place.customer("Ali Kaya");
  await openProgram("Müşteriler", { venue: place });
  fireEvent.click(await screen.findByText("Ali Kaya"));
  await tab("Adresler");
  await click("Yeni adres");
  await fill(/^Adres(?! )/, "Lale Sok. 3");
  await submit("Kaydet");
  await screen.findByText(/Lale Sok\. 3/);
});

it("adds what the customer on the phone ordered last", async () => {
  const place = shop();
  const pide = place.product("Pide", 250 * TL);
  const soup = place.product("Çorba", 90 * TL);
  const guest = place.customer("Zeki Ak", "0532 999 88 77");
  const { order } = place.call<OrderAnswer>("orders.line.add", {
    order: null,
    open: { kind: "counter", contactId: guest.id },
    line: { product: pide.id, qty: 20_000 },
  });
  place.call("orders.line.add", {
    order: order.id,
    line: { product: soup.id },
  });
  place.call("catalog.sold-out.set", { product: soup.id, soldOut: true });
  await openProgram("Paket servis", { venue: place });
  await click("Yeni paket sipariş");
  await chip("Gel al");
  await choose(/^Müşteri/, "Zeki Ak");
  await screen.findByText(/^Son siparişi \(.*\): 2 x Pide, 1 x Çorba$/);
  await click("Aynısını ekle");
  await screen.findByText("Şu an satışta olmayanlar: Çorba");
  const orders = () =>
    place.read<{ id: string }>(
      "SELECT id FROM restaurant_order WHERE kind = 'pickup' AND deleted_at IS NULL"
    );
  expect(orders()).toHaveLength(1);
  // Taken back, the order it opened is gone and the page asks again.
  await takeBack("Son sipariş eklendi.");
  await waitFor(() => expect(orders()).toHaveLength(0));
  await chip("Gel al");
  await choose(/^Müşteri/, "Zeki Ak");
  await click("Aynısını ekle");
  await waitFor(() => expect(orders()).toHaveLength(1));
  await item("Adisyon işlemleri", "Müşterinin son siparişini ekle");
  await waitFor(() =>
    expect(
      place.call<OrderAnswer["order"]>("orders.get", { order: orders()[0]?.id })
        .total
    ).toBe(1000 * TL)
  );
  await takeBack("Son sipariş eklendi.");
  await waitFor(() =>
    expect(
      place.call<OrderAnswer["order"]>("orders.get", { order: orders()[0]?.id })
        .total
    ).toBe(500 * TL)
  );
});

it("says on Bugün which packets are late, the one promised first before the others", async () => {
  const place = shop({ at: "2026-12-22T12:00" });
  const names = ["Ayşe Yılmaz", "Veli Kaya"];
  // The one ordered first is promised last.
  for (const [index, minutes] of [40, 20].entries()) {
    const { id } = place.customer(
      names[index] as string,
      `0532 111 22 4${String(index)}`
    );
    const order = place.bring(id, { address: place.address(id).id }).id;
    place.call("delivery.update", { order, minutes });
    place.call("orders.send", { order });
  }
  place.at("2026-12-22T13:00");
  await openProgram("Bugün", { venue: place });
  const late = await screen.findAllByText(/söz verilen/);
  expect(late.map(({ textContent }) => textContent)).toEqual([
    expect.stringContaining("söz verilen 12:20"),
    expect.stringContaining("söz verilen 12:40"),
  ]);
});

it("starts another customer's destination over, whatever was chosen for the one before", async () => {
  const place = shop();
  place.product("Pide", 250 * TL);
  place.zone("Merkez", ["Moda"], { fee: 20 * TL, eta_min: 40 });
  place.zone("Uzak", ["Fikirtepe"], { fee: 90 * TL, eta_min: 75 });
  const near = place.customer("Zeki Ak", "0532 999 88 77");
  const far = place.customer("Ayla Er", "0532 111 22 33");
  place.address(near.id);
  place.address(far.id, "Fikirtepe");
  let isHeld = false;
  let letGo = (): void => undefined;
  const until = (channel: string): Promise<void> | undefined =>
    isHeld && channel === "party.address:list"
      ? new Promise((resolve) => {
          letGo = resolve;
        })
      : undefined;
  await openProgram("Paket servis", { venue: place, until });
  await click("Yeni paket sipariş");
  await choose(/^Müşteri/, "Zeki Ak");
  await screen.findByRole("combobox", { name: /^Teslimat bölgesi/ });
  await choose(/^Teslimat bölgesi/, "Uzak");
  await fill(/^Teslimat ücreti/, "5");
  await fill(/^Kaç dakikada/, "15");

  isHeld = true;
  await choose(/^Müşteri/, "Ayla Er");
  // Until the new customer's addresses are read, the old one's is not theirs.
  expect(screen.queryByText(/Moda/)).toBeNull();
  isHeld = false;
  letGo();
  await waitFor(() =>
    expect(
      screen.getByRole<HTMLInputElement>("textbox", {
        name: /^Teslimat ücreti/,
      }).value
    ).toMatch(/^90,00/)
  );
  await click(/^Pide/);
  await screen.findByText("Mutfağa gönder");
  const [packet] = packets(place) as [DeliveryView];
  expect(packet).toMatchObject({ contact: "Ayla Er", total: 340 * TL });
  expect(place.delivery(packet.orderId)).toMatchObject({
    addressId: expect.any(String) as string,
    zone: "Uzak",
  });
});
