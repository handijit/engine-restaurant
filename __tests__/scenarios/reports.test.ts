// Slice 7: Raporlar over a day of a restaurant and a day of a café (R01–R17).
import type { ReservationView } from "@handijitcom/engine-restaurant";
import { describe, expect, it } from "vitest";

import { KG, larder } from "../support/larder";
import type { Larder } from "../support/larder";
import { TL } from "../support/shop";

type Values = Readonly<Record<string, unknown>>;

const WEEK = { period: { from: "2026-12-21", to: "2026-12-27" } };
/** What is asked about without its days. */
const DAYS: Readonly<Record<string, object>> = new Proxy(
  { stock: {}, "recipe-costs": {}, debtors: { as_of: "2026-12-23" } },
  { get: (known, id) => Reflect.get(known, id) ?? WEEK }
);
const reporter =
  (place: Larder) =>
  (
    id: string,
    { filters = {}, ...request }: { filters?: Values; grouping?: string } = {}
  ): readonly Values[] =>
    place
      .call<{ rows: readonly { values: Values }[] }>("dashboard.report.page", {
        id,
        request: { ...request, filters: { ...DAYS[id], ...filters } },
      })
      .rows.map(({ values }) => values);

const LIRA4 = 10_000;

/** A served table, a brought packet, a refund, a campaign, a guest who did not come. */
const day = () => {
  const place = larder();
  const report = reporter(place);
  const waiter = place.save("staff.employee", { name: "Can", duty: "waiter" });
  const grill = place.save("kitchen.station", {
    name: "Izgara",
    target_min: 10,
  });
  const meat = place.material("Kıyma");
  place.receive([{ material: meat.id, qty: 10 * KG, unitPrice: 500 * LIRA4 }]);
  const kofte = place.product("Köfte", 330 * TL, { station: grill.id });
  const water = place.product("Su", 22 * TL, { group: place.group("İçecek") });
  place.recipe(kofte, [[meat, 2_000]]);
  const table = place.table("Masa 1");
  return { ...place, grill, kofte, meat, report, table, waiter, water };
};

