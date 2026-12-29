// The figures at the foot of every screen are those of the lists they open.
import type {
  OrderAnswer,
  OrderView,
  TenderChoice,
  TodayView,
} from "@handijitcom/engine-restaurant";
import { expect, it } from "vitest";

import { barOf } from "../../lib/react/bar";
import { openVenue } from "../support/restaurant";

const TL = 100;
const MENU = ["tables", "sale", "cash", "people"] as const;
const bar = barOf(MENU, () => "Adisyon");

const openPlace = () => {
  const place = openVenue();
  const tender = (kind: string): string =>
    (
      place
        .call<readonly TenderChoice[]>("treasury.tenders")
        .find((each) => each.kind === kind) as TenderChoice
    ).id;
  const order = (
    name: string,
    price: number,
    open: Readonly<Record<string, unknown>> = { kind: "counter" }
  ): OrderView =>
    place.call<OrderAnswer>("orders.line.add", {
      order: null,
      open,
      line: { product: place.product(name, price).id },
    }).order;
  const pay = (
    { id, total }: OrderView,
    kind: string,
    more: Readonly<Record<string, unknown>> = {}
  ): void => {
    place.call("billing.pay", {
      order: id,
      payments: [{ tender: tender(kind), amount: total }],
      ...more,
    });
  };
  return { ...place, order, pay, tender };
};

const openToday = () => {
  const place = openPlace();
  const at = place.table("Masa 1");
  place.table("Masa 2");
  place.order("Çorba", 100 * TL, { kind: "table", tableId: at.id });
  place.order("Çay", 20 * TL);
  const eaten = place.order("Köfte", 300 * TL);
  place.pay(eaten, "cash");
  place.call("billing.refund", {
    order: eaten.id,
    lines: [{ line: eaten.lines[0]?.id, qty: 10_000 }],
    tender: place.tender("cash"),
    reason: { reasonId: place.reason("refund") },
  });
  const { id } = place.save("party.contact", {
    name: "Deniz",
    kind: "customer",
  });
  const owed = place.order("Pide", 250 * TL, {
    kind: "counter",
    contactId: id,
  });
  place.pay(owed, "credit");
  return place;
};

it("reads each figure by the question of the list it opens", async () => {
  const place = openToday();
  const figures = await bar.read((async (channel: string, input: unknown) =>
    place.call(channel, input as never)) as never);
  const listed = (query: Readonly<Record<string, unknown>>) =>
    place
      .call<{ rows: readonly { total: number }[] }>("orders.list", query)
      .rows.reduce((sum, { total }) => sum + total, 0);
  const today = place.call<TodayView>("dashboard.today");
  const debtors = place.call<{ rows: readonly { balance: number }[] }>(
    "party.debtors",
    {}
  );
  const owed = debtors.rows.reduce((sum, { balance }) => sum + balance, 0);
  expect(figures).toEqual({
    tables: 1,
    open: listed({ status: "open" }),
    sales: listed({ status: "sold", today: true }),
    cash: place.call<{ cash: number }>("treasury.state").cash,
    debts: owed,
  });
  expect(figures["open"]).toBe(120 * TL);
  expect(figures["sales"]).toBe(today.sales);
  expect(figures["debts"]).toBe(250 * TL);
});

it("says what every order of the list comes to, an old one too", () => {
  const place = openPlace();
  place.pay(place.order("Çay", 20 * TL), "cash");
  place.at("2029-12-22T12:00");
  const totals = (query: Readonly<Record<string, unknown>> = {}) =>
    place.call<{ count: number; sum: number }>("orders.totals", query);
  expect(totals()).toEqual({ count: 1, sum: 20 * TL });
  expect(totals({ search: "çay" }).count).toBe(0);
  expect(totals({ from: "2026-12-22", to: "2026-12-22" }).count).toBe(1);
  expect(totals({ from: "2026-12-23" })).toEqual({ count: 0, sum: 0 });
});

it("has no figure whose page the kind of business has no menu item for", () => {
  expect(
    barOf(["sale", "cash"], () => "Sipariş").items.map(({ label }) => label)
  ).toEqual(["Açık sipariş tutarı", "Bugünkü satış", "Kasa"]);
  expect(bar.items).toHaveLength(5);
});
