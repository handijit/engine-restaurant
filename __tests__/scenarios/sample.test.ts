// The sample of each kind of business: it loads, it can be used beside the place's own records, and
// it goes whole with the records it stands on; nothing refuses "Örnek veriyi sil".
import { moduleTables } from "@handijitcom/engine-kit/sqlite";
import { auditSampleRemoval } from "@handijitcom/engine-kit/testing";
import { defineRestaurantProgram } from "@handijitcom/engine-restaurant";
import type { OrderView } from "@handijitcom/engine-restaurant";
import { RESTAURANT_MIGRATION_CHAIN } from "@handijitcom/engine-restaurant/sqlite";
import { describe, expect, it } from "vitest";

import { KG, larder } from "../support/larder";
import type { Larder } from "../support/larder";
import { TL } from "../support/shop";

type OrderRow = { readonly id: string; readonly total: number };

const COUNTS: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  restaurant: {
    "catalog.product": 80,
    "floor.table": 24,
    "recipes.recipe": 43,
    "kitchen.station": 3,
  },
  cafe: {
    "floor.table": 12,
    "catalog.product": 61,
    "catalog.option-group": 10,
    "recipes.recipe": 35,
  },
  fast_food: {
    "catalog.menu": 8,
    "catalog.product": 40,
    "delivery.zone": 12,
    "pricing.promotion": 5,
  },
};
const total = (place: Larder, record: string): number =>
  place.call<{ total: number }>(`${record}:list`, { limit: 1 }).total;
const loaded = (kind: string, at = "2026-12-22T15:00"): Larder => {
  const place = larder({ kind, at });
  place.call("sample.load");
  return place;
};
const orders = (place: Larder, query: object = {}): readonly OrderRow[] =>
  place.call<{ rows: readonly OrderRow[] }>("orders.list", {
    limit: 200,
    ...query,
  }).rows;
const first = (place: Larder, record: string): string =>
  place.rows(record)[0]?.id as string;

/** What a place does with the sample while it is loaded. */
const ACTS: readonly (readonly [string, string, (place: Larder) => void])[] = [
  [
    "a sample dish sold and paid",
    "restaurant",
    (place) => {
      const order = place.order({ product: first(place, "catalog.product") });
      place.send(order.id);
      place.pay(order);
    },
  ],
  [
    "a dish of its own put on an open sample order",
    "restaurant",
    (place) => {
      const { tables } = place.call<{
        tables: { order: { id: string } | null }[];
      }>("floor.plan");
      const taken = tables.find(({ order }) => order !== null)?.order;
      const own = place.product("Kendi yemeğim", 100 * TL);
      place.order({ product: own.id }, taken?.id);
    },
  ],
  [
    "a sample recipe of its own dish, sold",
    "restaurant",
    (place) => {
      const own = place.product("Kendi yemeğim", 100 * TL);
      const [material] = place.rows("inventory.material");
      place.recipe(own, [[material as never, 1_000]]);
      place.send(place.order({ product: own.id }).id);
    },
  ],
  [
    "goods received of a sample material, and a count",
    "restaurant",
    (place) => {
      const material = first(place, "inventory.material");
      place.receive([{ material, qty: KG }]);
      const { id } = place.call<{ id: string }>("inventory.count.start");
      place.call("inventory.count.set", {
        count: id,
        material,
        counted: 5 * KG,
      });
      place.call("inventory.count.post", { count: id });
    },
  ],
  [
    "a table of the sample kept for its own guest",
    "restaurant",
    (place) => {
      place.call("reservations.book", {
        contactId: place.customer("Kendi Müşterim").id,
        startsAt: "2027-01-08T20:00",
        minutes: 120,
        guests: 2,
        tables: [first(place, "floor.table")],
      });
    },
  ],
  [
    "a debt of a sample customer collected",
    "restaurant",
    (place) => {
      const [debtor] = place.call<{ rows: { id: string }[] }>(
        "party.debtors",
        {}
      ).rows as [{ id: string }];
      place.call("billing.collect", {
        contact: debtor.id,
        amount: 100 * TL,
        tender: place.tender("cash"),
      });
    },
  ],
  [
    "a part of a sample order given back",
    "restaurant",
    (place) => {
      const sold = orders(place, { status: "paid" }).find(
        ({ total: sum }) => sum > 0
      );
      const { lines } = place.call<OrderView>("orders.get", {
        order: sold?.id,
      });
      place.call("billing.refund", {
        order: sold?.id,
        lines: [{ line: lines[0]?.id, qty: KG }],
        tender: place.tender("cash"),
        reason: { reasonId: place.reason("refund") },
      });
    },
  ],
  [
    "a coffee stamped on a sample card",
    "cafe",
    (place) => {
      place.pay(
        place.order(
          { product: place.product("Kendi çayım", 50 * TL).id },
          null,
          { kind: "counter", contactId: first(place, "party.contact") }
        )
      );
    },
  ],
  [
    "a packet to a sample address by a sample courier",
    "fast_food",
    (place) => {
      const [address] = place.rows("party.address") as unknown as [
        { id: string; contact: string },
      ];
      const own = place.product("Kendi yemeğim", 300 * TL);
      const { id } = place.order({ product: own.id }, null, {
        kind: "delivery",
        contactId: address.contact,
        delivery: { address: address.id },
      });
      place.send(id);
      const courier = place
        .rows("staff.employee")
        .find(({ duty }) => duty === "courier");
      place.call("delivery.out", { orders: [id], courier: courier?.id });
    },
  ],
  [
    "the day closed",
    "cafe",
    (place) => {
      for (const { id } of orders(place, { status: "open" })) {
        const order = place.call<OrderView>("orders.get", { order: id });
        place.pay(order);
      }
      const [till] = place.call<{
        tills: [{ summary: { expected: number; session: { id: string } } }];
      }>("treasury.session.read").tills;
      place.call("treasury.session.close", {
        counts: [
          {
            sessionId: till.summary.session.id,
            counted: till.summary.expected,
          },
        ],
      });
    },
  ],
];

