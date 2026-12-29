import { defineRecord } from "@handijitcom/engine-kit";

import { REASON_KINDS, STOCK_EFFECTS } from "../reasons";

/** Neden (`core.reason`): why a line was voided, given free or made cheaper. */
const REASON = defineRecord({
  id: "reason",
  module: "core",
  class: "main",
  channel: "core.reason",
  terms: { one: "reason", many: "reason.plural" },
  fields: {
    kind: {
      kind: "choice",
      label: "Nerede sorulur",
      required: true,
      options: REASON_KINDS,
    },
    label: {
      kind: "text",
      label: "Neden",
      required: true,
      maxLength: 80,
      search: true,
    },
    stock_effect: {
      kind: "choice",
      label: "Malzemesi",
      options: STOCK_EFFECTS,
      default: "none",
      help: "Yalnız satır iptali ve iade için: ürünün malzemesine ne olduğu.",
    },
  },
  title: "label",
  list: {
    columns: [
      { field: "label" },
      { field: "kind" },
      { field: "stock_effect", sortable: false },
    ],
    defaultSort: { field: "kind", direction: "asc" },
    filters: [
      { id: "kind", label: "Nerede sorulur", field: "kind", kind: "choice" },
    ],
  },
  import: false,
  export: { columns: ["kind", "label", "stock_effect"] },
  print: false,
});

export { REASON };
