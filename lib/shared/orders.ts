import type { OptionEffect } from "./records/catalog";

/** How an order is served (engine document section 3.1). */
const ORDER_KINDS = Object.freeze([
  { value: "table", label: "Masa" },
  { value: "counter", label: "Tezgâh" },
  { value: "takeaway", label: "Paket" },
  { value: "delivery", label: "Paket servis" },
  { value: "pickup", label: "Gel al" },
] as const);

type OrderKind = (typeof ORDER_KINDS)[number]["value"];

/** Where an order stands, with the colour it is shown in (`ux/restaurant.md` section 3). */
const ORDER_STATUSES = Object.freeze([
  { value: "open", label: "Açık", tone: "info" },
  { value: "bill_requested", label: "Hesap istendi", tone: "warning" },
  { value: "paid", label: "Ödendi", tone: "success" },
  { value: "merged", label: "Birleştirildi", tone: "neutral" },
  { value: "cancelled", label: "İptal", tone: "neutral" },
] as const);

type OrderStatus = (typeof ORDER_STATUSES)[number]["value"];

/** Where a line is on its way from the order to the table. */
const PREP_STATUSES = Object.freeze([
  { value: "draft", label: "Gönderilmedi", tone: "neutral" },
  { value: "sent", label: "Hazırlanıyor", tone: "info" },
  { value: "ready", label: "Hazır", tone: "success" },
  { value: "served", label: "Servis edildi", tone: "neutral" },
] as const);

type PrepStatus = (typeof PREP_STATUSES)[number]["value"];

/** The order dishes come to the table in; 0 comes at once. */
const COURSES = Object.freeze([
  { value: 0, label: "Sırasız" },
  { value: 1, label: "Başlangıç" },
  { value: 2, label: "Ana yemek" },
  { value: 3, label: "Tatlı" },
] as const);

const courseName = (course: number): string =>
  COURSES.find(({ value }) => value === course)?.label ?? "";

/** What a kitchen slip says happened. */
const TICKET_KINDS = Object.freeze([
  { value: "new", label: "Yeni sipariş" },
  { value: "fire", label: "Sırası geldi" },
  { value: "void", label: "İptal" },
  { value: "moved", label: "Masa değişti" },
] as const);

type TicketKind = (typeof TICKET_KINDS)[number]["value"];

/** 1 in `Qty4`. */
const ONE = 10_000;

/** An option as it was chosen, kept with its line whatever becomes of the list. */
type ChosenOption = {
  readonly id: string;
  readonly name: string;
  readonly effect: OptionEffect;
  readonly priceDelta: number;
  readonly kitchenLabel: string;
};

/** A quantity (`Qty4`) at a unit price, in kuruş. */
const amountOf = (qty: number, unitPrice: number): number =>
  Math.round((qty * unitPrice) / ONE);

/** The part of an amount that goes with a part of a quantity. */
const shareOf = (amount: number, part: number, whole: number): number =>
  Math.round((amount * part) / whole);

/** Whether anything of the menu is on it: bringing alone is no order. */
const hasDishes = ({
  lines,
}: {
  readonly lines: readonly { readonly isFee: boolean; readonly qty: number }[];
}): boolean => lines.some(({ isFee, qty }) => !isFee && qty !== 0);

/** What is asked for bringing an order, as its line says it. */
const FEE_NAME = "Teslimat ücreti";

/** What an order is called: its table, or its number of the day. */
const orderName = ({
  no,
  tables,
}: {
  readonly no: number;
  readonly tables: readonly { readonly name: string }[];
}): string =>
  tables.length === 0
    ? `Sipariş ${String(no)}`
    : tables.map(({ name }) => name).join(" + ");

export type { ChosenOption, OrderKind, OrderStatus, PrepStatus, TicketKind };
export {
  amountOf,
  courseName,
  COURSES,
  FEE_NAME,
  hasDishes,
  ONE,
  ORDER_KINDS,
  ORDER_STATUSES,
  orderName,
  PREP_STATUSES,
  shareOf,
  TICKET_KINDS,
};
