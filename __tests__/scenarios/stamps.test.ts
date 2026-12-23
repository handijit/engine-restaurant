import type {
  OrderAnswer,
  StampCard,
  StampHistory,
} from "@handijitcom/engine-restaurant";
import { describe, expect, it } from "vitest";

import { KG, larder } from "../support/larder";
import { TL } from "../support/shop";

const cafe = () => {
  const place = larder({ kind: "cafe" });
  const coffee = place.product("Filtre kahve", 90 * TL);
  const cake = place.product("Kek", 70 * TL);
  const rule = place.save("loyalty.rule", {
    name: "Kahve kartı",
    groups: [place.group()],
    stamps: 9,
    reward: coffee.id,
  });
  const guest = place.save("party.contact", {
    name: "Ece Kaya",
    phone: "05321112233",
  });
  const account = () =>
    place.call<{ cards: StampCard[]; history: StampHistory[] }>(
      "loyalty.cards",
      { contact: guest.id }
    );
  const buy = (qty: number) => {
    const order = place.order({ product: coffee.id, qty: qty * KG }, null, {
      kind: "counter",
      contactId: guest.id,
    });
    place.pay(order);
    return order;
  };
  return { ...place, account, buy, cake, coffee, guest, rule };
};

describe("a stamp card", () => {
  it("fills with what is paid, and its gift is a free line (S03)", () => {
    const place = cafe();
    place.buy(8);
    expect(place.account().cards).toMatchObject([
      { name: "Kahve kartı", stamps: 8, needed: 9, rewards: 0 },
    ]);
    place.buy(1);
    const next = place.order({ product: place.cake.id }, null, {
      kind: "counter",
    });
    const redeem = (line: object = { product: place.coffee.id }) => ({
      order: next.id,
      rule: place.rule.id,
      line,
    });
    expect(place.refused("loyalty.redeem", redeem())).toContain(
      "müşteri seçin"
    );
    place.call("orders.update", { order: next.id, contactId: place.guest.id });
    expect(
      place.refused("loyalty.redeem", redeem({ product: place.cake.id }))
    ).toBe("Bu damgaların ödülü Filtre kahve.");
    const { order } = place.call<OrderAnswer>("loyalty.redeem", redeem());
    expect(order.lines[1]).toMatchObject({
      name: "Filtre kahve",
      isComp: true,
      total: 0,
    });
    expect(order.due).toBe(next.due);
    expect(place.account()).toMatchObject({
      cards: [{ stamps: 0, rewards: 0 }],
      history: [
        { kind: "spent", delta: -9 },
        { kind: "earned", delta: 1 },
        { kind: "earned", delta: 8 },
      ],
    });
    expect(place.refused("loyalty.redeem", redeem())).toBe(
      "Damgalar henüz tamamlanmadı."
    );
    // The gift is taken off the order: the card is full again.
    place.call("orders.line.drop", { line: order.lines[1]?.id });
    expect(place.account().cards[0]?.stamps).toBe(9);
    // What is paid is stamped, the gift is not.
    place.call("loyalty.redeem", redeem());
    place.pay(next);
    expect(place.account().cards[0]?.stamps).toBe(1);
  });

  it("loses what is refunded, and is kept while it holds stamps", () => {
    const place = cafe();
    const order = place.buy(3);
    place.call("billing.refund", {
      order: order.id,
      lines: [{ line: order.lines[0]?.id, qty: KG }],
      tender: place.tender("cash"),
      reason: { reasonId: place.reason("refund") },
    });
    expect(place.account()).toMatchObject({
      cards: [{ stamps: 2 }],
      history: [{ kind: "taken_back", delta: -1 }, {}],
    });
    const [rule] = place.rows("loyalty.rule") as [
      { id: string; version: number },
    ];
    expect(
      place.refused("loyalty.rule:remove", {
        id: rule.id,
        version: rule.version,
      })
    ).toContain("Silmek yerine kapatın");
    place.save("loyalty.rule", { active: false }, rule);
    place.buy(1);
    expect(place.account().cards).toMatchObject([{ stamps: 2 }]);
    const holders = (search = "") => place.call("loyalty.holders", { search });
    expect(holders()).toMatchObject({
      total: 1,
      rows: [{ name: "Ece Kaya", stamps: 2, needed: 9 }],
    });
    expect(holders("yok")).toEqual({ total: 0, rows: [] });
  });

  it("counts whole pieces, and only of its own groups", () => {
    const place = cafe();
    const other = place.save("catalog.group", { name: "Yemekler 2" });
    const soup = place.product("Çorba", 80 * TL, { group: other.id });
    place.buy(0.5);
    expect(place.account().history).toEqual([]);
    const order = place.order({ product: place.coffee.id }, null, {
      kind: "counter",
      contactId: place.guest.id,
    });
    const both = place.order({ product: soup.id }, order.id);
    place.pay(both);
    place.call("billing.refund", {
      order: order.id,
      lines: [{ line: both.lines[1]?.id, qty: KG }],
      tender: place.tender("cash"),
      reason: { reasonId: place.reason("refund") },
    });
    expect(place.account()).toMatchObject({
      cards: [{ stamps: 1 }],
      history: [{ kind: "earned" }],
    });
  });

  it("never gives alcohol, nor stamps for it", () => {
    const place = cafe();
    const beer = place.product("Bira", 150 * TL, { is_alcohol: true });
    expect(
      place.refused("loyalty.rule:save", {
        name: "Bira kartı",
        groups: [place.group()],
        stamps: 5,
        reward: beer.id,
      })
    ).toContain("ödül olamaz");
    place.pay(
      place.order({ product: beer.id }, null, {
        kind: "counter",
        contactId: place.guest.id,
      })
    );
    expect(place.account().history).toEqual([]);
    const [rule] = place.rows("loyalty.rule") as [
      { id: string; version: number },
    ];
    place.call("loyalty.rule:remove", { id: rule.id, version: rule.version });
    expect(place.account().cards).toEqual([]);
  });
});
