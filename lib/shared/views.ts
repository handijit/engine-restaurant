// What the operations answer the screens with.
import type { TenderKind } from "./billing";
import type {
  ChosenOption,
  OrderKind,
  OrderStatus,
  PrepStatus,
} from "./orders";
import type { OptionEffect } from "./records/catalog";
import type { TableShape } from "./records/floor";

/** A portion as it is sold; the first is chosen by itself. */
type Portion = {
  readonly id: string;
  /** Empty for the one portion of a product without others. */
  readonly name: string;
  /** Kuruş, VAT included. */
  readonly price: number;
  /** `Qty4`: what the recipe is multiplied by. */
  readonly factor: number;
};

type Option = {
  readonly id: string;
  readonly name: string;
  readonly priceDelta: number;
  readonly effect: OptionEffect;
  /** What the kitchen slip says; the name when it says nothing of its own. */
  readonly kitchenLabel: string;
};

type OptionGroup = {
  readonly id: string;
  readonly name: string;
  readonly min: number;
  readonly max: number;
  readonly options: readonly Option[];
};

/** A part of a menu: one of its products is chosen; a part with one product has it. */
type MenuPart = {
  readonly name: string;
  readonly products: readonly {
    readonly id: string;
    readonly name: string;
    readonly extra: number;
    readonly isSoldOut: boolean;
  }[];
};

/** A product with everything the sale and the kitchen ask of it. */
type SaleCard = {
  readonly id: string;
  readonly name: string;
  readonly kitchenName: string;
  readonly groupId: string;
  readonly vatRate: number;
  /** Where it is made: its own place, else its group's. */
  readonly stationId: string | null;
  /** Its group's place in the meal. */
  readonly course: number;
  readonly isAlcohol: boolean;
  readonly isMenu: boolean;
  readonly isSoldOut: boolean;
  readonly portions: readonly Portion[];
  readonly optionGroups: readonly OptionGroup[];
  readonly parts: readonly MenuPart[];
};

/** A button of the sales screen. */
type GridProduct = {
  readonly id: string;
  readonly name: string;
  readonly groupId: string;
  readonly price: number;
  readonly pinned: boolean;
  readonly isSoldOut: boolean;
  /** Choosing it asks something: a portion, an option, a menu's parts. */
  readonly asks: boolean;
};

type SalesGrid = {
  readonly groups: readonly { readonly id: string; readonly name: string }[];
  readonly products: readonly GridProduct[];
};

/** A line as the screens show it: what was taken back of it is taken off. */
type OrderLine = {
  readonly id: string;
  /** Null on what is asked for bringing the order. */
  readonly productId: string | null;
  readonly isFee: boolean;
  readonly name: string;
  readonly portion: string;
  readonly options: readonly ChosenOption[];
  /** A menu's dishes. */
  readonly parts: readonly {
    readonly name: string;
    readonly options: readonly ChosenOption[];
    readonly status: PrepStatus;
  }[];
  readonly note: string;
  readonly course: number;
  readonly held: boolean;
  /** What is left of it (`Qty4`); 0 when it is taken back whole. */
  readonly qty: number;
  readonly voided: number;
  /** How much of it is paid, of a bill divided by its dishes. */
  readonly paidQty: number;
  readonly unitPrice: number;
  readonly listPrice: number;
  /** Before the discount. */
  readonly amount: number;
  /** What is taken off this line alone, by hand and by a campaign. */
  readonly discount: number;
  /** Its part of what is taken off the whole order. */
  readonly orderOff: number;
  /** The campaign on it, empty for none, and its part of the discount. */
  readonly campaign: string;
  readonly campaignAmount: number;
  /** What is asked for it, its part of the order's discount off; 0 when it is given free. */
  readonly total: number;
  readonly isComp: boolean;
  readonly taxRate: number;
  /** All a kitchen made of it is marked as served: "Servis edilmedi" makes it ready again. */
  readonly isBrought: boolean;
  readonly status: PrepStatus;
};

/** What is taken off an order as a whole: a share (`Pct2`) or an amount (kuruş). */
type OrderOff = { readonly rate: number } | { readonly amount: number };

type OrderTotals = {
  readonly gross: number;
  /** What is taken off its lines, one by one. */
  readonly discount: number;
  /** What the discount on the whole order comes to. */
  readonly offAmount: number;
  readonly comp: number;
  readonly total: number;
};

