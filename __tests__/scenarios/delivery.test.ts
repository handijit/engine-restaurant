// Slice 5: the orders that leave the place and the couriers' accounts.
import type {
  DeliveryDetail,
  DeliveryView,
  OrderAnswer,
  OrderDetail,
  OrderView,
} from "@handijitcom/engine-restaurant";
import { describe, expect, it } from "vitest";

import type { AnyRow } from "../support/restaurant";
import { shop, TL } from "../support/shop";

/** The world's clock runs on by milliseconds. */
const minute = (at: string): unknown => expect.stringContaining(at);

describe("An order that is brought", () => {
  it("finds its zone by the neighbourhood, with its fee as a line of its own", () => {
    const place = shop();
    const { id: contact } = place.customer("Ayşe Yılmaz");
    const { id: address } = place.address(contact, " MODA ", {
      access_note: "Zil 3",
    });
    place.zone("Merkez", ["Moda", "Caferağa"], {
      min_order: 300 * TL,
      fee: 40 * TL,
      eta_min: 45,
    });
    expect(place.call("delivery.zone.of", { address })).toMatchObject({
      fee: 40 * TL,
      minutes: 45,
      minOrder: 300 * TL,
      isOutside: false,
      rule: "warn",
    });
    const order = place.bring(
      contact,
      { address },
      { channel: "Telefon", note: "Zile basmayın" }
    );
    expect(order).toMatchObject({ kind: "delivery", total: 240 * TL });
    expect(order.lines.map(({ isFee, name }) => [name, isFee])).toEqual([
      ["Ürün 20000", false],
      ["Teslimat ücreti", true],
    ]);
    expect(place.delivery(order.id)).toMatchObject({
      status: "new",
      zone: "Merkez",
      minOrder: 300 * TL,
      address: "MODA, Çiçek Sok. No 5 D 3, Kadıköy / İstanbul",
      addressNote: "Zil 3",
      openedAt: minute("2026-12-22T09:00"),
      dueAt: minute("2026-12-22T09:45"),
      isLate: false,
      hasUnsent: true,
      due: 240 * TL,
    });
    expect(place.call("delivery.channels")).toEqual(["Telefon"]);
    // The fee stays the last line, and no discount touches it.
    place.add(order.id, 100 * TL);
    const off = place.call<OrderAnswer>("orders.discount", {
      order: order.id,
      lines: null,
      percent: 1_000,
      reason: { reasonId: place.reason("discount") },
    }).order;
    expect(off.lines.map(({ total }) => total)).toEqual([
      180 * TL,
      90 * TL,
      40 * TL,
    ]);
    place.at("2026-12-22T12:50");
    expect(place.delivery(order.id).isLate).toBe(true);
  });

  it("asks why it goes outside the zones, or refuses it by the rule", () => {
    const place = shop();
    const { id: contact } = place.customer("Ali Kaya");
    const { id: address } = place.address(contact, "Fikirtepe");
    // Without zones it goes anywhere, for nothing.
    expect(place.bring(contact, { address }).total).toBe(200 * TL);
    const { id: zone } = place.zone("Merkez", ["Moda"], { fee: 30 * TL });
    expect(place.call("delivery.zone.of", { address })).toMatchObject({
      isOutside: true,
      zone: null,
    });
    const ask = (delivery: object) => ({
      order: null,
      open: { kind: "delivery", contactId: contact, delivery },
      line: { product: place.rows("catalog.product")[0]?.id },
    });
    expect(place.refused("orders.line.add", ask({ address }))).toMatch(
      /bölgelerinin dışında. Nedenini/
    );
    const reason = { reasonId: place.reason("out_of_zone"), note: "Yakın" };
    const far = place.bring(contact, { address, reason, minutes: 60 });
    expect(place.delivery(far.id)).toMatchObject({
      zone: null,
      dueAt: minute("2026-12-22T10:00"),
    });
    expect(
      place.read(
        "SELECT action, reason, note, amount FROM restaurant_audit_event"
      )
    ).toEqual([
      {
        action: "out_of_zone",
        reason: "Sürekli müşteri",
        note: "Yakın",
        amount: 0,
      },
    ]);
    // The zone may be chosen by hand.
    expect(place.bring(contact, { address, zone }).total).toBe(230 * TL);
    place.call("core.settings.save", {
      key: "delivery.out_of_zone",
      value: "block",
    });
    expect(place.refused("orders.line.add", ask({ address, reason }))).toMatch(
      /sipariş alınmaz/
    );
  });

  it("refuses what makes no delivery", () => {
    const place = shop();
    const { id: contact } = place.customer("Ali Kaya");
    const { id: other } = place.customer("Veli Kaya", "0532 111 22 44");
    const { id: address } = place.address(contact);
    const line = { product: place.product("Çorba", 90 * TL).id };
    const ask = (open: object) =>
      place.refused("orders.line.add", { order: null, open, line });
    expect(ask({ kind: "delivery" })).toBe("Müşteriyi seçin.");
    expect(ask({ kind: "delivery", contactId: contact })).toBe(
      "Müşterinin adresini seçin."
    );
    expect(
      ask({ kind: "delivery", contactId: other, delivery: { address } })
    ).toBe("Müşterinin adresini seçin.");
    expect(
      ask({ kind: "pickup", contactId: contact, delivery: { address } })
    ).toMatch(/Gel al/);
    expect(
      ask({ kind: "pickup", contactId: contact, delivery: { fee: 100 } })
    ).toMatch(/Gel al/);
    expect(place.refusal("delivery.get", { order: "yok" })).toBe("NOT_FOUND");
    expect(place.refusal("delivery.returned", { order: "yok" })).toBe(
      "NOT_FOUND"
    );
    expect(
      place.call<{ zone: null }>("delivery.zone.of", { address: "yok" }).zone
    ).toBeNull();
    // The same number of a platform comes once.
    const from = { channel: "Yemeksepeti", externalRef: "A-17" };
    place.bring(contact, { address }, from);
    expect(
      ask({
        kind: "delivery",
        contactId: contact,
        delivery: { address },
        ...from,
      })
    ).toMatch(/daha önce girilmiş/);
  });

  it("stays out of the tables, and its fee changes with the delivery only", () => {
    const place = shop();
    const { id: contact } = place.customer("Ali Kaya");
    const { id: address } = place.address(contact);
    const order = place.bring(contact, { address, fee: 25 * TL });
    const [dish, fee] = order.lines.map(({ id }) => id);
    const { id: table } = place.table("Masa 1");
    const leaves = "Paket sipariş masaya ya da başka siparişe taşınmaz.";
    expect(place.refused("orders.move-table", { order: order.id, table })).toBe(
      leaves
    );
    expect(
      place.refused("orders.move-lines", {
        order: order.id,
        lines: [{ line: dish }],
        toTable: table,
      })
    ).toBe(leaves);
    const counter = place.call<OrderAnswer>("orders.line.add", {
      order: null,
      line: { product: place.product("Çay", 20 * TL).id },
    }).order;
    expect(
      place.refused("orders.merge", { from: counter.id, into: order.id })
    ).toBe(leaves);
    const byDelivery = "Teslimat ücreti, teslimat bilgilerinden değiştirilir.";
    expect(place.refused("orders.line.drop", { line: fee })).toBe(byDelivery);
    expect(
      place.refused("orders.line.void", {
        line: fee,
        reasonId: place.reason("void"),
      })
    ).toBe(byDelivery);
    expect(
      place.refused("orders.update", { order: order.id, contactId: contact })
    ).toMatch(/müşterisi değişmez/);
    const change = (to: object): OrderView =>
      place.call<DeliveryDetail>("delivery.update", { order: order.id, ...to })
        .order;
    expect(change({ fee: 50 * TL }).total).toBe(250 * TL);
    expect(change({ fee: 50 * TL }).total).toBe(250 * TL);
    expect(change({ minutes: 20 }).total).toBe(250 * TL);
    expect(place.delivery(order.id).dueAt).toEqual(minute("2026-12-22T09:20"));
    place.undo();
    expect(place.delivery(order.id).dueAt).toBeNull();
    // Another address brings its zone's fee.
    place.zone("Uzak", ["Suadiye"], { fee: 80 * TL });
    const { id: work } = place.address(contact, "Suadiye", { label: "İş" });
    expect(change({ address: work }).total).toBe(280 * TL);
    const reason = { reasonId: place.reason("out_of_zone") };
    expect(change({ zone: null, reason }).total).toBe(200 * TL);
    expect(change({ minutes: null }).lines).toHaveLength(1);
    // Bringing alone is no order.
    change({ fee: 10 * TL });
    const left = place.call<OrderAnswer>("orders.line.drop", { line: dish });
    expect(left.order).toMatchObject({ status: "cancelled", lines: [] });
    expect(place.refused("delivery.update", { order: order.id, fee: 0 })).toBe(
      "Sipariş iptal edilmiş."
    );
    expect(place.delivery(order.id).status).toBe("cancelled");
  });

  it("is cancelled with its fee, and a refund gives the fee back too", () => {
    const place = shop();
    const { id: contact } = place.customer("Ali Kaya");
    const { id: address } = place.address(contact);
    const one = place.bring(contact, { address, fee: 25 * TL });
    place.call("orders.send", { order: one.id });
    const gone = place.call<OrderAnswer>("orders.cancel", {
      order: one.id,
      reasonId: place.reason("cancel"),
    });
    expect(gone.order).toMatchObject({ status: "cancelled", total: 0 });
    const two = place.bring(contact, { address, fee: 25 * TL });
    place.call("billing.pay", {
      order: two.id,
      payments: [{ tender: place.tender("card"), amount: 225 * TL }],
    });
    // Paid before it leaves: the fee stays, another address does not change it.
    const { id: work } = place.address(contact, "Göztepe", { label: "İş" });
    place.call("delivery.update", { order: two.id, address: work });
    expect(place.delivery(two.id)).toMatchObject({
      total: 225 * TL,
      due: 0,
      status: "preparing",
    });
    expect(place.refusal("delivery.update", { order: two.id, fee: 0 })).toBe(
      "WRONG_STATUS"
    );
    const { id: back } = place.call<{ id: string }>("billing.refund", {
      order: two.id,
      lines: two.lines.map(({ id }) => ({ line: id })),
      tender: place.tender("card"),
      reason: { reasonId: place.reason("refund") },
    });
    expect(place.call<OrderView>("orders.get", { order: back }).total).toBe(
      -225 * TL
    );
  });
});

