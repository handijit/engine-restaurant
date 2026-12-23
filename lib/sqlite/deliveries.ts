import { uniqueKey } from "@handijitcom/data";
import type { JsonValue } from "@handijitcom/data";
import { createStore } from "@handijitcom/data/sqlite";
import type { DataContext } from "@handijitcom/data/sqlite";
import type { AddressId, ContactAddress } from "@handijitcom/domain-party";
import type { Account } from "@handijitcom/domain-treasury";
import { restaurantError, SETTING } from "@handijitcom/engine-restaurant";
import type { DeliveryStep } from "@handijitcom/engine-restaurant";
import type { SettingStore } from "@handijitcom/engine-kit/sqlite";

import type { Audit, GivenReason } from "./audit";
import type { BusinessDays } from "./business-day";
import type { NewOrder, Orders } from "./orders";
import { RESTAURANT_TABLE } from "./schema";
import type { RestaurantServices } from "./services";
import type { Till } from "./till";

type DeliveryRow = {
  readonly id: string;
  readonly version: number;
  readonly business_day_id: string;
  readonly order_id: string;
  readonly address_id: string | null;
  readonly address: string;
  readonly address_note: string;
  readonly zone_id: string | null;
  readonly status: DeliveryStep;
  readonly courier_id: string | null;
  readonly due_at: string | null;
  readonly out_at: string | null;
  readonly delivered_at: string | null;
  readonly settlement_id: string | null;
};
type Zone = {
  readonly id: string;
  readonly name: string;
  readonly min_order: number;
  readonly fee: number;
  readonly eta_min: number | null;
};

/** Where an order goes and what bringing it costs. */
type Destination = {
  readonly address?: string | undefined;
  /** Default the zone that has the address's neighbourhood; null: outside every zone. */
  readonly zone?: string | null | undefined;
  /** Default the zone's. */
  readonly fee?: number | undefined;
  /** In how many minutes it was promised; default the zone's. */
  readonly minutes?: number | null | undefined;
  /** Why it is brought outside the zones. */
  readonly reason?: GivenReason | null | undefined;
};

type Deliveries = {
  /** Opens an order that leaves the place, brought or fetched. */
  readonly open: (order: NewOrder, to: Destination) => string;
  readonly update: (order: string, to: Destination) => void;
  /** The zone of an address, by its neighbourhood. */
  readonly zoneOf: (address: string) => Zone | null;
  /** Gives orders to a courier, or to another one. */
  readonly out: (orders: readonly string[], courier: string) => void;
  /** It is with the customer; nothing of it is left unpaid. */
  readonly delivered: (order: string) => void;
  /** It came back. */
  readonly returned: (order: string) => void;
  readonly of: (order: string) => DeliveryRow | null;
  /** Whose pocket the cash of an order goes into; null: the till. */
  readonly purseOf: (order: string) => Account | null;
};

const MINUTE_MS = 60_000;
const NOT_FOUND = "Paket sipariş bulunamadı.";

/** An address in one line, as a slip and a list say it. */
const addressText = ({
  address,
  city,
  district,
  neighborhood,
}: ContactAddress): string =>
  [neighborhood, address, [district, city].filter(Boolean).join(" / ")]
    .filter(Boolean)
    .join(", ");