type OrderView = OrderTotals & {
  /** The discount on the whole order; null for none. */
  readonly off: OrderOff | null;
  readonly id: string;
  readonly no: number;
  readonly name: string;
  readonly kind: OrderKind;
  readonly status: OrderStatus;
  readonly date: string;
  readonly tables: readonly { readonly id: string; readonly name: string }[];
  readonly guests: number | null;
  readonly waiterId: string | null;
  readonly waiterName: string | null;
  readonly contactId: string | null;
  readonly contactName: string | null;
  readonly channel: string;
  readonly externalRef: string;
  readonly note: string;
  readonly openedAt: string;
  readonly closedAt: string | null;
  /** The order it gives back a part of. */
  readonly refundOf: string | null;
  /** What was taken for it, the tips left out. */
  readonly paid: number;
  /** What is still to be paid. */
  readonly due: number;
  readonly tips: number;
  readonly lines: readonly OrderLine[];
  readonly hasDrafts: boolean;
  readonly heldCourses: readonly number[];
};

/** What a change of an order answers: the order as it is now, and the slips it wrote. */
type OrderAnswer = {
  readonly order: OrderView;
  readonly tickets: readonly string[];
};

/** What a customer ordered last. */
type LastOrder = {
  readonly id: string;
  readonly date: string;
  /** "2 x Pide", a dish each. */
  readonly dishes: readonly string[];
};
/** An order the last one was added to, and what of it is not sold any more. */
type RepeatAnswer = OrderAnswer & { readonly skipped: readonly string[] };

/** A payment of an order as the screens show it. */
type PaymentView = {
  readonly id: string;
  readonly tenderId: string;
  readonly tender: string;
  readonly kind: TenderKind;
  readonly amount: number;
  readonly tip: number;
  /** The cash handed over; 0 for every other way. */
  readonly given: number;
  readonly share: string;
  readonly at: string;
  /** Whose debt it is, of what was left on account. */
  readonly customer: string | null;
  /** The row that takes another one back. */
  readonly isReversal: boolean;
  readonly isReversed: boolean;
};

/** A way to pay as the payment's window offers it. */
type TenderChoice = {
  readonly id: string;
  readonly name: string;
  readonly kind: TenderKind;
  readonly opensDrawer: boolean;
};

/** The till now. */
type CashState = {
  /** The business day, and when it was opened; null before its first sale. */
  readonly date: string;
  readonly openedAt: string | null;
  readonly cash: number;
  /** What the guests left for the staff and was not given to them yet. */
  readonly tips: number;
  /** What the day's orders were paid with, what was given back taken off. */
  readonly byTender: readonly {
    readonly name: string;
    readonly amount: number;
  }[];
};

/** Money that went into or out of an account. */
type CashMovement = {
  readonly id: string;
  readonly number: string | null;
  readonly kindLabel: string;
  readonly amount: number;
  readonly date: string;
  readonly at: string;
  readonly accountName: string;
  readonly detail: string;
  readonly canReverse: boolean;
  readonly isCollection: boolean;
  readonly isTakenBack: boolean;
};

/** The tips: what waits, who may get a part, and what was given out on the open day. */
type TipState = {
  readonly waiting: number;
  readonly staff: readonly { readonly id: string; readonly name: string }[];
  readonly shares: readonly {
    readonly id: string;
    readonly name: string;
    readonly amount: number;
    readonly minutes: number | null;
    readonly at: string;
    readonly isReversed: boolean;
  }[];
};

/** An order's own page: its lines, its money and its papers. */
type OrderDetail = {
  readonly order: OrderView;
  readonly payments: readonly PaymentView[];
  /** Its day is open: a payment may still be put right. */
  readonly isOfToday: boolean;
  /** What is still owed of what was left on account. */
  readonly owed: number;
  /** A cancellation or a refund of the open day: it may still be taken back. */
  readonly canTakeBack: boolean;
  /** What was sent took materials: cancelling it asks whether it was made. */
  readonly hasTaken: boolean;
  /** How much of each line may be given back. */
  readonly returnable: Readonly<Record<string, number>>;
  readonly refunds: readonly {
    readonly id: string;
    readonly name: string;
    readonly date: string;
    readonly total: number;
  }[];
  readonly original: {
    readonly id: string;
    readonly name: string;
    readonly date: string;
    /** What is given back stands on its invoice: it needs one of its own. */
    readonly hasInvoice: boolean;
  } | null;
  readonly invoice: {
    readonly id: string;
    readonly number: string | null;
    readonly isDraft: boolean;
  } | null;
};

