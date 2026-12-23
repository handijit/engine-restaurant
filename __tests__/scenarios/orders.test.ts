import { describe, expect, it } from "vitest";

import type { OrderAnswer, OrderView } from "@handijitcom/engine-restaurant";
import { openVenue } from "../support/restaurant";
import type { AnyRow, Venue } from "../support/restaurant";

const ONE = 10_000;

type Counter = {
  readonly add: (
    order: string | null,
    product: string,
    values?: object,
    open?: object
  ) => OrderView;
  readonly send: (order: string, course?: number) => OrderAnswer;
  readonly get: (order: string) => OrderView;
  readonly line: (order: string, name: string) => OrderView["lines"][number];
};
const till = (venue: Venue): Counter => {
  const get = (order: string) => venue.call<OrderView>("orders.get", { order });
  return {
    get,
    add: (order, product, values = {}, open = { kind: "counter" }) =>
      venue.call<OrderAnswer>("orders.line.add", {
        order,
        open,
        line: { product, ...values },
      }).order,
    send: (order, course) =>
      venue.call<OrderAnswer>("orders.send", {
        order,
        ...(course === undefined ? {} : { course }),
      }),
    line: (order, name) =>
      get(order).lines.find(
        (line) => line.name === name
      ) as OrderView["lines"][number],
  };
};
/** A place with a kitchen, a bar and dishes of both. */
const openKitchen = () => {
  const venue = openVenue();
  const [bar, kitchen] = venue.rows("kitchen.station") as [AnyRow, AnyRow];
  return {
    venue,
    ...till(venue),
    bar: bar.id,
    kitchen: kitchen.id,
    kebap: venue.product("Kebap", 40_000, { station: kitchen.id }).id,
    soup: venue.product("Çorba", 12_000, { station: kitchen.id }).id,
    ayran: venue.product("Ayran", 4_000, { station: bar.id }).id,
    water: venue.product("Su", 2_000).id,
  };
};
const at = (table: AnyRow) => ({ kind: "table", tableId: table.id });

