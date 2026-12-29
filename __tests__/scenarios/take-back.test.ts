// What was done by mistake is undone whole: a cancelled order, a refund, a payment, a deleted dish.
import type {
  CashMovement,
  OrderAnswer,
  OrderDetail,
  OrderRowView,
  OrderView,
  RemovedProduct,
  StampCard,
} from "@handijitcom/engine-restaurant";
import { describe, expect, it } from "vitest";

import { KG, larder } from "../support/larder";
import type { AnyRow } from "../support/restaurant";
import { TL } from "../support/shop";

/** A table's kebap of 300 TL that takes 200 g of meat of the 10 kg there is. */
const kitchen = (kind = "restaurant") => {
  const place = larder({ kind });
  const meat = place.material("Kıyma");
  const kebap = place.product("Kebap", 300 * TL, {
    station: place.rows("kitchen.station")[0]?.id,
  });
  const ayran = place.product("Ayran", 40 * TL);
  place.receive([{ material: meat.id, qty: 10 * KG, unitPrice: 5_000_000 }]);
  place.recipe(kebap, [[meat, 2_000]]);
  const table = place.table("Masa 1");
  const open = { kind: "table", tableId: table.id };
  const get = (order: string) => place.call<OrderView>("orders.get", { order });
  const detail = (order: string) =>
    place.call<OrderDetail>("orders.detail", { order });
  const cancel = (order: string, more: object = {}) =>
    place.call<OrderAnswer>("orders.cancel", {
      order,
      isPrepared: false,
      ...more,
    });
  const uncancel = (order: string) =>
    place.call<OrderAnswer>("orders.cancel.reverse", { order });
  const pay = (
    order: string,
    amount: number,
    kind = "cash",
    more: object = {}
  ) =>
    place.call<OrderAnswer>("billing.pay", {
      order,
      payments: [{ tender: place.tender(kind), amount, ...more }],
    }).order;
  const refund = (order: OrderView, kind = "cash") =>
    place.call<{ id: string }>("billing.refund", {
      order: order.id,
      lines: [{ line: order.lines[0]?.id }],
      tender: place.tender(kind),
      reason: { reasonId: place.reason("refund") },
    }).id;
  const list = (): readonly OrderRowView[] =>
    place.call<{ rows: OrderRowView[] }>("orders.list", {}).rows;
  const balance = (contact: string): number =>
    place.call<{ balance: number }>("party.account.state", { contact }).balance;
  return {
    ...place,
    ayran,
    balance,
    cancel,
    detail,
    get,
    kebap,
    list,
    meat,
    open,
    pay,
    refund,
    table,
    uncancel,
  };
};

