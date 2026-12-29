import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import {
  ONE,
  ORDER_KINDS,
  OUTPUT,
  qtyText,
  restaurantError,
} from "@handijitcom/engine-restaurant";
import type {
  LastOrder,
  OrderAnswer,
  OrderKind,
  RepeatAnswer,
} from "@handijitcom/engine-restaurant";
import { z } from "zod";

import { destination, nothing } from "../input";
import { IS_OPEN } from "../schema";
import type { RestaurantWorld } from "../world";

const id = z.string().min(1);
const note = z.string().trim().max(200);
const qty = z.number().int().min(1).max(100_000_000);
const kurus = z.number().int().min(0).max(100_000_000_000);
const course = z.number().int().min(0).max(3);
const reason = { reasonId: z.string(), note: note.optional() };
const part = { line: id, qty: qty.optional() };

const newOrder = z.object({
  kind: z.enum(ORDER_KINDS.map(({ value }) => value) as [OrderKind]),
  tableId: id.optional(),
  guests: z.number().int().min(1).max(999).nullable().optional(),
  waiterId: id.nullable().optional(),
  contactId: id.nullable().optional(),
  channel: z.string().trim().max(40).optional(),
  externalRef: z.string().trim().max(60).optional(),
  note: note.optional(),
  /** Where it is brought; only of an order that leaves the place. */
  delivery: z.object(destination).optional(),
});
/** A dish as it is asked for. */
const newLine = z.object({
  product: id,
  portion: id.optional(),
  options: z.array(id).max(60).optional(),
  choices: z
    .array(
      z.object({
        part: z.string(),
        product: id,
        options: z.array(id).max(60).optional(),
      })
    )
    .max(20)
    .optional(),
  qty: qty.optional(),
  note: note.optional(),
  course: course.optional(),
  held: z.boolean().optional(),
});

