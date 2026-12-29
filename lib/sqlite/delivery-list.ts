import { searchWords } from "@handijitcom/data";
import type { DataContext, SqlValue } from "@handijitcom/data/sqlite";
import { omit } from "@handijitcom/engine-restaurant";
import type { DeliveryView } from "@handijitcom/engine-restaurant";

import { createWork } from "./work";

/** The tabs of Paket servis. */
const DELIVERY_TABS = [
  "new",
  "preparing",
  "on_the_way",
  "delivered",
  "all",
] as const;
type DeliveryTab = (typeof DELIVERY_TABS)[number];

type DeliveryQuery = {
  readonly tab?: DeliveryTab | undefined;
  readonly order?: string | undefined;
  readonly search?: string | undefined;
  readonly offset?: number | undefined;
  readonly limit?: number | undefined;
};
type DeliveryList = {
  readonly list: (query: DeliveryQuery) => {
    readonly rows: readonly DeliveryView[];
    readonly total: number;
  };
  readonly counts: () => Readonly<Record<string, number>>;
};

/** The dishes of an order that are made somewhere and were not taken back whole. */
const dishes = (where: string): string =>
  `EXISTS (SELECT 1 FROM restaurant_order_line l WHERE l.order_id = o.id AND l.deleted_at IS NULL
    AND l.product_id IS NOT NULL AND l.void_of_id IS NULL AND ${where}
    AND l.qty + COALESCE((SELECT SUM(v.qty) FROM restaurant_order_line v
      WHERE v.void_of_id = l.id AND v.deleted_at IS NULL), 0) > 0)`;

/** Called off: cancelled, or given back whole before it arrived. */
const OFF_SQL = `(o.status = 'cancelled' OR (d.status <> 'delivered'
  AND EXISTS (SELECT 1 FROM restaurant_order b WHERE b.refund_of_id = o.id)
  AND (SELECT COALESCE(SUM(CASE l.is_comp WHEN 1 THEN 0 ELSE l.amount - l.discount END), 0)
    FROM restaurant_order_line l JOIN restaurant_order b ON b.id = l.order_id
    WHERE (b.id = o.id OR b.refund_of_id = o.id) AND l.deleted_at IS NULL) = 0))`;
/** Where it stands: what is written of it, and before it leaves what the kitchen says. */
const STATUS_SQL = `CASE WHEN ${OFF_SQL} THEN 'cancelled'
  WHEN d.status <> 'waiting' THEN d.status
  WHEN NOT ${dishes("l.prep_status <> 'draft'")} THEN 'new'
  WHEN ${dishes("l.prep_status IN ('draft', 'sent')")} THEN 'preparing' ELSE 'ready' END`;
/**
 * What is going on, and what arrived on the open day; the rest is under "Tümü". `step` is what is
 * written of it, and has an index: the few that are going on are found without reading every order
 * there ever was.
 */
const TAB_SQL: Readonly<Record<DeliveryTab, string>> = {
  new: "step = 'waiting' AND status = 'new'",
  preparing: "step = 'waiting' AND status IN ('preparing', 'ready')",
  on_the_way:
    "step IN ('on_the_way', 'returned') AND status IN ('on_the_way', 'returned')",
  delivered:
    "step = 'delivered' AND status = 'delivered' AND day IN (SELECT id FROM restaurant_business_day WHERE status = 'open')",
  all: "1 = 1",
};
const ROWS = `(SELECT d.id AS id, o.id AS orderId, o.no AS no, o.kind = 'pickup' AS isPickup,
    d.status AS step, ${STATUS_SQL} AS status, d.business_day_id AS day,
    c.id AS contactId, c.name AS contact, NULLIF(c.phone_e164, '') AS phone,
    c.search || ' ' || CAST(o.no AS TEXT) || ' ' || lower(o.external_ref) AS search,
    d.address_id AS addressId, d.address AS address, d.address_note AS addressNote,
    z.id AS zoneId, z.name AS zone, COALESCE(z.min_order, 0) AS minOrder,
    o.channel AS channel, o.external_ref AS externalRef, o.note AS note,
    d.courier_id AS courierId, e.name AS courier, o.opened_at AS openedAt, d.due_at AS dueAt,
    d.out_at AS outAt, d.delivered_at AS deliveredAt,
    COALESCE((SELECT SUM(CASE l.is_comp WHEN 1 THEN 0 ELSE l.amount - l.discount END)
      FROM restaurant_order_line l WHERE l.order_id = o.id AND l.deleted_at IS NULL), 0) AS total,
    COALESCE((SELECT SUM(y.amount) FROM restaurant_payment y WHERE y.order_id = o.id), 0) AS paid,
    ${dishes("l.prep_status = 'draft'")} AS hasUnsent
  FROM restaurant_delivery d JOIN restaurant_order o ON o.id = d.order_id
  JOIN party_contact c ON c.id = o.contact_id
  LEFT JOIN restaurant_delivery_zone z ON z.id = d.zone_id
  LEFT JOIN employee_staff e ON e.id = d.courier_id
  WHERE d.deleted_at IS NULL AND o.deleted_at IS NULL)`;

type Raw = Omit<
  DeliveryView,
  "due" | "hasUnsent" | "isLate" | "isPickup" | "work"
> & {
  readonly day: string;
  readonly search: string;
  readonly step: string;
  readonly paid: number;
  readonly isPickup: number;
  readonly hasUnsent: number;
};

/** The orders that leave the place, the ones that wait the longest first. */
const createDeliveryList = (
  { db }: Pick<DataContext, "db">,
  now: () => string
): DeliveryList => {
  const viewOf = (row: Raw, work: string): DeliveryView => ({
    ...omit(row, "day", "paid", "search", "step"),
    work,
    isPickup: row.isPickup === 1,
    hasUnsent: row.hasUnsent === 1,
    due: row.total - row.paid,
    isLate:
      row.dueAt !== null &&
      row.dueAt < now() &&
      row.status !== "delivered" &&
      row.status !== "cancelled",
  });
  return {
    list: ({ limit = 100, offset = 0, order, search = "", tab = "all" }) => {
      const where = [TAB_SQL[tab]];
      const params: SqlValue[] = [];
      if (order !== undefined) {
        where.push("orderId = ?");
        params.push(order);
      }
      for (const word of searchWords(search)) {
        where.push("search LIKE ?");
        params.push(`%${word}%`);
      }
      const filter = `FROM ${ROWS} WHERE ${where.join(" AND ")}`;
      const isDone = tab === "all" || tab === "delivered";
      const rows = db
        .prepare(
          `SELECT * ${filter} ORDER BY openedAt ${isDone ? "DESC" : "ASC"}, no ${isDone ? "DESC" : "ASC"}
            LIMIT ? OFFSET ?`
        )
        .all(...params, limit, offset) as Raw[];
      const work = createWork(
        { db },
        "order"
      )(rows.map(({ orderId }) => orderId));
      return {
        total: (
          db.prepare(`SELECT COUNT(*) AS total ${filter}`).get(...params) as {
            total: number;
          }
        ).total,
        rows: rows.map((row) => viewOf(row, work(row.orderId))),
      };
    },
    counts: () =>
      db
        .prepare(
          `SELECT ${DELIVERY_TABS.filter((tab) => tab !== "all")
            .map(
              (tab) =>
                `(SELECT COUNT(*) FROM ${ROWS} WHERE ${TAB_SQL[tab]}) AS ${tab}`
            )
            .join(", ")}`
        )
        .get() as Record<string, number>,
  };
};

export type { DeliveryList, DeliveryTab };
export { createDeliveryList, DELIVERY_TABS, OFF_SQL };
