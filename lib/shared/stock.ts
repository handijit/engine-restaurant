import { lineAmount } from "@handijitcom/decimal";
import type { Price4, Qty4 } from "@handijitcom/decimal";

/** What a material is counted in: its own unit, and the smaller one a recipe is written in. */
const MATERIAL_UNITS = Object.freeze([
  { value: "kg", label: "Kilogram (kg)", small: "g", parts: 1_000 },
  { value: "lt", label: "Litre (lt)", small: "ml", parts: 1_000 },
  { value: "adet", label: "Adet", small: "adet", parts: 1 },
] as const);

type MaterialUnit = (typeof MATERIAL_UNITS)[number]["value"];

const unitOf = (unit: string): (typeof MATERIAL_UNITS)[number] =>
  MATERIAL_UNITS.find(
    ({ value }) => value === unit
  ) as (typeof MATERIAL_UNITS)[number];

/** A quantity (`Qty4`) as a sentence writes it: 1,5 kg. */
const qtyText = (qty: number, unit = ""): string =>
  `${(qty / 10_000).toLocaleString("tr-TR", { maximumFractionDigits: 3 })} ${unit}`.trim();

/** The same as a recipe writes it: 180 g for 0,18 kg. */
const smallText = (qty: number, unit: string): string => {
  const { parts, small } = unitOf(unit);
  return `${((qty * parts) / 10_000).toLocaleString("tr-TR", { maximumFractionDigits: 2 })} ${small}`;
};

/** What can be bought of it: a counted material only whole, 13 bottles for 12,8. */
const buyable = (qty: number, unit: string): number =>
  unitOf(unit).parts === 1 ? Math.ceil(qty / 10_000) * 10_000 : qty;

/** What a line of a supplier's paper comes to with its VAT, in kuruş. */
const goodsLineTotal = ({
  pricesIncludeVat,
  qty,
  unitPrice,
  vatRate,
}: {
  readonly qty: number;
  /** `Price4`, of one of what it is bought in. */
  readonly unitPrice: number;
  readonly vatRate: number;
  readonly pricesIncludeVat: boolean;
}): number => {
  const amount = lineAmount(qty as Qty4, unitPrice as Price4) as number;
  return pricesIncludeVat
    ? amount
    : amount + Math.round((amount * vatRate) / 10_000);
};

/** How a material stands, the most pressing first. */
const STOCK_STATES = Object.freeze([
  { value: "expired", label: "Son kullanma geçti", tone: "danger" },
  { value: "out", label: "Tükendi", tone: "danger" },
  { value: "critical", label: "Kritik seviyede", tone: "warning" },
  { value: "enough", label: "Yeterli", tone: "success" },
  { value: "made", label: "İşletmede hazırlanır", tone: "neutral" },
] as const);

type StockState = (typeof STOCK_STATES)[number]["value"];

const COUNT_STATUSES = Object.freeze([
  { value: "open", label: "Sürüyor", tone: "info" },
  { value: "posted", label: "Tamamlandı", tone: "success" },
  { value: "reversed", label: "Geri alındı", tone: "neutral" },
  { value: "cancelled", label: "Vazgeçildi", tone: "neutral" },
] as const);

/** How far an order to a supplier has come. */
const PURCHASE_STATUSES = Object.freeze([
  { value: "draft", label: "Taslak", tone: "neutral" },
  { value: "given", label: "Verildi", tone: "info" },
  { value: "partial", label: "Bir kısmı geldi", tone: "warning" },
  { value: "done", label: "Tamamı geldi", tone: "success" },
  { value: "closed", label: "Kalanı beklenmiyor", tone: "neutral" },
  { value: "cancelled", label: "İptal edildi", tone: "neutral" },
] as const);

type PurchaseStatus = (typeof PURCHASE_STATUSES)[number]["value"];

type CountStatus = (typeof COUNT_STATUSES)[number]["value"];

export type { CountStatus, MaterialUnit, PurchaseStatus, StockState };
export {
  buyable,
  COUNT_STATUSES,
  goodsLineTotal,
  MATERIAL_UNITS,
  PURCHASE_STATUSES,
  qtyText,
  smallText,
  STOCK_STATES,
  unitOf,
};
