import type { RecordService } from "@handijitcom/engine-kit";
import {
  operation,
  operationTable,
  replaceChildren,
  searchClause,
  tableRecord,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { restaurantError, STAMP_RULE } from "@handijitcom/engine-restaurant";
import type { OrderAnswer } from "@handijitcom/engine-restaurant";
import { z } from "zod";

import { id } from "../input";
import { freeKey } from "../names";
import { RESTAURANT_TABLE } from "../schema";
import type { RestaurantWorld } from "../world";
import { newLine } from "./orders";

const ruleRecord = ({ data }: RestaurantWorld): RecordService =>
  tableRecord(data, {
    table: RESTAURANT_TABLE.stamp_rule,
    joins: "JOIN product_product p ON p.id = t.reward_id",
    select:
      "t.name AS name, t.stamps AS stamps, t.reward_id AS reward, p.name AS reward_name, t.active AS active",
    booleans: ["active"],
    name: "t.name_key",
    sorts: { name: "t.name_key" },
    read: ({ id: rule }) => ({
      groups: (
        data.db
          .prepare(
            `SELECT product_group_id AS id FROM restaurant_stamp_rule_group
              WHERE rule_id = ? AND deleted_at IS NULL ORDER BY sort`
          )
          .all(rule) as { id: string }[]
      ).map((row) => row.id),
    }),
    write: ({ previous, value }) => {
      const reward = value("reward") as string;
      const product = data.db
        .prepare(
          `SELECT p.name AS name, f.is_alcohol AS isAlcohol FROM product_product p
            JOIN restaurant_product_profile f ON f.product_id = p.id AND f.deleted_at IS NULL WHERE p.id = ?`
        )
        .get(reward) as { name: string; isAlcohol: number };
      // Nor is alcohol ever a gift (YASAL.md).
      if (product.isAlcohol === 1)
        throw restaurantError(
          "INVALID",
          `“${product.name}” alkollü içecek; ödül olamaz.`,
          "reward"
        );
      const name = value("name") as string;
      return {
        name,
        name_key: freeKey(data, "restaurant_stamp_rule", name, previous?.id),
        stamps: value("stamps"),
        reward_id: reward,
        active: value("active") !== false,
      };
    },
    saved: (rule, { value }) => {
      replaceChildren(
        data,
        RESTAURANT_TABLE.stamp_rule_group,
        { rule_id: rule },
        ["product_group_id"],
        (value("groups") as readonly string[]).map((group, sort) => ({
          product_group_id: group,
          sort,
        }))
      );
    },
    canRemove: ({ id: rule }) => {
      const { held } = data.db
        .prepare(
          "SELECT COALESCE(SUM(delta), 0) AS held FROM restaurant_stamp WHERE rule_id = ?"
        )
        .get(rule) as { held: number };
      if (held > 0)
        throw restaurantError(
          "CONFLICT",
          "Müşterilerin bu kartta damgası var. Silmek yerine kapatın; birikmiş damgalar kullanılabilir."
        );
    },
  });

/** `loyalty`: the stamp cards and what they are spent on. */
const loyaltyModule = (world: RestaurantWorld): OperationTable => {
  const {
    bridge,
    data: { db },
    operations,
    orders,
    stamps,
  } = world;
  return {
    ...bridge(STAMP_RULE, ruleRecord(world)),
    ...operationTable(operations, "loyalty", {
      "loyalty.cards": operation({
        input: z.object({ contact: id }),
        run: ({ contact }) => ({
          cards: stamps.cards(contact),
          history: stamps.history(contact),
        }),
      }),
      "loyalty.redeem": operation({
        input: z.object({ order: id, rule: id, line: newLine }),
        write: true,
        run: ({ line, order, rule }): OrderAnswer => {
          stamps.redeem(order, rule, line);
          return { order: orders.view(order), tickets: [] };
        },
      }),
      // Who has stamps, the fullest cards first.
      "loyalty.holders": operation({
        input: z.object({
          search: z.string().max(200).default(""),
          offset: z.number().int().min(0).default(0),
          limit: z.number().int().min(1).max(500).default(100),
        }),
        run: ({ limit, offset, search }) => {
          const found = searchClause("c.search", search);
          const from = `FROM (SELECT m.contact_id AS contact_id, m.rule_id AS rule_id, SUM(m.delta) AS stamps,
                MAX(d.business_date) AS last
              FROM restaurant_stamp m JOIN restaurant_business_day d ON d.id = m.business_day_id
              GROUP BY m.contact_id, m.rule_id HAVING SUM(m.delta) > 0) s
            JOIN party_contact c ON c.id = s.contact_id AND c.deleted_at IS NULL
            JOIN restaurant_stamp_rule r ON r.id = s.rule_id AND r.deleted_at IS NULL
            ${found.sql === "" ? "" : `WHERE ${found.sql}`}`;
          return {
            ...(db
              .prepare(`SELECT COUNT(*) AS total ${from}`)
              .get(...found.params) as { total: number }),
            rows: db
              .prepare(
                `SELECT c.id AS contact, r.id AS rule, c.name AS name, NULLIF(c.phone_e164, '') AS phone,
                  r.name AS card, s.stamps AS stamps, r.stamps AS needed, s.last AS last
                  ${from} ORDER BY s.stamps * 1.0 / r.stamps DESC, c.name_sort, r.id LIMIT ? OFFSET ?`
              )
              .all(...found.params, limit, offset),
          };
        },
      }),
    }),
  };
};

export { loyaltyModule };
