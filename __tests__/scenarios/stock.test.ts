import type {
  CountDetail,
  GoodsRowView,
  OrderAnswer,
  OrderView,
  StockMovement,
  ToBuy,
  VarianceRow,
} from "@handijitcom/engine-restaurant";
import { describe, expect, it } from "vitest";

import { KG, larder } from "../support/larder";
import type { AnyRow } from "../support/restaurant";
import { TL } from "../support/shop";

const LIRA4 = 10_000;

describe("a dish that is sent", () => {
  it("takes its recipe off the stock once, given free or not (S01)", () => {
    const place = larder();
    const meat = place.material("Kıyma");
    const onion = place.material("Soğan");
    const kofte = place.product("Köfte", 300 * TL);
    place.receive([
      { material: meat.id, qty: 10 * KG, unitPrice: 500 * LIRA4 },
      { material: onion.id, qty: 5 * KG, unitPrice: 20 * LIRA4 },
    ]);
    place.recipe(kofte, [
      [meat, 1_800],
      [onion, 200, 1_000],
    ]);
    const { id, lines } = place.order({ product: kofte.id, qty: 3 * KG });
    expect(place.stock(meat)).toBe(10);
    place.send(id);
    expect(place.stock(meat)).toBe(9.46);
    // A tenth of the onion is peeled away.
    expect(place.stock(onion)).toBe(4.934);
    const line = lines[0]?.id as string;
    // One of the three is on the house: the materials are used all the same.
    const given = place.call<OrderAnswer>("orders.line.comp", {
      line,
      qty: KG,
      reason: { reasonId: place.reason("comp") },
    }).order;
    expect(place.stock(meat)).toBe(9.46);
    const gift = given.lines.find(({ isComp }) => isComp)?.id as string;
    // Not made after all: it goes back.
    const back = (one: string, qty: number, label: string) =>
      place.call("orders.line.void", {
        line: one,
        qty,
        reasonId: place.reason("void", label),
      });
    back(gift, KG, "Müşteri vazgeçti");
    expect(place.stock(meat)).toBe(9.64);
    // Not liked: it is thrown away, and the stock says so.
    back(line, KG, "Müşteri beğenmedi");
    expect(place.stock(meat)).toBe(9.64);
    back(line, KG, "Yanlış girildi");
    expect(place.stock(meat)).toBe(9.82);
    expect(place.stock(onion)).toBe(4.978);
    const { rows } = place.call<{ rows: StockMovement[] }>(
      "inventory.movements",
      { material: meat.id }
    );
    expect(rows.map(({ label, qty }) => [label, qty / KG])).toEqual([
      ["İptal", 0.18],
      ["Fire", -0.18],
      ["İptal", 0.18],
      ["İptal", 0.18],
      ["Satış", -0.54],
      ["Mal kabul", 10],
    ]);
  });

  it("takes a portion's share, an option's difference and what is made here (S03)", () => {
    const place = larder({ kind: "cafe" });
    const bean = place.material("Çekirdek");
    const milk = place.material("Süt", { unit: "lt" });
    const oat = place.material("Yulaf sütü", { unit: "lt" });
    const sugar = place.material("Şeker");
    const syrup = place.material("Vanilya şurubu", {
      unit: "lt",
      is_made: true,
    });
    place.recipe(syrup, [[sugar, KG]], { yield: 2 * KG });
    const options = place.save("catalog.option-group", {
      name: "Süt",
      max_select: 3,
      options: [
        { name: "Yulaf sütü", price_delta: 20 * TL, effect: "choose" },
        { name: "Şurup", price_delta: 10 * TL, effect: "add" },
        { name: "Sütsüz", effect: "remove" },
      ],
    });
    const latte = place.product("Latte", 0, {
      has_portions: true,
      portions: [
        { name: "Küçük", price: 100 * TL },
        { name: "Büyük", price: 130 * TL, factor: 15_000 },
      ],
      option_groups: [options.id],
    });
    place.recipe(latte, [
      [bean, 180],
      [milk, 2_000],
    ]);
    const [plant, sweet, without] = place
      .call<{ id: string }[]>("recipes.options", { group: options.id })
      .map(({ id }) => id) as [string, string, string];
    const deltas = (
      option: string,
      lines: readonly (readonly [AnyRow, number])[]
    ) =>
      place.call("recipes.option.save", {
        option,
        lines: lines.map(([material, qty]) => ({ material: material.id, qty })),
      });
    deltas(plant, [
      [oat, 2_000],
      [milk, -2_000],
    ]);
    deltas(sweet, [[syrup, 200]]);
    deltas(without, [[milk, -9_000]]);
    expect(place.call("recipes.options", { group: options.id })).toMatchObject([
      { lines: [{ name: "Yulaf sütü", unit: "lt" }, { qty: -2_000 }] },
      { lines: [{ name: "Vanilya şurubu" }] },
      {},
    ]);
    // Another window changed them after this one was opened: neither change is lost unseen.
    const said = (qty: number) => [{ material: syrup.id, qty }];
    expect(
      place.refused("recipes.option.save", {
        option: sweet,
        lines: said(300),
        before: said(100),
      })
    ).toMatch(/başka bir pencerede değişti/);
    expect(
      place.refused("recipes.option.save", {
        option: sweet,
        lines: said(300),
        before: [],
      })
    ).toMatch(/başka bir pencerede değişti/);
    place.call("recipes.option.save", {
      option: sweet,
      lines: said(200),
      before: said(200),
    });
    const [small, large] = place.dish(latte).portions.map(({ id }) => id);
    const { id } = place.order({
      product: latte.id,
      portion: large,
      options: [sweet],
    });
    place.order({ product: latte.id, portion: small, options: [plant] }, id);
    place.order({ product: latte.id, portion: small, options: [without] }, id);
    place.send(id);
    expect(place.stock(bean)).toBeCloseTo(-0.063);
    // 300 ml of the large one; oat milk takes the place of 200, and none is none.
    expect(place.stock(milk)).toBeCloseTo(-0.3);
    expect(place.stock(oat)).toBeCloseTo(-0.2);
    expect(place.stock(sugar)).toBeCloseTo(-0.01);
    expect(place.stock(syrup)).toBe(0);
    // The large one gets a recipe of its own.
    place.recipe(latte, [[bean, 360]], { portion: large });
    const more = place.order({ product: latte.id, portion: large });
    place.send(more.id);
    expect(place.stock(bean)).toBeCloseTo(-0.099);
    expect(place.stock(milk)).toBeCloseTo(-0.3);
    expect(place.dish(latte).recipes).toHaveLength(2);
  });

  it("takes a menu's dishes, and gives them back with a refund", () => {
    const place = larder({ kind: "fast_food" });
    const bun = place.material("Ekmek", { unit: "adet" });
    const burger = place.product("Burger", 200 * TL);
    const water = place.product("Su", 20 * TL);
    place.recipe(burger, [[bun, KG]]);
    place.call("recipes.resale", { product: water.id });
    const [bottle] = place.rows("inventory.material", { search: "Su" }) as [
      AnyRow,
    ];
    expect(bottle).toMatchObject({ unit: "adet", state: "enough" });
    const menu = place.save("catalog.menu", {
      name: "Menü",
      group: place.group(),
      price: 210 * TL,
      choices: [
        { part: "Ana", product: burger.id },
        { part: "İçecek", product: water.id },
      ],
    });
    const order = place.order({ product: menu.id, qty: 2 * KG });
    place.pay(order);
    expect([place.stock(bun), place.stock(bottle)]).toEqual([-2, -2]);
    place.call("billing.refund", {
      order: order.id,
      lines: [{ line: order.lines[0]?.id, qty: KG }],
      tender: place.tender("cash"),
      // Nothing is said of the stock: what was eaten stays eaten.
      reason: { reasonId: place.reason("refund", "Yanlış tahsilat") },
    });
    expect(place.stock(bun)).toBe(-2);
    place.call("billing.refund", {
      order: order.id,
      lines: [{ line: order.lines[0]?.id, qty: KG }],
      tender: place.tender("cash"),
      reason: { reasonId: place.reason("refund", "Müşteri beğenmedi") },
    });
    const { rows } = place.call<{ rows: StockMovement[] }>(
      "inventory.movements",
      { material: bun.id }
    );
    expect(rows.map(({ label }) => label)).toEqual(["Fire", "İptal", "Satış"]);
    // A second resale of the same name counts the same material.
    expect(place.refused("recipes.resale", { product: water.id })).toContain(
      "reçetesi var"
    );
  });
});

