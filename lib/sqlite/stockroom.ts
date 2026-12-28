import { uniqueKey } from "@handijitcom/data";
import type { DataContext } from "@handijitcom/data/sqlite";
import type { Price4, Qty4 } from "@handijitcom/decimal";
import type { VariantId } from "@handijitcom/domain-product";
import type {
  LotId,
  MovementSource,
  ReasonId,
  WarehouseId,
} from "@handijitcom/domain-stock";
import type { CompanyClock } from "@handijitcom/engine-kit/sqlite";
import { ONE, qtyText, restaurantError } from "@handijitcom/engine-restaurant";

import type { RestaurantServices } from "./services";

/** A material as the recipes and the goods read it. */
type Material = {
  readonly id: string;
  readonly variant: VariantId;
  readonly name: string;
  readonly unit: string;
  readonly isMade: boolean;
  /** Its card was deleted: a dish still takes it, the stock says nothing of it. */
  readonly isGone: boolean;
  /** Its goods carry a day after which they are used no more. */
  readonly expires: boolean;
  /** What one of its unit costs, without VAT (`Price4`). */
  readonly cost: number;
  /** The depot it is kept in. */
  readonly warehouse: WarehouseId;
};
/** What left the stock at one go: how much, of which lot and what it was worth. */
type Part = {
  readonly lotId: string | null;
  readonly qty: number;
  readonly cost: number;
  /** Null when no lot fit to use held it. */
  readonly movementId: string | null;
};
type Leaving = {
  readonly source: MovementSource;
  readonly material: Material;
  readonly qty: number;
  readonly date: string;
  /** The depot it leaves or comes to; default the material's own. */
  readonly warehouse?: WarehouseId;
};
type Taken = { readonly lotId: string | null; readonly quantity: number };

type Stockroom = {
  /** The first depot: a place has it from the start. */
  readonly main: () => WarehouseId;
  /** A depot by its id, refused when there is none. */
  readonly place: (id: string, field?: string) => WarehouseId;
  /** How many depots there are: with one, nobody is asked which. */
  readonly hasPlaces: () => boolean;
  /** A material in use, refused when there is none. */
  readonly material: (id: string, field?: string) => Material;
  /** One a recipe or a count already names: found also when its card was deleted since. */
  readonly named: (id: string) => Material;
  /** How much there is of it, in one depot or in all. */
  readonly onHand: (material: Material, warehouse?: WarehouseId) => number;
  /** What a quantity of it is worth, in kuruş. */
  readonly worth: (material: Material, qty: number) => number;
  /** What a dish takes: nobody waits for the records, but nothing past its day is used. */
  readonly use: (leaving: Leaving) => readonly Part[];
  /** Puts a quantity back where it was taken from. */
  readonly bringBack: (
    leaving: Leaving & { readonly lotId: string | null }
  ) => string;
  /** Throws away what was just brought back. */
  readonly scrap: (
    leaving: Leaving & { readonly lotId: string | null }
  ) => void;
  /** Undoes everything a source wrote. */
  readonly undo: (source: MovementSource) => void;
  /** What is thrown away or sent back: only what is there. */
  readonly takeOut: (
    leaving: Leaving & {
      readonly kind:
        "count_shortage" | "purchase_return" | "scrap" | "transfer_out";
      readonly lotId?: string | null;
      readonly reasonId?: string | null;
      readonly note?: string;
    }
  ) => readonly Taken[];
  /** Carries a quantity from one depot to another, lot by lot. */
  readonly move: (
    leaving: Leaving & {
      readonly to: WarehouseId;
      readonly lotId: string | null;
      readonly note: string;
    }
  ) => void;
  /** Sets what the records say to what is there, by its difference. */
  readonly correct: (leaving: Leaving & { readonly note?: string }) => void;
};

/** A quantity (`Qty4`) at a unit cost (`Price4`), in kuruş. */
const worthOf = (qty: number, cost: number): number =>
  Math.round((qty * cost) / ONE / 100);

