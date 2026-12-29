// A paper saved as a PDF is found again by its name: whose it is, which paper, its number or day.
import { outputFileName } from "@handijitcom/app-kit";
import { OUTPUT } from "@handijitcom/engine-restaurant";
import { expect, it } from "vitest";

import { KG, larder } from "../support/larder";
import type { AnyRow } from "../support/restaurant";
import { TL } from "../support/shop";

type Printed = {
  readonly html: string;
  readonly fileName: {
    readonly of?: string | null;
    readonly document: string;
    readonly detail?: string | null;
  };
};
const DAY = "2026-12-22";

/** A place with one of every paper; the record of each, by its output. */
const papered = () => {
  const place = larder({ kind: "restaurant", at: `${DAY}T12:00` });
  const { call } = place;
  const cash = place.tender("cash");
  const { id: ayse } = place.customer("Ayşe Yılmaz");
  const { hall, id: tableId } = place.table("Masa 4") as unknown as AnyRow & {
    hall: string;
  };
  call("core.settings.save", {
    key: "menu.link",
    value: "https://ornek.example/menu",
  });
  call("core.settings.save", {
    key: "company.bank_accounts",
    value: [
      { bank: "Ziraat", iban: "TR330006100519786457841326", isShown: true },
    ],
  });
  const kebap = place.product("Kebap", 300 * TL, {
    station: place.rows("kitchen.station")[0]?.id,
  });
  const meat = place.material("Kıyma");
  place.recipe(kebap, [[meat, 800]]);
  const atTable = place.order({ product: kebap.id }, null, {
    kind: "table",
    tableId,
    contactId: ayse,
  });
  place.send(atTable.id);
  const [ticket] = place.read(
    "SELECT id FROM restaurant_kitchen_ticket LIMIT 1"
  ) as [{ id: string }];
  const { bill } = call<{ bill: string }>("billing.bill", {
    order: atTable.id,
  });
  // An older debt that no paper but the statement may say.
  call("party.charge", { contact: ayse, amount: 777 * TL, date: DAY });
  call("billing.pay", {
    order: atTable.id,
    payments: [{ tender: place.tender("credit"), amount: atTable.due }],
    contactId: ayse,
  });
  const draft = call<AnyRow>("billing.invoice.draft", { order: atTable.id });
  const { id: invoice, number } = call<{ id: string; number: string }>(
    "billing.invoice.issue",
    { invoice: draft.id, version: draft.version }
  );
  const { id: receipt } = call<{ id: string }>("billing.collect", {
    contact: ayse,
    amount: 50 * TL,
    tender: cash,
  });
  const packet = place.bring(ayse, {
    address: place.address(ayse).id,
  });
  const { slip } = call<{ slip: string }>("delivery.slip", {
    order: packet.id,
  });
  const { id: courier } = place.courier("Murat");
  call("orders.send", { order: packet.id });
  call("delivery.out", { orders: [packet.id], courier });
  call("delivery.delivered", {
    order: packet.id,
    payments: [{ tender: cash, amount: packet.due }],
  });
  const { id: settled } = call<{ id: string }>("delivery.settle", {
    courier,
    counted: packet.due,
  });
  const { id: supplier } = place.save("party.contact", {
    name: "Kasap Rıza",
    kind: "supplier",
  });
  const { orders } = call<{ orders: [string] }>("inventory.order.fromList", {
    rows: [{ material: meat.id, supplier, qty: 5 * KG }],
  });
  const asked = call<AnyRow>("inventory.order.detail", { order: orders[0] });
  call("inventory.order.give", { order: asked.id, version: asked.version });
  const { id: count } = call<{ id: string }>("inventory.count.start");
  const records: Record<string, string> = {
    [OUTPUT.kitchenTicket]: ticket.id,
    [OUTPUT.bill]: bill,
    [OUTPUT.paymentSlip]: atTable.id,
    [OUTPUT.receipt]: receipt,
    [OUTPUT.invoice]: invoice,
    [OUTPUT.accountStatement]: ayse,
    [OUTPUT.addressSlip]: slip,
    [OUTPUT.courierStatement]: settled,
    [OUTPUT.reservationList]: DAY,
    [OUTPUT.countSheet]: count,
    [OUTPUT.recipeCard]: kebap.id,
    [OUTPUT.toBuy]: DAY,
    [OUTPUT.purchaseOrder]: asked.id,
    [OUTPUT.priceList]: DAY,
    [OUTPUT.cupLabel]: atTable.id,
    [OUTPUT.tableCode]: hall,
  };
  const print = (output: string, params: object = {}): Printed =>
    call<Printed>("outputs.render", {
      output,
      record: records[output],
      params,
    });
  const nameOf = (...given: Parameters<typeof print>) => {
    const { detail, document, of } = print(...given).fileName;
    return [of ?? null, document, detail ?? null];
  };
  return { ...place, atTable, nameOf, number, print, records };
};

