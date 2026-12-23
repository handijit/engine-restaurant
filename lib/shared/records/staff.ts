import { STAFF_FIELDS } from "@handijitcom/domain-employee";
import { defineRecord } from "@handijitcom/engine-kit";

/** What a person does here; they are chosen by it, never signed in. */
const DUTIES = Object.freeze([
  { value: "waiter", label: "Garson" },
  { value: "cashier", label: "Kasiyer" },
  { value: "courier", label: "Kurye" },
] as const);

type Duty = (typeof DUTIES)[number]["value"];

/** Personel (`staff.employee`): who serves, who takes the money and who brings the order. */
const EMPLOYEE = defineRecord({
  id: "employee",
  module: "staff",
  class: "main",
  channel: "staff.employee",
  terms: { one: "employee", many: "employee.plural" },
  fields: {
    name: STAFF_FIELDS.name,
    duty: {
      kind: "choice",
      label: "Görev",
      required: true,
      // Who serves is called by the place's own word: a café has baristas.
      options: DUTIES.map(({ label, value }) => ({
        value,
        label: value === "waiter" ? { term: "waiter" } : label,
      })),
      default: "waiter",
    },
    phone: STAFF_FIELDS.phone,
    active: STAFF_FIELDS.active,
  },
  title: "name",
  list: {
    columns: [
      { field: "name" },
      { field: "duty", sortable: false },
      { field: "phone", sortable: false },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [
      { id: "active", label: "Çalışıyor", field: "active", kind: "boolean" },
      { id: "duty", label: "Görev", field: "duty", kind: "choice" },
    ],
  },
  import: {
    duplicates: ["phone"],
    headers: {
      name: ["ad", "ad soyad", "personel"],
      duty: ["görev", "ünvan", "pozisyon"],
      phone: ["telefon", "tel", "gsm"],
    },
  },
  export: { columns: ["name", "duty", "phone", "active"] },
  print: false,
});

export type { Duty };
export { DUTIES, EMPLOYEE };
