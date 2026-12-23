import { createStore } from "@handijitcom/data/sqlite";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  inClause,
  operation,
  operationTable,
  tableRecord,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import {
  HALL,
  restaurantError,
  SETTING,
  TABLE,
} from "@handijitcom/engine-restaurant";
import type { OrderStatus, TableShape } from "@handijitcom/engine-restaurant";
import { z } from "zod";

import { nothing } from "../input";
import { freeKey, placeSort } from "../names";
import { RESTAURANT_TABLE } from "../schema";
import type { RestaurantWorld } from "../world";

/** The widest a hall's plan is, in squares. */
const PLAN_COLUMNS = 12;

type PlanTable = {
  readonly id: string;
  readonly version: number;
  readonly hallId: string;
  readonly name: string;
  readonly capacity: number;
  readonly shape: TableShape;
  readonly x: number;
  readonly y: number;
  /** The order open on it; null on an empty one. */
  readonly order: {
    readonly id: string;
    readonly no: number;
    readonly status: OrderStatus;
    readonly guests: number | null;
    readonly openedAt: string;
    readonly total: number;
    /** Something of it waits to be taken to the table. */
    readonly hasReady: boolean;
    readonly isLong: boolean;
  } | null;
};

const hallRecord = ({ data }: RestaurantWorld): RecordService =>
  tableRecord(data, {
    table: RESTAURANT_TABLE.hall,
    select: `t.name AS name, t.sort AS sort, (SELECT COUNT(*) FROM restaurant_table m
      WHERE m.hall_id = t.id AND m.deleted_at IS NULL) AS table_count`,
    name: "t.sort, t.name_key",
    sorts: { name: "t.name_key" },
    keys: { name: "name_key" },
    write: ({ previous, value }) => {
      const name = value("name") as string;
      return {
        name,
        name_key: freeKey(data, "restaurant_hall", name, previous?.id),
        sort: value("sort") ?? 0,
      };
    },
    canRemove: ({ table_count }) => {
      if ((table_count as number) > 0)
        throw restaurantError(
          "CONFLICT",
          "Salonda masa var; önce masaları silin ya da başka salona alın."
        );
    },
  });

const tableRow = ({
  data,
  services: { scheduling },
}: RestaurantWorld): RecordService => {
  scheduling.resources.register("table", {});
  /** The first free square of a hall, row by row. */
  const freeSquare = (
    hall: string
  ): { readonly x: number; readonly y: number } => {
    const taken = new Set(
      (
        data.db
          .prepare(
            "SELECT x, y FROM restaurant_table WHERE hall_id = ? AND deleted_at IS NULL"
          )
          .all(hall) as { x: number; y: number }[]
      ).map(({ x, y }) => y * PLAN_COLUMNS + x)
    );
    let square = 0;
    while (taken.has(square)) square += 1;
    return {
      x: square % PLAN_COLUMNS,
      y: Math.floor(square / PLAN_COLUMNS),
    };
  };
  return tableRecord(data, {
    table: RESTAURANT_TABLE.table,
    joins: "JOIN restaurant_hall h ON h.id = t.hall_id",
    select:
      "t.hall_id AS hall, h.name AS hall_name, t.name AS name, t.capacity AS capacity, t.shape AS shape, t.resource_id AS resource_id",
    name: "h.sort, h.name_key, t.name_sort",
    sorts: { name: "t.name_sort", capacity: "t.capacity" },
    filters: { hall: (value) => inClause("t.hall_id", value) },
    canRemove: ({ id }) => {
      if (
        data.db
          .prepare(
            `SELECT 1 FROM restaurant_order_table WHERE table_id = ?
              AND released_at IS NULL AND deleted_at IS NULL`
          )
          .get(id) !== undefined
      )
        throw restaurantError(
          "CONFLICT",
          "Masada açık adisyon var; önce hesabı kapatın."
        );
    },
    write: ({ previous, value }) => {
      const name = value("name") as string;
      const hall = value("hall") as string;
      const capacity = value("capacity") as number;
      const name_key = freeKey(data, "restaurant_table", name, previous?.id, {
        where: { sql: "hall_id = ?", params: [hall] },
        message: "Bu salonda bu adla bir masa var.",
      });
      const resource = (previous?.["resource_id"] ?? null) as string | null;
      const kept =
        resource === null ? null : scheduling.resources.get(resource);
      const saved = scheduling.resources.save({
        ...(kept === null ? {} : { id: kept.id, version: kept.version }),
        kind: "table",
        name,
      });
      return {
        hall_id: hall,
        name,
        name_key,
        name_sort: placeSort(name),
        capacity,
        shape: value("shape"),
        resource_id: saved.id,
        // One that comes to another hall stands on a free square there.
        ...(previous?.["hall"] === hall ? {} : freeSquare(hall)),
      };
    },
  });
};

