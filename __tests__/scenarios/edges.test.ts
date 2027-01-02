// What the screens never ask for and the engine still answers in the user's words.
import {
  courseName,
  defineRestaurantProgram,
} from "@handijitcom/engine-restaurant";
import type {
  OrderAnswer,
  OrderDetail,
  OrderView,
  TenderChoice,
} from "@handijitcom/engine-restaurant";
import { describe, expect, it } from "vitest";

import { openVenue } from "../support/restaurant";
import type { AnyRow, Venue } from "../support/restaurant";

const ONE = 10_000;
const TL = 100;

const tenderOf = (venue: Venue, kind: string): string =>
  venue
    .call<readonly TenderChoice[]>("treasury.tenders")
    .find((each) => each.kind === kind)?.id ?? "";
const add = (
  venue: Venue,
  order: string | null,
  product: string,
  line: object = {},
  open: object = { kind: "counter" }
): OrderView =>
  venue.call<OrderAnswer>("orders.line.add", {
    order,
    open,
    line: { product, ...line },
  }).order;
const pay = (
  venue: Venue,
  order: OrderView,
  payment: object,
  more: object = {}
): OrderView =>
  venue.call<OrderAnswer>("billing.pay", {
    order: order.id,
    payments: [{ tender: tenderOf(venue, "cash"), ...payment }],
    ...more,
  }).order;
const detail = (venue: Venue, order: string): OrderDetail =>
  venue.call("orders.detail", { order });
const said = (venue: Venue, channel: string, input: unknown): string => {
  const { fields, message } = venue.answer<{
    message: string;
    fields?: readonly { message: string }[];
  }>(channel, input);
  return fields?.[0]?.message ?? message;
};
const firm = (venue: Venue): AnyRow =>
  venue.save("party.contact", {
    name: "Yıldız İnşaat",
    kind: "customer",
    phone: "0532 111 22 33",
    tax_number: "1234567890",
    tax_office: "Kadıköy",
    address: "Moda Cad. 1",
    district: "Kadıköy",
    city: "İstanbul",
  });

describe("a program's definition", () => {
  it("refuses an item of a module it lacks, and names no course it does not know", () => {
    expect(() =>
      defineRestaurantProgram({
        id: "deneme",
        name: "Deneme",
        glyph: "program-frame",
        kinds: [
          {
            value: "x",
            label: "X",
            without: ["floor", "reservations"],
            menu: ["today", "tables", "reports"],
          },
        ],
      })
    ).toThrow(/"tables" needs the module "floor"/);
    expect(courseName(9)).toBe("");
  });
});

