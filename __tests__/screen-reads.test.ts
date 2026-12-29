// A page whose read is refused never opens: the data process answers each read a record's page waits
// for, over the sample, and again once everything that can be taken back, closed or removed is.
import { ALL_RECORDS } from "@handijitcom/engine-restaurant";
import { expect, test } from "vitest";

import { KG, larder } from "./support/larder";
import type { AnyRow } from "./support/restaurant";

type Read = readonly [channel: string, input: unknown];

const REASON = "Yanlış yazıldı";
/** What the page of a record reads, by the list it is opened from. */
const PAGES = [
  ["orders.list", "orders.detail", "order"],
  ["orders.list", "orders.get", "order"],
  ["inventory.goods", "inventory.goods.detail", "goods"],
  ["inventory.orders", "inventory.order.detail", "order"],
  ["inventory.count.list", "inventory.count.detail", "count"],
  ["inventory.material:list", "inventory.detail", "material"],
  ["inventory.material:list", "inventory.movements", "material"],
  ["catalog.product:list", "recipes.of", "product"],
  ["catalog.option-group:list", "recipes.options", "group"],
  ["pricing.promotion:list", "pricing.result", "campaign"],
  ["party.contact:list", "party.account.state", "contact"],
  ["party.contact:list", "party.account.statement", "contact"],
  ["party.contact:list", "party.duplicates.merged", "contact"],
  ["party.contact:list", "party.fields.of", "contact"],
  ["party.contact:list", "party.orders", "contact"],
  ["billing.invoice:list", "billing.invoice.detail", "invoice"],
] as const;
/** What takes a record back, gives it up or closes it. */
const ENDS = [
  ["billing.invoice:list", "billing.invoice.cancel", "invoice"],
  ["orders.list", "orders.cancel", "order"],
  ["inventory.count.list", "inventory.count.reverse", "count"],
  ["inventory.count.list", "inventory.count.cancel", "count"],
  ["inventory.orders", "inventory.order.cancel", "order"],
  ["inventory.orders", "inventory.order.close", "order"],
  ["inventory.goods", "inventory.goods.reverse", "goods"],
] as const;

test.each(["restaurant", "fast_food"])(
  "the pages of a %s open whatever became of the record",
  (kind) => {
    const place = larder({ kind, at: "2026-12-22T15:00" });
    place.call("sample.load");
    /** The rows of a list; a section this kind of place has not is not asked. */
    const every = (channel: string): readonly AnyRow[] => {
      try {
        return place.call<{ rows: readonly AnyRow[] }>(channel, { limit: 200 })
          .rows;
      } catch (error) {
        if ((error as { code?: string }).code === "ENGINE_MODULE_OFF")
          return [];
        throw error;
      }
    };
    const isAnswered = ([channel, input]: Read): boolean => {
      try {
        place.call(channel, input);
        return true;
      } catch {
        return false;
      }
    };
    // What the sample has not: an issued invoice, an order given to a supplier and two counts.
    const buyer = place.customer("Fatura Alıcısı");
    const paid = every("orders.list").find(({ id }) =>
      isAnswered(["billing.invoice.draft", { order: id, contact: buyer.id }])
    );
    expect(paid).toBeDefined();
    for (const { id, version } of every("billing.invoice:list"))
      isAnswered(["billing.invoice.issue", { invoice: id, version }]);
    const supplier = place.save<AnyRow>("party.contact", {
      name: "Toptancı",
      kind: "supplier",
    });
    const rice = place.material("Baldo pirinç");
    const buy = (): string =>
      place.call<{ id: string }>("inventory.order.save", {
        supplier: supplier.id,
        lines: [{ material: rice.id, qty: KG, unitPrice: 0, vatRate: 100 }],
      }).id;
    buy();
    // One waits for all of it, one for the rest of it.
    for (const part of [0, KG / 2]) {
      const { id, version, lines } = place.call<
        AnyRow & { readonly lines: readonly { readonly id: string }[] }
      >("inventory.order.detail", { order: buy() });
      place.call("inventory.order.give", { order: id, version });
      if (part > 0)
        place.receive(
          [{ material: rice.id, qty: part, orderLine: lines[0]?.id }],
          { supplier: supplier.id, order: id }
        );
    }
    for (const act of ["post", "none"] as const) {
      const { id } = place.call<{ id: string }>("inventory.count.start", {
        warehouse: null,
      });
      place.call("inventory.count.set", {
        count: id,
        material: rice.id,
        counted: KG,
      });
      if (act === "post") place.call("inventory.count.post", { count: id });
    }

    /** The names a product's, a menu's and a campaign's page asks one by one. */
    const named = (): Read[] =>
      (
        [
          ["pricing.promotion", "products", "catalog.product"],
          ["pricing.promotion", "menus", "catalog.menu"],
          ["pricing.promotion", "groups", "catalog.group"],
          ["catalog.product", "option_groups", "catalog.option-group"],
          ["catalog.menu", "option_groups", "catalog.option-group"],
          ["catalog.product", "choices", "catalog.product"],
          ["catalog.menu", "choices", "catalog.product"],
        ] as const
      ).flatMap(([record, field, of]) =>
        every(`${record}:list`)
          .map(({ id }) => place.call<AnyRow>(`${record}:get`, id)[field])
          .flatMap((ids) => (ids ?? []) as (string | { product: string })[])
          .map((each): Read => [
            `${of}:get`,
            typeof each === "string" ? each : each.product,
          ])
      );
    const readAll = (): void => {
      const reads: Read[] = [
        ...PAGES.flatMap(([list, channel, key]) =>
          every(list).map(({ id }): Read => [channel, { [key]: id }])
        ),
        ...ALL_RECORDS.flatMap(({ channel = "" }) =>
          every(`${channel}:list`).map(({ id }): Read => [`${channel}:get`, id])
        ),
        ...named(),
      ];
      expect(new Set(reads.map(([channel]) => channel)).size).toBeGreaterThan(
        20
      );
      expect(reads.filter((read) => !isAnswered(read))).toEqual([]);
    };
    readAll();

    const reasonId = place.reason("cancel");
    const ended = ENDS.filter(
      ([list, channel, key]) =>
        every(list).filter(({ id }) =>
          isAnswered([
            channel,
            {
              [key]: id,
              reason: REASON,
              reasonId,
              // What was made and what was paid are asked for only when there is any.
              isPrepared: true,
              money: "returned",
            },
          ])
        ).length > 0
    ).map(([, channel]) => channel);
    expect(ended).toEqual(ENDS.map(([, channel]) => channel));
    readAll();
    // What nothing holds is removed; the pages of what is left still find what they name.
    const removed = ALL_RECORDS.filter(
      ({ channel = "" }) =>
        every(`${channel}:list`).filter(({ id, version }) =>
          isAnswered([`${channel}:remove`, { id, version }])
        ).length > 0
    );
    expect(removed.length).toBeGreaterThan(5);
    readAll();
  },
  120_000
);
