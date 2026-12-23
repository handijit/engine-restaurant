import type { OrderAnswer, OrderView } from "@handijitcom/engine-restaurant";
import { describe, expect, it } from "vitest";

import { shop, TL } from "../support/shop";
import type { AnyRow } from "../support/restaurant";

const open = () => {
  const place = shop({ kind: "fast_food" });
  for (const { id, version } of place.rows("pricing.promotion"))
    place.call("pricing.promotion:remove", { id, version });
  const order = (
    line: Readonly<Record<string, unknown>>,
    to: string | null = null
  ): OrderView =>
    place.call<OrderAnswer>("orders.line.add", {
      order: to,
      open: { kind: "counter" },
      line,
    }).order;
  const change = (line: string, delta: number): OrderView =>
    place.call<OrderAnswer>("orders.line.change", {
      line,
      delta: delta * 10_000,
    }).order;
  const campaign = (name: string, values: Readonly<Record<string, unknown>>) =>
    place.save("pricing.promotion", { name, ...values });
  return { ...place, order, change, campaign };
};
const off = ({ lines }: OrderView) =>
  lines.map(({ campaign, campaignAmount, total }) => [
    campaign,
    campaignAmount / TL,
    total / TL,
  ]);

describe("a campaign", () => {
  it("is taken off by itself, in its hours, for what was ordered then", () => {
    const place = open();
    const coffee = place.product("Kahve", 100 * TL);
    place.campaign("Öğle", {
      kind: "percent",
      percent: 2_000,
      days: "12345",
      time_from: "12:00",
      time_to: "14:00",
      products: [coffee.id],
    });
    // 22 December 2026 is a Tuesday.
    place.at("2026-12-22T13:59");
    const first = place.order({ product: coffee.id });
    expect(off(first)).toEqual([["Öğle", 20, 80]]);
    expect(first).toMatchObject({ gross: 100 * TL, discount: 20 * TL });
    // One more a minute later is a line of its own, at its full price.
    place.at("2026-12-22T14:00");
    expect(off(place.order({ product: coffee.id }, first.id))).toEqual([
      ["Öğle", 20, 80],
      ["", 0, 100],
    ]);
    // Neither does the end of the hour take the first one's away.
    expect(off(place.change(first.lines[0]?.id as string, 1))).toEqual([
      ["Öğle", 40, 160],
      ["", 0, 100],
    ]);
  });

  it("puts one rule on a line, the one that takes the most off", () => {
    const place = open();
    const burger = place.product("Burger", 200 * TL);
    place.campaign("Yüzde on", { kind: "percent", percent: 1_000 });
    place.campaign("İki al bir öde", {
      kind: "buy_pay",
      buy: 2,
      pay: 1,
      products: [burger.id],
    });
    const one = place.order({ product: burger.id });
    expect(off(one)).toEqual([["Yüzde on", 20, 180]]);
    const line = one.lines[0]?.id as string;
    expect(off(place.change(line, 1))).toEqual([["İki al bir öde", 200, 200]]);
    place.call("orders.send", { order: one.id });
    // One taken back: what is left is no longer two.
    const { order } = place.call<OrderAnswer>("orders.line.void", {
      line,
      qty: 10_000,
      reasonId: place.reason("void"),
    });
    expect(off(order)).toEqual([["Yüzde on", 20, 180]]);
  });

  it("gives a price of its own, the options paid beside it", () => {
    const place = open();
    const extra = place.save("catalog.option-group", {
      name: "Ekstra",
      max_select: 1,
      options: [{ name: "Peynir", price_delta: 15 * TL, effect: "add" }],
    });
    const toast = place.product("Tost", 90 * TL, { option_groups: [extra.id] });
    const row = place.campaign("Tost günü", {
      kind: "price",
      price: 60 * TL,
      products: [toast.id],
    });
    expect(row).toMatchObject({ summary: "60,00 TL", status: "active" });
    const { optionGroups } = place.call<{
      optionGroups: { options: { id: string }[] }[];
    }>("catalog.card", { product: toast.id });
    expect(
      off(
        place.order({
          product: toast.id,
          options: [optionGroups[0]?.options[0]?.id],
        })
      )
    ).toEqual([["Tost günü", 30, 75]]);
  });

  it("leaves alcohol, a price of several portions, a gift and a price by hand alone", () => {
    const place = open();
    const beer = place.product("Bira", 150 * TL, { is_alcohol: true });
    const stew = place.product("Güveç", 0, {
      has_portions: true,
      portions: [
        { name: "Tam", price: 300 * TL },
        { name: "Yarım", price: 180 * TL, factor: 5_000 },
      ],
    });
    const soup = place.product("Çorba", 80 * TL);
    expect(
      place.refused("pricing.promotion:save", {
        name: "Bira",
        kind: "percent",
        percent: 1_000,
        products: [beer.id],
      })
    ).toContain("alkollü içecek");
    expect(
      place.refused("pricing.promotion:save", {
        name: "Güveç",
        kind: "price",
        price: TL,
        products: [stew.id],
      })
    ).toContain("birden çok porsiyonlu");
    place.campaign("Her şey", { kind: "price", price: 50 * TL });
    const { id } = place.order({ product: beer.id });
    place.order({ product: stew.id }, id);
    const order = place.order({ product: soup.id }, id);
    expect(off(order)).toEqual([
      ["", 0, 150],
      ["", 0, 300],
      ["Her şey", 30, 50],
    ]);
    const line = order.lines[2]?.id as string;
    // A discount given by hand is on what the campaign left.
    const cheaper = place.call<OrderAnswer>("orders.discount", {
      order: id,
      lines: [line],
      percent: 1_000,
      reason: { reasonId: place.reason("discount") },
    }).order;
    expect(cheaper.lines[2]).toMatchObject({
      discount: 35 * TL,
      campaignAmount: 30 * TL,
      total: 45 * TL,
    });
    const given = (is: boolean): OrderView =>
      place.call<OrderAnswer>("orders.line.comp", {
        line,
        reason: is ? { reasonId: place.reason("comp") } : null,
      }).order;
    expect(given(true).lines[2]).toMatchObject({ campaign: "", total: 0 });
    expect(given(false).lines[2]).toMatchObject({
      campaign: "Her şey",
      total: 45 * TL,
    });
    const priced = place.call<OrderAnswer>("orders.line.price", {
      line,
      unitPrice: 70 * TL,
      reasonId: place.reason("price_override"),
    }).order;
    expect(priced.lines[2]).toMatchObject({ campaign: "", total: 65 * TL });
  });

  it("is on a line that is split, moved and given back, each with its share", () => {
    const place = shop();
    const tea = place.product("Çay", 30 * TL);
    place.save("pricing.promotion", {
      name: "Çay",
      kind: "percent",
      percent: 5_000,
    });
    const [one, two] = [place.table("1"), place.table("2")] as [AnyRow, AnyRow];
    const { order } = place.call<OrderAnswer>("orders.line.add", {
      order: null,
      open: { kind: "table", tableId: one.id },
      line: { product: tea.id, qty: 30_000 },
    });
    const line = order.lines[0]?.id as string;
    const moved = place.call<OrderAnswer>("orders.move-lines", {
      order: order.id,
      lines: [{ line, qty: 10_000 }],
      toTable: two.id,
    }).order;
    expect(off(moved)).toEqual([["Çay", 15, 15]]);
    expect(off(place.call("orders.get", { order: order.id }))).toEqual([
      ["Çay", 30, 30],
    ]);
    place.call("billing.pay", {
      order: moved.id,
      payments: [{ tender: place.tender("cash"), amount: 15 * TL }],
    });
    const back = place.call<{ id: string }>("billing.refund", {
      order: moved.id,
      lines: [{ line: moved.lines[0]?.id }],
      tender: place.tender("cash"),
      reason: { reasonId: place.reason("refund") },
    });
    expect(off(place.call("orders.get", { order: back.id }))).toEqual([
      ["Çay", -15, -15],
    ]);
  });

  it("is listed by where it stands, changed, removed and brought back", () => {
    const place = open();
    const menu = place.save("catalog.menu", {
      name: "Öğle menüsü",
      group: place.group(),
      price: 250 * TL,
      choices: [{ part: "Ana", product: place.product("Köfte", 200 * TL).id }],
    });
    const list = (status?: string) =>
      place
        .rows("pricing.promotion", {
          ...(status === undefined ? {} : { filters: { status: [status] } }),
        })
        .map(({ name, status: now }) => [name, now]);
    const gone = place.campaign("Geçen ay", {
      kind: "percent",
      percent: 1_250,
      valid_from: "2026-11-01",
      valid_to: "2026-11-30",
      menus: [menu.id],
      groups: [place.group()],
    });
    expect(gone).toMatchObject({ summary: "%12,5", menus: [menu.id] });
    place.campaign("Yılbaşı", {
      kind: "buy_pay",
      buy: 3,
      pay: 2,
      valid_from: "2026-12-31",
    });
    place.campaign("Kapalı", { kind: "price", price: TL, active: false });
    expect(list()).toEqual([
      ["Geçen ay", "ended"],
      ["Kapalı", "off"],
      ["Yılbaşı", "upcoming"],
    ]);
    expect(list("off")).toEqual([["Kapalı", "off"]]);
    const saved = place.save("pricing.promotion", { percent: 2_000 }, gone);
    expect(saved).toMatchObject({ summary: "%20", name: "Geçen ay" });
    place.call("pricing.promotion:remove", {
      id: saved.id,
      version: saved.version,
    });
    expect(list("ended")).toEqual([]);
    expect(place.answer("pricing.promotion:get", saved.id)).toBeDefined();
    place.undo();
    expect(list("ended")).toHaveLength(1);
  });

  it("comes back from the bin, and is not written on what costs nothing", () => {
    const place = open();
    const water = place.product("Su", 0);
    const rule = place.campaign("Yarısı", { kind: "percent", percent: 5_000 });
    expect(off(place.order({ product: water.id }))).toEqual([["", 0, 0]]);
    place.call("pricing.promotion:remove", {
      id: rule.id,
      version: rule.version,
    });
    expect(place.rows("pricing.promotion")).toEqual([]);
    expect(
      place.call("pricing.promotion:restore", {
        id: rule.id,
        version: rule.version + 1,
      })
    ).toMatchObject({ name: "Yarısı", summary: "%50" });
  });

  it.each([
    [{ kind: "buy_pay", buy: 2, pay: 2 }, "Alınan adetten az olmalı."],
    [{ time_from: "12:00" }, "Bitiş saatini de yazın."],
    [{ time_to: "12:00" }, "Başlangıç saatini de yazın."],
    [
      { valid_from: "2026-12-02", valid_to: "2026-12-01" },
      "İlk günden önce olamaz.",
    ],
  ])("is not saved half written: %o", (values, message) => {
    expect(
      open().refused("pricing.promotion:save", {
        name: "Eksik",
        kind: "percent",
        percent: 1_000,
        ...values,
      })
    ).toBe(message);
  });
});
