// Slice 4: paying, dividing, tips, debts, giving back and invoices (engine document section 9).
import type {
  CashState,
  OrderAnswer,
  OrderDetail,
  OrderView,
  TenderChoice,
  TipState,
} from "@handijitcom/engine-restaurant";
import { describe, expect, it } from "vitest";

import { openVenue } from "../support/restaurant";
import type { AnyRow, Venue } from "../support/restaurant";

type Money = Venue & {
  readonly tender: (kind: string) => string;
  /** An order of products, each `[name, price in kuruş, quantity]`. */
  readonly order: (...lines: readonly [string, number, number?][]) => OrderView;
  readonly pay: (
    order: string,
    payments: readonly Readonly<Record<string, unknown>>[],
    more?: Readonly<Record<string, unknown>>
  ) => OrderView;
  readonly detail: (order: string) => OrderDetail;
  readonly state: () => CashState;
  readonly customer: (
    name: string,
    values?: Readonly<Record<string, unknown>>
  ) => AnyRow;
  readonly refused: (channel: string, input: unknown) => string;
  /** What the till should have by its movements, and by its account. */
  readonly expected: () => number;
};

const need = <T>(value: T | null | undefined): T => {
  if (value === null || value === undefined) throw new Error("missing");
  return value;
};

const venue = (options: Parameters<typeof openVenue>[0] = {}): Money => {
  const place = openVenue(options);
  const products = new Map<string, string>();
  const productOf = (name: string, price: number): string => {
    const known = products.get(name) ?? place.product(name, price).id;
    products.set(name, known);
    return known;
  };
  const tender = (kind: string): string =>
    (
      place
        .call<readonly TenderChoice[]>("treasury.tenders")
        .find((each) => each.kind === kind) as TenderChoice
    ).id;
  return {
    ...place,
    tender,
    order: (...lines) => {
      let order: string | null = null;
      let view: OrderView | null = null;
      for (const [name, price, count = 1] of lines) {
        view = place.call<OrderAnswer>("orders.line.add", {
          order,
          open: { kind: "counter" },
          line: { product: productOf(name, price), qty: count * 10_000 },
        }).order;
        order = view.id;
      }
      return view as OrderView;
    },
    pay: (order, payments, more = {}) =>
      place.call<OrderAnswer>("billing.pay", { order, payments, ...more })
        .order,
    detail: (order) => place.call<OrderDetail>("orders.detail", { order }),
    state: () => place.call<CashState>("treasury.state"),
    customer: (name, values = {}) =>
      place.save("party.contact", { name, kind: "customer", ...values }),
    refused: (channel, input) => {
      const answer = place.answer<{
        ok: boolean;
        message: string;
        fields?: { message: string }[];
      }>(channel, input);
      expect(answer.ok).toBe(false);
      return answer.fields?.[0]?.message ?? answer.message;
    },
    expected: () => {
      const { treasury } = place.engine().services;
      const till = need(treasury.listAccounts({ kind: "cash" })[0]);
      const session = need(treasury.currentSession(till.id));
      return treasury.sessionSummary(session.id).expected;
    },
  };
};

const TL = 100;

