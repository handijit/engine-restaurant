import {
  reportGroups,
  restaurantReports,
} from "@handijitcom/engine-restaurant";
import type { TodayView } from "@handijitcom/engine-restaurant";
import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { reportOutput } from "@handijitcom/report/print";
import {
  createReportOperations,
  registerReportFunctions,
} from "@handijitcom/report/sqlite";

import { nothing } from "../input";
import type { RestaurantWorld } from "../world";
import { dishCosts, varianceOf } from "./recipes";

/** `dashboard`: Raporlar, each report as a page, a printout and an Excel file. */
const dashboardModule = (world: RestaurantWorld): OperationTable => {
  const { clock, dayEnd, days, db, operations, outputs, program } = world;
  const { term } = program;
  registerReportFunctions(db.raw);
  const reports = createReportOperations({
    db: db.raw,
    definitions: () =>
      restaurantReports({
        term,
        today: clock.today,
        dishCosts: () => dishCosts(world),
        variance: (from, to) => varianceOf(world, from, to),
      }),
    groups: reportGroups(term),
    isModuleOn: program.isModuleOn,
    today: clock.today,
    now: clock.now,
    choices: {
      staff: () =>
        db.raw
          .prepare(
            "SELECT id AS value, name AS label FROM employee_staff WHERE deleted_at IS NULL ORDER BY name_sort, id"
          )
          .all() as { value: string; label: string }[],
    },
  });
  outputs.register(reportOutput(reports));
  return operationTable(operations, "dashboard", {
    ...reports.operations,
    /** Bugün's own figures; what waits elsewhere its screens say. */
    "dashboard.today": operation({
      input: nothing,
      run: (): TodayView => {
        const { date, open } = days.state();
        // A date closed once and sold on again is one day to whoever asks how it goes.
        const sold = days.on(date).map(dayEnd.sold);
        const sum = (of: "orders" | "sales"): number =>
          sold.reduce((total, each) => total + each[of], 0);
        return {
          date,
          openedAt: open?.openedAt ?? null,
          isOverdue: open?.isOverdue ?? false,
          sales: sum("sales"),
          orders: sum("orders"),
          open: { ...dayEnd.openOrders() },
          packets: dayEnd.packets(),
        };
      },
    }),
  });
};

export { dashboardModule };
