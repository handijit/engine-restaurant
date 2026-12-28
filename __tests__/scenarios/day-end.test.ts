// Slice 7: the day's end, what is in its way, and what the cards still owe.
import type {
  ClaimAccount,
  DayBlocker,
  DayEndRow,
  OrderAnswer,
  TodayView,
} from "@handijitcom/engine-restaurant";
import { describe, expect, it } from "vitest";

import { shop, TL } from "../support/shop";

type OpenDay = {
  readonly tips: number;
  readonly tills: readonly [
    {
      readonly summary: {
        readonly expected: number;
        readonly session: { readonly id: string };
      };
      readonly comparisons: readonly {
        readonly label: string;
        readonly expected: number;
      }[];
      readonly lines: readonly {
        readonly label: string;
        readonly amount: number;
      }[];
      readonly sales: readonly {
        readonly label: string;
        readonly amount: number;
      }[];
    },
  ];
  readonly blockers: readonly DayBlocker[];
};
type Closed = {
  readonly rows: readonly DayEndRow[];
  readonly total: number;
};

const venue = () => {
  const place = shop();
  const read = () => place.call<OpenDay>("treasury.session.read");
  const count = (counted: number, more: object = {}) => ({
    counts: [
      { sessionId: read().tills[0].summary.session.id, counted, ...more },
    ],
  });
  return {
    ...place,
    read,
    count,
    close: (counted: number, more: object = {}) =>
      place.call<{ id: string }>(
        "treasury.session.close",
        count(counted, more)
      ),
    closed: (search = "") =>
      place.call<Closed>("treasury.session.list", { search }),
    today: () => place.call<TodayView>("dashboard.today"),
    counter: (price: number) =>
      place.call<OrderAnswer>("orders.line.add", {
        order: null,
        open: { kind: "counter" },
        line: { product: place.product(`Yemek ${String(price)}`, price).id },
      }).order,
    pay: (order: string, payments: readonly object[]) =>
      place.call("billing.pay", { order, payments }),
  };
};