describe("an order", () => {
  it("opens with its first dish, one a table, numbered by the day", () => {
    const place = openKitchen();
    const { add, get, kebap, soup, venue } = place;
    const table = venue.table("Masa 1");
    const first = add(null, kebap, {}, { ...at(table), guests: 4 });
    expect(first).toMatchObject({
      no: 1,
      name: "Masa 1",
      guests: 4,
      status: "open",
      total: 40_000,
      hasDrafts: true,
      date: "2026-12-22",
    });
    // The same dish again is one more of the line; another note is another line.
    add(first.id, kebap);
    add(first.id, kebap, { note: "Acısız" });
    expect(get(first.id).lines.map(({ note, qty }) => [note, qty])).toEqual([
      ["", 2 * ONE],
      ["Acısız", ONE],
    ]);
    expect(
      venue.refusal("orders.line.add", {
        order: null,
        open: at(table),
        line: { product: soup },
      })
    ).toBe("CONFLICT");
    expect(
      venue.refusal("orders.line.add", {
        order: null,
        open: { kind: "table" },
        line: { product: soup },
      })
    ).toBe("INVALID");
    expect(add(null, soup)).toMatchObject({ no: 2, name: "Sipariş 2" });
    expect(venue.call<OrderView[]>("orders.active")).toHaveLength(1);
    expect(
      venue.refusal("floor.table:remove", {
        id: table.id,
        version: table.version,
      })
    ).toBe("CONFLICT");
  });

  it("is written to the day it began on, past midnight too (S09)", () => {
    const place = openKitchen();
    place.venue.at("2026-12-22T23:30");
    place.add(null, place.soup);
    place.venue.at("2026-12-23T00:40");
    expect(place.add(null, place.soup)).toMatchObject({
      no: 2,
      date: "2026-12-22",
    });
  });

  it("changes freely until it is sent, and is not kept when it is left empty", () => {
    const { add, ayran, get, send, soup, venue } = openKitchen();
    const table = venue.table("Masa 1");
    const order = add(null, soup, {}, at(table));
    const { id } = order.lines[0] as { id: string };
    const change = (to: object) =>
      venue.refusal("orders.line.change", { line: id, ...to });
    expect(change({ delta: 2 * ONE })).toBeUndefined();
    expect(change({ note: " az tuzlu ", course: 1 })).toBeUndefined();
    expect(change({ delta: -3 * ONE })).toBe("INVALID");
    expect(get(order.id).lines[0]).toMatchObject({
      qty: 3 * ONE,
      amount: 36_000,
      note: "az tuzlu",
      course: 1,
    });
    venue.call("orders.line.drop", { line: id });
    expect(get(order.id)).toMatchObject({ status: "cancelled", total: 0 });
    // The table is free again.
    const next = add(null, ayran, {}, at(table));
    send(next.id);
    const line = get(next.id).lines[0] as OrderView["lines"][number];
    expect(
      venue.refusal("orders.line.change", { line: line.id, delta: ONE })
    ).toBe("WRONG_STATUS");
    expect(venue.refusal("orders.line.drop", { line: line.id })).toBe(
      "WRONG_STATUS"
    );
    expect(venue.refusal("orders.line.drop", { line: "yok" })).toBe(
      "NOT_FOUND"
    );
    expect(venue.refusal("orders.get", { order: "yok" })).toBe("NOT_FOUND");
  });

  it("takes a dish back with Geri al to the way it was", () => {
    const { add, get, soup, venue } = openKitchen();
    const { id } = add(null, soup);
    add(id, soup);
    const { step } = venue.call<{ step: number }>("core.undo.peek");
    venue.call("core.undo", { step });
    expect(get(id).lines[0]).toMatchObject({ qty: ONE });
  });

  it("keeps who serves it, for whom and what was said", () => {
    const { add, soup, venue } = openKitchen();
    const waiter = venue.save("staff.employee", {
      name: "Ali",
      duty: "waiter",
    });
    const { id } = add(null, soup);
    expect(
      venue.call<OrderAnswer>("orders.update", {
        order: id,
        waiterId: waiter.id,
        guests: 2,
        note: "Pencere kenarı",
        contactId: null,
      }).order
    ).toMatchObject({
      waiterName: "Ali",
      guests: 2,
      note: "Pencere kenarı",
      contactName: null,
    });
  });
});

