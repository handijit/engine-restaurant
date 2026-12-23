import { ENGINE_PRESETS } from "./presets";
import type { OptionGroupPreset } from "./presets";
import type { SetupKind } from "./program";
import type { OptionEffect } from "./records/catalog";

/** Where people order at a counter an order is no "adisyon". */
const COUNTER_WORDS = Object.freeze({
  order: "Sipariş",
  "order.plural": "Siparişler",
  "order.acc": "siparişi",
  "order.with": "siparişle",
  "order.to": "siparişe",
});

const choices = (
  effect: OptionEffect,
  ...names: readonly string[]
): OptionGroupPreset["options"] => names.map((name) => ({ name, effect }));

/** What is left out of a dish, said loudly to the kitchen. */
const without = (...names: readonly string[]): OptionGroupPreset => ({
  name: "Çıkarılacaklar",
  max: names.length,
  options: names.map((name) => ({
    name: `${name} çıkar`,
    effect: "remove",
    kitchenLabel: `${name} YOK`,
  })),
});

/**
 * The kinds of business a program asks for at its first start (ORTAK section 8). A kind leaves
 * out what it has no use for, says a few words its own way and opens on its own page.
 */
const BUSINESS_KINDS: readonly SetupKind[] = Object.freeze([
  {
    value: "restaurant",
    label: "Restoran",
    description: "Masaya servis, garson, mutfak ve rezervasyon.",
    start: "tables",
    // Coffee is stamped, dinner is not.
    without: ["loyalty"],
    presets: {
      halls: ["İç salon", "Bahçe", "Teras"],
      optionGroups: [
        {
          name: "Pişme derecesi",
          options: choices("choose", "Az pişmiş", "Orta", "Çok pişmiş"),
        },
        without("Soğan", "Domates", "Acı"),
        {
          name: "Garnitür",
          options: choices("choose", "Pilav", "Patates", "Salata"),
        },
        {
          name: "Ekstra malzeme",
          max: 2,
          options: choices("add", "Ekstra kaşar", "Yumurta"),
        },
      ],
    },
  },
  {
    value: "cafe",
    label: "Kafe",
    description: "Hızlı satış ve masa bir arada.",
    start: "sale",
    without: ["reservations"],
    terms: {
      ...COUNTER_WORDS,
      sendTo: "Hazırlığa",
      waiter: "Barista",
      "waiter.plural": "Baristalar",
      "waiter.acc": "baristayı",
    },
    presets: {
      halls: ["İç salon"],
      // Most of it is made at the bar.
      stations: [
        { name: "Bar", targetMin: 5 },
        { name: "Mutfak", targetMin: 15 },
      ],
      notes: ["Şekersiz", "Az şekerli", "Buzsuz", "Az buzlu", "Sonra gelsin"],
      reasons: [
        ...ENGINE_PRESETS.reasons,
        { kind: "comp", label: "Personel içeceği" },
      ],
      optionGroups: [
        {
          name: "Boy",
          min: 1,
          options: choices("choose", "Küçük", "Orta", "Büyük"),
        },
        {
          name: "Süt türü",
          options: choices(
            "choose",
            "Laktozsuz süt",
            "Yulaf sütü",
            "Badem sütü"
          ),
        },
        {
          name: "Şurup",
          max: 2,
          options: choices("add", "Karamel", "Vanilya", "Fındık"),
        },
        { name: "Ek shot", options: choices("add", "Ek shot") },
        { name: "Sıcaklık", options: choices("choose", "Sıcak", "Soğuk") },
      ],
    },
  },
  {
    value: "fast_food",
    label: "Fast food",
    description: "Tezgâhta satış, sipariş numarası ve paket.",
    start: "sale",
    without: ["floor", "reservations"],
    terms: COUNTER_WORDS,
    presets: {
      notes: ["Acısız", "Sosu ayrı", "Az tuzlu", "Sonra gelsin"],
      optionGroups: [
        without("Soğan", "Turşu", "Domates", "Mayonez"),
        { name: "Acı", options: choices("choose", "Acılı", "Acısız") },
        {
          name: "Ekstra malzeme",
          max: 2,
          options: choices("add", "Ek peynir", "Çift et"),
        },
      ],
      campaigns: [
        { name: "2 al 1 öde", buy: 2, pay: 1 },
        {
          name: "Öğle menüsü",
          percent: 1_000,
          days: [1, 2, 3, 4, 5],
          from: "12:00",
          to: "14:00",
        },
        { name: "Öğrenci indirimi", percent: 1_000 },
      ],
    },
  },
]);

export { BUSINESS_KINDS };
