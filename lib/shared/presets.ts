import type { TenderKind } from "./billing";
import type { ReasonKind, StockEffect } from "./reasons";

/** A reason the program comes with. */
type ReasonPreset = {
  readonly kind: ReasonKind;
  readonly label: string;
  /** Only where materials were taken already. Default `none`. */
  readonly stockEffect?: StockEffect;
};

/** What the program starts with; the user changes, adds to and removes all of it. */
type Presets = {
  readonly reasons: readonly ReasonPreset[];
  /** Where orders are made, each with its target in minutes. */
  readonly stations: readonly {
    readonly name: string;
    readonly targetMin: number;
  }[];
  /** What is often said to the kitchen. */
  readonly notes: readonly string[];
  /** The ways to pay, in the order they are offered. */
  readonly tenders: readonly {
    readonly name: string;
    readonly kind: TenderKind;
    readonly opensDrawer?: boolean;
  }[];
};

const ENGINE_PRESETS: Presets = Object.freeze({
  reasons: [
    { kind: "void", label: "Müşteri vazgeçti", stockEffect: "return" },
    { kind: "void", label: "Yanlış girildi", stockEffect: "return" },
    { kind: "void", label: "Müşteri beğenmedi", stockEffect: "waste" },
    { kind: "comp", label: "İşletmenin ikramı" },
    { kind: "comp", label: "Gecikme nedeniyle" },
    { kind: "discount", label: "Sürekli müşteri" },
    { kind: "discount", label: "Personel yemeği" },
    { kind: "refund", label: "Müşteri beğenmedi", stockEffect: "waste" },
    { kind: "refund", label: "Yanlış tahsilat" },
    { kind: "cancel", label: "Müşteri vazgeçti", stockEffect: "return" },
    { kind: "cancel", label: "Yanlış açıldı", stockEffect: "return" },
    { kind: "price_override", label: "Anlaşmalı fiyat" },
    { kind: "price_override", label: "Menü fiyatı güncel değil" },
    { kind: "out_of_zone", label: "Yakın adres" },
    { kind: "out_of_zone", label: "Sürekli müşteri" },
    { kind: "credit_limit", label: "Ödeme sözü verildi" },
    { kind: "drawer", label: "Para bozma" },
    { kind: "drawer", label: "Kasa kontrolü" },
  ],
  stations: [
    { name: "Mutfak", targetMin: 15 },
    { name: "Bar", targetMin: 5 },
  ],
  notes: ["Acısız", "Az pişmiş", "Çok pişmiş", "Tuzsuz", "Sonra gelsin"],
  tenders: [
    { name: "Nakit", kind: "cash", opensDrawer: true },
    { name: "Kart", kind: "card" },
    { name: "Yemek kartı", kind: "meal_card" },
    { name: "Havale / EFT", kind: "transfer" },
    { name: "Veresiye", kind: "credit" },
  ],
});

export type { Presets, ReasonPreset };
export { ENGINE_PRESETS };
