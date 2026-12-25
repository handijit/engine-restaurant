import { createStore } from "@handijitcom/data/sqlite";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  operation,
  operationTable,
  tableRecord,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import {
  orderName,
  restaurantError,
  SETTING,
  STATION,
} from "@handijitcom/engine-restaurant";
import type {
  BoardCard,
  ChosenOption,
  OrderKind,
  PrepStatus,
  PrinterSettings,
  StationPrinter,
} from "@handijitcom/engine-restaurant";
import { z } from "zod";

import { minutesSince, nothing } from "../input";
import { registerKitchenTicket } from "../kitchen-ticket";
import { freeKey } from "../names";
import { RESTAURANT_TABLE } from "../schema";
import type { RestaurantWorld } from "../world";

/** What a station is the place of, a removed product's or group's left out. */
const MADE_THERE = `SELECT 1 FROM restaurant_product_profile f
    JOIN product_product p ON p.id = f.product_id AND p.deleted_at IS NULL
    WHERE f.station_id = ?1 AND f.deleted_at IS NULL
  UNION ALL SELECT 1 FROM restaurant_group_profile g
    JOIN product_group o ON o.id = g.product_group_id AND o.deleted_at IS NULL
    WHERE g.station_id = ?1 AND g.deleted_at IS NULL LIMIT 1`;

const stationRecord = ({ data }: RestaurantWorld): RecordService =>
  tableRecord(data, {
    table: RESTAURANT_TABLE.station,
    select: "t.name AS name, t.target_min AS target_min, t.active AS active",
    booleans: ["active"],
    name: "t.name_key",
    sorts: { name: "t.name_key", target_min: "t.target_min" },
    filters: { active: "t.active" },
    keys: { name: "name_key" },
    write: ({ previous, value }) => {
      const name = value("name") as string;
      return {
        name,
        name_key: freeKey(data, "restaurant_station", name, previous?.id),
        target_min: value("target_min"),
        active: value("active"),
      };
    },
    canRemove: ({ id }) => {
      if (data.db.prepare(MADE_THERE).get(id) !== undefined)
        throw restaurantError(
          "CONFLICT",
          "Burada hazırlanan ürün var; önce onları başka bir yere bağlayın."
        );
    },
  });

type BoardRow = Omit<BoardCard, "lines" | "minutes" | "name"> & {
  readonly no: number;
  readonly tables: string | null;
  readonly id: string;
  readonly dish: string;
  readonly portion: string;
  readonly qty: number;
  readonly options: string;
  readonly note: string;
  readonly status: PrepStatus;
};

/** A slip to be printed: on which printer, and which one takes over. */
type PrintJob = Omit<StationPrinter, "byKind"> & {
  readonly ticket: string;
  readonly station: string;
};

/**
 * The open day's dishes sent and not yet given, what was taken back of them taken off. A place that
 * cooks from its paper slips marks none of them; the day end clears them all. The day comes first
 * (`CROSS JOIN`): what other days left unmarked is never read.
 */
const BOARD_SQL = `SELECT * FROM (SELECT o.id AS orderId, o.no AS no, o.kind AS kind, s.id AS stationId,
    s.name AS station, s.target_min AS targetMin, l.id AS id, l.kitchen_name AS dish,
    l.portion AS portion, l.options_json AS options, l.note AS note, l.prep_status AS status,
    l.sent_at AS sentAt, l.sort AS sort,
    l.qty + COALESCE((SELECT SUM(v.qty) FROM restaurant_order_line v
      WHERE v.void_of_id = l.id AND v.deleted_at IS NULL), 0) AS qty,
    (SELECT group_concat(name, ' + ') FROM (SELECT t.name AS name FROM restaurant_order_table m
      JOIN restaurant_table t ON t.id = m.table_id
      WHERE m.order_id = o.id AND m.released_at IS o.closed_at AND m.deleted_at IS NULL
      ORDER BY m.joined_at, m.id)) AS tables
  FROM restaurant_business_day d CROSS JOIN restaurant_order o ON o.business_day_id = d.id AND o.deleted_at IS NULL
  CROSS JOIN restaurant_order_line l ON l.order_id = o.id
  JOIN restaurant_station s ON s.id = l.station_id
  WHERE d.status = 'open' AND d.deleted_at IS NULL AND l.prep_status IN ('sent','ready') AND l.void_of_id IS NULL AND l.deleted_at IS NULL
    AND o.status <> 'cancelled' AND (?1 IS NULL OR s.id = ?1))
  WHERE qty > 0 ORDER BY sentAt, orderId, stationId, sort, id`;