describe("a dish", () => {
  it("costs its portion with its options, each asked as often as it wants", () => {
    const { add, kitchen, venue } = openKitchen();
    const size = venue.save("catalog.option-group", {
      name: "Boy",
      min_select: 1,
      max_select: 1,
      options: [
        { name: "Orta", effect: "choose" },
        { name: "Büyük", effect: "choose", price_delta: 1_500 },
      ],
    });
    const { id } = venue.product("Latte", 0, {
      station: kitchen,
      option_groups: [size.id],
      has_portions: true,
      portions: [
        { name: "Sıcak", price: 9_000 },
        { name: "Soğuk", price: 10_000 },
      ],
    });
    const card = venue.call<{
      portions: { id: string }[];
      optionGroups: { options: { id: string }[] }[];
    }>("catalog.card", { product: id });
    const options = card.optionGroups[0]?.options.map((each) => each.id);
    const cold = card.portions[1]?.id;
    expect(
      add(null, id, { portion: cold, options: [options?.[1]], qty: 2 * ONE })
    ).toMatchObject({ total: 23_000, lines: [{ portion: "Soğuk" }] });
    const refused = (line: object) =>
      venue.refusal("orders.line.add", {
        order: null,
        line: { product: id, ...line },
      });
    expect(refused({})).toBe("INVALID");
    expect(refused({ options })).toBe("INVALID");
    expect(refused({ options: ["yok"] })).toBe("INVALID");
    expect(refused({ portion: "yok", options: [options?.[0]] })).toBe(
      "INVALID"
    );
    venue.call("catalog.sold-out.set", { product: id, soldOut: true });
    expect(refused({ options: [options?.[0]] })).toBe("BLOCKED");
  });

  it("is never sold below nothing", () => {
    const { venue } = openKitchen();
    const less = venue.save("catalog.option-group", {
      name: "Eksik",
      min_select: 0,
      max_select: 1,
      options: [{ name: "Yarısı", effect: "remove", price_delta: -9_000 }],
    });
    const { id } = venue.product("Tost", 5_000, { option_groups: [less.id] });
    const [group] = venue.call<{
      optionGroups: { options: { id: string }[] }[];
    }>("catalog.card", { product: id }).optionGroups;
    expect(
      venue.refusal("orders.line.add", {
        order: null,
        line: { product: id, options: [group?.options[0]?.id] },
      })
    ).toBe("INVALID");
  });

  it("of a menu goes to its own place, at the menu's price", () => {
    const { add, ayran, bar, get, kebap, kitchen, send, venue, water } =
      openKitchen();
    const menu = venue.save("catalog.menu", {
      name: "Öğle menüsü",
      group: venue.group(),
      price: 45_000,
      choices: [
        { part: "Ana ürün", product: kebap },
        { part: "İçecek", product: ayran, extra: 500 },
        { part: "İçecek", product: water },
      ],
    });
    expect(
      venue.refusal("orders.line.add", {
        order: null,
        line: { product: menu.id },
      })
    ).toBe("INVALID");
    const { id } = add(null, menu.id, {
      choices: [{ part: "İçecek", product: ayran }],
    });
    const line = get(id).lines[0] as OrderView["lines"][number];
    expect(line).toMatchObject({ total: 45_500 });
    expect(line.parts.map(({ name }) => name)).toEqual(["Kebap", "Ayran"]);
    venue.call("orders.line.change", { line: line.id, delta: ONE });
    expect(send(id).tickets).toHaveLength(2);
    expect(
      venue.read(
        `SELECT station_id AS station, json_extract(lines_json, '$[0].qty') AS qty
          FROM restaurant_kitchen_ticket ORDER BY station_id = ?`,
        bar
      )
    ).toEqual([
      { station: kitchen, qty: 2 * ONE },
      { station: bar, qty: 2 * ONE },
    ]);
    // One of the two menus is taken back with its dishes.
    venue.call("orders.line.void", {
      line: line.id,
      qty: ONE,
      reasonId: venue.reason("void"),
    });
    expect(get(id)).toMatchObject({ total: 45_500 });
    expect(
      venue.call<{ lines: { qty: number }[] }[]>("kitchen.board", {
        station: bar,
      })[0]?.lines
    ).toMatchObject([{ qty: ONE }]);
  });
});

