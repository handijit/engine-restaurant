import { z } from "zod";
import type { EffectInput, Rule } from "@handijitcom/domain-promotion";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  fieldOf,
  operation,
  operationTable,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { CAMPAIGN, ONE, restaurantError } from "@handijitcom/engine-restaurant";
import type {
  CampaignKind,
  CampaignResult,
  CampaignStatus,
} from "@handijitcom/engine-restaurant";

import { FLAG, ITEM } from "../campaigns";
import { id } from "../input";
import type { RestaurantWorld } from "../world";

const EVERY_DAY = "1234567";
/** Kuruş in `Price4`. */
const PRICE4 = 100;

const plain = (value: number, scale: number): string =>
  (value / scale).toLocaleString("tr-TR", { maximumFractionDigits: 2 });

const kindOf = ({ effect }: Rule): CampaignKind => {
  if (effect.kind === "fixedPrice") return "price";
  return effect.kind === "buyXPayY" ? "buy_pay" : "percent";
};
/** What a rule gives, in the words of its list row. */
const summaryOf = ({ effect }: Rule): string => {
  if (effect.kind === "fixedPrice")
    return `${(effect.price / ONE).toLocaleString("tr-TR", { minimumFractionDigits: 2 })} TL`;
  if (effect.kind === "buyXPayY")
    return `${plain(effect.buy, ONE)} al ${plain(effect.pay, ONE)} öde`;
  return `%${plain((effect as { pct2: number }).pct2, 100)}`;
};

/** `pricing`: what is taken off by itself, on its days and in its hours. */
const pricingModule = ({
  bridge,
  clock,
  data,
  operations,
  services: { promotions },
}: RestaurantWorld): OperationTable => {
  const facts = data.db.prepare(
    `SELECT p.name AS name, f.is_menu AS isMenu, f.is_alcohol AS isAlcohol, f.has_portions AS hasPortions
      FROM product_product p
      JOIN restaurant_product_profile f ON f.product_id = p.id AND f.deleted_at IS NULL WHERE p.id = ?`
  );
  const factsOf = (id: string) =>
    facts.get(id) as {
      name: string;
      isMenu: number;
      isAlcohol: number;
      hasPortions: number;
    };
  const statusOf = ({ active, condition }: Rule): CampaignStatus => {
    const today = clock.today();
    if (condition.validTo !== null && condition.validTo < today) return "ended";
    if (!active) return "off";
    return condition.validFrom !== null && condition.validFrom > today
      ? "upcoming"
      : "active";
  };
  const rowOf = (rule: Rule) => {
    const { condition, effect } = rule;
    const items = condition.items.map(({ id }) => id);
    const isMenu = (id: string): boolean => factsOf(id).isMenu === 1;
    return {
      id: rule.id,
      version: rule.version,
      created_at: rule.createdAt,
      updated_at: rule.updatedAt,
      deleted_at: null,
      name: rule.name,
      kind: kindOf(rule),
      percent: effect.kind === "percent" ? effect.pct2 : null,
      price:
        effect.kind === "fixedPrice" ? Math.round(effect.price / PRICE4) : null,
      buy: effect.kind === "buyXPayY" ? effect.buy / ONE : null,
      pay: effect.kind === "buyXPayY" ? effect.pay / ONE : null,
      products: items.filter((id) => !isMenu(id)),
      menus: items.filter(isMenu),
      groups: condition.groups,
      days: condition.days.length === 0 ? EVERY_DAY : condition.days.join(""),
      time_from: condition.timeFrom,
      time_to: condition.timeTo,
      valid_from: condition.validFrom,
      valid_to: condition.validTo,
      active: rule.active,
      status: statusOf(rule),
      summary: summaryOf(rule),
    };
  };
  const service: RecordService = {
    list: ({ filters, limit, offset, search }) => {
      const wanted = (filters["status"] ?? []) as readonly string[];
      const rows = promotions.rules
        .list({ search, limit: 500 })
        .rows.map(rowOf)
        .filter(({ status }) => wanted.length === 0 || wanted.includes(status))
        .sort((a, b) => a.name.localeCompare(b.name, "tr"));
      return { rows: rows.slice(offset, offset + limit), total: rows.length };
    },
    get: (id) => {
      const rule = promotions.rules.get(id);
      return rule === null ? null : rowOf(rule);
    },
    save: ({ id, values, version }, previous) => {
      const value = fieldOf(values, previous);
      const kind = value("kind") as CampaignKind;
      const number = (field: string): number => value(field) as number;
      const list = (field: string): readonly string[] =>
        (value(field) ?? []) as readonly string[];
      for (const product of list("products")) {
        const { hasPortions, isAlcohol, name } = factsOf(product);
        // No campaign on alcohol (YASAL.md).
        if (isAlcohol === 1)
          throw restaurantError(
            "INVALID",
            `“${name}” alkollü içecek; kampanyaya girmez.`,
            "products"
          );
        if (kind === "price" && hasPortions === 1)
          throw restaurantError(
            "INVALID",
            `“${name}” birden çok porsiyonlu; yüzde indirim seçin.`,
            "products"
          );
      }
      const effects: Readonly<Record<CampaignKind, () => EffectInput>> = {
        percent: () => ({
          kind: "percent",
          pct2: number("percent"),
          target: "lines",
        }),
        price: () => ({ kind: "fixedPrice", price: number("price") * PRICE4 }),
        buy_pay: () => ({
          kind: "buyXPayY",
          buy: number("buy") * ONE,
          pay: number("pay") * ONE,
        }),
      };
      const days = value("days") as string;
      const text = (field: string) => (value(field) ?? null) as string | null;
      return promotions.rules.save({
        ...(id === null ? {} : { id, version: version as number }),
        name: value("name") as string,
        active: value("active") !== false,
        effect: effects[kind](),
        condition: {
          items: [...list("products"), ...list("menus")].map((product) => ({
            type: ITEM,
            id: product,
          })),
          groups: [...list("groups")],
          validFrom: text("valid_from"),
          validTo: text("valid_to"),
          days: days === EVERY_DAY ? [] : [...days].map(Number),
          timeFrom: text("time_from"),
          timeTo: text("time_to"),
          excludeFlags: [
            FLAG.alcohol,
            ...(kind === "price" ? [FLAG.portions] : []),
          ],
        },
      }).id;
    },
    remove: ({ id, version }) => {
      promotions.rules.remove(id, version);
    },
    restore: ({ id, version }) => rowOf(promotions.rules.restore(id, version)),
  };
  return {
    ...bridge(CAMPAIGN, service),
    ...operationTable(operations, "pricing", {
      // Read from the lines themselves: what is taken back or given back is off it.
      "pricing.result": operation({
        input: z.object({ campaign: id }),
        run: ({ campaign }) =>
          data.db
            .prepare(
              `SELECT COUNT(DISTINCT COALESCE(o.refund_of_id, o.id)) AS orders, COALESCE(SUM(l.qty), 0) AS qty,
                  COALESCE(SUM(l.amount - l.discount), 0) AS turnover,
                  COALESCE(SUM(l.campaign_amount), 0) AS discount
                FROM restaurant_order_line l JOIN restaurant_order o ON o.id = l.order_id
                WHERE l.campaign_id = ? AND o.status = 'paid' AND l.deleted_at IS NULL`
            )
            .get(campaign) as CampaignResult,
      }),
    }),
  };
};

export { pricingModule };