describe("The day's end", () => {
  it("waits for the orders, the packets and the couriers (S08)", () => {
    const place = venue();
    expect(place.refusal("treasury.session.read")).toBe("WRONG_STATUS");
    expect(place.today()).toEqual({
      date: "2026-12-22",
      openedAt: null,
      isOverdue: false,
      sales: 0,
      orders: 0,
      open: { count: 0, amount: 0 },
      packets: 0,
    });
    const { id: contact } = place.customer("Ayşe Yılmaz");
    const { id: address } = place.address(contact);
    const packet = place.bring(contact, { address });
    const table = place.counter(300 * TL);
    expect(place.read().blockers).toMatchObject([
      { action: "orders", text: expect.stringContaining("1 açık adisyon") },
      { action: "deliveries", text: expect.stringContaining("1 paket") },
    ]);
    expect(place.today()).toMatchObject({
      open: { count: 1, amount: 300 * TL },
      packets: 1,
    });
    expect(place.refused("treasury.session.close", place.count(0))).toContain(
      "1 açık adisyon"
    );
    place.pay(table.id, [
      { tender: place.tender("cash"), amount: 200 * TL, tip: 10 * TL },
      { tender: place.tender("card"), amount: 100 * TL, tip: 5 * TL },
    ]);
    const { id: courier } = place.courier("Ali Kaya");
    place.call("orders.send", { order: packet.id });
    place.call("delivery.out", { orders: [packet.id], courier });
    place.call("delivery.delivered", {
      order: packet.id,
      payments: [{ tender: place.tender("cash"), amount: 200 * TL }],
    });
    expect(place.read().blockers).toEqual([
      { action: "couriers", text: "Kuryedeki para teslim alınmadı: Ali Kaya." },
    ]);
    place.call("delivery.settle", { courier, counted: 180 * TL });
    const day = place.read();
    expect(day.blockers).toEqual([]);
    // The tips are said beside the count: no line of its sum.
    expect(day.tips).toBe(15 * TL);
    expect(day.tills[0]).toMatchObject({
      summary: { expected: 390 * TL },
      lines: [],
      sales: [{ label: "Nakit", amount: 400 * TL }, { amount: 100 * TL }],
    });
    const [card, register] = day.tills[0].comparisons;
    expect(card?.expected).toBe(105 * TL);
    expect(register).toEqual({
      label: "Yazarkasa Z toplamı",
      expected: 500 * TL,
    });
    // A difference says why.
    expect(place.refusal("treasury.session.close", place.count(385 * TL))).toBe(
      "INVALID"
    );
    const { id } = place.close(385 * TL, {
      note: "Bozuk para",
      comparisons: [
        { label: register?.label, reported: 490 * TL },
        { label: "Başka", reported: 1 },
      ],
    });
    expect(place.closed()).toMatchObject({
      total: 1,
      rows: [
        {
          id,
          date: "2026-12-22",
          orders: 2,
          sales: 500 * TL,
          expected: 390 * TL,
          counted: 385 * TL,
          tills: [{ name: "Kasa", difference: -5 * TL }],
          note: "Bozuk para",
        },
      ],
    });
    const { html, title } = place.call<{ html: string; title: string }>(
      "outputs.render",
      { output: "cash-close", record: id }
    );
    expect(title).toBe("Gün sonu tutanağı 22.12.2026");
    for (const said of ["Satış (KDV dahil)", "500,00", "490,00", "Bozuk para"])
      expect(html).toContain(said);
    // The tip in cash is in the till's 390,00; the one by card is not.
    for (const said of [
      "Bahşiş, Nakit (satışa girmez)",
      "Bahşiş, Kart (satışa girmez)",
    ])
      expect(html).toContain(said);
    expect(html).not.toContain("Başka");
  });

  it("locks what was written, and the next sale opens a new one", () => {
    const place = venue();
    const sold = place.counter(100 * TL);
    place.pay(sold.id, [{ tender: place.tender("cash"), amount: 100 * TL }]);
    place.close(100 * TL);
    expect(place.refusal("treasury.session.read")).toBe("WRONG_STATUS");
    const [payment] = place.call<{ payments: { id: string }[] }>(
      "orders.detail",
      { order: sold.id }
    ).payments;
    expect(
      place.refusal("billing.payment.reverse", {
        payment: payment?.id,
        reason: "Yanlış",
      })
    ).toBe("PERIOD_LOCKED");
    expect(place.call("core.businessDay.state")).toMatchObject({
      open: null,
      date: "2026-12-22",
    });
    // The till goes on from what was counted in it.
    place.at("2026-12-23T11:00");
    place.call("billing.refund", {
      order: sold.id,
      lines: [{ line: sold.lines[0]?.id, qty: 10_000 }],
      tender: place.tender("cash"),
      reason: { reasonId: place.reason("refund") },
    });
    expect(place.read().tills[0].summary.expected).toBe(0);
    place.close(0);
    expect(place.closed().rows).toMatchObject([
      { date: "2026-12-23", sales: -100 * TL, orders: 0 },
      { date: "2026-12-22", sales: 100 * TL },
    ]);
    expect(place.closed("22.12").rows).toHaveLength(1);
    expect(place.closed("21.12").total).toBe(0);
    expect(
      place.call<{ html: string }>("outputs.render", {
        output: "cash-close",
        record: place.closed().rows[0]?.id,
      }).html
    ).toContain("İade edilen");
  });

  it("ends a date once more for what is sold after its end, each with its own till", () => {
    const place = venue();
    const sell = (price: number) => {
      const { id } = place.counter(price);
      place.pay(id, [{ tender: place.tender("cash"), amount: price }]);
    };
    sell(100 * TL);
    place.at("2026-12-22T21:00");
    place.close(95 * TL, { note: "Para üstü" });
    // The day goes on in the eyes of whoever asks how it went.
    expect(place.today()).toMatchObject({
      date: "2026-12-22",
      openedAt: null,
      sales: 100 * TL,
      orders: 1,
    });
    place.at("2026-12-22T22:00");
    sell(40 * TL);
    expect(place.today()).toMatchObject({ sales: 140 * TL, orders: 2 });
    expect(
      place.call<{ total: number }>("orders.list", { today: true }).total
    ).toBe(2);
    expect(place.call("treasury.state")).toMatchObject({
      byTender: [{ name: "Nakit", amount: 140 * TL }],
    });
    place.close(135 * TL);
    expect(place.closed().rows).toMatchObject([
      {
        date: "2026-12-22",
        sales: 40 * TL,
        expected: 135 * TL,
        counted: 135 * TL,
        tills: [{ name: "Kasa", difference: 0 }],
        note: "",
      },
      {
        date: "2026-12-22",
        sales: 100 * TL,
        expected: 100 * TL,
        counted: 95 * TL,
        tills: [{ name: "Kasa", difference: -5 * TL }],
        note: "Para üstü",
      },
    ]);
    const ends = place.call<{ rows: readonly object[] }>(
      "dashboard.report.page",
      {
        id: "day-ends",
        request: {
          filters: { period: { from: "2026-12-22", to: "2026-12-22" } },
        },
      }
    );
    expect(ends.rows).toHaveLength(2);
    expect(JSON.stringify(ends.rows)).not.toContain(String(230 * TL));
  });

  it("starts the next day with what was left in the till, counted without a difference", () => {
    const place = venue();
    const cash = place.tender("cash");
    const sell = (price: number) =>
      place.pay(place.counter(price).id, [{ tender: cash, amount: price }]);
    sell(100 * TL);
    // Five short: the count is what stays in the drawer, not what was expected.
    place.close(95 * TL, { note: "Para üstü" });
    place.at("2026-12-23T11:00");
    sell(200 * TL);
    expect(place.read().tills[0].summary).toMatchObject({
      expected: 295 * TL,
      session: { openingCount: 95 * TL },
    });
    // Only money that comes from outside is written.
    place.call("treasury.entry", {
      kind: "cash_in",
      tender: cash,
      amount: 50 * TL,
      description: "Bozuk para",
    });
    place.close(345 * TL);
    expect(place.closed().rows[0]).toMatchObject({
      date: "2026-12-23",
      expected: 345 * TL,
      tills: [{ name: "Kasa", difference: 0 }],
    });
  });

  it("closes a day no courier went out on", () => {
    const place = venue();
    const { id: contact } = place.customer("Ayşe Yılmaz");
    const { id: address } = place.address(contact);
    const packet = place.bring(contact, { address });
    const { id: courier } = place.courier("Ali Kaya");
    place.call("orders.send", { order: packet.id });
    place.call("delivery.out", { orders: [packet.id], courier });
    place.call("delivery.delivered", {
      order: packet.id,
      payments: [{ tender: place.tender("cash"), amount: 200 * TL }],
    });
    place.call("delivery.settle", { courier, counted: 200 * TL });
    place.close(200 * TL);
    place.at("2026-12-23T12:00");
    const next = place.counter(100 * TL);
    place.pay(next.id, [{ tender: place.tender("cash"), amount: 100 * TL }]);
    place.close(300 * TL);
    expect(place.closed().total).toBe(2);
  });

  it("is the evening's past midnight, and is said when it was forgotten (S09)", () => {
    const place = venue();
    place.at("2026-12-22T23:30");
    const late = place.counter(100 * TL);
    place.at("2026-12-23T00:40");
    place.pay(late.id, [{ tender: place.tender("cash"), amount: 100 * TL }]);
    expect(place.today()).toMatchObject({
      date: "2026-12-22",
      isOverdue: false,
      sales: 100 * TL,
    });
    place.at("2026-12-24T09:00");
    expect(place.today().isOverdue).toBe(true);
    place.close(100 * TL);
    expect(place.closed().rows[0]?.date).toBe("2026-12-22");
    expect(place.today().date).toBe("2026-12-24");
  });

  it("does not wait for a packet that was given back whole", () => {
    const place = venue();
    const { id: contact } = place.customer("Ayşe Yılmaz");
    const { id: address } = place.address(contact);
    const packet = place.bring(contact, { address });
    place.pay(packet.id, [{ tender: place.tender("card"), amount: 200 * TL }]);
    expect(place.today().packets).toBe(1);
    place.call("billing.refund", {
      order: packet.id,
      lines: [{ line: packet.lines[0]?.id, qty: 10_000 }],
      tender: place.tender("card"),
      reason: { reasonId: place.reason("refund") },
    });
    expect(place.delivery(packet.id).status).toBe("cancelled");
    expect(place.read().blockers).toEqual([]);
    // Nothing was sold after all: the register's report has nothing to be compared with.
    expect(place.read().tills[0].comparisons).toEqual([]);
  });
});

