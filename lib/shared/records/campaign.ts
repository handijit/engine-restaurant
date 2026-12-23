import { defineRecord } from "@handijitcom/engine-kit";

/** What a campaign gives. */
const CAMPAIGN_KINDS = Object.freeze([
  { value: "percent", label: "Yüzde indirim" },
  { value: "price", label: "Kampanya fiyatı" },
  { value: "buy_pay", label: "X al Y öde" },
] as const);

type CampaignKind = (typeof CAMPAIGN_KINDS)[number]["value"];

/** Where a campaign stands today. */
const CAMPAIGN_STATUSES = Object.freeze([
  { value: "active", label: "Etkin", tone: "success" },
  { value: "upcoming", label: "Başlayacak", tone: "info" },
  { value: "ended", label: "Bitti", tone: "neutral" },
  { value: "off", label: "Kapalı", tone: "neutral" },
] as const);

type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number]["value"];

/** The days a campaign runs on: every set a week is planned by, and each day alone. */
const CAMPAIGN_DAYS = Object.freeze([
  { value: "1234567", label: "Her gün" },
  { value: "12345", label: "Hafta içi" },
  { value: "67", label: "Hafta sonu" },
  { value: "1", label: "Pazartesi" },
  { value: "2", label: "Salı" },
  { value: "3", label: "Çarşamba" },
  { value: "4", label: "Perşembe" },
  { value: "5", label: "Cuma" },
  { value: "6", label: "Cumartesi" },
  { value: "7", label: "Pazar" },
] as const);

const NAME = {
  kind: "text",
  label: "Ad",
  required: true,
  maxLength: 80,
  search: true,
} as const;

/** Kampanya (`pricing.promotion`): what is taken off by itself, on its days and in its hours. */
const CAMPAIGN = defineRecord({
  id: "campaign",
  module: "pricing",
  class: "main",
  channel: "pricing.promotion",
  terms: { one: "campaign", many: "campaign.plural" },
  fields: {
    name: { ...NAME, help: "Adisyonda ürünün altında yazar." },
    kind: {
      kind: "choice",
      label: "Tür",
      required: true,
      default: "percent",
      options: CAMPAIGN_KINDS,
    },
    percent: {
      kind: "number",
      label: "İndirim oranı (%)",
      scale: "pct2",
      min: 1,
      max: 10_000,
      required: true,
      visibleWhen: { field: "kind", is: "percent" },
    },
    price: {
      kind: "number",
      label: "Kampanya fiyatı (KDV dahil)",
      scale: "kurus",
      min: 0,
      required: true,
      visibleWhen: { field: "kind", is: "price" },
      help: "Birden çok porsiyonu olan ürüne uygulanmaz; onun için yüzde indirim seçin.",
    },
    buy: {
      kind: "integer",
      label: "Alınan adet",
      min: 2,
      max: 100,
      required: true,
      visibleWhen: { field: "kind", is: "buy_pay" },
    },
    pay: {
      kind: "integer",
      label: "Ödenen adet",
      min: 1,
      max: 99,
      required: true,
      visibleWhen: { field: "kind", is: "buy_pay" },
    },
    products: {
      kind: "ref-list",
      label: "Ürünler",
      record: "product",
      display: "name",
      help: "Ürün, menü ve grup boşsa hepsinde geçerlidir. Alkollü içecek kampanyaya girmez, seçenek farkları indirilmez.",
    },
    menus: {
      kind: "ref-list",
      label: "Menüler",
      record: "menu",
      display: "name",
    },
    groups: {
      kind: "ref-list",
      label: "Ürün grupları",
      record: "product_group",
      display: "name",
    },
    days: {
      kind: "choice",
      label: "Günler",
      required: true,
      default: "1234567",
      options: CAMPAIGN_DAYS,
    },
    time_from: { kind: "time-of-day", label: "Başlangıç saati" },
    time_to: {
      kind: "time-of-day",
      label: "Bitiş saati",
      help: "Saatler boşsa bütün gün geçerlidir. Bu saate kadar eklenen ürün kampanyalı kalır.",
    },
    valid_from: { kind: "date", label: "İlk gün" },
    valid_to: { kind: "date", label: "Son gün" },
    active: { kind: "boolean", label: "Açık", default: true },
    status: {
      kind: "choice",
      label: "Durum",
      options: CAMPAIGN_STATUSES,
      readOnly: true,
    },
    summary: { kind: "text", label: "İndirim", readOnly: true },
  },
  title: "name",
  list: {
    columns: [
      { field: "name" },
      { field: "summary", sortable: false },
      { field: "status", sortable: false },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [
      { id: "status", label: "Durum", field: "status", kind: "choice" },
    ],
  },
  import: false,
  export: {
    columns: [
      "name",
      "kind",
      "summary",
      "days",
      "time_from",
      "time_to",
      "valid_from",
      "valid_to",
      "status",
    ],
  },
  print: false,
  rules: ({ buy, kind, pay, time_from, time_to, valid_from, valid_to }) => [
    ...(kind === "buy_pay" && Number(pay) >= Number(buy)
      ? [{ field: "pay" as const, message: "Alınan adetten az olmalı." }]
      : []),
    ...((time_from ?? null) === null && (time_to ?? null) !== null
      ? [
          {
            field: "time_from" as const,
            message: "Başlangıç saatini de yazın.",
          },
        ]
      : []),
    ...((time_to ?? null) === null && (time_from ?? null) !== null
      ? [{ field: "time_to" as const, message: "Bitiş saatini de yazın." }]
      : []),
    ...((valid_from ?? null) !== null &&
    (valid_to ?? null) !== null &&
    (valid_to as string) < (valid_from as string)
      ? [{ field: "valid_to" as const, message: "İlk günden önce olamaz." }]
      : []),
  ],
});

/** Damga kuralı (`loyalty.rule`): how many of what is drunk for one free. */
const STAMP_RULE = defineRecord({
  id: "stamp_rule",
  module: "loyalty",
  class: "main",
  channel: "loyalty.rule",
  terms: { one: "stampRule", many: "stampRule.plural" },
  fields: {
    name: NAME,
    groups: {
      kind: "ref-list",
      label: "Damga kazandıran gruplar",
      record: "product_group",
      display: "name",
      required: true,
      help: "Bu gruplardaki her ürün bir damga kazandırır. Alkollü içecek ve ikram kazandırmaz.",
    },
    stamps: {
      kind: "integer",
      label: "Ödül için damga",
      min: 1,
      max: 100,
      default: 9,
      required: true,
    },
    reward: {
      kind: "ref",
      label: "Ödül",
      record: "product",
      display: "name",
      required: true,
    },
    active: {
      kind: "boolean",
      label: "Açık",
      default: true,
      help: "Kapatılınca yeni damga verilmez; birikmiş damgalar kullanılabilir.",
    },
  },
  title: "name",
  list: {
    columns: [
      { field: "name" },
      { field: "stamps", sortable: false },
      { field: "reward", sortable: false },
      { field: "active", sortable: false },
    ],
    defaultSort: { field: "name", direction: "asc" },
  },
  import: false,
  export: { columns: ["name", "groups", "stamps", "reward", "active"] },
  print: false,
});

export type { CampaignKind, CampaignStatus };
export {
  CAMPAIGN,
  CAMPAIGN_DAYS,
  CAMPAIGN_KINDS,
  CAMPAIGN_STATUSES,
  STAMP_RULE,
};
