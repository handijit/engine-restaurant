import { searchWords } from "@handijitcom/data";
import type { DataContext, SqlValue } from "@handijitcom/data/sqlite";
import { orderName } from "@handijitcom/engine-restaurant";
import type { OrderRowView } from "@handijitcom/engine-restaurant";

import { offOf } from "./order-view";
import type { OrderRow } from "./order-view";
import { IS_OPEN } from "./schema";
import { createWork } from "./work";

type OrderQuery = {
  readonly search?: string | undefined;
  /** The orders of one date, every end taken of it. */
  readonly day?: string | undefined;
  readonly from?: string | undefined;
  readonly to?: string | undefined;
  /** `open`, `paid`, `refund`, `sold` (paid, and what was given back of it) or `cancelled`. */
  readonly status?: string | undefined;
  readonly contact?: string | undefined;
  readonly offset?: number | undefined;
  readonly limit?: number | undefined;
};
type OrderList = (query: OrderQuery) => {
  readonly rows: readonly OrderRowView[];
  readonly total: number;
};

const STATUS_SQL: Readonly<Record<string, string>> = {
  open: `o.${IS_OPEN}`,
  paid: "o.status = 'paid' AND o.refund_of_id IS NULL",
  refund: "o.refund_of_id IS NOT NULL",
  sold: "o.status = 'paid'",
  cancelled: "o.status = 'cancelled'",
};

/** The tables it stood on until it was closed. */
const TABLES_SQL = `(SELECT group_concat(name, ' + ') FROM (SELECT t.name AS name
  FROM restaurant_order_table s JOIN restaurant_table t ON t.id = s.table_id
  WHERE s.order_id = o.id AND s.deleted_at IS NULL AND s.released_at IS o.closed_at
  ORDER BY s.joined_at, s.id))`;
// Read from the orders, whose own index has them in the list's order: a page of years is its rows only.
const FROM = `FROM restaurant_order o LEFT JOIN restaurant_business_day d ON d.id = o.business_day_id
  LEFT JOIN party_contact c ON c.id = o.contact_id
  LEFT JOIN employee_staff e ON e.id = o.waiter_id LEFT JOIN party_contact w ON w.id = e.contact_id`;

/** What an order comes to: what is given as a treat is nothing. */
const TOTAL_SQL = `COALESCE((SELECT SUM(CASE l.is_comp WHEN 1 THEN 0 ELSE l.amount - l.discount END)
  FROM restaurant_order_line l WHERE l.order_id = o.id AND l.deleted_at IS NULL), 0)`;

type Filter = { readonly filter: string; readonly params: SqlValue[] };
const filterOf = ({
  contact,
  day,
  from,
  search = "",
  status,
  to,
}: OrderQuery): Filter => {
  // An order merged into another one is that one's; one its last dish left was none.
  const where = [
    "o.deleted_at IS NULL",
    "o.status <> 'merged'",
    `(o.status <> 'cancelled' OR EXISTS (SELECT 1 FROM restaurant_order_line l WHERE l.order_id = o.id))`,
  ];
  const params: SqlValue[] = [];
  const add = (sql: string, value: SqlValue | undefined): void => {
    if (value === undefined) return;
    where.push(sql);
    params.push(value);
  };
  add(
    `o.business_day_id IN (SELECT id FROM restaurant_business_day WHERE business_date = ? AND deleted_at IS NULL)`,
    day
  );
  add("d.business_date >= ?", from);
  add("d.business_date <= ?", to);
  add("o.contact_id = ?", contact);
  if (status !== undefined) where.push(STATUS_SQL[status] as string);
  for (const word of searchWords(search)) {
    // Who and which table are looked up once, not again for every order.
    where.push(
      `(CAST(o.no AS TEXT) = ? OR o.contact_id IN (SELECT id FROM party_contact WHERE search LIKE ?)
        OR o.waiter_id IN (SELECT x.id FROM employee_staff x JOIN party_contact y ON y.id = x.contact_id
          WHERE y.search LIKE ?)
        OR o.id IN (SELECT s.order_id FROM restaurant_table t
          CROSS JOIN restaurant_order_table s ON s.table_id = t.id WHERE t.search LIKE ?))`
    );
    params.push(word, ...Array.from({ length: 3 }, () => `%${word}%`));
  }
  return { filter: `WHERE ${where.join(" AND ")}`, params };
};
/** The orders of a query without a word of who or where: only the days need their own table. */
const countFrom = ({ from, to }: OrderQuery): string =>
  `FROM restaurant_order o
    ${from === undefined && to === undefined ? "" : "JOIN restaurant_business_day d ON d.id = o.business_day_id"}`;

