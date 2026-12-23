/** What a material is counted in: its own unit, and the smaller one a recipe is written in. */
const MATERIAL_UNITS = Object.freeze([
  { value: "kg", label: "Kilogram (kg)", small: "g", parts: 1_000 },
  { value: "lt", label: "Litre (lt)", small: "ml", parts: 1_000 },
  { value: "adet", label: "Adet", small: "adet", parts: 1 },
] as const);

type MaterialUnit = (typeof MATERIAL_UNITS)[number]["value"];

const unitOf = (unit: string): (typeof MATERIAL_UNITS)[number] =>
  MATERIAL_UNITS.find(({ value }) => value === unit) ?? MATERIAL_UNITS[2];

/** A quantity (`Qty4`) as a sentence writes it: 1,5 kg. */
const qtyText = (qty: number, unit = ""): string =>
  `${(qty / 10_000).toLocaleString("tr-TR", { maximumFractionDigits: 3 })} ${unit}`.trim();

/** The same as a recipe writes it: 180 g for 0,18 kg. */
const smallText = (qty: number, unit: string): string => {
  const { parts, small } = unitOf(unit);
  return `${((qty * parts) / 10_000).toLocaleString("tr-TR", { maximumFractionDigits: 2 })} ${small}`;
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

type CountStatus = (typeof COUNT_STATUSES)[number]["value"];

export type { CountStatus, MaterialUnit, StockState };
export {
  COUNT_STATUSES,
  MATERIAL_UNITS,
  qtyText,
  smallText,
  STOCK_STATES,
  unitOf,
};