describe("a trace of a material", () => {
  it("is taken once it comes to something, and a fee takes nothing", () => {
    const place = larder();
    const saffron = place.material("Safran");
    const rice = place.product("Safranlı pilav", 100 * TL);
    // A tenth of the smallest quantity there is, for one plate.
    place.recipe(rice, [[saffron, 1]], { yield: 10 * KG });
    const left = () => place.detail(saffron).stock;
    place.send(place.order({ product: rice.id, qty: 3 * KG }).id);
    expect(left()).toBe(0);
    const guest = place.customer("Ayşe Yılmaz").id;
    const order = place.order({ product: rice.id, qty: 10 * KG }, null, {
      kind: "delivery",
      contactId: guest,
      delivery: { address: place.address(guest).id, fee: 25 * TL },
    });
    place.send(order.id);
    // The fee is a line that was sent, too.
    expect(order.lines).toHaveLength(2);
    expect(left()).toBe(-1);
    const line = order.lines[0]?.id;
    place.call("orders.line.void", {
      line,
      qty: KG,
      reasonId: place.reason("void", "Yanlış girildi"),
    });
    expect(left()).toBe(-1);
    place.call("orders.line.comp", {
      line,
      qty: KG,
      reason: { reasonId: place.reason("comp") },
    });
    expect(left()).toBe(-1);
  });
});

