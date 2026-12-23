// A place with materials and recipes, for the scenarios of the stock and of the stamps.
import type {
  DishRecipe,
  GoodsDetail,
  MaterialDetail,
  OrderAnswer,
  OrderView,
} from "@handijitcom/engine-restaurant";

import type { AnyRow } from "./restaurant";
import { shop } from "./shop";
import type { Shop } from "./shop";

const KG = 10_000;

type Larder = Shop & {
  readonly material: (
    name: string,
    values?: Readonly<Record<string, unknown>>
  ) => AnyRow;
  /** Materials by their name: how much, and what share of it is waste. */
  readonly recipe: (
    product: AnyRow,
    lines: readonly (readonly [AnyRow, number, number?])[],
    values?: Readonly<Record<string, unknown>>
  ) => AnyRow;
  readonly receive: (
    lines: readonly Readonly<Record<string, unknown>>[],
    values?: Readonly<Record<string, unknown>>
  ) => GoodsDetail;
  readonly stock: (material: AnyRow) => number;
  readonly detail: (material: AnyRow) => MaterialDetail;
  readonly dish: (product: AnyRow) => DishRecipe;
  readonly order: (
    line: Readonly<Record<string, unknown>>,
    to?: string | null,
    open?: Readonly<Record<string, unknown>>
  ) => OrderView;
  readonly send: (order: string) => OrderView;
  readonly pay: (order: OrderView, values?: object) => void;
};

const larder = (options: Parameters<typeof shop>[0] = {}): Larder => {
  const place = shop(options);
  const detail = (material: AnyRow): MaterialDetail =>
    place.call("inventory.detail", { material: material.id });
  return {
    ...place,
    material: (name, values = {}) =>
      place.save("inventory.material", { name, ...values }),
    recipe: (product, lines, values = {}) =>
      place.save("recipes.recipe", {
        product: product.id,
        lines: lines.map(([material, qty, waste]) => ({
          material: material.id,
          qty,
          ...(waste === undefined ? {} : { waste }),
        })),
        ...values,
      }),
    receive: (lines, values = {}) => {
      const { id } = place.call<{ id: string }>("inventory.receive", {
        lines: lines.map((line) => ({ vatRate: 100, unitPrice: 0, ...line })),
        ...values,
      });
      return place.call("inventory.goods.detail", { goods: id });
    },
    stock: (material) => detail(material).stock / KG,
    detail,
    dish: (product) => place.call("recipes.of", { product: product.id }),
    order: (line, to = null, open = { kind: "counter" }) =>
      place.call<OrderAnswer>("orders.line.add", { order: to, open, line })
        .order,
    send: (order) => place.call<OrderAnswer>("orders.send", { order }).order,
    pay: (order, values = {}) => {
      place.call("billing.pay", {
        order: order.id,
        payments: [{ tender: place.tender("cash"), amount: order.due }],
        ...values,
      });
    },
  };
};

export type { Larder };
export { KG, larder };
