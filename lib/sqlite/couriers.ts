import type { JsonValue } from "@handijitcom/data";
import { createStore } from "@handijitcom/data/sqlite";
import type { DataContext } from "@handijitcom/data/sqlite";
import type { Kurus } from "@handijitcom/decimal";
import type { MovementId } from "@handijitcom/domain-treasury";
import { DUTIES, restaurantError } from "@handijitcom/engine-restaurant";
import type {
  CourierSettlement,
  CourierState,
} from "@handijitcom/engine-restaurant";

import type { BusinessDays } from "./business-day";
import { OFF_SQL } from "./delivery-list";
import { RESTAURANT_TABLE } from "./schema";
import type { RestaurantServices } from "./services";
import { COURIER_OWNER } from "./till";
import type { Till } from "./till";

type SettlementRow = {
  readonly id: string;
  readonly business_day_id: string;
  readonly courier_id: string;
  readonly expected: number;
  readonly counted: number;
  readonly difference: number;
  readonly out_movement_id: MovementId | null;
  readonly in_movement_id: MovementId | null;
  readonly difference_movement_id: MovementId | null;
  readonly data_json: string;
  readonly reverses_id: string | null;
  readonly at: string;
};
/** What the paper of a settlement says. */
type SettlementPaper = {
  readonly courier: string;
  readonly at: string;
  readonly orders: readonly {
    readonly no: number;
    readonly customer: string;
    readonly total: number;
    /** What was taken for it in cash, the tip in it. */
    readonly cash: number;
  }[];
  /** The change they left with. */
  readonly float: number;
  readonly expected: number;
  readonly counted: number;
  readonly difference: number;
};

/** The couriers' accounts: the cash of the doors, until it is handed over to the till. */
type Couriers = {
  readonly state: () => CourierState;
  /** Gives a courier change to leave with. */
  readonly float: (courier: string, amount: number) => void;
  /** Takes the cash a courier brought; what is short or over is written as it is. */
  readonly settle: (courier: string, counted: number) => string;
  readonly reverse: (settlement: string, reason: string) => void;
  readonly paper: (settlement: string) => SettlementPaper;
};

const COURIER = DUTIES.find(({ value }) => value === "courier")
  ?.label as string;

