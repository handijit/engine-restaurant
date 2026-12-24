// What is ordered from the suppliers: from the list of what ran low to the last box that came.
import type {
  GoodsDetail,
  PurchaseOrderDetail,
  PurchaseOrderRow,
  ToBuy,
} from "@handijitcom/engine-restaurant";
import { describe, expect, it } from "vitest";

import { KG, larder } from "../support/larder";
import type { Larder } from "../support/larder";
import { TL } from "../support/shop";

const LIRA4 = 10_000;

const market = () => {
  const place = larder();
  const butcher = place.save("party.contact", {
    kind: "supplier",
    name: "Kasap Rıza",
  });
  const grocer = place.save("party.contact", {
    kind: "supplier",
    name: "Hal Toptan",
  });
  const meat = place.material("Kıyma", {
    critical: 5 * KG,
    purchase_price: 500 * LIRA4,
    vat_rate: 100,
  });
  const cola = place.material("Kutu kola", {
    unit: "adet",
    critical: 30 * KG,
    purchase_price: 20 * LIRA4,
    vat_rate: 1_000,
    packs: [{ name: "Koli", factor: 24 * KG }],
  });
  return { place, butcher, grocer, meat, cola };
};
const of = (place: Larder, order: string) =>
  place.call<PurchaseOrderDetail>("inventory.order.detail", { order });
const toBuy = (place: Larder) =>
  place
    .call<ToBuy[]>("inventory.toBuy")
    .map(({ name, ordered, suggested }) => [
      name,
      ordered / KG,
      suggested / KG,
    ]);
const give = (place: Larder, order: string) =>
  place.call<PurchaseOrderDetail>("inventory.order.give", {
    order,
    version: of(place, order).version,
  });
const goodsOf = (place: Larder, goods: string) =>
  place.call<GoodsDetail>("inventory.goods.detail", { goods });

const paper = (place: Larder, record: string) =>
  place.call<{ title: string; html: string }>("outputs.render", {
    output: "purchase-order",
    record,
  });