describe("what goes out of date", () => {
  it("is used by its day, and never after it (S20)", () => {
    const place = larder();
    const milk = place.material("Süt", { unit: "lt", expires: true });
    const pudding = place.product("Sütlaç", 100 * TL);
    place.recipe(pudding, [[milk, KG]]);
    expect(
      place.refused("inventory.receive", {
        lines: [{ material: milk.id, qty: KG, unitPrice: 0, vatRate: 100 }],
      })
    ).toContain("son kullanma tarihini yazın");
    const line = (qty: number, expiresOn: string) => ({
      material: milk.id,
      qty: qty * KG,
      unitPrice: 30 * LIRA4,
      expiresOn,
    });
    place.receive([line(2, "2026-12-25"), line(1, "2026-12-23")]);
    const lots = () =>
      place
        .detail(milk)
        .lots.map(({ expiresOn, isExpired, qty }) => [
          expiresOn,
          qty / KG,
          isExpired,
        ]);
    const sell = (qty: number): OrderView =>
      place.send(place.order({ product: pudding.id, qty: qty * KG }).id);
    const first = sell(2);
    expect(lots()).toEqual([["2026-12-25", 1, false]]);
    // What goes back goes back to the lots it came from.
    place.call("orders.line.void", {
      line: first.lines[0]?.id,
      reasonId: place.reason("void", "Yanlış girildi"),
    });
    expect(lots()).toEqual([
      ["2026-12-23", 1, false],
      ["2026-12-25", 2, false],
    ]);
    place.at("2026-12-24T12:00");
    expect(place.rows("inventory.material")[0]).toMatchObject({
      state: "expired",
      stock: 3 * KG,
    });
    // Three are ordered, two are fit to use: the order is not held up, the old one stays.
    const third = sell(3);
    expect(lots()).toEqual([["2026-12-23", 1, true]]);
    place.call("orders.line.void", {
      line: third.lines[0]?.id,
      reasonId: place.reason("void", "Yanlış girildi"),
    });
    expect(place.stock(milk)).toBe(3);
    const [old] = place.detail(milk).lots;
    const [reason] = place.call<[{ id: string }]>("inventory.reasons");
    const waste = (qty: number, lot?: string) => ({
      material: milk.id,
      qty: qty * KG,
      reason: reason.id,
      ...(lot === undefined ? {} : { lot }),
    });
    expect(place.refused("inventory.waste", waste(2, old?.id))).toBe(
      "Süt: stokta 1 lt var."
    );
    place.call("inventory.waste", waste(1, old?.id));
    expect(lots()).toEqual([["2026-12-25", 2, false]]);
    // Too many on the shelf go to the lot that lasts longest, too few off the first.
    const adjust = (stock: number) =>
      place.call("inventory.adjust", { material: milk.id, stock: stock * KG });
    adjust(3);
    adjust(1);
    expect(lots()).toEqual([["2026-12-25", 1, false]]);
    const yogurt = place.material("Yoğurt", { expires: true });
    expect(
      place.refused("inventory.adjust", { material: yogurt.id, stock: KG })
    ).toContain("önce mal kabul yazın");
  });
});

