import { createStore } from "@handijitcom/data/sqlite";
import type { DataContext } from "@handijitcom/data/sqlite";
import type { WarehouseId } from "@handijitcom/domain-stock";
import type { CompanyClock } from "@handijitcom/engine-kit/sqlite";
import { omit, restaurantError } from "@handijitcom/engine-restaurant";
import type {
  CountDetail,
  CountRowView,
  CountStatus,
} from "@handijitcom/engine-restaurant";

import { RESTAURANT_TABLE } from "./schema";
import type { RestaurantServices } from "./services";
import { needBought, worthOf } from "./stockroom";
import type { Stockroom } from "./stockroom";

const COUNT_SOURCE = "restaurant.count";

type CountRow = {
  readonly id: string;
  readonly version: number;
  readonly warehouse_id: WarehouseId;
  readonly status: CountStatus;
  readonly started_at: string;
  readonly posted_at: string | null;
};
type LineRow = {
  readonly id: string;
  readonly version: number;
  readonly material_id: string;
  readonly expected: number;
  readonly counted: number;
  readonly unit_cost: number;
};

type Counts = {
  /** Starts a depot's count, or goes on with the one that is open there. */
  readonly start: (warehouse: string | null) => string;
  /** Writes how much there is of a material now; null takes it out of the count. */
  readonly set: (
    count: string,
    material: string,
    counted: number | null
  ) => void;
  /** Puts the records right by what was counted. */
  readonly post: (count: string) => void;
  readonly cancel: (count: string) => void;
  readonly reverse: (count: string) => void;
  readonly detail: (count: string) => CountDetail;
  readonly list: (page: {
    readonly offset: number;
    readonly limit: number;
  }) => { readonly rows: readonly CountRowView[]; readonly total: number };
};

