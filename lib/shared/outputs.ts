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
});

export { OUTPUT, OUTPUT_NAMES };
