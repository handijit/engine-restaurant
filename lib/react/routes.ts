import type { SettingsSectionId } from "@handijitcom/app-kit/react";

type StaffTab = "active" | "left" | "all";
type CashTab = "reasons";
type MenuTab =
  "products" | "menus" | "options" | "groups" | "stations" | "notes" | "rules";

/** Every screen of the program: one route per screen, a record's page carries its id. */
type Route =
  /** The page the kind of business opens on (`forKind().start`), before any is chosen. */
  | { readonly view: "start" }
  | { readonly view: "today" }
  /** `tab`: a hall's id, or `layout`. */
  | { readonly view: "tables"; readonly tab?: string }
  | { readonly view: "menu"; readonly tab?: MenuTab }
  | {
      readonly view: "product";
      readonly id: string;
      /** The card is a menu's (`catalog.menu`). */
      readonly isMenu?: boolean;
    }
  | { readonly view: "cash"; readonly tab?: CashTab }
  | { readonly view: "staff"; readonly tab?: StaffTab }
  | { readonly view: "reports" }
  | { readonly view: "report"; readonly id: string }
  | { readonly view: "import" }
  | { readonly view: "settings"; readonly section?: SettingsSectionId };

export type { CashTab, MenuTab, Route, StaffTab };
