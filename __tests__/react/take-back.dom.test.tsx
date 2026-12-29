// A mistake is put right from the screen it was made on, and the money of it is asked about.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { OrderView } from "@handijitcom/engine-restaurant";
import { expect, it } from "vitest";

import { choose, click, openProgram, submit, tab } from "../support/screen";
import { KG, larder } from "../support/larder";
import { shop, TL } from "../support/shop";

const dialog = async () => within(await screen.findByRole("dialog"));
const chip = async (name: string): Promise<void> => {
  fireEvent.click(await (await dialog()).findByRole("radio", { name }));
};
const act = async (menu: string, item: string): Promise<void> => {
  await click(menu);
  fireEvent.click(await screen.findByRole("menuitem", { name: item }));
};
const spaced = (text: string) => (_: string, element: Element | null) =>
  element?.children.length === 0 &&
  element.textContent.replaceAll("\u00a0", " ").includes(text);

/** A table with a kebap of 300 TL and an ayran of 40 TL, nothing sent. */
const table = () => {
  const place = shop();
  const { id } = place.table("Masa 1");
  const add = (order: string | null, name: string, price: number) =>
    place.call<{ order: OrderView }>("orders.line.add", {
      order,
      ...(order === null ? { open: { kind: "table", tableId: id } } : {}),
      line: { product: place.product(name, price * TL).id },
    }).order;
  const order = add(add(null, "Kebap", 300).id, "Ayran", 40);
  const pay = (amount: number, kind = "cash", more: object = {}): void => {
    place.call("billing.pay", {
      order: order.id,
      payments: [{ tender: place.tender(kind), amount: amount * TL }],
      ...more,
    });
  };
  const get = () => place.call<OrderView>("orders.get", { order: order.id });
  return { get, id: order.id, pay, place };
};

it("asks what became of the money taken before an order is cancelled", async () => {
  const { get, pay, place } = table();
  place.customer("Ayşe Yılmaz");
  pay(100);
  await openProgram("Masalar", { venue: place });
  await click(/^Masa 1/);
  await act("Adisyon işlemleri", "Adisyon iptali");
  await screen.findByRole("radiogroup", { name: /100,00\sTL alındı/ });
  // Nothing is chosen beforehand, and nothing is written without it.
  for (const name of ["Geri verdim", "Hesabında kalsın"])
    expect(
      (await dialog()).getByRole("radio", { name }).getAttribute("aria-checked")
    ).not.toBe("true");
  fireEvent.click((await dialog()).getByRole("button", { name: "İptal et" }));
  await screen.findByText("Alınan paranın ne olduğunu seçin.");
  await chip("Hesabında kalsın");
  fireEvent.click((await dialog()).getByRole("button", { name: "İptal et" }));
  await screen.findByText("Paranın kimin hesabında kalacağını seçin.");
  expect(get().status).toBe("open");
  await chip("Geri verdim");
  await submit("İptal et");
  await waitFor(() => expect(get().status).toBe("cancelled"));
  expect(place.till().cash).toBe(0);
});

it("asks whether the food was made when it took materials", async () => {
  const place = larder();
  const meat = place.material("Kıyma");
  const kebap = place.product("Kebap", 300 * TL);
  place.receive([{ material: meat.id, qty: 10 * KG, unitPrice: 5_000_000 }]);
  place.recipe(kebap, [[meat, 2_000]]);
  const { id } = place.order({ product: kebap.id }, null, {
    kind: "table",
    tableId: place.table("Masa 1").id,
  });
  place.send(id);
  await openProgram("Masalar", { venue: place });
  await click(/^Masa 1/);
  await act("Adisyon işlemleri", "Adisyon iptali");
  await screen.findByRole("radiogroup", { name: "Yemek hazırlanmış mıydı?" });
  fireEvent.click((await dialog()).getByRole("button", { name: "İptal et" }));
  await screen.findByText("Yemeğin hazırlanıp hazırlanmadığını seçin.");
  await chip("Hazırlanmadı");
  await submit("İptal et");
  await waitFor(() => expect(place.stock(meat)).toBe(10));
});

it("takes one payment back from the open order", async () => {
  const { get, pay, place } = table();
  pay(100);
  await openProgram("Masalar", { venue: place });
  await click(/^Masa 1/);
  await act("Adisyon işlemleri", "Alınan ödemeler");
  await click("Geri al: Nakit");
  await screen.findByText("Bu siparişte alınmış ödeme yok.");
  expect(get()).toMatchObject({ due: 340 * TL, status: "open" });
});

