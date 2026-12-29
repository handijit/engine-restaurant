import type { OrderView } from "./views";

/** Where an order that leaves the place stands, with the colour it is shown in. */
const DELIVERY_STATUSES = Object.freeze([
  { value: "new", label: "Yeni", tone: "warning" },
  { value: "preparing", label: "Hazırlanıyor", tone: "info" },
  { value: "ready", label: "Hazır", tone: "success" },
  { value: "on_the_way", label: "Yolda", tone: "info" },
  { value: "delivered", label: "Teslim edildi", tone: "success" },
  { value: "returned", label: "Döndü", tone: "danger" },
  { value: "cancelled", label: "İptal", tone: "neutral" },
] as const);

type DeliveryStatus = (typeof DELIVERY_STATUSES)[number]["value"];

/** What is written of it; the kitchen says the rest (new, preparing, ready). */
const DELIVERY_STEPS = Object.freeze([
  "waiting",
  "on_the_way",
  "delivered",
  "returned",
] as const);

type DeliveryStep = (typeof DELIVERY_STEPS)[number];

/** What is done with an address no zone has. */
const OUT_OF_ZONE_RULES = Object.freeze([
  { value: "warn", label: "Uyar, nedenini sor" },
  { value: "block", label: "Siparişi alma" },
] as const);

type OutOfZoneRule = (typeof OUT_OF_ZONE_RULES)[number]["value"];

/** An order that leaves the place: by courier, or fetched by the customer. */
type DeliveryView = {
  readonly id: string;
  readonly orderId: string;
  readonly no: number;
  readonly isPickup: boolean;
  readonly status: DeliveryStatus;
  readonly contactId: string;
  readonly contact: string;
  readonly phone: string | null;
  readonly addressId: string | null;
  /** The address as it was written on the order; empty for one that is fetched. */
  readonly address: string;
  readonly addressNote: string;
  readonly zoneId: string | null;
  readonly zone: string | null;
  /** The least the zone is served for. */
  readonly minOrder: number;
  readonly channel: string;
  readonly externalRef: string;
  readonly note: string;
  /** What was ordered, in one line. */
  readonly work: string;
  readonly courierId: string | null;
  readonly courier: string | null;
  readonly openedAt: string;
  /** When it was promised. */
  readonly dueAt: string | null;
  readonly outAt: string | null;
  readonly deliveredAt: string | null;
  /** The promise is past and it is not there yet. */
  readonly isLate: boolean;
  readonly total: number;
  readonly due: number;
  /** Something of it was not sent to the kitchen. */
  readonly hasUnsent: boolean;
};

/** A courier's account: the cash of the doors, with the change they left with. */
type CourierAccount = {
  readonly id: string;
  readonly name: string;
  readonly phone: string | null;
  /** What they should hand over now. */
  readonly cash: number;
  /** The orders with them. */
  readonly onTheWay: number;
  /** What they brought since they last handed over. */
  readonly delivered: number;
};

/** The cash a courier handed over. */
type CourierSettlement = {
  readonly id: string;
  readonly courier: string;
  readonly at: string;
  readonly expected: number;
  readonly counted: number;
  /** Counted less expected: below zero it was short. */
  readonly difference: number;
  readonly isReversed: boolean;
};

type CourierState = {
  readonly couriers: readonly CourierAccount[];
  /** The open day's, the newest first. */
  readonly settlements: readonly CourierSettlement[];
};

/** What the page of an order that leaves the place shows. */
type DeliveryDetail = {
  readonly delivery: DeliveryView;
  readonly order: OrderView;
};

export type {
  CourierAccount,
  CourierSettlement,
  CourierState,
  DeliveryDetail,
  DeliveryStatus,
  DeliveryStep,
  DeliveryView,
  OutOfZoneRule,
};
export { DELIVERY_STATUSES, DELIVERY_STEPS, OUT_OF_ZONE_RULES };