describe("an order's edges", () => {
  it("adds the same dish with the same options to its line, and parts a menu whole", () => {
    const venue = openVenue();
    const extra = venue.save("catalog.option-group", {
      name: "Ekstra",
      min_select: 0,
      max_select: 1,
      options: [{ name: "Kaşar", effect: "add", price_delta: 1_500 }],
    });
    const toast = venue.product("Tost", 9_000, { option_groups: [extra.id] });
    const card = venue.call<{
      optionGroups: { options: { id: string }[] }[];
    }>("catalog.card", { product: toast.id });
    const options = [card.optionGroups[0]?.options[0]?.id];
    const first = add(venue, null, toast.id, { options });
    const again = add(venue, first.id, toast.id, { options });
    expect(again.lines.map(({ qty }) => qty)).toEqual([2 * ONE]);

    const cola = venue.product("Kola", 4_000);
    const menu = venue.save("catalog.menu", {
      name: "Menü",
      group: venue.group(),
      price: 12_000,
      choices: [{ part: "İçecek", product: cola.id }],
    });
    const order = add(venue, null, menu.id, { qty: 2 * ONE });
    // One of the two goes to a table's own order with its dish.
    const table = venue.table("Masa 1");
    venue.call("orders.move-lines", {
      order: order.id,
      lines: [{ line: order.lines[0]?.id, qty: ONE }],
      toTable: table.id,
    });
    const orders = venue.call<readonly OrderView[]>("orders.active");
    expect(
      venue.read(
        "SELECT qty FROM restaurant_order_line WHERE menu_line_id IS NOT NULL"
      )
    ).toEqual([{ qty: ONE }, { qty: ONE }]);
    expect(orders.length).toBeGreaterThan(0);
  });

  it("joins two orders' guests, and gives free what is left of a line partly voided", () => {
    const venue = openVenue();
    const [one, two] = [venue.table("Masa 1"), venue.table("Masa 2")];
    const water = venue.product("Su", 2_000);
    const at = (table: AnyRow) => ({ kind: "table", tableId: table.id });
    const a = add(venue, null, water.id, { qty: 3 * ONE }, at(one));
    const b = add(venue, null, water.id, {}, at(two));
    venue.call("orders.update", { order: b.id, guests: 2 });
    venue.call("orders.send", { order: a.id });
    const line = a.lines[0]?.id;
    venue.call("orders.line.void", {
      line,
      qty: ONE,
      reasonId: venue.reason("void"),
    });
    venue.call("orders.line.comp", {
      line,
      reason: { reasonId: venue.reason("comp") },
    });
    expect(venue.call("orders.get", { order: a.id })).toMatchObject({
      total: 0,
      comp: 4_000,
    });
    expect(
      said(venue, "orders.cancel", { order: a.id, reasonId: "yok" })
    ).toMatch(/neden/i);
    // Water is made nowhere: no place is told that the table changed.
    const { order, tickets } = venue.call<OrderAnswer>("orders.merge", {
      from: a.id,
      into: b.id,
    });
    expect(tickets).toEqual([]);
    expect(order.guests).toBe(2);
    const d = add(venue, null, water.id, {}, at(venue.table("Masa 4")));
    venue.call("orders.update", { order: d.id, guests: 1 });
    const e = add(venue, null, water.id, {}, at(venue.table("Masa 5")));
    expect(
      venue.call<OrderAnswer>("orders.merge", { from: d.id, into: e.id }).order
        .guests
    ).toBe(1);
    const c = add(venue, null, water.id, {}, at(venue.table("Masa 3")));
    venue.call("orders.update", { order: c.id, guests: 3 });
    expect(
      venue.call<OrderAnswer>("orders.merge", { from: c.id, into: b.id }).order
        .guests
    ).toBe(5);
  });

  it("holds more than one course and sends them in their order", () => {
    const venue = openVenue();
    const dish = venue.product("Çorba", 2_000).id;
    const order = add(venue, null, dish, { course: 3, held: true });
    expect(
      add(venue, order.id, dish, { course: 1, held: true }).heldCourses
    ).toEqual([1, 3]);
  });
});