describe("Paying an order", () => {
  it("takes the whole of it in cash, sends what waits and closes it", () => {
    const place = venue();
    const order = place.order(["Çorba", 90 * TL, 2]);
    const answer = place.call<OrderAnswer>("billing.pay", {
      order: order.id,
      payments: [
        { tender: place.tender("cash"), amount: 180 * TL, given: 200 * TL },
      ],
    });
    expect(answer.order).toMatchObject({
      status: "paid",
      total: 180 * TL,
      paid: 180 * TL,
      due: 0,
    });
    expect(answer.order.lines[0]?.status).toBe("served");
    expect(place.state()).toMatchObject({
      cash: 180 * TL,
      byTender: [{ name: "Nakit", amount: 180 * TL }],
    });
    expect(
      place.refusal("billing.pay", { order: order.id, payments: [] })
    ).toBe("WRONG_STATUS");
  });

  it("refuses more than is owed, nothing, an empty order and too little cash", () => {
    const place = venue();
    const order = place.order(["Çorba", 90 * TL]);
    const cash = place.tender("cash");
    const ask = (payment: Readonly<Record<string, unknown>>) => ({
      order: order.id,
      payments: [{ tender: cash, ...payment }],
    });
    expect(place.refused("billing.pay", ask({ amount: 100 * TL }))).toMatch(
      /kalan tutardan fazla/
    );
    expect(place.refused("billing.pay", ask({ amount: 0 }))).toBe(
      "Alınan tutarı yazın."
    );
    expect(
      place.refused("billing.pay", ask({ amount: 90 * TL, given: 50 * TL }))
    ).toMatch(/az olamaz/);
    expect(
      place.refused("billing.pay", {
        order: order.id,
        payments: [{ tender: "yok", amount: 90 * TL }],
      })
    ).toBe("Ödeme türünü seçin.");
    place.call("orders.send", { order: order.id });
    place.call("orders.line.void", {
      line: order.lines[0]?.id,
      reasonId: place.reason("void"),
    });
    expect(
      place.refused("billing.pay", { order: order.id, payments: [] })
    ).toBe("Önce ürün ekleyin.");
  });

  it("closes an order given free without a payment", () => {
    const place = venue();
    const order = place.order(["Çay", 20 * TL]);
    place.call("orders.line.comp", {
      line: order.lines[0]?.id,
      reason: { reasonId: place.reason("comp") },
    });
    expect(place.pay(order.id, []).status).toBe("paid");
  });

  it("takes a divided bill part by part and asks only for the rest (S5)", () => {
    const place = venue();
    const order = place.order(["Köfte", 300 * TL], ["Ayran", 40 * TL]);
    const first = place.pay(order.id, [
      { tender: place.tender("card"), amount: 170 * TL, share: "1. kişi" },
    ]);
    expect(first).toMatchObject({ status: "open", due: 170 * TL });
    const { order: more } = place.call<OrderAnswer>("orders.line.add", {
      order: order.id,
      line: { product: place.product("Künefe", 120 * TL).id },
    });
    expect(more).toMatchObject({ paid: 170 * TL, due: 290 * TL });
    expect(
      place.pay(order.id, [{ tender: place.tender("cash"), amount: 290 * TL }])
        .status
    ).toBe("paid");
    expect(
      place
        .detail(order.id)
        .payments.map(({ share, tender }) => [tender, share])
    ).toEqual([
      ["Kart", "1. kişi"],
      ["Nakit", ""],
    ]);
  });

  it("keeps a paid part covered: no line, order or total goes under it", () => {
    const place = venue();
    const order = place.order(["Köfte", 300 * TL], ["Ayran", 40 * TL]);
    place.pay(order.id, [{ tender: place.tender("cash"), amount: 320 * TL }]);
    const line = order.lines[1]?.id;
    for (const [channel, input] of [
      ["orders.line.drop", { line }],
      [
        "orders.discount",
        {
          order: order.id,
          lines: null,
          percent: 1_000,
          reason: { reasonId: place.reason("discount") },
        },
      ],
      [
        "orders.line.comp",
        { line, reason: { reasonId: place.reason("comp") } },
      ],
      [
        "orders.line.price",
        { line, unitPrice: 0, reasonId: place.reason("price_override") },
      ],
      [
        "orders.merge",
        { from: order.id, into: place.order(["Çay", 20 * TL]).id },
      ],
    ] as const)
      expect(place.refusal(channel, input), channel).toBe("CONFLICT");
    const [payment] = place.detail(order.id).payments;
    expect(
      place.call<OrderAnswer>("billing.payment.reverse", {
        payment: payment?.id,
        reason: "Müşteri kartla ödeyecek",
      }).order
    ).toMatchObject({ status: "open", paid: 0, due: 340 * TL });
    expect(place.state().cash).toBe(0);
    expect(
      place.refusal("billing.payment.reverse", {
        payment: payment?.id,
        reason: "Yine",
      })
    ).toBe("WRONG_STATUS");
    place.call("orders.line.drop", { line });
  });

  it("puts a payment on the way it was really made with", () => {
    const place = venue();
    const order = place.order(["Köfte", 300 * TL]);
    place.pay(order.id, [
      { tender: place.tender("cash"), amount: 300 * TL, tip: 30 * TL },
    ]);
    const payment = place.detail(order.id).payments[0]?.id;
    const card = place.tender("card");
    expect(
      place.refused("billing.payment.correct", {
        payment,
        tender: place.tender("cash"),
        reason: "Yanlış",
      })
    ).toMatch(/zaten bu türle/);
    expect(
      place.refusal("billing.payment.reverse", { payment, reason: "Yanlış" })
    ).toBe("WRONG_STATUS");
    place.call("billing.payment.correct", {
      payment,
      tender: card,
      reason: "Kartla ödendi",
    });
    expect(place.state()).toMatchObject({
      cash: 0,
      tips: 30 * TL,
      byTender: [{ name: "Kart", amount: 300 * TL }],
    });
    const { order: view, payments } = place.detail(order.id);
    expect(view).toMatchObject({ status: "paid", due: 0, tips: 30 * TL });
    expect(
      payments.map(({ isReversal, isReversed }) => [isReversal, isReversed])
    ).toEqual([
      [false, true],
      [true, false],
      [false, false],
    ]);
    // The slip in the guest's hand stays; a new copy says it was put right.
    const { html } = place.call<{ html: string }>("outputs.render", {
      output: "payment-slip",
      record: order.id,
    });
    expect(html).toContain("Nakit");
    expect(html).toContain("sonradan düzeltildi");
    // The paper's highlighted row is the last of its totals: the sum, never the tip.
    const totals = /<table class="hd-totals">(.*?)<\/table>/su.exec(html)?.[1];
    expect(totals).toMatch(/Toplam \(KDV dahil\)(?!.*<tr>)/su);
    expect(html).toMatch(/Bahşiş/);
  });
});

describe("The bill", () => {
  it("is kept as it was printed and counted when it changes (S5)", () => {
    const place = venue();
    const order = place.order(["Köfte", 300 * TL, 2]);
    const print = () =>
      place.call<OrderAnswer & { bill: string; seq: number }>("billing.bill", {
        order: order.id,
      });
    const render = (record: string) =>
      place.call<{ html: string }>("outputs.render", {
        output: "bill",
        record,
        layout: "receipt-58",
      }).html;
    const first = print();
    expect(first).toMatchObject({
      seq: 1,
      order: { status: "bill_requested" },
    });
    expect(print()).toMatchObject({ seq: 1, bill: first.bill });
    expect(render(first.bill)).toContain(
      "Mali değeri yoktur, adisyon belgesi yerine geçmez."
    );
    expect(render(first.bill)).toContain("600,00");
    const { order: open } = place.call<OrderAnswer>("orders.line.add", {
      order: order.id,
      line: { product: place.product("Çay", 20 * TL).id },
    });
    expect(open.status).toBe("open");
    place.pay(order.id, [{ tender: place.tender("card"), amount: 100 * TL }]);
    const second = print();
    expect(second.seq).toBe(2);
    expect(render(second.bill)).toContain("2. döküm");
    expect(render(second.bill)).toContain("520,00");
    expect(render(first.bill)).not.toContain("Çay");
    expect(place.refusal("billing.bill", { order: "yok" })).toBe("NOT_FOUND");
  });
});

