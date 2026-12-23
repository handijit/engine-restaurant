import { column, defineSchema } from "@handijitcom/engine-kit/sqlite";
import type { SchemaTable } from "@handijitcom/engine-kit/sqlite";
import {
  AUDIT_ACTIONS,
  REASON_KINDS,
  STOCK_EFFECTS,
} from "@handijitcom/engine-restaurant";

/** The engine's catalog short name and its tables' prefix (engine document section 1). */
const ENGINE = Object.freeze({ name: "restaurant", prefix: "restaurant_" });

const valuesOf = <V extends string>(
  options: readonly { readonly value: V }[]
): readonly V[] => options.map(({ value }) => value);
const REASON_KIND_IDS = valuesOf(REASON_KINDS);
const STOCK_EFFECT_IDS = valuesOf(STOCK_EFFECTS);
const AUDIT_ACTION_IDS = valuesOf(AUDIT_ACTIONS);

const {
  choice,
  day,
  instant,
  key,
  object,
  optionalId,
  optionalInstant,
  optionalRef,
  optionalScaled,
  required,
  signed,
  text,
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
