import { createStore } from "@handijitcom/data/sqlite";
import type { DataContext } from "@handijitcom/data/sqlite";
import type { CompanyClock } from "@handijitcom/engine-kit/sqlite";
import {
  nextBusinessDate,
  OPEN_DAY_WARNING_HOURS,
} from "@handijitcom/engine-restaurant";
import type { BusinessDayState } from "@handijitcom/engine-restaurant";

import { RESTAURANT_TABLE } from "./schema";

type DayRow = {
  readonly id: string;
  readonly business_date: string;
  readonly opened_at: string;
};

const HOUR_MS = 3_600_000;

/** The business day: one is open at a time, and what is written belongs to it past midnight too. */
type BusinessDays = {
  readonly state: () => BusinessDayState;
  /** The open day, opened by the first write that needs one. */
  readonly need: () => { readonly id: string; readonly date: string };
};

const createBusinessDays = (
  data: DataContext,
  clock: CompanyClock
): BusinessDays => {
  const store = createStore<DayRow & { version: number }>(
    data,
    RESTAURANT_TABLE.business_day
  );
  const open = (): DayRow | undefined =>
    data.db
      .prepare(
        `SELECT id, business_date, opened_at FROM restaurant_business_day
          WHERE status = 'open' AND deleted_at IS NULL`
      )
      .get() as DayRow | undefined;
  const nextDate = (): string =>
    nextBusinessDate(
      clock.today(),
      (
        data.db
          .prepare(
            `SELECT MAX(business_date) AS date FROM restaurant_business_day
              WHERE status = 'closed' AND deleted_at IS NULL`
          )
          .get() as { date: string | null }
      ).date
    );
  return {
    state: () => {
      const day = open();
      if (day === undefined) return { open: null, date: nextDate() };
      const hours =
        (Date.parse(clock.now()) - Date.parse(day.opened_at)) / HOUR_MS;
      return {
        open: {
          id: day.id,
          date: day.business_date,
          openedAt: day.opened_at,
          isOverdue: hours > OPEN_DAY_WARNING_HOURS,
        },
        date: day.business_date,
      };
    },
    need: () => {
      const day = open();
      if (day !== undefined) return { id: day.id, date: day.business_date };
      const date = nextDate();
      const { id } = store.insert({
        business_date: date,
        status: "open",
        opened_at: clock.now(),
      });
      return { id, date };
    },
  };
};

export type { BusinessDays };
export { createBusinessDays };
