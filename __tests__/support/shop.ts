// A place that brings its orders, for the scenarios of Paket servis and of the couriers.
import type {
  CashState,
  CourierState,
  DeliveryDetail,
  DeliveryView,
  OrderAnswer,
  OrderView,
  TenderChoice,
} from "@handijitcom/engine-restaurant";
import { expect } from "vitest";

import { openVenue } from "./restaurant";
import type { AnyRow, Venue } from "./restaurant";

const TL = 100;

type Shop = Venue & {
  readonly tender: (kind: string) => string;
  readonly customer: (name: string, phone?: string) => AnyRow;
  readonly address: (
    contact: string,
    neighborhood?: string,
    values?: Readonly<Record<string, unknown>>
  ) => AnyRow;
  readonly zone: (
    name: string,
    neighborhoods: readonly string[],
    values?: Readonly<Record<string, unknown>>
  ) => AnyRow;
  readonly courier: (name: string) => AnyRow;
  /** Orders one of a product, brought to an address unless `open` says else. */
  readonly bring: (
    contact: string,
    delivery: Readonly<Record<string, unknown>>,
    open?: Readonly<Record<string, unknown>>
  ) => OrderView;
  readonly add: (order: string, price: number) => OrderView;
  readonly delivery: (order: string) => DeliveryView;
  readonly couriers: () => CourierState;
  readonly refused: (channel: string, input: unknown) => string;
  readonly undo: () => void;
  readonly till: () => CashState;
};

const shop = (options: Parameters<typeof openVenue>[0] = {}): Shop => {
  const place = openVenue(options);
  const product = (price: number): string =>
    (
      place
        .rows("catalog.product")
        .find(({ name }) => name === `Ürün ${String(price)}`) ??
      place.product(`Ürün ${String(price)}`, price, {
        station: place.rows("kitchen.station")[0]?.id,
      })
    ).id;
  return {
    ...place,
    tender: (kind) =>
      (
        place
          .call<readonly TenderChoice[]>("treasury.tenders")
          .find((each) => each.kind === kind) as TenderChoice
      ).id,
    customer: (name, phone = "0532 111 22 33") =>
      place.save("party.contact", { name, kind: "customer", phone }),
    address: (contact, neighborhood = "Moda", values = {}) =>
      place.save("party.address", {
        contact,
        label: "Ev",
        neighborhood,
        address: "Çiçek Sok. No 5 D 3",
        district: "Kadıköy",
        city: "İstanbul",
        ...values,
      }),
    zone: (name, neighborhoods, values = {}) =>
      place.save("delivery.zone", {
        name,
        neighborhoods: neighborhoods.map((each) => ({ name: each })),
        ...values,
      }),
    courier: (name) => place.save("staff.employee", { name, duty: "courier" }),
    bring: (contactId, delivery, open = {}) =>
      place.call<OrderAnswer>("orders.line.add", {
        order: null,
        open: { kind: "delivery", contactId, delivery, ...open },
        line: { product: product(200 * TL) },
      }).order,
    add: (order, price) =>
      place.call<OrderAnswer>("orders.line.add", {
        order,
        line: { product: product(price) },
      }).order,
    delivery: (order) =>
      place.call<DeliveryDetail>("delivery.get", { order }).delivery,
    couriers: () => place.call<CourierState>("delivery.couriers"),
    refused: (channel, input) => {
      const answer = place.answer<{
        ok: boolean;
        message: string;
        fields?: { message: string }[];
      }>(channel, input);
      expect(answer.ok).toBe(false);
      return answer.fields?.[0]?.message ?? answer.message;
    },
    undo: () => {
      const { step } = place.call<{ step: number }>("core.undo.peek");
      place.call("core.undo", { step });
    },
    till: () => place.call<CashState>("treasury.state"),
  };
};

export type { Shop };
export { shop, TL };