describe("Tips", () => {
  it("are no turnover, wait as a debt and are shared by the hours worked (S18)", () => {
    const place = venue();
    const staff = ["Ayşe", "Berk", "Cem"].map(
      (name) => place.save("staff.employee", { name, duty: "waiter" }).id
    );
    const order = place.order(["Ziyafet", 5_000 * TL]);
    place.pay(order.id, [
      { tender: place.tender("card"), amount: 5_000 * TL, tip: 900 * TL },
    ]);
    // Cash for the staff's part comes from another sale.
    place.pay(place.order(["Tepsi", 1_000 * TL]).id, [
      { tender: place.tender("cash"), amount: 1_000 * TL },
    ]);
    expect(place.detail(order.id).order).toMatchObject({
      total: 5_000 * TL,
      paid: 5_000 * TL,
      tips: 900 * TL,
    });
    expect(place.state()).toMatchObject({ tips: 900 * TL, cash: 1_000 * TL });
    const share = (rule: string, minutes: readonly (number | null)[]) => ({
      rule,
      amount: 900 * TL,
      people: staff.map((id, n) => ({ staff: id, minutes: minutes[n] })),
    });
    expect(
      place.refused("staff.tips.distribute", share("hours", [480, null, 240]))
    ).toBe("Berk: çalışma süresini yazın.");
    expect(
      place.refusal("staff.tips.distribute", {
        ...share("equal", []),
        amount: 901 * TL,
      })
    ).toBe("INVALID");
    const { shares } = place.call<{ shares: { amount: number }[] }>(
      "staff.tips.distribute",
      share("hours", [480, 360, 240])
    );
    expect(shares.map(({ amount }) => amount)).toEqual([
      400 * TL,
      300 * TL,
      200 * TL,
    ]);
    // Left on the card, paid from the drawer: the count expects just what is in it (S3).
    expect(place.state()).toMatchObject({ tips: 0, cash: 100 * TL });
    expect(place.expected()).toBe(100 * TL);
    const { treasury } = place.engine().services;
    const pos = treasury
      .listAccounts({ kind: "pos" })
      .find(({ name }) => name === "Kart");
    expect(pos?.balance).toBe(5_900 * TL);

    const state = place.call<TipState>("staff.tips.state");
    expect(state.shares).toHaveLength(3);
    const own = state.shares.find(({ name }) => name === "Cem");
    expect(own).toMatchObject({ amount: 200 * TL, minutes: 240 });
    place.call("staff.tips.takeBack", {
      share: own?.id,
      reason: "Yanlış kişi",
    });
    expect(place.state()).toMatchObject({ tips: 200 * TL, cash: 300 * TL });
    expect(
      place.refusal("staff.tips.takeBack", { share: own?.id, reason: "Yine" })
    ).toBe("WRONG_STATUS");
    expect(
      place
        .call<TipState>("staff.tips.state")
        .shares.filter(({ isReversed }) => isReversed)
    ).toHaveLength(1);
  });

  it("are divided to the kuruş, and only once", () => {
    const place = venue();
    const staff = ["Ayşe", "Berk", "Cem"].map(
      (name) => place.save("staff.employee", { name, duty: "waiter" }).id
    );
    const order = place.order(["Çay", 20 * TL]);
    const cash = place.tender("cash");
    place.pay(order.id, [{ tender: cash, amount: 0, tip: 100 }]);
    expect(place.detail(order.id).order.status).toBe("open");
    place.call("staff.tips.distribute", {
      rule: "equal",
      amount: 100,
      people: staff.map((id) => ({ staff: id })),
    });
    expect(place.state()).toMatchObject({ tips: 0, cash: 0 });
    // What the staff has is not taken back by putting the payment right.
    expect(
      place.refusal("billing.payment.reverse", {
        payment: place.detail(order.id).payments[0]?.id,
        reason: "Yanlış",
      })
    ).toBeDefined();
    expect(
      place.refused("staff.tips.distribute", {
        rule: "equal",
        amount: 1,
        people: [{ staff: staff[0] }, { staff: staff[0] }],
      })
    ).toMatch(/fazlası dağıtılamaz/);
  });
});

