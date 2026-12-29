import type { JsonValue } from "@handijitcom/data";
import { createStore } from "@handijitcom/data/sqlite";
import type { DataContext } from "@handijitcom/data/sqlite";
import { allocate } from "@handijitcom/decimal";
import { isEngineError } from "@handijitcom/engine-kit";
import { createDailyCounter } from "@handijitcom/engine-kit/sqlite";
import {
  amountOf,
  FEE_NAME,
  ONE,
  restaurantError,
  shareOf,
} from "@handijitcom/engine-restaurant";
import type {
  ChosenOption,
  OrderKind,
  OrderOff,
  OrderStatus,
  OrderView,
  Portion,
  PrepStatus,
  SaleCard,
  StockEffect,
} from "@handijitcom/engine-restaurant";

import type { Audit, GivenReason } from "./audit";
import type { BusinessDays } from "./business-day";
import { FLAG } from "./campaigns";
import type { Campaigns, Off } from "./campaigns";
import type { Catalog } from "./catalog";
import { tableInUse } from "./names";
import { createOrderView, offOf } from "./order-view";
import type { LineRow, OrderRow } from "./order-view";
import type { KitchenLine, Tickets } from "./tickets";
import { RESTAURANT_TABLE } from "./schema";

type OrderTableRow = {
  readonly id: string;
  readonly version: number;
  readonly order_id: string;
  readonly table_id: string;
};
/** What a new order is opened with. */
type NewOrder = {
  readonly kind: OrderKind;
  readonly tableId?: string | undefined;
  readonly guests?: number | null | undefined;
  readonly waiterId?: string | null | undefined;
  readonly contactId?: string | null | undefined;
  readonly channel?: string | undefined;
  readonly externalRef?: string | undefined;
  readonly note?: string | undefined;
};
/** A dish chosen: its portion, its options and, of a menu, what was chosen in each part. */
type NewLine = {
  readonly product: string;
  readonly portion?: string | undefined;
  readonly options?: readonly string[] | undefined;
  readonly choices?:
    | readonly {
        readonly part: string;
        readonly product: string;
        readonly options?: readonly string[] | undefined;
      }[]
    | undefined;
  readonly qty?: number | undefined;
  readonly note?: string | undefined;
  readonly course?: number | undefined;
  readonly held?: boolean | undefined;
};
type LinePart = { readonly line: string; readonly qty?: number | undefined };

/** What becomes of a line, told to the modules that follow it (the stock, the stamps). */
type LineEvent =
  | { readonly type: "restaurant.line.sent"; readonly lineId: string }
  | {
      readonly type: "restaurant.line.voided";
      readonly lineId: string;
      /** The line written against it. */
      readonly voidId: string;
      /** How much of it is taken back, and what becomes of its materials. */
      readonly qty: number;
      readonly stockEffect: StockEffect;
    }
  /** What was taken back of a line stands after all: the line written against it is gone. */
  | {
      readonly type: "restaurant.line.unvoided";
      readonly lineId: string;
      readonly voidId: string;
    }
  /** A line that was dropped with its order is there again. */
  | { readonly type: "restaurant.line.restored"; readonly lineId: string }
  /** A part of a line became a line of its own. */
  | {
      readonly type: "restaurant.line.split";
      readonly lineId: string;
      readonly intoId: string;
      readonly qty: number;
      /** How much the line had before. */
      readonly of: number;
    }
  /** A line that was never sent is gone. */
  | { readonly type: "restaurant.line.dropped"; readonly lineId: string }
  /** A line given free is asked for after all. */
  | { readonly type: "restaurant.line.charged"; readonly lineId: string }
  | { readonly type: "restaurant.order.paid"; readonly orderId: string };

type Orders = {
  readonly view: (order: string) => OrderView;
  readonly open: (given: NewOrder) => string;
  readonly add: (order: string, line: NewLine) => string;
  /** Adds a dish that is earned and not paid for; `why` is written down. */
  readonly gift: (order: string, line: NewLine, why: string) => string;
  /** The order the same customer gave before this one; null when there is none. */
  readonly last: (contact: string, before?: string) => OrderView | null;
  /** Adds the dishes of another order as they are sold today; answers the names of the rest. */
  readonly repeat: (order: string, from: string) => readonly string[];
  readonly change: (
    line: string,
    to: {
      readonly delta?: number | undefined;
      readonly note?: string | undefined;
      readonly course?: number | undefined;
      readonly held?: boolean | undefined;
    }
  ) => void;
  /** Takes out a line that was not sent; an order left with nothing is not kept. */
  readonly drop: (line: string) => void;
  /** Sends what is not held; `course`: what was held for that course. */
  readonly send: (order: string, course?: number) => readonly string[];
  readonly voidLine: (part: LinePart, given: GivenReason) => readonly string[];
  readonly comp: (part: LinePart, given: GivenReason | null) => void;
  readonly discount: (
    order: string,
    lines: readonly string[] | null,
    of: { readonly percent: number } | { readonly amount: number },
    given: GivenReason | null
  ) => void;
  /** Takes a share or an amount off the whole order; null takes the discount away. */
  readonly off: (
    order: string,
    off: OrderOff | null,
    given: GivenReason | null
  ) => void;
  readonly price: (line: string, unitPrice: number, given: GivenReason) => void;
  readonly moveTable: (order: string, table: string) => readonly string[];
  readonly merge: (from: string, into: string) => readonly string[];
  readonly moveLines: (
    order: string,
    parts: readonly LinePart[],
    to: { readonly order: string } | { readonly table: string }
  ) => string;
  /** Whether what was sent of it took materials from the stock. */
  readonly hasTaken: (order: string) => boolean;
  /**
   * What took materials says whether it was made (`isPrepared`): then they are thrown away, else
   * they go back. `giveBack` returns what was paid, once the cancellation is written down.
   */
  readonly cancel: (
    order: string,
    given: Partial<GivenReason> & { readonly isPrepared?: boolean | undefined },
    giveBack: () => void
  ) => readonly string[];
  /** When an order was cancelled, if it may be opened again; null when it may not. */
  readonly cancelledAt: (order: string) => string | null;
  /** Opens a cancelled order of the open day again, on its table and with its lines. */
  readonly uncancel: (order: string) => readonly string[];
  /** Closes an order that is paid; its tables are free. */
  readonly settle: (order: string) => void;
  /** How much of each line of a paid order may still be given back. */
  readonly returnable: (order: string) => Readonly<Record<string, number>>;
  /** Writes what is given back of a paid order as an order of the open day. */
  readonly refund: (
    order: string,
    parts: readonly LinePart[],
    given: GivenReason
  ) => string;
  /** Takes a refund of the open day back: what came back is sold again. */
  readonly unrefund: (refund: string) => void;
  /** What is asked for bringing it, as a line of its own; 0 takes the line away. */
  readonly setFee: (order: string, amount: number) => void;
  /** Puts one more table to an order that stands on one. */
  readonly join: (order: string, table: string) => void;
  readonly mark: (lines: readonly string[], status: PrepStatus) => void;
  readonly update: (
    order: string,
    to: Partial<
      Pick<OrderRow, "contact_id" | "guests" | "note" | "status" | "waiter_id">
    >
  ) => void;
  /** Says whose a paid order is, when nobody was written on it: whom its invoice is written to. */
  readonly nameCustomer: (
    order: string,
    contact: string,
    invoice: string
  ) => void;
  /**
   * Takes the customer an invoice brought off its order and the order's refunds, when the invoice
   * is cancelled: not one who has a debt or stamps of them by then.
   */
  readonly unnameCustomer: (order: string, invoice: string) => void;
};