/** `kitchen`: where what is ordered is made, its slips and what waits there. */
const kitchenModule = (world: RestaurantWorld): OperationTable => {
  const { bridge, clock, data, operations, orders, settings } = world;
  const { db } = data;
  const tickets = createStore<{ id: string; version: number }>(
    data,
    RESTAURANT_TABLE.kitchen_ticket
  );
  registerKitchenTicket(world);
  const board = (station: string | null): readonly BoardCard[] => {
    const cards = new Map<
      string,
      BoardCard & { lines: BoardCard["lines"][number][] }
    >();
    for (const {
      dish,
      id,
      no,
      note,
      options,
      portion,
      qty,
      status,
      tables,
      ...row
    } of db.prepare(BOARD_SQL).all(station) as BoardRow[]) {
      const key = `${row.orderId}|${row.stationId}`;
      const card = cards.get(key) ?? {
        orderId: row.orderId,
        kind: row.kind,
        stationId: row.stationId,
        station: row.station,
        sentAt: row.sentAt,
        minutes: minutesSince(row.sentAt, clock.now()),
        targetMin: row.targetMin,
        name: tables ?? orderName({ no, tables: [] }),
        lines: [],
      };
      card.lines.push({
        id,
        name: dish,
        portion,
        qty,
        options: JSON.parse(options) as ChosenOption[],
        note,
        status,
      });
      cards.set(key, card);
    }
    return [...cards.values()];
  };
  return {
    ...bridge(STATION, stationRecord(world)),
    ...operationTable(operations, "kitchen", {
      "kitchen.board": operation({
        input: z.object({ station: z.string().nullable() }),
        run: ({ station }) => board(station),
      }),
      "kitchen.mark": operation({
        input: z.object({
          lines: z.array(z.string()).min(1).max(500),
          status: z.enum(["sent", "ready", "served"]),
        }),
        undo: "Hazır işareti",
        run: ({ lines, status }) => {
          orders.mark(lines, status);
          return {};
        },
      }),
      // A place without a printer has no slip printed: its window shows the order.
      "kitchen.print.jobs": operation({
        input: z.object({ tickets: z.array(z.string()).max(500) }),
        run: ({ tickets: asked }) => {
          const { stations } = settings.read(
            SETTING.printers
          ) as unknown as PrinterSettings;
          return asked.flatMap((ticket): readonly PrintJob[] => {
            const row = db
              .prepare(
                `SELECT s.id AS id, s.name AS name, json_extract(t.header_json, '$.kind') AS kind FROM restaurant_kitchen_ticket t
                  JOIN restaurant_station s ON s.id = t.station_id WHERE t.id = ?`
              )
              .get(ticket) as
              { id: string; kind: OrderKind; name: string } | undefined;
            if (row === undefined) return [];
            const own = stations[row.id];
            if (own === undefined) return [];
            const { byKind, ...rest } = own;
            const printer = byKind?.[row.kind] ?? own.printer;
            return printer === ""
              ? []
              : [{ ...rest, printer, ticket, station: row.name }];
          });
        },
      }),
      "kitchen.printed": operation({
        input: z.object({
          ticket: z.string(),
          printer: z.string(),
          error: z.string().max(500).nullable(),
        }),
        write: true,
        run: ({ error, printer, ticket }) => {
          const row = tickets.get(ticket);
          if (row === undefined)
            throw restaurantError("NOT_FOUND", "Mutfak fişi bulunamadı.");
          tickets.update(row.id, row.version, {
            printer,
            print_error: error ?? "",
            ...(error === null ? { printed_at: clock.now() } : {}),
          } as never);
          return {};
        },
      }),
      // The slips no printer took, to be printed again.
      "kitchen.unprinted": operation({
        input: nothing,
        run: () =>
          db
            .prepare(
              `SELECT t.id AS ticket, s.name AS station, t.at AS at, t.print_error AS error,
                  json_extract(t.header_json, '$.name') AS name
                FROM restaurant_kitchen_ticket t JOIN restaurant_station s ON s.id = t.station_id
                WHERE t.printed_at IS NULL AND t.print_error <> '' AND t.deleted_at IS NULL
                ORDER BY t.at, t.id`
            )
            .all(),
      }),
    }),
  };
};

export type { PrintJob };
export { kitchenModule };
