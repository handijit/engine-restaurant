import { expect, it } from "vitest";

import { openVenue } from "../support/restaurant";
import type { AnyRow } from "../support/restaurant";

type Plan = {
  readonly halls: readonly AnyRow[];
  readonly tables: readonly (AnyRow & {
    readonly name: string;
    readonly x: number;
    readonly y: number;
  })[];
};

it("stands the tables on the plan, each known to the reservations", () => {
  const venue = openVenue();
  const plan = (): Plan => venue.call<Plan>("floor.plan");
  for (const name of ["Masa 10", "Masa 2", "Masa 1"]) venue.table(name);
  expect(venue.rows("floor.table").map(({ name }) => name)).toEqual([
    "Masa 1",
    "Masa 2",
    "Masa 10",
  ]);
  expect(plan().tables.map(({ name, x, y }) => [name, x, y])).toEqual([
    ["Masa 10", 0, 0],
    ["Masa 2", 1, 0],
    ["Masa 1", 2, 0],
  ]);
  const [ten, two] = plan().tables as [Plan["tables"][number], AnyRow];
  const hall = (plan().halls[0] as AnyRow).id;
  const move = (places: object[]) =>
    venue.refusal("floor.layout.save", { hall, places });
  expect(move([{ id: ten.id, x: 1, y: 0 }])).toBe("CONFLICT");
  expect(
    move([
      { id: ten.id, x: 1, y: 0 },
      { id: two.id, x: 0, y: 0 },
    ])
  ).toBeUndefined();
  expect(plan().tables.map(({ name }) => name)).toEqual([
    "Masa 2",
    "Masa 10",
    "Masa 1",
  ]);
  expect(venue.read("SELECT name FROM scheduling_resource")).toHaveLength(3);
});

it("names a table once in its hall, and keeps a hall that has tables", () => {
  const venue = openVenue();
  const table = venue.table("Masa 1");
  const garden = venue.save("floor.hall", { name: "Bahçe" });
  const salon = venue
    .rows("floor.hall")
    .find(({ name }) => name === "Salon") as AnyRow;
  const save = (values: object) => venue.refusal("floor.table:save", values);
  expect(save({ name: "MASA 1", hall: salon.id, capacity: 2 })).toBe(
    "CONFLICT"
  );
  expect(
    save({ name: "Masa 1", hall: garden.id, capacity: 2 })
  ).toBeUndefined();
  expect(venue.refusal("floor.hall:save", { name: "bahçe" })).toBe("CONFLICT");
  expect(
    venue.refusal("floor.hall:remove", {
      id: salon.id,
      version: salon.version,
    })
  ).toBe("CONFLICT");
  expect(
    venue.rows("floor.table", { filters: { hall: [garden.id] } })
  ).toHaveLength(1);
  const moved = venue.save(
    "floor.table",
    { hall: garden.id, name: "Masa 9", shape: "round" },
    table
  );
  expect(moved).toMatchObject({ hall_name: "Bahçe", shape: "round" });
  expect(
    venue.call<Plan>("floor.plan").tables.map(({ x, y }) => [x, y])
  ).toEqual([
    [0, 0],
    [1, 0],
  ]);
  venue.call("floor.hall:remove", { id: salon.id, version: salon.version });
});

it("adds many at once, all of them or none", () => {
  const venue = openVenue();
  const { id: hall } = venue.save("floor.hall", { name: "Teras" });
  const add = (first: number) =>
    venue.refusal("floor.table.add-many", {
      hall,
      prefix: "Teras",
      first,
      count: 14,
      capacity: 2,
      shape: "round",
    });
  expect(add(1)).toBeUndefined();
  expect(add(10)).toBe("CONFLICT");
  expect(venue.rows("floor.table")).toHaveLength(14);
  expect(venue.call<Plan>("floor.plan").tables.at(-1)).toMatchObject({
    name: "Teras 14",
    x: 1,
    y: 1,
  });
});

it("takes a table and a hall out of use, their names kept in the old orders", () => {
  const venue = openVenue();
  const plan = () =>
    venue.call<Plan & { retired: Record<"halls" | "tables", AnyRow[]> }>(
      "floor.plan"
    );
  const soup = venue.product("Mercimek çorbası", 9_000).id;
  const one = venue.table("Masa 1");
  const two = venue.table("Masa 2");
  const hall = plan().halls[0]?.id as string;
  const use = (record: "hall" | "table", id: string, active: boolean) =>
    venue.refusal(`floor.${record}.use`, { id, active });
  const at = (table: string) => ({
    order: null,
    open: { kind: "table", tableId: table },
    line: { product: soup },
  });
  const { order } = venue.call<{ order: { id: string } }>(
    "orders.line.add",
    at(one.id)
  );
  // A check is open: neither the table nor its hall leaves the plan.
  expect(use("table", one.id, false)).toBe("CONFLICT");
  expect(use("hall", hall, false)).toBe("CONFLICT");
  venue.call("orders.move-table", { order: order.id, table: two.id });
  expect(use("table", one.id, false)).toBeUndefined();
  expect(plan().tables.map(({ name }) => name)).toEqual(["Masa 2"]);
  expect(plan().retired.tables).toMatchObject([{ name: "Salon / Masa 1" }]);
  expect(venue.refusal("orders.line.add", at(one.id))).toBe("INVALID");
  expect(
    venue.refusal("orders.move-table", { order: order.id, table: one.id })
  ).toBe("INVALID");
  // It has been ordered at, so it is kept; its square is free for another.
  const { version } = venue.call<AnyRow & { version: number }>(
    "floor.table:get",
    one.id
  );
  expect(venue.refusal("floor.table:remove", { id: one.id, version })).toBe(
    "CONFLICT"
  );
  expect(venue.table("Masa 3")).toBeDefined();
  expect(plan().tables[0]).toMatchObject({ name: "Masa 3", x: 0, y: 0 });
  expect(
    venue.rows("floor.table", { filters: { active: false } })
  ).toHaveLength(1);
  expect(use("table", one.id, true)).toBeUndefined();
  expect(plan().tables.at(-1)).toMatchObject({ name: "Masa 1", x: 2, y: 0 });
  expect(plan().retired.tables).toEqual([]);

  const garden = venue.save("floor.hall", { name: "Bahçe" });
  venue.save("floor.table", { hall: garden.id, name: "Masa 1", capacity: 2 });
  expect(use("hall", garden.id, false)).toBeUndefined();
  expect(plan()).toMatchObject({
    halls: [{ name: "Salon" }],
    retired: { halls: [{ name: "Bahçe" }], tables: [] },
  });
  expect(plan().tables).toHaveLength(3);
  venue.call("core.undo", venue.call<object>("core.undo.peek"));
  expect(plan().halls).toHaveLength(2);
});

it("is not there in a fast food", () => {
  const venue = openVenue({ kind: "fast_food" });
  for (const channel of ["floor.plan", "floor.table:list"])
    expect(() => venue.call(channel, {})).toThrow(
      "Bu bölüm bu programda kapalı."
    );
});
