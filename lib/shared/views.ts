// What the operations answer the screens with.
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
  readonly productId: string;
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
  readonly unitPrice: number;
  readonly listPrice: number;
  /** Before the discount. */
  readonly amount: number;
  readonly discount: number;
  /** What is asked for it; 0 when it is given free. */
  readonly total: number;
  readonly isComp: boolean;
  readonly taxRate: number;
  readonly status: PrepStatus;
};

type OrderTotals = {
  readonly gross: number;
  readonly discount: number;
  readonly comp: number;
  readonly total: number;
};

type OrderView = OrderTotals & {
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
  readonly lines: readonly OrderLine[];
  readonly hasDrafts: boolean;
  readonly heldCourses: readonly number[];
};

/** What a change of an order answers: the order as it is now, and the slips it wrote. */
type OrderAnswer = {
  readonly order: OrderView;
  readonly tickets: readonly string[];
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
};

/** The halls and all their tables. */
type FloorPlan = {
  /** The widest a hall is, in squares. */
  readonly columns: number;
  readonly halls: readonly {
    readonly id: string;
    readonly version: number;
    readonly name: string;
  }[];
  readonly tables: readonly PlanTable[];
};

export type {
  BoardCard,
  FloorPlan,
  GridProduct,
  MenuPart,
  Option,
  OptionGroup,
  OrderAnswer,
  OrderLine,
  OrderTotals,
  OrderView,
  PlanTable,
  Portion,
  SaleCard,
  SalesGrid,
  UnprintedSlip,
};
