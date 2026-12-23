import { createTerms } from "@handijitcom/engine-kit";

/**
 * The engine's words by key: a record names itself with them (`terms`) and a kind of business may
 * say one its own way with all its forms (`plural`, `acc`).
 */
const ENGINE_TERMS = createTerms({
  employee: "Çalışan",
  "employee.plural": "Personel",
  "employee.acc": "çalışanı",
  reason: "Neden",
  "reason.plural": "Nedenler",
  "reason.acc": "nedeni",
  order: "Adisyon",
  "order.plural": "Adisyonlar",
  "order.acc": "adisyonu",
  waiter: "Garson",
  "waiter.plural": "Garsonlar",
  "waiter.acc": "garsonu",
});

export { ENGINE_TERMS };
