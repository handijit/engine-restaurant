import type { RecordService } from "@handijitcom/engine-kit";
import { tableRecord } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { restaurantError, STATION } from "@handijitcom/engine-restaurant";

import { freeKey } from "../names";
import { RESTAURANT_TABLE } from "../schema";
import type { RestaurantWorld } from "../world";

/** What a station is the place of, a removed product's or group's left out. */
const MADE_THERE = `SELECT 1 FROM restaurant_product_profile f
    JOIN product_product p ON p.id = f.product_id AND p.deleted_at IS NULL
    WHERE f.station_id = ?1 AND f.deleted_at IS NULL
  UNION ALL SELECT 1 FROM restaurant_group_profile g
    JOIN product_group o ON o.id = g.product_group_id AND o.deleted_at IS NULL
    WHERE g.station_id = ?1 AND g.deleted_at IS NULL LIMIT 1`;

const stationRecord = ({ data }: RestaurantWorld): RecordService =>
  tableRecord(data, {
    table: RESTAURANT_TABLE.station,
    select: "t.name AS name, t.target_min AS target_min, t.active AS active",
    booleans: ["active"],
    name: "t.name_key",
    sorts: { name: "t.name_key", target_min: "t.target_min" },
    filters: { active: "t.active" },
    keys: { name: "name_key" },
    write: ({ previous, value }) => {
      const name = value("name") as string;
      return {
        name,
        name_key: freeKey(data, "restaurant_station", name, previous?.id),
        target_min: value("target_min"),
        active: value("active"),
      };
    },
    canRemove: ({ id }) => {
      if (data.db.prepare(MADE_THERE).get(id) !== undefined)
        throw restaurantError(
          "CONFLICT",
          "Burada hazırlanan ürün var; önce onları başka bir yere bağlayın."
        );
    },
  });

/** `kitchen`: where what is ordered is made. */
const kitchenModule = (world: RestaurantWorld): OperationTable =>
  world.bridge(STATION, stationRecord(world));

export { kitchenModule };