describe("Veresiye", () => {
  it("says what a customer owes besides on no paper but their statement", () => {
    const place = venue();
    const { id: contact } = place.customer("Ayşe Yılmaz");
    const onAccount = (name: string, price: number): string => {
      const { id } = place.order([name, price]);
      place.pay(
        id,
        [
          { tender: place.tender("cash"), amount: 100 * TL },
          { tender: place.tender("credit"), amount: price - 100 * TL },
        ],
        { contactId: contact }
      );
      return id;
    };
    onAccount("Eski yemek", 133_456);
    const order = onAccount("Yeni yemek", 400 * TL);
    const { id: invoice, version } = place.call<AnyRow>(
      "billing.invoice.draft",
      { order, contact }
    );
    place.call("billing.invoice.issue", { invoice, version });
    const { id: receipt } = place.call<{ id: string }>("billing.collect", {
      contact,
      amount: 50 * TL,
      tender: place.tender("cash"),
    });
    const { bill } = place.call<{ bill: string }>("billing.bill", {
      order: place.order(["Çay", 20 * TL]).id,
    });
    const text = (output: string, record: string): string =>
      place
        .call<{ html: string }>("outputs.render", { output, record })
        .html.replaceAll("\u00a0", " ");
    const papers = [
      text("payment-slip", order),
      text("invoice", invoice as string),
      text("receipt", receipt),
      text("bill", bill),
    ];
    // 1.234,56 of before; 1.534,56 with this one, 1.484,56 after what was collected.
    for (const paper of papers)
      expect(paper).not.toMatch(
        /1\.234,56|1\.534,56|1\.484,56|Önceki borc|Toplam borc/u
      );
    expect(papers[0]).toMatch(/Veresiye.*300,00/su);
    expect(papers[1]).toMatch(/Ödenen.*100,00.*Kalan.*300,00/su);
    expect(text("account-statement", contact as string)).toContain("1.484,56");
  });

  it("is a customer's debt of the order, collected and taken back (A9)", () => {
    const place = venue();
    const order = place.order(["Tabldot", 1_000 * TL]);
    const credit = place.tender("credit");
    const all = {
      order: order.id,
      payments: [{ tender: credit, amount: 1_000 * TL }],
    };
    expect(place.refused("billing.pay", all)).toBe(
      "Veresiye için müşteri seçin."
    );
    const firm = place.customer("Yıldız İnşaat", { phone: "0532 111 22 33" });
    expect(
      place.refused("billing.pay", {
        ...all,
        contactId: firm.id,
        dueOn: "2026-12-01",
      })
    ).toMatch(/bugünden önce/);
    expect(
      place.refused("billing.pay", {
        ...all,
        payments: [{ tender: credit, amount: 1_000 * TL, tip: 10 * TL }],
        contactId: firm.id,
      })
    ).toMatch(/Bahşiş veresiye yazılmaz/);
    expect(
      place.pay(order.id, all.payments, {
        contactId: firm.id,
        dueOn: "2027-01-10",
      })
    ).toMatchObject({ status: "paid", contactName: "Yıldız İnşaat" });
    const account = () =>
      place.call<{
        balance: number;
        debts: { label: string; open: number; dueOn: string | null }[];
      }>("party.account.state", { contact: firm.id });
    expect(account()).toMatchObject({
      balance: 1_000 * TL,
      debts: [{ label: "Adisyon 1", open: 1_000 * TL, dueOn: "2027-01-10" }],
    });

    const { id: movement } = place.call<{ id: string }>("billing.collect", {
      contact: firm.id,
      amount: 400 * TL,
      tender: place.tender("cash"),
    });
    expect(account().balance).toBe(600 * TL);
    expect(place.detail(order.id).owed).toBe(600 * TL);
    expect(
      place.call<{ html: string }>("outputs.render", {
        output: "receipt",
        record: movement,
      }).html
    ).toContain("Yıldız İnşaat");
    place.call("billing.collect.reverse", { movement, reason: "Çek döndü" });
    expect(account().balance).toBe(1_000 * TL);
    expect(place.state().cash).toBe(0);
    expect(
      place.refusal("billing.collect", {
        contact: firm.id,
        amount: 1,
        tender: credit,
      })
    ).toBe("INVALID");
    expect(place.refusal("party.contact:remove", firm)).toBe("WRONG_STATUS");
    const { rows } = place.call<{ rows: { name: string; phone: string }[] }>(
      "party.debtors",
      { search: "yıldız" }
    );
    expect(rows).toHaveLength(1);
    const statement = place.call<{ rows: { label: string }[] }>(
      "party.account.statement",
      { contact: firm.id }
    );
    expect(statement.rows.some(({ label }) => label === "Adisyon 1")).toBe(
      true
    );
  });

  it("asks why when it passes the customer's limit", () => {
    const place = venue();
    const firm = place.customer("Sınırlı", { credit_limit: 100 * TL });
    const order = place.order(["Tabldot", 150 * TL]);
    const asked = {
      order: order.id,
      payments: [{ tender: place.tender("credit"), amount: 150 * TL }],
      contactId: firm.id,
    };
    expect(place.refused("billing.pay", asked)).toMatch(/50,00.*aşıyor/);
    place.call("billing.pay", {
      ...asked,
      limitReason: {
        reasonId: place.reason("credit_limit"),
        note: "Söz verdi",
      },
    });
    expect(
      place.read(
        "SELECT action, amount, note FROM restaurant_audit_event WHERE action = 'credit_limit'"
      )
    ).toEqual([{ action: "credit_limit", amount: 50 * TL, note: "Söz verdi" }]);
  });
});