describe("Bringing it", () => {
  /** A place with a courier and a customer; `order` is sent and waits for the courier. */
  const running = () => {
    const place = shop();
    const { id: contact } = place.customer("Ayşe Yılmaz");
    const { id: address } = place.address(contact);
    const { id: courier } = place.courier("Can Kurye");
    const order = (fee = 0): string => {
      const { id } = place.bring(contact, { address, fee });
      place.call("orders.send", { order: id });
      return id;
    };
    const out = (...orders: string[]): void => {
      place.call("delivery.out", { orders, courier });
    };
    const deliver = (
      id: string,
      payments: readonly Readonly<Record<string, unknown>>[] = [],
      more: object = {}
    ): OrderView =>
      place.call<OrderAnswer>("delivery.delivered", {
        order: id,
        payments,
        ...more,
      }).order;
    return { ...place, contact, address, courier, order, out, deliver };
  };

  it("walks its statuses, counted by the tabs", () => {
    const place = running();
    const first = place.bring(place.contact, { address: place.address });
    const tabs = (): unknown => place.call("delivery.counts");
    const listed = (query: object): readonly string[] =>
      place
        .call<{ rows: readonly DeliveryView[] }>("delivery.list", query)
        .rows.map(({ status }) => status);
    const refuses = (channel: string, more: object): string =>
      place.refused(channel, more);
    expect(tabs()).toEqual({
      new: 1,
      preparing: 0,
      on_the_way: 0,
      delivered: 0,
    });
    expect(
      refuses("delivery.out", { orders: [first.id], courier: place.courier })
    ).toMatch(/gönderilmemiş ürün/);
    place.call("orders.send", { order: first.id });
    expect(place.delivery(first.id).status).toBe("preparing");
    const { id: line } = place.add(first.id, 50 * TL).lines[1] as {
      id: string;
    };
    place.call("orders.line.drop", { line });
    for (const each of place.call<OrderView>("orders.get", { order: first.id })
      .lines)
      place.call("kitchen.mark", { lines: [each.id], status: "ready" });
    expect(place.delivery(first.id).status).toBe("ready");
    expect(
      refuses("delivery.out", { orders: [first.id], courier: "yok" })
    ).toBe("Kuryeyi seçin.");
    const part = {
      order: first.id,
      payments: [{ tender: place.tender("card"), amount: 50 * TL }],
    };
    expect(refuses("delivery.delivered", { order: first.id })).toBe(
      "Alınan tutarı yazın."
    );
    expect(refuses("delivery.delivered", part)).toBe(
      "Önce siparişi kuryeye verin."
    );
    expect(refuses("delivery.returned", { order: first.id })).toBe(
      "Sipariş yolda değil."
    );
    place.out(first.id);
    expect(place.delivery(first.id)).toMatchObject({
      status: "on_the_way",
      courier: "Can Kurye",
    });
    expect(refuses("delivery.delivered", part)).toBe(
      "Ödemesi yazılmadan teslim edilmez. Sonra ödenecekse veresiye yazın."
    );
    place.call("delivery.returned", { order: first.id });
    expect(listed({ tab: "on_the_way" })).toEqual(["returned"]);
    place.out(first.id);
    place.deliver(first.id, [
      { tender: place.tender("card"), amount: 200 * TL },
    ]);
    expect(listed({ tab: "delivered", search: "ayşe" })).toEqual(["delivered"]);
    expect(listed({ search: "yok" })).toEqual([]);
    for (const channel of ["delivery.returned", "delivery.delivered"])
      expect(refuses(channel, { order: first.id })).toBe(
        "Sipariş teslim edilmiş."
      );
    // Money that was taken is not undone; what brought none is.
    expect(place.call("core.undo.peek")).toBeNull();
  });

  it("closes a courier's account with what is short", () => {
    // S05
    const place = running();
    place.call("treasury.entry", {
      kind: "cash_in",
      tender: place.tender("cash"),
      amount: 500 * TL,
      description: "Bozuk para",
    });
    place.call("delivery.float", {
      courier: place.courier,
      amount: 100 * TL,
    });
    const [one, two, three] = [
      place.order(20 * TL),
      place.order(),
      place.order(),
    ];
    place.out(one, two, three);
    const cash = place.tender("cash");
    place.deliver(one, [{ tender: cash, amount: 220 * TL, tip: 10 * TL }]);
    place.deliver(two, [{ tender: cash, amount: 200 * TL }]);
    place.deliver(three, [{ tender: place.tender("card"), amount: 200 * TL }]);
    expect(place.couriers().couriers).toEqual([
      {
        id: place.courier,
        name: "Can Kurye",
        phone: null,
        cash: 530 * TL,
        onTheWay: 0,
        delivered: 3,
      },
    ]);
    expect(place.till().cash).toBe(400 * TL);
    const { id } = place.call<{ id: string }>("delivery.settle", {
      courier: place.courier,
      counted: 510 * TL,
    });
    expect(place.till().cash).toBe(910 * TL);
    expect(place.couriers()).toMatchObject({
      couriers: [{ cash: 0, delivered: 0 }],
      settlements: [
        {
          id,
          expected: 530 * TL,
          counted: 510 * TL,
          difference: -20 * TL,
          isReversed: false,
        },
      ],
    });
  });

  it("takes an account back whole, and closes none twice", () => {
    const place = running();
    const cash = place.tender("cash");
    const settle = (counted: number): string =>
      place.call<{ id: string }>("delivery.settle", {
        courier: place.courier,
        counted,
      }).id;
    const back = (settlement: string): string =>
      place.refused("delivery.settle.reverse", {
        settlement,
        reason: "Yanlış sayıldı",
      });
    expect(
      place.refused("delivery.settle", { courier: place.courier, counted: 0 })
    ).toMatch(/teslim alınacak para ya da sipariş yok/);
    expect(
      place.refused("delivery.settle", { courier: "yok", counted: 0 })
    ).toBe("Kurye bulunamadı.");
    expect(back("yok")).toBe("Teslim alınan para bulunamadı.");
    const order = place.order();
    place.out(order);
    place.deliver(order, [{ tender: cash, amount: 200 * TL }]);
    for (const [counted, difference] of [
      [200 * TL, 0],
      [230 * TL, 30 * TL],
      [150 * TL, -50 * TL],
      [0, -200 * TL],
    ] as const) {
      const id = settle(counted);
      expect(place.till().cash).toBe(counted);
      expect(place.couriers().settlements[0]).toMatchObject({ difference });
      place.call("delivery.settle.reverse", {
        settlement: id,
        reason: "Yanlış",
      });
      expect(place.till().cash).toBe(0);
      expect(place.couriers().couriers[0]).toMatchObject({
        cash: 200 * TL,
        delivered: 1,
      });
      expect(back(id)).toBe("Bu paranın teslim alınması zaten geri alınmış.");
    }
    // Once the money is with the till, the payment is no longer changed.
    const last = settle(200 * TL);
    const [payment] = place.call<OrderDetail>("orders.detail", {
      order,
    }).payments;
    expect(
      place.refusal("billing.payment.reverse", {
        payment: payment?.id,
        reason: "Yanlış",
      })
    ).toBe("WRONG_STATUS");
    const { db } = place.engine().data;
    db.exec(
      `UPDATE restaurant_business_day SET status = 'closed', closed_at = opened_at`
    );
    place.at("2026-12-23T12:00");
    expect(back(last)).toMatch(/günün sonu alındı/);
  });

  it("takes the money of a door for later, and of one who fetches at once", () => {
    const place = running();
    const debt = place.order();
    place.out(debt);
    expect(
      place.deliver(debt, [
        { tender: place.tender("credit"), amount: 200 * TL },
      ])
    ).toMatchObject({ status: "paid", due: 0 });
    // Paid before it leaves: the till has it, the courier only brings it.
    const paid = place.order();
    place.call("billing.pay", {
      order: paid,
      payments: [{ tender: place.tender("cash"), amount: 200 * TL }],
    });
    place.out(paid);
    expect(place.deliver(paid).status).toBe("paid");
    place.undo();
    expect(place.delivery(paid).status).toBe("on_the_way");
    place.deliver(paid);
    expect(place.till().cash).toBe(200 * TL);
    expect(place.couriers().couriers[0]).toMatchObject({
      cash: 0,
      delivered: 2,
    });
    const { id: fetched } = place.bring(place.contact, {}, { kind: "pickup" });
    place.call("orders.send", { order: fetched });
    expect(place.delivery(fetched)).toMatchObject({
      isPickup: true,
      address: "",
      dueAt: null,
    });
    expect(
      place.refused("delivery.out", {
        orders: [fetched],
        courier: place.courier,
      })
    ).toMatch(/kendisi alacak/);
    const { slip } = place.call<{ slip: string }>("delivery.slip", {
      order: fetched,
    });
    expect(
      place.call<{ html: string }>("outputs.render", {
        output: "address-slip",
        record: slip,
      }).html
    ).toContain("Gel al");
    place.call("delivery.update", { order: fetched, minutes: 15 });
    expect(
      place.refused("delivery.update", { order: fetched, fee: TL })
    ).toMatch(/Gel al/);
    place.deliver(fetched, [
      { tender: place.tender("cash"), amount: 200 * TL },
    ]);
    expect(place.till().cash).toBe(400 * TL);
  });

  it("prints the slip again as another one, and the courier's account", () => {
    const place = running();
    place.zone("Merkez", ["Moda"], { fee: 20 * TL });
    const { id: order } = place.bring(
      place.contact,
      { address: place.address, minutes: 30 },
      { channel: "Yemeksepeti", externalRef: "A-17", note: "Zile basmayın" }
    );
    const slip = (): { slip: string; seq: number } =>
      place.call("delivery.slip", { order });
    const text = (output: string, record: string): string =>
      place.call<{ html: string }>("outputs.render", { output, record }).html;
    const first = slip();
    const said = text("address-slip", first.slip);
    for (const each of [
      "Paket servis",
      "Yemeksepeti A-17",
      "Ayşe Yılmaz",
      "0532 111 22 33",
      "Moda, Çiçek Sok. No 5 D 3",
      "Bölge: Merkez",
      "Zile basmayın",
      "Kapıda alınacak",
      "220,00",
      "Mali değeri yoktur",
    ])
      expect(said).toContain(each);
    expect(said).not.toContain("döküm");
    place.add(order, 30 * TL);
    const second = slip();
    expect(second.seq).toBe(2);
    expect(text("address-slip", second.slip)).toContain("2. döküm");
    // A printed one stays as it was handed over.
    expect(text("address-slip", first.slip)).toBe(said);
    place.call("orders.send", { order });
    place.out(order);
    place.deliver(order, [{ tender: place.tender("cash"), amount: 250 * TL }]);
    for (const [counted, label] of [
      [240 * TL, "Eksik"],
      [260 * TL, "Fazla"],
    ] as const) {
      const { id } = place.call<{ id: string }>("delivery.settle", {
        courier: place.courier,
        counted,
      });
      const paper = text("courier-statement", id);
      expect(paper).toContain(label);
      expect(paper).toContain("Can Kurye");
      place.call("delivery.settle.reverse", { settlement: id, reason: "Test" });
    }
  });
});

