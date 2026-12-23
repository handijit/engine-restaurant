/** How an order is paid (engine document section 3.1). */
const TENDER_KINDS = Object.freeze([
  { value: "cash", label: "Nakit" },
  { value: "card", label: "Kart" },
  { value: "transfer", label: "Havale / EFT" },
  { value: "meal_card", label: "Yemek kartı" },
  { value: "credit", label: "Veresiye" },
] as const);

type TenderKind = (typeof TENDER_KINDS)[number]["value"];

/** How the tips are shared out. */
const TIP_RULES = Object.freeze([
  { value: "equal", label: "Eşit" },
  { value: "hours", label: "Çalışma süresine göre" },
] as const);

type TipRule = (typeof TIP_RULES)[number]["value"];

/** What is written on the till by hand: `side` is the way the money goes. */
const CASH_ENTRIES = Object.freeze([
  { value: "expense", label: "Gider", side: "out" },
  { value: "income", label: "Gelir", side: "in" },
  { value: "cash_in", label: "Kasaya para koyma", side: "in" },
  { value: "cash_out", label: "Kasadan para alma", side: "out" },
  { value: "supplier", label: "Tedarikçiye ödeme", side: "out" },
] as const);

type CashEntryKind = (typeof CASH_ENTRIES)[number]["value"];

/** An amount in as many parts; what does not divide goes to the last one. */
const equalParts = (amount: number, parts: number): readonly number[] => {
  const part = Math.floor(amount / parts);
  return Array.from({ length: parts }, (_, index) =>
    index === parts - 1 ? amount - part * (parts - 1) : part
  );
};

export type { CashEntryKind, TenderKind, TipRule };
export { CASH_ENTRIES, equalParts, TENDER_KINDS, TIP_RULES };