describe("Giving back (S4)", () => {
  /** Closes the open day as the day's end will. */
  const closeDay = (place: Money): void => {
    const { data, services } = place.engine();
    const till = need(services.treasury.listAccounts({ kind: "cash" })[0]);
    const session = services.treasury.currentSession(till.id);
    if (session !== null)
      services.treasury.closeSession({
        sessionId: session.id,
        date: session.openingDate,
        counted: place.expected() as never,
      });
    data.db
      .prepare(
        "UPDATE restaurant_business_day SET status = 'closed', closed_at = '2026-12-22T23:00:00.000Z' WHERE status = 'open'"
      )
      .run();
  };

  it("writes a closed day's order on the open day and leaves the old one as it was", () => {
    const place = venue();
    const order = place.order(["Köfte", 300 * TL, 2], ["Ayran", 40 * TL]);
    place.pay(order.id, [{ tender: place.tender("cash"), amount: 640 * TL }]);
    closeDay(place);
    place.at("2026-12-23T12:00");
    const before = place.detail(order.id);
    const { id } = place.call<{ id: string }>("billing.refund", {
      order: order.id,
      lines: [{ line: order.lines[0]?.id, qty: 10_000 }],
      tender: place.tender("cash"),
      reason: { reasonId: place.reason("refund") },
    });
    const back = place.detail(id);
    expect(back.order).toMatchObject({
      name: "İade 1",
      date: "2026-12-23",
      total: -300 * TL,
      paid: -300 * TL,
      due: 0,
      refundOf: order.id,
    });
    expect(back.original).toMatchObject({ id: order.id, date: "2026-12-22" });
    const after = place.detail(order.id);
    expect(after.order).toEqual(before.order);
    expect(after.payments).toEqual(before.payments);
    expect(after.refunds).toEqual([
      { id, name: "İade 1", date: "2026-12-23", total: -300 * TL },
    ]);
    expect(after.returnable[order.lines[0]?.id as string]).toBe(10_000);
    expect(place.state()).toMatchObject({
      cash: 340 * TL,
      byTender: [{ name: "Nakit", amount: -300 * TL }],
    });
    // A payment of a closed day is not put right any more, and one unit is left of the dish.
    expect(
      place.refusal("billing.payment.correct", {
        payment: before.payments[0]?.id,
        tender: place.tender("card"),
        reason: "Yanlış",
      })
    ).toBe("PERIOD_LOCKED");
    const again = (qty: number) =>
      place.refusal("billing.refund", {
        order: order.id,
        lines: [{ line: order.lines[0]?.id, qty }],
        tender: place.tender("cash"),
        reason: { reasonId: place.reason("refund") },
      });
    expect(again(20_000)).toBe("INVALID");
    expect(
      place.refusal("billing.refund", {
        order: id,
        lines: [{ line: order.lines[0]?.id }],
        tender: place.tender("cash"),
        reason: { reasonId: place.reason("refund") },
      })
    ).toBe("WRONG_STATUS");
    const slip = place.call<{ html: string }>("outputs.render", {
      output: "payment-slip",
      record: id,
    }).html;
    expect(slip).toContain("İade dökümü");
    expect(slip).toContain("22.12.2026");
    expect(slip).toContain("300,00");
  });

  it("takes what is still owed off first, and gives the rest in money", () => {
    const place = venue();
    const firm = place.customer("Yıldız İnşaat");
    const order = place.order(["Tabldot", 100 * TL, 10]);
    place.pay(
      order.id,
      [
        { tender: place.tender("cash"), amount: 600 * TL },
        { tender: place.tender("credit"), amount: 400 * TL },
      ],
      { contactId: firm.id }
    );
    const refund = (qty: number, kind: string) => ({
      order: order.id,
      lines: [{ line: order.lines[0]?.id, qty: qty * 10_000 }],
      tender: place.tender(kind),
      reason: { reasonId: place.reason("refund") },
    });
    place.call("billing.refund", refund(3, "credit"));
    expect(place.detail(order.id).owed).toBe(100 * TL);
    expect(place.state().cash).toBe(600 * TL);
    expect(place.refused("billing.refund", refund(2, "credit"))).toMatch(
      /100,00\sTL para olarak iade edilir/
    );
    place.call("billing.refund", refund(2, "cash"));
    expect(place.detail(order.id).owed).toBe(0);
    expect(place.state().cash).toBe(500 * TL);
  });

  it("gives nothing back for what was free", () => {
    const place = venue();
    const order = place.order(["Çay", 20 * TL], ["Kahve", 60 * TL]);
    place.call("orders.line.comp", {
      line: order.lines[0]?.id,
      reason: { reasonId: place.reason("comp") },
    });
    place.pay(order.id, [{ tender: place.tender("card"), amount: 60 * TL }]);
    expect(
      place.refusal("billing.refund", {
        order: order.id,
        lines: [{ line: order.lines[0]?.id }],
        tender: place.tender("card"),
        reason: { reasonId: place.reason("refund") },
      })
    ).toBe("INVALID");
  });
});