describe("What the cards still owe", () => {
  it("is taken to the bank with what they keep of it", () => {
    const place = venue();
    const claims = () => place.call<readonly ClaimAccount[]>("treasury.claims");
    expect(claims()).toEqual([]);
    const sold = place.counter(300 * TL);
    place.pay(sold.id, [
      { tender: place.tender("card"), amount: 200 * TL },
      { tender: place.tender("meal_card"), amount: 100 * TL },
    ]);
    expect(claims()).toHaveLength(2);
    const card = claims().find(({ balance }) => balance === 200 * TL);
    expect(card?.rows).toMatchObject([
      { amount: 200 * TL, date: "2026-12-22" },
    ]);
    expect(
      place.call("treasury.claims.settle", {
        account: card?.account,
        movements: card?.rows.map(({ id }) => id),
        commission: 4 * TL,
        date: "2026-12-23",
      })
    ).toEqual({ net: 196 * TL });
    expect(claims()).toHaveLength(1);
    expect(
      place.refused("treasury.claims.settle", {
        account: card?.account,
        movements: [],
        commission: 0,
        date: "2026-12-23",
      })
    ).toBe("Yatan ödemeleri seçin.");
  });

  it("keeps one till whatever is taken, and counts another one on file with it", () => {
    const place = venue();
    const { treasury } = place.engine().services;
    const tills = () =>
      treasury
        .listAccounts({ kind: "cash" })
        .filter(({ ownerType }) => ownerType === null);
    const sell = (tender: string, lira: number) => {
      const { id } = place.counter(lira * TL);
      place.pay(id, [{ tender: place.tender(tender), amount: lira * TL }]);
    };
    sell("cash", 100);
    sell("card", 101);
    sell("meal_card", 102);
    sell("transfer", 103);
    expect(tills()).toHaveLength(1);
    // The program opens no second one; a file that holds one counts both at the day's end.
    treasury.createAccount({ kind: "cash", name: "Bar kasası" });
    sell("cash", 50);
    const both = place.read().tills as readonly OpenDay["tills"][number][];
    expect(both.map(({ summary }) => summary.expected)).toEqual([150 * TL, 0]);
    // Kasa shows the till the sales go to, whatever the other one is called.
    expect(place.till().cash).toBe(150 * TL);
    expect(place.refused("treasury.session.close", place.count(150 * TL))).toBe(
      "Her kasayı ayrı sayıp yazın."
    );
    const [first, second] = both.map(({ summary }) => summary.session.id);
    const { id } = place.call<{ id: string }>("treasury.session.close", {
      counts: [
        { sessionId: second, counted: 5 * TL, note: "Bahşiş kalmış" },
        { sessionId: first, counted: 149 * TL, note: "Bozuk" },
      ],
    });
    expect(place.closed().rows).toMatchObject([
      {
        expected: 150 * TL,
        counted: 154 * TL,
        tills: [
          { name: "Kasa", difference: -TL },
          { name: "Bar kasası", difference: 5 * TL },
        ],
      },
    ]);
    const { html } = place.call<{ html: string }>("outputs.render", {
      output: "cash-close",
      record: id,
    });
    expect(html).toContain("Bar kasası, fazla");
    sell("cash", 60);
    expect(place.read().tills[0].summary.expected).toBe(209 * TL);

    // The next day a third one, and money gone from the second.
    treasury.createAccount({ kind: "cash", name: "Teras kasası" });
    const next = place.read().tills as readonly OpenDay["tills"][number][];
    expect(next.map(({ summary }) => summary.expected)).toEqual([
      209 * TL,
      5 * TL,
      0,
    ]);
    const { id: later } = place.call<{ id: string }>("treasury.session.close", {
      counts: next.map(({ summary }, index) => ({
        sessionId: summary.session.id,
        counted: index === 1 ? 3 * TL : summary.expected,
        note: index === 1 ? "Aranıyor" : null,
      })),
    });
    expect(
      place.call<{ html: string }>("outputs.render", {
        output: "cash-close",
        record: later,
      }).html
    ).toContain("Bar kasası, eksik");
  });
});
