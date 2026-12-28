import { createStore } from "@handijitcom/data/sqlite";
import type { DataContext } from "@handijitcom/data/sqlite";
import type { WarehouseId } from "@handijitcom/domain-stock";
import { ONE, restaurantError } from "@handijitcom/engine-restaurant";

import type { BusinessDays } from "./business-day";
import type { LineEvent } from "./orders";
import type { LineRow } from "./order-view";
import { RESTAURANT_TABLE } from "./schema";
import type { Material, Stockroom } from "./stockroom";

/** What the stock's movements of a dish are named by: its line, and the line taken back. */
const DISH_SOURCE = "restaurant.order_line";
const BACK_SOURCE = "restaurant.order_line_back";

type RecipeLine = {
  readonly material: string;
  readonly qty: number;
  readonly waste: number;
};
type Recipe = {
  readonly id: string;
  readonly version: number;
  readonly portionId: string | null;
  readonly yield: number;
  readonly lines: readonly RecipeLine[];
};
/** A dish as it was ordered. */
type Dish = {
  readonly product: string;
  readonly portion: string | null;
  readonly options: readonly string[];
};

type Recipes = {
  readonly of: (product: string) => readonly Recipe[];
  /** What one of a dish takes of each material; what is made here is told by what it is made of. */
  readonly needsOf: (dish: Dish) => ReadonlyMap<string, number>;
  /** What one of a dish costs, in kuruş; null when nothing says what is in it. */
  readonly costOf: (dish: Dish) => number | null;
  /** What one unit of a material costs (`Price4`), of one made here by its recipe. */
  readonly unitCost: (material: Material) => number;
  /** Refuses a recipe that would be made of itself. */
  readonly checkLoop: (material: string, lines: readonly RecipeLine[]) => void;
  /** Takes, gives back or throws away what a line of an order is made of. */
  readonly follow: (event: LineEvent) => void;
};

type ConsumptionRow = {
  readonly id: string;
  readonly material_id: string;
  readonly lot_id: string | null;
  readonly warehouse_id: WarehouseId;
  readonly qty: number;
  readonly cost: number;
  readonly is_recorded: number;
};
/** One written back with a dish. */
type BackRow = ConsumptionRow & {
  readonly order_line_id: string;
  readonly kind: "return" | "waste";
  readonly stock_movement_id: string | null;
};

