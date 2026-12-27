import type { ProductId, ProductVat } from "@handijitcom/domain-product";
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
  ONE,
  RECIPE,
  restaurantError,
  shareOf,
} from "@handijitcom/engine-restaurant";
import type {
  DishRecipe,
  OptionRecipe,
  RecipeRowView,
  VarianceRow,
} from "@handijitcom/engine-restaurant";
import { foldTurkish } from "@handijitcom/tr";
import { z } from "zod";

import { day, id } from "../input";
import { distinct } from "../names";
import { materialRecord } from "./inventory";
import type { RecipeLine } from "../recipes";
import { RESTAURANT_TABLE } from "../schema";
import { worthOf } from "../stockroom";
import type { RestaurantWorld } from "../world";

type AskedLine = {
  readonly material: string;
  readonly qty: number;
  readonly waste?: number | null;
};

const recipeRecord = ({
  data,
  recipes,
  stockroom,
}: RestaurantWorld): RecordService => {
  const { db } = data;
  /** The lines of a recipe, each material once and known. */
  const checked = (lines: readonly AskedLine[]): readonly RecipeLine[] =>
    distinct(
      lines,
      ({ material }) => stockroom.material(material, "lines").name,
      "lines"
    ).map(({ material, qty, waste }) => ({
      material,
      qty,
      waste: waste ?? 0,
    }));
  const byId = db.prepare(
    "SELECT id FROM product_product WHERE id = ? AND deleted_at IS NULL"
  );
  const makeable = db.prepare(
    `SELECT p.id AS id, p.name AS name FROM product_product p
      LEFT JOIN restaurant_material_profile m ON m.product_id = p.id AND m.deleted_at IS NULL
      WHERE p.deleted_at IS NULL AND (m.id IS NULL OR m.is_made = 1) ORDER BY m.id IS NOT NULL, p.id`
  );
  const portionsOf = db.prepare(
    "SELECT id, name FROM restaurant_portion WHERE product_id = ? AND deleted_at IS NULL"
  );
  type Named = { readonly id: string; readonly name: string };
  const named = (rows: readonly Named[], name: string): string | undefined =>
    rows.find((row) => uniqueKey(row.name) === uniqueKey(name))?.id;
  /** What it is the recipe of: a screen gives the id, a spreadsheet the name. */
  const productOf = (said: string): string => {
    const known =
      byId.get(said) === undefined
        ? named(makeable.all() as Named[], said)
        : said;
    if (known === undefined)
      throw restaurantError(
        "NOT_FOUND",
        `“${said}” adında ürün ya da işletmede hazırlanan malzeme yok.`,
        "product"
      );
    return known;
  };
  const portionOf = (product: string, said: string | null): string | null => {
    if (said === null) return null;
    const rows = portionsOf.all(product) as Named[];
    const known = rows.some(({ id: one }) => one === said)
      ? said
      : named(rows, said);
    if (known === undefined)
      throw restaurantError(
        "NOT_FOUND",
        `Ürünün “${said}” porsiyonu yok.`,
        "portion"
      );
    return known;
  };
  return tableRecord(data, {
    table: RESTAURANT_TABLE.recipe,
    joins: `JOIN product_product p ON p.id = t.product_id AND p.deleted_at IS NULL
      LEFT JOIN restaurant_portion o ON o.id = t.portion_id AND o.deleted_at IS NULL`,
    where: "(t.portion_id IS NULL OR o.id IS NOT NULL)",
    select: `t.product_id AS product, t.portion_id AS portion, p.name AS name,
      NULLIF(o.name, '') AS portion_name, t.yield_qty AS yield`,
    name: "p.name_sort",
    search: "p.search",
    sorts: { name: "p.name_sort" },
    read: ({ id: recipe }) => ({
      lines: (
        db
          .prepare(
            `SELECT material_id AS material, qty, waste_pct AS waste FROM restaurant_recipe_line
              WHERE recipe_id = ? AND deleted_at IS NULL ORDER BY sort`
          )
          .all(recipe) as RecipeLine[]
      ).map((row) => ({ ...row })),
    }),
    write: ({ previous, value }) => {
      const product = productOf(value("product") as string);
      const portion = portionOf(
        product,
        (value("portion") ?? null) as string | null
      );
      const about = db
        .prepare(
          `SELECT COALESCE(f.is_menu, 0) AS isMenu, m.is_made AS isMade,
              EXISTS (SELECT 1 FROM restaurant_recipe r WHERE r.product_id = p.id
                AND r.portion_id IS ?2 AND r.id <> ?3 AND r.deleted_at IS NULL) AS isTaken
            FROM product_product p
            LEFT JOIN restaurant_product_profile f ON f.product_id = p.id AND f.deleted_at IS NULL
            LEFT JOIN restaurant_material_profile m ON m.product_id = p.id AND m.deleted_at IS NULL
            WHERE p.id = ?1 AND p.deleted_at IS NULL`
        )
        .get(product, portion, previous?.id ?? "") as
        { isMenu: number; isMade: number | null; isTaken: number } | undefined;
      if (about === undefined || about.isMenu === 1 || about.isMade === 0)
        throw restaurantError(
          "INVALID",
          "Bunun reçetesi olmaz; bir ürün ya da işletmede hazırlanan bir malzeme seçin.",
          "product"
        );
      if (about.isTaken === 1)
        throw restaurantError(
          "CONFLICT",
          "Bunun reçetesi var; onu değiştirin.",
          "product"
        );
      const lines = checked(value("lines") as readonly AskedLine[]);
      if (about.isMade === 1) recipes.checkLoop(product, lines);
      return {
        product_id: product,
        portion_id: portion,
        yield_qty: value("yield"),
      };
    },
    saved: (recipe, { value }) => {
      replaceChildren(
        data,
        RESTAURANT_TABLE.recipe_line,
        { recipe_id: recipe },
        ["material_id"],
        checked(value("lines") as readonly AskedLine[]).map(
          ({ material, qty, waste }, sort) => ({
            material_id: material,
            qty,
            waste_pct: waste,
            sort,
          })
        )
      );
    },
  });
};

