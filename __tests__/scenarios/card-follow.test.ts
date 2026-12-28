// What still waits for a contact carries their card: a draft, an order to a supplier, a table kept.
import type { ContactId } from "@handijitcom/domain-party";
import type {
  OrderView,
  ReservationView,
} from "@handijitcom/engine-restaurant";
import { describe, expect, it } from "vitest";

import { KG, larder } from "../support/larder";
import type { Larder } from "../support/larder";
import type { AnyRow } from "../support/restaurant";
import { TL } from "../support/shop";

const VELI = {
  name: "Veli Can",
  phone: "+905321112233",
  email: "veli@example.com",
  address: "Lale Sok. 2",
  tax_number: "1234567890",
};
const HAKAN = {
  name: "Hakan Uslu",
  phone: "+905334445566",
  email: "hakan@example.com",
  address: "Çınar Sok. 5",
  tax_number: "10000000146",
};
const NEXT = {
  name: "Hakan Uslu Ltd.",
  phone: "+905359990011",
  email: "yeni@example.com",
  address: "Gül Cad. 1",
  tax_number: "9876543217",
};
type Card = typeof VELI;
const says = ({ name, phone, email, address, tax_number }: Card) =>
  expect.objectContaining({
    name,
    phone,
    email,
    address,
    taxNumber: tax_number,
  }) as unknown;
const all = (card: Card) => ({
  draft: says(card),
  order: says(card),
  table: { title: card.name, kept: card.name },
});

/** Every row of the file, its search text too, but for how often and when it was written. */
const rowsOf = (place: Larder): string[] => {
  const { db } = place.engine().data;
  return (
    db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND sql NOT LIKE 'CREATE VIRTUAL%'"
      )
      .all() as { name: string }[]
  ).flatMap(({ name }) =>
    /^(data|enginekit|sqlite)_|^party_(movement|allocation|account_balance|open_item)$|_fts/.test(
      name
    )
      ? []
      : (db.prepare(`SELECT * FROM ${name}`).all() as AnyRow[])
          // A name written anew keeps the table's hour in a row of its own.
          .map((row) =>
            name === "scheduling_allocation" ? { ...row, id: null } : row
          )
          .map(
            (row) =>
              `${name} ${JSON.stringify({ ...row, version: null, updated_at: null })}`
          )
          .toSorted()
  );
};

/** Two cards, each with an invoice's draft, an order to them and a table kept. */
const openDesk = () => {
  const place = larder();
  const soup = place.product("Çorba", 100 * TL);
  const meat = place.material("Kıyma", { purchase_price: 5_000_000 });
  const table = place.table("Masa 1").id;
  const [keep, going] = [VELI, HAKAN].map((card) =>
    place.save("party.contact", { kind: "supplier", ...card })
  ) as [AnyRow, AnyRow];
  const cardOf = (id: string): AnyRow => place.call("party.contact:get", id);
  const documents = () => place.engine().services.documents;
  const sell = (): OrderView => {
    const order = place.order({ product: soup.id, qty: KG }, null, {
      kind: "counter",
    });
    place.pay(order);
    return order;
  };
  const invoice = ({ id: order }: OrderView, contact: AnyRow): AnyRow =>
    place.call("billing.invoice.draft", { order, contact: contact.id });
  let hour = 10;
  const waitFor = (contact: AnyRow) => {
    hour += 2;
    const { id: table_ } = place.call<ReservationView>("reservations.book", {
      contactId: contact.id,
      startsAt: `2026-12-23T${String(hour)}:00`,
      minutes: 60,
      guests: 2,
      tables: [table],
    });
    const { id: order } = place.call<AnyRow>("inventory.order.save", {
      supplier: contact.id,
      lines: [
        { material: meat.id, qty: KG, unitPrice: 5_000_000, vatRate: 100 },
      ],
    });
    return { draft: invoice(sell(), contact).id, order, table: table_ };
  };
  const partyOf = (id: string) => documents().get(id as never)?.party;
  const saidOf = (waiting: ReturnType<typeof waitFor>) => ({
    draft: partyOf(waiting.draft),
    order: partyOf(waiting.order),
    table: place
      .engine()
      .data.db.prepare(
        `SELECT p.title AS title, h.title AS kept FROM restaurant_reservation r
          JOIN scheduling_appointment p ON p.id = r.appointment_id
          JOIN scheduling_allocation h ON h.owner_id = p.id WHERE r.id = ?`
      )
      .get(waiting.table),
  });
  return {
    place,
    keep,
    going,
    cardOf,
    documents,
    sell,
    invoice,
    waitFor,
    partyOf,
    saidOf,
    issue: (id: string) => {
      const { version } = documents().get(id as never) as AnyRow;
      place.call("billing.invoice.issue", { invoice: id, version });
    },
    rename: (contact: AnyRow, card: Partial<Card>) =>
      place.save("party.contact", card, cardOf(contact.id)),
    merge: () =>
      place.call("party.duplicates.merge", {
        keep: keep.id,
        merge: going.id,
        version: cardOf(going.id).version,
      }),
    unmerge: () => place.call("party.duplicates.unmerge", { merge: going.id }),
  };
};

