import type { DataContext } from "@handijitcom/data/sqlite";
import { orderName } from "@handijitcom/engine-restaurant";
import type {
  ChosenOption,
  OrderKind,
  OrderStatus,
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
  readonly channel: string;
  readonly external_ref: string;
  readonly note: string;
  readonly opened_at: string;
  readonly closed_at: string | null;
  readonly merged_into_id: string | null;
};
type LineRow = {
  readonly id: string;
  readonly version: number;
  readonly order_id: string;
  readonly sort: number;
  readonly product_id: string;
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
  readonly list_price: number;
  readonly unit_price: number;
  readonly amount: number;
  readonly discount: number;
  readonly is_comp: boolean;
  readonly note: string;
  readonly course: number;
  readonly held: boolean;
  readonly prep_status: PrepStatus;
  readonly sent_at: string | null;
  readonly ready_at: string | null;
  readonly served_at: string | null;
  readonly void_of_id: string | null;
  readonly reason_id: string | null;
};

/** A line as the screens show it: what was taken back of it is taken off. */
type OrderLine = {
  readonly id: string;
  readonly productId: string;
  readonly name: string;
  readonly portion: string;
  readonly options: readonly ChosenOption[];
  /** A menu's dishes. */
  readonly parts: readonly {
    readonly name: string;
    readonly options: readonly ChosenOption[];
    readonly status: PrepStatus;
  }[];
  readonly note: string;
  readonly course: number;
  readonly held: boolean;
  /** What is left of it (`Qty4`); 0 when it is taken back whole. */
  readonly qty: number;
  readonly voided: number;
  readonly unitPrice: number;
  readonly listPrice: number;
  /** Before the discount. */
  readonly amount: number;
  readonly discount: number;
  /** What is asked for it; 0 when it is given free. */
  readonly total: number;
  readonly isComp: boolean;
  readonly taxRate: number;
  readonly status: PrepStatus;
};

type OrderTotals = {
  readonly gross: number;
  readonly discount: number;
  readonly comp: number;
  readonly total: number;
};

type OrderView = OrderTotals & {
  readonly id: string;
  readonly no: number;
  readonly name: string;
  readonly kind: OrderKind;
  readonly status: OrderStatus;
  readonly date: string;
  readonly tables: readonly { readonly id: string; readonly name: string }[];
  readonly guests: number | null;
  readonly waiterId: string | null;
  readonly waiterName: string | null;
  readonly contactId: string | null;
  readonly contactName: string | null;
  readonly channel: string;
  readonly externalRef: string;
  readonly note: string;
  readonly openedAt: string;
  readonly closedAt: string | null;
  readonly lines: readonly OrderLine[];
  readonly hasDrafts: boolean;
  readonly heldCourses: readonly number[];
};

/** Reads an order's row and its lines as the screens show them. */
const createOrderView = ({
  db,
}: Pick<DataContext, "db">): ((
  order: OrderRow,
  rows: readonly LineRow[]
) => OrderView) => {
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
    const { contactName, date, waiterName } = db
      .prepare(
        `SELECT d.business_date AS date, c.name AS contactName, p.name AS waiterName
          FROM restaurant_order o JOIN restaurant_business_day d ON d.id = o.business_day_id
          LEFT JOIN party_contact c ON c.id = o.contact_id
          LEFT JOIN employee_staff e ON e.id = o.waiter_id
          LEFT JOIN party_contact p ON p.id = e.contact_id WHERE o.id = ?`
      )
      .get(id) as {
      contactName: string | null;
      date: string;
      waiterName: string | null;
    };
    const shown = rows
      .filter((row) => row.void_of_id === null && row.menu_line_id === null)
      .map((row): OrderLine => {
        const taken = rows.filter(({ void_of_id }) => void_of_id === row.id);
        const sum = (of: "amount" | "discount" | "qty"): number =>
          taken.reduce((total, each) => total + each[of], row[of]);
        const amount = sum("amount");
        const discount = sum("discount");
        const qty = sum("qty");
        return {
          id: row.id,
          productId: row.product_id,
          name: row.name,
          portion: row.portion,
          options: row.options_json,
          parts: rows
            .filter(
              ({ menu_line_id, void_of_id }) =>
                menu_line_id === row.id && void_of_id === null
            )
            .map(({ name, options_json, prep_status }) => ({
              name,
              options: options_json,
              status: prep_status,
            })),
          note: row.note,
          course: row.course,
          held: row.held,
          qty,
          voided: row.qty - qty,
          unitPrice: row.unit_price,
          listPrice: row.list_price,
          amount,
          discount,
          total: row.is_comp ? 0 : amount - discount,
          isComp: row.is_comp,
          taxRate: row.tax_rate,
          status: row.prep_status,
        };
      });
    const total = (of: (line: OrderLine) => number): number =>
      shown.reduce((sum, line) => sum + of(line), 0);
    const tables = tablesOf(id);
    return {
      id,
      no: order.no,
      name: orderName({ no: order.no, tables }),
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
      lines: shown,
      gross: total(({ amount }) => amount),
      discount: total(({ discount, isComp }) => (isComp ? 0 : discount)),
      comp: total(({ amount, isComp }) => (isComp ? amount : 0)),
      total: total((line) => line.total),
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

export type { LineRow, OrderLine, OrderRow, OrderView };
export { createOrderView };