describe("a cancelled order", () => {
  it("asks whether it was made only when it took materials", () => {
    const place = kitchen();
    const { id } = place.order({ product: place.kebap.id }, null, place.open);
    expect(
      place.call<OrderAnswer>("orders.cancel", { order: id }).order.status
    ).toBe("cancelled");
    const next = place.order({ product: place.kebap.id }, null, place.open);
    place.send(next.id);
    expect(place.detail(next.id).hasTaken).toBe(true);
    expect(place.refused("orders.cancel", { order: next.id })).toBe(
      "Yemek hazırlanmış mıydı? “Hazırlandı” ya da “Hazırlanmadı” seçin."
    );
    place.cancel(next.id);
    const drink = place.order({ product: place.ayran.id }, null, place.open);
    place.send(drink.id);
    expect(place.detail(drink.id).hasTaken).toBe(false);
    place.call("orders.cancel", { order: drink.id });
  });

  it("stands on its table again with its lines, its materials and its money", () => {
    const place = kitchen();
    const { id } = place.order(
      { product: place.kebap.id, qty: 2 * KG },
      null,
      place.open
    );
    place.send(id);
    const line = place.get(id).lines[0]?.id;
    // Taken back before: it stays taken back.
    place.call("orders.line.void", {
      line,
      qty: KG,
      reasonId: place.reason("void", "Yanlış girildi"),
    });
    place.order({ product: place.ayran.id }, id);
    place.pay(id, 100 * TL, "cash", { tip: 10 * TL });
    const before = place.get(id);
    expect(before).toMatchObject({ total: 340 * TL, paid: 100 * TL });
    expect(place.stock(place.meat)).toBe(9.8);

    expect(
      place.refused("orders.cancel", {
        order: id,
        reasonId: place.reason("cancel"),
      })
    ).toMatch(/110,00.* alındı\. Geri mi verdiniz/);
    const gone = place.cancel(id, { money: "returned" });
    expect(gone.order).toMatchObject({ status: "cancelled", paid: 0 });
    expect(place.till().cash).toBe(0);
    expect(place.detail(id).canTakeBack).toBe(true);

    const back = place.uncancel(id);
    expect(back.order).toEqual({ ...before, id });
    // The kitchen makes what it had stopped.
    expect(back.tickets).toHaveLength(1);
    expect(place.stock(place.meat)).toBe(9.8);
    expect(place.till()).toMatchObject({ cash: 110 * TL, tips: 10 * TL });
    expect(place.detail(id).canTakeBack).toBe(false);
    expect(place.refusal("orders.cancel.reverse", { order: id })).toBe(
      "WRONG_STATUS"
    );
    // Once more, by the same way.
    place.cancel(id, { money: "returned" });
    expect(place.uncancel(id).order).toMatchObject({ due: 240 * TL });
    expect(place.stock(place.meat)).toBe(9.8);
  });

  it("throws away what was made and puts back what was not; undone, it is taken again", () => {
    const place = kitchen();
    const used = 9.8;
    for (const [isPrepared, left] of [
      [true, 9.8],
      [false, 10],
    ] as const) {
      const { id } = place.order({ product: place.kebap.id }, null, place.open);
      place.send(id);
      expect(place.stock(place.meat)).toBe(used);
      place.cancel(id, { isPrepared });
      expect(place.stock(place.meat), String(isPrepared)).toBe(left);
      place.uncancel(id);
      expect(place.stock(place.meat)).toBe(used);
      expect(
        place.read(
          `SELECT SUM(k.qty) AS qty FROM restaurant_consumption k
            JOIN restaurant_order_line l ON l.id = k.order_line_id WHERE l.order_id = '${id}'`
        )
      ).toEqual([{ qty: 2_000 }]);
      place.cancel(id);
    }
  });

  it("leaves the money on the customer's account when it is not given back", () => {
    const place = kitchen();
    const { id } = place.order({ product: place.kebap.id }, null, place.open);
    place.pay(id, 100 * TL);
    expect(place.refused("orders.cancel", { order: id, money: "kept" })).toBe(
      "Paranın kimin hesabında kalacağını seçin."
    );
    const guest = place.customer("Ali Kaya");
    place.call("orders.cancel", {
      order: id,
      money: "kept",
      contactId: guest.id,
    });
    expect(place.balance(guest.id)).toBe(-100 * TL);
    expect(place.till().cash).toBe(100 * TL);
    expect(place.uncancel(id).order).toMatchObject({ paid: 100 * TL });
    expect(place.balance(guest.id)).toBe(0);
    expect(place.till().cash).toBe(100 * TL);
  });

  it("takes a part left on account with it, asking nothing", () => {
    const place = kitchen();
    const guest = place.customer("Ali Kaya");
    const { id } = place.order({ product: place.kebap.id }, null, {
      ...place.open,
      contactId: guest.id,
    });
    place.pay(id, 100 * TL, "credit");
    expect(place.balance(guest.id)).toBe(100 * TL);
    place.call("orders.cancel", { order: id });
    expect(place.balance(guest.id)).toBe(0);
    place.uncancel(id);
    expect(place.balance(guest.id)).toBe(100 * TL);
  });

  it("is not opened under another one, nor after its day's end, nor when nothing was in it", () => {
    const place = kitchen();
    const { id } = place.order({ product: place.kebap.id }, null, place.open);
    place.cancel(id);
    const other = place.order({ product: place.kebap.id }, null, place.open);
    expect(place.refused("orders.cancel.reverse", { order: id })).toMatch(
      /Masasında şimdi başka adisyon var/
    );
    place.call("orders.line.drop", { line: other.lines[0]?.id });
    expect(place.detail(other.id).canTakeBack).toBe(false);
    const day = place.call<{
      tills: { summary: { session: { id: string } } }[];
    }>("treasury.session.read");
    place.call("treasury.session.close", {
      counts: day.tills.map(({ summary }) => ({
        sessionId: summary.session.id,
        counted: 0,
      })),
    });
    expect(place.detail(id).canTakeBack).toBe(false);
    expect(place.refusal("orders.cancel.reverse", { order: id })).toBe(
      "WRONG_STATUS"
    );
  });

  it("brings its gift and its fee along", () => {
    const place = kitchen("cafe");
    const guest = place.customer("Ali Kaya");
    const rule = place.save("loyalty.rule", {
      name: "Kart",
      groups: [place.group()],
      stamps: 2,
      reward: place.ayran.id,
    });
    const stamps = () =>
      place.call<{ cards: StampCard[] }>("loyalty.cards", { contact: guest.id })
        .cards[0]?.stamps;
    const first = place.order({ product: place.ayran.id, qty: 2 * KG }, null, {
      kind: "counter",
      contactId: guest.id,
    });
    place.pay(first.id, first.due);
    const { id: address } = place.address(guest.id);
    const packet = place.bring(guest.id, { address, fee: 25 * TL });
    const gift = () =>
      place.call("loyalty.redeem", {
        order: packet.id,
        rule: rule.id,
        line: { product: place.ayran.id },
      });
    gift();
    expect(stamps()).toBe(0);
    // Dropped with the order, and sent and taken back with it.
    for (const isSent of [false, true]) {
      if (isSent) place.send(packet.id);
      place.cancel(packet.id);
      expect(stamps()).toBe(2);
      expect(place.uncancel(packet.id).order.total).toBe(225 * TL);
      expect(stamps()).toBe(0);
    }
  });
});

