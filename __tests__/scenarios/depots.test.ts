// More than one depot: what is kept where, what is carried between them and what each count finds.
import type {
  CountDetail,
  CountRowView,
  StockMovement,
} from "@handijitcom/engine-restaurant";
import { describe, expect, it } from "vitest";

import { KG, larder } from "../support/larder";
import type { Larder } from "../support/larder";
import type { AnyRow } from "../support/restaurant";
import { TL } from "../support/shop";

const LIRA4 = 10_000;

const depots = () => {
  const place = larder();
  const [main] = place.rows("inventory.warehouse") as [AnyRow];
  const cold = place.save("inventory.warehouse", { name: "Soğuk oda" });
  return { place, main, cold };
};
const places = (place: Larder, material: AnyRow) =>
  place.detail(material).places.map(({ name, qty }) => [name, qty / KG]);

describe("depots", () => {
  it("are one until another is opened, and nobody is asked which", () => {
    const place = larder();
    const [main] = place.rows("inventory.warehouse") as [AnyRow];
    expect(main).toMatchObject({ name: "Depo", is_main: true, active: true });
    const { id } = place.call<{ id: string }>("inventory.count.start");
    expect(
      place.call<CountDetail>("inventory.count.detail", { count: id }).place
    ).toBeNull();
    expect(
      place.refused("inventory.warehouse:remove", {
        id: main.id,
        version: main.version,
      })
    ).toContain("Ana depo kaldırılmaz");
    const renamed = place.save("inventory.warehouse", {
      id: main.id,
      version: main.version,
      name: "Kiler",
    });
    expect(renamed).toMatchObject({ name: "Kiler", is_main: true });
  });

  it("keep a material: dishes take it from its own, and what is voided goes back there", () => {
    const { cold, main, place } = depots();
    const meat = place.material("Kıyma", { warehouse: cold.id });
    const kofte = place.product("Köfte", 300 * TL);
    place.recipe(kofte, [[meat, KG]]);
    const goods = place.receive([
      { material: meat.id, qty: 10 * KG, unitPrice: 500 * LIRA4 },
    ]);
    expect(goods.lines[0]?.place).toBe("Soğuk oda");
    const order = place.order({ product: kofte.id, qty: 3 * KG });
    place.send(order.id);
    expect(places(place, meat)).toEqual([
      ["Soğuk oda", 7],
      ["Depo", 0],
    ]);
    // Its depot is another one now; what was taken goes back where it was.
    const card = place.rows("inventory.material")[0] as AnyRow;
    place.save("inventory.material", {
      id: card.id,
      version: card.version,
      warehouse: main.id,
    });
    place.call("orders.line.void", {
      line: order.lines[0]?.id,
      reasonId: place.reason("void", "Yanlış girildi"),
    });
    expect(places(place, meat)).toEqual([
      ["Depo", 0],
      ["Soğuk oda", 10],
    ]);
  });

  it("send a material to one another, lot by lot, and take it back", () => {
    const { cold, main, place } = depots();
    const milk = place.material("Süt", { unit: "lt", expires: true });
    const line = (qty: number, expiresOn: string) => ({
      material: milk.id,
      qty: qty * KG,
      unitPrice: 30 * LIRA4,
      expiresOn,
    });
    place.receive([line(2, "2026-12-25"), line(1, "2026-12-24")], {
      warehouse: main.id,
    });
    const carry = (qty: number, from = main.id, to = cold.id) => ({
      material: milk.id,
      from,
      to,
      qty: qty * KG,
    });
    expect(
      place.refused("inventory.transfer", carry(1, main.id, main.id))
    ).toBe("Çıkış ve giriş deposu aynı olamaz.");
    expect(place.refused("inventory.transfer", carry(1, main.id, "yok"))).toBe(
      "Depo bulunamadı."
    );
    expect(place.refused("inventory.transfer", carry(9))).toBe(
      "Süt: stokta 3 lt var."
    );
    const value = place.detail(milk).value;
    place.call("inventory.transfer", carry(2));
    expect(place.detail(milk).value).toBe(value);
    const lots = () =>
      place
        .detail(milk)
        .lots.map(({ expiresOn, place: at, qty }) => [expiresOn, at, qty / KG]);
    expect(lots()).toEqual([
      ["2026-12-24", "Soğuk oda", 1],
      ["2026-12-25", "Depo", 1],
      ["2026-12-25", "Soğuk oda", 1],
    ]);
    const { rows } = place.call<{ rows: StockMovement[] }>(
      "inventory.movements",
      { material: milk.id }
    );
    expect(rows.slice(0, 4).map(({ label, place: at }) => [label, at])).toEqual(
      expect.arrayContaining([
        ["Depoya giriş", "Soğuk oda"],
        ["Depodan çıkış", "Depo"],
      ])
    );
    place.call("inventory.entry.reverse", { movement: rows[0]?.id });
    expect(places(place, milk)).toEqual([
      ["Depo", 3],
      ["Soğuk oda", 0],
    ]);
  });

  it("are counted, corrected and thrown away from one by one", () => {
    const { cold, main, place } = depots();
    const flour = place.material("Un");
    const meat = place.material("Kıyma", { warehouse: cold.id });
    place.receive([
      { material: flour.id, qty: 10 * KG, unitPrice: 20 * LIRA4 },
      { material: meat.id, qty: 5 * KG, unitPrice: 500 * LIRA4 },
    ]);
    place.call("inventory.transfer", {
      material: flour.id,
      from: main.id,
      to: cold.id,
      qty: 4 * KG,
    });
    const start = (warehouse?: string) =>
      place.call<{ id: string }>("inventory.count.start", { warehouse }).id;
    const first = start(main.id);
    const second = start(cold.id);
    expect(start(cold.id)).toBe(second);
    const names = (count: string) =>
      place
        .call<CountDetail>("inventory.count.detail", { count })
        .lines.map(({ expected, name }) => [name, expected / KG]);
    expect(names(first)).toEqual([["Un", 6]]);
    expect(names(second)).toEqual([
      ["Kıyma", 5],
      ["Un", 4],
    ]);
    place.call("inventory.count.set", {
      count: second,
      material: flour.id,
      counted: 3 * KG,
    });
    const posted = place.call<CountDetail>("inventory.count.post", {
      count: second,
    });
    expect(posted).toMatchObject({ place: "Soğuk oda", short: -20 * TL });
    expect(
      place
        .call<{ rows: CountRowView[] }>("inventory.count.list", {})
        .rows.map(({ place: at }) => at)
        .toSorted()
    ).toEqual(["Depo", "Soğuk oda"]);
    expect(places(place, flour)).toEqual([
      ["Depo", 6],
      ["Soğuk oda", 3],
    ]);
    place.call("inventory.adjust", {
      material: flour.id,
      warehouse: cold.id,
      stock: 5 * KG,
    });
    const [reason] = place.call<[{ id: string }]>("inventory.reasons");
    place.call("inventory.waste", {
      material: flour.id,
      warehouse: cold.id,
      reason: reason.id,
      qty: KG,
    });
    expect(places(place, flour)).toEqual([
      ["Depo", 6],
      ["Soğuk oda", 4],
    ]);
  });

  it("are closed when nothing is kept in them", () => {
    const { cold, main, place } = depots();
    expect(
      place.refused("inventory.warehouse:save", { name: "soğuk oda" })
    ).toBe("Bu adla bir depo var.");
    const meat = place.material("Kıyma", { warehouse: cold.id });
    place.receive([{ material: meat.id, qty: KG }]);
    const close = { id: cold.id, version: cold.version, active: false };
    expect(place.refused("inventory.warehouse:save", close)).toContain(
      "tutulan malzeme var"
    );
    const card = place.rows("inventory.material")[0] as AnyRow;
    place.save("inventory.material", {
      id: card.id,
      version: card.version,
      warehouse: main.id,
    });
    expect(place.refused("inventory.warehouse:save", close)).toContain(
      "önce başka depoya aktarın"
    );
    place.call("inventory.transfer", {
      material: meat.id,
      from: cold.id,
      to: main.id,
      qty: KG,
    });
    expect(place.save("inventory.warehouse", close)).toMatchObject({
      active: false,
    });
    expect(places(place, meat)).toEqual([["Depo", 1]]);
    const spare = place.save("inventory.warehouse", { name: "Bodrum" });
    place.call("inventory.warehouse:remove", {
      id: spare.id,
      version: spare.version,
    });
    expect(place.rows("inventory.warehouse").map(({ name }) => name)).toEqual([
      "Depo",
      "Soğuk oda",
    ]);
  });
});

describe("what there is at the start", () => {
  it("is written with a new material, once", () => {
    const place = larder();
    const rice = place.material("Pirinç", {
      opening: 5 * KG,
      purchase_price: 40 * LIRA4,
    });
    expect(place.detail(rice)).toMatchObject({
      stock: 5 * KG,
      value: 200 * TL,
    });
    expect(
      place.refused("inventory.material:save", {
        id: rice.id,
        version: rice.version,
        opening: KG,
      })
    ).toContain("yalnız yeni malzemede");
    expect(
      place.refused("inventory.material:save", {
        name: "Krema",
        expires: true,
        opening: KG,
      })
    ).toContain("mal kabul ile");
  });
});
