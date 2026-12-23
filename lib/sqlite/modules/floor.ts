import { createStore } from "@handijitcom/data/sqlite";
import { addMinutes } from "@handijitcom/domain-scheduling";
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
import type { PlanTable, RetiredPlace } from "@handijitcom/engine-restaurant";
import { z } from "zod";

import { minutesSince, nothing, wallNow } from "../input";
import { freeKey, placeSort } from "../names";
import { RESTAURANT_TABLE } from "../schema";
import type { RestaurantWorld } from "../world";

/** The widest a hall's plan is, in squares. */
const PLAN_COLUMNS = 12;

/** Why a table must stay on the plan: a check is open on it, or somebody is expected at it. */
const refuseWhileTaken = (
  { clock, data }: RestaurantWorld,
  column: "hall_id" | "id",
  id: string
): void => {
  const open = data.db
    .prepare(
      `SELECT t.name AS name FROM restaurant_order_table m
        JOIN restaurant_table t ON t.id = m.table_id
        WHERE t.${column} = ? AND m.released_at IS NULL AND m.deleted_at IS NULL`
    )
    .get(id) as { name: string } | undefined;
  if (open !== undefined)
    throw restaurantError(
      "CONFLICT",
      `${open.name}: açık adisyon var; önce ödemesini alın.`
    );
  // A guest who is late today is still expected.
  const kept = data.db
    .prepare(
      `SELECT t.name AS name FROM restaurant_reservation_table m
        JOIN restaurant_reservation r
          ON r.id = m.reservation_id AND r.deleted_at IS NULL
        JOIN restaurant_table t ON t.id = m.table_id
        WHERE t.${column} = ? AND m.deleted_at IS NULL
          AND r.status IN ('booked', 'confirmed') AND r.starts_at >= ?`
    )
    .get(id, wallNow(clock.now()).slice(0, 10)) as { name: string } | undefined;
  if (kept !== undefined)
    throw restaurantError(
      "CONFLICT",
      `${kept.name}: rezervasyon yazılmış; önce rezervasyonun masasını değiştirin.`
    );
};

const hallRecord = (world: RestaurantWorld): RecordService => {
  const { data } = world;
  return tableRecord(data, {
    table: RESTAURANT_TABLE.hall,
    select: `t.name AS name, t.sort AS sort, t.active AS active, (SELECT COUNT(*) FROM restaurant_table m
      WHERE m.hall_id = t.id AND m.deleted_at IS NULL) AS table_count`,
    name: "t.sort, t.name_key",
    sorts: { name: "t.name_key" },
    keys: { name: "name_key" },
    booleans: ["active"],
    filters: { active: "t.active" },
    write: ({ previous, value }) => {
      const name = value("name") as string;
      const active = value("active") as boolean;
      if (previous !== null && !active)
        refuseWhileTaken(world, "hall_id", previous.id);
      return {
        name,
        name_key: freeKey(data, "restaurant_hall", name, previous?.id, {
          message:
            "Bu adla bir salon var; kullanım dışıysa Salon düzeni sekmesinden kullanıma alın.",
        }),
        sort: value("sort"),
        active,
      };
    },
    canRemove: ({ table_count }) => {
      if ((table_count as number) > 0)
        throw restaurantError(
          "CONFLICT",
          "Salonda masa var; önce masaları silin, başka salona alın ya da salonu kullanımdan kaldırın."
        );
    },
  });
};

