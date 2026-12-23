/** The engine's printed outputs (engine document section 6.2). */
const OUTPUT = Object.freeze({
  kitchenTicket: "kitchen-ticket",
  bill: "bill",
  paymentSlip: "payment-slip",
  receipt: "receipt",
  invoice: "invoice",
  accountStatement: "account-statement",
  addressSlip: "address-slip",
  courierStatement: "courier-statement",
  reservationList: "reservation-list",
  countSheet: "count-sheet",
  recipeCard: "recipe-card",
  toBuy: "to-buy",
  purchaseOrder: "purchase-order",
  dayEnd: "cash-close",
  priceList: "menu-list",
  cupLabel: "cup-label",
  tableCode: "table-qr",
} as const);

/** Each output's name, on screen and as a file, by the code a page asks for it with. */
const OUTPUT_NAMES: Readonly<Record<string, string>> = Object.freeze({
  [OUTPUT.kitchenTicket]: "Mutfak fişi",
  [OUTPUT.bill]: "Hesap dökümü",
  [OUTPUT.paymentSlip]: "Ödeme fişi",
  [OUTPUT.receipt]: "Tahsilat makbuzu",
  [OUTPUT.invoice]: "Fatura",
  [OUTPUT.accountStatement]: "Hesap dökümü",
  [OUTPUT.addressSlip]: "Adres fişi",
  [OUTPUT.courierStatement]: "Kurye hesabı",
  [OUTPUT.reservationList]: "Rezervasyon listesi",
  [OUTPUT.countSheet]: "Sayım listesi",
  [OUTPUT.recipeCard]: "Reçete kartı",
  [OUTPUT.toBuy]: "Alınacaklar listesi",
  [OUTPUT.purchaseOrder]: "Tedarikçi siparişi",
  [OUTPUT.dayEnd]: "Gün sonu tutanağı",
  [OUTPUT.priceList]: "Fiyat listesi",
  [OUTPUT.cupLabel]: "Bardak etiketi",
  [OUTPUT.tableCode]: "Masa karekodu",
});

export { OUTPUT, OUTPUT_NAMES };