describe("the kitchen", () => {
  it("holds a main course back while the table has not had its starter", () => {
    const { add, soup, venue } = openKitchen();
    const course = (name: string, value: string) =>
      venue.save("catalog.group", { name, course: value }).id;
    const [starters, mains] = [course("Çorbalar", "1"), course("Izgara", "2")];
    const dish = (name: string, group: string) =>
      venue.product(name, 30_000, { group }).id;
    const [broth, kebap, meatballs] = [
      dish("Yayla", starters as string),
      dish("Beyti", mains as string),
      dish("Pirzola", mains as string),
    ];
    const held = ({ lines }: OrderView) =>
      lines.map(({ course: turn, held: waits, name }) => [name, turn, waits]);
    // Alone it goes at once; the starter written after it still comes first.
    const first = add(
      null,
      kebap,
      {},
      {
        kind: "table",
        tableId: venue.table("Masa 5").id,
      }
    );
    expect(held(first)).toEqual([["Beyti", 2, false]]);
    expect(held(add(first.id, broth))).toEqual([
      ["Beyti", 2, true],
      ["Yayla", 1, false],
    ]);
    // One said to come together with the starter does, and what has no turn waits for nothing.
    add(first.id, meatballs, { held: false });
    expect(held(add(first.id, soup)).slice(2)).toEqual([
      ["Pirzola", 2, false],
      ["Çorba", 0, false],
    ]);
    // A second starter changes nothing of what was said.
    expect(held(add(first.id, broth, { note: "Tuzsuz" }))[2]).toEqual([
      "Pirzola",
      2,
      false,
    ]);
    // There is no meal at the counter.
    expect(held(add(add(null, broth).id, kebap))).toEqual([
      ["Yayla", 0, false],
      ["Beyti", 0, false],
    ]);
  });

  it("gets each place its own slip, and a held course when its turn comes (S01)", () => {
    const { add, ayran, bar, kebap, kitchen, send, soup, venue, water } =
      openKitchen();
    const { id } = add(null, soup, { course: 1 }, at(venue.table("Masa 4")));
    add(id, ayran);
    add(id, water);
    add(id, kebap, { course: 2, held: true, note: "Az pişmiş" });
    const sent = send(id);
    expect(sent.tickets).toHaveLength(2);
    expect(sent.order).toMatchObject({ hasDrafts: false, heldCourses: [2] });
    // What is made nowhere is on the table already.
    expect(sent.order.lines.map(({ status }) => status)).toEqual([
      "sent",
      "sent",
      "served",
      "draft",
    ]);
    expect(venue.refusal("orders.send", { order: id })).toBe("CONFLICT");
    const [ticket] = send(id, 2).tickets as [string];
    const slip = venue.answer("outputs.render", {
      output: "kitchen-ticket",
      record: ticket,
    }) as { value: { html: string; title: string } };
    expect(slip.value.title).toBe("Mutfak fişi · Masa 4");
    for (const text of ["Sırası geldi", "Kebap", "Az pişmiş", "Ana yemek"])
      expect(slip.value.html).toContain(text);
    expect(slip.value.html).toContain("MALİ DEĞERİ YOKTUR - FİŞ YERİNE GEÇMEZ");
    // No price is on it.
    expect(slip.value.html).not.toMatch(/400|TL|₺/);

    const cards = venue.call<{ stationId: string; lines: AnyRow[] }[]>(
      "kitchen.board",
      { station: kitchen }
    );
    expect(cards).toMatchObject([
      { name: "Masa 4", targetMin: 15, lines: [{}, {}] },
    ]);
    const lines = cards[0]?.lines.map((line) => line.id);
    venue.call("kitchen.mark", { lines, status: "ready" });
    expect(
      venue.call<{ tables: AnyRow[] }>("floor.plan").tables[0]
    ).toMatchObject({
      order: { total: 58_000, hasReady: true, isLong: false },
    });
    venue.call("kitchen.mark", { lines, status: "served" });
    expect(venue.call("kitchen.board", { station: null })).toMatchObject([
      { stationId: bar },
    ]);
    venue.call("kitchen.mark", { lines, status: "sent" });
    venue.at("2026-12-22T15:00");
    expect(
      venue.call<{ tables: AnyRow[] }>("floor.plan").tables[0]
    ).toMatchObject({ order: { hasReady: false, isLong: true } });
    expect(
      venue.refusal("kitchen.mark", { lines: ["yok"], status: "ready" })
    ).toBe("NOT_FOUND");
  });

  it("prints a slip on its place's printer and keeps the one that failed (S06)", () => {
    const { add, kitchen, send, soup, venue } = openKitchen();
    const { id, kind } = add(null, soup);
    const { tickets } = send(id);
    const jobs = () =>
      venue.call<unknown[]>("kitchen.print.jobs", {
        tickets: [...tickets, "yok"],
      });
    expect(jobs()).toEqual([]);
    const printer = {
      printer: "EPSON",
      backup: "KASA",
      paper: "receipt-58",
      copies: 2,
    };
    venue.call("core.settings.save", {
      key: "devices.printers",
      value: {
        receipt: { printer: "", paper: "receipt-80" },
        stations: { [kitchen]: printer },
      },
    });
    expect(jobs()).toEqual([
      { ...printer, ticket: tickets[0], station: "Mutfak" },
    ]);
    // The packets come out by the door; the place's own printer keeps the rest.
    const route = (byKind: object, version: number) => {
      venue.call("core.settings.save", {
        key: "devices.printers",
        version,
        value: {
          receipt: { printer: "", paper: "receipt-80" },
          stations: { [kitchen]: { ...printer, byKind } },
        },
      });
      return jobs();
    };
    expect(route({ [kind]: "KAPI" }, 1)).toEqual([
      { ...printer, printer: "KAPI", ticket: tickets[0], station: "Mutfak" },
    ]);
    expect(route({ delivery: "KAPI" }, 2)).toMatchObject([
      { printer: "EPSON" },
    ]);
    venue.call("core.settings.save", {
      key: "devices.printers",
      version: 3,
      value: {
        receipt: { printer: "", paper: "receipt-80" },
        stations: { [kitchen]: { ...printer, printer: "" } },
      },
    });
    expect(jobs()).toEqual([]);
    const printed = (error: string | null, ticket = tickets[0]) =>
      venue.refusal("kitchen.printed", { ticket, printer: "EPSON", error });
    printed("Yazıcı yanıt vermedi.");
    expect(venue.call("kitchen.unprinted")).toMatchObject([
      { station: "Mutfak", name: "Sipariş 1", error: "Yazıcı yanıt vermedi." },
    ]);
    printed(null);
    expect(venue.call("kitchen.unprinted")).toEqual([]);
    expect(printed(null, "yok")).toBe("NOT_FOUND");
    expect(
      venue.answer("outputs.render", {
        output: "kitchen-ticket",
        record: tickets[0],
      })
    ).toMatchObject({
      value: { html: expect.stringContaining("yeniden basıldı") as string },
    });
    expect(
      venue.answer("outputs.render", {
        output: "kitchen-ticket",
        record: "yok",
      })
    ).toMatchObject({ ok: false });
  });
});

