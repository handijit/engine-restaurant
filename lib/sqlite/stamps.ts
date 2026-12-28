import { createStore } from "@handijitcom/data/sqlite";
import type { DataContext } from "@handijitcom/data/sqlite";
import { omit, ONE, restaurantError } from "@handijitcom/engine-restaurant";
import type { StampCard, StampHistory } from "@handijitcom/engine-restaurant";

import type { BusinessDays } from "./business-day";
import type { LineEvent, NewLine, Orders } from "./orders";
import { RESTAURANT_TABLE } from "./schema";

type StampRow = {
  readonly id: string;
  readonly contact_id: string;
  readonly rule_id: string;
  readonly order_id: string;
  readonly line_id: string | null;
  readonly kind: StampHistory["kind"];
  readonly delta: number;
};

type Stamps = {
  /** A customer's cards: every rule they have stamps of, and every one that gives them. */
  readonly cards: (contact: string) => readonly StampCard[];
  readonly history: (contact: string) => readonly StampHistory[];
  /** Puts a full card's gift on the order, one of it. */
  readonly redeem: (order: string, rule: string, gift: NewLine) => void;
  /** Stamps what is paid for, and takes back what goes back. */
  readonly follow: (event: LineEvent) => void;
};

/** The stamp cards: a ledger, whose sum is what a customer has. */
const createStamps = (
  data: DataContext,
  {
    days,
    now,
    orders,
  }: {
    readonly days: BusinessDays;
    readonly now: () => string;
    readonly orders: Orders;
  }
): Stamps => {
  const { db } = data;
  const ledger = createStore<StampRow>(data, RESTAURANT_TABLE.stamp);
  const write = (row: Omit<StampRow, "id">): void => {
    ledger.insert({
      ...row,
      business_day_id: days.need().id,
      at: now(),
    } as never);
  };
  const cards: Stamps["cards"] = (contact) =>
    (
      db
        .prepare(
          `SELECT r.id AS rule, r.name AS name, r.stamps AS needed, p.id AS rewardId, p.name AS reward,
              COALESCE((SELECT SUM(s.delta) FROM restaurant_stamp s
                WHERE s.rule_id = r.id AND s.contact_id = ?), 0) AS stamps, r.active AS active
            FROM restaurant_stamp_rule r JOIN product_product p ON p.id = r.reward_id
            WHERE r.deleted_at IS NULL ORDER BY r.name_key`
        )
        .all(contact) as (Omit<StampCard, "rewards"> & { active: number })[]
    )
      .filter(({ active, stamps }) => active === 1 || stamps > 0)
      .map((card) => ({
        ...omit(card, "active"),
        rewards: Math.max(0, Math.floor(card.stamps / card.needed)),
      }));

  /** How many whole pieces of an order, or of one of its lines, a rule stamps. */
  const EARNING = `SELECT g.rule_id AS rule, SUM(l.qty) AS qty
    FROM restaurant_order_line l JOIN product_product p ON p.id = l.product_id
    JOIN restaurant_stamp_rule_group g ON g.product_group_id = p.group_id AND g.deleted_at IS NULL
    JOIN restaurant_stamp_rule r ON r.id = g.rule_id AND r.deleted_at IS NULL
    WHERE l.is_alcohol = 0 AND l.is_comp = 0 AND l.menu_line_id IS NULL AND l.deleted_at IS NULL`;
  const paid = (order: string): void => {
    const { contactId } = orders.view(order);
    if (contactId === null) return;
    const rows = db
      .prepare(
        `${EARNING} AND r.active = 1 AND l.order_id = ? GROUP BY g.rule_id`
      )
      .all(order) as { rule: string; qty: number }[];
    for (const { qty, rule } of rows) {
      const delta = Math.floor(qty / ONE);
      if (delta > 0)
        write({
          contact_id: contactId,
          rule_id: rule,
          order_id: order,
          line_id: null,
          kind: "earned",
          delta,
        });
    }
  };
  /** A gift that is not given after all leaves its stamps on the card. */
  const giveBack = (line: string): void => {
    const rows = ledger.list({ where: "line_id = ?", params: [line] });
    const spent = rows.find(({ kind }) => kind === "spent");
    if (
      spent === undefined ||
      rows.reduce((sum, { delta }) => sum + delta, 0) === 0
    )
      return;
    write({
      contact_id: spent.contact_id,
      rule_id: spent.rule_id,
      order_id: spent.order_id,
      line_id: line,
      kind: "given_back",
      delta: 0 - spent.delta,
    });
  };
  /** A gift that is given after all takes its stamps again. */
  const spendAgain = (line: string): void => {
    const rows = ledger.list({ where: "line_id = ?", params: [line] });
    const spent = rows.find(({ kind }) => kind === "spent");
    if (
      spent === undefined ||
      rows.reduce((sum, { delta }) => sum + delta, 0) !== 0
    )
      return;
    write({
      contact_id: spent.contact_id,
      rule_id: spent.rule_id,
      order_id: spent.order_id,
      line_id: line,
      kind: "spent",
      delta: spent.delta,
    });
  };
  /**
   * What is refunded takes its stamps along, and brings them again when the refund is taken back:
   * as the order's lines are now.
   */
  const returned = (line: string, isBack: boolean): void => {
    const { order } = db
      .prepare(
        "SELECT order_id AS 'order' FROM restaurant_order_line WHERE id = ?"
      )
      .get(line) as { order: string };
    const earned = db
      .prepare(
        `SELECT rule_id AS rule, contact_id AS contact, SUM(delta) AS delta FROM restaurant_stamp
          WHERE order_id = ? AND kind IN ('earned','taken_back') GROUP BY rule_id, contact_id`
      )
      .all(order) as { rule: string; contact: string; delta: number }[];
    for (const { contact, delta, rule } of earned) {
      const left = db
        .prepare(
          `${EARNING} AND g.rule_id = ?1 AND (l.order_id = ?2 OR l.void_of_id IN (
            SELECT x.id FROM restaurant_order_line x WHERE x.order_id = ?2))`
        )
        .get(rule, order) as { qty: number };
      const gone = Math.max(0, Math.floor(left.qty / ONE)) - delta;
      if (isBack ? gone > 0 : gone < 0)
        write({
          contact_id: contact,
          rule_id: rule,
          order_id: order,
          line_id: null,
          kind: isBack ? "earned" : "taken_back",
          delta: gone,
        });
    }
  };
  return {
    cards,
    history: (contact) =>
      db
        .prepare(
          `SELECT s.id AS id, s.at AS at, r.name AS rule, s.kind AS kind, s.delta AS delta,
              s.order_id AS orderId, o.no AS "order" FROM restaurant_stamp s
            JOIN restaurant_stamp_rule r ON r.id = s.rule_id JOIN restaurant_order o ON o.id = s.order_id
            WHERE s.contact_id = ? ORDER BY s.at DESC, s.id DESC`
        )
        .all(contact)
        .map((row) => {
          const { order, ...rest } = row as Omit<StampHistory, "order"> & {
            order: number;
          };
          return { ...rest, order: `Sipariş ${String(order)}` };
        }),
    redeem: (order, rule, gift) => {
      const { contactId } = orders.view(order);
      if (contactId === null)
        throw restaurantError(
          "INVALID",
          "Önce siparişe müşteri seçin.",
          "contactId"
        );
      const card = cards(contactId).find((each) => each.rule === rule);
      if (card === undefined || card.rewards === 0)
        throw restaurantError("CONFLICT", "Damgalar henüz tamamlanmadı.");
      if (gift.product !== card.rewardId)
        throw restaurantError(
          "INVALID",
          `Bu damgaların ödülü ${card.reward}.`,
          "line"
        );
      const line = orders.gift(
        order,
        { ...gift, qty: ONE },
        `${card.name} ödülü`
      );
      write({
        contact_id: contactId,
        rule_id: rule,
        order_id: order,
        line_id: line,
        kind: "spent",
        delta: 0 - card.needed,
      });
    },
    follow: (event) => {
      if (event.type === "restaurant.order.paid") paid(event.orderId);
      if (
        event.type === "restaurant.line.dropped" ||
        event.type === "restaurant.line.charged"
      )
        giveBack(event.lineId);
      if (event.type === "restaurant.line.voided") {
        giveBack(event.lineId);
        returned(event.lineId, false);
      }
      if (event.type === "restaurant.line.restored") spendAgain(event.lineId);
      if (event.type === "restaurant.line.unvoided") {
        spendAgain(event.lineId);
        returned(event.lineId, true);
      }
    },
  };
};

export type { Stamps };
export { createStamps };