describe("the sample", () => {
  it.each(Object.keys(COUNTS))(
    "fills a %s from its first screen on",
    (kind) => {
      const place = loaded(kind);
      for (const [record, count] of Object.entries(COUNTS[kind] as object))
        expect([record, total(place, record)]).toEqual([record, count]);
      expect(
        place.call<{ total: number }>("treasury.session.list", {}).total
      ).toBe(7);
      expect(place.call("dashboard.today")).toMatchObject({
        date: "2026-12-22",
        isOverdue: false,
      });
      expect(place.call<unknown[]>("inventory.toBuy").length).toBeGreaterThan(
        0
      );
    }
  );

  it("loads at any hour, and beside days the place has of its own", () => {
    expect(
      orders(loaded("restaurant", "2026-12-22T00:10")).length
    ).toBeGreaterThan(0);
    const place = larder({ kind: "cafe" });
    place.order({ product: place.product("Kendi çayım", 50 * TL).id });
    place.call("sample.load");
    expect(orders(place)).toHaveLength(1);
    expect(total(place, "catalog.product")).toBe(62);
    // What the place has removed of the ready lists is no obstacle.
    const bare = larder({ kind: "cafe" });
    for (const [record, name] of [
      ["kitchen.station", "Mutfak"],
      ["treasury.tender", "Yemek kartı"],
    ] as const) {
      const row = bare.rows(record).find((each) => each["name"] === name);
      bare.call(`${record}:remove`, { id: row?.id, version: row?.version });
    }
    bare.call("sample.load");
    expect(orders(bare).length).toBeGreaterThan(100);
  });

  it.each(ACTS)("goes, and leaves the place its own: %s", (_, kind, act) => {
    const place = loaded(kind);
    act(place);
    expect(
      auditSampleRemoval({
        data: place.engine().data,
        registry: moduleTables(RESTAURANT_MIGRATION_CHAIN),
        clear: () => place.call("sample.clear"),
        // The card, the day and the shelf stand as they are when what the sample sold is gone.
        holders: [
          "restaurant_portion",
          "restaurant_business_day",
          "stock_movement",
        ],
      })
    ).toEqual([]);
    // Every page of what is left still opens.
    for (const { id } of orders(place))
      place.call("orders.detail", { order: id });
    for (const { id } of place.rows("party.contact"))
      place.call("party.account.state", { contact: id });
    for (const { id } of place.rows("catalog.product")) {
      place.call("catalog.card", { product: id });
      place.call("recipes.of", { product: id });
    }
    for (const { id } of place.rows("inventory.material"))
      place.call("inventory.detail", { material: id });
    place.call("dashboard.today");
    if (kind !== "fast_food") place.call("floor.plan");
  });
});

it("fills a program of its own kind, without packets", () => {
  const program = defineRestaurantProgram({
    id: "deneme",
    name: "Deneme",
    glyph: "program-frame",
    kinds: [{ value: "meyhane", label: "Meyhane", without: ["delivery"] }],
  });
  const place = larder({ kind: "meyhane", program, at: "2026-12-22T15:00" });
  place.call("sample.load");
  expect(total(place, "catalog.product")).toBe(80);
  const { html } = place.call<{ html: string }>("outputs.render", {
    output: "menu-list",
    record: "2026-12-22",
  });
  expect(html).not.toContain("Teslimat");
});
