import { uniqueKey } from "@handijitcom/data";
import type { TableDefinition } from "@handijitcom/data";
import { createStore } from "@handijitcom/data/sqlite";
import type { Pct2 } from "@handijitcom/decimal";
import type { GroupId, ProductId } from "@handijitcom/domain-product";
import {
  PRODUCT_MODULE,
  productRecord,
} from "@handijitcom/domain-product/sqlite";
import type { ProductRecordChange } from "@handijitcom/domain-product/sqlite";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  fieldOf,
  inClause,
  operation,
  operationTable,
  replaceChildren,
  tableRecord,
  tableView,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import {
  MENU,
  NOTE_PRESET,
  OPTION_GROUP,
  PRODUCT,
  PRODUCT_GROUP,
  restaurantError,
} from "@handijitcom/engine-restaurant";
import type {
  OptionEffect,
  RemovedProduct,
} from "@handijitcom/engine-restaurant";
import { z } from "zod";

import { nothing } from "../input";
import { distinct, freeKey } from "../names";
import { RESTAURANT_TABLE } from "../schema";
import type { RestaurantWorld } from "../world";

/** 1 in `Qty4`. */
const ONE = 10_000;
/** Kuruş in `Price4`. */
const PRICE4 = 100;

const productTable = (name: string): TableDefinition =>
  PRODUCT_MODULE.tables.find((table) => table.name === name) as TableDefinition;

type PortionRow = {
  readonly name: string;
  readonly price: number;
  readonly factor: number | null;
};
type OptionRow = {
  readonly name: string;
  readonly price_delta: number | null;
  readonly effect: OptionEffect;
  readonly kitchen_label: string | null;
};
type ComponentRow = {
  readonly part: string;
  readonly product: string;
  readonly extra: number | null;
};

const textOf = (value: unknown): string =>
  typeof value === "string" ? value.trim() : "";

const groupRecord = ({
  data,
  services: { products },
}: RestaurantWorld): RecordService => {
  const view = tableView(data, {
    table: productTable("product_group"),
    joins:
      "LEFT JOIN restaurant_group_profile f ON f.product_group_id = t.id AND f.deleted_at IS NULL",
    select: `t.name AS name, f.station_id AS station,
      CAST(COALESCE(f.course, 0) AS TEXT) AS course, COALESCE(f.sort, 0) AS sort,
      COALESCE(f.visible, 1) AS visible, (SELECT COUNT(*) FROM product_product p
        WHERE p.group_id = t.id AND p.deleted_at IS NULL) AS product_count`,
    booleans: ["visible"],
    search: "f.search",
    name: "COALESCE(f.sort, 0), t.name_sort",
    sorts: { name: "t.name_sort" },
  });
  return {
    ...view,
    find: (_field, value) =>
      products.groups
        .list()
        .filter(({ name }) => uniqueKey(name) === uniqueKey(value))
        .map(({ id }) => id),
    save: ({ id, values, version }, previous) => {
      const value = fieldOf(values, previous);
      const name = value("name") as string;
      const twin = products.groups
        .list()
        .find(
          (group) =>
            group.id !== id && uniqueKey(group.name) === uniqueKey(name)
        );
      if (twin !== undefined)
        throw restaurantError("CONFLICT", "Bu ad listede var.", "name");
      const saved = products.groups.save({
        id: id as GroupId | null,
        ...(version === null ? {} : { version }),
        name,
        parentId: null,
      });
      replaceChildren(
        data,
        RESTAURANT_TABLE.group_profile,
        { product_group_id: saved },
        [],
        [
          {
            name,
            station_id: value("station") ?? null,
            course: Number(value("course")),
            sort: value("sort"),
            visible: value("visible"),
          },
        ]
      );
      return saved;
    },
    remove: ({ id }, previous) => {
      if ((previous["product_count"] as number) > 0)
        throw restaurantError(
          "CONFLICT",
          "Bu grupta ürün var; önce ürünleri başka bir gruba alın."
        );
      products.groups.remove(id as GroupId);
    },
  };
};

