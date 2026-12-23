import type { SetupKind } from "./program";

/** Where people order at a counter an order is no "adisyon". */
const COUNTER_WORDS = Object.freeze({
  order: "Sipariş",
  "order.plural": "Siparişler",
  "order.acc": "siparişi",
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
  },
  {
    value: "cafe",
    label: "Kafe",
    description: "Hızlı satış ve masa bir arada.",
    start: "sale",
    without: ["reservations"],
    terms: COUNTER_WORDS,
  },
  {
    value: "fast_food",
    label: "Fast food",
    description: "Tezgâhta satış, sipariş numarası ve paket.",
    start: "sale",
    without: ["floor", "reservations"],
    terms: COUNTER_WORDS,
  },
]);

export { BUSINESS_KINDS };