it("says of a dish that it is paid, and of a debt that it is one", async () => {
  const { get, place } = table();
  place.customer("Ayşe Yılmaz");
  await openProgram("Masalar", { venue: place });
  await click(/^Masa 1/);
  await click("Ödeme al");
  await chip("Ürüne göre");
  fireEvent.keyDown(
    await screen.findByRole("spinbutton", { name: "Ödenen adet: Kebap" }),
    { key: "ArrowUp" }
  );
  await submit("Ödemeyi al");
  await waitFor(() => expect(get().due).toBe(40 * TL));

  await click("Ödeme al");
  await chip("Ürüne göre");
  expect(await (await dialog()).findByText("Ödendi")).toBeTruthy();
  expect(
    screen.queryByRole("spinbutton", { name: "Ödenen adet: Kebap" })
  ).toBeNull();
  await chip("Tutara göre");
  await choose(/^1\. ödeme/, "Veresiye");
  await choose(/^Müşteri/, /Ayşe Yılmaz/);
  await submit("Ödemeyi al");
  await screen.findByText(/veresiye yazıldı, sipariş kapandı/i);
  fireEvent.click(screen.getByRole("link", { name: "Kasa" }));
  expect(await screen.findAllByText("Veresiye")).not.toHaveLength(0);
});

it("opens a cancelled order again, and takes a refund back, from their page", async () => {
  const { get, id, pay, place } = table();
  place.call("orders.cancel", { order: id });
  await openProgram("Kasa", { venue: place });
  fireEvent.click(await screen.findByText("Masa 1"));
  await act("Diğer işlemler", "İptali geri al");
  await submit("Geri al");
  await screen.findByText("İptal geri alındı.");
  expect(get().status).toBe("open");

  pay(340);
  const refund = place.call<{ id: string }>("billing.refund", {
    order: id,
    lines: [{ line: get().lines[0]?.id }],
    tender: place.tender("cash"),
    reason: { reasonId: place.reason("refund") },
  });
  expect(place.till().cash).toBe(40 * TL);
  fireEvent.click(screen.getByRole("link", { name: "Kasa" }));
  fireEvent.click(await screen.findByText(/^İade \d/));
  await act("Diğer işlemler", "İadeyi geri al");
  await submit("Geri al");
  await screen.findByText("İade geri alındı.");
  expect(place.till().cash).toBe(340 * TL);
  expect(place.call("orders.detail", { order: refund.id })).toMatchObject({
    order: { status: "cancelled" },
  });
});

it("takes a customer's payment back on their page", async () => {
  const { pay, place } = table();
  const { id } = place.customer("Ayşe Yılmaz");
  pay(340, "credit", { contactId: id });
  place.call("billing.collect", {
    contact: id,
    tender: place.tender("cash"),
    amount: 340 * TL,
  });
  await openProgram("Müşteriler", { venue: place });
  fireEvent.click(await screen.findByText("Ayşe Yılmaz"));
  await tab(/^Hesap/);
  await click(/^Geri al: /);
  await submit("Geri al");
  await screen.findByText("Ödeme geri alındı.");
  expect(place.call("party.account.state", { contact: id })).toMatchObject({
    balance: 340 * TL,
  });
});

it("brings a deleted dish back, and warns of one that is sold for nothing", async () => {
  const place = shop();
  const ayran = place.product("Ayran", 0);
  place.call("catalog.product:remove", {
    id: ayran.id,
    version: ayran.version,
  });
  await openProgram("Menü", { venue: place });
  await act("Diğer işlemler", "Silinen ürünler");
  await click("Geri getir: Ayran");
  await screen.findByText("Silinen ürün yok.");
  fireEvent.click(
    (await dialog()).getAllByRole("button", { name: "Kapat" })[0] as HTMLElement
  );
  await screen.findByText("Fiyatı 0 TL");
  fireEvent.click(await screen.findByText("Ayran"));
  await screen.findByText(/Fiyatı 0 TL; ücretsiz satılır/);
});

it("says at the day's end that the tips are not in the sum", async () => {
  const { id, place } = table();
  place.call("billing.pay", {
    order: id,
    payments: [
      { tender: place.tender("cash"), amount: 340 * TL, tip: 20 * TL },
    ],
  });
  await openProgram("Kasa", { venue: place });
  await tab(/Gün sonu/);
  await click("Gün sonu yap");
  await screen.findByText(spaced("Dağıtılacak bahşiş 20,00 TL"));
});