/** Where the line of the fee stands among the others. */
const FEE_SORT = 100_000;
/** A line nothing is taken off. */
const NO_OFF = Object.freeze({
  discount: 0,
  campaign_amount: 0,
  order_off: 0,
});
const NOT_FOUND = "Adisyon bulunamadı.";
const CLOSED = "Adisyon kapanmış; değiştirilemez.";
const OFF_CLOSED: Readonly<Partial<Record<OrderStatus, string>>> = {
  paid: "Ödenmiş siparişin iskontosu değişmez. Önce ödemeyi geri alın ya da iade yapın.",
  cancelled: "İptal edilmiş siparişin iskontosu değişmez.",
};
const DAY_CLOSED = "Bu günün sonu alındı; kapanmış gün değişmez.";
const LEAVES = "Paket sipariş masaya ya da başka siparişe taşınmaz.";

/** The order's money and its way: every change of an order and its lines is made here. */
const createOrders = (
  data: DataContext,
  {
    audit,
    campaigns,
    catalog,
    days,
    emit,
    feeRate,
    now,
    tickets,
  }: {
    readonly audit: Audit;
    readonly campaigns: Campaigns;
    readonly catalog: Catalog;
    readonly days: BusinessDays;
    readonly emit: (event: LineEvent) => void;
    /** The VAT of bringing (`Pct2`): it follows what is brought. */
    readonly feeRate: () => number;
    readonly now: () => string;
    readonly tickets: Tickets;
  }
): Orders => {
  const { db } = data;
  const orders = createStore<OrderRow>(data, RESTAURANT_TABLE.order);
  const seats = createStore<OrderTableRow>(data, RESTAURANT_TABLE.order_table);
  const lineStore = createStore<LineRow>(data, RESTAURANT_TABLE.order_line);
  // The store answers a row as the file keeps it.
  const decode = (row: LineRow): LineRow => ({
    ...row,
    is_alcohol: Boolean(row.is_alcohol),
    is_comp: Boolean(row.is_comp),
    held: Boolean(row.held),
    options_json: JSON.parse(
      row.options_json as unknown as string
    ) as LineRow["options_json"],
  });
  const lines = {
    ...lineStore,
    get: (id: string): LineRow | undefined => {
      const row = lineStore.get(id);
      return row === undefined ? undefined : decode(row);
    },
    list: (query: Parameters<typeof lineStore.list>[0]): readonly LineRow[] =>
      lineStore.list(query).map(decode),
  };
  const counter = createDailyCounter(data, {
    key: "restaurant.order",
    today: () => days.need().date,
  });

  const isDayOver = db.prepare(
    `SELECT 1 FROM restaurant_order o JOIN restaurant_business_day d ON d.id = o.business_day_id
      WHERE o.id = ? AND d.status = 'closed'`
  );
  const lastCancel = db.prepare(
    `SELECT created_at AS at, amount FROM restaurant_audit_event
      WHERE order_id = ? AND action = 'cancel' AND amount >= 0 ORDER BY at DESC, created_at DESC, id DESC LIMIT 1`
  );
  /** What went with a cancelled order: what was taken back of its lines, and those dropped. */
  const rowsSince = {
    voided: db.prepare(
      `SELECT id FROM restaurant_order_line
        WHERE order_id = ? AND created_at >= ? AND void_of_id IS NOT NULL AND deleted_at IS NULL ORDER BY sort, id`
    ),
    dropped: db.prepare(
      `SELECT id, version FROM restaurant_order_line
        WHERE order_id = ? AND deleted_at >= ? AND void_of_id IS NULL ORDER BY sort, id`
    ),
  };
  const read = createOrderView(data);
  const orderOf = (id: string): OrderRow => {
    const order = orders.get(id);
    if (order === undefined) throw restaurantError("NOT_FOUND", NOT_FOUND);
    return order;
  };
  /** An order that may still change; one whose bill was asked for is open again by it (S14). */
  const editable = (id: string): OrderRow => {
    const order = orderOf(id);
    if (order.status !== "open" && order.status !== "bill_requested")
      throw restaurantError("WRONG_STATUS", CLOSED);
    return order;
  };
  /** The cancellation of an order that may still be taken back: its day is open. */
  const cancellationOf = (
    id: string
  ): { readonly at: string; readonly amount: number } | null => {
    const { refund_of_id, status } = orderOf(id);
    if (
      status !== "cancelled" ||
      refund_of_id !== null ||
      isDayOver.get(id) !== undefined
    )
      return null;
    // One its last dish left has none: nothing is there to open.
    return (lastCancel.get(id) ?? null) as {
      readonly at: string;
      readonly amount: number;
    } | null;
  };
  const reopen = (order: OrderRow): void => {
    if (order.status !== "bill_requested") return;
    orders.update(order.id, order.version, { status: "open" });
    audit.write({
      action: "reopen_bill",
      orderId: order.id,
      staffId: order.waiter_id,
    });
  };
  /** What was paid stays covered: a change may not take the total under it. */
  const covered = (id: string): void => {
    if (view(id).due < 0)
      throw restaurantError(
        "CONFLICT",
        "Alınan ödeme kalan tutardan fazla olur. Önce işlemlerden “Alınan ödemeler”i açıp ödemeyi geri alın."
      );
  };
  const lineOf = (id: string): LineRow => {
    const line = lines.get(id);
    if (
      line === undefined ||
      line.void_of_id !== null ||
      line.menu_line_id !== null
    )
      throw restaurantError("NOT_FOUND", "Satır bulunamadı.");
    return line;
  };
  /** A line of the menu: what is asked for bringing changes with the delivery. */
  const dishOf = (id: string): LineRow => {
    const line = lineOf(id);
    if (line.product_id === null)
      throw restaurantError(
        "WRONG_STATUS",
        "Teslimat ücreti, teslimat bilgilerinden değiştirilir."
      );
    return line;
  };
  /** An order whose place in the house may change. */
  const atPlace = (id: string): OrderRow => {
    const order = editable(id);
    if (order.kind === "delivery" || order.kind === "pickup")
      throw restaurantError("WRONG_STATUS", LEAVES);
    return order;
  };
  const allOf = (order: string): readonly LineRow[] =>
    lines.list({
      where: "order_id = ?",
      params: [order],
      orderBy: "sort, created_at, id",
    });
  const partsOf = (line: string): readonly LineRow[] =>
    lines.list({
      where: "menu_line_id = ? AND void_of_id IS NULL",
      params: [line],
      orderBy: "sort, id",
    });
  const voidsOf = (line: string): readonly LineRow[] =>
    lines.list({ where: "void_of_id = ?", params: [line] });
  /** What is left of a line after what was taken back of it. */
  const leftOf = (
    line: LineRow
  ): Pick<
    LineRow,
    "amount" | "campaign_amount" | "discount" | "order_off" | "qty"
  > => {
    const taken = voidsOf(line.id);
    const sum = (
      of: "amount" | "campaign_amount" | "discount" | "order_off" | "qty"
    ): number => taken.reduce((total, each) => total + each[of], line[of]);
    return {
      qty: sum("qty"),
      amount: sum("amount"),
      discount: sum("discount"),
      campaign_amount: sum("campaign_amount"),
      order_off: sum("order_off"),
    };
  };
  const patch = (line: LineRow, values: Partial<LineRow>): void => {
    lines.update(line.id, line.version, values);
  };
  /** Writes a line's discount on what is left of it: what was taken back gives its share up. */
  const putOff = (
    line: LineRow,
    own: number,
    campaign: Off | undefined,
    orderOff: number
  ): void => {
    for (const taken of voidsOf(line.id)) patch(taken, NO_OFF);
    const amount = campaign?.amount ?? 0;
    patch(line, {
      discount: own + amount + orderOff,
      order_off: orderOff,
      campaign_id: campaign?.id ?? null,
      campaign: campaign?.name ?? "",
      campaign_amount: amount,
    });
  };
  /** The part of each line, by what it is worth, of what is taken off the whole order. */
  const partsOff = (
    off: OrderOff | null,
    worths: readonly number[]
  ): readonly number[] => {
    const whole = worths.reduce((sum, worth) => sum + worth, 0);
    if (off === null || whole === 0) return worths.map(() => 0);
    return allocate(
      "rate" in off
        ? shareOf(whole, off.rate, ONE)
        : Math.min(whole, off.amount),
      worths,
      "largestShare"
    );
  };
  const cardOf = db.prepare(
    `SELECT p.group_id AS groupId, f.has_portions AS hasPortions FROM product_product p
      JOIN restaurant_product_profile f ON f.product_id = p.id AND f.deleted_at IS NULL WHERE p.id = ?`
  );
  /**
   * Counts the campaigns of an order again, then what is taken off the whole of it: what two for one
   * takes off, and what a share comes to, change with every line.
   */
  const reprice = (order: string): void => {
    const all = allOf(order).filter(
      (line) => line.void_of_id === null && line.menu_line_id === null
    );
    const rows = all.filter(({ product_id }) => product_id !== null);
    const off = campaigns.of(
      rows
        // A price given by hand and what is given free are out of every campaign.
        .filter((line) => !line.is_comp && line.unit_price === line.list_price)
        .flatMap((line) => {
          const { qty } = leftOf(line);
          if (qty === 0) return [];
          const product = line.product_id as string;
          const { groupId, hasPortions } = cardOf.get(product) as {
            groupId: string;
            hasPortions: number;
          };
          return [
            {
              id: line.id,
              product,
              groupId,
              flags: [
                ...(line.is_alcohol ? [FLAG.alcohol] : []),
                ...(hasPortions === 1 ? [FLAG.portions] : []),
              ],
              orderedAt: line.ordered_at,
              qty,
              // An option that makes it cheaper leaves less to take off.
              amount: amountOf(qty, Math.min(line.base_price, line.list_price)),
            },
          ];
        })
    );
    const kept = all.map((line) => {
      const { amount, ...before } = leftOf(line);
      const campaign = off.get(line.id);
      const ofCampaign = campaign?.amount ?? 0;
      const own = Math.min(
        before.discount - before.campaign_amount - before.order_off,
        amount - ofCampaign
      );
      return {
        line,
        before,
        campaign,
        own,
        // What is given free has nothing to take off.
        worth: line.is_comp ? 0 : amount - ofCampaign - own,
      };
    });
    const parts = partsOff(
      offOf(orderOf(order)),
      kept.map(({ worth }) => worth)
    );
    for (const [index, { before, campaign, line, own }] of kept.entries()) {
      const orderOff = parts[index] as number;
      if (
        (campaign?.id ?? null) !== line.campaign_id ||
        (campaign?.amount ?? 0) !== before.campaign_amount ||
        orderOff !== before.order_off ||
        own + (campaign?.amount ?? 0) + orderOff !== before.discount
      )
        putOff(line, own, campaign, orderOff);
    }
  };
  /**
   * Lines leave their order with the discount they have of it, as one of their own; where the same
   * share is taken off the whole already, that share stands for it.
   */
  const carryOff = (
    rows: readonly LineRow[],
    from: OrderRow,
    into: OrderRow
  ): void => {
    const isSame = from.off_rate !== null && from.off_rate === into.off_rate;
    for (const row of rows)
      if (row.order_off !== 0)
        patch(lines.get(row.id) as LineRow, {
          discount: isSame ? row.discount - row.order_off : row.discount,
          order_off: 0,
        });
  };
  const dropRow = (line: LineRow): void => {
    lines.remove(line.id, line.version);
    emit({ type: "restaurant.line.dropped", lineId: line.id });
  };
  const nextSort = (order: string): number =>
    (
      db
        .prepare(
          `SELECT COALESCE(MAX(sort), 0) + 1 AS next FROM restaurant_order_line
            WHERE order_id = ? AND product_id IS NOT NULL`
        )
        .get(order) as { next: number }
    ).next;

  const openOn = (table: string): string | null =>
    (
      db
        .prepare(
          `SELECT order_id AS id FROM restaurant_order_table
            WHERE table_id = ? AND released_at IS NULL AND deleted_at IS NULL`
        )
        .get(table) as { id: string } | undefined
    )?.id ?? null;
  const seat = (order: string, table: string): void => {
    tableInUse(data, table);
    if (openOn(table) !== null)
      throw restaurantError(
        "CONFLICT",
        "Bu masada açık adisyon var. İkisini bir yapmak için “Birleştir”i kullanın.",
        "table"
      );
    seats.insert({ order_id: order, table_id: table, joined_at: now() });
  };
  const seatsOf = (order: string): readonly OrderTableRow[] =>
    seats.list({
      where: "order_id = ? AND released_at IS NULL",
      params: [order],
    });
  const release = (order: string, at: string): void => {
    for (const { id, version } of seatsOf(order))
      seats.update(id, version, { released_at: at } as never);
  };
  const close = (
    { id, version }: OrderRow,
    status: OrderStatus,
    values: Partial<OrderRow> = {}
  ): void => {
    const at = now();
    release(id, at);
    orders.update(id, version, { status, closed_at: at, ...values });
  };

  const view: Orders["view"] = (id) => read(orderOf(id), allOf(id));

  /** The options chosen, each of the product's own groups asked as often as it wants. */
  const optionsOf = (
    card: SaleCard,
    chosen: readonly string[]
  ): readonly ChosenOption[] => {
    const known = new Set(
      card.optionGroups.flatMap(({ options }) => options.map(({ id }) => id))
    );
    if (chosen.some((id) => !known.has(id)))
      throw restaurantError("INVALID", "Seçenek bu üründe yok.", "options");
    return card.optionGroups.flatMap(({ max, min, name, options }) => {
      const picked = options.filter(({ id }) => chosen.includes(id));
      if (picked.length < min)
        throw restaurantError(
          "INVALID",
          `“${name}” için en az ${String(min)} seçim yapın.`,
          "options"
        );
      if (picked.length > max)
        throw restaurantError(
          "INVALID",
          `“${name}” için en çok ${String(max)} seçim yapılır.`,
          "options"
        );
      return picked;
    });
  };
  const deltaOf = (options: readonly ChosenOption[]): number =>
    options.reduce((sum, { priceDelta }) => sum + priceDelta, 0);
  const onSale = (product: string): SaleCard => {
    const card = catalog.card(product);
    if (card.isSoldOut)
      throw restaurantError("BLOCKED", `${card.name} bugün için tükendi.`);
    return card;
  };
  const saidOnce = (options: readonly ChosenOption[]): string =>
    options.map(({ id }) => id).join();

  const put = (id: string, given: NewLine, isGift: boolean): string => {
    const order = editable(id);
    const card = onSale(given.product);
    const portion =
      given.portion === undefined
        ? card.portions[0]
        : card.portions.find((each) => each.id === given.portion);
    if (portion === undefined)
      throw restaurantError("INVALID", "Porsiyon bu üründe yok.", "portion");
    const options = optionsOf(card, given.options ?? []);
    const choices = card.parts.map((part) => {
      const chosen = (given.choices ?? []).find(
        (choice) => choice.part === part.name
      );
      // A part with one product needs no choice.
      const product =
        part.products.length === 1
          ? part.products[0]
          : part.products.find((each) => each.id === chosen?.product);
      if (product === undefined)
        throw restaurantError(
          "INVALID",
          `“${part.name}” için bir ürün seçin.`,
          "choices"
        );
      const dish = onSale(product.id);
      return {
        part: part.name,
        extra: product.extra,
        dish,
        options: optionsOf(dish, chosen?.options ?? []),
      };
    });
    const unitPrice =
      portion.price +
      deltaOf(options) +
      choices.reduce(
        (sum, each) => sum + each.extra + deltaOf(each.options),
        0
      );
    if (unitPrice < 0)
      throw restaurantError("INVALID", "Fiyat sıfırın altına inemez.");
    reopen(order);
    const at = now();
    const qty = given.qty ?? ONE;
    const note = (given.note ?? "").trim();
    const isServed = order.kind === "table";
    const course = given.course ?? (isServed ? card.course : 0);
    // Its course is said on the slip. Only what the waiter chose to hold stays back.
    const held = given.held ?? false;
    // The same dish again is one more of the line that still waits.
    const same = allOf(id).find(
      (line) =>
        choices.length === 0 &&
        !isGift &&
        line.prep_status === "draft" &&
        line.product_id === card.id &&
        line.portion_id === portion.id &&
        line.unit_price === unitPrice &&
        line.note === note &&
        line.course === course &&
        line.held === held &&
        !line.is_comp &&
        line.discount === line.campaign_amount + line.order_off &&
        saidOnce(line.options_json) === saidOnce(options) &&
        campaigns.isSame(line.ordered_at, at)
    );
    if (same !== undefined) {
      patch(same, {
        qty: same.qty + qty,
        amount: amountOf(same.qty + qty, unitPrice),
      });
      reprice(id);
      return same.id;
    }
    const sort = nextSort(id);
    const { id: line } = lines.insert({
      order_id: id,
      sort,
      product_id: card.id,
      portion_id: portion.id,
      name: card.name,
      portion: portion.name,
      kitchen_name: card.kitchenName,
      // A menu's own line goes nowhere: its dishes do.
      station_id: card.isMenu ? null : card.stationId,
      tax_rate: card.vatRate,
      is_alcohol: card.isAlcohol,
      options_json: options as unknown as JsonValue,
      qty,
      base_price: portion.price,
      list_price: unitPrice,
      unit_price: unitPrice,
      amount: amountOf(qty, unitPrice),
      ...NO_OFF,
      is_comp: isGift,
      note,
      course,
      held,
      ordered_at: at,
    });
    for (const [index, { dish, options: picked, part }] of choices.entries()) {
      // A menu has a dish in its first portion.
      const portion = dish.portions[0] as Portion;
      lines.insert({
        order_id: id,
        sort: sort + index + 1,
        product_id: dish.id,
        portion_id: portion.id,
        name: dish.name,
        portion: portion.name,
        kitchen_name: dish.kitchenName,
        station_id: dish.stationId,
        tax_rate: card.vatRate,
        options_json: picked as unknown as JsonValue,
        menu_line_id: line,
        part,
        qty,
        base_price: 0,
        list_price: 0,
        unit_price: 0,
        amount: 0,
        ...NO_OFF,
        note,
        course,
        held,
        ordered_at: at,
      });
    }
    reprice(id);
    return line;
  };

  /**
   * The line with just that much on it: the whole one, or a new one split off with its share of the
   * discount and as far on its way.
   */
  const portionOff = (line: LineRow, asked: number | undefined): LineRow => {
    const left = leftOf(line);
    const qty = asked ?? left.qty;
    if (qty < 1 || qty > left.qty)
      throw restaurantError("INVALID", "Satırda bu kadar ürün kalmadı.", "qty");
    if (qty === left.qty) return line;
    const discount = shareOf(left.discount, qty, left.qty);
    const campaign_amount = shareOf(left.campaign_amount, qty, left.qty);
    const order_off = shareOf(left.order_off, qty, left.qty);
    const copyOf = (row: LineRow): Partial<LineRow> =>
      Object.fromEntries(
        Object.keys(RESTAURANT_TABLE.order_line.columns).map((key) => [
          key,
          row[key as keyof LineRow],
        ])
      );
    const { id } = lines.insert({
      ...copyOf(line),
      qty,
      amount: amountOf(qty, line.unit_price),
      discount,
      campaign_amount,
      order_off,
    } as never);
    patch(line, {
      qty: line.qty - qty,
      amount: amountOf(line.qty - qty, line.unit_price),
      discount: line.discount - discount,
      campaign_amount: line.campaign_amount - campaign_amount,
      order_off: line.order_off - order_off,
    });
    const told = (row: LineRow, intoId: string): void => {
      emit({
        type: "restaurant.line.split",
        lineId: row.id,
        intoId,
        qty,
        of: row.qty,
      });
    };
    told(line, id);
    for (const part of partsOf(line.id)) {
      const copy = lines.insert({
        ...copyOf(part),
        menu_line_id: id,
        qty,
      } as never);
      patch(part, { qty: part.qty - qty });
      told(part, copy.id);
    }
    return lineOf(id);
  };

  const toKitchen = (line: LineRow, qty: number): KitchenLine => ({
    lineId: line.id,
    stationId: line.station_id as string,
    name: line.kitchen_name,
    portion: line.portion,
    qty: Math.abs(qty),
    options: line.options_json.map(({ effect, kitchenLabel }) => ({
      label: kitchenLabel,
      isRemoved: effect === "remove",
    })),
    note: line.note,
    course: line.course,
  });
  const withStation = (rows: readonly LineRow[]): readonly LineRow[] =>
    rows.filter(({ station_id }) => station_id !== null);
  const headOf = (id: string) => {
    const { guests, kind, name, no, note, waiterName } = view(id);
    return { orderId: id, name, no, kind, guests, waiter: waiterName, note };
  };

  const targetOf = db.prepare(
    "SELECT target_min AS target FROM restaurant_station WHERE id = ?"
  );
  const send: Orders["send"] = (id, course) => {
    editable(id);
    const at = now();
    const waiting = allOf(id).filter(
      (line) =>
        line.prep_status === "draft" &&
        (course === undefined
          ? !line.held
          : line.held && line.course === course)
    );
    if (waiting.length === 0)
      throw restaurantError("CONFLICT", "Gönderilecek yeni ürün yok.");
    for (const line of waiting) {
      patch(line, {
        // What is made nowhere is given at once.
        prep_status: line.station_id === null ? "served" : "sent",
        sent_at: at,
        held: false,
        ...(line.station_id === null
          ? { served_at: at }
          : {
              target_min: (
                targetOf.get(line.station_id) as { target: number | null }
              ).target,
            }),
      });
      emit({ type: "restaurant.line.sent", lineId: line.id });
    }
    return tickets.write(
      course === undefined ? "new" : "fire",
      headOf(id),
      withStation(waiting).map((line) => toKitchen(line, line.qty))
    );
  };

  /** The rows that take a sent line, and a menu's dishes with it, back. */
  const takeBack = (
    line: LineRow,
    qty: number,
    reason: {
      readonly id: string | null;
      readonly stockEffect: StockEffect;
    },
    /** The order it is written on, when that is not the line's own. */
    into?: string
  ): readonly KitchenLine[] => {
    const back = (row: LineRow): void => {
      // The last of it takes what is left to the kuruş.
      const left = leftOf(row);
      const { id: voidId } = lines.insert({
        order_id: into ?? row.order_id,
        sort: row.sort,
        product_id: row.product_id,
        portion_id: row.portion_id,
        name: row.name,
        portion: row.portion,
        kitchen_name: row.kitchen_name,
        station_id: row.station_id,
        tax_rate: row.tax_rate,
        is_alcohol: row.is_alcohol,
        options_json: row.options_json as unknown as JsonValue,
        menu_line_id: row.menu_line_id,
        part: row.part,
        base_price: row.base_price,
        list_price: row.list_price,
        unit_price: row.unit_price,
        is_comp: row.is_comp,
        course: row.course,
        ordered_at: now(),
        prep_status: "served",
        sent_at: now(),
        qty: -qty,
        amount: 0 - shareOf(left.amount, qty, left.qty),
        discount: 0 - shareOf(left.discount, qty, left.qty),
        campaign_id: row.campaign_id,
        campaign: row.campaign,
        campaign_amount: 0 - shareOf(left.campaign_amount, qty, left.qty),
        order_off: 0 - shareOf(left.order_off, qty, left.qty),
        void_of_id: row.id,
        reason_id: reason.id,
      });
      emit({
        type: "restaurant.line.voided",
        lineId: row.id,
        voidId,
        qty,
        stockEffect: reason.stockEffect,
      });
    };
    const whole = [line, ...partsOf(line.id)];
    for (const row of whole) back(row);
    return withStation(whole).map((row) => toKitchen(row, qty));
  };

  const taken = db.prepare(
    `SELECT 1 FROM restaurant_consumption k JOIN restaurant_order_line l ON l.id = k.order_line_id
      WHERE l.order_id = ? AND l.deleted_at IS NULL AND k.deleted_at IS NULL
      GROUP BY k.order_line_id HAVING SUM(k.qty) <> 0 LIMIT 1`
  );
  const hasTaken: Orders["hasTaken"] = (id) => taken.get(id) !== undefined;

  /** Lets what was taken back stand again. */
  const putBack = (taken: LineRow): void => {
    lines.remove(taken.id, taken.version);
    emit({
      type: "restaurant.line.unvoided",
      lineId: taken.void_of_id as string,
      voidId: taken.id,
    });
  };

  const voidLine: Orders["voidLine"] = ({ line: id, qty }, given) => {
    const line = dishOf(id);
    const order = editable(line.order_id);
    if (line.prep_status === "draft")
      throw restaurantError(
        "WRONG_STATUS",
        "Gönderilmemiş satır doğrudan silinir."
      );
    const reason = audit.reasonOf("void", given);
    const left = leftOf(line).qty;
    const taken = qty ?? left;
    if (left === 0 || taken < 1 || taken > left)
      throw restaurantError("INVALID", "Satırda bu kadar ürün kalmadı.", "qty");
    const head = headOf(order.id);
    const gone = takeBack(line, taken, reason);
    audit.write({
      action: "void",
      orderId: order.id,
      lineId: id,
      amount: amountOf(taken, line.unit_price),
      reason,
      note: given.note,
      staffId: order.waiter_id,
    });
    reprice(order.id);
    covered(order.id);
    return tickets.write("void", head, gone);
  };

  const merge: Orders["merge"] = (fromId, intoId) => {
    if (fromId === intoId)
      throw restaurantError("INVALID", "Başka bir adisyon seçin.", "into");
    const from = atPlace(fromId);
    const into = atPlace(intoId);
    if (view(fromId).paid !== 0)
      throw restaurantError(
        "CONFLICT",
        "Ödeme alınmış sipariş başka siparişe eklenmez. Ötekini bu siparişe ekleyin ya da işlemlerden “Alınan ödemeler”i açıp ödemeyi geri alın."
      );
    const before = headOf(fromId);
    const at = now();
    const tables = seatsOf(fromId).map(({ table_id }) => table_id);
    const shift = nextSort(intoId);
    const moved = allOf(fromId);
    for (const line of moved)
      patch(line, { order_id: intoId, sort: line.sort + shift });
    carryOff(moved, from, into);
    reprice(intoId);
    close(from, "merged", { merged_into_id: intoId });
    for (const table of tables)
      seats.insert({ order_id: intoId, table_id: table, joined_at: at });
    if (from.guests !== null || into.guests !== null)
      orders.update(into.id, orderOf(intoId).version, {
        guests: (from.guests ?? 0) + (into.guests ?? 0),
      });
    audit.write({
      action: "merge",
      orderId: intoId,
      note: `${before.name} (${String(from.no)}) eklendi`,
      staffId: into.waiter_id,
    });
    return tickets.moved(before.name, headOf(intoId), waitingAt(intoId));
  };

  const setFee: Orders["setFee"] = (id, amount) => {
    const line = allOf(id).find(
      ({ product_id, void_of_id }) => product_id === null && void_of_id === null
    );
    if ((line?.amount ?? 0) === amount) return;
    const order = editable(id);
    if (amount === 0 && line !== undefined) lines.remove(line.id, line.version);
    else if (line !== undefined)
      patch(line, {
        base_price: amount,
        list_price: amount,
        unit_price: amount,
        amount,
      });
    else {
      const at = now();
      lines.insert({
        order_id: id,
        // After every dish, whenever it is ordered.
        sort: FEE_SORT,
        name: FEE_NAME,
        kitchen_name: FEE_NAME,
        tax_rate: feeRate(),
        options_json: [],
        qty: ONE,
        base_price: amount,
        list_price: amount,
        unit_price: amount,
        amount,
        ...NO_OFF,
        ordered_at: at,
        // The kitchen has nothing to do with it.
        prep_status: "served",
        sent_at: at,
        served_at: at,
      });
    }
    reprice(id);
    covered(id);
    reopen(order);
  };

  /** The stations that still make something of an order. */
  const waitingAt = (order: string): readonly string[] => [
    ...new Set(
      allOf(order)
        .filter(
          (line) => line.void_of_id === null && line.prep_status === "sent"
        )
        // What is made nowhere is given at once and never waits.
        .map(({ station_id }) => station_id as string)
    ),
  ];

  const open: Orders["open"] = ({
    channel = "",
    contactId = null,
    externalRef = "",
    guests = null,
    kind,
    note = "",
    tableId,
    waiterId = null,
  }) => {
    if ((kind === "table") !== (tableId !== undefined))
      throw restaurantError("INVALID", "Bir masa seçin.", "table");
    const ref = externalRef.trim();
    if (
      ref !== "" &&
      db
        .prepare(
          `SELECT 1 FROM restaurant_order
            WHERE channel = ? AND external_ref = ? AND deleted_at IS NULL`
        )
        .get(channel, ref) !== undefined
    )
      throw restaurantError(
        "CONFLICT",
        "Bu numaralı sipariş daha önce girilmiş.",
        "externalRef"
      );
    const day = days.need();
    const { id } = orders.insert({
      business_day_id: day.id,
      no: counter.next().value,
      kind,
      guests,
      waiter_id: waiterId,
      contact_id: contactId,
      channel,
      external_ref: ref,
      note: note.trim(),
      opened_at: now(),
    });
    if (tableId !== undefined) seat(id, tableId);
    return id;
  };

  return {
    view,
    open,
    add: (id, given) => put(id, given, false),
    last: (contact, before = "") => {
      const [found] = orders.list({
        where: `contact_id = ? AND id <> ? AND refund_of_id IS NULL
          AND status IN ('open', 'bill_requested', 'paid')`,
        params: [contact, before],
        orderBy: "opened_at DESC, no DESC",
        limit: 1,
      });
      return found === undefined ? null : view(found.id);
    },
    repeat: (id, from) => {
      editable(id);
      const skipped: string[] = [];
      let added = 0;
      for (const line of allOf(from)) {
        const { product_id: product, void_of_id } = line;
        const { qty } = leftOf(line);
        if (
          product === null ||
          void_of_id !== null ||
          line.menu_line_id !== null ||
          qty === 0
        )
          continue;
        const same: NewLine = {
          product,
          qty,
          portion: line.portion_id as string,
          options: line.options_json.map((option) => option.id),
          choices: partsOf(line.id).map((dish) => ({
            part: dish.part,
            product: dish.product_id as string,
            options: dish.options_json.map((option) => option.id),
          })),
          note: line.note,
          course: line.course,
          held: line.held,
        };
        try {
          put(id, same, false);
          added += 1;
        } catch (error) {
          // Taken off the menu or sold out: a line is written only when all of it is on sale.
          if (!isEngineError(error)) throw error;
          skipped.push(line.name);
        }
      }
      if (added === 0)
        throw restaurantError(
          "BLOCKED",
          "Son siparişteki ürünlerin hiçbiri şu an satışta değil."
        );
      return skipped;
    },
    gift: (id, given, why) => {
      const line = put(id, given, true);
      audit.write({
        action: "comp",
        orderId: id,
        lineId: line,
        amount: lineOf(line).amount,
        note: why,
        staffId: orderOf(id).waiter_id,
      });
      return line;
    },
    send,
    voidLine,
    merge,
    setFee,
    join: (id, table) => {
      editable(id);
      seat(id, table);
    },
    change: (id, { course, delta, held, note }) => {
      const line = dishOf(id);
      editable(line.order_id);
      if (line.prep_status !== "draft")
        throw restaurantError(
          "WRONG_STATUS",
          "Gönderilen satır değiştirilmez; iptal edip yenisini ekleyin."
        );
      const qty = line.qty + (delta ?? 0);
      if (qty < 1)
        throw restaurantError(
          "INVALID",
          "Miktar sıfırdan büyük olmalı.",
          "qty"
        );
      const same = {
        note: note === undefined ? line.note : note.trim(),
        course: course ?? line.course,
        held: held ?? line.held,
        qty,
      };
      patch(line, {
        ...same,
        amount: amountOf(qty, line.unit_price),
        discount: shareOf(line.discount, qty, line.qty),
        campaign_amount: shareOf(line.campaign_amount, qty, line.qty),
        order_off: shareOf(line.order_off, qty, line.qty),
      });
      for (const part of partsOf(id)) patch(part, same);
      reprice(line.order_id);
      covered(line.order_id);
    },
    drop: (id) => {
      const line = dishOf(id);
      const order = editable(line.order_id);
      if (line.prep_status !== "draft")
        throw restaurantError(
          "WRONG_STATUS",
          "Gönderilen satır silinmez; “İptal et”i kullanın."
        );
      for (const row of [...partsOf(id), line]) dropRow(row);
      reprice(order.id);
      covered(order.id);
      if (allOf(order.id).some(({ product_id }) => product_id !== null)) return;
      // Bringing alone is no order.
      setFee(order.id, 0);
      for (const row of seatsOf(order.id)) seats.remove(row.id, row.version);
      close(order, "cancelled");
    },
    comp: ({ line: id, qty }, given) => {
      const line = dishOf(id);
      const order = editable(line.order_id);
      const isComp = given !== null;
      if (line.is_comp === isComp) return;
      const reason = given === null ? null : audit.reasonOf("comp", given);
      const part = portionOff(line, qty);
      const { amount, discount } = leftOf(part);
      const worth = amount - discount;
      patch(part, { is_comp: isComp, reason_id: reason?.id ?? null });
      for (const taken of voidsOf(part.id)) patch(taken, { is_comp: isComp });
      if (!isComp) emit({ type: "restaurant.line.charged", lineId: part.id });
      audit.write({
        action: "comp",
        orderId: order.id,
        lineId: part.id,
        amount: (isComp ? 1 : -1) * worth,
        reason,
        note: given?.note ?? (isComp ? "" : "İkram kaldırıldı"),
        staffId: order.waiter_id,
      });
      reprice(order.id);
      covered(order.id);
    },
    discount: (id, asked, of, given) => {
      const order = editable(id);
      const rows = allOf(id).filter(
        (line) =>
          line.void_of_id === null &&
          line.menu_line_id === null &&
          line.product_id !== null &&
          !line.is_comp &&
          (asked === null || asked.includes(line.id))
      );
      // What a campaign took off already is not taken off again.
      const kept = rows.map((line) => leftOf(line));
      const left = kept.map((each) => each.amount - each.campaign_amount);
      const whole = left.reduce((sum, amount) => sum + amount, 0);
      const wanted =
        "percent" in of ? shareOf(whole, of.percent, ONE) : of.amount;
      if (wanted < 0 || wanted > whole)
        throw restaurantError(
          "INVALID",
          "İndirim, satırların tutarından büyük olamaz.",
          "amount"
        );
      if (whole === 0)
        throw restaurantError("CONFLICT", "İndirim yapılacak satır yok.");
      // Why a price came down may be said; it is never asked for.
      const reason =
        wanted === 0 || given === null || given.reasonId === ""
          ? null
          : audit.reasonOf("discount", given);
      const shares = allocate(wanted, left, "largestShare");
      for (const [index, line] of rows.entries())
        putOff(
          line,
          shares[index] as number,
          line.campaign_id === null
            ? undefined
            : {
                id: line.campaign_id,
                name: line.campaign,
                amount: (kept[index] as (typeof kept)[number]).campaign_amount,
              },
          0
        );
      reprice(id);
      audit.write({
        action: "discount",
        orderId: id,
        // A changed discount adds its difference: the day's events sum to what was given.
        amount:
          wanted -
          kept.reduce(
            (sum, each) =>
              sum + each.discount - each.campaign_amount - each.order_off,
            0
          ),
        reason,
        note: given?.note ?? (wanted === 0 ? "İndirim kaldırıldı" : ""),
        staffId: order.waiter_id,
      });
      covered(id);
    },
    off: (id, off, given) => {
      const order = orderOf(id);
      const why = OFF_CLOSED[order.status];
      if (why !== undefined) throw restaurantError("WRONG_STATUS", why);
      editable(id);
      const before = view(id);
      // Before what is taken off now: another discount takes its place.
      const whole = before.total + before.offAmount;
      if (off !== null && whole === 0)
        throw restaurantError("CONFLICT", "İskonto yapılacak ürün yok.", "off");
      if (off !== null && "amount" in off && off.amount > whole)
        throw restaurantError(
          "INVALID",
          "İskonto, siparişin tutarından büyük olamaz.",
          "off"
        );
      orders.update(id, order.version, {
        off_rate: off !== null && "rate" in off ? off.rate : null,
        off_amount: off !== null && "amount" in off ? off.amount : null,
      });
      reprice(id);
      const after = view(id);
      if (after.offAmount !== before.offAmount)
        audit.write({
          action: "discount",
          orderId: id,
          // A changed discount adds its difference: the day's events sum to what was given.
          amount: after.offAmount - before.offAmount,
          reason:
            given === null || given.reasonId === ""
              ? null
              : audit.reasonOf("discount", given),
          note: given?.note ?? (off === null ? "İskonto kaldırıldı" : ""),
          staffId: order.waiter_id,
        });
      covered(id);
    },
    price: (id, unitPrice, given) => {
      const line = dishOf(id);
      const order = editable(line.order_id);
      const reason = audit.reasonOf("price_override", given);
      const before = leftOf(line);
      const after = amountOf(before.qty, unitPrice);
      patch(line, {
        unit_price: unitPrice,
        amount: amountOf(line.qty, unitPrice),
        // No campaign is on a price given by hand; the line's own discount stays.
        discount: Math.min(
          before.discount - before.campaign_amount - before.order_off,
          after
        ),
        order_off: 0,
        campaign_id: null,
        campaign: "",
        campaign_amount: 0,
      });
      for (const taken of voidsOf(id))
        patch(taken, {
          unit_price: unitPrice,
          amount: 0 - amountOf(0 - taken.qty, unitPrice),
          ...NO_OFF,
        });
      audit.write({
        action: "price_override",
        orderId: order.id,
        lineId: id,
        amount: after - before.amount,
        reason,
        note: given.note,
        staffId: order.waiter_id,
      });
      reprice(order.id);
      covered(order.id);
    },
    moveTable: (id, table) => {
      const order = atPlace(id);
      const before = headOf(id);
      release(id, now());
      seat(id, table);
      if (order.kind !== "table")
        orders.update(id, orderOf(id).version, { kind: "table" });
      const after = headOf(id);
      audit.write({
        action: "move_table",
        orderId: id,
        tableId: table,
        note: `${before.name} → ${after.name}`,
        staffId: order.waiter_id,
      });
      return tickets.moved(before.name, after, waitingAt(id));
    },
    moveLines: (id, parts, to) => {
      const order = atPlace(id);
      const target =
        "order" in to
          ? to.order
          : (openOn(to.table) ??
            open({
              kind: "table",
              tableId: to.table,
              waiterId: order.waiter_id,
            }));
      if (target === id)
        throw restaurantError("INVALID", "Başka bir masa seçin.", "table");
      reopen(atPlace(target));
      let sort = nextSort(target);
      // What the lines take of an amount taken off the whole.
      let gone = 0;
      for (const { line, qty } of parts) {
        const given = dishOf(line);
        if (given.order_id !== id)
          throw restaurantError("NOT_FOUND", "Satır bulunamadı.");
        const moved = portionOff(given, qty);
        const whole = [moved, ...partsOf(moved.id)].flatMap((each) => [
          each,
          ...voidsOf(each.id),
        ]);
        gone += leftOf(moved).order_off;
        for (const row of whole) patch(row, { order_id: target, sort });
        carryOff(whole, order, orderOf(target));
        sort += 1;
      }
      audit.write({
        action: "move_lines",
        orderId: id,
        note: `${String(parts.length)} satır → ${view(target).name}`,
        staffId: order.waiter_id,
      });
      if (order.off_amount !== null && gone > 0) {
        const rest = order.off_amount - gone;
        orders.update(id, orderOf(id).version, {
          off_amount: rest > 0 ? rest : null,
        });
      }
      reprice(target);
      reprice(id);
      covered(id);
      // The last line gone, the table is free.
      if (allOf(id).length === 0)
        close(orderOf(id), "merged", { merged_into_id: target });
      return target;
    },
    hasTaken,
    cancel: (id, { isPrepared, note = "", reasonId = "" }, giveBack) => {
      const order = editable(id);
      const head = headOf(id);
      const { total } = view(id);
      const rows = allOf(id).filter(
        (line) =>
          line.void_of_id === null &&
          line.menu_line_id === null &&
          // What is asked for bringing goes whole, after the dishes.
          line.product_id !== null
      );
      const sent = rows.filter(
        (line) => line.prep_status !== "draft" && leftOf(line).qty > 0
      );
      if (isPrepared === undefined && hasTaken(id))
        throw restaurantError(
          "INVALID",
          "Yemek hazırlanmış mıydı? “Hazırlandı” ya da “Hazırlanmadı” seçin.",
          "isPrepared"
        );
      const reason =
        reasonId === "" ? null : audit.reasonOf("cancel", { reasonId });
      // Before the rows go: what was dropped after this is what went with the order.
      audit.write({
        action: "cancel",
        orderId: id,
        amount: total,
        reason,
        note,
        staffId: order.waiter_id,
      });
      giveBack();
      const gone = sent.flatMap((line) =>
        takeBack(line, leftOf(line).qty, {
          id: reason?.id ?? null,
          stockEffect: isPrepared === true ? "waste" : "return",
        })
      );
      setFee(id, 0);
      for (const line of rows.filter((each) => each.prep_status === "draft"))
        for (const row of [...partsOf(line.id), line]) dropRow(row);
      close(orderOf(id), "cancelled");
      return tickets.write("void", head, gone);
    },
    cancelledAt: (id) => cancellationOf(id)?.at ?? null,
    uncancel: (id) => {
      const order = orderOf(id);
      const since = cancellationOf(id);
      if (since === null)
        throw restaurantError(
          "WRONG_STATUS",
          "Yalnız günü kapanmamış, iptal edilmiş sipariş yeniden açılır."
        );
      const stood = seats.list({
        where: "order_id = ? AND released_at = ?",
        params: [id, order.closed_at as string],
      });
      for (const { table_id } of stood)
        if (openOn(table_id) !== null)
          throw restaurantError(
            "CONFLICT",
            "Masasında şimdi başka adisyon var. Önce onu başka masaya taşıyın ya da kapatın."
          );
      for (const { id: seatId, version } of stood)
        seats.update(seatId, version, { released_at: null } as never);
      orders.update(id, order.version, { status: "open", closed_at: null });
      for (const line of rowsSince.voided.all(id, since.at) as Pick<
        LineRow,
        "id"
      >[])
        putBack(lines.get(line.id) as LineRow);
      for (const line of rowsSince.dropped.all(id, since.at) as Pick<
        LineRow,
        "id" | "version"
      >[]) {
        lines.restore(line.id, line.version);
        emit({ type: "restaurant.line.restored", lineId: line.id });
      }
      reprice(id);
      audit.write({
        action: "cancel",
        orderId: id,
        amount: 0 - since.amount,
        note: "İptal geri alındı",
        staffId: order.waiter_id,
      });
      // The kitchen was told to stop: it is told again what it has not given yet.
      return tickets.write(
        "new",
        headOf(id),
        withStation(allOf(id))
          .filter(
            (line) => line.void_of_id === null && line.prep_status === "sent"
          )
          .map((line) => toKitchen(line, leftOf(line).qty))
          .filter(({ qty }) => qty > 0)
      );
    },
    settle: (id) => {
      close(editable(id), "paid");
      emit({ type: "restaurant.order.paid", orderId: id });
    },
    returnable: (id) => {
      const { refund_of_id, status } = orderOf(id);
      return status !== "paid" || refund_of_id !== null
        ? {}
        : Object.fromEntries(
            allOf(id)
              .filter(
                (line) =>
                  line.void_of_id === null &&
                  line.menu_line_id === null &&
                  !line.is_comp
              )
              .map((line) => [line.id, leftOf(line).qty])
          );
    },
    refund: (id, parts, given) => {
      const order = orderOf(id);
      if (order.status !== "paid" || order.refund_of_id !== null)
        throw restaurantError(
          "WRONG_STATUS",
          "Yalnız ödenmiş sipariş iade edilir."
        );
      const reason = audit.reasonOf("refund", given);
      const at = now();
      const { id: back } = orders.insert({
        business_day_id: days.need().id,
        no: counter.next().value,
        kind: order.kind,
        status: "paid",
        waiter_id: order.waiter_id,
        contact_id: order.contact_id,
        channel: order.channel,
        opened_at: at,
        closed_at: at,
        refund_of_id: id,
      });
      for (const { line, qty } of parts) {
        const sold = lineOf(line);
        const left = leftOf(sold).qty;
        const wanted = qty ?? left;
        if (sold.order_id !== id || sold.is_comp)
          throw restaurantError("INVALID", "Bu satır iade edilmez.", "lines");
        if (left === 0 || wanted < 1 || wanted > left)
          throw restaurantError(
            "INVALID",
            `${sold.name}: bu kadarı iade edilemez.`,
            "lines"
          );
        takeBack(sold, wanted, reason, back);
      }
      audit.write({
        action: "refund",
        orderId: back,
        amount: 0 - view(back).total,
        reason,
        note: given.note,
        staffId: order.waiter_id,
      });
      return back;
    },
    unrefund: (id) => {
      const back = orderOf(id);
      if (back.refund_of_id === null || back.status !== "paid")
        throw restaurantError("WRONG_STATUS", "Bu iade zaten geri alınmış.");
      if (isDayOver.get(id) !== undefined)
        throw restaurantError("PERIOD_LOCKED", DAY_CLOSED);
      const { total } = view(id);
      for (const line of allOf(id)) putBack(line);
      orders.update(id, back.version, { status: "cancelled" });
      audit.write({
        action: "refund",
        orderId: id,
        amount: total,
        note: "İade geri alındı",
        staffId: back.waiter_id,
      });
    },
    mark: (ids, status) => {
      const at = now();
      for (const id of ids) {
        const line = lines.get(id);
        if (
          line === undefined ||
          line.void_of_id !== null ||
          line.prep_status === "draft"
        )
          throw restaurantError("NOT_FOUND", "Satır bulunamadı.");
        // Its dishes were made on that day: a screen left open does not write today's hour on them.
        if (isDayOver.get(line.order_id) !== undefined)
          throw restaurantError(
            "PERIOD_LOCKED",
            "Bu siparişin günü kapandı; hazır işareti değişmez."
          );
        for (const row of [line, ...partsOf(id)])
          patch(row, {
            prep_status: status,
            ready_at: status === "sent" ? null : (row.ready_at ?? at),
            served_at: status === "served" ? at : null,
          });
      }
    },
    update: (id, to) => {
      const { version } = editable(id);
      orders.update(id, version, to);
    },
    nameCustomer: (id, contact, invoice) => {
      const { contact_id: known, version } = orderOf(id);
      if (known === null)
        orders.update(id, version, {
          contact_id: contact,
          named_by_invoice_id: invoice,
        });
    },
    unnameCustomer: (id, invoice) => {
      const order = orderOf(id);
      if (order.named_by_invoice_id !== invoice) return;
      const isBound =
        db
          .prepare(
            `SELECT 1 FROM restaurant_order o
              WHERE (o.id = ?1 OR o.refund_of_id = ?1) AND (
                EXISTS (SELECT 1 FROM restaurant_payment y JOIN party_account a ON a.id = y.account_id
                  WHERE y.order_id = o.id AND a.contact_id = ?2)
                OR EXISTS (SELECT 1 FROM restaurant_stamp s
                  WHERE s.order_id = o.id AND s.contact_id = ?2))`
          )
          .get(id, order.contact_id) !== undefined;
      if (isBound) return;
      const refunds = orders.list({ where: "refund_of_id = ?", params: [id] });
      for (const row of [order, ...refunds])
        orders.update(row.id, row.version, {
          contact_id: null,
          named_by_invoice_id: null,
        });
    },
  };
};

export type { LineEvent, NewLine, NewOrder, Orders };
export { createOrders };