/** A product or a menu that was deleted. */
type RemovedProduct = {
  readonly id: string;
  readonly version: number;
  readonly name: string;
  readonly groupName: string | null;
  readonly isMenu: boolean;
  readonly removedAt: string;
};

/** A row of the orders' list. */
type OrderRowView = {
  readonly id: string;
  readonly no: number;
  readonly name: string;
  readonly kind: OrderKind;
  readonly status: OrderStatus;
  readonly date: string;
  readonly openedAt: string;
  readonly closedAt: string | null;
  readonly contactName: string | null;
  readonly waiterName: string | null;
  /** What was ordered, in one line. */
  readonly work: string;
  readonly total: number;
  /** What is taken off the whole of it. */
  readonly off: OrderOff | null;
  readonly guests: number | null;
  readonly note: string;
  /** The ways it was paid. */
  readonly tenders: string;
  /** What was received of it: what is left on account is not. */
  readonly received: number;
  /** What is still owed of what was left on account. */
  readonly owed: number;
  readonly isRefund: boolean;
  /** What is still to be received of it: of an open order, or left on account. */
  readonly left: number;
};

/** What one place still makes of one order. */
type BoardCard = {
  readonly orderId: string;
  readonly name: string;
  readonly kind: OrderKind;
  readonly stationId: string;
  readonly station: string;
  /** When the oldest of its dishes was sent. */
  readonly sentAt: string;
  /** Since then. */
  readonly minutes: number;
  readonly targetMin: number | null;
  readonly lines: readonly {
    readonly id: string;
    readonly name: string;
    readonly portion: string;
    readonly qty: number;
    readonly options: readonly ChosenOption[];
    readonly note: string;
    readonly status: PrepStatus;
  }[];
};
/** A slip no printer took. */
type UnprintedSlip = {
  readonly ticket: string;
  readonly station: string;
  readonly name: string;
  readonly at: string;
  readonly error: string;
};

/** A table where it stands on its hall's plan, with what goes on at it. */
type PlanTable = {
  readonly id: string;
  readonly version: number;
  readonly hallId: string;
  readonly name: string;
  readonly capacity: number;
  readonly shape: TableShape;
  readonly x: number;
  readonly y: number;
  /** The order open on it; null on an empty one. */
  readonly order: {
    readonly id: string;
    readonly no: number;
    readonly status: OrderStatus;
    readonly guests: number | null;
    readonly openedAt: string;
    /** Since then. */
    readonly minutes: number;
    readonly total: number;
    /** Something of it waits to be taken to the table. */
    readonly hasReady: boolean;
    readonly isLong: boolean;
  } | null;
  /** Whom it is kept for, once their hour is near; null when it is not. */
  readonly reserved: {
    readonly id: string;
    /** `20:00`. */
    readonly at: string;
    readonly name: string;
    readonly guests: number;
  } | null;
};

type RetiredPlace = { readonly id: string; readonly name: string };

/** The halls in use and their tables in use. */
type FloorPlan = {
  /** The widest a hall is, in squares. */
  readonly columns: number;
  readonly halls: readonly {
    readonly id: string;
    readonly version: number;
    readonly name: string;
  }[];
  readonly tables: readonly PlanTable[];
  /** Out of use: off the plan, their names still in the old orders. */
  readonly retired: {
    readonly halls: readonly RetiredPlace[];
    /** Of the halls in use, by the hall's name and their own. */
    readonly tables: readonly RetiredPlace[];
  };
};

/** What a merge would move to the card that stays, said before it is done. */
type MergePreview = {
  readonly name: string;
  /** Of the card that goes; the merge is refused when it changed meanwhile. */
  readonly version: number;
  /** What is moved, by its kind; a kind with none is left out. */
  readonly moves: readonly { readonly label: string; readonly count: number }[];
  /** What the card that goes owes, in kuruş; below zero the place owes it. */
  readonly balance: number;
  /** The same of the card that stays, once they are one. */
  readonly after: number;
};

export type {
  MergePreview,
  BoardCard,
  CashMovement,
  CashState,
  FloorPlan,
  GridProduct,
  LastOrder,
  MenuPart,
  Option,
  OptionGroup,
  OrderAnswer,
  OrderDetail,
  OrderLine,
  OrderOff,
  OrderRowView,
  RemovedProduct,
  OrderTotals,
  OrderView,
  PaymentView,
  PlanTable,
  RetiredPlace,
  Portion,
  RepeatAnswer,
  SaleCard,
  SalesGrid,
  TenderChoice,
  TipState,
  UnprintedSlip,
};