/** `floor`: the halls, their tables and where each stands. */
const floorModule = (world: RestaurantWorld): OperationTable => {
  const { bridge, clock, data, operations, settings } = world;
  const tables = createStore<{ id: string; version: number }>(
    data,
    RESTAURANT_TABLE.table
  );
  const table = tableRow(world);
  const withOrders = (
    rows: readonly Omit<PlanTable, "order">[]
  ): readonly PlanTable[] => {
    const longMs = (settings.read(SETTING.longOpen) as number) * 60_000;
    const now = Date.parse(clock.now());
    const open = new Map(
      (
        data.db
          .prepare(
            `SELECT m.table_id AS tableId, o.id AS id, o.no AS no, o.status AS status,
                o.guests AS guests, o.opened_at AS openedAt,
                COALESCE((SELECT SUM(CASE WHEN l.is_comp = 1 THEN 0 ELSE l.amount - l.discount END)
                  FROM restaurant_order_line l
                  WHERE l.order_id = o.id AND l.deleted_at IS NULL), 0) AS total,
                EXISTS (SELECT 1 FROM restaurant_order_line l WHERE l.order_id = o.id
                  AND l.prep_status = 'ready' AND l.void_of_id IS NULL
                  AND l.deleted_at IS NULL) AS hasReady
              FROM restaurant_order_table m JOIN restaurant_order o ON o.id = m.order_id
              WHERE m.released_at IS NULL AND m.deleted_at IS NULL`
          )
          .all() as (Omit<
          NonNullable<PlanTable["order"]>,
          "hasReady" | "isLong"
        > & { tableId: string; hasReady: number })[]
      ).map(({ hasReady, tableId, ...order }) => [
        tableId,
        {
          ...order,
          hasReady: hasReady === 1,
          isLong: now - Date.parse(order.openedAt) > longMs,
        },
      ])
    );
    return rows.map((row) => ({ ...row, order: open.get(row.id) ?? null }));
  };
  return {
    ...bridge(HALL, hallRecord(world)),
    ...bridge(TABLE, table),
    ...operationTable(operations, "floor", {
      "floor.plan": operation({
        input: nothing,
        run: () => ({
          columns: PLAN_COLUMNS,
          halls: data.db
            .prepare(
              "SELECT id, version, name FROM restaurant_hall WHERE deleted_at IS NULL ORDER BY sort, name_key"
            )
            .all() as { id: string; version: number; name: string }[],
          tables: withOrders(
            data.db
              .prepare(
                `SELECT id, version, hall_id AS hallId, name, capacity, shape, x, y
                FROM restaurant_table WHERE deleted_at IS NULL ORDER BY y, x, name_sort`
              )
              .all() as Omit<PlanTable, "order">[]
          ),
        }),
      }),
      "floor.table.add-many": operation({
        input: z.object({
          hall: z.string(),
          prefix: z.string().trim().min(1).max(12),
          first: z.number().int().min(1).max(9_999),
          count: z.number().int().min(1).max(100),
          capacity: z.number().int().min(1).max(200),
          shape: z.enum(["square", "round", "rect"]),
        }),
        undo: "Toplu masa ekleme",
        run: ({ capacity, count, first, hall, prefix, shape }) => {
          for (let number = first; number < first + count; number += 1)
            table.save(
              {
                id: null,
                version: null,
                values: {
                  hall,
                  name: `${prefix} ${String(number)}`,
                  capacity,
                  shape,
                },
              } as never,
              undefined as never
            );
          return {};
        },
      }),
      "floor.layout.save": operation({
        input: z.object({
          hall: z.string(),
          places: z
            .array(
              z.object({
                id: z.string(),
                x: z
                  .number()
                  .int()
                  .min(0)
                  .max(PLAN_COLUMNS - 1),
                y: z.number().int().min(0).max(99),
              })
            )
            .min(1),
        }),
        undo: "Salon düzeni",
        run: ({ hall, places }) => {
          const placed = new Map(places.map((place) => [place.id, place]));
          const rows = data.db
            .prepare(
              "SELECT id, version, x, y FROM restaurant_table WHERE hall_id = ? AND deleted_at IS NULL"
            )
            .all(hall) as {
            id: string;
            version: number;
            x: number;
            y: number;
          }[];
          const squares = new Set(
            rows.map(({ id, x, y }) => {
              const at = placed.get(id) ?? { x, y };
              return at.y * PLAN_COLUMNS + at.x;
            })
          );
          if (squares.size < rows.length)
            throw restaurantError("CONFLICT", "İki masa aynı yerde duramaz.");
          for (const { id, version, x, y } of rows) {
            const to = placed.get(id);
            if (to !== undefined && (to.x !== x || to.y !== y))
              tables.update(id, version, { x: to.x, y: to.y });
          }
          return {};
        },
      }),
    }),
  };
};

export type { PlanTable };
export { floorModule };