describe("goods from a supplier", () => {
  it("are the only thing that makes a debt to one", () => {
    const place = larder();
    const oil = place.material("Ayçiçek yağı", {
      unit: "lt",
      critical: 10 * KG,
      packs: [{ name: "Teneke", factor: 18 * KG }],
    });
    const supplier = place.save("party.contact", {
      name: "Toptancı Veli",
      kind: "supplier",
    });
    const debt = () =>
      place.call<{ balance: number }>("party.account.state", {
        contact: supplier.id,
      }).balance;
    const came = {
      supplier: supplier.id,
      docNo: "ABC-1",
      lines: [
        {
          material: oil.id,
          pack: "Teneke",
          qty: 2 * KG,
          unitPrice: 900 * LIRA4,
          vatRate: 1_000,
        },
      ],
    };
    const goods = place.receive(came.lines, came);
    expect(goods).toMatchObject({
      supplier: "Toptancı Veli",
      total: 1_980 * TL,
      isPaid: false,
      lines: [{ unit: "Teneke", returnable: 2 * KG, amount: 1_800 * TL }],
    });
    expect(place.detail(oil)).toMatchObject({
      stock: 36 * KG,
      cost: 50 * LIRA4,
      value: 1_800 * TL,
    });
    expect(debt()).toBe(-1_980 * TL);
    expect(place.refused("inventory.receive", came)).toContain(
      "daha önce girilmiş"
    );
    const send = (qty: number) => ({
      goods: goods.id,
      lines: [{ line: goods.lines[0]?.id, qty: qty * KG }],
    });
    const { id: back } = place.call<{ id: string }>(
      "inventory.goods.return",
      send(1)
    );
    expect(place.stock(oil)).toBe(18);
    expect(debt()).toBe(-990 * TL);
    expect(place.refused("inventory.goods.return", send(2))).toBe(
      "Ayçiçek yağı: en çok 1 Teneke iade edilir."
    );
    const take = (id: string) => ({ goods: id, reason: "Yanlış girildi" });
    expect(place.refused("inventory.goods.reverse", take(goods.id))).toContain(
      "önce iadeyi"
    );
    expect(
      place.call("inventory.goods.detail", { goods: goods.id })
    ).toMatchObject({ returns: [{ id: back, total: 990 * TL }] });
    place.call("inventory.goods.reverse", take(back));
    place.call("inventory.goods.reverse", take(goods.id));
    expect(debt()).toBe(0);
    expect(place.stock(oil)).toBe(0);
    expect(place.refused("inventory.goods.reverse", take(goods.id))).toContain(
      "zaten geri alınmış"
    );
    expect(place.refused("inventory.goods.return", send(1))).toContain(
      "iade yapılmaz"
    );
    // The number is free again.
    expect(place.receive(came.lines, came).docNo).toBe("ABC-1");
    const { rows, total } = place.call<{ rows: GoodsRowView[]; total: number }>(
      "inventory.goods",
      { search: "veli", supplier: supplier.id, material: oil.id }
    );
    expect(total).toBe(3);
    expect(rows.filter(({ isReversed }) => isReversed)).toHaveLength(2);
    expect(place.call("inventory.goods", { search: "yok" })).toMatchObject({
      total: 0,
      rows: [],
    });
  });

  it("may be paid at once, from a supplier or from the market", () => {
    const place = larder();
    const tomato = place.material("Domates");
    const supplier = place.save("party.contact", {
      name: "Manav",
      kind: "supplier",
    });
    place.call("treasury.entry", {
      kind: "cash_in",
      tender: place.tender("cash"),
      amount: 1_000 * TL,
      description: "Açılış",
    });
    const line = {
      material: tomato.id,
      qty: 10 * KG,
      unitPrice: 303_000,
      vatRate: 100,
    };
    const paid = { pricesIncludeVat: true, tender: place.tender("cash") };
    const one = place.receive([line], { ...paid, supplier: supplier.id });
    expect(one).toMatchObject({ isPaid: true, total: 303 * TL });
    expect(place.detail(tomato).cost).toBe(300_000);
    expect(place.till().cash).toBe(697 * TL);
    expect(
      place.call("party.account.state", { contact: supplier.id })
    ).toMatchObject({ balance: 0 });
    const two = place.receive([{ ...line, vatRate: 0 }], paid);
    expect(two).toMatchObject({ supplier: null, total: 303 * TL });
    expect(place.till().cash).toBe(394 * TL);
    expect(
      place.refused("inventory.goods.return", {
        goods: two.id,
        lines: [{ line: two.lines[0]?.id, qty: KG }],
      })
    ).toContain("Tedarikçisi yazılmamış");
    place.call("inventory.goods.reverse", { goods: two.id, reason: "Yanlış" });
    place.call("inventory.goods.reverse", { goods: one.id, reason: "Yanlış" });
    expect(place.till().cash).toBe(1_000 * TL);
    expect(
      place.refused("inventory.receive", {
        lines: [line],
        tender: place.tender("credit"),
      })
    ).toContain("ödenmez");
    expect(
      place.refused("inventory.receive", { lines: [line], date: "2026-12-23" })
    ).toContain("ileri bir tarihe");
    expect(
      place.refused("inventory.receive", {
        lines: [{ ...line, pack: "Kasa" }],
      })
    ).toContain("“Kasa” birimi yok");
  });

  it("takes the VAT as the supplier's invoice has it, into the cost and the debt", () => {
    const place = larder();
    const oil = place.material("Yağ");
    const supplier = place.save("party.contact", {
      name: "Toptancı",
      kind: "supplier",
    });
    const line = { material: oil.id, qty: 10 * KG, vatRate: 100 };
    const beside = {
      vatCorrections: [{ rate: 100, difference: 5, base: 300 * TL }],
    };
    expect(
      place.receive([{ ...line, unitPrice: 30 * LIRA4 }], {
        ...beside,
        supplier: supplier.id,
      })
    ).toMatchObject({
      subtotal: 300 * TL,
      taxes: [{ rate: 100, base: 300 * TL, vat: 305 }],
      total: 303 * TL + 5,
      lines: [{ amount: 300 * TL }],
    });
    expect(place.detail(oil).cost).toBe(30 * LIRA4);
    expect(
      place.call("party.account.state", { contact: supplier.id })
    ).toMatchObject({ balance: -(303 * TL + 5) });
    // Prices with their VAT stay as written, so what the goods cost gives the difference.
    expect(
      place.receive(
        [
          { ...line, unitPrice: 303_000 },
          { ...line, unitPrice: 5 * LIRA4, vatRate: 0 },
        ],
        { ...beside, pricesIncludeVat: true }
      )
    ).toMatchObject({
      supplier: null,
      subtotal: 34_995 + 0,
      taxes: [
        { rate: 0, base: 50 * TL, vat: 0 },
        { rate: 100, base: 29_995, vat: 305 },
      ],
      total: 353 * TL,
    });
  });

  it("may be paid by transfer, with a note on the paper", () => {
    const place = larder();
    const egg = place.material("Yumurta", { unit: "adet" });
    const supplier = place.save("party.contact", {
      name: "Çiftlik",
      kind: "supplier",
    });
    const goods = place.receive(
      [{ material: egg.id, qty: 30 * KG, unitPrice: 5 * LIRA4, vatRate: 0 }],
      {
        supplier: supplier.id,
        tender: place.tender("transfer"),
        note: "Kapıda teslim",
      }
    );
    expect(goods).toMatchObject({
      isPaid: true,
      note: "Kapıda teslim",
      total: 150 * TL,
    });
    expect(place.till().cash).toBe(0);
    expect(
      place.refused("inventory.goods.return", {
        goods: goods.id,
        lines: [{ line: goods.lines[0]?.id, qty: 31 * KG }],
      })
    ).toBe("Yumurta: en çok 30 adet iade edilir.");
  });

  it("send back only what is there", () => {
    const place = larder();
    const flour = place.material("Un");
    const supplier = place.save("party.contact", {
      name: "Değirmen",
      kind: "supplier",
    });
    const goods = place.receive(
      [{ material: flour.id, qty: 5 * KG, vatRate: 0 }],
      { supplier: supplier.id }
    );
    place.call("inventory.adjust", { material: flour.id, stock: KG });
    const back = (line: string) => ({
      goods: goods.id,
      lines: [{ line, qty: 2 * KG }],
    });
    expect(
      place.refused(
        "inventory.goods.return",
        back(goods.lines[0]?.id as string)
      )
    ).toBe("Un: stokta 1 kg var.");
    expect(place.refused("inventory.goods.return", back("yok"))).toBe(
      "Satır bulunamadı."
    );
    for (const [channel, input] of [
      ["inventory.goods.detail", { goods: "yok" }],
      ["inventory.goods.reverse", { goods: "yok", reason: "Yanlış" }],
    ] as const)
      expect(place.refused(channel, input)).toBe("Mal kabul bulunamadı.");
  });
});