it("names every paper after whose it is, or after its day", () => {
  const { atTable, nameOf, number, records } = papered();
  const no = `${String(atTable.no)} ${DAY}`;
  const of = "Ayşe Yılmaz";
  // A new output is not left without a name here; the day's end is asked for below.
  expect([...Object.keys(records), OUTPUT.dayEnd].sort()).toEqual(
    Object.values(OUTPUT).sort()
  );
  expect(nameOf(OUTPUT.kitchenTicket)).toEqual(["Masa 4", "Mutfak fişi", no]);
  expect(nameOf(OUTPUT.bill)).toEqual(["Masa 4", "Hesap dökümü", no]);
  expect(nameOf(OUTPUT.paymentSlip)).toEqual(["Masa 4", "Ödeme dökümü", no]);
  expect(nameOf(OUTPUT.cupLabel)).toEqual(["Masa 4", "Bardak etiketi", no]);
  expect(nameOf(OUTPUT.invoice)).toEqual([of, "Fatura", number]);
  expect(nameOf(OUTPUT.receipt)).toEqual([
    of,
    "Tahsilat makbuzu",
    expect.stringMatching(/\d/u),
  ]);
  expect(nameOf(OUTPUT.accountStatement)).toEqual([of, "Hesap dökümü", DAY]);
  expect(
    nameOf(OUTPUT.accountStatement, { from: "2026-01-01", to: "2026-01-31" })[2]
  ).toBe("2026-01-01 2026-01-31");
  expect(nameOf(OUTPUT.addressSlip)).toEqual([
    of,
    "Adres fişi",
    expect.stringMatching(/^\d+ 2026-12-22$/u),
  ]);
  expect(nameOf(OUTPUT.courierStatement)).toEqual([
    "Murat",
    "Kurye teslim dökümü",
    DAY,
  ]);
  expect(nameOf(OUTPUT.purchaseOrder)).toEqual([
    "Kasap Rıza",
    "Tedarikçi siparişi",
    expect.stringMatching(/\d/u),
  ]);
  expect(nameOf(OUTPUT.recipeCard)).toEqual(["Kebap", "Reçete", null]);
  expect(nameOf(OUTPUT.tableCode)).toEqual([
    expect.stringMatching(/./u),
    "Masa karekodu",
    DAY,
  ]);
  for (const [output, document] of [
    [OUTPUT.reservationList, "Rezervasyon listesi"],
    [OUTPUT.countSheet, "Sayım listesi"],
    [OUTPUT.toBuy, "Alınacaklar listesi"],
    [OUTPUT.priceList, "Fiyat listesi"],
  ] as const)
    expect(nameOf(output)).toEqual([null, document, DAY]);
});

