import type { OrderKind } from "./orders";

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
  /** The printer of a kind of order that has one of its own: the packets' by the door. */
  readonly byKind?: Readonly<Partial<Record<OrderKind, string>>>;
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

/** The receipt printer on the network whose drawer port opens the drawer (`SETTING.drawer`). */
type DrawerSettings = {
  /** Its address on the network; empty: no drawer. */
  readonly host: string;
  readonly port: number;
};

const NO_PRINTERS: PrinterSettings = Object.freeze({
  receipt: { printer: "", paper: "receipt-80" },
  stations: {},
});

/** The kitchen's screen in a window of its own, for a second monitor. */
const KITCHEN_WINDOW = Object.freeze({
  id: "kitchen",
  path: "/mutfak",
  title: "Mutfak ekranı",
});

export type { DrawerSettings, PrinterSettings, RollPaper, StationPrinter };
export { KITCHEN_WINDOW, NO_PRINTERS, ROLL_PAPERS };
