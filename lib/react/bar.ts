import type { ProgramBar } from "@handijitcom/app-kit/program-react";
import type { CashState, MenuItemId } from "@handijitcom/engine-restaurant";

import type { Route } from "./routes";

type Item = ProgramBar<Route>["items"][number] & {
  /** The menu item a program must have for it. */
  readonly of: MenuItemId;
};

/** The figures at the foot of every screen, each of the list it opens. */
const ITEMS: readonly Item[] = [
  {
    id: "tables",
    of: "tables",
    label: "Dolu masa",
    kind: "count",
    open: { view: "tables" },
  },
  {
    id: "open",
    of: "cash",
    label: "Açık",
    kind: "money",
    open: { view: "cash", status: "open" },
  },
  {
    id: "sales",
    of: "cash",
    label: "Bugünkü satış",
    kind: "money",
    open: { view: "cash", status: "sold", days: "today" },
  },
  {
    id: "cash",
    of: "cash",
    label: "Kasa",
    kind: "money",
    open: { view: "cash", tab: "movements" },
  },
  {
    id: "debts",
    of: "people",
    label: "Veresiye",
    kind: "money",
    open: { view: "people", tab: "debtors" },
  },
];

/** The bar of a program with that menu; every figure is read by the question of its own list. */
const barOf = (
  menu: readonly MenuItemId[],
  term: (key: string) => string
): ProgramBar<Route> => {
  return {
    items: ITEMS.filter(({ of }) => menu.includes(of)).map((item) =>
      item.id === "open"
        ? {
            ...item,
            label: `Açık ${term("order").toLocaleLowerCase("tr-TR")} tutarı`,
          }
        : item
    ),
    read: async (run) => {
      const [plan, open, sales, till, debts] = await Promise.all([
        run<{ tables: readonly { order: unknown }[] }>("floor.plan"),
        run<{ sum: number }>("orders.totals", { status: "open" }),
        run<{ sum: number }>("orders.totals", { status: "sold", today: true }),
        run<CashState>("treasury.state"),
        run<{ amount: number }>("party.debtors.total"),
      ]);
      return {
        tables: plan.tables.filter(({ order }) => order !== null).length,
        open: open.sum,
        sales: sales.sum,
        cash: till.cash,
        debts: debts.amount,
      };
    },
  };
};

/**
 * One tab a screen or a record: the page the program opens on is the menu's own. The frame takes the
 * rule once, before the file says which kind of business it is; `opensOn` tells it the page then.
 */
const createTabRule = (
  first: MenuItemId
): {
  readonly opensOn: (page: MenuItemId) => void;
  readonly tabs: { readonly identity: (route: Route) => string };
} => {
  let start = first;
  return {
    opensOn: (page: MenuItemId): void => {
      start = page;
    },
    tabs: {
      identity: (route: Route): string => {
        if (route.view === "start") return start;
        const id = "id" in route ? route.id : undefined;
        return id === undefined ? route.view : `${route.view}:${id}`;
      },
    },
  };
};

export { barOf, createTabRule };