describe("what is taken back, given free or made cheaper", () => {
  it("needs a reason, and leaves the sent line as it was", () => {
    const { add, get, kebap, line, send, venue } = openKitchen();
    const { id } = add(null, kebap, { qty: 3 * ONE });
    const { id: dish } = line(id, "Kebap");
    const back = (values: object) =>
      venue.refusal("orders.line.void", {
        line: dish,
        reasonId: venue.reason("void"),
        ...values,
      });
    expect(back({})).toBe("WRONG_STATUS");
    send(id);
    expect(back({ reasonId: venue.reason("comp") })).toBe("INVALID");
    expect(back({ qty: 4 * ONE })).toBe("INVALID");
    expect(back({ qty: ONE, note: "Soğuk geldi" })).toBeUndefined();
    expect(get(id)).toMatchObject({
      total: 80_000,
      lines: [{ qty: 2 * ONE, voided: ONE }],
    });
    expect(back({})).toBeUndefined();
    expect(back({})).toBe("INVALID");
    expect(get(id)).toMatchObject({ total: 0, lines: [{ qty: 0 }] });
    expect(
      venue.read(
        "SELECT action, amount, note FROM restaurant_audit_event ORDER BY at, id"
      )
    ).toEqual([
      { action: "void", amount: 40_000, note: "Soğuk geldi" },
      { action: "void", amount: 80_000, note: "" },
    ]);
  });

  it("asks nothing for a free one, of two only one if so wanted", () => {
    const { add, get, soup, venue } = openKitchen();
    const { id, lines } = add(null, soup, { qty: 2 * ONE });
    const line = lines[0]?.id;
    const reason = { reasonId: venue.reason("comp") };
    const comp = (values: object) =>
      venue.call<OrderAnswer>("orders.line.comp", { line, ...values }).order;
    expect(comp({ qty: ONE, reason })).toMatchObject({
      gross: 24_000,
      comp: 12_000,
      total: 12_000,
      lines: [{ isComp: false }, { isComp: true }],
    });
    const free = get(id).lines.find(({ isComp }) => isComp)?.id;
    comp({ line: free, reason: null });
    // Nothing to take back twice.
    comp({ line: free, reason: null });
    expect(get(id)).toMatchObject({ comp: 0, total: 24_000 });
    expect(
      venue.refusal("orders.line.comp", { line, qty: 5 * ONE, reason })
    ).toBe("INVALID");
  });

  it("spreads a discount to the kuruş, and what is taken back takes its share", () => {
    const { add, ayran, get, kebap, line, send, soup, venue } = openKitchen();
    const { id } = add(null, kebap, { qty: 3 * ONE });
    add(id, soup);
    add(id, ayran);
    send(id);
    const reason = { reasonId: venue.reason("discount") };
    const discount = (values: object) =>
      venue.refusal("orders.discount", {
        order: id,
        lines: null,
        reason,
        ...values,
      });
    expect(discount({ amount: 10_001 })).toBeUndefined();
    const { lines, total } = get(id);
    expect(total).toBe(136_000 - 10_001);
    expect(lines.reduce((sum, each) => sum + each.discount, 0)).toBe(10_001);
    expect(discount({ amount: 136_001 })).toBe("INVALID");
    expect(discount({ percent: 1_000, reason: null })).toBe("INVALID");
    expect(discount({ percent: 1_000 })).toBeUndefined();
    expect(get(id)).toMatchObject({ discount: 13_600, total: 122_400 });
    const kebaps = line(id, "Kebap").id;
    for (const left of [8_000, 4_000, 0]) {
      venue.call("orders.line.void", {
        line: kebaps,
        qty: ONE,
        reasonId: venue.reason("void"),
      });
      expect(line(id, "Kebap")).toMatchObject({
        discount: left,
        amount: left * 10,
      });
    }
    expect(discount({ amount: 0, reason: null })).toBeUndefined();
    expect(get(id)).toMatchObject({ discount: 0, total: 16_000 });
    expect(discount({ lines: [kebaps], percent: 1_000 })).toBe("CONFLICT");
  });

  it("sells at another price for a reason; quantity x price - discount stays the total", () => {
    const { add, get, kebap, line, send, venue } = openKitchen();
    const { id } = add(null, kebap, { qty: 2 * ONE });
    send(id);
    const dish = line(id, "Kebap").id;
    venue.call("orders.discount", {
      order: id,
      lines: [dish],
      amount: 50_000,
      reason: { reasonId: venue.reason("discount") },
    });
    venue.call("orders.line.void", {
      line: dish,
      qty: ONE,
      reasonId: venue.reason("void"),
    });
    venue.call("orders.line.price", {
      line: dish,
      unitPrice: 20_000,
      reasonId: venue.reason("price_override"),
    });
    const [only] = get(id).lines as [OrderView["lines"][number]];
    expect(only).toMatchObject({
      unitPrice: 20_000,
      listPrice: 40_000,
      qty: ONE,
      amount: 20_000,
      discount: 20_000,
      total: 0,
    });
  });

  it("cancels the order whole: what was sent is taken back, the rest is dropped", () => {
    const { add, ayran, get, kebap, send, soup, venue } = openKitchen();
    const table = venue.table("Masa 1");
    const { id } = add(null, kebap, {}, at(table));
    add(id, ayran);
    send(id);
    add(id, soup);
    expect(venue.refusal("orders.cancel", { order: id, reasonId: "" })).toBe(
      "INVALID"
    );
    const { order, tickets } = venue.call<OrderAnswer>("orders.cancel", {
      order: id,
      reasonId: venue.reason("cancel"),
    });
    expect(tickets).toHaveLength(2);
    expect(order).toMatchObject({
      status: "cancelled",
      name: "Masa 1",
      total: 0,
      lines: [{ qty: 0 }, { qty: 0 }],
    });
    expect(get(id).closedAt).not.toBeNull();
    expect(venue.call("kitchen.board", { station: null })).toEqual([]);
    expect(venue.refusal("orders.send", { order: id })).toBe("WRONG_STATUS");
    expect(
      venue.call<{ tables: AnyRow[] }>("floor.plan").tables[0]
    ).toMatchObject({ order: null });
  });
});

