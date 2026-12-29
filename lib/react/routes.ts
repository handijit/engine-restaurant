import type { Period } from "@handijitcom/app-kit";
import type { SettingsSectionId } from "@handijitcom/app-kit/react";

type StaffTab = "active" | "left" | "all";
type CashTab =
  "orders" | "movements" | "claims" | "invoices" | "tips" | "day-end" | "rules";
/** The state the orders of Kasa are shown in. */
type OrderState = "all" | "open" | "paid" | "sold" | "refund" | "cancelled";
type PeopleTab = "customers" | "debtors" | "suppliers" | "fields";
type PersonTab = "summary" | "account" | "addresses" | "orders" | "stamps";
type DeliveryTab =
  | "new"
  | "preparing"
  | "on_the_way"
  | "delivered"
  | "all"
  | "couriers"
  | "zones"
  | "rules";
type ReservationTab = "day" | "list" | "rules";
type MenuTab =
  | "products"
  | "menus"
  | "recipes"
  | "options"
  | "groups"
  | "stations"
  | "notes"
  | "rules";
type StockTab = "materials" | "buy" | "orders" | "goods" | "counts" | "places";
type CampaignTab = "campaigns" | "stamps" | "holders";

/** Every screen of the program: one route per screen, a record's page carries its id. */
type Route =
  /** The page the kind of business opens on (`forKind().start`), before any is chosen. */
  | { readonly view: "start" }
  | { readonly view: "today" }
  /** `tab`: a hall's id, `layout` or `rules`. */
  | { readonly view: "tables"; readonly tab?: string }
  /** The order of a table, or the empty table one is about to open on. */
  | { readonly view: "table"; readonly id: string }
  /** `order`: one of the open orders that stand on no table. */
  | { readonly view: "sale"; readonly order?: string }
  | { readonly view: "delivery"; readonly tab?: DeliveryTab }
  /**
   * An order by phone: whom it goes to beside the products, the first dish opens it. Another `round`
   * is another call: the order of the last one stays in its list, not in the way. `contact`: the
   * customer it was begun from.
   */
  | {
      readonly view: "delivery-new";
      readonly round?: number;
      readonly contact?: string;
    }
  /** An order that leaves the place, by the order's id. */
  | { readonly view: "packet"; readonly id: string }
  /** `day`: the day its first tab shows. */
  | {
      readonly view: "reservations";
      readonly tab?: ReservationTab;
      readonly day?: string;
    }
  | { readonly view: "kitchen"; readonly station?: string }
  | { readonly view: "menu"; readonly tab?: MenuTab }
  | {
      readonly view: "product";
      readonly id: string;
      /** The card is a menu's (`catalog.menu`). */
      readonly isMenu?: boolean;
      readonly tab?: "recipe" | "summary";
    }
  | { readonly view: "stock"; readonly tab?: StockTab }
  | { readonly view: "material"; readonly id: string }
  /** An order to a supplier, being written; `id`: a draft of one. */
  | { readonly view: "purchase-order-edit"; readonly id?: string }
  | { readonly view: "purchase-order"; readonly id: string }
  /** What came from a supplier, being written; `order`: the order it comes of. */
  | { readonly view: "receive"; readonly order?: string }
  /** What came or was sent back, as it was written. */
  | { readonly view: "goods"; readonly id: string }
  | { readonly view: "count"; readonly id: string }
  | { readonly view: "campaigns"; readonly tab?: CampaignTab }
  | { readonly view: "campaign"; readonly id: string }
  | { readonly view: "people"; readonly tab?: PeopleTab }
  | { readonly view: "person"; readonly id: string; readonly tab?: PersonTab }
  | {
      readonly view: "cash";
      readonly tab?: CashTab;
      /** The orders' state the list shows, and their days; `today`: the business day it is. */
      readonly status?: OrderState | undefined;
      readonly days?: "today" | Period | undefined;
    }
  /** The open day being counted and closed. */
  | { readonly view: "day-end" }
  /** An order as a paper: its lines, payments and what was given back of it. */
  | { readonly view: "order"; readonly id: string }
  | { readonly view: "invoice"; readonly id: string }
  | { readonly view: "staff"; readonly tab?: StaffTab }
  | { readonly view: "reports" }
  | { readonly view: "report"; readonly id: string }
  | { readonly view: "import" }
  | { readonly view: "settings"; readonly section?: SettingsSectionId };

export type {
  CampaignTab,
  CashTab,
  DeliveryTab,
  MenuTab,
  OrderState,
  PeopleTab,
  PersonTab,
  ReservationTab,
  Route,
  StaffTab,
  StockTab,
};
