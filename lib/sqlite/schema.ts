import { column, defineSchema } from "@handijitcom/engine-kit/sqlite";
import type { SchemaTable } from "@handijitcom/engine-kit/sqlite";
import {
  AUDIT_ACTIONS,
  OPTION_EFFECTS,
  REASON_KINDS,
  STOCK_EFFECTS,
  TABLE_SHAPES,
} from "@handijitcom/engine-restaurant";

/** The engine's catalog short name and its tables' prefix (engine document section 1). */
const ENGINE = Object.freeze({ name: "restaurant", prefix: "restaurant_" });

const valuesOf = <V extends string>(
  options: readonly { readonly value: V }[]
): readonly V[] => options.map(({ value }) => value);
const REASON_KIND_IDS = valuesOf(REASON_KINDS);
const STOCK_EFFECT_IDS = valuesOf(STOCK_EFFECTS);
const OPTION_EFFECT_IDS = valuesOf(OPTION_EFFECTS);
const TABLE_SHAPE_IDS = valuesOf(TABLE_SHAPES);
const AUDIT_ACTION_IDS = valuesOf(AUDIT_ACTIONS);

const {
  choice,
  day,
  flag,
  instant,
  key,
  list,
  object,
  optionalDay,
  optionalId,
  optionalInstant,
  optionalRef,
  optionalScaled,
  optionalWhole,
  quantity,
  ref,
  required,
  scaled,
  signed,
  sortText,
  text,
  whole,
} = column;

