import type { SaleCard, SalesGrid } from "@handijitcom/engine-restaurant";
import { describe, expect, it } from "vitest";

import { openVenue } from "../support/restaurant";
import type { AnyRow, Venue } from "../support/restaurant";

const card = (venue: Venue, product: string): SaleCard =>
  venue.call<SaleCard>("catalog.card", { product });
const portions = (venue: Venue, product: string): unknown[] =>
  venue.read(
    `SELECT name, price, price_from, recipe_factor FROM restaurant_portion
      WHERE product_id = ? AND deleted_at IS NULL ORDER BY sort`,
    product
  );

describe("a product", () => {
  it("has one price, or a price a portion with the day it began", () => {
    const venue = openVenue({ at: "2026-12-01T10:00" });
    const kebap = venue.product("Adana Kebap", 45_000);
    expect(kebap).toMatchObject({
      price: 45_000,
      vat: { rate: 1000, source: "company" },
      has_portions: false,
      portions: [],
      active: true,
      group_name: "Yemekler",
    });
    venue.at("2026-12-20T10:00");
    const portioned = venue.save(
      "catalog.product",
      {
        has_portions: true,
        portions: [
          { name: "Tam", price: 48_000 },
          { name: "Yarım", price: 28_000, factor: 5_000 },
        ],
      },
      kebap
    );
    expect(portioned).toMatchObject({ price: 48_000 });
    venue.at("2026-12-22T10:00");
    venue.save(
      "catalog.product",
      {
        portions: [
          { name: "Tam", price: 48_000 },
          { name: "Yarım", price: 30_000, factor: 5_000 },
        ],
      },
      portioned
    );
    expect(portions(venue, kebap.id)).toEqual([
      {
        name: "Tam",
        price: 48_000,
        price_from: "2026-12-20",
        recipe_factor: 10_000,
      },
      {
        name: "Yarım",
        price: 30_000,
        price_from: "2026-12-22",
        recipe_factor: 5_000,
      },
    ]);
    expect(
      venue.refusal("catalog.product:save", {
        name: "Lahmacun",
        group: venue.group(),
        has_portions: true,
        portions: [
          { name: "Tam", price: 1 },
          { name: "TAM", price: 2 },
        ],
      })
    ).toBe("INVALID");
  });

  it("is known by its name, and gets the VAT the rules say", () => {
    const venue = openVenue();
    venue.product("Rakı 35 cl", 90_000, { is_alcohol: true });
    venue.product("Ayran", 4_000);
    venue.product("Kahve", 6_000, { vat_rate: 1000 });
    // A new rate of the company reaches every card that has none of its own.
    venue.call("core.settings.save", { key: "company.vat_rate", value: 100 });
    expect(
      venue
        .rows("catalog.product")
        .map(({ name, vat }) => [name, (vat as { rate: number }).rate])
    ).toEqual([
      ["Ayran", 100],
      ["Kahve", 1000],
      ["Rakı 35 cl", 2000],
    ]);
    expect(venue.product("Şalgam", 5_000, { vat_rate: 1000 })).toMatchObject({
      vat_rate: 1000,
    });
    expect(
      venue.refusal("catalog.product:save", {
        name: "AYRAN",
        price: 1,
        group: venue.group(),
      })
    ).toBe("CONFLICT");
    expect(
      venue.refusal("core.settings.save", {
        key: "company.vat_rate",
        value: 10_001,
      })
    ).toBe("INVALID");
  });

  it("is made where its card says, else where its group is", () => {
    const venue = openVenue();
    const bar = venue.save("kitchen.station", {
      name: "İçecek tezgâhı",
      target_min: 5,
    });
    const kitchen = venue.save("kitchen.station", { name: "Fırın" });
    venue.save("catalog.group", { name: "İçecekler", station: bar.id });
    const group = venue.group("İçecekler");
    const tea = venue.product("Çay", 3_000, { group });
    const toast = venue.product("Tost", 12_000, {
      group,
      station: kitchen.id,
      kitchen_name: "TOST KAŞAR",
    });
    expect(card(venue, tea.id)).toMatchObject({
      stationId: bar.id,
      kitchenName: "Çay",
    });
    expect(card(venue, toast.id)).toMatchObject({
      stationId: kitchen.id,
      kitchenName: "TOST KAŞAR",
    });
    expect(
      venue
        .rows("catalog.product", { filters: { station: [bar.id] } })
        .map(({ name }) => name)
    ).toEqual(["Çay"]);
    for (const station of [bar, kitchen])
      expect(
        venue.refusal("kitchen.station:remove", {
          id: station.id,
          version: station.version,
        })
      ).toBe("CONFLICT");
    const empty = venue.save("kitchen.station", { name: "Izgara" });
    venue.call("kitchen.station:remove", {
      id: empty.id,
      version: empty.version,
    });
  });

  it("runs out for the day and is there again the next", () => {
    const venue = openVenue({ at: "2026-12-22T19:00" });
    const { id } = venue.product("Künefe", 18_000);
    venue.call("catalog.sold-out.set", { product: id, soldOut: true });
    expect(card(venue, id).isSoldOut).toBe(true);
    expect(
      venue.rows("catalog.product", { filters: { "sold-out": true } })
    ).toHaveLength(1);
    venue.at("2026-12-23T09:00");
    expect(card(venue, id).isSoldOut).toBe(false);
    venue.call("catalog.sold-out.set", { product: id, soldOut: true });
    venue.call("catalog.sold-out.set", { product: id, soldOut: false });
    expect(venue.call<SalesGrid>("catalog.sales-grid").products).toMatchObject([
      { isSoldOut: false },
    ]);
  });

  it("is found by its barcode, and leaves the sale when it is closed or removed", () => {
    const venue = openVenue();
    const { catalog } = venue.engine();
    const water = venue.product("Su", 2_000, {
      barcode: "8690000000012",
      allergens: [{ allergen: "milk" }, { allergen: "milk" }],
      short_name: "SU",
      pinned: true,
    });
    expect(water).toMatchObject({
      barcode: "8690000000012",
      allergens: [{ allergen: "milk" }],
    });
    venue.product("Ayran", 4_000);
    expect(catalog.byBarcode(" 8690000000012 ")).toBe(water.id);
    expect(catalog.byBarcode("1")).toBeNull();
    expect(
      venue
        .call<SalesGrid>("catalog.sales-grid")
        .products.map(({ name }) => name)
    ).toEqual(["SU", "Ayran"]);
    const closed = venue.save("catalog.product", { active: false }, water);
    expect(venue.refusal("catalog.card", { product: water.id })).toBe(
      "NOT_FOUND"
    );
    venue.call("catalog.product:remove", {
      id: closed.id,
      version: closed.version,
    });
    expect(venue.rows("catalog.product")).toHaveLength(1);
    expect(
      venue.call("catalog.product:restore", {
        id: closed.id,
        version: closed.version + 1,
      })
    ).toMatchObject({ name: "Su", barcode: "8690000000012", price: 2_000 });
  });
});