describe("a material's card", () => {
  it("keeps what its movements and its recipes stand on", () => {
    const place = larder();
    const salt = place.material("Tuz", { critical: KG });
    const sauce = place.material("Sos", { is_made: true });
    const dough = place.material("Hamur", { is_made: true });
    const soup = place.product("Çorba", 100 * TL);
    place.recipe(sauce, [[salt, KG]]);
    place.recipe(soup, [[sauce, 1_000]]);
    const refuse = (row: AnyRow, values: object): string =>
      place.refused("inventory.material:save", {
        id: row.id,
        version: row.version,
        ...values,
      });
    expect(refuse(salt, { is_made: true })).toContain("sonradan değişmez");
    expect(refuse(salt, { unit: "lt" })).toContain("“Sos” reçetesinde");
    expect(refuse(salt, { name: "SOS" })).toBe("Bu adla bir malzeme var.");
    expect(
      place.refused("inventory.material:remove", {
        id: salt.id,
        version: salt.version,
      })
    ).toContain("“Sos” reçetesinde kullanılıyor");
    const stocked = place.material("Pirinç");
    place.call("inventory.adjust", { material: stocked.id, stock: KG });
    expect(refuse(stocked, { expires: true })).toContain("önce stoğu sıfırla");
    expect(
      place.save(
        "inventory.material",
        { critical: 2 * KG, packs: [{ name: "Çuval", factor: 25 * KG }] },
        place.rows("inventory.material", { search: "pirinç" })[0]
      )
    ).toMatchObject({ critical: 2 * KG, stock: KG, state: "critical" });
    expect(place.detail(stocked)).toMatchObject({
      critical: 2 * KG,
      packs: [{ name: "Çuval" }],
    });
    expect(place.detail(sauce)).toMatchObject({
      isMade: true,
      critical: null,
      usedIn: [{ name: "Çorba", isMaterial: false }],
    });
    expect(place.detail(salt).usedIn).toMatchObject([{ isMaterial: true }]);
    for (const [channel, input] of [
      ["inventory.adjust", { material: sauce.id, stock: KG }],
      [
        "inventory.receive",
        { lines: [{ material: sauce.id, qty: 1, unitPrice: 0, vatRate: 0 }] },
      ],
    ] as const)
      expect(place.refused(channel, input)).toContain("stoğu tutulmaz");
    expect(place.refused("inventory.detail", { material: "yok" })).toBe(
      "Malzeme bulunamadı."
    );
    expect(place.call("inventory.states")).toEqual({
      expired: 0,
      out: 1,
      critical: 1,
      enough: 0,
      made: 2,
    });
    place.call("inventory.material:remove", {
      id: dough.id,
      version: dough.version,
    });
    expect(place.rows("inventory.material")).toHaveLength(3);
    place.undo();
    expect(place.rows("inventory.material")).toHaveLength(4);
    const fresh = place.material("Yeni");
    place.undo();
    expect(place.refused("inventory.detail", { material: fresh.id })).toBe(
      "Malzeme bulunamadı."
    );
  });

  it("is known again by its name, and comes back from the bin", () => {
    const place = larder();
    const salt = place.material("Tuz");
    const load = (name: string) =>
      place.answer<{ batchId: number }>("inventory.material:import-commit", {
        fileName: "malzeme.xlsx",
        rows: [[name, "kg"]],
        mapping: { name: 0, unit: 1 },
      }).batchId;
    load("Tuz");
    expect(place.rows("inventory.material")).toHaveLength(1);
    const batch = load("Nane");
    expect(place.rows("inventory.material")).toHaveLength(2);
    place.answer("inventory.material:import-undo", batch);
    // What it was loaded with leaves the stock with it.
    const { batchId } = place.answer<{ batchId: number }>(
      "inventory.material:import-commit",
      {
        fileName: "stok.xlsx",
        rows: [["Karabiber", "kg", "3,5"]],
        mapping: { name: 0, unit: 1, opening: 2 },
      }
    );
    const [pepper] = place.rows("inventory.material") as [AnyRow];
    expect(place.stock(pepper)).toBe(3.5);
    place.answer("inventory.material:import-undo", batchId);
    const [row] = place.rows("inventory.material") as [AnyRow];
    expect(row.id).toBe(salt.id);
    place.call("inventory.material:remove", {
      id: row.id,
      version: row.version,
    });
    expect(
      place.call("inventory.material:restore", {
        id: row.id,
        version: row.version + 1,
      })
    ).toMatchObject({ name: "Tuz", unit: "kg" });
  });

  it("is put right by hand, and that is taken back", () => {
    const place = larder();
    const rice = place.material("Pirinç", { purchase_price: 60 * LIRA4 });
    const set = (stock: number) => ({ material: rice.id, stock: stock * KG });
    place.call("inventory.adjust", { ...set(8), note: "Raf sayıldı" });
    place.call("inventory.adjust", set(5));
    expect(place.refused("inventory.adjust", set(5))).toBe("Stok zaten 5 kg.");
    const rows = () =>
      place.call<{ rows: StockMovement[] }>("inventory.movements", {
        material: rice.id,
      }).rows;
    const [last, first] = rows() as [StockMovement, StockMovement];
    expect(first).toMatchObject({ note: "Raf sayıldı", canReverse: true });
    place.call("inventory.entry.reverse", { movement: last.id });
    expect(place.stock(rice)).toBe(8);
    expect(rows()[0]).toMatchObject({
      label: "Stok düzeltme (geri alındı)",
      canReverse: false,
    });
    expect(
      place.refused("inventory.entry.reverse", { movement: last.id })
    ).toBe("Bu hareket zaten geri alınmış.");
    const goods = place.receive([{ material: rice.id, qty: KG }]);
    expect(goods.lines).toHaveLength(1);
    expect(
      place.refused("inventory.entry.reverse", { movement: rows()[0]?.id })
    ).toContain("kendi kaydından");
  });
});