type PortionRow = {
  readonly id: string;
  readonly name: string;
  readonly price: number;
};

type Dishes = {
  readonly portions: (product: string) => readonly PortionRow[];
  /** The price without its VAT. */
  readonly netOf: (product: string, price: number) => number;
  readonly costed: (
    product: string,
    portion: PortionRow
  ) => Pick<RecipeRowView, "cost" | "ratio">;
  readonly dish: (product: string) => DishRecipe;
};

/** What a dish, or a material made here, is made of and what it costs. */
const createDishes = ({
  data: { db },
  recipes,
  services: { products },
  stockroom,
}: RestaurantWorld): Dishes => {
  const portionRows = db.prepare(
    `SELECT id, name, price FROM restaurant_portion
      WHERE product_id = ? AND deleted_at IS NULL ORDER BY sort`
  );
  const portions: Dishes["portions"] = (product) =>
    portionRows.all(product) as PortionRow[];
  const netOf: Dishes["netOf"] = (product, price) =>
    shareOf(
      price,
      ONE,
      ONE + (products.vat.of(product as ProductId, "sale") as ProductVat).rate
    );
  /** What a portion costs, and its share of the price without VAT. */
  const costed: Dishes["costed"] = (product, { id: portion, price }) => {
    const cost = recipes.costOf({ product, portion, options: [] });
    const net = netOf(product, price);
    return {
      cost,
      ratio: cost === null || net === 0 ? null : shareOf(ONE, cost, net),
    };
  };
  const dish = (product: string): DishRecipe => {
    const card = db
      .prepare(
        `SELECT p.id AS id, p.name AS name, m.is_made AS isMade, u.symbol AS unit
          FROM product_product p JOIN product_unit u ON u.id = p.base_unit_id
          LEFT JOIN restaurant_material_profile m ON m.product_id = p.id AND m.deleted_at IS NULL
          WHERE p.id = ? AND p.deleted_at IS NULL`
      )
      .get(product) as
      | {
          id: string;
          name: string;
          isMade: number | null;
          unit: string;
        }
      | undefined;
    if (card === undefined)
      throw restaurantError("NOT_FOUND", "Ürün bulunamadı.");
    return {
      id: card.id,
      name: card.name,
      unit: card.isMade === null ? null : card.unit,
      recipes: recipes.of(product).map(({ lines, ...head }) => ({
        ...head,
        lines: lines.map(({ material: one, qty, waste }) => {
          const material = stockroom.material(one);
          return {
            material: one,
            name: material.name,
            unit: material.unit,
            qty,
            waste,
            cost: worthOf(qty * (1 + waste / ONE), recipes.unitCost(material)),
          };
        }),
      })),
      portions:
        card.isMade === null
          ? portions(product).map((row) => ({
              ...row,
              ...costed(product, row),
            }))
          : [],
    };
  };
  return { costed, dish, netOf, portions };
};

/**
 * What the materials' recipes say was used in the days, and what is really gone, worth what it cost
 * when it was counted. A material no longer kept is still in the days it was used on.
 */
