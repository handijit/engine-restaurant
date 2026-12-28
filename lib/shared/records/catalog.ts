import { EXEMPTION_FIELD } from "@handijitcom/domain-commercial-document";
import { PRODUCT_FIELDS } from "@handijitcom/domain-product";
import { defineRecord } from "@handijitcom/engine-kit";

import { ALLERGENS } from "../allergens";
import { COURSES } from "../courses";

/** What choosing an option does to the dish. */
const OPTION_EFFECTS = Object.freeze([
  { value: "choose", label: "Seçim" },
  { value: "add", label: "Eklenir" },
  { value: "remove", label: "Çıkarılır" },
] as const);

type OptionEffect = (typeof OPTION_EFFECTS)[number]["value"];

const NAME = {
  kind: "text",
  label: "Ad",
  required: true,
  maxLength: 80,
  search: true,
} as const;
const SORT = {
  kind: "integer",
  label: "Sıra",
  min: 0,
  max: 9_999,
  default: 0,
  help: "Küçük olan önce gelir; aynı sıradakiler ada göre dizilir.",
} as const;
const VAT = {
  kind: "number",
  label: "KDV oranı",
  scale: "pct2",
  min: 0,
  max: 10_000,
} as const;

/** Ürün grubu (`catalog.group`): a tab of the sales screen. */
const PRODUCT_GROUP = defineRecord({
  id: "product_group",
  module: "catalog",
  class: "main",
  channel: "catalog.group",
  terms: { one: "group", many: "group.plural" },
  fields: {
    name: NAME,
    station: {
      kind: "ref",
      label: "Hazırlandığı yer",
      record: "station",
      display: "name",
      help: "Gruptaki ürünün kendi yeri boşsa fişi buraya gider.",
    },
    course: {
      kind: "choice",
      label: "Servis sırası",
      required: true,
      options: COURSES.map(({ label, value }) => ({
        value: String(value),
        label,
      })),
      default: "0",
      help: "Önceki sıra servis edilmeden bu gruptan eklenen ürün bekletilir; siz “sırası geldi” deyince gönderilir.",
    },
    sort: SORT,
    visible: {
      kind: "boolean",
      label: "Satış ekranında göster",
      default: true,
    },
  },
  title: "name",
  list: {
    columns: [{ field: "name" }, { field: "station", sortable: false }],
    defaultSort: { field: "name", direction: "asc" },
  },
  import: {
    key: "name",
    headers: {
      name: ["grup", "grup adı", "kategori", "ad"],
      station: ["hazırlandığı yer", "yazıcı", "istasyon"],
      sort: ["sıra"],
    },
  },
  export: { columns: ["name", "station", "course", "sort", "visible"] },
  print: false,
});

/**
 * Ürün (`catalog.product`): a domain-product card with the kitchen's side of it. Its prices are
 * its portions'; one without portions of its own has a single price.
 */
