import { formatMoney } from "@handijitcom/app-kit";
import { searchWords } from "@handijitcom/data";
import {
  CONTACT,
  INVOICE,
  MATERIAL,
  MENU,
  orderName,
  PRODUCT,
  TABLE,
} from "@handijitcom/engine-restaurant";
import type { RecordDefinition, SearchHit } from "@handijitcom/engine-kit";
import { firstRunOps, searchOps } from "@handijitcom/engine-kit/sqlite";
import type {
  OperationTable,
  SearchSource,
} from "@handijitcom/engine-kit/sqlite";
import { formatDateTr, formatPhone } from "@handijitcom/tr";
import type { Kurus } from "@handijitcom/decimal";

import type { RestaurantWorld } from "../world";

type Row = Readonly<Record<string, unknown>> & { readonly id: string };

const priced = ({
  name,
  price,
}: Row): Pick<SearchHit, "subtitle" | "title"> => ({
  title: name as string,
  subtitle: formatMoney(price as Kurus),
});

/** `shell`: the first start and the search in the top bar (Ctrl+K). */
const shellModule = (world: RestaurantWorld): OperationTable => {
  const { data, operations, settings } = world;
  /** A record found by the words its own list finds it by. */
  const listed = (
    { id, list: { defaultSort }, module }: RecordDefinition,
    hit: (row: Row) => Pick<SearchHit, "subtitle" | "title">
  ): SearchSource => ({
    module,
    // A text without a word ("-") would list everything.
    find: (text, limit) =>
      searchWords(text).length === 0
        ? []
        : world
            .record(id)
            .list({
              search: text,
              filters: {},
              sort: defaultSort,
              offset: 0,
              limit,
            })
            .rows.map((row) => ({ kind: id, id: row.id, ...hit(row as Row) })),
  });
  /** The newest orders of a number; it starts from 1 every day. */
  const orders: SearchSource = {
    module: "orders",
    find: (text, limit) => {
      const [no, ...rest] = searchWords(text);
      if (rest.length > 0 || !/^\d{1,6}$/.test(no ?? "")) return [];
      return (
        data.db
          .prepare(
            `SELECT o.id AS id, o.no AS no, d.business_date AS date, c.name AS contact
             FROM restaurant_business_day d CROSS JOIN restaurant_order o ON o.business_day_id = d.id
             LEFT JOIN party_contact c ON c.id = o.contact_id
             WHERE o.no = ? AND o.deleted_at IS NULL AND o.status <> 'merged'
             ORDER BY d.business_date DESC LIMIT ?`
          )
          .all(Number(no), limit) as {
          id: string;
          no: number;
          date: string;
          contact: string | null;
        }[]
      ).map(({ contact, date, id, no: number }) => ({
        kind: "order",
        id,
        title: orderName({ no: number, tables: [] }),
        subtitle: [
          formatDateTr(Date.parse(`${date}T12:00:00Z`)),
          ...(contact === null ? [] : [contact]),
        ].join(" · "),
      }));
    },
  };
  return {
    ...firstRunOps(operations, {
      data,
      settings,
      // A file with a dish or an order is somebody's already, a restored one among them.
      hasRecords: () =>
        data.db
          .prepare(
            "SELECT 1 FROM restaurant_product_profile UNION ALL SELECT 1 FROM restaurant_order LIMIT 1"
          )
          .get() !== undefined,
    }),
    ...searchOps(operations, {
      sources: [
        listed(TABLE, ({ capacity, hall_name, name }) => ({
          title: name as string,
          subtitle: `${hall_name as string} · ${String(capacity)} kişilik`,
        })),
        orders,
        listed(CONTACT, ({ name, phone }) => ({
          title: name as string,
          ...(typeof phone === "string"
            ? { subtitle: formatPhone(phone) as string }
            : {}),
        })),
        listed(PRODUCT, priced),
        listed(MENU, priced),
        listed(MATERIAL, ({ name }) => ({ title: name as string })),
        listed(INVOICE, ({ number, party_name }) => ({
          title: `Fatura ${(number as string | null) ?? "taslağı"}`,
          subtitle: party_name as string,
        })),
      ],
    }),
  };
};

export { shellModule };
