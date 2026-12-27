// An import taken back after its records were used: what orders, recipes and papers name stays, by
// the check "Sil" makes, and what nothing uses goes.
import { StatementSync } from "node:sqlite";

import { ALL_RECORDS } from "@handijitcom/engine-restaurant";
import { expect, it, onTestFinished } from "vitest";

import { KG, larder } from "./support/larder";
import type { Larder } from "./support/larder";
import type { AnyRow } from "./support/restaurant";
import { TL } from "./support/shop";

type Undone = {
  readonly done: number;
  readonly skipped: readonly { readonly reason?: string }[];
};
/** Uses the imported record; then what still has to open. */
type Use = (place: Larder, row: AnyRow) => readonly [string, unknown];

/** What a row of each kind says; the hall and the dish it names are there. */
const KINDS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  "catalog.group": { name: "Kahvaltılar" },
  "catalog.product": { name: "Menemen", group: "Yemekler", price: "120,00" },
  "inventory.material": {
    name: "Biber",
    unit: "kg",
    purchase_price: "45,50",
    opening: "3,5",
  },
  "recipes.recipe": { product: "Köfte", lines: "Kıyma | 0,02" },
  "floor.table": { hall: "İç salon", name: "Çardak", capacity: "8" },
  "staff.employee": { name: "Tülay Er", duty: "Garson" },
  "party.contact": {
    name: "Aylin Doğru",
    phone: "0532 555 10 01",
    opening_balance: "250,00",
  },
};
const goods: Use = (place, { id }) => [
  "inventory.goods.detail",
  { goods: place.receive([{ material: id, qty: KG }]).id },
];
const supplierOrder =
  (named: "material" | "supplier"): Use =>
  (place, { id }) => [
    "inventory.order.detail",
    {
      order: place.call<{ id: string }>("inventory.order.save", {
        supplier:
          named === "supplier"
            ? id
            : place.save<AnyRow>("party.contact", {
                name: "Toptancı",
                kind: "supplier",
              }).id,
        lines: [
          {
            material: named === "material" ? id : place.material("Un").id,
            qty: KG,
            unitPrice: 0,
            vatRate: 100,
          },
        ],
      }).id,
    },
  ];
const count: Use = (place, { id }) => {
  const { id: started } = place.call<{ id: string }>("inventory.count.start", {
    warehouse: null,
  });
  place.call("inventory.count.set", {
    count: started,
    material: id,
    counted: KG,
  });
  return ["inventory.count.detail", { count: started }];
};
const USES: Readonly<Record<string, Readonly<Record<string, Use>>>> = {
  "catalog.group": {
    product: (place, { id }) => {
      const { id: product } = place.product("Simit", 10 * TL, { group: id });
      return ["catalog.product:get", product];
    },
  },
  "catalog.product": {
    menu: (place, { id }) => [
      "catalog.menu:get",
      place.save<AnyRow>("catalog.menu", {
        name: "Sabah menüsü",
        price: 200 * TL,
        group: place.group(),
        choices: [{ part: "Ana", product: id }],
      }).id,
    ],
  },
  "inventory.material": {
    recipe: (place, row) => {
      const dish = place.product("Dolma", 90 * TL);
      place.recipe(dish, [[row, KG]]);
      return ["recipes.of", { product: dish.id }];
    },
    goods,
    order: supplierOrder("material"),
    count,
  },
  "recipes.recipe": {},
  "floor.table": {
    order: (place, { id }) => [
      "orders.detail",
      {
        order: place.order({ product: place.product("Çay", TL).id }, null, {
          kind: "table",
          tableId: id,
        }).id,
      },
    ],
  },
  "staff.employee": {},
  "party.contact": {
    order: (place, { id }) => [
      "orders.detail",
      {
        order: place.order({ product: place.product("Çay", TL).id }, null, {
          kind: "takeaway",
          contactId: id,
        }).id,
      },
    ],
    reservation: (place, { id }) => {
      place.call("reservations.book", {
        contactId: id,
        startsAt: "2026-12-23T19:30",
        guests: 2,
        minutes: 90,
        tables: [],
      });
      return ["reservations.list", { from: "2026-12-23", to: "2026-12-23" }];
    },
    "supplier order": supplierOrder("supplier"),
    goods: (place, { id }) => [
      "inventory.goods.detail",
      {
        goods: place.receive([{ material: place.material("Un").id, qty: KG }], {
          supplier: id,
        }).id,
      },
    ],
  },
};
/** What a sold dish and a waiter leave behind keeps their names: "Sil" takes them, and so does the undo. */
const KEEPS: Readonly<Record<string, Use>> = {
  "catalog.product": (place, { id }) => [
    "orders.detail",
    { order: place.order({ product: id }).id },
  ],
  "staff.employee": (place, { id }) => [
    "orders.detail",
    {
      order: place.order({ product: place.product("Çay", TL).id }, null, {
        kind: "counter",
        waiterId: id,
      }).id,
    },
  ],
};
/** A place with one record imported. */
const imported = (channel: string) => {
  const place = larder();
  place.material("Kıyma");
  place.product("Köfte", 300 * TL);
  place.table("Masa 1");
  place.group();
  const before = new Set(place.rows(channel).map(({ id }) => id));
  const row = KINDS[channel] as Readonly<Record<string, string>>;
  const { batchId } = place.answer<{ batchId: number }>(
    `${channel}:import-commit`,
    {
      fileName: "liste.xlsx",
      mapping: Object.fromEntries(
        Object.keys(row).map((field, at) => [field, at])
      ),
      rows: [Object.values(row)],
    }
  );
  const added = place.rows(channel).find(({ id }) => !before.has(id)) as AnyRow;
  return {
    added,
    place,
    undo: () => place.answer<Undone>(`${channel}:import-undo`, batchId),
  };
};

