import { createTerms } from "@handijitcom/engine-kit";

/**
 * The engine's words by key: a record names itself with them (`terms`) and a kind of business may
 * say one its own way with all its forms (`plural`, `acc`).
 */
const ENGINE_TERMS = createTerms({
  employee: "Çalışan",
  "employee.plural": "Personel",
  "employee.acc": "çalışanı",
  product: "Ürün",
  "product.plural": "Ürünler",
  "product.acc": "ürünü",
  group: "Ürün grubu",
  "group.plural": "Ürün grupları",
  "group.acc": "grubu",
  optionGroup: "Seçenek grubu",
  "optionGroup.plural": "Seçenekler",
  "optionGroup.acc": "seçenek grubunu",
  menu: "Menü",
  "menu.plural": "Menüler",
  "menu.acc": "menüyü",
  note: "Hazır not",
  "note.plural": "Hazır notlar",
  "note.acc": "notu",
  station: "Hazırlık noktası",
  "station.plural": "Hazırlık noktaları",
  "station.acc": "hazırlık noktasını",
  hall: "Salon",
  "hall.plural": "Salonlar",
  "hall.acc": "salonu",
  table: "Masa",
  "table.plural": "Masalar",
  "table.acc": "masayı",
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
