import type { SettingsSectionId } from "@handijitcom/app-kit/react";

type StaffTab = "active" | "left" | "all";
type CashTab = "reasons";

/** Every screen of the program: one route per screen, a record's page carries its id. */
type Route =
  | { readonly view: "today" }
  | { readonly view: "cash"; readonly tab?: CashTab }
  | { readonly view: "staff"; readonly tab?: StaffTab }
  | { readonly view: "reports" }
  | { readonly view: "report"; readonly id: string }
  | { readonly view: "import" }
  | { readonly view: "settings"; readonly section?: SettingsSectionId };

export type { CashTab, Route, StaffTab };
