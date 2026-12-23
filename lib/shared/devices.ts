/** The paper of a roll printer. */
const ROLL_PAPERS = Object.freeze([
  { value: "receipt-80", label: "80 mm" },
  { value: "receipt-58", label: "58 mm" },
] as const);

type RollPaper = (typeof ROLL_PAPERS)[number]["value"];

/** A place's slip printer and the one that takes over when it does not answer. */
type StationPrinter = {
  /** The system's name of the printer; empty: no slip is printed there. */
  readonly printer: string;
  readonly backup: string;
  readonly paper: RollPaper;
  readonly copies: number;
};

/** What Ayarlar › Cihazlar keeps of the printers (`SETTING.printers`). */
type PrinterSettings = {
  /** The till's printer: bills and payment slips. */
  readonly receipt: { readonly printer: string; readonly paper: RollPaper };
  /** By the station's id. */
  readonly stations: Readonly<Record<string, StationPrinter>>;
};

const NO_PRINTERS: PrinterSettings = Object.freeze({
  receipt: { printer: "", paper: "receipt-80" },
  stations: {},
});

export type { PrinterSettings, RollPaper, StationPrinter };
export { NO_PRINTERS, ROLL_PAPERS };
