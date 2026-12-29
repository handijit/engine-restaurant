// A discount on the whole order: a share or an amount, worked out again as the order changes.
import type {
  OrderAnswer,
  OrderDetail,
  OrderOff,
  OrderRowView,
  OrderView,
} from "@handijitcom/engine-restaurant";
import { describe, expect, it } from "vitest";

import { KG, larder } from "../support/larder";
import type { AnyRow } from "../support/restaurant";
import { TL } from "../support/shop";

const house = () => {
  const place = larder({ kind: "restaurant" });
  const [kebap, ayran] = [
    place.product("Kebap", 300 * TL),
    place.product("Ayran", 33.33 * TL),
  ];
  const tables = [place.table("Masa 1"), place.table("Masa 2")];
  const get = (order: string) => place.call<OrderView>("orders.get", { order });
  const off = (order: string, value: OrderOff | null, more: object = {}) =>
    place.call<OrderAnswer>("orders.off", { order, off: value, ...more }).order;
  /** Kebap and three ayran: 399,99. */
  const open = (table = 0): OrderView => {
    const { id } = place.order({ product: kebap.id }, null, {
      kind: "table",
      tableId: tables[table]?.id,
    });
    return place.order({ product: ayran.id, qty: 3 * KG }, id);
  };
  const row = (order: string): OrderRowView =>
    place
      .call<{ rows: OrderRowView[] }>("orders.list", {})
      .rows.find(({ id }) => id === order) as OrderRowView;
  const pay = (order: string, amount: number, contact?: unknown) =>
    place.call<OrderAnswer>("billing.pay", {
      order,
      payments: [
        {
          tender: place.tender(contact === undefined ? "cash" : "credit"),
          amount,
        },
      ],
      ...(contact === undefined ? {} : { contactId: contact }),
    }).order;
  const events = () =>
    place.read(
      "SELECT amount, reason, note FROM restaurant_audit_event WHERE action = 'discount' ORDER BY rowid"
    );
  return { ...place, ayran, events, get, kebap, off, open, pay, row, tables };
};
/** The lines' own parts of it come to it, to the kuruş. */
const sums = ({ lines, offAmount, total }: OrderView): void => {
  expect(lines.reduce((sum, { orderOff }) => sum + orderOff, 0)).toBe(
    offAmount
  );
  expect(lines.reduce((sum, line) => sum + line.total, 0)).toBe(total);
};

