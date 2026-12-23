import type { SettingsSectionId } from "@handijitcom/app-kit/react";

type StaffTab = "active" | "left" | "all";
type CashTab =
  "orders" | "movements" | "invoices" | "tips" | "tenders" | "reasons";
type PeopleTab = "customers" | "debtors" | "suppliers";
type PersonTab = "summary" | "account" | "orders";
type MenuTab =
  "products" | "menus" | "options" | "groups" | "stations" | "notes" | "rules";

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
  | { readonly view: "kitchen"; readonly station?: string }
  | { readonly view: "menu"; readonly tab?: MenuTab }
  | {
      readonly view: "product";
      readonly id: string;
      /** The card is a menu's (`catalog.menu`). */
      readonly isMenu?: boolean;
    }
  | { readonly view: "people"; readonly tab?: PeopleTab }
  | { readonly view: "person"; readonly id: string; readonly tab?: PersonTab }
  | { readonly view: "cash"; readonly tab?: CashTab }
  /** An order as a paper: its lines, payments and what was given back of it. */
  | { readonly view: "order"; readonly id: string }
  | { readonly view: "invoice"; readonly id: string }
  | { readonly view: "staff"; readonly tab?: StaffTab }
  | { readonly view: "reports" }
  | { readonly view: "report"; readonly id: string }
  | { readonly view: "import" }
  | { readonly view: "settings"; readonly section?: SettingsSectionId };

export type { CashTab, MenuTab, PeopleTab, PersonTab, Route, StaffTab };