const optionGroupRecord = ({ data }: RestaurantWorld): RecordService =>
  tableRecord(data, {
    table: RESTAURANT_TABLE.option_group,
    select: `t.name AS name, t.min_select AS min_select, t.max_select AS max_select, t.sort AS sort,
      (SELECT COUNT(*) FROM restaurant_product_option_group l
        JOIN product_product p ON p.id = l.product_id AND p.deleted_at IS NULL
        WHERE l.group_id = t.id AND l.deleted_at IS NULL) AS product_count`,
    name: "t.sort, t.name_key",
    sorts: { name: "t.name_key" },
    keys: { name: "name_key" },
    read: ({ id }) => ({
      options: (
        data.db
          .prepare(
            `SELECT name, price_delta, effect, NULLIF(kitchen_label, '') AS kitchen_label
              FROM restaurant_option WHERE group_id = ? AND deleted_at IS NULL ORDER BY sort`
          )
          .all(id) as OptionRow[]
      ).map((row) => ({ ...row })),
    }),
    write: ({ previous, value }) => {
      const name = value("name") as string;
      const options = value("options") as readonly OptionRow[];
      distinct(options, (option) => option.name, "options");
      const min = value("min_select") as number;
      if (min > options.length)
        throw restaurantError(
          "INVALID",
          `En az ${String(min)} seçim için o kadar seçenek yazın.`,
          "options"
        );
      return {
        name,
        name_key: freeKey(data, "restaurant_option_group", name, previous?.id),
        min_select: min,
        max_select: value("max_select"),
        sort: value("sort"),
      };
    },
    saved: (id, { value }) => {
      replaceChildren(
        data,
        RESTAURANT_TABLE.option,
        { group_id: id },
        ["name_key"],
        (value("options") as readonly OptionRow[]).map((option, sort) => ({
          name: option.name,
          name_key: uniqueKey(option.name),
          price_delta: option.price_delta ?? 0,
          effect: option.effect,
          kitchen_label: textOf(option.kitchen_label),
          sort,
        }))
      );
    },
    canRemove: ({ product_count }) => {
      if ((product_count as number) > 0)
        throw restaurantError(
          "CONFLICT",
          `Bu grup ${String(product_count)} üründe kullanılıyor; önce ürünlerden çıkarın.`
        );
    },
  });

const noteRecord = ({ data }: RestaurantWorld): RecordService =>
  tableRecord(data, {
    table: RESTAURANT_TABLE.note_preset,
    joins:
      "LEFT JOIN product_group g ON g.id = t.product_group_id AND g.deleted_at IS NULL",
    select:
      't.text AS text, g.id AS "group", g.name AS group_name, t.sort AS sort',
    name: "t.sort, t.text_key",
    sorts: { text: "t.text_key" },
    write: ({ previous, value }) => {
      const text = value("text") as string;
      const group = (value("group") ?? null) as string | null;
      return {
        text,
        text_key: freeKey(data, "restaurant_note_preset", text, previous?.id, {
          column: "text_key",
          field: "text",
          message: "Bu not listede var.",
          where: {
            sql: "IFNULL(product_group_id, '') = ?",
            params: [group ?? ""],
          },
        }),
        product_group_id: group,
        sort: value("sort"),
      };
    },
  });