it("saves the statement in Excel under the customer's name, as it does the PDF", () => {
  const { call, print, records } = papered();
  const range = { from: "2026-01-01", to: "2026-01-31" };
  for (const [params, days] of [
    [{}, DAY],
    [range, "2026-01-01-2026-01-31"],
  ] as const) {
    const { fileName } = call<Pick<Printed, "fileName">>("outputs.excel", {
      output: OUTPUT.accountStatement,
      record: records[OUTPUT.accountStatement],
      params,
    });
    expect(outputFileName(fileName, "xlsx")).toBe(
      `ayse-yilmaz-hesap-dokumu-${days}.xlsx`
    );
    expect(fileName).toEqual(print(OUTPUT.accountStatement, params).fileName);
  }
});

it("writes a supplier's statement in a supplier's words, on paper and in Excel", () => {
  const place = larder({ kind: "restaurant", at: `${DAY}T12:00` });
  const { id: supplier } = place.save("party.contact", {
    name: "Kasap Rıza",
    kind: "supplier",
  });
  const meat = place.material("Kıyma");
  place.receive([{ material: meat.id, qty: 5 * KG, unitPrice: 10_000 * TL }], {
    supplier,
  });
  const asked = { output: OUTPUT.accountStatement, record: supplier };
  const { html } = place.call<Printed>("outputs.render", asked);
  const sheet = JSON.stringify(place.call("outputs.excel", asked));
  for (const word of ["Ödenen", "Alacak", "Kalan"]) {
    expect(html).toContain(word);
    expect(sheet).toContain(word);
  }
  expect(html).toContain("Tedarikçi");
  expect(html).not.toMatch(/[-−][\d.]+,\d\d/u);
});

it("names what is given back, what is paid out and the day's end", () => {
  const place = larder({ kind: "restaurant", at: `${DAY}T12:00` });
  const cash = place.tender("cash");
  const sold = place.order({ product: place.product("Çay", 30 * TL).id });
  place.pay(sold);
  const { id } = place.call<{ id: string }>("billing.refund", {
    order: sold.id,
    lines: [{ line: sold.lines[0]?.id, qty: KG }],
    tender: cash,
    reason: { reasonId: place.reason("refund") },
  });
  const name = (output: string, record: string) =>
    place.call<Printed>("outputs.render", { output, record }).fileName;
  // What is not finished yet: an open order is of the day it was opened on, a draft has no number.
  const open = place.order({ product: place.product("Ayran", 30 * TL).id });
  expect(name("payment-slip", open.id)).toEqual({
    of: `Sipariş ${String(open.no)}`,
    document: "Ödeme dökümü",
    detail: DAY,
  });
  place.pay(open);
  const { id: draft } = place.call<{ id: string }>("billing.invoice.draft", {
    order: open.id,
    contact: place.customer("Ayşe Yılmaz").id,
  });
  expect(name("invoice", draft)).toMatchObject({
    document: "Fatura",
    detail: "taslak",
  });
  expect(name("payment-slip", sold.id)).toEqual({
    of: `Sipariş ${String(sold.no)}`,
    document: "Ödeme dökümü",
    detail: DAY,
  });
  expect(name("payment-slip", id)).toMatchObject({ document: "İade dökümü" });
});

it("says where to pay on an invoice and a statement, and an older debt on the statement alone", () => {
  const { print, records } = papered();
  const asks = [OUTPUT.invoice, OUTPUT.accountStatement] as readonly string[];
  for (const output of Object.keys(records)) {
    const { html } = print(output);
    expect(html.includes("TR33 0006"), output).toBe(asks.includes(output));
    expect(html.includes("777,00"), output).toBe(
      output === OUTPUT.accountStatement
    );
  }
  // Each says whose it is, how to reach them and what it is for.
  expect(print(OUTPUT.receipt).html).toContain("0532 111 22 33");
  expect(print(OUTPUT.invoice).html).toContain("Masa 4 · 22.12.2026");
});

it("asks a supplier for what is wanted, and says no price that was not agreed on", () => {
  const { print } = papered();
  const { html } = print(OUTPUT.purchaseOrder);
  expect(html).toContain("Kıyma");
  expect(html).not.toMatch(/0,00|Birim fiyat|Ara toplam/u);
});
