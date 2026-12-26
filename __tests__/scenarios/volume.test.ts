import { newId } from "@handijitcom/data";
import { addDays } from "@handijitcom/date";
import type { OrderAnswer } from "@handijitcom/engine-restaurant";
import type { RestaurantWorld } from "@handijitcom/engine-restaurant/sqlite";
import { initialValues } from "@handijitcom/report";
import type { OpenedReport } from "@handijitcom/report";
import { expect, it } from "vitest";

import { shop, TL } from "../support/shop";

/**
 * S15: a year of a busy place in one file. Written once in minutes, so it runs only when asked:
 * `VOLUME=1 npx vitest run __tests__/scenarios/volume.test.ts`.
 */
const DAYS = Number(process.env["VOLUME_DAYS"] ?? 365);
const ORDERS = 2_000;
const PRODUCTS = 400;
/** Customers whose debt is late: what Bugün lists among its waiting jobs. */
const DEBTORS = 600;
/** One order in so many is brought to the customer, and so many wait on the day itself. */
const BROUGHT = 10;
const WAITING = 20;
const TODAY = "2026-12-22";

type Values = Readonly<Record<string, unknown>>;
type Db = RestaurantWorld["data"]["db"];

/** Writes copies of a row that is there already, under a new id and with other values. */
const copier = (db: Db, table: string, id: string) => {
  const base = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id) as
    Record<string, unknown> | undefined;
  if (base === undefined) throw new Error(`${table}: no row ${id}`);
  const columns = Object.keys(base);
  const insert = db.prepare(
    `INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`
  );
  return (values: Values): string => {
    const row: Record<string, unknown> = { ...base, id: newId(), ...values };
    insert.run(...(columns.map((column) => row[column]) as never[]));
    return row["id"] as string;
  };
};

