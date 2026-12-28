import { addDays } from "@handijitcom/date";
import type { OrderAnswer } from "@handijitcom/engine-restaurant";
import type { OpenedReport } from "@handijitcom/report";
import { expect, it } from "vitest";

import { copier } from "../support/copier";
import { shop, TL } from "../support/shop";

/**
 * S15b: three years of a till that takes cash, closed every evening and never closed at all, and
 * the reports of all of them. Run by hand: `VOLUME=1 npx vitest run __tests__/scenarios/volume-day-end.test.ts`.
 */
const DAYS = Number(process.env["VOLUME_DAYS"] ?? 1_095);
const ORDERS = 200;
const TODAY = "2026-12-22";

type Till = {
  readonly summary: {
    readonly expected: number;
    readonly movementCount: number;
    readonly session: { readonly id: string };
  };
};

it.each([true, false])(
  "S15b: the till answers at once after three years (closed every evening: %s)",
  { timeout: 1_800_000 },
  (isClosed) => {
    const place = shop({ at: `${addDays(TODAY, -DAYS - 1)}T12:00` });
    const dish = place.product("Çorba", 150 * TL);
    /** An order of one dish, paid. */
    const sell = (tender: string): string => {
      const { order } = place.call<OrderAnswer>("orders.line.add", {
        order: null,
        open: { kind: "counter" },
        line: { product: dish.id },
      });
      place.call("billing.pay", {
        order: order.id,
        payments: [{ tender: place.tender(tender), amount: order.due }],
      });
      return order.id;
    };
    const read = (): Till["summary"] =>
      place.call<{ tills: readonly [Till] }>("treasury.session.read").tills[0]
        .summary;
    const close = (): unknown => {
      const { expected, session } = read();
      return place.call("treasury.session.close", {
        counts: [{ sessionId: session.id, counted: expected }],
      });
    };
    const models = ["cash", "card"].map(sell);
    if (isClosed) close();

    const { data } = place.engine();
    const { db } = data;
    const only = (sql: string, ...params: string[]): string =>
      (db.prepare(sql).get(...params) as { id: string }).id;
    const session = only("SELECT id FROM treasury_session");
    const day = only("SELECT id FROM restaurant_business_day");
    const write = {
      day: copier(db, "restaurant_business_day", day),
      session: copier(db, "treasury_session", session),
      till: isClosed
        ? copier(
            db,
            "restaurant_business_day_till",
            only("SELECT id FROM restaurant_business_day_till")
          )
        : null,
      sales: models.map((order) => {
        const movement = only(
          "SELECT treasury_movement_id AS id FROM restaurant_payment WHERE order_id = ?",
          order
        );
        return {
          order: copier(db, "restaurant_order", order),
          line: copier(
            db,
            "restaurant_order_line",
            only(
              "SELECT id FROM restaurant_order_line WHERE order_id = ?",
              order
            )
          ),
          payment: copier(
            db,
            "restaurant_payment",
            only("SELECT id FROM restaurant_payment WHERE order_id = ?", order)
          ),
          movement: copier(db, "treasury_movement", movement),
        };
      }),
    };
    // Past the numbers the open day goes on with.
    let no = 1_000;
    for (let back = DAYS; back > 0; back -= 1)
      data.transaction(() => {
        const date = addDays(TODAY, -back);
        const at = (minute: number): string =>
          new Date(
            Date.parse(`${date}T08:00:00Z`) + minute * 60_000
          ).toISOString();
        const till = isClosed
          ? write.session({
              opened_at: at(0),
              opening_date: date,
              closed_at: at(780),
              closing_date: date,
            })
          : session;
        const today = isClosed
          ? write.day({
              business_date: date,
              opened_at: at(0),
              closed_at: at(780),
              session_id: till,
            })
          : day;
        write.till?.({ business_day_id: today, session_id: till });
        for (let index = 0; index < ORDERS; index += 1) {
          no += 1;
          const time = at(Math.floor((index * 720) / ORDERS));
          const isCash = index % 2 === 0;
          const sale = write.sales[isCash ? 0 : 1] as (typeof write.sales)[0];
          const order = sale.order({
            business_day_id: today,
            no: isClosed ? index + 1 : no,
            opened_at: time,
            closed_at: time,
          });
          sale.line({ order_id: order, ordered_at: time });
          sale.payment({
            business_day_id: today,
            order_id: order,
            at: time,
            treasury_movement_id: sale.movement({
              // What an open day takes is written on that day.
              date,
              created_at: time,
              source_id: order,
              ...(isCash ? { session_id: till } : {}),
            }),
          });
        }
      });
    place.at(`${TODAY}T21:30`);
    ["cash", "card"].forEach(sell);

    if (process.env["VOLUME_COPY"] !== undefined)
      db.prepare("VACUUM INTO ?").run(
        `${process.env["VOLUME_COPY"]}-${isClosed ? "closed" : "never"}.db`
      );

    const slow: string[] = [];
    const say = (name: string, limit: number, taken: number, more: string) => {
      const isSlow = taken > limit;
      if (isSlow) slow.push(name);
      process.stderr.write(
        `${isClosed ? "closed" : "never"} | ${name}: ${taken.toFixed(0)} ms (limit ${String(limit)}${more})${isSlow ? " RED" : ""}\n`
      );
    };
    const measure = (name: string, limit: number, ask: () => unknown): void => {
      let own = 0;
      const once = (): number => {
        const began = performance.now();
        const before = process.cpuUsage();
        ask();
        const { system, user } = process.cpuUsage(before);
        own = (system + user) / 1_000;
        return performance.now() - began;
      };
      const first = once();
      const taken = Array.from({ length: 5 }, once).toSorted((a, b) => a - b);
      say(
        name,
        limit,
        taken[2] as number,
        `, first ${first.toFixed(0)}, own ${own.toFixed(0)}`
      );
    };
    const read10 = (channel: string, input: object) => (): unknown =>
      place.call(channel, { limit: 100, ...input });
    expect(read().movementCount).toBe(isClosed ? 1 : (DAYS * ORDERS) / 2 + 2);
    measure("Kasa: what stands in the till", 300, () =>
      place.call("treasury.state")
    );
    measure("Kasa hareketleri", 300, read10("treasury.movements", {}));
    measure(
      "Kasa hareketleri, a search",
      300,
      read10("treasury.movements", { search: "çorba" })
    );
    measure(
      "Kasa hareketleri, nobody",
      300,
      read10("treasury.movements", { search: "qqqq" })
    );
    measure(
      "Kasa hareketleri, the last page",
      1_000,
      read10("treasury.movements", { offset: DAYS * ORDERS - 100 })
    );
    measure("Gün sonu, opened", 300, read);
    measure("Bugün", 300, () => place.call("dashboard.today"));
    measure("Gün sonları", 300, read10("treasury.session.list", {}));
    measure(
      "Gün sonları, a search",
      300,
      read10("treasury.session.list", { search: "12.2025" })
    );
    for (const id of ["cash-day", "day-ends"])
      measure(`report ${id}, every day`, 1_000, () =>
        place.call("dashboard.report.page", { id, request: { filters: {} } })
      );
    // A report that asks for its period, given all three years from the day a till never closed is
    // still on: as it opens, and row by row.
    const period = { from: addDays(TODAY, -DAYS - 1), to: TODAY };
    for (const { id } of place
      .call<{ reports: { id: string }[] }[]>("dashboard.report.list")
      .flatMap(({ reports }) => reports)) {
      const { definition } = place.call<OpenedReport>("dashboard.report.get", {
        id,
      });
      const isAsked = definition.filters?.some(
        (filter) => filter.type === "dateRange" && filter.required === true
      );
      if (isAsked !== true) continue;
      for (const [name, more] of [
        ["all three years", {}],
        ["all three years, row by row", { grouping: null }],
      ] as const)
        measure(`report ${id}, ${name}`, 3_000, () =>
          place.call("dashboard.report.page", {
            id,
            request: { filters: { period }, ...more },
          })
        );
    }
    // It is done once: there is no middle of five.
    const { expected, session: open } = read();
    const began = performance.now();
    place.call("treasury.session.close", {
      counts: [{ sessionId: open.id, counted: expected }],
    });
    say("Gün sonu, closed", 1_000, performance.now() - began, "");
    sell("cash");
    measure("Gün sonu, opened after it", 300, read);
    expect(slow).toEqual([]);
  }
);
