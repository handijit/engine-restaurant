import type { DataContext } from "@handijitcom/data/sqlite";
import { orderName } from "@handijitcom/engine-restaurant";
import type {
  ChosenOption,
  OrderKind,
  OrderLine,
  OrderOff,
  OrderStatus,
  OrderView,
  PrepStatus,
} from "@handijitcom/engine-restaurant";

type OrderRow = {
  readonly id: string;
  readonly version: number;
  readonly business_day_id: string;
  readonly no: number;
  readonly kind: OrderKind;
  readonly status: OrderStatus;
  readonly guests: number | null;
  readonly waiter_id: string | null;
  readonly contact_id: string | null;
  readonly named_by_invoice_id: string | null;
  readonly channel: string;
  readonly external_ref: string;
  readonly note: string;
  readonly opened_at: string;
  readonly closed_at: string | null;
  readonly merged_into_id: string | null;
  readonly refund_of_id: string | null;
  readonly off_rate: number | null;
  readonly off_amount: number | null;
};
type LineRow = {
  readonly id: string;
  readonly version: number;
  readonly order_id: string;
  readonly sort: number;
  readonly product_id: string | null;
  readonly portion_id: string | null;
  readonly name: string;
  readonly portion: string;
  readonly kitchen_name: string;
  readonly station_id: string | null;
  readonly tax_rate: number;
  readonly is_alcohol: boolean;
  readonly options_json: readonly ChosenOption[];
  readonly menu_line_id: string | null;
  readonly part: string;
  readonly qty: number;
  readonly base_price: number;
  readonly list_price: number;
  readonly unit_price: number;
  readonly amount: number;
  readonly discount: number;
  readonly campaign_id: string | null;
  readonly campaign: string;
  readonly campaign_amount: number;
  /** Its part of what is taken off the whole order; `discount` has it in it. */
  readonly order_off: number;
  readonly is_comp: boolean;
  readonly note: string;
  readonly course: number;
  readonly held: boolean;
  readonly ordered_at: string;
  readonly prep_status: PrepStatus;
  readonly sent_at: string | null;
  readonly target_min: number | null;
  readonly ready_at: string | null;
  readonly served_at: string | null;
  readonly void_of_id: string | null;
  readonly reason_id: string | null;
};

/** The discount on the whole order, as it was given. */
const offOf = ({
  off_amount,
  off_rate,
}: Pick<OrderRow, "off_amount" | "off_rate">): OrderOff | null => {
  if (off_rate !== null) return { rate: off_rate };
  return off_amount === null ? null : { amount: off_amount };
};