it(
  "S15: 2.000 orders a day for a year and 400 products answer at once",
  { timeout: 3_600_000 },
  () => {
    // The day before the first one of the year, from which the others are written.
    const place = shop({ at: `${addDays(TODAY, -DAYS - 1)}T12:00` });
    const station = place.rows("kitchen.station")[0]?.id;
    const groups = Array.from({ length: 20 }, (_, index) =>
      place.group(`Grup ${String(index)}`)
    );
    const products = Array.from({ length: PRODUCTS }, (_, index) =>
      place.product(`Ürün ${String(index)}`, (50 + (index % 90)) * TL, {
        group: groups[index % groups.length],
        station,
        pinned: index < 12,
      })
    );
    const material = place.save("inventory.material", {
      name: "Kıyma",
      unit: "kg",
    });
    for (const product of products)
      place.save("recipes.recipe", {
        product: product.id,
        lines: [{ material: material.id, qty: 1_000 }],
      });
    const tables = Array.from({ length: 60 }, (_, index) =>
      place.table(`Masa ${String(index + 1)}`)
    );
    const add = (
      order: string | null,
      product: number,
      table?: number
    ): OrderAnswer =>
      place.call("orders.line.add", {
        order,
        open:
          table === undefined
            ? { kind: "counter" }
            : { kind: "table", tableId: tables[table]?.id },
        line: { product: products[product]?.id },
      });
    const { id } = add(null, 0).order;
    add(id, 1);
    const { order } = place.call<OrderAnswer>("orders.send", { order: id });
    place.call("billing.pay", {
      order: id,
      payments: [{ tender: place.tender("card"), amount: order.due }],
    });
    for (let no = 1; no <= DEBTORS; no += 1) {
      const owed = add(null, no % PRODUCTS).order;
      place.call("billing.pay", {
        order: owed.id,
        payments: [{ tender: place.tender("credit"), amount: owed.due }],
        contactId: place.customer(
          `Müşteri ${String(no)}`,
          `0532 200 ${String(1_000 + no)}`
        ).id,
        dueOn: addDays(TODAY, -DAYS),
      });
    }
    const { id: contact } = place.customer("Paket Müşterisi", "0532 300 1000");
    const { id: address } = place.address(contact, "Moda");
    const brought = place.bring(contact, { address });
    place.call("orders.cancel", {
      order: brought.id,
      reasonId: place.reason("cancel"),
    });
    const { summary } = place.call<{
      tills: readonly [
        { summary: { expected: number; session: { id: string } } },
      ];
    }>("treasury.session.read").tills[0];
    place.call("treasury.session.close", {
      counts: [{ sessionId: summary.session.id, counted: summary.expected }],
    });

    const { data } = place.engine();
    const { db } = data;
    const only = <Row>(sql: string, ...params: string[]): Row =>
      db.prepare(sql).get(...params) as Row;
    const day = only<{ id: string }>("SELECT id FROM restaurant_business_day");
    const payment = only<{ id: string; movement: string }>(
      "SELECT id, treasury_movement_id AS movement FROM restaurant_payment WHERE treasury_movement_id IS NOT NULL"
    );
    const write = {
      day: copier(db, "restaurant_business_day", day.id),
      order: copier(db, "restaurant_order", id),
      lines: order.lines.map((line) =>
        copier(db, "restaurant_order_line", line.id)
      ),
      payment: copier(db, "restaurant_payment", payment.id),
      dish: copier(
        db,
        "restaurant_consumption",
        only<{ id: string }>("SELECT id FROM restaurant_consumption").id
      ),
      movement: copier(db, "treasury_movement", payment.movement),
      parcel: copier(
        db,
        "restaurant_delivery",
        only<{ id: string }>("SELECT id FROM restaurant_delivery").id
      ),
    };
    for (let back = DAYS; back > 0; back -= 1)
      data.transaction(() => {
        const date = addDays(TODAY, -back);
        const at = (minute: number): string =>
          new Date(
            Date.parse(`${date}T08:00:00Z`) + minute * 60_000
          ).toISOString();
        const today = write.day({
          business_date: date,
          opened_at: at(0),
          closed_at: at(780),
        });
        // The card's company pays a day in one sum, less its commission: two rows of one group.
        const payout = back > 3 ? `payout-${date}` : null;
        if (payout !== null)
          for (const [kind, share] of [
            ["pos_settlement", 0.98],
            ["commission", 0.02],
          ] as const)
            write.movement({
              date: addDays(date, 1),
              kind,
              amount: -Math.round(order.due * ORDERS * share),
              amount_base: -Math.round(order.due * ORDERS * share),
              method: null,
              group_id: payout,
              source_type: null,
              source_id: null,
            });
        for (let no = 1; no <= ORDERS; no += 1) {
          const time = at(Math.floor((no * 720) / ORDERS));
          const own = write.order({
            business_day_id: today,
            no,
            opened_at: time,
            closed_at: time,
            ...(no % BROUGHT === 0
              ? { kind: "delivery", contact_id: contact }
              : {}),
          });
          if (no % BROUGHT === 0)
            write.parcel({
              business_day_id: today,
              order_id: own,
              status: "delivered",
              delivered_at: time,
            });
          for (const [index, line] of write.lines.entries()) {
            const which = (no * 7 + index * 31 + back) % PRODUCTS;
            const sold = line({
              order_id: own,
              product_id: products[which]?.id,
              name: `Ürün ${String(which)}`,
              kitchen_name: `Ürün ${String(which)}`,
              ordered_at: time,
              sent_at: time,
              served_at: time,
              prep_status: "served",
              // One dish in five is sold in a campaign.
              ...(which % 5 === 0
                ? { campaign: "Öğle", campaign_amount: TL, discount: TL }
                : {}),
            });
            write.dish({
              business_day_id: today,
              order_line_id: sold,
              at: time,
            });
          }
          write.payment({
            business_day_id: today,
            order_id: own,
            treasury_movement_id: write.movement({
              date,
              source_id: own,
              // What the card's company has paid since.
              settlement_id: payout,
            }),
            at: time,
          });
        }
      });
    // No ANALYZE: no program runs one, and with its statistics SQLite reads the file another way.
    place.at(`${TODAY}T19:30`);
    if (process.env["VOLUME_COPY"] !== undefined)
      db.prepare("VACUUM INTO ?").run(process.env["VOLUME_COPY"]);

    const times: Record<string, number> = {};
    /** The middle of five: the first one fills the cache a program in use has. */
    const measure = (name: string, limit: number, ask: () => unknown): void => {
      const began = performance.now();
      ask();
      const cold = Math.round(performance.now() - began);
      const own: number[] = [];
      const taken = Array.from({ length: cold > 5_000 ? 1 : 5 }, () => {
        const start = performance.now();
        const before = process.cpuUsage();
        ask();
        const { system, user } = process.cpuUsage(before);
        own.push((user + system) / 1_000);
        return performance.now() - start;
      });
      const middle = (values: readonly number[]): number =>
        Math.round(
          values.toSorted((a, b) => a - b)[
            Math.floor(values.length / 2)
          ] as number
        );
      times[name] = middle(taken);
      // The processor's own time too: on a busy machine the clock counts the others' work.
      process.stderr.write(
        `${name}: ${String(times[name])} ms (own ${String(middle(own))}, first ${String(cold)})\n`
      );
      expect.soft(times[name], name).toBeLessThanOrEqual(limit);
    };
    // A full hall: every table but one has its order.
    for (let table = 1; table < tables.length; table += 1) {
      const open = add(null, table, table).order.id;
      place.call("orders.send", { order: open });
    }
    for (let no = 0; no < WAITING; no += 1)
      place.call("orders.send", {
        order: place.bring(contact, { address }).id,
      });
    const { id: open } = add(null, 2, 0).order;
    measure("a line on the order", 100, () => add(open, 3));
    measure("the hall's plan", 300, () => place.call("floor.plan"));
    measure("the sale's dishes", 300, () => place.call("catalog.sales-grid"));
    measure("sent to the kitchen, its slip drawn", 1_000, () => {
      add(open, 4);
      const { tickets } = place.call<OrderAnswer>("orders.send", {
        order: open,
      });
      place.call("kitchen.print.jobs", { tickets });
    });
    measure("the kitchen's page", 300, () =>
      place.call("kitchen.board", { station })
    );
    measure("today", 300, () => place.call("dashboard.today"));
    // Every one of them, page by page, as the page reads them.
    let late = 0;
    measure("today's late debts", 300, () => {
      late = 0;
      for (let total = 1; late < total;) {
        const page = place.call<{ rows: unknown[]; total: number }>(
          "party.debtors",
          { overdue: true, offset: late, limit: 200 }
        );
        if (page.rows.length === 0) break;
        late += page.rows.length;
        total = page.total;
      }
    });
    expect(late).toBe(DEBTORS);
    measure("the parcels, with the tabs' counts", 300, () => {
      expect(
        place.call<{ rows: unknown[] }>("delivery.list", { tab: "preparing" })
          .rows
      ).toHaveLength(WAITING);
      place.call("delivery.counts");
    });
    measure("the till", 300, () => place.call("treasury.state"));
    measure("the day end", 1_000, () => place.call("treasury.session.read"));
    measure("the card claims", 1_000, () => place.call("treasury.claims"));
    measure("the orders of every day", 1_000, () =>
      place.call("orders.list", { scope: "all", limit: 50 })
    );
    measure("a search", 300, () =>
      place.call("shell.search", { text: "ürün 39" })
    );
    measure("a search by number", 300, () =>
      place.call("shell.search", { text: "1999" })
    );
    measure("what is to be bought", 1_000, () => place.call("inventory.toBuy"));
    for (const { id: report } of place
      .call<{ reports: { id: string }[] }[]>("dashboard.report.list")
      .flatMap(({ reports }) => reports)) {
      // As its screen opens it: the first page of its own filters.
      const { definition } = place.call<OpenedReport>("dashboard.report.get", {
        id: report,
      });
      const filters = initialValues(definition, TODAY);
      const ask = (name: string, asked: Values): void => {
        measure(name, 1_000, () =>
          place.call("dashboard.report.page", {
            id: report,
            request: { filters: asked },
          })
        );
      };
      ask(`report ${report}`, filters);
      // The period can be cleared: one is asked of every day there is too, whatever it opens on.
      const { period, ...rest } = filters;
      const isOpen = definition.filters?.some(
        ({ key, required }) => key === "period" && required !== true
      );
      if (period !== undefined && isOpen === true)
        ask(`report ${report}, every day`, rest);
    }
    const [counts] = place.read(
      `SELECT (SELECT COUNT(*) FROM restaurant_order) AS orders,
         (SELECT COUNT(*) FROM restaurant_order_line) AS lines`
    );
    process.stderr.write(`${JSON.stringify({ ...counts, times })}\n`);
  }
);
