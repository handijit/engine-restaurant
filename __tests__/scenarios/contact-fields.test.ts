// The place's own fields of a customer's card.
import type { CustomFieldDefinition } from "@handijitcom/domain-custom-field";
import { expect, it } from "vitest";

import { shop } from "../support/shop";

const field = (label: string, rest: object = {}): object => ({
  key: "",
  label,
  type: "text",
  searchable: true,
  ...rest,
});

const place = () => {
  const own = shop();
  const add = (key: string, label: string, rest: object = {}) =>
    own.call<CustomFieldDefinition>("party.fields.save", {
      field: { ...field(label, rest), key },
    });
  return {
    ...own,
    add,
    fields: (includeArchived = false) =>
      own.call<{ fields: readonly CustomFieldDefinition[] }>(
        "party.fields.list",
        { includeArchived }
      ).fields,
    write: (contact: string, values: object) =>
      own.call<{ values: object }>("party.fields.write", { contact, values })
        .values,
    of: (contact: string) =>
      own.call<{ values: object }>("party.fields.of", { contact }).values,
    find: (search: string): readonly string[] =>
      own
        .call<{ rows: readonly { name: string }[] }>("party.contact:list", {
          search,
        })
        .rows.map(({ name }) => name),
  };
};

it("keeps a card's answers, finds the card by them and takes them back", () => {
  const venue = place();
  const seat = venue.add("masa", "Sevdiği masa");
  const { id } = venue.customer("Demir Ailesi");
  expect(venue.of(id)).toEqual({});
  expect(venue.write(id, { masa: "Pencere kenarı" })).toEqual({
    masa: "Pencere kenarı",
  });
  expect(venue.find("pencere")).toEqual(["Demir Ailesi"]);
  venue.write(id, { masa: "Bahçe" });
  venue.undo();
  expect(venue.of(id)).toEqual({ masa: "Pencere kenarı" });

  // No longer searched: the cards already written follow.
  const quiet = venue.call<CustomFieldDefinition>("party.fields.save", {
    known: { id: seat.id, version: seat.version },
    field: { searchable: false },
  });
  expect(venue.find("pencere")).toEqual([]);

  // Archived it asks nobody, and comes back with what was written.
  venue.call("party.fields.archive", { id: quiet.id, version: quiet.version });
  expect(venue.fields()).toEqual([]);
  const [archived] = venue.fields(true) as [CustomFieldDefinition];
  venue.call("party.fields.restore", {
    id: archived.id,
    version: archived.version,
  });
  expect(venue.of(id)).toEqual({ masa: "Pencere kenarı" });
});

it("refuses a wrong definition and a wrong answer under their own fields", () => {
  const venue = place();
  expect(venue.refused("party.fields.save", { field: field("") })).toBeTruthy();
  expect(() =>
    venue.call("party.fields.save", { field: null } as never)
  ).toThrow();
  const card = venue.add("kart", "Kart no", { config: { unique: true } });
  // Somebody else changed it meanwhile.
  expect(
    venue.refused("party.fields.save", {
      known: { id: card.id, version: card.version + 1 },
      field: { label: "Kart" },
    })
  ).toBeTruthy();
  venue.add("dogum", "Doğum günü", { type: "date", searchable: false });
  const [one, two] = ["Demir", "Kaya"].map(
    (name) => venue.customer(name).id
  ) as [string, string];
  venue.write(one, { kart: "A-1" });
  venue.write(one, { kart: "A-1", dogum: "1990-05-04" });
  for (const values of [{ kart: "A-1" }, { dogum: "yarın" }])
    expect(
      venue.refused("party.fields.write", { contact: two, values })
    ).toBeTruthy();
  const ids = venue.fields().map(({ id }) => id);
  venue.call("party.fields.reorder", { ids: ids.toReversed() });
  expect(venue.fields().map(({ key }) => key)).toEqual(["dogum", "kart"]);
});

it("joins the answers of two cards made one; the card that stays keeps its own", () => {
  const venue = place();
  venue.add("masa", "Sevdiği masa");
  venue.add("alerji", "Alerji");
  const [keep, gone, last] = ["Demir", "Demir Bey", "Demirr"].map(
    (name) => venue.customer(name).id
  ) as [string, string, string];
  venue.write(keep, { masa: "Bahçe" });
  venue.write(gone, { masa: "Teras", alerji: "Fıstık" });
  for (const merge of [gone, last]) {
    const { version } = venue.call<{ version: number }>(
      "party.duplicates.preview",
      { keep, merge }
    );
    venue.call("party.duplicates.merge", { keep, merge, version });
  }
  expect(venue.of(keep)).toEqual({ masa: "Bahçe", alerji: "Fıstık" });
});

it("writes the answers it is given and leaves the others as another window wrote them", () => {
  const venue = place();
  venue.add("masa", "Sevdiği masa");
  venue.add("alerji", "Alerjisi");
  const { id } = venue.customer("Demir Ailesi");
  venue.write(id, { masa: "Bahçe", alerji: "Fıstık" });
  venue.write(id, { masa: "Pencere kenarı" });
  expect(venue.of(id)).toEqual({ masa: "Pencere kenarı", alerji: "Fıstık" });
  venue.write(id, { alerji: null });
  expect(venue.of(id)).toEqual({ masa: "Pencere kenarı" });
});
