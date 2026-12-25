import { reportColumn } from "@handijitcom/report";
import type {
  FilterValues,
  ReportColumn,
  ReportFilter,
  ReportSource,
} from "@handijitcom/report";

type Term = (key: string) => string;

/** What a report asks the data process: figures no single query gives. */
type ReportPorts = {
  readonly term: Term;
  /** The day on the wall, `2026-12-22`. */
  readonly today: () => string;
  /** Every dish's portions with what each costs. */
  readonly dishCosts: () => readonly object[];
  /** What the materials' recipes say was used, and what is really gone. */
  readonly variance: (from: string, to: string) => readonly object[];
};

const TRY = { currency: "TRY" } as const;
const money = (
  key: string,
  label: string,
  options: Partial<ReportColumn> = {}
): ReportColumn => reportColumn.money(key, label, { ...TRY, ...options });
const quantity = (
  key: string,
  label: string,
  options: Partial<ReportColumn> = {}
): ReportColumn => ({
  key,
  label,
  kind: "quantity",
  sort: true,
  ...options,
});
/** Of a material, in its own unit: figures of two materials do not add up. */
const inUnit = (key: string, label: string): ReportColumn =>
  quantity(key, label, { unit: { field: "unit" } });

/** The day's number of an order: numbers of two orders come to nothing. */
const orderNo = (label: string): ReportColumn => ({
  key: "number",
  label,
  kind: "integer",
});

/** What a line `l` comes to, with its VAT. */
const LINE_TOTAL =
  "CASE l.is_comp WHEN 1 THEN 0 ELSE l.amount - l.discount END";
/** The same without its VAT. */
const LINE_NET = `CAST(ROUND((${LINE_TOTAL}) * 10000.0 / (10000 + l.tax_rate)) AS INTEGER)`;
/**
 * Paid orders `o` of the day `b`; what gives a part back is an order of its own day. The days come
 * first (`CROSS JOIN` keeps the order it is written in): a report reads its period, not every year.
 * `+` keeps the status out of the choice of an index: no program gathers statistics, and without them
 * SQLite may look for a day's orders among all that were ever paid.
 */
const PAID_ORDERS = `restaurant_business_day b CROSS JOIN restaurant_order o ON o.business_day_id = b.id
  AND +o.status = 'paid' AND o.deleted_at IS NULL`;
const LIVE_LINES =
  "restaurant_order_line l ON l.order_id = o.id AND l.deleted_at IS NULL";
const IS_SALE = "o.refund_of_id IS NULL";
/** The hour on the wall an instant falls in. */
const hourSql = (at: string): string =>
  `strftime('%H', ${at}, '+3 hours') || ':00'`;
/** Whole minutes from one instant to another. */
const minutesSql = (from: string, to: string): string =>
  `CAST(ROUND((julianday(${to}) - julianday(${from})) * 1440) AS INTEGER)`;

/** One person of the staff; the data process gives the names. */
const staffFilter = (label: string): ReportFilter => ({
  key: "staff",
  label,
  type: "choice",
  column: "staff_id",
});

/** Rows worked out by the data process, as a table of these columns. */
const rowsSource =
  (
    columns: readonly string[],
    rows: (values: FilterValues) => readonly object[]
  ): ReportSource =>
  (values) => ({
    sql: `SELECT ${columns.map((key) => `value ->> '$.${key}' AS "${key}"`).join(", ")} FROM json_each(?)`,
    params: [JSON.stringify(rows(values))],
  });

const BY_DAY = { key: "day", label: "Güne göre", columns: ["day"] } as const;

export type { ReportPorts, Term };
export {
  BY_DAY,
  hourSql,
  inUnit,
  IS_SALE,
  LINE_NET,
  LINE_TOTAL,
  LIVE_LINES,
  minutesSql,
  money,
  orderNo,
  PAID_ORDERS,
  quantity,
  rowsSource,
  staffFilter,
};
