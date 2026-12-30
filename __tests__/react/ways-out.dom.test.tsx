// A way out of a window closes it: the screen under it stays in its tab, and is not come back to with
// the window over it (a second return or invoice could be made from the one left open).
import { today } from "@handijitcom/date";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";

import { KG, larder } from "../support/larder";
import { choose, click, fill, openProgram, tab } from "../support/screen";
import { shop } from "../support/shop";

const dialog = (): Promise<HTMLElement> => screen.findByRole("dialog");
const inDialog = async (name: string | RegExp): Promise<void> => {
  fireEvent.click(await within(await dialog()).findByRole("button", { name }));
};
const more = async (name: string): Promise<void> => {
  await click("Diğer işlemler");
  fireEvent.click(await screen.findByRole("menuitem", { name }));
};
const strip = (): string | undefined =>
  document.querySelector<HTMLElement>(
    ".hd-tab-strip__tab[data-shown] .hd-tab-strip__name"
  )?.textContent;
/** Goes out by `leave`, then back to the tab it was on: no window is there. */
const leavesNothing = async (leave: () => Promise<void>): Promise<void> => {
  await dialog();
  const from = strip();
  expect(from).toBeDefined();
  await leave();
  await waitFor(() => expect(strip()).not.toBe(from));
  const names = [
    ...document.querySelectorAll<HTMLElement>(".hd-tab-strip__name"),
  ];
  fireEvent.click(
    names.find(({ textContent }) => textContent === from) as HTMLElement
  );
  await waitFor(() => expect(strip()).toBe(from));
  expect(screen.queryByRole("dialog")).toBeNull();
};

it("closes the merge as the card that may be the same person is opened", async () => {
  const place = shop();
  place.customer("Ece Ak", "0532 111 22 33");
  place.customer("Ece Akın", "0532 111 22 33");
  await openProgram("Müşteriler", { venue: place });
  await click("Ece Ak");
  await screen.findByRole("heading", { name: "Ece Ak" });
  await more("Birleştir");
  await leavesNothing(() => inDialog("Ece Akın"));
});

it("closes the refund and the invoice's question as what they made is opened", async () => {
  const place = shop();
  const { order } = place.call<{ order: { id: string; due: number } }>(
    "orders.line.add",
    {
      order: null,
      open: { kind: "counter" },
      line: { product: place.product("Köfte", 15_000).id, qty: 20_000 },
    }
  );
  place.call("billing.pay", {
    order: order.id,
    payments: [{ tender: place.tender("cash"), amount: order.due }],
  });
  place.customer("Deniz Ak");
  await openProgram("Kasa", { venue: place });
  fireEvent.click(await screen.findByText("Sipariş 1"));
  await screen.findByRole("heading", { name: /^Sipariş 1/ });
  await more("Fatura hazırla");
  await choose(/^Müşteri/, "Deniz Ak");
  await leavesNothing(() => inDialog("Taslağı hazırla"));
  await more("İade et");
  fireEvent.keyDown(
    await screen.findByRole("spinbutton", { name: "İade adedi: Köfte" }),
    { key: "ArrowUp" }
  );
  for (const name of ["Nakit", "Müşteri beğenmedi"])
    fireEvent.click(await screen.findByRole("radio", { name }));
  await leavesNothing(() => inDialog("İade et"));
});

it("closes the return to a supplier and the orders prepared", async () => {
  const place = larder();
  place.at(`${today()}T12:00`);
  const supplier = place.save("party.contact", {
    kind: "supplier",
    name: "Hal Toptan",
  });
  const milk = place.material("Süt", { unit: "lt", critical: 30 * KG });
  place.receive([{ material: milk.id, qty: 5 * KG, unitPrice: 300_000 }], {
    supplier: supplier.id,
  });
  await openProgram("Stok", { venue: place });
  await tab(/^Alınacaklar/);
  await click("Sipariş hazırla");
  await leavesNothing(() => inDialog("Taslakları hazırla"));
  await tab(/^Mal kabul/);
  await click(/Hal Toptan|Mal kabul/).catch(async () => {
    fireEvent.click(await screen.findByText("Hal Toptan"));
  });
  await screen.findByRole("button", { name: "Tedarikçiye iade et" });
  await click("Tedarikçiye iade et");
  await fill("İade: Süt", "1");
  await leavesNothing(() => inDialog("İade et"));
});
