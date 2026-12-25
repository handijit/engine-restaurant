import { watchScans } from "@handijitcom/engine-kit/testing";
import { expect, it } from "vitest";

import { campaigns, payments } from "../../lib/shared/reports/sales";
import { larder } from "../support/larder";
import { TL } from "../support/shop";

/** The tables a place of some years has a hundred thousand rows in. */
const GROWING = [
  "commercialdocument_document",
  "commercialdocument_line",
  "party_allocation",
  "party_movement",
  "promotion_applied",
  "restaurant_audit_event",
  "restaurant_bill",
  "restaurant_consumption",
  "restaurant_delivery",
  "restaurant_goods",
  "restaurant_goods_line",
  "restaurant_kitchen_ticket",
  "restaurant_order",
  "restaurant_order_line",
  "restaurant_order_table",
  "restaurant_payment",
  "restaurant_reservation",
  "restaurant_reservation_table",
  "restaurant_stamp",
  "stock_movement",
  "treasury_movement",
];
const DAY = "2026-12-22";

it("reads no growing table whole in a day's work", { timeout: 60_000 }, () => {
  const place = larder();
  const watch = watchScans(place.engine().data.db, GROWING);
  // The sample opens tables, sends, brings, pays, buys, counts and reserves.
  place.call("sample.load");
  const guest = place.customer("Deniz");
  const dish = place.product("Köfte", 100 * TL);
  const order = place.send(place.order({ product: dish.id, qty: 20_000 }).id);
  place.call("billing.pay", {
    order: order.id,
    payments: [{ tender: place.tender("credit"), amount: order.due }],
    contactId: guest.id,
  });
  const invoice = place.call<{ id: string; version: number }>(
    "billing.invoice.draft",
    { order: order.id }
  );
  place.call("billing.invoice.issue", {
    invoice: invoice.id,
    version: invoice.version,
  });
  place.call("billing.invoice.cancel", { invoice: invoice.id });
  place.call("billing.refund", {
    order: order.id,
    lines: [{ line: order.lines[0]?.id, qty: 10_000 }],
    tender: place.tender("cash"),
    reason: { reasonId: place.reason("refund") },
  });
  place.call("billing.collect", {
    contact: guest.id,
    amount: 50 * TL,
    tender: place.tender("cash"),
  });

  for (const search of ["", "masa", "deniz"])
    place.call("orders.list", { search });
  for (const channel of [
    "orders.active",
    "floor.plan",
    "treasury.state",
    "treasury.movements",
    "delivery.counts",
    "delivery.couriers",
    "delivery.list",
    "dashboard.today",
    "inventory.goods",
    "inventory.orders",
    "inventory.states",
    "inventory.toBuy",
  ])
    place.call(channel, {});
  place.call("kitchen.board", { station: null });
  place.call("reservations.list", { from: DAY, to: DAY });
  place.call("outputs.render", { output: "reservation-list", record: DAY });
  place.call("party.orders", { contact: guest.id });
  place.call("party.account.statement", { contact: guest.id });
  place.rows("billing.invoice");

  expect(watch.findings()).toEqual([]);
});

it("finds a card's own row by its index, whatever asks for it", () => {
  const place = larder({ kind: "cafe" });
  const meat = place.material("Kıyma");
  place.receive([{ material: meat.id, qty: 10_000, unitPrice: 1_000 }]);
  const dish = place.product("Köfte", 100 * TL);
  const courier = place.save("staff.employee", {
    name: "Can",
    duty: "courier",
  });
  expect(courier.id).not.toBe("");
  const watch = watchScans(place.engine().data.db, [
    "restaurant_material_profile",
    "restaurant_product_profile",
    "treasury_account",
  ]);
  place.recipe(dish, [[meat, 1_000]]);
  place.call("recipes.of", { product: dish.id });
  place.save("pricing.promotion", {
    name: "Öğle",
    kind: "percent",
    percent: 1_000,
    products: [dish.id],
  });
  place.save("loyalty.rule", {
    name: "Köfte kartı",
    groups: [place.group()],
    stamps: 2,
    reward: dish.id,
  });
  place.order({ product: dish.id, qty: 10_000 });
  place.call("inventory.detail", { material: meat.id });
  place.call("delivery.couriers", {});
  expect(watch.findings()).toEqual([]);
});

it("adds up the payments, the campaigns and the orders of years from their indexes alone", () => {
  const place = larder();
  const { db } = place.engine().data;
  const asked = [payments, campaigns((key) => key)].map(
    ({ source }) =>
      `SELECT COUNT(*), SUM(r.total) FROM (${String(source)}) AS r`
  );
  const prepare = db.prepare.bind(db);
  db.prepare = (sql) => {
    asked.push(sql);
    return prepare(sql);
  };
  place.call("orders.list", {});
  const wide = asked
    .filter((sql) => sql.includes("COUNT(*)"))
    .flatMap((sql) => prepare(`EXPLAIN QUERY PLAN ${sql}`).all())
    .map((step) => String((step as { detail: string }).detail))
    .filter((step) => /^(?:SCAN|SEARCH) [oy] /u.test(step));
  expect(wide).toHaveLength(3);
  for (const step of wide) expect(step).toContain("USING COVERING INDEX");
});
