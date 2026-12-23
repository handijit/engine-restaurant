import type { JsonValue } from "@handijitcom/data";
import { createStore } from "@handijitcom/data/sqlite";
import type { DataContext } from "@handijitcom/data/sqlite";
import type { OrderKind, TicketKind } from "@handijitcom/engine-restaurant";

import { RESTAURANT_TABLE } from "./schema";

/** A line as the kitchen reads it: no price (YASAL.md). */
type KitchenLine = {
  readonly lineId: string;
  readonly stationId: string;
  readonly name: string;
  readonly portion: string;
  readonly qty: number;
  readonly options: readonly {
    readonly label: string;
    /** Printed bold: what must not be in it. */
    readonly isRemoved: boolean;
  }[];
  readonly note: string;
  readonly course: number;
};
/** Whose it is. */
type TicketHead = {
  readonly orderId: string;
  readonly name: string;
  readonly no: number;
  readonly kind: OrderKind;
  readonly guests: number | null;
  readonly waiter: string | null;
  readonly note: string;
  /** The table it stood on before. */
  readonly from?: string;
};

/** The kitchen's slips: one a station for each thing that happens to an order. */
type Tickets = {
  readonly write: (
    kind: TicketKind,
    head: TicketHead,
    lines: readonly KitchenLine[]
  ) => readonly string[];
  /** "Masa değişti", to the stations that still make something of the order. */
  readonly moved: (
    from: string,
    head: TicketHead,
    stations: readonly string[]
  ) => readonly string[];
};

const createTickets = (data: DataContext, now: () => string): Tickets => {
  const store = createStore<{ id: string }>(
    data,
    RESTAURANT_TABLE.kitchen_ticket
  );
  const nextSeq = (order: string, station: string): number =>
    (
      data.db
        .prepare(
          `SELECT COALESCE(MAX(seq), 0) + 1 AS next FROM restaurant_kitchen_ticket
            WHERE order_id = ? AND station_id = ?`
        )
        .get(order, station) as { next: number }
    ).next;
  const insert = (
    kind: TicketKind,
    { orderId, ...head }: TicketHead,
    station: string,
    lines: readonly KitchenLine[]
  ): string =>
    store.insert({
      order_id: orderId,
      station_id: station,
      kind,
      seq: nextSeq(orderId, station),
      header_json: head as unknown as JsonValue,
      lines_json: lines as unknown as JsonValue,
      at: now(),
    }).id;
  return {
    write: (kind, head, lines) => {
      const stations = new Map<string, KitchenLine[]>();
      for (const line of lines)
        stations.set(line.stationId, [
          ...(stations.get(line.stationId) ?? []),
          line,
        ]);
      return [...stations].map(([station, rows]) =>
        insert(
          kind,
          head,
          station,
          rows.toSorted((a, b) => a.course - b.course)
        )
      );
    },
    moved: (from, head, stations) =>
      stations.map((station) =>
        insert("moved", { ...head, from }, station, [])
      ),
  };
};

export type { KitchenLine, TicketHead, Tickets };
export { createTickets };
