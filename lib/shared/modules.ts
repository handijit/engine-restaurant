/**
 * The engine's modules (engine document section 2) in their order. A program has a module or it
 * does not; the kind of business chosen at the first start leaves out those it has no use for,
 * and nothing in the program switches one afterwards.
 */
const MODULE_LIST = [
  "core",
  "staff",
  "catalog",
  "kitchen",
  "floor",
  "party",
  "treasury",
  "orders",
  "billing",
  "delivery",
  "reservations",
  "pricing",
  "inventory",
  "recipes",
  "loyalty",
  "shell",
  "sample",
  "transfer",
  "dashboard",
] as const;

type RestaurantModule = (typeof MODULE_LIST)[number];

/** The module a module needs: a program that has the first must have the second. */
const MODULE_NEEDS: Readonly<Record<string, string>> = Object.freeze({
  dashboard: "core",
  staff: "core",
  catalog: "kitchen",
  kitchen: "core",
  floor: "core",
  orders: "catalog",
  party: "core",
  treasury: "core",
  billing: "orders",
  delivery: "billing",
  reservations: "floor",
  pricing: "orders",
  inventory: "billing",
  recipes: "inventory",
  loyalty: "billing",
});

/** The modules no kind of business is without. */
const BASE_MODULES: readonly RestaurantModule[] = Object.freeze([
  "core",
  "staff",
  "catalog",
  "kitchen",
  "party",
  "treasury",
  "orders",
  "billing",
  "pricing",
  "inventory",
  "recipes",
  "shell",
  "sample",
  "transfer",
  "dashboard",
]);

export type { RestaurantModule };
export { BASE_MODULES, MODULE_LIST, MODULE_NEEDS };
