import { PRODUCT_FIELDS } from "@handijitcom/domain-product";
import { defineRecord } from "@handijitcom/engine-kit";

import { MATERIAL_UNITS, STOCK_STATES } from "../stock";

/** Depo (`inventory.warehouse`): where materials stand; a place has one from the start. */
const WAREHOUSE = defineRecord({
  id: "warehouse",
  module: "inventory",
  class: "main",
  channel: "inventory.warehouse",
  terms: { one: "warehouse", many: "warehouse.plural" },
  fields: {
    name: {
      kind: "text",
      label: "Ad",
      required: true,
      maxLength: 60,
      search: true,
    },
    active: {
      kind: "boolean",
      label: "Kullanımda",
      default: true,
      help: "Artık kullanılmayan deponun işaretini kaldırın; geçmişi kalır.",
    },
    is_main: { kind: "boolean", label: "Ana depo", readOnly: true },
    value: {
      kind: "number",
      label: "Stok değeri",
      scale: "kurus",
      readOnly: true,
    },
  },
  title: "name",
  list: {
    columns: [{ field: "name" }, { field: "value", sortable: false }],
    defaultSort: { field: "name", direction: "asc" },
    filters: [
      { id: "active", label: "Kullanımda", field: "active", kind: "boolean" },
    ],
  },
  import: false,
  export: { columns: ["name", "active", "value"] },
  print: false,
});