describe("a count", () => {
  it("finds what the recipes do not explain (S07)", () => {
    const place = larder();
    const meat = place.material("Et");
    const oil = place.material("Yağ", { unit: "lt" });
    place.material("Tuz");
    const doner = place.product("Döner", 250 * TL);
    place.receive([
      { material: meat.id, qty: 20 * KG, unitPrice: 400 * LIRA4 },
      { material: oil.id, qty: 5 * KG, unitPrice: 50 * LIRA4 },
    ]);
    place.recipe(doner, [[meat, 1_500]]);
    for (const day of [22, 23, 24])
      for (let sold = 0; sold < 2; sold += 1) {
        place.at(`2026-12-${String(day)}T13:00`);
        place.pay(place.order({ product: doner.id, qty: 5 * KG }));
      }
    const [reason] = place.call<{ id: string }[]>("inventory.reasons");
    place.call("inventory.waste", {
      material: meat.id,
      qty: KG,
      reason: reason?.id,
    });
    const { id } = place.call<{ id: string }>("inventory.count.start");
    expect(place.call<{ id: string }>("inventory.count.start").id).toBe(id);
    const count = (material: AnyRow, counted: number | null) =>
      place.call<CountDetail>("inventory.count.set", {
        count: id,
        material: material.id,
        counted: counted === null ? null : counted * KG,
      });
    expect(place.refused("inventory.count.post", { count: id })).toContain(
      "en az bir malzeme"
    );
    count(meat, 13.5);
    // What is sold after it was counted is no difference.
    place.pay(place.order({ product: doner.id }));
    count(oil, 7);
    count(oil, null);
    count(oil, null);
    count(oil, 5);
    const open = count(oil, 6);
    expect(open).toMatchObject({
      counted: 2,
      short: -400 * TL,
      over: 50 * TL,
      lines: [
        { name: "Et", expected: 14.5 * KG, difference: -KG, value: -400 * TL },
        { name: "Tuz", counted: null },
        { name: "Yağ", difference: KG },
      ],
    });
    const done = place.call<CountDetail>("inventory.count.post", { count: id });
    expect(done.lines).toHaveLength(2);
    expect([place.stock(meat), place.stock(oil)]).toEqual([13.35, 6]);
    expect(
      place.call<readonly VarianceRow[]>("recipes.variance", {
        from: "2026-12-22",
        to: "2026-12-24",
      })
    ).toEqual([
      {
        id: meat.id,
        name: "Et",
        unit: "kg",
        planned: 46_500,
        waste: KG,
        missing: KG,
        actual: 66_500,
        value: 400 * TL,
      },
      expect.objectContaining({ name: "Yağ", planned: 0, missing: -KG }),
    ]);
    expect(place.refused("inventory.count.post", { count: id })).toBe(
      "Bu sayım kapanmış."
    );
    place.call("inventory.count.reverse", { count: id });
    expect(place.stock(meat)).toBe(14.35);
    expect(place.refused("inventory.count.reverse", { count: id })).toContain(
      "Yalnız tamamlanan"
    );
    const next = place.call<{ id: string }>("inventory.count.start");
    place.call("inventory.count.cancel", { count: next.id });
    expect(place.call("inventory.count.list", {})).toMatchObject({
      total: 2,
      rows: [
        { status: "cancelled", counted: 0 },
        { status: "reversed", counted: 2 },
      ],
    });
    expect(place.refused("inventory.count.detail", { count: "yok" })).toBe(
      "Sayım bulunamadı."
    );
  });

  it("writes nothing where the shelf agrees", () => {
    const place = larder();
    const tea = place.material("Çay");
    place.receive([{ material: tea.id, qty: 2 * KG }]);
    const { id } = place.call<{ id: string }>("inventory.count.start");
    place.call("inventory.count.set", {
      count: id,
      material: tea.id,
      counted: 2 * KG,
    });
    place.call("inventory.count.post", { count: id });
    expect(
      place.call("inventory.movements", { material: tea.id })
    ).toMatchObject({ total: 1, rows: [{ label: "Mal kabul" }] });
  });

  it("says what is to be bought", () => {
    const place = larder();
    const cheese = place.material("Peynir", {
      critical: 5 * KG,
      purchase_price: 200 * LIRA4,
    });
    const olive = place.material("Zeytin", { critical: 2 * KG });
    place.material("Tuz", { critical: 0 });
    const toast = place.product("Tost", 80 * TL);
    place.recipe(toast, [[cheese, KG]]);
    const supplier = place.save("party.contact", {
      name: "Mandıra",
      kind: "supplier",
    });
    place.receive(
      [{ material: cheese.id, qty: 6 * KG, unitPrice: 200 * LIRA4 }],
      { supplier: supplier.id }
    );
    place.receive([{ material: olive.id, qty: 3 * KG }]);
    place.pay(place.order({ product: toast.id, qty: 2 * KG }));
    expect(place.call<readonly ToBuy[]>("inventory.toBuy")).toMatchObject([
      {
        name: "Peynir",
        stock: 4 * KG,
        weekly: 2 * KG,
        suggested: 3 * KG,
        supplier: "Mandıra",
        amount: 600 * TL,
      },
      { name: "Tuz", supplier: null, suggested: 0 },
    ]);
    // Nobody sells half a bottle.
    place.material("Ayran şişe", { unit: "adet", critical: 25_000 });
    expect(place.call<readonly ToBuy[]>("inventory.toBuy")).toContainEqual(
      expect.objectContaining({ name: "Ayran şişe", suggested: 3 * KG })
    );
  });
});

