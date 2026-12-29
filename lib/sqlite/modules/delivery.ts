import { uniqueKey } from "@handijitcom/data";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  operation,
  operationTable,
  replaceChildren,
  tableRecord,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import {
  OUTPUT,
  restaurantError,
  SETTING,
  ZONE,
} from "@handijitcom/engine-restaurant";
import type {
  DeliveryDetail,
  DeliveryView,
  OrderAnswer,
} from "@handijitcom/engine-restaurant";
import { z } from "zod";

import { createDeliveryList, DELIVERY_TABS } from "../delivery-list";
import type { DeliveryTab } from "../delivery-list";
import {
  accept,
  debtTerms,
  destination,
  id,
  kurus,
  money,
  nothing,
  paymentLines,
  written,
} from "../input";
import { distinct, freeKey } from "../names";
import { RESTAURANT_TABLE } from "../schema";
import type { RestaurantWorld } from "../world";

type Neighborhood = {
  readonly name: string;
  readonly district: string | null;
  readonly city: string | null;
};
/** Moda, Kadıköy, İstanbul: as much of it as is written. */
const nearText = ({ city, district, name }: Neighborhood): string =>
  [name, district, city].filter(Boolean).join(", ");

const zoneRecord = ({ data }: RestaurantWorld): RecordService =>
  tableRecord(data, {
    table: RESTAURANT_TABLE.delivery_zone,
    select:
      "t.name AS name, t.min_order AS min_order, t.fee AS fee, t.eta_min AS eta_min",
    name: "t.name_key",
    sorts: { name: "t.name_key" },
    keys: { name: "name_key" },
    read: ({ id: zone }) => ({
      neighborhoods: (
        data.db
          .prepare(
            `SELECT name, NULLIF(district, '') AS district, NULLIF(city, '') AS city
              FROM restaurant_zone_neighborhood
              WHERE zone_id = ? AND deleted_at IS NULL ORDER BY sort`
          )
          .all(zone) as Neighborhood[]
      ).map((row) => ({ ...row })),
    }),
    write: ({ previous, value }) => {
      const name = value("name") as string;
      return {
        name,
        name_key: freeKey(data, "restaurant_delivery_zone", name, previous?.id),
        min_order: value("min_order") ?? 0,
        fee: value("fee") ?? 0,
        eta_min: value("eta_min"),
      };
    },
    saved: (zone, { value }) => {
      const rows = distinct(
        value("neighborhoods") as readonly Neighborhood[],
        nearText,
        "neighborhoods"
      );
      for (const row of rows) {
        const other = data.db
          .prepare(
            `SELECT z.name AS name FROM restaurant_zone_neighborhood n
              JOIN restaurant_delivery_zone z ON z.id = n.zone_id AND z.deleted_at IS NULL
              WHERE n.name_key = ? AND n.district_key = ? AND n.city_key = ?
                AND n.zone_id <> ? AND n.deleted_at IS NULL`
          )
          .get(
            uniqueKey(row.name),
            uniqueKey(row.district ?? ""),
            uniqueKey(row.city ?? ""),
            zone
          ) as { name: string } | undefined;
        // An address is in one zone.
        if (other !== undefined)
          throw restaurantError(
            "CONFLICT",
            `${nearText(row)} zaten “${other.name}” bölgesinde.`,
            "neighborhoods"
          );
      }
      replaceChildren(
        data,
        RESTAURANT_TABLE.zone_neighborhood,
        { zone_id: zone },
        ["name_key", "district_key", "city_key"],
        rows.map(({ city, district, name }, sort) => ({
          name,
          name_key: uniqueKey(name),
          district: district ?? "",
          district_key: uniqueKey(district ?? ""),
          city: city ?? "",
          city_key: uniqueKey(city ?? ""),
          sort,
        }))
      );
    },
  });