describe("a discount on the whole order", () => {
  it("is a share worked out again with every change, or an amount", () => {
    const place = house();
    const { id } = place.open();
    const share = place.off(id, { rate: 1_000 });
    expect(share).toMatchObject({
      off: { rate: 1_000 },
      gross: 39_999,
      discount: 0,
      offAmount: 4_000,
      total: 35_999,
    });
    sums(share);
    // The same dish again is the same line; one more of it is one more to take off.
    const more = place.order({ product: place.kebap.id }, id);
    expect(more.lines).toHaveLength(2);
    expect(more).toMatchObject({ offAmount: 7_000, total: 62_999 });
    sums(more);
    expect(place.row(id)).toMatchObject({
      off: { rate: 1_000 },
      total: 62_999,
      received: 0,
      left: 62_999,
    });
    const amount = place.off(id, { amount: 50 * TL });
    expect(amount).toMatchObject({ off: { amount: 5_000 }, total: 64_999 });
    sums(amount);
    // The amount stays; what is taken back gives its part up to the rest.
    place.send(id);
    place.call("orders.line.void", {
      line: more.lines[0]?.id,
      reasonId: place.reason("void", "Yanlış girildi"),
    });
    expect(place.get(id)).toMatchObject({ offAmount: 5_000, total: 4_999 });
    expect(place.off(id, null)).toMatchObject({
      off: null,
      offAmount: 0,
      total: 9_999,
    });
    // Nothing was there to take away: nothing is written down.
    place.off(id, null);
    expect(place.events()).toEqual([
      { amount: 4_000, reason: "", note: "" },
      { amount: -2_000, reason: "", note: "" },
      { amount: -5_000, reason: "", note: "İskonto kaldırıldı" },
    ]);
  });

  it("adds to the lines' own, takes nothing off a gift and never more than there is", () => {
    const place = house();
    const { id, lines } = place.open();
    const [kebap, ayran] = lines.map((line) => line.id);
    place.call("orders.discount", {
      order: id,
      lines: [kebap],
      amount: 100 * TL,
      reason: { reasonId: place.reason("discount") },
    });
    const both = place.off(
      id,
      { rate: 5_000 },
      {
        reason: { reasonId: place.reason("discount"), note: "Açılış" },
      }
    );
    expect(both).toMatchObject({ discount: 10_000, offAmount: 15_000 });
    sums(both);
    expect(place.events().at(-1)).toMatchObject({
      amount: 15_000,
      note: "Açılış",
    });
    place.call("orders.line.comp", {
      line: ayran,
      reason: { reasonId: place.reason("comp") },
    });
    const gift = place.get(id);
    expect(gift).toMatchObject({
      offAmount: 10_000,
      comp: 9_999,
      total: 10_000,
    });
    sums(gift);
    for (const [off, message] of [
      [{ amount: 200 * TL + 1 }, "İskonto, siparişin tutarından büyük olamaz."],
      [{ rate: 10_001 }, undefined],
      [{ amount: 0 }, undefined],
    ] as const) {
      expect(place.refusal("orders.off", { order: id, off })).toBe("INVALID");
      if (message !== undefined)
        expect(place.refused("orders.off", { order: id, off })).toBe(message);
    }
    // The kebap cheaper than what is off it: nothing goes under zero.
    place.off(id, { amount: 200 * TL });
    place.call("orders.line.price", {
      line: kebap,
      unitPrice: 150 * TL,
      reasonId: place.reason("price_override"),
    });
    expect(place.get(id)).toMatchObject({
      discount: 10_000,
      offAmount: 5_000,
      total: 0,
    });
    expect(place.off(id, null)).toMatchObject({ offAmount: 0, total: 5_000 });
  });

  it("is not changed once the order is paid or cancelled, and says why", () => {
    const place = house();
    const { id } = place.open();
    place.off(id, { rate: 1_000 });
    place.pay(id, 200 * TL);
    // What was paid stays covered.
    expect(
      place.refused("orders.off", { order: id, off: { rate: 6_000 } })
    ).toMatch(/Alınan ödeme kalan tutardan fazla/);
    expect(place.row(id)).toMatchObject({ received: 20_000, left: 15_999 });
    expect(place.pay(id, 15_999).status).toBe("paid");
    expect(place.refused("orders.off", { order: id, off: null })).toMatch(
      /^Ödenmiş siparişin iskontosu değişmez/
    );
    const other = place.open();
    place.off(other.id, { rate: 2_000 });
    const before = place.get(other.id);
    place.call("orders.cancel", { order: other.id });
    expect(place.refused("orders.off", { order: other.id, off: null })).toBe(
      "İptal edilmiş siparişin iskontosu değişmez."
    );
    place.call("orders.cancel.reverse", { order: other.id });
    expect(place.get(other.id)).toMatchObject({
      off: before.off,
      offAmount: before.offAmount,
      total: before.total,
    });
  });

  it("goes with the lines that move and is not given twice", () => {
    const place = house();
    const from = place.open();
    place.off(from.id, { amount: 100 * TL });
    const kebap = place.get(from.id).lines[0];
    const there = place.call<OrderAnswer>("orders.move-lines", {
      order: from.id,
      lines: [{ line: kebap?.id }],
      toTable: place.tables[1]?.id,
    }).order;
    const here = place.get(from.id);
    expect(here.offAmount).toBe(10_000 - (kebap?.orderOff ?? 0));
    sums(here);
    expect(there.total + here.total).toBe(29_999);

    // Two tables with the same share are one with it.
    const next = house();
    const [a, b] = [next.open(), next.open(1)];
    next.off(a.id, { rate: 1_000 });
    next.off(b.id, { rate: 1_000 });
    next.call("orders.merge", { from: a.id, into: b.id });
    expect(next.get(b.id)).toMatchObject({
      discount: 0,
      offAmount: 8_000,
      total: 71_998,
    });
  });

  it("is on the bill and the invoice, the VAT after it, and goes back with a refund", () => {
    const place = house();
    const firm = place.customer("Yıldız İnşaat");
    const { id } = place.open();
    place.off(id, { rate: 1_000 });
    const { bill } = place.call<{ bill: string }>("billing.bill", {
      order: id,
    });
    const text = (output: string, record: string): string =>
      place
        .call<{ html: string }>("outputs.render", { output, record })
        .html.replaceAll("\u00a0", " ");
    expect(text("bill", bill)).toMatch(
      /Ara toplam.*399,99.*İskonto \(%10\).*-40,00.*359,99/su
    );
    place.pay(id, 35_999, firm.id);
    const invoiceOf = (channel: string, order: string) => {
      const draft = place.call<AnyRow>(channel, { order });
      place.call("billing.invoice.issue", {
        invoice: draft.id,
        version: draft.version,
      });
      return place.engine().services.documents.get(draft.id as never);
    };
    const invoice = invoiceOf("billing.invoice.draft", id);
    expect(invoice?.documentDiscountInput).toEqual({ rate: 1_000 });
    expect(invoice?.totals.payable).toBe(35_999);
    expect(text("invoice", invoice?.id as string)).toMatch(/İskonto \(%10\)/u);
    const { id: back } = place.call<{ id: string }>("billing.refund", {
      order: id,
      lines: [{ line: place.get(id).lines[1]?.id, qty: KG }],
      tender: place.tender("cash"),
      reason: { reasonId: place.reason("refund") },
    });
    const { order } = place.call<OrderDetail>("orders.detail", { order: back });
    expect(order).toMatchObject({ off: null, offAmount: -333, total: -3_000 });
    expect(text("payment-slip", back)).toMatch(/İskonto<.*-3,33.*30,00/su);
    expect(invoiceOf("billing.invoice.return", back)?.totals.payable).toBe(
      3_000
    );
  });

  it("is an amount on the invoice of what is left after a refund", () => {
    const place = house();
    const firm = place.customer("Yıldız İnşaat");
    const { id } = place.open();
    place.off(id, { amount: 40 * TL });
    place.pay(id, 35_999, firm.id);
    place.call("billing.refund", {
      order: id,
      lines: [{ line: place.get(id).lines[0]?.id }],
      tender: place.tender("cash"),
      reason: { reasonId: place.reason("refund") },
    });
    const draft = place.call<AnyRow>("billing.invoice.draft", { order: id });
    const invoice = place.engine().services.documents.get(draft.id as never);
    expect(invoice?.documentDiscountInput).toEqual({ amount: 999 });
    expect(invoice?.totals.payable).toBe(9_000);
  });

  it("leaves nothing to invoice when it is the whole", () => {
    const place = house();
    const firm = place.customer("Yıldız İnşaat");
    const { id } = place.open();
    expect(place.off(id, { rate: 10_000 }).total).toBe(0);
    place.call("billing.pay", { order: id, payments: [], contactId: firm.id });
    expect(place.refused("billing.invoice.draft", { order: id })).toBe(
      "Faturaya yazılacak ürün kalmamış."
    );
  });

  it("takes its share of what is asked for bringing it", () => {
    const place = house();
    const person = place.customer("Ayşe Yılmaz");
    const { id: address } = place.address(person.id as string, "MODA");
    place.zone("Merkez", ["Moda"], { fee: 40 * TL });
    const order = place.bring(person.id as string, { address });
    const off = place.off(order.id, { rate: 1_000 });
    expect(off.total).toBe(order.total - order.total / 10);
    expect(off.lines.at(-1)).toMatchObject({ isFee: true, orderOff: 400 });
  });
});