const PRODUCT = defineRecord({
  id: "product",
  module: "catalog",
  class: "main",
  channel: "catalog.product",
  terms: { one: "product", many: "product.plural" },
  fields: {
    name: NAME,
    group: { ...PRODUCT_FIELDS.group, required: true },
    has_portions: {
      kind: "boolean",
      label: "Birden çok porsiyonu var",
      help: "Yarım, bir buçuk ya da küçük, büyük gibi.",
    },
    price: {
      kind: "number",
      label: "Fiyat (KDV dahil)",
      scale: "kurus",
      min: 0,
      required: true,
      visibleWhen: { field: "has_portions", is: false },
    },
    portions: {
      kind: "rows",
      label: "Porsiyonlar",
      maxRows: 12,
      required: true,
      visibleWhen: { field: "has_portions", is: true },
      columns: {
        name: {
          kind: "text",
          label: "Porsiyon",
          required: true,
          maxLength: 40,
        },
        price: {
          kind: "number",
          label: "Fiyat (KDV dahil)",
          scale: "kurus",
          min: 0,
          required: true,
        },
        factor: {
          kind: "number",
          label: "Malzeme katı",
          scale: "qty4",
          min: 1,
          max: 1_000_000,
        },
      },
      help: "İlk porsiyon kendiliğinden seçilir. Malzeme katı reçeteyi çarpar: yarım için 0,5.",
    },
    vat_rate: {
      ...VAT,
      help: "Boş bırakın: Ayarlar › Firma’daki oran, alkollü içecekte Kurallar’daki oran kullanılır.",
    },
    exemption: EXEMPTION_FIELD,
    station: {
      kind: "ref",
      label: "Hazırlandığı yer",
      record: "station",
      display: "name",
      help: "Boşsa grubunun yeri kullanılır.",
    },
    option_groups: {
      kind: "ref-list",
      label: "Seçenek grupları",
      record: "option_group",
      display: "name",
    },
    short_name: {
      kind: "text",
      label: "Kısa ad",
      maxLength: 24,
      help: "Satış ekranındaki düğmede yazar.",
    },
    kitchen_name: {
      kind: "text",
      label: "Mutfak adı",
      maxLength: 40,
      help: "Mutfak fişinde yazar.",
    },
    barcode: PRODUCT_FIELDS.barcode,
    allergens: {
      kind: "rows",
      label: "Alerjenler",
      maxRows: ALLERGENS.length,
      columns: {
        allergen: {
          kind: "choice",
          label: "Alerjen",
          required: true,
          options: ALLERGENS,
        },
      },
    },
    is_alcohol: {
      kind: "boolean",
      label: "Alkollü içecek",
      help: "Kampanyaya, menüye ve damga kartına girmez.",
    },
    pinned: { kind: "boolean", label: "Satış ekranında öne al" },
    sort: SORT,
    active: { ...PRODUCT_FIELDS.active, label: "Satışta" },
    sold_out: { kind: "boolean", label: "Tükendi", readOnly: true },
  },
  title: "name",
  list: {
    columns: [
      { field: "name" },
      { field: "group", sortable: false },
      { field: "price" },
      { field: "station", sortable: false },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [
      { id: "group", label: "Grup", field: "group", kind: "ref" },
      { id: "station", label: "Yer", field: "station", kind: "ref" },
      { id: "active", label: "Satışta", field: "active", kind: "boolean" },
      { id: "sold-out", label: "Tükendi", field: "sold_out", kind: "boolean" },
    ],
  },
  import: {
    key: "name",
    headers: {
      name: ["ürün", "ürün adı", "ad"],
      group: ["grup", "kategori"],
      price: ["fiyat", "satış fiyatı"],
      vat_rate: ["kdv", "kdv oranı"],
      barcode: ["barkod"],
    },
  },
  export: {
    columns: [
      "name",
      "group",
      "price",
      "portions",
      "vat_rate",
      "station",
      "short_name",
      "kitchen_name",
      "barcode",
      "is_alcohol",
      "active",
    ],
  },
  print: false,
});

/** Seçenek grubu (`catalog.option-group`): how a dish is wanted (its size, without onion, a shot more). */
const OPTION_GROUP = defineRecord({
  id: "option_group",
  module: "catalog",
  class: "main",
  channel: "catalog.option-group",
  terms: { one: "optionGroup", many: "optionGroup.plural" },
  fields: {
    name: NAME,
    min_select: {
      kind: "integer",
      label: "En az seçim",
      min: 0,
      max: 20,
      default: 0,
      required: true,
      help: "0 ise seçmeden geçilir.",
    },
    max_select: {
      kind: "integer",
      label: "En çok seçim",
      min: 1,
      max: 20,
      default: 1,
      required: true,
    },
    options: {
      kind: "rows",
      label: "Seçenekler",
      required: true,
      maxRows: 40,
      columns: {
        name: { kind: "text", label: "Seçenek", required: true, maxLength: 60 },
        price_delta: { kind: "number", label: "Fiyat farkı", scale: "kurus" },
        effect: {
          kind: "choice",
          label: "Etkisi",
          required: true,
          options: OPTION_EFFECTS,
        },
        kitchen_label: { kind: "text", label: "Fişte yazan", maxLength: 40 },
      },
      help: "Çıkarılan seçenek mutfak fişinde kalın yazar.",
    },
    sort: SORT,
  },
  title: "name",
  list: {
    columns: [{ field: "name" }],
    defaultSort: { field: "name", direction: "asc" },
  },
  import: false,
  export: {
    columns: ["name", "min_select", "max_select", "options", "sort"],
  },
  print: false,
  rules: ({ max_select, min_select }) =>
    min_select > max_select
      ? [{ field: "max_select", message: "En az seçimden küçük olamaz." }]
      : [],
});

/** Menü (`catalog.menu`): several products at one price, one chosen from each of its groups. */
const MENU = defineRecord({
  id: "menu",
  module: "catalog",
  class: "main",
  channel: "catalog.menu",
  terms: { one: "menu", many: "menu.plural" },
  fields: {
    name: NAME,
    group: { ...PRODUCT_FIELDS.group, required: true },
    price: {
      kind: "number",
      label: "Fiyat (KDV dahil)",
      scale: "kurus",
      min: 0,
      required: true,
    },
    vat_rate: {
      ...VAT,
      help: "Boş bırakılırsa Kurallar sekmesindeki oran yazılır.",
    },
    exemption: EXEMPTION_FIELD,
    choices: {
      kind: "rows",
      label: "İçindekiler",
      required: true,
      maxRows: 60,
      columns: {
        part: { kind: "text", label: "Bölüm", required: true, maxLength: 40 },
        product: {
          kind: "ref",
          label: "Ürün",
          record: "product",
          display: "name",
          required: true,
        },
        extra: { kind: "number", label: "Fark", scale: "kurus", min: 0 },
      },
      help: "Aynı bölümdeki ürünlerden biri seçilir: Ana ürün, Yan ürün, İçecek.",
    },
    short_name: {
      kind: "text",
      label: "Kısa ad",
      maxLength: 24,
      help: "Satış ekranındaki düğmede yazar.",
    },
    pinned: { kind: "boolean", label: "Satış ekranında öne al" },
    sort: SORT,
    active: { ...PRODUCT_FIELDS.active, label: "Satışta" },
  },
  title: "name",
  list: {
    columns: [{ field: "name" }, { field: "price" }],
    defaultSort: { field: "name", direction: "asc" },
  },
  import: false,
  export: {
    columns: ["name", "group", "price", "vat_rate", "choices", "active"],
  },
  print: false,
});

/** Hazır not (`catalog.note`): what is often said to the kitchen. */
const NOTE_PRESET = defineRecord({
  id: "note_preset",
  module: "catalog",
  class: "main",
  channel: "catalog.note",
  terms: { one: "note", many: "note.plural" },
  fields: {
    text: { ...NAME, label: "Not", maxLength: 60 },
    group: {
      ...PRODUCT_FIELDS.group,
      help: "Boşsa bütün ürünlerde çıkar.",
    },
    sort: SORT,
  },
  title: "text",
  list: {
    columns: [{ field: "text" }, { field: "group", sortable: false }],
    defaultSort: { field: "text", direction: "asc" },
  },
  import: false,
  export: { columns: ["text", "group", "sort"] },
  print: false,
});

export type { OptionEffect };
export {
  MENU,
  NOTE_PRESET,
  OPTION_EFFECTS,
  OPTION_GROUP,
  PRODUCT,
  PRODUCT_GROUP,
};
