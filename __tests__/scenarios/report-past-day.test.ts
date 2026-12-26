// Raporlar over a day gone by: what is written after it changes nothing of what it said.
import { addDays } from "@handijitcom/date";
import { restaurantReports } from "@handijitcom/engine-restaurant";
import type { DishRecipe, ToBuy } from "@handijitcom/engine-restaurant";
import type { ReportDefinition } from "@handijitcom/report";
import { describe, expect, it } from "vitest";

import { KG, larder } from "../support/larder";
import { restAfterNinetyDays } from "../support/rest";
import type { AnyRow } from "../support/restaurant";
import { TL } from "../support/shop";

type Values = Readonly<Record<string, unknown>>;

const DAY = "2026-12-22";
const LIRA4 = 10_000;
const REPORTS = restaurantReports({
  term: String,
  today: () => DAY,
  dishCosts: () => [],
  variance: () => [],
});
/** The filter of the days a report is of. */
const dayFilter = ({ filters = [] }: ReportDefinition) =>
  filters.find(({ type }) => type === "dateRange");

/** What each says of a day is what was written by its end. */
const OF_THE_DAY = [
  "campaigns",
  "cash-day",
  "channels",
  "daily-sales",
  "day-ends",
  "deliveries",
  "dishes",
  "exceptions",
  "gifts",
  "kitchen-times",
  "payments",
  "tips",
  "variance",
  "waiters",
];
/** Their days choose the rows; each row says how it stands now, or leaves with what took it back. */
const AS_IT_STANDS_NOW = ["card-claims", "reservations"];

const open = () => {
  const place = larder({ kind: "cafe", at: `${DAY}T12:00` });
  const { call } = place;
  /** The rows of a report over one day. */
  const rowsOf = (id: string, day: string): readonly Values[] => {
    const { key } = dayFilter(
      REPORTS.find((report) => report.id === id) as ReportDefinition
    ) as { key: string };
    return call<{ rows: readonly { values: Values }[] }>(
      "dashboard.report.page",
      { id, request: { filters: { [key]: { from: day, to: day } } } }
    ).rows.map(({ values }) => values);
  };
  /** Every report of a day, each row whatever its order. */
  const say = (day: string): Readonly<Record<string, readonly string[]>> =>
    Object.fromEntries(
      OF_THE_DAY.map((id) => [
        id,
        rowsOf(id, day)
          .map((values) => JSON.stringify(values))
          .sort(),
      ])
    );
  const endDay = (): void => {
    const { summary } = call<{
      tills: [{ summary: { expected: number; session: { id: string } } }];
    }>("treasury.session.read").tills[0];
    call("treasury.session.close", {
      counts: [{ sessionId: summary.session.id, counted: summary.expected }],
    });
  };
  const only = (record: string, name: string): AnyRow =>
    place.rows(record).find((row) => row["name"] === name) as AnyRow;
  return { ...place, endDay, only, rowsOf, say };
};

