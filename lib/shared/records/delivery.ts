import { defineRecord } from "@handijitcom/engine-kit";

/** Teslimat bölgesi (`delivery.zone`): the neighbourhoods served, from how much and for how much. */
const ZONE = defineRecord({
  id: "zone",
  module: "delivery",
  class: "main",
  channel: "delivery.zone",
  terms: { one: "zone", many: "zone.plural" },
  fields: {
    name: {
      kind: "text",
      label: "Ad",
      required: true,
      maxLength: 60,
      search: true,
    },
    neighborhoods: {
      kind: "rows",
      label: "Mahalleler",
      required: true,
      maxRows: 200,
      columns: {
        name: { kind: "text", label: "Mahalle", required: true, maxLength: 80 },
        district: { kind: "text", label: "İlçe", maxLength: 60 },
        city: { kind: "text", label: "İl", maxLength: 60 },
      },
      help: "Adresteki mahalle buradaysa bölge kendiliğinden seçilir. Aynı adlı mahalle başka ilçede de varsa ilçesini ve ilini yazın.",
    },
    min_order: {
      kind: "number",
      label: "En az sipariş tutarı",
      scale: "kurus",
      min: 0,
      default: 0,
    },
    fee: {
      kind: "number",
      label: "Teslimat ücreti",
      scale: "kurus",
      min: 0,
      default: 0,
      help: "Siparişe ayrı satır olarak eklenir. Ücret alıyorsanız fiyat listenizde de yazın.",
    },
    eta_min: {
      kind: "integer",
      label: "Teslim süresi (dakika)",
      min: 5,
      max: 240,
    },
  },
  title: "name",
  list: {
    columns: [
      { field: "name" },
      { field: "min_order", sortable: false },
      { field: "fee", sortable: false },
      { field: "eta_min", sortable: false },
    ],
    defaultSort: { field: "name", direction: "asc" },
  },
  import: false,
  export: {
    columns: ["name", "neighborhoods", "min_order", "fee", "eta_min"],
  },
  print: false,
});

export { ZONE };