describe("The invoice", () => {
  it("is made from the paid order, posts no debt of its own, and comes back with a refund", () => {
    const place = venue();
    const firm = place.customer("Yıldız İnşaat", {
      tax_number: "1234567890",
      tax_office: "Kadıköy",
    });
    const order = place.order(["Köfte", 330 * TL, 3], ["Rakı", 500 * TL]);
    place.call("orders.discount", {
      order: order.id,
      lines: null,
      amount: 90 * TL,
      reason: { reasonId: place.reason("discount") },
    });
    expect(place.refusal("billing.invoice.draft", { order: order.id })).toBe(
      "WRONG_STATUS"
    );
    place.pay(
      order.id,
      [{ tender: place.tender("credit"), amount: 1_400 * TL }],
      { contactId: firm.id }
    );
    const draft = place.call<AnyRow>("billing.invoice.draft", {
      order: order.id,
    });
    expect(place.refusal("billing.invoice.draft", { order: order.id })).toBe(
      "CONFLICT"
    );
    const issued = place.call<{ id: string; number: string }>(
      "billing.invoice.issue",
      { invoice: draft.id, version: draft.version }
    );
    const document = () =>
      place.engine().services.documents.get(issued.id as never);
    expect(document()?.totals.payable).toBe(1_400 * TL);
    for (const line of document()?.lines ?? [])
      expect(
        (line.quantity * line.unitPrice) / 1_000_000 -
          (line.discountAmount ?? 0)
      ).toBe(line.lineTotal);
    expect(place.detail(order.id)).toMatchObject({
      owed: 1_400 * TL,
      invoice: { id: issued.id, isDraft: false },
    });
    expect(
      place.rows("billing.invoice", { filters: { "no-e-document": true } })
    ).toHaveLength(1);

    const { id: back } = place.call<{ id: string }>("billing.refund", {
      order: order.id,
      lines: [{ line: order.lines[0]?.id, qty: 10_000 }],
      tender: place.tender("cash"),
      reason: { reasonId: place.reason("refund") },
    });
    const returned = place.call<AnyRow>("billing.invoice.return", {
      order: back,
    });
    place.call("billing.invoice.issue", {
      invoice: returned.id,
      version: returned.version,
    });
    expect(
      place.engine().services.documents.get(returned.id as never)?.totals
        .payable
    ).toBe(0 - place.detail(back).order.total);
    expect(place.detail(back).invoice).toMatchObject({ isDraft: false });
    expect(
      place.call("billing.invoice.detail", { invoice: issued.id })
    ).toMatchObject({ order: { id: order.id } });
    expect(
      place.call<{ html: string }>("outputs.render", {
        output: "invoice",
        record: issued.id,
      }).html
    ).toContain("Yıldız İnşaat");
  });

  it("is cancelled alone and written again to the right customer; the debt stays with the order's", () => {
    const place = venue();
    const [wrong, right] = [place.customer("Deniz"), place.customer("Ece")];
    const order = place.order(["Köfte", 100 * TL, 2]);
    place.pay(
      order.id,
      [{ tender: place.tender("credit"), amount: 200 * TL }],
      { contactId: wrong.id }
    );
    const cut = (contact?: string): string => {
      const { id, version } = place.call<AnyRow>("billing.invoice.draft", {
        order: order.id,
        contact,
      });
      place.call("billing.invoice.issue", { invoice: id, version });
      return id as string;
    };
    const paper = (invoice: string): string =>
      place.call<{ html: string }>("outputs.render", {
        output: "invoice",
        record: invoice,
      }).html;
    const draft = place.call<AnyRow>("billing.invoice.draft", {
      order: order.id,
    });
    expect(
      place.refused("billing.invoice.cancel", { invoice: draft.id })
    ).toMatch(/taslağı silin/);
    place.call("billing.invoice:remove", {
      id: draft.id,
      version: draft.version,
    });

    const first = cut();
    const before = place.detail(order.id);
    place.call("billing.invoice.cancel", { invoice: first });
    expect(place.detail(order.id)).toEqual({ ...before, invoice: null });
    expect(place.refusal("billing.invoice.cancel", { invoice: first })).toBe(
      "CONFLICT"
    );
    expect(paper(first)).toContain("İPTAL");

    const second = cut(right.id as string);
    expect(
      place
        .rows("billing.invoice")
        .map(({ id, open_amount, party_name, status }) => ({
          id,
          open_amount,
          party_name,
          status,
        }))
    ).toEqual(
      expect.arrayContaining([
        {
          id: first,
          open_amount: null,
          party_name: "Deniz",
          status: "cancelled",
        },
        expect.objectContaining({
          id: second,
          open_amount: 200 * TL,
          party_name: "Ece",
        }),
      ])
    );
    // A cancelled one, one without its number, one with it and a draft: as each row says itself.
    const numbered = place.order(["Köfte", 100 * TL]);
    place.pay(numbered.id, [
      { tender: place.tender("cash"), amount: 100 * TL },
    ]);
    const paid = place.call<AnyRow>("billing.invoice.draft", {
      order: numbered.id,
      contact: right.id,
    });
    const listed = (filters: object = {}) =>
      place.rows("billing.invoice", { filters }).map(({ id }) => id);
    const lacking = (is: boolean) =>
      place
        .rows("billing.invoice")
        .filter(({ lacks_e_document: lacks }) => lacks === is)
        .map(({ id }) => id);
    const each = () => {
      for (const is of [true, false])
        expect(listed({ "no-e-document": is })).toEqual(lacking(is));
    };
    each();
    expect(lacking(true)).toEqual([second]);
    place.call("billing.invoice.issue", {
      invoice: paid.id,
      version: paid.version,
    });
    each();
    expect(lacking(true)).toHaveLength(2);
    place.call("billing.invoice.eDocument", {
      invoice: paid.id,
      number: "EAR2026000000001",
      uuid: "",
    });
    each();
    expect(lacking(true)).toEqual([second]);
    // The order and its debt are still the first customer's; the paper says nothing of a payment.
    expect(place.detail(order.id)).toMatchObject({
      owed: 200 * TL,
      order: { contactName: "Deniz" },
    });
    expect(
      place.call("billing.invoice.detail", { invoice: second })
    ).toMatchObject({ order: { contactId: wrong.id, contactName: "Deniz" } });
    expect(paper(first)).toContain("Kalan");
    expect(paper(second)).not.toContain("Kalan");
  });

  it("takes the customer it brought off the order when it is cancelled", () => {
    const place = venue();
    const [wrong, right] = [place.customer("Deniz"), place.customer("Ece")];
    const cash = place.tender("cash");
    const sell = (contactId?: string) => {
      const order = place.order(["Köfte", 100 * TL, 2]);
      place.pay(
        order.id,
        [{ tender: cash, amount: 200 * TL }],
        contactId === undefined ? {} : { contactId }
      );
      return order;
    };
    const draft = (order: string, contact?: unknown) =>
      place.call<AnyRow>("billing.invoice.draft", { order, contact });
    const cut = (order: string, contact?: unknown): string => {
      const { id, version } = draft(order, contact);
      place.call("billing.invoice.issue", { invoice: id, version });
      return id as string;
    };
    const refund = (order: ReturnType<typeof sell>) =>
      place.call<{ id: string }>("billing.refund", {
        order: order.id,
        lines: [{ line: order.lines[0]?.id, qty: 10_000 }],
        tender: cash,
        reason: { reasonId: place.reason("refund") },
      }).id;
    const nameOn = (order: string) => place.detail(order).order.contactName;

    // Cancelled, a refund written meanwhile with it; then to the right one.
    const order = sell();
    const before = place.detail(order.id);
    const first = cut(order.id, wrong.id);
    expect(nameOn(order.id)).toBe("Deniz");
    place.call("billing.invoice.cancel", { invoice: first });
    expect(place.detail(order.id)).toEqual(before);
    const second = cut(order.id, wrong.id);
    const back = refund(order);
    expect(nameOn(back)).toBe("Deniz");
    place.call("billing.invoice.cancel", { invoice: second });
    expect([nameOn(order.id), nameOn(back)]).toEqual([null, null]);
    cut(order.id, right.id);
    expect(nameOn(order.id)).toBe("Ece");

    // Who was on the order before stays, whoever the invoice was written to.
    const named = sell(right.id as string);
    place.call("billing.invoice.cancel", {
      invoice: cut(named.id, wrong.id),
    });
    expect(nameOn(named.id)).toBe("Ece");

    // So does who owes it by then.
    const owed = sell();
    const invoice = cut(owed.id, wrong.id);
    place.call("billing.payment.correct", {
      payment: place.detail(owed.id).payments[0]?.id,
      tender: place.tender("credit"),
      reason: "Veresiye yazılacaktı",
    });
    place.call("billing.invoice.cancel", { invoice });
    expect(place.detail(owed.id)).toMatchObject({
      owed: 200 * TL,
      order: { contactName: "Deniz" },
    });
  });

  it("is not cancelled under its return invoice; a refund older than it needs none", () => {
    const place = venue();
    const firm = place.customer("Deniz");
    const order = place.order(["Köfte", 100 * TL, 2]);
    place.pay(order.id, [{ tender: place.tender("cash"), amount: 200 * TL }], {
      contactId: firm.id,
    });
    const issue = (channel: string, of: string): string => {
      const { id, version } = place.call<AnyRow>(channel, { order: of });
      place.call("billing.invoice.issue", { invoice: id, version });
      return id as string;
    };
    const invoice = issue("billing.invoice.draft", order.id);
    const { id: back } = place.call<{ id: string }>("billing.refund", {
      order: order.id,
      lines: [{ line: order.lines[0]?.id, qty: 10_000 }],
      tender: place.tender("cash"),
      reason: { reasonId: place.reason("refund") },
    });
    expect(place.detail(back).original).toMatchObject({ hasInvoice: true });
    const returned = issue("billing.invoice.return", back);
    expect(place.refused("billing.invoice.cancel", { invoice })).toMatch(
      /iade faturası var/
    );
    place.call("billing.invoice.cancel", { invoice: returned });
    place.call("billing.invoice.cancel", { invoice });
    expect(place.detail(back).original).toMatchObject({ hasInvoice: false });
    // What is left of the order is invoiced, so the older refund has nothing to be written on.
    const again = issue("billing.invoice.draft", order.id);
    expect(
      place.rows("billing.invoice").find(({ id }) => id === again)
    ).toMatchObject({ payable: 100 * TL });
    expect(place.detail(back).original).toMatchObject({ hasInvoice: false });
  });
});

