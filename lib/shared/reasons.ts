/** What asks for a reason (engine document section 0, "Gerekçe"), by the reason's kind. */
const REASON_KINDS = Object.freeze([
  { value: "void", label: "Satır iptali" },
  { value: "comp", label: "İkram" },
  { value: "discount", label: "İndirim" },
  { value: "refund", label: "İade" },
  { value: "cancel", label: "Sipariş iptali" },
  { value: "price_override", label: "Fiyat değiştirme" },
  { value: "out_of_zone", label: "Bölge dışı teslimat" },
  { value: "credit_limit", label: "Veresiye limiti aşımı" },
  { value: "drawer", label: "Çekmece açma" },
] as const);

type ReasonKind = (typeof REASON_KINDS)[number]["value"];

/** What becomes of the materials of a line that is taken back. */
const STOCK_EFFECTS = Object.freeze([
  { value: "return", label: "Stoğa döner" },
  { value: "waste", label: "Fire yazılır" },
  { value: "none", label: "Etkisi yok" },
] as const);

type StockEffect = (typeof STOCK_EFFECTS)[number]["value"];

/** The kinds whose reason says what became of the materials; a cancelled order is asked it itself. */
const STOCK_REASONS: readonly ReasonKind[] = ["void", "refund"];

/** What the audit writes down, each with a reason (engine document section 3.1). */
const AUDIT_ACTIONS = Object.freeze([
  { value: "void", label: "Satır iptali" },
  { value: "comp", label: "İkram" },
  { value: "discount", label: "İndirim" },
  { value: "refund", label: "İade" },
  { value: "cancel", label: "Sipariş iptali" },
  { value: "move_table", label: "Masa değişikliği" },
  { value: "merge", label: "Birleştirme" },
  { value: "move_lines", label: "Satır taşıma" },
  { value: "price_override", label: "Fiyat değiştirme" },
  { value: "drawer_open", label: "Çekmece açma" },
  { value: "reopen_bill", label: "Hesaptan sonra ekleme" },
  { value: "out_of_zone", label: "Bölge dışı teslimat" },
  { value: "credit_limit", label: "Veresiye limiti aşımı" },
] as const);

type AuditAction = (typeof AUDIT_ACTIONS)[number]["value"];

export type { AuditAction, ReasonKind, StockEffect };
export { AUDIT_ACTIONS, REASON_KINDS, STOCK_EFFECTS, STOCK_REASONS };