/** How many orders a list is of and what they come to: the figure beside it is of the same query. */
type OrderTotals = (query: OrderQuery) => {
  readonly count: number;
  readonly sum: number;
};
const createOrderTotals =
  ({ db }: Pick<DataContext, "db">): OrderTotals =>
  (query) => {
    const { filter, params } = filterOf(query);
    return db
      .prepare(
        `SELECT COUNT(*) AS count, COALESCE(SUM(${TOTAL_SQL}), 0) AS sum ${countFrom(query)} ${filter}`
      )
      .get(...params) as { count: number; sum: number };
  };

/** The orders as Kasa and a customer's page list them, the newest first. */
const createOrderList =
  (
    { db }: Pick<DataContext, "db">,
    /** What is still owed for an order. */
    owedOf: (order: string) => number
  ): OrderList =>
  (query) => {
    const { limit = 100, offset = 0 } = query;
    const { filter, params } = filterOf(query);
    const rows = db
      .prepare(
        `SELECT o.id AS id, o.no AS no, o.kind AS kind, o.status AS status, d.business_date AS date,
            o.opened_at AS openedAt, o.closed_at AS closedAt, o.guests AS guests, o.note AS note,
            o.off_rate AS off_rate, o.off_amount AS off_amount,
            COALESCE((SELECT SUM(y.amount) FROM restaurant_payment y WHERE y.order_id = o.id), 0) AS paid, c.name AS contactName, w.name AS waiterName,
            EXISTS (SELECT 1 FROM restaurant_payment y WHERE y.order_id = o.id AND y.account_id IS NOT NULL) AS isOnAccount,
            o.refund_of_id IS NOT NULL AS isRefund, ${TABLES_SQL} AS tables,
            ${TOTAL_SQL} AS total,
            COALESCE((SELECT group_concat(name, ', ') FROM (SELECT n.name AS name FROM restaurant_payment y
              JOIN restaurant_tender n ON n.id = y.tender_id WHERE y.order_id = o.id
              GROUP BY n.id HAVING SUM(y.amount) <> 0 OR SUM(y.tip) <> 0 ORDER BY n.sort, n.id)), '') AS tenders
          ${FROM} ${filter} ORDER BY o.opened_at DESC, o.no DESC LIMIT ? OFFSET ?`
      )
      .all(...params, limit, offset) as (Omit<
      OrderRowView,
      "isRefund" | "left" | "name" | "off" | "owed" | "received" | "work"
    > &
      Pick<OrderRow, "off_amount" | "off_rate"> & {
        isOnAccount: number;
        isRefund: number;
        paid: number;
        tables: string | null;
      })[];
    const work = createWork({ db }, "order")(rows.map(({ id }) => id));
    return {
      total: (
        db
          .prepare(
            // Who and which day are of the rows shown: the count reads the orders' index alone.
            `SELECT COUNT(*) AS total ${countFrom(query)} ${filter}`
          )
          .get(...params) as {
          total: number;
        }
      ).total,
      rows: rows.map(
        ({
          isOnAccount,
          isRefund,
          off_amount,
          off_rate,
          paid,
          tables,
          ...row
        }) => {
          const owed = isOnAccount === 1 && isRefund === 0 ? owedOf(row.id) : 0;
          return {
            ...row,
            work: work(row.id),
            off: offOf({ off_amount, off_rate }),
            owed,
            received: paid - owed,
            left: row.closedAt === null ? row.total - paid : owed,
            isRefund: isRefund === 1,
            name:
              isRefund === 1
                ? `İade ${String(row.no)}`
                : (tables ?? orderName({ no: row.no, tables: [] })),
          };
        }
      ),
    };
  };

export type { OrderList, OrderQuery, OrderTotals };
export { createOrderList, createOrderTotals };
