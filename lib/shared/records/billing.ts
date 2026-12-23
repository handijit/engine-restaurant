import {
  documentFields,
  seriesFields,
} from "@handijitcom/domain-commercial-document";
import { defineRecord } from "@handijitcom/engine-kit";

import { TENDER_KINDS } from "../billing";
import { omit } from "../omit";

/** Ödeme türü (`treasury.tender`): a way an order is paid. */
const TENDER = defineRecord({
  id: "tender",
  module: "treasury",
  class: "main",
  channel: "treasury.tender",
  terms: { one: "tender", many: "tender.plural" },
  fields: {
    name: {
      kind: "text",
      label: "Ad",
      required: true,
      maxLength: 60,
      search: true,
    },
    kind: {
      kind: "choice",
      label: "Tür",
      required: true,
      options: TENDER_KINDS,
      help: "Sonradan değişmez. Her kart cihazı ve yemek kartı (Multinet, Pluxee, Edenred, Setcard, Metropol) için ayrı bir tür ekleyebilirsiniz; alacağı ayrı izlenir.",
    },
    commission: {
      kind: "number",
      scale: "pct2",
      label: "Komisyon (%)",
      min: 0,
      max: 10_000,
      default: 0,
      help: "Bankanın ya da ödeme firmasının kestiği oran.",
    },
    opens_drawer: {
      kind: "boolean",
      label: "Ödeme alınınca çekmeceyi aç",
      default: false,
    },
  },
  title: "name",
  list: {
    columns: [
      { field: "name" },
      { field: "kind" },
      { field: "commission", sortable: false },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [{ id: "kind", label: "Tür", field: "kind", kind: "choice" }],
  },
  import: false,
  export: { columns: ["name", "kind", "commission"] },
  print: false,
});

/** Fatura (`billing.invoice`): an order's invoice, or the invoice of what was given back. */
const INVOICE = defineRecord({
  id: "invoice",
  module: "billing",
  class: "main",
  channel: "billing.invoice",
  terms: { one: "invoice", many: "invoice.plural" },
  fields: {
    // The bill is paid at the table or stands on the account: an invoice has no due day.
    ...omit(documentFields(), "account", "due_date"),
    contact: {
      kind: "ref",
      label: { term: "contact" },
      record: "contact",
      display: "name",
      table: "party_contact",
      readOnly: true,
    },
    order: { kind: "text", label: { term: "order" }, readOnly: true },
    open_amount: {
      kind: "number",
      scale: "kurus",
      label: "Kalan borç",
      readOnly: true,
    },
    lacks_e_document: {
      kind: "boolean",
      label: "e-Belgesi girilmemiş",
      readOnly: true,
    },
  },
  title: "number",
  list: {
    columns: [
      { field: "number" },
      { field: "date" },
      { field: "party_name" },
      { field: "status", sortable: false, priority: 1 },
      { field: "payable" },
      { field: "e_document_number", sortable: false, priority: 2 },
    ],
    defaultSort: { field: "date", direction: "desc" },
    filters: [
      { id: "date", label: "Tarih", field: "date", kind: "date-range" },
      { id: "status", label: "Durum", field: "status", kind: "choice" },
      { id: "type", label: "Tür", field: "document_type", kind: "choice" },
      {
        id: "no-e-document",
        label: "e-Belgesi girilmemiş",
        field: "lacks_e_document",
        kind: "boolean",
      },
    ],
  },
  export: {
    columns: [
      "number",
      "date",
      "party_name",
      "status",
      "subtotal",
      "vat_total",
      "payable",
      "e_document_number",
    ],
  },
});

/** The documents the program numbers itself. */
const NUMBERED_DOCUMENTS = Object.freeze([
  { value: "sales_invoice", label: "Satış faturası" },
  { value: "sales_return", label: "İade faturası" },
] as const);

/** Belge serileri (`billing.series`): the letters each kind of document is numbered under. */
const NUMBER_SERIES = defineRecord({
  id: "series",
  module: "billing",
  class: "main",
  channel: "billing.series",
  terms: { one: "series", many: "series.plural" },
  fields: seriesFields({ types: NUMBERED_DOCUMENTS }),
  title: "name",
  list: {
    columns: [
      { field: "prefix" },
      { field: "name" },
      { field: "document_type", sortable: false },
      { field: "is_default", sortable: false },
    ],
    defaultSort: { field: "prefix", direction: "asc" },
  },
});

export { INVOICE, NUMBER_SERIES, NUMBERED_DOCUMENTS, TENDER };
