import { VAT_RATE_SETTING } from "@handijitcom/app-kit";
import type { JsonValue } from "@handijitcom/data";
import { BANK_ACCOUNTS_SETTING } from "@handijitcom/engine-kit";

import { NO_PRINTERS } from "./devices";

/** The settings the engine reads, by what they are about. */
const SETTING = Object.freeze({
  /** The kind of business chosen at the first start (`core.preset.apply`); it never changes. */
  kind: "preset",
  /** The ready entries put in once: one the user removed stays removed. */
  installed: "preset.installed",
  /** The VAT (`Pct2`) of a card that says none: Ayarlar, Firma; an alcoholic drink and a material have their own. */
  vat: VAT_RATE_SETTING,
  vatAlcohol: "vat.alcohol",
  vatMaterials: "vat.materials",
  /** The printers of the till and of each station (`PrinterSettings`). */
  printers: "devices.printers",
  /** The receipt printer whose port opens the drawer (`DrawerSettings`). */
  drawer: "devices.drawer",
  /** A table open longer than this many minutes is shown red. */
  longOpen: "floor.long_open_min",
  /** Where the guests read the menu: the address the tables' codes open. */
  menuLink: "menu.link",
  /** What is done with an address no zone has (`OutOfZoneRule`). */
  outOfZone: "delivery.out_of_zone",
  /** How long before its hour a table shows its reservation, and how long it is kept. */
  reservedBefore: "reservations.badge_min",
  reservedFor: "reservations.duration_min",
  /** How many hours before the guests are called who have not confirmed; 0: nobody is. */
  callBefore: "reservations.call_hours",
} as const);

/** Every setting's value until the user changes it. */
const SETTING_DEFAULTS: Readonly<Record<string, JsonValue>> = Object.freeze({
  [SETTING.kind]: null,
  [SETTING.installed]: [],
  // The IBANs an invoice and a statement ask to be paid into.
  [BANK_ACCOUNTS_SETTING]: [],
  // Yeme içme and alcoholic drinks (program-docs `YASAL.md`).
  [SETTING.vat]: 1000,
  [SETTING.vatAlcohol]: 2000,
  [SETTING.vatMaterials]: 100,
  [SETTING.printers]: NO_PRINTERS as unknown as JsonValue,
  [SETTING.drawer]: { host: "", port: 9_100 },
  [SETTING.longOpen]: 120,
  [SETTING.menuLink]: "",
  [SETTING.outOfZone]: "warn",
  [SETTING.reservedBefore]: 30,
  [SETTING.reservedFor]: 120,
  [SETTING.callBefore]: 3,
  "messaging.text.reservation":
    "Merhaba {müşteri}, {tarih} günü saat {saat} için {kişi} kişilik rezervasyonunuz alındı. {firma} {telefon}",
  "messaging.text.reservationReminder":
    "Merhaba {müşteri}, {tarih} günü saat {saat} için {kişi} kişilik rezervasyonunuzu hatırlatırız. Gelemeyecekseniz bize yazın. {firma} {telefon}",
  "messaging.text.onTheWay":
    "Merhaba {müşteri}, {siparişNo} numaralı siparişiniz yola çıktı. Ödenecek tutar: {tutar}. {firma} {telefon}",
});

export { SETTING, SETTING_DEFAULTS };