describe("the reports of a restaurant", () => {
  it("offer the staff to choose from", () => {
    const place = day();
    expect(
      JSON.stringify(place.call("dashboard.report.get", { id: "exceptions" }))
    ).toContain('"label":"Can"');
  });

  it("tell what was sold, by whom, how it was paid and what was given up", () => {
    const place = day();
    const { kofte, report, waiter, water } = place;
    const order = place.order({ product: kofte.id, qty: 3 * KG }, null, {
      kind: "table",
      tableId: place.table.id,
      guests: 3,
      waiterId: waiter.id,
    });
    place.order({ product: water.id }, order.id);
    place.send(order.id);
    const [dish] = place.call<{ lines: { id: string }[] }>("orders.get", {
      order: order.id,
    }).lines as [{ id: string }];
    place.call("orders.line.void", {
      line: dish.id,
      qty: KG,
      reasonId: place.reason("void", "Müşteri vazgeçti"),
    });
    for (const amount of [10, 32])
      place.call("orders.discount", {
        order: order.id,
        lines: null,
        amount: amount * TL,
        reason: { reasonId: place.reason("discount") },
      });
    place.call("billing.pay", {
      order: order.id,
      payments: [
        { tender: place.tender("cash"), amount: 350 * TL },
        { tender: place.tender("card"), amount: 300 * TL, tip: 50 * TL },
      ],
    });
    place.call("billing.refund", {
      order: order.id,
      lines: [{ line: order.lines[0]?.id, qty: KG }],
      tender: place.tender("cash"),
      reason: { reasonId: place.reason("refund") },
    });
    // 650 TL less the discount and the part given back.
    expect(report("daily-sales")).toMatchObject([
      { day: "2026-12-22", orders: 1, guests: 3, total: 33_549 },
    ]);
    expect(report("daily-sales", { grouping: "hour" })).toMatchObject([
      { hour: "12:00", total: 33_549 },
    ]);
    expect(report("payments")).toMatchObject([
      { tender: "Kart", amount: 300 * TL, tip: 50 * TL },
      { tender: "Nakit", amount: 3_549, tip: 0 },
    ]);
    // Water has no recipe: what it costs is not known, not nothing.
    expect(report("dishes")).toMatchObject([
      { name: "Köfte", qty: KG, cost: 100 * TL, profit: 28_593 - 100 * TL },
      { name: "Su", group_name: "İçecek", cost: null, profit: null },
    ]);
    expect(report("exceptions", { grouping: "kind" })).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "Satır iptali", amount: 330 * TL }),
        // First 10, then 32 in its place.
        expect.objectContaining({ kind: "İndirim", amount: 32 * TL }),
        expect.objectContaining({ kind: "İade", amount: 31_451 }),
      ])
    );
    expect(
      report("exceptions", {
        filters: { staff: waiter.id, action: "void" },
      })
    ).toMatchObject([{ dish: "Köfte", reason: "Müşteri vazgeçti" }]);
    expect(report("waiters")).toMatchObject([
      { staff: "Can", orders: 1, average: 33_549, tips: 50 * TL },
    ]);
    expect(report("stock")).toMatchObject([
      { name: "Kıyma", state_name: "Yeterli", quantity: 96_000 },
    ]);
    expect(report("recipe-costs")).toMatchObject([
      { name: "Köfte", net: 300 * TL, cost: 100 * TL, ratio: 3_333 },
      { name: "Su", cost: null, ratio: null },
    ]);
    // The dish given back was thrown away.
    expect(report("variance")).toMatchObject([
      { name: "Kıyma", planned: 2_000, waste: 2_000, actual: 4_000 },
    ]);
  });

  it("tell how the packets, the kitchen, the guests and the tips went", () => {
    const place = day();
    const { kofte, report, table } = place;
    const { id: contact } = place.customer("Ayşe Yılmaz");
    const { id: address } = place.address(contact);
    place.zone("Yakın", ["Moda"]);
    const { id: courier } = place.courier("Ali Kaya");
    const packet = place.order({ product: kofte.id }, null, {
      kind: "delivery",
      contactId: contact,
      channel: "Yemeksepeti",
      externalRef: "YS-1",
      delivery: { address },
    });
    place.send(packet.id);
    place.at("2026-12-22T12:25");
    place.call("kitchen.mark", {
      lines: packet.lines.map(({ id }) => id),
      status: "ready",
    });
    place.call("delivery.out", { orders: [packet.id], courier });
    place.at("2026-12-22T12:45");
    place.call("delivery.delivered", {
      order: packet.id,
      payments: [
        { tender: place.tender("card"), amount: 330 * TL, tip: 20 * TL },
      ],
    });
    // The tips are paid out of the drawer.
    place.pay(place.order({ product: place.product("Pide", 100 * TL).id }));
    const booking = {
      contactId: contact,
      startsAt: "2026-12-22T20:00",
      minutes: 120,
      guests: 4,
      tables: [table.id],
    };
    const { id: guest } = place.call<ReservationView>(
      "reservations.book",
      booking
    );
    place.at("2026-12-22T21:30");
    place.call("reservations.noShow", { id: guest });
    place.call("staff.tips.distribute", {
      rule: "equal",
      amount: 20 * TL,
      people: [{ staff: courier }],
    });
    expect(report("deliveries")).toMatchObject([
      {
        zone: "Yakın",
        courier: "Ali Kaya",
        preparing: 25,
        away: 20,
        late: 0,
        total: 330 * TL,
      },
    ]);
    expect(report("channels")).toMatchObject([
      { channel: "Doğrudan", total: 100 * TL },
      { channel: "Yemeksepeti", orders: 1, total: 330 * TL },
    ]);
    expect(report("kitchen-times")).toMatchObject([
      { station: "Izgara", dish: "Köfte", average: 25, longest: 25, late: 1 },
    ]);
    expect(
      report("reservations", { filters: { status: "no_show" } })
    ).toMatchObject([{ contact: "Ayşe Yılmaz", hour: "20:00", total: null }]);
    expect(report("tips", { filters: { staff: courier } })).toMatchObject([
      { staff: "Ali Kaya", rule: "Eşit", amount: 20 * TL },
    ]);

    // The day is closed a lira over, and the card's company pays with its cut.
    const [till] = place.call<{
      tills: [{ summary: { session: { id: string }; expected: number } }];
    }>("treasury.session.read").tills;
    const { expected, session } = till.summary;
    place.call("delivery.settle", { courier, counted: 0 });
    place.call("treasury.session.close", {
      counts: [
        {
          sessionId: session.id,
          counted: expected + TL,
          note: "Bozuk",
        },
      ],
    });
    expect(report("day-ends")).toMatchObject([
      { orders: 2, sales: 430 * TL, short: 0, over: TL, note: "Bozuk" },
    ]);
    const [owed] = place.call<{ account: string; rows: { id: string }[] }[]>(
      "treasury.claims"
    ) as [{ account: string; rows: { id: string }[] }];
    place.call("treasury.claims.settle", {
      account: owed.account,
      movements: owed.rows.map(({ id }) => id),
      commission: 7 * TL,
      date: "2026-12-23",
    });
    expect(report("card-claims", { grouping: "tender" })).toMatchObject([
      { status_name: "Yattı", amount: 350 * TL, commission: 7 * TL },
    ]);
    expect(report("cash-day").length).toBeGreaterThan(0);
    expect(report("debtors")).toEqual([]);
  });

  it("tell what the campaigns and the stamp cards gave away", () => {
    const place = larder({ kind: "cafe" });
    const report = reporter(place);
    const bean = place.material("Çekirdek");
    place.receive([{ material: bean.id, qty: KG, unitPrice: 1_000 * LIRA4 }]);
    const coffee = place.product("Kahve", 100 * TL);
    place.recipe(coffee, [[bean, 100]]);
    place.save("pricing.promotion", {
      name: "Sabah",
      kind: "percent",
      percent: 1_000,
      products: [coffee.id],
    });
    const card = place.save("loyalty.rule", {
      name: "Kahve kartı",
      groups: [place.group()],
      stamps: 2,
      reward: coffee.id,
    });
    const { id: contactId } = place.customer("Ece Kaya");
    const buy = () =>
      place.order({ product: coffee.id, qty: 2 * KG }, null, {
        kind: "counter",
        contactId,
      });
    place.pay(buy());
    const next = buy();
    const { order } = place.call<{ order: typeof next }>("loyalty.redeem", {
      order: next.id,
      rule: card.id,
      line: { product: coffee.id },
    });
    place.send(order.id);
    place.pay(order);
    expect(report("campaigns")).toMatchObject([
      { campaign: "Sabah", qty: 4 * KG, taken: 40 * TL, total: 360 * TL },
    ]);
    expect(report("gifts")).toMatchObject([
      {
        rule: "Kahve kartı",
        stamps: 4,
        gifts: 1,
        worth: 100 * TL,
        cost: 10 * TL,
      },
    ]);
  });
});
