// Slice 5: the tables kept for a guest at an hour (S11).
import type {
  FloorPlan,
  ReservationView,
} from "@handijitcom/engine-restaurant";
import { describe, expect, it } from "vitest";

import { shop } from "../support/shop";

const EVENING = "2026-12-22T20:00";

const venue = () => {
  const place = shop();
  const [one, two, three] = ["Masa 1", "Masa 2", "Masa 3"].map(
    (name) => place.table(name).id
  ) as [string, string, string];
  const { id: guest } = place.customer("Demir Ailesi");
  const ask = (values: object = {}): object => ({
    contactId: guest,
    startsAt: EVENING,
    minutes: 120,
    guests: 6,
    tables: [one, two],
    ...values,
  });
  return {
    ...place,
    one,
    two,
    three,
    guest,
    ask,
    book: (values: object = {}): ReservationView =>
      place.call("reservations.book", ask(values)),
    list: (query: object = {}): readonly ReservationView[] =>
      place.call<{ rows: readonly ReservationView[] }>(
        "reservations.list",
        query
      ).rows,
    reserved: (): readonly unknown[] =>
      place
        .call<FloorPlan>("floor.plan")
        .tables.map(({ reserved }) => reserved),
  };
};

describe("A table kept for a guest", () => {
  it("shows on its tables before the hour, and becomes an order", () => {
    const place = venue();
    const booked = place.book({ note: "Doğum günü" });
    expect(booked).toMatchObject({
      contact: "Demir Ailesi",
      status: "booked",
      tables: [{ name: "Masa 1" }, { name: "Masa 2" }],
      orderId: null,
    });
    expect(place.reserved()).toEqual([null, null, null]);
    place.at("2026-12-22T19:29");
    expect(place.reserved()).toEqual([null, null, null]);
    place.at("2026-12-22T19:31");
    const badge = { at: "20:00", name: "Demir Ailesi", guests: 6 };
    expect(place.reserved()).toMatchObject([badge, badge, null]);
    expect(place.call("reservations.confirm", { id: booked.id })).toMatchObject(
      { status: "confirmed" }
    );
    const seated = place.call<ReservationView>("reservations.seat", {
      id: booked.id,
    });
    expect(seated.status).toBe("seated");
    expect(place.call("orders.get", { order: seated.orderId })).toMatchObject({
      kind: "table",
      guests: 6,
      contactId: place.guest,
      note: "Doğum günü",
      tables: [{ name: "Masa 1" }, { name: "Masa 2" }],
    });
    expect(place.reserved()).toEqual([null, null, null]);
    for (const step of ["confirm", "seat", "noShow", "cancel"])
      expect(place.refused(`reservations.${step}`, { id: booked.id })).toMatch(
        /kapanmış/
      );
    // Undone, the guests are waited for again and the tables are free.
    place.undo();
    expect(place.list()).toMatchObject([{ status: "confirmed" }]);
    expect(place.reserved()).toMatchObject([badge, badge, null]);
  });

  it("is kept once: the same table at the same hour is refused by name", () => {
    const place = venue();
    const booked = place.book();
    const { id: other } = place.customer("Veli Kaya", "0532 111 22 44");
    const again = (values: object): string =>
      place.refused("reservations.book", place.ask(values));
    expect(
      again({
        contactId: other,
        tables: [place.two],
        startsAt: "2026-12-22T21:00",
      })
    ).toMatch(/Masa 2/);
    // Another table, or after they left, is fine.
    place.book({ contactId: other, tables: [place.three] });
    place.book({
      contactId: other,
      tables: [place.two],
      startsAt: "2026-12-22T22:00",
    });
    expect(place.list({ search: "veli" })).toHaveLength(2);
    // Moved to another hour and fewer tables, the first ones are free again.
    const moved = place.book({
      id: booked.id,
      version: booked.version,
      tables: [place.one],
      startsAt: "2026-12-23T19:00",
    });
    expect(moved.tables).toMatchObject([{ name: "Masa 1" }]);
    expect(
      place.refusal("reservations.book", {
        ...place.ask(),
        id: booked.id,
        version: booked.version,
      })
    ).toBe("VERSION_CONFLICT");
    place.book({ contactId: other, tables: [place.two] });
    place.undo();
    // Without a table it is only a name in the day's list.
    expect(place.book({ id: booked.id, tables: [] }).tables).toEqual([]);
    place.book({
      contactId: other,
      startsAt: "2026-12-23T19:00",
      tables: [place.one],
    });
    expect(
      place.list({ from: "2026-12-23", to: "2026-12-23", status: "booked" })
    ).toHaveLength(1);
  });

  it("refuses what makes no reservation", () => {
    const place = venue();
    const ask = (values: object): string =>
      place.refused("reservations.book", place.ask(values));
    expect(ask({ contactId: "yok" })).toBe("Müşteriyi seçin.");
    expect(ask({ startsAt: "2026-12-22T09:00" })).toBe(
      "Geçmiş bir saate rezervasyon yazılmaz."
    );
    expect(ask({ startsAt: "yarın" })).toBe("Günü ve saati yazın.");
    expect(ask({ tables: ["yok"] })).toBe(
      "Bu masa kullanımda değil; başka bir masa seçin."
    );
    expect(place.refused("reservations.cancel", { id: "yok" })).toBe(
      "Rezervasyon bulunamadı."
    );
  });

  it("is given up, or the guests do not come", () => {
    const place = venue();
    const { id } = place.book({ tables: [] });
    expect(place.refused("reservations.noShow", { id })).toMatch(
      /saati gelmedi/
    );
    expect(place.refused("reservations.seat", { id })).toBe(
      "Oturacakları masayı seçin."
    );
    place.call("reservations.cancel", { id });
    const { id: late } = place.book();
    place.at("2026-12-22T20:40");
    place.call("reservations.noShow", { id: late });
    expect(
      place
        .list()
        .map(({ status }) => status)
        .sort()
    ).toEqual(["cancelled", "no_show"]);
    // The tables they did not come for are free again.
    place.book({ startsAt: "2026-12-22T21:00" });
    const { id: walked } = place.book({
      startsAt: "2026-12-23T20:00",
      tables: [],
    });
    expect(
      place.call("reservations.seat", { id: walked, tables: [place.three] })
    ).toMatchObject({ status: "seated" });
  });

  it("keeps its table and its guest's card, and prints the day", () => {
    const place = venue();
    place.book({ note: "Pencere kenarı" });
    const table = place.rows("floor.table").find(({ id }) => id === place.one);
    expect(
      place.refusal("floor.table:remove", {
        id: place.one,
        version: table?.version,
      })
    ).toBe("CONFLICT");
    // Kept for somebody to come, it stays on the plan as well.
    expect(
      place.refusal("floor.table.use", { id: place.one, active: false })
    ).toBe("CONFLICT");
    const { html } = place.call<{ html: string }>("outputs.render", {
      output: "reservation-list",
      record: "2026-12-22",
    });
    for (const each of [
      "22.12.2026",
      "1 rezervasyon",
      "6 kişi",
      "20:00",
      "Demir Ailesi",
      "0532 111 22 33",
      "Masa 1, Masa 2",
      "Bekleniyor",
      "Pencere kenarı",
    ])
      expect(html).toContain(each);
  });
});

