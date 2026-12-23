import { moduleTables, sampleOps } from "@handijitcom/engine-kit/sqlite";
import type {
  OperationTable,
  SampleScript,
} from "@handijitcom/engine-kit/sqlite";
import { SETTING } from "@handijitcom/engine-restaurant";

import { RESTAURANT_MIGRATION_CHAIN } from "../chain";
import type { RestaurantWorld } from "../world";

/** A program's sample script, told the kind of business the file was set up as. */
type RestaurantSampleScript = SampleScript<{ readonly kind: string | null }>;

const LOAD = "sample.load";

/** The rows a record's page cannot be opened, or read whole, without. */
const PARTS = [
  ["restaurant_group_profile", "product_group_id"],
  ["restaurant_product_profile", "product_id"],
  ["restaurant_portion", "product_id"],
  ["restaurant_product_option_group", "product_id"],
  ["restaurant_menu_component", "menu_product_id"],
  ["restaurant_option", "group_id"],
  ["restaurant_order_table", "order_id"],
  ["restaurant_order_line", "order_id"],
  ["restaurant_kitchen_ticket", "order_id"],
  ["restaurant_payment", "order_id"],
  ["restaurant_bill", "order_id"],
  ["restaurant_delivery", "order_id"],
  ["restaurant_consumption", "order_line_id"],
  ["restaurant_stamp", "order_id"],
  ["restaurant_zone_neighborhood", "zone_id"],
  ["restaurant_reservation_table", "reservation_id"],
  ["restaurant_material_profile", "product_id"],
  ["restaurant_material_pack", "material_id"],
  ["restaurant_goods_line", "goods_id"],
  ["restaurant_count_line", "count_id"],
  ["restaurant_recipe", "product_id"],
  ["restaurant_recipe_line", "recipe_id"],
  ["restaurant_option_recipe_delta", "option_id"],
  ["restaurant_stamp_rule_group", "rule_id"],
] as const;

/** `sample`: the kind's sample through the engine's own operations, removed row by row. */
const sampleModule = (
  { clock, data, operations, ops, services, settings, undo }: RestaurantWorld,
  script: RestaurantSampleScript
): OperationTable => {
  const { db } = data;
  const table = sampleOps(operations, {
    data,
    script,
    ops,
    registry: moduleTables(RESTAURANT_MIGRATION_CHAIN),
    clock,
    undo,
    keep: { parts: PARTS },
    // What is left on the accounts and the shelf is what the place moved itself.
    afterClear: () => {
      services.treasury.rebuildBalances();
      services.party.ledger.rebuildBalances();
      services.stock.rebuild();
      services.scheduling.rebuild();
      // An open day began with the sample's money in the till: now with the place's alone.
      db.exec(`UPDATE treasury_session AS s SET opening_count = MAX(0, (
          SELECT COALESCE(SUM(m.amount), 0) FROM treasury_movement m
           WHERE m.account_id = s.account_id AND m.deleted_at IS NULL
             AND m.session_id IS NOT s.id))
        WHERE s.status = 'open'`);
    },
    extra: {
      get kind() {
        return settings.read(SETTING.kind) as string | null;
      },
    },
  });
  const load = table[LOAD] as OperationTable[string];
  return {
    ...table,
    [LOAD]: (input) =>
      data.transaction(() => {
        const answer = load(input);
        // The till, the bank and the cards' accounts it opened stay: the place's money goes on them.
        db.exec(
          "DELETE FROM data_sample WHERE table_name IN ('treasury_account', 'treasury_balance')"
        );
        return answer;
      }),
  };
};

export type { RestaurantSampleScript };
export { sampleModule };