/** Section 3.1's tables in its order, by the module that writes them. */
const TABLES = {
  // core
  reason: {
    columns: {
      kind: choice(REASON_KIND_IDS),
      label: required,
      label_key: key("label"),
      stock_effect: choice(STOCK_EFFECT_IDS, "none"),
    },
    search: ["label"],
    unique: [["kind", "label_key"]],
  },
  audit_event: {
    class: "ledger",
    columns: {
      action: choice(AUDIT_ACTION_IDS),
      business_day_id: optionalRef("restaurant_business_day"),
      order_id: optionalId,
      line_id: optionalId,
      table_id: optionalId,
      amount: signed("kurus"),
      reason_id: optionalRef("restaurant_reason"),
      // As it was said then: the reason may be renamed or removed.
      reason: text,
      note: text,
      staff_id: optionalRef("employee_staff"),
      at: instant,
    },
    index: [["business_day_id", "action"], ["order_id"], ["at"]],
  },
  business_day: {
    columns: {
      business_date: day,
      status: choice(["open", "closed"]),
      opened_at: instant,
      closed_at: optionalInstant,
      // What the closing counted, as it was then.
      totals_json: object,
      fiscal_z_amount: optionalScaled("kurus"),
      fiscal_z_no: text,
      pos_total: optionalScaled("kurus"),
    },
    unique: [["business_date"]],
    // One day is open at a time.
    raw: [
      "CREATE UNIQUE INDEX $_open_idx ON $ (status) WHERE status = 'open' AND deleted_at IS NULL",
    ],
    checks: ["(status = 'closed') = (closed_at IS NOT NULL)"],
  },
  // kitchen
  station: {
    columns: {
      name: required,
      name_key: key("name"),
      target_min: optionalWhole("$ BETWEEN 1 AND 240"),
      active: flag(true),
    },
    search: ["name"],
    unique: [["name_key"]],
  },
  // catalog
  group_profile: {
    columns: {
      product_group_id: ref("product_group"),
      // The group's name again, for the list's search.
      name: required,
      station_id: optionalRef("restaurant_station"),
      sort: whole("$ >= 0", 0),
      visible: flag(true),
    },
    search: ["name"],
    unique: [["product_group_id"]],
  },
  product_profile: {
    columns: {
      product_id: ref("product_product"),
      // Free among the live cards; a removed one keeps its own, so no index says so.
      name_key: required,
      is_menu: flag(),
      has_portions: flag(),
      short_name: text,
      kitchen_name: text,
      station_id: optionalRef("restaurant_station"),
      sort: whole("$ >= 0", 0),
      pinned: flag(),
      // The business day it ran out on; on any other day it is there again.
      sold_out_on: optionalDay,
      allergens_json: list,
      is_alcohol: flag(),
    },
    unique: [["product_id"]],
    index: [["name_key"]],
    checks: ["is_menu = 0 OR is_alcohol = 0"],
  },
  portion: {
    columns: {
      product_id: ref("product_product"),
      // Empty: the one portion of a product that has no others.
      name: text,
      name_key: key("name"),
      price: scaled("kurus"),
      // The day the price began, for the price list (YASAL.md).
      price_from: day,
      recipe_factor: quantity,
      sort: whole("$ >= 0", 0),
    },
    unique: [["product_id", "name_key"]],
    index: [["product_id", "sort"]],
  },
  option_group: {
    columns: {
      name: required,
      name_key: key("name"),
      min_select: whole("$ >= 0", 0),
      max_select: whole("$ >= 1", 1),
      sort: whole("$ >= 0", 0),
    },
    search: ["name"],
    unique: [["name_key"]],
    checks: ["min_select <= max_select"],
  },
  option: {
    columns: {
      group_id: ref("restaurant_option_group"),
      name: required,
      name_key: key("name"),
      price_delta: signed("kurus"),
      effect: choice(OPTION_EFFECT_IDS),
      kitchen_label: text,
      sort: whole("$ >= 0", 0),
    },
    unique: [["group_id", "name_key"]],
  },
  product_option_group: {
    columns: {
      product_id: ref("product_product"),
      group_id: ref("restaurant_option_group"),
      sort: whole("$ >= 0", 0),
    },
    unique: [["product_id", "group_id"]],
    index: [["group_id"]],
  },
  menu_component: {
    columns: {
      menu_product_id: ref("product_product"),
      part: required,
      part_key: key("part"),
      product_id: ref("product_product"),
      extra: scaled("kurus"),
      sort: whole("$ >= 0", 0),
    },
    unique: [["menu_product_id", "part_key", "product_id"]],
    index: [["product_id"]],
  },
  note_preset: {
    columns: {
      text: required,
      text_key: key("text"),
      product_group_id: optionalRef("product_group"),
      sort: whole("$ >= 0", 0),
    },
    search: ["text"],
    unique: [["text_key", "IFNULL(product_group_id, '')"]],
  },
  // floor
  hall: {
    columns: {
      name: required,
      name_key: key("name"),
      sort: whole("$ >= 0", 0),
    },
    search: ["name"],
    unique: [["name_key"]],
  },
  table: {
    columns: {
      hall_id: ref("restaurant_hall"),
      name: required,
      name_key: key("name"),
      // "Masa 2" before "Masa 10".
      name_sort: sortText,
      capacity: whole("$ >= 1", 4),
      // The square of the plan it stands on.
      x: whole("$ >= 0", 0),
      y: whole("$ >= 0", 0),
      shape: choice(TABLE_SHAPE_IDS, "square"),
      resource_id: ref("scheduling_resource"),
    },
    search: ["name"],
    unique: [["hall_id", "name_key"], ["resource_id"]],
  },
} satisfies Readonly<Record<string, SchemaTable>>;

/**
 * The engine's tables (engine document section 3.1) as one migration step. Until the engine is
 * published this step may change; once a program has shipped, every change is a new step.
 */
const {
  sql: RESTAURANT_SCHEMA_V1_SQL,
  table: RESTAURANT_TABLE,
  tables: RESTAURANT_TABLES,
} = defineSchema(ENGINE.prefix, TABLES);

const SETTING_TABLE = RESTAURANT_TABLE.setting;

export {
  ENGINE,
  RESTAURANT_SCHEMA_V1_SQL,
  RESTAURANT_TABLE,
  RESTAURANT_TABLES,
  SETTING_TABLE,
};
