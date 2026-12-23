import { contactFields, contactFilters } from "@handijitcom/domain-party";
import { defineRecord } from "@handijitcom/engine-kit";
import type { FieldMap } from "@handijitcom/engine-kit";

import { omit } from "../omit";

/** Whom the place knows: who owes it, and whom it owes. */
const CONTACT_KINDS = Object.freeze([
  { value: "customer", label: "Müşteri" },
  { value: "supplier", label: "Tedarikçi" },
] as const);

type ContactKindId = (typeof CONTACT_KINDS)[number]["value"];

const FIELDS: FieldMap = {
  ...omit(
    contactFields({ kinds: CONTACT_KINDS, opening: "both", terms: "days" }),
    "preferred_channel",
    "source"
  ),
  notes: { kind: "text", label: "Not", multiline: true, maxLength: 1_000 },
};

/** Müşteri ve tedarikçi (`party.contact`): a card of domain-party with its account. */
const CONTACT = defineRecord({
  id: "contact",
  module: "party",
  class: "main",
  channel: "party.contact",
  terms: { one: "contact", many: "contact.plural" },
  fields: FIELDS,
  title: "name",
  list: {
    columns: [
      { field: "name" },
      { field: "kind", sortable: false },
      { field: "phone", sortable: false },
      { field: "balance", sortable: false },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: contactFilters(["kind", "debtor", "overdue"]),
  },
  import: { duplicates: ["phone", "tax_number"] },
  export: {
    columns: ["name", "kind", "tax_number", "tax_office", "phone", "balance"],
  },
});

export type { ContactKindId };
export { CONTACT, CONTACT_KINDS };
