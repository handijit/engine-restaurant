// What the stock's operations answer the screens with.
import type { PurchaseCorrection, PurchaseTax } from "./purchase";
import type { CountStatus, PurchaseStatus } from "./stock";

type StockMovement = {
  readonly id: string;
  readonly date: string;
  readonly at: string;
  /** What moved it: a dish, a delivery, a count. */
  readonly label: string;
  /** Below zero on what left. */
  readonly qty: number;
  readonly expiresOn: string | null;
  /** The depot it left or came to. */
  readonly place: string;
  readonly note: string;
  /** Written by hand: it is taken back by itself. */
  readonly canReverse: boolean;
  readonly isReversed: boolean;
};

/** A material's own page. */
type MaterialDetail = {
  readonly id: string;
  readonly variantId: string;
  readonly name: string;
  readonly unit: string;
  readonly isMade: boolean;
  readonly expires: boolean;
  readonly stock: number;
  readonly value: number;
  readonly critical: number | null;
  /** What one unit costs now (`Price4`). */
  readonly cost: number;
  readonly packs: readonly { readonly name: string; readonly factor: number }[];
  readonly lots: readonly {
    readonly id: string;
    readonly expiresOn: string | null;
    readonly qty: number;
    readonly isExpired: boolean;
    /** The depot it stands in. */
    readonly place: string;
    readonly placeId: string;
  }[];
  /** The depots and how much stands in each, its own first; one is not told apart. */
  readonly places: readonly {
    readonly id: string;
    readonly name: string;
    readonly qty: number;
  }[];
  /** The dishes and what is made here with it. */
  readonly usedIn: readonly {
    readonly id: string;
    readonly name: string;
    readonly isMaterial: boolean;
  }[];
};

/** A row of the deliveries' list. */
type GoodsRowView = {
  readonly id: string;
  readonly kind: "receipt" | "return";
  readonly supplier: string | null;
  readonly docNo: string;
  readonly date: string;
  readonly total: number;
  /** The materials of it, in one line. */
  readonly work: string;
  readonly isReversed: boolean;
};

/** What came or was sent back, with its lines. */
type GoodsDetail = {
  readonly id: string;
  readonly kind: "receipt" | "return";
  readonly contactId: string | null;
  readonly supplier: string | null;
  readonly docNo: string;
  readonly date: string;
  readonly note: string;
  /** Without VAT. */
  readonly subtotal: number;
  /** The VAT at its end, a rate each. */
  readonly taxes: readonly PurchaseTax[];
  readonly total: number;
  readonly isPaid: boolean;
  readonly reversedAt: string | null;
  readonly reverseReason: string;
  readonly returnOf: string | null;
  /** The order it came of. */
  readonly orderId: string | null;
  readonly orderNo: string | null;
  readonly returns: readonly {
    readonly id: string;
    readonly date: string;
    readonly total: number;
  }[];
  readonly lines: readonly {
    readonly id: string;
    readonly materialId: string;
    readonly name: string;
    readonly unit: string;
    readonly qty: number;
    readonly unitPrice: number;
    readonly vatRate: number;
    /** Without VAT. */
    readonly amount: number;
    readonly expiresOn: string | null;
    /** The depot it was put in. */
    readonly place: string;
    /** How much of it may still be sent back. */
    readonly returnable: number;
  }[];
};

/** A row of the orders to the suppliers. */
type PurchaseOrderRow = {
  readonly id: string;
  /** Null while it is a draft. */
  readonly number: string | null;
  readonly date: string;
  readonly deliveryDate: string | null;
  readonly supplier: string;
  /** The materials of it, in one line. */
  readonly work: string;
  readonly total: number;
  readonly status: PurchaseStatus;
};

/** An order to a supplier, with its lines and what came of it. */
type PurchaseOrderDetail = Omit<PurchaseOrderRow, "work"> & {
  readonly version: number;
  readonly supplierId: string;
  readonly note: string;
  readonly subtotal: number;
  readonly taxes: readonly PurchaseTax[];
  readonly vatCorrections: readonly PurchaseCorrection[];
  readonly cancelReason: string | null;
  readonly lines: readonly {
    readonly id: string;
    readonly materialId: string;
    readonly name: string;
    /** What it is counted in: its pack, or the material's own unit. */
    readonly unit: string;
    readonly pack: string | null;
    readonly qty: number;
    /** What has not come of it. */
    readonly waiting: number;
    readonly unitPrice: number;
    readonly vatRate: number;
    /** Without VAT. */
    readonly amount: number;
  }[];
  readonly goods: readonly {
    readonly id: string;
    readonly date: string;
    readonly docNo: string;
    readonly total: number;
  }[];
};