describe("A guest who has not confirmed", () => {
  const scan = "reservations.calls.scan";
  it("is to be called some hours before, once, until they confirm", () => {
    const place = venue();
    place.at("2026-12-22T10:00");
    const booked = place.book();
    const toCall = () => place.list({ toCall: true }).map(({ id }) => id);
    expect(place.call(scan, {})).toEqual({ opened: 0, closed: 0 });
    place.at("2026-12-22T17:30");
    expect(place.call(scan, {})).toEqual({ opened: 1, closed: 0 });
    expect(place.call(scan, {})).toEqual({ opened: 0, closed: 0 });
    expect(place.list()).toMatchObject([{ isToCall: true }]);
    expect(toCall()).toEqual([booked.id]);

    // Called: not asked for again, unless it is taken back.
    expect(place.call("reservations.called", { id: booked.id })).toMatchObject({
      isToCall: false,
      status: "booked",
    });
    expect(place.call(scan, {})).toEqual({ opened: 0, closed: 0 });
    place.undo();
    expect(toCall()).toEqual([booked.id]);

    // Confirmed: nobody calls, and the task goes with the next look.
    place.call("reservations.confirm", { id: booked.id });
    expect(toCall()).toEqual([]);
    expect(place.call(scan, {})).toEqual({ opened: 0, closed: 1 });
  });

  it("is not called when they booked just now, or when the place calls nobody", () => {
    const place = venue();
    place.at("2026-12-22T18:00");
    place.book();
    place.at("2026-12-22T18:30");
    expect(place.call(scan, {})).toEqual({ opened: 0, closed: 0 });

    const quiet = venue();
    quiet.at("2026-12-22T10:00");
    quiet.book();
    quiet.call("core.settings.save", {
      values: [{ key: "reservations.call_hours", value: 0 }],
    });
    quiet.at("2026-12-22T19:30");
    expect(quiet.call(scan, {})).toEqual({ opened: 0, closed: 0 });
  });
});
