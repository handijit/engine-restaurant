// A merge of two cards taken back: each has again what was its own, in every table.
import type { ReservationView } from "@handijitcom/engine-restaurant";
import { describe, expect, it } from "vitest";

import { KG, larder } from "../support/larder";
import type { Larder } from "../support/larder";
import { TL } from "../support/shop";

type Row = Readonly<Record<string, unknown>>;

/** What changes with every write, and the matches the ledger only ever adds to. */
const MOVING = new Set(["version", "updated_at"]);
const isKept = (table: string): boolean =>
  !/^(data|enginekit)_|_schema$|^party_allocation$/.test(table);

const cardsOf = (place: Larder) => {
  const { data } = place.engine();
  const accountOf = (contact: string): string =>
    (
      data.db
        .prepare("SELECT id FROM party_account WHERE contact_id = ?")
        .get(contact) as { id: string }
    ).id;
  /** Every live row of every table that names one of these cards or their accounts. */
  const rowsOf = (
    cards: readonly string[]
  ): Readonly<Record<string, Row[]>> => {
    const names = new Set<unknown>(cards);
    const tables = (
      data.db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
        )
        .all() as { name: string }[]
    ).filter(({ name }) => isKept(name));
    return Object.fromEntries(
      tables.flatMap(({ name }) => {
        // As text: an index's own table keeps numbers past JavaScript's.
        const columns = (
          data.db
            .prepare(`SELECT name FROM pragma_table_info('${name}')`)
            .all() as {
            name: string;
          }[]
        ).map((column) => `CAST("${column.name}" AS TEXT) AS "${column.name}"`);
        const rows = (
          data.db
            .prepare(`SELECT ${columns.join(", ")} FROM "${name}"`)
            .all() as Row[]
        )
          .filter((row) => (row["deleted_at"] ?? null) === null)
          .filter((row) => Object.values(row).some((value) => names.has(value)))
          .map((row) =>
            Object.fromEntries(
              Object.entries(row).filter(([column]) => !MOVING.has(column))
            )
          )
          .toSorted((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1));
        return rows.length === 0 ? [] : [[name, rows]];
      })
    );
  };
  const merge = (keep: string, gone: string): void => {
    const { version } = place.call<{ version: number }>(
      "party.duplicates.preview",
      { keep, merge: gone }
    );
    place.call("party.duplicates.merge", { keep, merge: gone, version });
  };
  const merged = (contact: string) =>
    place.call<{ id: string; name: string } | null>("party.duplicates.merged", {
      contact,
    });
  return { accountOf, merge, merged, rowsOf };
};

/**
 * Two cards of one guest, each with an order on credit, an address and a delivery; a café's have
 * stamps, a restaurant's a table kept.
 */
const guests = (kind: "cafe" | "restaurant") => {
  const place = larder({ kind });
  const isCafe = kind === "cafe";
  const soup = place.product("Çorba", 100 * TL);
  if (isCafe)
    place.save("loyalty.rule", {
      name: "Çorba kartı",
      groups: [place.group()],
      stamps: 9,
      reward: soup.id,
    });
  const field = (key: string, label: string) =>
    place.call("party.fields.save", { field: { key, label, type: "text" } });
  field("masa", "Sevdiği masa");
  field("alerji", "Alerji");
  const table = isCafe ? null : place.table("Masa 1", 4);
  const credit = (contactId: string, amount: number): void =>
    place.pay(
      place.order({ product: soup.id, qty: amount * KG }, null, {
        kind: "counter",
        contactId,
      }),
      {
        payments: [
          { tender: place.tender("credit"), amount: amount * 100 * TL },
        ],
        contactId,
      }
    );
  const [keep, gone] = (
    [
      ["Deniz Kaya", 1, "2026-12-23T19:00", { masa: "Bahçe" }],
      ["Deniz K.", 2, "2026-12-24T19:00", { masa: "Teras", alerji: "Fıstık" }],
    ] as const
  ).map(([name, count, startsAt, values]) => {
    const { id } = place.customer(name);
    credit(id, count);
    place.call("billing.collect", {
      contact: id,
      amount: 30 * TL,
      tender: place.tender("cash"),
    });
    const { id: address } = place.address(id, "Moda");
    place.bring(id, { address });
    if (!isCafe)
      place.call<ReservationView>("reservations.book", {
        contactId: id,
        startsAt,
        minutes: 90,
        guests: 2,
        tables: [table?.id],
      });
    place.call("party.fields.write", { contact: id, values });
    return id;
  }) as [string, string];
  return { ...place, ...cardsOf(place), credit, gone, keep };
};