it("asks every kind of record a file brings", () => {
  const brought = ALL_RECORDS.filter(
    ({ import: file }) => file !== undefined && file !== false
  );
  expect(brought.map(({ channel }) => channel).toSorted()).toEqual(
    Object.keys(KINDS).toSorted()
  );
});

it.each(Object.keys(KINDS))("takes back an unused %s", (channel) => {
  const { added, place, undo } = imported(channel);
  expect(undo()).toMatchObject({ done: 1, skipped: [] });
  expect(place.rows(channel).map(({ id }) => id)).not.toContain(added.id);
});

/** The record as it is now, taken by "Sil". */
const removeIn = (place: Larder, channel: string, id: string) => {
  const { version } = place
    .rows(channel)
    .find((row) => row.id === id) as AnyRow;
  return place.answer<{ ok: boolean }>(`${channel}:remove`, { id, version });
};

it.each(
  Object.entries(USES).flatMap(([channel, uses]) =>
    Object.entries(uses).map(([name, use]) => [channel, name, use] as const)
  )
)("leaves a %s used by: %s", (channel, _name, use) => {
  const { added, place, undo } = imported(channel);
  const [read, input] = use(place, added);
  expect(removeIn(place, channel, added.id).ok).toBe(false);
  expect(undo()).toMatchObject({
    done: 0,
    skipped: [expect.objectContaining({})],
  });
  expect(place.rows(channel).map(({ id }) => id)).toContain(added.id);
  place.call(read, input);
});

it.each(Object.entries(KEEPS))("keeps the name of a %s", (channel, use) => {
  const { added, place, undo } = imported(channel);
  const [read, input] = use(place, added);
  const before = place.call(read, input);
  expect(undo()).toMatchObject({ done: 1, skipped: [] });
  expect(place.call(read, input)).toEqual(before);
});

// A file whose import was taken back by an earlier version: what names the record opens by its name.
it.each([
  ["party.contact", "party_contact", "order", "Aylin Doğru"],
  ["party.contact", "party_contact", "supplier order", "Aylin Doğru"],
  ["party.contact", "party_contact", "goods", "Aylin Doğru"],
  ["catalog.product", "product_product", "menu", "Sabah menüsü"],
  ["inventory.material", "product_product", "recipe", "Biber"],
  ["inventory.material", "product_product", "order", "Biber"],
] as const)(
  "opens what names a %s (%s) already gone: %s",
  (channel, table, name, said) => {
    const { added, place } = imported(channel);
    const [read, input] = (USES[channel]?.[name] as Use)(place, added);
    place
      .engine()
      .data.db.prepare(`UPDATE ${table} SET deleted_at = ? WHERE id = ?`)
      .run("2026-12-22T09:00:00.000Z", added.id);
    expect(JSON.stringify(place.call(read, input))).toContain(said);
  }
);

