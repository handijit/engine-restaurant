import type { TaskId } from "@handijitcom/domain-reminder";
import { searchWords } from "@handijitcom/data";
import { createStore } from "@handijitcom/data/sqlite";
import type { SqlValue } from "@handijitcom/data/sqlite";
import { addDays } from "@handijitcom/date";
import { addMinutes } from "@handijitcom/domain-scheduling";
import {
  operation,
  operationTable,
  replaceChildren,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import {
  RESERVATION_STATUSES,
  restaurantError,
  SETTING,
} from "@handijitcom/engine-restaurant";
import type {
  ReservationStatus,
  ReservationView,
} from "@handijitcom/engine-restaurant";
import { z } from "zod";

import { day, id, wallNow } from "../input";
import { tableInUse } from "../names";
import { RESTAURANT_TABLE } from "../schema";
import type { RestaurantWorld } from "../world";

type Row = {
  readonly id: string;
  readonly version: number;
  readonly contact_id: string;
  readonly starts_at: string;
  readonly minutes: number;
  readonly guests: number;
  readonly status: ReservationStatus;
  readonly note: string;
  readonly appointment_id: string | null;
  readonly order_id: string | null;
  readonly created_at: string;
};

/** The task of calling the guests who have not confirmed. */
const CALL = "reservation.call";
const CALL_TARGET = "restaurant.reservation";
/** The most calls one look opens; the next look goes on. */
const MOST_CALLS = 500;

const IS_TO_CALL = `r.status = 'booked' AND EXISTS (SELECT 1 FROM reminder_task t WHERE t.kind = '${CALL}'
      AND t.target_type = '${CALL_TARGET}' AND t.target_id = r.id AND t.status = 'open'
      AND t.deleted_at IS NULL)`;
const SELECT = `SELECT r.id AS id, r.version AS version, c.id AS contactId, c.name AS contact,
    NULLIF(c.phone_e164, '') AS phone, r.starts_at AS startsAt, r.minutes AS minutes,
    r.guests AS guests, r.status AS status, r.note AS note, r.order_id AS orderId,
    (${IS_TO_CALL}) AS isToCall`;
const FROM =
  "FROM restaurant_reservation r JOIN party_contact c ON c.id = r.contact_id";

/** `reservations`: the tables kept for a guest at an hour. */
const reservationsModule = ({
  clock,
  data,
  operations,
  orders,
  services: { party, scheduling, tasks },
  settings,
}: RestaurantWorld): OperationTable => {
  const { db } = data;
  const store = createStore<Row>(data, RESTAURANT_TABLE.reservation);
  const tablesOf = (reservation: string) =>
    db
      .prepare(
        `SELECT t.id AS id, t.name AS name, t.resource_id AS resourceId FROM restaurant_reservation_table m
          JOIN restaurant_table t ON t.id = m.table_id
          WHERE m.reservation_id = ? AND m.deleted_at IS NULL ORDER BY m.sort`
      )
      .all(reservation) as { id: string; name: string; resourceId: string }[];
  const withTables = (
    row: Omit<ReservationView, "tables">
  ): ReservationView => ({
    ...row,
    isToCall: Boolean(row.isToCall),
    tables: tablesOf(row.id).map(({ id: table, name }) => ({
      id: table,
      name,
    })),
  });
  const viewOf = (reservation: string): ReservationView =>
    withTables(
      db.prepare(`${SELECT} ${FROM} WHERE r.id = ?`).get(reservation) as Omit<
        ReservationView,
        "tables"
      >
    );
  /** A reservation that is still waited for. */
  const waited = (reservation: string): Row => {
    const row = store.get(reservation);
    if (row === undefined)
      throw restaurantError("NOT_FOUND", "Rezervasyon bulunamadı.");
    if (row.status !== "booked" && row.status !== "confirmed")
      throw restaurantError(
        "WRONG_STATUS",
        "Bu rezervasyon kapanmış; değiştirilemez."
      );
    return row;
  };
  const free = (appointment: string | null): void => {
    if (appointment !== null)
      scheduling.appointments.cancel(appointment, "Masa boşaltıldı");
  };
  /** Keeps the tables for the hour; a table kept for somebody else then is refused by its name. */
  const keep = (
    previous: string | null,
    tables: readonly string[],
    given: Pick<Row, "minutes" | "starts_at">,
    contact: string
  ): string | null => {
    if (tables.length === 0) {
      free(previous);
      return null;
    }
    const resources = tables.map((table) => tableInUse(data, table, "tables"));
    const known =
      previous === null ? null : scheduling.appointments.get(previous);
    return scheduling.appointments.save({
      ...(known === null ? {} : { id: known.id, version: known.version }),
      startsAt: given.starts_at,
      endsAt: addMinutes(given.starts_at, given.minutes),
      resources,
      title: contact,
    }).id;
  };
  const patch = (
    { id: row, version }: Row,
    values: Partial<Row>
  ): ReservationView => {
    store.update(row, version, values);
    return viewOf(row);
  };

  return operationTable(operations, "reservations", {
    "reservations.list": operation({
      input: z.object({
        from: day.optional(),
        to: day.optional(),
        status: z
          .enum(
            RESERVATION_STATUSES.map(({ value }) => value) as [
              ReservationStatus,
            ]
          )
          .optional(),
        /** Only those to be called now. */
        toCall: z.boolean().default(false),
        search: z.string().max(200).default(""),
        offset: z.number().int().min(0).default(0),
        limit: z.number().int().min(1).max(500).default(100),
      }),
      run: ({ from, limit, offset, search, status, to, toCall }) => {
        const where = ["r.deleted_at IS NULL"];
        const params: SqlValue[] = [];
        if (toCall) where.push(IS_TO_CALL);
        const add = (sql: string, value: string | undefined): void => {
          if (value === undefined) return;
          where.push(sql);
          params.push(value);
        };
        add("r.starts_at >= ?", from);
        // Its hour stands after the day, so the whole of the last day is before the next one.
        add("r.starts_at < ?", to === undefined ? to : addDays(to, 1));
        add("r.status = ?", status);
        for (const word of searchWords(search))
          add("c.search LIKE ?", `%${word}%`);
        const filter = `${FROM} WHERE ${where.join(" AND ")}`;
        return {
          total: (
            db.prepare(`SELECT COUNT(*) AS total ${filter}`).get(...params) as {
              total: number;
            }
          ).total,
          rows: (
            db
              .prepare(
                `${SELECT} ${filter} ORDER BY r.starts_at ${from === undefined ? "DESC" : "ASC"}, c.name_sort, r.id LIMIT ? OFFSET ?`
              )
              .all(...params, limit, offset) as Omit<
              ReservationView,
              "tables"
            >[]
          ).map(withTables),
        };
      },
    }),
    "reservations.book": operation({
      input: z.object({
        id: id.nullable().default(null),
        version: z.number().int().min(1).optional(),
        contactId: id,
        startsAt: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Günü ve saati yazın."),
        minutes: z.number().int().min(15).max(1_440),
        guests: z.number().int().min(1).max(999),
        tables: z.array(id).max(30).default([]),
        note: z.string().trim().max(300).default(""),
      }),
      undo: "Rezervasyon",
      run: ({ contactId, id: known, startsAt, tables, version, ...rest }) => {
        const previous = known === null ? null : waited(known);
        const contact = party.contacts.get(contactId as never);
        if (contact === null)
          throw restaurantError("INVALID", "Müşteriyi seçin.", "contactId");
        if (
          startsAt !== previous?.starts_at &&
          addMinutes(startsAt, rest.minutes) < wallNow(clock.now())
        )
          throw restaurantError(
            "INVALID",
            "Geçmiş bir saate rezervasyon yazılmaz.",
            "startsAt"
          );
        const chosen = [...new Set(tables)];
        const values = {
          contact_id: contactId,
          starts_at: startsAt,
          ...rest,
          appointment_id: keep(
            previous?.appointment_id ?? null,
            chosen,
            { starts_at: startsAt, minutes: rest.minutes },
            contact.name
          ),
        };
        const saved = previous === null ? store.insert(values).id : previous.id;
        if (previous !== null)
          store.update(saved, version ?? previous.version, values);
        replaceChildren(
          data,
          RESTAURANT_TABLE.reservation_table,
          { reservation_id: saved },
          ["table_id"],
          chosen.map((table, sort) => ({ table_id: table, sort }))
        );
        return viewOf(saved);
      },
    }),
    "reservations.confirm": operation({
      input: z.object({ id }),
      undo: "Rezervasyon teyidi",
      run: ({ id: reservation }) =>
        patch(waited(reservation), { status: "confirmed" }),
    }),
    // The guests came: their tables have an order from now on.
    "reservations.seat": operation({
      input: z.object({ id, tables: z.array(id).max(30).optional() }),
      undo: "Rezervasyon oturdu",
      run: ({ id: reservation, tables }) => {
        const row = waited(reservation);
        const [first, ...others] =
          tables ?? tablesOf(reservation).map((table) => table.id);
        if (first === undefined)
          throw restaurantError(
            "INVALID",
            "Oturacakları masayı seçin.",
            "tables"
          );
        const order = orders.open({
          kind: "table",
          tableId: first,
          guests: row.guests,
          contactId: row.contact_id,
          note: row.note,
        });
        for (const table of others) orders.join(order, table);
        return patch(row, { status: "seated", order_id: order });
      },
    }),
    "reservations.noShow": operation({
      input: z.object({ id }),
      undo: "Gelmedi",
      run: ({ id: reservation }) => {
        const row = waited(reservation);
        if (row.starts_at > wallNow(clock.now()))
          throw restaurantError(
            "WRONG_STATUS",
            "Rezervasyonun saati gelmedi; vazgeçtilerse iptal edin."
          );
        free(row.appointment_id);
        return patch(row, { status: "no_show" });
      },
    }),
    "reservations.cancel": operation({
      input: z.object({ id }),
      undo: "Rezervasyon iptali",
      run: ({ id: reservation }) => {
        const row = waited(reservation);
        free(row.appointment_id);
        return patch(row, { status: "cancelled" });
      },
    }),
    "reservations.called": operation({
      input: z.object({ id }),
      undo: "Rezervasyon araması",
      run: ({ id: reservation }) => {
        waited(reservation);
        for (const task of tasks.listTasks({
          kind: CALL,
          target: { type: CALL_TARGET, id: reservation },
        }).items)
          tasks.completeTask(task.id, task.version, "Arandı");
        return viewOf(reservation);
      },
    }),
    // Looked at while the program is open: whom to call now, and whose call is no longer needed.
    "reservations.calls.scan": operation({
      input: z.object({}),
      write: true,
      run: () => {
        const now = wallNow(clock.now());
        const hours = settings.read(SETTING.callBefore) as number;
        const over = db
          .prepare(
            `SELECT t.id AS id, t.version AS version FROM reminder_task t
              JOIN restaurant_reservation r ON r.id = t.target_id
              WHERE t.kind = ? AND t.status = 'open' AND t.deleted_at IS NULL
                AND (r.status <> 'booked' OR r.starts_at < ? OR r.deleted_at IS NOT NULL)`
          )
          .all(CALL, now) as { id: string; version: number }[];
        for (const { id: task, version } of over)
          tasks.cancelTask(task as TaskId, version);
        const due = db
          .prepare(
            `SELECT r.id AS id, r.starts_at AS starts_at, r.created_at AS created_at,
                c.name AS name FROM restaurant_reservation r
              JOIN party_contact c ON c.id = r.contact_id
              WHERE r.deleted_at IS NULL AND r.status = 'booked'
                AND r.starts_at >= ? AND r.starts_at <= ?
                AND NOT EXISTS (SELECT 1 FROM reminder_task t WHERE t.kind = ?
                  AND t.target_id = r.id AND t.deleted_at IS NULL
                  AND (t.status = 'open' OR (t.status = 'done' AND t.due_date = substr(r.starts_at, 1, 10))))
              ORDER BY r.starts_at LIMIT ?`
          )
          .all(now, addMinutes(now, hours * 60), CALL, MOST_CALLS) as (Pick<
          Row,
          "created_at" | "id" | "starts_at"
        > & { readonly name: string })[];
        // Whoever booked within those hours has only just said that they are coming.
        const calls =
          hours === 0
            ? []
            : due.filter(
                ({ created_at, starts_at }) =>
                  addMinutes(wallNow(created_at), hours * 60) < starts_at
              );
        for (const { id: reservation, name, starts_at } of calls)
          tasks.addTask({
            kind: CALL,
            title: `${name}, ${starts_at.slice(11)}`,
            dueDate: starts_at.slice(0, 10),
            target: { type: CALL_TARGET, id: reservation },
          });
        return { opened: calls.length, closed: over.length };
      },
    }),
  });
};

export { reservationsModule };
