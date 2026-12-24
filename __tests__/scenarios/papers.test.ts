// The menu's papers: the price list the law wants (S20), the cups' labels and the tables' codes.
import { expect, it } from "vitest";

import { KG, larder } from "../support/larder";
import { TL } from "../support/shop";

const venue = (kind = "restaurant") => {
  const place = larder({ kind });
  const paper = (output: string, record: string): string =>
    place
      .call<{ html: string }>("outputs.render", { output, record })
      .html.replace(/\s+/gu, " ");
  return { ...place, paper };
};

it("lists every price with the day it began, and what is asked beside it", () => {
  const place = venue();
  expect(
    place.refusal("outputs.render", { output: "menu-list", record: "bugün" })
  ).toBe("CONFLICT");
  const size = place.save("catalog.option-group", {
    name: "Ekstra",
    min_select: 0,
    max_select: 2,
    options: [
      { name: "Kaşar", price_delta: 40 * TL, effect: "add" },
      { name: "Soğansız", price_delta: 0, effect: "remove" },
    ],
  });
  const kofte = place.product("Köfte", 330 * TL, { option_groups: [size.id] });
  place.zone("Yakın", ["Moda"], { fee: 50 * TL });
  place.at("2026-12-24T12:00");
  place.save("catalog.product", { price: 350 * TL }, kofte);
  place.product("Ayran", 40 * TL, { group: place.group("İçecekler") });
  const list = place.paper("menu-list", "2026-12-24");
  for (const said of [
    "KDV dahildir",
    "350,00 TL",
    "24.12.2026",
    "Ayran",
    "Ekstra · Kaşar",
    "Yakın",
    "50,00 TL",
  ])
    expect(list).toContain(said);
  expect(list).not.toContain("Soğansız");
  // The groups, what is asked beside a price and the fees share one set of columns.
  expect(
    list.match(/<table[^>]*>/gu)?.filter((tag) => tag.includes("prices"))
  ).toHaveLength(4);
  // No packets, no fee.
  const cafe = venue("cafe");
  cafe.product("Çay", 30 * TL);
  expect(cafe.paper("menu-list", "2026-12-22")).toContain("30,00 TL");
});

it("prints a label for every cup of an order, or of one line", () => {
  const place = venue("cafe");
  const latte = place.product("Latte", 120 * TL);
  const { id } = place.order({
    product: latte.id,
    qty: 2 * KG,
    note: "az sıcak",
  });
  const milk = place.save("catalog.option-group", {
    name: "Süt",
    min_select: 0,
    max_select: 2,
    options: [
      { name: "Yulaf sütü", kitchen_label: "YULAF", effect: "choose" },
      { name: "Az şekerli", effect: "choose" },
    ],
  });
  const tea = place.product("Çay", 30 * TL, { option_groups: [milk.id] });
  const options = place
    .call<{ optionGroups: { options: { id: string }[] }[] }>("catalog.card", {
      product: tea.id,
    })
    .optionGroups[0]?.options.map((option) => option.id);
  const { lines } = place.order({ product: tea.id, options }, id);
  const all = place.paper("cup-label", id);
  expect(all).toContain("3/3");
  expect(all).toContain("az sıcak");
  const one = place.paper("cup-label", lines[1]?.id as string);
  expect(one).toContain("Çay");
  expect(one).toContain("YULAF, Az şekerli");
  expect(one).not.toContain("Latte");
  expect(one).not.toContain("1/1");
  place.call("orders.line.drop", { line: lines[1]?.id });
  place.call("orders.line.drop", { line: lines[0]?.id });
  expect(
    place.refusal("outputs.render", { output: "cup-label", record: id })
  ).toBe("CONFLICT");
});

it("gives every table of a hall the code of the menu", () => {
  const place = venue();
  const { hall } = place.table("Masa 1") as unknown as { hall: string };
  place.table("Masa 2");
  expect(
    place.refusal("outputs.render", { output: "table-qr", record: hall })
  ).toBe("CONFLICT");
  place.call("core.settings.save", {
    key: "menu.link",
    value: "https://ornek.example/menu",
  });
  const codes = place.paper("table-qr", hall);
  expect(codes.match(/<img/gu)).toHaveLength(2);
  expect(codes).toContain("Masa 2");
});