describe("tables that change (S02)", () => {
  it("moves an order, and tells the places that still make something of it", () => {
    const { add, get, send, soup, venue } = openKitchen();
    const [one, two] = ["Masa 1", "Masa 2"].map((name) =>
      venue.table(name)
    ) as [AnyRow, AnyRow];
    const { id } = add(null, soup, {}, at(one));
    send(id);
    const move = (order: string, table: AnyRow) =>
      venue.call<OrderAnswer>("orders.move-table", { order, table: table.id });
    const { order, tickets } = move(id, two);
    expect(order.name).toBe("Masa 2");
    expect(
      venue.answer("outputs.render", {
        output: "kitchen-ticket",
        record: tickets[0],
      })
    ).toMatchObject({
      value: {
        html: expect.stringContaining("Masa 1 masasından taşındı") as string,
      },
    });
    const other = add(null, soup, {}, at(one));
    expect(
      venue.refusal("orders.move-table", { order: other.id, table: two.id })
    ).toBe("CONFLICT");
    // One from the counter sits down.
    const counter = add(null, soup);
    expect(move(counter.id, venue.table("Masa 3")).order).toMatchObject({
      kind: "table",
      name: "Masa 3",
    });
    expect(get(other.id).name).toBe("Masa 1");
  });

  it("makes one bill of two tables, and both stay taken until it is closed", () => {
    const { add, get, kebap, send, soup, venue } = openKitchen();
    const tables = ["Masa 1", "Masa 2"].map((name) => venue.table(name));
    const [from, into] = tables.map((table) =>
      add(null, soup, {}, { ...at(table), guests: 2 })
    ) as [OrderView, OrderView];
    send(from.id);
    add(from.id, kebap);
    expect(
      venue.refusal("orders.merge", { from: from.id, into: from.id })
    ).toBe("INVALID");
    const { order } = venue.call<OrderAnswer>("orders.merge", {
      from: from.id,
      into: into.id,
    });
    expect(order).toMatchObject({
      name: "Masa 2 + Masa 1",
      guests: 4,
      total: 64_000,
    });
    expect(get(from.id)).toMatchObject({ status: "merged", lines: [] });
    expect(
      venue
        .call<{ tables: { order: { id: string } }[] }>("floor.plan")
        .tables.map(({ order: on }) => on.id)
    ).toEqual([into.id, into.id]);
  });

  it("moves some of a line to another table, sent as it was", () => {
    const { add, get, kebap, line, send, soup, venue } = openKitchen();
    const { id } = add(
      null,
      kebap,
      { qty: 3 * ONE },
      at(venue.table("Masa 1"))
    );
    send(id);
    venue.call("orders.line.void", {
      line: line(id, "Kebap").id,
      qty: ONE,
      reasonId: venue.reason("void"),
    });
    const target = venue.table("Masa 2");
    const move = (lines: object[], to: object) =>
      venue.call<OrderAnswer>("orders.move-lines", {
        order: id,
        lines,
        ...to,
      }).order;
    const there = move([{ line: line(id, "Kebap").id, qty: ONE }], {
      toTable: target.id,
    });
    expect(there).toMatchObject({
      name: "Masa 2",
      total: 40_000,
      lines: [{ qty: ONE, status: "sent" }],
    });
    expect(get(id)).toMatchObject({
      total: 40_000,
      lines: [{ qty: ONE, voided: ONE }],
    });
    expect(
      venue.refusal("orders.move-lines", {
        order: id,
        lines: [{ line: line(there.id, "Kebap").id }],
        toOrder: there.id,
      })
    ).toBe("NOT_FOUND");
    expect(
      venue.refusal("orders.move-lines", {
        order: id,
        lines: [{ line: line(id, "Kebap").id }],
        toOrder: id,
      })
    ).toBe("INVALID");
    // The last line gone, the first table is free.
    expect(
      move([{ line: line(id, "Kebap").id }], { toTable: target.id })
    ).toMatchObject({ id: there.id, total: 80_000 });
    expect(get(id).status).toBe("merged");
    expect(add(null, soup).no).toBe(3);
  });
});