describe("a report of a day gone by", () => {
  it("is known here with whether it says that day's state", () => {
    expect(
      REPORTS.filter((report) => dayFilter(report) !== undefined)
        .map(({ id }) => id)
        .sort()
    ).toEqual([...OF_THE_DAY, ...AS_IT_STANDS_NOW].sort());
  });

  it("is what it said at that day's end, whatever was written after it", () => {
    const place = open();
    const { call, endDay, only, order, pay, reason, rowsOf, say, tender } =
      place;
    const grill = place.save("kitchen.station", {
      name: "Izgara",
      target_min: 10,
    });
    const [meat, oil, bread] = ["Kıyma", "Yağ", "Ekmek"].map((name) =>
      place.material(name)
    ) as [ReturnType<typeof place.material>, never, never];
    const buy = (unitPrice: number): void => {
      place.receive(
        [meat, oil, bread].map(({ id }) => ({
          material: id,
          qty: 10 * KG,
          unitPrice: unitPrice * LIRA4,
        }))
      );
    };
    buy(500);
    const kofte = place.product("Köfte", 300 * TL, { station: grill.id });
    const yeast = place.material("Maya", { expires: true });
    place.recipe(kofte, [
      [meat, 2_000],
      [yeast, 100],
    ]);
    place.save("pricing.promotion", {
      name: "Kış",
      kind: "percent",
      percent: 1_000,
      products: [kofte.id],
    });
    place.save("loyalty.rule", {
      name: "Köfte kartı",
      groups: [place.group()],
      stamps: 2,
      reward: kofte.id,
    });
    const { id: contactId } = place.customer("Ece Kaya");
    const { id: address } = place.address(contactId);
    const { id: courier } = place.courier("Ali Kaya");
    const sell = (kind: "card" | "credit", wall: string) => {
      place.at(wall);
      const sold = place.send(
        order({ product: kofte.id, qty: 3 * KG }, null, {
          kind: "counter",
          contactId,
        }).id
      );
      const lines = sold.lines.map(({ id }) => id);
      place.at(wall.replace(":00", ":12"));
      call("kitchen.mark", { lines, status: "ready" });
      pay(sold, {
        payments: [{ tender: tender(kind), amount: sold.due }],
        contactId,
      });
      return { id: sold.id, line: lines[0] as string };
    };
    const refund = (sold: ReturnType<typeof sell>): void => {
      call("billing.refund", {
        order: sold.id,
        lines: [{ line: sold.line, qty: KG }],
        tender: tender("card"),
        reason: { reasonId: reason("refund") },
      });
    };
    const count = (left: number): string => {
      const { id } = call<{ id: string }>("inventory.count.start");
      for (const { id: material } of [meat, oil])
        call("inventory.count.set", {
          count: id,
          material,
          counted: left * KG,
        });
      call("inventory.count.post", { count: id });
      return id;
    };
    const collect = (kind: "card" | "cash"): string =>
      call<{ id: string }>("billing.collect", {
        contact: contactId,
        amount: 50 * TL,
        tender: tender(kind),
      }).id;
    let [first, owed, counted] = [
      { id: "", line: "" },
      { id: "", line: "" },
      "",
    ];
    let collected: readonly string[] = [];
    const days: readonly ((day: string) => void)[] = [
      // Sold and given a gift, brought and tipped, counted short.
      (day) => {
        first = sell("card", `${day}T13:00`);
        const next = order({ product: kofte.id }, null, {
          kind: "counter",
          contactId,
        });
        const { order: gifted } = call<{ order: typeof next }>(
          "loyalty.redeem",
          {
            order: next.id,
            rule: only("loyalty.rule", "Köfte kartı").id,
            line: { product: kofte.id },
          }
        );
        pay(place.send(gifted.id));
        const packet = order({ product: kofte.id }, null, {
          kind: "delivery",
          contactId,
          channel: "Yemeksepeti",
          delivery: { address },
        });
        place.send(packet.id);
        call("delivery.out", { orders: [packet.id], courier });
        call("delivery.delivered", {
          order: packet.id,
          payments: [
            { tender: tender("card"), amount: packet.due, tip: 20 * TL },
          ],
        });
        call("delivery.settle", { courier, counted: 0 });
        call("staff.tips.distribute", {
          rule: "equal",
          amount: 20 * TL,
          people: [{ staff: courier }],
        });
        counted = count(5);
      },
      // The dish of the day before comes back and is thrown away; its stamp goes with it.
      () => {
        refund(first);
      },
      // The card's company, the kitchen's target and the materials' prices change.
      (day) => {
        const card = only("treasury.tender", "Kart");
        place.save("treasury.tender", { commission: 900 }, card);
        place.save("kitchen.station", { target_min: 60 }, grill);
        buy(900);
        owed = sell("credit", `${day}T13:00`);
        collected = [collect("cash"), collect("card")];
      },
      // A part of what is owed for comes back, and what was collected is taken back.
      (day) => {
        for (const movement of collected)
          call("billing.collect.reverse", { movement, reason: "Yanlış kişi" });
        refund(owed);
        expect(
          call("party.account.state", { contact: contactId })
        ).toMatchObject({ debts: [{ date: addDays(day, -1) }] });
      },
      // The debt is paid, the count was wrong.
      () => {
        call("billing.collect", {
          contact: contactId,
          amount: 100 * TL,
          tender: tender("cash"),
        });
        call("inventory.count.reverse", { count: counted });
        // A material the records never had is in no recipe any more, and is taken off the list.
        const { id: recipe, version } = call<DishRecipe>("recipes.of", {
          product: kofte.id,
        }).recipes[0] as DishRecipe["recipes"][number];
        place.recipe(kofte, [[meat, 2_000]], { id: recipe, version });
        call("inventory.material:remove", {
          id: yeast.id,
          version: only("inventory.material", "Maya").version,
        });
      },
    ];
    const said = days.map((happens, index) => {
      const day = addDays(DAY, index);
      place.at(`${day}T12:00`);
      happens(day);
      endDay();
      return { day, reports: say(day) };
    });
    // Every report had something to say.
    expect(
      OF_THE_DAY.filter((id) =>
        said.every(({ reports }) => reports[id]?.length === 0)
      )
    ).toEqual([]);
    for (const { day, reports } of said)
      expect({ day, reports: say(day) }).toEqual({ day, reports });
    // The card's company owed it on the day it was collected, and no more from the day it was not.
    expect(
      [2, 3].map((index) =>
        rowsOf("card-claims", addDays(DAY, index)).filter(
          ({ amount }) => Math.abs(Number(amount)) === 50 * TL
        )
      )
    ).toMatchObject([[{ amount: 50 * TL }], [{ amount: -50 * TL }]]);
  });

  it("keeps its names, its marks and its papers when they are changed, cancelled or deleted", () => {
    const place = open();
    const { call, endDay, order, pay, reason, refusal, say, tender } = place;
    const { id: contact } = place.customer("Ece Kaya");
    const supplier = place.save("party.contact", {
      name: "Hal",
      kind: "supplier",
      phone: "0532 999 11 22",
    });
    const grill = place.save("kitchen.station", {
      name: "Izgara",
      target_min: 10,
    });
    const meat = place.material("Kıyma");
    const goods = [500, 510].map((unitPrice) =>
      place.receive(
        [{ material: meat.id, qty: 50 * KG, unitPrice: unitPrice * LIRA4 }],
        { supplier: supplier.id, docNo: `F${String(unitPrice)}` }
      )
    );
    const kofte = place.product("Köfte", 300 * TL, { station: grill.id });
    place.recipe(kofte, [[meat, 2_000]]);
    const waiter = place.save("staff.employee", {
      name: "Veli",
      duty: "waiter",
    });
    const sell = (isMarked: boolean) => {
      const sold = place.send(
        order({ product: kofte.id, qty: 2 * KG }, null, {
          kind: "counter",
          contactId: contact,
        }).id
      );
      const lines = sold.lines.map(({ id }) => id);
      call("orders.update", { order: sold.id, waiterId: waiter.id });
      if (isMarked) call("kitchen.mark", { lines, status: "ready" });
      pay(sold, {
        payments: [{ tender: tender("credit"), amount: sold.due }],
        contactId: contact,
      });
      return { id: sold.id, lines };
    };
    const [marked, unmarked] = [sell(true), sell(false)];
    const cut = (of: string): { id: string; number: string } => {
      const { id, version } = call<AnyRow>("billing.invoice.draft", {
        order: of,
        contact,
      });
      return call("billing.invoice.issue", { invoice: id, version });
    };
    // Cut to the wrong one and cancelled at once: it never was.
    call("billing.invoice.cancel", { invoice: cut(unmarked.id).id });
    const invoice = cut(marked.id);
    call("treasury.entry", {
      kind: "cash_in",
      tender: tender("cash"),
      amount: 500 * TL,
      description: "Bozuk",
    });
    const spent = call<{ id: string }>("treasury.entry", {
      kind: "expense",
      tender: tender("cash"),
      amount: 30 * TL,
      description: "Buz",
    });
    endDay();
    const statement = (days: Values) =>
      call<{ rows: readonly { date: string; label: string }[] }>(
        "party.account.statement",
        { contact, ...days }
      );
    const read = () => ({
      reports: say(DAY),
      statement: statement({ from: DAY, to: DAY }),
      supplier: call("party.account.statement", {
        contact: supplier.id,
        from: DAY,
        to: DAY,
      }),
    });
    const was = read();
    expect(
      was.statement.rows.filter(({ label }) => label.startsWith("Fatura"))
    ).toMatchObject([{ label: `Fatura ${invoice.number}` }]);

    const later = addDays(DAY, 2);
    place.at(`${later}T12:00`);
    const done = (channel: string, input: Values): void => {
      call(channel, input);
      expect({ channel, ...read() }).toEqual({ channel, ...was });
    };
    const remove = (record: string, { id }: AnyRow): void => {
      const version = place.rows(record).find((row) => row.id === id)?.version;
      done(`${record}:remove`, { id, version });
    };
    // The kitchen's screen was left open since: the dishes were made on their own day.
    for (const status of ["ready", "served", "sent"])
      for (const { lines } of [marked, unmarked])
        expect(refusal("kitchen.mark", { lines, status })).toBe(
          "PERIOD_LOCKED"
        );
    done("billing.invoice.cancel", { invoice: invoice.id });
    // One not issued yet is on no day.
    done("billing.invoice.draft", { order: unmarked.id, contact });
    // It is in the days of its cancelling, also when the statement begins after it was cut.
    for (const days of [{ from: later }, {}])
      expect(
        statement(days).rows.filter(
          ({ date, label }) => date === later && label.startsWith("Fatura")
        )
      ).toMatchObject([{ label: `Fatura ${invoice.number} iptal edildi` }]);
    done("billing.refund", {
      order: marked.id,
      lines: [{ line: marked.lines[0], qty: KG }],
      tender: tender("credit"),
      reason: { reasonId: reason("refund") },
    });
    done("treasury.movement.reverse", { movement: spent.id, reason: "Yanlış" });
    done("inventory.goods.reverse", {
      goods: goods[0]?.id,
      reason: "Yanlış",
    });
    remove("staff.employee", waiter);
    remove("catalog.product", kofte);
    remove("kitchen.station", grill);
    // Nor does the journal's old part going into blocks change it.
    restAfterNinetyDays(place.engine(), () => {
      place.at(`${addDays(later, 91)}T12:00`);
    });
    expect(read()).toEqual(was);
  });

  it("counts what is written past midnight on the business day it belongs to", () => {
    const place = open();
    const { call, endDay, order, pay, say } = place;
    const beans = place.material("Çekirdek", { critical: 100 * KG });
    place.receive([
      { material: beans.id, qty: 10 * KG, unitPrice: 500 * LIRA4 },
    ]);
    const coffee = place.product("Kahve", 90 * TL);
    place.recipe(coffee, [[beans, KG]]);
    place.save("loyalty.rule", {
      name: "Kahve kartı",
      groups: [place.group()],
      stamps: 9,
      reward: coffee.id,
    });
    const { id: contactId } = place.customer("Ece Kaya");
    const buy = (wall: string): void => {
      place.at(wall);
      const { id } = order({ product: coffee.id }, null, {
        kind: "counter",
        contactId,
      });
      pay(place.send(id));
    };
    const last = () =>
      call<{ rows: readonly { last: string }[] }>("loyalty.holders", {}).rows;
    const next = addDays(DAY, 1);

    // The day is still open: 00:30 is of the evening before.
    buy(`${DAY}T23:00`);
    buy(`${next}T00:30`);
    expect(last()).toMatchObject([{ last: DAY }]);
    expect([say(DAY)["gifts"], say(next)["gifts"]]).toEqual([
      [expect.stringContaining('"stamps":2')],
      [],
    ]);
    // It was closed at 00:35: what is sold after it is of the day that began.
    place.at(`${next}T00:35`);
    endDay();
    buy(`${next}T00:40`);
    expect(last()).toMatchObject([{ last: next }]);

    // A week's use takes the first hour of its first day in.
    place.at(`${addDays(next, 7)}T12:00`);
    expect(call<readonly ToBuy[]>("inventory.toBuy")).toMatchObject([
      { name: "Çekirdek", weekly: KG },
    ]);
  });
});