/** What is to be bought, and from whom it came last. */
type ToBuy = {
  readonly id: string;
  readonly name: string;
  readonly unit: string;
  readonly stock: number;
  readonly critical: number;
  /** What was used in the last seven days. */
  readonly weekly: number;
  /** What is ordered of it and has not come. */
  readonly ordered: number;
  readonly suggested: number;
  readonly supplierId: string | null;
  readonly supplier: string | null;
  readonly amount: number;
};

/** A count and what it found. */
type CountDetail = {
  readonly id: string;
  readonly status: CountStatus;
  /** The depot counted; null where there is only one. */
  readonly place: string | null;
  readonly startedAt: string;
  readonly postedAt: string | null;
  readonly counted: number;
  /** What was missing (below zero) and what was over, in money. */
  readonly short: number;
  readonly over: number;
  readonly lines: readonly {
    readonly id: string;
    readonly name: string;
    readonly unit: string;
    readonly barcode: string | null;
    readonly expected: number;
    /** Null while nobody counted it. */
    readonly counted: number | null;
    readonly difference: number;
    readonly value: number;
  }[];
};
type CountRowView = Omit<CountDetail, "lines">;

/** What a dish is made of, for its own page. */
type RecipeView = {
  readonly id: string;
  readonly version: number;
  readonly portionId: string | null;
  readonly yield: number;
  readonly lines: readonly {
    readonly material: string;
    readonly name: string;
    readonly unit: string;
    readonly qty: number;
    readonly waste: number;
    readonly cost: number;
  }[];
};
type DishRecipe = {
  readonly id: string;
  readonly name: string;
  /** The unit of a material made here; null of a dish. */
  readonly unit: string | null;
  readonly recipes: readonly RecipeView[];
  /** What each portion costs and brings; a material has none. */
  readonly portions: readonly {
    readonly id: string;
    readonly name: string;
    readonly price: number;
    readonly cost: number | null;
    /** The cost's share of the price without VAT (`Pct2`). */
    readonly ratio: number | null;
  }[];
};
/** A row of the recipes' list. */
type RecipeRowView = {
  readonly id: string;
  readonly name: string;
  readonly group: string;
  readonly price: number;
  readonly cost: number | null;
  readonly ratio: number | null;
};
/** What an option adds to a dish or leaves out of it. */
type OptionRecipe = {
  readonly id: string;
  readonly name: string;
  readonly lines: readonly {
    readonly material: string;
    readonly name: string;
    readonly unit: string;
    readonly qty: number;
  }[];
};
/** What should have been used of a material, and what was. */
type VarianceRow = {
  readonly id: string;
  readonly name: string;
  readonly unit: string;
  readonly planned: number;
  readonly waste: number;
  /** What the counts found missing; below zero when there was more. */
  readonly missing: number;
  readonly actual: number;
  readonly value: number;
};

/** A customer's card of one rule. */
type StampCard = {
  readonly rule: string;
  readonly name: string;
  readonly stamps: number;
  readonly needed: number;
  readonly rewardId: string;
  readonly reward: string;
  /** How many gifts may be taken now. */
  readonly rewards: number;
};
type StampHistory = {
  readonly id: string;
  readonly at: string;
  readonly rule: string;
  readonly kind: "earned" | "given_back" | "spent" | "taken_back";
  readonly delta: number;
  readonly orderId: string;
  readonly order: string;
};

/** What a campaign sold. */
type CampaignResult = {
  readonly orders: number;
  readonly qty: number;
  readonly turnover: number;
  readonly discount: number;
};

export type {
  CampaignResult,
  CountDetail,
  CountRowView,
  DishRecipe,
  GoodsDetail,
  GoodsRowView,
  MaterialDetail,
  OptionRecipe,
  PurchaseOrderDetail,
  PurchaseOrderRow,
  RecipeRowView,
  RecipeView,
  StampCard,
  StampHistory,
  StockMovement,
  ToBuy,
  VarianceRow,
};
