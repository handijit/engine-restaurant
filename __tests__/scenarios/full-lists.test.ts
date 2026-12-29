// A list says what each of its rows is without the record being opened (KABUK-VE-CIKTI K).
import { expect, it } from "vitest";

import { KG, larder } from "../support/larder";
import { TL } from "../support/shop";

type Listed = { readonly rows: readonly Readonly<Record<string, unknown>>[] };
const place = () => larder({ kind: "restaurant", at: "2026-12-22T12:00" });

it("says what was ordered in the lists and in the statement, a dish called off not", () => {
  const venue = place();
  const { id: contact } = venue.customer("Ayşe Yılmaz");
  const dish = (name: string) => ({
    product: venue.product(name, 100 * TL).id,
  });
  const { id } = venue.order(dish("Kebap"), null, {
    kind: "counter",
    contactId: contact,
  });
  for (const name of ["Ayran", "Künefe", "Çay"]) venue.order(dish(name), id);
  const { lines } = venue.order(dish("Şalgam"), id);
  venue.call("orders.line.drop", { line: lines.at(-1)?.id });
  const said = "Kebap, Ayran, Künefe +1";
  const orders = () => venue.call<Listed>("orders.list", {}).rows;
  expect(orders()[0]).toMatchObject({ work: said });
  venue.call("billing.pay", {
    order: id,
    payments: [{ tender: venue.tender("credit"), amount: 400 * TL }],
    contactId: contact,
  });
  expect(
    venue.call<Listed>("party.account.statement", { contact }).rows[0]
  ).toMatchObject({
    type: "Adisyon",
    description: said,
  });
  venue.call("billing.refund", {
    order: id,
    lines: [{ line: lines[1]?.id, qty: KG }],
    tender: venue.tender("credit"),
    reason: { reasonId: venue.reason("refund") },
  });
  // What was given back is said on its own row; the sale stays what it was.
  expect(orders().map(({ work }) => work)).toEqual(["Ayran", said]);
  expect(
    venue.call<Listed>("party.contact:list", {
      filters: { kind: ["customer"] },
    }).rows
  ).toMatchObject([{ orders: 1, spent: 300 * TL }]);
  venue.customer("Ali Kaya");
  expect(
    venue
      .call<Listed>("party.contact:list", { search: "Ali" })
      .rows.map(({ orders: came, spent }) => [came, spent])
  ).toEqual([[0, 0]]);
});

it("says what a packet, a delivery of goods and an order to a supplier are of", () => {
  const venue = place();
  const { id: contact } = venue.customer("Ayşe Yılmaz");
  venue.zone("Merkez", ["Moda"], { fee: 20 * TL });
  venue.bring(contact, { address: venue.address(contact).id });
  // What is asked for bringing it is no dish.
  const [packet] = venue.call<Listed>("delivery.list", {}).rows;
  expect(packet?.["work"]).toMatch(/^Ürün \d+$/u);
  const [meat, rice] = [venue.material("Kıyma"), venue.material("Pirinç")];
  const { id: supplier } = venue.save("party.contact", {
    name: "Kasap Rıza",
    kind: "supplier",
  });
  venue.receive(
    [
      { material: meat.id, qty: 2 * KG },
      { material: rice.id, qty: KG },
    ],
    { supplier }
  );
  expect(venue.call<Listed>("inventory.goods", {}).rows[0]).toMatchObject({
    work: "Kıyma, Pirinç",
  });
  venue.call("inventory.order.fromList", {
    rows: [{ material: rice.id, supplier, qty: 5 * KG }],
  });
  expect(venue.call<Listed>("inventory.orders", {}).rows[0]).toMatchObject({
    work: "Pirinç",
  });
});
