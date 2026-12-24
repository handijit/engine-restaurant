// What a spreadsheet brings beyond a plain card: recipes by the dish's name, an address to bring to.
import type { ContactAddress } from "@handijitcom/domain-party";
import { describe, expect, it } from "vitest";

import { KG, larder } from "../support/larder";
import type { Larder } from "../support/larder";
import { TL } from "../support/shop";

type Report = {
  readonly rows: readonly {
    readonly action: string;
    readonly issues: readonly { field: string; message: string }[];
  }[];
};
const file = (
  mapping: Readonly<Record<string, number>>,
  rows: readonly (readonly (string | null)[])[]
) => ({ fileName: "liste.xlsx", rows, mapping });
const preview = (place: Larder, record: string, asked: object) =>
  (place.answer(`${record}:import-preview`, asked) as Report).rows.map(
    ({ action, issues }) => [action, ...issues.map(({ message }) => message)]
  );
const commit = (place: Larder, record: string, asked: object): number =>
  place.answer<{ batchId: number }>(`${record}:import-commit`, asked).batchId;

describe("recipes from a spreadsheet", () => {
  const COLUMNS = { product: 0, portion: 1, yield: 2, lines: 3 };

  it("find the dish, its portion and the materials by their names, and are taken back", () => {
    const place = larder();
    const meat = place.material("Kıyma");
    place.material("Soğan");
    const spice = place.material("Harç", { is_made: true });
    const kofte = place.product("Köfte", 0, {
      has_portions: true,
      portions: [
        { name: "Tam", price: 300 * TL },
        { name: "Yarım", price: 170 * TL, factor: 5_000 },
      ],
    });
    const asked = file(COLUMNS, [
      ["köfte", null, "1", "Kıyma | 0,18 | 5; Harç | 0,02"],
      ["Köfte", "YARIM", null, "kıyma | 0,1"],
      ["Harç", null, "2", "Soğan | 1,5"],
    ]);
    expect(preview(place, "recipes.recipe", asked)).toEqual([
      ["create"],
      ["create"],
      ["create"],
    ]);
    const batch = commit(place, "recipes.recipe", asked);
    expect(place.dish(kofte).recipes).toMatchObject([
      {
        portionId: null,
        lines: [
          { name: "Kıyma", qty: 1_800, waste: 500 },
          { name: "Harç", qty: 200 },
        ],
      },
      { lines: [{ material: meat.id, qty: 1_000 }] },
    ]);
    expect(place.dish(spice).recipes).toMatchObject([{ yield: 2 * KG }]);
    place.answer("recipes.recipe:import-undo", batch);
    expect(place.dish(kofte).recipes).toEqual([]);
  });

  it("say which row names what is not there", () => {
    const place = larder();
    place.material("Kıyma");
    place.product("Köfte", 300 * TL);
    expect(
      preview(
        place,
        "recipes.recipe",
        file(COLUMNS, [
          ["Kebap", null, null, "Kıyma | 1"],
          ["Köfte", "Duble", null, "Kıyma | 1"],
          ["Köfte", null, null, "Kıyma | 1"],
          ["Köfte", null, null, "Kıyma | 1"],
          ["Kıyma", null, null, "Kıyma | 1"],
        ])
      )
    ).toEqual([
      ["error", expect.stringContaining("“Kebap” adında ürün")],
      ["error", expect.stringContaining("“Duble” porsiyonu yok")],
      ["create"],
      ["error", expect.stringContaining("Bunun reçetesi var")],
      ["error", expect.stringContaining("“Kıyma” adında ürün")],
    ]);
  });
});

describe("customers from a spreadsheet", () => {
  const COLUMNS = {
    name: 0,
    phone: 1,
    delivery_neighborhood: 2,
    delivery_address: 3,
    delivery_note: 4,
    district: 5,
  };
  const ROW = [
    "Aylin Doğru",
    "0532 555 10 01",
    "Moda",
    "Çiçek Sok. 3",
    "Zil 4",
    "Kadıköy",
  ];

  it("come with the address their orders are brought to, once", () => {
    const place = larder({ kind: "fast_food" });
    const batch = commit(place, "party.contact", file(COLUMNS, [ROW]));
    const [card] = place.rows("party.contact");
    const addresses = () =>
      place.rows("party.address") as unknown as readonly ContactAddress[];
    expect(addresses()).toMatchObject([
      {
        contact: card?.id,
        label: "Ev",
        neighborhood: "Moda",
        address: "Çiçek Sok. 3",
        district: "Kadıköy",
        access_note: "Zil 4",
      },
    ]);
    place.save(
      "party.contact",
      { delivery_address: "ÇİÇEK SOK. 3" },
      card as never
    );
    expect(addresses()).toHaveLength(1);
    place.answer("party.contact:import-undo", batch);
    const other = larder({ kind: "cafe" });
    commit(other, "party.contact", file(COLUMNS, [ROW]));
    expect(other.rows("party.contact")).toHaveLength(1);
  });
});

it("brings every kind in over the sample, each with what its row names", () => {
  const place = larder();
  place.call("sample.load");
  const kinds: Readonly<Record<string, Readonly<Record<string, string>>>> = {
    "catalog.group": { name: "Kahvaltılar", station: "Mutfak" },
    "catalog.product": {
      name: "Acılı şalgam",
      group: "Soğuk içecekler",
      price: "55,00",
    },
    "inventory.material": {
      name: "Arnavut biberi",
      unit: "kg",
      critical: "2",
      purchase_price: "45,50",
      warehouse: "Soğuk oda",
      opening: "3,5",
    },
    "recipes.recipe": {
      product: "Acılı şalgam",
      yield: "1",
      lines: "Arnavut biberi | 0,02 | 5",
    },
    "floor.table": { hall: "Bahçe", name: "Çardak 1", capacity: "8" },
    "staff.employee": { name: "Tülay Er", duty: "Garson" },
    "party.contact": { name: "Aylin Doğru", phone: "0532 555 10 01" },
  };
  for (const [record, row] of Object.entries(kinds)) {
    const asked = file(
      Object.fromEntries(Object.keys(row).map((field, at) => [field, at])),
      [Object.values(row)]
    );
    expect([record, preview(place, record, asked)]).toEqual([
      record,
      [["create"]],
    ]);
    commit(place, record, asked);
  }
  expect(
    place
      .rows("inventory.material", { search: "Arnavut" })
      .map(({ stock, value }) => [stock, value])
  ).toEqual([[35_000, 15_925]]);
});