describe("a refund", () => {
  it("is taken back with its money, its materials and its stamps", () => {
    const place = kitchen("cafe");
    const guest = place.customer("Ali Kaya");
    place.save("loyalty.rule", {
      name: "Kart",
      groups: [place.group()],
      stamps: 9,
      reward: place.ayran.id,
    });
    const stamps = () =>
      place.call<{ cards: StampCard[] }>("loyalty.cards", { contact: guest.id })
        .cards[0]?.stamps;
    const order = place.order({ product: place.kebap.id }, null, {
      ...place.open,
      contactId: guest.id,
    });
    place.pay(order.id, 300 * TL);
    const [cash, stock] = [place.till().cash, place.stock(place.meat)];
    const back = place.refund(order);
    expect(place.till().cash).toBe(0);
    expect(stamps()).toBe(0);
    expect(place.detail(back).canTakeBack).toBe(true);
    expect(
      place.call<{ id: string }>("billing.refund.reverse", { refund: back })
    ).toEqual({ id: order.id });
    expect(place.till().cash).toBe(cash);
    expect(place.stock(place.meat)).toBe(stock);
    expect(stamps()).toBe(1);
    const after = place.detail(order.id);
    expect(after.refunds).toEqual([]);
    expect(Object.values(after.returnable)).toEqual([KG]);
    expect(place.list().find(({ id }) => id === back)).toMatchObject({
      status: "cancelled",
      isRefund: true,
      total: 0,
    });
    expect(place.refusal("billing.refund.reverse", { refund: back })).toBe(
      "WRONG_STATUS"
    );
    expect(place.refusal("billing.refund.reverse", { refund: order.id })).toBe(
      "NOT_FOUND"
    );
    // It may be given back again.
    place.refund(order);
    expect(place.till().cash).toBe(0);
  });

  it("is owed again when it was taken off a debt", () => {
    const place = kitchen();
    const guest = place.customer("Ali Kaya");
    const order = place.order({ product: place.kebap.id }, null, {
      ...place.open,
      contactId: guest.id,
    });
    place.pay(order.id, 300 * TL, "credit");
    expect(place.list()[0]).toMatchObject({ status: "paid", owed: 300 * TL });
    const back = place.refund(order);
    expect(place.balance(guest.id)).toBe(0);
    place.call("billing.refund.reverse", { refund: back });
    expect(place.balance(guest.id)).toBe(300 * TL);
    expect(place.detail(order.id).owed).toBe(300 * TL);
  });

  it("stays while an invoice stands on it, and after its day's end", () => {
    const place = kitchen();
    const guest = place.customer("Ali Kaya");
    const order = place.order({ product: place.kebap.id, qty: 2 * KG }, null, {
      ...place.open,
      contactId: guest.id,
    });
    place.pay(order.id, 600 * TL);
    const { id: back } = place.call<{ id: string }>("billing.refund", {
      order: order.id,
      lines: [{ line: order.lines[0]?.id, qty: KG }],
      tender: place.tender("cash"),
      reason: { reasonId: place.reason("refund") },
    });
    const draft = place.call<AnyRow>("billing.invoice.draft", {
      order: order.id,
    });
    expect(place.refused("billing.refund.reverse", { refund: back })).toMatch(
      /faturası bu iadeden sonra hazırlanmış/
    );
    place.call("billing.invoice:remove", draft);
    place.at("2026-12-22T13:00");
    place.call("billing.refund.reverse", { refund: back });
    // The invoice of the whole order; what comes back later has one of its own.
    const whole = place.call<AnyRow>("billing.invoice.draft", {
      order: order.id,
    });
    const undone = place.refund(order);
    place.at("2026-12-22T14:00");
    place.call("billing.refund.reverse", { refund: undone });
    place.call("billing.invoice.issue", {
      invoice: whole.id,
      version: whole.version,
    });
    place.at("2026-12-22T15:00");
    const last = place.refund(order);
    place.call("billing.invoice.return", { order: last });
    expect(place.refused("billing.refund.reverse", { refund: last })).toMatch(
      /Bu iadenin faturası var/
    );
    const plain = place.order({ product: place.kebap.id });
    place.pay(plain.id, 300 * TL);
    const late = place.refund(plain);
    const day = place.call<{
      tills: { summary: { session: { id: string } } }[];
    }>("treasury.session.read");
    place.call("treasury.session.close", {
      counts: day.tills.map(({ summary }) => ({
        sessionId: summary.session.id,
        counted: 0,
      })),
    });
    expect(place.detail(last).canTakeBack).toBe(false);
    expect(place.refusal("billing.refund.reverse", { refund: late })).toBe(
      "PERIOD_LOCKED"
    );
  });
});

