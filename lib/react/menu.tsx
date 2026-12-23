import type { MenuItemId } from "@handijitcom/engine-restaurant";
import type { ReactNode } from "react";
import {
  BarChart,
  BoxSeam,
  Basket,
  Bicycle,
  CalendarCheck,
  CashStack,
  Gear,
  Grid3x3Gap,
  House,
  JournalText,
  People,
  PersonLinesFill,
  Tags,
} from "react-bootstrap-icons";

import type { Route } from "./routes";

type MenuItem = {
  readonly label: string;
  readonly route: Route;
  /** The other screens the item is current on (a record's page under its list). */
  readonly matches?: readonly Route["view"][];
  readonly icon: ReactNode;
};

/** Every item of the sidebar; the program's menu names those it has, in its order. */
const MENU: Readonly<Record<MenuItemId, MenuItem>> = {
  today: { label: "Bugün", route: { view: "today" }, icon: <House /> },
  tables: {
    label: "Masalar",
    route: { view: "tables" },
    matches: ["table"],
    icon: <Grid3x3Gap />,
  },
  sale: {
    label: "Satış",
    route: { view: "sale" },
    matches: ["kitchen"],
    icon: <Basket />,
  },
  delivery: {
    label: "Paket servis",
    route: { view: "delivery" },
    matches: ["delivery-new", "packet"],
    icon: <Bicycle />,
  },
  reservations: {
    label: "Rezervasyonlar",
    route: { view: "reservations" },
    icon: <CalendarCheck />,
  },
  menu: {
    label: "Menü",
    route: { view: "menu" },
    matches: ["product"],
    icon: <JournalText />,
  },
  stock: {
    label: "Stok",
    route: { view: "stock" },
    matches: [
      "material",
      "purchase-order",
      "purchase-order-edit",
      "receive",
      "goods",
      "count",
    ],
    icon: <BoxSeam />,
  },
  campaigns: {
    label: "Kampanyalar",
    route: { view: "campaigns" },
    matches: ["campaign"],
    icon: <Tags />,
  },
  people: {
    label: "Müşteriler",
    route: { view: "people" },
    matches: ["person"],
    icon: <PersonLinesFill />,
  },
  cash: {
    label: "Kasa",
    route: { view: "cash" },
    matches: ["order", "invoice", "day-end"],
    icon: <CashStack />,
  },
  staff: { label: "Personel", route: { view: "staff" }, icon: <People /> },
  reports: {
    label: "Raporlar",
    route: { view: "reports" },
    matches: ["report"],
    icon: <BarChart />,
  },
};

const SETTINGS_ITEM = {
  id: "settings",
  route: { view: "settings" } as Route,
  matches: ["import"] as const,
  icon: <Gear />,
};

export { MENU, SETTINGS_ITEM };
