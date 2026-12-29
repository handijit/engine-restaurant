import { formatMoney } from "@handijitcom/app-kit";
import { createStore } from "@handijitcom/data/sqlite";
import type { DataContext } from "@handijitcom/data/sqlite";
import type { Kurus } from "@handijitcom/decimal";
import type { AccountId, ContactId } from "@handijitcom/domain-party";
import type { MovementId, PaymentMethod } from "@handijitcom/domain-treasury";
import { hasDishes, restaurantError } from "@handijitcom/engine-restaurant";
import type {
  OrderView,
  PaymentView,
  TenderKind,
} from "@handijitcom/engine-restaurant";

import type { Audit, GivenReason } from "./audit";
import type { BusinessDays } from "./business-day";
import type { Deliveries } from "./deliveries";
import type { Orders } from "./orders";
import { RESTAURANT_TABLE } from "./schema";
import type { RestaurantServices } from "./services";
import type { TenderRow, Till } from "./till";

/** What the ledgers name an order by. */
const ORDER_SOURCE = "restaurant.order";

type PaymentRow = {
  readonly id: string;
  readonly business_day_id: string;
  readonly order_id: string;
  readonly tender_id: string;
  readonly amount: number;
  readonly tip: number;
  readonly commission: number;
  readonly given: number;
  readonly share: string;
  readonly account_id: string | null;
  readonly treasury_movement_id: MovementId | null;
  readonly tip_movement_id: MovementId | null;
  readonly reverses_id: string | null;
  /** How many of each line it was for, of a bill divided by its dishes. */
  readonly items_json: Readonly<Record<string, number>>;
};
/** What becomes of the money of a cancelled order: it was handed back, or stays on the account. */
type PaidMoney = "kept" | "returned";
/** A payment as it is asked for. */
type AskedPayment = {
  readonly tender: string;
  readonly amount: number;
  readonly tip?: number | undefined;
  /** The cash handed over, when it is more. */
  readonly given?: number | undefined;
  readonly share?: string | undefined;
  readonly items?: Readonly<Record<string, number>> | undefined;
};
type Paying = {
  readonly payments: readonly AskedPayment[];
  /** Whose debt it becomes; default the order's own customer. */
  readonly contactId?: string | null | undefined;
  readonly dueOn?: string | null | undefined;
  /** Why the debt may pass the customer's limit. */
  readonly limitReason?: GivenReason | null | undefined;
};

type Payments = {
  /** Every payment of an order, in the order they were taken. */
  readonly of: (order: string) => readonly PaymentView[];
  /**
   * Takes money for an order; what is owed being covered closes it. Answers the slips of what was
   * not sent to the kitchen yet.
   */
  readonly pay: (order: string, paying: Paying) => readonly string[];
  /** Takes a payment of an order that is still open back. */
  readonly reverse: (payment: string, reason: string) => string;
  /** Moves a payment to the way it was really made with. */
  readonly correct: (
    payment: string,
    tender: string,
    to: Omit<Paying, "payments"> & { readonly reason: string }
  ) => string;
  /**
   * Gives a part of a paid order back: first off what is still owed for it, the rest in money.
   * Answers the order it is written on.
   */
  readonly refund: (
    order: string,
    parts: Parameters<Orders["refund"]>[1],
    tender: string,
    given: GivenReason
  ) => string;
  /** Takes a refund of the open day back: the money is taken again, the debt is owed again. */
  readonly unrefund: (refund: string) => void;
  /**
   * Cancels an order; what was paid for it is handed back, or stays on the customer's account.
   * Answers the kitchen's slips and the receipts of what stays.
   */
  readonly cancel: (
    order: string,
    given: Partial<GivenReason> & {
      readonly money?: PaidMoney | undefined;
      /** Whether what took materials was made. */
      readonly isPrepared?: boolean | undefined;
      readonly contactId?: string | null | undefined;
    }
  ) => {
    readonly tickets: readonly string[];
    readonly receipts: readonly string[];
  };
  /** Opens a cancelled order again, with what was paid for it. */
  readonly uncancel: (order: string) => readonly string[];
  /** The account of a customer. */
  readonly accountOf: (contact: string) => AccountId;
  /** What is still owed for an order, on whichever account. */
  readonly owed: (order: string) => number;
};