/** What named the material and is over: deleted, called off, closed. */
const OVER: Readonly<Record<string, (place: Larder, row: AnyRow) => void>> = {
  "a deleted draft order": (place, row) => {
    const { id, version } = place.call<AnyRow>(
      ...supplierOrder("material")(place, row)
    );
    place.call("inventory.order.remove", { order: id, version });
  },
  "a cancelled order": (place, row) => {
    const { id, version } = place.call<AnyRow>(
      ...supplierOrder("material")(place, row)
    );
    place.call("inventory.order.give", { order: id, version });
    place.call("inventory.order.cancel", { order: id, reason: "Vazgeçildi" });
  },
  // One of its two materials came; the other is waited for until the order is closed.
  "a closed order": (place, row) => {
    const supplier = place.save<AnyRow>("party.contact", {
      name: "Toptancı",
      kind: "supplier",
    }).id;
    const other = place.material("Un");
    const { id: order } = place.call<{ id: string }>("inventory.order.save", {
      supplier,
      lines: [row, other].map(({ id }) => ({
        material: id,
        qty: KG,
        unitPrice: 0,
        vatRate: 100,
      })),
    });
    const { lines, version } = place.call<
      AnyRow & { readonly lines: readonly { id: string }[] }
    >("inventory.order.detail", { order });
    place.call("inventory.order.give", { order, version });
    place.receive([{ material: other.id, qty: KG, orderLine: lines[1]?.id }], {
      supplier,
      order,
    });
    const isHeld = () =>
      expect(removeIn(place, "inventory.material", row.id)).toMatchObject({
        ok: false,
      });
    isHeld();
    place.call("inventory.order.close", { order });
    place.call("inventory.order.reopen", { order });
    isHeld();
    place.call("inventory.order.close", { order });
  },
  "a cancelled count": (place, row) => {
    place.call("inventory.count.cancel", count(place, row)[1]);
  },
  "a deleted recipe": (place, row) => {
    const { id, version } = place.recipe(place.product("Dolma", 90 * TL), [
      [row, KG],
    ]);
    place.call("recipes.recipe:remove", { id, version });
  },
  "the recipe of a deleted dish": (place, row) => {
    const dish = place.product("Dolma", 90 * TL);
    place.recipe(dish, [[row, KG]]);
    expect(removeIn(place, "catalog.product", dish.id).ok).toBe(true);
  },
  "a deleted option group": (place, row) => {
    const { id } = place.save<AnyRow>("catalog.option-group", {
      name: "Ek",
      min_select: 0,
      max_select: 1,
      options: [{ name: "Biberli", price_delta: 0, effect: "add" }],
    });
    const [option] = place.call<readonly AnyRow[]>("recipes.options", {
      group: id,
    });
    place.call("recipes.option.save", {
      option: option?.id,
      lines: [{ material: row.id, qty: 100 }],
    });
    expect(removeIn(place, "inventory.material", row.id).ok).toBe(false);
    expect(removeIn(place, "catalog.option-group", id).ok).toBe(true);
  },
};

it.each(Object.entries(OVER))("lets a material go after %s", (_name, use) => {
  const place = larder();
  const material = place.material("Biber");
  use(place, material);
  expect(removeIn(place, "inventory.material", material.id)).toMatchObject({
    ok: true,
  });
});

it("says a material is waited for, with no movement of its own", () => {
  const place = larder();
  for (const [name, said] of [
    ["order", "bekleyen bir tedarikçi siparişinde"],
    ["count", "süren sayımda"],
  ] as const) {
    const material = place.material(`Biber ${name}`);
    USES["inventory.material"]?.[name]?.(place, material);
    expect(removeIn(place, "inventory.material", material.id)).toMatchObject({
      ok: false,
      message: expect.stringContaining(said),
    });
  }
});