describe("what a customer ordered last", () => {
  const open = (place: ReturnType<typeof openKitchen>) => {
    const { venue } = place;
    const guest = venue.save("party.contact", {
      name: "Ayşe Yılmaz",
      phone: "0532 111 22 33",
    }).id;
    return {
      guest,
      last: () => venue.call("orders.last", { contact: guest }),
      repeat: (order: string | null = null, contactId: string | null = guest) =>
        venue.call<OrderAnswer & { skipped: readonly string[] }>(
          "orders.repeat",
          { order, open: { kind: "counter", contactId } }
        ),
    };
  };

  it("is added again as it is sold today, without what is not sold", () => {
    const place = openKitchen();
    const { add, ayran, get, soup, venue, water } = place;
    const { guest, last, repeat } = open(place);
    expect(last()).toBeNull();
    expect(() => repeat()).toThrow(/daha önce siparişi yok/);
    expect(() => repeat(null, null)).toThrow(/daha önce siparişi yok/);
    const extra = venue.save("catalog.option-group", {
      name: "Ekstra",
      min_select: 0,
      max_select: 1,
      options: [{ name: "Kaşar", effect: "add", price_delta: 1_500 }],
    });
    const toast = venue.product("Tost", 9_000, { option_groups: [extra.id] });
    const [cheese] = venue.read<{ id: string }>(
      "SELECT id FROM restaurant_option WHERE name = 'Kaşar'"
    ) as [{ id: string }];
    const menu = venue.save("catalog.menu", {
      name: "Öğle Menüsü",
      group: venue.group(),
      price: 45_000,
      choices: [
        { part: "Yemek", product: toast.id },
        { part: "İçecek", product: ayran },
        { part: "İçecek", product: water, extra: 100 },
      ],
    });
    const first = add(
      null,
      toast.id,
      { options: [cheese.id], qty: 2 * ONE, note: "Az pişmiş" },
      { kind: "counter", contactId: guest }
    );
    add(first.id, menu.id, {
      choices: [
        { part: "Yemek", product: toast.id, options: [cheese.id] },
        { part: "İçecek", product: water },
      ],
    });
    add(first.id, soup);
    const gone = add(first.id, ayran).lines.at(-1)?.id;
    venue.call("orders.send", { order: first.id });
    venue.call("orders.line.void", {
      line: gone,
      reasonId: venue.rows("core.reason").find((row) => row["kind"] === "void")
        ?.id,
    });
    expect(last()).toMatchObject({
      id: first.id,
      dishes: ["2 x Tost", "1 x Öğle Menüsü", "1 x Çorba"],
    });

    venue.call("catalog.sold-out.set", { product: soup, soldOut: true });
    const { order, skipped } = repeat();
    expect(skipped).toEqual(["Çorba"]);
    expect(order.id).not.toBe(first.id);
    expect(order).toMatchObject({ contactId: guest, total: 67_600 });
    expect(order.lines).toMatchObject([
      { name: "Tost", qty: 2 * ONE, note: "Az pişmiş", status: "draft" },
      {
        name: "Öğle Menüsü",
        parts: [{ name: "Tost", options: [{ name: "Kaşar" }] }, { name: "Su" }],
      },
    ]);
    // Into an order that is open: the one before it, not itself.
    expect(repeat(order.id).order.total).toBe(135_200);
    expect(get(first.id).lines).toHaveLength(4);
  });

  it("hides no fault of the file as a dish that is not sold", () => {
    const place = openKitchen();
    const { add, soup, venue } = place;
    const { guest, repeat } = open(place);
    add(null, soup, {}, { kind: "counter", contactId: guest });
    venue.engine().data.db.exec(
      `CREATE TRIGGER full BEFORE INSERT ON restaurant_order_line
          BEGIN SELECT RAISE(ABORT, 'disk full'); END`
    );
    expect(() => repeat()).toThrow();
    expect(venue.read("SELECT id FROM restaurant_order")).toHaveLength(1);
  });

  it("opens no order when nothing of it is sold any more", () => {
    const place = openKitchen();
    const { add, soup, venue } = place;
    const { guest, repeat } = open(place);
    add(null, soup, {}, { kind: "counter", contactId: guest });
    venue.call("catalog.sold-out.set", { product: soup, soldOut: true });
    expect(() => repeat()).toThrow(/hiçbiri şu an satışta değil/);
    expect(venue.read("SELECT id FROM restaurant_order")).toHaveLength(1);
  });
});

it("knows a packed product by its barcode", () => {
  const { venue } = openKitchen();
  const water = venue.product("Şişe Su", 2_500, { barcode: "8690000000012" });
  const scan = (code: string) => venue.call("catalog.scan", { code });
  expect(scan("8690000000012")).toBe(water.id);
  expect(scan("123")).toBeNull();
});