/** The product's or the menu's record: the card in domain-product, the rest in the engine's tables. */
const cardRecord = (
  { clock, data, days, services: { products } }: RestaurantWorld,
  { isMenu }: { readonly isMenu: boolean }
): RecordService => {
  const { db } = data;
  const portionsOf = db.prepare(
    `SELECT name, price, recipe_factor AS factor, price_from FROM restaurant_portion
      WHERE product_id = ? AND deleted_at IS NULL ORDER BY sort`
  );
  const componentsOf = db.prepare(
    `SELECT part, product_id AS product, extra FROM restaurant_menu_component
      WHERE menu_product_id = ? AND deleted_at IS NULL ORDER BY sort`
  );
  const optionGroupsOf = db.prepare(
    `SELECT group_id AS id FROM restaurant_product_option_group
      WHERE product_id = ? AND deleted_at IS NULL ORDER BY sort`
  );
  const barcodeOf = db.prepare(
    `SELECT b.code AS code FROM product_barcode b JOIN product_variant v ON v.id = b.variant_id
      WHERE v.product_id = ? AND b.deleted_at IS NULL ORDER BY b.created_at, b.id LIMIT 1`
  );
  const named = db.prepare(
    `SELECT p.id AS id FROM product_product p
      JOIN restaurant_product_profile f ON f.product_id = p.id AND f.deleted_at IS NULL
      WHERE f.name_key = ? AND p.deleted_at IS NULL`
  );
  const byName = (name: string): readonly string[] =>
    (named.all(uniqueKey(name)) as { id: string }[]).map(({ id }) => id);
  /** The menus a product is in, by their names. */
  const menusOf = (product: string): readonly string[] =>
    (
      db
        .prepare(
          `SELECT DISTINCT p.name AS name FROM restaurant_menu_component c
            JOIN product_product p ON p.id = c.menu_product_id AND p.deleted_at IS NULL
            WHERE c.product_id = ? AND c.deleted_at IS NULL ORDER BY p.name_sort`
        )
        .all(product) as { name: string }[]
    ).map(({ name }) => name);

  const view = tableView(data, {
    table: productTable("product_product"),
    joins: `JOIN restaurant_product_profile f ON f.product_id = t.id AND f.deleted_at IS NULL
      LEFT JOIN product_group g ON g.id = t.group_id
      LEFT JOIN restaurant_group_profile o ON o.product_group_id = t.group_id AND o.deleted_at IS NULL
      LEFT JOIN restaurant_station s ON s.id = COALESCE(f.station_id, o.station_id)`,
    where: `f.is_menu = ${isMenu ? 1 : 0}`,
    select: () => `t.name AS name, t.group_id AS "group", g.name AS group_name,
      f.has_portions AS has_portions, t.vat_rate AS vat_rate,
      t.exemption_code AS exemption, f.station_id AS station,
      s.name AS station_name, NULLIF(f.short_name, '') AS short_name,
      NULLIF(f.kitchen_name, '') AS kitchen_name, f.allergens_json AS allergens,
      f.is_alcohol AS is_alcohol, f.pinned AS pinned, f.sort AS sort,
      t.status = 'active' AS active, IFNULL(f.sold_out_on, '') = '${days.state().date}' AS sold_out,
      (SELECT x.price FROM restaurant_portion x WHERE x.product_id = t.id
        AND x.deleted_at IS NULL ORDER BY x.sort LIMIT 1) AS price`,
    booleans: ["has_portions", "is_alcohol", "pinned", "active", "sold_out"],
    sorts: { name: "t.name_sort", price: "price" },
    filters: {
      group: (value) => inClause("t.group_id", value),
      station: (value) => inClause("s.id", value),
      active: "(t.status = 'active')",
      "sold-out": (value) => ({
        sql: `(IFNULL(f.sold_out_on, '') = ?) = ${value === true ? 1 : 0}`,
        params: [days.state().date],
      }),
    },
    read: ({ allergens, exemption, group, has_portions, id, vat_rate }) => ({
      vat: products.vat.resolve(
        {
          id: id as ProductId,
          groupId: group as GroupId,
          vatRate: vat_rate as Pct2 | null,
          exemptionCode: exemption as string | null,
        },
        "sale"
      ),
      allergens: (JSON.parse(allergens as string) as string[]).map(
        (allergen) => ({ allergen })
      ),
      portions:
        has_portions === true
          ? (portionsOf.all(id) as PortionRow[]).map(
              ({ factor, name, price }) => ({ name, price, factor })
            )
          : [],
      option_groups: (optionGroupsOf.all(id) as { id: string }[]).map(
        (group) => group.id
      ),
      choices: (componentsOf.all(id) as ComponentRow[]).map((row) => ({
        ...row,
      })),
      barcode:
        (barcodeOf.get(id) as { code: string } | undefined)?.code ?? null,
    }),
  });

  /** The product's portions after a save: its own, or the one its price is of. */
  const portionsAfter = (
    value: ProductRecordChange["value"]
  ): readonly PortionRow[] => {
    if (isMenu || value("has_portions") !== true)
      return [{ name: "", price: value("price") as number, factor: ONE }];
    return distinct(
      value("portions") as readonly PortionRow[],
      ({ name }) => name,
      "portions"
    );
  };
  const savePortions = (
    product: string,
    portions: readonly PortionRow[]
  ): void => {
    const today = clock.today();
    const before = new Map(
      (portionsOf.all(product) as (PortionRow & { price_from: string })[]).map(
        (row) => [uniqueKey(row.name), row]
      )
    );
    replaceChildren(
      data,
      RESTAURANT_TABLE.portion,
      { product_id: product },
      ["name_key"],
      portions.map(({ factor, name, price }, sort) => {
        const name_key = uniqueKey(name);
        const kept = before.get(name_key);
        return {
          name,
          name_key,
          price,
          price_from: kept?.price === price ? kept.price_from : today,
          recipe_factor: factor ?? ONE,
          sort,
        };
      })
    );
  };
  const saveComponents = (
    menu: string,
    components: readonly ComponentRow[]
  ): void => {
    for (const { product } of components) {
      const row = db
        .prepare(
          `SELECT p.name AS name, f.is_alcohol AS isAlcohol, f.is_menu AS isMenu
            FROM product_product p JOIN restaurant_product_profile f
              ON f.product_id = p.id AND f.deleted_at IS NULL WHERE p.id = ?`
        )
        .get(product) as
        { name: string; isAlcohol: number; isMenu: number } | undefined;
      if (row === undefined || row.isMenu === 1)
        throw restaurantError(
          "INVALID",
          "Menüye yalnız ürün eklenir.",
          "choices"
        );
      // Alcohol is never part of a price of several things (YASAL.md).
      if (row.isAlcohol === 1)
        throw restaurantError(
          "INVALID",
          `“${row.name}” alkollü içecek; menüye eklenmez.`,
          "choices"
        );
    }
    replaceChildren(
      data,
      RESTAURANT_TABLE.menu_component,
      { menu_product_id: menu },
      ["part_key", "product_id"],
      components.map(({ extra, part, product }, sort) => ({
        part,
        part_key: uniqueKey(part),
        product_id: product,
        extra: extra ?? 0,
        sort,
      }))
    );
  };

  const card = productRecord(data, products, {
    kinds: ["service"],
    codePrefix: isMenu ? "M" : "U",
    priceIncludesVat: true,
    extra: {
      input: (draft, { value }) => {
        const name = value("name") as string;
        if (byName(name).some((id) => id !== draft.id))
          throw restaurantError(
            "CONFLICT",
            "Bu adla bir ürün ya da menü var.",
            "name"
          );
        return {
          ...draft,
          vatRate: (value("vat_rate") ?? null) as never,
          exemptionCode:
            value("vat_rate") === 0
              ? ((value("exemption") ?? null) as string | null)
              : null,
          variants: draft.variants.map((variant) => ({
            ...variant,
            salePrice: ((portionsAfter(value)[0] as PortionRow).price *
              PRICE4) as never,
          })),
        };
      },
      save: (id, { value }) => {
        const isAlcohol = value("is_alcohol") === true;
        const [menu] = isAlcohol ? menusOf(id) : [];
        if (menu !== undefined)
          throw restaurantError(
            "CONFLICT",
            `Bu ürün “${menu}” menüsünde; alkollü içecek menüde olmaz.`,
            "is_alcohol"
          );
        replaceChildren(
          data,
          RESTAURANT_TABLE.product_profile,
          { product_id: id },
          [],
          [
            {
              name_key: uniqueKey(value("name") as string),
              is_menu: isMenu,
              has_portions: !isMenu && value("has_portions") === true,
              short_name: textOf(value("short_name")),
              kitchen_name: textOf(value("kitchen_name")),
              station_id: value("station") ?? null,
              sort: value("sort"),
              pinned: value("pinned") === true,
              allergens_json: [
                ...new Set(
                  (
                    (value("allergens") ?? []) as readonly {
                      allergen: string;
                    }[]
                  ).map(({ allergen }) => allergen)
                ),
              ],
              is_alcohol: isAlcohol,
            },
          ]
        );
        savePortions(id, portionsAfter(value));
        if (isMenu) saveComponents(id, value("choices") as ComponentRow[]);
        else
          replaceChildren(
            data,
            RESTAURANT_TABLE.product_option_group,
            { product_id: id },
            ["group_id"],
            ((value("option_groups") ?? []) as readonly string[]).map(
              (group_id, sort) => ({ group_id, sort })
            )
          );
      },
    },
  });
  const { list, get } = view;
  const refuseUsed = (id: string): void => {
    const [menu] = menusOf(id);
    if (menu !== undefined)
      throw restaurantError(
        "CONFLICT",
        `Bu ürün “${menu}” menüsünde; önce menüden çıkarın ya da satışa kapatın.`
      );
  };
  return {
    list,
    get,
    // An import knows a dish again by its name.
    find: (_field, value) => byName(value),
    save: (save, previous) => card.save(save, previous),
    remove: (item) => {
      refuseUsed(item.id);
      card.remove(item);
    },
    restore: (item) => {
      const { name } = db
        .prepare("SELECT name FROM product_product WHERE id = ?")
        .get(item.id) as { name: string };
      if (byName(name).some((id) => id !== item.id))
        throw restaurantError(
          "CONFLICT",
          `“${name}” adıyla başka bir ürün var. Önce onun adını değiştirin.`
        );
      card.restore(item);
      return get(item.id) as NonNullable<ReturnType<typeof get>>;
    },
    undoInsert: (item) => {
      refuseUsed(item.id);
      card.undoInsert(item);
    },
  };
};