describe("The zones", () => {
  it("keep a neighbourhood in one zone", () => {
    const place = shop();
    const centre = place.zone("Merkez", ["Moda"], { fee: 30 * TL });
    const ask = (name: string, ...neighborhoods: string[]): string =>
      place.refused("delivery.zone:save", {
        name,
        neighborhoods: neighborhoods.map((each) => ({ name: each })),
      });
    expect(ask("Uzak", "MODA")).toMatch(/zaten “Merkez” bölgesinde/);
    expect(ask("merkez", "Suadiye")).not.toBe("");
    expect(ask("Uzak", "Suadiye", "suadiye")).not.toBe("");
    place.save(
      "delivery.zone",
      {
        name: "Merkez",
        neighborhoods: [{ name: "Moda" }, { name: "Caferağa" }],
      },
      centre
    );
    expect(place.rows("delivery.zone")).toMatchObject([
      { neighborhoods: [{ name: "Moda" }, { name: "Caferağa" }] },
    ]);
  });

  it("tell two neighbourhoods of one name apart by the district and the city", () => {
    const place = shop();
    const zone = (name: string, district?: string, city?: string) =>
      place.save("delivery.zone", {
        name,
        neighborhoods: [
          {
            name: "Cumhuriyet",
            ...(district === undefined ? {} : { district }),
            ...(city === undefined ? {} : { city }),
          },
        ],
      });
    const { id: contact } = place.customer("Ayşe Yılmaz");
    const of = (district: string, city = "İstanbul") => {
      const { id: address } = place.address(contact, "cumhuriyet", {
        district,
        city,
      });
      const { isOutside, zone: found } = place.call<{
        isOutside: boolean;
        zone: string | null;
      }>("delivery.zone.of", { address });
      return isOutside ? "outside" : found;
    };
    const near = zone("Yakın", "Kartal", "İstanbul");
    const far = zone("Uzak", "Üsküdar");
    expect(of("KARTAL")).toBe(near.id);
    expect(of("Üsküdar")).toBe(far.id);
    expect(of("Şişli")).toBe("outside");
    expect(of("Kartal", "Bursa")).toBe("outside");
    // Nothing says which of the two it is.
    expect(of("", "")).toBe("outside");
    const rest = zone("Kalan");
    expect(of("Şişli")).toBe(rest.id);
    expect(of("Kartal")).toBe(near.id);
    expect(
      place.refused("delivery.zone:save", {
        name: "Yeni",
        neighborhoods: [{ name: "Cumhuriyet", district: "Üsküdar" }],
      })
    ).toBe("Cumhuriyet, Üsküdar zaten “Uzak” bölgesinde.");
  });

  it("are plain where a zone says only its name, and an address is changed and removed", () => {
    const place = shop();
    expect(place.couriers()).toEqual({ couriers: [], settlements: [] });
    place.zone("Merkez", ["Moda"], { min_order: null, fee: null });
    const { id: contact } = place.save("party.contact", {
      name: "Ali Kaya",
      kind: "customer",
    });
    const home = place.address(contact);
    const moved = place.save<AnyRow>(
      "party.address",
      { contact, address: "Lale Sok. 3" },
      home
    );
    expect(place.call("delivery.zone.of", { address: home.id })).toMatchObject({
      fee: 0,
      minOrder: 0,
      minutes: null,
    });
    const asked = { address: home.id, zone: "yok" };
    expect(
      place.refused("orders.line.add", {
        order: null,
        open: { kind: "delivery", contactId: contact, delivery: asked },
        line: { product: place.product("Çorba", 90 * TL).id },
      })
    ).toMatch(/Nedenini/);
    // Without a phone the slip only says the name.
    const { id: order } = place.bring(contact, { address: home.id });
    const { slip } = place.call<{ slip: string }>("delivery.slip", { order });
    expect(
      place.call<{ html: string }>("outputs.render", {
        output: "address-slip",
        record: slip,
      }).html
    ).toContain("Ali Kaya");
    place.call("party.address:remove", {
      id: moved.id,
      version: moved.version,
    });
    expect(place.rows("party.address")).toEqual([]);
    // The order still says where it goes.
    expect(place.delivery(order).address).toContain("Lale Sok. 3");
  });

  it("leave the money of an order that came back to the till", () => {
    const place = shop();
    const { id: contact } = place.customer("Ali Kaya");
    const { id: address } = place.address(contact);
    const { id: courier } = place.courier("Can Kurye");
    const { id: order } = place.bring(contact, { address });
    place.call("orders.send", { order });
    place.call("delivery.out", { orders: [order], courier });
    place.call("delivery.returned", { order });
    place.call("billing.pay", {
      order,
      payments: [{ tender: place.tender("cash"), amount: 200 * TL }],
    });
    expect(place.till().cash).toBe(200 * TL);
    expect(place.couriers().couriers[0]?.cash).toBe(0);
  });
});