/** Malzeme (`inventory.material`): what is bought, counted and used in a dish. */
const MATERIAL = defineRecord({
  id: "material",
  module: "inventory",
  class: "main",
  channel: "inventory.material",
  terms: { one: "material", many: "material.plural" },
  fields: {
    name: {
      kind: "text",
      label: "Ad",
      required: true,
      maxLength: 80,
      search: true,
    },
    unit: {
      kind: "choice",
      label: "Birim",
      required: true,
      default: "kg",
      options: MATERIAL_UNITS.map(({ label, value }) => ({ value, label })),
      help: "Stok bu birimle tutulur; reçetede gram ve mililitre yazılır.",
    },
    is_made: {
      kind: "boolean",
      label: "İşletmede hazırlanır",
      help: "Sos, hamur, demleme gibi. Stoktan kendisi değil, reçetesindeki malzemeler düşer.",
    },
    packs: {
      kind: "rows",
      label: "Alış birimleri",
      maxRows: 10,
      visibleWhen: { field: "is_made", is: false },
      columns: {
        name: {
          kind: "text",
          label: "Birim adı",
          required: true,
          maxLength: 30,
        },
        factor: {
          kind: "number",
          label: "İçindeki miktar",
          scale: "qty4",
          min: 1,
          max: 100_000_000,
          required: true,
        },
      },
      help: "Koli, çuval, teneke gibi. İçindeki miktarı malzemenin birimiyle yazın: 5 litrelik teneke için 5.",
    },
    critical: {
      kind: "number",
      label: "Kritik seviye",
      scale: "qty4",
      min: 0,
      visibleWhen: { field: "is_made", is: false },
      help: "Stok bu miktara inince alınacaklar listesine girer.",
    },
    purchase_price: {
      kind: "number",
      label: "Alış fiyatı (KDV hariç)",
      scale: "price4",
      min: 0,
      visibleWhen: { field: "is_made", is: false },
      help: "Bir birimin fiyatı. Mal kabulde kendiliğinden güncellenir.",
    },
    vat_rate: {
      kind: "number",
      label: "Alış KDV oranı",
      scale: "pct2",
      min: 0,
      max: 10_000,
      visibleWhen: { field: "is_made", is: false },
      help: "Boş bırakılırsa Menü › Kurallar’daki malzeme alışı oranı yazılır.",
    },
    expires: {
      kind: "boolean",
      label: "Son kullanma tarihi izlenir",
      visibleWhen: { field: "is_made", is: false },
      help: "Mal kabulde tarih sorulur; tarihi önce geçecek olan önce kullanılır.",
    },
    barcode: {
      ...PRODUCT_FIELDS.barcode,
      visibleWhen: { field: "is_made", is: false },
    },
    warehouse: {
      kind: "ref",
      label: "Deposu",
      record: "warehouse",
      display: "name",
      visibleWhen: { field: "is_made", is: false },
      help: "Satışta bu depodan düşer. Değiştirmek eldekini taşımaz; onun için “Depolar arası aktar” deyin.",
    },
    opening: {
      kind: "number",
      label: "Açılış stoğu",
      scale: "qty4",
      min: 0,
      visibleWhen: { field: "is_made", is: false },
      help: "Programa başlarken elinizde olan miktar. Yalnız yeni malzemede yazılır.",
    },
    active: { ...PRODUCT_FIELDS.active, label: "Kullanımda" },
    stock: {
      kind: "number",
      label: "Stok",
      scale: "qty4",
      readOnly: true,
    },
    value: {
      kind: "number",
      label: "Değeri",
      scale: "kurus",
      readOnly: true,
    },
    state: {
      kind: "choice",
      label: "Durum",
      options: STOCK_STATES,
      readOnly: true,
    },
  },
  title: "name",
  list: {
    columns: [
      { field: "name" },
      { field: "stock" },
      { field: "critical", sortable: false },
      { field: "state", sortable: false },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [
      { id: "state", label: "Durum", field: "state", kind: "choice" },
      { id: "active", label: "Kullanımda", field: "active", kind: "boolean" },
    ],
  },
  import: {
    key: "name",
    headers: {
      name: ["malzeme", "malzeme adı", "ad"],
      unit: ["birim"],
      critical: ["kritik seviye", "en az"],
      purchase_price: ["alış fiyatı", "maliyet"],
      vat_rate: ["kdv", "alış kdv"],
      barcode: ["barkod"],
      warehouse: ["depo"],
      opening: ["açılış stoğu", "stok", "eldeki", "miktar"],
    },
  },
  export: {
    columns: [
      "name",
      "unit",
      "stock",
      "value",
      "critical",
      "purchase_price",
      "vat_rate",
      "barcode",
      "warehouse",
      "active",
    ],
  },
  print: false,
});

/** Reçete (`recipes.recipe`): what a dish, or a material made here, is made of. */
const RECIPE = defineRecord({
  id: "recipe",
  module: "recipes",
  class: "main",
  channel: "recipes.recipe",
  terms: { one: "recipe", many: "recipe.plural" },
  fields: {
    product: { kind: "text", label: "Ürün", required: true, maxLength: 60 },
    portion: { kind: "text", label: "Porsiyon", maxLength: 60 },
    name: { kind: "text", label: "Ürün adı", readOnly: true, search: true },
    portion_name: { kind: "text", label: "Porsiyon adı", readOnly: true },
    yield: {
      kind: "number",
      label: "Çıkan miktar",
      required: true,
      scale: "qty4",
      min: 1,
      max: 100_000_000,
      default: 10_000,
    },
    lines: {
      kind: "rows",
      label: "Malzemeler",
      required: true,
      maxRows: 60,
      columns: {
        material: {
          kind: "ref",
          label: "Malzeme",
          record: "material",
          display: "name",
          required: true,
        },
        qty: {
          kind: "number",
          label: "Miktar",
          scale: "qty4",
          min: 1,
          max: 100_000_000,
          required: true,
        },
        waste: {
          kind: "number",
          label: "Fire oranı",
          scale: "pct2",
          min: 0,
          max: 10_000,
        },
      },
    },
  },
  title: "name",
  list: {
    columns: [{ field: "name" }, { field: "portion_name", sortable: false }],
    defaultSort: { field: "name", direction: "asc" },
  },
  // A dish by its name, its materials in one cell: "Kıyma | 0,18 | 5; Soğan | 0,02".
  import: {
    headers: {
      product: ["ürün", "ürün adı", "yemek"],
      portion: ["porsiyon", "porsiyon adı"],
      yield: ["çıkan miktar", "çıkan porsiyon"],
      lines: ["malzemeler", "reçete", "içindekiler"],
    },
  },
  export: { columns: ["name", "portion_name", "yield", "lines"] },
  print: false,
});

export { MATERIAL, RECIPE, WAREHOUSE };