describe("The till", () => {
  it("takes what is written by hand and gives it back", () => {
    const place = venue();
    const cash = place.tender("cash");
    const entry = (
      kind: string,
      amount: number,
      more: Readonly<Record<string, unknown>> = {}
    ) => ({ kind, tender: cash, amount, description: "Bozuk para", ...more });
    place.call("treasury.entry", entry("cash_in", 500 * TL));
    place.call("treasury.entry", entry("expense", 80 * TL));
    expect(place.state().cash).toBe(420 * TL);
    expect(
      place.refusal("treasury.entry", entry("income", 1, { description: "" }))
    ).toBe("INVALID");
    expect(
      place.refusal(
        "treasury.entry",
        entry("expense", 1, { tender: place.tender("card") })
      )
    ).toBe("INVALID");
    expect(place.refusal("treasury.entry", entry("supplier", 1))).toBe(
      "INVALID"
    );
    const supplier = place.save("party.contact", {
      name: "Toptancı",
      kind: "supplier",
    });
    place.call(
      "treasury.entry",
      entry("supplier", 100 * TL, { contact: supplier.id })
    );
    const { rows } = place.call<{
      rows: { id: string; kindLabel: string; canReverse: boolean }[];
    }>("treasury.movements", {});
    expect(rows.map(({ kindLabel }) => kindLabel)).toEqual(
      expect.arrayContaining(["Kasaya para koyma"])
    );
    const own = rows.find(({ canReverse }) => canReverse);
    place.call("treasury.movement.reverse", {
      movement: own?.id,
      reason: "Yanlış",
    });
    expect(
      place.refusal("treasury.movement.reverse", {
        movement: rows.find(({ canReverse }) => !canReverse)?.id,
        reason: "Yanlış",
      })
    ).toBe("WRONG_STATUS");
    place.call("treasury.drawer.open", { reasonId: place.reason("drawer") });
    expect(
      place.read(
        "SELECT reason FROM restaurant_audit_event WHERE action = 'drawer_open'"
      )
    ).toHaveLength(1);
  });

  it("keeps the evening's money on the evening's day past midnight", () => {
    const place = venue({ at: "2026-12-22T23:30" });
    const order = place.order(["Rakı", 500 * TL]);
    place.at("2026-12-23T01:15");
    place.pay(order.id, [{ tender: place.tender("cash"), amount: 500 * TL }]);
    expect(place.read("SELECT date FROM treasury_movement")).toEqual([
      { date: "2026-12-22" },
    ]);
    expect(place.read("SELECT opening_date FROM treasury_session")).toEqual([
      { opening_date: "2026-12-22" },
    ]);
  });

  it("keeps each card's money on its own account, with its commission", () => {
    const place = venue();
    const card = place.save("treasury.tender", {
      name: "Banka B",
      kind: "card",
      commission: 189,
      opens_drawer: false,
    });
    const order = place.order(["Köfte", 300 * TL]);
    place.pay(order.id, [{ tender: card.id, amount: 300 * TL }]);
    const account = () =>
      place
        .engine()
        .services.treasury.listAccounts({ kind: "pos" })
        .find(({ ownerId }) => ownerId === card.id);
    expect(account()).toMatchObject({
      name: "Banka B",
      balance: 300 * TL,
      commissionPpm: 18_900,
    });
    const renamed = place.save(
      "treasury.tender",
      { name: "Banka C", kind: "card", commission: 0, opens_drawer: false },
      card
    );
    place.pay(place.order(["Çay", 20 * TL]).id, [
      { tender: renamed.id, amount: 20 * TL },
    ]);
    expect(account()).toMatchObject({ name: "Banka C", balance: 320 * TL });
    expect(
      place.refusal("treasury.tender:save", {
        id: renamed.id,
        version: renamed.version,
        name: "Banka C",
        kind: "cash",
      })
    ).toBe("INVALID");
    const cash = place
      .rows("treasury.tender")
      .find((row) => row["kind"] === "cash") as AnyRow;
    expect(place.refusal("treasury.tender:remove", cash)).toBe("CONFLICT");
  });
});