const varianceOf = (
  { data: { db } }: RestaurantWorld,
  from: string,
  to: string
): readonly VarianceRow[] =>
  (
    db
      .prepare(
        `SELECT p.id AS id, p.name AS name, u.symbol AS unit,
                    COALESCE(used.qty, 0) AS planned,
                    COALESCE((SELECT -SUM(m.direction * m.quantity) FROM stock_movement m
                      WHERE m.variant_id = v.id AND m.kind = 'scrap' AND m.date BETWEEN ?1 AND ?2), 0) AS waste,
                    COALESCE((SELECT -SUM(m.direction * m.quantity) FROM stock_movement m
                      WHERE m.variant_id = v.id AND m.kind IN ('count_surplus','count_shortage')
                        AND m.date BETWEEN ?1 AND ?2), 0) AS missing,
                    COALESCE((SELECT CAST(ROUND(SUM(-m.direction * m.quantity * 1.0 * COALESCE(
                      (SELECT c.unit_cost FROM restaurant_count_line c WHERE c.count_id = m.source_id
                        AND c.material_id = p.id AND c.deleted_at IS NULL), m.unit_cost)) / 1000000.0) AS INTEGER)
                      FROM stock_movement m
                      WHERE m.variant_id = v.id AND m.kind IN ('count_surplus','count_shortage')
                        AND m.date BETWEEN ?1 AND ?2), 0) AS value
                  FROM restaurant_material_profile f JOIN product_product p ON p.id = f.product_id
                  JOIN product_unit u ON u.id = p.base_unit_id
                  JOIN product_variant v ON v.product_id = p.id
                  LEFT JOIN (SELECT k.material_id AS material_id, SUM(k.qty) AS qty
                    FROM restaurant_business_day d CROSS JOIN restaurant_consumption k ON k.business_day_id = d.id
                    WHERE d.business_date BETWEEN ?1 AND ?2 GROUP BY k.material_id) used ON used.material_id = p.id
                  ORDER BY p.name_sort, p.id`
      )
      .all(from, to) as Omit<VarianceRow, "actual">[]
  )
    .filter(
      ({ missing, planned, waste }) =>
        planned !== 0 || waste !== 0 || missing !== 0
    )
    .map((row) => ({
      ...row,
      actual: row.planned + row.waste + row.missing,
    }));

/** Every dish's portions, each with its price and what it costs by its recipe. */
const dishCosts = (world: RestaurantWorld): readonly object[] => {
  const { costed, netOf, portions } = createDishes(world);
  return (
    world.data.db
      .prepare(
        `SELECT p.id AS id, p.name AS name, COALESCE(g.name, '–') AS "group"
          FROM restaurant_product_profile f JOIN product_product p ON p.id = f.product_id
          LEFT JOIN product_group g ON g.id = p.group_id
          WHERE f.is_menu = 0 AND f.deleted_at IS NULL AND p.deleted_at IS NULL
            AND p.status = 'active' ORDER BY p.name_sort, p.id`
      )
      .all() as {
      id: string;
      name: string;
      group: string;
    }[]
  ).flatMap(({ group, id: product, name }) =>
    portions(product).map((portion) => {
      const { cost, ratio } = costed(product, portion);
      const net = netOf(product, portion.price);
      return {
        id: portion.id,
        name,
        portion: portion.name,
        group,
        price: portion.price,
        net,
        cost,
        profit: cost === null ? null : net - cost,
        ratio,
      };
    })
  );
};