/** Reads an order's row and its lines as the screens show them. */
const createOrderView = ({
  db,
}: Pick<DataContext, "db">): ((
  order: OrderRow,
  rows: readonly LineRow[]
) => OrderView) => {
  /** What the payments that stand were for, of a bill divided by its dishes. */
  const itemsOf = db.prepare(
    `SELECT y.items_json AS items FROM restaurant_payment y
      WHERE y.order_id = ? AND y.items_json <> '{}'
        AND NOT EXISTS (SELECT 1 FROM restaurant_payment r WHERE r.reverses_id = y.id)`
  );
  const tablesOf = (order: string): OrderView["tables"] =>
    db
      .prepare(
        `SELECT t.id AS id, t.name AS name FROM restaurant_order_table s
          JOIN restaurant_table t ON t.id = s.table_id
          JOIN restaurant_order o ON o.id = s.order_id
          WHERE s.order_id = ? AND s.deleted_at IS NULL
            AND s.released_at IS o.closed_at
          ORDER BY s.joined_at, s.id`
      )
      .all(order) as { id: string; name: string }[];
  return (order, rows) => {
    const { id } = order;
    const { contactName, date, paid, tips, waiterName } = db
      .prepare(
        `SELECT d.business_date AS date, c.name AS contactName, p.name AS waiterName,
          COALESCE((SELECT SUM(y.amount) FROM restaurant_payment y WHERE y.order_id = o.id), 0) AS paid,
          COALESCE((SELECT SUM(y.tip) FROM restaurant_payment y WHERE y.order_id = o.id), 0) AS tips
          FROM restaurant_order o JOIN restaurant_business_day d ON d.id = o.business_day_id
          LEFT JOIN party_contact c ON c.id = o.contact_id
          LEFT JOIN employee_staff e ON e.id = o.waiter_id
          LEFT JOIN party_contact p ON p.id = e.contact_id WHERE o.id = ?`
      )
      .get(id) as {
      contactName: string | null;
      date: string;
      paid: number;
      tips: number;
      waiterName: string | null;
    };
    const own = new Set(rows.map((row) => row.id));
    const paidOf = new Map<string, number>();
    if (paid !== 0)
      for (const { items } of itemsOf.all(id) as { items: string }[])
        for (const [line, qty] of Object.entries(
          JSON.parse(items) as Record<string, number>
        ))
          paidOf.set(line, (paidOf.get(line) ?? 0) + qty);
    const shown = rows
      // What gives a line of another order back is a line of its own here.
      .filter(
        (row) =>
          (row.void_of_id === null || !own.has(row.void_of_id)) &&
          row.menu_line_id === null
      )
      .map((row): OrderLine => {
        const taken = rows.filter(({ void_of_id }) => void_of_id === row.id);
        const sum = (
          of: "amount" | "campaign_amount" | "discount" | "order_off" | "qty"
        ): number => taken.reduce((total, each) => total + each[of], row[of]);
        const amount = sum("amount");
        const discount = sum("discount");
        const orderOff = sum("order_off");
        const qty = sum("qty");
        const parts = rows.filter(
          ({ menu_line_id, void_of_id }) =>
            menu_line_id === row.id && void_of_id === null
        );
        const made = [row, ...parts].filter(
          ({ station_id }) => station_id !== null
        );
        return {
          id: row.id,
          productId: row.product_id,
          isFee: row.product_id === null,
          name: row.name,
          portion: row.portion,
          options: row.options_json,
          parts: parts.map(({ name, options_json, prep_status }) => ({
            name,
            options: options_json,
            status: prep_status,
          })),
          note: row.note,
          course: row.course,
          held: row.held,
          qty,
          voided: row.qty - qty,
          paidQty: Math.min(qty, paidOf.get(row.id) ?? 0),
          unitPrice: row.unit_price,
          listPrice: row.list_price,
          amount,
          discount: discount - orderOff,
          orderOff,
          campaign: row.campaign,
          campaignAmount: sum("campaign_amount"),
          total: row.is_comp ? 0 : amount - discount,
          isComp: row.is_comp,
          taxRate: row.tax_rate,
          isBrought:
            made.length > 0 &&
            made.every(({ prep_status }) => prep_status === "served"),
          status: row.prep_status,
        };
      });
    const total = (of: (line: OrderLine) => number): number =>
      shown.reduce((sum, line) => sum + of(line), 0);
    const tables = tablesOf(id);
    const asked = total((line) => line.total);
    return {
      id,
      no: order.no,
      name:
        order.refund_of_id === null
          ? orderName({ no: order.no, tables })
          : `İade ${String(order.no)}`,
      kind: order.kind,
      status: order.status,
      date,
      tables,
      guests: order.guests,
      waiterId: order.waiter_id,
      waiterName,
      contactId: order.contact_id,
      contactName,
      channel: order.channel,
      externalRef: order.external_ref,
      note: order.note,
      openedAt: order.opened_at,
      closedAt: order.closed_at,
      refundOf: order.refund_of_id,
      lines: shown,
      off: offOf(order),
      gross: total(({ amount }) => amount),
      discount: total(({ discount, isComp }) => (isComp ? 0 : discount)),
      offAmount: total(({ orderOff }) => orderOff),
      comp: total(({ amount, isComp }) => (isComp ? amount : 0)),
      total: asked,
      paid,
      due: asked - paid,
      tips,
      hasDrafts: shown.some(({ held, status }) => status === "draft" && !held),
      heldCourses: [
        ...new Set(
          shown
            .filter(({ held, status }) => held && status === "draft")
            .map(({ course }) => course)
        ),
      ].sort((a, b) => a - b),
    };
  };
};

export type { LineRow, OrderRow };
export { createOrderView, offOf };