const METHODS: Readonly<Record<TenderKind, PaymentMethod | null>> = {
  cash: "cash",
  card: "card",
  meal_card: "card",
  transfer: "wire_transfer",
  credit: null,
};

const sum = (rows: readonly number[]): number =>
  rows.reduce((total, each) => total + each, 0);

/** The money of the orders: every payment, tip and debt of one is written here. */
const createPayments = (
  data: DataContext,
  {
    audit,
    days,
    deliveries,
    now,
    orders,
    services: { party, treasury },
    till,
  }: {
    readonly audit: Audit;
    readonly days: BusinessDays;
    readonly deliveries: Pick<Deliveries, "of" | "purseOf">;
    readonly now: () => string;
    readonly orders: Orders;
    readonly services: RestaurantServices;
    readonly till: Till;
  }
): Payments => {
  const { db } = data;
  const store = createStore<PaymentRow>(data, RESTAURANT_TABLE.payment);
  const rowsOf = (order: string): readonly PaymentRow[] =>
    store.list({
      where: "order_id = ?",
      params: [order],
      orderBy: "at, created_at, id",
    });
  const accountOf: Payments["accountOf"] = (contact) => {
    const account = party.accounts
      .forContact(contact as ContactId)
      .find(({ currency }) => currency === "TRY");
    if (account === undefined)
      throw restaurantError("NOT_FOUND", "Müşteri bulunamadı.", "contactId");
    return account.id;
  };
  const debtsOf = (order: string) =>
    party.ledger.sourceDebts({ sourceType: ORDER_SOURCE, sourceId: order });

  /**
   * Sets an order's one debt on an account again, from its payments and what was given back. A later
   * change is written on its own business day: what was owed on the days before stays as it was.
   */
  const postDebt = (
    { date, id, no }: OrderView,
    account: string,
    dueOn?: string | null
  ): void => {
    const { amount } = db
      .prepare(
        `SELECT COALESCE(SUM(y.amount), 0) AS amount FROM restaurant_payment y
          JOIN restaurant_order o ON o.id = y.order_id
          WHERE y.account_id = ?2 AND (o.id = ?1 OR o.refund_of_id = ?1)`
      )
      .get(id, account) as { amount: Kurus };
    party.ledger.setSourceDebt({
      accountId: account as AccountId,
      sourceType: ORDER_SOURCE,
      sourceId: id,
      amount,
      date,
      reversedOn: days.need().date,
      reference: String(no),
      ...(dueOn === undefined ? {} : { dueOn }),
    });
  };

  const move = (
    kind: "sale" | "sale_return" | "tip",
    tender: TenderRow,
    amount: number,
    { id, name }: OrderView
  ): MovementId | null =>
    amount === 0
      ? null
      : treasury.recordMovement({
          kind,
          // The cash of the door is in the courier's pocket until it is handed over.
          accountId: (
            (tender.kind === "cash" ? deliveries.purseOf(id) : null) ??
            till.accountOf(tender)
          ).id,
          amount: amount as Kurus,
          date: days.need().date,
          method: METHODS[tender.kind],
          documentRef: name,
          sourceType: ORDER_SOURCE,
          sourceId: id,
        }).id;

  const write = (
    row: Omit<PaymentRow, "business_day_id" | "id" | "items_json"> &
      Partial<Pick<PaymentRow, "items_json">>
  ): void => {
    store.insert({
      items_json: {},
      ...row,
      business_day_id: days.need().id,
      at: now(),
    } as never);
  };

  /** The account a debt goes to, its limit and its day checked. */
  const debtor = (
    order: OrderView,
    amount: number,
    { contactId, dueOn, limitReason }: Omit<Paying, "payments">
  ): AccountId => {
    const contact = contactId ?? order.contactId;
    if (contact === null)
      throw restaurantError(
        "INVALID",
        "Veresiye için müşteri seçin.",
        "contactId"
      );
    if (dueOn !== undefined && dueOn !== null && dueOn < days.need().date)
      throw restaurantError(
        "INVALID",
        "Ödeme tarihi bugünden önce olamaz.",
        "dueOn"
      );
    const account = accountOf(contact);
    const { available, exceeded, limit } = party.ledger.checkRisk(account, {
      amount: amount as Kurus,
    });
    if (exceeded) {
      const over = 0 - (available as number);
      if (limitReason === undefined || limitReason === null)
        throw restaurantError(
          "INVALID",
          `Veresiye limiti ${formatMoney(limit as Kurus)}; bu ödeme ${formatMoney(over as Kurus)} aşıyor. Nedenini seçin.`,
          "limitReason"
        );
      audit.write({
        action: "credit_limit",
        orderId: order.id,
        amount: over,
        reason: audit.reasonOf("credit_limit", limitReason),
        note: limitReason.note,
        staffId: order.waiterId,
      });
    }
    return account;
  };

  const take = (
    order: OrderView,
    {
      amount,
      given,
      items = {},
      share = "",
      tender: tenderId,
      tip = 0,
    }: AskedPayment,
    terms: Omit<Paying, "payments">
  ): void => {
    const tender = till.tender(tenderId);
    if (amount + tip <= 0) return;
    if (tender.kind === "credit" && tip > 0)
      throw restaurantError(
        "INVALID",
        "Bahşiş veresiye yazılmaz; ayrı bir ödeme türü seçin.",
        "payments"
      );
    const handed = tender.kind === "cash" ? (given ?? amount + tip) : 0;
    if (tender.kind === "cash" && handed < amount + tip)
      throw restaurantError(
        "INVALID",
        "Alınan nakit, ödeme ve bahşişten az olamaz.",
        "payments"
      );
    const account =
      tender.kind === "credit" ? debtor(order, amount, terms) : null;
    write({
      order_id: order.id,
      tender_id: tender.id,
      amount,
      tip,
      commission: tender.commission,
      given: handed,
      share: share.trim(),
      account_id: account,
      treasury_movement_id:
        account === null ? move("sale", tender, amount, order) : null,
      tip_movement_id: move("tip", tender, tip, order),
      reverses_id: null,
      items_json: items,
    });
    if (account !== null) postDebt(order, account, terms.dueOn ?? null);
  };

  /** The payment, when it still stands and its day is open. */
  const standing = (id: string): PaymentRow => {
    const row = store.get(id);
    if (row === undefined || row.reverses_id !== null || row.amount < 0)
      throw restaurantError("NOT_FOUND", "Ödeme bulunamadı.");
    if (isReversed(id))
      throw restaurantError("WRONG_STATUS", "Bu ödeme zaten geri alınmış.");
    if (row.business_day_id !== days.need().id)
      throw restaurantError(
        "PERIOD_LOCKED",
        "Bu ödemenin gününün sonu alındı; iade yapın."
      );
    if ((deliveries.of(row.order_id)?.settlement_id ?? null) !== null)
      throw restaurantError(
        "WRONG_STATUS",
        "Bu siparişin parası kuryeden teslim alınmış. Önce Kuryedeki para sekmesinden geri alın."
      );
    return row;
  };
  const isReversed = (id: string): boolean =>
    store.list({ where: "reverses_id = ?", params: [id] }).length > 0;
  /** `kept`: the movement of what stays on the customer's account instead. */
  const giveBack = (
    row: PaymentRow,
    reason: string,
    kept: MovementId | null = null
  ): OrderView => {
    const { date } = days.need();
    for (const movement of [row.treasury_movement_id, row.tip_movement_id])
      if (movement !== null) treasury.takeBack(movement, { date, reason });
    write({
      order_id: row.order_id,
      tender_id: row.tender_id,
      amount: 0 - row.amount,
      tip: 0 - row.tip,
      commission: row.commission,
      given: 0,
      share: row.share,
      account_id: row.account_id,
      treasury_movement_id: kept,
      tip_movement_id: null,
      reverses_id: row.id,
    });
    const order = orders.view(row.order_id);
    // What a refund took off a debt is owed for the order it was a part of.
    if (row.account_id !== null)
      postDebt(
        order.refundOf === null ? order : orders.view(order.refundOf),
        row.account_id
      );
    return order;
  };
  /** The tips given out already are not taken back from the staff by a correction. */
  const tipsLeft = (tip: number): void => {
    const { left } = db
      .prepare(
        `SELECT (SELECT COALESCE(SUM(tip), 0) FROM restaurant_payment WHERE tip <> 0)
          - (SELECT COALESCE(SUM(amount), 0) FROM restaurant_tip_share) AS left`
      )
      .get() as { left: number };
    if (left < tip)
      throw restaurantError(
        "CONFLICT",
        "Bu ödemenin bahşişi dağıtılmış. Önce Bahşiş dağıtımı’ndan dağıtımı geri alın."
      );
  };

  const cancel: Payments["cancel"] = (id, { contactId, money, ...given }) => {
    const order = orders.view(id);
    const taken = rowsOf(id).filter(
      (row) => row.reverses_id === null && !isReversed(row.id)
    );
    const inMoney = sum(
      taken
        .filter(({ account_id }) => account_id === null)
        .map(({ amount, tip }) => amount + tip)
    );
    if (inMoney > 0 && money === undefined)
      throw restaurantError(
        "INVALID",
        `Bu siparişe ${formatMoney(inMoney as Kurus)} alındı. Geri mi verdiniz, müşterinin hesabında mı kalsın?`,
        "money"
      );
    const isKept = inMoney > 0 && money === "kept";
    const contact = contactId ?? order.contactId;
    if (isKept && contact === null)
      throw restaurantError(
        "INVALID",
        "Paranın kimin hesabında kalacağını seçin.",
        "contactId"
      );
    const receipts: string[] = [];
    /** Writes what was taken as the customer's own money, where it already is. */
    const keep = ({ amount, tender_id, tip }: PaymentRow): MovementId => {
      const tender = till.tender(tender_id);
      const { cash } = party.ledger.collect({
        accountId: accountOf(contact as string),
        date: days.need().date,
        amount: (amount + tip) as Kurus,
        cashAccountId: till.accountOf(tender).id,
        method: METHODS[tender.kind] as PaymentMethod,
        allocate: "oldest",
        // It was asked already: the money stays as the customer's own.
        accept: ["over_debt"],
      });
      receipts.push(cash.sourceId);
      return cash.sourceId as MovementId;
    };
    const tickets = orders.cancel(id, given, () => {
      for (const { id: payment } of taken) {
        const row = standing(payment);
        tipsLeft(row.tip);
        giveBack(
          row,
          "Sipariş iptali",
          isKept && row.account_id === null ? keep(row) : null
        );
      }
    });
    return { tickets, receipts };
  };
  const uncancel: Payments["uncancel"] = (id) => {
    const since = orders.cancelledAt(id);
    const tickets = orders.uncancel(id);
    const order = orders.view(id);
    const { date } = days.need();
    const gone = store.list({
      where: "order_id = ? AND reverses_id IS NOT NULL AND created_at >= ?",
      params: [id, since as string],
      orderBy: "created_at, id",
    });
    for (const back of gone) {
      const {
        account_id,
        amount,
        commission,
        given,
        items_json,
        share,
        tender_id,
        tip,
      } = store.get(back.reverses_id as string) as PaymentRow;
      if (back.treasury_movement_id !== null)
        treasury.takeBack(back.treasury_movement_id, {
          date,
          reason: "İptal geri alındı",
        });
      const tender = till.tender(tender_id);
      write({
        order_id: id,
        tender_id,
        amount,
        tip,
        commission,
        given,
        share,
        account_id,
        treasury_movement_id:
          account_id === null ? move("sale", tender, amount, order) : null,
        tip_movement_id: move("tip", tender, tip, order),
        reverses_id: null,
        items_json: JSON.parse(items_json as never) as PaymentRow["items_json"],
      });
      if (account_id !== null) postDebt(order, account_id);
    }
    return tickets;
  };

  return {
    accountOf,
    cancel,
    uncancel,
    unrefund: (id) => {
      orders.unrefund(id);
      for (const row of rowsOf(id)) giveBack(row, "İade geri alındı");
    },
    owed: (order) =>
      sum(debtsOf(order).map(({ movement }) => movement.openAmount)),
    of: (order) =>
      db
        .prepare(
          `SELECT y.id AS id, y.tender_id AS tenderId, t.name AS tender, t.kind AS kind, y.amount AS amount,
              y.tip AS tip, y.given AS given, y.share AS share, y.at AS at, c.name AS customer,
              y.reverses_id IS NOT NULL AS isReversal,
              EXISTS (SELECT 1 FROM restaurant_payment r WHERE r.reverses_id = y.id) AS isReversed
            FROM restaurant_payment y JOIN restaurant_tender t ON t.id = y.tender_id
            LEFT JOIN party_account a ON a.id = y.account_id LEFT JOIN party_contact c ON c.id = a.contact_id
            WHERE y.order_id = ? ORDER BY y.at, y.created_at, y.id`
        )
        .all(order)
        .map((row) => {
          const { isReversal, isReversed, ...payment } = row as Omit<
            PaymentView,
            "isReversal" | "isReversed"
          > & { isReversal: number; isReversed: number };
          return {
            ...payment,
            isReversal: isReversal === 1,
            isReversed: isReversed === 1,
          };
        }),
    pay: (id, { payments, ...terms }) => {
      const order = orders.view(id);
      if (order.status !== "open" && order.status !== "bill_requested")
        throw restaurantError("WRONG_STATUS", "Bu sipariş kapanmış.");
      if (!hasDishes(order))
        throw restaurantError("CONFLICT", "Önce ürün ekleyin.");
      const paid = sum(payments.map(({ amount }) => amount));
      if (paid > order.due)
        throw restaurantError(
          "INVALID",
          "Yazılan ödeme kalan tutardan fazla. Fazlasını bahşiş olarak ayrı yazın.",
          "payments"
        );
      if (
        order.due > 0 &&
        payments.every(({ amount, tip = 0 }) => amount + tip === 0)
      )
        throw restaurantError("INVALID", "Alınan tutarı yazın.", "payments");
      if (terms.contactId !== undefined && terms.contactId !== null) {
        accountOf(terms.contactId);
        // Whoever pays, an order is brought to the one who gave it.
        if (deliveries.of(id) === null)
          orders.update(id, { contact_id: terms.contactId });
      }
      for (const payment of payments) take(order, payment, terms);
      if (paid < order.due) return [];
      // Nobody pays for what the kitchen never hears of.
      const slips = [
        ...(order.hasDrafts ? orders.send(id) : []),
        ...order.heldCourses.flatMap((course) => orders.send(id, course)),
      ];
      orders.settle(id);
      return slips;
    },
    reverse: (id, reason) => {
      const row = standing(id);
      const { status } = orders.view(row.order_id);
      if (status !== "open" && status !== "bill_requested")
        throw restaurantError(
          "WRONG_STATUS",
          "Sipariş kapanmış. Ödeme türünü düzeltin ya da iade yapın."
        );
      tipsLeft(row.tip);
      giveBack(row, reason);
      return row.order_id;
    },
    correct: (id, tenderId, { reason, ...terms }) => {
      const row = standing(id);
      if (row.tender_id === tenderId)
        throw restaurantError(
          "INVALID",
          "Ödeme zaten bu türle yazılmış.",
          "tender"
        );
      const order = giveBack(row, reason);
      take(
        order,
        {
          tender: tenderId,
          amount: row.amount,
          tip: row.tip,
          share: row.share,
        },
        terms
      );
      return row.order_id;
    },
    refund: (id, parts, tenderId, given) => {
      const back = orders.view(orders.refund(id, parts, given));
      const amount = 0 - back.total;
      if (amount <= 0)
        throw restaurantError(
          "INVALID",
          "Seçilenlerin iade edilecek tutarı yok.",
          "lines"
        );
      const sold = orders.view(id);
      const none = {
        order_id: back.id,
        tip: 0,
        given: 0,
        share: "",
        tip_movement_id: null,
        reverses_id: null,
      };
      let left = amount;
      const credit = rowsOf(id).find(({ account_id }) => account_id !== null);
      for (const { movement } of debtsOf(id)) {
        const off = Math.min(left, movement.openAmount);
        if (off === 0) continue;
        left -= off;
        write({
          ...none,
          tender_id: (credit as PaymentRow).tender_id,
          commission: (credit as PaymentRow).commission,
          amount: 0 - off,
          account_id: movement.accountId,
          treasury_movement_id: null,
        });
        postDebt(sold, movement.accountId);
      }
      if (left > 0) {
        const tender = till.tender(tenderId);
        if (tender.kind === "credit")
          throw restaurantError(
            "INVALID",
            `${formatMoney(left as Kurus)} para olarak iade edilir; ödeme türünü seçin.`,
            "tender"
          );
        write({
          ...none,
          tender_id: tender.id,
          commission: tender.commission,
          amount: 0 - left,
          account_id: null,
          treasury_movement_id: move("sale_return", tender, left, back),
        });
      }
      return back.id;
    },
  };
};

export type { AskedPayment, PaidMoney, Paying, Payments };
export { createPayments, ORDER_SOURCE };
