import type { Contact } from "@handijitcom/domain-party";
import {
  auditPartyMerge,
  findPartyReferences,
} from "@handijitcom/domain-party/testing";
import type { RestaurantWorld } from "@handijitcom/engine-restaurant/sqlite";
import { createTestWorld } from "@handijitcom/engine-restaurant/testing";
import { describe, expect, it, onTestFinished } from "vitest";

import {
  createCardMove,
  moveReferences,
  referencesTo,
} from "../../lib/sqlite/merge";

type Card = Contact & { readonly account: string };

/** The open file's services. */
const open = (): RestaurantWorld => {
  let engine: RestaurantWorld | undefined;
  const world = createTestWorld({
    sector: {
      operations: (opened) => {
        engine = opened;
        return {};
      },
    },
  });
  onTestFinished(world.close);
  return engine as RestaurantWorld;
};

/** Columns that by their name could be a card and never are (ORTAK section 17). */
const PAPER = "the record the money or the paper came from, never a card";
const NEVER_A_CARD = {
  "access_scope_assignment.value_id": "no program has users or their scopes",
  "commercialdocument_document.origin_id": PAPER,
  "commercialdocument_line.origin_id": PAPER,
  "print_job.source_id": PAPER,
  "scheduling_allocation.owner_id": "the reservation that takes the table",
  "stock_reservation.source_id": PAPER,
  "treasury_account.owner_id": "the till of the place",
  "treasury_deposit.source_id": PAPER,
  "treasury_expected_receipt.source_id": PAPER,
  "treasury_movement.source_id": PAPER,
} as const;

describe("a merge of two cards", () => {
  // Every table of the chain: a package without its face in `services.ts`, or a new column that
  // names a card, fails here. A column that never names one is exempt, with the reason (ORTAK
  // section 17).
  it("moves every column that names a card", () => {
    const {
      data,
      services: { party },
    } = open();
    expect(
      auditPartyMerge({ data, party, exempt: NEVER_A_CARD }).problems
    ).toEqual([]);
  });

  it("leaves one card with one account", () => {
    const {
      data,
      services: { party },
    } = open();
    const [keep, gone] = ["Veli Can", "Veli C."].map((name) => {
      const card = party.contacts.save({ kind: "customer", name });
      return { ...card, account: party.accounts.ensure(card.id).id };
    }) as [Card, Card];
    party.contacts.merge({
      keepId: keep.id,
      mergeId: gone.id,
      mergeVersion: gone.version,
    });
    expect(party.contacts.get(keep.id)?.name).toBe("Veli Can");
    for (const id of [gone.id, gone.account])
      expect(findPartyReferences(data.db, id)).toEqual([]);
  }, 60_000); // grows with the engine: one merge for every column of every package

  it("calls the ledgers for an account, and every package for both", () => {
    const calls: string[] = [];
    const move = createCardMove(() => ({
      subjects: [
        {
          moveSubject: (type, from, to) => calls.push(`${type} ${from}>${to}`),
        },
      ],
      accounts: [
        { movePartyAccount: (from, to) => calls.push(`${from}>${to}`) },
      ],
    }));
    move("party.contact", "a", "b");
    move("party.account", "c", "d");
    expect(calls).toEqual(["party.contact a>b", "c>d", "party.account c>d"]);
  });

  it("moves the engine's own rows, each in the journal", () => {
    const {
      data,
      services: { party },
    } = open();
    const [from, to] = ["Veli C.", "Veli Can"].map(
      (name) => party.contacts.save({ kind: "customer", name }).id
    ) as [string, string];
    data.db.exec(
      "CREATE TABLE restaurant_visit (id TEXT PRIMARY KEY, contact_id TEXT, note TEXT)"
    );
    data.db
      .prepare("INSERT INTO restaurant_visit VALUES ('1', ?, '')")
      .run(from);
    const references = referencesTo(
      [
        {
          name: "restaurant_visit",
          columns: {
            contact_id: { type: "id", references: "party_contact" },
            note: { type: "text" },
          },
        } as never,
      ],
      "party_contact"
    );
    expect(references).toEqual([
      { table: "restaurant_visit", column: "contact_id" },
    ]);
    moveReferences(data, references, from, to);
    expect(findPartyReferences(data.db, to)).toContain(
      "restaurant_visit.contact_id"
    );
    expect(data.journal.verify().ok).toBe(true);
  });
});