describe("the money's edges", () => {
  it("refuses what cannot be paid, reversed, refunded or shared", () => {
    const venue = openVenue();
    const soup = venue.product("Çorba", 100 * TL).id;
    const order = add(venue, null, soup, { qty: 2 * ONE });
    const credit = tenderOf(venue, "credit");
    const ask = (payment: object, more: object = {}) => ({
      order: order.id,
      payments: [{ tender: tenderOf(venue, "cash"), ...payment }],
      ...more,
    });
    expect(
      said(
        venue,
        "billing.pay",
        ask({ tender: credit, amount: 200 * TL }, { contactId: "yok" })
      )
    ).toBe("Müşteri bulunamadı.");
    const contact = firm(venue);
    expect(
      said(
        venue,
        "billing.pay",
        ask(
          { tender: credit, amount: 100 * TL, tip: 100 },
          {
            contactId: contact.id,
          }
        )
      )
    ).toMatch(/Bahşiş veresiye yazılmaz/);
    expect(
      said(
        venue,
        "billing.pay",
        ask(
          { tender: credit, amount: 200 * TL },
          { contactId: contact.id, dueOn: "2026-12-01" }
        )
      )
    ).toMatch(/bugünden önce/);
    // A way left at zero is no payment.
    venue.call("billing.pay", {
      order: order.id,
      payments: [
        { tender: tenderOf(venue, "card"), amount: 0 },
        { tender: tenderOf(venue, "cash"), amount: 200 * TL, tip: 500 },
      ],
    });
    const [payment, ...others] = detail(venue, order.id).payments;
    expect(others).toEqual([]);
    expect(
      said(venue, "billing.payment.reverse", { payment: "yok", reason: "x" })
    ).toBe("Ödeme bulunamadı.");
    expect(
      said(venue, "billing.payment.reverse", {
        payment: payment?.id,
        reason: "x",
      })
    ).toMatch(/Sipariş kapanmış/);
    expect(
      said(venue, "billing.payment.correct", {
        payment: payment?.id,
        tender: payment?.tenderId,
        reason: "x",
      })
    ).toMatch(/zaten bu türle/);
    const line = order.lines[0]?.id;
    expect(
      said(venue, "billing.refund", {
        order: order.id,
        lines: [{ line, qty: ONE }],
        tender: credit,
        reason: { reasonId: venue.reason("refund") },
      })
    ).toMatch(/para olarak iade edilir/);

    const free = add(venue, null, soup);
    venue.call("orders.discount", {
      order: free.id,
      lines: null,
      percent: 10_000,
      reason: { reasonId: venue.reason("discount") },
    });
    venue.call("billing.pay", { order: free.id, payments: [] });
    expect(
      said(venue, "billing.refund", {
        order: free.id,
        lines: [{ line: free.lines[0]?.id }],
        tender: tenderOf(venue, "cash"),
        reason: { reasonId: venue.reason("refund") },
      })
    ).toMatch(/iade edilecek tutarı yok/);
  });

  it("shares tips only among the staff, each once, and takes a share back once", () => {
    const venue = openVenue();
    const staff = [
      venue.save("staff.employee", { name: "Ali Kaya", duty: "waiter" }),
      venue.save("staff.employee", { name: "Can Demir", duty: "waiter" }),
    ].map(({ id }) => ({ staff: id }));
    pay(venue, add(venue, null, venue.product("Çay", 1_000).id), {
      amount: 1_000,
      tip: 1,
    });
    const share = (people: readonly object[], rule = "equal") => ({
      rule,
      amount: 1,
      people,
    });
    const channel = "staff.tips.distribute";
    expect(said(venue, channel, share([{ staff: "yok" }], "hours"))).toBe(
      "Çalışan bulunamadı."
    );
    expect(said(venue, channel, share([...staff, ...staff]))).toMatch(
      /iki kez/
    );
    // One kuruş between two: only one of them is paid.
    const { shares } = venue.call<{ shares: readonly unknown[] }>(
      channel,
      share(staff)
    );
    expect(shares).toHaveLength(1);
    expect(
      said(venue, "staff.tips.takeBack", { share: "yok", reason: "x" })
    ).toBe("Bahşiş ödemesi bulunamadı.");
    const [given] = venue.read<{ id: string }>(
      "SELECT id FROM restaurant_tip_share"
    );
    venue.call("staff.tips.takeBack", { share: given?.id, reason: "x" });
    expect(
      said(venue, "staff.tips.takeBack", { share: given?.id, reason: "x" })
    ).toMatch(/zaten geri alınmış/);
  });

  it("keeps a day's payments and shares once the day is closed", () => {
    const venue = openVenue();
    const { id: staff } = venue.save("staff.employee", {
      name: "Ali Kaya",
      duty: "waiter",
    });
    const order = add(venue, null, venue.product("Çay", 1_000).id);
    pay(venue, order, { amount: 1_000, tip: 500 });
    venue.call("staff.tips.distribute", {
      rule: "equal",
      amount: 500,
      people: [{ staff }],
    });
    const [share] = venue.read<{ id: string }>(
      "SELECT id FROM restaurant_tip_share"
    );
    // As the day's end will close it.
    venue
      .engine()
      .data.db.prepare(
        "UPDATE restaurant_business_day SET status = 'closed', closed_at = '2026-12-22T21:00:00.000Z'"
      )
      .run();
    venue.at("2026-12-23T12:00");
    add(venue, null, venue.product("Su", 500).id);
    expect(
      said(venue, "staff.tips.takeBack", { share: share?.id, reason: "x" })
    ).toMatch(/gününün sonu alındı/);
  });

  it("writes the till's movements by hand only where they belong", () => {
    const venue = openVenue();
    expect(venue.call("treasury.state")).toMatchObject({
      openedAt: null,
      cash: 0,
      byTender: [],
    });
    expect(venue.call("staff.tips.state")).toMatchObject({ shares: [] });
    const [cash, transfer] = ["cash", "transfer"].map((kind) =>
      tenderOf(venue, kind)
    );
    const entry = { amount: 1_000, description: "Manav" };
    expect(
      said(venue, "treasury.entry", { kind: "expense", tender: cash, ...entry })
    ).toMatch(/10,00 TL çıkıyor; eksiye düşer\. Yine de kaydedilsin mi\?/);
    venue.call("treasury.entry", { kind: "cash_in", tender: cash, ...entry });
    venue.call("treasury.entry", {
      kind: "income",
      tender: transfer,
      ...entry,
    });
    venue.call("treasury.entry", { kind: "expense", tender: cash, ...entry });
    const supplier = venue.save("party.contact", {
      name: "Manav",
      kind: "supplier",
    });
    for (const description of ["", "Elma"])
      venue.call("treasury.entry", {
        kind: "supplier",
        tender: transfer,
        amount: 500,
        contact: supplier.id,
        description,
      });
    expect(
      venue.call<{ total: number }>("treasury.movements", {
        from: "2026-12-22",
        to: "2026-12-22",
        search: "Elma",
      }).total
    ).toBe(1);
    expect(
      said(venue, "party.contact:remove", {
        id: supplier.id,
        version: venue.rows("party.contact")[0]?.version,
      })
    ).toMatch(/borç hareketi var/);
    const tenders = venue.rows("treasury.tender");
    const drop = (kind: string) => {
      const row = tenders.find((each) => each["kind"] === kind);
      return { id: row?.id, version: row?.version };
    };
    expect(said(venue, "treasury.tender:remove", drop("cash"))).toMatch(
      /Nakit ödeme türü silinmez/
    );
    venue.call("treasury.tender:remove", drop("meal_card"));
  });

  it("answers a customer's account, its statement and the cards that look alike", () => {
    const venue = openVenue();
    const contact = firm(venue);
    const order = add(venue, null, venue.product("Köfte", 300 * TL).id);
    pay(
      venue,
      order,
      { tender: tenderOf(venue, "credit"), amount: 300 * TL },
      { contactId: contact.id, dueOn: "2026-12-23" }
    );
    const [debt] = venue.call<{ debts: { movement: string }[] }>(
      "party.account.state",
      { contact: contact.id }
    ).debts;
    expect(
      said(venue, "party.account.due", {
        movement: debt?.movement,
        dueOn: "2026-12-01",
      })
    ).toMatch(/bugünden önce/);
    venue.call("party.account.due", { movement: debt?.movement, dueOn: null });
    const range = { from: "2026-12-01", to: "2026-12-31" };
    for (const asked of [{}, range])
      expect(
        venue.call<{ rows: readonly unknown[] }>("party.account.statement", {
          contact: contact.id,
          ...asked,
        }).rows
      ).toHaveLength(1);
    for (const params of [undefined, range])
      expect(
        venue.call<{ html: string }>("outputs.render", {
          output: "account-statement",
          record: contact.id,
          layout: "A4",
          ...(params === undefined ? {} : { params }),
        }).html
      ).toMatch(/hd-title[^>]*>Hesap dökümü|Hesap dökümü<\//u);
    expect(
      venue.answer<{ ok: boolean }>("outputs.excel", {
        output: "account-statement",
        record: contact.id,
        params: range,
      }).ok
    ).toBe(true);
    for (const output of ["account-statement", "bill"])
      expect(
        venue.answer<{ ok: boolean }>("outputs.render", {
          output,
          record: "yok",
        }).ok
      ).toBe(false);

    const twin = venue.save("party.contact", {
      name: "Yıldız İnşaat",
      kind: "customer",
    });
    const alike = (asked: object) =>
      venue
        .call<readonly { id: string }[]>("party.duplicates.find", asked)
        .map(({ id }) => id);
    expect(alike({ name: "Yıldız İnşaat", exclude: contact.id })).toEqual([
      twin.id,
    ]);
    expect(
      alike({ phone: "0532 111 22 33", taxNumber: "1234567890" })
    ).toContain(contact.id);
    const dish = venue.product("Lahmacun", 100 * TL).id;
    const eaten = add(venue, null, dish);
    venue.call("orders.update", { order: eaten.id, contactId: twin.id });
    pay(venue, eaten, {
      tender: tenderOf(venue, "credit"),
      amount: 100 * TL,
    });
    const person = () =>
      venue.rows("party.contact").find(({ id }) => id === twin.id);
    expect(person()).toMatchObject({ last_order: "2026-12-22" });
    const preview = () =>
      venue.call("party.duplicates.preview", {
        keep: contact.id,
        merge: twin.id,
      });
    expect(preview()).toMatchObject({
      name: "Yıldız İnşaat",
      moves: [
        { label: "Sipariş", count: 1 },
        { label: "Borç hareketi", count: 1 },
      ],
      balance: 100 * TL,
      after: 400 * TL,
    });
    const merge = (keep: string, merged: string) => ({
      keep,
      merge: merged,
      version: twin.version,
    });
    expect(said(venue, "party.duplicates.merge", merge(twin.id, twin.id))).toBe(
      "İki ayrı kayıt seçin."
    );
    expect(said(venue, "party.duplicates.merge", merge(twin.id, "yok"))).toBe(
      "Müşteri bulunamadı."
    );
    const { version } = preview() as { version: number };
    venue.call("party.duplicates.merge", {
      ...merge(contact.id, twin.id),
      version,
    });
    expect(person()).toBeUndefined();
    expect(venue.call("party.contact:get", contact.id)).toMatchObject({
      balance: 400 * TL,
      last_order: "2026-12-22",
    });
    // It has a way back of its own, not the undo.
    expect(venue.call("core.undo.peek")).toBeNull();
  });
});

describe("the invoices' edges", () => {
  it("invoices what is left, asks for what is missing and files the e-document", () => {
    const venue = openVenue();
    const contact = firm(venue);
    const gift = venue.product("Çay", 10 * TL).id;
    const order = add(venue, null, venue.product("Köfte", 300 * TL).id, {
      qty: 2 * ONE,
    });
    const both = add(venue, order.id, gift);
    venue.call("orders.line.comp", {
      line: both.lines[1]?.id,
      reason: { reasonId: venue.reason("comp") },
    });
    const refund = (id: string, line: string | undefined, qty?: number) =>
      venue.call<{ id: string }>("billing.refund", {
        order: id,
        lines: [{ line, ...(qty === undefined ? {} : { qty }) }],
        tender: tenderOf(venue, "cash"),
        reason: { reasonId: venue.reason("refund") },
      }).id;
    pay(venue, order, { amount: 600 * TL });
    const line = order.lines[0]?.id;
    const early = refund(order.id, line, ONE);
    expect(said(venue, "billing.invoice.return", { order: order.id })).toMatch(
      /Önce iade yapın/
    );
    expect(said(venue, "billing.invoice.return", { order: early })).toMatch(
      /kesilmiş faturası yok/
    );
    const draft = venue.call<AnyRow>("billing.invoice.draft", {
      order: order.id,
      contact: contact.id,
    });
    const { number } = venue.call<{ number: string }>("billing.invoice.issue", {
      invoice: draft.id,
      version: draft.version,
    });
    expect(number).not.toBe("");
    // It posts no debt, and still has its line on the customer's account.
    expect(
      venue.call("party.account.statement", { contact: contact.id })
    ).toMatchObject({ rows: [{ document: "invoice" }] });
    expect(venue.rows("billing.invoice")[0]).toMatchObject({
      payable: 300 * TL,
    });
    expect(said(venue, "billing.invoice.return", { order: early })).toMatch(
      /faturadan önce yapılmış/
    );
    expect(said(venue, "billing.invoice.detail", { invoice: "yok" })).toBe(
      "Fatura bulunamadı."
    );
    const asked = { invoice: draft.id };
    expect(venue.call("billing.invoice.detail", asked)).toMatchObject({
      order: { no: 1 },
    });
    expect(venue.call("billing.invoice.eInvoice.check", asked)).toBeTruthy();
    expect(venue.call("billing.invoice.eArchive.portal", asked)).toBeTruthy();
    venue.answer("billing.invoice.eInvoice", asked);
    venue.call("billing.invoice.eDocument", {
      ...asked,
      number: "GIB2026000000001",
      uuid: "3f2504e0-4f89-41d3-9a0c-0305e82c3301",
    });
    expect(
      venue.rows("billing.invoice", { filters: { "no-e-document": true } })
    ).toEqual([]);
    venue.call("billing.invoice.eDocument", { ...asked, number: "", uuid: "" });
    expect(
      venue.rows("billing.invoice", { filters: { "no-e-document": true } })
    ).toHaveLength(1);

    venue.at("2026-12-22T13:00");
    const late = refund(order.id, line);
    venue.call("billing.invoice.return", { order: late });
    expect(said(venue, "billing.invoice.return", { order: late })).toMatch(
      /zaten var/
    );
    expect(said(venue, "billing.invoice.draft", { order: late })).toMatch(
      /ödemesi alınmış/
    );
  });

  it("has nothing to invoice once all came back, and no draft older than a refund", () => {
    const venue = openVenue();
    const contact = firm(venue);
    const make = (): OrderView => {
      const order = add(venue, null, venue.product("Pide", 100 * TL).id);
      pay(venue, order, { amount: 100 * TL });
      return order;
    };
    const back = (order: OrderView): void => {
      venue.call("billing.refund", {
        order: order.id,
        lines: [{ line: order.lines[0]?.id }],
        tender: tenderOf(venue, "cash"),
        reason: { reasonId: venue.reason("refund") },
      });
    };
    const first = make();
    back(first);
    expect(
      said(venue, "billing.invoice.draft", {
        order: first.id,
        contact: contact.id,
      })
    ).toMatch(/ürün kalmamış/);
    const second = venue.call<OrderAnswer>("orders.line.add", {
      order: null,
      open: { kind: "counter" },
      line: { product: venue.product("Lahmacun", 50 * TL).id },
    }).order;
    pay(venue, second, { amount: 50 * TL });
    const draft = venue.call<AnyRow>("billing.invoice.draft", {
      order: second.id,
      contact: contact.id,
    });
    venue.at("2026-12-22T13:00");
    back(second);
    expect(
      said(venue, "billing.invoice.issue", {
        invoice: draft.id,
        version: draft.version,
      })
    ).toMatch(/Taslaktan sonra iade/);
  });
});

describe("what a day brings beside the usual", () => {
  const share = (venue: Venue, order: string, payment: object, more = {}) =>
    venue.call<OrderAnswer>("billing.pay", {
      order,
      payments: [payment],
      ...more,
    }).order;

  it("takes a debt back from an open order, and keeps a tip that was given out", () => {
    const venue = openVenue();
    const contact = firm(venue);
    const { id: staff } = venue.save("staff.employee", {
      name: "Ali Kaya",
      duty: "waiter",
      phone: "0532 111 22 33",
    });
    const { id } = add(venue, null, venue.product("Köfte", 300 * TL).id);
    share(
      venue,
      id,
      { tender: tenderOf(venue, "credit"), amount: 100 * TL },
      { contactId: contact.id }
    );
    share(venue, id, {
      tender: tenderOf(venue, "cash"),
      amount: 100 * TL,
      tip: 20 * TL,
    });
    const [debt, cash] = detail(venue, id).payments;
    venue.call("billing.payment.reverse", { payment: debt?.id, reason: "x" });
    expect(
      venue.call("party.account.state", { contact: contact.id })
    ).toMatchObject({ balance: 0, debts: [] });
    venue.call("staff.tips.distribute", {
      rule: "equal",
      amount: 20 * TL,
      people: [{ staff }],
    });
    expect(
      said(venue, "billing.payment.reverse", { payment: cash?.id, reason: "x" })
    ).toMatch(/bahşişi dağıtılmış/);
    // Who works here is nobody's customer, though the phone is the same.
    const alike = venue.call<readonly { id: string }[]>(
      "party.duplicates.find",
      { phone: "0532 111 22 33" }
    );
    expect(alike.map((each) => each.id)).toEqual([contact.id]);
  });

  it("gives a dish back off the first debt of two, and lists it as a refund", () => {
    const venue = openVenue();
    const contact = firm(venue);
    const other = venue.save("party.contact", {
      name: "Ece",
      kind: "customer",
    });
    const dish = venue.product("Çorba", 100 * TL).id;
    const order = add(venue, null, dish, { qty: 3 * ONE });
    const credit = tenderOf(venue, "credit");
    for (const [contactId, amount] of [
      [contact.id, 200 * TL],
      [other.id, 100 * TL],
    ] as const)
      share(venue, order.id, { tender: credit, amount }, { contactId });
    venue.call("billing.refund", {
      order: order.id,
      lines: [{ line: order.lines[0]?.id, qty: ONE }],
      tender: tenderOf(venue, "cash"),
      reason: { reasonId: venue.reason("refund") },
    });
    expect(detail(venue, order.id).owed).toBe(200 * TL);
    expect(
      venue.call<{ rows: readonly object[] }>("orders.list", {
        status: "refund",
      }).rows
    ).toMatchObject([{ name: "İade 2", total: -100 * TL }]);
    expect(
      venue
        .call<{ rows: readonly { phone: string | null }[] }>(
          "party.debtors",
          {}
        )
        .rows.map(({ phone }) => phone)
    ).toContain(null);
  });

  it("collects by every way, takes one back a day later with its own receipt, and says what is late", () => {
    const venue = openVenue();
    const contact = venue.save("party.contact", {
      name: "Ece",
      kind: "customer",
      opening_balance: 50 * TL,
    });
    const order = add(venue, null, venue.product("Köfte", 300 * TL).id, {
      course: 2,
      held: true,
    });
    expect(
      share(
        venue,
        order.id,
        { tender: tenderOf(venue, "credit"), amount: 300 * TL },
        { contactId: contact.id, dueOn: "2026-12-22" }
      ).lines[0]?.status
    ).toBe("served");
    const collected = ["transfer", "card", "cash"].map(
      (kind) =>
        venue.call<{ id: string }>("billing.collect", {
          contact: contact.id,
          amount: 10 * TL,
          tender: tenderOf(venue, kind),
        }).id
    );
    venue.call("treasury.entry", {
      kind: "expense",
      tender: tenderOf(venue, "cash"),
      amount: 100,
      description: "Manav",
    });
    const expense = venue
      .call<{ rows: readonly { id: string; kindLabel: string }[] }>(
        "treasury.movements",
        {}
      )
      .rows.find(({ kindLabel }) => kindLabel === "Gider");
    expect(
      said(venue, "billing.collect.reverse", {
        movement: expense?.id,
        reason: "x",
      })
    ).toMatch(/tahsilat değil/);
    const { treasury } = venue.engine().services;
    const [till] = treasury.listAccounts({ kind: "cash" });
    const session =
      till === undefined ? null : treasury.currentSession(till.id);
    if (session === null) throw new Error("the till was never opened");
    treasury.closeSession({
      sessionId: session.id,
      date: session.openingDate,
      counted: treasury.sessionSummary(session.id).expected,
    });
    venue.at("2026-12-24T12:00");
    expect(
      venue.call<{ overdue: number; debts: readonly { label: string }[] }>(
        "party.account.state",
        { contact: contact.id }
      )
    ).toMatchObject({ overdue: 300 * TL });
    expect(
      venue
        .call<{ debts: readonly { label: string }[] }>("party.account.state", {
          contact: contact.id,
        })
        .debts.map(({ label }) => label)
    ).not.toContain("");
    venue.call("treasury.entry", {
      kind: "cash_in",
      tender: tenderOf(venue, "cash"),
      amount: 100,
      description: "Bozukluk",
    });
    for (const movement of collected)
      venue.call("billing.collect.reverse", {
        movement,
        reason: "Yanlış kişi",
      });
    expect(
      venue.call("party.account.state", { contact: contact.id })
    ).toMatchObject({ balance: 350 * TL });
  });

  it("prints a bill with what was chosen of a dish and a menu, and none of an empty order", () => {
    const venue = openVenue();
    const [kitchen] = venue.rows("kitchen.station");
    const without = venue.save("catalog.option-group", {
      name: "Çıkar",
      min_select: 0,
      max_select: 1,
      options: [{ name: "Soğansız", effect: "remove" }],
    });
    const kebap = venue.product("Kebap", 200 * TL, {
      option_groups: [without.id],
      station: kitchen?.id,
    });
    const card = venue.call<{ optionGroups: { options: { id: string }[] }[] }>(
      "catalog.card",
      { product: kebap.id }
    );
    const first = add(venue, null, kebap.id, {
      options: [card.optionGroups[0]?.options[0]?.id],
    });
    const menu = venue.save("catalog.menu", {
      name: "Menü",
      group: venue.group(),
      price: 250 * TL,
      choices: [{ part: "Yemek", product: kebap.id }],
    });
    add(venue, first.id, menu.id);
    venue.call("orders.send", { order: first.id });
    const { bill } = venue.call<{ bill: string }>("billing.bill", {
      order: first.id,
    });
    const { html } = venue.call<{ html: string }>("outputs.render", {
      output: "bill",
      record: bill,
      layout: "receipt-80",
    });
    expect(html).toContain("Soğansız");
    expect(html).toMatch(/mali (belge|değeri)/i);

    const water = add(venue, null, venue.product("Su", 500).id);
    venue.call("orders.send", { order: water.id });
    venue.call("orders.line.void", {
      line: water.lines[0]?.id,
      reasonId: venue.reason("void"),
    });
    expect(said(venue, "billing.bill", { order: water.id })).toBe(
      "Önce ürün ekleyin."
    );
  });

  it("knows a dish and a person again when a list is imported", () => {
    const venue = openVenue();
    const soup = venue.product("Çorba", 8_000);
    const ali = venue.save("staff.employee", {
      name: "Ali Kaya",
      duty: "waiter",
      phone: "0532 111 22 33",
    });
    const load = (
      record: string,
      rows: readonly (readonly string[])[],
      mapping: object
    ) =>
      venue.answer<{ ok: boolean }>(record, {
        fileName: "liste.xlsx",
        rows,
        mapping,
      });
    expect(
      load(
        "catalog.product:import-commit",
        [
          ["Çorba", "Yemekler", "95,00"],
          ["Pilav", "Yemekler", "60,00"],
        ],
        { name: 0, group: 1, price: 2 }
      ).ok
    ).toBe(true);
    expect(
      venue.rows("catalog.product").filter(({ id }) => id === soup.id)
    ).toHaveLength(1);
    expect(
      JSON.stringify(
        load(
          "staff.employee:import-preview",
          [
            ["Ali Kaya", "0532 111 22 33"],
            ["Can Demir", "0533 111 22 33"],
          ],
          { name: 0, phone: 1 }
        )
      )
    ).toContain(ali.id);
    expect(
      venue.rows("catalog.product", { filters: { "sold-out": false } })
    ).toHaveLength(2);
    expect(
      venue.rows("catalog.product", { filters: { group: [venue.group()] } })
    ).toHaveLength(2);
    const { batchId } = venue.answer<{ batchId: number }>(
      "catalog.product:import-commit",
      {
        fileName: "liste.xlsx",
        rows: [["Künefe", "Yemekler", "120,00"]],
        mapping: { name: 0, group: 1, price: 2 },
      }
    );
    expect(venue.rows("catalog.product")).toHaveLength(3);
    venue.answer("catalog.product:import-undo", batchId);
    expect(venue.rows("catalog.product")).toHaveLength(2);
    const [station] = venue.rows("kitchen.station");
    expect(
      venue.rows("catalog.product", { filters: { station: [station?.id] } })
    ).toEqual([]);
  });

  it("renames a table where it stands and removes an empty one", () => {
    const venue = openVenue();
    const table = venue.table("Masa 1");
    const renamed = venue.save<AnyRow>(
      "floor.table",
      { name: "Masa 9", capacity: 2, hall: table["hall"] },
      table
    );
    expect(renamed).toMatchObject({ name: "Masa 9" });
    venue.call("floor.table:remove", {
      id: renamed.id,
      version: renamed.version,
    });
    expect(venue.rows("floor.table")).toEqual([]);
  });
});
