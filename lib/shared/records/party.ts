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
  // Written once with the card, by a spreadsheet: the addresses are a list of their own.
  delivery_address: {
    kind: "text",
    label: "Teslimat adresi",
    maxLength: 300,
    help: "Müşterinin adreslerine eklenir; ilçe ve il aynı satırdan alınır.",
  },
  delivery_neighborhood: {
    kind: "text",
    label: "Teslimat mahallesi",
    maxLength: 80,
  },
  delivery_note: { kind: "text", label: "Adres tarifi", maxLength: 300 },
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
  import: {
    duplicates: ["phone", "tax_number"],
    headers: {
      name: ["ad", "ad soyad", "müşteri", "müşteri adı", "ünvan", "firma"],
      phone: ["telefon", "tel", "gsm", "cep telefonu"],
      opening_balance: ["borç", "borcu", "bakiye", "önceki borcu"],
      delivery_address: ["teslimat adresi", "sipariş adresi", "ev adresi"],
      delivery_neighborhood: ["mahalle", "teslimat mahallesi"],
      delivery_note: ["adres tarifi", "tarif"],
    },
  },
  export: {
    columns: ["name", "kind", "tax_number", "tax_office", "phone", "balance"],
  },
});

/** Adres (`party.address`): where an order is brought to; a customer may have several. */
const ADDRESS = defineRecord({
  id: "address",
  module: "delivery",
  class: "main",
  channel: "party.address",
  terms: { one: "address", many: "address.plural" },
  fields: {
    contact: {
      kind: "ref",
      label: { term: "contact" },
      record: "contact",
      display: "name",
      required: true,
    },
    label: {
      kind: "text",
      label: "Adres adı",
      required: true,
      maxLength: 60,
      default: "Ev",
      search: true,
      help: "Ev, İş gibi.",
    },
    neighborhood: { kind: "text", label: "Mahalle", maxLength: 80 },
    address: {
      kind: "text",
      label: "Adres",
      required: true,
      multiline: true,
      maxLength: 300,
      search: true,
      help: "Cadde, sokak, bina, kat ve daire.",
    },
    district: { kind: "text", label: "İlçe", maxLength: 60 },
    city: { kind: "text", label: "İl", maxLength: 60 },
    access_note: {
      kind: "text",
      label: "Adres tarifi",
      multiline: true,
      maxLength: 300,
      help: "Kuryeye yazılır: zil, kapı kodu, yakındaki yer.",
    },
  },
  title: "label",
  list: {
    columns: [
      { field: "label" },
      { field: "address", sortable: false },
      { field: "neighborhood", sortable: false },
    ],
    defaultSort: { field: "label", direction: "asc" },
    filters: [
      {
        id: "contact",
        label: { term: "contact" },
        field: "contact",
        kind: "ref",
      },
    ],
  },
  import: false,
  export: {
    columns: [
      "contact",
      "label",
      "neighborhood",
      "address",
      "district",
      "city",
      "access_note",
    ],
  },
  print: false,
});

export type { ContactKindId };
export { ADDRESS, CONTACT, CONTACT_KINDS };