const createStockroom = (
  { db }: DataContext,
  {
    clock,
    services: { stock },
  }: { readonly clock: CompanyClock; readonly services: RestaurantServices }
): Stockroom => {
  const main = (): WarehouseId =>
    stock.warehouses.list()[0]?.id ??
    stock.warehouses.save({ id: null, code: "DEPO", name: "Depo" });
  const place: Stockroom["place"] = (id, field = "warehouse") => {
    const found = stock.warehouses.get(id as WarehouseId);
    if (found === null || found.virtualKind !== null)
      throw restaurantError("NOT_FOUND", "Depo bulunamadı.", field);
    return found.id;
  };
  const row = db.prepare(
    `SELECT p.id AS id, v.id AS variant, p.name AS name, u.symbol AS unit, f.is_made AS isMade,
        p.deleted_at IS NOT NULL AS isGone,
        p.tracking = 'lot' AS expires, v.purchase_price AS price,
        f.warehouse_id AS warehouse
      FROM restaurant_material_profile f JOIN product_product p ON p.id = f.product_id
      JOIN product_unit u ON u.id = p.base_unit_id
      JOIN product_variant v ON v.product_id = p.id AND (v.deleted_at IS NULL OR p.deleted_at IS NOT NULL)
      WHERE p.id = ?1 AND (?2 OR p.deleted_at IS NULL) AND f.deleted_at IS NULL`
  );
  const read = (id: string, field: string, isGoneToo: boolean): Material => {
    const found = row.get(id, isGoneToo ? 1 : 0) as
      | (Omit<
          Material,
          "cost" | "expires" | "isGone" | "isMade" | "warehouse"
        > & {
          expires: number;
          isGone: number;
          isMade: number;
          price: number | null;
          warehouse: WarehouseId | null;
        })
      | undefined;
    if (found === undefined)
      throw restaurantError("NOT_FOUND", "Malzeme bulunamadı.", field);
    const { expires, isGone, isMade, price, warehouse, ...rest } = found;
    return {
      ...rest,
      expires: expires === 1,
      isGone: isGone === 1,
      isMade: isMade === 1,
      // What was bought says what it costs; before that the card does.
      cost: stock.averageCost(rest.variant) || (price ?? 0),
      warehouse: warehouse ?? main(),
    };
  };
  const material: Stockroom["material"] = (id, field = "material") =>
    read(id, field, false);
  const named: Stockroom["named"] = (id) => read(id, "material", true);
  const onHand: Stockroom["onHand"] = ({ variant }, warehouse) =>
    warehouse === undefined
      ? stock.onHand(variant)
      : stock.available(variant, warehouse);
  const allocate = (
    {
      material: { variant, warehouse: own },
      qty,
      warehouse = own,
    }: Pick<Leaving, "material" | "qty" | "warehouse">,
    how: { readonly returning?: boolean; readonly lotId?: string | null }
  ) =>
    stock.allocate({
      variantId: variant,
      warehouseId: warehouse,
      quantity: qty as Qty4,
      today: clock.today(),
      ...(how as { returning?: boolean; lotId?: LotId | null }),
    });
  const base = ({
    date,
    material: { variant, warehouse: own },
    qty,
    warehouse = own,
  }: Leaving) => ({
    variantId: variant,
    warehouseId: warehouse,
    quantity: qty as Qty4,
    date,
  });
  const takeOut: Stockroom["takeOut"] = ({
    kind,
    lotId = null,
    note = "",
    reasonId = null,
    ...leaving
  }) => {
    const { material: item, source } = leaving;
    const held = allocate(leaving, { returning: true, lotId });
    if (held.missing > 0)
      throw restaurantError(
        "INVALID",
        `${item.name}: stokta ${qtyText(held.onHand, item.unit)} var.`,
        "qty"
      );
    stock.post(
      source,
      held.parts.map((part) => ({
        ...base({ ...leaving, qty: part.quantity }),
        lotId: part.lotId,
        direction: -1,
        kind,
        note,
        reasonId: reasonId as ReasonId | null,
      }))
    );
    return held.parts;
  };
  return {
    main,
    place,
    hasPlaces: () => stock.warehouses.list().length > 1,
    material,
    named,
    onHand,
    worth: ({ cost }, qty) => worthOf(qty, cost),
    use: (leaving) => {
      const { material: item, qty, source } = leaving;
      const whole = { parts: [{ lotId: null, quantity: qty }], missing: 0 };
      const parts = item.isGone
        ? { parts: [], missing: qty }
        : item.expires
          ? allocate(leaving, {})
          : whole;
      const ids = stock.post(
        source,
        parts.parts.map(({ lotId, quantity }) => ({
          ...base({ ...leaving, qty: quantity }),
          lotId,
          direction: -1,
          kind: "consumption",
        }))
      );
      return [
        ...parts.parts.map(({ lotId, quantity }, index) => ({
          lotId,
          qty: quantity,
          cost: worthOf(quantity, item.cost),
          movementId: ids[index] as string,
        })),
        ...(parts.missing > 0
          ? [
              {
                lotId: null,
                qty: parts.missing,
                cost: worthOf(parts.missing, item.cost),
                movementId: null,
              },
            ]
          : []),
      ];
    },
    bringBack: ({ lotId, ...leaving }) =>
      stock.post(leaving.source, [
        {
          ...base(leaving),
          lotId: lotId as LotId | null,
          direction: 1,
          kind: "sales_return",
        },
      ])[0] as string,
    scrap: ({ lotId, ...leaving }) => {
      stock.post(leaving.source, [
        {
          ...base(leaving),
          lotId: lotId as LotId | null,
          direction: -1,
          kind: "scrap",
        },
      ]);
    },
    undo: (source) => {
      stock.reverse(source);
    },
    takeOut,
    move: ({ note, to, ...leaving }) => {
      const parts = takeOut({ ...leaving, kind: "transfer_out", note });
      stock.post(
        leaving.source,
        parts.map(({ lotId, quantity }) => ({
          ...base({ ...leaving, qty: quantity, warehouse: to }),
          lotId: lotId as LotId | null,
          direction: 1,
          kind: "transfer_in",
          unitCost: leaving.material.cost as Price4,
          note,
        }))
      );
    },
    correct: ({ note = "", ...leaving }) => {
      const { material: item, qty: difference, source } = leaving;
      if (difference === 0) return;
      if (difference < 0) {
        const qty = -difference;
        // Goods with a day are only taken off the lots that hold them.
        if (item.expires)
          takeOut({ ...leaving, qty, kind: "count_shortage", note });
        else
          stock.post(source, [
            {
              ...base({ ...leaving, qty }),
              direction: -1,
              kind: "count_shortage",
              note,
            },
          ]);
        return;
      }
      const lot = item.expires
        ? (db
            .prepare(
              `SELECT id FROM stock_lot WHERE product_id = ? AND deleted_at IS NULL
                ORDER BY expires_on DESC, id DESC LIMIT 1`
            )
            .get(item.id) as { id: LotId } | undefined)
        : null;
      if (lot === undefined)
        throw restaurantError(
          "INVALID",
          `${item.name} için son kullanma tarihi gerekir; önce mal kabul yazın.`,
          "qty"
        );
      stock.post(source, [
        {
          ...base(leaving),
          lotId: lot?.id ?? null,
          direction: 1,
          kind: "count_surplus",
          unitCost: item.cost as Price4,
          note,
        },
      ]);
    },
  };
};

/** Why a material may not be made of itself, or be thrown away: it is never in the stock. */
const needBought = ({ isMade, name }: Material, field = "material"): void => {
  if (isMade)
    throw restaurantError(
      "INVALID",
      `${name} işletmede hazırlanır; stoğu tutulmaz.`,
      field
    );
};

/** How much of a material's own unit one of its packs is; its own unit is one. */
const packFactor =
  ({ db }: Pick<DataContext, "db">) =>
  (material: Material, pack: string | null): number => {
    if (pack === null) return ONE;
    const row = db
      .prepare(
        `SELECT factor FROM restaurant_material_pack
          WHERE material_id = ? AND name_key = ? AND deleted_at IS NULL`
      )
      .get(material.id, uniqueKey(pack)) as { factor: number } | undefined;
    if (row === undefined)
      throw restaurantError(
        "INVALID",
        `${material.name} için “${pack}” birimi yok.`,
        "lines"
      );
    return row.factor;
  };

export type { Material, Part, Stockroom };
export { createStockroom, needBought, packFactor, worthOf };