/** `catalog`: what is sold, how it is wanted and what the sales screen shows of it. */
const catalogModule = (world: RestaurantWorld): OperationTable => {
  const { bridge, catalog, data, days, operations } = world;
  const profiles = createStore<{
    id: string;
    version: number;
    sold_out_on: string | null;
  }>(data, RESTAURANT_TABLE.product_profile);
  return {
    ...bridge(PRODUCT_GROUP, groupRecord(world)),
    ...bridge(OPTION_GROUP, optionGroupRecord(world)),
    ...bridge(PRODUCT, cardRecord(world, { isMenu: false })),
    ...bridge(MENU, cardRecord(world, { isMenu: true })),
    ...bridge(NOTE_PRESET, noteRecord(world)),
    ...operationTable(operations, "catalog", {
      "catalog.sales-grid": operation({ input: nothing, run: catalog.grid }),
      "catalog.card": operation({
        input: z.object({ product: z.string() }),
        run: ({ product }) => catalog.card(product),
      }),
      // What a code read at the till is of; null when no product on sale has it.
      "catalog.scan": operation({
        input: z.object({ code: z.string().max(200) }),
        run: ({ code }) => catalog.byBarcode(code),
      }),
      // The products and menus that were deleted, the last one first: each may be brought back.
      "catalog.removed": operation({
        input: nothing,
        run: (): readonly RemovedProduct[] =>
          (
            data.db
              .prepare(
                `SELECT p.id AS id, p.version AS version, p.name AS name, p.deleted_at AS removedAt,
                    f.is_menu AS isMenu, g.name AS groupName
                  FROM product_product p JOIN restaurant_product_profile f ON f.product_id = p.id
                  LEFT JOIN product_group g ON g.id = p.group_id
                  WHERE p.deleted_at IS NOT NULL
                    AND f.id = (SELECT id FROM restaurant_product_profile WHERE product_id = p.id
                      ORDER BY deleted_at IS NOT NULL, updated_at DESC, id DESC LIMIT 1)
                  ORDER BY p.deleted_at DESC, p.id LIMIT 500`
              )
              .all() as (Omit<RemovedProduct, "isMenu"> & { isMenu: number })[]
          ).map((row) => ({ ...row, isMenu: row.isMenu === 1 })),
      }),
      "catalog.sold-out.set": operation({
        input: z.object({ product: z.string(), soldOut: z.boolean() }),
        undo: "Tükendi işareti",
        run: ({ product, soldOut }) => {
          const { id } = catalog.card(product);
          const [profile] = profiles.list({
            where: "product_id = ?",
            params: [id],
          });
          const { id: row, version } = profile as NonNullable<typeof profile>;
          profiles.update(row, version, {
            sold_out_on: soldOut ? days.state().date : null,
          });
          return {};
        },
      }),
    }),
  };
};

export { catalogModule };