const createRecipes = (
  data: DataContext,
  {
    days,
    now,
    stockroom,
  }: {
    readonly days: BusinessDays;
    readonly now: () => string;
    readonly stockroom: Stockroom;
  }
): Recipes => {
  const { db } = data;
  const ledger = createStore<ConsumptionRow>(
    data,
    RESTAURANT_TABLE.consumption
  );
  const heads = db.prepare(
    `SELECT r.id AS id, r.version AS version, r.portion_id AS portionId, r.yield_qty AS yield
      FROM restaurant_recipe r LEFT JOIN restaurant_portion p ON p.id = r.portion_id
      WHERE r.product_id = ? AND r.deleted_at IS NULL
        AND (r.portion_id IS NULL OR p.deleted_at IS NULL)
      ORDER BY p.sort IS NOT NULL, p.sort`
  );
  const linesOf = db.prepare(
    `SELECT material_id AS material, qty, waste_pct AS waste FROM restaurant_recipe_line
      WHERE recipe_id = ? AND deleted_at IS NULL ORDER BY sort`
  );
  const factorOf = db.prepare(
    "SELECT recipe_factor AS factor FROM restaurant_portion WHERE id = ?"
  );
  const deltasOf = db.prepare(
    `SELECT material_id AS material, qty FROM restaurant_option_recipe_delta
      WHERE option_id = ? AND deleted_at IS NULL ORDER BY sort`
  );
  const of: Recipes["of"] = (product) =>
    (heads.all(product) as Omit<Recipe, "lines">[]).map((head) => ({
      ...head,
      lines: (linesOf.all(head.id) as RecipeLine[]).map((line) => ({
        ...line,
      })),
    }));

  /** Adds a quantity of a material, or of everything it is made of. */
  const put = (into: Map<string, number>, material: string, qty: number) => {
    if (!stockroom.named(material).isMade) {
      into.set(material, (into.get(material) ?? 0) + qty);
      return;
    }
    const [recipe] = of(material);
    if (recipe !== undefined) spread(into, recipe, qty / recipe.yield);
  };
  const spread = (
    into: Map<string, number>,
    { lines }: Recipe,
    times: number
  ): void => {
    for (const { material, qty, waste } of lines)
      put(into, material, qty * (1 + waste / ONE) * times);
  };
  const needsOf: Recipes["needsOf"] = ({ options, portion, product }) => {
    const all = of(product);
    const own = all.find(
      ({ portionId }) => portionId !== null && portionId === portion
    );
    const recipe = own ?? all.find(({ portionId }) => portionId === null);
    const needs = new Map<string, number>();
    if (recipe !== undefined) {
      const { factor } = (
        own === undefined && portion !== null
          ? factorOf.get(portion)
          : { factor: ONE }
      ) as { factor: number };
      // `yield` is `Qty4`: how many portions the lines make.
      spread(needs, recipe, factor / recipe.yield);
    }
    for (const option of options)
      for (const { material, qty } of deltasOf.all(option) as RecipeLine[])
        put(needs, material, qty);
    return new Map(
      [...needs]
        .map(([material, qty]) => [material, qty] as const)
        // Without onion takes away the onion there is, never more.
        .filter(([, qty]) => qty > 0)
    );
  };
  const unitCost = (material: Material): number => {
    if (!material.isMade) return material.cost;
    const needs = new Map<string, number>();
    put(needs, material.id, ONE);
    return Math.round(
      [...needs].reduce(
        (sum, [id, qty]) => sum + (qty * stockroom.named(id).cost) / ONE,
        0
      )
    );
  };

  const lineOf = (id: string): LineRow & { readonly options_json: string } =>
    db
      .prepare("SELECT * FROM restaurant_order_line WHERE id = ?")
      .get(id) as never;
  const write = (
    line: string,
    kind: "return" | "sale" | "split" | "waste",
    row: Omit<ConsumptionRow, "id" | "is_recorded"> & {
      readonly movementId: string | null;
      readonly isRecorded: boolean;
      readonly voidId?: string;
    }
  ): void => {
    const { isRecorded, movementId, voidId = null, ...rest } = row;
    ledger.insert({
      ...rest,
      order_line_id: line,
      kind,
      business_day_id: days.need().id,
      stock_movement_id: movementId,
      is_recorded: isRecorded,
      void_id: voidId,
      at: now(),
    } as never);
  };
  /** What a line took, by material and lot, whatever was given back of it since. */
  const takenBy = (line: string): readonly ConsumptionRow[] =>
    db
      .prepare(
        `SELECT material_id, lot_id, warehouse_id, is_recorded, SUM(qty) AS qty, SUM(cost) AS cost
          FROM restaurant_consumption WHERE order_line_id = ? AND kind IN ('sale','split')
          GROUP BY material_id, lot_id, warehouse_id, is_recorded HAVING SUM(qty) > 0
          ORDER BY material_id, lot_id, warehouse_id`
      )
      .all(line) as ConsumptionRow[];

  const sent = (id: string): void => {
    const { options_json, portion_id, product_id, qty } = lineOf(id);
    const { date } = days.need();
    const needs = needsOf({
      // A line with no product, the delivery fee, is never sent.
      product: product_id as string,
      portion: portion_id,
      options: (JSON.parse(options_json) as { id: string }[]).map(
        (option) => option.id
      ),
    });
    for (const [material, one] of needs) {
      const whole = Math.round((one * qty) / ONE);
      if (whole === 0) continue;
      const used = stockroom.named(material);
      const parts = stockroom.use({
        source: { type: DISH_SOURCE, id },
        material: used,
        qty: whole,
        date,
      });
      for (const { cost, lotId, movementId, qty: part } of parts)
        write(id, "sale", {
          material_id: material,
          lot_id: lotId,
          warehouse_id: used.warehouse,
          qty: part,
          cost,
          movementId,
          isRecorded: movementId !== null,
        });
    }
  };
  const voided = ({
    lineId,
    qty,
    reason,
    voidId,
  }: Extract<LineEvent, { type: "restaurant.line.voided" }>): void => {
    const { stockEffect } = reason;
    // What was eaten stays eaten.
    if (stockEffect === "none") return;
    const { qty: whole } = lineOf(lineId);
    const { gone } = db
      .prepare(
        "SELECT -SUM(qty) AS gone FROM restaurant_order_line WHERE void_of_id = ? AND deleted_at IS NULL"
      )
      .get(lineId) as { gone: number };
    // Counted from the whole each time, so that the parts come to it to the last gram.
    const share = (of: number): number =>
      Math.round((of * gone) / whole) - Math.round((of * (gone - qty)) / whole);
    const { date } = days.need();
    const source = { type: BACK_SOURCE, id: voidId };
    for (const row of takenBy(lineId)) {
      const back = share(row.qty);
      if (back === 0) continue;
      const leaving = {
        source,
        material: stockroom.named(row.material_id),
        qty: back,
        date,
        warehouse: row.warehouse_id,
      };
      const isRecorded = row.is_recorded === 1;
      const movementId = isRecorded
        ? stockroom.bringBack({ ...leaving, lotId: row.lot_id })
        : null;
      if (isRecorded && stockEffect === "waste")
        stockroom.scrap({ ...leaving, lotId: row.lot_id });
      write(lineId, stockEffect, {
        material_id: row.material_id,
        lot_id: row.lot_id,
        warehouse_id: row.warehouse_id,
        qty: -back,
        cost: 0 - share(row.cost),
        movementId,
        isRecorded,
        voidId,
      });
    }
  };
  const unvoided = (voidId: string): void => {
    stockroom.undo({ type: BACK_SOURCE, id: voidId });
    const rows = ledger.list({
      where: "void_id = ?",
      params: [voidId],
    }) as readonly unknown[] as readonly BackRow[];
    for (const row of rows)
      write(row.order_line_id, row.kind, {
        material_id: row.material_id,
        lot_id: row.lot_id,
        warehouse_id: row.warehouse_id,
        qty: 0 - row.qty,
        cost: 0 - row.cost,
        movementId: row.stock_movement_id,
        isRecorded: Boolean(row.is_recorded),
        voidId,
      });
  };
  const split = ({
    intoId,
    lineId,
    of: whole,
    qty,
  }: Extract<LineEvent, { type: "restaurant.line.split" }>): void => {
    for (const row of takenBy(lineId)) {
      const part = Math.round((row.qty * qty) / whole);
      if (part === 0) continue;
      const cost = Math.round((row.cost * qty) / whole);
      const same = {
        material_id: row.material_id,
        lot_id: row.lot_id,
        warehouse_id: row.warehouse_id,
        movementId: null,
        isRecorded: row.is_recorded === 1,
      };
      write(lineId, "split", { ...same, qty: -part, cost: 0 - cost });
      write(intoId, "split", { ...same, qty: part, cost });
    }
  };

  return {
    of,
    needsOf,
    unitCost,
    costOf: (dish) => {
      const needs = needsOf(dish);
      return needs.size === 0
        ? null
        : Math.round(
            [...needs].reduce(
              (sum, [id, qty]) =>
                sum + (qty * stockroom.named(id).cost) / ONE / 100,
              0
            )
          );
    },
    checkLoop: (material, lines) => {
      const reaches = (id: string): boolean =>
        id === material ||
        of(id).some((recipe) =>
          recipe.lines.some((line) => reaches(line.material))
        );
      const loop = lines.find((line) => reaches(line.material));
      if (loop !== undefined)
        throw restaurantError(
          "INVALID",
          `${stockroom.named(loop.material).name} bunun içinde kullanılamaz; kendisi bununla hazırlanıyor.`,
          "lines"
        );
    },
    follow: (event) => {
      if (event.type === "restaurant.line.sent") sent(event.lineId);
      if (event.type === "restaurant.line.voided") voided(event);
      if (event.type === "restaurant.line.unvoided") unvoided(event.voidId);
      if (event.type === "restaurant.line.split") split(event);
    },
  };
};

export type { Recipe, RecipeLine, Recipes };
export { BACK_SOURCE, createRecipes, DISH_SOURCE };
