import { defineRecord } from "@handijitcom/engine-kit";

/** Hazırlık noktası (`kitchen.station`): Mutfak, Bar, Izgara; each has its own slip. */
const STATION = defineRecord({
  id: "station",
  module: "kitchen",
  class: "main",
  channel: "kitchen.station",
  terms: { one: "station", many: "station.plural" },
  fields: {
    name: {
      kind: "text",
      label: "Ad",
      required: true,
      maxLength: 40,
      search: true,
    },
    target_min: {
      kind: "integer",
      label: "Hedef süre (dakika)",
      min: 1,
      max: 240,
      help: "Bu süreyi geçen sipariş gecikmiş görünür. Boşsa 15 dakika.",
    },
    active: { kind: "boolean", label: "Kullanımda", default: true },
  },
  title: "name",
  list: {
    columns: [{ field: "name" }, { field: "target_min" }],
    defaultSort: { field: "name", direction: "asc" },
    filters: [
      { id: "active", label: "Kullanımda", field: "active", kind: "boolean" },
    ],
  },
  import: false,
  export: { columns: ["name", "target_min", "active"] },
  print: false,
});

export { STATION };