/** `delivery`: the orders that leave the place, their zones and the couriers' accounts. */
const deliveryModule = (world: RestaurantWorld): OperationTable => {
  const {
    bridge,
    clock,
    couriers,
    data,
    deliveries,
    operations,
    orders,
    outputs,
    papers,
    payments,
    services: { answered },
    settings,
  } = world;
  const { counts, list } = createDeliveryList(data, clock.now);
  const viewOf = (order: string): DeliveryView => {
    const [row] = list({ order }).rows;
    if (row === undefined)
      throw restaurantError("NOT_FOUND", "Paket sipariş bulunamadı.");
    return row;
  };
  const detail = (order: string): DeliveryDetail => ({
    delivery: viewOf(order),
    order: orders.view(order),
  });
  return {
    ...bridge(ZONE, zoneRecord(world)),
    ...operationTable(operations, "delivery", {
      "delivery.list": operation({
        input: z.object({
          tab: z.enum(DELIVERY_TABS as unknown as [DeliveryTab]).optional(),
          search: z.string().max(200).optional(),
          offset: z.number().int().min(0).optional(),
          limit: z.number().int().min(1).max(500).optional(),
        }),
        run: list,
      }),
      "delivery.counts": operation({ input: nothing, run: counts }),
      "delivery.get": operation({
        input: z.object({ order: id }),
        run: ({ order }) => detail(order),
      }),
      // Where orders came from before, the most used first.
      "delivery.channels": operation({
        input: nothing,
        run: () =>
          (
            data.db
              .prepare(
                `SELECT channel FROM restaurant_order WHERE channel <> '' AND deleted_at IS NULL
                  AND kind IN ('delivery', 'pickup') GROUP BY channel
                  ORDER BY COUNT(*) DESC, channel LIMIT 8`
              )
              .all() as { channel: string }[]
          ).map(({ channel }) => channel),
      }),
      "delivery.zone.of": operation({
        input: z.object({ address: id }),
        run: ({ address }) => {
          const zone = deliveries.zoneOf(address);
          return {
            zone: zone?.id ?? null,
            fee: zone?.fee ?? 0,
            minOrder: zone?.min_order ?? 0,
            minutes: zone?.eta_min ?? null,
            // Without any zone written nothing is outside.
            isOutside:
              zone === null &&
              data.db
                .prepare(
                  "SELECT 1 FROM restaurant_delivery_zone WHERE deleted_at IS NULL LIMIT 1"
                )
                .get() !== undefined,
            rule: settings.read(SETTING.outOfZone),
          };
        },
      }),
      "delivery.update": operation({
        input: z.object({ order: id, ...destination }),
        undo: "Teslimat bilgileri",
        run: ({ order, ...to }) => {
          deliveries.update(order, to);
          return detail(order);
        },
      }),
      "delivery.slip": operation({
        input: z.object({ order: id }),
        write: true,
        run: ({ order }) => {
          const { delivery, order: view } = detail(order);
          const paper = papers.keep("address", order, {
            no: view.no,
            isPickup: delivery.isPickup,
            customer: delivery.contact,
            phone: delivery.phone,
            address: delivery.address,
            addressNote: delivery.addressNote,
            zone: delivery.zone,
            channel: [delivery.channel, delivery.externalRef]
              .filter(Boolean)
              .join(" "),
            note: view.note,
            openedAt: delivery.openedAt,
            dueAt: delivery.dueAt,
            lines: view.lines
              .filter(({ qty }) => qty !== 0)
              .map(({ name, portion, qty }) => ({
                qty,
                name: [name, portion].filter(Boolean).join(" · "),
              })),
            total: view.total,
            due: view.due,
          });
          return { slip: paper.id, seq: paper.seq };
        },
      }),
      "delivery.out": operation({
        input: z.object({
          orders: z.array(id).min(1, "Sipariş seçin.").max(50),
          courier: id,
        }),
        undo: "Kuryeye verme",
        run: ({ courier, orders: chosenOrders }) => {
          deliveries.out(chosenOrders, courier);
          return {};
        },
      }),
      "delivery.delivered": operation({
        input: z.object({
          order: id,
          payments: paymentLines.default([]),
          ...debtTerms,
        }),
        undo: "Teslim",
        run: ({ order, payments: lines, ...terms }): OrderAnswer => {
          let tickets: readonly string[] = [];
          if (orders.view(order).closedAt === null) {
            tickets = payments.pay(order, { payments: lines, ...terms });
            if (orders.view(order).closedAt !== null)
              outputs.render({ output: OUTPUT.paymentSlip, record: order });
          }
          deliveries.delivered(order);
          return { order: orders.view(order), tickets };
        },
      }),
      "delivery.returned": operation({
        input: z.object({ order: id }),
        undo: "Geri dönen sipariş",
        run: ({ order }) => {
          deliveries.returned(order);
          return detail(order);
        },
      }),
      "delivery.couriers": operation({ input: nothing, run: couriers.state }),
      "delivery.float": operation({
        input: z.object({ courier: id, amount: kurus, accept }),
        write: true,
        run: ({ accept: yes, amount, courier }) => {
          answered(yes, () => couriers.float(courier, amount));
          return {};
        },
      }),
      "delivery.settle": operation({
        input: z.object({ courier: id, counted: money }),
        write: true,
        run: ({ counted, courier }) => {
          const settlement = couriers.settle(courier, counted);
          outputs.render({
            output: OUTPUT.courierStatement,
            record: settlement,
          });
          return { id: settlement };
        },
      }),
      "delivery.settle.reverse": operation({
        input: z.object({ settlement: id, reason: written }),
        write: true,
        run: ({ reason, settlement }) => {
          couriers.reverse(settlement, reason);
          return {};
        },
      }),
    }),
  };
};

export { deliveryModule };