describe("a payment", () => {
  it("says which dishes it was for, until it is taken back", () => {
    const place = kitchen();
    const first = place.order(
      { product: place.ayran.id, qty: 2 * KG },
      null,
      place.open
    );
    const order = place.order({ product: place.kebap.id }, first.id);
    const [ayran] = order.lines;
    const id = ayran?.id as string;
    place.pay(order.id, 40 * TL, "cash", { items: { [id]: KG } });
    expect(place.get(order.id).lines.map(({ paidQty }) => paidQty)).toEqual([
      KG,
      0,
    ]);
    // Cancelled and opened again, it is still that one's.
    place.cancel(order.id, { money: "returned" });
    place.uncancel(order.id);
    expect(place.get(order.id).lines[0]?.paidQty).toBe(KG);
    const standing = place
      .detail(order.id)
      .payments.find(
        ({ isReversal, isReversed }) => !isReversal && !isReversed
      );
    place.call("billing.payment.reverse", { payment: standing?.id });
    expect(place.get(order.id).lines[0]?.paidQty).toBe(0);
  });

  it("is called what it was in the till's movements, with why beside it", () => {
    const place = kitchen();
    const guest = place.customer("Ali Kaya");
    place.call("treasury.entry", {
      kind: "cash_in",
      tender: place.tender("cash"),
      amount: 200 * TL,
      description: "Bozuk para",
    });
    const { id } = place.receive(
      [{ material: place.meat.id, qty: KG, unitPrice: 1_000_000 }],
      { tender: place.tender("cash") }
    );
    place.call("inventory.goods.reverse", { goods: id, reason: "yanlış" });
    const movements = (input: object = {}) =>
      place.call<{ rows: CashMovement[] }>("treasury.movements", input).rows;
    expect(movements()[0]).toMatchObject({
      kindLabel: "Gider geri alındı",
      detail: "Malzeme alımı geri alındı: yanlış",
    });
    const order = place.order({ product: place.kebap.id }, null, {
      ...place.open,
      contactId: guest.id,
    });
    place.pay(order.id, 300 * TL, "credit");
    const { id: receipt } = place.call<{ id: string }>("billing.collect", {
      contact: guest.id,
      amount: 100 * TL,
      tender: place.tender("cash"),
    });
    // Only the customer's own.
    expect(movements({ contact: guest.id })).toMatchObject([
      { id: receipt, isCollection: true },
    ]);
    place.call("billing.collect.reverse", {
      movement: receipt,
      reason: "yanlış kişi",
    });
    expect(place.balance(guest.id)).toBe(300 * TL);
    expect(movements()[0]?.detail).toContain("Neden: yanlış kişi");
    expect(
      movements({ contact: guest.id }).filter(
        ({ isCollection }) => isCollection
      )
    ).toEqual([]);
  });
});

it("lists the deleted dishes, and brings one back unless another has its name", () => {
  const place = kitchen();
  const removed = () =>
    place.call<readonly RemovedProduct[]>("catalog.removed");
  expect(removed()).toEqual([]);
  const { id, version } = place.product("Künefe", 180 * TL);
  place.call("catalog.product:remove", { id, version });
  expect(removed()).toMatchObject([
    { id, name: "Künefe", groupName: "Yemekler", isMenu: false },
  ]);
  const gone = removed()[0];
  const bring = { id, version: gone?.version };
  const other = place.product("Künefe", 200 * TL);
  expect(place.refused("catalog.product:restore", bring)).toMatch(
    /adıyla başka bir ürün var/
  );
  place.call("catalog.product:remove", {
    id: other.id,
    version: other.version,
  });
  expect(place.call("catalog.product:restore", bring)).toMatchObject({
    name: "Künefe",
    price: 180 * TL,
  });
  expect(removed()).toMatchObject([{ id: other.id }]);
});