it("sells and lists a dish whose material was already taken back", () => {
  const { added, place } = imported("inventory.material");
  const dish = place.product("Dolma", 90 * TL);
  const mix = place.material("Harç", { is_made: true });
  place.recipe(mix, [[added, KG]]);
  place.recipe(dish, [
    [added, KG / 10],
    [mix, KG / 10],
  ]);
  const [, started] = count(place, added);
  const { data } = place.engine();
  // As the earlier versions left it: the card and what is kept of it gone, the recipe still naming it.
  for (const table of ["product_product", "product_variant"])
    data.db
      .prepare(
        `UPDATE ${table} SET deleted_at = ? WHERE ${table === "product_product" ? "id" : "product_id"} = ?`
      )
      .run("2026-12-22T09:00:00.000Z", added.id);
  expect(place.send(place.order({ product: dish.id }).id).status).toBe("open");
  expect(place.dish(dish).recipes).toMatchObject([
    { lines: [{ name: "Biber" }, { name: "Harç" }] },
  ]);
  expect(JSON.stringify(place.call("recipes.list", {}))).toContain("Dolma");
  place.call("inventory.count.post", started);
  // It is in no new recipe, order or count.
  expect(
    place.refused("inventory.receive", {
      lines: [{ material: added.id, qty: KG, unitPrice: 0, vatRate: 100 }],
    })
  ).toBe("Malzeme bulunamadı.");
});

/** Every query answered while `work` runs. */
const askedDuring = (work: () => void): ReadonlySet<string> => {
  const asked = new Set<string>();
  const { all, get } = StatementSync.prototype;
  const stop = (): void => {
    Object.assign(StatementSync.prototype, { all, get });
  };
  onTestFinished(stop);
  const watched = (answer: (...params: never[]) => unknown) =>
    function (this: StatementSync, ...params: never[]): unknown {
      asked.add(this.sourceSQL);
      return answer.apply(this, params);
    };
  Object.assign(StatementSync.prototype, {
    all: watched(all as never),
    get: watched(get as never),
  });
  work();
  stop();
  return asked;
};

it("asks what uses a record by an index, however many papers there are", () => {
  const place = larder();
  const taken = {
    "catalog.group": { id: place.group("Boş") },
    "catalog.product": place.product("Simit", 10 * TL),
    "inventory.material": place.material("Biber"),
    "floor.table": place.table("Masa 9"),
    "staff.employee": place.courier("Can"),
    "party.contact": place.customer("Aylin Doğru"),
  };
  // What its page has read is not the check's.
  const rows = Object.entries(taken).map(([channel, { id }]) => ({
    channel,
    id,
    version: place.rows(channel).find((row) => row.id === id)?.version,
  }));
  const asked = askedDuring(() => {
    for (const { channel, ...row } of rows)
      expect(place.answer(`${channel}:remove`, row)).toMatchObject({
        ok: true,
      });
  });
  const { db } = place.engine().data;
  // A search by a kind alone goes through every paper there is, as a scan does.
  const whole = /^SCAN |^SEARCH .*\((?:item_type|kind|status|type)=\?\)$/u;
  const read = [...asked].flatMap((sql) =>
    (
      db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as { detail: string }[]
    ).flatMap(({ detail }) =>
      whole.test(detail) ? [detail.split(" USING")[0]] : []
    )
  );
  expect(asked.size).toBeGreaterThan(20);
  // Not a table that grows with the papers: a value given, the group's own ancestors, the last line of
  // the journal, the one count and the one day under way, the card itself, a text index asked by its
  // row and the ties between people.
  expect([...new Set(read)].toSorted()).toEqual([
    "SCAN (subquery-1)",
    "SCAN CONSTANT ROW",
    "SCAN c",
    "SCAN data_journal",
    "SCAN json_each VIRTUAL TABLE INDEX 1:",
    "SCAN party_contact_link",
    "SCAN product_product_fts VIRTUAL TABLE INDEX 0:=",
    "SCAN sqlite_schema",
    "SCAN up",
    "SEARCH restaurant_business_day",
  ]);
});