const createCouriers = (
  data: DataContext,
  {
    days,
    now,
    services: { employee, treasury },
    till,
  }: {
    readonly days: BusinessDays;
    readonly now: () => string;
    readonly services: RestaurantServices;
    readonly till: Till;
  }
): Couriers => {
  const { db } = data;
  const store = createStore<SettlementRow>(
    data,
    RESTAURANT_TABLE.courier_settlement
  );
  const deliveries = createStore<{ id: string; version: number }>(
    data,
    RESTAURANT_TABLE.delivery
  );
  const nameOf = (courier: string): string => {
    const card = employee.staff.get(courier as never);
    if (card === null)
      throw restaurantError("NOT_FOUND", "Kurye bulunamadı.", "courier");
    return card.name;
  };
  const isReversed = (settlement: string): boolean =>
    store.list({ where: "reverses_id = ?", params: [settlement] }).length > 0;
  const move = (
    kind: string,
    accountId: string,
    amount: number,
    courier: string
  ): MovementId | null =>
    amount === 0
      ? null
      : treasury.recordMovement({
          kind,
          accountId: accountId as never,
          amount: amount as Kurus,
          date: days.need().date,
          method: "cash",
          partyName: nameOf(courier),
          sourceType: COURIER_OWNER,
          sourceId: courier,
        }).id;
  const need = (settlement: string): SettlementRow => {
    const row = store.get(settlement);
    if (row === undefined || row.reverses_id !== null)
      throw restaurantError("NOT_FOUND", "Teslim alınan para bulunamadı.");
    return row;
  };
  return {
    state: () => ({
      couriers: db
        .prepare(
          `SELECT * FROM (SELECT s.id AS id, s.name AS name, NULLIF(c.phone_e164, '') AS phone,
              s.name_sort AS sort, s.status = 'active' AND s.title = ?1 AS isCourier,
              COALESCE((SELECT SUM(m.amount) FROM treasury_movement m
                JOIN treasury_account a ON a.id = m.account_id
                WHERE a.owner_type = ?2 AND a.owner_id = s.id AND a.deleted_at IS NULL), 0) AS cash,
              (SELECT COUNT(*) FROM restaurant_delivery d JOIN restaurant_order o ON o.id = d.order_id
                WHERE d.courier_id = s.id AND d.status = 'on_the_way' AND NOT ${OFF_SQL}
                  AND d.deleted_at IS NULL) AS onTheWay,
              (SELECT COUNT(*) FROM restaurant_delivery d WHERE d.courier_id = s.id
                AND d.status = 'delivered' AND d.settlement_id IS NULL
                AND d.deleted_at IS NULL) AS delivered
            FROM employee_staff s JOIN party_contact c ON c.id = s.contact_id
            WHERE s.deleted_at IS NULL)
          WHERE isCourier = 1 OR cash <> 0 OR onTheWay > 0 OR delivered > 0
          ORDER BY sort, id`
        )
        .all(COURIER, COURIER_OWNER)
        .map((row) => {
          const { cash, delivered, id, name, onTheWay, phone } =
            row as CourierState["couriers"][number];
          return { id, name, phone, cash, onTheWay, delivered };
        }),
      settlements: store
        .list({
          where: "business_day_id = ? AND reverses_id IS NULL",
          params: [days.state().open?.id ?? ""],
          orderBy: "at DESC, id DESC",
        })
        .map(
          ({
            at,
            counted,
            courier_id,
            difference,
            expected,
            id,
          }): CourierSettlement => ({
            id,
            courier: nameOf(courier_id),
            at,
            expected,
            counted,
            difference,
            isReversed: isReversed(id),
          })
        ),
    }),
    float: (courier, amount) => {
      nameOf(courier);
      move("courier_float", till.cash().id, amount, courier);
      move("courier_float_in", till.courier(courier).id, amount, courier);
    },
    settle: (courier, counted) => {
      const name = nameOf(courier);
      const { balance, id: account } = till.courier(courier);
      const brought = db
        .prepare(
          `SELECT d.id AS id, d.version AS version, o.no AS no, c.name AS customer,
              (SELECT COALESCE(SUM(CASE l.is_comp WHEN 1 THEN 0 ELSE l.amount - l.discount END), 0)
                FROM restaurant_order_line l WHERE l.order_id = o.id AND l.deleted_at IS NULL) AS total,
              (SELECT COALESCE(SUM(m.amount), 0) FROM treasury_movement m
                WHERE m.account_id = ?2 AND m.id IN (SELECT y.treasury_movement_id
                  FROM restaurant_payment y WHERE y.order_id = o.id UNION SELECT y.tip_movement_id
                  FROM restaurant_payment y WHERE y.order_id = o.id)
                AND NOT EXISTS (SELECT 1 FROM restaurant_payment r JOIN restaurant_payment y
                  ON y.id = r.reverses_id WHERE m.id IN (y.treasury_movement_id, y.tip_movement_id))) AS cash
            FROM restaurant_delivery d JOIN restaurant_order o ON o.id = d.order_id
            JOIN party_contact c ON c.id = o.contact_id
            WHERE d.courier_id = ?1 AND d.status = 'delivered' AND d.settlement_id IS NULL
              AND d.deleted_at IS NULL ORDER BY d.delivered_at, d.id`
        )
        .all(courier, account) as (SettlementPaper["orders"][number] & {
        id: string;
        version: number;
      })[];
      if (balance === 0 && counted === 0 && brought.length === 0)
        throw restaurantError(
          "WRONG_STATUS",
          `${name}: teslim alınacak para ya da sipariş yok.`
        );
      const difference = counted - balance;
      const over =
        difference > 0
          ? move("courier_over", account, difference, courier)
          : null;
      const out = move("courier_handover", account, counted, courier);
      const short =
        difference < 0
          ? move("courier_short", account, 0 - difference, courier)
          : null;
      const { id: settlement } = store.insert({
        business_day_id: days.need().id,
        courier_id: courier,
        expected: balance,
        counted,
        difference,
        out_movement_id: out,
        in_movement_id: move(
          "courier_handover_in",
          till.cash().id,
          counted,
          courier
        ),
        difference_movement_id: over ?? short,
        data_json: {
          courier: name,
          orders: brought.map(({ cash, customer, no, total }) => ({
            no,
            customer,
            total,
            cash,
          })),
          float: balance - brought.reduce((sum, { cash }) => sum + cash, 0),
        } as unknown as JsonValue,
        at: now(),
      } as never);
      for (const { id, version } of brought)
        deliveries.update(id, version, { settlement_id: settlement } as never);
      return settlement;
    },
    reverse: (id, reason) => {
      const row = need(id);
      if (isReversed(id))
        throw restaurantError(
          "WRONG_STATUS",
          "Bu paranın teslim alınması zaten geri alınmış."
        );
      const { date, id: today } = days.need();
      if (row.business_day_id !== today)
        throw restaurantError(
          "PERIOD_LOCKED",
          "Bu paranın teslim alındığı günün sonu alındı; geri alınmaz."
        );
      // In the order that never takes an account below zero.
      const money = [
        row.in_movement_id,
        ...(row.difference > 0
          ? [row.out_movement_id, row.difference_movement_id]
          : [row.difference_movement_id, row.out_movement_id]),
      ];
      for (const movement of money)
        if (movement !== null) treasury.takeBack(movement, { date, reason });
      store.insert({
        business_day_id: today,
        courier_id: row.courier_id,
        expected: 0 - row.expected,
        counted: 0 - row.counted,
        difference: 0 - row.difference,
        data_json: {} as JsonValue,
        reverses_id: id,
        at: now(),
      } as never);
      for (const { id: delivery, version } of deliveries.list({
        where: "settlement_id = ?",
        params: [id],
      }))
        deliveries.update(delivery, version, { settlement_id: null } as never);
    },
    paper: (id) => {
      const { at, counted, data_json, difference, expected } = need(id);
      return {
        ...(JSON.parse(data_json) as Pick<
          SettlementPaper,
          "courier" | "float" | "orders"
        >),
        at,
        expected,
        counted,
        difference,
      };
    },
  };
};

export type { Couriers };
export { createCouriers };