describe("The orders' list", () => {
  it("finds an order by its number, table and customer, by how it ended", () => {
    const place = venue();
    const table = place.table("Bahçe 3");
    const product = place.product("Köfte", 300 * TL).id;
    const { order } = place.call<OrderAnswer>("orders.line.add", {
      order: null,
      open: { kind: "table", tableId: table.id },
      line: { product },
    });
    place.pay(order.id, [{ tender: place.tender("cash"), amount: 300 * TL }]);
    const open = place.order(["Çay", 20 * TL]);
    const list = (query: Readonly<Record<string, unknown>> = {}) =>
      place.call<{ rows: { name: string; tenders: string }[]; total: number }>(
        "orders.list",
        query
      );
    expect(list({ today: true }).rows.map(({ name }) => name)).toEqual([
      "Sipariş 2",
      "Bahçe 3",
    ]);
    expect(list({ search: "bahçe" }).rows).toMatchObject([
      { name: "Bahçe 3", tenders: "Nakit" },
    ]);
    expect(list({ search: "2" }).total).toBe(1);
    expect(list({ status: "open" }).rows).toHaveLength(1);
    expect(list({ status: "refund" }).rows).toHaveLength(0);
    expect(list({ from: "2026-12-23" }).total).toBe(0);
    const firm = place.customer("Yıldız");
    place.call("orders.update", { order: open.id, contactId: firm.id });
    expect(
      place.call<{ total: number }>("party.orders", { contact: firm.id }).total
    ).toBe(1);
  });

  it("names the customer of a paid order when its invoice is prepared", () => {
    const place = venue();
    const [firm, other] = [place.customer("Deniz"), place.customer("Ece")];
    const order = place.order(["Köfte", 100 * TL]);
    place.pay(order.id, [{ tender: place.tender("cash"), amount: 100 * TL }]);
    expect(place.refused("billing.invoice.draft", { order: order.id })).toMatch(
      /önce müşteriyi seçin/
    );
    const draft = place.call<AnyRow>("billing.invoice.draft", {
      order: order.id,
      contact: firm?.id,
    });
    expect(place.detail(order.id).order.contactName).toBe("Deniz");
    // A draft thrown away does not change whose the order is.
    place.call("billing.invoice:remove", {
      id: draft.id,
      version: draft.version,
    });
    place.call("billing.invoice.draft", {
      order: order.id,
      contact: other?.id,
    });
    expect(place.detail(order.id).order.contactName).toBe("Deniz");
  });
});