describe("a recipe", () => {
  it("says what a dish costs, and where nothing is known", () => {
    const place = larder();
    const flour = place.material("Un", { purchase_price: 20 * LIRA4 });
    const cheese = place.material("Kaşar", { purchase_price: 300 * LIRA4 });
    const dough = place.material("Hamur", { is_made: true });
    place.recipe(dough, [[flour, KG]], { yield: 16_000 });
    const pide = place.product("Pide", 220 * TL);
    const free = place.product("İkram çay", 0);
    place.product("Ayran", 40 * TL);
    place.recipe(pide, [
      [dough, 2_000],
      [cheese, 1_000, 1_000],
    ]);
    place.recipe(free, [[flour, 10]]);
    expect(place.dish(pide)).toMatchObject({
      unit: null,
      recipes: [
        {
          lines: [
            { name: "Hamur", cost: 250 },
            { name: "Kaşar", cost: 3_300 },
          ],
        },
      ],
      portions: [{ price: 220 * TL, cost: 3_550, ratio: 1_775 }],
    });
    expect(place.dish(dough)).toMatchObject({ unit: "kg", portions: [] });
    const list = (input: object = {}) =>
      place
        .call<{ rows: { name: string; ratio: number | null }[] }>(
          "recipes.list",
          input
        )
        .rows.map(({ name }) => name);
    expect(list()).toEqual(["Ayran", "İkram çay", "Pide"]);
    expect(list({ sort: "ratio" })[0]).toBe("Pide");
    expect(list({ show: "missing" })).toEqual(["Ayran"]);
    expect(list({ show: "known", search: "pıde" })).toEqual(["Pide"]);
    expect(place.rows("recipes.recipe")).toHaveLength(3);
    expect(place.refused("recipes.of", { product: "yok" })).toBe(
      "Ürün bulunamadı."
    );
  });

  it("is not of itself, of a bought thing or written twice", () => {
    const place = larder();
    const flour = place.material("Un");
    const dough = place.material("Hamur", { is_made: true });
    const filling = place.material("Harç", { is_made: true });
    place.recipe(filling, [[dough, KG]]);
    const refuse = (product: AnyRow, material: AnyRow): string =>
      place.refused("recipes.recipe:save", {
        product: product.id,
        lines: [{ material: material.id, qty: KG }],
      });
    expect(refuse(dough, filling)).toContain("Harç bunun içinde");
    expect(refuse(dough, dough)).toContain("Hamur bunun içinde");
    expect(refuse(flour, dough)).toContain("reçetesi olmaz");
    expect(refuse(filling, flour)).toContain("reçetesi var");
    // Made here, its recipe not written yet: nothing is known of it.
    const pie = place.product("Börek", 100 * TL);
    place.recipe(pie, [[dough, KG]]);
    expect(place.dish(pie).portions[0]).toMatchObject({ cost: null });
    place.pay(place.order({ product: pie.id }));
    expect(
      place.refused("recipes.option.save", {
        option: pie.id,
        lines: [
          { material: flour.id, qty: 1 },
          { material: flour.id, qty: 2 },
        ],
      })
    ).toContain("iki kez");
  });
});