/** `orders`: the order from its first dish to the bill. */
const ordersModule = ({
  data,
  deliveries,
  operations,
  orders,
  outputs,
  payments,
}: RestaurantWorld): OperationTable => {
  const answer = (
    order: string,
    tickets: readonly string[] = []
  ): OrderAnswer => ({ order: orders.view(order), tickets });
  const opened = ({
    delivery = {},
    ...given
  }: z.infer<typeof newOrder>): string =>
    given.kind === "delivery" || given.kind === "pickup"
      ? deliveries.open(given, delivery)
      : orders.open(given);
  const ofLine = (line: string): string =>
    (
      data.db
        .prepare(
          "SELECT order_id AS id FROM restaurant_order_line WHERE id = ?"
        )
        .get(line) as { id: string } | undefined
    )?.id ?? "";
  return operationTable(operations, "orders", {
    "orders.get": operation({
      input: z.object({ order: id }),
      run: ({ order }) => orders.view(order),
    }),
    // The open orders that stand on no table: the counter's.
    "orders.active": operation({
      input: nothing,
      run: () =>
        (
          data.db
            .prepare(
              `SELECT id FROM restaurant_order WHERE ${IS_OPEN} AND deleted_at IS NULL
                AND kind IN ('counter','takeaway') ORDER BY opened_at, id`
            )
            .all() as { id: string }[]
        ).map((row) => orders.view(row.id)),
    }),
    // The first dish opens the order: a table that was only looked at has none.
    "orders.line.add": operation({
      input: z.object({
        order: id.nullable(),
        open: newOrder.optional(),
        line: newLine,
      }),
      undo: "Ürün ekleme",
      run: ({ line, open, order }) => {
        const to = order ?? opened(open ?? { kind: "counter" });
        orders.add(to, line);
        return answer(to);
      },
    }),
    // What the customer on the phone ordered last time.
    "orders.last": operation({
      input: z.object({ contact: id }),
      run: ({ contact }): LastOrder | null => {
        const last = orders.last(contact);
        return last === null
          ? null
          : {
              id: last.id,
              date: last.date,
              dishes: last.lines
                .filter(({ isFee, qty }) => !isFee && qty > 0)
                .map(
                  ({ name, portion, qty }) =>
                    `${qtyText(qty)} x ${[name, portion].filter(Boolean).join(" · ")}`
                ),
            };
      },
    }),
    "orders.repeat": operation({
      input: z.object({ order: id.nullable(), open: newOrder.optional() }),
      undo: "Son siparişi ekleme",
      run: ({ open, order }): RepeatAnswer => {
        const contact =
          order === null ? open?.contactId : orders.view(order).contactId;
        const last =
          typeof contact === "string"
            ? orders.last(contact, order ?? undefined)
            : null;
        if (last === null)
          throw restaurantError(
            "NOT_FOUND",
            "Bu müşterinin daha önce siparişi yok."
          );
        // A last order was found by whom the new one is for.
        const to = order ?? opened(open as z.infer<typeof newOrder>);
        const skipped = orders.repeat(to, last.id);
        return { ...answer(to), skipped };
      },
    }),
    "orders.line.change": operation({
      input: z.object({
        line: id,
        delta: z.number().int().optional(),
        note: note.optional(),
        course: course.optional(),
        held: z.boolean().optional(),
      }),
      undo: "Satır değişikliği",
      run: ({ line, ...to }) => {
        orders.change(line, to);
        return answer(ofLine(line));
      },
    }),
    "orders.line.drop": operation({
      input: z.object({ line: id }),
      undo: "Satır silme",
      run: ({ line }) => {
        const order = ofLine(line);
        orders.drop(line);
        return answer(order);
      },
    }),
    "orders.line.void": operation({
      input: z.object({ ...part, ...reason }),
      write: true,
      run: ({ line, qty: taken, ...given }) =>
        answer(ofLine(line), orders.voidLine({ line, qty: taken }, given)),
    }),
    "orders.line.comp": operation({
      input: z.object({
        ...part,
        reason: z.object(reason).nullable(),
      }),
      write: true,
      run: ({ line, qty: given, reason: why }) => {
        orders.comp({ line, qty: given }, why);
        return answer(ofLine(line));
      },
    }),
    "orders.line.price": operation({
      input: z.object({ line: id, unitPrice: kurus, ...reason }),
      write: true,
      run: ({ line, unitPrice, ...given }) => {
        orders.price(line, unitPrice, given);
        return answer(ofLine(line));
      },
    }),
    "orders.discount": operation({
      input: z.object({
        order: id,
        lines: z.array(id).min(1).nullable(),
        percent: z.number().int().min(0).max(ONE).optional(),
        amount: kurus.optional(),
        reason: z.object(reason).nullable(),
      }),
      write: true,
      run: ({ amount = 0, lines, order, percent, reason: why }) => {
        orders.discount(
          order,
          lines,
          percent === undefined ? { amount } : { percent },
          why
        );
        return answer(order);
      },
    }),
    // Off the whole order: a share is worked out again as its lines change.
    "orders.off": operation({
      input: z.object({
        order: id,
        off: z
          .union([
            z.object({ rate: z.number().int().min(1).max(ONE) }),
            z.object({ amount: kurus.min(1) }),
          ])
          .nullable(),
        reason: z.object(reason).nullable().default(null),
      }),
      write: true,
      run: ({ off, order, reason: why }) => {
        orders.off(order, off, why);
        return answer(order);
      },
    }),
    "orders.send": operation({
      input: z.object({ order: id, course: course.optional() }),
      write: true,
      run: ({ course: held, order }) => answer(order, orders.send(order, held)),
    }),
    "orders.update": operation({
      input: z.object({
        order: id,
        guests: z.number().int().min(1).max(999).nullable().optional(),
        waiterId: id.nullable().optional(),
        contactId: id.nullable().optional(),
        note: note.optional(),
      }),
      undo: "Adisyon bilgileri",
      run: ({ contactId, guests, note: said, order, waiterId }) => {
        if (contactId !== undefined && deliveries.of(order) !== null)
          throw restaurantError(
            "WRONG_STATUS",
            "Paket siparişin müşterisi değişmez; siparişi iptal edip yenisini açın.",
            "contactId"
          );
        orders.update(order, {
          ...(guests === undefined ? {} : { guests }),
          ...(waiterId === undefined ? {} : { waiter_id: waiterId }),
          ...(contactId === undefined ? {} : { contact_id: contactId }),
          ...(said === undefined ? {} : { note: said }),
        });
        return answer(order);
      },
    }),
    "orders.move-table": operation({
      input: z.object({ order: id, table: id }),
      write: true,
      run: ({ order, table }) => answer(order, orders.moveTable(order, table)),
    }),
    "orders.merge": operation({
      input: z.object({ from: id, into: id }),
      write: true,
      run: ({ from, into }) => answer(into, orders.merge(from, into)),
    }),
    "orders.move-lines": operation({
      input: z.object({
        order: id,
        lines: z.array(z.object(part)).min(1).max(500),
        toOrder: id.optional(),
        toTable: id.optional(),
      }),
      write: true,
      run: ({ lines, order, toOrder, toTable = "" }) =>
        answer(
          orders.moveLines(
            order,
            lines,
            toOrder === undefined ? { table: toTable } : { order: toOrder }
          )
        ),
    }),
    "orders.cancel": operation({
      input: z.object({
        order: id,
        /** Whether what took materials was made; asked for only then. */
        isPrepared: z.boolean().optional(),
        reasonId: z.string().optional(),
        note: note.optional(),
        /** What becomes of what was paid. */
        money: z.enum(["returned", "kept"]).optional(),
        /** Whose account it stays on; default the order's own customer. */
        contactId: id.nullable().optional(),
      }),
      write: true,
      run: ({ order, ...given }) => {
        const { receipts, tickets } = payments.cancel(order, given);
        for (const record of receipts)
          outputs.render({ output: OUTPUT.receipt, record });
        return answer(order, tickets);
      },
    }),
    "orders.cancel.reverse": operation({
      input: z.object({ order: id }),
      write: true,
      run: ({ order }) => answer(order, payments.uncancel(order)),
    }),
  });
};

export { newLine, ordersModule };