/** The orders that leave the place: where they go, who brings them and what bringing costs. */
const createDeliveries = (
  data: DataContext,
  {
    audit,
    days,
    now,
    orders,
    services: { employee, party },
    settings,
    till,
  }: {
    readonly audit: Audit;
    readonly days: BusinessDays;
    readonly now: () => string;
    readonly orders: Orders;
    readonly services: RestaurantServices;
    readonly settings: SettingStore;
    readonly till: Till;
  }
): Deliveries => {
  const { db } = data;
  const store = createStore<DeliveryRow>(data, RESTAURANT_TABLE.delivery);
  const zones = createStore<Zone>(data, RESTAURANT_TABLE.delivery_zone);
  const of: Deliveries["of"] = (order) =>
    store.list({ where: "order_id = ?", params: [order] })[0] ?? null;
  const need = (order: string): DeliveryRow => {
    const row = of(order);
    if (row === null) throw restaurantError("NOT_FOUND", NOT_FOUND);
    return row;
  };
  const write = (
    { id, version }: DeliveryRow,
    values: Readonly<Record<string, JsonValue>>
  ): void => {
    store.update(id, version, values);
  };
  /** A delivery on its way through: one that arrived, or was cancelled, stays as it is. */
  const going = (order: string): DeliveryRow => {
    const row = need(order);
    if (row.status === "delivered")
      throw restaurantError("WRONG_STATUS", "Sipariş teslim edilmiş.");
    if (orders.view(order).status === "cancelled")
      throw restaurantError("WRONG_STATUS", "Sipariş iptal edilmiş.");
    return row;
  };

  const addressOf = (id: string, contact: string | null): ContactAddress => {
    const address = party.addresses.get(id as AddressId);
    if (address === null || address.contactId !== contact)
      throw restaurantError("INVALID", "Müşterinin adresini seçin.", "address");
    return address;
  };
  /** How well what a zone says of a place fits the address: null when it is another place. */
  const fit = (said: string, asked: string): number | null =>
    said === "" || asked === "" ? 0 : said === asked ? 1 : null;
  const zoneNear = ({
    city,
    district,
    neighborhood,
  }: ContactAddress): Zone | null => {
    const rows = db
      .prepare(
        `SELECT n.zone_id AS id, n.district_key AS district, n.city_key AS city
          FROM restaurant_zone_neighborhood n
          JOIN restaurant_delivery_zone z ON z.id = n.zone_id AND z.deleted_at IS NULL
          WHERE n.name_key = ? AND n.deleted_at IS NULL`
      )
      .all(uniqueKey(neighborhood)) as {
      id: string;
      district: string;
      city: string;
    }[];
    const fits = rows
      .flatMap((row) => {
        const near = fit(row.district, uniqueKey(district));
        const far = fit(row.city, uniqueKey(city));
        return near === null || far === null
          ? []
          : [{ id: row.id, score: near + far }];
      })
      .toSorted((a, b) => b.score - a.score);
    const [best, next] = fits;
    // Two places of that name and no telling which: the user picks the zone.
    return best === undefined || next?.score === best.score
      ? null
      : (zones.get(best.id) as Zone);
  };
  /** The zone of an address, chosen or found; outside all of them is refused or says why. */
  const zoneFor = (
    address: ContactAddress,
    { reason, zone }: Destination
  ): { readonly zone: Zone | null; readonly isOutside: boolean } => {
    const chosen =
      zone === undefined
        ? zoneNear(address)
        : zone === null
          ? null
          : (zones.get(zone) ?? null);
    // A place that wrote no zones brings everywhere.
    if (chosen !== null || zones.list({ limit: 1 }).length === 0)
      return { zone: chosen, isOutside: false };
    if (settings.read(SETTING.outOfZone) === "block")
      throw restaurantError(
        "BLOCKED",
        "Adres teslimat bölgelerinin dışında; sipariş alınmaz.",
        "zone"
      );
    if (reason === undefined || reason === null)
      throw restaurantError(
        "INVALID",
        "Adres teslimat bölgelerinin dışında. Nedenini seçin.",
        "reason"
      );
    return { zone: null, isOutside: true };
  };
  const dueAt = (
    from: string,
    minutes: number | null | undefined
  ): string | null =>
    minutes === null || minutes === undefined
      ? null
      : new Date(Date.parse(from) + minutes * MINUTE_MS).toISOString();
  const sayOutside = (order: string, reason: GivenReason): void => {
    const { total, waiterId } = orders.view(order);
    audit.write({
      action: "out_of_zone",
      orderId: order,
      amount: total,
      reason: audit.reasonOf("out_of_zone", reason),
      note: reason.note,
      staffId: waiterId,
    });
  };
  /** Of an order that is fetched, the shop is the address. */
  const noFee = ({ address, fee }: Destination): void => {
    if ((fee ?? 0) > 0 || address !== undefined)
      throw restaurantError(
        "INVALID",
        "Gel al siparişinde adres ve teslimat ücreti olmaz.",
        "fee"
      );
  };

  return {
    of,
    zoneOf: (id) => {
      const address = party.addresses.get(id as AddressId);
      return address === null ? null : zoneNear(address);
    },
    open: (given, to) => {
      const contact = given.contactId ?? null;
      if (contact === null)
        throw restaurantError("INVALID", "Müşteriyi seçin.", "contactId");
      const isBrought = given.kind === "delivery";
      if (!isBrought) noFee(to);
      const address = isBrought ? addressOf(to.address ?? "", contact) : null;
      const { isOutside, zone } =
        address === null
          ? { isOutside: false, zone: null }
          : zoneFor(address, to);
      const order = orders.open(given);
      store.insert({
        business_day_id: days.need().id,
        order_id: order,
        address_id: address?.id ?? null,
        address: address === null ? "" : addressText(address),
        address_note: address?.accessNote ?? "",
        zone_id: zone?.id ?? null,
        due_at: dueAt(
          now(),
          to.minutes === undefined ? zone?.eta_min : to.minutes
        ),
      });
      orders.setFee(order, to.fee ?? zone?.fee ?? 0);
      if (isOutside) sayOutside(order, to.reason as GivenReason);
      return order;
    },
    update: (order, to) => {
      const row = going(order);
      const { closedAt, contactId, kind, openedAt } = orders.view(order);
      if (kind !== "delivery") noFee(to);
      const moves = to.address !== undefined || to.zone !== undefined;
      const address = moves
        ? addressOf(to.address ?? (row.address_id as string), contactId)
        : null;
      const { isOutside, zone } =
        address === null
          ? { isOutside: false, zone: null }
          : zoneFor(address, to);
      write(row, {
        ...(address === null
          ? {}
          : {
              address_id: address.id,
              address: addressText(address),
              address_note: address.accessNote,
              zone_id: zone?.id ?? null,
            }),
        ...(to.minutes === undefined
          ? {}
          : { due_at: dueAt(openedAt, to.minutes) }),
      });
      // What is paid stays as it was paid, unless another fee is asked for by hand.
      const fee =
        to.fee ??
        (address === null || closedAt !== null ? undefined : (zone?.fee ?? 0));
      if (fee !== undefined) orders.setFee(order, fee);
      if (isOutside) sayOutside(order, to.reason as GivenReason);
    },
    out: (chosen, courier) => {
      const card = employee.staff.get(courier as never);
      if (card === null)
        throw restaurantError("INVALID", "Kuryeyi seçin.", "courier");
      for (const order of chosen) {
        const row = going(order);
        const view = orders.view(order);
        if (view.kind !== "delivery")
          throw restaurantError(
            "WRONG_STATUS",
            `${view.name}: müşteri kendisi alacak; kuryeye verilmez.`
          );
        if (view.hasDrafts || view.heldCourses.length > 0)
          throw restaurantError(
            "WRONG_STATUS",
            `${view.name}: mutfağa gönderilmemiş ürün var; önce gönderin.`
          );
        write(row, {
          status: "on_the_way",
          courier_id: courier,
          out_at: now(),
        });
      }
    },
    delivered: (order) => {
      const row = going(order);
      const { due, kind } = orders.view(order);
      if (kind === "delivery" && row.status !== "on_the_way")
        throw restaurantError("WRONG_STATUS", "Önce siparişi kuryeye verin.");
      if (due > 0)
        throw restaurantError(
          "INVALID",
          "Ödemesi yazılmadan teslim edilmez. Sonra ödenecekse veresiye yazın.",
          "payments"
        );
      write(row, { status: "delivered", delivered_at: now() });
    },
    returned: (order) => {
      const row = going(order);
      if (row.status !== "on_the_way")
        throw restaurantError("WRONG_STATUS", "Sipariş yolda değil.");
      write(row, { status: "returned" });
    },
    purseOf: (order) => {
      const row = of(order);
      return row === null ||
        row.courier_id === null ||
        row.settlement_id !== null ||
        (row.status !== "on_the_way" && row.status !== "delivered")
        ? null
        : till.courier(row.courier_id);
    },
  };
};

export type { Deliveries, DeliveryRow, Destination };
export { createDeliveries };
