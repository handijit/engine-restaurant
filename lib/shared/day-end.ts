/** What must be done before the day is closed, and where it is done. */
type DayBlocker = {
  readonly action: "couriers" | "deliveries" | "orders";
  readonly text: string;
};

/** What the day sold and what was let go, VAT included, in kuruş. */
type DayFigures = {
  readonly orders: number;
  /** What was sold less what was given back. */
  readonly sales: number;
  readonly discount: number;
  readonly comp: number;
  /** What was taken back after it was sent to the kitchen. */
  readonly voids: number;
  readonly refunds: number;
  readonly tips: number;
  /** How the sales were paid; what was left on account among them. */
  readonly byTender: readonly {
    readonly label: string;
    readonly amount: number;
  }[];
  /** How the tips were paid: only those in cash are in the till. */
  readonly tipsByTender: readonly {
    readonly label: string;
    readonly amount: number;
  }[];
};

/** A closed day of the list. */
type DayEndRow = {
  readonly id: string;
  readonly date: string;
  readonly closedAt: string;
  readonly orders: number;
  readonly sales: number;
  readonly expected: number;
  readonly counted: number;
  /** Counted less expected, a till at a time: below zero it was short. */
  readonly tills: readonly {
    readonly name: string;
    readonly difference: number;
  }[];
  readonly note: string;
  /** The last day closed: its end may be taken back. */
  readonly canReopen: boolean;
};

/** What a card company or a bank has not paid out yet, by the way it was paid. */
type ClaimAccount = {
  readonly account: string;
  readonly name: string;
  readonly balance: number;
  readonly rows: readonly {
    readonly id: string;
    readonly date: string;
    readonly amount: number;
    /** What they keep of it, by the rate of the way to pay. */
    readonly commission: number;
    readonly description: string;
  }[];
};

/** Bugün: how the open day goes, and what waits for somebody. */
type TodayView = {
  readonly date: string;
  /** Null before the day's first sale. */
  readonly openedAt: string | null;
  /** The day was left open: its end was not taken. */
  readonly isOverdue: boolean;
  readonly sales: number;
  readonly orders: number;
  /** The orders still open, those on their way to a customer left out. */
  readonly open: { readonly count: number; readonly amount: number };
  /** The orders that left, or wait to leave, and are not there yet. */
  readonly packets: number;
};

export type { ClaimAccount, DayBlocker, DayEndRow, DayFigures, TodayView };