/** The counts: what is written of one is kept as it goes, so it may take a whole evening. */
const createCounts = (
  data: DataContext,
  {
    clock,
    services: { stock },
    stockroom,
  }: {
    readonly clock: CompanyClock;
    readonly services: RestaurantServices;
    readonly stockroom: Stockroom;
  }
): Counts => {
  const { db } = data;
  const store = createStore<CountRow>(data, RESTAURANT_TABLE.count);
  const lines = createStore<LineRow>(data, RESTAURANT_TABLE.count_line);
  const countOf = (id: string): CountRow => {
    const row = store.get(id);
    if (row === undefined)
      throw restaurantError("NOT_FOUND", "Sayım bulunamadı.");
    return row;
  };
  const openOne = (id: string): CountRow => {
    const row = countOf(id);
    if (row.status !== "open")
      throw restaurantError("WRONG_STATUS", "Bu sayım kapanmış.");
    return row;
  };
  const linesOf = (count: string): readonly LineRow[] =>
    lines.list({ where: "count_id = ?", params: [count] });
  const detail: Counts["detail"] = (id) => {
    const count = countOf(id);
    const isOpen = count.status === "open";
    const counted = new Map(
      linesOf(id).map((line) => [line.material_id, line])
    );
    // An open count asks for every material kept there; a finished one shows what was counted.
    const materials = db
      .prepare(
        `SELECT p.id AS id, p.name AS name, u.symbol AS unit, p.status AS status,
            COALESCE(f.warehouse_id, ?2) = ?1 AS isKept,
            (SELECT b.code FROM product_barcode b WHERE b.variant_id = v.id AND b.deleted_at IS NULL
              ORDER BY b.created_at, b.id LIMIT 1) AS barcode, COALESCE(t.quantity, 0) AS stock
          FROM restaurant_material_profile f JOIN product_product p ON p.id = f.product_id
          JOIN product_unit u ON u.id = p.base_unit_id
          JOIN product_variant v ON v.product_id = p.id AND v.deleted_at IS NULL
          LEFT JOIN stock_summary t ON t.variant_id = v.id AND t.warehouse_id = ?1
          WHERE f.is_made = 0 AND f.deleted_at IS NULL AND p.deleted_at IS NULL ORDER BY p.name_sort, p.id`
      )
      .all(count.warehouse_id, stockroom.main()) as {
      id: string;
      isKept: number;
      name: string;
      unit: string;
      status: string;
      barcode: string | null;
      stock: number;
    }[];
    const rows = materials.flatMap(
      ({ isKept, status, stock: held, ...material }): CountDetail["lines"] => {
        const line = counted.get(material.id);
        if (line === undefined)
          return isOpen && status === "active" && (isKept === 1 || held !== 0)
            ? [
                {
                  ...material,
                  expected: held,
                  counted: null,
                  difference: 0,
                  value: 0,
                },
              ]
            : [];
        const difference = line.counted - line.expected;
        return [
          {
            ...material,
            expected: line.expected,
            counted: line.counted,
            difference,
            value: worthOf(difference, line.unit_cost),
          },
        ];
      }
    );
    const sum = (sign: 1 | -1): number =>
      rows.reduce(
        (total, { value }) => total + (value * sign > 0 ? value : 0),
        0
      );
    return {
      id,
      status: count.status,
      place: stockroom.hasPlaces()
        ? (
            db
              .prepare("SELECT name FROM stock_warehouse WHERE id = ?")
              .get(count.warehouse_id) as { name: string }
          ).name
        : null,
      startedAt: count.started_at,
      postedAt: count.posted_at,
      counted: counted.size,
      short: sum(-1),
      over: sum(1),
      lines: rows,
    };
  };
  return {
    detail,
    start: (asked) => {
      const warehouse_id =
        asked === null ? stockroom.main() : stockroom.place(asked);
      return (
        store.list({
          where: "status = 'open' AND warehouse_id = ?",
          params: [warehouse_id],
        })[0]?.id ?? store.insert({ warehouse_id, started_at: clock.now() }).id
      );
    },
    set: (count, id, counted) => {
      const { warehouse_id } = openOne(count);
      const [line] = lines.list({
        where: "count_id = ? AND material_id = ?",
        params: [count, id],
      });
      if (counted === null) {
        if (line !== undefined) lines.remove(line.id, line.version);
        return;
      }
      const material = stockroom.material(id);
      needBought(material);
      const values = {
        expected: stockroom.onHand(material, warehouse_id),
        counted,
        unit_cost: material.cost,
        at: clock.now(),
      };
      if (line === undefined)
        lines.insert({ ...values, count_id: count, material_id: id });
      else lines.update(line.id, line.version, values);
    },
    post: (id) => {
      const { version, warehouse_id } = openOne(id);
      const rows = linesOf(id);
      if (rows.length === 0)
        throw restaurantError("CONFLICT", "Önce en az bir malzeme sayın.");
      for (const { counted, expected, material_id } of rows) {
        const material = stockroom.named(material_id);
        // Its card was deleted while it was counted: there is no stock of it to set.
        if (material.isGone) continue;
        stockroom.correct({
          source: { type: COUNT_SOURCE, id },
          material,
          qty: counted - expected,
          date: clock.today(),
          warehouse: warehouse_id,
        });
      }
      store.update(id, version, {
        status: "posted",
        posted_at: clock.now(),
      });
    },
    cancel: (id) => {
      const { version } = openOne(id);
      store.update(id, version, { status: "cancelled" });
    },
    reverse: (id) => {
      const { status, version } = countOf(id);
      if (status !== "posted")
        throw restaurantError(
          "WRONG_STATUS",
          "Yalnız tamamlanan sayım geri alınır."
        );
      stock.reverse({ type: COUNT_SOURCE, id });
      store.update(id, version, { status: "reversed" });
    },
    list: ({ limit, offset }) => ({
      total: store.count(),
      rows: store
        .list({ orderBy: "started_at DESC, id DESC", limit, offset })
        .map(({ id }) => omit(detail(id), "lines")),
    }),
  };
};

export type { Counts };
export { COUNT_SOURCE, createCounts };
