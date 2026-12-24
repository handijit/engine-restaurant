import { uniqueKey } from "@handijitcom/data";
import type { DataContext } from "@handijitcom/data/sqlite";
import type { ProductId, ProductVat } from "@handijitcom/domain-product";
import type { ProductService } from "@handijitcom/domain-product/sqlite";
import { restaurantError } from "@handijitcom/engine-restaurant";
import type {
  GridProduct,
  MenuPart,
  Option,
  OptionGroup,
  Portion,
  SaleCard,
  SalesGrid,
} from "@handijitcom/engine-restaurant";

import type { BusinessDays } from "./business-day";

type Catalog = {
  /** A product on sale; a missing or closed one is refused. */
  readonly card: (product: string) => SaleCard;
  /** What a barcode is of, or null. */
  readonly byBarcode: (code: string) => string | null;
  readonly grid: () => SalesGrid;
};

type CardRow = Omit<
  SaleCard,
  | "isAlcohol"
  | "isMenu"
  | "isSoldOut"
  | "optionGroups"
  | "parts"
  | "portions"
  | "vatRate"
> & {
  readonly isAlcohol: number;
  readonly isMenu: number;
  readonly soldOutOn: string | null;
};

const createCatalog = (
  { db }: DataContext,
  days: BusinessDays,
  vat: ProductService["vat"]
): Catalog => {
  const cards = db.prepare(
    `SELECT p.id AS id, p.name AS name, COALESCE(NULLIF(f.kitchen_name, ''), p.name) AS kitchenName,
        p.group_id AS groupId, COALESCE(f.station_id, g.station_id) AS stationId,
        COALESCE(g.course, 0) AS course,
        f.is_alcohol AS isAlcohol, f.is_menu AS isMenu, f.sold_out_on AS soldOutOn
      FROM product_product p
      JOIN restaurant_product_profile f ON f.product_id = p.id AND f.deleted_at IS NULL
      LEFT JOIN restaurant_group_profile g ON g.product_group_id = p.group_id AND g.deleted_at IS NULL
      WHERE p.id = ? AND p.deleted_at IS NULL AND p.status = 'active'`
  );
  const portions = db.prepare(
    `SELECT id, name, price, recipe_factor AS factor FROM restaurant_portion
      WHERE product_id = ? AND deleted_at IS NULL ORDER BY sort`
  );
  const groups = db.prepare(
    `SELECT g.id AS id, g.name AS name, g.min_select AS min, g.max_select AS max
      FROM restaurant_product_option_group l JOIN restaurant_option_group g ON g.id = l.group_id
      WHERE l.product_id = ? AND l.deleted_at IS NULL AND g.deleted_at IS NULL
      ORDER BY l.sort, g.sort, g.name_key`
  );
  const options = db.prepare(
    `SELECT id, name, price_delta AS priceDelta, effect,
        COALESCE(NULLIF(kitchen_label, ''), name) AS kitchenLabel
      FROM restaurant_option WHERE group_id = ? AND deleted_at IS NULL ORDER BY sort`
  );
  const components = db.prepare(
    `SELECT c.part AS part, c.part_key AS partKey, p.id AS id, p.name AS name, c.extra AS extra,
        f.sold_out_on AS soldOutOn
      FROM restaurant_menu_component c
      JOIN product_product p ON p.id = c.product_id AND p.deleted_at IS NULL
      JOIN restaurant_product_profile f ON f.product_id = p.id AND f.deleted_at IS NULL
      WHERE c.menu_product_id = ? AND c.deleted_at IS NULL ORDER BY c.sort`
  );
  const partsOf = (menu: string, today: string): readonly MenuPart[] => {
    const parts = new Map<
      string,
      { name: string; products: MenuPart["products"][number][] }
    >();
    for (const { extra, id, name, part, partKey, soldOutOn } of components.all(
      menu
    ) as {
      part: string;
      partKey: string;
      id: string;
      name: string;
      extra: number;
      soldOutOn: string | null;
    }[]) {
      const kept = parts.get(partKey) ?? { name: part, products: [] };
      kept.products.push({ id, name, extra, isSoldOut: soldOutOn === today });
      parts.set(partKey, kept);
    }
    return [...parts.values()];
  };
  return {
    card: (product) => {
      const row = cards.get(product) as CardRow | undefined;
      if (row === undefined)
        throw restaurantError(
          "NOT_FOUND",
          "Ürün bulunamadı ya da satışa kapalı."
        );
      const { isAlcohol, isMenu, soldOutOn, ...card } = row;
      const { date } = days.state();
      return {
        ...card,
        vatRate: (vat.of(product as ProductId, "sale") as ProductVat).rate,
        isAlcohol: isAlcohol === 1,
        isMenu: isMenu === 1,
        isSoldOut: soldOutOn === date,
        portions: portions.all(product) as Portion[],
        optionGroups: (
          groups.all(product) as Omit<OptionGroup, "options">[]
        ).map((group) => ({
          ...group,
          options: options.all(group.id) as Option[],
        })),
        parts: isMenu === 1 ? partsOf(product, date) : [],
      };
    },
    byBarcode: (code) =>
      (
        db
          .prepare(
            `SELECT v.product_id AS id FROM product_barcode b
              JOIN product_variant v ON v.id = b.variant_id AND v.deleted_at IS NULL
              JOIN product_product p ON p.id = v.product_id AND p.deleted_at IS NULL
                AND p.status = 'active'
              JOIN restaurant_product_profile f ON f.product_id = p.id AND f.deleted_at IS NULL
              WHERE b.code_key = ? AND b.deleted_at IS NULL`
          )
          .get(uniqueKey(code)) as { id: string } | undefined
      )?.id ?? null,
    grid: () => ({
      groups: db
        .prepare(
          `SELECT g.id AS id, g.name AS name FROM product_group g
            LEFT JOIN restaurant_group_profile f ON f.product_group_id = g.id AND f.deleted_at IS NULL
            WHERE g.deleted_at IS NULL AND COALESCE(f.visible, 1) = 1
              AND EXISTS (SELECT 1 FROM product_product p
                JOIN restaurant_product_profile x ON x.product_id = p.id AND x.deleted_at IS NULL
                WHERE p.group_id = g.id AND p.deleted_at IS NULL AND p.status = 'active')
            ORDER BY COALESCE(f.sort, 0), g.name_sort`
        )
        .all() as SalesGrid["groups"][number][],
      products: (
        db
          .prepare(
            `SELECT p.id AS id, COALESCE(NULLIF(f.short_name, ''), p.name) AS name,
                p.group_id AS groupId, f.pinned AS pinned, f.sold_out_on = ?1 AS isSoldOut,
                (SELECT o.price FROM restaurant_portion o WHERE o.product_id = p.id
                  AND o.deleted_at IS NULL ORDER BY o.sort LIMIT 1) AS price,
                f.is_menu = 1 OR f.has_portions = 1 OR EXISTS (
                  SELECT 1 FROM restaurant_product_option_group l
                    WHERE l.product_id = p.id AND l.deleted_at IS NULL) AS asks
              FROM product_product p
              JOIN restaurant_product_profile f ON f.product_id = p.id AND f.deleted_at IS NULL
              WHERE p.deleted_at IS NULL AND p.status = 'active'
              ORDER BY f.pinned DESC, f.sort, p.name_sort`
          )
          .all(days.state().date) as (Omit<
          GridProduct,
          "asks" | "isSoldOut" | "pinned"
        > & { asks: number; isSoldOut: number | null; pinned: number })[]
      ).map(({ asks, isSoldOut, pinned, ...product }) => ({
        ...product,
        pinned: pinned === 1,
        isSoldOut: isSoldOut === 1,
        asks: asks === 1,
      })),
    }),
  };
};

export type { Catalog };
export { createCatalog };