describe("what waits for a contact", () => {
  it("takes the card's new values as it is saved, and what was issued stays", () => {
    const desk = openDesk();
    const own = desk.waitFor(desk.going);
    const [issued, byHand] = [1, 2].map(
      () => desk.invoice(desk.sell(), desk.going).id
    ) as [string, string];
    desk.issue(issued);
    const paper = JSON.stringify(desk.documents().get(issued as never));
    const { party, version } = desk
      .documents()
      .get(byHand as never) as unknown as AnyRow;
    desk.documents().updateDraft(byHand, version, {
      party: { ...(party as object), address: "Depo Yolu 9" } as never,
    });

    desk.rename(desk.going, NEXT);
    expect(desk.saidOf(own)).toEqual(all(NEXT));
    expect(desk.partyOf(byHand)).toMatchObject({
      name: NEXT.name,
      address: "Depo Yolu 9",
    });
    expect(JSON.stringify(desk.documents().get(issued as never))).toBe(paper);

    desk.place.undo();
    expect(desk.saidOf(own)).toEqual(all(HAKAN));
  });

  it("goes with two cards made one, and every row comes back with each", () => {
    const desk = openDesk();
    const [stayed, moved] = [desk.waitFor(desk.keep), desk.waitFor(desk.going)];
    const before = rowsOf(desk.place);
    desk.merge();
    expect([stayed, moved].map(desk.saidOf)).toEqual([all(VELI), all(VELI)]);
    desk.unmerge();
    expect(rowsOf(desk.place)).toEqual(before);
    desk.issue(moved.draft);
    expect(desk.saidOf(moved)).toEqual(all(HAKAN));
  });

  it("comes back with each, the one that stayed renamed meanwhile", () => {
    const desk = openDesk();
    const [stayed, moved] = [desk.waitFor(desk.keep), desk.waitFor(desk.going)];
    desk.merge();
    desk.rename(desk.keep, { name: "Veli Yeni" });
    desk.unmerge();
    expect(desk.saidOf(stayed)).toEqual(all({ ...VELI, name: "Veli Yeni" }));
    expect(desk.saidOf(moved)).toEqual(all(HAKAN));
  });

  it("learns and forgets with the card, and never under a name written by hand", () => {
    const desk = openDesk();
    const [own, other] = [1, 2].map(
      () => desk.invoice(desk.sell(), desk.going).id
    ) as [string, string];
    const { version } = desk.documents().get(other as never) as unknown as {
      version: number;
    };
    desk.documents().updateDraft(other as never, version, {
      party: { name: "Uslu İnşaat" } as never,
    });
    const written = desk.partyOf(other);
    desk.rename(desk.going, { email: null, tax_number: null } as never);
    expect(desk.partyOf(own)).toMatchObject({ email: null, taxNumber: null });
    desk.rename(desk.going, {
      email: "yeni@example.com",
      tax_number: "9876543217",
    });
    expect(desk.partyOf(own)).toMatchObject({
      email: "yeni@example.com",
      taxNumber: "9876543217",
    });
    expect(desk.partyOf(other)).toEqual(written);
  });

  it("stays under another name than the card's, and nothing comes apart that was never one", () => {
    const desk = openDesk();
    const waiting = desk.waitFor(desk.going);
    const { appointments } = desk.place.engine().services.scheduling;
    const [kept] = appointments.list();
    const { endsAt, id, resources, startsAt, version } = kept as NonNullable<
      typeof kept
    >;
    const title = "Uslu ailesi";
    appointments.save({ id, version, startsAt, endsAt, resources, title });
    desk.rename(desk.going, NEXT);
    expect(desk.unmerge).toThrow(/birleştir/iu);
    expect(desk.saidOf(waiting).table).toEqual({ title, kept: title });
  });

  it("makes a return's invoice out to the card of the day", () => {
    const desk = openDesk();
    const { place } = desk;
    const order = desk.sell();
    desk.issue(desk.invoice(order, desk.going).id);
    const back = place.call<AnyRow>("billing.refund", {
      order: order.id,
      lines: [{ line: order.lines[0]?.id, qty: KG }],
      tender: place.tender("cash"),
      reason: { reasonId: place.reason("refund") },
    });
    desk.rename(desk.going, NEXT);
    const { id } = place.call<AnyRow>("billing.invoice.return", {
      order: back.id,
    });
    expect(desk.partyOf(id)).toEqual(says(NEXT));
  });

  it("is put right once in a file an earlier version left behind", () => {
    const desk = openDesk();
    const { place } = desk;
    const { contacts } = place.engine().services.party;
    const [own, moved] = [desk.waitFor(desk.keep), desk.waitFor(desk.going)];
    const { id: byHand, version } = desk.invoice(desk.sell(), desk.going);
    desk.documents().updateDraft(byHand, version, {
      party: { name: "Uslu İnşaat" } as never,
    });
    const written = desk.partyOf(byHand);
    // As 1.0.6 did it: what waits is left as it was.
    const [keepId, mergeId] = [desk.keep, desk.going].map(
      ({ id }) => id as ContactId
    ) as [ContactId, ContactId];
    contacts.merge({
      keepId,
      mergeId,
      mergeVersion: desk.cardOf(mergeId).version,
    });
    contacts.save({
      id: keepId,
      version: desk.cardOf(keepId).version,
      kind: "supplier",
      name: "Veli Yeni",
    });
    expect(desk.saidOf(moved)).toEqual(all(HAKAN));

    place
      .engine()
      .data.db.prepare("DELETE FROM restaurant_setting WHERE key = ?")
      .run("party.cardsFollowed");
    place.restart();
    const now = { ...VELI, name: "Veli Yeni" };
    expect(desk.saidOf(own)).toEqual(all(now));
    expect(desk.saidOf(moved)).toEqual(all(now));
    // The journal knows no card that was called so.
    expect(desk.partyOf(byHand)).toEqual(written);

    const last = place.engine().data.journal.lastSeq();
    place.restart();
    expect(place.engine().data.journal.lastSeq()).toBe(last);
    desk.unmerge();
    expect(desk.saidOf(moved)).toEqual(all(HAKAN));
  });
});