describe("the store room's papers", () => {
  it("print the count, the recipe and what is to be bought", () => {
    const place = larder();
    const rice = place.material("Pirinç", {
      critical: KG,
      purchase_price: 60 * LIRA4,
    });
    const broth = place.material("Et suyu", { unit: "lt", is_made: true });
    const pilaf = place.product("Pilav", 90 * TL, {
      has_portions: true,
      portions: [
        { name: "Tam", price: 90 * TL },
        { name: "Yarım", price: 50 * TL, factor: 5_000 },
      ],
    });
    place.recipe(broth, [[rice, 100]], { yield: 5 * KG });
    place.recipe(pilaf, [
      [rice, 1_500, 500],
      [broth, 2_000],
    ]);
    place.recipe(pilaf, [[rice, 800]], {
      portion: place.dish(pilaf).portions[1]?.id,
    });
    const paper = (output: string, record: string) =>
      place.call<{ title: string; html: string }>("outputs.render", {
        output,
        record,
      });
    const card = paper("recipe-card", pilaf.id);
    expect(card.title).toBe("Reçete · Pilav");
    for (const said of ["150 g", "%5", "200 ml", "Yarım · Çıkan miktar: 1"])
      expect(card.html).toContain(said);
    expect(card.html).toContain("Fire");
    // Nothing is lost of the broth: no empty column.
    expect(paper("recipe-card", broth.id).html).toContain("5 lt");
    expect(paper("recipe-card", broth.id).html).not.toContain("Fire");
    const { id } = place.call<{ id: string }>("inventory.count.start");
    expect(paper("count-sheet", id).html).toContain("................");
    place.call("inventory.count.set", {
      count: id,
      material: rice.id,
      counted: 2 * KG,
    });
    expect(paper("count-sheet", id).html).toContain("2 kg");
    place.call("inventory.count.post", { count: id });
    expect(paper("count-sheet", id).html).toMatch(/Fazla çıkan.*120,00/s);
    place.call("inventory.adjust", { material: rice.id, stock: 0 });
    const toBuy = paper("to-buy", "2026-12-23").html;
    expect(toBuy).toMatch(/Pirinç.*1 kg/s);
    // The paper says how its last column is reckoned, and nothing of orders when there are none.
    expect(toBuy).toContain("Son 7 günde kullanılan");
    expect(toBuy).not.toContain("Siparişte");
  });
});
