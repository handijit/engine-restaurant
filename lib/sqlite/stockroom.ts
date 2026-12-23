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
  /** Its goods carry a day after which they are used no more. */
  readonly expires: boolean;
  /** What one of its unit costs, without VAT (`Price4`). */
  readonly cost: number;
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
};

type Stockroom = {
  readonly warehouse: () => WarehouseId;
  readonly material: (id: string, field?: string) => Material;
  readonly onHand: (material: Material) => number;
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
  /** What is thrown away or sent back: only what is there. */
  readonly takeOut: (
    leaving: Leaving & {
      readonly kind: "count_shortage" | "purchase_return" | "scrap";
      readonly lotId?: string | null;
      readonly reasonId?: string | null;
      readonly note?: string;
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
  const warehouse = (): WarehouseId =>
    stock.warehouses.list()[0]?.id ??
    stock.warehouses.save({ id: null, code: "DEPO", name: "Depo" });
  const row = db.prepare(
    `SELECT p.id AS id, v.id AS variant, p.name AS name, u.symbol AS unit, f.is_made AS isMade,
        p.tracking = 'lot' AS expires, v.purchase_price AS price
      FROM restaurant_material_profile f JOIN product_product p ON p.id = f.product_id
      JOIN product_unit u ON u.id = p.base_unit_id
      JOIN product_variant v ON v.product_id = p.id AND v.deleted_at IS NULL
      WHERE p.id = ? AND p.deleted_at IS NULL AND f.deleted_at IS NULL`
  );
  const material: Stockroom["material"] = (id, field = "material") => {
    const found = row.get(id) as
      | (Omit<Material, "cost" | "expires" | "isMade"> & {
          expires: number;
          isMade: number;
          price: number | null;
        })
      | undefined;
    if (found === undefined)
      throw restaurantError("NOT_FOUND", "Malzeme bulunamadı.", field);
    const { expires, isMade, price, ...rest } = found;
    return {
      ...rest,
      expires: expires === 1,
      isMade: isMade === 1,
      // What was bought says what it costs; before that the card does.
      cost: stock.averageCost(rest.variant) || (price ?? 0),
    };
  };
  const onHand = ({ variant }: Material): number => stock.onHand(variant);
  const allocate = (
    { variant }: Material,
    qty: number,
    how: { readonly returning?: boolean; readonly lotId?: string | null }
  ) =>
    stock.allocate({
      variantId: variant,
      warehouseId: warehouse(),
      quantity: qty as Qty4,
      today: clock.today(),
      ...(how as { returning?: boolean; lotId?: LotId | null }),
    });
  const base = ({ date, material: { variant }, qty }: Leaving) => ({
    variantId: variant,
    warehouseId: warehouse(),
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
    const { material: item, qty, source } = leaving;
    const held = allocate(item, qty, { returning: true, lotId });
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
  };
  return {
    warehouse,
    material,
    onHand,
    worth: ({ cost }, qty) => worthOf(qty, cost),
    use: (leaving) => {
      const { material: item, qty, source } = leaving;
      const parts = item.expires
        ? allocate(item, qty, {})
        : { parts: [{ lotId: null, quantity: qty }], missing: 0 };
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
    takeOut,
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

export type { Material, Part, Stockroom };
export { createStockroom, needBought, worthOf };