const tableRow = (world: RestaurantWorld): RecordService => {
  const {
    data,
    services: { scheduling },
  } = world;
  scheduling.resources.register("table", {});
  /** The first square of a hall no table in use stands on, row by row. */
  const freeSquare = (
    hall: string
  ): { readonly x: number; readonly y: number } => {
    const taken = new Set(
      (
        data.db
          .prepare(
            "SELECT x, y FROM restaurant_table WHERE hall_id = ? AND active = 1 AND deleted_at IS NULL"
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
      "t.hall_id AS hall, h.name AS hall_name, t.name AS name, t.capacity AS capacity, t.shape AS shape, t.active AS active, t.resource_id AS resource_id",
    name: "h.sort, h.name_key, t.name_sort",
    sorts: { name: "t.name_sort", capacity: "t.capacity" },
    booleans: ["active"],
    filters: {
      hall: (value) => inClause("t.hall_id", value),
      active: "t.active",
    },
    canRemove: ({ id }) => {
      refuseWhileTaken(world, "id", id);
      if (
        data.db
          .prepare(
            `SELECT 1 FROM restaurant_order_table WHERE table_id = ? AND deleted_at IS NULL
              UNION ALL
              SELECT 1 FROM restaurant_reservation_table WHERE table_id = ? AND deleted_at IS NULL`
          )
          .get(id, id) !== undefined
      )
        throw restaurantError(
          "CONFLICT",
          "Bu masada sipariş ya da rezervasyon yazılmış, silinmez; kullanımdan kaldırın."
        );
    },
    write: ({ previous, value }) => {
      const name = value("name") as string;
      const hall = value("hall") as string;
      const capacity = value("capacity") as number;
      const active = value("active") as boolean;
      if (previous !== null && !active)
        refuseWhileTaken(world, "id", previous.id);
      const name_key = freeKey(data, "restaurant_table", name, previous?.id, {
        where: { sql: "hall_id = ?", params: [hall] },
        message:
          "Bu salonda bu adla bir masa var; kullanım dışıysa Salon düzeni sekmesinden kullanıma alın.",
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
        active,
        // One new to the hall's plan, or back on it, stands on a free square.
        ...(previous?.["hall"] === hall && (previous["active"] || !active)
          ? {}
          : freeSquare(hall)),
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
  const hall = hallRecord(world);
  const table = tableRow(world);
  /** Takes a place off the plan or puts it back. */
  const useOf = (record: RecordService, undo: string) =>
    operation({
      input: z.object({ id: z.string(), active: z.boolean() }),
      undo,
      run: ({ active, id }) => {
        const row = record.get(id);
        if (row === null)
          throw restaurantError("NOT_FOUND", "Kayıt bulunamadı.");
        record.save({ id, version: row.version, values: { active } }, row);
        return {};
      },
    });
  const withOrders = (
    rows: readonly Omit<PlanTable, "order" | "reserved">[]
  ): readonly PlanTable[] => {
    const long = settings.read(SETTING.longOpen) as number;
    const now = clock.now();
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
          "hasReady" | "isLong" | "minutes"
        > & { tableId: string; hasReady: number })[]
      ).map(({ hasReady, tableId, ...order }) => {
        const minutes = minutesSince(order.openedAt, now);
        return [
          tableId,
          {
            ...order,
            hasReady: hasReady === 1,
            minutes,
            isLong: minutes > long,
          },
        ];
      })
    );
    const wall = wallNow(now);
    const before = settings.read(SETTING.reservedBefore) as number;
    // The nearest one first: it is the one the table shows.
    const kept = new Map(
      (
        data.db
          .prepare(
            `SELECT m.table_id AS tableId, r.id AS id, substr(r.starts_at, 12) AS at, c.name AS name,
                r.guests AS guests, r.starts_at AS startsAt, r.minutes AS minutes
              FROM restaurant_reservation_table m
              JOIN restaurant_reservation r ON r.id = m.reservation_id AND r.deleted_at IS NULL
              JOIN party_contact c ON c.id = r.contact_id
              WHERE m.deleted_at IS NULL AND r.status IN ('booked', 'confirmed')
                AND r.starts_at BETWEEN ? AND ? ORDER BY r.starts_at DESC`
          )
          .all(
            addMinutes(wall, -1_440),
            addMinutes(wall, before)
          ) as (NonNullable<PlanTable["reserved"]> & {
          tableId: string;
          startsAt: string;
          minutes: number;
        })[]
      )
        .filter(({ minutes, startsAt }) => addMinutes(startsAt, minutes) > wall)
        .map(({ at, guests, id, name, tableId }) => [
          tableId,
          { id, at, name, guests },
        ])
    );
    return rows.map((row) => ({
      ...row,
      order: open.get(row.id) ?? null,
      reserved: kept.get(row.id) ?? null,
    }));
  };
  return {
    ...bridge(HALL, hall),
    ...bridge(TABLE, table),
    ...operationTable(operations, "floor", {
      "floor.plan": operation({
        input: nothing,
        run: () => ({
          columns: PLAN_COLUMNS,
          halls: data.db
            .prepare(
              "SELECT id, version, name FROM restaurant_hall WHERE active = 1 AND deleted_at IS NULL ORDER BY sort, name_key"
            )
            .all() as { id: string; version: number; name: string }[],
          tables: withOrders(
            data.db
              .prepare(
                `SELECT id, version, hall_id AS hallId, name, capacity, shape, x, y
                FROM restaurant_table WHERE active = 1 AND deleted_at IS NULL
                  AND hall_id IN (SELECT id FROM restaurant_hall WHERE active = 1)
                ORDER BY y, x, name_sort`
              )
              .all() as Omit<PlanTable, "order" | "reserved">[]
          ),
          retired: {
            halls: data.db
              .prepare(
                `SELECT id, name FROM restaurant_hall
                  WHERE active = 0 AND deleted_at IS NULL ORDER BY sort, name_key`
              )
              .all() as RetiredPlace[],
            tables: data.db
              .prepare(
                `SELECT t.id AS id, h.name || ' / ' || t.name AS name FROM restaurant_table t
                  JOIN restaurant_hall h ON h.id = t.hall_id AND h.active = 1
                  WHERE t.active = 0 AND t.deleted_at IS NULL
                  ORDER BY h.sort, h.name_key, t.name_sort`
              )
              .all() as RetiredPlace[],
          },
        }),
      }),
      "floor.table.use": useOf(table, "Masanın kullanımı"),
      "floor.hall.use": useOf(hall, "Salonun kullanımı"),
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
                  active: true,
                },
              },
              null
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
              "SELECT id, version, x, y FROM restaurant_table WHERE hall_id = ? AND active = 1 AND deleted_at IS NULL"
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

export { floorModule };