/** `recipes`: what a dish is made of, what it costs, and what was used against it. */
const recipesModule = (world: RestaurantWorld): OperationTable => {
  const { bridge, data, operations, stockroom } = world;
  const { db } = data;
  const recipe = recipeRecord(world);
  const { costed, dish, portions } = createDishes(world);
  const optionRecipe = (option: string, name: string): OptionRecipe => ({
    id: option,
    name,
    lines: db
      .prepare(
        `SELECT d.material_id AS material, p.name AS name, u.symbol AS unit, d.qty AS qty
          FROM restaurant_option_recipe_delta d JOIN product_product p ON p.id = d.material_id
          JOIN product_unit u ON u.id = p.base_unit_id
          WHERE d.option_id = ? AND d.deleted_at IS NULL ORDER BY d.sort`
      )
      .all(option) as OptionRecipe["lines"][number][],
  });
  return {
    ...bridge(RECIPE, recipe),
    ...operationTable(operations, "recipes", {
      "recipes.of": operation({
        input: z.object({ product: id }),
        run: ({ product }) => dish(product),
      }),
      "recipes.list": operation({
        input: z.object({
          search: z.string().max(200).default(""),
          /** `missing`: only what nothing is known of. */
          show: z.enum(["all", "missing", "known"]).default("all"),
          sort: z.enum(["name", "ratio"]).default("name"),
          offset: z.number().int().min(0).default(0),
          limit: z.number().int().min(1).max(500).default(100),
        }),
        run: ({ limit, offset, search, show, sort }) => {
          const words = foldTurkish(search).split(/\s+/).filter(Boolean);
          const rows = (
            db
              .prepare(
                `SELECT p.id AS id, p.name AS name, COALESCE(g.name, '') AS "group"
                  FROM restaurant_product_profile f JOIN product_product p ON p.id = f.product_id
                  LEFT JOIN product_group g ON g.id = p.group_id
                  WHERE f.is_menu = 0 AND f.deleted_at IS NULL AND p.deleted_at IS NULL
                    AND p.status = 'active' ORDER BY p.name_sort, p.id`
              )
              .all() as Omit<RecipeRowView, "cost" | "price" | "ratio">[]
          )
            .filter(({ name }) =>
              words.every((word) => foldTurkish(name).includes(word))
            )
            .map((row): RecipeRowView => {
              const [portion] = portions(row.id) as readonly [PortionRow];
              return {
                ...row,
                price: portion.price,
                ...costed(row.id, portion),
              };
            })
            .filter(
              ({ cost }) =>
                show === "all" || (cost === null) === (show === "missing")
            );
          if (sort === "ratio")
            rows.sort((a, b) => (b.ratio ?? -1) - (a.ratio ?? -1));
          return {
            total: rows.length,
            rows: rows.slice(offset, offset + limit),
          };
        },
      }),
      // Water is bought and sold as it is: the material and its recipe in one step.
      "recipes.resale": operation({
        input: z.object({ product: id }),
        undo: "Stoktan sayma",
        run: ({ product }) => {
          const { name } = dish(product);
          const known = db
            .prepare(
              `SELECT p.id AS id FROM product_product p JOIN restaurant_material_profile f
                ON f.product_id = p.id AND f.deleted_at IS NULL WHERE p.name = ? AND p.deleted_at IS NULL AND f.is_made = 0`
            )
            .get(name) as { id: string } | undefined;
          const material =
            known?.id ??
            materialRecord(world).save(
              {
                id: null,
                version: null,
                values: { name, unit: "adet", active: true },
              },
              null
            );
          recipe.save(
            {
              id: null,
              version: null,
              values: {
                product,
                yield: ONE,
                lines: [{ material, qty: ONE }],
              },
            },
            null
          );
          return dish(product);
        },
      }),
      "recipes.options": operation({
        input: z.object({ group: id }),
        run: ({ group }) =>
          (
            db
              .prepare(
                `SELECT id, name FROM restaurant_option
                  WHERE group_id = ? AND deleted_at IS NULL ORDER BY sort`
              )
              .all(group) as { id: string; name: string }[]
          ).map((option) => optionRecipe(option.id, option.name)),
      }),
      "recipes.option.save": operation({
        input: z.object({
          option: id,
          lines: z
            .array(
              z.object({
                material: id,
                qty: z
                  .number()
                  .int()
                  .refine((value) => value !== 0, "Miktarı yazın."),
              })
            )
            .max(30),
          /** The lines the change was made on; another window's change in between is not lost. */
          before: z
            .array(z.object({ material: id, qty: z.number().int() }))
            .optional(),
        }),
        undo: "Seçeneğin reçetesi",
        run: ({ before, lines, option }) => {
          const now = optionRecipe(option, "").lines;
          if (
            before !== undefined &&
            (now.length !== before.length ||
              now.some(
                ({ material, qty }, at) =>
                  before[at]?.material !== material || before[at].qty !== qty
              ))
          )
            throw restaurantError(
              "CONFLICT",
              "Bu malzemeler başka bir pencerede değişti. Pencereyi kapatıp yeniden açın.",
              "lines"
            );
          distinct(
            lines,
            ({ material }) => stockroom.material(material, "lines").name,
            "lines"
          );
          replaceChildren(
            data,
            RESTAURANT_TABLE.option_recipe_delta,
            { option_id: option },
            ["material_id"],
            lines.map(({ material, qty }, sort) => ({
              material_id: material,
              qty,
              sort,
            }))
          );
          return {};
        },
      }),
      "recipes.variance": operation({
        input: z.object({ from: day, to: day }),
        run: ({ from, to }): readonly VarianceRow[] =>
          varianceOf(world, from, to),
      }),
    }),
  };
};

export { createDishes, dishCosts, recipesModule, varianceOf };
