import { defineRecord } from "@handijitcom/engine-kit";

const TABLE_SHAPES = Object.freeze([
  { value: "square", label: "Kare" },
  { value: "round", label: "Yuvarlak" },
  { value: "rect", label: "Uzun" },
] as const);

type TableShape = (typeof TABLE_SHAPES)[number]["value"];

/** Salon (`floor.hall`): a tab of the table plan. */
const HALL = defineRecord({
  id: "hall",
  module: "floor",
  class: "main",
  channel: "floor.hall",
  terms: { one: "hall", many: "hall.plural" },
  fields: {
    name: {
      kind: "text",
      label: "Ad",
      required: true,
      maxLength: 40,
      search: true,
    },
    sort: { kind: "integer", label: "Sıra", min: 0, max: 999, default: 0 },
    active: { kind: "boolean", label: "Kullanımda", default: true },
  },
  title: "name",
  list: {
    columns: [{ field: "name" }],
    defaultSort: { field: "name", direction: "asc" },
    filters: [
      { id: "active", label: "Kullanımda", field: "active", kind: "boolean" },
    ],
  },
  import: false,
  export: { columns: ["name", "sort", "active"] },
  print: false,
});

/** Masa (`floor.table`): where it stands is its place on the plan, moved there. */
const TABLE = defineRecord({
  id: "table",
  module: "floor",
  class: "main",
  channel: "floor.table",
  terms: { one: "table", many: "table.plural" },
  fields: {
    hall: {
      kind: "ref",
      label: "Salon",
      record: "hall",
      display: "name",
      required: true,
    },
    name: {
      kind: "text",
      label: "Masa",
      required: true,
      maxLength: 20,
      search: true,
    },
    capacity: {
      kind: "integer",
      label: "Kişi",
      min: 1,
      max: 200,
      default: 4,
      required: true,
    },
    shape: {
      kind: "choice",
      label: "Şekil",
      required: true,
      options: TABLE_SHAPES,
      default: "square",
    },
    active: { kind: "boolean", label: "Kullanımda", default: true },
  },
  title: "name",
  list: {
    columns: [
      { field: "hall", sortable: false },
      { field: "name" },
      { field: "capacity" },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [
      { id: "hall", label: "Salon", field: "hall", kind: "ref" },
      { id: "active", label: "Kullanımda", field: "active", kind: "boolean" },
    ],
  },
  import: {
    headers: {
      hall: ["salon", "bölüm"],
      name: ["masa", "masa no", "masa adı"],
      capacity: ["kişi", "kapasite"],
    },
  },
  export: { columns: ["hall", "name", "capacity", "shape", "active"] },
  print: false,
});

export type { TableShape };
export { HALL, TABLE, TABLE_SHAPES };