describe("an order to a supplier", () => {
  it("is drafted from what ran low, one for each supplier, and is asked for once", () => {
    const { butcher, cola, grocer, meat, place } = market();
    expect(toBuy(place)).toEqual([
      ["Kıyma", 0, 5],
      ["Kutu kola", 0, 30],
    ]);
    const { orders } = place.call<{ orders: string[] }>(
      "inventory.order.fromList",
      {
        rows: [
          { material: meat.id, supplier: butcher.id, qty: 5 * KG },
          { material: cola.id, supplier: grocer.id, qty: 30 * KG },
        ],
      }
    );
    const [first, second] = orders.map((order) => of(place, order));
    expect(first).toMatchObject({
      supplier: "Kasap Rıza",
      status: "draft",
      number: null,
      total: 2_525 * TL,
      lines: [{ name: "Kıyma", unit: "kg", pack: null, qty: 5 * KG }],
    });
    // Two boxes for the thirty that are missing.
    expect(second?.lines).toMatchObject([
      { unit: "Koli", pack: "Koli", qty: 2 * KG, unitPrice: 480 * LIRA4 },
    ]);
    expect(toBuy(place)).toEqual([
      ["Kıyma", 5, 0],
      ["Kutu kola", 48, 0],
    ]);
    place.call("inventory.order.remove", {
      order: first?.id,
      version: first?.version,
    });
    expect(toBuy(place)[0]).toEqual(["Kıyma", 0, 5]);
    // The paper has what is on its way in a column of its own, and says it is taken off.
    const { html } = place.call<{ html: string }>("outputs.render", {
      output: "to-buy",
      record: "2026-12-23",
    });
    for (const said of [
      "Siparişte",
      "siparişte olan düşülür",
      '<td class="num">–</td>',
    ])
      expect(html).toContain(said);
    // The other one's supplier stays while the order does.
    const card = place
      .rows("party.contact")
      .find((row) => row.id === grocer.id);
    expect(
      place.refused("party.contact:remove", {
        id: grocer.id,
        version: card?.version,
      })
    ).toContain("tedarikçi siparişi");
    expect(
      place.refused("outputs.render", {
        output: "purchase-order",
        record: second?.id,
      })
    ).toContain("önce “Sipariş ver”");
    expect(
      place.call<{ rows: PurchaseOrderRow[]; total: number }>(
        "inventory.orders",
        { search: "hal" }
      )
    ).toMatchObject({ total: 1, rows: [{ supplier: "Hal Toptan" }] });
  });

  it("is received in parts, more or dearer than asked, and closes by itself", () => {
    const { cola, grocer, meat, place } = market();
    const line = (material: { id: unknown }, qty: number, pack?: string) => ({
      material: material.id,
      qty: qty * KG,
      unitPrice: 480 * LIRA4,
      vatRate: 1_000,
      ...(pack === undefined ? {} : { pack }),
    });
    const { id } = place.call<{ id: string }>("inventory.order.save", {
      supplier: grocer.id,
      deliveryDate: "2030-01-05",
      note: "Sabah gelsin",
      lines: [line(cola, 3, "Koli"), line(meat, 2)],
    });
    expect(give(place, id)).toMatchObject({
      status: "given",
      note: "Sabah gelsin",
      deliveryDate: "2030-01-05",
    });
    expect(of(place, id).number).toMatch(/^SIP/);
    const [boxes, kilos] = of(place, id).lines.map((one) => one.id);
    const receive = (lines: readonly object[], supplier = grocer.id) =>
      place.receive(lines as never, { supplier, order: id });
    const came = receive([
      { ...line(cola, 1, "Koli"), orderLine: boxes, unitPrice: 500 * LIRA4 },
    ]);
    expect(came).toMatchObject({
      orderId: id,
      orderNo: of(place, id).number,
      total: 550 * TL,
    });
    expect(of(place, id)).toMatchObject({
      status: "partial",
      lines: [{ waiting: 2 * KG }, { waiting: 2 * KG }],
      goods: [{ id: came.id, total: 550 * TL }],
    });
    expect(toBuy(place)).toEqual([
      ["Kıyma", 2, 3],
      ["Kutu kola", 48, 0],
    ]);
    // One box and half a kilo over what was ordered, and something nobody ordered.
    const rest = receive([
      { ...line(cola, 3, "Koli"), orderLine: boxes },
      { ...line(meat, 2.5), orderLine: kilos },
      line(meat, 1),
    ]);
    expect(of(place, id).status).toBe("done");
    expect(place.stock(cola)).toBe(96);
    expect(place.stock(meat)).toBe(3.5);
    expect(rest.total).toBe(Math.round(6.5 * 480 * 1.1 * 100) * (TL / 100));
    expect(
      place.refused("inventory.receive", {
        supplier: grocer.id,
        order: id,
        lines: [line(meat, 1)],
      })
    ).toContain("beklenen mal yok");
    // The delivery is taken back: the order waits for it again.
    place.call("inventory.goods.reverse", { goods: rest.id, reason: "Yanlış" });
    expect(of(place, id)).toMatchObject({
      status: "partial",
      lines: [{ waiting: 2 * KG }, { waiting: 2 * KG }],
    });
    expect(goodsOf(place, rest.id).reverseReason).toBe("Yanlış");
  });

  it("is taken only for what it asked for, from whom it was given to", () => {
    const { butcher, cola, grocer, meat, place } = market();
    const line = {
      material: cola.id,
      pack: "Koli",
      qty: KG,
      unitPrice: 0,
      vatRate: 0,
    };
    const { id } = place.call<{ id: string }>("inventory.order.save", {
      supplier: grocer.id,
      lines: [line],
    });
    const received = (values: object, orderLine = "none", more: object = {}) =>
      place.refused("inventory.receive", {
        supplier: grocer.id,
        order: id,
        ...values,
        lines: [{ ...line, orderLine, ...more }],
      });
    expect(received({})).toContain("beklenen mal yok");
    give(place, id);
    const [asked] = of(place, id).lines;
    expect(received({ supplier: butcher.id })).toContain("başka bir tedarikçi");
    expect(received({})).toContain("satıra uymuyor");
    expect(
      received({}, asked?.id, { material: meat.id, pack: null })
    ).toContain("satıra uymuyor");
    expect(received({}, asked?.id, { pack: null })).toContain("satıra uymuyor");
    expect(received({ order: "none" })).toContain("Sipariş bulunamadı");
  });

  it("is changed only as a draft, is cancelled whole and closed with what is missing", () => {
    const { grocer, meat, place } = market();
    const line = {
      material: meat.id,
      qty: 4 * KG,
      unitPrice: 500 * LIRA4,
      vatRate: 100,
    };
    const asked = { supplier: grocer.id, lines: [line] };
    expect(
      place.refused("inventory.order.save", {
        ...asked,
        deliveryDate: "2020-01-01",
      })
    ).toContain("geçmiş bir gün");
    const { id } = place.call<{ id: string }>("inventory.order.save", asked);
    const draft = { id, version: of(place, id).version };
    place.call("inventory.order.save", {
      ...asked,
      draft,
      lines: [{ ...line, qty: 6 * KG }],
    });
    expect(place.refused("inventory.order.close", { order: id })).toContain(
      "beklenen kalanı yok"
    );
    expect(place.refused("inventory.order.reopen", { order: id })).toContain(
      "kapatılmamış"
    );
    // Written one day, given on another.
    place.at("2030-01-10T09:00");
    expect(give(place, id)).toMatchObject({
      date: "2030-01-10",
      lines: [{ qty: 6 * KG }],
    });
    expect(
      place.refused("inventory.order.save", { ...asked, draft })
    ).toContain("Verilmiş sipariş değişmez");
    place.receive(
      [{ ...line, qty: KG, orderLine: of(place, id).lines[0]?.id }],
      {
        supplier: grocer.id,
        order: id,
      }
    );
    expect(
      place.refused("inventory.order.cancel", { order: id, reason: "Pahalı" })
    ).toContain("malı gelmemiş");
    place.call("inventory.order.close", { order: id });
    expect(of(place, id).status).toBe("closed");
    expect(toBuy(place)).toEqual([
      ["Kıyma", 0, 4],
      ["Kutu kola", 0, 30],
    ]);
    place.call("inventory.order.reopen", { order: id });
    expect(of(place, id).status).toBe("partial");

    const other = place.call<{ id: string }>("inventory.order.save", asked);
    give(place, other.id);
    const printed = paper(place, other.id);
    expect(printed.title).toMatch(/^Sipariş SIP/);
    for (const said of [
      "Hal Toptan",
      "Kıyma",
      "4 kg",
      "500,00",
      "%1",
      "2.020,00",
    ])
      expect(printed.html).toContain(said);
    place.call("inventory.order.cancel", { order: other.id, reason: "Pahalı" });
    expect(of(place, other.id)).toMatchObject({
      status: "cancelled",
      cancelReason: "Pahalı",
    });
    expect(paper(place, other.id).html).toContain("İPTAL EDİLDİ: Pahalı");
  });

  it("buys a material at the rate of what is bought, not of what is sold", () => {
    const { grocer, place } = market();
    const tomato = place.material("Domates", { purchase_price: 100 * LIRA4 });
    const { orders } = place.call<{ orders: string[] }>(
      "inventory.order.fromList",
      { rows: [{ material: tomato.id, supplier: grocer.id, qty: KG }] }
    );
    expect(of(place, orders[0] as string)).toMatchObject({
      subtotal: 100 * TL,
      total: 101 * TL,
    });
    // The order's own line gives the delivery its rate, and the debt.
    const { lines, version } = of(place, orders[0] as string);
    place.call("inventory.order.give", { order: orders[0], version });
    place.receive(
      lines.map(({ id, materialId, qty, unitPrice, vatRate }) => ({
        material: materialId,
        qty,
        unitPrice,
        vatRate,
        orderLine: id,
      })),
      { supplier: grocer.id, order: orders[0] }
    );
    expect(
      place.call("party.account.state", { contact: grocer.id })
    ).toMatchObject({ balance: -101 * TL });
  });

  it("keeps the supplier's VAT, in one line or shared with what is over the order", () => {
    const { cola, grocer, place } = market();
    const line = { material: cola.id, unitPrice: 500, vatRate: 1_000 };
    const { id } = place.call<{ id: string }>("inventory.order.save", {
      supplier: grocer.id,
      vatCorrections: [{ rate: 1_000, difference: 2, base: 5 }],
      lines: [{ ...line, qty: KG }],
    });
    expect(of(place, id)).toMatchObject({
      subtotal: 5,
      taxes: [{ rate: 1_000, base: 5, vat: 3 }],
      total: 8,
    });
    const { lines, version } = of(place, id);
    place.call("inventory.order.give", { order: id, version });
    // One of the two is over the order: the paper's VAT is still of ten kuruş, not of five twice.
    expect(
      place.receive([{ ...line, qty: 2 * KG, orderLine: lines[0]?.id }], {
        supplier: grocer.id,
        order: id,
      })
    ).toMatchObject({
      subtotal: 10,
      taxes: [{ rate: 1_000, base: 10, vat: 1 }],
      total: 11,
    });
  });
});