describe("the options", () => {
  const group = (venue: Venue): AnyRow =>
    venue.save("catalog.option-group", {
      name: "Çıkar",
      min_select: 0,
      max_select: 2,
      options: [
        { name: "Soğan", effect: "remove", kitchen_label: "SOĞANSIZ" },
        { name: "Ekstra peynir", effect: "add", price_delta: 2_500 },
      ],
    });

  it("come with the product they are chosen for", () => {
    const venue = openVenue();
    const options = group(venue);
    const burger = venue.product("Burger", 30_000, {
      option_groups: [options.id],
    });
    expect(burger).toMatchObject({ option_groups: [options.id] });
    expect(card(venue, burger.id).optionGroups).toMatchObject([
      {
        name: "Çıkar",
        min: 0,
        max: 2,
        options: [
          { name: "Soğan", kitchenLabel: "SOĞANSIZ", priceDelta: 0 },
          {
            name: "Ekstra peynir",
            kitchenLabel: "Ekstra peynir",
            priceDelta: 2_500,
          },
        ],
      },
    ]);
    expect(
      venue.call<SalesGrid>("catalog.sales-grid").products[0]
    ).toMatchObject({ asks: true });
    expect(
      venue.refusal("catalog.option-group:remove", {
        id: options.id,
        version: options.version,
      })
    ).toBe("CONFLICT");
    venue.save("catalog.product", { option_groups: [] }, burger);
    const read = venue.call<AnyRow>("catalog.option-group:get", options.id);
    venue.call("catalog.option-group:remove", {
      id: read.id,
      version: read.version,
    });
  });

  it("keep an option they still have, and refuse what cannot be chosen", () => {
    const venue = openVenue();
    const options = group(venue);
    const ids = (): unknown[] =>
      venue.read(
        "SELECT id FROM restaurant_option WHERE deleted_at IS NULL AND name = 'Soğan'"
      );
    const before = ids();
    venue.save(
      "catalog.option-group",
      { options: [{ name: "Soğan", effect: "remove", price_delta: -500 }] },
      options
    );
    expect(ids()).toEqual(before);
    const refused = (values: object) =>
      venue.refusal("catalog.option-group:save", {
        name: "Boy",
        min_select: 1,
        max_select: 1,
        options: [{ name: "Büyük", effect: "choose" }],
        ...values,
      });
    expect(refused({ min_select: 2 })).toBe("INVALID");
    expect(refused({ min_select: 2, max_select: 2 })).toBe("INVALID");
    expect(refused({ name: "çıkar" })).toBe("CONFLICT");
    expect(refused({})).toBeUndefined();
  });
});