describe("A merge taken back", () => {
  it.each([
    ["cafe", "restaurant_stamp"],
    ["restaurant", "restaurant_reservation"],
  ] as const)("gives each guest of a %s what was theirs", (kind, own) => {
    const place = guests(kind);
    const { gone, keep } = place;
    const both = [keep, gone, place.accountOf(keep), place.accountOf(gone)];
    const seen = () =>
      [keep, gone].map((contact) => ({
        card: place.call<Row>("party.contact:get", contact)["balance"],
        account: place.call("party.account.state", { contact }),
        orders: place.call("party.orders", { contact }),
        ...(kind === "cafe"
          ? { stamps: place.call("loyalty.cards", { contact }) }
          : {}),
        fields: place.call("party.fields.of", { contact }),
      }));
    const [rows, screens] = [place.rowsOf(both), seen()];
    // The guests are in every table of the engine that can name one.
    expect(Object.keys(rows)).toEqual(
      expect.arrayContaining([
        "party_contact_address",
        "party_movement",
        "restaurant_contact_profile",
        "restaurant_order",
        "restaurant_payment",
        own,
      ])
    );
    expect(place.merged(keep)).toBeNull();
    place.merge(keep, gone);
    expect(place.merged(keep)).toMatchObject({ id: gone, name: "Deniz K." });
    expect(place.call("party.contact:get", keep)).toMatchObject({
      balance: 240 * TL,
    });

    expect(
      place.call("party.duplicates.unmerge", { merge: gone })
    ).toMatchObject({ id: gone, name: "Deniz K." });
    expect(place.rowsOf(both)).toEqual(rows);
    expect(seen()).toEqual(screens);
    expect(place.merged(keep)).toBeNull();
    expect(place.engine().data.journal.verify().ok).toBe(true);
    // And they can be made one again.
    place.merge(keep, gone);
    expect(place.merged(keep)).toMatchObject({ id: gone });
  });

  it("gives each supplier what was bought of them", () => {
    const place = larder();
    const { accountOf, merge, rowsOf } = cardsOf(place);
    const flour = place.material("Un");
    const [keep, gone] = ["Yıldız Gıda", "Yıldız Gda"].map((name, at) => {
      const { id } = place.save("party.contact", { name, kind: "supplier" });
      place.receive(
        [{ material: flour.id, qty: 10 * KG, unitPrice: (at + 1) * 10_000 }],
        { supplier: id }
      );
      return id;
    }) as [string, string];
    const both = [keep, gone, accountOf(keep), accountOf(gone)];
    const rows = rowsOf(both);
    expect(Object.keys(rows)).toContain("restaurant_goods");
    merge(keep, gone);
    place.call("party.duplicates.unmerge", { merge: gone });
    expect(rowsOf(both)).toEqual(rows);
  });

  // The look for whom to call writes a task of the reservation, which names no card.
  it("is not stopped by a call looked for or made meanwhile: it goes with its reservation", () => {
    const place = guests("restaurant");
    const kept = () =>
      place
        .call<{ rows: readonly ReservationView[] }>("reservations.list", {})
        .rows.map(({ contact, id, isToCall }) => ({ contact, id, isToCall }));
    const theirs = () => kept().find(({ contact }) => contact === "Deniz K.");
    const booked = theirs();
    place.merge(place.keep, place.gone);
    place.at("2026-12-24T16:30");
    expect(place.call("reservations.calls.scan", {})).toMatchObject({
      opened: 1,
    });
    const unmerge = () =>
      place.call("party.duplicates.unmerge", { merge: place.gone });
    unmerge();
    expect(theirs()).toEqual({ ...booked, isToCall: true });

    place.merge(place.keep, place.gone);
    place.call("reservations.called", { id: booked?.id });
    unmerge();
    expect(theirs()).toEqual({ ...booked, isToCall: false });
    // Whoever was called is not looked for again.
    expect(place.call("reservations.calls.scan", {})).toMatchObject({
      opened: 0,
    });
  });

  it("is refused, with the reason, once something is written for the one that stayed", () => {
    const place = guests("restaurant");
    place.merge(place.keep, place.gone);
    place.credit(place.keep, 1);
    const asked = { merge: place.gone };
    expect(place.refusal("party.duplicates.unmerge", asked)).toBe("BLOCKED");
    expect(place.refused("party.duplicates.unmerge", asked)).toMatch(
      /Birleştirmeden sonra .* yazıldı/
    );
    expect(place.call("party.contact:get", place.keep)).toMatchObject({
      balance: 340 * TL,
    });
  });
});