describe("a menu", () => {
  it("is several products at one price, never an alcoholic one (S20)", () => {
    const venue = openVenue();
    const burger = venue.product("Burger", 30_000);
    const cola = venue.product("Kola", 6_000);
    const ayran = venue.product("Ayran", 4_000);
    const beer = venue.product("Bira", 15_000, { is_alcohol: true });
    const values = {
      name: "Burger Menü",
      group: venue.group("Menüler"),
      price: 36_000,
    };
    const parts = [
      { part: "Ana ürün", product: burger.id },
      { part: "İçecek", product: cola.id },
      { part: "İçecek", product: ayran.id, extra: 500 },
    ];
    expect(
      venue.refusal("catalog.menu:save", {
        ...values,
        choices: [...parts, { part: "İçecek", product: beer.id }],
      })
    ).toBe("INVALID");
    const menu = venue.save("catalog.menu", { ...values, choices: parts });
    expect(menu).toMatchObject({ price: 36_000, vat: { rate: 1000 } });
    expect(card(venue, menu.id)).toMatchObject({
      isMenu: true,
      portions: [{ price: 36_000 }],
      parts: [
        { name: "Ana ürün", products: [{ name: "Burger", extra: 0 }] },
        {
          name: "İçecek",
          products: [
            { name: "Kola", extra: 0 },
            { name: "Ayran", extra: 500 },
          ],
        },
      ],
    });
    // A menu is no product, and holds none of another menu.
    expect(venue.rows("catalog.product")).toHaveLength(4);
    expect(
      venue.refusal("catalog.menu:save", {
        ...values,
        name: "Büyük Menü",
        choices: [{ part: "Menü", product: menu.id }],
      })
    ).toBe("INVALID");
    expect(
      venue.refusal("catalog.product:save", {
        id: ayran.id,
        version: ayran.version,
        is_alcohol: true,
      })
    ).toBe("CONFLICT");
    expect(
      venue.refusal("catalog.product:remove", {
        id: ayran.id,
        version: ayran.version,
      })
    ).toBe("CONFLICT");
  });
});

describe("the groups and the ready notes", () => {
  it("are the sales screen's tabs in their order", () => {
    const venue = openVenue();
    venue.product("Kebap", 40_000);
    const drinks = venue.save("catalog.group", { name: "İçecekler" });
    venue.product("Ayran", 4_000, { group: drinks.id });
    venue.save("catalog.group", { name: "Boş grup" });
    const tabs = (): string[] =>
      venue
        .call<SalesGrid>("catalog.sales-grid")
        .groups.map(({ name }) => name);
    expect(tabs()).toEqual(["İçecekler", "Yemekler"]);
    const later = venue.save("catalog.group", { sort: 5 }, drinks);
    expect(tabs()).toEqual(["Yemekler", "İçecekler"]);
    venue.save("catalog.group", { visible: false }, later);
    expect(tabs()).toEqual(["Yemekler"]);
    expect(venue.refusal("catalog.group:save", { name: "içecekler" })).toBe(
      "CONFLICT"
    );
    const remove = (name: string) => {
      const row = venue
        .rows("catalog.group", { search: name })
        .find((each) => each["name"] === name) as AnyRow;
      return venue.refusal("catalog.group:remove", {
        id: row.id,
        version: row.version,
      });
    };
    expect(remove("İçecekler")).toBe("CONFLICT");
    expect(remove("Boş grup")).toBeUndefined();
  });

  it("say a note once for every product, once more for a group", () => {
    const venue = openVenue();
    const note = venue.save("catalog.note", { text: "Buzsuz" });
    expect(venue.refusal("catalog.note:save", { text: "BUZSUZ" })).toBe(
      "CONFLICT"
    );
    venue.save("catalog.note", { text: "Buzsuz", group: venue.group() });
    venue.save("catalog.note", { text: "Bol buzlu" }, note);
    expect(
      venue
        .rows("catalog.note", { search: "buz" })
        .map((row) => [row["text"], row["group_name"]])
    ).toEqual([
      ["Bol buzlu", null],
      ["Buzsuz", "Yemekler"],
    ]);
  });
});
